# G.25 — Onde a Arquiteta gasta o tempo (e como voltar aos 15 minutos)

**Pedido do Jean (2026-09-13):** "uma atividade que eu faço direto no Claude Code vai uns 10/15 minutos; usando a Arquiteta vai para 40/50 minutos. Quero entender onde está a demora a mais e se conseguimos melhorar."

**Caso medido:** a atividade "Reabrir tarefa fechada" (laboratorio, 2026-09-13 01:55 a 02:28). É o caso limpo: plano entregue pronto pelo `/exec-plan`, gate aprovado na hora, nenhuma pergunta ao Jean, nenhuma espera. Tudo que aconteceu foi a Arquiteta trabalhando. Fontes: o log evento a evento da sessão na VPS (`arq-laboratorio.jsonl`, 530 eventos) e o log do Windows (`trabalho-fase-fim`, `fluxo-fase`, `fluxo-review`).

## 1. Os 32,7 minutos, decompostos

| Onde | Tempo | Detalhe |
|---|---|---|
| Condução da Arquiteta (Opus pensando e escrevendo entre um passo e outro) | 15 min | 170 intervalos; mediana 1,6 s; 37 intervalos acima de 10 s somam 11,5 min |
| Sessões de executor (15, uma por fase ou tentativa) | 10 a 11 min | fase típica 26 a 37 s; a fase 2 levou 149 s (tentativa 1) + 33 s (tentativa 2) |
| Reviews finais (2, Opus) | 6,8 min | 181 s e 226 s |
| Nascimento de cada executor (do `executar_fase` à primeira ferramenta dele) | 1,5 min no total | 4 a 7 s por sessão; dois casos de 13 s e um de 47 s |

O que NÃO é o problema: subir o processo do executor (5 s), a ponte, o SSH, a fila de eventos. O executor em si é tão rápido quanto o Claude Code direto, porque é o Claude Code.

## 2. O que a condução estava fazendo nos 15 minutos

Os 37 intervalos longos são todos a mesma coisa: **a Arquiteta escrevendo texto longo como entrada de ferramenta**. Em ordem de custo:

| Ferramenta | Chamadas | Tamanho típico da entrada | Exemplo |
|---|---|---|---|
| `acrescentar_fase` | 10 | 2.000 a 6.600 caracteres | o campo `motivo` virou uma redação sobre cada achado do review |
| `marcar_fase` | 13 | 1.200 a 2.100 caracteres | veredito em prosa a cada fase |
| `registrar_atividade` | 4 | 1.800 a 6.800 caracteres | a história e a seção de decisões do review |
| `concluir_atividade` | 3 | 3.800 caracteres cada | **chamada três vezes**: as duas primeiras falharam e ela reescreveu tudo |
| textos avulsos no chat | 65 | 31.000 caracteres no total | narração de si mesma |

No total ela gerou **126 mil caracteres, cerca de 36 mil tokens de saída**. A velocidade de geração do Opus (50 a 70 tokens por segundo) explica sozinha 9 a 12 minutos. A Arquiteta não é lenta para pensar; é lenta porque escreve um livro por atividade, e a metodologia manda ("uma história que alguém entenda daqui a três meses", "declare o destino de cada achado").

## 3. As alavancas, com a economia estimada

| # | Alavanca | Economia na atividade medida | O que muda |
|---|---|---|---|
| 1 | **Escrever para máquina, não para leitor.** `marcar_fase` recebe veredito de uma linha mais o arquivo de evidência (comando e saída, não prosa); `acrescentar_fase` tem `motivo` de até 300 caracteres e `instrucao` de até 800; a história é escrita UMA vez, no fim, com até 3.000 caracteres. As ferramentas recusam acima do limite. | 7 a 9 min | `arquiteta.ts` (limites nos schemas), `metodologia.md` (itens 4, 6 e 7) |
| 2 | **Condução em Sonnet depois do plano.** Opus fica onde decide: o plano e o review final. A execução (julgar fase, observar, acrescentar) roda em Sonnet 5, que gera cerca de duas vezes mais rápido e custa um quinto. | 4 a 6 min | `ponte-arquiteta.mjs` (troca de modelo ao aprovar o plano; o SDK permite `model` por turno) |
| 3 | **Sem fases de evidência nem fase de commit.** As fases 4 e 11 existiram só para rodar `node testar.mjs`, porque a observação não rodava testes; desde o G.23 ela roda. A fase 12 foi um executor inteiro para dar `git commit`: vira uma ferramenta `consolidar` que a própria Arquiteta chama. | 2 a 3 min e US$ 1,75 | `arquiteta.ts` (ferramenta `consolidar`), `metodologia.md` item 6 |
| 4 | **Um review final, não dois.** O segundo review existiu porque o primeiro gerou seis fases. Com o G.23 (achado não essencial vai ao Jean, não vira fase), a atividade típica fecha com um review. Manter Opus nele, como o Jean decidiu. | 3 a 4 min | já em vigor pelo G.23; medir |
| 5 | **Chamada que falha não se repete inteira.** `concluir_atividade` falhou duas vezes e cada tentativa regenerou 3.800 caracteres; `perguntar_ao_jean` teve o mesmo padrão em outras atividades ("encadeamento recusado"). A ferramenta que recusa deve dizer exatamente o que corrigir e aceitar a correção sem o resto; e o que falhou por validação de formato deve ser aceito com aviso quando o conteúdo é bom. | 1 min por falha | `arquiteta.ts` (mensagens de recusa), investigar o motivo das duas recusas de `concluir_atividade` |
| 6 | **Julgar fase em um passo.** Hoje cada fase custa cinco passos de condução: executor volta, observar (1 a 3 vezes), marcar, acrescentar ou seguir, executar. Se a ponte roda sozinha o `teste` da fase (é um comando na maioria dos casos) e devolve a saída junto com o relato do executor, a Arquiteta julga em um passo. | 2 a 3 min | `ponte-arquiteta.mjs`/`arquiteta.ts` (`executar_fase` devolve `saidaDoTeste`) |

Somando as seis, a mesma atividade cairia de 32,7 para **algo entre 10 e 14 minutos**, na faixa do Claude Code direto. A diferença que sobra é o review final, que é exatamente o que o Claude Code direto não faz.

O outro lado da lentidão, que este caso não tem, é a **espera pelo Jean**: na atividade do ctrle2 do mesmo dia, 44 dos 98 minutos foram uma pergunta sem resposta. Isso o G.24 resolve com o modo relance e o Telegram (frente 1).

## 4. Decisões do Jean

1. **Condução em Sonnet** depois do gate (alavanca 2)? Opus continua no plano e no review final. Recomendo sim.
2. **Limites de escrita** (alavanca 1): os números propostos (veredito 1 linha, motivo 300, instrução 800, história 3.000) valem, ou prefere mais folga na história?
3. **Ferramenta `consolidar`** (alavanca 3): a Arquiteta commita direto, sem executor. Recomendo sim.
4. **Teste da fase rodando na ponte** (alavanca 6): muda o contrato de `executar_fase`. Recomendo sim, na rodada seguinte à do G.24.

## 5. Status

- Medição feita em 2026-09-13, sem alteração de código.
- As alavancas tocam `arquiteta.ts`, `ponte-arquiteta.mjs` e `metodologia.md`, o mesmo território das rodadas 1 a 3 do G.24 §7. Entram como **rodada 4** do mesmo programa, depois que aquelas fecharem, com o ok do Jean nas quatro decisões acima.
