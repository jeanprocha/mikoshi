# G.19 — Assuntos: uma conversa só, com contexto por assunto

**Pedido do Jean (2026-09-12).** Depois de pedir "até 3 conversas lado a lado" no card MIKOSHI, ele reformulou:

> Uma única conversa, sempre — a Mikoshi. Em vez de eu abrir várias conversas para mudar de assunto, falar de outro projeto, tentar limpar contexto, eu gerenciar a conversa da Mikoshi por assunto. Como a barra do Claude Code: "PESSOAL" é uma categoria, "melhorar meu currículo" é um assunto; "DKT" é uma categoria, "melhorar visual da home" é um assunto.
>
> Eu estou falando de um assunto e começo a falar de outro: ela identifica a mudança, busca e "carrega" o contexto do outro assunto para a conversa atual, sem fechar o anterior — ela mantém no contexto até 3 assuntos. Fiquei 10 minutos sem falar de um deles, aí ela fecha esse assunto. A lista da tela mostra os assuntos falados nos últimos 7 dias; passou de 7 dias ele só não aparece, mas continua sendo um assunto da categoria. A categoria tem um contexto geral de tudo: 20 assuntos em PESSOAL, a lista mostra os 3 dos últimos 7 dias, e a categoria tem uma memória/resumo dos 20. Ela identificar e puxar o assunto é um log na tela do chat, sem voz.

**Decisões dele (mesmo dia):** o pacote de um assunto é o resumo de até 300 palavras mais as últimas 10 trocas; o resumo no fechamento é escrito por Haiku no main; os três números (3 abertos, 10 min, 7 dias) são ajustáveis na aba CONFIGURAÇÃO; a lista fica à ESQUERDA da conversa, dentro do card MIKOSHI, no visual da barra de conversas do Claude Code.

**Por que encaixa.** O assunto NÃO é uma sessão do SDK que ela troca (isso custaria um `resume` de segundos a cada mudança). É um pacote de texto que ela puxa para dentro da conversa única com uma ferramenta — o resultado da ferramenta É o contexto carregado. A conversa do SDK continua uma só, com "retomando a conversa de hoje" e "nova conversa" como sempre. As sessões do SDK (a lista CONVERSAS da dock do chat) continuam existindo por baixo, intocadas nesta rodada.

## 1. Os dados

### 1.1 Um assunto é um arquivo

`~/Mikoshi/assuntos/<categoria>/<id>.md`, com `id` = slug do título + data de criação (`melhorar-meu-curriculo-2026-09-12`), único dentro da categoria:

```md
# Melhorar meu currículo
categoria: PESSOAL
criadoEm: 2026-09-12T14:03:10.000Z
tocadoEm: 2026-09-12T14:41:02.000Z

## Resumo
(até ~300 palavras — o que já foi decidido, o estado atual, o que falta; escrito por Haiku no fechamento, vazio num assunto recém-criado)

## Últimas trocas
- [12/09 14:03] Jean: quero mexer no currículo, tá desatualizado desde 2023
- [12/09 14:03] Mikoshi: Me manda o atual que eu marco o que envelheceu…
(até 10 trocas; cada lado cortado em ~400 caracteres; append a cada turno atribuído ao assunto, as mais antigas caem)
```

O parser/serializador é PURO (`src/main/assuntos.ts`, `lerAssunto`/`escreverAssunto`/`anexarTroca`/`slugDoAssunto`), testado a seco.

### 1.2 A categoria tem memória própria

`~/Mikoshi/assuntos/<categoria>/_categoria.md`:

```md
# PESSOAL
automatica: false

## Memória
- 2026-09-12 — Melhorar meu currículo: atualizou experiências até 2026, falta a foto e revisar o resumo.
- 2026-09-10 — Plano de treino: …
(uma linha por fechamento de assunto — a mais recente em cima; quando passar de 60 linhas, Haiku condensa as mais antigas em um parágrafo "## Antes")
```

- **Categorias automáticas:** cada projeto registrado (`projetos.listar()`) tem a pasta criada no boot com `automatica: true`; renomear/apagar essas é fora do escopo.
- **Categorias manuais:** nascem pela ferramenta (`abrir_assunto` com categoria nova) ou pela tela (`+` da barra). Nome livre, normalizado para pasta (`slugDaCategoria`, maiúsculas preservadas no `# título`).

### 1.3 Sincronização

`~/Mikoshi/assuntos/` entra em `sincronizarMente` ao lado de `memoria/` (espelho em `~/mikoshi-conversa/assuntos/` na VPS), mesmo mecanismo, sem regra nova. Nesta rodada só o PC escreve.

## 2. O main (`AssuntosService`, `src/main/assuntos.ts` + fiação em `index.ts`)

### 2.1 Estado em memória

- `abertos: { id, categoria, abertoEm, ultimaFalaEm }[]` — teto `assuntosAbertosMax` (Preferencias, padrão 3).
- `foco: id | null` — o último aberto ou re-aberto; quem recebe a atribuição de cada turno.
- Nada disso persiste entre reinícios do app: reabrir o app começa sem assunto aberto (a lista de recentes continua, porque é o disco).

### 2.2 A ferramenta `abrir_assunto` (a peça central)

Declarada em `ferramentas.ts` no molde das outras (zod + `tool`). Parâmetros: `categoria` (string), `titulo` (string), opcional `id` (quando ela sabe o slug pelo índice). Comportamento:

1. Acha o assunto: por `id` se veio; senão por título normalizado dentro da categoria (igualdade após slug); senão CRIA (arquivo novo, `Resumo` vazio) — e a categoria, se não existir.
2. Se já estava aberto: só vira foco; devolve `"já estava aberto — em foco agora"` (sem repetir o pacote, para não gastar contexto).
3. Se não estava: entra em `abertos` (se passou do teto, o mais antigo por `ultimaFalaEm` é FECHADO pelo mesmo caminho de §2.4 antes), vira foco, e devolve o PACOTE: `Resumo` + `Últimas trocas` + o parágrafo `## Memória` da categoria (cortado a 20 linhas) — é isso que "carrega o contexto".
4. Efeitos: `tocadoEm` = agora; emite `assuntos` (lista nova) e uma `nota` no chat: `↳ assunto: PESSOAL · Melhorar meu currículo` (o "log na tela"; `nota` já é o canal das linhas discretas, sem voz — `aoFalar` não é chamado). Log `assunto-aberto` `{ id, categoria, novo: boolean }`, nunca o texto.

Ferramentas menores, mesmo molde: `fechar_assunto(id)` (ela pode fechar quando o Jean disser "pronto, esse acabou") e `memoria_da_categoria(categoria)` (devolve o `_categoria.md` inteiro — "o que já falamos sobre PESSOAL?"). `renomear_assunto(id, titulo)` e `mover_assunto(id, categoria)` também existem para ela, porque o título que ela batiza na criação pode melhorar depois da primeira troca.

### 2.3 Atribuição de turnos

No mesmo lugar em que `index.ts` escreve o log `turno` (pergunta + resposta já conhecidas): se `foco` existe, `anexarTroca(foco, pergunta, resposta)` (cada lado cortado a 400 chars, teto de 10), `tocadoEm` e `ultimaFalaEm` = agora, emite `assuntos`. Sem foco, nada — a regra de quando abrir é dela (§2.6). Turnos sintéticos (a Arquiteta avisando, a tela decidindo) NÃO são atribuídos: só `origem === 'jean'`.

### 2.4 Fechamento por ócio

Um relógio de 30 s no `AssuntosService`: todo aberto com `agora - ultimaFalaEm > assuntoOciosoMin` fecha. Fechar = (1) Haiku (`chamarHaiku`, o mesmo padrão injetável de `briefingManha.ts`) recebe `Resumo` atual + `Últimas trocas` e devolve o `Resumo` novo (até 300 palavras, PT-BR, terceira pessoa, "o que foi decidido / estado / o que falta") e UMA linha para a memória da categoria; (2) escreve os dois arquivos; (3) tira de `abertos`, limpa `foco` se era ele; (4) emite `assuntos` e uma `nota`: `↳ assunto fechado: PESSOAL · Melhorar meu currículo` (sem voz). Log `assunto-fechado` `{ id, motivo: 'ocio' | 'teto' | 'ferramenta' | 'tela', ms }`. Se o Haiku falhar, o assunto fecha mesmo assim mantendo o `Resumo` antigo e a linha da categoria vira `"<título>: (sem resumo — Haiku indisponível)"` — nunca trava, nunca perde as trocas.

### 2.5 Canais da tela (contrato em `types.ts` §3)

`assuntos:listar`, `assuntos:abrir` (mesmo caminho de §2.2 — o pacote não pode voltar como resultado de ferramenta porque não há turno: fica em `pacotePendenteDeAssunto`, que `linhaDeContexto` consome no PRÓXIMO turno como `[assunto aberto pela tela — <pacote>]`, mesmo molde de `notaDeInterrupcaoPendente`), `assuntos:fechar`, `assuntos:criar`, `assuntos:renomear`, `assuntos:mover`. Nenhum é só-local (vale pela mesa: é o Jean autenticado). O evento `assuntos` sai em resposta a `listar` e sozinho a cada mudança.

### 2.6 O que ela recebe no prompt

- **Fixo, em `systemPrompt` (agent.ts), seção ASSUNTOS:** o que é um assunto; que toda conversa sobre algo concreto (um projeto, uma tarefa pessoal, um plano) pertence a um; que ela abre com `abrir_assunto` assim que percebe que o Jean mudou de assunto OU começou um novo — sem perguntar, sem anunciar por voz, o app mostra a linha; que pergunta solta ("que horas são", "toca uma música") não é assunto; que o título é curto e concreto ("Melhorar meu currículo", não "conversa sobre currículo"); que categoria de projeto é o apelido do projeto; que ela pode manter até N abertos e o app fecha os parados.
- **Dinâmico, em `linhaDeContexto` (por turno, compacto, uma linha):** `ASSUNTOS — abertos: PESSOAL·Melhorar meu currículo (foco), DKT·Visual da home · recentes (7d): REIN·osField, DKT·Erro variáveis no email · categorias: PESSOAL(20) DKT(5) REIN(3)`. Sem resumos aqui — o pacote só vem pela ferramenta. Teto de ~600 caracteres (corta os recentes primeiro).

### 2.7 Preferências

`Preferencias` sobe para `versao: 2` com `assuntosAbertosMax` (1–5, padrão 3), `assuntoOciosoMin` (2–120, padrão 10), `assuntosRecentesDias` (1–60, padrão 7). `migrar` normaliza como sempre (campo inválido cai no padrão do campo). `AssuntosService` lê as preferências a cada uso, nunca guarda cópia.

## 3. A tela

### 3.1 A barra ASSUNTOS, à esquerda da conversa, dentro do card MIKOSHI

- Coluna de 240px entre a borda esquerda do card e a coluna do chat (a dock da direita continua onde está). Recolhível para um trilho de 36px com o ícone de assuntos; estado em `localStorage['mikoshi.assuntos.recolhida']` (chave própria — `mikoshi.palco.tamanhos` é de outra rodada em andamento).
- Visual da barra do Claude Code (o print do Jean): categorias como seções em serigrafia com `+` à direita (novo assunto na categoria: campo inline, Enter cria e abre), seta para recolher a seção; assuntos como linhas com um marcador à esquerda — LED ciano cheio = aberto e em foco, LED ciano vazado = aberto, ponto Cinza Discreto = só recente — o título em Prata (Texto quando em foco), e "há 2 h"/"ontem" em pin. Categorias na ordem: as que têm assunto aberto primeiro, depois alfabética; dentro, `tocadoEm` desc. Categoria sem assunto recente aparece recolhida com o total em pin (`PESSOAL · 20`).
- Menu por assunto (⋯ no hover, mesmo padrão de `ListaDeConversas`): renomear, mover para categoria, fechar (só se aberto). Clique na linha: `abrirAssunto(id)`. Arrastar para outra categoria: `moverAssunto` (o mesmo `dragstart`/`drop` de `ListaDeConversas`, reaproveitado).
- Rodapé da barra: `+ categoria` (campo inline).
- Sem barra de busca; "mostrar mais" fica de fora (os recentes são poucos por construção).

### 3.2 O chat

- A `nota` `↳ assunto: …` já aparece como linha discreta (o mesmo desenho das notas de hoje). Nada novo a desenhar.
- O cabeçalho do card ganha, na faixa "ao vivo", o assunto em foco como pin quando existe (`PESSOAL · Melhorar meu currículo`), truncado.

### 3.3 CONFIGURAÇÃO

Três campos numéricos com rótulo e faixa, ao lado de modelo/especulação/backchannel, gravando por `definirPreferencias`: "assuntos abertos ao mesmo tempo", "fecha um assunto depois de (min) sem fala", "mostra na lista os assuntos dos últimos (dias)".

## 4. Execução (Sonnet, territórios)

- **Agente M (main):** `src/main/assuntos.ts` (novo: puras + `AssuntosService`), `ferramentas.ts` (as ferramentas), `agent.ts` (seção fixa do prompt + `secaoAssuntos` dinâmica via opts), `index.ts` (fiação: canais, atribuição no log `turno`, `linhaDeContexto`, `pacotePendenteDeAssunto`, boot das categorias automáticas), `preferencias.ts` (v2), `sincronizarMente.ts` + a chamada dela em index.ts (a pasta `assuntos`), `preload/index.ts`, `transporte/transporteWs.ts` (canais), `scripts/testar-assuntos.mjs` (novo) + `test:preferencias` (v2). Prova: função bundlada criando/abrindo/anexando/fechando num diretório temporário com um `chamarHaiku` falso.
- **Agente R (tela do card):** `src/renderer/src/App.tsx` (a barra, o pin no cabeçalho, estado de recolhida), `components/BarraAssuntos.tsx` (novo, com o visual de §3.1 — pode extrair de `ListaDeConversas` o que for reaproveitável, sem quebrá-la), `components/IconesConversas.tsx` ou `Icones.tsx` (ícone da barra), `assets/main.css`. Captura headless e `DESIGN.md` numa passada seguinte (o G.18 está com `scripts/captura/**`, `DESIGN.md` e `ilha/**` ocupados).
- **Passada final (depois do G.18 fechar):** `ilha/Configuracao.tsx` (§3.3), `DESIGN.md` (componente "Barra de Assuntos"), captura das cenas (barra com 3 categorias / recolhida / menu aberto).

## 5. Status (2026-09-12)

Implementado por três agentes Sonnet. Main: `assuntos.ts` (puras + `AssuntosService`, relógio de ócio, Haiku injetável, condensação da categoria acima de 60 linhas), cinco ferramentas (`abrir_assunto`, `fechar_assunto`, `memoria_da_categoria`, `renomear_assunto`, `mover_assunto`, liberadas em `risco.ts`), seção ASSUNTOS no prompt + linha dinâmica em `linhaDeContexto` + pacote pendente da tela, atribuição de turno no `RegistradorDeTurno` (só origem jean), preferências v2, sincronização da pasta `assuntos`. Tela: `BarraAssuntos` à esquerda do chat (240/36 px, categorias, marcadores, menu, arrastar, + assunto/+ categoria), pin do foco na faixa do cabeçalho, subseção ASSUNTOS em CONFIGURAÇÃO; DESIGN.md com o componente; quatro capturas conferidas. Testes: assuntos (13 blocos), preferencias (v1→v2), ferramentas, risco, memoria-trabalho, releitura, contraste; typecheck e build limpos.

**Achado da captura, pendente:** no cabeçalho do card o pin do assunto em foco fica colado ao pin do modelo (`haiku-4-5 PESSOAL · Melhorar…`) — falta um separador `·` entre os dois (`FaixaAoVivo.tsx`).
