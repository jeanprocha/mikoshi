# Mikoshi — Plano do que falta

> Consolidação, em 2026-08-22, de tudo que o [PLANEJAMENTO.md](PLANEJAMENTO.md) previu e ainda não existe — mais o que a visão "Jarvis" acrescentou. Fonte da verdade para "o que vem depois".

**Base:** Fases 0, 1 e 3 (núcleo) concluídas; Fase 2 sem computer use; Fase 4 não iniciada.

---

## 1. Estado consolidado

| Item do planejamento | Status | Evidência |
|---|---|---|
| Chat por texto + confirmação (Fase 0) | ✅ | aceite validado pelo Jean |
| Ouvir e falar em PT-BR (Fase 1) | ✅ | Whisper turbo na GPU ~205 ms; Kokoro/Dora 46–91 ms |
| Wake word "Mikoshi" (Fase 1) | ✅ | escuta contínua + Whisper, validada 2/2, sem falso despertar |
| Latência "~2 s" (Fase 1) | ✅ com ressalva | medido em uso real: **2,4–2,6 s** em perguntas simples; 4,8 s no 1º turno da sessão; 9–25 s quando usa ferramentas (esperado) |
| Ver a tela (Fase 2) | ✅ | sentido `ver_a_tela`, usado por ela sozinha |
| Camada de segurança §7 (Fase 2) | ✅ | reversibilidade + backup 7 dias + log auditável + regra anti-injection; 47 testes |
| Computer use — mouse/teclado (Fase 2) | 🟡 | implementado e testado (bloco E); falta uso real numa tarefa do Jean |
| Botão de pânico global (§7) | ✅ | Ctrl+Alt+P, verificado ao vivo (log `panico`+`interrupt`) |
| Memória de longo prazo (Fase 3) | ✅ | perfil/diário/procedimentos em markdown; `lembrar`/`esquecer` validados no log |
| Sessão persistente (Fase 3) | ✅ | retoma no mesmo dia; botão "nova conversa" |
| Procedimentos / skills v1 (Fase 3) | 🟡 | ferramenta pronta; **falta o Jean ensinar uma tarefa e ela repetir dias depois** (critério da fase) |
| Ferramentas MCP criadas por ela (Fase 3 / §6) | 🟡 | mecanismo pronto e testado ao vivo (bloco F); falta ela criar uma de verdade |
| Memória reflexiva ao fim de tarefas (§6) | 🟡 | ela grava proativamente via ferramenta; não há passo de "reflexão" ao fim do dia |
| HUD polido, overlay, tray (Fase 4) | ⬜ | UI atual é funcional, não é HUD |
| Início automático com o Windows (Fase 4) | ✅ | atalho na pasta Inicializar, ligado a pedido do Jean e verificado ao vivo |
| Modo proativo — avisos, lembretes (Fase 4) | 🟡 | lembretes prontos e ela fala sozinha; falta o laço do Gmail |
| Instalador (Fase 4) | ⬜ | empacotar Electron + sidecar Python é o ponto espinhoso |
| Orçamento mensal com alerta (§8) | ⬜ | UI mostra só custo da sessão |
| Haiku para microtarefas (§3/§8) | ⬜ | nada usa Haiku ainda; entra com o modo proativo |
| Integrações (visão Jarvis): Spotify, Gmail | ⬜ | bloqueadas em contas externas (Jean precisa criar) |
| Claude Code em projetos (visão Jarvis) | ✅ | `trabalhar_no_projeto`, testado ao vivo (bloco C) |
| WhatsApp (visão Jarvis) | ⬜ | computer use já existe; falta testar o fluxo do WhatsApp Desktop |
| Electron vs Tauri (§11) | ⏸ | revisitar se RAM incomodar |

## 2. Blocos de trabalho

Tamanhos: **P** = horas · **M** = 1–2 sessões · **G** = várias sessões. "Inicia" = quem precisa agir primeiro.

### A. Sempre ligada — ✅ implementado (2026-08-22)
O atrito de hoje: o Jean precisou de ajuda só para subir o app. Memória, escuta contínua e sessão persistente só valem com ela de pé.
1. ✅ Atalho "Mikoshi.lnk" na área de trabalho real (`scripts/criar-atalho.ps1`, consulta `[Environment]::GetFolderPath` — não chuta o caminho do OneDrive), rodando `scripts/iniciar-mikoshi.vbs` (janela oculta, `npm run start` — testado de ponta a ponta com o sidecar subindo).
2. ✅ Iniciar junto com o Windows: **ligado a pedido do Jean (2026-08-22)**. Implementado como atalho na pasta Inicializar (não chave de registro — `app.setLoginItemSettings` nomearia a entrada como "electron.app.Electron" no Gerenciador de Tarefas do Jean; o atalho aparece como "Mikoshi" e ele pode apagar à mão). Verificado: matei tudo, disparei o atalho, o app subiu sozinho e nenhuma janela de terminal ficou visível.
3. ✅ Bandeja: ícone com menu (Mostrar / Mudo / Sair); fechar a janela (X) esconde em vez de encerrar — verificado externamente (processo sobrevive ao fechamento, janela some).
4. ✅ **Botão de pânico global** (Ctrl+Alt+P): interrompe o agente, cala a voz, cancela gravação em andamento — verificado ao vivo (log mostra `panico` + `interrupt`). Fecha a pendência de segurança do §7.
**Pronto quando:** o Jean liga o PC e a Mikoshi está ouvindo, sem abrir nada. ✅ **Atingido.**

### B. Spotify — **P/M** · inicia: Jean (criar app no dashboard de dev do Spotify) → eu
Primeira integração externa por API oficial; estabelece o padrão de OAuth (PKCE, token guardado local) que o Gmail reutiliza.
- Ferramentas: tocar/pausar/próxima/anterior, buscar e tocar música/artista/playlist, o que está tocando, volume.
- Permissão: controlar reprodução é reversível → passa direto; nada aqui é permanente.
**Pronto quando:** "Mikoshi, toca tal música" funciona por voz.

### C. Claude Code em projetos — ✅ implementado (2026-08-22)
Pedido explícito da visão Jarvis ("executa instruções no Claude Code dentro de projeto tal"). A Mikoshi *é* o Claude Code — ganhou a ferramenta `trabalhar_no_projeto(pasta, pedido)`, que abre uma sessão isolada do SDK com `cwd` no projeto.
- ✅ Mesmas regras de permissão da conversa principal (reutiliza `risco.ts`): reversível passa com backup, irreversível vira cartão de confirmação — **na mesma janela**, via uma central de confirmações compartilhada nova (`confirmacoes.ts`) que também foi usada para simplificar o agente principal.
- ✅ Projetos conhecidos ficam na memória (`perfil.md`) com apelido → caminho — instruído no system prompt; se o apelido for desconhecido, ela pergunta em vez de chutar.
- ✅ Testado ao vivo contra a API real (não só typecheck), em 3 cenários: tarefa reversível (criou arquivo, sem pedir confirmação), tarefa que exige confirmação (`git push`, pediu o cartão, aprovação simulada resolveu via a central compartilhada, e ela reportou o erro real do git de volta), e pasta inexistente (rejeitada antes de gastar API).
**Pronto quando:** "Mikoshi, no projeto X, roda os testes e me diz o que quebrou" funciona.

### D. Gmail + modo proativo — 🟡 lembretes prontos; Gmail bloqueado em conta do Jean
1. ⬜ Ferramentas de e-mail: buscar, ler, resumir; rascunhar resposta (**enviar = irreversível → confirmação**). Depende do Jean criar o projeto no Google Cloud com OAuth.
2. ⬜ Laço de fundo do Gmail: checa a caixa a cada N min, filtra com **Haiku** (centavos/dia) pelas regras que o Jean ensinar (guardadas na memória), e avisa por voz.
3. ✅ **Lembretes** (2026-08-22): `criar_lembrete` / `listar_lembretes` / `cancelar_lembrete`, persistidos em `~/Mikoshi/lembretes.json`. Na hora marcada ela **fala sozinha** e traz a janela para frente — primeira vez que a Mikoshi procura o Jean em vez de só responder. Lembrete que vence com o app fechado dispara assim que ele volta (melhor atrasado que perdido silenciosamente). 16 testes, incluindo persistência entre reinícios e arquivo corrompido não derrubando o app.
**Pronto quando:** chega um e-mail importante e ela fala sozinha. É o salto de "chat que responde" para "assistente que procura você". → **Metade do salto já existe** (ela fala sozinha na hora do lembrete); falta a fonte externa (Gmail).

### E. Computer use — 🟡 implementado (2026-08-22), falta uso real
Mouse e teclado via `nut.js` (fork comunitario `@nut-tree-fork/nut-js` — o pacote original virou privado) + laço "ver_a_tela → ação → ver_a_tela".
- ✅ **Consentimento por TAREFA, não por pixel:** a primeira ação exige `controlar_o_pc`, que abre um cartão descrevendo o que ela pretende fazer; aprovado, libera uma sessão de 5 min / 60 ações. Um cartão por clique tornaria o recurso inutilizável e levaria o Jean a aprovar no automático — o que corrói o valor de perguntar. Em troca: sessão expira sozinha, toda ação vai ao log, indicador visível enquanto controla, e Ctrl+Alt+P encerra na hora.
- ✅ **Furo de segurança encontrado e fechado antes de escrever o primeiro clique:** o classificador liberava qualquer `mcp__mikoshi__*` por prefixo — regra escrita quando todas as ferramentas dela eram sentidos de leitura. Mouse e teclado teriam entrado como "livre" sem nenhuma confirmação. Agora a lista é explícita, e qualquer ferramenta `mcp__` não nomeada (inclusive as que ela mesma criar) cai como irreversível.
- ✅ **Credenciais recusadas** (chaves de API, tokens, chave privada, cartão, "senha: ...") mesmo com sessão aberta — não é adivinhar em que campo ela está, é garantir que credencial nunca saia dela para o teclado.
- ✅ 25 testes cobrindo o gate de sessão, a recusa de credenciais, negativa respeitada, pânico encerrando sessão, fail-closed do classificador e o registro em auditoria; mais um teste ao vivo que moveu o cursor de verdade pelo caminho autorizado completo e o devolveu ao lugar.
- ⬜ Falta o uso real do Jean numa tarefa de verdade (é o critério da fase), e o WhatsApp Desktop.
**Pronto quando:** critério da Fase 2 — "abre minha planilha e soma a coluna B".

### F. Auto-evolução — 🟡 etapa 3.4 implementada (2026-08-22); reflexão diária pendente
Etapa 3.4: pasta `~/Mikoshi/ferramentas/<nome>/servidor.mjs` (JS puro, sem build); registro automático a cada nova sessão (boot ou "nova conversa" — não precisa fechar o app); fail-closed (ferramenta nova pede confirmação até o Jean confiar nela).
- ✅ **Achado testando de verdade, não só no papel:** a convenção original (o arquivo importando `createSdkMcpServer`/`zod` diretamente) falharia **sempre** — `~/Mikoshi/ferramentas/` fica fora do projeto, sem `node_modules` na ancestralidade, e Node não resolve pacotes de terceiros de lá. Corrigido com padrão de fábrica: o arquivo exporta uma função que recebe `{ createSdkMcpServer, tool, z }` já prontos, injetados por quem carrega — sem importar nada de terceiros. Módulos nativos do Node (fs, path...) continuam livres.
- ✅ Fail-closed confirmado na prática: uma ferramenta custom (`mcp__<nome>__*`) não bate no prefixo `mcp__mikoshi__` do classificador, cai no "não sei avaliar" → sempre pede confirmação, sem precisar de código extra para isso.
- ✅ Testado ao vivo contra a API real: ferramenta de exemplo (somar dois números) carregada, chamada, aprovada e executada corretamente end-to-end; arquivo com sintaxe inválida e pasta sem `servidor.mjs` tratados sem derrubar nada.
- ⬜ Reflexão ao fim do dia (§6 item 3): ao fechar a última sessão do dia, um passo barato (Haiku) resume o diário e sugere promoções perfil/procedimento. Não implementado — depende do modo proativo (bloco D) para ter um "fim do dia" para disparar.
**Pronto quando:** ela cria uma ferramenta que funciona na sessão seguinte. ✅ Mecanismo pronto — falta ela criar uma de verdade, a pedido do Jean, em uso real.

### G. Alma — HUD, instalador, custo — **G** · inicia: eu (decisões pontuais do Jean)
1. 🟡 HUD: overlay compacto sempre visível, animação de voz (nível do mic / fala), tema. **Implementado em 2026-08-22** (etapas 4.2–4.5 completas, 4.6/4.7 parciais) — ver [`G1-HUD.md`](G1-HUD.md) §9. Janela transparente sempre no topo, direção visual F · Nebulosa (vórtice de fumaça com rotação diferencial), anéis com dado real (orçamento, sentidos, modelo, escuta contínua), clique atravessando com hotspot para arrastar/abrir o console. 21 testes unitários da máquina de estados. **Falta a confirmação visual do Jean** — não consegui tirar uma screenshot da tela para conferir (monitor apagado no momento); app rodando, pronto para ele olhar.
2. Instalador: empacotar Electron + sidecar Python (venv e modelos). **Plano em [`G2-INSTALADOR.md`](G2-INSTALADOR.md)** (2026-08-23), sobre dois spikes medidos: a config atual empacota o venv de 7 GB dentro do asar (com allowlist cai para 664 MB); o **Smart App Control do Jean bloqueia** o exe editado pelo electron-builder, mas aceita o exe com bytes originais (`signAndEditExecutable: false`, testado); o Agent SDK (agora binário nativo `claude.exe`) falha de dentro do asar e exige `pathToClaudeCodeExecutable`; o sidecar degrada com elegância sem venv. Direção: zip + script (não `.exe`), voz provisionada no primeiro uso com Python da PSF, e um spike de `kokoro-onnx` que pode tirar o torch (−2,7 GB).
3. ✅ **Orçamento mensal** (2026-08-22): soma o gasto real do mês pelos logs, separa uso real de teste e por modelo, avisa por voz aos 80% e **trava o roteador no Haiku aos 90%** até o mês virar (decisão do Jean — mais estrito que só avisar). Limite padrão US$ 20, ajustável por voz (`consultar_gastos`/`definir_orcamento_mensal`) ou clicando no chip do cabeçalho. Detalhes, decisões e bugs encontrados testando em [`G3-ORCAMENTO.md`](G3-ORCAMENTO.md) — inclui um achado sério: a primeira versão do agregador perdia 41 de 148 turnos de agosto (contava US$ 2,94 em vez de ~US$ 6,6), corrigido antes de reportar como pronto.
4. Decisão Electron vs Tauri só se a RAM incomodar (§11).
**Pronto quando:** critério da Fase 4 — "usar todo dia sem abrir o VS Code".

### H. Pendências que dependem do Jean
- **Ensinar um procedimento real** e, dias depois, pedir para repetir — fecha a Fase 3.
- Contas: app no dashboard do Spotify (B); projeto Google Cloud com OAuth para Gmail (D).
- ~~Ok para iniciar com o Windows (A.2)~~ — dado em 2026-08-22, já ligado.

## 3. Ordem proposta

```
A (sempre ligada, pânico)  →  B (Spotify)  →  C (Claude Code em projetos)
   →  D (Gmail + proativo)  →  E (computer use → WhatsApp)  →  F (auto-evolução)  →  G (HUD, instalador, custo)
```

Por quê nessa ordem: A remove o atrito que hoje impede uso diário; B e C são vitórias rápidas que já mudam o dia a dia e preparam o OAuth; D é o salto qualitativo (proatividade); E é o maior risco e merece vir quando a camada de permissão já estiver batida em uso real; F e G polimento e evolução sobre uma base estável.

Ajuste fino na ordem que combinamos em 2026-08-21: o item "sempre ligada" subiu da Fase 4 para o topo por causa do atrito de subir o app.

## 4. Riscos transversais

| Risco | Onde morde | Mitigação |
|---|---|---|
| Custo 24/7 | D (laço proativo) | Haiku no filtro, intervalo configurável, orçamento com alerta (G.3) |
| Dano por automação | E | classificador + supervisão + bloqueio de campos sensíveis; WhatsApp só com confirmação por envio |
| Empacotar o sidecar Python | G.2 | pesquisar antes (embutir venv vs. instalador separado); até lá, atalho de um clique (A) resolve o uso diário |
| Memória crescendo ruidosa | F / uso | reflexão diária + "esquecer" + arquivos editáveis; Graphiti fica de reserva |
| Prompt injection via e-mail/tela | D, E | conteúdo marcado como observado (já feito para áudio/tela) — estender a e-mails |

## 5. Fora deste plano
LLM local como cérebro (decidido contra, §3); API não-oficial do WhatsApp (risco de ban); grafo de conhecimento (só se a memória simples engasgar).
