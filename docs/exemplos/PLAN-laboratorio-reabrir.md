# Reabrir tarefa fechada

*(encurtado em 2026-09-14 para caber no limite novo de `instrução` — G.25 §8 — depois de já executado; o sentido de cada fase não mudou.)*

## SPEC
### Objetivo
Permitir voltar uma tarefa concluída ou cancelada para aberta com `reabrir N`, sem perder título, prioridade, prazo e dependência, para que um fechamento por engano não obrigue a recriar a tarefa e mudar a numeração da lista.
### O pedido
"Concluí a tarefa errada e quero desfazer sem apagar nada."
### Escopo
#### Dentro
- função de domínio `reabrir(tarefa)` em `src/tarefas.js`
- comando `reabrir <N>` em `bin/tarefa.js`, com a linha de uso atualizada
- casos novos em `testar.mjs`, do domínio e do CLI
- um parágrafo no `README.md`
#### Fora
- histórico de reaberturas (só a última `reabertaEm` fica gravada)
- reabrir em lote ou por título
- qualquer mudança em `concluir`, `cancelar`, `listar`, `bloqueada()` ou na numeração
### Decisões já tomadas
- só tarefa fechada reabre: tarefa aberta recusa com `tarefa já está aberta`; estado fora de `ESTADOS` recusa com `estado desconhecido: <estado>`, porque desconhecido não é fechado (mesma postura de `FECHADOS`)
- reabrir apaga `fechadaEm` e `motivo` e grava `reabertaEm` em ISO; `titulo`, `prioridade`, `prazo`, `depende` e `criadaEm` ficam como estão
- bloqueio continua derivado: se `depende` aponta para uma tarefa aberta, a reaberta volta a aparecer `[~]` sozinha, sem tocar em `bloqueada()`
- a regra mora no domínio; a porta só resolve o índice e deixa o erro subir, como `concluir` faz
- devolve objeto novo, sem mutar o original, como `concluir`, `cancelar` e `priorizar`
- nenhuma dependência nova no `package.json`
### Como saber que ficou certo
- C1: quando `reabrir N` for chamado numa tarefa concluída ou cancelada, a tarefa deve voltar a `aberta` (sem `fechadaEm`/`motivo`, com `reabertaEm`, preservando título/prioridade/prazo/dependência) e `listar` deve mostrá-la com `[ ]`
- C2: quando `reabrir N` for chamado numa tarefa já aberta, deve recusar com `erro: tarefa já está aberta` e sair 1
- C3: quando `reabrir N` apontar para uma posição que não existe, deve recusar com `não existe a tarefa N` e sair 1

## Fases

1. **reabrir() em tarefas.js**
   - instrução: em `src/tarefas.js`, exporte `reabrir(tarefa)`: se `tarefa.estado === 'aberta'`, lance `tarefa já está aberta`; se `tarefa.estado` não estiver em `ESTADOS`, lance `estado desconhecido: ${tarefa.estado}`; senão devolva objeto novo com `estado: 'aberta'`, `reabertaEm: new Date().toISOString()`, sem `fechadaEm` e `motivo`, demais chaves iguais. Não altere função existente. Em `testar.mjs`, importe `reabrir` e acrescente, no domínio, nove casos `ok`/`lanca`: concluída e cancelada voltam a `aberta`; `motivo` e `fechadaEm` somem; `reabertaEm` existe; original continua `concluida`; `prioridade`/`prazo`/`depende` iguais; `lanca` para aberta e para estado inventado.
   - teste: `node testar.mjs` termina com `todos os casos passaram` e sai 0; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`; `git diff src/tarefas.js` só acrescenta linhas, nenhuma função existente muda.
   - depende de: nada
   - atende: nada (função de domínio ainda não ligada ao CLI — nenhum critério fica observável sozinha; quem liga é a fase 2)

2. **comando reabrir em tarefa.js**
   - instrução: em `bin/tarefa.js`, importe `reabrir` e acrescente `case 'reabrir'` no molde de `concluir`: `const i = Number(args[0]) - 1`; sem tarefa nessa posição, lance `não existe a tarefa ${args[0]}`; `tarefas[i] = reabrir(tarefas[i])`; `gravar(ARQUIVO, tarefas)`; imprima `reaberta: ${tarefas[i].titulo}`; `return 0`. No uso do `default`, inclua `reabrir` entre `cancelar` e `depender`. Em `testar.mjs` (CLI), no molde existente, acrescente três casos com arquivo temporário: (a) concluída + aberta, `reabrir 1` sai 0, saída contém `reaberta: `, tarefa 1 fica `aberta`, sem `fechadaEm`, com `reabertaEm`; (b) `reabrir 2` na aberta sai 1 com `tarefa já está aberta` no stderr; (c) `reabrir 9` sai 1 com `não existe a tarefa 9`.
   - teste: `node testar.mjs` sai 0 com os três casos novos passando; à mão, num arquivo temporário com uma concluída, `TAREFAS_ARQUIVO=<arquivo> node bin/tarefa.js reabrir 1` imprime `reaberta: <título>` e, em seguida, `listar` mostra a tarefa com `[ ]` e sem aviso de escondidas.
   - depende de: 1
   - atende: C1, C2, C3

3. **README documenta reabrir**
   - instrução: em `README.md`, acrescente `node bin/tarefa.js reabrir 1` à lista de "Rodar", logo depois de `concluir 1`, e um parágrafo curto no tom dos existentes: `reabrir N` volta uma tarefa concluída ou cancelada para aberta mantendo título, prioridade, prazo e dependência; tarefa já aberta é recusada com `erro: tarefa já está aberta` e código 1; uma reaberta cuja dependência ainda está aberta volta a aparecer bloqueada (`[~]`). Nada mais muda no arquivo.
   - teste: `grep -c "reabrir" README.md` devolve pelo menos 2; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 2
   - atende: nada (documentação — não muda comportamento observável, só descreve o que a fase 2 já entregou)

## Teste final
`node testar.mjs` verde. À mão, num arquivo temporário com três tarefas (1 concluída, 2 aberta dependendo da 1, 3 cancelada): `reabrir 1` imprime `reaberta: …` (C1); `listar` mostra a 1 com `[ ]`, a 2 com `[~] … (depende da 1)` e o aviso `1 tarefa fechada escondida — use --todas para ver.`; `reabrir 2` imprime `erro: tarefa já está aberta` e sai 1 (C2); `reabrir 9` imprime `não existe a tarefa 9` e sai 1 (C3); `reabrir 3` imprime `reaberta: …` e `listar` passa a sair sem aviso.

## Critérios de aceite
Reabrir uma tarefa fechada funciona pelo domínio e pelo CLI; tarefa aberta e estado desconhecido são recusados com as mensagens combinadas; `fechadaEm` e `motivo` somem e `reabertaEm` aparece; nada mudou em `concluir`, `cancelar`, `listar`, `bloqueada()` e na numeração; a suíte está verde; o README documenta o comando; nenhuma dependência nova.
