#!/bin/sh
# O que a unidade `mikoshi-conversa@<apelido>` executa na VPS (docs/CONVERSA-NA-WEB.md §3). Irmão do rodar-arquiteta.sh:
#  1. redireciona o JSONL de eventos para ~/mikoshi-ponte/sessoes/cp-<apelido>.jsonl — é o que a aba Conversa segue;
#  2. SEMPRE fecha o arquivo com um `processo-fim` (sem isso a web espera um arquivo que nunca mais cresce);
#  3. ROTACIONA o jsonl acima de 20 MB antes de subir (vai para ~/mikoshi-ponte/conversas/<apelido>/historico/), porque a
#     conversa é uma só por dias e a web lê o arquivo inteiro.
set -u

apelido="$1"
base="$HOME/mikoshi-ponte"
chave="cp-$apelido"
saida="$base/sessoes/$chave.jsonl"
historico="$base/conversas/$apelido/historico"

mkdir -p "$base/sessoes" "$historico"

if [ -f "$saida" ]; then
  tamanho=$(wc -c <"$saida" | tr -d ' ')
  if [ "$tamanho" -gt 20971520 ]; then
    mv "$saida" "$historico/$(date +%Y%m%d-%H%M%S).jsonl"
  fi
fi

cd "$HOME" || exit 1

node "$base/conversa-projeto.mjs" "$apelido" \
  >>"$saida" \
  2>>"$base/sessoes/$chave.err"
codigo=$?

printf '{"event":"processo-fim","code":%s}\n' "$codigo" >>"$saida"
exit "$codigo"
