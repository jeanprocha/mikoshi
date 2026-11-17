#!/bin/sh
# Segue o diário de uma atividade da VPS, daqui do PC (06/11, S1 de docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md).
# Uma linha por fato novo, já com o nível: "hh:mm:ss [1] Techlead · Fase 2: ...". Feito para a ferramenta de monitor da
# sessão local do Claude Code: cada linha vira um aviso.
#
#   sh scripts/seguir-diario.sh <slug> [nível máximo: 1, 2 ou 3; padrão 2] [quantas do passado: padrão 0]
#
# A pasta pode estar em ~/atividades (viva) ou ~/backlog (fechada); a viva vence. Quando a atividade fecha e a pasta vai
# para o backlog, o tail perde o arquivo: rode de novo.
set -eu
slug="${1:?uso: seguir-diario.sh <slug> [nivel] [passado]}"
max="${2:-2}"
passado="${3:-0}"
# 17/11: com ServerAlive. Sem ele, a conexão parada (20 min esperando um cartão) cai em silêncio no caminho e o monitor fica
# pendurado sem entregar mais nada, sem erro; com ele, a conexão morta encerra o script e o monitor avisa que acabou.
ssh -o ServerAliveInterval=30 -o ServerAliveCountMax=4 mikoshi "d=\$(ls -d \$HOME/atividades/$slug \$HOME/backlog/$slug 2>/dev/null | head -1); tail -n $passado -F \"\${d:-\$HOME/atividades/$slug}/diario.jsonl\" 2>/dev/null" | node -e "
const max = Number(process.argv[1]);
const quem = { arquiteta: 'Arquiteta', po: 'PO', techlead: 'Techlead', qa: 'QA', executor: 'Dev', revisor: 'Revisor', jean: 'Jean', claude: 'Chat', duble: 'Dublê' };
let resto = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  resto += d;
  const linhas = resto.split('\n');
  resto = linhas.pop();
  for (const l of linhas) {
    try {
      const e = JSON.parse(l);
      if (e.nivel > max) continue;
      const hora = new Date(e.em).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      console.log(hora + ' [' + e.nivel + '] ' + (quem[e.papel] ?? e.papel ?? 'Mikoshi') + (e.fase != null ? ' · fase ' + e.fase : '') + ': ' + e.titulo);
    } catch {}
  }
});
" "$max"
