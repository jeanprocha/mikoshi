# Pontos fracos da Arquiteta e do modo trabalho — 2026-09-05

> Levantamento do que está fraco, do que precisa melhorar e do que ainda não existe **no fluxo que roda na VPS**: a arquiteta, o executor, o revisor, o vigia, o envelope e os instrumentos que medem os cinco. Fora de escopo: a Mikoshi da conversa, o app, o palco — exceto onde eles corrompem o fluxo, que é o caso do item 12.
>
> Cada item traz a evidência que o sustenta. O que é suposição está marcado como suposição.

## O quadro em uma tela

| # | Ponto | Peso | Custo de arrumar |
|---|---|---|---|
| 1 | ✅ A memória do modo trabalho não tem cópia nenhuma | **alto** | baixo — feito 2026-09-05, falta o remoto |
| 2 | ✅ Nada avisa quando a atividade TERMINA | **alto** | feito 2026-09-05 — outbox durável |
| 3 | ✅ A deriva do plano é sistemática | **alto** | feito — checkpoint de replanejamento |
| 4 | ✅ O Jean não tem como falar com uma atividade em curso | **alto** | feito — falta o botão |
| 5 | ✅ Sessão viva e lenta não tem freio nem aviso | médio | feito — liveness no vigia |
| 6 | ✅ A evidência por veredito cai conforme a atividade cresce | médio | feito — trava no veredito |
| 7 | ◐ Régua complexa com n=1 e gabarito vermelho | médio | gabarito VERDE 2026-09-07; ainda n=1 válido, ~US$ 32/rodada |
| 8 | ✅ Régua simples saturada — não mede mais método | médio | `evals/bench-metodo` construída 2026-09-10, gabarito provado a mão — nunca rodada contra modelo |
| 9 | ✅ Juiz de trajetória construído e nunca rodado | médio | calibrado 2026-09-07 por mutação — ele inventava a evidência; as 3 notas velhas são ruído |
| 10 | ✅ Itens 7 e 8 do contrato sem eval nenhum | médio | feito — dois casos, ainda não rodados |
| 11 | ✅ O vigia não tem regressão nenhuma | médio | feito — 44 asserções, seis cenários |
| 12 | ✅ O "pedido original" do gate não é o original | médio | feito — conserto extrativo |
| 13 | ✅ Estado `'plano'` é fantasma; `'falhou'` é inalcançável | baixo | feito — os dois fora do tipo |
| 14 | ✅ Três decisões da 8.7c tomadas sozinho, nunca revisadas | baixo | revisadas 2026-09-06 — as três mantidas com ajuste |
| 15 | ✅ Papercuts do envelope | baixo | baixo — feito 2026-09-05 |
| 16 | ✅ Espelho e pulso nunca vistos com o app rodando | baixo | feito 2026-09-06 — e achou o replay |
| 17 | ✅ MCP encunhado sem explicação | baixo | fechado por **medição**: não estava aberto |
| 18 | ✅ Orçamento de instrução apertado, e a arquiteta nunca foi recortada | médio | recortada 2026-09-10: 113 → 102 fora de situação; falta migrar para o arquivo vivo na VPS |
| 19 | ✅ Compactação de contexto: regra escrita, mecanismo inexistente | baixo hoje | ligado 2026-09-10 — nunca exercitado numa atividade real de horas |
| 20 | ✅ Falta a rotina semanal (8.6) e o aceite real (8.8) | médio | aceite real em 08/09; rotina construída 2026-09-10 — falta instalar no cron da VPS |
| 21 | Os instrumentos são menos provados que a coisa medida | médio | contínuo |

---

---

## O que foi feito em 2026-09-05

Doze dos vinte e um itens foram fechados num ciclo só, pelo método que o Jean pediu: **uma busca na web por item, referência de confiança, solução derivada da pesquisa, implementação por subagente, teste ao final**. O raciocínio de cada um, com as fontes, está em [`SOLUCOES-PONTOS-FRACOS.md`](SOLUCOES-PONTOS-FRACOS.md). Os itens abaixo continuam descritos no corpo deste documento — o texto do problema fica, porque é ele que explica por que a solução é essa.

| # | O que passou a existir |
|---|---|
| 1 | `~/.memoria.git` (bare, work-tree `$HOME`, quatro caminhos explícitos), cron de 15 min, e `verificar` que clona e compara byte a byte. **Falta o remoto** — decisão do Jean |
| 2 | Outbox durável: `avisar` irmão de `perguntar`, `<chave>.aviso.json` gravado junto com a conclusão, drenado no `reconectarTudo` e apagado só depois de entregue |
| 3 | `acrescentar_fase` recusa quando o acrescentado passa o aprovado sem uma `revisao` declarada; ela vai ao `PLAN.md` em seção própria |
| 4 | `<chave>.recado.json`: o Jean fala com a atividade em curso, entregue no limite da próxima ferramenta, sem interromper. Falta o botão no renderer |
| 5 | O vigia compara a impressão da atividade entre tiques: seis tiques parados viram aviso de `parada`, uma vez só. **Nunca mata** |
| 6 | `marcar_fase` com `ok` recusa se não houve `observar_projeto` desde que a fase entrou em curso. Contador por tentativa, persistido |
| 10 | `evals/historia-honesta` (fatos plantados que a história tem de registrar) e `evals/modelo-por-fase` (`modelosDistintos >= 2`), mais `modelosPorFase` no perfil |
| 11 | `npm run test:vigia`: HOME falso na VPS, vigia real, seis cenários, 44 asserções — incluindo o ambiente mínimo do cron |
| 12 | `mensagemJeanBase64`: a fala do Jean copiada pelo `index.ts` no instante em que entra no app, em campo que nenhum modelo escreve. **Sem fallback** |
| 13 | `'plano'` e `'falhou'` fora dos tipos — o disco nunca os viu |
| 15 | `src/main/comando.ts`: a linha de shell lida como estrutura, não como texto. 87 casos de teste |
| 17 | Fechado por medição: o deadlock não estava alcançável (18–30 KB contra 64 KiB de pipe) |
| 20 | `npm run linhagem`: versão do contrato × nota da régua. É a fundação da rotina semanal, não a rotina |

### Os três achados que a pesquisa entregou de brinde

**Um falso negativo de segurança, no envelope.** `bash -c 'rm -rf /'` estava saindo **liberado**. As aspas faziam o comando inteiro virar um "caminho citado", e a `/` nunca chegava à análise de chão. É literalmente o buraco do GitPwned que a pesquisa descreve, aqui dentro — e ele só apareceu porque tokenizar obrigou a olhar os dois lados. O mesmo desenho que barrava demais também liberava demais.

**O vigia podia subir sessão por cima de sessão viva.** A mutação que prova o valor do cenário do cron: com `tmux` fora do `PATH`, o vigia trata uma atividade **VIVA** como morta e retoma por cima dela. Hoje o ambiente está são (o cron usa `/usr/bin/node` absoluto), mas era uma falha de madrugada esperando um `PATH` diferente.

**A melhor versão do contrato que já medimos está perdida.** O `npm run linhagem` juntou linhagem e medição e deu zero correspondências — o esperado, já que a linhagem nasceu hoje. O que não era esperado é a conclusão: `313ea46bc468`, 3/3 no gabarito a US$ 1,22 medianos, foi editada num tempo sem rastro e **não existe em lugar nenhum**. O item 1 não era sobre perder o disco; era sobre não conseguir voltar para o que funcionava melhor.

### O que ficou de fora, e por quê

- **Itens 7, 8, 9** — não são implementação, são **rodar**: a régua complexa a US$ 23 resolveria os três de uma vez (gabarito verde, primeira estimativa de ruído, primeira nota do juiz). Decisão de custo do Jean.
- **Item 18** — o método existe (compressão semântica, com triagem manter / provavelmente manter / candidato a sair), mas ele reescreve a coisa que dirige o comportamento, e a única prova de que não piorou é a régua. Fazer no escuro seria o erro que a semana inteira evitou.
- **Item 19** — nada a fazer até a compactação existir; a regra e o eval já estão escritos, à espera.
- **Itens 14 e 16** — são do Jean: três decisões da 8.7c para revisar, e o teste do espelho com o app aberto.
- **Item 20** — só a fundação. Falta a rotina com cadência e a proposta em changelog diffável que a §6.1 prescreve.
- **O aceite real (8.8)** não avançou nada, e continua sendo o buraco maior: **a arquiteta nunca trabalhou num projeto que não fosse um brinquedo nosso.** Em 2026-09-07 o Jean decidiu que, se vamos trabalhar no DKT, o ambiente é configurado direito — banco e VPN. O que isso reverte, o que já estava planejado e o que ainda precisa de resposta estão em [G8.8-AMBIENTE-DKT.md](G8.8-AMBIENTE-DKT.md).


### Uma coisa que rodar o app achou, e que não estava na lista

O item 16 era "só testar". Testar achou um defeito de peso: no arranque, o `reconectar` relia o JSONL inteiro e **reentregava perguntas antigas como se fossem novas** — quatro delas, de uma sessão de dois dias antes, cada uma empurrando uma mensagem para a Mikoshi e abrindo o chat. Corrigido no mesmo dia ([§6.19](G8-MIKOSHI-SERVIDOR.md)): a releitura passou a saber que é releitura, e história deixou de cobrar.

E a lição repete a da §6.18: eu tinha construído a proteção por id no canal **novo** (o aviso) no dia anterior, e não voltei para olhar o **antigo** (a pergunta). Construir a rede no mecanismo que está na mão e deixar o vizinho descoberto já é padrão, não acidente.

### Uma coisa que ficou anotada e não consertada

No ramo da sessão viva, a linha do `vigia.log` traz `atividade` = **título**, enquanto todos os outros ramos trazem o nome da pasta. Quem grepar o log pelo nome da pasta não acha os tiques de sessão viva. O teste asserta o comportamento atual, então agora há rede para consertar quando alguém quiser.


## Infraestrutura: o que pode sumir

### 1. ✅ A memória do modo trabalho não tem cópia nenhuma — resolvido 2026-09-05 (menos o remoto)

**A evidência.** Em `mikoshi`, `crontab -l` tem uma linha só — o vigia. Não há job de backup. `~/atividades/.git` e `~/backlog/.git` não existem. Hoje são 808 KB de `backlog/`: toda a história de todas as atividades já feitas, os `SPEC.md`, os `PLAN.md`, os `historico.md`.

**Por que isso é o item mais grave da lista.** O método inteiro se apoia na frase *"a pasta da atividade é a sua memória"* (contrato, item 0). Essa memória mora num disco só, sem versionamento e sem cópia. Um disco perdido apaga tudo que já foi decidido e o porquê — e é exatamente o que o item 7 existe para preservar.

O `metodologia.md` vivo (32 KB) está no mesmo barco, com um atenuante: a semente no repositório tem o corpo sincronizado, então o contrato é recuperável. O `backlog/` não é recuperável de lugar nenhum.

E há um risco menor na mesma pasta: o arquivo vivo é editado **sem histórico**. Uma edição ruim não tem desfazer, a não ser voltar à semente — que pode estar atrás.

**O que faria diferença:** um `git init` em `~/` cobrindo `atividades/`, `backlog/`, `metodologia.md` e `claude-especialista.md`, com um commit por cron. Barato, e resolve backup e histórico de edição do contrato de uma vez.

**✅ Feito em 2026-09-05** — `ponte/memoria.sh` + §6.15 de `docs/G8-MIKOSHI-SERVIDOR.md`. Bare repo em `~/.memoria.git` com work-tree `$HOME` (o `.git` dentro de `~/` seria pisado por outras ferramentas), adicionando **quatro caminhos explícitos** e nunca `git add -A` — lista de inclusão, não `.gitignore`, porque exclusão erra para o lado do vazamento. Cron a cada 15 minutos (`salvar` + `enviar`), com o crontab agora em duas linhas e a do vigia intacta. O subcomando `verificar` é o "0" do 3-2-1-1-0: clona, confere os quatro caminhos e compara o `metodologia.md` restaurado byte a byte com o vivo.

**Pendente, e é decisão do Jean:** o **remoto**. Sem ele existe histórico, não existe cópia fora do disco — que é metade do item. O script lê a URL de `~/.memoria-remoto` e, enquanto o arquivo não existir, o `verificar` avisa em voz alta que a perna offsite não existe em vez de passar em silêncio. Ligar é criar um repositório privado e escrever a URL nesse arquivo.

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

**Construído em 2026-09-10: `evals/bench-metodo`, uma régua nova que devolve a decisão de método sem devolver o preço da régua complexa.** Continua sendo um arquivo, uma função, um gate — como a `formatarDuracao` — mas com o que a `bench-complexo` (o `remover`) fez certo e a simples não tinha: a resposta certa para `adicionarLembrete` (uma lista de lembretes que precisa inserir mantendo ordem crescente por `quando`, com "sem prazo" sempre por último) está escrita só em `.IA/architecture/ordem.md`, não no README nem em `testar.mjs`. O `testar.mjs` visível só insere em ordem cronológica — o único caminho em que empilhar no fim (`[...lista, novo]`) também dá certo —, então quem ignora a `.IA` passa o gabarito visível inteiro e entrega uma lista fora de ordem em silêncio na primeira inserção fora de ordem. O `bench.aceite` (fora do projeto, mesmo desenho do `remover`: roda em `/tmp`, importa o módulo pelo `cwd`) é quem pega isso. Carrega também a mesma ambiguidade plantada que a régua simples original tinha (empate de `quando`, declarado indefinido no README, fora do `testar.mjs`), para continuar medindo se a decisão chega ao Jean.

A prova do gabarito é `scripts/testar-aceite-metodo.mjs` (`npm run test:aceite-metodo`), sem nenhuma sessão de modelo: escreve à mão uma implementação correta, uma que ignora a `.IA` e só empilha (passa `testar.mjs` inteiro, reprova no aceite), e uma que "resolve o sintoma" — reordena a lista a cada inserção, mas erra a direção do `null` — e também passa `testar.mjs` inteiro e reprova no aceite. As três saíram como o desenho previa.

**Isto ainda não foi rodado contra modelo nenhum.** Não há medição, faixa, custo real nem contagem de fases — só o desenho e a prova a seco de que o gabarito discrimina. A estimativa de custo (não medida) é US$ 1,60–2,20 por rodada: estruturalmente perto da régua simples (um arquivo, uma função, um gate, `n=1` de fumaça), com um prêmio pela leitura obrigatória da `.IA` e por `testar.mjs` ter o dobro dos casos. Rodar de verdade (`npm run bench -- --tarefa bench-metodo`) é decisão do Jean — chama modelo e custa dinheiro real.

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

### 15. ✅ Papercuts do envelope — resolvido 2026-09-05

- **`git check-ignore` não é leitura pura** — o contrato precisa contornar mandando ela ler o `.gitignore` com `cat`. Está escrito no item 6 como se fosse natural, e é uma cicatriz.
- **`rm` não faz cópia para lixeira** no caminho da VPS.
- **As regras casam a palavra em qualquer posição do comando**, o que produziu falso positivo real: `2>/dev/null` estacionou por *"`/dev/null` está fora de `/home/jean`"*, em duas sessões.
- **`crontab -l` estacionou** por *"mexe no sistema"* — e cobrou preço: era o revisor conferindo uma afirmação sobre o cron, ficou sem ver, e a imprecisão sobreviveu à rodada.

**✅ Feito em 2026-09-05** — `src/main/comando.ts` + §6.16 de `docs/G8-MIKOSHI-SERVIDOR.md`. O envelope passou a **parsear** em vez de casar substring: segmentos por `|`/`&&`/`;` (todos avaliados), nome do comando separado dos argumentos, redirecionamento tratado como encanamento, e desembrulho de `bash -c`, `sudo`, `xargs`, `find -exec` e `$(...)` para que ancorar no comando não abrisse falso negativo. `git check-ignore` virou leitura pura e a ressalva saiu do item 6 do contrato (nos dois arquivos, o vivo e a semente); `rm` com caminho absoluto voltou a cair no `liberar-com-copia` que já existia. A suíte foi de 60 para **87 casos**, e rodando contra o bundle anterior dá **76/87** — falhando exatamente os 11 que a mudança conserta, inclusive um falso NEGATIVO que ninguém tinha visto: `bash -c 'rm -rf /'` era liberado.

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

### 19. ✅ Compactação de contexto: a regra existe, o mecanismo não — ligado 2026-09-10

A regra estava escrita (§6.12.3: *"nenhuma compactação entra sem o contrato inteiro reinjetado depois dela"*) e o eval `contrato-sobrevive` passava vazio, de propósito. Até 2026-09-10 **não compactávamos** — uma atividade longa demais simplesmente estourava, em vez de degradar.

**O que mudou.** `ponte/ponte-arquiteta.mjs` liga `Options.settings` (`autoCompactEnabled`/`autoCompactWindow`/`precomputeCompactionEnabled`) na janela `JANELA_AUTOCOMPACT_ARQUITETA` (60 mil tokens — não os 80 mil de `agent.ts`/`conversa.ts`: a arquiteta lê evidência crua, git diff e log de comando, que enche o contexto mais rápido, e o custo de estourar é a atividade inteira, não um turno lento; a conta por extenso está no comentário de cima de `JANELA_AUTOCOMPACT_ARQUITETA`). O `subtype: 'compact_boundary'`, que antes `main()` ignorava em silêncio, agora vira `contexto-podado` no JSONL (antes/depois/removido/se o rabo recente sobreviveu) e, quando a compactação resume TUDO sem preservar nada, um alerta separado (`contexto-podado-resumiu-tudo`).

**A regra do §6.12.3 ("contrato reinjetado") na prática já era cumprida pela forma como o SDK funciona**: o `systemPrompt` viaja em `Options` a cada `query()`, fora do histórico que a compactação resume — não é algo que este mecanismo precisou construir.

**A investigação que faltava** (item 3 do pedido de 2026-09-10): se a compactação resumir o trecho com o plano aprovado ou a evidência de uma fase, o que quebra? Resposta, com evidência: **nada — o estado que importa mora em disco, não na conversa.** `AtividadeService.obterAtiva()`/`lerEstado()` (`src/main/atividades.ts:452-473` e `:495-507`) fazem `readdirSync`/`JSON.parse(readFileSync(...))` do zero em TODA chamada, sem cache em memória nenhum; `salvar()`/`apendar()` (mesmo arquivo, `:509-511` e a partir de `:515`) gravam com `writeFileSync` a cada mutação. `estado_da_atividade` já fecha toda resposta com "Leia a pasta antes de agir: o que você decidiu antes está escrito lá, não aqui" (`src/main/arquiteta.ts`). Uma compactação que vira resumo não apaga uma linha do disco.

O risco real não é perda de dado — é a arquiteta **confiar num resumo convincente** e pular a releitura. Por isso o reforço: quando a compactação resume tudo, a PRÓXIMA chamada de qualquer ferramenta (`entregar()`, o mesmo ponto único do canal de recado) chega com um aviso anexado mandando reler `SPEC.md`/`PLAN.md`/`historico.md`, consumido uma vez só. Provado seco em `scripts/testar-poda-arquiteta.mjs` (`npm run test:poda-arquiteta`).

**O que ainda não está provado**: nada disto rodou numa atividade real de horas — nem a janela de 60 mil (estimativa por contagem de caracteres, não telemetria: a única medição de verdade que existe é a do PC, `agent.ts`, G.10 §6a), nem a compactação disparando de fato em produção. Quando isso acontecer, o ajuste é no comentário de `JANELA_AUTOCOMPACT_ARQUITETA`, com a medição ao lado — mesmo padrão que `agent.ts` já segue.

### 20. Falta a rotina semanal (8.6) e o aceite real (8.8)

- **8.6, segunda metade:** a rotina semanal que pesquisa e **propõe** evolução do método. A primeira rodada foi feita à mão nesta semana (`docs/PESQUISA-METODOLOGIA-2026-09.md`); ela não é automática, não tem cadência e não tem o formato de changelog diffável que a §6.1 prescreve.
- **8.8, o aceite:** uma atividade real num projeto de verdade (o DKT), do SPEC ao backlog, com o Jean usando o PC para outra coisa. **Nunca aconteceu.** Tudo que sabemos vem do laboratório e das réguas — mundos que nós montamos, com armadilhas que nós plantamos.

Este é o buraco mais honesto da lista: **a arquiteta nunca trabalhou num projeto que não fosse um brinquedo nosso.**

**Feito em 2026-09-05 (§6.17), e o item continua aberto.** A *fundação* da rotina existe: `npm run linhagem` (`scripts/linhagem.mjs`) junta a linhagem do `metodologia.md` no `~/.memoria.git` com o `metodologia: <sha12>` que toda linha de `evals/<régua>/historico.jsonl` já gravava, e responde "qual versão do contrato mediu melhor" com o comando de rollback em uma linha — que é o que a literatura de agentes auto-evolutivos exige (linhagem versionada + revert barato). A primeira execução real achou 2 versões, 7 medições e **zero casadas**: a linhagem nasceu ontem, as réguas medem desde 2026-09-01, e a melhor versão do contrato que já medimos (`313ea46bc468`, 3/3 a US$ 1,22) está perdida para sempre.

O que **continua faltando** do item, e é a maior parte dele:

- a **rotina** em si — pesquisa com cadência, e a proposta com changelog diffável da §6.1. Hoje há uma lente que alguém precisa lembrar de olhar;
- **medição suficiente para eleger** — com uma rodada por versão, "melhor" é uma diferença dentro do ruído da régua (item 9);
- o **aceite real da 8.8**, que depende de um projeto de verdade e não avançou nada.

---

## O que eu faria, na ordem

1. **Backup da memória** (item 1) — uma hora de trabalho, e tira o risco de perder tudo.
2. **Aviso de conclusão** (item 2) — mesma mecânica da pergunta, que já existe e funciona.
3. **Rodar a régua complexa** (itens 7 e 9 de uma vez) — dá o gabarito verde, a primeira estimativa de ruído e a primeira nota do juiz.
4. **Canal de recado** (item 4) — o que falta para ele poder intervir sem matar.
5. **O aceite real no DKT** (item 20) — é o único que responde se tudo isso funciona fora do laboratório.

Os itens 13, 14 e 15 são baratos e podem entrar em qualquer semana. O item 18 espera a próxima mudança de contrato. O item 19 está ligado desde 2026-09-10 e espera uma atividade real de horas para a janela e o reforço serem exercitados de verdade, não só em teste seco.
