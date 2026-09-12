/**
 * A costura da fala (2026-09-10) — "a Mikoshi não deixa eu terminar a frase".
 *
 * O que o log mostrou (`2026-09-10.jsonl`, 22:25:25 a 22:25:45): o Jean fala
 * com pausa de hesitação no meio ("Dentro da VPS tem uma... [pausa] pasta
 * que..."), o Smart Turn v2 responde "completo" já no primeiro silêncio de
 * 200ms (`guarda_ms` 244 a 250), o fragmento vira turno, ela responde algo
 * curto ("Continua.", "Estou aqui, fala à vontade."), ele retoma, o barge-in
 * corta ela, e o PRÓXIMO fragmento vira outro turno — em laço, até ele dizer
 * "você está me cortando, espera aí". Em todos os fragmentos o Whisper já
 * tinha deixado a marca: a transcrição termina em "..." (o jeito dele de
 * escrever voz que foi sumindo) ou numa palavra que não fecha frase.
 *
 * A costura usa esse sinal: um texto que PARECE inacabado não vira turno na
 * hora — fica segurado por uma janela curta; se o Jean volta a falar dentro
 * dela, o pedaço seguinte é emendado no anterior e os dois seguem como uma
 * fala só. Se a janela esgota em silêncio, o que estava segurado segue
 * sozinho (nada se perde, só atrasa). Não mexe no detector: é uma segunda
 * opinião, textual, DEPOIS da transcrição, que só pode ATRASAR um turno,
 * nunca inventar um.
 *
 * Sem Electron (mesma separação de especulacao.ts/escuta.ts), para ser
 * testável sozinho — `npm run test:costura`.
 */
import { normalizar } from './chamado'

/**
 * Quanto um texto inacabado espera o resto. Conta a partir do último sinal de
 * fala: cada pedaço parcial da escuta ambiente (~1s de fala) e a chegada do
 * bloco final esticam a janela (`sinalDeFala`). O pior caso que ela precisa
 * cobrir é o último pedaço parcial (até ~1s antes do fim da fala) + o teto do
 * fim de turno (2s, `TETO_ESPERA_SEMANTICA_MS` em gravador.ts).
 */
export const JANELA_COSTURA_MS = 3000

/** Trava contra fala que nunca "termina" (todo pedaço acabando em "..."): no quarto pedaço, segue de qualquer jeito. */
const MAX_PEDACOS = 4

/**
 * Palavras que, no fim de uma fala, quase sempre dizem "ainda vem mais". Só
 * palavras funcionais (artigo, preposição, conjunção): um substantivo no fim
 * ("VPS", "backup") nunca segura. De fora de propósito, porque também fecham
 * frase com frequência: "isso", "está" (normaliza para "esta"), possessivos.
 */
const PALAVRAS_PENDURADAS = new Set([
  'a',
  'o',
  'as',
  'os',
  'um',
  'uma',
  'uns',
  'umas',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'em',
  'na',
  'no',
  'nas',
  'nos',
  'num',
  'numa',
  'ao',
  'aos',
  'pra',
  'pro',
  'para',
  'com',
  'por',
  'pelo',
  'pela',
  'pelos',
  'pelas',
  'sobre',
  'ate',
  'entre',
  'sem',
  'e',
  'ou',
  'mas',
  'que',
  'se',
  'porque',
  'entao',
  'tipo'
])

function normalizarPalavra(palavra: string): string {
  return palavra
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

/** O texto transcrito parece uma fala que parou no meio? Olha o texto CRU — `normalizar` (chamado.ts) apaga justamente a pontuação que importa aqui. */
export function pareceInacabada(texto: string): boolean {
  const t = texto.trim()
  if (!t) return false
  if (/(\.\.\.|…)$/.test(t) || /[,;:]$/.test(t)) return true
  if (/[.?!]$/.test(t)) return false
  const palavras = t.split(/\s+/)
  return PALAVRAS_PENDURADAS.has(normalizarPalavra(palavras[palavras.length - 1]))
}

/** Emenda dois pedaços tirando a marca de hesitação do fim do primeiro ("uma..." + "pasta" → "uma pasta"). */
function juntar(anterior: string, seguinte: string): string {
  return `${anterior.replace(/\s*(\.\.\.|…|[,;:])\s*$/, '')} ${seguinte}`.trim()
}

export type FalaEntregue = {
  texto: string
  urgente: boolean
  guardaMs?: number
  /** Quantas frases do gravador viraram esta fala (1 = nenhuma emenda). */
  pedacos: number
  /** 'direta': nunca foi segurada. 'costurada': emendou pedaços. 'janela': a janela esgotou com o texto ainda segurado. */
  motivo: 'direta' | 'costurada' | 'janela'
}

type Opcoes = {
  /** Quem manda o turno de verdade — só é chamado quando a fala está pronta para seguir. */
  onEnviar: (fala: FalaEntregue) => void
  janelaMs?: number
  maxPedacos?: number
  /** Injetáveis para teste; produção usa `setTimeout`/`clearTimeout`. */
  agendar?: (fn: () => void, ms: number) => unknown
  cancelar?: (handle: unknown) => void
}

type Pendente = {
  texto: string
  urgente: boolean
  guardaMs?: number
  pedacos: number
  handle: unknown
}

export class CosturaDeFala {
  private pendente: Pendente | null = null
  private readonly onEnviar: (fala: FalaEntregue) => void
  private readonly janelaMs: number
  private readonly maxPedacos: number
  private readonly agendar: (fn: () => void, ms: number) => unknown
  private readonly cancelar: (handle: unknown) => void

  constructor(opts: Opcoes) {
    this.onEnviar = opts.onEnviar
    this.janelaMs = opts.janelaMs ?? JANELA_COSTURA_MS
    this.maxPedacos = opts.maxPedacos ?? MAX_PEDACOS
    this.agendar = opts.agendar ?? ((fn, ms) => setTimeout(fn, ms))
    this.cancelar = opts.cancelar ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))
  }

  /** Há texto segurado esperando o resto — `index.ts` não especula em cima de um pedaço solto enquanto isto for verdade. */
  get segurando(): boolean {
    return this.pendente !== null
  }

  /**
   * Uma frase que já passou pelos filtros da escuta e mereceria virar turno.
   * Emenda no que estiver segurado; se o resultado ainda parece inacabado,
   * segura (e devolve 'segurada'); senão, entrega na hora.
   */
  entregar(texto: string, urgente: boolean, guardaMs?: number): 'segurada' | 'enviada' {
    let t = texto.trim()
    let u = urgente
    let pedacos = 1
    if (this.pendente) {
      this.cancelar(this.pendente.handle)
      t = juntar(this.pendente.texto, t)
      u = u || this.pendente.urgente
      pedacos = this.pendente.pedacos + 1
      this.pendente = null
    }
    if (pareceInacabada(t) && pedacos < this.maxPedacos) {
      this.pendente = {
        texto: t,
        urgente: u,
        guardaMs,
        pedacos,
        handle: this.agendar(() => this.esgotar(), this.janelaMs)
      }
      return 'segurada'
    }
    this.onEnviar({
      texto: t,
      urgente: u,
      guardaMs,
      pedacos,
      motivo: pedacos > 1 ? 'costurada' : 'direta'
    })
    return 'enviada'
  }

  /** Ele voltou a falar: a janela do que estiver segurado recomeça a contar. Sem nada segurado, não faz nada. */
  sinalDeFala(): void {
    if (!this.pendente) return
    this.cancelar(this.pendente.handle)
    this.pendente.handle = this.agendar(() => this.esgotar(), this.janelaMs)
  }

  /** Joga fora o que estiver segurado (pânico, "chega", "Mikoshi" sozinho). Devolve o texto descartado, para o log. */
  descartar(): string | null {
    if (!this.pendente) return null
    this.cancelar(this.pendente.handle)
    const texto = this.pendente.texto
    this.pendente = null
    return texto
  }

  private esgotar(): void {
    const p = this.pendente
    if (!p) return
    this.pendente = null
    this.onEnviar({
      texto: p.texto,
      urgente: p.urgente,
      guardaMs: p.guardaMs,
      pedacos: p.pedacos,
      motivo: 'janela'
    })
  }
}

/**
 * A continuação (2026-09-10, segunda rodada). A costura só segura frase que
 * PARECE inacabada; o log das 22:41 mostrou o outro jeito de cortar: frase
 * completa ("...os projetos têm uma pasta backup"), um respiro, e a seguinte
 * ("E são as tarefas que já foram feitas."). A resposta à primeira começou a
 * tocar em cima da segunda.
 *
 * O reprodutor já não começa a falar com ele no meio de uma frase
 * (`esperarVez`); isto decide o passo seguinte — quando a frase nova chega e
 * NADA da resposta anterior foi ouvido, a resposta era para meia ideia:
 * `index.ts` corta o turno e manda as duas frases juntas. Nunca emenda se já
 * houve ferramenta no turno (seria recomeçar trabalho em andamento), se
 * outro turno começou no meio, ou se passou tempo demais.
 */
export const JANELA_CONTINUACAO_MS = 15_000

export type EstadoTurnoAnterior = {
  msDesdeAEntrega: number
  /** Nenhum turno novo (nem fala solta dela, como lembrete) começou desde a frase anterior. */
  mesmoTurno: boolean
  turnoEmCurso: boolean
  usouFerramenta: boolean
  geradas: number
  ouvidas: number
}

export function deveEmendarNoTurnoAnterior(e: EstadoTurnoAnterior): boolean {
  if (!e.mesmoTurno || e.usouFerramenta || e.ouvidas > 0) return false
  if (e.msDesdeAEntrega > JANELA_CONTINUACAO_MS) return false
  return e.turnoEmCurso || e.geradas > 0
}

/**
 * G.17 §B (docs/G17-DECISOES-NA-CONVERSA.md §B) — o texto de verdade que vai
 * ao modelo quando `deveEmendarNoTurnoAnterior` manda emendar.
 *
 * O caso real do log (`2026-09-11.jsonl`, 21:35:39 a 21:35:43): a segunda
 * transcrição trouxe só o PEDAÇO NOVO ("E precisa de um comando
 * prioridade..."), e `${anterior} ${texto}` bastava. Mas o comentário de
 * `transcrever_parcial` (voice/sidecar.py, `final=True`) é claro: a passada
 * final manda o ÁUDIO INTEIRO da fala, e sem `sessao.fixado` (fala curta
 * demais para ter gerado parcial) ela decodifica esse áudio inteiro do
 * zero — se o gravador.ts algum dia tratar a pausa como a MESMA gravação
 * (sem cortar o `id`), a segunda transcrição viria com a primeira frase
 * inteira DENTRO dela, e `${anterior} ${texto}` duplicaria a frase toda.
 * Esta função cobre os dois casos com o mesmo dado: compara os textos
 * NORMALIZADOS (sem acento/pontuação — a mesma `normalizar` de chamado.ts;
 * `pareceInacabada` não pode usá-la porque precisa da pontuação crua, mas
 * aqui é exatamente o ruído que atrapalha comparar) e, se o pedaço novo já
 * COMEÇA pelo texto anterior, ele já é a fala inteira — usa ele como está,
 * nunca concatena por cima.
 */
export function mesclarContinuacao(anteriorTexto: string, texto: string): string {
  const a = anteriorTexto.trim()
  const t = texto.trim()
  if (!a) return t
  if (!t) return a
  if (normalizar(t).startsWith(normalizar(a))) return t
  return `${a} ${t}`
}
