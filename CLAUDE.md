# mikoshi

A plataforma que conduz atividades de desenvolvimento com agentes (a Arquiteta e suas pernas). Hoje o que importa aqui é a **ponte**, que roda numa VPS; a tela é o repositório irmão `mikoshi-web`. O aplicativo desktop (Electron, `npm run dev`) não é mais referência: nenhum fluxo, texto ou recusa pode depender dele.

## Comandos
- Tipos: `npm run typecheck` (node e web; ~20 s). Lint: `npm run lint` não é portão hoje: leva mais de 12 min, reprova e também varre os bundles gerados em `ponte/` (o `eslint.config.mjs` só ignora um). Confira só os arquivos que você mexeu, com `npx eslint <arquivo>` (~30 s); aviso de fim de linha do prettier em checkout Windows não é defeito.
- Todas as suítes: `npm test` (`scripts/testar-tudo.mjs`; roda em paralelo todo `test:*` do `package.json`). Só uma: `npm test -- --so <parte-do-nome>` ou `npm run test:<nome>` direto.
- Só o que a mudança alcança: `npm run teste:mudou` (`--listar` mostra quais e por quê). Sem a VPS: `npm test -- --rapido` (pula as suítes que chamam `ssh`).
- Bundles da ponte: `npm run build:ponte` (um `build:ponte:*` por bundle). `npm test` já os refaz antes de rodar.
- Simulação do fluxo inteiro (pedido, SPEC, plano, dev, QA, review, fechamento): `npm run test:simulacao`.
- Antes de commitar: `npm run typecheck` e `npm run teste:mudou`.
- Git: o trabalho é direto na `main` (a `g29-agentes` foi aposentada em 29/12/2026; documento antigo que a cita está velho). Depois de `git push origin main`, mande também para o espelho da VPS: `git push mikoshi:projetos/.mikoshi-espelho.git main`.
- Implantar a ponte (na VPS, no clone `~/projetos/mikoshi`): `bash scripts/implantar-ponte.sh conferir` e depois `... implantar`, só com o ok do Jean.
- Skills dos padrões (`docs/PADRAO-*.md` viram skills em `~/.claude/skills/`, fora do implantador): mudou um padrão, reinstale com `npm run instalar:padrao -- --vps`, só com o ok do Jean. `npm run instalar:padrao -- --conferir --vps` diz, sem gravar, se o instalado está igual.
- Fluxo por conta (`por-conta/`): o comando `/por-conta` é `por-conta/SKILL.md`, instalado por cópia em `~/.claude/skills/por-conta/SKILL.md` no notebook e na VPS; a ferramenta do notebook é `por-conta/por-conta.mjs`, instalada em `~/.local/share/por-conta/` (os serviços dela em `por-conta/servicos/`). Ficam fora do implantador: mudou, copie de novo com o ok do Jean e confira o md5. Suíte: `npm run test:por-conta`. O notebook também roda o zelador das sessões paradas por uma cópia de `ponte/encerrar-sessoes-paradas.mjs` nessa pasta (unidades `claude-sessoes-paradas.*` em `por-conta/servicos/`): mesma regra do "mudou, copie de novo".

## Regras de ouro
- `src/main/*.ts` entra na ponte empacotado por esbuild em `ponte/*.bundle.mjs`. Os bundles são derivados e não vão para o git (`.gitignore`). Os `ponte/*.mjs` soltos só importam vizinhos, Node e o SDK. Mudou `src/main/`? Gere os bundles antes de testar, senão a suíte mede o bundle velho (`npm test` já gera).
- A ponte viva é `~/mikoshi-ponte` na VPS. Implantar é sempre por `scripts/implantar-ponte.sh`, nunca copiando arquivo à mão: ele faz backup, `node --check`, import real com restauração, confere md5 e roda a simulação como portão (`test:simulacao`; nada vai se ela falhar).
- O prompt dos agentes mora em `ponte/metodologia.md` (a semente). O que a Arquiteta lê é o vivo `/home/jean/metodologia.md`, e o implantador atualiza os dois. As regras operacionais ficam nas descrições das ferramentas em `src/main/agentes/descricoes.ts`.
- Mudou o que a Arquiteta vê ou pode fazer? No mesmo commit, uma entrada `## AAAA-MM-DD HH:MM` (Brasília) em `ponte/mudancas-da-plataforma.md`, escrita do ponto de vista dela, de 1 a 3 linhas e até 450 caracteres — garantido por `npm run test:contexto-arquiteta` (confere as 8 mais recentes).
- Regra de permissão de sessão do SDK precisa valer no hook `PreToolUse` (`hookDoEnvelope`, em `ponte/ponte-trabalho.mjs`), não só no `canUseTool`: comando que o Claude Code vê como leitura (`cat`, `ls`, `Read`) nunca chega no `canUseTool`. Suítes: `npm run test:envelope`, `npm run test:permitidas`.
- A REIN roda atividade de verdade, com merge na `homolog`, desde 17/11. Quem abre a atividade e dá os oks (SPEC, plano, merge, conclusão) é o Jean, pela web: uma sessão daqui prepara o texto do pedido e acompanha pelo registro, sem abrir atividade nem responder cartão. Para provar a plataforma sem merge no cliente, use o modo teste (`node scripts/teste-regua.mjs`) ou o projeto Laboratório.
- A documentação dos projetos é um fluxo da plataforma (`docs/PADRAO-IA.md`, §13). Com `documentacaoPorPassada` no `ambientes.json` de um repositório, o documentador de fundo fica inerte e quem escreve é a passada (`ponte/passada-de-documentacao.mjs`), na VPS, depois da entrega. O texto que o escritor recebe é o próprio `docs/PADRAO-IA.md`, que vai com a ponte: mudou o padrão, mudou o agente.
- `ponte/ambiente-por-procuracao.mjs` é módulo solto (só importa Node): a prova de tela e várias suítes o carregam sozinho. Quem precisa de algo dele importa DELE, nunca o contrário (`npm run test:tela-pela-vps` pega).
- O executor do notebook roda direto desta árvore de trabalho (`executor/`). Não edite ali com atividade rodando e, depois do commit, `systemctl --user restart mikoshi-executor`.
- Este arquivo segue `docs/PADRAO-IA.md`: até 120 linhas, só o que o código não diz e faria um agente errar. Relatório de review nunca fica no repositório.

## Armadilhas que mais pegam
- Windows: o shell herda um PATH velho; prefixe o node (`$env:Path = "C:\Program Files\nodejs;" + $env:Path`, no Bash `export PATH="/c/Program Files/nodejs:$PATH"`).
- Heredoc grande quebra no Bash do Windows, e crase dentro de `node -e "..."` vira substituição de comando. Escreva o arquivo com a ferramenta de edição.
- Arquivos chegam em CRLF (`core.autocrlf=true`). `*.sh` é forçado a LF por `.gitattributes` (CRLF no `/bin/sh` da VPS é erro de sintaxe); o implantador compara md5 sem `\r`.
- `npm run build:ponte` já travou sob `execSync` aqui; alternativa: rodar `npx esbuild <args>` de cada `build:ponte:*` do `package.json` um por vez.
- `npm run dev` nunca em agente: abre o Electron no desktop do Jean. Não mate processo `electron` sem ver a linha de comando (matar à força já quebrou o áudio até reiniciar o Windows).
- `git stash`, `checkout`, `restore` e `reset` não servem para saber se um erro é antigo, com outra sessão editando o mesmo repositório. Use `git show HEAD:<arquivo> | npx eslint --stdin --stdin-filename <arquivo>`.
- Antes de `git add <arquivo>`, leia o `git diff <arquivo>` inteiro: o add leva os trechos de outra sessão junto.
- Script mandado do PowerShell para a VPS leva BOM e pode imprimir segredo no erro. Nunca atribua segredo numa linha solta; leia `~/acessos` com `set -a; . arquivo; set +a` dentro de subshell.
- Esperar uma suíte com `pgrep -f "<nome do script>"` num laço nunca termina: o padrão casa com o próprio shell da espera. Rode em primeiro plano com `timeout`, ou use o colchete (`pgrep -f "[t]estar-executor"`).
- `ssh mikoshi 'tmux ls'` devolve 1 sem sessão e derruba um `&&`; não encadeie a implantação atrás dele.
- `ponte/conversa.mjs`, `conversa.bundle.mjs`, `conversa.sh` e `mesa.bundle.mjs` (a persona) e `persona.md`/`LEIA-ME-MESA.md` ficam fora do implantador: têm instalador próprio ou são vivos da VPS.
- Algumas suítes de `scripts/` não têm entrada no `package.json` e nunca rodam (`testar-lote-0711*.mjs`, `testar-lote-0811.mjs`, `testar-modelo.mjs`, `testar-preview-arvore.mjs`, `testar-valores-do-teste.mjs`).
- `ponte/metodologia.md` tem contrato v1 da Arquiteta ainda no arquivo (texto morto, o regex não captura); confira antes de editar ali.

## Onde está o conhecimento
- Não existem hoje `docs/README.md` nem `docs/.IA`: a `docs/` é, em grande parte, diário e avaliações (`AVALIACAO-*`, `G*-*`, `PLANO-*`, `PENDENCIAS-*`), e nenhuma das duas bases foi montada aqui. Não trate nada dela como verdade sem conferir o código.
- A passada de documentação em operação (onde fica cada arquivo na VPS, os comandos, como ligar num projeto e como voltar atrás): `docs/infra/documentacao-por-passada.md`.
- Referências que valem: `docs/infra/acesso-a-vps.md` (como entrar na VPS, dar acesso a uma máquina nova e o que fica onde), `docs/infra/registro-de-dificuldades.md` (o registro das dificuldades das atividades, por projeto: arquivos, comandos e estados), `docs/PADRAO-IA.md` (o padrão das duas bases), `docs/PADRAO-SPEC-E-PLAN.md` (SPEC e PLAN de atividade), `docs/PADRAO-DOCUMENTOS.md` (os textos da task: avaliação, dúvidas, plano, conclusão, roteiro), `docs/PADRAO-DEV.md` (o padrão técnico de uma entrega de código, numa atividade ou por conta), `docs/CONVERSA-NA-WEB.md` (como a ponte, o chat e a web se ligam e a receita de implantação), `docs/PLANO-IA-ENXUTA.md` (o porquê da base enxuta).
- Ponte e web só conversam por arquivo (`sessoes/<chave>.jsonl`, `.pergunta.json`, `.resposta.json`, `.recado.json`); não há WebSocket.
- Comente o PORQUÊ no código (regra, decisão, armadilha), não o "o quê".
