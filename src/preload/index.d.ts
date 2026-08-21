import type { MikoshiApi } from '../shared/types'

declare global {
  interface Window {
    mikoshi: MikoshiApi
  }
}

export {}
