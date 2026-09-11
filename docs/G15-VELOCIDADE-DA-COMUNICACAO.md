# Mikoshi — G.15: a velocidade da comunicação Jean → Mikoshi → Arquiteta

> Análise SÓ-LEITURA (2026-09-11), pedida pelo Jean: "aumentar a velocidade da comunicação entre eu → Mikoshi → Arquiteta". Este documento não editou nada em `src/`, `ponte/`, `voice/` nem `scripts/` — só mediu, leu código e leu a VPS. As decisões de mudança são do Jean; o que segue são números e opções.

**Fontes:** `C:\Users\pierr\Mikoshi\logs\2026-09-10.jsonl` (2354 linhas) e `2026-09-11.jsonl` (5778 linhas) — 8132 eventos brutos; leitura de código em `src/main/`, `src/renderer/src/audio/`, `voice/sidecar.py`, `ponte/*.mjs|*.sh`; medição direta nesta máquina (`Measure-Command`, `ping`) contra a VPS `mikoshi` (187.127.26.246); leitura só-leitura da VPS por `ssh -o BatchMode=yes mikoshi` (cat/ls em `~/atividades`, `~/backlog`). Os scripts usados estão no Apêndice.

---

## 1. O caminho, com números

### A. Jean → Mikoshi (voz)

| Trecho | Mediana | p90 | N | Fonte | Observação |
|---|---|---|---|---|---|
| STT (Whisper `large-v3-turbo`, GPU int8_float16) | 366 ms | 842 ms | 103 | log `escuta-decisao.stt_ms` | `voice/sidecar.py:60` (`MODELO_STT`), `:200` (CUDA) |
| Fim de turno (Smart Turn v2, inferência) | 35 ms | 38 ms | 524 | log `fim-de-turno.ms` | rápido — não é gargalo |
| Teto de espera semântica (silêncio puro) | — | — | constante | `gravador.ts:71` `TETO_ESPERA_SEMANTICA_MS=2000` | teto de código, não medido em log |
| Costura (fala parece inacabada) | 3000 ms (quando segura até o fim) | — | 9 eventos em 2 dias | log `costura`, `costura.ts:33` `JANELA_COSTURA_MS=3000` | raro (4 pares segurou→janela nos 2 dias, cada um ~3,0 s de atraso real: ex. `01:34:26`→`01:34:29`) |
| Especulação (turno adiantado, fala explícita) | ganho só quando "aproveitada" | tempo até cancelar: mediana 816 ms, p90 2253 ms | 18 eventos (8 disparada, 7 cancelada, 2 filtrada, **1 aproveitada**) | log `especulacao` | taxa de acerto baixa (1/8 disparos viraram ganho real) — ver §2 |
| Turno do modelo (agente completo) — haiku | 2484 ms | 13487 ms | 81 (88,0% dos turnos) | log `turno.duracaoMs` | inclui ferramentas quando há |
| Turno do modelo — sonnet | 11676 ms | 11676 ms | 2 (2,2%) | idem | amostra pequena |
| Turno do modelo — opus | 8350 ms | 19110 ms | 9 (9,8%) | idem | |
| Até o 1º token do LLM (fim de fala → 1º token) | 2371 ms | 5546 ms | 64 | log `voz-latencia.ate_primeiro_token_ms` | domina o pipeline de voz |
| Até a 1ª sentença fechada | 2320 ms | 5687 ms | 61 | log `voz-latencia.ate_primeira_sentenca_ms` | `sentencas.ts` `DivisorDeSentencas` já fatia por sentença em streaming |
| TTS (Kokoro, 1ª sentença) | 94 ms | 2630 ms | 71 | log `voz-latencia.tts_ms` | rápido na mediana; cauda longa em poucos casos (provável 1ª síntese fria) |
| **Total até áudio pronto** | **2651 ms** | **5931 ms** | 71 | log `voz-latencia.total_ate_audio_pronto_ms` | fim de fala → Mikoshi pronta para tocar |
| Espera da vez (`esperarVez`, antes de começar a falar) | não medido em log — teto de código | — | — | `reprodutor.ts:33-34` `ESPERA_VEZ_MAX_MS=6000`, passo 50 ms | sem evento próprio no log; só o teto está no código |

**O que domina A:** o tempo até o 1º token do modelo (mediana 2,37 s, p90 5,5 s) — mais que 6× o STT (366 ms) e ~68× o Smart Turn (35 ms). TTS de 1ª sentença é rápido. A proporção de modelo é 88% haiku / 2,2% sonnet / 9,8% opus (log `roteador`, 28 trocas em 2 dias, a maioria `sonnet→haiku` — "padrão leve, sobe se precisar").

### B. Mikoshi → Arquiteta (entrega e ida/volta de pergunta-resposta)

| Trecho | Mediana | N | Fonte |
|---|---|---|---|
| Handshake SSH puro (`ssh ... true`) | 387,4 ms (373,2–412,6 ms) | 10 | medido agora, `Measure-Command` |
| SSH com comando real (`cat` de arquivo pequeno) | 402,5 ms (385,9–453,8 ms) | 10 | medido agora |
| RTT de rede (ping) até a VPS | 12 ms (11–14 ms) | 10 | medido agora, `ping -n 10` |
| **Custo do handshake isolado** (SSH − RTT) | **≈ 375 ms** | — | derivado | é protocolo/criptografia, não rede — Windows OpenSSH 10.3p1 aqui, sem `ControlMaster` configurado |
| `entrega_a_arquiteta` → SSH de abertura (`sshComEntrada`, `trabalho.ts:1524,2006`) | ~1 ida SSH (handshake+prep+tmux) | — | código | prepara pasta, escreve pedido, sobe tmux — um só round-trip bloqueante |
| ...mesma chamada → SSH de acompanhamento (`tail -F`, `seguirArquivo`, `trabalho.ts:2113,2149`) | 1 processo SSH de vida longa | — | código | `ServerAliveInterval=30` — não é nova conexão, é keepalive |
| `responder_a_arquiteta` → SSH de escrita (`sshComEntrada`, `trabalho.ts:1601`) | ~1 ida SSH (handshake+`cat > arquivo`) | — | código | |
| ...VPS lendo a resposta (poll local, não SSH) | 700 ms de teto, ~350 ms em média | — | `ponte-arquiteta.mjs:40,316-333` `SENTINELA_INTERVALO_MS=700` | `setInterval` local na VPS lendo `.resposta.json` |

**Quantos processos `ssh` por ida:** `entregar_a_arquiteta` abre **2** (o de preparo e o `tail -F` que fica vivo); `responder_a_arquiteta` abre **1**; `perguntaPendente`/`avisoPendente` (checados ao reconectar) abrem **1 cada**; `sincronizarAtividadesVivas` abre **1 por projeto remoto** — mas **não é um timer de 30 s**: é disparada no boot (`index.ts:1481`, `setTimeout(…, 3000)`, uma vez) e depois de perguntas/avisos (`trabalho.ts:2345,2616`), não em intervalo fixo. **Correção a uma hipótese do pedido:** o único `setInterval` de 30 s do app (`INTERVALO_AMOSTRA_PALCO_MS`, `index.ts:413,463`) é métrica local de memória/CPU do próprio processo Electron (`app.getAppMetrics()`) — não abre SSH nenhum.

### C. Arquiteta → Jean (pergunta/aviso) e volta

| Trecho | Estimativa | Fonte |
|---|---|---|
| VPS escreve `.pergunta.json` + evento `pergunta` no JSONL | instantâneo (escrita local) | `ponte-arquiteta.mjs:290-313` |
| Entrega até o `tail -F` já aberto (quando a Mikoshi está com o canal ativo) | ~RTT (dezenas de ms) | arquitetura: `tail -F` empurra a linha nova pelo SSH já conectado |
| Entrega quando o app estava fechado/desconectado | no próximo `reconectar()` — relê o JSONL do início, marca linhas antigas como `historico:true` | `trabalho.ts:2248-2288`; exemplo real no log: pergunta feita `23:53:49` (2026-09-10), re-servida com `historico:true` às `06:02:46` (2026-09-11), junto de `trabalho-reconectado` `estado:"VIVA"` |
| Mikoshi mostra nota + fala — **passa pelo turno sintético `[arquiteta:...]`** | mediana **~2,5–2,7 s** (mesma distribuição de A: `turno.duracaoMs` + TTS) | `index.ts:1385-1410` (`aoPerguntar`) e `:1417-1450` (`aoAvisar`) chamam `enviarAoAgente(...)` — um turno de verdade, roteado por modelo, não um atalho |
| Volta: Jean responde por voz → `responder_a_arquiteta` → 1 SSH | ~400 ms (medido acima) | `trabalho.ts:828-847` (ferramenta), `:1601` (`sshComEntrada`) |
| VPS lê a resposta (poll local) | teto 700 ms, ~350 ms médio | `ponte-arquiteta.mjs:316-333` |
| Modelo da Arquiteta (condução do ciclo) | `claude-opus-5` (padrão), `claude-fable-5-1` só com "capricho" | `trabalho.ts:94,100` `MODELO_ARQUITETA`/`MODELO_ARQUITETA_CAPRICHO` |
| Modelo das fases (executor/revisor) | executor `claude-sonnet-5`, revisor `claude-opus-5` | `arquiteta.ts:48,54` `MODELO_PADRAO`/`MODELO_REVISOR` |

**O achado mais concreto de C:** a notificação "a arquiteta quer seu ok" **não** é um aviso instantâneo — ela é redigida por um modelo de verdade a cada vez (`enviarAoAgente`, sem atalho), pagando a mesma distribuição de latência da seção A (mediana ~2,5 s, p90 pode passar de 5-13 s dependendo do modelo escolhido pelo roteador). Isso responde à pergunta (d) do pedido: dá, sim, para pular o modelo numa notificação de template fixo — ver alavanca (d) abaixo.

### D. A Arquiteta em si (spec → plano → gate → fases)

Medido lendo a VPS (`~/backlog/dkt-2026-09-08-alto-consumo-de-cpu-no-banco-de-homologacao-sfa-web-desenv/`, atividade concluída, 17 fases, custo total US$ 31,70):

| Trecho | Observado |
|---|---|
| Fases 1–9 (SPEC/plano + primeiras fases, algumas em paralelo) | `01:17` → `01:46` — 29 min para 9 fases (~3,2 min/fase) |
| Gap (esperando o Jean — aprovação do plano ou ausência) | `01:46` → `11:18` — ~9,5 h de relógio, não de trabalho |
| Fases 10–17 | `11:18` → `11:58` — 40 min para 8 fases (~5 min/fase, uma com retentativa) |
| Custo por fase (2 dias, todas atividades, log local) | mediana **US$ 0,357**, p90 US$ 1,216, N=14 (`trabalho-fase-fim.custoUsd`) |
| Custo por reconexão de turno (retomada) | mediana US$ 0,270, p90 US$ 3,17, N=10 (`trabalho-turno-fim.custoUsd`) |
| Reconexão do `tail -F` sob queda de rede | fixa, **sem backoff exponencial**: `RECONEXAO_ESPERA_MS=3000` (`trabalho.ts:469`), até `RECONEXAO_MAX=40` tentativas (`:471`) — episódio real: `vigias-tail-reconectando` de `03:44:03` a `03:46:08` em 2026-09-11 (26 tentativas, ~2 min 15 s), na mesma janela um `trabalho-encerrado` com "tail encerrou (código 255)" às `03:43:50` |

**Não medido:** o tempo de cada chamada individual ao modelo dentro de uma fase (o log só grava fim de fase/turno, não granularidade por chamada de ferramenta) — precisaria instrumentar `ponte-trabalho.mjs`/`ponte-arquiteta.mjs` para isso, o que não foi feito aqui (só leitura).

---

## 2. Gargalos ranqueados (por tempo perdido no dia a dia, não por facilidade de mexer)

1. **Tempo até o 1º token do modelo, em A e C** — mediana 2,3–2,5 s, p90 5,5 s (haiku) a 19 s (opus). É o maior número do documento inteiro e se repete a CADA turno de voz e a CADA notificação da arquiteta. Não é rede nem SSH: é o modelo processando (`uso-contexto.tokens` mediana 50.881 de uma janela de 80.000 — contexto grande a cada turno é hipótese razoável para a cauda longa, mas não foi isolado por medição própria).
2. **O turno sintético `[arquiteta:...]` pagando o item 1 de novo** — toda pergunta/aviso da arquiteta refaz o mesmo custo de "esperar o modelo" só para ler uma frase de template ("a arquiteta do X quer seu ok").
3. **O handshake SSH sem multiplexação** — ~375 ms fixos por ida avulsa (`responder_a_arquiteta`, os polls de pergunta/aviso pendente, `sincronizarAtividadesVivas`). Individualmente pequeno, mas se repete em cada interação com a VPS que não está sobre o `tail -F` já aberto.
4. **A tempestade de reconexão do `tail -F`** — 2 min 15 s de tentativas a cada 3 s sem trégua, sempre que a rede cai por mais que um instante (episódio real medido no log).
5. **A costura (3 s) e o `esperarVez` (até 6 s)** — atraso deliberado, raro no uso observado (9 eventos de costura em 2 dias), então baixo impacto médio — mas quando acontece, é o atraso mais perceptível de todos (mais que o LLM).
6. **A especulação com baixa taxa de acerto** — só 1 de 8 disparos virou ganho real; as outras 7 canceladas custaram tokens (`custoDoTurnoUsd` aparece no evento `cancelada`) sem ganho de latência.

---

## 3. Alavancas

Cada uma com ganho estimado, custo e efeitos colaterais — a ordem aqui é a do pedido (a–h), não de prioridade (essa vem na §4).

**(a) Canal SSH persistente em vez de 1 `ssh` por ida**
- Ganho: ~375 ms por ida SSH avulsa (medido). Beneficia `responder_a_arquiteta`, `perguntaPendente`, `avisoPendente`, `sincronizarAtividadesVivas`, `sessaoViva`, a leitura de documentos e arquivos da VPS (`arquivosVps.ts`, `projetos.ts`) e a sincronização da mente — todas as chamadas que não estão sobre o `tail -F` já aberto. Hoje são 12 pontos de chamada (`trabalho.ts` 6, `arquivosVps.ts` 2, `projetos.ts` 2, `sincronizarMente.ts` 2).
- **`ControlMaster`/`ControlPersist` NÃO serve aqui** — testado em 2026-09-11 na revisão deste documento: o OpenSSH do Windows (10.3p1) responde `Failed to connect to new control master`; o Win32-OpenSSH não implementa o socket de controle. Portanto não é configuração.
- O caminho real: uma conexão persistente dentro do app com a biblioteca `ssh2` (Node puro, sem binário nativo; `npm view ssh2 version` = 1.17.0) — UMA conexão viva com o host, autenticada pela mesma chave de `~/.ssh`, reconectando sozinha com backoff; cada comando vira um canal `exec` na conexão (custo ~RTT, 12 ms medidos, em vez de ~387 ms). Um serviço único (`src/main/sshVps.ts`, com `executar(host, script, { entrada?, timeout })` e `fluxo(host, comando)` para o `tail -F`) substitui os 12 `execFileAsync('ssh')`/`spawn('ssh')`, mantendo os scripts remotos e a validação como estão. O `ssh.exe` do sistema continua só para o terminal embutido (`ssh -tt`, que precisa de PTY) e para o `assumir`.
- Custo: médio — um serviço novo, os 12 pontos migrados, teste seco com dublê e prova contra a VPS de verdade; o `tail -F` migra por último (é o mais sensível: a reconexão de (h) muda de lugar).
- Risco: a conexão única cair derruba todos os canais de uma vez — a reconexão com backoff e a fila de comandos pendentes precisam existir desde o primeiro dia; e `ssh2` precisa ler a config do host (`~/.ssh/config`: `HostName`, `User`, `IdentityFile`) — parsear o mínimo ou fixar no registro de projetos.

**(b) Empurrar em vez de puxar (a VPS avisando pela conexão viva, em vez de `tail -F`/polling por SSH)**
- A VPS já roda seu próprio servidor de "mesa" (WebSocket, porta 47822) via `ponte/conversa.sh`/`conversa.mjs`, systemd `mikoshi-conversa`, com Caddy na frente quando há domínio (`LEIA-ME-MESA.md`). O Windows também tem seu próprio servidor de mesa local (`src/main/mesa.ts:24` `PORTA_PADRAO=47822`) — são dois servidores hoje independentes, não um túnel entre eles.
- Ganho: elimina o `tail -F` por SSH (1 processo por canal ativo) e a lógica de reconexão com backoff fixo (`RECONEXAO_ESPERA_MS`/`RECONEXAO_MAX`) por um canal único, sempre vivo, com o próprio reconnect do WebSocket — reduziria também a tempestade de 2min15s observada.
- Custo: ALTO — é reescrever `seguirArquivo`/`reconectar` (trabalho.ts) para consumir eventos de um WS em vez de `readline` sobre `stdout` de um `tail -F`, e a VPS precisaria empurrar (hoje ela só escreve JSONL e espera alguém puxar). É a alavanca mais estrutural das oito.

**(c) Reduzir os polls e os SSH de fundo**
- Achado que muda a análise: os "30 s de atividades vivas" do pedido **não existem como SSH periódico** — o único `setInterval` de 30 s é local (`palco-desempenho`, sem SSH). `sincronizarAtividadesVivas` já é orientada a evento (boot + pergunta/aviso), não um poll constante.
- O que sobra para cortar: os SSH avulsos de checagem (`perguntaPendente`, `avisoPendente`, `sessaoViva`) fora do fluxo do `tail -F` — mas cada um já resolve com (a) sem precisar eliminá-los.
- Ganho: pequeno isolado (esses SSH já são poucos por dia no log — 4 `arquiteta-sessao`, 4 `arquiteta-perguntou` em 2 dias); a alavanca real de fundo é (a), não "ter menos polls".
- Custo: baixo, mas o ganho também é baixo — reclassificar como prioridade menor do que o pedido supunha.

**(d) O turno sintético `[arquiteta:...]` sair direto sem passar pelo modelo**
- Ganho: ~2,3–2,7 s medianos por notificação (o mesmo custo de "esperar o 1º token", que hoje se paga de novo só para ler um template). Em p90, pode passar de 5 s.
- Custo: médio — precisa de um caminho de fala que não seja `enviarAoAgente` (hoje único ponto de entrada em `index.ts:1402,1442`), preservando o texto completo no chat (que continua indo para o modelo ler depois, se quiser) mas falando/anotando o aviso curto na hora, sem turno.
- Efeito colateral: perde a paráfrase "com as suas próprias palavras" que o prompt pede hoje (`index.ts:1404,1444`) — a voz ficaria mais robótica/fixa para esse tipo de aviso específico. Um meio-termo: um banco pequeno de frases variadas por `tipo` (gate-plano/pergunta/concluida/cancelada/parada/conflito), sorteadas sem chamar modelo.

**(e) Modelo por tipo de turno — o relay da Arquiteta em haiku**
- Hoje o turno sintético já entra no roteador normal (mesma régua de qualquer turno) — o roteador já prefere haiku por padrão ("padrão leve, sobe se precisar", 11 de 28 trocas no log). Não há um caminho "mais barato que haiku" hoje além de (d) — cortar o modelo de vez.
- Ganho: marginal sobre o que já acontece (haiku já é 88% dos turnos observados).
- Custo: baixo, mas pouco a ganhar isolado de (d).

**(f) STT/TTS — streaming, tamanho do Whisper, costura e `esperarVez`**
- STT (366 ms mediana) e TTS de 1ª sentença (94 ms mediana) já não são o gargalo — `DivisorDeSentencas` (`sentencas.ts`) já fatia a resposta em streaming por sentença, e o Whisper já roda `large-v3-turbo` em GPU int8. Trocar por um modelo Whisper menor arriscaria qualidade de transcrição por um ganho que os números não sustentam (a cauda longa de STT, p90 842 ms, ainda é pequena perto do LLM).
- Costura (3 s) e `esperarVez` (teto 6 s) são deliberados (evitar cortar o Jean no meio da frase) e raros no uso observado — reduzir a janela de 3 s ganharia até 3 s nos poucos casos em que dispara, mas aumenta o risco de cortar uma fala hesitante de verdade (era o próprio motivo de a costura existir, 2026-09-10).
- Ganho: baixo e arriscado nesta seção — não é onde está o tempo perdido.
- Custo: baixo a mexer, mas o risco de qualidade (cortar fala, pior transcrição) pesa mais que o ganho.

**(g) Na VPS, a Arquiteta ler a resposta por evento (inotify/`fs.watch`) em vez de sleep**
- Hoje `perguntar()` (`ponte-arquiteta.mjs:316-333`) faz `setInterval` de 700 ms (`SENTINELA_INTERVALO_MS`, linha 40) até `.resposta.json` aparecer — mesma constante em `ponte-trabalho.mjs:47` para o sentinela de interromper.
- Ganho: até 700 ms, ~350 ms em média, por resposta do Jean — pequeno perto do total da volta (que já inclui um turno de voz completo do lado do Jean para ele FALAR a resposta antes mesmo do SSH).
- Custo: baixo — troca `setInterval` por `fs.watch(ARQUIVO_RESPOSTA_DIR, …)` com fallback de poll (watch de arquivo pode perder evento em alguns FS de rede; a VPS aqui é disco local, risco baixo).
- Efeito colateral: nenhum relevante.

**(h) Outras que os números mostraram**
- **Backoff fixo na reconexão do `tail -F`** (`RECONEXAO_ESPERA_MS=3000` sem jitter/exponencial, `trabalho.ts:469,471`): o episódio de 2026-09-11 03:43-03:46 (26 tentativas em ~2min15s) é resiliência, não velocidade no dia a dia — mas around uma queda de rede real, hoje o app fica martelando SSH por até 2 minutos (`RECONEXAO_MAX=40 × 3s = 120s`) antes de desistir. Backoff exponencial com teto reduziria o número de handshakes tentados sem mudar o tempo até desistir.
- **Tamanho do contexto por turno** (`uso-contexto.tokens` mediana 50.881 de 80.000): hipótese razoável para explicar a cauda longa de `turno.duracaoMs` (p90 13,5 s em haiku), mas **não medida diretamente** — precisaria correlacionar `tokens` com `duracaoMs` no mesmo turno, o que o log atual não permite emparelhar com segurança (eventos em linhas separadas, sem id comum). Fica como hipótese para o Jean decidir se vale instrumentar.

---

## 4. Recomendação

Não é decisão minha — só a ordem que eu seguiria, pelo par ganho/custo:

1. **(a) SSH persistente via `ssh2`** — ~375 ms de volta em toda ida SSH avulsa, todo dia (a leitura de um documento, a lista de atividades, a resposta à arquiteta). Corrigido na revisão: não é configuração (o OpenSSH do Windows não tem `ControlMaster`), é um serviço novo no app — custo médio, mas é o único jeito de ter o ganho.
2. **(g) `fs.watch` em vez do poll de 700 ms na VPS** — poucas linhas em `ponte-arquiteta.mjs`/`ponte-trabalho.mjs`, sem risco de infraestrutura nova, some com uma espera de até 700 ms toda vez que o Jean responde a arquiteta.
3. **(d) Notificação da arquiteta sem passar pelo modelo** — é a que mais economiza por evento (2,3–2,7 s medianos, o maior número medido no documento inteiro), mas é a que mais discussão merece: perde a paráfrase natural. Vale o Jean decidir se o "banco de frases" por tipo é aceitável ou se prefere manter a voz sempre gerada.

(b) — empurrar em vez de puxar — é a mudança mais bonita no papel (resolveria a tempestade de reconexão de quebra, e as três alavancas acima ficariam desnecessárias), mas é a mais cara de longe: reescreve o transporte inteiro de eventos da VPS. Não entra nas três primeiras porque o custo de engenharia não parece valer o ganho de velocidade — (a) sozinho já resolve boa parte do que (b) resolveria, por uma fração do trabalho.

---

## Apêndice — comandos e scripts usados (para repetir depois)

**Estatísticas dos logs (Node, sem dependências):**
```js
// C:\Users\pierr\AppData\Local\Temp\claude\...\scratchpad\velocidade\stats.js
// lê 2026-09-10.jsonl e 2026-09-11.jsonl de C:\Users\pierr\Mikoshi\logs,
// agrupa por `event`, calcula n/mediana/p90/min/max/média por campo numérico
// (turno.duracaoMs por modelo, voz-latencia.*, fim-de-turno.ms, escuta-decisao.*,
// especulacao.tempoAteCancelarMs, troca-modelo.duracaoMs, uso-contexto.tokens, etc.)
node stats.js
```

**Custo do handshake SSH (Windows, PowerShell), 10×:**
```powershell
1..10 | ForEach-Object {
  (Measure-Command { ssh -o BatchMode=yes mikoshi true }).TotalMilliseconds
}
```

**Custo de um comando real por SSH, 10×:**
```powershell
1..10 | ForEach-Object {
  (Measure-Command { ssh -o BatchMode=yes mikoshi "cat /home/jean/mikoshi-ponte/rodar-arquiteta.sh" | Out-Null }).TotalMilliseconds
}
```

**RTT de rede até a VPS:**
```powershell
ping -n 10 187.127.26.246
```

**Versão do SSH e confirmação de que não há ControlMaster configurado:**
```bash
ssh -V
grep -i "controlmaster\|controlpath\|controlpersist" ~/.ssh/config
```

**Leitura só-leitura da VPS (exemplos usados nesta análise):**
```bash
ssh -o BatchMode=yes mikoshi "ls -la /home/jean/atividades /home/jean/backlog"
ssh -o BatchMode=yes mikoshi "cat '/home/jean/backlog/<slug>/atividade.json'"
ssh -o BatchMode=yes mikoshi "grep -oE '^### .*\([0-9]{1,2}:[0-9]{2}\)' '/home/jean/backlog/<slug>/historico.md'"
```

**Arquivos/linhas centrais para quem for medir de novo ou implementar uma alavanca:**
- `src/main/trabalho.ts:30` (`SSH_TIMEOUT_MS`), `:94,100` (modelos da arquiteta), `:469,471` (backoff de reconexão), `:1463` (`entregarAArquiteta`), `:1549` (`responderArquiteta`), `:1618` (`perguntaPendente`), `:1643` (`avisoPendente`), `:1964` (`executarDestacado`), `:2086` (`sshComEntrada`), `:2113` (`seguirArquivo`), `:2248` (`reconectar`), `:799` (`sincronizarAtividadesVivas`)
- `src/main/index.ts:413,463` (amostragem de palco, local, 30 s), `:1385-1410` (`aoPerguntar`), `:1417-1450` (`aoAvisar`), `:1481` (boot de `sincronizarAtividadesVivas`)
- `src/main/costura.ts:33` (`JANELA_COSTURA_MS`), `src/main/especulacao.ts` (inteiro)
- `src/renderer/src/audio/gravador.ts:71` (`TETO_ESPERA_SEMANTICA_MS`)
- `src/renderer/src/audio/reprodutor.ts:33-34` (`ESPERA_VEZ_MAX_MS`/passo)
- `src/main/sentencas.ts` (`DivisorDeSentencas`)
- `voice/sidecar.py:60` (`MODELO_STT`)
- `ponte/ponte-arquiteta.mjs:40` (`SENTINELA_INTERVALO_MS`), `:290-335` (`perguntar`)
- `ponte/ponte-trabalho.mjs:47` (mesma constante)
- `src/main/mesa.ts:24` (porta 47822, PC); `ponte/conversa.sh:29` (porta 47822, VPS)
- `src/main/arquiteta.ts:48,54` (`MODELO_PADRAO`/`MODELO_REVISOR`)
