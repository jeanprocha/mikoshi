# Referência `rein-exec-spec-de-passagem`

A prova da SPEC DE PASSAGEM (`src/main/agentes/passagem-da-spec.ts`): um `/exec-spec rein` com uma SPEC pronta no padrão
(`docs/PADRAO-SPEC-E-PLAN.md`) que a plataforma lê sem a PO e leva direto ao cartão do ok. O pedido é sintético e nunca será feito de
verdade: o glossário e o arquivo `docs/glossario-do-cliente.md` não existem na Ctrle7Api.

- `pedido.md` — o texto como o Jean o cola na web: títulos como linha solta, sem `#` nem `-` (a cópia de uma tela renderizada, que é a forma
  de 16 das 28 atividades `/exec-spec` do backlog da REIN). Tem `tipo: desenvolvimento` e `porte: medio` no Ambiente DE PROPÓSITO: o conteúdo é só
  documentação, mas o perfil de documentação dispensa a PO, e aí não haveria passagem a provar.
- `inicio.json` — o ponto de partida, o mesmo de `rein-teste-observacao-do-cliente` (copiado: o mundo termina na mesma data).

## O que esperar numa rodada até o cartão da SPEC
- No `sessao.jsonl`: um evento `spec-de-passagem` com `resultado: 'gravada'` e `ferramenta-inicio` de `iniciar_atividade`, `escrever_spec` e
  `aprovar_spec` com `modelo: 'plataforma (SPEC de passagem, sem modelo)'`. Nenhum evento `sessao` do papel `po` e nenhum `uso` antes do cartão.
- O cartão `gate-spec` abre com a linha "A SPEC veio pronta do Jean (/exec-spec) e foi lida pela plataforma, sem a PO reescrever", com 4 critérios
  todos de código (o documento não traz Experiência, então nenhum vai à QA) e a decisão do Jean marcada "Do Jean, na SPEC (não reabrir)".
- Custo da PO: zero (a rodada para no cartão: `--ate spec`).
- A passagem vem DESLIGADA por padrão. Para esta rodada, ligue antes: `touch ~/mikoshi-ponte/spec-de-passagem.ligada` (ou `MIKOSHI_SPEC_DE_PASSAGEM=1`). Sem isso, ou com `spec-de-passagem.desligada`, a mesma rodada abre a PO, que regrava a SPEC.

## Como rodar (no modo teste, até o cartão da SPEC)
`npm run teste -- iniciar --projeto rein --referencia rein-exec-spec-de-passagem --ate spec`
