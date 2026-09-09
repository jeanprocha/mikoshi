import type { Transporte } from './tipo'

/**
 * Embrulha `window.mikoshi` (preload, ver `src/preload/index.ts`) na forma
 * do transporte. Não há tradução nenhuma a fazer: o preload já É um
 * transporte por IPC, só não tinha esse nome antes da 9.5 — o objeto que ele
 * expõe em `contextBridge.exposeInMainWorld('mikoshi', ...)` já bate 1:1 com
 * `Transporte`.
 *
 * Único lugar do renderer, fora deste arquivo e do preload, que ainda pode
 * citar `window.mikoshi` diretamente é este módulo — todo o resto (a Ilha
 * incluída) importa `transporteIpc` daqui.
 */
export const transporteIpc: Transporte = window.mikoshi
