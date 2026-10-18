# Merge na base, com o ok do Jean, em projeto no Azure DevOps

> Plano de 2026-10-18. Continua `docs/PLANO-MULTI-REPO.md` (o item "produção autônoma com vários
> repositórios", que ficou para depois). Primeiro alvo: o REIN, no Azure DevOps, com o nível de git
> "merge autônomo" ligado na Configuração.

## 1. O problema

O Jean ligou o nível "merge autônomo" no REIN, e hoje isso não muda nada:

- **Projeto com vários repositórios:** o `concluir_atividade` publica as branches e para com uma nota. A nota diz que "merge e deploy ficam com o Jean" (`verificarProducaoAoConcluir`).
- **O merge autônomo que existe:** é o de projeto de uma pasta só. Ele roda pelo GitHub (`create_pull_request` e `merge_pull_request`) e confere os deploys da Vercel e da Railway. O REIN está no Azure DevOps, onde a ponte não abre PR.

O que o Jean pediu: mesmo com o nível autônomo, o merge **pede confirmação**, do mesmo jeito que o ok do plano, e a confirmação **lista quais repositórios serão mergeados**.

## 2. O desenho

### 2.1 Quando acontece

- Acontece no `concluir_atividade` quando a política é de merge autônomo (`deploy: "autonomo"` na ficha) e o projeto:
  - tem vários repositórios; ou
  - tem uma pasta só, com o remoto no Azure DevOps (D3).
- Projeto de uma pasta só no GitHub segue o merge autônomo que já existe (PR e deploys).
- A ordem é: consolidar → publicar as branches (como hoje) → **pedir o ok do merge** → mergear → concluir.
- Com outro nível (só branch, abre PR), nada muda: publica e conclui como hoje.

### 2.2 O plano de merge (antes de perguntar)

Para cada repositório que tem branch da atividade (os só leitura nunca têm), a ponte faz o que segue. Em projeto de uma pasta só, o "repositório" é a pasta do projeto, e a branch é `a.branch`.

1. faz `git fetch origin <base>`;
2. conta os commits da branch à frente da base: `git log --oneline origin/<base>..<branch>`;
3. confere se dá *fast-forward*: `git merge-base --is-ancestor origin/<base> <branch>`.

Cada repositório termina numa de três situações:

- **Vai ser mergeado:** tem commits à frente e dá *fast-forward*.
- **Nada a mergear:** branch sem commits à frente. Fica fora da lista, com uma nota.
- **A base andou:** alguém mexeu na base depois que a branch nasceu, e não dá *fast-forward*. Ver a decisão D1.

### 2.3 A confirmação (um "gate" novo)

A pergunta é de um tipo novo, `gate-merge`, com o mesmo arquivo e o mesmo caminho do `gate-plano`. A pergunta (`.pergunta.json`) e a resposta (`.resposta.json`) carregam `aprovado`.

**O cartão na tela mostra:**
- o título "Pede o seu ok para o merge";
- uma linha por repositório que vai ser mergeado, com:
  - o nome do repositório;
  - `branch → base`;
  - os commits que entram (sha curto e assunto, até 10 por repositório);
- separado, o que fica de fora e por quê ("nada a mergear", "só leitura");
- o resumo do que a atividade fez: o resultado, a revisão final e os testes.

**Os botões:**
- **Fazer o merge:** comentário opcional.
- **Devolver:** comentário obrigatório. A atividade continua aberta, e a Arquiteta recebe o comentário. É o mesmo comportamento de devolver o plano.

### 2.4 O merge

- Com o ok, a ponte faz em cada repositório: `git push origin <sha da branch>:refs/heads/<base>`.
- Esse push só passa se for *fast-forward*. O remoto recusa qualquer outra coisa, então ninguém sobrescreve a base.
- O clone não troca de branch para isso, e o diretório de trabalho não muda.
- **Antes do primeiro push**, a ponte confere de novo todos os repositórios. Se a base andou entre a pergunta e o ok, nenhum é mergeado.
- **Se um push falhar no meio:** os que já foram ficam como estão. A conclusão é bloqueada, com a lista exata do que entrou e do que não entrou (o mesmo padrão do `consolidar` multi).
- **No fim:** o `atividade.json` ganha `merges: { <repo>: { base, sha, em } }`, e o `historico.md` registra o bloco "Merge".
- A branch da atividade **não** é apagada no remoto (decisão D2).

### 2.5 O deploy

- No Ctrle7Web, o push na `homolog` dispara o `azure-pipelines.yml`. Esse pipeline só confere (lint, tipos, testes, build); ele **não publica**.
- Como o build da homolog chega ao `cdn.rein.net.br`, o repositório não documenta. Até o Jean explicar, a conclusão diz "merge feito; a publicação no cdn é sua". Isso fica fora deste plano.

### 2.6 O que NÃO muda

- O merge autônomo de projeto de uma pasta só no GitHub (PR e deploys) continua igual.
- A ponte segue sem abrir PR no Azure. Se o Jean cadastrar a política de branch da `homolog` ("nada direto na branch, pipeline obrigatório"), o push direto passa a ser recusado. Aí o caminho vira PR no Azure, que fica para depois (ver os riscos).

## 3. Decisões (Jean, 2026-10-18)

**D1 — A base andou, e não dá *fast-forward*.** Isso acontece quando outra atividade, ou outra pessoa, mergeou na mesma base antes.
- **(a) Escolhida:** o concluir é recusado *antes* da pergunta. A Arquiteta recebe a instrução de abrir uma fase de atualização em cada repositório nessa situação: trazer a base para dentro da branch (`git merge origin/<base>`), resolver conflitos se houver e rodar os testes. Depois ela conclui de novo. O Jean só vê a pergunta quando tudo dá *fast-forward*.
- **(b)** A ponte faz um merge com commit de merge sozinha. É mais rápido, mas um conflito ou um teste quebrado na combinação só aparece na homolog.

**D2 — A branch da atividade depois do merge.**
- **(a) Escolhida:** fica no remoto. É o histórico, e apagar é fácil depois.
- **(b)** É apagada no remoto depois do merge.

**D3 — Projeto de uma pasta só, no Azure, com merge autônomo.**
- **(a)** Fica fora deste plano. Hoje nenhum projeto é assim.
- **(b) Escolhida:** entra junto, com o mesmo gate e o mesmo push. O cartão lista um repositório só.

## 4. Fases

### Fase 1 — A ponte: o plano de merge e o gate
- `planoDeMerge(opts, a)`: o fetch, os commits à frente e o *fast-forward* de cada repositório com branch (§2.2).
- `Pergunta.tipo` ganha `'gate-merge'` e o campo `repositorios: { nome, branch, base, commits: { sha, assunto }[] }[]`.
  - `ponte-arquiteta.mjs#perguntar` repassa o campo novo ao `.pergunta.json` e ao evento `pergunta`.
  - A `resposta prévia` passa a valer por tipo, como já vale.
- No `concluir_atividade` (multi e autônomo), na ordem: publicar → `planoDeMerge` → (D1) → gate → merge (§2.4) → `merges` no `atividade.json` → concluir.
  - O `verificarProducaoAoConcluir` deixa de dar a nota "fica com o Jean" quando o merge foi feito. O bloco "Produção" passa a ter o merge de cada repositório e a nota do cdn (§2.5).
- **Testes** em `testar-multi-repo.mjs`, com os remotos *bare* da fixture:
  - o gate lista os dois repositórios tocados, e não o só leitura;
  - com o ok, os dois remotos ficam com a base no sha da branch;
  - devolvido, nenhuma base muda e a atividade segue aberta;
  - com a base andada em um deles, o concluir é recusado antes do gate e nenhuma base muda;
  - com um push falhando no segundo, a mensagem diz o que entrou;
  - com outro nível de git, não aparece gate nenhum;
  - num projeto de uma pasta só com remoto Azure, o gate lista o único repositório e o merge acontece;
  - num projeto de uma pasta só com remoto GitHub, segue o fluxo de PR de hoje, sem o gate.
- **Pronto quando:** os testes acima passam no PC e na VPS, e a suíte da v1 passa inteira.
- **Feito em 2026-10-18:**
  - **Funções novas em `arquiteta.ts`:**
    - `mergeComGate`: deploy autônomo e, ou vários repositórios, ou uma pasta só com remoto Azure;
    - `planoDeMerge`;
    - `fazerMerge`: confere tudo de novo e faz o push de `<sha>:refs/heads/<base>`;
    - `mergeComOkDoJean`: pergunta com `gate-merge` e grava `merges` com `gravarMerges`.
  - **Tipos:** `Pergunta.tipo` ganhou `gate-merge` e `repositorios`. O `ponte-arquiteta.mjs` repassa o campo novo.
  - **No `concluir_atividade`:** o bloco "Produção" vem do merge com o ok, e o fluxo de PR do GitHub (`producao`) não vale nesse caminho. Com `sem_producao_motivo`, a atividade conclui sem merge e sem perguntar.
  - **Achado na hora:** o `concluir()` só conferia fase pendente ou em curso *depois* do merge, então a base podia receber o trabalho de uma atividade que nem concluía. As travas viraram `impedimentoParaConcluir`, que o `concluir_atividade` chama antes de publicar e de mergear quando há o gate.
  - **Teste:** seção (10) de `testar-multi-repo.mjs`. Cobre:
    - fase pendente;
    - devolvido e depois aprovado;
    - a base andou;
    - pasta única com remoto "dev.azure.com".

    São 121/121 no Windows e 123/123 na VPS.
  - A seção (8) confere que, sem merge autônomo, não há gate. A pasta única no GitHub segue pelo `verificarProducaoAoConcluir`, sem mudança, coberto pelos testes de produção da suíte.

### Fase 2 — A plataforma: o cartão do merge
- `compartilhado/tipos.ts`: `Pergunta.repositorios`.
- `servidor/respostas.ts`: o `gate-merge` é respondido como gate (aprovar ou devolver).
- `web/src/Pedido.tsx`: o cartão do §2.3, com a lista por repositório e os botões "Fazer o merge" e "Devolver com comentário".
- `compartilhado/linhas.ts`: o histórico ganha a linha "pediu o ok do merge" e a da resposta, como o gate do plano.
- A lista de projetos e o sino mostram "espera você" também para o merge.
- **Testes** da plataforma para a resposta e as linhas.
- **Pronto quando:** a tela de fixtures mostra o cartão com dois repositórios e responde aos dois botões.
- **Feito em 2026-10-18 (mikoshi-web):**
  - **Tipos:** `ehGate` (plano ou merge) e `Pergunta.repositorios` em `compartilhado/tipos.ts`.
  - **Resposta:** o `respostas.ts` responde o `gate-merge` como gate, com o pedido de "o que falta" ao devolver. O log diz "ok dado" ou "devolvido".
  - **Histórico:** a linha do gate ganhou `alvo` ("Merge autorizado", "Merge devolvido").
  - **Cartão:** `Pedido.tsx` tem o `PedidoDeMerge`, com um bloco por repositório (nome, branch → base e os commits), depois o que fica de fora e o resultado. Os botões são "Fazer o merge" e "Devolver com comentário".
  - **"Espera você":** já valia para qualquer pergunta aberta e não mudou.
  - **Testes:** `respostas.test.ts` e `linhas.test.ts`. Resultado: 117/117, e o typecheck passa.
  - **Conferido na tela:** com uma cópia das fixtures (Demo com dois repositórios), no desktop e no celular. Clicar no botão ficou de fora, porque no Windows não há tmux e o servidor recusa ("sessão parada"). O clique está coberto pelo teste da rota.

### Fase 3 — Implantação e prova real no REIN
- Implantar a ponte (build, backup, cópia e md5) e a plataforma.
- A prova pendente do plano anterior: uma atividade que toca **Api e Web**. No fim:
  - o gate do merge lista os dois;
  - o Jean aprova;
  - as duas `homolog` no Azure avançam;
  - o pipeline do Web roda verde;
  - Ctrle e Core ficam intocados.
- **Pronto quando:** isso aconteceu, e o `historico.md` da atividade tem os dois merges com sha.

## 5. Riscos

- **Política de branch no Azure:** se a `homolog` passar a exigir PR, o push direto é recusado. A falha aparece no concluir (bloqueia e diz qual), e o próximo passo seria o PR no Azure: a API REST do Azure DevOps com o PAT da conta `web-rein`.
- **Merge sem o pipeline verde:** o pipeline roda *depois* do push. Se ele falhar, a homolog fica com o commit quebrado. Atenua isso o fato de a Arquiteta já rodar o `verificar` inteiro antes. Uma melhoria futura seria esperar o pipeline antes de dizer "concluída".
- **Dois repositórios, um merge pela metade:** não há transação entre repositórios. A conferência antes do primeiro push reduz a janela, e a mensagem de falha diz exatamente o que entrou.
