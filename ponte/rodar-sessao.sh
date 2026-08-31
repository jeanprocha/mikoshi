#!/bin/sh
# O que o tmux executa na VPS (docs/G8-MIKOSHI-SERVIDOR.md §6, etapa 8.4).
#
# Por que um ARQUIVO e não um comando inline no `tmux new-session`: o comando
# inline atravessaria três camadas de aspas (argv do Windows -> shell do ssh ->
# shell do tmux) carregando `$?`, `printf` e aspas duplas. Foi assim que a 8.2
# nasceu com uma pasta `~` literal (§4.2, bug 1) — citação em camada é onde
# este projeto erra. Aqui o tmux só passa cinco argumentos posicionais.
#
# Duas responsabilidades:
#  1. redirecionar o JSONL da ponte para ~/mikoshi-ponte/sessoes/<apelido>.jsonl
#     — o fluxo de eventos vira arquivo, e é ele que a Mikoshi segue por
#     `tail -F`. A ponte continua escrevendo em stdout, sem saber de arquivo:
#     um caminho de código só, igual ao do projeto local;
#  2. SEMPRE fechar o arquivo com um `processo-fim`. Sem isso, uma ponte que
#     morre antes do `turno-fim` deixa o `tail` seguindo um arquivo que nunca
#     mais cresce, e a Mikoshi espera para sempre.
set -u

apelido="$1"
pasta="$2"
modelo="$3"
sessao="$4"
raiz="$5"

base="$HOME/mikoshi-ponte"
saida="$base/sessoes/$apelido.jsonl"

cd "$pasta" || {
  printf '{"event":"erro","mensagem":"nao consegui entrar em %s"}\n' "$pasta" >>"$saida"
  printf '{"event":"processo-fim","code":1}\n' >>"$saida"
  exit 1
}

node "$base/ponte-trabalho.mjs" "$modelo" "$sessao" "$raiz" "$base/sessoes/$apelido.interromper" \
  <"$base/sessoes/$apelido.pedido.json" \
  >>"$saida" \
  2>>"$base/sessoes/$apelido.err"
codigo=$?

printf '{"event":"processo-fim","code":%s}\n' "$codigo" >>"$saida"
