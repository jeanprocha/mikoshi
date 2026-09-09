import type { MikoshiEvent } from '../shared/types'
import type { RespostaVer } from './ferramentasCabine'

/**
 * A MINIATURA AO VIVO DA CABINE (docs/G9-CABINE.md §4 9.3 — Fase 4 do G.9).
 *
 * "Espiar pelos olhos dela": um quadro JPEG de 320px a cada ~2s, mostrado na
 * vitrine e na mesa enquanto ela está agindo na cabine. O ponto inteiro do
 * plano é custo: cada quadro é uma ida por SSH até a VPS (ver `cabine.ts`),
 * então este serviço só liga o laço quando alguém está de fato olhando —
 * `observar(true)` chega pela vitrine (hover) e pela mesa (aba visível),
 * `observar(false)` no oposto, e SEM consumidor nenhum não sai um único SSH.
 *
 * Contagem, não booleano (`contador`, não `interessado`): a vitrine e a mesa
 * podem estar olhando ao mesmo tempo, e cada uma só sabe do próprio lado —
 * se a vitrine fecha enquanto a mesa segue visível, o laço não pode parar.
 * O preço é aceitar "o mais recente vence" se um lado mandar um `false`
 * órfão (aba fechada sem `visibilitychange` disparar, por exemplo): a
 * contagem fica presa acima de zero até o próximo par correto — o mesmo
 * risco que a memória espelhada já aceita (docs/G9-CABINE.md §3).
 *
 * DELIBERADAMENTE sem `electron`: só o `MikoshiEvent` do contrato
 * compartilhado. É o que deixa `scripts/testar-miniatura.mjs` bundlar este
 * arquivo com esbuild e testá-lo em Node puro, contra um `CabineService`
 * falso — nem VPS, nem SSH, nem Chromium (mesmo padrão de `mesa.ts`).
 */

/**
 * Só os dois métodos que a miniatura usa — em produção é `trabalho.cabine`
 * (`CabineService`, ver `cabine.ts`); no teste seco é um dublê. `RespostaVer`
 * vem de `ferramentasCabine.ts` (o mesmo tipo que `ver_cabine` usa) em vez
 * de redeclarado aqui — `estado()` não é uma ferramenta MCP (não entra em
 * `ClienteCabine`), por isso continua só nesta interface local.
 */
export type CabineParaMiniatura = {
  ver(largura?: number): Promise<RespostaVer>
  estado(): Promise<{
    ok: boolean
    url?: string
    titulo?: string
    ociosoDesdeMs?: number
    mensagem?: string
  }>
}

export type DepsMiniaturaCabine = {
  cabine: CabineParaMiniatura
  emit: (evt: MikoshiEvent) => void
  log: { write: (evento: string, dados?: Record<string, unknown>) => void }
  /**
   * Os cinco parâmetros abaixo têm default de produção e existem só para o
   * teste seco (`scripts/testar-miniatura.mjs`) poder rodar em milissegundos
   * o que na VPS leva segundos — timers de verdade (`setInterval`/
   * `setTimeout`), nunca um relógio falso injetado: o teste passa números
   * pequenos aqui em vez de mockar `Date`/`setTimeout` globalmente.
   */
  intervaloMs?: number
  ociosoLimiteMs?: number
  backoffMs?: number
  larguraPx?: number
  /** A cada quantos quadros bem-sucedidos loga `miniatura-custo` (default 30). */
  quadrosPorAmostraCusto?: number
}

const INTERVALO_PADRAO_MS = 2000
const OCIOSO_LIMITE_PADRAO_MS = 30_000
const BACKOFF_PADRAO_MS = 10_000
const LARGURA_PADRAO_PX = 320
const QUADROS_PADRAO_AMOSTRA_CUSTO = 30

export class MiniaturaCabineService {
  private contador = 0
  private timer: ReturnType<typeof setInterval> | null = null
  private timerBackoff: ReturnType<typeof setTimeout> | null = null
  /** Cobre estado()+ver() do MESMO tique — nunca duas `ver` em voo ao mesmo tempo. */
  private chamadaEmVoo = false
  private ausenteJaEmitido = false
  private somaBytes = 0
  private somaDuracaoMs = 0
  private quadrosContados = 0

  constructor(private deps: DepsMiniaturaCabine) {}

  /** Só para o teste seco inspecionar sem expor os campos privados. */
  get observando(): boolean {
    return this.timer !== null
  }

  /**
   * Canal `cabine:observar` (docs/G9-CABINE.md §4 9.3) — permitido pelo WS
   * (não é só-local): a vitrine manda pelo IPC, a mesa pelo WebSocket, e os
   * dois caem exatamente aqui pelo mesmo `despacho` de `index.ts`.
   */
  observar(ativo: boolean): void {
    this.contador = Math.max(0, this.contador + (ativo ? 1 : -1))
    if (this.contador > 0) this.iniciarLaco()
    else this.pararLaco()
  }

  /** Fecha timers pendentes — chamado no `will-quit` do app, mesmo padrão de `ContextoService.parar()`/`ServidorMesa.parar()`. */
  destruir(): void {
    this.contador = 0
    this.pararLaco()
    if (this.timerBackoff) {
      clearTimeout(this.timerBackoff)
      this.timerBackoff = null
    }
  }

  private iniciarLaco(): void {
    if (this.timer) return
    this.ausenteJaEmitido = false
    // Primeiro quadro na hora (não espera o primeiro intervalo) — é o que
    // faz a miniatura aparecer assim que o Jean leva o mouse até o topo, em
    // vez de dois segundos de espaço vazio na vitrine.
    void this.tique()
    this.timer = setInterval(() => void this.tique(), this.deps.intervaloMs ?? INTERVALO_PADRAO_MS)
  }

  private pararLaco(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  /**
   * Um tique: primeiro pergunta `estado()` (barato) para saber se ela está
   * ociosa; só pede `ver()` (o caro, uma ida a mais por SSH) se não está.
   * `chamadaEmVoo` cobre as duas chamadas juntas — se a cabine demorar a
   * responder, o tique inteiro é pulado, nunca duas `ver` sobrepostas.
   */
  private async tique(): Promise<void> {
    if (this.chamadaEmVoo) return
    this.chamadaEmVoo = true
    try {
      const estado = await this.deps.cabine.estado()
      if (!estado.ok) throw new Error(estado.mensagem ?? 'não consegui saber o estado da cabine')

      const ociosoMs = estado.ociosoDesdeMs ?? 0
      if (ociosoMs >= (this.deps.ociosoLimiteMs ?? OCIOSO_LIMITE_PADRAO_MS)) {
        // Ociosa: para de perguntar (custo zero) até um novo `observar(true)`
        // reabrir o laço — "a miniatura some sozinha quando a cabine está
        // ociosa" (aceite da 9.3). Quem reabre é o PRÓXIMO gesto de olhar
        // (reabrir a vitrine, a mesa recuperar visibilidade); enquanto isso
        // nenhuma chamada nova sai, mesmo com consumidor ainda de pé.
        this.pararLaco()
        if (!this.ausenteJaEmitido) {
          this.ausenteJaEmitido = true
          this.deps.emit({ kind: 'cabine-miniatura', ausente: true })
        }
        return
      }

      const inicio = Date.now()
      const quadro = await this.deps.cabine.ver(this.deps.larguraPx ?? LARGURA_PADRAO_PX)
      const duracaoMs = Date.now() - inicio
      if (!quadro.ok) throw new Error(quadro.mensagem)

      this.deps.emit({
        kind: 'cabine-miniatura',
        jpegBase64: quadro.base64,
        largura: quadro.largura,
        altura: quadro.altura,
        url: estado.url ?? '',
        titulo: estado.titulo ?? '',
        em: Date.now()
      })
      this.registrarCusto(quadro.base64, duracaoMs)
    } catch (err) {
      // Erro de SSH nunca vira exceção para cima — só log e backoff; o resto
      // do app (voz, chat, atividades) segue normal mesmo com a cabine fora.
      this.deps.log.write('miniatura-erro', { erro: String((err as Error)?.message ?? err) })
      this.backoff()
    } finally {
      this.chamadaEmVoo = false
    }
  }

  /** Para o laço por um tempo e tenta de novo sozinho — sem isto, uma VPS fora do ar levaria um SSH fracassado a cada 2s. */
  private backoff(): void {
    this.pararLaco()
    this.timerBackoff = setTimeout(() => {
      this.timerBackoff = null
      if (this.contador > 0) this.iniciarLaco()
    }, this.deps.backoffMs ?? BACKOFF_PADRAO_MS)
  }

  /**
   * `miniatura-custo`: tamanho médio do JPEG e tempo médio da chamada a
   * cada N quadros (default 30) — para o Jean comparar com `palco-desempenho`
   * (ver `index.ts`) sem precisar somar linha por linha do log bruto. Janela
   * fixa não sobreposta: soma e conta zeram a cada registro.
   */
  private registrarCusto(base64Jpeg: string, duracaoMs: number): void {
    this.somaBytes += Buffer.byteLength(base64Jpeg, 'base64')
    this.somaDuracaoMs += duracaoMs
    this.quadrosContados++
    const janela = this.deps.quadrosPorAmostraCusto ?? QUADROS_PADRAO_AMOSTRA_CUSTO
    if (this.quadrosContados < janela) return
    this.deps.log.write('miniatura-custo', {
      quadros: this.quadrosContados,
      tamanhoMedioBytes: Math.round(this.somaBytes / this.quadrosContados),
      duracaoMediaMs: Math.round(this.somaDuracaoMs / this.quadrosContados)
    })
    this.somaBytes = 0
    this.somaDuracaoMs = 0
    this.quadrosContados = 0
  }
}
