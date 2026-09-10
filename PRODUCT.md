# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

<!-- Electron desktop (Windows). O renderer é web (React 19 + Tailwind 4), então
     a linguagem de design é web, não nativa — mas o produto não roda em navegador
     e não tem versão mobile web. -->

## Users

**Jean** — usuário único hoje, desenvolvedor, trabalha no Windows 11 numa máquina com RTX 4060 Ti. Fala português brasileiro. Usa microfone HyperX QuadCast S e fone de ouvido.

A situação de uso é o dia inteiro de trabalho: ele está programando, jogando, assistindo algo ou em reunião, e a Mikoshi está presente o tempo todo — não é uma ferramenta que ele "abre" para uma tarefa e fecha.

**Aberto:** o Jean marcou que outras pessoas *talvez* usem um dia (2026-08-25). Não é o caso hoje e nada foi projetado para isso — mas decisões futuras devem evitar amarrar a arquitetura ao perfil pessoal dele de forma irreversível. Multi-usuário não está desenhado nem prometido.

## Product Purpose

Uma assistente de IA pessoal que **mora no PC do Jean** e faz o trabalho acontecer sem que ele precise operar as ferramentas por baixo.

Sucesso é ele conduzir uma tarefa real num projeto — do pedido ao commit — só conversando com ela, sem abrir terminal, sem ver janela de agente, sem clicar em nada além de aprovar o que ela pede.

## Positioning

Os quatro atributos abaixo foram confirmados pelo Jean (2026-08-25) como o que a distingue de simplesmente abrir o Claude Code. Nenhum sozinho é o diferencial — é a combinação:

- **Ela media tudo.** O Jean nunca vê terminal nem janela de agente. Ela resolve onde o projeto mora, abre a sessão lá (inclusive por SSH em outra máquina), conduz, e traz de volta só o que importa.
- **Presença ambiente.** Não é um app que se abre: é uma presença que responde. Voz, wake word ("Mikoshi"), e uma camada de sobreposição na tela toda — invisível até ser chamada.
- **Local e privada.** Ouvido e voz rodam na GPU dele (Whisper `large-v3-turbo` + Kokoro `pf_dora`); o áudio do microfone não sai da máquina.
- **Trabalho real, não só conversa.** Ela conduz atividades com metodologia e trilhos — SPEC → plano aprovado → fases verificáveis → review → consolidação — não devolve respostas soltas.

## Operating Context

- **Máquina principal:** Windows 11, RTX 4060 Ti (8 GB) — usada para STT e TTS locais. O OneDrive redireciona Área de Trabalho, Documentos e Imagens; caminhos "padrão" do Windows não valem.
- **Runtime fora do repositório:** tudo que ela gera em uso mora em `~/Mikoshi/` (memória, logs, projetos, workspace, metodologia, backup) — o repositório guarda só o código.
- **Como ele fala com ela:** wake word por escuta contínua local, `Ctrl+Espaço` para falar, `Ctrl+Alt+P` como botão de pânico (mata turno, fala e execuções remotas).
- **Projetos remotos:** máquina Linux na rede local (alias `linux`), onde vive o projeto real DKT (Laravel/Vue3/Inertia). A "ponte" (`ponte/ponte-trabalho.mjs`) roda o Agent SDK **na máquina do projeto**, por SSH, com stdio JSONL.
- **Consumo:** desde 2026-08-25 tudo consome o **plano da assinatura** (Claude Max 5x, token OAuth), não saldo de API. Não existe orçamento em dinheiro no produto — o custo estimado por turno fica só no log, como instrumentação.
- **Modo discreto:** ela percebe reunião e tela cheia e cala a voz sozinha, represando avisos até passar.

## Capabilities and Constraints

**Sentidos e ações:** conversa por voz e texto; vê a tela; ouve o áudio do PC; controla mouse e teclado (nut-js); abre arquivos e URLs; cria lembretes; escreve e reescreve a própria memória; cria ferramentas próprias em runtime (`~/Mikoshi/ferramentas/`).

**Memória:** perfil, diário e procedimentos em `~/Mikoshi/memoria/`, com reflexão diária que promove fatos do diário para o perfil sozinha.

**Roteador de modelos:** escolhe Haiku/Sonnet/Opus/Fable por complexidade da ação, e pode subir no meio do turno. Política vigente (2026-08-25): Sonnet é o padrão; turno que só repassa trabalho para a ponte roda no Haiku; Opus fica reservado à geração do plano de uma atividade.

**Modo trabalho:** registro de projetos, onboarding de projeto legado, discovery real, e o ciclo de atividades com trilhos (não executa fase sem plano aprovado; não conclui atividade com fase aberta). O conhecimento de cada projeto mora em `~/Mikoshi/projetos/<apelido>/.IA/`, fora do repositório do projeto.

**Decisões de implementação — negociáveis, não compromissos** (confirmado explicitamente pelo Jean em 2026-08-25): os três mecanismos abaixo são load-bearing no código hoje, mas ele os classificou como decisões de implementação que podem ser trocadas se atrapalharem o uso. Trabalho futuro pode propor mudá-los; não são leis.
- Cartão de confirmação antes de ação irreversível (classificação em `risco.ts`); ação reversível ganha backup antes de rodar.
- STT e TTS 100% locais, sem áudio saindo da máquina.
- `setContentProtection` — ela não aparece em prints, gravações nem na própria visão dela.

**Em construção (não terminado):** a "ilha" (`docs/G7.7-OVERLAY.md`) — uma camada de sobreposição na tela inteira, invocada levando o mouse à borda superior, substituindo a janela de console e o orb do HUD. O orb hiberna (código preservado, fora do boot).

## Brand Commitments

- **Nome:** Mikoshi.
- **Idioma: português brasileiro sempre** — o único compromisso que o Jean classificou como inviolável (2026-08-25). Interface, voz e conversa, sem exceção.
- **Voz:** Kokoro, mistura `pf_dora` 0,85 + `af_nova` 0,15 em velocidade 1,0 (`voice/sidecar.py`, `TTSKokoro`) — feminina, PT-BR. `pf_dora` continua a base, escolhida de ouvido entre 20 candidatas; a mistura foi escolhida de ouvido em 2026-09-09 (`voice/ajustar_kokoro.py`). A velocidade 0,85 também foi testada nessa data e recusada de ouvido em 2026-09-10 — voltou ao padrão 1,0, só a mistura de timbre ficou.
- **Personalidade:** direta, sem rodeios. Resposta falada curta (2 a 4 frases), detalhe fica no chat. Quando não conseguiu verificar algo, diz "não consegui confirmar" em vez de narrar a tentativa. Reforçado pelo Jean três vezes (21 e 22/08/2026).
- **Tipografia estabelecida:** Rajdhani (interface) e Share Tech Mono (dado) — ver `docs/G1-HUD.md`.

## Evidence on Hand

- **Histórico de planejamento completo** em `docs/`: FASE-0/1/3, G1 (HUD), G2 (instalador), G3 (orçamento, marcado como removido), G4 (ideias), G5 (contexto e wake word), G6 (inbox), G7 + G7.6 + G7.7 (modo trabalho, atividades, ilha), ROTEADOR, PLANEJAMENTO.
- **Logs de uso real** em `~/Mikoshi/logs/` — um registro por turno com modelo, ferramentas e custo estimado. Já foram usados para corrigir o roteador com medida em vez de impressão.
- **Projeto real de trabalho:** DKT, na máquina Linux — validado ponta a ponta pela ponte.
- **Ancestral de design:** o projeto Setup-Boss (`linux:/home/jean/Documentos/setup-boss`), plataforma de vibecoding que o Jean construiu antes; a metodologia de atividades do G7.6 absorve o aprendizado dele.

**Ausências que trabalho futuro não pode inventar:** não há usuários além do Jean, não há depoimentos, clientes, benchmarks, preço, licença nem qualquer alegação de mercado. É uma ferramenta pessoal, não um produto comercial.

## Product Principles

1. **Ela media, ele não opera.** Toda ferramenta técnica por baixo (terminal, SSH, sessão de agente, arquivo de config) é responsabilidade dela. Se o Jean precisou ver o encanamento, o design falhou.
2. **Presença ambiente, não aplicativo.** Ela ocupa o mínimo de tela e atenção quando não é chamada, e está imediatamente disponível quando é. Nada de janela que rouba foco ou atrapalha o que ele está fazendo.
3. **Relato honesto.** Ela diz o que ficou de fora, o que quebrou e o que não conseguiu confirmar. Afirmação dela não vale como evidência — verificação vale.
4. **Medir em vez de achar.** Decisões sobre custo, modelo e desempenho saem de log e número, não de impressão. Foi assim que o roteador e o orçamento foram corrigidos.
5. **Reversível é livre, irreversível pergunta.** O eixo que organiza o que ela faz sozinha e o que espera ele — hoje implementado por classificação de risco e backup automático.
