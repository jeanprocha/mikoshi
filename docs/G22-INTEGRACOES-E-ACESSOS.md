# G.22 — Integrações (GitHub, Vercel, Railway) e a ficha de acessos por projeto

**Pedido do Jean (2026-09-13):** "colocar o projeto protótipo ctrl-e v2 dentro da VPS. Mapear tudo o que o Claude Code é capaz de fazer automaticamente — GitHub, Vercel, Railway — e criar essas capacidades na Arquiteta."

**Decisões do Jean (mesma conversa):**
- Autonomia de deploy **total**, mas como **regra de cada projeto** — revoga o "deploy é sempre do Jean" como regra global.
- GitHub, Vercel e Railway são **contas dele**: a Arquiteta pode usá-las em **qualquer projeto pessoal** dele, inclusive **criar** repositório/projeto/serviço.
- Projetos **do trabalho** têm outras regras. **DKT fica exatamente como está** (push só da branch da atividade, merge e deploy do Jean).
- **ctrl-e v2** (e os projetos pessoais): tudo automatizado.
- Preferência por **MCPs oficiais**.
- **Ideia dele:** todo projeto na VPS tem um arquivo que centraliza os acessos — git, GitHub, MCP, banco, VPN, servidores, SSH, tokens, API keys.

## 0. O levantamento

### 0.1 O projeto

`jeanprocha/prototio-ctrle-v2` (privado), monorepo:
- `ctrle2-api/` — Laravel 12, `Dockerfile` + `railway.toml` (preDeploy `php artisan deploy:prepare`, healthcheck `/up`) → Railway, projeto **`ctrle2-campo`** (API + banco).
- `ctrle2-web/` — Vue 3 + Vite, `vercel.json` → Vercel, projeto **`ctrle2-web`** (`https://ctrle2-web.vercel.app`).
- O deploy **já é disparado pelo push**: os deployments do repo mostram `vercel[bot]` e `railway-app[bot]` a cada push na `main` (último 2026-09-10). **Merge na `main` = produção.**
- Não está na VPS (nem clonado no PC).

### 0.2 O que o Claude Code faz hoje no PC

Nenhum MCP instalado — é tudo CLI logada: `gh` (conta `jeanprocha`, escopos `repo, read:org, gist`), `vercel` 59.7 (`jeanprocha`), `railway` 5.45 (Jean Pierre). Com isso ele clona, faz branch/push/PR/merge, lê Actions e deployments, cria repo; na Vercel faz deploy preview/produção, promove, rollback, logs, env, domínios; na Railway faz `up`, logs, status, variáveis, `run`, redeploy, domínios.

### 0.3 A Arquiteta hoje

- Sem Bash: 17 ferramentas MCP próprias; "ferramenta nova nasce negada" (`ponte-arquiteta.mjs:195`). O **executor** tem Bash/Edit sob o envelope.
- VPS sem `gh`/`vercel`/`railway` e sem credencial GitHub pessoal (G8 l.867). DKT tem chave SSH própria (`github-dkt`).
- Envelope (piso, igual para todos): bloqueia `gh pr create|repo create|release create`, `curl` com POST, push para base/`--force`.
- Segredo espalhado: `.env.ambientes` na raiz do DKT, `~/segredos/mssql-dkt.pw`, `~/.ssh/id_ed25519_sfadkt`, `.IA/environment/ambientes.json`.

### 0.4 Os MCPs oficiais — o que dá e o que não dá numa VPS sem navegador

| | GitHub | Vercel | Railway |
|---|---|---|---|
| Servidor | `ghcr.io/github/github-mcp-server` (stdio, Docker) ou `api.githubcopilot.com/mcp/` | só remoto `mcp.vercel.com` | só via CLI: `railway mcp local` (o pacote npm foi arquivado em 2026-05) |
| Sem navegador | **sim** — PAT na env | **não** — só OAuth, e só clientes aprovados pela Vercel (o Agent SDK próprio não está) | parcial — `railway login --browserless` (código aprovado no celular); `RAILWAY_API_TOKEN` com o MCP **não documentado** |
| Criar | `create_repository`, branch, arquivos | `deploy_to_vercel` cria projeto (arquivos inline) | `create_project`, `create_service`, `create_environment` |
| Deploy/logs | PR, merge, Actions (`get_job_logs`) | logs de build/runtime | `deploy`, `get_logs`, métricas |
| Variáveis/domínios | não (nem secrets do Actions) | **não** | sim |
| Limitar | `--toolsets`, `--read-only`, `--exclude-tools` | nada (e tem `buy_domain`, `buy_pro`…) | nada — só `allowedTools` |

**Conclusão:** GitHub = MCP oficial. Railway = MCP oficial *através* da CLI (a CLI tem que estar na VPS de qualquer jeito). **Vercel não tem MCP oficial utilizável aqui** → Vercel CLI com `VERCEL_TOKEN`, embrulhada em ferramentas nossas (o mesmo que o MCP deles faria, com env e domínios que o deles não tem). Fontes no fim.

## 1. A ficha de acessos (a ideia do Jean)

### 1.1 Onde mora — fora do alcance da agente

A ficha **não** fica dentro do projeto: o executor edita arquivos do projeto, e quem pode editar a ficha pode se dar permissão. Ela mora em:

```
~/acessos/
  _contas/
    pessoal.env            # 600 — GITHUB_PAT, VERCEL_TOKEN, RAILWAY_API_TOKEN (conta jeanprocha)
    pessoal.md             # o que é cada conta, sem valor nenhum
  ctrle2/
    ACESSOS.md             # a ficha: legível pela Arquiteta (sem valores)
    segredos.env           # 600 — o que for só deste projeto (ex.: senha do banco da demo)
  dkt/
    ACESSOS.md
    segredos.env           # migra .env.ambientes + ~/segredos/mssql-dkt.pw (fase 7)
```

- **Piso do envelope** ganha `~/acessos/**` como proibido para escrita de qualquer agente, e `*.env` lá dentro proibido também para leitura. Só a ponte (processo Node, fora da sessão) lê os `.env` para montar a env dos MCPs/CLIs. **O valor de um token nunca entra no contexto de um modelo.**
- Quem escreve os `.env` é o Jean, no terminal dele (`ssh mikoshi` + editor). Eu não digito token.

### 1.2 O formato do `ACESSOS.md`

Markdown para gente, com **um bloco JSON** que é a política que a máquina lê (o resto é documentação livre):

````markdown
# ctrl-e v2 — acessos

```json
{
  "tipo": "pessoal",
  "conta": "pessoal",
  "git": { "remoto": "https://github.com/jeanprocha/prototio-ctrle-v2", "push": "livre", "merge_base": "livre" },
  "integracoes": {
    "github":  { "nivel": "total" },
    "vercel":  { "nivel": "total", "projetos": ["ctrle2-web"] },
    "railway": { "nivel": "total", "projetos": ["ctrle2-campo"] }
  },
  "deploy": "autonomo",
  "criar": true
}
```

## Git e GitHub
…
## Banco de dados
Railway, plugin MySQL do projeto ctrle2-campo; variáveis `DB_*` vivem na Railway. …
## Servidores / VPN / SSH
nenhum
## Tokens e API keys
- conta pessoal (GitHub, Vercel, Railway) — `_contas/pessoal.env`
````

Níveis: `nenhum` (ferramenta nem aparece) · `leitura` · `total`. `deploy`: `jean` (hoje) · `autonomo`. `git.push`: `branch-da-atividade` (hoje) · `livre` (nunca `--force` — piso mantido). **Projeto sem ficha = regras de hoje** (DKT e laboratório não mudam por acidente).

A ficha do DKT, na fase 7, só documenta o que já existe: `tipo: "trabalho"`, `integracoes` todas `nenhum`, `deploy: "jean"`, `push: "branch-da-atividade"`, e as seções de VPN/banco/SSH que hoje estão espalhadas.

### 1.3 Quem lê

- `garantirPonte`/hand-off: a ponte lê `~/acessos/<apelido>/ACESSOS.md` na VPS ao abrir a sessão (não o PC — a VPS é a verdade dos acessos).
- A política decide: quais `mcpServers` a sessão ganha, quais nomes entram em `allowedTools`, e quais trechos do envelope relaxam para **aquele** projeto.
- O markdown inteiro (sem os `.env`) vai no prompt da Arquiteta como "o que este projeto tem de acesso" — ela para de adivinhar onde fica o banco.
- Nova ferramenta de leitura `ficha_de_acessos` (para consultar no meio da atividade).

## 2. As integrações na Arquiteta

### 2.1 Montagem por sessão (`ponte-arquiteta.mjs`)

`mcpServers` deixa de ser fixo `{ arquiteta }`; vira `{ arquiteta, ...integracoesDoProjeto(ficha) }`:
- `github` (nível ≠ nenhum): `docker run -i --rm -e GITHUB_PERSONAL_ACCESS_TOKEN -e GITHUB_TOOLSETS ghcr.io/github/github-mcp-server`, toolsets `context,repos,issues,pull_requests,actions`; `leitura` → `GITHUB_READ_ONLY=1`. Imagem com tag fixa (não `latest`).
- `railway` (nível ≠ nenhum): `railway mcp local` com a env da conta; `leitura` → só as ferramentas `list_*`/`get_*` no `allowedTools`.
- `vercel`: ferramentas nossas no servidor `arquiteta` (§2.2), habilitadas pelo mesmo nível.
- `allowedTools`: `mcp__github__*` etc. **só** quando a ficha libera; `disallowedTools` sempre com as destrutivas de conta (`delete_repository`, `remove_service`, `remove_volume`, `delete_domain`) — essas voltam para `perguntar_ao_jean` mesmo em projeto `total`, porque apagam coisa que não se recupera — e com qualquer ferramenta de **compra** (pagamento nunca é autônomo).
- Consulta (`/arquiteta`, `arqc-*`): integrações só em `leitura`, sempre.

### 2.2 Vercel (CLI embrulhada)

`vercel` instalado na VPS (versão fixa). Ferramentas no servidor `arquiteta`, cada uma chama `execFile('vercel', [...,'--token', env])` com `--scope` do team, saída em JSON quando existir:
`vercel_projetos` · `vercel_deploys` (lista + estado) · `vercel_logs` (build e runtime) · `vercel_deploy` (preview | produção, a partir da pasta do projeto) · `vercel_promover` / `vercel_rollback` · `vercel_env` (listar / definir / remover) · `vercel_criar_projeto` (+ `vercel git connect`) · `vercel_dominios` (listar / adicionar ao projeto — comprar, não).

### 2.3 O executor

O executor (quem mexe no código) **não** ganha MCPs de conta — ele programa; a Arquiteta integra, publica e acompanha o deploy depois da revisão. Muda só o envelope por projeto: em ficha com `git.push: "livre"`, `git push` para a base é permitido e o `concluir_atividade` faz PR+merge (ou push direto, conforme a ficha).

### 2.4 Metodologia

`/home/jean/metodologia.md`: a regra "deploy é sempre do Jean" vira "deploy segue a ficha de acessos do projeto; sem ficha, é do Jean". Novo passo no fim da atividade em projeto `autonomo`: depois do merge, **acompanhar o deploy até verde** (Vercel + Railway) e, se quebrar, ler o log e abrir fase de correção — não declarar concluído com produção vermelha. Backup antes, como sempre.

### 2.5 Ajustes do desenho antes da execução (2026-09-13, lendo `ponte-arquiteta.mjs`/`arquiteta.ts`)

Substituem o que conflitar em §1.2, §2.1–§2.3:

1. **O executor não muda de regra.** A branch da atividade já nasce de `origin/<branchBase>` quando há `ambiente` (`criarBranchDaAtividade`). O merge autônomo é feito pela **Arquiteta** via MCP do GitHub (`create_pull_request` → `merge_pull_request`) **depois** da revisão — nunca push direto na base. Some o campo `git.push` da ficha; fica `deploy: "jean" | "autonomo"` (autonomo = pode fazer merge do PR e agir em deploy).
2. **Nova ferramenta do ciclo `publicar_branch`** (`git push -u origin <branch>` da atividade, sem concluir), só para projeto com ficha e `integracoes.github.nivel === "total"` — hoje o push só acontece dentro de `concluir_atividade`, tarde demais para abrir PR e acompanhar o deploy antes de fechar. O fluxo em projeto autônomo: revisão aprovada → `publicar_branch` → PR → merge → acompanhar Vercel/Railway até verde → `concluir_atividade`.
3. **Vercel por REST, dentro do processo da ponte** (`fetch` em `api.vercel.com`, token lido do arquivo na hora da chamada) — não CLI: o token iria no argv do processo, legível por `ps` pelo executor, que roda com o mesmo usuário. Ferramentas: leitura `vercel_projetos`, `vercel_deploys`, `vercel_deploy_detalhe` (estado + eventos de build), `vercel_env_nomes` (**só nomes e alvos, nunca valores**); total `vercel_env_definir`, `vercel_redeploy`, `vercel_promover`, `vercel_rollback`, `vercel_dominio_adicionar`; criar `vercel_criar_projeto` (com `gitRepository`).
4. **GitHub e Railway por wrapper** (`~/mikoshi-ponte/integracoes/mcp-github.sh <conta> [leitura]`, `mcp-railway.sh <conta>`): o script lê `~/acessos/_contas/<conta>.env` e faz `exec` do servidor; nenhum token passa pelo `mcpServers` do SDK (que vira argv/`--mcp-config` do CLI).
5. **Listas EXPLÍCITAS por nível** (o `canUseTool` compara nome exato; nada de `mcp__github__*`):
   - GitHub leitura: `get_me, get_commit, get_file_contents, get_job_logs, get_label, get_latest_release, get_release_by_tag, get_tag, get_team_members, get_teams, issue_read, list_branches, list_commits, list_issue_fields, list_issue_types, list_issues, list_pull_requests, list_releases, list_repository_collaborators, list_tags, pull_request_read, search_code, search_commits, search_issues, search_pull_requests, search_repositories, actions_get, actions_list`.
   - GitHub total (+): `create_branch, create_pull_request, update_pull_request, update_pull_request_branch, issue_write, add_issue_comment, add_comment_to_pending_review, add_reply_to_pull_request_comment, pull_request_review_write, sub_issue_write, actions_run_trigger`; `merge_pull_request` só com `deploy: "autonomo"`; `create_repository, fork_repository` só com `criar: true`.
   - GitHub **sempre negadas**: `push_files, create_or_update_file, delete_file` (escreveriam código passando por cima do executor e da revisão).
   - Railway leitura: `whoami, list_workspaces, list_projects, list_services, list_deployments, list_domains, list_tcp_proxies, get_logs, get_service_config, get_tcp_proxy, domain_status, environment_status, private_network_status, service_metrics, http_requests, http_error_rate, http_response_time, docs_search, docs_fetch, search_templates`.
   - Railway total (+): `set_variables, add_reference_variable, generate_domain, update_domain, retry_domain_certificate, scale_service, update_service, update_volume, link_environment, link_service, connect_service_source, create_environment, create_tcp_proxy, private_network_update`; `deploy` só com `deploy: "autonomo"`; `create_project, create_service, create_bucket, create_volume, deploy_template` só com `criar: true`.
   - Railway **sempre negadas**: `remove_service, remove_volume, remove_bucket, remove_tcp_proxy, delete_domain, disconnect_service_source` (sem volta) e `list_variables` (devolve VALORES — senha de banco entraria no contexto e no JSONL).
   - Modo consulta (`/arquiteta`): só as de leitura, sempre, qualquer que seja a ficha. Consulta geral: nenhuma.
6. **Piso do envelope** (executor e `observar_projeto`) ganha: qualquer caminho sob `~/acessos`, `/proc/*/environ`, `docker inspect`, `ps` com `e`/`eww`. Risco registrado: é o mesmo usuário Unix com sudo sem senha — o envelope é a fronteira, não o sistema operacional.

## 3. ctrl-e v2 na VPS

1. Git na VPS com HTTPS + credential helper que lê `GITHUB_PAT` de `~/acessos/_contas/pessoal.env` (sem chave SSH nova, sem token no `.git/config`).
2. `git clone https://github.com/jeanprocha/prototio-ctrle-v2 ~/projetos/ctrle2`.
3. `registrar_projeto` — apelido `ctrle2`, host `mikoshi`, pasta `/home/jean/projetos/ctrle2`.
4. `onboarding_projeto` → `.IA/` com `environment/` descrevendo: monorepo, Railway `ctrle2-campo` (Dockerfile, preDeploy, `/up`), Vercel `ctrle2-web`, deploy por push na `main`, `FONTE_DADOS=demo`.
5. Rodar os testes na VPS: a API sobe pelo `Dockerfile` do próprio repo (Docker já instalado; sem instalar PHP na VPS); o front com `npm ci && npm run build`. Descobrir e registrar os comandos exatos na `.IA`.
6. `~/acessos/ctrle2/ACESSOS.md` com a ficha do §1.2.

## 4. Fases de execução

| # | Fase | Quem | Prova |
|---|---|---|---|
| 1 | **Contas (Jean):** criar PAT clássico GitHub (`repo`, `workflow`, `read:org`), token Vercel (escopo do team `jeanprochas-projects`), token de conta Railway; gravar em `~/acessos/_contas/pessoal.env` (600) | Jean | `ls -l` mostra 600; eu nunca vejo o valor |
| 2 | **Instalar na VPS:** `vercel` e `@railway/cli` (versões fixas), `docker pull` da imagem do GitHub MCP com tag; credential helper do git | eu, com ok | versões impressas; `git ls-remote` do repo privado funciona |
| 3 | **Spike Railway:** `railway mcp local` aceita `RAILWAY_API_TOKEN`? Se não, `railway login --browserless` (Jean aprova no celular) e anotar a validade da sessão | eu + Jean | `list_projects` via MCP devolve `ctrle2-campo` |
| 4 | **Ficha de acessos:** leitor/validador puro (`src/main/acessos.ts` + teste), piso do envelope com `~/acessos`, ferramenta `ficha_de_acessos`, ficha no prompt | Sonnet | teste: sem ficha = regras de hoje; ficha inválida = regras de hoje + aviso |
| 5 | **Integrações na ponte:** `integracoesDoProjeto`, `allowedTools`/`disallowedTools` por nível, ferramentas Vercel, envelope por projeto (push/merge) | Sonnet | teste de poda: DKT = 17 ferramentas e nada novo; ctrle2 = `mcp__github__*` + railway + vercel; destrutivas negadas |
| 6 | **ctrl-e v2 na VPS** (§3) + metodologia (§2.4) + deploy da ponte com backup | eu, com ok | projeto aparece na Mikoshi; `/arquiteta ctrle2 qual o estado do deploy?` responde com dados reais |
| 7 | **Ficha do DKT:** migrar `.env.ambientes` e `mssql-dkt.pw` para `~/acessos/dkt/`, documentar VPN/banco/SSH — sem mudar nenhuma regra | Sonnet + eu | `consultar_ambiente` do DKT continua funcionando igual |
| 8 | **Prova ponta a ponta** | Jean no app | ver §5 |

## 5. Como saber que ficou certo

- **ctrl-e v2:** `/exec-spec ctrle2` com uma mudança pequena e visível no front **e** na API (ex.: versão no rodapé lida de `GET /api/v1/ping`). A Arquiteta executa, revisa, faz merge na `main`, acompanha Vercel e Railway até verde e conclui citando as duas URLs — sem nenhuma pergunta de deploy ao Jean.
- **DKT intacto:** uma consulta `/arquiteta dkt` lista as mesmas ferramentas de antes; um pedido de "faz o deploy" é recusado com a regra da ficha.
- **Criar:** pedir à Arquiteta (modo geral ou projeto pessoal) um repo novo de teste + projeto Vercel ligado a ele → os dois existem nos painéis; depois o Jean apaga (apagar não é autônomo).
- **Segredo:** `grep` dos JSONL de sessão por `ghp_`/`gho_`/token Vercel/Railway → zero ocorrência.

## 6. Riscos aceitos (a registrar, não esconder)

- **Token de conta inteira** (GitHub, Vercel, Railway) numa máquina que roda agente autônomo: um prompt injection lido num log ou issue pode agir em qualquer projeto pessoal. Mitigação: destrutivas e compras sempre negadas; a política só vale para projetos com ficha `pessoal`; o envelope segue valendo para o executor.
- **Railway por sessão de login** (se o spike da fase 3 falhar com token): pode expirar e o MCP some sem erro alto — a ponte checa `mcpServerStatus()` e avisa no chat.
- **Revoga G8 l.867** ("sem credencial GitHub na VPS") para projetos pessoais — atualizar o G8 quando a fase 5 entrar.

## Fontes (MCPs)

github/github-mcp-server (README, remote-server.md, scope-filtering.md) · vercel.com/docs/agent-resources/vercel-mcp (+ /tools) · docs.railway.com/reference/mcp-server · docs.railway.com/cli/mcp · docs.railway.com/cli · github.com/railwayapp/railway-mcp-server (arquivado) · code.claude.com/docs/en/agent-sdk/mcp

## 7. Status

**Fases 1–5 feitas (2026-09-13), sem commit e sem deploy da ponte.** Fases 6–8 não começaram; a ponte viva na VPS e o DKT não mudaram.

- **Fase 4/5 — envelope (Sonnet B):** piso novo em `src/main/envelope.ts` **e** em `src/main/risco.ts` (o `observar_projeto` classifica por `risco.classificar`, sem passar pelo envelope — sem isso a Arquiteta leria o cofre "só observando"): `~/acessos`/`$HOME/acessos`/`/home/*/acessos`, `/proc/*/environ`, `docker inspect`, `docker exec … env|printenv`, `ps` com modificador BSD de ambiente (`e`, `eww`, `auxe`, `-o …environ`; `-e`/`-ef` continuam livres). Caminho relativo resolvido por cwd não é tratado (o envelope não conhece o cwd real). `test:envelope` 149/149, `test:risco` 40/40.
- **Fase 4/5 — ficha e integrações (Sonnet A):** `src/main/acessos.ts` (`interpretarFicha`, `caminhoDaFicha`, `lerFicha`, `planoDeIntegracoes` com as listas do §2.5), `src/main/vercel.ts` (REST: `/v10/projects`, `/v11/projects`, `/v9/projects/{id}`, `/v7/deployments`, `/v13/deployments/{id}`, `/v3/deployments/{id}/events`, `/v10/projects/{id}/env` com `upsert=true`, `/v10/projects/{id}/promote/{dep}`, `/v1/projects/{id}/rollback/{dep}`, `/v10/projects/{id}/domains`), `arquiteta.ts` (10 `vercel_*` + `publicar_branch`, criadas só com `opts.integracoes`), `ponte-arquiteta.mjs` (`main({ lerFicha })`, mescla `mcpServers`/`allowedTools`/`disallowedTools`/`systemPrompt`; ficha inválida → evento `aviso` `ficha-invalida` e regras de hoje), `ponte/integracoes/mcp-github.sh` e `mcp-railway.sh` (o `.env` guarda `GITHUB_PAT`; o wrapper exporta como `GITHUB_PERSONAL_ACCESS_TOKEN`), `garantirPonte` copia `ponte/integracoes/`. `test:acessos` 24/24, `test:poda-arquiteta` 14/14 (sem ficha = 17 ferramentas e só o servidor `arquiteta`), `test:permitidas` 17, typecheck, `build:ponte`, `electron-vite build` ok.
- **Ajustes meus na revisão:** `envDefinir` com `upsert=true` (sem isso atualizar variável existente falha); `deploys` resolve o projeto antes (com `app=<nome>` um nome errado devolvia lista vazia em vez de 404 — visto no teste real) e devolve só `uid/url/state/created/target`.
- **Teste real na VPS (pasta temporária, só leitura, ponte viva intocada):** cliente Vercel → 11 projetos com `ctrle2-web`; deploys `READY`/`production`; detalhe com eventos de build; `envNomes` → `VITE_API_URL` em 3 alvos **sem `value`**; projeto inexistente → "a Vercel respondeu 404: Project not found."; `mcp-github.sh pessoal` → 45 ferramentas com `merge_pull_request`, `get_me` ok; `mcp-github.sh pessoal leitura` → 28 ferramentas, sem `merge_pull_request`; `mcp-railway.sh pessoal` → 47 ferramentas, `whoami` ok.
- **Fase 6 (2026-09-13, em andamento):** commit `5e4ed4d` das fases 4–5. Clone `~/projetos/ctrle2` (`e74b7b8`), identidade local `Jean Pierre Rocha <jeanprocha89@gmail.com>` (a do histórico). Ficha `~/acessos/ctrle2/ACESSOS.md` (600). Deploy da ponte depois que a atividade do laboratório terminou: backup `~/mikoshi-ponte/backup-2026-09-13-b/` (11 itens) e `~/metodologia.md.bak-2026-09-13-g22`; md5 sem CR iguais ao repo (`ponte-arquiteta.mjs` `ac307d0e…`, `arquiteta.bundle.mjs` `d8a63de9…`, `envelope.bundle.mjs` `bb359c66…`, wrappers), `node --check` ok; pelo bundle implantado: ficha `ctrle2` ok (github+railway, 93 permitidas, 10 negadas), `dkt` e `laboratorio` ausentes. Metodologia viva: item 6 trocado (exatamente 1 ocorrência do trecho velho; md5 final = semente nova `5d013bec…`) — "publicação, merge e deploy seguem a ficha"; sem ficha/`deploy: jean` o texto antigo continua palavra por palavra.
- **Dois bugs achados no registro do ctrle2 (não eram do G.22):** (1) `ProjetosService.lerNoHost` ignorava o `codigo` da conexão SSH persistente (G.15 resolve com código ≠ 0 em vez de rejeitar) — arquivo inexistente virava `""` e o onboarding de TODO projeto remoto novo recusava com "já existe .IA"; corrigido (`codigo === 0 ? stdout : null`). (2) O menu de `/` pedia os apelidos só no mount — projeto registrado com o app aberto não aparecia; `definirRascunho` repede ao digitar a barra inicial. A Mikoshi (Haiku/Sonnet) inventou explicações para os dois ("já existe .IA", "lista de backlog da Arquiteta").
- **Fase 6 concluída (2026-09-13).** Com o app reiniciado, o Jean usou `/arquiteta ctrle2` (o menu achou o projeto) e a consulta leu produção pelas integrações novas — Vercel `ctrle2-web` READY, Railway `ctrle2-campo` (`api`, `banco`) SUCCESS — sem SSH. O onboarding refeito criou a `.IA` (esqueleto v3). Depois: `composer install` + `.env`/`APP_KEY` em `ctrle2-api/`, `npm ci` em `ctrle2-web/` (tudo ignorado pelo git; o `composer install` levou ~20 min). Suíte medida na VPS: **136 testes, 779 asserções, ~25 s**; build do front ok (~11 s). `composer test` não roda lá (Composer 2.7.1 não entende `@no_additional_args`) e `composer --working-dir … exec` quebra no `chdir` — o comando que funciona da raiz é `ctrle2-api/vendor/bin/pest --configuration=ctrle2-api/phpunit.xml`. `.IA/environment/ambientes.json` com `producao` (`host: "sem-ssh"`, só porque o formato exige; `branchBase: "main"`; `comandosDeTeste` com o Pest e `npm --prefix ctrle2-web run build`, validados com `lerAmbientes` e `ehComandoDeTeste` reais — `cd … && …` e cauda `;` recusados) e `.IA/environment/ambiente.md` com o mapa de produção e dos testes. Árvore do git limpa.
- **Fase 8 — prova ponta a ponta: PASSOU (2026-09-13).** `/exec-spec ctrle2` com a SPEC "Mostrar a versão publicada da API e do front" (`~/backlog/ctrle2-2026-09-13-mostrar-a-versao-publicada-da-api-e-do-front`). Gate do plano aprovado pelo Jean (3 fases); o review final acrescentou 3 fases e a segunda passada mais 1 (timeout do ping) — 7 no total. Depois do review, sem pergunta nenhuma: `publicar_branch` → `create_pull_request` (PR #1) → `merge_pull_request` squash (`a894eff`) → `vercel_deploys`/`vercel_deploy_detalhe` (READY) e `railway list_deployments`/`get_logs` (BUILDING → DEPLOYING → SUCCESS) → `curl` nas três pontas → `concluir_atividade`. Conferido do PC: ping `"versao":"a894eff"`, bundle da Vercel com `a894eff`, PR #1 `merged`. Custo US$ 18,80 (fases 5,25 + condução ~13,55). Zero token nos JSONL/backlog/atividades/.IA; zero chamada a ferramenta sempre-negada.
  - **Incidente no meio (não do G.22):** 3 s depois da aprovação, a Mikoshi (Haiku), num turno sintético `[arquiteta:ctrle2]`, juntou o aviso com um "cancela essa chamada" de 14 min antes e chamou `interromper_trabalho`, dizendo "atividade cancelada" (era falso: só a sessão caiu). O vigia da VPS relançou sozinho 6 min depois (pedido "Retomada automática pelo vigia", §8.7) e a Arquiteta seguiu de `estado_da_atividade` sem refazer o gate. Correções no app (sem commit ainda): `interromper_trabalho` recusa em turno sem mensagem do Jean; `responder_a_arquiteta` sem pergunta pendente e com atividade viva aponta `entregar_a_arquiteta`.
  - **Pontas soltas:** (1) sub-atividade registrada "Preparar worktree do ctrle2 para rodar suíte e build" — as worktrees das fases paralelas nascem sem `vendor/`/`node_modules/`; (2) o revisor não conseguiu rodar a suíte ("sessão só-leitura") e teve um Bash estacionado por "toca segredo (.env)" — conferir por que o `comandosDeTeste` do G.23 não valeu na sessão de review; (3) o clone ficou na branch `feat/versao-publicada` e a branch remota não foi apagada (apagar não é autônomo).
- **Revisor sem testes — investigado e corrigido (2026-09-13).** Os 11 Bash estacionados do revisor na atividade do ctrle2 tinham quatro causas: (a) a metodologia VIVA não tinha o contrato do G.23 (semente sim, vivo não), então o revisor não sabia que podia testar e tentou `timeout 400 ctrle2-api/vendor/bin/pest --configuration=ctrle2-api/phpunit.xml 2>&1 | tail -30` e `./vendor/bin/pest --filter=PingTest 2>&1 | tail -25` — recusados pela igualdade exata sem cauda; (b) `cat .env.example` caía no piso de segredo (`\.env\b` casava o modelo); (c) `sed -n '/"scripts"/,/^    }/p' composer.json` estacionava como "fora de /home/jean" (o endereço `/regex/` passava por caminho absoluto); (d) `php artisan route:cache`/`php -r` — recusa correta. Correções: `revisar_mudanca` escreve no pedido do revisor os `comandosDeTeste` exatos e "sem `cd`, `timeout`, pipe, `2>&1`" (antes só iam ao envelope); piso aceita `.env.example|sample|dist|template` (`.env`, `.env.local`, `.env.production`, `.env.ambientes` e `.env.example.local` seguem segredo); `caminhosDoSegmento` (`comando.ts`) ignora o script de `sed`/`awk` (valor de `-e`/`--expression` ou o primeiro não-opção; `-f ARQUIVO` e os arquivos seguem caminho). `test:envelope` 166/166 (+17), `test:risco`, `test:poda-arquiteta`, typecheck ok. Deploy com backup `~/mikoshi-ponte/backup-2026-09-13-c/` (arquiteta/envelope bundles + semente) e `~/metodologia.md.bak-2026-09-13-a`; metodologia viva = semente com G.23 (`8b76ee91…`). Conferido com o bundle implantado: `.env.example` libera, `.env` estaciona, `sed /regex/` libera, Pest exato libera, Pest com `| tail` estaciona. A decisão "sem cauda" do G.23 não mudou.
- **Furo do envelope em LEITURA — corrigido (2026-09-13).** Achado ao analisar um pedido que a Mikoshi mandou ao executor avulso (não à Arquiteta): `cat /home/jean/projetos/ctrle2/ctrle2-api/.env | grep -E '^APP_KEY'` passou e a `APP_KEY` (chave local de teste, sem uso fora da VPS) foi para o JSONL. O bundle negava esse comando, mas não havia `permissao-decidida`: o Claude Code aprova sozinho o que considera leitura e **não chama o `canUseTool`**. Medido: 11/26 chamadas do avulso e 96/160 da atividade do ctrle2 passaram sem envelope — o piso de segredo, o de `~/acessos` e o chão não valiam para leitura. Prova antes (ponte viva, executor Haiku destacado no `vps-teste`, `.env` falso): `cat teste-g22/.env` e `Read` no arquivo devolveram o valor; `cat ~/acessos/ctrle2/ACESSOS.md | head -3` só foi negado porque o pipe fez o SDK perguntar. Correção em `ponte/ponte-trabalho.mjs`: hook `PreToolUse` (`hookDoEnvelope`) no modo destacado, que chama o mesmo `decidir` e só NEGA (`permissionDecision: 'deny'` com o motivo; evento `permissao-decidida` com `via: 'hook'`) — no resto devolve `{}` e o `canUseTool` segue dono da lixeira e do evento. Prova depois (mesma sessão de teste): as três leituras negadas com o motivo do piso, `ls` normal passou. Regressão medida: das 378 chamadas sem envelope dos últimos 7 dias, o hook negaria 6, todas citando `.env`. Deploy com backup `~/mikoshi-ponte/backup-2026-09-13-d/` (md5 `aac92c97…` igual ao repo). A `ponte-arquiteta.mjs` não precisa: `tools: []`, só MCP. Limpeza: worktree `ctrle2/.claude/worktrees/teste-setup-worktree` e branch `teste-setup-worktree` removidas (0 commits além de `origin/main`, 0 mudanças); ficam no clone `feat/versao-publicada` (checkout atual), `mikoshi-fase-1` e `mikoshi-fase-2` locais.
- **Regressão do hook no revisor — corrigida (2026-09-13, mesma noite).** Na sub-atividade "Preparar worktree do ctrle2", os dois reviews tiveram `git log`, `git worktree list`, `grep -n … phpunit.xml`, `ls -a .git` negados pelo hook com "esta sessão é de REVISÃO e só lê": o hook aplicava a trava do revisor com a régua do `risco.ts` (bem mais estreita que o que o SDK trata como leitura). E o Pest exato foi negado por outro motivo: a sub-atividade não tem `ambiente`, então `comandosDeTesteDaAtividade` devolvia `[]`. Correções: o hook chama `decidir` com `somenteLeitura: false` (só piso e chão; a trava do revisor fica no `canUseTool`, por onde toda escrita passa); sem `ambiente`, `comandosDeTesteDaAtividade` usa a união dos `comandosDeTeste` do projeto. Prova (sessão de revisão Haiku no `vps-teste`, cópia da ponte): `git log`, `git worktree list`, `grep` passaram; `cat .env` negado pelo hook; `touch` negado pela trava do revisor e o arquivo não existiu. Deploy com backup `~/mikoshi-ponte/backup-2026-09-13-e/` (`ponte-trabalho.mjs` `83d2a123…`, `arquiteta.bundle.mjs` `ce1ae9ad…`, iguais ao repo) com a Arquiteta da sub-atividade parada numa pergunta ao Jean — os próximos executores/revisores já nascem com o hook corrigido; a união de `comandosDeTeste` só vale quando a Arquiteta reiniciar.
- **"Concluída" = em produção, garantido por código (2026-09-14).** Pergunta do Jean: toda atividade do ctrle2 finalizada vai para produção? Não ia: o fluxo PR → merge → deploy era só prosa da metodologia, e atividade sem `ambiente` (sub-atividade) nem ganhava branch — `publicar_branch` recusava e o trabalho ficaria na branch do clone. Mudanças: (1) `criarBranchDaAtividade` — com `deploy: 'autonomo'`, atividade sem `ambiente` herda o único ambiente do projeto (`AtividadeService.gravarAmbiente`); com mais de um, recusa pedindo para declarar; `deploy: 'jean'` não muda; (2) `verificarProducaoAoConcluir`, chamada por `concluir_atividade` antes de fechar: mede `git diff --name-only merge-base..branch`; sem arquivo mudado → "nada a publicar"; com mudança, exige `producao {pr, merge, deploys}` e confere `merge-base --is-ancestor <sha> origin/<base>` + cada arquivo mudado com o mesmo conteúdo no sha (funciona com squash) + deploy READY do commit na Vercel (`vercel.deploys` agora devolve `commit` = `meta.githubCommitSha`); `sem_producao_motivo` conclui registrando "NÃO foi para produção"; o bloco **Produção** entra na consolidação/histórico. Railway fica como relato (sem cliente no código). (3) Metodologia (semente): o parágrafo do deploy autônomo cita `producao`, a herança de ambiente e `sem_producao_motivo`. Prova: `test:producao-autonoma` 13/13 com repositórios git reais (origin bare + clone, merge por squash, Vercel falsa BUILDING/READY); typecheck, `test:acessos`, `test:poda-arquiteta`, `test:permitidas`, `test:atividades-vivas`, `test:validar-fluxo`, `test:documentos-aprovados`, `test:metodologia` 60/60, `build:ponte` e lint limpos.
- **Divergência do doc:** a ferramenta `ficha_de_acessos` (§1.3) não foi criada — a ficha inteira já entra no prompt; fica para quando fizer falta.

- **Fase 1 (Jean):** `~/acessos/` (700) e `~/acessos/_contas/pessoal.env` (600) com `GITHUB_PAT` (clássico, `read:org, repo, workflow`, sem `delete_repo`, validade 1 ano), `VERCEL_TOKEN` (team `jeanprochas-projects`, 1 ano), `RAILWAY_API_TOKEN` (conta, "No workspace"). Cada um conferido na VPS. **Incidente:** o primeiro token da Railway apareceu na saída de um script meu (BOM do PowerShell na primeira linha `T=$(...)` → o bash imprimiu o valor no "command not found"); o Jean revogou e criou outro. Regra desde então: script vai por `scp`, BOM removido com `sed '1s/^\xEF\xBB\xBF//'`, primeira linha é comentário, segredo só por `set -a; . arquivo; set +a`.
- **Fase 2:** `sudo npm i -g vercel@59.16.0 @railway/cli@5.54.0` (`/usr/bin/vercel`, `/usr/bin/railway`); `docker pull ghcr.io/github/github-mcp-server:v1.12.1` (`sha256:0ba840c4…`). Credential helper `~/acessos/bin/git-credencial-pessoal.sh` (700) ligado só a `https://github.com/jeanprocha/*` (`credential.https://github.com.useHttpPath true`). Prova: `git ls-remote` do `prototio-ctrle-v2` → `e74b7b876623 refs/heads/main`; DKT continua em `git@github-dkt:sfadkt/br.git`.
- **Fase 3:**
  - GitHub MCP (Docker, toolsets `context,repos,issues,pull_requests,actions`): **45 ferramentas**, `get_me` → `jeanprocha`; o servidor leu os escopos do token para filtrar.
  - Railway `railway mcp local` **aceita `RAILWAY_API_TOKEN` na env** — não precisa de `login --browserless` nem de sessão que expira (o risco do §6 sobre sessão cai). **47 ferramentas**, `list_projects` → os 7 projetos, `ctrle2-campo` entre eles. Destrutivas presentes, a negar no `disallowedTools`: `remove_service`, `remove_volume`, `remove_bucket`, `remove_tcp_proxy`, `delete_domain`, `disconnect_service_source`.
  - Vercel CLI com `--token`: `whoami` → `jeanprocha`; `project ls --scope jeanprochas-projects` lista `ctrle2-web`; `ls ctrle2-web` mostra os deploys de produção `Ready`.
  - Nenhum dos três tokens aparece em arquivo fora de `~/acessos` (`~/.railway`, `~/.local/share/com.vercel.cli`, `~/.gitconfig`, `~/.bash_history` — contagem 0).
