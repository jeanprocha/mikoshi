/**
 * Projeto com VÁRIOS repositórios git (docs/PLANO-MULTI-REPO.md).
 *
 * Um projeto como o REIN tem a pasta do projeto (`~/projetos/rein`, que NÃO é
 * repositório) reunindo vários clones — uns que podem commitar, outros só de
 * referência. Quem declara a lista é a plataforma, no pedido que lança a
 * Arquiteta (`projeto.repositorios`), a partir da ficha; a ponte não adivinha
 * olhando o disco.
 *
 * Regra que protege tudo o que já existe: sem a lista (ou com menos de dois),
 * nada aqui muda o comportamento — `ehMultiRepo` é falso e cada caminho segue
 * o de hoje. Fase 1 do plano: a ponte só CONHECE os repositórios (valida, põe
 * no prompt e no `estado_da_atividade`); as fases seguintes os usam.
 */
import { execFileSync } from 'child_process'
import { isAbsolute, relative, sep } from 'path'
import { pastaIA } from './pastaIA'

export type RepositorioDoProjeto = {
  /** Nome curto, o da pasta do clone (`Ctrle7Api`). */
  nome: string
  /** Caminho absoluto do clone NESTA máquina, dentro da pasta do projeto. */
  pasta: string
  /** De onde nascem as branches das atividades nele. */
  branchBase?: string
  /** Referência: nada de escrita, commit, push, branch ou PR. */
  somenteLeitura?: boolean
  /** Arquivos que não se leem, relativos ao repositório. */
  protegidos?: string[]
  /**
   * 2026-10-22 (fase 1 da REIN): as ÚNICAS pastas em que se escreve neste repositório (ex.: `api/v1` no
   * Ctrl-e — o resto dele é da equipe do Ctrl-e). Ausente = o repositório inteiro, como sempre.
   */
  escritaSoEm?: string[]
  /** O merge na base é do Jean, por PR: a atividade publica a branch e para aí (a Mikoshi não mergeia). */
  mergeDoJean?: boolean
  /**
   * 19/12 (task 22577 da Reforma): a base deste repositório recebe commits de fora da Mikoshi (outra equipe, no Core). Quando a
   * base anda e o git junta sem conflito, a plataforma faz o merge commit no ok do merge, em vez de recusar por não ser
   * avanço rápido. Efeito único: não muda escrita, gancho, PR nem o significado de `mergeDoJean`.
   */
  baseAndaSozinha?: boolean
  /** 15/11: este repositório guarda a base da verdade (docs/) do projeto; vence a heurística do agente de documentação (documentacaoDaVerdade.ts). */
  baseDaVerdade?: boolean
}

export type ResultadoRepositorios = { ok: true; repositorios: RepositorioDoProjeto[] } | { ok: false; motivo: string }

/** Teto de caminhos em `escritaSoEm` (pasta ou arquivo exato). */
export const ESCRITA_SO_EM_MAX = 200

const NOME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/
const BRANCH = /^(?![-/.])(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._/-]{1,120}(?<![/.])$/

/** Um caminho relativo que não sai de onde está (sem `..`, sem raiz). */
function relativoSeguro(c: string): boolean {
  if (!c || c.length > 300 || isAbsolute(c) || c.startsWith('/') || c.startsWith('\\')) return false
  return !c.split(/[\\/]/).some((p) => p === '..' || p === '')
}

/**
 * Confere a lista que veio no pedido. Ausente ou vazia é válida (projeto de uma
 * pasta só). Qualquer item ruim invalida a lista inteira, com o motivo — melhor
 * seguir sem a lista (e avisar) do que trabalhar com metade dela.
 */
export function validarRepositorios(pastaProjeto: string, bruto: unknown): ResultadoRepositorios {
  if (bruto === undefined || bruto === null) return { ok: true, repositorios: [] }
  if (!Array.isArray(bruto)) return { ok: false, motivo: '"repositorios" não é uma lista' }
  if (bruto.length > 20) return { ok: false, motivo: 'mais de 20 repositórios' }
  const nomes = new Set<string>()
  const pastas = new Set<string>()
  const lista: RepositorioDoProjeto[] = []
  for (const [i, item] of bruto.entries()) {
    if (!item || typeof item !== 'object') return { ok: false, motivo: `item ${i + 1} não é um objeto` }
    const r = item as Record<string, unknown>
    const nome = typeof r.nome === 'string' ? r.nome : ''
    if (!NOME.test(nome)) return { ok: false, motivo: `item ${i + 1}: nome inválido (${JSON.stringify(r.nome)})` }
    const pasta = typeof r.pasta === 'string' ? r.pasta : ''
    if (!isAbsolute(pasta)) return { ok: false, motivo: `${nome}: a pasta precisa ser um caminho absoluto` }
    const rel = relative(pastaProjeto, pasta)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return { ok: false, motivo: `${nome}: a pasta ${pasta} não fica dentro da pasta do projeto (${pastaProjeto})` }
    if (nomes.has(nome)) return { ok: false, motivo: `${nome}: nome repetido` }
    if (pastas.has(pasta)) return { ok: false, motivo: `${nome}: pasta repetida` }
    const repo: RepositorioDoProjeto = { nome, pasta }
    if (r.branchBase !== undefined) {
      if (typeof r.branchBase !== 'string' || !BRANCH.test(r.branchBase)) return { ok: false, motivo: `${nome}: branchBase inválida` }
      repo.branchBase = r.branchBase
    }
    if (r.somenteLeitura !== undefined) {
      if (typeof r.somenteLeitura !== 'boolean') return { ok: false, motivo: `${nome}: somenteLeitura precisa ser verdadeiro ou falso` }
      if (r.somenteLeitura) repo.somenteLeitura = true
    }
    if (r.protegidos !== undefined) {
      if (!Array.isArray(r.protegidos) || r.protegidos.length > 50 || r.protegidos.some((p) => typeof p !== 'string' || !relativoSeguro(p)))
        return { ok: false, motivo: `${nome}: lista de protegidos inválida` }
      if (r.protegidos.length) repo.protegidos = [...new Set(r.protegidos as string[])]
    }
    if (r.escritaSoEm !== undefined) {
      // 18/11 (REIN): o teto era 20 e a ficha do Ctrle passou a listar 30 caminhos (o inventário do que é nosso no Ctrl-e,
      // arquivo por arquivo). A lista inteira caía, e a ponte via o projeto como pasta única ("git fetch": not a git repository).
      // O teto só segura lista absurda; o motivo diz o que passou do limite.
      if (!Array.isArray(r.escritaSoEm)) return { ok: false, motivo: `${nome}: "escrita só em" não é uma lista` }
      if (r.escritaSoEm.length > ESCRITA_SO_EM_MAX)
        return { ok: false, motivo: `${nome}: "escrita só em" tem ${r.escritaSoEm.length} caminhos (o máximo é ${ESCRITA_SO_EM_MAX})` }
      const ruim = r.escritaSoEm.find((p) => typeof p !== 'string' || !relativoSeguro(p))
      if (ruim !== undefined) return { ok: false, motivo: `${nome}: caminho inválido em "escrita só em": ${JSON.stringify(ruim)}` }
      if (r.escritaSoEm.length) {
        if (repo.somenteLeitura) return { ok: false, motivo: `${nome}: só leitura e com pastas de escrita ao mesmo tempo` }
        repo.escritaSoEm = [...new Set((r.escritaSoEm as string[]).map((p) => p.replace(/\/+$/, '')))]
      }
    }
    if (r.mergeDoJean !== undefined) {
      if (typeof r.mergeDoJean !== 'boolean') return { ok: false, motivo: `${nome}: mergeDoJean precisa ser verdadeiro ou falso` }
      if (r.mergeDoJean) repo.mergeDoJean = true
    }
    if (r.baseAndaSozinha !== undefined) {
      if (typeof r.baseAndaSozinha !== 'boolean') return { ok: false, motivo: `${nome}: baseAndaSozinha precisa ser verdadeiro ou falso` }
      // Como `escritaSoEm`: repositório só leitura não recebe merge nenhum. Já `mergeDoJean` sem `escritaSoEm` é ACEITO e fica sem efeito
      // (o PR do Jean vence): recusar aqui derrubaria a lista inteira e a atividade não abriria.
      if (r.baseAndaSozinha && repo.somenteLeitura) return { ok: false, motivo: `${nome}: só leitura e base que anda sozinha ao mesmo tempo` }
      if (r.baseAndaSozinha) repo.baseAndaSozinha = true
    }
    if (r.baseDaVerdade !== undefined) {
      if (typeof r.baseDaVerdade !== 'boolean') return { ok: false, motivo: `${nome}: baseDaVerdade precisa ser verdadeiro ou falso` }
      if (r.baseDaVerdade) repo.baseDaVerdade = true
    }
    nomes.add(nome)
    pastas.add(pasta)
    lista.push(repo)
  }
  return { ok: true, repositorios: lista }
}

/** O projeto tem vários repositórios declarados (dois ou mais)? Sem isso, tudo segue como hoje. */
export function ehMultiRepo(projeto: { repositorios?: RepositorioDoProjeto[] } | null | undefined): boolean {
  return (projeto?.repositorios?.length ?? 0) >= 2
}

/**
 * Decisão do Jean (2026-10-25): o merge na base do Ctrle (repositório de outra equipe, em que só se escreve em `api/v1`)
 * passa a ser feito PELA PLATAFORMA, com o ok dele no cartão de merge — antes era à mão, na VPS. O sinal é a ficha que já
 * existe, sem campo novo: `mergeDoJean` (a base travada no git pelo gancho da mikoshi-web) junto de `escritaSoEm` (repositório
 * de outra equipe). `mergeDoJean` sem `escritaSoEm` segue como sempre: o merge é do Jean, por PR, e a atividade só publica a branch.
 */
export function mergePelaPlataforma(r: Pick<RepositorioDoProjeto, 'mergeDoJean' | 'escritaSoEm' | 'somenteLeitura'>): boolean {
  return r.mergeDoJean === true && !r.somenteLeitura && (r.escritaSoEm?.length ?? 0) > 0
}

/**
 * 19/12 (task 22577): o merge deste repositório junta com merge commit quando a base andou? Vale para o de outra equipe
 * (`mergePelaPlataforma`) e para o marcado `baseAndaSozinha`. `mergeDoJean` sem `escritaSoEm` segue sendo PR do Jean e a marca
 * não tem efeito ali; só leitura nunca mergeia.
 */
export function juntaComMergeCommit(r: Pick<RepositorioDoProjeto, 'mergeDoJean' | 'escritaSoEm' | 'somenteLeitura' | 'baseAndaSozinha'>): boolean {
  if (r.somenteLeitura) return false
  if (mergePelaPlataforma(r)) return true
  return r.baseAndaSozinha === true && !r.mergeDoJean
}

const descrever = (r: RepositorioDoProjeto): string =>
  [
    `\`${r.nome}\` — \`${r.pasta}\``,
    r.somenteLeitura ? '**só leitura** (referência: nada de escrita, commit, push, branch ou PR)' : `base \`${r.branchBase ?? '?'}\``,
    r.protegidos?.length ? `**não leia, não abra e não cite**: ${r.protegidos.map((p) => `\`${p}\``).join(', ')}` : '',
    r.escritaSoEm?.length ? `**escrita só em** ${r.escritaSoEm.map((p) => `\`${p}/\``).join(', ')} (o resto do repositório é só leitura)` : '',
    mergePelaPlataforma(r)
      ? '**o merge na base é feito pela plataforma, com o ok do Jean no cartão de merge ao concluir**: a atividade publica a branch; agente nenhum empurra para a base'
      : r.mergeDoJean
        ? '**o merge é do Jean, por PR**: a atividade publica a branch e para aí'
        : '',
    // O texto diz a verdade nos dois casos: com `mergeDoJean` sem pasta de escrita o PR vence e a marca não vale.
    r.baseAndaSozinha && juntaComMergeCommit(r) && !mergePelaPlataforma(r)
      ? '**a base recebe commits de fora da Mikoshi**: se ela andar e o git juntar sem conflito, o merge na conclusão é um merge commit feito pela plataforma (com o ok do Jean); conflito pede uma fase aqui para trazer `origin/<base>` para a branch'
      : ''
  ]
    .filter(Boolean)
    .join(' · ')

/**
 * O bloco do prompt da Arquiteta com os repositórios. Vazio para projeto de uma
 * pasta só — o prompt desses projetos fica idêntico ao de antes.
 */
export function blocoRepositorios(projeto: { pasta: string; repositorios?: RepositorioDoProjeto[] } | null | undefined): string {
  if (!projeto || !ehMultiRepo(projeto)) return ''
  const linhas = projeto.repositorios!.map((r) => `- ${descrever(r)}`).join('\n')
  return `\n\n## Repositórios deste projeto

Este projeto tem VÁRIOS repositórios git. A pasta do projeto (\`${projeto.pasta}\`) NÃO é um repositório: ela só reúne os clones.

${linhas}

Todo comando git vale para UM repositório: use a pasta dele (\`git -C <pasta> …\`), nunca a pasta do projeto. A documentação (.IA) de cada repositório fica em \`<pasta>/docs/.IA\`; a do projeto, em \`${pastaIA(projeto.pasta)}\`.`
}

/** Uma linha para o `estado_da_atividade`: os repositórios, de relance. Vazia para projeto de uma pasta só. */
export function resumoRepositorios(projeto: { repositorios?: RepositorioDoProjeto[] } | null | undefined): string {
  if (!ehMultiRepo(projeto)) return ''
  const itens = projeto!.repositorios!.map((r) => `${r.nome} (${r.somenteLeitura ? 'só leitura' : `base ${r.branchBase ?? '?'}`})`)
  return `\nRepositórios: ${itens.join(', ')} — a pasta do projeto não é repositório; git vale para um repositório por vez.`
}

/** O repositório que contém um caminho absoluto, se algum contém. */
export function repositorioDe(projeto: { repositorios?: RepositorioDoProjeto[] } | null | undefined, caminho: string): RepositorioDoProjeto | null {
  for (const r of projeto?.repositorios ?? []) {
    if (caminho === r.pasta || caminho.startsWith(r.pasta.endsWith(sep) ? r.pasta : r.pasta + sep) || caminho.startsWith(r.pasta + '/')) return r
  }
  return null
}

/** O repositório pelo nome, num projeto com vários. */
export function repositorioPorNome(projeto: { repositorios?: RepositorioDoProjeto[] } | null | undefined, nome: string | undefined): RepositorioDoProjeto | null {
  if (!nome) return null
  return projeto?.repositorios?.find((r) => r.nome === nome) ?? null
}

/**
 * O "repositório" de uma fase que trabalha na PASTA-RAIZ de um projeto com
 * vários (2026-10-19): ali moram a `.IA` e o `CLAUDE.md` do projeto, sem git.
 * Antes não havia como declarar essa fase, e a Arquiteta contornava dizendo
 * um repositório qualquer e escrevendo por caminho absoluto.
 */
export const RAIZ_DO_PROJETO = 'projeto'

/**
 * Fase 2 do plano: o repositório de cada fase, num projeto com vários.
 * `null` = é preciso, e o motivo vem em `erro`; projeto de uma pasta só nunca
 * pede repositório e recusa quem informar um (não há onde ele caber). A
 * pasta-raiz (`RAIZ_DO_PROJETO`) não é repositório, não tem branch nem commit: vale para a fase de documentação
 * da raiz e, desde 2026-10-23, para a prova ou consulta que não muda repositório (antes a 1.1 da REIN declarava
 * um repositório à toa e criava nele uma branch vazia).
 */
export function conferirRepositorioDaFase(
  projeto: { repositorios?: RepositorioDoProjeto[] } | null | undefined,
  repositorio: string | undefined,
  rotulo: string,
  _documentacao = false
): { ok: true } | { ok: false; erro: string } {
  if (!ehMultiRepo(projeto)) {
    return repositorio ? { ok: false, erro: `${rotulo}: este projeto tem uma pasta só — não informe "repositorio"` } : { ok: true }
  }
  const nomes = projeto!.repositorios!.map((r) => r.nome)
  if (!repositorio) return { ok: false, erro: `${rotulo}: este projeto tem vários repositórios — diga em qual a fase trabalha ("repositorio": ${nomes.join(', ')}; ou "${RAIZ_DO_PROJETO}" para a pasta-raiz: documentação dela, ou prova e consulta que não mudam repositório)` }
  if (repositorio === RAIZ_DO_PROJETO && !nomes.includes(RAIZ_DO_PROJETO)) return { ok: true }
  if (!nomes.includes(repositorio)) return { ok: false, erro: `${rotulo}: o repositório "${repositorio}" não existe neste projeto (os que existem: ${nomes.join(', ')}; ou "${RAIZ_DO_PROJETO}" para a pasta-raiz: documentação dela, ou prova e consulta que não mudam repositório)` }
  return { ok: true }
}

/**
 * 17/11 (noite, REIN, Ctrl-e acha o C7): a SPEC pôs no escopo `includes/classes/utilitarios/EmbutidoC7.php`, num repositório em que a
 * ficha só deixa escrever em `api/v1`. O Jean aprovou a SPEC sem saber; a Arquiteta só achou pela `simular_guarda`, já no plano, e a
 * atividade acabou cancelada. O conflito cabe no cartão da SPEC.
 *
 * Devolve os caminhos citados nos itens do escopo ("dentro") que EXISTEM num repositório com "escrita só em" (o arquivo, ou a pasta
 * onde ele nasceria) e ficam fora das entradas liberadas. Só o que parece caminho entra: com barra, ou um nome com extensão que existe
 * na raiz do repositório. Caminho que não existe em repositório nenhum não é acusado (pode ser de outro lugar). Pura; `existe` recebe o
 * caminho absoluto.
 *
 * O arquivo citado SÓ PELO NOME ("EmbutidoC7.php", como a SPEC da segunda rodada o escreveu) é procurado entre os arquivos versionados
 * do repositório (`localizar`): se todos os que têm esse nome estão fora da regra, eles são acusados; se algum está dentro, o nome é
 * ambíguo e fica de fora. Exportada para o lab.
 */
export function escopoForaDaEscrita(
  itens: readonly string[],
  repositorios: readonly Pick<RepositorioDoProjeto, 'nome' | 'pasta' | 'escritaSoEm'>[],
  existe: (absoluto: string) => boolean,
  localizar: (pastaDoRepositorio: string, nome: string) => string[] = () => []
): Array<{ repositorio: string; caminho: string; liberado: string[] }> {
  const restritos = repositorios.filter((r) => r.escritaSoEm?.length)
  if (!restritos.length) return []
  const candidatos = new Set<string>()
  for (const item of itens) {
    for (const m of String(item).matchAll(/[A-Za-z0-9_.@-]+(?:\/[A-Za-z0-9_.@-]+)*/g)) {
      const c = m[0].replace(/^\.\//, '').replace(/[.,;:]+$/, '')
      if (c.includes('/') || /\.[A-Za-z0-9]{1,6}$/.test(c)) candidatos.add(c)
    }
  }
  const achados: Array<{ repositorio: string; caminho: string; liberado: string[] }> = []
  for (const caminho of candidatos) {
    for (const r of restritos) {
      const liberado = r.escritaSoEm!
      // O nome do repositório na frente ("Ctrle/includes/x.php") aponta para dentro dele.
      const relativo = caminho.startsWith(`${r.nome}/`) ? caminho.slice(r.nome.length + 1) : caminho
      const dentroDaRegra = (c: string): boolean => liberado.some((p) => c === p || c.startsWith(`${p}/`) || p.startsWith(`${c}/`))
      if (!relativo || dentroDaRegra(relativo)) continue
      // Só o nome do arquivo: onde ele mora no repositório? (o da raiz cai na regra de baixo)
      if (!relativo.includes('/') && !existe(`${r.pasta}/${relativo}`)) {
        const onde = localizar(r.pasta, relativo)
        if (onde.length && onde.length <= 3 && !onde.some(dentroDaRegra)) for (const c of onde) achados.push({ repositorio: r.nome, caminho: c, liberado })
        continue
      }
      const pai = relativo.includes('/') ? relativo.slice(0, relativo.lastIndexOf('/')) : ''
      // Arquivo que existe; ou arquivo novo numa pasta que existe (sem barra, só vale o que já existe na raiz: "README" solto é texto).
      if (existe(`${r.pasta}/${relativo}`) || (pai && existe(`${r.pasta}/${pai}`))) achados.push({ repositorio: r.nome, caminho: relativo, liberado })
    }
  }
  return achados
}

/** Os arquivos versionados de um repositório com este nome, na raiz ou em qualquer pasta (`git ls-files`). `[]` se o git falhar. É o `localizar` de `escopoForaDaEscrita`. */
export function arquivosVersionadosComONome(pastaDoRepositorio: string, nome: string): string[] {
  if (!/^[A-Za-z0-9_.@-]{1,120}$/.test(nome)) return []
  try {
    return execFileSync('git', ['ls-files', '--', nome, `*/${nome}`], { cwd: pastaDoRepositorio, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 })
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

/** O aviso do escopo fora da regra de escrita, para a PO (retorno do `escrever_spec`) e para o Jean (cartão da SPEC). `''` sem achado. */
export function avisoDoEscopoForaDaEscrita(achados: ReadonlyArray<{ repositorio: string; caminho: string; liberado: string[] }>, para: 'agente' | 'jean'): string {
  if (!achados.length) return ''
  const porRepo = new Map<string, { caminhos: string[]; liberado: string[] }>()
  for (const a of achados) {
    const x = porRepo.get(a.repositorio) ?? { caminhos: [], liberado: a.liberado }
    if (!x.caminhos.includes(a.caminho)) x.caminhos.push(a.caminho)
    porRepo.set(a.repositorio, x)
  }
  const linhas = [...porRepo].map(([nome, x]) => `- ${nome} (a ficha só deixa escrever em ${x.liberado.map((p) => `\`${p}\``).join(', ')}): ${x.caminhos.slice(0, 8).map((c) => `\`${c}\``).join(', ')}`)
  return para === 'jean'
    ? `⚠ **O escopo cita arquivos em que a ficha do projeto não deixa escrever:**\n${linhas.join('\n')}\nPara a atividade poder mexer neles, inclua a pasta ou o arquivo no "escrita só em" do repositório (Configuração → Integrações → Repositórios); a regra nova vale na atividade em curso. Sem isso, o dev é barrado nesses arquivos.`
    : `⚠ O escopo cita caminho(s) em que a ficha do projeto NÃO deixa escrever:\n${linhas.join('\n')}\nO dev será barrado ali pela guarda. O cartão da SPEC leva este aviso ao Jean; se a escrita fora da regra já foi autorizada por ele, diga isso na fraseParaOJean. Quando ele ampliar a ficha, a regra nova chega a esta sessão sozinha.`
}
