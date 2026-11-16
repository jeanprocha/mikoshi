/**
 * O turno da Arquiteta que termina com TEXTO numa atividade ainda em curso
 * vira pergunta ao Jean, e a resposta reabre a sessão (2026-10-22, achado da
 * 0.3 da REIN: o processo saía, o vigia relançava minutos depois só para
 * perguntar, e a tela não deixava o Jean responder com a sessão parada).
 *
 *   npm run test:texto-vira-pergunta
 *
 * A ponte lê HOME e a chave da sessão na carga do módulo: os dois vêm antes do import.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

let sessoesDoDuble = 0 // 16/11 (rodada 9, item 9): cada rodada é uma sessão nova; a mesma id com o mesmo total custaria 0 (total acumulado da sessão)
const home = mkdtempSync(join(tmpdir(), 'texto-vira-pergunta-'))
process.env.HOME = home
process.argv[4] = 'arq-teste'
const sessoes = join(home, 'mikoshi-ponte', 'sessoes')
mkdirSync(sessoes, { recursive: true })
const { main, atividadeViva } = await import(pathToFileURL(resolve('ponte/ponte-arquiteta.mjs')).href)

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${String(detalhe).slice(0, 500)}` : ''}`)
  } else console.log(`  ✓ ${rotulo}`)
}

const pastaAtividade = join(home, 'atividades', 'teste-2026-10-22-prova')
const gravarAtividade = (estado) => {
  mkdirSync(pastaAtividade, { recursive: true })
  writeFileSync(join(pastaAtividade, 'atividade.json'), JSON.stringify({ apelido: 'teste', slug: 'teste-2026-10-22-prova', titulo: 'Prova', estado }))
}

/** Uma `query` falsa: cada perna devolve um `result` e registra o prompt que recebeu. */
function queryFalsa(pernas) {
  const prompts = []
  const fn = ({ prompt }) => {
    prompts.push(prompt)
    const perna = pernas[prompts.length - 1] ?? { texto: 'fim' }
    return {
      async *[Symbol.asyncIterator]() {
        perna.antes?.()
        yield { type: 'result', subtype: 'success', result: perna.texto, total_cost_usd: 0.01, session_id: `s${++sessoesDoDuble}` }
      },
      interrupt: async () => {}
    }
  }
  return { fn, prompts }
}

/** Responde a pergunta assim que o arquivo aparecer (o papel da mikoshi-web). */
function responderQuandoPerguntar(texto) {
  const arqPergunta = join(sessoes, 'arq-teste.pergunta.json')
  return new Promise((ok) => {
    const t = setInterval(() => {
      if (!existsSync(arqPergunta)) return
      const p = JSON.parse(readFileSync(arqPergunta, 'utf8'))
      writeFileSync(join(sessoes, 'arq-teste.resposta.json'), JSON.stringify({ id: p.id, texto, aprovado: false }))
      clearInterval(t)
      ok(p)
    }, 50)
  })
}

const rodar = async (pernas) => {
  const q = queryFalsa(pernas)
  const saida = []
  const original = process.stdout.write.bind(process.stdout)
  process.stdout.write = (l) => (saida.push(String(l)), true)
  try {
    await main({
      pedido: 'prove a entrada',
      mensagemJean: 'prove a entrada',
      projeto: { apelido: 'teste', pasta: join(home, 'projeto') },
      home,
      queryFn: q.fn,
      ferramentas: { criar: () => ({}), estimarCustoUsd: null },
      contratos: { arquiteta: 'CONTRATO', executor: '', revisor: '', situacionais: {} },
      lerFicha: null,
      sair: () => {}
    })
  } finally {
    process.stdout.write = original
  }
  const eventos = saida.join('').split('\n').filter((l) => l.trim().startsWith('{')).map((l) => JSON.parse(l))
  return { prompts: q.prompts, eventos }
}

try {
  conferir('atividadeViva: sem pasta de atividades, nada', atividadeViva(home, 'teste') === null)
  gravarAtividade('registrada')
  conferir('atividadeViva: registrada não conta', atividadeViva(home, 'teste') === null)
  gravarAtividade('executando')
  conferir('atividadeViva: executando conta, só do apelido certo', atividadeViva(home, 'teste')?.titulo === 'Prova' && atividadeViva(home, 'outro') === null)

  // Turno 1 termina com o roteiro; o Jean responde; o turno 2 fecha a atividade e termina.
  const respondida = responderQuandoPerguntar('fiz tudo, o papel é gestor')
  const r = await rodar([{ texto: 'Aqui está o roteiro: 1. entre pelo Ctrl-e…' }, { texto: 'Atividade concluída.', antes: () => gravarAtividade('concluida') }])
  const pergunta = await respondida
  conferir('o texto solto vira pergunta, com o roteiro inteiro', pergunta.tipo === 'pergunta' && pergunta.texto.startsWith('Aqui está o roteiro') && pergunta.texto.includes('continua em curso'), JSON.stringify(pergunta).slice(0, 300))
  conferir('a resposta reabre a sessão com o que o Jean disse', r.prompts.length === 2 && r.prompts[1].includes('fiz tudo, o papel é gestor') && r.prompts[1].includes('perguntar_ao_jean'), JSON.stringify(r.prompts))
  conferir('depois que a atividade fecha, o turno termina normalmente (um turno-fim só)', r.eventos.filter((e) => e.event === 'turno-fim').length === 1, JSON.stringify(r.eventos.map((e) => e.event)))

  // Sem atividade viva (uma consulta, um pedido respondido de uma vez): nada muda.
  const s = await rodar([{ texto: 'Respondi a pergunta.' }])
  conferir('sem atividade viva, o texto não vira pergunta', s.prompts.length === 1 && !s.eventos.some((e) => e.event === 'pergunta'), JSON.stringify(s.eventos.map((e) => e.event)))

  // A atividade que nasceu no envio (recebida) e que a Arquiteta não assumiu: era só uma pergunta. A resposta
  // fecha a atividade como respondida e a pasta vai para o backlog — sem virar pergunta ao Jean.
  rmSync(join(home, 'backlog'), { recursive: true, force: true })
  writeFileSync(join(pastaAtividade, 'historico.md'), '# Pedido recebido\n\n> quantas decisões existem?\n')
  gravarAtividade('recebida')
  const q = await rodar([{ texto: 'Duas decisões em vigor.' }])
  const arquivada = join(home, 'backlog', 'teste-2026-10-22-prova')
  const fechada = existsSync(join(arquivada, 'atividade.json')) ? JSON.parse(readFileSync(join(arquivada, 'atividade.json'), 'utf8')) : null
  conferir('recebida não assumida: o texto NÃO vira pergunta', q.prompts.length === 1 && !q.eventos.some((e) => e.event === 'pergunta'), JSON.stringify(q.eventos.map((e) => e.event)))
  conferir(
    'recebida não assumida: fecha como concluída e respondida, no backlog, com a resposta no histórico',
    fechada?.estado === 'concluida' && fechada.respondida === true && fechada.custoTotalUsd > 0 && fechada.pasta === arquivada && !existsSync(pastaAtividade) && readFileSync(join(arquivada, 'historico.md'), 'utf8').includes('Duas decisões em vigor.'),
    JSON.stringify(fechada)
  )
  conferir('recebida não assumida: um evento diz que ela foi respondida', q.eventos.some((e) => e.event === 'atividade-respondida' && e.slug === 'teste-2026-10-22-prova'))
} finally {
  rmSync(home, { recursive: true, force: true })
}

console.log(`${total - falhou}/${total} casos passaram`)
process.exit(falhou ? 1 : 0)
