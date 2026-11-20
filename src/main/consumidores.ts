import { execFile } from 'child_process'

/**
 * Descoberta entre repositórios (item 4 da reavaliação de 2026-10-25, docs/REAVALIACAO-CAPACIDADES.md §7).
 *
 * O caso real da semana de 18 a 24/10 (projeto REIN, três repositórios que commitam mais dois só de leitura): uma atividade
 * trocou `id` por `codcadgeral` na busca leve da Api, o discovery olhou só a Api, e o Web — que dependia do campo — só
 * quebrou no review seguinte; outra, o Web usava endereço e vendedor da lista e o achado veio igual, depois. Foram dois
 * bloqueios e uma cadeia de sete atividades. A Arquiteta não tinha ferramenta que procurasse consumidores nos vizinhos, e
 * nada a obrigava a olhar antes de escrever a SPEC.
 *
 * Este arquivo tem as três peças puras da correção, sem estado de atividade e sem modelo:
 *  - `procurarConsumidores`: o `git grep` literal em CADA repositório do projeto (a ferramenta `procurar_consumidores`);
 *  - `validarContrato`: a declaração `contrato` que o gate da SPEC exige (`aprovar_spec`, e `aprovar_plano` quando a SPEC vai junto);
 *  - `textoDoContrato`: a declaração em prosa, para o `SPEC.md`, o cartão do Jean e o pedido do revisor.
 * A ferramenta e o gate, que mexem no estado da atividade, moram em `arquiteta.ts`.
 */

/** Um consumidor que a Arquiteta declarou: em qual repositório, onde exatamente, e como ela procurou. */
export type ConsumidorDeclarado = { repositorio: string; onde: string; comoProcurei: string }

/**
 * A declaração de contrato da SPEC. `muda: false` é "esta atividade não mexe em rota, campo, retorno, componente nem tipo
 * que outro repositório use". `nasceEm` é o repositório onde a mudança acontece — ele é o único dispensado de aparecer em
 * `consumidores`.
 */
export type ContratoDaSpec = {
  muda: boolean
  oQue?: string
  nasceEm?: string
  consumidores: ConsumidorDeclarado[]
  /**
   * REIN 27/10 23:57: a PO não tem `procurar_consumidores` (é da Arquiteta). Ela declara `confirmar_pela_arquiteta: true` e o gate
   * grava `confirmarPelaArquiteta` + `pendenteDeConsumidores`; a Arquiteta completa em `aprovar_plano` e o pendente some
   * (`confirmarPelaArquiteta` fica: é o registro de que a declaração nasceu na PO e foi confirmada).
   */
  confirmarPelaArquiteta?: boolean
  pendenteDeConsumidores?: boolean
}

/** Quem declara: a PO (que não procura consumidores) ou a Arquiteta completando o que a PO deixou pendente. Sem nada, é a regra de sempre. */
export type ModoDaDeclaracao = { daPO?: boolean; pendente?: boolean }

/** Uma vez que `procurar_consumidores` rodou na atividade: o que foi procurado, quando, e (se disse) onde a mudança nasce. */
export type ProcuraDeConsumidores = { termos: string[]; em: string; origem?: string }

export const MAXIMO_TERMOS_DA_PROCURA = 8
export const MINIMO_CARACTERES_DO_TERMO = 3
const MAXIMO_CARACTERES_DO_TERMO = 120
/** Teto de ocorrências mostradas por termo e por repositório; o resto vira "mais N". */
export const MAXIMO_OCORRENCIAS_POR_TERMO = 40
/** Uma linha de código maior que isto (JS minificado, JSON numa linha só) não cabe numa resposta de ferramenta. */
export const MAXIMO_CARACTERES_DO_TRECHO = 200
/** Teto do texto inteiro da resposta: 8 termos × 5 repositórios × 40 ocorrências passaria de 400 KB. */
const MAXIMO_CARACTERES_DA_RESPOSTA = 60_000
/** O `git grep` de um termo comum ("id") num repositório grande: acima disto paramos de ler e dizemos que o termo é comum demais. */
const MAXIMO_BYTES_DA_SAIDA = 8 * 1024 * 1024
const PRAZO_DO_GIT_MS = 30_000

// ---------------------------------------------------------------------------------------------- a procura

export type RepositorioParaProcura = { nome: string; pasta: string; somenteLeitura?: boolean; protegidos?: string[] }
export type OcorrenciaDaProcura = { caminho: string; linha: number; trecho: string }
export type ResultadoDoTermo = {
  termo: string
  /** Quantas ocorrências o git achou (todas, não só as mostradas). Com `saidaCortada`, é "pelo menos". */
  total: number
  mostradas: OcorrenciaDaProcura[]
  /** O `git grep` passou do teto de saída: o termo é comum demais para contar. */
  saidaCortada?: boolean
  /** O git falhou neste termo (não é "nenhuma ocorrência"): o motivo. */
  erro?: string
}
export type ResultadoDoRepositorio = {
  nome: string
  somenteLeitura: boolean
  /** É o repositório onde a mudança nasce (o que a Arquiteta informou). */
  origem: boolean
  branch?: string
  commit?: string
  /** O repositório inteiro não pôde ser lido (não é repositório git, sem commits…): nada foi procurado nele. */
  erro?: string
  termos: ResultadoDoTermo[]
}

/** Confere os termos e devolve a lista limpa (sem repetidos), ou a recusa — com o motivo que ensina. */
export function validarTermos(bruto: unknown): { ok: true; termos: string[] } | { ok: false; mensagem: string } {
  if (!Array.isArray(bruto) || bruto.length === 0) {
    return { ok: false, mensagem: `passe de 1 a ${MAXIMO_TERMOS_DA_PROCURA} termos em "termos" — o nome de um campo, de uma rota, de um componente ou tipo exportado.` }
  }
  const termos: string[] = []
  for (const t of bruto) {
    const termo = typeof t === 'string' ? t.trim() : ''
    if (termo.length < MINIMO_CARACTERES_DO_TERMO) {
      return {
        ok: false,
        mensagem: `o termo ${JSON.stringify(t)} é curto demais (mínimo ${MINIMO_CARACTERES_DO_TERMO} caracteres): um termo de 1 ou 2 letras acha o repositório inteiro e a resposta não diz nada. Procure o nome inteiro do campo, da rota ou do componente (ex.: "codcadgeral", "/api/v1/clientes", "ClienteSelect").`
      }
    }
    if (termo.length > MAXIMO_CARACTERES_DO_TERMO) return { ok: false, mensagem: `o termo "${termo.slice(0, 40)}…" tem mais de ${MAXIMO_CARACTERES_DO_TERMO} caracteres — procure o nome, não um trecho de código.` }
    // Uma quebra de linha viraria dois termos no `git grep -F`; é recusada em vez de procurar o que ninguém pediu.
    if (/[\r\n]/.test(termo)) return { ok: false, mensagem: `o termo ${JSON.stringify(termo.slice(0, 40))} tem quebra de linha — um termo por item, numa linha só.` }
    if (!termos.includes(termo)) termos.push(termo)
  }
  if (termos.length > MAXIMO_TERMOS_DA_PROCURA) {
    return { ok: false, mensagem: `${termos.length} termos; o máximo é ${MAXIMO_TERMOS_DA_PROCURA} por chamada — junte o que é do mesmo contrato e faça outra chamada para o resto.` }
  }
  return { ok: true, termos }
}

type FalhaDoExec = Error & { code?: number | string; killed?: boolean; signal?: string; stdout?: string; stderr?: string }

/** Roda o git SEM shell (`execFile`): o termo é argumento, nunca texto de comando — nenhum termo vira injeção. */
function git(pasta: string, args: string[]): Promise<{ saida: string; falha?: FalhaDoExec }> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['-c', 'core.quotepath=off', ...args],
      {
        cwd: pasta,
        maxBuffer: MAXIMO_BYTES_DA_SAIDA,
        timeout: PRAZO_DO_GIT_MS,
        windowsHide: true,
        encoding: 'utf8',
        // Sem prompt de credencial e sem tocar o índice: é leitura pura.
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }
      },
      (err, stdout) => resolve(err ? { saida: String(stdout ?? ''), falha: err as FalhaDoExec } : { saida: String(stdout) })
    )
  })
}

/** O caminho (relativo ao repositório) é, ou está dentro de, um dos protegidos da ficha? */
function ehProtegido(caminho: string, protegidos: string[]): boolean {
  const c = caminho.replace(/\\/g, '/').replace(/^\.\//, '')
  return protegidos.some((p) => {
    const q = p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
    return c === q || c.startsWith(`${q}/`)
  })
}

function cortarTrecho(t: string): string {
  const limpo = t.replace(/\t/g, ' ').trim()
  return limpo.length > MAXIMO_CARACTERES_DO_TRECHO ? `${limpo.slice(0, MAXIMO_CARACTERES_DO_TRECHO)}…` : limpo
}

async function procurarUmTermo(repo: RepositorioParaProcura, termo: string): Promise<ResultadoDoTermo> {
  const protegidos = repo.protegidos ?? []
  // `-F` (literal, nada de regex), `-I` (sem binário), `-e <termo>` (um termo que começa com "-" não vira opção). Os arquivos
  // protegidos da ficha saem na própria busca (pathspec) — nunca são lidos —, e o filtro abaixo é só o cinto de segurança.
  const args = ['grep', '-n', '-I', '-F', '--no-color', '-e', termo, '--', '.', ...protegidos.map((p) => `:(exclude,literal)${p.replace(/\\/g, '/')}`)]
  const { saida, falha } = await git(repo.pasta, args)
  let saidaCortada = false
  if (falha) {
    if (falha.code === 1 && !saida) return { termo, total: 0, mostradas: [] }
    if (falha.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') saidaCortada = true
    else if (falha.killed || falha.signal) return { termo, total: 0, mostradas: [], erro: `o git passou de ${PRAZO_DO_GIT_MS / 1000} s e foi interrompido` }
    else return { termo, total: 0, mostradas: [], erro: String(falha.stderr || falha.message).trim().slice(0, 300) }
  }
  const linhas = saida.split('\n').filter(Boolean)
  // Quando a saída foi cortada no teto, a última linha pode estar pela metade: descarta.
  if (saidaCortada) linhas.pop()
  const ocorrencias: OcorrenciaDaProcura[] = []
  for (const l of linhas) {
    const m = /^(.*?):(\d+):(.*)$/.exec(l)
    if (!m || ehProtegido(m[1], protegidos)) continue
    ocorrencias.push({ caminho: m[1], linha: Number(m[2]), trecho: cortarTrecho(m[3]) })
  }
  return { termo, total: ocorrencias.length, mostradas: ocorrencias.slice(0, MAXIMO_OCORRENCIAS_POR_TERMO), ...(saidaCortada ? { saidaCortada: true } : {}) }
}

/**
 * Procura cada termo, literal, em CADA repositório (inclusive os só leitura). Devolve também a branch e o commit curto de
 * cada clone: já houve clone desatualizado, e "não achei" só vale dito de qual estado se está falando.
 */
export async function procurarConsumidores(repositorios: RepositorioParaProcura[], termos: string[], origem?: string): Promise<ResultadoDoRepositorio[]> {
  const resultados: ResultadoDoRepositorio[] = []
  for (const repo of repositorios) {
    const base: ResultadoDoRepositorio = { nome: repo.nome, somenteLeitura: repo.somenteLeitura === true, origem: origem === repo.nome, termos: [] }
    const [ramo, commit] = await Promise.all([git(repo.pasta, ['rev-parse', '--abbrev-ref', 'HEAD']), git(repo.pasta, ['rev-parse', '--short', 'HEAD'])])
    if (commit.falha || ramo.falha) {
      // Sem commit ou fora de um repositório: dizer "nenhuma ocorrência" seria mentira. Fica dito que NADA foi procurado.
      const motivo = String(commit.falha?.stderr || ramo.falha?.stderr || commit.falha?.message || '').trim()
      resultados.push({ ...base, erro: `não consegui ler este repositório (${repo.pasta}): ${motivo.slice(0, 200) || 'não é um repositório git com commits'}` })
      continue
    }
    const nomeDoRamo = ramo.saida.trim()
    resultados.push({
      ...base,
      branch: nomeDoRamo === 'HEAD' ? 'HEAD destacado' : nomeDoRamo,
      commit: commit.saida.trim(),
      termos: await Promise.all(termos.map((t) => procurarUmTermo(repo, t)))
    })
  }
  return resultados
}

/** A resposta da ferramenta: por repositório, o estado do clone e as ocorrências de cada termo. */
export function textoDaProcura(resultados: ResultadoDoRepositorio[], termos: string[]): string {
  const partes: string[] = [
    `Procurei ${termos.map((t) => `\`${t}\``).join(', ')} (literal, \`git grep\`) em ${resultados.length} repositórios: tudo que o git versiona no estado em que cada clone está AGORA, que vai indicado abaixo — se a branch ou o commit não é o que você quer olhar, a ausência de ocorrência não prova nada.`
  ]
  for (const r of resultados) {
    const rotulo = `${r.nome}${r.somenteLeitura ? ' (só leitura)' : ''}${r.origem ? ' (onde a mudança nasce)' : ''}`
    if (r.erro) {
      partes.push(`### ${rotulo}\n**NADA foi procurado aqui:** ${r.erro}`)
      continue
    }
    const linhas = [`### ${rotulo} — branch \`${r.branch}\`, commit \`${r.commit}\``]
    for (const t of r.termos) {
      if (t.erro) {
        linhas.push(`- \`${t.termo}\`: NÃO consegui procurar (${t.erro}) — isto não é "nenhuma ocorrência".`)
        continue
      }
      if (t.total === 0) {
        linhas.push(`- \`${t.termo}\`: nenhuma ocorrência.`)
        continue
      }
      const resto = t.total - t.mostradas.length
      linhas.push(
        `- \`${t.termo}\`: ${t.saidaCortada ? 'mais de ' : ''}${t.total} ocorrência(s)${resto > 0 ? ` (mostro ${t.mostradas.length}; ${t.saidaCortada ? 'o termo é comum demais para contar o resto — procure um nome mais específico' : `${resto} ficaram de fora`})` : ''}:`
      )
      for (const o of t.mostradas) linhas.push(`    ${o.caminho}:${o.linha}: ${o.trecho}`)
    }
    partes.push(linhas.join('\n'))
  }
  const texto = partes.join('\n\n')
  return texto.length > MAXIMO_CARACTERES_DA_RESPOSTA
    ? `${texto.slice(0, MAXIMO_CARACTERES_DA_RESPOSTA)}\n\n(resposta cortada em ${MAXIMO_CARACTERES_DA_RESPOSTA} caracteres: os termos são comuns demais — procure nomes mais específicos, ou um termo por chamada)`
    : texto
}

// ---------------------------------------------------------------------------------------- a declaração

const NENHUM = /^(nenhum|nenhuma|nada|—|-)$/i

/** O título da seção do `SPEC.md` que a declaração de contrato grava (`gravarContratoDaSpec`) e que o gate do plano reconhece (AK). */
export const TITULO_DA_SECAO_DO_CONTRATO = 'Contrato e consumidores nos outros repositórios'

/** Normaliza o `contrato` como a Arquiteta o escreve (snake_case, como os outros campos da ferramenta) para o formato guardado. */
function normalizar(bruto: Record<string, unknown>): ContratoDaSpec {
  const consumidores = Array.isArray(bruto.consumidores) ? bruto.consumidores : []
  const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
  return {
    muda: bruto.muda === true,
    ...(texto(bruto.o_que) ? { oQue: texto(bruto.o_que) } : {}),
    ...(texto(bruto.nasce_em) ? { nasceEm: texto(bruto.nasce_em) } : {}),
    consumidores: consumidores
      .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
      .map((c) => ({ repositorio: texto(c.repositorio), onde: texto(c.onde), comoProcurei: texto(c.como_procurei) }))
  }
}

/** O texto que ensina o que declarar: é o que a Arquiteta lê quando o gate recusa. */
function ensinoDoContrato(nomes: string[]): string {
  return (
    `Para ensinar o formato: \`contrato: { muda: false }\` quando NADA do que a atividade altera é usado por outro repositório; ou ` +
    `\`contrato: { muda: true, o_que: "o que muda no contrato", nasce_em: "${nomes[0] ?? 'api'}", consumidores: [{ repositorio, onde, como_procurei }, …] }\` ` +
    `com UMA entrada para cada outro repositório (${nomes.join(', ')}). \`onde\` é o arquivo:linha de quem usa, ou "nenhum" — e aí \`como_procurei\` diz como você chegou a "nenhum" (os termos de procurar_consumidores, o que leu).`
  )
}

/**
 * O gate da declaração de contrato (item 4 da reavaliação), para atividade de DESENVOLVIMENTO num projeto com vários
 * repositórios. Devolve o contrato normalizado, ou a recusa — que ensina, porque declarar custa pouco e é a única coisa
 * que obriga a olhar os vizinhos antes de a SPEC chegar ao Jean:
 *  - ausente: recusa e diz o que declarar;
 *  - `muda: false`: passa;
 *  - `muda: true`: precisa de `o_que`, de uma entrada de `consumidores` para CADA outro repositório (nome conferido contra a
 *    ficha; o de origem é o único dispensado), de `como_procurei` em todas, e de `procurar_consumidores` ter rodado.
 *
 * `origemDaProcura` é o `repositorio` que a Arquiteta informou na última procura: serve de origem quando o contrato não diz `nasce_em`.
 */
export function validarContrato(
  bruto: unknown,
  repositorios: { nome: string }[],
  procuras: ProcuraDeConsumidores[],
  modo: ModoDaDeclaracao = {}
): { ok: true; contrato: ContratoDaSpec } | { ok: false; mensagem: string; problemas?: string[] } {
  const nomes = repositorios.map((r) => r.nome)
  if (modo.daPO) return validarContratoDaPO(bruto, nomes)
  if (!bruto || typeof bruto !== 'object' || typeof (bruto as Record<string, unknown>).muda !== 'boolean') {
    return {
      ok: false,
      mensagem:
        `${modo.pendente ? 'O contrato desta SPEC veio a CONFIRMAR PELA ARQUITETA (a PO não procurou os consumidores): complete-o agora, depois de procurar_consumidores. ' : ''}Falta o campo "contrato": esta atividade é de desenvolvimento num projeto com ${nomes.length} repositórios (${nomes.join(', ')}), e a SPEC só vai ao Jean com a declaração de contrato — ` +
        'se a atividade muda rota, campo, retorno, componente ou tipo que OUTRO repositório usa, quem usa precisa estar listado ANTES da SPEC, não achado no review. ' +
        '(Foi assim que trocar `id` por `codcadgeral` na busca da Api quebrou o Web: o discovery olhou só a Api e o consumidor só apareceu no review seguinte.) ' +
        ensinoDoContrato(nomes) +
        ' NADA foi enviado ao Jean.'
    }
  }
  const contrato = normalizar(bruto as Record<string, unknown>)
  // A Arquiteta completando o que a PO deixou pendente: a PO não procurou, então aqui a procura é obrigatória MESMO com `muda: false`
  // (foi `muda: false` sem olhar que a PO declarou na REIN, 27/10). O que sai daqui leva `confirmarPelaArquiteta` e perde o pendente.
  if (modo.pendente && procuras.length === 0) {
    return {
      ok: false,
      mensagem:
        'O contrato desta SPEC veio a CONFIRMAR PELA ARQUITETA (a PO não procura consumidores) e procurar_consumidores NÃO rodou nesta atividade — nem para declarar muda: false. ' +
        'Chame procurar_consumidores com o nome inteiro do que muda (o campo, a rota, o componente ou o tipo; ela procura em todos os repositórios, os só leitura também) e declare a partir do que ela devolveu. NADA foi enviado ao Jean.'
    }
  }
  const confirmada = (c: ContratoDaSpec): ContratoDaSpec => (modo.pendente ? { ...c, confirmarPelaArquiteta: true } : c)
  if (!contrato.muda) return { ok: true, contrato: confirmada({ muda: false, ...(contrato.oQue ? { oQue: contrato.oQue } : {}), consumidores: [] }) }

  // AJ (REIN, 28/10): tudo o que está errado volta de UMA vez. A Arquiteta regera o pedido inteiro do aprovar_plano (~10 mil
  // caracteres, ~35 s de Opus) a cada recusa, e a primeira atividade real levou três voltas por três campos diferentes.
  const problemas: string[] = []
  if (contrato.nasceEm) {
    const nome = resolverNomeDoRepositorio(contrato.nasceEm, nomes)
    if (nome) contrato.nasceEm = nome
    else problemas.push(`contrato.nasce_em: o repositório "${contrato.nasceEm}" não existe neste projeto (os que existem: ${nomes.join(', ')}).`)
  }
  if ((contrato.oQue ?? '').length < 10) {
    problemas.push(`contrato.muda é true, mas falta "o_que": diga em uma frase o que muda no contrato (o campo, a rota, o retorno, o componente) e de qual para qual. ${ensinoDoContrato(nomes)}`)
  }
  for (const [i, c] of contrato.consumidores.entries()) {
    const nome = resolverNomeDoRepositorio(c.repositorio, nomes)
    if (nome) c.repositorio = nome
    else problemas.push(`contrato.consumidores[${i}]: o repositório "${c.repositorio}" não existe neste projeto (os que existem: ${nomes.join(', ')}).`)
    if (!c.onde) problemas.push(`contrato.consumidores[${i}] (${c.repositorio}): falta "onde" — o arquivo:linha de quem usa, ou "nenhum".`)
    if (c.comoProcurei.length < 10) {
      problemas.push(
        `contrato.consumidores[${i}] (${c.repositorio}): "como_procurei" está vazio ou curto demais — diga o que você procurou e onde (os termos do procurar_consumidores, os arquivos que leu)${NENHUM.test(c.onde) ? '; "nenhum" sem dizer como chegou nele não é declaração' : ''}.`
      )
    }
  }
  const origem = contrato.nasceEm ?? [...procuras].reverse().find((p) => p.origem)?.origem
  const faltam = nomes.filter((n) => n !== origem && !contrato.consumidores.some((c) => c.repositorio === n))
  if (faltam.length > 0) {
    problemas.push(
      `contrato.consumidores não cobre ${faltam.length === 1 ? 'o repositório' : 'os repositórios'} ${faltam.join(', ')}: com muda: true precisa haver UMA entrada para CADA outro repositório do projeto` +
        `${origem ? ` (menos ${origem}, onde a mudança nasce)` : ' — diga em "nasce_em" onde a mudança nasce, e só ele fica de fora'}. ` +
        'Sem consumidor lá, a entrada diz onde: "nenhum" e em como_procurei como você procurou. ' +
        ensinoDoContrato(nomes)
    )
  }
  if (procuras.length === 0) {
    problemas.push(
      'contrato.muda é true, mas procurar_consumidores NÃO rodou nesta atividade. A declaração de consumidores é de quem procurou, não de quem lembrou: ' +
        'chame procurar_consumidores com os termos do contrato que muda (o nome do campo, da rota, do componente ou do tipo) — ela procura em todos os repositórios, inclusive os só leitura — e declare a partir do que ela devolveu.'
    )
  }
  // `problemas` à parte: quem junta recusas de vários campos (o handler de aprovar_plano) os lista um a um, sem lista dentro de lista.
  if (problemas.length > 0) return { ok: false, mensagem: `${juntarProblemas('no contrato', problemas)} NADA foi enviado ao Jean.`, problemas }
  return { ok: true, contrato: confirmada(contrato) }
}

/**
 * Vários problemas numa recusa só (AJ): um vira a frase de sempre; mais de um vira uma lista numerada, para a chamada
 * seguinte corrigir tudo de uma vez. `onde` é o complemento ("no contrato", "neste pedido").
 */
export function juntarProblemas(onde: string, problemas: string[]): string {
  if (problemas.length === 1) return problemas[0]!
  return `${problemas.length} problemas ${onde}, de uma vez — corrija todos e chame de novo:\n${problemas.map((p, i) => `${i + 1}. ${p}`).join('\n')}`
}

/**
 * O nome do repositório como está na ficha, a partir do que a Arquiteta escreveu. Ela escreve "Ctrle (api/v1, branch 6.6.0.1)"
 * querendo dizer "Ctrle" (REIN, 28/10): o nome da ficha vale como prefixo, desde que o que segue não seja letra nem número
 * ("Ctrle7Web" não é "Ctrle"). Mais de um candidato: o mais longo. `null` quando nada casa.
 */
function resolverNomeDoRepositorio(escrito: string, nomes: string[]): string | null {
  if (nomes.includes(escrito)) return escrito
  const candidatos = nomes.filter((n) => escrito.startsWith(n) && !/^[\p{L}\p{N}]/u.test(escrito.slice(n.length)))
  if (candidatos.length === 0) return null
  return candidatos.reduce((maior, n) => (n.length > maior.length ? n : maior))
}

/**
 * O gate da declaração DA PO (REIN 27/10 23:57). A PO decide o comportamento e não procura consumidores — `procurar_consumidores` é da
 * Arquiteta —, então ela só diz SE muda e O QUE muda, e marca `confirmar_pela_arquiteta: true`: o contrato fica pendente e a Arquiteta o
 * completa em `aprovar_plano`. Sem a marca, a recusa diz isso em vez de pedir os consumidores (foi o pedido que levou a PO a declarar
 * `muda: false` sem olhar).
 */
function validarContratoDaPO(bruto: unknown, nomes: string[]): { ok: true; contrato: ContratoDaSpec } | { ok: false; mensagem: string } {
  const ensino =
    'a PO não procura consumidores: declare `contrato: { muda, o_que, confirmar_pela_arquiteta: true }` e deixe a procura para a Arquiteta ' +
    '(`muda: true` se a atividade mexe em rota, campo, retorno, componente ou tipo que OUTRO repositório pode usar — dos que existem aqui: ' + nomes.join(', ') + '; `o_que` diz o que muda, de qual para qual). NADA foi enviado ao Jean.'
  const b = bruto && typeof bruto === 'object' ? (bruto as Record<string, unknown>) : null
  if (!b || typeof b.muda !== 'boolean') {
    return { ok: false, mensagem: `Falta o campo "contrato" (ou ele está sem "muda"): esta atividade é de desenvolvimento num projeto com ${nomes.length} repositórios, e ${ensino}` }
  }
  // 20/11: a PO não pode declarar outra coisa que `true` (a procura é da Arquiteta), então a recusa por campo AUSENTE era pura forma (4 de 9
  // atividades). Ausente vale como `true`; o `false` explícito continua recusado, porque diz que ela quer dispensar a Arquiteta.
  if (b.confirmar_pela_arquiteta !== undefined && b.confirmar_pela_arquiteta !== true) return { ok: false, mensagem: `contrato com "confirmar_pela_arquiteta" diferente de true: ${ensino}` }
  const oQue = typeof b.o_que === 'string' ? b.o_que.trim() : ''
  const nasceEm = typeof b.nasce_em === 'string' ? b.nasce_em.trim() : ''
  if (nasceEm && !nomes.includes(nasceEm)) {
    return { ok: false, mensagem: `contrato.nasce_em: o repositório "${nasceEm}" não existe neste projeto (os que existem: ${nomes.join(', ')}).` }
  }
  if (b.muda && oQue.length < 10) {
    return { ok: false, mensagem: 'contrato.muda é true, mas falta "o_que": diga em uma frase o que muda no contrato (o campo, a rota, o retorno, o componente) e de qual para qual — é o que a Arquiteta vai procurar nos outros repositórios. NADA foi enviado ao Jean.' }
  }
  return {
    ok: true,
    contrato: { muda: b.muda, ...(oQue ? { oQue } : {}), ...(nasceEm ? { nasceEm } : {}), consumidores: [], confirmarPelaArquiteta: true, pendenteDeConsumidores: true }
  }
}

/** A declaração em prosa (markdown): a seção do `SPEC.md`, o cartão do Jean e o pedido do revisor leem este texto. */
export function textoDoContrato(c: ContratoDaSpec): string {
  // O cartão do gate da SPEC (da PO) e a seção do SPEC.md dizem que a procura de consumidores ainda vai acontecer, e por quem.
  if (c.pendenteDeConsumidores) {
    return `**Contrato:** a confirmar pela Arquiteta no plano. ${c.muda ? `A PO diz que a atividade muda contrato que outro repositório pode usar: ${c.oQue ?? '(sem descrição)'}` : `A PO não vê mudança de contrato${c.oQue ? ` (${c.oQue})` : ''}; a Arquiteta confere nos outros repositórios.`}`
  }
  if (!c.muda) return `**Muda contrato que outro repositório use?** Não.${c.oQue ? ` ${c.oQue}` : ''}`
  const linhas = [`**Muda contrato que outro repositório use?** Sim — ${c.oQue ?? '(sem descrição)'}`]
  if (c.nasceEm) linhas.push(`**A mudança nasce em:** ${c.nasceEm}`)
  linhas.push('**Consumidores nos outros repositórios:**')
  for (const x of c.consumidores) linhas.push(`- ${x.repositorio}: ${x.onde} — como procurei: ${x.comoProcurei}`)
  return linhas.join('\n')
}
