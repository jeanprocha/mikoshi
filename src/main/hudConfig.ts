import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname } from 'path'

export type PosicaoHud = { x: number; y: number }

/**
 * Só a posição do HUD, em arquivo próprio (`hud.json`) — não dentro do
 * `config.json` do orçamento. As duas classes leem o arquivo inteiro para a
 * memória e reescrevem o arquivo inteiro ao salvar; se dividissem o mesmo
 * arquivo, salvar uma apagaria a chave da outra sempre que uma delas não
 * soubesse da chave alheia. Um arquivo por dono evita o problema de raiz.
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
