#!/usr/bin/env bash
# Instala (ou reinstala) a unidade-modelo `mikoshi-conversa@.service` no systemd --user da VPS — uma instância por projeto
# (`systemctl --user start mikoshi-conversa@rein`). Molde de `conversa.sh` (a persona). A web sobe a instância no primeiro
# envio de mensagem e a reinicia na "Nova conversa"; `Restart=on-failure` retoma a sessão pela `sessao.json` depois de uma queda.
#
#   bash ~/mikoshi-ponte/conversa-projeto.sh instalar
#   systemctl --user status 'mikoshi-conversa@*'
set -euo pipefail

PONTE_DIR="${HOME}/mikoshi-ponte"
UNIDADES_DIR="${HOME}/.config/systemd/user"
UNIDADE="mikoshi-conversa@"

log() { printf '%s\n' "conversa-projeto.sh: $*"; }

instalar() {
  for f in conversa-projeto.mjs rodar-conversa.sh envelope.bundle.mjs; do
    if [ ! -f "${PONTE_DIR}/${f}" ]; then
      log "falta ${PONTE_DIR}/${f} — implante a ponte antes" >&2
      return 1
    fi
  done
  chmod +x "${PONTE_DIR}/rodar-conversa.sh"
  mkdir -p "${UNIDADES_DIR}" "${HOME}/claude" "${PONTE_DIR}/conversas"
  cat > "${UNIDADES_DIR}/${UNIDADE}.service" <<UNIDADE_EOF
[Unit]
Description=Mikoshi — a Conversa do projeto %i (Claude Code puro dentro da web, docs/CONVERSA-NA-WEB.md)
After=network.target

[Service]
Type=simple
WorkingDirectory=${PONTE_DIR}
ExecStart=/bin/sh ${PONTE_DIR}/rodar-conversa.sh %i
Restart=on-failure
RestartSec=5
KillSignal=SIGTERM
TimeoutStopSec=30

[Install]
WantedBy=default.target
UNIDADE_EOF
  systemctl --user daemon-reload
  # Sem linger a unidade --user morre quando a última sessão SSH fecha; a conversa precisa sobreviver sem ninguém logado.
  loginctl enable-linger "$(id -un)" 2>/dev/null || true
  log "instalada: systemctl --user start ${UNIDADE}<apelido>"
}

case "${1:-}" in
  instalar) instalar ;;
  *) echo "uso: $0 instalar" >&2; exit 2 ;;
esac
