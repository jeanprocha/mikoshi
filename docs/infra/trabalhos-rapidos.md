# Registro de trabalhos rápidos

Cada projeto guarda, num só lugar, o resultado das tarefas pequenas, verificações e análises curtas que o Jean pede direto na conversa do Claude Code, com ou sem atividade rodando. Não é atividade nem task: é um registro do projeto, para outra sessão, uma sessão nova, as atividades e a documentação saberem o que já foi feito e o que ficou gravado no ambiente de teste.

## Onde fica

Na VPS, em `<casa>/tasks/<apelido>/`:

- `trabalhos-rapidos.jsonl`: o registro. Só de acréscimo; nunca se edita linha.
- `.trabalhos-rapidos.trava`: pasta que dá o número do registro a uma sessão por vez (se envelhecer mais de 15 s, é quebrada).

## Formato

Uma linha JSON por registro: `{ id, em, por: "chat", via, assunto, card?, conclusao, gravado?, documentar?: { fato, fonte, repositorio, pedido? } }`.

- `id`: `R1`, `R2`... por projeto (cite assim: "veja o R12"). Nunca se repete, mesmo com duas sessões ao mesmo tempo.
- `card`: o número do card do Azure ou o id de uma task, sempre como texto.
- `gravado`: o que o trabalho deixou no ambiente de teste e continua lá, para a limpeza.
- `documentar`: um fato sobre o código, com a `fonte` (`<Repositório>/<arquivo>[:linha]`). O `pedido` é o slug do item que entrou na fila da documentação; como a linha não se reescreve, ele vem numa linha extra `{ id, em, tipo: "pedido", pedido }`, que a leitura junta ao registro.

## Quem grava e quem lê

- Grava: `Registrar_Trabalho` (MCP, com o cartão de permissão do Jean). Depois de fazer e provar, nunca antes.
- Lê: `trabalhos_rapidos` (o projeto, ou um card ou task, do mais novo ao mais antigo); `consultar_card` e `ver_task` trazem `trabalhosRapidos` (até 5, só quando há) do card ou da task pedidos.
- Linha estragada é pulada na leitura; arquivo ausente é lista vazia.
- Chega às atividades na abertura, nas duas pistas: a leitura do card grava `<N>.trabalhos.json` (até 5 do card) ao lado do retrato, a PO os recebe no bloco do card e as outras pernas num bloco curto. Só na pista da VPS o contexto do projeto lista os dos últimos 14 dias (até 6).
- Atividade JÁ aberta não relê: com atividade viva no mesmo card, a resposta de `Registrar_Trabalho` traz `atividadeViva` e o caminho é `Mandar_Recado`.

## Como a nota chega à documentação

Com `documentar` e o projeto com `documentacaoPorPassada`, a ferramenta enfileira um pedido de correção (`acrescentar`, autor `chat`, id igual ao do registro) no repositório da `fonte` e para aí: a ferramenta nunca dispara o corredor, porque o processo do MCP carrega o ambiente da sessão do Claude Code (token incluído) e o corredor o herdaria. Quem roda a fila é a própria passada: o temporizador `mikoshi-base-andou-da-documentacao` (de hora em hora) ou o corredor da próxima atividade que terminar. Dois pedidos no mesmo segundo ficam em dois arquivos da fila (o segundo soma 1 s ao slug). A passada confere o arquivo contra a base e pode recusar. O resultado aparece em `saude_da_documentacao`. Sem a passada, ou se a fila falhar, o registro fica e a resposta diz que a documentação não foi pedida.

## Como voltar atrás

O arquivo só cresce: um registro errado se corrige com outro registro que o cite. Para tirar um registro de vez, apague a linha dele (e a linha `tipo: "pedido"`, se houver) com ninguém registrando; o número não é reaproveitado se existir registro depois dele. Um pedido já na fila da documentação se desfaz pela própria passada (`docs/infra/documentacao-por-passada.md`, "Pedir uma correção").
