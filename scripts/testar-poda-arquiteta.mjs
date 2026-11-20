#!/usr/bin/env node
/**
 * TESTE SECO da poda de contexto DA ARQUITETA (item 19,
 * docs/PONTOS-FRACOS-ARQUITETA.md) — `ponte/ponte-arquiteta.mjs` +
 * `src/main/arquiteta.ts`.
 *
 * Irmão de `scripts/testar-poda.mjs` (a mesma prova para `src/main/agent.ts`,
 * G.10.5), mas a arquiteta tem DUAS coisas que a sessão do PC não tem, e as
 * duas são provadas aqui:
 *
 *  - uma JANELA PRÓPRIA (`JANELA_AUTOCOMPACT_ARQUITETA`, 213 mil derivada do gatilho de 150 mil — não reusa os
 *    80 mil de `agent.ts`, ver o comentário dela em `ponte-arquiteta.mjs`);
 *  - um REFORÇO que `agent.ts`/`conversa.ts` não precisam: quando a
 *    compactação resume A SESSÃO INTEIRA sem preservar rabo nenhum, a próxima
 *    ferramenta que a arquiteta chamar carrega um aviso anexado (item 3 do
 *    pedido de 2026-09-10) — porque o estado que importa (o plano aprovado, a
 *    evidência de cada fase) mora em disco (`atividade.json`/`PLAN.md`/
 *    `historico.md`, `src/main/atividades.ts`), não na conversa, mas um
 *    resumo convincente pode fazer a arquiteta ACREDITAR que já sabe o
 *    estado e pular a releitura. Ver o comentário de `contextoFoiPodado` em
 *    `OpcoesArquiteta` (`src/main/arquiteta.ts`) para a defesa completa.
 *
 * Sem rede, sem modelo: `query()` é injetável em `main()`
 * (`ponte/ponte-arquiteta.mjs` exporta `main` só para este teste — produção
 * continua entrando pelo `createInterface(...).on('line', ...)`, que não
 * passa `queryFn`/`ferramentas`/`contratos`/`sair`), mesmo padrão que
 * `src/main/conversa.ts`/`agent.ts` já usam (`ConversaServiceOptions.queryFn`/
 * `AgentServiceOptions.queryFn`). `sair` também é injetável, e é o motivo de
 * `main()` não derrubar o processo do TESTE: em produção `main()` é o corpo
 * inteiro de um `node` de vida curta (um turno, um processo, `process.exit`
 * no fim); aqui vários turnos rodam no mesmo processo `node
 * scripts/testar-poda-arquiteta.mjs`.
 *
 * `ponte/ponte-arquiteta.mjs` já é `.mjs` puro (não passa por esbuild para ir
 * para a VPS — é ele mesmo que roda lá), então importamos direto. Só
 * `src/main/arquiteta.ts` (TypeScript) precisa de bundle, e usamos o MESMO
 * truque de `scripts/testar-travas.mjs`: `servidor.instance._registeredTools[nome]
 * .handler(args, {})` chama a ferramenta de verdade sem montar sessão nenhuma.
 *
 * O que prova, em ordem:
 *  (1) a janela configurada (`configCompactacao()`) liga `autoCompactEnabled`/
 *      `precomputeCompactionEnabled` e fica nos 60 mil documentados no
 *      comentário — acima do custo fixo estimado (14-15 mil) e bem abaixo do
 *      teto de 200 mil.
 *  (2) `compact_boundary` PARCIAL (preserva rabo) vira `contexto-podado` com
 *      antes/depois/removido corretos, sem o alerta.
 *  (3) `compact_boundary` que resume TUDO dispara `contexto-podado-resumiu-tudo`.
 *  (4) a MITIGAÇÃO do item 3: o rastreador liga depois do alerta, a PRÓXIMA
 *      chamada de QUALQUER ferramenta da arquiteta (`estado_da_atividade`,
 *      aqui) chega com o aviso anexado e o evento `contexto-podado-avisado`,
 *      e a chamada SEGUINTE — já consumido — não leva mais nada.
 *  (5) `main()` de ponta a ponta: liga a compactação nas `options` que chegam
 *      em `queryFn`, e os eventos de poda saem no stdout da sessão (o canal
 *      real que `enviar()` usa, não um log em arquivo).
 *  (6) G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4) — `ferramentasPermitidas`:
 *      sem `modo` (o hand-off de sempre) devolve as 22 ferramentas, ciclo
 *      incluso; `'consulta'` devolve só as 3 de leitura, sem nenhuma do ciclo.
 *  (7) G.20 §4 — `main({ modo: 'consulta' })` de ponta a ponta: o
 *      `systemPrompt` que chega a `queryFn` carrega o bloco fixo da consulta,
 *      `allowedTools` fica só com as 3 de leitura, `disallowedTools` leva o
 *      ciclo inteiro, e `maxTurns` é 12 — nada disso aparece sem `modo`.
 *  (8) G.20 §7 (docs/G20-AJUSTES-DE-INTERFACE.md §7) — consulta GERAL
 *      (`projeto.apelido === 'geral'`): `ferramentasPermitidas('consulta', true)`
 *      devolve lista vazia; `main({ modo: 'consulta', projeto: { apelido:
 *      'geral', … } })` de ponta a ponta — `systemPrompt` carrega a frase de
 *      `BLOCO_CONSULTA_GERAL` além do bloco de sempre, `allowedTools` fica
 *      vazio (nenhuma das 3 de leitura, `observar_projeto` incluso), e
 *      `disallowedTools` leva as 3 de leitura JUNTO com o ciclo — uma
 *      consulta comum (`apelido !== 'geral'`) continua com as 3 liberadas.
 *  (9) G.21 §1.4 (docs/G21-EXEC-SPEC-E-PLAN.md §1.4) — `main({ modo:
 *      'exec-plan', documento, plano })` de ponta a ponta: o `systemPrompt`
 *      carrega o bloco fixo (`blocoExecPlan`) com o JSON da SPEC E do plano
 *      embutidos, `allowedTools` continua com as 22 de sempre (ciclo
 *      completo — nada muda aí, ao contrário do modo consulta), e `maxTurns`
 *      não existe (sem teto, o modo normal). `blocoExecSpec` isolada (sem
 *      `main()`) prova o mesmo para `/exec-spec`: o texto fixo e o JSON da
 *      SPEC, sem plano nenhum.
 *
 * Rode com `npm run test:poda-arquiteta`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { comSpecAprovada } from './apoio-spec-aprovada.mjs'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'
// G.25 §12 item 1 (rodada 4f) — `subagentes`, em ponte-arquiteta.mjs, passou
// a ser esta lista inteira (antes era só `['Agent', 'Task']`); os testes que
// conferem `disallowedTools` comparam contra ELA, não contra um número fixo.
import { FERRAMENTAS_DE_HARNESS } from '../ponte/ferramentas-negadas.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

function bundlar(entrada, externos = []) {
  const dir = mkdtempSync(join(DIST_TESTE, 'poda-arquiteta-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: [...externos, ...EXTERNOS_DE_TESTE],
    outfile
  })
  return outfile
}

const {
  configCompactacao,
  configCompactacaoDaSessao,
  janelaDeCompactacao,
  avaliarCompactacao,
  GATILHO_DE_COMPACTACAO_DA_ARQUITETA,
  PISO_DA_JANELA_NO_SDK,
  traduzirContextoPodado,
  criarRastreadorDeCompactacao,
  classificarTexto,
  ferramentasPermitidas,
  blocoExecSpec,
  blocoExecPlan,
  criarOuvinteDoHistoriador,
  resultadoDeFerramenta,
  main
} = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
const { criarFerramentasArquiteta } = await import(
  pathToFileURL(bundlar('src/main/arquiteta.ts', ['@anthropic-ai/claude-agent-sdk', 'zod'])).href
)

// As ferramentas MCP do ciclo + as 3 de leitura. Eram 22; `subir_preview` (2026-10-25) fez 23 e `testar_na_tela` fez 24 e `procurar_consumidores` (2026-10-25, item 4) fez 25. O item 5 (2026-10-26) somou quatro: `publicar_no_ambiente`, `corrigir_commit`, `reabrir_fase` e `simular_guarda` = 29. 08/11: `ajustar_plano` (corrigir o plano em partes) = 30. Quem criar outra soma aqui, num lugar só.
// 31 desde 15/11: escrever_spec entrou em FERRAMENTAS_DO_CICLO (a PO grava a SPEC inteira, estruturada).
const TOTAL_DO_CICLO = 31

let falhou = 0
async function verificar(nome, fn) {
  try {
    await fn()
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
function esperar(ms) {
  return new Promise((r) => setTimeout(r, ms))
}
async function esperarAte(fn, { timeoutMs = 4000, passoMs = 10 } = {}) {
  const fim = Date.now() + timeoutMs
  while (Date.now() < fim) {
    const v = fn()
    if (v) return v
    await esperar(passoMs)
  }
  throw new Error('timeout esperando condição')
}
function novaPastaTemp(prefixo) {
  return mkdtempSync(join(tmpdir(), prefixo))
}

/**
 * Laboratório da arquiteta de verdade (mesmo formato de `testar-travas.mjs`):
 * HOME temporário, sem atividade nenhuma — basta para `estado_da_atividade`,
 * a ferramenta mais simples e a que qualquer sessão chama primeiro.
 */
function laboratorioArquiteta(extra = {}) {
  const home = novaPastaTemp('mikoshi-poda-arquiteta-')
  const eventos = []
  const servidor = criarFerramentasArquiteta({
    home,
    base: home,
    projeto: { apelido: 'teste-poda-arquiteta', pasta: home, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: (e) => eventos.push(e),
    perguntar: async () => ({ texto: 'pode ir', aprovado: true }),
    avisar: () => {},
    ...extra
  })
  const chamar = comSpecAprovada(home, async (nome, args = {}) =>
    (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text)
  return { home, eventos, chamar, limpar: () => rmSync(home, { recursive: true, force: true }) }
}

/** Dublê de `Query`: captura as opções passadas a `queryFn` e entrega as mensagens escritas à mão. */
function criarQueryFalsa(mensagens) {
  let optionsCapturadas
  const flagsAplicadas = []
  const queryFn = (config) => {
    optionsCapturadas = config.options
    return {
      [Symbol.asyncIterator]: async function* () {
        for (const m of mensagens) yield m
      },
      interrupt: async () => {},
      applyFlagSettings: async (cfg) => {
        flagsAplicadas.push(cfg)
      },
      return: async () => {}
    }
  }
  return { queryFn, optionsCapturadas: () => optionsCapturadas, flagsAplicadas }
}

/** Captura tudo que `enviar()` escreve em `process.stdout.write` — o canal real da ponte, não um arquivo. */
async function capturarStdout(fn) {
  const linhas = []
  const original = process.stdout.write.bind(process.stdout)
  process.stdout.write = (chunk) => {
    linhas.push(String(chunk))
    return true
  }
  try {
    await fn()
  } finally {
    process.stdout.write = original
  }
  return linhas
    .join('')
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l))
}

const msgInit = (sessionId = 's-teste') => ({
  type: 'system',
  subtype: 'init',
  session_id: sessionId,
  model: 'claude-sonnet-5',
  cwd: '/x'
})
const msgResult = (sessionId = 's-teste') => ({
  type: 'result',
  subtype: 'success',
  session_id: sessionId,
  total_cost_usd: 0.02,
  duration_ms: 100,
  is_error: false
})

// ---------------------------------------------------------------------- 1
await verificar('(1) configCompactacao() liga autoCompact com a janela derivada do gatilho (213 mil = 180 mil + 33 mil de reserva do SDK)', () => {
  const s = configCompactacao()
  assert(s.autoCompactEnabled === true, 'autoCompactEnabled deveria ser true')
  assert(s.precomputeCompactionEnabled === true, 'precomputeCompactionEnabled deveria ser true')
  assert(typeof s.autoCompactWindow === 'number', 'autoCompactWindow deveria ser um número')
  assert(s.autoCompactWindow === 213_000, `autoCompactWindow deveria ser 213 mil (gatilho 180 mil + 20 mil do resumo + 13 mil de folga), veio ${s.autoCompactWindow}`)
  // A CAUSA de a compactação nunca ter rodado: o SDK descarta em silêncio valor abaixo de 100 mil (`min(1e5)` + `.catch(undefined)`).
  assert(s.autoCompactWindow >= PISO_DA_JANELA_NO_SDK, `autoCompactWindow (${s.autoCompactWindow}) abaixo do piso de ${PISO_DA_JANELA_NO_SDK} do SDK: seria ignorado`)
  assert(s.autoCompactWindow - 33_000 === GATILHO_DE_COMPACTACAO_DA_ARQUITETA, 'o gatilho efetivo (janela − 33 mil) deveria ser o teto de contexto da Arquiteta')
})

await verificar('(1b) janelaDeCompactacao deriva do gatilho e nunca cai abaixo do piso do SDK', () => {
  assert(janelaDeCompactacao(180_000) === 213_000, 'gatilho 180 mil → 213 mil')
  assert(janelaDeCompactacao(100_000) === 133_000, 'gatilho 100 mil → 133 mil')
  assert(janelaDeCompactacao(30_000) === PISO_DA_JANELA_NO_SDK, 'gatilho baixo é levado ao piso (100 mil), nunca a um valor que o SDK descartaria')
})

await verificar('(1c) avaliarCompactacao: contexto alto depois, recompactação logo e compactação repetida sem medida desligam; a boa não', () => {
  assert(avaliarCompactacao({ pre_tokens: 150_000, post_tokens: 6_000 }, { msDesdeAnterior: null }).desligar === false, 'compactação boa (150 mil → 6 mil) não desliga')
  const alto = avaliarCompactacao({ pre_tokens: 180_000, post_tokens: 115_000 })
  assert(alto.desligar === true && alto.motivo === 'contexto-depois-alto', `115 mil depois (> 108 mil) deveria desligar: ${JSON.stringify(alto)}`)
  const logo = avaliarCompactacao({ pre_tokens: 150_000, post_tokens: 6_000 }, { msDesdeAnterior: 150_000 })
  assert(logo.desligar === true && logo.motivo === 'recompactou-logo', `2,5 min depois da anterior (o laço de 28/10) deveria desligar: ${JSON.stringify(logo)}`)
  assert(avaliarCompactacao({ pre_tokens: 150_000, post_tokens: 6_000 }, { msDesdeAnterior: 3_600_000 }).desligar === false, 'uma hora depois da anterior é normal')
  assert(avaliarCompactacao({ pre_tokens: 150_000 }, { compactacoesNoProcesso: 1 }).desligar === false, 'primeira compactação sem post_tokens não desliga')
  assert(avaliarCompactacao({ pre_tokens: 150_000 }, { compactacoesNoProcesso: 2 }).motivo === 'compactou-de-novo-sem-medida', 'a segunda sem medida desliga')
  const c = configCompactacaoDaSessao(true)
  assert(c.autoCompactEnabled === false && c.precomputeCompactionEnabled === false && c.autoCompactWindow === 213_000, 'desligada: só a compactação sai, a atribuição e a janela ficam')
  assert(configCompactacaoDaSessao(false).autoCompactEnabled === true, 'ligada por padrão')
})

// ---------------------------------------------------------------------- 2
await verificar('(2) compact_boundary PARCIAL vira contexto-podado com antes/depois/removido corretos, sem alerta', () => {
  const { evento, alerta } = traduzirContextoPodado({
    trigger: 'auto',
    pre_tokens: 120_000,
    post_tokens: 38_000,
    duration_ms: 700,
    preserved_messages: { anchor_uuid: 'a1', uuids: ['u1', 'u2'] }
  })
  assert(evento.event === 'contexto-podado', `event inesperado: ${evento.event}`)
  assert(evento.gatilho === 'auto', `gatilho inesperado: ${evento.gatilho}`)
  assert(evento.tokensAntes === 120_000, `tokensAntes inesperado: ${evento.tokensAntes}`)
  assert(evento.tokensDepois === 38_000, `tokensDepois inesperado: ${evento.tokensDepois}`)
  assert(evento.tokensRemovidos === 82_000, `tokensRemovidos inesperado: ${evento.tokensRemovidos}`)
  assert(evento.duracaoMs === 700, `duracaoMs inesperado: ${evento.duracaoMs}`)
  assert(evento.raboPreservado === true, 'raboPreservado deveria ser true (preserved_messages veio preenchido)')
  assert(alerta === null, 'não deveria gerar alerta numa poda parcial')
})

// ---------------------------------------------------------------------- 3
await verificar('(3) compact_boundary que resume TUDO dispara o alerta contexto-podado-resumiu-tudo', () => {
  const { evento, alerta } = traduzirContextoPodado({
    trigger: 'manual',
    pre_tokens: 61_000
    // sem post_tokens, sem preserved_segment, sem preserved_messages — o caso
    // que a doc do SDK descreve como "resume tudo".
  })
  assert(evento.raboPreservado === false, 'raboPreservado deveria ser false')
  assert(evento.tokensDepois === null, 'tokensDepois deveria ser null sem post_tokens')
  assert(evento.tokensRemovidos === null, 'tokensRemovidos deveria ser null sem post_tokens')
  assert(alerta !== null, 'deveria gerar o alerta de "resumiu tudo"')
  assert(alerta.event === 'contexto-podado-resumiu-tudo', `event do alerta inesperado: ${alerta.event}`)
  assert(alerta.gatilho === 'manual', `gatilho do alerta inesperado: ${alerta.gatilho}`)
  assert(alerta.tokensAntes === 61_000, `tokensAntes do alerta inesperado: ${alerta.tokensAntes}`)
})

// ---------------------------------------------------------------------- 4
await verificar(
  '(4) a mitigação do item 3: depois de "resumiu tudo", a PRÓXIMA ferramenta chega com o aviso e o evento, a seguinte não',
  async () => {
    const rastreador = criarRastreadorDeCompactacao()
    assert(rastreador.contextoFoiPodado() === false, 'sem compactação nenhuma, contextoFoiPodado() deveria ser false')

    // Uma poda PARCIAL não liga o rastreador — só "resumiu tudo" é grave o
    // bastante para precisar do reforço (ver o comentário de `contextoFoiPodado`).
    const parcial = traduzirContextoPodado({ trigger: 'auto', pre_tokens: 100_000, post_tokens: 30_000, preserved_segment: {} })
    rastreador.marcarSeResumiuTudo(parcial.alerta)
    assert(rastreador.contextoFoiPodado() === false, 'poda parcial não deveria ligar o rastreador')

    const tudo = traduzirContextoPodado({ trigger: 'auto', pre_tokens: 61_000 })
    rastreador.marcarSeResumiuTudo(tudo.alerta)

    // O rastreador ligado é passado a `criarFerramentasArquiteta` exatamente
    // como `main()` faz (`contextoFoiPodado: rastreadorCompactacao.contextoFoiPodado`)
    // — é o encanamento de ponta a ponta, não só a função isolada.
    const lab = laboratorioArquiteta({ contextoFoiPodado: rastreador.contextoFoiPodado })
    try {
      const primeira = await lab.chamar('estado_da_atividade')
      assert(
        primeira.includes('RESUMIU TUDO') && primeira.includes('SPEC.md/PLAN.md/historico.md'),
        `a primeira chamada depois da poda deveria carregar o aviso, veio:\n${primeira}`
      )
      assert(
        lab.eventos.some((e) => e.event === 'contexto-podado-avisado'),
        'deveria ter emitido contexto-podado-avisado na primeira chamada'
      )

      const segunda = await lab.chamar('estado_da_atividade')
      assert(!segunda.includes('RESUMIU TUDO'), `a segunda chamada NÃO deveria repetir o aviso (já consumido), veio:\n${segunda}`)
      assert(
        lab.eventos.filter((e) => e.event === 'contexto-podado-avisado').length === 1,
        'contexto-podado-avisado deveria ter disparado só uma vez (consumido pela primeira ferramenta)'
      )
    } finally {
      lab.limpar()
    }

    // Sem `contextoFoiPodado` nenhum (ponte anterior a esta etapa, ver o
    // comentário do campo em OpcoesArquiteta): nada quebra, nenhum aviso aparece.
    const labSemMitigacao = laboratorioArquiteta()
    try {
      const texto = await labSemMitigacao.chamar('estado_da_atividade')
      assert(!texto.includes('RESUMIU TUDO'), 'sem contextoFoiPodado nenhum aviso deveria aparecer')
    } finally {
      labSemMitigacao.limpar()
    }
  }
)

// ---------------------------------------------------------------------- 5
await verificar('(5) main() liga a compactação nas options de queryFn e os eventos de poda saem no stdout da sessão', async () => {
  const { queryFn, optionsCapturadas } = criarQueryFalsa([
    msgInit('s-poda-arquiteta'),
    {
      type: 'system',
      subtype: 'compact_boundary',
      session_id: 's-poda-arquiteta',
      uuid: 'u-cb-1',
      compact_metadata: { trigger: 'auto', pre_tokens: 61_000 }
    },
    msgResult('s-poda-arquiteta')
  ])

  const linhas = await capturarStdout(async () => {
    await main({
      pedido: 'faça o de sempre',
      mensagemJean: 'faça o de sempre',
      projeto: { apelido: 'teste', pasta: '/x', host: 'local' },
      home: '/home/jean',
      queryFn,
      ferramentas: { criar: () => ({}), estimarCustoUsd: null },
      contratos: { arquiteta: 'contrato de teste', executor: '', revisor: '', situacionais: {} },
      sair: () => {} // não derruba o processo do teste — ver o comentário de `sair` em ponte-arquiteta.mjs
    })
  })

  const options = optionsCapturadas()
  assert(options.settings, 'options.settings deveria existir')
  assert(options.settings.autoCompactEnabled === true, 'autoCompactEnabled deveria ser true nas options reais de queryFn')
  assert(options.settings.autoCompactWindow === 213_000, `autoCompactWindow deveria ser 213 mil, veio ${options.settings.autoCompactWindow}`)
  assert(options.settings.precomputeCompactionEnabled === true, 'precomputeCompactionEnabled deveria ser true')

  const podas = linhas.filter((l) => l.event === 'contexto-podado')
  assert(podas.length === 1, `esperava 1 evento contexto-podado no stdout, veio ${podas.length}: ${JSON.stringify(linhas)}`)
  assert(podas[0].tokensAntes === 61_000, `tokensAntes inesperado: ${podas[0].tokensAntes}`)
  assert(podas[0].raboPreservado === false, 'raboPreservado deveria ser false')
  assert(typeof podas[0].em === 'string', 'o evento deveria ter o carimbo `em` que enviar() aplica (mesmo ponto único de todos os eventos da ponte)')

  const alertas = linhas.filter((l) => l.event === 'contexto-podado-resumiu-tudo')
  assert(alertas.length === 1, `esperava 1 alerta no stdout, veio ${alertas.length}`)

  const fim = linhas.find((l) => l.event === 'turno-fim')
  assert(fim, 'turno-fim deveria ter sido emitido — main() não deveria travar depois de compact_boundary')
  assert(fim.subtype === 'success', `turno-fim deveria ter terminado em success, veio ${fim.subtype}`)
})

// ---------------------------------------------------------------------- 6
await verificar(
  '(6) ferramentasPermitidas: sem modo devolve as 22 (ciclo incluso, com aprovar_spec, executar_no_ambiente e enviar_ao_ambiente); "consulta" devolve só as 3 de leitura',
  () => {
    const cheia = ferramentasPermitidas()
    assert(cheia.length === TOTAL_DO_CICLO, `esperava ${TOTAL_DO_CICLO} ferramentas sem modo, veio ${cheia.length}: ${JSON.stringify(cheia)}`)
    assert(
      cheia.includes('mcp__arquiteta__executar_no_ambiente') &&
        !ferramentasPermitidas('consulta').includes('mcp__arquiteta__executar_no_ambiente'),
      'a escrita no ambiente é do ciclo, nunca do modo consulta'
    )
    // Item 4 da reavaliação (2026-10-25): grava no estado da atividade que a procura rodou — é do ciclo, não das três de leitura pura.
    assert(
      cheia.includes('mcp__arquiteta__procurar_consumidores') && !ferramentasPermitidas('consulta').includes('mcp__arquiteta__procurar_consumidores'),
      'procurar_consumidores é do ciclo (anota a procura na atividade), nunca do modo consulta'
    )
    // Item 5 da reavaliação (2026-10-26): as quatro ferramentas novas mexem no estado, no servidor ou na história do git — ou montam o contexto da atividade —, então são do ciclo e nunca do modo consulta.
    for (const nova of ['publicar_no_ambiente', 'corrigir_commit', 'reabrir_fase', 'simular_guarda']) {
      assert(
        cheia.includes(`mcp__arquiteta__${nova}`) && !ferramentasPermitidas('consulta').includes(`mcp__arquiteta__${nova}`),
        `${nova} é do ciclo, nunca do modo consulta`
      )
    }
    assert(
      cheia.includes('mcp__arquiteta__estado_da_atividade'),
      'a lista cheia deveria incluir estado_da_atividade (leitura)'
    )
    assert(
      cheia.includes('mcp__arquiteta__iniciar_atividade') && cheia.includes('mcp__arquiteta__executar_fase'),
      'a lista cheia deveria incluir as ferramentas do ciclo'
    )

    const consulta = ferramentasPermitidas('consulta')
    assert(
      consulta.length === 3,
      `esperava 3 ferramentas em modo consulta, veio ${consulta.length}: ${JSON.stringify(consulta)}`
    )
    for (const nome of [
      'mcp__arquiteta__estado_da_atividade',
      'mcp__arquiteta__observar_projeto',
      'mcp__arquiteta__consultar_ambiente'
    ]) {
      assert(consulta.includes(nome), `modo consulta deveria incluir ${nome}`)
    }
    for (const nome of [
      'mcp__arquiteta__iniciar_atividade',
      'mcp__arquiteta__executar_fase',
      'mcp__arquiteta__aprovar_plano',
      'mcp__arquiteta__perguntar_ao_jean',
      'mcp__arquiteta__revisar_mudanca'
    ]) {
      assert(!consulta.includes(nome), `modo consulta NÃO deveria incluir ${nome} (é do ciclo)`)
    }
  }
)

// ---------------------------------------------------------------------- 7
await verificar(
  '(7) main({ modo: "consulta" }): systemPrompt com o bloco, allowedTools só leitura, disallowedTools com o ciclo, maxTurns 12',
  async () => {
    const { queryFn, optionsCapturadas } = criarQueryFalsa([msgInit('s-consulta'), msgResult('s-consulta')])

    await main({
      pedido: 'como está o ambiente de homologação?',
      mensagemJean: 'como está o ambiente de homologação?',
      projeto: { apelido: 'teste', pasta: '/x', host: 'vps-teste' },
      home: '/home/jean',
      modo: 'consulta',
      queryFn,
      ferramentas: { criar: () => ({}), estimarCustoUsd: null },
      contratos: { arquiteta: 'contrato de teste da arquiteta', executor: '', revisor: '', situacionais: {} },
      sair: () => {}
    })

    const options = optionsCapturadas()
    assert(
      options.systemPrompt.includes('contrato de teste da arquiteta'),
      'systemPrompt deveria continuar carregando o contrato de sempre'
    )
    assert(
      options.systemPrompt.includes('MODO CONSULTA'),
      'systemPrompt deveria carregar o bloco fixo da consulta'
    )
    assert(
      options.allowedTools.length === 3 && options.allowedTools.includes('mcp__arquiteta__estado_da_atividade'),
      `allowedTools deveria ter só as 3 de leitura, veio ${JSON.stringify(options.allowedTools)}`
    )
    assert(
      !options.allowedTools.includes('mcp__arquiteta__iniciar_atividade'),
      'allowedTools NÃO deveria incluir iniciar_atividade em modo consulta'
    )
    assert(
      options.disallowedTools.includes('mcp__arquiteta__iniciar_atividade') &&
        options.disallowedTools.includes('mcp__arquiteta__executar_fase') &&
        options.disallowedTools.includes('Agent') &&
        options.disallowedTools.includes('Task'),
      `disallowedTools deveria levar o ciclo inteiro E os subagentes, veio ${JSON.stringify(options.disallowedTools)}`
    )
    assert(options.maxTurns === 12, `maxTurns deveria ser 12 em modo consulta, veio ${options.maxTurns}`)

    // O modo de sempre (sem `modo`) não leva nada disto — nem o bloco, nem o
    // teto de turnos, nem o ciclo em disallowedTools.
    const semModo = criarQueryFalsa([msgInit('s-normal'), msgResult('s-normal')])
    await main({
      pedido: 'conduza a atividade',
      mensagemJean: 'conduza a atividade',
      projeto: { apelido: 'teste', pasta: '/x', host: 'vps-teste' },
      home: '/home/jean',
      queryFn: semModo.queryFn,
      ferramentas: { criar: () => ({}), estimarCustoUsd: null },
      contratos: { arquiteta: 'contrato de teste da arquiteta', executor: '', revisor: '', situacionais: {} },
      sair: () => {}
    })
    const optionsNormais = semModo.optionsCapturadas()
    assert(
      !optionsNormais.systemPrompt.includes('MODO CONSULTA'),
      'sem modo, o systemPrompt NÃO deveria carregar o bloco da consulta'
    )
    assert(
      optionsNormais.allowedTools.length === TOTAL_DO_CICLO,
      `sem modo, allowedTools deveria ter as ${TOTAL_DO_CICLO} de sempre, veio ${optionsNormais.allowedTools.length}`
    )
    assert(
      optionsNormais.maxTurns === undefined,
      `sem modo, maxTurns não deveria existir, veio ${optionsNormais.maxTurns}`
    )
  }
)

// ---------------------------------------------------------------------- 8
await verificar(
  '(8) G.20 §7 — consulta GERAL: ferramentasPermitidas fecha as 3 de leitura, e main() de ponta a ponta reflete isso',
  async () => {
    const vazia = ferramentasPermitidas('consulta', true)
    assert(
      Array.isArray(vazia) && vazia.length === 0,
      `ferramentasPermitidas('consulta', true) deveria devolver lista vazia, veio ${JSON.stringify(vazia)}`
    )
    // sem `geral` (ou `geral: false`) continua as 3 de sempre — a mudança não
    // vazou para a consulta comum.
    const comum = ferramentasPermitidas('consulta', false)
    assert(
      comum.length === 3,
      `ferramentasPermitidas('consulta', false) deveria continuar com as 3 de leitura, veio ${comum.length}`
    )

    const { queryFn, optionsCapturadas } = criarQueryFalsa([msgInit('s-consulta-geral'), msgResult('s-consulta-geral')])
    await main({
      pedido: 'como você conduz uma atividade?',
      mensagemJean: 'como você conduz uma atividade?',
      projeto: { apelido: 'geral', pasta: '$HOME', host: 'vps-teste' },
      home: '/home/jean',
      modo: 'consulta',
      queryFn,
      ferramentas: { criar: () => ({}), estimarCustoUsd: null },
      contratos: { arquiteta: 'contrato de teste da arquiteta', executor: '', revisor: '', situacionais: {} },
      sair: () => {}
    })
    const options = optionsCapturadas()
    assert(
      options.systemPrompt.includes('MODO CONSULTA') &&
        options.systemPrompt.includes('Esta consulta não é sobre um projeto específico'),
      `systemPrompt deveria carregar o bloco de sempre MAIS a frase da consulta geral, veio:\n${options.systemPrompt}`
    )
    assert(
      options.allowedTools.length === 0,
      `allowedTools deveria ficar vazio na consulta geral, veio ${JSON.stringify(options.allowedTools)}`
    )
    assert(
      !options.allowedTools.includes('mcp__arquiteta__observar_projeto'),
      'allowedTools NÃO deveria incluir observar_projeto na consulta geral'
    )
    assert(
      options.disallowedTools.includes('mcp__arquiteta__observar_projeto') &&
        options.disallowedTools.includes('mcp__arquiteta__estado_da_atividade') &&
        options.disallowedTools.includes('mcp__arquiteta__consultar_ambiente') &&
        options.disallowedTools.includes('mcp__arquiteta__iniciar_atividade'),
      `disallowedTools deveria levar as 3 de leitura JUNTO com o ciclo, veio ${JSON.stringify(options.disallowedTools)}`
    )

    // Consulta COMUM (apelido de projeto de verdade) não muda: as 3 de
    // leitura continuam liberadas, a frase da consulta geral não aparece.
    const projetoComum = criarQueryFalsa([msgInit('s-consulta-projeto'), msgResult('s-consulta-projeto')])
    await main({
      pedido: 'revise o commit de ontem',
      mensagemJean: 'revise o commit de ontem',
      projeto: { apelido: 'dkt', pasta: '/home/jean/dkt', host: 'vps-teste' },
      home: '/home/jean',
      modo: 'consulta',
      queryFn: projetoComum.queryFn,
      ferramentas: { criar: () => ({}), estimarCustoUsd: null },
      contratos: { arquiteta: 'contrato de teste da arquiteta', executor: '', revisor: '', situacionais: {} },
      sair: () => {}
    })
    const optionsComuns = projetoComum.optionsCapturadas()
    assert(
      !optionsComuns.systemPrompt.includes('Esta consulta não é sobre um projeto específico'),
      'consulta de um projeto de verdade não deveria carregar a frase da consulta geral'
    )
    assert(
      optionsComuns.allowedTools.length === 3 &&
        optionsComuns.allowedTools.includes('mcp__arquiteta__observar_projeto'),
      `consulta de projeto de verdade deveria continuar com as 3 de leitura, veio ${JSON.stringify(optionsComuns.allowedTools)}`
    )
  }
)

// ---------------------------------------------------------------------- 9
await verificar(
  '(9) G.21 §1.4 — main({ modo: "exec-plan" }): systemPrompt com o bloco e o JSON, allowedTools/maxTurns intactos (modo normal)',
  async () => {
    const documento = { titulo: 'Aviso de tarefas escondidas', objetivo: 'Avisar quantas ficaram de fora.', corpo: '### Objetivo\n…' }
    const plano = {
      fases: [{ nome: 'fase um', instrucao: 'faça algo com pelo menos dez caracteres', teste: 'rode algo e confira', depende: [] }],
      testeFinal: 'rode tudo e confira à mão',
      criteriosAceite: 'nada some sem aviso'
    }

    // blocoExecPlan isolada — o texto fixo e OS DOIS JSONs embutidos.
    const bloco = blocoExecPlan(documento, plano)
    assert(bloco.includes('definir_fases'), 'blocoExecPlan deveria instruir a chamar definir_fases')
    assert(bloco.includes('aprovar_plano'), 'blocoExecPlan deveria instruir a chamar aprovar_plano')
    assert(
      bloco.includes('"nenhuma: SPEC e plano vieram prontos do Jean"'),
      'blocoExecPlan deveria instruir o texto do campo decisoes'
    )
    assert(bloco.includes('Aviso de tarefas escondidas'), 'blocoExecPlan deveria embutir o JSON do documento')
    assert(bloco.includes('rode tudo e confira à mão'), 'blocoExecPlan deveria embutir o JSON do plano (testeFinal)')

    // blocoExecSpec isolada — só o documento, sem plano nenhum.
    const blocoSpec = blocoExecSpec(documento)
    assert(blocoSpec.includes('Aviso de tarefas escondidas'), 'blocoExecSpec deveria embutir o JSON do documento')
    assert(
      !blocoSpec.includes('EXATAMENTE estas fases'),
      'blocoExecSpec NÃO deveria instruir "EXATAMENTE estas fases" (isso é só do exec-plan, que já chega com o plano pronto)'
    )
    assert(
      blocoSpec.includes('discovery na .IA e no código'),
      'blocoExecSpec deveria instruir a seguir o item 2 da metodologia normalmente'
    )

    // main() de ponta a ponta.
    const { queryFn, optionsCapturadas } = criarQueryFalsa([msgInit('s-exec-plan'), msgResult('s-exec-plan')])
    await main({
      pedido: 'Atividade entregue pronta pelo Jean via /exec-plan: Aviso de tarefas escondidas',
      mensagemJean: '/exec-plan dkt',
      projeto: { apelido: 'dkt', pasta: '/home/jean/dkt', host: 'vps-teste' },
      home: '/home/jean',
      modo: 'exec-plan',
      documento,
      plano,
      queryFn,
      ferramentas: { criar: () => ({}), estimarCustoUsd: null },
      contratos: { arquiteta: 'contrato de teste da arquiteta', executor: '', revisor: '', situacionais: {} },
      sair: () => {}
    })

    const options = optionsCapturadas()
    assert(
      options.systemPrompt.includes('contrato de teste da arquiteta'),
      'systemPrompt deveria continuar carregando o contrato de sempre'
    )
    assert(
      options.systemPrompt.includes('definir_fases com EXATAMENTE estas fases'),
      'systemPrompt deveria carregar o bloco fixo do exec-plan'
    )
    assert(
      options.systemPrompt.includes('Aviso de tarefas escondidas') && options.systemPrompt.includes('rode tudo e confira à mão'),
      'systemPrompt deveria carregar os dois JSONs (documento e plano) embutidos'
    )
    assert(
      options.allowedTools.length === TOTAL_DO_CICLO,
      `modo exec-plan é ciclo completo (nada muda em allowedTools), esperava ${TOTAL_DO_CICLO}, veio ${options.allowedTools.length}`
    )
    assert(
      options.disallowedTools.length === FERRAMENTAS_DE_HARNESS.length &&
        FERRAMENTAS_DE_HARNESS.every((f) => options.disallowedTools.includes(f)),
      `disallowedTools deveria ser só as ferramentas de harness (modo normal), veio ${JSON.stringify(options.disallowedTools)}`
    )
    assert(options.maxTurns === undefined, `maxTurns não deveria existir no exec-plan (sem teto, modo normal), veio ${options.maxTurns}`)
  }
)

// ---------------------------------------------------------------------- 10
await verificar(
  'G.22 (fase 4/5) — (a) sem ficha (lerFicha devolve ausente): 22 ferramentas, mcpServers só arquiteta, disallowedTools igual ao de hoje',
  async () => {
    const { queryFn, optionsCapturadas } = criarQueryFalsa([msgInit('s-sem-ficha'), msgResult('s-sem-ficha')])
    await main({
      pedido: 'conduza a atividade',
      mensagemJean: 'conduza a atividade',
      projeto: { apelido: 'dkt', pasta: '/home/jean/dkt', host: 'vps-teste' },
      home: '/home/jean',
      queryFn,
      ferramentas: { criar: () => ({}), estimarCustoUsd: null, lerFicha: null, planoDeIntegracoes: null },
      contratos: { arquiteta: 'contrato de teste', executor: '', revisor: '', situacionais: {} },
      lerFicha: () => ({ estado: 'ausente' }),
      sair: () => {}
    })
    const options = optionsCapturadas()
    assert(options.allowedTools.length === TOTAL_DO_CICLO, `esperava ${TOTAL_DO_CICLO}, veio ${options.allowedTools.length}`)
    assert(
      Object.keys(options.mcpServers).length === 1 && options.mcpServers.arquiteta,
      `mcpServers deveria ter só arquiteta, veio ${JSON.stringify(Object.keys(options.mcpServers))}`
    )
    assert(
      options.disallowedTools.length === FERRAMENTAS_DE_HARNESS.length &&
        FERRAMENTAS_DE_HARNESS.every((f) => options.disallowedTools.includes(f)),
      `disallowedTools deveria ser só as ferramentas de harness (igual a antes desta etapa, ampliada no G.25 §12), veio ${JSON.stringify(options.disallowedTools)}`
    )
    assert(!options.systemPrompt.includes('ACESSOS DESTE PROJETO'), 'sem ficha, systemPrompt não deveria ganhar o bloco de acessos')
  }
)

// ---------------------------------------------------------------------- 11
await verificar(
  'G.22 (fase 4/5) — (b) ficha ctrl-e total/autonomo/criar: mcpServers com github/railway sem env, allowedTools com merge/publicar_branch/vercel_redeploy, disallowedTools com push_files/list_variables, systemPrompt com ACESSOS DESTE PROJETO',
  async () => {
    const { criarFerramentasArquiteta: criarFerramentasReal, planoDeIntegracoes: planoDeIntegracoesReal } = await import(
      pathToFileURL(bundlar('src/main/arquiteta.ts', ['@anthropic-ai/claude-agent-sdk', 'zod'])).href
    )
    const documento = '```json\n{"tipo":"pessoal","conta":"pessoal","integracoes":{"github":{"nivel":"total"},"vercel":{"nivel":"total","projetos":["ctrle2-web"]},"railway":{"nivel":"total","projetos":["ctrle2-campo"]}},"deploy":"autonomo","criar":true}\n```'
    const { queryFn, optionsCapturadas } = criarQueryFalsa([msgInit('s-ficha-total'), msgResult('s-ficha-total')])
    await main({
      pedido: 'conduza a atividade',
      mensagemJean: 'conduza a atividade',
      projeto: { apelido: 'ctrle2', pasta: '/home/jean/projetos/ctrle2', host: 'vps-teste' },
      home: '/home/jean',
      queryFn,
      ferramentas: { criar: criarFerramentasReal, estimarCustoUsd: null, planoDeIntegracoes: planoDeIntegracoesReal },
      contratos: { arquiteta: 'contrato de teste', executor: '', revisor: '', situacionais: {} },
      lerFicha: (home, apelido) => {
        assert(home === '/home/jean' && apelido === 'ctrle2', 'lerFicha deveria receber home/apelido certos')
        return { estado: 'ok', politica: JSON.parse(documento.match(/```json\n([\s\S]*)\n```/)[1]), documento }
      },
      sair: () => {}
    })
    const options = optionsCapturadas()
    assert(options.mcpServers.github, 'deveria ter mcpServers.github')
    assert(!('env' in options.mcpServers.github), 'mcpServers.github não deveria ter "env"')
    assert(options.mcpServers.railway, 'deveria ter mcpServers.railway')
    assert(!('env' in options.mcpServers.railway), 'mcpServers.railway não deveria ter "env"')
    assert(options.allowedTools.includes('mcp__github__merge_pull_request'), 'allowedTools deveria incluir merge_pull_request')
    assert(options.allowedTools.includes('mcp__arquiteta__publicar_branch'), 'allowedTools deveria incluir publicar_branch')
    assert(options.allowedTools.includes('mcp__arquiteta__vercel_redeploy'), 'allowedTools deveria incluir vercel_redeploy')
    assert(!options.allowedTools.includes('mcp__github__push_files'), 'allowedTools NÃO deveria incluir push_files')
    assert(!options.allowedTools.includes('mcp__railway__list_variables'), 'allowedTools NÃO deveria incluir list_variables')
    assert(options.disallowedTools.includes('mcp__github__push_files'), 'disallowedTools deveria incluir push_files')
    assert(options.disallowedTools.includes('mcp__railway__list_variables'), 'disallowedTools deveria incluir list_variables')
    assert(options.systemPrompt.includes('ACESSOS DESTE PROJETO'), 'systemPrompt deveria carregar o bloco de acessos')
  }
)

// ---------------------------------------------------------------------- 12
await verificar(
  'G.22 (fase 4/5) — (c) consulta com a mesma ficha total: só leitura',
  async () => {
    const { criarFerramentasArquiteta: criarFerramentasReal, planoDeIntegracoes: planoDeIntegracoesReal } = await import(
      pathToFileURL(bundlar('src/main/arquiteta.ts', ['@anthropic-ai/claude-agent-sdk', 'zod'])).href
    )
    const politica = {
      tipo: 'pessoal',
      conta: 'pessoal',
      integracoes: {
        github: { nivel: 'total' },
        vercel: { nivel: 'total', projetos: ['ctrle2-web'] },
        railway: { nivel: 'total', projetos: ['ctrle2-campo'] }
      },
      deploy: 'autonomo',
      criar: true
    }
    const { queryFn, optionsCapturadas } = criarQueryFalsa([msgInit('s-consulta-ficha'), msgResult('s-consulta-ficha')])
    await main({
      pedido: 'qual o estado do deploy?',
      mensagemJean: 'qual o estado do deploy?',
      projeto: { apelido: 'ctrle2', pasta: '/home/jean/projetos/ctrle2', host: 'vps-teste' },
      home: '/home/jean',
      modo: 'consulta',
      queryFn,
      ferramentas: { criar: criarFerramentasReal, estimarCustoUsd: null, planoDeIntegracoes: planoDeIntegracoesReal },
      contratos: { arquiteta: 'contrato de teste', executor: '', revisor: '', situacionais: {} },
      lerFicha: () => ({ estado: 'ok', politica, documento: 'a ficha' }),
      sair: () => {}
    })
    const options = optionsCapturadas()
    assert(!options.allowedTools.includes('mcp__github__merge_pull_request'), 'consulta NUNCA libera merge')
    assert(!options.allowedTools.includes('mcp__arquiteta__publicar_branch'), 'consulta NUNCA libera publicar_branch')
    assert(!options.allowedTools.includes('mcp__railway__deploy'), 'consulta NUNCA libera deploy')
    assert(options.allowedTools.includes('mcp__github__get_me'), 'consulta continua liberando leitura')
  }
)

// ---------------------------------------------------------------------- 13
await verificar('G.22 (fase 4/5) — (d) consulta geral: [] como hoje', async () => {
  const { queryFn, optionsCapturadas } = criarQueryFalsa([msgInit('s-geral'), msgResult('s-geral')])
  await main({
    pedido: 'como você trabalha?',
    mensagemJean: 'como você trabalha?',
    projeto: { apelido: 'geral', pasta: '$HOME', host: 'vps-teste' },
    home: '/home/jean',
    modo: 'consulta',
    queryFn,
    ferramentas: { criar: () => ({}), estimarCustoUsd: null, lerFicha: null, planoDeIntegracoes: null },
    contratos: { arquiteta: 'contrato de teste', executor: '', revisor: '', situacionais: {} },
    sair: () => {}
  })
  const options = optionsCapturadas()
  assert(options.allowedTools.length === 0, `consulta geral deveria continuar com allowedTools vazio, veio ${JSON.stringify(options.allowedTools)}`)
})

// ---------------------------------------------------------------------- 14
await verificar('G.22 (fase 4/5) — (e) ficha inválida: igual a (a) + evento de aviso', async () => {
  const { queryFn, optionsCapturadas } = criarQueryFalsa([msgInit('s-ficha-invalida'), msgResult('s-ficha-invalida')])
  const linhas = await capturarStdout(async () => {
    await main({
      pedido: 'conduza a atividade',
      mensagemJean: 'conduza a atividade',
      projeto: { apelido: 'ctrle2', pasta: '/home/jean/projetos/ctrle2', host: 'vps-teste' },
      home: '/home/jean',
      queryFn,
      ferramentas: { criar: () => ({}), estimarCustoUsd: null, lerFicha: null, planoDeIntegracoes: null },
      contratos: { arquiteta: 'contrato de teste', executor: '', revisor: '', situacionais: {} },
      lerFicha: () => ({ estado: 'invalida', motivo: 'nível inválido em integracoes.github.nivel' }),
      sair: () => {}
    })
  })
  const options = optionsCapturadas()
  assert(options.allowedTools.length === TOTAL_DO_CICLO, `esperava ${TOTAL_DO_CICLO} (igual a sem ficha), veio ${options.allowedTools.length}`)
  assert(
    Object.keys(options.mcpServers).length === 1 && options.mcpServers.arquiteta,
    'mcpServers deveria ter só arquiteta (ficha inválida = sem integração nenhuma)'
  )
  const avisos = linhas.filter((l) => l.event === 'aviso')
  assert(avisos.length === 1, `esperava 1 evento de aviso, veio ${avisos.length}: ${JSON.stringify(linhas)}`)
  assert(avisos[0].texto.includes('nível inválido'), `o aviso deveria citar o motivo, veio: ${JSON.stringify(avisos[0])}`)
})

// ---------------------------------------------------------------------- 15
// G.24 §3.E (docs/G24-ANALISE-DE-USO-E-UX.md §3.E, "o filtro de fala da
// Arquiteta") — `classificarTexto`, pura, sem sessão nenhuma. Os 5 casos de
// narração e os 5 de achado são os exemplos exatos pedidos no plano da
// rodada; o resto cobre marco (por ferramenta e por texto), pergunta (por
// ferramenta e por texto) e duas checagens de prioridade/borda.
await verificar('G.24 §3.E — classificarTexto: 5 narrações típicas', async () => {
  const casos = [
    'Começo pelo estado, como sempre.',
    'Agora rodar a suíte e checar o diff.',
    'Fase 3 é edição de texto — haiku basta.',
    'Confirmo que só isso mudou.',
    'Antes de fechar, a história.'
  ]
  for (const texto of casos) {
    assert(classificarTexto(texto) === 'narracao', `esperava 'narracao' para "${texto}"`)
  }
})

await verificar('G.24 §3.E — classificarTexto: 5 achados valiosos', async () => {
  const casos = [
    // custo passando de um degrau
    'O custo já passou de US$ 5,20 nesta atividade — seguindo mesmo assim.',
    // admitir erro nos números
    'Preciso admitir um erro nos números que citei na fase 2.',
    // não consegui rodar a suíte
    'Não consegui rodar a suíte de testes até agora.',
    // defeito sério achado
    'Achei um defeito sério na validação de entrada.',
    // suposição errada corrigida
    'Percebi um erro na minha suposição inicial sobre o cache e já corrigi.'
  ]
  for (const texto of casos) {
    assert(classificarTexto(texto) === 'achado', `esperava 'achado' para "${texto}"`)
  }
})

await verificar('G.24 §3.E — classificarTexto: marco, pela ferramenta ao lado', async () => {
  assert(
    classificarTexto('A fase 4 rodou limpo, sem achado.', {
      ferramenta: 'marcar_fase',
      input: { resultado: 'ok' }
    }) === 'marco',
    'marcar_fase com resultado "ok" (a fase "passou") é marco'
  )
  assert(
    classificarTexto('Pronto, é isso que vou propor.', { ferramenta: 'aprovar_plano' }) === 'marco',
    'aprovar_plano é marco'
  )
  assert(
    classificarTexto('Fechei por aqui.', { ferramenta: 'concluir_atividade' }) === 'marco',
    'concluir_atividade é marco'
  )
  assert(
    classificarTexto('Não dá para seguir com isto.', { ferramenta: 'cancelar_atividade' }) === 'marco',
    'cancelar_atividade é marco'
  )
  assert(
    classificarTexto('O plano cresceu — entra mais uma.', { ferramenta: 'acrescentar_fase' }) === 'marco',
    'acrescentar_fase é marco'
  )
  assert(
    classificarTexto('A fase 5 falhou — o teste não passou.', {
      ferramenta: 'marcar_fase',
      input: { resultado: 'falhou' }
    }) === 'achado',
    'marcar_fase com resultado "falhou" NÃO é marco (só "passou" é) — cai em achado pelo próprio texto ("falhou")'
  )
})

await verificar('G.24 §3.E — classificarTexto: marco, pelo texto sozinho (sem ferramenta ao lado)', async () => {
  assert(
    classificarTexto('Fase 7 concluída — evidência anexada.') === 'marco',
    '"Fase N concluída" é marco mesmo sem contexto'
  )
  assert(
    classificarTexto('Só isso mudou — já fiz o commit.') === 'marco',
    '"commit" é marco'
  )
  assert(
    classificarTexto('A atividade foi cancelada pelo Jean.') === 'marco',
    '"cancelada" é marco'
  )
})

await verificar('G.24 §3.E — classificarTexto: pergunta', async () => {
  assert(
    classificarTexto('Prefere Haiku ou Sonnet para esta fase?', { ferramenta: 'perguntar_ao_jean' }) ===
      'pergunta',
    'texto junto de perguntar_ao_jean é pergunta'
  )
  assert(
    classificarTexto('Você concorda com essa abordagem?') === 'pergunta',
    'termina em "?" dirigido a "você", sem ferramenta ao lado, ainda é pergunta'
  )
  assert(
    classificarTexto('O teste vai passar?') === 'narracao',
    '"?" solto, sem "você"/"Jean" — dúvida pensada em voz alta, não pergunta dirigida a ele: fica narração'
  )
})

await verificar('G.24 §3.E — classificarTexto: prioridade fixa (marco antes de achado)', async () => {
  assert(
    classificarTexto('Fase 2 concluída, mas achei um erro pequeno.') === 'marco',
    'texto com marcador de marco E de achado junto: marco vence (o mundo mudou, e é isso que chega primeiro)'
  )
})

await verificar(
  'G.27 — classificarTexto: bug herdado do R4b/R4d — marco também com o nome PREFIXADO da ferramenta (mcp__arquiteta__…)',
  async () => {
    // `contexto.ferramenta` chega como o `bloco.name` cru do SDK
    // (`mcp__arquiteta__marcar_fase`, nunca `marcar_fase`) — antes desta
    // correção a comparação nunca batia e a classificação por FERRAMENTA
    // nunca disparava em produção (mesmo bug do `criarOuvinteDoHistoriador`).
    assert(
      classificarTexto('A fase 4 rodou limpo, sem achado.', {
        ferramenta: 'mcp__arquiteta__marcar_fase',
        input: { resultado: 'ok' }
      }) === 'marco',
      'marcar_fase COM PREFIXO e resultado "ok" deveria continuar marco'
    )
    assert(
      classificarTexto('Prefere Haiku ou Sonnet para esta fase?', { ferramenta: 'mcp__arquiteta__perguntar_ao_jean' }) ===
        'pergunta',
      'perguntar_ao_jean COM PREFIXO deveria continuar pergunta'
    )
    assert(
      classificarTexto('O plano cresceu — entra mais uma.', { ferramenta: 'mcp__arquiteta__acrescentar_fase' }) ===
        'marco',
      'acrescentar_fase COM PREFIXO deveria continuar marco'
    )
  }
)

// ---------------------------------------------------------------------- 16
// G.25 §9 (R4d) — `criarOuvinteDoHistoriador`: o achado da medição de
// 2026-09-14 era que o historiador NUNCA disparava, porque `msg.nome` de um
// `ferramenta-inicio` chega com o prefixo do servidor MCP
// (`mcp__arquiteta__marcar_fase`), e a comparação era com o nome curto. Estes
// casos simulam os eventos CRUS exatamente como `main()` os emite (com o
// prefixo) e provam que `aoMarco` é chamado nos três marcos — sem montar
// sessão nenhuma, só o dublê de `historiador`.
function dubleDeHistoriador() {
  const chamadas = []
  return { aoMarco: (tipo, dados) => chamadas.push({ tipo, dados }), chamadas }
}

await verificar('G.25 §9 — criarOuvinteDoHistoriador: marcar_fase COM prefixo mcp__arquiteta__ chama aoMarco("fase")', async () => {
  const historiador = dubleDeHistoriador()
  const ouvinte = criarOuvinteDoHistoriador(historiador, '/home/teste')
  ouvinte({ event: 'atividade', resumo: { slug: 'corrige-frete' } })
  ouvinte({
    event: 'ferramenta-inicio',
    nome: 'mcp__arquiteta__marcar_fase',
    input: { numero: 3, resultado: 'ok' }
  })
  assert(historiador.chamadas.length === 1, `esperava 1 chamada a aoMarco, veio ${historiador.chamadas.length}`)
  assert(historiador.chamadas[0].tipo === 'fase', 'o marco deveria ser "fase"')
  assert(
    historiador.chamadas[0].dados.numero === 3 && historiador.chamadas[0].dados.slug === 'corrige-frete',
    `dados do marco não batem: ${JSON.stringify(historiador.chamadas[0].dados)}`
  )
})

await verificar('G.25 §9 — criarOuvinteDoHistoriador: revisar_mudanca final COM prefixo, seguido de fase-fim sem `fase`, chama aoMarco("review")', async () => {
  const historiador = dubleDeHistoriador()
  const ouvinte = criarOuvinteDoHistoriador(historiador, '/home/teste')
  ouvinte({ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' } })
  ouvinte({ event: 'fase-fim', resultado: 'ok' }) // sem `fase` — é o review, não uma fase do plano
  assert(historiador.chamadas.length === 1 && historiador.chamadas[0].tipo === 'review', 'esperava 1 marco "review"')
})

await verificar('G.25 §9 — criarOuvinteDoHistoriador: um review-de-FASE (tipo "fase") NÃO vira marco', async () => {
  const historiador = dubleDeHistoriador()
  const ouvinte = criarOuvinteDoHistoriador(historiador, '/home/teste')
  ouvinte({ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'fase', fase: 2 } })
  ouvinte({ event: 'fase-fim', resultado: 'ok' })
  assert(historiador.chamadas.length === 0, 'review de fase é opcional e não vira marco (item 8 do contrato)')
})

await verificar(
  'G.25 §9 — criarOuvinteDoHistoriador: o fase-fim do revisor de FUNDO (`revisorFundo: true`) não fecha o review final em curso',
  async () => {
    const historiador = dubleDeHistoriador()
    const ouvinte = criarOuvinteDoHistoriador(historiador, '/home/teste')
    ouvinte({ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' } })
    // Um parcial de fundo (criarRevisorDeFundo) termina ENQUANTO o final está
    // em curso — o eco dele também chega sem `fase`, mas com `revisorFundo`.
    ouvinte({ event: 'fase-fim', resultado: 'ok', revisorFundo: true })
    assert(historiador.chamadas.length === 0, 'o parcial de fundo não é o review final — não deveria ter virado marco nenhum')
    // O final de verdade ainda fecha normalmente depois.
    ouvinte({ event: 'fase-fim', resultado: 'ok' })
    assert(historiador.chamadas.length === 1 && historiador.chamadas[0].tipo === 'review', 'o fase-fim de verdade (sem revisorFundo) deveria ter fechado o marco "review"')
  }
)

await verificar('G.25 §9 — criarOuvinteDoHistoriador: concluir_atividade/cancelar_atividade COM prefixo chamam aoMarco', async () => {
  const historiadorConclui = dubleDeHistoriador()
  criarOuvinteDoHistoriador(historiadorConclui, '/home/teste')({
    event: 'ferramenta-inicio',
    nome: 'mcp__arquiteta__concluir_atividade',
    input: {}
  })
  assert(
    historiadorConclui.chamadas.length === 1 && historiadorConclui.chamadas[0].tipo === 'conclusao',
    'concluir_atividade deveria chamar aoMarco("conclusao")'
  )

  const historiadorCancela = dubleDeHistoriador()
  criarOuvinteDoHistoriador(historiadorCancela, '/home/teste')({
    event: 'ferramenta-inicio',
    nome: 'mcp__arquiteta__cancelar_atividade',
    input: {}
  })
  assert(
    historiadorCancela.chamadas.length === 1 && historiadorCancela.chamadas[0].tipo === 'cancelamento',
    'cancelar_atividade deveria chamar aoMarco("cancelamento")'
  )
})

// ---------------------------------------------------------------------- 17
// G.27 §6 — o log passa a guardar o RESULTADO de toda ferramenta
// mcp__arquiteta__*: `resultadoDeFerramenta` (puro) decide `ok`/`resumo`, e
// `main()` de ponta a ponta prova que o evento `ferramenta-resultado` sai no
// stdout com `toolUseId`/`nome`/`ok`/`ms` certos, `perguntar_ao_jean` nunca
// leva `resumo`, e uma ferramenta embutida (fora do prefixo mcp__arquiteta__)
// não gera evento nenhum.

await verificar('G.27 §6 — resultadoDeFerramenta (puro): ok true no texto normal, false em Recusado/erro/não consegui/Não dá', () => {
  assert(resultadoDeFerramenta('marcar_fase', 'Fase 3 marcada como ok.', false).ok === true, 'texto normal deveria ser ok')
  assert(resultadoDeFerramenta('marcar_fase', 'Recusado: evidência vazia.', false).ok === false, '"Recusado" deveria ser ok:false')
  assert(resultadoDeFerramenta('observar_projeto', 'erro: comando não reconhecido.', false).ok === false, '"erro" deveria ser ok:false')
  assert(resultadoDeFerramenta('consultar_ambiente', 'não consegui ler ambientes.json.', false).ok === false, '"não consegui" deveria ser ok:false')
  assert(resultadoDeFerramenta('executar_fase', 'Não dá para rodar sem plano aprovado.', false).ok === false, '"Não dá" deveria ser ok:false')
  assert(resultadoDeFerramenta('marcar_fase', 'texto qualquer', true).ok === false, 'is_error do SDK deveria valer mesmo com texto sem palavra de recusa')
})

await verificar('G.27 §6 — resultadoDeFerramenta (puro): resumo até 300 caracteres, AUSENTE para perguntar_ao_jean', () => {
  const longo = 'x'.repeat(500)
  const comResumo = resultadoDeFerramenta('marcar_fase', longo, false)
  assert(comResumo.resumo === longo.slice(0, 300), `resumo deveria truncar em 300, veio ${comResumo.resumo?.length}`)
  const semResumo = resultadoDeFerramenta('perguntar_ao_jean', 'Faça em Haiku, por favor.', false)
  assert(!('resumo' in semResumo), 'perguntar_ao_jean ok NUNCA deveria carregar resumo — o texto é a resposta do Jean')
  assert(semResumo.ok === true, 'perguntar_ao_jean continua tendo ok')
  // PENDENCIAS-V2 item 7 (a): a RECUSA de perguntar_ao_jean (REIN 27/10, a 1ª da PO) é texto da plataforma e leva resumo.
  const recusa = resultadoDeFerramenta('perguntar_ao_jean', 'Recusado: não há checkpoint de fases armado', false)
  assert(recusa.ok === false && recusa.resumo === 'Recusado: não há checkpoint de fases armado', 'a recusa de perguntar_ao_jean deveria carregar resumo (item 7a)')
  const recusaDoSdk = resultadoDeFerramenta('perguntar_ao_jean', 'pergunta repetida', true)
  assert(recusaDoSdk.ok === false && recusaDoSdk.resumo === 'pergunta repetida', 'is_error de perguntar_ao_jean também leva resumo')
})

await verificar('G.27 §6 — main() de ponta a ponta: ferramenta-resultado sai no stdout com toolUseId/nome/ok/ms certos', async () => {
  const msgAssistantComFerramenta = (toolUseId, nome, input = {}) => ({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id: toolUseId, name: nome, input }] }
  })
  const msgUserComResultado = (toolUseId, texto, isError = false) => ({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: toolUseId, content: texto, is_error: isError }] }
  })

  const { queryFn } = criarQueryFalsa([
    msgInit('s-ferramenta-resultado'),
    msgAssistantComFerramenta('t1', 'mcp__arquiteta__marcar_fase', { numero: 1, resultado: 'ok' }),
    msgUserComResultado('t1', 'Fase 1 marcada como ok.'),
    msgAssistantComFerramenta('t2', 'mcp__arquiteta__executar_fase', { numero: 2 }),
    msgUserComResultado('t2', 'Recusado: fase 1 ainda não fechou.'),
    msgAssistantComFerramenta('t3', 'mcp__arquiteta__perguntar_ao_jean', { texto: 'Prefere Haiku ou Sonnet?' }),
    msgUserComResultado('t3', 'O Jean respondeu: Sonnet.'),
    // Ferramenta embutida (fora do prefixo mcp__arquiteta__) — não deveria gerar evento.
    msgAssistantComFerramenta('t4', 'Bash', { command: 'ls' }),
    msgUserComResultado('t4', 'arquivo1\narquivo2'),
    msgResult('s-ferramenta-resultado')
  ])

  const linhas = await capturarStdout(async () => {
    await main({
      pedido: 'faça o de sempre',
      mensagemJean: 'faça o de sempre',
      projeto: { apelido: 'teste', pasta: '/x', host: 'local' },
      home: '/home/jean',
      queryFn,
      ferramentas: { criar: () => ({}), estimarCustoUsd: null },
      contratos: { arquiteta: 'contrato de teste', executor: '', revisor: '', situacionais: {} },
      sair: () => {}
    })
  })

  const resultados = linhas.filter((l) => l.event === 'ferramenta-resultado')
  assert(resultados.length === 3, `esperava 3 eventos ferramenta-resultado (só mcp__arquiteta__*), veio ${resultados.length}: ${JSON.stringify(resultados)}`)

  const marcarFase = resultados.find((l) => l.toolUseId === 't1')
  assert(marcarFase.nome === 'mcp__arquiteta__marcar_fase', `nome deveria vir com o prefixo, veio ${marcarFase.nome}`)
  assert(marcarFase.ok === true, 'marcar_fase com texto normal deveria ser ok:true')
  assert(typeof marcarFase.ms === 'number' && marcarFase.ms >= 0, `ms deveria ser um número >= 0, veio ${marcarFase.ms}`)
  assert(marcarFase.resumo === 'Fase 1 marcada como ok.', `resumo deveria trazer o texto do resultado, veio "${marcarFase.resumo}"`)

  const executarFase = resultados.find((l) => l.toolUseId === 't2')
  assert(executarFase.ok === false, '"Recusado" deveria dar ok:false')
  assert(executarFase.resumo === 'Recusado: fase 1 ainda não fechou.', 'resumo deveria trazer o texto da recusa')

  const perguntar = resultados.find((l) => l.toolUseId === 't3')
  assert(perguntar.ok === true, 'perguntar_ao_jean com resposta normal deveria ser ok:true')
  assert(!('resumo' in perguntar), 'perguntar_ao_jean NUNCA deveria carregar resumo no evento — só ok/ms')

  assert(!resultados.some((l) => l.toolUseId === 't4'), 'ferramenta embutida (Bash) não deveria gerar ferramenta-resultado')
})

await verificar('(5b) main(): duas compactações seguidas (laço de 28/10) desligam a automática, avisam o SDK e registram o evento; a janela do modelo vai ao registro', async () => {
  const cb = (n, depois) => ({ type: 'system', subtype: 'compact_boundary', session_id: 's-laco', uuid: `u-cb-${n}`, compact_metadata: { trigger: 'auto', pre_tokens: 150_000, post_tokens: depois, preserved_segment: { head_uuid: 'a', anchor_uuid: 'b', tail_uuid: 'c' } } })
  const { queryFn, flagsAplicadas } = criarQueryFalsa([msgInit('s-laco'), cb(1, 6_000), cb(2, 6_500), { ...msgResult('s-laco'), modelUsage: { 'claude-opus-5-5': { contextWindow: 1_000_000 } } }])
  const linhas = await capturarStdout(async () => {
    await main({
      pedido: 'x',
      mensagemJean: 'x',
      projeto: { apelido: 'teste', pasta: '/x', host: 'local' },
      home: '/home/jean',
      queryFn,
      ferramentas: { criar: () => ({}), estimarCustoUsd: null },
      contratos: { arquiteta: 'contrato de teste', executor: '', revisor: '', situacionais: {} },
      sair: () => {}
    })
  })
  assert(linhas.filter((l) => l.event === 'contexto-podado').length === 2, 'um evento contexto-podado por compactação, com antes e depois')
  const desl = linhas.filter((l) => l.event === 'compactacao-desligada')
  assert(desl.length === 1 && desl[0].motivo === 'recompactou-logo', `a segunda compactação em segundos deveria desligar: ${JSON.stringify(desl)}`)
  assert(desl[0].aplicadoAgora === true && flagsAplicadas.length === 1 && flagsAplicadas[0].autoCompactEnabled === false, 'applyFlagSettings deveria ter desligado a automática na query viva')
  const janela = linhas.find((l) => l.event === 'janela-do-modelo')
  assert(janela && janela.janela === 1_000_000 && janela.autoCompactWindow === 213_000, `evento janela-do-modelo ausente ou errado: ${JSON.stringify(janela)}`)
})

rmSync(DIST_TESTE, { recursive: true, force: true })

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log('\nOK: autoCompact da arquiteta com janela própria, contexto-podado com antes/depois corretos, alerta de "resumiu tudo", e o aviso de reforço entregue uma vez só na ferramenta seguinte')
process.exit(0)
