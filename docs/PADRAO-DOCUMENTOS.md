# Padrão dos textos da task

Como escrever os textos que uma sessão gera ao conduzir uma task: a avaliação, as dúvidas, o plano, a conclusão, o roteiro de
teste, o ajuste resolvido, o pedido de atividade e o comentário. Vale para todas as sessões e todos os projetos do Jean.
Os moldes de Plano, Conclusão e Roteiro são os que o Jean fixou em 09/12/2026 nas tasks da Reforma Tributária; os outros saíram
dos textos reais de dezembro de 2026. Decidido pelo Jean em 23/12/2026.

Não é deste padrão: o `SPEC.md` e o `PLAN.md` de uma atividade (skill `padrao-spec-plan`), a documentação do projeto (skill
`padrao-ia`) e os relatórios das sessões da própria Mikoshi.

## 1. Regras de todos os textos

1. **Um arquivo `.md` por texto, na pasta de textos do projeto** (§3), nunca na pasta temporária da sessão, que se perde.
2. **Nome `<tipo>-<card>[-<sufixo>].md`**, minúsculo, sem acento, com hífen: `conclusao-22690-entrega-1.md`. O tipo vem primeiro.
   Projeto sem card usa um assunto curto no lugar do número.
3. **Texto que vai para o card abre com as menções do projeto** (§3), sozinhas na primeira linha. Projeto sem menções: a linha não existe.
4. **Do código, cite arquivo e função ou método** (`fiscal.php::regraIbsCbsVale`), nunca número de linha: a linha muda e quem revisa perde tempo.
5. **Linguagem de quem revisa e testa, não de quem codou:** o que muda na tela, na nota, no relatório. Frase curta.
6. **Sem host, IP, senha, token ou nome de base de cliente.**
7. **Leia o card antes de escrever**, começando pelo último comentário: não pergunte o que já foi respondido.
8. **Exemplo com número** sempre que ajuda (valor, quantidade, resultado). Diga quando o valor é fictício.
9. **Reescrever substitui o arquivo.** Sufixo novo só quando é outro texto: rodada 2, entrega 2, correção.
10. **Confira antes de entregar** (§5) e diga ao Jean o caminho do arquivo e o que ele faz com ele: colar no card, responder, aprovar.

## 2. Qual texto em cada momento

| Momento | Texto | Quem lê |
|---|---|---|
| Chegou uma task | Avaliação (§4.1) | O Jean |
| Ficou dúvida que o time decide | Dúvidas (§4.2) | O time |
| Porte médio ou grande, dúvidas fechadas | Plano (§4.3), publicado no card antes de qualquer código | O time |
| Vai abrir atividade na Mikoshi | Pedido de atividade (§4.8) | A PO da atividade |
| Entregou, depois do merge | Conclusão (§4.4) e Roteiro de teste (§4.5): dois arquivos, dois comentários | O time |
| Ajuste simples, que foi sem Plano | Conclusão e roteiro juntos (§4.6): um arquivo, dois comentários | O time |
| O time devolveu e o ajuste foi feito | Ajuste resolvido (§4.7) | O time |
| Resposta pontual a alguém do time | Comentário (§4.9) | O time |

- Card novo segue esta ordem: **avaliação**, sempre; com pergunta em aberto, **dúvidas**, e nada se executa até a resposta; porte
  médio ou grande, **plano**, aprovado no card antes de codar; no fim, **conclusão** e **roteiro de teste**.
- Card que volta com ajuste dentro do que já foi aprovado segue direto e fecha com o "ajuste resolvido" (§4.7).
- O time espera **quatro textos** de todo card, e faltar um deles é regressão: as **dúvidas** (as perguntas de entendimento),
  sempre que houver pergunta; o **plano**, pelo porte; a **conclusão**, sempre; e o **roteiro de teste**, sempre que o time
  consegue repetir o teste no ambiente de teste. Sem roteiro (nada visível para testar), a conclusão diz por quê em O QUE FALTA TESTAR.
- Enquanto houver dúvida aberta, só o texto de dúvidas é entregue: o plano espera e nenhum código é escrito.
- Plano depois do fato não se publica: task concluída sem plano leva só Conclusão e Roteiro.
- O roteiro não vai dentro da Conclusão. As duas exceções são o arquivo "juntos" (§4.6) e o ajuste já provado (§4.7).
- Teste que não provou tudo: saem Conclusão e Roteiro do mesmo jeito. O que não foi provado vai em "Provados só por leitura" e em
  O QUE FALTA TESTAR, e o roteiro traz os testes pendentes.

### A régua de porte

| Porte | Critério | Caminho |
|---|---|---|
| **pequeno** | Um repositório, até uns 5 arquivos e 150 linhas, sem mudar regra de negócio nem valor que vai para nota, relatório ou banco, e sem decisão de desenho | Segue direto, sem plano |
| **médio** | Muda regra de negócio ou valor; ou passa de 5 arquivos ou de 150 linhas; ou há mais de um jeito razoável de fazer | Plano no card, aprovado antes de codar |
| **grande** | Mais de um repositório, contrato entre sistemas, estrutura de banco, ou atravessa telas e fluxos | Plano no card, com fases por repositório |

Na dúvida entre dois portes, vale o maior.

## 3. O que vem do projeto

O `CLAUDE.md` do projeto traz um bloco com este título e estes campos. Onde um molde diz `<menções>`, `<AMBIENTE>` ou `<branch>`, entra o valor dele.

```md
## Textos da task
- Menções: `@Fulano @Beltrana` (ou "nenhuma")
- Ambiente de teste: `<nome pelo qual o time o chama>`
- Branch: `<branch de trabalho>`
- Prova de sintaxe: `<o que se roda e em que versão, por repositório>`
- Pasta dos textos: `<caminho>`
```

Projeto sem o bloco: escreva sem menções, diga "ambiente de teste" por extenso e pergunte ao Jean a pasta na primeira vez.

## 4. Os moldes

### 4.1 Avaliação — `avaliacao-<card>.md`

Para o Jean decidir o caminho da task. Abre pela resposta, não pelo histórico. Não traz fases: isso é do Plano.

```md
# Avaliação da <card> — <título curto do card>

Avaliação feita em <data>, sobre a branch `<branch>` de <repositórios>. <O que não deu para olhar, e por quê.>

## 1. Resposta curta
- **Tamanho:** <onde mexe e onde não mexe>.
- **Complexidade:** <o que torna a task simples ou difícil, em uma linha>.
- **Risco:** <o que pode se perder ou quebrar, em uma linha; "nenhum", se for o caso>.

Porte: <pequeno | médio | grande> — <o critério da régua que decidiu, em uma frase>

Próximo passo: <segue direto | plano para o time aprovar | dúvidas para o time responder>

## 2. O que o código faz hoje
### 2.1 <o fato, em poucas palavras>
- <`arquivo::método` e o que ele faz>
- Consequência: <o que isso significa para a task>

## 3. Onde mexer
- <repositório, `arquivo::método`, o que muda>

## 4. O que pode se perder e como evitar
- <o risco e a guarda>

## 5. Proposta de entrega
- <as entregas, na ordem; como provar cada uma; o que fica para depois do merge>

## 6. Perguntas
1. **Para o Jean — <assunto>:** <a pergunta, com a sugestão>
2. **Para o time — <assunto>:** <uma linha; o texto completo vai nas Dúvidas>

## 7. Dificuldades e pendências previstas
- <o que pode dar trabalho; o que vai ficar de fora e virar pendência; "Nenhuma." se não houver>
```

### 4.2 Dúvidas — `duvidas-<card>[-rodada-<N>].md`

Para o time responder antes do plano. Uma pergunta por bloco, na forma dúvida, exemplo, sugestão. Os três rótulos são sempre esses.

```md
<menções>

# Task <card>: dúvidas antes do Plano[, rodada <N>]

<data>. <O que foi lido: código, card, norma.> O que achamos:

- <achado, em linguagem de negócio>
- <achado>

Exemplo usado nas dúvidas: <produto e valores>. <"Valores fictícios", se forem.>

## O que a rodada <N-1> fechou      (só da rodada 2 em diante)
- <o ponto, a resposta e quem respondeu>

---

## 1) <a pergunta, em poucas palavras>

**Dúvida:** <uma pergunta que se responde com sim, não ou uma escolha>

**Exemplo:** <o caso com números: o que acontece em cada resposta>

**Sugestão:** <o que recomendamos e por quê; o que muda de tamanho se a resposta for a outra>

---

## De onde vem cada ponto      (opcional: quando o time vai querer conferir a fonte)
- 1: <card, comentário de quem e de quando; norma; `arquivo::método` lido>
```

Régua: cada pergunta traz o contexto, as opções e a recomendação (na **Sugestão**), para o time responder com uma palavra.

O terceiro rótulo é **Sugestão**, não "Recomendação". Com mais de oito perguntas, uma tabela `# | Assunto | Para | O que preciso` vem antes do primeiro bloco.

### 4.3 Plano — `plano-<card>[-entrega-<N>].md`

Para o time aprovar no card antes de qualquer código. Os títulos são estes, em maiúsculas, nesta ordem.

```md
<menções>

# Task <card>: <o que entrega, em uma linha>

Card: <card>, "<título do card>". <Atende o quê e de quem, com data.> Muda <repositórios>. Nenhum código é escrito antes da aprovação deste plano no card.

## O QUE FOI DECIDIDO
1. **<A decisão, em negrito>.** <A explicação; quem aprovou, se veio do card.>

## POR QUE <O PROBLEMA ACONTECE HOJE>      (opcional: a causa, quando é correção)

## O QUE MUDA (confira arquivo e método na <branch> antes de codar)
a) **<Repositório>, <assunto>.**
- <`arquivo::método`; o que muda; o que não muda>

## SEQUÊNCIA DE DESENVOLVIMENTO (FASES)
Uma fase por vez, na ordem. Cada fase termina com a sua prova; a seguinte só começa depois.

### Fase 1 - <Repositório>: <assunto>
- **Entrega:** <itens do O QUE MUDA>
- **Prova:** <leitura do diff; a prova de sintaxe do projeto; script fora do sistema, se houver>

### Fase <N> - Fechamento
- **Entrega:** roteiro de teste para a equipe; o que mudou e o que não mudou, em linguagem de quem revisa; commit; documentação.
- **Prova:** review final do diff.

## FORA DO ESCOPO
- <o que fica de fora e onde está registrado>

## DIFICULDADES E PENDÊNCIAS PREVISTAS      (obrigatória; "Nenhuma." se não houver)
- <o que é>: <por que pode travar ou ficar para depois>

## COMO PROVAR
- <sintaxe; scripts; e, no <AMBIENTE>, depois do merge, os passos com o resultado esperado>

## PONTOS PARA O PLANO LEVAR AOS REVISORES
1. **<Revisor>, <assunto>:** <pergunta objetiva>

## FLUXO
- Plano publicado no card e aprovado antes de qualquer código.
- <Commits, merge e publicação, como o projeto faz.>

## MATERIAL DE APOIO (leitura; confira no código antes de usar)
- <comentários do card, commits, provas anteriores, documentação>
```

Régua: completo e descritivo. Quem lê entende, sem abrir o código, o que muda em cada arquivo e método, em que ordem, como será
provado e o que fica de fora.

Com duas entregas, cada uma é um `### Entrega <N>` dentro da SEQUÊNCIA, e as fases descem para `####`.

### 4.4 Conclusão — `conclusao-<card>[-<sufixo>].md`

Para o time, depois do merge. É texto de comentário: sem título `#`, com os rótulos em negrito e maiúsculas, nesta ordem.

```md
<menções>

Task <card> - conclusão[ <do quê: da entrega 1, da parte 2>]

**CAUSA**                     (só em correção de defeito, e sempre antes de ENTREGA)
<o que acontecia e por quê, em um parágrafo>

**ENTREGA**
- <Repositório>: commit(s) "<mensagem>" na <branch> (<hash>: <o quê>), <n> arquivos, <com ou sem atualização de banco>.
- <Repositório que não mudou>: sem mudança.

**O QUE FOI FEITO**
- **O problema:** <em linguagem de negócio>
- **<Assunto>** (`arquivo::método`): <o que mudou>

**O QUE FOI TESTADO**
- **Sintaxe:** <a prova de sintaxe do projeto>
- **No <AMBIENTE>, depois do merge** (<data>, <usuário>):

| Teste | Resultado |
|---|---|
| <o que se fez> | Passou. <número do documento, valores> |

Provados só por leitura do código, porque o <AMBIENTE> não permite mostrar:
- <item>

**O QUE FALTA TESTAR NO <AMBIENTE>**
Pelo roteiro de teste:
1. <item>

**PONTOS DE ATENÇÃO**         (obrigatória; "Nenhum." se não houver)
- <o que o time precisa saber e não está óbvio na entrega>

**DECISÕES**                  (opcional: só quando alguma decisão foi tomada durante o trabalho)
- <o que se decidiu> (decisão de <quem>, DD/MM/AAAA)

**PENDÊNCIAS REGISTRADAS**    (obrigatória; "Nenhuma." se não houver)
- P<n> — <título> — <por que importa> [importante]
- P<n> — <título> — <por que importa>

**PONTOS PARA DECIDIR**
1. **<Assunto>:** <o que está em aberto e a proposta>

**Recomendação:** <o que fazer com os pontos: confirmar aqui, task nova, registrar para depois>
```

Sem ponto em aberto, PONTOS PARA DECIDIR diz "Nenhum." e a Recomendação sai.

Régua: quem lê sabe o que foi entregue, o que foi provado e como, e o que merece atenção.

PONTOS DE ATENÇÃO, um por linha: comportamento que mudou além do que o card pedia; o limite do que foi provado (o que só vale para
certa empresa, configuração ou data); o que depende de dado ou de configuração para funcionar; o risco para o que já está em
produção. É aviso: não pede resposta, como PONTOS PARA DECIDIR, nem trabalho futuro, como PENDÊNCIA.

PONTOS PARA DECIDIR é o que o time precisa responder agora; PENDÊNCIA é o que ficou registrado para resolver depois. O `P<n>` é o
id que a plataforma deu ao registrar a pendência; as importantes vêm primeiro, marcadas `[importante]`.

### 4.5 Roteiro de teste — `roteiro-<card>[-<sufixo>].md`

Para quem testa repetir no ambiente de teste, sem precisar perguntar nada.

```md
<menções>

# Task <card>: roteiro de teste <do assunto> no <AMBIENTE>

<data>. Commit "<mensagem>" na `<branch>` do <repositório> (`<hash>`). <O outro repositório não mudou, ou mudou em quê.>

## O que este roteiro confirma
- <o que já foi rodado, e onde; o que este roteiro cobre>

## Antes de começar
1. <Como conferir que o <AMBIENTE> já recebeu o commit.>
2. <Empresa, usuário e configuração; por que essa.>
3. <A massa: produtos, documentos, uma tabela se forem vários.>

## Teste 1: <ação> (já rodado)
**Fazer:** <caminho de menu e ação>
**Esperado:**
- <resultado visível>
**Anotar:** <o que observar, se houver>

## Teste <N>: quem não deve mudar
**Fazer:** <a tela vizinha, a empresa que fica fora da regra>
**Esperado:** <nada muda>

## O que não dá para testar agora      (opcional: só quando há algo)
- <item e por quê>

## O que registrar na task
- <prints, números dos documentos, resultados>
```

Régua: passo a passo, com a massa, o caminho de menu, o valor a digitar e o resultado esperado de cada teste, e ao menos um
teste de "quem não deve mudar".

"(já rodado)" só entra no título do teste que a própria atividade já rodou no ambiente. Limpeza da massa, quando há, é a seção `## No fim`.

### 4.6 Conclusão e roteiro juntos — `textos-do-card-<card>.md`

Só em ajuste simples, que foi sem Plano. Um arquivo com os dois comentários, para o Jean colar um de cada vez. O primeiro é a
Conclusão do §4.4, inteira. O segundo é um roteiro curto: passos numerados, cada um com o que se espera. Se o teste pede massa,
várias telas ou "quem não deve mudar", o ajuste não é simples: saem os dois arquivos, cada um no seu molde.

```md
# Textos para o card <card> (dois comentários separados; sem Plano: ajuste simples)

## Comentário 1 — Conclusão

<menções>

Task <card> - conclusão <do quê>

**ENTREGA**
**O QUE FOI FEITO**
**O QUE FOI TESTADO**
**O QUE FALTA TESTAR NO <AMBIENTE>**
**PONTOS DE ATENÇÃO**               ("Nenhum." se não houver)
- <o que o time precisa saber e não está óbvio na entrega>
**DECISÕES**                        (opcional: só quando alguma decisão foi tomada durante o trabalho)
- <o que se decidiu> (decisão de <quem>, DD/MM/AAAA)
**PENDÊNCIAS REGISTRADAS**          ("Nenhuma." se não houver)
- P<n> — <título> — <por que importa> [importante]
**PONTOS PARA DECIDIR**

## Comentário 2 — Roteiro de teste no <AMBIENTE>

<menções>

1. <o passo: onde entrar e o que fazer>
   Esperado: <o que aparece>
2. <o passo>
   Esperado: <o que aparece>
```

### 4.7 Ajuste resolvido — `conclusao-<card>-ajuste-<assunto>.md`

Para o time, quando ele devolveu a task e o ajuste foi feito. É a Conclusão do §4.4 com três diferenças: diz a que comentário ou
teste responde, sempre traz CAUSA, e não leva roteiro separado quando o ajuste já foi provado no ambiente de teste.

```md
<menções>

Task <card> - conclusão do ajuste <do quê>

Responde ao comentário de <data> (<quem>: "<o que foi apontado, em poucas palavras>"). <O que não mudou: "nenhuma regra mudou, o ajuste é só de layout".>

**CAUSA**
**ENTREGA**
**O QUE FOI FEITO**
**O QUE FOI TESTADO**                 (a tabela Teste | Resultado, com o que foi provado no <AMBIENTE>)
**O QUE FALTA TESTAR NO <AMBIENTE>**  (como reconferir; "Nada." se tudo foi provado)
**PONTOS DE ATENÇÃO**               ("Nenhum." se não houver)
- <o que o time precisa saber e não está óbvio na entrega>
**DECISÕES**                        (opcional: só quando alguma decisão foi tomada durante o trabalho)
- <o que se decidiu> (decisão de <quem>, DD/MM/AAAA)
**PENDÊNCIAS REGISTRADAS**          ("Nenhuma." se não houver)
- P<n> — <título> — <por que importa> [importante]
**PONTOS PARA DECIDIR**               ("Nenhum." se não houver)
```

Ajuste que ainda precisa de teste do time leva o roteiro em `roteiro-<card>-ajuste-<assunto>.md`, no molde do §4.5.

### 4.8 Pedido de atividade — `pedido-<card>[-correcao-<N>].md`

Para abrir uma atividade na Mikoshi. É o PEDIDO, não a SPEC: quem escreve a SPEC é a PO da atividade. A primeira linha é o título,
sem `#` e sem menções. As seções abaixo são o caminho recomendado; o conferidor não as exige, porque o pedido muda com a atividade.

Pedido de desenvolvimento ou de correção:

```md
Task <card>[ (correção <N>)]: <o que fazer, em uma linha>

Card <card>, "<título do card>". <Onde a task está: o que já foi entregue e provado, com data; o que o time disse por último.>

## O que foi achado      (opcional: o diagnóstico que motivou o pedido)
- <o fato e onde foi visto>

## Decisão
<A regra, em linguagem de negócio, com quem decidiu e quando.>
- Onde olhar (confira no código): <`arquivo::método`>
- O que não muda: <...>

## Prova antes do merge
- <o que tem de ser provado, e como>

## Massa
<Os dados de teste que existem, de quem são e o que não se apaga.>

## Fluxo
- <commit, merge e o teste depois do merge, como o projeto faz>

## Fora do escopo
- <...>
```

Pedido de teste no ambiente (`pedido-<card>-teste[-<sufixo>].md`): a primeira linha é `Teste no <AMBIENTE> da task <card>: <o que provar>`,
o parágrafo seguinte diz o que foi mergeado e que a atividade só prova e relata, e as seções são `## Ambiente`, `## Passos, nesta ordem`
e `## O relato` (o que registrar e em que forma).

### 4.9 Comentário — `comentario-<card>-<assunto>.md`

Resposta pontual a alguém do time. Sem título e sem seções: a resposta vem na primeira frase.

```md
<menção de quem perguntou>, <a resposta, em uma frase>.

<O porquê, em um parágrafo, com os números do caso.>

<O que mudou ou o que vale agora. A mensagem que a tela mostra vai em citação.>

Testado no <AMBIENTE> em <data>:
- <caso>: <resultado>

<O que a pessoa precisa fazer ou responder, se houver.>
```

## 5. Conferir antes de entregar

```bash
node ~/.claude/skills/padrao-documentos/conferir.mjs <arquivo.md>
```

O conferidor reconhece o tipo pelo nome do arquivo e sai com 0 (certo, com ou sem aviso), 1 (tem problema) ou 2 (não reconheceu o arquivo).

| Confere | Quando falha |
|---|---|
| O nome do arquivo (`<tipo>-<card>...`, o tipo primeiro) | Problema |
| As seções obrigatórias do molde, e a ordem delas (no pedido, só a primeira linha) | Problema |
| Na avaliação, `Porte:` (com o critério) e `Próximo passo:`, com os valores do molde, na Resposta curta | Problema |
| Na conclusão, no ajuste e nos textos juntos, PONTOS DE ATENÇÃO com ao menos uma linha ("Nenhum." vale) | Problema |
| Na conclusão, no ajuste e nos textos juntos, cada linha de PENDÊNCIAS REGISTRADAS começa por `P<n> —`, ou é "Nenhuma." | Problema |
| Nos mesmos textos, cada linha de DECISÕES, quando existe, termina por `(decisão de <quem>, DD/MM/AAAA)` | Problema |
| No ajuste resolvido, a frase que diz a que comentário ou teste ele responde | Aviso |
| Número de linha de código (`arquivo.php:123`) nos textos que vão para o card | Problema |
| A expressão "linha 123" nos textos que vão para o card (pode ser linha de uma tabela da tela) | Aviso |
| Endereço IP | Problema |
| Endereço de site (`http://`, `https://`) nos textos que vão para o card | Aviso |
| Menções na primeira linha, nos textos que vão para o card (no arquivo "juntos", na primeira linha de cada comentário) | Aviso (o projeto pode não ter menções) |
| O tamanho (§6) | Aviso |

Problema se corrige antes de entregar. Aviso se lê e se decide: se ficar, diga ao Jean por quê.

O que o conferidor não vê, confira à mão: o porte bate com a régua do §2; toda pendência registrada no trabalho está na conclusão,
com as importantes primeiro; e nada que o time precise responder agora ficou escondido entre as pendências.

## 6. Tamanho

Texto longo não é lido. O teto abaixo é aviso, não trava: passou dele, corte o que quem lê não usa para decidir ou testar.

| Texto | Teto (linhas) |
|---|---|
| Avaliação | 150 |
| Dúvidas | 150 |
| Plano | 220 |
| Conclusão | 90 |
| Roteiro de teste | 110 |
| Conclusão e roteiro juntos | 180 |
| Ajuste resolvido | 60 |
| Pedido de atividade | 60 |
| Comentário | 40 |
