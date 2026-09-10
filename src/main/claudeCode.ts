import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

/**
 * Uma sessão viva do Claude Code CLI nesta máquina — o que `claude agents
 * --json` (2.1.241) devolve para cada uma, interativa (uma janela/aba aberta
 * de verdade) ou em segundo plano.
 *
 * NÃO tem o título que aparece na aba (ex.: "Visão geral do projeto") — isso
 * é gerado dentro da sessão e não sai por aqui. O que dá para identificar é a
 * pasta (`cwd`), o nome curto do processo (`name`, geralmente derivado do
 * hostname) e há quanto tempo está aberta (`startedAt`).
 */
export type SessaoClaudeCode = {
  pid: number
  cwd: string
  kind: string
  startedAt: number
  sessionId: string
  name: string
}

const TIMEOUT_LISTAR_MS = 10_000
/** Retomar uma sessão pode pensar/agir (ler arquivo, rodar comando) antes de responder — bem mais que uma consulta. */
const TIMEOUT_ENVIAR_MS = 5 * 60_000

/**
 * Onde está o binário `claude` nesta máquina.
 *
 * Mesma lição de `env.ts`/`ensureAnthropicKey` (docs internos: "PATH velho no
 * shell"): o processo que abriu a Mikoshi pode ter um PATH mais antigo que a
 * instalação do Claude Code — o instalador standalone grava em
 * `~/.local/bin`, e só um shell aberto DEPOIS disso herda essa entrada.
 * Resolve pelo caminho absoluto quando ele existe nesta máquina (confirmado
 * em 2026-09-09: `C:\Users\<user>\.local\bin\claude.exe`); cai para o nome
 * solto — deixa o SO procurar no PATH — quando não, para não travar numa
 * instalação diferente (outra máquina, ou o Jean reinstalando em outro lugar).
 */
function resolverExecutavelClaude(): string {
  const nome = process.platform === 'win32' ? 'claude.exe' : 'claude'
  const caminho = join(homedir(), '.local', 'bin', nome)
  return existsSync(caminho) ? caminho : 'claude'
}

/**
 * Lista as sessões do Claude Code CLI ativas nesta máquina agora.
 *
 * É só leitura (`claude agents --json`) — chame antes de `enviarAoClaudeCode`
 * para descobrir o `sessionId` certo, cruzando `cwd` e `name` com o que o
 * Jean descrever ("a da direita", "a do projeto tal"). Se sobrar dúvida
 * sobre qual das sessões é a certa, pergunte a ele em vez de chutar — mandar
 * na sessão errada não tem como desfazer (ver `enviarAoClaudeCode`).
 */
export async function listarSessoesClaudeCode(): Promise<SessaoClaudeCode[]> {
  const { stdout } = await execFileAsync(resolverExecutavelClaude(), ['agents', '--json'], {
    timeout: TIMEOUT_LISTAR_MS,
    windowsHide: true
  })
  const dados: unknown = JSON.parse(stdout || '[]')
  if (!Array.isArray(dados)) return []
  return dados.filter(
    (d): d is SessaoClaudeCode =>
      typeof d === 'object' && d !== null && typeof (d as SessaoClaudeCode).sessionId === 'string'
  )
}

export type ResultadoEnvio = { ok: true; resposta: string } | { ok: false; erro: string }

/**
 * Entrega uma mensagem numa sessão do Claude Code CLI que já existe nesta
 * máquina, como se o Jean tivesse escrito ali — mas por um processo NOVO
 * (`claude --resume <id> --print`), não dentro da janela que ele já tem
 * aberta.
 *
 * Investigação de 2026-09-09 (o Jean pediu isso por voz e não deu certo —
 * ver o relatório da tarefa): não existe hoje, na versão 2.1.241, nenhum
 * jeito documentado de injetar direto numa janela interativa já aberta. O
 * CLI abre um socket de controle por sessão (nome `cc-msg-<hash>`, visto no
 * evento de início de cada processo, capabilities `interrupt_receipt_v1` /
 * `msg_lifecycle_v1`), mas é interno, sem protocolo publicado — escrever
 * nele sem documentação arriscava travar ou corromper a sessão de verdade do
 * Jean, então este caminho foi descartado sem testar contra uma sessão real.
 * `--resume ... --print` É o caminho testado e comprovado: duas chamadas
 * separadas, em processos diferentes, continuaram a MESMA conversa
 * corretamente.
 *
 * A diferença que importa, e que a Mikoshi precisa avisar o Jean: a
 * mensagem entra no HISTÓRICO daquela sessão e a resposta volta aqui, mas
 * NÃO aparece na hora dentro de uma janela que já esteja aberta com aquela
 * sessão — ele só vê quando fechar e retomar (ou reabrir) aquela conversa
 * específica. Por isso é melhor para "deixa isso registrado para quando eu
 * voltar" do que para "manda isso AGORA na tela que está na minha frente".
 */
export async function enviarAoClaudeCode(
  sessionId: string,
  mensagem: string
): Promise<ResultadoEnvio> {
  try {
    const { stdout } = await execFileAsync(
      resolverExecutavelClaude(),
      ['--resume', sessionId, '--print', mensagem, '--output-format', 'json'],
      { timeout: TIMEOUT_ENVIAR_MS, windowsHide: true, maxBuffer: 10 * 1024 * 1024 }
    )
    const resultado: unknown = JSON.parse(stdout)
    if (
      typeof resultado === 'object' &&
      resultado !== null &&
      'result' in resultado &&
      typeof (resultado as { result: unknown }).result === 'string'
    ) {
      return { ok: true, resposta: (resultado as { result: string }).result }
    }
    return { ok: true, resposta: stdout.trim() }
  } catch (err) {
    return { ok: false, erro: String(err) }
  }
}
