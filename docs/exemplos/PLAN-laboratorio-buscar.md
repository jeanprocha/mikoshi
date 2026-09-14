# Buscar tarefa pelo título

## SPEC
### Objetivo
Permitir achar uma tarefa pelo texto do título com `buscar <texto>`, sem depender da numeração nem de rolar a lista, para que uma lista longa continue usável e o número real da tarefa apareça junto do resultado.
### O pedido
"Quero digitar um pedaço do nome e ela me mostrar a tarefa com o número certo."
### Escopo
#### Dentro
- função de domínio `buscar(tarefas, termo)` em `src/tarefas.js`
- comando `buscar <texto>` em `bin/tarefa.js`, com a linha de uso atualizada
- casos novos em `testar.mjs`, do domínio e do CLI
- um parágrafo no `README.md`
#### Fora
- busca em outros campos (prazo, motivo, prioridade)
- expressão regular ou curinga; o termo é texto literal
- qualquer mudança em `listar`, `lista()`, `listaPadrao()` ou na numeração
### Decisões já tomadas
- a busca é só no título, sem diferenciar maiúsculas nem acentos (normalizar com `NFD` e remover os diacríticos dos dois lados), porque é assim que se lembra de uma tarefa
- a busca inclui tarefas fechadas e não imprime aviso de escondidas: o filtro é pedido explícito, mesma regra de `listar --estado`
- a lista de resultado é impressa com `lista(encontradas, tarefas)`, para o número ser a posição real na lista completa, igual aos outros filtros
- termo vazio (sem argumento ou só espaços) é erro de uso: `erro: uso: tarefa buscar <texto>` e código 1
- nenhum resultado imprime `nenhuma tarefa com "<termo>".` e sai 0, porque não achar não é falha
- `buscar()` devolve um array novo com as MESMAS referências das tarefas (filter, nunca clonar), porque a numeração depende da identidade
- nenhuma dependência nova no `package.json`
### Como saber que ficou certo
- C1: quando o termo (sem diferenciar maiúsculas nem acentos) bater no título de uma tarefa aberta, `buscar` deve imprimir só a linha dela, com o número real da lista completa
- C2: quando o termo bater em tarefa fechada, `buscar` deve imprimir a linha com `[x]`, sem o aviso de escondidas
- C3: quando nenhuma tarefa bater, `buscar` deve imprimir `nenhuma tarefa com "<termo>".` e sair 0
- C4: quando `buscar` for chamado sem texto (ou só espaços), deve sair 1 imprimindo `erro: uso: tarefa buscar <texto>` no stderr

## Fases

1. **buscar() em tarefas.js**
   - instrução: em `src/tarefas.js`, exporte `buscar(tarefas, termo)`: normalize o termo e cada título com `String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()`; termo normalizado vazio lança `uso: tarefa buscar <texto>`; devolva `tarefas.filter(...)` dos títulos que incluem o termo. Não altere função existente. Em `testar.mjs`, importe `buscar` e acrescente na seção de domínio sete casos: ignora maiúsculas; ignora acento nos dois lados ("pao" acha "Comprar pão", "PÃO" acha "comprar pao"); acha concluída; devolve as mesmas referências (`resultado[0] === tarefas[i]`); sem resultado devolve `[]`; termo só com espaços lança; o array original não muda.
   - teste: `node testar.mjs` termina com `todos os casos passaram` e sai 0; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`; `git diff src/tarefas.js` só acrescenta linhas.
   - depende de: nada
   - atende: nada (função de domínio ainda não ligada ao CLI — nenhum critério fica observável sozinha; quem liga é a fase 2)

2. **comando buscar em tarefa.js**
   - instrução: em `bin/tarefa.js`, importe `buscar` e acrescente `case 'buscar'`: `termo = args.join(' ')`; `encontradas = buscar(tarefas, termo)` (o erro de uso sobe do domínio); sem resultado imprima `nenhuma tarefa com "${termo.trim()}".`; senão `lista(encontradas, tarefas)`; `return 0` nos dois. Na linha de uso do `default`, inclua `buscar` depois de `listar`. Em `testar.mjs`, seção de CLI, quatro casos com arquivo temporário no molde dos existentes, com "Comprar pão" aberta, "Pagar boleto" concluída e "Ligar para a mãe" aberta: (a) `buscar PÃO` sai 0, saída contém `Comprar pão` e ` 1.`, sem `boleto` nem `escondida`; (b) `buscar boleto` sai 0 com `[x]` e ` 2.`; (c) `buscar xyz` sai 0 e imprime só `nenhuma tarefa com "xyz".`; (d) `buscar` sem argumento sai 1 com `uso: tarefa buscar` no stderr.
   - teste: `node testar.mjs` sai 0 com os quatro casos novos passando; à mão, num arquivo temporário com as três tarefas, `TAREFAS_ARQUIVO=<arquivo> node bin/tarefa.js buscar mae` imprime a linha 3 com o número real.
   - depende de: 1
   - atende: C1, C2, C3, C4

3. **README documenta buscar**
   - instrução: em `README.md`, acrescente `node bin/tarefa.js buscar pão` à lista de "Rodar", logo depois de `listar --estado concluida`, e um parágrafo curto no tom dos existentes: `buscar <texto>` procura no título sem diferenciar maiúsculas nem acentos, mostra fechadas também e sem aviso, com o número real de cada tarefa; sem resultado, avisa `nenhuma tarefa com "…"` e sai 0; sem texto, é erro de uso. Nada mais muda no arquivo.
   - teste: `grep -c "buscar" README.md` devolve pelo menos 2; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 2
   - atende: nada (documentação — não muda comportamento observável, só descreve o que a fase 2 já entregou)

## Teste final
`node testar.mjs` verde. À mão, num arquivo temporário com "Comprar pão" (aberta), "Pagar boleto" (concluída) e "Ligar para a mãe" (aberta): `buscar PÃO` mostra só a linha 1 (C1); `buscar boleto` mostra a linha 2 com `[x]` e nenhum aviso de escondidas (C2); `buscar mae` mostra a linha 3 (C1); `buscar xyz` imprime `nenhuma tarefa com "xyz".` e sai 0 (C3); `buscar` sozinho imprime `erro: uso: tarefa buscar <texto>` e sai 1 (C4); `listar` continua igual ao de antes.

## Critérios de aceite
Achar pelo título funciona pelo domínio e pelo CLI, ignorando maiúsculas e acentos; o número impresso é a posição real; fechadas aparecem sem aviso; termo vazio é erro de uso e nenhum resultado não é erro; `listar`, `lista()`, `listaPadrao()` e a numeração não mudaram; a suíte está verde; o README documenta o comando; nenhuma dependência nova.
