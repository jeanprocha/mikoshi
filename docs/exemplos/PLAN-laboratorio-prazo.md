# Definir ou tirar o prazo de uma tarefa

<!-- Este PLAN já foi executado no laboratório (commit 9a3f24b, 2026-09-15); a validação de data prescrita foi corrigida depois, por causa do RangeError que o review daquela execução encontrou (G.25 §14). -->

## SPEC
### Objetivo
Permitir mudar o prazo de uma tarefa já criada com `prazo N <data>` e tirá-lo com `prazo N nenhum`, validando o formato da data, para que um prazo errado ou vencido não obrigue a recriar a tarefa e mudar a numeração da lista.
### O pedido
"Criei a tarefa sem prazo, ou com o prazo errado, e quero ajustar depois sem apagar nada."
### Escopo
#### Dentro
- função de domínio `definirPrazo(tarefa, prazo)` em `src/tarefas.js`
- comando `prazo <N> <AAAA-MM-DD|nenhum>` em `bin/tarefa.js`, com a linha de uso atualizada
- casos novos em `testar.mjs`, do domínio e do CLI
- um parágrafo no `README.md`
#### Fora
- validar o prazo em `nova --prazo` (continua aceitando qualquer texto, como hoje)
- avisar prazo vencido em `listar`, ordenar ou filtrar por prazo
- qualquer mudança em `linha()`, `lista()`, `listaPadrao()` ou na numeração
### Decisões já tomadas
- a data válida é exatamente `AAAA-MM-DD` e precisa existir no calendário (`2026-02-30` é inválida; `2026-13-01` também); valida-se com `const d = new Date(prazo + 'T00:00:00Z')` e conferindo, nesta ordem, `/^\d{4}-\d{2}-\d{2}$/.test(prazo) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === prazo` — a ordem importa porque `toISOString()` lança `RangeError` numa data inválida, então `Number.isNaN(d.getTime())` precisa vir antes dela
- a palavra `nenhum` tira o prazo: `prazo` volta a `null`, que é o valor de uma tarefa criada sem prazo
- só tarefa aberta muda de prazo: concluída ou cancelada recusa com `tarefa já está <estado>`, a mesma regra de `priorizar`
- a ordem das validações é formato primeiro, estado depois, como `priorizar` faz (valor inválido é erro de quem digitou, mais perto do dedo)
- `definirPrazo` devolve objeto novo, sem mutar o original, como `concluir`, `cancelar`, `reabrir` e `priorizar`
- a regra mora no domínio; a porta só resolve o índice e deixa o erro subir, como `prioridade` faz
- nenhuma dependência nova no `package.json`
### Como saber que ficou certo
- C1: quando `prazo N 2026-10-01` for chamado numa tarefa aberta, a tarefa N deve ficar com `prazo: "2026-10-01"` e o comando deve imprimir `prazo de <título>: 2026-10-01` e sair 0
- C2: quando `prazo N nenhum` for chamado numa tarefa aberta com prazo, a tarefa N deve ficar com `prazo: null` e o comando deve imprimir `prazo de <título>: nenhum` e sair 0
- C3: quando a data não tiver o formato `AAAA-MM-DD` ou não existir no calendário, o comando deve imprimir `erro: prazo inválido: <valor> (use AAAA-MM-DD ou nenhum)` e sair 1, sem alterar a tarefa
- C4: quando a tarefa N estiver concluída ou cancelada, o comando deve imprimir `erro: tarefa já está <estado>` e sair 1, sem alterar a tarefa

## Fases

1. **definirPrazo() em tarefas.js**
   - instrução: em `src/tarefas.js`, exporte `definirPrazo(tarefa, prazo)`: se `prazo === 'nenhum'`, valor final `null`; senão, com `d = new Date(prazo + 'T00:00:00Z')`, exija `/^\d{4}-\d{2}-\d{2}$/.test(prazo) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10) === prazo`, lançando `prazo inválido: ${prazo} (use AAAA-MM-DD ou nenhum)` se falhar; depois, se `tarefa.estado !== 'aberta'` lance `tarefa já está ${tarefa.estado}`; devolva `{ ...tarefa, prazo: valorFinal }`. Não altere função existente. Em `testar.mjs`, acrescente oito casos de domínio: data válida grava; `nenhum` zera; `2026-02-30` lança; `2026-13-01` lança prazo inválido (não RangeError); `01/10/2026` lança; concluída lança; formato inválido em concluída lança msg de prazo (formato antes do estado); original não muda.
   - teste: `node testar.mjs` termina com `todos os casos passaram` e sai 0; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`; `git diff src/tarefas.js` só acrescenta linhas.
   - depende de: nada
   - atende: nada (função de domínio ainda não ligada ao CLI; quem torna os critérios observáveis é a fase 2)

2. **comando prazo em tarefa.js**
   - instrução: em `bin/tarefa.js`, importe `definirPrazo` e acrescente `case 'prazo'` no molde de `prioridade`: `[n, valor] = args`; sem os dois, lance `uso: tarefa prazo <N> <AAAA-MM-DD|nenhum>`; sem tarefa na posição, lance `não existe a tarefa ${n}`; `tarefas[i] = definirPrazo(tarefas[i], valor)`; `gravar`; imprima `prazo de ${titulo}: ${prazo ?? 'nenhum'}`; `return 0`. No uso do `default`, inclua `prazo` depois de `prioridade`. Em `testar.mjs`, seção de CLI, quatro casos com arquivo temporário ("Comprar pão" aberta sem prazo, "Pagar boleto" concluída): (a) `prazo 1 2026-10-01` sai 0 e grava `"2026-10-01"`; (b) `prazo 1 nenhum` sai 0 e grava `null`; (c) `prazo 1 2026-02-30` sai 1 com `prazo inválido` no stderr, arquivo intacto; (d) `prazo 2 2026-10-01` sai 1 com `tarefa já está concluida`.
   - teste: `node testar.mjs` sai 0 com os quatro casos novos passando; à mão, num arquivo temporário com uma tarefa aberta, `TAREFAS_ARQUIVO=<arquivo> node bin/tarefa.js prazo 1 2026-12-25` e depois `listar` mostra `(até 2026-12-25)` na linha 1.
   - depende de: 1
   - atende: C1, C2, C3, C4

3. **README documenta prazo**
   - instrução: em `README.md`, acrescente `node bin/tarefa.js prazo 1 2026-10-01` à lista de "Rodar", logo depois de `prioridade 1 alta`, e um parágrafo curto no tom dos existentes: `prazo N <data>` muda o prazo de uma tarefa aberta e `prazo N nenhum` tira o prazo; a data é `AAAA-MM-DD` e precisa existir no calendário, senão `erro: prazo inválido` e código 1; tarefa concluída ou cancelada recusa com `erro: tarefa já está …`, como `prioridade`. Nada mais muda no arquivo.
   - teste: `grep -c "prazo" README.md` devolve pelo menos 3; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 2
   - atende: nada (documentação; descreve o que a fase 2 já entregou)

## Teste final
`node testar.mjs` verde. À mão, num arquivo temporário com "Comprar pão" (aberta, sem prazo) e "Pagar boleto" (concluída): `prazo 1 2026-10-01` imprime `prazo de Comprar pão: 2026-10-01` (C1) e `listar` mostra `(até 2026-10-01)`; `prazo 1 nenhum` imprime `prazo de Comprar pão: nenhum` (C2) e `listar` volta sem prazo; `prazo 1 2026-02-30` e `prazo 1 01/10/2026` imprimem `erro: prazo inválido: …` e saem 1 (C3); `prazo 2 2026-10-01` imprime `erro: tarefa já está concluida` e sai 1 (C4); `listar`, `nova --prazo` e a numeração continuam iguais aos de antes.

## Critérios de aceite
Mudar e tirar o prazo funciona pelo domínio e pelo CLI; data inválida e tarefa fechada são recusadas com as mensagens combinadas, sem alterar nada; `prazo: null` continua o valor de "sem prazo"; `nova --prazo`, `linha()`, `lista()`, `listaPadrao()` e a numeração não mudaram; a suíte está verde; o README documenta o comando; nenhuma dependência nova.
