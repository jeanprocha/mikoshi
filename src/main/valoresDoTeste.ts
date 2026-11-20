/**
 * 06/11 (segunda atividade teste do Laboratório, "adiar"): o teste da fase 1 listava quatro viradas de data
 * (2026-12-01, 2027-01-01, 2028-02-29, 2027-03-01) e o valor `1e9`. O dev não escreveu nenhum, o techlead aprovou a fase
 * e só o review final achou — uma fase de correção inteira a mais. O teste da fase é o que o plano promete provar; os
 * VALORES que ele cita (datas, entradas entre crases) têm de aparecer no que a fase acrescenta.
 *
 * É uma conferência de texto, não de semântica: um valor citado que o diff não tem é um aviso para conferir, não prova
 * de defeito (o teste pode montar a data por conta). Por isso o gancho do dev para UMA vez só, e o pacote do techlead
 * só lista. Funções puras, para o lab testar sem repositório.
 */

import { linhasAcrescentadas } from './rastros'

const RE_DATA = /\b\d{4}-\d{2}-\d{2}\b/g
/** Entre crases, sem espaço, sem caminho nem chamada: `1e9`, `2,5`, `muitos`, `-3`. Comando, arquivo e função ficam de fora. */
const RE_CRASE = /`([^`\s]{2,40})`/g

/** Os valores que o texto do teste da fase cita: datas ISO e entradas curtas entre crases. Sem repetição, na ordem. */
export function valoresCitadosNoTeste(teste: string): string[] {
  const out = new Set<string>()
  // 18/11: a pasta da atividade leva a data no nome (`…/rein-2026-11-18-…/provas/x`); a data de um CAMINHO é nome de pasta, não valor de
  // entrada do teste. Token com `/` ou `\` sai antes de procurar data; `01/09/2026` (data escrita) não tem a data ISO e segue como estava.
  const semCaminhos = teste
    .split(/(\s+)/)
    .map((t) => (/[\\/]/.test(t) ? ' ' : t))
    .join('')
  for (const m of semCaminhos.matchAll(RE_DATA)) out.add(m[0])
  for (const m of teste.matchAll(RE_CRASE)) {
    const v = m[1]!
    // Arquivo (`testar.mjs`, `src/x.js:12`), chamada (`vencida()`), molde com marcador (`<N>`) e flag: não é valor de entrada.
    if (/[/\\()<>{}[\]:=$]|\.(?:m?js|ts|tsx|json|md|php|py|sh)\b|^--?[a-z]/i.test(v)) continue
    // Data já entrou pela regra de cima; palavra de código comum (ok, npm) não diz nada sobre o caso.
    if (/\b\d{4}-\d{2}-\d{2}\b/.test(v)) continue
    if (/^(?:npm|node|git|test|ok|true|false|null|undefined)$/i.test(v)) continue
    out.add(v)
  }
  return [...out]
}

/**
 * 06/11 (quarta atividade teste, `duplicar`): o campo `teste` das fases dizia só "`npm test` passa", e os casos estavam na
 * instrução ("casos cobrindo: a; b; c"). Os casos que a instrução do plano lista, um por item: o trecho depois de "cobrindo"
 * até o fim do parágrafo, cortado em ";". Sem a lista, nada (a instrução em prosa livre não vira checklist inventado).
 */
export function casosDaInstrucao(instrucao: string): string[] {
  const m = /\bcobrindo\s*:?\s*([\s\S]*?)(?:\n\s*\n|$)/i.exec(instrucao)
  if (!m) return casosRotuladosDaInstrucao(instrucao)
  return m[1]!
    .split(';')
    .map((c) => c.replace(/\s+/g, ' ').trim().replace(/[.;]$/, ''))
    .filter((c) => c.length > 3)
    .slice(0, 15)
}

/**
 * 07/11 (REIN, 6.3): a Arquiteta escreveu "quatro casos: (a) …; (b) …; (c) …; (d) …", sem "cobrindo", e o pacote do techlead
 * saiu sem a lista — o `teste` dizia só "os quatro casos novos passam". A lista rotulada depois de "caso(s) … :" também vale:
 * um item por rótulo `(a)`/`(1)`, até o fim do parágrafo; o último item para na primeira frase nova ("… false. Se as fixtures…").
 */
function casosRotuladosDaInstrucao(instrucao: string): string[] {
  const m = /\bcasos?\b[^.\n]{0,80}?:\s*(\(\s*(a|1)\s*\)[\s\S]*?)(?:\n\s*\n|$)/i.exec(instrucao)
  if (!m) return []
  // Os rótulos seguem em ordem — (a), (b), (c)… —, e só eles cortam: "partindo de (a)" dentro do item (d) é citação, não item novo.
  const trecho = m[1]!
  const rotulo = (i: number): string => (/\d/.test(m[2]!) ? String(i + 1) : String.fromCharCode('a'.charCodeAt(0) + i))
  const inicios: Array<{ de: number; ate: number }> = []
  let desde = 0
  for (let i = 0; i < 15; i++) {
    const r = new RegExp(`\\(\\s*${rotulo(i)}\\s*\\)\\s*`, 'i')
    const achado = r.exec(trecho.slice(desde))
    if (!achado) break
    const de = desde + achado.index
    inicios.push({ de, ate: de + achado[0].length })
    desde = de + achado[0].length
  }
  return inicios
    .map((x, i) => trecho.slice(x.ate, inicios[i + 1]?.de ?? trecho.length))
    .map((c) => c.replace(/\s+/g, ' ').trim())
    .map((c) => c.split(/\.\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ])/)[0]!.trim().replace(/[.;,]$/, '').replace(/\s+e$/, ''))
    .filter((c) => c.length > 3)
    .slice(0, 15)
}

/**
 * Os valores que a parada do dev e o pacote do techlead conferem nesta fase. 09/11 (REIN, levar o 9d42579 ao homolog): fase de
 * MEDIÇÃO e fase `sem-teste` não escrevem caso nenhum — o diff vazio é o certo —, e a conferência mandava o dev "escrever os casos
 * que faltam" para o hash e a data de hoje; ele parou em DÚVIDA três vezes. Nelas não há o que conferir.
 */
export function valoresParaConferir(fase: {
  teste?: string
  instrucao?: string
  instrucaoDoPlano?: string
  medicao?: boolean
  documentacao?: boolean
  so_comentario?: boolean
  tipo?: string
  testeDecidido?: { situacao?: string }
}): string[] {
  if (fase.medicao || fase.testeDecidido?.situacao === 'sem-teste') return []
  // 17/11 (REIN, decisões da 22460): fase de documentação, de só-comentário e de ambiente não têm suíte (são as mesmas que não
  // passam pelo `decidir_teste`). O "teste" delas é `git diff` e `grep`, e as datas dos nomes dos arquivos
  // (`2026-11-17-…md`) saíam como valores a cobrir: o dev foi mandado "escrever os casos que faltam na suíte" e parou em
  // DÚVIDA nas duas fases.
  if (fase.documentacao || fase.so_comentario || fase.tipo === 'ambiente') return []
  return valoresCitadosNoTeste(textoParaValores(fase.teste ?? '', fase.instrucaoDoPlano ?? fase.instrucao ?? ''))
}

/** O texto de onde saem os valores conferidos: o `teste` da fase e os casos que a instrução do plano lista. */
export function textoParaValores(teste: string, instrucao: string): string {
  return [teste, ...casosDaInstrucao(instrucao)].join('\n')
}

/** O bloco do pacote do techlead com os casos da instrução, para conferir um a um (ou vazio sem lista). */
export function blocoDosCasosDaInstrucao(casos: readonly string[]): string {
  if (!casos.length) return ''
  return `Casos que a instrução do plano pede nesta fase — confira cada um no diff antes de julgar "passou" (caso que falta é volta, não pendência):\n${casos.map((c) => `- ${c}`).join('\n')}`
}

/** Os valores citados que nenhuma linha acrescentada do diff contém (comparação literal, com caixa). */
export function valoresAusentesDoDiff(valores: readonly string[], diff: string): string[] {
  if (!valores.length) return []
  const linhas = linhasAcrescentadas(diff).map((l) => l.linha)
  return valores.filter((v) => !linhas.some((l) => l.includes(v)))
}

/** O aviso para o dev e para o techlead (ou `null` quando nada falta). */
export function avisoDeValoresAusentes(ausentes: readonly string[]): string | null {
  if (!ausentes.length) return null
  return `O teste desta fase, no plano, cita valores que o diff não tem: ${ausentes.map((v) => `\`${v}\``).join(', ')}. Cada caso que o teste lista precisa existir na suíte; se um deles não se aplica, diga por quê no relato.`
}
