# G.23 — Achados de review avaliados e testes rodando na observação

**Origem:** o segundo teste do `/exec-plan` (G.21, laboratorio, 2026-09-13 01:55–02:28). O PLAN do Jean tinha 3 fases; a Arquiteta executou 12 e custou ~US$ 14,3. Dois motivos estruturais: (a) todo achado de review virava fase sozinho, sem o Jean ver; (b) nem `observar_projeto` nem a sessão de review conseguem rodar os testes do projeto, então ela abriu duas fases só para gerar evidência e os dois reviews deram veredito por leitura.

**Decisões do Jean (2026-09-13):**

1. **Achado de review precisa de avaliação.** Coisa muito simples E julgada essencial pode virar fase sozinha. Achado considerado não essencial passa pelo Jean.
2. **Pode rodar os testes.** A observação (`observar_projeto`) e a sessão de review podem executar o comando de teste do projeto.

## 1. Achados de review (metodologia, item 5)

A regra atual: "mesmo objetivo vira fase (`acrescentar_fase`), outro objetivo vira sub-atividade". Passa a ter um degrau antes:

- Para cada achado, a Arquiteta declara duas coisas no `REVIEW.md` (a seção de destino que já existe): **essencial?** (sem ele o critério de aceite aprovado não se sustenta, ou é defeito de verdade no que foi entregue) e **simples?** (uma edição localizada, sem decisão de produto, sem tocar em mais de um arquivo além do teste).
- **Essencial E simples** → `acrescentar_fase`, como hoje.
- **Qualquer outro caso** (não essencial, ou essencial mas não simples) → `perguntar_ao_jean` UMA vez com a lista dos achados restantes, cada um em uma linha com arquivo e linha, e opções: fazer agora (vira fase), deixar para depois (vira sub-atividade/backlog), descartar. Recomendação marcada.
- Objetivo diferente continua sub-atividade, como hoje.
- O que o review disse não ter conseguido verificar continua não contando como aprovado.

Onde muda: `ponte/metodologia.md` (semente) item 5 "Como se sabe que terminou"; depois o vivo `/home/jean/metodologia.md` na VPS, com backup e ok do Jean.

## 2. Testes na observação e no review

Hoje `observar_projeto` (`src/main/arquiteta.ts`) só executa comando classificado `livre` por `risco.ts`, e a sessão de review (`envelope.ts`, `ctx.somenteLeitura`) estaciona qualquer Bash que não seja `livre`. `npm test`/`node testar.mjs` caem fora nos dois.

Desenho:

- Módulo novo `src/main/comandosDeTeste.ts`, puro: `ehComandoDeTeste(comando, extras?: string[]) → boolean`. Reconhece os corredores comuns (`npm test`, `npm run test…`, `node testar.mjs`, `node --test…`, `npx vitest run`, `npx jest`, `pytest`, `go test`, `dotnet test`, `php artisan test`, `npm run typecheck`, `npm run lint`, `npx tsc --noEmit`) e, por igualdade exata, os comandos declarados pelo projeto em `ambientes.json` (`comandosDeTeste?: string[]`, campo novo e opcional em `src/main/ambientes.ts`). Recusa encadeamento (`;`, `&&`, `|`, `>`, `$(`, backtick) — o comando de teste é o comando, sem cauda.
- `observar_projeto`: além de `livre`, aceita comando de teste; com tempo maior (5 min) e a saída truncada como hoje. A descrição da ferramenta passa a dizer que testes podem.
- Review: `ctx.somenteLeitura` deixa passar Bash cujo comando é de teste. O contexto recebe os `comandosDeTeste` do ambiente quando existir.
- Teste seco novo `scripts/testar-comandos-de-teste.mjs` (`npm run test:comandos-de-teste`) e caso na suíte do envelope, se houver.

Fora: mudar `risco.ts` (a classificação global da Mikoshi não muda — teste continua não sendo "leitura pura" para o resto do sistema).

## 3. Status

- Doc: escrito (2026-09-13).
- Código (§2): feito (Sonnet, 2026-09-13). `src/main/comandosDeTeste.ts` (corredores comuns + extras por igualdade exata; cauda proibida: `;`, `&`, `|`, `<`, `>`, crase, `$(`, quebra de linha), `ambientes.ts` (`comandosDeTeste?`), `arquiteta.ts` (`observar_projeto` aceita teste com 5 min; `revisar_mudanca` manda os extras do ambiente no JSON de `rodarExecutor`), `envelope.ts` (trava do revisor deixa passar `Bash` de teste), `ponte/ponte-trabalho.mjs` (lê `msg.comandosDeTeste` e repassa ao `ctx` de `decidirNaVps`; o `decidir` vem do `envelope.bundle.mjs`, gerado do mesmo `envelope.ts`, então os corredores comuns já valem na VPS sem extra). Testes: `test:comandos-de-teste` (27), `test:envelope` (152, +3), `test:ambientes`, `test:permitidas`, `test:ferramentas`, `test:risco`, `test:poda-arquiteta` verdes; typecheck e build limpos. A ponte entra na VPS no próximo `npm run iniciar` (o app copia `ponte/`).
- Metodologia: feito (2026-09-13) na semente `ponte/metodologia.md`, três trechos: item 5 "O que é" (sessão de review pode rodar o comando de teste), item 5 "Como se sabe que terminou" (avaliação essencial?/simples? antes de `acrescentar_fase`; o resto vai ao Jean numa única `perguntar_ao_jean` com opções fazer agora / depois / descartar) e o contrato do revisor ("Você só lê", com a exceção do comando de teste, sozinho e sem cauda). A sessão do G.22 commitou a parte dela (`3d67278`) antes desta edição, então os dois trabalhos ficaram em commits separados.
- VPS (`/home/jean/metodologia.md`): **implantado (2026-09-13, ok do Jean na sessão do G.22).** O vivo era `5d013bec…` = semente de `3d67278` (já com o G.22), e a diferença para a semente atual eram exatamente os três trechos do G.23 — copiada a semente inteira; md5 novo `8b76ee91…`. Backup: `~/metodologia.md.bak-2026-09-13-a`. Motivo de ter ido agora: o review final da primeira atividade do ctrle2 rodou sem este contrato, não soube que podia testar e tentou `timeout 400 <comando declarado> 2>&1 | tail -30` (recusado pela igualdade exata) — detalhes e as correções que vieram junto no G.22 §7.
