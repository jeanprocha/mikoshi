# G.29 — Roteiro de teste no PC (sem tocar na VPS)

> 2026-10-27. O que o Jean faz para ver os agentes funcionando, e o que deve ver. Tudo roda no PC, na branch `g29-agentes` dos dois repositórios (`mikoshi` e `mikoshi-web`). Nada foi implantado na VPS e nada está commitado: a Arquiteta da VPS continua a de ontem.

## 0. Antes de tudo

Num PowerShell, em todo terminal que usar:

```powershell
$env:Path = "C:\Program Files\nodejs;" + $env:Path
```

Confira que os dois repositórios estão na branch certa (`git branch --show-current` deve dizer `g29-agentes` nos dois).

## 1. Os testes secos (cinco minutos)

No `C:\Users\pierr\Documents\mikoshi`:

```powershell
npm run typecheck
npm run test:agentes-estado
npm run test:agentes-ferramentas
npm run test:agentes-pernas
npm run test:metodologia
```

Esperar: typecheck sem saída; "Tudo certo." / "tudo certo"; "137/137 casos passaram" (ou mais); "250/250 casos passaram" com a linha dos tamanhos (`nucleo 3320/5000 · po 3992/8000 · arquiteta 7438/8000 · techlead 3103/8000 · qa 1997/8000`).

No `C:\Users\pierr\Documents\mikoshi-web`:

```powershell
npm test
npm run typecheck
```

Esperar: `pass 210` ou mais, `fail 0`; typecheck sem saída.

## 2. A simulação automática (dois minutos)

Roda o fluxo inteiro com as ferramentas reais da ponte, um dev, um revisor, um subagente de documentação e um observador da PO falsos, e um "Jean" que responde sozinho. Não gasta modelo nenhum. O roteiro segue as regras de `docs/G29-MELHORIAS-POR-AGENTE.md` §7 (blocos 1, 1b, 2, 4, 5 e 6): `padroes` e `comandosDeVerificacao` por fase, a correção própria do techlead, a documentação sem fase, a PO sem decisão técnica, uma rodada de correção por review.

```powershell
cd C:\Users\pierr\Documents\mikoshi
npm run simular:agentes -- --limpar --ritmo 300
```

(`$env:SIM_VER_RESPOSTAS = '700'` antes do comando imprime, embaixo de cada chamada, o que a ferramenta respondeu; serve para quem está acertando o roteiro.)

Esperar, no fim:
- a linha de estados `recebida → spec → plano → aguardando-ok → executando → qa → executando → qa → revisao → executando → revisao → concluida`;
- onze pernas, as mesmas de antes, mas com outro conteúdo: PO (Opus), arquiteta/plano (Opus), techlead (Sonnet), arquiteta/triagem (Opus), techlead de novo por `resume`, QA (Sonnet), techlead, QA, arquiteta/fechamento (Opus), techlead, arquiteta/fechamento;
- "Ferramentas chamadas: 65 (4 recusadas, 4 esperadas)": as quatro recusas são parte do roteiro (ver abaixo) e nenhuma outra pode acontecer;
- as 27 linhas da Conferência com ✓ e "OK: o fluxo inteiro chegou ao fim." (exit 0). Além das de sempre (concluída e arquivada, QA aprovada na rodada 2, pendência registrada, `REVIEW.md`, um `fase-N.diff` por fase, triagem respondida), elas conferem as regras novas: `spec.json` com `experiencia`, `provaPor` e a pergunta para a Arquiteta; `plano.json` com `padroes`, `comoProvar`, `qa.exigida` e `paralelizavel` `[[2,3]]`; a verificação do projeto antes e depois; a correção do techlead; a documentação sem fase; um review final só, com a correção conferida pela Arquiteta (`conferir_correcao`); as baixas automáticas (documentar e conferência); e o custo da condução igual à soma por papel;
- a pasta final em `C:\Users\pierr\Mikoshi\simulacao-g29\backlog\laboratorio-2026-10-27-…` com `SPEC.md`, `spec.json`, `PLAN.md`, `plano.json`, `fases/fase-1..7.diff`, `fases/doc-1.diff`, `fases/verificacao-fase-N.antes.json` e `.depois.json`, `fases/achados.jsonl`, `triagem.json` respondida, `qa.json`, `QA.md`, `pendencias.json`, `REVIEW.md`, `historico.md`.

**O que acontece em cada perna** (o que mudou em relação à simulação de antes; sete fases em vez de seis):

1. **PO.** Observa o README (`observar_projeto`, sem código) e consulta a lista pela API só de leitura (`chamar_api` GET); escreve a SPEC com três critérios na língua de quem usa (tela, API, código); pergunta ao Jean topo ou fim; registra a seção "Experiência" (fluxo numerado, textos entre aspas, o que muda, um cenário "quando… então…" por critério de tela e API) e a seção "Perguntas para a Arquiteta"; as duas decisões que leva ao gate falam só de comportamento.
2. **Arquiteta (plano).** Três fases, cada uma com `padroes` que citam o `CLAUDE.md` do laboratório, `comoProvar` e `qa: exigida`. A resposta de `definir_fases` diz "grupos que podem rodar juntos: [2,3]" (a rota e a tela dependem só da função e não citam arquivo em comum; o roteiro não as roda em paralelo). Não há fase de README: a documentação vai por `documentar` no fechamento.
3. **Techlead, parte 1.** Fase 1: o dev diz "pronto" com a verificação do projeto quebrada por causa dele (`node verificar.mjs tipos` sai 1: falha NOVA); `julgar_fase passou:true` é **recusada** (recusa esperada nº 1); o techlead reprova (tentativa 2) e reexecuta com um complemento na `instrucao`, o dev tira o marcador, a verificação fica verde e a fase fecha com `padroes_conferidos: true`. Fase 2: o teste falha porque falta `src/dados.js`; o techlead tenta abrir a correção própria e a ferramenta **recusa** (limite (b): arquivo novo, que a atividade não tocou; recusa esperada nº 2) e então pede a triagem. Já não há "falha três vezes": a triagem é por um motivo que só a Arquiteta resolve.
4. **Triagem.** A Arquiteta responde com uma fase nova (a camada de dados, `origem: triagem`, com `padroes`).
5. **Techlead, parte 2 (`resume`).** Roda a camada de dados (fase 4), repete a fase 2 (tentativa 2, passa), roda a tela (fase 3) e vê que o teste dela só cobre a tarefa vencida: abre sozinho a fase 5 (`acrescentar_fase`, `origem: techlead`, dentro dos limites: critério C1, arquivo que a atividade já tocou, instrução curta, `motivo`, `padroes`), sem triagem e sem gate; `atividade.json` ganha `correcoesDoTechlead: 1`.
6. **QA e correção.** Rodada 1 reprova C1 (a página não agrupa; a QA lê o HTML pelo `chamar_api`), a fase 6 nasce com `origem: qa`, a rodada 2 aprova.
7. **Fechamento.** O review final acha um `[corrige]` de código e um de `README.md`. A Arquiteta chama `documentar` (o README ganha uma seção; `documentacoes` com `d-1` e `fases/doc-1.diff`; sem fase, sem pergunta ao Jean) e depois `acrescentar_fase` com `origem: review` para o código (fase 7; o techlead roda e entrega). Um review final por atividade (PENDENCIAS-V2 item 13): o 2º `revisar_mudanca` é **recusado** ("um review final por atividade; a correção se confere com conferir_correcao", recusa esperada nº 3). A Arquiteta chama `conferir_correcao` duas vezes: a 1ª (só `fases: [7]`) devolve o diff da fase e a verificação mecânica sem gravar nada; a 2ª (com `conferido` e `achados_resolvidos: ['src/vencidas.js:6']`) grava `conferenciaDaCorrecao` no `atividade.json` e a seção "## Conferência da correção pela arquiteta" no `REVIEW.md`. Então: uma fase `origem: review` pedida depois da conferência é **recusada** ("uma rodada de correção por review", recusa esperada nº 4); outro `revisar_mudanca` devolve "o review final anterior vale" (aceito, sem revisor); e a conferência repetida é **recusada** ("já foi conferida", recusa esperada nº 5). Segue: `registrar_pendencias` (uma com `registrar: true`), `consolidar` e `concluir_atividade` sem `achados_resolvidos`: o achado do README recebeu baixa automática em `documentar` (o diff tocou o arquivo) e o de `src/vencidas.js:6` em `conferir_correcao`; a lista `achadosDoFinal` some do `atividade.json` quando a pendência vira sub-atividade (decisão de 22/10), e a prova fica no `REVIEW.md`.

## 3. A simulação com você respondendo pela tela (o teste de verdade)

**Terminal 1, a web contra a pasta da simulação:**

```powershell
cd C:\Users\pierr\Documents\mikoshi-web
$env:MIKOSHI_RAIZ="$env:USERPROFILE\Mikoshi\simulacao-g29"; $env:MIKOSHI_CHECAR_SESSAO='0'; $env:MIKOSHI_PORTA='47845'
npm run web:build; npm run servidor
```

Abra `http://127.0.0.1:47845/p/laboratorio`. A tela começa em "Só leitura". Clique em **Liberar escrita**, copie o hash e, num terceiro terminal com o mesmo `MIKOSHI_RAIZ`:

```powershell
cd C:\Users\pierr\Documents\mikoshi-web
$env:MIKOSHI_RAIZ="$env:USERPROFILE\Mikoshi\simulacao-g29"
node --no-warnings servidor/chave.ts autorizar <hash> "PC"
```

Responda `sim`. Isso libera só o navegador do PC, e só para esta pasta de simulação.

**Terminal 2, a simulação esperando por você:**

```powershell
cd C:\Users\pierr\Documents\mikoshi
npm run simular:agentes -- --modo com-jean --ritmo 1500
```

(Sem `--limpar`, para a web não perder a pasta; se quiser recomeçar do zero, pare a web, rode com `--limpar` uma vez em modo automático, e suba a web de novo.)

**O que ver, na ordem** (o que a simulação faz está garantido pela §2; o que a web mostra de cada evento é o que você vai olhar):

1. **A PO.** A ficha mostra "Com quem: PO". Na Frequência, "Lendo o pedido", a leitura do README e da lista pela API, e "Escrevendo a SPEC". A gaveta abre sozinha com uma **pergunta com opções** (onde listar as vencidas). Responda. Em seguida o cartão **"Pede o seu ok na SPEC"**: objetivo, C1 a C3 com o selo de como se prova (tela, API, código), dentro e fora, "Decidiu sem você" com duas decisões **de comportamento** (nenhuma fala de arquivo, função ou "estado"). A seção "Experiência" (fluxo, textos entre aspas, cenário por critério) está no `SPEC.md` da atividade. Aprove.
2. **A arquiteta.** Marco "A bola passou para a Arquiteta (Opus)". Depois o cartão do **plano**: três fases, cada uma com o que atende, como provar e os padrões do projeto (`CLAUDE.md`), e o escopo de teste; o resumo do plano diz que a rota e a tela podem rodar juntas. Aprove.
3. **O techlead, fase 1.** Marco "A bola passou para o techlead (Sonnet)". "Com quem: Techlead". A fase 1 roda **duas vezes** (selo de tentativa 2) sem triagem: na primeira o harness mediu a verificação do projeto e o tipo falhou por causa dela (evento `verificacao-da-fase` com a falha nova); o techlead reprovou e reexecutou com um complemento.
4. **A fase 2 e a triagem.** A fase 2 falha uma vez ("FALHOU · Teste da fase 2") e o techlead pede triagem; a ficha mostra o bloco "Triagem aberta" com o motivo: **arquivo novo**, que a correção própria dele não cobre (a tentativa dele foi recusada). "A bola passou para a Arquiteta (Opus)"; ela responde com uma fase de correção (tag `TRIAGEM` na fase 4); "O techlead retomou a sessão" e a fase 2 passa na tentativa 2.
5. **A correção do techlead.** Depois da fase 3 aparece a fase 5, "Caso da tarefa em dia no teste da tela", com `origem: techlead` (evento `correcao-do-techlead`, "1 de 3"; se a web ainda não conhece essa origem, a fase aparece sem tag): ninguém pediu triagem nem ok para ela.
6. **A QA.** "A bola passou para a QA (Sonnet)", "Com quem: QA". Na Frequência, "Veredito da QA: reprovado — 1 de 3 critérios provados", e uma fase nova "Corrigir C1 (QA, rodada 1)" (fase 6) com a tag `QA`. O techlead corrige, a QA volta e aprova. Na gaveta, a aba **QA** mostra a tabela por critério.
7. **O fechamento.** "Arquiteta fechando". "REVIEW FINAL · 0 bloqueia · 2 corrige · 1 nit". Uma **documentação** (evento `documentacao-feita`, `d-1`, README) que não aparece como fase, e uma fase com a tag `REVIEW` (fase 7, só de código). Um review final só; a correção aparece como "conferência da correção" no `REVIEW.md` da gaveta, sem segundo revisor. "Registrei 1 pendência para depois" e a barra **Pendências** na ficha (abre com o motivo e "registrada como …").
8. **Concluída.** O boletim com Pendências (1), "Documentar: README.md atualizado por documentar d-1", deriva (3 fases no plano, 4 acrescentadas, 2 repetições) e custo por papel (os valores são fictícios na simulação). A pendência aparece como atividade registrada na workstation do laboratório.

Nenhum gate do merge aparece: a ficha da simulação é `deploy: jean`, sem Azure nem multi-repositório, que é a única combinação em que o gate do merge existe hoje.

## 4. O que este teste NÃO cobre

- O SDK de verdade: o dublê assume que o resultado de ferramenta chega como mensagem `user` e que `interrupt()` encerra a chamada, como a ponte já assume hoje na troca de modelo pós-gate. A primeira atividade real na VPS é a prova disso.
- A QA com navegador (`testar_na_tela` e `ver_tela`, Playwright): `ponte/navegador.mjs` não roda sem o pacote `playwright` (aqui dá "Cannot find module 'playwright'"), então na simulação a QA e a PO leem o HTML pelo `chamar_api` e a QA grava a prova de tela à mão. `dados_de_teste` também fica de fora (exige um `ssh` dublê e um ambiente com `escrita`).
- `executar_fases` (fases em paralelo, cada uma na sua worktree): o plano declara o grupo `[2,3]` e a simulação só confere que ele aparece; as duas fases rodam em série.
- Historiador e juiz (desligados por `MIKOSHI_SEM_FUNDO=1`, para não gastar modelo).
- Os comandos de teste das fases no Windows: a ponte usa `/bin/sh`; a simulação desvia para o sh do Git só no processo dela. Na VPS é Linux.
- Multi-repositório, deploy autônomo, gate do merge, cartões de comando no ambiente.

## 5. Defeitos conhecidos, deixados de propósito

- Depois de concluída, a ficha mostra "Com quem: —" (o campo só vale para atividade ativa).
- O `historico.md` da simulação tem as seções do historiador vazias (ele está desligado).

## 6. O que falta para ir para a VPS (não fazer sem o seu ok)

1. Commit nos dois repositórios (branch `g29-agentes`), com `ponte/mudancas-da-plataforma.md` já escrito.
2. Na VPS, com backup em `~/mikoshi-ponte/backup-2026-10-27-g29/`: `ponte-arquiteta.mjs`, `vigia.mjs`, `historiador.mjs`, e os bundles `arquiteta`, `agentes` (novo), `metodologia`, `envelope`.
3. O `/home/jean/metodologia.md` vivo receber a semente nova (núcleo, PO, arquiteta em três momentos, techlead, QA, situacionais), com backup `~/metodologia.md.bak-2026-10-27`. Sem isso a ponte usa a semente do repositório para o que falta e avisa; funciona, mas o contrato vivo da arquiteta continua o antigo, inteiro.
4. A web: `npm run implantar` da branch.
5. Nenhuma atividade da REIN rodando na hora da troca. As já abertas seguem como Arquiteta única até fechar.
6. A primeira atividade real pequena no laboratório, medindo custo por papel contra a P1 (US$ 31,94, 20 fases, 38 cartões).

## 7. Na VPS: a atividade de teste da REIN

Depois da implantação (§6) e de uma atividade pequena no laboratório, a régua de cada rodada de melhorias é **uma atividade fixa na REIN**, com o mesmo texto sempre, que percorre os três repositórios (Ctrle `api/v1`, Ctrle7Api, Ctrle7Web), usa todas as ferramentas e para no cartão do merge, sem merge. O pedido, o que cada agente deve fazer (gabarito), as metas e a limpeza estão em `docs/G29-ATIVIDADE-DE-TESTE-REIN.md`; leia a §7 dele (o que confirmar antes da primeira vez) e a §5 (como rodar).

O resumo do que você faz:

1. Cola o pedido da §1 do documento no chat do projeto REIN, sem mudar uma palavra. Responde só os cartões (a pergunta da PO com a opção recomendada, SPEC, plano, comandos no `teste05`).
2. No cartão do merge, **Devolver**, com o texto "Atividade de teste da régua: não faça o merge. Cancele a atividade." Nunca aprovar: o Ctrle é de outra equipe.
3. Mede com `npm run medir`. O script é um arquivo só, Node puro, sem dependência, e roda onde estiver a pasta da atividade:

```powershell
# no PC, com a pasta trazida da VPS (~/backlog/<slug>, com o sessao.jsonl dentro) ou com --sessao <cópia do arq-rein.jsonl>
npm run medir -- .\<pasta-da-atividade>
npm run medir -- .\<pasta-da-atividade> --contra .\<pasta-da-rodada-anterior>
npm run medir -- .\<pasta-da-atividade> --json > medida.json
```

```bash
# na VPS (o scp do script para ~/mikoshi-ponte/ é seu); aceita o slug inteiro ou um pedaço único dele
node ~/mikoshi-ponte/medir-atividade.mjs <slug>
node ~/mikoshi-ponte/medir-atividade.mjs <slug> --contra <slug-da-rodada-anterior>
```

O que esperar no relatório: um cabeçalho (custo total e por papel, condução em %, fases por origem, tentativas, triagens, reviews, QA, documentações, pendências, cartões ao Jean, observações por momento), a tabela das **pernas** (papel, modelo, sessão nova/retomada/fork, duração, custo), o **tempo de modelo × ferramenta × espera pelo Jean × parada** por perna, as esperas pelo Jean, as fases (dev, ciclo, teste, verificação, modelo), o **contexto por chamada** com ALERTA acima de 400 mil, as recusas por papel e ferramenta, a QA por critério e a conferência com o `atividade.json`. Os números têm de bater com o `atividade.json`; uma linha `DIVERGE` na última seção é defeito do script ou do log: anote.

Para ver o script funcionando sem a VPS: `npm run test:medir` (mais de cem casos sobre um JSONL montado à mão) e `npm run medir -- --raiz C:\Users\pierr\Documents\mikoshi-web\fixtures\raiz rein-2026-10-27-tarefas-vencidas-na-listagem` (a fixture viva da REIN, que a plataforma web usa nos testes).


## 8. Modo teste: a rodada sem clique e a régua (G30)

O desenho está em `docs/G30-MODO-TESTE.md`. Em resumo: a atividade de referência (§7) roda inteira com um dublê do Jean respondendo os cartões, não faz merge, e no fim mede, grava a medição e acrescenta uma linha na régua. Nada disto toca a atividade real de ninguém: a marca `teste` no `atividade.json` é o que liga o modo.

**Abrir uma rodada (pela CLI).** No PC ou na VPS, com a ponte no ar:

```
npm run teste -- iniciar --projeto rein --referencia rein-pendencia-na-os
npm run teste -- iniciar --projeto rein --referencia rein-pendencia-na-os --desde plano-aprovado --ate qa
```

Sem `--desde`/`--ate` é a rodada inteira (do pedido ao gate do merge). O comando grava o pedido da referência (`docs/referencias/<ref>/pedido.md`) como a web faz, e a atividade nasce com o selo TESTE e `teste.rodada` = N. Não há cartão para responder: o dublê aprova gates e escolhe a opção recomendada, e o gate do merge volta com "rodada de teste: sem merge".

**Ler a régua.** Cada rodada deixa uma pasta em `~/regua/<referencia>/rodada-N/` (`medicao.json`, `MEDICAO.md`, `juiz.json`, `JUIZ.md` e `instantaneos/`) e uma linha em `~/regua/<referencia>/REGUA.md`:

```
cat ~/regua/rein-pendencia-na-os/REGUA.md
```

As colunas: data, rodada, commit da plataforma, minutos sem espera (já sem as esperas pelo Jean e sem o ritmo do dublê), custo, condução em %, cartões (e quantos de comando), observações por momento (po, plano, tl, qa, fech), placar do gabarito mecânico ("40 de 57"), nota do juiz (média dos cinco agentes) e onde a rodada parou. O que a régua guarda é o que muda de uma rodada para a outra: se o placar cai, a coluna que mexeu diz onde olhar.

**Comparar rodadas.** As três leituras do G30 §6, todas sem modelo, sobre as atividades de teste (o slug de cada rodada fecha com `-teste-N`; elas ficam em `~/backlog` depois de fechadas):

```
npm run medir -- <slug-da-rodada-2> --contra <slug-da-rodada-1>
npm run medir -- <slug-ou-pasta> --gabarito docs/referencias/rein-pendencia-na-os/gabarito.json
npm run medir -- <slug-ou-pasta> --juiz
npm run medir -- <slug-ou-pasta> --diff-contra ~/regua/rein-pendencia-na-os/rodada-1
```

- `--contra` põe os números do cabeçalho lado a lado (com `--juiz`, também as notas do juiz por agente) e `--gabarito` confere a mecânica (seção 10, o placar).
- `--juiz` acrescenta a seção 11: a nota de 0 a 10 de cada agente (PO, Arquiteta, techlead, QA, fechamento) com o motivo, os ids do gabarito que a trajetória não cumpriu (PO-1, TL-2…), os que o resumo da trajetória não permitia conferir, e o resumo. Lê o `juiz.json` da pasta da atividade ou da régua; sem ele, diz "sem juiz" (o juiz roda no fim da atividade e leva alguns minutos). Na VPS o juiz precisa achar o `gabarito.md`: ele procura em `MIKOSHI_REFERENCIAS`, depois em `referencias/` ao lado de `juiz.mjs` e em `docs/referencias` do diretório corrente, então a pasta `referencias/<ref>/gabarito.md` tem de ir junto com a ponte; sem ele o juiz julga só as seis dimensões de sempre, e o `juiz-erro` do log avisa.
- `--diff-contra` acrescenta a seção 12: por repositório, os arquivos que o código tocou nesta rodada e na outra, as linhas, e as listas "tocou aqui e não lá". Lê `instantaneos/revisao-fechada/` (ou o último instantâneo) das duas rodadas; a rodada 0 não gravou instantâneos, então para ela vale a pasta da atividade com `fases/fase-N.diff`. Sem instantâneos o relatório diz isso e segue. É só informativo: não há diff "certo".

**Primeira rodada de verdade.** Ainda falta a rodada 1 em modo teste na REIN: as seções 11 e 12 só mostram dados depois dela (na cópia da rodada 0 saem "sem juiz" e "sem instantâneos").
