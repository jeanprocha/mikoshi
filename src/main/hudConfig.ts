import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname } from 'path'

export type PosicaoHud = { x: number; y: number }

/**
 * Só a posição do HUD, em arquivo próprio (`hud.json`) — cada dono com seu
 * arquivo. Quem guarda config lê o arquivo inteiro para a memória e reescreve
 * o arquivo inteiro ao salvar; dividir um arquivo entre dois donos faria um
 * apagar a chave do outro sempre que não soubesse da chave alheia.
 */
export class HudConfig {
  constructor(private caminho: string) {}

  ler(): PosicaoHud | null {
    try {
      if (!existsSync(this.caminho)) return null
      const d = JSON.parse(readFileSync(this.caminho, 'utf8'))
      if (typeof d.x === 'number' && typeof d.y === 'number') return { x: d.x, y: d.y }
    } catch {
      // arquivo corrompido: usa a posição padrão, não derruba o app
    }
    return null
  }

  salvar(pos: PosicaoHud): void {
    try {
      mkdirSync(dirname(this.caminho), { recursive: true })
      writeFileSync(this.caminho, JSON.stringify(pos), 'utf8')
    } catch {
      // posição não persistida não é motivo para incomodar o Jean
    }
  }
}
