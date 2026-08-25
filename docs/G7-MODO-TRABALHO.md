# Mikoshi — G.7: Modo trabalho 🛠️

> Você fala com a Mikoshi — e só com ela. "Mikoshi, no DKT, cria a página de suporte." Ela veste a postura de profissional de tecnologia: muda de cor, resolve onde o projeto mora (no Linux, por SSH), abre uma sessão do Claude Code **lá** — invisível, sem terminal na sua frente — e conduz a tarefa pela metodologia: SPEC → discovery → plano em fases → execução → review → documentação. Você recebe marcos pelo console/HUD/voz, aprova o que é irreversível pelo mesmo cartão de sempre, e no fim a atividade inteira vira história na `.IA` do projeto (que mora na Mikoshi, versionada).
> **Critério de aceite:** (1) uma tarefa real num projeto do Linux sai ponta a ponta sem você ver terminal nenhum — só a conversa com ela; (2) confirmações de ações permanentes chegam como cartão no console (e por voz), iguais às de hoje, mesmo com a execução acontecendo na outra máquina; (3) "para" interrompe, "continua" retoma a mesma sessão; (4) ao fim existe `~/Mikoshi/projetos/<apelido>/.IA/atividades/<data>-<slug>.md` contando a história completa, e o `state/session.md` atualizado; (5) o modo é visível: cores novas no HUD e no console enquanto durar.

**Status:** planejado em 2026-08-23, replanejado três vezes no mesmo dia com o Jean: (a) o `.setup-boss` do DKT foi lido por SSH e o **sistema** dele vira o padrão canônico — a Mikoshi não inventa formato próprio; (b) **nada de terminal visível** — ele fala com a Mikoshi e ela media tudo; (c) **a `.IA` sai de dentro dos projetos** e passa a morar em `~/Mikoshi/projetos/<apelido>/.IA/`, versionável num repo privado dele (§1).

**Onde está agora (2026-08-25):** as etapas **7.1 a 7.6 estão implementadas e testadas** — registro de projetos, onboarding, a ponte, cartão de confirmação remoto, discovery real e o ciclo de atividades (SPEC → plano aprovado → fases com evidência → histórico). O Jean já usou o modo trabalho de verdade no DKT por voz. Faltam: 7.7 (identidade visual), 7.8 (HUD de atividade, adiado por decisão dele), 7.9 (aceite com tarefa real) e 7.10 (capacidades §6). Duas mudanças estruturais do dia estão em §2a e §7.3a.

**Verificado de verdade (2026-08-23):** host `linux` (192.168.1.100) acessível por chave via `~/.ssh/config`; `claude` **2.1.159** instalado (`/usr/bin/claude`) e autenticado (`~/.claude/` com histórico); Node **v22.22.2** + npm 10.9.7; DKT em `/home/jean/Documentos/dkt` com `.setup-boss/` seed 2.1 completo (`.IA/` + `contract/verify.sh` etc.). O flag `--permission-prompt-tool` do headless **não existe** no claude 2.1.159 — o que descarta o headless `-p` puro para mediação de permissões e leva ao desenho da ponte (§2).

## 0. As sete exigências do Jean (e onde cada uma mora no plano)

| # | Pedido | Onde |
|---|---|---|
| 1 | Memória por projeto: onde está, como executa, tecnologia, .env, VPN, acessos remotos, ambientes, regras de git | `~/Mikoshi/projetos/<apelido>/` — `.IA/` (conhecimento, versionado) + `.env` (segredos, fora do git) — §1, §3.1 |
| 2 | Metodologia: SPEC, discovery, plano, fases, code review, modelo por ação, subagentes, skills, documentar e manter docs | §4 (metodologia) — artefatos com lugar definido, não comportamento solto |
| 3 | Sessão gera documentos, progresso visual, checklist, atualiza memória do projeto | §2 (ponte/eventos) + §4.3 |
| 4 | Cores e o jeito inteiro de pensar/responder/sugerir | §5 |
| 5 | Sempre Claude Code; Playwright, várias instâncias, comparar branch, SSH com credenciais em .env | §3 (execução remota) + §6 (capacidades por projeto) |
| 6 | Toda atividade gera documentação final, com lugar de histórico | §4.4 — `.IA/atividades/` (evolução do seed) |
| 7 | Todo projeto precisa dessa camada de documentação; em projeto novo, criá-la é a prioridade | §1 — regra 0 da metodologia |

## 1. O sistema do `.setup-boss` é o cânone — mas a `.IA` sai do projeto e vem morar na Mikoshi

O que existe no DKT (seed 2.1, em `.setup-boss/`) já resolve a "memória de projeto" melhor do que qualquer formato novo: domínios duráveis (`architecture/`, `environment/`, `standards/`, `decisions/`, `runbooks/`) separados do estado vivo (`state/session.md` — lido PRIMEIRO em toda sessão nova), frontmatter versionado, níveis de confiança, regra anti-segredo (`credential_ref`, nunca o valor), prompts-gatilho (`update-docs.md`) e a parte executável em `contract/` (`profile.yml`, `verify.sh`, `logs.sh`, `rebuild.sh`).

**Decisão final do Jean (2026-08-23, terceira rodada): a pasta NÃO existe mais dentro do projeto.** A `.IA` de cada projeto mora do lado da Mikoshi, em `~/Mikoshi/projetos/<apelido>/.IA/`. Motivos: projetos são compartilhados (essa camada é só dele), e fora do repo do time ela pode ser **versionada sem conflito** — um repositório git privado dele cobrindo `~/Mikoshi/projetos/`. Isso elimina de vez o problema do `.gitignore`/exclude e o risco de a pasta vazar num push.

> Nota de caminho: o Jean citou `~/Mikoshi/backup/projetos/<apelido>/.IA`; o plano usa **`~/Mikoshi/projetos/<apelido>/.IA`** porque `backup/` é onde a lixeira grava cópias automáticas (conteúdo descartável, fora de qualquer versionamento) — misturar a documentação viva ali criaria confusão. Se preferir o caminho literal, é uma constante.

**Consequências de desenho (importantes, resolvidas no §2):**
- **Leitura**: o projeto executa no Linux, os docs ficam no Windows — a sessão remota não "abre" a `.IA`; a **Mikoshi injeta** o contexto certo pela ponte (session.md + index + domínio da tarefa) no system prompt da sessão. Ela é literalmente a guardiã: escolhe o que a sessão precisa saber.
- **Escrita**: a sub-sessão **não atualiza documentação** — ela relata; quem escreve na `.IA` é a Mikoshi (no Windows, arquivos locais). Isso coincide com a regra 8 do governance do próprio seed: *"documentation updates are authored by the architect; the executor writes only under an explicit prompt"*. A arquiteta agora é ela.
- **`contract/`**: os scripts (`verify.sh` etc.) viram **comandos declarados no `profile.yml`** que a Mikoshi executa na máquina do projeto (via ponte/SSH, no cwd do projeto) — o conhecimento fica na `.IA`, a execução acontece onde o projeto mora.
- **Versionamento**: `~/Mikoshi/projetos/` vira repo git privado do Jean; o **`.env` de cada projeto fica no `.gitignore` desse repo** (credencial nunca versiona, nem em repo privado).
- **Padronização é a regra, não exceção** (Jean, 2026-08-23): projeto com layout diferente (como o `.setup-boss/` do DKT) passa pelo **onboarding** — "faça o onboarding desse projeto" importa o conteúdo para `~/Mikoshi/projetos/<apelido>/.IA/` (upgradeado para v3), ajusta o `CLAUDE.md` do projeto e move/remove os arquivos antigos (mudanças no repo compartilhado passam pelo fluxo normal de commit, com ok dele). Projeto novo já nasce no padrão.

A Mikoshi vira **operadora e guardiã** desse padrão:
- Projeto registrado sem `.IA/` → a primeira atividade é o bootstrap/discovery (o seed já traz `system/bootstrap.md`, atualizado na v3 para este layout). Regra 0, inegociável.
- Toda sessão de trabalho começa por `state/session.md` → `index.md` → domínio relevante (a ordem que o próprio index manda) — lidos localmente e injetados.
- "Pronto" = o comando `verify` do `profile.yml` passou na máquina do projeto. Fim de atividade = a Mikoshi roda o processo do `prompts/update-docs.md` sobre a `.IA` local.
- O seed evolui **conosco** (v3): `.IA` externa ao projeto, contrato como comandos declarados, área de atividades (§4.4), `execution_host` (§3.1).

## 2. A ponte — como ela executa lá sem você ver terminal

O problema: os cartões de confirmação da Mikoshi precisam alcançar uma sessão rodando **na outra máquina**, e o headless `-p` do claude 2.1.159 não tem mais mecanismo de mediar permissões para fora. A solução é não usar o CLI cru:

```
Windows (Mikoshi)                         Linux (192.168.1.100)
trabalho.ts ── ssh (stdio JSONL) ──► ponte-trabalho.mjs
   │                                      └─ @anthropic-ai/claude-agent-sdk (local de lá)
   │  ◄── eventos: progresso, texto,           └─ claude 2.1.159 já autenticado, cwd no projeto
   │        pedido-de-permissão, custo
   └──► comandos: mensagem, aprovar/negar, interromper
```

- **`ponte-trabalho.mjs`**: um arquivo Node pequeno que a Mikoshi copia para `~/mikoshi-ponte/` no Linux (scp, e instala o SDK via npm na primeira vez). Roda o `query()` do Agent SDK **na máquina do projeto** — mesmo motor, com `canUseTool` — e conversa com a Mikoshi por stdio JSONL através do próprio SSH. Quarto uso do padrão que já sustenta a voz, a sentinela e o wake word: processo de vida longa + linhas JSON.
- **Permissões idênticas às de hoje**: o `canUseTool` da ponte não decide nada — serializa o pedido para a Mikoshi, que classifica pelo MESMO `risco.ts` (reversível lá = backup lá, via lixeira no Linux — detalhe de desenho na etapa 7.3), mostra o cartão no console, fala se for o caso ("ela quer rodar migration em produção — deixo?"), e devolve a decisão pelo túnel. Um modelo de segurança só, nas duas máquinas.
- **Sessões retomáveis** *(corrigido na implementação — o plano dizia "a ponte fica de pé entre mensagens, streaming input do SDK")*: é **um processo por pedido**, e a continuidade vem do `resume` com o `session_id` persistido em `projeto.json`, não de segurar um processo vivo parado. Mais simples e mais robusto a uma queda de SSH — não há o que reconectar.
- **Pedido e system prompt vão pelo STDIN, não por argv** (achado testando a 7.6): o system prompt de uma fase carrega o contrato do executor + `session.md` + `index.md` do projeto, passa fácil de dezenas de KB, e isso **estourava o limite de tamanho de linha de comando do Windows** ao montar `ssh host "... 'base64-gigante' ..."` — o comando chegava truncado do outro lado (erro real: `zsh:1: unmatched '`). Só `modelo` e `resume` (curtos, formato fixo) continuam por argumento.
- **Fluxo de feedback**: a ponte manda marcos (ferramenta iniciada, arquivo tocado, fase concluída, custo) — a Mikoshi decide o que vira nota no console (`[dkt] editando resources/js/Pages/Suporte.vue`), o que vira microtexto no HUD, e o que merece voz (só marcos: fase concluída, travou, precisa de você). O texto integral da sub-sessão fica disponível no console expandindo, não empurrado.
- **Custo**: a ponte reporta `total_cost_usd` por turno, mas isso é **estimativa de referência, não dinheiro** — ela roda no `claude` logado por OAuth na máquina do projeto, consumindo a assinatura. Fica no log (`trabalho-turno-fim`, marcado `consumo:'plano'`) e no total somado da atividade. *(Escrito antes de 2026-08-25, quando isto entrava no orçamento mensal; o orçamento foi removido junto com a migração para a assinatura — ver G3-ORCAMENTO.md.)*
- Projeto que executa no próprio Windows usa a mesma ponte sem SSH — um caminho só de código; onde cada projeto roda fica documentado na `.IA` dele (§3.1).

## 2a. Tudo consome o plano, não a API (2026-08-25)

A ponte sempre foi assim: o `claude` da máquina do projeto está logado por OAuth, e o que ele gasta sai da **assinatura** do Jean, não de saldo de API. Isso levantou a pergunta óbvia — *por que só a ponte?* — e a resposta virou decisão do dia: **a Mikoshi inteira passou a consumir o plano** (Max 5x). `env.ts` decide no boot: com um token OAuth disponível (de `~/Mikoshi/assinatura-token.txt`, gerado uma vez com `claude setup-token`, ou do login do próprio CLI), o modo é `assinatura` e a `ANTHROPIC_API_KEY` é **removida do ambiente** de propósito — o CLI prefere a key quando as duas existem, e aí o plano nunca seria usado. `MIKOSHI_USAR_API=1` é a válvula de escape.

Duas consequências para este bloco:

- **O orçamento mensal deixou de existir** (ver [G3-ORCAMENTO.md](G3-ORCAMENTO.md), marcado como removido). Sem dinheiro de API sendo gasto, limite em dólares, aviso aos 80% e trava no Haiku aos 90% viraram teatro. O custo estimado por turno continua no log — instrumentação para comparar modelos com medida, não controle de gasto.
- **A economia real mudou de lugar**: não é mais "escolher modelo barato para gastar menos", é **empurrar trabalho para a assinatura**. Daí a política de despacho do §7.3a.

## 3. Registro de projetos e segredos

### 3.1 `~/Mikoshi/projetos/<apelido>/`
```
projetos/
└─ dkt/
   ├─ projeto.json    # host: "linux" | "local", pasta: "/home/jean/Documentos/dkt",
   │                  # sessaoId, ultimaAtividade — atalho operacional
   └─ .env            # credenciais REAIS que os credential_ref do profile.yml apontam
                      # (DB_PASSWORD de homolog, token do ERP…) — nunca vai para o repo,
                      # nunca aparece em log, a ponte recebe só as chaves que a tarefa pede
```

**Onde o projeto executa é parte da documentação dele, não só do registro** (exigência do Jean — há projetos que rodam direto no Windows): o `profile.yml` de `.IA/contract/` ganha, na v3, o campo `execution_host` (ex.: `linux (ssh, alias "linux")` ou `windows (local)`). O `projeto.json` é o atalho; a verdade canônica é a `.IA` — e no bootstrap de um projeto novo essa é uma das primeiras perguntas respondidas. `host: "local"` usa a MESMA ponte sem SSH (um caminho só de código, com o claude/SDK do Windows).
- Ferramentas: `registrar_projeto`, `listar_projetos` (livres). Primeiro uso: "não conheço 'DKT'" → pergunta host/pasta → registra → verifica por SSH que a pasta existe (e se há um `.setup-boss/` legado a importar).
- **VPN**: o conhecimento ("precisa de VPN para o SQL Server") já está no `profile.yml` do projeto; o *como conectar* vira `contract/vpn.sh` (evolução v3) ou runbook; a Mikoshi checa/dispara antes de tarefa que declara precisar, e reporta se não conseguir.
- Regras de git: `standards/` do projeto + regra fixa da metodologia (commit só com ok; nunca force-push).

## 4. A metodologia

Mora em `~/Mikoshi/metodologia.md` (processo, curto, editável — o Jean muda o comportamento sem tocar em código) e o conteúdo específico de cada projeto mora no projeto. **Implementada com duas metades**: o *contrato da arquiteta* entra no system prompt da conversa, o *contrato do executor* é injetado pela ponte em cada fase, junto do contexto da `.IA` — ver [G7.6-ATIVIDADES.md §0.2](G7.6-ATIVIDADES.md). O esboço v1 abaixo é o que virou aquele arquivo; a diferença principal que a análise do Setup-Boss trouxe é que **SPEC e PLANO são dois momentos distintos**, com o gate no plano (§4.5).

0. **Projeto sem `.IA/` (em `~/Mikoshi/projetos/<apelido>/`) → bootstrap primeiro.** Sempre.
1. **Situar-se**: `state/session.md` → `index.md` → domínio da tarefa. Nunca chutar o que está documentado.
2. **SPEC**: toda atividade nova começa com uma especificação curta — o quê, por quê, critério de aceite — escrita no arquivo da atividade (§4.4) e **apresentada ao Jean antes de qualquer código**.
3. **Discovery**: ler o código relevante, confirmar premissas contra a realidade (evidência > suposição — princípio do próprio seed), registrar o que descobriu.
4. **Plano em fases**: cada fase com entrega verificável. O plano vira o checklist vivo da atividade (console mostra; HUD aponta a fase atual).
5. **Executar fase a fase**: `verify.sh` (ou o comando da fase) antes de marcar ✓. Modelo por ação: o roteador escolhe (discovery barato; implementação Sonnet; "capricho" sobe) — na sessão remota também.
6. **Code review**: fase própria ao fim — um subagente revisor (sessão separada, olhos frescos) sobre o diff, antes de propor commit.
7. **Commit só com ok do Jean.** Mensagem no padrão do projeto.
8. **Documentar**: atualizar o arquivo da atividade durante (não depois); ao encerrar, disparar `prompts/update-docs.md` e atualizar `state/session.md`. Skills do Claude Code que emergirem do uso ficam em `.claude/skills/` **do projeto**.
9. **Relato honesto**, sempre: o que ficou de fora, o que quebrou, o que é `LOW CONFIDENCE`.

### 4.4 Histórico de atividades (evolução do seed → v3)
`~/Mikoshi/projetos/<apelido>/.IA/atividades/AAAA-MM-DD-<slug>.md` — o arquivo que "conta toda a história": SPEC → discovery → plano/checklist (com os ✓ reais) → decisões tomadas → o que aconteceu → resultado + custo. Imutável depois de encerrado; `state/session.md` continua sendo só o "agora". É a peça que falta no seed 2.1 (o `session.md` do DKT hoje acumula história de hotfix por não ter para onde ir).

### 4.5 O que o G.7 absorve do Setup-Boss (2026-08-25)

O Jean apontou o projeto **Setup-Boss** (`linux:/home/jean/Documentos/setup-boss`) — a plataforma de vibecoding que ele construiu meses antes, orquestrando o loop arquiteto (Claude AI) ↔ executor (Claude Code) com transporte por clipboard/SSH. É a Mikoshi do modo trabalho antes de ela existir: a visão de produto (VISION-ACTIVITY/AUTONOMY/MEMORY/TOOLS/AGENTS) está madura, e o PLAYBOOK carrega regras operacionais aprendidas com cicatriz. A ponte substitui o transporte; o chat dela substitui o Setup-Boss como interface; a `.IA` realiza o VISION-MEMORY. O que o G.7 absorve (o desenho detalhado está em [G7.6-ATIVIDADES.md](G7.6-ATIVIDADES.md)):

1. **SPEC ≠ PLANO** — a SPEC interroga a solicitação (gaps de visão), sem planejar; o PLANO é outro momento, minucioso de propósito, com os discoveries dentro dele; **o gate principal é a aprovação do PLANO**.
2. **"Afirmação de IA não é evidência"** — a arquiteta dá PASS/FAIL sobre artefatos crus (git status, diff, saída de teste), nunca sobre o resumo do executor; o executor relata fatos, não conclusões.
3. **Execução atômica** — fase pequena, 1 pedido = 1 entrega verificável, escopo proibido explícito, "NÃO commitar"; prompt é instrução, não briefing (o porquê fica com a arquiteta).
4. **Fluxo de commit** — branch da atividade como passo fixo; fases não commitam; consolidação final (suíte completa + docs + commit único, working tree limpo como pós-condição); push nunca dentro da sessão.
5. **Teste em 3 camadas** — automatizado na suíte > fluxo programático > roteiro manual numerado fornecido pronto ao Jean.
6. **Documentação por versão** — especificar contra a versão EXATA instalada; executor para e relata quando a API não existe, nunca workaround silencioso.
7. **Miudezas com cicatriz** — fase retentada ganha id novo (v2, v3); texto documental sempre redigido pela arquiteta; haiku só para o trivial de 1–2 passos; modelo da arquiteta independente do modelo do executor.

**Anotado para depois do 7.6** (não entra agora): gates de autonomia configuráveis por projeto (perfil no `profile.yml`); agentes especializados com chapéus próprios (VISION-AGENTS — o review em sessão separada já entra); intervenção no meio do fluxo ("refoca nisso") sem quebrar o ciclo.

## 5. Identidade do modo

> **Cor corrigida em 2026-08-25 (ver [G7.7-OVERLAY.md](G7.7-OVERLAY.md) §3.1/§5): dourado, não esmeralda.** Na ilha, verde já significa "fazendo algo" no esquema de cor da linha — esmeralda em modo trabalho colidiria com esse significado toda vez que ela estivesse trabalhando E fazendo algo ao mesmo tempo (o normal). Uma cor, um significado.

- **A ilha**: tema `trabalho` dourado (`#f2c94c`) — distinto do ciano (presença), verde (fazendo algo), laranja (esperando você), vermelho (perigo/erro). Re-tinge os estados de baixo (ociosa, fazendo algo, falando) enquanto durar; laranja e vermelho nunca são re-tingidos. Detalhe de UI (microtexto, checklist) ainda a desenhar dentro do painel de chat da ilha.
- **Console** (obsoleto, virou a ilha — ver G7.7): a versão original deste parágrafo previa accents de janela com transição ~400ms e chip `[trabalho · dkt · fase 2/4]` — o conceito de "accent que muda de cor" sobrevive, só que agora é a cor da linha + do dropdown/painel da ilha, não de uma janela de console.
- **Postura**: system prompt do modo — pensa como profissional: segue a metodologia sem ser mandada, sugere o próximo passo dela ("SPEC pronta — reviso com você ou sigo para o discovery?"), voz só em marcos e decisões, respostas secas. Modo discreto do G.5 vale igual.
- Entrar: "modo trabalho no dkt" / qualquer tarefa de projeto. Sair: pedido explícito ou 15 min sem atividade (a sessão remota continua retomável).

## 6. Capacidades por projeto (chegam depois do núcleo, uma a uma)

**Cada projeto tem sua particularidade, e TUDO isso é documentado na `.IA` dele** (exigência do Jean, 2026-08-23) — ferramentas próprias, banco de dados local, acessos: como ativar/desativar a VPN, login de testes, login admin do servidor SSH para buscar logs e rodar verificações, rodar testes locais, simular uso no navegador (Playwright/MCP), múltiplas instâncias e comparação de branch via git worktree. O padrão de implementação é sempre o mesmo: o *conhecimento* vira runbook/`environment/access.md` (com `credential_ref` → `.env`), o *executável* vira comando declarado no `profile.yml`, e a Mikoshi executa na máquina do projeto pela ponte. Nada disso é código novo da Mikoshi — é a `.IA` do projeto ficando mais rica, incrementalmente, conforme o uso pede.

## 7. Etapas

| # | Etapa | Entrega verificável |
|---|---|---|
| 7.1 | ✅ Registro de projetos (`projetos/<apelido>/` + ferramentas + verificação SSH) — implementado 2026-08-23 (`projetos.ts`, `registrar_projeto`/`listar_projetos` livres em risco.ts; `trabalhar_no_projeto` aceita apelido e recusa host remoto com explicação até a ponte existir). **Falta o Jean testar no app.** | "registra o dkt" → ela confirma por SSH a pasta e detecta o `.setup-boss/` legado |
| 7.2 | ✅ **Onboarding v1** — implementado e testado 2026-08-24 contra o DKT real (fora do repo, ambiente isolado): `ProjetosService.onboarding()` importa `.setup-boss/.IA/*` + `contract/*` para `~/Mikoshi/projetos/<apelido>/.IA/` achatado, preserva `output.md` como `system/bootstrap-original-<data>.md`, cria `atividades/` vazia; sem legado, cria o esqueleto v3. Recusa se já existir `.IA` (não sobrescreve). Ferramenta `onboarding_projeto` livre (só lê o projeto, escreve em `~/Mikoshi/`). **Ainda não faz**: ajustar o `CLAUDE.md` do projeto nem upgradar o `profile.yml` para v3/`execution_host` — fica para a normalização da etapa 7.5 (discovery real). **Falta o Jean testar no app.** | "faça o onboarding do dkt" → `~/Mikoshi/projetos/dkt/.IA/` populada com os 39 decisions, runbooks etc.; projeto novo ganha esqueleto v3 |
| 7.3 | ✅ **Ponte v1** implementada 2026-08-24 — `ponte/ponte-trabalho.mjs` (roda na máquina do projeto) + `src/main/trabalho.ts` (`TrabalhoService`, orquestra deploy/spawn/protocolo no Windows). Deploy automático (scp + `npm install` na primeira vez), streaming de marcos no console (`[apelido] …`), resume via `session_id` persistido em `projeto.json`, `interromper_trabalho` + pânico (Ctrl+Alt+P) matam sessões remotas, custo registrado no log (à época entrava no orçamento com origem `'trabalho'`; hoje é só referência — §2a). Classificação de permissão já usa o `risco.ts` de produção (cobre `Read`/`Write`/`Edit`/`Bash` nativos sem mudança nenhuma nele) — **livre/reversível liberado direto; irreversível NEGADO com explicação** (o cartão de confirmação de verdade é a 7.4). **Testado ponta a ponta contra o DKT real**: deploy, `npm install` remoto (13s, 103 pacotes), spawn por SSH, evento `sessao` chegando certinho — parou exatamente na autenticação: **o `claude` da máquina Linux está deslogado agora** (`Not logged in`, confirmado isolando o CLI puro, fora do meu código) — não é bug da ponte, é conta do Jean, só ele resolve (`claude` → `/login` na máquina). **Desbloqueado e confirmado 2026-08-24**: o Jean logou (`claude` → `/login` na máquina Linux) — o login fica salvo em `~/.claude/.credentials.json`, não depende do terminal continuar aberto (verificado numa sessão SSH nova, separada da dele). Teste completo depois disso: pediu para listar a raiz do DKT e resumir — sessão iniciou, `Bash` (`ls -la`) rodou, resposta certa sobre Laravel/Vue3/Inertia + `.setup-boss/.IA/`, turno fechou em US$ 0,056. **✅ Ponte v1 validada ponta a ponta contra o projeto real, ainda fora do app (teste isolado) — falta o Jean testar dizendo "Mikoshi, trabalha no dkt: …" de dentro do console.** | "no dkt, lista os arquivos de rota e me resume" roda no Linux sem terminal visível, com progresso no console |
| 7.4 | ✅ **Implementada e testada 2026-08-24** — irreversível vira o MESMO cartão de confirmação da conversa principal (`confirmacoes.ts` + `tool-request`/`tool-resolved`), a ação só roda na máquina do projeto se aprovada; reversível ganha backup de verdade antes de liberar (lixeira local para projeto Windows, `~/mikoshi-ponte/lixeira/` na própria máquina para SSH). Testado ao vivo contra o DKT nos dois caminhos (Write+rm com aprovação simulada; Edit num arquivo existente com backup confirmado do lado do Linux) — ambiente restaurado, nada ficou no repositório do Jean. **Falta o Jean testar de dentro do app** (aprovar um cartão de verdade clicando, não simulado). | ação irreversível remota gera cartão idêntico ao local; negar funciona |
| 7.5 | ✅ **Implementada e testada 2026-08-24** — `discovery_projeto`: sessão só-leitura pela ponte (mesma infra 7.3/7.4), relatório com confiança por afirmação (ALTA/MEDIA/BAIXA/PRECISA CONFIRMAR) vira `architecture/overview.md`; `profile.yml` só é tocado se ainda tiver o placeholder do esqueleto vazio (nunca mexe em legado importado). Testado contra um subprojeto real sem `.IA` própria — relatório saiu rico e correto. **Achado e corrigido no processo**: o patch do `profile.yml` gerava YAML inválido (aspas aninhadas em `execution_host`, `stack` virando um blob truncado) — corrigido para uma frase curta e sanitizada apontando pro `overview.md`. **Falta o Jean testar de dentro do app.** | projeto nunca documentado sai do onboarding com `architecture/overview.md`, `profile.yml` e `state/session.md` honestos |
| 7.6 | ✅ **Implementada e testada 2026-08-25** — replanejada no mesmo dia após a análise do Setup-Boss (§4.5); plano dedicado em [G7.6-ATIVIDADES.md](G7.6-ATIVIDADES.md). `metodologia.md` com dois contratos (arquiteta no system prompt principal, executor injetado pela ponte com o contexto da `.IA`), `AtividadeService` com as travas nas ferramentas (`executar_fase` recusa sem plano aprovado; `concluir_atividade` recusa com fase aberta), `observar_projeto` para colher evidência crua, chip de checklist no console e microtexto no HUD. Ciclo completo testado contra o DKT real. **Falta o Jean rodar uma atividade de verdade de dentro do app.** | tarefa não-trivial gera SPEC → PLANO aprovado → fases com ✓ ao vivo e verificação por evidência → `atividades/*.md` no fim |
| 7.7 | **Repensada em 2026-08-25 — virou a "ilha"**: uma única camada de sobreposição na tela inteira (estilo overlay da NVIDIA) substitui console + orb; dropdown no topo central, linha pulsando para pendências, chat como painel. As cores do modo trabalho entram dentro dela. Plano dedicado em [G7.7-OVERLAY.md](G7.7-OVERLAY.md) — **7.7.1 a 7.7.3 concluídas e testadas no mesmo dia**: a janela de console não existe mais, a ilha é a interface, e o esquema de cor de status da linha está definido e funcionando (dourado = modo trabalho, ver §5). Faltam o cartão no hover (7.7.4), aposentar o orb (7.7.5) e o aceite em uso real (7.7.6). | mouse no topo central abre a Mikoshi por cima de qualquer app; a janela de console deixa de existir |
| 7.8 | **HUD de atividade** — feedback visual do andamento (barra de progresso, checklist de fases no overlay) | *a planejar quando chegar o momento (decisão do Jean) — o G.1 ganha um anexo próprio; até lá, o microtexto + console cobrem* |
| 7.9 | Aceite: a página de suporte do DKT (ou equivalente real), ponta a ponta, só conversando com ela | relato + custo aqui no doc |
| 7.10 | Capacidades §6, uma a uma, começando por Playwright | — |

Estimativa original: 7.1 ≈ meio dia · 7.2 ≈ meio dia · 7.3–7.4 ≈ 2 dias · 7.5 ≈ meio dia · 7.6 ≈ 1 dia · 7.7 ≈ meio dia · 7.9 = uso real. **Real: 7.1 a 7.6 saíram em três dias (23 a 25/08)** — mais rápido que o previsto, porque cada etapa reaproveitou a infra da anterior (a ponte pagou 7.4, 7.5 e 7.6 de uma vez).

### 7.3a Controle de modelo — a Mikoshi decide, por prompt

**A Mikoshi controla qual modelo o Claude Code usa em cada momento** — Haiku, Sonnet, Opus ou Fable (parâmetro `modelo` de `trabalhar_no_projeto`/`executar_fase`). Mas há **dois modelos em jogo por turno**, e confundi-los foi o erro que a medição pegou:

- **o do executor** (na ponte, consumindo a assinatura) — escolhido explicitamente pela arquiteta;
- **o da arquiteta** (a conversa da Mikoshi) — escolhido pelo roteador.

A política foi corrigida **duas vezes em 2026-08-25**, ambas a partir de um log de uso real (uma conversa exploratória de 3 mensagens sobre o DKT que custou ~US$ 0,98 em API):

| Momento | Modelo da arquiteta | Por quê |
|---|---|---|
| **Despachar** para a ponte (`trabalhar_no_projeto`, `executar_fase`, `discovery_projeto`, `onboarding_projeto`) — ou só mencionar um projeto registrado no pedido | **Haiku** | quem pensa é o executor, na assinatura; o turno daqui é repassar e resumir a volta |
| Conversa, consulta, dúvida | Haiku / Sonnet | o roteador de sempre |
| Mencionar código, pedir ação sobre projeto não-registrado | Sonnet | passo intermediário — **não** sobe mais a Opus |
| **Gerar o plano de uma atividade** (`definir_fases`) | **Opus** | o único ponto onde "chato, minucioso, pragmático" compensa o custo |
| "Capricho" explícito do Jean | Fable / Opus (fixado) | a palavra dele vence tudo |

O executor, por sua vez, segue a política calibrada pelo Setup-Boss no uso real: **Haiku só para o trivial de 1–2 passos, Sonnet padrão** (implementação e review), subindo só quando a fase justificar.

Escalada só sobe dentro de um turno (mesma regra de sempre). *(Duas notas históricas: a versão original previa "modo econômico" ao passar de 90% do orçamento — o orçamento saiu junto com a migração para a assinatura, §2a; e a tabela anterior mandava o code review para Opus — hoje ele roda no Sonnet, já que Opus ficou reservado ao plano.)*

## 8. Decisões do Jean

1. ✅ **Seed v3 / `.IA` fora do projeto**: mora em `~/Mikoshi/projetos/<apelido>/.IA/`; projetos fora do padrão serão **padronizados** (onboarding move arquivos e ajusta o `CLAUDE.md` do projeto); projetos novos já nascem certos. Versionamento: repo privado sobre `~/Mikoshi/projetos/` (`.env` fora). *(Caminho `projetos/` em vez de `backup/projetos/` — nota §1.)*
2. ✅ **Cor**: esmeralda (recomendação seguida) — **corrigido para dourado em 2026-08-25**, ver §5.
3. ✅ **Voz nas confirmações remotas**: falar só produção/deploy; o resto só cartão (recomendação seguida).
4. ✅ **SPEC**: pequena → 3 linhas + "já vou fazendo, me corta se discordar"; grande → espera o ok (recomendação seguida).
5. ✅ **Metodologia v1** aprovada como ponto de partida.
6. ✅ **Comando de onboarding** existe por nome: "faça o onboarding desse projeto" (etapas 7.2/7.5).
7. ✅ **Modelo por prompt** sob controle da Mikoshi, incluindo Fable (§7.3a).
8. ✅ **HUD de atividade** fica para o momento certo (etapa 7.8, planejamento próprio).

**Fechadas em 2026-08-25** (todas a partir de log de uso real, não de teoria):

9. ✅ **Opus só na geração do plano.** Explorar ou executar num projeto roda no padrão (Sonnet); o review desceu de Opus para Sonnet junto (§7.3a).
10. ✅ **Turno de despacho roda no Haiku.** Se a Mikoshi só repassa o pedido para a ponte, quem pensa é o executor — na assinatura. Mencionar um projeto registrado já marca o turno como despacho.
11. ✅ **Tudo consome o plano** (Max 5x), não saldo de API — modo `assinatura` no boot, com `MIKOSHI_USAR_API=1` como escape (§2a).
12. ✅ **Orçamento mensal removido** — sem dinheiro de API, limite em dólares não significa nada ([G3-ORCAMENTO.md](G3-ORCAMENTO.md)).

## 9. Fora de escopo (de propósito)
- Mikoshi mexendo no código dela mesma — capítulo próprio, depois.
- Vários projetos simultâneos na mesma conversa — a estrutura suporta, a UX não (um de cada vez).
- Terminal visível / app desktop do Claude — descartado pelo Jean: toda a interação é mediada por ela.
- WhatsApp/celular como canal dos cartões — é o companion (G4 item 4), casa perfeito com este bloco mas entra depois.
