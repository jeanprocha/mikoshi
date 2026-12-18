/**
 * Atividade nova, sessão nova — e o comando curto que não vira atividade (2026-10-24, "Bloco 6" itens 1 e 2).
 *
 *   node scripts/testar-sessao-por-atividade.mjs
 *
 * Item 1: a atividade A fecha, a Arquiteta pergunta "e agora?", e a resposta do Jean (um pedido novo) abre uma
 * sessão nova do SDK, sem `resume` — mas a relançada no meio da MESMA atividade continua a conversa.
 * Item 2: "Assuma a registrada X" não deixa a casca `recebida` do próprio pedido barrar o assumir.
 *
 * A ponte lê HOME, a sessão a retomar e a chave na carga do módulo: os três vêm antes do import.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const home = mkdtempSync(join(tmpdir(), 'sessao-por-atividade-'))
process.env.HOME = home
process.argv[3] = 'sessao-velha'
process.argv[4] = 'arq-teste'
const sessoes = join(home, 'mikoshi-ponte', 'sessoes')
mkdirSync(sessoes, { recursive: true })
const { main, devePedirSessaoNova, promptDeSessaoNova, deveRetomarSessao, fecharRecebidaAoAssumir, hookAssumirFechaRecebida, pedidoDoGate } = await import(
  pathToFileURL(resolve('ponte/ponte-arquiteta.mjs')).href
)

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${String(detalhe).slice(0, 600)}` : ''}`)
  } else console.log(`  ✓ ${rotulo}`)
}
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms))

const pasta = (slug) => join(home, 'atividades', slug)
const gravar = (slug, estado) => {
  mkdirSync(pasta(slug), { recursive: true })
  writeFileSync(join(pasta(slug), 'atividade.json'), JSON.stringify({ apelido: 'teste', slug, titulo: slug, estado, fases: [] }))
  writeFileSync(join(pasta(slug), 'historico.md'), '# Pedido recebido\n')
}

// ---------------------------------------------------------------------------
// Puras
// ---------------------------------------------------------------------------
conferir('devePedirSessaoNova: fechou uma e não há viva', devePedirSessaoNova({ modo: undefined, encerrada: { slug: 'a', tipo: 'concluida' }, viva: null }) === true)
conferir('devePedirSessaoNova: com atividade viva a conversa continua', devePedirSessaoNova({ modo: undefined, encerrada: { slug: 'a', tipo: 'concluida' }, viva: { slug: 'b' } }) === false)
conferir('devePedirSessaoNova: nada fechou, nada muda', devePedirSessaoNova({ modo: undefined, encerrada: null, viva: null }) === false)
conferir('devePedirSessaoNova: exec-spec/exec-plan/consulta nunca (a SPEC mora no prompt de sistema)', ['exec-spec', 'exec-plan', 'consulta'].every((modo) => !devePedirSessaoNova({ modo, encerrada: { slug: 'a', tipo: 'concluida' }, viva: null })))
const prompt = promptDeSessaoNova({ encerrada: { slug: 'a-1', tipo: 'cancelada' }, pergunta: 'Quer que eu assuma a B?', resposta: 'sim, assuma' })
conferir('promptDeSessaoNova: diz que é nova, qual fechou, e leva pergunta e resposta', prompt.includes('NOVA') && prompt.includes('a-1') && prompt.includes('cancelada') && prompt.includes('Quer que eu assuma a B?') && prompt.includes('sim, assuma'), prompt)

const ev = (...e) => e
const sessaoS = { event: 'sessao', sessionId: 's1' }
const atv = (slug, estado = 'spec') => ({ event: 'atividade', resumo: { slug, estado } })
const fim = (tipo, slug) => ({ event: 'aviso', tipo, atividade: { slug } })
conferir('deveRetomarSessao: mesma atividade, nada fechou antes — retoma', deveRetomarSessao({ sessaoArg: 's1', eventos: ev(sessaoS, atv('b')), slugVivo: 'b' }) === true)
conferir('deveRetomarSessao: a sessão carregou A (fechada) antes de B começar — conversa nova', deveRetomarSessao({ sessaoArg: 's1', eventos: ev(sessaoS, atv('a'), fim('concluida', 'a'), atv('b')), slugVivo: 'b' }) === false)
conferir('deveRetomarSessao: o fechamento de A veio DEPOIS de B começar (B segue viva) — retoma', deveRetomarSessao({ sessaoArg: 's1', eventos: ev(sessaoS, atv('b'), fim('concluida', 'a')), slugVivo: 'b' }) === true)
conferir('deveRetomarSessao: B registrada durante A não é o começo de B', deveRetomarSessao({ sessaoArg: 's1', eventos: ev(sessaoS, atv('a'), atv('b', 'registrada'), fim('cancelada', 'a'), atv('b')), slugVivo: 'b' }) === false)
conferir('deveRetomarSessao: a recebida fechada como respondida era um comando — retoma', deveRetomarSessao({ sessaoArg: 's1', eventos: ev(sessaoS, atv('r', 'recebida'), { event: 'atividade-respondida', slug: 'r' }, atv('x')), slugVivo: 'x' }) === true)
conferir('deveRetomarSessao: sessão que o jsonl não conhece, ou sem atividade viva — retoma como sempre', deveRetomarSessao({ sessaoArg: 'outra', eventos: ev(sessaoS, atv('a'), fim('concluida', 'a')), slugVivo: 'b' }) === true && deveRetomarSessao({ sessaoArg: 's1', eventos: ev(sessaoS), slugVivo: undefined }) === true)

// ---------------------------------------------------------------------------
// O pedido que fecha o cartão do gate é o da PRÓPRIA atividade (24/10)
// ---------------------------------------------------------------------------
{
  const gravarCom = (slug, estado, extra) => {
    mkdirSync(pasta(slug), { recursive: true })
    writeFileSync(join(pasta(slug), 'atividade.json'), JSON.stringify({ apelido: 'teste', slug, titulo: slug, objetivo: 'objetivo próprio de ' + slug, estado, fases: [], ...extra }))
  }
  const primeiro = "Assuma 'Corrigir a rota GET /clientes'"
  gravarCom('teste-comum', 'spec', {})
  const comum = pedidoDoGate(home, 'teste', primeiro)
  conferir('pedidoDoGate: atividade comum mostra a mensagem do Jean, literal', comum?.titulo === 'O pedido, como o Jean escreveu' && comum.texto === primeiro, JSON.stringify(comum))
  rmSync(pasta('teste-comum'), { recursive: true, force: true })
  gravarCom('teste-filha', 'spec', { origem: { slug: 'teste-mae', titulo: 'A mãe', motivo: 'm', em: 'x' } })
  const filha = pedidoDoGate(home, 'teste', 'pedido da mãe')
  conferir('pedidoDoGate: nascida de achado mostra o objetivo dela, nunca o pedido da origem', filha?.texto === 'objetivo próprio de teste-filha' && !filha.titulo.includes('Jean escreveu') && filha.titulo.includes('A mãe'), JSON.stringify(filha))
  rmSync(pasta('teste-filha'), { recursive: true, force: true })
  gravarCom('teste-solta', 'spec', { assumidaDeRegistrada: true })
  conferir('pedidoDoGate: registrada sem mãe e assumida também mostra o objetivo', pedidoDoGate(home, 'teste', 'outro')?.texto === 'objetivo próprio de teste-solta')
  rmSync(pasta('teste-solta'), { recursive: true, force: true })
  conferir('pedidoDoGate: sem atividade viva e sem mensagem, sem bloco', pedidoDoGate(home, 'teste', '  ') === null)
  conferir('pedidoDoGate: sem home (teste da ponte sem sessão), cai na mensagem', pedidoDoGate(undefined, undefined, 'oi')?.texto === 'oi')
}

// ---------------------------------------------------------------------------
// Item 2: assumir a registrada com a casca `recebida` do próprio pedido
// ---------------------------------------------------------------------------
{
  gravar('teste-casca', 'recebida')
  const emitidos = []
  const hook = hookAssumirFechaRecebida(home, 'teste', (e) => emitidos.push(e))
  const saida = await hook({ tool_name: 'mcp__arquiteta__assumir_atividade', tool_input: { slug: 'teste-registrada', tipo: 'x', porte: 'y' } })
  const fechada = existsSync(join(home, 'backlog', 'teste-casca', 'atividade.json')) ? JSON.parse(readFileSync(join(home, 'backlog', 'teste-casca', 'atividade.json'), 'utf8')) : null
  conferir('assumir_atividade: o hook nunca bloqueia a ferramenta', JSON.stringify(saida) === '{}')
  conferir('assumir_atividade: a casca recebida fecha como respondida (concluída, não cancelada), no backlog', fechada?.estado === 'concluida' && fechada.respondida === true && !existsSync(pasta('teste-casca')), JSON.stringify(fechada))
  conferir('assumir_atividade: um evento diz que a casca foi respondida', emitidos.some((e) => e.event === 'atividade-respondida' && e.slug === 'teste-casca' && e.motivo === 'assumiu-registrada'))
  conferir('assumir_atividade: a história guarda o porquê', readFileSync(join(home, 'backlog', 'teste-casca', 'historico.md'), 'utf8').includes('teste-registrada'))

  gravar('teste-em-spec', 'spec')
  const outros = []
  conferir('assumir_atividade: atividade de verdade ativa não é tocada (a ferramenta recusa sozinha)', fecharRecebidaAoAssumir(home, 'teste', 'teste-registrada', (e) => outros.push(e)) === false && existsSync(pasta('teste-em-spec')) && outros.length === 0)
  rmSync(pasta('teste-em-spec'), { recursive: true, force: true })
  gravar('teste-mesmo', 'recebida')
  conferir('assumir_atividade: a própria recebida (mesmo slug) não se fecha', fecharRecebidaAoAssumir(home, 'teste', 'teste-mesmo', () => {}) === false && existsSync(pasta('teste-mesmo')))
  rmSync(pasta('teste-mesmo'), { recursive: true, force: true })
  conferir('assumir_atividade: sem hook defeituoso — entrada estranha devolve {} e não lança', JSON.stringify(await hook(undefined)) === '{}')
}

// 18/12: sob executor o hook não fecha a casca `recebida` quando a ferramenta vai recusar (slug que não é o da abertura).
{
  const antes = { e: process.env.MIKOSHI_EXECUTOR, s: process.env.MIKOSHI_ASSUMIR_SLUG }
  try {
    process.env.MIKOSHI_EXECUTOR = '1'
    delete process.env.MIKOSHI_ASSUMIR_SLUG
    gravar('teste-casca-exec', 'recebida')
    const hook = hookAssumirFechaRecebida(home, 'teste', () => {})
    await hook({ tool_name: 'mcp__arquiteta__assumir_atividade', tool_input: { slug: 'teste-outra' } })
    conferir('executor sem slug da abertura: o hook não fecha a recebida', existsSync(pasta('teste-casca-exec')))
    process.env.MIKOSHI_ASSUMIR_SLUG = 'teste-da-abertura'
    await hook({ tool_name: 'mcp__arquiteta__assumir_atividade', tool_input: { slug: 'teste-outra' } })
    conferir('executor com slug divergente: o hook não fecha a recebida', existsSync(pasta('teste-casca-exec')))
    const emitidos = []
    await hookAssumirFechaRecebida(home, 'teste', (e) => emitidos.push(e))({ tool_name: 'mcp__arquiteta__assumir_atividade', tool_input: { slug: 'teste-da-abertura' } })
    conferir('executor com o slug da abertura: o hook fecha a recebida, como sem executor', !existsSync(pasta('teste-casca-exec')) && emitidos.some((e) => e.event === 'atividade-respondida'))
    delete process.env.MIKOSHI_EXECUTOR
    gravar('teste-casca-sem', 'recebida')
    await hook({ tool_name: 'mcp__arquiteta__assumir_atividade', tool_input: { slug: 'teste-outra' } })
    conferir('sem executor o hook fecha a recebida com qualquer slug, como sempre', !existsSync(pasta('teste-casca-sem')))
  } finally {
    for (const [k, v] of [['MIKOSHI_EXECUTOR', antes.e], ['MIKOSHI_ASSUMIR_SLUG', antes.s]]) v === undefined ? delete process.env[k] : (process.env[k] = v)
  }
}

// ---------------------------------------------------------------------------
// Item 1: o laço de pernas
// ---------------------------------------------------------------------------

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
    }, 30)
  })
}

/**
 * Uma `query` falsa. A primeira perna (se `roteiro` vier) fecha a atividade, pergunta ao Jean e, depois da resposta,
 * espera o `interrupt()`; as outras só devolvem um `result`. Guarda prompt e `resume` de cada perna.
 */
function queryFalsa({ aoPerguntar, texto = 'pronto' }) {
  const pernas = []
  let opcoes = null
  const fn = ({ prompt, options }) => {
    const perna = { prompt, resume: options.resume, model: options.model, systemPrompt: options.systemPrompt, interrompida: false }
    pernas.push(perna)
    const numero = pernas.length
    return {
      async *[Symbol.asyncIterator]() {
        yield { type: 'system', subtype: 'init', session_id: `s${numero}`, model: options.model ?? 'm' }
        if (numero === 1 && aoPerguntar) {
          await aoPerguntar(opcoes)
          yield { type: 'user', message: { content: [] } }
          for (let i = 0; i < 100 && !perna.interrompida; i++) await dormir(20)
          return
        }
        yield { type: 'result', subtype: 'success', result: texto, total_cost_usd: 0.01, session_id: `s${numero}` }
      },
      interrupt: async () => {
        perna.interrompida = true
      }
    }
  }
  return { fn, pernas, definirOpcoes: (o) => (opcoes = o) }
}

async function rodar(q) {
  const saida = []
  const original = process.stdout.write.bind(process.stdout)
  process.stdout.write = (l) => (saida.push(String(l)), true)
  try {
    await main({
      pedido: 'faça o trabalho',
      mensagemJean: 'faça o trabalho',
      projeto: { apelido: 'teste', pasta: join(home, 'projeto') },
      home,
      queryFn: q.fn,
      ferramentas: {
        criar: (opts) => {
          q.definirOpcoes(opts)
          return {}
        },
        estimarCustoUsd: null,
        blocoContextoDoProjeto: () => '\n[CONTEXTO DO PROJETO]'
      },
      contratos: { arquiteta: 'CONTRATO', executor: '', revisor: '', situacionais: {} },
      lerFicha: null,
      sair: () => {}
    })
  } finally {
    process.stdout.write = original
  }
  return saida.join('').split('\n').filter((l) => l.trim().startsWith('{')).map((l) => JSON.parse(l))
}

try {
  rmSync(join(home, 'atividades'), { recursive: true, force: true })

  // A atividade A fecha; a Arquiteta pergunta "e agora?"; o Jean responde com um pedido novo.
  gravar('teste-a', 'executando')
  const q1 = queryFalsa({
    aoPerguntar: async (opts) => {
      opts.emitir({ event: 'aviso', tipo: 'concluida', atividade: { titulo: 'A', slug: 'teste-a' }, texto: 'A foi concluída' })
      writeFileSync(join(pasta('teste-a'), 'atividade.json'), JSON.stringify({ apelido: 'teste', slug: 'teste-a', titulo: 'A', estado: 'concluida', fases: [] }))
      const resposta = responderQuandoPerguntar('agora quero o relatório de pendências')
      await opts.perguntar({ tipo: 'pergunta', texto: 'A terminou. O que mais?' })
      await resposta
    }
  })
  const e1 = await rodar(q1)
  conferir('fechou A e o Jean respondeu: abre uma segunda perna (sessão nova)', q1.pernas.length === 2, JSON.stringify(q1.pernas.map((p) => p.prompt?.slice(0, 40))))
  conferir('a primeira perna retoma a sessão que o vigia/web mandou (mesma atividade, nada fechado antes)', q1.pernas[0]?.resume === 'sessao-velha', JSON.stringify(q1.pernas[0]))
  conferir('a segunda perna NÃO leva resume', q1.pernas[1] && q1.pernas[1].resume === undefined, JSON.stringify(q1.pernas[1]))
  conferir('a segunda perna recebe a pergunta, a resposta do Jean e o aviso de sessão nova', q1.pernas[1]?.prompt.includes('NOVA') && q1.pernas[1].prompt.includes('A terminou. O que mais?') && q1.pernas[1].prompt.includes('agora quero o relatório de pendências'), q1.pernas[1]?.prompt)
  conferir('o contexto do projeto continua no prompt de sistema da sessão nova', q1.pernas[1]?.systemPrompt?.includes('[CONTEXTO DO PROJETO]') && q1.pernas[1].systemPrompt.startsWith('CONTRATO'))
  conferir('a primeira perna foi interrompida (a conversa antiga não segue)', q1.pernas[0]?.interrompida === true)
  const marca = e1.find((e) => e.event === 'sessao-nova' && e.motivo === 'atividade-fechada-e-pedido-novo')
  conferir('o log marca a sessão nova, com a atividade que fechou', marca?.slugAnterior === 'teste-a', JSON.stringify(e1.map((e) => e.event)))
  conferir('o log tem as duas sessões (s1 e s2) para o vigia retomar a última', e1.filter((e) => e.event === 'sessao').map((e) => e.sessionId).join() === 's1,s2')
  conferir('um turno-fim só, com o custo da perna final', e1.filter((e) => e.event === 'turno-fim').length === 1)

  // Relançada (vigia/web) com o `sessionId` do jsonl: se a sessão já carregou outra atividade, B começa conversa nova;
  // se não, a retomada no meio da mesma atividade continua.
  const jsonl = join(sessoes, 'arq-teste.jsonl')
  const linhas = (...l) => l.map((e) => JSON.stringify(e)).join('\n') + '\n'
  rmSync(join(home, 'atividades'), { recursive: true, force: true })
  gravar('teste-b', 'spec')
  writeFileSync(jsonl, linhas({ event: 'sessao', sessionId: 'sessao-velha' }, atv('teste-a'), fim('concluida', 'teste-a'), atv('teste-b')))
  const q3 = queryFalsa({ texto: '' })
  const e3 = await rodar(q3)
  conferir('relançada numa sessão que já carregou A (fechada): B abre conversa nova, e o log diz', q3.pernas[0]?.resume === undefined && e3.some((e) => e.event === 'sessao-nova' && e.motivo === 'atividade-anterior-fechada' && e.slug === 'teste-b'), JSON.stringify(q3.pernas[0]))
  writeFileSync(jsonl, linhas({ event: 'sessao', sessionId: 'sessao-velha' }, atv('teste-b')))
  const q4 = queryFalsa({ texto: '' })
  await rodar(q4)
  conferir('relançada no meio da MESMA atividade: continua a mesma conversa (resume)', q4.pernas[0]?.resume === 'sessao-velha', JSON.stringify(q4.pernas[0]))
  rmSync(jsonl, { force: true })

  // Com atividade viva, a pergunta é da atividade: a conversa continua (nada de sessão nova).
  rmSync(join(home, 'atividades'), { recursive: true, force: true })
  gravar('teste-b', 'executando')
  const q2 = queryFalsa({
    aoPerguntar: async (opts) => {
      const resposta = responderQuandoPerguntar('use a opção 2')
      await opts.perguntar({ tipo: 'pergunta', texto: 'Qual opção?' })
      await resposta
      // Sem sessão nova pedida, ninguém interrompe: a perna segue sozinha até o fim.
      q2.pernas[0].interrompida = true
    }
  })
  await rodar(q2)
  conferir('com atividade viva a resposta não abre sessão nova', q2.pernas.length === 1 && q2.pernas[0].interrompida === true, JSON.stringify(q2.pernas.map((p) => p.prompt?.slice(0, 30))))
} finally {
  rmSync(home, { recursive: true, force: true })
}

console.log(`${total - falhou}/${total} casos passaram`)
process.exit(falhou ? 1 : 0)
