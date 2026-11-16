/**
 * O tempo de cada comando da verificação do projeto, lembrado ENTRE atividades do mesmo projeto (rodada 8 da REIN, 16/11, item H).
 *
 * Por que existe: o pacote do dev lista os testes rápidos (até `TETO_DA_CHECAGEM_DO_DEV_MS`) que ele roda antes de dizer pronto, e a medida vinha só das
 * verificações DESTA atividade. Na primeira fase de código de cada repositório não há medida nenhuma, a regra "sem medida, não entra" deixava a lista vazia, e é
 * justamente nessa fase que a volta acontece (`--testsuite=Arquitetura` 10 s, `--filter=Ctrle` 7 s e `--filter=Cliente` 33 s reprovaram a fase 5 da Api, como na
 * rodada 6). A medida de uma atividade anterior vale: o comando é o mesmo e o tempo dele muda pouco.
 *
 * Onde mora: `<home>/atividades/.medidas-da-verificacao.json` (oculto: os laços `for d in *` de lá não o veem), o mesmo lugar e o mesmo molde da lista dos vermelhos
 * aceitos (`vermelhosDaSuite.ts`). Nada dentro dos repositórios do cliente. Formato:
 *   { "<apelido>/<repositório|(projeto)>": { "<comando>": { "ms": 7000, "area"?: "ctrle", "em": "<ISO>", "atividade"?: "<slug>", "estourou"?: true, "menorEm"?: "<ISO>", "cortes"?: 1, "cortadaEm"?: "<ISO>" } } }
 * Todos os comandos de UMA verificação levam o mesmo `em`: o maior `em` entre os de área é "a última verificação do repositório".
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { TETOS_DOS_AGENTES } from './agentes/descricoes'

export type MedidaDeComando = {
  ms: number
  area?: string
  em: string
  atividade?: string
  /** 16/11 (rodada 9, item 3): a medida foi CORTADA no teto de tempo da verificação — o número é o teto, não o tempo do comando. */
  estourou?: boolean
  /** 16/11 (rodada 9, registro de medidas): quando a `ms` guardada (a MENOR conhecida) foi medida. Sem o campo (arquivo antigo), vale `em`. */
  menorEm?: string
  /** 16/11 (rodada 10): quantos cortes SEGUIDOS a máquina ocupada deu sobre uma medida boa, que seguiu valendo. Um só: o segundo é corte de verdade. */
  cortes?: number
  /** 16/11 (rodada 10): a hora do corte perdoado (o `em` e o `ms` seguem sendo os da medida boa). */
  cortadaEm?: string
}

/** Depois deste tempo sem medida nova, a área cortada tenta de novo uma vez. */
export const DIAS_ATE_TENTAR_A_AREA_CORTADA = 7

/**
 * Cortada no teto: `estourou: true`, ou, em entrada anterior ao campo, `ms` no teto ou acima (Api `--filter=Os` gravou 120007 sem `estourou` na rodada 9,
 * e a área rodaria de novo, até 4 min por fase, antes de aprender).
 */
function medidaCortada(m: Pick<MedidaDeComando, 'ms' | 'estourou'> | undefined): boolean {
  return !!m && (m.estourou === true || (typeof m.ms === 'number' && m.ms >= TETOS_DOS_AGENTES.tempoDaVerificacaoMs))
}

/** A última medida conhecida do comando foi cortada no teto, e é recente: a área não roda na verificação da fase. */
export function areaCortadaNoRegistro(medida: MedidaDeComando | undefined, agoraMs: number = Date.now()): boolean {
  if (!medida || !medidaCortada(medida)) return false
  const quando = Date.parse(medida.em)
  return Number.isFinite(quando) && agoraMs - quando < DIAS_ATE_TENTAR_A_AREA_CORTADA * 86_400_000
}

/** O arquivo, na raiz das atividades. */
export function arquivoDasMedidasDaVerificacao(home: string): string {
  return join(home, 'atividades', '.medidas-da-verificacao.json')
}

const MAXIMO_POR_REPOSITORIO = 60

const chave = (apelido: string, repositorio: string): string => `${apelido}/${repositorio || '(projeto)'}`

function ler(home: string): Record<string, Record<string, MedidaDeComando>> {
  try {
    const arq = arquivoDasMedidasDaVerificacao(home)
    if (!existsSync(arq)) return {}
    const v = JSON.parse(readFileSync(arq, 'utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

/** O comando saiu sem ter rodado de verdade (não achou o executável, falha antes de 1 s com 126/127/255): o tempo dele não mede nada. */
const naoIniciou = (r: { codigo?: number; ms?: number }): boolean => (r.codigo === 126 || r.codigo === 127 || r.codigo === 255) && (r.ms ?? 0) < 1000

/**
 * Grava o `ms` de cada comando medido (a MENOR conhecida enquanto nenhuma das duas for corte; o corte novo substitui) numa verificação deste repositório. Nunca derruba quem chama: sem o registro, a primeira fase de código de
 * um repositório novo só fica sem a lista de testes rápidos, como antes.
 */
export function lembrarMedidasDaVerificacao(
  home: string,
  apelido: string,
  repositorio: string,
  resultados: ReadonlyArray<{ comando?: string; ms?: number; area?: string; codigo?: number; estourou?: boolean; pulada?: boolean }>,
  atividade?: string
): void {
  // A área que nem rodou (`pulada`) não renova a medida: o registro segue dizendo "cortada" com a data antiga, e os 7 dias contam dela.
  const medidos = resultados.filter((r) => r.comando && typeof r.ms === 'number' && Number.isFinite(r.ms) && !naoIniciou(r) && !r.pulada)
  if (!medidos.length) return
  try {
    const tudo = ler(home)
    const k = chave(apelido, repositorio)
    const doRepo = { ...(tudo[k] ?? {}) }
    const em = new Date().toISOString()
    for (const r of medidos) {
      const comando = r.comando as string
      const nova = Math.round(r.ms as number)
      const antes = doRepo[comando]
      let ms = nova
      let menorEm: string | undefined
      let estourou = r.estourou === true
      let cortes: number | undefined
      let cortadaEm: string | undefined
      if (estourou && antes && typeof antes.ms === 'number' && !medidaCortada(antes) && !((antes.cortes ?? 0) >= 1)) {
        // Rodada 10 da REIN (16/11): `--filter=Cliente` mediu 25,9 s e foi cortado aos 120 s com a máquina em carga 6,5 (duas linhas de base e a cópia do banco ao
        // mesmo tempo); o corte baniu a área por 7 dias e a fase 5, que mexia em Cliente, fechou verde sem rodá-la. Corte sobre uma medida boa, recente e de
        // até metade do teto é máquina ocupada: a boa segue valendo e o corte fica só marcado. O segundo seguido é corte de verdade.
        const quando = Date.parse(antes.menorEm ?? antes.em)
        const recente = Number.isFinite(quando) && Date.now() - quando < DIAS_ATE_TENTAR_A_AREA_CORTADA * 86_400_000
        if (recente && antes.ms <= TETOS_DOS_AGENTES.tempoDaVerificacaoMs / 2) {
          ms = antes.ms
          menorEm = antes.menorEm ?? antes.em
          estourou = false
          cortes = (antes.cortes ?? 0) + 1
          cortadaEm = em
        }
      }
      if (!estourou && cortes === undefined) {
        menorEm = em
        // Vale a MENOR medida conhecida: sob carga a máquina mede um teste rápido como lento, e a última medida o tirava da lista do dev justo quando ela
        // está ocupada (Web 20,8 s → 30,2 s e Api `--filter=Cliente` 25,9 s → 44,3 s na rodada 9). Corte guardado não é medida: a nova, boa, vale e o limpa.
        // A menor com mais de 7 dias é esquecida (o código e a máquina mudam).
        if (antes && typeof antes.ms === 'number' && !medidaCortada(antes)) {
          const quando = Date.parse(antes.menorEm ?? antes.em)
          const velha = !Number.isFinite(quando) || Date.now() - quando >= DIAS_ATE_TENTAR_A_AREA_CORTADA * 86_400_000
          if (!velha && antes.ms <= nova) {
            ms = antes.ms
            menorEm = antes.menorEm ?? antes.em
          }
        }
      }
      doRepo[comando] = { ms, ...(r.area ? { area: r.area } : {}), em, ...(atividade ? { atividade } : {}), ...(estourou ? { estourou: true } : {}), ...(menorEm ? { menorEm } : {}), ...(cortes ? { cortes, cortadaEm } : {}) }
    }
    const mantidos = Object.entries(doRepo)
      .sort((a, b) => (b[1].em < a[1].em ? -1 : b[1].em > a[1].em ? 1 : 0))
      .slice(0, MAXIMO_POR_REPOSITORIO)
    tudo[k] = Object.fromEntries(mantidos)
    const arq = arquivoDasMedidasDaVerificacao(home)
    mkdirSync(dirname(arq), { recursive: true })
    const tmp = `${arq}.${process.pid}.tmp`
    writeFileSync(tmp, `${JSON.stringify(tudo, null, 2)}\n`, 'utf8')
    renameSync(tmp, arq)
  } catch {
    // só memória da plataforma
  }
}

/** As medidas lembradas deste projeto e repositório (comando → medida). Vazio sem registro. */
export function medidasDoProjeto(home: string, apelido: string, repositorio: string): Map<string, MedidaDeComando> {
  const doRepo = ler(home)[chave(apelido, repositorio)] ?? {}
  return new Map(Object.entries(doRepo).filter(([, m]) => m && typeof m.ms === 'number'))
}
