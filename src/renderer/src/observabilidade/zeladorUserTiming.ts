import { useEffect } from 'react'
import { useTransporte } from '../transporte/useTransporte'

/**
 * G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7) — o incidente de 2026-09-11: o
 * `react-dom` de DESENVOLVIMENTO chama `performance.mark`/`performance.measure`
 * a cada render (atrás de `supportsUserTiming`); o de PRODUÇÃO não chama
 * nada disto — é por isso que o uso diário virou `npm run iniciar` (build de
 * produção), não `npm run dev`. O zelador aqui é só a rede de segurança:
 * barato o bastante para não custar nada mesmo quando não há nada para
 * limpar (o caso normal, em produção).
 *
 * Decisão do Jean (2026-09-11): medição de desempenho só faz sentido na VPS
 * (as tarefas da Arquiteta); no Windows dele, o mais leve possível — sem
 * avisos periódicos, sem contador de render no código final. `window.__mikoshiZeladorDesligado`
 * só existe na captura headless (`scripts/captura/medir-memoria.cjs`) —
 * desliga a limpeza por uma sessão para medir o vazamento em DEV sem ela.
 */
declare global {
  interface Window {
    __mikoshiZeladorDesligado?: boolean
  }
}

const INTERVALO_MS = 5_000

/** Limpa `performance.mark`/`measure` se houver alguma coisa a limpar — em
 * produção é sempre um no-op (react-dom de produção nunca escreve nada
 * aqui). Usada pelo ciclo abaixo e por `useZeladorMemoriaAlta`. */
export function limparUserTimingAgora(): void {
  if (performance.getEntriesByType('measure').length > 0) {
    performance.clearMarks()
    performance.clearMeasures()
  }
}

/**
 * O zelador de verdade: um `setInterval` de 5s, chamado UMA VEZ em cada
 * `main.tsx` (o da ilha e o da mesa), fora da árvore React de propósito —
 * não pode depender de nenhum componente estar montado.
 */
export function iniciarZeladorUserTiming(): () => void {
  const id = setInterval(() => {
    if (window.__mikoshiZeladorDesligado) return
    limparUserTimingAgora()
  }, INTERVALO_MS)
  return () => clearInterval(id)
}

/**
 * O vigia de memória do main (`index.ts`, `MEMORIA_AVISO_MB`) pede uma
 * limpeza IMEDIATA quando a amostra de 30s vê o renderer passar de 2,5 GB —
 * não espera o próximo tick de 5s. Hook (precisa de `useTransporte()`, que
 * só existe dentro da árvore React) chamado uma vez em `Ilha.tsx` e em
 * `Mesa.tsx` — mesmo padrão de `useVitrine`/`useStatusLinha`, os dois
 * hospedeiros chamando a MESMA função, nunca uma segunda conta.
 */
export function useZeladorMemoriaAlta(): void {
  const transporte = useTransporte()
  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind === 'memoria-alta') limparUserTimingAgora()
    })
  }, [transporte])
}
