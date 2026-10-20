# Pedido da fase 3a: as decisões do Ctrle7Api e da raiz na base da verdade

> Texto para abrir como **atividade nova** no projeto REIN, na plataforma. Fonte: [PLANO-DOCS-C7.md](../PLANO-DOCS-C7.md),
> fase 3, e [MAPA-DOCS-C7.md](../MAPA-DOCS-C7.md) §3, com as linhas de ADR de [Ctrle7Api.md](Ctrle7Api.md) §3 e
> [raiz.md](raiz.md) §6. A fase 3b (as ADRs do Web e do Mobile) vem depois.

---

Título: As decisões do Ctrle7Api e da raiz na base da verdade

**Objetivo.** Levar para `Ctrle7Api/docs/decisoes/` as decisões (ADRs) de produto, arquitetura, integração e infra
que hoje estão na `docs/.IA/decisoes/` do Api e na `.IA` da raiz do REIN. Também escrever como ADR as decisões que
hoje só existem nas atas longas. Na `.IA` do Api ficam só as decisões de desenvolvimento e o histórico. É a segunda
atividade da migração para as duas bases (skill `padrao-ia`, §3, §7 e §13). O Web e o Mobile têm a atividade deles
depois; nesta, eles só recebem a troca de caminho nas citações às ADRs do Api.

**Regras que valem para a atividade inteira**
- **ADR aceita não se edita.** O corpo de uma ADR que muda de lugar chega intacto. A única mexida permitida é o
  cabeçalho: a linha `Status:` logo abaixo do título (`Status: aceita` quando não havia nenhuma) e a saída da linha
  "Última revisão … contra o commit". Uma linha `Status:` só por arquivo.
- **Mover** uma ADR dentro do Api é `git mv` de `docs/.IA/decisoes/` para `docs/decisoes/`, com o mesmo nome.
- **ADR nova** segue o formato do §7 do padrão (título; `Status:`; Contexto; Decisão; Consequências), cabe em uma
  página, leva no nome a data da decisão original (`AAAA-MM-DD-titulo-curto.md`) e é destilada das fontes indicadas.
  Nada é gerado do zero. Antes de escrever, confira se uma ADR movida já registra aquela decisão: se registra, não
  escreva, e diga no relato.
- **Sem nome de pessoa** (use o papel), de cliente ou de base de teste, e sem IP, host interno ou porta, em nada que
  esta atividade escreve.
- **Divergência entre uma decisão e o código de hoje** vai para o relato da fase, não para o texto da ADR.

**O que fazer**

1. **As ADRs do Ctrle7Api** (`docs/.IA/decisoes/`):
   - **Mover para `docs/decisoes/` (18):**
     - `2026-09-23-git-commit-sha-na-versao-publicada`;
     - `2026-09-23-nome-do-tecnico-vem-do-legado`;
     - `2026-09-23-throttle-nas-rotas-publicas`;
     - `2026-09-24-c7-migrations-tabela-do-projeto`;
     - `2026-09-26-apresentacao-e-demo-saem-da-api`;
     - `2026-09-26-desfecho-de-garantia-exige-garantia-sim`;
     - `2026-09-26-efeito-concluir-espera-atividades-em-aberto`;
     - `2026-09-26-evento-e-resposta-recusados-em-encerrada` (o corpo cita `RegistrarEventoAtividade::TRANSICOES`,
       hoje `EstadoAtividade::origensDoEvento`; move intacta mesmo assim);
     - `2026-09-26-mensagens-de-validacao-em-portugues`;
     - `2026-09-26-os-mapa-com-bbox-e-limite`;
     - `2026-09-26-patch-de-tecnico-recusa-campo-desconhecido`;
     - `2026-09-27-politica-unica-de-saida`;
     - `2026-10-03-menu-do-ctrl-e-na-api`;
     - `2026-10-14-atividade-com-data-obrigatoria`;
     - `2026-10-14-c7-publico-pelo-cdn`;
     - `2026-10-14-projeto-conclui-por-acao`;
     - `2026-10-14-tecnico-habilitado-no-tipo`;
     - `2026-10-15-anexo-por-url-assinada`.
   - **Ficam na `.IA` e viram superadas por uma ADR nova** (item 3):
     - `2026-09-26-api-trabalha-em-hora-de-parede-da-loja`;
     - `2026-09-26-status-sai-dos-patch`.
   - **Ficam na `.IA` (decisões de desenvolvimento, 10):**
     - `guarda-dupla-de-escrita-no-legado`, `tabelas-padrao-do-laravel-podadas`,
       `arquitetura-em-camadas-da-revisao-da-equipe`;
     - `fronteira-da-garantia-por-maquina`, `padronizacao-em-camadas`, `permissao-por-camada`;
     - `ddev-para-desenvolvimento`, `cliente-do-legado-na-camada-gateways`, `review-proporcional-ao-que-mudou`,
       `duas-bases-e-docs-protegidos`.

     `permissao-por-camada` é a `decisao` que o `tests/Arquitetura/excecoes.php` exige nessa pasta.
   - **Ficam como histórico (6), já superadas:** `api-restrita-a-rede-interna-ate-entrega-b`,
     `docs-da-api-em-duas-etapas`, `rotas-sem-autenticacao-e-model-cru-na-saida`, `armadilhas-viram-criterios`,
     `autenticacao-fora-das-correcoes-do-review` e `ia-enxuta`.
   - **Saem (10, `git rm`; a história fica no git):**
     - `pacotes-removidos`, `ping-nao-trazido-saude-por-up`, `rename-c2-para-os3-direto-no-codigo`;
     - `reordenacao-das-etapas`, `resources-e-vite-so-o-que-serve`, `sanctum-removido-desta-entrega`;
     - `users-vira-os3-usuario`, `atividade-detalhe-resource-muda-de-nome`, `base-repository-ate-a-fase-23`;
     - `config-da-cobranca-muda-de-classe`.
   - **Toda ADR que fica na `.IA` e não tem linha `Status:`** ganha `Status: aceita` e perde a "Última revisão".

2. **As ADRs da raiz do REIN** (`~/projetos/rein/docs/.IA/decisoes/`).
   - Os originais **ficam onde estão**: a raiz se esvazia numa atividade futura.
   - Como a raiz nunca foi versionada, uma ADR dela com nome de pessoa no corpo pode trocar o nome pelo papel
     ("a equipe do Ctrl-e"). É redação, não decisão; liste cada troca no relato.
   - **Copiar para `Ctrle7Api/docs/decisoes/`, com o mesmo nome e o cabeçalho do padrão:**
     - `2026-09-02-allfiscal-descontinuado-pelo-core`;
     - `2026-09-02-core-e-integrador-nao-sucessor-do-ctrle`;
     - `2026-09-21-ctrle7-em-tres-repositorios-no-azure`;
     - `2026-10-05-branch-de-producao-como-base` (já `Status: superada por 2026-10-06-branch-padrao-6.6.0.md`; a ADR
       do menu a cita pelo nome);
     - `2026-10-06-branch-padrao-6.6.0`, com `Status: superada em parte por <a ADR nova da 6.6.0.1> — a branch do
       Ctrl-e que o C7 usa`.
   - **Copiar para `Ctrle7Api/docs/.IA/decisoes/`:** `2026-09-27-garantia-por-maquina-e-contra-regressao-acidental`.
     É de desenvolvimento, e ADRs dos três repositórios a citam pelo nome.

3. **ADRs novas em `Ctrle7Api/docs/decisoes/`:**
   - **As que juntam decisões repetidas (2).** Na antiga do Api, só a linha `Status:` muda, para `superada por
     <nova>.md`. As cópias do Web e do Mobile ficam para a fase 3b.
     - **Hora de parede da loja** (arquitetura). Fontes: `api-trabalha-em-hora-de-parede-da-loja` (Api),
       `fuso-hora-de-parede-da-loja` (Web) e `carimbos-em-hora-de-parede` (Mobile).
     - **`status` fora do `PATCH` de OS e atividade.** Fontes: `status-sai-dos-patch` (Api), `status-fora-do-patch`
       (Web) e `patch-atividade-sem-status` (Mobile). Use a regra de validação que o código aplica hoje: a ADR do Api
       diz `prohibited`, e o código usa `missing`.
   - **As que hoje só existem nas atas** `docs/decisoes/integracao.md` e `docs/decisoes/autenticacao-e-autorizacao.md`
     (8). Cada uma leva a data em que foi decidida e `Status: aceita`, menos onde está indicado:
     - o C7 nunca escreve em tabela do legado: a escrita vai pela API do Ctrl-e (`integracao.md` §2);
     - o adiantamento fica no legado, e só o PIX entra no C7 (§3);
     - o módulo V3 se liga por flag do suporte; o cliente com OS V1/V2 só consulta (§4);
     - o C7 emite a própria sessão, e o token do legado fica cifrado; o navegador nunca o vê
       (`autenticacao…` §3);
     - as oito chaves de permissão `os3_*` (`autenticacao…` §5.1 e "Definições da equipe 22/09"). A decisão está
       aceita, mas a implementação é backlog;
     - a revogação de sessão avisada pelo legado, com `Status: aceita`. A decisão é deixar a revogação suspensa
       (`autenticacao…` §4.4);
     - endereço único no cdn, uma pasta por versão do Ctrl-e (`integracao.md`, "Definição da Rein com o Jean 13/10").
       Pode já estar coberta por `c7-publico-pelo-cdn`;
     - o modelo-alvo multi-cliente, com `Status: proposta` (`integracao.md` e `infra/README.md` §12).
   - **As da raiz (3):**
     - **O C7 consome os métodos feitos pela equipe do Ctrl-e,** a partir de `2026-10-15-c7-consome-metodos-da-jennifer`
       da raiz. O nome da pessoa sai do título, do arquivo e do corpo, e saem da Consequências os hashes, os clientes
       de teste e o stash local.
     - **Sessão e métodos do Ctrl-e para o C7,** a partir de `2026-10-16-sessao-e-metodos-do-ctrle-para-o-c7` da raiz.
       Entram só os itens 2, 3, 4, 6, 7 e 8: o código do usuário fora da requisição, a validade, as permissões depois,
       o tipo de movimento 4 fixo, o erro com motivo e o movimento vinculado.
       - Ficam fora os itens 1, 5 e 9, a seção "Em aberto" e o link para artefato privado.
       - O tipo de movimento 4 fixo substitui o "cada tipo de OS parametriza os movimentos" de `integracao.md` §1.
         Diga isso no Contexto; essa ADR antiga não se escreve.
     - **A branch `6.6.0.1` do Ctrl-e** (infra). Fato trazido da raiz do Linux, que não está na VPS: a `Ctrle/api/v1/`
       é versionada na `6.6.0.1` desde a `navegacao-c7`, e a `6.6.0` não a tem. Ou seja, o C7 depende da `6.6.0.1`,
       criada pela Rein para ele. Fontes: esse fato, o `CLAUDE.md` e a `docs/.IA/README.md` da raiz, e o
       `docs/infra/README.md` do Api. Supera em parte `2026-10-06-branch-padrao-6.6.0`.

4. **O índice `Ctrle7Api/docs/README.md`:**
   - uma linha por ADR de `docs/decisoes/` (o assunto e o Status), agrupadas por produto, arquitetura, integração e
     infra;
   - na linha do `decisoes/produto.md`, troque "dadas pelo Jean" pelo papel ("o dono do produto");
   - os quatro documentos longos de `decisoes/` continuam "em migração": o texto deles não muda nesta atividade.

5. **As citações aos caminhos que mudaram.**
   - **ADR movida.** Onde se cita `docs/.IA/decisoes/<nome>.md` de uma ADR movida, o caminho vira
     `docs/decisoes/<nome>.md`:
     - **Ctrle7Api:** `app/`, `config/`, `lang/`, `tests/`, `database/`, `skills/`, `README.md`, `CLAUDE.md`,
       `.env.example`, os quatro `docs/decisoes/*.md`, `docs/infra/*` e `docs/integracoes/*`;
     - **Ctrle7Web:** `src/`, só as citações às ADRs do Api;
     - **Ctrle7Mobile:** `src/` e `docs/implantacao/instalacao.md`, só as citações às ADRs do Api.
   - **ADR superada.** Onde o código cita a ADR do Api de hora de parede ou a de `status-sai-dos-patch`, o ponteiro
     passa para a ADR nova.
   - **ADR que saiu.** O comentário mantém o porquê e perde o ponteiro. Hoje esses ponteiros estão em:
     - `app/Contracts/BaseRepository.php`;
     - `skills/code-review-ctrle7-api/referencias/padroes.md`;
     - `docs/decisoes/autenticacao-e-autorizacao.md`;
     - `docs/infra/instalacao.md`;
     - `docs/integracoes/vinculo-ctrle.md`.
   - **Citações dentro de qualquer ADR,** dos três repositórios e da raiz, ficam como estão: ADR não se edita.
   - **Lista de partida, a conferir com `git grep` no começo da fase:**
     - **Ctrle7Web:** `src/api/tecnicosAdmin.ts`, `src/composables/os/useFaturamento.ts`, `src/util/travaAtividade.ts`,
       `src/util/mensagemDeErro.ts`, `src/api/etiquetas.ts`;
     - **Ctrle7Mobile:** `src/api/__testes__/contratoPoliticaDeSaida.test.ts`, `src/api/atividades.ts`,
       `src/api/tipos.ts` e `docs/implantacao/instalacao.md`.

**Pronto quando**
- `Ctrle7Api/docs/decisoes/` tem as 18 ADRs movidas, as 5 copiadas da raiz e as ADRs novas, ao lado dos quatro
  documentos longos. Toda ADR tem uma linha `Status:` só, e nenhuma tem "Última revisão".
- Nas 18 movidas e nas 5 copiadas, o diff contra a origem mostra só o cabeçalho (e, nas da raiz, a troca de nome
  por papel, listada).
- `Ctrle7Api/docs/.IA/decisoes/` tem só as 10 de desenvolvimento, as 6 históricas, as 2 superadas pelas novas e a
  da garantia por máquina, todas com `Status:`.
- Fora de arquivos de ADR, nenhum dos três repositórios cita `docs/.IA/decisoes/<nome>` de uma ADR que saiu da
  `.IA`.
- As ADRs novas cabem em uma página, seguem o §7 e não têm nome de pessoa, cliente, IP nem host.
- O índice lista toda ADR de `docs/decisoes/`, e nenhum link dele aponta para arquivo inexistente.
- A suíte do Api passa. A do Web e a do Mobile passam se algum arquivo deles mudar fora de markdown (só comentários
  mudam).

**Para o cartão do merge:** a base da verdade ganha as ADRs movidas, copiadas e novas, e o índice muda. Na `.IA` do
Api, saem 10 ADRs.

**Fora desta atividade**
- As ADRs do Web e do Mobile, inclusive as cópias de hora de parede, `status` fora do `PATCH`, impedida e `POST` sem
  resposta: são da fase 3b.
- O texto dos quatro documentos longos de `decisoes/`: vai para `produto/` e `integracoes/` nas fases 4 e 5.
- Os `REGRAS-NEGOCIO.md`.
- Apagar as ADRs da raiz: é da fase 7.
- O achado de segurança da raiz (o token do Ctrl-e guardado em claro): vai para o backlog, não para uma ADR.

**Roteiro de teste (depois do merge na `homolog`)**
1. No Azure, abra `Ctrle7Api/docs/README.md` na `homolog`. Espere ver as ADRs agrupadas, e clicar em cada uma abre.
2. Abra três ADRs movidas, por exemplo `docs/decisoes/2026-09-27-politica-unica-de-saida.md`. Espere: o mesmo texto
   de antes, com `Status: aceita` logo abaixo do título.
3. Abra a ADR nova da hora de parede, e depois a antiga em `docs/.IA/decisoes/`. Espere: a nova cabe em uma
   página, e a antiga diz `Status: superada por …`.
4. Abra a ADR nova "sessão e métodos do Ctrl-e para o C7". Espere: sem nome de pessoa, e com o tipo de movimento 4
   fixo.
5. Abra `docs/.IA/decisoes/` do Api. Espere: só decisões de desenvolvimento e histórico, cerca de 19 arquivos.
