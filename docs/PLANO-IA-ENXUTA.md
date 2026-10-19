# .IA enxuta: base de conhecimento pequena e estratégica

> Plano de 2026-10-19. Nasce da análise da atividade `rein-2026-10-18-versao-do-web-e-da-api-no-bloco-sobre-das-configuracoes`, na qual a documentação virou o trabalho principal, e da pesquisa sobre documentação para agentes (fontes no §8). Vale para **todos os repositórios e projetos**. Começa pelo C7 do REIN e é medido refazendo a mesma atividade.

## 1. O problema, em números

| | Ctrle7Api | Ctrle7Web | Ctrle7Mobile |
|---|---|---|---|
| `.IA` versionada | 34 mil linhas | 39 mil linhas | — |
| código (`app/`, `src/`) | 27 mil linhas | 80 mil linhas | — |
| relatórios de review versionados | 99 | 115 | 87 |
| `historico/` + `atividades/` | 41 | 32 | 51 |

**Na atividade "versão no Sobre":**
- as fases de código (1 a 5) custaram cerca de US$ 4,70;
- documentação e reviews (6 a 17, mais o review de fundo e o final) custaram cerca de US$ 17;
- a condução custou mais US$ 19;
- 8 das 17 fases corrigiram documentação, e três delas corrigiram o próprio relatório de review.

**A causa:** a `.IA` repete o que o código diz (contagens, listas de rotas, cabeçalho "contra o commit X") e guarda o diário do trabalho (`ANDAMENTO`, `revisoes/`, `atividades/`). Toda mudança deixa algo falso, o review acha, e isso vira fase.

## 2. O que a pesquisa diz (resumo)

- **Mais contexto não melhora o acerto e encarece:** mais de 20% de custo nos estudos de 2026. Visão geral e lista de diretórios não ajudam. Arquivo gerado por IA piora (−3%); arquivo curto escrito à mão ajuda (+4%).
- **O que ajuda é o que o agente não descobre sozinho:** comandos, convenções fora do padrão, armadilhas, avisos práticos ("a suíte leva 20 min").
- **Toda instrução é seguida, e por isso toda instrução custa.** O que precisa acontecer sempre vira teste ou hook, que são determinísticos. Texto é só conselho.
- **Decisão vai em ADR:** curto, uma decisão por arquivo, nunca editado (decisão nova "supera" a antiga).
- **A Anthropic recomenda** `CLAUDE.md` com menos de 200 linhas. Para cada linha, a pergunta é: removê-la faria o agente errar?

## 3. O padrão (todos os repositórios e projetos)

### 3.1 Num repositório

```
CLAUDE.md                     ≤ 120 linhas — o que o agente precisa em TODA sessão
docs/.IA/
  README.md                   ≤ 40 linhas — o que é, para quem, e o mapa desta pasta
  REGRAS-NEGOCIO.md           o que o código não diz: regras do domínio, por tema
  ARMADILHAS.md               o que já fez alguém errar, uma por item, com o "como evitar"
  decisoes/AAAA-MM-DD-*.md    ADR: contexto, decisão, consequências; ≤ 1 página; nunca editado
  environment/                local da máquina (não versionado), como hoje
```

**O `CLAUDE.md`** traz:
- os comandos que não dá para adivinhar (build, teste, o Docker do PHP 8.5);
- as convenções fora do padrão;
- as regras de ouro, cada uma ligada ao teste ou hook que a garante, quando existir;
- o ponteiro para a `docs/.IA`.

Nada de visão geral, árvore de pastas ou tutorial.

**O que sai da `.IA`:**
- **O que espelha o código:** contagens, inventários de rotas, controllers e telas, `ARQUITETURA.md` descritivo e cabeçalhos "revisado contra o commit". Se for útil, um script gera, fora do git.
- **O diário do trabalho:** `ANDAMENTO.md`, `revisoes/`, `atividades/`, `historico/`. Isso já vive na pasta da atividade, no backlog da Mikoshi, e no `git log`.
- **Os `PADROES*` longos:** o que é regra vira lint, teste de arquitetura ou hook; o que é "como fazer" vai para a skill `dev-*` do repositório (carregada só quando usada); o que sobra e é armadilha vai para `ARMADILHAS.md`.

**Meta de tamanho:** a `docs/.IA` versionada de um repositório em **algumas centenas de linhas**, não dezenas de milhares.

### 3.2 No projeto (a pasta acima dos repositórios, como `projetos/rein`)

O mesmo molde, para o que atravessa os repositórios:
- `README.md`: o que é o projeto e como os repositórios se ligam;
- `REGRAS-NEGOCIO.md`;
- `ARMADILHAS.md`, onde entram rede, VPN e banco;
- `decisoes/`;
- `GLOSSARIO.md`, se o domínio pedir.

Sai o que é diário (`ANDAMENTO`, `PENDENCIAS`, `historico/`, `revisoes/`).

### 3.3 Comentários no código (as skills `dev-*`)

Cada skill `dev-*` passa a pedir um comentário de **porquê** junto do código:
- a regra de negócio aplicada naquela função;
- a decisão (com link curto para o ADR, se houver);
- a armadilha que aquele trecho evita;
- o contrato público (PHPDoc/JSDoc) de rota, serviço e componente compartilhado.

Não se comenta o óbvio (o "o quê"). É a forma mais barata de contexto: o agente lê na hora em que abre o arquivo, e o comentário não fica falso em outro lugar.

## 4. A Arquiteta e a `.IA`

1. **A `.IA` é base de conhecimento, não caderno da atividade.** As fases de execução não escrevem em `docs/.IA` nem no `CLAUDE.md`. Isso vira **trava no envelope**, não só regra escrita: escrever ali só é liberado na fase de documentação (item 2).
2. **Nova etapa no REVIEW: "Documentar".** Depois do review final, a Arquiteta olha o diff da atividade e decide o que vira conhecimento, um item por vez, com o critério ao lado:
   - **decisão nova ou superada:** vira ADR em `decisoes/`;
   - **regra de negócio que o código não deixa clara:** vai em `REGRAS-NEGOCIO.md`;
   - **armadilha que custou tentativa na atividade:** vai em `ARMADILHAS.md`, e no `CLAUDE.md` se valer para toda sessão;
   - **comando novo ou mudado:** vai no `CLAUDE.md`.

   **A resposta padrão é "nada".** Ela lista a decisão no gate (ou no fim) e abre **no máximo uma fase** de documentação.
3. **Os relatórios de review ficam só na pasta da atividade,** nunca no repositório.
4. **Achado de review sobre documentação vira `[nit]`.** Só sobe de nível se a doc estiver **errada sobre o produto** (uma regra de negócio falsa, um comando que não funciona).
5. **O code review da casa e o review final da Arquiteta não somam:** numa atividade, um ou outro (decisão D4).
6. **O onboarding da plataforma** (`mikoshi-web/servidor/onboarding.ts`) passa a criar a `.IA` neste molde.

## 5. Recriar as `.IA`?

**Minha opinião: vale, desde que seja "destilar", e não "gerar de novo".**
- **Não gerar do zero com IA:** a pesquisa mostra que arquivo gerado por IA piora o resultado. O certo é extrair da `.IA` atual só o que ainda vale e passa no teste "sem isto, o agente erraria?": as decisões vigentes, as regras de negócio e as armadilhas reais.
- **Nada se perde:** antes, uma tag no git (`ia-completa-2026-10-19`) em cada repositório. O histórico continua lá, e qualquer fato antigo se recupera.
- **Você revisa cada `.IA` nova,** que vai ter poucos arquivos. Essa revisão humana é o que a pesquisa mostra que faz diferença.
- **Piloto no C7, depois o resto:** Ctrle7Api, Ctrle7Web, Ctrle7Mobile e a `.IA` do projeto REIN. Ctrle e Core seguem sem `.IA`. Os outros projetos (Pessoal, Laboratório, DKT, ctrle2, vps-teste) só depois da comparação do §6.

## 6. A comparação: refazer a atividade da versão

**Linha de base** (a atividade atual, que fica sem merge):
- 17 fases, das quais 8 de documentação;
- US$ 21,66 de fases e US$ 18,96 de condução (total ≈ US$ 40,60);
- cerca de 1h40 de execução;
- cerca de 75 leituras no discovery;
- o review final rodou 4 vezes;
- o `PLAN.md` ficou com 129 KB.

**A nova rodada:**
- o mesmo pedido, os repositórios na `homolog`, a `.IA` enxuta e a Arquiteta com as regras do §4;
- a atividade atual é cancelada antes, sem merge, e as branches ficam como registro.

**O que medir:** fases totais e de documentação, custo das fases e da condução, tempo, leituras no discovery, rodadas de review, tamanho do `PLAN.md` e se o código entregue é equivalente. Os critérios C1 a C7 da SPEC são os mesmos.

## 7. Fases

### Fase 1: o padrão escrito
- Escrever o padrão (§3) como skill global `padrao-ia` (ao lado da `padrao-spec-plan`) e como referência na v1. A skill é instalada no PC, na VPS e no host Linux, como a `padrao-spec-plan`.
- Criar o molde do `CLAUDE.md` de repositório e de projeto.
- **Pronto quando:** você aprovar o padrão e os moldes.

### Fase 2: a Arquiteta (v1, ponte)
Entra depois do `gate-spec`, que está mexendo nos mesmos arquivos.
- `ponte/metodologia.md`: a `.IA` como base de conhecimento, a etapa "Documentar", achado de doc como `[nit]` e uma camada de review só.
- Envelope: escrita em `docs/.IA/**` e `CLAUDE.md` liberada só na fase de documentação.
- `concluir_atividade` ou review final: a decisão de documentar é registrada (o que vira conhecimento, ou "nada").
- Testes no laboratório, no mesmo molde da seção (10) de `testar-multi-repo.mjs`.
- **Pronto quando:**
  - uma fase comum tentando escrever em `docs/.IA` é recusada;
  - a fase de documentação escreve;
  - a suíte da v1 está verde.

### Fase 3: a plataforma
- O onboarding (`onboarding.ts`) cria a `.IA` no molde novo, e a Configuração deixa de falar em `ANDAMENTO.md`.

### Fase 4: as skills `dev-*` dos repositórios
- Na skill `dev-*` de cada repositório, a regra do comentário de porquê (§3.3). No C7: `dev-ctrle7-api`, `dev-ctrle7-web` e `dev-ctrle7-mobile`.

### Fase 5: destilar a `.IA` do C7
- Uma atividade por repositório, mais a do projeto, já com as regras novas: tag, destilar, novo `CLAUDE.md`, e você revisa.
- Cada uma termina numa branch com o merge na `homolog` pelo gate de merge.

### Feito em 2026-10-19 (fases 1 a 5)

**Fase 1:**
- `docs/PADRAO-IA.md` virou a skill `padrao-ia`. O `scripts/instalar-padroes.mjs` a instala no PC, na VPS e no host linux.

**Fase 2 (`9aad438`), na ponte:**
- O executor de uma fase comum recebe `protegerIA`, e o envelope estaciona escrita em `docs/.IA`, `.IA`, `CLAUDE.md` e `AGENTS.md`.
- A fase marcada `documentacao: true` escreve normalmente.
- A metodologia ganhou a etapa DOCUMENTAR, o achado de documentação como `[nit]`, uma camada de review só e o contrato do executor com a `.IA` nova e o comentário de porquê.
- O `concluir_atividade` registra a decisão de documentar.
- O arquivo vivo `/home/jean/metodologia.md` foi atualizado, com backup em `~/mikoshi-ponte/backup-2026-10-19-a`.

**Fase 3 (`7ee6f05`), na plataforma:** o onboarding cria a `.IA` no molde novo.

**Fases 4 e 5:**
- Quatro rascunhos destilados (Api, Web, Mobile e o projeto), aplicados na VPS.
- Nos três repositórios, a tag `ia-completa-2026-10-19` e um commit `docs(ia)` na `homolog`, com os hooks rodando: Api `2ce17c1`, Web `526d5ee`, Mobile `c468468`.
- A `.IA` sem as decisões ficou com 391, 466 e 229 linhas (eram cerca de 34, 39 e 35 mil).
- O projeto ficou com 296 linhas (eram 3.373), com backup em `~/ia-completa-2026-10-19/` (o `tar` e os manifestos).
- O relatório do code review foi para `.claude/revisoes/`, local e no `.gitignore`. Os hooks `parar-sem-review.sh` e `revisor-escrita.sh` e o agente revisor foram ajustados.
- As skills `dev-*` pedem comentário de porquê, e as `code-review-*` deixaram de gravar relatório em `docs/.IA`.
- O exclude do Mobile ainda tinha a linha `.IA/` sem âncora. Foi corrigido à mão: a plataforma já corrige isso no próximo onboarding.

**Para a Fase 6:** a branch da atividade antiga foi renomeada para `feature/versao-no-sobre-v1` na Api e no Web, para a nova rodada poder usar o mesmo nome.

**Ficou de fora, para depois:**
- o `README.md` da raiz e o `docs/implantacao/` dos repositórios, que citam arquivos que saíram;
- os comentários no código que citam `revisoes/` ou `PADROES*`;
- as pendências do `ANDAMENTO` antigo (estão nos manifestos), que podem ir para o backlog da Mikoshi;
- a skill de review do Web, ainda longa (779 linhas).

### Resultado da segunda rodada (2026-10-19, cancelada antes do merge)

| | Rodada 1 (`.IA` antiga) | Rodada 2 (`.IA` enxuta) |
|---|---|---|
| Fases | 17 (9 do plano + 8 acrescentadas, 8 de documentação) | **6** (5 do plano + 1 de documentação: a ADR) |
| Custo das fases | US$ 21,66 | US$ 17,12 |
| Condução (a Arquiteta) | US$ 18,96 | **US$ 7,56** |
| Total | ≈ US$ 40,60 | **≈ US$ 24,68** |
| Execução (ok do plano → pedido de merge) | ~1h40 | **~1h04** |
| `PLAN.md` | 129 KB | 19 KB |
| Tentativas da fase 1 | 4 | 1 |
| Fases de documentação vindas do review | 8 | 0 (só a ADR da etapa Documentar) |

**Ressalvas:**
- A rodada 2 leu o diff da rodada 1 no discovery, e a Arquiteta declarou isso no gate.
- O ambiente já estava consertado (hooks no Docker, exclude da `.IA`).
- A atividade foi cancelada antes de consolidar e do merge.

**O que ainda pesou:** o executor rodou o code review da casa DENTRO das fases 1 e 2 da Api, porque o `CLAUDE.md` mandava terminar com o review. Essas duas fases custaram US$ 11,76 dos US$ 17,12. Isso foi corrigido em seguida: a regra no contrato do executor, o checklist da casa no review por fase, o review final contra a SPEC e o PLAN, e a frase no `CLAUDE.md` dos três repositórios.

**O custo na tela:** ficou em US$ 0 das 08:11 às 11:30. O motivo:
- o custo de uma fase só entra quando a sessão do executor termina (o SDK informa o total no fim);
- o custo da condução (discovery, SPEC, plano, coordenação dos reviews) só é gravado ao concluir ou cancelar.

Os eventos `pulso` mostraram 0 por 3h20, e o total apareceu aos saltos.

### Pontos de melhoria apontados (2026-10-18/19)

**Fluxo:**
1. **SPEC:**
   - **Pedir o ok da SPEC antes do plano.** Está implementado na sessão `gate-spec`, mas não entrou no `main` da v1 nem foi implantado.
   - **Transformar os gaps em pergunta** em vez de "decidi sozinha".
   - **Registrar na SPEC o discovery** (o que leu e o que não conseguiu verificar) e olhar o ambiente (hooks, Docker, versões) antes do plano.
   - **Seguir o formato do padrão** (Escopo dentro/fora, Decisões já tomadas).
2. **O discovery é invisível:** acontece antes de `iniciar_atividade`, e a tela mostra só "lendo o pedido".
3. **O `PLAN.md` cresce por acréscimo** (129 KB na rodada 1, 9,7 KB → 19 KB na rodada 2). Conferir se ele é reescrito ou só acrescentado a cada volta.
4. **O review de fundo não cobriu todas as fases** na rodada 1 (as fases 3, 6, 7, 8, 9, 12 e 13 ficaram sem registro). Falta investigar.

**Feito nesta leva:**
5. A `.IA` enxuta e travada no envelope, com a etapa DOCUMENTAR.
6. O review por fase com o checklist da casa, numa sessão que não é a do executor; o review final contra a SPEC e o PLAN.
7. O `fase-N.diff` com arquivos novos.
8. O checkout que confere o resultado.
9. O exclude `/.IA/`.
10. Os hooks do PHP 8.5 no Docker.

**Custo:**
11. **O custo ao vivo na tela:** somar a estimativa por mensagem (`custos.ts` já estima) da condução e do executor durante a fase, em vez de esperar o fim de cada sessão.

**Ambiente e ferramentas:**
12. **Falta o `jq` na VPS:** os hooks dos repositórios falham abertos. A Arquiteta registrou uma atividade para isso.
13. **O envelope deu falso positivo** com argumentos do Docker (`-e HOME=…`, `-v …:/app`): três tentativas perdidas na fase 1 da rodada 1.
14. **O limite de 200 caracteres na evidência** do `marcar_fase` recusou três chamadas seguidas.
15. **A plataforma não tem cancelar nem recado:** cancelar uma atividade em curso exigiu devolver o gate com texto.

**Documentação pendente:**
16. O `README.md` da raiz e o `docs/implantacao/` dos repositórios citam arquivos que saíram.
17. Os comentários no código citam `revisoes/` ou `PADROES*`.
18. As pendências do `ANDAMENTO` antigo estão nos manifestos e podem ir para o backlog.
19. A skill de review do Web tem 779 linhas.

**Feito depois (2026-10-19):**
- **O ok da SPEC** (`gate-spec`) entrou no `main` (`41c57ec`) e está implantado.
- **As skills `dev` e `code-review`** dos três repositórios foram revisadas e publicadas na `homolog`: Api `7cc2a5a`, Web `68fb681`, Mobile `584d6e1`. As mudanças:
  - sem citações à `.IA` antiga;
  - sem pedido de review dentro de uma fase;
  - a cópia local do relatório explicada;
  - três erros sobre o produto corrigidos nas referências do Mobile;
  - a skill de review do Web foi para 683 linhas.
- **Os retoques:** os dois `REGRAS-NEGOCIO-*.md` que sobraram no Web (já fundidos) foram apagados, e o `.gitignore` da Api e o `.husky/pre-commit` do Web deixaram de citar arquivos que saíram.
- **Onde ficou a lista de mudanças:** `~/ia-completa-2026-10-19/revisao-skills/` na VPS.

**Segunda leva (2026-10-19), os pontos 1, 2, 3, 4, 11, 13 e 14:**
- **1 e 2** (metodologia, item 1):
  - abrir a atividade cedo e fazer o discovery dentro dela, à vista na tela;
  - o discovery confere o ambiente (o comando de teste, os hooks de commit, as versões contra as desta máquina);
  - a SPEC segue o formato do `padrao-spec-plan`.
  - Com o `gate-spec`, os gaps e o discovery vão para o ok da SPEC.
- **3:** a fase acrescentada leva para o `PLAN.md` só ela e o plano em uma linha por fase. Antes ia o checklist completo, com todas as instruções, a cada acréscimo.
- **4:** investigado, sem mudança de código. O review de fundo só pula a fase cujo diff sai igual ao anterior ("sem mudança"). Na rodada 1 isso aconteceu por dois bugs já corrigidos: o exclude `.IA/` sem âncora e o diff sem arquivos novos.
- **11:**
  - o executor manda o uso de cada mensagem;
  - a Arquiteta grava `custoAoVivoUsd` no `atividade.json` (fases fechadas, fases em curso e condução), quando o valor muda 10 centavos ou a cada 15 s;
  - a plataforma mostra o valor com "≈" enquanto a atividade roda.
- **13:** num `docker run`/`exec`/`create`, o envelope confere só os caminhos do host (a origem de `-v`, o `source=` de `--mount`, o `--env-file` e os redirecionamentos). `-e VAR=/tmp`, `-w /app` e o comando depois da imagem não estacionam mais.
- **14:** a evidência acima de 200 caracteres não é recusada. O texto inteiro vai para o `evidencia-fase<N>.txt`, e o veredito fica com o começo e o nome do arquivo.
- **Testes:** multi-repo 145/145 (seções 13 e 14 novas), envelope 173/173, plataforma 125/125, suíte da v1 65/65.

### Terceira rodada (2026-10-19, até o pedido de ok do merge)

| | Rodada 1 | Rodada 2 | Rodada 3 |
|---|---|---|---|
| Fases (de documentação) | 17 (8) | 6 (1) | 9 (2) |
| Fases ou fases e reviews | US$ 21,66 | US$ 17,12 | US$ 23,58 |
| Condução | US$ 18,96 | US$ 7,56 | ≈ US$ 13,4 |
| Total | ≈ US$ 40,60 | ≈ US$ 24,68 | ≈ US$ 37,0 |
| Execução (1ª fase → pedido de merge) | ~1h40 | ~1h04 | ~1h38 |
| `PLAN.md` | 129 KB | 19 KB | 24,5 KB |
| Gates repetidos | ok do plano ×4 (hooks) | — | — (SPEC e plano de primeira) |
| Review dentro da fase (executor) | não (fases 8/9 à parte) | sim (US$ 11,76) | não |

**O que funcionou na rodada 3:**
- o ok da SPEC (escopo, decisões, discovery);
- nenhuma trava de ambiente, envelope ou evidência;
- o custo ao vivo na tela;
- o executor sem review;
- a branch sem conflito de nome;
- o pedido de merge listando os dois repositórios.

**O que pesou:**
- **Os reviews por fase com o checklist da casa ficaram caros:** o da fase 3 custou US$ 5,97 (14 min) e o da fase 5, que cobriu a 4 e a 6, US$ 7,02 (23 min). São US$ 13 de US$ 23,58.
- **A conferência visual como teste da fase 6** deu duas tentativas a mais, por instabilidade de captura numa tela não tocada.
- **O DOCUMENTAR editou uma ADR existente** em vez de superá-la. O review pegou, e foi preciso mais uma fase (a 9).
- **O discovery ainda acontece antes de abrir a atividade** (68 leituras invisíveis): a regra escrita não pegou.

### Fase 6: refazer a atividade da versão e comparar (§6)
- Um relatório curto lado a lado, e a sua decisão de seguir para os outros projetos.

### Fase 7: os outros projetos
- Pessoal, Laboratório, DKT, ctrle2 e vps-teste, no mesmo molde.

## 8. Decisões (suas)

- **D1, o diário (`ANDAMENTO`, `revisoes/`, `atividades/`, `historico/`):**
  - **(a) recomendado:** sai do repositório. Fica na tag e no backlog da Mikoshi;
  - (b) vira pasta local não versionada.
- **D2, o arquivo do agente:**
  - **(a) recomendado:** só o `CLAUDE.md`, enxuto. O `AGENTS.md` de 5 linhas aponta para ele;
  - (b) inverter.
- **D3, a ordem:**
  - **(a) recomendado:** C7 primeiro, comparação, depois o resto;
  - (b) todos de uma vez.
- **D4, review por atividade:**
  - **(a) recomendado:** só o review final da Arquiteta, e o code review da casa vira o checklist que ela usa (a skill `code-review-*` entra no pedido do revisor);
  - (b) só o da casa;
  - (c) os dois, como hoje.
- **D5, a `.IA` protegida:**
  - **(a) recomendado:** trava no envelope;
  - (b) só regra escrita na metodologia.
- **D6, a equipe REIN:** os repositórios são da REIN, no Azure. Se alguém da equipe usa a `.IA` atual, a mudança deve ser avisada antes do merge na `homolog`. A decisão é sua.

## 9. Fontes

- Gloaguen et al., *Evaluating AGENTS.md* (ETH Zurich, MemAgents @ ICLR 2026): https://www.sri.inf.ethz.ch/publications/gloaguen2026agentsmd
- *Do Context Files Help Coding Agents?* (arXiv 2607.27250): https://arxiv.org/html/2607.27250
- *Instruction Adherence in Coding Agent Configuration Files* (arXiv 2605.10039): https://arxiv.org/abs/2605.10039
- Lulla et al., *On the Impact of AGENTS.md Files on the Efficiency of AI Coding Agents* (arXiv 2601.20404): https://arxiv.org/html/2601.20404v2
- Anthropic, Claude Code Memory: https://code.claude.com/docs/en/memory
- Anthropic, Claude Code Best practices: https://code.claude.com/docs/en/best-practices
- Anthropic, *Effective context engineering for AI agents*: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- agents.md: https://agents.md/
- Upsun, *your AGENTS.md is probably too long*: https://developer.upsun.com/posts/ai/agents-md-less-is-more
- ADR: https://adr.github.io/
- Nygard, *Documenting Architecture Decisions*: https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions
