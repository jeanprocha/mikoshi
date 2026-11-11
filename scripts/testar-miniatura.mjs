#!/usr/bin/env node
/**
 * TESTE SECO da miniatura da cabine (Fase 4 do G.9 — docs/G9-CABINE.md §4 9.3).
 *
 * Seco quer dizer: nenhuma VPS, nenhum SSH, nenhum JPEG de verdade. O alvo é
 * `src/main/miniaturaCabine.ts` (`MiniaturaCabineService`) — que não importa
 * `electron` nem `child_process` — bundlado com esbuild (mesmo padrão de
 * `testar-transporte.mjs`/`testar-cabine.mjs`) e testado contra um
 * `CabineService` FALSO (`criarCabineFalsa` abaixo), que conta chamadas e
 * simula atraso, ociosidade e erro sem tocar rede nenhuma.
 *
 * Os timers são de verdade (`setInterval`/`setTimeout` reais) — não um
 * relógio falso injetado: o construtor aceita `intervaloMs`/
 * `ociosoLimiteMs`/`backoffMs` pequenos (documentado em `miniaturaCabine.ts`)
 * exatamente para o teste rodar em milissegundos o que na VPS leva segundos.
 *
 * O que ele prova, em ordem (uma entrega do pedido por bloco):
 *
 *  1. Sem consumidor: zero chamadas SSH (nem `estado`, nem `ver`).
 *  2. Com consumidor e cabine ativa: chama a cada `intervaloMs`, e para na
 *     hora em que o último consumidor sai (`observar(false)`).
 *  3. Uma chamada lenta nunca se sobrepõe a outra (`chamadaEmVoo`).
 *  4. Cabine ociosa por `ociosoLimiteMs`: um único evento `ausente: true`,
 *     e zero chamadas depois (nem `estado`) enquanto ninguém pede de novo.
 *  5. Erro de SSH vira log `miniatura-erro` + backoff, e o laço se recupera
 *     sozinho quando a cabine volta a responder.
 *  6. `miniatura-custo` loga tamanho médio e duração média a cada N quadros
 *     (N pequeno aqui via `quadrosPorAmostraCusto`, 30 em produção).
 *
 * Rode com `npm run test:miniatura`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

/** Mesmo padrão de `testar-transporte.mjs`: o bundle mora DENTRO do repositório para o Node resolver `node_modules` subindo diretórios. */
function bundlar(entrada, externos = []) {
  const dir = mkdtempSync(join(DIST_TESTE, 'miniatura-'))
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

const { MiniaturaCabineService } = await import(
  pathToFileURL(bundlar('src/main/miniaturaCabine.ts')).href
)

let total = 0
let falhou = 0
async function verificar(nome, fn) {
  total++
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
/** Espera até `fn()` devolver truthy, ou estoura por timeout — evita `sleep` fixo demais para CI lento. */
async function esperarAte(fn, { timeoutMs = 3000, passoMs = 10 } = {}) {
  const fim = Date.now() + timeoutMs
  while (Date.now() < fim) {
    const v = fn()
    if (v) return v
    await esperar(passoMs)
  }
  throw new Error(`timeout depois de ${timeoutMs}ms esperando a condição`)
}

/** Um log falso — só acumula, sem tocar disco. */
function criarLogFalso() {
  const linhas = []
  return {
    linhas,
    write: (evento, dados = {}) => linhas.push({ evento, dados })
  }
}

/** Um coletor de `MikoshiEvent` emitidos — só os que interessam ao teste. */
function criarEmissorFalso() {
  const eventos = []
  return { eventos, emit: (evt) => eventos.push(evt) }
}

/**
 * O dublê de `trabalho.cabine` (docs/G9-CABINE.md §4 9.3): implementa só
 * `ver`/`estado`, o par que `CabineParaMiniatura` pede. `ociosoDesdeMs` e o
 * comportamento de `ver` são funções injetadas — cada teste molda o cenário
 * que precisa (ativa, ociosa, lenta, com erro) sem duplicar a classe.
 */
function criarCabineFalsa({ ociosoDesdeMs = () => 0, ver, atrasoVerMs = 0 } = {}) {
  let chamadasEstado = 0
  let chamadasVer = 0
  let emVoo = 0
  let maxEmVoo = 0
  return {
    async estado() {
      chamadasEstado++
      return { ok: true, url: 'https://exemplo.test/pagina', titulo: 'Exemplo', ociosoDesdeMs: ociosoDesdeMs() }
    },
    async ver(largura) {
      chamadasVer++
      emVoo++
      maxEmVoo = Math.max(maxEmVoo, emVoo)
      try {
        if (atrasoVerMs) await esperar(atrasoVerMs)
        if (ver) return ver(largura)
        return {
          ok: true,
          base64: Buffer.from('quadro-de-mentira').toString('base64'),
          mimeType: 'image/jpeg',
          largura,
          altura: Math.round(largura * 0.6)
        }
      } finally {
        emVoo--
      }
    },
    get chamadasEstado() {
      return chamadasEstado
    },
    get chamadasVer() {
      return chamadasVer
    },
    get maxEmVoo() {
      return maxEmVoo
    }
  }
}

const TIMERS_RAPIDOS = { intervaloMs: 40, ociosoLimiteMs: 150, backoffMs: 60 }

await verificar('sem consumidor: zero chamadas SSH', async () => {
  const cabine = criarCabineFalsa()
  const log = criarLogFalso()
  const emissor = criarEmissorFalso()
  const servico = new MiniaturaCabineService({ cabine, log, emit: emissor.emit, ...TIMERS_RAPIDOS })

  // Nunca chama observar(true) — 5 "tiques" de folga (o dobro do intervalo).
  await esperar(TIMERS_RAPIDOS.intervaloMs * 5)

  assert(cabine.chamadasEstado === 0, `esperava 0 chamadas a estado(), veio ${cabine.chamadasEstado}`)
  assert(cabine.chamadasVer === 0, `esperava 0 chamadas a ver(), veio ${cabine.chamadasVer}`)
  servico.destruir()
})

await verificar('com consumidor e cabine ativa: ~1 chamada por intervalo, e para ao sair o último consumidor', async () => {
  const cabine = criarCabineFalsa()
  const log = criarLogFalso()
  const emissor = criarEmissorFalso()
  const servico = new MiniaturaCabineService({ cabine, log, emit: emissor.emit, ...TIMERS_RAPIDOS })

  servico.observar(true)
  await esperarAte(() => cabine.chamadasVer >= 4, { timeoutMs: 2000 })
  assert(servico.observando, 'o laço deveria estar rodando com consumidor ativo')

  const quadros = emissor.eventos.filter((e) => e.kind === 'cabine-miniatura' && !e.ausente)
  assert(quadros.length >= 4, `esperava ao menos 4 quadros emitidos, veio ${quadros.length}`)
  assert(typeof quadros[0].jpegBase64 === 'string' && quadros[0].jpegBase64.length > 0, 'o quadro deveria trazer o jpeg em base64')
  assert(quadros[0].url === 'https://exemplo.test/pagina', 'o quadro deveria trazer a URL do estado()')

  // Dois consumidores (vitrine + mesa): sair de um não pode desligar o laço.
  servico.observar(true)
  servico.observar(false)
  await esperar(TIMERS_RAPIDOS.intervaloMs * 2)
  assert(servico.observando, 'com um segundo observador ainda de pé, o laço não pode parar')

  servico.observar(false)
  assert(!servico.observando, 'sem consumidor nenhum, o laço deveria parar na hora')
  const chamadasAntes = cabine.chamadasVer
  await esperar(TIMERS_RAPIDOS.intervaloMs * 3)
  assert(cabine.chamadasVer === chamadasAntes, 'depois do último observar(false), não pode sair chamada nova')

  servico.destruir()
})

await verificar('chamada lenta nunca se sobrepõe (nenhuma ver() em voo ao mesmo tempo)', async () => {
  // Atraso bem maior que o intervalo — se o pulo do tique não funcionasse,
  // duas (ou mais) `ver()` estariam em voo juntas.
  const cabine = criarCabineFalsa({ atrasoVerMs: TIMERS_RAPIDOS.intervaloMs * 4 })
  const log = criarLogFalso()
  const emissor = criarEmissorFalso()
  const servico = new MiniaturaCabineService({ cabine, log, emit: emissor.emit, ...TIMERS_RAPIDOS })

  servico.observar(true)
  await esperar(TIMERS_RAPIDOS.intervaloMs * 10)
  servico.observar(false)

  assert(cabine.chamadasVer >= 1, 'esperava ao menos uma chamada a ver() ter completado')
  assert(cabine.maxEmVoo <= 1, `havia ${cabine.maxEmVoo} chamada(s) de ver() em voo ao mesmo tempo`)
  servico.destruir()
})

await verificar('cabine ociosa por 30s (aqui, ociosoLimiteMs): um único evento ausente e depois zero chamadas', async () => {
  let ativa = true
  const cabine = criarCabineFalsa({ ociosoDesdeMs: () => (ativa ? 0 : TIMERS_RAPIDOS.ociosoLimiteMs + 50) })
  const log = criarLogFalso()
  const emissor = criarEmissorFalso()
  const servico = new MiniaturaCabineService({ cabine, log, emit: emissor.emit, ...TIMERS_RAPIDOS })

  servico.observar(true)
  await esperarAte(() => cabine.chamadasVer >= 2, { timeoutMs: 2000 })

  ativa = false // a cabine "parou de ser usada" — o próximo tique já vê ociosa
  await esperarAte(
    () => emissor.eventos.some((e) => e.kind === 'cabine-miniatura' && e.ausente === true),
    { timeoutMs: 2000 }
  )
  assert(!servico.observando, 'depois de ausente, o laço deveria parar de perguntar')

  const chamadasEstadoNoMomento = cabine.chamadasEstado
  const chamadasVerNoMomento = cabine.chamadasVer
  await esperar(TIMERS_RAPIDOS.intervaloMs * 5)
  assert(cabine.chamadasEstado === chamadasEstadoNoMomento, 'não pode sair nem um estado() novo depois de ausente')
  assert(cabine.chamadasVer === chamadasVerNoMomento, 'não pode sair nem um ver() novo depois de ausente')

  const ausentes = emissor.eventos.filter((e) => e.kind === 'cabine-miniatura' && e.ausente === true)
  assert(ausentes.length === 1, `esperava exatamente 1 evento ausente, veio ${ausentes.length}`)

  servico.destruir()
})

await verificar('erro de SSH: log miniatura-erro + backoff, e recuperação sozinha', async () => {
  let falhasRestantes = 2
  const cabine = criarCabineFalsa({
    ver: () => {
      if (falhasRestantes > 0) {
        falhasRestantes--
        throw new Error('ssh: connection refused (simulado)')
      }
      return {
        ok: true,
        base64: Buffer.from('quadro-recuperado').toString('base64'),
        mimeType: 'image/jpeg',
        largura: 320,
        altura: 200
      }
    }
  })
  const log = criarLogFalso()
  const emissor = criarEmissorFalso()
  const servico = new MiniaturaCabineService({ cabine, log, emit: emissor.emit, ...TIMERS_RAPIDOS })

  servico.observar(true)

  await esperarAte(() => log.linhas.some((l) => l.evento === 'miniatura-erro'), { timeoutMs: 2000 })
  assert(
    emissor.eventos.every((e) => e.kind !== 'cabine-miniatura' || e.ausente),
    'nenhum quadro de verdade deveria ter saído antes da recuperação'
  )

  // A recuperação: depois do backoff, o laço tenta de novo sozinho e agora
  // `ver()` já não falha mais.
  await esperarAte(
    () => emissor.eventos.some((e) => e.kind === 'cabine-miniatura' && !e.ausente),
    { timeoutMs: 3000 }
  )
  servico.observar(false)
  servico.destruir()
})

await verificar('miniatura-custo: tamanho médio e duração média a cada N quadros', async () => {
  const cabine = criarCabineFalsa()
  const log = criarLogFalso()
  const emissor = criarEmissorFalso()
  const servico = new MiniaturaCabineService({
    cabine,
    log,
    emit: emissor.emit,
    ...TIMERS_RAPIDOS,
    quadrosPorAmostraCusto: 3
  })

  servico.observar(true)
  const linha = await esperarAte(() => log.linhas.find((l) => l.evento === 'miniatura-custo'), {
    timeoutMs: 2000
  })
  servico.observar(false)

  assert(linha.dados.quadros === 3, `esperava a janela fechar em 3 quadros, veio ${linha.dados.quadros}`)
  assert(linha.dados.tamanhoMedioBytes > 0, 'tamanho médio deveria ser maior que zero')
  assert(linha.dados.duracaoMediaMs >= 0, 'duração média não pode ser negativa')

  servico.destruir()
})

rmSync(DIST_TESTE, { recursive: true, force: true })

console.log(falhou ? `\n${falhou}/${total} falharam` : `\nOK — ${total}/${total} (miniatura da cabine)`)
process.exitCode = falhou ? 1 : 0
