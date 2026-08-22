import { query } from '@anthropic-ai/claude-agent-sdk'
import type { CanUseTool, HookJSONOutput } from '@anthropic-ai/claude-agent-sdk'
import { existsSync, statSync } from 'fs'
import { isAbsolute, resolve } from 'path'
import type { MikoshiEvent } from '../shared/types'
import { registrar } from './confirmacoes'
import type { Lixeira } from './lixeira'
import type { AuditLog } from './logger'
import { classificar } from './risco'

const CONFIRMATION_TIMEOUT_MS = 10 * 60_000
const MAX_TURNOS = 40

// Mesma escolha da conversa principal — ver agent.ts.
const MODELO = process.env.MIKOSHI_MODEL || 'claude-sonnet-5'

let proximoId = 1

export type DepsProjeto = {
  lixeira: Lixeira
  log: AuditLog
  /** Emite direto na janela principal — cartões de confirmação aparecem no
   * mesmo chat. Não usar aqui o wrapper que alimenta a voz: o trabalho no
   * projeto é silencioso, só o resumo final volta para a conversa. */
  emit: (evt: MikoshiEvent) => void
}

/**
 * Delega uma tarefa a uma sessão do Claude Code isolada, com `cwd` na pasta
 * do projeto — é literalmente "abrir o Claude Code" naquele projeto, a
 * pedido da Mikoshi.
 *
 * Roda a MESMA classificação por reversibilidade da conversa principal
 * (risco.ts): o que é reversível passa com backup, o permanente vira cartão
 * de confirmação na janela principal (via a central de confirmações
 * compartilhada — confirmacoes.ts). Não transmite o raciocínio em streaming
 * nem fala em voz alta; devolve só o resumo final, que a Mikoshi principal
 * repassa ao Jean.
 */
export async function trabalharNoProjeto(
  pasta: string,
  pedido: string,
  deps: DepsProjeto
): Promise<string> {
  if (!existsSync(pasta) || !statSync(pasta).isDirectory()) {
    throw new Error(`a pasta "${pasta}" não existe ou não é um diretório`)
  }

  const resolverCaminho = (c: string): string => (isAbsolute(c) ? c : resolve(pasta, c))

  const canUseTool: CanUseTool = async (toolName, input, ctx) => {
    const id = ctx.toolUseID
    const risco = classificar(toolName, input)

    if (risco.classe === 'livre' || risco.classe === 'reversivel') {
      const copias =
        risco.classe === 'reversivel'
          ? risco.caminhos
              .map((c) => deps.lixeira.guardar(resolverCaminho(c), toolName))
              .filter((e): e is NonNullable<typeof e> => e !== null && e !== undefined)
          : []
      deps.log.write('projeto-tool-auto', {
        pasta,
        toolName,
        classe: risco.classe,
        copias: copias.map((c) => c.copia)
      })
      if (copias.length > 0) {
        deps.emit({ kind: 'backup-feito', arquivos: copias.map((c) => c.original) })
      }
      return { behavior: 'allow', updatedInput: input }
    }

    deps.log.write('projeto-tool-request', { pasta, id, toolName, input, motivo: risco.motivo })
    deps.emit({
      kind: 'tool-request',
      request: {
        id,
        toolName,
        input,
        title: ctx.title,
        displayName: ctx.displayName ? `[projeto] ${ctx.displayName}` : `[projeto] ${toolName}`,
        description: ctx.description,
        motivo: risco.motivo
      }
    })

    const aprovado = await new Promise<boolean>((resolvePromise) => {
      let cancelar: () => void
      const settle = (v: boolean): void => {
        cancelar()
        clearTimeout(timer)
        resolvePromise(v)
      }
      cancelar = registrar(id, settle)
      const timer = setTimeout(() => settle(false), CONFIRMATION_TIMEOUT_MS)
      ctx.signal.addEventListener('abort', () => settle(false), { once: true })
    })

    deps.log.write('projeto-tool-decision', { pasta, id, toolName, aprovado })
    deps.emit({ kind: 'tool-resolved', id, approved: aprovado })
    return aprovado
      ? { behavior: 'allow', updatedInput: input }
      : { behavior: 'deny', message: 'O Jean negou esta ação.' }
  }

  const preToolUse = async (): Promise<HookJSONOutput> => ({
    continue: true,
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: 'Mesma regra de permissão da conversa principal.'
    }
  })

  const idChamada = proximoId++
  deps.log.write('projeto-iniciado', { id: idChamada, pasta, pedido })

  const q = query({
    prompt: pedido,
    options: {
      model: MODELO,
      cwd: pasta,
      maxTurns: MAX_TURNOS,
      permissionMode: 'default',
      canUseTool,
      systemPrompt:
        `Você é a Mikoshi trabalhando temporariamente no projeto em ${pasta}, a pedido do Jean. ` +
        'Faça o que foi pedido. Ao terminar (ou se travar em algo que impeça continuar), ' +
        'termine sua última resposta com um resumo curto e direto em português — é só isso ' +
        'que volta para a conversa principal com o Jean.',
      hooks: { PreToolUse: [{ hooks: [preToolUse] }] }
    }
  })

  let resultado = ''
  for await (const msg of q) {
    if (msg.type === 'result') {
      resultado = msg.subtype === 'success' ? msg.result : `(terminou com problema: ${msg.subtype})`
      deps.log.write('projeto-concluido', {
        id: idChamada,
        pasta,
        subtype: msg.subtype,
        costUsd: msg.total_cost_usd
      })
    }
  }
  return resultado || 'Terminei, mas não gerei um resumo — confira os arquivos do projeto.'
}
