# Mikoshi — G.4: Ideias 2026 🔭

> O que existe de genuinamente moderno (ago/2026) que cabe na Mikoshi — RTX 4060 Ti 8 GB, Electron, Claude Agent SDK, voz local. Resultado de quatro pesquisas paralelas (voz · agente/automação · percepção · UX/Windows), filtrado e ordenado por **efeito Jarvis ÷ esforço**. Não é plano de execução; é o cardápio de onde os próximos planos (G5+) saem.

**Status:** pesquisado em 2026-08-23. **Decisão do Jean:** começar por **1 + 2** (contexto de atividade + wake word). O **3 (só responder ao Jean) está descartado** — a Mikoshi é de quem estiver no PC, não só dele. Plano em [G5-CONTEXTO-WAKEWORD.md](G5-CONTEXTO-WAKEWORD.md).

## 0. Régua

Dois filtros, nesta ordem: (1) **cabe em 8 GB de VRAM ao lado do Whisper + Kokoro** ou roda em CPU; (2) **muda o dia a dia**, não só a demo. O que passou nos dois está no topo; o que é só vitrine está no fim e marcado.

## 1. Top 6 — efeito Jarvis, factível agora

| # | O quê | Por que importa | Custo | Esforço |
|---|---|---|---|---|
| 1 | **Contexto de atividade** — janela ativa, ociosidade (`powerMonitor.getSystemIdleTime()`), mídia tocando (SMTC do Windows), "em reunião" (Teams/Meet/Zoom + mic em uso) | É o que permite ela *perceber* sem ser chamada. Base de toda proatividade. | zero VRAM | ~1–2 dias |
| 2 | **Wake word de verdade** — [livekit-wakeword](https://github.com/livekit/livekit-wakeword) (abr–jun/2026, Apache-2): treina "Mikoshi" com um comando, dados sintéticos via TTS em 30+ idiomas (PT incluso via VoxCPM), exporta ONNX, roda em CPU com `numpy + onnxruntime` | Hoje ela transcreve **tudo** no Whisper para achar o nome. Isso vira um portão barato antes do Whisper: GPU só acorda quando o nome foi dito. 100× menos falso-positivo que openWakeWord (alegação deles). | CPU ~1–3 % | ~2–3 dias + treino |
| ~~3~~ | ~~Só responder ao Jean~~ (ECAPA-TDNN) | **Descartado pelo Jean** — ela é de quem estiver no PC. | — | — |
| 4 | **Companion no celular** — bot Telegram + Tailscale (padrão OpenClaw/clawdbot 2026) | Aprovar cartões de confirmação de longe, mandar comando, receber aviso proativo. O caso de uso que mais muda o uso diário. | zero | ~2 dias |
| 5 | **STT nova geração** — [NVIDIA Parakeet-TDT-0.6B-v3](https://arxiv.org/html/2509.14128v1) (WER PT 4,8 % FLEURS, RTFx >2000, [fine-tune PT-BR em ONNX](https://huggingface.co/alefiury/parakeet-tdt-0.6b-v3-ptBR-TAGARELA-onnx)) | Muito mais rápido que Whisper large-v3 com ⅓ do tamanho (~2 GB). Libera VRAM para a TTS nova. | ~2 GB | ~1 dia (troca no sidecar) |
| 6 | **TTS expressiva** — [Chatterbox Multilingual v3](https://www.resemble.ai/resources/chatterbox-multilingual-v3-tts-with-embedded-watermarking-for-25-languages) (jun/2026, MIT, PT "muito bom", emoção, clone com 5 s, Turbo TTFB <150 ms) ou [Qwen3-TTS 0.6B](https://github.com/QwenLM/Qwen3-TTS) (Apache-2, PT, streaming). Se faltar VRAM: [Kyutai Pocket TTS v2](https://github.com/kyutai-labs/pocket-tts) (100 M, CPU, PT desde mai/2026) | Kokoro é limpa mas monótona. Isso dá **personalidade e voz própria**. | 4–6 GB (ou CPU) | ~1–2 dias |

## 2. Faixa 2 — agente mais capaz

| # | O quê | Por que | Esforço |
|---|---|---|---|
| 7 | **[Windows-MCP](https://github.com/CursorTouch/Windows-MCP)** (v0.8.1, mai/2026) ou **[FlaUI-MCP](https://github.com/shanselman/FlaUI-MCP)** — árvore de acessibilidade do Windows como ferramenta | Ela clica em botões **por nome**, sem screenshot. Determinístico e barato em tokens. Plug via `mcpServers` no SDK. | baixo |
| 8 | **Computer-use GA** — [`computer_toolset_20260801`](https://docs.anthropic.com/en/docs/agents-and-tools/tool-use/computer-use-tool): ações em lote + `zoom` por padrão (resolve texto pequeno) | Ela já vê a tela; falta agir nela. Harness com nut.js + escala de coordenadas. | médio |
| 9 | **Gmail + Google Calendar MCP + "agent inbox"** — triggers locais (e-mail chegou, evento em 10 min, arquivo mudou) viram ações *propostas* aguardando ok | Proatividade de verdade. Junto com o 4 (celular), fecha o ciclo. Modelo: [Claude Code Routines](https://tessl.io/blog/anthropic-adds-routines-to-claude-code-for-scheduled-agent-tasks), mas local. | médio |
| 10 | **LLM local como triagem/fallback** — Qwen3.5-4B/9B Q4 via Ollama ou [Foundry Local](https://learn.microsoft.com/en-us/windows/ai/overview) | Olha a tela a cada N s de graça e só chama o Claude quando algo muda; classificador de risco; offline. | baixo-médio |
| 11 | **[Screenpipe](https://screenpipe.com/)** — "Recall" local (tela + acessibilidade + áudio em SQLite, API em `localhost:3030`) | Memória episódica: *"o que eu estava lendo ontem às 15h?"* | baixo (integração) |
| 12 | **Memory tool da Anthropic (`memory_20250818`) + consolidação tipo Dreaming** | Mesmo padrão da memória markdown que já temos; a reflexão diária (bloco F) já é o embrião da consolidação. Mem0 só se precisar de recall semântico. | baixo |
| 13 | **OmniParser v2** (Microsoft, <2 GB, ~0,6 s/frame) — screenshot → JSON de elementos clicáveis | Manda JSON em vez de imagem ao Claude: menos tokens, mais precisão. Par natural do 8. | médio |

## 3. Faixa 3 — polimento "de outro mundo"

| # | O quê | Nota |
|---|---|---|
| 14 | **Glow na borda da tela** quando ela ouve/fala (padrão Siri 2026) + **earcons** curtos | Janela transparente fullscreen click-through com gradiente animado. Fácil, visualmente forte. |
| 15 | **Toasts nativos com botões/reply** ([Electron 40+, PR #49787](https://github.com/electron/electron/pull/49787)) | Aprovar/negar direto da notificação. |
| 16 | **Respeitar o Foco do Windows** (`FocusSessionManager` / [windows-focus-assist](https://github.com/bitdisaster/windows-focus-assist)) | Silenciar quando em sessão de Foco — cortesia Jarvis. Casa com o "modo discreto" do G5. |
| 17 | **Acrylic/Mica no console** — `win.setBackgroundMaterial('acrylic')` | Bug conhecido com Economia de energia ([#48031](https://github.com/electron/electron/issues/48031)). |
| 18 | **Dynamic Lighting** — teclado/case RGB refletindo o estado dela | Puro vitrine, mas *muito* Jarvis. Exige binding WinRT. |
| 19 | **Orb em WebGPU** (compute shaders, partículas volumétricas) | Evolução natural do shader atual; WebGPU já vem ligado no Electron ≥25. |
| 20 | **App Actions on Windows** — "Perguntar à Mikoshi" no menu de contexto de qualquer texto/imagem | Exige identidade de pacote (MSIX) → depende do instalador (G2). |
| 21 | **Home Assistant MCP** | Se houver HA em casa, é uma linha. |
| 22 | **MSIX + Azure Trusted Signing** | Desbloqueia 20, toasts ricos, winget, autoUpdater nativo. Smart App Control bloqueia binário sem assinatura desde fev/2026. Entra no G2. |

## 4. Descartado por ora (e por quê)

- **Speech-to-speech nativo** (GPT-Realtime-2, Gemini 3.1 Flash Live): perde ferramentas/memória do SDK, custa ~30× mais por minuto; a Anthropic **não tem voz nativa** (jul/2026: STT→texto→TTS, igual à nossa cascata). No máximo um "modo conversa rápida" opcional depois.
- **Moshi / Sesame CSM** (S2S local): só inglês.
- **Webcam / face / gaze** (InsightFace, MediaPipe, L2CS): viável (~1 GB), mas o ganho é pequeno frente ao custo de privacidade — e o "só reage a mim" foi descartado pelo Jean.
- **Óculos AR** (Meta Ray-Ban Display SDK mai/2026, Even G2): tendência, não produto.
- **Game Bar widgets**: ecossistema estagnado.
- **Windows Recall API**: sem leitura para terceiros — só dá para **excluir** a janela da Mikoshi das capturas (`SetWindowDisplayAffinity`), que vale fazer.

## 5. Sequência recomendada

1. **G5 — 1 + 2** (contexto + wake word): base da proatividade sem custo de API. ← **agora**
2. **4 + 9** (celular + inbox): ela passa a procurar você, com você decidindo de onde estiver.
3. **5 + 6** (voz nova): STT mais rápida libera VRAM para TTS com personalidade.
4. Visual (14, 15, 19) intercalado como respiro; 7/8/13 quando ela precisar agir na tela.

## 6. Fontes principais

Voz: [Chatterbox](https://github.com/resemble-ai/chatterbox) · [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) · [Pocket TTS](https://github.com/kyutai-labs/pocket-tts) · [ASR comparado 2026](https://www.marktechpost.com/2026/07/23/best-open-speech-recognition-asr-models-in-2026-wer-languages-latency-and-license-compared/) · [livekit-wakeword (blog)](https://livekit.com/blog/livekit-wakeword) · [docs](https://docs.livekit.io/agents/multimodality/audio/wakeword/) · [Anthropic voice mode jul/2026](https://techcrunch.com/2026/07/23/anthropic-updates-claude-voice-mode-with-more-capable-models/) · [Silero VAD v6](https://soniqo.audio/guides/vad) · [emotion2vec](https://huggingface.co/emotion2vec)
Agente: [Release notes Anthropic](https://platform.claude.com/docs/en/release-notes/overview) · [Memory tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool) · [UFO²](https://arxiv.org/abs/2504.14603) · [OmniParser V2](https://www.microsoft.com/en-us/research/articles/omniparser-v2-turning-any-llm-into-a-computer-use-agent/) · [Playwright CLI vs MCP](https://bug0.com/blog/playwright-cli-vs-playwright-mcp-ai-browser-testing-2026) · [Memória comparada](https://particula.tech/blog/agent-memory-frameworks-tested-mem0-zep-letta-cognee-2026) · [Home Assistant MCP](https://www.home-assistant.io/integrations/mcp_server/) · [Ollama ranking](https://www.morphllm.com/best-ollama-models)
Percepção: [Qwen3.5/3.6](https://github.com/QwenLM/Qwen3.6) · [Screenpipe](https://screenpipe.com/blog/best-ai-screen-recorder-2026) · [SMTC](https://learn.microsoft.com/en-us/windows/apps/develop/media-playback/integrate-with-systemmediatransportcontrols) · [Gemini Live](https://ai.google.dev/gemini-api/docs/live-api/capabilities) · [InsightFace](https://github.com/deepinsight/insightface)
UX/Windows: [Windows AI APIs](https://learn.microsoft.com/en-us/windows/ai/apis/) · [App Actions](https://learn.microsoft.com/en-us/windows/ai/app-actions/) · [winappCli + Electron](https://github.com/microsoft/winappCli/blob/main/docs/guides/electron/setup.md) · [Electron MSIX autoUpdater](https://github.com/electron/electron/pull/49585) · [Dynamic Lighting](https://learn.microsoft.com/en-us/windows/apps/develop/devices-sensors/lighting-dynamic-lamparray) · [Smart App Control FAQ](https://support.microsoft.com/en-us/windows/security/threat-malware-protection/smart-app-control-frequently-asked-questions) · [OpenClaw](https://notesbyme.com/setting-up-openclaw-with-docker-in-a-vm/) · [ntfy](https://ntfy.sh/)
