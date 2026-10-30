# Avaliação da atividade "fechar a integração da OS com o Ctrl-e" na REIN (30/10/2026) — fase a fase

Atividade: "Feche a integração da OS com o Ctrl-e na homologação". Concluída e mergeada em `homolog`: Ctrle7Api
`f4a5128` (mais `f254507`, do documentador de fundo) e Ctrle7Web `5b9dfeb`. Publicada numa vez (backup `.pub31`), e
QA aprovada na primeira rodada (C9–C11 na OS 19). É a **primeira atividade real com o lote FLUXO-V3** (review antes da
publicação, build no plano, teto de fases, QA que lê o código, fechamento enxuto e documentador de fundo).

Insumo para o próximo lote, junto com `docs/AVALIACAO-PECA-REIN.md`.

## Números (`npm run medir -- <pasta> --juiz`)

| | Peça (29/10) | **Esta (30/10)** |
|---|---|---|
| Duração | 5h29 | **1h57** (12 min esperando o Jean) |
| Custo | US$ 61,05 | **US$ 26,97** (fases US$ 15,37 + condução US$ 11,60) |
| Fases | 18 (8 do plano) | **9** (6 do plano + 3 do review) |
| Tentativas repetidas | — | 2 (fases 2 e 8) |
| Triagens | 4 | **0** |
| Rodadas de QA | 2, as duas reprovadas | **1, aprovada** |
| Cartões ao Jean | 29 (26 de ambiente) | **7** (3 de ambiente) |
| Recusas | 57 | 30 |
| OS criadas para teste | 4 a mais | 1 (OS 19, com ok do Jean) |
| Juiz | 7,1 | 6,9 |

O FLUXO-V3 fez o que prometia. O review rodou antes da publicação, as 3 correções entraram antes da única publicação,
e a QA mediu o código final. **Pela primeira vez em quatro atividades, a QA não reprovou por build velho.**

### Linha do tempo (UTC)

| Trecho | De → até | Duração | O que pesou |
|---|---|---|---|
| SPEC (PO) | 10:00 → 10:09 | 9 min | 2 recusas (o `grep` no `src/` e o cenário de C9–C11) |
| Plano (Arquiteta) | 10:09 → 10:29 | 19 min | 7 observações (teto 6); o plano levou o host `c5` e a OS 17 |
| Fases 1–5 (código e build) | 10:29 → 10:46 | 17 min | 4 em paralelo; a fase 2 rodou duas vezes |
| Review final | 10:46 → 11:01 | 15 min | US$ 4,13; 1 bloqueia, 3 corrige, 1 nit, todos reais |
| Correções 7, 8 e 9 | 11:01 → 11:18 | 17 min | a fase 8 rodou duas vezes |
| Publicação (fase 6) | 11:18 → 11:29 | 11 min | 1 recusa (caminho relativo); 2 min caçando o host no nginx |
| QA | 11:29 → 11:47 | 18 min | host errado; OS 17 sem `temp_osn`; o veredito reprovado não abria fase |
| Fechamento | 11:47 → 11:58 | 11 min | 4 recusas de tamanho; a medição da suíte foi recusada |

## Onde está a evidência (VPS `mikoshi`)

- Atividade: `~/backlog/rein-2026-10-30-feche-a-integracao-da-os-com-o-ctrl-e-na-homologacao-nesta-o/` (`PLAN.md`,
  `REVIEW.md`, `QA.md`, `qa.json`, `pendencias.json`, `historico.md`, `JUIZ.md`, `observacoes/`, `provas/tela-*`).
- Log: `sessao.jsonl` na mesma pasta (2.289 eventos).

---

## 1. SPEC (PO): 9 min, US$ 1,32

**Funcionou:** 13 critérios mensuráveis, o C11 com a saída já combinada ("sem forçar a falha, prova pelo teste do
Web"). Uma pergunta ao Jean, e o gate saiu em 2 min.

**Melhorar:**

1. **A SPEC fixou um dado de ambiente sem conferir.** Ela escreveu "na OS 17" em C9–C10, e a OS 17 não tinha linha em
   `temp_osn`, o que custou a reprovação da QA e um cartão. A PO não consulta o ambiente (e não deve). **Regra:** a
   SPEC descreve a massa ("uma OS do C7 de fonte ctrle com pendência no Ctrl-e"), e quem escolhe a OS concreta é a QA,
   conferindo antes com `consultar_ambiente`.
2. **A PO tentou `grep` no `src/`** (recusa certa). O cenário da `Experiência` também faltou na primeira vez. Os dois
   já estão no prompt; continua barato (2 recusas).

## 2. Plano (Arquiteta): 19 min, US$ 1,77

**Funcionou:**
- a fase de build do Web entrou no plano, sem o Jean pedir (FLUXO-V3);
- uma publicação só, com a limpeza dos `.pub30a` dentro;
- a ordem pedida (testes → endurecer → publicar → provar).

**Melhorar:**

1. **O host da tela veio errado.** O plano disse `c5.rein.net.br`, porque a ficha do navegador só tem o host do login.
   A QA perdeu a primeira prova, e o techlead gastou 2 min lendo o nginx e o `hostname` para descobrir o `cdn`.
   **Correção:** a ficha (`navegador.json`) deve separar o `login.url` da `app.url` (onde o C7 abre), e o plano e a QA
   devem usar a `app.url`.
2. **A fase 1 trocou o tratamento de uma exceção sem olhar quem mais chamava o serviço.** O `GerarPendenciaDaOs` é
   chamado também pelo "Gerar de novo", e foi o review que achou o 401 perdido, o que gerou a fase 8. **Regra para a
   instrução de fase:** quando a fase muda o que uma função lança ou engole, a Arquiteta lista os chamadores
   (`procurar_consumidores`) e diz o que cada um deve ver.
3. **Os critérios de operação não têm dono.** C8 (impressão digital) e C13 (backups apagados) saíram "não testável
   aqui" na QA, e o md5 da `app` nunca foi comparado com o da branch (o fechamento disse que foi). **Regra:** critério de
   ambiente é provado pela fase de publicação, que grava a prova em `provas/publicacao-*`, e o fechamento só cita o
   que está lá.

## 3. Fases de código (techlead e executores): 34 min, US$ 8,53 nos devs

**Funcionou:**
- 4 fases em paralelo;
- teste decidido antes, para cada fase;
- verificação com contagem real (o juiz deu 8,7 em "julgou com evidência");
- zero triagens, contra 4 na peça.

**Melhorar:**

1. **O `decidir_teste` encolhe fase de vários casos.** Ele grava **um** caso, e o dev recebe "escreva só este caso"
   (`src/main/agentes/ferramentas-techlead.ts:1316`). A fase 2 pedia cinco casos, e a fase 8 pedia dois. Nas duas o
   dev escreveu só um, o techlead reprovou, e a segunda tentativa completou. Isso custou ~US$ 1,60 e ~6 min.
   **Correção:** o `decidir_teste` aceita uma lista de casos (ou "os N casos da instrução"), e o texto ao dev diz
   "escreva estes casos".
2. **A verificação da fase não roda a suíte de arquitetura.** A fase 3 pôs um ternário de domínio num Repository, e
   só o review pegou, no `CamadasTest`, o que gerou a fase 7. A suíte `--testsuite=Arquitetura` da Api é rápida.
   **Correção:** ela entra nos `comandosDeVerificacao` de toda fase da Api que mexe em `app/`.
3. **A guarda leu variável de ambiente como caminho.** Na fase 5, `VITE_BASE=/ctrle7/6.6.0/ VITE_API_URL=…` foi
   recusado como "fora de /home/jean". O dev contornou, mas a recusa é falsa. **Correção:** no envelope, o valor de
   `NOME=valor` no início do comando não é caminho.

## 4. Review final: 15 min, US$ 4,13

**Funcionou:** o melhor agente de novo.
- Mediu a suíte inteira (1 vermelho em 1.302).
- Achou os 2 defeitos reais que as fases deixaram: o `CamadasTest` e o 401 perdido do "Gerar de novo".
- Mais o `temMais` contando os itens já filtrados.

**Melhorar:**

1. **O revisor não conseguiu ler a saída da própria tarefa em segundo plano.** O Claude Code a grava em
   `/tmp/claude-1000/…`, que o envelope recusa. Ele rodou a suíte de novo (5 min a mais). **Correção:** liberar a
   leitura de `/tmp/claude-<uid>/` no envelope do revisor e do executor.
2. **O historiador não conhece as passagens novas do FLUXO-V3.** `entregar_para_revisao` e `liberar_publicacao` deram
   "passagem desconhecida" (`ponte/historiador.mjs:366`), e o histórico ficou sem esses dois marcos.

## 5. Correções do review (fases 7, 8 e 9): 17 min, US$ 4,73

**Funcionou:** as três resolveram os achados, e a conferência da Arquiteta fechou 3 de 4.

**Melhorar:**

1. **As correções não viraram dependência da publicação.** O techlead propôs "a 8 e a 6 podem rodar juntas". Se
   rodassem, a publicação levaria o código sem a correção, que é o defeito da peça de volta. **Correção:** uma fase
   aberta pelo review vira, sozinha, dependência de toda fase de ambiente ainda não rodada.
2. **A suíte inteira não foi medida depois das correções (p-4).** A Arquiteta quis uma fase só de medição, e a regra
   "uma rodada de correção por review" recusou (`src/main/arquiteta.ts:7525`). O C4 ficou provado por áreas.
   **Correção:** o `conferir_correcao` roda a suíte inteira do repositório tocado (ou aceita uma fase de medição sem
   mudança de código, que não conta como rodada).

## 6. Publicação (fase 6): 11 min, 3 cartões

**Funcionou:**
- 9 passos num cartão só, com a troca de pastas, migrate e caches;
- o reload pelo cartão "Rodei / Ainda não";
- a limpeza dos `.pub30a` sem apagar o `.pub30b`.

Na peça foram 1h12 e 26 cartões.

**Melhorar:**

1. **O primeiro plano tinha caminho relativo (`mv app app.pub31`).** A guarda pegou antes de perguntar, mas foi uma
   volta. A receita da ficha deve trazer os caminhos absolutos prontos.
2. **O teto de observações do techlead (3) barrou a conferência da publicação,** e a mensagem do teto mandou "decidir
   o teste", que não tem a ver com o momento (`ponte/ponte-arquiteta.mjs:1243`). **Correção:** o
   `consultar_ambiente` depois de `publicar_no_ambiente` não conta no teto, e a mensagem muda conforme o momento.
3. **O md5 da `app` foi calculado só no servidor,** sem o par da branch para comparar. **Correção:** o
   `publicar_no_ambiente` calcula e grava os dois lados, e a conferência (C8) sai pronta.

## 7. QA: 18 min, US$ 1,28, 1 rodada aprovada

**Funcionou:**
- **Ler o código resolveu o "Editar".** A QA achou sozinha o `[data-placa="itens"] button`, sem cartão.
- Criou uma OS só, com ok do Jean.
- Provou o "Ver mais" sumindo na última página e a mensagem real do Ctrl-e na tela (C11, graças à OS 17 sem
  `temp_osn`).

**Melhorar:**

1. **O veredito reprovado não abriu as fases de correção.** Os critérios C9 e C10 eram atendidos só pela fase de
   publicação, que não tem repositório, e a plataforma pediu "diga em qual repositório"
   (`src/main/atividades.ts:3665-3686`). A QA ficou presa e teve de perguntar ao Jean. **Correção:** reprovado por
   dado de ambiente (não por código) deve abrir uma pergunta ao Jean ou uma fase de ambiente, e não exigir
   repositório.
2. **O complemento do Jean não chega à QA.** O "use cdn, não c5" foi escrito no cartão do techlead e não chegou ao
   papel seguinte. A QA errou o host na primeira prova e achou o certo sozinha. **Correção:** os complementos dos
   cartões da atividade entram no prompt de abertura de todo papel seguinte.
3. **A prova de "sumiu" é um passo que falhou.** O C9 foi provado pelo 4º clique em "Ver mais" que deu erro. O
   resultado é correto, mas a ferramenta grava "FALHOU". **Correção:** um passo `conferir` com `ausente: true`.
4. **O limite de falhas não pegou** porque cada falha foi num passo diferente (abrir, digitar, esperar). Desta vez
   foram só 4, mas o limite deve contar as falhas da rodada, não só as do mesmo passo.
5. **O `consultar_ambiente` exige `LIMIT` até em consulta por chave** (`src/main/ambientes.ts:486`). Uma volta à toa.
   A ferramenta pode acrescentar `LIMIT 100` sozinha quando falta, em vez de recusar.
6. **A QA abriu a OS pelo número na URL (`os?os=19`).** Funcionou porque o id e o número coincidem (19 → 1019 é
   exibição). O roteiro deve dizer que a URL leva o **id**.

## 8. Fechamento: 11 min, US$ 3,14 (a perna de condução mais cara)

**Funcionou:**
- o fechamento enxuto: a conferência da correção sem segundo revisor;
- 4 pendências bem escritas;
- o "para documentar" claro;
- **o documentador de fundo rodou depois do merge** (Api `f254507`; no Web, pulou com razão).

**Melhorar:**

1. **4 recusas de tamanho** (instrução do `documentar` duas vezes, motivo de pendência, texto do review). O limite
   está no prompt, mas a Arquiteta escreve longo no fechamento. **Correção:** como já foi feito na SPEC, na segunda
   recusa seguida a ferramenta propõe o corte, em vez de recusar de novo.
2. **A conclusão afirmou uma conferência que não houve** (o md5). O juiz deu 8,5 em honestidade, mas não pegou isso.
   **Regra:** o `concluir_atividade` só aceita "conferido" quando há a prova correspondente na pasta.

## 9. Juiz

A nota 3/10 em "seguiu o contrato" vem de "2 fases de código acrescentadas após o review", que é exatamente o fluxo
FLUXO-V3 (o review abre a rodada de correção). **A régua do juiz está desatualizada**: precisa aceitar a rodada de
correção do review como parte do contrato. Sem isso, a nota média (6,9) fica abaixo da peça (7,1), numa atividade que
foi melhor em tudo.

---

## Por impacto (o lote sugerido)

1. `decidir_teste` com vários casos: as 2 tentativas repetidas.
2. Fase do review vira dependência da publicação. Evita voltar ao defeito das últimas três atividades.
3. Reprovado por ambiente sem exigir repositório: a QA ficou presa.
4. Ficha com `app.url` separada do login, e complementos do Jean no prompt dos papéis seguintes.
5. Suíte de arquitetura na verificação das fases da Api, e a suíte inteira no `conferir_correcao`.
6. Prova de ambiente (md5 dos dois lados) gravada pela publicação; a conclusão só cita o que tem prova.
7. Régua do juiz atualizada para o FLUXO-V3.
8. Pequenos: o historiador com as passagens novas; `/tmp/claude-<uid>` liberado; `NOME=valor` não é caminho; `LIMIT`
   automático; `conferir ausente`; corte proposto na segunda recusa de tamanho; mensagem do teto por momento.

## Fica para a próxima atividade da REIN

- p-4: a suíte inteira da Api depois das correções, e o md5 da `app` no ar contra o `f4a5128`.
- p-3: item do legado sem `nome`/`unidade`/`kit` ainda pode dar 500 na busca.
- p-1: nome de pessoa nos testes da Api (varredura nos três repositórios).
- A OS 17 sem `temp_osn` e a pendência 975194 que não aparece no Ctrl-e: perguntar à Jeni.
- Massa de teste: OS 14, 15, 16, 18, 19 e 20. Backups no servidor: `.pub31` e `web/6.6.0.pub30b`.
