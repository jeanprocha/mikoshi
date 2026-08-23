# Mikoshi — G.2: Instalador 📦

> Instalar a Mikoshi numa máquina Windows sem Node, sem VS Code, sem `npm run dev` — um zip, um duplo clique, e ela sobe, provisiona a própria voz e passa a iniciar com o Windows.
> **Critério de aceite** (o da Fase 4, "usar todo dia sem abrir o VS Code"): a partir de um zip, numa máquina limpa, (1) ela abre e conversa por texto em menos de 1 minuto; (2) a voz fica pronta sozinha depois do primeiro uso, com progresso visível; (3) inicia com o Windows se o Jean marcar; (4) desinstala sem deixar lixo; (5) **roda com o Smart App Control ligado**, como está na máquina do Jean.

**Status:** planejado em 2026-08-23, sobre dois spikes medidos (§1). Nada implementado ainda.

## 0. Por que agora

Hoje a Mikoshi sobe por `npm run dev`/`start` a partir do repositório, com um venv Python de 7 GB criado à mão e um `.vbs` que chama o `npm`. Funciona na máquina do Jean porque ele é o desenvolvedor. O critério da Fase 4 é justamente o contrário: usar sem ser desenvolvedor. O HUD (G.1) está no ar; o orçamento (G.3) está no ar; o que falta para "usar todo dia" é isto.

## 1. O que os spikes provaram (medido, não lido)

Dois builds reais com `electron-builder --dir` e dois testes ao vivo na máquina do Jean (Windows 11 26200, **Smart App Control ligado** — `VerifiedAndReputablePolicyState = 1`).

| Pergunta | Resultado |
|---|---|
| O app empacota com a config atual? | Sim, mas **errado**: `files` não exclui `voice/`, então o `voice/.venv` inteiro (7 GB, 28.102 entradas) foi parar dentro do `app.asar`. Total: 7,6 GB. |
| E com `files` em allowlist (`out/**`, `package.json`)? | **664 MB**: `app.asar` 17 MB + `app.asar.unpacked` 322 MB + runtime do Electron ~300 MB + `resources/voice` 1 MB (só os scripts). |
| O electron-builder sabe o que desempacotar do asar? | Sim, sozinho (`smartUnpack`): o `claude.exe` do Agent SDK (334 MB — o SDK 0.3.x ficou **binário nativo por plataforma**, não é mais um `cli.js`), o `libnut.node` do nut.js e os `.exe` do `clipboardy` saíram para `app.asar.unpacked` sem configuração. |
| **O Windows do Jean deixa rodar?** | O `mikoshi.exe` gerado pelo build padrão foi **bloqueado** com *"Uma política de Controle de Aplicativo bloqueou este arquivo"* (evento 3077 no log Microsoft-Windows-CodeIntegrity). Não é o aviso do SmartScreen que se clica para passar — é bloqueio. |
| Por quê? | O electron-builder **edita** o `electron.exe` (ícone, nome, versão) e o binário vira único e desconhecido; sem assinatura, o Smart App Control recusa. O `electron.exe` original **também não é assinado** — mas roda (reputação de hash distribuído em massa: é o que sobe no `npm run dev` todo dia). O `claude.exe` é assinado pela Anthropic, PBC; o `python.exe` pela Python Software Foundation — os dois passam. |
| Saída sem certificado? | **`win.signAndEditExecutable: false`** — o exe fica com os bytes do Electron (só o recurso de integridade do asar é escrito). Testado ao vivo: subiu, 5 processos, arnês no ar, **zero** novos eventos de bloqueio. Uma rodada só; cada build futuro precisa repetir o teste de fumaça (§3.5). |
| **O Agent SDK funciona empacotado?** | **Não, do jeito que está**: o SDK resolve o binário por `require.resolve` e recebe um caminho *dentro* do `app.asar`; `spawn` não executa de dentro de asar. Erro reproduzido ao vivo: *"Claude Code native binary at …app.asar\…\claude.exe exists but failed to launch"*. A correção é passar `pathToClaudeCodeExecutable` trocando `app.asar` por `app.asar.unpacked` (o mesmo que a comunidade relata). |
| O sidecar de voz empacotado? | O app achou `resources/voice/sidecar.py` (o `raizProjeto` resolve para `resources/` quando empacotado — certo), rodou o `python` do PATH, falhou em `ModuleNotFoundError: numpy` e **degradou com elegância**: chat segue, `voz-encerrado` no log. É o comportamento certo — e prova que o que falta é o provisionamento (§2.3). |
| PowerShell sob o Smart App Control? | `FullLanguage` — scripts `.ps1` rodam normais (é como o atalho de hoje é criado). |

O que ainda **não** foi medido e vira etapa própria: o custo real de provisionar a voz (download + instalação) e se `kokoro-onnx` entrega a mesma voz `pf_dora` sem o torch (§3.0).

## 2. Decisões técnicas

### 2.1 Formato: zip + script, não instalador `.exe`

| Opção | Veredito |
|---|---|
| NSIS (`Mikoshi-setup.exe`, padrão do electron-builder) | **Rejeitada enquanto o Smart App Control estiver ligado**: o stub do instalador é um `.exe` único e sem assinatura — a mesma classe do `mikoshi.exe` que foi bloqueado. Não testado de propósito (não vou rodar um instalador na máquina do Jean para ver ser bloqueado); fica registrado como esperado, não provado. |
| MSIX com certificado autoassinado | Exige instalar o certificado na raiz confiável da máquina — mudança de segurança do sistema, e não é certo que o Smart App Control aceite. Não. |
| Certificado de assinatura (OV) | Resolve de vez: *"se o app é assinado com certificado válido, é permitido"* ([Microsoft](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)). Custo US$ 200–400/ano com HSM/token obrigatório; o Azure Artifact Signing (US$ 9,99/mês) **não aceita Brasil** (restrito a EUA/Canadá/UE/Reino Unido). Para um app de uso pessoal, não se justifica agora. |
| **Zip + `instalar.ps1`** | **Escolhida.** O zip sai do próprio electron-builder (`win.target: zip`, exe com bytes originais). O script copia para `%LOCALAPPDATA%\Programs\Mikoshi` (pasta do usuário, sem admin, gravável), cria os atalhos (área de trabalho, menu Iniciar, e Inicializar se pedido), registra em "Aplicativos instalados" (`HKCU\…\Uninstall\Mikoshi`, para desinstalar pelo Windows), e abre. `desinstalar.ps1` desfaz — e **pergunta** antes de apagar `~/Mikoshi` (é a memória dela) e `%LOCALAPPDATA%\Mikoshi` (Python + modelos, gigabytes). |

Se o Jean decidir desligar o Smart App Control (§5), o NSIS volta a ser opção — mas desligar é **irreversível** sem reinstalar o Windows, então é decisão dele, não padrão do plano.

### 2.2 O executável e os caminhos em modo empacotado

- `signAndEditExecutable: false`. Consequências cosméticas: o arquivo `.exe` no Explorer tem o ícone do Electron, e o Gerenciador de Tarefas mostra "Electron" na descrição. O ícone da janela/barra de tarefas vem de `BrowserWindow({ icon })` — hoje só está definido no Linux; passa a valer no Windows também. O atalho usa `resources/icon.ico` (entra por `extraResources`).
- **SDK**: `pathToClaudeCodeExecutable` calculado em `agent.ts` só quando `app.isPackaged`: resolve o pacote `@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe` e troca `app.asar` por `app.asar.unpacked`. Em dev nada muda.
- **Autostart**: `definirAutostart` hoje aponta o atalho da Inicializar para `wscript iniciar-mikoshi.vbs` na raiz do repo. Empacotado, aponta para `process.execPath` (o `mikoshi.exe` instalado). Mesma função, dois alvos.
- **Voz**: `voice.ts` procura o Python em `<raiz>/voice/.venv` — em dev continua; empacotado, procura em `%LOCALAPPDATA%\Mikoshi\voice\.venv\Scripts\python.exe` (criado pelo provisionador, §2.3). `PYTHONDONTWRITEBYTECODE=1` no ambiente do sidecar (senão ele grava `__pycache__` dentro de `resources/`). A pasta de modelos do Piper (`BASE/modelos`) e o cache do Hugging Face (`HF_HOME`) passam a apontar para `%LOCALAPPDATA%\Mikoshi\modelos` — tudo que é baixado mora num lugar só, e o desinstalador sabe onde.
- `extraResources`: `voice/` **só com** `sidecar.py`, `cuda_dlls.py` e os `requirements` — os `smoke_*.py`, `gerar_*.py`, `teste_*.py` ficam no repo. Mais `build/icon.ico`.
- `publish:` sai do `electron-builder.yml` (aponta para `example.com`; sem auto-update na v1, §6).

### 2.3 Provisionar a voz no primeiro uso — sem Node, sem pip no PATH, sem CUDA Toolkit

O que a voz precisa, e de onde vem, **sem exigir nada pré-instalado**:

| Peça | De onde | Tamanho | Assinado? |
|---|---|---|---|
| Python 3.12 | Se já existe na máquina (o Jean tem o da PSF em `%LOCALAPPDATA%\Programs\Python\Python312`): usa. Se não: **pacote embeddable da PSF** (`python-3.12.x-embed-amd64.zip`, ~11 MB) descompactado em `%LOCALAPPDATA%\Mikoshi\python`, com a linha `import site` destravada no `._pth` e `get-pip.py`. | 11 MB | **Sim (PSF)** — é o que passa no Smart App Control hoje |
| Pacotes | `pip install -r requirements-<perfil>.txt` dentro de um venv em `%LOCALAPPDATA%\Mikoshi\voice\.venv` | ver perfis | DLLs de wheels já rodam hoje sob o SAC |
| Whisper `large-v3-turbo` + Kokoro | Hugging Face Hub, como hoje, mas com `HF_HOME` dentro de `%LOCALAPPDATA%\Mikoshi\modelos` | 1,9 GB | — |

Por que **não** `uv` nem `python-build-standalone`: o Python que o `uv` instala não é o da PSF e **não é assinado** — sob o Smart App Control isso é uma aposta; o da PSF é certeza (medido: `Valid | CN=Python Software Foundation`). Por que não PyInstaller/Nuitka: congelar o torch dá uma pasta de 5 GB frágil com as DLLs de CUDA, e não resolve o tamanho. O embeddable da PSF + pip é o caminho chato e seguro.

**Dois perfis**, escolhidos por detecção de GPU NVIDIA (`nvidia-smi` presente ou não):

| Perfil | Conteúdo | Download estimado |
|---|---|---|
| `gpu` (hoje) | torch cu129 (4,6 GB instalado) + nvidia cublas/cudnn (1,6 GB) + faster-whisper + kokoro | **~6,5 GB** com modelos |
| `gpu` se o spike §3.0 aprovar kokoro-onnx | nvidia cublas/cudnn (1,6 GB, que o faster-whisper já exige) + onnxruntime-gpu (~250 MB) + faster-whisper + kokoro-onnx | **~3,8 GB** com modelos — **sem torch** |
| `cpu` | faster-whisper int8 + kokoro-onnx CPU | ~2,5 GB com modelos |

O torch existe no venv de hoje **só** para o Kokoro (o faster-whisper roda em CTranslate2, sem torch). Se o `kokoro-onnx` entregar a `pf_dora` com a mesma qualidade e latência aceitável na GPU, o instalador fica 2,7 GB menor e o primeiro uso minutos mais rápido — por isso é a etapa zero, medida antes de decidir.

**Experiência do primeiro uso** (critério 2): o chat funciona na hora. A voz aparece "provisionando…" na barra de voz e o HUD fica em `trabalhando`; o provisionador (`src/main/provisionador.ts`) emite notas de progresso ("baixando Python", "instalando pacotes 3/9", "baixando modelo de voz") e a Mikoshi avisa por texto quando terminar — não por voz, ainda não tem. Resumível: cada passo deixa marca em `%LOCALAPPDATA%\Mikoshi\voice\estado.json`; fechar o app no meio e reabrir continua de onde parou. Falha em qualquer passo = voz indisponível com a causa no log, chat intacto (o `VoiceService` já é opcional por desenho).

### 2.4 O que NÃO precisa existir na máquina

Node/npm (o Electron traz o Node; o Agent SDK é binário nativo), CUDA Toolkit (vem por wheel), ffmpeg (o faster-whisper decodifica via PyAV), espeak-ng (vem por `espeakng-loader`). **Só** o driver NVIDIA, para o perfil `gpu`.

## 3. Etapas

| Etapa | O que | Onde | Como se prova |
|---|---|---|---|
| **3.0 Spike kokoro-onnx** | Medir `pf_dora` via `kokoro-onnx` (CPU e `onnxruntime-gpu`) contra o Kokoro/torch atual: latência por sentença e qualidade de ouvido (o Jean escolheu a voz de ouvido; a decisão de trocar o motor também é dele). | `voice/smoke_kokoro_onnx.py` (repo), resultado em §7 | tabela de latência; amostras lado a lado para o Jean ouvir; **decide** o perfil `gpu` de §2.3 |
| **3.1 Empacotamento certo** | `electron-builder.yml`: `files` allowlist, `extraResources` (voice filtrado + `icon.ico`), `win.target: zip`, `signAndEditExecutable: false`, sem `publish`. `npm run build:win` gera `dist/Mikoshi-<versão>-win.zip`. | `electron-builder.yml`, `package.json` | tamanho ≈ 660 MB antes de comprimir; `claude.exe` e `libnut.node` em `app.asar.unpacked`; `voice/.venv` **ausente** do asar (o `listar-asar` do spike vira `scripts/verificar-pacote.mjs`) |
| **3.2 Caminhos empacotados** | `pathToClaudeCodeExecutable` (agent.ts); `BrowserWindow.icon` no Windows; `definirAutostart` → `process.execPath`; `voice.ts` → Python em `%LOCALAPPDATA%\Mikoshi`; `PYTHONDONTWRITEBYTECODE`; `HF_HOME`/`MIKOSHI_MODELOS_DIR`; `raizProjeto` documentado. | `agent.ts`, `index.ts`, `voice.ts`, `sidecar.py` | o teste do spike (asar via `electron.exe` + arnês) passa a **responder** em vez de falhar no `claude.exe`; rodar empacotado cria `~/Mikoshi/*` e nada em `resources/` |
| **3.3 Provisionador** | `src/main/provisionador.ts`: detectar Python → embeddable PSF se preciso → venv → `pip install -r requirements-<perfil>.txt` → aquecer modelos (primeiro boot do sidecar baixa do HF). Eventos de progresso para console e HUD; `estado.json` resumível; `MIKOSHI_VOZ_PERFIL=cpu|gpu` para forçar. `requirements-gpu.txt`/`requirements-cpu.txt` congelados com versões exatas (os de hoje não travam `torch`, que "precisa ser instalado à parte" — o provisionador não pode depender de instrução para humano). | `main/provisionador.ts`, `voice/requirements-*.txt`, `types.ts` (evento `provisionamento`) | unitário do estado resumível (passo a passo, falha no meio, reinício continua); ao vivo: apagar `%LOCALAPPDATA%\Mikoshi` e ver a voz voltar sozinha, com tempo total medido |
| **3.4 Scripts de instalação** | `instalar.ps1`/`.cmd` (dentro do zip): copia, atalhos, registro em "Aplicativos instalados", `-Inicializar` opcional, abre. `desinstalar.ps1`: o inverso, perguntando sobre `~/Mikoshi` e `%LOCALAPPDATA%\Mikoshi`. Versão no nome do zip e no registro; "atualizar" = rodar `instalar.ps1` do zip novo por cima (o script para a Mikoshi antes). | `instalador/` (repo), copiados para o zip por `extraFiles` | instalar, ver em Configurações › Aplicativos, desinstalar, conferir que não sobrou nada |
| **3.5 Teste em máquina limpa** | **Windows Sandbox** (Win11 Pro do Jean tem): instala do zip, conversa por texto, provisiona perfil `cpu` (o Sandbox não tem GPU), desinstala. Teste de fumaça do Smart App Control a cada build: `Start-Process` do exe + zero eventos 3077 no CodeIntegrity (o mesmo script do spike, em `scripts/fumaca-empacotado.ps1`). | `scripts/`, `docs/INSTALAR.md` | checklist do critério de aceite, 5 itens, com tempos |
| **3.6 Documentar** | `docs/INSTALAR.md` (para um humano: baixar, rodar, o que esperar, quanto baixa) e atualizar `PLANEJAMENTO.md` (Fase 4) + `PLANO-RESTANTE.md`. | `docs/` | — |

Ordem: 3.0 → 3.1 → 3.2 → 3.3 → 3.4 → 3.5 → 3.6. A 3.0 é meio dia e decide o tamanho de tudo. 3.1–3.2 é um dia e já dá um zip que conversa. 3.3 é o grosso (um a dois dias, por causa do tempo de download em cada teste). 3.4–3.6 um dia.

## 4. Riscos

| Risco | Mitigação |
|---|---|
| O Smart App Control passa a bloquear o exe com bytes originais numa atualização do Windows ou do Electron (a liberação é por reputação, não por regra nossa). | Teste de fumaça em cada build (3.5). Se bloquear: decisão do Jean entre certificado OV e desligar o SAC — os dois são decisões de dinheiro/segurança, não de código. |
| Uma rodada só do teste "bytes originais passam". | Repetir em 3.1 e 3.5; registrar em §7 quantas vezes passou. |
| Download do primeiro uso: 3,8–6,5 GB. Conexão lenta = voz demora, e um download interrompido precisa continuar. | Resumível por passo (3.3); o chat não depende disso; o Jean vê o progresso. Se 3.0 aprovar kokoro-onnx, cai 2,7 GB. |
| Wheels de DLL (torch/onnxruntime/nvidia) sob o Smart App Control numa máquina **nova** (aqui já rodam, mas talvez por reputação acumulada). | O teste no Sandbox (3.5) cobre o perfil `cpu`; o `gpu` só se prova na máquina do Jean ou em outra com NVIDIA. Registrar como limite do teste. |
| `pip` do embeddable é frágil (`._pth`, sem `venv`). | Se der trabalho: usar o **instalador silencioso da PSF** (`/quiet InstallAllUsers=0 PrependPath=0`, também assinado) em vez do embeddable — mesma confiança, caminho mais comum. Decidir na 3.3, não agora. |
| `raizProjeto` vira `resources/` e algo ainda escreve lá (`__pycache__`, modelos do Piper). | 3.2 fecha os dois; teste "nada em `resources/` muda depois de um dia de uso". |
| O `claude.exe` do SDK muda de nome/local numa versão futura. | `pathToClaudeCodeExecutable` resolve pelo pacote, não por caminho fixo; teste de fumaça pega. |
| Sem auto-update, o Jean esquece de atualizar. | Fora da v1 (§6); o console pode avisar "há versão nova" lendo um JSON do GitHub — simples, sem baixar exe nenhum. Depois. |

## 5. Decisões do Jean

1. **Smart App Control**: manter ligado e distribuir **zip + script** (recomendação — não mexe em segurança, não custa nada, testado), ou desligar (irreversível) e voltar ao instalador `.exe` clássico?
2. **Motor de TTS**: se o spike 3.0 mostrar que `kokoro-onnx` reproduz a `pf_dora` com qualidade igual e latência aceitável, **trocar** (instalador 2,7 GB menor, sem torch)? Você escolheu a voz de ouvido; a troca de motor merece o mesmo ouvido.
3. **Onde** guardar Python + modelos: `%LOCALAPPDATA%\Mikoshi` (recomendação: padrão do Windows para dado de app por usuário; o desinstalador sabe onde) ou dentro de `~/Mikoshi` junto com a memória dela?
4. **Perfil `cpu`** vale a pena (máquina sem NVIDIA, voz mais lenta) ou a v1 é só GPU?

## 6. Fora deste plano

- Auto-update (`electron-updater`): com o SAC ligado, um exe baixado seria bloqueado igual; a atualização é trocar o zip. Um aviso "versão nova" lendo JSON é o máximo desta fase.
- Certificado de assinatura pago.
- Mac/Linux (a config do electron-builder tem seções, mas a Mikoshi é Windows — PowerShell, registro, nut.js win32).
- Instalação por máquina (Program Files, admin) e multiusuário.
- Loja da Microsoft / MSIX / winget.

## 7. Resultados (preencher durante a execução)

- Spike kokoro-onnx: —
- Tamanho do zip: —
- Tempo de provisionamento (perfil/conexão): —
- Teste de fumaça do Smart App Control: 1 passagem (2026-08-23, build de teste, `signAndEditExecutable: false`)
- Sandbox: —

## 8. Referências

- [electron-builder — Configuration](https://www.electron.build/docs/configuration/) · [NSIS](https://www.electron.build/docs/nsis/) · [Windows](https://www.electron.build/docs/win/) · [Code Signing for Windows](https://www.electron.build/docs/features/code-signing/code-signing-win/)
- [Microsoft — Code signing options for Windows app developers](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) · [Electron — Code Signing](https://www.electronjs.org/docs/latest/tutorial/code-signing) · [Azure Artifact Signing — elegibilidade e preço](https://melatonin.dev/blog/code-signing-on-windows-with-azure-trusted-signing/)
- [Claude Agent SDK — pitfalls (asar, `pathToClaudeCodeExecutable`)](https://liruifengv.com/posts/claude-agent-sdk-pitfalls-en/) · [claude-agent-sdk-starter (Electron)](https://github.com/vanzan01/claude-agent-sdk-starter)
- [Empacotar Python com Electron (extraResources, pastas graváveis)](https://medium.com/red-buffer/electron-builder-packaging-electron-nodejs-application-along-with-flask-app-for-windows-fc26f5a29870) · [pip com o Python embeddable](https://dev.to/vast-cow/using-pip-with-windows-python-embeddable-3ali)
- [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) (MIT; `[gpu]` extra) · [Kokoro-82M — VOICES.md](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md) (`pf_dora`, `pm_alex`, `pm_santa`; G2P por espeak-ng `pt-br`)
- [uv — Python versions](https://docs.astral.sh/uv/concepts/python-versions/) (considerado e descartado por causa da assinatura, §2.3)
