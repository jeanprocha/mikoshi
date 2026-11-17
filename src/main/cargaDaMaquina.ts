/**
 * Um retrato barato da carga da máquina, para gravar junto de cada medição de tempo (suíte inteira, comandos da verificação da fase).
 *
 * 16/11 (atividade real só da Api, VPS de 2 processadores): do meio da atividade em diante TUDO ficou 4 a 5 vezes mais lento (`pint --test`
 * de 25 s para 118 s; os testes de arquitetura de 7,5 s para 37 s) e nenhum registro dizia por quê: carga alta por processos nossos em
 * paralelo, ou a máquina emprestada a outro (`steal` da VPS)? Sem o retrato ao lado do tempo, a lentidão não se explica depois. Por isso
 * cada medição leva `{ carga1, carga5, cpus, steal? }`.
 *
 * Barato de propósito: `os.loadavg()` e UMA leitura de `/proc/stat` (sem esperar 1 s entre duas). O `steal` é a fração do tempo de CPU
 * perdida para o hospedeiro DESDE A LEITURA ANTERIOR deste processo (a primeira leitura vale desde o boot); como as medições ficam minutos
 * umas das outras, a fração descreve justamente a janela em que o comando rodou. No Windows (e onde não há `/proc/stat`) o campo some:
 * `loadavg()` lá devolve zeros, e zeros fingiriam uma máquina folgada, então o retrato inteiro some (`null`).
 */
import { cpus as cpusDoSistema, loadavg as loadavgDoSistema } from 'os'
import { readFileSync } from 'fs'

export type CargaDaMaquina = {
  /** Carga média do último minuto e dos últimos 5 (`os.loadavg()`), 2 casas. */
  carga1: number
  carga5: number
  /** Quantos processadores a máquina tem: a carga só se lê contra isto. */
  cpus: number
  /** Fração (0 a 1, 3 casas) do tempo de CPU perdida para o hospedeiro desde a leitura anterior; ausente fora do Linux ou sem intervalo medido. */
  steal?: number
}

/** Os contadores acumulados da primeira linha de `/proc/stat` ("cpu  user nice system idle iowait irq softirq steal …"). */
export function lerContadoresDoProcStat(texto: string): { total: number; steal: number } | null {
  const linha = texto.split('\n').find((l) => /^cpu\s/.test(l))
  if (!linha) return null
  const n = linha.trim().split(/\s+/).slice(1).map(Number)
  // user nice system idle iowait irq softirq steal: `guest` e `guest_nice` já estão dentro de user/nice, somá-los contaria duas vezes.
  if (n.length < 8 || n.slice(0, 8).some((v) => !Number.isFinite(v))) return null
  return { total: n.slice(0, 8).reduce((s, v) => s + v, 0), steal: n[7]! }
}

export type DepsDaCarga = {
  loadavg?: () => number[]
  cpus?: () => number
  /** O texto de `/proc/stat`, ou `null` se não existe (Windows, contêiner sem o arquivo). */
  lerProcStat?: () => string | null
  plataforma?: string
}

const arredondar = (v: number, casas: number): number => Math.round(v * 10 ** casas) / 10 ** casas

/** Cada medidor lembra a leitura anterior do `/proc/stat`; o do processo é `cargaDaMaquina`. */
export function criarMedidorDaCarga(deps: DepsDaCarga = {}): () => CargaDaMaquina | null {
  const loadavg = deps.loadavg ?? loadavgDoSistema
  const cpus = deps.cpus ?? (() => cpusDoSistema().length)
  const plataforma = deps.plataforma ?? process.platform
  const lerProcStat =
    deps.lerProcStat ??
    ((): string | null => {
      try {
        return readFileSync('/proc/stat', 'utf8')
      } catch {
        return null
      }
    })
  let anterior: { total: number; steal: number } | null = null
  return () => {
    try {
      if (plataforma === 'win32') return null
      const [c1 = 0, c5 = 0] = loadavg()
      const retrato: CargaDaMaquina = { carga1: arredondar(c1, 2), carga5: arredondar(c5, 2), cpus: cpus() }
      if (plataforma === 'linux') {
        const texto = lerProcStat()
        const agora = texto ? lerContadoresDoProcStat(texto) : null
        if (agora) {
          const dTotal = agora.total - (anterior?.total ?? 0)
          const dSteal = agora.steal - (anterior?.steal ?? 0)
          if (dTotal > 0 && dSteal >= 0) retrato.steal = arredondar(dSteal / dTotal, 3)
          anterior = agora
        }
      }
      return retrato
    } catch {
      // Rastro de diagnóstico nunca derruba a medição que ele acompanha.
      return null
    }
  }
}

export const cargaDaMaquina = criarMedidorDaCarga()

/** `{ carga }` para espalhar no evento ou no JSON, ou `{}` quando o retrato não existe. */
export const campoDaCarga = (): { carga?: CargaDaMaquina } => {
  const c = cargaDaMaquina()
  return c ? { carga: c } : {}
}
