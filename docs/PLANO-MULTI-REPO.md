# A Arquiteta em projeto com vários repositórios

> 2026-10-18 · plano para a ponte (`src/main/arquiteta.ts`, `atividades.ts`, `ambientes.ts`, `envelope.ts`,
> `ponte/ponte-arquiteta.mjs`, `ponte/ponte-trabalho.mjs`) e a plataforma web (`mikoshi-web`). Mapa de partida:
> levantamento de 2026-10-18 (cerca de 35 chamadas de `git`, todas na `projeto.pasta`).

## 1. O problema

A ponte conhece um projeto só por `ProjetoDaArquiteta = { apelido, pasta }` (atividades.ts:570) e trata a `pasta`
como um repositório git: branch da atividade, fases, worktrees, diffs, revisão, `consolidar`, `concluir`, produção
— tudo roda `git` ali (helper `git(pasta, args)`, arquiteta.ts:1324).

O primeiro projeto real com vários repositórios é o **REIN**: `~/projetos/rein` (não é repositório) com
`Ctrle7Web`, `Ctrle7Api`, `Ctrle7Mobile` (podem commitar, base `homolog`), `Ctrle` e `Core` (só leitura,
referência). No onboarding de 2026-10-18 apareceram as duas formas de falha:

- **explícita** — criar a branch (`fetch`), fases em paralelo (`rev-parse HEAD`), `consolidar`, verificação de produção;
- **calada** — o snapshot `fases/fase-N.diff` sai vazio (o review de fundo nunca roda e ninguém sabe), o aviso de
  árvore suja some, todo caminho vira "git cego" na revisão, o push do concluir só é relatado.

## 2. Decisões (Jean, 2026-10-18)

1. **Uma atividade pode tocar vários repositórios** — uma mudança na Api e no Web juntos é uma atividade só, com
   **uma branch de mesmo nome em cada repositório tocado**.
2. **Fases em paralelo ficam para depois**: em projeto com vários repositórios, a primeira versão roda as fases uma
   de cada vez (`executar_fases` recusa com motivo claro). O paralelo com worktree por repositório é uma etapa própria.
3. **O plano mora aqui**, junto do código que muda.

## 3. O desenho

- **Projeto de um repositório só não muda.** Tudo o que é novo só liga quando o projeto declara `repositorios`
  (dois ou mais). Sem a lista, cada linha de código segue o caminho de hoje — é o que protege o Pessoal e os demais.
- **Quem declara os repositórios é a plataforma**, no pedido que já lança a Arquiteta:
  `projeto: { apelido, pasta, repositorios: [{ nome, pasta, branchBase, somenteLeitura, protegidos }] }`.
  A fonte é a ficha (`git.repositorios[]`), que a tela mantém. A ponte não adivinha olhando o disco.
- **Cada fase pertence a um repositório** (`Fase.repositorio`, obrigatório em projeto com vários). O executor roda
  com `cwd` nele, o teste da fase roda nele, e os comandos de teste aceitos vêm do `ambientes.json` dele
  (`pastaIA(repo)/environment`). Com o `cwd` no repositório, o envelope volta a saber a branch atual
  (`ponte-trabalho.mjs:297`), e a proteção de push/merge funciona sem mudança.
- **Branch da atividade por repositório**: no `aprovar_plano`, para cada repositório **tocado pelas fases** (e só
  esses), `fetch` + checagem de árvore suja + `checkout -B <branch> origin/<base>`. O nome é o mesmo em todos. A
  base de cada um vem do `ambientes.json` dele; na falta, da ficha (`branchBase`). Se um falhar, nenhum fica pela
  metade: os que já trocaram de branch voltam para a base, e a atividade continua em "aguardando-ok" com o motivo.
- **`Atividade.branch` vira mapa** em projeto com vários (`branches: { Ctrle7Api: 'feat/x', Ctrle7Web: 'feat/x' }`);
  `branch` continua existindo para o caso de um repositório só.
- **Diff e revisão por repositório**: o snapshot da fase é o `git diff HEAD` do repositório dela; em `revisar_mudanca`
  os caminhos vêm com o nome do repositório na frente (`Ctrle7Api/app/X.php`) e o diff é a soma dos repositórios
  tocados, cada um com cabeçalho. Isso evita a colisão de `blocosPorArquivo` (o mesmo `package.json` em dois).
- **`consolidar`, `publicar_branch` e `concluir_atividade` por repositório**: commit, push e verificação de
  "nada a commitar" em cada repositório tocado; `producao` vira lista. **Azure DevOps: sem PR por enquanto** — a
  ponte publica a branch e o concluir diz isso; PR no Azure é etapa própria.
- **Só leitura e protegidos dentro da ponte** (hoje só existem como trava do git que a plataforma põe no clone):
  o envelope recusa escrever em repositório só leitura e ler arquivo protegido; `consolidar`/`publicar` recusam
  repositório só leitura; fase em repositório só leitura só pode ser de leitura.
- **A `.IA` do projeto** é a da `projeto.pasta` (`~/projetos/rein/docs/.IA`, já existe). Ela guarda o
  `session.md`/`backlog.md` da atividade; cada repositório guarda a sua (`docs/.IA` versionada + `environment/`).
- **Falha de git vira erro explícito** em projeto com vários repositórios: nada de diff vazio fingindo
  "sem mudança".

## 4. Fases

Cada fase tem os testes dela e roda a suíte inteira (`npm test -- --rapido` + as que dependem da VPS antes de
implantar). Fixture nova para todas: `scripts/fixtures/multi-repo` montada em pasta temporária — uma pasta-projeto
(não git) com dois clones de remotos *bare* locais (`app` e `api`, base `homolog`) e um terceiro só leitura (`ref`).

### Fase 1 — Contrato: a ponte conhece os repositórios
- `ProjetoDaArquiteta.repositorios?` (atividades.ts:570); o `main()` da ponte lê do pedido
  (ponte-arquiteta.mjs:1256/1518) e valida (pasta dentro da `projeto.pasta`, nome único, sem `..`).
- Prompt da Arquiteta: um bloco "Repositórios deste projeto" (nome, base, só leitura, protegidos) no
  `blocoPrompt`/contrato (ponte-arquiteta.mjs:1342); `estado_da_atividade` (arquiteta.ts:3738) lista os repositórios.
- ~~`interpretarFicha` lê `git.repositorios[]` como confirmação~~ — **não feito**: o pedido é a fonte (a plataforma
  monta a lista da própria ficha) e a ficha continua aparecendo como texto no prompt. Volta se aparecer divergência.
- **Pronto quando:** num projeto com a lista, o prompt e o `estado_da_atividade` mostram os repositórios; sem a
  lista, a saída é idêntica à de hoje (teste de igualdade do prompt).
- **Feito em 2026-10-18:** `src/main/repositorios.ts` (`validarRepositorios`, `ehMultiRepo`, `blocoRepositorios`,
  `resumoRepositorios`, `repositorioDe`), `ProjetoDaArquiteta.repositorios`, o `main()` da ponte valida a lista
  (inválida = aviso `repositorios-invalidos` e segue como projeto de uma pasta só) e soma o bloco ao prompt;
  `estado_da_atividade` mostra a linha "Repositórios: …". Teste: `scripts/testar-multi-repo.mjs` (32 verificações,
  inclusive o `main()` de ponta a ponta).

### Fase 2 — Fase com repositório
- `Fase.repositorio` (atividades.ts) em `definir_fases`/`acrescentar_fase` (arquiteta.ts:2928/2992): obrigatório
  com vários repositórios, recusado sem; tem de existir na lista.
- `executar_fase` (3327): `cwd` do executor = pasta do repositório (`rodarExecutor`, 905), `branchBase` dele
  (argv[6]), teste da fase em `executarBruto(<repo>, …)` (3401).
- `observar_projeto` (4212) ganha `repositorio?` (cwd); `comandosDeTesteDaAtividade` (1564) lê o `ambientes.json`
  do repositório.
- `executar_fases` (3439): com vários repositórios, recusa ("rode uma de cada vez; paralelo vem depois").
- **Pronto quando:** na fixture, uma fase em `api` escreve em `api/`, o teste dela roda em `api/`, e
  `observar_projeto` com `repositorio: 'app'` vê o `git status` do `app`.
- **Feito em 2026-10-18:**
  - `Fase.repositorio`, conferido por `conferirRepositorioDaFase` em `definirFases` e `acrescentarFases`: obrigatório com vários repositórios e recusado com uma pasta só. O PLAN.md mostra "repositório `X`".
  - `executar_fase` roda o executor com `cwd` no repositório, passa a base dele e roda nele o teste da fase, com os comandos do `ambientes.json` dele. O prompt do executor diz em qual repositório ele trabalha.
  - `observar_projeto({ repositorio })`.
  - `executar_fases` recusa em projeto multi.
  - Teste: seção (5) de `testar-multi-repo.mjs`, com executor falso que fala o protocolo. São 46 verificações no Windows e 48 na VPS, onde também valem as que rodam comando de teste por `/bin/sh`.
- **Visto e deixado para a fase 3:** o aviso de árvore suja do `iniciar_atividade` (sem `branchBase`) ainda roda `git status` na pasta do projeto e imprime "not a git repository" no stderr, porque em projeto multi a pasta do projeto não é repositório. A checagem precisa ir para cada repositório.

### Fase 3 — Branch da atividade por repositório
- `iniciar_atividade` (2797): `branch` pedida vale para todos; a convenção (`convencaoBranch`) é conferida em cada
  `ambientes.json` dos repositórios.
- `criarBranchDaAtividade` (1441): para cada repositório tocado pelas fases, `fetch` → árvore suja → `checkout -B`;
  rollback dos já trocados se um falhar.
- `Atividade.branches` (mapa) + `gravarBranch` (atividades.ts:1854); resumo (738) mostra o mapa.
- **Pronto quando:** na fixture, aprovar um plano com fases em `app` e `api` deixa os dois na branch nova e o `ref`
  intocado; com `api` sujo, nenhum troca de branch e a recusa diz qual.
- **Feito em 2026-10-18:**
  - `criarBranchDaAtividade` desvia para `criarBranchesPorRepositorio` em projeto multi. O fluxo é: base de cada repositório tocado pelas fases (os só leitura ficam de fora; a base vem de `baseDoRepositorio`, que lê o `ambientes.json` do ambiente da atividade ou, na falta, a ficha), `fetch` em todos, árvore limpa em todos, e só então `checkout -B` um por um. Se um falha, os anteriores voltam para a branch de antes, e a branch criada é apagada se não existia.
  - `Atividade.branches` guarda o mapa, e `branch` continua com o nome comum a todos.
  - Repositório que entra depois do ok, por fase acrescentada, ganha a branch na primeira `executar_fase` dele.
  - `iniciar_atividade` confere o ambiente e a convenção de nome nos repositórios. O aviso de árvore suja na abertura passa a olhar cada repositório (`repo/arquivo`), e o "not a git repository" sumiu.
  - **Mudança de comportamento:** em projeto multi, a branch nasce **sempre**, com ou sem ambiente. No projeto de uma pasta só continua o de antes (sem ambiente, nenhuma branch).
  - Teste: seção (6) de `testar-multi-repo.mjs`, com remotos *bare*: caminho feliz, árvore suja, volta atrás com o checkout falhando no segundo repositório (base apontando para uma tag) e repositório acrescentado depois. São 57/57 no Windows e 59/59 na VPS.

### Fase 4 — Diff e revisão por repositório
- `gitDiffCompleto` (1631) e o snapshot (`revisorDeFundo.aoFaseOk`, 2188): diff do repositório da fase, com
  prefixo `Repo/` nos caminhos; erro de git em projeto multi = erro explícito (nada de `'sem-mudanca'` falso).
- `revisar_mudanca` (3794): `caminhos` com prefixo; `deltaDesdeUltimoParcial` (2308) e `caminhosInvisiveisAoGit`
  (1146) por repositório; o pedido ao revisor manda `git -C <repo> status/diff` em vez de `git status` na raiz.
- Review de fundo (2123): testes no repositório da fase.
- **Pronto quando:** fases em `app` e `api` geram `fase-N.diff` não vazio com prefixo; um mesmo `package.json`
  mudado nos dois aparece duas vezes, sem colisão; o revisor recebe o diff dos dois.
- **Feito em 2026-10-18:**
  - **Diff do projeto:** `diffDoProjeto` soma o `git diff HEAD` de cada repositório da atividade (os tocados pelas fases e os que têm branch; os só leitura ficam de fora), com `--src-prefix=a/<repo>/ --dst-prefix=b/<repo>/`. O snapshot `fase-N.diff` e o delta do review final usam esse diff.
  - **Git falhando em projeto multi:** vira aviso `snapshot-falhou`, sem diff vazio fingindo "sem mudança".
  - **Review de fundo:** roda com `cwd` no repositório da fase, com a base e os comandos de teste dele, e o pedido explica o prefixo.
  - **`revisar_mudanca({ repositorio? })`:** o de fase fica no repositório dela. O final, sem repositório, fica na pasta do projeto e recebe:
    - `git -C <pasta> status/diff` de cada repositório;
    - os testes de cada um, com `cd <pasta>` sozinho e depois o comando (o `cd` é leitura para o envelope);
    - os comandos aceitos, que são a união dos repositórios.
  - **Caminhos:** vêm como `repo/arquivo`, e o git cego é medido em cada repositório (`caminhosCegosPorRepositorio`). Um caminho sem repositório conhecido conta como cego.
  - **Repositório inexistente:** é recusado antes de qualquer caminho, inclusive da síntese dos parciais.
  - **Teste:** seção (7) de `testar-multi-repo.mjs`, com o executor/revisor falso registrando a pasta e o pedido (base64 do stdin). São 68/68 no Windows e 70/70 na VPS.

### Fase 5 — Consolidar, publicar e concluir por repositório
- `consolidar` (4769): `repositorio` (obrigatório com vários) ou "todos os tocados"; checagem de branch protegida
  por repositório (master, develop e a base de cada um).
- `publicar_branch` (2741) e o push do `concluir_atividade` (4557): em cada repositório tocado; falha de push passa
  a bloquear a conclusão em projeto multi (hoje só relata).
- "Nada a commitar" (4687/4695) e `infoAmbiente` (2331) por repositório; `producao` (4459) vira lista
  `{ repositorio, pr?, merge?, deploys? }`; `verificarProducaoAoConcluir` (1224) itera.
- Azure DevOps (remoto `dev.azure.com`): sem PR — o concluir registra "branch publicada; PR é do Jean no Azure".
- **Pronto quando:** na fixture, concluir commita e publica `app` e `api` nos remotos *bare* e não toca o `ref`.
- **Feito em 2026-10-18:**
  - `consolidar({ repositorio? })`: sem repositório, commita em cada repositório da atividade com mudança, com a mesma mensagem. Os `arquivos` vêm como `repo/caminho` ou relativos ao `repositorio`. Antes de commitar qualquer um, confere todos (branch protegida, que é master/main/develop ou a base do repositório; só leitura; caminho fora). Se um commit falha com outros já feitos, diz quais.
  - `publicar_branch` e o push do `concluir_atividade` publicam cada repositório com branch. Em projeto multi, falha de push **bloqueia** a conclusão. Remoto no Azure DevOps ganha a nota "o PR é do Jean".
  - "Nada a commitar" é medido por repositório (`rev-list origin/<base>..<branch>`).
  - `infoAmbiente` (estado da atividade e concluir) mostra a branch, a base e os commits à frente de cada repositório. O estado deixa de sugerir `executar_fases` em projeto multi.
  - Produção autônoma com vários repositórios continua fora: o concluir diz "merge e deploy ficam com o Jean" em vez de tentar. Por isso `producao` não virou lista; isso fica para quando ela existir.
  - Teste: seção (8) de `testar-multi-repo.mjs`, com remotos *bare* e branch protegida num repositório recusando todos. São 79/79 no Windows e 81/81 na VPS.

### Fase 6 — Só leitura e protegidos na ponte
- Envelope (envelope.ts:570-625): raízes só leitura (as pastas dos repositórios `somenteLeitura`) recusam escrita e
  comandos que escrevem; arquivos `protegidos` recusam leitura (ferramenta de leitura e `cat`/`grep`/… que os
  citem); `git -C <repo>` passa a resolver a branch do repositório alvo (envelope.ts:338-388).
- `consolidar`/`publicar`/fase de escrita em repositório só leitura: recusa na ponte, antes do envelope.
- **Pronto quando:** na fixture, um executor tentando escrever em `ref/` é recusado; ler `ref/config/segredo.php`
  (protegido) é recusado; `git -C app push origin homolog` é recusado como push na base.
- **Feito em 2026-10-18:**
  - O executor recebe `regrasDosRepositorios` no stdin (só em projeto multi), com `multiRepo`, as raízes só leitura e os protegidos em caminho absoluto e relativo. O `ponte-trabalho.mjs` filtra essas regras e as passa ao envelope com `cwd` = a pasta da sessão.
  - O envelope (`avaliarRegrasDosRepositorios`) aplica as regras depois do piso, do banco e do ps, e antes do git push:
    - **Protegido:** estaciona qualquer ferramenta que chegue ao arquivo, pelo caminho absoluto, pelo relativo contra o `cwd` ou pela citação do caminho relativo ao repositório em qualquer parte do comando. Esta última cobre o `cd` que o envelope não vê.
    - **Só leitura:** estaciona tudo o que não é `livre` no risco.ts e toca a raiz, seja pelo `cwd`, seja por um caminho do comando. O comando de teste passa.
    - **`cd` para dentro de uma raiz só leitura:** numa sessão que escreve, estaciona.
  - **Mudança no desenho:** em vez de o `git -C` resolver a branch do repositório alvo, o `git push` com `-C` simplesmente estaciona em projeto multi. A proteção da branch vale para a pasta da sessão, e quem publica é a ferramenta da Arquiteta. É mais simples e não abre brecha.
  - **Mudança no desenho:** uma fase num repositório só leitura não é recusada. Ela roda com o envelope só leitura e o prompt diz "lê e relata". Isso serve para fase de estudo do Core ou do Ctrle. `consolidar` e `publicar` já recusavam o só leitura desde as fases 3 e 5.
  - Teste: seção (9) de `testar-multi-repo.mjs`, com 13 casos de `decidir` e a fixture conferindo o stdin do executor e a fase no `ref` só lendo. São 96/96 no Windows e 98/98 na VPS.

### Fase 7 — Plataforma (mikoshi-web)
- `lancarArquiteta` manda `projeto.repositorios` (da ficha, com `branchBase`, `somenteLeitura`, `protegidos`).
- Sai a recusa `varios-repositorios` (`abrirAtividade`, `despachar`); a fila do onboarding deixa de bloquear por isso.
- A tela da atividade mostra a branch de cada repositório; a Configuração deixa de dizer "a Arquiteta trabalha
  numa pasta só".
- **Pronto quando:** abrir atividade no Rein pela tela chega à Arquiteta com a lista; os testes da plataforma cobrem.
- **Feito em 2026-10-18 (mikoshi-web):**
  - `repositoriosDaArquiteta` (servidor/gitprojeto.ts) monta a lista dos repositórios clonados: nome = pasta, base, só leitura e protegidos da Configuração. Com um só, a lista sai vazia e tudo segue como antes.
  - `lancarArquiteta(..., { comRepositorios: true })` põe a lista em `projeto.repositorios` do `.pedido.json`. Isso vale para a atividade aberta pela tela e para o pedido tirado da fila.
  - **Mudança no desenho:** o onboarding segue sem a lista. A .IA do projeto mora acima dos repositórios, e no modo multi toda fase precisa de um repositório.
  - Saíram a recusa `varios-repositorios` e o bloqueio da fila. Saiu também `quantosRepositorios`, que ninguém mais usa. Na VPS, nenhuma fila tinha bloqueio gravado.
  - Na tela da atividade, o cabeçalho mostra a branch de cada repositório (`branches`), ou a branch única (`branch`). Cada fase na rota mostra o seu repositório. A Configuração deixou de dizer "a Arquiteta trabalha numa pasta só".
  - Teste: `gitprojeto.test.ts` abre a atividade num projeto com dois repositórios, um deles só leitura, e confere a lista no `.pedido.json`. Resultado: 115/115, e o typecheck passa.

### Fase 8 — Prova real no REIN
- Implantar a ponte (build + backup + cópia, como em `backup-2026-10-17-a`) e a plataforma.
- Uma atividade pequena que toca **Api e Web** (por exemplo, um texto de erro que a Api devolve e o Web mostra),
  com o plano no seu ok, branch nos dois, testes de cada um (Docker na Api, `npm test` no Web), revisão e concluir
  publicando as duas branches no Azure. Ctrle e Core intocados.
- **Pronto quando:** as duas branches estão no Azure, o `fase-N.diff` de cada fase tem conteúdo, o review de fundo
  rodou, e os clones do Ctrle e do Core estão limpos.
- **Primeira prova em 2026-10-18 (só o Web):**
  - A ponte foi implantada com o backup em `backup-2026-10-18-a` e o md5 conferido. A plataforma também.
  - A atividade `rein-2026-10-18-pagina-de-configuracoes-do-usuario` pediu a página `/configuracoes` no C7, aberta pelo menu do avatar.
  - A Arquiteta recebeu os 5 repositórios e pôs as 4 fases no Ctrle7Web: 3 do plano e 1 de correções do review final.
  - A branch `feature/pagina-configuracoes-usuario` nasceu só no Ctrle7Web. O commit `114ac47` foi publicado no Azure.
  - Os diffs saíram com o prefixo `Ctrle7Web/`. Api, Mobile, Ctrle e Core ficaram limpos, na base e sem branch. Os protegidos do Core continuam com permissão 000.
  - Custo: US$ 12,90.
  - Falta a prova com dois repositórios na mesma atividade (Api + Web).
  - **Achado:** o `fase-N.diff` não trazia arquivo novo ainda não adicionado ao git. Isso valia também para projeto de uma pasta só e era limitação antiga (`gitDiffCompleto`). O commit não era afetado, porque o `consolidar` enxerga os novos pelo `git status`.
  - **Corrigido no mesmo dia** com `gitDiffHead` (arquiteta.ts):
    - copia o índice para uma pasta temporária, marca os novos com `git add -N` nessa cópia e faz o diff com `GIT_INDEX_FILE`. O índice do repositório não muda.
    - fica de fora o que está no .gitignore, os protegidos, arquivo acima de 1 MB e o que passar de 200 arquivos.
    - testes: (3c) do `testar-review-fundo.mjs` para pasta única, e a seção (7) do `testar-multi-repo.mjs` com o protegido novo ficando de fora.
    - ainda não implantado na VPS.

## 5. Fica para depois
- **Fases em paralelo** com vários repositórios (worktree por repositório, `~/worktrees/<repo>-fase-N`,
  merge por repositório).
- **PR no Azure DevOps** (integração nova na ponte; hoje só GitHub pelo MCP).
- **Produção autônoma** com vários repositórios (ordem dos merges, qual projeto Vercel/Railway é de qual repo).
- `consultar_ambiente` por repositório (hoje lê `projeto.pasta`).

## 6. Riscos
- **Regressão nos projetos de um repositório**: mitigado pela regra "sem lista, caminho de hoje" e pela suíte
  inteira em cada fase, mais um teste de igualdade do prompt.
- **Arquivo grande demais** (`arquiteta.ts` tem ~4.900 linhas): o que for novo vai para `src/main/repositorios.ts`
  (resolver repositório, iterar git por repositório), e o `arquiteta.ts` só chama.
- **Rollback parcial da branch**: coberto na fase 3, com teste de falha no segundo repositório.
- **Custo**: a revisão com dois repositórios lê mais diff; o review continua um só, com o diff somado.
