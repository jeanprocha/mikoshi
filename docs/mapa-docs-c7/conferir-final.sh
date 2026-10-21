#!/bin/sh
# Conferência final (só leitura) da branch docs/migracao-final nos três repositórios.
R=~/projetos/rein
cd $R/Ctrle7Api
echo "== Api: documentos da base da verdade sem 1 Status"
for f in $(ls docs/produto/*.md docs/integracoes/*.md docs/arquitetura/*.md docs/infra/*.md docs/glossario.md docs/decisoes/20*.md); do
  s=$(grep -c '^Status:' "$f"); [ "$s" -ne 1 ] && echo "  $f status=$s"
done
echo "== Api: proibidos na base da verdade (fora de ADR)"
grep -n -i -E 'jean|jennifer|jeni\b|rog[eé]rio|teste0[0-9]|padraocore|192\.168|não implementad|última revisão|contra o commit' docs/produto/*.md docs/integracoes/*.md docs/arquitetura/*.md docs/infra/*.md docs/glossario.md docs/README.md | cut -c1-150
echo "== Api: endereço do cdn fora de ambientes.md"
grep -n 'cdn\.rein' docs/produto/*.md docs/integracoes/*.md docs/arquitetura/*.md docs/infra/*.md docs/README.md | grep -v 'infra/ambientes.md' | cut -c1-150
echo "== links relativos quebrados (docs do Api e .IA/README dos três)"
for f in docs/README.md docs/glossario.md docs/produto/*.md docs/integracoes/*.md docs/arquitetura/*.md docs/infra/*.md docs/.IA/README.md; do
  d=$(dirname "$f"); grep -o -E '\]\([^)#]+' "$f" | sed 's/](//' | grep -v -E '^(http|mailto)' | while read l; do test -e "$d/$l" || echo "  Api $f -> $l"; done
done
for r in Ctrle7Web Ctrle7Mobile; do
  cd $R/$r; f=docs/.IA/README.md; grep -o -E '\]\([^)#]+' "$f" | sed 's/](//' | grep -v -E '^(http|mailto)' | while read l; do test -e "docs/.IA/$l" || echo "  $r $f -> $l"; done
done
echo "== corpos de ADR alterados (fora Status/Última revisão/linhas > de preâmbulo)"
for r in Ctrle7Api Ctrle7Web Ctrle7Mobile; do
  cd $R/$r
  for f in $(git diff --name-only --diff-filter=M origin/homolog -- docs/decisoes docs/.IA/decisoes); do
    o=$(git diff origin/homolog -- "$f" | grep -E '^[-+][^-+]' | grep -v -E '^[-+]\s*(Status:|>|$)' | head -1)
    [ -n "$o" ] && echo "  $r $f: $o"
  done
done
echo "== citações a documentos que saíram (fora de ADR e hooks)"
for r in Ctrle7Api Ctrle7Web Ctrle7Mobile; do
  cd $R/$r
  git grep -n -E 'REGRAS-NEGOCIO|integracoes/api-legado|integracoes/vinculo-ctrle|docs/infra/README\.md|docs/infra/instalacao\.md|decisoes/(produto|integracao|autenticacao-e-autorizacao|situacoes-balcao)\.md' -- . ':!docs/decisoes/20*' ':!docs/.IA/decisoes' ':!.claude/hooks' | sed "s#^#  $r #" | cut -c1-160
done
echo "== limites de linha (.IA/README + CLAUDE.md)"
for r in Ctrle7Api Ctrle7Web Ctrle7Mobile; do
  cd $R/$r; a=$(wc -l < docs/.IA/README.md); b=$(wc -l < CLAUDE.md); echo "  $r README=$a CLAUDE=$b soma=$((a+b))"
done
echo "== CRLF"
for r in Ctrle7Api Ctrle7Web Ctrle7Mobile; do cd $R/$r; echo "  $r $(git diff --name-only | xargs grep -l "$(printf '\r')" 2>/dev/null | wc -l) + novos $(git ls-files --others --exclude-standard | xargs grep -l "$(printf '\r')" 2>/dev/null | wc -l)"; done
echo "== mudanças por repositório"
for r in Ctrle7Api Ctrle7Web Ctrle7Mobile; do cd $R/$r; echo "  $r $(git status --short | wc -l) arquivos"; done
