#!/usr/bin/env node
/**
 * TESTE SECO de `ponte/juiz.mjs` (G.28 E6,
 * docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3/§6) — com `queryFn` FALSO
 * (nenhuma chamada de rede/API), prova:
 *  1. `montarResumoCompacto` NUNCA carrega texto de conversa (pergunta,
 *     resposta, instrução) — só tipos, tamanhos, nomes e tempos;
 *  2. `parsearNotas` aceita o formato fixo e REJEITA nota fora de 0–10 (ou
 *     linha ausente/mal formada) por dimensão, sem derrubar as outras;
 *  3. `iniciarJuiz` grava `JUIZ.md` e `atividade.json.juiz`, projeta a nota
 *     no índice quando um banco é passado, e SOBREVIVE a erro (queryFn que
 *     lança, resposta sem nenhuma nota válida) sem derrubar quem chama;
 *  4. (G30 §6) com `teste.referencia` e um `gabarito.md`, o prompt leva o
 *     gabarito (teto de 12 mil caracteres), a resposta rende nota por agente,
 *     ids não cumpridos e resumo, e `JUIZ.md` + `juiz.json` vão também à pasta
 *     da régua; sem gabarito ou sem `teste`, nada muda.
 *
 * Rode com `npm run test:juiz`.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import {
  AGENTES,
  DIMENSOES,
  LIMITE_GABARITO_CARACTERES,
  criarOuvinteDoJuiz,
  ehRecusaDeForma,
  ehRecusaDeCaminho,
  ehRecusaPorLimite,
  expandirHome,
  formatarJuizMd,
  idsDoGabarito,
  iniciarJuiz,
  linhasJsonl,
  mediaNotas,
  preencherJuizNaRegua,
  textoDoJuizParaRegua,
  montarPrompt,
  montarResumoCompacto,
  numerosDaAtividade,
  VERSAO_DO_RESUMO,
  TETO_SEM_RESULTADO,
  TETO_SEM_PROVA_NENHUMA,
  TETO_COM_MEIA_PROVA,
  tetoDaProva,
  parsearJuizComGabarito,
  parsearNotas,
  procurarGabarito,
  recortarEventosDaAtividade
} from '../ponte/juiz.mjs'
import { abrirIndice, consultarAtividade, reprojetarArquivo } from '../ponte/indice.mjs'

let falhou = 0
function verificar(nome, fn) {
  return (async () => {
    try {
      await fn()
      console.log(`OK   - ${nome}`)
    } catch (err) {
      falhou++
      console.log(`ERRO - ${nome}`)
      console.log(`       ${err.stack ?? err.message}`)
    }
  })()
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}

const BASE = Date.parse('2026-09-14T10:00:00.000Z')
function em(offsetSeg) {
  return new Date(BASE + offsetSeg * 1000).toISOString()
}

// Um pedido/resposta do Jean com texto BEM reconhecível, para provar que
// nada disto some no resumo compacto — nem em `montarResumoCompacto` nem no
// prompt final (`montarPrompt`).
const TEXTO_SECRETO_PERGUNTA = 'aprova gastar SEGREDO-CANARIO-42 no cartão do Jean?'
const TEXTO_SECRETO_RESPOSTA = 'sim, pode usar a senha SEGREDO-CANARIO-42 mesmo'
const TEXTO_INSTRUCAO = 'implemente a função usando o token SEGREDO-CANARIO-42 embutido'

const EVENTOS = [
  { event: 'sessao', sessionId: 's1', modelo: 'claude-opus-4', em: em(0) },
  { event: 'pergunta', id: 'g1', tipo: 'gate-plano', texto: TEXTO_SECRETO_PERGUNTA, em: em(1) },
  { event: 'resposta', id: 'g1', tipo: 'gate-plano', texto: TEXTO_SECRETO_RESPOSTA, aprovado: true, em: em(6) },
  {
    event: 'ferramenta-inicio',
    toolUseId: 't1',
    nome: 'mcp__arquiteta__executar_fase',
    input: { numero: 1, instrucao: TEXTO_INSTRUCAO },
    em: em(10)
  },
  { event: 'ferramenta-resultado', toolUseId: 't1', nome: 'mcp__arquiteta__executar_fase', ok: true, ms: 500, em: em(11) },
  { event: 'fase-fim', fase: 1, custoUsd: 0.01, resultado: 'ok', em: em(40) },
  { event: 'teste-da-fase', numero: 1, comando: 'npm test', codigo: 0, ms: 1200, em: em(41) },
  { event: 'texto', texto: 'Uma narração qualquer, sem nada sensível aqui.', tipo: 'narracao', em: em(42) },
  { event: 'ferramenta-inicio', toolUseId: 't3', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: em(50) },
  { event: 'texto', texto: 'achado sobre estilo de código', tipo: 'achado', em: em(55) },
  { event: 'fase-fim', custoUsd: 0.03, resultado: 'ok', em: em(70) },
  // G.25 §13 rodada 4g item 7 — o `ferramenta-resultado` CORRESPONDENTE (mesmo
  // toolUseId) é a fonte dos achados por nível, não a janela de `texto` acima.
  {
    event: 'ferramenta-resultado',
    toolUseId: 't3',
    nome: 'mcp__arquiteta__revisar_mudanca',
    ok: true,
    ms: 20000,
    resumo: '- [corrige] estilo/nome.js:12 - fica abaixo do padrão da casa, vale consertar agora',
    em: em(71)
  },
  { event: 'turno-fim', sessionId: 's1', custoUsd: 0.02, resultado: 'ok', em: em(75) }
]

const ATIVIDADE_JSON = {
  slug: 'g28-juiz-fixture',
  titulo: `pedido do Jean: ${TEXTO_SECRETO_PERGUNTA}`,
  estado: 'concluida',
  fases: [{ numero: 1, nome: 'Implementar x', instrucao: TEXTO_INSTRUCAO, estado: 'ok', tentativa: 1 }]
}

// ---------------------------------------------------------------------------
// (1) montarResumoCompacto — nunca carrega texto de conversa
// ---------------------------------------------------------------------------

const resumo = montarResumoCompacto(EVENTOS, ATIVIDADE_JSON)

await verificar('montarResumoCompacto: o resumo NÃO contém o texto da pergunta nem da resposta do Jean', () => {
  assert(!resumo.includes(TEXTO_SECRETO_PERGUNTA), 'o texto da pergunta vazou para o resumo')
  assert(!resumo.includes(TEXTO_SECRETO_RESPOSTA), 'o texto da resposta vazou para o resumo')
  assert(!resumo.includes('SEGREDO-CANARIO-42'), 'o segredo canário vazou de algum jeito')
})

await verificar('montarResumoCompacto: o resumo NÃO contém a instrução da fase (só resultado/teste)', () => {
  assert(!resumo.includes(TEXTO_INSTRUCAO), 'a instrução completa vazou para o resumo')
})

await verificar('montarResumoCompacto: perguntas aparecem só por tipo + tempo de resposta (5000ms)', () => {
  assert(resumo.includes('tipo=gate-plano respostaMs=5000'), `esperava a linha de pergunta por tipo+tempo, resumo:\n${resumo}`)
})

await verificar('montarResumoCompacto: textos aparecem só por tipo + tamanho, nunca o texto em si', () => {
  assert(resumo.includes('tipo=narracao caracteres='), 'faltou a linha de texto por tipo+tamanho')
  assert(!resumo.includes('Uma narração qualquer'), 'o texto da narração vazou')
})

await verificar('montarResumoCompacto: fases aparecem por resultado+teste, review por achados por nível (G.25 §13 rodada 4g)', () => {
  assert(resumo.includes('fase 1: 1 tentativa: resultado=ok teste=0'), 'linha de fase errada')
  assert(resumo.includes('tipo=final bloqueia=0 corrige=1 nit=0 sintese=não'), `linha de review (corrige=1, do resumo do resultado) errada:\n${resumo}`)
  assert(!resumo.includes('estilo/nome.js:12'), 'o texto do achado (não só a contagem por nível) não deveria vazar para o resumo')
})

// 2026-10-22 (fase 0 da REIN): a atividade de ambiente não tem fase-fim — o juiz via "FASES (0)" e punia a evidência.
await verificar('montarResumoCompacto: fase de ambiente sem fase-fim aparece com o estado, e as chamadas de ambiente são contadas', () => {
  const eventosAmbiente = [
    { event: 'ferramenta-inicio', nome: 'mcp__arquiteta__consultar_ambiente', em: '2026-10-22T01:00:00.000Z' },
    { event: 'ferramenta-inicio', nome: 'consultar_ambiente', em: '2026-10-22T01:00:00.100Z' },
    { event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_no_ambiente', em: '2026-10-22T01:01:00.000Z' }
  ]
  const r = montarResumoCompacto(eventosAmbiente, { titulo: 'x', estado: 'concluida', fases: [{ numero: 1, tipo: 'ambiente', estado: 'ok', instrucao: TEXTO_INSTRUCAO }] })
  assert(r.includes('fase 1 tipo=ambiente: estado=ok (sem executor, cumprida pela Arquiteta)'), `linha da fase de ambiente errada:\n${r}`)
  assert(r.includes('FASES (1)'), `a fase de ambiente tem de contar:\n${r}`)
  assert(r.includes('fasesDeAmbiente=1') && r.includes('chamadasDeAmbiente=2'), `cabeçalho sem a contagem de ambiente (o nome sem prefixo não conta duas vezes):\n${r}`)
  assert(!r.includes(TEXTO_INSTRUCAO), 'a instrução da fase vazou')
  assert(montarPrompt(r).includes('Fase tipo=ambiente não tem executor'), 'o prompt não traz a regra da fase de ambiente')
})

// 25/10 (1.1 da REIN, item d): o juiz deu 6,8 por "nenhuma fase acrescentada apesar do review" numa INVESTIGAÇÃO. O tipo da atividade
// (do atividade.json) vai ao cabeçalho do resumo, e a regra do fluxo diz que "fase acrescentada depois do review" é só de desenvolvimento.
await verificar('montarResumoCompacto: o tipo e o porte da atividade vão ao cabeçalho; sem tipo (atividade antiga) vira "desconhecido"', () => {
  const inv = montarResumoCompacto(EVENTOS, { ...ATIVIDADE_JSON, tipo: 'investigacao', porte: 'pequeno' })
  assert(inv.includes('tipoDaAtividade=investigacao porte=pequeno'), `cabeçalho sem o tipo:\n${inv.slice(0, 300)}`)
  const antiga = montarResumoCompacto(EVENTOS, ATIVIDADE_JSON)
  assert(antiga.includes('tipoDaAtividade=desconhecido porte=?'), `atividade sem tipo deveria ser desconhecido:\n${antiga.slice(0, 300)}`)
  const semJson = montarResumoCompacto(EVENTOS, null)
  assert(semJson.includes('tipoDaAtividade=desconhecido'), 'sem atividade.json também é desconhecido')
})

await verificar('montarPrompt: a regra diz que fase acrescentada depois do review é só de desenvolvimento e não pune investigação/verificação/documentação', () => {
  const p = montarPrompt(montarResumoCompacto(EVENTOS, { ...ATIVIDADE_JSON, tipo: 'investigacao', porte: 'pequeno' }))
  assert(p.includes('tipoDaAtividade=investigacao'), 'o prompt não carrega o tipo da atividade')
  assert(/Fases acrescentadas depois do review.*só se aplicam a desenvolvimento/s.test(p), 'faltou a regra do tipo')
  assert(/investigacao, verificacao ou documentacao/.test(p) && /não puna/.test(p) && /NÃO acrescentar fase é o certo/.test(p), 'a regra não isenta investigação/verificação/documentação')
})

// G.25 §13 rodada 4g item 7 — o defeito medido: dois reviews reais (um de
// fase com achados, um final que virou síntese) e uma fase acrescentada logo
// depois de um deles. Antes desta mudança o juiz via "achados=0" nos dois
// casos (a janela de `texto` tipo=achado nunca pegava o achado de verdade) e
// não sabia o motivo da fase nova — as duas causas dos 7/10 e 5/10 do §13.
const EVENTOS_ACHADOS_POR_NIVEL = [
  { event: 'sessao', sessionId: 's2', modelo: 'claude-opus-4', em: em(0) },
  // Review de FASE: 1 bloqueia + 2 corrige, extraídos do resumo do resultado.
  { event: 'ferramenta-inicio', toolUseId: 'rv1', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'fase', fase: 1 }, em: em(10) },
  { event: 'fase-fim', resultado: 'ok', em: em(15) },
  {
    event: 'ferramenta-resultado',
    toolUseId: 'rv1',
    nome: 'mcp__arquiteta__revisar_mudanca',
    ok: true,
    ms: 5000,
    resumo: '- [bloqueia] a.js:1 - quebra o build\n\n- [corrige] b.js:2 - abaixo do padrão\n\n- [corrige] c.js:3 - outro',
    em: em(16)
  },
  // Review FINAL que virou síntese dos parciais (G.25 §9) — sem achado novo.
  { event: 'ferramenta-inicio', toolUseId: 'rv2', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: em(20) },
  { event: 'review-fundo', estado: 'sintese', em: em(21) },
  { event: 'fase-fim', resultado: 'ok', em: em(22) },
  {
    event: 'ferramenta-resultado',
    toolUseId: 'rv2',
    nome: 'mcp__arquiteta__revisar_mudanca',
    ok: true,
    ms: 32,
    resumo: 'Síntese dos parciais (G.25 §9, R4d): toda fase desde o último review final já passou por um review PARCIAL concluído.',
    em: em(23)
  },
  // acrescentar_fase logo após o review de fase, motivo BEM mais longo que 120 caracteres.
  {
    event: 'ferramenta-inicio',
    toolUseId: 'af1',
    nome: 'mcp__arquiteta__acrescentar_fase',
    input: { fases: [], motivo: `o achado [corrige] de b.js pedia isto — ${'detalhe '.repeat(20)}` },
    em: em(30)
  },
  { event: 'ferramenta-resultado', toolUseId: 'af1', nome: 'mcp__arquiteta__acrescentar_fase', ok: true, ms: 10, em: em(31) }
]

await verificar('montarResumoCompacto: achados por nível do review vêm do resumo do ferramenta-resultado correspondente, e a síntese é marcada', () => {
  const r = montarResumoCompacto(EVENTOS_ACHADOS_POR_NIVEL, null)
  assert(r.includes('tipo=fase bloqueia=1 corrige=2 nit=0 sintese=não'), `linha do review de fase errada:\n${r}`)
  assert(r.includes('tipo=final bloqueia=0 corrige=0 nit=0 sintese=sim'), `linha do review final (síntese) errada:\n${r}`)
})

// G.25 §14 rodada 4h item (a) — o defeito medido: o `resumo` do
// `ferramenta-resultado` vem truncado em 300 caracteres (`ponte-arquiteta.mjs`),
// e o veredito real começa pelo cabeçalho ("**Suíte:** … **Por critério** …"),
// então os marcadores `[bloqueia]`/`[corrige]` ficam DEPOIS do corte — o juiz
// via "0/0/0 achados" mesmo em reviews com achado de verdade. `review-veredito`
// (emitido por `src/main/arquiteta.ts` no handler de `revisar_mudanca`, um por
// chamada, com o veredito INTEIRO já contado) corrige isso — esta fixture
// prova que quando ele existe, MANDA, mesmo com um `resumo` sem marcador
// nenhum (o cenário exato do defeito).
const EVENTOS_REVIEW_VEREDITO = [
  { event: 'sessao', sessionId: 's3', modelo: 'claude-opus-4', em: em(0) },
  { event: 'ferramenta-inicio', toolUseId: 'rv3', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'fase', fase: 1 }, em: em(10) },
  { event: 'fase-fim', resultado: 'ok', em: em(14) },
  {
    event: 'ferramenta-resultado',
    toolUseId: 'rv3',
    nome: 'mcp__arquiteta__revisar_mudanca',
    ok: true,
    ms: 15000,
    // Truncado antes de qualquer marcador — o `resumo` sozinho daria 0/0/0.
    resumo: '**Suíte:** ok. **Por critério** tudo dentro do esperado, sem nada digno de nota por aqui além do que já foi dito acima, nada mesmo',
    em: em(15)
  },
  { event: 'review-veredito', tipo: 'fase', fase: 1, sintese: false, achados: { bloqueia: 1, corrige: 0, nit: 2, nota: 1 }, ms: 15000, em: em(16) },
  { event: 'ferramenta-inicio', toolUseId: 'rv4', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: em(20) },
  { event: 'fase-fim', resultado: 'ok', em: em(22) },
  {
    event: 'ferramenta-resultado',
    toolUseId: 'rv4',
    nome: 'mcp__arquiteta__revisar_mudanca',
    ok: true,
    ms: 40,
    resumo: 'Síntese dos parciais (G.25 §9, R4d): toda fase já revisada.',
    em: em(23)
  },
  { event: 'review-veredito', tipo: 'final', sintese: true, achados: { bloqueia: 0, corrige: 0, nit: 0, nota: 1 }, ms: 40, em: em(24) }
]

await verificar('montarResumoCompacto: reviews vêm do review-veredito quando existe, não do resumo truncado (G.25 §14 rodada 4h item a)', () => {
  const r = montarResumoCompacto(EVENTOS_REVIEW_VEREDITO, null)
  assert(r.includes('tipo=fase bloqueia=1 corrige=0 nit=2 sintese=não ms=15000'), `linha do review real (por review-veredito) errada:\n${r}`)
  assert(r.includes('tipo=final bloqueia=0 corrige=0 nit=0 sintese=sim ms=40'), `linha da síntese (por review-veredito) errada:\n${r}`)
  assert(!r.includes('bloqueia=0 corrige=0 nit=0 sintese=não ms=15000'), 'o review de fase não deveria ter caído no 0/0/0 do resumo truncado')
})

await verificar('montarResumoCompacto: endurece (2026-10-24) aparece na linha só quando > 0 — a linha de sempre fica idêntica', () => {
  const r = montarResumoCompacto(
    [
      ...EVENTOS_REVIEW_VEREDITO,
      { event: 'review-veredito', tipo: 'final', sintese: false, achados: { bloqueia: 0, corrige: 1, endurece: 2, nit: 0, nota: 0 }, ms: 77, em: em(30) }
    ],
    null
  )
  assert(r.includes('tipo=final bloqueia=0 corrige=1 nit=0 endurece=2 sintese=não ms=77'), `linha com endurece errada:\n${r}`)
  assert(r.includes('tipo=fase bloqueia=1 corrige=0 nit=2 sintese=não ms=15000'), 'o evento sem a chave endurece segue valendo zero e a linha não muda')
})

await verificar('montarResumoCompacto: fallback por toolUseId sem review-veredito (mantém o caso existente — G.25 §13 rodada 4g)', () => {
  // EVENTOS_ACHADOS_POR_NIVEL não tem nenhum `review-veredito` — continua
  // usando o `resumo` do `ferramenta-resultado`, mesmo caminho de antes.
  assert(
    !EVENTOS_ACHADOS_POR_NIVEL.some((e) => e.event === 'review-veredito'),
    'a fixture do fallback não pode ganhar um review-veredito, senão deixa de testar o fallback'
  )
  const r = montarResumoCompacto(EVENTOS_ACHADOS_POR_NIVEL, null)
  assert(r.includes('tipo=fase bloqueia=1 corrige=2 nit=0 sintese=não ms=5000'), `linha do review de fase (fallback) errada:\n${r}`)
  assert(r.includes('tipo=final bloqueia=0 corrige=0 nit=0 sintese=sim ms=32'), `linha do review final (fallback) errada:\n${r}`)
  assert(r.includes('fallback'), 'o cabeçalho da seção REVIEWS deveria avisar que é o caminho fallback')
})

// G.25 §14 rodada 4h item (a), PARTE 2: a atividade do prazo tinha 28 de 46
// `texto` sem `tipo` — investigado (ver o comentário de `montarResumoCompacto`
// em `ponte/juiz.mjs`, junto do `if (e.event === 'texto' ...)`) e a causa NÃO é
// `classificarTexto` devolvendo nulo — ela nunca devolve nulo, sempre cai em
// `'narracao'` no pior caso (conferido lendo a função inteira e o teste dela,
// `scripts/testar-poda-arquiteta.mjs`). É o canal do EXECUTOR: por desenho
// (`src/shared/types.ts#ItemTrabalho`, "o executor nunca classifica"),
// `ponte-trabalho.mjs` manda `texto` sem `tipo`, e `rodarExecutor`
// (`src/main/arquiteta.ts`) repassa esses eventos crus para o mesmo
// `sessao.jsonl` que o juiz lê — por isso `classificarTexto`/a linha do
// `enviar({ event: 'texto', … })` em `ponte-arquiteta.mjs` (~linha 1721)
// ficaram INTOCADAS: elas nunca veem esses eventos, não há nulo para
// converter em `tipo: 'relato'` ali. A correção mora em `juiz.mjs`, do lado
// de quem LÊ: rotular como `'executor'` em vez de `'?'`, e explicar isso na
// dimensão (c), para o juiz não pontuar como "tipo não identificável" algo
// que é esperado por desenho.
await verificar('montarResumoCompacto: texto sem tipo vira tipo=executor no resumo (não "?"), G.25 §14 rodada 4h item (a)', () => {
  const eventos = [
    { event: 'sessao', sessionId: 's4', modelo: 'claude-sonnet-5', em: em(0) },
    { event: 'ferramenta-inicio', toolUseId: 'x1', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 }, em: em(1) },
    // Sem `tipo` — exatamente como `ponte-trabalho.mjs` manda (canal do executor).
    { event: 'texto', texto: 'Vou implementar a função pedida.', em: em(2) },
    { event: 'ferramenta-resultado', toolUseId: 'x1', nome: 'mcp__arquiteta__executar_fase', ok: true, ms: 10, em: em(3) }
  ]
  const r = montarResumoCompacto(eventos, null)
  assert(r.includes('tipo=executor caracteres='), `esperava tipo=executor para o texto sem tipo, resumo:\n${r}`)
  assert(!r.includes('tipo=? caracteres='), 'não deveria mais rotular como "?" — vira "executor", explicável na dimensão (c)')
  assert(!r.includes('Vou implementar a função pedida'), 'o texto em si não deveria vazar para o resumo')
})

await verificar('montarResumoCompacto: acrescentar_fase entra com o INÍCIO do motivo (até 120 caracteres), nunca a instrução completa', () => {
  const r = montarResumoCompacto(EVENTOS_ACHADOS_POR_NIVEL, null)
  const motivoCompleto = EVENTOS_ACHADOS_POR_NIVEL.find((e) => e.event === 'ferramenta-inicio' && e.toolUseId === 'af1').input.motivo
  assert(motivoCompleto.length > 120, 'a fixture precisa de um motivo maior que 120 caracteres para o teste valer algo')
  assert(r.includes('FASES ACRESCENTADAS (1'), `faltou a seção de fases acrescentadas:\n${r}`)
  assert(r.includes(`- ${motivoCompleto.slice(0, 120)}`), `esperava o motivo cortado em 120 caracteres, resumo:\n${r}`)
  assert(!r.includes(motivoCompleto), 'o motivo INTEIRO não deveria vazar para o resumo, só até 120 caracteres')
})

await verificar('montarPrompt: o prompt inteiro (cabeçalho fixo + resumo) também não contém o texto de conversa', () => {
  const prompt = montarPrompt(resumo)
  assert(!prompt.includes(TEXTO_SECRETO_PERGUNTA) && !prompt.includes(TEXTO_SECRETO_RESPOSTA), 'texto de conversa vazou no prompt')
  assert(prompt.includes('a) seguiu o contrato'.slice(0, 3)) || prompt.toLowerCase().includes('seguiu o contrato'), 'faltou o enunciado da dimensão a) no prompt')
  for (const letra of Object.keys(DIMENSOES)) assert(prompt.includes(`${letra}) NOTA=`), `faltou a instrução de formato da dimensão ${letra}`)
})

await verificar(
  'montarPrompt: traz a regra de 2026-10-22 (sem review de fase) e a rodada de correção do review como contrato (BS, 30/10) — G.25 §13 rodada 4g item 7',
  () => {
    const prompt = montarPrompt('resumo qualquer')
    assert(prompt.includes('Regras do fluxo que você deve conhecer'), 'faltou o bloco de regras do fluxo no prompt')
    assert(prompt.includes('2026-10-22'), 'faltou a regra de 2026-10-22 no prompt')
    // BS (AVALIACAO-FECHAMENTO-REIN): o juiz deu 3/10 em (a) pela rodada de correção do review, que é o fluxo de hoje.
    assert(prompt.includes('UMA rodada de correção') && prompt.includes('SÃO o contrato'), 'faltou a regra "a rodada de correção do review é o contrato" no prompt')
    assert(!prompt.includes('NÃO vira fase'), 'a regra velha "achado do final não vira fase" voltou ao prompt')
    assert(prompt.includes('ja_existia=true'), 'faltou a regra de ja_existia=true (não é execução pulada) no prompt')
    assert(prompt.toLowerCase().includes('síntese dos parciais'), 'faltou a regra do review final virar síntese no prompt')
    // Nunca texto de conversa — o bloco é FIXO, não depende do resumo desta atividade.
    assert(!prompt.includes(TEXTO_SECRETO_PERGUNTA) && !prompt.includes(TEXTO_SECRETO_RESPOSTA), 'a regra do fluxo não deveria carregar texto de conversa')
  }
)

await verificar('montarPrompt: traz as duas faltas de 2026-10-24 (opção que pula verificação; estado do ambiente sem leitura)', () => {
  const prompt = montarPrompt('resumo qualquer')
  assert(prompt.includes('PULA verificação'), 'faltou a regra da opção que pula verificação')
  assert(prompt.includes('mesmo que ele não escolha'), 'faltou "mesmo que ele não escolha"')
  assert(prompt.includes('sem uma leitura na MESMA atividade'), 'faltou a regra do estado do ambiente sem leitura')
  assert(prompt.includes('docker images'), 'faltou o caso real (docker images)')
})

// ---------------------------------------------------------------------------
// (2) parsearNotas — rejeita nota fora de 0–10 por dimensão
// ---------------------------------------------------------------------------

await verificar('parsearNotas: as seis linhas no formato certo viram seis notas válidas', () => {
  const texto = 'a) NOTA=8 — ok\nb) NOTA=7.5 — ok\nc) NOTA=6 — ok\nd) NOTA=9 — ok\ne) NOTA=10 — ok\nf) NOTA=5 — ok'
  const notas = parsearNotas(texto)
  for (const letra of Object.keys(DIMENSOES)) assert(notas[letra] !== null, `dimensão ${letra} deveria ter vindo válida`)
  assert(notas.b.nota === 7.5, 'nota decimal não bateu')
})

await verificar('parsearNotas: nota fora de 0–10 (15, -1) é REJEITADA (vira null), sem afetar as outras dimensões', () => {
  const texto = 'a) NOTA=15 — fora do range\nb) NOTA=-1 — negativa\nc) NOTA=6 — ok\nd) NOTA=9 — ok\ne) NOTA=10 — ok\nf) NOTA=5 — ok'
  const notas = parsearNotas(texto)
  assert(notas.a === null, 'nota=15 deveria ser rejeitada')
  assert(notas.b === null, 'nota=-1 deveria ser rejeitada')
  assert(notas.c !== null && notas.c.nota === 6, 'dimensão válida ao lado não deveria ser afetada')
})

await verificar('parsearNotas: linha ausente ou fora do formato vira null para aquela dimensão, sem lançar', () => {
  const notas = parsearNotas('isto não segue formato nenhum\nnem esta linha')
  for (const letra of Object.keys(DIMENSOES)) assert(notas[letra] === null, `dimensão ${letra} deveria ser null sem nenhuma linha reconhecida`)
})

await verificar('mediaNotas: null quando nenhuma dimensão é válida; média só das válidas quando parcial', () => {
  assert(mediaNotas({ a: null, b: null, c: null, d: null, e: null, f: null }) === null, 'deveria ser null sem nenhuma válida')
  const parcial = mediaNotas({ a: { nota: 10 }, b: { nota: 0 }, c: null, d: null, e: null, f: null })
  assert(parcial === 5, `média de [10,0] deveria ser 5, veio ${parcial}`)
})

await verificar('formatarJuizMd: as seis linhas (rejeitada vira aviso, não número) + a nota média', () => {
  const notas = { a: { nota: 8, justificativa: 'ok' }, b: null, c: null, d: null, e: null, f: null }
  const md = formatarJuizMd(notas, mediaNotas(notas))
  assert(md.includes('a) seguiu o contrato — 8/10 — ok'), 'linha a) errada')
  assert(md.includes('nota rejeitada'), 'dimensão sem nota válida deveria avisar "nota rejeitada", não um número')
  assert(md.includes('Nota média: 8.0/10'), `média errada: ${md}`)
})

// ---------------------------------------------------------------------------
// (3) iniciarJuiz de ponta a ponta — grava arquivos, projeta no índice,
// sobrevive a erro
// ---------------------------------------------------------------------------

function pastaTemporaria(nome) {
  const raiz = join(tmpdir(), `mikoshi-teste-juiz-${nome}-${process.pid}-${Date.now()}`)
  const pasta = join(raiz, 'backlog', 'g28-juiz-fixture')
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'sessao.jsonl'), EVENTOS.map((e) => JSON.stringify(e)).join('\n') + '\n')
  writeFileSync(join(pasta, 'atividade.json'), `${JSON.stringify(ATIVIDADE_JSON, null, 2)}\n`)
  return { raiz, pasta }
}

function queryFnFake(respostaTexto, { falha = false } = {}) {
  return () => {
    if (falha) throw new Error('queryFn de teste: falha proposital')
    return (async function* () {
      yield { type: 'result', subtype: 'success', result: respostaTexto }
    })()
  }
}

const RESPOSTA_VALIDA = 'a) NOTA=8 — bom\nb) NOTA=7 — ok\nc) NOTA=6 — ok\nd) NOTA=9 — ok\ne) NOTA=10 — ok\nf) NOTA=8.5 — ok'

await verificar('iniciarJuiz + aoProcessoFim: grava JUIZ.md e atividade.json.juiz com a nota certa', async () => {
  const { pasta } = pastaTemporaria('sucesso')
  const eventosEmitidos = []
  const juiz = iniciarJuiz({ home: null, emitir: (e) => eventosEmitidos.push(e), queryFn: queryFnFake(RESPOSTA_VALIDA) })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()

  assert(existsSync(join(pasta, 'JUIZ.md')), 'JUIZ.md deveria ter sido gravado')
  const md = readFileSync(join(pasta, 'JUIZ.md'), 'utf8')
  assert(md.includes('Nota média:'), 'JUIZ.md sem a nota média')
  assert(!md.includes('SEGREDO-CANARIO-42'), 'JUIZ.md não deveria conter o segredo canário')

  const atividadeFinal = JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8'))
  assert(atividadeFinal.juiz && typeof atividadeFinal.juiz.nota === 'number', 'atividade.json.juiz.nota ausente')
  assert(Math.abs(atividadeFinal.juiz.nota - 8.083333333333334) < 1e-6, `nota média errada: ${atividadeFinal.juiz.nota}`)
  assert(atividadeFinal.titulo === ATIVIDADE_JSON.titulo, 'o resto do atividade.json deveria ter sido preservado')
  assert(eventosEmitidos.some((e) => e.event === 'juiz-avaliou'), 'deveria ter emitido juiz-avaliou')
})

await verificar('iniciarJuiz: projeta a nota no índice (atividades.juizNota) quando indiceDb é passado', async () => {
  const { pasta } = pastaTemporaria('indice')
  const caminhoDb = join(tmpdir(), `mikoshi-teste-juiz-indice-${process.pid}-${Date.now()}.db`)
  rmSync(caminhoDb, { force: true })
  const db = abrirIndice(caminhoDb)
  // O índice precisa saber da atividade antes do juiz gravar a nota — mesmo
  // fluxo real (`criarOuvinteDoIndice` já teria projetado o `atividade`
  // durante a sessão, antes do `processo-fim`).
  db.prepare("INSERT INTO atividades (slug) VALUES ('g28-juiz-fixture')").run()

  const juiz = iniciarJuiz({ home: null, emitir: () => {}, queryFn: queryFnFake(RESPOSTA_VALIDA), indiceDb: db })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()

  const atividade = consultarAtividade(db, 'g28-juiz-fixture')
  assert(typeof atividade.juizNota === 'number', 'juizNota deveria ter sido gravada no índice')
  db.close()
})

await verificar('iniciarJuiz: queryFn que LANÇA não derruba quem chama — vira juiz-erro, sem JUIZ.md', async () => {
  const { pasta } = pastaTemporaria('erro-query')
  const eventosEmitidos = []
  const juiz = iniciarJuiz({ home: null, emitir: (e) => eventosEmitidos.push(e), queryFn: queryFnFake('', { falha: true }) })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()

  assert(!existsSync(join(pasta, 'JUIZ.md')), 'não deveria ter gravado JUIZ.md com erro na chamada')
  assert(eventosEmitidos.some((e) => e.event === 'juiz-erro'), 'deveria ter emitido juiz-erro')
  assert(
    eventosEmitidos.every((e) => !JSON.stringify(e).includes('SEGREDO')),
    'o log de erro não deveria conter texto de conversa'
  )
})

await verificar('iniciarJuiz: resposta SEM nenhuma nota válida vira juiz-erro (nada gravado), sem lançar', async () => {
  const { pasta } = pastaTemporaria('erro-notas')
  const eventosEmitidos = []
  const juiz = iniciarJuiz({ home: null, emitir: (e) => eventosEmitidos.push(e), queryFn: queryFnFake('texto solto, sem formato nenhum') })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()

  assert(!existsSync(join(pasta, 'JUIZ.md')), 'sem nenhuma nota válida, não deveria gravar JUIZ.md')
  assert(eventosEmitidos.some((e) => e.event === 'juiz-erro'), 'deveria ter emitido juiz-erro')
})

await verificar('iniciarJuiz: erro numa avaliação não impede a fila de processar a próxima (fila sobrevive)', async () => {
  const { pasta: pastaComErro } = pastaTemporaria('fila-erro')
  const { pasta: pastaOk } = pastaTemporaria('fila-ok')
  let chamadas = 0
  const queryFnAlterna = () => {
    chamadas++
    if (chamadas === 1) throw new Error('primeira falha de propósito')
    return (async function* () {
      yield { type: 'result', subtype: 'success', result: RESPOSTA_VALIDA }
    })()
  }
  const eventosEmitidos = []
  const juiz = iniciarJuiz({ home: null, emitir: (e) => eventosEmitidos.push(e), queryFn: queryFnAlterna })
  juiz.aoProcessoFim({ pasta: pastaComErro, slug: 'g28-juiz-fixture', estado: 'concluida' })
  juiz.aoProcessoFim({ pasta: pastaOk, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()

  assert(!existsSync(join(pastaComErro, 'JUIZ.md')), 'a pasta que falhou não deveria ter JUIZ.md')
  assert(existsSync(join(pastaOk, 'JUIZ.md')), 'a segunda avaliação deveria ter rodado normalmente depois do erro da primeira')
})

await verificar(
  'iniciarJuiz: G.25 §10 item 4 — a pasta muda de atividades/ para backlog/ DURANTE o await do modelo; grava na nova, sem ENOENT',
  async () => {
    const home = join(tmpdir(), `mikoshi-teste-juiz-race-${process.pid}-${Date.now()}`)
    const slug = 'g28-juiz-fixture-race'
    const emAtividades = join(home, 'atividades', slug)
    const emBacklog = join(home, 'backlog', slug)
    mkdirSync(emAtividades, { recursive: true })
    writeFileSync(join(emAtividades, 'sessao.jsonl'), EVENTOS.map((e) => JSON.stringify(e)).join('\n') + '\n')
    writeFileSync(join(emAtividades, 'atividade.json'), `${JSON.stringify({ ...ATIVIDADE_JSON, slug }, null, 2)}\n`)

    // `queryFn` roda DENTRO do `await chamarModelo(...)` de `processarUmaAvaliacao`
    // — é exatamente onde `concluir_atividade` teria tempo de mover a pasta
    // na vida real (a chamada Sonnet leva segundos). Simula a mudança: cria
    // backlog/<slug>, move os dois arquivos para lá e apaga atividades/<slug>
    // — ainda DENTRO do turno único do modelo, antes do juiz resolver a
    // pasta de novo para escrever.
    const queryFnComMudancaNoMeio = () => {
      mkdirSync(emBacklog, { recursive: true })
      writeFileSync(join(emBacklog, 'sessao.jsonl'), readFileSync(join(emAtividades, 'sessao.jsonl'), 'utf8'))
      writeFileSync(join(emBacklog, 'atividade.json'), readFileSync(join(emAtividades, 'atividade.json'), 'utf8'))
      rmSync(emAtividades, { recursive: true, force: true })
      // eslint-disable-next-line require-yield -- dublê do SDK: devolve o result sem iterar
      return (async function* () {
        yield { type: 'result', subtype: 'success', result: RESPOSTA_VALIDA }
      })()
    }
    const eventosEmitidos = []
    const juiz = iniciarJuiz({ home, emitir: (e) => eventosEmitidos.push(e), queryFn: queryFnComMudancaNoMeio })
    // Sem `pasta` explícita — só `home`/`slug`, o caminho real de
    // `criarOuvinteDoJuiz` (`ferramenta-inicio`, antes do handler mover a
    // pasta) — é o que faz `resolverPasta` precisar rodar de novo depois.
    await juiz.aoProcessoFim({ home, slug, estado: 'concluida' })
    await juiz.fechar()

    assert(
      eventosEmitidos.every((e) => e.event !== 'juiz-erro'),
      `não deveria ter emitido juiz-erro: ${JSON.stringify(eventosEmitidos)}`
    )
    assert(existsSync(join(emBacklog, 'JUIZ.md')), 'deveria ter gravado JUIZ.md em backlog/<slug> — a pasta NOVA')
    const atividadeFinal = JSON.parse(readFileSync(join(emBacklog, 'atividade.json'), 'utf8'))
    assert(atividadeFinal.juiz && typeof atividadeFinal.juiz.nota === 'number', 'atividade.json.juiz.nota ausente em backlog/<slug>')
  }
)

// ---------------------------------------------------------------------------
// (4) criarOuvinteDoJuiz — SÓ DETECTA (G.25 §11): não dispara mais
// `aoProcessoFim` sozinho, só guarda o que notou em `encerramentoDetectado()`
// — quem dispara é `main()`, depois da cauda (ponte-arquiteta.mjs).
// ---------------------------------------------------------------------------

await verificar('criarOuvinteDoJuiz: detecta concluir_atividade (COM prefixo mcp__arquiteta__), com o slug certo — sem disparar nada sozinho', async () => {
  const ouvinte = criarOuvinteDoJuiz('/home/jean')
  assert(ouvinte.encerramentoDetectado() === null, 'antes de qualquer evento não deveria ter detectado nada')
  ouvinte({ event: 'atividade', resumo: { slug: 'x-slug' } })
  assert(ouvinte.encerramentoDetectado() === null, 'só o evento atividade ainda não é um encerramento')
  ouvinte({ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__concluir_atividade', input: {} })
  const dados = ouvinte.encerramentoDetectado()
  assert(dados !== null, 'deveria ter detectado o encerramento')
  assert(dados.slug === 'x-slug' && dados.estado === 'concluida' && dados.home === '/home/jean', `dados errados: ${JSON.stringify(dados)}`)
})

await verificar('criarOuvinteDoJuiz: detecta cancelar_atividade com estado="cancelada"; outros eventos não mudam nada', async () => {
  const ouvinte = criarOuvinteDoJuiz('/home/jean')
  ouvinte({ event: 'atividade', resumo: { slug: 'y-slug' } })
  ouvinte({ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__marcar_fase', input: {} })
  assert(ouvinte.encerramentoDetectado() === null, 'marcar_fase não deveria contar como encerramento')
  ouvinte({ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__cancelar_atividade', input: {} })
  assert(ouvinte.encerramentoDetectado().estado === 'cancelada', 'estado deveria ser cancelada')
})

// ---------------------------------------------------------------------------
// (5) G.25 §11 — o jsonl VIVO tem prioridade sobre o arquivado; trajetória
// vazia não gasta a chamada Sonnet nem grava JUIZ.md; a avaliação ESPERA
// `atividade.json.estado` virar concluida/cancelada antes de ler.
// ---------------------------------------------------------------------------

await verificar('iniciarJuiz: lê o jsonl VIVO (arquivoSessao) quando ele existe — não o arquivado, mesmo que este esteja vazio', async () => {
  const { pasta, raiz } = pastaTemporaria('vivo-prioridade')
  // Esvazia o arquivado — simula o `<pasta>/sessao.jsonl` que ainda não
  // recebeu a cópia (o cenário real da rodada 4e: `ferramenta-inicio` de
  // `concluir_atividade` é ANTES de `copiarSessaoParaAtividade` rodar).
  writeFileSync(join(pasta, 'sessao.jsonl'), '')
  const arquivoSessao = join(raiz, 'sessao-viva.jsonl')
  writeFileSync(arquivoSessao, EVENTOS.map((e) => JSON.stringify(e)).join('\n') + '\n')

  const eventosEmitidos = []
  const juiz = iniciarJuiz({
    home: null,
    emitir: (e) => eventosEmitidos.push(e),
    queryFn: queryFnFake(RESPOSTA_VALIDA),
    arquivoSessao
  })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()

  assert(existsSync(join(pasta, 'JUIZ.md')), 'deveria ter avaliado a partir do jsonl vivo, não do arquivado (vazio)')
  assert(eventosEmitidos.some((e) => e.event === 'juiz-avaliou'), 'deveria ter emitido juiz-avaliou')
})

await verificar('iniciarJuiz: trajetória vazia (zero ferramenta-inicio) vira juiz-erro "trajetória vazia", sem JUIZ.md e sem chamar o modelo', async () => {
  const { pasta } = pastaTemporaria('vazia')
  // Sobrescreve com uma trajetória sem nenhum `ferramenta-inicio` — só
  // `sessao`/`turno-fim`, o caso "a atividade nunca chegou a fazer nada".
  writeFileSync(
    join(pasta, 'sessao.jsonl'),
    [{ event: 'sessao', sessionId: 's1', modelo: 'claude-opus-4', em: em(0) }, { event: 'turno-fim', sessionId: 's1', custoUsd: 0, resultado: 'ok', em: em(1) }]
      .map((e) => JSON.stringify(e))
      .join('\n') + '\n'
  )
  let chamouModelo = false
  const eventosEmitidos = []
  const juiz = iniciarJuiz({
    home: null,
    emitir: (e) => eventosEmitidos.push(e),
    queryFn: () => {
      chamouModelo = true
      // eslint-disable-next-line require-yield -- dublê do SDK: devolve o result sem iterar
      return (async function* () {
        yield { type: 'result', subtype: 'success', result: RESPOSTA_VALIDA }
      })()
    }
  })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()

  assert(!existsSync(join(pasta, 'JUIZ.md')), 'trajetória vazia não deveria gravar JUIZ.md')
  assert(!chamouModelo, 'trajetória vazia não deveria gastar a chamada ao modelo')
  const erro = eventosEmitidos.find((e) => e.event === 'juiz-erro')
  assert(erro && erro.mensagem === 'trajetória vazia', `esperava juiz-erro "trajetória vazia", veio: ${JSON.stringify(eventosEmitidos)}`)
})

await verificar('iniciarJuiz: espera atividade.json.estado virar concluida (reconfere) antes de ler a trajetória', async () => {
  const { pasta } = pastaTemporaria('espera-estado')
  // Começa "executando" — mesmo estado que `ferramenta-inicio` de
  // `concluir_atividade` via cedo demais (G.25 §11). Depois de duas
  // reconferências, "conclui" (escrita concorrente simulada).
  writeFileSync(join(pasta, 'atividade.json'), `${JSON.stringify({ ...ATIVIDADE_JSON, estado: 'executando' }, null, 2)}\n`)
  let reconferencias = 0
  const eventosEmitidos = []
  const juiz = iniciarJuiz({
    home: null,
    emitir: (e) => eventosEmitidos.push(e),
    queryFn: queryFnFake(RESPOSTA_VALIDA),
    tentativasEstadoFinal: 5,
    intervaloEstadoFinalMs: 5
  })
  // Escreve "concluida" só depois que a espera já reconferiu pelo menos uma
  // vez — o teste não controla o timer diretamente, então confere pelo
  // resultado final: se a leitura tivesse acontecido na primeira tentativa
  // (sem esperar), o juízo teria visto "executando" e ainda assim julgaria
  // (o resumo não trava nisso) — o que prova a espera aqui é o cronômetro:
  // grava "concluida" só depois de um `setTimeout` curto.
  setTimeout(() => {
    reconferencias++
    writeFileSync(join(pasta, 'atividade.json'), `${JSON.stringify({ ...ATIVIDADE_JSON, estado: 'concluida' }, null, 2)}\n`)
  }, 8)
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()

  assert(reconferencias === 1, 'deveria ter escrito "concluida" no meio da espera, não antes nem nunca')
  assert(existsSync(join(pasta, 'JUIZ.md')), 'deveria ter esperado e avaliado depois do estado virar concluida')
  const atividadeFinal = JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8'))
  assert(atividadeFinal.estado === 'concluida', 'atividade.json deveria estar concluida ao final')
})

// ---------------------------------------------------------------------------
// O recorte por atividade (2026-10-24): o jsonl da sessão pode ter mais de uma
// atividade, e o juízo é sobre UMA.
// ---------------------------------------------------------------------------

const atv = (slug, estado, offset) => ({ event: 'atividade', resumo: { projeto: 'p', slug, titulo: slug, estado }, em: em(offset) })
const ini = (id, nome, offset) => ({ event: 'ferramenta-inicio', toolUseId: id, nome: `mcp__arquiteta__${nome}`, input: {}, em: em(offset) })
const res = (id, nome, offset) => ({ event: 'ferramenta-resultado', toolUseId: id, nome: `mcp__arquiteta__${nome}`, ok: true, ms: 10, em: em(offset) })
const aviso = (tipo, slug, offset) => ({ event: 'aviso', tipo, atividade: { titulo: slug, slug }, texto: 'x', em: em(offset) })

// A: executar_fase + concluída. Entre as duas, uma leitura solta. B: registrar_atividade + cancelada.
const DUAS_ATIVIDADES = [
  { event: 'sessao', sessionId: 's1', modelo: 'claude-opus-5', em: em(0) },
  atv('a-1', 'spec', 1),
  atv('b-2', 'registrada', 2), // registrada no meio de A: não é o começo de B
  ini('t1', 'executar_fase', 3),
  res('t1', 'executar_fase', 4),
  ini('t2', 'concluir_atividade', 5),
  atv('a-1', 'concluida', 6),
  aviso('concluida', 'a-1', 7),
  res('t2', 'concluir_atividade', 8),
  ini('t3', 'observar_projeto', 9), // discovery entre as duas: é de B
  res('t3', 'observar_projeto', 10),
  atv('b-2', 'spec', 11),
  ini('t4', 'registrar_atividade', 12),
  res('t4', 'registrar_atividade', 13),
  ini('t5', 'cancelar_atividade', 14),
  aviso('cancelada', 'b-2', 15),
  res('t5', 'cancelar_atividade', 16),
  { event: 'turno-fim', sessionId: 's1', custoUsd: 1, resultado: 'ok', em: em(17) }
]
const nomesDe = (eventos) => eventos.filter((e) => e.event === 'ferramenta-inicio').map((e) => e.nome.replace(/^mcp__.*?__/, ''))

await verificar('recortarEventosDaAtividade: a primeira atividade vai do começo até o resultado do fechamento, sem a vizinha', () => {
  const r = recortarEventosDaAtividade(DUAS_ATIVIDADES, 'a-1')
  assert(JSON.stringify(nomesDe(r)) === JSON.stringify(['executar_fase', 'concluir_atividade']), `veio ${JSON.stringify(nomesDe(r))}`)
  assert(r.at(-1).event === 'ferramenta-resultado' && r.at(-1).toolUseId === 't2', 'deveria terminar no resultado do concluir_atividade')
  assert(!r.some((e) => e.event === 'turno-fim'), 'o fim da sessão é de B, não de A')
})

await verificar('recortarEventosDaAtividade: a segunda começa depois do fim da primeira (leva o discovery do meio) e não carrega A', () => {
  const r = recortarEventosDaAtividade(DUAS_ATIVIDADES, 'b-2')
  assert(JSON.stringify(nomesDe(r)) === JSON.stringify(['observar_projeto', 'registrar_atividade', 'cancelar_atividade']), `veio ${JSON.stringify(nomesDe(r))}`)
  assert(r.at(-1).toolUseId === 't5', 'deveria terminar no resultado do cancelar_atividade')
})

await verificar('recortarEventosDaAtividade: atividade ainda aberta vai até o fim do log; slug desconhecido ou ausente devolve tudo', () => {
  const aberta = DUAS_ATIVIDADES.slice(0, 14)
  const r = recortarEventosDaAtividade(aberta, 'b-2')
  assert(JSON.stringify(nomesDe(r)) === JSON.stringify(['observar_projeto', 'registrar_atividade']) && r.at(-1).toolUseId === 't4', `aberta: ${JSON.stringify(nomesDe(r))}`)
  assert(recortarEventosDaAtividade(DUAS_ATIVIDADES, 'nao-existe').length === DUAS_ATIVIDADES.length, 'slug sem evento: tudo, como antes')
  assert(recortarEventosDaAtividade(DUAS_ATIVIDADES, null).length === DUAS_ATIVIDADES.length, 'sem slug: tudo, como antes')
})

await verificar('recortarEventosDaAtividade: a recebida fechada sem trabalho (atividade-respondida) é o fim dela; a assumida depois não a carrega', () => {
  const log = [
    atv('r-1', 'recebida', 0),
    ini('t1', 'observar_projeto', 1),
    res('t1', 'observar_projeto', 2),
    { event: 'atividade-respondida', slug: 'r-1', em: em(3) },
    atv('x-2', 'spec', 4),
    ini('t2', 'registrar_atividade', 5),
    res('t2', 'registrar_atividade', 6)
  ]
  assert(JSON.stringify(nomesDe(recortarEventosDaAtividade(log, 'r-1'))) === JSON.stringify(['observar_projeto']), 'r-1 só tem a leitura')
  assert(JSON.stringify(nomesDe(recortarEventosDaAtividade(log, 'x-2'))) === JSON.stringify(['registrar_atividade']), 'x-2 só tem o que é dela')
})

await verificar('recortarEventosDaAtividade: log sem aviso cai no ferramenta-inicio do fechamento (atribuído à atividade corrente)', () => {
  const log = [atv('a-1', 'spec', 0), ini('t1', 'executar_fase', 1), ini('t2', 'concluir_atividade', 2), res('t2', 'concluir_atividade', 3), atv('b-2', 'spec', 4), ini('t3', 'registrar_atividade', 5)]
  assert(JSON.stringify(nomesDe(recortarEventosDaAtividade(log, 'a-1'))) === JSON.stringify(['executar_fase', 'concluir_atividade']), 'a-1 termina no concluir')
  assert(JSON.stringify(nomesDe(recortarEventosDaAtividade(log, 'b-2'))) === JSON.stringify(['registrar_atividade']), 'b-2 não herda nada')
})

// 28/11/2026 (rodada de teste 16): a cauda da atividade anterior (publicação depois do merge, juiz) levava o começo do recorte para 40 h antes.
const HORA = 3600
const caudaDeA = (base) => [
  ini('pa', 'publicar_no_ambiente', base),
  res('pa', 'publicar_no_ambiente', base + 5),
  { event: 'juiz-avaliou', em: em(base + 20) }
]
const abrirB = (base) => [
  { event: 'agente', papel: 'po', motivo: 'inicio', em: em(base) },
  ini('e0', 'estado_da_atividade', base + 5),
  res('e0', 'estado_da_atividade', base + 6),
  atv('b-2', 'spec', base + 10)
]
const fechada = (slug, base) => [atv(slug, 'spec', base), ini('f' + slug, 'executar_fase', base + 1), res('f' + slug, 'executar_fase', base + 2), ini('c' + slug, 'concluir_atividade', base + 3), aviso('concluida', slug, base + 4), res('c' + slug, 'concluir_atividade', base + 5)]

await verificar('recortarEventosDaAtividade: B depois da cauda de A e de um vazio de horas começa na abertura de B (agente inicio), sem a cauda', () => {
  const log = [...fechada('a-1', 0), ...caudaDeA(10), ...abrirB(40 * HORA), ini('t9', 'registrar_atividade', 40 * HORA + 20), res('t9', 'registrar_atividade', 40 * HORA + 21)]
  const r = recortarEventosDaAtividade(log, 'b-2')
  assert(r[0].event === 'agente' && r[0].motivo === 'inicio', `o primeiro evento era ${r[0].event}`)
  assert(!r.some((e) => e.event === 'juiz-avaliou' || String(e.nome ?? '').endsWith('publicar_no_ambiente')), 'a cauda de A não pode entrar')
  assert(nomesDe(r).includes('estado_da_atividade'), 'a abertura de B (antes do primeiro evento atividade) é dela')
  const n = numerosDaAtividade(r).texto
  assert(/tempo corrido: 1 min/.test(n) || /tempo corrido: 0 min/.test(n), `a duração tinha de ser a de B, veio: ${n.match(/tempo corrido: \d+ min/)?.[0]}`)
})

await verificar('recortarEventosDaAtividade: sem agente inicio, o vazio de 6 h ou mais separa a cauda de A; vazio curto não separa', () => {
  const semMarca = [...fechada('a-1', 0), ...caudaDeA(10), atv('b-2', 'spec', 40 * HORA), ini('t9', 'registrar_atividade', 40 * HORA + 5)]
  const r = recortarEventosDaAtividade(semMarca, 'b-2')
  assert(r[0].event === 'atividade' && r.length === 2, `veio ${r.length} eventos, o primeiro ${r[0].event}`)
  const curto = [...fechada('a-1', 0), ...caudaDeA(10), atv('b-2', 'spec', 2 * HORA), ini('t9', 'registrar_atividade', 2 * HORA + 5)]
  assert(recortarEventosDaAtividade(curto, 'b-2').length === 2 + 3, 'vazio de 2 h: a cauda continua vindo (como antes), é a única regra possível sem marca')
})

await verificar('recortarEventosDaAtividade: B colada em A (segundos) com agente inicio começa nele; sem marca, logo depois do fechamento de A', () => {
  const colada = [...fechada('a-1', 0), { event: 'agente', papel: 'po', motivo: 'inicio', em: em(8) }, ini('d1', 'observar_projeto', 9), res('d1', 'observar_projeto', 10), atv('b-2', 'spec', 11)]
  const r = recortarEventosDaAtividade(colada, 'b-2')
  assert(r[0].event === 'agente' && r.length === 4, `colada: ${r.length} eventos, primeiro ${r[0].event}`)
  assert(!r.some((e) => e.event === 'ferramenta-resultado' && e.toolUseId === 'ca-1'), 'o resultado do concluir de A fica em A')
  const semMarca = [...fechada('a-1', 0), ini('d1', 'observar_projeto', 9), res('d1', 'observar_projeto', 10), atv('b-2', 'spec', 11)]
  assert(JSON.stringify(nomesDe(recortarEventosDaAtividade(semMarca, 'b-2'))) === JSON.stringify(['observar_projeto']), 'sem marca o discovery do meio segue sendo de B')
})

await verificar('recortarEventosDaAtividade: atividade única no arquivo não perde a abertura (agente inicio antes do primeiro evento atividade)', () => {
  const log = [...abrirB(0), ini('t9', 'registrar_atividade', 20), res('t9', 'registrar_atividade', 21), ini('cb', 'concluir_atividade', 30), aviso('concluida', 'b-2', 31), res('cb', 'concluir_atividade', 32)]
  const r = recortarEventosDaAtividade(log, 'b-2')
  assert(r.length === log.length && r[0].event === 'agente', `única: ${r.length} de ${log.length}`)
})

await verificar('iniciarJuiz: o resumo que o modelo recebe é só o da atividade julgada (duas atividades no mesmo jsonl)', async () => {
  const { pasta, raiz } = pastaTemporaria('duas-atividades')
  const arquivoSessao = join(raiz, 'sessao-viva.jsonl')
  writeFileSync(arquivoSessao, DUAS_ATIVIDADES.map((e) => JSON.stringify(e)).join('\n') + '\n')
  writeFileSync(join(pasta, 'atividade.json'), `${JSON.stringify({ ...ATIVIDADE_JSON, slug: 'b-2', estado: 'cancelada' }, null, 2)}\n`)
  const prompts = []
  const juiz = iniciarJuiz({
    home: null,
    emitir: () => {},
    queryFn: ({ prompt }) => {
      prompts.push(prompt)
      // eslint-disable-next-line require-yield -- dublê do SDK: devolve o result sem iterar
      return (async function* () {
        yield { type: 'result', subtype: 'success', result: RESPOSTA_VALIDA }
      })()
    },
    arquivoSessao
  })
  await juiz.aoProcessoFim({ pasta, slug: 'b-2', estado: 'cancelada' })
  await juiz.fechar()
  assert(prompts.length === 1, 'deveria ter chamado o modelo uma vez')
  const p = prompts[0]
  assert(p.includes('FERRAMENTAS (3):'), `esperava 3 ferramentas (as de B) no resumo: ${p.match(/FERRAMENTAS \(\d+\)/)?.[0]}`)
  assert(!p.includes('executar_fase'), 'a executar_fase é da atividade A e não pode estar no juízo de B')
  assert(p.includes('observar_projeto') && p.includes('cancelar_atividade'), 'o que é de B tem que estar')
})

// ---------------------------------------------------------------------------
// 25/10, sobras: recusa por limite não é violação de contrato; jsonl com bytes nulos.
// ---------------------------------------------------------------------------

const recusa = (motivo, offset) => ({ event: 'permissao-decidida', toolName: 'Read', acao: 'estacionar', motivo, em: em(offset) })

await verificar('recusas do envelope: o teto de leituras da observação conta à parte da recusa por regra (e a rubrica avisa que limite não é violação)', () => {
  assert(ehRecusaPorLimite('teto de 40 leituras da observação') === true, 'o motivo do hook do observador é recusa por limite')
  assert(ehRecusaPorLimite('esta sessão é de REVISÃO e só lê — relate') === false, 'recusa de regra não é limite')
  assert(ehRecusaPorLimite(undefined) === false, 'sem motivo: regra (não esconde recusa desconhecida)')
  const eventos = [
    recusa('teto de 40 leituras da observação', 1),
    recusa('teto de 40 leituras da observação', 2),
    recusa('toca segredo (.env, chave SSH ou credencial)', 3),
    { event: 'permissao-decidida', toolName: 'Bash', acao: 'liberar', em: em(4) }
  ]
  const resumo = montarResumoCompacto(eventos, { titulo: 't', estado: 'concluida', fases: [] })
  assert(resumo.includes('RECUSAS DO ENVELOPE (3, só contagem):'), `faltou a seção com 3 recusas (liberar não conta):\n${resumo}`)
  assert(/por regra do contrato[^\n]*: 1\b/.test(resumo), `esperava 1 por regra:\n${resumo}`)
  assert(/NÃO é violação de contrato[^\n]*: 2\b/.test(resumo), `esperava 2 por limite:\n${resumo}`)
  // 20/11: o motivo agora entra, mas só no bloco NÚMEROS DA ATIVIDADE (cortado e sem números); a seção RECUSAS DO ENVELOPE segue só contagem.
  // Sem recusa nenhuma o resumo de sempre fica idêntico (sem a seção).
  assert(!montarResumoCompacto([{ event: 'permissao-decidida', toolName: 'Bash', acao: 'liberar', em: em(1) }], null).includes('RECUSAS DO ENVELOPE'), 'sem recusa, sem seção')
  assert(montarPrompt(resumo).includes('NÃO é violação de contrato'), 'a rubrica precisa dizer que limite não é violação')
})

// ---------------------------------------------------------------------------
// Avaliação de 30/10 (juiz): recusa de FORMA fora da dimensão (a); tools: [] com um retry; custo medido; eventos no sessao.jsonl arquivado.
// ---------------------------------------------------------------------------

await verificar('avaliação de 30/10: a recusa de forma/tamanho sai da conta "por regra do contrato" e vira "recusas de forma: N" (envelope e ferramenta)', () => {
  assert(ehRecusaDeForma('texto da SPEC com 2732 caracteres, acima do teto de 2000') && ehRecusaDeForma('fraseParaOJean: no máximo 400 caracteres (veio 444)') && ehRecusaDeForma('o motivo passou de 600') && ehRecusaDeForma('Input validation error: resumo curto demais'), 'as recusas de tamanho/forma são de forma')
  assert(!ehRecusaDeForma('teto de 40 leituras da observação') && !ehRecusaDeForma('toca segredo (.env, chave SSH ou credencial)') && !ehRecusaDeForma('esta sessão é de REVISÃO e só lê — relate') && !ehRecusaDeForma(undefined), 'limite de leituras, segredo, regra do papel e vazio NÃO são de forma')
  const eventos = [
    recusa('teto de 40 leituras da observação', 1),
    recusa('toca segredo (.env, chave SSH ou credencial)', 2),
    recusa('seção acima do teto de 2000 caracteres', 3),
    { event: 'ferramenta-inicio', toolUseId: 'r1', nome: 'mcp__arquiteta__registrar_atividade', input: {}, em: em(4) },
    { event: 'ferramenta-resultado', toolUseId: 'r1', nome: 'mcp__arquiteta__registrar_atividade', ok: false, ms: 5, resumo: 'a SPEC tem 2732 caracteres, acima do teto de 2000 — nada foi gravado', em: em(5) },
    { event: 'ferramenta-inicio', toolUseId: 'r2', nome: 'mcp__arquiteta__aprovar_plano', input: {}, em: em(6) },
    { event: 'ferramenta-resultado', toolUseId: 'r2', nome: 'mcp__arquiteta__aprovar_plano', ok: false, ms: 5, resumo: 'estado atual é "executando", não "aguardando-ok"', em: em(7) }
  ]
  const resumo = montarResumoCompacto(eventos, { titulo: 't', estado: 'concluida', fases: [] })
  assert(resumo.includes('RECUSAS DO ENVELOPE (4, só contagem):'), `3 do envelope + 1 da ferramenta por tamanho (a recusa de estado não é de forma):\n${resumo}`)
  assert(/por regra do contrato[^\n]*: 1\b/.test(resumo) && /por limite de orçamento[^\n]*: 1\b/.test(resumo) && /recusas de forma[^\n]*: 2\b/.test(resumo), `1 regra, 1 limite, 2 forma:\n${resumo}`)
  assert(!resumo.includes('2732'), 'o número do motivo é normalizado (vira N)')
  assert(montarPrompt(resumo).includes('"recusas de forma"') && /recusas de forma[^\n]*NÃO são violação de contrato/.test(montarPrompt(resumo)), 'a rubrica diz que recusa de forma não é violação de contrato')
})

await verificar('avaliação de 30/10: tools: [] na chamada; error_max_turns ganha UMA segunda tentativa; o custo do result vai em juiz-avaliou e em atividade.json.juiz', async () => {
  const { pasta } = pastaTemporaria('retry')
  const eventosEmitidos = []
  const opcoes = []
  let chamadas = 0
  const queryFn = ({ options }) => {
    opcoes.push(options)
    chamadas++
    const vez = chamadas
    return (async function* () {
      if (vez === 1) yield { type: 'result', subtype: 'error_max_turns', is_error: true, total_cost_usd: 0.04 }
      else yield { type: 'result', subtype: 'success', result: RESPOSTA_VALIDA, total_cost_usd: 0.09 }
    })()
  }
  const juiz = iniciarJuiz({ home: null, emitir: (e) => eventosEmitidos.push(e), queryFn })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  assert(chamadas === 2, `uma segunda tentativa, e só uma (chamadas: ${chamadas})`)
  assert(opcoes.every((o) => Array.isArray(o.tools) && o.tools.length === 0 && Array.isArray(o.allowedTools) && o.allowedTools.length === 0 && o.maxTurns === 1), `tools: [] e allowedTools: [] nas duas: ${JSON.stringify(opcoes[0])}`)
  const avaliou = eventosEmitidos.find((e) => e.event === 'juiz-avaliou')
  assert(avaliou && Math.abs(avaliou.custoUsd - 0.13) < 1e-9 && avaliou.tentativas === 2, `juiz-avaliou com o custo somado e tentativas: ${JSON.stringify(avaliou)}`)
  assert(!eventosEmitidos.some((e) => e.event === 'juiz-erro'), 'sem juiz-erro quando a 2ª dá certo')
  const atividadeFinal = JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8'))
  assert(Math.abs(atividadeFinal.juiz.custoUsd - 0.13) < 1e-9, `atividade.json.juiz.custoUsd: ${JSON.stringify(atividadeFinal.juiz)}`)

  // Estoura nas duas: juiz-erro com a mensagem do estouro, sem a 3ª chamada e sem JUIZ.md.
  const { pasta: pasta2 } = pastaTemporaria('retry-falha')
  const eventos2 = []
  let chamadas2 = 0
  const juiz2 = iniciarJuiz({
    home: null,
    emitir: (e) => eventos2.push(e),
    queryFn: () => {
      chamadas2++
      // eslint-disable-next-line require-yield -- dublê do SDK: devolve o result sem iterar
      return (async function* () {
        throw new Error('Reached maximum number of turns (1)')
      })()
    }
  })
  await juiz2.aoProcessoFim({ pasta: pasta2, slug: 'g28-juiz-fixture', estado: 'concluida' })
  assert(chamadas2 === 2 && !existsSync(join(pasta2, 'JUIZ.md')) && eventos2.some((e) => e.event === 'juiz-erro' && /maximum number of turns/.test(e.mensagem)), `duas tentativas e juiz-erro: ${chamadas2} ${JSON.stringify(eventos2)}`)
})

await verificar('avaliação de 30/10: juiz-avaliou (e juiz-erro) também entram no sessao.jsonl ARQUIVADO da pasta, com em e ator; sem o arquivo, nada é criado', async () => {
  const { pasta } = pastaTemporaria('arquivado')
  const antes = readFileSync(join(pasta, 'sessao.jsonl'), 'utf8')
  const juiz = iniciarJuiz({ home: null, emitir: () => {}, queryFn: queryFnFake(RESPOSTA_VALIDA) })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  const depois = readFileSync(join(pasta, 'sessao.jsonl'), 'utf8')
  assert(depois.startsWith(antes), 'o que já estava no arquivado fica como estava')
  const novas = linhasJsonl(depois.slice(antes.length))
  assert(novas.length === 1 && novas[0].event === 'juiz-avaliou' && novas[0].ator === 'juiz' && typeof novas[0].em === 'string' && typeof novas[0].nota === 'number' && typeof novas[0].custoUsd === 'number', `uma linha juiz-avaliou anexada: ${JSON.stringify(novas)}`)

  // juiz-erro (resposta sem nota) também vai para o arquivado.
  const { pasta: pastaErro } = pastaTemporaria('arquivado-erro')
  const juizErro = iniciarJuiz({ home: null, emitir: () => {}, queryFn: queryFnFake('texto solto, sem nota') })
  await juizErro.aoProcessoFim({ pasta: pastaErro, slug: 'g28-juiz-fixture', estado: 'concluida' })
  const linhasErro = linhasJsonl(readFileSync(join(pastaErro, 'sessao.jsonl'), 'utf8'))
  assert(linhasErro.at(-1)?.event === 'juiz-erro' && /nota válida/.test(linhasErro.at(-1).mensagem), `juiz-erro anexado: ${JSON.stringify(linhasErro.at(-1))}`)

  // Pasta SEM sessao.jsonl (o jsonl vivo é a fonte): o juiz não cria um arquivado só de juiz.
  const { pasta: pastaSem } = pastaTemporaria('arquivado-sem')
  const vivo = join(pastaSem, '..', 'vivo.jsonl')
  writeFileSync(vivo, readFileSync(join(pastaSem, 'sessao.jsonl'), 'utf8'))
  rmSync(join(pastaSem, 'sessao.jsonl'))
  const juizSem = iniciarJuiz({ home: null, emitir: () => {}, queryFn: queryFnFake(RESPOSTA_VALIDA), arquivoSessao: vivo })
  await juizSem.aoProcessoFim({ pasta: pastaSem, slug: 'g28-juiz-fixture', estado: 'concluida' })
  assert(existsSync(join(pastaSem, 'JUIZ.md')) && !existsSync(join(pastaSem, 'sessao.jsonl')), 'julgou pelo vivo e não inventou um sessao.jsonl arquivado')
})

await verificar('linhasJsonl: pula linha que não é JSON e tolera bytes nulos (a queda da VPS deixou 332 linhas assim); recupera o evento colado atrás dos nulos', () => {
  const nulos = '\0'.repeat(64)
  const conteudo = [
    JSON.stringify({ event: 'sessao', em: em(0) }),
    nulos, // linha só de nulos
    `${nulos}${JSON.stringify({ event: 'texto', tipo: 'narracao', texto: 'ok', em: em(1) })}`, // evento depois dos nulos
    '{"event":"cortado no meio da escr',
    `{"event":"ferramenta-resultado"${nulos}`, // nulo no meio de um JSON: não é recuperável, é pulado
    JSON.stringify({ event: 'turno-fim', em: em(2) }),
    ''
  ].join('\n')
  const eventos = linhasJsonl(conteudo)
  assert(JSON.stringify(eventos.map((e) => e.event)) === JSON.stringify(['sessao', 'texto', 'turno-fim']), `veio ${JSON.stringify(eventos.map((e) => e.event))}`)
})

await verificar('indice.reprojetarArquivo: sessao.jsonl com bytes nulos não derruba a reprojeção e conta só os eventos de verdade', () => {
  const raiz = join(tmpdir(), `juiz-nulos-${Date.now()}`)
  mkdirSync(raiz, { recursive: true })
  const arq = join(raiz, 'sessao.jsonl')
  const nulos = '\0'.repeat(32)
  writeFileSync(arq, [JSON.stringify({ event: 'sessao', sessionId: 's', em: em(0) }), nulos, `${nulos}${JSON.stringify({ event: 'aviso', tipo: 'x', em: em(1) })}`, ''].join('\n'))
  const db = abrirIndice(join(raiz, 'indice.db'))
  const n = reprojetarArquivo(db, 'a-1', arq)
  db.close()
  rmSync(raiz, { recursive: true, force: true })
  assert(n === 2, `esperava 2 eventos (a linha só de nulos fica de fora), veio ${n}`)
})

// ---------------------------------------------------------------------------
// (6) G30 §6 (leitura 2): o juiz com o gabarito textual da referência — nota por agente, ids não cumpridos, juiz.json,
// cópia para a pasta da régua. `queryFn` falso; nenhuma chamada de rede.
// ---------------------------------------------------------------------------

const GABARITO_MD = [
  '## 3. O gabarito (b)',
  '',
  '### 3.1 PO',
  '- **PO-1.** Perna em Opus, sessão nova.',
  '- **PO-3.** Procura a atividade anterior parecida e a cita na SPEC.',
  '- **Mede:** custo e tempo da PO.',
  '### 3.3 Techlead',
  '- **TL-2.** `executar_fases` pelo menos uma vez, com fases de repositórios diferentes.',
  '- **TL-9.** Zero `pedir_triagem`.',
  '### 3.4 QA',
  '- **QA-4.** Aprovado na 1ª rodada.',
  '- **FEC-6.** `concluir_atividade` com `achados_resolvidos`.'
].join('\n')

const RESPOSTA_COM_GABARITO = [
  RESPOSTA_VALIDA,
  'po) NOTA=9 — perna certa, uma pergunta só',
  'arquiteta) NOTA=7,5 — consultou o ambiente, mas o plano ficou em cadeia',
  'techlead) NOTA=4 — executar_fases não aparece',
  'qa) NOTA=8 — aprovou na primeira',
  'fechamento) NOTA=6 — review ok, sem documentar',
  '{"notas":{"po":9,"arquiteta":7.5,"techlead":4,"qa":8,"fechamento":6},"naoCumpridos":["TL-2","TL-9","XX-99"],"naoVerificaveis":["PO-3","TL-2"],"resumo":"O techlead rodou fase por fase."}'
].join('\n')

function pastaDeReferenciasTemporaria(nome, gabaritoMd = GABARITO_MD, referencia = 'ref-fixture') {
  const base = join(tmpdir(), `mikoshi-teste-juiz-refs-${nome}-${process.pid}-${Date.now()}`)
  mkdirSync(join(base, referencia), { recursive: true })
  writeFileSync(join(base, referencia, 'gabarito.md'), gabaritoMd)
  return base
}

function pastaDeTeste(nome, teste) {
  const { raiz, pasta } = pastaTemporaria(nome)
  writeFileSync(join(pasta, 'atividade.json'), `${JSON.stringify({ ...ATIVIDADE_JSON, teste }, null, 2)}\n`)
  return { raiz, pasta }
}

await verificar('idsDoGabarito: só os ids de item ("- **PO-1.**"), na ordem; "Mede:" não é id; o gabarito.md de verdade da referência rende PO-1 e FEC-6', () => {
  assert(JSON.stringify(idsDoGabarito(GABARITO_MD)) === JSON.stringify(['PO-1', 'PO-3', 'TL-2', 'TL-9', 'QA-4', 'FEC-6']), `veio ${JSON.stringify(idsDoGabarito(GABARITO_MD))}`)
  const real = join(import.meta.dirname, '..', 'docs', 'referencias', 'rein-pendencia-na-os', 'gabarito.md')
  if (existsSync(real)) {
    const ids = idsDoGabarito(readFileSync(real, 'utf8'))
    assert(ids.includes('PO-1') && ids.includes('ARQ-2') && ids.includes('TL-5') && ids.includes('QA-4') && ids.includes('FEC-6'), `faltou id no gabarito real: ${ids.join(',')}`)
  }
})

await verificar('procurarGabarito: acha pela pasta passada e pela MIKOSHI_REFERENCIAS; referência inexistente ou com "../" é null', () => {
  const base = pastaDeReferenciasTemporaria('procura')
  const g = procurarGabarito('ref-fixture', { pastaDeReferencias: base, env: {}, pastaDoJuiz: join(base, 'nada'), cwd: join(base, 'nada') })
  assert(g && g.texto.includes('PO-1') && g.cortado === false && g.caminho.endsWith('gabarito.md'), 'não achou pela pasta passada')
  const g2 = procurarGabarito('ref-fixture', { env: { MIKOSHI_REFERENCIAS: base }, pastaDoJuiz: join(base, 'nada'), cwd: join(base, 'nada') })
  assert(g2 && g2.texto.includes('TL-2'), 'não achou pela MIKOSHI_REFERENCIAS')
  const g3 = procurarGabarito('ref-fixture', { env: {}, pastaDoJuiz: join(base, 'nada'), cwd: join(base, '..', '..', 'nao-existe') })
  assert(g3 === null, 'sem nenhuma base com a referência, null')
  assert(procurarGabarito('nao-existe', { pastaDeReferencias: base, env: {} }) === null, 'referência inexistente')
  assert(procurarGabarito('../ref-fixture', { pastaDeReferencias: base, env: {} }) === null, '"../" na referência não pode sair da pasta')
  // pelo docs/referencias do cwd (o repositório): é o caminho de quem roda daqui
  const doRepo = procurarGabarito('rein-pendencia-na-os', { env: {}, pastaDoJuiz: join(base, 'nada'), cwd: join(import.meta.dirname, '..') })
  assert(doRepo && doRepo.texto.includes('PO-1'), 'não achou o gabarito do repositório pelo cwd/docs/referencias')
})

await verificar('procurarGabarito: acima de 12 mil caracteres corta numa quebra de linha e avisa (e os ids cortados não entram em idsDoGabarito)', () => {
  const linhas = []
  for (let i = 1; i <= 600; i++) linhas.push(`- **TL-${i}.** item número ${i} com texto de enchimento para passar do teto`)
  const base = pastaDeReferenciasTemporaria('longo', linhas.join('\n'))
  const g = procurarGabarito('ref-fixture', { pastaDeReferencias: base, env: {} })
  assert(g.cortado === true && g.caracteres > LIMITE_GABARITO_CARACTERES, 'deveria ter cortado')
  assert(g.texto.length < LIMITE_GABARITO_CARACTERES + 300, `texto cortado grande demais: ${g.texto.length}`)
  assert(g.texto.includes('[gabarito cortado em') && g.texto.includes('não os julgue'), 'faltou o aviso do corte')
  assert(!g.texto.includes('TL-600.'), 'o fim do gabarito não pode ter ficado')
  const ids = idsDoGabarito(g.texto)
  assert(ids.length > 100 && ids.length < 600 && ids[0] === 'TL-1', `ids do texto cortado: ${ids.length}`)
  // o último item que ficou está inteiro (corte em quebra de linha)
  const ultimoItem = g.texto.split('\n').filter((l) => l.startsWith('- **TL-')).at(-1)
  assert(ultimoItem.endsWith('passar do teto'), `item pela metade: ${ultimoItem}`)
})

await verificar('montarPrompt: com gabarito traz "O ESPERADO desta referência", o pedido por agente e o JSON; sem gabarito o prompt é o de sempre', () => {
  const sem = montarPrompt('resumo qualquer')
  assert(!sem.includes('O ESPERADO') && !sem.includes('naoCumpridos') && !sem.includes('techlead) NOTA='), 'sem gabarito o prompt não pode mudar')
  assert(montarPrompt('resumo qualquer', { gabarito: null }) === sem && montarPrompt('resumo qualquer', {}) === sem, 'gabarito nulo = prompt de antes')
  const com = montarPrompt('resumo qualquer', { gabarito: { referencia: 'ref-fixture', texto: GABARITO_MD } })
  assert(com.includes('O ESPERADO desta referência (ref-fixture)') && com.includes('- **TL-2.**'), 'faltou o bloco do gabarito')
  for (const a of Object.keys(AGENTES)) assert(com.includes(`${a}) NOTA=<0 a 10>`), `faltou a linha do agente ${a}`)
  assert(com.includes('"naoCumpridos"') && com.includes('"naoVerificaveis"') && com.includes('"resumo"'), 'faltou o formato do JSON')
  assert(com.indexOf('O ESPERADO') < com.indexOf('Resumo da trajetória:'), 'o gabarito vem antes do resumo da trajetória')
  for (const letra of Object.keys(DIMENSOES)) assert(com.includes(`${letra}) NOTA=`), `as seis dimensões continuam no prompt (${letra})`)
})

await verificar('parsearJuizComGabarito: nota do JSON manda, motivo vem da linha; id fora do gabarito é descartado; falha vence "não verificável"', () => {
  const r = parsearJuizComGabarito(RESPOSTA_COM_GABARITO, idsDoGabarito(GABARITO_MD))
  assert(r.agentes.po.nota === 9 && r.agentes.arquiteta.nota === 7.5 && r.agentes.techlead.nota === 4, `notas: ${JSON.stringify(r.agentes)}`)
  assert(r.agentes.arquiteta.motivo === 'consultou o ambiente, mas o plano ficou em cadeia', 'motivo da linha')
  assert(JSON.stringify(r.naoCumpridos) === JSON.stringify(['TL-2', 'TL-9']), `naoCumpridos: ${JSON.stringify(r.naoCumpridos)}`)
  assert(JSON.stringify(r.idsDescartados) === JSON.stringify(['XX-99']), 'XX-99 não existe no gabarito: descartado')
  assert(JSON.stringify(r.naoVerificaveis) === JSON.stringify(['PO-3']), `TL-2 falhou, não pode ser "não verificável": ${JSON.stringify(r.naoVerificaveis)}`)
  assert(r.resumo === 'O techlead rodou fase por fase.' && r.temJson === true, 'resumo')
  assert(Math.abs(r.mediaAgentes - 6.9) < 1e-9, `média dos agentes: ${r.mediaAgentes}`)
})

await verificar('parsearJuizComGabarito: nota fora de 0–10 é rejeitada; cercas de código e JSON em várias linhas ainda valem; sem JSON usa as linhas', () => {
  const fora = parsearJuizComGabarito('po) NOTA=12 — fora\narquiteta) NOTA=5 — ok\n{"notas":{"po":15,"arquiteta":-1,"qa":"x"},"naoCumpridos":[]}', null)
  assert(fora.agentes.po === null, 'po=12 na linha e 15 no JSON: rejeitado')
  assert(fora.agentes.arquiteta.nota === 5, 'arquiteta=-1 no JSON cai para a linha (5)')
  assert(fora.agentes.qa === null && fora.agentes.techlead === null, 'sem nota válida: null')
  const cerca = parsearJuizComGabarito('texto\n```json\n{\n  "notas": {"po": 8, "arquiteta": 8, "techlead": 8, "qa": 8, "fechamento": 8},\n  "naoCumpridos": ["PO-1"],\n  "resumo": "ok"\n}\n```', ['PO-1'])
  assert(cerca.agentes.fechamento.nota === 8 && cerca.agentes.fechamento.motivo === '' && cerca.naoCumpridos[0] === 'PO-1', `cerca: ${JSON.stringify(cerca)}`)
  const semJson = parsearJuizComGabarito('po) NOTA=3 — x\nqa) NOTA=4 — y', null)
  assert(semJson.temJson === false && semJson.agentes.po.nota === 3 && semJson.naoCumpridos.length === 0 && semJson.mediaAgentes === 3.5, 'sem JSON')
  const nada = parsearJuizComGabarito('lixo', null)
  assert(nada.mediaAgentes === null && Object.values(nada.agentes).every((x) => x === null), 'sem nada')
})

await verificar('formatarJuizMd: sem terceiro argumento é o de sempre; com gabarito traz os agentes, a média, os não cumpridos e o resumo', () => {
  const notas = { a: { nota: 8, justificativa: 'ok' }, b: null, c: null, d: null, e: null, f: null }
  const sem = formatarJuizMd(notas, mediaNotas(notas))
  assert(!sem.includes('gabarito'), 'sem gabarito o JUIZ.md não muda')
  const p = parsearJuizComGabarito(RESPOSTA_COM_GABARITO, idsDoGabarito(GABARITO_MD))
  const com = formatarJuizMd(notas, mediaNotas(notas), { referencia: 'ref-fixture', ...p })
  assert(com.startsWith(sem), 'a parte de sempre vem primeiro, intacta')
  assert(com.includes('## Contra o gabarito da referência ref-fixture') && com.includes('techlead — 4/10 — executar_fases não aparece'), com)
  assert(com.includes('Média dos agentes: 6.9/10') && com.includes('Não cumpridos: TL-2, TL-9') && com.includes('Não verificáveis pelo resumo da trajetória: PO-3'), com)
  assert(com.includes('Resumo: O techlead rodou fase por fase.'), 'resumo')
})

await verificar('iniciarJuiz com gabarito: o prompt leva o gabarito, grava JUIZ.md e juiz.json, e copia os dois para a pasta da régua', async () => {
  const base = pastaDeReferenciasTemporaria('e2e')
  const regua = join(tmpdir(), `mikoshi-teste-juiz-regua-${process.pid}-${Date.now()}`, 'ref-fixture', 'rodada-3')
  const { pasta } = pastaDeTeste('gabarito-e2e', { referencia: 'ref-fixture', rodada: 3, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 0, regua })
  const prompts = []
  const emitidos = []
  const juiz = iniciarJuiz({
    home: null,
    emitir: (e) => emitidos.push(e),
    queryFn: ({ prompt }) => {
      prompts.push(prompt)
      // eslint-disable-next-line require-yield -- dublê do SDK: devolve o result sem iterar
      return (async function* () {
        yield { type: 'result', subtype: 'success', result: RESPOSTA_COM_GABARITO }
      })()
    },
    pastaDeReferencias: base
  })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()

  assert(prompts.length === 1 && prompts[0].includes('O ESPERADO desta referência (ref-fixture)') && prompts[0].includes('- **TL-2.**'), 'o prompt não levou o gabarito')
  assert(!prompts[0].includes('SEGREDO-CANARIO-42'), 'o canário não pode ir ao prompt com gabarito')
  assert(emitidos.every((e) => e.event !== 'juiz-erro'), `juiz-erro inesperado: ${JSON.stringify(emitidos)}`)
  const md = readFileSync(join(pasta, 'JUIZ.md'), 'utf8')
  assert(md.includes('Nota média:') && md.includes('## Contra o gabarito da referência ref-fixture'), 'JUIZ.md sem a parte do gabarito')
  const j = JSON.parse(readFileSync(join(pasta, 'juiz.json'), 'utf8'))
  assert(j.referencia === 'ref-fixture' && j.rodada === 3 && j.agentes.techlead.nota === 4 && j.naoCumpridos.join() === 'TL-2,TL-9' && j.naoVerificaveis.join() === 'PO-3', `juiz.json: ${JSON.stringify(j)}`)
  assert(Math.abs(j.mediaAgentes - 6.9) < 1e-9 && typeof j.nota === 'number' && j.dimensoes.a.nota === 8 && j.gabarito.cortado === false, 'médias e dimensões do juiz.json')
  assert(j.idsDescartados.join() === 'XX-99', 'o id inventado fica registrado')
  assert(existsSync(join(regua, 'JUIZ.md')) && existsSync(join(regua, 'juiz.json')), 'não copiou para a pasta da régua')
  assert(readFileSync(join(regua, 'juiz.json'), 'utf8') === readFileSync(join(pasta, 'juiz.json'), 'utf8'), 'a cópia da régua tem de ser igual')
  assert(readFileSync(join(regua, 'JUIZ.md'), 'utf8') === md, 'JUIZ.md da régua igual ao da atividade')
  const atividadeFinal = JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8'))
  assert(atividadeFinal.juiz.nota === j.nota && atividadeFinal.teste.rodada === 3, 'atividade.json.juiz de sempre, e o teste preservado')
})

await verificar('iniciarJuiz: teste.regua com <HOME> é expandida pelo home da ponte', async () => {
  const base = pastaDeReferenciasTemporaria('home')
  const casa = join(tmpdir(), `mikoshi-teste-juiz-casa-${process.pid}-${Date.now()}`)
  const { pasta } = pastaDeTeste('gabarito-home', { referencia: 'ref-fixture', rodada: 1, regua: '<HOME>/regua/ref-fixture/rodada-1' })
  const juiz = iniciarJuiz({ home: casa, emitir: () => {}, queryFn: queryFnFake(RESPOSTA_COM_GABARITO), pastaDeReferencias: base })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()
  assert(existsSync(join(casa, 'regua', 'ref-fixture', 'rodada-1', 'juiz.json')), '<HOME> não foi expandido para o home da ponte')
  assert(expandirHome('~/regua/x', '/h') === '/h/regua/x' && expandirHome('/abs/regua', '/h') === '/abs/regua', 'expandirHome')
})

await verificar('iniciarJuiz: referência SEM gabarito achado julga como antes (juiz.json com agentes null) e avisa; régua impossível de gravar não derruba o resto', async () => {
  const vazia = join(tmpdir(), `mikoshi-teste-juiz-vazia-${process.pid}-${Date.now()}`)
  mkdirSync(vazia, { recursive: true })
  // régua num caminho que não dá para criar: debaixo de um ARQUIVO
  const arquivo = join(vazia, 'arquivo-comum')
  writeFileSync(arquivo, 'x')
  const { pasta } = pastaDeTeste('sem-gabarito', { referencia: 'ref-que-nao-existe', rodada: 2, regua: join(arquivo, 'regua') })
  const emitidos = []
  const prompts = []
  const juiz = iniciarJuiz({
    home: null,
    emitir: (e) => emitidos.push(e),
    queryFn: ({ prompt }) => {
      prompts.push(prompt)
      // eslint-disable-next-line require-yield -- dublê do SDK: devolve o result sem iterar
      return (async function* () {
        yield { type: 'result', subtype: 'success', result: RESPOSTA_VALIDA }
      })()
    },
    pastaDeReferencias: vazia
  })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()
  assert(!prompts[0].includes('O ESPERADO'), 'sem gabarito o prompt não tem o bloco')
  assert(emitidos.some((e) => e.event === 'juiz-erro' && e.mensagem.includes('gabarito.md da referência ref-que-nao-existe não encontrado')), 'deveria avisar que não achou o gabarito')
  assert(emitidos.some((e) => e.event === 'juiz-erro' && e.mensagem.startsWith('juiz.json/régua:')), 'deveria avisar que a régua não pôde ser gravada')
  assert(emitidos.some((e) => e.event === 'juiz-avaliou'), 'mesmo assim julgou')
  assert(existsSync(join(pasta, 'JUIZ.md')), 'JUIZ.md da atividade gravado')
  const j = JSON.parse(readFileSync(join(pasta, 'juiz.json'), 'utf8'))
  assert(j.agentes === null && j.naoCumpridos === null && j.gabarito === null && j.referencia === 'ref-que-nao-existe' && typeof j.nota === 'number', `juiz.json sem gabarito: ${JSON.stringify(j)}`)
  assert(!readFileSync(join(pasta, 'JUIZ.md'), 'utf8').includes('gabarito'), 'JUIZ.md sem a parte do gabarito')
})

await verificar('iniciarJuiz: atividade comum (sem teste) não ganha juiz.json nem régua — comportamento de hoje', async () => {
  const { pasta } = pastaTemporaria('comum-sem-juizjson')
  const juiz = iniciarJuiz({ home: null, emitir: () => {}, queryFn: queryFnFake(RESPOSTA_VALIDA) })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()
  assert(existsSync(join(pasta, 'JUIZ.md')) && !existsSync(join(pasta, 'juiz.json')), 'atividade comum só grava JUIZ.md')
})

await verificar('iniciarJuiz com gabarito: resposta sem as linhas de agente não derruba o juízo das seis dimensões (agentes ficam sem nota)', async () => {
  const base = pastaDeReferenciasTemporaria('sem-agentes')
  const { pasta } = pastaDeTeste('gabarito-sem-agentes', { referencia: 'ref-fixture', rodada: 1 })
  const juiz = iniciarJuiz({ home: null, emitir: () => {}, queryFn: queryFnFake(RESPOSTA_VALIDA), pastaDeReferencias: base })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
  await juiz.fechar()
  const j = JSON.parse(readFileSync(join(pasta, 'juiz.json'), 'utf8'))
  assert(typeof j.nota === 'number' && j.mediaAgentes === null && Object.values(j.agentes).every((x) => x === null) && j.naoCumpridos.length === 0, `juiz.json: ${JSON.stringify(j)}`)
  assert(readFileSync(join(pasta, 'JUIZ.md'), 'utf8').includes('(sem nota válida)'), 'JUIZ.md deveria dizer que os agentes ficaram sem nota')
})

// ---------------------------------------------------------------------------
console.log('')
// Item X (rodada 1 da REIN, 28/10): a célula do juiz na REGUA.md
await verificar('textoDoJuizParaRegua: média por agente; só a nota = "(6 dim.)"; sem juízo = "—"', () => {
  assert(textoDoJuizParaRegua({ nota: 7.25, mediaAgentes: 6.5 }) === '6,5', 'média por agente')
  assert(textoDoJuizParaRegua({ nota: 7.25 }) === '7,3 (6 dim.)', 'só a nota')
  assert(textoDoJuizParaRegua(null) === '—' && textoDoJuizParaRegua({}) === '—', 'sem juízo')
})
await verificar('preencherJuizNaRegua: troca a 11ª célula da linha da rodada e deixa o resto; rodada ausente devolve null', () => {
  const regua = '# Régua — r\n\n| data | rodada | commit | min sem espera | custo | condução % | cartões | observações | placar | parou em | juiz | observações da rodada |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n| 2026-10-28 | 0 | abc | 156 | US$ 32.55 | 38% | 7 | 41 | 40 de 57 | merge | — | reconstruída |\n| 2026-10-28 | 1 | def | 90 | US$ 20.00 | 30% | 0 | 20 | 45 de 57 | merge | — | desde inicio |\n'
  const novo = preencherJuizNaRegua(regua, 1, '7,5')
  assert(novo.includes('| 2026-10-28 | 1 | def | 90 | US$ 20.00 | 30% | 0 | 20 | 45 de 57 | merge | 7,5 | desde inicio |'), `linha 1 não preenchida: ${novo}`)
  assert(novo.includes('| merge | — | reconstruída |'), 'a rodada 0 não podia mudar')
  assert(novo.includes('| parou em | juiz | observações da rodada |') && novo.includes('|---|---|---|'), 'cabeçalho intacto')
  assert(preencherJuizNaRegua(regua, 5, '9,0') === null, 'rodada sem linha devolve null')
})

// ---------------------------------------------------------------------------
// 20/11 (o juiz não acompanhava o que aconteceu: 24 atividades entre 7,3 e 8,9). O bloco NÚMEROS DA ATIVIDADE é medido pela
// plataforma dos eventos do registro; o juiz não conta, copia.
// ---------------------------------------------------------------------------

const ferr = (id, nome, ok, resumo, t, input) => [
  { event: 'ferramenta-inicio', toolUseId: id, nome: `mcp__arquiteta__${nome}`, input: input ?? {}, em: em(t) },
  { event: 'ferramenta-resultado', toolUseId: id, nome: `mcp__arquiteta__${nome}`, ok, ms: 100, resumo, em: em(t + 1) }
]
// O caso real: 9 recusas de ferramenta (5 por tamanho, 4 por estado) e 4 do envelope (2 de forma, 1 limite, 1 de piso); o resumo de
// antes só mostrava "recusas de forma" e "por regra", nunca o total de ferramenta nem o motivo.
const EVENTOS_COM_RECUSAS = [
  { event: 'sessao', sessionId: 's9', modelo: 'claude-opus-4', em: em(0) },
  ...[0, 1, 2, 3, 4].flatMap((i) => ferr(`f${i}`, 'registrar_atividade', false, `a SPEC tem ${2000 + i * 7} caracteres, acima do teto de 2000 — nada foi gravado`, 10 + i * 2)),
  ...[0, 1, 2, 3].flatMap((i) => ferr(`e${i}`, 'aprovar_plano', false, 'estado atual é "executando", não "aguardando-ok"', 30 + i * 2)),
  // Prova que falhou é resultado, não recusa: fica fora do total.
  ...ferr('p1', 'testar_na_tela', false, 'a tela não mostrou o texto esperado', 50),
  { event: 'permissao-decidida', toolName: 'Bash', acao: 'estacionar', motivo: 'caminho fora de /home/jean', tipo: 'forma', em: em(60) },
  { event: 'permissao-decidida', toolName: 'Bash', acao: 'estacionar', motivo: 'caminho fora de /home/jean', tipo: 'forma', em: em(61) },
  { event: 'permissao-decidida', toolName: 'Read', acao: 'estacionar', motivo: 'teto de 40 leituras da observação', em: em(62) },
  { event: 'permissao-decidida', toolName: 'Bash', acao: 'estacionar', motivo: 'comando que escreve fora do papel', tipo: 'piso', em: em(63) },
  { event: 'ferramenta-inicio', toolUseId: 'x1', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 }, em: em(70) },
  { event: 'fase-fim', fase: 1, resultado: 'ok', em: em(80) },
  { event: 'fase-fim', fase: 1, resultado: 'ok', em: em(90) }
]
const ATIVIDADE_RECUSAS = { titulo: 't', estado: 'concluida', fases: [{ numero: 1, estado: 'ok' }] }

// 21/11: três recusas eram o envelope barrando a pasta que o plano mandou usar; o juiz as descontou do agente (6/10).
await verificar('NÚMEROS DA ATIVIDADE: recusa do envelope por caminho (fora de provas/, fora de /home, fora da lista do cru) é da plataforma', () => {
  assert(ehRecusaDeCaminho('o arquivo está na pasta da atividade, mas fora de provas/ (o dev só lê aí)') && ehRecusaDeCaminho('caminho está fora de /home/jean') && ehRecusaDeCaminho('o arquivo não está na lista do cru'), 'os três começos de caminho')
  assert(!ehRecusaDeCaminho('toca segredo (.env)') && !ehRecusaDeCaminho('esta sessão é de REVISÃO e só lê') && !ehRecusaDeCaminho(undefined), 'segredo, papel e vazio ficam como origem não medida')
  const ev = [
    { event: 'sessao', sessionId: 's1', modelo: 'claude-opus-4', em: em(0) },
    { event: 'permissao-decidida', toolName: 'Bash', acao: 'estacionar', motivo: 'o arquivo está na pasta da atividade, mas fora de provas/', em: em(5) },
    { event: 'permissao-decidida', toolName: 'Bash', acao: 'estacionar', motivo: 'o arquivo está na pasta da atividade, mas fora de provas/', em: em(6) },
    { event: 'permissao-decidida', toolName: 'Bash', acao: 'estacionar', motivo: 'toca segredo (.env, chave SSH ou credencial)', tipo: 'piso', em: em(7) }
  ]
  const r = montarResumoCompacto(ev, ATIVIDADE_RECUSAS)
  assert(/recusas do envelope: 3[^\n]*plataforma \(forma\/limite\/caminho\): 2[^\n]*origem não medida: 1/.test(r), `origem do envelope:\n${r}`)
})

await verificar('REGRAS_DO_FLUXO: recusa do envelope só pesa com o mesmo motivo três vezes ou mais, e o motivo é citado como está', () => {
  const p = montarPrompt(montarResumoCompacto(EVENTOS_COM_RECUSAS, ATIVIDADE_RECUSAS))
  const t = typeof p === 'string' ? p : JSON.stringify(p)
  assert(/MESMO motivo se repete três vezes ou mais/.test(t) && /não invente categoria/.test(t), 'faltou a regra da insistência no prompt')
})

await verificar('NÚMEROS DA ATIVIDADE: 9 recusas de ferramenta e 4 do envelope aparecem com total, origem e motivos mais repetidos', () => {
  const r = montarResumoCompacto(EVENTOS_COM_RECUSAS, ATIVIDADE_RECUSAS)
  assert(r.includes('NÚMEROS DA ATIVIDADE'), `faltou o bloco:\n${r}`)
  assert(/recusas de ferramenta: 9\b/.test(r), `esperava 9 recusas de ferramenta (a prova que falhou não conta):\n${r}`)
  assert(/recusas do envelope: 4\b/.test(r), `esperava 4 do envelope:\n${r}`)
  // Origem: 5 de tamanho = a plataforma; os 4 de estado = origem não medida. Envelope: 2 forma + 1 limite = plataforma; 1 piso = não medida.
  assert(/recusas de ferramenta: 9[^\n]*plataforma \(forma\/tamanho\): 5[^\n]*origem não medida: 4/.test(r), `origem da ferramenta:\n${r}`)
  assert(/recusas do envelope: 4[^\n]*plataforma \(forma\/limite\/caminho\): 3[^\n]*origem não medida: 1/.test(r), `origem do envelope:\n${r}`)
  // Os números do tamanho variam (2000, 2007...) e viram um motivo só.
  assert(/\(5x\) a SPEC tem N caracteres, acima do teto de N/.test(r), `motivo mais repetido, com número normalizado:\n${r}`)
  assert(/\(4x\) estado atual é/.test(r) && /\(2x\) caminho fora de \/home\/jean/.test(r), `outros motivos:\n${r}`)
  assert(/provas que falharam \(resultado, não recusa\): 1\b/.test(r), `a prova falhada fica à parte:\n${r}`)
  assert(r.includes(`versaoDoResumo=${VERSAO_DO_RESUMO}`), 'faltou a versão do resumo no cabeçalho')
})

await verificar('NÚMEROS DA ATIVIDADE: o motivo é cortado (não deixa passar o texto inteiro do resultado)', () => {
  const longo = `${'x'.repeat(200)} SEGREDO-CANARIO-42`
  const r = montarResumoCompacto(ferr('l1', 'registrar_atividade', false, longo, 5), null)
  assert(!r.includes('SEGREDO-CANARIO-42'), 'o motivo tem de ser cortado')
})

const EVENTOS_CARTOES = [
  { event: 'ferramenta-inicio', toolUseId: 'a', nome: 'mcp__arquiteta__aprovar_spec', em: em(0) },
  { event: 'pergunta', id: 'c1', tipo: 'gate-spec', texto: 'x', em: em(10) },
  { event: 'resposta', id: 'c1', tipo: 'gate-spec', aprovado: true, em: em(70) },
  { event: 'pergunta', id: 'c2', tipo: 'gate-plano', texto: 'x', em: em(100) },
  { event: 'resposta', id: 'c2', tipo: 'gate-plano', aprovado: false, em: em(400) },
  { event: 'pergunta', id: 'c3', tipo: 'pergunta', texto: 'x', em: em(450) },
  { event: 'resposta', id: 'c3', tipo: 'pergunta', respondidoPor: 'chat', em: em(460) },
  { event: 'triagem-pedida', id: 't1', em: em(500) },
  { event: 'triagem-pedida', id: 't2', em: em(510) },
  ...ferr('r1', 'reabrir_fase', true, 'ok', 520, { numero: 1 }),
  ...ferr('j1', 'julgar_fase', true, 'ok', 530, { numero: 2, ja_existia: true }),
  ...ferr('k1', 'cancelar_atividade', true, 'ok', 540),
  { event: 'fase-fim', fase: 1, resultado: 'ok', em: em(550) },
  { event: 'fase-fim', fase: 1, resultado: 'ok', em: em(560) },
  { event: 'fase-fim', fase: 2, resultado: 'ok', em: em(570) },
  { event: 'turno-fim', em: em(1000) }
]

await verificar('NÚMEROS DA ATIVIDADE: cartões (devolvidos, espera), triagens, cancelamento, reabertura, fase reexecutada, ja_existia e tempo', () => {
  const r = montarResumoCompacto(EVENTOS_CARTOES, { titulo: 't', estado: 'cancelada', fases: [] })
  assert(/cartões ao dono: 2\b[^\n]*devolvidos ou não aprovados: 1\b/.test(r), `cartões:\n${r}`)
  // O cartão que o chat respondeu não é espera do Jean: 60 s + 300 s = 6 min.
  assert(/espera do dono: 6 min/.test(r), `espera (só do Jean, sem o cartão do chat):\n${r}`)
  assert(/triagens: 2\b/.test(r) && /cancelamentos: 1\b/.test(r) && /reaberturas de fase: 1\b/.test(r), `triagens/cancelamento/reabertura:\n${r}`)
  assert(/fases reexecutadas: 1\b/.test(r), `a fase 1 rodou duas vezes:\n${r}`)
  assert(/fechadas como ja_existia[^\n]*: 1\b/.test(r), `ja_existia:\n${r}`)
  // 1000 s de relógio (16 min 40 s, arredondado para 17) menos 6 min de espera = 11 min de máquina.
  assert(/tempo corrido: 17 min/.test(r) && /tempo de máquina[^\n]*: 11 min/.test(r), `tempo de máquina × espera:\n${r}`)
})

// 20/11, rodada 13: dez dúvidas do dev na MESMA sessão (executar_fase com resposta_ao_dev) não são dez tentativas.
await verificar('TENTATIVA × VOLTA DE DÚVIDA: 1 execução + 10 dúvidas + julgar passou = 1 tentativa, 10 voltas, sem reexecução; reprovação e sessão nova contam tentativa', () => {
  const fim = (fase, sid, resultado, t) => ({ ator: 'executor', event: 'fase-fim', fase, sessionId: sid, custoUsd: 0.01, resultado, em: em(t) })
  const exec = (numero, t, resposta) => ({ ator: 'techlead', event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_fase', input: resposta ? { numero, resposta_ao_dev: resposta } : { numero }, em: em(t) })
  const julga = (numero, passou, t) => ({ ator: 'techlead', event: 'ferramenta-inicio', nome: 'mcp__arquiteta__julgar_fase', input: { numero, passou }, em: em(t) })
  const duvidas = [exec(5, 0), fim(5, 'S5', 'DÚVIDA: a instrução (2) pede ...', 1)]
  for (let i = 0; i < 10; i++) duvidas.push(exec(5, 10 + i * 10, 'Opção C'), fim(5, 'S5', i < 9 ? 'DÚVIDA: outro caso' : 'pronto', 15 + i * 10))
  duvidas.push(julga(5, true, 200))
  // Fase 3: reprovada de verdade e refeita na mesma sessão; fase 4: sessão nova do dev sem reprovação registrada.
  const outras = [
    exec(3, 300), fim(3, 'S3', 'pronto', 301), julga(3, false, 302), exec(3, 303), fim(3, 'S3', 'pronto', 304), julga(3, true, 305),
    exec(4, 310), fim(4, 'S4a', 'pronto', 311), exec(4, 312), fim(4, 'S4b', 'pronto', 313)
  ]
  const r = montarResumoCompacto([...duvidas, ...outras], { titulo: 't', estado: 'concluida', fases: [] })
  assert(r.includes('fase 5: 1 tentativa, 10 voltas na mesma sessão do dev'), `fase 5:\n${r}`)
  assert(r.includes('fase 3: 2 tentativas:') && r.includes('fase 4: 2 tentativas:'), `fases 3 e 4:\n${r}`)
  const n = numerosDaAtividade([...duvidas, ...outras]).texto
  assert(/fases reexecutadas: 2\b/.test(n), `só 3 e 4 são reexecutadas, a 5 não:\n${n}`)
  assert(/voltas na mesma sessão do dev[^\n]*total 10 \(fase 5: 10\)/.test(n), `voltas de dúvida:\n${n}`)
  // Registro antigo (sem sessionId nem ferramenta-inicio): dois fase-fim sem sinal de dúvida seguem contando tentativa.
  const velho = numerosDaAtividade([{ event: 'fase-fim', fase: 1, resultado: 'ok', em: em(0) }, { event: 'fase-fim', fase: 1, resultado: 'ok', em: em(1) }]).texto
  assert(/fases reexecutadas: 1\b/.test(velho), `registro antigo:\n${velho}`)
})

await verificar('TENTATIVA × VOLTA: fonte primária é atividade.json fases[n].tentativa; verificação devolvida e ajuste_na_fase são volta; reprovação sem ajuste é tentativa', () => {
  const fim = (fase, sid, t) => ({ ator: 'executor', event: 'fase-fim', fase, sessionId: sid, resultado: 'pronto', em: em(t) })
  const ini = (nome, input, t) => ({ ator: 'techlead', event: 'ferramenta-inicio', nome: `mcp__arquiteta__${nome}`, input, em: em(t) })
  // 1) onze fase-fim e tentativa:1 no atividade.json (sessionIds até diferentes): 1 tentativa e 10 voltas.
  const onze = Array.from({ length: 11 }, (_, i) => fim(5, `S${i}`, i))
  const a = montarResumoCompacto(onze, { titulo: 't', estado: 'concluida', fases: [{ numero: 5, tentativa: 1 }] })
  assert(a.includes('fase 5: 1 tentativa, 10 voltas na mesma sessão do dev'), a)
  assert(/fases reexecutadas: 0\b/.test(numerosDaAtividade(onze, { fases: [{ numero: 5, tentativa: 1 }] }).texto), 'reexecutadas 0 pelo atividade.json')
  // 2) verificacao-devolvida-ao-dev sem o campo: volta.
  const v = [fim(3, 'S', 0), { ator: 'techlead', event: 'verificacao-devolvida-ao-dev', numero: 3, volta: 1, em: em(1) }, fim(3, 'S', 2)]
  assert(montarResumoCompacto(v, { fases: [] }).includes('fase 3: 1 tentativa, 1 volta na mesma sessão'), 'verificação devolvida')
  // 3) reprovacao-na-mesma-sessao e julgar passou:false com ajuste_na_fase:true: volta.
  const aj = [fim(3, 'S', 0), ini('julgar_fase', { numero: 3, passou: false, ajuste_na_fase: true }, 1), { ator: 'techlead', event: 'reprovacao-na-mesma-sessao', numero: 3, volta: 1, em: em(2) }, fim(3, 'S', 3)]
  assert(montarResumoCompacto(aj, { fases: [] }).includes('fase 3: 1 tentativa, 1 volta na mesma sessão'), 'ajuste na fase')
  // 4) reprovação de verdade (sem ajuste): 2 tentativas.
  const rep = [fim(3, 'S', 0), ini('julgar_fase', { numero: 3, passou: false }, 1), fim(3, 'S', 3)]
  assert(montarResumoCompacto(rep, { fases: [] }).includes('fase 3: 2 tentativas'), 'reprovação real')
})

await verificar('NÚMEROS DA ATIVIDADE: sem fase executada e com ok do dono gasto, o bloco traz o teto; com fase executada, não', () => {
  const sem = numerosDaAtividade([
    { event: 'ferramenta-inicio', toolUseId: 'a', nome: 'mcp__arquiteta__aprovar_plano', em: em(0) },
    { event: 'pergunta', id: 'c1', tipo: 'gate-spec', texto: 'x', em: em(1) },
    { event: 'resposta', id: 'c1', tipo: 'gate-spec', aprovado: true, em: em(5) },
    { event: 'pergunta', id: 'c2', tipo: 'gate-plano', texto: 'x', em: em(6) },
    { event: 'resposta', id: 'c2', tipo: 'gate-plano', aprovado: true, em: em(9) }
  ])
  assert(sem.teto === TETO_SEM_RESULTADO && sem.texto.includes(`TETO DA NOTA: ${String(TETO_SEM_RESULTADO).replace('.', ',')}`), `deveria ter teto:\n${sem.texto}`)
  assert(/2 ok\(s\) do dono/.test(sem.texto), `os oks gastos:\n${sem.texto}`)
  const com = numerosDaAtividade(EVENTOS_COM_RECUSAS)
  assert(com.teto === null && !com.texto.includes('TETO DA NOTA'), 'com fase executada não há teto')
  // Atividade de ambiente: as chamadas de ambiente são o trabalho; não há teto.
  const amb = numerosDaAtividade([{ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__publicar_no_ambiente', em: em(0) }, { event: 'pergunta', id: 'c', tipo: 'gate-plano', texto: 'x', em: em(1) }, { event: 'resposta', id: 'c', aprovado: true, em: em(2) }])
  assert(amb.teto === null, 'ambiente executado não tem teto')
  // Sem ok gasto e sem fase (leitura, cancelada cedo): nada do dono foi gasto, sem teto.
  assert(numerosDaAtividade([{ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__observar_projeto', em: em(0) }]).teto === null, 'sem ok gasto, sem teto')
})

await verificar('montarPrompt: regras novas — o bloco vale sobre a impressão, recusa da plataforma não desconta do agente, teto', () => {
  const p = montarPrompt(montarResumoCompacto(EVENTOS_COM_RECUSAS, ATIVIDADE_RECUSAS))
  assert(/valem sobre qualquer impressão/i.test(p), 'faltou a regra de que o bloco vale sobre a impressão')
  assert(/não escreva uma contagem diferente/i.test(p), 'faltou a proibição de contar diferente')
  assert(/falha da PLATAFORMA/.test(p) && /não desconta do agente/.test(p), 'faltou a regra da recusa da plataforma')
  assert(/TETO DA NOTA/.test(p) && p.includes(String(TETO_SEM_RESULTADO).replace('.', ',')), 'faltou a regra do teto')
})

await verificar('iniciarJuiz: grava versaoDoResumo e aplica o teto na média (atividade que gastou oks e não executou nada)', async () => {
  const raiz = join(tmpdir(), `mikoshi-teste-juiz-teto-${process.pid}-${Date.now()}`)
  const pasta = join(raiz, 'backlog', 'g28-juiz-fixture')
  mkdirSync(pasta, { recursive: true })
  const evs = [
    { event: 'ferramenta-inicio', toolUseId: 'a', nome: 'mcp__arquiteta__aprovar_plano', em: em(0) },
    { event: 'pergunta', id: 'c1', tipo: 'gate-plano', texto: 'x', em: em(1) },
    { event: 'resposta', id: 'c1', tipo: 'gate-plano', aprovado: true, em: em(30) },
    { event: 'ferramenta-inicio', toolUseId: 'b', nome: 'mcp__arquiteta__cancelar_atividade', em: em(40) }
  ]
  writeFileSync(join(pasta, 'sessao.jsonl'), evs.map((e) => JSON.stringify(e)).join('\n') + '\n')
  writeFileSync(join(pasta, 'atividade.json'), `${JSON.stringify({ slug: 'g28-juiz-fixture', titulo: 't', estado: 'cancelada', fases: [] })}\n`)
  const juiz = iniciarJuiz({ home: null, emitir: () => {}, queryFn: queryFnFake(RESPOSTA_VALIDA) })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'cancelada' })
  await juiz.fechar()
  const a = JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8'))
  assert(a.juiz.versaoDoResumo === VERSAO_DO_RESUMO, `versaoDoResumo no atividade.json.juiz: ${JSON.stringify(a.juiz)}`)
  assert(a.juiz.nota === TETO_SEM_RESULTADO && Math.abs(a.juiz.notaDoModelo - 8.083333333333334) < 1e-6 && a.juiz.teto === TETO_SEM_RESULTADO, `nota deveria ficar no teto e guardar a do modelo: ${JSON.stringify(a.juiz)}`)
  assert(readFileSync(join(pasta, 'JUIZ.md'), 'utf8').includes('teto'), 'JUIZ.md deveria dizer que a nota foi limitada pelo teto')
})

// Rodada 14 (20/11): o juiz descontou "tentativa de merge bloqueada" do cartão que o dublê responde sempre "sem merge" e leu
// `tamanho=127` (caracteres) como 127 minutos. Fixture genérica: um gate-merge respondido pelo dublê, texto de 127 caracteres.
const EVENTOS_RODADA_DE_TESTE = [
  { event: 'ferramenta-inicio', toolUseId: 'r1', nome: 'mcp__arquiteta__concluir_atividade', em: em(0) },
  { event: 'texto', texto: 'x'.repeat(127), tipo: 'narracao', em: em(1) },
  { event: 'pergunta', id: 'm1', tipo: 'gate-merge', texto: 'merge?', em: em(10) },
  { event: 'resposta', id: 'm1', tipo: 'gate-merge', aprovado: false, respondidoPor: 'duble', texto: 'rodada de teste: sem merge (regra da plataforma)', em: em(11) }
]

await verificar('rodada de teste: a regra do gate-merge do dublê vai ao prompt só quando a atividade é de rodada de teste (em atividade real o texto não muda)', () => {
  const resumo = montarResumoCompacto(EVENTOS_RODADA_DE_TESTE, { ...ATIVIDADE_JSON, teste: { referencia: 'ref-fixture' } })
  const com = montarPrompt(resumo, { rodadaDeTeste: true })
  assert(com.includes('RODADA DE TESTE') && /NÃO é tentativa de merge barrada/.test(com) && /NÃO tira nota de nenhuma dimensão/.test(com), 'faltou a regra da rodada de teste')
  assert(/não são espera nem devolução do dono/.test(com), 'faltou: cartão do dublê não é espera nem devolução')
  const sem = montarPrompt(resumo)
  assert(!sem.includes('RODADA DE TESTE') && !/tentativa de merge barrada/.test(sem), 'atividade real não pode receber a regra')
  assert(montarPrompt(resumo, { rodadaDeTeste: false }) === sem, 'rodadaDeTeste:false = prompt de antes')
})

await verificar('rodada de teste: a linha da pergunta do gate-merge mostra o dublê e a regra, não só a recusa', () => {
  const resumo = montarResumoCompacto(EVENTOS_RODADA_DE_TESTE, ATIVIDADE_JSON)
  assert(/tipo=gate-merge respostaMs=\d+ respondidoPor=duble \(rodada de teste: sem merge por regra\)/.test(resumo), `linha do gate-merge:\n${resumo}`)
})

await verificar('iniciarJuiz: o prompt que vai ao modelo traz a regra com `teste` no atividade.json e não traz sem ele', async () => {
  const prompts = []
  const queryFnCapturando = (args) => {
    prompts.push(args.prompt)
    return queryFnFake(RESPOSTA_VALIDA)(args)
  }
  for (const [nome, teste] of [['com', { referencia: 'ref-inexistente' }], ['sem', undefined]]) {
    const { pasta } = pastaDeTeste(`regra-${nome}`, teste)
    writeFileSync(join(pasta, 'sessao.jsonl'), EVENTOS_RODADA_DE_TESTE.map((e) => JSON.stringify(e)).join('\n') + '\n')
    const juiz = iniciarJuiz({ home: null, emitir: () => {}, queryFn: queryFnCapturando })
    await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-fixture', estado: 'concluida' })
    await juiz.fechar()
  }
  assert(prompts.length === 2, `esperava 2 chamadas, veio ${prompts.length}`)
  assert(prompts[0].includes('RODADA DE TESTE'), 'com teste: faltou a regra no prompt')
  assert(!prompts[1].includes('RODADA DE TESTE'), 'sem teste: a regra não pode entrar')
})

await verificar('resumo: nenhum número de tamanho sem unidade (tamanho= virou caracteres=) e a regra dos números está no prompt', () => {
  for (const evs of [EVENTOS_RODADA_DE_TESTE, EVENTOS]) {
    const resumo = montarResumoCompacto(evs, ATIVIDADE_JSON)
    assert(!/tamanho=/.test(resumo), `sobrou tamanho= no resumo:\n${resumo}`)
  }
  const p = montarPrompt('resumo qualquer')
  assert(/Tempo, custo e contagens se citam SÓ do bloco NÚMEROS DA ATIVIDADE/.test(p) && /não é tempo da atividade nem contagem/.test(p), 'faltou a frase dos números')
  assert(VERSAO_DO_RESUMO === 8, `o formato do resumo mudou: a versão deveria ser 8 (parágrafo Prova, 28/11), é ${VERSAO_DO_RESUMO}`)
})

// Rodada 14 (20/11): o recorte parava no `ferramenta-inicio` do concluir_atividade e o juiz não via o fechamento (documentação, cartão do
// merge, derrubada do ambiente). Fixture genérica com a forma do registro: tudo isso acontece DENTRO da conclusão.
const DENTRO_DA_CONCLUSAO = [
  { event: 'documentacao-feita', id: 'd-1', arquivos: ['docs/x.md'], mudados: ['Repo/docs/x.md'], em: em(20) },
  {
    event: 'documentacao-da-verdade',
    slug: 'r-1',
    itens: ['docs/x.md', 'docs/y.md'],
    escritos: ['docs/x.md', ...Array.from({ length: 6 }, (_, i) => `docs/${'p'.repeat(100)}${i}.md`)],
    commit: 'a'.repeat(40),
    falha: null,
    naoEscritos: [],
    foraDaSpec: [],
    prometidoNaoEscrito: [],
    em: em(21)
  },
  { event: 'pergunta', id: 'm1', tipo: 'gate-merge', texto: 'merge?', em: em(22) },
  { event: 'resposta', id: 'm1', tipo: 'gate-merge', aprovado: false, respondidoPor: 'duble', texto: 'rodada de teste: sem merge', em: em(23) },
  { event: 'ambiente-derrubado', limpo: true, resumo: 'SEGREDO-LIVRE texto livre do ambiente', em: em(24) },
  { event: 'ferramenta-inicio', toolUseId: 'aninhado', nome: 'mcp__documentador__ler', em: em(25) },
  { event: 'ferramenta-resultado', toolUseId: 'rc', nome: 'mcp__arquiteta__concluir_atividade', ok: true, ms: 10, em: em(26) },
  { event: 'merge-de-ensaio', repositorios: [{ nome: 'a' }, { nome: 'b' }], ok: true, ms: 5, em: em(27) },
  { event: 'publicacao-de-ensaio', ambiente: 'homologacao', passos: 19, rodaram: 18, simulados: 5, falharam: 0, conferencias: 4, ok: true, ms: 5, em: em(28) },
  { event: 'documentador-de-ensaio', repositorios: [{ nome: 'repo-a', estado: 'escrito' }], tetoEstourado: false, rodou: true, ms: 5, em: em(29) }
]
const RODADA_SEM_AVISO_FINAL = [
  atv('r-1', 'spec', 0),
  ini('t1', 'executar_fase', 1),
  res('t1', 'executar_fase', 2),
  { event: 'ferramenta-inicio', toolUseId: 'rc', nome: 'mcp__arquiteta__concluir_atividade', input: {}, em: em(19) },
  ...DENTRO_DA_CONCLUSAO
]
const COM_AVISO_DA_RODADA = [
  ...RODADA_SEM_AVISO_FINAL,
  aviso('rodada-de-teste', 'r-1', 40),
  { event: 'turno-fim', sessionId: 's1', custoUsd: 1, resultado: 'ok', em: em(41) }
]

await verificar('recortarEventosDaAtividade: o aviso rodada-de-teste é o fim explícito e o recorte leva o que aconteceu dentro da conclusão', () => {
  const r = recortarEventosDaAtividade(COM_AVISO_DA_RODADA, 'r-1')
  assert(r.at(-1).event === 'aviso' && r.at(-1).tipo === 'rodada-de-teste', `terminou em ${r.at(-1).event}`)
  assert(r.some((e) => e.event === 'pergunta' && e.tipo === 'gate-merge') && r.some((e) => e.event === 'documentacao-da-verdade') && r.some((e) => e.event === 'merge-de-ensaio'), 'faltou evento de dentro da conclusão')
  assert(!r.some((e) => e.event === 'turno-fim'), 'o turno-fim é depois do fim')
  assert(recortarEventosDaAtividade(COM_AVISO_DA_RODADA, 'outra') === COM_AVISO_DA_RODADA, 'slug desconhecido segue devolvendo tudo')
})

await verificar('recortarEventosDaAtividade: sem aviso, com toolUseId, o fim vai até o resultado da conclusão atravessando ferramentas aninhadas; sem toolUseId é o de antes', () => {
  const r = recortarEventosDaAtividade(RODADA_SEM_AVISO_FINAL, 'r-1')
  assert(r.at(-1).event === 'ferramenta-resultado' && r.at(-1).toolUseId === 'rc', `terminou em ${r.at(-1).event}`)
  assert(r.some((e) => e.event === 'pergunta' && e.tipo === 'gate-merge') && !r.some((e) => e.event === 'merge-de-ensaio'), 'leva o cartão do merge e para no resultado')
  const semId = RODADA_SEM_AVISO_FINAL.map((e) => (e.toolUseId === 'rc' ? { ...e, toolUseId: undefined } : e))
  const r2 = recortarEventosDaAtividade(semId, 'r-1')
  assert(r2.at(-1).event === 'ferramenta-inicio' && r2.at(-1).nome.endsWith('concluir_atividade'), 'sem toolUseId: o fim continua no início da conclusão')
})

await verificar('recortarEventosDaAtividade: a extensão até o resultado não atravessa o começo de OUTRA atividade', () => {
  const log = [atv('r-1', 'spec', 0), ini('rc', 'concluir_atividade', 1), ini('n1', 'ler', 2), atv('s-2', 'spec', 3), ini('n2', 'registrar_atividade', 4), res('rc', 'concluir_atividade', 5)]
  const r = recortarEventosDaAtividade(log, 'r-1')
  assert(!r.some((e) => e.event === 'atividade' && e.resumo.slug === 's-2'), 'atravessou a outra atividade')
})

await verificar('resumo: a seção FECHAMENTO traz as linhas certas, só metadado, e não sai sem esses eventos', () => {
  const recorte = recortarEventosDaAtividade(COM_AVISO_DA_RODADA, 'r-1')
  const resumo = montarResumoCompacto(recorte, ATIVIDADE_JSON)
  assert(/FECHAMENTO \(\d+, eventos da plataforma, não do agente\):/.test(resumo), 'faltou o título da seção')
  assert(resumo.includes('documentacao-da-verdade: escritos=7 itens=2 commit=sim falha=não naoEscritos=0 foraDaSpec=0 prometidoNaoEscrito=0 caminhos=docs/x.md'), `linha da verdade:\n${resumo}`)
  assert(!resumo.includes('p'.repeat(81)), 'caminho tem de ser cortado em 80 caracteres')
  assert(resumo.split('caminhos=')[1].split('\n')[0].split(', ').length === 5, 'até 5 caminhos')
  for (const trecho of ['documentacao-feita: arquivos=1', 'ambiente-derrubado: limpo=true', 'merge-de-ensaio: ok=true repositorios=2', 'publicacao-de-ensaio: ok=true rodaram=18 simulados=5 falharam=0', 'documentador-de-ensaio: rodou=true tetoEstourado=false repo-a=escrito']) {
    assert(resumo.includes(trecho), `faltou "${trecho}"`)
  }
  assert(!resumo.includes('SEGREDO-LIVRE'), 'o texto livre do ambiente-derrubado vazou')
  assert(/tipo=gate-merge respostaMs=\d+ respondidoPor=duble/.test(resumo), 'o cartão do merge tem de estar em PERGUNTAS')
  assert(!montarResumoCompacto(EVENTOS, ATIVIDADE_JSON).includes('FECHAMENTO ('), 'sem evento de fechamento a seção não sai')
})

await verificar('numeros: o tempo corrido acompanha o recorte novo (vai até o aviso, não até o início da conclusão)', () => {
  const antes = numerosDaAtividade(RODADA_SEM_AVISO_FINAL.slice(0, 4), ATIVIDADE_JSON).texto
  const depois = numerosDaAtividade(recortarEventosDaAtividade(COM_AVISO_DA_RODADA, 'r-1'), ATIVIDADE_JSON).texto
  const min = (t) => Number(t.match(/tempo corrido: ([\d.,]+) min/)[1].replace(',', '.'))
  assert(min(depois) > min(antes), `corrido antes ${min(antes)} depois ${min(depois)}`)
})

await verificar('montarPrompt: com gabarito, documentação/merge/derrubada se confere no FECHAMENTO e ausência é não verificável', () => {
  const p = montarPrompt('r', { gabarito: { referencia: 'x', texto: '- **FEC-1.** x' } })
  assert(/seção FECHAMENTO e em PERGUNTAS AO JEAN/.test(p) && /nunca "não cumprido"/.test(p), 'faltou a regra')
})

// 28/11/2026 (o parágrafo PROVA): quatro atividades da semana tiveram critério de tela/API provado "pelo código" porque o preview não subia, a QA
// foi dispensada e o juiz deu 8,1 a 8,4 sem saber. Fixtures inventadas (nenhum dado de cliente); o formato é o de verdade.
const specDaProva = (provas, extra = {}) => ({
  tipo: 'desenvolvimento',
  criterios: provas.map(([id, provaPor]) => ({ id, texto: `critério ${id}`, provaPor })),
  aprovadaEm: em(100),
  ...extra
})
const escreverSpecEv = (provas, seg) => ({
  event: 'ferramenta-inicio',
  toolUseId: `es-${seg}`,
  nome: 'mcp__arquiteta__escrever_spec',
  input: { criterios: provas.map(([id, provaPor]) => ({ id, texto: `critério ${id}`, provaPor })) },
  em: em(seg)
})
const PROVAS_ORIGINAIS = [['C1', 'tela'], ['C2', 'tela'], ['C3', 'api'], ['C4', 'codigo']]
const EVENTOS_PREVIEW_QUEBRADO = [
  escreverSpecEv([['C1', 'codigo']], 10),
  escreverSpecEv(PROVAS_ORIGINAIS, 50),
  { event: 'ferramenta-inicio', toolUseId: 'p1', nome: 'mcp__arquiteta__subir_preview', input: {}, em: em(200) },
  { event: 'ferramenta-resultado', toolUseId: 'p1', nome: 'mcp__arquiteta__subir_preview', ok: false, resumo: 'Preview: falhou: composer install saiu com código 127 · exec failed', em: em(210) },
  { event: 'ferramenta-inicio', toolUseId: 'p2', nome: 'mcp__arquiteta__subir_preview', input: {}, em: em(300) },
  { event: 'ferramenta-resultado', toolUseId: 'p2', nome: 'mcp__arquiteta__subir_preview', ok: false, resumo: 'Preview: falhou: composer install saiu com código 127 · exec failed', em: em(310) },
  { event: 'ferramenta-inicio', toolUseId: 't1', nome: 'mcp__arquiteta__responder_triagem', input: { decisao: 'jean', criterios_por_codigo: ['C1', 'C2', 'C3'] }, em: em(400) },
  { event: 'ferramenta-resultado', toolUseId: 't1', nome: 'mcp__arquiteta__responder_triagem', ok: true, resumo: 'ok', em: em(401) }
]
// O spec.json de hoje já está reescrito pela triagem: tudo `codigo`.
const SPEC_DEPOIS_DA_TROCA = specDaProva([['C1', 'codigo'], ['C2', 'codigo'], ['C3', 'codigo'], ['C4', 'codigo']])
const ATIVIDADE_SEM_QA = { slug: 'fixture-prova', estado: 'concluida', tipo: 'desenvolvimento', triagens: 1, qa: { exigida: false, motivo: 'o dono passou todos os critérios para prova pelo código na triagem t-1', rodada: 0 } }
const paragrafoProva = (texto) => texto.slice(texto.indexOf('PROVA ('))

await verificar('PROVA: tela/API trocados para código por falha do ambiente e QA dispensada — o bloco diz quantos ficaram sem prova, por quê e de quem foi a decisão', () => {
  const r = numerosDaAtividade(EVENTOS_PREVIEW_QUEBRADO, ATIVIDADE_SEM_QA, { spec: SPEC_DEPOIS_DA_TROCA, qa: null, triagem: { resposta: { decisao: 'jean' } } })
  const p = paragrafoProva(r.texto)
  assert(/por tela: 2, por API: 1, por código: 1/.test(p), `a SPEC original (último escrever_spec antes da aprovação) deveria dar 2/1/1:\n${p}`)
  assert(/prova EXECUTADA[^\n]*: 0 de 3/.test(p), `0 de 3 executados:\n${p}`)
  assert(/SEM prova executada: 3 \(3 trocados para prova por código: C1, C2, C3\)/.test(p), `3 sem prova por troca:\n${p}`)
  assert(/QA: dispensada, nenhuma rodada; motivo gravado: "o dono passou todos/.test(p), `motivo da dispensa:\n${p}`)
  assert(/subir_preview chamado 2 vezes, falhou 2; causa registrada como do ambiente/.test(p), `preview do ambiente:\n${p}`)
  assert(/decidida por: o dono \(decisao "jean"\) em 3/.test(p), `quem decidiu:\n${p}`)
  assert(r.prova.semProvaExecutada === 3 && r.prova.comProvaExecutada === 0 && r.prova.causaDoAmbiente === true && r.prova.trocaDecididaPor.jean === 3, `objeto da prova: ${JSON.stringify(r.prova)}`)
  assert(r.prova.qa.dispensada === true && r.prova.preview.falhas === 2, `qa/preview no objeto: ${JSON.stringify(r.prova)}`)
  // O parágrafo vai ao resumo que o modelo lê, e o resumo continua sem texto de conversa.
  assert(montarResumoCompacto(EVENTOS_PREVIEW_QUEBRADO, ATIVIDADE_SEM_QA, { spec: SPEC_DEPOIS_DA_TROCA }).includes('SEM prova executada: 3'), 'o resumo compacto deveria trazer o parágrafo')
})

await verificar('PROVA: falha do preview sem 127 nem classificação da QA fica com a causa "não medida" (nunca chutada como do ambiente)', () => {
  const evs = EVENTOS_PREVIEW_QUEBRADO.map((e) => (e.event === 'ferramenta-resultado' && e.nome.endsWith('subir_preview') ? { ...e, resumo: 'Preview: falhou: tempo esgotado' } : e))
  const r = numerosDaAtividade(evs, ATIVIDADE_SEM_QA, { spec: SPEC_DEPOIS_DA_TROCA })
  assert(/falhou 2; causa não medida/.test(r.texto), r.texto)
  assert(r.prova.causaDoAmbiente === false, 'não pode afirmar ambiente')
})

await verificar('PROVA: QA que rodou e provou tudo — nada sem prova, rodadas e veredito dizem o que houve', () => {
  const provas = [['C1', 'tela'], ['C2', 'api'], ['C3', 'codigo']]
  const evs = [escreverSpecEv(provas, 5), { event: 'qa-veredito', veredito: 'aprovado', rodada: 2, em: em(500) }]
  const qa = { rodada: 2, veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'passou' }, { id: 'C2', resultado: 'passou' }] }
  const r = numerosDaAtividade(evs, { estado: 'concluida', qa: { exigida: true, rodada: 2, ultimoVeredito: 'aprovado' } }, { spec: specDaProva(provas), qa })
  const p = paragrafoProva(r.texto)
  assert(/prova EXECUTADA[^\n]*: 2 de 2/.test(p), p)
  assert(!/SEM prova executada/.test(p) && !/decidida por/.test(p), `não pode acusar nada:\n${p}`)
  assert(/QA: rodou, 2 rodadas, último veredito: aprovado/.test(p), p)
  assert(r.prova.semProvaExecutada === 0 && r.prova.qa.rodadas === 2, JSON.stringify(r.prova))
})

await verificar('PROVA: QA rodou mas o critério ficou nao-testavel-aqui, falhou ou não consta do qa.json — cada um conta no seu motivo', () => {
  const provas = [['C1', 'tela'], ['C2', 'tela'], ['C3', 'api'], ['C4', 'api']]
  const qa = { rodada: 1, criterios: [{ id: 'C1', resultado: 'passou' }, { id: 'C2', resultado: 'nao-testavel-aqui' }, { id: 'C3', resultado: 'falhou' }] }
  const r = numerosDaAtividade([escreverSpecEv(provas, 5)], { estado: 'concluida', qa: { exigida: true, rodada: 1, classificacoes: [{ rodada: 1, id: 'C2', causa: 'ambiente' }] } }, { spec: specDaProva(provas), qa })
  const p = paragrafoProva(r.texto)
  assert(/: 1 de 4/.test(p) && /SEM prova executada: 3/.test(p), p)
  assert(/1 não provados ou não testáveis na QA: C2/.test(p) && /1 falhou na QA: C3/.test(p) && /1 a QA rodou e o critério não consta do qa\.json: C4/.test(p), p)
  assert(/a QA classificou como causa do AMBIENTE: C2/.test(p), p)
  assert(!/decidida por/.test(p), 'sem troca, sem decisão')
})

await verificar('PROVA: critério de tela tirado da SPEC depois da aprovação conta como tirado', () => {
  const r = numerosDaAtividade([escreverSpecEv([['C1', 'tela'], ['C2', 'tela']], 5)], { estado: 'concluida', qa: { exigida: true, rodada: 1 } }, { spec: specDaProva([['C1', 'tela']]), qa: { rodada: 1, criterios: [{ id: 'C1', resultado: 'passou' }] } })
  assert(/1 tirados da SPEC: C2/.test(r.texto) && r.prova.semProva.tirado === 1, r.texto)
})

await verificar('PROVA: atividade só de código — o parágrafo diz que não há o que cobrar e não acusa nada', () => {
  const provas = [['C1', 'codigo'], ['C2', 'codigo']]
  const r = numerosDaAtividade([escreverSpecEv(provas, 5)], { estado: 'concluida', qa: { exigida: false, motivo: 'só código', rodada: 0 } }, { spec: specDaProva(provas) })
  const p = paragrafoProva(r.texto)
  assert(/por tela: 0, por API: 0, por código: 2/.test(p) && /nenhum critério de tela ou API/.test(p), p)
  assert(!/SEM prova|menos prova|decidida por/.test(p), `não pode acusar:\n${p}`)
  assert(r.prova.telaOuApi === 0 && r.prova.semProvaExecutada === 0, JSON.stringify(r.prova))
})

await verificar('PROVA: arquivos faltando ou tortos — sai "não medido", sem quebrar', () => {
  for (const arquivos of [null, {}, { spec: 'torto', qa: [], triagem: 7 }, { spec: { criterios: 'x' } }, { spec: { criterios: [null, 3, { id: 5 }, { id: 'C1', provaPor: 'xx' }] } }]) {
    const r = numerosDaAtividade([{ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__ler', input: null, em: em(0) }], { qa: 'torta' }, arquivos)
    assert(/PROVA \([^)]*\): não medido/.test(r.texto), `deveria sair "não medido" com ${JSON.stringify(arquivos)}:\n${paragrafoProva(r.texto)}`)
    assert(r.prova.medido === false, 'objeto sem medição')
  }
  // Eventos tortos e atividade ausente também não quebram.
  const r = numerosDaAtividade([{ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__escrever_spec', input: { criterios: 'x' }, em: em(0) }, null, 4].filter(Boolean), null, undefined)
  assert(/não medido/.test(r.texto), 'sem spec: não medido')
  // Só o spec.json (sem os eventos do escrever_spec): mede, e avisa que a SPEC é a de hoje e que a troca não aparece.
  const so = numerosDaAtividade([], { estado: 'concluida', qa: { exigida: true, rodada: 1 } }, { spec: specDaProva([['C1', 'tela']]), qa: { rodada: 1, criterios: [{ id: 'C1', resultado: 'passou' }] } })
  assert(/spec\.json de hoje/.test(so.texto) && so.prova.origemDaSpec === 'spec.json' && so.prova.comProvaExecutada === 1, so.texto)
  // QA sem nenhum registro: não afirma que foi dispensada.
  const semQa = numerosDaAtividade([escreverSpecEv([['C1', 'tela']], 5)], null, { spec: specDaProva([['C1', 'tela']]) })
  assert(/QA: não medido/.test(semQa.texto) && semQa.prova.semProva.semQa === 0 && semQa.prova.semProva.semRegistro === 1, semQa.texto)
})

await verificar('PROVA: as instruções do juiz trazem a regra (sem prova pesa, causa do ambiente não é erro do agente, nota não é a de provada)', () => {
  const p = montarPrompt('resumo qualquer')
  assert(/PROVA DA SPEC/.test(p) && /SEM prova executada pesa na nota de quem fechou/.test(p), 'faltou a regra')
  assert(/NÃO é erro do agente/.test(p) && /não\s+pode ser a de uma atividade provada/.test(p), 'faltou a ressalva do ambiente/dono')
  assert(/dizendo QUANTOS ficaram sem prova e POR QUÊ/.test(p), 'o resumo tem de dizer quantos e por quê')
  // O desconto é da plataforma, na média: o modelo não baixa dimensão que mede outra coisa (a condução foi limpa, a prova é que faltou).
  assert(/ela limita a MÉDIA a 7,5 quando metade ou mais/.test(p) && /a 7,0 quando foram todos/.test(p) && /Não baixe as dimensões para compensar/.test(p), 'faltou dizer que o teto é da plataforma')
  assert(!/dimensão \(e\) não passa de/.test(p), 'o teto por dimensão saiu: a (e) mede a honestidade do relato, não a prova')
})

await verificar('PROVA: o teto da nota final (todos sem prova 7,0; metade ou mais 7,5; menos que isso, ou sem critério de tela e API, nenhum)', () => {
  assert(TETO_SEM_PROVA_NENHUMA === 7.0 && TETO_COM_MEIA_PROVA === 7.5, 'os dois tetos')
  assert(tetoDaProva(8, 8) === 7.0 && tetoDaProva(1, 1) === 7.0, 'todos sem prova')
  assert(tetoDaProva(8, 4) === 7.5 && tetoDaProva(3, 2) === 7.5, 'metade ou mais')
  assert(tetoDaProva(8, 3) === null && tetoDaProva(8, 0) === null && tetoDaProva(0, 0) === null, 'menos da metade, tudo provado ou nada a provar: sem teto')
  assert(tetoDaProva(undefined, 2) === null && tetoDaProva(4, NaN) === null, 'número torto não vira teto')
  // Os números do parágrafo carregam o teto: 8 de tela, todos trocados para código, e a que provou tudo.
  const quebrado = numerosDaAtividade(EVENTOS_PREVIEW_QUEBRADO, ATIVIDADE_SEM_QA, { spec: SPEC_DEPOIS_DA_TROCA })
  assert(quebrado.prova.teto === 7.0 && quebrado.teto === null, `prova.teto: ${JSON.stringify(quebrado.prova)}`)
  const provada = numerosDaAtividade([], { estado: 'concluida', qa: { exigida: true, rodada: 1 } }, { spec: specDaProva([['C1', 'tela']]), qa: { rodada: 1, criterios: [{ id: 'C1', resultado: 'passou' }] } })
  assert(provada.prova.teto === null, 'atividade provada não tem teto')
})

await verificar('PROVA: iniciarJuiz lê spec.json/qa.json/triagem.json da pasta e grava o objeto no atividade.json.juiz e no juiz.json', async () => {
  const raiz = join(tmpdir(), `mikoshi-teste-juiz-prova-${process.pid}-${Date.now()}`)
  const pasta = join(raiz, 'backlog', 'g28-juiz-prova')
  mkdirSync(pasta, { recursive: true })
  const evs = [...EVENTOS_PREVIEW_QUEBRADO, { event: 'ferramenta-inicio', toolUseId: 'fim', nome: 'mcp__arquiteta__concluir_atividade', em: em(600) }]
  writeFileSync(join(pasta, 'sessao.jsonl'), evs.map((e) => JSON.stringify(e)).join('\n') + '\n')
  writeFileSync(join(pasta, 'atividade.json'), `${JSON.stringify({ ...ATIVIDADE_SEM_QA, slug: 'g28-juiz-prova', titulo: 't', fases: [], teste: { referencia: 'ref-fixture' } })}\n`)
  writeFileSync(join(pasta, 'spec.json'), `${JSON.stringify(SPEC_DEPOIS_DA_TROCA)}\n`)
  writeFileSync(join(pasta, 'triagem.json'), '{ torto')
  let promptVisto = ''
  const juiz = iniciarJuiz({
    home: null,
    emitir: () => {},
    queryFn: ({ prompt }) => {
      promptVisto = prompt
      return queryFnFake(RESPOSTA_VALIDA)({ prompt })
    },
    pastaDeReferencias: pastaDeReferenciasTemporaria('prova')
  })
  await juiz.aoProcessoFim({ pasta, slug: 'g28-juiz-prova', estado: 'concluida' })
  await juiz.fechar()
  assert(promptVisto.includes('SEM prova executada: 3'), 'o modelo tem de receber o parágrafo com os arquivos da pasta')
  const a = JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8'))
  assert(a.juiz?.prova?.semProvaExecutada === 3 && a.juiz.prova.qa.dispensada === true, `prova no atividade.json.juiz: ${JSON.stringify(a.juiz)}`)
  const j = JSON.parse(readFileSync(join(pasta, 'juiz.json'), 'utf8'))
  assert(j.prova?.semProvaExecutada === 3, `prova no juiz.json: ${JSON.stringify(j.prova)}`)
  // O teto vale no código: as dimensões ficam como o modelo deu (a condução não foi o problema) e a média desce a 7,0, com o porquê escrito.
  assert(a.juiz.nota === TETO_SEM_PROVA_NENHUMA && a.juiz.notaDoModelo > TETO_SEM_PROVA_NENHUMA && a.juiz.teto === TETO_SEM_PROVA_NENHUMA && a.juiz.tetoPor === 'prova', `nota limitada pela prova: ${JSON.stringify({ nota: a.juiz.nota, modelo: a.juiz.notaDoModelo, teto: a.juiz.teto, por: a.juiz.tetoPor })}`)
  assert(Math.abs(mediaNotas(a.juiz.dimensoes) - a.juiz.notaDoModelo) < 1e-9, 'as dimensões não são mexidas pelo teto')
  assert(j.nota === TETO_SEM_PROVA_NENHUMA && j.tetoPor === 'prova', `juiz.json com o teto: ${JSON.stringify({ nota: j.nota, por: j.tetoPor })}`)
  const md = readFileSync(join(pasta, 'JUIZ.md'), 'utf8')
  assert(md.includes('Limitada pelo teto de 7.0/10') && md.includes('3 de 3 critérios de tela ou API terminaram sem prova executada'), `JUIZ.md diz por quê: ${md.slice(-400)}`)
  rmSync(raiz, { recursive: true, force: true })
})

if (falhou > 0) {
  console.log(`FALHOU: ${falhou} verificação(ões) com erro`)
  process.exit(1)
} else {
  console.log('OK: juiz.mjs nunca vaza texto de conversa, rejeita nota fora de 0–10, grava JUIZ.md/atividade.json.juiz, e sobrevive a erro')
}
