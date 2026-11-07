# Visibilidade da atividade: avaliação e soluções

06/11/2026. Pedido do Jean depois da 6.2 da REIN. Ele quer duas coisas:
1. que o Claude da sessão local enxergue tudo o que a atividade faz sem depender de print;
2. que a web mostre a ele o que está sendo feito, em linguagem dele, e deixe o técnico atrás de um clique.

## 1. O que medimos

**Hoje o registro de uma atividade fica espalhado por cinco lugares:**

| O quê | Onde | Problema |
|---|---|---|
| Eventos da plataforma (pernas, fases, testes, cartões) | `~/mikoshi-ponte/sessoes/arq-<projeto>.jsonl` | Um arquivo por **projeto**, com as atividades misturadas. Só vira `sessao.jsonl` da atividade depois que ela fecha. |
| Chat da atividade | `sessoes/cp-ca-<slug>.jsonl` | Arquivo separado, sem ligação com os eventos. |
| Cartões e respostas | `sessoes/arq-<projeto>.pergunta.json` | É sobrescrito a cada cartão; o texto que o Jean viu se perde. |
| Documentos (SPEC, PLAN, REVIEW, QA) | `~/atividades/<slug>/*.md` | O `PLAN.md` é só acréscimo: na 6.2 chegou a 84 KB, com três versões inteiras e as trocas de instrução. |
| Avisos do acompanhamento | `conversas/ca-<slug>/entrada.jsonl` | Só os urgentes; o resto vira anotação dentro do chat. |

Em números, na 6.2: `sessao.jsonl` com 3,4 MB e 4.411 eventos. Desses, 2.300 são ferramenta, uso ou permissão, que nada dizem ao Jean, e 122 são pulsos.

**Não existe noção de "para quem é" cada evento.** O código conhece só dois níveis, fixos (`mikoshi-web/compartilhado/linhas.ts:748`, `ehMecanica`): marco ou mecânico. E nem esse recolhimento é usado:
- o chat mostra os mecânicos abertos (`Conversa.tsx:225`, `detalhes={true}`);
- a Linha de passos usa como descrição a última linha da perna, cortada em 110 caracteres (`passos.ts:82`).

**O texto vem de quem escreveu para outro agente.** As frases que o Jean lê são a instrução do dev, o motivo da triagem, o nome do arquivo de teste. Exemplos reais da 6.2:

| Hoje na Linha de passos | O que o Jean precisava ler |
|---|---|
| `TESTE DECIDIDO · fase 2 · tests/Feature/EnderecoDoClientePelaApiV1Test.php · testincluienderecogravando…` | Techlead definiu a prova da fase 2: incluir um endereço tem de gravar no C7 e no Ctrl-e. |
| `Pediu triagem à Arquiteta: Fase 3, prova por hash (decisão do Jean 06/11): git diff —name-only HEAD deu os 5…` | Publicação parada: a pasta da Api em homologação tem arquivos fora do git. Techlead pediu decisão. |
| `Respondeu a triagem: jean.` | Arquiteta mandou a decisão para você (cartão aberto). |
| `nada registrado nesta perna` (techlead, 12 min) | Techlead rodou a medição dos testes. |
| `DEV 10` em vermelho, "Medir a suíte inteira…" | Testes: 1.350 de 1.351 passaram; o vermelho já existia antes. |
| techlead `1 h 07 min` acima das fases 1, 2 e 4 | (a perna inclui as fases; somar as duas confunde) |

**O status é o estado da máquina, não a intenção.** Ele mostra "Techlead executando", "QA provando", "<papel> assumiu" (`sinal.ts:48-78`, `avisos.ts:134`). O que o Jean quer saber é **o que está sendo feito e o que falta**.

**O chat da atividade mostra o trabalho, não a conclusão.** Aparece "Claude · 3 passos: `echo "=== soma dos commits…`" com a saída do Bash, antes da resposta. Ele também escreve a avaliação em linguagem técnica (linhas, hashes) e põe a recomendação no fim.

## 2. O que a prática recomenda

O padrão que se firmou nas ferramentas de agente, em resumo:
- **Conversa de um lado, progresso do outro.** No progresso: passo atual, comandos em curso, arquivos mudados, testes e bloqueios.
- **Cada passo recolhido por padrão e auditável ao abrir.** A pessoa pula o intermediário, mas quer abrir o passo que falhou.
- **Atividade de ferramenta encolhe para um resumo quando termina.** Mostra menos processo por padrão e põe o foco no resultado.
- **Mostrar a intenção antes da ação** e, em caso de falha, onde parou e como retomar.

Fontes:
- [Showing AI agent work in UI requires progressive disclosure](https://samsen-knowledge.pages.dev/external/ai-assisted-design/agent-ui-progressive-disclosure-patterns)
- [Agentic AI frontend patterns (LogRocket)](https://blog.logrocket.com/agentic-ai-frontend-patterns/)
- [UI design for agents: principles](https://jacar.es/en/ui-design-for-agents-principles-were-starting-to-understand/)
- [OpenTelemetry GenAI agent spans](https://opentelemetry.io/docs/specs/semconv/gen-ai/gen-ai-agent-spans): eventos com hora presos a um trecho (span), e o conteúdo bruto como evento opcional, fora do essencial.

A Mikoshi já tem as peças, só que no lugar errado:
- **Pernas e fases** fazem o papel dos trechos.
- **`fala.marco`** faz o papel do nível.
- **O app Electron já separa as versões do PLAN** (`mikoshi/src/shared/documentos.ts:315-327`); a web não faz isso.

## 3. As soluções

### S1. Um diário por atividade (resolve o pedido 1)

Arquivo novo **`~/atividades/<slug>/diario.jsonl`**. Ele vai junto quando a pasta é arquivada no backlog. Cada linha é um fato, já classificado:

```json
{"em":"2026-11-06T00:22:08Z","nivel":1,"fonte":"cartao","papel":"techlead","fase":3,
 "titulo":"Cartão para você: rodar o reload do php no teste05",
 "texto":"<texto completo do cartão>","ref":"pergunta 1793924528759"}
```

- **`nivel`:** 1 = para o Jean; 2 = resumo do que um agente decidiu; 3 = técnico.
- **`fonte`:** plataforma, cartao, resposta (do Jean), chat-jean, chat-claude, documento, aviso.
- **O que entra:**
  - todo cartão com o **texto inteiro** e a resposta do Jean (hoje se perdem);
  - todo texto do chat, de você e do Claude, sem a saída das ferramentas;
  - toda versão nova de documento, com uma linha "o que mudou";
  - início e fim de fase com o resultado;
  - vereditos, triagens, publicações e erros.
- **O que fica fora:** pulso, uso, permissão automática e saída crua de ferramenta. Disso o diário guarda só a contagem ("techlead fez 14 leituras").

**Quem escreve:** o servidor da web. Ele já segue todas as fontes ao vivo (`seguidor.ts`, `http.ts:921`) e já classifica fatos (`acompanhamento.ts`, `fatosDasLinhas`). Fica um escritor só, sem mexer na ponte. Cada linha tem um `id` estável, para não escrever em dobro quando o serviço reinicia.

**Como eu acompanho daqui.** Uma ferramenta de monitoramento faz `ssh mikoshi tail -F .../diario.jsonl`, filtrando nível 1 e 2. Cada fato novo me chega como notificação, e você para de mandar print e cópia de cartão. Vira uma receita fixa: "ligar o acompanhamento da atividade X".

### S2. Três camadas na tela (resolve o pedido 2)

A mesma linha do diário decide onde aparece:

| Camada | Onde aparece | Exemplos |
|---|---|---|
| **1 · Para você** | Linha de passos, status no topo, notificação | fase começou ou terminou (uma frase), cartão esperando, QA aprovou ou reprovou, problema achado, publicação feita |
| **2 · Resumo** | ao abrir uma linha | o que a Arquiteta mudou no plano, os 3 problemas do review, a decisão da triagem, o teste escolhido |
| **3 · Técnico** | botão "ver técnico" dentro da linha | comandos, arquivos lidos, saídas, instrução completa do dev |

As regras da Linha de passos mudam assim:
- Uma linha por fase, com a frase da camada 1. Hoje é a última fala cortada.
- Some o "nada registrado nesta perna": a perna sem fato de camada 1 não vira linha.
- As fases aparecem dentro da perna do techlead, não ao lado com a duração somada.
- O vermelho vai só para o que é problema. A medição com o vermelho que já existia mostra "1.350 de 1.351, vermelho antigo" em neutro.

O chat da atividade muda assim:
- O bloco de ferramentas fica recolhido por padrão (`detalhes={false}`), com uma linha "Claude conferiu 3 coisas ▸".
- A resposta vem primeiro.

### S3. O comunicador: quem escreve para o Jean

Hoje a frase legível não existe em lugar nenhum: cada agente escreve para o próximo agente. Comparei três caminhos.

| Caminho | Como funciona | A favor | Contra |
|---|---|---|---|
| **A. Frase na origem** | Cada ferramenta que muda o rumo (`executar_fase`, `pedir_triagem`, `acrescentar_fase`…) ganha um campo `para_o_jean` | Custo zero; quem sabe o que faz é quem escreve | Mexe em ~10 ferramentas e em 5 contratos; cada agente escreve num estilo; o prompt deles cresce; o texto do chat e o dos documentos continuam sem frase |
| **B. Agente comunicador completo** | Um modelo lê tudo e decide o que mostrar e como | Um só lugar para o estilo e o critério | Se ele esconder algo importante, você não sabe; atraso; mais uma peça que pode cair; custo por evento |
| **C. Comunicador em duas metades** *(recomendado)* | **Regras** decidem o nível de cada fato. Um **redator** (Haiku) só reescreve o texto livre em linguagem sua | O que aparece é decidido por regra, então nada some por capricho do modelo. Estilo num só lugar. Os agentes não mudam | O redator pode resumir mal, mas o original fica a um clique |

**Por que o C.** Na 6.2 houve cerca de 80 fatos de nível 1 ou 2:
- 10 cartões;
- 22 inícios e fins de fase;
- 3 vereditos;
- 6 triagens;
- 3 publicações;
- cerca de 8 versões de documento;
- 25 respostas do chat.

Metade já tem estrutura e vira frase por modelo de texto, sem modelo de IA. Exemplos: "QA aprovou: 7 de 7", "Fase 2 terminou: testes passaram", "Cartão para você: …". Só a outra metade é texto livre: motivo de triagem, achado do review, mudança de plano, resposta do chat. O redator dá conta disso com uns 40 resumos curtos em Haiku, perto de **US$ 0,20 a 0,40 por atividade**.

O comunicador também resume o **plano por versão**: uma frase por fase, gerada uma vez quando a versão muda. Isso dispensa o caminho A até para o quadro do plano (S4).

**Onde mora:** no servidor da web, junto do diário (S1). Ele mesmo escreve `titulo` e `nivel` em cada linha. O prompt do redator leva o seu jeito:
- português simples;
- sem caminho de arquivo, `:linha`, hash nem nome de função;
- o que mudou para o produto;
- o que depende de você.

**O que muda no chat da atividade.** Hoje ele faz dois papéis: narrador (acorda a cada aviso) e conselheiro (cartões). Ele custou US$ 19,82 na 6.2. Com o comunicador narrando, o chat fica só como **conselheiro**: acorda para cartão, pergunta e pedido seu, e não a cada fase. É o lugar de maior economia.

### S4. Documentos: versão atual em cima, histórico atrás de um clique

- **PLAN e SPEC abrem num quadro curto:**
  - uma linha por fase, com `para_o_jean`, estado e de onde veio (plano, review, QA, triagem);
  - no rodapé, "O que mudou desde a aprovação: +7 fases (5 do review, 1 da triagem, 1 da QA)".
- **"Ver completo"** abre o texto inteiro.
- **"Versões"** separa por cabeçalho, reaproveitando a lógica do app Electron (`documentos.ts:315-327`).
- **O arquivo continua por acréscimo,** porque é bom para auditoria; quem muda é só a tela.
- **REVIEW e QA abrem pelo veredito e pela lista dos achados** (uma frase cada), com o resto recolhido.

### S4b. A gaveta separa o que é seu do que é da Mikoshi

Hoje a gaveta tem 16 abas no mesmo nível. Na 6.2 a pasta tinha 38 arquivos em `fases/`, 33 em `observacoes/` e 34 em `prompts/`. A maioria serve para auditar a plataforma, não para acompanhar o trabalho.

| **Para você** (abas no topo) | **Mikoshi** (uma pasta, recolhida) |
|---|---|
| **Diário** (nível 1 e 2 do S1) | Juízo (nota da trajetória) |
| **SPEC** (quadro curto + completo) | Achados, Triagem |
| **Plano** (quadro curto + versões) | Histórico (o `historico.md` longo) |
| **Review** (veredito e achados em uma frase) | caderno |
| **QA** (critérios e resultado; rodadas antigas dentro) | QA rodada N (cada rodada) |
| **Pendências** (o que vira atividade) | Fases (diffs e resumos), Dados (json) |
| | Prompts, Pacotes do dev, Traço |

Regra: a aba fica no topo se responde "o que foi pedido, o que foi feito, o que foi achado, o que falta". O resto, que responde "como a Mikoshi trabalhou", vai para a pasta. Muda só a tela (`mikoshi-web/web/src/Gaveta.tsx` e `diff.ts:84-152`); nenhum arquivo muda de lugar no disco.

### S5. O status vira intenção

Topo da atividade, montado da camada 1 do diário e da frase que o comunicador fez para a fase em curso:

> **Agora:** publicando a Api em homologação (fase 8 de 11) · **esperando você:** ok para apagar o backup antigo · 12 min

### S6. O formato da resposta do chat

Regra no prompt do chat da atividade (`conversa.ts:612-641`):
- **Primeira linha:** o que você faz, em linguagem sua ("Aprovar." / "Escolha a opção 2 e cole o texto").
- **Depois:** a mensagem pronta.
- **Por último:** a evidência, numa seção recolhida ("Como conferi").

## 4. Ordem recomendada

| Etapa | O quê | Onde | Tamanho |
|---|---|---|---|
| 1 | **Diário** com as regras de nível (S1 + metade "regras" do S3) e a receita de acompanhamento daqui | servidor da web + receita de monitor | médio |
| 2 | Gaveta separada (S4b) e chat com ferramentas recolhidas e resposta primeiro (S2 chat, S6) | web + prompt do chat | pequeno |
| 3 | **Redator** (metade "Haiku" do S3): títulos do texto livre e resumo do plano por versão; quadro curto de PLAN e SPEC (S4) | servidor da web | médio |
| 4 | Linha de passos por camadas e status de intenção (S2, S5), lendo o diário | web | médio |
| 5 | Chat só como conselheiro: acorda para cartão e pedido seu, não a cada fase (S3) | prompt e acompanhamento | pequeno, e medir o custo |

Nenhuma etapa mexe nos agentes da atividade nem nos contratos deles: tudo fica entre a ponte e a sua tela.
- **Etapas 1 e 2:** resolvem o pedido 1 e tiram o técnico da frente.
- **Etapas 3 e 4:** trocam o texto pelo seu.
- **Etapa 5:** devolve o custo do chat.

O caminho A ("frase na origem") fica como reserva, se o redator resumir mal com frequência. A régua mede isso: quantos títulos o Jean abriu para entender.

## 5. Riscos

- **O diário duplica dados.** É aceitável: ele é derivado, pode ser refeito das fontes, e o tamanho fica perto de 5% do `sessao.jsonl`, porque o nível 3 entra só como contagem.
- **O redator (Haiku) pode errar o resumo.** Ele não decide o que aparece, só a frase; o original fica a um clique. A régua conta quantas vezes o Jean abriu o original.
- **O comunicador cair não pode esconder nada.** Sem ele, a linha do diário sai com o título por modelo de texto ou o texto original cortado, como hoje.

## 6. Achados da atividade teste (Laboratório, notas nas tarefas, 06/11)

Anotados durante a atividade; corrigir juntos no fim.

1. **Abertura do chat como fala do Jean.** A mensagem automática que abre o chat da atividade entra no diário como "Você no chat: A atividade …", nível 1, com crase e o nome técnico. É da plataforma: nível 3, ou fora do diário.
2. **Aviso de cartão no chat repete o cartão inteiro.** O bloco "Acompanhamento · pede seu ok" mostra o texto da SPEC. Basta a frase do pedido e um botão "Ver na dock", que abre o cartão.
3. **Dois botões no cartão: "Ver SPEC completa" e "Registro completo".** O Jean não entendeu a diferença. Fica só "Ver SPEC completa", mostrando tudo o que a Mikoshi gerou.
4. **Falas de passagem do chat.** "Vou ler a SPEC…", "Agora o código: …", "Conferindo o domínio: …", cada uma entre grupos de "Claude conferiu N coisas". Juntar tudo num grupo só até a resposta final.
5. **"Aprovar com comentário" quando o comentário responde perguntas e aponta furos.**
   - O chat mandou aprovar e colar um comentário com as respostas e dois furos para o plano.
   - O aviso de confirmação diz que o comentário "vai só como observação", mas na ponte (`aprovar_spec`) o comentário vai à Arquiteta com "leve em conta no plano". O aviso engana.
   - O Jean prefere devolver e avaliar a SPEC nova, porque a decisão fica escrita na SPEC, não num comentário.
   - A corrigir:
     - quando o comentário muda escopo ou critério, ou responde perguntas da SPEC, o chat recomenda "Devolver com comentário";
     - quando é só nota para o plano, recomenda "Aprovar";
     - o aviso diz o que acontece de verdade com o comentário em cada cartão.
   - Conferir também se as perguntas da SPEC têm campo próprio de resposta no cartão (`respostas` por id), em vez de ir tudo no comentário.
6. **Hora do plano no diário.**
   - O cabeçalho "## Plano (10:19)" vem na hora da VPS (UTC), e `cabecalhosDoPlano` o lê como hora de Brasília.
   - Resultado: o fato ganhou a data `2026-11-05T13:19Z`, um dia antes, e na tela do Diário fica fora de ordem.
   - Corrigir: entre as duas leituras, ficar com a que cai mais perto do mtime sem passar dele.
   - O título "Plano escrito: Plano (10:19)" também não diz nada: melhor "Arquiteta escreveu o plano (N fases)".
7. **O plano por tópicos (pedido do Jean).** O cartão e o quadro do plano passam a ter quatro partes:
   - **Descrição breve.**
   - **Objetivo.**
   - **Fases:** cada uma no molde das perguntas feitas para a Jeni e o Rogério:
     - o que a fase faz, em uma frase;
     - um exemplo real (o comando e o que aparece, tirado do teste da fase);
     - a solução escolhida (como vai fazer, sem nome de arquivo).
   - **Critérios de aceite:** a lista do que precisa valer para considerar a atividade feita.

   Mudar a apresentação (cartão, quadro e redator) ou o PLAN.md (ferramentas da Arquiteta e skill `padrao-spec-plan`): decidir com o Jean. A primeira opção é menor.
8. **O mesmo do item 5 no cartão do plano.** O chat recomendou aprovar com um comentário de três correções: números de linha e imports. Aqui a nota não muda decisão, então aprovar está certo. A regra do item 5 tem de valer para os dois cartões.
9. **"Review final passou (1 a corrigir)" se contradiz.** Dizer o que há para corrigir em palavras do Jean: "Review: os 10 critérios ok; falta testar os comandos novos pela linha de comando". O título vem por regra, sem passar pelo redator: o redator deveria reescrever o primeiro achado [corrige].
10. **Fim de fase sem o resultado do teste.** "Dev terminou a fase 4 (…)" saiu sem "o teste passou", embora o relato do dev diga que passou. Nas fases 1 a 3 apareceu. Ver de onde a regra tira o resultado (provavelmente do evento de fim da fase, que na fase acrescentada pelo review não traz o teste).
11. **"De novo (tentativa 2)" sem o motivo, e o motivo é de novo o rastro.**
    - A fase 4 passou no teste, mas voltou porque o dev escreveu no comentário de teste "review apontou que a fase 3…". É a mesma recusa da 6.2.
    - O motivo está em `evidencia` da fase, no atividade.json: o diário deve levá-lo, pelo redator ("Voltou: o comentário do teste citava a plataforma").
    - Na origem: a conferência do rastro tem de rodar DENTRO da sessão do dev antes de ele entregar (pendência antiga). Assim a volta inteira, uns 2 minutos e uma sessão a mais, não acontece.
12. **"Confira a branch antes de aprovar" sem nada para aprovar.** No Laboratório a conclusão é autônoma, sem cartão de merge. A fala de fechamento da Arquiteta, nível 2, manda o Jean conferir antes de aprovar: confunde. A conclusão também não disse em palavras simples onde o código ficou.
13. **O commit caiu na branch de uma atividade velha** (`…-2026-09-13-reabrir-tarefa-fechada`), porque o clone do Laboratório ficou nela. A própria Arquiteta marcou "não confirmado". A atividade nova deveria abrir a branch dela a partir da base.
14. **O QA não foi exigido** (CLI sem tela; os critérios provados por teste) e o diário não diz isso. Uma linha "QA dispensado: os testes provam os 10 critérios" ajuda a entender por que não houve QA.
15. **O custo do chat não ficou à vista.** A conversa da atividade não guarda o custo por resposta em lugar que o diário leia. Para medir a etapa 5, o diário precisa de "Chat respondeu (US$ x)".

### Números da atividade teste

- **Tempo:** 1h03 do pedido à conclusão; a execução das fases levou cerca de 30 min.
- **Custo:** US$ 8,57 na atividade, mais US$ 2,71 no chat.
  - O chat teve 3 turnos: a abertura (0,21), a SPEC (0,90) e o plano (1,59).
  - Na 6.1 o chat passou do custo da atividade; aqui ficou em 32% dele.
- **Resultado:** 10 de 10 critérios provados por teste. Houve 1 fase de correção do review e 1 volta por rastro.

## 7. Plano de correção (06/11)

O que causa cada achado, conferido no código e nos arquivos da atividade:
- **1:** a mensagem de abertura tem o campo `contexto`, e `entradasDoChat` só pula `origem`.
- **10:** o diário gravou o fim da fase 6 s antes de chegar o evento `teste-da-fase`. Como o arquivo só recebe linhas novas, o resultado não volta mais.
- **5:** as duas perguntas da PO ao Jean vieram em prosa, fora do campo estruturado `perguntas` do cartão. Por isso a resposta só cabia no comentário. Com o ok, o comentário vai à Arquiteta ("leve em conta no plano"), mas não fica escrito no SPEC.md.
- **13:** projeto sem `ambiente` não ganha branch (`criarBranchDaAtividade`), e o commit cai onde o clone estiver.
- **11:** a volta veio do observador, que achou "review"/"fase 3" num comentário. O motivo fica em `evidencia` da fase.

### Lote A: o diário diz a verdade (web, `compartilhado/diario.ts`)

| Item | Mudança |
|---|---|
| 1 | Pular a mensagem da fila com `contexto` (a abertura). |
| 6 | Hora do cabeçalho: entre UTC e Brasília, a leitura mais perto do mtime sem passar dele. Título "Arquiteta escreveu o plano (N fases)" e "Arquiteta mudou o plano: <o quê>". |
| 9 | Review com achado a corrigir: "Review: N a corrigir", redigido a partir do primeiro achado; sem achado, "Review aprovou". |
| 10 | O fim da fase espera o `teste-da-fase` (ou 60 s), como o grupo de ferramentas espera a linha seguinte. |
| 11a | Fase refeita leva o motivo: a `evidencia` da fase, passada pelo redator ("Voltou: o comentário do teste citava a plataforma"). |
| 14 | QA não exigida vira uma linha: "QA dispensada: os testes provam os N critérios". |
| 15 | Cada turno do chat entra com o custo, no nível 2: "Chat respondeu (US$ 0,90)". |

### Lote B: o chat da web (web, `Frequencia.tsx`)

| Item | Mudança |
|---|---|
| 2 | O aviso de cartão no chat mostra só a frase do pedido e o botão "Ver na dock", que abre o cartão. O cartão inteiro continua indo ao modelo. |
| 4 | As falas do meio do turno ("Agora o código…") entram no grupo "Claude conferiu N coisas". Na tela, cada turno fica com um grupo só e a resposta. |
| — | Abertura sem modelo: o contexto da atividade vai junto com o primeiro cartão, e não num turno próprio (economiza US$ 0,21 por atividade). |

### Lote C: o cartão e a regra aprovar × devolver (web e ponte)

| Item | Mudança |
|---|---|
| 3 | Um botão só, "Ver SPEC completa" (no plano, "Ver plano completo"), que mostra tudo, inclusive o registro. "Registro completo" sai. |
| 5 | **PO:** pergunta ao Jean sempre no campo `perguntas` (opções no cartão), nunca em prosa. A ponte recusa uma SPEC com pergunta ao Jean no texto e sem o campo. |
| 5 | **Ponte:** no ok, as respostas e o comentário entram no SPEC.md, na seção "Decisões do Jean no ok". A decisão fica escrita na SPEC sem rodar outra volta. |
| 5/8 | **Chat:** recomenda "Devolver com comentário" quando o comentário muda escopo ou critério. Quando ele responde as perguntas, a resposta vai nas opções do cartão e a recomendação é "Aprovar". Quando é só nota de execução (linha, import), "Aprovar com nota". |
| 5 | **Aviso de confirmação:** diz o que acontece de verdade: "O comentário fica escrito na SPEC e vai à Arquiteta para o plano. Se ele muda o que a SPEC pede, use Devolver." |

### Lote D: o plano por tópicos (item 7)

O cartão do plano e o quadro da gaveta ganham quatro partes:
- **Descrição breve:** o resumo de `aprovar_plano`.
- **Objetivo:** o da SPEC.
- **Fases:** cada uma com três linhas, feitas pelo redator a partir do nome, do teste e da instrução: "Faz", "Exemplo" (o comando e o que aparece) e "Como".
- **Critérios de aceite:** a lista C1…Cn da SPEC.

O texto inteiro fica em "Ver plano completo". O PLAN.md não muda: só a apresentação (decisão pendente do Jean).

### Lote E: a origem (ponte)

| Item | Mudança |
|---|---|
| 11b | Gancho de parada na sessão do dev: antes de entregar, roda `rastrosNoDiff` no diff da fase. Achou rastro, o dev corrige ali mesmo, sem gastar uma volta e uma sessão nova. |
| 13 | Atividade sem `ambiente` cria a própria branch a partir de onde o clone está, com o nome da atividade e sem "mikoshi/", e grava em `a.branch`. |
| 12 | Conclusão sem cartão de merge (projeto autônomo): a fala de fechamento diz onde o código ficou e não manda "conferir antes de aprovar". |

### Ordem e prova

1. **Lotes A e C**, pequenos e com mais efeito.
2. **Lote B.**
3. **Lote D,** depois da decisão do Jean.
4. **Lote E,** mexe na ponte e precisa de reinício seguro.

Cada lote sai com teste unitário, implantação com backup e roteiro. No fim, roda uma segunda atividade teste no Laboratório, com pergunta ao Jean na SPEC de propósito, e compara com esta: tempo, custo, voltas e frases.

### Aplicado em 06/11 (falta implantar)

Os cinco lotes estão no código, com testes (web 415/415; ponte: gate-spec, redator, travas, produção autônoma, agentes) e conferidos na tela com uma cópia local desta atividade.

Três ajustes em relação ao plano acima:
- **Item 5, a PO:** ela já mandou as duas perguntas no campo `perguntas`. Quem errou foi o chat, que mandou responder no comentário. Por isso a ponte não ganhou a recusa: a correção ficou na regra do chat e no aviso do cartão, que agora lista as perguntas e as opções.
- **Item 6, a hora:** a ponte escreve a hora do PLAN.md no relógio da VPS (UTC). O diário passou a ler assim; a leitura como Brasília é que jogava o fato um dia para trás.
- **Item 13, a branch:** a branch nasce de onde o clone está, com o nome `feat/<slug>`, e fica local. Sem ambiente não há para onde publicar, então `concluir_atividade` não faz push dela.

Na segunda atividade teste (adiar, 06/11 à tarde) apareceram mais dois achados, corrigidos no mesmo dia:
- **Abertura junto do aviso:** o diário marcava como "abertura" (nível técnico) o turno do primeiro aviso, que agora leva o contexto junto, e a resposta ao Jean sumia. Passou a contar como abertura só o turno que responde ao contexto sozinho.
- **Pergunta da PO com caso novo colado:** o chat mandou marcar a opção e colar dois casos que a pergunta não fez. Caso novo é melhoria da SPEC. A regra passou a ser: a resposta é só a opção; o que o chat achar a mais vai numa seção "Para a SPEC cobrir", que o Jean manda à PO por "Mandar recado"; no ok, se a SPEC não cobriu, a ação é Devolver.

### Segunda atividade teste (adiar, 06/11 à tarde)

**Números (contra a primeira):**

| | 1ª (notas) | 2ª (adiar) |
|---|---|---|
| Tempo | 1h03 | 1h21 |
| Custo da atividade | US$ 8,57 | US$ 9,51 |
| Custo do chat | US$ 2,71 | US$ 5,70 (cada resposta mais cara: 0,56 → 1,02 → 1,84 → 2,29) |
| Voltas | 1 (rastro) | 3 na fase 3 e 2 triagens, todas da trava de só-comentário |

**Funcionou:**
- a abertura sem turno próprio;
- as respostas do ok escritas na SPEC e no PLAN;
- o plano por tópicos;
- o fim de fase com o teste;
- o motivo da volta;
- "QA dispensada";
- a branch `feat/<slug>` própria.

**Achados e o que mudou (aplicados no fim da atividade, como o Jean pediu):**
- **Ponte: duas fases ao mesmo tempo.** O techlead chamou `executar_fase 3` e `4` no mesmo turno, e as duas rodaram na mesma pasta. Agora `executar_fase` recusa enquanto outra fase roda ou espera julgamento; o paralelo é o `executar_fases`.
- **Ponte: a trava de só-comentário media contra o HEAD de agora.** Depois do commit do techlead, o código das outras fases contou como da fase 3 (206 linhas). Agora ela guarda o commit em que a fase começou e mede contra ele.
- **Ponte: rastro.** "pedida pela fase" passou. Entram as expressões de processo ("pela fase", "pedida na SPEC", "review apontou"), não a palavra solta.
- **Ponte: seção repetida.** "SPEC — Decidi sozinha" saiu duas vezes. A mesma seção com o mesmo texto não entra de novo.
- **Diário: fim de fase.** Com duas fases, o fim da 3 saiu como "fase 4" e sem teste, e o fim da 4 sumiu. O número agora vem do evento.
- **Diário: volta depois da triagem.** Agora diz a decisão da triagem, não o veredito velho.
- **Diário: plano.** "Escreveu o plano" é a seção que lista as fases; o que vem antes é "anotou no plano".
- **Diário: "Techlead foi retomada"** passou a concordar com o papel.
- **Diário: o teste decidido sem frase** ganhou título legível, sem arquivo e sem `&lt;`.
- **Diário: a fase acrescentada pelo review** diz quem acrescentou e o que a fase faz.
- **Redator.** O número do cartão não é hash; nome em camelCase é técnico; README não vira "documento de boas-vindas".
- **Cartão da SPEC.** "Decidiu sem você" mostra a decisão inteira, e o porquê fica num clique ("por quê").
- **Chat.**
  - Na pergunta, o comentário junto da opção volta a valer: o Jean achou que ali faz sentido.
  - No ok, "comportamento" (mensagem, saída, borda, recusa, linha de ajuda, critério) é Devolver, e só "o como" é nota de execução.
  - A ação não cita o número do cartão.

**Custo do chat (medido):** Opus, o cache lido subiu de 21 mil para 90 mil tokens, o cache se reescreve quando a espera entre cartões passa de 5 min, e cada resposta fez de 4 a 9 leituras.

**Aplicado depois da avaliação (06/11, fim da tarde):**
- **Chat da atividade em Sonnet.** Ele nasce com `modelo.json` em Sonnet; o seletor da caixa troca para Opus. A regra pede que leia cada arquivo uma vez, inteiro, e não releia sem motivo. O chat principal segue em Opus.
- **Valores do teste.** O teste da fase 1 listava as viradas de data e o `1e9`, e ninguém conferiu. Os valores citados no teste (datas, entradas entre crases) que o diff não tem viram aviso no pacote do techlead, e o gancho de parada do dev confere uma vez antes de entregar.
- **Triagem.** O motivo aceita 20% acima de 600, como os outros campos (706 foi recusado e regerado). As outras duas recusas por tamanho ficaram: a do plano virou duas seções e a da instrução virou duas fases, que é o que o teto quer.
- **Branch local.** A branch de atividade sem ambiente fica fora da conferência de árvore suja e do merge, como antes de ela existir. Os testes antigos (agentes-ferramentas) esbarraram nisso e na regra de uma fase por vez; foram ajustados.

O plano por tópicos (item 7) ficou só na apresentação; o PLAN.md não mudou. Os tópicos de cada fase (Faz, Exemplo, Como) vêm do redator, então só aparecem nas atividades novas.

### Terceira atividade teste (repetir, 06/11 à noite)

Pedido: `repetir <n> <semanal|mensal>`, com duas decisões para o Jean (o mês sem dia 31 e o cancelar). Branch local `feat/laboratorio-2026-11-06-tarefas-que-se-repetem-…`, commits `76e672e` (código) e `09facaa` (README).

**Números (contra as anteriores):**

| | 1ª (notas) | 2ª (adiar) | 3ª (repetir) |
|---|---|---|---|
| Tempo total | 1h03 | 1h21 | 2h46 (≈ 2h de espera do Jean; ≈ 47 min de máquina) |
| Custo da atividade | US$ 8,57 | US$ 9,51 | US$ 9,11 (fases 5,54 + condução 3,57) |
| Custo do chat | US$ 2,71 | US$ 5,70 | US$ 1,73 (Sonnet: 0,18 → 0,36 → 0,50 → 0,69) |
| Voltas | 1 | 3 + 2 triagens | 0 (as 4 fases na 1ª tentativa; a 4ª veio do review) |

**As correções da tarde, na prática:**
- **Chat em Sonnet:** confirmado (`modelo.json` e a sessão em `claude-sonnet-5`). O custo caiu 70%. Cada resposta ainda cresce com o contexto (33 mil → 66 mil tokens lidos do cache), mas o cache lido é barato no Sonnet. Na resposta do plano, o chat ainda fez 4 buscas inúteis (`ambientes.json`, `.IA/environment`).
- **Valores do teste:** recalculei com o módulo os valores citados no teste de cada fase contra o diff dela. Nenhum faltou (as 10 datas da fase 1 estavam lá), então o aviso ficou quieto, como devia. Ele ainda não foi visto disparando.
- **Uma fase por vez, trava, triagem:** as fases rodaram em série, sem triagem e sem nenhuma volta da trava.
- **Branch local:** commits na `feat/…`, sem merge e sem acusar árvore suja.

**Achados:**
1. **Nada foi commitado entre as fases, e isso não é defeito.** Os diffs das fases são acumulados (131 → 367 → 431 → 495 linhas acrescentadas). Conferi no código antes de mexer:
   - A trava de só-comentário compara com o diff de antes da fase, então o que as fases anteriores fizeram se cancela.
   - O review de cada fase recebe só os arquivos que mudaram desde a fase anterior.
   - A conferência dos valores do teste quer saber se o caso existe na suíte, e um caso que outra fase já escreveu conta.
   - Nada mudou.
2. **Uma decisão foi atribuída ao Jean sem que ele a tomasse.** O histórico e o pacote do revisor dizem que "`prazo` e `adiar` não movem o dia-alvo" é "decisão do Jean no gate". Ele só decidiu o mês curto. Na prática, a tarefa mensal do dia 31 que a pessoa muda para `prazo 15/03` tem a próxima em 30/04, não em 15/04. O README documenta isso como regra. Era comportamento fora da SPEC, então devia virar pendência de produto para o Jean (como a p-1), não uma linha no README.
3. **`prazo N nenhum` numa tarefa recorrente:** a tarefa fica `[r]` sem prazo, e o `concluir` encerra a série sem a linha "encerrada". Isso fere a regra da própria SPEC ("só repete com prazo"). Ninguém viu.
4. **A PO fez as duas perguntas uma por vez.** A segunda só apareceu depois que o Jean respondeu a primeira, 73 min depois. Era um cartão com as duas perguntas.
5. **O ok do plano mudou o texto do C4** (de `tarefa sem prazo` para `tarefa não tem prazo`) e a SPEC ficou com o texto velho. A mudança está declarada no gate e faz sentido (reusa a frase do `adiar`). Só falta a SPEC registrá-la.
6. **Redator:**
   - O "faz" das fases 2 e 4 saiu cortado em "…".
   - Ele escreveu "abas recorrentes" no lugar de "tarefas recorrentes".
   - Ele inventou "documentou o README com as informações do dia anterior".
   - Saíram dois marcos de "decidiu o teste da fase 3" seguidos.
7. **Menores:**
   - A primeira fala da PO saiu em inglês.
   - O dev da fase 2 teve um `mkdir` negado na pasta da atividade.
   - A sessão de documentação tentou usar uma Skill e foi negada.

**Conferi à mão:**
- Funcionam: 31/01 → 28/02 → 31/03 → 30/04; 2028-01-31 → 2028-02-29; as recusas; o cancelar, que encerra a série; o `[r]`; o adiar seguido de concluir.
- A suíte está verde.
- Os furos são os dos achados 2 e 3, e a p-1 (reabrir e concluir duplica a tarefa).

**Aplicado depois da análise (06/11, noite):**
- **Decisão do Jean é só o que ele decidiu.** O contrato da Arquiteta, no fechamento, ganhou a regra:
  - o que ela deduz das decisões é dela e se diz dela;
  - comportamento visível que a SPEC não decide vai em `registrar_pendencias` como decisão de produto, não no README.
  
  O revisor aponta esse caso como "a SPEC não decide".
- **PO:** decisões que o Jean pediu e que não dependem uma da outra vão em `perguntas` do `aprovar_spec`, num cartão só.
- **Ok do plano:** o comentário também é escrito no SPEC.md ("Decisões do Jean no ok do plano").
- **Redator:**
  - O "faz" da fase tem teto de 200 caracteres, como o "como", e o modelo é pedido a ficar em 100.
  - A instrução proíbe trocar o nome das coisas ("aba" por "tarefa") e inventar quando ("do dia anterior").

Não mexi nos furos do comando `repetir` (`prazo` na série mensal, `prazo nenhum`, reabrir). São do Laboratório e decisões de produto.

### Quarta atividade teste (duplicar, 06/11 à noite)

Pedido: `duplicar <n>`, com duas decisões para o Jean (as notas e a repetição na cópia). Branch local `feat/…-duplicar-…`, nascida da branch da `repetir`. Commit `01f55cf`.

**Números:**

| | adiar | repetir | duplicar |
|---|---|---|---|
| Tempo total | 1h21 | 2h46 | 53 min (≈ 15 min de espera do Jean) |
| Custo da atividade | US$ 9,51 | US$ 9,11 | US$ 7,77 (fases 4,74 + condução 3,04) |
| Custo do chat | US$ 5,70 | US$ 1,73 | US$ 1,28 (0,23 + 0,43 + 0,62) |
| Cartões do Jean | 4 | 4 | 2 |
| Voltas | 3 + 2 triagens | 0 | 1 do techlead (fase 2) + 1 fase do review |
| Juiz | 7,25 | — | 8,3 |

**O que se confirmou:**
- A PO mandou as perguntas no cartão da SPEC. Foram três: ela acrescentou a das dependências, com o porquê.
- O comentário do ok do plano ficou escrito no SPEC.md.
- O "faz" das fases saiu inteiro, sem "…".
- Uma fase por vez.
- Nenhuma decisão foi atribuída ao Jean sem ele ter tomado. Mas a regra não foi posta à prova: a SPEC cobriu fechadas, dependências e repetição, e não sobrou comportamento para virar pendência.
- Conferi o comando à mão e ele está certo: fechadas, arquivadas, dependência, recorrente, cópia da cópia e recusas (0, −1, 1.5, abc, 99).

**Achados:**
1. **O chat da atividade mandou um subagente em segundo plano e encerrou a resposta sem recomendar nada.** O diário mostrou "O Chat aguarda verificação…", e a recomendação só veio 70 s depois, numa segunda resposta paga. Remédio: o chat da atividade não usa `Agent` (ele lê os arquivos direto, que é a regra dele).
2. **O campo "teste" das fases dizia só "`npm test` passa".** Os casos estavam na instrução. Por isso:
   - a conferência dos valores do teste não teve o que conferir;
   - o exemplo do cartão saiu vazio de sentido;
   - o techlead julgou pela lista de critérios, e não pela de casos. Ele pegou C9/C11 na volta, mas deixou passar a linha de uso, que só o review achou (fase 3).

   Remédio:
   - `definir_fases` recusa o "teste" que só nomeia o comando, sem caso;
   - a conferência dos valores também lê os literais entre crases da lista "casos cobrindo" da instrução.
3. **A documentação de fundo perdeu a `.IA`.** O documentador diz que criou `.IA/README.md` e `.IA/ARMADILHAS.md`, mas a `.IA` do Laboratório é ignorada pelo git (`.git/info/exclude`), e o patch só levou `CLAUDE.md` e `AGENTS.md`. Esses dois apontam para um `.IA/README.md` que não existe. O patch ficou como pendência manual "para você revisar". Remédio: o documentador escreve só no que o git versiona, ou a ponte inclui no patch a `.IA` não versionada. Num projeto sem ambiente, de branch local, o patch pode ir commitado na própria branch da atividade.
4. **Redator:**
   - Ele escreveu "O dev devolveu a fase 2", quando foi o techlead.
   - Ele inventou "você precisa validar se a fase…", e não havia nada para o Jean.
   - Ele escreveu "documentou o README com custo de 0,28 dólares", em vez de dizer o que entrou no README.
5. **A sessão de documentação tentou uma Skill de novo e foi negada** (como na `repetir`). Tirar a Skill da lista dessa sessão.

**Aplicado depois da análise da quarta (07/11, madrugada):**
- **Chat da atividade sem subagente** (`negadasNaConversa`, `ponte/conversa-projeto.mjs`). O principal e o do projeto continuam com eles.
- **Casos da instrução:**
  - A fase guarda a instrução do plano no primeiro disparo (`instrucaoDoPlano`), porque a reexecução com complemento a trocava.
  - O pacote do techlead lista os casos da instrução ("cobrindo: a; b; c") para conferir um a um.
  - A conferência dos valores lê o `teste` e esses casos.
  - A descrição do campo `teste` de `definir_fases` pede os casos, não só "a suíte passa".
- **Documentador com a `.IA` fora do git:**
  - A worktree recebe uma cópia da `.IA` do clone.
  - O que a sessão escreve nela volta ao clone, sem commit.
  - O patch leva só o que o git versiona.
- **Diário:** a volta de uma fase é do techlead ("O techlead devolveu a fase N ao dev").
- **Redator:**
  - Só diz que o Jean precisa fazer algo quando o texto pede.
  - O custo não vira o assunto da frase.
- **Sessão de documentação sem Skill.**
- **Toda atividade abre na branch padrão, em dia** (pedido do Jean).
  - Sem base declarada, vale `origin/HEAD` ou `main`/`master`.
  - Sem remoto, só o checkout.

## 8. Achados da verificação da 6.2 (REIN, aceite das rotas de endereço, 07/11)

Atividade `rein-2026-11-07-verifique-na-homologacao-as-tres-rotas-de-endereco-do-client`, tipo verificação, porte
pequeno. Primeira verificação da REIN depois das correções de 07/11. Sem código, sem merge.

**Números** (`medir-atividade.mjs`):

| | 6.1 (05/11) | 6.2 (06/11) | aceite da 6.2 (07/11) |
|---|---|---|---|
| Tipo | desenvolvimento | desenvolvimento | verificação |
| Tempo total | — | 10h14 | 1h31 (1h03 sem as esperas; 27,7 min de espera do Jean) |
| Custo da atividade | US$ 21,41 | US$ 51,51 | US$ 10,97 (condução 60%; Arquiteta 72% da condução) |
| Custo do chat | US$ 26,03 | US$ 19,82 | US$ 1,82 (5 turnos, contexto máx. 178 mil, 1 renovação) |
| Cartões ao Jean | — | — | 4 (SPEC, plano 2×, conclusão) |
| Fases | — | — | 1 no plano, 5 no fim (3 da triagem, 1 do review) |
| QA | — | 2 rodadas | 1 rodada, 7 de 7, US$ 0,23 em 1m33 |
| Juiz | 7,8 | 7,8 | não saiu ainda: roda quando a ponte `arq-rein` sai (`ponte-arquiteta.mjs:5458`) |

**Resultado conferido à mão:** as 428 `.php` de `app/`, `routes/` e `config/` publicadas são iguais às da `homolog`
`a1192b6` (refeito com md5 dos dois lados). As 6 chamadas da QA, nas respostas cruas: 201 com 233/84909, o mesmo
233/84909 na repetição, 200 só com o número trocado, 422 em `cidade`, 422 fora do Brasil, 422 em `logradouro`.
O fechamento leu o 84909 no teste05: PR, município 4115200, país 1058. O lado de cá passou de 9 para 10 endereços.

**O que funcionou:**
- A Arquiteta achou sozinha que o `f0d4ea9` do pedido é só documentação (o código está no `9ccb300`) e trocou a URL
  do site pela da Api.
- Ela simulou o `curl` do dev na guarda antes de planejar e por isso deixou as chamadas para a QA.
- A QA foi barata e certa. O fechamento mediu nos dois bancos, em vez de confiar no relato.
- **"O que a SPEC não decide vira pendência" foi exercitado e deu certo:** a UF de endereço fora do Brasil (C7 grava
  "Buenos Aires"/"Bu", o Ctrl-e grava nulo) virou p-1 como decisão de produto, sem correção por conta própria.
- **O chat ficou barato** (US$ 1,82, contra US$ 19,82 e US$ 26,03 nas duas anteriores) e acertou dois de quatro
  pontos de verdade: login e senha faltando no fluxo da SPEC; 11 de 22 arquivos no plano. Na conclusão ele refez o C1
  e leu as chamadas cruas.

**Achados:**
1. **Plano de fase de ambiente aprovado com comandos que a guarda recusa.**
   - Caso: os passos 1b e 1c usavam `git hash-object` e `find … -exec git hash-object` no servidor. O
     `comandoRemotoPermitido` estaciona os dois ("não é reconhecido como leitura"); `LC_ALL=C find … | sort | xargs
     md5sum` passa.
   - Custo: 2 triagens e 3 fases acrescentadas (2, 3 e 4), cerca de 20 min e US$ 1,80.
   - Causa: a Arquiteta simulou só o comando do dev, não os do ambiente. O `aprovar_plano` não confere comando de
     fase de ambiente, e o chat aprovou sem testar.
   - Remédio: o `aprovar_plano` passa cada comando entre crases de fase `ambiente` pelo `comandoRemotoPermitido` e
     recusa o que estaciona, citando o motivo. Opcional: `git hash-object` sem `-w`/`--stdin` no `GIT_LEITURA`.
2. **Teto de 3 observações do techlead, gasto antes da saída óbvia.**
   - Caso: depois da recusa, o techlead tinha o md5 do servidor, mas já não podia rodar no clone o mesmo `find |
     xargs md5sum` (2 recusas do teto, `observacao-recusada n=4`). Foi para a triagem.
   - Remédio: comando recusado pela guarda não conta no teto, ou a recusa já traz a forma aceita.
3. **Medição de suíte numa verificação sem código** (fase 5, origem review).
   - Caso: a SPEC deixava a suíte de fora. O review escreveu "Suíte: não rodada (verificação sem código alterado)" e
     o contrato obriga uma fase de medição antes de liberar.
   - Custo: pequeno (US$ 0,40, ~5 min), mas é passo sem serviço.
   - Remédio: sem diff de código na atividade, o "não rodada" com esse motivo dispensa a medição.
4. **Prova de 0 byte** (nit do review): o `diff-md5-c1.txt` vazio não distingue "sem diferença" de "não rodou".
   - Remédio: a prova de comparação imprime as contagens dos dois lados e "0 diferenças".
   - A Arquiteta já anotou a lição.
5. **Chat:**
   - Errou num cartão: no plano revisado mandou "aprovar, sem comentário" e conferiu só o lado do git. Foi o cartão
     que travou a fase 1.
   - Remédio: pelo achado 1; com a guarda no `aprovar_plano`, o chat não precisa simular.
   - Não consegui confirmar se ele usou subagente: a transcrição da conversa não estava onde procurei.

**Não posto à prova:** Ctrl-e fora do ar (503, C11 da 6.2); a correção "casos da instrução no pacote do techlead"
(só a fase 4 teve dev, sem caso de borda); a abertura na branch padrão (o clone já estava na `homolog`, em dia).

**Da REIN, fora da Mikoshi:**
- A inclusão repetida devolve 201, e não 200, para o mesmo endereço.
- p-1, a UF fora do Brasil: decisão de produto do Jean.
- Dado criado: endereço 233 ↔ 84909 no cliente 380, para reaproveitar.

## 9. Análise da 6.3 (REIN, Nova OS com o endereço principal, 07/11)

Atividade `rein-2026-11-07-nova-os-ja-com-o-endereco-principal-do-cliente-selecionado-c`, desenvolvimento, porte
médio, só no Ctrle7Web. Primeira atividade de código da REIN depois das pontes `1e736b5` e `9cfd550`, e a primeira com
o chat em Sonnet. Os deploys `47c0464`/`b23f2dd` vieram depois dela.

**Números** (`medir-atividade.mjs`):

| | 6.1 (05/11) | 6.2 (06/11) | aceite da 6.2 (07/11) | 6.3 (07/11) |
|---|---|---|---|---|
| Tempo total | — | 10h14 | 1h31 | 3h41 (1h36 sem as esperas; 2h05 de espera do Jean) |
| Custo da atividade | US$ 21,41 | US$ 51,51 | US$ 10,97 | US$ 15,05 (condução 48%; Arquiteta 66% da condução) + fundo US$ 0,95 |
| Custo do chat | US$ 26,03 | US$ 19,82 | US$ 1,82 | US$ 2,43 (6 turnos, contexto máx. 162 mil, 1 renovação) |
| Cartões ao Jean | — | — | 4 | 5 (SPEC, plano 3×, merge) |
| Fases | — | — | 1 → 5 | 3 no plano → 5 (1 do review, 1 de medição) |
| QA | — | 2 rodadas | 1 rodada, 7 de 7 | 1 rodada, 8 de 8, US$ 0,74 |
| Juiz | 7,8 | 7,8 | — | 7,7 |

**Resultado conferido à mão:** o diff de código do `a6d75fe` são 7 linhas em `useClienteDaOs.ts`
(`find((e) => e.principal)?.id ?? [0]?.id ?? null`, sem reordenar), o `<span>` da marca em `SecaoCliente.vue` e o
campo opcional em `formularioOsNova.ts`. O `principal` chega como booleano de verdade: `EnderecoResource.php:40` faz
`(bool)` e o model tem o cast `boolean`, então `"0"` não vira verdadeiro. Não rodei a suíte de novo: no mesmo commit,
a fase 5 rodou a suíte inteira (190 arquivos, 2091 testes, todos verdes), e o review e o chat também a rodaram.

**O que funcionou:**
- **A abertura na branch padrão** rodou às 14:47, com `clones-atualizados`. O Ctrle7Web saiu da `homolog` em dia.
- **O chat ficou barato e acertou:**
  - conferiu no código a premissa da SPEC, com as linhas;
  - achou o build sem `VITE_BASE`/`VITE_API_URL` antes do Jean, com a mensagem de devolução pronta;
  - no merge, conferiu o diff e o fast-forward e rodou os testes;
  - não usou subagente: as duas transcrições não têm `Agent` nem `Task`.
- **A publicação deu certa na primeira:** em 2m34, build com as variáveis, os dois `grep` antes do `mv`, md5 e
  `6.6.0.commit`. A QA provou 8 de 8 na tela e pela API numa rodada só.
- **O review (Opus) achou um defeito de verdade:** o caso de teste com o nome errado, no achado 4.

**Achados:**
1. **A guarda do "imperativo" barrou uma pergunta certa, e a Arquiteta decidiu o contrário sozinha.**
   - Caso: às 15:31 a Arquiteta perguntou onde a QA prova a tela. A opção recomendada era "Publicar a branch; QA
     antes do merge". O `perguntar_ao_jean` recusou porque a pergunta dizia "no servidor" e a opção começava por
     "Publicar". A recusa mandou usar "Rodei"/"Ainda não", que não serve para uma decisão de plano. Ela desistiu da
     pergunta e mandou um plano sem a publicação ("A publicação do site e a prova em tela não estão neste plano"),
     embora a SPEC tivesse a prova na homologação dentro do escopo.
   - Custo: a primeira devolução do Jean e dois cartões de plano a mais. Foram 84,6 min de espera em 3 cartões de
     plano, onde 1 bastaria.
   - Causa: `PERGUNTA_DE_ACAO_NO_SERVIDOR` casa "no servidor" em qualquer pergunta, e `OPCAO_NO_IMPERATIVO` inclui
     `publicar`, que é uma ação da própria atividade (`publicar_no_ambiente`), não do Jean (`arquiteta.ts:347-349`,
     `:9246`).
   - Remédio: tirar `publicar`/`subir` do imperativo, porque quem publica é a atividade, e exigir um comando do Jean
     (sudo, systemctl, reload) em vez de "no servidor". A recusa deve dizer como manter a pergunta e nunca abrir
     espaço para decidir o oposto do recomendado.
2. **O comando de build da fase de ambiente não foi conferido contra a ficha.**
   - Caso: a fase 3 dizia "gerar o build pelo script `build` do package.json", sem as duas variáveis que a ficha
     exige (`homologacao.publicacao.build.Ctrle7Web`). Foi a segunda devolução do Jean.
   - Causa: a Arquiteta estourou o teto de 6 observações antes de ler o `publicacao.md`; o pacote do techlead diz
     isso no item D. O `9cfd550` só testa se a guarda aceita o comando, não se ele bate com a ficha.
   - Remédio: no `definir_fases`/`acrescentar_fase`, numa fase de ambiente que faz o build de um repositório com
     `publicacao.build.<repo>` na ficha, a instrução tem de trazer esse comando literal. Se não trouxer, a fase é
     recusada e a mensagem cita o comando.
3. **`documentar` num repositório sem branch da atividade.**
   - Caso: no fechamento, a Arquiteta mandou documentar a regra nova em `Ctrle7Api/docs/produto/os-e-projeto.md`,
     cuja linha 91 diz "o de menor id, não o principal". O subagente escreveu, mas a ferramenta respondeu "NÃO mudou
     nenhum arquivo". O `consolidar` recusou ("a branch atual é homolog, protegida"), a nota foi desfeita (US$ 0,49
     nas duas chamadas) e virou uma atividade nova (p-1) para colar um parágrafo.
   - Causa: o `diffDoProjeto` mede só os repositórios das fases e das branches da atividade
     (`repositoriosDoDiff`, `arquiteta.ts:3623`). Nenhuma ferramenta abre a branch da atividade num repositório que
     só recebe documentação.
   - Remédio: `documentar` num repositório do projeto sem branch abre a `feat/<slug>` a partir da base dele e passa
     a medi-lo. A documentação entra no cartão de merge junto com o resto.
4. **Uma fase do review fechou com o diff vazio e o achado ficou aberto.**
   - Caso: o review deu `[corrige]` porque o caso de `TabelaItensOs.test.ts:579` se chama "ao editar uma OS
     existente", mas monta a `SecaoCliente` da Nova OS. A fase 4 pedia para renomear. O techlead decidiu
     `ja-coberto` e o dev achou que o título já servia, então o diff saiu vazio. O título continua o mesmo no
     `a6d75fe`, mas o corpo do commit diz "renomeado o caso… para descrever o que ele de fato prova", e a Arquiteta
     citou o commit como prova no fechamento.
   - Custo: a fase 4, a fase 5 (achado 5) e uma atividade nova (p-3).
   - Remédio: numa fase de origem review cuja instrução muda um arquivo, o `julgar_fase` não aceita diff vazio sem
     uma citação do trecho que já atende. Quem escreve a mensagem de commit só descreve o que está no diff.
5. **Medição da suíte depois de uma fase que não mudou nada.**
   - Caso: o `concluir_atividade` exigiu a fase 5 ("a suíte do review é anterior às fases 4") com o diff da fase 4
     vazio. Custou cerca de 6 min e US$ 0,40.
   - Remédio: medir pelo diff real desde a suíte do review. Sem arquivo novo tocado, a medição é dispensada. É a
     mesma regra do `9cfd550`, que hoje só vale para verificação e investigação.
6. **Chat:**
   - `AskUserQuestion`, já corrigido no `47c0464`:
     - foram 3 cartões próprios, e 2 ficaram 30 min presos até o tempo esgotar;
     - o primeiro, às 15:39, trazia o achado certo ("fechar só com código+testes, sem prova em tela"), mas só como
       pergunta: nunca virou texto no chat. O Jean devolveu às 16:00 sem ver a recomendação;
     - o segundo voltou com "siga com a sua recomendação", e o chat escreveu "Sem resposta a tempo — sigo com a
       recomendação: Aprovar" às 17:19, 8 min depois de o Jean aprovar na dock.
   - **Custo no diário:** "Chat respondeu (US$ X)" mostra o acumulado da sessão do chat, não o da resposta
     (0,55 → 1,45 → 1,56; renovou; 0,24 → 0,42 → 0,87). O `medir` soma certo, US$ 2,43.
     - Remédio: em `compartilhado/diario.ts`, mostrar a diferença para o valor anterior da mesma sessão.
7. **Clone do Core parado:** `app/config/config.php` e `app/config/integracao.php` estão com `skip-worktree`, a
   `6.6.0` local está 53 commits atrás da `origin/6.6.0`, e o fast-forward falha na abertura e no fechamento de
   toda atividade da REIN. A leitura do Core está velha desde 26/10.
   - Não é código da Mikoshi: é um acerto no clone da VPS, que depende do ok do Jean.

**Não posto à prova:**
- "o que a SPEC não decide vira pendência";
- a prova de 0 byte;
- os casos da instrução no pacote do techlead (não achei o trecho no pacote);
- a `.IA` local do documentador: a `.IA` do Ctrle7Web é versionada e foi commitada (`7ecae7b`);
- o deploy de 07/11 às 18:34Z.

**Da REIN, fora da Mikoshi:**
- p-1 (nota de produto no Ctrle7Api) e p-3 (nome do caso de teste) viraram atividades e estão em `~/atividades`;
- o item 6.3 do checklist ainda está `[ ]`;
- dado criado: OS 1024 (id 24) do cliente 380 no teste05.

**Correções (07/11 à noite, com o ok do Jean):**
- **Achados 2, 3 e 4:** entraram pelo `8d05673`, de outra sessão que analisou a 6.3 em paralelo. Esse commit foi
  implantado às 19:47Z (backup `backup-2026-11-07-1947-local`) e faz:
  - o build EXATO da ficha na fase que publica, e o passo `build` do `publicar_no_ambiente` exige o comando da ficha;
  - `documentar` cria a branch no repositório que não tem;
  - a fase do review sem diff só fecha depois de a triagem ser respondida.

  O mesmo commit traz ainda:
  - a QA só dispensada pelo Jean;
  - os casos rotulados da instrução;
  - o commit no ar.

  Essas três ficam fora desta análise. A versão que escrevi destes achados ficou só na branch local
  `lote-6-3-f8fbf34`.
- **Achado 1, neste commit:** `publicar`/`subir` saíram de `OPCAO_NO_IMPERATIVO`. A recusa agora diz que é de forma e que
  não autoriza decidir o contrário.
- **Achado 5, neste commit:** em `suiteVelhaNoMerge`, uma fase com `arquivosTocados: []` não envelhece a suíte do review.
- **Achado 6 (web `1c302a9`, implantada às 21:20Z):**
  - o diário mostra o custo do turno do chat como a diferença para o acumulado da sessão;
  - a conta zera numa sessão nova e no `conversa-aberta`;
  - no log real da 6.3 deu 0,55 / 0,90 / 0,11 / 0,24 / 0,19 / 0,44, que somam US$ 2,43.
- **Achado 7, o clone do Core:** segue para o Jean.
