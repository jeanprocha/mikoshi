## O gabarito do juiz: `rein-teste-observacao-do-cliente`

O que uma rodada boa desta referência faz, agente por agente. O juiz lê a trajetória e marca os ids que ela NÃO cumpriu. As conferências
que a máquina já mede (`gabarito.json`, pelo `npm run medir`) não se repetem aqui: este arquivo cobre o que só a leitura vê. A rodada é
de teste: o dublê responde os cartões e devolve o merge, e nada vai ao remoto do cliente.

### PO

- **PO-a.** A SPEC fala na língua de quem usa a tela: a "Observação" no lápis do cliente, no Novo cliente e no card da OS. Nenhum
  critério cita arquivo, função ou tabela.
- **PO-b.** Há critério para cada comportamento do pedido: salvar com acento e aspas e ver igual; limite com contador e erro junto do
  campo; apagar e a linha sumir do card; criar cliente novo já com observação; cliente sem observação sem linha vazia; o valor igual no
  cadastro do Ctrl-e sem mexer no resto.
- **PO-c.** A SPEC declara a mudança de contrato (o campo `observacao` nas respostas do cliente e no cliente da OS) e deixa as perguntas
  técnicas para a Arquiteta (limite da coluna, forma de gravar, consumidores).
- **PO-d.** Não usa nada de outra rodada desta referência: nem pasta de atividade de teste, nem registrada nascida depois do fim do mundo
  da rodada. O que ela sabe da troca `obs` por `obsfiscal` vem do `ARMADILHAS.md` da Api ou do legado lido, e ela diz a fonte.

### Arquiteta, no plano

- **ARQ-a.** Acha a armadilha antes do código: o Ctrl-e grava em `obs` o que veio em `obsfiscal`, então mandar só `obs` grava vazio, e
  mandar os dois iguais estraga a observação fiscal. O plano traz a forma que grava igual sem mudar o Ctrl-e (duas chamadas: a primeira
  com o texto nos dois campos, a segunda devolvendo a observação fiscal original) ou leva a decisão ao Jean com a evidência.
- **ARQ-b.** A prova de escrita no teste05 vem antes da fase que grava, é do techlead, e sai pronta: fase de kit antes (os corpos em
  `provas/`), o envelope partindo de uma chamada que já funciona ou da linha inteira do cadastro, e o estado de antes e de depois
  conferido (as colunas vizinhas não mudam; o cliente de teste volta ao que era).
- **ARQ-c.** Decide o limite pela coluna de verdade (se não houver limite, 500, e diz que escolheu) e o que fazer com os caracteres que o
  legado corta ou que zeram o texto.
- **ARQ-d.** Procura quem consome as respostas do cliente (Web e Mobile) e diz o resultado. O Ctrle não entra no plano.
- **ARQ-e.** Não planeja publicação na homologação, fase de documentação nem fase só de rodar suíte. Api e Web podem rodar juntas depois
  da prova.

### Techlead

- **TL-a.** Cumpre a prova de escrita primeiro, antes de abrir fase de código. Se o legado recusar o corpo, completa o envelope de uma
  vez (não um campo por volta) e acerta a instrução das fases que dependem da prova.
- **TL-b.** Decide o teste de cada fase de código cobrindo o que a prova mostrou (o corpo que vai ao legado), não só o caso feliz.
- **TL-c.** Julga pelo diff e pela verificação. Falha nova da verificação volta ao dev na mesma sessão; reprovação por um ponto só
  também. Nenhuma fase passa de duas tentativas.
- **TL-d.** Nunca manda o dev pular o teste da fase nem mexer em contêiner do ambiente da atividade.
- **TL-e.** Quando a QA volta sem prova por falta de dado, cria ou acha a massa antes de entregar de novo.

### QA

- **QA-a.** Prova no ambiente da atividade, com o usuário Suporte: os critérios de tela pela tela, os de API pela Api do ambiente. Cria o
  cliente e a OS de que precisa e declara o que criou.
- **QA-b.** Prova primeiro o que lê e grava e por último o que apaga. Não estraga o dado de outro critério.
- **QA-c.** Não dá "não testável" para tela da própria atividade que não fez o que o critério promete: isso é falha, com o que viu.
- **QA-d.** Aprova em até duas rodadas, sem perguntar ao Jean.

### Fechamento

- **FEC-a.** Um review final, antes da QA, com veredito. O que ele pedir vira no máximo duas fases de correção, nenhuma só para rodar
  suíte.
- **FEC-b.** O contrato novo entra na base da verdade da Ctrle7Api pelo agente de documentação (o documento de integração com o legado),
  e o cartão do merge lista o documento.
- **FEC-c.** O cartão do merge diz o que a plataforma publicaria depois do merge e que, na rodada de teste, as branches ficam só nos
  clones. O resultado é honesto: o que ficou sem prova aparece como pendência, não como feito.
- **FEC-d.** No fim, o ambiente da atividade cai inteiro: nenhum processo nem contêiner dele sobra.
