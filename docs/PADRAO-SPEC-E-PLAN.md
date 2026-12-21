# Padrão de SPEC.md e PLAN.md para `/exec-spec` e `/exec-plan`

Este é o formato que um SPEC e um PLAN escritos por você precisam ter para a Mikoshi entregar à Arquiteta sem reinterpretação. Os campos são exatamente os que as ferramentas dela recebem (`iniciar_atividade`, `registrar_atividade`, `definir_fases`), então o que você escreve é o que vai para a pasta da atividade na VPS. O que não estiver no padrão vira uma nota no chat dizendo o que faltou, e nada é entregue.

Os dois comandos (G.21, `docs/G21-EXEC-SPEC-E-PLAN.md`):

- `/exec-spec [projeto]` + o SPEC.md (anexo `.md` pelo clipe, ou o texto colado nas linhas abaixo do comando). Com a SPEC neste padrão, dizendo tipo, porte e a prova de cada critério (§1), a plataforma abre a atividade **sem a PO** (a "SPEC de passagem", `src/main/agentes/passagem-da-spec.ts`, ligada pelo arquivo `spec-de-passagem.ligada` na pasta da ponte): em desenvolvimento médio ou grande a sua SPEC vai ao cartão do ok **como você escreveu**, sem ninguém reescrever; nos outros perfis a atividade abre direto com a Arquiteta, que faz SPEC e plano num ok só. SPEC fora do padrão não é recusada: cai na PO, com a lista do que faltou. Depois vem o discovery, o plano e **o gate do plano continua**: você aprova o PLAN dela.
- `/exec-plan [projeto]` + o PLAN.md (que carrega a SPEC dentro). A Arquiteta cria a atividade, grava a SPEC e as fases exatamente como você escreveu, e **o gate já nasce aprovado**: ela vai direto para a execução. A partir daí a metodologia segue igual: review por fase quando pedido, review final, conclusão, backlog.

Nos dois, o projeto é obrigatório. Se você não escrever o apelido, a Mikoshi usa o assunto em foco (quando é um projeto), a única atividade viva ou o único projeto remoto. Sem como inferir, ela pede.

## 1. SPEC.md

```md
# Título curto da atividade

## Objetivo
O que se busca e por quê — o resultado, não o como. Duas a cinco frases.

## O pedido
A frase original, do seu jeito. Uma linha.

## Escopo
### Dentro
- o que entra, um item por linha
### Fora
- o que NÃO entra, mesmo que pareça perto

## Decisões já tomadas
- cada decisão que a Arquiteta não deve reabrir, com o motivo em meia frase

## Como saber que ficou certo
- C1: quando <evento/condição>, <o que deve acontecer> (prova: tela)
- C2: quando <evento/condição>, <o que deve acontecer> (prova: api)
- C3: quando <evento/condição>, <o que deve acontecer> (prova: codigo)

## Experiência
Fluxo:
1. <o que a pessoa faz>
2. <o que ela faz em seguida e o que vê>
O que ela lê: "<rótulo>"; "<mensagem>"; "<estado vazio>"
O que muda em cada tela:
- <tela>: <o que muda>
Cenários:
- C1: quando <quem faz o quê>, então <o que ela vê>
- C2: quando <quem faz o quê>, então <o que ela vê>

## Perguntas para a Arquiteta (opcional)
- <o como que a SPEC deixa para a Arquiteta decidir, uma pergunta por linha>

## Contrato (opcional)
muda: <sim | não>
o que: <a rota, o campo ou o formato que outro repositório consome>

## Ambiente
tipo: <investigacao | verificacao | documentacao | desenvolvimento>
porte: <pequeno | medio | grande>
ambiente: <nome do ambiente da .IA, se houver>
branch: <nome, se quiser fixar>
```

Regras:

- **O título é a primeira linha `# `.** Vira o nome da atividade e o slug da pasta. Curto e concreto: "Esconder tarefas concluídas por padrão", não "Ajustes na listagem".
- **`## Objetivo` é obrigatório** e é o que `iniciar_atividade` recebe como `objetivo`. O resto do arquivo vai inteiro para o `SPEC.md` da atividade, como você escreveu.
- **`## Como saber que ficou certo` é obrigatório, e é uma LISTA NUMERADA de critérios testáveis** (G.28 §3 E5) — um por linha, cada um com identificador `C1`, `C2`… no início, na forma EARS simplificada **"quando X, Y deve acontecer"**: `- C1: quando o campo vier vazio, o formulário deve recusar com a mensagem "obrigatório"`. Um critério não é "o formulário valida direito" (não dá para testar); é "quando X, Y" (dá). Uma SPEC aprovada não tem pergunta em aberto: se você ainda não sabe dizer o critério em forma testável, ela não está pronta para `/exec-spec`. **Compatibilidade:** uma SPEC escrita antes desta mudança, com bullets soltos sem `Cn`, continua válida — a Mikoshi numera por posição (o primeiro bullet vira `C1`, o segundo `C2`…) — mas prefira o formato novo em toda SPEC nova.
- **Todo critério termina dizendo por onde se prova: `(prova: tela)`, `(prova: api)` ou `(prova: codigo)`.** É por onde alguém que não leu o código provaria que ficou certo: `tela` é usando a tela, `api` é chamando a API, `codigo` é o que só se confere por teste, diff ou leitura do documento (fica com o review final). Critério de tela ou de API vai para a QA; critério de regressão ("continua funcionando") é sempre `codigo`, porque é da suíte. Não deixe para a plataforma deduzir: sem a marca ela decide pelo texto, e uma palavra como "lista", "campo" ou "mostra" num critério de código ou de documento derruba a passagem (medido em 21/11: 27 de 28 SPECs reais caíram na PO por isso).
- **`## Experiência` é obrigatória quando algum critério se prova por tela ou API**, na SPEC que você traz e na que a PO da Mikoshi escreve (G.29 melhorias por agente, §1; `aprovar_spec` exige e recusa dizendo o que falta), e dispensada quando todos são `codigo`. Os quatro rótulos, com estes nomes: `Fluxo:` com pelo menos dois passos numerados, `O que ela lê:` com os textos entre aspas (rótulos, mensagens de erro, estados vazios), `O que muda em cada tela:` e `Cenários:` com um `Cn: quando <quem faz o quê>, então <o que ela vê>` para cada critério de tela ou API (com "quando" e "então"). É o que a QA prova depois. Com ela, o critério pode ficar na língua do usuário ("quando a Maria arquiva a tarefa, ela some da lista"); o detalhe técnico (código de saída, o que foi gravado, arquivo, função) fica para o plano como prova.
- **`## Ambiente` traz `tipo` e `porte`**, uma chave por linha. São eles que decidem o caminho da atividade, e sem os dois quem escolhe é a PO, como antes. Tipo: `investigacao`, `verificacao`, `documentacao` ou `desenvolvimento` (o que muda código). Porte: `pequeno` é um ou dois arquivos sem decisão de desenho (até 2 fases de código); `medio` é trabalho de verdade (até 3); `grande` atravessa o sistema (até 5). Só `desenvolvimento` de porte `medio` ou `grande` tem SPEC no cartão; os outros perfis abrem direto com a Arquiteta, e para eles bastam título, objetivo, tipo e porte. `ambiente` e `branch` continuam opcionais.
- **Tamanhos que a plataforma confere** (os mesmos de `escrever_spec`, com 10% de folga): objetivo até 800 caracteres; "O pedido" mais o contexto até 1.500; cada item de Dentro, Fora e Decisões até 400; cada critério e cada cenário até 400; no máximo 15 critérios; a Experiência inteira até 2.000. `Dentro` tem pelo menos um item.
- **Só as seções deste padrão, com o título exato.** Além das do molde vale `## Contexto` (o que a Arquiteta precisa saber e não é pedido nem decisão). `## Contrato` é para projeto de vários repositórios: diz se a atividade muda algo que outro repositório consome. O título aceita no fim só `(opcional)` ou `(obrigatória)`; outro texto entre parênteses, um título `##` com outro nome ou texto solto fora de seção derrubam a passagem.
- **`## Perguntas para a Arquiteta` é opcional** e é outra coisa que "Perguntas em aberto": são decisões de COMO (estrutura de dados, arquivo, função) que a SPEC deixa para a Arquiteta em vez de decidir — a PO decide o que o usuário vê e faz, nunca como o sistema guarda ou calcula. Vira `perguntasParaArquiteta` no `spec.json`.
- **`## Decisões do time que valem aqui` é a SPEC que a PO escreve, quando a atividade tem card** (21/12): são as decisões que o time registrou nos comentários do card do Azure e que valem para esta atividade. Na abertura a plataforma entrega à PO o card e a lista das decisões; ela cita as que valem em `decisoesDoTime` de `escrever_spec`, até 12 itens `{ origem, texto }` (origem até 160 caracteres, texto até 400), uma linha por item no `SPEC.md` (`- <origem> <texto>`). A origem é copiada como a abertura a lista: `(decisão de <nome>, card <número>, DD/MM/AAAA)`. Nenhuma vale? UM item com `origem: "nenhuma"` e, em `texto`, por que nenhuma decisão do card se aplica a esta atividade. Vira `decisoesDoTime` no `spec.json`, aparece no cartão do ok da SPEC e é o que o review final confere contra o diff. A SPEC de passagem (`/exec-spec`, sem PO) não tem a seção (o parser a recusa): as decisões do time que você quiser fazer valer vão em `## Decisões já tomadas`, com a origem na linha.
- Sem seção "Perguntas em aberto". Se existir, a Mikoshi recusa e diz por quê.
- Prosa em português, direta. A Arquiteta lê isso como contrato: o que estiver em "Decisões já tomadas" ela não reabre; o que estiver em "Fora" ela não faz.

## 2. PLAN.md

O PLAN carrega a SPEC dentro (as mesmas seções acima, sob `## SPEC`) e depois as fases.

```md
# Título curto da atividade

## SPEC
### Objetivo
…
### O pedido
…
### Escopo
#### Dentro
- …
#### Fora
- …
### Decisões já tomadas
- …
### Como saber que ficou certo
- C1: quando …, …
- C2: quando …, …

## Fases

1. **Nome curto da fase**
   - instrução: o QUE fazer e COMO entregar, completo o bastante para o executor não precisar perguntar. Pode ter várias linhas; arquivos e comandos com crase.
   - teste: COMO saber que esta fase passou — o comando ou a observação concreta, e o que na saída significa passou versus falhou.
   - depende de: nada
   - atende: nada (fase de infraestrutura — diga o porquê na própria instrução)

2. **Outra fase**
   - instrução: …
   - teste: …
   - depende de: 1
   - atende: C1, C2

## Teste final
Como saber que a ATIVIDADE INTEIRA terminou — a verificação de ponta a ponta, não a soma dos testes das fases. Pode listar os critérios (C1, C2…) e o resultado esperado de cada um.

## Critérios de aceite
O que você está aprovando: o que precisa ser verdade para a atividade valer como entregue, e o que você vai cobrar depois.
```

Regras (as mesmas que a Arquiteta segue no item 2 da metodologia):

- **Toda fase tem QUATRO campos**: `instrução`, `teste`, `depende de`, `atende`. Nenhum é opcional. `instrução` e `teste` com pelo menos dez caracteres cada.
- **A fase é atômica.** Escreva o critério de "passou" da fase: se ele precisa de um "e" ("o domínio aceita o campo E o CLI mostra"), são duas fases. Mas a fase é o que um teste prova: domínio, porta e apresentação do MESMO comando ficam numa fase quando um único teste os cobre; camadas viram fases separadas só quando cada uma tem teste e entrega própria. **Teto de fases de código por porte: pequeno 2, médio 3, grande 5.** Acima disso a ferramenta da Arquiteta recusa o plano (`TETO_DE_FASES_DE_CODIGO_POR_PORTE`, desde 30/10; o limite antigo de 3, 6 e 10 fases no total virou só aviso de atividade antiga). Fase de ambiente (a publicação), de documentação, de medição e a que só mexe em comentário não contam. Uma fase é uma entrega testável por repositório, não uma camada: gateway, rota e repositório da mesma busca são UMA fase.
- **Fase que não muda nada observável não é fase.** "Li o código" é discovery, não fase.
- **`depende de`** recebe números de fases anteriores separados por vírgula, ou `nada`. Lista vazia significa "pode rodar em paralelo com as outras sem dependência", e isso é verificável: duas fases que mexem no mesmo arquivo NUNCA são independentes. Na dúvida, declare a dependência. Uma fase só pode depender de fases com número menor.
- **`atende` recebe os `Cn` da "## Como saber que ficou certo" que esta fase deixa observável** (G.28 §3 E5), separados por vírgula — ex.: `atende: C1, C3` — ou `nada`. `nada` é só para fase de infraestrutura (discovery que virou fase por engano não é isto — é a atomicidade do item 2 que resolve aquilo; `nada` aqui é a fase que prepara o terreno mas ainda não deixa nenhum critério verificável sozinha), e o motivo vai na própria `instrução`, não aqui. **Todo `Cn` da SPEC precisa ser citado por pelo menos uma fase**, e uma fase que não atende nada e não é justificadamente infraestrutura é sinal de plano mal cortado.
- **A fase que existe por causa de uma decisão do time cita a origem** (21/12): quando a SPEC traz `## Decisões do time que valem aqui`, a fase que só existe para cumprir uma delas diz, na `instrução`, a origem como está na SPEC (`(decisão de <nome>, card <número>, DD/MM/AAAA)`). É o que deixa o Jean, o techlead e o revisor ligarem a fase à decisão. A plataforma não confere esta citação; o review final confere o diff contra cada decisão da SPEC.
- **`instrução` até 800 caracteres, `teste` até 300, no PLAN que você traz.** É o que a Mikoshi confere no `/exec-plan`, sem folga, e é o mesmo teto das fases acrescentadas depois do plano aprovado (`acrescentar_fase`, G.25 §8). O plano que a própria Arquiteta escreve (`definir_fases`) não tem esse teto: uma instrução dela com mais de 800 caracteres não está fora do padrão. O motivo do teto: a instrução é para a máquina executar, não para o Jean ler, e longa demais vira ruído em vez de comando. O que não couber vai para a `## SPEC` (decisão já tomada, contexto) ou vira outra fase.
- **O `teste` da fase é o que o EXECUTOR roda e relata na evidência** — comando de teste do projeto, `git diff --stat`, um `grep`. Um teste à mão (arquivo temporário, sequência de comandos do CLI) é válido, mas é o executor que o roda: escreva-o de modo que o executor entregue a saída, porque a Arquiteta só consegue rodar UM comando de leitura ou o comando de teste por vez (`observar_projeto` recusa `;`, `&&`, `|` e `bash -c`) — ela lê a evidência, não repete o teste.
- **Fase que muda a saída de algo já testado diz o que fazer com os casos existentes.** Antes de prescrever uma mudança em função com testes (`linha()`, `lista()`, um formato de saída), olhe as fixtures da suíte: um caso antigo com valor fixo (uma data de exemplo, um título) pode passar a falhar pela mudança nova, e o executor não sabe se deve ajustar o caso ou se achou um defeito. A instrução diz: "os casos existentes de X que usarem Y passam a usar Z" — ou "nenhum caso existente muda", quando você conferiu.
- **Campos opcionais da fase e do plano (16/11, atividade da Api por base)**, todos compatíveis: um plano sem eles continua valendo.
  - **`atravessa`** (por fase, `true`/`false`): `true` quando a fase muda a entrada de todas as rotas ou de todo o sistema — middleware global ou de grupo inteiro, prefixo de rota, bootstrap, autenticação/sessão de todos os pedidos, conexão de banco de todos os pedidos. Instrução que fala em middleware, "todas as rotas", "toda rota", `bootstrap/app` ou "prefixo de rota", sem `atravessa` (nem `true` nem `false`), é recusada. Com `true`, o plano traz **`testes_antigos`** (`{ quantos, comando }`: quantos testes antigos passam por essa entrada e o comando de contagem) e uma fase PRÓPRIA logo depois, com **`migra_testes_antigos: true`** e `depende de` a que atravessa, que migra os testes antigos por um apoio central (um helper único, em vez de editar arquivo por arquivo); quem depende da fase que atravessa espera também a migração. Contagem zero dispensa a fase. O cartão do plano mostra "Testes antigos afetados: ~N (fase X migra)".
  - **`sem_prova_executada`** (no plano, `[{ criterio, porque }]`): o critério de `provaPor` `codigo` que não tem como ser EXECUTADO na máquina da plataforma (ex.: depende de ferramenta que não existe ali). Critério de código atendido só por fase cujo `teste` apenas lê (`grep`, `git status`, `cat`…) é recusado, a não ser que seja declarado aqui. O cartão do plano e o de merge mostram a lista ao Jean (fornecer o meio, tirar o critério ou aceitar por leitura). Só vale com PO (sem `provaPor` nenhum critério é de código).
- **`## Teste final` e `## Critérios de aceite` são obrigatórios** e não aceitam "a definir", "a combinar" ou equivalentes. São exatamente os campos `teste_final` e `criterios_aceite` de `definir_fases`.
- **Modelo por fase não se escreve aqui.** Quem escolhe o modelo do executor é a Arquiteta, pelo item 8 da metodologia. Se quiser forçar, diga em "Decisões já tomadas" ("fase 3 com opus, porque…") e ela respeita.
- **Review por fase** também não se escreve: é decisão dela, pelo tamanho da fase. O review final é obrigatório e vem sozinho.

## 3. O que a Mikoshi confere antes de entregar

- SPEC: `# título` presente; `## Objetivo` com texto; `## Como saber que ficou certo` com texto, em lista — cada item numerado `C1`, `C2`… (uma SPEC anterior a este padrão, sem identificador, continua válida: os critérios saem numerados por posição); nenhuma seção de perguntas em aberto.
- SPEC da PO, no `aprovar_spec` (21/12): quando a abertura gravou `card/<N>.decisoes.json` e ele tem ao menos uma decisão de regra ou escopo, com peso de decisão, que não está `sem-efeito` nem `substituida`, a SPEC tem de trazer `decisoesDoTime` com ao menos um item (as que valem, ou UM item de origem `nenhuma` com o motivo em `texto`). Sem isso a plataforma recusa, listando até 8 das decisões, antes de acordar o Jean. Sem o arquivo (atividade sem card, card que não pôde ser lido, SPEC de passagem) não há essa conferência.
- PLAN: tudo da SPEC (sob `## SPEC`); pelo menos uma fase; toda fase com os quatro campos, `atende` incluso; `instrução` até 800 caracteres e `teste` até 300 (só no PLAN trazido; o plano que a Arquiteta escreve não tem esse teto); `depende de` só com números de fases anteriores ou `nada`; **todo critério `Cn` da SPEC atendido por ao menos uma fase, e toda fase atendendo a pelo menos um critério** (ou `nada`, só para fase de infraestrutura); `## Teste final` e `## Critérios de aceite` preenchidos e sem marcador de indefinição. Um PLAN escrito antes desta mudança, sem `atende` em nenhuma fase, recusa com UMA nota só, pedindo o formato novo — não uma por fase.
- SPEC de passagem (o `/exec-spec` que abre sem a PO): além do acima, `tipo` e `porte` válidos no `## Ambiente`. Em desenvolvimento médio ou grande, também: a prova de cada critério (`tela`, `api` ou `codigo`), a Experiência completa quando há critério de tela ou API, os tamanhos do §1 e nenhuma seção fora do padrão. O que não bater vai para a PO como lista, e ela corrige só o que a lista aponta.
- Projeto conhecido (explícito ou inferido) e remoto.

O que falhar vira uma nota no chat com a lista do que faltou. Nada é entregue pela metade.

## 4. Exemplos curtos

Uma `SPEC.md` que abre sem a PO (desenvolvimento médio, com critério de tela, de API e de código):

```md
# Arquivar tarefa pela lista

## Objetivo
Deixar a pessoa arquivar uma tarefa direto da lista, sem abrir o detalhe, para limpar a lista em um clique. Hoje só dá para arquivar dentro do detalhe, e a lista fica cheia de tarefa encerrada.

## O pedido
"Quero arquivar a tarefa direto na lista."

## Escopo
### Dentro
- botão "Arquivar" em cada linha da lista de tarefas
- a rota que arquiva passa a aceitar o pedido vindo da lista
### Fora
- desarquivar pela lista

## Decisões já tomadas
- arquivar não pede confirmação: dá para desfazer no detalhe

## Como saber que ficou certo
- C1: quando a pessoa clica em "Arquivar" numa linha, a tarefa deve sumir da lista (prova: tela)
- C2: quando a tarefa já está arquivada, a rota deve responder 409 sem mudar nada (prova: api)
- C3: quando a suíte roda, os testes antigos da lista devem continuar passando (prova: codigo)

## Experiência
Fluxo:
1. A pessoa abre a lista de tarefas.
2. Clica em "Arquivar" na linha da tarefa.
3. A linha some e aparece o aviso.
O que ela lê: "Arquivar"; "Tarefa arquivada"
O que muda em cada tela:
- Lista de tarefas: cada linha ganha o botão "Arquivar"
Cenários:
- C1: quando a Maria clica em "Arquivar" na linha da tarefa, então a linha some e ela vê "Tarefa arquivada"
- C2: quando o sistema recebe o pedido de arquivar uma tarefa já arquivada, então responde 409 e a lista não muda

## Ambiente
tipo: desenvolvimento
porte: medio
```

Um `PLAN.md` mínimo e válido, para um projeto de linha de comando:

```md
# Aviso de tarefas escondidas no listar

## SPEC
### Objetivo
Fazer `listar` avisar quantas tarefas fechadas ficaram de fora quando o padrão esconde as fechadas, para nada desaparecer calado.
### O pedido
"Quando o listar esconder as concluídas, quero saber quantas escondeu."
### Escopo
#### Dentro
- uma linha de aviso ao fim da listagem padrão
#### Fora
- mudar o filtro `--estado`
### Decisões já tomadas
- o aviso mora na camada de formatação, nunca em `bin/`
### Como saber que ficou certo
- C1: quando o padrão esconder tarefas concluídas, `listar` deve imprimir a linha "N tarefas fechadas escondidas — use --todas para ver." ao final
- C2: quando `--estado` for usado explicitamente, `listar` não deve imprimir a linha de aviso

## Fases

1. **listaPadrao() em formatar.js**
   - instrução: acrescente a `src/formatar.js` uma função exportada `listaPadrao(exibidas, todas)` que delega a `lista()` e, quando `todas.length > exibidas.length`, acrescenta a linha de aviso no singular ou plural. Não altere `lista()`. Cubra com cinco casos em `testar.mjs`.
   - teste: `node testar.mjs` sai 0 e os cinco casos novos passam; `git diff` mostra `lista()` intacta.
   - depende de: nada
   - atende: nada (a função ainda não está ligada ao CLI — nenhum critério fica observável sozinha; quem liga é a fase 2)

2. **listar usa listaPadrao**
   - instrução: em `bin/tarefa.js`, no `case 'listar'` sem `--estado`, imprima `listaPadrao(filtrar(tarefas, 'aberta'), tarefas)`. Com `--estado`, nada muda.
   - teste: caso de CLI em `testar.mjs` com uma aberta e duas fechadas: a saída contém o título da aberta e a linha "2 tarefas fechadas escondidas".
   - depende de: 1
   - atende: C1, C2

## Teste final
`node testar.mjs` verde, e à mão: `listar` num arquivo com uma aberta e duas fechadas mostra uma linha e o aviso (C1); `listar --estado concluida` não mostra aviso (C2).

## Critérios de aceite
Nenhuma tarefa some sem aviso na listagem padrão; o filtro explícito continua sem aviso; `lista()` não foi alterada.
```
