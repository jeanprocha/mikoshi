/**
 * G.12.2 (docs/G12-MEMORIA-DO-TRABALHO.md §12.2) — histórico do trabalho de
 * um projeto: a atividade viva e as últimas concluídas de `~/backlog`.
 *
 * Tudo aqui é FUNÇÃO PURA de propósito — nenhum `fs`, nenhum `child_process`.
 * É o que `scripts/testar-memoria-trabalho.mjs` bundla e testa sem SSH nem
 * Electron: o parser da saída remota, o formatador do texto que a ferramenta
 * devolve, e a validação de apelido/slug antes de qualquer coisa virar
 * comando de shell. Quem faz a ida por SSH (uma só, por chamada) é
 * `ProjetosService` (projetos.ts), que monta o script com
 * `construirScriptHistorico`/`construirScriptLeituraAtividade` daqui e manda
 * o resultado bruto de volta para este módulo interpretar.
 *
 * Conferido contra a estrutura real da VPS (2026-09-10, `ssh mikoshi`, só
 * leitura): `~/atividades/dkt-*` tinha TRÊS pastas ao mesmo tempo (uma delas
 * com `estado: "registrada"` — sub-atividade esperando a vez, não a viva de
 * verdade), e `~/backlog/dkt-*` tinha pastas de formatos diferentes — algumas
 * com `atividade.json` completo, outras só com `historico.md` (formato
 * anterior à 8.4b) e uma só com `resumo.md`, sem `atividade.json` nem
 * `historico.md`. O parser trata tudo isso como dado incompleto, nunca como
 * erro — é exatamente o tipo de pasta que este módulo precisa sobreviver.
 */

import type { ItemDoBacklog } from '../shared/types'
import type { Projeto } from './projetos'

/** Apelido de projeto ou slug de atividade — minúsculas, dígitos e hífen, nada mais. */
export const REGEX_APELIDO_OU_SLUG = /^[a-z0-9][a-z0-9-]*$/

/**
 * Valida ANTES de qualquer texto entrar num comando remoto — a régua do
 * G.12.2: "nada de texto do modelo cru dentro do shell remoto". `apelido` e
 * `slug` são os dois únicos campos que os handlers interpolam num script
 * SSH, e os dois passam por aqui primeiro.
 */
export function apelidoValido(s: string): boolean {
  return typeof s === 'string' && s.length >= 2 && s.length <= 60 && REGEX_APELIDO_OU_SLUG.test(s)
}

export function slugValido(s: string): boolean {
  return typeof s === 'string' && s.length >= 3 && s.length <= 150 && REGEX_APELIDO_OU_SLUG.test(s)
}

/** Entre os apelidos registrados, qual é o dono deste slug — pelo prefixo `<apelido>-`, o mais específico primeiro. */
export function acharApelidoDoSlug(slug: string, apelidos: string[]): string | null {
  const candidatos = apelidos.filter((a) => slug === a || slug.startsWith(`${a}-`))
  if (candidatos.length === 0) return null
  return [...candidatos].sort((a, b) => b.length - a.length)[0]
}

// --- 12.2a: historico_do_projeto — uma ida SSH que traz TUDO que bate com o apelido ---

/**
 * Marcadores do script remoto — texto simples, como o resto do classificador
 * de risco/`projetos.ts` já faz (as flags D/S/I de `verificar`, por exemplo).
 * Únicos o bastante para não colidir com markdown ou JSON de verdade.
 */
const MARCA_PASTA = '#--MIKOSHI-PASTA--#'
const MARCA_JSON = '#--MIKOSHI-JSON--#'
const MARCA_HIST = '#--MIKOSHI-HIST--#'
const MARCA_FIM = '#--MIKOSHI-FIM--#'
const MARCA_BACKLOG = '#--MIKOSHI-BACKLOG--#'
/** G.17 §I: a terceira seção — o `.IA/state/backlog.md` do projeto, cru. */
const MARCA_BACKLOG_IA = '#--MIKOSHI-BACKLOG-IA--#'

/**
 * G.17 §I: caminho remoto que vai dentro de aspas simples de um `cat` — o
 * mesmo espírito de `apelidoValido`/`slugValido`, mas para um caminho
 * inteiro (o de `.IA` de um projeto), não um nome curto. Só o alfabeto de um
 * path POSIX comum, e nunca `..` — não é o bastante sozinho (aspas simples já
 * impedem a maior parte de uma injeção), mas é defesa em profundidade barata.
 */
const REGEX_CAMINHO_REMOTO = /^[A-Za-z0-9_./-]+$/

export function caminhoRemotoValido(caminho: string): boolean {
  return (
    typeof caminho === 'string' &&
    caminho.length > 0 &&
    caminho.length <= 500 &&
    REGEX_CAMINHO_REMOTO.test(caminho) &&
    !caminho.includes('..')
  )
}

/**
 * Monta o script de UMA ida SSH (12.2): lê TODAS as pastas que batem com
 * `<apelido>-*` em `~/atividades` — pode haver mais de uma, como a VPS
 * mostrou (sub-atividades "registrada" convivem com a viva de verdade) — e
 * as de `~/backlog`, cada uma com o `atividade.json` inteiro e o FIM do
 * `historico.md`.
 *
 * `for d in "$HOME"/atividades/<apelido>-*` sem match nenhum deixa `d` com o
 * padrão literal (glob não expandiu); `[ -d "$d" ] || continue` descarta esse
 * caso sem precisar de `2>/dev/null || true` como os `cat` deste arquivo
 * fazem — aqui o loop PRECISA rodar mesmo com zero pastas, porque tem mais
 * coisa depois dele no mesmo script.
 *
 * `apelido` chega já validado por `apelidoValido` — quem chama nunca deveria
 * montar este script com um valor cru.
 *
 * G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I): `caminhoIaProjeto`, quando
 * vem (a `.IA` do projeto, de `ProjetosService.caminhoIA`), acrescenta um
 * TERCEIRO bloco na MESMA ida — um `cat` do `.IA/state/backlog.md` do
 * projeto, para "o que está mapeado" trazer também a dívida solta que a
 * Arquiteta escreve fora de qualquer bloco de sub-atividade. As `registrada`
 * de `~/atividades` (a outra metade do que está mapeado) não precisam de
 * bloco novo nenhum: o bloco `atividades` acima já traz TODAS as pastas do
 * projeto — viva, registrada, o que for —, só que `interpretarHistoricoBruto`
 * descartava as `registrada` depois de ler; `interpretarRegistradas`
 * (abaixo) lê as MESMAS pastas brutas para recuperá-las.
 */
export function construirScriptHistorico(apelido: string, caminhoIaProjeto: string | null = null): string {
  // Defesa em profundidade: o apelido entra cru no shell da VPS. As
  // ferramentas já validam, mas o boot e os avisos da arquiteta chegam aqui
  // com o apelido do registro — o montador não confia em quem chama.
  if (!apelidoValido(apelido)) throw new Error(`apelido inválido para script remoto: "${apelido}"`)
  const bloco = (raiz: string, caudaHistorico: number): string =>
    `for d in "$HOME"/${raiz}/${apelido}-*; do [ -d "$d" ] || continue; ` +
    `echo '${MARCA_PASTA}'"$d"; ` +
    `echo '${MARCA_JSON}'; cat "$d/atividade.json" 2>/dev/null; ` +
    `echo '${MARCA_HIST}'; tail -c ${caudaHistorico} "$d/historico.md" 2>/dev/null; ` +
    `echo '${MARCA_FIM}'; done`
  const blocoBacklogIa =
    caminhoIaProjeto && caminhoRemotoValido(caminhoIaProjeto)
      ? `cat '${caminhoIaProjeto}/state/backlog.md' 2>/dev/null || true`
      : `: # sem .IA remota válida para este projeto`
  return (
    `${bloco('atividades', 3000)}\n` +
    `echo '${MARCA_BACKLOG}'\n${bloco('backlog', 1500)}\n` +
    `echo '${MARCA_BACKLOG_IA}'\n${blocoBacklogIa}`
  )
}

export type RegistroBruto = { pasta: string; jsonBruto: string; historicoBruto: string }

function extrairRegistros(bloco: string): RegistroBruto[] {
  const registros: RegistroBruto[] = []
  for (const parte of bloco.split(MARCA_PASTA).slice(1)) {
    const semFim = parte.split(MARCA_FIM)[0] ?? ''
    const [antesHist, historicoBruto = ''] = semFim.split(MARCA_HIST)
    const [pastaLinha, jsonBruto = ''] = antesHist.split(MARCA_JSON)
    registros.push({
      pasta: pastaLinha.trim(),
      jsonBruto: jsonBruto.trim(),
      historicoBruto: historicoBruto.trim()
    })
  }
  return registros
}

/**
 * Desfaz `construirScriptHistorico`: a saída bruta do SSH vira duas listas de
 * pastas e o texto cru do `.IA/state/backlog.md` (G.17 §I — `''` quando o
 * projeto não tinha `.IA` remota, ou o arquivo não existia: mesmo `|| true`
 * de sempre, nunca vira erro).
 */
export function parsearSaidaHistorico(saida: string): {
  viva: RegistroBruto[]
  backlog: RegistroBruto[]
  backlogIaBruto: string
} {
  const [parteViva = '', resto = ''] = saida.split(MARCA_BACKLOG)
  const [parteBacklog = '', parteBacklogIa = ''] = resto.split(MARCA_BACKLOG_IA)
  return {
    viva: extrairRegistros(parteViva),
    backlog: extrairRegistros(parteBacklog),
    backlogIaBruto: parteBacklogIa.trim()
  }
}

/** G.17 §I: de onde uma sub-atividade `registrada` veio — o campo `origem` que `registrarSubAtividade` (atividades.ts) grava no `atividade.json` dela. */
export type OrigemAtividade = { slug: string; titulo: string; motivo: string }

export type AtividadeInterpretada = {
  slug: string
  titulo: string
  estado: string
  /** Do `atividade.json`, quando existe — é a chave de ordenação preferida. */
  concluidaEm: string | null
  /** `AAAA-MM-DD` extraído do SLUG — a rede de segurança quando não há `atividade.json` (formato anterior à 8.4b, achado na VPS). */
  dataSlug: string | null
  /** As últimas linhas não-vazias do fim do `historico.md`, resumidas — '' quando o arquivo não existe. */
  resumoHistorico: string
  temAtividadeJson: boolean
  /** G.17 §I: só preenchido quando é uma sub-atividade `registrada` E o `atividade.json` trouxe `origem`. */
  origem: OrigemAtividade | null
}

function extrairDataDoSlug(slug: string, apelido: string): string | null {
  const prefixo = `${apelido}-`
  if (!slug.startsWith(prefixo)) return null
  const m = slug.slice(prefixo.length).match(/^(\d{4}-\d{2}-\d{2})-/)
  return m ? m[1] : null
}

/** Título legível a partir do slug, para quando não há `atividade.json` (ou ele não trouxe `titulo`). */
function tituloDoSlug(slug: string, apelido: string, dataSlug: string | null): string {
  const prefixo = `${apelido}-`
  let resto = slug.startsWith(prefixo) ? slug.slice(prefixo.length) : slug
  if (dataSlug && resto.startsWith(`${dataSlug}-`)) resto = resto.slice(dataSlug.length + 1)
  const legivel = resto.replace(/-/g, ' ').trim()
  return legivel ? legivel.charAt(0).toUpperCase() + legivel.slice(1) : slug
}

const LIMITE_RESUMO_HISTORICO = 600

/** As últimas linhas não-vazias do fim de um `historico.md`, para caber numa ou duas linhas do resultado. */
export function resumirHistorico(bruto: string): string {
  const linhas = bruto
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (linhas.length === 0) return ''
  const cauda = linhas.slice(-8).join(' ')
  return cauda.length > LIMITE_RESUMO_HISTORICO ? `…${cauda.slice(-LIMITE_RESUMO_HISTORICO)}` : cauda
}

/** Um registro bruto (uma pasta) interpretado — nunca lança: `atividade.json` ausente ou ilegível vira campo vazio, não erro. */
export function interpretarRegistro(registro: RegistroBruto, apelido: string): AtividadeInterpretada {
  const slug = registro.pasta.split('/').filter(Boolean).pop() ?? registro.pasta
  let titulo = ''
  let estado = ''
  let concluidaEm: string | null = null
  let temAtividadeJson = false

  let origem: OrigemAtividade | null = null
  const jsonTexto = registro.jsonBruto.trim()
  if (jsonTexto) {
    try {
      const j = JSON.parse(jsonTexto) as Record<string, unknown>
      temAtividadeJson = true
      if (typeof j.titulo === 'string') titulo = j.titulo
      if (typeof j.estado === 'string') estado = j.estado
      if (typeof j.concluidaEm === 'string') concluidaEm = j.concluidaEm
      // G.17 §I: `origem` só interessa em forma completa — um objeto pela
      // metade (slug sem motivo, por ex.) não ajuda o Jean a entender de onde
      // veio, então fica `null` como se não tivesse vindo.
      if (j.origem && typeof j.origem === 'object') {
        const o = j.origem as Record<string, unknown>
        if (typeof o.slug === 'string' && typeof o.titulo === 'string' && typeof o.motivo === 'string') {
          origem = { slug: o.slug, titulo: o.titulo, motivo: o.motivo }
        }
      }
    } catch {
      // atividade.json presente mas ilegível (truncado, corrompido) — segue com os campos vazios, não derruba a leitura do resto.
    }
  }

  const dataSlug = extrairDataDoSlug(slug, apelido)
  if (!titulo) titulo = tituloDoSlug(slug, apelido, dataSlug)
  if (!estado) estado = temAtividadeJson ? 'desconhecido' : 'desconhecido (sem atividade.json)'

  return {
    slug,
    titulo,
    estado,
    concluidaEm,
    dataSlug,
    resumoHistorico: resumirHistorico(registro.historicoBruto),
    temAtividadeJson,
    origem
  }
}

/** Mais recente primeiro — `concluidaEm` (do `atividade.json`) quando existe, senão a data do slug. Nunca por mtime (o pedido explícito do G.12.2). */
export function ordenarConcluidas(atividades: AtividadeInterpretada[]): AtividadeInterpretada[] {
  const chave = (a: AtividadeInterpretada): string =>
    a.concluidaEm ?? (a.dataSlug ? `${a.dataSlug}T00:00:00.000Z` : '0000-00-00T00:00:00.000Z')
  return [...atividades].sort((x, y) => {
    const cx = chave(x)
    const cy = chave(y)
    return cx < cy ? 1 : cx > cy ? -1 : 0
  })
}

/** `quantas` do schema: padrão 5, teto 20, nunca menos que 1 — mesmo se vier fracionário ou fora da faixa. */
export function clamparQuantas(n?: number): number {
  if (!Number.isFinite(n)) return 5
  return Math.min(20, Math.max(1, Math.trunc(n as number)))
}

/** Estados que NÃO são "a atividade viva" — mesmo critério de `obterAtiva()` em atividades.ts. */
const ESTADOS_QUE_NAO_SAO_A_VIVA = new Set(['concluida', 'cancelada', 'registrada'])

/**
 * G.17 §I: entre as MESMAS pastas brutas de `~/atividades/<apelido>-*` que
 * `interpretarHistoricoBruto` já lê (uma ida SSH só, nenhuma nova), separa as
 * `registrada` — achados que viraram outra atividade e estão esperando a vez
 * (`registrarSubAtividade`, atividades.ts). Mais recente primeiro, mesma
 * régua de `ordenarConcluidas` (a única data que uma `registrada` tem é a do
 * slug — ela nunca chega a ganhar `concluidaEm`).
 */
export function interpretarRegistradas(vivaBruta: RegistroBruto[], apelido: string): AtividadeInterpretada[] {
  const todas = vivaBruta.map((r) => interpretarRegistro(r, apelido))
  return ordenarConcluidas(todas.filter((a) => a.estado === 'registrada'))
}

const LIMITE_ITEM_DIVIDA = 4000

/**
 * G.17 §I: as linhas soltas de "# Dívida conhecida" (`.IA/state/backlog.md`)
 * — a dívida que a Arquiteta anota fora de qualquer sub-atividade registrada.
 * Remove primeiro os blocos `<!-- sub-atividade:… --> … <!-- /sub-atividade:…
 * -->` (mesmo par de marcadores que `marcarNoBacklogDoProjeto`, atividades.ts,
 * escreve): o que está dentro deles já apareceu em `interpretarRegistradas` —
 * contar de novo aqui duplicaria.
 *
 * O resto do arquivo é lido como bullets de markdown: uma linha começando com
 * `- ` abre um item novo; as linhas seguintes, indentadas ou não, que não
 * comecem com `- ` são a CONTINUAÇÃO do mesmo item (o `backlog.md` real do
 * laboratório quebra frases longas assim) — juntadas com espaço, não com
 * quebra de linha, para o item virar uma linha só no texto final. Uma linha
 * em branco fecha o item atual. Cabeçalho (`#`) e o front-matter (`---`) do
 * topo nunca abrem item nenhum (não começam com `- `), então são ignorados
 * sem tratamento especial.
 */
export function extrairDividaSolta(markdown: string): string[] {
  const semSubAtividades = markdown.replace(
    /<!--\s*sub-atividade:[^>]*?-->[\s\S]*?<!--\s*\/sub-atividade:[^>]*?-->/g,
    ''
  )
  const itens: string[] = []
  let atual: string[] | null = null
  const fechar = (): void => {
    if (atual && atual.length > 0) {
      const texto = atual.join(' ').replace(/\s+/g, ' ').trim()
      if (texto) itens.push(texto.length > LIMITE_ITEM_DIVIDA ? `${texto.slice(0, LIMITE_ITEM_DIVIDA)}…` : texto)
    }
    atual = null
  }
  for (const linhaBruta of semSubAtividades.split('\n')) {
    const linha = linhaBruta.trimEnd()
    const inicioDeItem = linha.match(/^\s*-\s+(.*)$/)
    if (inicioDeItem) {
      fechar()
      atual = [inicioDeItem[1]]
    } else if (!linha.trim()) {
      fechar()
    } else if (atual) {
      atual.push(linha.trim())
    }
    // linha não vazia sem item aberto (cabeçalho, front-matter): ignorada.
  }
  fechar()
  return itens
}

/** Uma linha só, sem quebra, cortada a `limite` chars — o `motivo` de uma sub-atividade pode ter parágrafos inteiros (o campo é livre em `registrarSubAtividade`). */
export function resumirMotivo(motivo: string, limite = 200): string {
  const linha = motivo.replace(/\s+/g, ' ').trim()
  return linha.length > limite ? `${linha.slice(0, limite)}…` : linha
}

/**
 * Junta parser + interpretação + a escolha de qual pasta é "a viva" — a
 * MESMA lógica usada tanto por `historico_do_projeto` (a ferramenta) quanto
 * por `atualizarMemoriaDeTrabalho` (memoriaTrabalho.ts, 12.3), para as duas
 * nunca divergirem sobre o que é a atividade viva de um projeto.
 *
 * `concluidas` sai por inteiro, ordenada — quem chama decide quantas usar
 * (`clamparQuantas` para a ferramenta, um teto fixo para o arquivo de
 * memória). G.17 §I: `registradas` (achados esperando a vez) e `dividaSolta`
 * (linhas soltas do `.IA/state/backlog.md`) são os dois lados de "o que está
 * mapeado" — aditivos, quem não usa (`atualizarMemoriaDeTrabalho` também os
 * ignora se quiser) continua funcionando exatamente como antes.
 */
export function interpretarHistoricoBruto(
  bruto: string,
  apelido: string
): {
  viva: AtividadeInterpretada | null
  concluidas: AtividadeInterpretada[]
  registradas: AtividadeInterpretada[]
  dividaSolta: string[]
} {
  const { viva: vivaBruta, backlog: backlogBruta, backlogIaBruto } = parsearSaidaHistorico(bruto)
  const vivaCandidatas = vivaBruta
    .map((r) => interpretarRegistro(r, apelido))
    .filter((a) => !ESTADOS_QUE_NAO_SAO_A_VIVA.has(a.estado))
    .sort((a, b) => a.slug.localeCompare(b.slug)) // mesma ordem de obterAtiva (atividades.ts): pastas.sort(), a primeira que sobrar
  const concluidas = ordenarConcluidas(backlogBruta.map((r) => interpretarRegistro(r, apelido)))
  const registradas = interpretarRegistradas(vivaBruta, apelido)
  const dividaSolta = extrairDividaSolta(backlogIaBruto)
  return { viva: vivaCandidatas[0] ?? null, concluidas, registradas, dividaSolta }
}

/** O texto que `historico_do_projeto` devolve ao modelo. */
export function formatarHistoricoDoProjeto(input: {
  apelido: string
  viva: AtividadeInterpretada | null
  concluidas: AtividadeInterpretada[]
  /** G.17 §I — opcional: quem não passa (nenhum chamador antigo) só não ganha a terceira seção. */
  registradas?: AtividadeInterpretada[]
  dividaSolta?: string[]
}): string {
  const { apelido, viva, concluidas } = input
  const registradas = input.registradas ?? []
  const dividaSolta = input.dividaSolta ?? []
  const partes: string[] = []

  partes.push(
    viva
      ? `Atividade viva em "${apelido}": ${viva.titulo} (estado: ${viva.estado})${viva.resumoHistorico ? `\n${viva.resumoHistorico}` : ''}`
      : `Nenhuma atividade viva em "${apelido}" agora.`
  )

  if (concluidas.length === 0) {
    partes.push(`Nenhuma atividade concluída encontrada em ~/backlog para "${apelido}".`)
  } else {
    const linhas = concluidas.map((a, i) => {
      const data = a.concluidaEm?.slice(0, 10) ?? a.dataSlug ?? '(data desconhecida)'
      const resumo = a.resumoHistorico ? `\n   ${a.resumoHistorico}` : ''
      return `${i + 1}. ${data} — ${a.titulo}${rotuloEstadoConcluida(a)}${resumo}`
    })
    partes.push(`Últimas ${concluidas.length} concluída(s) em "${apelido}":\n${linhas.join('\n')}`)
  }

  // G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I): "quais pontos de evolução
  // já estão mapeados" — achados que viraram outra atividade (ainda não
  // começaram) mais a dívida solta que a Arquiteta escreveu fora de qualquer
  // sub-atividade. Só aparece quando há algo dos dois lados — projeto limpo
  // não ganha uma seção vazia.
  if (registradas.length > 0 || dividaSolta.length > 0) {
    const contagem = `${registradas.length} mapeada${registradas.length === 1 ? '' : 's'} · ${dividaSolta.length} linha${dividaSolta.length === 1 ? '' : 's'} de dívida`
    const linhasRegistradas = registradas.map((a, i) => {
      const data = a.dataSlug ?? '(data desconhecida)'
      const origemTxt = a.origem
        ? ` — achado durante "${a.origem.titulo}": ${resumirMotivo(a.origem.motivo)}`
        : ''
      return `${i + 1}. ${data} — ${a.titulo} (\`${a.slug}\`)${origemTxt}`
    })
    const linhasDivida = dividaSolta.map((linha) => `- ${linha}`)
    const corpo = [...linhasRegistradas, ...linhasDivida].join('\n')
    partes.push(`Mapeado, esperando a vez em "${apelido}" (${contagem}):\n${corpo}`)
  }

  return partes.join('\n\n')
}

/** O conteúdo de `~/Mikoshi/memoria/projetos/<apelido>.md` (12.3) — compacto, uma linha por atividade, para caber no bloco de memória de toda sessão. */
/**
 * O estado entre parênteses só quando diz alguma coisa: numa lista de
 * concluídas, "concluida" é redundante, e "desconhecido" (formato antigo, sem
 * `atividade.json` — a maioria do backlog da DKT antes da 8.4b) é ruído
 * repetido linha a linha. "cancelada" continua aparecendo.
 */
function rotuloEstadoConcluida(a: AtividadeInterpretada): string {
  return a.estado === 'concluida' || a.estado.startsWith('desconhecido') ? '' : ` (${a.estado})`
}

/** G.17 §I: teto de quantas `registrada` entram no arquivo de memória — mesmo espírito de `CONCLUIDAS_NO_ARQUIVO` (memoriaTrabalho.ts), só que fixo aqui porque quem chama não pede uma quantidade. */
const TETO_REGISTRADAS_MEMORIA = 10

export function formatarArquivoDeMemoriaDoProjeto(input: {
  apelido: string
  viva: AtividadeInterpretada | null
  concluidas: AtividadeInterpretada[]
  /** G.17 §I — opcional: quem não passa (nenhum chamador antigo) só não ganha a seção "mapeado". */
  registradas?: AtividadeInterpretada[]
}): string {
  const { apelido, viva, concluidas } = input
  const registradas = input.registradas ?? []
  const linhas: string[] = [`# ${apelido} — memória do trabalho`, '']
  linhas.push(viva ? `Viva: ${viva.titulo} (${viva.estado})` : 'Viva: nenhuma atividade em andamento agora.')
  linhas.push('')
  linhas.push('Últimas concluídas:')
  if (concluidas.length === 0) {
    linhas.push('- (nenhuma ainda)')
  } else {
    for (const a of concluidas) {
      const data = a.concluidaEm?.slice(0, 10) ?? a.dataSlug ?? '?'
      linhas.push(`- ${data} — ${a.titulo}${rotuloEstadoConcluida(a)}`)
    }
  }
  // G.17 §I: achados mapeados, esperando a vez — a metade de "o que está
  // mapeado" que nasce de `atividade.json` (a outra metade, a dívida solta do
  // `.IA/state/backlog.md`, não entra aqui: este arquivo é POR PROJETO E
  // ALIMENTADO POR `buscarHistoricoBruto`, que já lê a `.IA` certa; manter a
  // memória compacta pesou mais que repetir a dívida solta em dois lugares).
  if (registradas.length > 0) {
    linhas.push('')
    linhas.push('Mapeado, esperando a vez:')
    for (const a of registradas.slice(0, TETO_REGISTRADAS_MEMORIA)) {
      const origemTxt = a.origem ? ` (achado durante "${a.origem.titulo}")` : ''
      linhas.push(`- ${a.titulo}${origemTxt}`)
    }
    if (registradas.length > TETO_REGISTRADAS_MEMORIA) {
      linhas.push(`- … e mais ${registradas.length - TETO_REGISTRADAS_MEMORIA}`)
    }
  }
  return linhas.join('\n') + '\n'
}

// --- 12.2b: ler_atividade — SPEC.md/PLAN.md/historico.md/REVIEW.md de uma atividade específica ---

/**
 * `REVIEW.md` entrou aqui em G.13 §13 (docs/G13-PALCO-NO-USO-REAL.md §13):
 * o veredito do review — de fase ou final — agora vira arquivo na pasta da
 * atividade (`src/main/atividades.ts#registrarReview`), e é um documento tão
 * válido quanto os outros três para quem lê a atividade de fora. Atividade
 * antiga sem review nenhum continua sem o arquivo — o `cat` abaixo devolve
 * vazio, mesmo caso de uma atividade sem `historico.md` ainda.
 */
export type ArquivoDeAtividade = 'SPEC.md' | 'PLAN.md' | 'historico.md' | 'REVIEW.md'

/**
 * Monta o script de UMA ida SSH: tenta `~/atividades/<slug>/<arquivo>`
 * primeiro (a viva), depois `~/backlog/<slug>/<arquivo>`. `slug` e `arquivo`
 * chegam validados — `slug` por `slugValido`, `arquivo` pelo enum do zod na
 * ferramenta (só quatro valores fixos possíveis).
 */
export function construirScriptLeituraAtividade(slug: string, arquivo: ArquivoDeAtividade): string {
  // Mesma defesa de `construirScriptHistorico`: slug e arquivo entram crus no shell remoto.
  if (!slugValido(slug)) throw new Error(`slug inválido para script remoto: "${slug}"`)
  if (
    arquivo !== 'SPEC.md' &&
    arquivo !== 'PLAN.md' &&
    arquivo !== 'historico.md' &&
    arquivo !== 'REVIEW.md'
  ) {
    throw new Error(`arquivo de atividade inválido: "${arquivo}"`)
  }
  return [
    `if [ -f "$HOME/atividades/${slug}/${arquivo}" ]; then`,
    `  echo 'ORIGEM:viva'`,
    `  echo "PASTA:$HOME/atividades/${slug}"`,
    `  cat "$HOME/atividades/${slug}/${arquivo}"`,
    `elif [ -f "$HOME/backlog/${slug}/${arquivo}" ]; then`,
    `  echo 'ORIGEM:backlog'`,
    `  echo "PASTA:$HOME/backlog/${slug}"`,
    `  cat "$HOME/backlog/${slug}/${arquivo}"`,
    `else`,
    `  echo 'ORIGEM:nenhuma'`,
    `fi`
  ].join('\n')
}

export type LeituraDeAtividade = { origem: 'viva' | 'backlog'; pasta: string; conteudo: string }

/** Desfaz `construirScriptLeituraAtividade`. `null` quando o arquivo não existe em nenhum dos dois lugares. */
export function interpretarSaidaLeituraAtividade(saida: string): LeituraDeAtividade | null {
  const nl1 = saida.indexOf('\n')
  const linha1 = (nl1 === -1 ? saida : saida.slice(0, nl1)).trim()
  if (linha1 !== 'ORIGEM:viva' && linha1 !== 'ORIGEM:backlog') return null
  const origem = linha1 === 'ORIGEM:viva' ? 'viva' : 'backlog'

  const resto = nl1 === -1 ? '' : saida.slice(nl1 + 1)
  const nl2 = resto.indexOf('\n')
  const linha2 = (nl2 === -1 ? resto : resto.slice(0, nl2)).trim()
  const pasta = linha2.startsWith('PASTA:') ? linha2.slice('PASTA:'.length) : ''
  const conteudo = nl2 === -1 ? '' : resto.slice(nl2 + 1)

  return { origem, pasta, conteudo }
}

const LIMITE_LER_ATIVIDADE = 12_000

/** Trunca o conteúdo de `ler_atividade` em ~12 mil caracteres (o teto do plano). */
export function truncarConteudoDeAtividade(
  conteudo: string,
  limite = LIMITE_LER_ATIVIDADE
): { texto: string; truncado: boolean } {
  if (conteudo.length <= limite) return { texto: conteudo, truncado: false }
  return {
    texto: `${conteudo.slice(0, limite)}\n\n[…truncado — o arquivo tem ${conteudo.length} caracteres…]`,
    truncado: true
  }
}

// --- G.13 item 10 (docs/G13-PALCO-NO-USO-REAL.md): SPEC.md + PLAN.md +
// historico.md da atividade VIVA, numa ida SSH só — o que a aba DOCUMENTO do
// palco lê. Antes disto, `atividade:pedir-doc` (index.ts) lia só o
// `historico.md` da primeira pasta `~/atividades/<apelido>-*` em ordem
// alfabética: vazio durante o planejamento (o `historico.md` só nasce depois
// da primeira fase) e, com sub-atividades "registrada" convivendo (achado na
// VPS, ver o comentário no topo do arquivo), podia pegar a pasta errada. Quem
// chama acha a viva do MESMO jeito que `historico_do_projeto`
// (`buscarHistoricoBruto` + `interpretarHistoricoBruto`, acima) e só então
// pede os três arquivos DESSA pasta especificamente — a viva mora sempre em
// `~/atividades/<slug>` (nunca em `~/backlog`: `interpretarHistoricoBruto` só
// promove a "viva" uma pasta de dentro de `~/atividades`).

const MARCA_SPEC = '#--MIKOSHI-SPEC--#'
const MARCA_PLANO = '#--MIKOSHI-PLANO--#'
const MARCA_HISTORICO = '#--MIKOSHI-DOC-HIST--#'

/**
 * `slug` já chega validado (é o `slug` que `interpretarHistoricoBruto`
 * devolveu) — a checagem aqui é defesa em profundidade, mesma régua de
 * `construirScriptHistorico`/`construirScriptLeituraAtividade`: quem monta
 * script remoto nunca confia cegamente em quem chamou.
 */
export function construirScriptDocumentosAtividade(slug: string): string {
  if (!slugValido(slug)) throw new Error(`slug inválido para script remoto: "${slug}"`)
  // `|| true` em cada `cat`: arquivo ausente é o caso normal (no gate do plano
  // o `historico.md` ainda não nasceu), e o `ssh` devolve o código do ÚLTIMO
  // comando — um `cat` falhando no fim fazia o `execFile` rejeitar e jogava
  // fora o SPEC e o PLAN já lidos (achado de 2026-09-11: aba DOCUMENTO vazia).
  return [
    `echo '${MARCA_SPEC}'`,
    `cat "$HOME/atividades/${slug}/SPEC.md" 2>/dev/null || true`,
    `echo '${MARCA_PLANO}'`,
    `cat "$HOME/atividades/${slug}/PLAN.md" 2>/dev/null || true`,
    `echo '${MARCA_HISTORICO}'`,
    `cat "$HOME/atividades/${slug}/historico.md" 2>/dev/null || true`
  ].join('\n')
}

export type DocumentosAtividade = { spec: string; plano: string; historico: string }

/** Desfaz `construirScriptDocumentosAtividade` — arquivo ausente (`cat` falhou) vira string vazia, nunca erro. */
export function interpretarDocumentosAtividade(saida: string): DocumentosAtividade {
  const [, apósSpec = ''] = saida.split(MARCA_SPEC)
  const [specBruto = '', apósPlano = ''] = apósSpec.split(MARCA_PLANO)
  const [planoBruto = '', historicoBruto = ''] = apósPlano.split(MARCA_HISTORICO)
  return { spec: specBruto.trim(), plano: planoBruto.trim(), historico: historicoBruto.trim() }
}

/**
 * O `markdown` do evento `atividade-doc` (compatibilidade — mesa, Espelho
 * atual): `## SPEC`, `## Plano`, `## Histórico`, só as seções que existirem.
 * `null` quando os três vieram vazios (nem SPEC, nem plano, nem histórico
 * ainda — atividade recém-criada, antes da primeira escrita).
 */
export function formatarDocumentosAtividade(docs: DocumentosAtividade): string | null {
  const partes: string[] = []
  if (docs.spec) partes.push(`## SPEC\n\n${docs.spec}`)
  if (docs.plano) partes.push(`## Plano\n\n${docs.plano}`)
  if (docs.historico) partes.push(`## Histórico\n\n${docs.historico}`)
  return partes.length > 0 ? partes.join('\n\n') : null
}

// --- 12.1: a seção PROJETOS do system prompt ---

/** A primeira frase de um texto livre — para a seção PROJETOS não repetir a nota inteira do projeto. */
export function primeiraFrase(texto: string): string {
  const t = texto.trim()
  if (!t) return ''
  const m = t.match(/^[^.!?\n]+[.!?]?/)
  return (m ? m[0] : t).trim()
}

/**
 * A seção PROJETOS do system prompt (12.1): apelido, onde mora (host
 * "mikoshi" = "a VPS"; "local" = "este PC"; qualquer outro alias = ele
 * mesmo), pasta, e a primeira frase das notas — mais a regra de quando usar
 * `historico_do_projeto`/`ler_atividade` em vez de git ou da sessão do
 * executor.
 *
 * '' quando não há projeto nenhum — `agent.ts` não escreve a seção nesse
 * caso, para não gastar tokens num cabeçalho vazio.
 */
export function formatarSecaoProjetos(
  lista: Array<Pick<Projeto, 'apelido' | 'host' | 'pasta' | 'notas'>>
): string {
  if (lista.length === 0) return ''
  const linhas = lista.map((p) => {
    const onde = p.host === 'mikoshi' ? 'na VPS' : p.host === 'local' ? 'neste PC' : `no host "${p.host}" (SSH)`
    const nota = p.notas ? ` — ${primeiraFrase(p.notas)}` : ''
    return `- ${p.apelido}: mora ${onde} (host "${p.host}"), pasta ${p.pasta}${nota}`
  })
  return (
    'PROJETOS\n' +
    '"a VPS" é o host "mikoshi" — quando o Jean disser "a VPS", é isto, sem precisar explicar.\n' +
    linhas.join('\n') +
    '\n\nPara "última tarefa", "o que foi feito" ou "o que a arquiteta fez" num destes projetos, use historico_do_projeto — NUNCA git, NUNCA a sessão do executor: quem sabe o que ela fez de verdade é o backlog, não o repositório. Para o detalhe de uma atividade específica (SPEC, plano, review ou histórico completo), use ler_atividade. E para pontos de evolução, dívida, melhorias mapeadas, o que ficou para depois → historico_do_projeto, seção \'mapeado\'; nunca git nem sessão do executor. A memória do projeto lista só as registradas — a dívida solta só vem da ferramenta, então chame historico_do_projeto mesmo que a memória já traga algo mapeado; não responda "um ponto" de cabeça.'
  )
}

// --- G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4) — o backlog inteiro,
// de todos os projetos de um host, numa ida SSH só: o seletor "escolha uma
// atividade do backlog" da dock lateral. Ao contrário de
// `construirScriptHistorico` (que filtra por `<apelido>-*`, uma ida por
// projeto), este script percorre TODA `~/backlog/*/` do host de uma vez —
// quem chama (`ProjetosService.buscarBacklogBruto`, projetos.ts) roda uma
// ida por HOST distinto, não uma por projeto, e `interpretarBacklog` decide
// depois a qual projeto cada pasta pertence.

const MARCA_BL_PASTA = '#--MIKOSHI-BL-PASTA--#'
const MARCA_BL_JSON = '#--MIKOSHI-BL-JSON--#'
const MARCA_BL_FIM = '#--MIKOSHI-BL-FIM--#'

/**
 * `for d in "$HOME"/backlog/*\/` (barra final no glob: só casa pasta, nunca
 * um arquivo solto em `~/backlog`) — `d="${d%/}"` tira a barra final antes de
 * imprimir, para `interpretarBacklog` extrair o nome da pasta (o slug) pelo
 * mesmo `split('/').pop()` que o resto deste arquivo já usa. Sem apelido
 * nenhum entrando no comando — nada aqui vem de fora, então não há o que
 * `apelidoValido`/`slugValido` precisem validar ANTES desta função rodar
 * (a defesa em profundidade dos outros `construirScript*` existe porque eles
 * recebem apelido/slug de fora; este não recebe nada).
 */
export function construirScriptBacklog(): string {
  return (
    `for d in "$HOME"/backlog/*/; do [ -d "$d" ] || continue; d="\${d%/}"; ` +
    `echo '${MARCA_BL_PASTA}'"$d"; ` +
    `echo '${MARCA_BL_JSON}'; cat "$d/atividade.json" 2>/dev/null; ` +
    `echo '${MARCA_BL_FIM}'; done`
  )
}

type RegistroBacklogBruto = { pasta: string; jsonBruto: string }

function extrairRegistrosBacklog(saida: string): RegistroBacklogBruto[] {
  const registros: RegistroBacklogBruto[] = []
  for (const parte of saida.split(MARCA_BL_PASTA).slice(1)) {
    const semFim = parte.split(MARCA_BL_FIM)[0] ?? ''
    const [pastaLinha, jsonBruto = ''] = semFim.split(MARCA_BL_JSON)
    registros.push({ pasta: pastaLinha.trim(), jsonBruto: jsonBruto.trim() })
  }
  return registros
}

/**
 * Desfaz `construirScriptBacklog`: cada pasta vira um `ItemDoBacklog`, ou é
 * descartada em silêncio (mesma régua de `interpretarRegistro` — pasta
 * incompleta nunca é erro) quando falta `atividade.json` legível, `titulo`
 * OU `estado` (os dois têm de ser string), ou o nome da pasta não passa em
 * `slugValido`.
 *
 * `apelido`: o campo `projeto` do JSON vence quando é string E está entre
 * `apelidosConhecidos` — senão, o apelido conhecido MAIS LONGO cujo prefixo
 * `<apelido>-` casa o slug (`acharApelidoDoSlug`, já usado por
 * `historico_do_projeto`) — descarta quando nenhum casa. `dataSlug` sai de
 * `extrairDataDoSlug`, a MESMA função que `interpretarRegistro` usa (não há
 * porquê duplicar, as duas moram neste arquivo).
 */
export function interpretarBacklog(saida: string, apelidosConhecidos: string[]): ItemDoBacklog[] {
  const itens: ItemDoBacklog[] = []
  for (const { pasta, jsonBruto } of extrairRegistrosBacklog(saida)) {
    if (!jsonBruto) continue
    let j: Record<string, unknown>
    try {
      j = JSON.parse(jsonBruto) as Record<string, unknown>
    } catch {
      continue
    }
    if (typeof j.titulo !== 'string' || typeof j.estado !== 'string') continue

    const slug = pasta.split('/').filter(Boolean).pop() ?? ''
    if (!slugValido(slug)) continue

    const apelido =
      typeof j.projeto === 'string' && apelidosConhecidos.includes(j.projeto)
        ? j.projeto
        : acharApelidoDoSlug(slug, apelidosConhecidos)
    if (!apelido) continue

    itens.push({
      apelido,
      slug,
      titulo: j.titulo,
      estado: j.estado,
      dataSlug: extrairDataDoSlug(slug, apelido),
      concluidaEm: typeof j.concluidaEm === 'string' ? j.concluidaEm : null
    })
  }
  return ordenarBacklog(itens)
}

/** Mais recente primeiro: `concluidaEm` desc, depois `dataSlug` desc, depois `slug` desc (desempate estável para quando os dois de cima faltam ou empatam). */
export function ordenarBacklog(itens: ItemDoBacklog[]): ItemDoBacklog[] {
  return [...itens].sort((a, b) => {
    const ca = a.concluidaEm ?? ''
    const cb = b.concluidaEm ?? ''
    if (ca !== cb) return ca < cb ? 1 : -1
    const da = a.dataSlug ?? ''
    const db = b.dataSlug ?? ''
    if (da !== db) return da < db ? 1 : -1
    if (a.slug === b.slug) return 0
    return a.slug < b.slug ? 1 : -1
  })
}
