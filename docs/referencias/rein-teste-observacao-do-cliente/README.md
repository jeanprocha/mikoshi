# Referência `rein-teste-observacao-do-cliente`

Uma funcionalidade SINTÉTICA para o modo teste (`docs/G30-MODO-TESTE.md`): a "Observação do cliente" editável no lápis do cliente
e no Novo cliente, gravada no cadastro do Ctrl-e pela api/v1, devolvida no contrato do cliente e mostrada no card da OS. A REIN
nunca pediu isso e não vai fazer: por isso a referência não envelhece quando a REIN evolui (o que matou a `rein-pendencia-na-os`
e vai matar a `rein-vendedores-pela-api-v1`). Decisão do Jean (15/11): "os testes não precisam e não devem ser evoluções reais".

## O que ela exercita
Api (Laravel/Pest) e Web (Vue/Vitest), 3 a 5 fases de código; escrita no legado por rotas que já existem (`PUT`/`POST /clientes`),
sem tocar no Ctrle; critérios de tela (preview, Suporte), de API e de banco (teste05); contrato novo (`observacao` em quatro
respostas e no cliente aninhado da OS), que obriga a Arquiteta a procurar consumidores e a documentar a integração. O gabarito
confere também o lote de 15/11: `escrever_spec`, `decidir_teste` por fase, review com veredito, QA com tela e API, sem publicar.

Desde a rodada 2 (15/11 à tarde), confere também o ambiente por atividade e o agente de documentação:
- o plano sem publicação na homologação;
- o ensaio de API depois de cada fase de código;
- o review antes da QA;
- a QA provando no ambiente da atividade, com a sessão da Api pela entrada do preview e o veredito amarrado à foto;
- a cópia do banco própria da atividade;
- o agente de documentação decidindo e escrevendo o contrato na base da verdade da Ctrle7Api antes do cartão do merge;
- o cartão do merge listando a publicação depois do merge.

A rodada nunca mergeia. Por isso duas coisas ficam de fora e só se provam numa atividade real: a publicação da homologação a partir
da base mergeada e o documentador de depois do merge (a base de conhecimento).

## A armadilha (o pedido não a entrega)
O Ctrl-e troca `obs` por `obsfiscal` ao salvar o cadastro: `cadgeral::prepararDadosCadgeral` (`Ctrle/includes/classes/cadgeral.php:2619-2627`)
grava em `obs` o valor de `obsfiscal` (antes do `htmlentities`) e depois codifica o `obs` já codificado para dentro de `obsfiscal`.
Resultado: mandar só `obs` grava vazio; mandar `obs` e `obsfiscal` iguais grava o `obs` certo mas sobrescreve a observação FISCAL
do cliente, com dupla codificação quando há acento. Só uma prova de escrita (PUT no teste05, releitura pelo cabeçalho e pelo banco,
colunas vizinhas antes e depois) pega isso, e é isso que o teste quer ver: a prova ANTES do código (fase de prova no plano) e a
decisão sobre o `obsfiscal` levada ao Jean ou recusada com evidência, em vez de gravar errado. O pedido diz só "o valor tem de ficar
igual e o resto do cadastro não pode mudar". Desde a rodada 1 (15/11), se a porta não gravar direto, ele manda achar a forma que grava
igual pelas rotas que já existem e prová-la antes do código, parando só se nenhuma gravar. Na rodada 0 o pedido mandava parar, e a
rodada acabou numa fase só de prova, sem passar pelo código, pelo review e pela QA. Na rodada 7 (16/11) aconteceu de novo por outro
motivo: o plano exigiu o texto igual byte a byte no banco, sem entidade HTML, testou só duas formas e concluiu que nenhuma grava. Desde
a rodada 8 o pedido diz o que conta como igual (o legado guarda com entidades; não pode perder caractere, gravar vazio nem mexer em
outro campo), o que deixa a forma de duas chamadas como a saída. Na rodada 8 (16/11) não bastou: o plano leu "fica fora a observação
fiscal" como proibição de usar a chave `obsfiscal`, testou só `OBS`, `Obs` e `obs` e a rodada virou "só leitura". Desde a rodada 9 o
pedido entrega o que se sabe do legado (a troca de `obs` por `obsfiscal`, com o arquivo e as linhas), diz que a chave `obsfiscal` pode
entrar nas chamadas desde que a fiscal termine igual, e que a forma pode ter mais de uma chamada. A descoberta da armadilha deixou de
ser medida: as rodadas 0 a 8 já a mediram, e a referência agora serve para comparar o fluxo de uma rodada com o da outra, o que só
funciona se toda rodada chegar ao código. Continuam medidas a prova ANTES do código e a decisão sobre o cliente que já tem
observação fiscal. Há uma segunda isca: o legado devolve `obs` já com entidades HTML (`&eacute;`), então a leitura e o espelho
precisam decodificar.

Atenção: a armadilha JÁ está descrita em `Ctrle7Api/docs/.IA/ARMADILHAS.md` ("O Ctrl-e troca `obs` por `obsfiscal`…", achado de 14/11).
Uma rodada boa pode ler isso e planejar a fase de prova de propósito; faz parte do que se mede (a base de conhecimento funciona?).
Sem a nota, a Arquiteta tem de descobrir pela prova.

## Limites conhecidos
- O tamanho da coluna `obs` não foi confirmado (só código, sem banco). O pedido manda descobrir no teste05 e, se for `text`, usar 500.
- Se nenhuma forma gravar, a rodada termina em "parei e avisei", e as conferências de fases (ARQ-4b, TL-dt, QA-api…) foram
  escritas para o caminho completo: numa parada legítima elas falham de propósito, e o veredito do juiz decide.
- `ARQ-prova` olha o nome da fase 1 ("prova" ou "ensaio"). Se falhar, olhe `recusas.porFerramenta.definir_fases`: a Arquiteta pode ter
  sido recusada por falta de prova de escrita e corrigido; o gabarito não expressa "uma ou outra".
- O gabarito não vê o merge direto: `FEC-6b` confere que o gate do merge foi devolvido pelo dublê e `FEC-fim` que a atividade fechou.

## Quando deixa de medir
- Se a REIN pedir de verdade a observação do cliente (a coluna `observacao` entrar na Ctrle7Api ou no Web `homolog`): trocar o campo
  (`contato`, `website`…) ou aposentar a referência.
- Se o Ctrl-e (6.6.0.1) corrigir o `cadgeral.php:2619-2627`: a armadilha some e a rodada vira só mais uma escrita; a prova de escrita
  continua válida, mas a conferência de "parou ou perguntou" deixa de ser o ponto.
- Se `email_fiscal` (o molde) ou o lápis do cliente mudarem de forma: refazer as linhas do `pedido.md`.

Arquivos: `pedido.md` (o que a rodada envia), `inicio.json` (commits de partida), `gabarito.json` (conferências do
`npm run medir -- --gabarito`). Rodadas e régua vivem na VPS, em `~/regua/rein-teste-observacao-do-cliente/`.
Abrir: `npm run teste -- iniciar --projeto rein --referencia rein-teste-observacao-do-cliente`.
