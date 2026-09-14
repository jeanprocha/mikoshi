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
- critérios de aceite: o que precisa ser verdade para você cobrar depois
- o teste de ponta a ponta que confirma o objetivo

## Ambiente (opcional)
ambiente: <nome do ambiente da .IA, se houver>
branch: <nome, se quiser fixar>
```

Regras:

- **O título é a primeira linha `# `.** Vira o nome da atividade e o slug da pasta. Curto e concreto: "Esconder tarefas concluídas por padrão", não "Ajustes na listagem".
- **`## Objetivo` é obrigatório** e é o que `iniciar_atividade` recebe como `objetivo`. O resto do arquivo vai inteiro para o `SPEC.md` da atividade, como você escreveu.
- **`## Como saber que ficou certo` é obrigatório.** Uma SPEC aprovada não tem pergunta em aberto: se você ainda não sabe dizer como cobrar, ela não está pronta para `/exec-spec`.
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
- …

## Fases

1. **Nome curto da fase**
   - instrução: o QUE fazer e COMO entregar, completo o bastante para o executor não precisar perguntar. Pode ter várias linhas; arquivos e comandos com crase.
   - teste: COMO saber que esta fase passou — o comando ou a observação concreta, e o que na saída significa passou versus falhou.
   - depende de: nada

2. **Outra fase**
   - instrução: …
   - teste: …
   - depende de: 1

## Teste final
Como saber que a ATIVIDADE INTEIRA terminou — a verificação de ponta a ponta, não a soma dos testes das fases.

## Critérios de aceite
O que você está aprovando: o que precisa ser verdade para a atividade valer como entregue, e o que você vai cobrar depois.
```

Regras (as mesmas que a Arquiteta segue no item 2 da metodologia):

- **Toda fase tem os três campos**: `instrução`, `teste`, `depende de`. Nenhum é opcional. `instrução` e `teste` com pelo menos dez caracteres cada.
- **A fase é atômica.** Escreva o critério de "passou" da fase: se ele precisa de um "e" ("o domínio aceita o campo E o CLI mostra"), são duas fases. Uma mudança que atravessa quatro camadas são quatro fases; uma mudança de uma linha continua sendo uma fase só.
- **Fase que não muda nada observável não é fase.** "Li o código" é discovery, não fase.
- **`depende de`** recebe números de fases anteriores separados por vírgula, ou `nada`. Lista vazia significa "pode rodar em paralelo com as outras sem dependência", e isso é verificável: duas fases que mexem no mesmo arquivo NUNCA são independentes. Na dúvida, declare a dependência. Uma fase só pode depender de fases com número menor.
- **`instrução` até 800 caracteres, `teste` até 300.** São os mesmos limites que a ferramenta da Arquiteta aplica (G.25 §8): ela escreve para a máquina executar, não para o Jean ler, e uma instrução longa demais vira ruído em vez de comando. O que não couber vai para a `## SPEC` (decisão já tomada, contexto) ou vira outra fase.
- **`## Teste final` e `## Critérios de aceite` são obrigatórios** e não aceitam "a definir", "a combinar" ou equivalentes. São exatamente os campos `teste_final` e `criterios_aceite` de `definir_fases`.
- **Modelo por fase não se escreve aqui.** Quem escolhe o modelo do executor é a Arquiteta, pelo item 8 da metodologia. Se quiser forçar, diga em "Decisões já tomadas" ("fase 3 com opus, porque…") e ela respeita.
- **Review por fase** também não se escreve: é decisão dela, pelo tamanho da fase. O review final é obrigatório e vem sozinho.

## 3. O que a Mikoshi confere antes de entregar

- SPEC: `# título` presente; `## Objetivo` com texto; `## Como saber que ficou certo` com texto; nenhuma seção de perguntas em aberto.
- PLAN: tudo da SPEC (sob `## SPEC`); pelo menos uma fase; toda fase com os três campos; `instrução` até 800 caracteres e `teste` até 300 (o limite da Arquiteta, G.25 §8); `depende de` só com números de fases anteriores ou `nada`; `## Teste final` e `## Critérios de aceite` preenchidos e sem marcador de indefinição.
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
- num arquivo com uma aberta e duas fechadas, `listar` imprime a aberta e a linha "2 tarefas fechadas escondidas — use --todas para ver."

## Fases

1. **listaPadrao() em formatar.js**
   - instrução: acrescente a `src/formatar.js` uma função exportada `listaPadrao(exibidas, todas)` que delega a `lista()` e, quando `todas.length > exibidas.length`, acrescenta a linha de aviso no singular ou plural. Não altere `lista()`. Cubra com cinco casos em `testar.mjs`.
   - teste: `node testar.mjs` sai 0 e os cinco casos novos passam; `git diff` mostra `lista()` intacta.
   - depende de: nada

2. **listar usa listaPadrao**
   - instrução: em `bin/tarefa.js`, no `case 'listar'` sem `--estado`, imprima `listaPadrao(filtrar(tarefas, 'aberta'), tarefas)`. Com `--estado`, nada muda.
   - teste: caso de CLI em `testar.mjs` com uma aberta e duas fechadas: a saída contém o título da aberta e a linha "2 tarefas fechadas escondidas".
   - depende de: 1

## Teste final
`node testar.mjs` verde, e à mão: `listar` num arquivo com uma aberta e duas fechadas mostra uma linha e o aviso; `listar --estado concluida` não mostra aviso.

## Critérios de aceite
Nenhuma tarefa some sem aviso na listagem padrão; o filtro explícito continua sem aviso; `lista()` não foi alterada.
```
