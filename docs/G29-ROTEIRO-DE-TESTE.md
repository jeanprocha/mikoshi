# G.29 — Roteiro de teste no PC (sem tocar na VPS)

> 2026-10-27. O que o Jean faz para ver os agentes funcionando, e o que deve ver. Tudo roda no PC, na branch `g29-agentes` dos dois repositórios (`mikoshi` e `mikoshi-web`). Nada foi implantado na VPS e nada está commitado: a Arquiteta da VPS continua a de ontem.

## 0. Antes de tudo

Num PowerShell, em todo terminal que usar:

```powershell
$env:Path = "C:\Program Files\nodejs;" + $env:Path
```

Confira que os dois repositórios estão na branch certa (`git branch --show-current` deve dizer `g29-agentes` nos dois).

## 1. Os testes secos (cinco minutos)

No `C:\Users\pierr\Documents\mikoshi`:

```powershell
npm run typecheck
npm run test:agentes-estado
npm run test:agentes-ferramentas
npm run test:agentes-pernas
npm run test:metodologia
```

Esperar: typecheck sem saída; "Tudo certo." / "tudo certo"; "137/137 casos passaram" (ou mais); "250/250 casos passaram" com a linha dos tamanhos (`nucleo 3320/5000 · po 3992/8000 · arquiteta 7438/8000 · techlead 3103/8000 · qa 1997/8000`).

No `C:\Users\pierr\Documents\mikoshi-web`:

```powershell
npm test
npm run typecheck
```

Esperar: `pass 210` ou mais, `fail 0`; typecheck sem saída.

## 2. A simulação automática (dois minutos)

Roda o fluxo inteiro com as ferramentas reais da ponte, um dev e um revisor falsos, e um "Jean" que responde sozinho. Não gasta modelo nenhum.

```powershell
cd C:\Users\pierr\Documents\mikoshi
npm run simular:agentes -- --limpar --ritmo 300
```

Esperar, no fim:
- a linha de estados `recebida → spec → plano → aguardando-ok → executando → qa → executando → qa → revisao → executando → revisao → concluida`;
- onze pernas: PO (Opus), arquiteta/plano (Opus), techlead (Sonnet), arquiteta/triagem (Opus), techlead de novo por `resume`, QA (Sonnet), techlead, QA, arquiteta/fechamento (Opus), techlead, arquiteta/fechamento;
- "Conferência: 10 de 10 ✓" e "OK: o fluxo inteiro chegou ao fim";
- a pasta final em `C:\Users\pierr\Mikoshi\simulacao-g29\backlog\laboratorio-2026-10-27-…` com `SPEC.md`, `spec.json`, `PLAN.md`, `plano.json`, `fases/fase-1..6.diff`, `fases/achados.jsonl`, `triagem.json` respondida, `qa.json`, `QA.md`, `pendencias.json`, `REVIEW.md`, `historico.md`.

## 3. A simulação com você respondendo pela tela (o teste de verdade)

**Terminal 1, a web contra a pasta da simulação:**

```powershell
cd C:\Users\pierr\Documents\mikoshi-web
$env:MIKOSHI_RAIZ="$env:USERPROFILE\Mikoshi\simulacao-g29"; $env:MIKOSHI_CHECAR_SESSAO='0'; $env:MIKOSHI_PORTA='47845'
npm run web:build; npm run servidor
```

Abra `http://127.0.0.1:47845/p/laboratorio`. A tela começa em "Só leitura". Clique em **Liberar escrita**, copie o hash e, num terceiro terminal com o mesmo `MIKOSHI_RAIZ`:

```powershell
cd C:\Users\pierr\Documents\mikoshi-web
$env:MIKOSHI_RAIZ="$env:USERPROFILE\Mikoshi\simulacao-g29"
node --no-warnings servidor/chave.ts autorizar <hash> "PC"
```

Responda `sim`. Isso libera só o navegador do PC, e só para esta pasta de simulação.

**Terminal 2, a simulação esperando por você:**

```powershell
cd C:\Users\pierr\Documents\mikoshi
npm run simular:agentes -- --modo com-jean --ritmo 1500
```

(Sem `--limpar`, para a web não perder a pasta; se quiser recomeçar do zero, pare a web, rode com `--limpar` uma vez em modo automático, e suba a web de novo.)

**O que ver, na ordem:**

1. **A PO.** A ficha mostra "Com quem: PO". Na Frequência, "Lendo o pedido" e "Escrevendo a SPEC". A gaveta abre sozinha com uma **pergunta com opções** (onde listar as vencidas). Responda. Em seguida o cartão **"Pede o seu ok na SPEC"**: objetivo, C1 a C3 com o selo de como se prova (tela, API, código), dentro e fora, "Decidiu sem você". Aprove.
2. **A arquiteta.** Marco "A bola passou para a Arquiteta (Opus)". Depois o cartão do **plano**: três fases, cada uma com o que atende e como provar, e o escopo de teste. Aprove.
3. **O techlead.** Marco "A bola passou para o techlead (Sonnet)". "Com quem: Techlead". A Rota mostra as fases rodando; a fase 2 falha três vezes (selo `T3`, "FALHOU · Teste da fase 2") e o techlead **pede triagem**: a ficha mostra o bloco "Triagem aberta" com o motivo.
4. **A triagem.** "A bola passou para a Arquiteta (Opus)"; ela responde com uma fase de correção (tag `TRIAGEM` na fase 4); "O techlead retomou a sessão" e a fase 2 passa.
5. **A QA.** "A bola passou para a QA (Sonnet)", "Com quem: QA". Na Frequência, "Veredito da QA: reprovado — 1 de 3 critérios provados", e uma fase nova "Corrigir C1 (QA, rodada 1)" com a tag `QA`. O techlead corrige, a QA volta e aprova. Na gaveta, a aba **QA** mostra a tabela por critério.
6. **O fechamento.** "Arquiteta fechando". "REVIEW FINAL · 0 bloqueia · 1 corrige · 1 nit"; uma fase com a tag `REVIEW`; um segundo review limpo; "Registrei 1 pendência para depois" e a barra **Pendências** na ficha (abre com o motivo e "registrada como …").
7. **Concluída.** O boletim com Pendências (1), deriva e custo por papel (os valores são fictícios na simulação). A pendência aparece como atividade registrada na workstation do laboratório.

Nenhum gate do merge aparece: a ficha da simulação é `deploy: jean`, sem Azure nem multi-repositório, que é a única combinação em que o gate do merge existe hoje.

## 4. O que este teste NÃO cobre

- O SDK de verdade: o dublê assume que o resultado de ferramenta chega como mensagem `user` e que `interrupt()` encerra a chamada, como a ponte já assume hoje na troca de modelo pós-gate. A primeira atividade real na VPS é a prova disso.
- A QA com navegador (`testar_na_tela`, Playwright): na simulação ela prova por `chamar_api` e grava a prova de tela à mão.
- Historiador e juiz (desligados por `MIKOSHI_SEM_FUNDO=1`, para não gastar modelo).
- Os comandos de teste das fases no Windows: a ponte usa `/bin/sh`; a simulação desvia para o sh do Git só no processo dela. Na VPS é Linux.
- Multi-repositório, deploy autônomo, gate do merge, cartões de comando no ambiente.

## 5. Defeitos conhecidos, deixados de propósito

- Depois de concluída, a ficha mostra "Com quem: —" (o campo só vale para atividade ativa).
- O `historico.md` da simulação tem as seções do historiador vazias (ele está desligado).

## 6. O que falta para ir para a VPS (não fazer sem o seu ok)

1. Commit nos dois repositórios (branch `g29-agentes`), com `ponte/mudancas-da-plataforma.md` já escrito.
2. Na VPS, com backup em `~/mikoshi-ponte/backup-2026-10-27-g29/`: `ponte-arquiteta.mjs`, `vigia.mjs`, `historiador.mjs`, e os bundles `arquiteta`, `agentes` (novo), `metodologia`, `envelope`.
3. O `/home/jean/metodologia.md` vivo receber a semente nova (núcleo, PO, arquiteta em três momentos, techlead, QA, situacionais), com backup `~/metodologia.md.bak-2026-10-27`. Sem isso a ponte usa a semente do repositório para o que falta e avisa; funciona, mas o contrato vivo da arquiteta continua o antigo, inteiro.
4. A web: `npm run implantar` da branch.
5. Nenhuma atividade da REIN rodando na hora da troca. As já abertas seguem como Arquiteta única até fechar.
6. A primeira atividade real pequena no laboratório, medindo custo por papel contra a P1 (US$ 31,94, 20 fases, 38 cartões).
