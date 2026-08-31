# O que o Claude Code sabe fazer

> Fatos verificados na documentação oficial da Anthropic, cada um com a URL que o sustenta. É o segundo dos dois documentos vivos (docs/G8-MIKOSHI-SERVIDOR.md §6.1): a `metodologia.md` é OPINIÃO do Jean sobre como se trabalha; este aqui é FATO sobre o que a ferramenta oferece.
>
> **Última conferência: 2026-08-31.** Fonte de tudo abaixo: `https://code.claude.com/docs/en/`.

<!--
ESTA CÓPIA É A SEMENTE. O arquivo vivo é `/home/jean/claude-especialista.md`, na
VPS (etapa 8.6). Divergência entre os dois se vê com:

    ssh mikoshi diff -u '~/mikoshi-ponte/claude-especialista.md' '~/claude-especialista.md'
-->

## Como ler este arquivo

**É curto de propósito, e não é a lista completa do que existe.** A regra que o
gerou (§6.1): poucos fatos com fonte valem mais que muitos plausíveis. Se uma
capacidade não está aqui, **não conclua que não existe** — conclua que ninguém
a conferiu ainda. Nesse caso, leia a documentação antes de afirmar, e nunca
invente comportamento de ferramenta a partir de memória de treino.

Cada item abaixo diz o FATO, a URL, e — quando a própria doc dá base — quando
usar e quando não.

## Skills (`.claude/skills/`)

Uma skill é um `SKILL.md` com frontmatter YAML (`name` e `description`) mais o
markdown de instruções; o nome da pasta vira o comando `/nome`. Locais:
`~/.claude/skills/<nome>/SKILL.md` (pessoal, todos os projetos) e
`.claude/skills/<nome>/SKILL.md` (do projeto). O Claude carrega a skill sozinho
quando a `description` casa com o pedido, ou você invoca por `/nome`.
`disable-model-invocation: true` no frontmatter impede o carregamento
automático, deixando só a invocação manual.
— https://code.claude.com/docs/en/skills.md

**Quando usar (a doc é explícita):** *"Create a skill when you keep pasting the
same instructions, checklist, or multi-step procedure into chat, or when a
section of CLAUDE.md has grown into a procedure rather than a fact."* O corpo da
skill **só entra em contexto quando é usada** — material longo de referência
custa quase nada até precisar. É por isso que procedimento repetido vira skill,
e não linha nova em `CLAUDE.md`.
— https://code.claude.com/docs/en/skills.md

Os arquivos em `.claude/commands/<nome>.md` continuam funcionando e também criam
`/nome`; a doc diz que os comandos customizados **foram fundidos nas skills**, e
recomenda skills por suportarem arquivos de apoio e o controle de invocação.
— https://code.claude.com/docs/en/skills.md

## Subagentes (`.claude/agents/`)

Definidos em `.claude/agents/` (do projeto) ou `~/.claude/agents/` (pessoal),
com frontmatter obrigatório `name` e `description`; opcionais incluem `tools`,
`model`, `permissionMode`, `maxTurns` e `isolation`. Cada subagente roda **na
própria janela de contexto**, e cada invocação cria uma instância nova: *"It
doesn't see your conversation history, the skills you've already invoked, or the
files Claude has already read."*
— https://code.claude.com/docs/en/sub-agents.md

**Quando NÃO usar, pela doc:** quando a tarefa precisa de idas e vindas
frequentes, quando várias fases compartilham contexto (planejar, implementar,
testar), quando a mudança é pequena e pontual, ou quando latência importa.
**Quando usar:** saída verbosa que não precisa entrar no contexto principal,
restrição de ferramentas, e trabalho autocontido que devolve um resumo.
— https://code.claude.com/docs/en/sub-agents.md

## `CLAUDE.md` e regras por caminho

`CLAUDE.md` é lido no início de **toda** sessão. Locais, do escopo mais amplo ao
mais específico: política gerenciada da organização, `~/.claude/CLAUDE.md`,
`./CLAUDE.md` ou `./.claude/CLAUDE.md`, e `./CLAUDE.local.md`. Os arquivos do
diretório de trabalho e de todos os diretórios acima dele são **concatenados**,
não sobrescritos. Imports com `@caminho` são expandidos e carregados junto, com
profundidade máxima de quatro saltos.
— https://code.claude.com/docs/en/memory.md

Dois fatos que mudam como se escreve: a meta oficial é **menos de 200 linhas por
arquivo** (*"Longer files consume more context and reduce adherence"*), e
comentários HTML de bloco (`<!-- … -->`) são **removidos antes de o conteúdo
entrar no contexto** — servem para nota a humano sem custar token.
— https://code.claude.com/docs/en/memory.md

**O limite que mais importa:** *"Claude treats them as context, not enforced
configuration. To block an action regardless of what Claude decides, use a
PreToolUse hook instead."* Instrução em `CLAUDE.md` orienta; não garante.
— https://code.claude.com/docs/en/memory.md

Para instrução que só vale em parte do código, `.claude/rules/*.md` aceita
frontmatter `paths:` com globs, e a regra só entra em contexto quando o Claude
lê arquivo que casa com o padrão.
— https://code.claude.com/docs/en/memory.md

## Modos de permissão e plan mode

Os modos são `default` (chamado **Manual**, pergunta antes da maioria das
ações), `acceptEdits`, `plan`, `auto`, `dontAsk` e `bypassPermissions` (este
último documentado como *"Isolated containers and VMs only"*). Regras de
permissão (`allow`/`deny`/`ask`) se somam por cima: **deny bloqueia em todos os
modos**, inclusive `bypassPermissions`.
— https://code.claude.com/docs/en/permission-modes.md

Plan mode: *"Plan mode tells Claude to research and propose changes without
making them. Claude reads files, runs shell commands to explore, and writes a
plan, but does not edit your source."* Entra-se com `Shift+Tab`, prefixando um
pedido com `/plan`, ou subindo a sessão com `claude --permission-mode plan`;
também dá para fixar `defaultMode: plan` no `.claude/settings.json` do projeto.
— https://code.claude.com/docs/en/permission-modes.md

## Hooks

Hooks são configurados em `~/.claude/settings.json`, `.claude/settings.json`,
`.claude/settings.local.json`, em política gerenciada, no `hooks/hooks.json` de
um plugin, ou no frontmatter de uma skill/subagente. Entre os eventos
documentados: `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`,
`SubagentStart`, `SubagentStop`, `Stop`, `InstructionsLoaded`, `PreCompact`,
`WorktreeCreate`, `WorktreeRemove`, `SessionEnd`. Um hook `PreToolUse` pode
devolver `allow`, `deny` ou `ask`.
— https://code.claude.com/docs/en/hooks.md

**Quando usar:** é o mecanismo que a doc de memória indica para o que precisa
acontecer sempre, independentemente do que o modelo decidir — lint depois de
editar, bloqueio de comando perigoso.

## Worktrees (sessões em paralelo)

`claude --worktree <nome>` (ou `-w`) cria uma worktree isolada em
`.claude/worktrees/<nome>/`, num branch novo `worktree-<nome>`, e sobe o Claude
lá dentro. Enquanto a sessão está isolada, o Claude Code **bloqueia** edição de
arquivo do checkout principal, comando cujo diretório de trabalho caia nele, e
git redirecionado para lá (`git -C`, `--git-dir`, `GIT_DIR`). Um subagente pode
ser fixado em worktree própria com `isolation: worktree` no frontmatter.
— https://code.claude.com/docs/en/worktrees.md

**Quando usar:** *"Running each Claude Code session in its own worktree means
edits in one session never touch files in another"* — é a resposta oficial para
duas sessões editando o mesmo repositório ao mesmo tempo. A worktree é um
checkout novo: arquivo ignorado pelo git (um `.env`, por exemplo) **não está
lá**, a menos que um `.worktreeinclude` na raiz o copie.
— https://code.claude.com/docs/en/worktrees.md

## Como este arquivo se mantém

Ele é reescrito periodicamente, e o processo importa tanto quanto o conteúdo —
documentação envelhece sozinha (§0.3.2: um ponteiro para pasta descontinuada
sobreviveu em nove lugares).

1. **O índice de tudo** é `https://code.claude.com/docs/llms.txt` — a lista de
   todas as páginas da documentação, com URL de cada uma. Comece por ela para
   descobrir página nova; não confie na lembrança de quais páginas existem.
2. **O que mudou** está em `https://code.claude.com/docs/en/changelog.md`, por
   versão. É por onde se descobre feature nova e feature aposentada.
3. **Conferir um item daqui** é abrir a URL ao lado dele e reler a afirmação.
   Se a página mudou, corrija; se a página sumiu, o item vira candidato a
   remoção — e some só depois de dito, nunca em silêncio.
4. **Nada entra sem URL de `docs.anthropic.com`/`code.claude.com` ou do
   repositório oficial.** Blog, post e resposta de fórum não contam, por mais
   que pareçam oficiais. Sem fonte, não escreva: um fato a menos é barato, um
   fato falso dirigindo o comportamento não é.
5. **Regra existente não é removida nem reescrita em silêncio** — só
   acrescentada, ou marcada como candidata a remover, com o motivo. Este arquivo
   é atualizado sem pedir aprovação (é fato, não opinião), e o preço disso é ser
   visível: a mudança precisa ser um diff que alguém consiga ler.
