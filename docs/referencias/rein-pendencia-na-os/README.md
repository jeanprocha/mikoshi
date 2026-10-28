# Referência `rein-pendencia-na-os`

A atividade de teste da REIN (`docs/G29-ATIVIDADE-DE-TESTE-REIN.md`), em forma de dados para o modo teste
(`docs/G30-MODO-TESTE.md`):

- `pedido.md` — o texto que a rodada envia como pedido (o mesmo da §1 do doc).
- `gabarito.json` — as conferências mecânicas que `npm run medir -- --gabarito` aplica ao relatório da rodada
  (ids PO/ARQ/TL/QA/FEC/GERAL batem com a §3 e a §4 do doc).

As rodadas (medições, instantâneos, régua) NÃO ficam no repositório: vivem na VPS, em `~/regua/rein-pendencia-na-os/`
(decisão do Jean, 28/10).
