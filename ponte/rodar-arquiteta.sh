#!/bin/sh
# O que o tmux executa para a ARQUITETA na VPS (etapa 8.4b,
# docs/G8-MIKOSHI-SERVIDOR.md §0.6.3). Irmão do rodar-sessao.sh, e igual a ele
# nas duas responsabilidades que importam:
#
#  1. redirecionar o JSONL para ~/mikoshi-ponte/sessoes/<chave>.jsonl — o fluxo
#     de eventos vira arquivo, e é ele que a Mikoshi segue por `tail -F`;
#  2. SEMPRE fechar o arquivo com um `processo-fim`. Sem isso, uma ponte que
#     morre antes do `turno-fim` deixa o `tail` seguindo um arquivo que nunca
#     mais cresce, e a Mikoshi espera para sempre.
#
# Argumentos posicionais, zero citação em camada — a lição do §6.2, pela
# terceira vez no mesmo dia: comando inline atravessando aspas do Windows para
# o shell do ssh para o shell do tmux chega mutilado.
#
# `cd "$HOME"`: a arquiteta não trabalha numa árvore de código. Ela conduz o
# ciclo por ferramenta, e quem entra na pasta do projeto é o executor
# (ponte-trabalho.mjs, spawnado por ela com o `cwd` certo).
set -u

chave="$1"
modelo="$2"
sessao="$3"

base="$HOME/mikoshi-ponte"
saida="$base/sessoes/$chave.jsonl"

cd "$HOME" || exit 1

node "$base/ponte-arquiteta.mjs" "$modelo" "$sessao" "$chave" \
  <"$base/sessoes/$chave.pedido.json" \
  >>"$saida" \
  2>>"$base/sessoes/$chave.err"
codigo=$?

printf '{"event":"processo-fim","code":%s}\n' "$codigo" >>"$saida"
