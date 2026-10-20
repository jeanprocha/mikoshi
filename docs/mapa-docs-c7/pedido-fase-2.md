# Pedido da fase 2: o esqueleto da base da verdade no Ctrle7Api

> Texto para abrir como **atividade nova** no projeto REIN, na plataforma. Não é um pedido de documentação, porque
> leva também uma fase de código. Fonte: [PLANO-DOCS-C7.md](../PLANO-DOCS-C7.md), fase 2, e
> [MAPA-DOCS-C7.md](../MAPA-DOCS-C7.md) §2. Pré-requisito: a tag `docs-antes-duas-bases-2026-10-20` na `homolog`
> dos três repositórios.

---

**Título:** Esqueleto da base da verdade no Ctrle7Api

**Objetivo.** Dar à `docs/` do Ctrle7Api a forma da base da verdade do padrão das duas bases (skill `padrao-ia`,
§3), sem reescrever conteúdo. É a primeira de várias atividades de migração: as próximas preenchem `decisoes/`,
`produto/`, `arquitetura/` e reescrevem `integracoes/` e `infra/`. Nesta, entram só três coisas: os nomes das
pastas, o índice e o glossário. As citações aos caminhos novos se atualizam em todos os lugares.

**Repositórios:** Ctrle7Api (principal), Ctrle7Web e Ctrle7Mobile (só citações).

**O que fazer**

1. **Renomear as pastas do Ctrle7Api,** com `git mv` e os arquivos com o mesmo nome:
   - `docs/integracao/` → `docs/integracoes/` (`api-legado.md`, `vinculo-ctrle.md`);
   - `docs/implantacao/` → `docs/infra/` (`README.md`, `instalacao.md`, `nginx/ctrle7.conf`).

   O conteúdo não muda. A única mexida permitida é no cabeçalho de cada documento movido: a primeira linha depois do
   título passa a ser `Status: aceita`, e sai o cabeçalho de "revisão contra o commit", se houver.

2. **Reescrever o `docs/README.md` como o índice da base da verdade.**
   - Abre com uma frase sobre o que é a base da verdade do C7 e para quem (pessoas e agentes). Diz que o Web e o
     Mobile apontam para ela, e que a base de conhecimento dos agentes é a `docs/.IA` de cada repositório.
   - Depois, uma linha por documento que existe: o caminho, para que serve e o Status.
   - Os quatro documentos de `docs/decisoes/` (`produto.md`, `integracao.md`, `autenticacao-e-autorizacao.md`,
     `situacoes-balcao.md`) ficam no índice como "em migração: vão ser divididos em `produto/`, `integracoes/` e ADRs".
     Nesses quatro, só mudam os links para as pastas renomeadas (item 4); o resto fica como está.
   - Por último, as pastas que ainda não existem (`produto/`, `arquitetura/`), em uma linha cada, com o que vão
     guardar. Não crie pasta vazia nem `.gitkeep`.
   - Nada de cabeçalho de revisão, data ou "revisado contra o commit".

3. **Escrever o `docs/glossario.md`** (`Status: aceita`), destilado das fontes abaixo. Nada é gerado do zero.
   - **Forma:** um termo por linha, a definição em uma frase, agrupados por assunto (o produto, o domínio da OS, o
     Ctrl-e legado e o ERP, os sistemas e lugares).
   - **Fontes:**
     - o `GLOSSARIO.md` da raiz do REIN (`~/projetos/rein/docs/.IA/GLOSSARIO.md`), menos o termo Thanos/Visão;
     - o "Vocabulário" do `docs/.IA/REGRAS-NEGOCIO.md` do Api;
     - o §17 de `docs/integracao/api-legado.md`;
     - o "Glossário" do `REGRAS-NEGOCIO.md` do Web;
     - os "Termos" do `REGRAS-NEGOCIO.md` do Mobile.
   - **Termo repetido entra uma vez:** a definição mais clara, conferida contra o código de hoje.
   - **Só definição.** Regra de negócio ("toda atividade tem data", "faturada não volta") não entra; essa vai para
     `produto/` numa atividade futura. Instrução ("não se toca", "o nome real nunca entra") também não.
   - **Sem nome de pessoa** (use o papel), de cliente ou de base de teste, e sem IP, host interno ou porta.
   - **Os termos que não se confirmarem no código nem nos documentos** ficam de fora. Liste-os no relatório da fase.
   - **Ponteiro só para documento que existe** depois desta atividade.
   - Os glossários dentro dos `REGRAS-NEGOCIO.md` continuam onde estão: esses arquivos saem inteiros numa atividade
     futura.

4. **Atualizar cada citação aos caminhos antigos do Ctrle7Api.**
   - **Regra para não errar:** muda só o caminho que aponta para um arquivo **do Ctrle7Api**. O Web e o Mobile têm o
     próprio `docs/implantacao/instalacao.md`, que continua com esse nome. Por isso uma citação "`docs/implantacao/…`
     de cada um", ou "`Ctrle7Web`, `docs/implantacao/…`", fica como está.
   - **ADR não se edita:** as citações dentro de `docs/.IA/decisoes/` dos três repositórios ficam como estão.
   - **Lista de partida** (conferir com `git grep -n -E "(integracao|implantacao)/"` no começo da fase):

     | Repositório | Fase de documentação | Fase de código |
     |---|---|---|
     | Ctrle7Api | `CLAUDE.md` (linhas 83 e 84); `docs/README.md`; os quatro `docs/decisoes/*.md`, só os links; os próprios `docs/infra/*` e `docs/integracoes/*`, inclusive o `sudo cp docs/implantacao/nginx/…` do guia | `README.md` (raiz); `.env.example`; os comentários em `app/Exceptions/FontePagamentoNaoEhSimuladaException.php`, `app/Services/Pagamento/ConfirmarPagamento.php`, `database/seeders/CtrleSeeder.php`, `tests/Feature/AnexoUrlAssinadaTest.php` e `tests/Feature/PagamentoConfirmarModoTest.php`; `skills/code-review-ctrle7-api/` (`SKILL.md`, `referencias/negocio.md`, `referencias/performance.md`) |
     | Ctrle7Web | `docs/implantacao/instalacao.md`, só as citações ao `Ctrle7Api` | `README.md`, só as citações ao `Ctrle7Api` |
     | Ctrle7Mobile | `docs/implantacao/instalacao.md`, só as citações ao `Ctrle7Api` | `README.md`, só as citações ao `Ctrle7Api` |

   - **Os hooks `testes.sh`** dos três criam `docs/infra/` e `docs/implantacao/` como fixture do teste do
     `docs-protegidos`: não são citação e não mudam.

**Fases sugeridas**
1. **Documentação no Ctrle7Api** (`documentacao: true`): os itens 1 a 3 e as citações dele que estão em `docs/` e no
   `CLAUDE.md`.
2. **Documentação no Ctrle7Web e no Ctrle7Mobile** (`documentacao: true`): as citações no `docs/implantacao/instalacao.md`
   de cada um.
3. **Código nos três** (fase comum, com review): só citações em `README.md`, `.env.example`, comentários e skills.
   Nenhuma mudança de comportamento.

**Pronto quando**
- `git grep -n -E "docs/(integracao|implantacao)/" -- . ':!docs/.IA/decisoes'` no Ctrle7Api só acha as citações
  aos guias do Web e do Mobile.
- No Web e no Mobile, nenhuma citação ao `Ctrle7Api` aponta para `docs/implantacao/` ou `docs/integracao/`.
- O `docs/README.md` lista todo arquivo de `docs/` fora da `.IA`, e nenhum link dele aponta para arquivo inexistente.
- O `docs/glossario.md` existe com `Status: aceita` e não tem regra, nome de pessoa, cliente, IP nem host.
- A suíte de cada repositório passa (só comentários mudaram).

**Para o cartão do merge:** a base da verdade muda nos documentos movidos (só o cabeçalho), no `docs/README.md` e
no `docs/glossario.md` (novos).

**Fora desta atividade:** o conteúdo de `integracoes/` e `infra/` (fase 5), a divisão dos quatro documentos de
`decisoes/` (fase 3), as ADRs (fase 3) e os `REGRAS-NEGOCIO.md` (fase 4).

**Roteiro de teste (para o Jean, depois do merge na `homolog`)**
1. No Azure, abra `Ctrle7Api/docs/README.md` na `homolog` e clique em cada link. Espere: todos abrem.
2. Abra `docs/glossario.md`. Espere: termos com uma frase cada, agrupados, sem regra e sem nome de pessoa.
3. Abra `docs/infra/instalacao.md`. Espere: o mesmo guia de antes, só com `Status: aceita` no topo e o caminho
   do nginx em `docs/infra/nginx/`.
4. No `README.md` do Web e do Mobile, clique nas citações ao Api. Espere: apontam para `docs/infra/…`.
