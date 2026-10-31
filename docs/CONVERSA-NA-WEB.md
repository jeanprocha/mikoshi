# A Conversa: Claude Code dentro da web da Mikoshi (desenho, 30/10/2026)

> Decisão do Jean em 30/10: uma conversa de **Claude Code puro**, sem persona nem contrato da Mikoshi, **uma por projeto**,
> desenhada na web no lugar da Frequência, acessível de qualquer dispositivo. O fluxo de atividade não muda: "Nova atividade"
> continua abrindo a Arquiteta. A Conversa faz o que o Claude Code do PC faz hoje — acompanha as atividades, avalia, propõe,
> implementa e implanta — para **tudo o que vive na VPS**. A `mikoshi-web` continua sendo evoluída pelo Claude Code do PC.
>
> **E1 implementada em 30/10 à noite** (`ponte/conversa-projeto.mjs`, `rodar-conversa.sh`, `conversa-projeto.sh`, `classificar` no bundle do envelope, `ctx.plataformaPorCartao`; lab `scripts/testar-conversa-projeto.mjs`, 31/31). **Prova real feita em 30/10 à noite** com o projeto `laboratorio` (unidade `mikoshi-conversa@laboratorio`): a Conversa leu o repositório, perguntou por `AskUserQuestion` onde gravar (cartão com três opções), escreveu em `~/claude/laboratorio/` pelo cartão `Permitir Write` (US$ 0,43, 70 s); depois de `systemctl restart`, retomou a mesma sessão, lembrou o pedido anterior e o `Permitir e lembrar` gravou `permissoes.json` (US$ 0,05, 9 s). **E2 (web) implementada e implantada em 31/10 de madrugada** (mikoshi-web `91c8b80`): rotas, SSE, a aba Conversa com a Frequência, o cartão e a caixa; provada pelo túnel com o `laboratorio` — a mensagem na fila apareceu à direita, a sessão retomou com a permissão lembrada, o `Edit` passou sem cartão (`lembrado`), o estado da ficha mudou para "De pé" e o custo do dia andou, tudo ao vivo pelo SSE. O clique dos botões (Enviar, cartão, Parar) depende de um navegador com a chave liberada: é do Jean. **E3 feita em 31/10 de madrugada**: clone em `~/projetos/mikoshi` (branch `g29-agentes`, `npm ci --ignore-scripts`, identidade git do Jean), projeto `mikoshi` em `projetos.json`, `~/claude/<apelido>/` para os sete projetos com `memoria` ligada à memória automática do Claude Code (`~/.claude/projects/<pasta>/memory`), `~/.claude/CLAUDE.md` da VPS já era igual ao do PC, e a receita local `scripts/implantar-ponte.sh` PROVADA: `conferir` achou dois bundles diferentes, `implantar` fez backup, trocou, importou de verdade e deixou md5 igual (COMMIT f172b1a). **Pendência do Jean:** o token do GitHub da VPS (`~/acessos/bin/git-credencial-pessoal.sh`) não tem acesso ao repositório `jeanprocha/mikoshi` (403 no clone); até lá o clone tem o remoto `espelho` (`~/projetos/.mikoshi-espelho.git`, um bare que o PC alimenta por `git push mikoshi:projetos/.mikoshi-espelho.git g29-agentes`) e o `origin` já aponta para o GitHub. **E4 feita em 31/10 de madrugada.** REIN: "avalie a última atividade" → a Conversa leu `historico.md`, `JUIZ.md`, `REVIEW.md` e `qa.json` do backlog (leituras por regra, sem cartão), escreveu `~/claude/rein/notas/avaliacao-<slug>.md` pelo cartão de `Write`, e respondeu em 15 linhas com arquivo e hora; 107 s, US$ 0,85. Mikoshi: a pendência "o `medir` não soma o custo do fundo" → leu o script e o teste, editou os dois (cartões de `Edit`), rodou `test:medir`, `test:teste-regua` e `test:validar-fluxo` (cartões de `Bash`), commitou `59ed897`, deu `git push espelho` e rodou `scripts/implantar-ponte.sh implantar` (cartão; backup `backup-2026-10-31-0038-local`, md5 igual, COMMIT 59ed897); 216 s, US$ 1,97, 39 turnos; o PC puxou pelo espelho e subiu ao GitHub. Achado: `ls ~/backlog` caiu no piso porque o envelope lê o `~` literal — corrigido na ponte (a conversa expande `~`/`$HOME` antes de decidir; o acréscimo pede caminhos absolutos). As quatro etapas estão feitas; o token do GitHub da VPS foi ajustado em 31/10 (`teste1mi`, vence em 15/11/2026) e o clone faz push direto no `origin`; o que resta é o uso no dia a dia.
>
> Este documento é o desenho. Base: leitura de `ponte-arquiteta.mjs`, `conversa.mjs`/`conversa.ts`
> (a persona, o modelo mais próximo), `ponte-trabalho.mjs` e o envelope, `vigia.mjs`, e, na web, `historico.ts`, `seguidor.ts`,
> `respostas.ts`, `recado.ts`, `http.ts`, `App.tsx`, `Trabalho.tsx`, `Frequencia.tsx`, `Pedido.tsx` e `linhas.ts`.

## 1. O que é, em uma tela

A aba **Conversa** de um projeto, ao lado da Visão geral. A mesma tela da atividade: a ficha grande em cima (projeto, sessão,
custo do dia, o que está rodando), o transcrito no meio (as linhas da Frequência: o que o Claude disse, o que rodou, o que
pediu), os cartões de aprovação onde hoje ficam os pedidos, e uma caixa de texto embaixo com "Enviar" e "Parar".

Por trás, **um processo por projeto na VPS** que mantém uma sessão do Claude Agent SDK retomada por dias, na pasta do projeto,
com as ferramentas normais do Claude Code. A sessão mora em `~/.claude/projects` da VPS, então também abre no terminal com
`claude --resume <id>` e liga no Remote Control.

## 2. Decisões fechadas

| # | Decisão | Por quê |
|---|---|---|
| D1 | **Claude Code puro**: `systemPrompt` preset `claude_code` com um acréscimo curto (§4), sem `tools: []`, sem `allowedTools`, `settingSources: ['user','project']`. | É o pedido: "como aqui". A Arquiteta esvazia as ferramentas e injeta o contrato; a Conversa não. `allowedTools` auto-aprova e some com o `canUseTool` (nota em `conversa.ts:362-381`). |
| D2 | **Um processo longo por projeto**, `systemd --user` com `Restart=on-failure`, unidade-modelo `mikoshi-conversa@<apelido>.service` (molde de `conversa.sh`). Um `query()` só, multi-turno, com o prompt em **AsyncGenerator** alimentado por fila (molde de `conversa.ts:268-279`). | Um processo por turno (o modelo da Arquiteta) só recebe recado quando uma ferramenta MCP devolve (`arquiteta.ts:6170`); o Claude Code puro não tem MCP nossa. O processo longo dispensa o vigia na maior parte dos casos. |
| D3 | **Chave `cp-<apelido>`** nos mesmos lugares da Arquiteta: `~/mikoshi-ponte/sessoes/cp-<apelido>.jsonl` (+ `.err`, `.pergunta.json`, `.resposta.json`, `.interromper`). Estado próprio em `~/mikoshi-ponte/conversas/<apelido>/` (`sessao.json`, `entrada.jsonl`, `permissoes.json`, `historico/`). | A web já lê, segue e responde por chave. O prefixo novo não colide com `arq-` nem conta no `TETO_SESSOES` do vigia. |
| D4 | **Mensagens do Jean por arquivo-fila**: a web acrescenta uma linha `{em, texto}` em `entrada.jsonl`; o processo a vê por `fs.watch` e empurra no gerador. Cada linha consumida vira evento `texto` com `ator: 'jean'`. "Parar" é o sentinela `.interromper` → `interrupt()`. | Reaproveita o canal por arquivo que a web e a ponte já usam; não abre porta nem WebSocket novo. |
| D5 | **Permissão em três degraus** (§5): piso do envelope nega sem perguntar; `classificar` libera o que é leitura; o resto vira **cartão** (`perguntar` com `natureza: 'permissao'`), com "lembrar nesta conversa". A autonomia por projeto (G.22) decide se o reversível passa sem cartão. | É o `PreToolUse` + `canUseTool` que o `ponte-trabalho.mjs` já faz; só muda o destino do "ask". |
| D6 | **Subagentes liberados** (`Agent`/`Task`), porque é como o Claude Code trabalha hoje; os tool calls deles passam pelos mesmos hooks. **Negados**: agendamento, mensageria entre sessões, plano (`EnterPlanMode`), worktree, `RemoteTrigger`, `PushNotification`. `AskUserQuestion` vira cartão (natureza `pergunta`). | O que é do harness do app desktop não existe na web; o que é pergunta tem cartão. |
| D7 | **Modelo**: Opus por padrão; Sonnet por um seletor na caixa. Custo do dia na ficha, somando `uso`. | É o que o PC usa; o custo precisa ficar visível porque a sessão é longa. |
| D8 | **Duas casas** (§6): `~/claude/<apelido>/` é do Claude; `<pasta do projeto>/docs/` é do projeto. Dentro dos repositórios, a regra das duas bases continua: `docs/` e `docs/.IA` só pela Arquiteta. | Pedido do Jean em 30/10. |
| D9 | **O projeto `mikoshi` nasce na VPS** (§7): clone de `github.com/jeanprocha/mikoshi` em `~/projetos/mikoshi`, registrado em `projetos.json`; a implantação da ponte vira local, pela receita no próprio repositório. O PC para de implantar a ponte. | Sem isso a Conversa não evolui a Mikoshi, que hoje mora só no PC. |
| D10 | **Branch própria**: a Conversa só escreve nos repositórios do projeto numa branch `conversa/<assunto>` ou na branch de trabalho da Mikoshi (`g29-agentes` hoje), nunca na branch de uma atividade em curso. Para REIN, o padrão é ler os clones e **entregar** mudanças à Arquiteta por "Nova atividade". | O chat e a Arquiteta pisam no mesmo clone. |

## 3. A ponte: `ponte/conversa-projeto.mjs`

**Entrada.** `node conversa-projeto.mjs <apelido>` (a unidade systemd passa o `%i`). Lê `projetos.json` (`apelido`, `pasta`),
a ficha de acessos (`~/acessos/<apelido>`, `planoDeIntegracoes` para `mcpServers` do projeto, como a Arquiteta), e
`conversas/<apelido>/sessao.json` (`{sessionId, modelo, criadaEm}`; sem o arquivo, sessão nova).

**`query()`** (uma só, longa):

```js
query({
  prompt: filaDeMensagens(),                      // AsyncGenerator<SDKUserMessage>: entrada.jsonl → gerador
  options: {
    cwd: pasta,                                    // a pasta do projeto
    model,                                         // Opus; Sonnet pelo seletor
    systemPrompt: { type: 'preset', preset: 'claude_code', append: ACRESCIMO },   // §4
    settingSources: ['user', 'project'],           // ~/.claude (skills, CLAUDE.md global) + CLAUDE.md da pasta
    permissionMode: 'default',
    canUseTool: decidirComCartao,                  // §5
    hooks: { PreToolUse: [hookDoEnvelope] },       // §5
    disallowedTools: NEGADAS_NA_CONVERSA,          // D6
    mcpServers: integracoesDoProjeto,              // as da ficha, como a Arquiteta
    settings: configCompactacao(),                 // autoCompact
    includePartialMessages: false,                 // v1 sem delta; v2 liga para "digitando"
    resume: sessionId, env: { MIKOSHI_SESSAO: `cp-${apelido}`, MIKOSHI_PAPEL: 'claude' }
  }
})
```

**Eventos** (o `enviar()` da Arquiteta, com `ator: 'claude'`): `sessao` (sessionId, modelo), `texto`, `ferramenta-inicio`
(toolUseId, nome, input resumido, porque), `ferramenta-fim` (toolUseId, ok, ms, resumo da saída até 600), `uso`,
`permissao-pedida` (id, ferramenta, resumo, classe), `permissao-decidida` (id, decisao, por: `cartao|regra|lembrado|piso`),
`pergunta`/`resposta` (os cartões), `turno-inicio`/`turno-fim` (custo e duração do turno), `pulso` (a cada 60 s durante um
turno, emitido pelo próprio processo — o vigia não varre conversas), `erro`. A linha do Jean: `texto` com `ator: 'jean'`.
O jsonl é um por projeto; **rotação** ao passar de 20 MB ou na "Nova conversa": o atual vai para `conversas/<apelido>/historico/`
e a web lê só o atual.

**Vida.** Sobe no primeiro `POST .../conversa/mensagem` (`systemctl --user start mikoshi-conversa@<apelido>`), fica de pé;
cai → `Restart=on-failure` retoma pela `sessao.json`. Ocioso não custa nada. `POST .../conversa/parar` manda o `.interromper`;
`POST .../conversa/nova` encerra o turno, arquiva o jsonl, apaga `sessao.json` e sobe de novo. O teste seco é no molde de
`testar-documentador.mjs` (dublê do `query` com a fila).

## 4. O acréscimo ao prompt (curto, fixo)

Vai no `append` do preset, não substitui nada:

- "Você está na Conversa do projeto **<nome>** da web da Mikoshi, na VPS, na pasta `<pasta>`. Quem fala com você é o Jean,
  por qualquer dispositivo. Responda em português do Brasil."
- "Duas casas: `~/claude/<apelido>/` é sua (memória, notas, roteiros, rascunhos); `<pasta>/docs/` é do projeto. Dentro de um
  repositório, `docs/` e `docs/.IA` só mudam pela Arquiteta: proponha por atividade."
- "As atividades da Mikoshi moram em `~/atividades` (em curso) e `~/backlog` (fechadas); a régua em `~/regua`. Você as lê,
  avalia e propõe; para executar trabalho num repositório do projeto, entregue um pedido pela Nova atividade (a web) em vez
  de mexer na branch de uma atividade."
- "O que você não tem aqui: painel de navegador, artefatos, o PC do Jean. Prova de tela é pela cabine (`navegador.mjs`)."
- Para o projeto `mikoshi`: "A ponte viva é `~/mikoshi-ponte`; a implantação é pela receita `scripts/implantar-ponte.sh` deste
  repositório, sempre com backup e md5, e só com o ok do Jean."

## 5. Aprovações

> **Revisto em 31/10 (decisão do Jean): a Conversa usa a permissão do próprio Claude Code, no modo `auto`, igual à sessão do PC.** "Esse chat precisa funcionar igual aqui; essas validações da Mikoshi são o fluxo de atividade." O que segue nesta seção (piso do envelope, `classificar`, autonomia por projeto) vale para os agentes da atividade, não para a Conversa. Na Conversa: `permissionMode: 'auto'`, sem hook `PreToolUse`; o Claude Code decide o que é seguro e só chama o `canUseTool` quando quer perguntar; aí o cartão mostra o que ele disse (`title`, `decisionReason`), e "lembrar nesta conversa" devolve as sugestões dele (`updatedPermissions`) e guarda a chave. Prova na VPS: no modo `auto`, um comando composto de leitura, outra leitura e uma escrita em `/tmp` rodaram sem nenhum pedido. Corrigido junto: o cartão levava a última fala do Claude, que podia ser de outro turno.

Três degraus, na ordem, para toda chamada de ferramenta (inclusive as dos subagentes):

1. **Piso** (`hooks.PreToolUse` → `envelope.decidir(ferramenta, entrada, {raiz: pasta, raizesExtras})`): o que o envelope
   **estaciona** é `deny`, sem cartão, com a razão na linha do transcrito. Segredos, cofre, `git clean`, pacotes globais,
   envio para fora, outra máquina, banco remoto. `raizesExtras` da Conversa: `~/claude/<apelido>`, `~/atividades`, `~/backlog`,
   `~/regua`, `~/mikoshi-ponte` (leitura). Exceção do projeto `mikoshi`: escrita em `~/mikoshi-ponte` e `systemctl --user`
   das unidades da Mikoshi deixam de ser piso e viram **cartão** (hoje são "plataforma protegida", `envelope.ts:812`).
2. **Classe** (`risco.classificar`, que precisa ser **exportada no bundle** — hoje só `decidir` sai): `livre` (Read, Grep, Glob,
   WebFetch, WebSearch, Bash de leitura) segue sem cartão e sem linha de permissão; `reversivel` e `irreversivel` vão ao
   `canUseTool` com `permissionDecision: 'ask'`.
3. **Cartão** (`canUseTool` → `perguntar({ tipo: 'pergunta', natureza: 'permissao', rotulo: 'Permitir <ferramenta>', texto:
   <o comando ou o arquivo, a classe e o porquê>, opcoes: ['Permitir', 'Permitir e lembrar nesta conversa', 'Negar'] })`):
   - "lembrar" grava em `conversas/<apelido>/permissoes.json` por padrão (`Edit` em `<pasta>/**`, `Bash: git commit`,
     `Bash: npm test`…), e a próxima chamada igual passa com `permissao-decidida por: lembrado`;
   - a autonomia do projeto (`~/acessos/<apelido>/decisoes.json`, `conversa.autonomia`): `perguntar` (padrão: tudo que não é
     livre pede), `reversivel-livre` (Write/Edit dentro das raízes e Bash reversível passam com cópia na lixeira
     `liberar-com-copia`; só o irreversível pede), `tudo` (só o piso nega; para o `laboratorio`);
   - sem resposta em 30 min: `Negar`, e o Claude segue com a recusa no contexto;
   - `AskUserQuestion` do Claude vira o mesmo cartão com `natureza: 'pergunta'` e as opções dele.

A web desenha o cartão com o `Pedido` de hoje (natureza `permissao` já existe no refino), no mesmo lugar dos pedidos da
atividade, e a resposta vai por `POST .../conversa/responder` → `cp-<apelido>.resposta.json`.

## 6. As duas casas e os documentos

- **`~/claude/<apelido>/`** (do Claude): `MEMORY.md` + `memoria/` (a memória automática do Claude Code mora em
  `~/.claude/projects/<cwd codificado>/memory/`; a ponte cria o link simbólico `~/claude/<apelido>/memoria` para lá, e o
  acréscimo do prompt diz onde está), `notas/`, `roteiros/` (implantação, testes), `rascunhos/`. Ninguém mais escreve ali; a
  Arquiteta não lê. É `raizExtra` de escrita da Conversa.
- **`<pasta do projeto>/docs/`** (do projeto): `~/projetos/mikoshi/docs` já tem pendências, avaliações e planos;
  `~/projetos/rein/docs` existe ao lado dos três repositórios (hoje com `.IA/environment`). O que hoje nasce no `docs/` da
  mikoshi sobre a REIN (caderno da integração, avaliações da REIN) passa a nascer em `~/projetos/rein/docs`.
- **Dentro dos repositórios**: `docs/` (base da verdade) e `docs/.IA` (conhecimento) só pela Arquiteta — a Conversa propõe por
  atividade. O piso do envelope já recusa escrita em `.IA` fora de fase de documentação.
- **`~/.claude/CLAUDE.md` da VPS**: recebe as regras globais do PC (as duas bases, SPEC/PLAN pelas skills), para a Conversa ler
  por `settingSources: ['user']`. As skills `padrao-spec-plan` e `padrao-ia` já estão instaladas na VPS.

## 7. O projeto `mikoshi` na VPS

1. `git clone https://github.com/jeanprocha/mikoshi.git ~/projetos/mikoshi` (helper de credencial já existe em `~/acessos/bin`),
   `npm ci`, branch `g29-agentes`. Entrada em `~/mikoshi-web/projetos.json`: `{ apelido: 'mikoshi', pasta: '/home/jean/projetos/mikoshi',
   nome: 'Mikoshi', notas: 'A plataforma. A ponte viva é ~/mikoshi-ponte; implantar pela receita do repositório.' }`.
2. **Receita local** `scripts/implantar-ponte.sh` no repositório (hoje é um script de scratchpad do PC): backup em
   `~/mikoshi-ponte/backup-<data>-<tag>`, `npx esbuild` dos bundles, `node --check`, cópia, `import()` real com restauração,
   md5 PC×VPS vira md5 clone×vivo, `COMMIT`, e a metodologia semente → vivo `/home/jean/metodologia.md` com backup. Sem `scp`.
3. **Divisão de trabalho**: a ponte e os agentes (`ponte/`, `src/main/`, `docs/` da mikoshi) passam a ser trabalhados pela
   Conversa do projeto `mikoshi` na VPS e sobem para o GitHub; o PC só puxa. A `mikoshi-web` fica no PC (clone de leitura na
   VPS para a Conversa consultar, em `~/projetos/mikoshi-web`, sem escrita). O serviço `mikoshi-web` continua implantado pelo
   `scripts/implantar.sh` do PC.
4. **Testes na VPS**: os labs (`npm run test:*`) rodam lá; o `test:navegador` sem `--sem-vps` passa a ser local.

## 8. A web

**Servidor** (`servidor/conversa.ts`, rotas em `http.ts` antes de `ROTA_ATIVIDADE`):

| Método | Caminho | Faz | Chave |
|---|---|---|---|
| GET | `/api/projetos/<a>/conversa` | `{viva, sessionId, modelo, custoHojeUsd, turnoEmCurso, perguntaAberta, ultimaMensagemEm}` (do `sessao.json`, do jsonl e do systemd) | sim |
| GET | `/api/projetos/<a>/conversa/historico?desde&limite` | página de eventos do `cp-<a>.jsonl`, **sem Segmentador** (não há evento `atividade`) | sim |
| GET | `/api/projetos/<a>/conversa/eventos` | SSE, o mesmo `seguir` + `evento`/`reiniciar`/`ping`, sem exigir `detalhe(slug)` | sim |
| POST | `/api/projetos/<a>/conversa/mensagem` | `{texto}` (até 20 000) → linha em `entrada.jsonl`; sobe o serviço se não está de pé | sim |
| POST | `/api/projetos/<a>/conversa/responder` | o `responderPergunta` de hoje com a chave `cp-<a>` | sim |
| POST | `/api/projetos/<a>/conversa/parar` | o sentinela `.interromper` | sim |
| POST | `/api/projetos/<a>/conversa/nova` | encerra, arquiva, zera `sessao.json`, sobe de novo | sim |
| POST | `/api/projetos/<a>/conversa/modelo` | `{modelo: 'opus'\|'sonnet'}` para o próximo turno | sim |

As leituras **exigem a chave do navegador**, diferente das da atividade: o transcrito carrega saída de comandos e trechos de
arquivos. `chaveDe`, `checarSessaoTmux`, `lerPergunta` e `responderPergunta` ganham o prefixo como parâmetro (`arq-`/`cp-`).

**Front**: rota `/p/<a>/conversa` (`navegacao.ts`), `'conversa'` em `Ativa` e na memória das abas (`abas.ts`, igual a `config`),
o botão fixo "Conversa" em `Abas.tsx` ao lado de "Visão geral", o ramo em `App.tsx`. `useConversa(apelido)` no molde de
`useAtividade` (GET + EventSource + `Normalizador`). A tela `Conversa.tsx` reaproveita a estrutura de `Trabalho.tsx`:
- ficha grande: `CLA · conversa` | nome do projeto · `sessão <id curto> · desde <data>` | custo hoje | modelo | estado
  (`pensando`, `rodando <ferramenta>`, `espera você`, `parada`);
- `Frequencia` com as linhas de sempre, mais: `ator: 'claude'` e `'jean'` no `Normalizador` (hoje sem `ator` tudo vira revisor e
  "mecânica", `linhas.ts:364,375`), linha de permissão (`permissao-pedida`/`decidida`, com a classe e por quem) e o
  `ferramenta-fim` ligado ao item da ferramenta (ok, ms, resumo); os textos "Arquiteta" dos vazios viram neutros;
- o cartão `Pedido` com `caminho=/api/projetos/<a>/conversa/responder`, natureza `permissao` ou `pergunta`;
- a caixa: variante de `RecadoDaAtividade` com Ctrl+Enter, 20 000 caracteres, "Enviar", "Parar" (só com turno em curso),
  seletor de modelo e o menu "Nova conversa";
- a linha do Jean no transcrito (fala com `ator: 'jean'`, alinhada à direita, para ler como chat).

**Testes**: `servidor/conversa.test.ts` no molde de `recado.test.ts` (dublês de `systemctl`, `autorizar`); fixture
`cp-x.jsonl` sem evento `atividade` para `historico`; `linhas.test.ts` com `ator: 'claude'`/`'jean'`, permissão e `ferramenta-fim`.

## 9. O que fica de fora (e o que entra no lugar)

| Do Claude Code do PC | Na Conversa |
|---|---|
| Painel de navegador do app | nada na v1; v2: a cabine (Chromium da VPS) como ferramenta de prova de tela |
| Artefatos, SendUserFile | arquivos em `~/claude/<apelido>/` e links para a web abrir (v2: "Documentos" da conversa) |
| Lista de tarefas, `wrap_up`, capítulos | nada; o `TodoWrite` do Claude Code vira linha do transcrito (v2) |
| Plan mode, worktree do app | negados; o Claude planeja em texto |
| Sessões paralelas, `SendMessage`, `ListAgents` | negados; subagentes (`Agent`) liberados |
| Chrome do Jean, computador local | não existem na VPS |
| "Digitando" (delta de texto) | v2 (`includePartialMessages` + `text-delta` no SSE) |
| Classificador de permissão do app | o envelope + `classificar` + cartão (§5) |

## 10. Etapas e prova

| Etapa | Entrega | Prova |
|---|---|---|
| E1 ponte | `conversa-projeto.mjs`, unidade systemd, fila, eventos, permissões, `classificar` no bundle, `scripts/testar-conversa-projeto.mjs` | lab seco com dublê do SDK: mensagem → texto; ferramenta livre sem cartão; `Edit` → cartão → `Permitir e lembrar` → segunda passa; piso nega; `.interromper` corta; queda e retomada pela `sessao.json` |
| E2 web | rotas, SSE, `useConversa`, aba, tela, cartão, caixa, linhas novas | testes do servidor e do compartilhado; conferência no app local com fixture |
| E3 VPS | clone da `mikoshi`, `projetos.json`, receita local, `~/.claude/CLAUDE.md`, pastas `~/claude/<apelido>` | implantar a ponte pela receita local uma vez, com md5 igual ao do PC |
| E4 real | abrir a Conversa da REIN e pedir "avalie a última atividade"; abrir a da Mikoshi e pedir uma correção pequena com implantação | a avaliação sai lendo `~/backlog`; a correção passa por cartão, commit, push e implantação com backup |

Tamanho: E1 e E2 um dia cada, E3 meio dia, E4 meio dia. O que esta sessão do PC faz: E2 inteira (é a web) e o desenho; E1 e
E3 podem nascer aqui (o código da ponte ainda mora no PC até o clone existir) e, a partir da E3, a Conversa da Mikoshi assume.

## 11. Revisão de 31/10: a sessão principal, a sessão da atividade e a Linha de passos

Decisão do Jean (31/10 de madrugada, com as quatro etapas acima provadas): a Conversa por projeto vira **uma sessão principal**,
sempre de pé, visível na home e nas páginas de projeto; cada atividade ganha **a sua própria sessão**, que nasce com ela; e a tela
da atividade divide ao meio — o chat da atividade à esquerda e, à direita, a **Linha de passos** (a direção visual de setembro), que
substitui a Frequência e a Rota.

| # | Decisão | Por quê |
|---|---|---|
| R1 | **A sessão principal** (`mikoshi-conversa@principal`): Claude Code puro rodando em `/home/jean`, com raízes extras em todas as pastas de projeto, `~/claude`, `~/atividades`, `~/backlog`, `~/regua` e `~/mikoshi-ponte`. Uma conversa só, por dias; memória em `~/claude/principal/`. | É "a mesma conversa" em qualquer tela. |
| R2 | **Etiqueta de contexto**: a web manda cada mensagem com `{tela: 'home'\|'projeto', apelido?}`; a ponte a põe na frente do texto que o Claude lê (`[Você está na tela do projeto REIN — /home/jean/projetos/rein]`) e a grava no evento `texto` do Jean (`contexto`), que a web mostra como uma etiqueta discreta. A autonomia (G.22) é a do projeto da etiqueta; na home, `perguntar`. | O Claude sabe onde o Jean está sem o Jean dizer. |
| R3 | **O que a principal faz nos repositórios**: pode escrever, pelo cartão, mas o acréscimo do prompt fixa o critério do Jean — *o que é trabalho de entrega vira atividade pela "Nova atividade"; o que é ajuste ou melhoria que estamos discutindo ela faz direto, numa branch `conversa/<assunto>`*. Ela sempre diz qual dos dois é antes de mexer. | "Certas coisas são atividades, certas coisas são ajustes que nós estamos discutindo." |
| R4 | **A sessão da atividade** (`mikoshi-conversa@ca-<slug>`): nasce quando a atividade nasce — o servidor da web sobe a unidade ao aceitar o pedido da "Nova atividade" e enfileira a primeira mensagem com o pedido e a pasta da atividade. Roda na pasta do projeto, com raízes extras na pasta da atividade e em `~/claude/<apelido>/atividades/<slug>/`. Escreve livremente na pasta da atividade e na dela; mexer nos repositórios enquanto a atividade corre é cartão com aviso ("o techlead está nesta branch"). Não é a Arquiteta e não responde os gates. Fechada a atividade, a sessão para e fica guardada. | Toda atividade começa do mesmo jeito; o chat dela já a conhece desde o pedido. |
| R5 | **A tela da atividade**: 50/50 — à esquerda o chat da atividade (a mesma tela da Conversa); à direita a Linha de passos: uma linha por perna ou fase (número, nome, agente, estado, última ação, tempo, custo); clicar expande e mostra o que a Frequência mostrava daquele trecho, mais o teste decidido, o diff (`ver diff`) e a verificação. Plano, triagens, revisão, QA e fechamento são linhas do mesmo tipo. O pedido da Arquiteta fica no alto da coluna da direita; a gaveta continua para os documentos. | A Frequência corrida não cabia ao lado de um chat. |
| R6 | **A home e a página do projeto** (revisto em 31/10 à tarde, pedido do Jean: "não é para ser lateral"): o chat é a **metade esquerda de toda tela** — home, projeto e atividade —, como a tela da atividade já era; a direita é o conteúdo da tela (a home, a Visão geral do projeto, a Linha de passos na atividade). Sem painel recolhível. Até a manhã de 31/10 era um painel à direita, recolhível pela tecla `]`. | Uma tela só, igual em toda parte. |
| R7 | **A Conversa por projeto** (aba `/p/<a>/conversa`, de 31/10) deixa de existir: o módulo e a unidade são os mesmos, com `tipo`; as sessões de projeto já abertas ficam guardadas em `~/mikoshi-ponte/conversas/<apelido>/historico/`. | Uma sessão principal basta. |

**R-ponte — feita em 31/10 (lab 47/47, sem prova na VPS ainda).** `conversa-projeto.mjs` resolve a identidade pela chave (`resolverIdentidade`): `principal` roda em `/home/jean` com raízes em todas as pastas de `projetos.json`, `~/mikoshi-web` e as comuns, casa `~/claude/principal`; `ca-<slug>` lê `~/atividades/<slug>/atividade.json` (ou `~/backlog`), roda na pasta do projeto da atividade, com a pasta da atividade e `~/claude/<apelido>/atividades/<slug>` como raízes; o apelido de projeto segue como antes. A linha da fila aceita `contexto` (`{tela, apelido?, slug?}`): a etiqueta vai na frente do que o Claude lê, o evento `texto` do Jean guarda o texto limpo e o `contexto`, e a autonomia da principal é a do projeto da etiqueta (`perguntar` na home). `conversa-aberta` ganha `tipo` (e `slug`/`titulo` na atividade). A unidade é a mesma (`mikoshi-conversa@principal`, `mikoshi-conversa@ca-<slug>`); `main()` recusa chaves fora de `[a-z0-9._-]`. O que falta da R4 é da web: subir a unidade e enfileirar a primeira mensagem ao aceitar a "Nova atividade", e parar ao fechar.

**R-web-1 — feita em 31/10 na mikoshi-web (testes 322/322, provada no PC em fixtures; sem implantação ainda).** As rotas viraram `/api/conversas/<chave>[/historico|eventos|mensagem|responder|parar|nova|modelo]` (a chave é `principal`, `ca-<slug>` ou um apelido; o estado traz `tipo`, `apelido` e `slug`); a mensagem aceita `{texto, contexto}` e grava o contexto na linha da fila (torto é 400). A web ganhou o `PainelPrincipal`: a sessão principal à direita na home e nas telas do projeto (Visão geral, nova, configuração), recolhível pela tecla `]` e com a largura arrastável e lembrada; cada mensagem vai com a etiqueta da tela, a caixa diz "vai com a etiqueta …" e a Frequência mostra a etiqueta na fala do Jean. A `Conversa` virou uma coluna reutilizável (faixa curta com estado, custo de hoje, modelo, Parar e Nova), que a tela da atividade vai usar. A aba e a rota `/p/<a>/conversa` saíram (R7), e `ResumoProjeto.conversa` também. Com o painel aberto, a ficha do projeto passa ao molde estreito (números embaixo do título).

**R-web-2 — feita em 31/10 na mikoshi-web (testes 327/327, provada no PC em fixtures; sem implantação ainda).** A tela da atividade é meio a meio: à esquerda a Conversa da atividade (chave `ca-<slug>`, a mesma coluna do painel), à direita a **Linha de passos** (`compartilhado/passos.ts` + `web/src/LinhaDePassos.tsx`): o status da atividade, o aviso do pedido que espera o Jean no topo, e uma linha por perna e uma por fase — número, nome, quem, estado, última ação, tempo e custo; abrir mostra as linhas da Frequência daquele trecho, o teste decidido, o `ver diff` e a verificação; a linha em curso abre sozinha. A Frequência inteira, a Rota, o filtro por fase e o "só marcos/tudo" saíram da tela (a gaveta fica). No servidor, ao aceitar a "Nova atividade" (não em rodada de teste) a web grava a primeira mensagem — o pedido como entrou e a pasta — na fila de `ca-<slug>` e sobe `mikoshi-conversa@ca-<slug>`; uma varredura a cada 5 min para a unidade das atividades que já estão no backlog (uma mensagem nova a sobe de novo).

**O que falta (R-prova, só com o "Liberado" do Jean):** implantar a ponte pela receita no clone da VPS (`git pull` antes) e a web pelo `scripts/implantar.sh`; criar `~/claude/principal/`; a primeira mensagem na home sobe `mikoshi-conversa@principal`; abrir uma atividade real e ver a conversa dela nascer; as unidades `mikoshi-conversa@laboratorio|rein|mikoshi` (a conversa por projeto) podem ser paradas — a ponte ainda as serve, mas a tela não as abre mais.

**R-prova — feita em 31/10 (02:50, com o "Liberado" do Jean).** Ponte implantada pela receita no clone da VPS (COMMIT 4a7f34e, md5 igual, backup `backup-2026-10-31-0249-local`) e web pelo `scripts/implantar.sh` (ativa). A **principal** respondeu da home ("Você está na HOME… os projetos que eu enxergo: ctrle2, dkt, laboratorio, Pessoal, REIN, vps-teste, Mikoshi", leu duas pastas com `ls`; US$ 0,29, 10 s) e, com a etiqueta da REIN, disse a última atividade fechada da REIN sem que a mensagem a nomeasse (US$ 0,35, 5 s); o transcrito guarda o `contexto` nas falas do Jean e `GET /api/conversas/principal` diz `tipo principal`, viva, com sessão. A **conversa da atividade** `ca-rein-2026-10-30-feche-a-integracao…` abriu com `tipo atividade` na pasta da REIN, leu JUIZ.md, QA.md e pendencias.json, pediu cartão para um `python3` (permitido) e resumiu o que a atividade entregou e o que ficou pendente (US$ 0,50, 29 s, 7 turnos); a rota diz `tipo atividade`, `apelido rein`. O que a prova não cobriu: o nascimento pelo clique na "Nova atividade" (a chave de escrita da web só existe no navegador do Jean; o servidor está coberto por teste) e a varredura real das conversas de atividades fechadas (a cada 5 min). Ajuste que saiu da prova: o acréscimo da conversa de atividade diz quando ela JÁ FECHOU (backlog), em vez de "está correndo". As unidades `mikoshi-conversa@laboratorio|rein|mikoshi` (conversa por projeto) seguem de pé e ociosas: parar é do Jean.

**31/10 à tarde (mikoshi-web, sem implantar):** o painel lateral virou a metade esquerda de toda tela (R6 revisto); `PainelPrincipal.tsx` saiu. O clique real na "Nova atividade" foi provado pelo Jean às 03:06 (atividade `laboratorio-2026-10-31-teste`: a conversa nasceu no mesmo segundo, leu a pasta e explicou; a PO fechou como respondida), e a varredura parou a conversa da REIN fechada às 02:54. A primeira frase do Claude saiu em inglês: o acréscimo passou a exigir PT-BR também antes das ferramentas (820eb63, implantação pendente).

**O chat reformado (31/10, mikoshi-web + ponte, sem implantar).** Pedido do Jean: o estado, o custo de hoje, o modelo e o Nova saem do topo e vão para um rodapé de uma linha; a caixa ganha borda; o chat aceita anexos; as mensagens ganham copiar e a hora embaixo, a do Claude à esquerda e a do Jean à direita. Anexos: o print colado vira anexo; o texto colado com mais de 300 caracteres ou 4 linhas também (Ctrl+Shift+V cola o texto por extenso na caixa); arrastar o arquivo ou o botão Anexar também valem; até 8 por mensagem, 10 MB cada (png, jpg, gif, webp, txt, md, json, csv, pdf). O navegador entrega o arquivo cru na hora (`POST /api/conversas/<chave>/anexos?nome=`), a web o guarda em `conversas/<chave>/anexos/` conferindo nome, extensão pelo tipo e assinatura, e a mensagem leva só os ids; a linha da fila ganha `anexos: [{nome, tipo, tamanho, arquivo}]`. Na ponte, a imagem vai ao Claude como bloco de imagem, o texto por extenso dentro de `<anexo>` (até 100 mil caracteres) e o resto (pdf) como caminho para o Read; o evento `texto` do Jean leva os anexos e a Frequência os mostra (miniatura que abre inteira). Só o print, sem texto, vale uma mensagem.

**Etapas**: R-ponte (tipos `principal` e `atividade`, etiqueta, nascimento com a atividade, lab); R-web-1 (painel do chat principal na home e no projeto, etiqueta, `ResumoProjeto.conversa` → estado da principal); R-web-2 (a tela da atividade dividida e a Linha de passos, com o chat da atividade); R-prova (uma atividade real nascendo com o chat; a principal na home e no projeto). Três a quatro dias.
