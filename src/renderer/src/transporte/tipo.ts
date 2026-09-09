import type { MikoshiApi } from '../../../shared/types'

/**
 * O transporte (docs/G9-CABINE.md §4 9.5): a fronteira que hoje é
 * `window.mikoshi` extraída para uma interface com duas implementações —
 * IPC dentro do Electron (`transporteIpc.ts`) e WebSocket fora dele
 * (`transporteWs.ts`). O renderer inteiro passa a falar com ESTA forma, não
 * com `window.mikoshi` diretamente: é o que permite o mesmo `App.tsx` rodar
 * no palco (IPC) e na mesa (WS) sem duplicar uma linha de UI sequer.
 *
 * É a forma de `MikoshiApi`, menos os quatro métodos que já estavam mortos
 * nas duas pontas desde o orb hibernar (docs/G7.8-PALCO.md §7.8.2): eles
 * mandavam sinal para um HUD que não sobe mais, e não sobreviveriam a uma
 * implementação por WebSocket de qualquer jeito (não têm consumidor nem
 * aqui nem lá).
 */
export type Transporte = MikoshiApi
