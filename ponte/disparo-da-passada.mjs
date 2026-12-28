// O DISPARO DA PASSADA DE DOCUMENTAÇÃO pelo systemd (28/12/2026). Quem registra um trabalho (a sessão por conta, o chat) não pode subir o corredor
// de dentro do próprio processo: ele carrega as variáveis da sessão do Claude Code e o token dela, e o SDK de agentes herdaria tudo. Por isso se pede
// ao systemd de usuário, que tem ambiente próprio, a mesma unidade do temporizador de hora em hora.
// Módulo solto: só importa o Node.
import { execFile } from 'node:child_process'

export const UNIDADE_DA_PASSADA = 'mikoshi-base-andou-da-documentacao.service'
export const PRAZO_DO_DISPARO_MS = 5_000

/**
 * Pede a passada e volta na hora (`--no-block`). `{ ok: true }` ou `{ ok: false, motivo }`; NUNCA lança: o registro já está gravado e o disparo que
 * falhar fica para a passada de hora em hora. Unidade já rodando: o systemd aceita e não faz nada (o condutor dela confere de novo antes de sair).
 */
export function dispararPassadaPeloServico({ execFileFn = execFile, env = process.env } = {}) {
  const falhou = (e) => ({
    ok: false,
    motivo: e?.killed
      ? `o systemctl não respondeu em ${PRAZO_DO_DISPARO_MS / 1000} s`
      : String(e?.stderr || e?.message || e)
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 200)
  })
  return new Promise((resolve) => {
    try {
      // Só o que o `systemctl --user` precisa. Sem XDG_RUNTIME_DIR (ssh sem login, serviço) ele não acha o barramento do usuário.
      const limpo = {}
      for (const nome of ['PATH', 'HOME', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS'])
        if (env[nome]) limpo[nome] = env[nome]
      if (!limpo.XDG_RUNTIME_DIR && process.getuid)
        limpo.XDG_RUNTIME_DIR = `/run/user/${process.getuid()}`
      execFileFn(
        'systemctl',
        ['--user', 'start', '--no-block', UNIDADE_DA_PASSADA],
        { env: limpo, timeout: PRAZO_DO_DISPARO_MS },
        (erro, _saida, stderr) =>
          resolve(
            erro ? falhou({ killed: erro.killed, stderr, message: erro.message }) : { ok: true }
          )
      )
    } catch (e) {
      resolve(falhou(e))
    }
  })
}
