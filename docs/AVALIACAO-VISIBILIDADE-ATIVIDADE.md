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
