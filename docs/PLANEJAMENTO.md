# Mikoshi — Documento de Planejamento

> Assistente de IA pessoal para desktop Windows, no espírito do Jarvis (Homem de Ferro).
> Nome inspirado na "rede Mikoshi" de Ghost in the Shell / Cyberpunk 2077.

**Autor:** Jean · **Data:** 2026-08-20 · **Status:** Planejamento (v1)

---

## 1. Visão

Um assistente sempre disponível no Windows que:

- **Ouve e fala em português brasileiro** — ativado por wake word ("Mikoshi").
- **Controla o computador** — abre programas, mexe em arquivos, automatiza qualquer aplicação.
- **Vê a tela** — entende o contexto do que você está fazendo.
- **Conversa e raciocina** — responde perguntas, pesquisa na web, tem memória de longo prazo.
- **Evolui a si mesma** — cria suas próprias ferramentas e habilidades quando encontra algo que não sabe fazer.

## 2. É viável? (avaliação honesta)

**Sim, é viável hoje** — e o ponto-chave é que **não precisamos construir a inteligência, só o corpo**. A parte difícil de um "Jarvis" (raciocínio, planejamento, uso de ferramentas, escrever código) já existe pronta na forma de modelos Claude via API. O que construímos é a casca: interface, voz, captura de tela e a ponte com o Windows.

| Capacidade | Dificuldade | Por quê |
|---|---|---|
| Chat inteligente + web + memória | 🟢 Fácil | API do Claude resolve; memória é arquivo/banco local |
| Voz PT-BR (ouvir/falar) | 🟢 Fácil/Média | Whisper (STT) e vozes neurais Azure/Edge (TTS) são excelentes em PT-BR |
| Wake word "Mikoshi" | 🟡 Média | Porcupine permite treinar palavra customizada |
| Controlar o PC (arquivos, apps, shell) | 🟢 Fácil | O Claude Agent SDK já traz bash, leitura/escrita de arquivos, etc. |
| Controlar **qualquer** aplicação via tela (computer use) | 🟡 Média | Claude tem suporte nativo a computer use (screenshot → clique/digitação), mas é mais lento e requer supervisão |
| Auto-evolução (criar as próprias ferramentas) | 🟡 Média | O agente escreve novas *skills*/ferramentas em disco e passa a usá-las — o Agent SDK foi desenhado para isso |
| Latência de voz "estilo filme" (resposta instantânea) | 🔴 Difícil | Raciocínio profundo leva segundos; mitigamos com respostas em streaming e fala antecipada |

**Limitações reais a aceitar:**
- Não será instantâneo como no filme — perguntas complexas levam segundos (streaming de voz disfarça bem isso).
- Precisa de internet (a inteligência vem da nuvem).
- Custo por uso (ver §8).
- Um agente com controle total do PC exige **camada de segurança** (ver §7) — esse é o maior risco do projeto, não a tecnologia.

## 3. Decisão central: o "cérebro"

Você mencionou o Claude (Cowork). Para um app próprio, o caminho correto é a **API da Anthropic**, e existe uma opção que muda o jogo:

### Recomendação: **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`)

É o Claude Code empacotado como biblioteca. Em vez de construirmos do zero o loop de agente (decidir → usar ferramenta → observar → repetir), o SDK já entrega:

- **Ferramentas prontas**: executar comandos (bash/PowerShell), ler/editar/escrever arquivos, buscar na web, grep/glob.
- **Loop de agente completo** com gerenciamento de contexto para tarefas longas.
- **Sistema de permissões e hooks** — essencial para segurança.
- **MCP (Model Context Protocol)** — plugar ferramentas novas (inclusive as que a própria Mikoshi criar).
- **Subagentes** — delegar tarefas paralelas.
- **Sessões persistentes** — base para memória.

Ou seja: **a Mikoshi é, na essência, um "Claude Code com rosto, voz e olhos"**. Isso reduz o projeto de "construir um agente de IA" para "construir uma interface multimodal em cima de um agente pronto".

**Modelo:** `claude-opus-5` para raciocínio/tarefas (o Agent SDK gerencia isso), com possibilidade de usar modelos menores (Haiku) para tarefas rápidas como decidir se uma fala foi endereçada à Mikoshi.

**Alternativas descartadas:**
- *API crua + loop manual* — reinventar o que o Agent SDK já faz. Só valeria se precisássemos de controle total do loop.
- *LLM local (sua GPU)* — modelos abertos ainda ficam muito atrás em uso de ferramentas e raciocínio agêntico. **Mas a GPU não fica ociosa**: usaremos ela para o Whisper (voz→texto) local, que fica rápido, grátis e privado.

## 4. Stack de tecnologia recomendada

| Camada | Escolha | Justificativa |
|---|---|---|
| **Linguagem** | TypeScript | O Agent SDK é nativo em TS; um único ecossistema para UI + agente |
| **Shell desktop** | **Electron** | UI bonita com tecnologias web; integra Node (Agent SDK) no mesmo processo; tray, atalhos globais, overlay transparente estilo HUD |
| **UI** | React + Tailwind | Produtividade e liberdade visual para o HUD "sci-fi" |
| **Cérebro** | Claude Agent SDK (`claude-sonnet-5` padrão; `claude-opus-5` via `MIKOSHI_MODEL`) | Ver §3 e §8 (decisão 2026-08-21) |
| **STT (ouvir)** | `faster-whisper` local na sua GPU NVIDIA (modelo `large-v3-turbo`) | PT-BR excelente, grátis, privado, ~205 ms por fala com CUDA. Roda como sidecar Python |
| **Wake word** | ~~Picovoice Porcupine~~ → escuta contínua + Whisper local (2026-08-21) | A Picovoice passou a exigir e-mail corporativo; o Whisper já na GPU reconhece "Mikoshi" no início da frase, sem conta nem custo (`FASE-1.md` §10) |
| **TTS (falar)** | ~~Azure / edge-tts~~ → **Kokoro `pf_dora`** local na GPU (decisão 2026-08-21) | O edge-tts custava ~1,2 s de rede por frase; Kokoro fala em 46–91 ms, offline, e foi a voz que o Jean escolheu entre 20 (`FASE-1.md` §2.1). Fala por sentença, em streaming |
| **Visão de tela** | Captura nativa (API do Electron / `desktopCapturer`) → visão do Claude | Screenshot vira imagem no contexto do modelo |
| **Computer use** | Ferramenta `computer_use` do Claude + `nut.js` para executar mouse/teclado | Controle de qualquer aplicação, mesmo sem API |
| **Memória** | ~~SQLite +~~ arquivos markdown em `~/Mikoshi/memoria/` (perfil, diário, procedimentos) | Simples, inspecionável, o próprio agente lê/escreve. SQLite descartado (2026-08-21): desnecessário para o volume |
| **Auto-evolução** | Pasta `skills/` + servidores MCP gerados pela própria Mikoshi | Ver §6 |

**Alternativa ao Electron:** Tauri (mais leve, ~10MB vs ~150MB), mas exigiria rodar o Agent SDK como processo Node separado. Para a v1, Electron simplifica muito; dá para migrar depois se o peso incomodar.

## 5. Arquitetura

```
┌────────────────────────── MIKOSHI (Electron) ──────────────────────────┐
│                                                                        │
│  ┌─────────────┐    ┌──────────────────────────────────────────────┐   │
│  │  UI / HUD   │    │              NÚCLEO (Node/TS)                │   │
│  │  React      │◄──►│                                              │   │
│  │  - chat     │    │  Claude Agent SDK (loop de agente)           │   │
│  │  - status   │    │   ├─ ferramentas nativas (shell, arquivos,   │   │
│  │  - ondas de │    │   │   web, computer-use)                     │   │
│  │    voz      │    │   ├─ MCP: ferramentas da Mikoshi             │   │
│  │  - overlay  │    │   │   (skills/ criadas por ela mesma)        │   │
│  └─────────────┘    │   ├─ permissões/hooks (segurança §7)         │   │
│                     │   └─ memória (arquivos markdown)             │   │
│  ┌─────────────┐    └───────────────┬──────────────────────────────┘   │
│  │ PIPELINE DE │                    │                                  │
│  │ VOZ         │                    ▼                                  │
│  │ Whisper+VAD │         ┌──────────────────┐                          │
│  │ (wake word) │         │  PONTE WINDOWS   │                          │
│  │ faster-     │         │  PowerShell,     │                          │
│  │ whisper     │         │  nut.js (mouse/  │                          │
│  │ (GPU, STT)  │         │  teclado),       │                          │
│  │ Kokoro TTS  │         │  captura de tela │                          │
│  └─────────────┘         └──────────────────┘                          │
└────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼  (única dependência externa)
                 API Anthropic (claude-sonnet-5 / opus-5)
```

**Fluxo de voz:** a escuta contínua detecta fala → Whisper transcreve (GPU) → se a frase começa com "Mikoshi", vira pedido → texto entra no Agent SDK → resposta em streaming → Kokoro fala sentença a sentença enquanto o resto ainda gera. (Ctrl+Espaço continua como atalho explícito.)

## 6. Auto-evolução (o diferencial)

A ideia da Mikoshi criar as próprias funcionalidades é exatamente o modelo de **skills + MCP**:

1. **Skills**: pasta `skills/` com instruções em markdown + scripts. Quando a Mikoshi aprende a fazer algo novo (ex.: "controlar o Spotify"), ela **escreve uma skill** documentando o procedimento e o código auxiliar. Nas próximas vezes, carrega e executa direto.
2. **Ferramentas MCP**: para capacidades que precisam de código permanente (ex.: integração com uma API), a Mikoshi escreve um pequeno servidor MCP em TS, testa, e ele é registrado no seu próprio SDK — na próxima sessão a ferramenta existe nativamente.
3. **Memória reflexiva**: ao fim de tarefas relevantes, o agente grava o que aprendeu (preferências suas, procedimentos, erros a evitar) em `memoria/`.

Isso é auto-evolução real e verificável — sem depender de retreinar modelo nenhum. O modelo (a inteligência) é fixo; o que evolui é o **corpo de ferramentas e conhecimento** da Mikoshi.

## 7. Segurança (o risco nº 1 do projeto)

Um agente com voz, tela e shell no seu PC pessoal pode causar dano real (deletar arquivos, enviar coisas, gastar dinheiro). Mitigações obrigatórias desde a v1:

- **Níveis de autonomia**: leitura livre; escrita/execução em pastas do projeto livre; ações destrutivas ou externas (deletar, enviar e-mail, comprar) exigem **confirmação por voz ou clique**.
- **Hooks de permissão do Agent SDK**: interceptar toda chamada de ferramenta e classificar o risco antes de executar.
- **Log auditável**: toda ação registrada em `logs/` — "o que a Mikoshi fez enquanto eu não olhava".
- **Botão de pânico**: atalho global que mata qualquer execução em andamento.
- **Prompt injection**: conteúdo de tela e páginas web é *dado*, não instrução — regra explícita no system prompt + confirmação para ações sensíveis originadas de conteúdo externo.

## 8. Custos estimados

| Item | Custo |
|---|---|
| API Claude | **Decisão 2026-08-21 — mix de modelos:** padrão `claude-sonnet-5` (US$ 3/15 por 1M tokens; promocional US$ 2/10 até 31/08/2026) — ~40% do custo do Opus e mais rápido no primeiro token. `claude-opus-5` (US$ 5/25) disponível via `MIKOSHI_MODEL` para tarefas pesadas. `claude-haiku-4-5` (US$ 1/5) reservado para microtarefas futuras (ex.: filtro do modo proativo). Prompt caching já ativo pelo SDK |
| STT (faster-whisper local) | R$ 0 (sua GPU) |
| Wake word (escuta contínua + Whisper local) | R$ 0 (sua GPU; ~200 ms por frase dita perto do microfone) |
| TTS (Kokoro local) | R$ 0 (sua GPU) |
| **Total típico** | **~US$ 15–60/mês**, dominado pela API |

Controles: prompt caching (o Agent SDK já usa), Haiku para microtarefas, orçamento mensal com alerta na própria UI.

## 9. Roadmap

> Estado atualizado em 2026-08-22. Detalhes por fase em `FASE-0.md`, `FASE-1.md` e `FASE-3.md`. **Tudo que falta, consolidado e ordenado: [`PLANO-RESTANTE.md`](PLANO-RESTANTE.md).**

### Fase 0 — Fundação ✅ concluída (2026-08-21)
Esqueleto Electron + React, integração do Agent SDK, janela de chat por texto. **Critério: conversar com a Mikoshi por texto e ela executar comandos e mexer em arquivos com confirmação.** → Roteiro de aceite completo, validado pelo Jean.

### Fase 1 — Voz 🎙️ ✅ concluída (2026-08-22)
faster-whisper (GPU) + TTS com streaming + wake word "Mikoshi" + push-to-talk como alternativa. **Critério: "Mikoshi, que horas são?" → resposta falada em ~2s.**
✅ Ouvir e falar no uso real (STT ~205 ms, TTS Kokoro/Dora 46–91 ms por sentença). ✅ Wake word via Whisper local, validada pelo Jean. ✅ Latência medida em uso real (`latencia-voz` no log): **2,4–2,6 s** do fim da fala ao início da resposta em perguntas simples — ~0,5 s acima da meta, aceito; 4,8 s no primeiro turno da sessão; 9–25 s quando a resposta usa ferramentas (esperado, §2).

### Fase 2 — Corpo 🖥️ — 🟡 antecipada em parte, falta computer use
Captura de tela sob demanda, computer use com nut.js, camada de segurança completa (§7). **Critério: "Mikoshi, abre minha planilha e soma a coluna B" funcionando.**
✅ Ver a tela, ouvir o áudio do PC e ler a janela ativa viraram *sentidos* que ela usa sozinha (melhor que "sob demanda"). ✅ Camada de segurança de pé, com critério de **reversibilidade**: o desfazível passa com backup automático (7 dias), o permanente exige confirmação. ⬜ Computer use (mouse/teclado via nut.js) — o critério da fase depende dele.

### Fase 3 — Mente 🧠 — 🟡 em andamento (iniciada 2026-08-21)
Memória de longo prazo, sistema de skills, primeira ferramenta MCP criada pela própria Mikoshi. **Critério: ela aprende uma tarefa nova e repete sozinha dias depois.**
✅ Memória simples e inspecionável — só arquivos markdown em `memoria/` (perfil, diário, procedimentos), sem banco de dados; carregada no início e escrita pela própria Mikoshi via ferramentas `lembrar`/`esquecer`/`anotar_procedimento`. ✅ Sessão persistente (retoma no mesmo dia via `resume` do SDK) + botão "nova conversa". ⬜ Critério da fase (procedimento repetido dias depois) e ferramentas MCP criadas por ela ainda pendentes — detalhes em `FASE-3.md`. Grafo de conhecimento (Graphiti/Zep) segue anotado como evolução futura, se a memória simples engasgar com o volume.

### Fase 4 — Alma ✨
HUD polido (overlay, animações de voz, tray), início automático com o Windows, modo proativo (avisos, lembretes), instalador. **Critério: usar todo dia sem abrir o VS Code.**

### Além do roadmap original — visão "Jarvis" (conversa de 2026-08-21)
Ordem acordada após a Fase 3: integrações por API oficial (Spotify fácil; Gmail com OAuth + laço proativo filtrando com Haiku) → modo proativo → computer use → empacotamento/wake word. WhatsApp: **sem API oficial pessoal**; bibliotecas não-oficiais arriscam banir o número — o caminho aceito é via computer use, com confirmação a cada envio.

## 10. Notas práticas

- **Desenvolvimento**: ~~no Linux~~ passou a ser **direto no Windows** (a máquina-alvo) desde 2026-08-20 — o repositório fica em `C:\Users\pierr\Documents\mikoshi`. Rodar em dev: `npm run dev` (ou `npm.cmd run dev` se a política de scripts do PowerShell bloquear).
- **Chave de API**: `ANTHROPIC_API_KEY` como variável de ambiente do usuário. ~~Assinatura Pro/Max~~ — não é permitida em apps próprios com o Agent SDK (ver §11.3).
- **Repositório (estrutura real)**: `src/main` (agente, voz, sentidos, memória, segurança), `src/preload`, `src/renderer` (UI React), `src/shared`, `voice/` (sidecar Python), `docs/`. Tudo que a Mikoshi gera em runtime fica fora do repo, em `~/Mikoshi/` (`workspace/`, `logs/`, `backup/`, `memoria/`).

## 11. Decisões em aberto

1. ~~Voz da Mikoshi~~ **Resolvida (2026-08-21):** Kokoro `pf_dora` — feminina, PT-BR, 100% local na GPU, 46–91 ms. Escolhida de ouvido entre 20 candidatas (ver `FASE-1.md` §2.1).
2. Electron vs Tauri (revisitar na Fase 4 se o consumo de RAM incomodar).
3. ~~Faturamento~~ **Resolvida (2026-08-20):** API key pay-per-use — a política da Anthropic não permite login de assinatura em apps próprios com o Agent SDK.
4. ~~Wake word customizada "Mikoshi"~~ **Resolvida (2026-08-21):** sem Picovoice (passou a exigir e-mail corporativo). Escuta contínua local + Whisper reconhecendo o nome no início da frase — ver `FASE-1.md` §10.
5. Memória (Fase 3): **Resolvida e implementada (2026-08-21):** só arquivos markdown (sem SQLite — desnecessário para o volume atual); Graphiti como evolução futura se precisar.
