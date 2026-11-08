# Referência `rein-vendedores-pela-api-v1`

O item 2.4 do checklist "tudo pela api/v1" da REIN, em forma de dados para o modo teste (`docs/G30-MODO-TESTE.md`). Ele foi
criado em 08/11 porque a `rein-pendencia-na-os` deixou de medir: a homologação e o teste05 já rodam a pendência na OS, e na
rodada 4 a Arquiteta viu a tela pronta e planejou só uma verificação.

Esta não tem esse problema enquanto o 2.4 não for feito de verdade. Quando for, ela também deixa de medir.

- `pedido.md` — o texto que a rodada envia como pedido.
- `inicio.json` — os commits do ponto de partida (`desde: inicio`).
- `gabarito.json` — as conferências mecânicas de `npm run medir -- --gabarito`, adaptadas da `rein-pendencia-na-os`: um
  repositório só (Ctrle7Api), sem grupo paralelo nem documentação, até 45 min e US$ 10.

O pedido manda provar pelo preview e não publicar na homologação: a rodada não muda nada vivo. O preview da Api ainda
roda a fonte DEMO e não chama o Ctrl-e, então os critérios "a lista do Ctrl-e no preview" não se provam lá. Decisão do
Jean (08/11): o preview passa a rodar a fonte ctrle (`PREVIEW_FONTE=ctrle` no `preview.json` da ficha), o que é uma
atividade da REIN. Até lá, a QA tem de sair com `nao-provado` nesses critérios: a prova no teste05 é recusada, porque ele
roda o código publicado (rodada 1).

Gabarito v3 (depois da rodada 1): o ARQ-4b aceita 1 fase (a troca; a porta se prova no planejamento).

Gabarito v2 (depois da rodada 0): o TL-1b espera techlead em sessão nova (não há fork desde 04/11); o ARQ-4c aceita a
Api e o Web, porque o Web pode mudar com o ok do Jean; o FEC-1 saiu, porque o plano passa do teto de contexto e o
fechamento nasce novo.

As rodadas (medições, instantâneos, régua) vivem na VPS, em `~/regua/rein-vendedores-pela-api-v1/`.
