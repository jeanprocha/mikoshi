import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

/**
 * INICIATIVA COM ORÇAMENTO (etapa 9.6, docs/G9-CABINE.md §4 9.6).
 *
 * Três mecanismos, todos em disco (`~/Mikoshi/iniciativas/`), para
 * sobreviver a reinício do app — uma iniciativa que o Jean nunca chega a
 * ver (porque o app fechou antes de contar) é pior do que nenhuma:
 *
 *  (a) TETO DE INTERRUPÇÕES — no máximo N por hora (padrão 3, fora do modo
 *      discreto). Quem decide interromper (falar sem ter sido chamada)
 *      pergunta primeiro a `podeInterromper`; se disser sim e ela falar de
 *      fato, chama `registrarInterrupcao` — só ISSO conta para o teto, não
 *      ler, pesquisar ou rascunhar (a persona já distingue as duas coisas
 *      em "## Iniciativa": o que ela pode COMEÇAR sozinha e o que conta
 *      como interromper o Jean são categorias diferentes).
 *  (b) DIÁRIO DE INICIATIVAS — `<dia>.md`, uma linha por coisa que ela fez
 *      sem ser pedida. É o que o Jean lê para confiar mais ou menos nela.
 *  (c) FILA DA VOLTA — o que ela guarda para contar de uma vez só quando
 *      ele voltar (de ociosidade longa, de reunião, ou porque o teto do
 *      item (a) recusou uma interrupção na hora).
 *
 * Sem `electron` de propósito (mesmo motivo de `lembretes.ts`/
 * `reflexaoDiaria.ts`): dá para bundlar e testar em Node puro
 * (`scripts/testar-iniciativas.mjs`), e `index.ts` (que tem Electron) é
 * quem decide QUANDO chamar cada método, olhando o `ContextoService`.
 */

export type ItemIniciativa = {
  oQue: string
  porQue: string
  resultado?: string
}

type Log = { write: (evento: string, dados?: Record<string, unknown>) => void }

type Opcoes = {
  /** ~/Mikoshi — mesmo baseDir de `lembretes.ts`/`reflexaoDiaria.ts`; o diário mora em `<baseDir>/iniciativas`. */
  baseDir: string
  log?: Log
  /** Relógio injetável — teste seco não deveria depender da hora real (mesmo padrão de `sincronizarMente.ts`). */
  agora?: () => Date
  /** Interrupções permitidas por hora fora do modo discreto (docs/G9-CABINE.md §4 9.6: "três por hora"). */
  tetoPorHora?: number
}

const TETO_PADRAO = 3
const JANELA_HORA_MS = 60 * 60_000
const ARQUIVO_FILA_DA_VOLTA = 'fila-da-volta.json'
const ARQUIVO_BRIEFING = 'briefing.json'
/** G.24 §3.H.3 — quanto tempo o "sim" do Jean ainda vale depois de "você voltou, quer o relato?". */
const JANELA_RELATO_PENDENTE_MS = 2 * 60_000

function hojeISO(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function horaAgora(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export class IniciativasService {
  private dir: string
  private agora: () => Date
  /** Timestamps (ms) das interrupções na última hora — janela deslizante, não contador que zera na hora cheia. */
  private interrupcoes: number[] = []
  private filaDaVolta: string[] = []
  /**
   * G.24 §3.H.3 ("Está aí?") — o relato completo, guardado enquanto ela só
   * perguntou "você voltou, quer o relato?" e espera o "sim". Em memória,
   * não em disco: ao contrário da fila da volta (item c, que pode esperar
   * horas até o app reabrir), esta janela é de 2 minutos — não vale a
   * complexidade de sobreviver a um reinício que quase nunca acontece nesse
   * meio-tempo.
   */
  private relatoPendente: { texto: string; guardadoEm: number } | null = null

  constructor(private opts: Opcoes) {
    this.dir = join(opts.baseDir, 'iniciativas')
    this.agora = opts.agora ?? ((): Date => new Date())
    mkdirSync(this.dir, { recursive: true })
    this.filaDaVolta = this.carregarFila()
  }

  private caminhoFila(): string {
    return join(this.dir, ARQUIVO_FILA_DA_VOLTA)
  }

  private caminhoBriefing(): string {
    return join(this.dir, ARQUIVO_BRIEFING)
  }

  private caminhoDiario(dataISO: string): string {
    return join(this.dir, `${dataISO}.md`)
  }

  private carregarFila(): string[] {
    try {
      if (!existsSync(this.caminhoFila())) return []
      const dados = JSON.parse(readFileSync(this.caminhoFila(), 'utf8'))
      return Array.isArray(dados) ? dados.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return [] // arquivo corrompido não pode impedir o app de abrir (mesmo espírito de lembretes.ts)
    }
  }

  private salvarFila(): void {
    try {
      writeFileSync(this.caminhoFila(), JSON.stringify(this.filaDaVolta, null, 2), 'utf8')
    } catch (err) {
      this.opts.log?.write('iniciativa-erro', { etapa: 'salvar-fila', erro: String(err) })
    }
  }

  // --- (a) TETO DE INTERRUPÇÕES -------------------------------------------

  /**
   * Verdadeiro quando ela PODE interromper agora: não está no modo discreto
   * e houve menos que o teto de interrupções na última hora (janela
   * deslizante a partir de `agora`, não "desde o início da hora cheia").
   */
  podeInterromper(discreto: boolean, agora: Date = this.agora()): boolean {
    if (discreto) return false
    const limite = agora.getTime() - JANELA_HORA_MS
    this.interrupcoes = this.interrupcoes.filter((t) => t > limite)
    return this.interrupcoes.length < (this.opts.tetoPorHora ?? TETO_PADRAO)
  }

  /** Registra que ela interrompeu de fato — só quem chamou `podeInterromper` e recebeu `true` deveria chamar isto. */
  registrarInterrupcao(motivo: string, agora: Date = this.agora()): void {
    this.interrupcoes.push(agora.getTime())
    this.opts.log?.write('iniciativa-interrupcao', {
      motivo,
      naUltimaHora: this.interrupcoes.length
    })
  }

  // --- (b) DIÁRIO DE INICIATIVAS ------------------------------------------

  /** Acrescenta uma linha ao diário de hoje — hora calculada aqui, não pelo chamador (uma verdade só sobre "agora"). */
  anotar(item: ItemIniciativa, agora: Date = this.agora()): void {
    const dataISO = hojeISO(agora)
    const caminho = this.caminhoDiario(dataISO)
    if (!existsSync(caminho)) {
      writeFileSync(caminho, `# Iniciativas — ${dataISO}\n\n`, 'utf8')
    }
    const resultado = item.resultado ? ` — ${item.resultado}` : ''
    appendFileSync(
      caminho,
      `- [${horaAgora(agora)}] ${item.oQue} (${item.porQue})${resultado}\n`,
      'utf8'
    )
    this.opts.log?.write('iniciativa-anotada', { oQue: item.oQue, porQue: item.porQue })
  }

  /** Conteúdo bruto do diário de hoje ('' se ainda não escreveu nada). */
  deHoje(agora: Date = this.agora()): string {
    const caminho = this.caminhoDiario(hojeISO(agora))
    try {
      return existsSync(caminho) ? readFileSync(caminho, 'utf8') : ''
    } catch {
      return ''
    }
  }

  // --- (c) FILA DA VOLTA ---------------------------------------------------

  /** Guarda algo para contar de uma vez, quando o Jean voltar (docs/G9-CABINE.md §1, "enquanto você não estava"). */
  guardarParaAVolta(texto: string): void {
    this.filaDaVolta.push(texto)
    this.salvarFila()
  }

  /** Devolve tudo que estava esperando e esvazia a fila — chamar sempre que for de fato contar (não só espiar). */
  relatoDaVolta(): string[] {
    const itens = this.filaDaVolta
    this.filaDaVolta = []
    this.salvarFila()
    return itens
  }

  // --- "ESTÁ AÍ?" — RELATO PENDENTE (G.24 §3.H.3) --------------------------
  // CHI 2024, "Better to Ask Than Assume": ao voltar de uma ausência longa,
  // ela não despeja o relato — só pergunta. O relato de verdade fica aqui,
  // esperando o "sim" (por voz/texto, no turno seguinte — `index.ts` injeta
  // a instrução em `linhaDeContexto`, mesmo molde de `ultimaConsulta`).

  /** Guarda o relato completo — chamar no MESMO instante em que ela pergunta "você voltou, quer o relato?". */
  guardarRelatoPendente(texto: string, agora: Date = this.agora()): void {
    this.relatoPendente = { texto, guardadoEm: agora.getTime() }
  }

  /**
   * Devolve o relato guardado e ESVAZIA — uso único, como `ultimaConsulta`/
   * `ultimaEntregaExec` (index.ts). `null` sem nada guardado, OU se já
   * passou a janela de 2 minutos desde que foi guardado: "sem resposta em 2
   * min, fica só o aviso" (G.24 §3.H.3) — sem este limite, um "sim" dito
   * minutos depois, sem relação nenhuma com a pergunta original, acionaria
   * um relato velho fora de contexto.
   */
  consumirRelatoPendente(agora: Date = this.agora()): string | null {
    const item = this.relatoPendente
    this.relatoPendente = null
    if (!item) return null
    if (agora.getTime() - item.guardadoEm > JANELA_RELATO_PENDENTE_MS) return null
    return item.texto
  }

  // --- ESTADO DO BRIEFING DA MANHÃ (9.7) -----------------------------------
  // Vive no mesmo diretório por ser o mesmo assunto (o que ela faz sozinha,
  // sem o Jean ter pedido) — mas é um arquivo à parte de `fila-da-volta.json`
  // porque a regra que protege é outra: nunca duas vezes no mesmo dia, não
  // "entregar quando puder".

  /** Já falou o briefing hoje? (comparado por data local, não por `agora - 24h`). */
  jaBriefouHoje(agora: Date = this.agora()): boolean {
    return this.lerEstadoBriefing().ultimaData === hojeISO(agora)
  }

  /** Marca ANTES de tentar montar/falar o briefing — mesma regra de `reflexaoDiaria.ts`: uma falha não pode virar retry-storm o dia inteiro. */
  marcarBriefingFeito(agora: Date = this.agora()): void {
    try {
      writeFileSync(
        this.caminhoBriefing(),
        JSON.stringify({ ultimaData: hojeISO(agora) }, null, 2),
        'utf8'
      )
    } catch (err) {
      this.opts.log?.write('iniciativa-erro', { etapa: 'marcar-briefing', erro: String(err) })
    }
  }

  private lerEstadoBriefing(): { ultimaData: string } {
    try {
      if (!existsSync(this.caminhoBriefing())) return { ultimaData: '' }
      const dados = JSON.parse(readFileSync(this.caminhoBriefing(), 'utf8'))
      return { ultimaData: typeof dados?.ultimaData === 'string' ? dados.ultimaData : '' }
    } catch {
      return { ultimaData: '' }
    }
  }
}

/**
 * A regra da "volta" (docs/G9-CABINE.md §1, §4 9.6, item 3): só é uma volta
 * de ociosidade LONGA quando (1) ele acabou de voltar a mexer agora mesmo —
 * `idleAnteriorMs` estava acima de `limiarAtivoMs` e `idleAtualMs` caiu
 * abaixo dele, a transição que um polling de `ContextoService` (que nunca
 * avisa sozinho de ociosidade, só de janela/mídia/reunião — ver
 * `contexto.ts`) precisa detectar por conta própria — E (2) a ausência antes
 * dessa volta durou pelo menos `limiarVoltaMs`. Pura de propósito: quem chama
 * (`index.ts`) só sabe ler `ContextoService.atual().ociosoHaMs` a cada poll;
 * a REGRA de quando isso vira "ela deveria falar" mora aqui, testável sem
 * Electron nem relógio real.
 */
export function foiVoltaDeOciosidadeLonga(
  idleAnteriorMs: number,
  idleAtualMs: number,
  limiarVoltaMs: number,
  limiarAtivoMs: number
): boolean {
  const acabouDeVoltarAMexer = idleAnteriorMs >= limiarAtivoMs && idleAtualMs < limiarAtivoMs
  return acabouDeVoltarAMexer && idleAnteriorMs >= limiarVoltaMs
}

/**
 * Monta o texto do "enquanto você não estava" (docs/G9-CABINE.md §1, §4 9.6).
 *
 * Função pura (sem `this`, sem disco): até dois itens é só concatenar — não
 * vale gastar uma chamada de modelo para juntar duas frases. Acima disso,
 * `resumir` decide (normalmente um Haiku barato, ver `index.ts`); se ela
 * falhar ou devolver vazio, cai para a concatenação em vez de ficar muda.
 *
 * Injetável de propósito (o mesmo motivo de `agora` em `IniciativasService`):
 * o teste seco prova a REGRA (quando chama o modelo, quando não chama, o que
 * acontece se ele falhar) com um `resumir` falso, sem gastar um tostão nem
 * depender de rede.
 */
export async function montarRelatoDaVolta(
  itens: string[],
  resumir: (itens: string[]) => Promise<string>
): Promise<string> {
  if (itens.length === 0) return ''
  if (itens.length <= 2) return itens.join(' ')
  try {
    const texto = (await resumir(itens)).trim()
    return texto || itens.join(' ')
  } catch {
    return itens.join(' ')
  }
}
