# G30 — Modo teste: rodar a atividade de referência sem o Jean, medir e comparar

Pedido do Jean (28/10, enquanto a atividade de teste da REIN rodava): "quero um modo teste; já temos a atividade
que vamos usar como referência; quero rodar esse teste sem eu ter que aprovar manualmente, considerando que eu
sempre vou aprovar ou clicar no recomendado; com isso comparamos a qualidade do que foi gerado; ao fim, em vez de
pedir merge, roda `npm run medir` e documenta. E a capacidade de testar cada fluxo individualmente: só a SPEC, só
o desenvolvimento, só a QA, só a documentação."

Este documento é o desenho. As decisões abertas estão na §8; nada aqui está implementado.

## 1. O que o modo teste entrega

1. **Uma rodada inteira sem clique:** a atividade de referência (`docs/G29-ATIVIDADE-DE-TESTE-REIN.md`) nasce
   marcada como teste; todo cartão é respondido por um dublê do Jean (aprova, escolhe a recomendada); no gate do
   merge a plataforma NÃO faz merge: mede (`npm run medir`), grava a medição na pasta da atividade e numa régua
   comparável entre rodadas, guarda as branches como referência e fecha a atividade.
2. **Qualidade comparável:** cada rodada sai com três leituras — a mecânica (`medir` contra um `gabarito.json`),
   a de juízo (o juiz de trajetória, que já existe, com a rubrica do gabarito textual) e a de código (diff contra
   a rodada anterior de referência).
3. **Testes por fluxo:** uma rodada pode começar de uma etapa (plano aprovado, execução fechada, QA aprovada) a
   partir de um instantâneo gravado por uma rodada anterior, e parar numa etapa (`ate`). É o que permite "só a QA".

## 2. O que já existe e é reaproveitado

| Peça | Onde | O que faz hoje |
| --- | --- | --- |
| Dublê do Jean | `scripts/simular-agentes.mjs --modo automatico` | responde gates e perguntas sozinho na simulação LOCAL (sem modelo); regras: gate aprovado, pergunta com opções → a recomendada ou a primeira |
| A perna pelo estado em disco | `ponte/ponte-arquiteta.mjs` `decidirPerna` | qualquer pasta de atividade num estado é um ponto de partida: a ponte não sabe "de onde veio" |
| Medição | `scripts/medir-atividade.mjs` (`npm run medir`, `--json`, `--contra`) | pernas, tempo modelo × ferramenta, esperas pelo Jean, fases, contexto, recusas, QA, conferência com o `atividade.json` |
| Juiz de trajetória | `ponte/juiz.mjs` | uma chamada Sonnet no `processo-fim`, rubrica fixa, sobre a trajetória inteira; nunca conduz |
| Placar determinístico | `scripts/validar-fluxo.mjs` (G.25) | conferências secas sobre o JSONL |
| A referência | `docs/G29-ATIVIDADE-DE-TESTE-REIN.md` | pedido (§1), gabarito por agente (§3), metas (§4), parada no gate do merge (§5) |
| Cartões | `.pergunta.json` / `.resposta.json` em `~/mikoshi-ponte/sessoes/` | `gate-spec` (com `spec.perguntas` e `respostas`), `gate-plano`, `gate-merge`, `gate-conclusao`, `pergunta` (com opções e `recomendacao`), comando no ambiente ("Executar") |

## 3. A marca de teste

`atividade.json` ganha:

```json
"teste": {
  "referencia": "rein-pendencia-na-os",
  "desde": "inicio" | "spec-aprovada" | "plano-aprovado" | "execucao-fechada" | "qa-aprovada",
  "ate": "spec" | "plano" | "execucao" | "qa" | "fechamento" | "merge",
  "ritmoDoDubleMs": 20000,
  "rodada": 3
}
```

Nasce de dois jeitos: pela web ("Abrir como teste" na tela do pedido, escolhendo referência, `desde` e `ate`) ou pelo
CLI `npm run teste -- iniciar --projeto rein --referencia rein-pendencia-na-os [--desde ...] [--ate ...]`, que
grava o pedido do gabarito em `~/mikoshi-ponte/sessoes/arq-rein.pedido.json` como a web faz. A marca é visível:
selo **TESTE · rodada N** na ficha e na Frequência, e o slug ganha o sufixo `-teste-N`.

**Guarda dura:** com `teste` presente, `aprovar_merge`/o merge da plataforma recusam sempre, mesmo que alguém
responda "aprovado" no cartão. Teste nunca mergeia.

## 4. O dublê do Jean (na ponte, não num processo à parte)

Dentro de `perguntar()` da ponte, quando a atividade tem `teste`: a pergunta é gravada como sempre (a web mostra o
cartão, a Frequência mostra o gate), espera-se `ritmoDoDubleMs` e a própria ponte grava a `.resposta.json`. Sem
cron, sem watcher, sem corrida com o vigia. Regras, por tipo:

| Cartão | Resposta do dublê |
| --- | --- |
| `gate-spec` | aprovado; `respostas` = `recomendacao` de cada pergunta (sem recomendação: a primeira opção) |
| `gate-plano` | aprovado |
| `pergunta` com opções | a `recomendada`; sem recomendada, a primeira; se a primeira é "Parar aqui" numa cadeia de achados, a segunda (o teste quer ver o fluxo seguir) |
| `pergunta` sem opções | "Siga com a sua recomendação; se não tem uma, escolha o caminho mais simples e registre em `decisoes`." |
| comando no ambiente ("Executar") | aprova se é leitura ou se o alvo é o `teste05`/preview; nega qualquer outro, com o motivo |
| `gate-conclusao` | aprovado |
| `gate-merge` | **devolvido** com texto fixo ("rodada de teste: sem merge") e a ponte entra no fim da §5 |

Toda resposta do dublê sai no JSONL como `resposta` com `respondidoPor: "duble"`. O `medir` passa a separar
"esperas pelo Jean" (zero numa rodada de teste) de "ritmo do dublê"; a web mostra "respondido pelo dublê" no
cartão.

Se `ate` é a etapa atual (ex.: `ate: "spec"` e o cartão é `gate-spec`), o dublê não responde: a ponte vai direto
para o fim da §5 com o gate ainda aberto, e o cartão fica para o Jean ler.

## 5. O fim: medir, registrar, guardar

No gate do merge (ou na etapa `ate`), a ponte, não a Arquiteta:

1. roda `medir --json` sobre a pasta da atividade e grava `MEDICAO.md` e `medicao.json` nela;
2. confere o `gabarito.json` da referência (§6) e grava o placar no `MEDICAO.md`;
3. grava o instantâneo da etapa (§7) em `~/regua/<referencia>/rodada-N/<etapa>/`;
4. marca a atividade `concluida` com `merge: "nao-feito-teste"`, mantendo as branches no remoto como
   `mikoshi/ref/<referencia>/rodada-N` (tag por repositório com o sha), em vez de apagar;
5. acrescenta uma linha em `~/regua/<referencia>/REGUA.md` (data, rodada, commit da plataforma, minutos sem
   espera, custo, condução %, cartões, observações, tentativas, placar do gabarito, veredito do juiz);
6. o juiz de trajetória roda no `processo-fim`, como hoje, e o veredito dele entra no `MEDICAO.md`.

"Documenta" aqui é isto: a medição fica na atividade e na régua; a web ganha uma página **Régua** que lista as rodadas
lado a lado (é o `--contra` em tela). O que vira texto na base de conhecimento continua manual (PENDENCIAS-V2).

## 6. Qualidade: as três leituras

1. **Mecânica, `gabarito.json`** ao lado do pedido da referência (`docs/referencias/rein-pendencia-na-os/`):
   critérios esperados (quantidade, `provaPor` por id), fases (quantidade, repositórios, grupos paralelos), padrões
   que têm de aparecer (ex.: `conferir:telas` na fase do Web), chamadas obrigatórias (`procurar_consumidores`,
   `documentar`, `conferir_correcao` quando há correção), tetos (observações por momento, cartões, tentativas,
   recusas). O `medir --gabarito` imprime ✓/✗ por item e um placar.
2. **Juízo, o juiz com o gabarito textual:** a rubrica fixa do `juiz.mjs` ganha a §3 do doc da referência como
   "o esperado" e devolve nota por agente (PO, Arquiteta, techlead, QA, fechamento) com o motivo. Sonnet, uma
   chamada, no fim.
3. **Código, diff contra a rodada anterior:** `git diff mikoshi/ref/<ref>/rodada-(N-1)..rodada-N` por
   repositório, só informativo no `MEDICAO.md` (arquivos tocados, linhas). Não há "certo": é para o Jean olhar
   quando o placar mudar.

## 7. Testes por fluxo: instantâneos e etapas

A ponte decide a perna pelo estado em disco, então "testar só a QA" é: restaurar a pasta de uma atividade no estado
`qa` (fases ok, `entregar_para_qa` feito) e as branches com o código daquela rodada, e lançar a ponte com
`ate: "qa"`. O instantâneo de uma etapa é a pasta da atividade naquele momento mais o sha de cada repositório.

| Fluxo | `desde` | `ate` | O que precisa | Viável? |
| --- | --- | --- | --- | --- |
| Só a SPEC (PO) | `inicio` | `spec` | nada além do pedido | **sim, trivial** (o dublê não responde o `gate-spec`; mede e fecha) |
| Só o plano (Arquiteta) | `spec-aprovada` | `plano` | instantâneo com `spec.json` aprovado | **sim** |
| Só a execução (techlead + devs) | `plano-aprovado` | `execucao` | instantâneo com `plano.json`; a branch base de cada repositório (o `aprovar_plano` cria; na restauração, `git branch <nova> <sha>`) | **sim** |
| Só a QA | `execucao-fechada` | `qa` | instantâneo após `entregar_para_qa` + branches com o código + preview/teste05 | **sim, com cuidado** (dados do teste05 mudam entre rodadas; a 990010 precisa continuar existindo) |
| Só o fechamento (review, `conferir_correcao`, pendências) | `qa-aprovada` | `merge` | instantâneo após o veredito + branches | **sim** |
| Só a documentação | — | — | `documentar` vive dentro do fechamento; isolá-lo exigiria um fechamento sem review | **não como etapa própria**: testa-se pelo fechamento, e o gabarito confere o `documentar` |

Restaurar = `npm run teste -- etapa --referencia X --rodada N --desde qa-aprovada`: copia o instantâneo para
`~/atividades/<slug>-teste-M/` (slug novo, `teste.rodada` novo), cria as branches a partir dos shas, grava o
`pedido.json` e lança a ponte (como o vigia lança). A Arquiteta/techlead/QA da etapa nascem frescos (sessão nova,
prompt inline): é o caminho de reserva que já existe, e é honesto — numa etapa isolada não há sessão anterior.

**A primeira referência:** a rodada de hoje (28/10) não gravou instantâneos. Dá para reconstruir à mão os de
`spec-aprovada` e `plano-aprovado` a partir da pasta final (os arquivos têm hora; basta tirar o que veio depois) e
os de `execucao-fechada`/`qa-aprovada` a partir dos shas das branches (o `atividade.json` guarda os marcos). A
partir da primeira rodada em modo teste, os instantâneos saem sozinhos.

## 8. Decisões para o Jean

1. **Onde a medição fica:** pasta da atividade + `~/regua/` + página Régua na web (recomendo), ou também um
   arquivo em `docs/` do repositório mikoshi a cada rodada (vira ruído no git).
2. **O fim da rodada:** devolver no gate do merge e fechar como `concluida` sem merge, guardando as branches como
   tag de referência (recomendo: é o que permite o diff entre rodadas e o `desde`), ou cancelar e apagar.
3. **Comandos no ambiente:** o dublê aprova só leitura e o `teste05`/preview (recomendo); qualquer escrita fora
   disso é negada e aparece no placar como "pediu comando fora do teste".
4. **Ritmo do dublê:** 20 s por cartão (a Frequência mostra o gate e a resposta; o `medir` desconta).
5. **A primeira referência:** reconstruo os instantâneos da rodada de hoje à mão (recomendo, para já ter `desde`),
   ou a próxima rodada completa gera e só a partir dela existem etapas.
6. **Nome da etapa `execucao`:** parar em `entregar_para_qa` (recomendo) ou depois da triagem, se houver.

## 9. Ordem de execução sugerida

1. **Onda 1 — a rodada inteira sem clique:** marca `teste`, dublê na ponte, fim sem merge com `medir` +
   `MEDICAO.md` + régua, guarda dura do merge, `respondidoPor` no `medir` e na web, selo TESTE, `gabarito.json`
   da referência e `medir --gabarito`. Prova: uma rodada da referência na REIN sem nenhum clique.
2. **Onda 2 — etapas:** instantâneos por marco, `npm run teste -- etapa`, restauração das branches, `ate`.
   Prova: "só a QA" e "só o fechamento" a partir da rodada da onda 1.
3. **Onda 3 — qualidade:** juiz com o gabarito textual, diff entre rodadas, página Régua na web com as rodadas
   lado a lado.

Custo por rodada inteira: o da atividade de referência (hoje: ~1 h sem esperas e US$ 15-20). Por isso as etapas
existem: a QA sozinha custa minutos.

## 10. O que muda em código (mapa)

- `src/main/atividades.ts`: campo `teste`; `concluida` com `merge: "nao-feito-teste"`; marcos por etapa.
- `src/main/arquiteta.ts`: guarda do merge em teste; `aprovar_merge` devolve sempre.
- `ponte/ponte-arquiteta.mjs`: dublê em `perguntar()`; fim da rodada (medir, instantâneo, tag, régua); `ate`.
- `scripts/medir-atividade.mjs`: `respondidoPor`, `--gabarito`, placar — **feito em 28/10** (placar da rodada 0: 40 de 57).
- `scripts/medir-atividade.mjs`, qualidade: `--juiz` (seção 11), `--diff-contra <pasta da outra rodada>` (seção 12, leitura 3 do §6) e `linhaDaRegua`/`cabecalhoDaRegua` (a linha do `REGUA.md`, para a ponte) — **feito em 28/10**; a seção do gabarito continua sendo a 10.
- `scripts/teste-regua.mjs` (novo): `iniciar`, `etapa`, `listar`, `comparar`; copiado para a VPS com a ponte.
- `ponte/juiz.mjs`: rubrica com o gabarito textual — **feito em 28/10** (§6, leitura 2: com `teste.referencia` e um `gabarito.md`, o prompt traz "O ESPERADO desta referência" (teto de 12 mil caracteres) e o juiz devolve nota por agente, ids não cumpridos e resumo; grava `JUIZ.md` e `juiz.json` na atividade e na pasta da régua; testado com `queryFn` falso, `npm run test:juiz`).
- `docs/referencias/rein-pendencia-na-os/{pedido.md,gabarito.json,README.md}`: a referência em forma de dados — **feito em 28/10**.
- mikoshi-web: "Abrir como teste", selo TESTE, "respondido pelo dublê", página Régua.
