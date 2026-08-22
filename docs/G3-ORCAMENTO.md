# Mikoshi — G.3: Orçamento mensal 💸

> Ela sabe quanto custou este mês, separa uso real de teste e por modelo, e avisa sozinha ao se aproximar do limite — sem nada para clicar.
> **Critério de aceite:** o rodapé mostra o gasto do mês com o limite; ao cruzar 80% ela avisa por voz uma vez; "Mikoshi, quanto gastei esse mês?" responde com número certo; a soma bate com o console da Anthropic no fim do primeiro mês (tolerância de ~10%).

**Status:** planejado em 2026-08-22 · **Base:** roteador de modelos commitado (`808f935`); log por turno já carrega custo, modelo e uso de cache.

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
| **Base do orçamento** | O registro `turno` do log (já tem `origem` jean/teste, `ferramentas`, `modelo`), ganhando `custoDoTurno`. O orçamento lê **só** esse evento. | Um evento, uma soma. Evita cruzar `turn-result` com `turno` por ordem de linha (são gravados em ordem `turn-result` → `turno`, o que induz erro de off-by-one — o protótipo caiu nisso). |
| **Modelo atribuído ao turno** | O que **terminou** o turno. `turno.ts` passa a observar `modelo-trocado`. | Um turno pode subir de Haiku para Sonnet no meio; o que responde (e pesa) é o último. Atribuição simples e documentada, melhor que rateio inventado. |
| **Dados anteriores a esta mudança** | Fallback para turnos sem `custoDoTurno`: delta de `turn-result` por `sessionId`, como no protótipo. Só para os dias já gravados; some quando o mês virar. | Este mês já tem US$ 6,54 — mostrar zero seria mentir. Vinte linhas, já provadas sobre 147 turnos. |
| **Agregação** | `src/main/orcamento.ts`: no boot lê os `.jsonl` do mês corrente (arquivos são por dia local — basta o prefixo `AAAA-MM-`), soma em memória por dia × origem × modelo; depois **incrementa a cada `turn-done`**, sem reler. | Leitura única e barata; o resto é soma incremental. Mês civil em hora local, coerente com o nome dos arquivos de log. |
| **Onde guarda limite e avisos** | `~/Mikoshi/config.json` (novo): `{ orcamentoMensalUsd, avisos: { "2026-08": [80, 100] } }`. Leitura tolerante: arquivo corrompido = padrão, nunca derruba o app (mesmo padrão de `lembretes.json`). | Hoje não há config persistida além de `estado.json`/`lembretes.json` (autostart mora no atalho da pasta Startup). Os patamares avisados ficam por mês: não repete a cada boot, e reseta sozinho no dia 1. |
| **Limite padrão** | **US$ 50/mês**, aviso aos **80%** e aos **100%**. Ajustável por voz e na UI. | `PLANEJAMENTO.md` estima US$ 15–60/mês "dominado pela API". 50 fica no topo da faixa típica sem ser o teto. **Decisão do Jean** (§5). |
| **O que conta no limite** | **Tudo** — teste incluso. A UI mostra "dos quais US$ X em testes". | O limite é sobre o que a Anthropic cobra, e ela cobra os testes também. Esconder o teste do total seria enganar; mostrar a divisão é honesto. |
| **Ao passar do limite** | **Avisar, não bloquear.** Chip do custo fica vermelho, ela fala uma vez. | A Mikoshi parar de funcionar no meio do mês é pior que o aviso; é dinheiro do Jean e decisão dele. Um "modo econômico" (roteador travado em Haiku ao passar) fica como opção futura — perde qualidade justo no caso do lembrete que medimos. |
| **Canal do aviso** | O mesmo do lembrete: `mainWindow.show()` + `falar()` + nota no chat. | Já existe, já é "ela procura o Jean". Nenhum botão, nenhuma janela nova. |
| **Por voz** | Duas ferramentas MCP: `consultar_gastos` (leitura, **livre**) e `definir_orcamento_mensal` (escreve config, **reversível** → livre, sem confirmação). Entram em `FERRAMENTAS_MIKOSHI_LIVRES`; `scripts/verificar-ferramentas.mjs` cobra. | Princípio do projeto: *"não quero precisar clicar em um botão"*. "Quanto gastei?" e "meu limite é 30 dólares" são conversa, não configuração. |
| **Tabela de preços** | **Não mantemos.** O número é o `total_cost_usd` do SDK. | Já existe e acompanha os modelos; manter tabela própria (inclusive o promocional do Sonnet até 31/08) é fonte de divergência. Ressalva em §6. |

## 3. Etapas

| Etapa | O que | Onde | Testes |
|---|---|---|---|
| **3.1 Delta na origem** | `agent.ts` guarda `custoAcumuladoSessao`; `turn-done` ganha `custoDoTurno`; reinício/queda do acumulado abre série nova. `turno.ts` grava `custoDoTurno` e passa a observar `modelo-trocado`. Arnês (`testar-modelo.mjs`) passa a usar `custoDoTurno` em vez de recalcular. | `agent.ts`, `turno.ts`, `shared/types.ts`, `scripts/testar-modelo.mjs` | delta correto em sequência; sessão nova zera; acumulado que cai → série nova; modelo do turno = o que terminou (sobe Haiku→Sonnet no meio, registra Sonnet) |
| **3.2 Agregador** | `orcamento.ts`: `carregarMes()` lê os `.jsonl` do mês (com fallback para turnos antigos), `registrar(turno)` incrementa, `resumo()` devolve `{ totalUsd, realUsd, testeUsd, porModelo, porDia, limiteUsd, fracao }`. | `src/main/orcamento.ts` | logs sintéticos: soma por origem/modelo/dia; mês virando no dia 1; arquivo corrompido ignorado; linha inválida pulada; fallback bate com o protótipo |
| **3.3 Config** | `config.json` com leitura tolerante; `orcamentoMensalUsd` (padrão 50) e `avisos` por mês. | `src/main/config.ts` | padrão quando ausente/corrompido; grava e relê; avisos por mês não vazam para o seguinte |
| **3.4 Avisos** | Ao registrar um turno, se `fracao` cruzou 0,8 ou 1,0 e o patamar ainda não foi avisado no mês: marca no config, `mainWindow.show()`, `falar("Passamos de 80% do orçamento do mês: 41 dólares de 50.")`, nota no chat, evento `orcamento` para a UI. | `index.ts` (onde o lembrete já faz isso) | dispara uma vez por patamar; não dispara de novo no boot seguinte; 100% sem 80% antes (salto) avisa os dois |
| **3.5 UI** | Rodapé: `sessão US$ 0,04 · mês US$ 6,54 / 50` com cor por faixa (cinza → âmbar ≥80% → vermelho ≥100%); tooltip com divisão por modelo e "dos quais US$ X em testes". Campo do limite nas configurações, ao lado do autostart. Tooltip do tray: `Mikoshi · US$ 6,54 este mês`. Evento novo `{ kind: 'orcamento', resumo }` no boot e a cada turno. | `App.tsx`, `types.ts`, `preload`, `index.ts` (`atualizarTray`) | visual — Jean confere no app |
| **3.6 Por voz** | `consultar_gastos` e `definir_orcamento_mensal` no servidor MCP dela; ambas na lista de livres; trecho curto no system prompt ("você sabe quanto custou este mês; se perguntarem, consulte"). | `agent.ts` (ferramentas), `risco.ts` (lista), system prompt | `verificar-ferramentas.mjs` passa; teste ao vivo pelo arnês: "quanto gastei esse mês?" usa a ferramenta e responde o número do resumo |
| **3.7 Relatório CLI** *(opcional)* | `scripts/relatorio-custo.mjs [AAAA-MM]`: imprime por dia × origem × modelo. Lê o log direto, mesmo formato. | `scripts/` | roda sobre os logs atuais e bate com a UI |

Ordem: 3.1 → 3.2 → 3.3 → 3.4 → 3.5 → 3.6 → 3.7. As três primeiras são o núcleo e dá para commitar sozinhas (o arnês já melhora com 3.1). Estimativa: um dia de trabalho; 3.1–3.3 na primeira metade.

## 4. Verificação de ponta a ponta

1. `npm run typecheck`, testes unitários novos, `scripts/verificar-ferramentas.mjs`.
2. Subir o app: rodapé mostra o mês com os US$ 6,54 já gastos (fallback funcionando) e o limite.
3. Pelo arnês: "quanto gastei esse mês?" → número igual ao do rodapé. "Meu limite é 20 dólares" → rodapé muda, config gravado.
4. Forçar o aviso sem gastar: `MIKOSHI_ORCAMENTO_USD=1` na subida (variável de teste, mesma família de `MIKOSHI_TESTE`) → no primeiro turno ela fala o aviso de 100%; reiniciar → não fala de novo.
5. Rodar o roteiro de 10 casos → a parcela "testes" sobe exatamente o custo reportado pelo roteiro (`custoTotal` do script = soma dos `custoDoTurno`, por construção).

## 5. Decisões do Jean

- **Limite padrão:** US$ 50/mês? (Posso subir com 50 e você ajusta por voz.)
- **Ao passar de 100%:** só avisar (minha recomendação) ou travar o roteador em Haiku ("modo econômico")?
- **Teste conta no limite?** Minha posição é sim (é o que a fatura cobra), mostrando a divisão. Se preferir, o limite olha só o uso real.

## 6. Ressalvas e riscos

| Risco | Mitigação |
|---|---|
| `total_cost_usd` do SDK é **estimativa calculada localmente** pela tabela de preços do Claude Code, não a fatura. Pode divergir (arredondamento, cache, promoções). | Critério de aceite inclui conferir contra o console da Anthropic no fim do primeiro mês; se a diferença passar de ~10%, investigar antes de confiar no alerta. |
| Logs de dias anteriores sem `custoDoTurno` dependem do fallback por `sessionId`. | Fallback testado contra o protótipo (147 turnos, 4 quedas). Morre sozinho na virada do mês. |
| Turno que sobe de modelo no meio é atribuído só ao modelo final. | Documentado; "gasto por modelo" é orientativo, o total é exato. |
| Mês vira enquanto o app está aberto. | `resumo()` recalcula a chave do mês a cada chamada; virou o dia 1, começa limpo e os patamares de aviso são os do mês novo. Teste cobre. |
| Dois processos gravando o log no mesmo segundo (arnês + Jean). | Já acontece hoje; `appendFileSync` linha a linha, e o agregador pula linha inválida. |

## 7. Fora deste plano

- Bloqueio duro ao passar do limite (decisão em §5; se vier, é uma flag no roteador, não aqui).
- Custo do Whisper/Kokoro (GPU local, R$ 0 — nada a somar).
- Previsão ("neste ritmo fecha o mês em US$ X") — fácil de adicionar depois sobre `porDia`, mas não é o critério.
- Painel/HUD (G.1) e instalador (G.2) — blocos próprios.
