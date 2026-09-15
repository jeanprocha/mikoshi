# Tarefas vencidas na listagem

## SPEC
### Objetivo
Fazer a listagem denunciar prazo vencido: marcar na linha a tarefa aberta cujo prazo já passou, permitir ver só as vencidas com `listar --vencidas` e ordenar a listagem por prazo com `listar --ordem prazo`, para que um prazo perdido não fique escondido no meio de uma lista longa.
### O pedido
"Quero ver de cara o que já venceu, e conseguir listar por prazo."
### Escopo
#### Dentro
- funções de domínio `hojeIso()`, `vencida(tarefa, hoje)`, `vencidas(tarefas, hoje)` e `ordenarPorPrazo(tarefas)` em `src/tarefas.js`
- a marca `, vencida` dentro do sufixo de prazo em `linha()` (`src/formatar.js`)
- `listar --vencidas` e `listar --ordem prazo` em `bin/tarefa.js`
- casos novos em `testar.mjs` e um parágrafo no `README.md`
#### Fora
- validar o prazo em `nova --prazo` (continua aceitando qualquer texto)
- aviso de "N vencidas" ao fim da listagem padrão, ordenação por outro campo, vencidas em `buscar`
- qualquer mudança na numeração, em `lista()`, em `listaPadrao()` ou no aviso de escondidas
### Decisões já tomadas
- "hoje" é a data UTC `new Date().toISOString().slice(0, 10)`, em `hojeIso()`; as funções de domínio recebem `hoje` como parâmetro (padrão `hojeIso()`) para o teste não depender do relógio; a porta nunca passa `hoje`
- vencida = tarefa com `estado === 'aberta'`, `prazo` que casa `PRAZO_RE` e `prazo < hoje` (comparação de string, já que o formato é `AAAA-MM-DD`); prazo igual a hoje NÃO é vencida; fechada nunca é vencida
- prazo em formato inválido (arquivo antigo, `nova --prazo` livre) não é vencido e, na ordenação, conta como sem prazo — leitura tolerante, como `prioridadeDe`; nada lança
- a marca vai no sufixo de prazo: ` (até 2026-09-01, vencida)` no lugar de ` (até 2026-09-01)`; nada mais muda na linha, e a regra de "vencida" mora no domínio — `formatar.js` só traduz
- `--vencidas` é filtro explícito, sem aviso de escondidas, só abertas (fechada nunca é vencida); com `--todas`, `--estado` ou `--etiqueta` é erro `--vencidas nao combina com outro filtro`; sem nenhuma vencida imprime `nenhuma tarefa vencida.` e sai 0
- `--ordem prazo` ordena as tarefas EXIBIDAS por prazo crescente, sem prazo (ou prazo inválido) por último na ordem original; empate mantém a ordem original (`Array.prototype.sort` é estável); devolve as mesmas referências, nunca clones, porque a numeração depende da identidade; combina com `--todas`, `--estado`, `--etiqueta` e `--vencidas`; valor diferente de `prazo` é erro `ordem desconhecida: <valor>`
- a ordem das checagens em `listar`: conflitos de flag primeiro, valor de `--ordem` depois, como hoje (`--todas --estado` antes de `estado desconhecido`)
- nenhuma dependência nova no `package.json`
### Como saber que ficou certo
- C1: quando `listar` mostrar uma tarefa aberta com prazo anterior a hoje, a linha dela deve terminar com ` (até <prazo>, vencida)`; com prazo de hoje ou futuro, ou tarefa fechada, a linha fica igual à de hoje
- C2: quando `listar --vencidas` for chamado, só as tarefas abertas com prazo vencido devem aparecer, com o número real e sem aviso de escondidas; sem nenhuma, deve imprimir `nenhuma tarefa vencida.` e sair 0
- C3: quando `listar --vencidas` vier junto de `--todas`, `--estado` ou `--etiqueta`, deve sair 1 com `erro: --vencidas nao combina com outro filtro`
- C4: quando `listar --ordem prazo` for chamado, as tarefas exibidas devem sair em ordem crescente de prazo, as sem prazo por último na ordem original, cada uma com o seu número real; com `--todas`, `--estado`, `--etiqueta` e `--vencidas`, a ordenação se aplica ao resultado do filtro
- C5: quando `--ordem` vier com valor diferente de `prazo`, deve sair 1 com `erro: ordem desconhecida: <valor>`
- C6: quando uma tarefa tiver prazo em formato inválido, `listar` não deve marcá-la como vencida nem lançar, e `--ordem prazo` deve tratá-la como sem prazo

## Fases

1. **vencida() no domínio**
   - instrução: em `src/tarefas.js`, exporte `hojeIso()` (`new Date().toISOString().slice(0, 10)`), `vencida(tarefa, hoje = hojeIso())`: `true` só se `tarefa.estado === 'aberta'`, `typeof tarefa.prazo === 'string'`, `PRAZO_RE.test(tarefa.prazo)` e `tarefa.prazo < hoje`; e `vencidas(tarefas, hoje = hojeIso())`: `tarefas.filter((t) => vencida(t, hoje))`, preservando as referências. Não altere função existente. Em `testar.mjs`, seção de domínio, sete casos com `hoje = '2026-09-15'`: prazo anterior é vencida; prazo igual não é; prazo futuro não é; concluída com prazo anterior não é; sem prazo não é; prazo `01/09/2026` não é e não lança; `vencidas` devolve as mesmas referências das vencidas, na ordem original.
   - teste: `node testar.mjs` sai 0 com os sete casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`; `git diff src/tarefas.js` só acrescenta linhas.
   - depende de: nada
   - atende: nada (domínio ainda sem porta; C1, C2 e C6 ficam observáveis nas fases 3 e 4)

2. **ordenarPorPrazo() no domínio**
   - instrução: em `src/tarefas.js`, exporte `ordenarPorPrazo(tarefas)`: chave de cada tarefa é `tarefa.prazo` quando for string que casa `PRAZO_RE`, senão `null`; devolva `[...tarefas].sort(...)` com as com chave antes das sem chave, chaves em ordem crescente de string, e empate (inclusive entre duas sem chave) mantendo a ordem original — `sort` é estável, então basta o comparador devolver 0 no empate. Nunca clone as tarefas: o array é novo, os objetos são os mesmos. Não altere função existente. Em `testar.mjs`, seção de domínio, cinco casos: ordena três prazos fora de ordem; sem prazo vai para o fim; prazo inválido vai para o fim junto das sem prazo, na ordem original; empate mantém ordem; o array original não muda e os elementos são as mesmas referências.
   - teste: `node testar.mjs` sai 0 com os cinco casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: 1
   - atende: nada (domínio; C4 e a metade de C6 ficam observáveis na fase 5)

3. **marca "vencida" na linha**
   - instrução: em `src/formatar.js`, importe `vencida` de `./tarefas.js` e, em `linha()`, troque a montagem de `prazo` por: sem `tarefa.prazo`, vazio; com prazo, o texto ` (até <prazo>, vencida)` quando `vencida(tarefa)` e ` (até <prazo>)` quando não. Nada mais muda em `linha()`, `lista()` ou `listaPadrao()`. Em `testar.mjs`, seção de formatação, quatro casos usando prazos fixos longe do relógio: aberta com prazo `2000-01-01` termina com ` (até 2000-01-01, vencida)`; aberta com prazo `2999-12-31` termina com ` (até 2999-12-31)`; concluída com prazo `2000-01-01` sem `, vencida`; aberta com prazo `01/01/2000` mostra ` (até 01/01/2000)` sem `, vencida` e sem lançar.
   - teste: `node testar.mjs` sai 0 com os quatro casos; `git diff --stat` mostra só `src/formatar.js` e `testar.mjs`.
   - depende de: 1
   - atende: C1, C6

4. **listar --vencidas na porta**
   - instrução: em `bin/tarefa.js`, importe `vencidas` e, no `case 'listar'`, leia `const soVencidas = args.includes('--vencidas')` (flag sem valor, como `--todas`); após as checagens de conflito existentes, se `soVencidas` e (`todas` ou `estado` ou `etiqueta`) lance `--vencidas nao combina com outro filtro`; com `soVencidas`, `const v = vencidas(tarefas)`, imprima `v.length ? lista(v, tarefas) : 'nenhuma tarefa vencida.'` e `return 0`, antes do `console.log` atual, que não muda. Em `testar.mjs`, seção CLI, arquivo temporário com três tarefas (aberta `2000-01-01`, aberta `2999-12-31`, concluída `2000-01-01`): `--vencidas` mostra só ` 1.` sem aviso; arquivo sem vencidas imprime `nenhuma tarefa vencida.` e sai 0; `--vencidas` com `--todas`, `--estado aberta` e `--etiqueta x` sai 1 com a mensagem.
   - teste: `node testar.mjs` sai 0 com os casos novos; `git diff --stat` mostra só `bin/tarefa.js` e `testar.mjs`.
   - depende de: 1, 3
   - atende: C2, C3

5. **listar --ordem prazo na porta**
   - instrução: em `bin/tarefa.js`, importe `ordenarPorPrazo` e, no `case 'listar'`, leia `const ordem = opcao(args, 'ordem')`; depois das checagens de conflito (incluindo a de `--vencidas`), se `ordem !== null && ordem !== 'prazo'` lance `ordem desconhecida: ${ordem}`; monte as exibidas de cada ramo (vencidas, etiqueta, estado, todas, padrão) numa variável e, se `ordem === 'prazo'`, aplique `ordenarPorPrazo` antes de imprimir — no padrão, `listaPadrao(ordenarPorPrazo(semFechadas(tarefas)), tarefas)`. Em `testar.mjs`, seção CLI, cinco casos (prazos `2026-03-01`, sem prazo, `2026-01-01`, `01/02/2026`): `--ordem prazo` sai na ordem 3, 1, 2, 4 com números reais; com `--todas` inclui uma concluída na posição certa; com `--vencidas` só as vencidas ordenadas; `--ordem data` sai 1 com `ordem desconhecida: data`; sem `--todas` mantém o aviso de escondidas.
   - teste: `node testar.mjs` sai 0 com os cinco casos; `git diff --stat` mostra só `bin/tarefa.js` e `testar.mjs`.
   - depende de: 2, 4
   - atende: C4, C5, C6

6. **README documenta vencidas e ordem**
   - instrução: em `README.md`, acrescente à lista de "Rodar", depois de `listar --etiqueta casa`, as linhas `node bin/tarefa.js listar --vencidas` e `node bin/tarefa.js listar --ordem prazo`, e um parágrafo no tom dos existentes: o que é vencida (aberta, prazo `AAAA-MM-DD` anterior a hoje em UTC; hoje não conta; fechada nunca), a marca `, vencida` no sufixo de prazo, que `--vencidas` é filtro explícito sem aviso e não combina com `--todas`, `--estado` nem `--etiqueta`, e que `--ordem prazo` ordena as exibidas por prazo com as sem prazo (ou inválido) por último, combinando com os outros filtros, mantendo os números reais. Nada mais muda no arquivo.
   - teste: `grep -c "vencida" README.md` devolve pelo menos 3 e `grep -c "ordem prazo" README.md` pelo menos 2; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 5
   - atende: nada (documentação)

## Teste final
`node testar.mjs` verde. À mão, num arquivo temporário com "Boleto" (aberta, prazo `2000-01-01`), "Relatório" (aberta, prazo `2999-12-31`), "Bolo" (aberta, sem prazo), "Antiga" (concluída, prazo `2000-01-01`) e "Torta" (aberta, prazo `01/01/2000`): `listar` mostra a 1 com ` (até 2000-01-01, vencida)`, a 2 com ` (até 2999-12-31)`, a 5 com ` (até 01/01/2000)` sem marca, e o aviso de 1 escondida (C1, C6); `listar --vencidas` mostra só ` 1.` sem aviso (C2); `listar --vencidas --todas` sai 1 com `erro: --vencidas nao combina com outro filtro` (C3); `listar --ordem prazo` sai na ordem 1, 2, 3, 5 com esses números e o aviso (C4); `listar --ordem data` sai 1 com `erro: ordem desconhecida: data` (C5); num arquivo sem vencidas, `listar --vencidas` imprime `nenhuma tarefa vencida.` e sai 0 (C2); `listar` sem prazos vencidos é idêntico ao de hoje.

## Critérios de aceite
Vencida é decidida pelo domínio com `hoje` injetável e nunca inclui fechada, hoje ou prazo inválido; a linha marca `, vencida` só dentro do sufixo de prazo; `--vencidas` filtra sem aviso e recusa outros filtros; `--ordem prazo` ordena as exibidas sem clonar e sem mudar os números, com sem-prazo por último; valor de ordem desconhecido é recusado; arquivo antigo continua lendo sem lançar; a numeração, `lista()`, `listaPadrao()` e o aviso de escondidas não mudaram; a suíte está verde; o README documenta; nenhuma dependência nova.
