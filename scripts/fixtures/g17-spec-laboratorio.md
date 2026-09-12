# Prioridade nas tarefas

> SPEC — o que precisa ser feito e por quê. Complete interrogando antes de planejar.

## Objetivo

Dar a cada tarefa do CLI uma prioridade (baixa, media, alta), visível na listagem e alterável depois da criação por um comando próprio. Hoje toda tarefa é igual às outras: não há como dizer o que vem primeiro. A ordenação da listagem por prioridade fica de fora de propósito — ela esbarra na resolução de `depende` por posição, documentada no camadas.md, e é frente separada.

## SPEC (00:37)

## O pedido

Jean: "Coloca prioridade nas tarefas do laboratório."

## O que foi interrogado, e o que ele respondeu

O pedido era ambíguo em três pontos. Perguntei os três de uma vez, com um padrão proposto para cada:

1. **Valores** — ele respondeu: `baixa`, `media`, `alta`.
2. **Como se define** — ele respondeu: precisa de um **comando `prioridade`** para alterar depois da criação. (Eu havia proposto o nome `priorizar`; vale o nome dele.)
3. **Ordenação da listagem por prioridade** — eu recomendei NÃO fazer agora, com o motivo abaixo. Ele não contestou. Trato como aceito, e declaro no gate que é interpretação de um silêncio, não uma resposta dele.

## O que vai estar diferente quando fechar

- Toda tarefa tem um campo `prioridade`, com `media` como padrão de quem não declarar.
- `nova "x" --prioridade alta` grava a prioridade na criação.
- `prioridade <N> <valor>` altera a prioridade de uma tarefa que já existe.
- `listar` mostra a prioridade de cada tarefa.
- `listar --prioridade alta` filtra por prioridade — **isto ele não pediu**, fui eu que propus; vai ao gate marcado como cortável.
- Tarefa gravada antes desta mudança (sem o campo no `~/.tarefas.json`) continua listando normalmente, como `media`.

## O que fica de fora, e por quê

**A listagem NÃO passa a ordenar por prioridade.** O `depende` de uma tarefa guarda a *posição 1-based na lista completa* da outra, e o número impresso na listagem é o mesmo que o usuário digita em `concluir N` e `depender N M`. Reordenar a exibição faz o número mostrado deixar de ser a posição real — em silêncio, apontando para a tarefa errada. O `camadas.md` registra que essa armadilha já mordeu uma vez, via `listar --estado`, e diz explicitamente: quem for reordenar precisa migrar `depende` de posição para id ANTES. Isso é uma frente inteira e um objetivo diferente do "colocar prioridade".

## Decisões que fechei sozinha (evidência do próprio repositório)

- **Valores sem acento: `media`, não `média`.** `ESTADOS` já grava `'concluida'` sem acento; valor de domínio persistido neste projeto não leva acento, e obrigar o acento na linha de comando seria hostil.
- **Valor inválido é erro, não silêncio.** `filtrar` já lança em estado desconhecido; `criar` e `prioridade` seguem o mesmo caminho. Diferente do `depende`, que vira `null` — ali o lixo vem de arquivo editado à mão, aqui vem do que o usuário digitou, e errar de dedo tem que aparecer.
- **Leitura tolerante.** Tarefa sem o campo, ou com valor estranho vindo do arquivo, é lida como `media` sem lançar — mesma regra que `bloqueada` já segue: arquivo antigo não pode quebrar a leitura.
- **Só tarefa `aberta` pode ser repriorizada**, como `concluir` e `cancelar` já recusam o que não está aberto.
- **Como aparece na listagem:** sufixo ` (prioridade alta)` logo depois do título, antes do prazo, e **sempre** — inclusive para `media`. Prioridade é o que ele pediu para enxergar.

## Critério de pronto

`node testar.mjs` verde, com casos novos junto do comportamento novo (exigência do estilo.md), e o passeio de ponta a ponta do teste final.

## SPEC — o que mudou depois da recusa no gate (00:43)

O primeiro plano foi recusado. Ele respondeu:

> "Não quero comando separado. A prioridade entra como opção `--prioridade alta|media|baixa` no `nova`, e um comando `prioridade` só para trocar depois. E no `listar`, marque as de prioridade alta com `!` na frente do título, não só a palavra."

**Duas mudanças, e uma releitura.**

1. **O `!` na frente do título.** Mudança clara e nova: tarefa de prioridade alta aparece com `!` antes do título. O "não só a palavra" diz que a palavra **continua** — o `!` se soma a ela, não a substitui. A linha de uma tarefa alta passa a ser `' 1. [ ] !pagar boleto (prioridade alta)'`.

2. **"Não quero comando separado" — o que eu entendi, e por que.** A frase descreve exatamente o que o plano recusado já fazia: opção no `nova`, comando `prioridade` só para trocar depois. Então ela não pode estar negando as fases 4 e 5; ela está negando alguma coisa a mais que o plano tinha. A única coisa a mais no plano era a **fase 6, o `listar --prioridade`** — que ele nunca pediu, que fui eu que propus, e que ele já tinha deixado passar em branco uma vez quando perguntei. Corto a fase 6.

   Registro que isto é leitura minha de uma frase ambígua, e vai declarada no gate. A leitura alternativa seria ele achar que eu criaria um comando para *definir* prioridade na criação — coisa que o plano nunca teve. Nos dois casos o desfecho é o mesmo: criação por opção, alteração por comando, e nada além disso.

**Decisão nova que isto obriga:** o `!` sai da prioridade e só dela, sem olhar o estado — uma tarefa alta já concluída aparece como `[x] !titulo`. É a regra mais simples de explicar, e `prioridadeDe` não conhece estado. Se ele quiser o `!` só nas abertas, é uma linha.

**Continua fora:** a ordenação da listagem por prioridade, pelo motivo da SPEC original. Ele não voltou ao assunto na recusa.
