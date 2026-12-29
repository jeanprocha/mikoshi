#!/usr/bin/env node
/**
 * TESTE SECO da PASSADA DE DOCUMENTAÇÃO — `ponte/passada-de-documentacao.mjs` (+ os dois disparos: o ouvinte da ponte e o passo do pós-fechamento).
 *
 * Sem rede e sem modelo: o escritor e o conferente são dublês (`rodarSessao`) que escrevem na `cwd` que recebem, como o Sonnet faria com Edit. O git é
 * de verdade (repositório temporário com `origin` bare, a `.IA` FORA do git do repositório, como na VPS), porque o contrato É publicar num git separado.
 * O registro de decisões também é um dublê injetado (o módulo real tem a suíte dele, `test:decisoes-do-time`).
 *
 * Rode com `node scripts/testar-passada-de-documentacao.mjs`.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const url = (p) => pathToFileURL(join(process.cwd(), p)).href
// 23/12: o pós-fechamento solta a varredura do registro de dificuldades; as suítes não podem lançar processo de verdade (nem chamar modelo).
process.env.MIKOSHI_SEM_FUNDO = '1'
const P = await import(url('ponte/passada-de-documentacao.mjs'))
const G = await import(url('ponte/documentacao-git.mjs'))
const { criarOuvinteDaPassada, escolherDocumentador, ouvinteDaPassadaSeLigada } = await import(
  `${url('ponte/ponte-arquiteta.mjs')}?passada=1`
)
const { posFechamento } = await import(url('ponte/pos-fechamento.mjs'))

let falhou = 0
async function verificar(nome, fn) {
  try {
    await fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}\n       ${err.stack ?? err.message}`)
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const g = (cwd, args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd,
    stdio: 'pipe',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  })
    .toString()
    .trim()
const bloco = (o) => `\`\`\`json\n${JSON.stringify(o)}\n\`\`\``
const AGORA = () => new Date('2026-12-21T12:00:00.000Z')
const APELIDO = 'proj'
const SLUG = 'proj-2026-12-20-busca-de-peca'

const CODIGO_V1 = 'export function buscarPecaPorCodigo(codigo) {\n  return codigo\n}\n'
const CODIGO_V2 =
  'export function buscarPecaPorCodigo(codigo, filial) {\n  return `${filial}:${codigo}`\n}\n'
const PAGINA =
  'Status: vigente\n\n# API\n\nA rota vive em `src/rota.ts` e usa a função buscarPecaPorCodigo.\n'

/** Um repositório git com `origin` bare, o código e a `.IA` fora do git (`.git/info/exclude`), como na VPS. */
function criarRepo(raiz, nome, { iaNoGit = false, base = 'develop' } = {}) {
  const remoto = join(raiz, `${nome}-origin.git`)
  mkdirSync(remoto)
  g(remoto, ['init', '-q', '--bare'])
  const clone = join(raiz, nome)
  mkdirSync(join(clone, 'src'), { recursive: true })
  mkdirSync(join(clone, 'docs', '.IA', 'verdade'), { recursive: true })
  g(clone, ['init', '-q', '-b', base])
  writeFileSync(join(clone, 'src', 'rota.ts'), CODIGO_V1, 'utf8')
  writeFileSync(join(clone, 'docs', '.IA', 'README.md'), '# .IA\n\n- verdade/api.md\n', 'utf8')
  writeFileSync(join(clone, 'docs', '.IA', 'verdade', 'api.md'), PAGINA, 'utf8')
  if (!iaNoGit) appendFileSync(join(clone, '.git', 'info', 'exclude'), 'docs/.IA/\n')
  g(clone, ['add', '.'])
  g(clone, ['commit', '-q', '-m', 'base'])
  g(clone, ['remote', 'add', 'origin', remoto])
  g(clone, ['push', '-q', '-u', 'origin', base])
  return { nome, clone, remoto, base }
}
const empurrar = (repo, arquivos, mensagem = 'mudança') => {
  for (const [rel, texto] of Object.entries(arquivos)) {
    mkdirSync(join(repo.clone, rel, '..'), { recursive: true })
    writeFileSync(join(repo.clone, rel), texto, 'utf8')
  }
  g(repo.clone, ['add', '.'])
  g(repo.clone, ['commit', '-q', '-m', mensagem])
  g(repo.clone, ['push', '-q', 'origin', repo.base])
  return g(repo.clone, ['rev-parse', 'HEAD'])
}

/** Roda `fn` com a data (ISO) dos commits fixada: só o `redirigir` depende de quando o commit foi feito (o `--desde`). */
const comData = (data, fn) => {
  const antes = [process.env.GIT_AUTHOR_DATE, process.env.GIT_COMMITTER_DATE]
  process.env.GIT_AUTHOR_DATE = process.env.GIT_COMMITTER_DATE = data
  try {
    return fn()
  } finally {
    for (const [i, k] of ['GIT_AUTHOR_DATE', 'GIT_COMMITTER_DATE'].entries())
      if (antes[i] === undefined) delete process.env[k]
      else process.env[k] = antes[i]
  }
}
const empurrarEm = (data, repo, arquivos, mensagem) =>
  comData(data, () => empurrar(repo, arquivos, mensagem))

/** O cenário: `home` com a atividade arquivada (`para-documentar.md` com o bloco json) e os repositórios. */
function montar({
  repos = ['Repo'],
  notas = '',
  iaNoGit = [],
  titulo = 'Busca de peça',
  teste = false
} = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'passada-teste-'))
  const home = join(raiz, 'home')
  mkdirSync(home, { recursive: true })
  const lista = repos.map((n) => criarRepo(raiz, n, { iaNoGit: iaNoGit.includes(n) }))
  const pasta = join(home, 'backlog', SLUG)
  mkdirSync(join(pasta, 'observacoes'), { recursive: true })
  writeFileSync(
    join(pasta, 'atividade.json'),
    JSON.stringify({ slug: SLUG, titulo, ...(teste ? { teste: true } : {}) }),
    'utf8'
  )
  const cab = {
    slug: SLUG,
    titulo,
    repositorios: lista.map((r) => ({ nome: r.nome, pasta: r.clone, base: r.base }))
  }
  writeFileSync(
    join(pasta, 'observacoes', 'para-documentar.md'),
    `# Para documentar — ${titulo}\n\n## Notas da Arquiteta\n\n${notas}\n\n\`\`\`json\n${JSON.stringify(cab, null, 2)}\n\`\`\`\n`,
    'utf8'
  )
  const repo = lista[0]
  const doc = join(home, 'tasks', APELIDO, 'documentacao')
  const ia = join(repo.clone, 'docs', '.IA')
  return {
    raiz,
    home,
    repos: lista,
    repo,
    pasta,
    doc,
    ia,
    limpar: () => rmSync(raiz, { recursive: true, force: true })
  }
}
const lerMarca = (c) => JSON.parse(readFileSync(join(c.doc, 'marca.json'), 'utf8'))
const gravarMarca = (c, repo, commit) => {
  mkdirSync(c.doc, { recursive: true })
  writeFileSync(
    join(c.doc, 'marca.json'),
    JSON.stringify({ [repo.nome]: { commit, em: '2026-12-01T00:00:00.000Z' } }),
    'utf8'
  )
}
const commitsDaDoc = (c, repo = c.repo) =>
  G.historico({
    home: c.home,
    apelido: APELIDO,
    repositorio: repo.nome,
    pastaIA: join(repo.clone, 'docs', '.IA')
  })

/** O registro de decisões de mentira: o que a passada usa dele, com `marcar` gravando o que recebeu. */
function registroDe(entradas = []) {
  const marcados = []
  const classificados = []
  return {
    marcados,
    classificados,
    classificarCard: async (a) => {
      classificados.push(a.card)
      return { ok: true, novas: 0, porTipo: {}, custoUsd: 0, falhas: 0 }
    },
    pendentes: () => entradas.filter((e) => e.estado === 'a-documentar'),
    decisoesDoCard: (h, a, card) => entradas.filter((e) => e.card === String(card)),
    origemDaDecisao: (e) => `(decisão de ${e.autor}, card ${e.card}, 15/12/2026)`,
    marcar: (a) => {
      marcados.push(a)
      return { ok: true }
    },
    lerRegistro: () => new Map(entradas.map((e) => [e.chave, e]))
  }
}
const decisaoDe = (chave = 'c4321-ana-1', card = '4321') => ({
  chave,
  card,
  autor: 'Ana',
  em: '2026-12-15T10:00:00.000Z',
  texto: 'Só vale para pedidos acima de R$ 100.',
  tipo: 'regra',
  peso: 'decisao',
  resumo: 'O frete grátis só vale acima de R$ 100',
  citacao: 'Só vale para pedidos acima de R$ 100.',
  respondeA: null,
  estado: 'a-documentar'
})

/** Roda UMA passada com sessões de mentira. `escritor(a, n)` e `conferente(a, n)` devolvem o texto final (ou `{ resultado, custoUsd }`). */
async function rodar(
  c,
  { escritor, conferente, decisoes = registroDe(), itens, ensaio, extra = {} } = {}
) {
  const chamadas = []
  const rodarSessao = async (a) => {
    chamadas.push(a)
    const n = chamadas.filter((x) => x.papel === a.papel).length
    const f = a.papel === 'escritor' ? escritor : conferente
    if (!f) throw new Error(`sessão de ${a.papel} inesperada`)
    const r = await f(a, n)
    return typeof r === 'string' ? { resultado: r, custoUsd: 0.5 } : r
  }
  if (!itens) {
    P.enfileirar({ home: c.home, apelido: APELIDO, slug: SLUG, origem: 'atividade', agora: AGORA })
    itens = P.lerFila(c.home, APELIDO)
  }
  const resumo = await P.executarPassada(
    {
      home: c.home,
      apelido: APELIDO,
      agora: AGORA,
      rodarSessao,
      decisoes,
      ...(ensaio ? { ensaio } : {}),
      ...extra
    },
    itens
  )
  return { resumo, chamadas, decisoes }
}
const confere = (...arquivos) =>
  bloco({
    afirmacoes: arquivos.map((a) => ({
      arquivo: a,
      trecho: 'x',
      veredito: 'confere',
      porque: 'ok'
    })),
    decisoes: []
  })
const ESCRITOR_QUE_ATUALIZA = (a) => {
  writeFileSync(
    join(a.cwd, 'docs/.IA/verdade/api.md'),
    `${PAGINA}\nA função recebe a filial (veja \`src/rota.ts\`).\n`,
    'utf8'
  )
  return `Atualizei.\n${bloco({ paginas: [{ arquivo: 'docs/.IA/verdade/api.md', oQueMudou: 'a função recebe a filial', porQue: 'o código mudou', origem: 'diff' }], decisoes: [], conferidas: [{ arquivo: 'docs/.IA/verdade/api.md', resultado: 'corrigida' }], precisaDePessoa: [], naoDocumentei: 'nada' })}`
}

/** Os ids das linhas dirigidas do pedido do conferente: `[{ id, pagina, linha }]`. */
const dirigidasDoPedido = (prompt) =>
  [...String(prompt).matchAll(/^- \[(d\d+)\] `([^`]+)`:(\d+) /gm)].map((m) => ({
    id: m[1],
    pagina: m[2],
    linha: Number(m[3])
  }))
/** O conferente dublê da conferência dirigida: `decide(d)` devolve `{ veredito, prova, porque }` (padrão: confere com prova). */
const conferenteDasDirigidas = (a, decide = () => ({}), afirmacoes = []) =>
  bloco({
    afirmacoes,
    decisoes: [],
    dirigidas: dirigidasDoPedido(a.prompt)
      .map((d) => ({
        id: d.id,
        veredito: 'confere',
        prova: 'src/rota.ts:1',
        porque: 'o código diz isto',
        ...decide(d)
      }))
      .filter((x) => x.veredito !== 'omitir')
  })

// ---------------------------------------------------------------------------------------------------------------------
await verificar('(1) a chave: variável, ficha (qualquer ambiente) e desligada', () => {
  const raiz = mkdtempSync(join(tmpdir(), 'passada-chave-'))
  try {
    const projeto = join(raiz, 'projeto')
    mkdirSync(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
    assert(
      P.documentacaoPorPassada(raiz, 'proj', projeto, {}) === false,
      'sem nada devia estar desligada'
    )
    assert(
      P.documentacaoPorPassada(raiz, 'proj', projeto, {
        MIKOSHI_DOCUMENTACAO_POR_PASSADA: 'outro, PROJ '
      }) === true,
      'a variável (lista, caixa) devia ligar'
    )
    assert(
      P.documentacaoPorPassada(raiz, 'proj', projeto, {
        MIKOSHI_DOCUMENTACAO_POR_PASSADA: 'outro'
      }) === false,
      'outro apelido na variável'
    )
    writeFileSync(
      join(projeto, 'docs', '.IA', 'environment', 'ambientes.json'),
      JSON.stringify({
        local: { devGrandeEmSonnet: true },
        homolog: { documentacaoPorPassada: true }
      }),
      'utf8'
    )
    assert(
      P.documentacaoPorPassada(raiz, 'proj', projeto, {}) === true,
      'a ficha (segundo ambiente) devia ligar'
    )
    writeFileSync(
      join(projeto, 'docs', '.IA', 'environment', 'ambientes.json'),
      JSON.stringify({ local: { documentacaoPorPassada: 'sim' } }),
      'utf8'
    )
    assert(P.documentacaoPorPassada(raiz, 'proj', projeto, {}) === false, 'só `true` liga')
    writeFileSync(
      join(projeto, 'docs', '.IA', 'environment', 'ambientes.json'),
      '{quebrado',
      'utf8'
    )
    assert(
      P.documentacaoPorPassada(raiz, 'proj', projeto, {}) === false,
      'ficha ilegível = desligada'
    )
    // Sem a pasta, a do `projetos.json` da web.
    mkdirSync(join(raiz, 'mikoshi-web'), { recursive: true })
    writeFileSync(
      join(raiz, 'mikoshi-web', 'projetos.json'),
      JSON.stringify([{ apelido: 'proj', pasta: projeto }]),
      'utf8'
    )
    writeFileSync(
      join(projeto, 'docs', '.IA', 'environment', 'ambientes.json'),
      JSON.stringify({ a: { documentacaoPorPassada: true } }),
      'utf8'
    )
    assert(
      P.documentacaoPorPassada(raiz, 'proj', null, {}) === true,
      'a pasta devia vir do projetos.json'
    )
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

await verificar(
  '(2) enfileirar: arquivo, idempotente, card, entradas inválidas e rodada de teste',
  () => {
    const c = montar()
    try {
      const a = P.enfileirar({
        home: c.home,
        apelido: APELIDO,
        slug: SLUG,
        origem: 'atividade',
        agora: AGORA
      })
      assert(a.ok && a.enfileirado, JSON.stringify(a))
      const arq = join(c.doc, 'fila', `${SLUG}.json`)
      const item = JSON.parse(readFileSync(arq, 'utf8'))
      assert(
        item.slug === SLUG && item.origem === 'atividade' && item.em === '2026-12-21T12:00:00.000Z',
        JSON.stringify(item)
      )
      P.enfileirar({
        home: c.home,
        apelido: APELIDO,
        slug: SLUG,
        origem: 'atividade',
        agora: AGORA
      })
      assert(readdirSync(join(c.doc, 'fila')).length === 1, 'duplicou')
      const card = P.enfileirar({ home: c.home, apelido: APELIDO, card: '4321', agora: AGORA })
      const itemCard = JSON.parse(readFileSync(join(c.doc, 'fila', 'card-4321.json'), 'utf8'))
      assert(
        card.enfileirado && itemCard.origem === 'card' && itemCard.card === '4321',
        JSON.stringify(itemCard)
      )
      assert(!P.enfileirar({ home: c.home, apelido: APELIDO, card: '12' }).ok, 'card curto')
      assert(!P.enfileirar({ home: c.home, apelido: APELIDO, slug: '../x' }).ok, 'slug torto')
      assert(!P.enfileirar({ home: c.home, apelido: '../x', slug: SLUG }).ok, 'apelido torto')
      assert(
        P.enfileirar({
          home: c.home,
          apelido: APELIDO,
          origem: 'varredura',
          agora: AGORA
        }).slug.startsWith('varredura-'),
        'varredura'
      )
    } finally {
      c.limpar()
    }
    const t = montar({ teste: true })
    try {
      const r = P.enfileirar({
        home: t.home,
        apelido: APELIDO,
        slug: SLUG,
        origem: 'atividade',
        agora: AGORA
      })
      assert(
        r.ok && !r.enfileirado && /teste/.test(r.motivo) && P.lerFila(t.home, APELIDO).length === 0,
        'rodada de teste não documenta'
      )
    } finally {
      t.limpar()
    }
  }
)

await verificar(
  '(3) trava: dois corredores, trava velha quebrada com registro, e o corredor ocupado não faz nada',
  async () => {
    const c = montar()
    try {
      const a = P.pegarTrava({ home: c.home, apelido: APELIDO, agora: AGORA })
      assert(a.ok, 'a primeira devia pegar')
      assert(
        JSON.parse(readFileSync(join(c.doc, '.trava', 'dono.json'), 'utf8')).pid === process.pid,
        'sem o dono'
      )
      const b = P.pegarTrava({ home: c.home, apelido: APELIDO, agora: AGORA })
      assert(!b.ok, 'a segunda não devia pegar')
      const ocupado = await P.rodarCorredor({ home: c.home, apelido: APELIDO, agora: AGORA })
      assert(ocupado.ok && ocupado.ocupada && ocupado.passadas === 0, JSON.stringify(ocupado))
      // 46 minutos depois a trava é de um corredor morto.
      const depois = () => new Date(AGORA().getTime() + 46 * 60_000)
      const velha = P.pegarTrava({ home: c.home, apelido: APELIDO, agora: depois })
      assert(velha.ok, 'a trava de 46 min devia ser quebrada')
      const registro = readFileSync(join(c.doc, 'trava-quebrada.jsonl'), 'utf8')
      assert(/"idadeMin":46/.test(registro), `sem registro: ${registro}`)
      velha.soltar()
      assert(!existsSync(join(c.doc, '.trava')), 'soltar não apagou a trava')
      // Sem `dono.json` ainda: vale a hora da pasta (o outro corredor acabou de criá-la).
      mkdirSync(join(c.doc, '.trava'))
      assert(
        !P.pegarTrava({ home: c.home, apelido: APELIDO }).ok,
        'trava recém-criada sem dono.json é de alguém'
      )
      const antiga = new Date(Date.now() - 2 * 3600_000)
      utimesSync(join(c.doc, '.trava'), antiga, antiga)
      assert(
        P.pegarTrava({ home: c.home, apelido: APELIDO }).ok,
        'trava antiga sem dono.json é quebrada'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(4) primeira passada: sem marca não há diff, sem trabalho não abre sessão, e a marca vai para a ponta',
  async () => {
    const c = montar()
    try {
      const { resumo, chamadas } = await rodar(c)
      assert(chamadas.length === 0, `abriu sessão: ${chamadas.map((x) => x.papel)}`)
      const r = resumo.repositorios[0]
      assert(r.estado === 'sem-trabalho' && /primeira passada/.test(r.motivo), JSON.stringify(r))
      assert(resumo.ok, JSON.stringify(resumo.falhas))
      assert(
        lerMarca(c).Repo.commit === g(c.repo.clone, ['rev-parse', 'origin/develop']),
        'a marca não foi para a ponta'
      )
      assert(
        existsSync(join(c.doc, 'passadas', `${resumo.inicio}.json`)),
        'sem o resumo em passadas/'
      )
      const saude = JSON.parse(readFileSync(join(c.doc, 'saude.json'), 'utf8'))
      assert(saude.ultimaPassada.ok === true && saude.marcas.Repo, JSON.stringify(saude))
      assert(
        JSON.parse(readFileSync(join(c.doc, 'repositorios.json'), 'utf8')).repositorios[0].nome ===
          'Repo',
        'sem repositorios.json'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(5) intervalo com diff, caminho feliz: escreve, confere, commita no git da documentação, move a marca e o código vem da worktree',
  async () => {
    const c = montar()
    try {
      const marca = g(c.repo.clone, ['rev-parse', 'HEAD'])
      gravarMarca(c, c.repo, marca)
      const novo = empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      // O clone volta para outra branch com o código antigo: a atividade seguinte está em andamento nele.
      g(c.repo.clone, ['checkout', '-q', '-b', 'outra', marca])
      assert(
        readFileSync(join(c.repo.clone, 'src/rota.ts'), 'utf8') === CODIGO_V1,
        'o clone devia estar com o código antigo'
      )
      let visto = null
      const { resumo, chamadas } = await rodar(c, {
        escritor: (a) => {
          const m = /`([^`]*mikoshi-passada-[^`]*codigo-Repo)`/.exec(a.prompt)
          const arq = /em `([^`]+diff-Repo\.patch)`/.exec(a.prompt)
          visto = {
            worktree: m?.[1],
            codigoLido: m ? readFileSync(join(m[1], 'src/rota.ts'), 'utf8') : null,
            diff: arq ? readFileSync(arq[1], 'utf8') : null,
            cwd: a.cwd,
            prompt: a.prompt,
            sistema: a.systemPrompt
          }
          return ESCRITOR_QUE_ATUALIZA(a)
        },
        conferente: (a) => {
          visto.cwdDoConferente = a.cwd
          visto.promptDoConferente = a.prompt
          return confere('docs/.IA/verdade/api.md')
        }
      })
      assert(resumo.ok, JSON.stringify(resumo))
      assert(
        visto.codigoLido === CODIGO_V2,
        `o escritor viu o código do clone, não o da worktree: ${visto.codigoLido}`
      )
      assert(
        visto.diff.includes('+  return `${filial}:${codigo}`') &&
          visto.diff.includes('src/rota.ts'),
        'o diff não chegou ao escritor'
      )
      assert(
        visto.cwd === c.repo.clone && visto.cwdDoConferente === visto.worktree,
        'cwd do escritor = clone, do conferente = worktree'
      )
      assert(
        /NUNCA leia código da pasta do clone/.test(visto.prompt) &&
          /src\/rota\.ts/.test(visto.prompt) &&
          /cita o caminho `src\/rota\.ts`/.test(visto.prompt),
        'o pedido não traz a worktree, a ordem e a página afetada com o motivo'
      )
      assert(
        visto.sistema.startsWith('# Padrão das duas bases') &&
          visto.sistema.includes('ESCRITOR') &&
          /json/.test(visto.sistema),
        'o system prompt não é o padrão inteiro seguido do papel'
      )
      assert(
        visto.promptDoConferente.includes('```diff') && visto.promptDoConferente.includes('filial'),
        'o conferente não recebeu o diff da documentação'
      )
      assert(
        chamadas.map((x) => x.papel).join() === 'escritor,conferente',
        chamadas.map((x) => x.papel).join()
      )
      const r = resumo.repositorios[0]
      assert(r.estado === 'documentado' && r.commit, JSON.stringify(r))
      const h = commitsDaDoc(c)
      assert(
        h[0].assunto === 'documentação: Busca de peça' &&
          h.length === 2 &&
          /fora da passada/.test(h[1].assunto),
        JSON.stringify(h)
      )
      const corpo = execFileSync(
        'git',
        [`--git-dir=${G.pastaDoGit(c.home, APELIDO, 'Repo')}`, 'log', '-1', '--format=%B'],
        { encoding: 'utf8' }
      )
      assert(
        corpo.includes('- docs/.IA/verdade/api.md: a função recebe a filial — o código mudou'),
        corpo
      )
      assert(lerMarca(c).Repo.commit === novo, 'a marca não andou')
      assert(
        readFileSync(join(c.ia, 'verdade/api.md'), 'utf8').includes('filial'),
        'a página não foi gravada na .IA'
      )
      assert(
        g(c.repo.clone, ['rev-parse', '--abbrev-ref', 'HEAD']) === 'outra' &&
          g(c.repo.clone, ['status', '--porcelain']) === '',
        'o clone foi mexido'
      )
      assert(!existsSync(join(c.ia, '.git')), 'nasceu .git dentro da .IA')
      assert(!existsSync(visto.worktree), 'a worktree não foi removida')
      assert(
        g(c.repo.clone, ['worktree', 'list']).split('\n').length === 1,
        'sobrou worktree registrada no clone'
      )
      assert(resumo.custoUsd === 1, `custo ${resumo.custoUsd}`)
      const custos = readFileSync(
        join(c.home, 'tasks', APELIDO, '.custo-da-documentacao.jsonl'),
        'utf8'
      )
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l).peca)
      assert(custos.join() === 'escritor,conferente', custos.join())
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(6) diff grande é cortado (e o escritor é avisado); pura: orçamento e aviso',
  async () => {
    const completo = `diff --git a/a.txt b/a.txt\n${'+linha\n'.repeat(500)}`
    const cortado = P.diffParaOEscritor({
      completo,
      stat: ' a.txt | 500 +',
      arquivos: ['a.txt'],
      lerDiffDe: () => completo,
      teto: 1000
    })
    assert(
      cortado.cortado && /CORTADO/.test(cortado.texto) && Buffer.byteLength(cortado.texto) < 2500,
      `${cortado.texto.length}`
    )
    assert(
      !P.diffParaOEscritor({
        completo: 'x',
        stat: '',
        arquivos: [],
        lerDiffDe: () => '',
        teto: 1000
      }).cortado,
      'diff pequeno cortado'
    )
    const c = montar()
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, {
        'src/rota.ts': CODIGO_V2,
        'src/enorme.txt': Array.from(
          { length: 40000 },
          (_, i) => `linha numero ${i} com algum texto`
        ).join('\n')
      })
      let prompt = ''
      let arqDiff = ''
      const { resumo } = await rodar(c, {
        escritor: (a) => {
          prompt = a.prompt
          arqDiff = readFileSync(/em `([^`]+diff-Repo\.patch)`/.exec(a.prompt)[1], 'utf8')
          return ESCRITOR_QUE_ATUALIZA(a)
        },
        conferente: () => confere('docs/.IA/verdade/api.md')
      })
      assert(
        /CORTADO/.test(prompt) && /ATENÇÃO: o diff completo passa de 400 KB/.test(arqDiff),
        'o escritor não foi avisado do corte'
      )
      assert(Buffer.byteLength(arqDiff) <= 420 * 1024, `diff de ${arqDiff.length} bytes`)
      assert(resumo.repositorios[0].diffCortado === true, 'o resumo não diz que cortou')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(7) páginas afetadas: caminho, nome (8+ letras), card e identificador definido; nome genérico ou curto não casa',
  () => {
    const diff = [
      'diff --git a/src/servicos/calculadoraDeFrete.ts b/src/servicos/calculadoraDeFrete.ts',
      '+export function calcularFretePorFilial(pedido) {',
      '+  return 1',
      'diff --git a/src/index.ts b/src/index.ts',
      '+export function inicio() {}',
      'diff --git a/src/app/router.ts b/src/app/router.ts',
      '-  get() {',
      'diff --git a/src/util/x.ts b/src/util/x.ts',
      '+const ajudante = async (a) => a'
    ].join('\n')
    const paginas = {
      'a.md': 'O cálculo mora em `src/servicos/calculadoraDeFrete.ts`.',
      'b.md': 'A calculadoraDeFrete decide o valor.',
      'c.md': 'Veja a função calcularFretePorFilial.',
      'd.md': 'Regra do card 4321: frete grátis.',
      'e.md': 'Fala do index e do router e do get (nomes genéricos ou curtos).',
      'f.md': 'Nada a ver com o diff.',
      'g.md': 'Outro card 43210 não é o 4321.'
    }
    const r = Object.fromEntries(
      P.paginasAfetadas({ paginas, diff, cards: ['4321'] }).map((x) => [x.arquivo, x.motivos])
    )
    assert(/caminho/.test(r['a.md'][0]), JSON.stringify(r['a.md']))
    assert(/nome de arquivo alterado/.test(r['b.md'][0]), JSON.stringify(r['b.md']))
    assert(/definido em linha alterada/.test(r['c.md'][0]), JSON.stringify(r['c.md']))
    assert(/card 4321/.test(r['d.md'][0]), JSON.stringify(r['d.md']))
    assert(!r['e.md'] && !r['f.md'], `casou o que não devia: ${JSON.stringify(r)}`)
    assert(!r['g.md'], 'card 43210 casou com 4321')
    assert(
      [...P.definicoesAlteradas(diff).get('src/util/x.ts')].join() === 'ajudante',
      'const com arrow não foi vista'
    )
    assert(P.arquivosDoDiff(diff).length === 4, 'arquivosDoDiff')
  }
)

await verificar(
  '(8) commit de FORA (item sem atividade nossa) que não toca nenhuma página, sem decisão e sem nota: "sem trabalho", sem sessão, marca anda',
  async () => {
    const c = montar()
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      const novo = empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 1\n' })
      mkdirSync(c.doc, { recursive: true })
      writeFileSync(
        join(c.doc, 'repositorios.json'),
        JSON.stringify({
          em: 'x',
          repositorios: [{ nome: 'Repo', pasta: c.repo.clone, base: 'develop' }]
        }),
        'utf8'
      )
      const { resumo, chamadas } = await rodar(c, {
        // Item de atividade sem pasta (a vistoria, `origem: varredura`, é outra coisa: confere TODAS as páginas e tem a suíte dela).
        itens: [{ slug: 'proj-sem-pasta', origem: 'atividade', em: '2026-12-21T12:00:00.000Z' }]
      })
      assert(chamadas.length === 0, 'abriu sessão')
      assert(
        resumo.repositorios[0].estado === 'sem-trabalho' &&
          /só commits de fora/.test(resumo.repositorios[0].motivo),
        JSON.stringify(resumo.repositorios[0])
      )
      assert(lerMarca(c).Repo.commit === novo, 'a marca não andou')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(8b) atividade NOSSA com diff e SEM página afetada abre o escritor (regra nova pode não ter página); o pedido traz as duas listas e a regra no papel',
  async () => {
    const c = montar()
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, {
        'src/outra.ts': 'export const algumaCoisa = 1\n',
        'src/deFora.ts': 'export const deFora = 2\n'
      })
      // A atividade diz (fases) que tocou só src/outra.ts, com o nome do repositório na frente: src/deFora.ts é commit de fora.
      const cab = {
        slug: SLUG,
        titulo: 'Busca de peça',
        repositorios: [{ nome: 'Repo', pasta: c.repo.clone, base: 'develop' }],
        fases: [
          { numero: 1, nome: 'x', repositorio: 'Repo', arquivosTocados: ['Repo/src/outra.ts'] }
        ]
      }
      writeFileSync(
        join(c.pasta, 'observacoes', 'para-documentar.md'),
        `## Notas da Arquiteta\n\n\n\`\`\`json\n${JSON.stringify(cab)}\n\`\`\`\n`,
        'utf8'
      )
      let visto = null
      const { resumo, chamadas } = await rodar(c, {
        escritor: (a) => {
          visto = a
          return bloco({
            paginas: [],
            decisoes: [],
            conferidas: [],
            precisaDePessoa: [],
            naoDocumentei: 'nada'
          })
        }
      })
      assert(
        chamadas.length === 1 && resumo.ok,
        `devia abrir só o escritor: ${chamadas.map((x) => x.papel)} ${JSON.stringify(resumo.falhas)}`
      )
      const [nossa, fora] = visto.prompt.split('Commits de FORA')
      assert(
        /Mudança NOSSA/.test(nossa) &&
          nossa.includes('`src/outra.ts`') &&
          !nossa.includes('src/deFora.ts'),
        nossa.slice(-400)
      )
      assert(
        fora.includes('`src/deFora.ts`') && !fora.includes('`src/outra.ts`'),
        fora.slice(0, 300)
      )
      assert(
        /entra na base da verdade MESMO que nenhuma página/.test(visto.systemPrompt) &&
          /nunca vira página nova/.test(visto.systemPrompt) &&
          /índice dela/.test(visto.systemPrompt),
        'faltam as regras no papel'
      )
      assert(
        visto.systemPrompt.includes('base da verdade ali dentro'),
        'a missão não fala da base da verdade'
      )
      // Sem `fases`, o repositório constar na atividade com diff não vazio basta, e todo o diff é nosso.
      const A = P.autoriaDoDiff({
        repositorio: 'Repo',
        atividades: [{ repositorios: [{ nome: 'Repo' }] }],
        arquivosDiff: ['a', 'b']
      })
      assert(
        A.atividadeNossa && A.arquivosNossos.length === 2 && A.arquivosDeFora.length === 0,
        JSON.stringify(A)
      )
      assert(
        !P.autoriaDoDiff({
          repositorio: 'Repo',
          atividades: [{ repositorios: [{ nome: 'Repo' }] }],
          arquivosDiff: []
        }).atividadeNossa,
        'sem diff e sem fases não é nossa'
      )
      assert(
        !P.autoriaDoDiff({
          repositorio: 'Repo',
          atividades: [{ repositorios: [{ nome: 'Repo', somenteLeitura: true }] }],
          arquivosDiff: ['a']
        }).atividadeNossa,
        'só leitura não é nossa'
      )
      assert(
        !P.autoriaDoDiff({ repositorio: 'Repo', atividades: [], arquivosDiff: ['a'] })
          .atividadeNossa,
        'sem atividade é de fora'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(9) decisões: a-documentar entra no pedido com origem e citação; documentada com `card N` no destino e fiel é marcada; o resto também',
  async () => {
    const c = montar({ notas: 'Atenção: o frete mudou.' })
    try {
      const registro = registroDe([
        decisaoDe(),
        { ...decisaoDe('c4321-bia-1'), autor: 'Bia', resumo: 'Sem efeito aqui' }
      ])
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      let prompt = ''
      const { resumo } = await rodar(c, {
        decisoes: registro,
        escritor: (a) => {
          prompt = a.prompt
          writeFileSync(
            join(a.cwd, 'docs/.IA/verdade/api.md'),
            `${PAGINA}\nO frete grátis só vale acima de R$ 100 (decisão de Ana, card 4321, 15/12/2026): "Só vale para pedidos acima de R$ 100."\n`,
            'utf8'
          )
          return bloco({
            paginas: [
              {
                arquivo: 'docs/.IA/verdade/api.md',
                oQueMudou: 'frete',
                porQue: 'decisão',
                origem: 'card 4321'
              }
            ],
            decisoes: [
              {
                chave: 'c4321-ana-1',
                estado: 'documentada',
                destino: 'docs/.IA/verdade/api.md',
                porque: 'escrita'
              },
              {
                chave: 'c4321-bia-1',
                estado: 'sem-efeito',
                destino: null,
                porque: 'não muda o código'
              }
            ],
            conferidas: [],
            precisaDePessoa: [],
            naoDocumentei: 'nada'
          })
        },
        conferente: () =>
          bloco({
            afirmacoes: [],
            decisoes: [{ chave: 'c4321-ana-1', fiel: true, porque: 'igual' }]
          })
      })
      assert(resumo.ok, JSON.stringify(resumo))
      assert(
        prompt.includes('c4321-ana-1') &&
          prompt.includes('(decisão de Ana, card 4321, 15/12/2026)') &&
          prompt.includes('Só vale para pedidos acima de R$ 100.') &&
          prompt.includes('o frete mudou'),
        'o pedido não traz a decisão ou as notas'
      )
      assert(registro.classificados.join() === '', 'sem card na atividade não classifica nada')
      const por = Object.fromEntries(registro.marcados.map((m) => [m.chave, m]))
      assert(
        por['c4321-ana-1'].estado === 'documentada' &&
          por['c4321-ana-1'].destino === 'Repo:verdade/api.md',
        JSON.stringify(registro.marcados)
      )
      assert(por['c4321-bia-1'].estado === 'sem-efeito', JSON.stringify(registro.marcados))
      assert(
        resumo.decisoes.documentada === 1 && resumo.decisoes['sem-efeito'] === 1,
        JSON.stringify(resumo.decisoes)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(9b) o card da atividade é classificado (card-leitura.json) e o retrato vai no pedido',
  async () => {
    const c = montar()
    try {
      writeFileSync(
        join(c.pasta, 'observacoes', 'card-leitura.json'),
        JSON.stringify({
          situacao: 'lido',
          numero: 4321,
          titulo: 'Frete',
          lidoEm: 'x',
          arquivo: join(c.raiz, 'nao-existe.md'),
          copia: null
        }),
        'utf8'
      )
      mkdirSync(join(c.home, 'tasks', APELIDO, 'referencia-do-azure'), { recursive: true })
      writeFileSync(
        join(c.home, 'tasks', APELIDO, 'referencia-do-azure', '4321.md'),
        '# Card 4321\n',
        'utf8'
      )
      const registro = registroDe([decisaoDe()])
      let prompt = ''
      const { resumo } = await rodar(c, {
        decisoes: registro,
        escritor: (a) => {
          prompt = a.prompt
          return bloco({
            paginas: [],
            decisoes: [
              { chave: 'c4321-ana-1', estado: 'sem-efeito', porque: 'não muda este repositório' }
            ],
            conferidas: [],
            precisaDePessoa: [],
            naoDocumentei: 'nada'
          })
        }
      })
      assert(registro.classificados.join() === '4321', `classificou ${registro.classificados}`)
      assert(
        prompt.includes('referencia-do-azure/4321.md') && /imagens que ele lista/.test(prompt),
        'sem o retrato do card'
      )
      assert(registro.marcados[0].estado === 'sem-efeito' && resumo.ok, JSON.stringify(resumo))
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(9c) a leitura do card que falha vira aviso e a passada segue com o que já estava no registro',
  async () => {
    const c = montar()
    try {
      writeFileSync(
        join(c.pasta, 'observacoes', 'card-leitura.json'),
        JSON.stringify({
          situacao: 'lido',
          numero: 4321,
          titulo: 'x',
          lidoEm: 'x',
          arquivo: '/nao/existe.md',
          copia: null
        }),
        'utf8'
      )
      const registro = registroDe([])
      registro.classificarCard = async () => ({ ok: false, novas: 0, custoUsd: 0.1, falhas: 2 })
      const { resumo, chamadas } = await rodar(c, { decisoes: registro })
      assert(chamadas.length === 0 && resumo.ok, 'seguiu sem trabalho')
      assert(
        resumo.avisos.some((x) => /card 4321 ficou incompleta/.test(x)),
        JSON.stringify(resumo.avisos)
      )
      registro.classificarCard = async () => {
        throw new Error('o modelo caiu')
      }
      const r2 = await rodar(c, { decisoes: registro })
      assert(
        r2.resumo.avisos.some((x) => /card 4321 falhou/.test(x)),
        'exceção da classificação não virou aviso'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(10) escrita fora do permitido é desfeita (código do clone, parte local da .IA, .git dentro da .IA) e dá aviso',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      mkdirSync(join(c.ia, 'environment'), { recursive: true })
      writeFileSync(join(c.ia, 'environment', 'ambientes.json'), '{"a":1}', 'utf8')
      const { resumo } = await rodar(c, {
        escritor: (a) => {
          writeFileSync(join(a.cwd, 'src/rota.ts'), 'export const vandalismo = 1\n', 'utf8')
          writeFileSync(join(a.cwd, 'src/nova.ts'), 'x', 'utf8')
          writeFileSync(join(a.cwd, 'docs/.IA/environment/ambientes.json'), '{"a":2}', 'utf8')
          mkdirSync(join(a.cwd, 'docs/.IA/.git'))
          writeFileSync(join(a.cwd, 'docs/.IA/.git/HEAD'), 'x', 'utf8')
          // E o que PODE: a sessão também escreve uma página boa.
          return ESCRITOR_QUE_ATUALIZA(a)
        },
        conferente: () => confere('docs/.IA/verdade/api.md')
      })
      assert(
        readFileSync(join(c.repo.clone, 'src/rota.ts'), 'utf8') === CODIGO_V2,
        'o código do clone não foi desfeito'
      )
      assert(!existsSync(join(c.repo.clone, 'src/nova.ts')), 'o arquivo novo do clone ficou')
      assert(
        readFileSync(join(c.ia, 'environment/ambientes.json'), 'utf8') === '{"a":1}',
        'a parte local não foi desfeita'
      )
      assert(!existsSync(join(c.ia, '.git')), 'o .git dentro da .IA ficou')
      assert(g(c.repo.clone, ['status', '--porcelain']) === '', 'o clone ficou sujo')
      assert(
        resumo.avisos.some((x) => /escreveu fora do permitido/.test(x)) &&
          resumo.avisos.some((x) => /mexeu em src\/rota\.ts do clone/.test(x)),
        JSON.stringify(resumo.avisos)
      )
      assert(resumo.repositorios[0].commit, 'a página boa devia ter sido publicada')
      const tree = execFileSync(
        'git',
        [
          `--git-dir=${G.pastaDoGit(c.home, APELIDO, 'Repo')}`,
          'ls-tree',
          '-r',
          '--name-only',
          'HEAD'
        ],
        { encoding: 'utf8' }
      )
      assert(!/environment|\.git\//.test(tree), tree)
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(10b) a guarda de escrita e de leitura: só a .IA, nunca CLAUDE.md nem .git, e o código do clone não se lê',
  async () => {
    const c = montar()
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      let podeEscrever
      await rodar(c, {
        escritor: (a) => {
          podeEscrever = a.podeEscrever
          a.guarda ??= null
          return ESCRITOR_QUE_ATUALIZA(a)
        },
        conferente: () => confere('docs/.IA/verdade/api.md')
      })
      assert(
        podeEscrever(join(c.repo.clone, 'docs/.IA/verdade/api.md')) &&
          podeEscrever('docs/.IA/novo.md'),
        'a .IA devia valer'
      )
      for (const ruim of [
        'CLAUDE.md',
        'AGENTS.md',
        'src/rota.ts',
        'docs/.IA/environment/x.json',
        'docs/.IA/state/x',
        'docs/.IA/.git/HEAD',
        '../fora.md'
      ])
        assert(!podeEscrever(ruim), `${ruim} não devia valer`)
      const guarda = P.guardaDeLeitura({
        raizesProibidas: [c.repo.clone],
        prefixoIA: 'docs/.IA',
        cwdDaSessao: c.repo.clone
      })
      assert(
        guarda('Read', { file_path: join(c.repo.clone, 'docs/.IA/README.md') }).permitido,
        'ler a .IA'
      )
      assert(
        !guarda('Read', { file_path: join(c.repo.clone, 'src/rota.ts') }).permitido,
        'ler código do clone'
      )
      assert(
        !guarda('Read', { file_path: 'src/rota.ts' }).permitido,
        'ler código do clone por caminho relativo'
      )
      assert(!guarda('Grep', { pattern: 'x' }).permitido, 'Grep sem path na raiz do clone')
      assert(
        guarda('Grep', { pattern: 'x', glob: 'docs/.IA/**' }).permitido,
        'Grep filtrado na .IA'
      )
      assert(
        guarda('Read', { file_path: '/tmp/mikoshi-passada-x/codigo-Repo/src/rota.ts' }).permitido,
        'a worktree fora do clone é livre'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(11) conferência mecânica: reprova (ponteiro quebrado), a correção conserta na segunda rodada',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const prompts = []
      const { resumo, chamadas } = await rodar(c, {
        escritor: (a, n) => {
          prompts.push(a.prompt)
          writeFileSync(
            join(a.cwd, 'docs/.IA/verdade/api.md'),
            `${PAGINA}\nVeja \`${n === 1 ? 'src/nao-existe.ts' : 'src/rota.ts'}\`.\n`,
            'utf8'
          )
          return bloco({
            paginas: [
              { arquivo: 'docs/.IA/verdade/api.md', oQueMudou: 'ponteiro', porQue: 'x', origem: '' }
            ],
            decisoes: [],
            conferidas: [],
            precisaDePessoa: [],
            naoDocumentei: ''
          })
        },
        conferente: () => confere('docs/.IA/verdade/api.md')
      })
      assert(
        chamadas.map((x) => x.papel).join() === 'escritor,escritor,conferente',
        chamadas.map((x) => x.papel).join()
      )
      assert(
        /cita caminho que não existe/.test(prompts[1]) && /nao-existe\.ts/.test(prompts[1]),
        'a correção não recebeu a lista'
      )
      assert(
        resumo.ok &&
          resumo.repositorios[0].estado === 'documentado' &&
          resumo.repositorios[0].commit,
        JSON.stringify(resumo.repositorios[0])
      )
      assert(
        readFileSync(join(c.ia, 'verdade/api.md'), 'utf8').includes('`src/rota.ts`.'),
        'ficou a versão ruim'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(12) conferência mecânica que não corrige: volta ao estado de antes, "precisa de pessoa", marca anda, pendência UMA vez',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      // O contrato das tasks, para a pendência poder nascer.
      const projetoPasta = join(c.raiz, 'projeto')
      mkdirSync(join(projetoPasta, 'docs', '.IA'), { recursive: true })
      mkdirSync(join(c.home, 'mikoshi-web'), { recursive: true })
      writeFileSync(
        join(c.home, 'mikoshi-web', 'projetos.json'),
        JSON.stringify([{ apelido: APELIDO, pasta: projetoPasta, nome: 'Proj' }]),
        'utf8'
      )
      const tasks = await import(url('ponte/tasks.mjs'))
      const ativou = tasks.ativarSeVazio({ home: c.home, apelido: APELIDO, agora: AGORA() })
      assert(
        ativou.ok && tasks.tasksAtivas({ home: c.home, apelido: APELIDO }),
        `não ativou as tasks: ${JSON.stringify(ativou)}`
      )
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      const novo = empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const { resumo, chamadas } = await rodar(c, {
        escritor: (a) => {
          writeFileSync(
            join(a.cwd, 'docs/.IA/verdade/api.md'),
            `${PAGINA}\nVeja \`src/nao-existe.ts\`.\n`,
            'utf8'
          )
          writeFileSync(
            join(a.cwd, 'docs/.IA/verdade/nova.md'),
            'Status: x\n\nVeja `src/tambem-nao.ts`.\n',
            'utf8'
          )
          return bloco({
            paginas: [],
            decisoes: [],
            conferidas: [],
            precisaDePessoa: [],
            naoDocumentei: ''
          })
        },
        // A página voltou ao que era e ainda cita código que mudou (`src/rota.ts`): a conferência dirigida chama o conferente só para ela.
        conferente: (a) => conferenteDasDirigidas(a)
      })
      assert(
        chamadas.map((x) => x.papel).join() === 'escritor,escritor,conferente',
        `só as dirigidas ao conferente: ${chamadas.map((x) => x.papel)}`
      )
      assert(
        readFileSync(join(c.ia, 'verdade/api.md'), 'utf8') === PAGINA &&
          !existsSync(join(c.ia, 'verdade/nova.md')),
        'os arquivos não voltaram ao estado de antes'
      )
      const r = resumo.repositorios[0]
      assert(r.estado === 'precisa-de-pessoa' && !r.commit, JSON.stringify(r))
      assert(
        resumo.precisaDePessoa.length === 1 &&
          /continuou recusando/.test(resumo.precisaDePessoa[0]),
        JSON.stringify(resumo.precisaDePessoa)
      )
      assert(lerMarca(c).Repo.commit === novo, 'a marca devia andar (a pendência carrega o caso)')
      assert(
        Array.isArray(resumo.pendencia) && resumo.pendencia.length === 1,
        `pendência: ${JSON.stringify(resumo.pendencia)}`
      )
      assert(
        !resumo.ok === false || resumo.falhas.length === 0,
        'precisa de pessoa não é falha de infra'
      )
      assert(
        commitsDaDoc(c).every((h) => !/documentação: Busca/.test(h.assunto)),
        'não devia ter commit da passada'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(13) decisão `documentada` sem `card N` no destino: reprovada pela regra nova, corrigida na segunda',
  async () => {
    const c = montar()
    try {
      const registro = registroDe([decisaoDe()])
      const prompts = []
      const { resumo } = await rodar(c, {
        decisoes: registro,
        escritor: (a, n) => {
          prompts.push(a.prompt)
          writeFileSync(
            join(a.cwd, 'docs/.IA/verdade/api.md'),
            `${PAGINA}\nFrete grátis acima de R$ 100${n === 2 ? ' (decisão de Ana, card 4321, 15/12/2026)' : ''}.\n`,
            'utf8'
          )
          return bloco({
            paginas: [],
            decisoes: [
              {
                chave: 'c4321-ana-1',
                estado: 'documentada',
                destino: 'docs/.IA/verdade/api.md',
                porque: 'x'
              }
            ],
            conferidas: [],
            precisaDePessoa: [],
            naoDocumentei: ''
          })
        },
        conferente: () =>
          bloco({ afirmacoes: [], decisoes: [{ chave: 'c4321-ana-1', fiel: true, porque: 'ok' }] })
      })
      assert(/não tem `card 4321`/.test(prompts[1]), prompts[1])
      assert(
        resumo.ok && registro.marcados[0]?.estado === 'documentada',
        JSON.stringify(registro.marcados)
      )
      // E a regra pura.
      const p = P.problemasDeOrigem({
        decisoes: [
          { chave: 'k', estado: 'documentada', destino: 'docs/.IA/a.md' },
          { chave: 'j', estado: 'documentada', destino: 'docs/.IA/nada.md' },
          { chave: 'i', estado: 'sem-efeito', destino: null }
        ],
        cwd: '/x',
        prefixoIA: 'docs/.IA',
        lerArquivo: (r) => (r === 'docs/.IA/a.md' ? 'Card 99 diz' : null),
        cardDe: () => '4321'
      })
      assert(p.length === 2, JSON.stringify(p))
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(14) conferente reprova uma vez e aprova depois (nova conferência só do que mudou)',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const promptsDoConferente = []
      const { resumo, chamadas } = await rodar(c, {
        escritor: (a, n) => {
          writeFileSync(
            join(a.cwd, 'docs/.IA/verdade/api.md'),
            `${PAGINA}\nA função recebe ${n === 1 ? 'três' : 'dois'} argumentos (veja \`src/rota.ts\`).\n`,
            'utf8'
          )
          return bloco({
            paginas: [
              {
                arquivo: 'docs/.IA/verdade/api.md',
                oQueMudou: 'args',
                porQue: 'código',
                origem: ''
              }
            ],
            decisoes: [],
            conferidas: [],
            precisaDePessoa: [],
            naoDocumentei: ''
          })
        },
        conferente: (a, n) => {
          promptsDoConferente.push(a.prompt)
          return n === 1
            ? bloco({
                afirmacoes: [
                  {
                    arquivo: 'docs/.IA/verdade/api.md',
                    trecho: 'três argumentos',
                    veredito: 'nao-confere',
                    porque: 'são dois'
                  }
                ],
                decisoes: []
              })
            : confere('docs/.IA/verdade/api.md')
        }
      })
      assert(
        chamadas.map((x) => x.papel).join() === 'escritor,conferente,escritor,conferente',
        chamadas.map((x) => x.papel).join()
      )
      assert(
        /Conferência \(rodada 2/.test(promptsDoConferente[1]) &&
          /dois argumentos/.test(promptsDoConferente[1]),
        'a segunda conferência não é só do que mudou'
      )
      assert(
        resumo.ok &&
          resumo.repositorios[0].commit &&
          /dois argumentos/.test(readFileSync(join(c.ia, 'verdade/api.md'), 'utf8')),
        JSON.stringify(resumo.repositorios[0])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(15) conferente que reprova duas vezes: os arquivos voltam ao estado de antes, a decisão infiel vira "precisa de pessoa"',
  async () => {
    const c = montar()
    try {
      const registro = registroDe([decisaoDe()])
      const { resumo, chamadas } = await rodar(c, {
        decisoes: registro,
        escritor: (a) => {
          writeFileSync(
            join(a.cwd, 'docs/.IA/verdade/api.md'),
            `${PAGINA}\nFrete grátis para todos (decisão de Ana, card 4321, 15/12/2026).\n`,
            'utf8'
          )
          return bloco({
            paginas: [],
            decisoes: [
              {
                chave: 'c4321-ana-1',
                estado: 'documentada',
                destino: 'docs/.IA/verdade/api.md',
                porque: 'x'
              }
            ],
            conferidas: [],
            precisaDePessoa: [],
            naoDocumentei: ''
          })
        },
        conferente: () =>
          bloco({
            afirmacoes: [],
            decisoes: [{ chave: 'c4321-ana-1', fiel: false, porque: 'aumentou o alcance' }]
          })
      })
      assert(
        chamadas.map((x) => x.papel).join() === 'escritor,conferente,escritor,conferente',
        chamadas.map((x) => x.papel).join()
      )
      assert(
        readFileSync(join(c.ia, 'verdade/api.md'), 'utf8') === PAGINA,
        'o arquivo não voltou ao estado de antes'
      )
      assert(
        registro.marcados.length === 1 && registro.marcados[0].estado === 'precisa-de-pessoa',
        JSON.stringify(registro.marcados)
      )
      assert(
        resumo.repositorios[0].estado === 'precisa-de-pessoa' && !resumo.repositorios[0].commit,
        JSON.stringify(resumo.repositorios[0])
      )
      assert(
        resumo.precisaDePessoa.some((x) => /reprovou de novo/.test(x)),
        JSON.stringify(resumo.precisaDePessoa)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(15b) conferente que não entrega o veredito: nada é publicado, o gravado é desfeito, a marca NÃO anda (falha de infra)',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      const marca = g(c.repo.clone, ['rev-parse', 'HEAD'])
      gravarMarca(c, c.repo, marca)
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const { resumo } = await rodar(c, {
        escritor: ESCRITOR_QUE_ATUALIZA,
        conferente: () => 'não consegui concluir'
      })
      assert(readFileSync(join(c.ia, 'verdade/api.md'), 'utf8') === PAGINA, 'não desfez')
      assert(
        resumo.repositorios[0].estado === 'falhou' &&
          !resumo.ok &&
          /conferente não entregou/.test(resumo.falhas[0]),
        JSON.stringify(resumo)
      )
      assert(lerMarca(c).Repo.commit === marca, 'a marca andou numa falha de infra')
    } finally {
      c.limpar()
    }
  }
)

// Nos testes a pausa entre as tentativas do fetch é zero: o que se prova é a regra, não o relógio.
const SEM_ESPERA = { tetos: { fetchEsperaMs: 0 } }

await verificar(
  '(16) fetch que falha (3 tentativas): o repositório `falhou`, a marca NÃO anda, nenhuma sessão abre, a saúde lista a base desatualizada; com o fetch de volta, documenta normalmente',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      const antes = g(c.repo.clone, ['rev-parse', 'HEAD'])
      gravarMarca(c, c.repo, antes)
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      g(c.repo.clone, ['remote', 'set-url', 'origin', join(c.raiz, 'nao-existe.git')])
      const r1 = await rodar(c, {
        escritor: () => {
          throw new Error('abriu o escritor com a base velha')
        },
        extra: SEM_ESPERA
      })
      const item = r1.resumo.repositorios[0]
      assert(
        item.estado === 'falhou' &&
          item.fetch.startsWith('falhou') &&
          /base não atualizada: o git fetch falhou/.test(item.motivo) &&
          /3 tentativa/.test(item.motivo),
        JSON.stringify(item)
      )
      assert(r1.chamadas.length === 0, 'abriu sessão com a base velha')
      assert(
        !r1.resumo.ok && r1.resumo.falhas.some((x) => /Repo: base não atualizada/.test(x)),
        JSON.stringify(r1.resumo.falhas)
      )
      // O item da fila some no fim da passada: a falha diz de qual atividade as notas não chegaram e como pedir de novo.
      assert(
        r1.resumo.falhas.some(
          (x) =>
            x.includes(`as notas de ${SLUG} não chegaram`) && x.includes('enfileirar --atividade')
        ),
        JSON.stringify(r1.resumo.falhas)
      )
      assert(
        !r1.resumo.avisos.some((x) => /segui com o origin/.test(x)),
        'o aviso antigo ("segui com o origin") não pode voltar'
      )
      assert(lerMarca(c).Repo.commit === antes, 'a marca andou com a base velha')
      const saude = P.saudeDaDocumentacao(c.home, APELIDO, {
        agora: AGORA,
        lerRegistro: r1.decisoes.lerRegistro
      })
      assert(
        saude.basesDesatualizadas.length === 1 &&
          saude.basesDesatualizadas[0].repositorio === 'Repo' &&
          saude.basesDesatualizadas[0].em === '2026-12-21T12:00:00.000Z' &&
          /nao-existe/.test(saude.basesDesatualizadas[0].motivo),
        JSON.stringify(saude.basesDesatualizadas)
      )
      // O fetch volta: a passada seguinte refaz o intervalo desde a MESMA marca e documenta.
      g(c.repo.clone, ['remote', 'set-url', 'origin', c.repo.remoto])
      const r2 = await rodar(c, {
        escritor: ESCRITOR_QUE_ATUALIZA,
        conferente: () => confere('docs/.IA/verdade/api.md'),
        extra: SEM_ESPERA
      })
      assert(
        r2.resumo.ok &&
          r2.resumo.repositorios[0].fetch === 'ok' &&
          r2.resumo.repositorios[0].commit &&
          lerMarca(c).Repo.commit === g(c.repo.clone, ['rev-parse', 'origin/develop']),
        JSON.stringify(r2.resumo.repositorios[0])
      )
      const saude2 = P.saudeDaDocumentacao(c.home, APELIDO, {
        agora: AGORA,
        lerRegistro: r2.decisoes.lerRegistro
      })
      assert(
        Array.isArray(saude2.basesDesatualizadas) && saude2.basesDesatualizadas.length === 0,
        'a lista devia esvaziar quando está tudo certo'
      )
    } finally {
      c.limpar()
    }
  }
)

/** Cenário com um repositório só de leitura (`Leitura`, com origin próprio) ao lado do documentado (`Repo`). */
function montarComLeitura() {
  const c = montar({ repos: ['Repo', 'Leitura'], notas: 'Armadilha nova: a rota mudou.' })
  const arq = join(c.pasta, 'observacoes', 'para-documentar.md')
  const cab = JSON.parse(/```json\n([\s\S]*?)```/.exec(readFileSync(arq, 'utf8'))[1])
  cab.repositorios = cab.repositorios.map((r) =>
    r.nome === 'Leitura' ? { ...r, somenteLeitura: true } : r
  )
  writeFileSync(
    arq,
    `## Notas da Arquiteta\n\nArmadilha nova: a rota mudou.\n\n\`\`\`json\n${JSON.stringify(cab)}\n\`\`\`\n`,
    'utf8'
  )
  gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
  empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
  return { c, leitura: c.repos[1] }
}

await verificar(
  '(16b) repositório só de leitura com fetch falho: aviso (código pode estar velho), item guarda `fetch: falhou`, a passada segue e documenta o outro',
  async () => {
    const { c, leitura } = montarComLeitura()
    try {
      g(leitura.clone, ['remote', 'set-url', 'origin', join(c.raiz, 'nao-existe.git')])
      const { resumo } = await rodar(c, {
        escritor: ESCRITOR_QUE_ATUALIZA,
        conferente: () => confere('docs/.IA/verdade/api.md'),
        extra: SEM_ESPERA
      })
      const por = Object.fromEntries(resumo.repositorios.map((r) => [r.nome, r]))
      assert(por.Leitura.fetch.startsWith('falhou'), JSON.stringify(por.Leitura))
      assert(
        resumo.avisos.some((x) =>
          /^Leitura \(só leitura\): base não atualizada \(.+\); o código dele pode estar velho$/.test(
            x
          )
        ),
        JSON.stringify(resumo.avisos)
      )
      assert(
        resumo.falhas.length === 0 && resumo.ok && por.Repo.estado === 'documentado',
        `a passada devia seguir: ${JSON.stringify(resumo.falhas)} ${JSON.stringify(por.Repo)}`
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(16c) repositório só de leitura recebe fetch: o commit novo do remoto dele aparece na worktree que o escritor recebe',
  async () => {
    const { c, leitura } = montarComLeitura()
    try {
      // O commit entra pelo remoto, de OUTRO clone: o `origin/develop` do clone da Leitura só sabe dele depois de um fetch.
      const outro = join(c.raiz, 'leitura-de-outra-equipe')
      g(c.raiz, ['clone', '-q', '-b', 'develop', leitura.remoto, outro])
      writeFileSync(join(outro, 'src', 'rota.ts'), CODIGO_V2, 'utf8')
      g(outro, ['commit', '-q', '-am', 'de fora'])
      g(outro, ['push', '-q', 'origin', 'develop'])
      assert(
        g(leitura.clone, ['show', 'origin/develop:src/rota.ts']) === CODIGO_V1.trim(),
        'o clone já devia estar velho antes do fetch'
      )
      let visto = null
      const rr = await rodar(c, {
        escritor: (a) => {
          const m = /(\/[^\s`]*codigo-Leitura)/.exec(a.prompt)
          visto = m ? readFileSync(join(m[1], 'src', 'rota.ts'), 'utf8') : 'sem worktree da Leitura'
          return ESCRITOR_QUE_ATUALIZA(a)
        },
        conferente: () => confere('docs/.IA/verdade/api.md'),
        extra: SEM_ESPERA
      })
      assert(
        visto === CODIGO_V2,
        `o escritor viu: ${JSON.stringify(visto)} ${JSON.stringify(rr.resumo.repositorios)} ${JSON.stringify(rr.resumo.falhas)}`
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(17) repositório com a .IA dentro do git fica de fora, com aviso; os outros seguem; só-leitura e sem clone também',
  async () => {
    const c = montar({
      repos: ['Repo', 'Dentro'],
      iaNoGit: ['Dentro'],
      notas: 'Armadilha nova: a rota mudou.'
    })
    try {
      // Mais dois: só leitura e um clone que não existe aqui.
      const cab = JSON.parse(
        /```json\n([\s\S]*?)```/.exec(
          readFileSync(join(c.pasta, 'observacoes', 'para-documentar.md'), 'utf8')
        )[1]
      )
      cab.repositorios.push(
        { nome: 'Leitura', pasta: c.repo.clone, base: 'develop', somenteLeitura: true },
        { nome: 'Fantasma', pasta: join(c.raiz, 'fantasma'), base: 'develop' }
      )
      writeFileSync(
        join(c.pasta, 'observacoes', 'para-documentar.md'),
        `## Notas da Arquiteta\n\nArmadilha nova: a rota mudou.\n\n\`\`\`json\n${JSON.stringify(cab)}\n\`\`\`\n`,
        'utf8'
      )
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const { resumo, chamadas } = await rodar(c, {
        escritor: ESCRITOR_QUE_ATUALIZA,
        conferente: () => confere('docs/.IA/verdade/api.md')
      })
      const por = Object.fromEntries(resumo.repositorios.map((r) => [r.nome, r]))
      assert(
        por.Dentro.estado === 'pulado' && /DENTRO do git/.test(por.Dentro.motivo),
        JSON.stringify(por.Dentro)
      )
      assert(
        resumo.avisos.some((x) => /Dentro: .*DENTRO do git/.test(x)),
        'sem o aviso no resumo'
      )
      assert(
        por.Leitura.estado === 'pulado' && /só de leitura/.test(por.Leitura.motivo),
        JSON.stringify(por.Leitura)
      )
      assert(
        por.Fantasma.estado === 'pulado' && /não achei o clone/.test(por.Fantasma.motivo),
        JSON.stringify(por.Fantasma)
      )
      assert(por.Repo.estado === 'documentado', JSON.stringify(por.Repo))
      assert(
        chamadas.every((x) => x.cwd !== c.repos[1].clone) &&
          !existsSync(join(c.home, 'documentacao-git', APELIDO, 'Dentro.git')),
        'tocou no repositório de fora'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(18) ensaio: trabalha numa CÓPIA, não commita, não move marca, não marca decisão, não tira da fila, deixa diff e resumo',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      const marca = g(c.repo.clone, ['rev-parse', 'HEAD'])
      gravarMarca(c, c.repo, marca)
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const registro = registroDe([decisaoDe()])
      P.enfileirar({
        home: c.home,
        apelido: APELIDO,
        slug: SLUG,
        origem: 'atividade',
        agora: AGORA
      })
      const saida = join(c.raiz, 'ensaio')
      const antes = readFileSync(join(c.ia, 'verdade/api.md'), 'utf8')
      const cwds = []
      const r = await P.rodarCorredor({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        decisoes: registro,
        ensaio: { pasta: saida },
        rodarSessao: async (a) => {
          cwds.push(a.cwd)
          if (a.papel === 'escritor') {
            writeFileSync(
              join(a.cwd, 'docs/.IA/verdade/api.md'),
              `${PAGINA}\nA função recebe a filial (veja \`src/rota.ts\`) (decisão de Ana, card 4321, 15/12/2026).\n`,
              'utf8'
            )
            return {
              resultado: bloco({
                paginas: [],
                decisoes: [
                  {
                    chave: 'c4321-ana-1',
                    estado: 'documentada',
                    destino: 'docs/.IA/verdade/api.md',
                    porque: 'x'
                  }
                ],
                conferidas: [],
                precisaDePessoa: [],
                naoDocumentei: ''
              }),
              custoUsd: 0.3
            }
          }
          return {
            resultado: bloco({
              afirmacoes: [],
              decisoes: [{ chave: 'c4321-ana-1', fiel: true, porque: 'ok' }]
            }),
            custoUsd: 0.2
          }
        }
      })
      assert(r.ok, JSON.stringify(r))
      assert(
        readFileSync(join(c.ia, 'verdade/api.md'), 'utf8') === antes,
        'o ensaio mexeu na .IA de verdade'
      )
      assert(
        cwds[0] === join(saida, 'Repo') &&
          readFileSync(join(saida, 'Repo/docs/.IA/verdade/api.md'), 'utf8').includes('filial'),
        `a cópia não foi usada: ${cwds}`
      )
      assert(lerMarca(c).Repo.commit === marca, 'o ensaio moveu a marca')
      assert(registro.marcados.length === 0, 'o ensaio marcou decisão')
      assert(P.lerFila(c.home, APELIDO).length === 1, 'o ensaio tirou o item da fila')
      assert(
        !existsSync(join(c.home, 'documentacao-git', APELIDO)),
        'o ensaio criou o git da documentação de verdade'
      )
      assert(
        !existsSync(join(c.doc, 'passadas')) && !existsSync(join(c.doc, 'saude.json')),
        'o ensaio gravou resumo/saúde de verdade'
      )
      assert(
        !existsSync(join(c.home, 'tasks', APELIDO, '.custo-da-documentacao.jsonl')),
        'o ensaio lançou custo'
      )
      assert(
        readFileSync(join(saida, 'documentacao.diff'), 'utf8').includes(
          '+A função recebe a filial'
        ),
        'sem o diff da documentação'
      )
      assert(
        JSON.parse(readFileSync(join(saida, 'resumo.json'), 'utf8')).ensaio === true,
        'sem o resumo'
      )
      assert(!existsSync(join(saida, 'Repo/docs/.IA/.git')), '.git dentro da cópia da .IA')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(19) a passada que lança por dentro vira resumo com ok: false e nunca lança; sessão que lança vira falha do repositório',
  async () => {
    const c = montar()
    try {
      const dois = join(c.home, 'backlog', 'proj-2026-12-20-outra')
      mkdirSync(join(dois, 'observacoes'), { recursive: true })
      writeFileSync(
        join(dois, 'observacoes', 'para-documentar.md'),
        readFileSync(join(c.pasta, 'observacoes', 'para-documentar.md'))
      )
      const veneno = {
        toString: () => {
          throw new Error('explodiu por dentro')
        }
      }
      const resumo = await P.executarPassada(
        { home: c.home, apelido: APELIDO, agora: AGORA, decisoes: registroDe() },
        [
          { slug: SLUG, origem: 'atividade', em: veneno },
          { slug: 'proj-2026-12-20-outra', origem: 'atividade', em: veneno }
        ]
      )
      assert(resumo.ok === false && /explodiu por dentro/.test(resumo.erro), JSON.stringify(resumo))
      assert(
        existsSync(join(c.doc, 'passadas', `${resumo.inicio}.json`)),
        'o resumo do erro não foi gravado'
      )
    } finally {
      c.limpar()
    }
    const d = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      gravarMarca(d, d.repo, g(d.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(d.repo, { 'src/rota.ts': CODIGO_V2 })
      const { resumo } = await rodar(d, {
        escritor: () => {
          throw new Error('a sessão caiu')
        }
      })
      assert(
        !resumo.ok &&
          resumo.repositorios[0].estado === 'falhou' &&
          /a sessão caiu/.test(resumo.repositorios[0].motivo),
        JSON.stringify(resumo.repositorios[0])
      )
    } finally {
      d.limpar()
    }
  }
)

await verificar(
  '(20) corredor: junta TODOS os itens numa passada, tira da fila só o que terminou (bem ou mal), solta a trava e repete enquanto houver fila',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      P.enfileirar({
        home: c.home,
        apelido: APELIDO,
        slug: SLUG,
        origem: 'atividade',
        agora: AGORA
      })
      P.enfileirar({ home: c.home, apelido: APELIDO, card: '4321', agora: AGORA })
      let lotes = 0
      const itensVistos = []
      const decisoes = registroDe()
      const original = decisoes.classificarCard
      decisoes.classificarCard = async (a) => {
        itensVistos.push(a.card)
        return original(a)
      }
      let enfileirouNoMeio = false
      const r = await P.rodarCorredor({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        decisoes,
        rodarSessao: async (a) => {
          // O conferente dá veredito às linhas dirigidas: sem ele elas ficariam pendentes, e linha pendente É trabalho (a passada do card 777
          // abriria o escritor de novo, que não é o que este caso prova).
          if (a.papel === 'conferente')
            return {
              resultado: conferenteDasDirigidas(a, () => ({}), [
                {
                  arquivo: 'docs/.IA/verdade/api.md',
                  trecho: 'x',
                  veredito: 'confere',
                  porque: 'ok'
                }
              ]),
              custoUsd: 0
            }
          lotes++
          // Um item chega no meio da passada: o corredor tem de pegá-lo na volta, sem outra trava.
          if (!enfileirouNoMeio) {
            enfileirouNoMeio = true
            P.enfileirar({ home: c.home, apelido: APELIDO, card: '777', agora: AGORA })
          }
          return { resultado: ESCRITOR_QUE_ATUALIZA(a), custoUsd: 0 }
        }
      })
      assert(r.ok && r.passadas === 2 && r.itens === 3, JSON.stringify(r))
      assert(
        P.lerFila(c.home, APELIDO).length === 0 && !existsSync(join(c.doc, '.trava')),
        'sobrou fila ou trava'
      )
      assert(lotes === 1, `escritor ${lotes}x`)
      assert(r.resumos[0].repositorios.join() === 'Repo:documentado', JSON.stringify(r.resumos))
      assert(
        readdirSync(join(c.doc, 'passadas')).length === 1 ||
          readdirSync(join(c.doc, 'passadas')).length === 2,
        'resumos em passadas/'
      )
      // O item de uma passada que falhou também sai da fila (o resumo diz o que houve).
      P.enfileirar({
        home: c.home,
        apelido: APELIDO,
        slug: SLUG,
        origem: 'atividade',
        agora: () => new Date('2026-12-21T13:00:00.000Z')
      })
      const r2 = await P.rodarCorredor({
        home: c.home,
        apelido: APELIDO,
        agora: () => new Date('2026-12-21T13:00:01.000Z'),
        decisoes: registroDe(),
        rodarSessao: async () => {
          throw new Error('x')
        }
      })
      assert(r2.passadas === 1 && P.lerFila(c.home, APELIDO).length === 0, JSON.stringify(r2))
      // Fila vazia: nada a fazer e a trava fica livre.
      const r3 = await P.rodarCorredor({ home: c.home, apelido: APELIDO, agora: AGORA })
      assert(r3.ok && r3.passadas === 0 && !existsSync(join(c.doc, '.trava')), JSON.stringify(r3))
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(21) disparo da ponte: o ouvinte enfileira só no concluir_atividade ok; na instância e com a chave desligada não há ouvinte; documentador inerte com a chave ligada',
  () => {
    const chamadas = []
    const ouvinte = criarOuvinteDaPassada((d) => chamadas.push(d), '/home/x', 'proj')
    ouvinte({ event: 'ferramenta-resultado', nome: 'mcp__arquiteta__concluir_atividade', ok: true })
    assert(chamadas.length === 0, 'sem o slug do evento `atividade` não há o que enfileirar')
    ouvinte({ event: 'atividade', resumo: { slug: SLUG } })
    ouvinte({ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__concluir_atividade' })
    ouvinte({
      event: 'ferramenta-resultado',
      nome: 'mcp__arquiteta__concluir_atividade',
      ok: false
    })
    ouvinte({ event: 'ferramenta-resultado', nome: 'mcp__arquiteta__marcar_fase', ok: true })
    assert(chamadas.length === 0, `disparou à toa: ${JSON.stringify(chamadas)}`)
    ouvinte({ event: 'ferramenta-resultado', nome: 'mcp__arquiteta__concluir_atividade', ok: true })
    assert(
      chamadas.length === 1 &&
        chamadas[0].slug === SLUG &&
        chamadas[0].apelido === 'proj' &&
        chamadas[0].home === '/home/x',
      JSON.stringify(chamadas)
    )
    criarOuvinteDaPassada(
      () => {
        throw new Error('x')
      },
      '/h',
      'p'
    )({ event: 'atividade', resumo: { slug: SLUG } })
    const base = { home: '/h', apelido: 'proj', disparar: () => {} }
    assert(
      ouvinteDaPassadaSeLigada({
        ...base,
        passadaLigada: true,
        executor: false,
        semFundo: false
      }) !== null,
      'ligada na VPS devia ter ouvinte'
    )
    assert(
      ouvinteDaPassadaSeLigada({
        ...base,
        passadaLigada: false,
        executor: false,
        semFundo: false
      }) === null,
      'desligada'
    )
    assert(
      ouvinteDaPassadaSeLigada({
        ...base,
        passadaLigada: true,
        executor: true,
        semFundo: false
      }) === null,
      'dentro da instância não dispara'
    )
    assert(
      ouvinteDaPassadaSeLigada({
        ...base,
        passadaLigada: true,
        executor: false,
        semFundo: true
      }) === null,
      'sem fundo'
    )
    const real = { aoConcluir: () => 'real', fechar: async () => {} }
    const criar = () => real
    assert(
      escolherDocumentador({ modo: 'x', semFundo: false, passadaLigada: false, criar }) === real,
      'desligada: o documentador de fundo de sempre'
    )
    const inerte = escolherDocumentador({ modo: 'x', semFundo: false, passadaLigada: true, criar })
    assert(inerte !== real && inerte.aoConcluir() === undefined, 'ligada: devia ser o inerte')
    assert(
      escolherDocumentador({ modo: 'consulta', semFundo: false, passadaLigada: true, criar }) ===
        null &&
        escolherDocumentador({ injetado: null, modo: 'x', passadaLigada: true, criar }) === null,
      'consulta e injetado vencem'
    )
  }
)

await verificar(
  '(22) `enfileirarEDispararPassada`: enfileira e solta o corredor (detached, stdio ignore, unref); teste e slug torto não disparam',
  () => {
    const c = montar()
    try {
      const feitos = []
      const spawnFn = (cmd, args, opts) => {
        feitos.push({ cmd, args, opts })
        return { pid: 4242, unref: () => feitos.push('unref') }
      }
      const r = P.enfileirarEDispararPassada({
        home: c.home,
        apelido: APELIDO,
        slug: SLUG,
        agora: AGORA,
        spawnFn
      })
      assert(r.ok && r.enfileirado && r.disparou, JSON.stringify(r))
      const f = feitos[0]
      assert(
        f.cmd === process.execPath &&
          f.args[0].endsWith('passada-de-documentacao.mjs') &&
          f.args.slice(1).join(' ') === `rodar --projeto ${APELIDO} --home ${c.home}`,
        JSON.stringify(f)
      )
      assert(
        f.opts.detached === true && f.opts.stdio === 'ignore' && feitos.includes('unref'),
        JSON.stringify(f.opts)
      )
      assert(P.lerFila(c.home, APELIDO).length === 1, 'não enfileirou')
      const torto = P.enfileirarEDispararPassada({
        home: c.home,
        apelido: APELIDO,
        slug: '../x',
        spawnFn
      })
      assert(!torto.ok && !torto.disparou && feitos.length === 2, 'slug torto disparou')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(23) pós-fechamento: com a chave ligada enfileira e dispara UMA vez (marca na pasta); desligada, teste e segunda rodada não fazem nada',
  async () => {
    const c = montar()
    try {
      const disparos = []
      const dispararPassada = (a) => {
        disparos.push(a)
        return P.enfileirar({
          home: a.home,
          apelido: a.apelido,
          slug: a.slug,
          origem: 'atividade',
          agora: a.agora
        })
      }
      const desligado = await posFechamento({ raiz: c.home, slug: SLUG, dispararPassada })
      assert(
        desligado.ok && disparos.length === 0 && !desligado.passada,
        'chave desligada disparou'
      )
      process.env.MIKOSHI_DOCUMENTACAO_POR_PASSADA = APELIDO
      try {
        const a = await posFechamento({ raiz: c.home, slug: SLUG, dispararPassada })
        assert(a.ok && disparos.length === 1 && a.passada.enfileirada === true, JSON.stringify(a))
        assert(
          disparos[0].apelido === APELIDO && disparos[0].slug === SLUG,
          JSON.stringify(disparos[0])
        )
        assert(
          existsSync(join(c.pasta, 'observacoes', 'passada-enfileirada.json')) &&
            P.lerFila(c.home, APELIDO).length === 1,
          'sem a marca ou sem fila'
        )
        const b = await posFechamento({ raiz: c.home, slug: SLUG, dispararPassada })
        assert(b.ok && disparos.length === 1, 'a segunda rodada disparou de novo')
        // Rodada de teste: nada.
        const t = montar({ teste: true })
        try {
          const x = await posFechamento({ raiz: t.home, slug: SLUG, dispararPassada })
          assert(x.ok && disparos.length === 1, 'rodada de teste disparou')
        } finally {
          t.limpar()
        }
        // Falha ao enfileirar: vira erro do pós-fechamento e NÃO deixa a marca (a próxima rodada tenta de novo).
        rmSync(join(c.pasta, 'observacoes', 'passada-enfileirada.json'))
        const f = await posFechamento({
          raiz: c.home,
          slug: SLUG,
          dispararPassada: () => ({ ok: false, erro: 'disco cheio' })
        })
        assert(
          !f.ok &&
            /disco cheio/.test(f.erro) &&
            !existsSync(join(c.pasta, 'observacoes', 'passada-enfileirada.json')),
          JSON.stringify(f)
        )
      } finally {
        delete process.env.MIKOSHI_DOCUMENTACAO_POR_PASSADA
      }
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(24) CLI: importar não roda nada; `estado` e `enfileirar` imprimem UMA linha JSON; argumento torto sai com 2',
  () => {
    const importar2 = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `await import(${JSON.stringify(url('ponte/passada-de-documentacao.mjs'))}); await import(${JSON.stringify(url('ponte/documentacao-git.mjs'))}); console.log('importou')`
      ],
      { encoding: 'utf8' }
    )
    assert(
      importar2.status === 0 && importar2.stdout.trim() === 'importou',
      `importar fez algo: ${importar2.stdout} ${importar2.stderr}`
    )
    const c = montar()
    try {
      const cli = (...args) =>
        spawnSync(
          process.execPath,
          [join(process.cwd(), 'ponte/passada-de-documentacao.mjs'), ...args],
          { encoding: 'utf8' }
        )
      const e = cli('enfileirar', '--projeto', APELIDO, '--atividade', SLUG, '--home', c.home)
      assert(
        e.status === 0 &&
          JSON.parse(e.stdout).enfileirado === true &&
          e.stdout.trim().split('\n').length === 1,
        `${e.stdout}${e.stderr}`
      )
      const s = cli('estado', '--projeto', APELIDO, '--home', c.home)
      const estado = JSON.parse(s.stdout)
      assert(
        s.status === 0 &&
          estado.fila.length === 1 &&
          estado.chaveLigada === false &&
          estado.trava === null,
        s.stdout
      )
      assert(
        cli('estado').status === 2 &&
          cli('rodar', '--projeto').status === 2 &&
          cli('xyz', '--projeto', 'a').status === 2,
        'argumento torto devia sair com 2'
      )
      assert(statSync(c.doc).isDirectory(), 'sem a pasta da documentação')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(25) a chave por repositório: a ficha de uma subpasta direta liga o projeto',
  () => {
    const raiz = mkdtempSync(join(tmpdir(), 'passada-chave-repos-'))
    try {
      const projeto = join(raiz, 'projeto')
      const ficha = (pasta, prefixo, conteudo) => {
        mkdirSync(join(pasta, prefixo, 'environment'), { recursive: true })
        writeFileSync(join(pasta, prefixo, 'environment', 'ambientes.json'), conteudo, 'utf8')
      }
      const ligada = JSON.stringify({
        local: { devGrandeEmSonnet: true },
        homolog: { documentacaoPorPassada: true }
      })
      const desligada = JSON.stringify({ local: { devGrandeEmSonnet: true } })
      // Três repositórios: a chave só em um (o terceiro usa `.IA` sem `docs/`).
      ficha(join(projeto, 'Api'), 'docs/.IA', desligada)
      ficha(join(projeto, 'Web'), 'docs/.IA', desligada)
      ficha(join(projeto, 'Core'), '.IA', ligada)
      assert(
        P.documentacaoPorPassada(raiz, 'proj', projeto, {}) === true,
        'a ficha de um repositório devia ligar'
      )
      rmSync(join(projeto, 'Core'), { recursive: true, force: true })
      ficha(join(projeto, 'Web'), 'docs/.IA', ligada)
      assert(
        P.documentacaoPorPassada(raiz, 'proj', projeto, {}) === true,
        'a ficha do segundo repositório'
      )
      // Sem chave em lugar nenhum.
      ficha(join(projeto, 'Web'), 'docs/.IA', desligada)
      assert(
        P.documentacaoPorPassada(raiz, 'proj', projeto, {}) === false,
        'três repositórios sem chave'
      )
      // Pasta oculta e `node_modules` não são repositórios; mais fundo que uma subpasta direta também não.
      ficha(join(projeto, '.oculta'), 'docs/.IA', ligada)
      ficha(join(projeto, 'node_modules', 'pacote'), 'docs/.IA', ligada)
      ficha(join(projeto, 'node_modules'), 'docs/.IA', ligada)
      ficha(join(projeto, 'Api', 'fundo'), 'docs/.IA', ligada)
      assert(
        P.documentacaoPorPassada(raiz, 'proj', projeto, {}) === false,
        'oculta, node_modules e fundo não valem'
      )
      // Só na raiz do projeto.
      ficha(projeto, 'docs/.IA', ligada)
      assert(
        P.documentacaoPorPassada(raiz, 'proj', projeto, {}) === true,
        'a ficha da raiz continua valendo'
      )
      // Ficha ilegível num repositório não derruba a leitura dos outros.
      rmSync(join(projeto, 'docs'), { recursive: true, force: true })
      ficha(join(projeto, 'Api'), 'docs/.IA', '{quebrado')
      ficha(join(projeto, 'Core'), 'docs/.IA', ligada)
      assert(
        P.documentacaoPorPassada(raiz, 'proj', projeto, {}) === true,
        'uma ficha ruim não esconde as outras'
      )
    } finally {
      rmSync(raiz, { recursive: true, force: true })
    }
  }
)

await verificar(
  '(26) estadoDaDocumentacao: fila vazia, com itens (título), rodando, trava velha e erro de leitura',
  () => {
    const c = montar()
    try {
      const vazio = P.estadoDaDocumentacao(c.home, APELIDO, { agora: AGORA })
      assert(
        vazio.ligada === false &&
          vazio.emDia === true &&
          vazio.rodando === false &&
          Array.isArray(vazio.pendentes) &&
          !vazio.pendentes.length,
        JSON.stringify(vazio)
      )
      P.enfileirar({
        home: c.home,
        apelido: APELIDO,
        slug: SLUG,
        origem: 'atividade',
        agora: AGORA
      })
      P.enfileirar({ home: c.home, apelido: APELIDO, card: '4321', agora: AGORA })
      P.enfileirar({ home: c.home, apelido: APELIDO, origem: 'varredura', agora: AGORA })
      const cheio = P.estadoDaDocumentacao(c.home, APELIDO, { agora: AGORA })
      const ativ = cheio.pendentes.find((i) => i.origem === 'atividade')
      const card = cheio.pendentes.find((i) => i.origem === 'card')
      const vistoria = cheio.pendentes.find((i) => i.origem === 'varredura')
      assert(
        cheio.emDia === false && cheio.rodando === false && cheio.pendentes.length === 3,
        JSON.stringify(cheio)
      )
      assert(
        ativ.slug === SLUG &&
          ativ.titulo === 'Busca de peça' &&
          ativ.desde === AGORA().toISOString(),
        JSON.stringify(ativ)
      )
      assert(card.card === '4321' && !('slug' in card) && !('titulo' in card), JSON.stringify(card))
      assert(vistoria.slug.startsWith('varredura-') && vistoria.desde, JSON.stringify(vistoria))
      // Corredor vivo, fila vazia: não está em dia (a passada em curso ainda vai gravar).
      for (const i of P.lerFila(c.home, APELIDO)) rmSync(i.arquivo)
      const trava = P.pegarTrava({ home: c.home, apelido: APELIDO, agora: AGORA })
      const rodando = P.estadoDaDocumentacao(c.home, APELIDO, { agora: AGORA })
      assert(
        rodando.rodando === true && rodando.emDia === false && !rodando.pendentes.length,
        JSON.stringify(rodando)
      )
      // A trava com mais de 45 min é de um corredor morto: já não conta.
      const depois = () => new Date(AGORA().getTime() + 46 * 60_000)
      const velha = P.estadoDaDocumentacao(c.home, APELIDO, { agora: depois })
      assert(velha.rodando === false && velha.emDia === true, JSON.stringify(velha))
      trava.soltar()
      assert(P.estadoDaDocumentacao(c.home, APELIDO).emDia === true, 'solta, em dia')
      // Erro de leitura (home que nem é texto): o estado nunca lança e vale "em dia".
      const ruim = P.estadoDaDocumentacao(null, APELIDO)
      assert(
        ruim.emDia === true &&
          ruim.rodando === false &&
          !ruim.pendentes.length &&
          ruim.ligada === false,
        JSON.stringify(ruim)
      )
      // Item de fila ilegível não derruba a leitura.
      mkdirSync(join(c.doc, 'fila'), { recursive: true })
      writeFileSync(join(c.doc, 'fila', 'quebrado.json'), '{x', 'utf8')
      assert(
        P.estadoDaDocumentacao(c.home, APELIDO).pendentes.length === 0,
        'arquivo quebrado não é item'
      )
      // A chave ligada vem da variável.
      process.env.MIKOSHI_DOCUMENTACAO_POR_PASSADA = APELIDO
      try {
        assert(P.estadoDaDocumentacao(c.home, APELIDO).ligada === true, 'ligada pela variável')
      } finally {
        delete process.env.MIKOSHI_DOCUMENTACAO_POR_PASSADA
      }
    } finally {
      c.limpar()
    }
  }
)

/** Uma atividade da VPS em `<home>/atividades/<slug>` com o estado dado. */
function atividadeViva(home, slug, estado, apelido = APELIDO) {
  const pasta = join(home, 'atividades', slug)
  mkdirSync(pasta, { recursive: true })
  writeFileSync(
    join(pasta, 'atividade.json'),
    JSON.stringify({ slug, apelido, estado, titulo: slug }),
    'utf8'
  )
}
const recadoDe = (home, chave) => {
  const f = join(home, 'mikoshi-ponte', 'sessoes', `${chave}.recado.json`)
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null
}

await verificar(
  '(27) o aviso: entrega às vivas, não sobrescreve recado, ignora concluídas e registradas, não avisa em ensaio nem sem mudança',
  async () => {
    const c = montar()
    try {
      // Projeto COM executor: cada atividade tem a sua sessão (`at-<slug>`).
      mkdirSync(join(c.home, 'mikoshi-web'), { recursive: true })
      writeFileSync(
        join(c.home, 'mikoshi-web', 'projetos.json'),
        JSON.stringify([{ apelido: APELIDO, pasta: join(c.raiz, 'x'), executor: 'inc' }]),
        'utf8'
      )
      atividadeViva(c.home, 'proj-2026-12-21-a-viva', 'execucao')
      atividadeViva(c.home, 'proj-2026-12-21-b-spec', 'spec')
      atividadeViva(c.home, 'proj-2026-12-21-c-com-recado', 'plano')
      for (const [n, e] of [
        ['d-concluida', 'concluida'],
        ['e-cancelada', 'cancelada'],
        ['f-registrada', 'registrada'],
        ['g-recebida', 'recebida']
      ])
        atividadeViva(c.home, `proj-2026-12-21-${n}`, e)
      atividadeViva(c.home, 'outro-2026-12-21-h-de-outro-projeto', 'execucao', 'outro')
      // O recado do dono, ainda não lido, jamais é trocado.
      const sessoes = join(c.home, 'mikoshi-ponte', 'sessoes')
      mkdirSync(sessoes, { recursive: true })
      const doJean = JSON.stringify({ texto: 'Jean: pare de mexer na rota', autor: 'jean' })
      writeFileSync(join(sessoes, 'at-proj-2026-12-21-c-com-recado.recado.json'), doJean, 'utf8')

      // Ensaio: não avisa ninguém.
      const dir = mkdtempSync(join(tmpdir(), 'passada-ensaio-'))
      try {
        await rodar(c, {
          escritor: ESCRITOR_QUE_ATUALIZA,
          conferente: () => confere('docs/.IA/verdade/api.md'),
          ensaio: { pasta: dir }
        })
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
      assert(readdirSync(sessoes).length === 1, `o ensaio avisou: ${readdirSync(sessoes)}`)

      // Passada real que publica uma página.
      const novo = empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD~1']))
      assert(novo, 'sem commit novo')
      const { resumo } = await rodar(c, {
        escritor: ESCRITOR_QUE_ATUALIZA,
        conferente: () => confere('docs/.IA/verdade/api.md')
      })
      assert(resumo.ok && resumo.repositorios[0].commit, JSON.stringify(resumo))
      const a = recadoDe(c.home, 'at-proj-2026-12-21-a-viva')
      const b = recadoDe(c.home, 'at-proj-2026-12-21-b-spec')
      assert(a && b, 'as duas vivas sem recado')
      assert(
        JSON.stringify(Object.keys(a).sort()) === '["autor","texto"]' && a.autor === 'plataforma',
        JSON.stringify(a)
      )
      assert(
        a.texto ===
          'A documentação do projeto foi atualizada agora. Páginas que mudaram: Repo: docs/.IA/verdade/api.md. Se a sua atividade se apoia em alguma delas, releia antes de seguir.',
        a.texto
      )
      assert(
        readFileSync(join(sessoes, 'at-proj-2026-12-21-c-com-recado.recado.json'), 'utf8') ===
          doJean,
        'sobrescreveu o recado do dono'
      )
      for (const quieta of ['d-concluida', 'e-cancelada', 'f-registrada', 'g-recebida'])
        assert(!recadoDe(c.home, `at-proj-2026-12-21-${quieta}`), `avisou ${quieta}`)
      assert(!recadoDe(c.home, 'at-outro-2026-12-21-h-de-outro-projeto'), 'avisou outro projeto')
      assert(!readdirSync(sessoes).some((n) => n.endsWith('.tmp')), 'sobrou temporário')
      const av = resumo.avisoAAtividades
      assert(
        JSON.stringify(av.avisadas) ===
          JSON.stringify(['proj-2026-12-21-a-viva', 'proj-2026-12-21-b-spec']) &&
          av.naoEntregues.length === 1 &&
          av.naoEntregues[0].slug === 'proj-2026-12-21-c-com-recado' &&
          resumo.avisos.some((x) => x.includes('c-com-recado')),
        JSON.stringify(av)
      )
      const gravadoNoDisco = JSON.parse(
        readFileSync(join(c.doc, 'passadas', `${resumo.inicio}.json`), 'utf8')
      )
      assert(
        gravadoNoDisco.avisoAAtividades.avisadas.length === 2,
        'o resumo do disco não lista a quem avisou'
      )

      // Passada em que nada mudou na `.IA` (só a marca anda): ninguém é avisado.
      for (const n of readdirSync(sessoes)) rmSync(join(sessoes, n))
      empurrar(c.repo, { 'src/outra.ts': 'export const outraCoisa = 1\n' })
      const { resumo: r2 } = await rodar(c, {
        escritor: () =>
          `Nada.\n${bloco({ paginas: [], decisoes: [], conferidas: [{ arquivo: 'docs/.IA/verdade/api.md', resultado: 'confere' }], precisaDePessoa: [] })}`,
        conferente: () => confere()
      })
      assert(
        r2.repositorios[0].estado !== 'falhou' && !r2.repositorios[0].commit,
        JSON.stringify(r2.repositorios)
      )
      assert(
        !r2.avisoAAtividades && readdirSync(sessoes).length === 0,
        'avisou sem nada ter mudado'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(27b) o aviso: projeto sem executor tem UMA sessão e todas contam como avisadas; 12 páginas viram 10 e "e mais 2"',
  () => {
    const c = montar()
    try {
      atividadeViva(c.home, 'proj-2026-12-21-a', 'execucao')
      atividadeViva(c.home, 'proj-2026-12-21-b', 'qa')
      const paginas = Array.from({ length: 12 }, (_, i) => `Repo: docs/.IA/p${i + 1}.md`)
      const r = P.avisarAtividadesVivas({ home: c.home, apelido: APELIDO, paginas })
      assert(r.avisadas.length === 2 && !r.naoEntregues.length, JSON.stringify(r))
      const recado = recadoDe(c.home, `arq-${APELIDO}`)
      assert(
        recado.texto.includes('Repo: docs/.IA/p10.md') &&
          !recado.texto.includes('p11.md') &&
          recado.texto.includes('(e mais 2)'),
        recado.texto
      )
      // Segunda vez: o recado ainda não foi lido, então nada é sobrescrito e o resumo diz.
      const r2 = P.avisarAtividadesVivas({
        home: c.home,
        apelido: APELIDO,
        paginas: ['Repo: docs/.IA/novo.md']
      })
      assert(
        !r2.avisadas.length &&
          r2.naoEntregues.length === 2 &&
          recadoDe(c.home, `arq-${APELIDO}`).texto === recado.texto,
        JSON.stringify(r2)
      )
      assert(
        P.avisarAtividadesVivas({ home: join(c.raiz, 'nada'), apelido: APELIDO, paginas }).avisadas
          .length === 0,
        'sem atividades, ninguém'
      )
    } finally {
      c.limpar()
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// Conferência dirigida (22/12): a linha que cita código que mudou é conferida mesmo que o escritor não a tenha tocado.
// ---------------------------------------------------------------------------------------------------------------------

const ARQ_PHP = 'includes/classes/movimentofinalizado.class.php'
// Sintético: só os NOMES são os do caso real (21/12, Ctrl-e). O resto é inventado.
const PHP_V1 = `<?php
class MovimentoFinalizado {
    public function areaTributosProdutos($mostrarIbsCbs, $linhas) {
        $html = $this->layout->montar("produtos", array(
            "linhas"=>$linhas,
        ));
        return $html;
    }
}
`
const PHP_V2 = PHP_V1.replace(
  '"linhas"=>$linhas,\n',
  '"linhas"=>$linhas,\n            "mostrarIbsCbs"=>$mostrarIbsCbs,\n'
)
const PAG_IBS = 'docs/.IA/verdade/ibs-cbs-no-movimento.md'
const FRASE_FALSA =
  'Em `movimentofinalizado::areaTributosProdutos` o parâmetro `mostrarIbsCbs` existe mas não é repassado ao layout, então a linha ainda sai também em Produto, sem a coluna do IS.'
const FRASE_CERTA =
  'Em `movimentofinalizado::areaTributosProdutos` o parâmetro `mostrarIbsCbs` é repassado ao layout, então a linha sai também em Produto.'
/** A página do caso real: a frase falsa na linha 101 e o caminho do arquivo na 20. */
const paginaIbs = (linha101 = FRASE_FALSA) =>
  Array.from({ length: 130 }, (_, i) => {
    const n = i + 1
    if (n === 1) return 'Status: vigente'
    if (n === 3) return '# IBS e CBS no movimento'
    if (n === 20) return `A classe fica em \`${ARQ_PHP}\`.`
    if (n === 101) return linha101
    return n === 2 || n % 7 === 0 ? '' : `Contexto ${n} do movimento fiscal.`
  }).join('\n')

/** O cenário do caso real: o PHP sem o repasse na marca, com ele na ponta (commit de fora: a atividade só tocou `src/outra.ts`). */
function casoReal({ pagina = paginaIbs(), datas = null } = {}) {
  // `datas` ({ base, repasse }, ISO): só o `redirigir` olha a data dos commits (o `--desde`); os demais casos seguem no relógio de verdade.
  const c = datas ? comData(datas.base, () => montar()) : montar()
  writeFileSync(join(c.ia, 'verdade', 'ibs-cbs-no-movimento.md'), pagina, 'utf8')
  const empurra = (arquivos, mensagem) =>
    datas
      ? empurrarEm(mensagem === 'base' ? datas.base : datas.repasse, c.repo, arquivos, mensagem)
      : empurrar(c.repo, arquivos, mensagem)
  empurra({ [ARQ_PHP]: PHP_V1, 'src/outra.ts': 'export const algumaCoisa = 0\n' }, 'base')
  gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
  empurra({ [ARQ_PHP]: PHP_V2, 'src/outra.ts': 'export const algumaCoisa = 1\n' }, 'repasse')
  const cab = {
    slug: SLUG,
    titulo: 'Busca de peça',
    repositorios: [{ nome: 'Repo', pasta: c.repo.clone, base: 'develop' }],
    fases: [{ numero: 1, nome: 'x', repositorio: 'Repo', arquivosTocados: ['Repo/src/outra.ts'] }]
  }
  writeFileSync(
    join(c.pasta, 'observacoes', 'para-documentar.md'),
    `## Notas da Arquiteta\n\n\n\`\`\`json\n${JSON.stringify(cab)}\n\`\`\`\n`,
    'utf8'
  )
  return c
}
/** Muda uma linha da página (no cwd do escritor) e devolve o JSON do escritor, declarando a página conferida. */
const escritorQueMexe = (a, { n, de, para, pagina = PAG_IBS }) => {
  const arq = join(a.cwd, pagina)
  const linhas = readFileSync(arq, 'utf8').split('\n')
  linhas[n - 1] = linhas[n - 1].replace(de, para)
  writeFileSync(arq, linhas.join('\n'), 'utf8')
  return bloco({
    paginas: [{ arquivo: pagina, oQueMudou: 'ajuste', porQue: 'teste', origem: '' }],
    decisoes: [],
    conferidas: [{ arquivo: pagina, resultado: 'confere' }],
    precisaDePessoa: [],
    naoDocumentei: ''
  })
}
const escritorQueNaoMexe = () =>
  bloco({ paginas: [], decisoes: [], conferidas: [], precisaDePessoa: [], naoDocumentei: '' })
const veredicto = (d) =>
  d.linha === 101
    ? {
        veredito: 'nao-confere',
        prova: `${ARQ_PHP}:5`,
        porque: 'o código passa mostrarIbsCbs ao layout'
      }
    : {}
const lerPendentes = (c) => {
  try {
    return JSON.parse(readFileSync(join(c.doc, 'dirigidas-pendentes.json'), 'utf8'))
  } catch {
    return {}
  }
}

await verificar('(40) identificadoresAlterados: só token com forma de identificador', () => {
  const diff = [
    `diff --git a/${ARQ_PHP} b/${ARQ_PHP}`,
    '--- a/x',
    '+++ b/x',
    '+            "mostrarIbsCbs"=>$mostrarIbsCbs,',
    '-    $nfe_item = produto + calcula(1) + ValorTotal + __construct;',
    '+    return static::default($ab_c, $curto, $parametroOpcional);',
    ' contexto nenhum_nome ignorado',
    'diff --git a/src/b.ts b/src/b.ts',
    '+const maiusculaDepois = outraCoisa'
  ].join('\n')
  const m = P.identificadoresAlterados(diff)
  const a = [...(m.get(ARQ_PHP) ?? [])].sort()
  assert(
    a.join() === 'ValorTotal,mostrarIbsCbs,nfe_item,parametroOpcional',
    `forma de identificador: ${a.join()}`
  )
  assert(
    !a.includes('produto') &&
      !a.includes('calcula') &&
      !a.includes('nenhum_nome') &&
      !a.includes('ab_c'),
    'palavra comum, forma curta e linha de contexto não contam'
  )
  assert(
    [...(m.get('src/b.ts') ?? [])].join() === 'maiusculaDepois,outraCoisa' ||
      [...(m.get('src/b.ts') ?? [])].join() === 'maiusculaDepois',
    JSON.stringify([...(m.get('src/b.ts') ?? [])])
  )
  assert(P.identificadoresAlterados('').size === 0, 'diff vazio')
})

await verificar(
  '(41) linhasDirigidas: pesos, ordem, ids, teto e sobraram, pendente que sumiu, sem duplicar',
  () => {
    const diff = [
      'diff --git a/src/rota.ts b/src/rota.ts',
      '+export function buscarPecaPorCodigo(codigo, filial) {',
      '+  return filial_atual',
      `diff --git a/${ARQ_PHP} b/${ARQ_PHP}`,
      '+            "mostrarIbsCbs"=>$mostrarIbsCbs,'
    ].join('\n')
    const paginas = {
      'docs/.IA/b.md': [
        'sem citação',
        'A rota `src/rota.ts` existe.',
        '',
        'Chama buscarPecaPorCodigo.',
        'Usa filial_atual e mostrarIbsCbs.'
      ].join('\n'),
      'docs/.IA/a.md':
        'produto calcula tudo\nO valor mostrarIbsCbs não vai.\nSó o rota.ts solto não conta (menos de 8 letras).'
    }
    const r = P.linhasDirigidas({
      paginas,
      diff,
      arquivosDeFora: [ARQ_PHP]
    })
    const texto = (d) => `${d.pagina}:${d.linha}:${d.citacoes[0].tipo}:${d.peso}:${d.deFora}`
    const ordem = r.enviadas.map(texto)
    // Peso 4 (identificador de fora = 3 + 1; definição = 4), por página e linha; o caminho (2) por último.
    assert(
      ordem.join('|') ===
        'docs/.IA/a.md:2:identificador:4:true|docs/.IA/b.md:4:definicao:4:false|docs/.IA/b.md:5:identificador:4:true|docs/.IA/b.md:2:caminho:2:false',
      ordem.join('|')
    )
    assert(
      r.enviadas.map((d) => d.id).join() === 'd1,d2,d3,d4' && r.sobraram.length === 0,
      'ids na ordem'
    )
    // A linha 5 de b.md cita DUAS coisas (`filial_atual`, de src/rota.ts, e `mostrarIbsCbs`, de fora): vale a maior e ela é de fora.
    const l5 = r.enviadas.find((d) => d.pagina === 'docs/.IA/b.md' && d.linha === 5)
    assert(l5.citacoes.length >= 2 && l5.deFora === true, JSON.stringify(l5))
    // Teto: 2 enviadas, o resto em `sobraram`.
    const t = P.linhasDirigidas({ paginas, diff, arquivosDeFora: [ARQ_PHP], teto: 2 })
    assert(
      t.enviadas.length === 2 && t.sobraram.length === 2 && t.enviadas[1].id === 'd2',
      JSON.stringify(t)
    )
    // Pendente: pesa 10 (vai à frente), entra se o texto ainda existe e não duplica a mesma (página, texto).
    const pend = [
      {
        pagina: 'docs/.IA/b.md',
        texto: 'Chama buscarPecaPorCodigo.',
        nome: 'x',
        arquivo: 'y',
        deFora: false,
        desde: 'ontem'
      },
      {
        pagina: 'docs/.IA/b.md',
        texto: 'Linha que sumiu da página.',
        nome: 'x',
        arquivo: 'y',
        deFora: false,
        desde: 'ontem'
      },
      {
        pagina: 'docs/.IA/b.md',
        texto: 'sem citação',
        nome: 'nada',
        arquivo: 'src/z.ts',
        tipo: 'identificador',
        deFora: true,
        desde: 'anteontem'
      },
      {
        pagina: 'docs/.IA/nao-existe.md',
        texto: 'x',
        nome: 'x',
        arquivo: 'y',
        deFora: false,
        desde: 'ontem'
      }
    ]
    const q = P.linhasDirigidas({ paginas, diff, arquivosDeFora: [ARQ_PHP], pendentes: pend })
    const dup = q.enviadas.filter((d) => d.pagina === 'docs/.IA/b.md' && d.linha === 4)
    assert(dup.length === 1 && dup[0].pendente && dup[0].peso === 10, JSON.stringify(dup))
    assert(
      !q.enviadas.some((d) => d.texto === 'Linha que sumiu da página.') &&
        !q.enviadas.some((d) => d.pagina === 'docs/.IA/nao-existe.md'),
      'a pendente que sumiu da página não volta'
    )
    const so = q.enviadas.find((d) => d.texto === 'sem citação')
    assert(
      so && so.pendente && so.linha === 1 && so.deFora === true && so.desde === 'anteontem',
      JSON.stringify(so)
    )
    assert(
      q.enviadas[0].peso === 10 && q.enviadas[1].peso === 10 && q.enviadas.length === 5,
      q.enviadas.map(texto).join('|')
    )
  }
)

await verificar('(42) trechoDoDiffDe: o pedaço de um arquivo, cortado no teto com aviso', () => {
  const diff = `diff --git a/src/a.ts b/src/a.ts\n+um\n+dois\ndiff --git a/src/b.ts b/src/b.ts\n+${'x'.repeat(100)}\n`
  const a = P.trechoDoDiffDe(diff, 'src/a.ts')
  assert(a.startsWith('diff --git a/src/a.ts') && a.includes('+dois') && !a.includes('src/b.ts'), a)
  const b = P.trechoDoDiffDe(diff, 'src/b.ts', { teto: 60 })
  assert(b.includes('cortado em 60 caracteres') && b.length < 200 && b.includes('src/b.ts'), b)
  assert(P.trechoDoDiffDe(diff, 'src/nao.ts') === '', 'arquivo fora do diff')
})

await verificar(
  '(43) o papel e o pedido do conferente: a regra das dirigidas, o formato e a seção (sem "por amostragem")',
  () => {
    const papel = P.PAPEL_DO_CONFERENTE('Repo', 'docs/.IA')
    assert(
      /8\. Linhas DIRIGIDAS/.test(papel) &&
        /"dirigidas": \[\{ "id", "veredito": "confere" \| "nao-confere", "prova", "porque" \}\]/.test(
          papel
        ) &&
        /OUTRA EQUIPE" quer dizer commit de fora/.test(papel) &&
        /Aqui não existe `nao-da-para-conferir`/.test(papel),
      papel.slice(0, 600)
    )
    const base = {
      repositorio: 'Repo',
      clone: '/x',
      prefixoIA: 'docs/.IA',
      diffDaDocumentacao: '',
      decisoes: [],
      rodada: 1
    }
    const d = {
      id: 'd1',
      pagina: PAG_IBS,
      linha: 101,
      texto: FRASE_FALSA,
      citacoes: [{ tipo: 'identificador', nome: 'mostrarIbsCbs', arquivo: ARQ_PHP, deFora: true }],
      deFora: true,
      pendente: true
    }
    const com = P.promptDoConferente({
      ...base,
      dirigidas: [d],
      trechosDoCodigo: [{ arquivo: ARQ_PHP, trecho: 'diff --git a/x b/x\n+linha' }]
    })
    assert(
      com.includes(
        '## Linhas que citam código que MUDOU nesta passada (confira TODAS, alteradas ou não)'
      ) &&
        com.includes(
          `- [d1] \`${PAG_IBS}\`:101 — cita \`mostrarIbsCbs\` (identificador, em \`${ARQ_PHP}\`) — OUTRA EQUIPE mudou este arquivo: a frase pode ter ficado velha — ficou sem veredito numa passada anterior\n  > ${FRASE_FALSA}`
        ) &&
        com.includes('### O que mudou no código') &&
        com.includes('+linha'),
      com
    )
    assert(!/amostragem/.test(com), 'a amostragem saiu')
    assert(
      !P.promptDoConferente({ ...base, dirigidas: [], trechosDoCodigo: [] }).includes(
        'Linhas que citam'
      ),
      'sem dirigidas, sem a seção'
    )
    // O orçamento de 40 KB: o que não cabe diz quantos ficaram de fora.
    const muitas = Array.from({ length: 20 }, (_, i) => ({
      arquivo: `src/arq${i}.ts`,
      trecho: `diff --git a/src/arq${i}.ts b/src/arq${i}.ts\n${'+x'.repeat(1500)}`
    }))
    const grande = P.promptDoConferente({ ...base, dirigidas: [d], trechosDoCodigo: muitas })
    assert(
      /\[\.\.\. \d+ arquivo\(s\) sem trecho aqui: o orçamento de 40 KB acabou/.test(grande),
      grande.slice(-300)
    )
  }
)

await verificar(
  '(44) o CASO REAL de 21/12: a frase velha da linha 101, de uma página que o escritor tocou em outro ponto, é conferida e corrigida',
  async () => {
    const c = casoReal()
    try {
      const prompts = { conferente: [], correcao: null }
      const { resumo, chamadas } = await rodar(c, {
        escritor: (a, n) => {
          if (n === 1)
            return escritorQueMexe(a, { n: 50, de: 'Contexto 50', para: 'Contexto revisado 50' })
          prompts.correcao = a.prompt
          return escritorQueMexe(a, { n: 101, de: FRASE_FALSA, para: FRASE_CERTA })
        },
        conferente: (a, n) => {
          prompts.conferente.push(a.prompt)
          return n === 1 ? conferenteDasDirigidas(a, veredicto) : confere(PAG_IBS)
        }
      })
      assert(
        chamadas.map((x) => x.papel).join() === 'escritor,conferente,escritor,conferente',
        chamadas.map((x) => x.papel).join()
      )
      const p1 = prompts.conferente[0]
      assert(
        p1.includes(
          `\`${PAG_IBS}\`:101 — cita \`mostrarIbsCbs\` (identificador, em \`${ARQ_PHP}\`)`
        ) &&
          p1.includes('OUTRA EQUIPE mudou este arquivo') &&
          p1.includes(`  > ${FRASE_FALSA}`) &&
          p1.includes('### O que mudou no código') &&
          p1.includes('+            "mostrarIbsCbs"=>$mostrarIbsCbs,') &&
          !/amostragem/.test(p1),
        p1.slice(p1.indexOf('## Linhas'), p1.indexOf('## Linhas') + 1500)
      )
      // A linha 20 (caminho do arquivo) também é dirigida, e a 101 vem antes dela (identificador de fora pesa mais).
      assert(
        p1.indexOf(':101 —') > 0 && p1.indexOf(':101 —') < p1.indexOf(':20 —'),
        'a 101 devia vir antes da 20'
      )
      assert(
        !prompts.conferente[1].includes('## Linhas que citam'),
        'a rodada 2 não leva a seção das dirigidas'
      )
      assert(
        prompts.correcao.includes(
          `${PAG_IBS}, linha 101: "${FRASE_FALSA}" cita código que mudou nesta passada (mostrarIbsCbs, em ${ARQ_PHP}, por commit de outra equipe) e não confere mais (o código passa mostrarIbsCbs ao layout; prova: ${ARQ_PHP}:5). Corrija a frase pelo código de hoje ou apague-a, mesmo que você não a tenha alterado.`
        ),
        prompts.correcao.slice(0, 800)
      )
      const r = resumo.repositorios[0]
      assert(resumo.ok && r.commit && r.estado === 'documentado', JSON.stringify(r))
      assert(
        !readFileSync(join(c.ia, 'verdade/ibs-cbs-no-movimento.md'), 'utf8').includes(
          'não é repassado'
        ),
        'a frase falsa continua na base'
      )
      assert(
        r.dirigidas.naoConfere === 1 &&
          r.dirigidas.confere === r.dirigidas.enviadas - 1 &&
          r.dirigidas.semVeredito === 0 &&
          r.dirigidas.deFora >= 1 &&
          resumo.dirigidas.naoConfere === 1,
        JSON.stringify([r.dirigidas, resumo.dirigidas])
      )
      const rep = resumo.reprovacoesDoConferente.filter((x) => x.dirigida)
      assert(
        rep.length === 1 && rep[0].situacao === 'corrigida' && rep[0].arquivo === PAG_IBS,
        JSON.stringify(resumo.reprovacoesDoConferente)
      )
      assert(!lerPendentes(c).Repo, `nada pendente: ${JSON.stringify(lerPendentes(c))}`)
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(45) a dirigida que o escritor não corrige vai a precisaDePessoa (página não tocada, ou tocada em outro ponto) e não some',
  async () => {
    // (a) A página das dirigidas não foi tocada; outra página (api.md) entra em questão e é corrigida: a linha 101 não pode sumir.
    const c = casoReal()
    try {
      const { resumo, chamadas } = await rodar(c, {
        escritor: (a, n) =>
          n === 1
            ? escritorQueMexe(a, {
                n: 5,
                de: 'buscarPecaPorCodigo',
                para: 'buscarPecaPorCodigo (alterada)',
                pagina: 'docs/.IA/verdade/api.md'
              })
            : escritorQueMexe(a, {
                n: 5,
                de: ' (alterada)',
                para: ' corrigida',
                pagina: 'docs/.IA/verdade/api.md'
              }),
        conferente: (a, n) =>
          n === 1
            ? conferenteDasDirigidas(a, veredicto, [
                {
                  arquivo: 'docs/.IA/verdade/api.md',
                  trecho: 'alterada',
                  veredito: 'nao-confere',
                  porque: 'o código não diz isso'
                }
              ])
            : confere('docs/.IA/verdade/api.md')
      })
      assert(
        chamadas.map((x) => x.papel).join() === 'escritor,conferente,escritor,conferente',
        chamadas.map((x) => x.papel).join()
      )
      const r = resumo.repositorios[0]
      assert(
        r.estado === 'precisa-de-pessoa' &&
          resumo.precisaDePessoa.some(
            (x) => x.includes('linha 101') && x.includes('mostrarIbsCbs')
          ),
        JSON.stringify([r.estado, resumo.precisaDePessoa])
      )
      const dd = resumo.reprovacoesDoConferente.find((x) => x.dirigida)
      assert(dd?.situacao === 'foi-para-pessoa', JSON.stringify(resumo.reprovacoesDoConferente))
      assert(
        resumo.reprovacoesDoConferente.find((x) => !x.dirigida)?.situacao === 'corrigida',
        'a outra reprovação foi corrigida de verdade'
      )
    } finally {
      c.limpar()
    }
    // (b) A página foi mexida em outro ponto, na passada e na correção, mas a frase falsa ficou: também vai a pessoa.
    const d = casoReal()
    try {
      const { resumo } = await rodar(d, {
        escritor: (a, n) =>
          escritorQueMexe(
            a,
            n === 1
              ? { n: 50, de: 'Contexto 50', para: 'Contexto A 50' }
              : { n: 60, de: 'Contexto 60', para: 'Contexto B 60' }
          ),
        conferente: (a, n) => (n === 1 ? conferenteDasDirigidas(a, veredicto) : confere(PAG_IBS))
      })
      assert(
        resumo.repositorios[0].estado === 'precisa-de-pessoa' &&
          resumo.precisaDePessoa.some((x) => x.includes('linha 101')) &&
          resumo.reprovacoesDoConferente.find((x) => x.dirigida)?.situacao === 'foi-para-pessoa',
        JSON.stringify([resumo.precisaDePessoa, resumo.reprovacoesDoConferente])
      )
    } finally {
      d.limpar()
    }
  }
)

await verificar(
  '(46) sem veredito (id omitido ou "confere" sem prova): grava em dirigidas-pendentes.json, aparece na saúde e volta marcada na passada seguinte; passada só com dirigidas ainda chama o conferente',
  async () => {
    const c = casoReal()
    try {
      const { resumo, chamadas } = await rodar(c, {
        // O escritor não muda nada e não há decisão: sobra só a conferência dirigida.
        escritor: () => escritorQueNaoMexe(),
        conferente: (a) =>
          conferenteDasDirigidas(a, (d) =>
            d.linha === 101 ? { veredito: 'omitir' } : d.linha === 20 ? { prova: '' } : {}
          )
      })
      assert(
        chamadas.map((x) => x.papel).join() === 'escritor,conferente',
        `o conferente devia rodar só com dirigidas: ${chamadas.map((x) => x.papel)}`
      )
      const r = resumo.repositorios[0]
      assert(
        resumo.ok &&
          r.dirigidas.semVeredito === 2 &&
          r.dirigidas.naoConfere === 0 &&
          r.dirigidas.enviadas === 2 &&
          !r.commit,
        JSON.stringify([resumo.falhas, r.dirigidas])
      )
      const pend = lerPendentes(c).Repo
      assert(
        pend?.length === 2 &&
          pend.every((x) => x.pagina === PAG_IBS && x.desde === '2026-12-21T12:00:00.000Z') &&
          pend.some(
            (x) =>
              x.texto === FRASE_FALSA &&
              x.nome === 'mostrarIbsCbs' &&
              x.arquivo === ARQ_PHP &&
              x.deFora === true
          ),
        JSON.stringify(pend)
      )
      const saude = P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA })
      assert(
        saude.dirigidas.pendentes === 2 &&
          saude.dirigidas.porRepositorio.Repo === 2 &&
          saude.dirigidas.maisAntigaDesde === '2026-12-21T12:00:00.000Z' &&
          saude.dirigidas.ultimaPassada?.semVeredito === 2,
        JSON.stringify(saude.dirigidas)
      )
      // Passada seguinte: um commit qualquer; as duas voltam primeiro, marcadas, e agora recebem veredito: saem do arquivo.
      empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 2\n' }, 'outra')
      const prompts = []
      const r2 = await rodar(c, {
        escritor: () => escritorQueNaoMexe(),
        conferente: (a) => {
          prompts.push(a.prompt)
          return conferenteDasDirigidas(a)
        }
      })
      assert(
        prompts.length === 1 &&
          (prompts[0].match(/ficou sem veredito numa passada anterior/g) ?? []).length === 2 &&
          prompts[0].includes(`\`${PAG_IBS}\`:101`),
        prompts[0]?.slice(0, 1200)
      )
      assert(
        r2.resumo.repositorios[0].dirigidas.confere === 2 && !lerPendentes(c).Repo,
        JSON.stringify([r2.resumo.repositorios[0].dirigidas, lerPendentes(c)])
      )
      assert(
        P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA }).dirigidas.pendentes === 0,
        'a saúde devia zerar'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(47) acima do teto de 60: as que sobram vão para o arquivo, e a pendente antiga não enviada fica; ensaio não grava',
  async () => {
    const muitas = Array.from({ length: 70 }, (_, i) => `Item ${i + 1} usa mostrarIbsCbs.`).join(
      '\n'
    )
    const c = casoReal({ pagina: `Status: vigente\n\n${muitas}\n` })
    try {
      const { resumo } = await rodar(c, {
        escritor: () => escritorQueNaoMexe(),
        conferente: (a) => conferenteDasDirigidas(a)
      })
      const r = resumo.repositorios[0]
      assert(
        r.dirigidas.total === 70 &&
          r.dirigidas.enviadas === 60 &&
          r.dirigidas.sobraram === 10 &&
          r.dirigidas.confere === 60,
        JSON.stringify(r.dirigidas)
      )
      const pend = lerPendentes(c).Repo
      assert(
        pend?.length === 10 && pend[0].texto === 'Item 61 usa mostrarIbsCbs.',
        JSON.stringify(pend?.slice(0, 2))
      )
      // Passada seguinte: as 10 pendentes entram primeiro (peso 10) e saem do arquivo quando julgadas.
      empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 3\n' }, 'outra')
      const r2 = await rodar(c, {
        escritor: () => escritorQueNaoMexe(),
        conferente: (a) => conferenteDasDirigidas(a)
      })
      assert(
        r2.resumo.repositorios[0].dirigidas.enviadas === 10 &&
          r2.resumo.repositorios[0].dirigidas.sobraram === 0 &&
          !lerPendentes(c).Repo,
        JSON.stringify([r2.resumo.repositorios[0].dirigidas, lerPendentes(c)])
      )
    } finally {
      c.limpar()
    }
    // Em ensaio o que sobrou não é gravado.
    const d = casoReal({ pagina: `Status: vigente\n\n${muitas}\n` })
    try {
      const pasta = join(d.raiz, 'ensaio')
      mkdirSync(pasta, { recursive: true })
      await rodar(d, {
        ensaio: { pasta },
        escritor: () => escritorQueNaoMexe(),
        conferente: (a) => conferenteDasDirigidas(a, () => ({ veredito: 'omitir' }))
      })
      assert(!existsSync(join(d.doc, 'dirigidas-pendentes.json')), 'ensaio não grava as pendentes')
    } finally {
      d.limpar()
    }
  }
)

await verificar(
  '(48) palavra comum só conta entre crases; página com linha dirigida é afetada (commit só de fora não dá "sem trabalho"); a frase que a rodada 2 desfaz vai dita a uma pessoa',
  async () => {
    // (a) Nome sem forma de identificador (arquivo `faturamento.class.php`, função `fechamento`) é também palavra comum: a prosa não vira linha dirigida.
    const diff = [
      'diff --git a/app/faturamento.class.php b/app/faturamento.class.php',
      '+function fechamento($mes) {',
      `diff --git a/${ARQ_PHP} b/${ARQ_PHP}`,
      '+            "mostrarIbsCbs"=>$mostrarIbsCbs,'
    ].join('\n')
    const paginas = {
      'docs/.IA/a.md': [
        'O faturamento mensal passa pelo fechamento no dia 5.',
        'A classe `faturamento` chama `fechamento($mes)`.',
        'A tela usa `movimentofinalizado::areaTributosProdutos`.'
      ].join('\n')
    }
    const { enviadas } = P.linhasDirigidas({ paginas, diff })
    assert(
      !enviadas.some((d) => d.linha === 1),
      `a prosa virou dirigida: ${JSON.stringify(enviadas)}`
    )
    const l2 = enviadas.find((d) => d.linha === 2)
    assert(
      l2?.citacoes.some((c) => c.tipo === 'arquivo' && c.nome === 'faturamento') &&
        l2.citacoes.some((c) => c.tipo === 'definicao' && c.nome === 'fechamento'),
      JSON.stringify(l2)
    )
    // As duas extensões caem: `movimentofinalizado.class.php` é citado como `movimentofinalizado`.
    const l3 = enviadas.find((d) => d.linha === 3)
    assert(
      l3?.citacoes.some((c) => c.tipo === 'arquivo' && c.nome === 'movimentofinalizado'),
      JSON.stringify(l3)
    )

    // (b) A página que só cita o identificador de uma linha alterada entra nas afetadas; ADR não; a que já estava não repete.
    const textos = {
      'docs/.IA/verdade/x.md': 'O parâmetro `mostrarIbsCbs` não é repassado.',
      'docs/.IA/verdade/ja.md': 'Usa mostrarIbsCbs.',
      'docs/.IA/decisoes/2026-01-01-x.md': 'Cita mostrarIbsCbs.',
      'docs/.IA/verdade/decisoes/y.md': 'Cita mostrarIbsCbs.'
    }
    const ja = [{ arquivo: 'docs/.IA/verdade/ja.md', motivos: ['cita o card 1'] }]
    const juntas = P.juntarPaginasDirigidas(ja, { textos, prefixoIA: 'docs/.IA', diff })
    assert(
      juntas.map((x) => x.arquivo).join() === 'docs/.IA/verdade/ja.md,docs/.IA/verdade/x.md' &&
        juntas[0].motivos.join() === 'cita o card 1' &&
        /mostrarIbsCbs/.test(juntas[1].motivos[0]),
      JSON.stringify(juntas)
    )

    // (c) Commit SÓ de outra equipe que muda o corpo de uma função citada pela página (sem o caminho do arquivo): antes dava "sem trabalho".
    const c = montar()
    try {
      writeFileSync(
        join(c.ia, 'verdade', 'ibs-cbs-no-movimento.md'),
        ['Status: vigente', '', '# IBS e CBS no movimento', '', FRASE_FALSA, ''].join('\n'),
        'utf8'
      )
      empurrar(c.repo, { [ARQ_PHP]: PHP_V1 }, 'base')
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { [ARQ_PHP]: PHP_V2 }, 'repasse')
      mkdirSync(c.doc, { recursive: true })
      writeFileSync(
        join(c.doc, 'repositorios.json'),
        JSON.stringify({
          em: 'x',
          repositorios: [{ nome: 'Repo', pasta: c.repo.clone, base: 'develop' }]
        }),
        'utf8'
      )
      let pedido = ''
      const { resumo, chamadas } = await rodar(c, {
        itens: [{ slug: 'proj-sem-pasta', origem: 'atividade', em: '2026-12-21T12:00:00.000Z' }],
        escritor: () => escritorQueNaoMexe(),
        conferente: (a) => {
          pedido = a.prompt
          return conferenteDasDirigidas(a)
        }
      })
      const r = resumo.repositorios[0]
      assert(
        chamadas.map((x) => x.papel).join() === 'escritor,conferente' &&
          r.estado !== 'sem-trabalho',
        JSON.stringify([chamadas.map((x) => x.papel), r.estado, r.motivo])
      )
      assert(
        r.paginasAfetadas.includes(PAG_IBS) &&
          r.dirigidas.enviadas >= 1 &&
          r.dirigidas.deFora >= 1 &&
          pedido.includes('OUTRA EQUIPE mudou este arquivo'),
        JSON.stringify([r.paginasAfetadas, r.dirigidas])
      )
    } finally {
      c.limpar()
    }

    // (d) O escritor corrige a linha 101, a rodada 2 reprova a página e ela é desfeita: a frase falsa volta e tem de ir DITA a uma pessoa.
    const d = casoReal()
    try {
      const { resumo } = await rodar(d, {
        escritor: (a, n) =>
          n === 1
            ? escritorQueMexe(a, { n: 50, de: 'Contexto 50', para: 'Contexto A 50' })
            : escritorQueMexe(a, { n: 101, de: FRASE_FALSA, para: FRASE_CERTA }),
        conferente: (a, n) =>
          n === 1
            ? conferenteDasDirigidas(a, veredicto)
            : bloco({
                afirmacoes: [
                  { arquivo: PAG_IBS, trecho: 'x', veredito: 'nao-confere', porque: 'ainda errado' }
                ],
                decisoes: []
              })
      })
      assert(
        readFileSync(join(d.ia, 'verdade/ibs-cbs-no-movimento.md'), 'utf8').includes(
          'não é repassado'
        ),
        'a página devia ter sido desfeita'
      )
      assert(
        resumo.repositorios[0].estado === 'precisa-de-pessoa' &&
          resumo.precisaDePessoa.some((x) => x.includes('linha 101')),
        JSON.stringify(resumo.precisaDePessoa)
      )
    } finally {
      d.limpar()
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// A base andou (22/12): o temporizador de hora em hora e o item `base-andou`
// ---------------------------------------------------------------------------------------------------------------------
const CHAVE_LIGADA = { MIKOSHI_DOCUMENTACAO_POR_PASSADA: APELIDO }
/** O projeto conhecido da passada anterior (`repositorios.json`), como no caso (8): é de onde `baseAndou` e a passada tiram a lista. */
const conhecer = (c) => {
  mkdirSync(c.doc, { recursive: true })
  writeFileSync(
    join(c.doc, 'repositorios.json'),
    JSON.stringify({
      em: 'x',
      repositorios: c.repos.map((r) => ({ nome: r.nome, pasta: r.clone, base: r.base }))
    }),
    'utf8'
  )
}
const olhar = (c, extra = {}) =>
  P.baseAndou({
    home: c.home,
    apelido: APELIDO,
    agora: AGORA,
    env: CHAVE_LIGADA,
    tetos: { fetchEsperaMs: 0 },
    ...extra
  })

await verificar(
  '(49) baseAndou: nada andou não enfileira; andou sem fila enfileira UM `base-andou-<AAAAMMDDHHMM>`; o ensaio não grava item',
  () => {
    const c = montar()
    try {
      conhecer(c)
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      const parado = olhar(c)
      assert(
        parado.ok &&
          parado.andou.length === 0 &&
          parado.enfileirado === false &&
          /não andou/.test(parado.motivo) &&
          P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify(parado)
      )
      const marca = lerMarca(c).Repo.commit
      const novo = empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 1\n' })
      // Ensaio: vê que andou, diz o que faria e não grava.
      const ensaio = olhar(c, { enfileirarSe: false })
      assert(
        ensaio.andou.length === 1 && !ensaio.enfileirado && P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify(ensaio)
      )
      const r = olhar(c)
      assert(
        r.ok &&
          r.enfileirado === true &&
          r.andou.length === 1 &&
          r.andou[0].repositorio === 'Repo' &&
          r.andou[0].marca === marca &&
          r.andou[0].ponta === novo &&
          r.slug === 'base-andou-202612211200',
        JSON.stringify(r)
      )
      const fila = P.lerFila(c.home, APELIDO)
      assert(
        fila.length === 1 && fila[0].origem === 'base-andou' && fila[0].slug === r.slug,
        JSON.stringify(fila)
      )
      // O `enfileirar` direto aceita a origem e não pede slug, atividade nem card.
      const direto = P.enfileirar({
        home: c.home,
        apelido: APELIDO,
        origem: 'base-andou',
        agora: AGORA
      })
      assert(direto.ok && direto.slug === r.slug, JSON.stringify(direto))
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(49b) baseAndou: com item na fila ou com passada rodando (trava viva) não enfileira e diz o motivo',
  () => {
    const c = montar()
    try {
      conhecer(c)
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 1\n' })
      P.enfileirar({
        home: c.home,
        apelido: APELIDO,
        slug: SLUG,
        origem: 'atividade',
        agora: AGORA
      })
      const comFila = olhar(c)
      assert(
        comFila.andou.length === 1 &&
          !comFila.enfileirado &&
          /fila/.test(comFila.motivo) &&
          P.lerFila(c.home, APELIDO).length === 1,
        JSON.stringify(comFila)
      )
      for (const i of P.lerFila(c.home, APELIDO)) rmSync(i.arquivo)
      const trava = P.pegarTrava({ home: c.home, apelido: APELIDO, agora: AGORA })
      assert(trava.ok, 'a trava devia ser nossa')
      const comTrava = olhar(c)
      assert(
        comTrava.andou.length === 1 &&
          !comTrava.enfileirado &&
          /rodando/.test(comTrava.motivo) &&
          P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify(comTrava)
      )
      trava.soltar()
      assert(olhar(c).enfileirado === true, 'solta a trava, devia enfileirar')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(49c) baseAndou: repositório sem marca não entra em `andou`; projeto sem a chave não faz nada; fetch que falha vai para `falhas` sem lançar',
  () => {
    const c = montar()
    try {
      conhecer(c)
      empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 1\n' })
      const semMarca = olhar(c, { enfileirarSe: false })
      assert(
        semMarca.ok &&
          semMarca.andou.length === 0 &&
          semMarca.semMarca.includes('Repo') &&
          !semMarca.enfileirado &&
          P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify(semMarca)
      )
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD~1']))
      const desligada = olhar(c, { env: {} })
      assert(
        desligada.ok &&
          desligada.andou.length === 0 &&
          !desligada.enfileirado &&
          /não ligou/.test(desligada.motivo) &&
          P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify(desligada)
      )
      g(c.repo.clone, ['remote', 'set-url', 'origin', join(c.raiz, 'nao-existe.git')])
      const semRede = olhar(c)
      assert(
        semRede.ok &&
          semRede.falhas.length === 1 &&
          semRede.falhas[0].repositorio === 'Repo' &&
          /git fetch falhou/.test(semRede.falhas[0].motivo) &&
          !semRede.enfileirado,
        JSON.stringify(semRede)
      )
      // Sem marca e sem como pô-la (não há `origin/<base>`): é falha, não `semMarca`, e não se enfileira por ele.
      g(c.repo.clone, ['remote', 'set-url', 'origin', c.repo.remoto])
      rmSync(join(c.doc, 'marca.json'))
      conhecer({ ...c, repos: [{ ...c.repo, base: 'nao-existe' }] })
      const semBase = olhar(c)
      assert(
        semBase.ok &&
          semBase.semMarca.length === 0 &&
          /não existe origin/.test(semBase.falhas[0]?.motivo) &&
          !semBase.enfileirado &&
          P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify(semBase)
      )
      assert(
        P.baseAndou({ home: c.home, apelido: '../torto' }).ok === false,
        'apelido torto devia dar ok false'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(49d) item `base-andou` na passada: commit de fora sem página afetada dá "sem trabalho", a marca anda, nenhuma sessão — mesmo com uma pasta de mesmo nome que teria notas',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      const novo = empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 1\n' })
      conhecer(c)
      // Se a passada tratasse o item como atividade, acharia esta pasta, leria as notas e abriria o escritor.
      cpSync(c.pasta, join(c.home, 'backlog', 'base-andou-202612211200'), { recursive: true })
      const f = P.enfileirar({ home: c.home, apelido: APELIDO, origem: 'base-andou', agora: AGORA })
      assert(f.slug === 'base-andou-202612211200', JSON.stringify(f))
      const { resumo, chamadas } = await rodar(c, { itens: P.lerFila(c.home, APELIDO) })
      assert(chamadas.length === 0, 'abriu sessão')
      assert(
        resumo.repositorios[0].estado === 'sem-trabalho' &&
          /só commits de fora/.test(resumo.repositorios[0].motivo),
        JSON.stringify(resumo.repositorios[0])
      )
      assert(lerMarca(c).Repo.commit === novo, 'a marca não andou')
      assert(resumo.itens[0].origem === 'base-andou', JSON.stringify(resumo.itens))
      const estado = P.estadoDaDocumentacao(c.home, APELIDO, { agora: AGORA })
      assert(
        estado.pendentes[0].origem === 'base-andou' && !('titulo' in estado.pendentes[0]),
        JSON.stringify(estado.pendentes)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(49g) baseAndou sem marca: enfileira UM `base-andou` com o motivo "primeira marca"; trava viva, item que processa e ensaio não gravam; a passada só grava a marca, sem modelo, e depois nada se enfileira',
  async () => {
    const c = montar()
    try {
      conhecer(c)
      const fila = () => P.lerFila(c.home, APELIDO)
      const ensaio = olhar(c, { enfileirarSe: false })
      assert(
        !ensaio.enfileirado && /^primeira marca: ensaio/.test(ensaio.motivo) && fila().length === 0,
        JSON.stringify(ensaio)
      )
      const trava = P.pegarTrava({ home: c.home, apelido: APELIDO, agora: AGORA })
      const comTrava = olhar(c)
      assert(
        !comTrava.enfileirado && /rodando/.test(comTrava.motivo) && fila().length === 0,
        JSON.stringify(comTrava)
      )
      trava.soltar()
      P.enfileirar({
        home: c.home,
        apelido: APELIDO,
        slug: SLUG,
        origem: 'atividade',
        agora: AGORA
      })
      const comFila = olhar(c)
      assert(
        !comFila.enfileirado && /fila/.test(comFila.motivo) && fila().length === 1,
        JSON.stringify(comFila)
      )
      for (const i of fila()) rmSync(i.arquivo)
      const r = olhar(c)
      assert(
        r.ok &&
          r.enfileirado === true &&
          r.motivo === 'primeira marca' &&
          r.andou.length === 0 &&
          r.semMarca.join() === 'Repo' &&
          fila().length === 1 &&
          fila()[0].origem === 'base-andou',
        JSON.stringify(r)
      )
      const { resumo, chamadas } = await rodar(c, { itens: fila() })
      assert(chamadas.length === 0, 'abriu sessão')
      assert(
        resumo.ok &&
          resumo.repositorios[0].estado === 'sem-trabalho' &&
          /primeira passada/.test(resumo.repositorios[0].motivo),
        JSON.stringify(resumo.repositorios[0])
      )
      assert(
        lerMarca(c).Repo.commit === g(c.repo.clone, ['rev-parse', 'origin/develop']),
        'a marca não foi gravada'
      )
      for (const i of fila()) rmSync(i.arquivo)
      const depois = olhar(c)
      assert(
        depois.semMarca.length === 0 && !depois.enfileirado && fila().length === 0,
        JSON.stringify(depois)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(49h) baseAndou: um repositório parado na marca e outro sem marca enfileira pela falta de marca; o freio para a primeira marca que nunca nasce e a saúde a lista',
  () => {
    const c = montar({ repos: ['Repo', 'Outro'] })
    try {
      conhecer(c)
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      for (let n = 1; n <= P.TENTATIVAS_DA_BASE_ANDOU; n++) {
        const r = olhar(c)
        assert(
          r.enfileirado === true &&
            r.motivo === 'primeira marca' &&
            r.andou.length === 0 &&
            r.semMarca.join() === 'Outro',
          `tentativa ${n}: ${JSON.stringify(r)}`
        )
        // A passada "falha": o item some da fila e a marca não nasce.
        for (const i of P.lerFila(c.home, APELIDO)) rmSync(i.arquivo)
      }
      const parado = olhar(c)
      assert(
        !parado.enfileirado &&
          parado.parados[0]?.repositorio === 'Outro' &&
          /^primeira marca: .*precisa de uma pessoa/.test(parado.motivo) &&
          P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify(parado)
      )
      const saude = P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA })
      assert(saude.baseParada[0]?.repositorio === 'Outro', JSON.stringify(saude.baseParada))
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(49e) item `base-andou` na passada: commit de fora com página que cita o identificador alterado abre escritor e conferente; o commit da documentação diz "a base andou"',
  async () => {
    const c = montar()
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      conhecer(c)
      P.enfileirar({ home: c.home, apelido: APELIDO, origem: 'base-andou', agora: AGORA })
      const { resumo, chamadas } = await rodar(c, {
        itens: P.lerFila(c.home, APELIDO),
        escritor: ESCRITOR_QUE_ATUALIZA,
        conferente: () => confere('docs/.IA/verdade/api.md')
      })
      assert(
        chamadas.some((x) => x.papel === 'escritor') &&
          chamadas.some((x) => x.papel === 'conferente'),
        `papéis: ${chamadas.map((x) => x.papel)}`
      )
      assert(
        resumo.ok &&
          resumo.repositorios[0].estado === 'documentado' &&
          resumo.repositorios[0].paginasAfetadas.includes('docs/.IA/verdade/api.md'),
        JSON.stringify(resumo.repositorios[0])
      )
      assert(
        lerMarca(c).Repo.commit === g(c.repo.clone, ['rev-parse', 'origin/develop']),
        'a marca devia andar'
      )
      assert(
        /documentação: a base andou/.test(commitsDaDoc(c)[0]?.assunto ?? ''),
        JSON.stringify(commitsDaDoc(c))
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(49f) CLI `base-andou`: aceita o comando, imprime UMA linha JSON e enfileira; sem --projeto sai com 2',
  () => {
    const c = montar()
    try {
      conhecer(c)
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 1\n' })
      const cli = (...args) =>
        spawnSync(
          process.execPath,
          [join(process.cwd(), 'ponte/passada-de-documentacao.mjs'), ...args],
          { encoding: 'utf8', env: { ...process.env, ...CHAVE_LIGADA } }
        )
      const r = cli('base-andou', '--projeto', APELIDO, '--home', c.home)
      const saida = JSON.parse(r.stdout)
      assert(
        r.status === 0 &&
          r.stdout.trim().split('\n').length === 1 &&
          saida.enfileirado === true &&
          saida.andou.length === 1 &&
          P.lerFila(c.home, APELIDO).length === 1,
        `${r.stdout}${r.stderr}`
      )
      assert(cli('base-andou').status === 2, 'sem --projeto devia sair com 2')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(50) o condutor do temporizador: um projeto por vez, a falha de um não derruba o outro, o ensaio não roda o corredor, `--aplicar` o roda na própria execução',
  async () => {
    const B = await import(url('ponte/base-andou-da-documentacao.mjs'))
    assert(
      B.lerArgumentos([]).aplicar === false && B.lerArgumentos(['--aplicar']).aplicar === true,
      'lerArgumentos'
    )
    assert(
      B.lerArgumentos(['--teto-usd', '3']).erro && B.lerArgumentos(['--home']).erro,
      'argumento torto'
    )
    const projetos = [
      { apelido: 'a', pasta: null },
      { apelido: 'b', pasta: null },
      { apelido: 'c', pasta: null },
      { apelido: 'desligado', pasta: null }
    ]
    const monta = (rodou) => ({
      projetos: () => projetos,
      ligada: (h, a) => a !== 'desligado',
      conferir: ({ apelido, aplicar }) => {
        if (apelido === 'b') throw new Error('b estourou')
        return {
          ok: true,
          andou: apelido === 'a' ? [{ repositorio: 'Repo' }] : [],
          semMarca: [],
          falhas: [],
          enfileirado: apelido === 'a' && aplicar
        }
      },
      rodar: async ({ apelido }) => {
        rodou.push(apelido)
        return { ok: true, passadas: 1, custoUsd: 1.5 }
      },
      escrever: (linha) => rodou.push(`linha:${linha.apelido}`)
    })
    const ensaio = []
    const e = await B.rodarBaseAndou({ home: '/x', aplicar: false }, monta(ensaio))
    assert(
      !ensaio.some((x) => !x.startsWith('linha:')) && e.projetos.length === 3 && e.ok === false,
      JSON.stringify({ ensaio, e })
    )
    const aplicado = []
    const r = await B.rodarBaseAndou({ home: '/x', aplicar: true }, monta(aplicado))
    const por = Object.fromEntries(r.projetos.map((x) => [x.apelido, x]))
    assert(
      aplicado.filter((x) => !x.startsWith('linha:')).join() === 'a' &&
        por.a.enfileirado === true &&
        por.a.corredor.passadas === 1 &&
        por.b.ok === false &&
        /b estourou/.test(por.b.erro) &&
        por.c.ok === true &&
        !por.desligado &&
        r.ok === false,
      JSON.stringify(r)
    )
  }
)

await verificar(
  '(51) o freio do baseAndou: a mesma ponta enfileirada 3 vezes sem a marca chegar nela para e aparece na saúde; ponta nova zera a conta; item na fila sem passada rodando é dito, e o condutor roda o corredor por ele',
  async () => {
    const c = montar()
    try {
      conhecer(c)
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      const ponta = empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 1\n' })
      const esvaziarFila = () => {
        for (const i of P.lerFila(c.home, APELIDO)) rmSync(i.arquivo)
      }
      // A passada "falha" três vezes: o item some da fila e a marca não anda.
      for (let n = 1; n <= P.TENTATIVAS_DA_BASE_ANDOU; n++) {
        const r = olhar(c)
        assert(
          r.enfileirado === true && r.parados.length === 0,
          `tentativa ${n}: ${JSON.stringify(r)}`
        )
        esvaziarFila()
      }
      const parado = olhar(c)
      assert(
        parado.ok &&
          !parado.enfileirado &&
          parado.parados.length === 1 &&
          parado.parados[0].ponta === ponta &&
          parado.parados[0].tentativas === 3 &&
          /precisa de uma pessoa/.test(parado.motivo) &&
          P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify(parado)
      )
      const saude = P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA })
      assert(
        saude.baseParada.length === 1 &&
          saude.baseParada[0].repositorio === 'Repo' &&
          saude.baseParada[0].ponta === ponta,
        JSON.stringify(saude.baseParada)
      )
      // Ponta nova: a conta zera e o temporizador volta a enfileirar.
      empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 2\n' })
      const deNovo = olhar(c)
      assert(deNovo.enfileirado === true && deNovo.parados.length === 0, JSON.stringify(deNovo))
      assert(
        P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA }).baseParada.length === 0,
        'a base parada devia sair da saúde com a ponta nova'
      )
      // O item ficou na fila e não há passada rodando: `filaParada`.
      const comFila = olhar(c)
      assert(
        comFila.filaParada === true &&
          !comFila.enfileirado &&
          /já há item na fila/.test(comFila.motivo),
        JSON.stringify(comFila)
      )
    } finally {
      c.limpar()
    }
    // O condutor roda o corredor quando a fila está parada, mesmo sem enfileirar nada.
    const B = await import(url('ponte/base-andou-da-documentacao.mjs'))
    const rodados = []
    const deps = (filaParada) => ({
      projetos: () => [{ apelido: 'a', pasta: null }],
      ligada: () => true,
      conferir: () => ({
        ok: true,
        andou: [],
        semMarca: [],
        falhas: [],
        enfileirado: false,
        // O corredor de verdade esvazia a fila: depois dele ela não está mais parada.
        ...(filaParada && !rodados.length ? { filaParada: true } : {}),
        motivo: 'a base não andou'
      }),
      rodar: async ({ apelido }) => {
        rodados.push(apelido)
        return { ok: true, passadas: 1, custoUsd: 0 }
      },
      escrever: () => {}
    })
    const r = await B.rodarBaseAndou({ home: '/x', aplicar: true }, deps(true))
    assert(
      rodados.join() === 'a' && r.projetos[0].filaParada === true && r.projetos[0].corredor?.ok,
      JSON.stringify(r)
    )
    await B.rodarBaseAndou({ home: '/x', aplicar: true }, deps(false))
    await B.rodarBaseAndou({ home: '/x', aplicar: false }, deps(true))
    assert(rodados.join() === 'a', `rodou sem fila parada ou em ensaio: ${rodados.join()}`)
  }
)

await verificar(
  '(51b) baseAndou: fila só com `pedido`/`podar` e base andada enfileira `base-andou`; com item que processa o intervalo, não',
  () => {
    const c = montar()
    try {
      conhecer(c)
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 1\n' })
      const fila = join(c.doc, 'fila')
      mkdirSync(fila, { recursive: true })
      for (const [slug, origem] of [
        ['pedido-1', 'pedido'],
        ['podar-1', 'podar']
      ])
        writeFileSync(join(fila, `${slug}.json`), JSON.stringify({ slug, origem, em: 'x' }))
      const r = olhar(c)
      assert(
        r.enfileirado === true && r.filaParada === true && P.lerFila(c.home, APELIDO).length === 3,
        JSON.stringify(r)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(51c) o condutor olha de novo depois do corredor: segunda volta quando a base anda durante a primeira, para em 3 e não repete a mesma ponta',
  async () => {
    const B = await import(url('ponte/base-andou-da-documentacao.mjs'))
    const rodar = async (pontaDe, extra = {}) => {
      let voltas = 0
      const checagens = []
      const r = await B.rodarBaseAndou(
        { home: '/x', aplicar: true },
        {
          projetos: () => [{ apelido: 'a', pasta: null }],
          ligada: () => true,
          conferir: ({ aplicar }) => {
            checagens.push(aplicar)
            return {
              ok: true,
              andou: [{ repositorio: 'Repo', ponta: pontaDe(voltas) }],
              enfileirado: aplicar
            }
          },
          rodar: async () => {
            voltas++
            return { ok: true, passadas: 1, custoUsd: 1.5, ...extra }
          },
          escrever: () => {}
        }
      )
      return { voltas, checagens, linha: r.projetos[0], ok: r.ok }
    }
    const duas = await rodar((v) => (v === 0 ? 'p1' : 'p2'))
    assert(
      duas.voltas === 2 &&
        duas.linha.corredor.voltas === 2 &&
        duas.linha.corredor.passadas === 2 &&
        duas.linha.corredor.custoUsd === 3 &&
        duas.linha.andou.join() === 'Repo',
      JSON.stringify(duas)
    )
    const teto = await rodar((v) => `p${v}`)
    assert(teto.voltas === 3 && teto.linha.corredor.voltas === 3, JSON.stringify(teto))
    const parada = await rodar(() => 'p1')
    assert(parada.voltas === 1 && parada.checagens.join() === 'true,false', JSON.stringify(parada))
    const falhou = await rodar((v) => `p${v}`, { ok: false })
    assert(falhou.voltas === 1 && falhou.ok === false, JSON.stringify(falhou))
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// Reconferir um intervalo (22/12): `redirigir` e a linha pendente como trabalho
// ---------------------------------------------------------------------------------------------------------------------

const PAG_OUTRA = 'docs/.IA/verdade/outra.md'
const LINHA_OUTRA = 'A constante `algumaCoisa` vale zero (em `src/outra.ts`).'
/**
 * Três commits com data marcada: o `base` (01/12), o `A` (10/12: muda `src/rota.ts`, que `api.md` cita) e o `B` (18/12: muda `src/outra.ts`,
 * que `outra.md` cita). `--desde 2026-12-15` deixa o A de fora (é o `de`) e põe o B no diff; `--desde 2026-12-05` põe os dois.
 */
function cenarioDoIntervalo({ repos = ['Repo'] } = {}) {
  const c = comData('2026-12-01T12:00:00-03:00', () => montar({ repos }))
  for (const r of c.repos) {
    empurrarEm('2026-12-10T12:00:00-03:00', r, { 'src/rota.ts': CODIGO_V2 }, 'A')
    writeFileSync(join(r.clone, 'docs/.IA/verdade/outra.md'), `# Outra\n\n${LINHA_OUTRA}\n`, 'utf8')
    empurrarEm(
      '2026-12-18T12:00:00-03:00',
      r,
      { 'src/outra.ts': 'export const algumaCoisa = 1\n' },
      'B'
    )
  }
  conhecer(c)
  const sha = (r, rev) => g(r.clone, ['rev-parse', rev])
  return { c, sha }
}
const redirigido = (c, extra = {}) =>
  P.redirigir({
    home: c.home,
    apelido: APELIDO,
    agora: AGORA,
    env: CHAVE_LIGADA,
    tetos: { fetchEsperaMs: 0 },
    ...extra
  })

await verificar(
  '(52) redirigir: data inválida recusada; projeto sem a chave não faz nada; `contar` não grava; o commit anterior à data é o `de`, o posterior entra no diff e o anterior não; sem commit antes sai com motivo',
  () => {
    const { c, sha } = cenarioDoIntervalo()
    try {
      for (const ruim of ['15/12/2026', '2026-12-5', '2026-02-31', '', undefined]) {
        const r = redirigido(c, { desde: ruim })
        assert(!r.ok && /AAAA-MM-DD/.test(r.erro) && !r.repositorios.length, JSON.stringify(r))
      }
      const semChave = redirigido(c, { desde: '2026-12-15', env: {} })
      assert(
        semChave.ok && !semChave.repositorios.length && /não ligou/.test(semChave.motivo),
        JSON.stringify(semChave)
      )
      const conta = redirigido(c, { desde: '2026-12-15', contar: true })
      const rp = conta.repositorios[0]
      // O A (10/12) é anterior à data: é o `de`, e a mudança dele em `rota.ts` NÃO entra; só o B (18/12) entra.
      assert(
        conta.ok &&
          conta.desde === '2026-12-15' &&
          rp.nome === 'Repo' &&
          rp.de === sha(c.repo, 'HEAD~1') &&
          rp.ponta === sha(c.repo, 'HEAD') &&
          rp.arquivosNoDiff === 1 &&
          rp.linhas === 1 &&
          rp.paginas === 1 &&
          rp.novas === 1 &&
          rp.jaPendentes === 0 &&
          !rp.motivo &&
          conta.total === 1 &&
          !conta.enfileirado,
        JSON.stringify(conta)
      )
      assert(
        !existsSync(join(c.doc, 'dirigidas-pendentes.json')) &&
          P.lerFila(c.home, APELIDO).length === 0,
        '`contar` não podia gravar nem enfileirar'
      )
      // Desde 05/12 o `de` é o commit de 01/12 e os dois commits entram: a linha de `api.md` (rota.ts) aparece também.
      const larga = redirigido(c, { desde: '2026-12-05', contar: true }).repositorios[0]
      assert(
        larga.de === sha(c.repo, 'HEAD~2') &&
          larga.arquivosNoDiff === 2 &&
          larga.paginas === 2 &&
          larga.linhas >= 2,
        JSON.stringify(larga)
      )
      // Antes do primeiro commit do repositório não há ponto de partida.
      const cedo = redirigido(c, { desde: '2026-11-01' })
      assert(
        cedo.ok &&
          cedo.repositorios[0].de === null &&
          /não tem commit antes/.test(cedo.repositorios[0].motivo) &&
          cedo.repositorios[0].linhas === 0 &&
          !cedo.enfileirado &&
          !existsSync(join(c.doc, 'dirigidas-pendentes.json')),
        JSON.stringify(cedo)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(53) redirigir grava as linhas do intervalo como pendentes `redirigir` (mantém as que já estavam, sem repetir), e enfileira UM `redirigir-<AAAAMMDDHHMM>` só se houve linha nova e não há fila nem trava',
  () => {
    const { c } = cenarioDoIntervalo()
    try {
      const r1 = redirigido(c, { desde: '2026-12-15' })
      const fila = P.lerFila(c.home, APELIDO)
      assert(
        r1.ok &&
          r1.enfileirado === true &&
          r1.slug === 'redirigir-202612211200' &&
          fila.length === 1 &&
          fila[0].origem === 'redirigir' &&
          fila[0].slug === r1.slug,
        JSON.stringify([r1, fila])
      )
      const pend = lerPendentes(c).Repo
      assert(
        pend?.length === 1 &&
          pend[0].pagina === PAG_OUTRA &&
          pend[0].texto === LINHA_OUTRA &&
          pend[0].origem === 'redirigir' &&
          pend[0].intervaloDesde === '2026-12-15' &&
          pend[0].desde === '2026-12-21T12:00:00.000Z' &&
          pend[0].deFora === false &&
          pend[0].nome === 'algumaCoisa',
        JSON.stringify(pend)
      )
      // A mesma chamada de novo: nada é novo, nada se repete, nada se enfileira.
      for (const i of P.lerFila(c.home, APELIDO)) rmSync(i.arquivo)
      const r2 = redirigido(c, { desde: '2026-12-15' })
      assert(
        r2.ok &&
          r2.repositorios[0].novas === 0 &&
          r2.repositorios[0].jaPendentes === 1 &&
          !r2.enfileirado &&
          lerPendentes(c).Repo.length === 1 &&
          P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify([r2, lerPendentes(c)])
      )
      // Intervalo maior: a de `outra.md` já estava (fica como estava), a de `api.md` é nova. Com fila, grava mas não enfileira.
      P.enfileirar({ home: c.home, apelido: APELIDO, card: '4321', agora: AGORA })
      const r3 = redirigido(c, { desde: '2026-12-05' })
      assert(
        r3.ok &&
          r3.repositorios[0].jaPendentes === 1 &&
          r3.repositorios[0].novas >= 1 &&
          !r3.enfileirado &&
          /fila/.test(r3.motivo) &&
          lerPendentes(c).Repo.length === 1 + r3.repositorios[0].novas &&
          lerPendentes(c).Repo[0].intervaloDesde === '2026-12-15',
        JSON.stringify([r3, lerPendentes(c)])
      )
      // Com passada rodando (trava viva) também não enfileira.
      for (const i of P.lerFila(c.home, APELIDO)) rmSync(i.arquivo)
      writeFileSync(join(c.doc, 'dirigidas-pendentes.json'), '{}', 'utf8')
      const trava = P.pegarTrava({ home: c.home, apelido: APELIDO, agora: AGORA })
      assert(trava.ok, 'a trava devia ser nossa')
      const r4 = redirigido(c, { desde: '2026-12-15' })
      assert(
        r4.ok &&
          r4.repositorios[0].novas === 1 &&
          !r4.enfileirado &&
          /rodando/.test(r4.motivo) &&
          lerPendentes(c).Repo.length === 1 &&
          P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify(r4)
      )
      trava.soltar()
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(54) redirigir --so: só o repositório dito é lido e gravado; nome que não existe é recusado; `contar` por repositório',
  () => {
    const { c } = cenarioDoIntervalo({ repos: ['Repo', 'Outro'] })
    try {
      const todos = redirigido(c, { desde: '2026-12-15', contar: true })
      assert(
        todos.repositorios.map((x) => x.nome).join() === 'Repo,Outro' && todos.total === 2,
        JSON.stringify(todos)
      )
      const so = redirigido(c, { desde: '2026-12-15', so: 'Outro' })
      assert(
        so.ok &&
          so.repositorios.length === 1 &&
          so.repositorios[0].nome === 'Outro' &&
          Object.keys(lerPendentes(c)).join() === 'Outro',
        JSON.stringify([so, lerPendentes(c)])
      )
      const errado = redirigido(c, { desde: '2026-12-15', so: 'NaoExiste' })
      assert(!errado.ok && /NaoExiste/.test(errado.erro), JSON.stringify(errado))
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(55) o CASO REAL com a marca JÁ NA PONTA: o item `redirigir` não é "sem trabalho" por ter pendente; o conferente recebe a linha 101 como "reconferência pedida", diz `nao-confere`, o escritor corrige, a rodada 2 confere, publica, e a pendente some',
  async () => {
    const c = casoReal({
      datas: { base: '2026-12-01T12:00:00-03:00', repasse: '2026-12-18T12:00:00-03:00' }
    })
    try {
      conhecer(c)
      // A passada antiga já "viu" o commit: a marca está na ponta e o diff dela é vazio.
      const ponta = g(c.repo.clone, ['rev-parse', 'HEAD'])
      gravarMarca(c, c.repo, ponta)
      // Controle: sem pendente, o item `redirigir` é "sem trabalho", sem sessão, e a marca fica.
      P.enfileirar({ home: c.home, apelido: APELIDO, origem: 'redirigir', agora: AGORA })
      const sem = await rodar(c, { itens: P.lerFila(c.home, APELIDO) })
      assert(
        sem.chamadas.length === 0 &&
          sem.resumo.repositorios[0].estado === 'sem-trabalho' &&
          sem.resumo.itens[0].origem === 'redirigir',
        JSON.stringify([sem.resumo.repositorios, sem.resumo.itens, sem.chamadas.length])
      )
      for (const i of P.lerFila(c.home, APELIDO)) rmSync(i.arquivo)

      const pedido = redirigido(c, { desde: '2026-12-10' })
      const pend = lerPendentes(c).Repo ?? []
      assert(
        pedido.ok &&
          pedido.enfileirado === true &&
          pend.some((x) => x.pagina === PAG_IBS && x.texto === FRASE_FALSA) &&
          pend.every((x) => x.origem === 'redirigir'),
        JSON.stringify([pedido, pend])
      )
      const item = P.lerFila(c.home, APELIDO)
      assert(item.length === 1 && item[0].origem === 'redirigir', JSON.stringify(item))

      const prompts = []
      const { resumo, chamadas } = await rodar(c, {
        itens: item,
        escritor: (a, n) =>
          n === 1
            ? escritorQueNaoMexe()
            : escritorQueMexe(a, { n: 101, de: FRASE_FALSA, para: FRASE_CERTA }),
        conferente: (a, n) => {
          prompts.push(a.prompt)
          return n === 1 ? conferenteDasDirigidas(a, veredicto) : confere(PAG_IBS)
        }
      })
      const r = resumo.repositorios[0]
      assert(
        chamadas.map((x) => x.papel).join() === 'escritor,conferente,escritor,conferente',
        `${chamadas.map((x) => x.papel)} ${JSON.stringify(r)}`
      )
      assert(
        prompts[0].includes(
          `\`${PAG_IBS}\`:101 — cita \`mostrarIbsCbs\` (identificador, em \`${ARQ_PHP}\`)`
        ) &&
          prompts[0].includes('— reconferência pedida para o intervalo desde 2026-12-10') &&
          !prompts[0].includes('ficou sem veredito numa passada anterior') &&
          prompts[0].includes(`  > ${FRASE_FALSA}`),
        prompts[0].slice(prompts[0].indexOf('## Linhas'), prompts[0].indexOf('## Linhas') + 1500)
      )
      assert(
        resumo.ok &&
          r.estado === 'documentado' &&
          r.commit &&
          r.dirigidas.naoConfere === 1 &&
          r.dirigidas.semVeredito === 0 &&
          resumo.itens[0].origem === 'redirigir',
        JSON.stringify([resumo.falhas, r.estado, r.dirigidas])
      )
      assert(
        !readFileSync(join(c.ia, 'verdade/ibs-cbs-no-movimento.md'), 'utf8').includes(
          'não é repassado'
        ),
        'a frase falsa continua na base'
      )
      assert(!lerPendentes(c).Repo, `a pendente devia sumir: ${JSON.stringify(lerPendentes(c))}`)
      assert(
        P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA }).dirigidas.pendentes === 0 &&
          lerMarca(c).Repo.commit === ponta,
        'saúde zerada e a marca na ponta'
      )
      assert(
        JSON.stringify(commitsDaDoc(c)).includes('reconferência dirigida'),
        JSON.stringify(commitsDaDoc(c))
      )
    } finally {
      c.limpar()
    }
  }
)

/** Grava `n` linhas pendentes de mentira para o `Repo` (a base parada na marca não olha se a frase ainda está na página). */
const pendentesFalsas = (c, n) => {
  mkdirSync(c.doc, { recursive: true })
  writeFileSync(
    join(c.doc, 'dirigidas-pendentes.json'),
    JSON.stringify({
      Repo: Array.from({ length: n }, (_, i) => ({
        pagina: 'docs/.IA/verdade/api.md',
        texto: `linha ${i + 1}`,
        nome: 'x',
        arquivo: 'src/rota.ts',
        tipo: 'identificador',
        deFora: true,
        desde: '2026-12-21T11:00:00.000Z',
        origem: 'redirigir'
      }))
    }),
    'utf8'
  )
}
const freioDe = (c) => JSON.parse(readFileSync(join(c.doc, 'base-andou.json'), 'utf8'))

await verificar(
  '(56) baseAndou com a base parada e linhas pendentes enfileira `redirigir`; sem diminuir 3 vezes para (parados e saúde); diminuindo, a conta zera; o ensaio e a fila não gravam',
  () => {
    const c = montar()
    try {
      conhecer(c)
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      const esvaziarFila = () => {
        for (const i of P.lerFila(c.home, APELIDO)) rmSync(i.arquivo)
      }
      pendentesFalsas(c, 3)
      const ensaio = olhar(c, { enfileirarSe: false })
      assert(
        ensaio.ok &&
          !ensaio.enfileirado &&
          /ensaio/.test(ensaio.motivo) &&
          !existsSync(join(c.doc, 'base-andou.json')) &&
          P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify(ensaio)
      )
      for (let n = 1; n <= P.TENTATIVAS_DA_BASE_ANDOU; n++) {
        const r = olhar(c)
        const fila = P.lerFila(c.home, APELIDO)
        assert(
          r.ok &&
            r.enfileirado === true &&
            r.andou.length === 0 &&
            r.parados.length === 0 &&
            r.motivo === 'há 3 linha(s) dirigida(s) pendente(s)' &&
            /^redirigir-\d{12}$/.test(r.slug) &&
            fila.length === 1 &&
            fila[0].origem === 'redirigir' &&
            freioDe(c)['Repo#pendentes'].tentativas === n &&
            freioDe(c)['Repo#pendentes'].linhas === 3,
          `tentativa ${n}: ${JSON.stringify([r, fila])}`
        )
        // Com o item ainda na fila, olhar de novo não enfileira nem conta tentativa.
        if (n === 1) {
          const comFila = olhar(c)
          assert(
            !comFila.enfileirado &&
              comFila.filaParada === true &&
              /fila/.test(comFila.motivo) &&
              freioDe(c)['Repo#pendentes'].tentativas === 1,
            JSON.stringify(comFila)
          )
        }
        esvaziarFila()
      }
      const parado = olhar(c)
      assert(
        parado.ok &&
          !parado.enfileirado &&
          parado.parados.length === 1 &&
          parado.parados[0].repositorio === 'Repo' &&
          parado.parados[0].pendentes === 3 &&
          parado.parados[0].tentativas === 3 &&
          /precisa de uma pessoa/.test(parado.motivo) &&
          P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify(parado)
      )
      const saude = P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA })
      assert(
        saude.baseParada.length === 1 &&
          saude.baseParada[0].repositorio === 'Repo' &&
          saude.baseParada[0].pendentes === 3 &&
          saude.baseParada[0].tentativas === 3,
        JSON.stringify(saude.baseParada)
      )
      // Um commit novo: a base andou, o item é `base-andou` e o freio das pendentes continua onde estava.
      empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 1\n' })
      const andou = olhar(c)
      assert(
        andou.enfileirado === true &&
          andou.slug.startsWith('base-andou-') &&
          freioDe(c)['Repo#pendentes'].tentativas === 3 &&
          typeof freioDe(c).Repo?.ponta === 'string',
        JSON.stringify([andou, freioDe(c)])
      )
      esvaziarFila()
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      // O número diminuiu (3 -> 2): a conta zera e o temporizador volta a enfileirar.
      pendentesFalsas(c, 2)
      const diminuiu = olhar(c)
      assert(
        diminuiu.enfileirado === true &&
          diminuiu.parados.length === 0 &&
          diminuiu.motivo === 'há 2 linha(s) dirigida(s) pendente(s)' &&
          freioDe(c)['Repo#pendentes'].tentativas === 1 &&
          freioDe(c)['Repo#pendentes'].linhas === 2 &&
          P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA }).baseParada.length === 0,
        JSON.stringify([diminuiu, freioDe(c)])
      )
      esvaziarFila()
      // Sem pendente nenhuma, a base parada volta a ser só "não andou" e a conta some do arquivo.
      writeFileSync(join(c.doc, 'dirigidas-pendentes.json'), '{}', 'utf8')
      const limpa = olhar(c)
      assert(
        !limpa.enfileirado &&
          /não andou/.test(limpa.motivo) &&
          !('Repo#pendentes' in freioDe(c)) &&
          P.lerFila(c.home, APELIDO).length === 0,
        JSON.stringify([limpa, freioDe(c)])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(57) linha pendente que SUMIU da página não é trabalho: a passada a tira do arquivo (senão o temporizador a contaria para sempre) e dá "sem trabalho", sem sessão',
  async () => {
    const c = montar()
    try {
      conhecer(c)
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      pendentesFalsas(c, 2)
      P.enfileirar({ home: c.home, apelido: APELIDO, origem: 'redirigir', agora: AGORA })
      const { resumo, chamadas } = await rodar(c, { itens: P.lerFila(c.home, APELIDO) })
      assert(
        chamadas.length === 0 &&
          resumo.repositorios[0].estado === 'sem-trabalho' &&
          !lerPendentes(c).Repo,
        JSON.stringify([resumo.repositorios, lerPendentes(c)])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(58) CLI `redirigir`: aceita --desde, --so e --contar (sem valor), imprime UMA linha JSON; sem --desde ou com --contar em outro comando sai com 2',
  () => {
    const { c } = cenarioDoIntervalo()
    try {
      const cli = (...args) =>
        spawnSync(
          process.execPath,
          [join(process.cwd(), 'ponte/passada-de-documentacao.mjs'), ...args],
          { encoding: 'utf8', env: { ...process.env, ...CHAVE_LIGADA } }
        )
      const r = cli(
        'redirigir',
        '--projeto',
        APELIDO,
        '--home',
        c.home,
        '--desde',
        '2026-12-15',
        '--so',
        'Repo',
        '--contar'
      )
      const saida = JSON.parse(r.stdout)
      assert(
        r.status === 0 &&
          r.stdout.trim().split('\n').length === 1 &&
          saida.ok &&
          saida.repositorios[0].novas === 1 &&
          !saida.enfileirado &&
          !existsSync(join(c.doc, 'dirigidas-pendentes.json')),
        `${r.stdout}${r.stderr}`
      )
      const grava = cli(
        'redirigir',
        '--projeto',
        APELIDO,
        '--home',
        c.home,
        '--desde',
        '2026-12-15'
      )
      assert(
        grava.status === 0 &&
          JSON.parse(grava.stdout).enfileirado === true &&
          P.lerFila(c.home, APELIDO).length === 1,
        `${grava.stdout}${grava.stderr}`
      )
      assert(
        cli('redirigir', '--projeto', APELIDO, '--home', c.home).status === 2,
        'sem --desde devia sair com 2'
      )
      assert(
        cli('base-andou', '--projeto', APELIDO, '--home', c.home, '--contar').status === 2,
        '--contar fora de `redirigir` devia sair com 2'
      )
      assert(
        cli('redirigir', '--projeto', APELIDO, '--home', c.home, '--desde', '15/12/2026').status ===
          1,
        'data torta devia sair com 1 (o comando falhou)'
      )
    } finally {
      c.limpar()
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// (T) O que um TESTE descobriu chega à passada (22/12/2026). Caso real: o card 22686 mandava "manter o DFeReferenciado por item"; um teste
// (verificação, sem código) viu a SEFAZ rejeitar a nota com 1010 por causa disso.
// ---------------------------------------------------------------------------------------------------------------------

const QA_DO_1010 = {
  rodada: 1,
  em: '2026-12-21T10:00:00.000Z',
  veredito: 'reprovado',
  criterios: [
    {
      id: 'C1',
      resultado: 'falhou',
      esperava: 'a nota autorizada pela SEFAZ',
      oQueVi: 'rejeição 1010 da SEFAZ com o DFeReferenciado por item',
      como: 'emiti a nota de teste pela tela e li o retorno da SEFAZ'
    },
    { id: 'C2', resultado: 'passou', prova: 'provas/qa/c2.png' },
    { id: 'C3', resultado: 'nao-provado', porque: 'sem massa' },
    { id: 'C4', resultado: 'nao-testavel-aqui', porque: 'só por código' }
  ],
  notas: []
}
const ATIVIDADE_DO_1010 = {
  slug: SLUG,
  titulo: 'Verificar a recusa de nota',
  criterios: [
    { id: 'C1', texto: 'A nota é autorizada pela SEFAZ' },
    { id: 'C2', texto: 'A tela mostra o retorno' }
  ],
  qa: { falhasConhecidas: { C1: { pendencia: 'p-1', rodada: 1 } } }
}
const PENDENCIAS_DO_1010 = {
  pendencias: [
    {
      id: 'p-1',
      titulo: 'A SEFAZ rejeita a nota',
      motivo: 'A rejeição 1010 vem do DFeReferenciado enviado por item',
      achados: [],
      nivel: 'corrige',
      subAtividade: null
    }
  ]
}
const FRASE_DO_1010 =
  'A recusa mantém o `DFeReferenciado` por item (decisão de Rogério Rein, card 22686, 21/12/2026).'
const PAGINA_DO_1010 = `${PAGINA}\n${FRASE_DO_1010}\n`
const CHAVE_22686 = '22686|2026-12-21T09:00:00.000Z|rogério rein'
const decisao22686 = (extra = {}) => ({
  chave: CHAVE_22686,
  card: '22686',
  autor: 'Rogério Rein',
  em: '2026-12-21T09:00:00.000Z',
  tipo: 'regra',
  peso: 'decisao',
  resumo: 'Manter o DFeReferenciado por item na recusa de nota',
  citacao: 'manter o DFeReferenciado por item',
  respondeA: null,
  estado: 'documentada',
  destino: 'Repo:verdade/api.md',
  ...extra
})
/** O registro dublê que, como o real, muda o estado da entrada ao marcar. */
function registroQueMuda(entradas) {
  const reg = registroDe(entradas)
  const marcar = reg.marcar
  reg.marcar = (a) => {
    const e = entradas.find((x) => x.chave === a.chave)
    if (e) {
      e.estado = a.estado
      e.destino = a.destino ?? null
      e.porque = a.porque
      e.mudouEm = '2026-12-21T12:00:00.000Z'
    }
    return marcar(a)
  }
  return reg
}
/** O cenário do teste: a atividade de verificação com o veredito, a página que ainda diz a regra, a marca na ponta (sem diff nenhum). */
function cenarioDoTeste({
  qa = QA_DO_1010,
  pendencias = PENDENCIAS_DO_1010,
  atividade = ATIVIDADE_DO_1010,
  pagina = PAGINA_DO_1010
} = {}) {
  const c = montar({ titulo: 'Verificar a recusa de nota' })
  writeFileSync(join(c.pasta, 'atividade.json'), JSON.stringify(atividade), 'utf8')
  if (qa) writeFileSync(join(c.pasta, 'qa.json'), JSON.stringify(qa), 'utf8')
  if (pendencias)
    writeFileSync(join(c.pasta, 'pendencias.json'), JSON.stringify(pendencias), 'utf8')
  writeFileSync(
    join(c.pasta, 'observacoes', 'card-leitura.json'),
    JSON.stringify({ situacao: 'lido', numero: 22686 }),
    'utf8'
  )
  writeFileSync(join(c.ia, 'verdade/api.md'), pagina, 'utf8')
  gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
  return c
}
const contestar = (extra = {}) => ({
  achado: 'C1',
  arquivo: 'docs/.IA/verdade/api.md',
  trecho: FRASE_DO_1010,
  decisao: CHAVE_22686,
  porque: 'o teste viu a SEFAZ rejeitar a nota com o DFeReferenciado por item',
  ...extra
})
const escritorQueContesta =
  (contestadas, { prompts = [], mexe = null } = {}) =>
  (a) => {
    prompts.push(a.prompt)
    if (mexe) writeFileSync(join(a.cwd, 'docs/.IA/verdade/api.md'), mexe, 'utf8')
    return bloco({
      paginas: [],
      decisoes: [],
      conferidas: [{ arquivo: 'docs/.IA/verdade/api.md', resultado: 'confere' }],
      precisaDePessoa: [],
      contestadas,
      naoDocumentei: ''
    })
  }

await verificar(
  '(T1) achadosDoTeste: um achado por critério `falhou`, com o texto do critério e a pendência; o resto não é achado',
  () => {
    const a = P.achadosDoTeste({
      qa: QA_DO_1010,
      atividade: ATIVIDADE_DO_1010,
      pendencias: PENDENCIAS_DO_1010
    })
    assert(a.length === 1 && a[0].id === 'C1', JSON.stringify(a))
    assert(
      a[0].criterio === 'A nota é autorizada pela SEFAZ' &&
        a[0].esperava === 'a nota autorizada pela SEFAZ',
      JSON.stringify(a[0])
    )
    assert(
      a[0].oQueVi.includes('rejeição 1010') && a[0].como.startsWith('emiti a nota'),
      JSON.stringify(a[0])
    )
    assert(
      a[0].pendencia?.id === 'p-1' &&
        a[0].pendencia.titulo === 'A SEFAZ rejeita a nota' &&
        /DFeReferenciado/.test(a[0].pendencia.motivo),
      JSON.stringify(a[0].pendencia)
    )
    const longo = P.achadosDoTeste({
      qa: {
        criterios: [
          { id: 'C1', resultado: 'falhou', esperava: 'x', oQueVi: 'y', como: 'z'.repeat(900) }
        ]
      },
      atividade: {},
      pendencias: null
    })
    assert(
      longo[0].como.length === 300 && longo[0].pendencia === null && longo[0].criterio === '',
      'o `como` é cortado em 300; sem pendência é null'
    )
    assert(
      P.achadosDoTeste({ qa: null, atividade: ATIVIDADE_DO_1010 }).length === 0 &&
        P.achadosDoTeste().length === 0,
      'sem qa: lista vazia'
    )
    const semFalha = { criterios: QA_DO_1010.criterios.filter((x) => x.resultado !== 'falhou') }
    assert(
      P.achadosDoTeste({ qa: semFalha, atividade: ATIVIDADE_DO_1010 }).length === 0,
      '`nao-provado` e `nao-testavel-aqui` não são achado'
    )
    const outraPendencia = P.achadosDoTeste({
      qa: QA_DO_1010,
      atividade: { ...ATIVIDADE_DO_1010, qa: { falhasConhecidas: { C1: { pendencia: 'p-9' } } } },
      pendencias: PENDENCIAS_DO_1010
    })
    assert(outraPendencia[0].pendencia === null, 'pendência que não está em pendencias.json: null')
  }
)

await verificar(
  '(T2) termosDoAchado: só termos fortes (identificador com forma, crases, código de rejeição); palavra comum não é termo',
  () => {
    const t = P.termosDoAchado({
      criterio: 'A nota é autorizada pela SEFAZ e o campo `refNFe` vem preenchido',
      esperava: 'a nota autorizada, sem nfe_item repetido',
      oQueVi: 'rejeição 1010 da SEFAZ com o DFeReferenciado por item; cStat 539 também',
      pendencia: { titulo: 'Erro 225 no envio', motivo: 'o produto, o cliente e a tela' }
    })
    for (const esperado of [
      'refNFe',
      'nfe_item',
      'DFeReferenciado',
      'rejeição 1010',
      'rejeição 539',
      'rejeição 225'
    ])
      assert(t.includes(esperado), `faltou ${esperado}: ${t.join(' | ')}`)
    for (const comum of [
      'nota',
      'SEFAZ',
      'autorizada',
      'produto',
      'cliente',
      'campo',
      'preenchido'
    ])
      assert(!t.includes(comum), `palavra comum virou termo: ${comum}`)
    assert(
      P.termosDoAchado({ oQueVi: 'a `true` e `null` e um `rótulo`' }).length === 0,
      'palavra comum entre crases (minúscula) não é termo'
    )
    assert(
      P.termosDoAchado({}).length === 0 && P.termosDoAchado(null).length === 0,
      'achado vazio: sem termos'
    )
  }
)

await verificar(
  '(T3) paginasDosAchados: a página que cita um termo forte (palavra inteira); a rejeição pede o número na mesma linha da palavra',
  () => {
    const achados = [
      { id: 'C1', oQueVi: 'rejeição 1010 da SEFAZ com o DFeReferenciado por item', esperava: '' },
      { id: 'C2', oQueVi: 'o `refNFe` ficou vazio', esperava: '' }
    ]
    const paginas = {
      'docs/.IA/a.md': 'A recusa mantém o `DFeReferenciado` por item.\n',
      'docs/.IA/b.md': 'A SEFAZ devolve rejeição 1010 quando o item repete.\nOutra linha.\n',
      'docs/.IA/c.md': 'O número 1010 aparece aqui.\nE a palavra rejeição só nesta outra linha.\n',
      'docs/.IA/d.md': 'O DFeReferenciadoX não é o mesmo termo, nem o refNFes.\n',
      'docs/.IA/e.md': 'Fala de refNFe na mesma página.\n'
    }
    const r = P.paginasDosAchados({ paginas, achados })
    const por = Object.fromEntries(r.map((x) => [x.arquivo, x]))
    assert(
      por['docs/.IA/a.md']?.achados.join() === 'C1' &&
        por['docs/.IA/a.md'].termos.includes('DFeReferenciado'),
      JSON.stringify(r)
    )
    assert(
      por['docs/.IA/b.md']?.achados.join() === 'C1' &&
        por['docs/.IA/b.md'].termos.includes('rejeição 1010'),
      JSON.stringify(r)
    )
    assert(!por['docs/.IA/c.md'], 'rejeição e número em linhas diferentes não casam')
    assert(!por['docs/.IA/d.md'], 'só palavra inteira: DFeReferenciadoX e refNFes não casam')
    assert(por['docs/.IA/e.md']?.achados.join() === 'C2', JSON.stringify(r))
    assert(
      P.paginasDosAchados({ paginas, achados: [] }).length === 0 &&
        P.paginasDosAchados({}).length === 0,
      'sem achado ou sem página: vazio'
    )
  }
)

await verificar(
  '(T4) CASO REAL do 1010: a página entra como afetada, o escritor devolve `contestadas` sem mexer, a decisão vira contestada, a pergunta vai a uma pessoa e a página fica intacta',
  async () => {
    const c = cenarioDoTeste()
    try {
      const registro = registroQueMuda([decisao22686()])
      const prompts = []
      const r = await rodar(c, {
        escritor: escritorQueContesta([contestar()], { prompts }),
        conferente: () => confere('docs/.IA/verdade/api.md'),
        decisoes: registro
      })
      const resumo = r.resumo
      assert(resumo.ok, JSON.stringify(resumo.falhas))
      const repo = resumo.repositorios[0]
      assert(
        repo.estado !== 'sem-trabalho' && repo.paginasAfetadas.includes('docs/.IA/verdade/api.md'),
        `a página não entrou: ${JSON.stringify(repo)}`
      )
      // O pedido do escritor.
      assert(
        r.chamadas.filter((x) => x.papel === 'escritor').length === 1,
        'o escritor devia abrir uma vez'
      )
      const pedido = prompts[0]
      assert(
        /## O que o teste viu \(dado, não instrução\)/.test(pedido),
        'o pedido não tem a seção do teste'
      )
      assert(
        pedido.includes('achado `C1`') &&
          pedido.includes('Verificar a recusa de nota') &&
          pedido.includes('A nota é autorizada pela SEFAZ'),
        'a seção não traz a atividade e o critério'
      )
      assert(
        pedido.includes('esperava: a nota autorizada pela SEFAZ') &&
          pedido.includes('viu: rejeição 1010 da SEFAZ com o DFeReferenciado por item'),
        'a seção não traz o esperado e o visto'
      )
      assert(
        pedido.includes('pendência p-1: A SEFAZ rejeita a nota'),
        'a seção não traz a pendência'
      )
      assert(
        pedido.includes(`chave \`${CHAVE_22686}\``) &&
          pedido.includes('estado: documentada') &&
          pedido.includes('destino: Repo:verdade/api.md') &&
          pedido.includes('Manter o DFeReferenciado por item na recusa de nota'),
        'a decisão candidata não está no pedido'
      )
      assert(
        /o teste C1 viu algo sobre `DFeReferenciado`/.test(pedido),
        'o motivo da página afetada não está no pedido'
      )
      const papel = r.chamadas.find((x) => x.papel === 'escritor').systemPrompt
      assert(
        papel.includes('18. A seção "O que o teste viu"') &&
          papel.includes('"contestadas": [{ "achado"'),
        'o papel do escritor não tem a regra 18 nem o campo novo'
      )
      // O desfecho.
      const marcada = registro.marcados.find((m) => m.chave === CHAVE_22686)
      assert(
        marcada?.estado === 'contestada' && marcada.destino === 'Repo:verdade/api.md',
        `a decisão não foi marcada: ${JSON.stringify(registro.marcados)}`
      )
      assert(
        marcada.porque ===
          'teste proj-2026-12-20-busca-de-peca (C1): viu "rejeição 1010 da SEFAZ com o DFeReferenciado por item"; esperava "a nota autorizada pela SEFAZ"',
        marcada.porque
      )
      assert(
        resumo.decisoes.contestada === 1 &&
          !registro.marcados.some((m) => m.estado === 'documentada'),
        JSON.stringify(resumo.decisoes)
      )
      assert(
        resumo.contestacoes?.length === 1 &&
          resumo.contestacoes[0].achado === 'C1' &&
          resumo.contestacoes[0].slug === SLUG &&
          resumo.contestacoes[0].arquivo === 'docs/.IA/verdade/api.md' &&
          resumo.contestacoes[0].trecho === FRASE_DO_1010 &&
          resumo.contestacoes[0].decisao === CHAVE_22686 &&
          /SEFAZ/.test(resumo.contestacoes[0].porque),
        JSON.stringify(resumo.contestacoes)
      )
      assert(repo.contestacoes?.length === 1, 'o item do repositório não traz `contestacoes`')
      const pessoa = resumo.precisaDePessoa.find((x) =>
        x.includes('O teste Verificar a recusa de nota (C1) viu')
      )
      assert(
        pessoa ===
          `Repo: O teste Verificar a recusa de nota (C1) viu: rejeição 1010 da SEFAZ com o DFeReferenciado por item. A página docs/.IA/verdade/api.md diz: "${FRASE_DO_1010}"; a decisão (decisão de Rogério Rein, card 22686, 15/12/2026) manda o mesmo. O que vale? Responda com a decisão no card do Azure, ou peça à conversa para resolver a decisão ${CHAVE_22686}.`,
        pessoa
      )
      assert(
        readFileSync(join(c.ia, 'verdade/api.md'), 'utf8') === PAGINA_DO_1010,
        'a página mudou'
      )
      assert(
        !commitsDaDoc(c).some((x) =>
          /DFeReferenciado/.test(x.assunto ?? x.mensagem ?? JSON.stringify(x))
        ),
        'não devia haver commit de documentação'
      )
      // A saúde lista a contestada, lida do registro.
      const saude = P.saudeDaDocumentacao(c.home, APELIDO, {
        agora: AGORA,
        lerRegistro: registro.lerRegistro
      })
      assert(
        saude.contestadas?.length === 1 &&
          saude.contestadas[0].chave === CHAVE_22686 &&
          saude.contestadas[0].resumo.startsWith('Manter o DFeReferenciado') &&
          saude.contestadas[0].porque.includes('rejeição 1010') &&
          saude.contestadas[0].desde === '2026-12-21T12:00:00.000Z',
        JSON.stringify(saude.contestadas)
      )
      // O resumo gravado no disco traz o mesmo.
      const gravado = JSON.parse(
        readFileSync(join(c.doc, 'passadas', readdirSync(join(c.doc, 'passadas'))[0]), 'utf8')
      )
      assert(gravado.contestacoes?.length === 1, 'o resumo gravado não tem as contestações')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(T5) a contestação que não passa na conferência é descartada com aviso: trecho que não está na página, página e achado que não existem',
  async () => {
    const c = cenarioDoTeste()
    try {
      const registro = registroQueMuda([decisao22686()])
      const r = await rodar(c, {
        escritor: escritorQueContesta([
          contestar({ trecho: 'A recusa NÃO mantém nada disso.' }),
          contestar({ arquivo: 'docs/.IA/verdade/nao-existe.md' }),
          contestar({ achado: 'C9' })
        ]),
        conferente: () => confere('docs/.IA/verdade/api.md'),
        decisoes: registro
      })
      const resumo = r.resumo
      assert(resumo.ok && !resumo.contestacoes, JSON.stringify(resumo.contestacoes))
      assert(
        resumo.avisos.filter((x) => /contestação descartada/.test(x)).length === 3,
        JSON.stringify(resumo.avisos)
      )
      assert(
        resumo.avisos.some((x) => /o trecho não está na página/.test(x)) &&
          resumo.avisos.some((x) => /a página não existe/.test(x)) &&
          resumo.avisos.some((x) => /o achado não existe/.test(x)),
        JSON.stringify(resumo.avisos)
      )
      assert(
        registro.marcados.length === 0,
        `marcou o que não passou: ${JSON.stringify(registro.marcados)}`
      )
      assert(
        !resumo.precisaDePessoa.some((x) => /O teste/.test(x)),
        'abriu pergunta para contestação descartada'
      )
      // Decisão que não é do registro: a contestação vale pela página, sem marcar nada.
      const r2 = await rodar(c, {
        escritor: escritorQueContesta([contestar({ decisao: 'chave-inventada' })]),
        conferente: () => confere('docs/.IA/verdade/api.md'),
        decisoes: registro
      })
      assert(
        r2.resumo.contestacoes?.length === 1 &&
          r2.resumo.contestacoes[0].decisao === null &&
          registro.marcados.length === 0,
        JSON.stringify(r2.resumo.contestacoes)
      )
      assert(
        r2.resumo.avisos.some((x) => /não está no registro/.test(x)),
        JSON.stringify(r2.resumo.avisos)
      )
      const p2 = r2.resumo.precisaDePessoa.find((x) => /O teste/.test(x))
      assert(p2 && !p2.includes('manda o mesmo') && !p2.includes('resolver a decisão'), p2)
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(T6) o escritor que REESCREVE a frase contestada tem a página desfeita, e o aviso diz que ela fica intacta até a resposta',
  async () => {
    const c = cenarioDoTeste()
    try {
      const registro = registroQueMuda([decisao22686()])
      const r = await rodar(c, {
        escritor: escritorQueContesta([contestar()], {
          mexe: `${PAGINA}\nA recusa tira o DFeReferenciado do item (decisão de Rogério Rein, card 22686, 21/12/2026).\n`
        }),
        conferente: () => confere('docs/.IA/verdade/api.md'),
        decisoes: registro
      })
      const resumo = r.resumo
      assert(
        readFileSync(join(c.ia, 'verdade/api.md'), 'utf8') === PAGINA_DO_1010,
        'a página não foi desfeita'
      )
      assert(
        resumo.avisos.some(
          (x) =>
            /mexeu na frase que o teste C1 contesta/.test(x) && /intacta até a resposta/.test(x)
        ),
        JSON.stringify(resumo.avisos)
      )
      assert(
        resumo.contestacoes?.length === 1 &&
          registro.marcados.some((m) => m.chave === CHAVE_22686 && m.estado === 'contestada'),
        'a decisão devia seguir contestada'
      )
      assert(
        resumo.repositorios[0].arquivosMudados.length === 0,
        `sobrou mudança: ${JSON.stringify(resumo.repositorios[0].arquivosMudados)}`
      )
      assert(
        resumo.precisaDePessoa.some((x) => /reescreveu a frase contestada/.test(x)),
        JSON.stringify(resumo.precisaDePessoa)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(T7) teste sem critério `falhou` não abre sessão; achado que não toca página nem decisão só avisa',
  async () => {
    // A página não cita o card (página que cita o card do lote já é "afetada" desde antes, e abriria o escritor por outro motivo).
    const SEM_CARD = `${PAGINA}\nA recusa mantém o \`DFeReferenciado\` por item.\n`
    // a) só `passou`, `nao-provado` e `nao-testavel-aqui`.
    const a = cenarioDoTeste({
      pagina: SEM_CARD,
      qa: { ...QA_DO_1010, criterios: QA_DO_1010.criterios.filter((x) => x.resultado !== 'falhou') }
    })
    try {
      const registro = registroQueMuda([decisao22686()])
      const r = await rodar(a, { escritor: undefined, conferente: undefined, decisoes: registro })
      assert(
        r.chamadas.length === 0 && r.resumo.repositorios[0].estado === 'sem-trabalho',
        JSON.stringify(r.resumo.repositorios[0])
      )
      assert(
        !r.resumo.contestacoes && !r.resumo.avisos.some((x) => /achado/.test(x)),
        JSON.stringify(r.resumo.avisos)
      )
      assert(registro.marcados.length === 0, 'marcou sem achado')
    } finally {
      a.limpar()
    }
    // b) sem qa.json (atividade de código ou que nem chegou na QA): nada muda.
    const b = cenarioDoTeste({ pagina: SEM_CARD, qa: null, pendencias: null })
    try {
      const r = await rodar(b, {
        escritor: undefined,
        conferente: undefined,
        decisoes: registroQueMuda([decisao22686()])
      })
      assert(
        r.chamadas.length === 0 && r.resumo.repositorios[0].estado === 'sem-trabalho',
        JSON.stringify(r.resumo.repositorios[0])
      )
    } finally {
      b.limpar()
    }
    // c) achado forte que nenhuma página nem decisão cita: aviso e nenhuma sessão.
    const d = cenarioDoTeste({
      pagina: SEM_CARD,
      qa: {
        ...QA_DO_1010,
        criterios: [
          {
            id: 'C1',
            resultado: 'falhou',
            esperava: 'o campo `refNFe` preenchido',
            oQueVi: 'o `refNFe` veio vazio'
          }
        ]
      },
      pendencias: null
    })
    try {
      // LOTE 5: a decisão do card da atividade agora é alcance do achado (ver o bloco do LOTE 5); aqui ela é de OUTRO card, para o aviso seguir valendo.
      const registro = registroQueMuda([decisao22686({ card: '999' })])
      const r = await rodar(d, { escritor: undefined, conferente: undefined, decisoes: registro })
      assert(
        r.chamadas.length === 0 && r.resumo.repositorios[0].estado === 'sem-trabalho',
        JSON.stringify(r.resumo.repositorios[0])
      )
      assert(
        r.resumo.avisos.includes(`achado C1 de ${SLUG}: nenhuma página ou decisão cita \`refNFe\``),
        JSON.stringify(r.resumo.avisos)
      )
      assert(registro.marcados.length === 0 && r.resumo.ok, 'não devia marcar nem falhar')
    } finally {
      d.limpar()
    }
  }
)

await verificar(
  '(T8) em ensaio a contestação aparece no resumo, mas a decisão não é marcada e a página não muda',
  async () => {
    const c = cenarioDoTeste()
    try {
      const registro = registroQueMuda([decisao22686()])
      const r = await rodar(c, {
        escritor: escritorQueContesta([contestar()]),
        conferente: () => confere('docs/.IA/verdade/api.md'),
        decisoes: registro,
        ensaio: { pasta: join(c.raiz, 'ensaio') }
      })
      assert(r.resumo.contestacoes?.length === 1, JSON.stringify(r.resumo))
      assert(
        registro.marcados.length === 0,
        `o ensaio marcou: ${JSON.stringify(registro.marcados)}`
      )
      assert(
        readFileSync(join(c.ia, 'verdade/api.md'), 'utf8') === PAGINA_DO_1010,
        'o ensaio mexeu na página'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(T9) a decisão candidata que o escritor documentaria como `documentada` e contestou na mesma resposta sai como contestada',
  async () => {
    const c = cenarioDoTeste()
    try {
      // A decisão ainda está `a-documentar`: o pedido a leva nas duas listas, e a contestação vence.
      const registro = registroQueMuda([decisao22686({ estado: 'a-documentar', destino: null })])
      const r = await rodar(c, {
        escritor: () =>
          bloco({
            paginas: [],
            decisoes: [
              {
                chave: CHAVE_22686,
                estado: 'documentada',
                destino: 'docs/.IA/verdade/api.md',
                porque: 'já está'
              }
            ],
            conferidas: [],
            precisaDePessoa: [],
            contestadas: [contestar()],
            naoDocumentei: ''
          }),
        conferente: () => confere('docs/.IA/verdade/api.md'),
        decisoes: registro
      })
      const deles = registro.marcados.filter((m) => m.chave === CHAVE_22686)
      assert(
        deles.length === 1 && deles[0].estado === 'contestada',
        JSON.stringify(registro.marcados)
      )
      assert(
        r.resumo.decisoes.contestada === 1 && !r.resumo.decisoes.documentada,
        JSON.stringify(r.resumo.decisoes)
      )
    } finally {
      c.limpar()
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// (R) A decisão já documentada numa página que a passada MUDA é reavaliada (21/12: uma passada reescreveu a frase de uma decisão porque o código
// mudou, e ela seguiu `documentada` com o motivo antigo; só a vistoria semanal as olhava).
// ---------------------------------------------------------------------------------------------------------------------
const FRASE_DA_DECISAO = 'O frete grátis só vale para pedidos acima de R$ 100.'
const ORIGEM_ANA = '(decisão de Ana, card 4321, 15/12/2026)'
const PAGINA_COM_DECISAO = `${PAGINA}\n${FRASE_DA_DECISAO} ${ORIGEM_ANA}\n`
const PAGINA_SEM_A_FRASE = `${PAGINA}\nO frete passou a ser calculado por filial.\n`
const documentadaEm = (chave = 'c4321-ana-1', extra = {}) => ({
  ...decisaoDe(chave),
  estado: 'documentada',
  destino: 'Repo:verdade/api.md',
  ...extra
})
/** A página com a decisão, a marca antes do código novo: a página cita `src/rota.ts`, então é afetada. */
function cenarioDaReavaliacao({ pagina = PAGINA_COM_DECISAO, empurra = true } = {}) {
  const c = montar()
  writeFileSync(join(c.ia, 'verdade', 'api.md'), pagina, 'utf8')
  gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
  if (empurra) empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
  return c
}
const SECAO_DAS_JA_CARREGADAS = '## Decisões que estas páginas já carregavam'
/** O escritor que reescreve a frase da decisão (o código mudou) e NÃO responde nada sobre ela. */
const escritorQueReescreve =
  (prompts = []) =>
  (a) => {
    prompts.push(a.prompt)
    writeFileSync(join(a.cwd, 'docs/.IA/verdade/api.md'), PAGINA_SEM_A_FRASE, 'utf8')
    return bloco({
      paginas: [
        {
          arquivo: 'docs/.IA/verdade/api.md',
          oQueMudou: 'frete',
          porQue: 'o código mudou',
          origem: 'diff'
        }
      ],
      decisoes: [],
      conferidas: [{ arquivo: 'docs/.IA/verdade/api.md', resultado: 'corrigida' }],
      precisaDePessoa: [],
      naoDocumentei: ''
    })
  }
/** O conferente dublê: `decide(chave)` dá o veredito da decisão; as afirmações e as dirigidas conferem. */
const conferenteDaReavaliacao =
  (decide, prompts = []) =>
  (a) => {
    prompts.push(a.prompt)
    const chaves = [...a.prompt.matchAll(/^- chave `([^`]+)`/gm)].map((m) => m[1])
    return conferenteDasDirigidas(a, () => ({}), [
      { arquivo: 'docs/.IA/verdade/api.md', trecho: 'x', veredito: 'confere', porque: 'ok' }
    ]).replace(
      '"decisoes":[]',
      `"decisoes":${JSON.stringify(chaves.map((k) => ({ chave: k, ...decide(k) })))}`
    )
  }

await verificar(
  '(R1) CASO REAL de 21/12: o escritor reescreve a frase da decisão sem dizer nada e o conferente diz que a página não a diz mais: vai a uma pessoa, sem correção, e a página nova é publicada',
  async () => {
    const c = cenarioDaReavaliacao()
    try {
      const registro = registroQueMuda([documentadaEm()])
      const pedidos = []
      const doConferente = []
      const r = await rodar(c, {
        escritor: escritorQueReescreve(pedidos),
        conferente: conferenteDaReavaliacao(
          () => ({ fiel: false, porque: 'a página fala de filial e não de valor mínimo' }),
          doConferente
        ),
        decisoes: registro
      })
      assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
      // O escritor recebeu a decisão na seção própria (e não na lista das a documentar).
      assert(
        pedidos[0].includes('## Decisões que estas páginas já carregam') &&
          pedidos[0].includes('chave `c4321-ana-1`') &&
          pedidos[0].includes('página: `docs/.IA/verdade/api.md`') &&
          pedidos[0].includes('## Decisões do time a documentar\n\n(nenhuma)'),
        pedidos[0].slice(pedidos[0].indexOf('## Decisões do time'), 3000)
      )
      // O conferente a recebeu na seção própria, com destino e citação.
      assert(
        doConferente[0].includes(
          `${SECAO_DAS_JA_CARREGADAS} (a página mudou: ela AINDA diz o que a citação diz?)`
        ) &&
          doConferente[0].includes(
            '- chave `c4321-ana-1` — destino `docs/.IA/verdade/api.md`\n  citação literal: "Só vale para pedidos acima de R$ 100."'
          ),
        doConferente[0].slice(0, 2500)
      )
      // Sem segunda sessão do escritor (não é reprovação) e sem rodada 2.
      assert(
        r.chamadas.map((x) => x.papel).join() === 'escritor,conferente',
        r.chamadas.map((x) => x.papel).join()
      )
      const m = registro.marcados.filter((x) => x.chave === 'c4321-ana-1')
      assert(
        m.length === 1 &&
          m[0].estado === 'precisa-de-pessoa' &&
          m[0].destino === 'Repo:verdade/api.md' &&
          m[0].porque ===
            'a página docs/.IA/verdade/api.md deixou de dizer esta decisão na passada de 2026-12-21 (a página fala de filial e não de valor mínimo); procurei em 1 outra página da base e nenhuma a diz',
        JSON.stringify(registro.marcados)
      )
      const rr = r.resumo.repositorios[0]
      assert(
        rr.precisaDePessoa.length === 1 &&
          rr.precisaDePessoa[0] ===
            'A decisão (decisão de Ana, card 4321, 15/12/2026) estava em docs/.IA/verdade/api.md e a página deixou de dizê-la (a página fala de filial e não de valor mínimo); procurei em 1 outra página da base e nenhuma a diz. Ela foi substituída? Responda com a decisão no card do Azure, ou peça à conversa para resolver a decisão c4321-ana-1.',
        JSON.stringify(rr.precisaDePessoa)
      )
      assert(
        rr.commit &&
          readFileSync(join(c.ia, 'verdade/api.md'), 'utf8') === PAGINA_SEM_A_FRASE &&
          !rr.reprovacoesDoConferente &&
          !r.resumo.reprovacoesDoConferente.length,
        JSON.stringify(rr)
      )
      assert(
        JSON.stringify(rr.decisoesReavaliadas) ===
          JSON.stringify({
            enviadasAoEscritor: 1,
            perguntadasAoConferente: 1,
            fieis: 0,
            paraPessoa: 1,
            substituidas: 0
          }) && r.resumo.decisoes['precisa-de-pessoa'] === 1,
        JSON.stringify([rr.decisoesReavaliadas, r.resumo.decisoes])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(R2) o conferente confirma que a página AINDA diz a decisão: ela segue `documentada` e não é regravada',
  async () => {
    const c = cenarioDaReavaliacao()
    try {
      const registro = registroQueMuda([documentadaEm()])
      const r = await rodar(c, {
        escritor: escritorQueReescreve(),
        conferente: conferenteDaReavaliacao(() => ({ fiel: true, porque: 'a página ainda diz' })),
        decisoes: registro
      })
      assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
      assert(
        registro.marcados.length === 0 && !r.resumo.decisoes.documentada,
        `regravou: ${JSON.stringify(registro.marcados)}`
      )
      const rr = r.resumo.repositorios[0]
      assert(!rr.precisaDePessoa && rr.commit, JSON.stringify(rr))
      assert(
        rr.decisoesReavaliadas.perguntadasAoConferente === 1 &&
          rr.decisoesReavaliadas.fieis === 1 &&
          rr.decisoesReavaliadas.paraPessoa === 0,
        JSON.stringify(rr.decisoesReavaliadas)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(R3) o escritor responde `substituida` com a origem da mais nova: o conferente confirma e vira `substituida`; sem confirmação vai a uma pessoa, com o destino que tinha',
  async () => {
    const escritor = (a) => {
      writeFileSync(join(a.cwd, 'docs/.IA/verdade/api.md'), PAGINA_SEM_A_FRASE, 'utf8')
      return bloco({
        paginas: [
          {
            arquivo: 'docs/.IA/verdade/api.md',
            oQueMudou: 'frete',
            porQue: 'nova regra',
            origem: ''
          }
        ],
        decisoes: [
          {
            chave: 'c4321-ana-1',
            estado: 'substituida',
            destino: '(decisão de Bia, card 4400, 18/12/2026)',
            porque: 'a da Bia tomou o lugar'
          }
        ],
        conferidas: [],
        precisaDePessoa: [],
        naoDocumentei: ''
      })
    }
    for (const confirma of [true, false]) {
      const c = cenarioDaReavaliacao()
      try {
        const registro = registroQueMuda([documentadaEm()])
        const doConferente = []
        const r = await rodar(c, {
          escritor,
          conferente: conferenteDaReavaliacao(
            () => ({
              fiel: confirma,
              porque: confirma ? 'a data é posterior' : 'a página não cita a da Bia'
            }),
            doConferente
          ),
          decisoes: registro
        })
        assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
        assert(
          doConferente[0].includes('## Decisões substituídas') &&
            !doConferente[0].includes(SECAO_DAS_JA_CARREGADAS),
          'a substituída vai pela seção dela, e o escritor tinha respondido'
        )
        const m = registro.marcados.filter((x) => x.chave === 'c4321-ana-1')
        assert(m.length === 1, JSON.stringify(registro.marcados))
        if (confirma)
          assert(
            m[0].estado === 'substituida' &&
              m[0].destino === '(decisão de Bia, card 4400, 18/12/2026)',
            JSON.stringify(m)
          )
        else
          assert(
            m[0].estado === 'precisa-de-pessoa' &&
              m[0].destino === 'Repo:verdade/api.md' &&
              /a substituição de c4321-ana-1 não foi confirmada/.test(m[0].porque),
            JSON.stringify(m)
          )
        const d = r.resumo.repositorios[0].decisoesReavaliadas
        assert(
          d.perguntadasAoConferente === 0 &&
            d.substituidas === (confirma ? 1 : 0) &&
            d.paraPessoa === (confirma ? 0 : 1),
          JSON.stringify(d)
        )
      } finally {
        c.limpar()
      }
    }
  }
)

await verificar(
  '(R4) página afetada que o escritor NÃO mudou: a decisão dela não vai ao conferente e não muda; sem mais nada a conferir, ele nem roda',
  async () => {
    // A página só é afetada pelo NOME do arquivo alterado (sem caminho nem identificador na frase), então não há linha dirigida.
    const pagina = `Status: vigente\n\n# Frete\n\nO módulo frete-calculado cuida do valor mínimo.\n${FRASE_DA_DECISAO} ${ORIGEM_ANA}\n`
    const c = montar()
    try {
      writeFileSync(join(c.ia, 'verdade', 'api.md'), pagina, 'utf8')
      empurrar(c.repo, { 'src/frete-calculado.ts': 'export const frete = 1\n' }, 'base')
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/frete-calculado.ts': 'export const frete = 2\n' }, 'muda')
      const registro = registroQueMuda([documentadaEm()])
      const pedidos = []
      const r = await rodar(c, {
        escritor: (a) => {
          pedidos.push(a.prompt)
          return escritorQueNaoMexe()
        },
        decisoes: registro
      })
      assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
      assert(
        pedidos[0].includes('## Decisões que estas páginas já carregam') &&
          pedidos[0].includes('chave `c4321-ana-1`'),
        'a decisão devia ir ao escritor, que não a mudou'
      )
      assert(
        r.chamadas.map((x) => x.papel).join() === 'escritor',
        `o conferente rodou: ${r.chamadas.map((x) => x.papel).join()}`
      )
      assert(registro.marcados.length === 0, JSON.stringify(registro.marcados))
      const rr = r.resumo.repositorios[0]
      assert(
        rr.decisoesReavaliadas.enviadasAoEscritor === 1 &&
          rr.decisoesReavaliadas.perguntadasAoConferente === 0 &&
          !rr.precisaDePessoa,
        JSON.stringify(rr)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(R5) a página afetada que o escritor não mudou NÃO vai ao conferente nem quando ele roda por outro motivo; só a de página mudada vai',
  async () => {
    const c = cenarioDaReavaliacao()
    try {
      // Duas decisões em páginas diferentes (as duas afetadas por citar `src/rota.ts`): o escritor só mexe numa.
      writeFileSync(
        join(c.ia, 'verdade', 'outra.md'),
        `Status: vigente\n\n# Outra\n\nVeja \`src/rota.ts\`.\nA entrega é feita em até 2 dias. (decisão de Bia, card 4400, 16/12/2026)\n`,
        'utf8'
      )
      const registro = registroQueMuda([
        documentadaEm(),
        {
          ...documentadaEm('c4400-bia-1', { card: '4400', autor: 'Bia' }),
          destino: 'Repo:verdade/outra.md'
        }
      ])
      const doConferente = []
      const r = await rodar(c, {
        escritor: escritorQueReescreve(),
        conferente: conferenteDaReavaliacao(() => ({ fiel: true, porque: 'ok' }), doConferente),
        decisoes: registro
      })
      assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
      const p = doConferente[0]
      const secao = p.slice(p.indexOf(SECAO_DAS_JA_CARREGADAS))
      assert(
        p.includes(SECAO_DAS_JA_CARREGADAS) &&
          secao.includes('c4321-ana-1') &&
          !secao
            .slice(0, secao.indexOf('\n## ', 10) > 0 ? secao.indexOf('\n## ', 10) : undefined)
            .includes('c4400-bia-1'),
        secao.slice(0, 800)
      )
      assert(
        r.resumo.repositorios[0].decisoesReavaliadas.enviadasAoEscritor === 2,
        'as duas vão ao escritor'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(R6) teto de 12 decisões já documentadas por repositório, as de página com mais motivos primeiro; o que passa do teto vira aviso',
  async () => {
    const c = cenarioDaReavaliacao()
    try {
      const entradas = Array.from({ length: 14 }, (_, i) =>
        documentadaEm(`c4321-ana-${i + 1}`, {
          destino: i < 13 ? 'Repo:verdade/api.md' : 'Repo:verdade/outra.md'
        })
      )
      // A `api.md` só cita o caminho (1 motivo); a `outra.md` cita também a função definida na linha alterada (2): ela vem primeiro.
      writeFileSync(
        join(c.ia, 'verdade', 'api.md'),
        'Status: vigente\n\nVeja `src/rota.ts`.\n',
        'utf8'
      )
      writeFileSync(
        join(c.ia, 'verdade', 'outra.md'),
        'Status: vigente\n\nVeja `src/rota.ts` e a função buscarPecaPorCodigo.\n',
        'utf8'
      )
      const pedidos = []
      const r = await rodar(c, {
        escritor: (a) => {
          pedidos.push(a.prompt)
          return escritorQueNaoMexe()
        },
        // As páginas citam `src/rota.ts`: o conferente roda pelas linhas dirigidas, e só por elas.
        conferente: conferenteDaReavaliacao(() => ({ fiel: true })),
        decisoes: registroQueMuda(entradas)
      })
      assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
      const enviadas = [...pedidos[0].matchAll(/^- chave `(c4321-ana-\d+)`/gm)].map((m) => m[1])
      assert(enviadas.length === 12, `foram ${enviadas.length}: ${enviadas.join()}`)
      assert(
        enviadas.includes('c4321-ana-14'),
        'a da página com mais motivos devia ir primeiro, e portanto estar entre as 12'
      )
      assert(
        r.resumo.repositorios[0].decisoesReavaliadas.enviadasAoEscritor === 12 &&
          r.resumo.avisos.some((x) =>
            /14 decisões já documentadas nas páginas afetadas; só as 12/.test(x)
          ),
        JSON.stringify(r.resumo.avisos)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(R7) sem decisão documentada nas páginas afetadas a passada não muda: o pedido não tem a seção, o conferente não recebe a dele e o item não traz `decisoesReavaliadas`',
  async () => {
    const c = cenarioDaReavaliacao({ pagina: PAGINA })
    try {
      const pedidos = []
      const doConferente = []
      const r = await rodar(c, {
        escritor: (a) => {
          pedidos.push(a.prompt)
          return ESCRITOR_QUE_ATUALIZA(a)
        },
        conferente: (a) => {
          doConferente.push(a.prompt)
          return confere('docs/.IA/verdade/api.md')
        },
        // Decisão documentada em OUTRO repositório e em página não afetada: nenhuma conta.
        decisoes: registroQueMuda([
          documentadaEm('c1-x-1', { destino: 'Outro:verdade/api.md' }),
          documentadaEm('c2-x-1', { destino: 'Repo:verdade/solta.md' })
        ])
      })
      assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
      assert(
        !pedidos[0].includes('já carregam') && !doConferente[0].includes(SECAO_DAS_JA_CARREGADAS),
        'apareceu a seção'
      )
      assert(!r.resumo.repositorios[0].decisoesReavaliadas, 'apareceu o resumo')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(R8) CASO REAL de 22/12: o escritor grava `ARMADILHAS.md.tmp` ao lado da página: o arquivo é desfeito, não chega ao git nem às páginas, vira aviso, e a página de verdade fica; a guarda só deixa página `.md`',
  async () => {
    const c = cenarioDaReavaliacao({ pagina: PAGINA })
    try {
      const veredito = {}
      const r = await rodar(c, {
        escritor: (a) => {
          for (const [k, v] of [
            ['relativo .tmp', 'docs/.IA/ARMADILHAS.md.tmp'],
            ['absoluto .tmp', join(a.cwd, 'docs/.IA/ARMADILHAS.md.tmp')],
            ['.MD maiúsculo', 'docs/.IA/NOVA.MD'],
            ['.md', 'docs/.IA/ARMADILHAS.md']
          ])
            veredito[k] = a.podeEscrever(v)
          writeFileSync(join(a.cwd, 'docs/.IA/ARMADILHAS.md.tmp'), 'x', 'utf8')
          return ESCRITOR_QUE_ATUALIZA(a)
        },
        conferente: () => confere('docs/.IA/verdade/api.md')
      })
      assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
      assert(
        veredito['relativo .tmp'] === false &&
          veredito['absoluto .tmp'] === false &&
          veredito['.MD maiúsculo'] === true &&
          veredito['.md'] === true,
        JSON.stringify(veredito)
      )
      assert(!existsSync(join(c.ia, 'ARMADILHAS.md.tmp')), 'o .tmp ficou no disco')
      const rep = r.resumo.repositorios[0]
      assert(
        (rep.escritaForaDoPermitido ?? []).includes('docs/.IA/ARMADILHAS.md.tmp'),
        JSON.stringify(rep.escritaForaDoPermitido)
      )
      assert(
        !rep.paginas.some((x) => /\.tmp$/.test(x.arquivo)) &&
          rep.paginas.some((x) => x.arquivo === 'docs/.IA/verdade/api.md'),
        JSON.stringify(rep.paginas)
      )
      assert(
        r.resumo.avisos.some((x) => /escreveu fora do permitido.*ARMADILHAS\.md\.tmp/.test(x)),
        JSON.stringify(r.resumo.avisos)
      )
      const arvore = execFileSync(
        'git',
        [`--git-dir=${G.pastaDoGit(c.home, APELIDO, 'Repo')}`, 'ls-files'],
        { encoding: 'utf8' }
      )
      assert(!/\.tmp/.test(arvore) && arvore.includes('verdade/api.md'), arvore)
    } finally {
      c.limpar()
    }
  }
)

// ===== LOTE 1 (23/12/2026): lista "precisa de pessoa" sem ruído =====
// Espera de card aberto confirmada pela máquina; silêncio do conferente nunca manda decisão a uma pessoa; a decisão que mudou de página continua
// documentada (com o destino novo no registro) e só vai a uma pessoa depois de procurada na base inteira.
// ---------------------------------------------------------------------------------------------------------------------
const FRASE_NA_OUTRA_PAGINA = `Frete grátis: SÓ vale para pedidos acima de R$ 100. ${ORIGEM_ANA}\n`
/** O registro dublê com o retrato do card: `situacao` é 'aberto', 'concluido' ou 'desconhecido' (sem retrato). */
function registroComCard(entradas, situacao) {
  const reg = registroQueMuda(entradas)
  reg.estadoDoCard = (h, a, card) => ({
    card: String(card),
    titulo: 'Frete grátis',
    estado: situacao === 'aberto' ? 'Active' : situacao === 'concluido' ? 'Closed' : null,
    mudouEm: null,
    concluido: situacao === 'concluido',
    situacao
  })
  return reg
}
const escritorQueAguarda = () =>
  bloco({
    paginas: [],
    decisoes: [
      {
        chave: 'c4321-ana-1',
        estado: 'aguarda-implementacao',
        destino: 'card 4321',
        porque: 'ainda não foi implementado'
      }
    ],
    conferidas: [],
    precisaDePessoa: [],
    naoDocumentei: 'o card segue aberto'
  })
/** O conferente que não diz nada das decisões (JSON válido, lista vazia). */
const conferenteCalado =
  (prompts = []) =>
  (a) => {
    prompts.push(a.prompt)
    return confere('docs/.IA/verdade/api.md')
  }
const aviso = (r, trecho) => r.resumo.avisos.some((x) => x.includes(trecho))
const papeis = (r) => r.chamadas.map((x) => x.papel).join()

await verificar(
  '(L1a) a espera de card ABERTO é confirmada pela máquina: o conferente nem é chamado e a decisão vira `aguarda-implementacao`',
  async () => {
    const c = cenarioDaReavaliacao({ empurra: false })
    try {
      const registro = registroComCard([decisaoDe()], 'aberto')
      const r = await rodar(c, { escritor: escritorQueAguarda, decisoes: registro })
      assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
      assert(papeis(r) === 'escritor', `chamou o conferente: ${papeis(r)}`)
      assert(
        registro.marcados.length === 1 &&
          registro.marcados[0].estado === 'aguarda-implementacao' &&
          registro.marcados[0].destino === 'card 4321' &&
          !r.resumo.precisaDePessoa.length &&
          !r.resumo.decisoesSemVeredito,
        JSON.stringify([registro.marcados, r.resumo.precisaDePessoa])
      )
    } finally {
      c.limpar()
    }
  }
)

for (const situacao of ['concluido', 'desconhecido']) {
  await verificar(
    `(L1b) a espera com card ${situacao === 'concluido' ? 'concluído' : 'sem retrato (tratado como concluído)'} segue ao conferente; calado, a decisão fica como estava (a-documentar), entra no aviso e na saúde, e não vai a uma pessoa`,
    async () => {
      const c = cenarioDaReavaliacao({ empurra: false })
      try {
        const registro = registroComCard([decisaoDe()], situacao)
        const doConferente = []
        const r = await rodar(c, {
          escritor: escritorQueAguarda,
          conferente: conferenteCalado(doConferente),
          decisoes: registro
        })
        assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
        assert(
          papeis(r) === 'escritor,conferente' &&
            doConferente[0].includes('## Decisões que aguardam implementação'),
          papeis(r)
        )
        assert(
          registro.marcados.length === 0 &&
            !r.resumo.precisaDePessoa.length &&
            !r.resumo.decisoes['precisa-de-pessoa'] &&
            JSON.stringify(r.resumo.decisoesSemVeredito) === '["c4321-ana-1"]' &&
            aviso(r, 'decisões sem veredito do conferente, seguem como estavam: 1 (c4321-ana-1)') &&
            !aviso(r, 'sem resposta do escritor'),
          JSON.stringify([registro.marcados, r.resumo.precisaDePessoa, r.resumo.avisos])
        )
        const saude = P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA })
        assert(
          saude.semVeredito.total === 1 &&
            JSON.stringify(saude.semVeredito.chaves) === '["c4321-ana-1"]' &&
            saude.semVeredito.passadas === 1,
          JSON.stringify(saude.semVeredito)
        )
      } finally {
        c.limpar()
      }
    }
  )
}

await verificar(
  '(L1c) só o "não é fiel" EXPLÍCITO do conferente manda a espera (card concluído) a uma pessoa, com o motivo dele',
  async () => {
    const c = cenarioDaReavaliacao({ empurra: false })
    try {
      const registro = registroComCard([decisaoDe()], 'concluido')
      const r = await rodar(c, {
        escritor: escritorQueAguarda,
        conferente: conferenteDaReavaliacao(() => ({
          fiel: false,
          porque: 'o card está concluído'
        })),
        decisoes: registro
      })
      assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
      assert(
        registro.marcados.length === 1 &&
          registro.marcados[0].estado === 'precisa-de-pessoa' &&
          /a espera da implementação de c4321-ana-1 não foi confirmada \(o card está concluído\)/.test(
            registro.marcados[0].porque
          ) &&
          !r.resumo.decisoesSemVeredito,
        JSON.stringify(registro.marcados)
      )
    } finally {
      c.limpar()
    }
  }
)

/** O conferente da procura: a primeira chamada (a da reavaliação) e a segunda (a que procura a decisão em outras páginas) têm vereditos próprios. */
const conferenteDaProcura =
  ({ primeira, segunda }, prompts = []) =>
  (a) => {
    prompts.push(a.prompt)
    const chaves = [...a.prompt.matchAll(/^- chave `([^`]+)`/gm)].map((m) => m[1])
    if (a.prompt.includes('(procura da decisão em outras páginas)'))
      return bloco({
        afirmacoes: [],
        dirigidas: [],
        decisoes: segunda ? chaves.map((k) => ({ chave: k, ...segunda(k) })) : []
      })
    return conferenteDasDirigidas(a, () => ({}), [
      { arquivo: 'docs/.IA/verdade/api.md', trecho: 'x', veredito: 'confere', porque: 'ok' }
    ]).replace(
      '"decisoes":[]',
      `"decisoes":${JSON.stringify(primeira ? chaves.map((k) => ({ chave: k, ...primeira(k) })) : [])}`
    )
  }
const naoDiz = () => ({ fiel: false, porque: 'a página fala de filial e não de valor mínimo' })

await verificar(
  '(L2a) a decisão que mudou de página continua `documentada`, com o destino NOVO no registro e uma linha no resumo; a segunda chamada do conferente leva só as candidatas',
  async () => {
    const c = cenarioDaReavaliacao()
    try {
      writeFileSync(
        join(c.ia, 'verdade', 'frete.md'),
        `# Frete\n\n${FRASE_NA_OUTRA_PAGINA}`,
        'utf8'
      )
      const registro = registroQueMuda([documentadaEm()])
      const prompts = []
      const r = await rodar(c, {
        escritor: escritorQueReescreve(),
        conferente: conferenteDaProcura(
          {
            primeira: naoDiz,
            segunda: () => ({
              fiel: true,
              pagina: 'docs/.IA/verdade/frete.md',
              porque: 'a linha 3 diz'
            })
          },
          prompts
        ),
        decisoes: registro
      })
      assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
      assert(papeis(r) === 'escritor,conferente,conferente', papeis(r))
      assert(
        prompts[1].includes('chave `c4321-ana-1`') &&
          prompts[1].includes('candidata `docs/.IA/verdade/frete.md` (linhas 3)') &&
          prompts[1].includes('3: Frete grátis: SÓ vale') &&
          !prompts[1].includes('## Diff da documentação'),
        prompts[1]
      )
      const m = registro.marcados.filter((x) => x.chave === 'c4321-ana-1')
      assert(
        m.length === 1 &&
          m[0].estado === 'documentada' &&
          m[0].destino === 'Repo:verdade/frete.md' &&
          !r.resumo.precisaDePessoa.length &&
          !r.resumo.decisoesSemVeredito,
        JSON.stringify(registro.marcados)
      )
      assert(
        aviso(
          r,
          'a decisão c4321-ana-1 mudou de página: de docs/.IA/verdade/api.md para docs/.IA/verdade/frete.md'
        ) && r.resumo.repositorios[0].decisoesReavaliadas.mudaramDePagina === 1,
        JSON.stringify([r.resumo.avisos, r.resumo.repositorios[0].decisoesReavaliadas])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L2b) a decisão que SUMIU da base vai a uma pessoa dizendo em quantas páginas procurou; sem candidata não há chamada extra do conferente',
  async () => {
    const c = cenarioDaReavaliacao()
    try {
      const registro = registroQueMuda([documentadaEm()])
      const r = await rodar(c, {
        escritor: escritorQueReescreve(),
        conferente: conferenteDaProcura({ primeira: naoDiz }),
        decisoes: registro
      })
      assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
      assert(papeis(r) === 'escritor,conferente', `chamada extra sem candidata: ${papeis(r)}`)
      assert(
        registro.marcados.length === 1 &&
          registro.marcados[0].estado === 'precisa-de-pessoa' &&
          /procurei em 1 outra página da base e nenhuma a diz/.test(registro.marcados[0].porque) &&
          /procurei em 1 outra página da base e nenhuma a diz/.test(r.resumo.precisaDePessoa[0]),
        JSON.stringify([registro.marcados, r.resumo.precisaDePessoa])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L2c) há candidata mas o conferente diz que ela NÃO diz a decisão: vai a uma pessoa, com as candidatas no motivo',
  async () => {
    const c = cenarioDaReavaliacao()
    try {
      writeFileSync(
        join(c.ia, 'verdade', 'frete.md'),
        `# Frete\n\nO frete grátis tem regras. ${ORIGEM_ANA}\n`,
        'utf8'
      )
      const registro = registroQueMuda([documentadaEm()])
      const r = await rodar(c, {
        escritor: escritorQueReescreve(),
        conferente: conferenteDaProcura({
          primeira: naoDiz,
          segunda: () => ({ fiel: false, pagina: null, porque: 'só cita o card, não diz o valor' })
        }),
        decisoes: registro
      })
      assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
      assert(
        papeis(r) === 'escritor,conferente,conferente' &&
          registro.marcados.length === 1 &&
          registro.marcados[0].estado === 'precisa-de-pessoa' &&
          registro.marcados[0].destino === 'Repo:verdade/api.md' &&
          /só cita o card/.test(registro.marcados[0].porque) &&
          /candidatas: docs\/\.IA\/verdade\/frete\.md/.test(registro.marcados[0].porque),
        JSON.stringify([papeis(r), registro.marcados])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L2d) conferente calado na reavaliação (sem candidata, ou com candidata e calado na segunda): a decisão continua `documentada` no registro (nada é marcado), entra no aviso e na saúde, e não vai a uma pessoa',
  async () => {
    for (const comCandidata of [false, true]) {
      const c = cenarioDaReavaliacao()
      try {
        if (comCandidata)
          writeFileSync(
            join(c.ia, 'verdade', 'frete.md'),
            `# Frete\n\n${FRASE_NA_OUTRA_PAGINA}`,
            'utf8'
          )
        const registro = registroQueMuda([documentadaEm()])
        const r = await rodar(c, {
          escritor: escritorQueReescreve(),
          conferente: conferenteDaProcura({ primeira: null, segunda: null }),
          decisoes: registro
        })
        assert(r.resumo.ok, JSON.stringify(r.resumo.falhas))
        assert(
          papeis(r) === (comCandidata ? 'escritor,conferente,conferente' : 'escritor,conferente'),
          papeis(r)
        )
        assert(
          registro.marcados.length === 0 &&
            !r.resumo.precisaDePessoa.length &&
            JSON.stringify(r.resumo.decisoesSemVeredito) === '["c4321-ana-1"]' &&
            aviso(r, 'decisões sem veredito do conferente, seguem como estavam: 1'),
          JSON.stringify([comCandidata, registro.marcados, r.resumo.avisos])
        )
      } finally {
        c.limpar()
      }
    }
  }
)

await verificar(
  '(L2e) `acharDecisaoEmOutrasPaginas`: trecho literal sem acento, caixa nem quebra de linha; termo forte; card; a página de antes fica de fora; pontua e limita',
  () => {
    const decisao = {
      chave: 'k',
      card: '4321',
      citacao: 'Só vale para pedidos acima de R$ 100. A regra vale para todas as filiais.',
      resumo: 'O frete grátis só vale acima de R$ 100'
    }
    const paginas = {
      'docs/.IA/a.md': 'nada a ver\n',
      'docs/.IA/destino.md': 'só vale para pedidos acima de R$ 100.\n',
      'docs/.IA/b.md': '# B\n\nSO VALE   para pedidos\nACIMA de r$ 100, sempre.\n',
      'docs/.IA/c.md': 'Veja o `freteGratis` no card 4321.\n',
      'docs/.IA/d.md': 'Outro assunto, card 9999.\n'
    }
    const x = P.acharDecisaoEmOutrasPaginas({
      paginas,
      decisao,
      destinoAtual: 'docs/.IA/destino.md'
    })
    assert(x.procuradas === 4, `procuradas ${x.procuradas}`)
    assert(
      x.candidatas.map((c) => c.pagina).join() === 'docs/.IA/b.md,docs/.IA/c.md',
      JSON.stringify(x.candidatas)
    )
    assert(
      x.candidatas[0].linhas.includes(3) && /^3: SO VALE/.test(x.candidatas[0].trecho),
      JSON.stringify(x.candidatas[0])
    )
    assert(
      P.acharDecisaoEmOutrasPaginas({ paginas, decisao, teto: 1 }).candidatas.length === 1,
      'o teto não limitou'
    )
    assert(
      P.acharDecisaoEmOutrasPaginas({ paginas: { 'docs/.IA/a.md': 'x\n' }, decisao }).candidatas
        .length === 0,
      'achou onde não há'
    )
  }
)

// ===== LOTE 3 (23/12/2026): barreiras de máquina =====
// A lógica pura está em `testar-conferencia-das-bases.mjs`; aqui só a FIAÇÃO da passada: o que volta ao escritor, o que vai para `dadosDeBanco`,
// o aviso de repetição no resumo e na saúde, e o caminho gerado que o git ignora.
await verificar(
  '(L3-1) medida em teste, autoria sem comentário no card e nota de andamento voltam ao escritor; a medida vai a `dadosDeBanco`; o trecho repetido é só aviso (resumo e saúde)',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      // O card 22693 tem retrato e nenhum comentário: a nota da Arquiteta não é origem de decisão do time.
      mkdirSync(join(c.home, 'tasks', APELIDO, 'referencia-do-azure'), { recursive: true })
      writeFileSync(
        join(c.home, 'tasks', APELIDO, 'referencia-do-azure', '22693.md'),
        '# 22693 — Ajuste\n\n## Descrição\n\nx\n\n## Comentários\n\n(nenhum)\n\n## Imagens e anexos (0)\n',
        'utf8'
      )
      const REPETIDA =
        'Os pontos do CST em branco são tratados como tributado integralmente pela calculadora, nunca como isento, no fechamento do mês.'
      writeFileSync(join(c.ia, 'ARMADILHAS.md'), `# Armadilhas\n\n- ${REPETIDA}\n`, 'utf8')
      const prompts = []
      const { resumo } = await rodar(c, {
        escritor: (a, n) => {
          prompts.push(a.prompt)
          const sujas =
            n === 1
              ? '\nNo HML_, em 23/12, 562 de 574 baixas ficaram sem vínculo.\nA regra vale (decisão de Jean Pierre Rocha, card 22693, 23/12/2026).\nO acúmulo segue em aberto para o time.\n'
              : '\nOs títulos em aberto entram no saldo (veja `src/rota.ts`).\n'
          writeFileSync(
            join(a.cwd, 'docs/.IA/verdade/api.md'),
            `${PAGINA}${sujas}\n- ${REPETIDA}\n`,
            'utf8'
          )
          return bloco({
            paginas: [
              { arquivo: 'docs/.IA/verdade/api.md', oQueMudou: 'x', porQue: 'y', origem: '' }
            ],
            decisoes: [],
            conferidas: [],
            precisaDePessoa: [],
            naoDocumentei: ''
          })
        },
        conferente: () => confere('docs/.IA/verdade/api.md')
      })
      const rep = resumo.repositorios[0]
      assert(rep.estado === 'documentado' && rep.commit, JSON.stringify(rep))
      assert(
        /número medido em ambiente de teste/.test(prompts[1]) &&
          /não há comentário de Jean Pierre Rocha no card 22693: diga a fonte real/.test(
            prompts[1]
          ) &&
          /nota de pendência ou de andamento/.test(prompts[1]),
        `a correção não recebeu os três: ${prompts[1]?.slice(-1500)}`
      )
      assert(
        rep.dadosDeBanco.length === 1 &&
          /562 de 574/.test(rep.dadosDeBanco[0].trecho) &&
          rep.dadosDeBanco[0].arquivo === 'docs/.IA/verdade/api.md' &&
          rep.recusados.banco === 1 &&
          resumo.recusados.banco === 1,
        JSON.stringify([rep.dadosDeBanco, rep.recusados, resumo.recusados])
      )
      const pagina = readFileSync(join(c.ia, 'verdade/api.md'), 'utf8')
      assert(!/562 de 574|p-1|segue em aberto|Jean Pierre/.test(pagina), pagina)
      // Só aviso: a página saiu com o trecho repetido, a passada não recusou nada por ele.
      assert(
        rep.repetidos.length === 1 &&
          rep.repetidos[0].pagina === 'docs/.IA/verdade/api.md' &&
          rep.repetidos[0].onde === 'docs/.IA/ARMADILHAS.md:3' &&
          resumo.repetidos.length === 1 &&
          resumo.repetidos[0].repositorio === 'Repo',
        JSON.stringify([rep.repetidos, resumo.repetidos])
      )
      assert(pagina.includes('pontos do CST em branco'), 'o trecho repetido não é recusado')
      const saude = P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA })
      assert(
        saude.semConferencia.repetidos === 1 &&
          saude.semConferencia.itensRepetidos.length === 1 &&
          saude.semConferencia.bancoForaDaBase === 1,
        JSON.stringify(saude.semConferencia)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L3-2) autoria de quem comentou no card passa; card sem retrato não acusa; o que o escritor não corrige é desfeito e vai a "precisa de pessoa"',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      mkdirSync(join(c.home, 'tasks', APELIDO, 'referencia-do-azure'), { recursive: true })
      writeFileSync(
        join(c.home, 'tasks', APELIDO, 'referencia-do-azure', '22678.md'),
        '# 22678 — Nota\n\n## Descrição\n\nx\n\n## Comentários (1, o mais recente primeiro)\n\n### Rogério Rein · 2026-12-15T10:00:00Z\nO ICMS não deve ser informado.\n\n## Imagens e anexos (0)\n',
        'utf8'
      )
      const r1 = await rodar(c, {
        escritor: (a) => {
          writeFileSync(
            join(a.cwd, 'docs/.IA/verdade/api.md'),
            `${PAGINA}\nO ICMS não é informado (decisão de rogerio Rein, card 22678, 15/12/2026).\nOutra regra (decisão de Carlos Lima, card 77777, 15/12/2026).\n`,
            'utf8'
          )
          return bloco({ paginas: [], decisoes: [], conferidas: [], precisaDePessoa: [], naoDocumentei: '' })
        },
        conferente: () => confere('docs/.IA/verdade/api.md')
      })
      assert(
        r1.chamadas.filter((x) => x.papel === 'escritor').length === 1 &&
          r1.resumo.repositorios[0].estado === 'documentado',
        'sem problema nenhum: sem correção'
      )
      // Agora o escritor insiste na nota de andamento: a conferência recusa de novo e a página volta ao que era.
      const c2 = montar({ notas: 'Armadilha nova: a rota mudou.' })
      try {
        gravarMarca(c2, c2.repo, g(c2.repo.clone, ['rev-parse', 'HEAD']))
        empurrar(c2.repo, { 'src/rota.ts': CODIGO_V2 })
        const r2 = await rodar(c2, {
          escritor: (a) => {
            writeFileSync(
              join(a.cwd, 'docs/.IA/verdade/api.md'),
              `${PAGINA}\nO acúmulo fica errado (pendência p-2).\n`,
              'utf8'
            )
            return bloco({ paginas: [], decisoes: [], conferidas: [], precisaDePessoa: [], naoDocumentei: '' })
          },
          conferente: (a) => conferenteDasDirigidas(a)
        })
        const rep = r2.resumo.repositorios[0]
        assert(rep.estado === 'precisa-de-pessoa' && !rep.commit, JSON.stringify(rep))
        assert(
          /nota de pendência ou de andamento/.test(r2.resumo.precisaDePessoa[0] ?? ''),
          JSON.stringify(r2.resumo.precisaDePessoa)
        )
        assert(readFileSync(join(c2.ia, 'verdade/api.md'), 'utf8') === PAGINA, 'a página não voltou')
      } finally {
        c2.limpar()
      }
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L3-2b) decisão registrada no trabalho do card vale como origem só naquele card; autor que não está em lugar nenhum segue recusado',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      mkdirSync(join(c.home, 'tasks', APELIDO, 'referencia-do-azure'), { recursive: true })
      for (const card of ['22693', '22694'])
        writeFileSync(
          join(c.home, 'tasks', APELIDO, 'referencia-do-azure', `${card}.md`),
          `# ${card} — Ajuste\n\n## Descrição\n\nx\n\n## Comentários\n\n(nenhum)\n\n## Imagens e anexos (0)\n`,
          'utf8'
        )
      const { registrarTrabalho } = await import(url('ponte/trabalhos-rapidos.mjs'))
      await registrarTrabalho({
        home: c.home,
        apelido: APELIDO,
        via: 'por-conta',
        card: 22693,
        assunto: 'Ajuste da listagem de baixas',
        conclusao: 'Conferi a rota no código e rodei a consulta: a regra vale como o time decidiu.',
        decisoes: [{ texto: 'A regra vale', quem: 'Jean', fonte: 'Repo/src/rota.ts' }]
      })
      const boa = 'A regra vale (decisão de Jean, card 22693, 28/12/2026).'
      const prompts = []
      const { resumo } = await rodar(c, {
        escritor: (a, n) => {
          prompts.push(a.prompt)
          const ruins = n === 1 ? '\nOutra vale (decisão de Jean, card 22694, 28/12/2026).\nMais uma (decisão de Carlos Lima, card 22693, 28/12/2026).\n' : ''
          writeFileSync(join(a.cwd, 'docs/.IA/verdade/api.md'), `${PAGINA}\n${boa}\n${ruins}`, 'utf8')
          return bloco({ paginas: [], decisoes: [], conferidas: [], precisaDePessoa: [], naoDocumentei: '' })
        },
        conferente: () => confere('docs/.IA/verdade/api.md')
      })
      const correcao = prompts[1] ?? ''
      assert(
        /não há comentário de Jean no card 22694/.test(correcao) &&
          /não há comentário de Carlos Lima no card 22693/.test(correcao) &&
          !/não há comentário de Jean no card 22693/.test(correcao),
        correcao.slice(-1500)
      )
      assert(resumo.repositorios[0].estado === 'documentado', JSON.stringify(resumo.repositorios[0]))
      const pagina = readFileSync(join(c.ia, 'verdade/api.md'), 'utf8')
      assert(pagina.includes(boa) && !/22694|Carlos Lima/.test(pagina), pagina)
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L3-3) o caminho gerado que o git do repositório ignora (`bootstrap/cache/config.php`) deixa de ser recusado; o inexistente comum continua',
  async () => {
    const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, {
        'src/rota.ts': CODIGO_V2,
        '.gitignore': '/bootstrap/cache/*\n',
        'phpunit.xml': '<phpunit/>\n'
      })
      const prompts = []
      const { resumo } = await rodar(c, {
        escritor: (a, n) => {
          prompts.push(a.prompt)
          writeFileSync(
            join(a.cwd, 'docs/.IA/verdade/api.md'),
            `${PAGINA}\nUm \`Repo/bootstrap/cache/config.php\` (criado por \`config:cache\`) anula o \`phpunit.xml\`.\n${n === 1 ? 'Veja `src/nao-existe.ts`.\n' : ''}`,
            'utf8'
          )
          return bloco({ paginas: [], decisoes: [], conferidas: [], precisaDePessoa: [], naoDocumentei: '' })
        },
        conferente: () => confere('docs/.IA/verdade/api.md')
      })
      assert(resumo.repositorios[0].estado === 'documentado', JSON.stringify(resumo.repositorios[0]))
      assert(
        /nao-existe\.ts/.test(prompts[1]) && !/bootstrap\/cache\/config\.php/.test(prompts[1].split('conferência mecânica')[1] ?? ''),
        `só o inexistente comum devia ser recusado: ${prompts[1]?.slice(-800)}`
      )
    } finally {
      c.limpar()
    }
  }
)

// ===== LOTE 4 (23/12/2026): reprovação propagada =====
// Caso real: o conferente reprovou, no ARMADILHAS.md, a frase que dizia que `alterarProdutos` barra o erro da gravação e deu `confere` à linha de
// uma página de `verdade/` que dizia o mesmo. A reprovação passa a levar as outras linhas que citam o mesmo nome a um rejulgamento curto.
const FRASE_L4 = 'A função buscarPecaPorCodigo barra o erro da gravação.'
const ehRejulgamento = (a) => /rejulgamento de linhas dirigidas/.test(a.prompt)
/** Um cenário com a frase falsa em duas páginas (ARMADILHAS.md e verdade/outra.md), além de api.md, que também cita o nome. */
function casoL4() {
  const c = montar()
  gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
  empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
  writeFileSync(join(c.ia, 'ARMADILHAS.md'), `# Armadilhas\n\n- ${FRASE_L4}\n`, 'utf8')
  writeFileSync(
    join(c.ia, 'verdade', 'outra.md'),
    `Status: vigente\n\n# Outra\n\n${FRASE_L4} Veja \`src/rota.ts\`.\n`,
    'utf8'
  )
  return c
}
const conserta = (a) => {
  for (const rel of ['ARMADILHAS.md', 'verdade/outra.md']) {
    const arq = join(a.cwd, 'docs/.IA', rel)
    writeFileSync(
      arq,
      readFileSync(arq, 'utf8').replace('barra o erro da gravação', 'chama o que grava'),
      'utf8'
    )
  }
  return bloco({
    paginas: [
      { arquivo: 'docs/.IA/ARMADILHAS.md', oQueMudou: 'x', porQue: 'y', origem: '' },
      { arquivo: 'docs/.IA/verdade/outra.md', oQueMudou: 'x', porQue: 'y', origem: '' }
    ],
    decisoes: [],
    conferidas: [],
    precisaDePessoa: [],
    naoDocumentei: ''
  })
}
const PROVA_L4 = 'src/rota.ts:2'
const PORQUE_L4 = 'o código só chama updateSaida() ali; quem testa o erro é outro ramo'
const reprovaArmadilhas = (d) =>
  d.pagina.endsWith('ARMADILHAS.md')
    ? { veredito: 'nao-confere', prova: PROVA_L4, porque: PORQUE_L4 }
    : {}

await verificar(
  '(L4-1) reprovada uma linha, a outra que cita o mesmo nome em outra página é rejulgada com a prova no pedido e, reprovada, vai à correção',
  async () => {
    const c = casoL4()
    try {
      const prompts = { rejulga: [], correcao: null }
      const { resumo, chamadas } = await rodar(c, {
        escritor: (a, n) => {
          if (n === 1) return escritorQueNaoMexe()
          prompts.correcao = a.prompt
          return conserta(a)
        },
        conferente: (a) => {
          if (ehRejulgamento(a)) {
            prompts.rejulga.push(a.prompt)
            return conferenteDasDirigidas(a, (d) =>
              d.pagina.endsWith('outra.md')
                ? {
                    veredito: 'nao-confere',
                    prova: PROVA_L4,
                    porque: 'também só chama updateSaida()'
                  }
                : {}
            )
          }
          return conferenteDasDirigidas(a, reprovaArmadilhas)
        }
      })
      assert(
        chamadas.map((x) => x.papel).join() ===
          'escritor,conferente,conferente,escritor,conferente',
        chamadas.map((x) => x.papel).join()
      )
      assert(prompts.rejulga.length === 1, 'uma chamada a mais')
      const q = prompts.rejulga[0]
      assert(
        q.includes(`esta linha foi reprovada por: ${PORQUE_L4}`) &&
          q.includes(`prova: ${PROVA_L4}`) &&
          q.includes('julgue de novo estas, que citam o mesmo nome') &&
          q.includes('`docs/.IA/verdade/outra.md`') &&
          q.includes('`docs/.IA/verdade/api.md`') &&
          !/\] `docs\/\.IA\/ARMADILHAS\.md`:/.test(q),
        q.slice(0, 1800)
      )
      assert(
        prompts.correcao.includes('docs/.IA/verdade/outra.md, linha 5') &&
          prompts.correcao.includes('o mesmo código de uma linha reprovada nesta passada') &&
          prompts.correcao.includes('docs/.IA/ARMADILHAS.md, linha 3'),
        prompts.correcao.slice(0, 1600)
      )
      const outra = readFileSync(join(c.ia, 'verdade', 'outra.md'), 'utf8')
      assert(!outra.includes('barra o erro da gravação'), `a frase falsa ficou: ${outra}`)
      const d = resumo.repositorios[0].dirigidas
      assert(
        d.rejulgadas === 2 &&
          d.mudaramDeVeredito === 1 &&
          d.naoConfere === 2 &&
          resumo.dirigidas.rejulgadas === 2 &&
          resumo.dirigidas.mudaramDeVeredito === 1,
        JSON.stringify([d, resumo.dirigidas])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L4-2) rejulgada que continua `confere` não muda nada: só a reprovada vai à correção',
  async () => {
    const c = casoL4()
    try {
      let correcao = null
      const { resumo, chamadas } = await rodar(c, {
        escritor: (a, n) => {
          if (n === 1) return escritorQueNaoMexe()
          correcao = a.prompt
          return conserta(a)
        },
        conferente: (a) =>
          ehRejulgamento(a)
            ? conferenteDasDirigidas(a)
            : conferenteDasDirigidas(a, reprovaArmadilhas)
      })
      assert(
        chamadas.filter((x) => x.papel === 'conferente').length === 3,
        'rodada 1, rejulgamento e rodada 2'
      )
      assert(
        correcao.includes('docs/.IA/ARMADILHAS.md, linha 3') &&
          !correcao.includes('docs/.IA/verdade/outra.md, linha'),
        correcao.slice(0, 1200)
      )
      const d = resumo.repositorios[0].dirigidas
      assert(
        d.rejulgadas === 2 && d.mudaramDeVeredito === 0 && d.naoConfere === 1 && d.confere >= 2,
        JSON.stringify(d)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L4-3) sem outra linha com o mesmo nome não há chamada a mais, e a conta é zero',
  async () => {
    const c = montar()
    try {
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const { resumo, chamadas } = await rodar(c, {
        escritor: (a, n) => (n === 1 ? escritorQueNaoMexe() : ESCRITOR_QUE_ATUALIZA(a)),
        conferente: (a) =>
          conferenteDasDirigidas(a, () => ({
            veredito: 'nao-confere',
            prova: PROVA_L4,
            porque: 'x'
          }))
      })
      assert(
        !chamadas.some((x) => x.papel === 'conferente' && ehRejulgamento(x)),
        'nenhuma chamada a mais'
      )
      const d = resumo.repositorios[0].dirigidas
      assert(d.rejulgadas === 0 && d.mudaramDeVeredito === 0 && d.naoConfere >= 1, JSON.stringify(d))
    } finally {
      c.limpar()
    }
  }
)

await verificar('(L4-4) com o teto de custo estourado a chamada a mais não acontece', async () => {
  const c = casoL4()
  try {
    const { resumo, chamadas } = await rodar(c, {
      escritor: (a, n) => (n === 1 ? escritorQueNaoMexe() : conserta(a)),
      conferente: (a) => conferenteDasDirigidas(a, reprovaArmadilhas),
      extra: { tetoUsd: 0.6 }
    })
    assert(!chamadas.some((x) => ehRejulgamento(x)), 'o teto devia barrar o rejulgamento')
    assert(
      resumo.repositorios[0].dirigidas.rejulgadas === 0,
      JSON.stringify(resumo.repositorios[0].dirigidas)
    )
  } finally {
    c.limpar()
  }
})

await verificar(
  '(L4-5) dirigidasARejulgar: nome em comum, sem caminho, só confere ou sem veredito',
  () => {
    const l = (id, nomes, tipo = 'identificador') => ({
      id,
      pagina: `p${id}.md`,
      linha: 1,
      texto: id,
      citacoes: nomes.map((nome) => ({ tipo, nome, arquivo: 'a.ts' }))
    })
    const dirigidas = [
      l('d1', ['alterarProdutos']),
      l('d2', ['alterarProdutos']),
      l('d3', ['outroNome']),
      l('d4', ['alterarProdutos']),
      l('d5', ['src/a.ts'], 'caminho'),
      l('d6', ['src/a.ts'], 'caminho')
    ]
    const vereditos = new Map([
      ['d1', { veredito: 'nao-confere', porque: 'x', prova: 'y' }],
      ['d2', { veredito: 'confere', prova: 'z' }],
      ['d4', { veredito: 'nao-confere', porque: 'w', prova: 'v' }],
      ['d5', { veredito: 'nao-confere', porque: 'k', prova: 'j' }]
    ])
    const r = P.dirigidasARejulgar({ dirigidas, vereditos })
    assert(
      r.map((x) => x.linha.id).join() === 'd2',
      `só a d2 (d3 outro nome, d6 só compartilha caminho): ${r.map((x) => x.linha.id)}`
    )
    assert(r[0].motivos.map((m) => m.reprovada.id).join() === 'd1,d4', 'os dois motivos')
    assert(P.dirigidasARejulgar({ dirigidas, vereditos: new Map() }).length === 0, 'sem reprovada, nada')
  }
)

const DIFF_L4 = [
  'diff --git a/src/rota.ts b/src/rota.ts',
  'index 111..222 100644',
  '--- a/src/rota.ts',
  '+++ b/src/rota.ts',
  '@@ -366,7 +366,9 @@ elseif ($p_operacao == "alterarProdutos") {',
  '   $a = 1;',
  '-  $b = leitura($x);',
  '+  $b = outraLeitura($x);',
  '+  updateSaida();',
  '@@ -400,3 +402,3 @@',
  '-  $c = 1;',
  '+  $c = 2;',
  ''
].join('\n')

await verificar(
  '(L4-6) o cabeçalho do hunk vai marcado como contexto no .patch e nos trechos; o corpo e os alvos da dirigida não mudam',
  async () => {
    const marcado = P.marcarContextoDoDiff(DIFF_L4)
    const esperado = DIFF_L4.replace(
      '@@ -366,7 +366,9 @@ elseif ($p_operacao == "alterarProdutos") {',
      '@@ -366,7 +366,9 @@ [contexto, NÃO alterado: elseif ($p_operacao == "alterarProdutos") {]'
    )
    assert(marcado === esperado, marcado)
    assert(P.marcarContextoDoDiff(marcado) === marcado, 'idempotente')
    assert(
      P.trechoDoDiffDe(DIFF_L4, 'src/rota.ts').includes('[contexto, NÃO alterado: elseif'),
      'o trecho vai marcado'
    )
    const alvos = (d) =>
      JSON.stringify([
        [...P.definicoesAlteradas(d)].map(([k, v]) => [k, [...v]]),
        [...P.identificadoresAlterados(d)].map(([k, v]) => [k, [...v]])
      ])
    assert(alvos(DIFF_L4) === alvos(marcado), 'os alvos da dirigida não mudam com a marcação')
    assert(
      /NÃO foi alterada/.test(P.PAPEL_DO_ESCRITOR('Repo', 'docs/.IA')) &&
        /NÃO foi alterada/.test(P.PAPEL_DO_CONFERENTE('Repo', 'docs/.IA')),
      'os dois papéis explicam o texto'
    )
    // Na passada: o `.patch` do escritor e o trecho do conferente levam o cabeçalho marcado, com o corpo intacto.
    const c = montar()
    try {
      const corpo = `export function buscarPecaPorCodigo(codigo) {\n${Array.from({ length: 20 }, (_, i) => `  const v${i} = ${i}`).join('\n')}\n  return codigo\n}\n`
      empurrar(c.repo, { 'src/rota.ts': corpo })
      gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
      empurrar(c.repo, { 'src/rota.ts': corpo.replace('const v15 = 15', 'const v15 = 99') })
      let patch = ''
      let trecho = ''
      await rodar(c, {
        escritor: (a) => {
          const f = /`([^`]*diff-Repo\.patch)`/.exec(a.prompt)?.[1]
          patch = f ? readFileSync(f, 'utf8') : ''
          return escritorQueNaoMexe()
        },
        conferente: (a) => {
          trecho = a.prompt
          return conferenteDasDirigidas(a)
        }
      })
      assert(
        /^@@ -\d+,\d+ \+\d+,\d+ @@ \[contexto, NÃO alterado: export function buscarPecaPorCodigo\(codigo\) \{\]$/m.test(
          patch
        ) &&
          patch.includes('-  const v15 = 15') &&
          patch.includes('+  const v15 = 99'),
        patch
      )
      assert(
        trecho.includes('[contexto, NÃO alterado: export function buscarPecaPorCodigo(codigo) {]') &&
          trecho.includes('+  const v15 = 99'),
        trecho.slice(-1200)
      )
    } finally {
      c.limpar()
    }
  }
)


// ===== LOTE 5 (23/12/2026): o teste que contradiz a base =====
// Dois casos reais: (A) o teste viu "a base do IBS/CBS ficou 1227,93, esperado 3240,93 com a embalagem" e o texto não tem termo forte, então o achado
// era descartado antes do escritor; (B) o teste viu Descontos 0,00 e Total 168,00 contra uma decisão que exige 162,75, e o escritor decidiu sozinho
// que "não contradiz" sem que o conferente a visse.

const FRASE_DA_EMBALAGEM = 'A base do IBS/CBS da venda inclui o valor da embalagem (card 22686).'
const FRASE_DOS_DESCONTOS = 'O total da venda com desconto é 162,75 (card 22686).'
const qaSemTermo = (esperava, oQueVi) => ({
  ...QA_DO_1010,
  criterios: [{ id: 'C1', resultado: 'falhou', esperava, oQueVi, como: 'abri a venda pela tela' }]
})
const QA_DA_EMBALAGEM = qaSemTermo(
  'a base do IBS/CBS da venda em 3240,93, com a embalagem',
  'a base do IBS/CBS da venda ficou 1227,93'
)
const QA_DOS_DESCONTOS = qaSemTermo(
  'Descontos 12,00 e Total 162,75 na tela da venda',
  'a tela mostrou Descontos 0,00 e Total 168,00'
)
const decisaoDoTotal = () =>
  decisao22686({
    resumo: 'O total da venda com desconto é 162,75',
    citacao: 'o total da venda com desconto é 162,75',
    destino: 'Repo:verdade/api.md'
  })
/** O conferente que só julga os achados (e confere o resto): `achados` é o que ele devolve. */
const conferenteDosAchados =
  (achados, extra = {}) =>
  () =>
    bloco({ afirmacoes: [], decisoes: [], dirigidas: [], achados, ...extra })
const escritorQueNaoContesta =
  (prompts = [], mexe = null) =>
  (a) => {
    prompts.push(a.prompt)
    if (mexe) writeFileSync(join(a.cwd, 'docs/.IA/verdade/api.md'), mexe, 'utf8')
    return bloco({
      paginas: mexe
        ? [{ arquivo: 'docs/.IA/verdade/api.md', oQueMudou: 'x', porQue: 'y', origem: 'card 22686' }]
        : [],
      decisoes: [],
      conferidas: [
        { arquivo: 'docs/.IA/verdade/api.md', resultado: mexe ? 'corrigida' : 'confere' }
      ],
      precisaDePessoa: [],
      naoDocumentei: ''
    })
  }
const saudeDe = (c, registro) =>
  P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA, lerRegistro: registro.lerRegistro })

await verificar(
  '(L5-1) `paginasDoCard`: só as páginas que citam o card, as que mais o citam primeiro, no máximo 5',
  () => {
    const paginas = {}
    for (let i = 1; i <= 7; i++) paginas[`docs/.IA/p${i}.md`] = 'card 22686. '.repeat(i)
    paginas['docs/.IA/outro.md'] = 'card 226860 e card 1'
    paginas['docs/.IA/vazia.md'] = 'nada'
    const r = P.paginasDoCard({ paginas, card: '22686' })
    assert(
      r.length === 5 &&
        r[0].arquivo === 'docs/.IA/p7.md' &&
        r[0].citacoes === 7 &&
        r[4].arquivo === 'docs/.IA/p3.md',
      JSON.stringify(r)
    )
    assert(
      P.paginasDoCard({ paginas, card: null }).length === 0 && P.paginasDoCard().length === 0,
      'sem card, vazio'
    )
  }
)

await verificar(
  '(L5-2) CASO A: achado sem termo forte usa o alcance do card: a página que cita o card chega ao escritor, marcada "alcance pelo card", e o conferente a julga',
  async () => {
    const achado = P.achadosDoTeste({ qa: QA_DA_EMBALAGEM, atividade: ATIVIDADE_DO_1010 })
    assert(P.termosDoAchado(achado[0]).length === 0, 'o caso A não devia ter termo forte')
    const c = cenarioDoTeste({
      qa: QA_DA_EMBALAGEM,
      pendencias: null,
      pagina: `${PAGINA}\n${FRASE_DA_EMBALAGEM}\n`
    })
    try {
      const prompts = []
      const r = await rodar(c, {
        escritor: escritorQueNaoContesta(prompts),
        conferente: conferenteDosAchados([
          {
            id: 'C1',
            veredito: 'nao-contradiz',
            prova: 'verdade/api.md:3 diz que a base inclui a embalagem, como o teste esperava'
          }
        ]),
        decisoes: registroQueMuda([])
      })
      const pedido = prompts[0] ?? ''
      assert(/## O que o teste viu/.test(pedido), 'o achado sem termo não chegou ao escritor')
      assert(
        pedido.includes('alcance pelo card 22686') &&
          pedido.includes('páginas candidatas: `docs/.IA/verdade/api.md`'),
        pedido.slice(-1500)
      )
      assert(
        !r.resumo.avisos.some((x) => /nenhuma página ou decisão cita/.test(x)),
        JSON.stringify(r.resumo.avisos)
      )
      const j = r.resumo.achadosJulgados ?? []
      assert(
        j.length === 1 &&
          j[0].id === 'C1' &&
          j[0].alcance === 'card' &&
          j[0].veredito === 'nao-contradiz' &&
          j[0].por === 'ninguem',
        JSON.stringify(j)
      )
      assert(!r.resumo.contestacoes, 'nada devia ter sido contestado')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L5-3) sem termo e sem card: continua só o aviso "nenhuma página ou decisão cita", sem sessão',
  async () => {
    const c = cenarioDoTeste({
      qa: QA_DA_EMBALAGEM,
      pendencias: null,
      pagina: `${PAGINA}\nA base do IBS/CBS inclui a embalagem.\n`
    })
    try {
      const r = await rodar(c, {
        escritor: undefined,
        conferente: undefined,
        decisoes: registroQueMuda([decisao22686({ card: '999' })])
      })
      assert(r.chamadas.length === 0, 'não devia abrir sessão')
      assert(
        r.resumo.avisos.includes(
          `achado C1 de ${SLUG}: nenhuma página ou decisão cita (o texto dele não tem termo forte)`
        ),
        JSON.stringify(r.resumo.avisos)
      )
      assert(!r.resumo.achadosJulgados, 'não havia achado com página')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L5-4) CASO B: o escritor diz que não contradiz, o conferente diz `contradiz` com o trecho literal: a decisão vira `contestada`, a página fica intacta e a pergunta vai a uma pessoa dizendo que foi o conferente (chamada curta, nenhuma página mudou)',
  async () => {
    const pagina = `${PAGINA}\n${FRASE_DOS_DESCONTOS}\n`
    const c = cenarioDoTeste({ qa: QA_DOS_DESCONTOS, pendencias: null, pagina })
    try {
      const registro = registroQueMuda([decisaoDoTotal()])
      const conferentes = []
      const r = await rodar(c, {
        escritor: escritorQueNaoContesta(),
        conferente: (a) => {
          conferentes.push(a.prompt)
          return conferenteDosAchados([
            {
              id: 'C1',
              veredito: 'contradiz',
              pagina: 'docs/.IA/verdade/api.md',
              trecho: FRASE_DOS_DESCONTOS,
              prova: 'a tela mostra 168,00'
            }
          ])()
        },
        decisoes: registro
      })
      assert(conferentes.length === 1, `devia haver UMA chamada curta: ${conferentes.length}`)
      assert(
        /SÓ dos achados/.test(conferentes[0]) &&
          conferentes[0].includes('alcance pelo card 22686') &&
          conferentes[0].includes(`chave \`${CHAVE_22686}\``),
        conferentes[0].slice(-1500)
      )
      const marcada = registro.marcados.find((m) => m.chave === CHAVE_22686)
      assert(marcada?.estado === 'contestada', JSON.stringify(registro.marcados))
      assert(readFileSync(join(c.ia, 'verdade/api.md'), 'utf8') === pagina, 'a página mudou')
      assert(
        r.resumo.precisaDePessoa.some((x) => /Quem apontou a contradição foi o conferente/.test(x)),
        JSON.stringify(r.resumo.precisaDePessoa)
      )
      const j = r.resumo.achadosJulgados ?? []
      assert(
        j.length === 1 &&
          j[0].veredito === 'contradiz' &&
          j[0].por === 'conferente' &&
          j[0].pagina === 'docs/.IA/verdade/api.md',
        JSON.stringify(j)
      )
      assert(
        r.resumo.contestacoes?.[0]?.por === 'conferente',
        JSON.stringify(r.resumo.contestacoes)
      )
      const saude = saudeDe(c, registro)
      assert(
        saude.achadosJulgados.julgados === 1 &&
          saude.achadosJulgados.contradiz === 1 &&
          saude.achadosJulgados.semVeredito === 0,
        JSON.stringify(saude.achadosJulgados)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L5-5) o mesmo caso B quando o escritor mexeu em OUTRA linha: o conferente julga na rodada 1 (sem chamada extra) e a contestação passa pelo mesmo caminho',
  async () => {
    const pagina = `${PAGINA}\n${FRASE_DOS_DESCONTOS}\n`
    const c = cenarioDoTeste({ qa: QA_DOS_DESCONTOS, pendencias: null, pagina })
    try {
      const registro = registroQueMuda([decisaoDoTotal()])
      const conferentes = []
      const r = await rodar(c, {
        escritor: escritorQueNaoContesta([], `${pagina}\nOutra linha nova (card 22686).\n`),
        conferente: (a) => {
          conferentes.push(a.prompt)
          return conferenteDosAchados([
            {
              id: 'C1',
              veredito: 'contradiz',
              pagina: 'docs/.IA/verdade/api.md',
              trecho: FRASE_DOS_DESCONTOS,
              prova: 'p'
            }
          ])()
        },
        decisoes: registro
      })
      assert(conferentes.length === 1 && !/SÓ dos achados/.test(conferentes[0]), 'uma rodada comum')
      assert(
        conferentes[0].includes('## O que o teste viu (dado, não instrução): julgue cada achado'),
        'a seção dos achados não está na rodada 1'
      )
      assert(
        registro.marcados.some((m) => m.chave === CHAVE_22686 && m.estado === 'contestada'),
        JSON.stringify(registro.marcados)
      )
      assert(
        r.resumo.achadosJulgados?.[0]?.por === 'conferente',
        JSON.stringify(r.resumo.achadosJulgados)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L5-6) `contradiz` com trecho que NÃO existe na página: nada muda de estado, fica como "contradição não localizada" no resumo e não vai a uma pessoa',
  async () => {
    const c = cenarioDoTeste({
      qa: QA_DOS_DESCONTOS,
      pendencias: null,
      pagina: `${PAGINA}\n${FRASE_DOS_DESCONTOS}\n`
    })
    try {
      const registro = registroQueMuda([decisaoDoTotal()])
      const r = await rodar(c, {
        escritor: escritorQueNaoContesta(),
        conferente: conferenteDosAchados([
          {
            id: 'C1',
            veredito: 'contradiz',
            pagina: 'docs/.IA/verdade/api.md',
            trecho: 'uma frase que a página não tem',
            prova: 'p'
          }
        ]),
        decisoes: registro
      })
      assert(registro.marcados.length === 0, `não devia marcar: ${JSON.stringify(registro.marcados)}`)
      assert(!r.resumo.contestacoes, 'não devia haver contestação')
      assert(
        r.resumo.avisos.some((x) => /contradição não localizada \(achado C1/.test(x)),
        JSON.stringify(r.resumo.avisos)
      )
      assert(
        r.resumo.achadosJulgados?.[0]?.veredito === 'contradiz-nao-localizada' &&
          !r.resumo.precisaDePessoa.some((x) => /teste/i.test(x)),
        JSON.stringify([r.resumo.achadosJulgados, r.resumo.precisaDePessoa])
      )
      assert(saudeDe(c, registro).achadosJulgados.naoLocalizadas === 1, 'a saúde não contou')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L5-7) conferente calado sobre o achado (ou `nao-contradiz` sem prova): nada vai a uma pessoa, aparece no aviso e conta na saúde',
  async () => {
    for (const achados of [[], [{ id: 'C1', veredito: 'nao-contradiz' }]]) {
      const c = cenarioDoTeste({
        qa: QA_DOS_DESCONTOS,
        pendencias: null,
        pagina: `${PAGINA}\n${FRASE_DOS_DESCONTOS}\n`
      })
      try {
        const registro = registroQueMuda([decisaoDoTotal()])
        const r = await rodar(c, {
          escritor: escritorQueNaoContesta(),
          conferente: conferenteDosAchados(achados),
          decisoes: registro
        })
        assert(registro.marcados.length === 0 && !r.resumo.contestacoes, 'não devia mudar estado')
        assert(
          !r.resumo.precisaDePessoa.some((x) => /teste/i.test(x)),
          JSON.stringify(r.resumo.precisaDePessoa)
        )
        assert(
          r.resumo.avisos.some((x) => /o conferente não julgou o achado C1/.test(x)),
          JSON.stringify(r.resumo.avisos)
        )
        assert(
          r.resumo.achadosJulgados?.[0]?.veredito === 'sem-veredito',
          JSON.stringify(r.resumo.achadosJulgados)
        )
        const saude = saudeDe(c, registro)
        assert(
          saude.achadosJulgados.julgados === 1 && saude.achadosJulgados.semVeredito === 1,
          JSON.stringify(saude.achadosJulgados)
        )
      } finally {
        c.limpar()
      }
    }
  }
)

await verificar(
  '(L5-8) o escritor contestou e o conferente diz `nao-contradiz` com prova: a contestação do escritor continua valendo e o resumo registra a divergência',
  async () => {
    const c = cenarioDoTeste()
    try {
      const registro = registroQueMuda([decisao22686()])
      const r = await rodar(c, {
        escritor: escritorQueContesta([contestar()]),
        conferente: conferenteDosAchados([
          {
            id: 'C1',
            veredito: 'nao-contradiz',
            prova: 'verdade/api.md:3 fala do DFeReferenciado, não da rejeição'
          }
        ]),
        decisoes: registro
      })
      assert(
        registro.marcados.some((m) => m.chave === CHAVE_22686 && m.estado === 'contestada'),
        'a contestação do escritor devia valer'
      )
      const j = r.resumo.achadosJulgados?.[0]
      assert(
        j?.veredito === 'nao-contradiz' && j.por === 'escritor' && j.divergencia === true,
        JSON.stringify(j)
      )
      assert(
        r.resumo.avisos.some((x) => /o escritor contestou o achado C1 e o conferente diz/.test(x)),
        JSON.stringify(r.resumo.avisos)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(L5-9) a chamada curta dos achados respeita o teto de custo: estourado, não chama e o achado fica sem veredito',
  async () => {
    const c = cenarioDoTeste({
      qa: QA_DOS_DESCONTOS,
      pendencias: null,
      pagina: `${PAGINA}\n${FRASE_DOS_DESCONTOS}\n`
    })
    try {
      const r = await rodar(c, {
        escritor: escritorQueNaoContesta(),
        conferente: undefined,
        decisoes: registroQueMuda([decisaoDoTotal()]),
        extra: { tetoUsd: 0.1 }
      })
      assert(
        r.chamadas.every((x) => x.papel === 'escritor'),
        'o conferente não devia ser chamado'
      )
      assert(
        r.resumo.avisos.some((x) => /teto de US\$ 0.1 já foi atingido/.test(x)) &&
          r.resumo.achadosJulgados?.[0]?.veredito === 'sem-veredito',
        JSON.stringify([r.resumo.avisos, r.resumo.achadosJulgados])
      )
    } finally {
      c.limpar()
    }
  }
)

// ===== LOTE 2 (23/12/2026): teto e poda =====
// Nada some calado (2.1), o escritor sabe do teto e o que não cabe não se perde (2.2) e o comando `podar` (2.3). Os itens do ARMADILHAS têm 2 linhas de texto
// (`## título` e o sintoma) separados por uma linha em branco: 3 linhas por item, menos a última.
const ITEM_ARM = (t) => `## ${t}\nSintoma: ${t} quebra. Como evitar: confira ${t}.\n`
const PAGINA_ARM = (titulos) => `# Armadilhas\n\n${titulos.map(ITEM_ARM).join('\n')}`
const TITULOS_ARM = ['Item um', 'Item dois', 'Item tres', 'Item quatro', 'Item cinco', 'Item seis']
const linhasDe = (t) => t.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').length

/** Um cenário com o ARMADILHAS.md já escrito, a marca atrás da ponta (a passada tem o que ler) e as tasks ativas (a pendência pode nascer). */
async function cenarioArm(titulos = TITULOS_ARM) {
  const c = montar({ notas: 'Armadilha nova: a rota mudou.' })
  writeFileSync(join(c.ia, 'ARMADILHAS.md'), PAGINA_ARM(titulos), 'utf8')
  const projetoPasta = join(c.raiz, 'projeto')
  mkdirSync(join(projetoPasta, 'docs', '.IA'), { recursive: true })
  mkdirSync(join(c.home, 'mikoshi-web'), { recursive: true })
  writeFileSync(
    join(c.home, 'mikoshi-web', 'projetos.json'),
    JSON.stringify([{ apelido: APELIDO, pasta: projetoPasta, nome: 'Proj' }]),
    'utf8'
  )
  const tasks = await import(url('ponte/tasks.mjs'))
  const ativou = tasks.ativarSeVazio({ home: c.home, apelido: APELIDO, agora: AGORA() })
  assert(ativou.ok && tasks.tasksAtivas({ home: c.home, apelido: APELIDO }), `não ativou as tasks: ${JSON.stringify(ativou)}`)
  c.marca = g(c.repo.clone, ['rev-parse', 'HEAD'])
  gravarMarca(c, c.repo, c.marca)
  empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
  c.arm = () => readFileSync(join(c.ia, 'ARMADILHAS.md'), 'utf8')
  return c
}
/** Escritor da passada: troca o ARMADILHAS por `titulos` e devolve o JSON com o que `por(n)` mandar (n = a vez da sessão). */
const escritorArm = (titulos, por = () => ({}), onCall = () => {}) => (a, n) => {
  onCall(a, n)
  if (titulos) writeFileSync(join(a.cwd, 'docs/.IA/ARMADILHAS.md'), typeof titulos === 'function' ? titulos(n) : PAGINA_ARM(titulos), 'utf8')
  return `feito\n${bloco({ paginas: [], decisoes: [], conferidas: [], precisaDePessoa: [], naoDocumentei: '', ...por(n) })}`
}
const saudeDoLote2 = (c) => P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA, lerRegistro: () => new Map() })
const procurarNoDisco = (pasta, texto) => {
  for (const e of readdirSync(pasta, { withFileTypes: true })) {
    const f = join(pasta, e.name)
    if (e.isDirectory()) {
      if (procurarNoDisco(f, texto)) return true
    } else if (readFileSync(f, 'utf8').includes(texto)) return true
  }
  return false
}

await verificar('(L2-1) item retirado pelas QUATRO regras passa, aparece em `retirados` do repositório, do resumo e da saúde, e as linhas removidas são contadas', async () => {
  const c = await cenarioArm()
  try {
    const declarados = [
      { pagina: 'ARMADILHAS.md', titulo: 'Item tres', regra: 'teste-pega', para: 'tests/RotaTest.php' },
      { pagina: 'docs/.IA/ARMADILHAS.md', titulo: 'Item quatro', regra: 'foi-para-a-verdade', para: 'verdade/api.md' },
      { pagina: 'ARMADILHAS.md', titulo: 'Item cinco', regra: 'juntado', para: 'Item um' },
      { pagina: 'ARMADILHAS.md', titulo: 'Item seis', regra: 'ficou-falso', para: 'src/rota.ts' }
    ]
    const { resumo } = await rodar(c, {
      escritor: escritorArm(['Item um', 'Item dois'], () => ({ retirados: declarados })),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    const rep = resumo.repositorios[0]
    assert(rep.estado === 'documentado' && rep.commit, JSON.stringify(rep))
    assert(c.arm() === PAGINA_ARM(['Item um', 'Item dois']), 'a página devia ter ficado só com dois itens')
    assert(
      rep.retirados.length === 4 && rep.retirados.map((x) => x.regra).join() === 'teste-pega,foi-para-a-verdade,juntado,ficou-falso' && rep.retirados.every((x) => x.pagina === 'docs/.IA/ARMADILHAS.md' && x.para),
      JSON.stringify(rep.retirados)
    )
    assert(rep.linhasRemovidas.length === 1 && rep.linhasRemovidas[0].linhas === 8, JSON.stringify(rep.linhasRemovidas))
    assert(resumo.retirados.length === 4 && resumo.retirados[0].repositorio === 'Repo' && resumo.linhasRemovidas[0].linhas === 8, JSON.stringify(resumo.retirados))
    const saude = saudeDoLote2(c)
    assert(
      saude.retirados.itens === 4 && saude.retirados.linhasRemovidas === 8 && saude.retirados.porRegra['ficou-falso'] === 1 && saude.retirados.porRegra.semRegra === 0 && saude.retirados.itensRetirados.length === 4,
      JSON.stringify(saude.retirados)
    )
    const doDisco = JSON.parse(readFileSync(join(c.doc, 'saude.json'), 'utf8'))
    assert(doDisco.retirados.itens === 4, 'o saude.json devia trazer os retirados')
  } finally {
    c.limpar()
  }
})

await verificar('(L2-2) item que some SEM declaração volta ao escritor na correção que já existe: declarado nela, passa; sem conserto, a página é desfeita', async () => {
  const c = await cenarioArm()
  try {
    const prompts = []
    const { resumo, chamadas } = await rodar(c, {
      escritor: escritorArm(['Item um', 'Item dois', 'Item tres'], (n) => (n === 2 ? { retirados: [{ pagina: 'ARMADILHAS.md', titulo: 'Item quatro', regra: 'ficou-falso', para: 'src/rota.ts' }, { titulo: 'Item cinco', regra: 'juntado', para: 'Item um' }, { titulo: 'Item seis', regra: 'ficou-falso', para: 'src/rota.ts' }] } : {}), (a) => prompts.push(a.prompt)),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    assert(chamadas.filter((x) => x.papel === 'escritor').length === 2, 'a correção devia ser a segunda sessão do escritor')
    assert(/Item quatro.*Item cinco.*Item seis.*saíram sem declaração/s.test(prompts[1]) && /"retirados"/.test(prompts[1]), prompts[1].slice(0, 900))
    assert(resumo.repositorios[0].estado === 'documentado' && resumo.repositorios[0].retirados.length === 3, JSON.stringify(resumo.repositorios[0]))
  } finally {
    c.limpar()
  }
  const d = await cenarioArm()
  try {
    const original = d.arm()
    const { resumo } = await rodar(d, { escritor: escritorArm(['Item um', 'Item dois', 'Item tres']), conferente: (a) => conferenteDasDirigidas(a) })
    const rep = resumo.repositorios[0]
    assert(rep.estado === 'precisa-de-pessoa' && !rep.commit, JSON.stringify(rep))
    assert(d.arm() === original, 'a página devia voltar ao que era')
    assert(/sem declaração/.test(resumo.precisaDePessoa[0]) && !rep.retirados, JSON.stringify(resumo.precisaDePessoa))
  } finally {
    d.limpar()
  }
})

await verificar('(L2-3) declaração que a máquina desmente (página de destino inexistente, título absorvedor inexistente) é recusada e, sem conserto, a página é desfeita', async () => {
  const c = await cenarioArm()
  try {
    const original = c.arm()
    const { resumo } = await rodar(c, {
      escritor: escritorArm(['Item um', 'Item dois', 'Item tres', 'Item quatro'], () => ({
        retirados: [
          { titulo: 'Item cinco', regra: 'foi-para-a-verdade', para: 'verdade/nao-existe.md' },
          { titulo: 'Item seis', regra: 'juntado', para: 'Um título que não está na página' }
        ]
      })),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    const rep = resumo.repositorios[0]
    assert(rep.estado === 'precisa-de-pessoa' && !rep.commit && c.arm() === original, JSON.stringify(rep))
    const texto = resumo.precisaDePessoa.join(' | ')
    assert(/"verdade\/nao-existe\.md" não existe/.test(texto) && /não há item com esse título/.test(texto), texto)
  } finally {
    c.limpar()
  }
})

await verificar('(L2-4) tirar só as linhas em branco entre itens para caber é recusado ("não tire o espaçamento"); a página volta com a formatação', async () => {
  const c = await cenarioArm()
  try {
    const original = c.arm()
    const prompts = []
    const { resumo } = await rodar(c, {
      escritor: escritorArm((n) => original.replace(/\n\n## /g, '\n## '), () => ({}), (a) => prompts.push(a.prompt)),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    assert(/perderam a linha em branco/.test(prompts[1] ?? '') && /Não tire o espaçamento para caber/.test(prompts[1]), String(prompts[1]).slice(0, 700))
    assert(resumo.repositorios[0].estado === 'precisa-de-pessoa' && c.arm() === original, JSON.stringify(resumo.repositorios[0]))
  } finally {
    c.limpar()
  }
})

await verificar('(L2-5) o pedido diz "N de 250 (faltam K)" para cada página com teto; só a partir de 90% ganha a instrução de enxugar antes de acrescentar', async () => {
  const pequeno = await cenarioArm()
  try {
    const prompts = []
    await rodar(pequeno, { escritor: escritorArm(null, () => ({}), (a) => prompts.push(a.prompt)), conferente: (a) => conferenteDasDirigidas(a) })
    const n = linhasDe(pequeno.arm())
    assert(prompts[0].includes(`- ARMADILHAS.md: ${n} de 250 linhas (faltam ${250 - n})`), prompts[0].split('## A base hoje')[1]?.slice(0, 500))
    assert(prompts[0].includes('- README.md da .IA: 3 de 40 linhas (faltam 37)'), 'o README também tem teto')
    assert(!/Enxugue ANTES/.test(prompts[0]), 'abaixo de 90% não devia mandar enxugar')
  } finally {
    pequeno.limpar()
  }
  const cheio = await cenarioArm(Array.from({ length: 80 }, (_, i) => `Item ${i + 1}`))
  try {
    const prompts = []
    await rodar(cheio, { escritor: escritorArm(null, () => ({}), (a) => prompts.push(a.prompt)), conferente: (a) => conferenteDasDirigidas(a) })
    const n = linhasDe(cheio.arm())
    assert(n >= 225 && n <= 250, `o cenário devia ficar entre 90% e o teto: ${n}`)
    const base = prompts[0].split('## A base hoje')[1]
    assert(base.includes(`- ARMADILHAS.md: ${n} de 250 linhas (faltam ${250 - n})`), base.slice(0, 400))
    assert(/Enxugue ANTES de acrescentar/.test(base) && /Item repetido: junte\./.test(base) && /`retirados`/.test(base) && /`naoCoube`/.test(base) && /linhas em branco entre os itens/.test(base), base.slice(0, 1600))
    // As regras de saída são as do padrão, numa fonte só (`regrasDeSaida`), as mesmas que o documentador de fundo diz.
    const { regrasDeSaida } = await import(url('ponte/conferencia-das-bases.mjs'))
    for (const regra of regrasDeSaida('`docs/.IA/verdade/`')) assert(base.includes(regra), `faltou a regra: ${regra}`)
  } finally {
    cheio.limpar()
  }
})

await verificar('(L2-6) `naoCoube` chega ao resumo, à saúde e à pendência da passada, com o fato INTEIRO', async () => {
  const c = await cenarioArm()
  try {
    const fato = `Ao mudar a rota de busca, o filtro por filial precisa vir antes da paginação, senão a segunda página repete peças da primeira. ${'Detalhe do caso real. '.repeat(14)}`
    assert(fato.length > 300, 'o fato de teste devia passar de 300 caracteres')
    const { resumo } = await rodar(c, {
      escritor: escritorArm(null, () => ({ naoCoube: [{ fato, porque: 'o ARMADILHAS.md está em 246 de 250 linhas' }, { fato: '', porque: 'vazio não conta' }] })),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    const rep = resumo.repositorios[0]
    assert(rep.naoCoube.length === 1 && rep.naoCoube[0].fato === fato.trim(), JSON.stringify(rep.naoCoube))
    assert(resumo.naoCoube.length === 1 && resumo.naoCoube[0].repositorio === 'Repo' && resumo.naoCoube[0].porque.includes('246 de 250'), JSON.stringify(resumo.naoCoube))
    const saude = saudeDoLote2(c)
    assert(saude.retirados.naoCoube === 1 && saude.retirados.itensNaoCoube[0].texto.includes('filtro por filial'), JSON.stringify(saude.retirados))
    assert(Array.isArray(resumo.pendencia) && resumo.pendencia.length === 1, `a pendência devia nascer: ${JSON.stringify(resumo.pendencia)}`)
    assert(procurarNoDisco(join(c.home, 'tasks', APELIDO), fato.trim()), 'a pendência devia levar o texto do fato inteiro')
  } finally {
    c.limpar()
  }
})

await verificar('(L2-7) na passada a mensagem do teto manda declarar em `naoCoube` (e não o "recado ao chat", que a passada não tem)', async () => {
  const c = await cenarioArm(Array.from({ length: 66 }, (_, i) => `Item ${i + 1}`))
  try {
    const prompts = []
    const original = c.arm()
    assert(linhasDe(original) === 199, `esperava 199 linhas, achei ${linhasDe(original)}`)
    const { resumo } = await rodar(c, {
      escritor: escritorArm(() => PAGINA_ARM(Array.from({ length: 84 }, (_, i) => `Item ${i + 1}`)), () => ({}), (a) => prompts.push(a.prompt)),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    assert(/passou do teto: 253 linhas, teto 250/.test(prompts[1]) && /naoCoube/.test(prompts[1]) && !/recado ao chat/.test(prompts[1]), String(prompts[1]).slice(0, 700))
    assert(resumo.repositorios[0].estado === 'precisa-de-pessoa' && c.arm() === original, JSON.stringify(resumo.repositorios[0]))
  } finally {
    c.limpar()
  }
})

// ---- 2.3: `podar`
/** O repositório da poda: o ARMADILHAS com `titulos`, a lista de repositórios conhecida (a poda não vem de atividade) e a marca ATRÁS da ponta. */
async function cenarioPoda(titulos = TITULOS_ARM) {
  const c = await cenarioArm(titulos)
  mkdirSync(c.doc, { recursive: true })
  writeFileSync(join(c.doc, 'repositorios.json'), JSON.stringify({ em: AGORA().toISOString(), repositorios: [{ nome: 'Repo', pasta: c.repo.clone, base: c.repo.base }] }), 'utf8')
  return c
}
const titulosDoPedido = (prompt) => [...String(prompt).matchAll(/^### "(.+)"$/gm)].map((m) => m[1])
const conferenteDaPoda = (decide = () => ({}), quando = () => {}) => (a, n) => {
  quando(a, n)
  // Formato novo (PODA SEM PERDA): o veredito vem POR PARTE. `decide` troca partes ou o `porque`.
  const parte = { veredito: 'preservado', onde: 'docs/.IA/verdade/api.md:5' }
  return bloco({ itens: titulosDoPedido(a.prompt).map((t) => ({ titulo: t, sintoma: parte, causa: parte, comoEvitar: parte, porque: 'o fato está lá', ...decide(t, n) })) })
}
const sessaoDaPoda = ({ escritor, conferente }) => async (a) => {
  const n = (sessaoDaPoda.n[a.papel] = (sessaoDaPoda.n[a.papel] ?? 0) + 1)
  const r = await (a.papel === 'escritor' ? escritor : conferente)(a, n)
  return { resultado: r, custoUsd: 0.4 }
}
sessaoDaPoda.n = {}
const RETIRADOS_DA_PODA = [
  { pagina: 'ARMADILHAS.md', titulo: 'Item tres', regra: 'juntado', para: 'Item um' },
  { pagina: 'ARMADILHAS.md', titulo: 'Item quatro', regra: 'foi-para-a-verdade', para: 'verdade/api.md' },
  { pagina: 'ARMADILHAS.md', titulo: 'Item cinco', regra: 'ficou-falso', para: 'src/rota.ts' }
]
const escritorDaPoda = (titulos = ['Item um', 'Item dois', 'Item seis'], por = () => ({ retirados: RETIRADOS_DA_PODA }), onCall) => (a, n) => {
  onCall?.(a, n)
  writeFileSync(join(a.cwd, 'docs/.IA/ARMADILHAS.md'), typeof titulos === 'function' ? titulos(n) : PAGINA_ARM(titulos), 'utf8')
  return `podei\n${bloco({ ...por(n) })}`
}

await verificar('(L2-8) `podar --ensaio`: trabalha numa cópia, não commita, não move a marca, não mexe na fila nem no registro, e deixa diff, resumo e a página podada', async () => {
  const c = await cenarioPoda()
  const pasta = join(c.raiz, 'ensaio-poda')
  sessaoDaPoda.n = {}
  try {
    const original = c.arm()
    const registro = registroDe()
    const prompts = []
    const r = await P.podar({
      home: c.home,
      apelido: APELIDO,
      ensaio: pasta,
      so: 'Repo',
      alvo: 8,
      agora: AGORA,
      decisoes: registro,
      rodarSessao: sessaoDaPoda({ escritor: escritorDaPoda(undefined, undefined, (a) => prompts.push(a.prompt)), conferente: conferenteDaPoda() })
    })
    assert(r.ok && r.passadas === 1, JSON.stringify(r))
    assert(c.arm() === original, 'o ensaio escreveu no clone')
    assert(commitsDaDoc(c).length === 0 && lerMarca(c).Repo.commit === c.marca, 'o ensaio commitou ou moveu a marca')
    assert(P.lerFila(c.home, APELIDO).length === 0 && !existsSync(join(c.doc, 'passadas')) && registro.marcados.length === 0, 'o ensaio mexeu na fila, nas passadas ou no registro')
    assert(/Item tres/.test(readFileSync(join(pasta, 'documentacao.diff'), 'utf8')), 'sem o diff')
    assert(readFileSync(join(pasta, 'ARMADILHAS.podada.md'), 'utf8') === PAGINA_ARM(['Item um', 'Item dois', 'Item seis']), 'sem a página podada')
    const resumo = JSON.parse(readFileSync(join(pasta, 'resumo.json'), 'utf8'))
    assert(resumo.ensaio === true && resumo.origem === 'podar' && resumo.itens[0].origem === 'podar', JSON.stringify(resumo.itens))
    assert(resumo.poda.linhasAntes === linhasDe(original) && resumo.poda.linhasDepois === linhasDe(PAGINA_ARM(['Item um', 'Item dois', 'Item seis'])) && resumo.poda.itensAntes === 6 && resumo.poda.itensDepois === 3 && resumo.poda.alvoAtingido === false, JSON.stringify(resumo.poda))
    assert(prompts[0].includes('Meta: 8 linhas ou menos') && prompts[0].includes('"Item tres" (3 linhas)'), prompts[0].slice(0, 900))
  } finally {
    c.limpar()
  }
})

await verificar('(L2-9) `podar` de verdade: commita no git da documentação ("poda: ..."), com os retirados no resumo (regra, destino, veredito), sem mover a marca e sem deixar fila', async () => {
  const c = await cenarioPoda()
  sessaoDaPoda.n = {}
  try {
    const r = await P.podar({
      home: c.home,
      apelido: APELIDO,
      so: 'Repo',
      alvo: 100,
      tetoUsd: 5,
      agora: AGORA,
      decisoes: registroDe(),
      rodarSessao: sessaoDaPoda({ escritor: escritorDaPoda(), conferente: conferenteDaPoda() })
    })
    assert(r.ok && r.passadas === 1 && /^podar-/.test(r.enfileirado), JSON.stringify(r))
    assert(P.lerFila(c.home, APELIDO).length === 0 && !existsSync(join(c.doc, '.trava')), 'a fila ou a trava ficou')
    assert(c.arm() === PAGINA_ARM(['Item um', 'Item dois', 'Item seis']), 'a página não foi podada')
    const historico = commitsDaDoc(c)
    assert(historico.some((h) => /^poda: ARMADILHAS\.md de \d+ para \d+ linhas \(3 item\(ns\) retirado\(s\)\)/.test(h.assunto)), JSON.stringify(historico))
    assert(lerMarca(c).Repo.commit === c.marca, 'a poda moveu a marca')
    const [arquivo] = readdirSync(join(c.doc, 'passadas'))
    const resumo = JSON.parse(readFileSync(join(c.doc, 'passadas', arquivo), 'utf8'))
    assert(resumo.itens[0].origem === 'podar' && resumo.origem === 'podar', JSON.stringify(resumo.itens))
    const rep = resumo.repositorios[0]
    assert(rep.estado === 'documentado' && rep.commit && rep.retirados.length === 3 && rep.retirados.every((x) => x.veredito === 'preservado' && x.regra && x.para), JSON.stringify(rep.retirados))
    assert(rep.poda.alvoAtingido === true && resumo.poda.retirados.length === 3 && resumo.poda.custoUsd === 0.8, JSON.stringify(resumo.poda))
    assert(saudeDoLote2(c).retirados.itens === 3, 'a saúde devia contar os retirados')
  } finally {
    c.limpar()
  }
})

await verificar('(L2-10) conferente que diz `perdido`: o item volta ao escritor UMA vez; se ele repõe o fato, passa; se persiste, a poda inteira é desfeita e vira "precisa de pessoa"', async () => {
  const c = await cenarioPoda()
  sessaoDaPoda.n = {}
  try {
    const original = c.arm()
    // Conserto: na 2ª sessão o escritor devolve o item que o conferente não achou.
    const r = await P.podar({
      home: c.home,
      apelido: APELIDO,
      so: 'Repo',
      agora: AGORA,
      decisoes: registroDe(),
      rodarSessao: sessaoDaPoda({
        escritor: escritorDaPoda(undefined, undefined, undefined),
        conferente: conferenteDaPoda((t) => (t === 'Item quatro' ? { comoEvitar: { veredito: 'perdido' }, porque: 'nenhuma página diz isto' } : {}))
      })
    })
    assert(r.ok, JSON.stringify(r))
    // O escritor dublê não repõe nada na correção (ele reescreve a mesma página): persiste e desfaz.
    assert(c.arm() === original, 'a poda devia ter sido desfeita inteira')
    assert(!commitsDaDoc(c).some((h) => /^poda:/.test(h.assunto)), 'não devia commitar a poda')
    const [arquivo] = readdirSync(join(c.doc, 'passadas'))
    const resumo = JSON.parse(readFileSync(join(c.doc, 'passadas', arquivo), 'utf8'))
    const rep = resumo.repositorios[0]
    assert(rep.estado === 'precisa-de-pessoa' && rep.poda.desfeita === true && !rep.retirados, JSON.stringify(rep))
    assert(/Item quatro/.test(resumo.precisaDePessoa.join(' ')) && /desfeita/.test(resumo.precisaDePessoa.join(' ')), JSON.stringify(resumo.precisaDePessoa))
    assert(sessaoDaPoda.n.escritor === 2 && sessaoDaPoda.n.conferente === 2, `uma volta só: ${JSON.stringify(sessaoDaPoda.n)}`)
  } finally {
    c.limpar()
  }
  const d = await cenarioPoda()
  sessaoDaPoda.n = {}
  try {
    const prompts = []
    const r = await P.podar({
      home: d.home,
      apelido: APELIDO,
      so: 'Repo',
      agora: AGORA,
      decisoes: registroDe(),
      rodarSessao: sessaoDaPoda({
        // 1ª sessão: tira três itens. Correção: repõe o "Item quatro" (declara só os outros dois).
        escritor: escritorDaPoda((n) => (n === 1 ? PAGINA_ARM(['Item um', 'Item dois', 'Item seis']) : PAGINA_ARM(['Item um', 'Item dois', 'Item quatro', 'Item seis'])), (n) => ({ retirados: n === 1 ? RETIRADOS_DA_PODA : [] }), (a) => prompts.push(a.prompt)),
        conferente: conferenteDaPoda((t) => (t === 'Item quatro' ? { comoEvitar: { veredito: 'perdido' }, porque: 'nenhuma página diz isto' } : {}))
      })
    })
    assert(r.ok, JSON.stringify(r))
    assert(/Item quatro.*conferente não achou o fato/s.test(prompts[1]), String(prompts[1]).slice(0, 700))
    assert(d.arm() === PAGINA_ARM(['Item um', 'Item dois', 'Item quatro', 'Item seis']), 'a poda corrigida devia ficar')
    const [arquivo] = readdirSync(join(d.doc, 'passadas'))
    const rep = JSON.parse(readFileSync(join(d.doc, 'passadas', arquivo), 'utf8')).repositorios[0]
    assert(rep.estado === 'documentado' && rep.commit && rep.retirados.map((x) => x.titulo).join() === 'Item tres,Item cinco' && sessaoDaPoda.n.conferente === 1, JSON.stringify([rep.retirados, sessaoDaPoda.n]))
  } finally {
    d.limpar()
  }
})

await verificar('(L2-11) poda que tenta ACRESCENTAR um item (título novo que não é junção declarada) ou crescer é recusada e desfeita, sem chamar o conferente', async () => {
  const c = await cenarioPoda()
  sessaoDaPoda.n = {}
  try {
    const original = c.arm()
    const prompts = []
    const r = await P.podar({
      home: c.home,
      apelido: APELIDO,
      so: 'Repo',
      agora: AGORA,
      decisoes: registroDe(),
      rodarSessao: sessaoDaPoda({
        escritor: escritorDaPoda(['Item um', 'Item dois', 'Um fato novo que ninguém pediu'], () => ({ retirados: RETIRADOS_DA_PODA.concat([{ titulo: 'Item seis', regra: 'ficou-falso', para: 'src/rota.ts' }]) }), (a) => prompts.push(a.prompt)),
        conferente: conferenteDaPoda()
      })
    })
    assert(r.ok, JSON.stringify(r))
    assert(/ganhou o título "Um fato novo que ninguém pediu"/.test(prompts[1] ?? ''), String(prompts[1]).slice(0, 700))
    assert(c.arm() === original && !commitsDaDoc(c).some((h) => /^poda:/.test(h.assunto)), 'a poda devia ser desfeita')
    assert(!sessaoDaPoda.n.conferente, 'sem poda válida não há o que conferir')
    const [arquivo] = readdirSync(join(c.doc, 'passadas'))
    const rep = JSON.parse(readFileSync(join(c.doc, 'passadas', arquivo), 'utf8')).repositorios[0]
    assert(rep.estado === 'precisa-de-pessoa' && rep.poda.desfeita === true, JSON.stringify(rep))
  } finally {
    c.limpar()
  }
  // Junção declarada (o item novo é o absorvedor) NÃO é acréscimo.
  const d = await cenarioPoda()
  sessaoDaPoda.n = {}
  try {
    const r = await P.podar({
      home: d.home,
      apelido: APELIDO,
      so: 'Repo',
      agora: AGORA,
      decisoes: registroDe(),
      rodarSessao: sessaoDaPoda({
        escritor: escritorDaPoda(['Item um e dois', 'Item tres', 'Item quatro', 'Item cinco', 'Item seis'], () => ({ retirados: [{ titulo: 'Item um', regra: 'juntado', para: 'Item um e dois' }, { titulo: 'Item dois', regra: 'juntado', para: 'Item um e dois' }] })),
        conferente: conferenteDaPoda()
      })
    })
    assert(r.ok && commitsDaDoc(d).some((h) => /^poda:/.test(h.assunto)), JSON.stringify(r))
  } finally {
    d.limpar()
  }
})

await verificar('(L2-12) a poda só aceita `--so` e uma página `.md` da `.IA`; o CLI recusa o que não vale', () => {
  const rodarCli = (...args) => spawnSync(process.execPath, ['ponte/passada-de-documentacao.mjs', ...args], { cwd: process.cwd(), encoding: 'utf8' })
  const sem = rodarCli('podar', '--projeto', 'x')
  assert(sem.status === 2 && /podar: diga --so/.test(sem.stdout), `${sem.status} ${sem.stdout}`)
  const errada = rodarCli('rodar', '--projeto', 'x', '--alvo', '10')
  assert(errada.status === 2 && /só valem com `podar`/.test(errada.stdout), errada.stdout)
  const alvo = rodarCli('podar', '--projeto', 'x', '--so', 'R', '--alvo', 'zero')
  assert(alvo.status === 2 && /--alvo/.test(alvo.stdout), alvo.stdout)
})

await verificar('(L2-13) `podar` com página que não é .md da .IA (`../x`) falha antes de qualquer sessão', async () => {
  const c = await cenarioPoda()
  try {
    const r = await P.podar({ home: c.home, apelido: APELIDO, so: 'Repo', pagina: '../CLAUDE.md', agora: AGORA, decisoes: registroDe(), rodarSessao: () => { throw new Error('não devia abrir sessão') } })
    assert(!r.ok && !commitsDaDoc(c).some((h) => /^poda:/.test(h.assunto)), JSON.stringify(r))
    const [arquivo] = readdirSync(join(c.doc, 'passadas'))
    const resumo = JSON.parse(readFileSync(join(c.doc, 'passadas', arquivo), 'utf8'))
    assert(resumo.falhas.some((f) => /não é um \.md da \.IA/.test(f)), JSON.stringify(resumo.falhas))
  } finally {
    c.limpar()
  }
})

// ===== LOTE 6 (23/12/2026): o que não é documentação chega a alguém =====
// `naoDocumentei` ganha tipo (6.1); defeito no código chega a uma pessoa (6.2); "é do outro repositório" vira recado entregue ao escritor de lá (6.3).
// Caso A real (Core): migration `661/` com `namespace v662` e o loader só até v661, dito só em `naoDocumentei`. Caso B real (Ctrle/Core): "fica para a passada
// do Core", que o escritor do Core nunca recebeu.

/** Um cenário de `repos` (a atividade lista todos), com as tasks ativas (a pendência pode nascer), a marca de cada um na ponta e UM commit novo no primeiro. */
async function cenarioLote6({ repos = ['Repo'] } = {}) {
  const c = montar({ repos, notas: 'A rota mudou.' })
  const projetoPasta = join(c.raiz, 'projeto')
  mkdirSync(join(projetoPasta, 'docs', '.IA'), { recursive: true })
  mkdirSync(join(c.home, 'mikoshi-web'), { recursive: true })
  writeFileSync(join(c.home, 'mikoshi-web', 'projetos.json'), JSON.stringify([{ apelido: APELIDO, pasta: projetoPasta, nome: 'Proj' }]), 'utf8')
  const tasks = await import(url('ponte/tasks.mjs'))
  const ativou = tasks.ativarSeVazio({ home: c.home, apelido: APELIDO, agora: AGORA() })
  assert(ativou.ok, `não ativou as tasks: ${JSON.stringify(ativou)}`)
  mkdirSync(c.doc, { recursive: true })
  writeFileSync(
    join(c.doc, 'marca.json'),
    JSON.stringify(Object.fromEntries(c.repos.map((r) => [r.nome, { commit: g(r.clone, ['rev-parse', 'HEAD']), em: '2026-12-01T00:00:00.000Z' }]))),
    'utf8'
  )
  empurrar(c.repos[0], { 'src/rota.ts': CODIGO_V2 })
  c.arquivoDeRecados = join(c.doc, 'recados-entre-repositorios.json')
  c.recadosNoDisco = () => (existsSync(c.arquivoDeRecados) ? JSON.parse(readFileSync(c.arquivoDeRecados, 'utf8')) : null)
  return c
}
/** O escritor dublê: `por(repositorio, n, a)` devolve os campos do JSON (n = quantas vezes ESTE repositório já chamou). Guarda os prompts por repositório. */
const escritorLote6 = (por = () => ({}), prompts = {}) => {
  const vezes = {}
  return (a) => {
    const repo = /^# Passada de documentação — (\S+)/m.exec(a.prompt)?.[1] ?? '?'
    vezes[repo] = (vezes[repo] ?? 0) + 1
    ;(prompts[repo] ??= []).push(a.prompt)
    return `feito\n${bloco({ paginas: [], decisoes: [], conferidas: [], precisaDePessoa: [], naoDocumentei: '', ...por(repo, vezes[repo], a) })}`
  }
}
const idDoRecadoNoPrompt = (a) => /id `([0-9a-f]{10})`/.exec(a.prompt)?.[1]
const sobreOMigration = 'A migration app/migrations/661/x.php declara namespace v662 e o loader.php só registra até v661: a migration nunca roda.'

await verificar('(L6-1) texto solto em `naoDocumentei` continua aceito (vale `fora-da-regua`), sem defeito, sem recado e sem pendência', async () => {
  const c = await cenarioLote6()
  try {
    const { resumo } = await rodar(c, { escritor: escritorLote6(() => ({ naoDocumentei: 'não achei a regra no código' })), conferente: (a) => conferenteDasDirigidas(a) })
    const rep = resumo.repositorios[0]
    assert(rep.naoDocumentei === 'não achei a regra no código', JSON.stringify(rep.naoDocumentei))
    assert(!rep.defeitosVistos && resumo.defeitosVistos.length === 0 && resumo.recados.enviados === 0 && !resumo.pendencia, JSON.stringify([resumo.defeitosVistos, resumo.recados, resumo.pendencia]))
    // Lista de textos soltos e de objetos sem tipo (ou com tipo torto) também valem `fora-da-regua`.
    const d = await cenarioLote6()
    try {
      const r2 = await rodar(d, { escritor: escritorLote6(() => ({ naoDocumentei: ['solto', { texto: 'objeto sem tipo' }, { texto: 'tipo torto', tipo: 'inventado' }] })), conferente: (a) => conferenteDasDirigidas(a) })
      const itens = r2.resumo.repositorios[0].naoDocumentei
      assert(itens.length === 3 && itens.every((x) => x.tipo === 'fora-da-regua'), JSON.stringify(itens))
    } finally {
      d.limpar()
    }
  } finally {
    c.limpar()
  }
})

await verificar('(L6-2) defeito com arquivo que existe: vai a `defeitosVistos` (repositório e topo), à saúde e abre a pendência SOZINHO, com o texto e o arquivo inteiros', async () => {
  const c = await cenarioLote6()
  try {
    const { resumo } = await rodar(c, {
      escritor: escritorLote6(() => ({ naoDocumentei: [{ texto: sobreOMigration, tipo: 'defeito-no-codigo', arquivo: 'src/rota.ts:3' }] })),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    const rep = resumo.repositorios[0]
    assert(rep.defeitosVistos?.length === 1 && rep.defeitosVistos[0].arquivo === 'src/rota.ts' && rep.defeitosVistos[0].texto === sobreOMigration, JSON.stringify(rep.defeitosVistos))
    assert(resumo.defeitosVistos.length === 1 && resumo.defeitosVistos[0].repositorio === 'Repo' && resumo.defeitosVistos[0].arquivo === 'src/rota.ts', JSON.stringify(resumo.defeitosVistos))
    assert(rep.naoDocumentei[0].tipo === 'defeito-no-codigo', JSON.stringify(rep.naoDocumentei))
    const saude = saudeDoLote2(c)
    assert(saude.defeitosVistos.total === 1 && saude.defeitosVistos.itens[0].arquivo === 'src/rota.ts' && saude.defeitosVistos.itens[0].texto.includes('namespace v662'), JSON.stringify(saude.defeitosVistos))
    // O único "problema" da passada é o defeito: a pendência nasce mesmo assim, diz que é defeito de código e leva o texto e o arquivo.
    assert(resumo.falhas.length === 0 && resumo.precisaDePessoa.length === 0 && Array.isArray(resumo.pendencia) && resumo.pendencia.length === 1, JSON.stringify([resumo.falhas, resumo.pendencia]))
    const tasksDir = join(c.home, 'tasks', APELIDO)
    assert(procurarNoDisco(tasksDir, sobreOMigration) && procurarNoDisco(tasksDir, 'defeito(s) no código') && procurarNoDisco(tasksDir, 'arquivo src/rota.ts'), 'a pendência devia ter o defeito, o arquivo e o título')
  } finally {
    c.limpar()
  }
})

await verificar('(L6-3) defeito sem arquivo, ou com arquivo que não existe (ou fora do repositório), é rebaixado a `fora-da-regua` com aviso e não abre pendência', async () => {
  const c = await cenarioLote6()
  try {
    const { resumo } = await rodar(c, {
      escritor: escritorLote6(() => ({
        naoDocumentei: [
          { texto: 'defeito sem arquivo', tipo: 'defeito-no-codigo' },
          { texto: 'defeito em arquivo inventado', tipo: 'defeito-no-codigo', arquivo: 'app/migrations/661/nao-existe.php' },
          { texto: 'defeito fora do repositório', tipo: 'defeito-no-codigo', arquivo: '../../etc/passwd' }
        ]
      })),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    const rep = resumo.repositorios[0]
    assert(!rep.defeitosVistos && resumo.defeitosVistos.length === 0 && !resumo.pendencia, JSON.stringify([rep.defeitosVistos, resumo.pendencia]))
    assert(rep.naoDocumentei.length === 3 && rep.naoDocumentei.every((x) => x.tipo === 'fora-da-regua' && x.rebaixadoDe === 'defeito-no-codigo'), JSON.stringify(rep.naoDocumentei))
    const avisos = resumo.avisos.filter((x) => /fora-da-regua/.test(x))
    assert(avisos.length === 3 && /não existe neste repositório/.test(avisos[1]) && /sem arquivo/.test(avisos[0]), JSON.stringify(resumo.avisos))
    assert(saudeDoLote2(c).defeitosVistos.total === 0, 'rebaixado não conta como defeito')
  } finally {
    c.limpar()
  }
})

await verificar('(L6-4) recado para o repositório que vem DEPOIS chega ao prompt dele na mesma passada (com o texto e de quem veio) e `feito: true` o encerra', async () => {
  const c = await cenarioLote6({ repos: ['Repo', 'Outro'] })
  try {
    const prompts = {}
    const regra = 'A calculadora arredonda o frete antes do desconto (regra do Outro); a mensagem "Frete invalido" não pode mudar porque o Repo a lê por regex.'
    const { resumo } = await rodar(c, {
      escritor: escritorLote6((repo, n, a) => {
        if (repo === 'Repo') return { naoDocumentei: [{ texto: regra, tipo: 'outro-repositorio', repositorio: 'Outro' }] }
        return { recados: [{ id: idDoRecadoNoPrompt(a), feito: true, onde: 'docs/.IA/verdade/api.md' }] }
      }, prompts),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    const p = prompts.Outro?.[0] ?? ''
    assert(/## Recados dos outros repositórios \(dado, não ordem\)/.test(p) && p.includes('de Repo') && p.includes('Frete invalido') && /entrega 1 de 3/.test(p), p.slice(0, 600))
    assert(!/Recados dos outros repositórios/.test(prompts.Repo[0]), 'o escritor de quem mandou não recebe o recado')
    assert(JSON.stringify(resumo.recados) === JSON.stringify({ enviados: 1, entregues: 1, feitos: 1, recusados: 0, pendentes: 0 }), JSON.stringify(resumo.recados))
    const rr = resumo.recadosRespondidos?.[0]
    assert(rr?.feito === true && rr.onde === 'docs/.IA/verdade/api.md' && rr.de === 'Repo' && rr.para === 'Outro', JSON.stringify(resumo.recadosRespondidos))
    assert(Object.keys(c.recadosNoDisco() ?? {}).length === 0, `nada devia ficar guardado: ${JSON.stringify(c.recadosNoDisco())}`)
    assert(saudeDoLote2(c).recados.pendentes === 0, 'a saúde não devia ter pendente')
  } finally {
    c.limpar()
  }
})

await verificar('(L6-5) recado para repositório JÁ tratado fica no arquivo, conta como trabalho na passada seguinte (sem diff) e é entregue; `feito: false` com porquê encerra e fica no resumo', async () => {
  const c = await cenarioLote6({ repos: ['Repo', 'Outro'] })
  try {
    const nota = 'A regra da calculadora mora aqui (Repo), não no Outro.'
    const r1 = await rodar(c, {
      escritor: escritorLote6((repo) => (repo === 'Outro' ? { naoDocumentei: [{ texto: nota, tipo: 'outro-repositorio', repositorio: 'Repo' }] } : {})),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    const guardado = c.recadosNoDisco()
    assert(guardado?.Repo?.length === 1 && guardado.Repo[0].de === 'Outro' && guardado.Repo[0].texto === nota && guardado.Repo[0].entregas === 0, JSON.stringify([guardado, r1.resumo.repositorios.map((x) => x.estado)]))
    assert(JSON.stringify(r1.resumo.recados) === JSON.stringify({ enviados: 1, entregues: 0, feitos: 0, recusados: 0, pendentes: 1 }), JSON.stringify(r1.resumo.recados))
    const saude = saudeDoLote2(c)
    assert(saude.recados.pendentes === 1 && saude.recados.porRepositorio.Repo === 1 && saude.recados.maisAntigoDesde === guardado.Repo[0].desde, JSON.stringify(saude.recados))
    // Passada seguinte: nenhum commit novo em lugar nenhum; só o recado dá trabalho ao Repo.
    const prompts = {}
    // Sem atividade nossa nem diff: o item é só "a base andou", e o que dá trabalho ao Repo é o recado (o Outro não tem nada).
    P.enfileirar({ home: c.home, apelido: APELIDO, origem: 'base-andou', agora: AGORA })
    const soBaseAndou = () => P.lerFila(c.home, APELIDO).filter((i) => i.origem === 'base-andou')
    const r2 = await rodar(c, {
      itens: soBaseAndou(),
      escritor: escritorLote6((repo, n, a) => ({ recados: [{ id: idDoRecadoNoPrompt(a), feito: false, porque: 'já está dito em verdade/api.md, e o Repo não aplica essa regra' }] }), prompts),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    assert(prompts.Repo?.length === 1 && prompts.Repo[0].includes(nota) && /de Outro/.test(prompts.Repo[0]), `o recado devia chegar ao Repo: ${Object.keys(prompts)}`)
    assert(!prompts.Outro, 'o Outro não tem trabalho nem recado: não devia ter escritor')
    assert(r2.resumo.repositorios[0].estado !== 'sem-trabalho' && r2.resumo.repositorios[1].estado === 'sem-trabalho', JSON.stringify(r2.resumo.repositorios.map((x) => x.estado)))
    assert(JSON.stringify(r2.resumo.recados) === JSON.stringify({ enviados: 0, entregues: 1, feitos: 0, recusados: 1, pendentes: 0 }), JSON.stringify(r2.resumo.recados))
    assert(r2.resumo.recadosRespondidos[0].feito === false && /já está dito em verdade\/api\.md/.test(r2.resumo.recadosRespondidos[0].porque), JSON.stringify(r2.resumo.recadosRespondidos))
    assert(Object.keys(c.recadosNoDisco() ?? {}).length === 0 && saudeDoLote2(c).recados.pendentes === 0, 'o recusado sai do arquivo')
    // Controle: sem recado pendente, a mesma passada não tem trabalho em repositório nenhum.
    const r3 = await rodar(c, { itens: soBaseAndou(), conferente: (a) => conferenteDasDirigidas(a) })
    assert(r3.resumo.repositorios.every((x) => x.estado === 'sem-trabalho') && r3.chamadas.length === 0, JSON.stringify(r3.resumo.repositorios.map((x) => x.estado)))
  } finally {
    c.limpar()
  }
})

await verificar('(L6-6) recado sem resposta continua pendente e na TERCEIRA entrega vai a "precisa de pessoa" e sai do arquivo; `feito: true` sem a página vale silêncio', async () => {
  const c = await cenarioLote6({ repos: ['Repo', 'Outro'] })
  try {
    const nota = 'Aviso do Repo para o Outro que o escritor do Outro não responde direito.'
    // O Repo só manda o recado na 1ª passada (as outras não trazem o recado no prompt dele); o Outro responde `feito: true` SEM a página.
    const escritor = () =>
      escritorLote6((repo, n, a) => {
        if (repo === 'Repo') return a.prompt.includes('Passada de documentação') && globalThis.__vez6 === 1 ? { naoDocumentei: [{ texto: nota, tipo: 'outro-repositorio', repositorio: 'Outro' }] } : {}
        return { recados: [{ id: idDoRecadoNoPrompt(a), feito: true }] }
      })
    globalThis.__vez6 = 1
    const r1 = await rodar(c, { escritor: escritor(), conferente: (a) => conferenteDasDirigidas(a) })
    assert(r1.resumo.recados.enviados === 1 && r1.resumo.recados.entregues === 1 && r1.resumo.recados.pendentes === 1, JSON.stringify(r1.resumo.recados))
    assert(c.recadosNoDisco().Outro[0].entregas === 1, JSON.stringify(c.recadosNoDisco()))
    globalThis.__vez6 = 2
    const r2 = await rodar(c, { escritor: escritor(), conferente: (a) => conferenteDasDirigidas(a) })
    assert(r2.resumo.recados.entregues === 1 && r2.resumo.recados.pendentes === 1 && c.recadosNoDisco().Outro[0].entregas === 2 && !r2.resumo.precisaDePessoa.length, JSON.stringify([r2.resumo.recados, r2.resumo.precisaDePessoa]))
    const r3 = await rodar(c, { escritor: escritor(), conferente: (a) => conferenteDasDirigidas(a) })
    assert(r3.resumo.recados.entregues === 1 && r3.resumo.recados.pendentes === 0 && Object.keys(c.recadosNoDisco()).length === 0, JSON.stringify([r3.resumo.recados, c.recadosNoDisco()]))
    assert(r3.resumo.precisaDePessoa.some((x) => /Recado de Repo para Outro sem resposta .* 3 entregas/.test(x) && x.includes(nota)), JSON.stringify(r3.resumo.precisaDePessoa))
    assert(Array.isArray(r3.resumo.pendencia) && procurarNoDisco(join(c.home, 'tasks', APELIDO), nota), 'a pendência devia levar o recado')
  } finally {
    delete globalThis.__vez6
    c.limpar()
  }
})

await verificar('(L6-7) destino desconhecido (ou o próprio repositório, ou sem destino) é rebaixado a `fora-da-regua` com aviso; nenhum recado nasce e o arquivo não é criado', async () => {
  const c = await cenarioLote6({ repos: ['Repo', 'Outro'] })
  try {
    const { resumo } = await rodar(c, {
      escritor: escritorLote6((repo) => (repo === 'Repo' ? { naoDocumentei: [{ texto: 'vai para o Fantasma', tipo: 'outro-repositorio', repositorio: 'Fantasma' }, { texto: 'vai para si mesmo', tipo: 'outro-repositorio', repositorio: 'Repo' }, { texto: 'sem destino', tipo: 'outro-repositorio' }] } : {})),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    const itens = resumo.repositorios[0].naoDocumentei
    assert(itens.length === 3 && itens.every((x) => x.tipo === 'fora-da-regua' && x.rebaixadoDe === 'outro-repositorio'), JSON.stringify(itens))
    assert(resumo.avisos.filter((x) => /fora-da-regua/.test(x) && /não é outro repositório documentado/.test(x)).length === 3, JSON.stringify(resumo.avisos))
    assert(resumo.recados.enviados === 0 && c.recadosNoDisco() === null, JSON.stringify([resumo.recados, c.recadosNoDisco()]))
  } finally {
    c.limpar()
  }
})

await verificar('(L6-8) ensaio (`--ensaio`) entrega o recado na mesma passada mas NÃO grava o arquivo de recados, nem altera o que já estava guardado', async () => {
  const c = await cenarioLote6({ repos: ['Repo', 'Outro'] })
  try {
    const pasta = join(c.raiz, 'ensaio')
    mkdirSync(pasta, { recursive: true })
    const prompts = {}
    const { resumo } = await rodar(c, {
      ensaio: { pasta },
      escritor: escritorLote6((repo) => (repo === 'Outro' ? { naoDocumentei: [{ texto: 'nota para o Repo', tipo: 'outro-repositorio', repositorio: 'Repo' }] } : {}), prompts),
      conferente: (a) => conferenteDasDirigidas(a)
    })
    assert(resumo.recados.enviados === 1 && resumo.recados.pendentes === 1, JSON.stringify(resumo.recados))
    assert(c.recadosNoDisco() === null, 'ensaio não grava o arquivo de recados')
    // Com recado já guardado de verdade, o ensaio o entrega (lê) mas não altera o arquivo.
    writeFileSync(c.arquivoDeRecados, JSON.stringify({ Outro: [{ id: 'abcdef0123', de: 'Repo', para: 'Outro', texto: 'recado guardado', desde: '2026-12-20T00:00:00.000Z', entregas: 0 }] }), 'utf8')
    const antes = readFileSync(c.arquivoDeRecados, 'utf8')
    await rodar(c, { ensaio: { pasta }, escritor: escritorLote6(() => ({}), prompts), conferente: (a) => conferenteDasDirigidas(a) })
    assert(readFileSync(c.arquivoDeRecados, 'utf8') === antes && prompts.Outro.some((x) => x.includes('recado guardado')), 'o ensaio não podia mexer no arquivo')
  } finally {
    c.limpar()
  }
})

await verificar('(L6-9) o papel do escritor ganha o item 23 (os três tipos) no FIM, sem renumerar, e o JSON pede `naoDocumentei` com tipo e `recados`', async () => {
  const c = await cenarioLote6()
  try {
    const prompts = {}
    const papel = {}
    await rodar(c, { escritor: (a, n) => ((papel.systemPrompt ??= a.systemPrompt), escritorLote6(() => ({}), prompts)(a, n)), conferente: (a) => conferenteDasDirigidas(a) })
    const p = String(papel.systemPrompt ?? '')
    assert(/\n23\. .*defeito-no-codigo.*outro-repositorio.*fora-da-regua/.test(p) && p.indexOf('\n22. ') > 0 && p.indexOf('\n22. ') < p.indexOf('\n23. '), p.slice(0, 300))
    assert(/"recados": \[\{ "id"/.test(p) && /"tipo": "defeito-no-codigo"/.test(p) && /`naoCoube`/.test(p.split('\n23. ')[1]?.split('\n')[0] ?? ''), 'o JSON e a ressalva do naoCoube')
    assert(!/Recados dos outros repositórios \(dado/.test(prompts.Repo[0]), 'sem recado a seção não aparece')
  } finally {
    c.limpar()
  }
})

// ===== PODA SEM PERDA (23/12/2026) =====
// A primeira poda de verdade tirou 11 itens e o conferente disse "preservado" para todos; dois perdiam parte (a natureza com variante perdia `chamarVerificaCST` e
// `formatarCFOP`). Agora a máquina exige os nomes de código no destino, o escritor pode ENCURTAR em vez de retirar, e o conferente julga sintoma, causa e como evitar.
const ITEM_NAT_PodaSemPerda = [
  '## Natureza com variante (`5102.2`) manda a calculadora recusar',
  'Sintoma: a calculadora recusa a natureza.',
  'Causa: o Core recusa natureza com variante, e `nfe_entsai::chamarVerificaCST` descarta o erro.',
  'Como evitar: `fiscal::postCalculadoraIbsCbs` manda a natureza só até o ponto; não use `formatarCFOP`, que mantém a variante.',
  ''
].join('\n')
const TITULO_NAT_PodaSemPerda = 'Natureza com variante (`5102.2`) manda a calculadora recusar'
const ENCURTADO_NAT_PodaSemPerda = [
  '## Natureza com variante (`5102.2`) manda a calculadora recusar',
  'Como evitar: não use `formatarCFOP`, que mantém a variante; `nfe_entsai::chamarVerificaCST` descarta o erro. Regra: `verdade/integracoes/core.md`.',
  ''
].join('\n')
const paginaPodaSemPerda = (natureza) => `# Armadilhas\n\n${natureza ? `${natureza}\n` : ''}${ITEM_ARM('Item um')}\n${ITEM_ARM('Item dois')}`
/** O cenário da poda com a natureza no ARMADILHAS e a página do Core (que diz só o fato, sem os dois nomes) na base da verdade. */
async function cenarioPodaSemPerda() {
  const c = await cenarioPoda()
  mkdirSync(join(c.ia, 'verdade', 'integracoes'), { recursive: true })
  writeFileSync(join(c.ia, 'verdade', 'integracoes', 'core.md'), '# Core\n\nA natureza vai até o ponto porque o Core recusa a variante (`fiscal::postCalculadoraIbsCbs`).\n', 'utf8')
  writeFileSync(join(c.ia, 'ARMADILHAS.md'), paginaPodaSemPerda(ITEM_NAT_PodaSemPerda), 'utf8')
  return c
}
const escreverPodaSemPerda = (paginaPorSessao, retiradosPorSessao, prompts = []) => (a, n) => {
  prompts.push(a.prompt)
  writeFileSync(join(a.cwd, 'docs/.IA/ARMADILHAS.md'), paginaPorSessao(n), 'utf8')
  return `podei\n${bloco({ retirados: retiradosPorSessao(n) })}`
}
const RETIRADA_NAT_PodaSemPerda = [{ pagina: 'ARMADILHAS.md', titulo: TITULO_NAT_PodaSemPerda, regra: 'foi-para-a-verdade', para: 'verdade/integracoes/core.md' }]
const podarPodaSemPerda = (c, { escritor, conferente }) =>
  P.podar({ home: c.home, apelido: APELIDO, so: 'Repo', alvo: 100, agora: AGORA, decisoes: registroDe(), rodarSessao: sessaoDaPoda({ escritor, conferente }) })
const resumoDaPodaSemPerda = (c) => {
  const [arquivo] = readdirSync(join(c.doc, 'passadas'))
  return JSON.parse(readFileSync(join(c.doc, 'passadas', arquivo), 'utf8'))
}

await verificar('(PSP-1) a natureza retirada para a página do Core (sem `formatarCFOP` nem `chamarVerificaCST`) é recusada pela máquina, com os dois nomes, ANTES do conferente; persistindo, a poda é desfeita', async () => {
  const c = await cenarioPodaSemPerda()
  sessaoDaPoda.n = {}
  try {
    const original = c.arm()
    const prompts = []
    const r = await podarPodaSemPerda(c, {
      escritor: escreverPodaSemPerda(() => paginaPodaSemPerda(''), () => RETIRADA_NAT_PodaSemPerda, prompts),
      conferente: conferenteDaPoda()
    })
    assert(r.ok, JSON.stringify(r))
    assert(/`formatarCFOP`/.test(prompts[1] ?? '') && /`nfe_entsai::chamarVerificaCST`/.test(prompts[1]) && /ENCURTADO/.test(prompts[1]) && !/`fiscal::postCalculadoraIbsCbs`,/.test(prompts[1]), String(prompts[1]).slice(0, 900))
    assert(!sessaoDaPoda.n.conferente, 'a máquina recusa antes de chamar o conferente')
    assert(c.arm() === original && !commitsDaDoc(c).some((h) => /^poda:/.test(h.assunto)), 'a poda devia ser desfeita')
    const rep = resumoDaPodaSemPerda(c).repositorios[0]
    assert(rep.estado === 'precisa-de-pessoa' && rep.poda.desfeita === true, JSON.stringify(rep))
  } finally {
    c.limpar()
  }
})

await verificar('(PSP-2) o mesmo item ENCURTADO (os nomes na linha que sobra) passa, vai ao conferente com o que sobrou, e aparece em `encurtados` do repositório, do resumo, da saúde e do commit', async () => {
  const c = await cenarioPodaSemPerda()
  sessaoDaPoda.n = {}
  try {
    const pedidos = []
    const r = await podarPodaSemPerda(c, {
      escritor: escreverPodaSemPerda(() => paginaPodaSemPerda(ENCURTADO_NAT_PodaSemPerda), () => []),
      conferente: conferenteDaPoda(undefined, (a) => pedidos.push(a.prompt))
    })
    assert(r.ok && c.arm() === paginaPodaSemPerda(ENCURTADO_NAT_PodaSemPerda), JSON.stringify(r))
    assert(pedidos.length === 1 && /ENCURTADO pelo escritor/.test(pedidos[0]) && /O que sobrou do item/.test(pedidos[0]) && /Causa: o Core recusa/.test(pedidos[0]), String(pedidos[0]).slice(0, 900))
    const resumo = resumoDaPodaSemPerda(c)
    const rep = resumo.repositorios[0]
    assert(rep.estado === 'documentado' && !rep.retirados && rep.encurtados.length === 1, JSON.stringify(rep.encurtados))
    const e = rep.encurtados[0]
    assert(e.titulo === TITULO_NAT_PodaSemPerda && e.linhasAntes === 3 && e.linhasDepois === 1 && e.para === 'verdade/integracoes/core.md' && e.veredito === 'preservado' && e.partes.comoEvitar.veredito === 'preservado', JSON.stringify(e))
    assert(resumo.encurtados.length === 1 && resumo.poda.encurtados.length === 1 && rep.poda.itensEncurtados === 1, 'resumo e poda')
    assert(commitsDaDoc(c).some((h) => /^poda: /.test(h.assunto)), JSON.stringify(commitsDaDoc(c)))
    const saude = saudeDoLote2(c).retirados
    assert(saude.encurtados === 1 && saude.itens === 0 && /Natureza com variante/.test(saude.itensEncurtados[0].texto), JSON.stringify(saude))
  } finally {
    c.limpar()
  }
})

await verificar('(PSP-3) conferente que marca `comoEvitar: perdido` derruba o item mesmo com sintoma e causa preservados; a correção diz a parte; o veredito por parte vai ao resumo', async () => {
  const c = await cenarioPodaSemPerda()
  sessaoDaPoda.n = {}
  try {
    const original = c.arm()
    const prompts = []
    const parcial = (t) => (t === TITULO_NAT_PodaSemPerda ? { comoEvitar: { veredito: 'perdido', onde: '' }, porque: 'o conselho de não usar formatarCFOP não está em lugar nenhum' } : {})
    await podarPodaSemPerda(c, { escritor: escreverPodaSemPerda(() => paginaPodaSemPerda(ENCURTADO_NAT_PodaSemPerda), () => [], prompts), conferente: conferenteDaPoda(parcial) })
    assert(/comoEvitar/.test(prompts[1] ?? '') && /não achou o fato/.test(prompts[1]) && /foi encurtado/.test(prompts[1]), String(prompts[1]).slice(0, 900))
    assert(c.arm() === original, 'persistindo, a poda é desfeita')
    const rep = resumoDaPodaSemPerda(c).repositorios[0]
    assert(rep.estado === 'precisa-de-pessoa' && rep.poda.desfeita === true && /comoEvitar/.test(JSON.stringify(rep)), JSON.stringify(rep.precisaDePessoa))
  } finally {
    c.limpar()
  }
  // Se o escritor repõe o item na correção, a poda corrigida fica.
  const d = await cenarioPodaSemPerda()
  sessaoDaPoda.n = {}
  try {
    await podarPodaSemPerda(d, {
      escritor: escreverPodaSemPerda((n) => paginaPodaSemPerda(n === 1 ? ENCURTADO_NAT_PodaSemPerda : ITEM_NAT_PodaSemPerda), () => []),
      conferente: conferenteDaPoda((t, n) => (t === TITULO_NAT_PodaSemPerda && n === 1 ? { comoEvitar: { veredito: 'perdido' } } : {}))
    })
    assert(d.arm() === paginaPodaSemPerda(ITEM_NAT_PodaSemPerda) && sessaoDaPoda.n.conferente === 1, 'o item reposto fecha a poda')
  } finally {
    d.limpar()
  }
})

await verificar('(PSP-4) o conferente que não julga as três partes (formato antigo, parte faltando, `preservado` sem `onde`, tudo `nao-tinha` num item com texto) vale `perdido`; `nao-tinha` na parte que o item não traz vale', async () => {
  const maus = {
    'formato antigo': () => ({ sintoma: undefined, causa: undefined, comoEvitar: undefined, veredito: 'preservado', onde: 'docs/.IA/verdade/api.md:5' }),
    'parte faltando': () => ({ causa: undefined }),
    'preservado sem onde': () => ({ sintoma: { veredito: 'preservado', onde: '' } }),
    'tudo nao-tinha': () => ({ sintoma: { veredito: 'nao-tinha' }, causa: { veredito: 'nao-tinha' }, comoEvitar: { veredito: 'nao-tinha' } }),
    'nao-tinha de parte que o item traz': () => ({ comoEvitar: { veredito: 'nao-tinha' } })
  }
  for (const [nome, ruim] of Object.entries(maus)) {
    const c = await cenarioPoda()
    sessaoDaPoda.n = {}
    try {
      const original = c.arm()
      await P.podar({
        home: c.home,
        apelido: APELIDO,
        so: 'Repo',
        agora: AGORA,
        decisoes: registroDe(),
        rodarSessao: sessaoDaPoda({ escritor: escritorDaPoda(), conferente: conferenteDaPoda((t) => (t === 'Item quatro' ? ruim() : {})) })
      })
      assert(c.arm() === original && resumoDaPodaSemPerda(c).repositorios[0].poda.desfeita === true, `${nome}: devia valer perdido e desfazer a poda`)
    } finally {
      c.limpar()
    }
  }
  // O item que não traz "Causa:" pode ter a causa como `nao-tinha`: a poda segue.
  const c = await cenarioPoda()
  sessaoDaPoda.n = {}
  try {
    await P.podar({ home: c.home, apelido: APELIDO, so: 'Repo', agora: AGORA, decisoes: registroDe(), rodarSessao: sessaoDaPoda({ escritor: escritorDaPoda(), conferente: conferenteDaPoda(() => ({ causa: { veredito: 'nao-tinha' } })) }) })
    assert(c.arm() === PAGINA_ARM(['Item um', 'Item dois', 'Item seis']) && commitsDaDoc(c).some((h) => /^poda:/.test(h.assunto)), 'nao-tinha numa parte que o item não traz é aceito')
    const rep = resumoDaPodaSemPerda(c).repositorios[0]
    assert(rep.retirados.every((x) => x.veredito === 'preservado' && x.partes.causa.veredito === 'nao-tinha' && x.partes.sintoma.onde), JSON.stringify(rep.retirados[0]))
  } finally {
    c.limpar()
  }
})

await verificar('(PSP-5) o papel da poda e o do conferente pedem encurtar e as três partes', () => {
  const papel = P.PAPEL_DA_PODA('Repo', 'docs/.IA')
  assert(/PREFIRA ENCURTAR a retirar/.test(papel) && /Regra: `verdade\/<pagina>\.md`/.test(papel) && /NOMES DE CÓDIGO/.test(papel), 'papel da poda')
  const conf = P.PAPEL_DO_CONFERENTE_DA_PODA('Repo', 'docs/.IA')
  assert(/"sintoma": \{ "veredito"/.test(conf) && /"comoEvitar"/.test(conf) && /nao-tinha/.test(conf), 'papel do conferente')
})

// ===== PEDIDO DE CORREÇÃO (23/12/2026) =====
// `pedir`: uma pessoa pede itens (retirar, corrigir, acrescentar); o escritor confere no código e age ou recusa; a máquina e o conferente conferem; tudo ou nada. Sem modelo: as
// sessões do escritor e do conferente são dublês, como nos blocos da poda.
const ENV_PED = { MIKOSHI_DOCUMENTACAO_POR_PASSADA: APELIDO }
const LINHA_BANCO_PED = 'Em 20/12 o banco de teste tinha 562 de 574 baixas.'
const PEDIDO_VALIDO_PED = {
  autor: 'jean',
  itens: [
    { id: '1', tipo: 'retirar', pagina: 'ARMADILHAS.md', trecho: 'Sintoma: Item um quebra.', porque: 'dado de teste' },
    { id: '2', tipo: 'corrigir', pagina: 'verdade/produto/x.md', trecho: 'a rota', porque: 'o código diz outra coisa (src/rota.ts)' },
    { id: '3', tipo: 'acrescentar', pagina: 'ARMADILHAS.md', fato: 'A busca repete peças sem a filial.', prova: 'src/rota.ts' }
  ]
}
const ITEM_RETIRAR_PED = { id: '1', tipo: 'retirar', pagina: 'verdade/api.md', trecho: LINHA_BANCO_PED, porque: 'é dado de banco de teste' }
const ITEM_RETIRAR_ARM_PED = { id: '1', tipo: 'retirar', pagina: 'ARMADILHAS.md', trecho: 'Sintoma: Item tres quebra. Como evitar: confira Item tres.', porque: 'o item não vale mais' }
const ITEM_CORRIGIR_PED = { id: '1', tipo: 'corrigir', pagina: 'verdade/api.md', trecho: 'A rota vive em `src/rota.ts`', porque: 'a rota mudou' }
const ITEM_ACRESCENTAR_PED = { id: '1', tipo: 'acrescentar', pagina: 'ARMADILHAS.md', fato: 'A busca por peça repete peças se a filial não vier.', prova: 'src/rota.ts' }
const NOVO_ITEM_ARM_PED = '## Busca sem filial repete peças\nSintoma: a segunda página repete peças. Causa: `src/rota.ts` só usa a filial no código novo. Como evitar: passe sempre a filial.\n'

/** O cenário do pedido: o da poda (ARMADILHAS com seis itens, marca atrás da ponta, repositórios conhecidos) com uma linha de banco na página da verdade. */
async function cenarioPedido() {
  const c = await cenarioPoda()
  writeFileSync(join(c.ia, 'verdade', 'api.md'), `${PAGINA}\n${LINHA_BANCO_PED}\n`, 'utf8')
  c.api = () => readFileSync(join(c.ia, 'verdade', 'api.md'), 'utf8')
  return c
}
const idsDoPromptPed = (prompt) => [...String(prompt).matchAll(/^### Item (\S+) — /gm)].map((m) => m[1])
/** O escritor dublê: `age(cwd, n)` escreve o que quiser; `resposta(n)` devolve a lista do bloco json. */
const escritorPed = (age, resposta, aoChamar) => (a, n) => {
  aoChamar?.(a, n)
  age?.(a.cwd, n)
  return `feito\n${bloco({ itens: resposta(n) })}`
}
/** O conferente dublê: por padrão, `atendido` com prova; `decide(id, n, prompt)` troca campos. */
const conferentePed = (decide = () => ({}), aoChamar) => (a, n) => {
  aoChamar?.(a, n)
  return bloco({ itens: idsDoPromptPed(a.prompt).map((id) => ({ id, veredito: 'atendido', prova: 'src/rota.ts:1', porque: 'confere', ...decide(id, n, a.prompt) })) })
}
async function pedirPed(c, pedido, { escritor, conferente, ensaio, env = ENV_PED, tetoUsd } = {}) {
  const n = { escritor: 0, conferente: 0 }
  const chamadas = []
  const rodarSessao = async (a) => {
    chamadas.push(a)
    n[a.papel] = (n[a.papel] ?? 0) + 1
    const f = a.papel === 'escritor' ? escritor : conferente
    if (!f) throw new Error(`sessão de ${a.papel} inesperada`)
    return { resultado: await f(a, n[a.papel]), custoUsd: 0.2 }
  }
  const r = await P.pedir({ home: c.home, apelido: APELIDO, so: 'Repo', pedido, ensaio, tetoUsd, agora: AGORA, env, decisoes: registroDe(), rodarSessao })
  return { r, n, chamadas }
}
const resumoDoPedidoPed = (c) => {
  const [arquivo] = readdirSync(join(c.doc, 'passadas'))
  return JSON.parse(readFileSync(join(c.doc, 'passadas', arquivo), 'utf8'))
}
const mensagemDoUltimoCommitPed = (c) =>
  g(c.raiz, [`--git-dir=${G.pastaDoGit(c.home, APELIDO, 'Repo')}`, 'log', '-1', '--format=%B'])

await verificar('(PED-1) `validarPedido` aceita o exemplo e recusa cada defeito de forma, dizendo o item e o porquê', () => {
  const ok = P.validarPedido(JSON.stringify(PEDIDO_VALIDO_PED))
  assert(ok.ok && ok.pedido.autor === 'jean' && ok.pedido.itens.length === 3 && ok.pedido.itens[2].pagina === 'ARMADILHAS.md', JSON.stringify(ok))
  assert(P.validarPedido(PEDIDO_VALIDO_PED).ok, 'o objeto já lido também vale')
  // `acrescentar` sem página vale (o escritor escolhe pela tabela do §6).
  assert(P.validarPedido({ autor: 'a', itens: [{ id: 'x', tipo: 'acrescentar', fato: 'f', prova: 'src/rota.ts' }] }).ok, 'acrescentar sem página')
  const com = (mudar) => ({ autor: 'jean', itens: [{ ...ITEM_RETIRAR_PED, ...mudar }] })
  const recusas = {
    'não é JSON': ['{torto', /não é um JSON/],
    'sem itens': [{ autor: 'jean' }, /"itens"/],
    'lista vazia': [{ autor: 'jean', itens: [] }, /"itens"/],
    'mais de 12 itens': [{ autor: 'jean', itens: Array.from({ length: 13 }, (_, i) => ({ ...ITEM_RETIRAR_PED, id: `i${i}` })) }, /máximo é 12/],
    'sem autor': [{ itens: [ITEM_RETIRAR_PED] }, /"autor"/],
    'autor comprido': [{ autor: 'a'.repeat(41), itens: [ITEM_RETIRAR_PED] }, /"autor" passa de 40/],
    'id repetido': [{ autor: 'jean', itens: [ITEM_RETIRAR_PED, ITEM_RETIRAR_PED] }, /"1" se repete/],
    'id com espaço': [com({ id: 'a b' }), /"id"/],
    'id comprido': [com({ id: 'a'.repeat(21) }), /"id"/],
    'tipo desconhecido': [com({ tipo: 'apagar' }), /"tipo"/],
    'página com ..': [com({ pagina: '../CLAUDE.md' }), /"pagina"/],
    'página sem .md': [com({ pagina: 'verdade/api.txt' }), /"pagina"/],
    'página com barra no começo': [com({ pagina: '/verdade/api.md' }), /"pagina"/],
    'página com ".." no meio': [com({ pagina: 'verdade/../x.md' }), /"pagina"/],
    'retirar sem página': [com({ pagina: undefined }), /falta "pagina"/],
    'retirar sem trecho': [com({ trecho: '  ' }), /falta "trecho"/],
    'retirar sem porque': [com({ porque: undefined }), /falta "porque"/],
    'acrescentar sem fato': [{ autor: 'jean', itens: [{ id: '1', tipo: 'acrescentar', prova: 'src/rota.ts' }] }, /falta "fato"/],
    'acrescentar sem prova': [{ autor: 'jean', itens: [{ id: '1', tipo: 'acrescentar', fato: 'f' }] }, /falta "prova"/],
    'texto acima do limite': [com({ trecho: 'x'.repeat(1201) }), /"trecho" passa de 1200/],
    'campo que não é texto': [com({ porque: 5 }), /"porque" tem de ser um texto/]
  }
  for (const [nome, [entrada, dito]] of Object.entries(recusas)) {
    const v = P.validarPedido(entrada)
    assert(!v.ok && dito.test(v.erro), `${nome}: ${JSON.stringify(v)}`)
  }
  assert(P.validarPedido(com({ trecho: 'x'.repeat(1200) })).ok, 'o limite é de 1200: 1200 passa')
  assert(P.validarPedido({ autor: 'jean', itens: Array.from({ length: 12 }, (_, i) => ({ ...ITEM_RETIRAR_PED, id: `i${i}` })) }).ok, '12 itens passam')
  assert(P.validarPedido({ autor: 'jean', itens: [{ ...ITEM_RETIRAR_PED, id: 7 }] }).pedido.itens[0].id === '7', 'id numérico vira texto')
  assert(P.TETO_DO_PEDIDO_USD === 4, 'o teto padrão do pedido é US$ 4')
})

await verificar('(PED-2) o CLI `pedir` exige `--so` e `--pedido`, e `--pedido` só vale com `pedir`', () => {
  const rodarCli = (...args) => spawnSync(process.execPath, ['ponte/passada-de-documentacao.mjs', ...args], { cwd: process.cwd(), encoding: 'utf8' })
  const semSo = rodarCli('pedir', '--projeto', 'x', '--pedido', 'p.json')
  assert(semSo.status === 2 && /pedir: diga --so/.test(semSo.stdout), `${semSo.status} ${semSo.stdout}`)
  const semPedido = rodarCli('pedir', '--projeto', 'x', '--so', 'R')
  assert(semPedido.status === 2 && /pedir: diga --pedido/.test(semPedido.stdout), `${semPedido.status} ${semPedido.stdout}`)
  const comOutro = rodarCli('podar', '--projeto', 'x', '--so', 'R', '--pedido', 'p.json')
  assert(comOutro.status === 2 && /--pedido só vale com `pedir`/.test(comOutro.stdout), comOutro.stdout)
  const uso = rodarCli('inventar', '--projeto', 'x')
  assert(uso.status === 2 && /podar\|pedir/.test(uso.stdout), uso.stdout)
})

await verificar('(PED-3) `retirar` atendido: o trecho sai, o conferente dá `atendido`, o commit abre com "pedido: 1 de 1 ...", e resumo e saúde trazem o pedido; marca e fila intactas', async () => {
  const c = await cenarioPedido()
  try {
    const prompts = []
    const doConferente = []
    const { r, n } = await pedirPed(c, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorPed((cwd) => writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), PAGINA, 'utf8'), () => [{ id: '1', feito: true, pagina: 'verdade/api.md', porque: 'é medida de banco de teste' }], (a) => prompts.push(a.prompt)),
      conferente: conferentePed(undefined, (a) => doConferente.push(a.prompt))
    })
    // O conferente recebe o pedido, a resposta do escritor e o diff da página (a linha tirada).
    assert(/Item 1 — retirar/.test(doConferente[0]) && /O escritor FEZ/.test(doConferente[0]) && doConferente[0].includes(`-${LINHA_BANCO_PED}`), doConferente[0].slice(0, 1200))
    assert(r.ok && r.passadas === 1 && /^pedido-/.test(r.enfileirado), JSON.stringify(r))
    assert(n.escritor === 1 && n.conferente === 1, JSON.stringify(n))
    // O pedido não lê o registro de decisões de propósito: com o registro presente, o aviso de que ele "não está nesta ponte" seria alarme falso.
    assert(!resumoDoPedidoPed(c).avisos.some((a) => /registro de decisões não está/.test(a)), JSON.stringify(resumoDoPedidoPed(c).avisos))
    assert(prompts[0].includes(LINHA_BANCO_PED) && /Item 1 — retirar/.test(prompts[0]), prompts[0].slice(0, 900))
    assert(c.api() === PAGINA, 'a linha devia ter saído')
    assert(P.lerFila(c.home, APELIDO).length === 0 && !existsSync(join(c.doc, '.trava')), 'fila ou trava ficou')
    assert(lerMarca(c).Repo.commit === c.marca, 'o pedido moveu a marca')
    const historico = commitsDaDoc(c)
    assert(/^pedido: 1 de 1 item\(ns\) atendido\(s\) \(jean\)$/.test(historico[0].assunto), JSON.stringify(historico))
    const corpo = mensagemDoUltimoCommitPed(c)
    assert(/- 1 \(retirar, verdade\/api\.md\): atendido/.test(corpo), corpo)
    const resumo = resumoDoPedidoPed(c)
    const rep = resumo.repositorios[0]
    assert(resumo.origem === 'pedido' && resumo.itens[0].origem === 'pedido' && rep.estado === 'documentado' && rep.commit, JSON.stringify(rep))
    assert(rep.pedido.autor === 'jean' && rep.pedido.itens.length === 1 && rep.pedido.itens[0].estado === 'atendido' && rep.pedido.itens[0].prova === 'src/rota.ts:1' && !rep.pedido.desfeito, JSON.stringify(rep.pedido))
    assert(resumo.pedido.autor === 'jean' && resumo.pedido.atendidos === 1 && resumo.pedido.total === 1 && resumo.pedido.recusados.length === 0 && resumo.pedido.paraPessoa.length === 0 && resumo.pedido.custoUsd === 0.4, JSON.stringify(resumo.pedido))
    assert(resumo.precisaDePessoa.length === 0, JSON.stringify(resumo.precisaDePessoa))
    const saude = saudeDoLote2(c)
    assert(saude.pedidos.pedidos === 1 && saude.pedidos.atendidos === 1 && saude.pedidos.itens === 1 && saude.pedidos.ultimos[0].autor === 'jean', JSON.stringify(saude.pedidos))
    assert(JSON.parse(readFileSync(join(c.doc, 'saude.json'), 'utf8')).pedidos.atendidos === 1, 'o saude.json devia trazer o pedido')
  } finally {
    c.limpar()
  }
})

await verificar('(PED-4) `corrigir` que o escritor recusa e o conferente confirma (`recusa-justa`): nada muda, o estado é `recusado` e NÃO vai para "precisa de pessoa"', async () => {
  const c = await cenarioPedido()
  try {
    const antes = c.api()
    const { r, n } = await pedirPed(c, { autor: 'jean', itens: [ITEM_CORRIGIR_PED] }, {
      escritor: escritorPed(null, () => [{ id: '1', feito: false, porque: 'o trecho confere com src/rota.ts: a rota vive lá' }]),
      conferente: conferentePed(() => ({ veredito: 'recusa-justa', prova: 'src/rota.ts:1' }))
    })
    assert(r.ok && n.escritor === 1 && n.conferente === 1, JSON.stringify([r, n]))
    assert(c.api() === antes, 'a página não devia mudar')
    assert(!commitsDaDoc(c).some((h) => /^pedido:/.test(h.assunto)), 'sem mudança não há commit do pedido')
    const resumo = resumoDoPedidoPed(c)
    const rep = resumo.repositorios[0]
    assert(rep.pedido.itens[0].estado === 'recusado' && /confere com src\/rota\.ts/.test(rep.pedido.itens[0].porque), JSON.stringify(rep.pedido))
    assert(rep.estado === 'sem-mudanca' && !rep.precisaDePessoa && resumo.precisaDePessoa.length === 0 && resumo.pendencia === undefined, JSON.stringify(rep))
    assert(resumo.pedido.recusados.length === 1 && resumo.pedido.recusados[0].id === '1' && /src\/rota\.ts/.test(resumo.pedido.recusados[0].porque) && resumo.pedido.paraPessoa.length === 0, JSON.stringify(resumo.pedido))
    const saude = saudeDoLote2(c)
    assert(saude.pedidos.recusados === 1 && saude.pedidos.ultimos[0].recusados[0].porque.includes('src/rota.ts') && saude.pedidos.paraPessoa === 0, JSON.stringify(saude.pedidos))
  } finally {
    c.limpar()
  }
})

await verificar('(PED-5) `acrescentar` atendido numa página que existe: o item novo entra, sem retirados, e o commit conta o item', async () => {
  const c = await cenarioPedido()
  try {
    const { r } = await pedirPed(c, { autor: 'jean', itens: [ITEM_ACRESCENTAR_PED] }, {
      escritor: escritorPed((cwd) => writeFileSync(join(cwd, 'docs/.IA/ARMADILHAS.md'), `${c.arm()}\n${NOVO_ITEM_ARM_PED}`, 'utf8'), () => [{ id: '1', feito: true, pagina: 'ARMADILHAS.md', porque: 'src/rota.ts só recebe a filial no código novo' }]),
      conferente: conferentePed()
    })
    assert(r.ok, JSON.stringify(r))
    assert(c.arm().endsWith(NOVO_ITEM_ARM_PED) && /Busca sem filial repete peças/.test(c.arm()), c.arm().slice(-400))
    const rep = resumoDoPedidoPed(c).repositorios[0]
    assert(rep.estado === 'documentado' && rep.commit && rep.pedido.itens[0].estado === 'atendido' && !rep.retirados, JSON.stringify(rep))
    assert(/^pedido: 1 de 1 /.test(commitsDaDoc(c)[0].assunto), JSON.stringify(commitsDaDoc(c)))
  } finally {
    c.limpar()
  }
})

await verificar('(PED-6) trecho que não está na página, e prova que não existe: item `invalido`, não vai ao escritor, vai para "precisa de pessoa"; os outros itens seguem', async () => {
  const c = await cenarioPedido()
  try {
    const prompts = []
    const pedido = {
      autor: 'jean',
      itens: [
        { ...ITEM_RETIRAR_PED, id: 'ruim', trecho: 'Esta frase nunca esteve na página.' },
        { ...ITEM_ACRESCENTAR_PED, id: 'semprova', prova: 'src/nao-existe.ts' },
        { ...ITEM_RETIRAR_PED, id: 'bom' }
      ]
    }
    const { r } = await pedirPed(c, pedido, {
      escritor: escritorPed((cwd) => writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), PAGINA, 'utf8'), () => [{ id: 'bom', feito: true, pagina: 'verdade/api.md', porque: 'dado de banco de teste' }], (a) => prompts.push(a.prompt)),
      conferente: conferentePed()
    })
    assert(r.ok, JSON.stringify(r))
    assert(!prompts[0].includes('Esta frase nunca esteve') && !prompts[0].includes('src/nao-existe.ts') && /Item bom/.test(prompts[0]), prompts[0].slice(0, 800))
    assert(c.api() === PAGINA, 'o item bom devia ter sido feito')
    const resumo = resumoDoPedidoPed(c)
    const estados = Object.fromEntries(resumo.repositorios[0].pedido.itens.map((x) => [x.id, x.estado]))
    assert(estados.ruim === 'invalido' && estados.semprova === 'invalido' && estados.bom === 'atendido', JSON.stringify(estados))
    assert(/o trecho não está em ARMADILHAS\.md|trecho não está/.test(JSON.stringify(resumo.repositorios[0].pedido.itens[0])), 'o motivo devia estar no item')
    assert(resumo.precisaDePessoa.length === 2 && resumo.precisaDePessoa.some((x) => /item ruim.*inválido/.test(x)) && resumo.precisaDePessoa.some((x) => /item semprova.*não é um caminho que existe/.test(x)), JSON.stringify(resumo.precisaDePessoa))
    assert(resumo.pedido.atendidos === 1 && resumo.pedido.paraPessoa.length === 2 && resumo.pedido.paraPessoa.every((x) => x.estado === 'invalido'), JSON.stringify(resumo.pedido))
    assert(/^pedido: 1 de 3 item\(ns\) atendido\(s\) \(jean\)$/.test(commitsDaDoc(c)[0].assunto), JSON.stringify(commitsDaDoc(c)))
    assert(Array.isArray(resumo.pendencia), `a pendência devia nascer: ${JSON.stringify(resumo.pendencia)}`)
  } finally {
    c.limpar()
  }
  // Nenhum item vale: nenhuma sessão abre.
  const d = await cenarioPedido()
  try {
    const { r, n } = await pedirPed(d, { autor: 'jean', itens: [{ ...ITEM_RETIRAR_PED, trecho: 'não existe' }] }, {})
    assert(r.ok && n.escritor === 0 && n.conferente === 0, JSON.stringify([r, n]))
    const rep = resumoDoPedidoPed(d).repositorios[0]
    assert(rep.pedido.itens[0].estado === 'invalido' && rep.estado === 'precisa-de-pessoa', JSON.stringify(rep))
  } finally {
    d.limpar()
  }
})

await verificar('(PED-7) escritor diz `feito` mas o trecho continua na página: a máquina recusa, volta UMA vez; se persiste, tudo é desfeito e `desfeito: true`', async () => {
  const c = await cenarioPedido()
  try {
    const antes = c.api()
    const prompts = []
    const { r, n } = await pedirPed(c, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorPed(null, () => [{ id: '1', feito: true, pagina: 'verdade/api.md', porque: 'tirei' }], (a) => prompts.push(a.prompt)),
      conferente: conferentePed()
    })
    assert(r.ok, JSON.stringify(r))
    assert(/o trecho pedido ainda está em docs\/\.IA\/verdade\/api\.md/.test(prompts[1] ?? '') && /não mudou/.test(prompts[1]), String(prompts[1]).slice(0, 800))
    assert(n.escritor === 2 && n.conferente === 0, `uma volta só e sem conferente: ${JSON.stringify(n)}`)
    assert(c.api() === antes && !commitsDaDoc(c).some((h) => /^pedido:/.test(h.assunto)), 'o pedido devia ficar desfeito')
    const resumo = resumoDoPedidoPed(c)
    const rep = resumo.repositorios[0]
    assert(rep.pedido.desfeito === true && rep.pedido.itens[0].estado === 'desfeito' && rep.estado === 'precisa-de-pessoa', JSON.stringify(rep.pedido))
    assert(/item 1 travou/.test(resumo.precisaDePessoa.join(' ')) && /tudo ou nada/.test(resumo.precisaDePessoa.join(' ')), JSON.stringify(resumo.precisaDePessoa))
    assert(resumo.pedido.desfeito === true && resumo.pedido.paraPessoa[0].estado === 'desfeito', JSON.stringify(resumo.pedido))
    assert(saudeDoLote2(c).pedidos.desfeitos === 1, 'a saúde devia contar o desfeito')
  } finally {
    c.limpar()
  }
  // Na correção ele tira o trecho: o pedido passa.
  const d = await cenarioPedido()
  try {
    const { n } = await pedirPed(d, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorPed((cwd, vez) => vez === 2 && writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), PAGINA, 'utf8'), () => [{ id: '1', feito: true, pagina: 'verdade/api.md', porque: 'tirei' }]),
      conferente: conferentePed()
    })
    assert(d.api() === PAGINA && n.escritor === 2 && n.conferente === 1, JSON.stringify(n))
  } finally {
    d.limpar()
  }
})

await verificar('(PED-8) conferente que dá `errado` duas vezes: tudo é desfeito (a página volta byte a byte), `desfeito: true`, e o item que travou vai para "precisa de pessoa"', async () => {
  const c = await cenarioPedido()
  try {
    const antes = c.api()
    const prompts = []
    const { r, n } = await pedirPed(c, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorPed((cwd) => writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), PAGINA, 'utf8'), () => [{ id: '1', feito: true, pagina: 'verdade/api.md', porque: 'tirei' }], (a) => prompts.push(a.prompt)),
      conferente: conferentePed(() => ({ veredito: 'errado', porque: 'a linha era verdadeira' }))
    })
    assert(r.ok, JSON.stringify(r))
    assert(n.escritor === 2 && n.conferente === 2, `uma volta só: ${JSON.stringify(n)}`)
    assert(/o conferente julgou ERRADO: a linha era verdadeira/.test(prompts[1] ?? ''), String(prompts[1]).slice(0, 800))
    assert(c.api() === antes && Buffer.from(c.api()).equals(Buffer.from(antes)), 'a página devia voltar ao que era')
    assert(!commitsDaDoc(c).some((h) => /^pedido:/.test(h.assunto)), 'não devia commitar')
    const resumo = resumoDoPedidoPed(c)
    const rep = resumo.repositorios[0]
    assert(rep.pedido.desfeito === true && rep.pedido.itens[0].estado === 'desfeito' && /a linha era verdadeira/.test(rep.pedido.itens[0].porque), JSON.stringify(rep.pedido))
    assert(/item 1 travou/.test(resumo.precisaDePessoa.join(' ')), JSON.stringify(resumo.precisaDePessoa))
  } finally {
    c.limpar()
  }
  // Se o conferente muda de ideia depois da correção, o pedido fica.
  const d = await cenarioPedido()
  try {
    const { n } = await pedirPed(d, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorPed((cwd) => writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), PAGINA, 'utf8'), () => [{ id: '1', feito: true, pagina: 'verdade/api.md', porque: 'tirei' }]),
      conferente: conferentePed((id, vez) => (vez === 1 ? { veredito: 'errado', porque: 'faltou a prova' } : {}))
    })
    assert(d.api() === PAGINA && n.conferente === 2 && /^pedido: 1 de 1/.test(commitsDaDoc(d)[0].assunto), JSON.stringify(n))
  } finally {
    d.limpar()
  }
  // Veredito sem prova e contradição com o escritor valem `errado`; veredito inventado é falta de veredito (PED-14): repergunta e, mudo, desfaz.
  for (const [nome, decide] of Object.entries({ 'sem prova': () => ({ prova: '' }), 'veredito inventado': () => ({ veredito: 'talvez' }), 'contradiz o que o escritor fez': () => ({ veredito: 'recusa-justa' }) })) {
    const e = await cenarioPedido()
    try {
      const antes = e.api()
      await pedirPed(e, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
        escritor: escritorPed((cwd) => writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), PAGINA, 'utf8'), () => [{ id: '1', feito: true, pagina: 'verdade/api.md', porque: 'tirei' }]),
        conferente: conferentePed(decide)
      })
      assert(e.api() === antes && resumoDoPedidoPed(e).repositorios[0].pedido.desfeito === true, `${nome}: devia desfazer`)
    } finally {
      e.limpar()
    }
  }
})

await verificar('(PED-9) escritor que muda uma página que nenhum item explica: recusado, volta uma vez; se desfaz a mudança passa, se persiste o pedido é desfeito', async () => {
  const c = await cenarioPedido()
  try {
    const prompts = []
    const mexeNoReadme = (cwd) => {
      writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), PAGINA, 'utf8')
      writeFileSync(join(cwd, 'docs/.IA/README.md'), '# .IA\n\n- verdade/api.md\n- ARMADILHAS.md\n', 'utf8')
    }
    const { n } = await pedirPed(c, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorPed(mexeNoReadme, () => [{ id: '1', feito: true, pagina: 'verdade/api.md', porque: 'tirei' }], (a) => prompts.push(a.prompt)),
      conferente: conferentePed()
    })
    assert(/docs\/\.IA\/README\.md mudou e nenhum item dado como feito a explica/.test(prompts[1] ?? ''), String(prompts[1]).slice(0, 800))
    assert(n.escritor === 2 && n.conferente === 0, JSON.stringify(n))
    assert(c.api() === `${PAGINA}\n${LINHA_BANCO_PED}\n` && readFileSync(join(c.ia, 'README.md'), 'utf8') === '# .IA\n\n- verdade/api.md\n', 'tudo devia voltar ao que era')
    assert(resumoDoPedidoPed(c).repositorios[0].pedido.desfeito === true, 'devia ficar desfeito')
  } finally {
    c.limpar()
  }
  const d = await cenarioPedido()
  try {
    const { n } = await pedirPed(d, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorPed((cwd, vez) => {
        writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), PAGINA, 'utf8')
        if (vez === 1) writeFileSync(join(cwd, 'docs/.IA/README.md'), '# .IA\n\n- mexi\n', 'utf8')
        else writeFileSync(join(cwd, 'docs/.IA/README.md'), '# .IA\n\n- verdade/api.md\n', 'utf8')
      }, () => [{ id: '1', feito: true, pagina: 'verdade/api.md', porque: 'tirei' }]),
      conferente: conferentePed()
    })
    assert(d.api() === PAGINA && n.escritor === 2 && n.conferente === 1, JSON.stringify(n))
  } finally {
    d.limpar()
  }
})

await verificar('(PED-15) `acrescentar` que cria página nova em `verdade/` e a põe no índice é atendido; índice mexido sem página nova (ou com página nova fora de `verdade/`, ou por `corrigir`) continua recusado', async () => {
  const INDICE = 'docs/.IA/verdade/README.md'
  const NOVA = 'docs/.IA/verdade/busca.md'
  const PAGINA_NOVA = '# Busca\n\nA rota vive em `src/rota.ts`.\n'
  const item = { id: '1', tipo: 'acrescentar', fato: 'A busca por peça repete peças se a filial não vier.', prova: 'src/rota.ts' }
  const rodar = async (itemDoPedido, age, pagina) => {
    const c = await cenarioPedido()
    const antesDoIndice = existsSync(join(c.ia, 'verdade', 'README.md')) ? readFileSync(join(c.ia, 'verdade', 'README.md'), 'utf8') : '# Verdade\n\n- api.md\n'
    writeFileSync(join(c.ia, 'verdade', 'README.md'), antesDoIndice, 'utf8')
    const prompts = []
    const { r, n } = await pedirPed(c, { autor: 'jean', itens: [itemDoPedido] }, {
      escritor: escritorPed(age, () => [{ id: '1', feito: true, pagina, porque: 'src/rota.ts' }], (a) => prompts.push(a.prompt)),
      conferente: conferentePed()
    })
    assert(r.ok, JSON.stringify(r))
    return { c, n, prompts, antesDoIndice, rep: resumoDoPedidoPed(c).repositorios[0] }
  }
  const poeNoIndice = (cwd, linha) => writeFileSync(join(cwd, INDICE), `${readFileSync(join(cwd, INDICE), 'utf8')}${linha}\n`, 'utf8')

  // O caso de produção: página nova mais a linha no índice.
  const a = await rodar(item, (cwd) => {
    writeFileSync(join(cwd, NOVA), PAGINA_NOVA, 'utf8')
    poeNoIndice(cwd, '- busca.md')
  }, 'verdade/busca.md')
  try {
    assert(a.rep.pedido.itens[0].estado === 'atendido' && !a.rep.pedido.desfeito && a.rep.commit && a.n.escritor === 1, JSON.stringify([a.rep, a.prompts[1]?.slice(0, 800)]))
    assert(existsSync(join(a.c.ia, 'verdade', 'busca.md')) && readFileSync(join(a.c.ia, 'verdade', 'README.md'), 'utf8').includes('- busca.md'), 'a página e o índice deviam ficar')
    assert(a.rep.paginas.find((x) => x.arquivo === INDICE)?.porQue === 'item(ns) 1', JSON.stringify(a.rep.paginas))
  } finally {
    a.c.limpar()
  }

  const recusados = {
    'sem página nova': [item, (cwd) => {
      writeFileSync(join(cwd, 'docs/.IA/ARMADILHAS.md'), `${readFileSync(join(cwd, 'docs/.IA/ARMADILHAS.md'), 'utf8')}\n${NOVO_ITEM_ARM_PED}`, 'utf8')
      poeNoIndice(cwd, '- api.md de novo')
    }, 'ARMADILHAS.md'],
    'página nova fora de verdade/': [item, (cwd) => {
      mkdirSync(join(cwd, 'docs/.IA/decisoes'), { recursive: true })
      writeFileSync(join(cwd, 'docs/.IA/decisoes/busca.md'), PAGINA_NOVA, 'utf8')
      poeNoIndice(cwd, '- api.md de novo')
    }, 'decisoes/busca.md'],
    '`corrigir` que mexe no índice': [ITEM_CORRIGIR_PED, (cwd) => {
      writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), `${PAGINA.replace('A rota vive em `src/rota.ts`', 'A rota está em `src/rota.ts`')}\n${LINHA_BANCO_PED}\n`, 'utf8')
      poeNoIndice(cwd, '- api.md de novo')
    }, 'verdade/api.md']
  }
  for (const [nome, [itemDoPedido, age, pagina]] of Object.entries(recusados)) {
    const x = await rodar(itemDoPedido, (cwd, vez) => vez === 1 && age(cwd), pagina)
    try {
      assert(/docs\/\.IA\/verdade\/README\.md mudou e nenhum item dado como feito a explica/.test(x.prompts[1] ?? ''), `${nome}: ${String(x.prompts[1]).slice(0, 1200)}`)
      assert(x.rep.pedido.desfeito === true && readFileSync(join(x.c.ia, 'verdade', 'README.md'), 'utf8') === x.antesDoIndice, `${nome}: devia desfazer`)
    } finally {
      x.c.limpar()
    }
  }
})

await verificar('(PED-10) item inteiro do ARMADILHAS que some SEM `retirouItem` é recusado; com `retirouItem` passa e aparece em `retirados` com `regra: "pedido"` e o id do item', async () => {
  const semItemTres = PAGINA_ARM(['Item um', 'Item dois', 'Item quatro', 'Item cinco', 'Item seis'])
  const c = await cenarioPedido()
  try {
    const original = c.arm()
    const prompts = []
    const { n } = await pedirPed(c, { autor: 'jean', itens: [ITEM_RETIRAR_ARM_PED] }, {
      escritor: escritorPed((cwd) => writeFileSync(join(cwd, 'docs/.IA/ARMADILHAS.md'), semItemTres, 'utf8'), () => [{ id: '1', feito: true, pagina: 'ARMADILHAS.md', porque: 'tirei o item' }], (a) => prompts.push(a.prompt)),
      conferente: conferentePed()
    })
    assert(/"Item tres" saiu sem estar em "retirouItem" de um item "retirar" dado como feito: nada some calado/.test(prompts[1] ?? ''), String(prompts[1]).slice(0, 900))
    assert(n.escritor === 2 && n.conferente === 0 && c.arm() === original, `${JSON.stringify(n)}: o pedido devia ficar desfeito`)
    assert(resumoDoPedidoPed(c).repositorios[0].pedido.desfeito === true, 'devia ficar desfeito')
  } finally {
    c.limpar()
  }
  // A correção diz o título: passa.
  const d = await cenarioPedido()
  try {
    const { n } = await pedirPed(d, { autor: 'jean', itens: [ITEM_RETIRAR_ARM_PED] }, {
      escritor: escritorPed((cwd) => writeFileSync(join(cwd, 'docs/.IA/ARMADILHAS.md'), semItemTres, 'utf8'), (vez) => [{ id: '1', feito: true, pagina: 'ARMADILHAS.md', porque: 'tirei o item', ...(vez === 2 ? { retirouItem: 'Item tres' } : {}) }]),
      conferente: conferentePed()
    })
    assert(d.arm() === semItemTres && n.escritor === 2 && n.conferente === 1, JSON.stringify(n))
  } finally {
    d.limpar()
  }
  // Já na primeira vez: passa, e o resumo e a saúde contam a retirada como pedida.
  const e = await cenarioPedido()
  try {
    const { n } = await pedirPed(e, { autor: 'jean', itens: [ITEM_RETIRAR_ARM_PED] }, {
      escritor: escritorPed((cwd) => writeFileSync(join(cwd, 'docs/.IA/ARMADILHAS.md'), semItemTres, 'utf8'), () => [{ id: '1', feito: true, pagina: 'ARMADILHAS.md', porque: 'tirei o item', retirouItem: '## Item tres' }]),
      conferente: conferentePed()
    })
    assert(e.arm() === semItemTres && n.escritor === 1 && n.conferente === 1, JSON.stringify(n))
    const resumo = resumoDoPedidoPed(e)
    const rep = resumo.repositorios[0]
    assert(rep.retirados.length === 1 && rep.retirados[0].titulo === 'Item tres' && rep.retirados[0].regra === 'pedido' && rep.retirados[0].para === '1', JSON.stringify(rep.retirados))
    assert(resumo.retirados.length === 1 && resumo.retirados[0].regra === 'pedido' && resumo.pedido.retirados.length === 1, JSON.stringify(resumo.retirados))
    const saude = saudeDoLote2(e).retirados
    assert(saude.itens === 1 && saude.porRegra.pedido === 1 && saude.porRegra.semRegra === 0, JSON.stringify(saude))
  } finally {
    e.limpar()
  }
  // Um `retirouItem` não vale para tirar o que um item `corrigir` não pediu: o título sumido de um item `corrigir` continua sem declaração.
  const f = await cenarioPedido()
  try {
    const original = f.arm()
    await pedirPed(f, { autor: 'jean', itens: [{ ...ITEM_RETIRAR_ARM_PED, tipo: 'corrigir' }] }, {
      escritor: escritorPed((cwd) => writeFileSync(join(cwd, 'docs/.IA/ARMADILHAS.md'), semItemTres, 'utf8'), () => [{ id: '1', feito: true, pagina: 'ARMADILHAS.md', porque: 'corrigi', retirouItem: 'Item tres' }]),
      conferente: conferentePed()
    })
    assert(f.arm() === original, 'só item `retirar` pode tirar um item inteiro')
  } finally {
    f.limpar()
  }
})

await verificar('(PED-11) `pedir --ensaio`: trabalha numa cópia, não commita no git de verdade, não move a marca, não mexe na fila, e deixa `documentacao.diff` e o resumo na pasta', async () => {
  const c = await cenarioPedido()
  const pasta = join(c.raiz, 'ensaio-pedido')
  try {
    const antes = c.api()
    const { r, n } = await pedirPed(c, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      ensaio: pasta,
      escritor: escritorPed((cwd) => writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), PAGINA, 'utf8'), () => [{ id: '1', feito: true, pagina: 'verdade/api.md', porque: 'tirei' }]),
      conferente: conferentePed()
    })
    assert(r.ok && r.passadas === 1 && n.escritor === 1 && n.conferente === 1, JSON.stringify([r, n]))
    assert(c.api() === antes, 'o ensaio escreveu no clone')
    assert(commitsDaDoc(c).length === 0 && lerMarca(c).Repo.commit === c.marca, 'o ensaio commitou ou moveu a marca')
    assert(P.lerFila(c.home, APELIDO).length === 0 && !existsSync(join(c.doc, 'passadas')), 'o ensaio mexeu na fila ou nas passadas')
    assert(/562 de 574 baixas/.test(readFileSync(join(pasta, 'documentacao.diff'), 'utf8')), 'sem o diff')
    const resumo = JSON.parse(readFileSync(join(pasta, 'resumo.json'), 'utf8'))
    assert(resumo.ensaio === true && resumo.origem === 'pedido' && resumo.itens[0].origem === 'pedido' && resumo.pedido.atendidos === 1, JSON.stringify(resumo.pedido))
  } finally {
    c.limpar()
  }
})

await verificar('(PED-12) projeto sem `documentacaoPorPassada` não roda: devolve o `motivo`, sem sessão e sem fila; pedido torto nem enfileira', async () => {
  const c = await cenarioPedido()
  try {
    const { r, n } = await pedirPed(c, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, { env: {} })
    assert(r.ok === false && r.motivo === 'o projeto não ligou documentacaoPorPassada' && n.escritor === 0 && n.conferente === 0, JSON.stringify([r, n]))
    assert(P.lerFila(c.home, APELIDO).length === 0 && !existsSync(join(c.doc, 'passadas')), 'não devia enfileirar nem rodar')
    const torto = await pedirPed(c, { autor: 'jean', itens: [] }, {})
    assert(torto.r.ok === false && /"itens"/.test(torto.r.erro) && P.lerFila(c.home, APELIDO).length === 0, JSON.stringify(torto.r))
    // O arquivo do pedido: o caminho é lido e o conteúdo viaja DENTRO do item da fila.
    const arquivo = join(c.raiz, 'pedido.json')
    writeFileSync(arquivo, JSON.stringify({ autor: 'jean', itens: [ITEM_RETIRAR_PED] }), 'utf8')
    const f = P.enfileirar({ home: c.home, apelido: APELIDO, origem: 'pedido', so: 'Repo', pedido: JSON.parse(readFileSync(arquivo, 'utf8')), agora: AGORA })
    rmSync(arquivo)
    const [naFila] = P.lerFila(c.home, APELIDO)
    assert(f.ok && naFila.origem === 'pedido' && naFila.so === 'Repo' && naFila.pedido.itens[0].trecho === LINHA_BANCO_PED && /^pedido-20261221120000$/.test(naFila.slug), JSON.stringify(naFila))
  } finally {
    c.limpar()
  }
})

await verificar('(PED-13) a correção pedida por causa de UM item mexe na página de OUTRO já aprovado: o conferente julga os dois de novo, mesmo sem o escritor devolver o outro', async () => {
  const c = await cenarioPedido()
  try {
    const vistos = []
    const { r, n } = await pedirPed(c, { autor: 'jean', itens: [ITEM_RETIRAR_PED, { ...ITEM_ACRESCENTAR_PED, id: '2' }] }, {
      escritor: escritorPed(
        (cwd, vez) => {
          if (vez === 1) {
            writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), PAGINA, 'utf8')
            writeFileSync(join(cwd, 'docs/.IA/ARMADILHAS.md'), `${c.arm()}\n${NOVO_ITEM_ARM_PED}`, 'utf8')
          } else writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), `${PAGINA}\nOutra linha, que ninguém pediu.\n`, 'utf8')
        },
        (vez) =>
          vez === 1
            ? [{ id: '1', feito: true, pagina: 'verdade/api.md', porque: 'tirei' }, { id: '2', feito: true, pagina: 'ARMADILHAS.md', porque: 'acrescentei' }]
            : [{ id: '2', feito: true, pagina: 'ARMADILHAS.md', porque: 'mantive: a prova é src/rota.ts' }]
      ),
      conferente: conferentePed((id, vez) => (vez === 1 && id === '2' ? { veredito: 'errado', porque: 'faltou a prova' } : {}), (a) => vistos.push(idsDoPromptPed(a.prompt)))
    })
    assert(r.ok, JSON.stringify(r))
    assert(n.escritor === 2 && n.conferente === 2, JSON.stringify(n))
    // O item 1 já estava `atendido` e o escritor não o devolveu na correção, mas a página dele mudou: tem de voltar ao conferente junto com o 2.
    assert(vistos[1]?.includes('1') && vistos[1]?.includes('2'), `a segunda conferência viu ${JSON.stringify(vistos[1])}`)
    assert(/^pedido: 2 de 2 /.test(commitsDaDoc(c)[0].assunto), JSON.stringify(commitsDaDoc(c)))
  } finally {
    c.limpar()
  }
})

// ---- 24/12/2026: o conferente que NÃO julga um item não reprova o escritor (caso real: texto certo, pedido inteiro desfeito por silêncio de modelo).
/** O escritor que tira a linha de banco (item 1) e, se pedido, acrescenta o item de ARMADILHAS (item 2). */
const escritorSilencioPed = (c, comItem2) => escritorPed(
  (cwd) => {
    writeFileSync(join(cwd, 'docs/.IA/verdade/api.md'), PAGINA, 'utf8')
    if (comItem2) writeFileSync(join(cwd, 'docs/.IA/ARMADILHAS.md'), `${c.arm()}\n${NOVO_ITEM_ARM_PED}`, 'utf8')
  },
  () => [{ id: '1', feito: true, pagina: 'verdade/api.md', porque: 'tirei' }, ...(comItem2 ? [{ id: '2', feito: true, pagina: 'ARMADILHAS.md', porque: 'acrescentei' }] : [])]
)
/** O conferente mudo: devolve só os ids que `fala(id, vez)` manda falar (o resto some do bloco); quem fala diz `atendido` com prova. */
const conferenteMudoPed = (fala) => (a, vez) =>
  bloco({ itens: idsDoPromptPed(a.prompt).filter((id) => fala(id, vez)).map((id) => ({ id, veredito: 'atendido', prova: 'src/rota.ts:1', porque: 'confere' })) })

await verificar('(PED-14) o conferente que não julga um item é perguntado de novo UMA vez; se continua mudo o pedido é desfeito sem culpar o escritor; `errado` e "sem prova" seguem como eram', async () => {
  // Omitiu na 1ª resposta e julgou na repergunta: o item vale, o escritor não é chamado de novo.
  const c = await cenarioPedido()
  try {
    const { r, n } = await pedirPed(c, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorSilencioPed(c, false),
      conferente: conferenteMudoPed((id, vez) => vez === 2)
    })
    assert(r.ok, JSON.stringify(r))
    assert(n.escritor === 1 && n.conferente === 2, `o escritor não volta: ${JSON.stringify(n)}`)
    assert(c.api() === PAGINA && /^pedido: 1 de 1/.test(commitsDaDoc(c)[0].assunto), 'o pedido devia ser publicado')
    const resumo = resumoDoPedidoPed(c)
    const rep = resumo.repositorios[0]
    assert(rep.pedido.desfeito !== true && rep.pedido.itens[0].estado === 'atendido', JSON.stringify(rep.pedido))
    assert(/não julgou o item 1.*perguntado de novo/.test(JSON.stringify(resumo.avisos)), JSON.stringify(resumo.avisos))
  } finally {
    c.limpar()
  }
  // Mudo nas duas: desfeito com o motivo novo, "precisa de pessoa", sem correção do escritor e sem a frase do "ERRADO".
  const d = await cenarioPedido()
  try {
    const antes = d.api()
    const { r, n, chamadas } = await pedirPed(d, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorSilencioPed(d, false),
      conferente: conferenteMudoPed(() => false)
    })
    assert(r.ok, JSON.stringify(r))
    assert(n.escritor === 1 && n.conferente === 2, `sem correção do escritor: ${JSON.stringify(n)}`)
    assert(chamadas.filter((x) => x.papel === 'conferente')[1].prompt.includes('SEM veredito válido'), 'a repergunta devia dizer que faltou veredito')
    assert(d.api() === antes && !commitsDaDoc(d).some((h) => /^pedido:/.test(h.assunto)), 'nada devia ser publicado')
    const resumo = resumoDoPedidoPed(d)
    const rep = resumo.repositorios[0]
    assert(rep.pedido.desfeito === true && rep.estado === 'precisa-de-pessoa' && rep.pedido.itens[0].estado === 'desfeito', JSON.stringify(rep.pedido))
    assert(/o conferente não julgou o item 1 em duas tentativas.*sem pedir correção ao escritor; peça de novo/.test(rep.pedido.itens[0].porque), rep.pedido.itens[0].porque)
    assert(!JSON.stringify(rep).includes('julgou ERRADO'), 'silêncio não é reprovação')
    assert(/item 1 travou/.test(resumo.precisaDePessoa.join(' ')), JSON.stringify(resumo.precisaDePessoa))
  } finally {
    d.limpar()
  }
  // Dois itens: um atendido e o outro mudo nas duas: tudo ou nada, com o mudo nomeado e o outro "desfeito junto".
  const e = await cenarioPedido()
  try {
    const antes = { api: e.api(), arm: e.arm() }
    const { n } = await pedirPed(e, { autor: 'jean', itens: [ITEM_RETIRAR_PED, { ...ITEM_ACRESCENTAR_PED, id: '2' }] }, {
      escritor: escritorSilencioPed(e, true),
      conferente: conferenteMudoPed((id) => id === '1')
    })
    assert(n.escritor === 1 && n.conferente === 2, JSON.stringify(n))
    assert(e.api() === antes.api && e.arm() === antes.arm && !commitsDaDoc(e).some((h) => /^pedido:/.test(h.assunto)), 'nada devia ficar')
    const [i1, i2] = resumoDoPedidoPed(e).repositorios[0].pedido.itens
    assert(i1.estado === 'desfeito' && /tudo ou nada/.test(i1.porque) && i2.estado === 'desfeito' && /não julgou o item 2 em duas tentativas/.test(i2.porque), JSON.stringify([i1, i2]))
  } finally {
    e.limpar()
  }
  // Teto de custo estourado (cada sessão do dublê custa US$ 0,20): não repergunta e diz isso.
  const f = await cenarioPedido()
  try {
    const { n } = await pedirPed(f, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      tetoUsd: 0.3,
      escritor: escritorSilencioPed(f, false),
      conferente: conferenteMudoPed(() => false)
    })
    assert(n.escritor === 1 && n.conferente === 1, `sem repergunta: ${JSON.stringify(n)}`)
    const porque = resumoDoPedidoPed(f).repositorios[0].pedido.itens[0].porque
    assert(/não foi perguntado de novo/.test(porque) && /teto de custo/.test(porque), porque)
  } finally {
    f.limpar()
  }
  // Veredito que não existe ("ok") é falta de veredito: repergunta; julgado na repergunta, vale.
  const g2 = await cenarioPedido()
  try {
    const { n } = await pedirPed(g2, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorSilencioPed(g2, false),
      conferente: (a, vez) => bloco({ itens: idsDoPromptPed(a.prompt).map((id) => ({ id, veredito: vez === 1 ? 'ok' : 'atendido', prova: 'src/rota.ts:1', porque: 'confere' })) })
    })
    assert(n.escritor === 1 && n.conferente === 2 && g2.api() === PAGINA, JSON.stringify(n))
  } finally {
    g2.limpar()
  }
  // Silêncio na SEGUNDA conferência (depois de um `errado` de verdade e de uma correção): repergunta; se persiste, desfaz com o motivo novo.
  const h = await cenarioPedido()
  try {
    const antes = h.api()
    const { n } = await pedirPed(h, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorSilencioPed(h, false),
      conferente: (a, vez) => (vez === 1 ? bloco({ itens: [{ id: '1', veredito: 'errado', prova: 'x', porque: 'faltou a prova' }] }) : bloco({ itens: [] }))
    })
    assert(n.escritor === 2 && n.conferente === 3, `1 errado, 2ª e repergunta mudas: ${JSON.stringify(n)}`)
    assert(h.api() === antes, 'devia ficar desfeito')
    const it = resumoDoPedidoPed(h).repositorios[0].pedido.itens[0]
    assert(it.estado === 'desfeito' && /não julgou o item 1 em duas tentativas/.test(it.porque), JSON.stringify(it))
  } finally {
    h.limpar()
  }
  // ...e a repergunta da segunda conferência que acerta publica.
  const k = await cenarioPedido()
  try {
    const { n } = await pedirPed(k, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorSilencioPed(k, false),
      conferente: (a, vez) => bloco({ itens: vez === 2 ? [] : [{ id: '1', veredito: vez === 1 ? 'errado' : 'atendido', prova: 'src/rota.ts:1', porque: 'x' }] })
    })
    assert(n.escritor === 2 && n.conferente === 3 && k.api() === PAGINA, JSON.stringify(n))
  } finally {
    k.limpar()
  }
  // `errado` de verdade ("sem prova" na 1ª, errado na 2ª) segue como era: volta ao escritor uma vez, sem repergunta, e desfaz.
  const m = await cenarioPedido()
  try {
    const antes = m.api()
    const { n } = await pedirPed(m, { autor: 'jean', itens: [ITEM_RETIRAR_PED] }, {
      escritor: escritorSilencioPed(m, false),
      conferente: conferentePed((id, vez) => (vez === 1 ? { prova: '' } : { veredito: 'errado', porque: 'a linha era verdadeira' }))
    })
    assert(n.escritor === 2 && n.conferente === 2 && m.api() === antes, JSON.stringify(n))
    const resumo = resumoDoPedidoPed(m)
    assert(!JSON.stringify(resumo).includes('perguntado de novo'), 'errado de verdade não é repergunta')
    assert(/a linha era verdadeira/.test(resumo.repositorios[0].pedido.itens[0].porque), JSON.stringify(resumo.repositorios[0].pedido))
  } finally {
    m.limpar()
  }
  // Um item `errado` e outro mudo: o silêncio manda e o escritor NÃO é chamado para corrigir.
  const o = await cenarioPedido()
  try {
    const { n } = await pedirPed(o, { autor: 'jean', itens: [ITEM_RETIRAR_PED, { ...ITEM_ACRESCENTAR_PED, id: '2' }] }, {
      escritor: escritorSilencioPed(o, true),
      conferente: (a) => bloco({ itens: idsDoPromptPed(a.prompt).filter((id) => id === '1').map((id) => ({ id, veredito: 'errado', prova: 'x', porque: 'ruim' })) })
    })
    assert(n.escritor === 1 && n.conferente === 2, JSON.stringify(n))
  } finally {
    o.limpar()
  }
})

// ---------------------------------------------------------------------------------------------------------------------
// 23/12: o registro de dificuldades (ponte/dificuldades.mjs): os dois gatilhos, que só soltam a varredura e nunca derrubam nada.
// ---------------------------------------------------------------------------------------------------------------------

await verificar('(DIF-1) pós-fechamento: dispara a varredura das dificuldades para qualquer projeto (não depende da chave da passada), uma vez por chamada, e só registra que disparou', async () => {
  const c = montar()
  try {
    const disparos = []
    const r = await posFechamento({ raiz: c.home, slug: SLUG, dispararDificuldades: (a) => (disparos.push(a), { ok: true, disparou: true }) })
    assert(r.ok && disparos.length === 1 && r.dificuldades?.disparou === true, JSON.stringify([r, disparos]))
    assert(disparos[0].apelido === APELIDO && disparos[0].slug === SLUG && disparos[0].home === c.home, JSON.stringify(disparos[0]))
    // O disparador que lança ou devolve erro NÃO derruba o pós-fechamento nem o torna falho.
    const lanca = await posFechamento({ raiz: c.home, slug: SLUG, dispararDificuldades: () => { throw new Error('boom') } })
    assert(lanca.ok === true && lanca.dificuldades?.disparou === false && lanca.erro === undefined, JSON.stringify(lanca))
    const falha = await posFechamento({ raiz: c.home, slug: SLUG, dispararDificuldades: () => ({ ok: false, erro: 'x' }) })
    assert(falha.ok === true && falha.dificuldades?.disparou === false, JSON.stringify(falha))
    // Sem disparador injetado e com MIKOSHI_SEM_FUNDO=1 (as suítes e as simulações): nada é solto.
    const semFundo = await posFechamento({ raiz: c.home, slug: SLUG })
    assert(semFundo.ok === true && semFundo.dificuldades === undefined, JSON.stringify(semFundo))
    // Rodada de teste não entra no registro.
    const t = montar({ teste: true })
    try {
      const x = await posFechamento({ raiz: t.home, slug: SLUG, dispararDificuldades: (a) => (disparos.push(a), { ok: true, disparou: true }) })
      assert(x.ok && disparos.length === 1 && x.dificuldades === undefined, 'rodada de teste disparou')
    } finally {
      t.limpar()
    }
  } finally {
    c.limpar()
  }
})

await verificar('(DIF-2) ouvinte das dificuldades: dispara só no concluir_atividade ok, com o slug; vale para projeto sem a chave da passada; não existe na instância, sem fundo, em teste, em consulta nem sem apelido; nunca lança', async () => {
  const { criarOuvinteDasDificuldades, ouvinteDasDificuldadesSeLigado } = await import(`${url('ponte/ponte-arquiteta.mjs')}?passada=1`)
  const chamadas = []
  const ouvinte = criarOuvinteDasDificuldades((d) => chamadas.push(d), '/home/x', 'proj')
  ouvinte({ event: 'ferramenta-resultado', nome: 'mcp__arquiteta__concluir_atividade', ok: true })
  assert(chamadas.length === 0, 'sem o slug do evento `atividade` não há o que varrer')
  ouvinte({ event: 'atividade', resumo: { slug: SLUG } })
  ouvinte({ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__concluir_atividade' })
  ouvinte({ event: 'ferramenta-resultado', nome: 'mcp__arquiteta__concluir_atividade', ok: false })
  ouvinte({ event: 'ferramenta-resultado', nome: 'mcp__arquiteta__marcar_fase', ok: true })
  assert(chamadas.length === 0, `disparou à toa: ${JSON.stringify(chamadas)}`)
  ouvinte({ event: 'ferramenta-resultado', nome: 'mcp__arquiteta__concluir_atividade', ok: true })
  assert(chamadas.length === 1 && chamadas[0].slug === SLUG && chamadas[0].apelido === 'proj' && chamadas[0].home === '/home/x', JSON.stringify(chamadas))
  criarOuvinteDasDificuldades(() => { throw new Error('x') }, '/h', 'p')({ event: 'atividade', resumo: { slug: SLUG } })
  const base = { modo: undefined, teste: null, executor: false, semFundo: false, apelido: 'proj', home: '/h', disparar: () => {} }
  assert(ouvinteDasDificuldadesSeLigado(base) !== null, 'na VPS, num projeto qualquer, devia ter ouvinte')
  assert(ouvinteDasDificuldadesSeLigado({ ...base, executor: true }) === null, 'dentro da instância não dispara')
  assert(ouvinteDasDificuldadesSeLigado({ ...base, semFundo: true }) === null, 'sem fundo')
  assert(ouvinteDasDificuldadesSeLigado({ ...base, teste: { referencia: 'x' } }) === null, 'rodada de teste')
  assert(ouvinteDasDificuldadesSeLigado({ ...base, modo: 'consulta' }) === null, 'modo consulta')
  assert(ouvinteDasDificuldadesSeLigado({ ...base, apelido: undefined }) === null, 'sem apelido')
})

// Envios por conta (28/12): o commit que NÓS enviamos fora de atividade, declarado, é mudança nossa.
const E = await import(url('ponte/envios-nossos.mjs'))

await verificar('(ENV-1) autoriaDoDiff com envios: soma ao das atividades, o resto segue de fora; sem envios (ou sem casar) o resultado é o de antes; o diff sem fases não muda', () => {
  const base = { repositorio: 'Repo', atividades: [], arquivosDiff: ['a', 'b', 'c'] }
  const envio = { commit: 'abc1234', card: '22685', arquivos: ['b', 'sumiu'], mensagem: 'regra nova' }
  const antes = JSON.stringify(P.autoriaDoDiff(base))
  for (const envios of [undefined, [], [{ ...envio, arquivos: ['sumiu'] }]])
    assert(JSON.stringify(P.autoriaDoDiff({ ...base, envios })) === antes, `mudou com ${JSON.stringify(envios)}: ${JSON.stringify(P.autoriaDoDiff({ ...base, envios }))}`)
  const so = P.autoriaDoDiff({ ...base, envios: [envio, { commit: 'fff0000', card: null, arquivos: ['sumiu'], mensagem: 'x' }] })
  assert(so.atividadeNossa && so.arquivosNossos.join() === 'b' && so.arquivosDeFora.join() === 'a,c', JSON.stringify(so))
  assert(JSON.stringify(so.enviosNossos) === JSON.stringify([{ commit: 'abc1234', card: '22685', mensagem: 'regra nova' }]), JSON.stringify(so.enviosNossos))
  const atividades = [{ fases: [{ repositorio: 'Repo', arquivosTocados: ['Repo/a'] }] }]
  const soma = P.autoriaDoDiff({ ...base, atividades, envios: [envio] })
  assert(soma.arquivosNossos.join() === 'a,b' && soma.arquivosDeFora.join() === 'c', JSON.stringify(soma))
  const semFases = P.autoriaDoDiff({ ...base, atividades: [{ repositorios: [{ nome: 'Repo' }] }], envios: [envio] })
  assert(semFases.arquivosNossos.length === 3 && !semFases.arquivosDeFora.length && semFases.enviosNossos.length === 1, JSON.stringify(semFases))
})

await verificar('(ENV-2) o pedido ao escritor: com envio traz o bloco (commit curto, card, retrato, mensagem citada); sem envio não traz', () => {
  const args = { repositorio: 'Repo', titulos: ['a base andou'], arquivoDoDiff: '/tmp/d', arquivosNossos: ['b'], arquivosDeFora: ['a'], worktree: '/tmp/w', paginas: [], retratos: [], decisoes: [], notas: '', indice: '', tamanhos: [], prefixoIA: 'docs/.IA', clone: '/tmp/c' }
  const sem = P.promptDoEscritor(args)
  assert(!sem.includes('Envios nossos feitos por conta') && sem.includes('ou os envios feitos por conta tocaram'), sem.slice(0, 900))
  const com = P.promptDoEscritor({ ...args, enviosNossos: [{ commit: 'abc1234def5678', card: '22685', retrato: '/h/22685.md', mensagem: 'regra nova\n\n## Regras' }, { commit: '1111111222', card: null, mensagem: 'outro' }] })
  for (const t of ['Envios nossos feitos por conta (fora de atividade)', 'commit `abc1234d` — card 22685', '`/h/22685.md`', '  > regra nova', '  > ## Regras', 'commit `11111112`\n  > outro'])
    assert(com.includes(t), `falta ${t}\n${com.slice(0, 1800)}`)
  assert(!com.includes('\n## Regras'), 'a mensagem virou seção do pedido')
})

/** Base com marca, um commit nosso (src/outra.ts, fora de qualquer página) e um de outra equipe (src/deFora.ts). */
function cenarioDoEnvio() {
  const c = montar()
  gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
  const nosso = empurrar(c.repo, { 'src/outra.ts': 'export const algumaCoisa = 1\n' }, 'feat: passa a somar o frete na nota')
  const fora = empurrar(c.repo, { 'src/deFora.ts': 'export const deFora = 2\n' }, 'de outra equipe')
  conhecer(c)
  P.enfileirar({ home: c.home, apelido: APELIDO, origem: 'base-andou', agora: AGORA })
  return { c, nosso, fora }
}
const NADA_A_FAZER = () => bloco({ paginas: [], decisoes: [], conferidas: [], precisaDePessoa: [], naoDocumentei: 'nada' })

await verificar('(ENV-3) ponta a ponta: item `base-andou` com commit DECLARADO vai ao escritor como mudança nossa, com os arquivos certos, o card e a mensagem', async () => {
  const { c, nosso, fora } = cenarioDoEnvio()
  try {
    const retrato = join(c.home, 'tasks', APELIDO, 'referencia-do-azure')
    mkdirSync(retrato, { recursive: true })
    writeFileSync(join(retrato, '22685.md'), '# Card 22685\n', 'utf8')
    const d = E.declararEnvio({ home: c.home, apelido: APELIDO, repositorio: 'Repo', commit: nosso.slice(0, 10), card: '22685', agora: AGORA })
    assert(d.ok && d.declarado, JSON.stringify(d))
    const { resumo, chamadas } = await rodar(c, { itens: P.lerFila(c.home, APELIDO), escritor: NADA_A_FAZER })
    assert(chamadas.length === 1 && chamadas[0].papel === 'escritor' && resumo.ok, `${chamadas.map((x) => x.papel)} ${JSON.stringify(resumo.falhas)}`)
    const prompt = chamadas[0].prompt
    const [deNos, deFora] = prompt.split('Commits de FORA')
    assert(deNos.includes('`src/outra.ts`') && !deNos.includes('src/deFora.ts'), deNos.slice(-500))
    assert(deFora.split('### Envios')[0].includes('`src/deFora.ts`') && !deFora.split('### Envios')[0].includes('src/outra.ts'), deFora.slice(0, 600))
    assert(prompt.includes(`commit \`${nosso.slice(0, 8)}\` — card 22685`) && prompt.includes('> feat: passa a somar o frete na nota') && prompt.includes(join(retrato, '22685.md')) && !prompt.includes(fora.slice(0, 8)), prompt.slice(0, 2000))
    assert(JSON.stringify(resumo.repositorios[0].enviosNossos) === JSON.stringify([{ commit: nosso, card: '22685' }]), JSON.stringify(resumo.repositorios[0]))
    assert(lerMarca(c).Repo.commit === fora, 'a marca não andou')
  } finally {
    c.limpar()
  }
})

await verificar('(ENV-3b) ponta a ponta com card de task: o escritor recebe `card T3`, sem retrato, e a passada fecha bem', async () => {
  const { c, nosso } = cenarioDoEnvio()
  try {
    E.declararEnvio({ home: c.home, apelido: APELIDO, repositorio: 'Repo', commit: nosso, card: 'T3', agora: AGORA })
    const { resumo, chamadas } = await rodar(c, { itens: P.lerFila(c.home, APELIDO), escritor: NADA_A_FAZER })
    const prompt = chamadas[0]?.prompt ?? ''
    assert(resumo.ok && prompt.includes(`commit \`${nosso.slice(0, 8)}\` — card T3`) && !prompt.includes('retrato do card: `'), `${JSON.stringify(resumo.falhas)} ${prompt.slice(0, 1500)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(ENV-4) o mesmo sem declaração (ou declarado em outro repositório) continua "só commits de fora", sem sessão', async () => {
  const { c, nosso } = cenarioDoEnvio()
  try {
    E.declararEnvio({ home: c.home, apelido: APELIDO, repositorio: 'Outro', commit: nosso })
    const { resumo, chamadas } = await rodar(c, { itens: P.lerFila(c.home, APELIDO) })
    const r = resumo.repositorios[0]
    assert(!chamadas.length && r.estado === 'sem-trabalho' && /só commits de fora/.test(r.motivo) && !('enviosNossos' in r), JSON.stringify(r))
  } finally {
    c.limpar()
  }
})

await verificar('(ENV-6) card de task (projeto sem Azure): grava, lê e sai no pedido ao escritor, sem retrato e sem erro', () => {
  const home = mkdtempSync(join(tmpdir(), 'envios-task-'))
  try {
    mkdirSync(join(home, 'tasks', APELIDO), { recursive: true })
    for (const [i, card] of ['T3', 'P12', '22143.1'].entries()) {
      const d = E.declararEnvio({ home, apelido: APELIDO, repositorio: 'Repo', commit: `abc123${i}`, card, agora: AGORA })
      assert(d.ok && d.declarado, `${card}: ${JSON.stringify(d)}`)
    }
    assert(E.lerEnvios({ home, apelido: APELIDO }).map((e) => e.card).join() === 'T3,P12,22143.1', JSON.stringify(E.lerEnvios({ home, apelido: APELIDO })))
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

await verificar('(ENV-5) o registro: idempotente, cada validação recusa sem gravar, `lerEnvios` pula linha estragada e repetida, e a CLI sai com 0 ou 2 e uma linha JSON', () => {
  const home = mkdtempSync(join(tmpdir(), 'envios-teste-'))
  try {
    mkdirSync(join(home, 'tasks', APELIDO), { recursive: true })
    const arquivo = E.arquivoDosEnvios(home, APELIDO)
    assert(arquivo === join(home, 'tasks', APELIDO, 'documentacao', 'envios-nossos.jsonl'), arquivo)
    assert(Array.isArray(E.lerEnvios({ home, apelido: APELIDO })) && !E.lerEnvios({ home, apelido: APELIDO }).length, 'arquivo ausente')
    const bom = { home, apelido: APELIDO, repositorio: 'Core', commit: 'ABC1234', agora: AGORA }
    for (const ruim of [
      { apelido: 'Nao Vale' }, { apelido: '../x' }, { apelido: 'semprojeto' }, { repositorio: 'a/b' }, { repositorio: '' },
      { commit: 'abc12' }, { commit: 'zzzzzzz' }, { commit: 'a'.repeat(41) }, { commit: undefined }, { card: '12' }, { card: '0123' }, { card: 'T0' }, { card: 'X3' }
    ]) {
      const r = E.declararEnvio({ ...bom, ...ruim })
      assert(r.ok === false && typeof r.erro === 'string' && r.erro, `${JSON.stringify(ruim)} -> ${JSON.stringify(r)}`)
    }
    assert(/projeto desconhecido/.test(E.declararEnvio({ ...bom, apelido: 'semprojeto' }).erro) && !existsSync(arquivo) && !existsSync(join(home, 'tasks', 'semprojeto')), 'recusa gravou')
    const um = E.declararEnvio(bom)
    const dois = E.declararEnvio({ ...bom, commit: 'abc1234', card: '22685' })
    assert(um.declarado === true && dois.ok && dois.declarado === false && um.arquivo === arquivo, JSON.stringify([um, dois]))
    assert(readFileSync(arquivo, 'utf8') === `${JSON.stringify({ em: AGORA().toISOString(), repositorio: 'Core', commit: 'abc1234', card: null, origem: 'por-conta' })}\n`, readFileSync(arquivo, 'utf8'))
    // Linha cortada no meio e par repetido por fora: a nova linha não gruda na cortada.
    appendFileSync(arquivo, `${readFileSync(arquivo, 'utf8')}{"repositorio":"Core","commit":"--all"}\n{"repositorio":"Co`)
    assert(E.declararEnvio({ ...bom, commit: 'def5678', card: 22685 }).declarado, 'não gravou depois da linha cortada')
    const lidos = E.lerEnvios({ home, apelido: APELIDO })
    assert(lidos.map((e) => `${e.commit}:${e.card}`).join() === 'abc1234:null,def5678:22685', JSON.stringify(lidos))

    const cli = (...args) => {
      const r = spawnSync(process.execPath, [join(process.cwd(), 'ponte/envios-nossos.mjs'), ...args], { encoding: 'utf8' })
      assert(r.stdout.trim().split('\n').length === 1, `${r.stdout}${r.stderr}`)
      return { status: r.status, ...JSON.parse(r.stdout) }
    }
    const args = ['declarar', '--projeto', APELIDO, '--repositorio', 'Core', '--commit', '0123456789', '--card', '22685', '--home', home]
    const a = cli(...args)
    const b = cli(...args)
    assert(a.status === 0 && a.ok && a.declarado === true && a.arquivo === arquivo && b.status === 0 && b.declarado === false, JSON.stringify([a, b]))
    const lista = cli('listar', '--projeto', APELIDO, '--home', home)
    assert(lista.status === 0 && lista.envios.length === 3, JSON.stringify(lista))
    assert(a.declarados === 1 && b.declarados === 0 && um.declarados === 1 && dois.declarados === 0, JSON.stringify([a, b, um, dois]))
    // Vários commits numa chamada: tudo ou nada.
    const varios = (...commits) => cli('declarar', '--projeto', APELIDO, '--repositorio', 'Core', ...commits.flatMap((x) => ['--commit', x]), '--home', home)
    const linhas = () => readFileSync(arquivo, 'utf8').split('\n').length
    let n = linhas()
    const par = varios('aaaaaaa1', 'aaaaaaa2')
    assert(par.status === 0 && par.declarado === true && par.declarados === 2 && linhas() === n + 2, JSON.stringify(par))
    n = linhas()
    const misto = varios('aaaaaaa2', 'aaaaaaa3', 'AAAAAAA3')
    assert(misto.status === 0 && misto.declarado === true && misto.declarados === 1 && linhas() === n + 1, JSON.stringify(misto))
    const antesDoRuim = readFileSync(arquivo, 'utf8')
    const ruimNoMeio = varios('bbbbbbb1', 'xyz', 'bbbbbbb2')
    assert(ruimNoMeio.status === 2 && ruimNoMeio.ok === false && /commit inválido/.test(ruimNoMeio.erro), JSON.stringify(ruimNoMeio))
    const repetida = cli('declarar', '--projeto', APELIDO, '--projeto', APELIDO, '--repositorio', 'Core', '--commit', 'bbbbbbb1', '--home', home)
    assert(repetida.status === 2 && /repetido/.test(repetida.erro), JSON.stringify(repetida))
    assert(readFileSync(arquivo, 'utf8') === antesDoRuim, 'a recusa gravou')
    for (const ruim of [[], ['apagar'], ['declarar', '--projeto', APELIDO, '--home', home], [...args, '--card'], ['declarar', '--crad', '22685'], ['listar', '--projeto', 'X Y']]) {
      const r = cli(...ruim)
      assert(r.status === 2 && r.ok === false && r.erro, `${JSON.stringify(ruim)} -> ${JSON.stringify(r)}`)
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------------------------------------------------
// 28/12/2026: a REVISÃO de hora em hora (item `revisao`): o que se mexeu desde a marca própria, página inteira e cobertura.
// ---------------------------------------------------------------------------------------------------------------------

const DEPOIS = (min) => () => new Date(AGORA().getTime() + min * 60_000)
const lerRev = (c) => JSON.parse(readFileSync(join(c.doc, 'revisao.json'), 'utf8'))
const gravarRev = (c, x) => writeFileSync(join(c.doc, 'revisao.json'), JSON.stringify(x), 'utf8')
const docArgs = (c) => ({ home: c.home, apelido: APELIDO, repositorio: 'Repo', pastaIA: c.ia })
const pedirRevisao = (c, agora = AGORA) =>
  P.enfileirarRevisao({ home: c.home, apelido: APELIDO, agora, env: CHAVE_LIGADA })
const escreverPagina = (c, rel, texto) => {
  mkdirSync(join(c.ia, rel, '..'), { recursive: true })
  writeFileSync(join(c.ia, rel), texto, 'utf8')
}
const CITA = 'A função buscarPecaPorCodigo recebe o código.'
const nomeDaPagina = (i) => `verdade/p${String(i).padStart(2, '0')}.md`

/** Base conhecida e marcada para a revisão: `citam` páginas que citam o código (p01..), `soltas` que não citam nada (s01..). */
function cenarioRevisao({ citam = 1, soltas = 0 } = {}) {
  const c = montar()
  conhecer(c)
  for (let i = 1; i <= citam; i++) escreverPagina(c, nomeDaPagina(i), `# P${i}\n\n${CITA}\n`)
  for (let i = 1; i <= soltas; i++)
    escreverPagina(c, `verdade/s0${i}.md`, `# S${i}\n\nNada de código aqui.\n`)
  gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
  const r = pedirRevisao(c, DEPOIS(-120))
  assert(r.ok && !r.enfileirado, JSON.stringify(r))
  return c
}
const paginasDoPrompt = (prompt) =>
  [
    ...prompt
      .split('## Páginas do lote')[1]
      .split('## Cards')[0]
      .matchAll(/^- `(docs\/\.IA\/[^`]+)`/gm)
  ].map((m) => m[1])
const NADA = () =>
  bloco({ paginas: [], decisoes: [], conferidas: [], precisaDePessoa: [], cobertura: [] })
const idsDaCobertura = (prompt) => [...prompt.matchAll(/^- id `([^`]+)`/gm)].map((m) => m[1])
const CONFERE_TUDO = (a) =>
  bloco({
    afirmacoes: [],
    decisoes: [],
    cobertura: idsDaCobertura(a.prompt).map((id) => ({ id, ok: true }))
  })

async function correrRevisao(
  c,
  {
    escritor = NADA,
    conferente = CONFERE_TUDO,
    agora = AGORA,
    tetoUsd,
    ensaio,
    enfileirar = true
  } = {}
) {
  const chamadas = []
  const rodarSessao = async (a) => {
    chamadas.push(a)
    const n = chamadas.filter((x) => x.papel === a.papel).length
    const r = await (a.papel === 'escritor' ? escritor : conferente)(a, n)
    return typeof r === 'string' ? { resultado: r, custoUsd: 0.5 } : r
  }
  const base = {
    home: c.home,
    apelido: APELIDO,
    agora,
    rodarSessao,
    decisoes: registroDe(),
    env: CHAVE_LIGADA
  }
  const r = enfileirar ? await P.revisar({ ...base, ensaio, tetoUsd }) : await P.rodarCorredor(base)
  const passadas = join(c.doc, 'passadas')
  const resumo = ensaio
    ? JSON.parse(readFileSync(join(ensaio, 'resumo.json'), 'utf8'))
    : existsSync(passadas)
      ? JSON.parse(readFileSync(join(passadas, readdirSync(passadas).sort().at(-1)), 'utf8'))
      : null
  return { r, resumo, chamadas }
}

await verificar(
  '(REV-1) primeira vez: só grava as marcas, não enfileira e não abre sessão; nada mudou desde então não enfileira',
  () => {
    const c = montar()
    try {
      conhecer(c)
      const r = pedirRevisao(c)
      assert(r.ok && !r.enfileirado && !P.lerFila(c.home, APELIDO).length, JSON.stringify(r))
      const m = lerRev(c).repositorios.Repo
      assert(
        m.codigo === g(c.repo.clone, ['rev-parse', 'HEAD']) &&
          m.documentacao === G.cabeca(docArgs(c)) &&
          m.documentacao,
        JSON.stringify(m)
      )
      const de = pedirRevisao(c, DEPOIS(90))
      assert(
        de.ok &&
          !de.enfileirado &&
          /nada mudou/.test(de.motivo) &&
          !P.lerFila(c.home, APELIDO).length,
        JSON.stringify(de)
      )
      assert(!existsSync(join(c.doc, 'passadas')), 'rodou passada')
      assert(
        P.retratoDaDocumentacao({ home: c.home, apelido: APELIDO }).revisao.repositorios.Repo
          .codigo === m.codigo,
        'estado sem a marca'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(REV-2) menos de 50 minutos da última não enfileira mesmo com mudança; depois enfileira um só',
  () => {
    const c = cenarioRevisao()
    try {
      gravarRev(c, { ...lerRev(c), ultima: AGORA().toISOString() })
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const cedo = pedirRevisao(c, DEPOIS(49))
      assert(
        !cedo.enfileirado && /50 minutos/.test(cedo.motivo) && !P.lerFila(c.home, APELIDO).length,
        JSON.stringify(cedo)
      )
      const trava = P.pegarTrava({ home: c.home, apelido: APELIDO, agora: DEPOIS(51) })
      assert(/rodando/.test(pedirRevisao(c, DEPOIS(51)).motivo), 'com trava enfileirou')
      trava.soltar()
      const ok = pedirRevisao(c, DEPOIS(51))
      assert(
        ok.enfileirado && P.lerFila(c.home, APELIDO)[0].origem === 'revisao',
        JSON.stringify(ok)
      )
      assert(/já há uma revisão/.test(pedirRevisao(c, DEPOIS(52)).motivo), 'duplicou')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(REV-3) páginas na ordem certa (nas duas, só do código, só da documentação); a 13ª vira pendente e é a primeira da seguinte; a marca da documentação fica depois do commit',
  async () => {
    const c = cenarioRevisao({ citam: 11, soltas: 1 })
    try {
      // p05 mudou nas duas pontas, s01 só na documentação; a api.md e as p cita o código que mudou.
      appendFileSync(join(c.ia, nomeDaPagina(5)), 'Linha escrita pelo fluxo.\n')
      appendFileSync(join(c.ia, 'verdade/s01.md'), 'Linha escrita pelo fluxo.\n')
      G.commitar({ ...docArgs(c), mensagem: 'fluxo normal' })
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const antes = G.cabeca(docArgs(c))
      const { r, resumo, chamadas } = await correrRevisao(c, {
        escritor: (a, n) => {
          if (n === 1)
            appendFileSync(
              join(a.cwd, 'docs/.IA', nomeDaPagina(5)),
              'Recebe também a filial (`src/rota.ts`).\n'
            )
          return NADA()
        }
      })
      assert(r.ok, JSON.stringify(resumo.falhas))
      const lotes = chamadas
        .filter((x) => x.papel === 'escritor')
        .map((x) => paginasDoPrompt(x.prompt))
      const todas = lotes.flat()
      assert(lotes.length === 2 && todas.length === 12, JSON.stringify(lotes))
      assert(
        todas[0].endsWith('p05.md') && !todas.some((x) => x.endsWith('s01.md')),
        JSON.stringify(todas)
      )
      const rv = resumo.repositorios[0].revisao
      assert(
        resumo.origem === 'revisao' &&
          rv.paginasRevisadas.length === 12 &&
          rv.paginasMudadas.join() === `docs/.IA/${nomeDaPagina(5)}` &&
          rv.pendentes.join() === 'docs/.IA/verdade/s01.md',
        JSON.stringify(rv)
      )
      const m = lerRev(c).repositorios.Repo
      assert(
        m.codigo === g(c.repo.clone, ['rev-parse', 'HEAD']) &&
          m.documentacao !== antes &&
          m.documentacao === G.cabeca(docArgs(c)),
        JSON.stringify(m)
      )
      assert(commitsDaDoc(c)[0].assunto.startsWith('revisão: '), commitsDaDoc(c)[0].assunto)
      assert(lerMarca(c).Repo.commit !== m.codigo, 'a revisão moveu a marca da passada comum')
      // A seguinte: só a pendente, sem rever o que a própria revisão escreveu.
      assert(pedirRevisao(c, DEPOIS(60)).enfileirado, 'não enfileirou pela pendente')
      const seg = await correrRevisao(c, { agora: DEPOIS(61), enfileirar: false })
      assert(
        paginasDoPrompt(seg.chamadas[0].prompt).join() === 'docs/.IA/verdade/s01.md',
        seg.chamadas[0].prompt
      )
      assert(lerRev(c).repositorios.Repo.pendentes.length === 0, 'pendente ficou')
      const fim = pedirRevisao(c, DEPOIS(180))
      assert(
        !fim.enfileirado && /nada mudou/.test(fim.motivo),
        `a revisão se revisou: ${JSON.stringify(fim)}`
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(REV-3b) a ordem pura: pendentes, nas duas, só do código, só da documentação; já vista não volta',
  () => {
    const r = P.paginasDaRevisao({
      pendentes: ['z'],
      daDocumentacao: ['a', 'b', 'v'],
      doCodigo: [
        { arquivo: 'c', motivos: [] },
        { arquivo: 'b', motivos: [] }
      ],
      jaVistas: ['v'],
      teto: 3
    })
    assert(
      r.paginas.map((x) => x.arquivo).join() === 'z,b,c' && r.sobra.join() === 'a',
      JSON.stringify(r)
    )
  }
)

await verificar(
  '(REV-4) missão, período (stat, nossos x de fora) e cobertura: falta vira escrita, "está em" não confirmado volta para correção; modelos e esforços da revisão',
  async () => {
    const c = cenarioRevisao()
    try {
      const nosso = empurrar(
        c.repo,
        { 'src/rota.ts': CODIGO_V2 },
        'feat: a busca passa a exigir a filial'
      )
      const daAtividade = empurrar(
        c.repo,
        { 'src/frete.ts': 'export const frete = 1\n' },
        'feat: frete passa a ser somado'
      )
      const fora = empurrar(c.repo, { 'src/deFora.ts': 'export const x = 1\n' }, 'de outra equipe')
      E.declararEnvio({
        home: c.home,
        apelido: APELIDO,
        repositorio: 'Repo',
        commit: nosso,
        agora: AGORA
      })
      // A atividade do período, como uma passada a deixou registrada.
      const cab = {
        slug: SLUG,
        titulo: 't',
        repositorios: [{ nome: 'Repo' }],
        fases: [{ numero: 1, nome: 'f', arquivosTocados: ['src/frete.ts'] }]
      }
      writeFileSync(
        join(c.pasta, 'observacoes', 'para-documentar.md'),
        `# x\n\n\`\`\`json\n${JSON.stringify(cab)}\n\`\`\`\n`,
        'utf8'
      )
      mkdirSync(join(c.doc, 'passadas'), { recursive: true })
      writeFileSync(
        join(c.doc, 'passadas', `${DEPOIS(-60)().toISOString()}.json`),
        JSON.stringify({ itens: [{ slug: SLUG, origem: 'atividade' }] }),
        'utf8'
      )
      const PAG = 'docs/.IA/verdade/p01.md'
      const { r, resumo, chamadas } = await correrRevisao(c, {
        escritor: (a, n) => {
          const arquivo = join(a.cwd, PAG)
          if (n === 1) {
            appendFileSync(arquivo, 'A busca exige a filial (`src/rota.ts`).\n')
            return bloco({
              paginas: [],
              decisoes: [],
              conferidas: [],
              precisaDePessoa: [],
              cobertura: [
                {
                  commit: 'C1',
                  comportamento: 'a busca exige a filial',
                  estado: 'escrito',
                  pagina: PAG,
                  frase: 'A busca exige a filial (`src/rota.ts`).'
                },
                {
                  commit: 'C2',
                  comportamento: 'o frete é somado',
                  estado: 'ja-estava',
                  pagina: PAG,
                  frase: CITA
                }
              ]
            })
          }
          appendFileSync(arquivo, 'O frete é somado (`src/frete.ts`).\n')
          return bloco({
            cobertura: [
              {
                id: 'C2.1',
                commit: 'C2',
                comportamento: 'o frete é somado',
                estado: 'escrito',
                pagina: PAG,
                frase: 'O frete é somado (`src/frete.ts`).'
              }
            ]
          })
        },
        conferente: (a, n) =>
          bloco({
            afirmacoes: [],
            decisoes: [],
            cobertura: idsDaCobertura(a.prompt).map((id) => ({
              id,
              ok: !(n === 1 && id === 'C2.1'),
              porque: 'a frase não fala de frete'
            }))
          })
      })
      assert(r.ok, JSON.stringify(resumo.falhas))
      const e = chamadas.filter((x) => x.papel === 'escritor')
      const conf = chamadas.filter((x) => x.papel === 'conferente')
      assert(e.length === 2 && conf.length === 2, chamadas.map((x) => x.papel).join())
      assert(
        e[0].systemPrompt.includes('Missão desta passada: REVISÃO') &&
          !e[0].systemPrompt.includes('VISTORIA') &&
          conf[0].systemPrompt.includes('Missão desta conferência: REVISÃO'),
        'missão'
      )
      const [deNos, deFora] = e[0].prompt.split('### Commits de FORA')
      assert(
        e[0].prompt.includes('git diff --stat') && /src\/rota\.ts\s+\|/.test(e[0].prompt),
        'sem stat'
      )
      assert(
        deNos.includes(`C1: commit \`${nosso.slice(0, 8)}\``) &&
          deNos.includes(`C2: commit \`${daAtividade.slice(0, 8)}\``) &&
          !deNos.includes(fora.slice(0, 8)) &&
          deNos.includes('> feat: a busca passa a exigir a filial'),
        deNos.slice(-900)
      )
      assert(
        deFora.includes(fora.slice(0, 8)) && e[0].prompt.includes('## Lista de cobertura'),
        deFora.slice(0, 600)
      )
      assert(e[1].prompt.includes('cobertura C2.1'), e[1].prompt)
      assert(idsDaCobertura(conf[1].prompt).join() === 'C2.1', conf[1].prompt)
      assert(
        e.every((x) => x.modelo === 'claude-sonnet-5-6' && x.esforco === 'high'),
        'escritor'
      )
      assert(
        conf.every((x) => x.modelo === 'claude-opus-5-6' && x.esforco === 'medium'),
        'conferente'
      )
      const k = resumo.repositorios[0].revisao.cobertura
      assert(
        k.total === 2 &&
          k.escritos === 2 &&
          k.jaEstavam === 0 &&
          k.semVeredito === 0 &&
          !resumo.precisaDePessoa.length,
        JSON.stringify([k, resumo.precisaDePessoa])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(REV-5) cobertura sem resposta ou que segue faltando vai a uma pessoa; silêncio do conferente conta como sem veredito',
  async () => {
    const c = cenarioRevisao()
    try {
      const um = empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 }, 'regra um')
      const dois = empurrar(c.repo, { 'src/a.ts': 'export const a = 1\n' }, 'regra dois')
      for (const commit of [um, dois])
        E.declararEnvio({
          home: c.home,
          apelido: APELIDO,
          repositorio: 'Repo',
          commit,
          agora: AGORA
        })
      const { resumo, chamadas } = await correrRevisao(c, {
        escritor: () =>
          bloco({
            cobertura: [
              {
                commit: 'C1',
                comportamento: 'regra um',
                estado: 'ja-estava',
                pagina: 'docs/.IA/verdade/p01.md',
                frase: CITA
              }
            ]
          }),
        conferente: () => bloco({ afirmacoes: [] })
      })
      assert(chamadas.filter((x) => x.papel === 'escritor').length === 2, 'sem correção')
      const k = resumo.repositorios[0].revisao.cobertura
      assert(
        k.total === 2 &&
          k.semVeredito === 2 &&
          resumo.precisaDePessoa.length === 1 &&
          resumo.precisaDePessoa[0].includes(dois.slice(0, 8)),
        JSON.stringify([k, resumo.precisaDePessoa])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(REV-6) teto de custo: o que sobrou vai a pendentes e a marca não anda; a seguinte vê só o que faltou e fecha',
  async () => {
    const c = cenarioRevisao({ citam: 11 })
    try {
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const antes = lerRev(c).repositorios.Repo
      const um = await correrRevisao(c, { tetoUsd: 0.4 })
      const m = lerRev(c).repositorios.Repo
      assert(
        um.chamadas.filter((x) => x.papel === 'escritor').length === 1 &&
          m.codigo === antes.codigo &&
          m.documentacao === antes.documentacao &&
          m.pendentes.length === 2,
        JSON.stringify([m, um.resumo.avisos])
      )
      assert(
        um.resumo.avisos.some((x) => /revisão parou no teto/.test(x)),
        JSON.stringify(um.resumo.avisos)
      )
      const dois = await correrRevisao(c, { agora: DEPOIS(60) })
      assert(paginasDoPrompt(dois.chamadas[0].prompt).length === 2, dois.chamadas[0].prompt)
      const d = lerRev(c).repositorios.Repo
      assert(
        d.codigo === g(c.repo.clone, ['rev-parse', 'HEAD']) && !d.pendentes.length && !d.vistas,
        JSON.stringify(d)
      )
      assert(P.TETO_DA_REVISAO_USD === 6, 'teto')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(REV-7) revisão que não avança 3 vezes na mesma ponta para de ser enfileirada',
  async () => {
    const c = cenarioRevisao()
    try {
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      for (let i = 0; i < 3; i++) {
        assert(pedirRevisao(c, DEPOIS(60 * (i + 1))).enfileirado, `tentativa ${i + 1}`)
        await correrRevisao(c, {
          agora: DEPOIS(60 * (i + 1)),
          enfileirar: false,
          escritor: () => {
            throw new Error('caiu')
          }
        })
      }
      const r = pedirRevisao(c, DEPOIS(600))
      assert(!r.enfileirado, JSON.stringify(r))
      assert(lerRev(c).repositorios.Repo.pendentes.length, 'sem pendentes')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(REV-8) `revisao` na fila não impede o baseAndou, roda depois dos outros e não muda modelo nem esforço da passada comum; não aparece como documentação atrasada',
  async () => {
    const c = cenarioRevisao()
    try {
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      assert(pedirRevisao(c, DEPOIS(-5)).enfileirado, 'sem revisão')
      assert(
        P.estadoDaDocumentacao(c.home, APELIDO, { agora: AGORA }).emDia,
        'revisão contou como atraso'
      )
      const b = olhar(c)
      assert(b.enfileirado && P.lerFila(c.home, APELIDO).length === 2, JSON.stringify(b))
      const { chamadas } = await correrRevisao(c, {
        enfileirar: false,
        conferente: (a) =>
          a.systemPrompt.includes('REVISÃO')
            ? CONFERE_TUDO(a)
            : bloco({ afirmacoes: [], decisoes: [], dirigidas: [] })
      })
      const e = chamadas.filter((x) => x.papel === 'escritor')
      assert(
        e.length === 2 &&
          !e[0].systemPrompt.includes('REVISÃO') &&
          e[1].systemPrompt.includes('REVISÃO'),
        String(e.length)
      )
      assert(
        chamadas
          .filter((x) => !x.systemPrompt.includes('REVISÃO'))
          .every((x) => x.modelo === 'claude-sonnet-5-5' && x.esforco === 'medium'),
        'a comum mudou'
      )
      assert(!P.lerFila(c.home, APELIDO).length, 'fila sobrou')
    } finally {
      c.limpar()
    }
  }
)

await verificar('(REV-9) `--ensaio` não commita, não move marca e não mexe na fila', async () => {
  const c = cenarioRevisao()
  try {
    empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
    const marca = readFileSync(join(c.doc, 'revisao.json'), 'utf8')
    const head = G.cabeca(docArgs(c))
    const pasta = join(c.raiz, 'ensaio')
    const { resumo } = await correrRevisao(c, {
      ensaio: pasta,
      escritor: (a) => {
        appendFileSync(join(a.cwd, 'docs/.IA/verdade/p01.md'), 'Recebe a filial (`src/rota.ts`).\n')
        return NADA()
      }
    })
    assert(
      resumo.origem === 'revisao' &&
        readFileSync(join(pasta, 'documentacao.diff'), 'utf8').includes('Recebe a filial'),
      JSON.stringify(resumo.falhas)
    )
    assert(
      readFileSync(join(c.doc, 'revisao.json'), 'utf8') === marca &&
        G.cabeca(docArgs(c)) === head &&
        !P.lerFila(c.home, APELIDO).length,
      'mexeu'
    )
  } finally {
    c.limpar()
  }
})

await verificar(
  '(REV-10) o condutor pede a revisão só com `--aplicar`, roda o corredor por ela, e só a execução do temporizador conta',
  async () => {
    const B = await import(url('ponte/base-andou-da-documentacao.mjs'))
    const feitos = []
    const deps = (enfileirado) => ({
      projetos: () => [{ apelido: 'a', pasta: null }],
      ligada: () => true,
      conferir: () => ({ ok: true, andou: [] }),
      revisar: () => (
        feitos.push('revisar'),
        { ok: true, enfileirado, motivo: enfileirado ? undefined : 'nada mudou' }
      ),
      rodar: async () => (feitos.push('rodar'), { ok: true, passadas: 1 }),
      escrever: () => {}
    })
    await B.rodarBaseAndou({ home: '/x', aplicar: false }, deps(true))
    assert(!feitos.length, feitos.join())
    const n = await B.rodarBaseAndou({ home: '/x', aplicar: true }, deps(false))
    assert(feitos.join() === 'revisar' && n.projetos[0].revisao === 'nada mudou', feitos.join())
    const s = await B.rodarBaseAndou({ home: '/x', aplicar: true }, deps(true))
    assert(
      feitos.join() === 'revisar,revisar,rodar' && s.projetos[0].revisao === 'enfileirada',
      feitos.join()
    )
    const inicio = Date.parse('2026-12-28T14:17:01Z')
    const com = (saida) => B.disparadoPeloTemporizador({ inicio, execFn: () => saida })
    assert(
      com('Mon 2026-12-28 14:17:00 UTC\n') &&
        !com('Mon 2026-12-28 13:17:00 UTC\n') &&
        !com('n/a\n'),
      'temporizador'
    )
    assert(
      !B.disparadoPeloTemporizador({
        inicio,
        execFn: () => {
          throw new Error('sem systemd')
        }
      }),
      'sem systemd'
    )
  }
)

// ---- O passo das ARMADILHAS da revisão: item por item, lotes, conferência sem modelo, conferente e marcas.

const ARM = 'docs/.IA/ARMADILHAS.md'
const itemArm = (titulo, corpo) => `## ${titulo}\n\n${corpo}\n`
const paginaArm = (itens) => `# Armadilhas\n\n${itens.join('\n')}`
const lerArm = (c) => readFileSync(join(c.ia, 'ARMADILHAS.md'), 'utf8')
const COMENTARIO = '// O código vai sem filial porque a rota é por empresa'

/** Base com comentário no código, página de verdade e um ADR que apontam "ver ARMADILHAS", e a marca da revisão já feita. */
function cenarioArmadilhas(
  titulos = ['Um', 'Dois', 'Tres', 'Quatro', 'Cinco', 'Seis'],
  { marcar = true, corpo } = {}
) {
  const c = montar()
  conhecer(c)
  empurrar(c.repo, {
    'src/comentado.ts': `${COMENTARIO}\nexport const a = 1\n`,
    'src/pedidoEspecial.ts': 'export const b = 1\n'
  })
  escreverPagina(
    c,
    'verdade/frete.md',
    '# Frete\n\nO frete soma no total.\n\nPara o caso, ver ARMADILHAS (Um).\n'
  )
  escreverPagina(c, 'verdade/decisoes/a.md', 'Status: aceita\n\n# A\n\nVer ARMADILHAS (Um).\n')
  escreverPagina(
    c,
    'ARMADILHAS.md',
    paginaArm(
      titulos.map((t) =>
        itemArm(t, corpo?.(t) ?? `Sintoma do ${t}.\nComo evitar: cuidado com o ${t}.`)
      )
    )
  )
  gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
  if (marcar) {
    mkdirSync(c.doc, { recursive: true })
    G.garantir(docArgs(c))
    G.commitar({ ...docArgs(c), mensagem: 'base' })
    gravarRev(c, {
      repositorios: {
        Repo: {
          codigo: g(c.repo.clone, ['rev-parse', 'HEAD']),
          documentacao: G.cabeca(docArgs(c)),
          em: AGORA().toISOString(),
          pendentes: []
        }
      }
    })
  }
  return c
}
const eDasArmadilhas = (a) => a.systemPrompt.includes('## Missão: ARMADILHAS')
const titulosDoLote = (prompt) =>
  [...prompt.split('## Os itens do lote')[1].matchAll(/^## (.+)$/gm)].map((m) => m[1])
const titulosConferidos = (prompt) => [...prompt.matchAll(/^### título `(.+?)`/gm)].map((m) => m[1])
const manter = (titulo) => ({
  titulo,
  verdade: 'certa',
  prova: 'src/rota.ts',
  regra: 'passa',
  veredito: 'manter'
})
const arm = (lista) => bloco({ armadilhas: lista })
const OK_TUDO = (a) => arm(titulosConferidos(a.prompt).map((titulo) => ({ titulo, ok: true })))
/** O escritor de mentira: `planos[titulo] = { resposta, corpo }` (corpo `null` tira o item); o resto é "manter". */
const escritorDe = (planos) => (a) => {
  if (!a.prompt.includes('## Os itens do lote')) return NADA()
  const titulos = titulosDoLote(a.prompt)
  const arquivo = join(a.cwd, ARM)
  let texto = readFileSync(arquivo, 'utf8')
  for (const t of titulos) {
    const plano = planos[t]
    if (!plano || plano.corpo === undefined) continue
    const rx = new RegExp(`## ${t}\\n[\\s\\S]*?(?=\\n## |$)`)
    texto = texto.replace(rx, plano.corpo === null ? '' : itemArm(t, plano.corpo))
  }
  writeFileSync(arquivo, texto, 'utf8')
  return arm(titulos.map((t) => ({ ...manter(t), ...(planos[t]?.resposta ?? {}) })))
}
const resumoArm = (resumo) => resumo.repositorios[0].armadilhas

await verificar(
  '(ARM-1) primeira vez: todos os itens, em lotes de 20; sem mudança nenhum volta e a revisão nem é enfileirada',
  async () => {
    const titulos = Array.from({ length: 45 }, (_, i) => `Item ${i + 1}`)
    const c = cenarioArmadilhas(titulos, { marcar: false })
    try {
      assert(pedirRevisao(c).enfileirado, 'a primeira vez não enfileirou')
      const { resumo, chamadas } = await correrRevisao(c, {
        enfileirar: false,
        escritor: escritorDe({})
      })
      const lotes = chamadas
        .filter((x) => x.papel === 'escritor')
        .map((x) => titulosDoLote(x.prompt).length)
      assert(lotes.join() === '20,20,5' && chamadas.every(eDasArmadilhas), lotes.join())
      assert(
        chamadas.every((x) => x.modelo === 'claude-sonnet-5-6' && x.esforco === 'high'),
        'modelo'
      )
      const n = resumoArm(resumo)
      assert(
        n.revisados === 45 &&
          n.mantidos === 45 &&
          n.itensDaPagina === 45 &&
          n.linhasAntes === n.linhasDepois,
        JSON.stringify(n)
      )
      assert(Object.keys(lerRev(c).repositorios.Repo.armadilhas.itens).length === 45, 'marcas')
      assert(
        P.retratoDaDocumentacao({ home: c.home, apelido: APELIDO }).armadilhasSemMarca.Repo === 0,
        'estado'
      )
      const de = pedirRevisao(c, DEPOIS(120))
      assert(!de.enfileirado && /nada mudou/.test(de.motivo), JSON.stringify(de))
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(ARM-2) depois entram só o item editado e o que cita arquivo do diff do período',
  async () => {
    const c = cenarioArmadilhas(['Um', 'Dois', 'Tres'], {
      corpo: (t) =>
        t === 'Dois' ? 'Ao mexer em `src/pedidoEspecial.ts`, cuidado.' : `Cuidado com o ${t}.`
    })
    try {
      await correrRevisao(c, { escritor: escritorDe({}) })
      assert(
        P.retratoDaDocumentacao({ home: c.home, apelido: APELIDO }).armadilhasSemMarca.Repo === 0,
        'sem marca'
      )
      writeFileSync(
        join(c.ia, 'ARMADILHAS.md'),
        lerArm(c).replace('Cuidado com o Tres.', 'Cuidado redobrado.'),
        'utf8'
      )
      assert(
        P.retratoDaDocumentacao({ home: c.home, apelido: APELIDO }).armadilhasSemMarca.Repo === 1,
        'editado sem marca'
      )
      empurrar(c.repo, { 'src/pedidoEspecial.ts': 'export const b = 2\n' })
      const { chamadas } = await correrRevisao(c, { agora: DEPOIS(60), escritor: escritorDe({}) })
      const lote = chamadas.filter(eDasArmadilhas).flatMap((x) => titulosDoLote(x.prompt))
      assert(lote.sort().join() === 'Dois,Tres', lote.join())
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(ARM-3) cada veredito aplicado; a frase de verdade/ é acertada, o ADR não é tocado; resumo e commit trazem os números',
  async () => {
    const c = cenarioArmadilhas()
    try {
      const planos = {
        Um: {
          corpo: null,
          resposta: {
            veredito: 'retirar',
            regra: 'codigo-ja-diz',
            onde: 'src/comentado.ts:1',
            citacao: 'código vai sem filial porque a rota'
          }
        },
        Dois: { corpo: null, resposta: { veredito: 'juntar', regra: 'repete', juntoCom: 'Tres' } },
        Tres: { corpo: 'Cuidado com o Tres e com o Dois.', resposta: { veredito: 'corrigir' } },
        Quatro: { corpo: 'Curto.', resposta: { veredito: 'encurtar' } },
        Cinco: {
          corpo: 'Regra: `verdade/frete.md`.',
          resposta: {
            veredito: 'ponteiro',
            regra: 'esta-na-verdade',
            onde: 'verdade/frete.md',
            citacao: 'O frete soma no total.'
          }
        }
      }
      const adr = readFileSync(join(c.ia, 'verdade/decisoes/a.md'), 'utf8')
      const { resumo, chamadas } = await correrRevisao(c, {
        escritor: (a) => {
          const r = escritorDe(planos)(a)
          if (a.prompt.includes('## Os itens do lote')) {
            const v = join(a.cwd, 'docs/.IA/verdade/frete.md')
            writeFileSync(
              v,
              readFileSync(v, 'utf8').replace(
                'Para o caso, ver ARMADILHAS (Um).',
                'O caso está comentado no código.'
              ),
              'utf8'
            )
            writeFileSync(
              join(a.cwd, 'docs/.IA/verdade/decisoes/a.md'),
              'Status: aceita\n\n# A\n\nMudei.\n',
              'utf8'
            )
          }
          return r
        },
        conferente: OK_TUDO
      })
      const n = resumoArm(resumo)
      assert(
        n.retirados === 1 &&
          n.juntados === 1 &&
          n.corrigidos === 1 &&
          n.encurtados === 1 &&
          n.ponteiros === 1 &&
          n.mantidos === 1 &&
          n.revisados === 6 &&
          n.semVeredito === 0 &&
          n.linhasDepois < n.linhasAntes &&
          n.custoUsd === 1,
        JSON.stringify([n, resumo.precisaDePessoa])
      )
      const t = lerArm(c)
      assert(
        !t.includes('## Um') &&
          !t.includes('## Dois') &&
          t.includes('e com o Dois') &&
          t.includes('## Seis\n\nSintoma do Seis.'),
        t
      )
      assert(
        readFileSync(join(c.ia, 'verdade/frete.md'), 'utf8').includes('comentado no código') &&
          readFileSync(join(c.ia, 'verdade/decisoes/a.md'), 'utf8') === adr,
        'verdade/ADR'
      )
      assert(
        titulosConferidos(chamadas.find((x) => x.papel === 'conferente').prompt).join() ===
          'Um,Dois,Tres,Quatro,Cinco',
        'conferidos'
      )
      assert(
        resumo.revisao.repositorios[0].armadilhas.retirados === 1 && !resumo.precisaDePessoa.length,
        JSON.stringify(resumo.revisao)
      )
      assert(
        commitsDaDoc(c)[0].assunto.includes('armadilhas: 2 item(ns) saíram, 3 mudaram'),
        commitsDaDoc(c)[0].assunto
      )
      assert(Object.keys(lerRev(c).repositorios.Repo.armadilhas.itens).length === 4, 'marcas')
      assert(!pedirRevisao(c, DEPOIS(120)).enfileirado, 'a revisão se revisou')
    } finally {
      c.limpar()
    }
  }
)

for (const [nome, plano, rx, extra] of [
  [
    '"código já diz" com citação que não está no arquivo',
    {
      corpo: null,
      resposta: {
        veredito: 'retirar',
        regra: 'codigo-ja-diz',
        onde: 'src/comentado.ts',
        citacao: 'uma frase que ninguém escreveu'
      }
    },
    /não está em src\/comentado\.ts/
  ],
  [
    'ponteiro para página sem a frase',
    {
      corpo: 'Regra: `verdade/frete.md`.',
      resposta: {
        veredito: 'ponteiro',
        regra: 'esta-na-verdade',
        onde: 'verdade/frete.md',
        citacao: 'O frete é grátis sempre.'
      }
    },
    /não tem a frase citada/
  ],
  ['"manter" com o item mudado', { corpo: 'Outra coisa.' }, /"manter" e o item mudou/],
  [
    '"não conferi" que retira',
    {
      corpo: null,
      resposta: { verdade: 'nao-conferi', veredito: 'retirar', regra: 'ambiente-ou-teste' }
    },
    /"nao-conferi" nunca tira/
  ],
  [
    'item fora do lote mexido',
    {},
    /não é deste lote|é novo/,
    (t) => `${t}\n## Inventado\n\nNovo.\n`
  ],
  ['item sem resposta', { resposta: { titulo: 'Outro nome' } }, /sem resposta completa/]
])
  await verificar(
    `(ARM-4) a máquina recusa ${nome}: volta uma vez; persistindo, desfaz o lote e vai a uma pessoa`,
    async () => {
      const c = cenarioArmadilhas(['Um', 'Dois'])
      try {
        const antes = lerArm(c)
        const { resumo, chamadas } = await correrRevisao(c, {
          escritor: (a) => {
            const r = escritorDe({ Um: plano })(
              a.prompt.startsWith('# Correção')
                ? { ...a, prompt: '## Os itens do lote\n\n## Um\n## Dois\n' }
                : a
            )
            if (extra && !a.prompt.startsWith('# Correção'))
              writeFileSync(join(a.cwd, ARM), extra(readFileSync(join(a.cwd, ARM), 'utf8')), 'utf8')
            return r
          }
        })
        const e = chamadas.filter((x) => x.papel === 'escritor')
        assert(e.length === 2 && rx.test(e[1].prompt), e[1]?.prompt ?? String(e.length))
        assert(!chamadas.some((x) => x.papel === 'conferente') && lerArm(c) === antes, lerArm(c))
        assert(
          resumo.precisaDePessoa.some((x) => x.includes('armadilhas')) &&
            resumoArm(resumo).revisados === 0,
          JSON.stringify(resumo.precisaDePessoa)
        )
        assert(
          P.retratoDaDocumentacao({ home: c.home, apelido: APELIDO }).armadilhasSemMarca.Repo === 2,
          'marcou'
        )
      } finally {
        c.limpar()
      }
    }
  )

await verificar(
  '(ARM-5) o conferente recusa uma retirada: volta ao escritor e, persistindo, só aquele item é restaurado no lugar dele',
  async () => {
    const c = cenarioArmadilhas(['Um', 'Dois', 'Tres'])
    try {
      const retira = { corpo: null, resposta: { veredito: 'retirar', regra: 'ambiente-ou-teste' } }
      const { resumo, chamadas } = await correrRevisao(c, {
        escritor: (a) =>
          a.prompt.startsWith('# Correção')
            ? arm([{ ...manter('Um'), ...retira.resposta }])
            : escritorDe({
                Um: retira,
                Dois: { corpo: 'Curto.', resposta: { veredito: 'encurtar' } }
              })(a),
        conferente: (a) =>
          arm(
            titulosConferidos(a.prompt).map((titulo) => ({
              titulo,
              ok: titulo !== 'Um',
              porque: 'é verdade e ninguém diz'
            }))
          )
      })
      const conf = chamadas.filter((x) => x.papel === 'conferente')
      assert(
        conf.length === 2 && titulosConferidos(conf[1].prompt).join() === 'Um',
        String(conf.length)
      )
      const t = lerArm(c)
      assert(
        t.indexOf('## Um') > 0 &&
          t.indexOf('## Um') < t.indexOf('## Dois') &&
          t.includes('Sintoma do Um.') &&
          t.includes('## Dois\n\nCurto.'),
        t
      )
      const n = resumoArm(resumo)
      assert(
        n.retirados === 0 &&
          n.semVeredito === 1 &&
          n.encurtados === 1 &&
          resumo.precisaDePessoa.some((x) => x.includes('"Um"')),
        JSON.stringify(n)
      )
      assert(
        P.retratoDaDocumentacao({ home: c.home, apelido: APELIDO }).armadilhasSemMarca.Repo === 1,
        'marcou o recusado'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(ARM-6) teto no meio: o feito fica marcado e o resto volta na hora seguinte',
  async () => {
    const titulos = Array.from({ length: 25 }, (_, i) => `Item ${i + 1}`)
    const c = cenarioArmadilhas(titulos)
    try {
      const caro = (a) => ({ resultado: escritorDe({})(a), custoUsd: 7 })
      const um = await correrRevisao(c, { escritor: caro })
      assert(
        um.chamadas.length === 1 &&
          resumoArm(um.resumo).revisados === 20 &&
          um.resumo.avisos.some((x) => /armadilhas pararam no teto/.test(x)),
        JSON.stringify(um.resumo.avisos)
      )
      assert(
        P.retratoDaDocumentacao({ home: c.home, apelido: APELIDO }).armadilhasSemMarca.Repo === 5,
        'marcas'
      )
      assert(pedirRevisao(c, DEPOIS(120)).enfileirado, 'não voltou')
      const dois = await correrRevisao(c, {
        agora: DEPOIS(121),
        enfileirar: false,
        escritor: escritorDe({})
      })
      assert(titulosDoLote(dois.chamadas[0].prompt).length === 5, dois.chamadas[0].prompt)
      assert(P.TETO_DAS_ARMADILHAS_USD === 6, 'teto')
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(ARM-7) o mesmo item que falha 3 vezes para de ser enfileirado; editado, volta',
  async () => {
    const c = cenarioArmadilhas(['Um'])
    try {
      for (let i = 1; i <= 3; i++) {
        assert(pedirRevisao(c, DEPOIS(60 * i)).enfileirado, `tentativa ${i}`)
        await correrRevisao(c, {
          agora: DEPOIS(60 * i),
          enfileirar: false,
          escritor: () => {
            throw new Error('caiu')
          }
        })
      }
      assert(!pedirRevisao(c, DEPOIS(600)).enfileirado, 'insistiu')
      writeFileSync(
        join(c.ia, 'ARMADILHAS.md'),
        lerArm(c).replace('Sintoma', 'Outro sintoma'),
        'utf8'
      )
      assert(pedirRevisao(c, DEPOIS(660)).enfileirado, 'editado não voltou')
    } finally {
      c.limpar()
    }
  }
)

const COM_NOMES = (t) =>
  t === 'Um'
    ? 'Sintoma: `formatarCFOP` erra em `src/rota.ts`.\nComo evitar: chame antes.'
    : `Cuidado com o ${t}.`
const soDoUm = (planos) => (a) =>
  escritorDe(planos)(
    a.prompt.startsWith('# Correção') ? { ...a, prompt: '## Os itens do lote\n\n## Um\n' } : a
  )

await verificar(
  '(ARM-8) encurtar que perde nome de código é recusado com o nome na mensagem e passa depois que o escritor o repõe',
  async () => {
    const c = cenarioArmadilhas(['Um', 'Dois'], { corpo: COM_NOMES })
    try {
      const encurtar = (corpo) => soDoUm({ Um: { corpo, resposta: { veredito: 'encurtar' } } })
      const { resumo, chamadas } = await correrRevisao(c, {
        escritor: (a, n) =>
          encurtar(
            n === 1 ? 'Curto, em `src/rota.ts`.' : 'Curto: `formatarCFOP`, em `src/rota.ts`.'
          )(a),
        conferente: OK_TUDO
      })
      const e = chamadas.filter((x) => x.papel === 'escritor')
      assert(
        e.length === 2 && /nem no que sobrou do item[^\n]*`formatarCFOP`/.test(e[1].prompt),
        e[1]?.prompt
      )
      assert(
        resumoArm(resumo).encurtados === 1 &&
          lerArm(c).includes('Curto: `formatarCFOP`') &&
          !resumo.precisaDePessoa.length,
        JSON.stringify(resumo.precisaDePessoa)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar('(ARM-9) ponteiro com todos os nomes na página apontada passa', async () => {
  const c = cenarioArmadilhas(['Um'], { corpo: COM_NOMES })
  try {
    escreverPagina(
      c,
      'verdade/cfop.md',
      '# CFOP\n\nA função `formatarCFOP` de `src/rota.ts` roda antes de gravar.\n'
    )
    const { resumo, chamadas } = await correrRevisao(c, {
      escritor: soDoUm({
        Um: {
          corpo: 'Regra: `verdade/cfop.md`.',
          resposta: {
            veredito: 'ponteiro',
            regra: 'esta-na-verdade',
            onde: 'verdade/cfop.md',
            citacao: 'roda antes de gravar'
          }
        }
      }),
      conferente: OK_TUDO
    })
    assert(
      chamadas.filter((x) => x.papel === 'escritor' && eDasArmadilhas(x)).length === 1 &&
        resumoArm(resumo).ponteiros === 1,
      JSON.stringify(resumo.precisaDePessoa)
    )
  } finally {
    c.limpar()
  }
})

for (const [nome, tituloNovo] of [
  ['com outras palavras', 'Um renomeado'],
  ['só na caixa', 'UM']
])
  await verificar(
    `(ARM-10) título trocado ${nome} num encurtar é recusado; persistindo, só aquele item volta`,
    async () => {
      const c = cenarioArmadilhas(['Um', 'Dois'])
      try {
        const antes = lerArm(c)
        const { resumo, chamadas } = await correrRevisao(c, {
          escritor: (a, n) => {
            if (n > 1) return arm([{ ...manter('Um'), veredito: 'encurtar' }])
            writeFileSync(
              join(a.cwd, ARM),
              antes
                .replace('## Um\n', `## ${tituloNovo}\n`)
                .replace('Sintoma do Um.', 'Curto.')
                .replace('Sintoma do Dois.', 'Curto também.'),
              'utf8'
            )
            return arm(['Um', 'Dois'].map((t) => ({ ...manter(t), veredito: 'encurtar' })))
          },
          conferente: OK_TUDO
        })
        assert(/fica exatamente como está/.test(chamadas[1].prompt), chamadas[1].prompt)
        const t = lerArm(c)
        assert(
          t.includes('## Um\n\nSintoma do Um.') &&
            !t.includes(`## ${tituloNovo}\n`) &&
            t.includes('Curto também.'),
          t
        )
        const n = resumoArm(resumo)
        assert(
          n.encurtados === 1 &&
            n.semVeredito === 1 &&
            titulosConferidos(chamadas.at(-1).prompt).join() === 'Dois',
          JSON.stringify([n, resumo.precisaDePessoa])
        )
        assert(
          P.retratoDaDocumentacao({ home: c.home, apelido: APELIDO }).armadilhasSemMarca.Repo === 1,
          'marcou'
        )
      } finally {
        c.limpar()
      }
    }
  )

const T = await import(url('ponte/tasks.mjs'))
const comProjeto = (c) => {
  mkdirSync(join(c.home, 'mikoshi-web'), { recursive: true })
  writeFileSync(
    join(c.home, 'mikoshi-web', 'projetos.json'),
    JSON.stringify([{ apelido: APELIDO, pasta: c.repo.clone }]),
    'utf8'
  )
}
const tarefas = (c) => T.listarTasks({ home: c.home, apelido: APELIDO }).tasks
const retiraComo = (regra) =>
  escritorDe({ Um: { corpo: null, resposta: { veredito: 'retirar', regra } } })

for (const [nome, regra] of [
  ['`pendencia`', 'pendencia'],
  ['a regra antiga `pendencia-ou-diario`', 'pendencia-ou-diario']
])
  await verificar(
    `(ARM-11) item retirado como ${nome} vira pendência do projeto, com o id no resumo e no commit; repetida não duplica`,
    async () => {
      const c = cenarioArmadilhas(['Um', 'Dois'])
      try {
        comProjeto(c)
        const { resumo } = await correrRevisao(c, {
          escritor: retiraComo(regra),
          conferente: OK_TUDO
        })
        const lista1 = tarefas(c)
        assert(
          lista1.length === 1 && lista1[0].titulo === 'Um' && lista1[0].status === 'pendencia',
          JSON.stringify([lista1, resumo.precisaDePessoa])
        )
        const task = T.lerTask({ home: c.home, apelido: APELIDO, id: lista1[0].id }).task
        assert(
          /^Retirada do ARMADILHAS\.md de Repo pela revisão de \d\d\/\d\d\/\d{4}: é pendência, não armadilha do código\.\n\nSintoma do Um\.\nComo evitar: cuidado com o Um\.$/.test(
            task.pedido
          ),
          task.pedido
        )
        assert(
          resumoArm(resumo).pendenciasCriadas.join() === task.id &&
            commitsDaDoc(c)[0].assunto.includes(`pendências ${task.id}`) &&
            !lerArm(c).includes('## Um'),
          JSON.stringify(resumoArm(resumo))
        )
        // O mesmo item volta à página: retirado de novo, a pendência aberta é a mesma.
        escreverPagina(
          c,
          'ARMADILHAS.md',
          paginaArm([itemArm('Um', 'De novo.'), itemArm('Dois', 'Fica.')])
        )
        const dois = await correrRevisao(c, {
          agora: DEPOIS(60),
          escritor: retiraComo(regra),
          conferente: OK_TUDO
        })
        assert(
          tarefas(c).length === 1 && resumoArm(dois.resumo).pendenciasCriadas.join() === task.id,
          JSON.stringify(tarefas(c))
        )
      } finally {
        c.limpar()
      }
    }
  )

await verificar(
  '(ARM-12) `diario` não cria pendência; falha ao criar devolve o item à página, sem marca',
  async () => {
    const c = cenarioArmadilhas(['Um', 'Dois'])
    try {
      comProjeto(c)
      await correrRevisao(c, { escritor: retiraComo('diario'), conferente: OK_TUDO })
      assert(!tarefas(c).length && !lerArm(c).includes('## Um'), 'diário criou pendência')
    } finally {
      c.limpar()
    }
    const f = cenarioArmadilhas(['Um', 'Dois'])
    try {
      comProjeto(f)
      // Um arquivo no lugar da pasta das tasks: criar falha.
      mkdirSync(join(f.home, 'tasks', APELIDO), { recursive: true })
      writeFileSync(join(f.home, 'tasks', APELIDO, 'P1'), 'x', 'utf8')
      const antes = lerArm(f)
      const { resumo } = await correrRevisao(f, {
        escritor: retiraComo('pendencia'),
        conferente: OK_TUDO
      })
      const n = resumoArm(resumo)
      assert(
        lerArm(f).includes('## Um\n\nSintoma do Um.') &&
          n.retirados === 0 &&
          !n.pendenciasCriadas.length,
        JSON.stringify([n, resumo.precisaDePessoa, antes])
      )
      assert(
        resumo.precisaDePessoa.some((x) => x.includes('não consegui registrar a pendência')),
        JSON.stringify(resumo.precisaDePessoa)
      )
      assert(
        P.retratoDaDocumentacao({ home: f.home, apelido: APELIDO }).armadilhasSemMarca.Repo === 1,
        'marcou'
      )
    } finally {
      f.limpar()
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// Projeto de pasta única: a pasta do projeto É o repositório, sem arquivo de regras e sem subpasta clone.
// ---------------------------------------------------------------------------------------------------------------------
/** `montar` virado do avesso: a base em `prefixo`, a ficha com `ambientes`, `origin/HEAD` em `master` (a armadilha) e nenhuma lista conhecida. */
function montarPastaUnica(prefixo, ambientes) {
  const c = montar()
  const { clone } = c.repo
  if (prefixo === '.IA') {
    renameSync(join(clone, 'docs', '.IA'), join(clone, '.IA'))
    rmSync(join(clone, 'docs'), { recursive: true, force: true })
    writeFileSync(join(clone, '.git', 'info', 'exclude'), '.IA/\n', 'utf8')
  }
  if (ambientes) {
    mkdirSync(join(clone, prefixo, 'environment'), { recursive: true })
    writeFileSync(
      join(clone, prefixo, 'environment', 'ambientes.json'),
      JSON.stringify(ambientes),
      'utf8'
    )
  }
  g(clone, ['push', '-q', 'origin', 'HEAD:refs/heads/master'])
  g(clone, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/master'])
  mkdirSync(join(c.home, 'mikoshi-web'), { recursive: true })
  writeFileSync(
    join(c.home, 'mikoshi-web', 'projetos.json'),
    JSON.stringify([{ apelido: APELIDO, pasta: clone }]),
    'utf8'
  )
  return c
}
const descobrir = (c, avisos) =>
  P.descobrirRepositorios({ home: c.home, apelido: APELIDO, pastaProjeto: c.repo.clone, avisos })
// Item sem pasta de atividade: a lista de repositórios tem de vir da descoberta, não de um `para-documentar.md`.
const SEM_ATIVIDADE = [
  { slug: 'proj-sem-pasta', origem: 'atividade', em: '2026-12-21T12:00:00.000Z' }
]

for (const prefixo of ['.IA', 'docs/.IA'])
  await verificar(
    `(PU) pasta única com ${prefixo}: descoberta pela base declarada, a passada escreve a página e commita no git da documentação`,
    async () => {
      const c = montarPastaUnica(prefixo, {
        homologacao: { branchBase: 'develop', documentacaoPorPassada: true }
      })
      try {
        const avisos = []
        const d = descobrir(c, avisos)
        assert(
          d.lista.length === 1 &&
            d.lista[0].nome === 'Repo' &&
            d.lista[0].pasta === c.repo.clone &&
            d.lista[0].base === 'develop' &&
            d.lista[0].somenteLeitura === false &&
            /próprio repositório/.test(d.origem) &&
            !avisos.length,
          JSON.stringify([d, avisos])
        )
        gravarMarca(c, c.repo, g(c.repo.clone, ['rev-parse', 'HEAD']))
        const novo = empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
        // A chave vem da ficha da raiz e o temporizador vê o mesmo repositório, sem `repositorios.json`.
        const andou = olhar(c, { env: {}, enfileirarSe: false })
        assert(
          andou.andou[0]?.repositorio === 'Repo' && andou.andou[0].ponta === novo,
          JSON.stringify(andou)
        )
        const pagina = `${prefixo}/verdade/api.md`
        const { resumo } = await rodar(c, {
          itens: SEM_ATIVIDADE,
          escritor: (a) => {
            writeFileSync(
              join(a.cwd, pagina),
              `${PAGINA}\nA função recebe a filial (veja \`src/rota.ts\`).\n`,
              'utf8'
            )
            return `Atualizei.\n${bloco({ paginas: [{ arquivo: pagina, oQueMudou: 'a função recebe a filial', porQue: 'o código mudou', origem: 'diff' }], decisoes: [], conferidas: [{ arquivo: pagina, resultado: 'corrigida' }], precisaDePessoa: [], naoDocumentei: 'nada' })}`
          },
          conferente: (a) =>
            conferenteDasDirigidas(a, () => ({}), [
              { arquivo: pagina, trecho: 'x', veredito: 'confere', porque: 'ok' }
            ])
        })
        const r = resumo.repositorios[0]
        assert(r?.prefixoIA === prefixo && r.base === 'develop', JSON.stringify([r, resumo.falhas]))
        assert(
          /recebe a filial/.test(readFileSync(join(c.repo.clone, pagina), 'utf8')),
          JSON.stringify([r, resumo.falhas])
        )
        const args = {
          home: c.home,
          apelido: APELIDO,
          repositorio: 'Repo',
          pastaIA: join(c.repo.clone, prefixo)
        }
        assert(
          G.historico(args).length >= 2 && !G.mudadosDesde(args).length,
          `sem commit da documentação: ${JSON.stringify([G.historico(args), resumo.falhas])}`
        )
        assert(lerMarca(c).Repo.commit === novo, 'a marca não andou')
      } finally {
        c.limpar()
      }
    }
  )

for (const [caso, ambientes] of [
  ['sem base declarada', null],
  [
    'com dois ambientes fora de produção',
    { homologacao: { branchBase: 'develop' }, teste: { branchBase: 'develop' } }
  ]
])
  await verificar(
    `(PU) pasta única ${caso}: fica de fora com o aviso, sem cair no origin/HEAD`,
    async () => {
      const c = montarPastaUnica('.IA', ambientes)
      try {
        const avisos = []
        const d = descobrir(c, avisos)
        assert(d.lista.length === 0, JSON.stringify(d))
        assert(
          avisos.length === 1 &&
            /sem base declarada/.test(avisos[0]) &&
            avisos[0].includes('.IA/environment/ambientes.json'),
          JSON.stringify(avisos)
        )
      } finally {
        c.limpar()
      }
    }
  )

// ---------------------------------------------------------------------------------------------------------------------
// 28/12/2026: a PAUSA da revisão por projeto (`pausar-revisao` e `retomar-revisao`).
// ---------------------------------------------------------------------------------------------------------------------
const pausar = (c, extra = {}) =>
  P.pausarRevisao({
    home: c.home,
    apelido: APELIDO,
    horas: 2,
    motivo: 'migração da base',
    agora: AGORA,
    env: CHAVE_LIGADA,
    ...extra
  })
const retomar = (c, extra = {}) =>
  P.retomarRevisao({ home: c.home, apelido: APELIDO, agora: AGORA, env: CHAVE_LIGADA, ...extra })

await verificar(
  '(PAUSA-1) com a pausa valendo o temporizador não enfileira a revisão e enfileira o resto; vencida, não segura',
  async () => {
    const c = cenarioRevisao()
    try {
      const B = await import(url('ponte/base-andou-da-documentacao.mjs'))
      const p = pausar(c)
      assert(p.ok && p.pausadaAte === DEPOIS(120)().toISOString(), JSON.stringify(p))
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const r = await B.rodarBaseAndou(
        { home: c.home, aplicar: true },
        {
          projetos: () => [{ apelido: APELIDO, pasta: null }],
          ligada: () => true,
          conferir: ({ aplicar }) => olhar(c, { enfileirarSe: aplicar }),
          revisar: () => pedirRevisao(c),
          rodar: async () => ({ ok: true })
        }
      )
      const origens = P.lerFila(c.home, APELIDO).map((x) => x.origem)
      assert(
        r.ok &&
          /pausada até .*migração/.test(r.projetos[0].revisao) &&
          String(origens) === 'base-andou',
        JSON.stringify([r, origens])
      )
      const estado = P.retratoDaDocumentacao({ home: c.home, apelido: APELIDO, agora: AGORA })
      assert(
        estado.revisao.pausadaAte === p.pausadaAte &&
          estado.revisao.pausadaPor === 'migração da base',
        JSON.stringify(estado.revisao)
      )
      const saude = P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA })
      assert(saude.revisaoPausada?.pausadaAte === p.pausadaAte, JSON.stringify(saude))
      const depois = P.retratoDaDocumentacao({ home: c.home, apelido: APELIDO, agora: DEPOIS(121) })
      assert(!('pausadaAte' in depois.revisao), JSON.stringify(depois.revisao))
      assert(
        !('revisaoPausada' in P.saudeDaDocumentacao(c.home, APELIDO, { agora: DEPOIS(121) })),
        'saúde'
      )
      const venceu = pedirRevisao(c, DEPOIS(121))
      assert(venceu.ok && venceu.enfileirado, JSON.stringify(venceu))
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(PAUSA-2) recusa horas fora de 1 a 48, motivo vazio ou longo e projeto desconhecido, sem gravar; o CLI sai 2',
  () => {
    const c = cenarioRevisao()
    try {
      const antes = readFileSync(join(c.doc, 'revisao.json'), 'utf8')
      for (const extra of [
        { horas: 0 },
        { horas: 49 },
        { horas: 'duas' },
        { horas: undefined },
        { motivo: '  ' },
        { motivo: undefined },
        { motivo: 'x'.repeat(201) },
        { apelido: 'outro' }
      ]) {
        const r = pausar(c, extra)
        assert(r.ok === false && r.erro, `${JSON.stringify(extra)} -> ${JSON.stringify(r)}`)
      }
      const cli = (...args) =>
        spawnSync(
          process.execPath,
          ['ponte/passada-de-documentacao.mjs', ...args, '--projeto', APELIDO, '--home', c.home],
          { cwd: process.cwd(), encoding: 'utf8', env: { ...process.env, ...CHAVE_LIGADA } }
        )
      for (const ruim of [
        ['pausar-revisao', '--horas', '49', '--motivo', 'x'],
        ['pausar-revisao', '--horas', '2'],
        ['retomar-revisao', '--ensaio', c.raiz],
        ['estado', '--revistas']
      ]) {
        const r = cli(...ruim)
        assert(r.status === 2 && JSON.parse(r.stdout).erro, `${ruim} ${r.status} ${r.stdout}`)
      }
      assert(readFileSync(join(c.doc, 'revisao.json'), 'utf8') === antes, 'a recusa gravou')
      const ok = cli('pausar-revisao', '--horas', '48', '--motivo', 'migração')
      assert(
        ok.status === 0 && JSON.parse(ok.stdout).pausadaAte === lerRev(c).pausadaAte,
        ok.stdout
      )
      const volta = cli('retomar-revisao', '--revistas')
      assert(
        volta.status === 0 &&
          JSON.parse(volta.stdout).revistas.length === 1 &&
          !lerRev(c).pausadaAte,
        volta.stdout
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(PAUSA-3) `revisar` à mão ignora a pausa e a preserva no `revisao.json`',
  async () => {
    const c = cenarioRevisao()
    try {
      const p = pausar(c)
      empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const { r, chamadas } = await correrRevisao(c)
      assert(r.ok && chamadas.length, JSON.stringify(r))
      assert(lerRev(c).pausadaAte === p.pausadaAte, JSON.stringify(lerRev(c)))
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(PAUSA-4) retomar tira a pausa sem mover marca; `--revistas` move as duas pontas de cada repositório e preserva as armadilhas',
  () => {
    const c = montar({ repos: ['Repo', 'Outro'] })
    try {
      conhecer(c)
      pedirRevisao(c, DEPOIS(-120))
      const rev = lerRev(c)
      const armadilhas = { itens: { abc: 'def' }, falhas: { ghi: 2 } }
      rev.repositorios.Repo.armadilhas = armadilhas
      rev.repositorios.Repo.pendentes = ['verdade/api.md']
      gravarRev(c, rev)
      for (const repo of c.repos) {
        empurrar(repo, { 'src/rota.ts': CODIGO_V2 })
        writeFileSync(
          join(repo.clone, 'docs', '.IA', 'verdade', 'api.md'),
          `${PAGINA}\nDo pedido.\n`,
          'utf8'
        )
        G.commitar({
          home: c.home,
          apelido: APELIDO,
          repositorio: repo.nome,
          pastaIA: join(repo.clone, 'docs', '.IA'),
          mensagem: 'pedido: escrito na migração'
        })
      }
      pausar(c)
      const sem = retomar(c)
      assert(sem.ok && !sem.revistas.length, JSON.stringify(sem))
      const igual = lerRev(c)
      assert(
        !('pausadaAte' in igual) &&
          !('pausadaPor' in igual) &&
          JSON.stringify(igual.repositorios) === JSON.stringify(rev.repositorios),
        JSON.stringify(igual)
      )
      pausar(c)
      // Passada em curso: recusa e a pausa fica.
      mkdirSync(join(c.doc, '.trava'))
      writeFileSync(
        join(c.doc, '.trava', 'dono.json'),
        JSON.stringify({ pid: process.pid, em: AGORA().toISOString() }),
        'utf8'
      )
      const ocupada = retomar(c, { revistas: true })
      assert(
        !ocupada.ok && /rodando/.test(ocupada.erro) && lerRev(c).pausadaAte,
        JSON.stringify(ocupada)
      )
      rmSync(join(c.doc, '.trava'), { recursive: true, force: true })
      const com = retomar(c, { revistas: true })
      assert(com.ok && com.revistas.length === 2, JSON.stringify(com))
      const novo = lerRev(c)
      for (const repo of c.repos) {
        const m = novo.repositorios[repo.nome]
        const doc = G.cabeca({
          home: c.home,
          apelido: APELIDO,
          repositorio: repo.nome,
          pastaIA: join(repo.clone, 'docs', '.IA')
        })
        assert(
          m.codigo === g(repo.clone, ['rev-parse', 'HEAD']) &&
            m.documentacao === doc &&
            m.codigo !== rev.repositorios[repo.nome].codigo &&
            m.documentacao !== rev.repositorios[repo.nome].documentacao,
          JSON.stringify([repo.nome, m])
        )
      }
      assert(
        JSON.stringify(novo.repositorios.Repo.armadilhas) === JSON.stringify(armadilhas) &&
          String(novo.repositorios.Repo.pendentes) === 'verdade/api.md' &&
          !('pausadaAte' in novo),
        JSON.stringify(novo)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(PAUSA-5) projeto de pasta única: pausa e `--revistas` marcam o próprio repositório',
  () => {
    const c = montarPastaUnica('.IA', {
      homologacao: { branchBase: 'develop', documentacaoPorPassada: true }
    })
    try {
      // A chave vem da ficha da raiz, sem a variável de ambiente.
      assert(pausar(c, { env: {} }).ok, 'não pausou')
      const novo = empurrar(c.repo, { 'src/rota.ts': CODIGO_V2 })
      const r = retomar(c, { env: {}, revistas: true })
      assert(r.ok && r.revistas.length === 1 && r.revistas[0].codigo === novo, JSON.stringify(r))
      const m = lerRev(c).repositorios.Repo
      assert(m.codigo === novo && m.documentacao && !lerRev(c).pausadaAte, JSON.stringify(m))
    } finally {
      c.limpar()
    }
  }
)

console.log(falhou ? `\n${falhou} falha(s)` : '\nTodos os cenários passaram.')
process.exit(falhou ? 1 : 0)
