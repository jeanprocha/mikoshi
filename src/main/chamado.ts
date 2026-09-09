/**
 * Reconhece o chamado "Mikoshi" numa fala transcrita.
 *
 * É a wake word da Mikoshi — sem Porcupine nem conta em serviço externo: a
 * escuta contínua transcreve cada frase com o Whisper local e este módulo
 * decide se ela era endereçada a ela. O nome precisa vir no começo (só
 * enchimento antes: "ei", "ô", "então", "bom dia"), senão "falei com a
 * Mikoshi ontem" viraria um comando.
 */

// Como o Whisper costuma escrever o nome: mikoshi, micoshi, mikoxi, mikochi,
// nikoshi, mikosi. O sufixo é obrigatório: "mico" e "miko" sozinhos não são
// o nome ("mico leão dourado" não pode acordá-la).
const VARIANTES = /^[mn]i?[ck]o(?:sh|ch|x|ss|s)i?$/

// Quando o Whisper separa o nome em duas palavras: "miko" + "shi".
const PRIMEIRA_METADE = /^[mn]i?[ck]o$/
const SEGUNDA_METADE = /^(?:sh|ch|x|ss|s)i?$/

const ENCHIMENTO = new Set([
  'ei',
  'oi',
  'o',
  'oh',
  'e',
  'ai',
  'hey',
  'ok',
  'entao',
  'bom',
  'ta',
  'olha',
  'escuta',
  'por',
  'favor',
  // "bom dia, Mikoshi" / "boa noite, Mikoshi"
  'boa',
  'dia',
  'tarde',
  'noite'
])

/** Minúsculas, sem acentos nem pontuação. */
export function normalizar(texto: string): string {
  const semAcentos = Array.from(texto.normalize('NFD'))
    .filter((c) => {
      const code = c.charCodeAt(0)
      return code < 0x0300 || code > 0x036f // descarta os diacríticos combinantes
    })
    .join('')
  return semAcentos
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Exportado (não só uso interno): a 10.6 (escuta.ts) reusa a MESMA distância
// para comparar a transcrição com o que ela acabou de falar (filtro de eco,
// estágio 1) — sem isto, o filtro reimplementaria a mesma conta de novo
// (§0.3.2, nunca uma segunda verdade sobre "quão parecidas duas frases são").
export function levenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  const linha = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    let anterior = linha[0]
    linha[0] = i
    for (let j = 1; j <= n; j++) {
      const temp = linha[j]
      const custo = a[i - 1] === b[j - 1] ? 0 : 1
      linha[j] = Math.min(linha[j] + 1, linha[j - 1] + 1, anterior + custo)
      anterior = temp
    }
  }
  return linha[n]
}

function ehMikoshi(token: string): boolean {
  if (!token) return false
  if (VARIANTES.test(token)) return true
  // Tolera um erro de grafia do Whisper ("mikoshe", "mikosshi"), mas só em
  // palavras do tamanho do nome — senão qualquer coisa parecida acorda.
  return token.length >= 6 && token.length <= 9 && levenshtein(token, 'mikoshi') <= 2
}

export type Chamado = { chamou: boolean; comando: string }

/**
 * @param maxPosicao Quantos tokens de enchimento são tolerados antes do nome.
 *   Enquanto a Mikoshi está falando (e a voz dela pode voltar pelo microfone),
 *   o chamador passa 0: o nome tem de ser a primeira palavra.
 */
export function detectarChamado(texto: string, maxPosicao = 4): Chamado {
  const originais = texto.split(/\s+/).filter(Boolean)
  const normais = originais.map((t) => normalizar(t).replace(/\s+/g, ''))

  for (let i = 0; i < Math.min(normais.length, maxPosicao + 1); i++) {
    let fim = -1
    if (ehMikoshi(normais[i])) {
      fim = i + 1
    } else if (
      i + 1 < normais.length &&
      PRIMEIRA_METADE.test(normais[i]) &&
      SEGUNDA_METADE.test(normais[i + 1])
    ) {
      fim = i + 2
    }
    if (fim < 0) continue

    const antes = normais.slice(0, i)
    if (!antes.every((t) => t === '' || ENCHIMENTO.has(t))) continue

    const comando = originais
      .slice(fim)
      .join(' ')
      .replace(/^[\s,.:;!?\-–—]+/, '')
      .trim()
    return { chamou: true, comando }
  }
  return { chamou: false, comando: '' }
}
