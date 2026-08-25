# Mikoshi — G.6: Inbox proativa (Gmail + Agenda) 📥

> Ela passa a **procurar você**: vigia o Gmail e a Agenda em segundo plano, filtra o que importa (regras baratas + Haiku), e transforma isso em **propostas** — "chegou e-mail do contador pedindo a nota; quero responder que mando amanhã?", "reunião com a Ana em 10 min" — que ficam numa inbox esperando seu ok. Você aceita, ignora, ou deixa expirar. Nada é enviado sem confirmação.
> **Critério de aceite:** (1) um e-mail que importa vira proposta em <2 min, um que não importa (newsletter, promoção) nunca aparece; (2) evento da agenda avisa em voz 10 min antes — a menos que você esteja em reunião (modo discreto do G.5); (3) aceitar uma proposta de resposta gera o e-mail certo e **pede confirmação antes de enviar**; (4) custo da triagem medido e < US$ 0,10/dia; (5) desligar "ela lê meu e-mail" corta tudo na hora.

**Status:** planejado em 2026-08-23, a partir de [G4-IDEIAS-2026.md](G4-IDEIAS-2026.md) item 9 (e do [PLANEJAMENTO.md](PLANEJAMENTO.md) §"ordem acordada após a Fase 3": *"Gmail com OAuth + laço proativo filtrando com Haiku"*). Depende do G.5 (modo discreto já existe). O companion no celular (G4 item 4) é o passo seguinte natural — a inbox nasce desenhada para ter outro aprovador além do console.

## 0. O que a pesquisa decidiu (ago/2026)

| Pergunta | Resposta | Consequência |
|---|---|---|
| Usar um servidor MCP pronto de Gmail/Calendar? | O mais usado de Gmail (`gongrzhe/server-gmail-autoauth-mcp`) foi **arquivado em mar/2026**; os vivos (`nspady/google-calendar-mcp`, `taylorwilsdon/google_workspace_mcp`) e o **oficial da Google** (preview ago/2026, remoto, Gmail só `readonly`+`compose` — cria rascunho, **não envia**) todos exigem o **seu próprio OAuth client** de qualquer jeito. E nenhum resolve o laço proativo: MCP é ferramenta para o modelo chamar, não um vigia rodando sozinho. | **OAuth próprio, API REST direto do main, sem MCP externo.** Uma credencial só serve para os dois lados: o vigia (polling) e as ferramentas que o modelo usa. |
| Conectores Gmail/Calendar do claude.ai servem ao Agent SDK? | Não — [issue #59639](https://github.com/anthropics/claude-code/issues/59639) fechada como "not planned". | idem |
| OAuth de app desktop pessoal em 2026 | Loopback `http://127.0.0.1:porta` + PKCE continua valendo. Console virou "Google Auth Platform". **Em modo Testing o refresh token expira em 7 dias** — inaceitável. Saída documentada pela própria Google: publicar **"In production" sem verificação** ("se você é o único usuário, não precisa submeter"); aparece a tela "app não verificado → Avançado → continuar" uma vez, e o token deixa de expirar. Escopos `gmail.modify`/`gmail.send` são *restricted* (verificação custaria CASA Tier 2), irrelevante sem verificação. | Setup do Jean (§4) inclui publicar em Production. **Risco aberto:** um relato não oficial de que escopos restritos não verificados *podem* expirar — monitorar `invalid_grant` no log e mostrar "reconecte o Google" no console se acontecer. |
| Detectar e-mail novo sem Pub/Sub | `users.history.list(startHistoryId, historyTypes=messageAdded, labelId=INBOX)` = 2 unidades de cota; 6.000/min/usuário. Polling a cada 60 s é desprezível. 404 no historyId velho → full sync. | poller de 60 s |
| Agenda | `events.list` com `syncToken` (410 → full sync). 600 req/min. | poller de 2 min + agenda local de "próximos" em memória para o aviso de 10 min |
| Biblioteca | `googleapis` v175 e `google-auth-library` v11 mantidas (modo manutenção). | **`google-auth-library` + `fetch` na REST** — leve, sem puxar o monólito `googleapis` |

## 1. Desenho

```
 Google ──► gatilhos.ts (pollers 60s/2min) ──► triagem.ts ──► inbox.ts ──► console (cartões) + HUD (estado 'proposta') + voz (se couber)
                │                                 │                │
           google.ts (OAuth + REST)          regras + Haiku     ~/Mikoshi/inbox.json
                ▲                                                   │
                └──── ferramentas.ts (gmail_*, agenda_*) ◄── agente ◄── "aceitar" injeta um turno
```

### 1.1 `google.ts` — uma credencial, dois usos
- `GoogleService`: lê `~/Mikoshi/google-oauth.json` (o client que o Jean baixa, §4), guarda o token em `~/Mikoshi/google-token.json`, renova sozinho, expõe `get(url)`/`post(url, body)` já autenticados.
- Escopos: `gmail.modify` (ler, marcar, arquivar, rascunhar, enviar) + `calendar.events`. Um escopo a menos agora = reautorizar depois; melhor pedir de uma vez o que o bloco usa.
- `conectar()`: abre o navegador do Jean no consentimento, sobe um servidor loopback efêmero, recebe o código, troca por token. **É o Jean que autoriza no navegador** — a Mikoshi nunca vê nem digita senha. Botão "conectar Google" no console; status "conectado como …" no tooltip.
- `invalid_grant` → evento `google-desconectado` → nota no console + chip vermelho; pollers param até reconectar.

### 1.2 `gatilhos.ts` — o vigia (sem LLM)
- **Gmail:** a cada 60 s, `history.list` desde o último `historyId` (persistido). Para cada mensagem nova em INBOX: `messages.get(format=metadata)` (só cabeçalhos + snippet + labelIds) → entrega à triagem. Corpo inteiro **não** é baixado aqui.
- **Agenda:** a cada 2 min, `events.list(syncToken)` do calendário primário; mantém em memória os eventos das próximas 24 h. Um timer separado dispara `evento-em-breve` **10 min antes** de cada um (configurável). Evento novo/alterado/cancelado que chegou pela sincronização também vira item ("a Ana marcou reunião amanhã 15h").
- Estado persistido em `~/Mikoshi/gatilhos.json` (`historyId`, `syncToken`, ids já vistos — para não repetir depois de reiniciar).

### 1.3 `triagem.ts` — o que merece virar proposta
Duas camadas, a barata primeiro:
1. **Regras (zero custo):** descarta `CATEGORY_PROMOTIONS`, `CATEGORY_SOCIAL`, `CATEGORY_FORUMS`, qualquer coisa com cabeçalho `List-Unsubscribe`, remetentes numa lista de silêncio (`~/Mikoshi/gatilhos.json → silenciados`, que ela mesma alimenta quando o Jean diz "ignora esse tipo"). Sobra, na prática, e-mail de gente.
2. **Haiku isolado** (mesmo padrão da reflexão diária: `query()` sem ferramentas, `maxTurns: 1`): recebe remetente, assunto, snippet (≤ 300 chars), e o `perfil.md` resumido (quem é o Jean, quem escreve para ele) → devolve JSON `{ decisao: 'ignorar' | 'avisar' | 'propor', resumo: string, acao?: { tipo: 'responder' | 'criar_evento' | 'lembrar' | 'abrir', detalhe: string }, urgente: boolean }`. Custo ≈ US$ 0,001 por e-mail; registrado no orçamento (`orcamento.registrar('jean', 'claude-haiku-4-5', …)`, como a reflexão).
- Eventos de agenda **não** passam pelo Haiku: "em 10 min" é regra, sempre vira item.
- Meta de qualidade medida: **falso-positivo** (proposta que o Jean ignora) < 30 % na primeira semana, ajustando regras/prompt pelo log `triagem` (decisão + o que o Jean fez depois).

### 1.4 `inbox.ts` — as propostas
```ts
type ItemInbox = {
  id: string
  criadoEm: number
  expiraEm: number                      // e-mail: +24h; evento: quando começa
  origem: 'gmail' | 'agenda'
  titulo: string                        // "Contador: nota fiscal de agosto"
  resumo: string                        // uma linha do Haiku ou do evento
  acao?: { tipo: ...; detalhe: string } // o que ela propõe fazer
  urgente: boolean
  estado: 'pendente' | 'aceita' | 'ignorada' | 'expirada'
  ref: { gmailId?: string; threadId?: string; eventoId?: string }
}
```
- Persistida em `~/Mikoshi/inbox.json`; reiniciar o app não perde nada; expirados somem da UI mas ficam 7 dias no arquivo para a métrica de §1.3.
- **Aceitar** = injeta um turno no agente (o mesmo `enviarAoAgente()` que a voz usa), com origem nova `'inbox'` em `turno.ts` (hoje só `jean | teste` — o custo disso tem de aparecer separado no orçamento): *"[proposta aceita] Responder ao e-mail de <remetente> (id …) sobre '<assunto>': <detalhe>. Use as ferramentas gmail_*; me mostre o texto antes de enviar."* A partir daí é a conversa normal — ferramentas, cartão de confirmação no envio, voz.
- **Ignorar** = marca e, se o Jean disser "ignora sempre esse remetente/assunto", a Mikoshi chama `silenciar_remetente` (ferramenta nova) — a lista de silêncio cresce com o uso.
- Eventos `MikoshiEvent`: `inbox-item` (novo), `inbox-atualizado` (lista inteira, para a UI montar).

### 1.5 Ferramentas (servidor MCP `mikoshi`, em processo — como as de hoje)
| Ferramenta | Classe de risco (risco.ts) | Nota |
|---|---|---|
| `gmail_buscar(consulta, max)` | livre | sintaxe de busca do Gmail |
| `gmail_ler(id)` | livre | corpo inteiro só aqui, sob demanda |
| `gmail_rascunhar(para, assunto, corpo, threadId?)` | reversível | rascunho é apagável |
| `gmail_enviar(rascunhoId)` | **irreversível → confirma** | o cartão mostra destinatário + assunto + corpo |
| `gmail_arquivar(id)` / `gmail_marcar_lido(id)` | reversível | |
| `agenda_listar(de, ate)` | livre | |
| `agenda_criar(titulo, inicio, fim, descricao?, convidados?)` | reversível sem convidados; **irreversível com** (dispara convite) | |
| `agenda_alterar(id, …)` / `agenda_apagar(id)` | irreversível → confirma | |
| `silenciar_remetente(email ou dominio)` | livre | alimenta a lista da triagem |

### 1.6 Onde aparece
- **Console:** seção "propostas" acima do chat (cartões na mesma linguagem do `ToolCard`, borda superior ciano em vez de âmbar — é *proposta dela*, não *pedido de permissão*): título, resumo, botões **fazer** / **ignorar** / **abrir no Gmail**. Contador no cabeçalho (no anel achatado) quando há pendentes.
- **HUD:** estado novo `proposta` (prioridade: abaixo de `lembrete`, acima de `falando`? — **não**: abaixo de tudo que é "agora" e acima só de `repouso`/`acordou`; uma proposta pode esperar, uma voz em curso não). Pulso curto quando chega + microtexto "proposta: <título>" por 6 s; tick persistente enquanto houver pendente (reusa a posição do ponto de escuta? não — um segundo ponto, do outro lado).
- **Voz:** só em dois casos — `evento-em-breve` (sempre, é o ponto) e e-mail com `urgente: true`. E **nunca em modo discreto** (G.5): represa junto com os lembretes, fala quando sair da reunião.
- **Chat:** nota discreta "📥 nova proposta: …" para ficar no histórico — mesmo padrão do "⏰".

### 1.7 Privacidade (dito de cara, como no G.5)
- Para a triagem vai **remetente + assunto + snippet** (≤ 300 chars) ao Haiku — não o corpo. O corpo só é lido quando o Jean aceita uma proposta ou pede.
- Token e credencial ficam em `~/Mikoshi/` (fora do repo; `.gitignore` já cobre a pasta de runtime). Log de auditoria registra **ids, remetente e assunto**, nunca corpo.
- Dois toggles no console, independentes: **"ela lê meu e-mail"** e **"ela olha minha agenda"**. Desligar para o poller e esconde os pendentes daquela origem. Ligado por padrão depois de conectar.
- "Desconectar Google" apaga o token local.

## 2. Etapas

| # | Etapa | Entrega verificável |
|---|---|---|
| 6.1 | Setup Google pelo Jean (§4) + `google.ts` + botão "conectar Google" | console mostra "conectado como jeanprocha89@gmail.com"; token sobrevive a reiniciar o app; reconexão funciona após revogar no Google |
| 6.2 | Ferramentas `gmail_*` / `agenda_*` + classes em `risco.ts` | "Mikoshi, o que tem na agenda amanhã?" responde; "responde pro X dizendo Y" mostra o cartão de confirmação com o corpo antes de enviar |
| 6.3 | `gatilhos.ts` + `inbox.ts` + cartões no console + estado no HUD (sem triagem ainda: toda mensagem de INBOX vira item) | mandar um e-mail para si mesmo aparece como proposta em < 2 min; evento criado no Google aparece; reiniciar não duplica |
| 6.4 | `triagem.ts` (regras + Haiku) + `silenciar_remetente` | newsletter não aparece; e-mail de pessoa aparece com resumo e ação sugerida; custo no orçamento |
| 6.5 | Aceitar → turno com origem `'inbox'`; voz (evento em 10 min, urgente) respeitando o discreto; expiração | aceitar "responder" gera rascunho e pede confirmação; evento avisa em voz; em reunião, não |
| 6.6 | Uma semana de uso: tabela de FP da triagem, custo/dia, `invalid_grant` (§0 risco) — ajustar e fechar | números no doc, medidos |

Estimativa: 6.1–6.2 ≈ 1,5 dia (+ o setup do Jean, ~20 min); 6.3–6.5 ≈ 2 dias; 6.6 roda sozinho.

## 3. Decisões que são do Jean (recomendação entre parênteses)

1. **Ela pode enviar e-mail, ou só rascunhar?** (*Enviar, sempre com cartão de confirmação mostrando o corpo — senão a proposta "responder" vira "abre o Gmail e manda você mesmo", e perde metade da graça.*)
2. **Voz para e-mail:** nunca / só urgente / sempre. (*Só urgente — o Haiku marca; o resto é HUD + console. Agenda sempre fala.*)
3. **Antecedência do aviso de agenda:** (*10 min*.)
4. **Quais calendários:** (*só o primário, por ora*.)
5. **Contas:** (*só `jeanprocha89@gmail.com`*.)

## 4. O que o Jean precisa fazer (uma vez, ~20 min) — eu escrevo o passo a passo, ele executa

A Mikoshi não pode criar o projeto nem clicar no consentimento por ele (credenciais são dele). Roteiro:
1. [console.cloud.google.com](https://console.cloud.google.com) → projeto novo "Mikoshi".
2. APIs e serviços → ativar **Gmail API** e **Google Calendar API**.
3. **Google Auth Platform** → Branding (nome "Mikoshi", e-mail dele) → Audience: **External** → **publicar em Production** (sem verificação — é só ele) → Data Access: escopos `gmail.modify` e `calendar.events`.
4. Clients → criar **Desktop app** → baixar o JSON → salvar como `~/Mikoshi/google-oauth.json`.
5. No console da Mikoshi: "conectar Google" → navegador abre → tela "app não verificado" → *Avançado → continuar* → autorizar.

## 5. Fora de escopo (de propósito)
- Celular/Telegram como segundo aprovador — é o G4 item 4, próximo bloco; a inbox já nasce com `estado` e `id` para isso.
- Outros gatilhos (arquivo mudou, Spotify, WhatsApp) — a estrutura `gatilhos → triagem → inbox` é genérica; entram depois um a um.
- Pub/Sub/push do Gmail — polling de 60 s basta e não exige endpoint público.
- Responder e-mail **sozinha** sem confirmação — não, nem para "ok, recebi".
