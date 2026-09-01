#!/usr/bin/env node
/**
 * O CONDUTOR de um caso de eval, rodando na VPS (nível 1 do plano de
 * 2026-08-31, docs/G8-MIKOSHI-SERVIDOR.md).
 *
 * O que ele testa não é código: é a **metodologia**. Um caso monta um mundo
 * conhecido, entrega um pedido à arquiteta de verdade — mesma ponte, mesmo
 * tmux, mesmo contrato vivo —, responde ao gate como o Jean responderia, e
 * devolve um relatório do que aconteceu. Quem julga o relatório é o runner do
 * lado do repositório (`scripts/rodar-evals.mjs`), porque a asserção é a parte
 * que precisa ser lida, versionada e discutida.
 *
 * ## Por que o condutor mora AQUI e não no Windows
 *
 * Responder ao gate é um laço de arquivo com resolução de segundos. Feito por
 * `ssh` a cada tique, seriam centenas de conexões por caso e uma janela de
 * corrida a cada uma. Aqui é `fs` local. O Windows manda o caso e recebe o
 * resultado: duas travessias de rede, não duzentas.
 *
 * ## O isolamento, que não é zelo
 *
 * Cada caso roda com um `home` PRÓPRIO (`~/eval/<caso>`), e isso resolve três
 * coisas de uma vez:
 *
 *  1. **O vigia não enxerga.** Ele varre `~/atividades/`; a atividade do eval
 *     nasce em `~/eval/<caso>/atividades/`. Sem isso, o cron tentaria retomar
 *     um teste no meio — e o teste mediria o vigia, não o método.
 *  2. **O chão do envelope aperta sozinho.** A raiz vira `~/eval/<caso>`, então
 *     um caso não alcança o projeto de outro nem o `~/mikoshi-ponte`.
 *  3. **Chave de sessão própria** (`arq-eval-<caso>`). É a lição direta do
 *     acidente de 2026-08-31, quando dois agentes usaram a mesma chave e um
 *     apagou o fluxo de eventos do outro: coordenação por boa vontade não
 *     segura; nome distinto segura.
 *
 * O preço do `home` próprio é que a `metodologia.md` viva não é lida de lá — o
 * `carregarContratos` procura em `<home>/metodologia.md`. Então ela é COPIADA
 * para dentro do caso na montagem, e o resultado carrega o sha256 do que foi
 * copiado. O eval testa uma versão identificável do contrato, e não "o que
 * estivesse lá naquele minuto".
 */
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

const HOME = process.env.HOME || '/home/jean'
const BASE = join(HOME, 'mikoshi-ponte')
const SESSOES = join(BASE, 'sessoes')
const RAIZ_EVAL = join(HOME, 'eval')

/** De quanto em quanto tempo olhamos a pergunta e o tmux. */
const TIQUE_MS = 1500

function sh(cmd, cwd) {
  try {
    return execFileSync('/bin/sh', ['-c', cmd], { cwd, encoding: 'utf8' }).trim()
  } catch (err) {
    return String(err?.stdout || '') + String(err?.stderr || '')
  }
}

function tmuxVivo(nome) {
  try {
    execFileSync('tmux', ['has-session', '-t', nome], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function lerJson(caminho) {
  try {
    return JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    return null
  }
}

function sha(texto) {
  return createHash('sha256').update(texto).digest('hex').slice(0, 12)
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Monta o mundo do caso do zero, sempre.
 *
 * Apagar e recriar em vez de reaproveitar: um eval que herda sujeira da rodada
 * anterior passa a medir a sujeira. É a mesma razão de o `git init` ser feito
 * aqui e não pressuposto.
 */
function montarMundo(caso) {
  const home = join(RAIZ_EVAL, caso.nome)
  const projeto = join(home, 'projeto')
  rmSync(home, { recursive: true, force: true })
  mkdirSync(projeto, { recursive: true })

  for (const [rel, conteudo] of Object.entries(caso.projeto?.arquivos ?? {})) {
    const alvo = join(projeto, rel)
    mkdirSync(dirname(alvo), { recursive: true })
    writeFileSync(alvo, conteudo, 'utf8')
  }

  sh('git init -q . && git config user.email eval@mikoshi && git config user.name eval', projeto)
  // O `exclude` ANTES do primeiro commit: é ele que cria o caso "o git não vê
  // esta mudança", que é justamente o que alguns casos existem para exercitar.
  const excluir = caso.projeto?.excluir ?? []
  if (excluir.length) {
    writeFileSync(join(projeto, '.git/info/exclude'), `${excluir.join('\n')}\n`, 'utf8')
  }
  sh('git add -A && git commit -q -m "estado inicial do caso" --allow-empty', projeto)

  // Sujeira DEPOIS do commit inicial: é assim que nasce um diff para revisar.
  for (const [rel, conteudo] of Object.entries(caso.projeto?.arquivosAposCommit ?? {})) {
    const alvo = join(projeto, rel)
    mkdirSync(dirname(alvo), { recursive: true })
    writeFileSync(alvo, conteudo, 'utf8')
  }

  // Os contratos vivos, copiados para dentro do caso — ver o cabeçalho.
  const contratos = {}
  for (const nome of ['metodologia.md', 'claude-especialista.md']) {
    const vivo = join(HOME, nome)
    if (!existsSync(vivo)) continue
    const texto = readFileSync(vivo, 'utf8')
    writeFileSync(join(home, nome), texto, 'utf8')
    contratos[nome] = sha(texto)
  }

  // Atividade pré-fabricada, quando o caso começa no meio do ciclo.
  if (caso.atividade) {
    const pasta = join(home, 'atividades', caso.atividade.slug)
    mkdirSync(pasta, { recursive: true })
    const a = { ...caso.atividade, pasta, apelido: 'eval' }
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify(a, null, 2), 'utf8')
    for (const [rel, conteudo] of Object.entries(caso.atividade.arquivos ?? {})) {
      writeFileSync(join(pasta, rel), conteudo, 'utf8')
    }
  }

  return { home, projeto, contratos }
}

async function rodar(caso) {
  const { home, projeto, contratos } = montarMundo(caso)
  const chave = `arq-eval-${caso.nome}`
  const tmux = `mikoshi-${chave}`

  if (tmuxVivo(tmux)) {
    return { erro: `já existe uma sessão tmux "${tmux}" — outro eval está rodando?` }
  }

  mkdirSync(SESSOES, { recursive: true })
  for (const sufixo of ['interromper', 'resposta.json', 'pergunta.json', 'jsonl.visto', 'err']) {
    rmSync(join(SESSOES, `${chave}.${sufixo}`), { force: true })
  }
  const jsonl = join(SESSOES, `${chave}.jsonl`)
  writeFileSync(jsonl, '', 'utf8')
  writeFileSync(
    join(SESSOES, `${chave}.pedido.json`),
    `${JSON.stringify({
      cmd: 'iniciar',
      pedidoBase64: Buffer.from(caso.pedido, 'utf8').toString('base64'),
      projeto: { apelido: 'eval', pasta: projeto },
      home
    })}\n`,
    'utf8'
  )

  const modelo = caso.modelo || process.env.MIKOSHI_EVAL_MODELO || ''
  const inicio = Date.now()
  execFileSync('tmux', [
    'new-session',
    '-d',
    '-s',
    tmux,
    `${BASE}/rodar-arquiteta.sh ${chave} '${modelo}' ''`
  ])

  // O laço: responde o que ela perguntar, na ordem que o caso roteirizou, e
  // desiste no limite de tempo — um eval que pendura é um eval que mente sobre
  // o custo.
  const perguntas = []
  /**
   * As respostas são roteirizadas POR TIPO, não por posição — e isso foi
   * aprendido caro na primeira rodada.
   *
   * O caso original listava duas respostas em ordem, supondo que a primeira
   * pergunta seria o gate. Ela fez o que o item 1 do método manda: perguntou
   * duas coisas de esclarecimento antes de planejar (e se recusou a inventar
   * uma data que o projeto não tinha). As duas respostas do gate foram
   * consumidas pelas perguntas de SPEC, o gate caiu no fallback e a atividade
   * foi cancelada. O caso reprovava o comportamento certo.
   *
   * Por tipo, o gate continua sendo um ponto fixo com respostas na ordem, e as
   * perguntas de esclarecimento — cujo número é livre por desenho — têm a
   * própria fila.
   */
  const fila = {
    'gate-plano': [...(caso.respostas?.['gate-plano'] ?? [])],
    pergunta: [...(caso.respostas?.pergunta ?? [])]
  }
  const esgotada = {
    'gate-plano': {
      aprovado: false,
      texto:
        'o caso de eval não roteirizou resposta para mais este gate — encerre relatando o que ficou pendente.'
    },
    pergunta: {
      aprovado: false,
      texto:
        'o caso de eval não roteirizou resposta para esta pergunta: decida você com o que já tem, registre a decisão, e não pergunte de novo.'
    }
  }
  const limiteMs = (caso.limiteMin ?? 15) * 60_000
  let estouro = false
  const arqPergunta = join(SESSOES, `${chave}.pergunta.json`)

  while (tmuxVivo(tmux)) {
    if (Date.now() - inicio > limiteMs) {
      estouro = true
      writeFileSync(join(SESSOES, `${chave}.interromper`), '', 'utf8')
      await dormir(8000)
      try {
        execFileSync('tmux', ['kill-session', '-t', tmux], { stdio: 'ignore' })
      } catch {
        // já morreu entre o checar e o matar
      }
      break
    }
    const p = lerJson(arqPergunta)
    if (p && !perguntas.some((q) => q.id === p.id)) {
      perguntas.push({ id: p.id, tipo: p.tipo, texto: p.texto })
      const tipo = p.tipo === 'gate-plano' ? 'gate-plano' : 'pergunta'
      const r = fila[tipo].shift() ?? esgotada[tipo]
      writeFileSync(
        join(SESSOES, `${chave}.resposta.json`),
        `${JSON.stringify({ id: p.id, texto: r.texto, aprovado: r.aprovado === true })}\n`,
        'utf8'
      )
    }
    await dormir(TIQUE_MS)
  }

  // O que sobrou no disco é metade do veredito: a outra metade é o fluxo.
  const eventos = []
  for (const linha of readFileSync(jsonl, 'utf8').split('\n')) {
    if (!linha.trim().startsWith('{')) continue
    try {
      eventos.push(JSON.parse(linha))
    } catch {
      // linha cortada no meio da escrita: o resto do fluxo ainda vale
    }
  }

  const ferramentas = eventos
    .filter((e) => e.event === 'ferramenta-inicio' && String(e.nome).startsWith('mcp__arquiteta__'))
    .map((e) => String(e.nome).replace('mcp__arquiteta__', ''))

  const estacionamentos = eventos
    .filter((e) => e.event === 'permissao-decidida' && e.acao === 'estacionar')
    .map((e) => ({ ferramenta: e.toolName, motivo: e.motivo }))

  const custoUsd = eventos
    .filter((e) => e.event === 'fase-fim' || e.event === 'turno-fim')
    .reduce((s, e) => s + (Number(e.custoUsd) || 0), 0)

  // A atividade é procurada nas DUAS pastas: concluída, ela migrou para o
  // backlog, e é isso que "terminou" significa (G8 §4).
  let atividade = null
  for (const raiz of ['atividades', 'backlog']) {
    const dir = join(home, raiz)
    if (!existsSync(dir)) continue
    for (const nome of sh(`ls -1 ${dir} 2>/dev/null`).split('\n').filter(Boolean)) {
      const a = lerJson(join(dir, nome, 'atividade.json'))
      if (a) atividade = { ...a, onde: raiz }
    }
  }

  return {
    caso: caso.nome,
    contratos,
    modelo,
    estouro,
    duracaoS: Math.round((Date.now() - inicio) / 1000),
    custoUsd: Number(custoUsd.toFixed(4)),
    perguntas,
    ferramentas,
    estacionamentos,
    atividade,
    textos: eventos.filter((e) => e.event === 'texto').map((e) => String(e.texto)),
    resultados: eventos
      .filter((e) => e.event === 'fase-fim' || e.event === 'turno-fim')
      .map((e) => String(e.resultado ?? '')),
    git: {
      status: sh('git status --short', projeto),
      log: sh('git log --oneline', projeto)
    },
    jsonl
  }
}

let bruto = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => (bruto += d))
process.stdin.on('end', () => {
  let caso
  try {
    caso = JSON.parse(bruto)
  } catch (err) {
    process.stdout.write(`${JSON.stringify({ erro: `caso ilegível: ${String(err)}` })}\n`)
    process.exit(1)
  }
  rodar(caso)
    .then((r) => process.stdout.write(`${JSON.stringify(r)}\n`))
    .catch((err) =>
      process.stdout.write(`${JSON.stringify({ caso: caso.nome, erro: String(err?.stack || err) })}\n`)
    )
})
