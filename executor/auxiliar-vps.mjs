// O AUXILIAR QUE RODA NA VPS, chamado por `ssh` (`node --input-type=module -e <este arquivo> -- <operação> <argumentos base64>`).
// Self-contained pelo mesmo motivo do auxiliar da instância: viaja na linha de comando, sem nada a implantar na VPS.
// A chave do ssh é só de comando e sem pty: tudo o que o executor faz na VPS passa por aqui, com nomes validados e caminhos
// sempre debaixo do HOME (nada de caminho vindo de fora).
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  lstatSync,
  readSync
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const [operacao, argsB64] = process.argv.slice(1)
const a = argsB64 ? JSON.parse(Buffer.from(argsB64, 'base64').toString('utf8')) : {}
// `base` é a raiz configurada (vps.raiz ou o home da instância); sem ela vale o HOME de quem roda. `~/x` é relativo ao HOME.
const BASE =
  typeof a.base === 'string' && a.base
    ? a.base.startsWith('~/')
      ? join(homedir(), a.base.slice(2))
      : a.base
    : homedir()
const HOME = BASE
const PONTE = join(HOME, 'mikoshi-ponte')
const SESSOES = join(PONTE, 'sessoes')
const EXEC = join(PONTE, 'executores')
const SUFIXOS = [
  'pedido.json',
  'resposta.json',
  'recado.json',
  'interromper',
  'repositorios.json',
  'pergunta.json',
  'aviso.json'
]
const PONTOS = [
  '.vermelhos-aceitos.json',
  '.medidas-da-verificacao.json',
  '.ambientes-fora-da-base.json',
  '.ambiente-do-projeto.json'
]
const LIMITE_HASH = 4 * 1024 * 1024
const NOME_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const seguro = (nome, o = 'nome') => {
  if (typeof nome !== 'string' || !NOME_SEGURO.test(nome) || nome.includes('..'))
    throw new Error(`${o} inválido`)
  return nome
}
const raizDe = (raiz) => join(HOME, raiz === 'backlog' ? 'backlog' : 'atividades')

function caminhoDoId(id, chave) {
  if (id.startsWith('c:')) {
    const s = id.slice(2)
    if (!SUFIXOS.includes(s)) throw new Error('sufixo fora da lista')
    return join(SESSOES, `${seguro(chave, 'chave')}.${s}`)
  }
  if (id.startsWith('p:')) {
    const n = id.slice(2)
    if (!PONTOS.includes(n)) throw new Error('arquivo-ponto fora da lista')
    return join(HOME, 'atividades', n)
  }
  throw new Error('id desconhecido')
}

function retratoDe(arq) {
  try {
    const st = statSync(arq)
    if (!st.isFile()) return { existe: false }
    let hash = `t:${st.size}:${Math.floor(st.mtimeMs)}`
    if (st.size <= LIMITE_HASH) hash = createHash('sha1').update(readFileSync(arq)).digest('hex')
    return { existe: true, tam: st.size, mtimeMs: Math.floor(st.mtimeMs), hash }
  } catch {
    return { existe: false }
  }
}
const tamanhoDe = (arq) => {
  try {
    return statSync(arq).size
  } catch {
    return 0
  }
}
const lerJson = (arq) => {
  try {
    return JSON.parse(readFileSync(arq, 'utf8'))
  } catch {
    return null
  }
}
function escreverAtomico(destino, dados) {
  mkdirSync(dirname(destino), { recursive: true })
  const tmp = `${destino}.exec-${process.pid}-${Date.now()}`
  writeFileSync(tmp, dados)
  renameSync(tmp, destino)
}
function lerTudoDoStdin() {
  const partes = []
  const buf = Buffer.alloc(1 << 16)
  for (;;) {
    let n = 0
    try {
      n = readSync(0, buf, 0, buf.length, null)
    } catch (e) {
      if (e.code === 'EAGAIN') continue
      if (e.code === 'EOF') break
      throw e
    }
    if (n === 0) break
    partes.push(Buffer.from(buf.subarray(0, n)))
  }
  return Buffer.concat(partes)
}
function listarPasta(raiz) {
  const lista = {}
  const andar = (dir, prefixo) => {
    let entradas = []
    try {
      entradas = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entradas) {
      const rel = prefixo ? `${prefixo}/${e.name}` : e.name
      const cam = join(dir, e.name)
      if (e.isDirectory()) andar(cam, rel)
      else if (e.isFile()) {
        try {
          const st = lstatSync(cam)
          lista[rel] = `${st.size}:${Math.floor(st.mtimeMs / 1000)}`
        } catch {
          // sumiu no meio
        }
      }
    }
  }
  andar(raiz, '')
  return lista
}
const existePasta = (cam) => {
  try {
    return statSync(cam).isDirectory()
  } catch {
    return false
  }
}
function git(repo, args) {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' })
  return { ok: r.status === 0, saida: (r.stdout ?? '').trim(), erro: (r.stderr ?? '').trim() }
}

/** O `.elo`: o que a VPS já recebeu DESTE lançamento, em bytes do arquivo da instância. Confere o acréscimo (I2). */
const eloDe = (chave, arquivo) =>
  join(SESSOES, `${seguro(chave, 'chave')}.${arquivo === 'err' ? 'err' : 'jsonl'}.elo`)
const arqDe = (chave, arquivo) =>
  join(SESSOES, `${seguro(chave, 'chave')}.${arquivo === 'err' ? 'err' : 'jsonl'}`)

const saida = (obj) => process.stdout.write(JSON.stringify(obj))

/** Extrai o tar do stdin num diretório temporário dentro do HOME (mesmo sistema de arquivos: o rename é atômico). */
function extrairTar(entrada) {
  mkdirSync(join(EXEC, 'tmp'), { recursive: true })
  const tmp = mkdtempSync(join(EXEC, 'tmp', 'recebendo-'))
  if (entrada.length === 0) return tmp // nada a extrair (só remoções)
  const r = spawnSync('tar', ['-x', '--no-same-owner', '-C', tmp], {
    input: entrada,
    maxBuffer: 1 << 20
  })
  if (r.status !== 0) {
    rmSync(tmp, { recursive: true, force: true })
    throw new Error(`tar -x falhou: ${String(r.stderr ?? '').slice(0, 200)}`)
  }
  return tmp
}

function moverArquivos(origem, destino) {
  // Cada arquivo entra por rename (o mtime vindo do tar fica, e quem lê a pasta nunca vê arquivo pela metade).
  const andar = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const o = join(dir, e.name)
      const d = join(destino, rel, e.name)
      if (e.isDirectory()) andar(o, join(rel, e.name))
      else {
        mkdirSync(dirname(d), { recursive: true })
        renameSync(o, d)
      }
    }
  }
  andar(origem, '')
}

async function main() {
  if (operacao === 'ciclo') {
    const sessoes = {}
    for (const { chave, slugs = [] } of a.chaves ?? []) {
      seguro(chave, 'chave')
      const arquivos = {}
      for (const s of SUFIXOS) arquivos[`c:${s}`] = retratoDe(join(SESSOES, `${chave}.${s}`))
      for (const p of PONTOS) arquivos[`p:${p}`] = retratoDe(join(HOME, 'atividades', p))
      const atividades = {}
      const backlog = {}
      for (const slug of slugs) {
        seguro(slug, 'slug')
        atividades[slug] = existePasta(join(HOME, 'atividades', slug))
        backlog[slug] = existePasta(join(HOME, 'backlog', slug))
      }
      sessoes[chave] = {
        arquivos,
        jsonl: { tam: tamanhoDe(arqDe(chave, 'jsonl')), elo: lerJson(eloDe(chave, 'jsonl')) },
        err: { tam: tamanhoDe(arqDe(chave, 'err')), elo: lerJson(eloDe(chave, 'err')) },
        atividades,
        backlog
      }
    }
    // A fila: o pedido de lançamento mais novo de cada chave. O texto vai cru (o executor o interpreta).
    const fila = []
    const dirFila = join(EXEC, 'fila')
    if (existsSync(dirFila)) {
      for (const nome of readdirSync(dirFila)) {
        if (!nome.endsWith('.json')) continue
        const arq = join(dirFila, nome)
        try {
          fila.push({
            chave: nome.slice(0, -5),
            texto: readFileSync(arq, 'utf8'),
            mtimeMs: Math.floor(statSync(arq).mtimeMs)
          })
        } catch {
          // sumiu entre a lista e a leitura
        }
      }
    }
    saida({ fila, sessoes })
  } else if (operacao === 'escrever') {
    // O batimento do executor e os sinais de vida das sessões (e a retirada deles). Chamada própria, fora do ciclo do espelho,
    // para o batimento sair a cada 10 s mesmo com uma transferência longa em andamento.
    // O `em` é carimbado AQUI, com o relógio da VPS: a web e o vigia o comparam numa janela de 45 s, e o relógio do notebook
    // pode estar adiantado ou atrasado.
    const agoraVps = new Date().toISOString()
    if (a.batimento)
      escreverAtomico(
        join(EXEC, `${seguro(a.batimento.nome, 'nome')}.json`),
        JSON.stringify({ ...a.batimento.json, em: agoraVps })
      )
    for (const v of a.vivas ?? [])
      escreverAtomico(
        join(EXEC, 'vivas', `${seguro(v.chave, 'chave')}.json`),
        JSON.stringify({ ...v.json, em: agoraVps })
      )
    for (const c of a.removerVivas ?? [])
      rmSync(join(EXEC, 'vivas', `${seguro(c, 'chave')}.json`), { force: true })
    // A varredura da subida: tira os sinais de vida DESTE executor (campo `executor` igual) cuja chave ele não conhece mais. Sinal sem
    // o campo, ou de outro executor, nunca é tocado: pode ser de um executor mais velho ou de outra máquina.
    const removidas = []
    if (a.varrerVivas) {
      const dono = seguro(a.varrerVivas.executor, 'nome')
      const manter = new Set(a.varrerVivas.manter ?? [])
      const dirVivas = join(EXEC, 'vivas')
      for (const nome of existsSync(dirVivas) ? readdirSync(dirVivas) : []) {
        if (!nome.endsWith('.json')) continue
        const chave = nome.slice(0, -5)
        if (manter.has(chave)) continue
        if (lerJson(join(dirVivas, nome))?.executor !== dono) continue
        rmSync(join(dirVivas, nome), { force: true })
        removidas.push(chave)
      }
    }
    if (a.removerBatimento)
      rmSync(join(EXEC, `${seguro(a.removerBatimento, 'nome')}.json`), { force: true })
    saida({ ok: true, removidas })
  } else if (operacao === 'ler') {
    const r = {}
    for (const id of a.ids) {
      const cam = caminhoDoId(id, a.chave)
      if (!retratoDe(cam).existe) r[id] = { existe: false }
      else {
        const dados = readFileSync(cam)
        r[id] = {
          existe: true,
          b64: dados.toString('base64'),
          hash: createHash('sha1').update(dados).digest('hex')
        }
      }
    }
    saida(r)
  } else if (operacao === 'aplicar') {
    const r = {}
    for (const { id, b64 } of a.itens) {
      const cam = caminhoDoId(id, a.chave)
      if (b64 == null) {
        rmSync(cam, { force: true })
        r[id] = { existe: false }
      } else {
        const dados = Buffer.from(b64, 'base64')
        escreverAtomico(cam, dados)
        r[id] = { existe: true, hash: createHash('sha1').update(dados).digest('hex') }
      }
    }
    saida(r)
  } else if (operacao === 'jsonl-completo') {
    // A semeadura: o .jsonl (ou .err) da VPS agora, em bytes crus, e o `.elo` nasce dizendo que a VPS já "recebeu" esse tanto
    // (o deslocamento da instância começa nele). Lê UMA vez: o tamanho do elo é o dos bytes entregues, não o de um stat posterior.
    const arq = arqDe(a.chave, a.arquivo)
    const dados = existsSync(arq) ? readFileSync(arq) : Buffer.alloc(0)
    escreverAtomico(
      eloDe(a.chave, a.arquivo),
      JSON.stringify({ pedidoId: a.pedidoId, recebido: dados.length, em: new Date().toISOString() })
    )
    process.stdout.write(dados)
  } else if (operacao === 'acrescentar') {
    // I2: só acrescenta se o `.elo` bater com o deslocamento que o executor acha ter enviado. NUNCA trunca o arquivo.
    // A VPS pode ter linhas de outros escritores no meio (o vigia acrescenta `pulso`), por isso a conferência é pelo elo e não
    // pelo tamanho do arquivo.
    const chunk = lerTudoDoStdin()
    const arq = arqDe(a.chave, a.arquivo)
    const eloArq = eloDe(a.chave, a.arquivo)
    const elo = lerJson(eloArq)
    if (!elo || elo.pedidoId !== a.pedidoId || typeof elo.recebido !== 'number') {
      saida({
        ok: false,
        recebido:
          elo && elo.pedidoId === a.pedidoId && typeof elo.recebido === 'number'
            ? elo.recebido
            : null
      })
      return
    }
    let esperado = a.esperado
    let aEscrever = chunk
    if (elo.pendente) {
      // Uma tentativa anterior gravou o `pendente` e caiu antes de fechar o elo: o trecho pode já estar no arquivo. Se estiver
      // (procurado a partir do tamanho de então), não repete: fecha o elo e acrescenta só o que passa dele.
      const p = elo.pendente
      const dentro =
        elo.recebido === a.esperado &&
        chunk.length >= p.len &&
        createHash('sha1').update(chunk.subarray(0, p.len)).digest('hex') === p.hash
      if (dentro) {
        const atual = existsSync(arq) ? readFileSync(arq) : Buffer.alloc(0)
        const cauda = atual.subarray(Math.min(p.tamAntes, atual.length))
        if (cauda.indexOf(chunk.subarray(0, p.len)) >= 0) {
          esperado = elo.recebido + p.len
          elo.recebido = esperado
          aEscrever = chunk.subarray(p.len)
        }
      }
      delete elo.pendente
    }
    if (elo.recebido !== esperado) {
      saida({ ok: false, recebido: elo.recebido })
      return
    }
    const novo = esperado + aEscrever.length
    if (aEscrever.length) {
      const tamAntes = tamanhoDe(arq)
      escreverAtomico(
        eloArq,
        JSON.stringify({
          ...elo,
          pendente: {
            tamAntes,
            len: aEscrever.length,
            hash: createHash('sha1').update(aEscrever).digest('hex')
          }
        })
      )
      appendFileSync(arq, aEscrever) // mtime de agora: a web o compara com o mtime do arquivo de falhas
    }
    escreverAtomico(
      eloArq,
      JSON.stringify({ pedidoId: elo.pedidoId, recebido: novo, em: new Date().toISOString() })
    )
    saida({ ok: true, recebido: novo })
  } else if (operacao === 'atividades') {
    // As pastas de `~/atividades/` deste apelido que ainda não fecharam (o que a instância precisa receber na criação).
    const raiz = join(HOME, 'atividades')
    const slugs = []
    for (const e of existsSync(raiz) ? readdirSync(raiz, { withFileTypes: true }) : []) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue
      const at = lerJson(join(raiz, e.name, 'atividade.json'))
      if (
        at?.apelido === a.apelido &&
        !['concluida', 'cancelada', 'registrada'].includes(at.estado)
      )
        slugs.push(e.name)
    }
    saida({ slugs })
  } else if (operacao === 'listar') {
    saida({ lista: listarPasta(join(raizDe(a.raiz), seguro(a.slug, 'slug'))) })
  } else if (operacao === 'receber') {
    // O tar do stdin vira arquivos em `<raiz>/<slug>`: 'incremental' põe cada arquivo por rename e remove os de `remover`;
    // 'substituir' (o backlog no fechamento) troca a pasta inteira por temporário + rename.
    const slug = seguro(a.slug, 'slug')
    const destino = join(raizDe(a.raiz), slug)
    const tmp = extrairTar(lerTudoDoStdin())
    try {
      const origem = join(tmp, slug)
      if (a.modo === 'substituir') {
        mkdirSync(raizDe(a.raiz), { recursive: true })
        const velho = `${destino}.velho-${process.pid}-${Date.now()}`
        if (!existsSync(origem)) mkdirSync(origem, { recursive: true })
        const novo = `${destino}.novo-${process.pid}-${Date.now()}`
        renameSync(origem, novo)
        if (existsSync(destino)) renameSync(destino, velho)
        renameSync(novo, destino)
        rmSync(velho, { recursive: true, force: true })
      } else {
        if (existsSync(origem)) moverArquivos(origem, destino)
        else mkdirSync(destino, { recursive: true })
        for (const rel of a.remover ?? []) {
          if (rel.includes('..') || rel.startsWith('/'))
            throw new Error('caminho a remover inválido')
          rmSync(join(destino, rel), { force: true })
        }
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
    saida({ ok: true })
  } else if (operacao === 'remover-pasta') {
    rmSync(join(raizDe(a.raiz), seguro(a.slug, 'slug')), { recursive: true, force: true })
    saida({ ok: true })
  } else if (operacao === 'fila-apagar') {
    // Só apaga o pedido que atendi: um mais novo (outro id) sobrescreveu o arquivo e ainda espera.
    const arq = join(EXEC, 'fila', `${seguro(a.chave, 'chave')}.json`)
    const atual = lerJson(arq)
    if (atual && atual.id === a.id) rmSync(arq, { force: true })
    saida({ ok: true, apagado: !existsSync(arq) })
  } else if (operacao === 'fila-falha') {
    // O pedido vai para `fila/falhas/<chave>.json` com o erro, GRAVADO AGORA (a web usa o mtime deste arquivo como a hora da falha).
    const arq = join(EXEC, 'fila', `${seguro(a.chave, 'chave')}.json`)
    const atual = lerJson(arq) ?? {}
    if (a.id && atual.id && atual.id !== a.id) {
      saida({ ok: false, motivo: 'há pedido mais novo' })
      return
    }
    escreverAtomico(
      join(EXEC, 'fila', 'falhas', `${a.chave}.json`),
      JSON.stringify({
        ...atual,
        ...(atual.em ? { emPedido: atual.em } : {}),
        em: new Date().toISOString(),
        erro: String(a.erro).slice(0, 500)
      })
    )
    rmSync(arq, { force: true })
    saida({ ok: true })
  } else if (operacao === 'fetch-bundle') {
    // I7: leva branches do bundle para refs/heads/<branch> do clone, sem tocar árvore de trabalho nem HEAD. Cada uma por si.
    const repo = join(HOME, a.repo)
    mkdirSync(join(EXEC, 'tmp'), { recursive: true })
    const arq = join(EXEC, 'tmp', `bundle-${process.pid}-${Date.now()}`)
    writeFileSync(arq, lerTudoDoStdin())
    const r = {}
    try {
      const head = git(repo, ['symbolic-ref', '--short', '-q', 'HEAD']).saida
      for (const ref of a.refs) {
        if (ref === head) {
          r[ref] = { ok: false, motivo: 'é a branch em uso no clone' }
          continue
        }
        // Sem `+`: só avanço. Branch que a VPS já tinha e não é ancestral do que veio fica como está e vira pendência.
        const f = git(repo, [
          'fetch',
          '--no-tags',
          '--no-write-fetch-head',
          arq,
          `refs/heads/${ref}:refs/heads/${ref}`
        ])
        if (f.ok) {
          r[ref] = { ok: true }
          continue
        }
        const motivo = f.erro.split('\n').slice(-1)[0].slice(0, 200)
        // Exceção única: a branch que ESTE executor mesmo entregou antes e que a VPS não tocou desde então (o sha atual é o que
        // ele informou em `esperado`). A Arquiteta reescreve o próprio commit (`commit --amend`) depois da primeira entrega; sem
        // isto a branch ficava presa em non-fast-forward e a instância nunca podia ser destruída. A troca é atômica
        // (`update-ref <novo> <antigo>`): se alguém mexer na branch entre a conferência e a troca, nada muda.
        const esperado = a.esperado?.[ref]
        if (typeof esperado !== 'string' || !/^[0-9a-f]{40}$/.test(esperado)) {
          r[ref] = { ok: false, motivo }
          continue
        }
        const atual = git(repo, ['rev-parse', '-q', '--verify', `refs/heads/${ref}`]).saida
        if (atual !== esperado) {
          r[ref] = {
            ok: false,
            motivo: `${motivo} (e a VPS mexeu na branch depois da entrega: não reescrevo)`
          }
          continue
        }
        const temp = `refs/mikoshi-elo/${ref}`
        const g = git(repo, [
          'fetch',
          '--no-tags',
          '--no-write-fetch-head',
          arq,
          `+refs/heads/${ref}:${temp}`
        ])
        const novo = g.ok ? git(repo, ['rev-parse', '-q', '--verify', temp]).saida : ''
        const u = novo ? git(repo, ['update-ref', `refs/heads/${ref}`, novo, atual]) : null
        git(repo, ['update-ref', '-d', temp])
        r[ref] = u?.ok ? { ok: true, reescrita: true } : { ok: false, motivo }
      }
    } finally {
      rmSync(arq, { force: true })
    }
    saida(r)
  } else if (operacao === 'git-ref') {
    saida({ head: git(join(HOME, a.repo), ['symbolic-ref', '--short', '-q', 'HEAD']).saida })
  } else {
    throw new Error(`operação desconhecida: ${operacao}`)
  }
}

main().catch((err) => {
  process.stderr.write(`auxiliar-vps: ${String(err?.message ?? err)}\n`)
  process.exit(2)
})
