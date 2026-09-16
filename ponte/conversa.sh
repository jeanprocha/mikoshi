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
#   conversa.sh instalar          — unidade systemd --user, linger.
#   conversa.sh subir             — inicia a unidade.
#   conversa.sh descer            — para a unidade.
#   conversa.sh status            — uma linha da unidade + porta escutando.
#   conversa.sh cadastrar-passkey — código de cadastro de uso único (Fase 7b).
#   conversa.sh caddy-instalar    — Caddy do repositório oficial (Fase 7b).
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

cmd_cadastrar_passkey() {
  if [ ! -f "${PONTE_DIR}/cadastrar-passkey.mjs" ] || [ ! -f "${PONTE_DIR}/autenticacao.bundle.mjs" ]; then
    echo "conversa.sh: faltam arquivos de autenticação em ${PONTE_DIR} (cadastrar-passkey.mjs / autenticacao.bundle.mjs) — rode 'npm run build:ponte' no repositório e copie de novo" >&2
    return 1
  fi
  ( cd "${PONTE_DIR}" && node cadastrar-passkey.mjs )
}

# Instala o Caddy do repositório oficial (idempotente: se já existe o
# binário, pula o apt) e, SÓ se `~/mikoshi-conversa/dominio.txt` já existir,
# aponta o override de systemd com o domínio e liga o serviço — sem domínio,
# fica instalado e desligado, sem site nenhum habilitado e sem porta aberta
# (quem abre 80/443 no ufw é o Jean, veja LEIA-ME-MESA.md).
cmd_caddy_instalar() {
  if ! command -v caddy >/dev/null 2>&1; then
    log "instalando o Caddy do repositório oficial..."
    sudo -n apt-get update -y || { echo "conversa.sh: 'sudo apt-get update' falhou" >&2; return 1; }
    sudo -n apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
      | sudo -n gpg --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
      | sudo -n tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
    sudo -n apt-get update -y
    sudo -n apt-get install -y caddy
  else
    log "caddy já instalado, pulando o apt."
  fi

  if [ ! -f "${PONTE_DIR}/Caddyfile" ]; then
    echo "conversa.sh: ${PONTE_DIR}/Caddyfile não existe — rode 'npm run build:ponte' (ele só copia, não gera) e copie a ponte de novo" >&2
    return 1
  fi
  sudo -n cp "${PONTE_DIR}/Caddyfile" /etc/caddy/Caddyfile

  local dominio_file="${HOME}/mikoshi-conversa/dominio.txt"
  if [ ! -f "${dominio_file}" ]; then
    sudo -n systemctl disable --now caddy >/dev/null 2>&1 || true
    echo "Caddy instalado, mas SEM site habilitado: ${dominio_file} não existe."
    echo "Crie o arquivo com o domínio (uma linha, sem https://) e rode 'conversa.sh caddy-instalar' de novo."
    return 0
  fi

  if [ "$(sudo -n systemctl is-active caddy-campo 2>/dev/null || true)" = "active" ]; then
    echo "conversa.sh: caddy-campo (Ctrl-e Campo) está ativo e ocupa 80/443 — combinado em 2026-09-16: desligue-o no mesmo passo em que liga o Caddy da Mikoshi (sudo systemctl disable --now caddy-campo) e rode caddy-instalar de novo; o nosso Caddyfile já importa /etc/caddy/sites/*.caddy, então os sites do Campo continuam servidos" >&2
    return 1
  fi

  local dominio
  dominio=$(tr -d '[:space:]' < "${dominio_file}")
  log "domínio configurado (${dominio}) — escrevendo o override do systemd..."
  sudo -n mkdir -p /etc/systemd/system/caddy.service.d
  printf '[Service]\nEnvironment=MIKOSHI_DOMINIO=%s\n' "${dominio}" \
    | sudo -n tee /etc/systemd/system/caddy.service.d/override.conf >/dev/null
  sudo -n systemctl daemon-reload
  sudo -n systemctl enable --now caddy
  sudo -n systemctl restart caddy
  echo "Caddy configurado e reiniciado para ${dominio}."
  echo "AINDA FALTA (só o Jean): apontar o DNS de ${dominio} para este servidor, e 'sudo ufw allow 80,443/tcp' quando estiver pronto para abrir a porta."
}

case "${acao}" in
  instalar) cmd_instalar ;;
  subir) cmd_subir ;;
  descer) cmd_descer ;;
  status) cmd_status ;;
  cadastrar-passkey) cmd_cadastrar_passkey ;;
  caddy-instalar) cmd_caddy_instalar ;;
  *)
    echo "uso: conversa.sh instalar|subir|descer|status|cadastrar-passkey|caddy-instalar" >&2
    exit 2
    ;;
esac
