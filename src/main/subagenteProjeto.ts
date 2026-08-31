import { query } from '@anthropic-ai/claude-agent-sdk'
import type { CanUseTool, HookJSONOutput } from '@anthropic-ai/claude-agent-sdk'
import { existsSync, statSync } from 'fs'
import { isAbsolute, resolve } from 'path'
import type { ItemTrabalho, MikoshiEvent } from '../shared/types'
import { registrar } from './confirmacoes'
import type { Lixeira } from './lixeira'
import type { AuditLog } from './logger'
import { classificar } from './risco'

const CONFIRMATION_TIMEOUT_MS = 10 * 60_000
const MAX_TURNOS = 40
/** Mesmo limite da ponte (ponte-trabalho.mjs) — o espelho mostra a saída real, não o comando inteiro. */
const LIMITE_SAIDA = 4000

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
  /** Empurra um item no espelho de trabalho (docs/G7.8-PALCO.md §7.8.5) — já vem com o apelido/identificador amarrado (ver ferramentas.ts). */
  registrarEspelho: (item: ItemTrabalho) => void
  /**
   * Contrato do executor. Sem ele a sessão local não sabe que existe uma `.IA`
   * no projeto (docs/G8-MIKOSHI-SERVIDOR.md §0.3.3).
   *
   * Desde a 8.6 os dois caminhos NÃO leem o mesmo arquivo: a sessão remota lê
   * o documento vivo em `/home/jean/metodologia.md`, na VPS; aqui chega a
   * SEMENTE que veio com o app (`ponte/metodologia.md`), porque uma pasta no
   * Windows não alcança a VPS e não deveria depender dela. É a mesma cópia que
   * semeia o lado de lá, e a diferença entre as duas é um `diff` — ver
   * src/main/metodologia.ts. Este caminho é o que a §0.6.1 aposenta.
   */
  contrato?: string
}

/** content de bloco (Messages API) vem string OU array — normaliza para texto, igual à ponte. */
function textoDoConteudo(conteudo: unknown): string {
  if (typeof conteudo === 'string') return conteudo
  if (Array.isArray(conteudo)) {
    return conteudo
      .map((b) =>
        b && typeof b === 'object' && 'text' in b && typeof b.text === 'string' ? b.text : ''
      )
      .filter(Boolean)
      .join('\n')
  }
  return ''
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
  deps.registrarEspelho({ tipo: 'inicio', em: Date.now(), texto: `iniciando (${MODELO}, local)…` })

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
        'que volta para a conversa principal com o Jean.' +
        (deps.contrato ? `\n\n---\n\n${deps.contrato}` : ''),
      hooks: { PreToolUse: [{ hooks: [preToolUse] }] }
    }
  })

  let resultado = ''
  try {
    for await (const msg of q) {
      if (msg.type === 'assistant') {
        // Mesma leitura da ponte (ponte-trabalho.mjs) — texto e chamada de
        // ferramenta chegam por bloco, não em streaming (achado testando a
        // 7.8.5, 2026-08-26: sem isto, o espelho nunca via nada de projeto
        // local, só o resumo final).
        for (const bloco of msg.message?.content ?? []) {
          if (bloco.type === 'text' && bloco.text) {
            deps.registrarEspelho({
              tipo: 'texto',
              em: Date.now(),
              texto: bloco.text.trim().slice(0, 4000)
            })
          } else if (bloco.type === 'tool_use') {
            deps.registrarEspelho({
              tipo: 'ferramenta',
              em: Date.now(),
              nome: bloco.name,
              input: bloco.input as Record<string, unknown>
            })
          }
        }
      } else if (msg.type === 'user') {
        // A saída real de cada ferramenta — sem isto o espelho só narrava "usando X…".
        for (const bloco of msg.message?.content ?? []) {
          if (
            typeof bloco !== 'object' ||
            bloco === null ||
            !('type' in bloco) ||
            bloco.type !== 'tool_result'
          )
            continue
          const texto = textoDoConteudo((bloco as { content?: unknown }).content).trim()
          if (!texto) continue
          const erro = 'is_error' in bloco && bloco.is_error === true
          deps.registrarEspelho({
            tipo: 'saida',
            em: Date.now(),
            texto: texto.slice(0, LIMITE_SAIDA),
            erro
          })
        }
      } else if (msg.type === 'result') {
        resultado =
          msg.subtype === 'success' ? msg.result : `(terminou com problema: ${msg.subtype})`
        deps.log.write('projeto-concluido', {
          id: idChamada,
          pasta,
          subtype: msg.subtype,
          costUsd: msg.total_cost_usd
        })
        deps.registrarEspelho({
          tipo: 'fim',
          em: Date.now(),
          resultado,
          custoUsd: msg.total_cost_usd ?? 0
        })
      }
    }
  } catch (err) {
    deps.registrarEspelho({ tipo: 'erro', em: Date.now(), mensagem: String(err).slice(0, 500) })
    throw err
  }
  return resultado || 'Terminei, mas não gerei um resumo — confira os arquivos do projeto.'
}
