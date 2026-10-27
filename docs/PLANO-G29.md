# Plano técnico do G.29 — os agentes da atividade

> 2026-10-27. Como implementar `G29-AGENTES-DA-ATIVIDADE.md` no código que existe, sem tocar na VPS: tudo nasce no repositório (branch `g29-agentes`), provado por testes secos no PC e por uma simulação local que a plataforma web mostra. A implantação na VPS é um passo à parte, depois, com o ok do Jean. Base: os três mapas de leitura de 27/10 (Arquiteta, ponte, web), guardados fora do repositório.

## 0. O que os mapas mudaram no desenho

1. **A sessão da Arquiteta vive na ponte, não em `arquiteta.ts`.** `ponte-arquiteta.mjs` (`main`, :1558-2324) compõe o system prompt, escolhe as ferramentas permitidas e o modelo, e roda um laço de "pernas": cada perna é um `query()`; hoje a perna troca quando o gate do plano aprova (Opus → Sonnet, `resume` da mesma sessão) ou quando uma atividade fecha e outra abre (sessão nova). `arquiteta.ts` é só o servidor MCP (`criarFerramentasArquiteta`, :5285). **Logo, um agente é uma perna com contrato, lista de ferramentas e modelo próprios.** Não há processo novo, tmux novo nem lançador novo; a web, o vigia e o `rodar-arquiteta.sh` continuam iguais.
2. **O executor, o revisor e o observador já são processos filhos com contexto fresco** (`rodarExecutor` → `node ponte-trabalho.mjs`). O dev é o executor de hoje; muda só o pacote de entrada.
3. **O review parcial em fundo está desligado** (`REVIEW_POR_FASE = false`). Os achados vêm do review final e dos resumos dos devs. `fases/achados.jsonl` existe no código mas fica vazio; passa a ser a fila da triagem.
4. **Não se refatora `arquiteta.ts` agora.** O código novo nasce em módulos próprios (`src/main/agentes/*.ts`, cada um abaixo de 800 linhas) e entra em `arquiteta.ts` por fiação mínima. Partir o arquivo de 9 mil linhas é uma atividade à parte, depois, com a suíte verde antes e depois.
5. **Defeito achado no mapa, a corrigir na onda 1:** com o fundo desligado, `fasesDesdeUltimoFinal` fica vazio e o 2º review final da mesma atividade vira "síntese" sem leitura (`podeSintetizarFinal`, `arquiteta.ts:3514`, `:7357-7381`), inclusive depois de `reabrir_fase`. A síntese só vale se nenhuma fase mudou desde o último final, medido em `fases[].tentativa`/`ok`, não na fila do fundo.

## 1. A máquina de papéis (o coração da mudança)

A ponte ganha `papelAtual(atividade, perfil)`, derivado do estado em disco, nunca de argumento de linha de comando (a web e o vigia relançam sem saber de papéis):

| Estado em `atividade.json` | Papel | Modelo | Contrato | Ferramentas |
|---|---|---|---|---|
| sem atividade, `recebida`, `registrada`, `spec` (com PO) | **po** | Opus | `## Contrato da PO` | lista PO |
| sem atividade, `recebida`, `registrada`, `spec` (sem PO: `gateUnico`, ou tipo sem desenvolvimento) | **arquiteta** | Opus | `## Contrato da arquiteta` | lista Arquiteta-plano + iniciar/registrar SPEC |
| `plano`, `aguardando-ok` | **arquiteta** | Opus | `## Contrato da arquiteta` | lista Arquiteta-plano |
| `executando` | **techlead** | Sonnet (`MIKOSHI_ARQUITETA_MODELO_EXECUCAO`) | `## Contrato do techlead` | lista techlead |
| `executando` com `triagem.json` aberta | **arquiteta** (perna de triagem) | Opus | `## Contrato da arquiteta` | lista Arquiteta-triagem |
| `qa` | **qa** | Sonnet | `## Contrato da QA` | lista QA |
| `revisao`, `aguardando-merge` | **arquiteta** | Opus | `## Contrato da arquiteta` | lista Arquiteta-fechamento |
| `consulta`, `exec-spec`, `exec-plan` (modo) | como hoje | como hoje | como hoje | como hoje |

**Sem PO** quando `gateUnico(perfil)` é verdadeiro (tipo diferente de desenvolvimento, ou desenvolvimento de porte pequeno) e, por consequência, quando o tipo é o que a decisão 3 chama de "sem desenvolvimento": a Arquiteta escreve SPEC e plano num ok só, como hoje, abrindo subagente (`observar_projeto`) e respondendo. O perfil só existe depois de `iniciar_atividade`; até lá, quem abre é a **PO** no caminho normal (ela declara tipo e porte em `iniciar_atividade`, e se o perfil dispensar a PO, a própria ferramenta responde "este caminho é da Arquiteta" e a ponte troca a perna).

**Troca de perna.** Hoje `enviar()` dispara a troca ao ver `resposta gate-plano aprovado`. Passa a existir um único ponto, `decidirPerna(eventoOuEstado)`, que lê `atividade.json` depois de cada ferramenta que muda estado (`aprovar_spec`, `aprovar_plano`, `entregar_para_qa`, `entregar_veredito_qa`, `pedir_triagem`, `responder_triagem`, `concluir_atividade`) e, se o papel mudou: `interrupt()`, evento `agente` (`{papel, modelo, motivo}`), perna nova. **Papel novo = sessão nova** (sem `resume`), com prompt de abertura curto apontando para os arquivos (`promptDeAbertura(papel)`). **Mesmo papel depois de interrupção** (pergunta ao Jean respondida, triagem respondida, relançamento pela web ou vigia) = `resume` do `sessionId` daquele papel, gravado em `atividade.json.sessoes[papel]`.

**A perna de triagem** interrompe a do techlead, abre a Arquiteta numa sessão nova (Opus) só com as ferramentas de triagem, e ao `responder_triagem` volta ao techlead por `resume` com a resposta no prompt. O techlead nunca vê o raciocínio da Arquiteta; vê a decisão em `triagem.json`.

**Custo por papel.** `enviar` já soma a condução por mensagem; passa a somar por papel (`custoPorPapelUsd: {po, arquiteta, techlead, qa}`) e `ator` nos eventos vira o papel (`po|arquiteta|techlead|executor|revisor|observador|qa|jean`). `executor` fica (é o dev; a web já o conhece).

## 2. Os estados e os campos novos (`src/main/atividades.ts`)

```
registrada | recebida | spec | plano | aguardando-ok | executando | qa | revisao | aguardando-merge | concluida | cancelada
```

- `spec → plano`: `aprovarSpec` (só quando há PO; sem PO, continua `spec` até `definirFases` como hoje).
- `plano → aguardando-ok`: `definirFases`. `aguardando-ok → executando`: `aprovarPlano`.
- `executando → qa`: `entregarParaQa` (todas as fases `ok`, `plano.qa === true`). `executando → revisao`: idem com `plano.qa === false`.
- `qa → revisao`: veredito aprovado. `qa → executando`: veredito reprovado (fases de correção com `origem: 'qa'`).
- `revisao → executando`: Arquiteta acrescenta fase de correção (`origem: 'review'`) depois do review final. `revisao → aguardando-merge`: `concluir_atividade` quando há gate de merge (hoje o estado durante o gate não é gravado; passa a ser). `aguardando-merge → concluida`.
- Atividade antiga (backlog) ou em curso sem os campos novos: tudo continua lendo como hoje; `agente` ausente é "arquiteta".

Campos novos em `Atividade`: `agente` (papel com a bola), `sessoes: Partial<Record<Papel, string>>`, `custoPorPapelUsd`, `qa: { exigida: boolean, motivo?: string, rodada: number }`, `triagens: number`, `pendencias: Pendencia[]` (espelho de `pendencias.json`). Em `Fase`: `origem?: 'plano' | 'qa' | 'review' | 'triagem'` (a web já tipa `origem`), `comoProvar?: string`.

## 3. Os arquivos de passagem (formatos fixados aqui, para a web e a ponte andarem em paralelo)

### `spec.json` (escrito por `aprovar_spec`, lido por todos)
```json
{ "tipo": "desenvolvimento", "porte": "medio", "objetivo": "…",
  "dentro": ["…"], "fora": ["…"],
  "criterios": [{ "id": "C1", "texto": "quando X, Y", "provaPor": "tela|api|codigo" }],
  "contrato": { "muda": false }, "decidiSozinha": [{ "tema": "…", "decisao": "…", "porque": "…" }],
  "aprovadaEm": "ISO" }
```
`provaPor` é obrigatório por critério quando há PO; sem PO, a ferramenta infere `codigo` e avisa. Os `criterios` continuam também em `atividade.json.criterios` (a web lê de lá).

### `plano.json` (escrito por `definir_fases`/`acrescentar_fase`)
```json
{ "fases": [{ "numero": 1, "nome": "…", "atende": ["C1"], "depende": [], "teste": "…", "origem": "plano", "comoProvar": "…" }],
  "escopoDeTeste": "…", "qa": { "exigida": true, "motivo": "C1 e C3 se provam por tela" },
  "aprovadoEm": "ISO" }
```
`qa.exigida` é calculada: verdadeiro se algum critério tem `provaPor` tela ou api e o projeto tem host de tela ou API na ficha; a Arquiteta pode forçar `false` com motivo.

### `fases.json`
Não é arquivo novo: é `atividade.json.fases` (status, tentativas, evidência, custo), que a web já lê. Fica.

### `fases/achados.jsonl` (fila da triagem; uma linha por achado)
```json
{ "id": "a-7", "em": "ISO", "origem": "dev|techlead|qa|review", "fase": 4, "nivel": "bloqueia|corrige|endurece|nit", "oQue": "…", "onde": "arquivo:linha", "destino": null }
```
`destino` é preenchido pela Arquiteta: `"fase:9"`, `"pendencia:p-2"`, `"descartado"`.

### `triagem.json` (techlead pergunta, Arquiteta responde, no mesmo arquivo)
```json
{ "id": "t-1", "em": "ISO", "motivo": "…", "fase": 4, "bloqueia": true, "achados": ["a-7"],
  "resposta": { "em": "ISO", "decisao": "fase|pendencia|jean", "fases": [9], "pendencias": ["p-2"], "texto": "…" } }
```
Sem `resposta`, está aberta. Uma por vez.

### `QA.md` + `qa.json` + `provas/qa/`
```json
{ "rodada": 1, "em": "ISO", "veredito": "aprovado|reprovado",
  "criterios": [{ "id": "C1", "resultado": "passou|falhou|nao-testavel-aqui", "prova": "provas/qa/c1/", "como": "…", "oQueVi": "…", "esperava": "…", "porque": "…" }],
  "notas": [{ "nivel": "corrige", "oQue": "…", "onde": "…", "prova": "…" }] }
```

### `pendencias.json` (Arquiteta, no fechamento; também sub-atividades `registrada` em lote)
```json
{ "pendencias": [{ "id": "p-1", "titulo": "…", "motivo": "…", "achados": ["a-7"], "nivel": "corrige", "subAtividade": "slug-ou-null" }] }
```

### Eventos novos no JSONL
`agente` `{papel, modelo, motivo: 'inicio|troca|retomada'}`, `triagem-pedida`, `triagem-respondida`, `qa-veredito` `{veredito, provados, total}`, `pendencias-registradas` `{quantas}`. Todos os eventos passam a carregar `ator` = papel.

## 4. Ferramentas por papel (`src/main/agentes/papeis.ts`)

| Papel | Ferramentas |
|---|---|
| **po** | `estado_da_atividade`, `iniciar_atividade`, `observar_projeto`, `registrar_atividade`, `perguntar_ao_jean`, `aprovar_spec`, `cancelar_atividade` |
| **arquiteta (plano)** | `estado_da_atividade`, `observar_projeto`, `procurar_consumidores`, `consultar_ambiente`, `simular_guarda`, `definir_fases`, `aprovar_plano`, `perguntar_ao_jean`, `registrar_atividade`, `cancelar_atividade`; e, sem PO, também `iniciar_atividade`, `aprovar_spec` |
| **arquiteta (triagem)** | `estado_da_atividade`, `observar_projeto`, `acrescentar_fase`, `perguntar_ao_jean`, `responder_triagem`, `registrar_atividade` |
| **arquiteta (fechamento)** | `estado_da_atividade`, `observar_projeto`, `revisar_mudanca`, `acrescentar_fase` (correção, `so_comentario`, documentação), `registrar_pendencias`, `consolidar`, `corrigir_commit`, `publicar_branch`, `publicar_no_ambiente`, `executar_no_ambiente`, `consultar_ambiente`, `perguntar_ao_jean`, `registrar_atividade`, `concluir_atividade`, `cancelar_atividade`, `vercel_*`, `assumir_atividade` |
| **techlead** | `estado_da_atividade`, `executar_fase`, `executar_fases`, `julgar_fase`, `reabrir_fase`, `registrar_evidencia`, `registrar_achado`, `pedir_triagem`, `entregar_para_qa`, `observar_projeto`, `executar_no_ambiente`, `enviar_ao_ambiente`, `subir_preview`, `simular_guarda`, `registrar_atividade` |
| **qa** | `estado_da_atividade`, `testar_na_tela`, `chamar_api`, `subir_preview`, `consultar_ambiente`, `registrar_atividade`, `entregar_veredito_qa` |
| **dev** (executor, processo filho) | as do SDK sob o envelope, como hoje |

Ferramentas novas (todas em `src/main/agentes/`, registradas em `arquiteta.ts` pela mesma `tool(...)`):
- `julgar_fase({ numero, passou, veredito≤200, achados?: [{nivel, oQue, onde}], ja_existia? })`: substitui `marcar_fase` + `registrar_evidencia` para o techlead. A observação exigida pela trava "não aprova sem ter olhado" é satisfeita pelo pacote que `executar_fase` passa a devolver (abaixo). `passou: false` abre tentativa nova; na terceira falha recusa e manda `pedir_triagem`. Achados vão para `achados.jsonl` com `origem: "techlead"`. `marcar_fase` continua existindo para a Arquiteta sem PO/techlead (modo antigo) e para `exec-*`.
- `executar_fase` passa a devolver, além do resumo do dev e da saída do teste: `git diff --stat` e o snapshot `fases/fase-N.diff` (reaproveitando `aoFaseOk`), e grava `fases/fase-N.resumo.md`. O pacote de entrada do dev ganha o status em JSON (`statusParaODev`: fases ok, o que esta atende, o que não tocar = arquivos das outras fases pendentes) e o smoke já rodado quando o projeto tem `comandoDeFumaca` no `ambientes.json`.
- `registrar_achado({ nivel, oQue, onde, fase? })`: acrescenta linha em `achados.jsonl`, `origem: "techlead"`. `nivel: bloqueia` recusa e manda `pedir_triagem`.
- `pedir_triagem({ motivo≤600, fase?, bloqueia, achados? })`: grava `triagem.json`, evento `triagem-pedida`, devolve "aguarde a decisão". A ponte troca a perna.
- `responder_triagem({ decisao: 'fase'|'pendencia'|'jean', fases?: [...instruções…], pendencias?: [...], texto })`: `fase` chama `acrescentarFases` com `origem: 'triagem'`; `pendencia` grava em `pendencias.json` (sem sub-atividade ainda); `jean` só é aceito depois de `perguntar_ao_jean` na mesma perna. Grava `resposta`, evento `triagem-respondida`; a ponte volta ao techlead.
- `entregar_para_qa()`: exige todas as fases `ok`; estado → `qa` ou `revisao` conforme `plano.qa`; evento.
- `entregar_veredito_qa({ veredito, criterios, notas })`: valida contra `spec.json` (todo critério `tela|api` precisa de resultado); grava `qa.json`, `QA.md`; reprovado → fases de correção, uma por critério falhado, `origem: 'qa'`, estado → `executando`; aprovado → `revisao`. Terceira rodada → recusa e manda a Arquiteta perguntar ao Jean (a ponte abre a perna de fechamento com esse aviso).
- `chamar_api({ metodo, url, cabecalhos?, corpo?, esperar? })`: só hosts da ficha (`navegador.json.hosts` e `ambientes.json`), máscara de segredos igual à do navegador, grava `provas/qa/<n>/requisicao.json` e `resposta.json`, devolve status e corpo mascarado (até 4 mil caracteres).
- `registrar_pendencias({ pendencias: [{ titulo, motivo, achados?, nivel, registrar: boolean }] })`: grava `pendencias.json` e, para as com `registrar: true`, chama `registrarSubAtividade` em lote; evento `pendencias-registradas`; o boletim as lista. Substitui a pergunta "Atacar agora / Parar aqui" durante a execução: ela só existe no fechamento, e a Arquiteta pode usá-la uma vez (como hoje) se quiser que o Jean decida sobre uma pendência `bloqueia`.

Descrições das ferramentas (E2): toda regra operacional que sair do contrato vai para a `description` da ferramenta que a aplica, com a recusa reparadora de hoje.

## 5. Os contratos (`ponte/metodologia.md` + `src/main/metodologia.ts`)

Seções novas no mesmo arquivo (semente; o vivo `/home/jean/metodologia.md` só muda na implantação, com o ok do Jean):

```
## Núcleo (≤ 5.000 caracteres)            — vai para toda sessão de todo papel
## Contrato da PO (≤ 8.000)
## Contrato da arquiteta (≤ 8.000)         — plano, triagem, fechamento; o resto vira descrição de ferramenta
## Contrato do techlead (≤ 8.000)
## Contrato do executor                    — o de hoje + os dois parágrafos A5
## Contrato da QA (≤ 8.000)
## Contrato do revisor                     — o de hoje
### seções situacionais                    — as de hoje, mais `techlead:paralela`, `qa:sem-tela`, `arquiteta:triagem`
```

`carregarContratos` passa a devolver `{ nucleo, po, arquiteta, techlead, executor, qa, revisor, situacionais }`; `comporSystemPrompt(papel)` = núcleo + contrato do papel + bloco do modo + repositórios + contexto do projeto + ficha. O `claude-especialista.md` vai só para o executor. Um teste seco mede os tamanhos e falha acima dos tetos. O contrato de hoje fica guardado como `## Contrato da arquiteta (v1, até 2026-10-27)` fora da carga, para comparação, e some na implantação.

Modelo por papel: `modeloDoPapel(papel, modeloArg)`: po e arquiteta usam `modeloArg` (Opus, ou o capricho do Jean se for acima), techlead e qa usam `MIKOSHI_ARQUITETA_MODELO_EXECUCAO` ou `claude-sonnet-5`. O vigia (`modeloDaRetomada`) e a web (`antesDoGate` em `respostas.ts`) passam a usar a mesma tabela por estado.

## 6. A plataforma web (`mikoshi-web`)

- `EstadoAtividade` ganha `plano | qa | revisao | aguardando-merge`; rótulos em `formatos.ts`; `decidirSinal` (plano e revisao verdes "a Arquiteta planeja/fecha", qa verde "a QA prova"); `ESTADOS_ATIVOS` e a cópia do front; `antesDoGate`; grupos da Visão geral (`qa` e `revisao` são "em execução").
- `Ator` ganha `po | techlead | qa` (e `dev` como sinônimo de `executor` na leitura); `ATOR` e as pistas de CSS; `atorDoEvento` aceita os novos; `Traco` soma por papel; o evento `agente` vira linha de marco ("a bola passou para o techlead").
- Ficha grande: quarto campo "Com quem" lendo `atividade.agente`; title da aba idem.
- Rota: tag de origem na fase (`QA`, `REVIEW`, `TRIAGEM`) ao lado do "+".
- Gaveta: `QA.md`, `qa.json`, `pendencias.json`, `triagem.json` entram em `ORDEM` depois de `REVIEW.md`; `provas/qa/` fica fora (a prova se abre pela `QA.md`).
- Cartão do merge (`PedidoDeMerge`): bloco "QA: N de M critérios provados" lendo `qa.json` pelo endpoint de documentos, com a lista por critério e o link da prova; sem `qa.json`, nada aparece.
- Boletim: bloco "Pendências" lendo `pendencias.json` no `detalhe`; a linha `conclusao` recebe `pendencias` quando a ponte mandar no evento.
- SSE: o tique passa a olhar também o mtime de `qa.json`, `triagem.json` e `pendencias.json`.
- Fixtures: `montar-vivas.mjs` ganha três vivas novas (uma em `qa` com `qa.json` reprovado e fase de correção `origem: qa`; uma em `executando` com `triagem.json` aberta; uma `revisao` com `pendencias.json`); JSONL das vivas ganha `ator` e eventos `agente`. Testes para cada tela acima.

## 7. Ordem de execução, territórios e provas

| Passo | Território | Agente | Prova |
|---|---|---|---|
| 1a | `src/main/atividades.ts`, `src/main/agentes/estado.ts` (novo: transições, arquivos de passagem, esquemas), `scripts/testar-agentes-estado.mjs` | Sonnet | teste seco: transições, formatos, compatibilidade com `atividade.json` antigo |
| 1b | `ponte/metodologia.md`, `src/main/metodologia.ts`, `scripts/testar-metodologia.mjs` | Sonnet | teste seco: seções extraídas, tetos de tamanho, situacionais |
| 1c (depois de 1a e 1b) | `src/main/agentes/papeis.ts`, `techlead.ts`, `qa.ts`, `fechamento.ts` (novos) + fiação em `src/main/arquiteta.ts`; `scripts/testar-agentes-ferramentas.mjs` | Sonnet | teste seco no molde de `testar-gate-spec.mjs` (handlers reais, `ponte-trabalho.mjs` falso) |
| 1d (depois de 1a e 1b) | `ponte/ponte-arquiteta.mjs`, `ponte/vigia.mjs`, `scripts/testar-agentes-pernas.mjs` | Sonnet | teste seco no molde de `testar-sessao-por-atividade.mjs` (`queryFn` dublê por papel) |
| 1e (paralelo a 1c/1d) | `mikoshi-web` (§6) | Sonnet | `npm test`, `npm run typecheck`, fixtures novas |
| 2 (depois de tudo) | `scripts/simular-agentes.mjs` (novo): roda `main()` com `queryFn` roteirizado por papel e `ponte-trabalho.mjs` falso num HOME temporário, produzindo uma atividade completa (PO → gate → plano → gate → techlead → triagem → QA reprova → correção → QA aprova → fechamento → pendências) e o JSONL, para a web mostrar com `MIKOSHI_RAIZ` | Sonnet | a web local abre a atividade simulada e mostra os agentes, a QA e as pendências |
| 3 | correção do que a simulação mostrar; `ponte/mudancas-da-plataforma.md`; roteiro de teste para o Jean | eu | roteiro |

Regras de todos os briefs: sem `git stash`/`checkout`/`restore`/`reset`; para saber se um erro é pré-existente, `git show HEAD:<arquivo> | npx eslint --stdin --stdin-filename <arquivo>`; territórios por arquivo, "Edit cirúrgico, releia antes de cada edição" nos compartilhados; VPS só leitura, e nenhum `scp`/`ssh` de escrita; nunca `npm run dev` do Electron; nenhum commit (os commits são meus, por frente, depois do ok do Jean); prova medida no relatório (saída de teste, nunca "deve funcionar"); PATH do node prefixado no PowerShell.

Compatibilidade obrigatória: `npm run typecheck` verde; os testes secos de hoje que tocam o que mudou (`test:gate-spec`, `test:gate-do-plano`, `test:sessao-por-atividade`, `test:poda-arquiteta`, `test:metodologia`, `test:modelo-por-fase`, `test:review-fundo`, `test:texto-vira-pergunta`, `test:custo-por-atividade`, `test:multi-repo`, `test:contexto-arquiteta`, `test:vigia` na parte pura) continuam verdes ou são ajustados com o motivo no relatório.

## 8. O que fica de fora desta rodada (registrado, não esquecido)

- Implantar na VPS (ponte, metodologia viva, web): passo à parte, com backup e ok do Jean, depois do teste local.
- `fork` da sessão do dev na segunda tentativa: a segunda tentativa continua sessão nova com o modelo um degrau acima, como hoje.
- Partir `arquiteta.ts` em módulos: atividade própria, depois.
- Sandbox de sistema operacional para o executor (feedback §4): pré-requisito da v2 na VPS, fora deste plano.
- A cabine como navegador com janela para a QA: o headless de `testar_na_tela` basta por ora.
- Paralelismo entre repositórios: segue em "depois".
- Medição real contra a P1 da REIN: só depois da implantação.

## 9. Estado em 2026-10-27 (fim do dia)

Feito, na branch `g29-agentes`, sem commit e sem nada na VPS: 1a, 1b, 1c, 1d, 1e e o passo 2 (`npm run simular:agentes`, dois modos). A simulação percorre o fluxo inteiro com as ferramentas reais, 11 pernas e 53 chamadas, sem modelo; a web mostra tudo. Roteiro de teste do Jean em `G29-ROTEIRO-DE-TESTE.md`. As ondas 2 (QA) e 3 (PO) do G29 §9 entraram juntas com a onda 1, porque a máquina de pernas as torna só contrato + lista de ferramentas + estado: o que falta delas é a prova com navegador real e a medição na VPS.

Correções feitas a partir da simulação (passo 3): fase presa depois da triagem (`aguardaTriagem`), `provaPor` no cartão da SPEC, evidência sob o cabeçalho da própria fase no `historico.md`, histórico das rodadas da QA (`qa.rodada-N.json`). Deixado de propósito: `/bin/sh` fixo em `executarBruto` (a VPS é Linux), "Com quem" vazio depois de concluída.

Decisão registrada: fases de correção com `origem: qa` ou `review` não contam no checkpoint de replanejamento (decisão 4 do Jean); as de `origem: triagem` contam, porque são o único caminho sem teto próprio.
