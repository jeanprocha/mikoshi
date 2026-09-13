#!/usr/bin/env bash
# Wrapper do GitHub MCP oficial (G.22 §2.5 item 4, docs/G22-INTEGRACOES-E-ACESSOS.md): le o token da CONTA e roda o servidor em Docker — nenhum token passa pelo `mcpServers` do SDK (argv do processo da ponte, legivel por `ps`).

conta="$1"
if [[ ! "$conta" =~ ^[a-z0-9-]+$ ]]; then
  echo "mcp-github.sh: conta invalida: \"$conta\"" >&2
  exit 1
fi

set -a
. "$HOME/acessos/_contas/$conta.env"
set +a

# O arquivo da conta guarda o token como GITHUB_PAT (docs/G22... Fase 1); o
# servidor oficial espera GITHUB_PERSONAL_ACCESS_TOKEN — so o nome muda, o
# valor nunca aparece em log nenhum daqui.
export GITHUB_PERSONAL_ACCESS_TOKEN="${GITHUB_PAT:-}"

# So as duas variaveis do GitHub vao para o container — o resto da conta
# (Vercel, Railway) nao tem porque estar visivel para este processo.
unset GITHUB_PAT VERCEL_TOKEN RAILWAY_API_TOKEN

exec docker run -i --rm \
  -e GITHUB_PERSONAL_ACCESS_TOKEN \
  -e GITHUB_TOOLSETS=context,repos,issues,pull_requests,actions \
  ${2:+-e GITHUB_READ_ONLY=1} \
  ghcr.io/github/github-mcp-server:v1.12.1
