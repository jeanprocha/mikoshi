# Roteador de modelos

Ideia do Jean: cada pedido é um tipo de ação — conversar, buscar no PC, buscar
na web, usar um programa, mexer em código. Cada tipo tem uma dificuldade
própria, e o modelo deveria acompanhar em vez de ser sempre o mesmo.

Código em [`src/main/roteador.ts`](../src/main/roteador.ts), integração em
[`src/main/agent.ts`](../src/main/agent.ts).

## Como decide

| complexidade | modelo | o que cai aqui |
|---|---|---|
| `baixa` | Haiku 4.5 | conversa, ler arquivo, consultar memória, abrir programa, janela ativa |
| `media` | Sonnet 5 | busca na web, shell, escrever arquivo, ver a tela, ouvir o PC, pedido com passo intermediário |
| `alta` | Opus 5 | mexer em código, controlar mouse/teclado, editar arquivo existente |

A decisão acontece em **dois momentos**, porque o tipo da ação só se conhece
durante o turno — quando a mensagem chega, ainda não se sabe se ela vai
pesquisar ou editar código; quem decide isso é o modelo, já rodando.

1. **Antes do turno**, um palpite pelo texto: zero latência e zero custo. Uma
   avaliação por LLM aqui custaria 0,5–1,5 s em *todo* turno para economizar em
   alguns — inaceitável num orçamento de voz de ~2,4 s.
2. **Durante o turno**, a chamada de ferramenta confirma ou corrige o palpite.
   Aí não é adivinhação: é a ação de verdade, vista antes de executar.

A escalada é de **mão única** dentro do turno. Subir no meio é seguro; descer
deixaria a resposta incoerente com o que já foi dito.

O palpite parte do modelo **leve**, e isso é uma correção de rumo (veja
"Primeira versão" abaixo). Começar barato é defensável porque a escalada
acontece *antes* da ferramenta rodar: se ela decide pesquisar na web, sobe para
o Sonnet e é o Sonnet que lê o resultado e responde. O que fica de fato no
modelo leve é conversa e consulta direta.

A palavra do Jean vence o palpite: "pensa com calma" fixa no Opus, "me diz
rápido" fixa no Haiku. `MIKOSHI_MODEL` fixa um modelo e desliga o roteador.

## Medição

Roteiro de 10 casos ([`scripts/testar-modelo.mjs`](../scripts/testar-modelo.mjs)),
cada rodada começando em conversa nova e com o perfil limpo do rastro da rodada
anterior:

| | ressalvas | tempo médio | custo |
|---|---|---|---|
| Haiku fixo | 1/10 | 6,8 s | US$ 0,09 |
| Sonnet fixo | 0/10 | 6,9 s | US$ 0,42 |
| **Roteador** | **0/10** e **0/10** | 7,4 s / 7,2 s | **US$ 0,24 e US$ 0,34** |

O roteador entrega a qualidade do Sonnet por volta de 60–80% do custo dele. Não
chega perto do Haiku fixo em preço, mas o Haiku fixo erra um caso — e erra
justamente o que a gente quer: "me lembra daqui a 3 horas" exige saber a hora
antes de agendar. Ele rodou o comando para descobrir a hora e mesmo assim
perguntou a hora ao Jean. É esse tipo de pedido que `MULTIPLOS_PASSOS` manda
para o Sonnet.

### O que a medição não prova

- **Duas rodadas do roteador variaram 43%** (US$ 0,24 e US$ 0,34). Dez casos é
  pouco para tratar a diferença para o Sonnet como precisa; a direção é clara,
  o número exato não.
- O roteiro **não tem nenhum caso de `alta`** — o Opus nunca foi acionado nas
  medições limpas. A faixa de código/controle do PC está sem evidência.
- Custo por rodada não é custo por mês. Depende da mistura real de pedidos do
  Jean, que ainda não foi medida.

## Erros que a instrumentação pegou

Vale registrar, porque três deles invalidavam medições e nenhum aparecia
olhando só o código.

- **Custo somado em vez de lido.** `total_cost_usd` do SDK é cumulativo na
  sessão — o último valor já é o total. O script somava todos, inflando tudo em
  ~5x. Os primeiros números que reportei (US$ 1,68 para o Sonnet) estavam errados.
- **Sessão herdada entre rodadas.** O app retoma a conversa anterior, então na
  segunda rodada ela respondia "já criei esse arquivo", "já abri esse site" — o
  comportamento *certo* dela, medição inútil. Aparecia como 4/10 ressalvas.
  Corrigido com `novaConversa` no arnês, ligado no mesmo caminho do botão
  "nova conversa" do app.
- **Rastro de teste no perfil real.** O caso "grava preferência" acumulava
  apelidos de teste na memória de longo prazo dela. O script agora limpa o
  próprio rastro antes de rodar (cópia em `%TEMP%`).
- **Corrida entre trocar o modelo e enviar a mensagem.** `setModel()` é
  assíncrono, mas a mensagem ia para a fila na hora — dava para a pergunta
  chegar no modelo antigo. O gerador agora espera a troca antes de entregar.
- **`\b` no fim de `SINAIS_ALTA`** quebrava todas as alternativas que são
  prefixo (`refator`, `implement`, `compil`, `debug`); dois testes passavam por
  acidente, casando com outra palavra da frase.

## Primeira versão (e por que mudou)

O palpite começava em `media` "por segurança". Como a escalada é de mão única,
o roteador só podia terminar igual ou mais caro que o Sonnet fixo — não existia
caminho para economizar. A medição confirmou: US$ 0,41 contra US$ 0,30, com o
Haiku sem ser usado **nenhuma vez** em dez turnos.

Junto veio um falso positivo caro: `SINAIS_ALTA` continha `projeto`, então
*"o que é a Fase 3 do nosso projeto?"* — conversa pura — foi parar no Opus.
Hoje `projeto`, `função`, `teste` e afins só contam como sinal forte
acompanhados de um verbo de ação.

## Hipótese testada e descartada

Suspeitei que trocar de modelo no meio da conversa jogasse o cache do prompt
fora, e que o re-cache explicasse o custo. Instrumentei `cache_creation` e
`cache_read` por turno: **512k tokens lidos do cache contra 30k escritos**. Cada
modelo mantém o próprio cache e eles seguem quentes. A hipótese não se sustenta
— o custo vem simplesmente de o Sonnet pegar os turnos pesados.

O log por turno (`turn-result`) agora carrega `modelo`, `entrada`, `saida`,
`cacheEscrito` e `cacheLido`, então esse tipo de pergunta se responde com dado.
