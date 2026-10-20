# Pedido da fase 3b: as decisões do Ctrle7Web e do Ctrle7Mobile na base da verdade

> Texto para abrir como **atividade nova** no projeto REIN, na plataforma. Fonte: [PLANO-DOCS-C7.md](../PLANO-DOCS-C7.md),
> fase 3, e as linhas de ADR de [Ctrle7Web.md](Ctrle7Web.md) §5 e [Ctrle7Mobile.md](Ctrle7Mobile.md) §3, com as
> recomendações do mapa que o Jean aprovou. Segue a fase 3a (Api e raiz), já na `homolog`.

---

Título: As decisões do Ctrle7Web e do Ctrle7Mobile na base da verdade

**Objetivo.** Levar para `Ctrle7Api/docs/decisoes/` (a base da verdade do C7) as decisões (ADRs) de produto,
arquitetura, integração e infra que hoje estão na `docs/.IA/decisoes/` do Web e do Mobile. As que repetem uma decisão
que já está no Api passam a apontar para ela. Na `.IA` de cada um ficam só as decisões de desenvolvimento e o
histórico. É a continuação da atividade "As decisões do Ctrle7Api e da raiz", já na `homolog`, com as mesmas regras.

**Regras que valem para a atividade inteira**
- **ADR aceita não se edita.** O corpo de uma ADR que muda de lugar chega intacto. A única mexida permitida é o
  cabeçalho: a linha `Status:` logo abaixo do título (`Status: aceita` quando não havia nenhuma) e a saída da linha
  "Última revisão … contra o commit". Uma linha `Status:` só por arquivo.
- **Mover de repositório:**
  1. `cp` da ADR do Web ou do Mobile para `Ctrle7Api/docs/decisoes/`, com o mesmo nome, e o cabeçalho do padrão;
  2. `git rm` na origem.

  O diff da cópia contra a origem mostra só o cabeçalho.
- **Superar no lugar.** Quando a mesma decisão já tem uma ADR no Api, a do Web ou do Mobile fica onde está e só a
  linha `Status:` muda, para `superada por Ctrle7Api/docs/decisoes/<nome>.md`.
- **ADR nova** segue o §7 do padrão (título; `Status:`; Contexto; Decisão; Consequências), cabe em uma página, leva
  no nome a data da decisão original e é destilada das fontes indicadas.
- **Sem nome de pessoa** (use o papel), de cliente ou de base de teste, e sem IP, host, porta ou endereço de
  serviço, em nada que esta atividade escreve. Endereço de serviço se aponta para `Ctrle7Api/docs/infra/README.md`.
- **Divergência entre uma decisão e o código de hoje** vai para o relato da fase, não para o texto da ADR.
- **Hook de commit lento:** se algum ficar parado mais de 10 minutos, pare e me pergunte.

**O que fazer**

1. **Ctrle7Web** (`docs/.IA/decisoes/`, 36 ADRs):
   - **Mover para `Ctrle7Api/docs/decisoes/` (8):**
     - `2026-09-21-cancelar-cobranca-sem-guarda-de-permissao`;
     - `2026-09-21-modulo-campo-sempre-ligado`;
     - `2026-09-21-repositorio-separado-do-prototipo`;
     - `2026-10-03-quadro-do-ctrle-legado-em-iframe`;
     - `2026-10-03-sessao-do-c7-na-casca` (já tem `Status: superada em parte por …`; mantenha);
     - `2026-10-09-selo-dados-ficticios-removido`;
     - `2026-10-13-quadro-permite-clipboard-write`;
     - `2026-10-13-site-por-versao-com-base-no-build`.
   - **Superar no lugar (4):**

     | ADR do Web | Superada por (`Ctrle7Api/docs/decisoes/`) |
     |---|---|
     | `2026-09-26-fuso-hora-de-parede-da-loja` | `2026-09-26-hora-de-parede-da-loja.md` |
     | `2026-09-26-status-fora-do-patch` | `2026-09-26-status-fora-do-patch-de-os-e-atividade.md` |
     | `2026-09-26-impedida-formulario-e-fotos-do-impedimento` | a ADR nova da impedida (item 3) |
     | `2026-09-26-post-sem-resposta-reconcilia-antes-de-repetir` | a ADR nova do `POST` sem resposta (item 3) |
   - **Saem (4, `git rm`):** `2026-09-21-branches-homolog-e-master`, `2026-09-21-entrega-em-etapas-com-review`,
     `2026-09-21-listartecnicos-normalizado` e `2026-09-26-embutido-da-apresentacao-removido`.
   - **Ficam (decisões de desenvolvimento, 13):**
     - `contraste-risco-forte-e-cor-de-cadastro`, `doca-assincrona-com-pre-carga`;
     - `retry-delete-404-e-post-fora-do-retry`, `padroes-de-front-da-revisao-da-equipe`, `os-mapa-por-area-visivel`;
     - `put-patch-que-versiona-fora-do-retry`, `fronteira-das-garantias`, `store-de-cadastros-revalida-ao-abrir`;
     - `confirmacao-do-sistema-sem-dialogo-nativo`, `review-proporcional-ao-que-mudou`;
     - `paginas-no-visual-do-prototipo`, `duas-bases-e-docs-protegidos`;
     - `src-so-ts-e-vue-e-http-interno`. Esta tem uma "Emenda" no corpo: o `Status:` dela diz `superada em parte por`
       a ADR que a emenda aponta.
   - **Ficam como histórico (7), já superadas:** `padrao-de-ia-aplicado`, `selo-ambiente-de-demonstracao-mantido`,
     `armadilhas-viram-criterios`, `casca-com-barra-lateral`, `homolog-em-demonstracao-e-documentacao-fonte-unica`,
     `casca-no-visual-do-prototipo` e `ia-enxuta`.

2. **Ctrle7Mobile** (`docs/.IA/decisoes/`, 46 ADRs):
   - **Mover para `Ctrle7Api/docs/decisoes/` (11):**
     - `2026-09-21-localizacao-em-uso-nunca-bloqueia`;
     - `2026-09-21-react-native-em-vez-de-capacitor`;
     - `2026-09-21-token-no-cofre-e-modo-demonstracao-por-build`;
     - `2026-09-22-formulario-obrigatoria-bloqueia-avancar`;
     - `2026-09-22-pix-tipo-obrigatorio-e-cancelado-por`;
     - `2026-09-24-homolog-liberada-para-commit-direto` (vale para os três repositórios);
     - `2026-09-26-perfil-completo-fora-da-api-por-ora`;
     - `2026-09-26-pix-valor-com-milhar-e-confirmacao`;
     - `2026-10-03-demonstracao-com-sessao`;
     - `2026-10-03-escopo-do-tecnico-na-api`;
     - `2026-10-03-login-real-ligado`.
   - **Superar no lugar (4):**

     | ADR do Mobile | Superada por (`Ctrle7Api/docs/decisoes/`) |
     |---|---|
     | `2026-09-26-carimbos-em-hora-de-parede` | `2026-09-26-hora-de-parede-da-loja.md` |
     | `2026-09-26-patch-atividade-sem-status` | `2026-09-26-status-fora-do-patch-de-os-e-atividade.md` |
     | `2026-09-26-impedida-aceita-formulario-e-fotos` | a ADR nova da impedida |
     | `2026-09-26-post-sem-resposta-reconcilia-antes-de-repetir` | a ADR nova do `POST` sem resposta |
   - **Saem (2, `git rm`):** `2026-09-22-anexos-url-de-imagem-e-cabecalhos` e `2026-09-22-perfil-edicao-sem-sessao-real`.
   - **Ficam como histórico (7):**
     - as já superadas: `branch-feature-com-pr-para-homolog-travada`, `review-por-fase`, `mapa-react-native-maps`,
       `login-real-fora-desta-rodada` e `ia-enxuta-e-review-fora-do-repositorio`;
     - `2026-09-22-perfil-completo-contrato-api`: era uma proposta e nunca foi aceita. Ganha `Status: superada por
       Ctrle7Api/docs/decisoes/2026-09-26-perfil-completo-fora-da-api-por-ora.md`;
     - `2026-09-26-armadilhas-viram-criterios`: ganha o mesmo `Status:` que a do Api e a do Web têm (`superada em
       parte`), apontando para `2026-10-19-ia-enxuta-e-review-fora-do-repositorio.md`.
   - **Ficam (decisões de desenvolvimento, 22):**
     - `atividade-detalhe-e-modelo-bruto`, `cache-de-evento-so-atualiza-nunca-invalida`;
     - `cofre-sem-permissoes-http-dev-vitrine`, `expo-e-expo-go`, `stack-typescript-navigation-query-zustand-axios`;
     - `abas-dentro-da-pilha`, `anexos-reducao-de-imagem-e-limite-de-tamanho`, `assinatura-svg-gesture-view-shot`;
     - `filtro-no-servidor-com-transicao`, `filtros-no-cliente-por-sessao`, `predictive-back-gesture-desligado`;
     - `rascunho-de-conclusao-por-cliente-e-atividade`, `splash-com-logo-da-rein`, `transicoes-de-pilha-app-rn-v2.3`;
     - `padroes-de-estilo-e-pre-commit-da-revisao-da-equipe`, `recusa-de-estado-invalida-o-cache`;
     - `flex-1-do-nativewind-nao-encolhe`, `onerror-por-hook-sem-global`, `src-so-esm-e-tsx`;
     - `review-proporcional-ao-que-mudou`, `duas-bases-e-docs-protegidos`;
     - `detalhe-vendedor-e-contadores-pendentes`, que fica porque 4 arquivos de `src/` a citam.

3. **ADRs novas em `Ctrle7Api/docs/decisoes/` (2):**
   - **`2026-09-26-impedida-aceita-formulario-e-fotos.md`** (produto, execução no campo). Fontes: a do Web
     (`impedida-formulario-e-fotos-do-impedimento`, com a tabela de travas) e a do Mobile
     (`impedida-aceita-formulario-e-fotos`).
     - A opção (a), que as duas deixavam "pendente de confirmar com o dono", foi aprovada pelo dono do produto em
       19/10/2026: escreva a decisão como aceita.
     - O caso ainda aberto, o impedimento que fecha a própria OS, não entra na ADR: vai ao relato como pendência.
   - **`2026-09-26-post-sem-resposta-reconcilia-antes-de-repetir.md`** (arquitetura dos clientes do C7). Fontes: a
     do Mobile (a mais completa: pagamento, anexo e evento) e a do Web.
     - É **uma ADR curta**, de uma página. A regra: um `POST` que não recebeu resposta reconcilia antes de repetir,
       enquanto a Api não tiver idempotência.
     - Os adendos de código das fontes não entram: o detalhe fica nas ADRs antigas, que viram histórico.

4. **O índice `Ctrle7Api/docs/README.md`:** as 19 ADRs movidas e as 2 novas entram nos grupos de produto,
   arquitetura, integração e infra, uma linha por ADR, com o assunto e o Status.

5. **As citações aos caminhos que mudaram**, fora de arquivos de ADR (citação dentro de ADR fica como está).
   - **ADR movida ou superada:** onde se cita `docs/.IA/decisoes/<nome>.md` de uma ADR do Web ou do Mobile que foi
     para o Api, ou que foi superada por uma do Api, a citação passa a ser `Ctrle7Api`, `docs/decisoes/<nome>.md`.
     É texto: um link relativo entre repositórios não abre no Azure. Lista de partida, a conferir com `git grep`:
     - **Ctrle7Web:** `src/` (`router/guard.ts`, `router/semSessao.ts`, `api/ctrleMenu.ts`, `paginas/QuadroCtrle.vue`,
       `componentes/casca/TopoCasca.vue`, `util/baseDoBuild.ts`, `util/baseDoSite.ts`, `util/dataUtc.ts`,
       `util/travaAtividade.ts` e o teste dele, `composables/useGruposMenu.test.ts`,
       `composables/atividade/useFormularioAtividade.ts`, `composables/os/useCriacaoOs.ts`, os `util/*Conferido.ts`,
       `util/registroDoEnvio.ts`, `api/publico.test.ts`, `router/base.test.ts`), `vite.config.ts`, `README.md`,
       `docs/implantacao/instalacao.md`, `docs/.IA/ARMADILHAS.md`, `docs/.IA/REGRAS-NEGOCIO.md` e
       `skills/code-review-ctrle7-web/`;
     - **Ctrle7Mobile:**
       - em `src/`: `api/atividades.ts`, `api/falhaSemResposta.ts`, `api/pagamentos.ts`, `api/sessao.ts`, `api/tipos.ts`,
         `componentes/FolhaConfirmacao.tsx`, `sessao/escolhaDemonstracao.ts`, `sessao/sessao.ts`, `telas/Hoje/index.tsx`,
         `telas/Formulario.tsx`, `telas/Perfil/index.tsx`, `telas/Concluir/CobrancaPix/*`, `util/atividades.ts` e os
         testes que as citam;
       - fora de `src/`: `CLAUDE.md`, `docs/.IA/README.md`, `docs/.IA/REGRAS-NEGOCIO.md` e
         `skills/code-review-ctrle7-mobile/`;
     - **Ctrle7Api:** `skills/code-review-ctrle7-api/referencias/negocio.md`, onde a ADR do `POST` sem resposta passa
       a ser a do próprio Api.
   - **ADR que saiu:** o comentário mantém o porquê e perde o ponteiro. Hoje esses ponteiros estão em
     `Ctrle7Web/src/App.vue` (embutido da apresentação) e `Ctrle7Mobile/src/telas/Perfil/index.tsx` (perfil sem sessão
     real).
   - **As skills de code review do Web** (`SKILL.md:166` e `:533`) **e do Mobile** (`SKILL.md:294` e `:297`) mandam
     olhar `../Ctrle7Api/docs/.IA/decisoes/`. Passam a mandar olhar as duas pastas do Api: `docs/decisoes/` (base da
     verdade) e `docs/.IA/decisoes/` (desenvolvimento).
   - **Cuidado no Web:** a regra `@typescript-eslint/ban-ts-comment` do `eslint.config.js` exige que a descrição de
     um `@ts-expect-error` cite `docs/.IA/decisoes/…`. Hoje não há nenhum. Se aparecer, ele continua citando uma ADR
     que fica na `.IA` do Web.

**Pronto quando**
- `Ctrle7Api/docs/decisoes/` ganhou as 19 movidas e as 2 novas: são 57 ADRs, ao lado dos quatro documentos longos.
  Cada cópia, comparada com a origem na `homolog`, difere só no cabeçalho.
- A `docs/.IA/decisoes/` do Web ficou com 24 ADRs (13 de desenvolvimento, 7 históricas, 4 superadas), e a do Mobile
  com 33 (22, 7 e 4).
- Toda ADR dos três repositórios tem uma linha `Status:` só e nenhuma "Última revisão".
- Fora de arquivos de ADR, nenhum dos três repositórios cita `docs/.IA/decisoes/<nome>` de uma ADR que saiu da `.IA`
  do Web ou do Mobile.
- As 2 ADRs novas cabem em uma página, seguem o §7 e não têm nome de pessoa, cliente, base de teste nem endereço.
- O índice lista toda ADR de `Ctrle7Api/docs/decisoes/`, e nenhum link dele quebra.
- A suíte e o lint do Web e do Mobile passam, e a do Api também, se algo dele mudar fora de `docs/`.

**Para o cartão do merge:** a base da verdade ganha as 19 ADRs movidas e as 2 novas, e o índice muda. Na `.IA` do Web
saem 12 ADRs, e na do Mobile, 13.

**Fora desta atividade**
- O texto dos `REGRAS-NEGOCIO.md`: só as citações de caminho mudam neles, e o resto é da fase 4.
- Os quatro documentos longos do Api, que são das fases 4 e 5.
- A raiz do REIN, que é da fase 7.
- O caso do impedimento que fecha a própria OS: vai para o backlog.

**Roteiro de teste (depois do merge na `homolog`)**
1. No Azure, abra `Ctrle7Api/docs/README.md`. Espere: as ADRs vindas do Web e do Mobile (por exemplo, "sessão do C7
   na casca" e "login real ligado") nos grupos certos, e cada link abrindo.
2. Abra `Ctrle7Api/docs/decisoes/2026-09-26-impedida-aceita-formulario-e-fotos.md`. Espere: uma página, a opção (a)
   como decisão aceita, sem "pendente".
3. Abra a `docs/.IA/decisoes/` do Web. Espere: 24 arquivos. A `fuso-hora-de-parede-da-loja` diz
   `Status: superada por Ctrle7Api/docs/decisoes/2026-09-26-hora-de-parede-da-loja.md`.
4. No seu PC, rode `npm test` no Mobile, sem prefixo de fuso, e a suíte do Web pelo comando do `README.md` dele.
   Espere: tudo verde.
