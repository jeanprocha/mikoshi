import { existsSync, mkdirSync, readdirSync } from 'fs'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk'
import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import type { AuditLog } from './logger'

/**
 * Ferramentas que o arquivo da Mikoshi recebe prontas — ver a nota abaixo
 * sobre por que ela não importa isso sozinha.
 */
const KIT = { createSdkMcpServer, tool, z }

/**
 * Carrega as ferramentas MCP que a própria Mikoshi criou em
 * `~/Mikoshi/ferramentas/<nome>/servidor.mjs` — a auto-evolução do §6 do
 * planejamento: ela escreve a ferramenta (com o Write de sempre, que já
 * passa por backup), e a ferramenta passa a existir de verdade.
 *
 * Reescaneado a cada nova sessão (boot ou "nova conversa"): uma ferramenta
 * criada agora já aparece na conversa seguinte, sem precisar fechar o app.
 * Um arquivo quebrado não derruba nada — só aquela ferramenta fica de fora,
 * e o motivo vai para o log.
 *
 * Convenção do arquivo: JavaScript puro (sem TypeScript, sem build), com
 * `export default` de uma FUNÇÃO que recebe `{ createSdkMcpServer, tool, z }`
 * já prontos e devolve o servidor. Ela não importa esse kit sozinha porque
 * `~/Mikoshi/ferramentas/` fica fora do projeto, sem `node_modules` na
 * ancestralidade — um `import '@anthropic-ai/claude-agent-sdk'` de lá falharia
 * sempre (achado testando de verdade, não só no papel). Injetar o kit evita
 * esse problema por completo: o arquivo dela não importa nada de terceiros.
 */
export async function carregarFerramentasCustom(
  raiz: string,
  log: AuditLog
): Promise<Record<string, McpServerConfig>> {
  mkdirSync(raiz, { recursive: true })
  const resultado: Record<string, McpServerConfig> = {}

  let pastas: string[] = []
  try {
    pastas = readdirSync(raiz, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  } catch {
    return resultado
  }

  for (const nome of pastas) {
    const caminho = join(raiz, nome, 'servidor.mjs')
    if (!existsSync(caminho)) continue
    try {
      // Cache-bust: sem isto, editar o arquivo não seria percebido — o Node
      // cacheia módulos ESM pelo caminho resolvido.
      const url = pathToFileURL(caminho)
      url.search = `t=${Date.now()}`
      const modulo = await import(url.href)
      const fabrica = modulo.default ?? modulo.servidor
      if (typeof fabrica !== 'function') {
        throw new Error('não exporta uma função (export default ausente ou não é função)')
      }
      const servidor = await fabrica(KIT)
      if (!servidor) throw new Error('a função não devolveu um servidor')
      resultado[nome] = servidor as McpServerConfig
      log.write('ferramenta-custom-carregada', { nome })
    } catch (err) {
      log.write('ferramenta-custom-erro', { nome, erro: String(err) })
    }
  }
  return resultado
}
