# Etiquetas nas tarefas

## SPEC
### Objetivo
Permitir marcar tarefas com etiquetas curtas (`#casa`, `#trabalho`), na criação e depois, mostrá-las na listagem e filtrar por uma etiqueta, para que uma lista longa possa ser vista por assunto sem depender do título.
### O pedido
"Quero marcar as tarefas por assunto e ver só as de um assunto."
### Escopo
#### Dentro
- campo `etiquetas` na tarefa (lista de strings, sempre presente nas tarefas novas), com leitura tolerante para arquivo antigo
- `nova --etiqueta a,b` e o comando `etiquetar N +a -b`
- `listar --etiqueta x`
- as etiquetas na linha da listagem, depois do título
- casos novos em `testar.mjs` e um parágrafo no `README.md`
#### Fora
- etiquetas em `buscar`, contagem por etiqueta, renomear etiqueta em lote
- qualquer mudança na numeração, em `listaPadrao()` ou no aviso de escondidas
### Decisões já tomadas
- etiqueta válida: só letras minúsculas sem acento, dígitos e hífen, de 1 a 20 caracteres (`/^[a-z0-9-]{1,20}$/`); a entrada é normalizada com `trim().toLowerCase()` antes de validar, e inválida lança `etiqueta inválida: <valor>`
- a lista fica sem repetição e em ordem alfabética, sempre; `etiquetas: []` é o valor de "sem etiqueta"
- arquivo antigo sem o campo é lido como `[]` por `etiquetasDe(tarefa)`, tolerante como `prioridadeDe`
- `etiquetar` aceita `+a` para acrescentar e `-a` para tirar; tirar uma que não existe não é erro; sem nenhuma mudança é erro de uso; vale em qualquer estado da tarefa
- `listar --etiqueta x` é filtro explícito, sem aviso de escondidas, como `--estado`; combina com `--todas`; com `--estado` junto é erro `use --estado ou --etiqueta, nao os dois`
- na linha, as etiquetas aparecem como ` #a #b` logo depois do título e antes de `(prioridade …)`
- a regra mora no domínio; `formatar.js` só mostra; a porta só traduz argumentos
- nenhuma dependência nova no `package.json`
### Como saber que ficou certo
- C1: quando `nova "x" --etiqueta Casa,urgente` for chamado, a tarefa deve nascer com `etiquetas: ["casa", "urgente"]`
- C2: quando `nova "x" --etiqueta "a b"` for chamado, deve sair 1 com `erro: etiqueta inválida: a b`
- C3: quando `etiquetar N +lazer -casa` for chamado, a tarefa N deve ganhar `lazer` e perder `casa`, imprimindo `etiquetas de <título>: #lazer #urgente` e saindo 0
- C4: quando `etiquetar N` for chamado sem `+`/`-`, deve sair 1 com `erro: uso: tarefa etiquetar <N> [+a] [-b]`
- C5: quando `listar --etiqueta casa` for chamado, só as tarefas abertas com `casa` devem aparecer, com o número real e sem aviso de escondidas; com `--todas`, as fechadas também
- C6: quando `listar --etiqueta casa --estado aberta` for chamado, deve sair 1 com `erro: use --estado ou --etiqueta, nao os dois`
- C7: quando uma tarefa tiver etiquetas, `listar` deve mostrar ` #a #b` depois do título e antes de `(prioridade …)`; sem etiquetas, a linha fica igual à de hoje

## Fases

1. **etiquetas no domínio: criar e ler**
   - instrução: em `src/tarefas.js`, exporte `ETIQUETA_RE = /^[a-z0-9-]{1,20}$/` e `normalizarEtiquetas(lista)`: recebe array ou string separada por vírgula, aplica `trim().toLowerCase()` a cada uma, ignora vazias, lança `etiqueta inválida: ${valor}` na primeira que não casar com `ETIQUETA_RE`, e devolve sem repetição e em ordem alfabética. `criar` ganha a opção `etiquetas = []` e grava `etiquetas: normalizarEtiquetas(etiquetas)`. Exporte `etiquetasDe(tarefa)`: devolve `tarefa.etiquetas` se for array, senão `[]`. Não altere outras funções. Em `testar.mjs`, seção de domínio, sete casos: normaliza maiúscula e espaço; ordena e deduplica; string com vírgula; inválida lança; `criar` sem etiquetas grava `[]`; `criar` com etiquetas grava normalizado; `etiquetasDe({})` devolve `[]`.
   - teste: `node testar.mjs` sai 0 com os sete casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: nada
   - atende: nada (domínio ainda sem porta; os critérios de criação ficam observáveis na fase 5)

2. **etiquetar() no domínio**
   - instrução: em `src/tarefas.js`, exporte `etiquetar(tarefa, mudancas)`: `mudancas` é uma lista de strings `+a`/`-b`; separe adições e remoções pelo primeiro caractere, lance `uso: tarefa etiquetar <N> [+a] [-b]` se a lista estiver vazia ou algum item não começar com `+` ou `-`; normalize com `normalizarEtiquetas`; parta de `etiquetasDe(tarefa)`, acrescente as adições, tire as remoções (tirar inexistente não é erro), e devolva `{ ...tarefa, etiquetas }` ordenado e sem repetição, em qualquer estado. Em `testar.mjs`, seção de domínio, seis casos: adiciona; remove; remove inexistente sem erro; lista vazia lança; item sem sinal lança; o original não muda.
   - teste: `node testar.mjs` sai 0 com os seis casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: 1
   - atende: nada (domínio; os critérios de etiquetar ficam observáveis na fase 5)

3. **filtro comEtiqueta() no domínio**
   - instrução: em `src/tarefas.js`, exporte `comEtiqueta(tarefas, etiqueta)`: normaliza a etiqueta com `normalizarEtiquetas([etiqueta])[0]` (inválida lança como sempre) e devolve `tarefas.filter(...)` das que a contêm em `etiquetasDe`, preservando as referências (nunca clonar, a numeração depende da identidade). Em `testar.mjs`, seção de domínio, quatro casos: filtra; normaliza a etiqueta pedida (`Casa` acha `casa`); devolve as mesmas referências; inválida lança.
   - teste: `node testar.mjs` sai 0 com os quatro casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: 2
   - atende: nada (domínio; o critério do filtro fica observável na fase 5)

4. **etiquetas na linha da listagem**
   - instrução: em `src/formatar.js`, importe `etiquetasDe` e, em `linha()`, monte `const etiquetas = etiquetasDe(tarefa).map((e) => ' #' + e).join('')` e insira logo depois de `${tarefa.titulo}` e antes de `${sufixoPrioridade}`. Nada mais muda em `linha()`, `lista()` ou `listaPadrao()`. Em `testar.mjs`, seção de formatação, três casos: tarefa com `["casa", "urgente"]` mostra ` #casa #urgente` entre o título e `(prioridade`; sem etiquetas a linha é idêntica à de antes; tarefa antiga sem o campo também.
   - teste: `node testar.mjs` sai 0 com os três casos; `git diff --stat` mostra só `src/formatar.js` e `testar.mjs`.
   - depende de: 1
   - atende: C7

5. **porta: nova --etiqueta, etiquetar e listar --etiqueta**
   - instrução: em `bin/tarefa.js`: `nova` passa `etiquetas: opcao(args, 'etiqueta') ?? []` a `criar`; novo `case 'etiquetar'`: `[n, ...mudancas] = args`, resolve o índice (`não existe a tarefa ${n}`), `tarefas[i] = etiquetar(tarefas[i], mudancas)`, `gravar`, imprime `etiquetas de ${titulo}: ` + as etiquetas como ` #a #b` (ou `nenhuma`), `return 0`; em `listar`, leia `--etiqueta`; com `--estado` junto lance `use --estado ou --etiqueta, nao os dois`; com etiqueta, a base é `todas ? tarefas : semFechadas(tarefas)` filtrada por `comEtiqueta`, impressa com `lista(filtradas, tarefas)` sem aviso. Uso do `default` ganha `etiquetar`. Em `testar.mjs`, seção CLI, seis casos cobrindo C1 a C6 com arquivo temporário.
   - teste: `node testar.mjs` sai 0 com os seis casos; à mão, `nova "Lavar" --etiqueta casa`, `etiquetar 1 +urgente`, `listar --etiqueta casa` mostra ` 1. [ ] Lavar #casa #urgente (prioridade media)`.
   - depende de: 2, 3, 4
   - atende: C1, C2, C3, C4, C5, C6

6. **README documenta etiquetas**
   - instrução: em `README.md`, acrescente à lista de "Rodar" as linhas `node bin/tarefa.js nova "lavar roupa" --etiqueta casa,urgente`, `node bin/tarefa.js etiquetar 1 +lazer -urgente` e `node bin/tarefa.js listar --etiqueta casa`, e um parágrafo no tom dos existentes: o que é etiqueta válida, que a lista fica ordenada e sem repetição, que `listar --etiqueta` é filtro explícito sem aviso, combina com `--todas` e não com `--estado`, e como aparece na linha. Nada mais muda no arquivo.
   - teste: `grep -c "etiqueta" README.md` devolve pelo menos 5; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 5
   - atende: nada (documentação)

## Teste final
`node testar.mjs` verde. À mão, num arquivo temporário: `nova "Lavar roupa" --etiqueta Casa,urgente` grava `["casa","urgente"]` (C1); `nova "x" --etiqueta "a b"` sai 1 com `etiqueta inválida` (C2); `etiquetar 1 +lazer -casa` imprime `etiquetas de Lavar roupa: #lazer #urgente` (C3); `etiquetar 1` sai 1 com o uso (C4); `nova "Relatório" --etiqueta trabalho`, `concluir 2`, `listar --etiqueta trabalho` não mostra nada e `listar --etiqueta trabalho --todas` mostra a 2 com `[x]`, sem aviso (C5); `listar --etiqueta casa --estado aberta` sai 1 (C6); `listar` mostra ` 1. [ ] Lavar roupa #lazer #urgente (prioridade media)` (C7); `listar` sem etiquetas em nenhuma tarefa é idêntico ao de hoje.

## Critérios de aceite
Etiquetas nascem normalizadas, ordenadas e sem repetição; `etiquetar` acrescenta e tira em qualquer estado; `listar --etiqueta` filtra sem aviso, combina com `--todas` e recusa `--estado`; a linha mostra ` #a #b` no lugar combinado e fica idêntica sem etiquetas; arquivo antigo continua lendo; a numeração, `listaPadrao()` e o aviso de escondidas não mudaram; a suíte está verde; o README documenta; nenhuma dependência nova.
