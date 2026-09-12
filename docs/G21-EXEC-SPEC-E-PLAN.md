# G.21 — `/exec-spec` e `/exec-plan`: entregar à Arquiteta um SPEC ou um PLAN já aprovado

**Pedido do Jean (2026-09-12):** "criar dois novos comandos. `/exec-spec` — onde eu já passo um SPEC.md já aprovado, a Mikoshi passa para a Arquiteta, cria a atividade e segue a metodologia daí em diante. `/exec-plan` — onde eu já passo um PLAN.md já aprovado, a Mikoshi passa para a Arquiteta, cria a atividade e segue a metodologia daí em diante. Do meu lado, preciso do padrão que um SPEC e PLAN bem montado precisam obedecer."

O padrão para o Jean está em `docs/PADRAO-SPEC-E-PLAN.md` — é o documento que ele segue, e é também a especificação dos parsers daqui.

## 1. O desenho

### 1.1 Sintaxe e entrada

- `/exec-spec [projeto]` e `/exec-plan [projeto]`, no começo da mensagem. O documento vem de UMA de duas formas: (a) anexo `.md`/`.txt` pelo clipe (`Anexo` com `mime` `text/markdown`/`text/plain`, base64 → utf-8); (b) o texto da mensagem depois da primeira linha (o Jean cola o markdown embaixo do comando). Se vierem os dois, o anexo vence. Sem nenhum → `nota` "cole o SPEC.md abaixo do comando ou anexe o arquivo".
- Projeto obrigatório: apelido explícito na primeira linha; senão a inferência do §4 do G.20 (assunto em foco quando é projeto → única atividade viva → único projeto remoto); sem como inferir → `nota` "diga o projeto: /exec-spec dkt …". Projeto local → `nota` (a Arquiteta mora na VPS).
- `interpretarComando` (`comandosDeBarra.ts`) ganha os dois nomes; o texto do documento é o resto da mensagem depois da primeira linha (`documentoInline`).

### 1.2 Os parsers (puros, testados — `src/main/documentosAprovados.ts`)

- `interpretarSpecAprovada(md)` → `{ ok: true, titulo, objetivo, corpo, ambiente?, branch? } | { ok: false, faltas: string[] }`. `titulo` = primeira linha `# `; `objetivo` = texto de `## Objetivo`; `corpo` = o markdown inteiro a partir da primeira seção (o que vai para o `SPEC.md` via `registrar_atividade`); `ambiente`/`branch` de `## Ambiente` (`ambiente: x` / `branch: y`). Faltas: sem título, sem objetivo, sem `## Como saber que ficou certo`, ou com uma seção cujo título contenha "pergunta" e "aberta".
- `interpretarPlanoAprovado(md)` → `{ ok: true, spec: <o mesmo objeto acima, lido de "## SPEC" com os `###`>, fases: Array<{ nome, instrucao, teste, depende: number[] }>, testeFinal, criteriosAceite } | { ok: false, faltas }`. Fases: itens `N. **nome**` sob `## Fases`, cada um com `- instrução:`/`- instrucao:`, `- teste:`, `- depende de:` (`nada`/vazio → `[]`; números separados por vírgula/espaço). Faltas: nenhuma fase; fase sem um dos três campos; `instrucao`/`teste` com menos de 10 chars; `depende` com número ≥ o da própria fase ou inexistente; `## Teste final`/`## Critérios de aceite` ausentes ou com marcador de indefinição (mesma regra de `ehMarcadorDeIndefinicao` em `arquiteta.ts` — duplique a lista de marcadores aqui, com comentário apontando a fonte).
- Os erros são frases em PT-BR prontas para a `nota` ("fase 3 sem `teste`", "`depende de` da fase 2 aponta para a fase 5, que vem depois").

### 1.3 O main entrega

- `trabalho.entregarAArquiteta(projeto, pedido, modelo, respostaPrevia, mensagemDoJean, extra?)` ganha um parâmetro opcional `extra: { modo: 'exec-spec' | 'exec-plan'; documento: { titulo, objetivo, corpo, ambiente?, branch? }; fases?: [...]; testeFinal?; criteriosAceite? }` que entra na abertura (`cmd: 'iniciar'`) como `modo`, `documentoBase64` (JSON) e, no `exec-plan`, `planoBase64` (JSON com fases/testeFinal/criteriosAceite). `pedido` = "Atividade entregue pronta pelo Jean via /exec-spec: <título>" (é o que aparece no espelho/linha do tempo); `mensagemDoJean` = a primeira linha da mensagem dele.
- `/exec-plan`: `respostaPrevia = { tipo: 'gate-plano', texto: 'Plano aprovado pelo Jean antes de começar (/exec-plan).', aprovado: true }` — o mecanismo que já existe para a sessão relançada: a Arquiteta chama `aprovar_plano` como manda a metodologia e a chamada volta aprovada na hora; o PLAN.md ganha a seção de decisões como sempre.
- Recusas continuam as de hoje: já há uma atividade viva ou a Arquiteta trabalhando no projeto → `nota` com a mensagem do erro.
- No chat: `nota` `↳ entregue à Arquiteta: <título> (<apelido>)`; o card FASES pega a atividade pelo caminho normal. A Mikoshi fica sabendo pelo mesmo `ultimaConsulta`-like: `[o Jean entregou à Arquiteta do <apelido> uma SPEC/um PLAN pronto: «título»]` no próximo turno. Sem voz.

### 1.4 A ponte (`ponte/ponte-arquiteta.mjs`)

- `iniciar` com `modo: 'exec-spec' | 'exec-plan'` lê `documentoBase64`/`planoBase64` e passa a `main({..., modo, documento, plano})`.
- `BLOCO_EXEC_SPEC` no fim do `systemPrompt`: "O Jean entregou uma SPEC PRONTA E APROVADA (abaixo, em JSON). NÃO interrogue, NÃO reescreva e NÃO resuma a SPEC: chame `iniciar_atividade` com este `titulo` e este `objetivo` (e `ambiente`/`branch` se vierem), depois `registrar_atividade` com seção `SPEC` e o `corpo` LITERAL. Daí em diante siga o item 2 da metodologia: discovery na `.IA` e no código, `definir_fases`, `aprovar_plano` — o gate do plano continua sendo dele." + o JSON.
- `BLOCO_EXEC_PLAN`: o mesmo começo, mais: "e chame `definir_fases` com EXATAMENTE estas fases, `teste_final` e `criterios_aceite` (JSON abaixo), sem acrescentar, tirar ou reescrever. Depois chame `aprovar_plano` normalmente — a resposta do Jean já está registrada e volta aprovada na hora; no campo `decisoes` escreva 'nenhuma: SPEC e plano vieram prontos do Jean'. Daí em diante, execução, review e conclusão como sempre." + os dois JSONs.
- Nada muda nas ferramentas permitidas (modo normal completo). `maxTurns` de sempre.

### 1.5 Tela

- `comandos.ts`: `exec-spec` ("entrega à Arquiteta um SPEC.md pronto — anexe ou cole abaixo") e `exec-plan` ("entrega à Arquiteta um PLAN.md pronto, com a SPEC dentro — o gate já nasce aprovado"); nível de apelidos como no `/arquiteta`.
- O campo aceita colar markdown com várias linhas abaixo do comando (Shift+Enter já quebra linha; o menu fecha quando o cursor sai da primeira linha).
- O anexo `.md` já entra pelo clipe (G.13 §10); a ficha aparece como hoje.

### 1.6 Contrato (`types.ts`)

Nada novo: `chat:send` já leva `texto` + `anexos`; a resposta é `nota` e o fluxo normal de atividade. `ItemDeHistorico` não muda.

## 2. Execução (Sonnet)

- **Agente M (main + ponte):** `src/main/documentosAprovados.ts` (novo, puro), `comandosDeBarra.ts`, `trabalho.ts` (`entregarAArquiteta` com `extra`), `index.ts` (o caminho dos dois comandos em `chat:send`, decodificação do anexo, `nota`s, contexto do próximo turno), `ponte/ponte-arquiteta.mjs` (os dois modos), `scripts/testar-documentos-aprovados.mjs` (novo: os dois parsers com o exemplo do `PADRAO-SPEC-E-PLAN.md` §4 e casos de falta), `testar-comandos-de-barra.mjs`, `testar-poda-arquiteta.mjs` (os dois modos), `package.json` (`test:documentos-aprovados`).
- **Agente R (tela):** `components/comandos.ts` (+ teste), `App.tsx` (menu com 3 comandos; fechar o menu ao sair da primeira linha), `DESIGN.md` (Menu de Comandos: os três), captura do menu com três itens.
- A ponte muda → deploy na VPS com o ok do Jean.

## 3. Status

**main:** Feito (Sonnet, 2026-09-12), §1.1–§1.4 — não testado no app pelo Jean ainda.

`src/main/documentosAprovados.ts` (novo, puro): `interpretarSpecAprovada`/`interpretarPlanoAprovado` — divide o markdown por NÍVEL exato de cabeçalho (`dividirPorNivel`, uma regex por nível: `^##\s+` nunca casa com `### ...` porque o caractere depois dos dois `#` é outro `#`, não espaço — resolve `## SPEC`/`### Objetivo` sem dois parsers), tolerante a CRLF (`.replace(/\r\n/g, '\n')` logo na entrada) e a título de seção sem acento (`normalizarChave`, NFD + strip diacríticos). `## Ambiente (opcional)` precisou de `acharSecaoAmbiente` (match por `startsWith`, não igualdade — o "(opcional)" no próprio cabeçalho quebrava o match exato; achado pelo teste seco, caso 3). Cada fase é `N. **nome**` com `- instrução:`/`- instrucao:`/`- teste:`/`- depende de:` (linhas de continuação entram no mesmo campo até o próximo rótulo). `ehMarcadorDeIndefinicao` duplicada de `src/main/atividades.ts` (comentário aponta a fonte — este módulo não importa SDK/zod).

`src/main/comandosDeBarra.ts`: `ComandoInterpretado` ganha `{ tipo: 'exec', comando: 'exec-spec' | 'exec-plan', apelido: string | null, documentoInline: string, motivoSemProjeto?: string }`. `interpretarComandoExec` NÃO reusa o `resto` calculado para `/arquiteta` (que trata qualquer espaço, inclusive quebra de linha, como separador) — a quebra de linha é a fronteira entre "apelido" (primeira linha) e `documentoInline` (tudo a partir da segunda). `motivoSemProjeto` volta a existir só para estes dois comandos (G.21 §1.1); `/arquiteta` continua sem ele (G.20 §7, modo geral).

`src/main/trabalho.ts`: `entregarAArquiteta` ganha o 6º parâmetro opcional `extra?: { modo, documento, fases?, testeFinal?, criteriosAceite? }`, ADITIVO — a abertura só ganha `modo`/`documentoBase64`/`planoBase64` (JSON em base64) quando `extra` existe; quem não passa (o hand-off de sempre, o relançamento de sessão morta) fica com a abertura idêntica a antes.

`ponte/ponte-arquiteta.mjs`: `msg.modo` aceita `'exec-spec'`/`'exec-plan'` além de `'consulta'`; `documentoBase64`/`planoBase64` decodificados (`deJson64`, `null` se ausente/corrompido) e passados a `main({ documento, plano })`. `blocoExecSpec(documento)`/`blocoExecPlan(documento, plano)` (exportadas) montam o texto fixo + o(s) JSON(s) via `JSON.stringify(..., null, 2)`, somados ao `systemPrompt` quando `modo` é exec-spec/exec-plan. `ferramentasPermitidas`/`disallowedTools`/`maxTurns` NÃO mudam para os dois modos novos (só `modo === 'consulta'` tem a régua mais apertada) — confirmado pelo teste (caso 9: `allowedTools.length === 17`, `disallowedTools` só os subagentes, `maxTurns === undefined`). `respostaPrevia`/`perguntar()` não foram tocados — o `extra.modo === 'exec-plan'` de `trabalho.ts` já manda `respostaPrevia: { tipo: 'gate-plano', aprovado: true }` na MESMA abertura, e o consumo por tipo em `perguntar()` (já existente, 8.7a) resolve o gate na primeira chamada de `aprovar_plano` sem mudança nenhuma na ponte.

`src/main/index.ts`: `'chat:send'`, dentro do `if (comando)`, ganhou o ramo `comando.tipo === 'exec'` (antes do ramo `/arquiteta`, que só tratava `'desconhecido'`/`'arquiteta'`) — apelido nulo → `nota` "diga o projeto: /exec-spec dkt …"; apelido desconhecido → `nota` "projeto desconhecido"; documento = primeiro anexo com `mime` `text/markdown`/`text/plain` (ou extensão `.md`/`.txt` quando o mime não ajuda) decodificado de base64, OU `comando.documentoInline` (o anexo vence); nenhum dos dois → `nota` "cole o SPEC.md/PLAN.md abaixo do comando ou anexe o arquivo"; falta no parser → UMA `nota` com a lista (uma linha por falta, prefixo `-`); ok → `trabalho.entregarAArquiteta(projetoExec, pedido, undefined, respostaPrevia?, primeiraLinha, extra)` (`respostaPrevia` só no exec-plan); sucesso → `nota` `↳ entregue à Arquiteta: <título> (<apelido>)` + `ultimaEntregaExec` (uso único, mesmo molde de `ultimaConsulta`, consumido em `linhaDeContexto()` no turno seguinte: `[o Jean entregou à Arquiteta do <apelido> uma SPEC/um PLAN pronto: «título»]`); erro da entrega → `nota` com `err.message`. Sem voz nos dois casos.

Verificações: `npm run typecheck` (zero erro), `npx electron-vite build` OK, `test:documentos-aprovados` (novo, 15 casos incluindo o exemplo do `PADRAO-SPEC-E-PLAN.md` §4 com CRLF), `test:comandos-de-barra` (+5 casos, 15–19), `test:poda-arquiteta` (+1 caso, 9 — `blocoExecSpec`/`blocoExecPlan` isoladas e `main({ modo: 'exec-plan' })` de ponta a ponta), `test:permitidas`, `test:atividades-vivas`, `test:validar-fluxo` — todos verdes. `eslint` nos arquivos tocados: zero erro NOVO (`documentosAprovados.ts`/`ponte-arquiteta.mjs`/os três scripts de teste tocados: zero erro; `comandosDeBarra.ts`: zero erro; `trabalho.ts`/`index.ts`: só avisos `prettier/prettier` de CRLF, mesmo padrão do resto do repo; `testar-poda-arquiteta.mjs` mantém o único erro pré-existente, `esperarAte` não usada, confirmado idêntico comparando com o HEAD via `git show HEAD:<arquivo> | npx eslint --stdin`).

Não fiz: não toquei `src/shared/types.ts` (nada mudou no contrato — confirmado, `Anexo`/`ItemDeHistorico` já serviam). Não mexi na tela (§1.5, território do Agente R — `components/comandos.ts`, `App.tsx`, `DESIGN.md`). Não testei no app — falta o Jean rodar `/exec-spec`/`/exec-plan` de verdade.

**A ponte mudou — precisa de deploy na VPS.**

tela: feito. `comandos.ts` ganhou `exec-spec`/`exec-plan` em `COMANDOS` (mesmo nível de apelido do `/arquiteta` — o filtro em `sugestoes` já era genérico por nome, nada mudou lá) e a regra da primeira linha (`sugestoes` devolve `null`, incondicional, quando o rascunho tem `\n` — cobre o caso de colar o SPEC/PLAN markdown abaixo do comando; não precisou mexer em `App.tsx`, o `definirRascunho`/`onKeyDown` existentes já reagem ao `null`). `scripts/testar-comandos.mjs`: casos novos para os dois comandos, o filtro por prefixo (`/e`, `/ex`, `/a`) e a quebra de linha — `node scripts/testar-comandos.mjs` passa (todos os `✓`). `DESIGN.md` "### Menu de Comandos" descreve os três comandos e a regra da primeira linha. Captura (`capturar-g20d.cjs`, sem mudança — o crop já é dinâmico pelo `getBoundingClientRect` do popover): a foto `g20d-menu-comando` mostra os três itens sem corte nem scroll. `npm run typecheck`, `npx electron-vite build`, `npm run test:contraste` (25/25) e `npx eslint` nos arquivos tocados — zero erros/avisos.
