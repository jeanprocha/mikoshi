# Mapa de destino — Ctrle7Mobile

Fonte: `origin/homolog` de `~/projetos/rein/Ctrle7Mobile`, só leitura. Padrão: `docs/PADRAO-IA.md` §2–§7 e §13.
Base da verdade do C7 = `Ctrle7Api/docs/`; aqui, "mover" para `verdade:` é mudar de repositório (Mobile para Api).

## Resumo

**Contagem por destino** (uma linha de tabela com "dividir" conta uma vez em cada destino; por isso o total de ocorrências passa do total de linhas).

| Bloco | Linhas | `verdade:*` | `IA:ARMADILHAS` | `IA:decisoes` | `IA-Api:ARMADILHAS` | `fica` | `historico` | `sai` |
|---|---|---|---|---|---|---|---|---|
| 1. `instalacao.md` (por seção) | 12 | infra 1 | 0 | 0 | 0 | 7 | 0 | 4 |
| 2.1 `.IA/README.md` | 1 | 0 | 0 | 0 | 0 | 1 | 0 | 0 |
| 2.2 `REGRAS-NEGOCIO.md` (por regra) | 26 | produto 16, arquitetura 5, glossário 1 | 3 | 0 | 5 | 0 | 0 | 13 |
| 2.3 `ARMADILHAS.md` (por item) | 25 | 0 | 24 | 0 | 0 | 0 | 0 | 1 |
| 3. ADRs | 46 | decisoes 17, infra 1 | 0 | 19 | 0 | 0 | 6 | 3 |
| 4.1 `README.md` | 8 | integrações 1 | 0 | 0 | 0 | 6 | 0 | 2 |
| 4.2 `CLAUDE.md` | 6 | 0 | 0 | 0 | 0 | 6 | 0 | 0 |
| **Total de ocorrências** | **124 linhas** | **produto 16, arquitetura 5, decisões 17, infra 2, glossário 1, integrações 1** | **27** | **19** | **5** | **20** | **6** | **23** |

- **Para a base da verdade (`Ctrle7Api/docs/`):** 17 ADRs em `decisoes/` (10 `mover` inteiros, 7 `consolidar` com cópias da Api ou do Web), 1 ADR para `infra/`; 16 blocos de regra em `produto/` (execucao-no-campo 9, cobranca-e-pix 3, atividade-e-agenda 1, tecnico 1, anexos 1, sessao-e-acesso 1), 5 em `arquitetura/`, 1 em `glossario.md`, e 1 trecho de `README.md` em `integracoes/`.
- **ADRs (46):** 19 ficam como decisão de desenvolvimento na `.IA`; 6 são `historico` (já superadas, ou proposta engavetada); 3 `sai` (vencidas); 18 vão para a base da verdade (17 `decisoes/` + 1 `infra/`: `homolog-liberada…`).
- **Ações nos ADRs:** 25 `fica`, 10 `mover`, 8 `consolidar`, 3 `sai`.
- **`REGRAS-NEGOCIO.md`:** sai da `.IA` inteiro; 12 blocos precisam de `dividir`, porque misturam regra de produto, peculiaridade da Api e regra de tela.
- **`ARMADILHAS.md`:** 24 de 25 itens ficam (3 em `reescrever-curto`, porque lint ou teste já garantem); 1 vai para o backlog.
- **Pendências de documentação já vencida** (DIVERGE): referências a `CONTEXTO.md`, `ANDAMENTO.md`, `PADROES-ferramentas.md` e `ARQUITETURA.md` (inexistentes); ADR `abas-dentro-da-pilha` (três abas × duas), `anexos-url-de-imagem…` (modo de sessão × `ehUrlDaApi`), `atividade-detalhe-e-modelo-bruto` (envelope), `padroes-de-estilo…` (medição vencida), `escopo-do-tecnico…` (seção "REGRA DE ENVIO").


## Achados gerais (valem para o repositório todo)

- **A `.IA` já foi destilada uma vez** (tag `ia-completa-<data>`), mas três documentos ainda apontam para arquivos que não existem mais: `README.md:10` (`docs/.IA/CONTEXTO.md`), `README.md:30,162` e `docs/implantacao/instalacao.md:34,75` (`docs/.IA/ANDAMENTO.md`), `README.md:154,163` (`docs/.IA/PADROES-ferramentas.md`) e `instalacao.md:114` (`docs/.IA/ARQUITETURA.md`). Marcados como DIVERGE nas tabelas.
- **A numeração de `REGRAS-NEGOCIO.md` é citada no código.** "regra N" aparece 74 vezes em 40 arquivos de `src/`, `skills/`, `scripts/`, `.claude/` e `CLAUDE.md`; o nome `REGRAS-NEGOCIO` aparece em 40 arquivos fora de `docs/`, e o caminho completo `docs/.IA/REGRAS-NEGOCIO.md` em 6 (`src/util/anexos.ts:13`, `src/util/pagamentos.ts:163`, `skills/dev-ctrle7-mobile/SKILL.md`, `skills/code-review-ctrle7-mobile/SKILL.md`, `…/referencias/negocio.md`, `…/referencias/seguranca.md`). O mesmo vale para "armadilha nº N" (165 ocorrências em `src/`, `skills/`, `scripts/`): o `ARMADILHAS.md` diz que a tabela número→critério está em `skills/code-review-ctrle7-mobile/referencias/armadilhas.md`.
- **Dois cabeçalhos proibidos pelo padrão** ("Última revisão … contra o commit …") estão em `README.md:3` e `docs/implantacao/instalacao.md:3`, e em quase todos os ADRs (`> Última revisão: … contra o commit: …`).
- **ADRs sem linha `Status:`** são 40 dos 46 (só têm: `branch-feature…` superada, `review-por-fase` superada, `mapa-react-native-maps` superada, `login-real-fora-desta-rodada` superada, `duas-bases` aceita, `ia-enxuta…` superada em parte). Quem vai para a base da verdade precisa de `Status:` na primeira linha (§3), o que conflita com "mover sem editar" (pergunta 1).
- **Outros repositórios citam ADRs do Mobile** (caminho vai mudar se o ADR for movido): `Ctrle7Web` — `docs/.IA/decisoes/2026-09-26-impedida-formulario-e-fotos-do-impedimento.md:17` e `src/util/travaAtividade.ts:3` citam `impedida-aceita-formulario-e-fotos`; `docs/.IA/decisoes/2026-09-26-post-sem-resposta-reconcilia-antes-de-repetir.md:5` cita o equivalente do Mobile; `Ctrle7Api` — `skills/code-review-ctrle7-api/referencias/negocio.md:76` cita `post-sem-resposta-reconcilia-antes-de-repetir`; `docs/decisoes/integracao.md:442-467` cita `Ctrle7Mobile/docs/.IA/ANDAMENTO.md` e `revisoes/…` (já inexistentes, defeito do lado da Api).
- **O Mobile cita a Api por caminho** e esses caminhos mudam quando a Api migrar: `docs/implantacao/instalacao.md` (cerca de 8 citações: `docs/implantacao/README.md`, `docs/implantacao/instalacao.md` §4 e §5, `docs/.IA/decisoes/2026-10-14-c7-publico-pelo-cdn.md`, `docs/.IA/atividades/multicliente/SPEC.md`), `README.md` (4), `REGRAS-NEGOCIO.md` (`docs/decisoes/autenticacao-e-autorizacao.md`), `CLAUDE.md` (aponta `Ctrle7Api/docs/`).

---

## 1. `docs/implantacao/instalacao.md` (134 linhas)

O arquivo inteiro **fica** (é o guia de build/instalação do app); mas por seção:

| Origem | Destino | Ação | Motivo | Duplica / repete | Referências |
|---|---|---|---|---|---|
| cabeçalho `> Última revisão … contra o commit: b02770b` | `sai` | sai | o padrão proíbe cabeçalho de revisão | — | não muda de caminho |
| Abertura (o que o guia cobre + ponteiros para a Api) | `fica` | fica | guia do app; os ponteiros para a Api precisam ser atualizados quando ela migrar (`docs/implantacao/…` vira `infra/`) | ponteiros repetem os de `README.md` | `README.md:160`, `CLAUDE.md:115` citam este arquivo (caminho não muda: 2 arquivos) |
| "Gerar o APK" > "Pelo pipeline (Azure DevOps)" (passos do pipeline, `API_URL`, agente hospedado) | `fica` | fica | como gerar o APK é guia do app | `azure-pipelines.yml` (comentários) repete a variável `API_URL` | — |
| mesma seção: "o APK da homolog é de demonstração, decisão do Jean de 05/10/2026" | `verdade:infra` | consolidar | qual build do Mobile vai para qual ambiente é fato de publicação do C7; a Api já descreve "4. Demonstração: o que cada combinação liga" | `README.md` "Estado atual" (idem); ADR `2026-10-03-demonstracao-com-sessao`; Api `docs/implantacao/instalacao.md` §4 | — |
| "A demonstração não entra na API de homolog de hoje" (parágrafo) | `sai` | sai | o próprio texto diz que o fato "mora só" na Api; é estado de um momento, e o que falta decidir é backlog. **DIVERGE:** remete a `docs/.IA/ANDAMENTO.md` (linhas 34 e 75), que não existe mais | Api `docs/implantacao/instalacao.md` §4 | — |
| "APK de login real" | `fica` | fica | passo prático de quem gera o APK | `README.md` "Estado atual" | — |
| "Local" (JDK 17, `ANDROID_HOME`, `npm ci`, `expo prebuild`, `gradlew`) | `fica` | fica | comandos que não dá para adivinhar | `CLAUDE.md` "Comandos" (parcial: `expo export`) | — |
| "Assinatura de release" (pendência) | `sai` | sai | é pendência, e a base não leva "ainda não decidido"; vai ao backlog | — | — |
| "Roteiro de teste que só o APK prova" | `fica` | fica | o que o Expo Go não prova (mapa, splash, abrir sem Metro) é guia de teste do APK | seção "Splash e ícone" (splash) | — |
| "Splash e ícone" | `fica` | reescrever-curto | a parte "como trocar a imagem" fica; a decisão do ícone (pendente do dono) vai ao backlog; o histórico já está no ADR `splash-com-logo-da-rein` | ADR `2026-09-22-splash-com-logo-da-rein` | — |
| "Permissões Android e plugins no manifest" (tabela) | `fica` | fica | o efeito no manifest não é visível só lendo `app.json`. **DIVERGE:** linha 114 manda para `docs/.IA/ARQUITETURA.md`, "Stack" (inexistente) | `app.json` (lista de plugins) | — |
| "Modelo-alvo (não implementado)" (multicliente) | `sai` | sai | descreve algo que ainda não existe e remete à SPEC de uma atividade da Api; a base não leva nota de "ainda não implementado" | SPEC `Ctrle7Api/docs/.IA/atividades/multicliente/SPEC.md` | — |

---

## 2. `docs/.IA/` — README, REGRAS-NEGOCIO e ARMADILHAS

### 2.1 `docs/.IA/README.md` (37 linhas)

| Origem | Destino | Ação | Motivo | Duplica / repete | Referências |
|---|---|---|---|---|---|
| `README.md` inteiro | `fica` | reescrever-curto | é o mapa da `.IA`; some a linha de `REGRAS-NEGOCIO.md` e a lista "Decisões mais consultadas" (cita ADRs que mudam de caminho). Com `CLAUDE.md` (116 linhas) soma 153, abaixo do teto de 160 | "Quando esta pasta muda" repete ADR `duas-bases-e-docs-protegidos` e o `CLAUDE.md`. Diz "quem edita: `CLAUDE.md`" (vale) | `AGENTS.md`, `CLAUDE.md:110`, `README.md:161`, `skills/code-review…/SKILL.md:78` citam o caminho (não muda) |

### 2.2 `docs/.IA/REGRAS-NEGOCIO.md` (194 linhas), por seção ou regra agrupada

O arquivo inteiro **sai** da `.IA` (padrão §4: "Sem `REGRAS-NEGOCIO.md`"). Cada bloco:

| Origem (seção) | Destino | Ação | Motivo | Duplica / repete | Referências |
|---|---|---|---|---|---|
| Cabeçalho + "Regra nº 1": o app não reimplementa a máquina de status | `verdade:arquitetura` (as três peças: a Api decide, o Mobile lê) | consolidar | princípio que vale para os três | `CLAUDE.md:5` e regra de ouro "Status muda só por evento"; ADR `patch-atividade-sem-status`; Api/Web provavelmente iguais | "regra 1" é citada no código |
| "Termos" (OS, Atividade, Tipo de OS, Momento, Evento, Anexo) | `verdade:glossario.md` | consolidar | termos do domínio, comuns aos três | provável em `REGRAS-NEGOCIO.md` da Api e do Web | — |
| Regra 1 — Status e as abas de Hoje | `verdade:produto/atividade-e-agenda` + `sai` | dividir | o ciclo `agendada → … → concluida/impedida/cancelada` é produto (consolidar com a Api); "Em aberto/Encerradas" e "status desconhecido não aparece" são de tela (comentário em `STATUS_EM_ABERTO`, teste `atividades.test.ts`) | Api (máquina de status); armadilha "Abrir escrita num status…" | citada no código |
| Regra 2 — Evento com GPS opcional | `verdade:produto/execucao-no-campo` + `sai` | dividir | "GPS opcional, nunca bloqueia; impedimento exige motivo" é produto; "sem `maxLength` no motivo" vira comentário em `enviarEvento` | ADR `localizacao-em-uso-nunca-bloqueia` | citada em `src/nativo/posicao.ts`, `posicao.test.ts` |
| Regra 3 — Formulário por momento, uma pergunta por vez | `verdade:produto/execucao-no-campo` + `IA-Api:ARMADILHAS` + `sai` | dividir | momento por status é produto; "a ordem gatilho-antes-da-condicional não é garantida pela API nem pelo painel" atravessa Api, Web e Mobile (vai à `.IA` da Api); "uma pergunta por vez" é tela | Web (mesma lógica de visibilidade, provável) | citada em `Formulario.tsx` |
| Regra 4 — Obrigatórias, `0` é resposta válida | `verdade:produto/execucao-no-campo` + `IA-Api:ARMADILHAS` + `IA:ARMADILHAS` | dividir | obrigatória bloqueia avançar e `0` conta como resposta (decisão de produto do app); `valor_num` chega como string do MySQL é peculiaridade do contrato (Api); "nunca teste vazio com `||`" é armadilha do código. **Divergência declarada com o Web** (que trata `0` como vazio): pergunta 7 | ADR `formulario-obrigatoria-bloqueia-avancar`; Web | citada em `formulario.ts` e testes |
| Regra 4.1 — Resposta sempre em lote | `sai` | sai | contrato de uma rota que o código e o teste (`api/__testes__/formulario.test.ts`) já dizem | — | — |
| Regra 5 — Fotos mínimas só desta atividade, sem a assinatura | `verdade:produto/execucao-no-campo` + `IA-Api:ARMADILHAS` | dividir | a regra é produto; "`atividade_id` vem número no `GET` e string na resposta do `POST`" é peculiaridade da Api | regra 7 e 8.1 | — |
| Regra 6 — Assinatura, quando o tipo de OS exige | `verdade:produto/execucao-no-campo` + `sai` | dividir | "exige assinatura" é produto; "traço real, nunca inspeção de pixel" é comentário em `quadroVazio` | ADR `assinatura-svg-gesture-view-shot` | — |
| Regra 7 — O que habilita "Concluir" | `verdade:produto/execucao-no-campo` | reescrever-curto | condição de conclusão é produto; o "motivo em texto no rodapé" é tela (sai) | regras 4, 5, 6, 8, 8.1; `podeConcluir` + teste | citada em `util/concluir.ts` |
| Regra 8 — Descrição da conclusão (e rascunho) | `verdade:produto/execucao-no-campo` + `sai` | dividir | "obrigatória no app, até 2000, a API aceita vazia" é produto; a chave do rascunho em `AsyncStorage` e o debounce são código (ADR `rascunho-de-conclusao…` fica) | ADR `rascunho-de-conclusao-por-cliente-e-atividade` | citada em `useRascunhoDescricao.ts` |
| Regra 8.1 — Quem barra a conclusão de verdade | `verdade:produto/execucao-no-campo` | consolidar | a Api também confere (422); só o app confere obrigatória e descrição | regra 7; Api | — |
| Regra 9 — `concluida`/`cancelada` só leitura; `impedida` aceita formulário e fotos | `verdade:produto/execucao-no-campo` + `sai` | consolidar | é produto e já está acordada com o Web (matriz no ADR `impedida-aceita…`); o **caso aberto** (impedimento que fecha a própria OS, "decisão pendente do Jean") vai ao backlog | ADR `impedida-aceita-formulario-e-fotos`; Web (irmã); Api `evento-e-resposta-recusados-em-encerrada`; armadilha "Abrir escrita…" | citada em `util/atividades.ts` |
| "Recusa de estado" (422 só com `message`, discriminado pelo começo da frase) | `verdade:arquitetura` (contrato da API) | consolidar | convenção frágil entre Api e clientes, precisa estar escrita onde a Api a vê | ADR `recusa-de-estado-invalida-o-cache` (a parte de cache fica na `.IA`); Api `evento-e-resposta-recusados…` | citada em `api/recusaDeEstado.ts` |
| Regra 10 — PIX (cancelar sempre, paga não cancela, `tipo: 'final'`, `cancelado_por`) | `verdade:produto/cobranca-e-pix` + `IA-Api:ARMADILHAS` | dividir | regras de cobrança são produto; "`cancelado_por` é id numérico nas 3 rotas e string em `os.pagamentos`" é peculiaridade da Api | ADRs `pix-tipo-obrigatorio-e-cancelado-por`, `pix-valor-com-milhar-e-confirmacao`; Web ADR `cancelar-cobranca-sem-guarda-de-permissao` | citada em `util/pagamentos.ts`, testes de `CobrancaPix` |
| Regra 10 — sub-bloco "Valor digitado" (milhar, confirmação) | `verdade:produto/cobranca-e-pix` + `sai` | dividir | confirmar o valor antes de gerar o QR é decisão de produto; a conversão "N.NNN = milhar" é tela e fica em `converterValorDigitado` + teste | ADR `pix-valor-com-milhar-e-confirmacao` | — |
| Regra 10 — sub-bloco "`POST` sem resposta" | `verdade:arquitetura` | consolidar | padrão que vale para as três peças | ADR `post-sem-resposta-reconcilia-antes-de-repetir`; Web (ADR homônimo); CLAUDE.md "POST nunca é reenviado"; regra 14.1 | — |
| Regra 10 — sub-bloco "`permissoes.cobrar_pix` `false`" | `verdade:produto/cobranca-e-pix` | consolidar | comportamento por instalação (`PAGAMENTO_DRIVER=core`) | Api (`permissao-por-camada`, 343 linhas); Web | — |
| Regra 11 — "Abrir no mapa" usa o endereço antes da coordenada | `sai` | sai | regra de tela; `util/mapa.ts` já comenta o porquê e `mapa.test.ts` garante | — | — |
| Regra 12 — Voltar do Android nunca perde trabalho | `sai` | sai | comportamento de tela garantido por testes (`voltar.test.ts`, `voltarDaTela.test.tsx`); as armadilhas reais já estão em `ARMADILHAS.md` (itens do voltar) | armadilhas "Listener global…" e "`onSuccess` que navega…" | citada em `nativo/voltar.ts` |
| Regra 13 — O app não filtra "minhas atividades" | `verdade:produto/tecnico` + `IA:ARMADILHAS` | dividir | o recorte pelo papel é regra do servidor (produto); "a chave de cache da lista não leva técnico" é armadilha do app | ADR `escopo-do-tecnico-na-api`; Api `permissao-por-camada` | citada em `Hoje/index.tsx` |
| Regra 14 — Anexo: até 10 MB e extensões fixas | `verdade:produto/anexos` + `sai` | dividir | limite e extensões são regra da Api espelhada no app; redução 1600 px/0,8 é código (`nativo/imagem.ts`) e ADR `anexos-reducao…` | Api (`MAX_BYTES`, `mimes:`); ADR `anexos-reducao-de-imagem-e-limite-de-tamanho` | citada em `util/anexos.ts` |
| Regra 14.1 — Anexo sem resposta não é reenviado às cegas | `verdade:arquitetura` | consolidar | mesma família do `POST` sem resposta | ADR `post-sem-resposta…`; regra 10 | — |
| Regra 15 — Fuso: hora de parede | `verdade:arquitetura` + `IA-Api:ARMADILHAS` | consolidar | padrão dos três ("todo carimbo é hora de parede da loja, sem offset"); "a paridade do calendário depende de `app.timezone = UTC`" é armadilha entre Api e Mobile | ADR `carimbos-em-hora-de-parede`; Api `api-trabalha-em-hora-de-parede-da-loja`; Web `fuso-hora-de-parede-da-loja`; CLAUDE.md "Datas só por `dataUtc.ts`"; armadilha "Hoje calculado em UTC" | citada em `dataUtc.test.ts` |
| "Sessão" — modo na build, cofre, demonstração, cabeçalhos, 401, `sair()` | `verdade:produto/sessao-e-acesso` + `IA:ARMADILHAS` + `sai` | dividir | 401 volta a Entrar e `sair()` limpa tudo são regras de produto; "`permissoes` só em memória por causa do limite de ~2 KB do Keystore" e "Bearer nunca vazio" são armadilhas; chaves e arquivos são código | ADRs `token-no-cofre…`, `cofre-sem-permissoes…`, `demonstracao-com-sessao`, `login-real-ligado`; Api `autenticacao-e-autorizacao.md`; README "Estado atual" | citada em `skills/code-review…/seguranca.md` |
| "Fora deste arquivo" (ponteiro para a Api) | `sai` | sai | vira link na `.IA/README.md` e no `CLAUDE.md` | — | — |

### 2.3 `docs/.IA/ARMADILHAS.md` (25 itens `##`, 162 linhas)

Todo o arquivo **fica** na `.IA` (é exatamente o que a `.IA` guarda). Marco só o que muda.

| Origem (item) | Destino | Ação | Motivo | Duplica / repete | Referências |
|---|---|---|---|---|---|
| Sem o fuso no comando, dois testes de data falham | `IA:ARMADILHAS` | fica | custou tentativa | `CLAUDE.md` ("Armadilhas que mais pegam" e "Comandos") | — |
| `jest --ci` termina os testes e não sai | `IA:ARMADILHAS` | fica | causa ainda não achada; a investigação do handle aberto é backlog | `CLAUDE.md` | — |
| `expo-doctor` não está nas dependências e falha um check | `IA:ARMADILHAS` | fica | custou tentativa | `CLAUDE.md` ("parar no `expo-doctor`") | — |
| Teste de componente não prova o estilo resolvido | `IA:ARMADILHAS` | fica | falha silenciosa | skill `dev-ctrle7-mobile` | — |
| Asserção vê a árvore de antes do toque… | `IA:ARMADILHAS` | fica | custou tentativa | citações "nº 9, 21, 22, 26, 31, 32" no código | — |
| Snapshot que muda sozinho de um dia para o outro | `IA:ARMADILHAS` | fica | custou tentativa | "nº 35" | — |
| `Pressable` com `className` e `style` em função | `IA:ARMADILHAS` | reescrever-curto | lint `ctrle7/pressable-style-funcao` e o teste já garantem; ficar com sintoma + ponteiro | `CLAUDE.md` (regra de ouro); ADR `padroes-de-estilo…` | — |
| `flex-1` deixa a folha embaixo do teclado | `IA:ARMADILHAS` | reescrever-curto | ADR `flex-1…` tem o detalhe e o teste pega; manter 3 linhas | `CLAUDE.md`; ADR `2026-09-27-flex-1…` | — |
| Classe e `style` brigando pela mesma propriedade | `IA:ARMADILHAS` | fica | custou tentativa | ADR `padroes-de-estilo…` | — |
| `tailwind.config.js` que importa o barrel do tema | `IA:ARMADILHAS` | fica | custou tentativa | `CLAUDE.md` | — |
| Comentário que cita classe muda o bundle | `IA:ARMADILHAS` | fica | não é óbvio | — | — |
| Componente tocável do `react-native-gesture-handler` | `IA:ARMADILHAS` | reescrever-curto | `no-restricted-imports` pega; sintoma + ponteiro | — | — |
| Barrel de ícone ou de fonte quase dobra o bundle | `IA:ARMADILHAS` | fica | custou tentativa | `CLAUDE.md` | — |
| Tela de desenvolvimento no bundle de produção | `IA:ARMADILHAS` | fica | só o review pega (nenhuma regra de lint) | `CLAUDE.md` (regra de ouro); ADR `cofre-sem-permissoes…` decisão 3 | — |
| `FormData` de upload recusado pelo `tsc` | `IA:ARMADILHAS` | fica | custou tentativa | — | — |
| Listener global do voltar perde para o React Navigation | `IA:ARMADILHAS` | fica | custou tentativa | regra 12 (que sai) | — |
| `onSuccess` que navega abre a guarda "Envio em andamento" | `IA:ARMADILHAS` | fica | custou tentativa | — | — |
| Barra de abas sem respiro para o gesto do sistema | `IA:ARMADILHAS` | fica | custou tentativa | — | — |
| Wrapper que só engole o toque esconde os controles do leitor de tela | `IA:ARMADILHAS` | fica | acessibilidade, não óbvio | — | — |
| Import circular entre `http.ts` e a sessão | `IA:ARMADILHAS` | fica | falha intermitente | — | — |
| "Hoje" calculado em UTC | `IA:ARMADILHAS` | fica | custou tentativa; aponta a regra 15, que passa a `verdade:arquitetura` | regra 15; ADR `carimbos…`; `CLAUDE.md` "Datas só por `dataUtc.ts`"; Web (`fuso-hora-de-parede`) | — |
| Abrir escrita num status libera também a remoção | `IA:ARMADILHAS` | fica | lição de review; hoje aponta "REGRAS-NEGOCIO regra 9", que passa a `verdade:produto/execucao-no-campo` (trocar o ponteiro) | regra 9; ADR `impedida-aceita…` | — |
| Perguntas `data` e `multipla_escolha` nunca vistas em tela real | `sai` | sai | é pendência de teste no aparelho, não armadilha; backlog | — | — |
| Hooks do `.claude/` que não rodam | `IA:ARMADILHAS` | fica | só aparece no uso | `CLAUDE.md` ("Os hooks de `.claude/` só valem…") | — |
| Regra do lint que manda um caminho que não compila | `IA:ARMADILHAS` | fica | lição de como mudar o lint; `scripts/assetsTipados.test.js` garante | — | — |

---

## 3. ADRs de `docs/.IA/decisoes/` (46)

"Referências" = arquivos fora de `docs/` deste repositório que citam o nome do ADR (`git grep -l`); só preenchido para os que mudam de caminho ou somem.

| Origem (arquivo) | Destino | Ação | Motivo | Duplica / repete | Referências |
|---|---|---|---|---|---|
| `2026-09-21-atividade-detalhe-e-modelo-bruto` | `IA:decisoes` | fica | como o Mobile tipa o detalhe ("Bruto" × curado) é escolha de código. **DIVERGE:** a tabela "plano, sem `data`" ficou velha (`src/api/atividades.ts:187-192` lê `resposta.data.data`); o adendo do próprio ADR já avisa | Api `2026-09-27-politica-unica-de-saida` | não muda (5 arquivos citam) |
| `2026-09-21-branch-feature-com-pr-para-homolog-travada` | `historico` | fica | já "superada por …homolog-liberada…" | — | não muda |
| `2026-09-21-cache-de-evento-so-atualiza-nunca-invalida` | `IA:decisoes` | fica | política de cache do TanStack (com adendo de 26/09) | ADR `recusa-de-estado…` | não muda (6 arquivos citam) |
| `2026-09-21-cofre-sem-permissoes-http-dev-vitrine` | `IA:decisoes` | fica | três decisões de implementação (cofre sem `permissoes`, `http://` só em `__DEV__`, vitrine); o contrato de segurança está na Api | `token-no-cofre…`; regra "Sessão"; `CLAUDE.md` (Vitrine) | não muda |
| `2026-09-21-detalhe-vendedor-e-contadores-pendentes` | `sai` | sai | achados de tipo e contadores que o código (`api/tipos.ts`, `Detalhe`) já diz | — | 4: `src/api/anexos.ts`, `src/telas/Anexos/index.tsx`, `src/telas/Assinatura/index.tsx`, `src/telas/Detalhe/index.tsx` |
| `2026-09-21-expo-e-expo-go` | `IA:decisoes` | fica | ferramenta de desenvolvimento | `instalacao.md` ("Roteiro… Expo Go") | não muda |
| `2026-09-21-localizacao-em-uso-nunca-bloqueia` | `verdade:decisoes` | mover | permissão só "em uso", nunca em segundo plano, nunca registrar a coordenada: decisão de produto/privacidade (o resto, 8 s e `Promise.race`, viaja junto) | regra 2 | 1: `skills/code-review-ctrle7-mobile/referencias/seguranca.md` |
| `2026-09-21-react-native-em-vez-de-capacitor` | `verdade:decisoes` | mover | decisão de arquitetura do C7 (três peças) | Api `docs/decisoes/integracao.md` "Definições da equipe — 21/09/2026" já registra | 0 |
| `2026-09-21-review-por-fase` | `historico` | fica | já "superada por …ia-enxuta-e-review-fora-do-repositorio" | — | não muda |
| `2026-09-21-stack-typescript-navigation-query-zustand-axios` | `IA:decisoes` | fica | bibliotecas e estilo de desenvolvimento | — | não muda |
| `2026-09-21-token-no-cofre-e-modo-demonstracao-por-build` | `verdade:decisoes` | mover | token no Keystore (exigência do §4.2 da Api) e demonstração decidida na build: sessão e publicação do C7. **DIVERGE:** "a API ainda não expõe `POST /sessao`" e "existe só porque…" (login real ligado em 03/10) | `login-real-ligado`; `demonstracao-com-sessao`; Api `autenticacao-e-autorizacao.md` | 0 |
| `2026-09-22-abas-dentro-da-pilha` | `IA:decisoes` | fica | navegação. **DIVERGE:** descreve três abas (Atividades, Mapa, Perfil) e `ROTAS_RAIZ` com três; hoje são duas e `ROTAS_RAIZ = Atividades, Perfil, Entrar` (`src/navegacao/index.tsx:62`) | `mapa-react-native-maps` (revertida) | não muda |
| `2026-09-22-anexos-reducao-de-imagem-e-limite-de-tamanho` | `IA:decisoes` | fica | biblioteca e parâmetros de redução | regra 14 | não muda |
| `2026-09-22-anexos-url-de-imagem-e-cabecalhos` | `sai` | sai | a pendência (URL de download com auth) foi resolvida pela Api (`2026-10-15-anexo-por-url-assinada`). **DIVERGE:** o ADR manda `modoSessao === 'real'`; o código usa `ehUrlDaApi` (`src/api/midia.ts:25-60`) | Api `anexo-por-url-assinada` | 0 |
| `2026-09-22-assinatura-svg-gesture-view-shot` | `IA:decisoes` | fica | bibliotecas e gesto (276 linhas, com achados de teste) | regra 6 | não muda (8 arquivos citam) |
| `2026-09-22-filtro-no-servidor-com-transicao` | `IA:decisoes` | fica | compatibilidade com Api antiga. O "passo futuro" (mandar a lista de status) segue pendente: `src/api/atividades.ts:168` só manda `status` com 1 marcado; vai ao backlog | Api (filtros) | não muda |
| `2026-09-22-filtros-no-cliente-por-sessao` | `IA:decisoes` | fica | estado de UI sem persistência | — | não muda |
| `2026-09-22-formulario-obrigatoria-bloqueia-avancar` | `verdade:decisoes` | mover | decisão de produto tomada no app (exemplo do próprio padrão) | regra 4 | 0 |
| `2026-09-22-mapa-react-native-maps` | `historico` | fica | já "superada — revertida na app-rn-v2.1" | — | não muda |
| `2026-09-22-perfil-completo-contrato-api` | `historico` | fica | proposta de contrato à Api engavetada pela decisão de 26/09, sem `Status:` (pergunta 4) | `perfil-completo-fora-da-api-por-ora` | não muda (5 arquivos citam) |
| `2026-09-22-perfil-edicao-sem-sessao-real` | `sai` | sai | premissa acabou com o login real (03/10). Conferir na Api se `TecnicoController::update` já confere autoria; se não, vira um item de `IA-Api:ARMADILHAS` | `login-real-ligado` | 0 |
| `2026-09-22-pix-tipo-obrigatorio-e-cancelado-por` | `verdade:decisoes` | mover | PIX com `tipo` obrigatório, `cancelado_por` cru e confirmação do pagamento: decisões de produto/contrato (exemplo do padrão) | regra 10 | 5: `src/api/pagamentos.ts`, `src/componentes/FolhaConfirmacao.tsx`, `src/telas/Concluir/CobrancaPix/index.tsx`, `…/useCobrancaPix.ts`, `src/telas/__testes__/CobrancaPix.confirmar.test.tsx` |
| `2026-09-22-predictive-back-gesture-desligado` | `IA:decisoes` | fica | configuração do app. Pendência (revisitar no `targetSdk 36`) vai ao backlog. **DIVERGE leve:** diz que o app "roda por Expo Go" e não gerou `android/` | — | não muda |
| `2026-09-22-rascunho-de-conclusao-por-cliente-e-atividade` | `IA:decisoes` | fica | desenho do armazenamento local do rascunho | regra 8 | não muda (1 arquivo cita) |
| `2026-09-22-splash-com-logo-da-rein` | `IA:decisoes` | fica | "registro fechado"; o `instalacao.md` ("Splash e ícone") aponta para ele como histórico | `instalacao.md` | não muda |
| `2026-09-22-transicoes-de-pilha-app-rn-v2.3` | `IA:decisoes` | fica | navegação/animação | — | não muda (2 arquivos citam) |
| `2026-09-24-homolog-liberada-para-commit-direto` | `verdade:infra` | consolidar | "homolog aceita commit direto" vale para os três repositórios e a Api já diz em `docs/implantacao/README.md:27` | `CLAUDE.md` ("Branches"); Api; Web | 0 |
| `2026-09-24-padroes-de-estilo-e-pre-commit-da-revisao-da-equipe` | `IA:decisoes` | fica | M1–M4: estilo, NativeWind, husky (296 linhas). **DIVERGE:** a medição "36 de 50 `.tsx` usam `StyleSheet.create`" é do dia 24/09 e já não vale | Api `arquitetura-em-camadas…`, Web `padroes-de-front…` (decisões irmãs, distintas) | não muda (4 arquivos citam) |
| `2026-09-26-armadilhas-viram-criterios` | `verdade:decisoes` | consolidar | processo repetido nos três repositórios (Api e Web já marcam "superada em parte por ia-enxuta"; a do Mobile não tem `Status:`) — pergunta 3 | Api e Web (mesmo nome) | 0 |
| `2026-09-26-carimbos-em-hora-de-parede` | `verdade:decisoes` | consolidar | hora de parede é decisão dos três; uma só | Api `api-trabalha-em-hora-de-parede-da-loja` (102 l.); Web `fuso-hora-de-parede-da-loja` (52 l.); regra 15 | 1: `src/api/sessao.ts` |
| `2026-09-26-impedida-aceita-formulario-e-fotos` | `verdade:decisoes` | consolidar | regra única acordada com o Web; a matriz de estados é o conteúdo. Ainda diz "Pendente: confirmar com o dono a opção (a)" (pergunta 8) | Web `impedida-formulario-e-fotos-do-impedimento` (cita este); Api `evento-e-resposta-recusados-em-encerrada`; regra 9 | 3: `skills/code-review-ctrle7-mobile/referencias/negocio.md`, `src/telas/Formulario.tsx`, `src/util/atividades.ts`; fora: Web ADR e `Ctrle7Web/src/util/travaAtividade.ts:3` |
| `2026-09-26-login-real-fora-desta-rodada` | `historico` | fica | já "superada por …login-real-ligado" | — | não muda |
| `2026-09-26-patch-atividade-sem-status` | `verdade:decisoes` | consolidar | "nada muda no Mobile": a decisão é da Api; a regra do app ("nunca manda `status` em `PATCH`") já está no `CLAUDE.md`. Com as da Api e do Web viram uma só | Api `status-sai-dos-patch`; Web `status-fora-do-patch`; `CLAUDE.md` | 0 |
| `2026-09-26-perfil-completo-fora-da-api-por-ora` | `verdade:decisoes` | mover | produto/técnico: editar nome, descrição e foto fica desligado até a Api ter as rotas | Api `patch-de-tecnico-recusa-campo-desconhecido`; `perfil-completo-contrato-api` | 2: `src/telas/Perfil/index.tsx`, `src/telas/__testes__/Perfil.editarPerfilLeitura.test.tsx` |
| `2026-09-26-pix-valor-com-milhar-e-confirmacao` | `verdade:decisoes` | mover | confirmar o valor antes de mostrar o QR é decisão de produto (dinheiro do cliente) | regra 10 | 0 |
| `2026-09-26-post-sem-resposta-reconcilia-antes-de-repetir` | `verdade:decisoes` | consolidar | padrão das três peças; o Web tem o seu (193 l., cita este) e a skill da Api cita este. Fonte sugerida: este (mais completo no pagamento, anexo e evento) | Web (homônimo); regras 10 e 14.1; `CLAUDE.md` | 5: `CLAUDE.md`, `skills/code-review-ctrle7-mobile/referencias/negocio.md`, `src/api/atividades.ts`, `src/api/falhaSemResposta.ts`, `src/telas/Concluir/CobrancaPix/useCobrancaPix.ts`; fora: `Ctrle7Api/skills/code-review-ctrle7-api/referencias/negocio.md:76`, Web ADR |
| `2026-09-26-recusa-de-estado-invalida-o-cache` | `IA:decisoes` | fica | política de cache do app (a convenção "422 sem `errors`" vai ao contrato em `verdade:arquitetura`) | regra "Recusa de estado"; Api `evento-e-resposta-recusados…` | não muda (5 arquivos citam) |
| `2026-09-27-flex-1-do-nativewind-nao-encolhe` | `IA:decisoes` | fica | detalhe de NativeWind | armadilha `flex-1` | não muda (6 arquivos citam) |
| `2026-09-27-onerror-por-hook-sem-global` | `IA:decisoes` | fica | registra a alternativa descartada, mesmo "não mudando código" | ADRs de 26/09 (cache) | não muda (1 arquivo cita) |
| `2026-09-27-src-so-esm-e-tsx` | `IA:decisoes` | fica | garantia do lint por lista do que pode (287 linhas) | Web `src-so-ts-e-vue-e-http-interno` (decisão irmã) | não muda (12 arquivos citam) |
| `2026-10-03-demonstracao-com-sessao` | `verdade:decisoes` | mover | contrato com a Api (`GET /sessao/demo/tecnicos`, `cliente: "demo"`, token só em memória) e regra: demonstração nunca liga em servidor público | Api `instalacao.md` §4; regra "Sessão" | 4: `skills/code-review-ctrle7-mobile/referencias/seguranca.md`, `src/api/tipos.ts`, `src/sessao/escolhaDemonstracao.ts`, `src/sessao/sessao.ts` |
| `2026-10-03-escopo-do-tecnico-na-api` | `verdade:decisoes` | mover | produto/técnico: quem recorta é o servidor. **DIVERGE:** a seção "Estado da Api e REGRA DE ENVIO" (branch `navegacao-c7`, "sem push", commits `b251b4b`/`91d49f4`) é diário vencido | regra 13; Api `permissao-por-camada` (343 l.) | 2: `skills/code-review-ctrle7-mobile/referencias/negocio.md`, `src/telas/Hoje/index.tsx` |
| `2026-10-03-login-real-ligado` | `verdade:decisoes` | mover | `POST/DELETE /sessao`, 401, 429/503: decisão de integração e sessão (as mensagens de tela são parte do texto, mas o ADR não se divide) | regra "Sessão"; supera `login-real-fora…` | 0 |
| `2026-10-14-review-proporcional-ao-que-mudou` | `verdade:decisoes` | consolidar | repetida nos três (Api 93 l., Web 89 l.) e na raiz `rein/.IA`; as adaptações do Mobile (classes C/B2/B1, núcleo) já estão na skill `code-review-ctrle7-mobile`; as medições de 14/10 saem | Api e Web (mesmo nome); skill | 1: `skills/code-review-ctrle7-mobile/SKILL.md` |
| `2026-10-19-duas-bases-e-docs-protegidos` | `verdade:decisoes` | consolidar | três cópias iguais (34 linhas, `Status: aceita`) | Api e Web (mesmo nome) | 0 |
| `2026-10-19-ia-enxuta-e-review-fora-do-repositorio` | `historico` | fica | já "superada em parte por …duas-bases…" | Api `2026-10-19-ia-enxuta` (30 l.) | não muda |

---

## 4. `README.md` e `CLAUDE.md` da raiz

### 4.1 `README.md` (174 linhas)

| Origem (seção) | Destino | Ação | Motivo | Duplica / repete | Referências |
|---|---|---|---|---|---|
| cabeçalho `> Última revisão: 2026-10-05 … contra o commit: 5158c40` | `sai` | sai | padrão proíbe | — | — |
| "O que é" | `fica` | reescrever-curto | descrição do app para pessoas. **DIVERGE:** `README.md:10` remete a `docs/.IA/CONTEXTO.md` (inexistente) | `docs/.IA/README.md` (abertura); `CLAUDE.md:3-5` | — |
| "Estado atual" (dois modos de entrada, APK da homolog em demonstração, "pendente e próximo passo") | `verdade:integracoes` + `sai` | dividir | os dois modos e "a Api precisa ter a demonstração ligada" são contrato com a Api (já em Api `instalacao.md` §4); "o que está pendente e o próximo passo" é diário. **DIVERGE:** `README.md:30` remete a `docs/.IA/ANDAMENTO.md` (inexistente) | `instalacao.md` (APK da homolog); regra "Sessão"; ADR `demonstracao-com-sessao` | — |
| "Requisitos" (Node, Expo Go, Api rodando, emulador) | `fica` | fica | guia de quem desenvolve | `CLAUDE.md` "Comandos" (Node) | — |
| "Desenvolvimento local" (instalar, variáveis, API por cenário, Expo Go) | `fica` | fica | comandos e URLs por cenário que não dá para adivinhar | `.env.example`, `src/config/ambiente.ts` | — |
| "Verificação e pre-commit" | `fica` | reescrever-curto | repete `CLAUDE.md` "Comandos"; manter só o que serve a pessoas. **DIVERGE:** `README.md:154` remete a `docs/.IA/PADROES-ferramentas.md` (inexistente) | `CLAUDE.md` "Comandos" | — |
| "Documentação" (tabela) | `fica` | reescrever-curto | lista `ANDAMENTO.md` e `PADROES-ferramentas.md` (`README.md:162-163`, inexistentes) e descreve a `.IA` antiga; passa a apontar `docs/implantacao/instalacao.md`, `docs/.IA/README.md` e a base da verdade na Api | — | — |
| "Licenças" | `fica` | fica | informação curta | — | — |

### 4.2 `CLAUDE.md` (116 linhas, teto 120)

Nada sai para a base da verdade: o que é regra de negócio já está atrás de "Toda regra de negócio é da `Ctrle7Api`". Fica inteiro.

| Origem (seção) | Destino | Ação | Motivo | Duplica / repete | Referências |
|---|---|---|---|---|---|
| Abertura (o que é o app) | `fica` | fica | molde §8 | `docs/.IA/README.md` (abertura) | — |
| "Comandos" | `fica` | fica | comandos que não dá para adivinhar | `README.md` "Verificação e pre-commit" | — |
| "Regras de ouro" > Processo (agente não deixa processo rodando, branches, push, commits, review, hooks, duas bases) | `fica` | fica | regras de processo, garantidas por hook | ADRs `homolog-liberada…` e `duas-bases…` | — |
| "Regras de ouro" > Código (estilo, Pressable, cor, ESM, `ui/`, HTTP, POST, status, datas, 600 linhas, token, Vitrine) | `fica` | fica | cada linha com a garantia por máquina; o "porquê" das de negócio (POST, status, datas, token) passa a viver em `verdade:arquitetura` e `produto/sessao-e-acesso` | `ARMADILHAS.md`; ADRs `post-sem-resposta…`, `patch-atividade-sem-status` | linha do POST cita o ADR `post-sem-resposta…` (muda de caminho quando ele for para a Api) |
| "Armadilhas que mais pegam" (6 itens) | `fica` | fica | molde §8 prevê o resumo das que valem para toda sessão | `ARMADILHAS.md` (itens 1, 2, 8, 10, 13, 24) | — |
| "Onde está o conhecimento" | `fica` | reescrever-curto | a linha da `.IA` hoje diz "regras de negócio, armadilhas, decisões de desenvolvimento"; sem `REGRAS-NEGOCIO.md`, passa a apontar a base da verdade para regras | — | — |

---

## Perguntas para o Jean

Só o que o padrão não resolve; cada uma com a minha recomendação.

1. **ADR movido sem `Status:` e com cabeçalho "Última revisão … contra o commit".** O padrão exige `Status:` na primeira linha de todo documento da base da verdade (§3) e proíbe o cabeçalho de revisão, mas manda mover ADR "inteiro, sem editar". Dos 17 ADRs que vão para `verdade:decisoes` (mover ou consolidar), 16 não têm `Status:` (só `duas-bases` tem). *Recomendo:* permitir, na mudança de repositório, só duas mexidas de metadado (acrescentar `Status: aceita` e tirar a linha de "Última revisão"), sem tocar no texto.
2. **Numeração citada no código (74 ocorrências de "regra N", 165 de "nº N").** *Recomendo:* não renumerar; trocar só o caminho `docs/.IA/REGRAS-NEGOCIO.md` nos 2 comentários de `src/` e nas duas skills (`code-review-ctrle7-mobile`, `dev-ctrle7-mobile`), e deixar os "regra N" como estão até o arquivo ser tocado (mesmo critério do ADR `ia-enxuta`). Em `verdade:produto/execucao-no-campo` vale manter a numeração antiga entre parênteses em cada regra, para o `grep` de quem lê o comentário achar.
3. **ADRs de processo repetidas nos três repositórios** (`armadilhas-viram-criterios`, `review-proporcional-ao-que-mudou`, `duas-bases-e-docs-protegidos`): são sobre documentação e review, não produto, arquitetura, integração ou infra. Pela regra "repetidas viram uma só" marquei `consolidar` na `verdade:decisoes`. *Recomendo:* só `duas-bases` (as três cópias são idênticas); as outras duas ficam como `historico` em cada `.IA` (já "superada em parte" na Api e no Web), porque falam da skill e dos hooks de cada repositório, e as medições do `review-proporcional` saem.
4. **`perfil-completo-contrato-api`:** proposta de contrato à Api, nunca aceita, sem `Status:`, citada em 5 arquivos de `src/`. *Recomendo:* `historico` (fica onde está).
5. **ADRs que marquei `sai` por estarem vencidos:** `anexos-url-de-imagem-e-cabecalhos`, `perfil-edicao-sem-sessao-real`, `detalhe-vendedor-e-contadores-pendentes` (este é citado em 4 arquivos de `src/`, que ficariam com ponteiro morto até serem tocados). *Recomendo:* confirmar os três; se preferir não deixar ponteiro morto, `detalhe-vendedor…` vira `historico`.
6. **Mover ADR inteiro com muito detalhe técnico** (`localizacao-em-uso-nunca-bloqueia`, `pix-tipo-obrigatorio-e-cancelado-por`, `login-real-ligado`, `demonstracao-com-sessao` misturam decisão de produto e de implementação). *Recomendo:* mover inteiros (o padrão não deixa dividir ADR) e extrair só a regra para `produto/`, com link para o ADR.
7. **`0` como resposta numérica.** O Mobile trata `0` como respondido; o Web trata como vazio (divergência "proposital" na regra 4). Ao ir para `produto/execucao-no-campo` vira regra do C7. *Recomendo:* decidir uma só; `0` válido nos dois.
8. **`impedida` aceita formulário e fotos:** o ADR ainda diz "Pendente: confirmar com o dono a opção (a)", e o caso aberto (o impedimento que fecha a própria OS) segue sem decisão. Antes de o ADR entrar na base como `aceita`, convém o ok explícito. *Recomendo:* aprovar a opção (a) agora e mandar o caso aberto para o backlog.
9. **Onde mora o backlog do Mobile** (o `ANDAMENTO.md` não existe mais). O que este mapa manda para "backlog": caso do impedimento que fecha a OS; ícone do app; assinatura de release; modelo-alvo multicliente; APK da homolog apontando para o cdn com login real; investigação do `jest --ci` que não sai; passo futuro do filtro de status no servidor; `predictive back` no `targetSdk 36`; teste no aparelho das perguntas `data`/`multipla_escolha`. *Recomendo:* o backlog da Mikoshi, uma linha por item.
10. **Fora do Mobile, defeitos achados de passagem:** `Ctrle7Api/docs/decisoes/integracao.md:442-467` cita arquivos do Mobile que não existem (`ANDAMENTO.md`, `revisoes/…`). *Recomendo:* anotar na revisão da Api.
