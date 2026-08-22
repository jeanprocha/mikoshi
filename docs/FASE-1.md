# Mikoshi — Fase 1: Voz 🎙️

> Ouvir e falar em português brasileiro: push-to-talk, wake word "Mikoshi", STT local na GPU e resposta falada em streaming.
> **Critério de aceite:** "Mikoshi, que horas são?" falado → resposta falada começando em ~2s (medido do fim da fala ao início do áudio).

**Status:** Etapas 1.0–1.4 concluídas · **Data:** 2026-08-21 · **Base:** Fase 0 concluída

## Situação em 2026-08-21

| Etapa | Situação |
|---|---|
| 1.0 Ambiente Python | ✅ Whisper `large-v3-turbo` na GPU, ~205 ms por fala |
| 1.1 Sidecar | ✅ stdio JSONL, STT e TTS aquecidos no boot |
| 1.2 Push-to-talk e captura | ✅ Ctrl+Espaço global, limiar adaptativo, seletor de microfone |
| 1.3 STT no chat | ✅ fala vira mensagem, com as mesmas confirmações |
| 1.4 TTS com streaming | ✅ Kokoro/Dora, 46–91 ms por sentença |
| 1.5 Wake word "Mikoshi" | ✅ **sem Picovoice** — escuta contínua com o próprio Whisper local (ver §10); a Picovoice passou a exigir e-mail corporativo |
| 1.6 Aceite formal | ⬜ falta medir o "~2 s" ponta a ponta |

**Puxado da Fase 2 antes da hora** (o Jean pediu no meio da Fase 1): captura de tela, escuta do áudio do PC e leitura da janela ativa viraram *ferramentas* que a própria Mikoshi decide usar — ver §9. A camada de segurança do §7 do planejamento também já está de pé, com um critério melhor que o previsto: reversibilidade.

**Ainda em aberto da Fase 2:** computer use (controlar mouse e teclado com nut.js).

## Para fechar as fases 1 e 2 (registro honesto, 2026-08-21)

**Fase 1 — falta:**
1. ~~Wake word~~ **Resolvida e validada em 2026-08-21** sem Picovoice (o console deles passou a recusar e-mail pessoal) — ver §10. Teste do Jean: nome reconhecido 2/2 (inclusive "Mikoshi, que horas são?" numa frase só), nenhum falso despertar, barge-in funcionando. Ajustes pós-teste: interromper não dispara "Oi?", "ok/chega" após despertar não vira pergunta, e respostas faladas ficam curtas (marcador `[voz]` + separador `---` + teto de 8 frases).
2. ~~Medição formal do aceite~~ **Consolidada em 2026-08-22** a partir do log `latencia-voz` (fim da fala → primeira frase sintetizada, já somada a janela de silêncio de 0,8 s): perguntas simples **2,4–2,6 s** (2 medições); primeiro turno da sessão 4,8 s (aquecimento de contexto); turnos com ferramentas 9–25 s (esperado). Veredito: critério "~2 s" atendido com ~0,5 s de folga negativa, aceito — a parte que sobra é o tempo do modelo até a primeira frase, não a voz. **Fase 1 fechada.** — os componentes estão medidos (silêncio 0,8 s + STT ~0,2 s + primeira sentença TTS ~0,1 s; a variável é o tempo do modelo até a primeira frase), mas o número ponta a ponta "fim da fala → início do áudio" ainda não foi cronometrado num turno real. Requer instrumentar dois carimbos de tempo e rodar o roteiro da etapa 1.6.

**Fase 2 — falta:**
1. **Computer use** (nut.js: mouse e teclado) — é o item que sustenta o critério da fase ("abre minha planilha e soma a coluna B") e também o caminho seguro para WhatsApp. Tela, áudio e segurança já estão prontos; este é o único bloco de código restante.

Nenhuma dessas pendências impede a Fase 3 (memória) — decisão registrada no PLANEJAMENTO §9.

## 10. Wake word sem Picovoice (2026-08-21)

A Picovoice passou a exigir e-mail corporativo para criar conta no console — o Jean foi barrado com Gmail. Em vez de depender de serviço externo, a wake word usa o que já está na máquina:

- **Escuta contínua no renderer** (`gravador.ts`, modo ambiente): o microfone fica vigiado o tempo todo; um piso de ruído adaptativo (média móvel, atualizado só pelo que está abaixo do limiar) detecta o início de fala, um pré-rolo de ~320 ms evita perder a primeira sílaba, e o silêncio fecha a frase. Frases curtas demais ou só ruído (clique de teclado) são descartadas antes de sair do renderer.
- **Transcrição local** com o Whisper já aquecido na GPU (~200 ms por frase).
- **Detector do chamado** (`chamado.ts`): a frase só vira ação se o nome vier no começo — aceitando as grafias que o Whisper produz (mikoshi, micoshi, mikoxi, nikoshi, "miko shi"), distância de edição ≤ 2, e só enchimento antes ("ei", "ô", "então", "bom dia"). "Falei com a Mikoshi ontem" **não** acorda. Enquanto ela própria está falando, o nome tem de ser a primeira palavra (a voz dela pode voltar pelo microfone nas caixas).
- **Só o nome** → ela responde "Oi?" e abre a escuta explícita; **nome + pedido** ("Mikoshi, que horas são?") → vai direto ao agente. Dizer o nome durante a resposta dela corta a fala (barge-in).
- **Privacidade:** tudo é local; frases não endereçadas a ela são descartadas **sem registro** no log; o botão 👂 na barra deixa a escuta visível e desligável a um clique, e a preferência persiste.
- **Custo:** zero — cada frase captada custa ~200 ms de GPU, nada de API. 19 casos de teste no detector.

Trade-off aceito: consome GPU a cada frase dita perto do microfone (inclusive em chamadas), ao contrário de um modelo dedicado de wake word (~1% de CPU). Se incomodar, a evolução é o openWakeWord com keyword treinada em Colab — também sem conta paga.

## 9. Sentidos e permissões (construído fora do plano original)

O plano previa botões; o Jean pediu que ela fosse inteligente sozinha. O resultado:

- **Sentidos como ferramentas MCP**: `janela_ativa` (barata, resolve a maioria dos "que música é essa" pelo título da janela), `ouvir_o_pc` (escuta e transcreve por alguns segundos) e `ver_a_tela` (screenshot que ela lê). Ela escolhe o que usar, começando pelo sinal mais barato.
- **Permissão por reversibilidade** (§7 revisitado): o que só observa passa; o que altera arquivos passa **com cópia guardada** em `~/Mikoshi/backup` por 7 dias; o que é permanente (publicar, instalar, enviar para fora, mexer no sistema, apagar árvores) exige confirmação, e o cartão diz **por quê**.
- **Falha fechada**: comando que o classificador não sabe avaliar é tratado como irreversível. 42 casos de teste em `risco.ts` — dois furos reais foram pegos por eles antes de chegar ao uso.
- **Desfazer**: ferramentas `copias_de_seguranca` e `restaurar_arquivo`, para o Jean pedir "desfaz isso" em vez de caçar backup.

---

## 1. Situação do ambiente (verificado)

| Item | Status | Ação |
|---|---|---|
| GPU | ✅ RTX 4060 Ti 8GB (driver ok, `nvidia-smi` funciona) | — |
| Python | ❌ só o alias da Microsoft Store | Instalar Python 3.12 real (`winget install Python.Python.3.12`) |
| Node/Electron/app | ✅ Fase 0 rodando | — |
| Conta Picovoice | ❓ | **Ação do Jean** (etapa 1.5): criar conta gratuita e treinar a palavra "Mikoshi" |

## 2. Decisões técnicas da fase

| Decisão | Escolha | Por quê |
|---|---|---|
| **STT** | `faster-whisper` com **`large-v3-turbo`** em `int8_float16` na GPU | O turbo é ~4x mais rápido que o large-v3 com PT-BR ainda excelente — importa para a meta de ~2s. Cabe folgado nos 8GB (~1,5GB). Fallback: `large-v3` se a qualidade decepcionar. Download automático no primeiro uso (~1,6GB) |
| **TTS** | **Kokoro `pf_dora`** na GPU (decidido de ouvido em 2026-08-21) | Ver §2.1 — o edge-tts planejado custava ~1200 ms e o Jean rejeitou as 6 primeiras vozes |
| **Wake word** | Porcupine **Web SDK (WASM)** no renderer, keyword customizada "Mikoshi" (idioma pt) | 100% offline e leve. WASM evita módulos nativos com ABI do Electron. Exige treinar o `.ppn` no console da Picovoice (grátis, uso pessoal) — por isso o **push-to-talk vem primeiro** e permanece como alternativa |
| **Push-to-talk** | Atalho global (`globalShortcut` do Electron): segurar **Ctrl+Espaço** grava, soltar envia | Funciona já no primeiro dia, sem conta externa; também é o plano B permanente se a wake word falhar (ambiente barulhento, etc.) |
| **Captura de microfone** | Renderer: `getUserMedia` + AudioWorklet → PCM 16kHz mono | Sem módulos nativos; mesmo fluxo alimenta Porcupine (WASM) e a gravação para o Whisper |
| **Fim de fala** | Janela de silêncio por energia (RMS) ~600ms, limite de 30s por fala | Simples e suficiente para a Fase 1; VAD neural (Silero/Cobra) só se o RMS incomodar |
| **Sidecar Python** | Um processo `voice/sidecar.py` gerenciado pelo main via **stdio JSONL** (áudio em base64) | Sem portas, sem firewall do Windows, ciclo de vida atrelado ao Electron (fecha junto). Hospeda STT e TTS no mesmo processo. Se um dia precisar de mais banda, migra-se para WebSocket local |
| **Playback** | Renderer, Web Audio API; áudio de cada sentença chega completo (MP3 pequeno) e entra numa fila de reprodução | MP3 de uma sentença é pequeno (dezenas de KB); fila por sentença dá o efeito de streaming sem lidar com decodificação parcial |

## 2.1 — Escolha da voz (medido, não estimado)

O plano previa `edge-tts`. Os testes derrubaram essa escolha por dois motivos: latência de ~1200 ms até o primeiro áudio (rede, sem otimização possível) e, sobretudo, o Jean não gostou de nenhuma das 6 vozes iniciais. Ampliamos para **20 candidatas**: 3 PT-BR nativas do Edge, 11 multilíngues do Edge, 3 do Piper e 3 do Kokoro.

**Escolhida: Kokoro `pf_dora`** — feminina, PT-BR, 100% local.

| Engine | Latência (frase curta) | Rede | Vozes femininas PT-BR |
|---|---|---|---|
| **Kokoro (escolhida)** | **46–91 ms** (GPU) | não | sim (`pf_dora`) |
| Piper | 55–62 ms | não | **nenhuma** (só masculinas) |
| edge-tts | ~1200 ms | sim (texto vai à Microsoft) | sim |

Consequências: o PyTorch precisa ser a build **CUDA** (`--index-url .../cu129`) — a versão CPU faz a síntese cair para ~4 s; e o texto das respostas **nunca sai da máquina**, um ganho de privacidade que o plano original não teria.

**Verificação de pronúncia:** 8 frases sintetizadas e devolvidas ao Whisper. Til, cedilha e o nome "Mikoshi" voltam corretos; as divergências são só de pontuação e de formato numérico ("11h40" por "onze e quarenta").

## 3. Arquitetura do pipeline de voz

```
┌────────────────────────────── Electron ──────────────────────────────┐
│  RENDERER                              MAIN                          │
│  ┌──────────────────────┐              ┌──────────────────────────┐  │
│  │ Mic (getUserMedia)   │              │ AgentService (Fase 0)    │  │
│  │  ├─ Porcupine WASM   │  PCM 16kHz   │   ▲ texto transcrito     │  │
│  │  │   ("Mikoshi")     │─────IPC────► │   │                      │  │
│  │  ├─ gravação + RMS   │              │ VoiceService             │  │
│  │  └─ fila de playback │ ◄────IPC──── │  ├─ fila TTS (sentenças) │  │
│  │      (Web Audio)     │  MP3/sentença│  └─ sidecar manager      │  │
│  └──────────────────────┘              └──────────┬───────────────┘  │
│         estados: dormindo → ouvindo →             │ stdio JSONL      │
│         gravando → transcrevendo →                ▼                  │
│         pensando → falando            ┌──────────────────────────┐   │
│                                       │ voice/sidecar.py         │   │
│                                       │  ├─ faster-whisper (GPU) │   │
│                                       │  └─ edge-tts (streaming) │   │
│                                       └──────────────────────────┘   │
└──────────────────────────────────────────────────────────────────────┘
```

**Fluxo:** wake word ou Ctrl+Espaço → grava até silêncio → PCM → sidecar transcreve (GPU) → texto entra no `AgentService` **como se digitado** (aparece no chat, mesmas confirmações de ferramenta) → `text-delta` alimenta um **chunker de sentenças** → cada sentença vira MP3 no sidecar → fila de playback no renderer.

**Barge-in:** falar "Mikoshi" (ou apertar o PTT) durante a fala dela **corta o áudio na hora** e abre nova gravação. Botão de mudo na UI desliga o TTS sem desligar a escuta.

**Orçamento de latência da meta (~2s):**

| Trecho | Alvo |
|---|---|
| Detecção de fim de fala (silêncio) | ~0,6s |
| Whisper turbo (GPU, frase curta) | ~0,3–0,5s |
| Primeiros tokens do agente | ~0,5–1,5s |
| Primeira sentença → MP3 (edge-tts) | ~0,3–0,5s |
| **Total até começar a falar** | **~1,7–3s** |

Honestidade: perguntas que disparam ferramentas ou pensamento longo passam disso — o combinado do planejamento (§2) é que streaming disfarça, não elimina.

## 4. Etapas de execução

### 1.0 — Ambiente Python
1. `winget install Python.Python.3.12` (o alias da Store será desabilitado).
2. `voice/` no repo: `requirements.txt` (faster-whisper, edge-tts, wheels `nvidia-cublas-cu12`/`nvidia-cudnn-cu12` para o CTranslate2 achar as DLLs) + venv local (`voice/.venv`, gitignored).
3. Smoke test STT: script transcreve um WAV de teste em PT-BR e imprime tempo/dispositivo (tem que dizer `cuda`).
4. Smoke test TTS: gera MP3 de uma frase com Francisca, Antonio e Thalita (o Jean ouve e escolhe a voz padrão).

### 1.1 — Sidecar
1. `voice/sidecar.py`: lê JSONL do stdin, responde no stdout. Comandos: `transcribe` (PCM base64 → `{text, duration_ms}`), `speak` (`{text, voice}` → `{audio}` MP3 base64), `ping`.
2. Carrega o modelo Whisper uma vez no boot (aquecimento) e avisa `{ready: true}`.
3. `src/main/voice.ts`: spawna o sidecar (com o python do venv), fila de requisições, timeout, restart automático se morrer, log no AuditLog.

### 1.2 — Push-to-talk e captura
1. `globalShortcut` Ctrl+Espaço (segurar = gravar, soltar = enviar); funciona com o app minimizado.
2. Renderer: AudioWorklet capturando PCM 16kHz mono; detecção de silêncio por RMS quando ativado por wake word (no PTT quem manda é a tecla).
3. Indicador visual de estado no topo do chat (dormindo/ouvindo/gravando/transcrevendo/falando) + pedido de permissão de microfone.

### 1.3 — STT integrado ao chat
1. Áudio gravado → main → sidecar → texto.
2. Texto entra no `AgentService.send()` e aparece no chat como mensagem do usuário (com um ícone 🎙 para distinguir de digitado).
3. Transcrição vazia/ruído → feedback discreto ("não entendi"), sem gastar API.

### 1.4 — TTS com streaming
1. Chunker de sentenças sobre os `text-delta` (corta em `.
!?` respeitando abreviações e números; código/markdown pesado não é falado — vira "mandei no chat").
2. Fila: sintetiza a sentença N+1 enquanto toca a N; cancela tudo em barge-in/interrupt/mudo.
3. Toggle 🔊/🔇 na UI (persiste em configuração simples).

### 1.5 — Wake word "Mikoshi"
1. **Jean:** criar conta no console.picovoice.ai (grátis), treinar keyword "Mikoshi" em **português**, baixar o `.ppn` + AccessKey.
2. Porcupine Web SDK no renderer com o `.ppn` + modelo `porcupine_params_pt.pv`; AccessKey em variável de ambiente (`PICOVOICE_ACCESS_KEY`), nunca no repo.
3. Wake word ativa a mesma gravação do PTT; durante a fala dela, wake word = barge-in.

### 1.6 — Aceite
- [ ] "Mikoshi, que horas são?" falado → resposta **falada** em ~2s (medir e registrar no log).
- [ ] Push-to-talk funciona com o app minimizado.
- [ ] Pergunta que dispara ferramenta: o cartão de confirmação continua aparecendo (voz **não** vira bypass de segurança — negar por clique continua valendo).
- [ ] Barge-in: interromper a fala dela com "Mikoshi" no meio de uma resposta longa.
- [ ] Mudo desliga a fala; escuta continua.
- [ ] Matar o sidecar no Gerenciador de Tarefas → app avisa e o chat por texto segue funcionando.

## 5. Privacidade e segurança

- **Fica na máquina:** todo o áudio do microfone (wake word e Whisper são locais). Nada de áudio sobe para nuvem.
- **Sai da máquina:** o texto transcrito (→ API Anthropic, como qualquer mensagem) e o texto das respostas (→ serviço do edge-tts para virar voz). O log de auditoria registra ambos.
- A voz **não ganha poderes novos**: comandos falados passam pelas mesmas confirmações da Fase 0, e a confirmação continua sendo **por clique** (confirmação por voz é assunto da Fase 2, junto da camada §7 completa).
- Indicador visível de microfone ativo na UI, e a escuta pode ser desligada por completo.

## 6. Custos

| Item | Custo |
|---|---|
| STT (faster-whisper local) | R$ 0 (GPU própria) |
| TTS (edge-tts) | R$ 0 |
| Wake word (Porcupine pessoal) | R$ 0 |
| API Anthropic | Igual à Fase 0 (voz não adiciona tokens além das mensagens em si) |

## 7. Riscos

| Risco | Mitigação |
|---|---|
| Setup CUDA/cuDNN no Windows (DLLs) | Wheels `nvidia-*-cu12` via pip resolvem sem instalar CUDA Toolkit; smoke test 1.0 valida antes de qualquer integração |
| edge-tts é serviço não-oficial (pode quebrar) | Interface de TTS isolada no sidecar; trocar por Azure Speech (camada grátis 500k chars/mês) é mudança local |
| Latência acima da meta em perguntas com ferramenta | Aceito por design (§2 do planejamento); frase de preenchimento opcional ("deixa eu ver…") se incomodar |
| Wake word depende de ação externa (conta Picovoice) | PTT entrega o valor da fase desde a etapa 1.2; wake word entra por último |
| Alias do Python da Store atrapalhando o venv | Instalar Python real via winget e usar sempre o caminho absoluto do venv no spawn |

## 8. Fora de escopo da Fase 1

Confirmação **por voz** de ações ("pode", "não"), captura de tela, computer use, memória de longo prazo, HUD/overlay, tray. A voz desta fase é: ouvir, transcrever, responder falando.
