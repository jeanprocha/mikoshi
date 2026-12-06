#!/bin/bash
# A VPN Check Point do DKT, na VPS (docs/G8.8-AMBIENTE-DKT.md, Fase 4 do
# G.8.8a). Chamado só por `ponte/ambiente.mjs` — nunca direto por uma sessão.
#
# Cliente real: `snx-rs` 4.9.1 (não o `snx` oficial — esse é setuid e pede
# senha em prompt interativo, o que não dá para automatizar). Binário em
# `/home/jean/snx-rs`; config em `/etc/snx-rs/dkt.conf` (root, chmod 600),
# com usuário/senha da VPN JÁ EMBUTIDOS ali dentro — foram gerados uma vez a
# partir de `.env.ambientes` sem passar pelo argv nem pelo log deste script.
# Por isso `subir`/`descer` aqui NÃO recebem segredo nenhum, nem por STDIN:
# não há mais credencial para repassar.
#
# A REGRA NOVA (G.8.8a Fase 4): a VPN não fica de pé por um tempo fixo —
# cada chamada de `ambiente.mjs` sobe, faz UMA operação, e derruba. O
# homem-morto que existia como mecanismo principal (Fase 3) virou só rede de
# segurança: 5 min, rearmado a cada `subir`, para o caso do processo Node
# morrer entre subir e descer.
#
# A VPN DA ATIVIDADE (06/12, decisão do Jean): a regra de cima vale fora de
# atividade. Com uma atividade viva do projeto, o `ambiente.mjs` chama
# `subir-atividade`: a VPN fica de pé até o fim da atividade, como a
# openvpn3 da REIN já ficava. O "sobe, opera, derruba" derrubava a VPN entre
# uma chamada e outra, e a prova de tela na homologação não se sustentava.
# Quem derruba é o fim da atividade e o vigia de 5 min (`vpnFimDaAtividade`
# e `fecharVpnsSemAtividade`, no ambiente.mjs). Dois mecanismos:
#   - a MARCA (`MARCA_ATIVIDADE`): diz ao `subir` comum (o botão da tela, a
#     consulta de outra sessão) que NÃO rearme os 5 min por cima de uma VPN
#     que uma atividade está usando. Mora em /run: some no reinício da
#     máquina, junto com a VPN. O `sudo -n` não repassa variável de
#     ambiente, por isso o modo é um subcomando e não um `VPN_LIMITE`;
#   - o homem-morto continua existindo, de 12 h, rearmado a cada
#     `subir-atividade`: se o fim da atividade e o vigia falharem os dois, a
#     VPN do cliente ainda cai sozinha.
#
# Quatro subcomandos:
#   vpn.sh subir            — sobe a VPN (snx-rs) se não estiver de pé; idempotente.
#   vpn.sh subir-atividade  — o mesmo, como VPN da atividade (marca, 12 h).
#   vpn.sh descer           — derruba a VPN, desarma o homem-morto e tira a marca.
#   vpn.sh estado           — só lê, não mexe em nada (não precisa de sudo).
#
# `subir`/`subir-atividade`/`descer` mexem na rede da máquina: quem chama este
# script (o `ambiente.mjs`) já roda o script INTEIRO por `sudo -n vpn.sh <subcomando>`
# — então aqui dentro já se está como root, e não há um segundo `sudo -n`
# por cima. A VPS já tem sudo sem senha para o usuário `jean`
# (docs/G8.8-LEVANTAMENTO.md §1.3; ainda irrestrito, ver
# `ponte/mikoshi-vpn.sudoers` e o relatório da Fase 4).
#
# NUNCA imprime segredo, em nenhuma linha, em nenhum caso de erro — não há
# mais segredo passando por aqui, mas o cuidado fica registrado.
set -uo pipefail

SNX_RS="/home/jean/snx-rs"
SNX_CONF="/etc/snx-rs/dkt.conf"
SNX_LOG="/tmp/mikoshi-vpn-snx.log"
INTERFACE_VPN="snx-tun"
UNIDADE_HOMEM_MORTO="mikoshi-vpn-morto"
HOMEM_MORTO_MINUTOS="5"
# A VPN da atividade: a marca e o prazo da rede de segurança (ver o topo).
# O `ambiente.mjs` (MARCA_SNX) e o `estadoDaVpn.ts` (marcaDaSnx) leem o mesmo caminho.
MARCA_ATIVIDADE="/run/mikoshi-vpn-snx.atividade"
HOMEM_MORTO_ATIVIDADE="12h"
# Tempo real medido na VPS (Fase 4): a interface sobe em ~0,5s. 20s é folga
# generosa para uma rede mais lenta num dia ruim, sem travar para sempre.
TIMEOUT_SUBIDA_SEGUNDOS="20"
TIMEOUT_DESCIDA_SEGUNDOS="10"

acao="${1:-}"

log() {
  # stderr, nunca stdout — o stdout é só o que o ambiente.mjs espera parsear.
  echo "[vpn.sh] $*" >&2
}

interface_de_pe() {
  ip -o link show 2>/dev/null | grep -q "${INTERFACE_VPN}:"
}

rota_padrao() {
  ip route show default 2>/dev/null
}

# $1: o prazo (formato do systemd, ex.: "5min", "12h"); sem ele, os 5 min de sempre.
rearmar_homem_morto() {
  local prazo="${1:-${HOMEM_MORTO_MINUTOS}min}"
  # Substitui a unidade anterior a cada uso — sem isto, `subir` chamado duas
  # vezes deixaria o primeiro temporizador ainda de pé, encurtando a janela
  # sem ninguém perceber. `pkill -f snx-rs` é o mesmo padrão que o
  # homem-morto já usava na VPS antes desta reescrita.
  #
  # `--collect` (achado ao vivo, Fase 4): sem ele, uma unidade que já rodou e
  # falhou uma vez (`pkill` sem processo para matar sai com código != 0)
  # fica presa em "failed" e `systemd-run --unit=<mesmo nome>` da vez
  # seguinte recusa com "already loaded or has a fragment file" — o
  # `systemctl stop` sozinho NÃO limpa esse estado. `--collect` descarrega a
  # unidade assim que ela termina, com ou sem sucesso.
  #
  # `--on-active` cria DUAS unidades transientes, o `.service` (o `pkill`) e
  # o `.timer` que o dispara (também achado ao vivo, Fase 4): mexer só no
  # `.service` deixa o `.timer` contando sozinho, e o homem-morto nunca é
  # de fato desarmado. As duas precisam ser paradas/resetadas juntas.
  systemctl stop "${UNIDADE_HOMEM_MORTO}.timer" "${UNIDADE_HOMEM_MORTO}.service" >/dev/null 2>&1 || true
  systemctl reset-failed "${UNIDADE_HOMEM_MORTO}.timer" "${UNIDADE_HOMEM_MORTO}.service" >/dev/null 2>&1 || true
  systemd-run --collect --unit="${UNIDADE_HOMEM_MORTO}" \
    --on-active="${prazo}" \
    --description="Derruba a VPN do DKT se ninguem rearmar (homem-morto)" \
    pkill -f snx-rs >/dev/null 2>&1
}

desarmar_homem_morto() {
  systemctl stop "${UNIDADE_HOMEM_MORTO}.timer" "${UNIDADE_HOMEM_MORTO}.service" >/dev/null 2>&1 || true
  systemctl reset-failed "${UNIDADE_HOMEM_MORTO}.timer" "${UNIDADE_HOMEM_MORTO}.service" >/dev/null 2>&1 || true
}

cmd_estado() {
  if interface_de_pe; then
    echo "conectada"
  else
    echo "desconectada"
  fi
}

# A VPN passa a ser a de uma atividade: a marca, e o homem-morto longo no
# lugar do de 5 min. Marca que não grava não segura a subida: a VPN já está
# de pé e a operação segue; só se perde a proteção contra o `subir` comum.
marcar_atividade() {
  : >"${MARCA_ATIVIDADE}" 2>/dev/null || log "não consegui gravar a marca da atividade em ${MARCA_ATIVIDADE}"
  rearmar_homem_morto "${HOMEM_MORTO_ATIVIDADE}"
}

# $1: "atividade" quando quem pede é uma atividade viva (`subir-atividade`).
cmd_subir() {
  local modo="${1:-}"
  if interface_de_pe; then
    if [ "${modo}" = "atividade" ]; then
      # Também vale para a VPN que o botão subiu com 5 min: vira a da atividade, para não cair no meio dela.
      marcar_atividade
      echo "já conectada"
      return 0
    fi
    if [ -e "${MARCA_ATIVIDADE}" ]; then
      # Rearmar aqui trocaria as 12 h por 5 min e derrubaria a VPN no meio da atividade.
      log "é a VPN de uma atividade — o homem-morto de ${HOMEM_MORTO_MINUTOS} min não é rearmado"
      echo "já conectada"
      return 0
    fi
    log "já estava conectada — só rearmando o homem-morto"
    rearmar_homem_morto
    echo "já conectada"
    return 0
  fi

  # Interface fora com a marca presente: sobrou de uma VPN que caiu sozinha
  # (o homem-morto de 12 h, o gateway). Não vale para a subida de agora.
  rm -f "${MARCA_ATIVIDADE}" 2>/dev/null || true

  if [ ! -x "${SNX_RS}" ]; then
    echo "cliente snx-rs não encontrado em ${SNX_RS}"
    return 1
  fi
  if [ ! -r "${SNX_CONF}" ]; then
    echo "config ${SNX_CONF} não encontrada ou ilegível"
    return 1
  fi

  local rota_antes
  rota_antes="$(rota_padrao)"

  # Roda em segundo plano — `snx-rs -m standalone` fica em primeiro plano
  # até ser morto, então sem isso este script nunca voltaria. Já rodando
  # como root (ver nota no topo do arquivo), sem `sudo` aqui dentro.
  "${SNX_RS}" -c "${SNX_CONF}" -m standalone -l info \
    >"${SNX_LOG}" 2>&1 &
  disown

  local tentativas=$(( TIMEOUT_SUBIDA_SEGUNDOS * 2 ))
  local subiu=""
  for _ in $(seq 1 "${tentativas}"); do
    if interface_de_pe; then
      subiu=1
      break
    fi
    sleep 0.5
  done

  if [ -z "${subiu}" ]; then
    echo "a interface ${INTERFACE_VPN} não apareceu em ${TIMEOUT_SUBIDA_SEGUNDOS}s — não confio nisso"
    pkill -f snx-rs >/dev/null 2>&1
    return 1
  fi

  # A checagem que existe por causa do raio de dano (G8.8-AMBIENTE-DKT.md):
  # uma VPN que troca a ROTA PADRÃO da VPS derruba o próprio SSH que a
  # Mikoshi usa para chegar aqui. Prevenção, não sintoma: se a rota mudou,
  # derrubamos ANTES de qualquer sessão notar a rede quebrada. A config já
  # tem `default-route=false`, então isto não deveria disparar nunca — mas
  # é a única coisa que protege a máquina se o gateway um dia vier
  # configurado diferente.
  local rota_depois
  rota_depois="$(rota_padrao)"
  if [ "${rota_antes}" != "${rota_depois}" ]; then
    log "a rota padrão mudou (antes: ${rota_antes} | depois: ${rota_depois}) — derrubando por segurança"
    pkill -f snx-rs >/dev/null 2>&1
    echo "a VPN mudou a rota padrão da máquina — derrubada por segurança, não subiu"
    return 1
  fi

  if [ "${modo}" = "atividade" ]; then
    marcar_atividade
  else
    rearmar_homem_morto
  fi
  echo "conectada"
  return 0
}

cmd_descer() {
  desarmar_homem_morto
  rm -f "${MARCA_ATIVIDADE}" 2>/dev/null || true
  if ! interface_de_pe; then
    echo "desconectada"
    return 0
  fi

  pkill -f snx-rs >/dev/null 2>&1

  local tentativas=$(( TIMEOUT_DESCIDA_SEGUNDOS * 2 ))
  for _ in $(seq 1 "${tentativas}"); do
    if ! interface_de_pe; then
      echo "desconectada"
      return 0
    fi
    sleep 0.5
  done

  echo "pedi para derrubar, mas ${INTERFACE_VPN} ainda aparece de pé depois de ${TIMEOUT_DESCIDA_SEGUNDOS}s"
  return 1
}

case "${acao}" in
  estado) cmd_estado ;;
  subir) cmd_subir ;;
  subir-atividade) cmd_subir atividade ;;
  descer) cmd_descer ;;
  *)
    echo "uso: vpn.sh estado|subir|subir-atividade|descer" >&2
    exit 2
    ;;
esac
