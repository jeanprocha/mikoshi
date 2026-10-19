# O ok do Jean na SPEC, antes do plano (gate-spec)

> Plano de 2026-10-19. Mesmo molde do `docs/PLANO-MERGE-MULTI-REPO.md`: um gate novo, `gate-spec`, igual
> em forma ao ok do plano (`gate-plano`) e ao ok do merge (`gate-merge`). Primeiro alvo: as atividades
> do REIN e do Pessoal.

## 1. O problema

Hoje a SPEC fica invisível até o gate do plano:

- **O caminho:** a Arquiteta faz o discovery, escreve o `SPEC.md` (`registrar_atividade`) e vai direto para o `definir_fases`. O Jean só vê o entendimento dela junto com o plano inteiro.
  - Na `rein-2026-10-18-versao-do-web-e-da-api-no-bloco-sobre-das-configuracoes` foram umas 50 leituras antes de abrir a atividade. No gate vieram 9 fases e um `PLAN.md` de 129 KB.
- **Os gaps não viram pergunta.** Viram "decidi sozinha" no gate do plano.
  - Na mesma atividade foram 8 decisões, várias de escopo: rota autenticada ou pública, manter a "Página em construção", fases extras de review.
  - Devolver ali custa caro: o plano inteiro foi escrito em cima de um entendimento que o Jean nunca confirmou.

A metodologia já diz que a SPEC é um loop ("SPEC e PLANO são LOOPS", item 3). O que falta é o ponto em que o Jean entra nesse loop **antes** de o plano existir.

## 2. O desenho

### 2.1 Quando acontece

- **A ordem nova:** discovery → `SPEC.md` (`registrar_atividade`) → **`aprovar_spec`** (o gate) → `definir_fases` → `aprovar_plano` → execução.
- **`definir_fases` recusa** numa atividade que exige o ok e ainda não o tem. A recusa diz o que fazer: "chame aprovar_spec".
- **Quem exige o ok:** toda atividade aberta pela própria Arquiteta, que é o modo normal.
  - Vale também para a sub-atividade registrada e depois assumida (`assumir_atividade`), porque a SPEC dela também foi escrita pela Arquiteta.
- **Quem NÃO exige o ok:**
  - `/exec-spec` e `/exec-plan` (`Atividade.modo`): a SPEC é do Jean, e ele já a aprovou ao entregá-la;
  - atividade criada antes desta mudança (ver D6).

### 2.2 A ferramenta `aprovar_spec`

É a irmã do `aprovar_plano`: leva a SPEC ao Jean e **espera**. A chamada fica parada até ele responder.

**O que a Arquiteta preenche:**

| Campo | O que é |
| --- | --- |
| `dentro` | O escopo, em lista curta: o que a atividade vai mudar. |
| `fora` | O que fica de fora de propósito. "Nada" é aceito por extenso. |
| `decisoes` | Os gaps que ela resolveu sem perguntar, **um por item**, cada um na forma "escolhi X em vez de Y, porque Z". É o campo mais importante, como o `decisoes` do plano. "Nada" é aceito por extenso. |
| `discovery_lido` | O que ela leu para chegar à SPEC, agrupado (pastas e arquivos, não 50 linhas). Até 10 itens. |
| `discovery_nao_verificado` | O que ela não conseguiu confirmar e está tomando como premissa. Sempre presente, mesmo que seja "nada". |
| `fraseParaOJean` | Como nos outros gates. |

**O que vem do disco, sem passar por ela:**
- o **objetivo** (`a.objetivo`);
- os **critérios C1…Cn** (`a.criterios`, extraídos do `SPEC.md`);
- o **pedido do Jean, literal** (`mensagemDoJean`), grudado pela ponte como no gate do plano (D4).

**As travas:**
- recusa se a SPEC não tem critérios numerados, porque sem `Cn` não há o que aprovar;
- recusa fora do estado `spec`;
- recusa se a SPEC já foi aprovada.

**O resultado:**
- **Aprovada:** grava `specAprovadaEm` no `atividade.json` e uma linha "SPEC aprovada pelo Jean" no `SPEC.md`, com o comentário dele, se houver. A atividade segue em `spec`, e agora o `definir_fases` passa.
- **Devolvida:** o código (não o modelo) grava no `SPEC.md` uma seção `## Devolução do Jean (hora)` com o comentário literal. A Arquiteta recebe: "volte ao discovery, revise a SPEC (`registrar_atividade`) e peça o ok de novo". Na primeira devolução da atividade vem junto o bloco situacional `arquiteta:gate-recusa`, como no plano.
  - Devolver é um loop: não há limite de voltas.

### 2.3 A pergunta (`.pergunta.json`)

- **O tipo:** `tipo: 'gate-spec'`.
- **O campo novo:** um campo estruturado só, `spec`, no molde do `repositorios` do `gate-merge`:

```
spec: {
  objetivo: string
  dentro: string[]
  fora: string[]
  criterios: { id: string; texto: string }[]
  decisoes: string[]
  lido: string[]
  naoVerificado: string[]
}
```

- **O `texto`:** continua existindo, com tudo isso em prosa, para quem lê por outro canal (o app v1, o log).
- **A resposta:** carrega `aprovado`, como nos outros gates.

### 2.4 O cartão na plataforma

**O título:** "Pede o seu ok na SPEC".

**O corpo, nesta ordem:**
1. o objetivo;
2. **Dentro** / **Fora**, em duas listas lado a lado (empilhadas no celular);
3. os critérios: `C1 …`, `C2 …`;
4. **"Decidiu sem você"**, em destaque, uma decisão por linha. É o bloco laranja que o gate do plano já tem;
5. o discovery, recolhido por padrão: "Leu: …" e "Não conseguiu verificar: …". O "não verificado" fica à vista quando não é "nada";
6. o pedido do Jean, literal.

**Os botões:**
- **Aprovar SPEC:** comentário opcional.
- **Devolver com comentário:** comentário obrigatório.

**No histórico (`linhas.ts` / `Frequencia.tsx`):** a linha do gate ganha `alvo: 'spec'`, que mostra "SPEC aprovada" ou "SPEC devolvida".

**Na lista e no sino:** o "espera você" já vale para qualquer pergunta aberta, então não muda.

### 2.5 O que NÃO muda

- O `gate-plano` continua igual, e a troca de modelo para Sonnet depois dele (`ouvinteGatePlano`) também: o `gate-spec` roda em Opus, como todo o antes-do-plano.
- `/exec-plan` continua com o gate do plano pré-aprovado (`respostaPrevia`).
- O `perguntar_ao_jean` continua servindo para a dúvida que **trava** o discovery: aquela sem a qual ela nem consegue escrever a SPEC. O `gate-spec` é para as decisões que ela consegue tomar, mas que são do Jean confirmar.

## 3. Decisões em aberto (para o Jean)

**D1: Tarefa pequena e óbvia (SPEC de 3 linhas).**
- **(a)** Passa pelo `gate-spec` igual. São dois cliques do Jean por atividade, mesmo nas triviais.
- **(b) Recomendada: funde com o gate do plano.** Quando a SPEC tem **até 3 critérios** e **nenhuma decisão tomada sozinha**, a Arquiteta pode pular o `aprovar_spec` e chamar `definir_fases` direto.
  - O cartão do plano passa a mostrar a SPEC no topo (objetivo e critérios), com o título "Pede o seu ok na SPEC e no plano".
  - Aprovar marca os dois; devolver volta para a SPEC.
  - A regra é mecânica (o código conta os critérios) e não depende de ela se achar trivial.
  - Na fusão, o `definir_fases` exige o campo `spec_trivial: true`, e o `aprovar_plano` exige `decisoes_da_spec: "nada"`. Com uma decisão de SPEC que seja, não funde.
- **(c)** Pula avisando, sem gate. Não recomendo: é exatamente o que existe hoje.

**D2: O gate-spec e o gate-plano podem se fundir quando a SPEC é trivial?** É a mesma pergunta da D1 vista do outro lado. Se a D1 for (b), sim, com a regra mecânica acima. Fora disso, nunca.

**D3: O que o cartão mostra do discovery.**
- **(a) Recomendada:** duas listas curtas escritas por ela, "o que li" (até 10 itens, agrupados) e "o que não consegui verificar" (sempre presente). Recolhidas por padrão, com o "não verificado" à vista quando tem conteúdo.
- **(b)** O mesmo, mais uma contagem automática feita pela ponte ("47 leituras, 18 arquivos"). Dá uma noção do esforço, mas a contagem é ruidosa: as leituras acontecem antes de a atividade existir, então a janela é difícil de cortar. Fica para depois, se fizer falta.

**D4: O pedido do Jean, literal, em qual gate.**
- **(a) Recomendada: nos dois** (`gate-spec` e `gate-plano`). É na SPEC que a distância entre o pedido e o entendimento mais importa, e no plano ele continua sendo útil.
- **(b)** Só no `gate-spec`.

**D5: A SPEC muda depois de aprovada.** Isso acontece, por exemplo, quando o Jean devolve o plano e a Arquiteta volta ao discovery e reescreve a SPEC.
- **(a) Recomendada:** não reabre o `gate-spec`. O gate do plano mostra "A SPEC mudou depois do seu ok" com as seções novas do `SPEC.md`. A devolução do plano já foi a palavra do Jean, e pedir dois oks em sequência para a mesma correção é atrito.
  - Se os **critérios** mudarem (outro conjunto de `Cn`), aí reabre, porque critério é o contrato da atividade.
- **(b)** Qualquer mudança na SPEC reabre o `gate-spec`.

**D6: Atividades que já existem no dia do deploy.**
- **(a) Recomendada:** o `iniciar()` grava `exigeOkSpec: true` em toda atividade nova sem `modo`. Atividade sem o campo (criada antes) não é bloqueada. Assim a sessão do REIN que está de pé, e qualquer atividade em `spec` no meio do caminho, seguem como estão.
- **(b)** Vale para todas as atividades em `spec`, inclusive as antigas.

**D7: Estado novo ou campo.**
- **(a) Recomendada: campo** (`specAprovadaEm`). O estado continua `spec` → `aguardando-ok` → `executando`. Esperar o Jean já aparece pela pergunta aberta (`perguntaAberta`), que é o que a plataforma usa para o "espera você". O histórico do código também desaconselha: estado que é só o nome de um passo já saiu três vezes de `EstadoAtividade` (`plano`, `review`, `consolidacao`).
- **(b)** Um estado novo, `spec-aprovada`. Seria preciso ensiná-lo à plataforma (`ESTADOS_ATIVOS`, abas, filtros) e a cada trava do ciclo.

## 4. Fases

### Fase 1: A ponte (v1)

**`src/main/atividades.ts`**
- `Atividade` ganha `exigeOkSpec?: true` (gravado no `iniciar()` sem `modo` e no `assumir()`) e `specAprovadaEm?: string`.
- `aprovarSpec(comentario)` e `devolverSpec(comentario)` gravam o `SPEC.md` e o `atividade.json`.
- `definirFases` recusa quando `exigeOkSpec && !specAprovadaEm`, salvo na fusão da D1(b).

**`src/main/arquiteta.ts`**
- `Pergunta.tipo` ganha `'gate-spec'` e o campo `spec`.
- A ferramenta `aprovar_spec` (§2.2).
- A descrição do `definir_fases` e do `registrar_atividade` passa a citar o gate novo.
- Se a D1 for (b): o `spec_trivial` no `definir_fases` e o bloco da SPEC no `gate-plano`.

**`ponte/ponte-arquiteta.mjs`**
- O `perguntar` repassa `spec` e gruda o pedido do Jean também no `gate-spec` (D4).
- A `respostaPrevia` passa a aceitar `gate-spec` e `gate-merge`. Hoje qualquer tipo que não seja `gate-plano` vira `'pergunta'`, então um gate de merge relançado nunca casava.

**`ponte/metodologia.md`**
- O item 1 (SPEC) ganha o "como se sabe que terminou": o Jean aprovou no `aprovar_spec`.
  - Diz o que vai em `decisoes`: todo gap resolvido sozinho, sobretudo os de escopo.
  - Diz quando usar `perguntar_ao_jean` (gap que trava) e quando usar o gate (gap que ela resolve, mas que é do Jean confirmar).
- O item 3 passa a falar de dois gates.
- O `blocoExecSpec` não muda: no `/exec-spec` o código já não exige o ok.

**Testes: `scripts/testar-gate-spec.mjs` (novo)**
- atividade nova: `definir_fases` recusado antes do ok;
- `aprovar_spec` recusado sem critérios `Cn`;
- devolvida: a `## Devolução do Jean` está no `SPEC.md`, `specAprovadaEm` está ausente e `definir_fases` continua recusado;
- aprovada: `definir_fases` passa e o `.pergunta.json` tem `tipo: 'gate-spec'` e `spec` com os critérios do disco;
- `/exec-spec` e `/exec-plan`: `definir_fases` passa sem gate;
- atividade sem `exigeOkSpec` (antiga): passa;
- `assumir_atividade`: exige o ok;
- D1(b), se escolhida: com 3 critérios e `spec_trivial` passa; com 4, recusa;
- D5(a): mudar os `Cn` depois do ok reabre o gate; mudar o texto, não.

**Testes antigos que vão quebrar**
- `testar-travas`, `testar-boletim`, `testar-multi-repo`, `testar-situacionais`, `testar-avisos` e `testar-poda-arquiteta` chamam `definir_fases` direto numa atividade nova.
- Ganham um passo `aprovar_spec`, com o `perguntar` falso devolvendo `aprovado: true`. Ninguém relaxa a trava para os testes passarem.

**Pronto quando:**
- `npm run typecheck:node` passa;
- o `testar-gate-spec.mjs` passa;
- o `node scripts/testar-tudo.mjs --rapido` passa inteiro.

**Feito em 2026-10-19 (Jean escolheu D1b, D3a, D4a, D5a, D6a, D7a):**
- **`atividades.ts`:**
  - campos `exigeOkSpec`, `specAprovadaEm`, `criteriosAprovados`, `specTamanhoNoOk` e `specFundida`;
  - `impedimentoParaOkSpec`, `aprovarSpec`, `devolverSpec` e `specDepoisDoOk`;
  - o `definirFases` recusa sem o ok, salvo `specTrivial` com 1 a 3 critérios (`MAXIMO_CRITERIOS_SPEC_TRIVIAL`);
  - o `aprovarPlano` também recusa sem o ok;
  - o `registrar` derruba o ok quando os critérios mudam (D5).
- **`arquiteta.ts`:**
  - a ferramenta `aprovar_spec`, com a prosa do gate em `textoDaSpecNoGate`;
  - `Pergunta.tipo` ganhou `'gate-spec'`, e `Pergunta.spec` ganhou o tipo `SpecDoGate`;
  - o `definir_fases` ganhou `spec_trivial`;
  - o `aprovar_plano` ganhou `decisoes_da_spec`, leva a SPEC junto na fusão e mostra "A SPEC mudou depois do seu ok".
- **Ponte:**
  - `ponte-arquiteta.mjs`: `aprovar_spec` entrou nas ferramentas do ciclo (agora são 20) e conta como marco; o `perguntar` repassa `spec` e gruda o pedido do Jean também no `gate-spec`; a `respostaPrevia` casa os três gates pelo tipo;
  - `vigia.mjs`: a retomada cita o `aprovar_spec`;
  - `rodar-eval.mjs`: aprova o `gate-spec` por padrão quando o caso não o roteiriza.
- **`metodologia.md` (a semente):** o item 1 ganhou o gate, os dois caminhos de gap, a SPEC trivial e a regra do depois do ok. O item 3 virou "o segundo ponto em que ele decide".
- **Testes:**
  - `scripts/testar-gate-spec.mjs` (`npm run test:gate-spec`): 48 checagens;
  - os testes antigos que chamam `definir_fases` partem da SPEC aprovada, pelo `scripts/apoio-spec-aprovada.mjs` (e, no `testar-boletim`, pelo próprio `aprovarSpec`);
  - o `testar-poda-arquiteta` conta 20 ferramentas.
- **Suíte:** `testar-tudo --rapido` com 64 de 65 suítes ok.
- **Falhas que já existiam (aparecem igual no HEAD limpo):**
  - `contraste`: o `DESIGN.md` está com CRLF, e o teste espera o frontmatter em LF;
  - as 5 do `testar-avisos` (teto de 1.200 caracteres do `resultado`). Essa suíte é das que o `--rapido` pula.
- **Ordem de implantação (vale para a Fase 3):** a plataforma vai **antes** da ponte. Sem a Fase 2, a tela trata o `gate-spec` como pergunta comum, a resposta volta sem `aprovado` e toda SPEC seria lida como devolvida.

### Fase 2: A plataforma (mikoshi-web)

- `compartilhado/tipos.ts`: `ehGate` inclui `gate-spec`, e `Pergunta.spec` ganha o tipo `SpecDoGate`.
- `servidor/respostas.ts`: `alvo: 'spec'`. A recusa de devolver sem comentário fica "Para devolver a SPEC, diga o que está errado ou faltando: é o que a Arquiteta usa para voltar ao discovery."
- `compartilhado/linhas.ts` e `web/src/Frequencia.tsx`: `alvo: 'spec'`, com "SPEC aprovada" e "SPEC devolvida".
- `web/src/Pedido.tsx`: o `PedidoDeSpec` (§2.4), no molde do `PedidoDeMerge`, e os botões "Aprovar SPEC" e "Devolver com comentário".
  - Se a D1 for (b): o cartão do plano mostra a SPEC no topo quando ela vem junto.
- Uma fixture com um `gate-spec` para conferir na tela.
- **Testes:** `testes/respostas.test.ts` (aprovar, devolver sem comentário recusado, devolver com comentário) e `testes/linhas.test.ts` (alvo `spec`).
- **Pronto quando:**
  - `npm run typecheck` e `npm test` passam;
  - a fixture mostra o cartão no desktop e no celular.
- **Atenção:** `servidor/gitprojeto.ts` e `testes/onboarding.test.ts` têm mudança de outra sessão sem commit. Esta fase não toca neles.
- **Feito em 2026-10-19 (mikoshi-web `b8c6c43`, no `main` por fast-forward, sem push):**
  - **Tipos:** `ehGate` passou a incluir `gate-spec`; entraram `alvoDoGate` e `SpecDoGate` em `compartilhado/tipos.ts`. A leitura cuidadosa do `spec` (`specDe`, `pedidoDoJean`, `semSpecJunto`) ficou em `compartilhado/spec.ts`.
  - **Resposta e histórico:**
    - o `respostas.ts` responde o `gate-spec` como gate. Devolver sem comentário é recusado com "Para devolver a SPEC, diga o que está errado ou faltando";
    - a linha do histórico ganhou `alvo: 'spec'`: "SPEC aprovada" ou "SPEC devolvida".
  - **Cartão (`Pedido.tsx`):**
    - o `PedidoDeSpec` (§2.4), com os botões "Aprovar SPEC" e "Devolver com comentário";
    - com a SPEC trivial junto, o cartão do plano vira "Pede o seu ok na SPEC e no plano", com a SPEC no topo e o botão "Aprovar SPEC e plano".
  - **De passagem:** entre 861 e 1100px, o pé fixo do cartão sobrava 2px e abria rolagem lateral. Corrigido em `estilos.css`.
  - **Testes:** 124/124 e o typecheck passa. Os casos novos estão em `respostas.test.ts`, `linhas.test.ts` e no novo `spec.test.ts`.
  - **Conferido na tela** com uma cópia das fixtures (a Demo com um `gate-spec`, depois com o plano fundido), no desktop e no celular (375px, sem rolagem lateral). O cartão do plano comum não mudou.
    - Não criei fixture permanente: a Demo é usada pelos testes de resposta.
    - O clique nos botões ficou de fora, como no merge (no Windows não há tmux, e o servidor recusa com "sessão parada"). Está coberto pelo teste da rota.

### Fase 3: Implantação e prova real

**A ponte**
- Build, backup, scp e md5, como no `ponte-deploy-automatico`.
- Antes, conferir com o Jean que a sessão do REIN já fechou o merge, para não trocar a ponte debaixo dela.

**A metodologia viva**
- Hoje há três versões diferentes do arquivo:
  - `~/metodologia.md` (a viva, que o Jean edita);
  - `~/mikoshi-ponte/metodologia.md` (a semente na VPS);
  - a deste repositório.
- A mudança dos itens 1 e 3 entra na viva por diff, mostrado ao Jean antes. Não é cópia por cima.

**A plataforma:** o deploy de sempre.

**A prova:** uma atividade nova no Pessoal ou no REIN. No fim:
- aparece o cartão da SPEC;
- o Jean devolve uma vez com um comentário;
- a Arquiteta volta, revisa e pede de novo;
- o Jean aprova;
- só então vem o plano.

**Pronto quando:** o `SPEC.md` dessa atividade tem a devolução, a aprovação e as seções revisadas, nessa ordem.

**Situação em 2026-10-19 (não implantado):**
- **O bloqueio.** A sessão do REIN (`mikoshi-arq-rein`) está de pé, com o ok do merge aberto desde 04:31 UTC. O procedimento de deploy da ponte só roda sem sessão viva, então nada foi implantado.
- **Conferido na VPS (só leitura):**
  - o `arquiteta.bundle.mjs` de lá é idêntico ao do `main` `91080c6` (md5 `66b3138f…`);
  - o `respostas.ts` da plataforma é o do `04a1ca3`. O `573e9f8` (o exclude da `.IA`, de outra sessão) ainda não foi implantado.
- **Onde está o código:**
  - **v1:** branch `claude/funny-snyder-dc4042` (`0b6d1d2`), por cima do `main` `02bff51`. Dá fast-forward, mas não entrou no `main` porque o checkout principal tem a `ponte/metodologia.md` sem commit (a sessão da `.IA` enxuta), no mesmo arquivo. Esse trabalho precisa virar commit antes; o conflito esperado é pequeno (o título do item 3 está ao lado do trecho novo deles).
  - **mikoshi-web:** já está no `main` (`b8c6c43`).
- **A sequência, quando a sessão do REIN fechar:**
  1. `npm run implantar` na mikoshi-web. Vai junto o `573e9f8` da outra sessão.
  2. A ponte: `npm run build:ponte` no `main` com este trabalho, backup em `~/mikoshi-ponte/backup-2026-10-19-a/`, depois `scp` de `arquiteta.bundle.mjs`, `ponte-arquiteta.mjs`, `vigia.mjs` e `rodar-eval.mjs`, `node --check` e md5.
  3. A metodologia viva por diff, com o seu ok.
  4. A prova real.

## 5. Riscos e notas

- **O worktree e o checkout principal.** Este trabalho é feito num worktree a partir do `main`. O checkout principal tem, sem commit:
  - o `trocarParaBranchNova` em `src/main/arquiteta.ts`;
  - a seção (11) de `scripts/testar-multi-repo.mjs`.

  As duas mexem em arquivos que a Fase 1 também mexe (em outros trechos). Antes de juntar, aquele trabalho precisa virar commit; depois, o merge deste é por cima. O conflito esperado é pequeno, mas existe.
- **Mais um clique por atividade.** É o preço. A D1(b) tira esse clique das triviais. Se mesmo assim incomodar nos projetos pessoais, dá para ligar ou desligar o gate por projeto na ficha (como o `deploy` do G.22). Fica para depois, se o Jean pedir.
- **Ela pode empurrar decisão para o "fora".** Um gap de escopo pode virar "fora: rota pública" sem aparecer como decisão. Isso continua visível, porque o "fora" aparece no cartão, mas a metodologia diz explicitamente que tirar algo do escopo por conta própria também é decisão.
