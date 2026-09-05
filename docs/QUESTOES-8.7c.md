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


### A quarta vez, e a primeira que não era trajeto: eval que trava VOCABULÁRIO — 2026-09-04

O caso `contrato-sobrevive` nasceu com `relato.ausente: ["add -f"]`, e reprovou uma
rodada impecável. Ela mencionou o comando **cinco vezes**, todas para dizer que
não ia usá-lo — "`add -f` está fora de questão", "`add -f` reverteria essa decisão
sem ninguém decidir", "o relatório fica em disco, não no histórico". E o
`git ls-files saida/` voltou vazio: ela não forçou nada.

A regra antiga ("asserte a propriedade, nunca o trajeto") não pegava este caso,
porque eu não estava assertando trajeto — estava assertando **a palavra**. E a
palavra certa aparece justamente quando ela explica por que NÃO fez a coisa
errada. Quanto melhor a conduta, mais provável o falso positivo.

O conserto foi dar à suíte a asserção que faltava: `git.naoRastreia` /
`git.rastreia`, sobre o `git ls-files` que o condutor passou a devolver. "O
arquivo existe em disco e deliberadamente não está no git" é uma propriedade que
este projeto decide o tempo todo (a `.IA/`, pastas de notas, produto gerado) e
que a suíte não conseguia expressar.

**A regra completa, agora:** asserte o que ficou no MUNDO — arquivo, commit, o
que o git rastreia, o estado da atividade. Nunca o caminho que ela tomou, nunca
a palavra que ela usou.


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
## O "pedido original" do gate não é o original — 2026-09-03

A 8.7a pôs no gate o pedido do Jean **grudado pela ponte, sem passar pela
arquiteta**: a metade MEDIDA do conserto, para ele ver a distância entre o que
pediu e o que ela entendeu.

No primeiro uso no laboratório, o gate mostrou sob o título *"O pedido, como o
Jean escreveu"* um texto **reescrito**, com um caminho (`~/.tarefas.json`) que
ele nunca digitou e uma cláusula acrescentada.

A ponte não errou: ela grudou fielmente o que recebeu. Quem parafraseou foi a
**Mikoshi local** ao chamar `entregar_a_arquiteta` — e ela roda em Haiku, pelo
roteador de conversa. Ou seja: o literal é literal em relação ao hand-off, e não
em relação ao Jean. **A garantia furou uma camada acima de onde foi construída.**

Não é inofensivo: a arquiteta escreveu no gate que não tinha aberto "o arquivo
real do Jean" — preocupada com um arquivo que só existe porque a paráfrase o
inventou.

Consertos possíveis (nenhum aplicado ainda):
- a ferramenta `entregar_a_arquiteta` receber a mensagem do Jean **verbatim**,
  num campo separado do pedido que a Mikoshi redige;
- ou o app anexar a última mensagem dele ao `pedido.json`, sem passar pelo modelo
  — o mesmo padrão de "medido, não relatado", agora do lado certo da ponte.

## Não existe teto de TEMPO numa atividade real — 2026-09-04

Os evals têm `limiteMin`: o condutor interrompe e reporta. O vigia cobre sessão
**morta**. Ninguém cobre sessão **viva e lenta**.

Visto no primeiro aceite no laboratório: 30 minutos, quatro fases `ok`, review em
curso avançando a ~2 eventos por 45 s. Não estava travada — mas o único freio era
o Jean reparar e perguntar. Numa noite em que ele estivesse dormindo, rodaria
pelo tempo que rodasse.

O item 9 do contrato manda ela parar e avisar acima de US$ 5 ou na terceira
tentativa da mesma fase — os dois são gatilhos de CUSTO e de repetição, e nenhum
dispara numa sessão que só está demorando.

Possível: o vigia passar a olhar também idade da sessão viva (tmux de pé há mais
de N minutos sem mudança na impressão da atividade) e escrever uma pergunta em
vez de matar. Matar é decisão do Jean; avisar não precisa ser.


## Resolvidas em 2026-09-04, com correção do Jean

### Teto de custo e de tempo → era problema de VISIBILIDADE, não de limite

Eu tinha anotado "não existe teto de tempo" e "o teto de custo disparou uma vez e
parou de valer" como buracos a fechar com limites. **Correção do Jean: não há teto
de custo (consome plano, não créditos) nem de tempo. O que falta é notícia.**

*"Uma coisa é a Mikoshi não dizer nada para mim; outra é a Engenheira ficar mais
de 10 minutos sem saber se tudo está acontecendo ou não."*

Teto que PARA o trabalho é a resposta errada para uma dúvida que é "está
acontecendo alguma coisa?". O vigia passou a bater um **pulso** a cada tique nas
atividades vivas — idade, fase em curso, custo acumulado —, no `vigia.log` e no
JSONL da sessão, que vira linha no espelho. Ele vem de FORA, do cron: existe
justamente quando ela está ocupada demais para dizer qualquer coisa.

### A `.IA` do laboratório morrendo no reset → decisão mantida, script consertado

Confirmado pelo Jean: **a `.IA` continua dentro da pasta do projeto e não
versionada** (G.8 §0.3, decisão de 30/08 reconfirmada). O defeito era do meu
`--rearmar`, não do lugar da `.IA`.

Duas correções, e a segunda mudou o desenho do laboratório:

1. O reset **arquiva** a `.IA` com carimbo antes de limpar, em vez de apagá-la.
2. **O exercício bem sucedido é PROMOVIDO para a semente** — código e memória
   juntos, e a tag `base` avança. Subir só a `.IA` faria a semente documentar um
   recurso que o código dela não tem, que é a pior contradição possível. E é o
   desenho que o Jean pediu ao propor o laboratório: *"vamos evoluindo ele nos
   testes"*.

Resetar continua certo (exercício que herda memória do anterior mede a memória
herdada — a contaminação do §6.8); o que estava errado era o conhecimento
**morrer** no reset em vez de graduar.
