import { execFileSync } from 'child_process'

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
