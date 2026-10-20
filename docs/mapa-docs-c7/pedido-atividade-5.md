# Pedido da atividade 5: integrações, arquitetura e infra na base da verdade

> Texto para abrir como **atividade nova** no projeto REIN, na plataforma. Fonte: [PLANO-DOCS-C7.md](../PLANO-DOCS-C7.md)
> §7, as linhas `verdade:integracoes|arquitetura|infra` dos quatro mapas desta pasta e o que a atividade 4 deixou
> para esta. A descoberta já vem feita: a SPEC confere, não procura.

---

Título: Integrações, arquitetura e infra na base da verdade

**Objetivo.** Escrever as pastas `integracoes/`, `arquitetura/` e `infra/` de `Ctrle7Api/docs/` no formato do padrão das
duas bases (skill `padrao-ia`, §3), destiladas dos documentos que existem hoje. No fim, saem os documentos que elas
substituem: os quatro documentos longos de `docs/decisoes/`, o `integracoes/api-legado.md`, o
`integracoes/vinculo-ctrle.md`, o `infra/README.md` e o `infra/instalacao.md`. As citações a eles mudam nos três
repositórios. É a segunda das três atividades finais da migração. A atividade 4 (`produto/`) já está na `homolog`.

**Como cada documento é escrito**
- **Abre com o título e `Status: aceita`.** Descreve o "o quê" e o "porquê", nunca o inventário do código. O detalhe
  exato fica no código e nos testes, para onde o documento aponta.
- **Documento de integração tem forma fixa** (padrão §3): quem fala com quem; a porta; como se abre, se fecha e
  quando se pode abrir; o formato da mensagem; os erros; a segurança; um exemplo.
- **Cada afirmação é conferida contra o código de hoje.** O que só existe como desenho, ou é pendência, não entra: vai
  para o backlog (item "Antes de apagar") e para o relato. Nada de "ainda não implementado".
- **Uma decisão que já tem ADR** em `docs/decisoes/` é citada pelo nome do arquivo, não repetida. A regra de negócio
  que já está em `docs/produto/` também é citada, não repetida.
- **Sem nome de pessoa** (use o papel: "a equipe do Ctrl-e", "o dono do produto"), de cliente ou de base de teste, e
  sem IP, host, porta ou usuário de servidor. O endereço público do C7 aparece **só** em `infra/ambientes.md`; os outros
  documentos apontam para lá.
- **Sem diário:** nada de "leva", "rodada", "fase N", datas de reunião ou "revisado contra o commit".
- **Diagrama em Mermaid,** quando ajudar (topologia, fluxo do handoff).

**Os 11 documentos e as fontes de cada um**

Os caminhos são relativos a `~/projetos/rein/`. "REGRAS Api", "REGRAS Web" e "REGRAS Mobile" são os
`docs/.IA/REGRAS-NEGOCIO.md` de cada repositório. Os documentos longos estão em `Ctrle7Api/docs/decisoes/`. "Raiz" é
`docs/.IA/` da raiz do REIN, cujos arquivos não têm numeração: leia o `REGRAS-NEGOCIO.md` (61 linhas) e o `README.md`
inteiros e use o que couber em cada documento. As **fontes do Linux** estão em `docs/.IA/fontes/` da raiz (local, fora
de git): `SESSAO.md`, `METODOS-CTRLE.md` e `IMPEDIMENTOS.md`.

*Integrações*
1. **`integracoes/ctrle-legado-api.md`**: a `api/v1` do Ctrl-e que a Api chama. Substitui o `integracoes/api-legado.md`.
   - **`api-legado.md`:** §1 a §5 (para que serve, princípios, arquitetura, segurança com HMAC, token e idempotência,
     convenções de chamada e resposta), §6.1 e §6.2 (saúde e sessões), §9 (permissões `mov_gerar_<codtipomov>`) e §10
     (objetos de banco e configuração).
   - **Ficam de fora** as rotas que a Api não chama (catálogo, cadastro, pendência, movimento) e o "Registro de
     decisões": o contrato completo continua no `api/v1/README.md` do repositório do Ctrl-e, para onde o documento aponta.
   - **`decisoes/integracao.md`:** 2ª e 3ª leva, só o que é contrato.
   - **`infra/instalacao.md`:** §5 (pré-requisitos do login real no Ctrl-e: `api/v1`, `api_handoff`, o segredo HMAC, o
     `C7_URL` no Styles).
   - **ADRs a citar:** `escrita-no-legado-passa-pela-api-do-ctrl-e`, `menu-do-ctrl-e-na-api` e
     `c7-depende-da-branch-6.6.0.1-do-ctrl-e`.
2. **`integracoes/ctrle-legado-dados.md`**: o vínculo das tabelas `os3_*` com as do ERP. Substitui o
   `integracoes/vinculo-ctrle.md`.
   - **`vinculo-ctrle.md`:** §1 a §3 (o desenho, tabela a tabela, e as regras da migração: sem FK, chave numérica,
     collation, a conexão `ctrle`, nunca `ALTER` no Ctrl-e).
   - **REGRAS Api:** "Integração com o legado" (`FONTE_DADOS`, espelho sob demanda, ERP fora do ar, dado fictício só pelo
     `ctrle:popular`).
   - **REGRAS Web 21** (faturar e arquivar não escrevem no Ctrl-e): já está em `produto/cobranca-e-pix.md`. Aqui só
     aponta.
   - **Raiz:** o que o `REGRAS-NEGOCIO` e o `README` dizem do Ctrl-e legado que o C7 usa.
   - **ADRs a citar:** `c7-migrations-tabela-do-projeto`, `nome-do-tecnico-vem-do-legado` e
     `core-e-integrador-nao-sucessor-do-ctrle`.
3. **`integracoes/sessao-handoff.md`**: o protocolo da sessão entre o Ctrl-e, a Api, o Web e o app. A entrada pelo
   Ctrl-e (handoff), o login do técnico, cada chamada, a saída e a validade, e as chaves (token do Ctrl-e, token do C7,
   segredo da assinatura): quem emite, onde fica, quem vê.
   - **Fonte principal: `SESSAO.md`** (fontes do Linux), menos a §7 (o achado de segurança, que vai para o backlog) e
     a §8 (as perguntas da reunião).
   - **`decisoes/autenticacao-e-autorizacao.md`:** §1 (o que já está decidido), §3 e §4.1 a §4.4.
   - **`decisoes/integracao.md`:** 4ª leva, itens 1 e 2 (força bruta, app com 90 dias, multi-conta).
   - **`infra/README.md`:** §6, "Sessão e login hoje".
   - **REGRAS Mobile:** "Sessão", só a parte de protocolo: modo na build, cofre, cabeçalhos, 401 e `sair()`. A regra de
     acesso já está em `produto/sessao-e-acesso.md`.
   - **README do Web:** "A sessão é a do Ctrl-e".
   - **Raiz:** o que trata de sessão e handoff.
   - **ADRs a citar:** `c7-emite-a-propria-sessao`, `sessao-do-c7-na-casca`, `login-real-ligado`,
     `token-no-cofre-e-modo-demonstracao-por-build`, `demonstracao-com-sessao`, `revogacao-de-sessao-suspensa` e
     `sessao-e-metodos-do-ctrle-para-o-c7`.
4. **`integracoes/metodos-do-ctrle.md`**: os métodos que a equipe do Ctrl-e faz para o C7. Qual é cada um, para que
   serve, o contrato de chamada e o que acontece no erro.
   - **Fonte principal: `METODOS-CTRLE.md`** (fontes do Linux). O controle de andamento dele (quem pediu, quando,
     "pronto ou não") não entra: é diário. O que ainda não existe vai para o backlog.
   - **Raiz:** o que trata dos métodos do Ctrl-e.
   - **ADRs a citar:** `c7-consome-metodos-feitos-pela-equipe-do-ctrl-e` e `sessao-e-metodos-do-ctrle-para-o-c7`.
5. **`integracoes/core-e-pix.md`**: o PIX e o aviso de pagamento. Como o PIX é gerado, o callback, e o que não passa
   pelo C7.
   - **`api-legado.md`:** §8.
   - Se o código de hoje só tiver o modo simulado, o documento diz em poucas linhas o que o código faz hoje, e o
     contrato desejado vai para o backlog.
   - **ADRs a citar:** `adiantamento-no-legado-so-o-pix-no-c7`, `core-e-integrador-nao-sucessor-do-ctrle` e
     `allfiscal-descontinuado-pelo-core`.
   - **A regra de cobrança** já está em `produto/cobranca-e-pix.md`. Aqui só aponta.

*Arquitetura*

6. **`arquitetura/visao-geral.md`**: as três peças (Api, Web, Mobile), como se ligam, as premissas e os repositórios.
   - **`decisoes/autenticacao-e-autorizacao.md`:** §7.1 (três repositórios).
   - **`decisoes/integracao.md`:** "Decidido antes" ("O resto"), "Definições da equipe 21/09" e §5 (cliente sem Core).
   - **`infra/README.md`:** §1 (o que é a homolog hoje: peças, stack e onde roda).
   - **Raiz:** o que trata das peças, e o "Como se ligam" do `CLAUDE.md` da raiz.
   - **ADRs a citar:** `ctrle7-em-tres-repositorios-no-azure`, `react-native-em-vez-de-capacitor` e
     `repositorio-separado-do-prototipo`.
7. **`arquitetura/contrato-da-api.md`**: o que vale para toda chamada à Api. O envelope e a paginação, a recusa 422
   (`<Motivo>Exception`), "a guarda é o servidor", a Api fechada por padrão e os limites de requisição.
   - **REGRAS Api:** a abertura (toda recusa é 422; o mapa `permissoes` só serve para a tela esconder o botão).
   - **`decisoes/autenticacao-e-autorizacao.md`:** §5.4 (limites de requisição).
   - **REGRAS Mobile:** "Recusa de estado" (o 422 só com `message`, discriminado pelo começo da frase), que veio da
     atividade 4; o sub-bloco "`POST` sem resposta" da Regra 10; e a Regra 14.1 (anexo sem resposta não é reenviado).
     Para o `POST` sem resposta, aponte para a ADR dele.
   - **Raiz:** o que trata do contrato da API.
   - **Um resumo de cinco linhas** de cada ADR longa de contrato, com o ponteiro para ela: `politica-unica-de-saida`,
     `menu-do-ctrl-e-na-api` e `anexo-por-url-assinada`.
   - **ADRs a citar também:** `mensagens-de-validacao-em-portugues`, `status-fora-do-patch-de-os-e-atividade`,
     `post-sem-resposta-reconcilia-antes-de-repetir` e `c7-publico-pelo-cdn`.
8. **`arquitetura/padroes-comuns.md`**: os padrões que valem para as três peças.
   - **Hora de parede da loja**, que veio da atividade 4. Fontes: REGRAS Api ("Hora de parede da loja": `Relogio`,
     `OS3_FUSO`), REGRAS Web 13, REGRAS Mobile 15, a armadilha "'Hoje' calculado em UTC" do Mobile e a raiz. Cite a ADR
     `hora-de-parede-da-loja`.
   - **O status só muda por caso de uso,** e o front e o app não reimplementam a máquina de status: o cabeçalho e a
     "Regra nº 1" do REGRAS Mobile. A regra de produto já está em `produto/os-e-projeto.md`, e aqui só aponta.
   - **Os prefixos `os3_` e `c7_`** (ADR `c7-migrations-tabela-do-projeto`) e o nome do produto ("Ctrl-e 7" ou "C7").

*Infra*

9. **`infra/ambientes.md`**: a topologia, as peças e versões, a rede e a segurança. Substitui o `infra/README.md`.
   - **`infra/README.md`:** §2 (topologia, com o diagrama em Mermaid), §3 (componentes e versões) e §9 (segurança e
     rede).
   - **`infra/instalacao.md`:** §6 (rede e segurança: condições para continuar público e o risco que fica).
   - **README do Web:** "Homolog no perfil real".
   - **Raiz:** o que trata de ambientes.
   - **ADRs a citar:** `c7-publico-pelo-cdn`, `endereco-unico-no-cdn-por-versao` e `site-por-versao-com-base-no-build`.
10. **`infra/publicacao.md`**: como se instala, publica, atualiza e volta atrás. Substitui o `infra/instalacao.md` e
    leva o guia de instalação da Api dentro, um terço menor.
    - **`infra/README.md`:** §4 (ordem de instalação), §5 (as variáveis que ligam Api, Web e Ctrl-e), §6 (os passos 1 a
      3 de "Ligar o login real numa instalação"), §7 (atualizar e voltar atrás) e §10 (checklist do ambiente).
    - **`infra/instalacao.md`:** §1 a §4 (requisitos, variáveis, os passos de instalação até o teste e a demonstração), §7
      (atualizar e voltar atrás) e §8 (checklist antes de liberar).
    - **`integracoes/api-legado.md`:** §11 (instalação e ativação por cliente).
    - **`decisoes/integracao.md`:** 4ª leva, item 3, e a 5ª leva (migrations do legado centralizadas, entrega de SQL
      em duas trilhas), com o papel no lugar do nome.
    - **O nginx:** `infra/nginx/ctrle7.conf` fica onde está, e o guia aponta para ele.
    - **ADRs a citar:** `git-commit-sha-na-versao-publicada` e `throttle-nas-rotas-publicas`.
11. **`infra/versoes-e-branches.md`**: a versão do C7 é a versão do Ctrl-e; as branches `homolog` e `master`; a branch
    do Ctrl-e de que o C7 depende.
    - **Raiz:** o que trata de versão e de branch.
    - **ADRs a citar:** `branch-padrao-6.6.0`, `c7-depende-da-branch-6.6.0.1-do-ctrl-e`,
      `homolog-liberada-para-commit-direto` e `branch-de-producao-como-base`.

**Antes de apagar: o que vira backlog** (sub-atividade, uma por item, antes do passo que apaga os documentos)
- **Da `autenticacao-e-autorizacao.md`:**
  - a matriz rota × permissão e as Policies (§5.3: o insumo da futura atividade de permissões);
  - a loja por usuário e o escopo por loja (§5.2);
  - o `X-Cliente` e o `sessao:revogar`.
- **Da `integracao.md` e do `infra/README.md` §12:** o modelo central multi-cliente (já tem ADR `proposta`) e o
  equipamento do cliente.
- **Da `api-legado.md`:** o PIX real e a pendência via API do legado, se o código de hoje não os tiver.
- **Do `SESSAO.md` §7:** o token do Ctrl-e guardado em claro na `api/v1` (achado de segurança, para a equipe do Ctrl-e).
- **Do `METODOS-CTRLE.md` e do `IMPEDIMENTOS.md`:** o que ainda depende de alguém. Um item por pendência real.
- **Já registrados, não repita:** a divergência do `0` no Web e as ADRs `pix-tipo…` e `nome-do-tecnico…`.

**O que sai e as citações**
- **Saem do Ctrle7Api** (`git rm`): `docs/decisoes/produto.md`, `integracao.md`, `autenticacao-e-autorizacao.md` e
  `situacoes-balcao.md`; `docs/integracoes/api-legado.md` e `vinculo-ctrle.md`; `docs/infra/README.md` e
  `docs/infra/instalacao.md`.
- **Cada citação a um deles,** fora de arquivo de ADR, passa a apontar para o documento ou a ADR que hoje tem aquele
  conteúdo. Por exemplo: "`decisoes/integracao.md` §2" vira a ADR `escrita-no-legado-passa-pela-api-do-ctrl-e`;
  "`api-legado.md` §8" vira `integracoes/core-e-pix.md`. Lista de partida, a conferir com `git grep`:
  - **Ctrle7Api:**
    - em código e testes: `app/Exceptions/FontePagamentoNaoEhSimuladaException.php`,
      `app/Exceptions/OsFaturamentoException.php`, `app/Services/Pagamento/ConfirmarPagamento.php`,
      `app/Services/Os/FaturarOs.php`, `app/Http/Controllers/Api/V1/OsController.php`,
      `database/seeders/CtrleSeeder.php`, a migration `2026_09_14_150000_campo_personalizado_na_abertura.php`,
      `tests/Feature/PagamentoConfirmarModoTest.php`, `DesfechoMovimentoTest.php`, `FiltrosDeListaTest.php` e
      `TipoOsSemAtividadesTest.php`;
    - em configuração e documentação: `README.md`, `.env.example`, `docs/infra/nginx/ctrle7.conf` (comentário),
      `docs/glossario.md`, `docs/produto/os-e-projeto.md` e `docs/produto/sessao-e-acesso.md`;
    - em `skills/code-review-ctrle7-api/` (`SKILL.md`, `referencias/negocio.md`, `seguranca.md` e `performance.md`).
  - **Ctrle7Web:** `README.md`, `docs/implantacao/instalacao.md`, `src/util/sessaoNavegador.ts`,
    `src/paginas/OsLista.vue` e `skills/code-review-ctrle7-web/referencias/seguranca.md`.
  - **Ctrle7Mobile:** `README.md`, `docs/implantacao/instalacao.md`, `docs/.IA/REGRAS-NEGOCIO.md` (só o caminho) e
    `skills/code-review-ctrle7-mobile/referencias/seguranca.md`.
- **`docs/produto/sessao-e-acesso.md`, linha 59,** aponta o desenho da matriz rota × permissão em
  `autenticacao-e-autorizacao.md`. A frase sai, porque a matriz vai para o backlog.
- **Citação dentro de ADR fica como está:** ADR não se edita.
- **A raiz do REIN** (`docs/.IA/ARMADILHAS.md` cita um destes): é da atividade 6.

**Os passos (exatamente estes 15)**
- **Passos 1 a 11:** um documento cada, na ordem acima. São de documentação, em Opus, e rodam em paralelo: cada um
  escreve só o seu arquivo e lê as fontes por caminho absoluto. O teste de cada um:
  - `Status: aceita` no topo;
  - nas integrações, as seções da forma fixa;
  - nada de nome de pessoa, endereço (fora de `ambientes.md`), "leva", "rodada" ou "não implementado";
  - o relato lista o que foi para o backlog.
- **Passo 12 (Ctrle7Api, documentação, Sonnet):** o `git rm` dos 8 documentos e as citações do Api, inclusive em
  código e testes. Só comentários mudam no código. Teste: o `git grep` dos 8 nomes, fora de ADR, não acha nada, e a
  suíte de arquitetura passa.
- **Passo 13 (Ctrle7Web, documentação, Sonnet):** as citações do Web. Teste: `npm run test:src`.
- **Passo 14 (Ctrle7Mobile, documentação, Sonnet):** as citações do Mobile. Teste: `npm test`.
- **Passo 15 (Ctrle7Api, documentação, Sonnet):** o `docs/README.md`. O índice lista `integracoes/`, `arquitetura/` e
  `infra/` com os documentos novos, e os quatro longos de `decisoes/` somem dele. Teste: nenhum link do índice quebra.

Os passos 12 a 15 vêm depois dos 11 primeiros. O backlog se registra antes do passo 12. Sem review por passo: o review
final, em Opus, cobre tudo.

**Pronto quando**
- Os 11 documentos existem, cada um com `Status: aceita`. Os de integração estão na forma fixa.
- Os 8 documentos antigos saíram, e nenhum dos três repositórios os cita fora de arquivo de ADR.
- Nenhum documento novo tem nome de pessoa, cliente, base de teste, IP, host, diário ou "não implementado". O
  endereço público aparece só em `infra/ambientes.md`.
- Cada pendência que saiu dos documentos virou um item de backlog, listado no relato.
- O índice lista tudo o que existe em `docs/` fora da `.IA`, sem link quebrado.
- As suítes passam: a de arquitetura e a completa do Api (comando do `ambientes.json`; conte "0 failed + exit 0"),
  `npm run verificar` no Web, e `typecheck`, `lint` e `test` no Mobile.

**Para o cartão do merge:** a base da verdade ganha `integracoes/` (5), `arquitetura/` (3) e `infra/` (3); saem os
quatro documentos longos, o `api-legado`, o `vinculo-ctrle`, o `infra/README` e o `infra/instalacao`; o índice muda.

**Fora desta atividade**
- Os `REGRAS-NEGOCIO.md`, as `ARMADILHAS`, os `CLAUDE.md` e os `README.md` dos repositórios, e a raiz do REIN: são da
  atividade 6. Nesta, os `REGRAS-NEGOCIO` só têm um caminho corrigido, no Mobile.
- O guia de instalação do Web e o do Mobile (`docs/implantacao/instalacao.md` de cada um): continuam onde estão, e só
  as citações deles ao Api mudam.

**Roteiro de teste (depois do merge na `homolog`)**
1. No Azure, abra `Ctrle7Api/docs/README.md`. Espere: as seções de integrações, arquitetura e infra com os documentos
   novos, e nada de `decisoes/produto.md` nem `integracao.md`.
2. Abra `docs/integracoes/sessao-handoff.md`. Espere: o fluxo do handoff e do login do técnico em diagrama, quem emite
   cada token e onde fica, sem o achado do token em claro (que foi para o backlog).
3. Abra `docs/infra/publicacao.md`. Espere: a ordem de instalação, as variáveis e o atualizar e voltar atrás, em um
   documento só.
4. No backlog do REIN na plataforma, confira os itens novos: a matriz rota × permissão, o escopo por loja, o token em
   claro e os outros listados no relato.
