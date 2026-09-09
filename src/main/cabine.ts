import { spawn } from 'node:child_process'
import type { MikoshiEvent } from '../shared/types'
import type { AlvoClique, ClienteCabine, RespostaClique } from './ferramentasCabine'
import type { AuditLog } from './logger'

/**
 * O CLIENTE da cabine (docs/G9-CABINE.md, item 9.2 — Fase 3 do G.9).
 *
 * A cabine é o computador DELA na VPS (Xvfb + Chromium persistente, ver
 * `ponte/cabine.mjs`). Este arquivo não sabe nada de Electron de propósito —
 * é chamado de dentro de `ferramentas.ts`/`trabalho.ts`, que já são o main
 * process, mas nada aqui importa `electron`: só `child_process` e `AuditLog`
 * (`./logger`), sem dependência de Electron.
 *
 * Desde a Fase 7a do G.9 (docs/G9-CABINE.md, "a conversa na VPS", 2026-09-09)
 * este arquivo não decide mais COMO confirmar um clique perigoso — só REPORTA
 * que precisa (ver o comentário de `CabineService` abaixo e
 * `ferramentasCabine.ts`), porque agora existem dois hospedeiros possíveis
 * (o PC, com o cartão de sempre; a conversa na VPS, com a pergunta pela
 * mesa) e só a camada de cima sabe qual dos dois é.
 *
 * ## Por que SSH a cada chamada, e não um túnel `-L` persistente
 *
 * O plano oferece as duas opções; esta escolhe a mais simples de propósito.
 * Um túnel `-L 47830:127.0.0.1:47830` deixaria a porta do daemon acessível
 * DIRETO do Windows — e então o token teria de vir para cá também, para o
 * `curl` local autenticar. Isso é exatamente o que o plano proíbe ("o token
 * é lido na VPS... nunca copiado para o Windows"): mesmo guardado só em
 * memória do processo, o token teria atravessado a fronteira que a regra
 * traça. Rodando `ssh mikoshi '<comando com $(cat ~/cabine/token)>'`, quem lê
 * o arquivo é sempre o shell REMOTO — o Windows nunca vê o valor, só a
 * resposta JSON já autenticada.
 *
 * O preço é reconectar a cada chamada (handshake SSH, ~150-400ms). Foi
 * julgado aceitável para chamadas de ferramenta com ritmo humano (a Mikoshi
 * decidindo clicar, navegar, ler página) e mais ROBUSTO do que multiplexar
 * conexão (`ControlMaster`/`ControlPath`): esse mecanismo depende de socket
 * AF_UNIX, cujo suporte varia entre o OpenSSH do Git for Windows e o da
 * própria Microsoft — e um socket de controle órfão (o processo que o
 * segurava travou sem limpar) trava a chamada SEGUINTE em silêncio, o tipo de
 * falha mais difícil de diagnosticar numa máquina que ninguém está olhando o
 * dia inteiro. Se a latência incomodar na prática (medir, não supor — 9.3
 * vai chamar `ver` a cada poucos segundos para a vitrine), a multiplexação
 * fica como próximo passo, com o cuidado extra de limpar o socket na subida.
 */

const HOST = process.env.CABINE_SSH_HOST || 'mikoshi'
const SSH_CMD = process.env.CABINE_SSH_CMD || 'ssh'
const PORTA_DAEMON = Number(process.env.CABINE_PORTA) || 47830
const TIMEOUT_PADRAO_MS = 20_000
/** `ver`/`navegar` esperam o Chromium carregar página — folga maior. */
const TIMEOUT_LONGO_MS = 35_000

/** As únicas rotas que o daemon expõe — nunca formar o endpoint a partir de texto livre. */
const ROTAS = [
  'ver',
  'navegar',
  'clicar',
  'digitar',
  'teclar',
  'rolar',
  'ler_pagina',
  'abas',
  'estado'
] as const
type Rota = (typeof ROTAS)[number]

export type RespostaDaemon = { ok: boolean; erro?: string; [chave: string]: unknown }

/** Injetável para teste (`scripts/testar-cabine.mjs`): substitui o transporte SSH por uma chamada direta ao daemon falso. */
export type ChamarDaemon = (rota: Rota, corpo: Record<string, unknown>) => Promise<RespostaDaemon>

export type DepsCabine = {
  log: AuditLog
  /**
   * Não é mais usado AQUI DENTRO desde a Fase 7a (o `tool-request` do clique
   * perigoso agora nasce em `ferramentas.ts`, via `confirmar` injetado em
   * `criarFerramentasCabine`) — mas continua fazendo parte do contrato
   * porque `trabalho.ts` (fora do escopo desta etapa) monta este objeto com
   * `{ log: opts.log, emit: opts.emit }`, e os dois já vinham do mesmo lugar
   * que o resto do app usa para emitir evento. Removê-lo exigiria mexer em
   * `trabalho.ts`, que não é desta entrega.
   */
  emit: (evt: MikoshiEvent) => void
  /** Só para teste seco — produção sempre usa o SSH real (default abaixo). */
  chamar?: ChamarDaemon
}

/**
 * Um dublê de `ssh`/`sudo` pode ser um script `.mjs` em vez de um executável
 * de verdade (mesmo truque de `ambiente.mjs`, aqui só para o caso raro de
 * alguém apontar `CABINE_SSH_CMD` para um dublê de processo real em vez de
 * usar `chamar` injetado — o caminho de teste principal é `chamar`).
 */
function normalizarComando(cmd: string, args: string[]): { cmd: string; args: string[] } {
  if (/\.m?js$/i.test(cmd)) return { cmd: process.execPath, args: [cmd, ...args] }
  return { cmd, args }
}

/**
 * Roda `ssh <host> '<script remoto>'`, escrevendo o JSON do corpo no stdin
 * (o script remoto lê com `curl --data-binary @-`) — evita ter de escapar
 * aspas/acentos de um JSON dentro da linha de comando do SSH.
 */
function sshExec(script: string, corpoJson: string, timeoutMs: number): Promise<{ codigo: number; stdout: string; stderr: string }> {
  const { cmd, args } = normalizarComando(SSH_CMD, [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=10',
    HOST,
    script
  ])
  return new Promise((resolve) => {
    let proc
    try {
      proc = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    } catch (e) {
      resolve({ codigo: -1, stdout: '', stderr: String((e as Error)?.message ?? e) })
      return
    }
    let stdout = ''
    let stderr = ''
    let resolvido = false
    const finalizar = (r: { codigo: number; stdout: string; stderr: string }): void => {
      if (resolvido) return
      resolvido = true
      clearTimeout(temporizador)
      resolve(r)
    }
    const temporizador = setTimeout(() => {
      try {
        proc.kill('SIGKILL')
      } catch {
        // já pode ter morrido
      }
      finalizar({ codigo: -1, stdout, stderr: `${stderr}\n(a cabine não respondeu em ${timeoutMs}ms)`.trim() })
    }, timeoutMs)
    proc.stdout?.on('data', (d) => (stdout += d))
    proc.stderr?.on('data', (d) => (stderr += d))
    proc.on('close', (codigo) => finalizar({ codigo: codigo ?? -1, stdout, stderr }))
    proc.on('error', (e) => finalizar({ codigo: -1, stdout, stderr: String((e as Error)?.message ?? e) }))
    proc.stdin?.write(corpoJson)
    proc.stdin?.end()
  })
}

/** A implementação real: SSH até `mikoshi`, token lido lá, nunca aqui. */
async function chamarPorSsh(rota: Rota, corpo: Record<string, unknown>, timeoutMs: number): Promise<RespostaDaemon> {
  // Defesa a mais, não só tipo: `rota` compõe o comando remoto direto na
  // string (abaixo) — checar contra a allow-list em tempo de execução (e não
  // só confiar no tipo `Rota` do TypeScript, que desaparece no `.js` gerado)
  // é o que garante que NENHUM valor fora das rotas conhecidas do daemon vira
  // parte do script executado por `ssh`.
  if (!ROTAS.includes(rota)) {
    return { ok: false, erro: `rota desconhecida: ${String(rota)}` }
  }
  const script = `TOKEN=$(cat ~/cabine/token 2>/dev/null) && curl -s -m ${Math.ceil(timeoutMs / 1000)} -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1:${PORTA_DAEMON}/${rota}`
  const r = await sshExec(script, JSON.stringify(corpo ?? {}), timeoutMs + 5000)
  if (r.codigo !== 0) {
    return { ok: false, erro: `não consegui falar com a cabine: ${(r.stderr || r.stdout || `código ${r.codigo}`).trim().slice(0, 300)}` }
  }
  try {
    return JSON.parse(r.stdout.trim())
  } catch {
    return { ok: false, erro: `a cabine respondeu algo que não é JSON: ${r.stdout.trim().slice(0, 200)}` }
  }
}

/**
 * A cabine — o computador DELA na VPS (docs/G9-CABINE.md §3). Um Chromium
 * persistente que ela opera sozinha, para tudo que é navegador, contas e
 * pesquisa — o PC do Jean (`ComputadorService`) continua sendo só para o
 * desktop LOCAL dele.
 *
 * `implements ClienteCabine`: este é o lado SSH do porto definido em
 * `ferramentasCabine.ts` (Fase 7a do G.9) — usado pelo app no Windows, que
 * fala com o daemon da VPS a distância. `ClienteCabineLocal` é o outro lado,
 * HTTP direto, usado pela conversa que já roda NA VPS. As oito ferramentas
 * MCP (`ver_cabine`, `clicar_na_cabine`, ...) não sabem qual dos dois estão
 * chamando — só enxergam `ClienteCabine`.
 *
 * Até 2026-09-09 `clicar` decidia sozinho COMO perguntar ao Jean quando o
 * alvo parecia perigoso (a fila de `confirmacoes.ts` + o evento
 * `tool-request`, os únicos que fazem sentido dentro do Electron no PC dele).
 * Isso presumia um único hospedeiro. Agora `clicar` só REPORTA
 * `precisaConfirmacao` (o daemon já diz isso) e devolve — quem decide COMO
 * confirmar é a camada de cima (`criarFerramentasCabine`, via `confirmar`
 * injetado), porque só ela sabe se está rodando no PC (cartão de sempre) ou
 * na VPS (pergunta pela mesa, item 3 da Fase 7a).
 */
export class CabineService implements ClienteCabine {
  private chamar: ChamarDaemon

  constructor(private deps: DepsCabine) {
    this.chamar = deps.chamar ?? ((rota, corpo) => chamarPorSsh(rota, corpo, TIMEOUT_PADRAO_MS))
  }

  async ver(largura?: number): Promise<{ ok: true; base64: string; mimeType: string; largura: number; altura: number } | { ok: false; mensagem: string }> {
    const r = await this.chamarLongo('ver', largura ? { largura } : {})
    if (!r.ok) return { ok: false, mensagem: r.erro ?? 'não consegui ver a cabine.' }
    return {
      ok: true,
      base64: String(r.imagemBase64),
      mimeType: String(r.mimeType ?? 'image/jpeg'),
      largura: Number(r.largura),
      altura: Number(r.altura)
    }
  }

  async navegar(url: string): Promise<{ mensagem: string; ok: boolean }> {
    const r = await this.chamarLongo('navegar', { url })
    if (!r.ok) return { ok: false, mensagem: r.erro ?? 'não consegui navegar.' }
    return { ok: true, mensagem: `Naveguei para ${r.url} — título: "${r.titulo}".` }
  }

  /**
   * Clica na cabine. Quando o daemon reconhece que o alvo parece "enviar,
   * publicar, pagar..." (docs/G9-CABINE.md §5), devolve `precisaConfirmacao`
   * SEM clicar — quem decide como perguntar ao Jean e como refazer a chamada
   * com `confirmado: true` é `criarFerramentasCabine` (ferramentasCabine.ts),
   * não este cliente (ver o comentário da classe acima).
   */
  async clicar(alvo: AlvoClique, confirmado = false): Promise<RespostaClique> {
    const corpo = { ...(alvo as unknown as Record<string, unknown>), ...(confirmado ? { confirmado: true } : {}) }
    const r = await this.chamar('clicar', corpo)
    if (!r.ok) return { ok: false, mensagem: r.erro ?? 'não consegui clicar.' }
    if (r.precisaConfirmacao) {
      return {
        ok: true,
        mensagem: 'este clique precisa da confirmação do Jean.',
        precisaConfirmacao: true,
        alvoTexto: String(r.alvo ?? '(alvo sem texto identificado)')
      }
    }
    return { ok: true, mensagem: String(r.mensagem ?? 'Cliquei.') }
  }

  async digitar(texto: string): Promise<{ ok: boolean; mensagem: string }> {
    const r = await this.chamar('digitar', { texto })
    return { ok: Boolean(r.ok), mensagem: r.ok ? String(r.mensagem) : (r.erro ?? 'não consegui digitar.') }
  }

  async teclar(tecla: string): Promise<{ ok: boolean; mensagem: string }> {
    const r = await this.chamar('teclar', { tecla })
    return { ok: Boolean(r.ok), mensagem: r.ok ? String(r.mensagem) : (r.erro ?? 'não consegui teclar.') }
  }

  async rolar(dx: number, dy: number): Promise<{ ok: boolean; mensagem: string }> {
    const r = await this.chamar('rolar', { dx, dy })
    return { ok: Boolean(r.ok), mensagem: r.ok ? String(r.mensagem) : (r.erro ?? 'não consegui rolar.') }
  }

  async lerPagina(): Promise<{ ok: boolean; titulo?: string; url?: string; texto?: string; arvore?: unknown[]; mensagem?: string }> {
    const r = await this.chamar('ler_pagina', {})
    if (!r.ok) return { ok: false, mensagem: r.erro ?? 'não consegui ler a página.' }
    return {
      ok: true,
      titulo: String(r.titulo ?? ''),
      url: String(r.url ?? ''),
      texto: String(r.texto ?? ''),
      arvore: Array.isArray(r.arvore) ? r.arvore : []
    }
  }

  async abas(acao?: 'listar' | 'trocar', indice?: number): Promise<{ ok: boolean; abas?: unknown[]; mensagem?: string }> {
    const r = await this.chamar('abas', acao ? { acao, indice } : {})
    if (!r.ok) return { ok: false, mensagem: r.erro ?? 'não consegui listar as abas.' }
    return { ok: true, abas: Array.isArray(r.abas) ? r.abas : [] }
  }

  async estado(): Promise<{ ok: boolean; url?: string; titulo?: string; ociosoDesdeMs?: number; mensagem?: string }> {
    const r = await this.chamar('estado', {})
    if (!r.ok) return { ok: false, mensagem: r.erro ?? 'não consegui saber o estado da cabine.' }
    return {
      ok: true,
      url: r.url ? String(r.url) : undefined,
      titulo: r.titulo ? String(r.titulo) : undefined,
      ociosoDesdeMs: typeof r.ociosoDesdeMs === 'number' ? r.ociosoDesdeMs : undefined
    }
  }

  /** `ver`/`navegar` usam um timeout maior — a página pode demorar para carregar. */
  private chamarLongo(rota: Rota, corpo: Record<string, unknown>): Promise<RespostaDaemon> {
    if (this.deps.chamar) return this.deps.chamar(rota, corpo)
    return chamarPorSsh(rota, corpo, TIMEOUT_LONGO_MS)
  }
}
