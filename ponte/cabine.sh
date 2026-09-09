#!/bin/bash
# A CABINE (docs/G9-CABINE.md §4, item 9.2) — o corpo dela na VPS.
#
# Esta etapa é só a INFRAESTRUTURA: um desktop virtual persistente com um
# Chromium de perfil persistente, visível por noVNC. As ferramentas MCP que
# a mandam navegar, clicar e ler página (`ver_cabine`, `navegar`, `clicar`,
# ...) são a fase seguinte — este script não sabe nada sobre agente, só sobe
# a máquina onde ele vai morar.
#
# ## Por que Xvfb
#
# Chromium com `--headless` não é suficiente aqui: o §4/9.2 pede uma janela
# que o Jean possa ESPIAR pelo noVNC ao vivo, e o `headless=false` do
# Playwright precisa de um X server de verdade para desenhar nele — sem
# monitor físico, isso é o Xvfb (X virtual framebuffer). É o mesmo troço que
# `xvfb-run` usa por baixo para rodar navegador com cabeça em CI sem tela.
#
# ## Por que Playwright instala o Chromium (e não `apt install chromium`)
#
# O Chromium do `apt` do Ubuntu 24.04 é um pacote snap disfarçado (o binário
# real é `/snap/bin/chromium`, que exige o daemon do snap de pé) — frágil
# demais para um processo que precisa sobreviver sozinho num systemd --user.
# O Playwright baixa um binário Chromium próprio, sem snap, na versão exata
# que a lib fala o protocolo CDP — a mesma dependência que a fase seguinte
# (o MCP `cabine`) já vai usar para controlar a página. Resolver a mesma
# pergunta duas vezes (um Chromium do apt para o systemd, outro do Playwright
# para o agente) seria o "segundo lugar que declara a mesma verdade" que a
# regra §0.3.2 proíbe.
#
# ## Por que só 127.0.0.1
#
# O Jean chega na cabine por túnel SSH (`ssh -L 6080:127.0.0.1:6080 mikoshi`),
# nunca pela internet — a VPS não tem outro controle de acesso na frente do
# noVNC, então uma porta aberta ao mundo seria a conta do Gmail, o WhatsApp e
# o que mais estiver logado na cabine ao alcance de quem varrer a faixa de
# IP da Hostinger. `x11vnc -listen 127.0.0.1` e `websockify 127.0.0.1:6080`
# garantem isso nos dois saltos (VNC cru e o WebSocket que o navegador fala).
# Documentado aqui e não resolvido por firewall de propósito: esta etapa não
# mexe em rede/firewall da VPS (docs/G9-CABINE.md, preâmbulo).
#
# ## Por que sem senha no x11vnc
#
# `-nopw`: como a porta 5900 só existe em loopback, quem chega nela já
# passou pela autenticação de verdade, que é a chave SSH do túnel. Uma senha
# de VNC por cima seria uma segunda fechadura na mesma porta que só o dono
# da primeira consegue abrir — teatro de segurança, não segurança a mais.
#
# ## O buraco do IPv6, achado ao vivo na VPS (2026-09-09) — e por que a
# defesa aqui é `-allow`, não um flag de bind
#
# `x11vnc` vem compilado com suporte a IPv6 LIGADO por padrão, e o
# `libvncserver` do Ubuntu 24.04 abre o socket `[::]:5900` (TODAS as
# interfaces IPv6) DENTRO da própria inicialização de `-rfbport` — antes de
# `-no6`/`-noipv6`/`-listen6` (todos testados ao vivo nesta VPS) terem chance
# de agir. Resultado medido: com qualquer um desses três, `ss -ltn` continua
# mostrando `[::]:5900 LISTEN`. A VPS da Hostinger tem endereço IPv6 público
# de verdade (`ip -6 addr show scope global` mostrou um `2a02:...`), então
# isto seria a porta da cabine alcançável pela internet — o oposto exato da
# regra "só 127.0.0.1" (docs/G9-CABINE.md §4).
#
# Não dá para fechar o SOCKET sem recompilar o x11vnc (fora do escopo: nada
# além dos pacotes `apt` listados) ou mexer em firewall/rede da VPS (proibido
# nesta etapa). A defesa que sobra, e que É suportada por este binário, é
# `-allow 127.0.0.1,::1`: uma lista de permissão aplicada depois do aceite do
# TCP, no handshake do protocolo VNC — uma conexão que chegue de qualquer
# endereço fora da lista é recusada por x11vnc antes de trocar um byte de
# tela. A porta continua "aberta" para um port scan (é a limitação real,
# registrada e não escondida), mas ninguém de fora consegue falar VNC com
# ela. `websockify` não tem esse problema (o endereço que ele recebe por
# argumento já é o único que ele abre) — o `-allow` cobre exatamente o salto
# que sobrou exposto.
#
# ## O Chromium AGORA sobe por `systemd --user` — pela unidade `cabine-chromium`
#
# Esta seção dizia o oposto até a Fase 3 do G.9 (2026-09-09): "o Chromium
# precisa ser um `persistent context` aberto e fechado pelo MESMO PROCESSO
# Node que depois vai clicar e navegar nele — isso é o daemon da cabine, que
# é a próxima fase deste plano". A próxima fase chegou: `ponte/cabine.mjs` é
# esse processo — ele abre o `persistent context` do Playwright na subida e
# fica de pé o dia inteiro servindo uma API HTTP em 127.0.0.1:47830, então
# ELE é o "mesmo processo" que a objeção original pedia, não o `cabine.sh`.
# Supervisioná-lo por `systemd --user` (Restart=on-failure) é exatamente o
# que faz o item 9.2 acontecer de verdade ("reabre o Chromium se ele
# morrer"): se o daemon cair, o systemd reabre o processo, que reabre o
# Chromium no MESMO perfil em disco (`~/cabine/perfil`) — as sessões logadas
# sobrevivem, só a aba solta se perde. `cabine-prova.mjs` continua existindo
# para provar o desktop à mão, sem subir o daemon nem depender de rede.
#
# ## Idempotência
#
# `instalar` roda quantas vezes for preciso: pacotes já instalados o apt
# pula sozinho, unidades systemd são sobrescritas com o mesmo conteúdo,
# `mkdir -p` e `chmod` não reclamam de diretório existente, e o
# `npx playwright install` não baixa de novo o que já está no lugar certo.
#
#   cabine.sh instalar   — pacotes apt, perfil do Chromium, unidades systemd,
#                           linger. Só aqui mexe em pacote e em disco fora de
#                           ~/cabine.
#   cabine.sh subir       — inicia as cinco unidades (Xvfb, WM, VNC, noVNC,
#                           o daemon).
#   cabine.sh descer      — para as cinco, na ordem inversa.
#   cabine.sh status      — uma linha por unidade + portas escutando.
#   cabine.sh medir       — RAM (MB) e CPU (%) somadas dos processos da
#                           cabine, uma linha de JSON.
set -uo pipefail

DISPLAY_CABINE=":9"
RESOLUCAO="1600x900x24"
PORTA_VNC="5900"
PORTA_NOVNC="6080"
CABINE_DIR="${HOME}/cabine"
PERFIL_DIR="${CABINE_DIR}/perfil"
PONTE_DIR="${HOME}/mikoshi-ponte"
UNIDADES_DIR="${HOME}/.config/systemd/user"
NOVNC_WEB="/usr/share/novnc"

PORTA_DAEMON="47830"

UNIDADES=(cabine-xvfb cabine-wm cabine-vnc cabine-novnc cabine-chromium)

acao="${1:-}"

log() {
  # stderr, para o stdout ficar limpo quando `medir` precisa ser só o JSON.
  echo "[cabine.sh] $*" >&2
}

# ------------------------------------------------------------------ instalar

cmd_instalar() {
  log "pacotes apt (Xvfb, openbox, x11vnc, novnc, websockify, fontes PT-BR e emoji)..."
  # DEBIAN_FRONTEND=noninteractive: nenhum destes pacotes costuma perguntar
  # nada, mas alguma dependência de fontes já pediu licença em outra máquina
  # no passado — a flag garante que isto roda sem alguém sentado no terminal.
  export DEBIAN_FRONTEND=noninteractive
  sudo -n apt-get update -qq
  sudo -n apt-get install -y -qq --no-install-recommends \
    xvfb openbox x11vnc novnc websockify \
    fonts-dejavu-core fonts-noto-color-emoji
  # `novnc` já traz `websockify` como dependência; pedimos os dois pelo nome
  # mesmo assim porque é o `websockify` que a unidade `cabine-novnc` chama
  # direto, e uma instalação explícita não depende de o mantenedor do pacote
  # continuar declarando essa dependência do jeito que está hoje.

  log "perfil do Chromium em ${PERFIL_DIR} (700)..."
  mkdir -p "${PERFIL_DIR}"
  chmod 700 "${CABINE_DIR}" "${PERFIL_DIR}"

  if [ ! -d "${PONTE_DIR}" ]; then
    echo "cabine.sh: ${PONTE_DIR} não existe — copie a ponte antes (scp de ponte/*)" >&2
    return 1
  fi

  log "Chromium via Playwright, dentro de ${PONTE_DIR}..."
  (
    cd "${PONTE_DIR}" || exit 1
    npm install --no-audit --no-fund
    # --with-deps instala as bibliotecas de sistema que o Chromium precisa
    # (libnss, libgtk, ...) — sem elas o binário baixado nem abre. É a mesma
    # flag que puxa "pacotes demais" às vezes; aceito de propósito (ver o
    # comentário no topo do arquivo e a restrição registrada no plano).
    npx --yes playwright install chromium --with-deps
  )

  log "unidades systemd --user em ${UNIDADES_DIR}..."
  mkdir -p "${UNIDADES_DIR}"
  escrever_unidades

  systemctl --user daemon-reload
  # `enable` (sem `start`): a sobrevivência a reboot vem daqui + do linger
  # abaixo. Start/stop de agora é trabalho do `subir`/`descer`, para o Jean
  # decidir quando a cabine está de pé sem esperar o próximo reboot.
  systemctl --user enable "${UNIDADES[@]/%/.service}" >/dev/null

  # Sem linger, unidades `--user` só rodam enquanto há uma sessão logada
  # (SSH aberto) — no instante em que a última sessão do jean fecha, o
  # systemd mata o `user@1000.service` inteiro e a cabine cai junto. Linger
  # é o que deixa `user@1000.service` de pé (e portanto a cabine) mesmo sem
  # ninguém logado, inclusive depois de reboot. Sem argumento, afeta o
  # próprio usuário que chama — não precisa de sudo.
  loginctl enable-linger "$(id -un)"

  echo "instalado."
}

# As quatro unidades. `Requires=`+`After=` na cadeia Xvfb → VNC/WM → noVNC
# fazem `systemctl --user start` de qualquer uma puxar as que faltam, na
# ordem certa — e fazem parar o Xvfb derrubar VNC e noVNC junto, em vez de
# deixar processo órfão apontando para um display que sumiu.
escrever_unidades() {
  cat > "${UNIDADES_DIR}/cabine-xvfb.service" <<UNIDADE
[Unit]
Description=Cabine da Mikoshi — Xvfb (desktop virtual em ${DISPLAY_CABINE})

[Service]
Type=simple
# -nolisten tcp: o X11 nunca fala com a rede, só com o socket local em
# /tmp/.X11-unix — é a mesma regra de "só 127.0.0.1" aplicada a um protocolo
# que nem usa porta TCP quando configurado assim.
ExecStart=/usr/bin/Xvfb ${DISPLAY_CABINE} -screen 0 ${RESOLUCAO} -nolisten tcp
# Espera o socket do X aparecer antes de dizer "ativo" — sem isto, a unidade
# seguinte (openbox/x11vnc) pode tentar conectar um instante cedo demais.
ExecStartPost=/bin/sh -c 'for i in \$(seq 1 50); do [ -e /tmp/.X11-unix/X${DISPLAY_CABINE#:} ] && exit 0; sleep 0.1; done; exit 1'
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
UNIDADE

  cat > "${UNIDADES_DIR}/cabine-wm.service" <<UNIDADE
[Unit]
Description=Cabine da Mikoshi — gerenciador de janelas (openbox)
Requires=cabine-xvfb.service
After=cabine-xvfb.service

[Service]
Type=simple
Environment=DISPLAY=${DISPLAY_CABINE}
ExecStart=/usr/bin/openbox
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
UNIDADE

  cat > "${UNIDADES_DIR}/cabine-vnc.service" <<UNIDADE
[Unit]
Description=Cabine da Mikoshi — x11vnc (127.0.0.1:${PORTA_VNC})
Requires=cabine-xvfb.service
After=cabine-xvfb.service

[Service]
Type=simple
# -forever: sem isto, x11vnc encerra sozinho assim que o primeiro cliente
# desconecta — bom para uma sessão manual, ruim para um serviço.
# -nopw + -listen 127.0.0.1: ver o comentário "por que sem senha" no topo.
# -allow 127.0.0.1,::1: ver o comentário "o buraco do IPv6" no topo — o
# socket IPv6 abre em todas as interfaces por limitação do libvncserver
# desta distro, e esta é a defesa que sobra sem recompilar nem mexer em rede.
ExecStart=/usr/bin/x11vnc -display ${DISPLAY_CABINE} -rfbport ${PORTA_VNC} -listen 127.0.0.1 -allow 127.0.0.1,::1 -forever -shared -nopw -noxdamage -quiet
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
UNIDADE

  cat > "${UNIDADES_DIR}/cabine-novnc.service" <<UNIDADE
[Unit]
Description=Cabine da Mikoshi — noVNC/websockify (127.0.0.1:${PORTA_NOVNC})
Requires=cabine-vnc.service
After=cabine-vnc.service

[Service]
Type=simple
ExecStart=/usr/bin/websockify --web=${NOVNC_WEB} 127.0.0.1:${PORTA_NOVNC} localhost:${PORTA_VNC}
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
UNIDADE

  cat > "${UNIDADES_DIR}/cabine-chromium.service" <<UNIDADE
[Unit]
Description=Cabine da Mikoshi — daemon do Chromium e API HTTP (127.0.0.1:${PORTA_DAEMON})
Requires=cabine-xvfb.service
After=cabine-xvfb.service cabine-wm.service

[Service]
Type=simple
Environment=DISPLAY=${DISPLAY_CABINE}
WorkingDirectory=${PONTE_DIR}
# node resolvido pelo PATH da unidade de usuário — a mesma coisa que
# rodar-sessao.sh e rodar-arquiteta.sh já assumem para o resto da ponte.
ExecStart=/usr/bin/env node ${PONTE_DIR}/cabine.mjs
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
UNIDADE
}

# ---------------------------------------------------------------- subir/descer

cmd_subir() {
  systemctl --user start "${UNIDADES[@]/%/.service}"
  # `systemctl start` retorna assim que o processo nasce, não quando a porta
  # já está aceitando conexão — sem esta folga, o `status` chamado na
  # sequência às vezes reporta "nenhuma porta escutando" por meio segundo de
  # diferença (achado ao vivo na VPS, 2026-09-09), o que pareceria falha e
  # não é.
  sleep 1
  cmd_status
}

cmd_descer() {
  # ordem inversa da subida: o daemon primeiro (ele é quem mais depende de
  # todo o resto de pé), depois noVNC e VNC, Xvfb por último (quem os outros
  # dependem dele).
  systemctl --user stop cabine-chromium.service cabine-novnc.service cabine-vnc.service cabine-wm.service cabine-xvfb.service
  cmd_status
}

# ------------------------------------------------------------------- status

cmd_status() {
  local unidade estado
  for unidade in "${UNIDADES[@]}"; do
    estado=$(systemctl --user is-active "${unidade}.service" 2>/dev/null || echo "inativo")
    echo "${unidade}: ${estado}"
  done
  echo "portas escutando:"
  if ss -ltn 2>/dev/null | grep -E ":(${PORTA_VNC}|${PORTA_NOVNC}|${PORTA_DAEMON})\b"; then
    :
  else
    echo "  nenhuma porta da cabine escutando"
  fi
}

# -------------------------------------------------------------------- medir

# JSON numa linha só, para quem chama (o relatório desta etapa, e mais tarde
# um painel de custo) poder ler sem parser de texto solto.
cmd_medir() {
  # O mesmo padrão em quatro processos de infraestrutura + o Chromium do
  # Playwright (aberto pelo daemon, `cabine.mjs`) e o próprio processo Node
  # do daemon, que aparecem no `ps` com `cabine/perfil` e `cabine.mjs` na
  # linha de comando.
  local padrao="Xvfb ${DISPLAY_CABINE}|/usr/bin/openbox|x11vnc .*${PORTA_VNC}|websockify .*${PORTA_NOVNC}|cabine/perfil|cabine\.mjs"
  local linhas
  linhas=$(ps -eo rss,pcpu,cmd --no-headers 2>/dev/null | grep -E "${padrao}" | grep -v grep || true)

  local ram_kb=0 cpu_pct="0" n=0
  if [ -n "${linhas}" ]; then
    while IFS= read -r linha; do
      [ -z "${linha}" ] && continue
      local rss cpu
      rss=$(awk '{print $1}' <<<"${linha}")
      cpu=$(awk '{print $2}' <<<"${linha}")
      ram_kb=$((ram_kb + rss))
      cpu_pct=$(awk -v a="${cpu_pct}" -v b="${cpu}" 'BEGIN{printf "%.1f", a+b}')
      n=$((n + 1))
    done <<<"${linhas}"
  fi
  local ram_mb=$((ram_kb / 1024))
  printf '{"processos":%d,"ramMb":%d,"cpuPct":%s}\n' "${n}" "${ram_mb}" "${cpu_pct}"
}

# ------------------------------------------------------------------------ cli

case "${acao}" in
  instalar) cmd_instalar ;;
  subir) cmd_subir ;;
  descer) cmd_descer ;;
  status) cmd_status ;;
  medir) cmd_medir ;;
  *)
    echo "uso: cabine.sh instalar|subir|descer|status|medir" >&2
    exit 2
    ;;
esac
