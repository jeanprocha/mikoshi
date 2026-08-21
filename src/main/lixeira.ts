import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'fs'
import { readdir, rm } from 'fs/promises'
import { basename, dirname, join, resolve } from 'path'

const DIAS_GUARDADOS = 7
const TAMANHO_MAXIMO = 50 * 1024 * 1024 // 50 MB: acima disso não vale copiar

export type Entrada = {
  ts: string
  ferramenta: string
  original: string
  copia: string
  bytes: number
}

/**
 * Cópias de segurança do que a Mikoshi altera ou apaga.
 *
 * É o que permite liberar sem perguntar tudo que é reversível: antes de
 * mexer, o original vai para cá e pode voltar. Só o que NÃO dá para desfazer
 * chega a virar pedido de confirmação para o Jean.
 */
export class Lixeira {
  private indice: string

  constructor(private raiz: string) {
    mkdirSync(raiz, { recursive: true })
    this.indice = join(raiz, 'index.jsonl')
    void this.limparAntigos()
  }

  /**
   * Guarda o estado atual de um caminho. Devolve a entrada criada, ou null se
   * não havia nada a preservar (arquivo novo, por exemplo).
   */
  guardar(caminho: string, ferramenta: string): Entrada | null {
    const absoluto = resolve(caminho)
    if (!existsSync(absoluto)) return null

    let info: ReturnType<typeof statSync>
    try {
      info = statSync(absoluto)
    } catch {
      return null
    }
    if (!info.isFile()) return null // diretórios ficam fora do escopo por ora
    if (info.size > TAMANHO_MAXIMO) return null

    const agora = new Date()
    const carimbo = agora.toISOString().replace(/[:.]/g, '-')
    const pasta = join(this.raiz, carimbo.slice(0, 10), carimbo.slice(11))
    const copia = join(pasta, basename(absoluto))

    try {
      mkdirSync(pasta, { recursive: true })
      copyFileSync(absoluto, copia)
    } catch {
      return null
    }

    const entrada: Entrada = {
      ts: agora.toISOString(),
      ferramenta,
      original: absoluto,
      copia,
      bytes: info.size
    }
    try {
      appendFileSync(this.indice, JSON.stringify(entrada) + '\n', 'utf8')
    } catch {
      // perder a linha do índice não invalida a cópia
    }
    return entrada
  }

  /** Cópias mais recentes primeiro. */
  listar(limite = 20): Entrada[] {
    if (!existsSync(this.indice)) return []
    try {
      return readFileSync(this.indice, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Entrada)
        .filter((e) => existsSync(e.copia))
        .reverse()
        .slice(0, limite)
    } catch {
      return []
    }
  }

  /** Devolve um arquivo ao lugar de origem. */
  restaurar(copia: string): { ok: boolean; destino?: string; erro?: string } {
    const entrada = this.listar(500).find((e) => e.copia === copia || e.original === copia)
    if (!entrada) return { ok: false, erro: 'não achei essa cópia' }
    if (!existsSync(entrada.copia)) return { ok: false, erro: 'a cópia não existe mais' }

    try {
      mkdirSync(dirname(entrada.original), { recursive: true })
      copyFileSync(entrada.copia, entrada.original)
      return { ok: true, destino: entrada.original }
    } catch (err) {
      return { ok: false, erro: String(err) }
    }
  }

  /** Descarta cópias além do prazo de guarda. */
  private async limparAntigos(): Promise<void> {
    const limite = new Date(Date.now() - DIAS_GUARDADOS * 86_400_000)
      .toISOString()
      .slice(0, 10)
    try {
      for (const nome of await readdir(this.raiz)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(nome)) continue
        if (nome < limite) await rm(join(this.raiz, nome), { recursive: true, force: true })
      }
    } catch {
      // limpeza é oportunista
    }
  }
}
