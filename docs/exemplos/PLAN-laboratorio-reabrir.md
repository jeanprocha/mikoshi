# Reabrir tarefa fechada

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
- `node testar.mjs` verde com os casos novos
- num arquivo com uma concluída e uma aberta, `node bin/tarefa.js reabrir 1` imprime `reaberta: <título>`, sai 0, e `listar` volta a mostrar a tarefa 1 com `[ ]`
- `reabrir 2` numa tarefa aberta imprime `erro: tarefa já está aberta` e sai 1

## Fases

1. **reabrir() em tarefas.js**
   - instrução: em `src/tarefas.js`, exporte `reabrir(tarefa)`: se `tarefa.estado === 'aberta'`, lance `tarefa já está aberta`; se `tarefa.estado` não estiver em `ESTADOS`, lance `estado desconhecido: ${tarefa.estado}`; senão devolva um objeto novo com `estado: 'aberta'`, `reabertaEm: new Date().toISOString()` e SEM as chaves `fechadaEm` e `motivo` (as demais chaves iguais). Não altere nenhuma função existente. Em `testar.mjs`, importe `reabrir` junto das outras funções de `./src/tarefas.js` e acrescente, na seção de domínio, nove casos com `ok`/`lanca`: reabrir concluída volta a `aberta`; reabrir cancelada volta a `aberta`; `motivo` some; `fechadaEm` some; `reabertaEm` existe e é string; o original continua `concluida`; `prioridade`, `prazo` e `depende` ficam iguais aos de antes; `lanca` para tarefa aberta; `lanca` para `{ titulo: 'x', estado: 'inventado' }`.
   - teste: `node testar.mjs` termina com `todos os casos passaram` e sai 0; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`; `git diff src/tarefas.js` só acrescenta linhas, nenhuma função existente muda.
   - depende de: nada

2. **comando reabrir em tarefa.js**
   - instrução: em `bin/tarefa.js`, importe `reabrir` de `../src/tarefas.js` e acrescente `case 'reabrir'` no molde de `concluir`: `const i = Number(args[0]) - 1`; sem tarefa nessa posição, lance `não existe a tarefa ${args[0]}`; `tarefas[i] = reabrir(tarefas[i])`; `gravar(ARQUIVO, tarefas)`; imprima `reaberta: ${tarefas[i].titulo}`; `return 0`. Na linha de uso do `default`, inclua `reabrir` entre `cancelar` e `depender`. Em `testar.mjs`, na seção de CLI, acrescente três casos com arquivo temporário, no mesmo molde dos existentes (`criarDiretorioTemporario`, `execFileSync` com `TAREFAS_ARQUIVO`): (a) arquivo com uma concluída e uma aberta, `reabrir 1` sai 0, a saída contém `reaberta: `, e o arquivo gravado tem a tarefa 1 com `estado` `aberta`, sem `fechadaEm` e com `reabertaEm`; (b) `reabrir 2` na aberta sai 1 (o `execFileSync` lança: confira `e.status === 1` e `e.stderr` contendo `tarefa já está aberta`); (c) `reabrir 9` sai 1 com `não existe a tarefa 9` no stderr.
   - teste: `node testar.mjs` sai 0 com os três casos novos passando; à mão, num arquivo temporário com uma concluída, `TAREFAS_ARQUIVO=<arquivo> node bin/tarefa.js reabrir 1` imprime `reaberta: <título>` e, em seguida, `listar` mostra a tarefa com `[ ]` e sem aviso de escondidas.
   - depende de: 1

3. **README documenta reabrir**
   - instrução: em `README.md`, acrescente `node bin/tarefa.js reabrir 1` à lista de "Rodar", logo depois de `concluir 1`, e um parágrafo curto no tom dos existentes: `reabrir N` volta uma tarefa concluída ou cancelada para aberta mantendo título, prioridade, prazo e dependência; tarefa já aberta é recusada com `erro: tarefa já está aberta` e código 1; uma reaberta cuja dependência ainda está aberta volta a aparecer bloqueada (`[~]`). Nada mais muda no arquivo.
   - teste: `grep -c "reabrir" README.md` devolve pelo menos 2; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 2

## Teste final
`node testar.mjs` verde. À mão, num arquivo temporário com três tarefas (1 concluída, 2 aberta dependendo da 1, 3 cancelada): `reabrir 1` imprime `reaberta: …`; `listar` mostra a 1 com `[ ]`, a 2 com `[~] … (depende da 1)` e o aviso `1 tarefa fechada escondida — use --todas para ver.`; `reabrir 2` imprime `erro: tarefa já está aberta` e sai 1; `reabrir 3` imprime `reaberta: …` e `listar` passa a sair sem aviso.

## Critérios de aceite
Reabrir uma tarefa fechada funciona pelo domínio e pelo CLI; tarefa aberta e estado desconhecido são recusados com as mensagens combinadas; `fechadaEm` e `motivo` somem e `reabertaEm` aparece; nada mudou em `concluir`, `cancelar`, `listar`, `bloqueada()` e na numeração; a suíte está verde; o README documenta o comando; nenhuma dependência nova.
