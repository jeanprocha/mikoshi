# G.29 — Melhorias por agente

> 2026-10-27, à noite, depois da primeira atividade real com agentes ("Arquivar tarefas", laboratório, 71 min, US$ 21,70). O Jean definiu o que espera de cada agente; este documento cruza isso com o que a atividade mostrou e diz o que muda em cada um: no contrato, nas ferramentas ou no harness (o que é mecânico e não gasta modelo). O que já está em `PENDENCIAS-V2.md` (tempo e fases extras) não se repete aqui; é citado.
>
> Uma regra atravessa todos: **o que é padrão técnico do projeto vive em um lugar só** (`CLAUDE.md`, `docs/.IA` e as decisões), a Arquiteta o aponta no plano, o dev o segue, o techlead o cobra, o revisor o confere. Hoje cada um lê a `.IA` do seu jeito e ninguém cobra de forma mecânica.

## 1. PO — visão de cliente, funcionalidade, UI/UX

**O que o Jean espera.** Entender o pedido como o cliente vê: a funcionalidade, a experiência, o que muda na tela e no uso.

**O que a atividade mostrou.**
- Ela entendeu bem o pedido e fez uma pergunta boa (onde listar as vencidas: topo ou fim).
- Mas o discovery dela foi **no código**: `grep` em `src/` e `bin/` pelo observador, leitura de `tarefas.js`. É o olhar de quem vai implementar, não de quem usa.
- A decisão que ela tomou sozinha foi **técnica**: "arquivada vira um quarto estado da tarefa, para reaproveitar a guarda que já existe em `tarefas.js:160`". Isso é estrutura de dados; é da Arquiteta. A PO devia ter decidido o comportamento ("tarefa arquivada não pode ser concluída nem editada") e deixado o como.
- Os critérios saíram certos no formato (`C1: quando X, Y`, `provaPor`), mas em linguagem de desenvolvedor ("código 1 e nada gravado") e sem cenário de uso.

**Melhorias.**
1. **Contrato:** "Você decide o que o usuário vê e faz; nunca como o sistema guarda ou calcula. Uma decisão sua fala de comportamento, mensagem, fluxo ou escopo; se precisar falar de tabela, estado interno, arquivo ou função, ela não é sua: anote como pergunta para a Arquiteta." A seção "Decidi sozinha" da SPEC passa a ter só decisões de produto; a ferramenta `aprovar_spec` recusa decisão que cite caminho de arquivo ou nome de função.
2. **SPEC ganha a seção "Experiência"** quando algum critério é `tela` ou `api`: o fluxo do usuário passo a passo, os textos que ele lê (rótulos, mensagens de erro, estados vazios), o que muda em cada tela, e um cenário de uso por critério ("Maria abre a OS, busca o cliente pelo nome, vê…"). É o que a QA prova depois e o que o Jean reconhece no gate.
3. **Discovery pela experiência, não pelo código.** O observador da PO fica restrito a `README`, `docs/produto/`, `docs/.IA` (produto e regras), textos de interface (arquivos de tradução, templates) e às telas: ganha `ver_tela` (uma foto da tela atual no ambiente de teste, pela mesma máquina do `testar_na_tela`, só leitura) e `chamar_api` só de leitura, para saber como o produto se comporta hoje antes de escrever o que muda. Código-fonte fica fora do alcance dela.
4. **Critérios na língua do usuário.** Cada `Cn` descreve o que a pessoa faz e vê; o detalhe técnico ("código de saída 1", "nada gravado") vai para o plano da Arquiteta como prova. Molde: "quando o usuário faz X, ele vê Y".
5. **Medir:** decisões técnicas indevidas na SPEC (meta: zero), critérios devolvidos pelo Jean, critérios que a QA marcou "não testável aqui" (se for alto, a PO escreveu critério errado).

## 2. Arquiteta — visão técnica, padronização, estrutura, decisões do projeto

**O que o Jean espera.** Garantir que o que entra segue a tecnologia, a estrutura e as decisões do projeto; decidir o que é novo.

**O que a atividade mostrou.**
- O plano foi correto, mas **cortado por camada** (domínio, apresentação, porta, README: 9 fases em cadeia para porte médio) porque o contrato dela diz "quatro camadas são quatro fases". Nenhuma fase declarada independente.
- **22 `observar_projeto`** em 32 minutos de Opus: ela relê o projeto antes de cada decisão, inclusive na triagem, onde o pedido do techlead já dizia tudo.
- **A padronização não apareceu como instrumento.** As instruções das fases não citam a convenção do projeto (a `.IA` do laboratório diz como são as quatro camadas), e os dois `corrige` do review eram justamente falta de padrão: a linha de uso que todo comando novo atualiza, e a prova pela CLI que todo comando tem. Se o plano tivesse dito "siga o padrão dos comandos existentes: linha de uso, caso de CLI no `testar.mjs`", o review não acharia.
- **Decisão nova sem registro.** A atividade criou um quarto estado de tarefa, uma mudança de estrutura, e o fechamento disse "nada a documentar". É o tipo de coisa que vira ADR na base de conhecimento, para a próxima atividade não inventar um quinto estado de outro jeito.
- Na triagem ela tentou `marcar_fase` (não é dela) e mandou um `python3 -c` ler `plano.json` (recusado): sinal de que o prompt de abertura não traz o que ela precisa.

**Melhorias.**
1. **Plano por entrega verificável** (já em PENDENCIAS): uma fase é o que um teste prova; camadas do mesmo comando ficam juntas. `definir_fases` avisa acima de 6 fases em porte médio e de 3 em pequeno.
2. **Padrões no plano, como campo.** Cada fase ganha `padroes: [...]`: as convenções do projeto que ela precisa seguir, com a fonte (`CLAUDE.md:§`, `docs/.IA/decisoes/<adr>.md`, "como `bin/tarefa.js` faz com o comando `prazo`"). `definir_fases` exige o campo quando a `.IA` tem decisões ou convenções para a área tocada, e o pacote do dev leva o campo. É o que faz "padronização" sair do contrato e virar instrução que o dev lê e o techlead cobra.
3. **Decisão nova vira ADR candidata.** Quando o plano cria estrutura (estado, tabela, campo, módulo, contrato de rota), `definir_fases` pede `decisoes_de_estrutura: [{ tema, decisao, porque }]`; no fechamento, cada uma vira ADR na base de conhecimento (fase `documentacao: true`) a não ser que a Arquiteta diga por que não. "Nada a documentar" deixa de ser a resposta padrão quando houve estrutura nova.
4. **Prompt de abertura com o conteúdo inline e teto de 2 observações por momento** (já em PENDENCIAS). Na triagem: `triagem.json`, os achados citados, as fases em jogo e o diff da fase. No fechamento: `REVIEW.md`, `git diff --stat`, status das fases, `qa.json`.
5. **Paralelismo sugerido pela ferramenta** (já em PENDENCIAS): `definir_fases` cruza os arquivos citados e sugere grupos sem interseção.
6. **Medir:** observações por momento, fases por porte, achados do review que eram padrão da casa (meta: zero, porque padrão vai no plano), ADRs geradas por atividade com estrutura nova.

## 3. Techlead — execução técnica, divisão, revisão, autonomia nos pequenos problemas

**O que o Jean espera.** Dividir e conduzir a execução, revisar o que o dev entrega, e resolver sozinho o que é pequeno e está dentro do contexto da atividade.

**O que a atividade mostrou.**
- A condução foi exemplar no mecânico: 2 passos por fase, 13 fases, zero `observar_projeto` entre execução e julgamento, custo US$ 0,75 para tudo.
- Mas **ele não revisa nada além do teste e do `diff --stat`**. Os dois `corrige` do review (linha de uso, prova por CLI faltando) eram visíveis no diff da fase; um techlead que compara o diff com o padrão da casa pegaria antes do review de Opus.
- **Autonomia zero.** Quando a guarda recusou a fase 12, ele foi para a triagem na hora (correto pelo contrato de hoje) e, de volta, não tinha como fechar. Pelo desenho do Jean, um problema pequeno dentro do contexto da fase é dele.
- Ele seguiu textos de recusa que o mandavam a ferramentas que não tem (corrigido hoje).
- Nenhuma fase em paralelo, porque o plano não declarou. Ele depende do plano para isso.

**Melhorias.**
1. **Autonomia com limite claro: a "fase de ajuste".** O techlead pode abrir, por conta própria, até 2 fases de ajuste por atividade (`origem: 'techlead'`) quando o problema está dentro de um critério já aprovado, toca só arquivos que a atividade já mudou e cabe numa instrução de até 400 caracteres (um teste que faltou, uma mensagem, a linha de uso, um lint). Nada de arquivo novo, nada de critério novo, nada de escopo: isso continua triagem. A ferramenta mede os limites e recusa o que passar deles.
2. **Revisão de fase pelo techlead, barata.** `executar_fase` passa a devolver, além do diff, o resultado das **verificações mecânicas do projeto** (`comandosDeVerificacao` no `ambientes.json`: lint, format, typecheck, o que o projeto tiver), rodadas pelo harness sem modelo. E o pacote do techlead traz os `padroes` da fase (item 2 da Arquiteta): o `julgar_fase` passa a ter um campo `padroes_conferidos: true|false` com o que viu, e recusa `passou: true` com verificação mecânica vermelha.
3. **Reexecução com instrução ajustada.** Quando o dev entrega quase certo, o techlead pode rodar a mesma fase de novo com um complemento à instrução (`executar_fase` já aceita `instrucao`): "faltou o caso de CLI para `cancelar`". Conta como tentativa 2, sem triagem.
4. **Divisão de verdade:** usa `executar_fases` sempre que o plano declara independência, e o plano passa a declarar mais (item 5 da Arquiteta).
5. **Medir:** achados do review final que o techlead deixou passar (meta: só o que exige olhar o todo), fases de ajuste abertas, triagens por atividade (meta: zero em porte médio), tempo entre o fim do dev e o `julgar_fase`.

## 4. Dev — execução técnica, só o contexto da atividade, padrão técnico

**O que o Jean espera.** Executar a fase, sem contexto além dela, seguindo o padrão do projeto.

**O que a atividade mostrou.**
- **Ele carregava o contexto de todas as fases anteriores** (a retomada de sessão em cadeia): de 42 mil a 457 mil tokens de cache por fase, US$ 0,34 a 2,10. Corrigido hoje: sob o techlead, cada fase é sessão nova.
- Mesmo fresco, o dev gasta de 65 a 139 segundos por fase lendo o projeto: o `testar.mjs` do laboratório tem 86 KB e ele o lê inteiro para acrescentar um caso.
- **O padrão não chegou a ele como instrução.** Ele seguiu o `CLAUDE.md` e a `.IA` por conta própria e esqueceu o que a casa faz em todo comando (linha de uso, caso de CLI). Não é falta de capacidade; é falta de o plano dizer.
- A régua de modelo nunca escolheu Haiku, porque toda fase "exige rodar teste" e isso força Sonnet. Fases como a 12 (prosa de README) e a 13 (dois casos de teste) são Haiku.

**Melhorias.**
1. **Pacote com o padrão e com os trechos.** O pacote do dev leva os `padroes` da fase e, quando o plano cita `arquivo:linha`, os trechos já lidos pelo harness (até um teto), para ele não reler o arquivo inteiro. Para arquivos grandes de teste, a instrução diz onde inserir ("depois do bloco `prazo`, linha N").
2. **Verificação mecânica antes de devolver.** O harness roda `comandosDeVerificacao` do projeto depois do dev e devolve ao techlead; o contrato do dev diz "rode o lint/format do projeto antes de dizer pronto" (A5 já cobre o teste).
3. **Régua de modelo revista:** Haiku quando a instrução é curta e toca um arquivo, mesmo com teste, porque quem roda o teste é o harness; Sonnet no resto; Opus nunca por conta própria. Medir de novo com as fases frescas.
4. **Contexto só da atividade, de verdade:** o pacote não leva histórico de outras fases além do status (o que já passou, o que não tocar). Hoje já é assim; a retomada é que quebrava a regra.
5. **Medir:** custo e tempo por fase (meta: abaixo de US$ 0,50 e 90 s em porte médio), tentativas, achados de padrão no review (meta: zero).

## 5. QA — ferramentas, testes, simular na web, acesso à plataforma, ambientes

**O que o Jean espera.** Testar como um QA testa: pela interface, com ferramentas, em ambientes de verdade, com acesso ao que a plataforma expõe.

**O que a atividade mostrou.** Nada: o laboratório é uma CLI sem host, a QA saiu "não exigida" com o motivo certo. Tudo abaixo é o que falta para a QA trabalhar na REIN e no Ctrl-e 2, onde há tela e API.

**Melhorias.**
1. **Ficha do projeto com o que a QA precisa, por ambiente:** hosts de tela e de API, `entrarComo` (usuário de teste; a senha fica em `segredos.env`), a base de teste, o que pode criar e apagar, e `provaSemCartao` (já existe para comandos). A REIN já tem o teste05 e o `ipcaptcha`; o Ctrl-e 2 tem o preview da Vercel. A tela de Configuração da web ganha a seção "QA" para o Jean preencher.
2. **Roteiro de prova vem do plano.** `definir_fases` exige `comoProvar` em todo critério `tela` ou `api` (hoje ficou vazio): os passos, o dado de entrada e o que deve aparecer. A QA segue o roteiro e explora em volta.
3. **Ferramentas:** `testar_na_tela` (existe: Playwright, hosts da ficha, login, fotos, rede, console), `chamar_api` (existe), `ver_tela` (foto e texto de uma URL, sem roteiro, para explorar), `dados_de_teste` (criar e limpar massa pela API ou por SQL com a classe pré-aprovada do ambiente de teste, nunca em produção), `subir_preview` quando o projeto tem `preview.json`. A cabine com janela de verdade (noVNC) entra quando um critério exigir ver a tela como pessoa (layout, animação); o headless basta para fluxo e dado.
4. **Simular na web e acesso à plataforma:** o preview da atividade (`/preview/<slug>/`) e os ambientes de teste são os lugares onde ela clica; a plataforma web mostra as provas dela (`QA.md`, fotos) no cartão do merge, que é como o Jean confere sem repetir o teste. Para a REIN, a prova no teste05 passa a ser dela, não da Arquiteta.
5. **Notas fora dos critérios com nível:** já no contrato; a QA é quem vê o produto por último antes do Jean, então o que ela vê de UX (texto, estado vazio, erro feio) vale como nota para a PO da próxima atividade.
6. **Medir:** critérios provados N de M, "não testável aqui" (meta: zero com ficha completa), achados da QA que o review não viu, rodadas por atividade.

## 5b. Duas decisões do Jean que mudam os blocos (27/10 à noite)

- **Techlead corrige com autonomia** (decisão 8 do G29): o item 1 do techlead deixa de ser "até 2 fases de ajuste" e vira a regra: toda correção pequena no contexto da atividade é dele, com os limites medidos pela ferramenta (critério já aprovado, arquivos já tocados ou seus testes, instrução curta, nunca documentação) e um teto por atividade acima do qual é triagem.
- **Documentação é da Arquiteta** (decisão 9): nenhuma fase de documentação para techlead e dev. A Arquiteta ganha a ferramenta `documentar` (subagente próprio, envelope só de documentação, sem fase, snapshot próprio) e a usa no fechamento; `definir_fases` e `acrescentar_fase` recusam fase cujo alvo é só documento; o review que acha erro de documento volta para ela. Comentário em código segue com o techlead.

## 6. O que fazer primeiro

| Ordem | Mudança | Agentes | Onde |
|---|---|---|---|
| 1 | `padroes` por fase no plano e no pacote do dev; `comandosDeVerificacao` rodados pelo harness; `julgar_fase` com `padroes_conferidos` | Arquiteta, techlead, dev | `definir_fases`, `executar_fase`, `julgar_fase`, `ambientes.json` |
| 2 | Prompt de abertura inline e teto de observações; fase por entrega; paralelismo sugerido; uma rodada de review | Arquiteta | ponte e `definir_fases` (PENDENCIAS) |
| 3 | Fase de ajuste do techlead (2 por atividade, limites medidos) e reexecução com complemento | techlead | `acrescentar_fase` com `origem: techlead`, `executar_fase` |
| 4 | PO sem decisão técnica, seção "Experiência", discovery pela experiência (`ver_tela`, observador restrito) | PO | contrato, `aprovar_spec`, `observar_projeto` |
| 5 | Ficha de QA por ambiente, `comoProvar` obrigatório, `ver_tela` e `dados_de_teste` | QA, Arquiteta | ficha, `definir_fases`, ferramentas novas |
| 6 | Régua de modelo com Haiku nas fases curtas; trechos pré-lidos no pacote | dev | `modeloSugeridoParaFase`, `executar_fase` |

A ordem segue o que a atividade de hoje mais pagou: padrão que não chegou ao dev (dois achados e duas fases), a Arquiteta relendo o projeto (32 min), e o techlead sem autonomia (uma triagem que não precisava existir).

## 7. Lista de execução (27/10 à noite, "pode executar sem interrupção")

| # | Melhoria | Bloco | Estado |
|---|---|---|---|
| 1 | `padroes` por fase no plano e no `plano.json`, obrigatório em desenvolvimento com `CLAUDE.md`/`.IA` | 1 | feito (bb411bf) |
| 2 | Pacote do dev com os padrões da fase | 1 | feito (bb411bf) |
| 3 | `comandosDeVerificacao` rodados pelo harness antes e depois da fase | 1 | feito (bb411bf) |
| 4 | `julgar_fase` com `padroes_conferidos` e recusa por falha nova | 1 | feito (bb411bf) |
| 5 | Techlead abre fase de correção própria (`origem: techlead`), limites medidos, teto | 1b | feito (e06068a) |
| 6 | `documentar` da Arquiteta: subagente só de documentação, sem fase | 1b | feito (e06068a) |
| 7 | `definir_fases`/`acrescentar_fase` recusam fase só de documento | 1b | feito (e06068a) |
| 8 | Achado de documento no review volta à Arquiteta; `so_comentario` só código | 1b | feito (e06068a) |
| 9 | Prompt de abertura da triagem e do fechamento com conteúdo inline | 2 | feito (fdb1100) |
| 10 | Teto de 2 `observar_projeto` por momento (triagem, fechamento) | 2 | feito (fdb1100) |
| 11 | Fase por entrega: aviso acima de 6 (médio) e 3 (pequeno); contrato | 2 | feito |
| 12 | Paralelismo sugerido por `definir_fases` (arquivos sem interseção) | 2 | feito |
| 13 | Uma rodada de correção: 2º review só se código mudou; sem 3º | 2 | feito |
| 14 | PO sem decisão técnica; `aprovar_spec` recusa decisão com arquivo/função | 4 | feito |
| 15 | Seção "Experiência" na SPEC (tela/api) | 4 | feito |
| 16 | Observador da PO restrito; `ver_tela` e `chamar_api` leitura para a PO | 4 | feito |
| 17 | Critérios na língua do usuário (contrato) | 4 | feito |
| 18 | Ficha de QA por ambiente + seção na Configuração da web | 5 | feito (web a56d0bb) |
| 19 | `comoProvar` obrigatório em critério tela/api | 5 | feito |
| 20 | `ver_tela` e `dados_de_teste` | 5 | feito (navegador real não exercitado) |
| 21 | Régua: Haiku em fase curta de um arquivo mesmo com teste | 6 | feito |
| 22 | Trechos citados no plano pré-lidos no pacote do dev | 6 | feito |
| 23 | `review-veredito` com contagens; `achados_resolvidos` por `arquivo:linha` | 6 | feito |
