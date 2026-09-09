#!/bin/bash
# A CONVERSA NA VPS (docs/G9-CABINE.md §4 9.5, Fase 7a) — sobe
# `ponte/conversa.mjs` sob `systemd --user`, unidade `mikoshi-conversa`,
# mesmo padrão de `cabine.sh` (Requires/After em cadeia não se aplica aqui:
# é uma unidade só, sem dependência de outra unidade da ponte — se a cabine
# estiver fora do ar, a conversa ainda sobe; só as ferramentas da cabine é
# que voltam com erro até a cabine voltar).
#
# Por que precisa da cabine e do Node instalados ANTES: `conversa.mjs` fala
# HTTP direto com o daemon da cabine em 127.0.0.1:47830 — se `cabine.sh
# instalar && cabine.sh subir` nunca rodou, as ferramentas da cabine na
# conversa vão falhar (erro de conexão recusada), mas a conversa em si sobe
# normalmente: ela só usa a cabine quando o Jean pede algo que precise dela.
#
# Idempotência: `instalar` roda quantas vezes for preciso (unidade
# sobrescrita com o mesmo conteúdo, `mkdir -p` não reclama).
#
#   conversa.sh instalar — unidade systemd --user, linger.
#   conversa.sh subir    — inicia a unidade.
#   conversa.sh descer   — para a unidade.
#   conversa.sh status   — uma linha da unidade + porta escutando.
set -uo pipefail

PONTE_DIR="${HOME}/mikoshi-ponte"
UNIDADES_DIR="${HOME}/.config/systemd/user"
UNIDADE="mikoshi-conversa"
PORTA_MESA="47822"

acao="${1:-}"

log() {
  echo "[conversa.sh] $*" >&2
}

cmd_instalar() {
  if [ ! -d "${PONTE_DIR}" ]; then
    echo "conversa.sh: ${PONTE_DIR} não existe — copie a ponte antes (scp de ponte/*)" >&2
    return 1
  fi
  if [ ! -f "${PONTE_DIR}/conversa.mjs" ] || [ ! -f "${PONTE_DIR}/conversa.bundle.mjs" ] || [ ! -f "${PONTE_DIR}/mesa.bundle.mjs" ]; then
    echo "conversa.sh: faltam arquivos em ${PONTE_DIR} (conversa.mjs / conversa.bundle.mjs / mesa.bundle.mjs) — rode 'npm run build:ponte' no repositório e copie de novo" >&2
    return 1
  fi

  log "dependências do Node (ws, o SDK, playwright já devem estar de pé pela cabine)..."
  (
    cd "${PONTE_DIR}" || exit 1
    npm install --no-audit --no-fund
  )

  log "unidade systemd --user em ${UNIDADES_DIR}..."
  mkdir -p "${UNIDADES_DIR}"
  cat > "${UNIDADES_DIR}/${UNIDADE}.service" <<UNIDADE_EOF
[Unit]
Description=Mikoshi — a conversa na VPS (mesa + bolso, docs/G9-CABINE.md Fase 7a)
After=network.target

[Service]
Type=simple
WorkingDirectory=${PONTE_DIR}
ExecStart=/usr/bin/env node ${PONTE_DIR}/conversa.mjs
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
UNIDADE_EOF

  systemctl --user daemon-reload
  systemctl --user enable "${UNIDADE}.service" >/dev/null

  # Mesmo motivo de `cabine.sh`: sem linger, a unidade `--user` morre quando
  # a última sessão SSH fecha. A conversa precisa sobreviver sem ninguém
  # logado — é justamente para isso que ela existe.
  loginctl enable-linger "$(id -un)"

  echo "instalado."
}

cmd_subir() {
  systemctl --user start "${UNIDADE}.service"
  sleep 1
  cmd_status
}

cmd_descer() {
  systemctl --user stop "${UNIDADE}.service"
  cmd_status
}

cmd_status() {
  local estado
  estado=$(systemctl --user is-active "${UNIDADE}.service" 2>/dev/null || echo "inativo")
  echo "${UNIDADE}: ${estado}"
  echo "porta escutando:"
  if ss -ltn 2>/dev/null | grep -E ":${PORTA_MESA}\b"; then
    :
  else
    echo "  a mesa da conversa não está escutando"
  fi
}

case "${acao}" in
  instalar) cmd_instalar ;;
  subir) cmd_subir ;;
  descer) cmd_descer ;;
  status) cmd_status ;;
  *)
    echo "uso: conversa.sh instalar|subir|descer|status" >&2
    exit 2
    ;;
esac
