# Mikoshi — G.3: Orçamento mensal 💸 (REMOVIDO)

> ⚠️ **Este bloco foi REMOVIDO do produto em 2026-08-25.** O documento fica como registro histórico da decisão e do que foi aprendido — não descreve mais o comportamento atual.
>
> **Por quê:** no mesmo dia a Mikoshi passou a consumir o **plano da assinatura** (Max 5x, via OAuth) em vez de saldo de API — ver `env.ts` e o commit "Autenticacao: modo assinatura por padrao". Sem dinheiro de API sendo gasto, um limite mensal em dólares deixou de significar qualquer coisa: o "custo" que o SDK reporta virou estimativa de referência, e avisar aos 80% ou travar no Haiku aos 90% passou a ser teatro. Manter um medidor falso é pior que não ter medidor.
>
> **O que saiu:** `orcamento.ts`, as ferramentas `consultar_gastos`/`definir_orcamento_mensal`, o modo econômico do roteador (`emModoEconomico`), o chip e o rodapé do console, o arco do orçamento no anel externo do HUD e o tema `economico`.
>
> **O que ficou:** o custo estimado por turno continua no log de auditoria (`turn-result`, `turno`) — a instrumentação que permite comparar modelos com medida em vez de impressão continua valendo, e não custa nada. O arquivo `~/Mikoshi/config.json` (limite e avisos já registrados) fica órfão em disco, inofensivo.
>
> **O que sobreviveu como aprendizado:** o achado de que `total_cost_usd` é ACUMULADO da sessão, não do turno (documentado em `ROTEADOR.md` e ainda aplicado em `agent.ts`), e a régua de somar por `turn-result` em vez de `turno` — o tipo de erro de medição que este bloco existiu para descobrir.

---

> Ela sabe quanto custou este mês, separa uso real de teste e por modelo, e avisa sozinha ao se aproximar do limite — sem nada para clicar.
> **Critério de aceite:** o rodapé mostra o gasto do mês com o limite; ao cruzar 80% ela avisa por voz uma vez; "Mikoshi, quanto gastei esse mês?" responde com número certo; a soma bate com o console da Anthropic no fim do primeiro mês (tolerância de ~10%).

**Status:** implementado em 2026-08-22, **removido em 2026-08-25** (ver nota acima) · **Base:** roteador de modelos commitado (`808f935`); log por turno já carrega custo, modelo e uso de cache.

## 0. Decisões do Jean (2026-08-22)

- **Limite mensal: US$ 20** (não os US$ 50 que eu sugeri).
- **Ao passar de 90%: trava no Haiku** até o mês virar — não só avisar. Escolheu a opção mais estrita das duas que propus.
- **Teste conta no limite** — como eu recomendei.

Com a trava em 90%, os dois patamares de aviso por voz viraram **80% (só avisa) e 90% (avisa e trava)** — o desenho original com 80/100% foi ajustado para casar com a decisão.

## 1. Por que agora (evidência dos logs)

A pergunta que originou o roteador foi *"tem como fazer as interações mais baratas?"*. O roteador responde com um roteiro de 10 casos — que variou 43% entre duas rodadas iguais e nunca exercitou o Opus. **O número que importa é o da mistura real de pedidos do Jean**, e ele já está no log, só não é somado.

Protótipo do agregador rodado sobre os dois dias de log existentes (147 turnos):

| dia | uso real (Jean) | testes meus | total |
|---|---|---|---|
| 2026-08-21 | US$ 2,80 | — | US$ 2,80 |
| 2026-08-22 | US$ 1,05 | US$ 2,70 | US$ 3,74 |
| **acumulado** | **US$ 3,85** | **US$ 2,70** | **US$ 6,54** |

Dois achados que mudam o desenho:

- **Hoje o teste custou 2,5× o uso real.** Sem separar origem, o orçamento do Jean seria contaminado pelo meu trabalho de medição. A separação é requisito, não detalhe.
- **O custo gravado em `turno.custoUsd` é o acumulado da sessão, não o do turno.** É o mesmo erro que inflou minha primeira medição em 5× — qualquer leitor que some esse campo repete o bug. O protótipo teve que reconstruir o delta agrupando por `sessionId` e tratando 4 quedas do acumulado (reinícios do subprocesso). Isso não pode ficar por conta de quem lê.

E um furo menor: `turno.modelo` é o modelo da abertura da sessão (`session-init`), não o roteado — `turno.ts` não observa `modelo-trocado`. "Gasto por modelo" sairia errado sem corrigir.

## 2. Decisões técnicas

| Decisão | Escolha | Por quê |
|---|---|---|
| **Onde nasce o custo por turno** | No `agent.ts`, onde chega `total_cost_usd`: guarda o acumulado anterior da sessão e emite `custoDoTurno = atual − anterior` dentro de `turn-done` (além do acumulado, que a UI já usa). Sessão nova ou acumulado menor que o anterior → série nova. | Fonte única de verdade. Todo consumidor (UI, registro `turno`, orçamento, arnês) recebe o número certo; ninguém mais refaz o delta — e ninguém repete o erro. |
| **Base do orçamento** | O `turn-result` do log — não o `turno`. Mudou de plano durante a implementação: ver §5, o `turno` sozinho perdia 41 de 148 turnos de agosto. `turn-result` carrega `custoDoTurno` e `modelo` diretamente; o `turno` imediatamente seguinte (quando existe) só é consultado para saber a origem. | `turn-result` é escrito incondicionalmente a cada resultado da SDK, sem depender do estado do registrador de turno — é a fonte que não pode ficar muda. |
| **Modelo atribuído ao turno** | O que **terminou** o turno. `turno.ts` passa a observar `modelo-trocado`. | Um turno pode subir de Haiku para Sonnet no meio; o que responde (e pesa) é o último. Atribuição simples e documentada, melhor que rateio inventado. |
| **Dados anteriores a esta mudança** | Fallback dentro de `lerQuantiasDoMes`: delta de `turn-result` por `sessionId`, quando `custoDoTurno` não existe na linha. Só para os dias já gravados; some conforme saem da janela do mês. | Este mês já tinha ~US$ 6,6 gastos de verdade — mostrar zero seria mentir. |
| **Agregação** | `src/main/orcamento.ts`: no boot lê os `.jsonl` do mês corrente (arquivos são por dia local — basta o prefixo `AAAA-MM`), soma em memória por origem × modelo; depois **incrementa a cada turno finalizado**, sem reler. | Leitura única e barata; o resto é soma incremental. Mês civil em hora local, coerente com o nome dos arquivos de log. |
| **Onde guarda limite e avisos** | `~/Mikoshi/config.json` (novo): `{ orcamentoMensalUsd, avisos: { "2026-08": [80, 90] } }`. Leitura tolerante: arquivo corrompido = padrão, nunca derruba o app (mesmo padrão de `lembretes.json`). | Hoje não há config persistida além de `estado.json`/`lembretes.json` (autostart mora no atalho da pasta Startup). Os patamares avisados ficam por mês: não repete a cada boot, e reseta sozinho no dia 1. |
| **Limite padrão** | **US$ 20/mês**, aviso aos **80%** e trava no Haiku aos **90%**. Ajustável por voz e na UI. | **Decisão do Jean** (2026-08-22) — mais apertado que os US$ 50 que sugeri, e mais estrito que "só avisar". |
| **O que conta no limite** | **Tudo** — teste incluso. A UI mostra "dos quais US$ X em testes". | Decisão do Jean, como eu recomendei: o limite é sobre o que a Anthropic cobra, e ela cobra os testes também. |
| **Ao passar de 90%** | **Trava o roteador no Haiku** até o mês virar — não só avisa. `agent.ts` consulta `emModoEconomico()` a cada decisão de roteamento; sobrepõe até um pedido explícito de Opus ("pensa com calma"). `MIKOSHI_MODEL` continua sendo a única válvula de escape, por ser uma decisão pontual e explícita do Jean, fora do roteador. | Decisão do Jean, a mais estrita das duas que propus. Risco documentado em §6: também trava tarefas de código/PC, não só conversa. |
| **Canal do aviso** | O mesmo do lembrete: `mainWindow.show()` + `falar()` + nota no chat, mais um registro `orcamento-aviso` no log de auditoria (faltava no primeiro rascunho — sem ele não dava para confirmar que o aviso disparou de verdade, só que o patamar tinha sido marcado). | Já existe, já é "ela procura o Jean". Nenhum botão, nenhuma janela nova. |
| **Por voz** | Duas ferramentas MCP: `consultar_gastos` (leitura, **livre**) e `definir_orcamento_mensal` (escreve config, **reversível** → livre, sem confirmação). Entram em `FERRAMENTAS_MIKOSHI_LIVRES`; `scripts/verificar-ferramentas.mjs` cobra. Seção curta no system prompt nomeando as duas — adicionada depois que o teste pegou o Haiku usando `lembrar` em vez de `definir_orcamento_mensal` uma vez (§5). | Princípio do projeto: *"não quero precisar clicar em um botão"*. "Quanto gastei?" e "meu limite é 30 dólares" são conversa, não configuração. |
| **Tabela de preços** | **Não mantemos.** O número é o `total_cost_usd` do SDK. | Já existe e acompanha os modelos; manter tabela própria (inclusive o promocional do Sonnet até 31/08) é fonte de divergência. Ressalva em §6. |

## 3. Etapas

| Etapa | O que | Onde | Testes |
|---|---|---|---|
| **3.1 Delta na origem** | `agent.ts` guarda `custoAcumuladoSessao`; `turn-result`/`turn-done` ganham `custoDoTurno`; reinício/queda do acumulado abre série nova; reset explícito no `session-init`. `turno.ts` grava `custoDoTurno` e passa a observar `modelo-trocado`. Arnês (`testar-modelo.mjs`) usa `custoDoTurno` em vez de recalcular. | `agent.ts`, `turno.ts`, `shared/types.ts`, `scripts/testar-modelo.mjs` | delta correto em sequência; sessão nova zera; acumulado que cai → série nova; modelo do turno = o que terminou (sobe Haiku→Sonnet no meio, registra Sonnet) |
| **3.2 Agregador** | `orcamento.ts`: `lerQuantiasDoMes()` varre os `.jsonl` do mês a partir do `turn-result` (ver §5 — mudou de `turno` para `turn-result` no meio da implementação), `registrar()` incrementa em memória, `resumo()` devolve `{ mes, totalUsd, realUsd, testeUsd, porModelo, limiteUsd, fracao }`. **Cortado do escopo original:** `porDia` (soma por dia) — não pedido no critério de aceite, fácil de adicionar depois se fizer falta. | `src/main/orcamento.ts` | 25 asserções: soma por origem/modelo; formato novo e antigo juntos; turno órfão (o bug de verdade); linha e arquivo corrompidos; mês virando com relógio injetado; config persistindo entre instâncias |
| **3.3 Config** | Config vive dentro da própria `Orcamento` (não um arquivo `config.ts` separado como o plano original previa): leitura tolerante, `orcamentoMensalUsd` (padrão 20) e `avisos` por mês. | `src/main/orcamento.ts` | padrão quando ausente/corrompido; grava e relê numa instância nova; avisos por mês não vazam para o seguinte |
| **3.4 Avisos** | A cada turno finalizado, se a fração cruzou 80% ou 90% e o patamar ainda não foi avisado no mês: marca, `auditoria.write('orcamento-aviso', ...)`, `mainWindow.show()`, `falar(...)`, nota no chat, evento `orcamento` para a UI. | `index.ts` (`tratarOrcamentoPosTurno`, mesmo padrão do lembrete) | dispara uma vez por patamar; não dispara de novo depois de marcado; salto direto a 95% avisa os dois patamares, o mais urgente (90) primeiro |
| **3.5 UI** | Rodapé: `sessão US$ 0,04 · mês US$ 6,70 / 20` com cor por faixa (cinza → âmbar ≥80% → vermelho ≥100%); chip no cabeçalho com o mesmo número, tooltip com divisão por modelo e testes, clicável para editar o limite. Tooltip do tray: `Mikoshi · US$ 6,70 este mês`. Evento `{ kind: 'orcamento', resumo }` pedido no mount (mesmo padrão do autostart) e emitido a cada turno. | `App.tsx`, `types.ts`, `preload`, `index.ts` (`atualizarTray`) | visual — Jean confere no app; dado por trás confirmado pelo arnês |
| **3.6 Por voz** | `consultar_gastos` e `definir_orcamento_mensal` no servidor MCP dela; ambas na lista de livres; seção "ORÇAMENTO" no system prompt. | `agent.ts` (ferramentas + prompt), `risco.ts` (lista) | `verificar-ferramentas.mjs` passa; confirmado ao vivo pelo arnês, incluindo o modo econômico travando um pedido explícito de Opus |
| **3.7 Relatório CLI** | **Não implementado.** | — | O chip do cabeçalho com tooltip por modelo já cobre a necessidade; sem pedido concreto para justificar mais um script. |

Ordem seguida: 3.1 → 3.2 → 3.3 → 3.4 → 3.5 → 3.6, num único dia (2026-08-22) — a etapa 3.2 exigiu uma segunda passada no meio do caminho (ver §5).

## 4. Verificação feita

1. `npm run typecheck` limpo; 25 asserções em `testar-orcamento.mjs` (agregação, mês virando, arquivo/linha corrompidos, config persistindo); 31 testes do roteador continuam passando; `scripts/verificar-ferramentas.mjs` OK (22 ferramentas, as 2 novas incluídas).
2. App no ar: rodapé mostra sessão + mês/limite; chip no cabeçalho com tooltip por modelo, editável.
3. Pelo arnês: *"quanto eu gastei esse mês?"* → `consultar_gastos`, número batendo com o log. *"meu limite é X"* → `definir_orcamento_mensal`, `config.json` gravado, chip muda.
4. Modo econômico forçado de verdade: limite temporário em US$ 6,50 (gasto real do mês já passava disso) → aviso de 80% e 90% disparou e ficou no log (`orcamento-aviso`); pedido explícito *"analisa a fundo, com cuidado: implementa uma função"* — que normalmente fixa Opus — **ficou no Haiku**, com o roteador registrando `"orçamento do mês passou de 90% (seria: o Jean pediu capricho)"`. Comportamento confirmado, não só lido no código.
5. Limite devolvido a US$ 20 e avisos do mês zerados antes de terminar — o valor de teste não fica contaminando o orçamento real.

## 5. Bugs encontrados testando (não só no papel)

- **41 de 148 turnos de agosto não seriam contados.** `RegistradorDeTurno.finalizar()` não escreve o evento `turno` quando não reconhece um turno em andamento (`this.atual` nulo) — acontece quando o app é encerrado no meio de um turno e a sessão retomada recebe um resultado tardio. A primeira versão do agregador somava pelo `turno`, e o teste contra os logs REAIS (não só sintéticos) pegou a diferença: US$ 2,94 contra um esperado de ~US$ 6,6. Corrigido trocando a fonte primária para `turn-result` — escrito incondicionalmente por `agent.ts` a cada resultado da SDK, nunca depende do estado do registrador — consultando o `turno` seguinte (quando existe) só para saber a origem (jean/teste).
- **A Mikoshi "leu" o `?` do modelo desconhecido e inventou "Opus".** Turnos de antes desta instrumentação existir não têm `modelo` gravado; o agregador rotula esse balde como `'?'`. Perguntada sobre os gastos, ela (Haiku) preencheu a lacuna sozinha e respondeu "Opus: US$ 5,27" — nenhum dado dizia isso. Corrigido rotulando por extenso ("de antes deste registro existir") em vez de deixar um símbolo ambíguo para o modelo interpretar.
- **Haiku, já em modo econômico, escolheu a ferramenta errada uma vez.** Pedido para mudar o limite via `lembrar` (memória geral) em vez de `definir_orcamento_mensal` — não gravou o novo limite, só uma linha solta no perfil. Aconteceu uma vez em quatro tentativas; as outras três usaram a ferramenta certa. Não é uma falha sistemática, mas é o tipo de coisa que o modo econômico pode tornar mais comum (é exatamente a troca de qualidade por custo que o Jean pediu) — vale observar se voltar a acontecer em uso real.

## 6. Ressalvas e riscos

| Risco | Mitigação |
|---|---|
| `total_cost_usd` do SDK é **estimativa calculada localmente** pela tabela de preços do Claude Code, não a fatura. Pode divergir (arredondamento, cache, promoções). | Critério de aceite inclui conferir contra o console da Anthropic no fim do primeiro mês; se a diferença passar de ~10%, investigar antes de confiar no alerta. |
| Logs de dias anteriores sem `custoDoTurno` dependem do fallback por `sessionId` dentro de `lerQuantiasDoMes`. | Fallback coberto por 25 asserções (incluindo o caso do turno órfão, §5) e validado contra os logs reais de agosto. Morre sozinho conforme os logs antigos saem da janela do mês. |
| Turno que sobe de modelo no meio é atribuído só ao modelo final. | Documentado; "gasto por modelo" é orientativo, o total é exato. |
| Mês vira enquanto o app está aberto. | `resumo()` recalcula a chave do mês a cada chamada; virou o dia 1, começa limpo e os patamares de aviso são os do mês novo. Testado com relógio injetado (`agora`), sem depender do relógio real. |
| Dois processos gravando o log no mesmo segundo (arnês + Jean). | Já acontece hoje; `appendFileSync` linha a linha, e o agregador pula linha inválida. |
| Modo econômico trava TUDO no Haiku, inclusive edição de código e controle do PC. | Decisão explícita do Jean ("trava no Haiku"), não uma escolha minha — mas vale registrar: perto do fim de um mês apertado, uma tarefa de código ou um clique no PC também sai no modelo mais fraco, não só a conversa. Se isso incomodar na prática, dá para abrir uma exceção (ex.: `trabalhar_no_projeto` e `controlar_o_pc` continuam escalando mesmo em modo econômico) — não implementado agora porque não foi pedido. |

## 7. Fora deste plano

- Bloqueio duro ao passar do limite — o Jean escolheu travar no Haiku, não bloquear.
- Custo do Whisper/Kokoro (GPU local, R$ 0 — nada a somar).
- Previsão ("neste ritmo fecha o mês em US$ X") — fácil de adicionar depois sobre os totais por dia, mas não é o critério.
- Exceção do modo econômico para tarefas de código/PC (ver risco em §6) — não implementado porque não foi pedido.
- Painel/HUD (G.1) e instalador (G.2) — blocos próprios.
