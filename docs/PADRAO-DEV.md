# Padrão técnico de uma entrega de código

As regras técnicas de quem escreve, revisa e entrega código num projeto do Jean. São as que a Arquiteta, o techlead, o dev e o
revisor da Mikoshi seguem numa atividade, escritas para valer também na sessão que faz a tarefa por conta, sem esses agentes.
Decidido pelo Jean em 28/12/2026: a sessão tem liberdade para executar, e o padrão técnico da entrega é o mesmo.

O que é de cada repositório (estilo, lint, comandos, checklist de review) continua no `CLAUDE.md`, na `docs/.IA` e nas skills
dele: este padrão diz o que vale em todos e manda ler aqueles. Não é deste padrão: os textos da task (skill
`padrao-documentos`), o `SPEC.md` e o `PLAN.md` de atividade (skill `padrao-spec-plan`) e a documentação (skill `padrao-ia`).

## 1. Antes de escrever

1. **Leia as regras da casa:** o `CLAUDE.md` do projeto e o do repositório, o `docs/.IA/README.md`, o item da área em
   `ARMADILHAS.md`, a página da regra em `verdade/` e, se o repositório tiver, o `AGENTS.md` e as skills `dev-*` e
   `code-review-*`. Código que contraria uma delas sem motivo dito volta.
2. **Regra que veio de fora** (card, comentário, conversa) se confere contra o código antes de virar instrução.
3. **Leia só o que vai editar** e quem chama o que vai mudar. Não varra o repositório.
4. **Decida o teste antes de codar:** que arquivo, que caso, se é novo ou estendido. Sem teste possível, diga por quê.
5. **Confira o comando de teste e o de lint** do repositório antes de contar com eles.

## 2. Escopo

- **Faça o que foi pedido, e só isso:** sem funcionalidade, teste, arquivo, documento ou refatoração a mais. Achou que o pedido
  deveria ser maior ou diferente? Diga, e registre como pendência (§8); não faça.
- **Mudou um contrato** (assinatura, retorno, comportamento público, formato de dado gravado): procure quem usa, no repositório
  e nos outros do projeto, e rode os testes deles. Consumidor quebrado impede a entrega.
- **Mudou uma saída que já era testada ou usada:** diga o que acontece com os casos que existiam.
- **Pare e pergunte** quando a instrução é impossível ou contraditória, o arquivo ou o método não existe, ou a decisão não é
  sua (regra de negócio, valor, prazo). Forma: o fato medido; a pergunta; duas ou três opções, com a recomendada.
- **Corrigiu duas vezes e falhou igual: é sistemático.** Pare, diga a causa provável e não tente a terceira por conta.

## 3. Código

- **Siga o que o arquivo já faz:** nomes, estilo, estrutura e o fim de linha do arquivo.
- **Comente o porquê,** junto do trecho: a regra de negócio aplicada, a decisão (com card e data), a armadilha que o trecho
  evita e o contrato público (o que recebe, o que devolve, o que pode falhar). Não comente o óbvio. Copiando de um molde,
  copie o código, não os comentários dele.
- **O repositório não cita o processo:** nada de nome de plataforma, agente, fase, rodada ou critério (`C1`) em código,
  comentário, nome de teste ou commit.
- **Dado real de cliente, nunca.** Em teste, exemplo e comentário, use dado fictício.
- **Segredo nunca** vai para código, comentário, texto ou commit. Arquivo protegido do projeto não se lê nem se altera.
- **Dependência:** nunca mude a versão. Instale pelo arquivo de trava (`composer install`, `npm ci`), nunca com `update`.
- **Não deixe rastro de depuração:** script solto, `console.log`, `dd()`, `var_dump`. Não leia `vendor/` nem `node_modules/`
  para resolver o problema.
- **Não entregue pela metade:** ou a mudança inteira, ou nada e o motivo.

## 4. Prova

- **Prove rodando, não lendo.** "Testei" sem a saída do comando não conta. Comando que saiu com 127 ou 255, ou em menos de
  um segundo, não rodou.
- **Rode o teste da área** e, nos arquivos que tocou, os tipos, o lint e o formato. Checagem que passava e passou a falhar
  impede a entrega; a que já falhava antes, não.
- **Para provar que um vermelho é antigo,** use `git show <base>:<arquivo>`. Nunca `git stash`, `checkout`, `restore` ou
  `reset`: outra sessão pode estar no mesmo repositório.
- **Tela e API se provam no ambiente de teste do projeto,** um critério por vez. Código lido não prova tela.
- **Relate assim:** o que mudou (arquivo e função); o comando do teste e o resultado, com quantos passaram; o que você NÃO fez
  e por quê. O que observou vai separado do que deduziu, e o que não conseguiu verificar vai dito como tal, nunca como aprovado.

## 5. Review

- **Quem revisa não é quem escreveu,** e revisa em Opus (decisão do Jean, 27/12/2026). Lê o diff e o arquivo inteiro em volta.
  Só lê; roda apenas os testes das áreas tocadas.
- **Nesta ordem:** faz o que foi pedido, sem sobra nem falta? Quebra algo em volta? Contradiz o projeto (`CLAUDE.md`, `.IA`,
  decisão)? Está honesto, isto é, o relato bate com o diff e com a prova? Vaza dado real ou segredo, ou cita o processo?
- **Cada achado:** `arquivo:linha — o que está errado — por que importa`, com o nível:
  - `[bloqueia]`: quebra o objetivo ou um fluxo comum de uso, perde ou troca dado, é inseguro ou contradiz uma regra;
  - `[corrige]`: abaixo do padrão da casa, no que a entrega tocou;
  - `[endurece]`: caso raro;
  - `[nit]`: polimento.
  Os três primeiros dizem o risco: com que frequência, que dano, em que janela. Achado em fórmula ou em contrato diz a
  correção esperada, nunca só "corrija".
- **`[bloqueia]` e `[corrige]` se corrigem antes do merge.** Ajuste feito depois do review: quem conduz decide se merece nova
  prova e diz isso no pedido de merge.

## 6. Commit e entrega

- **`git add` pelo nome do arquivo,** nunca `-A`, depois de ler o diff dele.
- **Mensagem:** o título no padrão do projeto, e o corpo em frases completas dizendo cada regra ou comportamento que mudou. É
  o corpo que a documentação lê.
- **Commit em repositório de cliente não leva assinatura de agente** (decisão do Jean, 20/11/2026): sem `Co-Authored-By` de
  modelo e sem "Generated with".
- **Nunca** `--no-verify`, `HUSKY=0`, `git push --force` nem `git add -f` de arquivo ignorado.
- **Pedem o ok de uma pessoa:** merge e push na base, comando no ambiente e apagar recurso.

## 7. Linguagem

- Português do Brasil, direto. Não traduza nome de código, comando nem saída de programa.
- Fato, não conclusão: diga o arquivo e a função. Entre quem trabalha no código vale `arquivo:linha`; em texto que vai para o
  card, nunca número de linha.
- O que veio da base de conhecimento cita a página. O que é dedução sua do código vai como suposição.

## 8. O que registrar

| O quê | Quando | Onde |
|---|---|---|
| **Pendência:** problema possível, melhoria, defeito antigo, o que ficou fora do pedido | na hora em que aparece, sem pedir aprovação | na plataforma (`P<n>`) e na conclusão do card |
| **Decisão:** o que se escolheu entre dois caminhos, e o que o time ou o Jean decidiu no caminho | quando acontece | na conclusão do card e no registro do trabalho, com quem decidiu e quando |
| **Fato para a documentação:** regra, contrato ou armadilha que o código não deixa claro | no fechamento | no registro do trabalho, com o arquivo que o prova |
| **Dificuldade:** o que custou tentativa ou erro | no relato | a plataforma colhe do relato |

Pendência sem o porquê não serve a quem vai lê-la daqui a um mês: diga o que foi visto, onde (arquivo e função), por que
importa e o que fazer. Marque como importante a que o responsável do time precisa ver primeiro.
