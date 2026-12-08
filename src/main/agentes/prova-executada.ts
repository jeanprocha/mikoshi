/**
 * 16/11 (atividade da Api por base — A1, A2, A3): critério de CÓDIGO sem prova EXECUTADA.
 *
 * O fato: o C12 da SPEC ("quando o ddev recebe …/<base>/<versão>/api/v1/versao, o pedido chega à Api…") tinha `provaPor: "codigo"`, mas a
 * VPS não tem ddev. A fase 3 escreveu `.ddev/nginx_full/ctrle7.conf`; o teste da fase 4 (correção) foi só leitura (`git check-ignore …; git
 * status …; grep -n fastcgi_pass …`), o revisor escreveu "Li o arquivo, não subi o ddev" e a conferência da correção gravou "C12 lido, não
 * executado". O arquivo estava QUEBRADO (um `nginx -t` na imagem `ddev/ddev-webserver` pegava em 30 s) e só foi descoberto por fora, no
 * cartão de merge. Ler o arquivo não prova que o servidor sobe.
 *
 * Três pontos, uma lista só (`Atividade.semProvaExecutada`):
 *  - A1: o plano (`definir_fases`) recusa o critério de código atendido só por fase de teste de LEITURA, a não ser que a Arquiteta o declare em
 *    `sem_prova_executada`; o cartão do plano mostra a lista com as saídas do Jean;
 *  - A2: `decidir_teste` em "sem-teste" numa fase que toca arquivo de servidor exige um comando que EXECUTE uma validação (ou a declaração do techlead);
 *  - A3: o cartão de merge repete a lista (quem declarou e por quê).
 * Aqui só a lógica pura (classificar comandos, achar arquivo de servidor, montar os textos): quem chama grava e recusa.
 */
import type { SemProvaExecutada } from '../atividades'
import { problemaDoCaminhoDaVerdade } from './documentacaoDaVerdade'

// ---------------------------------------------------------------------------------------------------------------------
// O teste de uma fase só LÊ?
// ---------------------------------------------------------------------------------------------------------------------

/** Comandos que só leem (nenhum executa o que está sendo provado). `git` e `sed`/`find` têm regra própria abaixo. */
const VERBOS_DE_LEITURA = new Set([
  'grep', 'egrep', 'fgrep', 'rg', 'cat', 'ls', 'head', 'tail', 'wc', 'test', '[', 'stat', 'file', 'diff', 'cmp', 'md5sum', 'sha1sum', 'sha256sum',
  'echo', 'pwd', 'which', 'jq', 'cut', 'sort', 'uniq', 'tr', 'nl', 'tree', 'readlink', 'basename', 'dirname', 'realpath', 'awk'
])
const SUBCOMANDOS_DE_LEITURA_DO_GIT = new Set(['status', 'check-ignore', 'diff', 'log', 'show', 'ls-files', 'rev-parse', 'blame', 'grep', 'ls-tree', 'cat-file', 'describe', 'shortlog'])
/** O que EXECUTA algo (corredor de teste, linguagem, servidor, container): o resto, sem esta cara, é nome de arquivo ou opção e não conta. */
const VERBOS_QUE_EXECUTAM = /^(?:php|npm|npx|node|yarn|pnpm|bun|python3?|pytest|go|cargo|composer|make|docker|docker-compose|podman|nginx|apachectl|apache2ctl|httpd|sh|bash|zsh|pint|phpunit|vitest|jest|curl|wget|ruby|bundle|rake|mvn|gradle|dotnet|caddy|terraform|ansible|kubectl|helm|ddev|(?:\.\/|vendor\/bin\/)\S+)$/i
/** Fora dos acentos graves, o texto do plano cita o corredor por extenso ("Comando de teste do ambientes.json", "a suíte inteira"): isso executa. */
const FRASE_QUE_EXECUTA = /\b(?:comando de teste|su[ií]te|testsuite|artisan test|npm (?:run )?test|phpunit|vitest|pytest|jest|nginx -t|php -l|(?:ba)?sh -n|docker compose config)\b/i

type Classe = 'leitura' | 'execucao' | null

function classeDoSegmento(segmento: string): Classe {
  const palavras = segmento.trim().split(/\s+/).filter(Boolean)
  // `cd x`, `sudo` e `VAR=1 cmd` não são o comando: o verbo é o que vem depois.
  while (palavras.length && (/^[A-Za-z_][\w]*=/.test(palavras[0]!) || palavras[0] === 'sudo' || palavras[0] === 'time')) palavras.shift()
  const verbo = palavras[0]?.replace(/^["'(]+/, '').toLowerCase()
  if (!verbo || verbo.startsWith('-') || verbo === 'cd') return null
  if (verbo === 'git') return SUBCOMANDOS_DE_LEITURA_DO_GIT.has((palavras[1] ?? '').toLowerCase()) ? 'leitura' : 'execucao'
  if (verbo === 'sed') return palavras.some((p) => /^-[a-zA-Z]*i/.test(p) || p.startsWith('--in-place')) ? 'execucao' : 'leitura'
  if (verbo === 'find') return palavras.some((p) => p === '-exec' || p === '-delete') ? 'execucao' : 'leitura'
  if (VERBOS_DE_LEITURA.has(verbo)) return 'leitura'
  if (VERBOS_QUE_EXECUTAM.test(verbo)) return 'execucao'
  return null
}

/**
 * Quantos comandos de LEITURA e de EXECUÇÃO o campo `teste` de uma fase cita: os trechos entre acentos graves (separados por `&&`, `;`, `|`) e,
 * fora deles, o corredor por extenso. Um trecho que não parece comando (nome de arquivo, `--filter=X`) não conta nem para um lado nem para o outro.
 */
export function comandosDoTeste(teste: string): { leituras: number; execucoes: number } {
  let leituras = 0
  let execucoes = 0
  const trechos = [...teste.matchAll(/```[a-z]*\n?([\s\S]*?)```|`([^`\n]+)`/g)]
  for (const t of trechos) {
    for (const segmento of (t[1] ?? t[2] ?? '').split(/&&|\|\||;|\||\n/)) {
      const c = classeDoSegmento(segmento)
      if (c === 'leitura') leituras++
      else if (c === 'execucao') execucoes++
    }
  }
  const fora = teste.replace(/```[\s\S]*?```|`[^`\n]+`/g, ' ')
  if (FRASE_QUE_EXECUTA.test(fora)) execucoes++
  return { leituras, execucoes }
}

/** O teste da fase só LÊ: cita ao menos uma leitura e nenhuma execução. Sem comando reconhecido não é possível dizer — `false` (não recusa o que não entende). */
export function testeSoDeLeitura(teste: string): boolean {
  const { leituras, execucoes } = comandosDoTeste(teste)
  return leituras > 0 && execucoes === 0
}

// ---------------------------------------------------------------------------------------------------------------------
// A1 — o plano
// ---------------------------------------------------------------------------------------------------------------------

type FaseParaProva = { nome: string; atende?: readonly string[] | string; teste: string; tipo?: string; documentacao?: boolean }

const comoLista = (atende: FaseParaProva['atende']): string[] => (Array.isArray(atende) ? [...atende] : typeof atende === 'string' && atende.trim() && !/^nada$/i.test(atende.trim()) ? atende.split(/[,\s]+/).filter(Boolean) : []).map((c) => c.toUpperCase())

/**
 * Os critérios de CÓDIGO que só fase de teste de LEITURA atende e que o plano não declarou em `sem_prova_executada`, mais as declarações que citam critério
 * que a SPEC não tem. `fases` é a lista na ordem do plano (o número da fase é a posição). Só com `spec.json` (com PO): sem ele nenhum critério tem `provaPor`.
 */
export function problemasDeProvaExecutada(
  fases: readonly FaseParaProva[],
  criterios: ReadonlyArray<{ id: string; provaPor: string }>,
  declarados: ReadonlyArray<{ criterio: string; porque: string }> = []
): string[] {
  const problemas: string[] = []
  const ids = new Set(criterios.map((c) => c.id.toUpperCase()))
  for (const d of declarados) {
    if (!ids.has(d.criterio.trim().toUpperCase())) problemas.push(`sem_prova_executada cita "${d.criterio}", que não é um critério desta SPEC (critérios: ${[...ids].join(', ')}).`)
  }
  const declaradosIds = new Set(declarados.map((d) => d.criterio.trim().toUpperCase()))
  for (const c of criterios) {
    if (c.provaPor !== 'codigo' || declaradosIds.has(c.id.toUpperCase())) continue
    const atendem = fases.map((f, i) => ({ f, numero: i + 1 })).filter(({ f }) => f.tipo !== 'ambiente' && !f.documentacao && comoLista(f.atende).includes(c.id.toUpperCase()))
    if (!atendem.length || !atendem.every(({ f }) => testeSoDeLeitura(f.teste))) continue
    const quais = atendem.map(({ f, numero }) => `fase ${numero} ("${f.nome}")`).join(', ')
    problemas.push(
      `o critério ${c.id} é de código (provaPor "codigo") e só ${atendem.length === 1 ? 'a' : 'as'} ${quais} o ${atendem.length === 1 ? 'atende' : 'atendem'}, com teste que só LÊ (grep, git status, cat…): ler o arquivo não prova que funciona. ` +
        `Dê à fase um comando que EXECUTE — o comando de teste do repositório, ou um que rode a validação (nginx -t, docker compose config, php -l, sh -n…) — ou declare em "sem_prova_executada" ([{ "criterio": "${c.id}", "porque": "…" }]) o que impede de executar nesta máquina (ex.: depende de ferramenta que não existe aqui): o Jean vê a declaração no cartão do plano e escolhe.`
    )
  }
  return problemas
}

// ---------------------------------------------------------------------------------------------------------------------
// Critério de documentação sem fase: só se alguém escreve o documento no fechamento
// ---------------------------------------------------------------------------------------------------------------------

/**
 * O passo da base da verdade roda neste projeto? (`roda`) e, se não, por quê (`motivo`, uma oração para a recusa).
 * `existe` (17/11): o caminho relativo existe no repositório-dono da base da verdade? Serve para reconhecer o documento que o critério cita
 * SEM o `docs/` na frente (ver `documentosDoCriterio`).
 */
export type PassoDaVerdade = {
  roda: boolean
  motivo: string
  existe?: (caminhoRelativo: string) => boolean
  /** 24/11: os caminhos (a partir da raiz) dos arquivos de `docs/` com este nome de arquivo, fora da `.IA`. Serve ao critério que cita só `publicacao.md`. */
  acha?: (nomeDoArquivo: string) => string[]
}

/**
 * Os documentos que o texto de um critério cita, e se o passo da base da verdade os escreve. `escreve: null` = o texto não cita nenhum documento
 * que se reconheça (o critério só diz "documentar"): não dá para saber quem o escreve. "Base da verdade" e "catálogo" sem caminho valem como `docs/`
 * (é onde o passo escreve); `CLAUDE.md`, `AGENTS.md` e `.IA` são da base de conhecimento, que o passo não escreve.
 */
export function documentosDoCriterio(texto: string, existe?: (caminhoRelativo: string) => boolean, acha?: (nomeDoArquivo: string) => string[]): { citados: string[]; escreve: boolean | null } {
  const t = String(texto ?? '')
  const citados: string[] = []
  const por = (c: string): void => { if (!citados.some((x) => x.toLowerCase() === c.toLowerCase())) citados.push(c) }
  for (const m of t.matchAll(/(?:[\w.-]+\/)*[\w.-]+\.(?:md|markdown|txt|rst)\b/gi)) por(m[0])
  if (/\bREADME\b/.test(t) && !citados.some((c) => /^readme\.md$/i.test(c))) por('README.md')
  for (const m of t.matchAll(/(?<![\w/])docs\/[\w./-]*/gi)) { const c = m[0].replace(/[.,;:)]+$/, ''); if (!citados.some((x) => x.toLowerCase().startsWith(c.toLowerCase()) || c.toLowerCase().startsWith(x.toLowerCase()))) por(c) }
  if (/(?<![\w/])\.IA\b/.test(t)) por('.IA')
  if (/\bADR\b/.test(t) || /\bbase da verdade\b|\bcat[aá]logo\b/i.test(t)) { if (!citados.length) por('docs/') }
  if (!citados.length) return { citados, escreve: null }
  // 17/11 (noite, REIN, Api guarda a resposta do Auth): o critério citava "`infra/ambientes.md`, `arquitetura/contrato-da-api.md`", os
  // documentos da base da verdade SEM o `docs/` na frente. Lidos como "fora de `docs/`", o plano foi recusado mandando pôr a documentação
  // numa fase de código, onde o envelope barra `docs/`: dev parado, triagem e um cartão de pergunta ao Jean. O caminho que existe como
  // `docs/<caminho>` e não como `<caminho>` no repositório é o documento de `docs/`.
  const comODocs = (n: string): string => (existe && !/^docs\//i.test(n) && !/^readme(\.md)?$/i.test(n) && /\.[a-z0-9]+$/i.test(n) && existe(`docs/${n}`) && !existe(n) ? `docs/${n}` : n)
  // 24/11 (a Api do C7 usa o fuso da sessão): o critério citava `publicacao.md` e `ctrle-legado-api.md`, só o nome do arquivo, e o documento
  // mora numa subpasta (`docs/infra/`, `docs/integracoes/`). `docs/<n>` não existe, o nome foi lido como "fora de `docs/`" e o plano foi recusado.
  // Nome sem pasta que existe UMA vez em `docs/` (fora da `.IA`) é esse documento; zero ou vários, não dá para saber: fica como estava.
  const comODocsOuAcha = (n: string): string => {
    const r = comODocs(n)
    if (r !== n || !existe || !acha || n.includes('/') || !/\.[a-z0-9]+$/i.test(n) || /^readme(\.md)?$/i.test(n) || existe(n) || existe(`docs/${n}`)) return r
    const achados = acha(n)
    return achados.length === 1 ? achados[0] : n
  }
  const escreveEste = (c: string): boolean => {
    const n = comODocsOuAcha(c.replace(/\\/g, '/'))
    if (/(^|\/)(claude|agents)\.md$/i.test(n) || /(^|\/)\.ia(\/|$)/i.test(n)) return false
    if (/^readme(\.md)?$/i.test(n)) return problemaDoCaminhoDaVerdade('README.md') === null
    // `docs/` é pasta (sem extensão): o passo escreve nela; com extensão, o filtro de caminhos do próprio passo decide.
    if (/^docs\//.test(n)) return /\.[a-z0-9]+$/i.test(n) ? problemaDoCaminhoDaVerdade(n) === null : true
    return problemaDoCaminhoDaVerdade(n) === null
  }
  return { citados, escreve: citados.every(escreveEste) }
}

/**
 * 28/11/2026 (rodada de teste; antes, a atividade real de 24/11): a PO escreveu o C9 de documentação sem dizer EM QUAL documento, o `aprovar_spec` aceitou, o
 * dono aprovou, e só no `definir_fases` a Arquiteta recebeu a recusa daqui de baixo. Mudar o texto de um critério reabre o ok da SPEC: dois cartões a mais ao
 * dono e doze minutos de plano em vez de quatro. A MESMA regra (`documentosDoCriterio` → `escreve === null`) agora vale também quando a PO grava a SPEC
 * (`escrever_spec`), onde a recusa chega à PO antes do cartão. Só o caso "não diz o documento" sobe para a SPEC: "o passo não o escreve" e "o passo não roda"
 * dependem das fases e do projeto, e a Arquiteta ainda resolve no plano.
 * Devolve uma recusa por critério de documentação (`idsDeDocumentacao`, de `criteriosDeDocumentacao`) cujo texto não cita documento nenhum.
 */
export function problemasDeDocumentacaoSemDocumentoNaSpec(criterios: ReadonlyArray<{ id: string; texto: string }>, idsDeDocumentacao: readonly string[]): string[] {
  const ehDoc = new Set(idsDeDocumentacao.map((x) => x.toUpperCase()))
  return criterios
    .filter((c) => ehDoc.has(c.id.toUpperCase()) && documentosDoCriterio(c.texto).escreve === null)
    .map((c) =>
      `${c.id} é critério de documentação, mas não diz em qual documento a mudança entra (README.md, \`docs/…\`): sem isso o plano é recusado depois do ok do dono e a SPEC reabre. ` +
      'Diga o documento no texto do critério (ex.: "…o README.md explica…", "…`docs/infra/publicacao.md` registra…") ou tire o critério — a documentação do fechamento escreve a base da verdade de qualquer jeito.'
    )
}

/**
 * 08/12/2026 (Reforma Tributária, task 22626; regra do Jean): a SPEC de desenvolvimento trazia o C9, "a base da verdade da 22624 corrigida". A base
 * da verdade da Reforma fica em `docs/.IA/verdade`, e o plano foi recusado (fase só de documentação não existe, e o passo da verdade do fechamento não
 * escreve na `.IA`): a Arquiteta teve de perguntar ao Jean, tirar o critério e regravar a SPEC. Regra: critério sobre a base da verdade ou a `.IA` não
 * entra numa SPEC que não seja de documentação. A do que ESTA atividade muda o agente de documentação grava no fechamento, sem critério; corrigir a de
 * outra task é uma atividade de documentação à parte. Recusa por critério; `[]` numa atividade de documentação. Pura.
 */
export function problemasDeCriterioDaBaseDaVerdadeNaSpec(criterios: ReadonlyArray<{ id: string; texto: string }>, idsDeDocumentacao: readonly string[], tipo: string | undefined): string[] {
  if (!tipo || tipo === 'documentacao') return []
  const ehDoc = new Set(idsDeDocumentacao.map((x) => x.toUpperCase()))
  return criterios
    .filter((c) => ehDoc.has(c.id.toUpperCase()) && /\bbase da verdade\b|(?<![\w/])\.IA\b/i.test(c.texto))
    .map((c) =>
      `${c.id} pede a base da verdade (ou a \`.IA\`), e isso não é critério de uma atividade de ${tipo}: a do que esta atividade muda o agente de documentação grava ` +
      'no fechamento, sem critério; corrigir a de outra task é uma atividade de documentação à parte (regra do Jean, 08/12/2026). Tire o critério e, se a correção ' +
      'é de outra task, diga em `fora` que ela vira atividade de documentação.'
    )
}

/**
 * 17/11 (atividade do CLI de tarefas, Laboratório): o pedido dizia "Documente os três no README" e a SPEC tinha o C10 (`provaPor: "codigo"`: "quando a
 * pessoa abre o README, encontra como usar --arquivo…"). Nenhuma fase o atendia e a plataforma respondeu "C10 é documentação: `documentar` no fechamento" e
 * aceitou: mas o projeto não tem cartão de merge, o passo da base da verdade só roda antes dele (e só com `docs/README.md`), e o documentador de fundo só
 * escreve na `.IA`. Ninguém escreveu o README e o item do pedido ficou sem entrega. A dispensa de fase só vale com quem escreva o documento no fechamento.
 *
 * Devolve uma recusa por critério de documentação sem fase atendente. `idsDeDocumentacao` vem de `criteriosDeDocumentacao`; `fases` é a lista do plano.
 * Documento que o critério cita e o passo escreve (`docs/…`, `README.md`) com o passo rodando: dispensa como sempre. Não dá para saber o documento: pede fase.
 */
export function problemasDeDocumentacaoSemFase(
  fases: readonly FaseParaProva[],
  criterios: ReadonlyArray<{ id: string; texto: string }>,
  idsDeDocumentacao: readonly string[],
  passo: PassoDaVerdade
): string[] {
  const problemas: string[] = []
  const ehDoc = new Set(idsDeDocumentacao.map((x) => x.toUpperCase()))
  for (const c of criterios) {
    const id = c.id.toUpperCase()
    if (!ehDoc.has(id)) continue
    if (fases.some((f) => f.tipo !== 'ambiente' && comoLista(f.atende).map((x) => x.toUpperCase()).includes(id))) continue
    const { citados, escreve } = documentosDoCriterio(c.texto, passo.existe, passo.acha)
    const lista = citados.map((x) => `\`${x}\``).join(', ')
    // 17/11 (noite): a saída "ponha numa fase de código" só vale para o documento que uma fase de código PODE escrever. A `.IA`, o CLAUDE.md
    // e o AGENTS.md são barrados pelo envelope em toda fase comum: mandar pô-los numa fase levava o plano a um dev que não podia cumpri-lo.
    const daBaseDeConhecimento = citados.some((x) => /(^|\/)(claude|agents)\.md$/i.test(x) || /(^|\/)\.ia(\/|$)/i.test(x))
    const saida = daBaseDeConhecimento
      ? 'tire do critério o que é da base de conhecimento (uma fase de código também não escreve nela: o envelope barra) e diga a nota em `para_documentar`, no fechamento — ou tire o critério da SPEC'
      : 'ponha o documento numa fase que também entregue código (fase só de documentação é recusada neste fluxo: decisão 9) — ou tire o critério da SPEC'
    if (escreve === null) {
      problemas.push(`o critério ${c.id} é de documentação, mas não diz em qual documento (README.md, \`docs/…\`): sem saber quem o escreve no fechamento, ele precisa de fase. Diga o documento no critério (se o passo da base da verdade o escreve) ou ${saida}.`)
    } else if (!escreve) {
      problemas.push(`o ${c.id} pede documentação em ${lista}, que o passo de documentação do fechamento não escreve (ele escreve \`docs/\` fora da \`.IA\` e o \`README.md\` da raiz; a \`.IA\`, o CLAUDE.md e o AGENTS.md são do documentador de fundo, que só os escreve depois do merge): ${saida}.`)
    } else if (!passo.roda) {
      problemas.push(`o ${c.id} pede documentação em ${lista}, que nenhum passo do fechamento escreve neste projeto (${passo.motivo}): ${saida}.`)
    }
  }
  return problemas
}

/** O bloco do cartão do plano (`aprovar_plano`); `''` sem declarações. As três saídas são do Jean. */
export function blocoDoPlanoComCriteriosSemProva(lista: readonly SemProvaExecutada[] | undefined): string {
  const daArquiteta = (lista ?? []).filter((s) => s.por === 'arquiteta')
  if (!daArquiteta.length) return ''
  return (
    `\n\n**Critérios sem prova executada:**\n${daArquiteta.map((s) => `- ${s.criterio} — ${s.porque}`).join('\n')}\n` +
    'Saídas: (1) fornecer o meio de executar (o que falta nesta máquina) e a prova passa a rodar; (2) tirar o critério da SPEC; (3) aceitar por leitura: aprovar assim é aceitar que só o review lê o código, e o cartão de merge repete o aviso.'
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// A3 — o cartão de merge
// ---------------------------------------------------------------------------------------------------------------------

/**
 * O bloco do cartão de merge, do cartão de conclusão sem merge e do aviso de conclusão: critério, porquê e quem declarou. `''` sem itens (o texto fica
 * como era). 17/11: a declaração do techlead por causa de arquivo de servidor traz o `arquivo`; o mesmo arquivo declarado em fases diferentes (a fase 3
 * escreve o Dockerfile e a 4 o integra) aparece UMA vez, com as fases juntas.
 */
export function blocoDosCriteriosSemProvaExecutada(lista: readonly SemProvaExecutada[] | undefined): string {
  if (!lista?.length) return ''
  type Grupo = { chave: string; criterios: string[]; arquivo?: string; porques: string[]; por: SemProvaExecutada['por']; fases: number[] }
  const grupos: Grupo[] = []
  for (const s of lista) {
    // Só o techlead declara por arquivo; a da Arquiteta (e a entrada antiga, sem `arquivo`) é uma linha por entrada, como sempre.
    const chave = s.arquivo ? `arquivo:${s.arquivo.toLowerCase()}` : `entrada:${grupos.length}`
    let g = grupos.find((x) => x.chave === chave)
    if (!g) { g = { chave, criterios: [], ...(s.arquivo ? { arquivo: s.arquivo } : {}), porques: [], por: s.por, fases: [] }; grupos.push(g) }
    for (const c of s.criterio.split(',').map((x) => x.trim()).filter(Boolean)) if (!g.criterios.includes(c)) g.criterios.push(c)
    if (!g.porques.includes(s.porque)) g.porques.push(s.porque)
    if (s.fase && !g.fases.includes(s.fase)) g.fases.push(s.fase)
  }
  const linhas = grupos.map((g) => {
    const fases = g.fases.length ? `${g.fases.length > 1 ? 'fases' : 'fase'} ${g.fases.join(' e ')}` : ''
    const quem = g.por === 'techlead' ? `pelo techlead${fases && !g.arquivo ? `, ${fases}` : ''}` : 'pela Arquiteta, no plano'
    const alvo = g.arquivo ? `arquivo \`${g.arquivo}\`${fases ? ` (${fases})` : ''}` : ''
    const criterios = g.criterios.join(', ')
    const rotulo = [criterios, alvo].filter(Boolean).join(' · ') || `fase ${g.fases[0] ?? '?'}`
    return `- ${rotulo} — ${g.porques.join(' / ')} _(declarado ${quem})_`
  })
  return `\n\n**Critérios sem prova executada** (conferidos só por leitura: a atividade foi aprovada sem executar a validação deles):\n${linhas.join('\n')}`
}

/**
 * Dos critérios que a fase atende, os que DEPENDEM do arquivo de servidor declarado sem prova: o texto do critério o cita (pelo caminho ou pelo nome do
 * arquivo, sem caixa: "pelo Dockerfile da raiz"). Nenhum cita e a fase atende UM critério só: é esse. Senão `[]` — não dá para saber, e listar todos
 * os critérios da fase (17/11, fase 4 do CLI de tarefas: "C1, C2, C3, C4, C5, C9" por um Dockerfile) faz o Jean ler seis critérios sem prova.
 */
export function criteriosQueDependemDoArquivo(arquivo: string, atende: readonly string[], criterios: ReadonlyArray<{ id: string; texto: string }>): string[] {
  const ids = atende.map((c) => c.trim().toUpperCase()).filter(Boolean)
  const doPlano = criterios.filter((c) => ids.includes(c.id.toUpperCase()))
  const caminho = arquivo.replace(/\\/g, '/').toLowerCase()
  const nome = caminho.split('/').pop() ?? caminho
  const citam = doPlano.filter((c) => { const t = c.texto.replace(/\\/g, '/').toLowerCase(); return t.includes(caminho) || (nome.length >= 3 && t.includes(nome)) }).map((c) => c.id.toUpperCase())
  if (citam.length) return citam
  return ids.length === 1 ? ids : []
}

// ---------------------------------------------------------------------------------------------------------------------
// A2 — arquivo de configuração de servidor
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Arquivo de configuração de servidor: o que quebra o ambiente inteiro e só se vê subindo. `.ddev/`, compose, Dockerfile, `*.conf` de nginx/apache
 * e `*.sh` de servidor (deploy, provisionamento, entrypoint). Pelo CAMINHO — não abre o arquivo.
 */
export function ehArquivoDeServidor(caminho: string): boolean {
  const p = caminho.trim().replace(/\\/g, '/').replace(/^\.\//, '')
  if (!p || /^(?:https?:)?\/\//.test(p)) return false
  const nome = p.split('/').pop() ?? p
  if (/(^|\/)\.ddev\//.test(p)) return true
  if (/^docker-compose[\w.-]*\.ya?ml$/i.test(nome) || /^compose(?:\.[\w-]+)?\.ya?ml$/i.test(nome)) return true
  if (/^dockerfile(?:\..+)?$/i.test(nome) || /\.dockerfile$/i.test(nome)) return true
  if (/\.conf$/i.test(nome) && /(?:nginx|apache2?|httpd|caddy|haproxy|sites-(?:available|enabled)|conf\.d|vhosts?)/i.test(p)) return true
  if (/\.sh$/i.test(nome) && /(?:deploy|servidor|server|provision|entrypoint|nginx|apache|docker|ddev|vps|install|setup|boot)/i.test(p)) return true
  return false
}

/** Os arquivos de servidor que a fase toca, pelo que se sabe na hora da decisão: o arquivo decidido, a instrução, o teste do plano e o que a tentativa anterior tocou. */
export function arquivosDeServidorDaFase(fontes: { arquivo?: string; instrucao?: string; teste?: string; arquivosTocados?: readonly string[] }): string[] {
  const achados: string[] = []
  const olhar = (c: string): void => {
    const limpo = c.replace(/^[("'`[]+|[)"'`\],;:.]+$/g, '')
    if (limpo && ehArquivoDeServidor(limpo) && !achados.includes(limpo)) achados.push(limpo)
  }
  if (fontes.arquivo) olhar(fontes.arquivo)
  for (const c of fontes.arquivosTocados ?? []) olhar(c)
  for (const texto of [fontes.instrucao, fontes.teste]) for (const c of (texto ?? '').split(/[\s`]+/)) olhar(c)
  return achados
}

/**
 * O comando EXECUTA uma validação de servidor (não só lê): `nginx -t`, `apachectl -t`, `docker compose config`, `sh -n`/`bash -n`, `php -l`, `caddy validate`,
 * ou `docker run --rm -v <pasta>:<pasta>[:ro] <imagem> nginx -t` (a imagem do ddev). Um comando só, sem cauda de shell: o harness o roda como está.
 */
export function ehComandoQueValidaServidor(comando: string): boolean {
  const c = comando.trim()
  if (!c || /[\n;&|<>`$()]/.test(c)) return false
  return (
    /^(?:nginx|\/usr\/sbin\/nginx) -t(?: -c \S+)?$/.test(c) ||
    /^(?:apachectl|apache2ctl|httpd) -t$/.test(c) ||
    /^docker[ -]compose(?: -f \S+)* config(?: -q| --quiet)?$/.test(c) ||
    /^(?:ba)?sh -n \S+$/.test(c) ||
    /^php -l \S+(?: \S+)*$/.test(c) ||
    /^caddy validate --config \S+$/.test(c) ||
    /^docker run --rm(?: -v [\w./~-]+:[\w./~-]+(?::ro)?)* [\w./:-]+ nginx -t(?: -c \S+)?$/.test(c)
  )
}

/**
 * A regra do `decidir_teste` em "sem-teste" (o `comando` é uma leitura que o harness roda): com arquivo de servidor na fase, o comando precisa
 * EXECUTAR uma validação, ou o techlead declara `sem_prova_executada` com o porquê. `null` quando passa; `declaracao` é o porquê aceito.
 */
export function problemaDaValidacaoDoServidor(args: { arquivos: readonly string[]; comando?: string; semProvaExecutada?: string; campo?: string }): { problema: string | null; declaracao: string | null } {
  const campo = args.campo ?? 'comando'
  if (!args.arquivos.length) return { problema: null, declaracao: null }
  const cmd = args.comando?.trim()
  // Com um comando que executa, a declaração não é preciso (e não entra na lista): a prova existe.
  if (cmd && ehComandoQueValidaServidor(cmd)) return { problema: null, declaracao: null }
  const declaracao = args.semProvaExecutada?.trim() ?? ''
  if (declaracao.length >= 12) return { problema: null, declaracao }
  const lista = args.arquivos.slice(0, 4).map((f) => `\`${f}\``).join(', ')
  return {
    problema:
      `a fase toca arquivo de configuração de servidor (${lista}${args.arquivos.length > 4 ? `, +${args.arquivos.length - 4}` : ''}) e ${cmd ? `o "${campo}" (\`${cmd.slice(0, 100)}\`) só LÊ` : `não há "${campo}"`}: ler o arquivo não prova que o servidor sobe ` +
      `(na atividade da Api por base o nginx do ddev foi aprovado "lido, não executado" e estava quebrado). Dê um "${campo}" que EXECUTE a validação — \`nginx -t\`, \`docker compose config\`, \`sh -n\`/\`bash -n\`, \`php -l\` ou equivalente — ` +
      'ou, se não há como executar aqui (a máquina não tem a ferramenta), declare "sem_prova_executada" com o porquê: a lista vai ao cartão do plano e ao de merge.',
    declaracao: null
  }
}
