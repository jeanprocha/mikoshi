# Mikoshi — G.12: a memória do trabalho 🧠

> A Arquiteta faz o trabalho dentro da VPS; é com a Mikoshi que o Jean conversa. Então a Mikoshi precisa saber, sem ele explicar de novo, **quais projetos existem e onde moram, o que está rodando em cada um, e o que já foi feito**.
> **Critério de aceite:** (1) "qual foi a última tarefa feita na DKT?" responde com a atividade certa do backlog, em um turno, sem perguntar caminho; (2) "a VPS" é entendida como o host `mikoshi` sem explicação; (3) uma atividade concluída pela Arquiteta continua lembrada depois de a sessão compactar, reiniciar ou virar o dia; (4) ela nunca manda olhar o git para responder "o que foi feito".

**Status:** implementado em 2026-09-10 (12.1, 12.2 e 12.3), ainda sem teste no app — falta o roteiro do §6.

- **12.1** — `AgentService` ganhou `resumoProjetos?: () => string`; `systemPrompt` (agent.ts) recebe uma `secaoProjetos` e a injeta antes de "TRABALHAR EM PROJETOS". `formatarSecaoProjetos` (historicoProjeto.ts) monta a seção a partir de `projetos.listar()`: apelido, "a VPS" só para o host `mikoshi` (`local` → "este PC", qualquer outro alias fica com o nome dele), pasta, primeira frase das notas, e a regra "última tarefa"/"o que foi feito" → `historico_do_projeto`, nunca git. `index.ts` passa `resumoProjetos: () => formatarSecaoProjetos(projetos.listar())` em `criarAgente`.
- **12.2** — `historico_do_projeto(apelido, quantas?)` e `ler_atividade(slug, arquivo)`, novas em `ferramentas.ts` (livres em `risco.ts`, uma ida SSH cada — `ProjetosService.buscarHistoricoBruto`/`lerArquivoDeAtividade`, projetos.ts). `apelido`/`slug` passam por `apelidoValido`/`slugValido` (regex `^[a-z0-9][a-z0-9-]*$`) antes de qualquer script remoto ser montado. O parser (`parsearSaidaHistorico`), o interpretador (`interpretarRegistro`/`interpretarHistoricoBruto`) e os dois formatadores são funções puras em `historicoProjeto.ts`, sem `fs` nem `child_process` — testados sem SSH.
- **12.3** — `memoriaTrabalho.ts` (`atualizarMemoriaDeTrabalho`) grava, sem depender do modelo: uma linha no diário e `~/Mikoshi/memoria/projetos/<apelido>.md`. Chamada em três lugares: `aoAvisar` (index.ts) para `concluida`/`cancelada`/`conflito`; o handler de `entregar_a_arquiteta` (ferramentas.ts), depois do hand-off; e no boot, uma vez por projeto remoto, com atraso escalonado (20s + 5s por projeto), sem `await` nenhum travando a subida. Falha de SSH vira `auditoria.write('memoria-projeto-erro', …)`, nunca exceção nem nota na UI. `MemoriaService.carregarBloco()` (memoria.ts) passa a incluir `memoria/projetos/*.md` numa seção própria, com teto de 4.000 caracteres, e some primeiro que o perfil/procedimentos no corte por tamanho, depois do diário. `sincronizarMente.ts` **não precisou mudar**: `memoria/projetos/` já mora dentro da árvore que `ladoDiretorio('local:memoria', memoriaDir)` varre inteira, então os arquivos por projeto já viajam para `~/mikoshi-conversa/memoria/projetos/` na sincronização existente — e de lá a conversa da VPS também os lê, pelo mesmo `carregarBloco()`.
- **Teste seco:** `scripts/testar-memoria-trabalho.mjs` (`npm run test:memoria-trabalho`), 20 grupos — parser (pasta sem `atividade.json`, `historico.md` ausente, mais de uma pasta viva com sub-atividade "registrada" no meio, ordem por data do slug, `quantas`), os dois formatadores, validação de apelido/slug (rejeita `dkt; rm -rf ~`, `../x`, maiúscula), a seção PROJETOS do prompt de verdade (`agent.ts`, bundlado) e `atualizarMemoriaDeTrabalho` com dublês de `ProjetosService`/`MemoriaService`/`AuditLog`. Fixtures conferidas contra a estrutura real da VPS por SSH só-leitura (2026-09-10).
- **Endurecido na revisão (2026-09-10):** os montadores de script (`construirScriptHistorico`, `construirScriptLeituraAtividade`) recusam apelido, slug e arquivo fora do formato — defesa em profundidade, porque o boot e os avisos da Arquiteta chegam lá sem passar pelas ferramentas; `atualizarMemoriaDeTrabalho` valida o apelido antes de ele virar nome de arquivo; e `escreverArquivoDeProjeto` não regrava conteúdo igual (cada escrita dispara a sincronização com a VPS). Prova só-leitura contra a VPS real: a seção PROJETOS com o registro de verdade, `historico_do_projeto("dkt")` trazendo as cinco últimas do backlog, e `ler_atividade` lendo o `historico.md` da mais recente.

## 1. O que o Jean pediu, nas palavras dele

> "Ela precisa ter uma memória. Por mais que é a Arquiteta que faz o trabalho dentro da VPS, a Mikoshi precisa ter o contexto de tudo. Por cima, é com ela que eu vou sempre me comunicar."

O que motivou: perguntada "qual foi a última tarefa feita na DKT", ela respondeu "não tenho DKT registrada aqui"; noutra vez mandou o executor olhar o git ("develop atrasada 15 commits") em vez do backlog.

## 2. O que ela sabe hoje, e por que não basta

| Canal | O que carrega | Sobre o trabalho na VPS |
|---|---|---|
| `systemPrompt` (agent.ts) | regras, nomes das ferramentas, "a arquiteta é você de outro chapéu" | Nenhum projeto concreto. Nada de atividades, backlog, `historico.md`. |
| `blocoMemoria` (memoria.ts) | perfil, 3 dias de diário, índice de procedimentos | Só o que o próprio modelo decidiu gravar com `lembrar`. |
| `linhaDeContexto` por turno | janela ativa, mídia, ausência | Nada. |
| Ferramentas | `listar_projetos` (apelido, host, pasta, tem `.IA`?), `trabalhar_no_projeto` (turno avulso) | Nenhuma lê `~/atividades`, `~/backlog`, `historico.md`. |
| Avisos da Arquiteta | chegam como mensagem sintética no meio da conversa | Somem quando a sessão compacta ou reinicia. |
| `sincronizarMente` | perfil, diário, procedimentos, persona ↔ VPS | Nada de trabalho. |

O "não tenho DKT registrada" foi o modelo respondendo sem consultar a lista — a DKT **está** registrada (`host: mikoshi`, `/home/jean/projetos/dkt`). E a transcrição trocava "DKT" por "peita"/"DHT" (corrigido junto da voz, 2026-09-10).

Onde as coisas moram na VPS (`ponte/metodologia.md`, `atividades.ts`):
- atividade viva: `/home/jean/atividades/<apelido>-<data>-<objetivo>/` — `atividade.json`, `SPEC.md`, `PLAN.md`, `historico.md`;
- atividade concluída: a mesma pasta movida para `/home/jean/backlog/<slug>/` (uma pasta só na home, para todos os projetos; o slug começa pelo apelido);
- por projeto: `.IA/state/session.md` (o que está vivo) e `.IA/state/backlog.md` (dívida registrada).

## 3. As peças

### 12.1 — Os projetos no prompt
O `systemPrompt` ganha uma seção **PROJETOS**, gerada de `projetos.listar()`: apelido, onde mora (host `mikoshi` = **a VPS**; local = este PC), pasta, e a primeira frase das notas. Mais a regra: quando o Jean disser "a VPS", é o host `mikoshi`. Custo: algumas dezenas de tokens, dentro do prompt que já é cacheado.

### 12.2 — `historico_do_projeto` e `ler_atividade`
Duas ferramentas de **leitura** (livres em `risco.ts`), uma ida SSH cada:
- `historico_do_projeto(apelido, quantas = 5)`: a atividade viva (título, estado, fase em curso) e as últimas concluídas de `~/backlog/<apelido>-*`, da mais recente para a mais antiga — data, título (de `atividade.json`), estado final e o resultado de uma ou duas linhas (do fim do `historico.md`).
- `ler_atividade(slug, arquivo)`: `SPEC.md`, `PLAN.md` ou `historico.md` de uma atividade viva ou do backlog, truncado.

Regra no prompt: "última tarefa", "o que foi feito", "o que a Arquiteta fez" → `historico_do_projeto`, nunca git nem sessão do executor.

### 12.3 — A memória do trabalho, escrita sozinha
Quando um aviso da Arquiteta chega (`aoAvisar`: concluída, cancelada, conflito) ou quando ela entrega um pedido à Arquiteta, o main grava **sem depender do juízo do modelo**:
- uma linha no diário do dia (`[dkt] concluída: <título> — <resultado>`), que a reflexão diária já sabe promover;
- `~/Mikoshi/memoria/projetos/<apelido>.md`: a atividade viva e as últimas 10 do backlog, uma linha cada — reescrito a cada aviso e, no boot, a partir de `historico_do_projeto`.

O `blocoMemoria` passa a incluir esses arquivos (curtos por construção), e a pasta entra no `sincronizarMente`, para a conversa que roda na VPS saber o mesmo.

## 4. Fora deste plano, de propósito
- Ler e resumir as sessões brutas do executor (`~/mikoshi-ponte/sessoes/*.jsonl`): caro e ruidoso; o `historico.md` é o resumo que a Arquiteta já escreve.
- Mudar a metodologia ou onde a Arquiteta guarda as coisas.
- Injetar o estado dos projetos em todo turno: o contexto por turno foi o gargalo medido no G.10 (§6a).

## 5. Ordem
1. 12.1 e 12.2 juntos — resolvem o caso que o Jean pegou.
2. 12.3 — a lembrança que sobrevive à sessão.
3. Teste do Jean (roteiro abaixo) e ajuste.

## 6. Roteiro de teste
1. Reabrir o app. Perguntar "qual foi a última tarefa feita na DKT?" → ela responde com a atividade mais recente do backlog (título e data), em um turno, sem perguntar caminho.
2. "E o que ela entregou?" → lê o `historico.md` daquela atividade.
3. "Tem alguma coisa rodando na VPS agora?" → responde pela atividade viva, sem explicação sobre o que é a VPS.
4. Depois de a Arquiteta concluir uma atividade: "nova conversa", e perguntar o que foi feito hoje → ela sabe.
