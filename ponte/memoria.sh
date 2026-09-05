#!/bin/bash
# A MEMÓRIA DO MODO TRABALHO (docs/G8-MIKOSHI-SERVIDOR.md §6.15).
#
# O buraco que ele fecha está no item 1 de docs/PONTOS-FRACOS-ARQUITETA.md: o
# método inteiro se apoia em *"a pasta da atividade é a sua memória"* (contrato,
# item 0), e essa memória mora num disco só. Verificado na VPS: `crontab -l`
# tinha UMA linha (o vigia), `~/atividades/.git` e `~/backlog/.git` não
# existiam, e os 808 KB de `backlog/` — toda a história de todas as atividades
# já feitas — não tinham cópia em lugar nenhum. O `metodologia.md` vivo (32 KB),
# que é a fonte da verdade do processo e é editado direto aqui sem passar por
# deploy, era editado SEM HISTÓRICO: uma edição ruim não tinha desfazer.
#
# ## Por que git, se git não é ferramenta de backup
#
# Não é: git não tem encriptação nem dedup nativos, e a literatura de backup
# (restic, borg) existe por isso. Só que aqui há DOIS problemas distintos
# escondidos num item só:
#
#  1. **histórico de edição do contrato** — versionar texto, ver o que mudou,
#     voltar atrás. É exatamente o que o git faz melhor que qualquer backup;
#  2. **sobreviver à perda do disco** — que nenhum versionador local resolve, e
#     que aqui é resolvido pelo `enviar` (a perna offsite do 3-2-1-1-0).
#
# Para 808 KB de texto nosso, dedup é irrelevante e encriptação em repouso é
# uma decisão do remoto, não da ferramenta. Git resolve o (1) de graça e serve
# de transporte para o (2).
#
# ## Bare repo + work-tree, e NUNCA `git add -A`
#
# O repositório é bare em `~/.memoria.git` com work-tree `$HOME` (o padrão dos
# dotfiles). Um `.git` dentro de `~/` seria pisado por qualquer ferramenta que
# ache que a home é um repositório — inclusive as sessões da própria arquiteta.
#
# E o `salvar` adiciona QUATRO CAMINHOS EXPLÍCITOS, nunca `-A`. Esse é o ponto
# de segurança do desenho, e não é o mesmo que um `.gitignore`: com `-A` +
# gitignore, tudo que a lista de exclusão esquecer entra — `~/.ssh`, o
# `.claude.json` com credenciais, `mikoshi-ponte/node_modules`, os projetos
# clonados. Com uma lista de inclusão, o que não foi nomeado NÃO entra, e um
# arquivo novo aparecendo na home nunca vira um vazamento. Uma lista de
# exclusão erra para o lado do vazamento; uma de inclusão erra para o lado de
# não versionar — que é o erro barato.
#
# ## O `verificar` é parte do backup, não um extra
#
# O "0" do 3-2-1-1-0 (CISA #StopRansomware / NIST SP 800-209) é *zero erros no
# teste de restauração*: backup não testado é estatisticamente não confiável.
# Por isso `verificar` não olha o repositório — ele CLONA, confere que os quatro
# caminhos existem no clone, e compara byte a byte o `metodologia.md` restaurado
# com o vivo. E diz alto quando a perna offsite não existe, em vez de passar em
# silêncio: um backup que só existe no mesmo disco não é backup.
set -u

HOME_DIR="${HOME:-/home/jean}"
REPO="$HOME_DIR/.memoria.git"
ARQ_REMOTO="$HOME_DIR/.memoria-remoto"

# Os quatro caminhos, e só eles. Ver o cabeçalho: lista de inclusão, não de
# exclusão. Mexer aqui é mexer no perímetro do que sai desta máquina.
CAMINHOS=(atividades backlog metodologia.md claude-especialista.md)

g() {
  git --git-dir="$REPO" --work-tree="$HOME_DIR" "$@"
}

# A URL do remoto mora FORA do script, num arquivo que o `scp` da ponte não
# reescreve: onde a história de trabalho do Jean fica hospedada é decisão dele,
# e o script não deve ter opinião nem virar o lugar onde uma URL com token é
# versionada por engano.
remoto_configurado() {
  [ -s "$ARQ_REMOTO" ] || return 1
  url=$(head -n 1 "$ARQ_REMOTO" | tr -d '[:space:]')
  [ -n "$url" ]
}

# Idempotente pelo estado real (o repo existe ou não), como o vigia no cron: o
# script não guarda registro de já ter rodado.
aplicar_remoto() {
  if ! remoto_configurado; then
    # O arquivo é a verdade, inclusive quando some: sem ele, o `origin` velho
    # ficaria apontando para um lugar que o Jean já decidiu não usar, e o
    # `verificar` acusaria "remoto inalcançável" — defeito — no lugar de "não
    # configurado" — decisão pendente. Um estado só, num lugar só (§0.3.2).
    g remote remove origin 2>/dev/null || true
    return 0
  fi
  atual=$(g remote get-url origin 2>/dev/null || true)
  if [ "$atual" != "$url" ]; then
    if [ -n "$atual" ]; then
      g remote set-url origin "$url"
    else
      g remote add origin "$url"
    fi
  fi
}

cmd_init() {
  if [ ! -d "$REPO" ]; then
    git init --bare --initial-branch=main "$REPO" >/dev/null
    echo "criado $REPO"
  fi
  g config user.email 'memoria@mikoshi'
  g config user.name 'memoria'
  # Sem isto, qualquer `git status` neste repo listaria a home inteira. Não é
  # cosmético: é o que impede alguém (ou uma sessão) de olhar a saída e achar
  # que deveria adicionar o resto.
  g config status.showUntrackedFiles no
  aplicar_remoto
  cmd_salvar
}

cmd_salvar() {
  if [ ! -d "$REPO" ]; then
    echo "memória: repositório não existe — rode \`memoria.sh init\`" >&2
    exit 1
  fi
  aplicar_remoto

  for c in "${CAMINHOS[@]}"; do
    # `--ignore-errors` porque um dos quatro pode legitimamente não existir
    # ainda (o `claude-especialista.md` só nasce no primeiro uso). Ausência não
    # é falha; é estado.
    [ -e "$HOME_DIR/$c" ] && g add -A --ignore-errors -- "$c" 2>/dev/null
  done

  # Sem mudança, silêncio absoluto e saída 0: isto roda a cada 15 minutos no
  # cron, e um script que fala quando não há o que dizer treina todo mundo a
  # ignorar a saída dele.
  if g diff --cached --quiet; then
    exit 0
  fi

  mudou=$(g diff --cached --name-only)
  # O resumo é o que aparece no `git log` daqui a seis meses. Contamos
  # ATIVIDADES (a pasta), não arquivos: "43 arquivos" não diz nada, "2
  # atividades" diz o que aconteceu na última meia hora.
  n_ativ=$(printf '%s\n' "$mudou" | sed -n 's#^atividades/\([^/]*\)/.*#\1#p' | sort -u | wc -l)
  n_back=$(printf '%s\n' "$mudou" | sed -n 's#^backlog/\([^/]*\)/.*#\1#p' | sort -u | wc -l)
  partes=()
  [ "$n_ativ" -gt 0 ] && partes+=("$n_ativ atividade(s)")
  [ "$n_back" -gt 0 ] && partes+=("$n_back no backlog")
  printf '%s\n' "$mudou" | grep -qx 'metodologia.md' && partes+=('contrato')
  printf '%s\n' "$mudou" | grep -qx 'claude-especialista.md' && partes+=('especialista')
  [ ${#partes[@]} -eq 0 ] && partes+=('mudanças')
  resumo=$(printf '%s, ' "${partes[@]}"); resumo=${resumo%, }

  carimbo=$(date -u +%Y-%m-%dT%H:%MZ)
  g commit -q -m "memoria $carimbo — $resumo"
  echo "memória: $carimbo — $resumo"
}

cmd_enviar() {
  if [ ! -d "$REPO" ]; then
    echo "memória: repositório não existe — rode \`memoria.sh init\`" >&2
    exit 1
  fi
  # Estado conhecido, não erro: sem remoto tudo funciona menos a perna offsite,
  # e sair != 0 aqui encheria o log do cron de falha para uma decisão que ainda
  # não foi tomada. Quem grita sobre isso é o `verificar`, que é onde a pergunta
  # "meu backup presta?" é feita.
  if ! remoto_configurado; then
    echo "memória: cópia offsite não configurada (crie $ARQ_REMOTO com a URL do repositório remoto)"
    exit 0
  fi
  aplicar_remoto
  g push -q origin main
  echo "memória: enviada para $url"
}

cmd_verificar() {
  falhas=0
  if [ ! -d "$REPO" ]; then
    echo "FALHA: $REPO não existe"
    exit 1
  fi

  tmp=$(mktemp -d)
  # `trap` e não `rm` no fim: se uma conferência falhar no meio, a temporária
  # ainda tem de sumir.
  trap 'rm -rf "$tmp"' EXIT

  if ! git clone -q "$REPO" "$tmp/clone" 2>/dev/null; then
    echo "FALHA: o repositório não clona"
    exit 1
  fi

  for c in "${CAMINHOS[@]}"; do
    if [ -e "$tmp/clone/$c" ]; then
      echo "ok: $c restaurado"
    elif [ ! -e "$HOME_DIR/$c" ]; then
      echo "ok: $c não existe aqui — nada a restaurar"
    elif [ -d "$HOME_DIR/$c" ] && [ -z "$(find "$HOME_DIR/$c" -type f -print -quit)" ]; then
      # Git não versiona pasta vazia, e `~/atividades` fica vazia sempre que
      # nenhuma atividade está em curso — que é o estado normal entre trabalhos.
      # Cobrar a pasta aqui faria o teste de restauração reprovar por um fato
      # verdadeiro sobre o mundo, e um teste que grita sem motivo é um teste que
      # ninguém lê.
      echo "ok: $c está vazia aqui — nada a restaurar"
    else
      echo "FALHA: $c tem conteúdo aqui e não existe no clone"
      falhas=$((falhas + 1))
    fi
  done

  # A conferência que importa: não basta o arquivo existir no clone, ele tem de
  # ser o MESMO. `cmp` byte a byte, não `diff` — o contrato é lido por máquina.
  if [ -f "$HOME_DIR/metodologia.md" ]; then
    if cmp -s "$HOME_DIR/metodologia.md" "$tmp/clone/metodologia.md"; then
      echo "ok: metodologia.md restaurado é idêntico ao vivo"
    else
      echo "FALHA: metodologia.md restaurado difere do vivo (há edição não salva ou o repo está atrás)"
      falhas=$((falhas + 1))
    fi
  fi

  n=$(g rev-list --count HEAD 2>/dev/null || echo 0)
  # `tail -1` e não `--reverse -1`: o `-1` do git corta ANTES do `--reverse`, e
  # a linha que sairia seria a mais nova disfarçada de mais antiga.
  primeiro=$(g log --format='%ad %s' --date=iso 2>/dev/null | tail -1)
  echo "histórico: $n commit(s); o mais antigo: $primeiro"

  if remoto_configurado; then
    echo "offsite: origin = $url"
    if g ls-remote --exit-code origin >/dev/null 2>&1; then
      atrasados=$(g rev-list --count origin/main..main 2>/dev/null || echo '?')
      echo "offsite: remoto alcançável; $atrasados commit(s) ainda não enviados"
    else
      echo "FALHA: remoto configurado mas inalcançável"
      falhas=$((falhas + 1))
    fi
  else
    # Não é FALHA porque não é defeito — é decisão pendente do Jean. Mas é dito
    # em voz alta, porque o 3-2-1-1-0 sem o "1 offsite" não é o 3-2-1-1-0.
    echo "ATENÇÃO: a cópia offsite NÃO existe. Tudo que este repositório guarda mora no mesmo disco que ele protege."
    echo "         Para ligar: crie um repositório privado e ponha a URL em $ARQ_REMOTO."
  fi

  [ "$falhas" -eq 0 ] || echo "$falhas conferência(s) falharam"
  exit "$falhas"
}

case "${1:-}" in
  init) cmd_init ;;
  salvar) cmd_salvar ;;
  enviar) cmd_enviar ;;
  verificar) cmd_verificar ;;
  *)
    echo "uso: memoria.sh {init|salvar|enviar|verificar}" >&2
    exit 2
    ;;
esac
