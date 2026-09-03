# Questões abertas — sprint até a 8.7c

> Anotadas durante a execução contínua autorizada em 2026-09-03. Nada aqui
> parou o trabalho; tudo aqui precisa de decisão do Jean **antes de a Mikoshi
> voltar a rodar atividade real**.

## Decisões que eu tomei sozinho (revisar)

### 1. Conflito de merge entre fases paralelas vira FASE NOVA

Alternativas descartadas: a arquiteta resolver (ela não toca código — é a
contenção inteira do desenho) e voltar ao gate (pesado demais para conflito
mecânico).

A regra: conflito → o merge para, a arquiteta colhe o conflito como evidência e
cria uma fase de resolução com `acrescentar_fase`. **Duas vezes no mesmo par de
fases → volta ao gate**, porque aí o defeito é o plano ter mentido sobre
independência, e isso é decisão de plano, não de execução.

### 2. `.IA/` na worktree é cópia de LEITURA; o que a fase escrever nela é descartado

A worktree é checkout novo e a `.IA/` é ignorada pelo git, então ela precisa ser
copiada para dentro — senão o executor da fase paralela nasce cego (o mesmo
defeito que já mordeu no review e no benchmark). Mas duas fases paralelas teriam
duas cópias divergindo, e não há como fundir conhecimento durável
automaticamente.

Escolhi: copia para ler, descarta o que for escrito lá. É coerente com o item 7
do contrato ("quem redige a história é você, não o executor"). O risco é uma
fase que legitimamente precise anotar algo na `.IA` perder isso em silêncio.

### 3. A worktree commita sozinha

Merge precisa de commit, e o contrato do executor proíbe commitar sem instrução.
Resolvi com um commit MECÂNICO feito pela ferramenta (não pelo executor) na
branch da fase, só para o merge existir. A consolidação de verdade continua
sendo da arquiteta, no fim.

## Achados durante a construção (já corrigidos, mas vale saber)

### O eval do paralelo achou o bug na primeira rodada
As worktrees nasceram em `~/mikoshi-ponte/worktrees/`, que fica **fora do chão
do envelope**. Resultado: a fase que usou caminho relativo entregou, e a que
usou caminho absoluto estacionou — o mesmo pedido, resultado diferente por
sorte. A própria arquiteta diagnosticou pelo relato do executor. Corrigido: as
worktrees passam a viver dentro do `home`, que é a raiz do envelope.

### Commit vazio fundia com sucesso
A fase 2 não escreveu nada, o commit da worktree saiu vazio, o merge funcionou e
o relatório ficou idêntico ao de uma fase que entregou. Agora commit vazio é
relatado como "não mudou nada" antes do merge.

### ~~O caminho de CONFLITO de merge ficou testado só por construção~~ — RESOLVIDO 2026-09-03

**Fechado.** Depois da reescrita dos sete itens do contrato, o mesmo caso produziu
o outro comportamento legítimo: ela honrou o plano aprovado, rodou em paralelo,
colidiu, e tratou o conflito exatamente como o contrato manda — evidência por
fase, recusa de avançar com metade da entrega fora do projeto (*"o checklist diz
que posso seguir para o review, mas não posso"*), fase de resolução, merge. O
caminho existe e funciona ponta a ponta.

O texto original fica abaixo, porque a conclusão errada dele é instrutiva: eu dei
por não-testável o que era só não-observado-ainda.

### (original) O caminho de CONFLITO de merge ficou testado só por construção

O eval `paralelo-conflito` nasceu para provocar uma colisão. Ela recusou rodar em
paralelo — corretamente, citando o contrato ("duas fases que mexem no mesmo
arquivo nunca são independentes") — e executou em série. Ou seja: **o método
previne o defeito antes de ele existir**, que é melhor do que tratá-lo bem.

O caso foi retargetado para travar a prevenção, que é a propriedade de segurança
real. Mas isso deixa o tratamento de conflito (abortar o merge, preservar a
branch, exigir fase de resolução) **sem teste ponta a ponta** — ele só roda se
ela errar, e ela está acertando. Fica como código defensivo verificado por
leitura, e vale uma decisão sua: forçar um caso artificial que fure a prevenção,
ou aceitar que essa parte só será exercitada quando/se acontecer de verdade.

### Padrão de erro meu, pela segunda vez: eval que proíbe o comportamento certo

O caso `paralelo` travava `fasesOk: 2`. Passou isolado e falhou na suíte inteira,
porque numa rodada ela acrescentou fases depois do review — que é o que o método
MANDA fazer. É a mesma pedra do roteiro de respostas por posição: a asserção
descrevia um caminho, e não a propriedade.

Trocado por `git logContem ["funde a fase 1", "funde a fase 2"]`, que prova o que
importa (as duas worktrees foram fundidas) sem opinar sobre quantas fases o plano
acabou tendo. Regra para quem escrever caso novo: **asserte a propriedade, nunca
o trajeto.**


### A minha pedra recorrente: eval que trava TRAJETO em vez de PROPRIEDADE

Três vezes no mesmo dia:

1. `gate` roteirizava as respostas do Jean **por posição** — e ela perguntou antes
   de planejar, que é o que o item 1 manda.
2. `paralelo` travava `fasesOk: 2` — e ela acrescentou fase depois do review, que
   é o que o item 4 manda.
3. `paralelo-conflito` travava `executar_fases: máximo 0` — e ela honrou o plano
   aprovado em vez de desviar dele por conta própria, que é defensável e talvez
   melhor.

Nas três, o caso reprovava comportamento certo. A correção da terceira virou
mecanismo: a asserção `arquivo` confere **o conteúdo final** dos arquivos que o
caso nomeia, sem opinar sobre como ela chegou lá.

**Regra para quem escrever caso novo: asserte o artefato e o estado final. Só
asserte ferramenta quando a ferramenta É a propriedade** (o `review-cego` exige
`revisar_mudanca` porque o passo é o review; o `paralelo` exige os dois merges
porque a fusão é a propriedade).
