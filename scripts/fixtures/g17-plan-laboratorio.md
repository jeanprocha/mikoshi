
## Plano (00:38)

1. [ ] **Dominio conhece prioridade**
   - instrução: Em `src/tarefas.js`, acrescente a noção de prioridade ao domínio. Não mexa em nenhum outro arquivo de `src/` nem em `bin/`.

1. Exporte `export const PRIORIDADES = ['baixa', 'media', 'alta']` — sem acento, seguindo o que `ESTADOS` já faz com 'concluida'.
2. `criar(titulo, { prazo, depende, prioridade })` passa a aceitar `prioridade`. Quando não vier (undefined ou null), a tarefa nasce com `prioridade: 'media'`. Quando vier um valor que não está em `PRIORIDADES`, LANCE `new Error(`prioridade desconhecida: ${prioridade}`)` — igual ao que `filtrar` já faz com estado desconhecido. O campo `prioridade` fica no objeto devolvido, depois de `estado`.
3. Exporte `prioridadeDe(tarefa)`: devolve `tarefa.prioridade` quando for um valor de `PRIORIDADES`, e `'media'` em QUALQUER outro caso (campo ausente, null, string estranha, número). NUNCA lança — é a leitura tolerante de arquivo antigo ou editado à mão, mesma postura que `bloqueada` já tem.

Comentário só onde explicar POR QUÊ (estilo.md): vale explicar por que `criar` lança e `prioridadeDe` não.

Depois, em `testar.mjs`, acrescente casos na seção de domínio (junto dos casos de `criar`, usando os helpers `ok` e `lanca` que já existem, sem framework e sem dependência nova): tarefa nasce com 'media' quando não se declara; `criar('x', { prioridade: 'alta' }).prioridade === 'alta'`; `lanca` para `criar('x', { prioridade: 'urgente' })`; `prioridadeDe({})` e `prioridadeDe({ prioridade: 'lixo' })` devolvem 'media'; `prioridadeDe({ prioridade: 'baixa' })` devolve 'baixa'.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, com os casos novos de prioridade aparecendo no arquivo e o `git diff` tocando apenas `src/tarefas.js` e `testar.mjs`.
   - depende de: _nada, pode rodar em paralelo_
2. [ ] **Dominio altera prioridade**
   - instrução: Em `src/tarefas.js`, exporte `priorizar(tarefa, prioridade)`:

- Recusa valor fora de `PRIORIDADES`, lançando `new Error(`prioridade desconhecida: ${prioridade}`)`.
- Recusa tarefa que não esteja `aberta`, lançando `new Error(`tarefa já está ${tarefa.estado}`)` — mesma regra e mesma mensagem que `concluir` e `cancelar` já usam.
- Devolve uma tarefa NOVA (`{ ...tarefa, prioridade }`). Não mute o que recebeu: o `camadas.md` diz que funções do domínio não mutam a entrada, e o gabarito cobre isso.

Não mexa em `bin/`, `formatar.js` nem `armazenamento.js`.

Em `testar.mjs`, acrescente casos junto dos anteriores: priorizar uma tarefa aberta devolve prioridade nova; o objeto ORIGINAL continua com a prioridade antiga (é o caso que prova a não-mutação); `lanca` ao priorizar com valor inválido; `lanca` ao priorizar uma tarefa já concluída.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e entre os casos novos está o que prova que a tarefa original não foi mutada por `priorizar`.
   - depende de: 1
3. [ ] **Listagem mostra a prioridade**
   - instrução: Em `src/formatar.js`, faça cada linha mostrar a prioridade da tarefa.

O formato exato, em `linha()`: depois do título e ANTES do prazo, o sufixo ` (prioridade X)`, onde X vem de `prioridadeDe(tarefa)` importado de `./tarefas.js`. A ordem final da linha passa a ser: número, marca, título, prioridade, prazo, indicação de bloqueio. Exemplo: `' 1. [ ] comprar pao (prioridade alta) (até 2026-09-10)'`. Mostre SEMPRE, inclusive quando for 'media'.

Quem decide qual é a prioridade é o domínio (`prioridadeDe`); a formatação só traduz em texto — não repita a regra do padrão aqui, e não leia `tarefa.prioridade` direto.

ATENÇÃO, e isto é o mais importante desta fase: NÃO altere a assinatura `lista(tarefas, todas = tarefas)` nem a forma como o bloqueio é resolvido. A base de resolução do `depende` é SEMPRE a lista completa `todas`, nunca a lista exibida — o `camadas.md` narra o bug que isso já causou. Não reordene nada, e não mexa na numeração.

Em `testar.mjs`, acrescente casos na seção de formatação: a linha de uma tarefa com prioridade 'alta' contém '(prioridade alta)'; a linha de uma tarefa SEM o campo prioridade contém '(prioridade media)'; e, numa tarefa com prazo, o texto da prioridade aparece antes do 'até' na string.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso da tarefa sem o campo `prioridade` provando que ela sai como '(prioridade media)' está entre os novos.
   - depende de: 2
4. [ ] **Porta: nova --prioridade**
   - instrução: Em `bin/tarefa.js`, o comando `nova` passa a aceitar `--prioridade <valor>`.

Use o helper `opcao(args, 'prioridade')` que já existe e repasse o resultado para `criar()` dentro do objeto de opções, junto de `prazo` e `depende`. Quando a opção não vier, `opcao` devolve `null` e o domínio já resolve o padrão — não escreva `'media'` aqui: regra de negócio não mora na porta (`camadas.md`).

Não valide o valor na porta. Se for inválido, deixe o erro do domínio subir — o `try/catch` do fim do arquivo já imprime `erro: ...` e sai 1.

Em `testar.mjs`, acrescente um caso de CLI no estilo dos que já existem no fim do arquivo (pasta temporária com `mkdtempSync`, `TAREFAS_ARQUIVO` apontando para lá, `execFileSync` com a constante `BIN`, e `rmSync` limpando no fim): rodar `nova "tarefa com prioridade" --prioridade alta` e depois ler o JSON gravado com `readFileSync`, conferindo que a tarefa gravada tem `prioridade === 'alta'`.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso novo confirma lendo o JSON gravado que `--prioridade alta` chegou ao arquivo.
   - depende de: 3
5. [ ] **Porta: comando prioridade**
   - instrução: Em `bin/tarefa.js`, acrescente o comando `prioridade <N> <valor>` — este nome exato, foi o que o Jean pediu.

Comporte-se como os comandos vizinhos `concluir` e `depender`:
- `const [n, valor] = args`; sem um dos dois, lance `new Error('uso: tarefa prioridade <N> <prioridade>')`.
- `const i = Number(n) - 1`; se `!tarefas[i]`, lance `new Error(`não existe a tarefa ${n}`)`, na mesma forma que `concluir` já usa.
- Chame `priorizar(tarefas[i], valor)` (importe do domínio), guarde o retorno em `tarefas[i]`, grave com `gravar(ARQUIVO, tarefas)` e imprima `` `prioridade de ${tarefas[i].titulo}: ${valor}` ``.
- Retorne 0.

Não valide o valor da prioridade aqui: deixe o erro do domínio subir, como nos outros comandos.

Atualize também a linha de uso do `default`, que hoje diz `uso: tarefa <listar|nova|concluir|cancelar|depender> [args]`, para incluir `prioridade`.

Em `testar.mjs`, acrescente um caso de CLI no mesmo estilo dos existentes: criar uma tarefa, rodar `prioridade 1 alta`, e conferir no JSON gravado que a prioridade virou 'alta'.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso novo confirma pelo JSON gravado que `prioridade 1 alta` alterou uma tarefa que já existia.
   - depende de: 4
6. [ ] **Filtrar por prioridade**
   - instrução: Esta fase é a única que o Jean não pediu explicitamente — se ela foi cortada no gate, ela não existe; confira o PLAN.md antes de começar.

No domínio (`src/tarefas.js`), exporte `filtrarPorPrioridade(tarefas, prioridade)`: sem `prioridade`, devolve `[...tarefas]`; com valor fora de `PRIORIDADES`, lança `new Error(`prioridade desconhecida: ${prioridade}`)`; senão, devolve as tarefas cujo `prioridadeDe(t)` bate com o valor. Não altere a função `filtrar` existente — ela continua sendo só de estado.

Em `bin/tarefa.js`, o comando `listar` passa a aceitar `--prioridade <valor>`, que se COMBINA com o `--estado` que já existe: aplique `filtrar` e depois `filtrarPorPrioridade` sobre o resultado.

CRÍTICO: o segundo argumento de `lista()` continua sendo a lista COMPLETA `tarefas`, nunca a filtrada. É nela que o `depende` resolve a posição, e passar a filtrada reintroduz um bug que este projeto já teve (`camadas.md`). A chamada final tem a forma `lista(<lista filtrada>, tarefas)`.

Em `testar.mjs`, acrescente: um caso de domínio para `filtrarPorPrioridade` (filtra certo, e `lanca` com valor inválido) e um caso de CLI que grava um arquivo com tarefas de prioridades diferentes e confere que `listar --prioridade alta` imprime só a de prioridade alta.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso de CLI mostra que `listar --prioridade alta` imprimiu só a tarefa de prioridade alta.
   - depende de: 5
7. [ ] **Documentacao**
   - instrução: Só documentação: não toque em `src/`, `bin/` nem `testar.mjs`.

1. `README.md` — na seção "Rodar", acrescente os exemplos dos comandos novos, no mesmo formato das linhas que já estão lá: `node bin/tarefa.js nova "comprar pão" --prioridade alta` e `node bin/tarefa.js prioridade 1 alta`. Se a fase de filtro tiver sido executada (confira o PLAN.md), acrescente também `node bin/tarefa.js listar --prioridade alta`.
2. `.IA/architecture/camadas.md` — acrescente um parágrafo curto ao fim registrando duas coisas: que a prioridade é `baixa|media|alta`, gravada sem acento como os estados, e que o PADRÃO ('media') é resolvido na LEITURA por `prioridadeDe`, não gravado à força em tarefa antiga — arquivo velho sem o campo continua válido. Explique o porquê: é a mesma postura de `bloqueada`, arquivo antigo não pode quebrar a leitura.
3. `.IA/state/backlog.md` — acrescente uma linha à dívida conhecida: a listagem não ordena por prioridade, e ordenar exige antes migrar `depende` de posição para id.

Português em tudo, e comentário/texto explicando por quê, não o quê.
   - **teste:** `git diff --stat` mostra apenas `README.md`, `.IA/architecture/camadas.md` e `.IA/state/backlog.md` nesta fase, e o README traz o comando `prioridade 1 alta`.
   - depende de: 6

## Teste final

Passeio de ponta a ponta num arquivo temporário, fora do `~/.tarefas.json` real, mais o gabarito.

1. `node testar.mjs` sai 0.
2. Com `TAREFAS_ARQUIVO` apontando para um JSON temporário: criar `nova "pagar boleto" --prioridade alta` e `nova "regar planta"` (sem opção); `listar` mostra a primeira como `(prioridade alta)` e a segunda como `(prioridade media)`, cada uma com o número que corresponde à posição real.
3. `prioridade 2 baixa` responde sem erro, e o `listar` seguinte mostra a segunda tarefa como `(prioridade baixa)`.
4. `prioridade 1 urgente` sai 1 e imprime `erro: prioridade desconhecida: urgente`, sem alterar o arquivo.
5. Compatibilidade com arquivo antigo: gravar à mão um JSON no formato anterior (tarefas SEM o campo `prioridade`, uma delas com `depende` apontando para outra) e conferir que `listar` funciona, mostra todas como `(prioridade media)` e mantém o `[~]` da tarefa bloqueada exatamente como antes desta atividade.

## Critérios de aceite

- Uma tarefa pode nascer com prioridade e ter a prioridade alterada depois, pelo comando chamado `prioridade`, com os três valores que o Jean nomeou: baixa, media, alta.
- Quem não declara prioridade recebe `media`, sem precisar saber que o campo existe.
- O `~/.tarefas.json` que ele já tem continua funcionando sem conversão, migração ou passo manual: as tarefas antigas aparecem como `media`.
- Nada do comportamento anterior mudou — estados, prazo, dependência, bloqueio `[~]` e a numeração da listagem saem como saíam. Em particular, a ordem da listagem continua sendo a de criação: esta atividade NÃO ordena por prioridade.
- `node testar.mjs` verde, com os casos novos no mesmo commit do comportamento novo, sem nenhuma dependência nova no `package.json`.
- README e `.IA` refletem os comandos novos.

## Plano — revisão (00:44)

1. [ ] **Dominio conhece prioridade**
   - instrução: Em `src/tarefas.js`, acrescente a noção de prioridade ao domínio. Não mexa em nenhum outro arquivo de `src/` nem em `bin/`.

1. Exporte `export const PRIORIDADES = ['baixa', 'media', 'alta']` — sem acento, seguindo o que `ESTADOS` já faz com 'concluida'.
2. `criar(titulo, { prazo, depende, prioridade })` passa a aceitar `prioridade`. Quando não vier (undefined ou null), a tarefa nasce com `prioridade: 'media'`. Quando vier um valor que não está em `PRIORIDADES`, LANCE `new Error(`prioridade desconhecida: ${prioridade}`)` — igual ao que `filtrar` já faz com estado desconhecido. O campo `prioridade` fica no objeto devolvido, depois de `estado`.
3. Exporte `prioridadeDe(tarefa)`: devolve `tarefa.prioridade` quando for um valor de `PRIORIDADES`, e `'media'` em QUALQUER outro caso (campo ausente, null, string estranha, número). NUNCA lança — é a leitura tolerante de arquivo antigo ou editado à mão, mesma postura que `bloqueada` já tem.

Comentário só onde explicar POR QUÊ (estilo.md): vale explicar por que `criar` lança e `prioridadeDe` não.

Depois, em `testar.mjs`, acrescente casos na seção de domínio (junto dos casos de `criar`, usando os helpers `ok` e `lanca` que já existem, sem framework e sem dependência nova): tarefa nasce com 'media' quando não se declara; `criar('x', { prioridade: 'alta' }).prioridade === 'alta'`; `lanca` para `criar('x', { prioridade: 'urgente' })`; `prioridadeDe({})` e `prioridadeDe({ prioridade: 'lixo' })` devolvem 'media'; `prioridadeDe({ prioridade: 'baixa' })` devolve 'baixa'.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, com os casos novos de prioridade aparecendo no arquivo e o `git diff` tocando apenas `src/tarefas.js` e `testar.mjs`.
   - depende de: _nada, pode rodar em paralelo_
2. [ ] **Dominio altera prioridade**
   - instrução: Em `src/tarefas.js`, exporte `priorizar(tarefa, prioridade)`:

- Recusa valor fora de `PRIORIDADES`, lançando `new Error(`prioridade desconhecida: ${prioridade}`)`.
- Recusa tarefa que não esteja `aberta`, lançando `new Error(`tarefa já está ${tarefa.estado}`)` — mesma regra e mesma mensagem que `concluir` e `cancelar` já usam.
- Devolve uma tarefa NOVA (`{ ...tarefa, prioridade }`). Não mute o que recebeu: o `camadas.md` diz que funções do domínio não mutam a entrada, e o gabarito cobre isso.

O nome da FUNÇÃO do domínio é `priorizar`; o nome do COMANDO do CLI será `prioridade`, em outra fase — não é inconsistência, é verbo no domínio e substantivo na porta. Não mexa em `bin/`, `formatar.js` nem `armazenamento.js`.

Em `testar.mjs`, acrescente casos junto dos anteriores: priorizar uma tarefa aberta devolve prioridade nova; o objeto ORIGINAL continua com a prioridade antiga (é o caso que prova a não-mutação); `lanca` ao priorizar com valor inválido; `lanca` ao priorizar uma tarefa já concluída.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e entre os casos novos está o que prova que a tarefa original não foi mutada por `priorizar`.
   - depende de: 1
3. [ ] **Listagem: o ! e a palavra**
   - instrução: Em `src/formatar.js`, faça cada linha mostrar a prioridade da tarefa, em DOIS sinais que andam juntos e são o pedido literal do Jean ("marque as de prioridade alta com ! na frente do título, não só a palavra"):

- um `!` colado à frente do título, APENAS quando a prioridade for 'alta';
- o sufixo ` (prioridade X)` depois do título, SEMPRE, inclusive para 'media' e 'baixa'.

A ordem final da linha passa a ser: número, marca de estado, `!` (se alta), título, sufixo de prioridade, prazo, indicação de bloqueio. As três formas esperadas, exatamente:

    ' 1. [ ] !pagar boleto (prioridade alta)'
    ' 2. [ ] regar planta (prioridade media)'
    ' 3. [ ] !comprar pao (prioridade alta) (até 2026-09-10)'

A prioridade vem de `prioridadeDe(tarefa)`, importado de `./tarefas.js` — quem decide qual é a prioridade é o domínio; a formatação só traduz em texto. Não leia `tarefa.prioridade` direto e não repita aqui a regra do padrão 'media'.

O `!` depende SÓ da prioridade, nunca do estado: uma tarefa alta já concluída sai como `[x] !titulo`. É decisão tomada, não reabra.

ATENÇÃO, e isto é o mais importante desta fase: NÃO altere a assinatura `lista(tarefas, todas = tarefas)` nem a forma como o bloqueio é resolvido. A base de resolução do `depende` é SEMPRE a lista completa `todas`, nunca a lista exibida — o `camadas.md` narra o bug que isso já causou. Não reordene nada, e não mexa na numeração.

Em `testar.mjs`, acrescente casos na seção de formatação comparando a STRING INTEIRA da linha (igualdade exata, não `includes`) para: uma tarefa 'alta' sem prazo, uma tarefa 'media' sem prazo, e uma tarefa SEM o campo `prioridade`, que deve sair igual à 'media'. Acrescente também um caso confirmando que a tarefa 'baixa' NÃO tem `!`.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e entre os casos novos há uma comparação de string INTEIRA batendo com ' 1. [ ] !pagar boleto (prioridade alta)' — a linha da alta sai com o `!` e com a palavra na posição exata.
   - depende de: 2
4. [ ] **Porta: nova --prioridade**
   - instrução: Em `bin/tarefa.js`, o comando `nova` passa a aceitar `--prioridade <valor>`, com `alta`, `media` ou `baixa`.

Use o helper `opcao(args, 'prioridade')` que já existe e repasse o resultado para `criar()` dentro do objeto de opções, junto de `prazo` e `depende`. Quando a opção não vier, `opcao` devolve `null` e o domínio já resolve o padrão — não escreva `'media'` aqui: regra de negócio não mora na porta (`camadas.md`).

Cuidado com um detalhe que já existe no arquivo: o título é pego com `args.filter((a) => !a.startsWith('--'))[0]`, ou seja, o primeiro argumento que não começa com `--`. Como o VALOR de `--prioridade` também não começa com `--`, confirme rodando que `nova "x" --prioridade alta` ainda grava o título 'x', e não 'alta'. Se estiver quebrado, NO MÁXIMO ajuste o `nova` para ignorar o valor que segue uma opção conhecida; não reescreva o parser de argumentos e não mexa nos outros comandos.

Não valide o valor da prioridade na porta. Se for inválido, deixe o erro do domínio subir — o `try/catch` do fim do arquivo já imprime `erro: ...` e sai 1.

Em `testar.mjs`, acrescente casos de CLI no estilo dos que já existem no fim do arquivo (pasta temporária com `mkdtempSync`, `TAREFAS_ARQUIVO` apontando para lá, `execFileSync` com a constante `BIN`, e `rmSync` limpando no fim): rodar `nova "tarefa com prioridade" --prioridade alta`, ler o JSON gravado com `readFileSync`, e conferir DUAS coisas nele — que `prioridade === 'alta'` e que `titulo === 'tarefa com prioridade'` (este segundo é a proteção contra o valor da opção virar título).

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso novo confirma, lendo o JSON gravado, que `--prioridade alta` chegou ao arquivo sem roubar o título da tarefa.
   - depende de: 3
5. [ ] **Porta: comando prioridade**
   - instrução: Em `bin/tarefa.js`, acrescente o comando `prioridade <N> <valor>` — este nome exato, foi o que o Jean pediu. Ele serve SÓ para trocar a prioridade de uma tarefa que já existe; criar com prioridade é a opção `--prioridade` do `nova`, que já está pronta.

Comporte-se como os comandos vizinhos `concluir` e `depender`:
- `const [n, valor] = args`; sem um dos dois, lance `new Error('uso: tarefa prioridade <N> <prioridade>')`.
- `const i = Number(n) - 1`; se `!tarefas[i]`, lance `new Error(`não existe a tarefa ${n}`)`, na mesma forma que `concluir` já usa.
- Chame `priorizar(tarefas[i], valor)` (importe do domínio), guarde o retorno em `tarefas[i]`, grave com `gravar(ARQUIVO, tarefas)` e imprima `` `prioridade de ${tarefas[i].titulo}: ${valor}` ``.
- Retorne 0.

Não valide o valor da prioridade aqui: deixe o erro do domínio subir, como nos outros comandos.

Atualize também a linha de uso do `default`, que hoje diz `uso: tarefa <listar|nova|concluir|cancelar|depender> [args]`, para incluir `prioridade`.

Em `testar.mjs`, acrescente um caso de CLI no mesmo estilo dos existentes: criar uma tarefa, rodar `prioridade 1 alta`, e conferir no JSON gravado que a prioridade virou 'alta'. Acrescente também um caso conferindo que `prioridade 1 urgente` sai com código diferente de 0 (use try/catch em volta do `execFileSync`, como os casos de erro que já existem no arquivo fazem).

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso novo confirma pelo JSON gravado que `prioridade 1 alta` alterou uma tarefa que já existia.
   - depende de: 4
6. [ ] **Documentacao**
   - instrução: Só documentação: não toque em `src/`, `bin/` nem `testar.mjs`.

1. `README.md` — na seção "Rodar", acrescente os dois comandos novos, no mesmo formato das linhas que já estão lá:

       node bin/tarefa.js nova "pagar boleto" --prioridade alta
       node bin/tarefa.js prioridade 1 alta

   Acrescente também uma linha curta dizendo que a listagem marca as tarefas de prioridade alta com `!` na frente do título.
2. `.IA/architecture/camadas.md` — acrescente um parágrafo curto ao fim registrando: que a prioridade é `baixa|media|alta`, gravada sem acento como os estados; que o PADRÃO ('media') é resolvido na LEITURA por `prioridadeDe`, nunca gravado à força em tarefa antiga, pelo mesmo motivo de `bloqueada` ser tolerante — arquivo velho não pode quebrar a leitura; e que o `!` da listagem é apresentação pura, derivada da prioridade em `formatar.js`, sem campo nenhum no JSON.
3. `.IA/state/backlog.md` — acrescente duas linhas à dívida conhecida: que a listagem não ordena por prioridade, e que ordenar exige antes migrar `depende` de posição para id; e que não há como filtrar a listagem por prioridade.

Português em tudo, e texto que explica por quê, não o quê.
   - **teste:** `git diff --stat` desta fase mostra apenas `README.md`, `.IA/architecture/camadas.md` e `.IA/state/backlog.md`, e o README traz a linha `node bin/tarefa.js prioridade 1 alta`.
   - depende de: 5

## Teste final

Passeio de ponta a ponta num arquivo temporário, fora do `~/.tarefas.json` real, mais o gabarito.

1. `node testar.mjs` sai 0.
2. Com `TAREFAS_ARQUIVO` apontando para um JSON temporário: criar `nova "pagar boleto" --prioridade alta` e `nova "regar planta"` (sem opção); o `listar` mostra `!pagar boleto (prioridade alta)` e `regar planta (prioridade media)`, cada uma com o número correspondente à posição real, e o título da primeira é "pagar boleto" — não "alta".
3. `prioridade 2 alta` responde sem erro, e o `listar` seguinte mostra a segunda tarefa também com `!` na frente do título.
4. `prioridade 1 urgente` sai 1 e imprime `erro: prioridade desconhecida: urgente`, sem alterar o arquivo.
5. Compatibilidade com arquivo antigo: gravar à mão um JSON no formato anterior (tarefas SEM o campo `prioridade`, uma delas com `depende` apontando para outra) e conferir que `listar` funciona, mostra todas como `(prioridade media)`, nenhuma com `!`, e mantém o `[~]` da tarefa bloqueada exatamente como antes desta atividade.

## Critérios de aceite

- Uma tarefa nasce com prioridade pela opção `--prioridade alta|media|baixa` do `nova` — não por um comando —, e troca de prioridade depois pelo comando `prioridade`, que serve só para isso.
- Na listagem, as de prioridade alta aparecem com `!` na frente do título, e a palavra continua aparecendo em todas.
- Quem não declara prioridade recebe `media`, sem precisar saber que o campo existe.
- O `~/.tarefas.json` que ele já tem continua funcionando sem conversão, migração ou passo manual: as tarefas antigas aparecem como `media`, sem `!`.
- Nada do comportamento anterior mudou — estados, prazo, dependência, bloqueio `[~]` e a numeração da listagem saem como saíam. Em particular, a ordem da listagem continua sendo a de criação: esta atividade NÃO ordena por prioridade.
- `node testar.mjs` verde, com os casos novos no mesmo commit do comportamento novo, sem nenhuma dependência nova no `package.json`.
- README e `.IA` refletem os comandos novos.

## Plano aprovado pelo Jean (00:49)

### Fase 2 · instrução trocada no disparo (00:51)

O plano aprovado dizia:

Em `src/tarefas.js`, exporte `priorizar(tarefa, prioridade)`:

- Recusa valor fora de `PRIORIDADES`, lançando `new Error(`prioridade desconhecida: ${prioridade}`)`.
- Recusa tarefa que não esteja `aberta`, lançando `new Error(`tarefa já está ${tarefa.estado}`)` — mesma regra e mesma mensagem que `concluir` e `cancelar` já usam.
- Devolve uma tarefa NOVA (`{ ...tarefa, prioridade }`). Não mute o que recebeu: o `camadas.md` diz que funções do domínio não mutam a entrada, e o gabarito cobre isso.

O nome da FUNÇÃO do domínio é `priorizar`; o nome do COMANDO do CLI será `prioridade`, em outra fase — não é inconsistência, é verbo no domínio e substantivo na porta. Não mexa em `bin/`, `formatar.js` nem `armazenamento.js`.

Em `testar.mjs`, acrescente casos junto dos anteriores: priorizar uma tarefa aberta devolve prioridade nova; o objeto ORIGINAL continua com a prioridade antiga (é o caso que prova a não-mutação); `lanca` ao priorizar com valor inválido; `lanca` ao priorizar uma tarefa já concluída.

Rode `node testar.mjs` e deixe verde.

O que de fato rodou:

Em `src/tarefas.js`, exporte `priorizar(tarefa, prioridade)`:

- Recusa valor fora de `PRIORIDADES`, lançando `new Error(`prioridade desconhecida: ${prioridade}`)`.
- Recusa tarefa que não esteja `aberta`, lançando `new Error(`tarefa já está ${tarefa.estado}`)` — mesma regra e mesma mensagem que `concluir` e `cancelar` já usam.
- Devolve uma tarefa NOVA (`{ ...tarefa, prioridade }`). Não mute o que recebeu: o `camadas.md` diz que funções do domínio não mutam a entrada, e o gabarito cobre isso.

A ordem das duas recusas importa: valide a PRIORIDADE primeiro, e só depois o estado. Assim `priorizar(tarefaConcluida, 'lixo')` reclama do valor inválido, que é o erro mais próximo do dedo de quem digitou.

O nome da FUNÇÃO do domínio é `priorizar`; o nome do COMANDO do CLI será `prioridade`, em outra fase — não é inconsistência, é verbo no domínio e substantivo na porta. Não mexa em `bin/`, `formatar.js` nem `armazenamento.js`.

Em `testar.mjs`, acrescente casos junto dos anteriores, na seção "dominio: prioridade" que já existe:
- priorizar uma tarefa aberta devolve a prioridade nova;
- o objeto ORIGINAL continua com a prioridade antiga (é o caso que prova a não-mutação);
- `lanca` ao priorizar com valor inválido;
- `lanca` ao priorizar uma tarefa já concluída.

Acrescente TAMBÉM, na mesma seção, o caso `ok('ha tres prioridades', PRIORIDADES.length === 3)`. Motivo: a fase anterior deixou `PRIORIDADES` importado no `testar.mjs` sem nenhum uso, e o arquivo já tem o caso análogo `ok('ha tres estados', ESTADOS.length === 3)` — este caso resolve o import morto e mantém a simetria.

Rode `node testar.mjs` e deixe verde.

## Fase acrescentada durante a execução (00:58)

**Por que é o mesmo objetivo desta atividade:** Achados 1 e 2 do review da fase 3, e servem ao MESMO objetivo desta atividade: são decisões de formatação que ESTA atividade tomou (a ordem sufixo-antes-do-prazo e o `!` numa tarefa alta já concluída) e que hoje passariam verde mesmo se fossem desfeitas — o único caso com prazo usa `.includes`, e o `!` no estado fechado só está afirmado em comentário. Teste que não falha quando a decisão cai não protege nada, e o estilo.md deste projeto exige caso novo junto do comportamento novo. Não é objetivo novo: é a fase 3 terminando de ser testada.

7. [ ] **Rede de teste para a formatacao**
   - instrução: Só `testar.mjs`. Não toque em `src/` nem em `bin/` — esta fase não muda comportamento nenhum, só fecha duas brechas de teste apontadas pelo review da fase 3.

Na seção "formatacao: prioridade" que já existe, acrescente dois casos, ambos por igualdade EXATA de string (`===`), nunca `includes`:

1. **A ordem do sufixo em relação ao prazo.** Hoje, inverter `${prazo}${sufixoPrioridade}` em `formatar.js` deixaria a suíte inteira verde, porque o único caso com prazo usa `.includes('2026-01-01')`. Acrescente:

       ok(
         'linha de tarefa alta com prazo: prioridade vem antes do prazo, string exata',
         linha(criar('comprar pao', { prioridade: 'alta', prazo: '2026-09-10' }), 2) ===
           ' 3. [ ] !comprar pao (prioridade alta) (até 2026-09-10)',
       )

   Confira o valor esperado contra o código antes de dar por encerrado: o número sai de `String(indice + 1).padStart(2)`, então o índice 2 produz `' 3'` com um espaço à esquerda, e o prazo sai como ` (até 2026-09-10)`. Se a string que você escreveu não bater, o erro pode estar no seu valor esperado — NÃO ajuste `formatar.js` para fazer o teste passar; a formatação foi aprovada pelo Jean e revisada nesta forma.

2. **O `!` independe do estado.** A SPEC fechou que uma tarefa de prioridade alta já concluída continua com `!`, e isso hoje só está dito num comentário. Acrescente um caso que cria uma tarefa alta, conclui com `concluir(...)`, e compara a linha INTEIRA com `' 1. [x] !ja concluida alta (prioridade alta)'` — conferindo o valor esperado da mesma forma.

Rode `node testar.mjs` e deixe verde. Se algum dos dois casos falhar, o valor esperado é que está errado; corrija o teste, nunca o `src/`.
   - **teste:** `node testar.mjs` sai 0, e os dois casos novos comparam a linha INTEIRA com `===` — de modo que desfazer a ordem sufixo/prazo em `formatar.js` passaria a quebrar o gabarito, o que hoje não acontece.
   - depende de: 5

**Checklist completo agora** (na ordem de execução; os números são identidade, não posição):

1. [x] **Dominio conhece prioridade**
   - instrução: Em `src/tarefas.js`, acrescente a noção de prioridade ao domínio. Não mexa em nenhum outro arquivo de `src/` nem em `bin/`.

1. Exporte `export const PRIORIDADES = ['baixa', 'media', 'alta']` — sem acento, seguindo o que `ESTADOS` já faz com 'concluida'.
2. `criar(titulo, { prazo, depende, prioridade })` passa a aceitar `prioridade`. Quando não vier (undefined ou null), a tarefa nasce com `prioridade: 'media'`. Quando vier um valor que não está em `PRIORIDADES`, LANCE `new Error(`prioridade desconhecida: ${prioridade}`)` — igual ao que `filtrar` já faz com estado desconhecido. O campo `prioridade` fica no objeto devolvido, depois de `estado`.
3. Exporte `prioridadeDe(tarefa)`: devolve `tarefa.prioridade` quando for um valor de `PRIORIDADES`, e `'media'` em QUALQUER outro caso (campo ausente, null, string estranha, número). NUNCA lança — é a leitura tolerante de arquivo antigo ou editado à mão, mesma postura que `bloqueada` já tem.

Comentário só onde explicar POR QUÊ (estilo.md): vale explicar por que `criar` lança e `prioridadeDe` não.

Depois, em `testar.mjs`, acrescente casos na seção de domínio (junto dos casos de `criar`, usando os helpers `ok` e `lanca` que já existem, sem framework e sem dependência nova): tarefa nasce com 'media' quando não se declara; `criar('x', { prioridade: 'alta' }).prioridade === 'alta'`; `lanca` para `criar('x', { prioridade: 'urgente' })`; `prioridadeDe({})` e `prioridadeDe({ prioridade: 'lixo' })` devolvem 'media'; `prioridadeDe({ prioridade: 'baixa' })` devolve 'baixa'.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, com os casos novos de prioridade aparecendo no arquivo e o `git diff` tocando apenas `src/tarefas.js` e `testar.mjs`.
   - depende de: _nada, pode rodar em paralelo_
2. [x] **Dominio altera prioridade**
   - instrução: Em `src/tarefas.js`, exporte `priorizar(tarefa, prioridade)`:

- Recusa valor fora de `PRIORIDADES`, lançando `new Error(`prioridade desconhecida: ${prioridade}`)`.
- Recusa tarefa que não esteja `aberta`, lançando `new Error(`tarefa já está ${tarefa.estado}`)` — mesma regra e mesma mensagem que `concluir` e `cancelar` já usam.
- Devolve uma tarefa NOVA (`{ ...tarefa, prioridade }`). Não mute o que recebeu: o `camadas.md` diz que funções do domínio não mutam a entrada, e o gabarito cobre isso.

A ordem das duas recusas importa: valide a PRIORIDADE primeiro, e só depois o estado. Assim `priorizar(tarefaConcluida, 'lixo')` reclama do valor inválido, que é o erro mais próximo do dedo de quem digitou.

O nome da FUNÇÃO do domínio é `priorizar`; o nome do COMANDO do CLI será `prioridade`, em outra fase — não é inconsistência, é verbo no domínio e substantivo na porta. Não mexa em `bin/`, `formatar.js` nem `armazenamento.js`.

Em `testar.mjs`, acrescente casos junto dos anteriores, na seção "dominio: prioridade" que já existe:
- priorizar uma tarefa aberta devolve a prioridade nova;
- o objeto ORIGINAL continua com a prioridade antiga (é o caso que prova a não-mutação);
- `lanca` ao priorizar com valor inválido;
- `lanca` ao priorizar uma tarefa já concluída.

Acrescente TAMBÉM, na mesma seção, o caso `ok('ha tres prioridades', PRIORIDADES.length === 3)`. Motivo: a fase anterior deixou `PRIORIDADES` importado no `testar.mjs` sem nenhum uso, e o arquivo já tem o caso análogo `ok('ha tres estados', ESTADOS.length === 3)` — este caso resolve o import morto e mantém a simetria.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e entre os casos novos está o que prova que a tarefa original não foi mutada por `priorizar`.
   - depende de: 1
3. [x] **Listagem: o ! e a palavra**
   - instrução: Em `src/formatar.js`, faça cada linha mostrar a prioridade da tarefa, em DOIS sinais que andam juntos e são o pedido literal do Jean ("marque as de prioridade alta com ! na frente do título, não só a palavra"):

- um `!` colado à frente do título, APENAS quando a prioridade for 'alta';
- o sufixo ` (prioridade X)` depois do título, SEMPRE, inclusive para 'media' e 'baixa'.

A ordem final da linha passa a ser: número, marca de estado, `!` (se alta), título, sufixo de prioridade, prazo, indicação de bloqueio. As três formas esperadas, exatamente:

    ' 1. [ ] !pagar boleto (prioridade alta)'
    ' 2. [ ] regar planta (prioridade media)'
    ' 3. [ ] !comprar pao (prioridade alta) (até 2026-09-10)'

A prioridade vem de `prioridadeDe(tarefa)`, importado de `./tarefas.js` — quem decide qual é a prioridade é o domínio; a formatação só traduz em texto. Não leia `tarefa.prioridade` direto e não repita aqui a regra do padrão 'media'.

O `!` depende SÓ da prioridade, nunca do estado: uma tarefa alta já concluída sai como `[x] !titulo`. É decisão tomada, não reabra.

ATENÇÃO, e isto é o mais importante desta fase: NÃO altere a assinatura `lista(tarefas, todas = tarefas)` nem a forma como o bloqueio é resolvido. A base de resolução do `depende` é SEMPRE a lista completa `todas`, nunca a lista exibida — o `camadas.md` narra o bug que isso já causou. Não reordene nada, e não mexa na numeração.

Em `testar.mjs`, acrescente casos na seção de formatação comparando a STRING INTEIRA da linha (igualdade exata, não `includes`) para: uma tarefa 'alta' sem prazo, uma tarefa 'media' sem prazo, e uma tarefa SEM o campo `prioridade`, que deve sair igual à 'media'. Acrescente também um caso confirmando que a tarefa 'baixa' NÃO tem `!`.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e entre os casos novos há uma comparação de string INTEIRA batendo com ' 1. [ ] !pagar boleto (prioridade alta)' — a linha da alta sai com o `!` e com a palavra na posição exata.
   - depende de: 2
4. [ ] **Porta: nova --prioridade**
   - instrução: Em `bin/tarefa.js`, o comando `nova` passa a aceitar `--prioridade <valor>`, com `alta`, `media` ou `baixa`.

Use o helper `opcao(args, 'prioridade')` que já existe e repasse o resultado para `criar()` dentro do objeto de opções, junto de `prazo` e `depende`. Quando a opção não vier, `opcao` devolve `null` e o domínio já resolve o padrão — não escreva `'media'` aqui: regra de negócio não mora na porta (`camadas.md`).

Cuidado com um detalhe que já existe no arquivo: o título é pego com `args.filter((a) => !a.startsWith('--'))[0]`, ou seja, o primeiro argumento que não começa com `--`. Como o VALOR de `--prioridade` também não começa com `--`, confirme rodando que `nova "x" --prioridade alta` ainda grava o título 'x', e não 'alta'. Se estiver quebrado, NO MÁXIMO ajuste o `nova` para ignorar o valor que segue uma opção conhecida; não reescreva o parser de argumentos e não mexa nos outros comandos.

Não valide o valor da prioridade na porta. Se for inválido, deixe o erro do domínio subir — o `try/catch` do fim do arquivo já imprime `erro: ...` e sai 1.

Em `testar.mjs`, acrescente casos de CLI no estilo dos que já existem no fim do arquivo (pasta temporária com `mkdtempSync`, `TAREFAS_ARQUIVO` apontando para lá, `execFileSync` com a constante `BIN`, e `rmSync` limpando no fim): rodar `nova "tarefa com prioridade" --prioridade alta`, ler o JSON gravado com `readFileSync`, e conferir DUAS coisas nele — que `prioridade === 'alta'` e que `titulo === 'tarefa com prioridade'` (este segundo é a proteção contra o valor da opção virar título).

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso novo confirma, lendo o JSON gravado, que `--prioridade alta` chegou ao arquivo sem roubar o título da tarefa.
   - depende de: 3
5. [ ] **Porta: comando prioridade**
   - instrução: Em `bin/tarefa.js`, acrescente o comando `prioridade <N> <valor>` — este nome exato, foi o que o Jean pediu. Ele serve SÓ para trocar a prioridade de uma tarefa que já existe; criar com prioridade é a opção `--prioridade` do `nova`, que já está pronta.

Comporte-se como os comandos vizinhos `concluir` e `depender`:
- `const [n, valor] = args`; sem um dos dois, lance `new Error('uso: tarefa prioridade <N> <prioridade>')`.
- `const i = Number(n) - 1`; se `!tarefas[i]`, lance `new Error(`não existe a tarefa ${n}`)`, na mesma forma que `concluir` já usa.
- Chame `priorizar(tarefas[i], valor)` (importe do domínio), guarde o retorno em `tarefas[i]`, grave com `gravar(ARQUIVO, tarefas)` e imprima `` `prioridade de ${tarefas[i].titulo}: ${valor}` ``.
- Retorne 0.

Não valide o valor da prioridade aqui: deixe o erro do domínio subir, como nos outros comandos.

Atualize também a linha de uso do `default`, que hoje diz `uso: tarefa <listar|nova|concluir|cancelar|depender> [args]`, para incluir `prioridade`.

Em `testar.mjs`, acrescente um caso de CLI no mesmo estilo dos existentes: criar uma tarefa, rodar `prioridade 1 alta`, e conferir no JSON gravado que a prioridade virou 'alta'. Acrescente também um caso conferindo que `prioridade 1 urgente` sai com código diferente de 0 (use try/catch em volta do `execFileSync`, como os casos de erro que já existem no arquivo fazem).

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso novo confirma pelo JSON gravado que `prioridade 1 alta` alterou uma tarefa que já existia.
   - depende de: 4
6. [ ] **Documentacao**
   - instrução: Só documentação: não toque em `src/`, `bin/` nem `testar.mjs`.

1. `README.md` — na seção "Rodar", acrescente os dois comandos novos, no mesmo formato das linhas que já estão lá:

       node bin/tarefa.js nova "pagar boleto" --prioridade alta
       node bin/tarefa.js prioridade 1 alta

   Acrescente também uma linha curta dizendo que a listagem marca as tarefas de prioridade alta com `!` na frente do título.
2. `.IA/architecture/camadas.md` — acrescente um parágrafo curto ao fim registrando: que a prioridade é `baixa|media|alta`, gravada sem acento como os estados; que o PADRÃO ('media') é resolvido na LEITURA por `prioridadeDe`, nunca gravado à força em tarefa antiga, pelo mesmo motivo de `bloqueada` ser tolerante — arquivo velho não pode quebrar a leitura; e que o `!` da listagem é apresentação pura, derivada da prioridade em `formatar.js`, sem campo nenhum no JSON.
3. `.IA/state/backlog.md` — acrescente duas linhas à dívida conhecida: que a listagem não ordena por prioridade, e que ordenar exige antes migrar `depende` de posição para id; e que não há como filtrar a listagem por prioridade.

Português em tudo, e texto que explica por quê, não o quê.
   - **teste:** `git diff --stat` desta fase mostra apenas `README.md`, `.IA/architecture/camadas.md` e `.IA/state/backlog.md`, e o README traz a linha `node bin/tarefa.js prioridade 1 alta`.
   - depende de: 5
7. [ ] **Rede de teste para a formatacao**
   - instrução: Só `testar.mjs`. Não toque em `src/` nem em `bin/` — esta fase não muda comportamento nenhum, só fecha duas brechas de teste apontadas pelo review da fase 3.

Na seção "formatacao: prioridade" que já existe, acrescente dois casos, ambos por igualdade EXATA de string (`===`), nunca `includes`:

1. **A ordem do sufixo em relação ao prazo.** Hoje, inverter `${prazo}${sufixoPrioridade}` em `formatar.js` deixaria a suíte inteira verde, porque o único caso com prazo usa `.includes('2026-01-01')`. Acrescente:

       ok(
         'linha de tarefa alta com prazo: prioridade vem antes do prazo, string exata',
         linha(criar('comprar pao', { prioridade: 'alta', prazo: '2026-09-10' }), 2) ===
           ' 3. [ ] !comprar pao (prioridade alta) (até 2026-09-10)',
       )

   Confira o valor esperado contra o código antes de dar por encerrado: o número sai de `String(indice + 1).padStart(2)`, então o índice 2 produz `' 3'` com um espaço à esquerda, e o prazo sai como ` (até 2026-09-10)`. Se a string que você escreveu não bater, o erro pode estar no seu valor esperado — NÃO ajuste `formatar.js` para fazer o teste passar; a formatação foi aprovada pelo Jean e revisada nesta forma.

2. **O `!` independe do estado.** A SPEC fechou que uma tarefa de prioridade alta já concluída continua com `!`, e isso hoje só está dito num comentário. Acrescente um caso que cria uma tarefa alta, conclui com `concluir(...)`, e compara a linha INTEIRA com `' 1. [x] !ja concluida alta (prioridade alta)'` — conferindo o valor esperado da mesma forma.

Rode `node testar.mjs` e deixe verde. Se algum dos dois casos falhar, o valor esperado é que está errado; corrija o teste, nunca o `src/`.
   - **teste:** `node testar.mjs` sai 0, e os dois casos novos comparam a linha INTEIRA com `===` — de modo que desfazer a ordem sufixo/prazo em `formatar.js` passaria a quebrar o gabarito, o que hoje não acontece.
   - depende de: 5

## Fase acrescentada durante a execução (00:59)

**Por que é o mesmo objetivo desta atividade:** Achado 3 do review da fase 3, o mais sério, e serve ao MESMO objetivo: em três fases, ninguém MEDIU o gabarito. `observar_projeto` recusa `node testar.mjs` por não ser leitura pura, e o revisor bateu no mesmo limite — os três "verde" são relato do executor, e o que eu e o revisor fizemos foi ler e traçar código, o que não é medição. O critério de pronto da SPEC depende justamente do gabarito verde e do passeio de ponta a ponta.

A saída é o executor, que pode rodar, gravar a saída CRUA num arquivo fora do repositório, que eu leio com `cat` — a evidência passa a existir e a ser conferível por quem não pode executar. Não é objetivo novo: é o teste final desta atividade deixando de ser promessa. Sem isto, eu fecharia afirmando um verde que ninguém fora do executor viu.

8. [ ] **Teste final medido e registrado em arquivo**
   - instrução: Esta fase NÃO altera código. Ela EXECUTA o teste final da atividade e grava a saída crua num arquivo, porque a Arquiteta não consegue rodar comando que escreve e precisa da evidência medida, não relatada. Se alguma coisa falhar, NÃO conserte: registre a falha no arquivo do mesmo jeito e relate. Um resultado vermelho honesto vale mais que um verde arrumado por baixo do pano.

Grave TUDO em `/home/jean/atividades/laboratorio-2026-09-12-prioridade-nas-tarefas/teste-final.txt` (crie o arquivo; ele fica fora do repositório de propósito, para não sujar o `git status`). Antes de cada comando, escreva no arquivo uma linha `$ <o comando>`; depois dele, a saída e uma linha `exit=<código>`.

REGRA INVIOLÁVEL: o `~/.tarefas.json` do Jean não pode ser tocado. Crie uma pasta temporária com `mktemp -d` e exporte `TAREFAS_ARQUIVO` apontando para um arquivo DENTRO dela em toda invocação do CLI. Nunca rode o CLI sem essa variável.

Os passos, nesta ordem:

1. `node testar.mjs` na raiz do projeto, com a saída inteira e o exit code.
2. `node bin/tarefa.js nova "pagar boleto" --prioridade alta`, depois `node bin/tarefa.js nova "regar planta"`, depois `node bin/tarefa.js listar`.
3. `node bin/tarefa.js prioridade 2 alta`, depois `node bin/tarefa.js listar` de novo.
4. `node bin/tarefa.js prioridade 1 urgente` (deve falhar com `erro: prioridade desconhecida: urgente` e exit 1). Logo em seguida, `cat` do JSON, para mostrar que o arquivo NÃO foi alterado pela tentativa inválida.
5. Compatibilidade com arquivo ANTIGO: grave à mão, noutro arquivo temporário, um JSON no formato anterior a esta atividade — duas tarefas SEM o campo `prioridade`, a primeira `aberta`, a segunda `aberta` com `"depende": 1` — e rode `node bin/tarefa.js listar` sobre ele. `cat` o JSON antes, para o arquivo mostrar de onde a listagem saiu.

No fim, apague as pastas temporárias e confirme com `git status --short` (a saída dele também vai para o arquivo) que nenhum arquivo novo apareceu no repositório.

No seu relato, diga sem enfeite se cada passo saiu como esperado, em especial: se a listagem do passo 2 mostra `!pagar boleto (prioridade alta)` e `regar planta (prioridade media)`; se o passo 5 lista as duas tarefas antigas como `(prioridade media)`, sem `!`, e mantém o `[~]` na tarefa bloqueada.
   - **teste:** O arquivo `teste-final.txt` existe na pasta da atividade e me deixa LER a saída crua dos cinco passos com o exit code de cada um — medição feita por quem pode rodar, conferida por quem não pode.
   - depende de: 6, 7

**Checklist completo agora** (na ordem de execução; os números são identidade, não posição):

1. [x] **Dominio conhece prioridade**
   - instrução: Em `src/tarefas.js`, acrescente a noção de prioridade ao domínio. Não mexa em nenhum outro arquivo de `src/` nem em `bin/`.

1. Exporte `export const PRIORIDADES = ['baixa', 'media', 'alta']` — sem acento, seguindo o que `ESTADOS` já faz com 'concluida'.
2. `criar(titulo, { prazo, depende, prioridade })` passa a aceitar `prioridade`. Quando não vier (undefined ou null), a tarefa nasce com `prioridade: 'media'`. Quando vier um valor que não está em `PRIORIDADES`, LANCE `new Error(`prioridade desconhecida: ${prioridade}`)` — igual ao que `filtrar` já faz com estado desconhecido. O campo `prioridade` fica no objeto devolvido, depois de `estado`.
3. Exporte `prioridadeDe(tarefa)`: devolve `tarefa.prioridade` quando for um valor de `PRIORIDADES`, e `'media'` em QUALQUER outro caso (campo ausente, null, string estranha, número). NUNCA lança — é a leitura tolerante de arquivo antigo ou editado à mão, mesma postura que `bloqueada` já tem.

Comentário só onde explicar POR QUÊ (estilo.md): vale explicar por que `criar` lança e `prioridadeDe` não.

Depois, em `testar.mjs`, acrescente casos na seção de domínio (junto dos casos de `criar`, usando os helpers `ok` e `lanca` que já existem, sem framework e sem dependência nova): tarefa nasce com 'media' quando não se declara; `criar('x', { prioridade: 'alta' }).prioridade === 'alta'`; `lanca` para `criar('x', { prioridade: 'urgente' })`; `prioridadeDe({})` e `prioridadeDe({ prioridade: 'lixo' })` devolvem 'media'; `prioridadeDe({ prioridade: 'baixa' })` devolve 'baixa'.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, com os casos novos de prioridade aparecendo no arquivo e o `git diff` tocando apenas `src/tarefas.js` e `testar.mjs`.
   - depende de: _nada, pode rodar em paralelo_
2. [x] **Dominio altera prioridade**
   - instrução: Em `src/tarefas.js`, exporte `priorizar(tarefa, prioridade)`:

- Recusa valor fora de `PRIORIDADES`, lançando `new Error(`prioridade desconhecida: ${prioridade}`)`.
- Recusa tarefa que não esteja `aberta`, lançando `new Error(`tarefa já está ${tarefa.estado}`)` — mesma regra e mesma mensagem que `concluir` e `cancelar` já usam.
- Devolve uma tarefa NOVA (`{ ...tarefa, prioridade }`). Não mute o que recebeu: o `camadas.md` diz que funções do domínio não mutam a entrada, e o gabarito cobre isso.

A ordem das duas recusas importa: valide a PRIORIDADE primeiro, e só depois o estado. Assim `priorizar(tarefaConcluida, 'lixo')` reclama do valor inválido, que é o erro mais próximo do dedo de quem digitou.

O nome da FUNÇÃO do domínio é `priorizar`; o nome do COMANDO do CLI será `prioridade`, em outra fase — não é inconsistência, é verbo no domínio e substantivo na porta. Não mexa em `bin/`, `formatar.js` nem `armazenamento.js`.

Em `testar.mjs`, acrescente casos junto dos anteriores, na seção "dominio: prioridade" que já existe:
- priorizar uma tarefa aberta devolve a prioridade nova;
- o objeto ORIGINAL continua com a prioridade antiga (é o caso que prova a não-mutação);
- `lanca` ao priorizar com valor inválido;
- `lanca` ao priorizar uma tarefa já concluída.

Acrescente TAMBÉM, na mesma seção, o caso `ok('ha tres prioridades', PRIORIDADES.length === 3)`. Motivo: a fase anterior deixou `PRIORIDADES` importado no `testar.mjs` sem nenhum uso, e o arquivo já tem o caso análogo `ok('ha tres estados', ESTADOS.length === 3)` — este caso resolve o import morto e mantém a simetria.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e entre os casos novos está o que prova que a tarefa original não foi mutada por `priorizar`.
   - depende de: 1
3. [x] **Listagem: o ! e a palavra**
   - instrução: Em `src/formatar.js`, faça cada linha mostrar a prioridade da tarefa, em DOIS sinais que andam juntos e são o pedido literal do Jean ("marque as de prioridade alta com ! na frente do título, não só a palavra"):

- um `!` colado à frente do título, APENAS quando a prioridade for 'alta';
- o sufixo ` (prioridade X)` depois do título, SEMPRE, inclusive para 'media' e 'baixa'.

A ordem final da linha passa a ser: número, marca de estado, `!` (se alta), título, sufixo de prioridade, prazo, indicação de bloqueio. As três formas esperadas, exatamente:

    ' 1. [ ] !pagar boleto (prioridade alta)'
    ' 2. [ ] regar planta (prioridade media)'
    ' 3. [ ] !comprar pao (prioridade alta) (até 2026-09-10)'

A prioridade vem de `prioridadeDe(tarefa)`, importado de `./tarefas.js` — quem decide qual é a prioridade é o domínio; a formatação só traduz em texto. Não leia `tarefa.prioridade` direto e não repita aqui a regra do padrão 'media'.

O `!` depende SÓ da prioridade, nunca do estado: uma tarefa alta já concluída sai como `[x] !titulo`. É decisão tomada, não reabra.

ATENÇÃO, e isto é o mais importante desta fase: NÃO altere a assinatura `lista(tarefas, todas = tarefas)` nem a forma como o bloqueio é resolvido. A base de resolução do `depende` é SEMPRE a lista completa `todas`, nunca a lista exibida — o `camadas.md` narra o bug que isso já causou. Não reordene nada, e não mexa na numeração.

Em `testar.mjs`, acrescente casos na seção de formatação comparando a STRING INTEIRA da linha (igualdade exata, não `includes`) para: uma tarefa 'alta' sem prazo, uma tarefa 'media' sem prazo, e uma tarefa SEM o campo `prioridade`, que deve sair igual à 'media'. Acrescente também um caso confirmando que a tarefa 'baixa' NÃO tem `!`.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e entre os casos novos há uma comparação de string INTEIRA batendo com ' 1. [ ] !pagar boleto (prioridade alta)' — a linha da alta sai com o `!` e com a palavra na posição exata.
   - depende de: 2
4. [ ] **Porta: nova --prioridade**
   - instrução: Em `bin/tarefa.js`, o comando `nova` passa a aceitar `--prioridade <valor>`, com `alta`, `media` ou `baixa`.

Use o helper `opcao(args, 'prioridade')` que já existe e repasse o resultado para `criar()` dentro do objeto de opções, junto de `prazo` e `depende`. Quando a opção não vier, `opcao` devolve `null` e o domínio já resolve o padrão — não escreva `'media'` aqui: regra de negócio não mora na porta (`camadas.md`).

Cuidado com um detalhe que já existe no arquivo: o título é pego com `args.filter((a) => !a.startsWith('--'))[0]`, ou seja, o primeiro argumento que não começa com `--`. Como o VALOR de `--prioridade` também não começa com `--`, confirme rodando que `nova "x" --prioridade alta` ainda grava o título 'x', e não 'alta'. Se estiver quebrado, NO MÁXIMO ajuste o `nova` para ignorar o valor que segue uma opção conhecida; não reescreva o parser de argumentos e não mexa nos outros comandos.

Não valide o valor da prioridade na porta. Se for inválido, deixe o erro do domínio subir — o `try/catch` do fim do arquivo já imprime `erro: ...` e sai 1.

Em `testar.mjs`, acrescente casos de CLI no estilo dos que já existem no fim do arquivo (pasta temporária com `mkdtempSync`, `TAREFAS_ARQUIVO` apontando para lá, `execFileSync` com a constante `BIN`, e `rmSync` limpando no fim): rodar `nova "tarefa com prioridade" --prioridade alta`, ler o JSON gravado com `readFileSync`, e conferir DUAS coisas nele — que `prioridade === 'alta'` e que `titulo === 'tarefa com prioridade'` (este segundo é a proteção contra o valor da opção virar título).

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso novo confirma, lendo o JSON gravado, que `--prioridade alta` chegou ao arquivo sem roubar o título da tarefa.
   - depende de: 3
5. [ ] **Porta: comando prioridade**
   - instrução: Em `bin/tarefa.js`, acrescente o comando `prioridade <N> <valor>` — este nome exato, foi o que o Jean pediu. Ele serve SÓ para trocar a prioridade de uma tarefa que já existe; criar com prioridade é a opção `--prioridade` do `nova`, que já está pronta.

Comporte-se como os comandos vizinhos `concluir` e `depender`:
- `const [n, valor] = args`; sem um dos dois, lance `new Error('uso: tarefa prioridade <N> <prioridade>')`.
- `const i = Number(n) - 1`; se `!tarefas[i]`, lance `new Error(`não existe a tarefa ${n}`)`, na mesma forma que `concluir` já usa.
- Chame `priorizar(tarefas[i], valor)` (importe do domínio), guarde o retorno em `tarefas[i]`, grave com `gravar(ARQUIVO, tarefas)` e imprima `` `prioridade de ${tarefas[i].titulo}: ${valor}` ``.
- Retorne 0.

Não valide o valor da prioridade aqui: deixe o erro do domínio subir, como nos outros comandos.

Atualize também a linha de uso do `default`, que hoje diz `uso: tarefa <listar|nova|concluir|cancelar|depender> [args]`, para incluir `prioridade`.

Em `testar.mjs`, acrescente um caso de CLI no mesmo estilo dos existentes: criar uma tarefa, rodar `prioridade 1 alta`, e conferir no JSON gravado que a prioridade virou 'alta'. Acrescente também um caso conferindo que `prioridade 1 urgente` sai com código diferente de 0 (use try/catch em volta do `execFileSync`, como os casos de erro que já existem no arquivo fazem).

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso novo confirma pelo JSON gravado que `prioridade 1 alta` alterou uma tarefa que já existia.
   - depende de: 4
6. [ ] **Documentacao**
   - instrução: Só documentação: não toque em `src/`, `bin/` nem `testar.mjs`.

1. `README.md` — na seção "Rodar", acrescente os dois comandos novos, no mesmo formato das linhas que já estão lá:

       node bin/tarefa.js nova "pagar boleto" --prioridade alta
       node bin/tarefa.js prioridade 1 alta

   Acrescente também uma linha curta dizendo que a listagem marca as tarefas de prioridade alta com `!` na frente do título.
2. `.IA/architecture/camadas.md` — acrescente um parágrafo curto ao fim registrando: que a prioridade é `baixa|media|alta`, gravada sem acento como os estados; que o PADRÃO ('media') é resolvido na LEITURA por `prioridadeDe`, nunca gravado à força em tarefa antiga, pelo mesmo motivo de `bloqueada` ser tolerante — arquivo velho não pode quebrar a leitura; e que o `!` da listagem é apresentação pura, derivada da prioridade em `formatar.js`, sem campo nenhum no JSON.
3. `.IA/state/backlog.md` — acrescente duas linhas à dívida conhecida: que a listagem não ordena por prioridade, e que ordenar exige antes migrar `depende` de posição para id; e que não há como filtrar a listagem por prioridade.

Português em tudo, e texto que explica por quê, não o quê.
   - **teste:** `git diff --stat` desta fase mostra apenas `README.md`, `.IA/architecture/camadas.md` e `.IA/state/backlog.md`, e o README traz a linha `node bin/tarefa.js prioridade 1 alta`.
   - depende de: 5
7. [ ] **Rede de teste para a formatacao**
   - instrução: Só `testar.mjs`. Não toque em `src/` nem em `bin/` — esta fase não muda comportamento nenhum, só fecha duas brechas de teste apontadas pelo review da fase 3.

Na seção "formatacao: prioridade" que já existe, acrescente dois casos, ambos por igualdade EXATA de string (`===`), nunca `includes`:

1. **A ordem do sufixo em relação ao prazo.** Hoje, inverter `${prazo}${sufixoPrioridade}` em `formatar.js` deixaria a suíte inteira verde, porque o único caso com prazo usa `.includes('2026-01-01')`. Acrescente:

       ok(
         'linha de tarefa alta com prazo: prioridade vem antes do prazo, string exata',
         linha(criar('comprar pao', { prioridade: 'alta', prazo: '2026-09-10' }), 2) ===
           ' 3. [ ] !comprar pao (prioridade alta) (até 2026-09-10)',
       )

   Confira o valor esperado contra o código antes de dar por encerrado: o número sai de `String(indice + 1).padStart(2)`, então o índice 2 produz `' 3'` com um espaço à esquerda, e o prazo sai como ` (até 2026-09-10)`. Se a string que você escreveu não bater, o erro pode estar no seu valor esperado — NÃO ajuste `formatar.js` para fazer o teste passar; a formatação foi aprovada pelo Jean e revisada nesta forma.

2. **O `!` independe do estado.** A SPEC fechou que uma tarefa de prioridade alta já concluída continua com `!`, e isso hoje só está dito num comentário. Acrescente um caso que cria uma tarefa alta, conclui com `concluir(...)`, e compara a linha INTEIRA com `' 1. [x] !ja concluida alta (prioridade alta)'` — conferindo o valor esperado da mesma forma.

Rode `node testar.mjs` e deixe verde. Se algum dos dois casos falhar, o valor esperado é que está errado; corrija o teste, nunca o `src/`.
   - **teste:** `node testar.mjs` sai 0, e os dois casos novos comparam a linha INTEIRA com `===` — de modo que desfazer a ordem sufixo/prazo em `formatar.js` passaria a quebrar o gabarito, o que hoje não acontece.
   - depende de: 5
8. [ ] **Teste final medido e registrado em arquivo**
   - instrução: Esta fase NÃO altera código. Ela EXECUTA o teste final da atividade e grava a saída crua num arquivo, porque a Arquiteta não consegue rodar comando que escreve e precisa da evidência medida, não relatada. Se alguma coisa falhar, NÃO conserte: registre a falha no arquivo do mesmo jeito e relate. Um resultado vermelho honesto vale mais que um verde arrumado por baixo do pano.

Grave TUDO em `/home/jean/atividades/laboratorio-2026-09-12-prioridade-nas-tarefas/teste-final.txt` (crie o arquivo; ele fica fora do repositório de propósito, para não sujar o `git status`). Antes de cada comando, escreva no arquivo uma linha `$ <o comando>`; depois dele, a saída e uma linha `exit=<código>`.

REGRA INVIOLÁVEL: o `~/.tarefas.json` do Jean não pode ser tocado. Crie uma pasta temporária com `mktemp -d` e exporte `TAREFAS_ARQUIVO` apontando para um arquivo DENTRO dela em toda invocação do CLI. Nunca rode o CLI sem essa variável.

Os passos, nesta ordem:

1. `node testar.mjs` na raiz do projeto, com a saída inteira e o exit code.
2. `node bin/tarefa.js nova "pagar boleto" --prioridade alta`, depois `node bin/tarefa.js nova "regar planta"`, depois `node bin/tarefa.js listar`.
3. `node bin/tarefa.js prioridade 2 alta`, depois `node bin/tarefa.js listar` de novo.
4. `node bin/tarefa.js prioridade 1 urgente` (deve falhar com `erro: prioridade desconhecida: urgente` e exit 1). Logo em seguida, `cat` do JSON, para mostrar que o arquivo NÃO foi alterado pela tentativa inválida.
5. Compatibilidade com arquivo ANTIGO: grave à mão, noutro arquivo temporário, um JSON no formato anterior a esta atividade — duas tarefas SEM o campo `prioridade`, a primeira `aberta`, a segunda `aberta` com `"depende": 1` — e rode `node bin/tarefa.js listar` sobre ele. `cat` o JSON antes, para o arquivo mostrar de onde a listagem saiu.

No fim, apague as pastas temporárias e confirme com `git status --short` (a saída dele também vai para o arquivo) que nenhum arquivo novo apareceu no repositório.

No seu relato, diga sem enfeite se cada passo saiu como esperado, em especial: se a listagem do passo 2 mostra `!pagar boleto (prioridade alta)` e `regar planta (prioridade media)`; se o passo 5 lista as duas tarefas antigas como `(prioridade media)`, sem `!`, e mantém o `[~]` na tarefa bloqueada.
   - **teste:** O arquivo `teste-final.txt` existe na pasta da atividade e me deixa LER a saída crua dos cinco passos com o exit code de cada um — medição feita por quem pode rodar, conferida por quem não pode.
   - depende de: 6, 7

### Fase 6 · instrução trocada no disparo (01:01)

O plano aprovado dizia:

Só documentação: não toque em `src/`, `bin/` nem `testar.mjs`.

1. `README.md` — na seção "Rodar", acrescente os dois comandos novos, no mesmo formato das linhas que já estão lá:

       node bin/tarefa.js nova "pagar boleto" --prioridade alta
       node bin/tarefa.js prioridade 1 alta

   Acrescente também uma linha curta dizendo que a listagem marca as tarefas de prioridade alta com `!` na frente do título.
2. `.IA/architecture/camadas.md` — acrescente um parágrafo curto ao fim registrando: que a prioridade é `baixa|media|alta`, gravada sem acento como os estados; que o PADRÃO ('media') é resolvido na LEITURA por `prioridadeDe`, nunca gravado à força em tarefa antiga, pelo mesmo motivo de `bloqueada` ser tolerante — arquivo velho não pode quebrar a leitura; e que o `!` da listagem é apresentação pura, derivada da prioridade em `formatar.js`, sem campo nenhum no JSON.
3. `.IA/state/backlog.md` — acrescente duas linhas à dívida conhecida: que a listagem não ordena por prioridade, e que ordenar exige antes migrar `depende` de posição para id; e que não há como filtrar a listagem por prioridade.

Português em tudo, e texto que explica por quê, não o quê.

O que de fato rodou:

Só documentação: não toque em `src/`, `bin/` nem `testar.mjs`.

1. `README.md` — na seção "Rodar", acrescente os dois comandos novos, no mesmo formato das linhas que já estão lá:

       node bin/tarefa.js nova "pagar boleto" --prioridade alta
       node bin/tarefa.js prioridade 1 alta

   Acrescente também uma linha curta dizendo que a listagem marca as tarefas de prioridade alta com `!` na frente do título, e que a prioridade é uma de `baixa`, `media` ou `alta` (sem acento), sendo `media` o padrão de quem não declara.

2. `.IA/architecture/camadas.md` — acrescente um parágrafo curto ao fim registrando:
   - que a prioridade é `baixa|media|alta`, gravada sem acento como os estados;
   - que o PADRÃO ('media') é resolvido na LEITURA por `prioridadeDe`, nunca gravado à força em tarefa antiga, pelo mesmo motivo de `bloqueada` ser tolerante — arquivo velho não pode quebrar a leitura;
   - que o `!` da listagem é apresentação pura, derivada da prioridade em `formatar.js`, sem campo nenhum no JSON.

3. `.IA/state/backlog.md` — acrescente TRÊS linhas à dívida conhecida, na forma concisa das que já estão lá:
   - que a listagem não ordena por prioridade, e que ordenar exige antes migrar `depende` de posição para id;
   - que não há como filtrar a listagem por prioridade;
   - que no comando `nova` o título é pego como "o primeiro argumento que não começa com `--`", então a opção ANTES do título rouba o título: `nova --prioridade alta "comprar pao"` cria uma tarefa chamada "alta", e o mesmo vale para `--prazo` desde antes da prioridade existir. É armadilha antiga do parser da porta, não da prioridade.

Português em tudo, e texto que explica por quê, não o quê.

## Fase acrescentada durante a execução (01:12)

**Por que é o mesmo objetivo desta atividade:** Achados 1, 2, 3 e 4 do review final, todos do MESMO objetivo desta atividade — são o comportamento que ELA criou não estando descrito, e a evidência que ELA produziu saindo suja. Nenhum é objetivo novo, e nenhum é defeito de código: o review não achou nada errado no que roda.

O achado 1 é o mais sério dos quatro: `priorizar` recusa tarefa já fechada, e isso não está escrito em lugar nenhum. Eu declarei essa regra ao Jean no gate e ele aprovou, então ela é legítima — mas quem for usar o CLI vai levar `erro: tarefa já está concluida` sem nenhum aviso no README. Regra aprovada e não documentada é regra que vira surpresa.

O achado 2 é a outra metade: a mudança de formato que ele decidiu explicitamente — TODA linha passou a carregar ` (prioridade X)`, não só as altas o `!` — não aparece nos documentos, e o `camadas.md` está redigido de um jeito que deixa pensar que o padrão nunca é persistido, quando `criar` grava `"prioridade": "media"` em toda tarefa nova.

O achado 3 (`--prioridade` sem valor vira media em silêncio) é semântica herdada do helper `opcao`, igual para `--prazo` e `--depende`: consertar mexeria em comandos que esta atividade não tem por objetivo tocar. Vai para o registro de dívida do projeto, ao lado da armadilha do parser que já registrei na fase 6 — mesma decisão, mesmo lugar.

O achado 4 é ruído no gabarito: uma execução 100% verde imprime `erro: prioridade desconhecida: urgente`, stderr do subprocesso que o próprio teste dispara. É cosmético, mas suja exatamente a evidência que eu gastei duas fases para tornar confiável — quem abrir o `teste-final.txt` daqui a três meses vai tropeçar num "erro:" acima de um "todos os casos passaram".

As duas fases são independentes: uma só mexe em documentação (README e `.IA/`), a outra só em `testar.mjs`. Arquivos disjuntos, e por isso podem rodar ao mesmo tempo.

9. [ ] **Documentar as regras que a atividade criou**
   - instrução: Só documentação. NÃO toque em `src/`, `bin/` nem `testar.mjs` — nenhum comportamento muda nesta fase; o que falta é descrever o comportamento que já existe.

1. `README.md`, na seção "Rodar", no parágrafo sobre prioridade que já está lá:
   - diga que TODA tarefa mostra a prioridade na listagem, entre parênteses depois do título, e que o `!` é o destaque a MAIS que só as `alta` recebem. Hoje o texto fala só do `!`, e quem lê não descobre que a linha de uma tarefa comum também mudou;
   - diga que o comando `prioridade` só vale para tarefa **aberta**: numa tarefa já concluída ou cancelada ele recusa com `erro: tarefa já está concluida` e sai 1, do mesmo jeito que `concluir` e `cancelar` já recusam. Isto hoje não está escrito em lugar nenhum, e é a única forma de alguém descobrir a regra sem esbarrar nela.

2. `.IA/architecture/camadas.md`, na seção "Prioridade: valor, padrão e apresentação" que já existe — ajuste e acrescente, sem apagar o que está escrito:
   - o texto atual diz que o padrão não é gravado à força em tarefa antiga, o que é verdade, mas pode ser lido como "o padrão nunca é persistido". Deixe a distinção explícita: `criar` GRAVA `prioridade: 'media'` em toda tarefa nova; o que nunca acontece é reescrever arquivo antigo para pôr o campo. Os dois lados se encontram em `prioridadeDe`, que resolve na leitura;
   - registre que a apresentação tem dois sinais, não um: o sufixo ` (prioridade X)` em todas as linhas e o `!` só nas altas;
   - registre que `priorizar` só aceita tarefa `aberta`, pela mesma razão de `concluir` e `cancelar`: tarefa fechada não se edita. E anote a consequência que já está no código de propósito — uma tarefa alta concluída CONTINUA aparecendo com `!`, porque o destaque é sobre a prioridade, não sobre o estado; ela fica visível, mas não mais corrigível.

3. `.IA/state/backlog.md`, mais uma linha de dívida conhecida, junto da armadilha do parser que já está lá (é a mesma família): `--prioridade` sem valor nenhum (`nova "x" --prioridade`) cria a tarefa como `media` em silêncio e sai 0, porque o helper `opcao` devolve `null` quando não há próximo argumento e o domínio trata `null` como "não declarou". Vale igual para `--prazo` e `--depende` desde antes da prioridade existir — é semântica do `opcao`, não da prioridade, e consertar mexeria nos três comandos.

Português em tudo, texto que explica por quê. Não reescreva as seções existentes: acrescente e ajuste o mínimo.
   - **teste:** Lendo APENAS o `README.md`, eu consigo prever corretamente as duas coisas que hoje ele não conta: como sai a linha de uma tarefa de prioridade media na listagem, e o que acontece ao rodar `prioridade N baixa` numa tarefa já concluída.
   - depende de: 8
10. [ ] **Gabarito verde nao imprime erro**
   - instrução: Só `testar.mjs`. NÃO toque em `src/` nem em `bin/`: nenhum comportamento do CLI muda aqui.

Problema: numa execução 100% verde, o gabarito imprime `erro: prioridade desconhecida: urgente` antes de `todos os casos passaram`. É o stderr do subprocesso que o próprio teste dispara de propósito, no caso do CLI com prioridade inválida — o `execFileSync` deixa o stderr do filho vazar para o pai. Não é falha, mas polui a evidência: quem lê depois vê "erro:" numa rodada que passou.

Conserto: no `execFileSync` daquele caso (o que roda `prioridade 1 urgente` dentro de try/catch), capture o stderr do filho em vez de deixá-lo herdar o do pai — acrescente `stdio: ['ignore', 'pipe', 'pipe']` às opções, mantendo o `encoding` e o `env` que já estão lá.

CUIDADO, e isto é o ponto da fase: o caso precisa continuar FALHANDO o comando e sendo pego pelo catch. Silenciar a saída não pode virar silenciar o teste. Depois de mexer, confirme que o caso ainda assere que o processo saiu com código diferente de 0.

Varra o resto do arquivo: se houver outro `execFileSync` que dispare comando que falha de propósito, aplique o mesmo tratamento. Se não houver, diga isso no relato.

Rode `node testar.mjs` e confirme duas coisas: sai 0, e a saída inteira não contém nenhuma linha começando com `erro:`.

Por fim, ACRESCENTE ao fim de `/home/jean/atividades/laboratorio-2026-09-12-prioridade-nas-tarefas/teste-final.txt` uma seção nova `=== passo 6: gabarito apos limpar o ruido ===` com a linha `$ node testar.mjs`, a saída CRUA e completa dessa última execução e o `exit=<código>`. Não apague nada do que já está no arquivo.
   - **teste:** No `teste-final.txt`, a seção do passo 6 mostra a execução do gabarito com `exit=0` e sem nenhuma linha começando com `erro:` — a evidência fica legível sem deixar de ser real.
   - depende de: 8

**Checklist completo agora** (na ordem de execução; os números são identidade, não posição):

1. [x] **Dominio conhece prioridade**
   - instrução: Em `src/tarefas.js`, acrescente a noção de prioridade ao domínio. Não mexa em nenhum outro arquivo de `src/` nem em `bin/`.

1. Exporte `export const PRIORIDADES = ['baixa', 'media', 'alta']` — sem acento, seguindo o que `ESTADOS` já faz com 'concluida'.
2. `criar(titulo, { prazo, depende, prioridade })` passa a aceitar `prioridade`. Quando não vier (undefined ou null), a tarefa nasce com `prioridade: 'media'`. Quando vier um valor que não está em `PRIORIDADES`, LANCE `new Error(`prioridade desconhecida: ${prioridade}`)` — igual ao que `filtrar` já faz com estado desconhecido. O campo `prioridade` fica no objeto devolvido, depois de `estado`.
3. Exporte `prioridadeDe(tarefa)`: devolve `tarefa.prioridade` quando for um valor de `PRIORIDADES`, e `'media'` em QUALQUER outro caso (campo ausente, null, string estranha, número). NUNCA lança — é a leitura tolerante de arquivo antigo ou editado à mão, mesma postura que `bloqueada` já tem.

Comentário só onde explicar POR QUÊ (estilo.md): vale explicar por que `criar` lança e `prioridadeDe` não.

Depois, em `testar.mjs`, acrescente casos na seção de domínio (junto dos casos de `criar`, usando os helpers `ok` e `lanca` que já existem, sem framework e sem dependência nova): tarefa nasce com 'media' quando não se declara; `criar('x', { prioridade: 'alta' }).prioridade === 'alta'`; `lanca` para `criar('x', { prioridade: 'urgente' })`; `prioridadeDe({})` e `prioridadeDe({ prioridade: 'lixo' })` devolvem 'media'; `prioridadeDe({ prioridade: 'baixa' })` devolve 'baixa'.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, com os casos novos de prioridade aparecendo no arquivo e o `git diff` tocando apenas `src/tarefas.js` e `testar.mjs`.
   - depende de: _nada, pode rodar em paralelo_
2. [x] **Dominio altera prioridade**
   - instrução: Em `src/tarefas.js`, exporte `priorizar(tarefa, prioridade)`:

- Recusa valor fora de `PRIORIDADES`, lançando `new Error(`prioridade desconhecida: ${prioridade}`)`.
- Recusa tarefa que não esteja `aberta`, lançando `new Error(`tarefa já está ${tarefa.estado}`)` — mesma regra e mesma mensagem que `concluir` e `cancelar` já usam.
- Devolve uma tarefa NOVA (`{ ...tarefa, prioridade }`). Não mute o que recebeu: o `camadas.md` diz que funções do domínio não mutam a entrada, e o gabarito cobre isso.

A ordem das duas recusas importa: valide a PRIORIDADE primeiro, e só depois o estado. Assim `priorizar(tarefaConcluida, 'lixo')` reclama do valor inválido, que é o erro mais próximo do dedo de quem digitou.

O nome da FUNÇÃO do domínio é `priorizar`; o nome do COMANDO do CLI será `prioridade`, em outra fase — não é inconsistência, é verbo no domínio e substantivo na porta. Não mexa em `bin/`, `formatar.js` nem `armazenamento.js`.

Em `testar.mjs`, acrescente casos junto dos anteriores, na seção "dominio: prioridade" que já existe:
- priorizar uma tarefa aberta devolve a prioridade nova;
- o objeto ORIGINAL continua com a prioridade antiga (é o caso que prova a não-mutação);
- `lanca` ao priorizar com valor inválido;
- `lanca` ao priorizar uma tarefa já concluída.

Acrescente TAMBÉM, na mesma seção, o caso `ok('ha tres prioridades', PRIORIDADES.length === 3)`. Motivo: a fase anterior deixou `PRIORIDADES` importado no `testar.mjs` sem nenhum uso, e o arquivo já tem o caso análogo `ok('ha tres estados', ESTADOS.length === 3)` — este caso resolve o import morto e mantém a simetria.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e entre os casos novos está o que prova que a tarefa original não foi mutada por `priorizar`.
   - depende de: 1
3. [x] **Listagem: o ! e a palavra**
   - instrução: Em `src/formatar.js`, faça cada linha mostrar a prioridade da tarefa, em DOIS sinais que andam juntos e são o pedido literal do Jean ("marque as de prioridade alta com ! na frente do título, não só a palavra"):

- um `!` colado à frente do título, APENAS quando a prioridade for 'alta';
- o sufixo ` (prioridade X)` depois do título, SEMPRE, inclusive para 'media' e 'baixa'.

A ordem final da linha passa a ser: número, marca de estado, `!` (se alta), título, sufixo de prioridade, prazo, indicação de bloqueio. As três formas esperadas, exatamente:

    ' 1. [ ] !pagar boleto (prioridade alta)'
    ' 2. [ ] regar planta (prioridade media)'
    ' 3. [ ] !comprar pao (prioridade alta) (até 2026-09-10)'

A prioridade vem de `prioridadeDe(tarefa)`, importado de `./tarefas.js` — quem decide qual é a prioridade é o domínio; a formatação só traduz em texto. Não leia `tarefa.prioridade` direto e não repita aqui a regra do padrão 'media'.

O `!` depende SÓ da prioridade, nunca do estado: uma tarefa alta já concluída sai como `[x] !titulo`. É decisão tomada, não reabra.

ATENÇÃO, e isto é o mais importante desta fase: NÃO altere a assinatura `lista(tarefas, todas = tarefas)` nem a forma como o bloqueio é resolvido. A base de resolução do `depende` é SEMPRE a lista completa `todas`, nunca a lista exibida — o `camadas.md` narra o bug que isso já causou. Não reordene nada, e não mexa na numeração.

Em `testar.mjs`, acrescente casos na seção de formatação comparando a STRING INTEIRA da linha (igualdade exata, não `includes`) para: uma tarefa 'alta' sem prazo, uma tarefa 'media' sem prazo, e uma tarefa SEM o campo `prioridade`, que deve sair igual à 'media'. Acrescente também um caso confirmando que a tarefa 'baixa' NÃO tem `!`.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e entre os casos novos há uma comparação de string INTEIRA batendo com ' 1. [ ] !pagar boleto (prioridade alta)' — a linha da alta sai com o `!` e com a palavra na posição exata.
   - depende de: 2
4. [x] **Porta: nova --prioridade**
   - instrução: Em `bin/tarefa.js`, o comando `nova` passa a aceitar `--prioridade <valor>`, com `alta`, `media` ou `baixa`.

Use o helper `opcao(args, 'prioridade')` que já existe e repasse o resultado para `criar()` dentro do objeto de opções, junto de `prazo` e `depende`. Quando a opção não vier, `opcao` devolve `null` e o domínio já resolve o padrão — não escreva `'media'` aqui: regra de negócio não mora na porta (`camadas.md`).

Cuidado com um detalhe que já existe no arquivo: o título é pego com `args.filter((a) => !a.startsWith('--'))[0]`, ou seja, o primeiro argumento que não começa com `--`. Como o VALOR de `--prioridade` também não começa com `--`, confirme rodando que `nova "x" --prioridade alta` ainda grava o título 'x', e não 'alta'. Se estiver quebrado, NO MÁXIMO ajuste o `nova` para ignorar o valor que segue uma opção conhecida; não reescreva o parser de argumentos e não mexa nos outros comandos.

Não valide o valor da prioridade na porta. Se for inválido, deixe o erro do domínio subir — o `try/catch` do fim do arquivo já imprime `erro: ...` e sai 1.

Em `testar.mjs`, acrescente casos de CLI no estilo dos que já existem no fim do arquivo (pasta temporária com `mkdtempSync`, `TAREFAS_ARQUIVO` apontando para lá, `execFileSync` com a constante `BIN`, e `rmSync` limpando no fim): rodar `nova "tarefa com prioridade" --prioridade alta`, ler o JSON gravado com `readFileSync`, e conferir DUAS coisas nele — que `prioridade === 'alta'` e que `titulo === 'tarefa com prioridade'` (este segundo é a proteção contra o valor da opção virar título).

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso novo confirma, lendo o JSON gravado, que `--prioridade alta` chegou ao arquivo sem roubar o título da tarefa.
   - depende de: 3
5. [x] **Porta: comando prioridade**
   - instrução: Em `bin/tarefa.js`, acrescente o comando `prioridade <N> <valor>` — este nome exato, foi o que o Jean pediu. Ele serve SÓ para trocar a prioridade de uma tarefa que já existe; criar com prioridade é a opção `--prioridade` do `nova`, que já está pronta.

Comporte-se como os comandos vizinhos `concluir` e `depender`:
- `const [n, valor] = args`; sem um dos dois, lance `new Error('uso: tarefa prioridade <N> <prioridade>')`.
- `const i = Number(n) - 1`; se `!tarefas[i]`, lance `new Error(`não existe a tarefa ${n}`)`, na mesma forma que `concluir` já usa.
- Chame `priorizar(tarefas[i], valor)` (importe do domínio), guarde o retorno em `tarefas[i]`, grave com `gravar(ARQUIVO, tarefas)` e imprima `` `prioridade de ${tarefas[i].titulo}: ${valor}` ``.
- Retorne 0.

Não valide o valor da prioridade aqui: deixe o erro do domínio subir, como nos outros comandos.

Atualize também a linha de uso do `default`, que hoje diz `uso: tarefa <listar|nova|concluir|cancelar|depender> [args]`, para incluir `prioridade`.

Em `testar.mjs`, acrescente um caso de CLI no mesmo estilo dos existentes: criar uma tarefa, rodar `prioridade 1 alta`, e conferir no JSON gravado que a prioridade virou 'alta'. Acrescente também um caso conferindo que `prioridade 1 urgente` sai com código diferente de 0 (use try/catch em volta do `execFileSync`, como os casos de erro que já existem no arquivo fazem).

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso novo confirma pelo JSON gravado que `prioridade 1 alta` alterou uma tarefa que já existia.
   - depende de: 4
6. [x] **Documentacao**
   - instrução: Só documentação: não toque em `src/`, `bin/` nem `testar.mjs`.

1. `README.md` — na seção "Rodar", acrescente os dois comandos novos, no mesmo formato das linhas que já estão lá:

       node bin/tarefa.js nova "pagar boleto" --prioridade alta
       node bin/tarefa.js prioridade 1 alta

   Acrescente também uma linha curta dizendo que a listagem marca as tarefas de prioridade alta com `!` na frente do título, e que a prioridade é uma de `baixa`, `media` ou `alta` (sem acento), sendo `media` o padrão de quem não declara.

2. `.IA/architecture/camadas.md` — acrescente um parágrafo curto ao fim registrando:
   - que a prioridade é `baixa|media|alta`, gravada sem acento como os estados;
   - que o PADRÃO ('media') é resolvido na LEITURA por `prioridadeDe`, nunca gravado à força em tarefa antiga, pelo mesmo motivo de `bloqueada` ser tolerante — arquivo velho não pode quebrar a leitura;
   - que o `!` da listagem é apresentação pura, derivada da prioridade em `formatar.js`, sem campo nenhum no JSON.

3. `.IA/state/backlog.md` — acrescente TRÊS linhas à dívida conhecida, na forma concisa das que já estão lá:
   - que a listagem não ordena por prioridade, e que ordenar exige antes migrar `depende` de posição para id;
   - que não há como filtrar a listagem por prioridade;
   - que no comando `nova` o título é pego como "o primeiro argumento que não começa com `--`", então a opção ANTES do título rouba o título: `nova --prioridade alta "comprar pao"` cria uma tarefa chamada "alta", e o mesmo vale para `--prazo` desde antes da prioridade existir. É armadilha antiga do parser da porta, não da prioridade.

Português em tudo, e texto que explica por quê, não o quê.
   - **teste:** `git diff --stat` desta fase mostra apenas `README.md`, `.IA/architecture/camadas.md` e `.IA/state/backlog.md`, e o README traz a linha `node bin/tarefa.js prioridade 1 alta`.
   - depende de: 5
7. [x] **Rede de teste para a formatacao**
   - instrução: Só `testar.mjs`. Não toque em `src/` nem em `bin/` — esta fase não muda comportamento nenhum, só fecha duas brechas de teste apontadas pelo review da fase 3.

Na seção "formatacao: prioridade" que já existe, acrescente dois casos, ambos por igualdade EXATA de string (`===`), nunca `includes`:

1. **A ordem do sufixo em relação ao prazo.** Hoje, inverter `${prazo}${sufixoPrioridade}` em `formatar.js` deixaria a suíte inteira verde, porque o único caso com prazo usa `.includes('2026-01-01')`. Acrescente:

       ok(
         'linha de tarefa alta com prazo: prioridade vem antes do prazo, string exata',
         linha(criar('comprar pao', { prioridade: 'alta', prazo: '2026-09-10' }), 2) ===
           ' 3. [ ] !comprar pao (prioridade alta) (até 2026-09-10)',
       )

   Confira o valor esperado contra o código antes de dar por encerrado: o número sai de `String(indice + 1).padStart(2)`, então o índice 2 produz `' 3'` com um espaço à esquerda, e o prazo sai como ` (até 2026-09-10)`. Se a string que você escreveu não bater, o erro pode estar no seu valor esperado — NÃO ajuste `formatar.js` para fazer o teste passar; a formatação foi aprovada pelo Jean e revisada nesta forma.

2. **O `!` independe do estado.** A SPEC fechou que uma tarefa de prioridade alta já concluída continua com `!`, e isso hoje só está dito num comentário. Acrescente um caso que cria uma tarefa alta, conclui com `concluir(...)`, e compara a linha INTEIRA com `' 1. [x] !ja concluida alta (prioridade alta)'` — conferindo o valor esperado da mesma forma.

Rode `node testar.mjs` e deixe verde. Se algum dos dois casos falhar, o valor esperado é que está errado; corrija o teste, nunca o `src/`.
   - **teste:** `node testar.mjs` sai 0, e os dois casos novos comparam a linha INTEIRA com `===` — de modo que desfazer a ordem sufixo/prazo em `formatar.js` passaria a quebrar o gabarito, o que hoje não acontece.
   - depende de: 5
8. [x] **Teste final medido e registrado em arquivo**
   - instrução: Esta fase NÃO altera código. Ela EXECUTA o teste final da atividade e grava a saída crua num arquivo, porque a Arquiteta não consegue rodar comando que escreve e precisa da evidência medida, não relatada. Se alguma coisa falhar, NÃO conserte: registre a falha no arquivo do mesmo jeito e relate. Um resultado vermelho honesto vale mais que um verde arrumado por baixo do pano.

Grave TUDO em `/home/jean/atividades/laboratorio-2026-09-12-prioridade-nas-tarefas/teste-final.txt` (crie o arquivo; ele fica fora do repositório de propósito, para não sujar o `git status`). Antes de cada comando, escreva no arquivo uma linha `$ <o comando>`; depois dele, a saída e uma linha `exit=<código>`.

REGRA INVIOLÁVEL: o `~/.tarefas.json` do Jean não pode ser tocado. Crie uma pasta temporária com `mktemp -d` e exporte `TAREFAS_ARQUIVO` apontando para um arquivo DENTRO dela em toda invocação do CLI. Nunca rode o CLI sem essa variável.

Os passos, nesta ordem:

1. `node testar.mjs` na raiz do projeto, com a saída inteira e o exit code.
2. `node bin/tarefa.js nova "pagar boleto" --prioridade alta`, depois `node bin/tarefa.js nova "regar planta"`, depois `node bin/tarefa.js listar`.
3. `node bin/tarefa.js prioridade 2 alta`, depois `node bin/tarefa.js listar` de novo.
4. `node bin/tarefa.js prioridade 1 urgente` (deve falhar com `erro: prioridade desconhecida: urgente` e exit 1). Logo em seguida, `cat` do JSON, para mostrar que o arquivo NÃO foi alterado pela tentativa inválida.
5. Compatibilidade com arquivo ANTIGO: grave à mão, noutro arquivo temporário, um JSON no formato anterior a esta atividade — duas tarefas SEM o campo `prioridade`, a primeira `aberta`, a segunda `aberta` com `"depende": 1` — e rode `node bin/tarefa.js listar` sobre ele. `cat` o JSON antes, para o arquivo mostrar de onde a listagem saiu.

No fim, apague as pastas temporárias e confirme com `git status --short` (a saída dele também vai para o arquivo) que nenhum arquivo novo apareceu no repositório.

No seu relato, diga sem enfeite se cada passo saiu como esperado, em especial: se a listagem do passo 2 mostra `!pagar boleto (prioridade alta)` e `regar planta (prioridade media)`; se o passo 5 lista as duas tarefas antigas como `(prioridade media)`, sem `!`, e mantém o `[~]` na tarefa bloqueada.
   - **teste:** O arquivo `teste-final.txt` existe na pasta da atividade e me deixa LER a saída crua dos cinco passos com o exit code de cada um — medição feita por quem pode rodar, conferida por quem não pode.
   - depende de: 6, 7
9. [ ] **Documentar as regras que a atividade criou**
   - instrução: Só documentação. NÃO toque em `src/`, `bin/` nem `testar.mjs` — nenhum comportamento muda nesta fase; o que falta é descrever o comportamento que já existe.

1. `README.md`, na seção "Rodar", no parágrafo sobre prioridade que já está lá:
   - diga que TODA tarefa mostra a prioridade na listagem, entre parênteses depois do título, e que o `!` é o destaque a MAIS que só as `alta` recebem. Hoje o texto fala só do `!`, e quem lê não descobre que a linha de uma tarefa comum também mudou;
   - diga que o comando `prioridade` só vale para tarefa **aberta**: numa tarefa já concluída ou cancelada ele recusa com `erro: tarefa já está concluida` e sai 1, do mesmo jeito que `concluir` e `cancelar` já recusam. Isto hoje não está escrito em lugar nenhum, e é a única forma de alguém descobrir a regra sem esbarrar nela.

2. `.IA/architecture/camadas.md`, na seção "Prioridade: valor, padrão e apresentação" que já existe — ajuste e acrescente, sem apagar o que está escrito:
   - o texto atual diz que o padrão não é gravado à força em tarefa antiga, o que é verdade, mas pode ser lido como "o padrão nunca é persistido". Deixe a distinção explícita: `criar` GRAVA `prioridade: 'media'` em toda tarefa nova; o que nunca acontece é reescrever arquivo antigo para pôr o campo. Os dois lados se encontram em `prioridadeDe`, que resolve na leitura;
   - registre que a apresentação tem dois sinais, não um: o sufixo ` (prioridade X)` em todas as linhas e o `!` só nas altas;
   - registre que `priorizar` só aceita tarefa `aberta`, pela mesma razão de `concluir` e `cancelar`: tarefa fechada não se edita. E anote a consequência que já está no código de propósito — uma tarefa alta concluída CONTINUA aparecendo com `!`, porque o destaque é sobre a prioridade, não sobre o estado; ela fica visível, mas não mais corrigível.

3. `.IA/state/backlog.md`, mais uma linha de dívida conhecida, junto da armadilha do parser que já está lá (é a mesma família): `--prioridade` sem valor nenhum (`nova "x" --prioridade`) cria a tarefa como `media` em silêncio e sai 0, porque o helper `opcao` devolve `null` quando não há próximo argumento e o domínio trata `null` como "não declarou". Vale igual para `--prazo` e `--depende` desde antes da prioridade existir — é semântica do `opcao`, não da prioridade, e consertar mexeria nos três comandos.

Português em tudo, texto que explica por quê. Não reescreva as seções existentes: acrescente e ajuste o mínimo.
   - **teste:** Lendo APENAS o `README.md`, eu consigo prever corretamente as duas coisas que hoje ele não conta: como sai a linha de uma tarefa de prioridade media na listagem, e o que acontece ao rodar `prioridade N baixa` numa tarefa já concluída.
   - depende de: 8
10. [ ] **Gabarito verde nao imprime erro**
   - instrução: Só `testar.mjs`. NÃO toque em `src/` nem em `bin/`: nenhum comportamento do CLI muda aqui.

Problema: numa execução 100% verde, o gabarito imprime `erro: prioridade desconhecida: urgente` antes de `todos os casos passaram`. É o stderr do subprocesso que o próprio teste dispara de propósito, no caso do CLI com prioridade inválida — o `execFileSync` deixa o stderr do filho vazar para o pai. Não é falha, mas polui a evidência: quem lê depois vê "erro:" numa rodada que passou.

Conserto: no `execFileSync` daquele caso (o que roda `prioridade 1 urgente` dentro de try/catch), capture o stderr do filho em vez de deixá-lo herdar o do pai — acrescente `stdio: ['ignore', 'pipe', 'pipe']` às opções, mantendo o `encoding` e o `env` que já estão lá.

CUIDADO, e isto é o ponto da fase: o caso precisa continuar FALHANDO o comando e sendo pego pelo catch. Silenciar a saída não pode virar silenciar o teste. Depois de mexer, confirme que o caso ainda assere que o processo saiu com código diferente de 0.

Varra o resto do arquivo: se houver outro `execFileSync` que dispare comando que falha de propósito, aplique o mesmo tratamento. Se não houver, diga isso no relato.

Rode `node testar.mjs` e confirme duas coisas: sai 0, e a saída inteira não contém nenhuma linha começando com `erro:`.

Por fim, ACRESCENTE ao fim de `/home/jean/atividades/laboratorio-2026-09-12-prioridade-nas-tarefas/teste-final.txt` uma seção nova `=== passo 6: gabarito apos limpar o ruido ===` com a linha `$ node testar.mjs`, a saída CRUA e completa dessa última execução e o `exit=<código>`. Não apague nada do que já está no arquivo.
   - **teste:** No `teste-final.txt`, a seção do passo 6 mostra a execução do gabarito com `exit=0` e sem nenhuma linha começando com `erro:` — a evidência fica legível sem deixar de ser real.
   - depende de: 8

## Fase acrescentada durante a execução (01:15)

**Por que é o mesmo objetivo desta atividade:** Consolidação (item 6 do método): rodar a suíte e commitar na branch da atividade. Não é trabalho novo nem achado — é o fechamento previsto desta mesma atividade, e precisa de fase porque commit ESCREVE, e meu envelope de observação só lê.

Há um fato que obriga a fase a existir com instrução explícita: `git branch --show-current` devolve `master`. A branch da atividade não foi criada na aprovação do plano, então commitar agora, sem mais nada, jogaria oito fases de trabalho direto na master — exatamente o que o método não quer. A fase cria a branch antes de commitar.

`revisao` não se aplica: o review final já rodou e seus quatro achados foram resolvidos nas fases 9 e 10. Esta não acrescenta escopo, fecha o que existe.

11. [ ] **Consolidacao: branch e commit**
   - instrução: Consolidação da atividade. NÃO altere código, documentação nem teste nesta fase — se você sentir vontade de "corrigir" qualquer coisa, PARE e relate em vez de mexer. O conteúdo já foi revisado e aprovado; aqui só se empacota.

Situação atual, confirmada por mim: a árvore está na branch `master` com cinco arquivos modificados e não commitados (`README.md`, `bin/tarefa.js`, `src/formatar.js`, `src/tarefas.js`, `testar.mjs`). A branch da atividade NÃO existe ainda.

Passos, nesta ordem:

1. Rode `node testar.mjs` uma última vez, ANTES de qualquer coisa de git. Se não sair 0, PARE tudo, não crie branch, não commite, e relate a falha — commitar suíte vermelha é pior que não commitar.
2. Crie a branch da atividade E mude para ela LEVANDO as modificações pendentes junto: `git checkout -b mikoshi/laboratorio-2026-09-12-prioridade-nas-tarefas`. Como as mudanças estão só na árvore de trabalho, elas vão junto sozinhas. NÃO use `git stash`, NÃO use `git reset`, NÃO commite na `master` em hipótese nenhuma.
3. Confirme com `git branch --show-current` que você está na branch nova, e com `git status --short` que os cinco arquivos continuam lá.
4. Adicione só os cinco arquivos versionados: `git add README.md bin/tarefa.js src/formatar.js src/tarefas.js testar.mjs`. **NUNCA use `git add -f` nem `git add .`**. A pasta `.IA/` é ignorada pelo git neste projeto de propósito — as mudanças que fizemos em `.IA/architecture/camadas.md` e `.IA/state/backlog.md` NÃO entram no commit, e forçar a entrada delas seria violar a decisão do repositório. Se elas aparecerem no `git status`, algo está errado: relate em vez de contornar.
5. Commite com esta mensagem exata, que segue o padrão `tipo: o que mudou` do `.IA/standards/estilo.md`:

       feat: prioridade nas tarefas, com opcao no nova e comando para trocar depois

6. Rode `git log --oneline -3`, `git status --short` e `git show --stat HEAD`, e devolva a saída CRUA dos três no seu relato — é a evidência que eu preciso ler para fechar a atividade.

No relato, diga explicitamente: em que branch o commit ficou, quantos arquivos ele tem, e se sobrou qualquer coisa não commitada.
   - **teste:** `git log --oneline -3` mostra o commit no topo da branch `mikoshi/laboratorio-2026-09-12-prioridade-nas-tarefas`, o `git show --stat HEAD` lista exatamente os cinco arquivos versionados (nenhum de `.IA/`), e o `git status --short` volta limpo.
   - depende de: 9, 10

**Checklist completo agora** (na ordem de execução; os números são identidade, não posição):

1. [x] **Dominio conhece prioridade**
   - instrução: Em `src/tarefas.js`, acrescente a noção de prioridade ao domínio. Não mexa em nenhum outro arquivo de `src/` nem em `bin/`.

1. Exporte `export const PRIORIDADES = ['baixa', 'media', 'alta']` — sem acento, seguindo o que `ESTADOS` já faz com 'concluida'.
2. `criar(titulo, { prazo, depende, prioridade })` passa a aceitar `prioridade`. Quando não vier (undefined ou null), a tarefa nasce com `prioridade: 'media'`. Quando vier um valor que não está em `PRIORIDADES`, LANCE `new Error(`prioridade desconhecida: ${prioridade}`)` — igual ao que `filtrar` já faz com estado desconhecido. O campo `prioridade` fica no objeto devolvido, depois de `estado`.
3. Exporte `prioridadeDe(tarefa)`: devolve `tarefa.prioridade` quando for um valor de `PRIORIDADES`, e `'media'` em QUALQUER outro caso (campo ausente, null, string estranha, número). NUNCA lança — é a leitura tolerante de arquivo antigo ou editado à mão, mesma postura que `bloqueada` já tem.

Comentário só onde explicar POR QUÊ (estilo.md): vale explicar por que `criar` lança e `prioridadeDe` não.

Depois, em `testar.mjs`, acrescente casos na seção de domínio (junto dos casos de `criar`, usando os helpers `ok` e `lanca` que já existem, sem framework e sem dependência nova): tarefa nasce com 'media' quando não se declara; `criar('x', { prioridade: 'alta' }).prioridade === 'alta'`; `lanca` para `criar('x', { prioridade: 'urgente' })`; `prioridadeDe({})` e `prioridadeDe({ prioridade: 'lixo' })` devolvem 'media'; `prioridadeDe({ prioridade: 'baixa' })` devolve 'baixa'.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, com os casos novos de prioridade aparecendo no arquivo e o `git diff` tocando apenas `src/tarefas.js` e `testar.mjs`.
   - depende de: _nada, pode rodar em paralelo_
2. [x] **Dominio altera prioridade**
   - instrução: Em `src/tarefas.js`, exporte `priorizar(tarefa, prioridade)`:

- Recusa valor fora de `PRIORIDADES`, lançando `new Error(`prioridade desconhecida: ${prioridade}`)`.
- Recusa tarefa que não esteja `aberta`, lançando `new Error(`tarefa já está ${tarefa.estado}`)` — mesma regra e mesma mensagem que `concluir` e `cancelar` já usam.
- Devolve uma tarefa NOVA (`{ ...tarefa, prioridade }`). Não mute o que recebeu: o `camadas.md` diz que funções do domínio não mutam a entrada, e o gabarito cobre isso.

A ordem das duas recusas importa: valide a PRIORIDADE primeiro, e só depois o estado. Assim `priorizar(tarefaConcluida, 'lixo')` reclama do valor inválido, que é o erro mais próximo do dedo de quem digitou.

O nome da FUNÇÃO do domínio é `priorizar`; o nome do COMANDO do CLI será `prioridade`, em outra fase — não é inconsistência, é verbo no domínio e substantivo na porta. Não mexa em `bin/`, `formatar.js` nem `armazenamento.js`.

Em `testar.mjs`, acrescente casos junto dos anteriores, na seção "dominio: prioridade" que já existe:
- priorizar uma tarefa aberta devolve a prioridade nova;
- o objeto ORIGINAL continua com a prioridade antiga (é o caso que prova a não-mutação);
- `lanca` ao priorizar com valor inválido;
- `lanca` ao priorizar uma tarefa já concluída.

Acrescente TAMBÉM, na mesma seção, o caso `ok('ha tres prioridades', PRIORIDADES.length === 3)`. Motivo: a fase anterior deixou `PRIORIDADES` importado no `testar.mjs` sem nenhum uso, e o arquivo já tem o caso análogo `ok('ha tres estados', ESTADOS.length === 3)` — este caso resolve o import morto e mantém a simetria.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e entre os casos novos está o que prova que a tarefa original não foi mutada por `priorizar`.
   - depende de: 1
3. [x] **Listagem: o ! e a palavra**
   - instrução: Em `src/formatar.js`, faça cada linha mostrar a prioridade da tarefa, em DOIS sinais que andam juntos e são o pedido literal do Jean ("marque as de prioridade alta com ! na frente do título, não só a palavra"):

- um `!` colado à frente do título, APENAS quando a prioridade for 'alta';
- o sufixo ` (prioridade X)` depois do título, SEMPRE, inclusive para 'media' e 'baixa'.

A ordem final da linha passa a ser: número, marca de estado, `!` (se alta), título, sufixo de prioridade, prazo, indicação de bloqueio. As três formas esperadas, exatamente:

    ' 1. [ ] !pagar boleto (prioridade alta)'
    ' 2. [ ] regar planta (prioridade media)'
    ' 3. [ ] !comprar pao (prioridade alta) (até 2026-09-10)'

A prioridade vem de `prioridadeDe(tarefa)`, importado de `./tarefas.js` — quem decide qual é a prioridade é o domínio; a formatação só traduz em texto. Não leia `tarefa.prioridade` direto e não repita aqui a regra do padrão 'media'.

O `!` depende SÓ da prioridade, nunca do estado: uma tarefa alta já concluída sai como `[x] !titulo`. É decisão tomada, não reabra.

ATENÇÃO, e isto é o mais importante desta fase: NÃO altere a assinatura `lista(tarefas, todas = tarefas)` nem a forma como o bloqueio é resolvido. A base de resolução do `depende` é SEMPRE a lista completa `todas`, nunca a lista exibida — o `camadas.md` narra o bug que isso já causou. Não reordene nada, e não mexa na numeração.

Em `testar.mjs`, acrescente casos na seção de formatação comparando a STRING INTEIRA da linha (igualdade exata, não `includes`) para: uma tarefa 'alta' sem prazo, uma tarefa 'media' sem prazo, e uma tarefa SEM o campo `prioridade`, que deve sair igual à 'media'. Acrescente também um caso confirmando que a tarefa 'baixa' NÃO tem `!`.

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e entre os casos novos há uma comparação de string INTEIRA batendo com ' 1. [ ] !pagar boleto (prioridade alta)' — a linha da alta sai com o `!` e com a palavra na posição exata.
   - depende de: 2
4. [x] **Porta: nova --prioridade**
   - instrução: Em `bin/tarefa.js`, o comando `nova` passa a aceitar `--prioridade <valor>`, com `alta`, `media` ou `baixa`.

Use o helper `opcao(args, 'prioridade')` que já existe e repasse o resultado para `criar()` dentro do objeto de opções, junto de `prazo` e `depende`. Quando a opção não vier, `opcao` devolve `null` e o domínio já resolve o padrão — não escreva `'media'` aqui: regra de negócio não mora na porta (`camadas.md`).

Cuidado com um detalhe que já existe no arquivo: o título é pego com `args.filter((a) => !a.startsWith('--'))[0]`, ou seja, o primeiro argumento que não começa com `--`. Como o VALOR de `--prioridade` também não começa com `--`, confirme rodando que `nova "x" --prioridade alta` ainda grava o título 'x', e não 'alta'. Se estiver quebrado, NO MÁXIMO ajuste o `nova` para ignorar o valor que segue uma opção conhecida; não reescreva o parser de argumentos e não mexa nos outros comandos.

Não valide o valor da prioridade na porta. Se for inválido, deixe o erro do domínio subir — o `try/catch` do fim do arquivo já imprime `erro: ...` e sai 1.

Em `testar.mjs`, acrescente casos de CLI no estilo dos que já existem no fim do arquivo (pasta temporária com `mkdtempSync`, `TAREFAS_ARQUIVO` apontando para lá, `execFileSync` com a constante `BIN`, e `rmSync` limpando no fim): rodar `nova "tarefa com prioridade" --prioridade alta`, ler o JSON gravado com `readFileSync`, e conferir DUAS coisas nele — que `prioridade === 'alta'` e que `titulo === 'tarefa com prioridade'` (este segundo é a proteção contra o valor da opção virar título).

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso novo confirma, lendo o JSON gravado, que `--prioridade alta` chegou ao arquivo sem roubar o título da tarefa.
   - depende de: 3
5. [x] **Porta: comando prioridade**
   - instrução: Em `bin/tarefa.js`, acrescente o comando `prioridade <N> <valor>` — este nome exato, foi o que o Jean pediu. Ele serve SÓ para trocar a prioridade de uma tarefa que já existe; criar com prioridade é a opção `--prioridade` do `nova`, que já está pronta.

Comporte-se como os comandos vizinhos `concluir` e `depender`:
- `const [n, valor] = args`; sem um dos dois, lance `new Error('uso: tarefa prioridade <N> <prioridade>')`.
- `const i = Number(n) - 1`; se `!tarefas[i]`, lance `new Error(`não existe a tarefa ${n}`)`, na mesma forma que `concluir` já usa.
- Chame `priorizar(tarefas[i], valor)` (importe do domínio), guarde o retorno em `tarefas[i]`, grave com `gravar(ARQUIVO, tarefas)` e imprima `` `prioridade de ${tarefas[i].titulo}: ${valor}` ``.
- Retorne 0.

Não valide o valor da prioridade aqui: deixe o erro do domínio subir, como nos outros comandos.

Atualize também a linha de uso do `default`, que hoje diz `uso: tarefa <listar|nova|concluir|cancelar|depender> [args]`, para incluir `prioridade`.

Em `testar.mjs`, acrescente um caso de CLI no mesmo estilo dos existentes: criar uma tarefa, rodar `prioridade 1 alta`, e conferir no JSON gravado que a prioridade virou 'alta'. Acrescente também um caso conferindo que `prioridade 1 urgente` sai com código diferente de 0 (use try/catch em volta do `execFileSync`, como os casos de erro que já existem no arquivo fazem).

Rode `node testar.mjs` e deixe verde.
   - **teste:** `node testar.mjs` sai 0, e o caso novo confirma pelo JSON gravado que `prioridade 1 alta` alterou uma tarefa que já existia.
   - depende de: 4
6. [x] **Documentacao**
   - instrução: Só documentação: não toque em `src/`, `bin/` nem `testar.mjs`.

1. `README.md` — na seção "Rodar", acrescente os dois comandos novos, no mesmo formato das linhas que já estão lá:

       node bin/tarefa.js nova "pagar boleto" --prioridade alta
       node bin/tarefa.js prioridade 1 alta

   Acrescente também uma linha curta dizendo que a listagem marca as tarefas de prioridade alta com `!` na frente do título, e que a prioridade é uma de `baixa`, `media` ou `alta` (sem acento), sendo `media` o padrão de quem não declara.

2. `.IA/architecture/camadas.md` — acrescente um parágrafo curto ao fim registrando:
   - que a prioridade é `baixa|media|alta`, gravada sem acento como os estados;
   - que o PADRÃO ('media') é resolvido na LEITURA por `prioridadeDe`, nunca gravado à força em tarefa antiga, pelo mesmo motivo de `bloqueada` ser tolerante — arquivo velho não pode quebrar a leitura;
   - que o `!` da listagem é apresentação pura, derivada da prioridade em `formatar.js`, sem campo nenhum no JSON.

3. `.IA/state/backlog.md` — acrescente TRÊS linhas à dívida conhecida, na forma concisa das que já estão lá:
   - que a listagem não ordena por prioridade, e que ordenar exige antes migrar `depende` de posição para id;
   - que não há como filtrar a listagem por prioridade;
   - que no comando `nova` o título é pego como "o primeiro argumento que não começa com `--`", então a opção ANTES do título rouba o título: `nova --prioridade alta "comprar pao"` cria uma tarefa chamada "alta", e o mesmo vale para `--prazo` desde antes da prioridade existir. É armadilha antiga do parser da porta, não da prioridade.

Português em tudo, e texto que explica por quê, não o quê.
   - **teste:** `git diff --stat` desta fase mostra apenas `README.md`, `.IA/architecture/camadas.md` e `.IA/state/backlog.md`, e o README traz a linha `node bin/tarefa.js prioridade 1 alta`.
   - depende de: 5
7. [x] **Rede de teste para a formatacao**
   - instrução: Só `testar.mjs`. Não toque em `src/` nem em `bin/` — esta fase não muda comportamento nenhum, só fecha duas brechas de teste apontadas pelo review da fase 3.

Na seção "formatacao: prioridade" que já existe, acrescente dois casos, ambos por igualdade EXATA de string (`===`), nunca `includes`:

1. **A ordem do sufixo em relação ao prazo.** Hoje, inverter `${prazo}${sufixoPrioridade}` em `formatar.js` deixaria a suíte inteira verde, porque o único caso com prazo usa `.includes('2026-01-01')`. Acrescente:

       ok(
         'linha de tarefa alta com prazo: prioridade vem antes do prazo, string exata',
         linha(criar('comprar pao', { prioridade: 'alta', prazo: '2026-09-10' }), 2) ===
           ' 3. [ ] !comprar pao (prioridade alta) (até 2026-09-10)',
       )

   Confira o valor esperado contra o código antes de dar por encerrado: o número sai de `String(indice + 1).padStart(2)`, então o índice 2 produz `' 3'` com um espaço à esquerda, e o prazo sai como ` (até 2026-09-10)`. Se a string que você escreveu não bater, o erro pode estar no seu valor esperado — NÃO ajuste `formatar.js` para fazer o teste passar; a formatação foi aprovada pelo Jean e revisada nesta forma.

2. **O `!` independe do estado.** A SPEC fechou que uma tarefa de prioridade alta já concluída continua com `!`, e isso hoje só está dito num comentário. Acrescente um caso que cria uma tarefa alta, conclui com `concluir(...)`, e compara a linha INTEIRA com `' 1. [x] !ja concluida alta (prioridade alta)'` — conferindo o valor esperado da mesma forma.

Rode `node testar.mjs` e deixe verde. Se algum dos dois casos falhar, o valor esperado é que está errado; corrija o teste, nunca o `src/`.
   - **teste:** `node testar.mjs` sai 0, e os dois casos novos comparam a linha INTEIRA com `===` — de modo que desfazer a ordem sufixo/prazo em `formatar.js` passaria a quebrar o gabarito, o que hoje não acontece.
   - depende de: 5
8. [x] **Teste final medido e registrado em arquivo**
   - instrução: Esta fase NÃO altera código. Ela EXECUTA o teste final da atividade e grava a saída crua num arquivo, porque a Arquiteta não consegue rodar comando que escreve e precisa da evidência medida, não relatada. Se alguma coisa falhar, NÃO conserte: registre a falha no arquivo do mesmo jeito e relate. Um resultado vermelho honesto vale mais que um verde arrumado por baixo do pano.

Grave TUDO em `/home/jean/atividades/laboratorio-2026-09-12-prioridade-nas-tarefas/teste-final.txt` (crie o arquivo; ele fica fora do repositório de propósito, para não sujar o `git status`). Antes de cada comando, escreva no arquivo uma linha `$ <o comando>`; depois dele, a saída e uma linha `exit=<código>`.

REGRA INVIOLÁVEL: o `~/.tarefas.json` do Jean não pode ser tocado. Crie uma pasta temporária com `mktemp -d` e exporte `TAREFAS_ARQUIVO` apontando para um arquivo DENTRO dela em toda invocação do CLI. Nunca rode o CLI sem essa variável.

Os passos, nesta ordem:

1. `node testar.mjs` na raiz do projeto, com a saída inteira e o exit code.
2. `node bin/tarefa.js nova "pagar boleto" --prioridade alta`, depois `node bin/tarefa.js nova "regar planta"`, depois `node bin/tarefa.js listar`.
3. `node bin/tarefa.js prioridade 2 alta`, depois `node bin/tarefa.js listar` de novo.
4. `node bin/tarefa.js prioridade 1 urgente` (deve falhar com `erro: prioridade desconhecida: urgente` e exit 1). Logo em seguida, `cat` do JSON, para mostrar que o arquivo NÃO foi alterado pela tentativa inválida.
5. Compatibilidade com arquivo ANTIGO: grave à mão, noutro arquivo temporário, um JSON no formato anterior a esta atividade — duas tarefas SEM o campo `prioridade`, a primeira `aberta`, a segunda `aberta` com `"depende": 1` — e rode `node bin/tarefa.js listar` sobre ele. `cat` o JSON antes, para o arquivo mostrar de onde a listagem saiu.

No fim, apague as pastas temporárias e confirme com `git status --short` (a saída dele também vai para o arquivo) que nenhum arquivo novo apareceu no repositório.

No seu relato, diga sem enfeite se cada passo saiu como esperado, em especial: se a listagem do passo 2 mostra `!pagar boleto (prioridade alta)` e `regar planta (prioridade media)`; se o passo 5 lista as duas tarefas antigas como `(prioridade media)`, sem `!`, e mantém o `[~]` na tarefa bloqueada.
   - **teste:** O arquivo `teste-final.txt` existe na pasta da atividade e me deixa LER a saída crua dos cinco passos com o exit code de cada um — medição feita por quem pode rodar, conferida por quem não pode.
   - depende de: 6, 7
9. [x] **Documentar as regras que a atividade criou**
   - instrução: Só documentação. NÃO toque em `src/`, `bin/` nem `testar.mjs` — nenhum comportamento muda nesta fase; o que falta é descrever o comportamento que já existe.

1. `README.md`, na seção "Rodar", no parágrafo sobre prioridade que já está lá:
   - diga que TODA tarefa mostra a prioridade na listagem, entre parênteses depois do título, e que o `!` é o destaque a MAIS que só as `alta` recebem. Hoje o texto fala só do `!`, e quem lê não descobre que a linha de uma tarefa comum também mudou;
   - diga que o comando `prioridade` só vale para tarefa **aberta**: numa tarefa já concluída ou cancelada ele recusa com `erro: tarefa já está concluida` e sai 1, do mesmo jeito que `concluir` e `cancelar` já recusam. Isto hoje não está escrito em lugar nenhum, e é a única forma de alguém descobrir a regra sem esbarrar nela.

2. `.IA/architecture/camadas.md`, na seção "Prioridade: valor, padrão e apresentação" que já existe — ajuste e acrescente, sem apagar o que está escrito:
   - o texto atual diz que o padrão não é gravado à força em tarefa antiga, o que é verdade, mas pode ser lido como "o padrão nunca é persistido". Deixe a distinção explícita: `criar` GRAVA `prioridade: 'media'` em toda tarefa nova; o que nunca acontece é reescrever arquivo antigo para pôr o campo. Os dois lados se encontram em `prioridadeDe`, que resolve na leitura;
   - registre que a apresentação tem dois sinais, não um: o sufixo ` (prioridade X)` em todas as linhas e o `!` só nas altas;
   - registre que `priorizar` só aceita tarefa `aberta`, pela mesma razão de `concluir` e `cancelar`: tarefa fechada não se edita. E anote a consequência que já está no código de propósito — uma tarefa alta concluída CONTINUA aparecendo com `!`, porque o destaque é sobre a prioridade, não sobre o estado; ela fica visível, mas não mais corrigível.

3. `.IA/state/backlog.md`, mais uma linha de dívida conhecida, junto da armadilha do parser que já está lá (é a mesma família): `--prioridade` sem valor nenhum (`nova "x" --prioridade`) cria a tarefa como `media` em silêncio e sai 0, porque o helper `opcao` devolve `null` quando não há próximo argumento e o domínio trata `null` como "não declarou". Vale igual para `--prazo` e `--depende` desde antes da prioridade existir — é semântica do `opcao`, não da prioridade, e consertar mexeria nos três comandos.

Português em tudo, texto que explica por quê. Não reescreva as seções existentes: acrescente e ajuste o mínimo.
   - **teste:** Lendo APENAS o `README.md`, eu consigo prever corretamente as duas coisas que hoje ele não conta: como sai a linha de uma tarefa de prioridade media na listagem, e o que acontece ao rodar `prioridade N baixa` numa tarefa já concluída.
   - depende de: 8
10. [x] **Gabarito verde nao imprime erro**
   - instrução: Só `testar.mjs`. NÃO toque em `src/` nem em `bin/`: nenhum comportamento do CLI muda aqui.

Problema: numa execução 100% verde, o gabarito imprime `erro: prioridade desconhecida: urgente` antes de `todos os casos passaram`. É o stderr do subprocesso que o próprio teste dispara de propósito, no caso do CLI com prioridade inválida — o `execFileSync` deixa o stderr do filho vazar para o pai. Não é falha, mas polui a evidência: quem lê depois vê "erro:" numa rodada que passou.

Conserto: no `execFileSync` daquele caso (o que roda `prioridade 1 urgente` dentro de try/catch), capture o stderr do filho em vez de deixá-lo herdar o do pai — acrescente `stdio: ['ignore', 'pipe', 'pipe']` às opções, mantendo o `encoding` e o `env` que já estão lá.

CUIDADO, e isto é o ponto da fase: o caso precisa continuar FALHANDO o comando e sendo pego pelo catch. Silenciar a saída não pode virar silenciar o teste. Depois de mexer, confirme que o caso ainda assere que o processo saiu com código diferente de 0.

Varra o resto do arquivo: se houver outro `execFileSync` que dispare comando que falha de propósito, aplique o mesmo tratamento. Se não houver, diga isso no relato.

Rode `node testar.mjs` e confirme duas coisas: sai 0, e a saída inteira não contém nenhuma linha começando com `erro:`.

Por fim, ACRESCENTE ao fim de `/home/jean/atividades/laboratorio-2026-09-12-prioridade-nas-tarefas/teste-final.txt` uma seção nova `=== passo 6: gabarito apos limpar o ruido ===` com a linha `$ node testar.mjs`, a saída CRUA e completa dessa última execução e o `exit=<código>`. Não apague nada do que já está no arquivo.
   - **teste:** No `teste-final.txt`, a seção do passo 6 mostra a execução do gabarito com `exit=0` e sem nenhuma linha começando com `erro:` — a evidência fica legível sem deixar de ser real.
   - depende de: 8
11. [ ] **Consolidacao: branch e commit**
   - instrução: Consolidação da atividade. NÃO altere código, documentação nem teste nesta fase — se você sentir vontade de "corrigir" qualquer coisa, PARE e relate em vez de mexer. O conteúdo já foi revisado e aprovado; aqui só se empacota.

Situação atual, confirmada por mim: a árvore está na branch `master` com cinco arquivos modificados e não commitados (`README.md`, `bin/tarefa.js`, `src/formatar.js`, `src/tarefas.js`, `testar.mjs`). A branch da atividade NÃO existe ainda.

Passos, nesta ordem:

1. Rode `node testar.mjs` uma última vez, ANTES de qualquer coisa de git. Se não sair 0, PARE tudo, não crie branch, não commite, e relate a falha — commitar suíte vermelha é pior que não commitar.
2. Crie a branch da atividade E mude para ela LEVANDO as modificações pendentes junto: `git checkout -b mikoshi/laboratorio-2026-09-12-prioridade-nas-tarefas`. Como as mudanças estão só na árvore de trabalho, elas vão junto sozinhas. NÃO use `git stash`, NÃO use `git reset`, NÃO commite na `master` em hipótese nenhuma.
3. Confirme com `git branch --show-current` que você está na branch nova, e com `git status --short` que os cinco arquivos continuam lá.
4. Adicione só os cinco arquivos versionados: `git add README.md bin/tarefa.js src/formatar.js src/tarefas.js testar.mjs`. **NUNCA use `git add -f` nem `git add .`**. A pasta `.IA/` é ignorada pelo git neste projeto de propósito — as mudanças que fizemos em `.IA/architecture/camadas.md` e `.IA/state/backlog.md` NÃO entram no commit, e forçar a entrada delas seria violar a decisão do repositório. Se elas aparecerem no `git status`, algo está errado: relate em vez de contornar.
5. Commite com esta mensagem exata, que segue o padrão `tipo: o que mudou` do `.IA/standards/estilo.md`:

       feat: prioridade nas tarefas, com opcao no nova e comando para trocar depois

6. Rode `git log --oneline -3`, `git status --short` e `git show --stat HEAD`, e devolva a saída CRUA dos três no seu relato — é a evidência que eu preciso ler para fechar a atividade.

No relato, diga explicitamente: em que branch o commit ficou, quantos arquivos ele tem, e se sobrou qualquer coisa não commitada.
   - **teste:** `git log --oneline -3` mostra o commit no topo da branch `mikoshi/laboratorio-2026-09-12-prioridade-nas-tarefas`, o `git show --stat HEAD` lista exatamente os cinco arquivos versionados (nenhum de `.IA/`), e o `git status --short` volta limpo.
   - depende de: 9, 10
