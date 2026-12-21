#!/usr/bin/env bash
# A receita LOCAL de implantação da ponte (docs/CONVERSA-NA-WEB.md §7, E3): do clone deste repositório na VPS
# (`~/projetos/mikoshi`) para a ponte viva (`~/mikoshi-ponte`). É o que a Conversa do projeto `mikoshi` roda — sempre com o ok do
# Jean no cartão — e o que o PC rodava à mão por scp até 30/10 (scratchpad `implantar-g29*.sh`).
#
#   bash scripts/implantar-ponte.sh conferir     # só compara: o que difere entre o clone (bundles recém-gerados) e a ponte viva
#   bash scripts/implantar-ponte.sh implantar    # backup do que muda, troca, node --check, import real (com restauração se falhar), md5, COMMIT
#
# O que vai: os bundles gerados aqui (`build:ponte:*` do package.json, por `npx esbuild`), os `ponte/*.mjs` e `ponte/*.sh` soltos,
# `ponte/metodologia.md` (a SEMENTE — e o VIVO `/home/jean/metodologia.md`, que é o que a Arquiteta lê: lição do g29ae, 30/10),
# `docs/PADRAO-IA.md` (→ `PADRAO-IA.md`, lido pela passada de documentação), `ponte/mudancas-da-plataforma.md`, `ponte/chat-ferramentas.md` (o que o chat tem para trabalhar; o prompt dele aponta para lá),
# `scripts/medir-atividade.mjs` e `docs/referencias/*` (→ `referencias/`). O que NUNCA vai:
# `LEIA-ME-MESA.md` e `persona.md` (vivos da VPS que não se tocam sem ok).
#
# No fim (e nos dois atalhos que saem antes) AVISA quais chats de projeto (`mikoshi-conversa@*`) rodam código anterior ao da ponte:
# em 21/11 os quatro rodavam desde 15/11 sem duas correções já implantadas, porque Node não recarrega módulo e este script não
# reinicia serviço. Só avisa; reiniciar é com o ok do Jean e o chat parado (`scripts/chats-com-codigo-antigo.mjs`).
set -euo pipefail
cd "$(dirname "$0")/.."
PONTE="${MIKOSHI_PONTE:-$HOME/mikoshi-ponte}"
VIVO="${MIKOSHI_METODOLOGIA_VIVA:-$HOME/metodologia.md}"
ACAO="${1:-conferir}"
TAG="$(date +%Y-%m-%d-%H%M)"
COMMIT="$(git rev-parse --short HEAD)"

if [ "$ACAO" != "conferir" ] && [ "$ACAO" != "implantar" ]; then
  echo "uso: $0 conferir|implantar" >&2
  exit 2
fi
if [ ! -d "$PONTE" ]; then
  echo "a ponte viva não existe em $PONTE" >&2
  exit 1
fi

echo "== bundles (esbuild, pelos scripts build:ponte:* do package.json)"
node -e '
const p = require("./package.json").scripts
for (const [k, v] of Object.entries(p)) if (k.startsWith("build:ponte:")) console.log(v.replace(/^esbuild /, ""))
' | while read -r args; do
  # shellcheck disable=SC2086
  npx esbuild $args >/dev/null 2>&1 || { echo "esbuild falhou: $args" >&2; exit 1; }
done

# PORTÃO (15/11, avaliação de 14/11, foco 6.1): antes de copiar QUALQUER coisa para a ponte viva (inclusive o COMMIT do atalho "nada
# difere"), o fluxo inteiro roda na simulação — pedido, SPEC, plano, dev, QA, review, fechamento — com os bundles recém-gerados acima.
# Desde 08/11 mais de 25 commits foram implantados sem um ensaio do fluxo; se a simulação falha, a ponte viva não muda. Só o implantar
# a roda (o conferir não escreve nada). MIKOSHI_SEM_SIMULACAO=1 é a saída consciente de quem sabe por que ela não pode rodar aqui.
if [ "$ACAO" = "implantar" ]; then
  if [ "${MIKOSHI_SEM_SIMULACAO:-}" = "1" ]; then
    echo "!! simulação PULADA por MIKOSHI_SEM_SIMULACAO=1" >&2
  else
    echo "== simulação do fluxo inteiro (portão: nada vai para a ponte se ela falhar)"
    MIKOSHI_BUNDLES_PRONTOS=1 node scripts/testar-simulacao.mjs || { echo "!! a simulação falhou: NADA foi copiado para a ponte viva" >&2; exit 1; }
  fi
fi

# O leitor de PDF da prova de tela (`ponte/arquivo-baixado.mjs`) é o poppler, do SISTEMA: o implantador não instala pacote. Sem ele a QA
# baixa a DANFE e não a lê (o passo diz o que falta). Aviso nos dois modos, nunca falha: instalar é com o ok do Jean.
command -v pdftotext >/dev/null 2>&1 && command -v pdftoppm >/dev/null 2>&1 \
  || echo "!! aviso: esta máquina não tem o poppler-utils (pdftotext, pdftoppm): a prova de tela baixa o PDF mas não lê — sudo apt-get install -y poppler-utils" >&2

# Aviso, nunca falha: o `|| true` e o próprio script (sai sempre 0) garantem que ele não derruba a implantação.
avisar_chats_atrasados() {
  node scripts/chats-com-codigo-antigo.mjs "$PONTE" || true
}

md5de() { tr -d '\r' < "$1" | md5sum | cut -c1-32; }

# origem relativa ao repositório → destino relativo à ponte
# `ponte/*.mjs` já inclui os bundles. A PERSONA (conversa.mjs, conversa.bundle.mjs, conversa.sh, mesa.bundle.mjs) tem instalador
# próprio (`conversa.sh instalar`) e um serviço de pé: não vai por esta receita.
LISTA=()
for f in ponte/*.mjs ponte/*.sh ponte/metodologia.md ponte/mudancas-da-plataforma.md ponte/chat-ferramentas.md; do
  [ -f "$f" ] || continue
  case "$(basename "$f")" in LEIA-ME-MESA.md|persona.md|conversa.mjs|conversa.bundle.mjs|conversa.sh|mesa.bundle.mjs) continue ;; esac
  LISTA+=("$f:$(basename "$f")")
done
# 21/12: a passada de documentação entrega este texto inteiro como system prompt do escritor e do conferente, lendo-o ao lado do módulo.
[ -f docs/PADRAO-IA.md ] && LISTA+=("docs/PADRAO-IA.md:PADRAO-IA.md")
[ -f scripts/medir-atividade.mjs ] && LISTA+=("scripts/medir-atividade.mjs:medir-atividade.mjs")
[ -f scripts/teste-regua.mjs ] && LISTA+=("scripts/teste-regua.mjs:teste-regua.mjs")
# 02/11: as referências são pastas (docs/referencias/<ref>/pedido.md, gabarito*.json, inicio.json) — o laço antigo só via
# arquivo solto, e as pastas iam à mão.
for f in docs/referencias/* docs/referencias/*/*; do
  [ -f "$f" ] && LISTA+=("$f:referencias/${f#docs/referencias/}")
done

MUDAM=()
for par in "${LISTA[@]}"; do
  src="${par%%:*}"; dst="${par#*:}"
  if [ ! -f "$PONTE/$dst" ] || [ "$(md5de "$src")" != "$(md5de "$PONTE/$dst")" ]; then
    MUDAM+=("$par")
    printf '  %-9s %s\n' "$([ -f "$PONTE/$dst" ] && echo difere || echo novo)" "$dst"
  fi
done
VIVO_DIFERE=0
if [ -f "$VIVO" ] && [ "$(md5de ponte/metodologia.md)" != "$(md5de "$VIVO")" ]; then VIVO_DIFERE=1; echo "  difere    $VIVO (o vivo da metodologia)"; fi
if [ ${#MUDAM[@]} -eq 0 ] && [ $VIVO_DIFERE -eq 0 ]; then
  echo "== nada difere: a ponte viva já é o commit $COMMIT (${#LISTA[@]} arquivos conferidos)"
  [ "$ACAO" = "implantar" ] && echo "$COMMIT" > "$PONTE/COMMIT"
  avisar_chats_atrasados
  exit 0
fi
echo "== ${#MUDAM[@]} arquivo(s) diferem do vivo (commit do clone: $COMMIT)"
if [ "$ACAO" = "conferir" ]; then
  avisar_chats_atrasados
  exit 0
fi

echo "== sessões de pé?"
tmux ls 2>/dev/null || echo "(nenhuma sessão tmux)"
systemctl --user list-units --type=service --state=running --no-legend 2>/dev/null | awk '{print $1}' | grep -E '^mikoshi-' || true

BACKUP="$PONTE/backup-$TAG-local"
echo "== backup do que muda em $BACKUP"
mkdir -p "$BACKUP/referencias"
for par in "${MUDAM[@]}"; do
  dst="${par#*:}"
  mkdir -p "$(dirname "$BACKUP/$dst")"
  [ -f "$PONTE/$dst" ] && cp "$PONTE/$dst" "$BACKUP/$dst"
done
[ -f "$PONTE/COMMIT" ] && cp "$PONTE/COMMIT" "$BACKUP/COMMIT"
[ -f "$VIVO" ] && cp "$VIVO" "$BACKUP/metodologia.vivo.md"

echo "== node --check nos .mjs que mudam"
for par in "${MUDAM[@]}"; do
  src="${par%%:*}"
  case "$src" in *.mjs) node --check "$src" ;; *.sh) sh -n "$src" ;; esac
done

echo "== troca"
mkdir -p "$PONTE/referencias"
for par in "${MUDAM[@]}"; do
  src="${par%%:*}"; dst="${par#*:}"
  mkdir -p "$(dirname "$PONTE/$dst")"
  cp "$src" "$PONTE/$dst"
  case "$dst" in *.sh) chmod +x "$PONTE/$dst" ;; esac
done
if [ $VIVO_DIFERE -eq 1 ] || printf '%s\n' "${MUDAM[@]}" | grep -q ':metodologia.md$'; then
  cp ponte/metodologia.md "$VIVO"
  echo "   metodologia: semente e vivo atualizados"
fi

echo "== import real dos bundles e dos .mjs que mudaram (restaura o backup se falhar)"
IMPORTS=""
for par in "${MUDAM[@]}"; do
  dst="${par#*:}"
  case "$dst" in
    vigia.mjs|rodar-*|*.sh|medir-atividade.mjs|teste-regua.mjs|referencias/*) ;;
    *.mjs) IMPORTS="$IMPORTS await import('./$dst');" ;;
  esac
done
if [ -n "$IMPORTS" ] && ! (cd "$PONTE" && MIKOSHI_CONVERSA_SEM_MAIN=1 MIKOSHI_VIGIA_SEM_MAIN=1 MIKOSHI_REDATOR_SEM_MAIN=1 node --input-type=module -e "$IMPORTS console.log('imports ok')" < /dev/null 2>&1 | grep -v Warning); then
  echo "!! import falhou: restaurando o backup" >&2
  cp -r "$BACKUP"/. "$PONTE"/
  [ -f "$BACKUP/metodologia.vivo.md" ] && cp "$BACKUP/metodologia.vivo.md" "$VIVO"
  exit 1
fi

echo "== md5 clone x vivo"
for par in "${MUDAM[@]}"; do
  src="${par%%:*}"; dst="${par#*:}"
  a="$(md5de "$src")"; b="$(md5de "$PONTE/$dst")"
  printf '  %s %s %s\n' "$([ "$a" = "$b" ] && echo igual || echo DIFERE)" "${a:0:12}" "$dst"
done
echo "$COMMIT" > "$PONTE/COMMIT"
echo "== pronto: COMMIT=$COMMIT · backup em $BACKUP"
# Depois da troca: compara os chats com o arquivo recém-copiado.
avisar_chats_atrasados
