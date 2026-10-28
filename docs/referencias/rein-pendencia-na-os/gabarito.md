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

