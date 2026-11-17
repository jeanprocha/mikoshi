/**
 * G.29 melhorias por agente, bloco 1b (docs/G29-AGENTES-DA-ATIVIDADE.md §10, decisão 9 do Jean, 27/10 à noite):
 * DOCUMENTAÇÃO É DA ARQUITETA. Criar, ajustar ou editar documento (README, `docs/`, `.IA`, ADR) nunca gera fase para
 * techlead e dev; a Arquiteta decide o que muda e executa por um subagente próprio (`documentar`), sem fase.
 *
 * Por que este módulo existe à parte: o MESMO critério de "isto é documentação" é usado por três lugares que não podem divergir
 * — a ferramenta `documentar` (o que a Arquiteta pode pedir), o envelope da sessão de documentação (o que o subagente pode
 * escrever, `envelope.ts`) e a recusa de fase só de documento (`definir_fases`/`acrescentar_fase`). Daí ser PURO e sem
 * importação além de `descricoes.ts` (só dados): o envelope o importa e vai para o bundle da ponte (`ponte/envelope.bundle.mjs`) sem arrastar nada.
 */

import { TETOS_DOS_AGENTES } from './descricoes'

/** Extensões de documento: prosa. Código dentro de `docs/` (js, json, yml…) não é documentação. */
const EXTENSOES_DE_DOCUMENTO = /\.(md|markdown|txt|rst)$/
const EXTENSOES_DE_CODIGO = /\.(js|mjs|cjs|jsx|ts|tsx|php|py|rb|go|rs|java|cs|vue|json|ya?ml|toml|sh|bash|ps1|css|scss|html|sql)$/
/** As partes LOCAIS da `.IA` (configuração da máquina e do projeto, não documento): o envelope também as trata à parte. */
const PARTES_LOCAIS_DA_IA = new Set(['environment', 'state', 'rascunho'])

/** O caminho como o envelope e os diffs o veem: barras normais, sem `./`, minúsculo. */
export function normalizarCaminhoDeDoc(arquivo: string): string {
  return arquivo.trim().replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
}

/**
 * É documentação? `.md`, `.markdown`, `.txt`, `.rst`; `CLAUDE.md` e `AGENTS.md`; qualquer arquivo de `.IA/` (menos as partes
 * locais `environment/`, `state/`, `rascunho/`); e o que mora em `docs/` sem ser código. Aceita caminho relativo ou absoluto.
 */
export function ehDocumentacao(arquivo: string): boolean {
  const caminho = normalizarCaminhoDeDoc(arquivo)
  if (!caminho) return false
  const partes = caminho.split('/').filter(Boolean)
  const nome = partes[partes.length - 1] ?? ''
  // As partes locais da .IA (environment/, state/, rascunho/) NÃO são documentação, nem o .md que mora nelas (state/session.md é estado).
  const iaEm = partes.indexOf('.ia')
  if (iaEm !== -1 && iaEm < partes.length - 1 && PARTES_LOCAIS_DA_IA.has(partes[iaEm + 1]!)) return false
  if (nome === 'claude.md' || nome === 'agents.md') return true
  if (EXTENSOES_DE_DOCUMENTO.test(nome)) return true
  if (iaEm !== -1 && iaEm < partes.length - 1) return true
  return partes.slice(0, -1).includes('docs') && !EXTENSOES_DE_CODIGO.test(nome)
}

/**
 * Documentação PARA EFEITO DE FASE (a recusa de fase só de documento e o limite (b) da correção do techlead): o mesmo critério, menos o
 * `.txt` solto — `requirements.txt`, `robots.txt` e os arquivos de dados em texto são código para quem planeja, e recusar a fase deles seria
 * falso positivo. `.txt` só conta dentro de `docs/` ou de `.IA/`. (`documentar` e o envelope aceitam `.txt`: lá é o que a sessão PODE escrever.)
 */
export function ehDocumentacaoDeFase(arquivo: string): boolean {
  const caminho = normalizarCaminhoDeDoc(arquivo)
  if (/\.txt$/.test(caminho) && !/(^|\/)(docs|\.ia)\//.test(caminho)) return false
  return ehDocumentacao(arquivo)
}

/** O arquivo é da base de CONHECIMENTO (`docs/.IA`, `CLAUDE.md`, `AGENTS.md`)? O resto da documentação é da base da verdade. */
export function ehDaBaseDeConhecimento(arquivo: string): boolean {
  const partes = normalizarCaminhoDeDoc(arquivo).split('/').filter(Boolean)
  const nome = partes[partes.length - 1] ?? ''
  return nome === 'claude.md' || nome === 'agents.md' || partes.slice(0, -1).includes('.ia')
}

/** Um caminho que a ferramenta aceita: relativo ao repositório (sem `..`, sem raiz absoluta, sem unidade de disco). */
export function ehCaminhoRelativoSeguro(arquivo: string): boolean {
  const c = arquivo.trim().replace(/\\/g, '/')
  if (!c || c.startsWith('/') || c.startsWith('~') || /^[a-z]:/i.test(c)) return false
  return !c.split('/').includes('..')
}

/** Os tetos de `documentar`, um lugar só para a descrição, o esquema e o handler nunca divergirem no número. */
export const TETOS_DA_DOCUMENTACAO = {
  /** Quantos arquivos por chamada. */
  arquivos: TETOS_DOS_AGENTES.documentacaoArquivos,
  /** A instrução ao subagente de documentação. */
  instrucao: TETOS_DOS_AGENTES.documentacaoInstrucao,
  /** O porquê (vai para `atividade.json`): o que o review, o teste ou a decisão mostrou que precisa estar escrito. */
  motivo: TETOS_DOS_AGENTES.documentacaoMotivo,
  /** Instrução curta e um arquivo só: Haiku; do contrário Sonnet (a régua das fases, G.28 §3 E9). */
  instrucaoCurta: TETOS_DOS_AGENTES.documentacaoInstrucaoCurta
} as const

export type BaseDaDocumentacao = 'verdade' | 'conhecimento'

/**
 * As recusas de `documentar` que não dependem de tamanho (os tamanhos passam por `validarTetos`, com a folga e a recusa
 * reparadora de todas as ferramentas): arquivos de 1 a 10, relativos, todos documentação, e a `base` coerente com eles.
 * Devolve a recusa ou `null`, e a base efetiva (a dita, ou a deduzida dos arquivos).
 */
export function problemaDosArquivosDeDocumentacao(
  arquivos: readonly string[],
  base?: BaseDaDocumentacao
): { problema: string | null; base: BaseDaDocumentacao } {
  const efetiva: BaseDaDocumentacao = base ?? (arquivos.length && arquivos.every(ehDaBaseDeConhecimento) ? 'conhecimento' : 'verdade')
  if (!arquivos.length) return { problema: 'arquivos vazio — diga de 1 a 10 documentos (caminho relativo ao repositório).', base: efetiva }
  if (arquivos.length > TETOS_DA_DOCUMENTACAO.arquivos)
    return {
      problema: `arquivos tem ${arquivos.length} itens — o teto é ${TETOS_DA_DOCUMENTACAO.arquivos} por chamada. Divida em duas chamadas, cada uma com a sua instrução e o seu motivo.`,
      base: efetiva
    }
  const inseguros = arquivos.filter((a) => !ehCaminhoRelativoSeguro(a))
  if (inseguros.length)
    return { problema: `arquivos: ${inseguros.map((a) => `"${a}"`).join(', ')} não é caminho relativo ao repositório (sem "..", sem raiz absoluta). Diga, por exemplo, "docs/produto/regras.md" ou "README.md".`, base: efetiva }
  const deCodigo = arquivos.filter((a) => !ehDocumentacao(a))
  if (deCodigo.length)
    return {
      problema:
        `documentar escreve só DOCUMENTAÇÃO (.md, .markdown, .txt, .rst, docs/ sem código, .IA/, CLAUDE.md, AGENTS.md) e ${deCodigo.map((a) => `"${a}"`).join(', ')} não é. ` +
        'Comentário dentro de código é código: corrija-o numa fase `so_comentario` (acrescentar_fase) — é do techlead e do dev.',
      base: efetiva
    }
  if (base === 'conhecimento') {
    const fora = arquivos.filter((a) => !ehDaBaseDeConhecimento(a))
    if (fora.length) return { problema: `base "conhecimento" é a docs/.IA, o CLAUDE.md e o AGENTS.md — ${fora.map((a) => `"${a}"`).join(', ')} é da base da verdade (diga base: "verdade", ou tire a base).`, base: efetiva }
  }
  if (base === 'verdade') {
    const dentro = arquivos.filter(ehDaBaseDeConhecimento)
    if (dentro.length) return { problema: `base "verdade" é o docs/ fora da .IA — ${dentro.map((a) => `"${a}"`).join(', ')} é da base de conhecimento (diga base: "conhecimento", ou tire a base).`, base: efetiva }
  }
  return { problema: null, base: efetiva }
}

/** O modelo do subagente de documentação: Haiku quando a instrução é curta (até 400 caracteres) e há um arquivo só; Sonnet no resto. */
export function modeloDaDocumentacao(instrucao: string, arquivos: readonly string[]): { modelo: 'claude-haiku-5-5' | 'claude-sonnet-5-5'; motivo: string } {
  return instrucao.trim().length <= TETOS_DA_DOCUMENTACAO.instrucaoCurta && arquivos.length === 1
    ? { modelo: 'claude-haiku-5-5', motivo: `instrução de até ${TETOS_DA_DOCUMENTACAO.instrucaoCurta} caracteres e um arquivo só` }
    : { modelo: 'claude-sonnet-5-5', motivo: 'padrão (documentação que descreve comportamento erra como código erra)' }
}

/**
 * A recusa de fase cujo alvo é SÓ documentação (decisão 9): nome ou instrução que começa por README/docs/documentar/ADR sem
 * citar arquivo de código, ou instrução cujos arquivos citados são todos de documentação, ou a marca `documentacao: true`.
 * `arquivosCitados` é o de `arquiteta.ts` (a heurística da régua de modelo). `null` = a fase pode existir.
 * Atividade de tipo `documentacao` (cujo objetivo É a doc) e o onboarding não passam por aqui — quem chama decide.
 */
export function problemaDeFaseSoDeDocumentacao(
  fase: { nome: string; instrucao?: string; documentacao?: boolean; tipo?: string },
  arquivosCitados: (instrucao: string) => string[]
): string | null {
  if (fase.tipo === 'ambiente') return null
  const instrucao = fase.instrucao ?? ''
  const citados = arquivosCitados(instrucao)
  const decodigo = citados.filter((c) => !ehDocumentacaoDeFase(c))
  const comecaPorDoc = /^\s*(readme|docs?\b|documentar|documenta[cç][aã]o|adr\b)/i.test(fase.nome) || /^\s*(readme|docs?\b|documentar|documenta[cç][aã]o|adr\b)/i.test(instrucao)
  const soDocumentos = citados.length > 0 && decodigo.length === 0
  if (fase.documentacao === true || soDocumentos || (comecaPorDoc && decodigo.length === 0)) {
    return (
      `a fase "${fase.nome}" tem como alvo só documentação${soDocumentos ? ` (${citados.slice(0, 4).map((c) => `\`${c}\``).join(', ')})` : ''} — ` +
      'documentação não é fase: a arquiteta a faz no fechamento com `documentar` (decisão 9 do Jean, G29), sem fase e sem techlead. ' +
      'Tire a fase do plano; o que precisa ficar escrito vai no `documentar` do fechamento. Comentário dentro de código é código: continua sendo fase `so_comentario`.'
    )
  }
  return null
}

/**
 * 17/11 (REIN, decisões da 22460): a forma da linha `Status:` que o PLANO manda pôr numa decisão já aceita precisa ser uma das que a
 * guarda das ADRs deixa passar (`soMexeNoCabecalho`, envelope.ts: só `Status: superada…`). O plano copiou a forma do índice do README
 * (`Status: aceita; superada em parte por …`), o Edit do dev foi recusado duas vezes e a fase parou em DÚVIDA; a instrução chegou ao
 * dev com um texto que ele não podia cumprir. Aqui a recusa vem no plano, com a forma certa, antes de a fase existir.
 *
 * Pega só o que a guarda certamente recusa: "aceita" seguida de "superada" na mesma linha, e os sinônimos de superada. `Status: aceita`
 * e `Status: proposta` sozinhos são de decisão NOVA e passam. `null` = nada a dizer. Pura.
 */
const STATUS_QUE_A_GUARDA_RECUSA = /Status:\s*(?:aceita\s*[;,(–—-]\s*superad[ao]|substitu[ií]da|revogada|obsoleta|descontinuada|depreciada)[^\n`"]{0,60}/i

export function recusaDaFormaDoStatusDaAdr(rotulo: string, fase: { nome: string; instrucao?: string; teste?: string }): string | null {
  const m = STATUS_QUE_A_GUARDA_RECUSA.exec(`${fase.instrucao ?? ''}\n${fase.teste ?? ''}`)
  if (!m) return null
  return (
    `${rotulo} ("${fase.nome}") manda escrever \`${m[0].trim()}\` numa decisão (ADR). A guarda das decisões só deixa a linha \`Status:\` de uma ADR aceita virar ` +
    '`Status: superada por <nova>.md` ou `Status: superada em parte por <nova>.md — <o trecho que caiu>`, sem "aceita" na frente (é a forma das ADRs que já estão na base); ' +
    'com outro texto o Edit do dev é recusado e a fase para em dúvida. Reescreva a instrução e o teste com essa forma, e use o mesmo texto no índice (README).'
  )
}

/** As recusas de `problemaDeFaseSoDeDocumentacao` para uma lista de fases, uma por linha (`null` = nenhuma). */
export function recusaDeFasesSoDeDocumentacao(
  fases: ReadonlyArray<{ nome: string; instrucao?: string; documentacao?: boolean; tipo?: string }>,
  arquivosCitados: (instrucao: string) => string[]
): string | null {
  const recusas = fases.map((f) => problemaDeFaseSoDeDocumentacao(f, arquivosCitados)).filter((r): r is string => !!r)
  return recusas.length ? recusas.map((r) => `- ${r}`).join('\n') : null
}

/**
 * G29 melhorias por agente, item 13 (uma rodada de correção por review): o código mudou desde o último review final? Só vale um 2º
 * final se alguma fase mudou CÓDIGO depois do 1º. Mudou = fase acrescentada ou reaberta depois do final (ou a marcada em
 * `reviewFinalInvalidado`), ou fase ainda não `ok`. Dessas, fase de documentação e fase só de comentário não contam (a plataforma já as
 * confere por outro caminho), e as demais contam quando algum de `arquivosTocados` não é documentação — ou quando a fase não tem
 * `arquivosTocados` medidos (modo antigo: na dúvida, é código). O critério de documentação é o de `ehDocumentacaoDeFase` (o de `ehDocumentacao` menos o `.txt` solto), um lugar só.
 */
export function mudancaDeCodigoDesdeOFinal(a: {
  fases: ReadonlyArray<{
    numero: number
    nome?: string
    estado: string
    acrescentadaEm?: string
    reaberturas?: ReadonlyArray<{ em: string }>
    arquivosTocados?: readonly string[]
    documentacao?: boolean
    so_comentario?: boolean
  }>
  ultimoReviewFinalEm?: string
  reviewFinalInvalidado?: { fase: number } | undefined
}): { codigo: boolean; fases: number[]; arquivosDeCodigo: string[]; motivo: string } {
  const final = a.ultimoReviewFinalEm
  if (!final) return { codigo: true, fases: [], arquivosDeCodigo: [], motivo: 'ainda não houve review final' }
  const fases: number[] = []
  const arquivos = new Set<string>()
  for (const f of a.fases) {
    const mudou = f.estado !== 'ok' || (!!f.acrescentadaEm && f.acrescentadaEm > final) || !!f.reaberturas?.some((r) => r.em > final) || a.reviewFinalInvalidado?.fase === f.numero
    if (!mudou || f.documentacao === true || f.so_comentario === true) continue
    const tocados = f.arquivosTocados
    if (tocados === undefined) {
      fases.push(f.numero)
      continue
    }
    // `ehDocumentacaoDeFase`, e não `ehDocumentacao`: o `.txt` solto (requirements.txt, dados em texto) é código para quem decide se o review precisa repetir.
    const deCodigo = tocados.filter((t) => !ehDocumentacaoDeFase(t))
    if (deCodigo.length) {
      fases.push(f.numero)
      for (const t of deCodigo) arquivos.add(t)
    }
  }
  return fases.length
    ? { codigo: true, fases, arquivosDeCodigo: [...arquivos], motivo: `a(s) fase(s) ${fases.join(', ')} mudaram código depois do último review final${arquivos.size ? ` (${[...arquivos].slice(0, 4).join(', ')})` : ''}` }
    : { codigo: false, fases: [], arquivosDeCodigo: [], motivo: 'nenhuma fase mudou código depois do último review final' }
}
