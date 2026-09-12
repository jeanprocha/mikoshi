# Mikoshi — G.17: as decisões da Arquiteta na conversa, e o que o teste do laboratório ensinou

> Nasce do primeiro fluxo inteiro rodado pela Mikoshi (2026-09-11, `docs/G16-VALIDACAO-DO-FLUXO-PELA-MIKOSHI.md`): pedido por voz → SPEC → gate reprovado com comentário → plano refeito → 11 fases → review de fase e final → consolidação → backlog, em 48 min e US$ 6,50. O fluxo fechou; o que doeu foi a interação com as decisões dela e o que a tela mostra enquanto ela trabalha.

Decisões do Jean (2026-09-11): **A** as perguntas e o gate viram cartões de decisão no chat, como as caixas do Claude Code, com opções, recomendação e "outro"; **C** o histórico do plano fica no arquivo único, com um seletor de versões na tela; **E** "trabalhando" é ciano, não dourado.

## §A — Cartões de decisão no chat (Agente A: main + ponte; Agente B: tela)
- `perguntar_ao_jean` (arquiteta.ts) ganha `opcoes` (2–5, cada uma `{rotulo, porque}`), `recomendacao` (o rótulo recomendado) e a `fraseParaOJean` que já existe. O JSON da pergunta leva os campos; `trabalho.ts` guarda `PerguntaAberta` por projeto e emite `perguntas-abertas` (mesmo desenho de `gates-do-plano`).
- Canal `arquiteta:responder-pergunta` `{ apelido, id, opcao?, texto }` → `responderArquiteta` com o texto final ("<rótulo>: <porque>" quando escolheu opção; o texto livre quando "outro"; os dois quando ambos), marca decidida-pela-tela (mesma corrida do gate), turno sintético curto para a conversa saber, `pergunta-respondida`.
- **Nada abre a tela sozinho:** `abrirChat()` sai de `aoPerguntar`/`aoAvisar`. Fica a frase falada, o sino e o cartão.
- **AVISOS vira uma linha por evento**, sem o texto da pergunta/plano: "a arquiteta do laboratório tem uma pergunta" / "quer o seu ok no plano", com a hora e a chave `abrir`, que leva ao cartão no chat (ou ao PLAN.md, no gate).
- **Cartão de decisão no chat** (`components/CartaoDecisao.tsx`, mesma matéria do cartão de confirmação): serigrafia `A ARQUITETA DO LABORATÓRIO PERGUNTA`, o texto dela em prosa (markdown, rolável se longo), as opções como chaves com o porquê em pin, a recomendada marcada (`recomendada`), a opção `outro` com campo, e `responder`. Depois de responder: `✓ respondido: <opção>`; se o Jean responder por voz antes, o cartão vira `✓ respondido por voz`. O gate do plano ganha o mesmo cartão: resumo dela (com "o que eu decidi por conta própria"), a chave `ver o plano` (primária, não fantasma), o campo de comentário e `aprovar`/`reprovar`; a barra dentro do `PLAN.md` continua.
- Vale pela mesa (web).

## §B — Voz: a resposta em duas frases (Agente D)
Às 21:35:39 e 21:35:43 saíram dois turnos ("As prioridades devem ser baixa, média e alta." e a frase inteira), sem `costura`. A continuação de 4 s devia ter emendado (janela de 15 s). Diagnosticar no log e no `costura.ts`/`voz:ambiente`, e garantir: a segunda frase substitui ou anexa ao turno anterior (interrompendo o modelo se ele já começou) em vez de virar um turno novo. Teste seco com o par real.

## §C — Versões do plano na tela (Agente C)
`PLAN.md` já guarda "## Plano (hh:mm)", "## Plano — revisão (hh:mm)", "## Plano aprovado pelo Jean (hh:mm)" e "## Fase acrescentada durante a execução (hh:mm)". Um parser puro em `shared/documentos.ts` (`versoesDoPlano(markdown)`) separa as seções de plano em versões datadas; a aba DOCUMENTO mostra `PLAN.md · 3 versões` e o visualizador ganha um seletor (chaves `v1 00:38`, `v2 00:44`, `aprovado 00:49`, `atual`) que filtra para a versão; o mesmo para `SPEC.md` ("## SPEC (hh:mm)" e "## SPEC — o que mudou…"). Nada muda na metodologia nem no arquivo.

## §D — Linha do tempo e faixa ao vivo (Agente B)
- Linha do tempo: pergunta, resposta e anotação truncadas a 2 linhas com `abrir` (expande no lugar).
- Faixa ao vivo do cabeçalho: só a atividade **selecionada** (nenhuma selecionada → só o LED e o status); texto curto `arquiteta · laboratório · fase 3 de 8 · há 03:04`; a instrução da fase inteira sai (mora na trilha, no `title` do ponto).

## §E — Cores: trabalhando é ciano (Agente C)
"Modo trabalho" deixa de re-tingir de dourado o fio, o card FASES e o LED. Trabalhando normalmente = ciano de sinal (fio fixo, LED ciano); esperando o Jean = laranja (já é); dourado só no ponto da fase em curso na trilha. DESIGN.md: a entrada "Dourado de Trabalho" encolhe para isso, e a Regra da Pilha Única perde o degrau "modo trabalho". `useStatusLinha`, `etapas.ts`, `CardAtividades`, tokens.

## §F — Custo sem notificação (Agente A)
O item 9 do contrato manda parar e perguntar ao Jean acima de US$ 5. Sai: o custo é registrado no `historico.md` a cada fase (já é) e em `atividade.json`; a Arquiteta só menciona o total na conclusão. `ponte/metodologia.md` (semente) muda; o vivo na VPS é aplicado à parte, com o ok do Jean. Se houver eval/teste que cobre a regra, ajustar.

## §G — Trilha com muitas fases (Agente C)
Nome só no ponto em curso e no ponto sob o mouse (`title` em todos); os outros só o número dentro do ponto (12px → 16px para caber). Com mais de 8 pontos, a trilha quebra em duas linhas de igual tamanho. Etapas S e P sempre com nome. Captura com 3, 8 e 12 fases.

## §H — Validador e relógio (Agente A)
`fluxo-review` lê o `tipo` da chamada de `revisar_mudanca` (o evento `ferramenta-inicio` carrega o input); `fluxo-plano-refeito` conta gates (`arquiteta-perguntou` tipo gate-plano com `em` posterior a uma decisão `reprovar`); `--vps` sem `~` entre aspas (`"$HOME"/backlog/…`); a régua "pedido → registrada" vira "pedido → sessão da Arquiteta em <60 s" e "registrada em <15 min"; o `atrasoMs` negativo vira `desvioRelogioMs` estimado (mediana de `em − chegouEm`) e o validador desconta. Anotar em PENDENTE-JEAN: conferir o NTP da VPS (`timedatectl`).

## Roteiro de teste (preenchido ao fim)
