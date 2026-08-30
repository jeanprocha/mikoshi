# Mikoshi — G.8: A Mikoshi servidor 🖥️

> A etapa que separa as **duas frentes** que o uso revelou: (1) assistente pessoal no PC do Jean — abrir, editar, pesquisar, o dia a dia; (2) **modo trabalho** — atuar nos projetos com metodologia, engenharia e autonomia. A frente 2 sai do Windows e passa a morar numa VPS. Para o Jean continua sendo **uma Mikoshi**; o projeto é que ganha a divisão.
> **Critério de aceite:** uma atividade real e não-trivial percorre o ciclo inteiro na VPS enquanto o Jean usa o PC para outra coisa — e continua rodando se ele fechar o notebook.

**Status:** planejado 2026-08-30. A **ponte remota já foi validada de ponta a ponta neste dia** (§2) com o código que já existia — nenhuma linha nova. As etapas de execução estão em §7.

## 0. As decisões de desenho

### 0.1 Não são duas Mikoshi — é uma, com dois perfis de execução

Tentador chamar de "Mikoshi local" e "Mikoshi servidor" como dois projetos. **Recusado.** `risco.ts`, `types.ts`, `projetos.ts`, o log e o vocabulário divergiriam em meses, e seriam duas coisas parecidas para manter. É **um repositório, um `src/main`**, com um segundo ponto de entrada **sem Electron** (sem voz, sem ilha, sem palco) que sobe os mesmos serviços em modo servidor.

Para o Jean: uma Mikoshi. Para o código: uma casca a menos do outro lado.

### 0.2 O que muda de dono não é a execução — é o maestro

A ponte (`ponte/ponte-trabalho.mjs`) **sempre rodou na máquina do projeto**. O que ainda vive no Electron é quem abre a sessão, quem decide permissão e quem guarda o espelho. É por isso que fechar a Mikoshi (ou matar o processo, como já aconteceu) mata o trabalho junto.

G.8 move essa posse para o servidor. A Mikoshi local deixa de ser a **fonte** do trabalho e passa a ser a **janela** para ele.

### 0.3 A `.IA` muda de casa — decisão do Jean, 2026-08-30

Até aqui a `.IA` morava em `~/Mikoshi/projetos/<apelido>/.IA` no Windows, de propósito ([G7 §3.1](G7-MODO-TRABALHO.md)): o registro local nunca escrevia dentro do projeto. **Isso é revertido.** A `.IA` passa a viver **dentro do projeto, na VPS** — `/home/jean/projetos/<apelido>/.IA` — e só lá. Sem espelho, sem sincronia, uma verdade só.

**A favor, e é forte:** hoje o contexto (`state/session.md` + `index.md`) é lido no Windows e empurrado pelo túnel em base64 — foi justamente isso que estourou o limite de linha de comando e obrigou a mandar pedido e system prompt por stdin ([G7.6 §status](G7.6-ATIVIDADES.md)). Com a `.IA` ao lado do código, o executor **lê direto** e essa gambiarra inteira desaparece.

**O preço, registrado para ninguém se surpreender depois:**
- `git clean -fdx` apaga a `.IA`. Ela entra no **`.git/info/exclude`** (local, não versionado) e nunca no `.gitignore` — que é o arquivo que o time compartilha.
- O backup versionado que o Jean mantinha num repo privado sobre `projetos/` **deixa de existir** nesta forma. Se ele quiser backup, é decisão nova.
- **O modo trabalho passa a exigir a VPS.** `projeto-capacidade` (`host: 'local'`) fica fora do ciclo até migrar.
- As `.IA` já existentes em `~/Mikoshi/projetos/*/` viram **legado a migrar** (§7, etapa 8.1).
- A Mikoshi local perde o conhecimento offline do projeto: para responder "o que tem no dkt?" ela lê por SSH.

### 0.4 Série por padrão, paralelo quando o plano permitir — decisão do Jean, 2026-08-30

As fases de uma atividade rodam **em série, na mesma sessão remota** (`resume`), que é o que existe e o que acumula contexto do repo entre fases. A arquiteta pode marcar no `PLAN.md` quais fases são **independentes**; essas — e só essas — rodam em paralelo, **cada uma no seu `git worktree`**, porque duas sessões escrevendo na mesma árvore se atropelam.

Paralelo é etapa posterior (§7): série primeiro, porque já funciona e porque a evidência por fase é mais simples de julgar.

### 0.5 A metodologia é documento; a skill deriva dele — decisão do Jean, 2026-08-30

`metodologia.md` continua sendo a **fonte** — o processo escrito, legível, discutível. A **skill** na VPS (`.claude/skills/`) se baseia nele e é o que o executor carrega sozinho.

O ganho está no ritual: **uma vez por semana o Jean senta com a Mikoshi e evolui o processo**, atualizando o documento — e a mudança reflete nas skills que dependem daquele conhecimento. A metodologia melhora com o uso em vez de fossilizar.

## 1. A divisão

| | Mikoshi local (frente 1) | Mikoshi servidor (frente 2) |
|---|---|---|
| Onde | Windows do Jean | VPS Hostinger, Campinas |
| Casca | Electron: voz, ilha, palco, espelho | headless: sem UI, sem voz |
| Faz | assistente do dia a dia; **janela** para o trabalho | conduz atividades; dona do ciclo de vida |
| Some se | o PC dorme | a VPS cai |
| Guarda | conversa, memória pessoal, log | projetos, `.IA`, atividades, backlog |

## 2. O que já foi provado (2026-08-30)

Antes de qualquer código novo, a ponte remota foi validada contra a VPS recém-provisionada:

| Medida | Valor |
|---|---|
| `trabalho-iniciado` com `host: mikoshi` | ✅ a sessão subiu na VPS |
| Espelho em tempo real | ✅ 11 itens, saída real das ferramentas |
| `risco.ts` filtrando ação por ação pelo túnel | ✅ (achou um falso positivo, §2.1) |
| **`--resume` remoto entre turnos** | ✅ `retomando: true` — a VPS lembrava do turno de 2 h antes |
| Turno completo | 20,5 s · `success` · `code: 0` |

O `--resume` funcionando remotamente é a descoberta que mais muda o plano: **a Fase A é menor do que parecia**, porque a continuidade de sessão já existe.

### 2.1 O falso positivo, e o que ele ensinou

`git -C <pasta> log` caía como irreversível — a regra `GIT_LEITURA` exigia o subcomando colado no `git`. Resultado: **a sessão congelou os 10 minutos inteiros do timeout** por causa de um comando de leitura, numa pasta vazia. Corrigido em `risco.ts` no mesmo dia.

Duas lições que mudam prioridade:

1. O classificador foi escrito para **Windows/PowerShell** e agora encara **bash/Linux**. `git -C` é a primeira instância; vão aparecer mais, e cada uma custa 10 minutos.
2. **Uma classificação errada congela a sessão.** Com `n` atividades autônomas, isso deixa de ser incômodo e vira o modelo de autonomia falhando por inteiro. O **contrato de permissão (§5) é pré-requisito prático**, não refinamento posterior.

## 3. O ciclo de uma atividade

O ciclo já existe desde a [G.7.6](G7.6-ATIVIDADES.md) e não é reinventado aqui. O que G.8 muda é **onde ele mora** e **quatro buracos**.

```
conversa ──"vamos fazer X no projeto Y"──► SPEC.md ──► pasta da atividade criada
   └─ análise leve: só pergunta o que falta entender. Claro o objetivo? não pergunta nada.

SPEC.md ──► discovery ──► PLAN.md ──► ok do Jean ──► execução (fases) ──► code-review
   └─ achar onde mexer,        └─ fases, teste por fase,        └─ achados: o que precisa
      contexto, riscos,           critérios de aceite               vira sub-atividade
      o que verificar                                               vinculada; o resto,
                                                                    documentado

code-review tudo PASS ──► documenta na pasta ──► status finalizada ──► move para backlog/
```

| # | Buraco | Hoje | G.8 |
|---|---|---|---|
| 1 | Artefatos | **um** `.md` com tudo | **pasta** com `SPEC.md`, `PLAN.md`, prints, rascunho — a Mikoshi tem autonomia de como documentar dentro dela |
| 2 | Teste e aceite | fase "com entrega verificável" | `PLAN.md` **obrigado** a listar teste por fase, teste final e critérios de aceite |
| 3 | Achado do review | vira fase extra ou nota | vira **sub-atividade vinculada**, que percorre o ciclo inteiro |
| 4 | Fim de vida | congela no lugar | `status: finalizada` **move** a pasta para `backlog/` |

## 4. Onde as coisas moram (VPS)

```
/home/jean/
  projetos/<apelido>/          o clone de verdade
    .IA/                       a verdade sobre o projeto (§0.3) — no .git/info/exclude
      atividades/              o RESUMO durável de cada atividade
  atividades/<pasta>/          atividade EM CURSO — a mesa de trabalho
    SPEC.md  PLAN.md  prints/  ...
  backlog/<pasta>/             atividade finalizada — o arquivo morto
```

**Por que dois lugares para o histórico:** a pasta da atividade é **material de trabalho** (rascunho, prints, tentativas) e arquiva no `backlog/`. A `.IA/atividades/` guarda o **resumo durável** — o que o projeto precisa lembrar daqui a um ano. Uma é a mesa, a outra é o arquivo da empresa.

**Nome da pasta:** `<projeto>-<AAAA-MM-DD>-<objetivo-em-slug>` — ex.: `dkt-2026-08-30-corrige-login-expirado`. Precisa se identificar sozinha dentro do `backlog/`, onde as pastas de todos os projetos convivem.

## 5. O contrato de permissão — a decisão ainda aberta

**Este é o gargalo, e §2.1 mostrou por quê.** Hoje toda ação irreversível vira cartão no chat e **trava a sessão até 10 minutos**. Com a Mikoshi servidor tocando 1, 2, `n` atividades sozinhas, ou ela interrompe o Jean o dia inteiro, ou a fila congela.

Autonomia real exige **política definida antes da atividade**, não pergunta durante: o que é pré-aprovado neste projeto, o que espera o Jean, o que ela nunca faz. Isso é um **contrato por atividade/projeto** — e é o coração do modo trabalho, não um detalhe de implementação.

**Ainda não decidido.** É a próxima conversa, antes da etapa 8.3.

## 6. Fase A e Fase B

**Fase A — a sessão que sobrevive ao PC fechar.** A ponte deixa de morrer com o app: roda sob `tmux`/`systemd` na VPS, escreve o próprio fluxo de eventos num arquivo lá, e a Mikoshi local conecta e faz *tail*. Fechou o notebook? A atividade continua. Reabriu? O espelho se reconstrói do arquivo — o que de quebra conserta a limitação atual de o espelho ser um buffer em memória que morre no reinício.

**Fase B — a Mikoshi servidor de fato.** Daemon próprio, fila de atividades, contrato de permissão, `n` atividades em paralelo.

Fase A não é jogada fora: é pré-requisito de B. Sem ela, a ponte seria reescrita duas vezes.

## 7. Etapas

| # | Etapa | Entrega verificável |
|---|---|---|
| 8.1 | **Migração da `.IA`** para dentro dos projetos na VPS + `.git/info/exclude`; remover a injeção base64 do contexto pelo túnel | `dkt` clonado na VPS com `.IA` dentro; uma sessão de trabalho lê o `session.md` **sem** o túnel injetar nada |
| 8.2 | **Pasta de atividade** (`atividades/` → `backlog/`), nome padronizado, `SPEC.md`/`PLAN.md` como arquivos; `PLAN.md` obrigado a ter teste por fase e critérios de aceite | uma atividade de 1 fase nasce em `atividades/`, e ao concluir aparece em `backlog/` com o nome no padrão |
| 8.3 | **Contrato de permissão** (§5) — depende da decisão ainda aberta | uma atividade com ação irreversível pré-aprovada roda sem travar; uma fora do contrato espera o Jean |
| 8.4 | **Fase A** — sessão destacável sob tmux + fluxo de eventos em arquivo + `tail` pela Mikoshi local | fechar o app no meio de uma fase; reabrir; o espelho recompõe e a fase terminou sozinha |
| 8.5 | **Sub-atividade vinculada** a partir do code-review | um achado do review vira atividade nova que sabe de quem veio |
| 8.6 | **Skill da metodologia** na VPS derivada do `metodologia.md` + o ritual semanal de evolução | editar o `metodologia.md`, regerar, e a mudança aparecer no comportamento do executor |
| 8.7 | **Fase B** — daemon, fila, paralelo por worktree quando o plano permitir | duas fases independentes rodando ao mesmo tempo sem se atropelar |
| 8.8 | **Aceite** — uma atividade real no `dkt`, do SPEC ao backlog, com o Jean usando o PC para outra coisa | o relato aqui, com custo e o que quebrou |

Ordem pensada para cada etapa deixar a seguinte testável. 8.3 é a que trava o resto se for adiada.

## 8. Fora de escopo (de propósito)

- **Reescrever o ciclo da G.7.6.** Ele está certo; muda de casa e ganha quatro artefatos.
- **Backup da `.IA`.** O repo privado sobre `projetos/` deixa de servir (§0.3). Se o Jean quiser backup, é decisão nova — não inventada aqui.
- **Projetos locais no modo trabalho.** `host: 'local'` fica fora do ciclo G.8 até migrar para a VPS.
- **Alta disponibilidade.** A VPS cai, o modo trabalho para. Uma máquina, sem réplica.
