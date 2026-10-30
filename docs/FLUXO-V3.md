# Fluxo V3 — menos fases, menos retrabalho

> Proposta para a decisão do Jean (30/10/2026), depois de cinco atividades reais da REIN. Parte do que ficou medido
> em `docs/PENDENCIAS-V3.md` (§1, "Da quarta/quinta atividade real") e em `docs/AVALIACAO-PECA-REIN.md`. Nada aqui
> está implementado: é o desenho do fluxo e a lista do que a plataforma precisa mudar para ele valer.
>
> **30/10, manhã: implementado inteiro (F1 a F7), por decisão do Jean.** O regime do §2 (review antes da publicação) vale quando o plano tem
> fase de publicação; sem ela, a ordem de sempre. O que ficou diferente do desenho: `documentar` continua existindo para a base da VERDADE
> (ADR, docs/produto) — só a `.IA` foi para o documentador de fundo; onde o merge é do Jean (G.22) o documentador não commita, deixa o diff em
> `observacoes/documentacao-pendente.md`. O que falta é a prova em atividade real (PENDENCIAS-V3, "Feito em 30/10 de manhã").

## 1. Onde o tempo e o retrabalho estão

Quinta atividade (busca de peça, porte grande): 5h29m, US$ 61, 18 fases (8 do plano), 29 cartões, 64 min do Jean.

| Trecho | Tempo | O que era retrabalho |
|---|---|---|
| SPEC + plano (dois gates) | 34 min | 6 recusas de forma |
| Fases de código 1–7 | 1h00 | — (uma tentativa perdida por `naoTocar`) |
| Publicação (fase 8) | **1h12** | 22 cartões; triagem do git; build que faltava (2 triagens, 1 pergunta) |
| QA rodada 1 + correção + QA rodada 2 | **54 min** | a 2ª rodada provou um build velho; fases 11–13 |
| Review final + correções | **1h34** | 3 defeitos reais achados DEPOIS da publicação e da QA; 53 min de impasse |
| Fechamento (duas vezes) | 38 min | documentação e história no caminho crítico; republicação não feita |

Três causas respondem por quase tudo: (a) o review chega depois da publicação, então toda correção dele exige
republicar e re-provar; (b) a publicação era redescoberta a cada atividade; (c) o fechamento carrega trabalho que
não precisa de ninguém esperando (documentação, história).

O lote de 30/10 já tirou (b) do caminho: receita na ficha, plano único, destino conferido, impasse do dev com teto.
Este documento trata de (a) e (c), e do corte das fases.

## 2. O fluxo proposto

```
 1. PO ─── SPEC ─────────────────────────────── gate 1 (Jean)
 2. Arquiteta ─ plano: 3–5 fases de código + 1 fase de ambiente ─ gate 2 (Jean)
 3. techlead ─ fases de código (paralelas por repositório; teste decidido; julgar com diff)
 4. techlead ─ entregar_para_revisao ─ REVIEW DO CÓDIGO (Opus) ─ correções (UMA rodada, origem review)
 5. techlead ─ fase de ambiente: build + envio + troca + migrate/caches + conferência ─ UM cartão
               (+ o cartão "Rodei" do reload, quando a receita tem reload)
 6. techlead ─ entregar_para_qa ─ QA no build FINAL (1 rodada; a 2ª só re-prova o que reprovou,
               depois de correção + republicação num cartão)
 7. Arquiteta ─ fechamento ENXUTO: conferência (QA + verificação mecânica), pendências,
               ADRs já escritas durante a atividade, consolidar ─ gate 3 (merge, Jean)
 8. depois do merge, em SEGUNDO PLANO: documentação da .IA, história, régua (medir), limpeza das sobras
```

O que muda de lugar:

- **O review sai de depois da QA para antes da publicação.** O revisor julga código; a QA julga o produto no ar.
  As correções do review entram ANTES da única publicação. A QA mede o código final na primeira rodada. O review
  "do que a QA viu" deixa de existir: o fechamento confere o veredito da QA e a verificação mecânica, em minutos.
- **A publicação é UMA fase de ambiente, com o build dentro.** O plano de `publicar_no_ambiente` ganha um passo
  `build` (roda nesta VPS, na pasta do repositório, com o comando da receita) antes dos passos `enviar`. Some a
  fase de build do dev (um ciclo inteiro de fase — decidir teste, executor, julgar — para um `npm run build`).
- **A documentação sai da atividade.** Ver §4.
- **O fechamento fica com o que precisa de decisão:** conferir, pendências, consolidar, pedir o merge. O que é
  prosa (história, documentação) vai para a trilha de fundo, que já existe para a história (`ponte/historiador.mjs`).

## 3. Menos fases

Hoje o plano corta por camada: na quinta atividade, 3 fases na Api + 4 no Web para UMA entrega (busca de peça).
Cada fase custa, além do dev, uma `decidir_teste`, um `julgar_fase`, um pacote de 40 KB e uma rodada de verificação
antes e depois. Regra proposta para a Arquiteta, cobrada por `definir_fases`:

- **Uma fase por entrega testável por repositório**, não por arquivo nem por camada. "Gateway + rota + repositório
  da busca" é UMA fase da Api (o teste de feature cobre as três); "campo de busca com sugestões e Ver mais" é UMA
  fase do Web. A quinta atividade caberia em 3 fases de código (Api; tela da OS; Nova OS + pontos de prova) + 1 de
  ambiente, em vez de 8.
- **Teto por porte:** pequeno 1–2 fases de código, médio 2–3, grande 3–5. Acima disso `definir_fases` recusa e
  pede o corte por entrega (o aviso de hoje, `avisoDoCorteDoPlano`, vira recusa).
- **Correção do review e da QA é fase curta, no mesmo molde**, e UMA rodada de cada (já é a regra do review; vale
  para a QA: a segunda rodada re-prova só os critérios reprovados).
- **Os pontos de prova da QA (`data-testid`) entram na fase da tela**, não numa fase à parte (a 7 da quinta).

Efeito esperado na quinta atividade, com o mesmo trabalho: 18 → ~7 fases (3 do plano + 1 de ambiente + ~3 de
correção), 29 → ~7 cartões (3 gates, 1 plano de publicação, 1 Rodei, 1–2 republicações), e as 2h de
retrabalho (QA em build velho + correções do review depois de publicar) caem para o tempo das correções em si.

## 4. Documentação em segundo plano

O que a atividade escreve hoje, no fechamento, com a Arquiteta (Opus) esperando:

| O que | Base | Precisa do Jean? | Proposta |
|---|---|---|---|
| `docs/.IA` dos repositórios (conhecimento dos agentes: armadilhas, mapa, como testar) | conhecimento | não | **segundo plano, depois do merge** |
| ADR / decisão na base da verdade (`docs/decisoes/…`) | verdade | sim (o ok é o gate do merge) | **escrita na hora da decisão** (plano ou triagem), entra no merge como hoje |
| Comentário de porquê no código | código | não (é o diff da fase) | continua na fase |
| `historico.md`, boletim, régua | atividade | não | já é de fundo (historiador); medir entra na mesma fila |

A trilha: ao concluir (depois do merge), a Arquiteta não escreve documentação — ela deixa na pasta da atividade o
que a documentação precisa (decisões tomadas, armadilhas que a atividade achou, o que mudou de contrato) em
`observacoes/para-documentar.md`, e a ponte enfileira um **documentador** (Sonnet, uma sessão por atividade, fila
de um por vez como o historiador): ele lê a pasta da atividade e a `.IA` de cada repositório tocado, escreve só
dentro de `docs/.IA` (o envelope já tem o modo documentação, que recusa código e `environment/`), e commita na
base do repositório um commit só de documentação, sem cartão. O Jean vê na Frequência da atividade concluída uma
linha "documentação: 2 arquivos em Ctrle7Api/docs/.IA (commit abc123)".

Regras para não sair do trilho: (1) a `.IA` enxuta de `docs/PLANO-IA-ENXUTA.md` continua valendo (teto de tamanho
por arquivo; o documentador atualiza, não acumula); (2) o que precisa de ok humano (base da verdade) nunca vai por
aqui — se o documentador achar que falta uma ADR, registra pendência, não escreve; (3) o commit de fundo fica
restrito a `docs/.IA/**` por guarda, e um `git diff --stat` fora disso aborta; (4) por projeto: na REIN
(protótipo, acessos liberados) commit direto na base; em projeto com regra antiga (DKT), o documentador abre a
pendência "documentar" em vez de commitar.

O ganho: os dois fechamentos da quinta atividade (38 min de Opus) viram ~10 min, e a atividade fecha quando o merge
é aprovado, não quando a prosa termina.

## 5. O que a plataforma precisa mudar (em ordem)

| # | Mudança | Onde | Tamanho |
|---|---|---|---|
| F1 | `entregar_para_revisao` do techlead depois da última fase de código; o review final roda ali; `entregar_para_qa` só depois do review e da publicação. Estados: `executando → revisao → executando (correções) → publicacao → qa → fechamento`. | `atividades.ts` (máquina de estados), `ferramentas-techlead.ts`, fechamento | grande |
| F2 | Passo `build` no plano de `publicar_no_ambiente` (local, pasta do repositório, comando da receita; saída para `provas/`); `definir_fases` deixa de exigir fase de build quando a receita tem `build` e o plano é único | `arquiteta.ts`, `ponte/ambiente.mjs`, `receitaDePublicacao.ts` | médio |
| F3 | Corte por entrega: teto de fases por porte como recusa; fase de pontos de prova não existe à parte | `atividades.ts` (`definirFases`), prompt do plano | pequeno |
| F4 | Fechamento enxuto: `documentar` sai do fechamento; `concluir_atividade` grava `para-documentar.md` e enfileira o documentador | `ferramentas-fechamento.ts`, `arquiteta.ts` | médio |
| F5 | Documentador de fundo (molde do historiador): sessão Sonnet, só `docs/.IA`, commit restrito, linha na Frequência | `ponte/documentador.mjs` (novo), `ponte-arquiteta.mjs`, web | médio |
| F6 | QA re-prova só os critérios reprovados na rodada 2 (recebe a lista e a OS/dados da rodada 1 — `dados_criados` já existe) | prompt da QA, `entregar_veredito_qa` | pequeno |
| F7 | Ferramenta de leitura só para a QA (`ler_tela_no_codigo`: grep/ler/listar dentro de `src/` dos repositórios, nunca `.env`, `environment/`, `acessos`) — decidido em 30/10 | `arquiteta.ts`, `papeis.ts`, lab | pequeno |

F1 é a mudança de ordem; F2–F3 cortam fases; F4–F5 tiram a documentação do caminho; F6–F7 baixam o custo da QA.

## 6. Riscos e o que fica como está

- **Review antes da QA perde a prova de tela como insumo.** Aceitável: o revisor julga código contra a SPEC e o
  diff; a tela é da QA. O fechamento ainda cruza os dois (veredito da QA + achados do review) antes do merge.
- **Correção depois da QA volta a exigir republicação.** Sim, e é um cartão (plano) — e a regra "o que está no ar"
  (BG) garante que ninguém conclui sem republicar.
- **Commit de documentação sem gate.** Só `.IA` (conhecimento dos agentes), só por guarda de caminho, só nos
  projetos com autonomia (regras por projeto, G.22). A base da verdade continua passando pelo merge com o ok do Jean.
- **Gates continuam três** (SPEC, plano, merge): são as decisões do Jean, e custaram 6 min na quinta atividade. O
  que custa é o cartão de ambiente, não o gate.
