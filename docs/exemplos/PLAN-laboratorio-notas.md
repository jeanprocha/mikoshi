# Notas na tarefa e o comando ver

## SPEC
### Objetivo
Permitir registrar notas datadas numa tarefa com `anotar N <texto>` e ver o detalhe completo de uma tarefa com `ver N` — estado, prazo, prioridade, etiquetas, dependência, datas e notas — para que o contexto de uma tarefa (por que foi cancelada, o que ficou faltando, com quem falar) more na própria tarefa e não fora da lista.
### O pedido
"Quero anotar coisas numa tarefa e depois ver tudo dela numa tela só."
### Escopo
#### Dentro
- funções de domínio `anotar(tarefa, texto, agora)` e `notasDe(tarefa)` em `src/tarefas.js`; `criar` passa a gravar `notas: []`
- função de formatação `detalhe(tarefa, indice, tarefas)` em `src/formatar.js`
- comandos `anotar <N> <texto>` e `ver <N>` em `bin/tarefa.js`, com a linha de uso atualizada
- casos novos em `testar.mjs` e um parágrafo no `README.md`
#### Fora
- editar ou apagar nota, limite de notas, notas em `listar` ou `buscar`
- qualquer mudança em `linha()`, `lista()`, `listaPadrao()` ou na numeração
### Decisões já tomadas
- uma nota é `{ em: <ISO>, texto: <string> }`; `notas` é sempre um array nas tarefas novas (`criar` grava `notas: []`) e arquivo antigo sem o campo é lido como `[]` por `notasDe(tarefa)`, tolerante como `etiquetasDe`
- o texto passa por `String(texto ?? '').replace(/\s+/g, ' ').trim()`; vazio lança `nota precisa de texto`; não há limite de tamanho
- `anotar` vale em qualquer estado (registrar por que cancelou ou o que ficou faltando é o uso mais comum); devolve objeto novo com `notas` novo (a nota ao fim), sem mutar o original nem o array antigo
- `agora` é parâmetro de `anotar` (padrão `new Date().toISOString()`) para o teste não depender do relógio; a porta nunca passa
- `ver N` imprime a linha de `linha()` da tarefa e depois, uma por linha com dois espaços na frente: `estado: <estado>`, `prazo: <prazo>` ou `prazo: nenhum`, `prioridade: <prioridade>` (via `prioridadeDe`), `etiquetas: #a #b` ou `etiquetas: nenhuma`, `depende de: <M> (<título da M>)` ou `depende de: nada`, `criada em: AAAA-MM-DD` só se `criadaEm` existir, `fechada em: AAAA-MM-DD` e `motivo: <motivo>` só se existirem, `reaberta em: AAAA-MM-DD` só se existir, e por fim `notas:` seguida de uma linha `  - AAAA-MM-DD HH:MM <texto>` por nota (o `em` em UTC, `em.slice(0, 16).replace('T', ' ')`) na ordem de inserção, ou `notas: nenhuma`
- a montagem do detalhe mora em `formatar.js`; a porta só resolve o índice e imprime
- `anotar` imprime `anotada: <título> (N nota)` ou `(N notas)` e sai 0; o texto é `args.slice(1).join(' ')`, como `renomear`; sem N é erro de uso `uso: tarefa anotar <N> <texto>`; N inexistente é `não existe a tarefa N`
- `ver` sem N é `uso: tarefa ver <N>`; N inexistente é `não existe a tarefa N`
- nenhuma dependência nova no `package.json`
### Como saber que ficou certo
- C1: quando `anotar N Falar com o Pedro` for chamado, a tarefa N deve ganhar `{ em, texto: "Falar com o Pedro" }` ao fim de `notas`, o comando deve imprimir `anotada: <título> (1 nota)` e sair 0; uma segunda nota entra depois da primeira e imprime `(2 notas)`
- C2: quando `anotar N` vier sem texto ou só com espaços, deve sair 1 com `erro: nota precisa de texto`, sem alterar a tarefa
- C3: quando `anotar` for chamado numa tarefa concluída ou cancelada, deve gravar a nota igual, sem mudar o estado
- C4: quando `ver N` for chamado, deve imprimir a mesma linha que `listar` mostra para N e depois `estado:`, `prazo:`, `prioridade:`, `etiquetas:`, `depende de:` e `notas:` nesse formato e nessa ordem, com uma linha `  - AAAA-MM-DD HH:MM texto` por nota
- C5: quando `ver` vier sem N ou com N inexistente, deve sair 1 com `erro: uso: tarefa ver <N>` ou `erro: não existe a tarefa N`
- C6: quando a tarefa vier de arquivo antigo sem `notas`, `ver` deve mostrar `notas: nenhuma` e `anotar` deve gravar a primeira nota, sem lançar

## Fases

1. **anotar() e notasDe() no domínio**
   - instrução: em `src/tarefas.js`, exporte `notasDe(tarefa)` (devolve `tarefa.notas` se for array, senão `[]`) e `anotar(tarefa, texto, agora = new Date().toISOString())`: `t = String(texto ?? '').replace(/\s+/g, ' ').trim()`; vazio lança `nota precisa de texto`; devolve `{ ...tarefa, notas: [...notasDe(tarefa), { em: agora, texto: t }] }`. Em `criar`, acrescente `notas: []` ao objeto devolvido. Não altere outra função. Em `testar.mjs`, seção de domínio, oito casos com `agora` fixo: grava `{em, texto}`; segunda nota vem depois; espaços normalizados; vazio lança; só espaços lança; concluída aceita e mantém `estado`; original e array antigo intactos; `notasDe({})` é `[]` e `criar('x').notas` é `[]`. Caso existente que compare o objeto inteiro de `criar` ganha `notas: []` no esperado; os demais não mudam.
   - teste: `node testar.mjs` sai 0 com os oito casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: nada
   - atende: nada (domínio ainda sem porta; C1, C2, C3 e C6 ficam observáveis na fase 3)

2. **detalhe() na formatação**
   - instrução: em `src/formatar.js`, importe `notasDe` e exporte `detalhe(tarefa, indice, tarefas = [])`: primeira linha é `linha(tarefa, indice, tarefas)`; depois, as linhas do formato fixado em "Decisões já tomadas" (dois espaços na frente, ordem `estado`, `prazo`, `prioridade`, `etiquetas`, `depende de`, datas, `notas`; datas só quando existem; `nenhum`/`nenhuma`/`nada` nos vazios; título da dependência via `tarefas[M-1]`), unidas por `\n`. Não altere `linha()`, `lista()` nem `listaPadrao()`. Em `testar.mjs`, seção de formatação, cinco casos: completa (prazo, etiquetas, depende, criadaEm, duas notas) bate com a string exata; mínima mostra os vazios e nenhuma data; cancelada mostra `fechada em` e `motivo`; reaberta mostra `reaberta em`; `depende` inexistente mostra só o número.
   - teste: `node testar.mjs` sai 0 com os cinco casos; `git diff --stat` mostra só `src/formatar.js` e `testar.mjs`.
   - depende de: 1
   - atende: nada (formatação ainda sem porta; C4 e a metade de C6 ficam observáveis na fase 4)

3. **comando anotar na porta**
   - instrução: em `bin/tarefa.js`, importe `anotar` e `notasDe` e acrescente `case 'anotar'` no molde de `renomear`: sem `args[0]`, lance `uso: tarefa anotar <N> <texto>`; sem tarefa na posição, lance `não existe a tarefa ${args[0]}`; `tarefas[i] = anotar(tarefas[i], args.slice(1).join(' '))`; `gravar`; imprima `anotada: ${titulo} (N nota)` ou `(N notas)`, N de `notasDe`; `return 0`. No uso do `default`, inclua `anotar` após `etiquetar`. Em `testar.mjs`, seção CLI, cinco casos (uma aberta, uma concluída): (a) `anotar 1 Falar com o Pedro` sai 0, imprime `(1 nota)` e grava o texto com `em` em ISO; (b) a segunda imprime `(2 notas)` e fica depois; (c) `anotar 1` sai 1 com `nota precisa de texto`, arquivo intacto; (d) na concluída sai 0 e mantém o estado; (e) `anotar 9 x` sai 1 com `não existe a tarefa 9`.
   - teste: `node testar.mjs` sai 0 com os cinco casos; `git diff --stat` mostra só `bin/tarefa.js` e `testar.mjs`.
   - depende de: 1
   - atende: C1, C2, C3

4. **comando ver na porta**
   - instrução: em `bin/tarefa.js`, importe `detalhe` de `../src/formatar.js` e acrescente `case 'ver'`: sem `args[0]`, lance `uso: tarefa ver <N>`; sem tarefa na posição, lance `não existe a tarefa ${args[0]}`; `console.log(detalhe(tarefas[i], i, tarefas))`; `return 0`. No uso do `default`, inclua `ver` depois de `buscar`. Em `testar.mjs`, seção CLI, quatro casos com arquivo temporário: (a) tarefa com prazo, etiqueta, dependência e uma nota: a primeira linha da saída é idêntica à dela em `listar --todas` e as demais seguem o formato até `notas:` e a nota; (b) `ver` sem N sai 1 com `uso: tarefa ver <N>`; (c) `ver 9` sai 1 com `não existe a tarefa 9`; (d) arquivo antigo (sem `notas` e sem `criadaEm`) mostra `notas: nenhuma` e nenhuma linha `criada em`, e `anotar 1 x` nele grava a primeira nota e sai 0.
   - teste: `node testar.mjs` sai 0 com os quatro casos; `git diff --stat` mostra só `bin/tarefa.js` e `testar.mjs`.
   - depende de: 2, 3
   - atende: C4, C5, C6

5. **README documenta anotar e ver**
   - instrução: em `README.md`, acrescente à lista de "Rodar", depois de `listar --ordem prazo`, as linhas `node bin/tarefa.js anotar 1 "falar com o Pedro antes"` e `node bin/tarefa.js ver 1`, e um parágrafo no tom dos existentes: `anotar N <texto>` acrescenta uma nota datada à tarefa, em qualquer estado, e imprime quantas notas ela tem; texto vazio é recusado com `erro: nota precisa de texto` e código 1; `ver N` mostra a linha da tarefa igual à de `listar` e, abaixo, estado, prazo, prioridade, etiquetas, dependência (com o título da tarefa de que depende), as datas que existirem e as notas em ordem, com data e hora em UTC; `ver` sem número ou com número inexistente é erro e sai 1. Nada mais muda no arquivo.
   - teste: `grep -c "anotar" README.md` devolve pelo menos 3 e `grep -c "ver N" README.md` pelo menos 1; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 4
   - atende: nada (documentação)

## Teste final
`node testar.mjs` verde. À mão, num arquivo temporário com "Comprar pão" (aberta, prazo `2999-12-31`, etiqueta `casa`) e "Pagar boleto" (concluída): `anotar 1 Falar com o Pedro` imprime `anotada: Comprar pão (1 nota)` e `anotar 1 Levar sacola` imprime `(2 notas)` (C1); `anotar 1` imprime `erro: nota precisa de texto` e sai 1 (C2); `anotar 2 Pago no app` funciona e `listar --todas` continua mostrando a 2 com `[x]` (C3); `ver 1` mostra a linha ` 1. [ ] Comprar pão #casa (prioridade media) (até 2999-12-31)` e abaixo `estado: aberta`, `prazo: 2999-12-31`, `prioridade: media`, `etiquetas: #casa`, `depende de: nada`, `criada em: <hoje>`, `notas:` e as duas notas com data e hora (C4); `ver` e `ver 9` saem 1 com as mensagens de uso e de inexistente (C5); num arquivo antigo sem `notas`, `ver 1` mostra `notas: nenhuma` e `anotar 1 x` grava a primeira (C6); `listar` fica idêntico ao de hoje.

## Critérios de aceite
Notas nascem no domínio, datadas, normalizadas e em ordem, em qualquer estado, sem mutar o original; `ver` mostra a linha de `listar` e o detalhe no formato combinado, com `nenhum`/`nenhuma`/`nada` nos vazios e só as datas que existem; erros de uso e de número inexistente saem com as mensagens combinadas e código 1; arquivo antigo continua lendo; `linha()`, `lista()`, `listaPadrao()` e a numeração não mudaram; a suíte está verde; o README documenta; nenhuma dependência nova.
