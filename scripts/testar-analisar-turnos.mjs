#!/usr/bin/env node
/**
 * TESTE SECO de `scripts/analisar-turnos.mjs` (G.15 (0),
 * docs/G15-VELOCIDADE-DA-COMUNICACAO.md §7) — prova a matemática do script
 * de análise sem precisar rodar a Mikoshi de verdade (o pedido explícito:
 * "NÃO faça prova com o modelo real, custa dinheiro").
 *
 * Cobre, em ordem:
 *  (1) `mediana`/`percentil` contra amostras com resultado conhecido de cabeça.
 *  (2) `juntarPorTurno`: `turno` ganha `contextoTotalTokens` do `uso-contexto`
 *      e `trocasDeModelo` do `roteador` do MESMO `turnoId`; um `turno` sem
 *      `turnoId` (log de antes desta instrumentação) cai em `semId`, não é
 *      descartado.
 *  (3) `correlacaoSpearman`/`buckets`: uma relação monotônica clara (mais
 *      tokens de entrada, mais tempo até o 1º token) dá rho perto de 1 e
 *      buckets crescentes; nenhuma variação numa coluna dá `null`, não erro.
 *  (4) `analisar()` fim a fim contra um fixture sintético — checa os números
 *      do relatório, não o texto formatado.
 *  (5) o "sem dados" com elegância: um log SEM nenhum dos campos novos (o
 *      formato de antes desta instrumentação) não quebra `analisar()`/
 *      `formatarRelatorio()`, e o texto avisa "sem dados" em vez de `NaN`.
 *  (6) `regraDeDecisao` nos três ramos (sem dado, cache não pega, cache pega
 *      mas ainda lento, cache pega e já está rápido).
 *
 * Rode com `npm run test:analisar-turnos`.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  analisar,
  buckets,
  correlacaoSpearman,
  formatarRelatorio,
  juntarPorTurno,
  lerEventos,
  mediana,
  percentil,
  regraDeDecisao
} from './analisar-turnos.mjs'

let falhou = 0
function verificar(nome, fn) {
  try {
    fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}
function assertPerto(valor, esperado, tolerancia, mensagem) {
  assert(
    valor !== null && Math.abs(valor - esperado) <= tolerancia,
    `${mensagem} (esperava perto de ${esperado}, veio ${valor})`
  )
}

const DIR_TESTE = mkdtempSync(join(tmpdir(), 'mikoshi-analisar-turnos-'))

function escreverJsonl(nome, eventos) {
  const caminho = join(DIR_TESTE, nome)
  writeFileSync(caminho, eventos.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')
  return caminho
}

// (1) mediana/percentil --------------------------------------------------

verificar('mediana de amostra ímpar', () => {
  assert(mediana([5, 1, 3]) === 3, 'mediana de [5,1,3] deveria ser 3')
})
verificar('mediana de amostra par', () => {
  assert(mediana([1, 2, 3, 4]) === 2.5, 'mediana de [1,2,3,4] deveria ser 2,5')
})
verificar('mediana de amostra vazia é null, não NaN', () => {
  assert(mediana([]) === null, 'mediana([]) deveria ser null')
})
verificar('percentil 90 nearest-rank de 1..10', () => {
  // ceil(0,9*10)=9 → 9º menor (1-based) de [1..10] é 9.
  assert(percentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90) === 9, 'p90 de 1..10 deveria ser 9')
})
verificar('percentil de amostra vazia é null', () => {
  assert(percentil([], 90) === null, 'percentil([], 90) deveria ser null')
})
verificar('mediana/percentil ignoram valores não-numéricos', () => {
  assert(mediana([1, undefined, 3, null, NaN]) === 2, 'deveria filtrar undefined/null/NaN antes de calcular')
})

// (2) juntarPorTurno -------------------------------------------------------

verificar('juntarPorTurno acrescenta contextoTotalTokens e trocasDeModelo do mesmo turnoId', () => {
  const eventos = [
    { event: 'turno', turnoId: 't1', modelo: 'claude-haiku-4-5', duracaoMs: 2000, primeiroTokenMs: 1800, entrada: 40000, cacheLido: 35000 },
    { event: 'uso-contexto', turnoId: 't1', tokens: 51000, janela: 80000 },
    { event: 'roteador', turnoId: 't1', de: 'claude-sonnet-5', para: 'claude-haiku-4-5', motivo: 'padrão leve' }
  ]
  const { turnos, comId, semId } = juntarPorTurno(eventos)
  assert(comId === 1 && semId === 0, `esperava 1 com id e 0 sem id, veio comId=${comId} semId=${semId}`)
  assert(turnos.length === 1, 'esperava 1 turno junto')
  assert(turnos[0].contextoTotalTokens === 51000, 'contextoTotalTokens deveria vir do uso-contexto do mesmo turnoId')
  assert(turnos[0].trocasDeModelo.length === 1, 'trocasDeModelo deveria trazer o roteador do mesmo turnoId')
})

verificar('juntarPorTurno não descarta turno sem turnoId (log de antes da instrumentação)', () => {
  const eventos = [
    { event: 'turno', modelo: 'claude-haiku-4-5', duracaoMs: 3000 }, // sem turnoId — formato antigo
    { event: 'uso-contexto', turnoId: 't1', tokens: 51000 } // não deveria se juntar a nada
  ]
  const { turnos, comId, semId } = juntarPorTurno(eventos)
  assert(comId === 0 && semId === 1, `esperava 0 com id e 1 sem id, veio comId=${comId} semId=${semId}`)
  assert(turnos.length === 1 && turnos[0].contextoTotalTokens === undefined, 'turno sem turnoId não deveria ganhar contextoTotalTokens')
})

verificar('juntarPorTurno ignora eventos que não são turno/uso-contexto/roteador', () => {
  const eventos = [
    { event: 'session-init', model: 'claude-haiku-4-5' },
    { event: 'turno', turnoId: 't1', modelo: 'claude-haiku-4-5', duracaoMs: 1000 }
  ]
  const { turnos } = juntarPorTurno(eventos)
  assert(turnos.length === 1, 'só o evento turno deveria virar um registro')
})

// (3) correlacaoSpearman / buckets -----------------------------------------

verificar('correlacaoSpearman perto de 1 numa relação monotônica clara', () => {
  const pares = [
    [10000, 500],
    [20000, 900],
    [40000, 1800],
    [60000, 2600],
    [80000, 3500]
  ]
  const rho = correlacaoSpearman(pares)
  assertPerto(rho, 1, 0.01, 'relação estritamente crescente deveria dar rho = 1 (Spearman é por RANK, não por valor)')
})

verificar('correlacaoSpearman é null sem variação numa coluna (não quebra, não mente)', () => {
  const pares = [
    [100, 500],
    [100, 900],
    [100, 300]
  ]
  assert(correlacaoSpearman(pares) === null, 'x constante não tem como correlacionar — deveria ser null, não NaN')
})

verificar('correlacaoSpearman é null com menos de 2 pontos', () => {
  assert(correlacaoSpearman([]) === null, 'sem pares deveria ser null')
  assert(correlacaoSpearman([[1, 2]]) === null, 'um par só deveria ser null')
})

verificar('buckets agrupa por faixa de x e a mediana de y cresce junto', () => {
  const pares = [
    [10000, 500],
    [15000, 600],
    [40000, 1800],
    [45000, 2000],
    [70000, 3200],
    [75000, 3400],
    [90000, 4000],
    [95000, 4200]
  ]
  const grupos = buckets(pares, 4)
  assert(grupos.length === 4, `esperava 4 buckets, veio ${grupos.length}`)
  for (let i = 1; i < grupos.length; i++) {
    assert(
      grupos[i].medianaY >= grupos[i - 1].medianaY,
      `bucket ${i} deveria ter mediana >= bucket anterior (dados são monotônicos): ${JSON.stringify(grupos)}`
    )
  }
})

verificar('buckets de lista vazia é lista vazia', () => {
  assert(buckets([], 4).length === 0, 'buckets([]) deveria ser []')
})

// (4) analisar() fim a fim, fixture sintético -------------------------------

function fixtureSintetico() {
  const eventos = []
  // 5 turnos haiku: entrada/cacheLido crescendo junto com primeiroTokenMs —
  // a correlação que a hipótese do doc G.15 prevê, para provar que o script
  // DETECTARIA se ela existisse de verdade no log real.
  const haiku = [
    { entrada: 28000, cacheLido: 26000, primeiroTokenMs: 900, duracaoMs: 2200 },
    { entrada: 45000, cacheLido: 40000, primeiroTokenMs: 1600, duracaoMs: 3100 },
    { entrada: 62000, cacheLido: 55000, primeiroTokenMs: 2400, duracaoMs: 4300 },
    { entrada: 70000, cacheLido: 60000, primeiroTokenMs: 3100, duracaoMs: 5200 },
    { entrada: 79000, cacheLido: 68000, primeiroTokenMs: 5500, duracaoMs: 13487 }
  ]
  haiku.forEach((t, i) => {
    const turnoId = `haiku-${i}`
    eventos.push({
      event: 'turno',
      turnoId,
      modelo: 'claude-haiku-4-5',
      duracaoMs: t.duracaoMs,
      primeiroTokenMs: t.primeiroTokenMs,
      entrada: t.entrada,
      saida: 200,
      cacheEscrito: 500,
      cacheLido: t.cacheLido,
      contextoChars: 900
    })
    eventos.push({ event: 'uso-contexto', turnoId, tokens: t.entrada + 900, janela: 80000 })
  })
  // 2 turnos opus, sem dado de cache (turno interrompido antes do 'result' —
  // acontece de verdade, ver `finalizar()`/caminho de 'error' em turno.ts).
  eventos.push({ event: 'turno', turnoId: 'opus-1', modelo: 'claude-opus-5', duracaoMs: 8350, erro: 'interrompido' })
  eventos.push({ event: 'turno', turnoId: 'opus-2', modelo: 'claude-opus-5', duracaoMs: 19110, primeiroTokenMs: 17000, entrada: 90000, cacheLido: 10000 })
  // 1 turno de antes desta instrumentação — sem turnoId, sem os campos novos.
  eventos.push({ event: 'turno', modelo: 'claude-sonnet-5', duracaoMs: 11676 })
  eventos.push({ event: 'roteador', turnoId: 'haiku-2', de: 'claude-sonnet-5', para: 'claude-haiku-4-5', motivo: 'padrão leve' })
  eventos.push({
    event: 'prompt-anatomia',
    ts: '2026-09-11 09:00:00',
    promptTotalChars: 18000,
    regrasFixasChars: 9000,
    blocoMemoriaChars: 6000,
    blocoMemoriaPartes: { perfil: 1200, diario: 3500, procedimentos: 900, projetos: 400 },
    personaChars: 2000,
    secaoProjetosChars: 1000,
    numServidoresMcp: 2,
    estimativaTokensPrompt: 5143
  })
  return eventos
}

verificar('analisar() conta turnos com/sem turnoId corretamente', () => {
  const relatorio = analisar(fixtureSintetico())
  assert(relatorio.totalTurnos === 8, `esperava 8 turnos (5 haiku + 2 opus + 1 sem id), veio ${relatorio.totalTurnos}`)
  assert(relatorio.turnosComId === 7, `esperava 7 com turnoId, veio ${relatorio.turnosComId}`)
  assert(relatorio.turnosSemId === 1, `esperava 1 sem turnoId, veio ${relatorio.turnosSemId}`)
})

verificar('analisar() calcula mediana/p90 por modelo separadamente', () => {
  const relatorio = analisar(fixtureSintetico())
  const haiku = relatorio.porModelo.find((m) => m.modelo === 'claude-haiku-4-5')
  assert(haiku, 'deveria haver uma linha para claude-haiku-4-5')
  assert(haiku.n === 5, `esperava 5 turnos haiku, veio ${haiku.n}`)
  assert(haiku.primeiroTokenN === 5, 'todos os 5 turnos haiku têm primeiroTokenMs')
  assertPerto(haiku.primeiroTokenMedianaMs, 2400, 0.01, 'mediana de [900,1600,2400,3100,5500] é 2400')
  assertPerto(haiku.duracaoMedianaMs, 4300, 0.01, 'mediana de duracaoMs haiku')

  const opus = relatorio.porModelo.find((m) => m.modelo === 'claude-opus-5')
  assert(opus.n === 2, `esperava 2 turnos opus, veio ${opus.n}`)
  assert(opus.primeiroTokenN === 1, 'só 1 dos 2 turnos opus tem primeiroTokenMs (o outro foi interrompido)')
})

verificar('analisar() calcula proporção de cache hit e a razão cacheLido/entrada', () => {
  const relatorio = analisar(fixtureSintetico())
  // 6 turnos com dado de token (5 haiku + opus-2); todos com cacheLido > 0.
  assert(relatorio.cache.comDadosDeToken === 6, `esperava 6, veio ${relatorio.cache.comDadosDeToken}`)
  assert(relatorio.cache.comCacheHit === 6, `esperava 6 com cache hit, veio ${relatorio.cache.comCacheHit}`)
  assert(relatorio.cache.proporcaoCacheHit === 1, 'todos os turnos com dado tinham cacheLido > 0')
})

verificar('analisar() encontra correlação positiva entre entrada e primeiroTokenMs no fixture crescente', () => {
  const relatorio = analisar(fixtureSintetico())
  const c = relatorio.correlacoes.entradaXPrimeiroToken
  assert(c.n === 6, `esperava 6 pares, veio ${c.n}`)
  assert(c.spearman > 0.8, `esperava rho alto (dados construídos crescentes juntos), veio ${c.spearman}`)
})

verificar('analisar() liga contextoTotalTokens (via uso-contexto) para os turnos que têm', () => {
  const relatorio = analisar(fixtureSintetico())
  const c = relatorio.correlacoes.contextoTotalXPrimeiroToken
  // Só os 5 turnos haiku têm 'uso-contexto' no fixture.
  assert(c.n === 5, `esperava 5 pares (só os haiku têm uso-contexto no fixture), veio ${c.n}`)
})

verificar('analisar() traz a anatomia do prompt do log', () => {
  const relatorio = analisar(fixtureSintetico())
  assert(relatorio.anatomias.length === 1, 'esperava 1 registro de prompt-anatomia')
  assert(relatorio.anatomias[0].blocoMemoriaPartes.diario === 3500, 'blocoMemoriaPartes deveria vir intacto')
})

verificar('formatarRelatorio() não quebra e produz texto legível para o fixture', () => {
  const relatorio = analisar(fixtureSintetico())
  const texto = formatarRelatorio(relatorio, { data: '2026-09-11', caminho: 'fixture', existeArquivo: true })
  assert(typeof texto === 'string' && texto.length > 0, 'deveria produzir texto')
  assert(!texto.includes('NaN'), 'nunca deveria vazar NaN para o relatório')
  assert(texto.includes('claude-haiku-4-5'), 'deveria listar o modelo haiku')
})

// (5) "sem dados" com elegância — log de ANTES desta instrumentação --------

verificar('lerEventos + analisar + formatarRelatorio contra um log SEM nenhum campo novo', () => {
  const eventos = [
    { event: 'session-init', model: 'claude-haiku-4-5' },
    { event: 'turno', modelo: 'claude-haiku-4-5', duracaoMs: 2484, custoDoTurno: 0.01 },
    { event: 'turno', modelo: 'claude-opus-5', duracaoMs: 19110, custoDoTurno: 0.3 },
    { event: 'uso-contexto', tokens: 50881, janela: 80000 } // sem turnoId — formato de antes do G.15 (0)
  ]
  const caminho = escreverJsonl('log-antigo.jsonl', eventos)
  const lidos = lerEventos(caminho)
  assert(lidos.length === 4, `esperava reler as 4 linhas, veio ${lidos.length}`)

  const relatorio = analisar(lidos)
  assert(relatorio.totalTurnos === 2, 'os 2 turnos deveriam aparecer mesmo sem turnoId')
  assert(relatorio.turnosSemId === 2, 'os 2 deveriam cair em semId')
  assert(relatorio.cache.comDadosDeToken === 0, 'sem entrada/cacheLido no fixture — 0 turnos com dado de token')
  assert(relatorio.primeiroTokenGeral.n === 0, 'nenhum turno tem primeiroTokenMs neste fixture')

  const texto = formatarRelatorio(relatorio, { data: '2026-09-10', caminho, existeArquivo: true })
  assert(!texto.includes('NaN') && !texto.includes('undefined'), 'não deveria vazar NaN/undefined')
  assert(texto.includes('sem dados de primeiro token ainda'), 'deveria avisar "sem dados de primeiro token" com elegância')
  assert(texto.includes('sem dados de tokens/cache ainda'), 'deveria avisar "sem dados de tokens/cache" com elegância')
})

verificar('lerEventos de arquivo inexistente devolve lista vazia, não erro', () => {
  const lidos = lerEventos(join(DIR_TESTE, 'nao-existe.jsonl'))
  assert(Array.isArray(lidos) && lidos.length === 0, 'arquivo ausente deveria virar [] silenciosamente')
})

verificar('lerEventos ignora linha corrompida sem derrubar as outras', () => {
  const caminho = join(DIR_TESTE, 'log-corrompido.jsonl')
  writeFileSync(caminho, '{"event":"turno","modelo":"x"}\n{linha quebrada\n{"event":"turno","modelo":"y"}\n', 'utf8')
  const lidos = lerEventos(caminho)
  assert(lidos.length === 2, `esperava ignorar só a linha quebrada e ler 2, veio ${lidos.length}`)
})

// (6) regraDeDecisao nos ramos --------------------------------------------

verificar('regraDeDecisao: sem dado de token', () => {
  const veredito = regraDeDecisao({ cache: { comDadosDeToken: 0 }, primeiroTokenGeral: { medianaMs: null } })
  assert(veredito.startsWith('sem dados de tokens/cache'), `veredito inesperado: ${veredito}`)
})

verificar('regraDeDecisao: cache não pega (razão < 50%)', () => {
  const veredito = regraDeDecisao({
    cache: { comDadosDeToken: 10, razaoCacheLidoSobreEntradaMediana: 0.2 },
    primeiroTokenGeral: { medianaMs: 3000 }
  })
  assert(veredito.includes('NÃO está pegando'), `veredito inesperado: ${veredito}`)
  assert(veredito.includes('PREFIXO'), 'deveria apontar a alavanca do prefixo do prompt')
})

verificar('regraDeDecisao: cache pega mas 1º token ainda lento (> 2s)', () => {
  const veredito = regraDeDecisao({
    cache: { comDadosDeToken: 10, razaoCacheLidoSobreEntradaMediana: 0.8 },
    primeiroTokenGeral: { medianaMs: 3000 }
  })
  assert(veredito.includes('TAMANHO do que muda por turno'), `veredito inesperado: ${veredito}`)
})

verificar('regraDeDecisao: cache pega e 1º token já rápido (<= 2s)', () => {
  const veredito = regraDeDecisao({
    cache: { comDadosDeToken: 10, razaoCacheLidoSobreEntradaMediana: 0.8 },
    primeiroTokenGeral: { medianaMs: 1500 }
  })
  assert(veredito.includes('não parece ser o gargalo'), `veredito inesperado: ${veredito}`)
})

rmSync(DIR_TESTE, { recursive: true, force: true })

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log(
  '\nOK: mediana/percentil/Spearman/buckets corretos, junção por turnoId acrescenta uso-contexto/roteador sem descartar turnos sem id, "sem dados" sai elegante contra log antigo, e a régua de decisão cobre os três ramos.'
)
