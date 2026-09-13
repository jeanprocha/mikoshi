#!/usr/bin/env bash
# Wrapper do Railway MCP oficial (G.22 §2.5 item 4, docs/G22-INTEGRACOES-E-ACESSOS.md): le o token da CONTA e roda `railway mcp local` — nenhum token passa pelo `mcpServers` do SDK.

conta="$1"
if [[ ! "$conta" =~ ^[a-z0-9-]+$ ]]; then
  echo "mcp-railway.sh: conta invalida: \"$conta\"" >&2
  exit 1
fi

set -a
. "$HOME/acessos/_contas/$conta.env"
set +a

# `railway mcp local` aceita RAILWAY_API_TOKEN direto na env (confirmado na
# Fase 3, docs/G22... §7) — nenhum argumento extra e nenhuma sessao de login.
# So o token da Railway precisa estar visivel para este processo.
unset GITHUB_PAT VERCEL_TOKEN

exec railway mcp local
