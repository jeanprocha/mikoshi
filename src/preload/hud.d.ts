import type { HudApi } from '../shared/types'

declare global {
  interface Window {
    hud: HudApi
  }
}

export {}
