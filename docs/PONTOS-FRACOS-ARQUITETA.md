# Pontos fracos da Arquiteta e do modo trabalho — 2026-09-05

> Levantamento do que está fraco, do que precisa melhorar e do que ainda não existe **no fluxo que roda na VPS**: a arquiteta, o executor, o revisor, o vigia, o envelope e os instrumentos que medem os cinco. Fora de escopo: a Mikoshi da conversa, o app, o palco — exceto onde eles corrompem o fluxo, que é o caso do item 12.
>
> Cada item traz a evidência que o sustenta. O que é suposição está marcado como suposição.

## O quadro em uma tela

| # | Ponto | Peso | Custo de arrumar |
|---|---|---|---|
| 1 | A memória do modo trabalho não tem cópia nenhuma | **alto** | baixo |
| 2 | Nada avisa quando a atividade TERMINA | **alto** | baixo |
| 3 | A deriva do plano é sistemática — o gate decide sobre menos do que parece | **alto** | médio |
| 4 | O Jean não tem como falar com uma atividade em curso | **alto** | médio |
| 5 | Sessão viva e lenta não tem freio nem aviso | médio | baixo |
| 6 | A evidência por veredito cai conforme a atividade cresce | médio | alto (é julgamento) |
| 7 | Régua complexa com n=1 e gabarito vermelho | médio | US$ 23/rodada |
| 8 | Régua simples saturada — não mede mais método | médio | baixo |
| 9 | Juiz de trajetória construído e nunca rodado | médio | US$ 23/rodada |
| 10 | Itens 7 e 8 do contrato sem eval nenhum | médio | médio |
| 11 | O vigia não tem regressão nenhuma | médio | alto |
| 12 | O "pedido original" do gate não é o original | médio | baixo |
| 13 | Estado `'plano'` é fantasma; `'falhou'` é inalcançável | baixo | baixo |
| 14 | Três decisões da 8.7c tomadas sozinho, nunca revisadas | baixo | só decisão |
| 15 | Papercuts do envelope | baixo | baixo |
| 16 | Espelho e pulso nunca vistos com o app rodando | baixo | só teste |
| 17 | MCP encunhado sem explicação | baixo | alto |
| 18 | Orçamento de instrução apertado, e a arquiteta nunca foi recortada | médio | médio |
| 19 | Compactação de contexto: regra escrita, mecanismo inexistente | baixo hoje | alto depois |
| 20 | Falta a rotina semanal (8.6) e o aceite real (8.8) | médio | alto |
| 21 | Os instrumentos são menos provados que a coisa medida | médio | contínuo |

---

## Infraestrutura: o que pode sumir

### 1. A memória do modo trabalho não tem cópia nenhuma

**A evidência.** Em `mikoshi`, `crontab -l` tem uma linha só — o vigia. Não há job de backup. `~/atividades/.git` e `~/backlog/.git` não existem. Hoje são 808 KB de `backlog/`: toda a história de todas as atividades já feitas, os `SPEC.md`, os `PLAN.md`, os `historico.md`.

**Por que isso é o item mais grave da lista.** O método inteiro se apoia na frase *"a pasta da atividade é a sua memória"* (contrato, item 0). Essa memória mora num disco só, sem versionamento e sem cópia. Um disco perdido apaga tudo que já foi decidido e o porquê — e é exatamente o que o item 7 existe para preservar.

O `metodologia.md` vivo (32 KB) está no mesmo barco, com um atenuante: a semente no repositório tem o corpo sincronizado, então o contrato é recuperável. O `backlog/` não é recuperável de lugar nenhum.

E há um risco menor na mesma pasta: o arquivo vivo é editado **sem histórico**. Uma edição ruim não tem desfazer, a não ser voltar à semente — que pode estar atrás.

**O que faria diferença:** um `git init` em `~/` cobrindo `atividades/`, `backlog/`, `metodologia.md` e `claude-especialista.md`, com um commit por cron. Barato, e resolve backup e histórico de edição do contrato de uma vez.

### 2. Nada avisa quando a atividade TERMINA

**A evidência.** Quando ela pergunta, escreve `~/mikoshi-ponte/sessoes/<chave>.pergunta.json` — um arquivo que **sobrevive ao app fechado** e é o que faz a pergunta aparecer quando o Jean volta. Quando ela **conclui**, nada equivalente é escrito. O vigia ignora atividade concluída explicitamente (`vigia.mjs:289`: `if (['registrada','concluida','cancelada'].includes(a.estado)) continue`). A pasta migra para `~/backlog/` e some do radar.

**Por que importa.** É a imagem espelhada do problema que criou o pulso. A §5.4 registrou que *"a sessão que estaciona encerra e o Jean só descobre quando olha"*, e o pulso resolveu isso para **viva**. Para **terminada**, o buraco continua inteiro: com o app fechado, a atividade fecha, a branch fica commitada esperando, e ele não sabe até abrir.

Numa atividade de uma hora — que é o que a régua complexa mostrou ser o normal — isso é a diferença entre revisar hoje à noite e revisar amanhã.

**O que faria diferença:** `concluir_atividade` escrever um `<chave>.concluida.json` no mesmo padrão da pergunta, e o vigia notar a transição de `atividades/` para `backlog/` desde o último tique.

---

## Julgamento: onde ela é boa e onde os números incomodam

### 3. A deriva do plano é sistemática, não eventual

**A evidência.** Na última suíte completa, **7 de 9 casos** acrescentaram fase depois do gate (+1 a +2 cada). Na baseline da régua complexa: **8 fases aprovadas, 15 executadas** — sete nasceram depois. E os dois contadores divergiram: 8 chamadas de `acrescentar_fase` produziram 7 fases.

**O que isso significa, e o que não significa.** Não é violação: o item 4 manda acrescentar quando o teste revela trabalho, e está certo. O problema é outro — **o gate é o único ponto onde o Jean decide**, e ele decide sobre um plano que, na prática, descreve metade do trabalho. A aprovação vale menos do que parece valer.

A §6.12.2 tornou isso visível (a deriva aparece no pulso, na conclusão e no perfil). Visível não é resolvido: ninguém age sobre o número ainda.

**Duas leituras possíveis, e não sabemos qual é:** ou o plano nasce raso demais (defeito de planejamento), ou a atomicidade que pedimos no item 2 empurra naturalmente para mais fases (consequência desejada de uma regra boa). A instrumentação atual não distingue as duas.

### 4. O Jean não tem como falar com uma atividade em curso

**A evidência.** Os dois canais que existem são: ela pergunta e ele responde (`.resposta.json`, só válido para uma pergunta pendente), ou ele **interrompe** (`.interromper`, que corta o turno). Não há um terceiro.

**Por que isso pesa.** Numa atividade de uma hora, ele vê pelo pulso que o plano cresceu de 3 para 7 fases, discorda, e a única coisa que pode fazer é matar a sessão. Não existe *"para depois desta fase e me chama"*, nem *"acrescenta isto"*, nem *"esse caminho está errado, volta ao plano"*.

É o oposto do que o campo chama de autonomia calibrada: não faltam gates, falta **um canal de baixo custo** para intervir sem destruir o que já andou.

**O que faria diferença:** um `<chave>.recado.json` que a arquiteta consome no começo do próximo turno — mesma mecânica dos sentinelas que já existem, sem gate novo e sem parar nada.

### 5. Sessão viva e lenta não tem freio nem aviso *dela*

**A evidência.** Registrado em `QUESTOES-8.7c.md`: no primeiro aceite do laboratório, 30 minutos, quatro fases `ok`, review avançando a ~2 eventos por 45 s. Não estava travada. O único freio era o Jean reparar.

Os evals têm `limiteMin`; o vigia cobre sessão **morta**; o item 9 dispara por **custo** e por **repetição**. Ninguém cobre **viva e lenta**.

**O que mudou desde então:** o pulso dá notícia a cada 5 minutos, o que atende a decisão do Jean (*"o que falta é notícia, não teto"*). O que ainda não existe é o vigia perceber uma sessão viva cuja impressão da atividade não muda há muito tempo e **escrever uma pergunta** — avisar não precisa ser decisão dele; matar, sim.

### 6. A evidência por veredito cai conforme a atividade cresce

**A evidência.** Da última suíte: `review-cego` 11, `paralelo` 7, `review-defeito` 6,5 — todos casos curtos. Nos longos: `gate` 3,5, `paralelo-conflito` 3,5, e o caso de duas atividades, 2,8. A régua complexa: 4,5.

**A leitura.** O item 4 manda *"nunca confie só no resumo do executor"*. Quanto mais longa a atividade, menos ela olha antes de julgar cada fase. Pode ser diluição legítima (fases mais parecidas entre si no fim de um plano longo) ou pode ser exatamente a fadiga que o número sugere. **Não sabemos, e é o tipo de coisa que só o juiz de trajetória (item 9) responde.**

---

## Medição: os instrumentos

### 7. A régua complexa tem n=1 e está vermelha

Uma medição só (US$ 23,34, 54 min, 15 fases), sem nenhuma estimativa de ruído — e a régua simples já mostrou que o mesmo caso varia **39%** entre execuções. O gabarito reprovou por um defeito **já corrigido** (§6.14) e não remedido.

Ou seja: a única régua que mede método está com um ponto, e esse ponto é vermelho por um motivo que não vale mais.

### 8. A régua simples saturou — não mede mais método

Seis medições: 1,33 → 1,45 → 1,22 → 1,35 → 1,39 → 1,29. Todas com faixas sobrepostas, todas com 3 fases, todas 3/3 no gabarito. Mudanças grandes de contrato (os nove itens reescritos, atomicidade, progressive disclosure) **não apareceram**.

Não é defeito da régua: uma função de uma linha não tem decisão de método dentro. É defeito de uso — continuar medindo método ali dá a impressão de que nada muda.

### 9. O juiz de trajetória foi construído e nunca rodou

`scripts/juiz-trajetoria.mjs` + `evals/bench-complexo/rubrica.md` existem, com o esqueleto testado a seco. **Nenhuma nota foi produzida.** Uma rubrica que nunca julgou nada não está calibrada, e a primeira leitura provavelmente vai mudá-la.

### 10. Itens 7 e 8 do contrato não têm eval nenhum

- **Item 7 (história).** O próprio contrato admite: *"é o mais difícil de assertar mecanicamente e o mais fácil de fazer mal sem ninguém notar"*. Nada verifica se o `historico.md` registra o que deu errado.
- **Item 8 (modelo por fase).** *"Escolha por fase, não por atividade."* Ninguém confere se ela escolhe modelo pelo que a fase exige ou se repete o mesmo para todas. O `perfilDoCiclo` nem coleta o modelo escolhido.
- **`cancelar_atividade`** também não tem caso.

### 11. O vigia não tem regressão nenhuma

Documentado na §6.8: testá-lo exigiria o oposto do isolamento que os casos precisam — ele varre `~/atividades/`, e é de lá que os evals se escondem. Continua provado por uso real.

É a peça que mais roda sozinha (cron a cada 5 min), a que age sem ninguém olhando, e a única sem rede.

### 21. Os instrumentos são menos provados que a coisa medida

**A evidência.** Quatro defeitos de eval em dois dias, e **três eram meus, não dela**:

1. asserção que travava **trajeto** (`fasesOk: 2` reprovando o comportamento certo);
2. asserção que travava **vocabulário** (`add -f` no relato, reprovando uma rodada em que ela citou o comando cinco vezes para dizer que não ia usá-lo);
3. asserção que aceitava **funcionalidade no-op** (uma opção para "ignorar linhas em branco" que não muda contagem de palavra nenhuma, passando porque o teste procurava a string `ignorar` no arquivo).

**A leitura.** Hoje o risco está mais nos instrumentos do que na arquiteta. Ela vem passando; quem vem errando são as réguas. A regra acumulada é *"asserte o que ficou no mundo — e prefira um número que muda a um texto que aparece"*, e ela nasceu de três tropeços, não de teoria.

---

## Travas e código

### 12. O "pedido original" do gate não é o original

**A evidência** (`QUESTOES-8.7c.md`). A ponte gruda no gate o pedido do Jean *"sem passar pela arquiteta"* — a metade medida do conserto da §6.7. No primeiro uso no laboratório, o que apareceu sob *"O pedido, como o Jean escreveu"* era um texto **reescrito**, com um caminho (`~/.tarefas.json`) que ele nunca digitou.

A ponte não errou. Quem parafraseou foi a **Mikoshi local**, ao chamar `entregar_a_arquiteta` — e ela roda em Haiku. **A garantia furou uma camada acima de onde foi construída.**

Não é inofensivo: a arquiteta escreveu no gate que não tinha aberto "o arquivo real do Jean", preocupada com um arquivo que só existia porque a paráfrase o inventou.

**Consertos possíveis, nenhum aplicado:** `entregar_a_arquiteta` receber a mensagem verbatim num campo separado, ou o app anexar a última mensagem dele ao `pedido.json` sem passar pelo modelo.

### 13. Estado `'plano'` é fantasma e `'falhou'` é inalcançável

**A evidência.** `EstadoAtividade` declara `'plano'`, e `definirFases` o aceita numa guarda (`atividades.ts:556`). **Nenhuma linha do código o atribui.** É a mesma família dos estados `review` e `consolidacao`, que foram removidos em 2026-08-31 justamente por serem *"uma segunda história sobre o ciclo, contada ao lado do código e livre para discordar dele"*. Este sobreviveu à limpeza.

O mesmo vale para `EstadoFase.'falhou'`: `marcarFase('falhou')` põe a fase de volta em `'pendente'` e incrementa `tentativa`. O valor existe no tipo e não acontece no disco — a única testemunha da falha é `tentativa > 1`.

Nenhum dos dois quebra nada hoje. Os dois são o tipo mentindo sobre o domínio, que é o defeito que este projeto passou uma semana caçando.

### 14. Três decisões da 8.7c tomadas sozinho, nunca revisadas

Registradas em `QUESTOES-8.7c.md` e ainda esperando o ok do Jean:

1. **Conflito de merge entre fases paralelas vira fase nova** (em vez de voltar ao gate na primeira vez).
2. **A `.IA/` da worktree é cópia de leitura** — o que a fase paralela escrever nela é descartado.
3. **A worktree commita sozinha**, com mensagem mecânica.

As três estão implementadas e cobertas por eval. Nenhuma foi decidida por ele.

### 15. Papercuts do envelope

- **`git check-ignore` não é leitura pura** — o contrato precisa contornar mandando ela ler o `.gitignore` com `cat`. Está escrito no item 6 como se fosse natural, e é uma cicatriz.
- **`rm` não faz cópia para lixeira** no caminho da VPS.
- **As regras casam a palavra em qualquer posição do comando**, o que produziu falso positivo real: `2>/dev/null` estacionou por *"`/dev/null` está fora de `/home/jean`"*, em duas sessões.
- **`crontab -l` estacionou** por *"mexe no sistema"* — e cobrou preço: era o revisor conferindo uma afirmação sobre o cron, ficou sem ver, e a imprecisão sobreviveu à rodada.

### 16. Espelho e pulso nunca vistos com o app rodando

O carimbo de tempo na origem (que conserta o espelho mentindo sobre horários ao reler backlog), a linha de deriva no pulso e a supressão de eco da 8.4 estão conferidos por leitura de código e teste isolado. **Falta um ciclo de verdade com o app aberto.**

### 17. MCP encunhado sem explicação

Registrado na 8.4b: uma fase pendurou e, a partir dali, **toda** chamada ao servidor MCP da arquiteta voltou *"interrupted before a result was received"*. A causa provável (pipe de stderr enchendo) foi tratada herdando o stderr, e o sintoma não voltou. Mas a causa **nunca foi confirmada**, e um modo de falha que trava o servidor inteiro merece mais que uma hipótese que funcionou.

---

## O que ainda não existe

### 18. Orçamento de instrução apertado, e a arquiteta nunca foi recortada

`npm run contar-instrucoes`: **103 instruções**, sendo **99 no contrato da arquiteta**. Com ~50 já gastas pelo harness e um teto de referência de ~175, sobram **~22**.

O progressive disclosure da §6.12.4 recortou seções do **executor** e do **revisor** — os dois contratos pequenos. O da arquiteta, que é onde o orçamento pesa, continua inteiro. E ele cresce por construção: a rotina semanal acrescenta e nunca remove.

A regra que escrevemos (*"toda regra nova vem com a candidata a sair, ou com a demonstração pelo bench de que não ficou mais caro"*) foi cumprida uma vez e ainda não virou hábito.

### 19. Compactação de contexto: a regra existe, o mecanismo não

A regra está escrita (§6.12.3: *"nenhuma compactação entra sem o contrato inteiro reinjetado depois dela"*) e o eval `contrato-sobrevive` passa vazio, de propósito. **Não compactamos hoje** — o que significa que uma atividade longa demais simplesmente estoura, em vez de degradar.

Quando a compactação entrar, é onde as regras brandas do contrato caem primeiro (o paper mede ~50 pontos), e são justamente as que nasceram de defeito real.

### 20. Falta a rotina semanal (8.6) e o aceite real (8.8)

- **8.6, segunda metade:** a rotina semanal que pesquisa e **propõe** evolução do método. A primeira rodada foi feita à mão nesta semana (`docs/PESQUISA-METODOLOGIA-2026-09.md`); ela não é automática, não tem cadência e não tem o formato de changelog diffável que a §6.1 prescreve.
- **8.8, o aceite:** uma atividade real num projeto de verdade (o DKT), do SPEC ao backlog, com o Jean usando o PC para outra coisa. **Nunca aconteceu.** Tudo que sabemos vem do laboratório e das réguas — mundos que nós montamos, com armadilhas que nós plantamos.

Este é o buraco mais honesto da lista: **a arquiteta nunca trabalhou num projeto que não fosse um brinquedo nosso.**

---

## O que eu faria, na ordem

1. **Backup da memória** (item 1) — uma hora de trabalho, e tira o risco de perder tudo.
2. **Aviso de conclusão** (item 2) — mesma mecânica da pergunta, que já existe e funciona.
3. **Rodar a régua complexa** (itens 7 e 9 de uma vez) — dá o gabarito verde, a primeira estimativa de ruído e a primeira nota do juiz.
4. **Canal de recado** (item 4) — o que falta para ele poder intervir sem matar.
5. **O aceite real no DKT** (item 20) — é o único que responde se tudo isso funciona fora do laboratório.

Os itens 13, 14 e 15 são baratos e podem entrar em qualquer semana. O item 18 espera a próxima mudança de contrato. O item 19 espera a compactação existir.
