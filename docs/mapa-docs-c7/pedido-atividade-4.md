# Pedido da atividade 4: produto e regras de negócio na base da verdade

> Texto para abrir como **atividade nova** no projeto REIN, na plataforma. Fonte: [PLANO-DOCS-C7.md](../PLANO-DOCS-C7.md)
> §7 e as linhas `verdade:produto` dos quatro mapas desta pasta, agrupadas por documento. A descoberta já vem feita:
> a SPEC confere, não procura.

---

Título: Produto e regras de negócio na base da verdade

**Objetivo.** Escrever os 8 documentos de `Ctrle7Api/docs/produto/`, a base da verdade sobre o que o C7 faz. Eles são
destilados das regras de negócio que hoje estão espalhadas nos três `REGRAS-NEGOCIO.md`, no `docs/decisoes/produto.md`
e no `docs/decisoes/situacoes-balcao.md` do Api, e na raiz do REIN. É a primeira das três atividades finais da
migração para as duas bases (skill `padrao-ia`, §3 e §7). **Só o Ctrle7Api muda.** O Web, o Mobile e a raiz só são
lidos: os `REGRAS-NEGOCIO.md` e os documentos longos ficam como estão, e saem nas atividades 5 e 6.

**Como cada documento de `produto/` é escrito**
- Abre com o título e a linha `Status: aceita`. Depois, duas ou três frases sobre o domínio.
- **Uma regra por item,** cada uma com um subtítulo `### ` curto e estável, porque o código vai apontar para ele.
  - A forma é "quando X, Y".
  - A regra cita onde o código a aplica (arquivo, e a classe ou o método) e o teste que a prova, se houver.
- **Cada regra é conferida contra o código de hoje.**
  - O que a fonte diz e o código não faz não entra: vai para o relato do passo, como divergência.
  - Nada de "ainda não implementado".
- **Regra que é só de tela** (como o front mostra a coisa) não é regra de negócio. Não entra: vai ao relato, para
  virar armadilha ou comentário depois.
- **Uma decisão que já tem ADR** em `docs/decisoes/` é citada pelo nome do arquivo, não repetida.
- **Sem nome de pessoa** (use o papel, por exemplo "o dono do produto"), de cliente ou de base de teste, e sem IP,
  host, porta ou endereço de serviço.
- **Sem diário:** nada de datas de reunião, "leva", "rodada" ou "fase N".
- **O tamanho é o que as regras pedem,** sem repetir a mesma regra em dois documentos. Quando uma regra toca dois
  domínios, ela mora em um e o outro aponta.
- **No relato do passo, uma tabela "regra antiga → documento e seção nova",** cobrindo cada regra das fontes, com
  números e títulos. Exemplo: "Mobile, Regra 9 → `execucao-no-campo.md`, ### Atividade impedida aceita formulário e
  fotos". A atividade 6 usa essa tabela para trocar o "regra N" do código pelo ponteiro.

**Os 8 documentos e as fontes de cada um**

Os caminhos são relativos a `~/projetos/rein/`. "REGRAS Api" é `Ctrle7Api/docs/.IA/REGRAS-NEGOCIO.md`; "REGRAS Web" e
"REGRAS Mobile" são os do Web e do Mobile; "produto.md" e "situacoes-balcao.md" estão em `Ctrle7Api/docs/decisoes/`.

1. **`os-e-projeto.md`**: a OS, o projeto, status, numeração, campos, cancelamento, retorno e anexos.
   - **produto.md:** §1 (modelo Projeto → OS → Atividade; status sobe, nunca desce), §2 ("OS pendente é regra"),
     §3 (edição, cancelamento e retorno), §4 (status fechados), §7 (campos personalizados: `na_abertura`,
     `obrigatorio`), §8 (o vendedor é campo da OS; a etiqueta é só sinalização), §11 (o valor é a soma dos itens),
     §12 (etiquetas mudam em qualquer fase), §13 (prefixo do projeto na numeração) e §18 (filtro de situação).
   - **`decisoes/integracao.md`:** 4ª leva, item 4 (empresa de atendimento = loja; o rótulo é "Empresa").
   - **REGRAS Api:**
     - Status sobe, nunca desce;
     - Numeração da OS;
     - Cancelar a OS;
     - Endereço e projeto são do cliente da OS;
     - Projeto: status, concluir, reabrir;
     - Lista de OS: a data do filtro;
     - Escrita recusada.
   - **REGRAS Web:** 1, 3, 4, 6a, 6b, 6b1, 6c, 8, 11, 12 e 19.
   - **REGRAS Mobile:** Regra 14 (anexo de até 10 MB e extensões fixas). Os anexos são uma seção deste documento, não
     um documento à parte.
   - **Raiz:** `docs/.IA/README.md`, item M1a (o OS Campo).
   - **ADRs a citar:** `status-fora-do-patch-de-os-e-atividade`, `projeto-conclui-por-acao`,
     `desfecho-de-garantia-exige-garantia-sim` e `apresentacao-e-demo-saem-da-api`.
2. **`atividade-e-agenda.md`**: agendamento, duração, período, encaixe e remoção de atividade.
   - **produto.md:** §6 (agendamento e atribuição), §8 (o encavalamento só avisa; o identificador "OS-n"; o encaixe
     automático é sugestão) e §10 (a duração do tipo é opcional; a da atividade, obrigatória).
   - **REGRAS Api:** Formulário e respostas, só a exceção `duracao_min`.
   - **REGRAS Web:** 5 e 7.
   - **REGRAS Mobile:** Regra 1 (o status e as abas de Hoje; só a parte de regra, não a de tela).
   - **ADRs a citar:** `atividade-com-data-obrigatoria` e `tecnico-habilitado-no-tipo`.
3. **`execucao-no-campo.md`**: eventos, formulário por momento, obrigatórias, fotos, assinatura, conclusão e
   impedimento.
   - **REGRAS Api:** Eventos de atividade; Formulário e respostas.
   - **REGRAS Web:** 2.
   - **REGRAS Mobile:** Regras 2, 3, 4, 5, 6, 7, 8, 8.1 e 9.
   - **ARMADILHAS do Mobile:** "Abrir escrita num status libera também a remoção" (só a regra).
   - **Decisão já tomada:** `0` é resposta válida no C7. Hoje o Web trata `0` como vazio; isso vai para o relato como
     divergência a corrigir no Web.
   - **ADRs a citar:** `impedida-aceita-formulario-e-fotos`, `formulario-obrigatoria-bloqueia-avancar`,
     `localizacao-em-uso-nunca-bloqueia` e `evento-e-resposta-recusados-em-encerrada`. O corpo desta última cita
     `RegistrarEventoAtividade::TRANSICOES`, que hoje é `EstadoAtividade::origensDoEvento`; a regra daqui cita o
     código de hoje.
4. **`cobranca-e-pix.md`**: faturar, desfecho, arquivar, cobrança, PIX e pagamento.
   - **produto.md:** §15 (arquivar exige decisão de aprovação).
   - **REGRAS Api:** Faturar e desfecho; Pagamento e PIX.
   - **REGRAS Web:** 6.
   - **REGRAS Mobile:** Regra 10, com os sub-blocos "Valor digitado" e "`permissoes.cobrar_pix` `false`".
   - **Raiz:** `docs/.IA/REGRAS-NEGOCIO.md`, R3 (faturamento).
   - **ADRs a citar:**
     - `cancelar-cobranca-sem-guarda-de-permissao`, `pix-valor-com-milhar-e-confirmacao` e
       `adiantamento-no-legado-so-o-pix-no-c7`;
     - `pix-tipo-obrigatorio-e-cancelado-por`. O corpo desta cita um `validarDados` que não existe no
       `PagamentoController` e diz que nenhuma rota usa Resource, quando as três usam o `PagamentoResource`. A regra
       daqui cita o código de hoje.
5. **`tecnico.md`**: cadastro, habilitação no tipo e o que o técnico vê.
   - **REGRAS Api:** Cadastro de técnico; Técnico habilitado no tipo de OS.
   - **REGRAS Web:** 14.
   - **REGRAS Mobile:** Regra 13 (o app não filtra "minhas atividades").
   - **ADRs a citar:** `tecnico-habilitado-no-tipo`, `nome-do-tecnico-vem-do-legado`, `escopo-do-tecnico-na-api` e
     `patch-de-tecnico-recusa-campo-desconhecido`.
6. **`sessao-e-acesso.md`**: quem pode o quê. Os papéis, as permissões `os3_*`, o escopo do técnico e o escopo por
   loja. O protocolo da sessão (handoff, tokens, assinatura) é da atividade 5, em `integracoes/sessao-handoff.md`, e
   aqui não entra.
   - **`decisoes/autenticacao-e-autorizacao.md`:** §5.1 (os blocos "Entrega (b)", "Escopo mínimo do técnico" e "As
     sete rotas de escrita de OS são da gestão") e §5.2 (escopo de dados).
   - **REGRAS Api:** Acesso e escopo do técnico.
   - **REGRAS Web:** 10.
   - **REGRAS Mobile:** "Sessão", só o que é regra de acesso.
   - **ADRs a citar:** `oito-chaves-de-permissao-os3`, `c7-emite-a-propria-sessao`, `sessao-do-c7-na-casca`,
     `login-real-ligado`, `token-no-cofre-e-modo-demonstracao-por-build` e `demonstracao-com-sessao`.
7. **`balcao-e-situacoes.md`**: o modo do tipo (campo ou balcão), as situações, os gatilhos e o efeito "concluir".
   - **produto.md:** §14 (a situação do tipo prevalece sobre o status padrão) e §16 (o tipo diz se tem atividades).
   - **situacoes-balcao.md:** inteiro, menos o que for comparação com o protótipo ou ata.
   - **REGRAS Api:** Situações de balcão.
   - **ADR a citar:** `efeito-concluir-espera-atividades-em-aberto`.
8. **`relatorios-e-link-publico.md`**: o painel gerencial, a linha do relatório que abre a lista de OS e o link
   público do relatório da OS.
   - **produto.md:** §8 (painel gerencial; mapa sem agrupamento).
   - **REGRAS Web:** 17.
   - **O link público:** a rota `/publico/os/{token}` no código da Api, e o termo no `docs/glossario.md`.
   - **ADRs a citar:** `throttle-nas-rotas-publicas` e `anexo-por-url-assinada`.
   - Se o código não sustentar regra suficiente para um documento, diga no relato e junte este conteúdo ao
     `os-e-projeto.md`, como uma seção.

**Mais dois ajustes no Ctrle7Api**
- **`docs/glossario.md`:** o termo "Faturar" perde o trecho de estado atual ("no C7 de hoje a ação só marca a OS…") e
  passa a apontar para `produto/cobranca-e-pix.md`. O resto do glossário fica.
- **`docs/README.md`:** a pasta `produto/` deixa de ser "ainda vai ganhar pasta" e lista os 8 documentos, uma linha
  cada, com o Status.

**Os passos (exatamente estes 10)**
- **Passos 1 a 8:** um documento de `produto/` cada, na ordem da lista acima. São de documentação, em Opus, e rodam
  em paralelo, porque cada um escreve só o seu arquivo. O teste de cada um:
  - `Status: aceita` no topo;
  - cada regra com `### `, a forma "quando X, Y" e o ponteiro para o código;
  - nada de nome de pessoa, de endereço nem de diário;
  - a tabela "regra antiga → seção" no relato.
- **Passo 9:** o `glossario.md`. Documentação, em Sonnet.
- **Passo 10:** o `docs/README.md`, depois dos passos 1 a 8. Documentação, em Sonnet. O teste: cada documento de
  `produto/` aparece uma vez, e nenhum link quebra.

Sem review por passo: o review final, em Opus, cobre tudo. O relato final junta as oito tabelas "regra antiga →
seção" numa só, para a atividade 6.

**Pronto quando**
- `Ctrle7Api/docs/produto/` tem os 8 documentos (ou 7, se o de relatórios virar uma seção), cada um com
  `Status: aceita`, regras em `### `, a forma "quando X, Y" e o ponteiro para o código.
- Nenhuma regra está em dois documentos, e nenhuma decisão que já tem ADR está repetida.
- Nenhum documento tem nome de pessoa, cliente, base de teste, endereço de serviço, data de reunião ou "ainda não
  implementado".
- A tabela "regra antiga → documento e seção" cobre todas as regras das fontes. Uma regra que não entrou aparece com
  o motivo: divergência com o código, só de tela, ou coberta por uma ADR.
- O glossário e o índice estão atualizados, e nenhum link do índice quebra.
- Só o Ctrle7Api mudou, e só em `docs/`.

**Para o cartão do merge:** a base da verdade ganha `docs/produto/` (8 documentos novos), e mudam o glossário e o
índice.

**Fora desta atividade**
- Apagar os `REGRAS-NEGOCIO.md` e trocar o "regra N" do código: é da atividade 6.
- O texto dos quatro documentos longos de `docs/decisoes/`: eles só são lidos aqui, e saem na atividade 5.
- O protocolo da sessão (`integracoes/sessao-handoff.md`): é da atividade 5.
- Corrigir no Web a divergência do `0`: vai para o backlog.

**Roteiro de teste (depois do merge na `homolog`)**
1. No Azure, abra `Ctrle7Api/docs/README.md`. Espere: a seção de produto com os documentos, e cada link abrindo.
2. Abra `docs/produto/execucao-no-campo.md`. Espere: regras curtas com subtítulo, cada uma dizendo "quando…" e
   apontando para o arquivo do código. A da atividade impedida aponta para a ADR dela.
3. Abra `docs/produto/cobranca-e-pix.md`. Espere: a regra de PIX sem citar `validarDados`.
4. Escolha uma regra que você conhece bem (por exemplo, "OS cancelada não tem saldo a receber") e confira se está
   certa e num lugar só.
