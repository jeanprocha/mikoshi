import type { CapacitorConfig } from '@capacitor/cli'

/**
 * O bolso (docs/G9-CABINE.md §4 9.5, "Por que Capacitor e não React Native")
 * — embrulha a MESMA UI que a mesa serve, sem reescrever componente nenhum.
 * `webDir` aponta para `out/renderer` do repositório PRINCIPAL (não uma
 * cópia dentro de `bolso/`): é o mesmo build que `garantirPonte` copia para
 * a VPS, uma fonte só (§0.3.2) para o que a mesa e o bolso mostram.
 *
 * O Capacitor sempre carrega `webDir/index.html`; a mesa é `mesa.html`
 * (mesmo arquivo que a VPS serve) — `npm run preparar` (`preparar-www.mjs`)
 * faz uma CÓPIA para `index.html` antes de `cap sync`, sem tocar no
 * `mesa.html` original.
 */
const config: CapacitorConfig = {
  appId: 'br.com.mikoshi.bolso',
  appName: 'Mikoshi',
  webDir: '../out/renderer'
}

export default config
