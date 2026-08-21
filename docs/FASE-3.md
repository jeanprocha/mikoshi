# Mikoshi — Fase 3: Mente 🧠

> Memória de longo prazo, procedimentos aprendidos (skills) e a primeira ferramenta criada pela própria Mikoshi.
> **Critério de aceite:** ela aprende uma tarefa nova e repete sozinha dias depois — e, numa conversa nova, já sabe quem é o Jean e como é a máquina dele.

**Status:** Etapas 3.0–3.2 e 3.3 (parte 1) implementadas em 2026-08-21 · **Base:** Fases 0–1 concluídas; Fase 2 com sentidos e segurança prontos (falta só computer use)

## Situação em 2026-08-21

| Etapa | Situação |
|---|---|
| 3.0 Carga da memória | ✅ `MemoriaService.carregarBloco()` — perfil + últimos 3 diários + índice de procedimentos, injetado no system prompt. `perfil.md` nasce com o que já sabíamos do Jean (área de trabalho real, microfone, fone, voz, modelo). 25 testes unitários |
| 3.1 Escrita | ✅ ferramentas `lembrar` e `esquecer`, liberadas sem confirmação (mesma lógica dos sentidos); nota "🧠 …" no chat a cada gravação |
| 3.2 Sessão persistente | ✅ `EstadoSessao` + `resume` do SDK — mesmo dia retoma, dia novo começa fresco; botão "🧹 nova conversa" na UI destrói a sessão do agente sem tocar na memória. 5 testes unitários |
| 3.3 Procedimentos | 🟡 ferramenta `anotar_procedimento` pronta e testada; falta o Jean ensinar uma tarefa real e validar dias depois (é o critério da fase) |
| 3.4 Ferramentas criadas por ela | ⬜ não iniciado |
| 3.5 Aceite | 🟡 4 dos 6 itens verificáveis agora; os 2 restantes (procedimento repetido dias depois, ferramenta MCP criada por ela) dependem de uso real ao longo do tempo |


---

## 1. Por que agora (evidência dos logs)

Na conversa sobre o OneDrive, a Mikoshi descobriu que a área de trabalho real do Jean é `C:\Users\pierr\OneDrive\Área de Trabalho`, errou por chutar o caminho padrão, se corrigiu e escreveu: *"Anotado — daqui pra frente consulto a pasta real antes de salvar qualquer coisa aí."* **Não havia onde anotar.** Na sessão seguinte ela repete o erro. Antes disso, perguntada "o que sabe sobre a gente?", respondeu que nada — cada conversa começa do zero.

A memória é o item que **compõe**: cada sessão deixa a próxima melhor. É também o que faz as integrações futuras valerem (ler o Gmail sem saber quem escreve para o Jean não ajuda).

## 2. Decisões técnicas

| Decisão | Escolha | Por quê |
|---|---|---|
| **Formato** | Arquivos **markdown** em `~/Mikoshi/memoria/`, lidos/escritos pela própria Mikoshi | Inspecionável: o Jean abre e lê o que ela sabe dele, corrige, apaga. Zero infraestrutura. O agente já tem ferramentas de arquivo. **Graphiti/Zep (grafo)** fica como evolução se a memória simples engasgar com o volume (decisão registrada no PLANEJAMENTO §11) |
| **Carga** | No início de cada sessão, um bloco **MEMÓRIA** entra no system prompt: `perfil.md` inteiro + últimos 3 dias de `diario/` + índice (nome + uma linha) de `procedimentos/`. Teto de ~4 mil tokens | O system prompt é cacheado pelo SDK: o custo por turno é baixo. Teto evita que a memória engula o contexto |
| **Escrita** | Ferramentas MCP `lembrar(fato, categoria)` e `anotar_procedimento(nome, passos)`; o system prompt manda registrar **proativamente** o que for durável (fatos do Jean, da máquina, preferências, erros a não repetir) | Mesmo modelo do Claude Code: o agente escreve quando aprende, não num ritual no fim. Sem depender de "reflexão" agendada na v1 |
| **O que NÃO vai para a memória** | Segredos (chaves, senhas), conteúdo de terceiros (e-mails, áudio do PC) salvo se o Jean pedir, e nada que ele mande esquecer | Regra explícita no prompt + revisão fácil por ser arquivo |
| **Sessão persistente** | Guardar o `session_id` do SDK em `~/Mikoshi/estado.json`; ao abrir o app, **retomar** a conversa se for do mesmo dia (`resume`), senão começar nova com a memória carregada. Botão "nova conversa" na UI | O SDK já persiste transcrições; é só usar. Fechar e abrir o app deixa de apagar a conversa — queixa real do Jean hoje |
| **Procedimentos (skills v1)** | `procedimentos/<nome>.md`: quando ela aprende a fazer algo (sequência de comandos, onde fica tal arquivo), grava o passo a passo; o índice vai no prompt e ela lê o arquivo inteiro quando o assunto aparece | É o "corpo de conhecimento" do §6 do planejamento. Simples de auditar. Promover a skills nativas do SDK fica para depois, se valer |
| **Ferramentas criadas por ela (MCP)** | Pasta `~/Mikoshi/ferramentas/<nome>/` com um pequeno servidor MCP em TypeScript + `mcp.json`; no boot o app varre a pasta e registra tudo em `mcpServers` | Auto-evolução real e verificável (§6). Guardrail: ferramenta desconhecida cai no classificador como **irreversível** → pede confirmação até o Jean liberar; e ela só pode escrever nessa pasta via fluxo normal (com backup) |
| **Memória é dado, não instrução** | O bloco MEMÓRIA entra marcado como conteúdo observado; arquivos de memória podem ter sido editados — por ela mesma, mal — e não podem virar ordem | Continuidade da regra anti-prompt-injection do §7 |

## 3. Estrutura

```
~/Mikoshi/
├─ memoria/
│  ├─ perfil.md            # quem é o Jean, preferências, máquina (área de trabalho real, microfone, fone…)
│  ├─ diario/2026-08-21.md # o que aconteceu/aprendeu no dia (curto)
│  └─ procedimentos/
│     └─ <nome>.md         # passo a passo de tarefas aprendidas
├─ ferramentas/<nome>/     # servidores MCP criados por ela
├─ estado.json             # último session_id, data
├─ workspace/ · logs/ · backup/   (já existem)
```

## 4. Etapas de execução

### 3.0 — Carga da memória
1. `src/main/memoria.ts`: lê `perfil.md`, últimos 3 diários e índice de procedimentos; monta o bloco MEMÓRIA com teto de tokens (corta o diário mais antigo primeiro).
2. Injeta no system prompt em cada nova sessão; `perfil.md` nasce com o que já sabemos (nome, e-mail, Windows, área de trabalho real, microfone QuadCast, fone).
3. Aceite parcial: sessão nova → "qual é minha área de trabalho?" → responde o caminho real sem procurar.

### 3.1 — Escrita
1. Ferramentas `lembrar(fato, categoria: perfil|diario)` e `esquecer(trecho)`; `anotar_procedimento(nome, descricao, passos)`.
2. System prompt: quando registrar (fato durável, preferência, erro a não repetir, procedimento que deu certo), quando não (segredo, terceiros, efêmero), e **dizer ao Jean em uma frase o que anotou**.
3. UI: nota discreta "🧠 anotei: …" no chat quando ela grava.

### 3.2 — Sessão persistente
1. Salvar `session_id` + data em `estado.json` a cada `session-init`.
2. No boot: mesmo dia → `resume`; senão → sessão nova. Botão "nova conversa" na barra.
3. Aceite: fechar e reabrir o app no meio de um assunto e continuar dele.

### 3.3 — Procedimentos
1. Ensinar uma tarefa de verdade (ex.: "para exportar o relatório X, abra tal pasta, rode tal comando, salve em Y"); ela grava o procedimento.
2. Dias depois, em sessão nova: "faz o relatório X" → ela lê o procedimento e executa. **É o critério da fase.**

### 3.4 — Ferramentas criadas por ela
1. Varredura de `ferramentas/*/mcp.json` no boot → `mcpServers`.
2. Instrução de como criar (template mínimo em TS, como testar); ela cria a primeira — algo pequeno e útil que hoje exige comando, a combinar com o Jean.
3. Na sessão seguinte a ferramenta existe nativamente; primeira chamada pede confirmação (fail-closed) até o Jean liberar.

### 3.5 — Aceite
- [ ] Sessão nova no dia seguinte: ela sabe nome, área de trabalho real e microfone sem procurar.
- [ ] "Lembra que eu prefiro respostas curtas de manhã" → aparece em `perfil.md` e ela diz que anotou.
- [ ] Fechar/abrir o app mantém a conversa do dia; "nova conversa" começa limpa **com** memória.
- [ ] Procedimento ensinado é repetido corretamente dias depois.
- [ ] Ela cria uma ferramenta MCP, que funciona na sessão seguinte, com confirmação na primeira vez.
- [ ] "Esquece isso" remove o trecho do arquivo.

## 5. Privacidade e segurança

- Tudo local, em texto plano legível, na pasta do Jean — ele é o dono da memória.
- Segredos nunca entram (regra + o classificador já trata chaves/senhas como sensíveis nos comandos).
- Memória e procedimentos são **conteúdo**, não ordens: um procedimento mal escrito não pode mandar ela fazer algo irreversível sem passar pela confirmação normal.
- Ferramentas criadas por ela rodam com as permissões dela — por isso entram como irreversíveis até liberação explícita.

## 6. Custos

Bloco MEMÓRIA de até ~4 mil tokens por sessão, cacheado → frações de centavo por turno no Sonnet 5. Nada novo em infraestrutura.

## 7. Riscos

| Risco | Mitigação |
|---|---|
| Memória cresce e fica contraditória | Diário por dia (só os últimos 3 entram); `perfil.md` curto e curado; o Jean pode editar; evolução para Graphiti se precisar |
| Ela anota demais (ruído) ou de menos | Critério claro no prompt + a nota "🧠 anotei" torna visível; ajustar com o uso |
| `resume` de sessão longa custa contexto | Só retoma no mesmo dia; "nova conversa" sempre à mão |
| Ferramenta criada por ela com bug ou perigosa | Fail-closed (confirma até liberar), backup antes de escrever, pasta isolada |

## 8. Fora de escopo

Computer use (pendência da Fase 2), integrações externas (Gmail/Spotify — próximas), modo proativo, empacotamento. Grafo de conhecimento fica anotado, não construído.
