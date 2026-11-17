# Padrão de SPEC.md e PLAN.md para `/exec-spec` e `/exec-plan`

Este é o formato que um SPEC e um PLAN escritos por você precisam ter para a Mikoshi entregar à Arquiteta sem reinterpretação. Os campos são exatamente os que as ferramentas dela recebem (`iniciar_atividade`, `registrar_atividade`, `definir_fases`), então o que você escreve é o que vai para a pasta da atividade na VPS. O que não estiver no padrão vira uma nota no chat dizendo o que faltou, e nada é entregue.

Os dois comandos (G.21, `docs/G21-EXEC-SPEC-E-PLAN.md`):

- `/exec-spec [projeto]` + o SPEC.md (anexo `.md` pelo clipe, ou o texto colado nas linhas abaixo do comando). A Arquiteta cria a atividade com a sua SPEC como está, **não interroga nem reescreve**, faz o discovery, monta o plano e **o gate do plano continua**: você aprova o PLAN dela.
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
- C1: quando <evento/condição>, <o que deve acontecer>
- C2: quando <evento/condição>, <o que deve acontecer>

## Experiência (opcional)
Fluxo: 1. <o que a pessoa faz> 2. <o que ela faz em seguida> 3. <o que ela vê>
O que ela lê: "<rótulo>", "<mensagem>", "<estado vazio>"
O que muda em cada tela: <tela> — <o que muda>
Cenários: C1: quando <quem faz o quê>, então <o que ela vê>.

## Perguntas para a Arquiteta (opcional)
- <o como que a SPEC deixa para a Arquiteta decidir, uma pergunta por linha>

## Ambiente (opcional)
ambiente: <nome do ambiente da .IA, se houver>
branch: <nome, se quiser fixar>
```

Regras:

- **O título é a primeira linha `# `.** Vira o nome da atividade e o slug da pasta. Curto e concreto: "Esconder tarefas concluídas por padrão", não "Ajustes na listagem".
- **`## Objetivo` é obrigatório** e é o que `iniciar_atividade` recebe como `objetivo`. O resto do arquivo vai inteiro para o `SPEC.md` da atividade, como você escreveu.
- **`## Como saber que ficou certo` é obrigatório, e é uma LISTA NUMERADA de critérios testáveis** (G.28 §3 E5) — um por linha, cada um com identificador `C1`, `C2`… no início, na forma EARS simplificada **"quando X, Y deve acontecer"**: `- C1: quando o campo vier vazio, o formulário deve recusar com a mensagem "obrigatório"`. Um critério não é "o formulário valida direito" (não dá para testar); é "quando X, Y" (dá). Uma SPEC aprovada não tem pergunta em aberto: se você ainda não sabe dizer o critério em forma testável, ela não está pronta para `/exec-spec`. **Compatibilidade:** uma SPEC escrita antes desta mudança, com bullets soltos sem `Cn`, continua válida — a Mikoshi numera por posição (o primeiro bullet vira `C1`, o segundo `C2`…) — mas prefira o formato novo em toda SPEC nova.
- **`## Experiência` é opcional** na SPEC que você traz, e é **obrigatória na que a PO da Mikoshi escreve** quando algum critério se prova por tela ou API (G.29 melhorias por agente, §1; `aprovar_spec` exige e recusa dizendo o que falta): o fluxo do usuário passo a passo (lista numerada), os textos que ele lê entre aspas (rótulos, mensagens de erro, estados vazios), o que muda em cada tela e um cenário "quando … então …" por critério de tela ou API. É o que a QA prova depois. Com ela, o critério pode ficar na língua do usuário ("quando a Maria arquiva a tarefa, ela some da lista"); o detalhe técnico (código de saída, o que foi gravado, arquivo, função) fica para o plano como prova.
- **`## Perguntas para a Arquiteta` é opcional** e é outra coisa que "Perguntas em aberto": são decisões de COMO (estrutura de dados, arquivo, função) que a SPEC deixa para a Arquiteta em vez de decidir — a PO decide o que o usuário vê e faz, nunca como o sistema guarda ou calcula. Vira `perguntasParaArquiteta` no `spec.json`.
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
- **A fase é atômica.** Escreva o critério de "passou" da fase: se ele precisa de um "e" ("o domínio aceita o campo E o CLI mostra"), são duas fases. Mas a fase é o que um teste prova: domínio, porta e apresentação do MESMO comando ficam numa fase quando um único teste os cobre; camadas viram fases separadas só quando cada uma tem teste e entrega própria. Limites por porte: pequeno até 3 fases, médio até 6, grande até 10 (G.29, 27/10).
- **Fase que não muda nada observável não é fase.** "Li o código" é discovery, não fase.
- **`depende de`** recebe números de fases anteriores separados por vírgula, ou `nada`. Lista vazia significa "pode rodar em paralelo com as outras sem dependência", e isso é verificável: duas fases que mexem no mesmo arquivo NUNCA são independentes. Na dúvida, declare a dependência. Uma fase só pode depender de fases com número menor.
- **`atende` recebe os `Cn` da "## Como saber que ficou certo" que esta fase deixa observável** (G.28 §3 E5), separados por vírgula — ex.: `atende: C1, C3` — ou `nada`. `nada` é só para fase de infraestrutura (discovery que virou fase por engano não é isto — é a atomicidade do item 2 que resolve aquilo; `nada` aqui é a fase que prepara o terreno mas ainda não deixa nenhum critério verificável sozinha), e o motivo vai na própria `instrução`, não aqui. **Todo `Cn` da SPEC precisa ser citado por pelo menos uma fase**, e uma fase que não atende nada e não é justificadamente infraestrutura é sinal de plano mal cortado.
- **`instrução` até 800 caracteres, `teste` até 300.** São os mesmos limites que a ferramenta da Arquiteta aplica (G.25 §8): ela escreve para a máquina executar, não para o Jean ler, e uma instrução longa demais vira ruído em vez de comando. O que não couber vai para a `## SPEC` (decisão já tomada, contexto) ou vira outra fase.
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
- PLAN: tudo da SPEC (sob `## SPEC`); pelo menos uma fase; toda fase com os quatro campos, `atende` incluso; `instrução` até 800 caracteres e `teste` até 300 (o limite da Arquiteta, G.25 §8); `depende de` só com números de fases anteriores ou `nada`; **todo critério `Cn` da SPEC atendido por ao menos uma fase, e toda fase atendendo a pelo menos um critério** (ou `nada`, só para fase de infraestrutura); `## Teste final` e `## Critérios de aceite` preenchidos e sem marcador de indefinição. Um PLAN escrito antes desta mudança, sem `atende` em nenhuma fase, recusa com UMA nota só, pedindo o formato novo — não uma por fase.
- Projeto conhecido (explícito ou inferido) e remoto.

O que falhar vira uma nota no chat com a lista do que faltou. Nada é entregue pela metade.

## 4. Exemplo curto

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
