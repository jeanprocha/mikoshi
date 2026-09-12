/**
 * Divide o texto que chega em streaming em sentenças faláveis.
 *
 * É o que dá a sensação de resposta imediata: assim que a primeira frase
 * fecha, ela já vai para o TTS enquanto o resto ainda está sendo gerado.
 */

// Não quebrar depois destas: são abreviações, não fim de frase.
const ABREVIACOES = /(?:^|\s)(?:sr|sra|dr|dra|prof|av|r|ex|etc|obs|fig|núm|no)\.$/i

// Baixo de propósito: "Claro!" e "Pronto." valem ser faladas na hora — é o
// que dá a sensação de resposta imediata. Serve só para não sintetizar
// fragmentos sem palavra nenhuma.
const MIN_CARACTERES = 6

// Linha contendo só --- (ou *** / ___) separa o resumo falável dos detalhes:
// dali em diante o texto vai para o chat, mas não para a voz.
const SEPARADOR_DETALHES = /(?:^|\n)[ \t]*(?:---|\*\*\*|___)[ \t]*(?:\n|$)/

export class DivisorDeSentencas {
  private buffer = ''
  private emCodigo = false
  private silenciado = false

  /**
   * G.20 §5.3 (docs/G20-AJUSTES-DE-INTERFACE.md §5.3): `separadorDeDetalhes`
   * (padrão `true`) é o comportamento de sempre — uma linha `---`/`***`/
   * `___` cala o resto do turno, certo para a fala normal de uma resposta
   * (o resumo falável termina ali, os detalhes ficam só no chat). A leitura
   * pedida (`lerEmVozAlta`, index.ts) passa `false`: ali a régua é só
   * markdown removido por `markdownParaFala` (leitura.ts) — o texto depois
   * dela continua fazendo parte do que foi pedido para ler.
   */
  constructor(private opcoes: { separadorDeDetalhes?: boolean } = {}) {}

  private get separadorDeDetalhesAtivo(): boolean {
    return this.opcoes.separadorDeDetalhes !== false
  }

  /** Acrescenta um pedaço e devolve as sentenças que fecharam. */
  adicionar(pedaco: string): string[] {
    if (this.silenciado) return []
    this.buffer += pedaco

    const separador = this.separadorDeDetalhesAtivo ? this.buffer.match(SEPARADOR_DETALHES) : null
    if (separador && separador.index !== undefined) {
      // Fala o que veio antes do separador e cala o resto do turno.
      this.buffer = this.buffer.slice(0, separador.index)
      const prontas = this.extrair()
      const resto = paraFala(this.buffer.trim())
      if (resto) prontas.push(resto)
      this.buffer = ''
      this.silenciado = true
      return prontas
    }

    return this.extrair()
  }

  private extrair(): string[] {
    const prontas: string[] = []
    for (;;) {
      const corte = this.acharCorte()
      if (corte < 0) break
      const bruto = this.buffer.slice(0, corte).trim()
      this.buffer = this.buffer.slice(corte)
      const limpo = paraFala(bruto)
      if (limpo) prontas.push(limpo)
    }
    return prontas
  }

  /** Devolve o que sobrou no fim do turno (frase sem pontuação final). */
  finalizar(): string | null {
    const resto = this.silenciado ? '' : paraFala(this.buffer.trim())
    this.buffer = ''
    this.emCodigo = false
    this.silenciado = false
    return resto || null
  }

  private acharCorte(): number {
    for (let i = 0; i < this.buffer.length; i++) {
      // Blocos de código não são falados: pulamos até fechar a cerca.
      if (this.buffer.startsWith('```', i)) {
        this.emCodigo = !this.emCodigo
        i += 2
        continue
      }
      if (this.emCodigo) continue

      const c = this.buffer[i]
      if (c !== '.' && c !== '!' && c !== '?' && c !== '\n') continue

      const trecho = this.buffer.slice(0, i + 1)
      if (trecho.trim().length < MIN_CARACTERES) continue
      if (c === '.') {
        if (ABREVIACOES.test(trecho)) continue
        // Ponto dentro de URL (https://site.com/x) não fecha frase.
        if (/https?:\/\/[^\s)]*$/.test(this.buffer.slice(0, i))) continue
        // Número decimal ou data: 3.14, 20.08 — não é fim de frase.
        if (/\d\.$/.test(trecho) && /^\d/.test(this.buffer.slice(i + 1).trimStart())) continue
      }
      return i + 1
    }
    return -1
  }
}

/** Limpa markdown e o que não faz sentido em voz alta. */
export function paraFala(texto: string): string {
  let t = texto

  // Linhas de fontes/referências são para ler, não para ouvir.
  t = t.replace(/^[ \t]*(?:fontes?|sources?|refer[êe]ncias?|links?)\s*:.*$/gim, '')
  t = t.replace(/```[\s\S]*?```/g, ' Mandei o código no chat. ')
  t = t.replace(/`([^`]+)`/g, '$1')
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, '')
  t = t.replace(/\*\*([^*]+)\*\*/g, '$1')
  t = t.replace(/\*([^*]+)\*/g, '$1')
  t = t.replace(/^\s*[-*+]\s+/gm, '')
  t = t.replace(/^\s*\d+\.\s+/gm, '')
  t = t.replace(/^\s*>\s?/gm, '')
  t = t.replace(/^\s*\|.*\|\s*$/gm, '') // linhas de tabela
  t = t.replace(/https?:\/\/\S+/g, 'link')
  t = t.replace(/\s+/g, ' ').trim()

  // Sobrou só pontuação/símbolo: não vale sintetizar.
  return /\p{L}|\p{N}/u.test(t) ? t : ''
}
