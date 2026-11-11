#!/usr/bin/env node
/**
 * TESTE SECO da iniciativa com orçamento (etapa 9.6/9.7, docs/G9-CABINE.md
 * §4 9.6 e §4 9.7 — `src/main/iniciativas.ts` e `src/main/briefingManha.ts`).
 *
 * Seco quer dizer: nenhum modelo é chamado de verdade (o Haiku do briefing e
 * o do relato da volta entram como função falsa), nenhum SSH, e o "HOME" é
 * uma pasta temporária — nada aqui toca `~/Mikoshi` de verdade. O relógio
 * também é injetado (`agora: () => Date`), para os testes de "só depois das
 * 5h" e "só uma vez por dia" não dependerem da hora em que o teste roda.
 *
 * O que ele prova, em ordem:
 *
 *  1. Teto de interrupções: no máximo 3 por hora (janela deslizante), e
 *     discreto sempre recusa.
 *  2. Diário de iniciativas: `anotar` grava, `deHoje` lê, uma linha por item.
 *  3. Fila da volta: acumula, `relatoDaVolta` devolve e esvazia, e sobrevive
 *     a "reiniciar o app" (uma segunda instância apontando pro mesmo HOME
 *     falso lê o que a primeira deixou em disco).
 *  4. `foiVoltaDeOciosidadeLonga`: só é verdadeiro com a transição
 *     "estava ocioso, agora não está" E pelo menos 20 min de ausência.
 *  5. `montarRelatoDaVolta`: até 2 itens concatena sem chamar modelo; acima
 *     disso chama o resumidor injetado; se o resumidor falhar, cai para a
 *     concatenação em vez de ficar muda.
 *  6. Briefing da manhã: só depois das 5h, só uma vez por dia (relógio
 *     injetado), "nada novo" sem ingredientes, e o Haiku falso é chamado só
 *     quando há algo a dizer.
 *
 * Rode com `npm run test:iniciativas`.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

/** Bundla um .ts do main num .mjs isolado, para importar sem subir o Electron (mesmo padrão de testar-persona.mjs/testar-mente.mjs). */
function bundlar(entrada, externos = []) {
  const dir = mkdtempSync(join(DIST_TESTE, 'iniciativas-'))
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

const { IniciativasService, foiVoltaDeOciosidadeLonga, montarRelatoDaVolta } = await import(
  pathToFileURL(bundlar('src/main/iniciativas.ts')).href
)
const { BriefingManha } = await import(
  pathToFileURL(bundlar('src/main/briefingManha.ts', ['@anthropic-ai/claude-agent-sdk'])).href
)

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

function novoHomeFalso() {
  return mkdtempSync(join(tmpdir(), 'mikoshi-iniciativas-teste-'))
}

function novoLog() {
  const linhas = []
  return { linhas, log: { write: (evento, dados) => linhas.push({ evento, dados }) } }
}

/** 2026-09-09 10:00 local — um horário fixo, sempre depois das 5h, para os testes que não são sobre a hora do dia. */
const DIA_1_10H = new Date(2026, 8, 9, 10, 0, 0)
const DIA_1_04H = new Date(2026, 8, 9, 4, 0, 0)
const DIA_2_10H = new Date(2026, 8, 10, 10, 0, 0)

// ------------------------------------------------------- 1. teto de interrupções
await verificar('podeInterromper: libera até o teto, recusa a partir dele', () => {
  const home = novoHomeFalso()
  try {
    const { log } = novoLog()
    let agora = DIA_1_10H.getTime()
    const relogio = () => new Date(agora)
    const svc = new IniciativasService({ baseDir: home, log, agora: relogio, tetoPorHora: 3 })

    for (let i = 0; i < 3; i++) {
      assert(svc.podeInterromper(false), `interrupção ${i + 1} deveria ser permitida`)
      svc.registrarInterrupcao(`motivo-${i}`)
      agora += 60_000 // um minuto entre cada uma — todas dentro da mesma janela de hora
    }
    assert(!svc.podeInterromper(false), 'a quarta interrupção na mesma hora deveria ser recusada')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

await verificar('podeInterromper: discreto recusa mesmo com o teto livre', () => {
  const home = novoHomeFalso()
  try {
    const svc = new IniciativasService({ baseDir: home, agora: () => DIA_1_10H })
    assert(!svc.podeInterromper(true), 'discreto deveria recusar sempre')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

await verificar('podeInterromper: janela deslizante libera de novo depois de uma hora', () => {
  const home = novoHomeFalso()
  try {
    let agora = DIA_1_10H.getTime()
    const svc = new IniciativasService({ baseDir: home, agora: () => new Date(agora), tetoPorHora: 3 })
    for (let i = 0; i < 3; i++) svc.registrarInterrupcao(`motivo-${i}`)
    assert(!svc.podeInterromper(false), 'teto deveria estar estourado')
    agora += 61 * 60_000 // uma hora e um minuto depois
    assert(svc.podeInterromper(false), 'depois de uma hora as interrupções antigas deveriam sair da janela')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// ------------------------------------------------------------- 2. diário
await verificar('anotar grava uma linha e deHoje lê de volta', () => {
  const home = novoHomeFalso()
  try {
    const svc = new IniciativasService({ baseDir: home, agora: () => DIA_1_10H })
    svc.anotar({ oQue: 'revisei o PLAN.md', porQue: 'o Jean tinha pedido ontem' })
    svc.anotar({ oQue: 'rodei o verify', porQue: 'terminei a fase 2', resultado: 'passou' })
    const diario = svc.deHoje()
    assert(diario.includes('revisei o PLAN.md'), 'primeira linha não apareceu no diário')
    assert(diario.includes('rodei o verify'), 'segunda linha não apareceu no diário')
    assert(diario.includes('passou'), 'resultado não apareceu na linha')
    assert(
      existsSync(join(home, 'iniciativas', '2026-09-09.md')),
      'o arquivo do dia deveria existir em disco'
    )
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

await verificar('deHoje devolve vazio quando nada foi anotado', () => {
  const home = novoHomeFalso()
  try {
    const svc = new IniciativasService({ baseDir: home, agora: () => DIA_1_10H })
    assert(svc.deHoje() === '', 'deveria ser vazio sem nenhuma anotação')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------- 3. fila da volta
await verificar('guardarParaAVolta acumula e relatoDaVolta esvazia', () => {
  const home = novoHomeFalso()
  try {
    const svc = new IniciativasService({ baseDir: home, agora: () => DIA_1_10H })
    svc.guardarParaAVolta('o deploy da homologação passou')
    svc.guardarParaAVolta('chegaram três e-mails que não importam')
    const itens = svc.relatoDaVolta()
    assert(itens.length === 2, `esperava 2 itens, veio ${itens.length}`)
    assert(svc.relatoDaVolta().length === 0, 'a fila deveria estar vazia depois do relato')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

await verificar('a fila da volta sobrevive a "reiniciar o app" (persistência em disco)', () => {
  const home = novoHomeFalso()
  try {
    const svc1 = new IniciativasService({ baseDir: home, agora: () => DIA_1_10H })
    svc1.guardarParaAVolta('item que ficou pendente quando o app fechou')

    // Uma SEGUNDA instância, apontando para o MESMO home falso — simula o
    // app sendo reaberto sem que nada tenha sido perdido.
    const svc2 = new IniciativasService({ baseDir: home, agora: () => DIA_1_10H })
    const itens = svc2.relatoDaVolta()
    assert(itens.length === 1, `esperava 1 item recuperado do disco, veio ${itens.length}`)
    assert(itens[0].includes('ficou pendente'), 'o texto recuperado não bate com o que foi guardado')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// --------------------------------------------------- 4. a regra da volta
await verificar('foiVoltaDeOciosidadeLonga: só com transição E >= 20 min', () => {
  const VINTE_MIN = 20 * 60_000
  const ATIVO = 5_000
  assert(
    foiVoltaDeOciosidadeLonga(25 * 60_000, 1_000, VINTE_MIN, ATIVO) === true,
    '25 min ocioso -> ativo agora deveria contar como volta longa'
  )
  assert(
    foiVoltaDeOciosidadeLonga(10 * 60_000, 1_000, VINTE_MIN, ATIVO) === false,
    '10 min ocioso não chega ao limiar de 20 min'
  )
  assert(
    foiVoltaDeOciosidadeLonga(25 * 60_000, 30 * 60_000, VINTE_MIN, ATIVO) === false,
    'sem transição (continua ocioso) não deveria contar'
  )
  assert(
    foiVoltaDeOciosidadeLonga(1_000, 1_000, VINTE_MIN, ATIVO) === false,
    'já estava ativo — não é uma "volta" de coisa nenhuma'
  )
})

// ----------------------------------------------- 5. montarRelatoDaVolta
await verificar('até 2 itens concatena sem chamar o resumidor', async () => {
  let chamado = false
  const texto = await montarRelatoDaVolta(['item um', 'item dois'], async () => {
    chamado = true
    return 'não deveria ser usado'
  })
  assert(!chamado, 'não deveria ter chamado o resumidor com só 2 itens')
  assert(texto === 'item um item dois', `texto inesperado: "${texto}"`)
})

await verificar('acima de 2 itens chama o resumidor injetado', async () => {
  let recebidos = null
  const texto = await montarRelatoDaVolta(['a', 'b', 'c'], async (itens) => {
    recebidos = itens
    return 'resumo curto'
  })
  assert(texto === 'resumo curto', `texto inesperado: "${texto}"`)
  assert(recebidos?.length === 3, 'o resumidor deveria receber os 3 itens')
})

await verificar('se o resumidor falhar, cai para a concatenação', async () => {
  const texto = await montarRelatoDaVolta(['a', 'b', 'c'], async () => {
    throw new Error('modelo fora do ar')
  })
  assert(texto === 'a b c', `esperava a concatenação como rede de segurança, veio "${texto}"`)
})

await verificar('zero itens devolve vazio sem chamar nada', async () => {
  const texto = await montarRelatoDaVolta([], async () => {
    throw new Error('não deveria ser chamado')
  })
  assert(texto === '', 'zero itens deveria devolver string vazia')
})

// -------------------------------------------------------- 6. briefing da manhã
await verificar('briefing: nada antes das 5h', async () => {
  const home = novoHomeFalso()
  try {
    const iniciativas = new IniciativasService({ baseDir: home, agora: () => DIA_1_04H })
    const b = new BriefingManha({ iniciativas, agora: () => DIA_1_04H, chamarHaiku: async () => 'nunca chega aqui' })
    const texto = await b.tentar(() => {
      throw new Error('não deveria coletar antes das 5h')
    })
    assert(texto === null, 'antes das 5h deveria devolver null')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

await verificar('briefing: "nada novo" quando não há ingredientes', async () => {
  const home = novoHomeFalso()
  try {
    const iniciativas = new IniciativasService({ baseDir: home, agora: () => DIA_1_10H })
    let chamouHaiku = false
    const b = new BriefingManha({
      iniciativas,
      agora: () => DIA_1_10H,
      chamarHaiku: async () => {
        chamouHaiku = true
        return 'não deveria ser usado'
      }
    })
    const texto = await b.tentar(() => ({
      lembretesDeHoje: [],
      atividadeArquiteta: null,
      avisosRepresados: [],
      paraAmanha: ''
    }))
    assert(texto === 'Bom dia. Nada novo.', `esperava "nada novo", veio "${texto}"`)
    assert(!chamouHaiku, 'não deveria ter chamado o Haiku sem ingredientes')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

await verificar('briefing: com ingredientes, chama o Haiku falso e fala uma vez só no dia', async () => {
  const home = novoHomeFalso()
  try {
    let agora = DIA_1_10H
    const iniciativas = new IniciativasService({ baseDir: home, agora: () => agora })
    let chamadasHaiku = 0
    const b = new BriefingManha({
      iniciativas,
      agora: () => agora,
      chamarHaiku: async (prompt) => {
        chamadasHaiku++
        assert(prompt.includes('ligar para o dentista'), 'o prompt deveria incluir o lembrete')
        return 'Bom dia. Um lembrete hoje: ligar para o dentista.'
      }
    })
    const ingredientes = () => ({
      lembretesDeHoje: ['ligar para o dentista'],
      atividadeArquiteta: null,
      avisosRepresados: [],
      paraAmanha: ''
    })

    const primeiro = await b.tentar(ingredientes)
    assert(primeiro?.includes('ligar para o dentista'), 'o briefing deveria mencionar o lembrete')
    assert(chamadasHaiku === 1, `esperava 1 chamada ao Haiku, veio ${chamadasHaiku}`)

    // Mesmo dia, mais tarde: não fala de novo.
    agora = new Date(DIA_1_10H.getTime() + 5 * 60 * 60_000)
    const segundo = await b.tentar(ingredientes)
    assert(segundo === null, 'não deveria falar duas vezes no mesmo dia')
    assert(chamadasHaiku === 1, 'não deveria ter chamado o Haiku de novo no mesmo dia')

    // Dia seguinte: fala de novo.
    agora = DIA_2_10H
    const terceiro = await b.tentar(ingredientes)
    assert(terceiro !== null, 'no dia seguinte deveria voltar a falar')
    assert(chamadasHaiku === 2, `esperava 2 chamadas ao Haiku no total, veio ${chamadasHaiku}`)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

await verificar('briefing: se o Haiku falhar, cai para "nada novo" em vez de derrubar o app', async () => {
  const home = novoHomeFalso()
  try {
    const iniciativas = new IniciativasService({ baseDir: home, agora: () => DIA_1_10H })
    const b = new BriefingManha({
      iniciativas,
      agora: () => DIA_1_10H,
      chamarHaiku: async () => {
        throw new Error('modelo fora do ar')
      }
    })
    const texto = await b.tentar(() => ({
      lembretesDeHoje: ['algo'],
      atividadeArquiteta: null,
      avisosRepresados: [],
      paraAmanha: ''
    }))
    assert(texto === 'Bom dia. Nada novo.', `esperava a rede de segurança, veio "${texto}"`)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// --------------------------------------------- 7. "está aí?" (relato pendente)
await verificar('consumirRelatoPendente: devolve o texto guardado, uma vez só', () => {
  const home = novoHomeFalso()
  try {
    const svc = new IniciativasService({ baseDir: home, agora: () => DIA_1_10H })
    svc.guardarRelatoPendente('o deploy passou e chegaram dois e-mails')
    const primeiro = svc.consumirRelatoPendente()
    assert(primeiro === 'o deploy passou e chegaram dois e-mails', `texto inesperado: "${primeiro}"`)
    assert(svc.consumirRelatoPendente() === null, 'a segunda leitura deveria vir vazia (uso único)')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

await verificar('consumirRelatoPendente: null sem nada guardado', () => {
  const home = novoHomeFalso()
  try {
    const svc = new IniciativasService({ baseDir: home, agora: () => DIA_1_10H })
    assert(svc.consumirRelatoPendente() === null, 'sem guardar nada, deveria vir null')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

await verificar('consumirRelatoPendente: expira depois de 2 minutos', () => {
  const home = novoHomeFalso()
  try {
    let agora = DIA_1_10H.getTime()
    const svc = new IniciativasService({ baseDir: home, agora: () => new Date(agora) })
    svc.guardarRelatoPendente('relato que ficou esperando o sim')
    agora += 2 * 60_000 + 1000 // 2 min e 1s depois — fora da janela
    assert(svc.consumirRelatoPendente() === null, 'depois de 2 minutos deveria expirar (voltar null)')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

await verificar('consumirRelatoPendente: ainda vale dentro dos 2 minutos', () => {
  const home = novoHomeFalso()
  try {
    let agora = DIA_1_10H.getTime()
    const svc = new IniciativasService({ baseDir: home, agora: () => new Date(agora) })
    svc.guardarRelatoPendente('relato dentro do prazo')
    agora += 90_000 // 1min30 depois — ainda dentro
    assert(svc.consumirRelatoPendente() === 'relato dentro do prazo', 'dentro de 2 minutos deveria devolver o texto')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

rmSync(DIST_TESTE, { recursive: true, force: true })

console.log(falhou ? `\n${falhou} verificação(ões) falharam` : '\nOK: iniciativas íntegras')
process.exit(falhou ? 1 : 0)
