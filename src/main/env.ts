import { execFileSync } from 'child_process'
import { existsSync, readFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'

export type ModoAuth = 'assinatura' | 'api' | 'nenhum'

/**
 * Decide COMO a Mikoshi se autentica na Anthropic (decisão do Jean,
 * 2026-08-25: consumir o PLANO da assinatura, não saldo de API).
 *
 * Ordem de preferência:
 * 1. `MIKOSHI_USAR_API=1` — válvula de escape: força o comportamento antigo
 *    (API key do ambiente/registro), para o Jean comparar ou reverter.
 * 2. **Assinatura** — se existir um token OAuth do plano: ou já no ambiente
 *    (`CLAUDE_CODE_OAUTH_TOKEN`), ou salvo em `~/Mikoshi/assinatura-token.txt`
 *    (gerado UMA vez pelo Jean com `claude setup-token`), ou o login do
 *    próprio CLI (`~/.claude/.credentials.json`). Neste modo a API key é
 *    REMOVIDA do ambiente de propósito: o CLI prefere a key quando as duas
 *    existem, e aí o plano nunca seria usado.
 * 3. **API** — o comportamento de sempre (key do ambiente ou do registro).
 *
 * Vale para TODAS as sessões que nascem deste processo (conversa principal,
 * reflexão diária, subagente local) — todas herdam este ambiente. A ponte
 * remota já era assinatura por natureza (o claude logado na máquina do
 * projeto).
 */
export function configurarAutenticacao(baseDir: string): ModoAuth {
  if (process.env.MIKOSHI_USAR_API === '1') {
    return ensureAnthropicKey() ? 'api' : 'nenhum'
  }

  const tokenArquivo = join(baseDir, 'assinatura-token.txt')
  if (!process.env.CLAUDE_CODE_OAUTH_TOKEN && existsSync(tokenArquivo)) {
    try {
      const token = readFileSync(tokenArquivo, 'utf8').trim()
      if (token) process.env.CLAUDE_CODE_OAUTH_TOKEN = token
    } catch {
      // arquivo ilegível: cai para as próximas opções
    }
  }

  const temLoginCli = existsSync(join(homedir(), '.claude', '.credentials.json'))
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN || temLoginCli) {
    delete process.env.ANTHROPIC_API_KEY
    return 'assinatura'
  }

  return ensureAnthropicKey() ? 'api' : 'nenhum'
}

/**
 * Garante ANTHROPIC_API_KEY no ambiente do processo. Se o app foi aberto por
 * um processo cujo ambiente é anterior ao `setx` (terminal antigo, launcher),
 * lê a variável direto do registro do usuário.
 */
export function ensureAnthropicKey(): boolean {
  if (process.env.ANTHROPIC_API_KEY) return true
  if (process.platform !== 'win32') return false
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', 'ANTHROPIC_API_KEY'], {
      encoding: 'utf8'
    })
    const match = out.match(/ANTHROPIC_API_KEY\s+REG_(?:EXPAND_)?SZ\s+(.+)/)
    if (match) {
      process.env.ANTHROPIC_API_KEY = match[1].trim()
      return true
    }
  } catch {
    // variável não existe no registro
  }
  return false
}
