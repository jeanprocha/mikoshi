# Renomear uma tarefa

## SPEC
### Objetivo
Permitir trocar o título de uma tarefa já criada com `renomear N <novo título>`, para que um erro de digitação ou uma mudança de nome não obrigue a cancelar e recriar a tarefa, perdendo prazo, prioridade, dependência e a posição na lista.
### O pedido
"Errei o nome da tarefa e quero corrigir sem perder o número dela."
### Escopo
#### Dentro
- função de domínio `renomear(tarefa, titulo)` em `src/tarefas.js`
- comando `renomear <N> <novo título>` em `bin/tarefa.js`, com a linha de uso atualizada
- casos novos em `testar.mjs`, do domínio e do CLI
- um parágrafo no `README.md`
#### Fora
- histórico de nomes anteriores
- renomear em lote ou por busca
- qualquer mudança em `criar`, `linha()`, `lista()`, `listaPadrao()` ou na numeração
### Decisões já tomadas
- o título novo passa pela mesma régua de `criar`: `String(titulo ?? '').trim()`, e vazio lança `tarefa precisa de título`
- qualquer estado pode ser renomeado, inclusive concluída e cancelada: renomear não muda o que a tarefa é, só como se chama
- `renomear` devolve objeto novo, sem mutar o original, como `concluir`, `cancelar`, `reabrir` e `priorizar`
- o título é o resto dos argumentos juntado por espaço (`args.slice(1).join(' ')`), como `cancelar` faz com o motivo, para aceitar nomes com espaços sem aspas
- a regra mora no domínio; a porta só resolve o índice e deixa o erro subir
- nenhuma dependência nova no `package.json`
### Como saber que ficou certo
- C1: quando `renomear N Pagar o boleto` for chamado numa tarefa existente, a tarefa N deve ficar com `titulo: "Pagar o boleto"`, mantendo estado, prazo, prioridade e `depende`, e o comando deve imprimir `renomeada: Pagar o boleto` e sair 0
- C2: quando `renomear N` for chamado numa tarefa concluída ou cancelada, deve funcionar igual, sem mudar o estado
- C3: quando o título novo for vazio ou só espaços, o comando deve imprimir `erro: tarefa precisa de título` e sair 1, sem alterar a tarefa
- C4: quando N não existir, o comando deve imprimir `erro: não existe a tarefa N` e sair 1

## Fases

1. **renomear() em tarefas.js**
   - instrução: em `src/tarefas.js`, exporte `renomear(tarefa, titulo)`: `const t = String(titulo ?? '').trim()`; se vazio, lance `tarefa precisa de título`; devolva `{ ...tarefa, titulo: t }`. Não altere função existente. Em `testar.mjs`, importe `renomear` e acrescente na seção de domínio seis casos com `ok`/`lanca`: renomeia aberta; renomeia concluída mantendo `estado: 'concluida'`; apara espaços das pontas; título só de espaços lança; `undefined` lança; o original não muda e `prazo`/`prioridade`/`depende` ficam iguais na cópia.
   - teste: `node testar.mjs` termina com `todos os casos passaram` e sai 0; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`; `git diff src/tarefas.js` só acrescenta linhas.
   - depende de: nada
   - atende: nada (função de domínio ainda não ligada ao CLI; quem torna os critérios observáveis é a fase 2)

2. **comando renomear em tarefa.js**
   - instrução: em `bin/tarefa.js`, importe `renomear` e acrescente `case 'renomear'` no molde de `cancelar`: `const i = Number(args[0]) - 1`; sem tarefa nessa posição, lance `não existe a tarefa ${args[0]}`; `tarefas[i] = renomear(tarefas[i], args.slice(1).join(' '))`; `gravar(ARQUIVO, tarefas)`; imprima `renomeada: ${tarefas[i].titulo}`; `return 0`. No uso do `default`, inclua `renomear` depois de `reabrir`. Em `testar.mjs`, seção de CLI, quatro casos com arquivo temporário ("Comprar pão" aberta, "Pagar boleto" concluída): (a) `renomear 1 Comprar pão integral` sai 0 e grava o título novo com `estado` igual; (b) `renomear 2 Pagar o boleto` sai 0 e mantém `concluida`; (c) `renomear 1` sem título sai 1 com `tarefa precisa de título`, arquivo intacto; (d) `renomear 9 x` sai 1 com `não existe a tarefa 9`.
   - teste: `node testar.mjs` sai 0 com os quatro casos novos passando; à mão, num arquivo temporário com uma tarefa, `TAREFAS_ARQUIVO=<arquivo> node bin/tarefa.js renomear 1 Nome novo` e depois `listar` mostra ` 1. [ ] Nome novo` com o mesmo número de antes.
   - depende de: 1
   - atende: C1, C2, C3, C4

3. **README documenta renomear**
   - instrução: em `README.md`, acrescente `node bin/tarefa.js renomear 1 "comprar pão integral"` à lista de "Rodar", logo depois de `reabrir 1`, e um parágrafo curto no tom dos existentes: `renomear N <novo título>` troca o título mantendo número, estado, prazo, prioridade e dependência; funciona em tarefa fechada também; título vazio é recusado com `erro: tarefa precisa de título` e código 1. Nada mais muda no arquivo.
   - teste: `grep -c "renomear" README.md` devolve pelo menos 2; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 2
   - atende: nada (documentação; descreve o que a fase 2 já entregou)

## Teste final
`node testar.mjs` verde. À mão, num arquivo temporário com "Comprar pão" (aberta, prioridade alta, prazo 2026-10-01) e "Pagar boleto" (concluída): `renomear 1 Comprar pão integral` imprime `renomeada: Comprar pão integral` e `listar` mostra a linha 1 com o nome novo, o `!` da prioridade alta e `(até 2026-10-01)` (C1); `renomear 2 Pagar o boleto` funciona e `listar --todas` mostra a 2 com `[x]` (C2); `renomear 1 "   "` imprime `erro: tarefa precisa de título` e sai 1 (C3); `renomear 9 x` imprime `erro: não existe a tarefa 9` e sai 1 (C4); a numeração e os demais comandos continuam iguais aos de antes.

## Critérios de aceite
Renomear funciona pelo domínio e pelo CLI, em qualquer estado, mantendo número, estado, prazo, prioridade e dependência; título vazio e tarefa inexistente são recusados com as mensagens combinadas, sem alterar nada; `criar`, `linha()`, `lista()`, `listaPadrao()` e a numeração não mudaram; a suíte está verde; o README documenta o comando; nenhuma dependência nova.
