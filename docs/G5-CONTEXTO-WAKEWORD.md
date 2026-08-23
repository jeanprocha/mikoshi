# Mikoshi — G.5: Contexto de atividade + Wake word de verdade 👂

> Dois sentidos novos, baratos e sempre ligados: ela passa a **saber o que está acontecendo no PC** (janela, ociosidade, mídia, reunião) sem ninguém pedir, e passa a **ouvir o próprio nome de verdade** — um modelo treinado para "Mikoshi", rodando na CPU, em vez de transcrever tudo no Whisper torcendo para o nome aparecer.
> **Critério de aceite:** (1) em qualquer turno ela sabe dizer o que você está fazendo sem chamar ferramenta; em reunião/apresentação ela vira "modo discreto" sozinha; custo zero de VRAM. (2) Dizer "Mikoshi" acorda ela em <300 ms com a escuta contínua ligada; TV/música/conversa de fundo **não** acordam (meta: <0,5 falso-positivo/hora medido); o Whisper só roda depois do nome; funciona para **qualquer pessoa** que falar com ela, não só o Jean.

**Status:** planejado em 2026-08-23, a partir de [G4-IDEIAS-2026.md](G4-IDEIAS-2026.md) (itens 1 e 2). **Decisão do Jean:** o reconhecimento de locutor (item 3) **não entra** — ela é de quem estiver no PC. **Etapas 3.1–3.3 (Parte A completa) implementadas em 2026-08-23 — ver §6.** Falta o Jean testar no app antes do commit; depois disso, a etapa 3.4 (Parte B, treino do modelo) precisa da participação dele para gravar negativos reais.

## 0. O que já existe e o que muda

| Hoje | Depois |
|---|---|
| `janela_ativa` é uma **ferramenta** que ela precisa decidir chamar (um `powershell.exe` por chamada, ~300 ms). | Um **snapshot vivo** no main, atualizado por uma sentinela de longa duração; vai junto de cada turno sem ferramenta. A ferramenta continua existindo (para quando ela quer o dado fresco). |
| A escuta contínua dispara captura por **RMS acima do ruído** (`gravador.ts → vigiar()`), manda **toda fala** ao Whisper (GPU), e `chamado.ts` procura o nome no texto. | Um modelo de wake word na **CPU** ouve os quadros de 80 ms o tempo todo; só quando marca "Mikoshi" a captura começa (com pré-rolo) e vai ao Whisper. `chamado.ts` **continua** como segunda trava (nome no começo + extrai o comando). |
| `scripts/detector-tela-cheia.ps1` (feito no fim do G1) vigia a janela em foco a cada 1 s só para "tela cheia?". | A mesma sentinela passa a emitir **programa + título + tela cheia** — um processo só, um poll só. |

## 1. Parte A — Contexto de atividade

### 1.1 O snapshot

```ts
type Contexto = {
  programa: string | null        // "Code", "chrome", "Teams"
  titulo: string | null          // "index.ts — mikoshi"
  telaCheia: boolean
  ociosoHaMs: number             // powerMonitor.getSystemIdleTime() * 1000
  midia: { app: string; titulo: string; artista?: string; tocando: boolean } | null
  micEmUso: string[]             // apps usando o microfone agora
  emReuniao: boolean             // derivado: (Teams|Zoom|Meet|Discord em foco ou com mic) && micEmUso ⊇ ele
  atualizadoEm: number
}
```

### 1.2 De onde vem cada dado

| Dado | Fonte | Custo | Risco |
|---|---|---|---|
| programa/título/telaCheia | **`scripts/sentinela-windows.ps1`** (renomeia e estende `detector-tela-cheia.ps1`): `GetForegroundWindow` + `GetWindowText` + `GetWindowThreadProcessId` a cada 1 s; imprime JSON **só quando muda**. | ~0 % CPU | nenhum — já roda hoje |
| ociosidade | `powerMonitor.getSystemIdleTime()` do Electron, lido no main a cada 15 s. | zero | nenhum |
| mic em uso | Registro: `HKCU\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone\{NonPackaged,*}` — subchave com `LastUsedTimeStop = 0` está usando o mic agora. Lido pela mesma sentinela a cada 5 s. | ~0 | chave documentada informalmente, mas estável desde o Win10 1903 |
| mídia (SMTC) | WinRT `GlobalSystemMediaTransportControlsSessionManager` **dentro da sentinela** (PS 5.1 consegue via `[Windows.Media.Control.…,ContentType=WindowsRuntime]` + `AsTask().Result`). Polled a cada 3 s, emite só mudança. | ~0 | **spike obrigatório** (§4.1): se o WinRT não cooperar no PS 5.1, cai para `title` da janela do Spotify/navegador (que já traz o nome da música) e `midia` fica `null` fora desses casos |
| emReuniao | derivado no main: programa ∈ {Teams, ms-teams, Zoom, Discord} **ou** título contém "Meet" / "Zoom" / "Teams", **e** esse app está em `micEmUso`. | zero | falso-negativo aceitável; falso-positivo é o que evitar |

### 1.3 O que ela faz com isso (nesta etapa — o resto é do bloco "inbox", G4 item 9)

1. **Vai junto de cada turno, sem ferramenta.** Uma linha curta, em PT, gerada pelo main no momento do envio, ex.: `[agora: VS Code — "index.ts — mikoshi" · Spotify: "Interstellar – Hans Zimmer" · ativo há 2 min]`. Mecanismo preferido: hook `UserPromptSubmit` do SDK devolvendo `additionalContext` (não suja a mensagem do Jean no histórico nem na UI). **Spike** (§4.2): confirmar que o SDK TS 0.3.x entrega `additionalContext` desse hook ao modelo; se não, prefixa a mensagem com a linha entre colchetes e a UI esconde o prefixo (já há padrão parecido com `porVoz`).
2. **Modo discreto automático.** `emReuniao || telaCheia` → ela **não fala** (lembretes e respostas proativas viram só HUD + console), e a escuta de PC (`ouvir_o_pc`) recusa com motivo "você está em reunião". Quando sai da reunião, volta ao normal e, se algo ficou represado (lembrete), fala então. É a regra mais óbvia de "cortesia Jarvis" e não precisa de LLM.
3. **HUD.** Microtexto ao mudar de programa? **Não** — seria ruído. O HUD só ganha o tick de "discreto" (o ponto da escuta fica âmbar) e o `emReuniao` entra no snapshot que o orb já recebe. O console ganha um chip mono discreto no cabeçalho com o programa atual (tooltip mostra o snapshot inteiro — serve para o Jean conferir que ela está vendo certo).
4. **Log.** Evento `contexto` só **na mudança de programa** (com título) e a cada mudança de `emReuniao`/`telaCheia`. Não a cada título novo de aba — vira lixo e é o dado mais sensível. Tudo local (`~/Mikoshi/logs`), como sempre.

### 1.4 Privacidade (dito de cara)

O título da janela pode conter coisas sensíveis (assunto de e-mail, nome de documento). Ele **só** sai do PC dentro da linha de contexto de um turno que o Jean iniciou — o mesmo que já acontece hoje quando ela chama `janela_ativa`. Nada é enviado em background. O `ContextoService` expõe um `pausar()` e a UI ganha o toggle "ela percebe o que estou fazendo" (ligado por padrão — é o ponto do projeto — mas desligável num clique).

### 1.5 Arquivos

- `scripts/sentinela-windows.ps1` (substitui `detector-tela-cheia.ps1`): loop 1 s; emite `{janela:{programa,titulo,telaCheia}}`, `{mic:[...]}`, `{midia:{...}}` só em mudança.
- `src/main/contexto.ts` (substitui `telaCheia.ts`): `ContextoService` — sobe a sentinela (mesmo padrão stdio-JSONL do `voice.ts`), lê `powerMonitor`, mantém o `Contexto`, deriva `emReuniao`, expõe `atual()`, `linhaParaTurno()`, `onMudanca(cb)`, `pausar()/retomar()`.
- `src/main/index.ts`: instancia; liga `hud.definirOpacidade` (tela cheia, já feito) e o **modo discreto** (`falar()` checa `contexto.discreto` antes de sintetizar; lembretes represam); injeta a linha no turno.
- `src/main/ferramentas.ts`: `janela_ativa` passa a responder do snapshot (instantânea) e ganha `midia`/`emReuniao` na resposta.
- `src/shared/types.ts`: evento `{ kind: 'contexto'; programa; emReuniao; discreto }` para o console/HUD.
- `src/renderer/src/App.tsx`: chip no cabeçalho (dentro do anel achatado), toggle.

## 2. Parte B — Wake word de verdade

### 2.1 Por que treinado, e por que serve para qualquer pessoa

[livekit-wakeword](https://github.com/livekit/livekit-wakeword) gera milhares de amostras sintéticas da palavra com **dezenas de vozes de TTS** (VoxCPM2: 30+ idiomas, PT incluso), aplica ruído/reverb/ganho, treina um classificador leve sobre embeddings de áudio pré-computados e exporta ONNX. Resultado: um detector **independente de locutor** por construção — exatamente o que o Jean pediu. Runtime: `numpy + onnxruntime`, CPU. A venv da voz já tem `onnxruntime 1.29` e Python 3.12 (exige ≥3.11).

### 2.2 Arquitetura

```
renderer (Gravador)                 main                       sidecar wake (CPU)
mic 16 kHz ──► quadros 80 ms ─IPC─► voz:wake-frame ─stdio─► onnx.predict(frame)
  pré-rolo 1,5 s (ring)                                     score ≥ limiar? ──► {"event":"wake","score":0.93}
                                    ◄── evento 'wake' ──────────────┘
  'voz-acordar' ──► comecarCaptura('ambiente', preRolo)
  (fluxo de hoje) ──► voz:ambiente ──► Whisper ──► detectarChamado() ──► agente
```

- **Sidecar novo, separado do de voz**: `voice/wakeword.py` — mesmo venv, mesmo protocolo stdio-JSONL. Separado porque (a) é CPU e leve, (b) não pode morrer junto com um travamento do Whisper/Kokoro, (c) reinicia sozinho em 1 s. Classe `WakeService` em `src/main/wake.ts` espelhando `voice.ts`.
- **Quadros**: 1280 amostras int16 a 16 kHz (80 ms — o tamanho que a família openWakeWord espera). 12,5 mensagens/s de ~1,7 KB em base64 pela IPC e pelo stdio — desprezível.
- **Pré-rolo**: o `Gravador` já tem `preRolo`; sobe para ~1,5 s para garantir que o próprio "Mikoshi" e o começo do comando entrem na captura (o modelo só confirma *depois* de a palavra terminar).
- **Debounce**: depois de um `wake`, o sidecar silencia 2 s (evita disparo duplo no mesmo enunciado).
- **`chamado.ts` fica**, por dois motivos: extrai o comando depois do nome (o modelo só diz "ouvi o nome"), e rejeita "falei com a Mikoshi ontem" (nome no meio). Com o modelo na frente, a tolerância do Levenshtein pode até apertar.
- **Fallback**: se o sidecar wake não subir (venv quebrada, modelo faltando), o `Gravador` volta ao disparo por RMS de hoje — nada para de funcionar, só fica como está. Flag `MIKOSHI_WAKE=rms|modelo` para comparar lado a lado durante a afinação.
- **Durante a fala dela**: hoje o caminho RMS + "nome tem de ser a primeira palavra" cobre o barge-in. Com o modelo, o barge-in fica **melhor** (a voz dela saindo na caixa não contém "Mikoshi"… a menos que ela fale o próprio nome — o `Reprodutor` já sinaliza `falando`, e o main ignora `wake` nos 400 ms seguintes a um trecho em que ela disse "Mikoshi"; detalhe de afinação, não de desenho).

### 2.3 Treino (uma vez, offline)

- `voice/wakeword/mikoshi.yaml`: `target_phrases: ["mikoshi"]`, `tts_backend: voxcpm` (PT-BR — sem isso é Piper inglês e a pronúncia sai errada), `n_samples: 10000`, `model_size: small`, `target_fp_per_hour: 0.2`, **negativos customizados**: "mico", "micose", "miçanga", "Miko", "sushi", "mi coisa", "Nikoshi não" — as confusões que o Whisper já nos mostrou em `chamado.ts`.
- Treino na GPU local (VoxCPM2 gerando áudio + classificador): estimativa 30–90 min. **Spike** (§4.3): a toolchain pede `espeak-ng, ffmpeg, sox` — no Windows pode atrapalhar; plano B é treinar no **WSL2** (GPU passa direto) e só copiar o `.onnx`. O runtime no Windows não precisa de nada disso.
- Saída: `voice/wakeword/mikoshi.onnx` (+ os dois ONNX de melspec/embedding que a lib traz). Versionado no repo (poucos MB).
- `livekit-wakeword eval` com 1 h de áudio negativo real (gravar TV + conversa da sala com o mic do Jean) antes de ligar por padrão: o número de falso-positivo/hora vai para o doc, medido, não lido.

### 2.4 Afinação e medição (mesmo espírito do orçamento e do HUD)

- Log `wake` com score a cada disparo, e `wake-rejeitado` quando `chamado.ts` descarta depois (mede falso-positivo do modelo).
- Métrica no `hud-desempenho`-style: CPU do sidecar wake a cada 5 min (meta <3 %).
- Uma semana com `MIKOSHI_WAKE=modelo`, limiar começando em 0,5; ajustar por log.

### 2.5 Arquivos

- `voice/wakeword.py`, `voice/wakeword/mikoshi.yaml`, `voice/wakeword/*.onnx`, `voice/requirements.txt` (+ `livekit-wakeword` só runtime).
- `src/main/wake.ts` (`WakeService`), `src/main/index.ts` (sobe junto da voz; `voz:wake-frame`; evento `voz-acordar`), `src/preload/index.ts` (+`enviarQuadroWake`), `src/shared/types.ts`.
- `src/renderer/src/audio/gravador.ts`: modo `vigiar()` passa a (a) empurrar quadros para `onQuadroWake` e (b) só disparar por RMS se o wake estiver indisponível; pré-rolo 1,5 s; método `acordar()` chamado pelo evento.
- `src/renderer/src/App.tsx`: liga `gravador.acordar()` ao evento; mostra "ouvindo por modelo / por volume" no tooltip da escuta.
- `docs/FASE-1.md`: atualizar a seção de escuta contínua.

## 3. Etapas (ordem de execução)

| # | Etapa | Entrega verificável |
|---|---|---|
| 3.1 | ✅ Spikes §4.1–§4.3 | três respostas sim/não no doc — as três deram plano A |
| 3.2 | ✅ `sentinela-windows.ps1` + `ContextoService` (janela, ocioso, mic, mídia) | `~/Mikoshi/logs` mostra `contexto` mudando ao trocar de app; `janela_ativa` responde do snapshot (instantâneo, sem abrir processo) |
| 3.3 | ✅ Linha de contexto no turno + modo discreto + chip no console | perguntar "o que eu estou fazendo?" sem ferramenta deve responder certo — **falta o Jean confirmar no app** |
| 3.4 | Treino do modelo + eval | `.onnx` no repo; FP/h medido no doc |
| 3.5 | `wakeword.py` + `WakeService` + Gravador | dizer "Mikoshi" com a TV ligada acorda; a TV sozinha não; log mostra score |
| 3.6 | Uma semana de afinação, depois `modelo` vira padrão | tabela FP/h e latência no doc |

Estimativa: Parte A ~1,5 dia; Parte B ~2,5 dias + treino + a semana de afinação rodando sozinha.

## 4. Spikes (respondidos em 2026-08-23)

1. **SMTC no PowerShell 5.1 — ✅ sim.** `[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,…,ContentType=WindowsRuntime]` + o padrão `AsTask()` via reflexão (`System.WindowsRuntimeSystemExtensions`, overload `params=1, genericArgs=1`) funcionam direto no PS 5.1 — sem precisar de PS7. Testado ao vivo: pegou `{"app":"Chrome","titulo":"T4:E8 - Pesada é a Cabeça - Origem online no Globoplay","tocando":false}` do Chrome rodando Globoplay. **Plano A confirmado** — nada de fallback por título de janela.
2. **`UserPromptSubmit` + `additionalContext` no SDK instalado (0.3.238) — ✅ sim.** `sdk.d.ts` já traz `UserPromptSubmitHookInput` (`prompt`, `source`, `session_title`) e `UserPromptSubmitHookSpecificOutput` (`additionalContext?`, `sessionTitle?`, `suppressOriginalPrompt?`) — mesmo formato usado pelo `PreToolUse` que o `agent.ts` já registra hoje (`hooks: { PreToolUse: [...] }`), só troca o evento. **Plano A confirmado.**
3. **`livekit-wakeword[train,export]` no Windows nativo — ✅ sim, sem WSL2.** `pip install` limpo numa venv descartável (Python 3.12.10): puxa `torch 2.13`, `torchaudio`, `torch-audiomentations`, `librosa`, `soundfile`, `onnxruntime` — nenhum precisou de `espeak-ng`/`ffmpeg`/`sox` no PATH para instalar ou para o CLI rodar (`generate`/`augment`/`train`/`export`/`eval`/`run`, tudo via `soundfile`/`librosa`, sem shell-out). Único obstáculo real: o `rich` (barra de progresso do Typer) quebra com `UnicodeEncodeError` no console Windows padrão (cp1252) — resolvido com `PYTHONIOENCODING=utf-8`, a mesma variável que o `voice.ts` já passa para o sidecar de voz. **Nota para a etapa 3.4**: o `pip install` puxa o torch **CPU** por padrão — treino real na 4060 Ti precisa da mesma troca de índice que a venv de voz já faz (`--index-url https://download.pytorch.org/whl/cu129`). **Aliás: WSL2 não está instalado nesta máquina** — bom que o plano B não foi necessário, porque teria exigido `wsl --install` (reinício) antes de sequer tentar.

## 5. Fora de escopo (de propósito)

- Reconhecer **quem** fala (decisão do Jean). Qualquer voz que diga "Mikoshi" conta.
- Reagir proativamente ao contexto além do modo discreto ("você está há 3 h no Figma…") — isso é do bloco inbox/celular (G4 itens 4 e 9), onde cada sugestão vira uma ação proposta que o Jean aprova ou ignora.
- VAD dedicado (Silero) e emoção pela voz — ganhos pequenos hoje; revisitar quando trocar a STT (G4 item 5).

## 6. O que foi construído de fato (Parte A, 2026-08-23)

Fiel ao desenho de §1, com alguns detalhes resolvidos na hora:

- **`scripts/sentinela-windows.ps1`** — um processo só, três funções (`Get-Janela`, `Get-MicEmUso`, `Get-Midia`), cada uma imprimindo `{"janela":…}` / `{"mic":…}` / `{"midia":…}` só quando muda. Testado ao vivo antes de integrar (não só lido): pegou corretamente `electron.exe` usando o microfone (a própria escuta contínua da Mikoshi) e o título real de um vídeo tocando no Chrome. Precisou de `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8` no topo — sem isso, títulos acentuados chegavam corrompidos no stdout (mesmo problema do spike §4.3 com o `rich`).
- **Mic em uso**: confirmado ao vivo contra o registro real do Jean (`HKCU\...\ConsentStore\microphone`) — apps empacotados ficam direto sob a chave, `NonPackaged` tem um nível a mais com o caminho do `.exe` (usando `#` no lugar de `\`). `LastUsedTimeStop == 0 && LastUsedTimeStart > 0` = em uso agora.
- **`src/main/contexto.ts`** — `ContextoService`, mesmo padrão stdio-JSONL do `voice.ts`. Duas saídas distintas de propósito: `onMudancaTelaCheia` (só tela cheia → opacidade do HUD, era o `telaCheia.ts`) e `onMudancaDiscreto` (`emReuniao || telaCheia` → voz calada + tick do HUD) — tela cheia sozinha não deveria silenciar a voz do nada, e reunião sozinha não deveria esconder o HUD.
- **`emReuniao`** exige as DUAS pontas: (programa ou título parecem chamada) **E** (algo com nome de chamada está com o microfone). Só o título não bastava — abrir o Teams sem entrar numa chamada não é "estar em reunião".
- **`agent.ts`**: hook `UserPromptSubmit` novo, ao lado do `PreToolUse` que já existia — mesmo formato, confirmado no spike §4.2. `linhaDeContexto()` vazia (privacidade pausada, ou nada relevante) não emite `additionalContext` nenhum.
- **`janela_ativa` deixou de abrir um `powershell.exe` a cada chamada** — agora lê o snapshot que a sentinela já mantém (instantâneo) e ganhou `mídia`/`em reunião` na resposta. O código antigo (`percepcao.ts: janelaAtiva()`) foi removido, não deixado como morto.
- **`ouvir_o_pc`** recusa com uma mensagem clara quando `contexto.discreto` — a Mikoshi conta ao Jean que não pôde, em vez de simplesmente falhar.
- **Lembretes represados**: `falar()` ganhou um retorno antecipado quando `discreto` (mesmo formato do `mudo` que já existia); o handler do `Lembretes.aoDisparar` empurra o aviso para uma fila (`lembretesRepresados`) em vez de chamar `falar()` direto quando discreto — nota e evento do HUD continuam saindo na hora (só a voz espera). Quando `discreto` volta a `false`, `falarRepresados()` esvazia a fila em sequência.
- **Toggle de privacidade** — `mikoshi.definirContexto(ligado)` / evento `contexto-percebendo`, chip "ela percebe o PC" no cabeçalho ao lado de "iniciar com o Windows" (mesmo padrão visual). Desligar não zera o último snapshot, só para de atualizar e de gerar a linha do turno.
- **Console**: chip novo no anel achatado do cabeçalho mostrando o programa atual (e " · discreto" em âmbar quando aplicável) — só aparece com a percepção ligada e algo em foco.
- `scripts/detector-tela-cheia.ps1` e `src/main/telaCheia.ts` foram **removidos** (não deixados como código morto) — a sentinela e o `ContextoService` cobrem tudo que eles faziam, mais o resto.

**Verificado:** `npm run typecheck`, `npm run lint` (zero erros novos — só os mesmos pré-existentes de antes desta sessão) e `npm run build` (main + preload + renderer) passam limpos. **Não verificado ainda** (precisa do app rodando com o Jean): a linha de contexto realmente chegando ao modelo em uma conversa de verdade, o modo discreto silenciando a voz numa chamada real do Teams/Meet, e o toggle "ela percebe o PC" na UI.
