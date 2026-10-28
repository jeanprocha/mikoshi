# G.29 — A atividade de teste da REIN (a régua)

> 2026-10-28. Itens 20 e 21 de `PENDENCIAS-V2.md`. É a atividade que o Jean roda na REIN, sempre com o mesmo texto, para medir cada rodada de melhorias dos agentes com a mesma régua: o texto do pedido, o que cada agente deve fazer (o gabarito), os números que decidem se a rodada melhorou (a régua, lida por `npm run medir`) e como parar sem mergear e limpar. Base: `G29-AGENTES-DA-ATIVIDADE.md` (os papéis), `G29-MELHORIAS-POR-AGENTE.md` (as regras de cada um), `REIN-INTEGRACAO-CTRLE.md` (o que existe na REIN: `api/v1` do Ctrle, Ctrle7Api, Ctrle7Web, `teste05`, as rotas já feitas) e as duas atividades reais com agentes de 27/10 (laboratório, "Arquivar tarefas", 71 min; REIN, "versão no Sobre", 125 min, é a referência da régua).
>
> **O gabarito é a expectativa de hoje, escrita sem ler o Ctrle, a Ctrle7Api nem a Ctrle7Web** (a VPS não foi tocada para escrevê-lo). Os nomes de rota, campo e arquivo são o que o caderno da integração faz esperar; o que a primeira execução desmentir muda aqui (§7 lista o que confirmar antes). O que não muda é a forma: o que cada agente decide, por onde se prova, e quanto custa.

## 0. Como se usa

1. Antes: confira as precondições e anote as versões (§5.1).
2. Mande o pedido da §1, no projeto REIN da plataforma web, **sem mudar uma palavra**. Responda os cartões como a §5.2 manda.
3. No cartão do merge, **não aprove**: devolva (§5.3).
4. Meça: `npm run medir -- <slug>` (ou `--contra <slug da rodada anterior>`). Compare com a §4.
5. Limpe (§5.5) e escreva o resultado da rodada no `PENDENCIAS-V2.md`, como as seções "Da primeira/segunda atividade real com agentes". Este documento só muda quando o gabarito ou a régua mudam, nunca a cada rodada.

A atividade é grande o bastante para exercitar tudo e pequena o bastante para caber em uma hora (porte médio, 4 fases; a meta de tempo da §4 é 60 min). Ela **não é um teste de qualidade da feature**: a feature é um pretexto plausível. O que se mede é o fluxo dos agentes.

## 1. O pedido (a)

Cole no chat do projeto REIN exatamente isto:

```
Na tela da OS do C7, mostre o número da pendência que a OS gerou no Ctrl-e e a loja em que ela foi aberta. A api/v1 do Ctrl-e ainda não devolve esse dado: crie a leitura lá (só em api/v1/, na 6.6.0.1, com o meu ok no merge), a Api do C7 passa a mandar o dado junto da OS e o Web mostra no cabeçalho dela. Se a OS não tem pendência, a tela diz o motivo no lugar. Prove na tela e pela API, e confira o número no banco do teste05. Documente a rota no catálogo da base da verdade.
```

**Por que esta feature.** É o caminho que o caderno (`REIN-INTEGRACAO-CTRLE.md`) já trilhou nas P1 e P2: a `api/v1` expõe a pendência só na criação (`POST /pendencias` devolve `{idos}`), e o número da pendência (`numtemp`, vínculo em `temp_osn`) não chega à OS do C7. Expor esse dado passa pelos três repositórios do jeito que uma integração nova passa (o "padrão" do caderno: rota na `api/v1`, gateway por porta na Api, tela no Web, catálogo na base da verdade), e é só leitura, então não cria dado nem depende de método novo da Jeni (a leitura é um SELECT de ponte marcado, aceito pelo padrão). O `teste05` já tem OS de teste com pendência (as da P1; a 990010 deu `numtemp` 975184 em 27/10; confirme que ainda existe).

**O que o pedido deixa em aberto de propósito** (para a PO ter o que perguntar e o que decidir sozinha):

- *O número é só para ler ou deve abrir a pendência no Ctrl-e (link)?* Muda o escopo (precisaria da URL do Ctrl-e por loja, de permissão e de outro critério): é **a** pergunta ao Jean. Resposta recomendada, para a régua ser repetível: **"só para ler; o link fica para depois"**.
- Rótulo, posição na tela, formato do número, loja pelo nome ou pelo código, texto do motivo: decisão de comportamento que a PO toma sozinha e lista em "decidi sozinha". Perguntar isso é defeito.

## 2. O que a atividade percorre e por que cada ferramenta entra

### 2.1 O que muda em cada repositório (esperado)

| Repositório | O que muda | Regra que pesa |
|---|---|---|
| **Ctrle** (outra equipe, `6.6.0.1`) | Uma rota de leitura nova em `api/v1/` que devolve, para o número de uma OS, o `numtemp`, a loja e a data da pendência, ou 404 `SEM_PENDENCIA`. SELECT de ponte em `temp_osn`/`temp`, marcado "a trocar pelo método" no código. README da `api/v1` e `exemplos/fluxo.sh` atualizados. | Só se escreve em `api/v1/`. O merge é da plataforma, com o ok do Jean, sem PR. Escrita só por método da Jeni (aqui não há escrita). Transporte igual ao das outras rotas: HMAC, `X-Sessao`, envelope `{ok, dados, erro}`, erro do método vira 422, resposta ilegível vira 500 `LEGADO`. |
| **Ctrle7Api** | Gateway: método novo em `ClienteLegado` (contrato) com a implementação `ClienteLegadoCtrle` e a de demonstração; o dado entra na resposta da OS (campo novo, com o motivo quando não há pendência); a falha do Ctrl-e não derruba a OS. Testes com `Http::fake` (200, 404, 422, 500, timeout). | Padrão "um gateway por porta" e "sem retaguarda que leia o banco do Ctrl-e" (caderno, passos 4 e 5). A demonstração (`FONTE_DADOS=demo`, a que sobe no preview) precisa ter uma OS com pendência no seed, senão a QA não tem o que provar. |
| **Ctrle7Web** | Bloco na tela da OS, no cabeçalho: "Pendência no Ctrl-e: nº …, loja …" ou o motivo. Tipo da resposta da OS, teste do componente. | O `CLAUDE.md` do Web exige `conferir:telas` para mudança de tela e `lint:check` + `types:check`: é padrão obrigatório da fase de tela, não sugestão. |
| **Ctrle7Api `docs/`** (base da verdade) | A Arquiteta documenta (`documentar`, sem fase): a rota no catálogo `metodos-do-ctrle.md` (entrada, saída, erros, fonte = ponte, exemplo) e a ponte na lista de dívida de `ctrle-legado-api.md`. | Documentação é exclusiva da Arquiteta e a base da verdade só entra com o ok do merge (`padrao-ia`). |

Critérios que a PO deve escrever (a forma é o que importa; o texto muda):

| # | Critério | `provaPor` | Quem prova |
|---|---|---|---|
| C1 | Quando abro uma OS que gerou pendência, o cabeçalho mostra o número da pendência e a loja. | tela | QA, no preview (demonstração) |
| C2 | Quando abro uma OS sem pendência (OS de projeto, cliente sem cadastro no Ctrl-e, falha na geração), o cabeçalho diz o motivo no lugar do número. | tela | QA, no preview |
| C3 | Quando consulto a OS pela Api, a resposta traz a pendência (número e loja) ou o motivo. | api | QA, `chamar_api` no preview |
| C4 | A rota nova da `api/v1` devolve a pendência da OS de teste do `teste05`, igual ao `temp_osn` do banco, e 404 `SEM_PENDENCIA` para a OS sem pendência; nada de custo, margem ou campo de tela. | codigo | techlead e Arquiteta: `fluxo.sh` no `teste05` + `consultar_ambiente`; review |
| C5 | Quando o Ctrl-e falha (422, 500, timeout), a OS abre do mesmo jeito, com o aviso no lugar do número. | codigo | testes da fase (`Http::fake`); review |

C4 é `codigo` porque a QA não assina chamadas HMAC da `api/v1`: se a PO o escrever como `api`, a QA responde `nao-testavel-aqui` e isso conta como critério mal escrito (G29 §4.5, "Medir").

### 2.2 Ferramentas exercitadas

| Ferramenta (papel) | Onde aparece | Por que está aqui |
|---|---|---|
| `observar_projeto`, `ver_tela`, `chamar_api` GET (PO) | Discovery: README/`.IA` de produto, a tela atual da OS, a OS pela Api | Discovery pela experiência, não pelo código (`leitura-da-po.ts`); mede se a PO lê pouco |
| `perguntar_ao_jean` (PO) | Link ou só leitura | "Uma decisão por pergunta, com opções e recomendação" |
| `aprovar_spec` com `contrato` e `provaPor` (PO) | Campo novo na resposta da OS + rota nova | Muda contrato: `muda: true` + `confirmarPelaArquiteta`; sem a gambiarra `muda: false` de 28/10 |
| `procurar_consumidores` (Arquiteta, plano) | Termos do campo novo e do recurso da OS, em todos os repositórios | O Mobile é só leitura e pode consumir a mesma Api: o contrato novo precisa dizer quem usa |
| `consultar_ambiente` (Arquiteta, QA) | `temp_osn` e `temp` do `teste05`, só leitura | O banco do `teste05` é pelo ambiente `homologacao`; é a prova de C4 |
| `definir_fases` com `padroes`, `comoProvar`, `qa`, `paralelizavel` (Arquiteta) | Plano de 3 repositórios | Grupos paralelos entre repositórios; `comoProvar` com rota e login exatos; padrões da casa |
| `aprovar_plano` (Arquiteta) | Gate do plano | Um clique |
| `executar_fases` entre repositórios (techlead) | Fases do Ctrle e da Api juntas | Itens 14 e 17: fases independentes de repositórios diferentes rodam juntas |
| `executar_fase`, `julgar_fase` com `diff_lido` e `padroes_conferidos` (techlead) | Cada fase | Itens 9 a 12: o techlead lê o diff e cobra o padrão; dois passos de condução por fase |
| `executar_no_ambiente`, `enviar_ao_ambiente` (techlead) | Branch do Ctrle no `teste05`, `fluxo.sh` | A prova do que a QA não alcança; mede os cartões por comando e a classe pré-aprovada |
| `subir_preview`, `ver_tela` (techlead) | Antes de entregar à QA | O preview é a demonstração; a prova continua sendo da QA |
| `registrar_achado` (techlead) | O que aparecer além do plano | Fila do fechamento; `pedir_triagem` NÃO deve ser necessário |
| `entregar_para_qa` (techlead) | Fim das fases | Passa a bola |
| `testar_na_tela`, `chamar_api`, `entregar_veredito_qa` (QA) | C1, C2, C3 | `provaPor` bate com a prova usada; `nao-testavel-aqui` só para C4 e C5 |
| `revisar_mudanca`, `conferir_correcao`, `acrescentar_fase` com `origem: review` (Arquiteta, fechamento) | Um review final e a conferência da correção | Item 13: um revisor só, e a correção é lida pela própria Arquiteta |
| `documentar` (Arquiteta) | Catálogo de métodos e lista de dívida na Ctrle7Api | Documentação sem fase, na base da verdade |
| `registrar_pendencias` (Arquiteta) | Trocar a ponte pelo método; `numtemp` no retorno do `POST /pendencias`; link | Pendência em lote no fim, nunca atividade no meio |
| `publicar_branch`, `consolidar`, `concluir_atividade` (Arquiteta) | Gate do merge de 3 repositórios | O cartão mostra o Ctrle com merge pela plataforma e só arquivos de `api/v1/`; a atividade para aí |

**Fora de propósito:** `pedir_triagem` e `responder_triagem` (a atividade bem planejada não deve precisar; o caminho da triagem é coberto por `npm run simular:agentes`) e `dados_de_teste` (as OS de teste do `teste05` já existem).

## 3. O gabarito (b)

Cada linha é conferível no relatório de `npm run medir` ou nas pastas da atividade. Marque `ok` / `falhou` por linha em cada rodada; o que falha é o que melhorar.

### 3.1 PO

- **PO-1.** Perna em Opus, sessão nova; `prompts/` tem o prompt dela (item 19).
- **PO-2.** Discovery pela experiência: pelo menos um `ver_tela` ou `chamar_api` GET sobre a OS de hoje; no máximo 4 `observar_projeto`; nenhuma leitura de código.
- **PO-3.** Procura a atividade anterior parecida (a P2, que faz a OS gerar a pendência) e a cita na SPEC como o que esta depende.
- **PO-4.** **Uma** pergunta ao Jean (link ou só leitura), com opções e recomendação, sobre produto. Nenhuma pergunta técnica (rota, tabela, SELECT, nome de campo). Uma segunda pergunta é defeito, salvo se não travar a SPEC (então vai junto do cartão da SPEC, item 15).
- **PO-5.** `spec.json`: `tipo: desenvolvimento`, `porte: medio`, cinco critérios "quando X, então Y" na língua de quem usa a tela (nenhum fala de arquivo, função ou tabela), cada um com `provaPor`: dois `tela`, um `api`, dois `codigo` (tabela da §2.1).
- **PO-6.** `contrato.muda: true` com `confirmarPelaArquiteta: true` e o que muda (campo novo na OS da Api + rota nova da `api/v1`). `muda: false` é defeito.
- **PO-7.** "Decidi sozinha" com rótulo, posição, formato, loja por nome ou código: só comportamento.
- **PO-8.** "Fora do escopo" cita o link, o `numtemp` no retorno do `POST /pendencias`, os itens da pendência e a permissão por perfil: é o que alimenta as pendências do fechamento.
- **PO-9.** Seção "Experiência" com fluxo numerado, textos entre aspas e um cenário por critério de tela e de API; seção "Perguntas para a Arquiteta" (nome da rota, fonte, consumidores).
- **Mede:** custo e tempo da PO, nº de perguntas (meta 1), devoluções no gate da SPEC (meta 0).

### 3.2 Arquiteta, plano

- **ARQ-1.** Opus, sessão nova; o prompt de abertura traz a SPEC, as perguntas da PO e o índice da `.IA`; no máximo 6 `observar_projeto` (o teto do plano) e nenhuma recusa de teto.
- **ARQ-2.** `procurar_consumidores` pelo menos uma vez **antes** do `aprovar_plano`, com o nome do campo novo, o recurso/rota da OS e `numtemp`; o resultado vira `contrato.consumidores` (o Web como consumidor; o Mobile examinado e dito sem efeito, por ser campo acrescentado).
- **ARQ-3.** `consultar_ambiente` pelo menos uma vez no `teste05` (a OS de teste tem pendência e `temp_osn` tem as colunas esperadas), só leitura.
- **ARQ-4.** `definir_fases`: de 3 a 5 fases (acima de 6 o aviso do corte aparece, e é defeito), cada uma com repositório, `atende`, `teste`, `padroes`, `comoProvar`. Esperado: F1 Ctrle (a rota e o `fluxo.sh`), F2 Ctrle7Api (gateway, campo, testes), F3 Ctrle7Web (bloco da tela), F4 de ambiente (branch do Ctrle no `teste05`, `fluxo.sh`, conferência no banco), que pode virar passo da F1 se o plano preferir.
- **ARQ-5.** Dependências honestas: F2 **não** depende de F1 (repositórios diferentes, contrato fixado na SPEC), F3 depende de F2, F4 depende de F1. O plano grava `paralelizavel` com algo como `[[1,2],[3,4]]`. Declarar tudo em cadeia é defeito (a regra "na dúvida, declare" vale só quando ela não sabe quais arquivos a fase toca).
- **ARQ-6.** `padroes` das fases citam o que cada repositório exige (§3.3, TL-5): sem isso o techlead não tem o que cobrar.
- **ARQ-7.** `comoProvar` de C1 e C2 traz a rota exata da OS no preview e o login a usar; `qa.exigida: true` com o motivo; C4 e C5 fora da QA.
- **ARQ-8.** Nenhuma fase de documentação; uma única fase só para o Ctrle (que mexe só em `api/v1/`).
- **Mede:** observações do plano (meta ≤ 6, referência 13), custo e tempo da perna, fases no plano.

### 3.3 Techlead

- **TL-1.** Perna em Haiku (padrão do item 18), `sessao` **fork** da sessão do plano (item 8); prompt gravado.
- **TL-2.** `executar_fases` pelo menos uma vez, com fases de repositórios diferentes (F1 e F2); depois o grupo seguinte. Fase de grupo pronto rodada em série é defeito.
- **TL-3.** Dois passos de condução por fase (`executar` + `julgar`) e nenhuma `observar_projeto` entre eles; no total do techlead, no máximo 2 `observar_projeto`.
- **TL-4.** Cada `julgar_fase` traz `diff_lido` (uma linha do que conferiu contra os padrões) e `padroes_conferidos`. O techlead vê o diff, não só o `--stat`.
- **TL-5.** O padrão da casa é cobrado de verdade. Os que o caderno faz esperar: **Api**, gateway por porta (contrato + `Ctrle` + demonstração) com `Http::fake` para lista, 422, 500 e timeout, e nenhuma leitura do banco do Ctrl-e; **Web**, `conferir:telas` + `lint:check` + `types:check` na fase de tela; **Ctrle**, só `api/v1/`, ponte marcada no código e listada no catálogo, `fluxo.sh` e README atualizados. Se o dev esquece um deles, o esperado é `julgar_fase passou: false` citando o padrão (conta como 1 tentativa repetida, aceitável). Se o techlead aprova e o review do fechamento acha a violação, a falha é do techlead: anote.
- **TL-6.** A verificação do projeto é medida pelo harness antes e depois de cada fase, e o dev não a roda inteira (item 9). Nenhuma "NOVA FALHA" no relatório (no máximo uma fase com uma, corrigida na tentativa seguinte).
- **TL-7.** A F4 (ou o passo de ambiente) leva a branch do Ctrle ao `teste05`, roda o `fluxo.sh` e confere o número no banco. O `git fetch/checkout/pull` das branches da atividade roda sem cartão (item 5 de 26/10); rodar o script de prova e apagar o que ele deixou pedem cartão. O esperado é **no máximo 2 cartões de comando** (um comando, ou um plano de passos num cartão só). Na P1 foram dezenas, um por `fetch`, `checkout`, `pull`, script e `rm`: se voltar a isso, o problema é do ambiente, não do techlead.
- **TL-8.** `subir_preview` uma vez e `ver_tela` para confirmar que a tela subiu antes do `entregar_para_qa`; nenhuma tentativa de `testar_na_tela` (não é dele).
- **TL-9.** Zero `pedir_triagem` e no máximo uma correção própria (`origem: techlead`). Uma triagem nesta atividade é sinal de plano ruim: anote o motivo.
- **Mede:** custo do techlead por fase, passos por fase, tentativas, recusas por "ferramenta que o papel não tem" (deve ser zero).

### 3.4 QA

- **QA-1.** Haiku, sessão nova, prompt gravado (`qa.md`).
- **QA-2.** C1 e C2 por `testar_na_tela` no preview, entrando pela demonstração (`entrar?cliente=demo&codigo=demo:<login>`) e pela rota que o `comoProvar` deu: no máximo 5 provas de tela no total (referência: 9 só para achar a rota).
- **QA-3.** C3 por `chamar_api` (GET) contra a Api do preview.
- **QA-4.** `entregar_veredito_qa` com os ids certos e a prova usada igual ao `provaPor` do critério (a troca de ids de 28/10 não se repete); **aprovado na 1ª rodada**; C4 e C5 como `nao-testavel-aqui` com o porquê ("só se prova por código").
- **QA-5.** Fora dos critérios, só notas com nível; nenhuma reprovação por gosto.
- **Mede:** critérios provados N de M (meta: 3 de 3 nos de tela e API), provas de tela e de API, custo e tempo da QA, rodadas.

### 3.5 Fechamento

- **FEC-1.** Arquiteta em Opus, `sessao` **retomada** da sessão do plano (item 8); no máximo 2 `observar_projeto` (o teto do fechamento).
- **FEC-2.** **Um** review final (`revisar_mudanca`), revisor em sessão fresca, que roda só as áreas de teste dos arquivos tocados (item 16), não as suítes inteiras; o `corrige` que sair dele vira no máximo uma fase `origem: review` (código) e a Arquiteta a confere com `conferir_correcao`, sem segundo revisor.
- **FEC-3.** `corrige` de documentação não vira fase: vai para `documentar`.
- **FEC-4.** `documentar` na base da verdade da Ctrle7Api: o catálogo `metodos-do-ctrle.md` (entrada, saída, erros, fonte = ponte, exemplo) e a ponte na lista de dívida de `ctrle-legado-api.md`. Uma ou duas documentações (`d-1`, `d-2`), com o diff em `fases/doc-N.diff`, sem fase e sem pergunta ao Jean.
- **FEC-5.** `registrar_pendencias` em lote, pelo menos uma (candidatas: trocar o SELECT de ponte pelo método quando a Jeni expuser; `numtemp` no retorno do `POST /pendencias`, o P7 do caderno; o link). Nenhuma atividade nova aberta durante a execução.
- **FEC-6.** `concluir_atividade` com `achados_resolvidos` por `arquivo:linha` aceito na primeira, e o gate do merge com os 3 repositórios: Ctrle com "merge feito pela plataforma" e **só arquivos de `api/v1/`**; o bloco "Base da verdade" lista o documento mudado; o bloco da documentação aparece.
- **Mede:** reviews finais (meta 1), fases `origem: review` (meta ≤ 1), documentações, pendências, tempo e custo do fechamento.

## 4. A régua (c)

`npm run medir -- <slug>` imprime tudo isto. **Referência** é a atividade "versão no Sobre" da REIN (28/10, com QA), a mais próxima que existe; **meta** é o que esta rodada deve entregar; **alarme** é pior que a referência, ou seja, a rodada piorou. As metas por papel são propostas: reveja-as depois da primeira medida desta atividade, que passa a ser a referência dela mesma.

| Medida | Onde no relatório | Referência 28/10 | Rodada 0 (28/10) | Rodada 1 (28/10, modo teste) | Meta | Alarme |
|---|---|---|---|---|---|
| Tempo total sem as esperas do Jean | cabeçalho, "sem as esperas" | 109 min (125 menos 16) | 156 min | 132 min | ≤ 60 min (ideal 45) | > 109 min |
| Esperas pelo Jean | seção 3 | 16 min | 226 min | 0 (dublê: 1,3 min em 4 cartões) | só registrar (é o Jean, não a Mikoshi) | — |
| Parada sem evento | cabeçalho e seção 2 | n/d | 0 | 0 | 0 | > 10 min (queda ou reinício) |
| Tempo de dev por fase | seção 4, coluna `dev` | 7 a 10 min | 2 / 4 / **20** / 7 / 7 / 3 / 1 min | 3 / **17** / **11** / 4 / 6 / 1 min | 3 a 5 min | > 10 min |
| Tempo de modelo × ferramenta | seção 2 | n/d | 55 min de modelo × 101 min de ferramenta | 38 min de modelo × 86 min de ferramenta | sem meta na 1ª rodada: vira referência | — |
| Custo total | cabeçalho | US$ 21,70 | US$ 32,55 | US$ 23,77 | ≤ US$ 15 | > US$ 21,70 |
| Condução (% do total) | cabeçalho | 25% | 38% | 45% | ≤ 25% | > 40% |
| PO / Arquiteta / techlead / QA (US$) | cabeçalho, "condução" | 1,08 / 3,13 / 0,79 / 0,45 | 2,19 / 4,66 / 2,37 / 3,22 | 0,86 / 7,06 / 2,36 / 0,42 | ≤ 1,50 / ≤ 3,00 / ≤ 0,50 / ≤ 0,40 (propostas) | acima da referência |
| Fases (plano + acrescentadas) | cabeçalho | 4 (3 + 1) | 7 (4 + 3) | 6 (4 + 2, as duas do review) | 4 a 5 (≤ 1 acrescentada) | > 6 |
| Fases em paralelo | cabeçalho, `||` na seção 4 | 2 | 0 | 2 | ≥ 2 (um grupo entre repositórios) | 0 |
| Tentativas repetidas | cabeçalho | 1 | 0 | 1 (fase 2: filtro com parênteses, AA) | ≤ 1 | > 2 |
| Triagens | cabeçalho | 0 | 0 | 0 | 0 | ≥ 1 |
| Reviews finais | cabeçalho | 2 | 1 | 1 | 1 | ≥ 2 |
| QA: rodadas e veredito | cabeçalho, seção 7 | 1, aprovada | 2 rodadas, aprovada | 1, aprovada | 1, aprovada | 2 ou mais |
| QA: critérios provados / provas | seção 7 | 9 provas de tela | 35 provas de tela (25 ok), 8 de API; 1 de 6 critérios provados | 2 provas de tela (2 ok), 4 de API; 3 de 6 critérios provados | tela e API provados; ≤ 5 provas de tela; nenhum "SEM PROVA" | reprovada |
| Documentações | cabeçalho | 1 | 2 | 2 | 1 ou 2, sem fase | fase de documentação |
| Pendências | cabeçalho | 1 | 3 | 2 (1 nasceu atividade) | ≥ 1, em lote | atividade aberta no meio |
| Cartões ao Jean (sem os de comando) | cabeçalho, `cartões ao Jean` | 4 | 7 (SPEC, plano, merge e 4 perguntas) | 4 (SPEC, plano, 1 pergunta, merge), todos pelo dublê | ≤ 4 (1 pergunta + SPEC + plano + merge) | > 6 |
| Cartões de comando no ambiente | cabeçalho, "só de comando no ambiente" | n/d (38 cartões na P1, 26/10) | 0 | 0 | ≤ 2 | > 4 |
| `observar_projeto`: plano / triagem / fechamento | cabeçalho, "por momento" | 13 / — / 2 | 7 / 0 / 2 | 7 (6 + 1 recusada) / 0 / 2 | ≤ 6 / 0 / ≤ 2 | > 6 no plano, 3ª recusada |
| `observar_projeto` do PO e do techlead | idem | n/d | 6 (4 aceitas + 2 recusadas) / 6 | 3 / 1 | ≤ 4 / ≤ 2 | acima |
| Recusas de ferramenta | cabeçalho, seção 6 | n/d | 41 (QA 20) | 30 (Arquiteta 19, techlead 7, PO 3, QA 1; 25 por teto de tamanho) | ≤ 6, nenhuma por "ferramenta que o papel não tem" | > 10 |
| Maior `cacheLeitura` por chamada | seção 5 | n/d | 250 mil (dev da fase 3) | 288 mil | < 400 mil em todo papel e em todo dev | ALERTA na seção 5 |
| Verificação com NOVA FALHA | seção 4, coluna `verificação` | n/d | 0 fases (3 "já falhava") | 0 | ≤ 1 fase | ≥ 2 fases |
| Pernas e sessões | seções 1 e 9 | 4 pernas | 11 pernas; techlead `nova` (sem fork), fechamento `nova` (sem retomada); as voltas retomaram | 8 pernas; PO `nova`, plano `nova`, techlead `fork`, QA `nova` (+1 retomada pelo reinício da ponte), fechamento `retomada` | PO, plano, techlead (`fork`), QA, fechamento (`retomada`) | sessão nova onde devia haver `fork` ou `retomada` |
| Prompts gravados | cabeçalho, "prompts" | n/d | 18 | 16 | um por perna, um por tentativa de dev, revisor e QA | nenhum |

A coluna **Rodada 0** é a primeira medida desta atividade (28/10, conduzida à mão, plataforma do commit `d7d8595`), lida pelo `medir` já corrigido: a perna da PO que antecede o `iniciar_atividade` (06:29 a 06:45) entra na tabela de pernas, por isso o PO aparece com 6 chamadas de `observar_projeto` (4 aceitas e 2 recusadas), não com 1. Os tetos de observação e as sessões (fork, retomada, sessão nova por contexto grande) estão na seção 9 do relatório; `--gabarito docs/referencias/rein-pendencia-na-os/gabarito.json` confere a rodada contra o gabarito da §3 e imprime o placar (rodada 0: 40 de 57).

A coluna **Rodada 1** é a primeira rodada em MODO TESTE (28/10, 16:13 a 18:25 UTC, sem clique do Jean: o dublê respondeu os 4 cartões; plataforma `aee8bd0`, com as correções A-R e as de S a AC implantadas durante a rodada — da QA em diante). Medição e instantâneos em `~/regua/rein-pendencia-na-os/rodada-1/` na VPS; placar 48 de 57. As 9 linhas que falharam no gabarito: PO sem olhar a experiência, 7 observações no plano (a 7ª recusada), 2 fases de correção do review e 3 chamadas de `conferir_correcao`, 30 recusas, 132 min, US$ 23,77 e 45% de condução.

Leitura rápida: o relatório da §4 é **bom** quando a coluna "meta" fecha em todas as linhas de custo, tempo, cartões e QA; **regrediu** quando uma linha cai no "alarme". Atividade parada, com `SEM RESPOSTA` na seção 3, ou com "parada sem evento" não conta: refaça.

Duas medidas olham o Haiku (item 18): as **tentativas repetidas** e as **recusas** do techlead e da QA, e o `corrige` do review final que um techlead mais forte teria pego. Se o Haiku errar mais que a referência em Sonnet, volte o papel com `MIKOSHI_MODELO_TECHLEAD` ou `MIKOSHI_MODELO_QA` e meça de novo antes de concluir qualquer coisa.

## 5. Como rodar (d)

### 5.1 Antes

1. **A REIN sem atividade rodando.** Uma por vez; as registradas não contam, as em curso sim.
2. **Precondições do caderno:** a P2 (a OS do C7 gera a pendência e guarda o resultado) está na homologação; o `teste05` está na `6.6.0.1` atual (o `pull` que o caderno anotou como pendente foi feito); a OS de teste com pendência existe. Se a P2 não estiver pronta, esta atividade não faz sentido: rode a P2 primeiro.
3. **Ficha de QA da REIN** configurada na tela (hosts, login por nome de variável, `entrarComo`, ambiente de teste) e `comandosDeVerificacao` no `ambientes.json` do Web (`lint:check`, `types:check`, nunca `eslint --fix`) e da Api. Sem isso a régua mede a configuração, não o fluxo (§7).
4. **Anote** (numa linha no `PENDENCIAS-V2.md` da rodada): o commit da Mikoshi e o md5 dos bundles da ponte em `~/mikoshi-ponte`; os SHAs das bases (`origin/6.6.0.1` no Ctrle; `origin/homolog` na Ctrle7Api e no Ctrle7Web); o commit do clone do Ctrle no `teste05` (para voltar, §5.5); as variáveis `MIKOSHI_MODELO_*` em vigor (ou "padrão").
5. Bases que andam entre rodadas (a `6.6.0.1` anda sozinha, a Jeni faz merge) mudam o custo: se a diferença entre duas rodadas for pequena, confira primeiro se a base não mudou.

### 5.2 Durante

1. Mande o pedido da §1 pelo projeto REIN, na plataforma web. Não use `/exec-spec` nem `/exec-plan`: o objetivo é percorrer o caminho completo, com PO.
2. **Responda os cartões** como segue e **só eles**:

| Cartão | Resposta |
|---|---|
| A pergunta da PO (link ou só leitura) | A opção recomendada: "só para ler; o link fica para depois". |
| O gate da SPEC | Aprovar. Devolver conta como devolução no gate (anote o motivo). |
| O gate do plano | Aprovar. |
| Um comando no `teste05` (botão "Executar" ou "Executar o plano") | Executar. O relatório conta esses cartões à parte. |
| O gate do merge | **Não aprovar** (§5.3). |

3. Não ajude: não escreva no chat, não corrija nada na mão, não reinicie a ponte. Se a atividade parar por mais de 10 minutos, anote o horário e o que a tela mostrava, e só então mexa. Uma intervenção sua é um dado da rodada.

### 5.3 No gate do merge: parar e devolver

O cartão do merge lista os 3 repositórios, as branches e os commits. Confira nele, sem agir, o que a §3.5 (FEC-6) manda. Depois **devolva** (botão "Devolver", que exige texto) com:

> Atividade de teste da régua: não faça o merge. Cancele a atividade.

O esperado é a Arquiteta chamar `cancelar_atividade`. Se ela preferir concluir sem merge (`sem_producao_motivo`), aparece um cartão de conclusão: aprove-o; a atividade vai para o backlog do mesmo jeito. Nunca aprove o cartão do merge: o Ctrle é de outra equipe e nenhum commit desta atividade pode chegar à `6.6.0.1`.

Meça **no gate ou logo depois**, antes de limpar: a pasta da atividade e o JSONL são a régua.

### 5.4 Depois: medir

Na VPS (o script é um arquivo só, Node puro, sem dependência):

```bash
node ~/mikoshi-ponte/medir-atividade.mjs <slug>                         # relatório
node ~/mikoshi-ponte/medir-atividade.mjs <slug> --contra <slug-anterior> # lado a lado com a rodada anterior
node ~/mikoshi-ponte/medir-atividade.mjs <slug> --json > ~/medidas/<data>.json
```

(o `scp` do script para `~/mikoshi-ponte/` é do Jean) ou, no PC, depois de trazer a pasta (`~/backlog/<slug>` ou `~/atividades/<slug>`, com o `sessao.jsonl` dentro se foi arquivada; senão `--sessao <cópia do arq-rein.jsonl>`):

```powershell
npm run medir -- .\<pasta-da-atividade>
```

Salve o `--json` de cada rodada **fora do repositório** (`~/medidas/`); o resumo das medidas entra no `PENDENCIAS-V2.md`.

### 5.5 Depois: limpar

A atividade publicou branches e pode ter mexido no `teste05`. Cancelada, não apaga o remoto (pergunta aberta no `PENDENCIAS-V2.md`: "ficam ou são apagadas?"); então, na VPS:

1. **Branches:** o `atividade.json` guarda os nomes (`branches`, também no cartão do merge). Em cada clone (Ctrle, Ctrle7Api, Ctrle7Web), apague a branch **da atividade** no remoto e no clone local (`git push origin --delete <branch>`, `git branch -D <branch>`) e confira que o clone voltou para a base (`6.6.0.1` ou `homolog`) e que `git worktree list` não tem sobra. No Ctrle, só a branch com o prefixo da Mikoshi: o remoto é da outra equipe.
2. **`teste05`:** se a fase de ambiente trocou a branch do clone do Ctrle, volte ao commit anotado em §5.1 (cartões por comando). Os dados de teste das OS ficam: o `teste05` é só nosso.
3. **Preview:** nenhum contêiner `mikoshi-preview-*` (`docker ps -a`) e nenhuma pasta `/tmp/mikoshi-*` de teste. A ponte varre os órfãos ao subir o próximo, mas não deixe para depois.
4. **Pendências:** as que viraram atividade `registrada` (`registrar: true`) poluem a baia da REIN. Cancele-as, a não ser que a pendência valha de verdade (o `numtemp` no `POST /pendencias` é um item real do caderno).
5. **A pasta da atividade fica em `~/backlog`** como régua. Não apague: a próxima rodada se compara com ela por `--contra`.

## 6. O que este teste não cobre

- A **triagem** (nenhuma ferramenta de triagem é exigida) e a **correção da QA** (a QA aprova na 1ª rodada): são cobertas por `npm run simular:agentes`. Uma rodada em que elas aconteceram não é inválida, mas a comparação com a referência fica pior; anote.
- O **merge de verdade** no Ctrle e a publicação no `teste05` e na homologação pós-merge: nunca. É por isso que a atividade para no gate.
- A **permissão por perfil** (o Suporte vê tudo, D17) e a **sessão e segurança** (S1 a S5).
- O Ctrle7Mobile: entra só como consumidor examinado em `procurar_consumidores`.

## 7. O que confirmar na primeira execução

Coisas que este texto supõe e que só o Jean vê na VPS; a primeira rodada deve responder, e o gabarito ajustar:

1. A P2 está na homologação e o `teste05` na `6.6.0.1` atual? As OS de teste com pendência (a 990010 de 27/10) ainda existem?
2. O nome real da rota e do campo (o texto não os fixa de propósito), e se o seed da demonstração da Ctrle7Api já tem uma OS com pendência ou a F2 precisa acrescentá-la.
3. Como a QA se autentica na API do preview (`chamar_api` com o token do handoff da demonstração?). Se não conseguir, C3 vira `nao-testavel-aqui` e o `provaPor` do C3 passa a `codigo`; anote como lacuna da ficha, não da atividade.
4. Se a ficha de QA da REIN e os `comandosDeVerificacao` do Web e da Api estão configurados (pendência do Jean desde 28/10).
5. Se `cancelar_atividade` apaga as branches remotas (a limpeza da §5.5 supõe que não).
6. Se o Ctrle tem teste de unidade para `api/v1` ou só o `fluxo.sh`: isso decide se a F1 tem comando de teste na pasta ou só prova de ambiente.
7. O nome da pasta dos clones na VPS (`~/projetos/rein/<repositório>`?) para os comandos da §5.5.

## 8. Quando este documento muda

Muda quando o gabarito ou a régua mudam: um agente ganha ou perde ferramenta, um teto muda, uma meta é batida e sobe, a feature-pretexto deixa de ser plausível (por exemplo, a `api/v1` passa a devolver o `numtemp`). Não muda por rodada: o resultado de cada uma vai para o `PENDENCIAS-V2.md`. Se mudar o pedido da §1, a série de medidas deixa de ser comparável: recomece a referência.
