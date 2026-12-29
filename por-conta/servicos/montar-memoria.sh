#!/bin/bash
# Monta no notebook a pasta de memória que as sessões da VPS usam, para que uma sessão aberta aqui leia e grave
# AS MESMAS notas (uma memória só, a da VPS). Cópia de ida e volta não serve: o índice MEMORY.md é regravado
# inteiro por quem anota, e duas cópias acabam com uma apagando as linhas da outra.
# Roda como serviço de usuário (`por-conta-memoria@<nome>.service`), nunca de dentro de uma sessão.
set -u
nome="${1:?uso: montar-memoria.sh <geral|apelido do projeto>}"
case "$nome" in
  geral) pasta="-home-jean-projetos" ;;
  *[!a-z0-9-]* | -*) echo "nome inválido: $nome" >&2; exit 2 ;;
  *) pasta="-home-jean-projetos-$nome" ;;
esac
VPS="${POR_CONTA_VPS:-mikoshi}"
aqui="$HOME/.claude/projects/$pasta/memory"
la=".claude/projects/$pasta/memory"

# Resto de uma montagem que caiu ("Transport endpoint is not connected") impede a nova: solta antes.
fusermount3 -uz "$aqui" 2>/dev/null || true
# Daqui para baixo tudo mexe na pasta LOCAL de baixo. Se ainda houver montagem, parar: um chmod ou um mv
# atravessaria o sshfs e cairia na memória de verdade, na VPS.
if mountpoint -q "$aqui"; then echo "ainda há montagem em $aqui; não mexo" >&2; exit 1; fi
mkdir -p "$aqui"
# O fusermount3 só monta em pasta em que o usuário pode escrever (por isso não dá para deixá-la sem escrita
# enquanto a VPS está fora).
chmod 755 "$aqui"
# Nota gravada aqui com a montagem caída ficaria escondida debaixo dela, e ninguém saberia. Vai para o lado,
# com aviso no diário do serviço, para alguém levar à VPS.
if [ -n "$(ls -A "$aqui")" ]; then
  orfa="$HOME/.local/share/por-conta/memoria-orfa/$pasta/$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$orfa" && mv "$aqui"/* "$aqui"/.[!.]* "$orfa"/ 2>/dev/null
  echo "notas gravadas sem a montagem foram guardadas em $orfa; leve-as para a VPS" >&2
fi

# Projeto que ainda não tem memória na VPS: a pasta nasce vazia lá (é o que a primeira sessão da VPS faria).
ssh -o BatchMode=yes -o ConnectTimeout=15 "$VPS" "mkdir -p '$la'" || exit 1

# -f: em primeiro plano, para o systemd ver quando cai e religar. reconnect + ServerAlive: conexão ssh parada
# morre calada em minutos nesta rede; com isso o sshfs percebe em ~45 s e reconecta sozinho.
exec sshfs -f "$VPS:$la" "$aqui" \
  -o reconnect,ServerAliveInterval=15,ServerAliveCountMax=3,ConnectTimeout=15,BatchMode=yes,idmap=user
