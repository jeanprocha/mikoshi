# G.18 — A dock lateral de atividade, sempre visível

**Pedido do Jean (2026-09-12, depois do segundo teste do laboratório):**

> J6 — fazer ela ser sempre visível, mas de uma outra maneira. Ela é uma dock lateral, que tem a versão recolhida e expandida, como um menu lateral; com o tempo vamos colocar mais opções, hoje é Linha do Tempo e Documentos. Ela pode iniciar vazia, sem contexto, e daí tem duas opções: ou seleciona uma atividade no card Fases, que é a funcionalidade padrão de hoje; ou seleciona uma atividade da pasta Backlog, e aí ela carrega Linha do tempo e Documentos dessa atividade.

**O que existe hoje** (`Ilha.tsx`, G.13 §6): a coluna esquerda do palco só monta com uma atividade SELECIONADA no card FASES. Dentro dela, a miniatura da cabine (quando há quadro) e o `Espelho` com as abas LINHA DO TEMPO (id interno `'execucao'`) e DOCUMENTO (DISCOVERY existe no código, escondida; VPS mudou para a dock do chat). Quando a atividade conclui, o card some, a seleção vai junto e a coluna desaparece — o Jean fica sem acesso à linha do tempo, aos documentos e ao REVIEW.md do que acabou de fechar (G.17 §J.6).

## 1. O desenho

### 1.1 Dois estados, sempre presente no palco

- **Recolhida:** um trilho vertical de 44px com um ícone por aba (LINHA DO TEMPO, DOCUMENTOS) e, no rodapé, o ícone de expandir. Clicar num ícone expande a dock JÁ NAQUELA aba. Sem título, sem texto — só os ícones com `title`. Sem alça de arrasto.
- **Expandida:** a largura `esquerda` de sempre (300–620px, alça de arrasto, duplo clique volta a 380). Cabeçalho com o contexto (abaixo), a barra de abas do Espelho, e uma chave "recolher" (ícone `‹`) no canto direito do cabeçalho.
- O estado recolhida/expandida persiste em `localStorage['mikoshi.palco.tamanhos']`, que sobe para `versao: 2` com o campo `esquerdaRecolhida: boolean` (padrão `false`). `tamanhos.ts` continua puro; um objeto `versao: 1` válido MIGRA somando o campo novo (não cai no padrão inteiro — o Jean já arrastou os tamanhos dele).
- A miniatura da cabine continua ACIMA do Espelho na dock expandida; recolhida, não aparece (nada além de ícones cabe em 44px).
- `gradePalco` recebe a largura efetiva (44 ou `esquerda`); `temEsquerda` deixa de existir — no palco a coluna sempre está na grade.

### 1.2 O contexto da dock

```ts
type ContextoDaDock =
  | { origem: 'viva'; apelido: string; slug: string; titulo: string }
  | { origem: 'backlog'; apelido: string; slug: string; titulo: string; estado: string; concluidaEm: string | null }
  | null
```

- Nasce `null`. O cabeçalho da dock expandida diz **"sem atividade"** e, abaixo, em Cinza Rótulo: "selecione uma no card FASES, ou escolha uma do backlog", com a chave `backlog` ao lado.
- **Fonte 1 — o card FASES:** selecionar uma linha põe `{origem:'viva', …}` (o `ResumoAtividade` já traz `slug` e `titulo`). É o comportamento de hoje; desmarcar a linha volta a `null`. A trilha de fases no card continua como está.
- **Fonte 2 — o backlog:** a chave `backlog` no cabeçalho abre, DENTRO da dock, um seletor. **Pedido do Jean (mesmo dia): "filtrar por projeto e também por dia, sempre o mais atual em cima."** Dois filtros em cima, como pins clicáveis: PROJETO (`todos` + um pin por apelido que tem algo no backlog) e DIA (`todos` + um pin por `dataSlug` presente, mais recente à esquerda; o dia mostra `12/09`). Abaixo, a lista filtrada, SEMPRE mais recente em cima (`concluidaEm` desc, `dataSlug` desc como desempate): `data · título · estado` (`concluida`/`cancelada`), com o apelido como pin quando o filtro de projeto é `todos`. Escolher uma põe `{origem:'backlog', …}` e limpa a seleção do card FASES (o filete ciano some da linha). Selecionar de novo no card troca para `viva`. Uma chave `×` no cabeçalho volta a `null`. Os filtros são estado local do seletor (não persistem).
- O cabeçalho com contexto mostra: o título da atividade (Texto) e o pin `apelido · viva` (LED ciano) ou `apelido · concluída 12/09 03:08` (sem LED). O slug em `title`.
- Quando a atividade viva selecionada conclui (sai da lista `atividades`), a dock NÃO perde o contexto: ele vira `origem:'backlog'` sozinho, com o mesmo slug — a linha do tempo e os documentos passam a vir do backlog. É exatamente o caso do J.6.

### 1.3 O que cada aba mostra por origem

- **LINHA DO TEMPO, viva:** como hoje (`pedirLinhaDoTempo(apelido)` → eventos do JSONL + `historico.md` + nó `agora`).
- **LINHA DO TEMPO, backlog:** `pedirLinhaDoTempo(apelido, slug)` → o main lê `historico.md` da pasta (`lerDocumentosDeAtividade`, que já procura em `~/atividades` e depois `~/backlog`) e monta `eventosDoHistorico(historico, dataDoSlug)` + um evento `concluida`/`cancelada` no `concluidaEm` do `atividade.json` quando houver. Sem JSONL, sem nó `agora`. O evento `linha-do-tempo` passa a carregar `slug`, para a tela casar apelido+slug e não misturar com a viva do mesmo projeto.
- **DOCUMENTOS (rótulo novo; id interno `'documento'` fica):** a lista de sempre, só que a raiz vem do contexto: `/home/jean/atividades/<slug>` (viva) ou `/home/jean/backlog/<slug>` (backlog). O recarregamento automático ao chegar `atividade` do mesmo projeto só vale para `viva`. Abrir um documento na aba do chat continua por caminho (`lerDocumentoVps`), sem mudança.
- Vazia (`null`): as duas abas mostram o texto de "sem atividade" com a chave `backlog`.

### 1.4 O backlog, uma ida SSH só

- API nova `pedirBacklog()` → evento `backlog` com `itens: ItemDoBacklog[]` (contrato em `types.ts`). O main percorre os hosts remotos distintos dos projetos registrados (hoje um: `mikoshi`), roda um script puro `construirScriptBacklog()` (`historicoProjeto.ts`) que faz `cat` de `~/backlog/*/atividade.json` com marcadores, e interpreta com `interpretarBacklog(saida, apelidosConhecidos)` (pura): o `apelido` de cada pasta é o prefixo `<apelido>-` casado contra os apelidos registrados (o campo `projeto` do JSON, quando existir, vence). Pastas sem JSON válido são descartadas em silêncio. Cache de 60 s no main; a tela pede ao abrir o seletor.
- Só leitura, sob `$HOME/backlog` — mesma defesa de sempre (`apelidoValido`/`slugValido` antes de qualquer caminho virar comando).
- Vale pela mesa também (o canal não é só-local: nada sensível, é o mesmo que `historico_do_projeto` já conta).

### 1.5 Fora do escopo

- Mesa (web): continua com `DockAtividade` + Espelho como estão; as props novas do Espelho têm default que preserva o comportamento dela.
- Mais abas (o "com o tempo vamos colocar mais opções"): a estrutura recolhida/expandida já as comporta; nenhuma entra agora.
- Busca por texto no seletor de backlog: não agora (os filtros por projeto e por dia entram; texto livre fica para quando a lista pedir).

## 2. Contrato (`src/shared/types.ts`, aditivo — já escrito antes dos agentes)

- `ItemDoBacklog = { apelido, slug, titulo, estado, dataSlug: string | null, concluidaEm: string | null }`.
- Evento `{ kind: 'backlog'; itens: ItemDoBacklog[]; erro?: string }`.
- Evento `linha-do-tempo` ganha `slug?: string` (preenchido sempre que o pedido veio com slug).
- API `pedirBacklog: () => void` e `pedirLinhaDoTempo: (apelido: string, slug?: string) => void`.
- Canais: `trabalho:pedir-backlog` (sem payload) e `trabalho:pedir-linha-do-tempo` passa a aceitar `string | { apelido: string; slug: string }`.

## 3. Execução (dois agentes Sonnet, territórios separados)

- **Agente M (main):** `historicoProjeto.ts` (`construirScriptBacklog`, `interpretarBacklog`, puras), `linhaDoTempo.ts` (`eventosDeAtividadeFechada(historico, dataBase, estado, concluidaEm)`, pura), `trabalho.ts` (`pedirLinhaDoTempo(apelido, slug?)` com o caminho do backlog; `pedirBacklog()` com cache), `projetos.ts` (a ida SSH do backlog por host), `index.ts` (os dois canais), `mesa.ts`, `preload/index.ts`, `transporte/transporteIpc.ts` + `transporteWs.ts` (só o mapeamento dos canais). Testes: `test:linha-do-tempo` (+`eventosDeAtividadeFechada`), novo `test:backlog` (script + parser com fixture sintética), prova real pela função bundlada por SSH só-leitura, como no G.17 §I.
- **Agente R (tela):** `palco/tamanhos.ts` (v2 + migração) + `usePalcoRedimensionavel.ts` + `test:tamanhos-palco`; `ilha/dock/` novo (`DockLateral.tsx` com o trilho recolhido e o cabeçalho, `SeletorBacklog.tsx`, `useContextoDaDock.ts`, `useBacklog.ts`); `Ilha.tsx` (grade, contexto, a coluna sempre presente); `Espelho.tsx` (prop `contexto`, rótulo DOCUMENTOS, defaults preservando a mesa); `linhaDoTempo/useLinhaDoTempo.ts` + `LinhaDoTempo.tsx` (slug); `documentos/useListaDocumentos.ts` + `ListaDocumentos.tsx` (raiz por origem); `CardAtividades.tsx` (seleção limpa quando o contexto vira backlog); CSS; captura headless (cenas: vazia recolhida, vazia expandida, viva, backlog, seletor); `DESIGN.md` (Layout: a coluna esquerda sempre existe, dois estados; componente "Dock de Atividade"; o Don't "coluna esquerda sem seleção não existe" sai). Codifica contra o contrato do §2; o `duble-preload.js` da captura responde `backlog` e `linha-do-tempo` com slug.

## 4. Status (2026-09-12)

Implementado por dois agentes Sonnet. Main: `construirScriptBacklog`/`interpretarBacklog`/`ordenarBacklog`, `eventosDeAtividadeFechada`, `pedirLinhaDoTempo(apelido, slug?)`, `pedirBacklog()` com cache de 60 s, canais `trabalho:pedir-backlog`/`pedir-linha-do-tempo` com slug — prova real: 15 atividades no backlog da VPS (dkt 2, laboratorio 4, vps-teste 9). Tela: `ilha/dock/` (DockLateral, SeletorBacklog com filtros PROJETO e DIA, useContextoDaDock, useBacklog), tamanhos v2 com `esquerdaRecolhida`, Espelho com `contexto`, linha do tempo e documentos por origem; cinco capturas conferidas (vazia recolhida/expandida, viva, seletor com filtro de dia, backlog em DOCUMENTOS). Testes: backlog (novo), linha-do-tempo (+4), tamanhos-palco (65), contraste; typecheck e build limpos. Commit junto com o G.19 (contrato, preload e transporte compartilhados).
