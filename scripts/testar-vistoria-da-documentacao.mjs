#!/usr/bin/env node
/**
 * TESTE SECO da VISTORIA DA DOCUMENTAÇÃO (21/12/2026) — a `varredura` de `ponte/passada-de-documentacao.mjs`, o script semanal
 * `ponte/vistoria-da-documentacao.mjs` e a saúde (`saudeDaDocumentacao`).
 *
 * Sem rede e sem modelo: o escritor e o conferente são dublês (`rodarSessao`) que escrevem na `cwd` que recebem. O git é de verdade
 * (repositório temporário com `origin` bare, a `.IA` FORA do git do repositório, como na VPS). A chave por repositório, o `estadoDaDocumentacao`
 * e o aviso às atividades têm os cenários em `scripts/testar-passada-de-documentacao.mjs`; a ferramenta `saude_da_documentacao`, em `testar-mcp.mjs`.
 *
 * Rode com `node scripts/testar-vistoria-da-documentacao.mjs`.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const url = (p) => pathToFileURL(join(process.cwd(), p)).href
const P = await import(url('ponte/passada-de-documentacao.mjs'))
const G = await import(url('ponte/documentacao-git.mjs'))
const V = await import(url('ponte/vistoria-da-documentacao.mjs'))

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

/**
 * Um repositório git com `origin` bare, o código e a `.IA` fora do git, com `paginas` páginas pequenas em `verdade/` (`p01.md`...), `api.md`,
 * o `README.md` e, se `grande`, `verdade/grande.md` com 450 linhas. A `p01.md` traz a origem de uma decisão já documentada (card 1111).
 */
function criarRepo(raiz, nome, { paginas = 24, grande = true } = {}) {
  const remoto = join(raiz, `${nome}-origin.git`)
  mkdirSync(remoto)
  g(remoto, ['init', '-q', '--bare'])
  const clone = join(raiz, nome)
  mkdirSync(join(clone, 'src'), { recursive: true })
  const ia = join(clone, 'docs', '.IA')
  mkdirSync(join(ia, 'verdade'), { recursive: true })
  g(clone, ['init', '-q', '-b', 'develop'])
  writeFileSync(join(clone, 'src', 'rota.ts'), 'export function buscarPeca(c) {\n  return c\n}\n')
  writeFileSync(join(ia, 'README.md'), '# .IA\n\n- verdade/api.md\n', 'utf8')
  writeFileSync(
    join(ia, 'verdade', 'api.md'),
    'Status: vigente\n\n# API\n\nA rota vive em `src/rota.ts`.\n',
    'utf8'
  )
  for (let i = 1; i <= paginas; i++) {
    const n = String(i).padStart(2, '0')
    writeFileSync(
      join(ia, 'verdade', `p${n}.md`),
      `Status: vigente\n\n# Página ${n}\n\nTexto da página ${n}.\n${i === 1 ? 'O frete grátis só vale acima de R$ 100 (decisão de Ana, card 1111, 10/12/2026).\n' : ''}`,
      'utf8'
    )
  }
  if (grande)
    writeFileSync(
      join(ia, 'verdade', 'grande.md'),
      `# Grande\n\n${Array.from({ length: 450 }, (_, i) => `Linha ${i + 1} da página grande.`).join('\n')}\n`,
      'utf8'
    )
  appendFileSync(join(clone, '.git', 'info', 'exclude'), 'docs/.IA/\n')
  g(clone, ['add', '.'])
  g(clone, ['commit', '-q', '-m', 'base'])
  g(clone, ['remote', 'add', 'origin', remoto])
  g(clone, ['push', '-q', '-u', 'origin', 'develop'])
  return { nome, clone, remoto, base: 'develop', ia }
}

/** O cenário: `home` com `repositorios.json` (a vistoria não precisa de atividade) e os repositórios. */
function montar({ repos = [{ nome: 'Repo' }] } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'vistoria-teste-'))
  const home = join(raiz, 'home')
  mkdirSync(home, { recursive: true })
  const lista = repos.map(({ nome, ...o }) => criarRepo(raiz, nome, o))
  const doc = join(home, 'tasks', APELIDO, 'documentacao')
  mkdirSync(doc, { recursive: true })
  writeFileSync(
    join(doc, 'repositorios.json'),
    JSON.stringify({
      em: 'x',
      repositorios: lista.map((r) => ({ nome: r.nome, pasta: r.clone, base: r.base }))
    }),
    'utf8'
  )
  return {
    raiz,
    home,
    repos: lista,
    repo: lista[0],
    doc,
    limpar: () => rmSync(raiz, { recursive: true, force: true })
  }
}
const lerMarca = (c) => {
  try {
    return JSON.parse(readFileSync(join(c.doc, 'marca.json'), 'utf8'))
  } catch {
    return {}
  }
}
const commitsDaDoc = (c, repo = c.repo) =>
  G.historico({ home: c.home, apelido: APELIDO, repositorio: repo.nome, pastaIA: repo.ia })
const ponta = (repo) => g(repo.clone, ['rev-parse', 'origin/develop'])

/** O registro de decisões de mentira (o módulo real tem a suíte dele). */
function registroDe(entradas = []) {
  const marcados = []
  return {
    marcados,
    classificarCard: async () => ({ ok: true, novas: 0, porTipo: {}, custoUsd: 0, falhas: 0 }),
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
const decisao = (o) => ({
  autor: 'Ana',
  em: '2026-12-15T10:00:00.000Z',
  texto: 't',
  tipo: 'regra',
  peso: 'decisao',
  resumo: 'O frete grátis só vale acima de R$ 100',
  citacao: 'Só vale para pedidos acima de R$ 100.',
  respondeA: null,
  ...o
})
const PENDENTE = decisao({ chave: 'c4321-ana-1', card: '4321', estado: 'a-documentar' })
const JA_DOCUMENTADA = decisao({
  chave: 'c1111-ana-1',
  card: '1111',
  estado: 'documentada',
  destino: 'Repo/docs/.IA/verdade/p01.md'
})

/** As páginas de um pedido do escritor ("- `docs/.IA/...` — vistoria; ..."). */
const paginasDoPedido = (prompt) => [...prompt.matchAll(/^- `([^`]+\.md)` — /gm)].map((m) => m[1])
const chavesDoPedido = (prompt) => [...prompt.matchAll(/chave `([^`]+)`/g)].map((m) => m[1])
const arquivoDoDiffDoPedido = (prompt) => /^\+\+\+ b\/(.+)$/m.exec(prompt)?.[1] ?? null

/**
 * O escritor da vistoria: no primeiro lote responde as decisões (a pendente entra no 1º arquivo do lote com `card 4321`, a já documentada
 * se reconfirma); em todo lote acrescenta uma linha à primeira página e confere todas.
 */
function escritorDaVistoria({ custoUsd = 0.5, quebraNoLote = null } = {}) {
  let lote = 0
  return (a) => {
    if (a.prompt.startsWith('# Correção')) {
      const alvo = /`(docs\/\.IA\/[^`]+)`|(verdade\/[\w.]+)/.exec(a.prompt)
      const rel = alvo ? (alvo[1] ?? `docs/.IA/${alvo[2]}`) : null
      if (rel) appendFileSync(join(a.cwd, rel), 'Corrigido.\n')
      return { resultado: bloco({ paginas: [], decisoes: [], conferidas: [] }), custoUsd }
    }
    lote++
    if (quebraNoLote === lote) throw new Error('a sessão caiu')
    const paginas = paginasDoPedido(a.prompt)
    const primeira = paginas[0]
    const decisoes = []
    const chaves = chavesDoPedido(a.prompt)
    appendFileSync(join(a.cwd, primeira), `Conferida no lote ${lote}.\n`)
    if (chaves.includes('c4321-ana-1')) {
      appendFileSync(
        join(a.cwd, primeira),
        'Frete grátis só acima de R$ 100 (decisão de Ana, card 4321, 15/12/2026).\n'
      )
      decisoes.push({
        chave: 'c4321-ana-1',
        estado: 'documentada',
        destino: primeira,
        porque: 'ok'
      })
    }
    if (chaves.includes('c1111-ana-1'))
      decisoes.push({
        chave: 'c1111-ana-1',
        estado: 'documentada',
        destino: 'docs/.IA/verdade/p01.md',
        porque: 'continua dita'
      })
    return {
      resultado: `Pronto.\n${bloco({
        paginas: [
          { arquivo: primeira, oQueMudou: 'conferida', porQue: 'vistoria', origem: 'código' }
        ],
        decisoes,
        conferidas: paginas.map((arquivo) => ({ arquivo, resultado: 'confere' })),
        precisaDePessoa: [],
        naoDocumentei: ''
      })}`,
      custoUsd
    }
  }
}
/** O conferente da vistoria: confere o arquivo do diff; `reprova(n)` (n = rodada 1 contada) devolve um "não confere" no arquivo. */
function conferenteDaVistoria({ custoUsd = 0.5, reprova = () => false } = {}) {
  let rodada1 = 0
  return (a) => {
    const rodada2 = /^# Conferência \(rodada 2/.test(a.prompt)
    if (!rodada2) rodada1++
    const rel = arquivoDoDiffDoPedido(a.prompt)
    const arquivo = rel ? `docs/.IA/${rel}` : 'docs/.IA/README.md'
    const ruim = !rodada2 && reprova(rodada1)
    return {
      resultado: bloco({
        afirmacoes: [
          {
            arquivo,
            trecho: 'x',
            veredito: ruim ? 'nao-confere' : 'confere',
            porque: ruim ? 'o código diz outra coisa' : 'ok'
          }
        ],
        decisoes: chavesDoPedido(a.prompt).map((chave) => ({ chave, fiel: true, porque: 'ok' }))
      }),
      custoUsd
    }
  }
}

/** Roda UMA vistoria (um item `varredura` na fila) com sessões de mentira. */
async function varrer(
  c,
  {
    escritor = escritorDaVistoria(),
    conferente = conferenteDaVistoria(),
    decisoes = registroDe(),
    ensaio,
    extra = {},
    item
  } = {}
) {
  const chamadas = []
  const rodarSessao = async (a) => {
    chamadas.push(a)
    const f = a.papel === 'escritor' ? escritor : conferente
    const r = await f(a)
    return typeof r === 'string' ? { resultado: r, custoUsd: 0.5 } : r
  }
  const itens = [
    item ?? { slug: 'varredura-20261221120000', origem: 'varredura', em: AGORA().toISOString() }
  ]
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
  const por = (papel) => chamadas.filter((x) => x.papel === papel)
  return { resumo, chamadas, escritores: por('escritor'), conferentes: por('conferente'), decisoes }
}

// ---------------------------------------------------------------------------------------------------------------------
await verificar(
  '(1) lotes: até 10 páginas pequenas juntas (as menores primeiro) e a página acima de 400 linhas sozinha, depois',
  () => {
    const pag = (arquivo, linhas) => ({ arquivo, linhas, motivos: ['vistoria'] })
    const todas = [
      ...Array.from({ length: 23 }, (_, i) => pag(`p${String(i).padStart(2, '0')}.md`, 10 + i)),
      pag('enorme.md', 900),
      pag('limite.md', 400),
      pag('grande.md', 401)
    ]
    const lotes = P.lotesDaVistoria(todas)
    assert(
      JSON.stringify(lotes.map((l) => l.length)) === '[10,10,4,1,1]',
      JSON.stringify(lotes.map((l) => l.length))
    )
    assert(
      lotes[0][0].arquivo === 'p00.md' && lotes[2].some((x) => x.arquivo === 'limite.md'),
      '400 linhas ainda é pequena e a ordem é pelo tamanho'
    )
    assert(
      lotes[3][0].arquivo === 'grande.md' && lotes[4][0].arquivo === 'enorme.md',
      'as grandes vão sozinhas, as menores primeiro'
    )
    assert(P.lotesDaVistoria([]).length === 0, 'sem página, sem lote')
    assert(P.lotesDaVistoria(todas.slice(0, 5), { porLote: 2 }).length === 3, 'porLote vale')
  }
)

await verificar(
  '(2) a vistoria: todas as páginas em lotes, um conferente por lote, decisões no 1º lote, um commit "vistoria de <data>", resumo com os totais, marca anda',
  async () => {
    const c = montar()
    try {
      const registro = registroDe([PENDENTE, JA_DOCUMENTADA])
      const { resumo, escritores, conferentes } = await varrer(c, { decisoes: registro })
      assert(resumo.ok, JSON.stringify([resumo.falhas, resumo.erro]))
      // 26 pequenas (README, api e 24) + 1 grande = 4 lotes: 10, 10, 6 e a grande sozinha.
      const lotes = escritores.map((e) => paginasDoPedido(e.prompt))
      assert(
        JSON.stringify(lotes.map((l) => l.length)) === '[10,10,6,1]',
        JSON.stringify(lotes.map((l) => l.length))
      )
      assert(lotes[3][0] === 'docs/.IA/verdade/grande.md', `a grande não está sozinha: ${lotes[3]}`)
      assert(new Set(lotes.flat()).size === 27, 'faltou página ou repetiu')
      escritores.forEach((e, i) =>
        assert(
          e.prompt.includes(`lote ${i + 1} de 4`) && /VISTORIA/.test(e.prompt),
          `o pedido ${i + 1} não diz o lote`
        )
      )
      assert(
        escritores.every(
          (e) =>
            e.systemPrompt.includes('Missão desta passada: VISTORIA') &&
            e.systemPrompt.includes('CADA afirmação')
        ),
        'a missão da vistoria não está no papel do escritor'
      )
      assert(
        !escritores[0].systemPrompt.includes('PADRAO') ||
          escritores[0].systemPrompt.includes('ESCRITOR'),
        'o papel base sumiu'
      )
      // Decisões só no 1º lote.
      assert(
        chavesDoPedido(escritores[0].prompt).sort().join() === 'c1111-ana-1,c4321-ana-1',
        'as decisões não entraram no lote 1'
      )
      assert(
        escritores.slice(1).every((e) => chavesDoPedido(e.prompt).length === 0),
        'decisão repetida nos outros lotes'
      )
      // Um conferente por lote, e cada um só vê o diff do seu lote.
      assert(conferentes.length === 4, `conferentes: ${conferentes.length}`)
      const arquivosDosDiffs = conferentes.map((x) => arquivoDoDiffDoPedido(x.prompt))
      assert(
        new Set(arquivosDosDiffs).size === 4,
        `diffs repetidos entre lotes: ${arquivosDosDiffs}`
      )
      for (let i = 1; i < 4; i++)
        assert(
          !conferentes[i].prompt.includes(arquivosDosDiffs[0]),
          `o conferente do lote ${i + 1} releu o diff do lote 1`
        )
      // O commit.
      const historico = commitsDaDoc(c)
      assert(historico.length === 2, `historico: ${JSON.stringify(historico)}`)
      assert(historico[0].assunto === 'documentação: vistoria de 21/12/2026', historico[0].assunto)
      assert(lerMarca(c).Repo.commit === ponta(c.repo), 'a marca não foi para a ponta')
      assert(
        readFileSync(join(c.repo.ia, 'verdade', 'grande.md'), 'utf8').includes(
          'Conferida no lote 4'
        ),
        'a grande não foi gravada'
      )
      // O resumo.
      const v = resumo.varredura
      assert(
        v.paginasVistas === 27 &&
          v.paginasAlteradas === 4 &&
          v.afirmacoesReprovadas === 0 &&
          v.decisoesDocumentadas === 1 &&
          v.precisaDePessoa === 0 &&
          v.lotes.feitos === 4 &&
          v.lotes.total === 4 &&
          !v.paradaNoTeto.length,
        JSON.stringify(v)
      )
      assert(
        registro.marcados.length === 1 && registro.marcados[0].chave === 'c4321-ana-1',
        'só a nova é marcada (a já documentada só foi reconfirmada)'
      )
      assert(resumo.decisoes.documentada === 1, JSON.stringify(resumo.decisoes))
      assert(
        JSON.parse(readFileSync(join(c.doc, 'passadas', `${resumo.inicio}.json`), 'utf8')).varredura
          .paginasVistas === 27,
        'o resumo do disco não traz os totais'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(3) o conferente que reprova no lote 2: uma correção, nova conferência, e a afirmação reprovada entra na soma',
  async () => {
    const c = montar()
    try {
      const { resumo, escritores, conferentes } = await varrer(c, {
        conferente: conferenteDaVistoria({ reprova: (n) => n === 2 })
      })
      assert(resumo.ok, JSON.stringify([resumo.falhas, resumo.avisos]))
      assert(
        escritores.length === 5 && conferentes.length === 5,
        `${escritores.length} escritores, ${conferentes.length} conferentes`
      )
      assert(
        escritores[2].prompt.startsWith('# Correção'),
        'a correção devia vir logo depois do lote 2'
      )
      assert(resumo.varredura.afirmacoesReprovadas === 1, JSON.stringify(resumo.varredura))
      assert(resumo.varredura.lotes.feitos === 4, 'os 4 lotes passaram')
      assert(
        commitsDaDoc(c)[0].assunto.startsWith('documentação: vistoria de'),
        'sem o commit da vistoria'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(4) teto de custo: para ENTRE lotes, publica o que passou, diz onde parou e a marca NÃO anda',
  async () => {
    const c = montar()
    try {
      const { resumo, escritores, conferentes } = await varrer(c, {
        escritor: escritorDaVistoria({ custoUsd: 5 }),
        conferente: conferenteDaVistoria({ custoUsd: 5 }),
        extra: { tetoUsd: 15 }
      })
      // Cada lote custa 10: depois do 2º já são 20 e o 3º nem começa.
      assert(
        escritores.length === 2 && conferentes.length === 2,
        `${escritores.length}/${conferentes.length}`
      )
      assert(resumo.custoUsd === 20, `custo ${resumo.custoUsd}`)
      const r = resumo.repositorios[0]
      assert(
        r.parouNoTeto.lote === 3 && r.parouNoTeto.de === 4 && r.parouNoTeto.paginasSemVer === 7,
        JSON.stringify(r.parouNoTeto)
      )
      assert(
        resumo.avisos.some((x) => /parou no teto de US\$ 15 antes do lote 3 de 4/.test(x)),
        JSON.stringify(resumo.avisos)
      )
      assert(
        resumo.varredura.paginasVistas === 20 &&
          resumo.varredura.lotes.feitos === 2 &&
          resumo.varredura.paradaNoTeto.length === 1,
        JSON.stringify(resumo.varredura)
      )
      assert(resumo.ok, 'parar no teto não é falha')
      assert(
        commitsDaDoc(c).length === 2 && r.paginas.length === 2,
        'o que passou devia estar publicado'
      )
      assert(!lerMarca(c).Repo, 'a marca andou com a vistoria incompleta')
      // O teto vem do item quando a chamada não o traz (corredor já rodando).
      const c2 = montar()
      try {
        const x = await varrer(c2, {
          escritor: escritorDaVistoria({ custoUsd: 5 }),
          conferente: conferenteDaVistoria({ custoUsd: 5 }),
          item: { slug: 'varredura-1', origem: 'varredura', em: AGORA().toISOString(), tetoUsd: 5 }
        })
        assert(x.escritores.length === 1, `o teto do item não valeu: ${x.escritores.length}`)
      } finally {
        c2.limpar()
      }
    } finally {
      c.limpar()
    }
  }
)

await verificar('(5) o teto padrão é de US$ 40', () => {
  assert(
    P.TETO_DA_VARREDURA_USD === 40 &&
      P.PAGINAS_POR_LOTE === 10 &&
      P.LINHAS_DE_PAGINA_GRANDE === 400,
    'constantes'
  )
})

await verificar(
  '(6) lote que cai: os outros são publicados, a falha aparece, a marca não anda; todos caindo = falhou',
  async () => {
    const c = montar()
    try {
      const { resumo, escritores } = await varrer(c, {
        escritor: escritorDaVistoria({ quebraNoLote: 2 })
      })
      assert(escritores.length === 4, 'os outros lotes seguem')
      assert(
        !resumo.ok && resumo.falhas.some((x) => /lote 2 de 4 da vistoria caiu/.test(x)),
        JSON.stringify(resumo.falhas)
      )
      const r = resumo.repositorios[0]
      assert(
        r.vistoria.lotesFeitos === 3 &&
          JSON.stringify(r.vistoria.lotesCaidos) === '[2]' &&
          r.incompleta === true,
        JSON.stringify(r.vistoria)
      )
      assert(
        r.estado !== 'falhou' && commitsDaDoc(c).length === 2,
        'os lotes bons deviam estar publicados'
      )
      assert(!lerMarca(c).Repo, 'a marca não devia andar')
      assert(resumo.varredura.paginasVistas === 17, JSON.stringify(resumo.varredura))
    } finally {
      c.limpar()
    }
    const t = montar()
    try {
      const { resumo } = await varrer(t, {
        escritor: () => {
          throw new Error('caiu')
        }
      })
      assert(
        resumo.repositorios[0].estado === 'falhou' &&
          !resumo.ok &&
          !commitsDaDoc(t).some((x) => /vistoria/.test(x.assunto)),
        JSON.stringify(resumo.repositorios[0])
      )
    } finally {
      t.limpar()
    }
  }
)

await verificar(
  '(7) `--so`: só o repositório pedido é vistoriado; nome que não existe é falha',
  async () => {
    const c = montar({
      repos: [
        { nome: 'A', paginas: 2, grande: false },
        { nome: 'B', paginas: 2, grande: false }
      ]
    })
    try {
      const { resumo, escritores } = await varrer(c, { extra: { so: 'B' } })
      const [a, b] = resumo.repositorios
      assert(a.estado === 'pulado' && /--so B/.test(a.motivo), JSON.stringify(a))
      assert(
        b.estado === 'documentado' && escritores.length === 1 && escritores[0].cwd.endsWith('/B'),
        JSON.stringify(b)
      )
      assert(
        commitsDaDoc(c, c.repos[0]).length === 0 && commitsDaDoc(c, c.repos[1]).length === 2,
        'só B devia ter commit'
      )
      const semNome = await varrer(c, { extra: { so: 'Z' } })
      assert(
        !semNome.resumo.ok &&
          semNome.resumo.falhas.some((x) => /--so Z/.test(x)) &&
          !semNome.escritores.length,
        JSON.stringify(semNome.resumo.falhas)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(8) ensaio: trabalha na cópia, não commita no git real, não move marca, não tira da fila; deixa diff e resumo',
  async () => {
    const c = montar()
    const pasta = mkdtempSync(join(tmpdir(), 'vistoria-ensaio-'))
    try {
      const antes = readFileSync(join(c.repo.ia, 'verdade', 'api.md'), 'utf8')
      const fila = []
      const r = await P.vistoria({
        home: c.home,
        apelido: APELIDO,
        ensaio: pasta,
        agora: AGORA,
        decisoes: registroDe(),
        rodarSessao: async (a) => {
          fila.push(a.papel)
          return a.papel === 'escritor' ? escritorDaVistoria()(a) : conferenteDaVistoria()(a)
        }
      })
      assert(r.ok && r.passadas === 1 && fila.length === 8, JSON.stringify([r, fila.length]))
      assert(
        commitsDaDoc(c).length === 0 && !existsSync(join(c.doc, 'marca.json')),
        'o ensaio mexeu no git ou na marca'
      )
      assert(
        readFileSync(join(c.repo.ia, 'verdade', 'api.md'), 'utf8') === antes,
        'o ensaio escreveu no clone'
      )
      assert(
        !existsSync(join(c.doc, 'fila')) && !existsSync(join(c.doc, 'passadas')),
        'o ensaio enfileirou ou gravou passada'
      )
      assert(
        readFileSync(join(pasta, 'documentacao.diff'), 'utf8').includes('Conferida no lote'),
        'sem o diff do ensaio'
      )
      const resumo = JSON.parse(readFileSync(join(pasta, 'resumo.json'), 'utf8'))
      assert(
        resumo.ensaio === true && resumo.varredura.paginasVistas === 27,
        JSON.stringify(resumo.varredura)
      )
    } finally {
      rmSync(pasta, { recursive: true, force: true })
      c.limpar()
    }
  }
)

await verificar(
  '(9) `vistoria` de verdade: enfileira o item (com as opções), roda o corredor, consome a fila e solta a trava',
  async () => {
    const c = montar({ repos: [{ nome: 'Repo', paginas: 3, grande: false }] })
    try {
      const r = await P.vistoria({
        home: c.home,
        apelido: APELIDO,
        so: 'Repo',
        tetoUsd: 7,
        agora: AGORA,
        decisoes: registroDe(),
        rodarSessao: async (a) =>
          a.papel === 'escritor' ? escritorDaVistoria()(a) : conferenteDaVistoria()(a)
      })
      assert(
        r.ok && r.passadas === 1 && r.itens === 1 && /^varredura-/.test(r.enfileirado),
        JSON.stringify(r)
      )
      assert(
        P.lerFila(c.home, APELIDO).length === 0 && !existsSync(join(c.doc, '.trava')),
        'fila ou trava ficaram'
      )
      assert(lerMarca(c).Repo.commit === ponta(c.repo), 'a marca não andou')
      assert(
        commitsDaDoc(c)[0].assunto === 'documentação: vistoria de 21/12/2026',
        commitsDaDoc(c)[0].assunto
      )
      // As opções viajam no item: quem enfileira fora do corredor as deixa gravadas.
      const f = P.enfileirar({
        home: c.home,
        apelido: APELIDO,
        origem: 'varredura',
        so: 'Repo',
        tetoUsd: 7,
        agora: AGORA
      })
      const item = P.lerFila(c.home, APELIDO).find((i) => i.slug === f.slug)
      assert(item.so === 'Repo' && item.tetoUsd === 7, JSON.stringify(item))
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(10) a CLI `varredura`: argumentos (inclui --so e --teto-usd) e uso torto sai com 2',
  () => {
    const cli = (...args) =>
      spawnSync(
        process.execPath,
        [join(process.cwd(), 'ponte/passada-de-documentacao.mjs'), ...args],
        { encoding: 'utf8' }
      )
    assert(cli('varredura').status === 2, 'sem --projeto')
    assert(cli('varredura', '--projeto', 'p', '--teto-usd', '0').status === 2, '--teto-usd 0')
    assert(cli('varredura', '--projeto', 'p', '--teto-usd', 'x').status === 2, '--teto-usd x')
    assert(cli('varredura', '--projeto', 'p', '--nada', 'x').status === 2, 'argumento desconhecido')
    const c = montar()
    try {
      // Sem a chave nem sessão: enfileira, o corredor roda e acaba sem repositório (a lista só traz o que existe).
      const r = cli(
        'varredura',
        '--projeto',
        APELIDO,
        '--home',
        c.home,
        '--so',
        'Repo',
        '--ensaio',
        join(c.raiz, 'ens')
      )
      const saida = JSON.parse(r.stdout.trim().split('\n').pop())
      assert(
        r.stdout.trim().split('\n').length === 1 && typeof saida.ok === 'boolean',
        `${r.stdout}${r.stderr}`
      )
    } finally {
      c.limpar()
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// O script semanal
// ---------------------------------------------------------------------------------------------------------------------

await verificar(
  '(11) script semanal: ensaio só lista; --aplicar chama só quem tem a chave, UM POR VEZ, e o erro de um não derruba os outros',
  async () => {
    const projetos = [
      { apelido: 'a', pasta: '/a' },
      { apelido: 'b', pasta: '/b' },
      { apelido: 'c', pasta: '/c' },
      { apelido: 'd', pasta: '/d' }
    ]
    const ligadas = new Set(['a', 'c', 'd'])
    let emAndamento = 0
    let picoSimultaneo = 0
    const chamados = []
    const deps = {
      projetos: () => projetos,
      ligada: (home, apelido) => ligadas.has(apelido),
      varrer: async ({ apelido, tetoUsd }) => {
        emAndamento++
        picoSimultaneo = Math.max(picoSimultaneo, emAndamento)
        chamados.push([apelido, tetoUsd])
        await new Promise((r) => setTimeout(r, 15))
        emAndamento--
        if (apelido === 'c') throw new Error('o projeto c caiu')
        return { ok: true, custoUsd: 3.5, resumos: [{ ok: true }] }
      }
    }
    const ensaio = await V.rodarVistoriaSemanal({ home: '/h', aplicar: false }, deps)
    assert(chamados.length === 0 && ensaio.ok && !ensaio.aplicado, 'o ensaio chamou a varredura')
    assert(
      JSON.stringify(ensaio.projetos.map((p) => p.apelido)) === '["a","c","d"]' &&
        ensaio.projetos.every((p) => p.faria === 'varredura'),
      JSON.stringify(ensaio)
    )
    const r = await V.rodarVistoriaSemanal({ home: '/h', aplicar: true, tetoUsd: 12 }, deps)
    assert(JSON.stringify(chamados) === '[["a",12],["c",12],["d",12]]', JSON.stringify(chamados))
    assert(picoSimultaneo === 1, `rodaram ${picoSimultaneo} ao mesmo tempo`)
    assert(!r.ok && r.aplicado, 'um projeto falhou: o ciclo devia sair com ok false')
    const por = Object.fromEntries(r.projetos.map((p) => [p.apelido, p]))
    assert(
      por.a.ok && por.d.ok && por.c.ok === false && /o projeto c caiu/.test(por.c.erro) && !por.b,
      JSON.stringify(r.projetos)
    )
    // `ok: false` do corredor também conta, e uma chave que lança vira "desligada".
    const r2 = await V.rodarVistoriaSemanal(
      { home: '/h', aplicar: true },
      {
        ...deps,
        ligada: (h, a) => {
          if (a === 'a') throw new Error('x')
          return a === 'd'
        },
        varrer: async () => ({ ok: false, erro: 'falhou' })
      }
    )
    assert(!r2.ok && r2.projetos.length === 1 && r2.projetos[0].apelido === 'd', JSON.stringify(r2))
  }
)

await verificar(
  '(12) script semanal: argumentos, `projetos.json` ausente ou ruim, importar não roda nada e o ensaio pela CLI lista os projetos com a chave',
  () => {
    assert(
      V.lerArgumentos([], {}).aplicar === false &&
        V.lerArgumentos(['--aplicar'], {}).aplicar === true,
      '--aplicar'
    )
    assert(
      V.lerArgumentos(['--teto-usd', '12.5'], {}).tetoUsd === 12.5 &&
        V.lerArgumentos(['--home', '/x'], {}).home === '/x',
      'opções'
    )
    assert(
      V.lerArgumentos(['--teto-usd', '0'], {}).erro &&
        V.lerArgumentos(['--nada'], {}).erro &&
        V.lerArgumentos(['--home'], {}).erro,
      'erros'
    )
    assert(
      V.lerArgumentos([], { MIKOSHI_HOME: '/da-variavel' }).home === '/da-variavel',
      'MIKOSHI_HOME'
    )
    const raiz = mkdtempSync(join(tmpdir(), 'vistoria-semanal-'))
    try {
      assert(V.projetosDaPlataforma(raiz).length === 0, 'sem projetos.json')
      mkdirSync(join(raiz, 'mikoshi-web'), { recursive: true })
      writeFileSync(join(raiz, 'mikoshi-web', 'projetos.json'), '{quebrado', 'utf8')
      assert(V.projetosDaPlataforma(raiz).length === 0, 'projetos.json ruim')
      writeFileSync(
        join(raiz, 'mikoshi-web', 'projetos.json'),
        JSON.stringify([
          { apelido: 'a', pasta: join(raiz, 'a') },
          { apelido: 'b' },
          { pasta: '/sem-apelido' },
          null,
          { apelido: 'c', pasta: join(raiz, 'c') }
        ]),
        'utf8'
      )
      assert(
        V.projetosDaPlataforma(raiz)
          .map((p) => p.apelido)
          .join() === 'a,b,c',
        'projetos lidos'
      )
      const importar = spawnSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `await import(${JSON.stringify(url('ponte/vistoria-da-documentacao.mjs'))}); console.log('importou')`
        ],
        { encoding: 'utf8' }
      )
      assert(
        importar.status === 0 && importar.stdout.trim() === 'importou',
        `importar fez algo: ${importar.stdout}${importar.stderr}`
      )
      const cli = (args, env = {}) =>
        spawnSync(
          process.execPath,
          [join(process.cwd(), 'ponte/vistoria-da-documentacao.mjs'), ...args],
          {
            encoding: 'utf8',
            env: { ...process.env, MIKOSHI_DOCUMENTACAO_POR_PASSADA: '', ...env }
          }
        )
      const e = cli(['--home', raiz], { MIKOSHI_DOCUMENTACAO_POR_PASSADA: 'a, c' })
      const saida = JSON.parse(e.stdout.trim())
      assert(
        e.status === 0 &&
          e.stdout.trim().split('\n').length === 1 &&
          saida.ok &&
          !saida.aplicado &&
          saida.projetos.map((p) => p.apelido).join() === 'a,c',
        `${e.stdout}${e.stderr}`
      )
      const sem = JSON.parse(cli(['--home', raiz]).stdout.trim())
      assert(sem.ok && sem.projetos.length === 0, 'sem a chave em ninguém, nada a fazer')
      assert(
        cli(['--xyz']).status === 2 && cli(['--teto-usd', 'abc']).status === 2,
        'argumento torto devia sair com 2'
      )
    } finally {
      rmSync(raiz, { recursive: true, force: true })
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// A saúde
// ---------------------------------------------------------------------------------------------------------------------

await verificar(
  '(13) saúde: última passada e última vistoria, fila, rodando, marcas, decisões e o que precisa de pessoa (até 20, com o detalhe)',
  async () => {
    const c = montar()
    try {
      const registro = registroDe([
        PENDENTE,
        decisao({
          chave: 'c9-ana-1',
          card: '9',
          estado: 'a-documentar',
          em: '2026-12-21T10:00:00.000Z'
        }),
        JA_DOCUMENTADA,
        decisao({
          chave: 'c8-ana-1',
          card: '8',
          estado: 'precisa-de-pessoa',
          porque: 'duas regras se contradizem'
        })
      ])
      const vazia = P.saudeDaDocumentacao(c.home, APELIDO, {
        agora: AGORA,
        lerRegistro: () => new Map()
      })
      assert(
        vazia.ultimaPassada === null &&
          vazia.ultimaVistoria === null &&
          vazia.fila.total === 0 &&
          vazia.fila.maisAntigaDesde === null &&
          vazia.emDia &&
          !vazia.rodando &&
          vazia.precisaDePessoa.total === 0,
        JSON.stringify(vazia)
      )
      const { resumo } = await varrer(c, { decisoes: registro })
      // Uma passada comum DEPOIS da vistoria: a última passada muda, a última vistoria continua a de antes.
      const depois = () => new Date('2026-12-22T12:00:00.000Z')
      empurrarCodigo(c.repo)
      const comum = await P.executarPassada(
        {
          home: c.home,
          apelido: APELIDO,
          agora: depois,
          decisoes: registro,
          rodarSessao: async (a) =>
            a.papel === 'escritor' ? escritorDaVistoria()(a) : conferenteDaVistoria()(a)
        },
        [{ slug: 'proj-sem-pasta', origem: 'atividade', em: depois().toISOString() }]
      )
      assert(comum.ok, JSON.stringify(comum.falhas))
      P.enfileirar({
        home: c.home,
        apelido: APELIDO,
        card: '777',
        agora: () => new Date('2026-12-22T13:00:00.000Z')
      })
      const trava = P.pegarTrava({ home: c.home, apelido: APELIDO, agora: depois })
      const s = P.saudeDaDocumentacao(c.home, APELIDO, {
        agora: depois,
        lerRegistro: registro.lerRegistro
      })
      assert(s.projeto === APELIDO && s.rodando === true && s.emDia === false, JSON.stringify(s))
      assert(
        s.ultimaPassada.em === comum.inicio && s.ultimaPassada.origem === 'atividade',
        JSON.stringify(s.ultimaPassada)
      )
      assert(
        s.ultimaVistoria.em === resumo.inicio &&
          s.ultimaVistoria.origem === 'varredura' &&
          s.ultimaVistoria.paginasAlteradas === 4 &&
          s.ultimaVistoria.resumo.paginasVistas === 27 &&
          s.ultimaVistoria.ok === true,
        JSON.stringify(s.ultimaVistoria)
      )
      assert(
        s.fila.total === 1 &&
          s.fila.maisAntigaDesde === '2026-12-22T13:00:00.000Z' &&
          s.pendentes[0].card === '777',
        JSON.stringify(s.fila)
      )
      assert(s.marcas.Repo.commit === ponta(c.repo) && s.marcas.Repo.em, JSON.stringify(s.marcas))
      // Decisões: por estado e as a-documentar com mais de 2 dias (a de 15/12 sim, a de 21/12 não).
      assert(
        s.decisoes.porEstado['a-documentar'] === 2 &&
          s.decisoes.porEstado.documentada === 1 &&
          s.decisoes.aDocumentarHaMaisDeDoisDias === 1,
        JSON.stringify(s.decisoes)
      )
      assert(
        s.precisaDePessoa.total === 1 &&
          /duas regras/.test(s.precisaDePessoa.itens[0].texto) &&
          s.precisaDePessoa.itens[0].onde.endsWith('decisoes-do-time.jsonl'),
        JSON.stringify(s.precisaDePessoa)
      )
      // O arquivo que a passada grava é a mesma saúde.
      const noDisco = JSON.parse(readFileSync(join(c.doc, 'saude.json'), 'utf8'))
      assert(
        noDisco.ultimaPassada.ok === true &&
          noDisco.ultimaVistoria.origem === 'varredura' &&
          noDisco.marcas.Repo,
        JSON.stringify(noDisco).slice(0, 400)
      )
      trava.soltar()
      // Mais de 20 pendências de pessoa: corta em 20, conta o total e aponta o arquivo do resumo.
      const arquivo = join(c.doc, 'passadas', `${depois().toISOString()}.json`)
      const resumoDoDisco = JSON.parse(readFileSync(arquivo, 'utf8'))
      resumoDoDisco.precisaDePessoa = Array.from({ length: 25 }, (_, i) => `Repo: ponto ${i + 1}`)
      writeFileSync(arquivo, JSON.stringify(resumoDoDisco), 'utf8')
      const muitas = P.saudeDaDocumentacao(c.home, APELIDO, {
        agora: depois,
        lerRegistro: () => new Map()
      })
      assert(
        muitas.precisaDePessoa.total === 25 &&
          muitas.precisaDePessoa.itens.length === 20 &&
          muitas.precisaDePessoa.itens[0].onde === arquivo,
        JSON.stringify(muitas.precisaDePessoa).slice(0, 300)
      )
      // Nunca lança: home que nem é texto.
      assert(P.saudeDaDocumentacao(null, APELIDO).emDia === true, 'home torta')
    } finally {
      c.limpar()
    }
  }
)

/** Um commit novo no código, para a passada comum ter diff. */
function empurrarCodigo(repo) {
  writeFileSync(
    join(repo.clone, 'src', 'rota.ts'),
    'export function buscarPeca(c, f) {\n  return f + c\n}\n'
  )
  g(repo.clone, ['add', '.'])
  g(repo.clone, ['commit', '-q', '-m', 'muda'])
  g(repo.clone, ['push', '-q', 'origin', 'develop'])
}

await verificar(
  '(14) o git da documentação aceita restringir o diff a alguns arquivos (a base do conferente por lote)',
  () => {
    const raiz = mkdtempSync(join(tmpdir(), 'vistoria-git-'))
    try {
      const ia = join(raiz, 'repo', 'docs', '.IA')
      mkdirSync(ia, { recursive: true })
      writeFileSync(join(ia, 'a.md'), 'a\n')
      writeFileSync(join(ia, 'b.md'), 'b\n')
      const args = { home: join(raiz, 'home'), apelido: 'p', repositorio: 'R', pastaIA: ia }
      G.garantir(args)
      G.commitar({ ...args, mensagem: 'base' })
      writeFileSync(join(ia, 'a.md'), 'a2\n')
      writeFileSync(join(ia, 'b.md'), 'b2\n')
      const soA = G.diffDesde({ ...args, arquivos: ['a.md'] })
      assert(soA.includes('a2') && !soA.includes('b2'), soA)
      assert(G.diffDesde({ ...args, arquivos: [] }) === '', 'lista vazia = nada')
      assert(G.diffDesde({ ...args }).includes('b2'), 'sem a lista, o diff é inteiro')
      assert(!G.diffDesde({ ...args, arquivos: ['../x'] }), 'caminho que sobe não vale')
    } finally {
      rmSync(raiz, { recursive: true, force: true })
    }
  }
)

/** Três repositórios na pasta do projeto, SEM `repositorios.json` e sem fila: a primeira vistoria do projeto. */
function montarPrimeiraVez() {
  const c = montar({
    repos: ['A', 'B', 'C'].map((nome) => ({ nome, paginas: 2, grande: false }))
  })
  rmSync(join(c.doc, 'repositorios.json'))
  mkdirSync(join(c.home, 'mikoshi-web'), { recursive: true })
  writeFileSync(
    join(c.home, 'mikoshi-web', 'projetos.json'),
    JSON.stringify([{ apelido: APELIDO, pasta: c.raiz }]),
    'utf8'
  )
  return c
}
const sessaoDeMentira = async (a) =>
  a.papel === 'escritor' ? escritorDaVistoria()(a) : conferenteDaVistoria()(a)
const vistoriar = (c, extra = {}) =>
  P.vistoria({
    home: c.home,
    apelido: APELIDO,
    agora: AGORA,
    decisoes: registroDe(),
    rodarSessao: sessaoDeMentira,
    ...extra
  })
const resumoGravado = (c) => {
  const nomes = readdirSync(join(c.doc, 'passadas'))
  return JSON.parse(readFileSync(join(c.doc, 'passadas', nomes[0]), 'utf8'))
}

await verificar(
  '(15) primeira vistoria sem fila e sem `repositorios.json`: acha os três repositórios pelo arquivo de regras da web',
  async () => {
    const c = montarPrimeiraVez()
    try {
      const sessoes = join(c.home, 'mikoshi-ponte', 'sessoes')
      mkdirSync(sessoes, { recursive: true })
      writeFileSync(
        join(sessoes, `arq-${APELIDO}.repositorios.json`),
        JSON.stringify({
          em: 'x',
          repositorios: c.repos.map((r) => ({
            nome: r.nome,
            pasta: r.clone,
            branchBase: 'develop'
          }))
        }),
        'utf8'
      )
      const r = await vistoriar(c)
      assert(r.ok, JSON.stringify(r))
      const resumo = resumoGravado(c)
      assert(/arquivo de regras/.test(resumo.origemDosRepositorios), resumo.origemDosRepositorios)
      assert(
        resumo.repositorios.map((x) => `${x.nome}:${x.estado}`).join() ===
          'A:documentado,B:documentado,C:documentado',
        JSON.stringify(resumo.repositorios.map((x) => x.estado))
      )
      assert(
        JSON.parse(readFileSync(join(c.doc, 'repositorios.json'), 'utf8')).repositorios.length ===
          3,
        'repositorios.json não foi gravado'
      )
      assert(
        commitsDaDoc(c, c.repos[2])[0].assunto.startsWith('documentação: vistoria de'),
        'sem o commit no terceiro'
      )
    } finally {
      c.limpar()
    }
    // Os filtros de sempre valem: só leitura fica de fora.
    const d = montarPrimeiraVez()
    try {
      const sessoes = join(d.home, 'mikoshi-ponte', 'sessoes')
      mkdirSync(sessoes, { recursive: true })
      writeFileSync(
        join(sessoes, `arq-${APELIDO}.repositorios.json`),
        JSON.stringify({
          em: 'x',
          repositorios: d.repos.map((r) => ({
            nome: r.nome,
            pasta: r.clone,
            branchBase: 'develop',
            ...(r.nome === 'C' ? { somenteLeitura: true } : {})
          }))
        }),
        'utf8'
      )
      await vistoriar(d)
      const e = resumoGravado(d).repositorios
      assert(
        e[2].estado === 'pulado' &&
          /só de leitura/.test(e[2].motivo) &&
          e[0].estado === 'documentado',
        JSON.stringify(e.map((x) => x.estado))
      )
    } finally {
      d.limpar()
    }
  }
)

await verificar(
  '(16) sem o arquivo de regras: descoberta no disco com `branchBase` da ficha, com `origin/HEAD`, e sem nenhum dos dois',
  async () => {
    const ficha = (r, conteudo) => {
      mkdirSync(join(r.ia, 'environment'), { recursive: true })
      writeFileSync(join(r.ia, 'environment', 'ambientes.json'), JSON.stringify(conteudo), 'utf8')
    }
    const c = montarPrimeiraVez()
    try {
      // A: branchBase do primeiro ambiente; B: origin/HEAD; C: nenhum dos dois.
      ficha(c.repos[0], { local: { branchBase: 'develop' }, outro: { branchBase: 'main' } })
      g(c.repos[1].clone, ['remote', 'set-head', 'origin', 'develop'])
      const r = await vistoriar(c)
      const resumo = resumoGravado(c)
      assert(/descoberta no disco/.test(resumo.origemDosRepositorios), resumo.origemDosRepositorios)
      assert(
        resumo.repositorios.map((x) => x.nome).join() === 'A,B',
        JSON.stringify(resumo.repositorios.map((x) => x.nome))
      )
      assert(
        resumo.repositorios.every((x) => x.estado === 'documentado' && x.base === 'develop'),
        JSON.stringify(resumo.repositorios)
      )
      assert(
        resumo.avisos.some((x) => /^C: não descobri a base/.test(x)),
        JSON.stringify(resumo.avisos)
      )
      assert(
        r.ok &&
          JSON.parse(readFileSync(join(c.doc, 'repositorios.json'), 'utf8')).repositorios.length ===
            2,
        'repositorios.json'
      )
    } finally {
      c.limpar()
    }
    const d = montarPrimeiraVez()
    try {
      for (const r of d.repos) ficha(r, { local: { branchBase: 'develop' } })
      const r = await vistoriar(d)
      assert(r.ok && resumoGravado(d).repositorios.length === 3, 'a ficha devia achar os três')
    } finally {
      d.limpar()
    }
    const e = montarPrimeiraVez()
    try {
      for (const r of e.repos) g(r.clone, ['remote', 'set-head', 'origin', 'develop'])
      await vistoriar(e)
      assert(resumoGravado(e).repositorios.length === 3, 'o origin/HEAD devia achar os três')
    } finally {
      e.limpar()
    }
    const f = montarPrimeiraVez()
    try {
      await vistoriar(f)
      const resumo = resumoGravado(f)
      assert(
        !resumo.repositorios.length &&
          resumo.avisos.filter((x) => /não descobri a base/.test(x)).length === 3,
        JSON.stringify(resumo.avisos)
      )
    } finally {
      f.limpar()
    }
  }
)

await verificar(
  '(17) vistoria em ENSAIO com a chave do projeto desligada acha os repositórios e trabalha na cópia',
  async () => {
    const c = montarPrimeiraVez()
    const pasta = mkdtempSync(join(tmpdir(), 'vistoria-ensaio-'))
    try {
      for (const r of c.repos) g(r.clone, ['remote', 'set-head', 'origin', 'develop'])
      assert(
        P.documentacaoPorPassada(c.home, APELIDO, null, {}) === false,
        'a chave devia estar desligada'
      )
      const r = await vistoriar(c, { ensaio: pasta })
      assert(r.ok && r.passadas === 1, JSON.stringify(r))
      const resumo = JSON.parse(readFileSync(join(pasta, 'resumo.json'), 'utf8'))
      assert(
        resumo.repositorios.length === 3 &&
          resumo.repositorios.every((x) => x.estado === 'documentado'),
        JSON.stringify(resumo.repositorios.map((x) => x.estado))
      )
      assert(
        !existsSync(join(c.doc, 'repositorios.json')) && !existsSync(join(c.doc, 'marca.json')),
        'o ensaio gravou fora da pasta de saída'
      )
    } finally {
      rmSync(pasta, { recursive: true, force: true })
      c.limpar()
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// A conciliação, a pista na passada e o laço das pendentes
// ---------------------------------------------------------------------------------------------------------------------

const FRASE_FRETE =
  'O frete grátis só vale acima de R$ 100 (decisão de Ana, card 1111, 10/12/2026).'
const FRASE_PRAZO = 'O prazo de entrega é de 5 dias úteis.'
/** Dois repositórios com uma página de verdade cada: `A` tem o frete (com origem) e `B` o prazo (sem origem). */
function montarParaConciliar({ extraB = null } = {}) {
  const c = montar({
    repos: [
      { nome: 'A', paginas: 1, grande: false },
      { nome: 'B', paginas: 1, grande: false }
    ]
  })
  writeFileSync(join(c.repos[0].ia, 'verdade', 'frete.md'), `# Frete\n\n${FRASE_FRETE}\n`, 'utf8')
  writeFileSync(join(c.repos[1].ia, 'verdade', 'prazo.md'), `# Prazo\n\n${FRASE_PRAZO}\n`, 'utf8')
  if (extraB) extraB(c.repos[1])
  return c
}
/** Registro de mentira em que `marcar` MUDA o estado (o laço das pendentes depende disso). */
function registroVivo(entradas) {
  const r = registroDe(entradas)
  const marcar = r.marcar
  r.marcar = (a) => {
    const e = entradas.find((x) => x.chave === a.chave)
    if (e) {
      e.estado = a.estado
      e.destino = a.destino
    }
    return marcar(a)
  }
  return r
}
const dec = (n, estado = 'a-documentar') =>
  decisao({ chave: `c${n}-ana-1`, card: String(n), estado })
/** O modelo do conciliador: `respostas[chave]` é o objeto (sem a chave); o que não está lá vira `fora-da-base`. */
function modeloConciliador(respostas, { custoUsd = 0.5, chamadas = [] } = {}) {
  return async (a) => {
    chamadas.push(a)
    const chaves = [...a.prompt.matchAll(/^- chave `([^`]+)`/gm)].map((m) => m[1])
    return {
      texto: bloco(
        chaves.map((chave) => ({
          chave,
          ...(respostas[chave] ?? { situacao: 'fora-da-base', porque: 'fora da base: processo' })
        }))
      ),
      custoUsd
    }
  }
}
const lerConciliacao = (c, pasta = c.doc) =>
  JSON.parse(readFileSync(join(pasta, 'conciliacao.json'), 'utf8'))

await verificar(
  '(18) conciliar: ja-dita (documentada, destino repo:arquivo), fora-da-base (sem-efeito), falta e contradiz seguem a-documentar; trecho inventado é descartado',
  async () => {
    const c = montarParaConciliar()
    try {
      const entradas = [dec(1111), dec(2), dec(3), dec(4), dec(5), dec(6)]
      const registro = registroVivo(entradas)
      const chamadas = []
      const r = await P.conciliar({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        decisoes: registro,
        rodarModelo: modeloConciliador(
          {
            'c1111-ana-1': {
              situacao: 'ja-dita',
              repositorio: 'A',
              arquivo: 'docs/.IA/verdade/frete.md',
              trecho: 'O frete grátis só vale   acima de R$ 100',
              temOrigem: false,
              porque: 'dita'
            },
            'c2-ana-1': {
              situacao: 'ja-dita',
              repositorio: 'B',
              arquivo: 'verdade/prazo.md',
              trecho: FRASE_PRAZO,
              temOrigem: true,
              porque: 'dita'
            },
            'c3-ana-1': {
              situacao: 'falta',
              repositorio: 'B',
              arquivo: 'verdade/api.md',
              porque: 'a base não diz'
            },
            'c4-ana-1': {
              situacao: 'contradiz',
              repositorio: 'B',
              arquivo: 'docs/.IA/verdade/prazo.md',
              trecho: 'é de 5 dias úteis',
              porque: 'diz 5, a decisão diz 10'
            },
            'c5-ana-1': { situacao: 'fora-da-base', porque: 'processo do time' },
            'c6-ana-1': {
              situacao: 'ja-dita',
              repositorio: 'A',
              arquivo: 'docs/.IA/verdade/frete.md',
              trecho: 'texto que a página NÃO tem',
              porque: 'inventado'
            }
          },
          { chamadas }
        )
      })
      assert(r.ok && chamadas.length === 1, JSON.stringify(r))
      const q = chamadas[0]
      assert(
        q.sistema === P.INSTRUCOES_DO_CONCILIADOR && q.modelo === 'claude-sonnet-5-5',
        'sistema ou modelo'
      )
      assert(
        q.prompt.includes('=== A: docs/.IA/verdade/frete.md ===') &&
          q.prompt.includes('=== B: docs/.IA/verdade/prazo.md ==='),
        'a base não está inteira no pedido'
      )
      assert(
        q.prompt.includes('(decisão de Ana, card 1111, 15/12/2026)') &&
          q.prompt.includes('citação literal'),
        'faltou origem ou citação'
      )
      const por = Object.fromEntries(entradas.map((e) => [e.chave, e]))
      assert(
        por['c1111-ana-1'].estado === 'documentada' &&
          por['c1111-ana-1'].destino === 'A:verdade/frete.md',
        JSON.stringify(por['c1111-ana-1'])
      )
      assert(
        por['c2-ana-1'].estado === 'documentada' &&
          por['c2-ana-1'].destino === 'B:verdade/prazo.md',
        JSON.stringify(por['c2-ana-1'])
      )
      assert(por['c5-ana-1'].estado === 'sem-efeito', 'fora-da-base')
      assert(
        ['c3-ana-1', 'c4-ana-1', 'c6-ana-1'].every((k) => por[k].estado === 'a-documentar'),
        'falta, contradiz e a descartada ficam como estavam'
      )
      const marcado = (k) => registro.marcados.find((m) => m.chave === k)
      assert(
        /sem a origem/.test(marcado('c2-ana-1').porque) &&
          /com a origem/.test(marcado('c1111-ana-1').porque),
        'o porque não diz se tinha a origem'
      )
      assert(marcado('c5-ana-1').porque.startsWith('fora da base:'), marcado('c5-ana-1').porque)
      assert(
        r.descartadas.length === 1 &&
          r.descartadas[0].chave === 'c6-ana-1' &&
          /não é um trecho/.test(r.descartadas[0].motivo),
        JSON.stringify(r.descartadas)
      )
      const j = lerConciliacao(c)
      // `temOrigem` é do código: o modelo errou nos dois (disse false para o frete, true para o prazo).
      assert(
        j.resultados['c1111-ana-1'].temOrigem === true &&
          j.resultados['c2-ana-1'].temOrigem === false,
        JSON.stringify(j.resultados)
      )
      assert(
        j.resultados['c4-ana-1'].arquivo === 'docs/.IA/verdade/prazo.md' &&
          !j.resultados['c6-ana-1'],
        'resultado do arquivo'
      )
      assert(
        JSON.stringify(j.totais.porSituacao) ===
          JSON.stringify({ 'ja-dita': 2, falta: 1, contradiz: 1, 'fora-da-base': 1 }) &&
          j.totais.porRepositorio.B === 3 &&
          j.totais.porRepositorio.A === 1,
        JSON.stringify(j.totais)
      )
      const custo = readFileSync(
        join(c.home, 'tasks', APELIDO, '.custo-da-documentacao.jsonl'),
        'utf8'
      )
      assert(/"peca":"conciliador"/.test(custo), custo)
      // A saúde traz os totais da última conciliação.
      const s = P.saudeDaDocumentacao(c.home, APELIDO, {
        agora: AGORA,
        lerRegistro: registro.lerRegistro
      })
      assert(
        s.ultimaConciliacao.totais.porSituacao['ja-dita'] === 2 && s.ultimaConciliacao.em,
        JSON.stringify(s.ultimaConciliacao)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(19) conciliar: lotes de 40 decisões, uma chamada por lote; modelo que falha duas vezes não grava nada e o lote vira falha',
  async () => {
    const c = montarParaConciliar()
    try {
      const entradas = Array.from({ length: 85 }, (_, i) => dec(100 + i))
      const chamadas = []
      const r = await P.conciliar({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        decisoes: registroVivo(entradas),
        rodarModelo: modeloConciliador({}, { chamadas })
      })
      const tam = chamadas.map((x) => [...x.prompt.matchAll(/^- chave `/gm)].length)
      assert(r.ok && JSON.stringify(tam) === '[40,40,5]' && r.lotes === 3, JSON.stringify([tam, r]))
      assert(
        entradas.every((e) => e.estado === 'sem-efeito'),
        'todas fora da base'
      )
    } finally {
      c.limpar()
    }
    const d = montarParaConciliar()
    try {
      const entradas = [dec(1), dec(2)]
      let n = 0
      const r = await P.conciliar({
        home: d.home,
        apelido: APELIDO,
        agora: AGORA,
        decisoes: registroVivo(entradas),
        rodarModelo: async () => {
          n++
          return { texto: 'sem json', custoUsd: 0.1 }
        }
      })
      assert(
        n === 2 &&
          !r.ok &&
          r.falhas.length === 1 &&
          entradas.every((e) => e.estado === 'a-documentar'),
        JSON.stringify([n, r])
      )
    } finally {
      d.limpar()
    }
  }
)

await verificar(
  '(20) conciliar: base acima de 500 mil caracteres vai por repositório',
  async () => {
    const c = montarParaConciliar({})
    try {
      for (let i = 0; i < 6; i++)
        writeFileSync(
          join(c.repos[0].ia, 'verdade', `enorme${i}.md`),
          `# E${i}\n\n${'x'.repeat(100_000)}\n`,
          'utf8'
        )
      const chamadas = []
      const r = await P.conciliar({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        decisoes: registroVivo([dec(2), dec(3)]),
        rodarModelo: modeloConciliador(
          {
            'c2-ana-1': {
              situacao: 'ja-dita',
              repositorio: 'B',
              arquivo: 'verdade/prazo.md',
              trecho: FRASE_PRAZO,
              porque: 'dita'
            },
            'c3-ana-1': {
              situacao: 'falta',
              repositorio: 'A',
              arquivo: 'verdade/api.md',
              porque: 'falta'
            }
          },
          { chamadas }
        )
      })
      assert(
        r.ok && r.porRepositorio === true && chamadas.length === 2,
        JSON.stringify([r.porRepositorio, chamadas.length])
      )
      assert(
        chamadas[0].prompt.includes('=== A:') &&
          !chamadas[0].prompt.includes('=== B:') &&
          chamadas[1].prompt.includes('=== B:') &&
          !chamadas[1].prompt.includes('=== A:'),
        'cada chamada devia ter uma base só'
      )
      // O resultado que vale é o melhor das duas bases: ja-dita em B vence o "fora-da-base" que A devolveu por falta de resposta.
      const j = lerConciliacao(c)
      assert(
        j.resultados['c2-ana-1'].situacao === 'ja-dita' &&
          j.resultados['c2-ana-1'].repositorio === 'B',
        JSON.stringify(j.resultados['c2-ana-1'])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(21) conciliar: para ENTRE lotes ao bater o teto de custo e diz onde parou',
  async () => {
    const c = montarParaConciliar()
    try {
      const entradas = Array.from({ length: 85 }, (_, i) => dec(100 + i))
      const chamadas = []
      const r = await P.conciliar({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        tetoUsd: 10,
        decisoes: registroVivo(entradas),
        rodarModelo: modeloConciliador({}, { chamadas, custoUsd: 6 })
      })
      assert(
        chamadas.length === 2 &&
          r.parouNoTeto.antesDoLote === 3 &&
          r.parouNoTeto.decisoesSemVer === 5,
        JSON.stringify(r.parouNoTeto)
      )
      assert(
        entradas.filter((e) => e.estado === 'sem-efeito').length === 80 &&
          r.avisos.some((x) => /parou no teto de US\$ 10/.test(x)),
        'os dois lotes feitos valem'
      )
      assert(lerConciliacao(c).parouNoTeto && r.custoUsd === 12, JSON.stringify(r))
    } finally {
      c.limpar()
    }
  }
)

await verificar('(22) conciliar em ENSAIO: não marca nada e grava na pasta de saída', async () => {
  const c = montarParaConciliar()
  const pasta = mkdtempSync(join(tmpdir(), 'conciliar-ensaio-'))
  try {
    const entradas = [dec(2), dec(5)]
    const registro = registroVivo(entradas)
    const r = await P.conciliar({
      home: c.home,
      apelido: APELIDO,
      agora: AGORA,
      ensaio: { pasta },
      decisoes: registro,
      rodarModelo: modeloConciliador({
        'c2-ana-1': {
          situacao: 'ja-dita',
          repositorio: 'B',
          arquivo: 'verdade/prazo.md',
          trecho: FRASE_PRAZO,
          porque: 'dita'
        }
      })
    })
    assert(
      r.ok &&
        r.ensaio &&
        !registro.marcados.length &&
        entradas.every((e) => e.estado === 'a-documentar'),
      JSON.stringify(r)
    )
    assert(
      lerConciliacao(c, pasta).resultados['c2-ana-1'].situacao === 'ja-dita' &&
        !existsSync(join(c.doc, 'conciliacao.json')),
      'onde gravou?'
    )
    assert(
      !existsSync(join(c.home, 'tasks', APELIDO, '.custo-da-documentacao.jsonl')),
      'ensaio não contabiliza custo'
    )
  } finally {
    rmSync(pasta, { recursive: true, force: true })
    c.limpar()
  }
})

await verificar(
  '(23) CLI `conciliar`: UMA linha JSON com os totais; argumentos tortos saem com 2',
  () => {
    const c = montarParaConciliar()
    try {
      const cli = (...args) =>
        spawnSync(
          process.execPath,
          [join(process.cwd(), 'ponte/passada-de-documentacao.mjs'), ...args],
          { encoding: 'utf8' }
        )
      const r = cli('conciliar', '--projeto', APELIDO, '--home', c.home)
      const saida = JSON.parse(r.stdout.trim())
      assert(
        r.status === 0 &&
          r.stdout.trim().split('\n').length === 1 &&
          saida.ok &&
          saida.decisoes === 0 &&
          saida.totais &&
          'porSituacao' in saida.totais,
        `${r.stdout}${r.stderr}`
      )
      assert(
        cli('conciliar').status === 2 &&
          cli('conciliar', '--projeto', 'p', '--teto-usd', '0').status === 2 &&
          cli('conciliar', '--projeto', 'p', '--pendentes').status === 2,
        'argumento torto'
      )
      assert(
        cli('rodar', '--projeto', APELIDO, '--home', c.home, '--pendentes', '--teto-usd', '5')
          .status !== 2,
        '`rodar --pendentes` é aceito'
      )
    } finally {
      c.limpar()
    }
  }
)

/** Escritor das pendentes: documenta TODA decisão do pedido, escrevendo a linha com origem em `verdade/api.md`. */
function escritorDeDecisoes({ resolve = true, custoUsd = 0.5, vistos = [] } = {}) {
  return (a) => {
    if (a.prompt.startsWith('# Correção')) return { resultado: bloco({}), custoUsd }
    const chaves = [...a.prompt.matchAll(/^- chave `(c(\d+)-ana-1)`/gm)].map((m) => [m[1], m[2]])
    vistos.push({ cwd: a.cwd, prompt: a.prompt, chaves: chaves.map((x) => x[0]) })
    if (!resolve)
      return { resultado: bloco({ paginas: [], decisoes: [], conferidas: [] }), custoUsd }
    for (const [chave, n] of chaves)
      appendFileSync(
        join(a.cwd, 'docs/.IA/verdade/api.md'),
        `Regra ${chave} (decisão de Ana, card ${n}, 15/12/2026).\n`
      )
    return {
      resultado: bloco({
        paginas: chaves.length
          ? [
              {
                arquivo: 'docs/.IA/verdade/api.md',
                oQueMudou: 'regras',
                porQue: 'decisões',
                origem: 'card'
              }
            ]
          : [],
        decisoes: chaves.map(([chave]) => ({
          chave,
          estado: 'documentada',
          destino: 'docs/.IA/verdade/api.md',
          porque: 'ok'
        })),
        conferidas: []
      }),
      custoUsd
    }
  }
}

await verificar(
  '(24) a passada usa a conciliação como pista: decisão com pista vai SÓ ao repositório dela e o pedido traz situação, arquivo e trecho',
  async () => {
    const c = montarParaConciliar()
    try {
      mkdirSync(c.doc, { recursive: true })
      writeFileSync(
        join(c.doc, 'conciliacao.json'),
        JSON.stringify({
          em: 'x',
          resultados: {
            'c7-ana-1': {
              situacao: 'contradiz',
              repositorio: 'B',
              arquivo: 'docs/.IA/verdade/prazo.md',
              trecho: FRASE_PRAZO,
              temOrigem: false,
              porque: 'x'
            },
            'c8-ana-1': { situacao: 'falta', repositorio: 'Z', arquivo: 'x.md' }
          }
        }),
        'utf8'
      )
      const vistos = []
      const { resumo } = await varrer(c, {
        item: { slug: 'pendentes-1', origem: 'pendentes', em: AGORA().toISOString() },
        decisoes: registroDe([dec(7), dec(8), dec(9)]),
        escritor: escritorDeDecisoes({ vistos }),
        conferente: conferenteDaVistoria()
      })
      assert(resumo.ok, JSON.stringify([resumo.falhas, resumo.avisos]))
      const deA = vistos.find((v) => v.cwd.endsWith('/A'))
      const deB = vistos.find((v) => v.cwd.endsWith('/B'))
      // c7 (pista em B) só em B; c8 (pista em repositório que não existe) e c9 (sem pista) como sempre.
      assert(
        deA && !deA.chaves.includes('c7-ana-1') && deA.chaves.includes('c9-ana-1'),
        JSON.stringify(deA?.chaves)
      )
      assert(
        !deB || !deB.chaves.includes('c9-ana-1') || deB.chaves.includes('c7-ana-1'),
        'B recebeu o que A já documentou ou perdeu a pista'
      )
      assert(resumo.decisoes.documentada >= 2, JSON.stringify(resumo.decisoes))
    } finally {
      c.limpar()
    }
    const d = montarParaConciliar()
    try {
      mkdirSync(d.doc, { recursive: true })
      writeFileSync(
        join(d.doc, 'conciliacao.json'),
        JSON.stringify({
          em: 'x',
          resultados: {
            'c7-ana-1': {
              situacao: 'contradiz',
              repositorio: 'B',
              arquivo: 'docs/.IA/verdade/prazo.md',
              trecho: FRASE_PRAZO,
              porque: 'x'
            }
          }
        }),
        'utf8'
      )
      const vistos = []
      await varrer(d, {
        item: { slug: 'pendentes-1', origem: 'pendentes', em: AGORA().toISOString() },
        decisoes: registroDe([dec(7)]),
        escritor: escritorDeDecisoes({ vistos, resolve: false })
      })
      assert(
        vistos.length === 1 && vistos[0].cwd.endsWith('/B'),
        `só o repositório B devia abrir: ${vistos.map((v) => v.cwd)}`
      )
      assert(
        vistos[0].prompt.includes(
          `conciliação: contradiz — B:docs/.IA/verdade/prazo.md; trecho em questão: "${FRASE_PRAZO}"`
        ),
        vistos[0].prompt.slice(-900)
      )
    } finally {
      d.limpar()
    }
  }
)

await verificar(
  '(25) a vistoria entrega ao escritor as `ja-dita` SEM origem que moram na página do lote (e só elas)',
  async () => {
    const c = montarParaConciliar()
    try {
      mkdirSync(c.doc, { recursive: true })
      writeFileSync(
        join(c.doc, 'conciliacao.json'),
        JSON.stringify({
          em: 'x',
          resultados: {
            'c2-ana-1': {
              situacao: 'ja-dita',
              repositorio: 'B',
              arquivo: 'docs/.IA/verdade/prazo.md',
              trecho: FRASE_PRAZO,
              temOrigem: false
            },
            'c1111-ana-1': {
              situacao: 'ja-dita',
              repositorio: 'A',
              arquivo: 'docs/.IA/verdade/frete.md',
              trecho: 'O frete grátis só vale acima de R$ 100',
              temOrigem: true
            }
          }
        }),
        'utf8'
      )
      const registro = registroDe([
        { ...dec(2, 'documentada'), destino: 'B:docs/.IA/verdade/prazo.md' },
        { ...dec(1111, 'documentada'), destino: 'A:docs/.IA/verdade/frete.md' }
      ])
      const { resumo, escritores } = await varrer(c, { decisoes: registro })
      assert(resumo.ok, JSON.stringify(resumo.falhas))
      const deB = escritores.find((e) => e.cwd.endsWith('/B'))
      const deA = escritores.find((e) => e.cwd.endsWith('/A'))
      assert(
        deB.prompt.includes('## Origens a acrescentar nesta página') &&
          deB.prompt.includes('chave `c2-ana-1` em `docs/.IA/verdade/prazo.md`') &&
          deB.prompt.includes('origem: (decisão de Ana, card 2, 15/12/2026)') &&
          deB.prompt.includes(`trecho: "${FRASE_PRAZO}"`),
        deB.prompt.slice(-1200)
      )
      assert(
        !deA.prompt.includes('Origens a acrescentar'),
        'o frete já tem a origem na linha: não entra'
      )
      // As documentadas com destino `Repo:arquivo` voltam para a conferência da vistoria (o prefixo é aceito nos dois jeitos).
      assert(
        deB.prompt.includes('chave `c2-ana-1` — origem'),
        'a decisão de destino `B:` não voltou ao pedido'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(26) o laço das pendentes: zera, para sem progresso, para no teto, e leva as com pista ao repositório delas primeiro',
  async () => {
    const montarLaco = (n) => {
      const c = montarParaConciliar()
      const entradas = Array.from({ length: n }, (_, i) => dec(200 + i))
      return { c, entradas, registro: registroVivo(entradas) }
    }
    const sessoes = (escritor) => async (a) =>
      a.papel === 'escritor' ? escritor(a) : conferenteDaVistoria()(a)
    // Zera: 90 = 40 + 40 + 10.
    let { c, entradas, registro } = montarLaco(90)
    try {
      const r = await P.rodarPendentes({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        decisoes: registro,
        rodarSessao: sessoes(escritorDeDecisoes())
      })
      assert(
        r.ok &&
          r.passadas === 3 &&
          r.documentadas === 90 &&
          r.restantes === 0 &&
          /não sobrou/.test(r.motivoDaParada),
        JSON.stringify(r)
      )
      assert(
        entradas.every((e) => e.estado === 'documentada') && !existsSync(join(c.doc, '.trava')),
        'estado final ou trava'
      )
      assert(
        commitsDaDoc(c, c.repos[0])[0].assunto.startsWith('documentação: decisões pendentes'),
        commitsDaDoc(c, c.repos[0])[0].assunto
      )
    } finally {
      c.limpar()
    }
    // Sem progresso: a passada não resolve nada.
    ;({ c, entradas, registro } = montarLaco(90))
    try {
      const r = await P.rodarPendentes({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        decisoes: registro,
        rodarSessao: sessoes(escritorDeDecisoes({ resolve: false }))
      })
      assert(
        r.passadas === 1 &&
          r.documentadas === 0 &&
          r.restantes === 90 &&
          /não resolveu nenhuma/.test(r.motivoDaParada),
        JSON.stringify(r)
      )
    } finally {
      c.limpar()
    }
    // Teto: cada passada custa 1 (escritor 0,5 + conferente 0,5 ou só o escritor); com teto 1 a segunda nem começa.
    ;({ c, entradas, registro } = montarLaco(90))
    try {
      const r = await P.rodarPendentes({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        tetoUsd: 1,
        decisoes: registro,
        rodarSessao: sessoes(escritorDeDecisoes({ custoUsd: 2 }))
      })
      assert(
        r.passadas === 1 && r.restantes === 50 && /bateu o teto de US\$ 1/.test(r.motivoDaParada),
        JSON.stringify(r)
      )
    } finally {
      c.limpar()
    }
    // Pista: as três com pista em B vão na frente, mesmo sendo as MAIS NOVAS do registro, e só ao escritor de B.
    ;({ c, entradas, registro } = montarLaco(90))
    try {
      mkdirSync(c.doc, { recursive: true })
      const pistas = Object.fromEntries(
        ['c287-ana-1', 'c288-ana-1', 'c289-ana-1'].map((k) => [
          k,
          { situacao: 'falta', repositorio: 'B', arquivo: 'verdade/api.md', trecho: null }
        ])
      )
      writeFileSync(
        join(c.doc, 'conciliacao.json'),
        JSON.stringify({ em: 'x', resultados: pistas }),
        'utf8'
      )
      const vistos = []
      await P.rodarPendentes({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        tetoUsd: 1,
        decisoes: registro,
        rodarSessao: sessoes(escritorDeDecisoes({ custoUsd: 2, vistos }))
      })
      const deB = vistos.find((v) => v.cwd.endsWith('/B'))
      const deA = vistos.find((v) => v.cwd.endsWith('/A'))
      assert(
        deB && Object.keys(pistas).every((k) => deB.chaves.includes(k)),
        `B sem as de pista: ${deB?.chaves.length}`
      )
      assert(
        deA && Object.keys(pistas).every((k) => !deA.chaves.includes(k)),
        'A recebeu decisão de pista de B'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(26b) o ensaio das pendentes roda UMA passada só e não grava nada (registro, git da documentação, marca, saúde, fila, passadas); `--so` com `--pendentes` é recusado',
  async () => {
    const entradas = Array.from({ length: 90 }, (_, i) => dec(300 + i))
    const c = montarParaConciliar()
    const pasta = mkdtempSync(join(tmpdir(), 'pendentes-ensaio-'))
    try {
      const registro = registroVivo(entradas)
      // O registro de verdade é um arquivo de acréscimo: o sentinela mostra que o ensaio nem o abre para escrita.
      const arquivoDoRegistro = join(c.home, 'tasks', APELIDO, 'decisoes-do-time.jsonl')
      mkdirSync(join(c.home, 'tasks', APELIDO), { recursive: true })
      writeFileSync(arquivoDoRegistro, '{"v":1,"evento":"sentinela"}\n', 'utf8')
      const registroAntes = readFileSync(arquivoDoRegistro)
      const gitAntes = JSON.stringify(c.repos.map((r) => commitsDaDoc(c, r)))
      const vistos = []
      const r = await P.rodarPendentes({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        decisoes: registro,
        ensaio: { pasta },
        rodarSessao: async (a) =>
          a.papel === 'escritor' ? escritorDeDecisoes({ vistos })(a) : conferenteDaVistoria()(a)
      })
      assert(
        r.ok && r.passadas === 1 && /ensaio: uma passada só/.test(r.motivoDaParada),
        JSON.stringify(r)
      )
      assert(
        registro.marcados.length === 0 && entradas.every((e) => e.estado === 'a-documentar'),
        'o ensaio marcou decisão'
      )
      assert(readFileSync(arquivoDoRegistro).equals(registroAntes), 'o registro mudou')
      assert(
        JSON.stringify(c.repos.map((x) => commitsDaDoc(c, x))) === gitAntes,
        'o git da documentação mudou'
      )
      for (const nome of ['marca.json', 'saude.json', 'fila', 'passadas', '.trava'])
        assert(!existsSync(join(c.doc, nome)), `o ensaio criou ${nome}`)
      assert(
        vistos.length > 0 && vistos.every((v) => v.chaves.length <= 40),
        'a passada pegou mais de 40 decisões'
      )
      assert(
        readFileSync(join(pasta, 'documentacao.diff'), 'utf8').includes('Regra c'),
        'sem o diff do ensaio'
      )
      assert(
        JSON.parse(readFileSync(join(pasta, 'resumo.json'), 'utf8')).ensaio === true,
        'sem resumo'
      )
    } finally {
      rmSync(pasta, { recursive: true, force: true })
      c.limpar()
    }
    const cli = spawnSync(
      process.execPath,
      [
        join(process.cwd(), 'ponte/passada-de-documentacao.mjs'),
        'rodar',
        '--projeto',
        'p',
        '--pendentes',
        '--so',
        'Repo'
      ],
      { encoding: 'utf8' }
    )
    assert(
      cli.status === 2 && /--so não vale com --pendentes/.test(cli.stdout + cli.stderr),
      `${cli.status} ${cli.stdout}${cli.stderr}`
    )
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// Decisão substituída: a base já reflete uma decisão MAIS NOVA sobre o mesmo ponto
// ---------------------------------------------------------------------------------------------------------------------

const dataBR = (iso) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
/** Registro vivo cuja origem traz a data DE VERDADE de cada decisão (a regra de substituição compara datas). */
function registroComDatas(entradas) {
  const r = registroVivo(entradas)
  r.origemDaDecisao = (e) => `(decisão de ${e.autor}, card ${e.card}, ${dataBR(e.em)})`
  return r
}
const NOVA_FRASE = 'A linha de totais aparece sempre (decisão de Bia, card 99, 09/12/2026).'
const ORIGEM_NOVA = '(decisão de Bia, card 99, 09/12/2026)'
const doDia = (n, autor, em) =>
  decisao({
    chave: `c${n}-${autor.toLowerCase()}-1`,
    card: String(n),
    autor,
    em,
    estado: 'a-documentar',
    resumo: `Decisão ${n}`
  })
function montarSubstituicao() {
  const c = montarParaConciliar({
    extraB: (b) =>
      writeFileSync(
        join(b.ia, 'verdade', 'prazo.md'),
        `# Prazo\n\nOs totais só aparecem quando há valor (decisão de Ana, card 50, 07/12/2026).\n${NOVA_FRASE}\n`,
        'utf8'
      )
  })
  mkdirSync(c.doc, { recursive: true })
  const pistas = Object.fromEntries(
    ['c50-ana-1', 'c60-ana-1', 'c61-bia-1'].map((k) => [
      k,
      {
        situacao: 'contradiz',
        repositorio: 'B',
        arquivo: 'docs/.IA/verdade/prazo.md',
        trecho: 'Os totais só aparecem quando há valor',
        porque: 'x'
      }
    ])
  )
  writeFileSync(
    join(c.doc, 'conciliacao.json'),
    JSON.stringify({ em: 'x', resultados: pistas }),
    'utf8'
  )
  return c
}
const paginaB = (c) => readFileSync(join(c.repos[1].ia, 'verdade', 'prazo.md'), 'utf8')
const conferenteDeDecisoes =
  (fiel = () => true, vistos = []) =>
  (a) => {
    vistos.push(a.prompt)
    return {
      resultado: bloco({
        afirmacoes: [
          { arquivo: 'docs/.IA/verdade/prazo.md', trecho: 'x', veredito: 'confere', porque: 'ok' }
        ],
        decisoes: chavesDoPedido(a.prompt).map((chave) => ({
          chave,
          fiel: fiel(chave),
          porque: 'não cita'
        }))
      }),
      custoUsd: 0.5
    }
  }
const escritorResponde =
  (decisoes, { escreve = null, precisa = [], vistos = [] } = {}) =>
  (a) => {
    if (a.prompt.startsWith('# Correção')) return { resultado: bloco({}), custoUsd: 0.5 }
    vistos.push(a)
    if (escreve) escreve(a)
    return {
      resultado: bloco({
        paginas: escreve
          ? [
              {
                arquivo: 'docs/.IA/verdade/prazo.md',
                oQueMudou: 'corrigida',
                porQue: 'decisão mais nova',
                origem: 'card'
              }
            ]
          : [],
        decisoes,
        conferidas: [
          { arquivo: 'docs/.IA/verdade/prazo.md', resultado: escreve ? 'corrigida' : 'confere' }
        ],
        precisaDePessoa: precisa
      }),
      custoUsd: 0.5
    }
  }
const rodarPendente = (c, o) =>
  varrer(c, { item: { slug: 'pendentes-1', origem: 'pendentes', em: AGORA().toISOString() }, ...o })

await verificar(
  '(27) a base já cita decisão MAIS NOVA: o escritor devolve `substituida` sem mexer na página, o conferente confere só isso e o registro é marcado',
  async () => {
    const c = montarSubstituicao()
    try {
      const entradas = [doDia(50, 'Ana', '2026-12-07T15:00:00.000Z')]
      const registro = registroComDatas(entradas)
      const antes = paginaB(c)
      const vistosEscritor = []
      const vistosConferente = []
      const { resumo, escritores, conferentes } = await rodarPendente(c, {
        decisoes: registro,
        escritor: escritorResponde(
          [
            {
              chave: 'c50-ana-1',
              estado: 'substituida',
              destino: ORIGEM_NOVA,
              porque: 'a página já cita a de 09/12'
            }
          ],
          { vistos: vistosEscritor }
        ),
        conferente: conferenteDeDecisoes(() => true, vistosConferente)
      })
      assert(resumo.ok, JSON.stringify([resumo.falhas, resumo.avisos]))
      assert(paginaB(c) === antes, 'a página foi mudada')
      assert(
        escritores.length === 1 && conferentes.length === 1,
        `${escritores.length}/${conferentes.length}`
      )
      const q = escritores[0]
      assert(
        q.systemPrompt.includes('11. Decisão do pedido com conciliação `contradiz`') &&
          q.systemPrompt.includes('`estado: "substituida"`'),
        'a regra não está no papel'
      )
      assert(
        q.prompt.includes('(decisão de Ana, card 50, 07/12/2026)') &&
          q.prompt.includes('autor com a palavra final: não') &&
          q.prompt.includes('conciliação: contradiz'),
        q.prompt.slice(-900)
      )
      const pc = conferentes[0].prompt
      assert(
        pc.includes('## Decisões substituídas') &&
          pc.includes(`a mais nova, como o escritor diz que está na página: ${ORIGEM_NOVA}`) &&
          pc.includes('a substituída: (decisão de Ana, card 50, 07/12/2026)'),
        pc.slice(-900)
      )
      assert(
        conferentes[0].systemPrompt.includes('6. Decisões SUBSTITUÍDAS') &&
          conferentes[0].systemPrompt.includes('POSTERIOR'),
        'a regra do conferente'
      )
      const e = entradas[0]
      assert(e.estado === 'substituida' && e.destino === ORIGEM_NOVA, JSON.stringify(e))
      assert(registro.marcados[0].porque.includes('09/12'), JSON.stringify(registro.marcados[0]))
      assert(resumo.decisoes.substituida === 1, JSON.stringify(resumo.decisoes))
      const s = P.saudeDaDocumentacao(c.home, APELIDO, {
        agora: AGORA,
        lerRegistro: registro.lerRegistro
      })
      assert(
        s.decisoes.porEstado.substituida === 1 && s.ultimaPassada.decisoes.substituida === 1,
        JSON.stringify([s.decisoes, s.ultimaPassada])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(28) a decisão do pedido é a mais nova: o escritor corrige a página, a frase antiga SAI e a origem fica na linha',
  async () => {
    const c = montarSubstituicao()
    try {
      const entradas = [doDia(70, 'Ana', '2026-12-12T15:00:00.000Z')]
      entradas[0].chave = 'c50-ana-1'
      const registro = registroComDatas(entradas)
      const { resumo } = await rodarPendente(c, {
        decisoes: registro,
        escritor: escritorResponde(
          [
            {
              chave: 'c50-ana-1',
              estado: 'documentada',
              destino: 'docs/.IA/verdade/prazo.md',
              porque: 'a página estava atrasada'
            }
          ],
          {
            escreve: (a) =>
              writeFileSync(
                join(a.cwd, 'docs/.IA/verdade/prazo.md'),
                '# Prazo\n\nOs totais só aparecem quando há valor (decisão de Ana, card 70, 12/12/2026).\n',
                'utf8'
              )
          }
        ),
        conferente: conferenteDeDecisoes()
      })
      assert(resumo.ok, JSON.stringify([resumo.falhas, resumo.avisos]))
      const texto = paginaB(c)
      assert(
        !texto.includes('aparece sempre') &&
          texto.includes('card 70') &&
          texto.split('Os totais').length === 2,
        texto
      )
      assert(entradas[0].estado === 'documentada', JSON.stringify(entradas[0]))
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(29) sem como saber qual vale: nada muda, a decisão vai para pessoa com as duas frases e as duas origens',
  async () => {
    const c = montarSubstituicao()
    try {
      const entradas = [doDia(50, 'Ana', '2026-12-09T15:00:00.000Z')]
      const registro = registroComDatas(entradas)
      const antes = paginaB(c)
      const { resumo } = await rodarPendente(c, {
        decisoes: registro,
        escritor: escritorResponde(
          [{ chave: 'c50-ana-1', estado: 'precisa-de-pessoa', porque: 'mesmo dia' }],
          {
            precisa: [
              'Prazo: "Os totais só aparecem quando há valor" (decisão de Ana, card 50, 09/12/2026) contra "A linha de totais aparece sempre" (decisão de Bia, card 99, 09/12/2026): mesmo dia'
            ]
          }
        ),
        conferente: conferenteDeDecisoes()
      })
      assert(
        paginaB(c) === antes && entradas[0].estado === 'precisa-de-pessoa',
        JSON.stringify(entradas[0])
      )
      assert(
        resumo.precisaDePessoa.length === 1 && /card 50.*card 99/.test(resumo.precisaDePessoa[0]),
        JSON.stringify(resumo.precisaDePessoa)
      )
      assert(resumo.decisoes['precisa-de-pessoa'] === 1, JSON.stringify(resumo.decisoes))
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(30) o conferente reprova uma "substituída" que não é: a decisão NÃO fica substituída, vai para pessoa, e a página não é tocada',
  async () => {
    const c = montarSubstituicao()
    try {
      const entradas = [doDia(50, 'Ana', '2026-12-07T15:00:00.000Z')]
      const registro = registroComDatas(entradas)
      const antes = paginaB(c)
      const { resumo } = await rodarPendente(c, {
        decisoes: registro,
        escritor: escritorResponde([
          {
            chave: 'c50-ana-1',
            estado: 'substituida',
            destino: '(decisão de Bia, card 7, 05/12/2026)',
            porque: 'acho que já está'
          }
        ]),
        conferente: conferenteDeDecisoes(() => false)
      })
      assert(paginaB(c) === antes, 'a página mudou')
      assert(
        entradas[0].estado === 'precisa-de-pessoa' &&
          entradas[0].destino === null &&
          /não foi confirmada/.test(registro.marcados[0].porque),
        JSON.stringify(entradas[0])
      )
      assert(
        !resumo.decisoes.substituida &&
          resumo.precisaDePessoa.some((x) => /não foi confirmada/.test(x)),
        JSON.stringify([resumo.decisoes, resumo.precisaDePessoa])
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(31) duas decisões do MESMO pedido em conflito: o pedido diz quem tem a palavra final; a antiga volta `substituida` e a nova entra na página',
  async () => {
    const c = montarSubstituicao()
    try {
      mkdirSync(join(c.home, 'tasks', APELIDO), { recursive: true })
      writeFileSync(
        join(c.home, 'tasks', APELIDO, 'time.json'),
        JSON.stringify({
          dono: 'Ana',
          responsaveis: [
            { nome: 'Bia', responde: 'totais', palavraFinal: true },
            { nome: 'Ana', responde: 'tela' }
          ]
        }),
        'utf8'
      )
      const entradas = [
        doDia(60, 'Ana', '2026-12-05T15:00:00.000Z'),
        doDia(61, 'Bia', '2026-12-10T15:00:00.000Z')
      ]
      const registro = registroComDatas(entradas)
      const vistos = []
      const { resumo, escritores, conferentes } = await rodarPendente(c, {
        decisoes: registro,
        escritor: escritorResponde(
          [
            {
              chave: 'c60-ana-1',
              estado: 'substituida',
              destino: '(decisão de Bia, card 61, 10/12/2026)',
              porque: 'a de Bia é mais nova e ela tem a palavra final'
            },
            {
              chave: 'c61-bia-1',
              estado: 'documentada',
              destino: 'docs/.IA/verdade/prazo.md',
              porque: 'ok'
            }
          ],
          {
            vistos,
            escreve: (a) =>
              writeFileSync(
                join(a.cwd, 'docs/.IA/verdade/prazo.md'),
                '# Prazo\n\nA linha de totais aparece sempre (decisão de Bia, card 61, 10/12/2026).\n',
                'utf8'
              )
          }
        ),
        conferente: conferenteDeDecisoes()
      })
      assert(resumo.ok, JSON.stringify([resumo.falhas, resumo.avisos]))
      const p = escritores[0].prompt
      assert(
        /chave `c60-ana-1`[\s\S]*?autor com a palavra final: não[\s\S]*?chave `c61-bia-1`[\s\S]*?autor com a palavra final: sim/.test(
          p
        ),
        p.slice(-1500)
      )
      assert(
        entradas[0].estado === 'substituida' &&
          entradas[0].destino === '(decisão de Bia, card 61, 10/12/2026)' &&
          entradas[1].estado === 'documentada',
        JSON.stringify(entradas)
      )
      assert(
        !paginaB(c).includes('Os totais só aparecem') && paginaB(c).includes('card 61'),
        paginaB(c)
      )
      const pc = conferentes[0].prompt
      assert(
        pc.includes('## Decisões substituídas') && pc.includes('## Decisões documentadas'),
        'o conferente devia receber as duas seções'
      )
      assert(
        resumo.decisoes.substituida === 1 && resumo.decisoes.documentada === 1,
        JSON.stringify(resumo.decisoes)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(32) o papel do escritor traz as três regras novas (ADR antiga, origem no código, forma da origem) e a vistoria com --so não avisa "sem resposta" das decisões de outros repositórios',
  async () => {
    const papel = P.PAPEL_DO_ESCRITOR('A', 'docs/.IA')
    for (const frase of [
      '12. ADR que já existe NÃO é editada, nem para ganhar as linhas `Decidido por:`, `Origem:` e `Citação:`',
      'Não ponha em "precisaDePessoa" o fato de uma ADR antiga não ter as linhas novas.',
      '13. A origem de uma regra pode ser o código que a aplica, a decisão do time ou a norma. Regra que você conferiu no código FICA, citando onde o código a aplica.',
      'essa sai da página e é listada.',
      '14. A forma nova da origem vale para o que você ESCREVE ou CORRIGE. Não mexa em linha correta só para trocar a forma da referência'
    ])
      assert(papel.includes(frase), `faltou no papel: ${frase}`)
    const c = montar({
      repos: [
        { nome: 'A', paginas: 1, grande: false },
        { nome: 'B', paginas: 1, grande: false }
      ]
    })
    try {
      // O sistema que o escritor recebe também as traz.
      const registro = registroDe([
        decisao({ chave: 'c1-ana-1', card: '1', estado: 'a-documentar' })
      ])
      const { resumo, escritores } = await varrer(c, { decisoes: registro, extra: { so: 'B' } })
      assert(
        escritores.length === 1 &&
          escritores[0].systemPrompt.includes('12. ADR que já existe') &&
          escritores[0].systemPrompt.includes('14. A forma nova da origem'),
        'o system prompt não traz as regras'
      )
      // A decisão FOI enviada a B, que não respondeu (o dublê responde sem decisões): o aviso vale.
      assert(
        resumo.avisos.some((x) => /sem resposta do escritor.*c1-ana-1/.test(x)),
        JSON.stringify(resumo.avisos)
      )
      // Decisão com pista em A, vistoria só de B: ela não foi enviada a ninguém e não vira "sem resposta".
      mkdirSync(c.doc, { recursive: true })
      writeFileSync(
        join(c.doc, 'conciliacao.json'),
        JSON.stringify({
          em: 'x',
          resultados: {
            'c1-ana-1': { situacao: 'falta', repositorio: 'A', arquivo: 'verdade/api.md' }
          }
        }),
        'utf8'
      )
      const r2 = await varrer(c, { decisoes: registro, extra: { so: 'B' } })
      assert(
        !r2.resumo.avisos.some((x) => /sem resposta do escritor/.test(x)),
        JSON.stringify(r2.resumo.avisos)
      )
      assert(
        !r2.escritores.some((e) => e.prompt.includes('chave `c1-ana-1`')),
        'a decisão de A foi enviada ao escritor de B'
      )
    } finally {
      c.limpar()
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// Os quatro defeitos da primeira rodada real
// ---------------------------------------------------------------------------------------------------------------------

await verificar(
  '(33) destino da decisão: parêntese no fim, prefixo do repositório e caminho relativo à raiz ou à .IA viram `<repo>:<caminho da .IA>`, e a conferência passa',
  async () => {
    const n = (b, o = { repositorio: 'Repo', prefixoIA: 'docs/.IA' }) => P.normalizarDestino(b, o)
    assert(
      n('docs/.IA/ARMADILHAS.md (card 22619)') === 'ARMADILHAS.md',
      n('docs/.IA/ARMADILHAS.md (card 22619)')
    )
    assert(
      n('verdade/produto/ibs-cbs-no-movimento.md (card 22678)') ===
        'verdade/produto/ibs-cbs-no-movimento.md',
      'relativo à .IA com parêntese'
    )
    assert(
      n('Repo:docs/.IA/verdade/x.md') === 'verdade/x.md' &&
        n('Repo/verdade/x.md') === 'verdade/x.md' &&
        n('./.IA/x.md') === 'x.md',
      'prefixos'
    )
    assert(
      n('`verdade/x.md#secao` (card 1) (outro)') === 'verdade/x.md' &&
        n('') === null &&
        n('docs/.IA') === null &&
        n(null) === null,
      'crases, âncora e vazios'
    )
    assert(
      n('.IA/x.md', { repositorio: 'R', prefixoIA: '.IA' }) === 'x.md' &&
        n('docs\\.IA\\x.md') === 'x.md',
      'a outra .IA e as barras'
    )
    const c = montarParaConciliar()
    try {
      writeFileSync(join(c.repos[1].ia, 'ARMADILHAS.md'), '# Armadilhas\n', 'utf8')
      mkdirSync(c.doc, { recursive: true })
      const pistas = Object.fromEntries(
        ['c71-ana-1', 'c72-ana-1', 'c73-ana-1'].map((k) => [
          k,
          { situacao: 'falta', repositorio: 'B', arquivo: 'verdade/api.md' }
        ])
      )
      writeFileSync(
        join(c.doc, 'conciliacao.json'),
        JSON.stringify({ em: 'x', resultados: pistas }),
        'utf8'
      )
      const entradas = [
        doDia(71, 'Ana', '2026-12-10T15:00:00.000Z'),
        doDia(72, 'Ana', '2026-12-10T16:00:00.000Z'),
        doDia(73, 'Ana', '2026-12-10T17:00:00.000Z')
      ]
      const registro = registroComDatas(entradas)
      const linha = (arq, n) =>
        appendFileSync(arq, `Regra ${n} (decisão de Ana, card ${n}, 10/12/2026).\n`)
      const { resumo } = await rodarPendente(c, {
        decisoes: registro,
        escritor: escritorResponde(
          [
            {
              chave: 'c71-ana-1',
              estado: 'documentada',
              destino: 'docs/.IA/ARMADILHAS.md (card 71)',
              porque: 'ok'
            },
            {
              chave: 'c72-ana-1',
              estado: 'documentada',
              destino: 'verdade/prazo.md (card 72)',
              porque: 'ok'
            },
            { chave: 'c73-ana-1', estado: 'documentada', destino: 'B:verdade/api.md', porque: 'ok' }
          ],
          {
            escreve: (a) => {
              linha(join(a.cwd, 'docs/.IA/ARMADILHAS.md'), 71)
              linha(join(a.cwd, 'docs/.IA/verdade/prazo.md'), 72)
              linha(join(a.cwd, 'docs/.IA/verdade/api.md'), 73)
            }
          }
        ),
        conferente: conferenteDeDecisoes()
      })
      assert(
        resumo.ok && !resumo.precisaDePessoa.length,
        JSON.stringify([resumo.falhas, resumo.precisaDePessoa])
      )
      const destinos = Object.fromEntries(
        entradas.map((e) => [e.chave, e.estado + ' ' + e.destino])
      )
      assert(
        destinos['c71-ana-1'] === 'documentada B:ARMADILHAS.md' &&
          destinos['c72-ana-1'] === 'documentada B:verdade/prazo.md' &&
          destinos['c73-ana-1'] === 'documentada B:verdade/api.md',
        JSON.stringify(destinos)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(34) ADR aceita com o corpo alterado: a plataforma restaura NA HORA (mantendo só o Status) e a correção avisa o escritor, sem item de pessoa',
  async () => {
    const ADR = '# ADR 1\n\nStatus: aceita\n\nO corpo original da decisão.\n'
    const c = montarParaConciliar({
      extraB: (b) => {
        mkdirSync(join(b.ia, 'decisoes'), { recursive: true })
        writeFileSync(join(b.ia, 'decisoes', 'adr-1.md'), ADR, 'utf8')
      }
    })
    try {
      mkdirSync(c.doc, { recursive: true })
      writeFileSync(
        join(c.doc, 'conciliacao.json'),
        JSON.stringify({
          em: 'x',
          resultados: {
            'c80-ana-1': { situacao: 'falta', repositorio: 'B', arquivo: 'verdade/api.md' }
          }
        }),
        'utf8'
      )
      const entradas = [doDia(80, 'Ana', '2026-12-10T15:00:00.000Z')]
      const sessoesEscritor = []
      const escritor = (a) => {
        sessoesEscritor.push(a.prompt)
        if (a.prompt.startsWith('# Correção')) {
          // Na correção o escritor desfaz o ponteiro quebrado que ele mesmo pôs.
          writeFileSync(
            join(a.cwd, 'docs/.IA/verdade/prazo.md'),
            '# Prazo\n\nOs prazos estão em dia.\n',
            'utf8'
          )
          return { resultado: bloco({}), custoUsd: 0.5 }
        }
        writeFileSync(
          join(a.cwd, 'docs/.IA/decisoes/adr-1.md'),
          '# ADR 1\n\nStatus: substituída\n\nReescrevi o corpo de memória.\nDecidido por: Ana\n',
          'utf8'
        )
        writeFileSync(
          join(a.cwd, 'docs/.IA/verdade/prazo.md'),
          '# Prazo\n\nVeja `docs/.IA/verdade/nao-existe-mesmo.md` para os prazos.\n',
          'utf8'
        )
        return {
          resultado: bloco({
            paginas: [],
            decisoes: [{ chave: 'c80-ana-1', estado: 'sem-efeito', porque: 'x' }],
            conferidas: [],
            precisaDePessoa: []
          }),
          custoUsd: 0.5
        }
      }
      const { resumo, escritores } = await rodarPendente(c, {
        decisoes: registroComDatas(entradas),
        escritor,
        conferente: conferenteDeDecisoes()
      })
      const adr = readFileSync(join(c.repos[1].ia, 'decisoes', 'adr-1.md'), 'utf8')
      assert(
        adr === '# ADR 1\n\nStatus: substituída\n\nO corpo original da decisão.\n',
        JSON.stringify(adr)
      )
      assert(
        resumo.repositorios.find((x) => x.nome === 'B').adrsRestauradas?.[0] ===
          'docs/.IA/decisoes/adr-1.md',
        JSON.stringify(resumo.repositorios)
      )
      assert(
        !resumo.precisaDePessoa.length && !resumo.falhas.length,
        JSON.stringify([resumo.precisaDePessoa, resumo.falhas])
      )
      const correcao = escritores.find((e) => e.prompt.startsWith('# Correção'))
      assert(
        correcao &&
          correcao.prompt.includes('A plataforma restaurou docs/.IA/decisoes/adr-1.md') &&
          correcao.prompt.includes('mude só a linha Status') &&
          !/ADR.*corpo.*Desfaça/.test(correcao.prompt),
        correcao?.prompt
      )
      assert(
        !sessoesEscritor.some(
          (x) => /precisa de pessoa/i.test(x) && /adr-1/.test(x) && !x.includes('restaurou')
        ),
        'pediu ao escritor para desfazer a ADR'
      )
    } finally {
      c.limpar()
    }
    assert(
      P.restaurarCorpoDaAdr({
        antes: 'Status: aceita\ncorpo\n',
        depois: 'Status: substituída\ncorpo novo\n'
      }) === 'Status: substituída\ncorpo\n' &&
        P.restaurarCorpoDaAdr({
          antes: 'Status: aceita\ncorpo\n',
          depois: 'sem status\ncorpo novo\n'
        }) === 'Status: aceita\ncorpo\n',
      'restaurarCorpoDaAdr'
    )
  }
)

await verificar(
  '(35) `saude.json` é gravado DEPOIS de soltar a trava: no fim do corredor, da vistoria e do laço das pendentes',
  async () => {
    const c = montar({ repos: [{ nome: 'Repo', paginas: 2, grande: false }] })
    try {
      const lerSaude = () => JSON.parse(readFileSync(join(c.doc, 'saude.json'), 'utf8'))
      let durante = null
      const sessoes = async (a) => {
        // Com a passada em curso, a saúde montada na hora diz `rodando`.
        durante = P.saudeDaDocumentacao(c.home, APELIDO, { agora: AGORA }).rodando
        return a.papel === 'escritor' ? escritorDaVistoria()(a) : conferenteDaVistoria()(a)
      }
      await P.vistoria({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        decisoes: registroDe(),
        rodarSessao: sessoes
      })
      assert(durante === true, 'a trava devia estar de pé durante a passada')
      assert(
        lerSaude().rodando === false &&
          lerSaude().emDia === true &&
          !existsSync(join(c.doc, '.trava')),
        JSON.stringify(lerSaude()).slice(0, 300)
      )
      // O mesmo no laço das pendentes.
      const entradas = [dec(300)]
      await P.rodarPendentes({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        decisoes: registroVivo(entradas),
        rodarSessao: async (a) =>
          a.papel === 'escritor' ? escritorDeDecisoes()(a) : conferenteDaVistoria()(a)
      })
      assert(lerSaude().rodando === false && lerSaude().emDia === true, 'laço das pendentes')
      // E no corredor comum.
      P.enfileirar({ home: c.home, apelido: APELIDO, card: '999', agora: AGORA })
      await P.rodarCorredor({
        home: c.home,
        apelido: APELIDO,
        agora: AGORA,
        decisoes: registroDe(),
        rodarSessao: async () => ({ resultado: '', custoUsd: 0 })
      })
      assert(
        lerSaude().rodando === false && lerSaude().fila.total === 0,
        JSON.stringify(lerSaude().fila)
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(36) o resumo guarda o que o conferente reprovou (arquivo, trecho, porquê) e o fim de cada uma: corrigida ou arquivo desfeito',
  async () => {
    // Reprovada na 1ª rodada e aprovada na 2ª: corrigida.
    const c = montar({ repos: [{ nome: 'A', paginas: 2, grande: false }] })
    try {
      const { resumo } = await varrer(c, {
        conferente: conferenteDaVistoria({ reprova: (n) => n === 1 })
      })
      const x = resumo.reprovacoesDoConferente
      assert(
        x.length === 1 &&
          x[0].repositorio === 'A' &&
          x[0].tipo === 'afirmacao' &&
          x[0].rodada === 1,
        JSON.stringify(x)
      )
      assert(
        x[0].arquivo.startsWith('docs/.IA/') &&
          x[0].trecho === 'x' &&
          x[0].porque === 'o código diz outra coisa' &&
          x[0].situacao === 'corrigida',
        JSON.stringify(x[0])
      )
      assert(
        resumo.varredura.afirmacoesReprovadas === 1 &&
          resumo.repositorios[0].reprovacoesDoConferente.length === 1,
        'contagem e item'
      )
      assert(
        JSON.parse(readFileSync(join(c.doc, 'passadas', `${resumo.inicio}.json`), 'utf8'))
          .reprovacoesDoConferente.length === 1,
        'não foi para o disco'
      )
    } finally {
      c.limpar()
    }
    // Reprovada nas duas rodadas: o arquivo volta ao que era.
    const d = montar({ repos: [{ nome: 'A', paginas: 2, grande: false }] })
    try {
      const sempreRuim = (a) => {
        const rel = arquivoDoDiffDoPedido(a.prompt)
        return {
          resultado: bloco({
            afirmacoes: [
              {
                arquivo: rel ? `docs/.IA/${rel}` : 'docs/.IA/README.md',
                trecho: 'o frete é grátis',
                veredito: 'nao-confere',
                porque: 'o código cobra'
              }
            ],
            decisoes: []
          }),
          custoUsd: 0.5
        }
      }
      const { resumo } = await varrer(d, { conferente: sempreRuim })
      const x = resumo.reprovacoesDoConferente
      assert(
        x.length === 2 &&
          x.every((e) => e.situacao === 'arquivo-desfeito' && e.trecho === 'o frete é grátis') &&
          x[0].rodada === 1 &&
          x[1].rodada === 2,
        JSON.stringify(x)
      )
      assert(resumo.precisaDePessoa.length === 1, JSON.stringify(resumo.precisaDePessoa))
    } finally {
      d.limpar()
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// Decisão de card ainda não entregue, código em outro repositório e o estado do card no pedido
// ---------------------------------------------------------------------------------------------------------------------

const retratoDoCard = (c, n, titulo, estado) => {
  const pasta = join(c.home, 'tasks', APELIDO, 'referencia-do-azure')
  mkdirSync(pasta, { recursive: true })
  writeFileSync(
    join(pasta, `${n}.md`),
    `# ${n} — ${titulo}\n\nRetrato.\n\n- Estado: ${estado}\n- Tipo: Task\n- Mudou em: 2026-12-10T10:00:00Z\n\n## Descrição\n\nx\n`,
    'utf8'
  )
}
/** Escritor que responde por repositório (`mapa[nome]` = decisões que ele devolve) e, se pedido, escreve algo na `.IA` dele. */
const escritorPorRepo =
  (mapa, { vistos = [], escreve = {}, precisa = {} } = {}) =>
  (a) => {
    if (a.prompt.startsWith('# Correção')) return { resultado: bloco({}), custoUsd: 0.5 }
    const nome = a.cwd.endsWith('/A') ? 'A' : 'B'
    vistos.push({
      nome,
      prompt: a.prompt,
      existiamAsOutras: [...a.prompt.matchAll(/^- (\w+): `([^`]+)`/gm)].map((m) => [
        m[1],
        existsSync(m[2])
      ])
    })
    escreve[nome]?.(a)
    return {
      resultado: bloco({
        paginas: escreve[nome]
          ? [
              {
                arquivo: 'docs/.IA/verdade/prazo.md',
                oQueMudou: 'regra',
                porQue: 'decisão',
                origem: 'card'
              }
            ]
          : [],
        decisoes: mapa[nome] ?? [],
        conferidas: [],
        precisaDePessoa: precisa[nome] ?? []
      }),
      custoUsd: 0.5
    }
  }
const pistaPara = (c, repo, chaves) => {
  mkdirSync(c.doc, { recursive: true })
  writeFileSync(
    join(c.doc, 'conciliacao.json'),
    JSON.stringify({
      em: 'x',
      resultados: Object.fromEntries(
        chaves.map((k) => [
          k,
          { situacao: 'falta', repositorio: repo, arquivo: 'verdade/prazo.md', trecho: null }
        ])
      )
    }),
    'utf8'
  )
}

await verificar(
  '(37) o pedido traz o estado do card, o escopo do card e o código dos outros repositórios (worktrees que existem na hora e somem no fim); a guarda deixa ler as dos outros e recusa o clone',
  async () => {
    const c = montarParaConciliar()
    try {
      retratoDoCard(c, 290, 'Totais na tela', 'Active')
      pistaPara(c, 'A', ['c290-ana-1'])
      const escopo = {
        ...dec(290),
        chave: 'c290-esc-1',
        tipo: 'escopo',
        estado: 'sem-efeito',
        resumo: 'O relatório vai para o card 291',
        citacao: 'Isso foi para o card 291.'
      }
      const registro = registroComDatas([dec(290), escopo])
      const vistos = []
      const { resumo, conferentes } = await rodarPendente(c, {
        decisoes: registro,
        escritor: escritorPorRepo(
          {
            A: [
              {
                chave: 'c290-ana-1',
                estado: 'aguarda-implementacao',
                destino: 'card 290',
                porque: 'card aberto'
              }
            ]
          },
          { vistos }
        ),
        conferente: conferenteDeDecisoes()
      })
      assert(resumo.ok, JSON.stringify([resumo.falhas, resumo.avisos]))
      const deA = vistos.find((v) => v.nome === 'A')
      assert(
        deA.prompt.includes('card 290 — Totais na tela: estado Active (NÃO concluído)'),
        deA.prompt.slice(-1500)
      )
      assert(
        deA.prompt.includes('## O que o time disse sobre o escopo deste card') &&
          deA.prompt.includes('O relatório vai para o card 291') &&
          deA.prompt.includes('Isso foi para o card 291.'),
        'sem o escopo do card'
      )
      assert(
        deA.prompt.includes('## Código dos outros repositórios do projeto (só leitura)') &&
          /- B: `[^`]+codigo-B`/.test(deA.prompt) &&
          !/- A: `/.test(deA.prompt),
        'sem as worktrees dos outros'
      )
      // B não tinha trabalho (a decisão tem pista só para A) e mesmo assim a worktree dele foi aberta para A ler.
      assert(
        !vistos.some((v) => v.nome === 'B') &&
          deA.existiamAsOutras.length === 1 &&
          deA.existiamAsOutras[0][1] === true,
        JSON.stringify(deA.existiamAsOutras)
      )
      const caminhoB = /- B: `([^`]+)`/.exec(deA.prompt)[1]
      assert(!existsSync(caminhoB), 'a worktree devia ter sido removida no fim')
      // 23/12: a espera de card que o retrato diz ABERTO a plataforma confirma sozinha; o conferente nem é chamado por causa dela (o texto da seção
      // dele segue valendo para o card concluído).
      assert(
        conferentes.length === 0 && resumo.decisoes['aguarda-implementacao'] === 1,
        JSON.stringify([conferentes.length, resumo.decisoes])
      )
      // A guarda: o clone é recusado; a worktree do outro repositório, não.
      const guarda = P.guardaDeLeitura({
        raizesProibidas: [c.repos[0].clone],
        prefixoIA: 'docs/.IA',
        cwdDaSessao: c.repos[0].clone
      })
      assert(
        guarda('Read', { file_path: join(c.repos[0].clone, 'src', 'rota.ts') }).permitido === false,
        'o clone devia ser recusado'
      )
      assert(
        guarda('Read', { file_path: join(caminhoB, 'src', 'rota.ts') }).permitido === true &&
          guarda('Grep', { path: caminhoB, pattern: 'x' }).permitido === true,
        'a worktree do outro devia ser permitida'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(37b) o conferente recebe SEMPRE as worktrees dos outros repositórios, o papel manda conferir lá o que a página diz deles, e "nao-confere" sobre outro repositório entra no laço de correção',
  async () => {
    const c = montarParaConciliar()
    try {
      pistaPara(c, 'A', ['c295-ana-1'])
      const registro = registroComDatas([dec(295)])
      const vistosEscritor = []
      let chamadas = 0
      const conferente = (a) => {
        chamadas += 1
        const ruim = chamadas === 1
        return {
          resultado: bloco({
            afirmacoes: [
              {
                arquivo: 'docs/.IA/verdade/api.md',
                trecho: 'o Core não soma o acréscimo na base',
                veredito: ruim ? 'nao-confere' : 'confere',
                porque: ruim ? 'na worktree de B a rota põe o acréscimo na base' : 'ok'
              }
            ],
            decisoes: [{ chave: 'c295-ana-1', fiel: true, porque: 'ok' }]
          }),
          custoUsd: 0.5
        }
      }
      const { resumo, conferentes, escritores } = await rodarPendente(c, {
        decisoes: registro,
        escritor: escritorDeDecisoes({ vistos: vistosEscritor }),
        conferente
      })
      assert(resumo.ok, JSON.stringify([resumo.falhas, resumo.avisos]))
      // Sem nenhuma decisão `outro-repositorio`, o pedido do conferente ainda traz o caminho da worktree de B (e só a de B).
      const pedido = conferentes[0].prompt
      assert(
        pedido.includes('## Código dos outros repositórios do projeto (só leitura)') &&
          /- B: `[^`]+codigo-B`/.test(pedido) &&
          !/- A: `/.test(pedido) &&
          !pedido.includes('## Decisões que o escritor diz estarem'),
        pedido.slice(0, 900)
      )
      const papel = conferentes[0].systemPrompt
      assert(
        papel.includes('se confere na worktree DAQUELE repositório') &&
          papel.includes('"Está em outro repositório" nunca é motivo para não conferir') &&
          papel.includes('o dos outros repositórios, nas worktrees que o pedido lista') &&
          !papel.includes('o CÓDIGO você lê só aqui'),
        'o papel do conferente não traz as regras novas'
      )
      assert(
        escritores[0].systemPrompt.includes(
          '16. Ao escrever nesta página o que OUTRO repositório faz, confira antes na worktree dele'
        ),
        'o papel do escritor não traz a regra 16'
      )
      // O "nao-confere" sobre outro repositório foi para o laço: reprovação registrada, correção pedida, segunda conferência passou.
      const x = resumo.reprovacoesDoConferente
      assert(
        x.length === 1 &&
          x[0].tipo === 'afirmacao' &&
          x[0].porque.includes('worktree de B') &&
          x[0].situacao === 'corrigida' &&
          conferentes.length === 2,
        JSON.stringify([x, conferentes.length])
      )
      // A correção é sessão nova: o pedido dela também traz a worktree deste repositório e a dos outros, e a guarda deixa ler (o clone é que não).
      const correcao = escritores.find((q) => q.prompt.startsWith('# Correção'))
      assert(
        correcao &&
          /- B: `[^`]+codigo-B`/.test(correcao.prompt) &&
          /- este repositório: `[^`]+codigo-A`/.test(correcao.prompt),
        'o pedido de correção não traz as worktrees'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(37c) "nao-da-para-conferir" sem tipo conta como reprovação (o escritor prova ou tira); persistindo, a página volta e a decisão vai a pessoa; com tipo válido não reprova e fica no resumo',
  async () => {
    const veredito = (extra) => ({
      resultado: bloco({
        afirmacoes: [
          {
            arquivo: 'docs/.IA/verdade/api.md',
            trecho: 'o Core soma o acréscimo na base',
            porque: 'não abri o Core',
            ...extra
          }
        ],
        decisoes: [{ chave: 'c296-ana-1', fiel: true, porque: 'ok' }]
      }),
      custoUsd: 0.5
    })
    const rodar = async (conferente) => {
      const c = montarParaConciliar()
      try {
        pistaPara(c, 'A', ['c296-ana-1'])
        const out = await rodarPendente(c, {
          decisoes: registroComDatas([dec(296)]),
          escritor: escritorDeDecisoes(),
          conferente
        })
        return { ...out, paginaApi: existsSync(join(c.repos[0].ia, 'verdade', 'api.md')) }
      } finally {
        c.limpar()
      }
    }
    // (i) sem tipo na 1ª rodada, "confere" na 2ª: reprovação, correção pedida com a ordem de provar, `corrigida`.
    let chamadas = 0
    let r = await rodar(() => {
      chamadas += 1
      return chamadas === 1
        ? veredito({ veredito: 'nao-da-para-conferir' })
        : veredito({ veredito: 'confere' })
    })
    assert(r.resumo.ok, JSON.stringify([r.resumo.falhas, r.resumo.avisos]))
    let x = r.resumo.reprovacoesDoConferente
    assert(
      x.length === 1 &&
        x[0].tipo === 'afirmacao' &&
        x[0].porque.startsWith('não provado no código: ') &&
        x[0].situacao === 'corrigida' &&
        r.conferentes.length === 2,
      JSON.stringify([x, r.conferentes.length])
    )
    const correcao = r.escritores.find((q) => q.prompt.startsWith('# Correção'))
    assert(
      correcao &&
        correcao.prompt.includes('Prove citando o arquivo') &&
        correcao.prompt.includes('não troque por "provavelmente"'),
      'a correção não pede a prova'
    )
    assert(
      !r.resumo.repositorios.some((q) => (q.naoDaParaConferir ?? []).length),
      'o item sem tipo ficou no resumo'
    )
    // (ii) persistindo nas duas rodadas: vale o destino da reprovação repetida (arquivo desfeito, decisão para pessoa).
    r = await rodar(() => veredito({ veredito: 'nao-da-para-conferir' }))
    x = r.resumo.reprovacoesDoConferente
    assert(x.length === 2 && x.every((e) => e.situacao === 'arquivo-desfeito'), JSON.stringify(x))
    assert(
      r.resumo.decisoes['precisa-de-pessoa'] === 1 && !r.resumo.decisoes.documentada,
      JSON.stringify(r.resumo.decisoes)
    )
    // (iii) com tipo válido não reprova, e o resumo guarda o tipo na frente do texto. O `ambiente` só passa com a origem na linha da página
    // (o escritor do dublê grava `card 296` nela); sem origem é reprovação, e isso é o (37d).
    r = await rodar(() =>
      veredito({
        veredito: 'nao-da-para-conferir',
        tipo: 'ambiente',
        trecho: 'Regra c296-ana-1 (decisão de Ana, card 296, 15/12/2026)',
        porque: 'depende da SEFAZ'
      })
    )
    assert(
      r.resumo.ok &&
        r.conferentes.length === 1 &&
        !(r.resumo.reprovacoesDoConferente ?? []).length &&
        r.resumo.decisoes.documentada === 1,
      JSON.stringify([r.resumo.reprovacoesDoConferente, r.resumo.decisoes])
    )
    const guardado = r.resumo.repositorios.flatMap((q) => q.naoDaParaConferir ?? [])
    assert(
      guardado.length === 1 && guardado[0].startsWith('[ambiente] docs/.IA/verdade/api.md'),
      JSON.stringify(guardado)
    )
    // O papel traz o tipo e a regra de código.
    assert(
      P.PAPEL_DO_CONFERENTE('A', 'docs/.IA').includes('"não abri", "não rastreei"') &&
        P.PAPEL_DO_CONFERENTE('A', 'docs/.IA').includes('"fora-do-codigo"'),
      'o papel não traz a regra do tipo'
    )
  }
)

await verificar(
  '(37d) o tipo do "nao-da-para-conferir" é conferido pela plataforma: fora-do-codigo que cita código volta, banco sai da base e vira recado ao chat, ambiente só fica com a origem na linha; o que entrou sem conferência aparece no resumo e na saúde',
  async () => {
    // ---- 1. A função pura contra os 17 itens `fora-do-codigo` REAIS de 21/12 (passadas/ da Reforma Tributária). Os textos são os do JSON
    // (o trecho já vinha cortado em 100 caracteres e o porquê em 120 pelo próprio resumo). Linha: [hora, trecho, porquê, recusa esperada ou null].
    const REPOS = ['Ctrle', 'Core', 'CoreFront']
    const REAIS = [
      [
        '10:52 item 1',
        'o totalizador é "Valor Líquido Total (R$)"',
        'Esse rótulo não está em ROTULOS. Não procurei em outro arquivo.',
        /texto de tela/
      ],
      [
        '10:52 item 2',
        'O padrão é "Não se aplica", e nesse caso a tag não é informada na emissão',
        'Não verifiquei o padrão da tela nem a regra de não informar a tag na emissão.',
        /nao verifiquei/
      ],
      [
        '10:52 item 3',
        'IBS/CBS/IS entram só nas duplicatas e no pagamento, que são o total da nota com IBS, CBS e IS (`vNFT',
        'vNFTot existe em valorTotalItem.php (somando IS) e o comentário diz que o IS fica fora do vNF. Não abri o xmlCore, então',
        /identificador vNFT/
      ],
      [
        '10:52 item 4',
        'Com emissor CRT 3 em homologação, NF-e e NFC-e destacam IBS e CBS pela mesma regra ... no Ctrle nada',
        'É afirmação sobre a decisão do card. Não rastreei o código do Ctrle para ela.',
        /repositório Ctrle/
      ],
      [
        '10:52 item 3 (de novo)',
        'IBS/CBS/IS entram só nas duplicatas e no pagamento, que são o total da nota com IBS, CBS e IS (`vNFT',
        'A frase já existia na página e `vNFTot` aparece em xmlCore.php e outros arquivos. Esta rodada só acrescentou a citação d',
        /identificador vNFT/
      ],
      // Item 5: comportamento de fluxo, sem marca no trecho e sem confissão. Quem o denuncia é o próprio motivo, que cita o código que leu.
      [
        '11:54 item 5',
        'Movimento já calculado não recalcula ao reabrir: para ver a base nova, ele passa de novo por calcula',
        'É comportamento de fluxo, e a base fica gravada em objCamposAdicionais. Que a base nova só aparece depois de passar por ',
        /o motivo cita código \(objCamposAdicionais\)/
      ],
      // Item 6: o texto entre aspas existe no código (a busca é injetada, abaixo); sem a busca, o motivo que cita `dadosTemp` o denuncia.
      [
        '13:23 item 6',
        'se a empresa de destino ("Emitente NF Produtos" da pendência) está em homologação',
        'A identificação do rótulo da tela com o campo empresa vem da decisão do card. O código usa dadosTemp["empresa"] (fiscal.',
        /"Emitente NF Produtos" está no código/
      ],
      [
        '13:23 item 7',
        'O Core guarda o grupo inteiro do XML como JSON, sem migration',
        'É o contrato do Core, citado como decisão do card 22664. Não tem como ver esse armazenamento neste repositório.',
        /repositório Core/
      ],
      [
        '13:23 legítimo',
        'decisões de Rogério Rein, card 22664, 15/12/2026',
        'É autoria e data de decisão, e não há citação no pedido para comparar.',
        null
      ],
      [
        '15:36 item 8',
        'manutenção da venda (manuvenda, c=fm)',
        'A classe manuvenda existe e tem as abas. Não rastreei o parâmetro de rota c=fm. É detalhe menor.',
        /nao rastreei/
      ],
      // Item 9: afirmação geral de comportamento ("seguem funcionando"), sem marca, sem confissão e sem nome de código no motivo. A máquina
      // NÃO o pega: fica por conta do papel do conferente ("o que acontece ao gravar é afirmação de código") e da saúde, que o lista.
      [
        '16:09 item 9',
        'Os outros campos e o Gravar seguem funcionando',
        'Nenhum código bloqueia o Gravar nesse estado; só o :required dos chips é relaxado. A afirmação de comportamento geral nã',
        null
      ],
      [
        '16:37 legítimo',
        'decisão de Rogério Rein, card 22702, 21/12/2026: correção pedida por ele; registro da Arquiteta da a',
        'Diz quem decidiu e a origem. Não é afirmação sobre o código, e nenhuma decisão foi enviada para comparar com citação.',
        null
      ],
      [
        '16:37 legítimo (sintoma)',
        'o IBS/CBS do componente fica o da quantidade antiga até um 2º clique em Alterar Produtos',
        'É o sintoma observado pelo usuário e não dá para confirmar só lendo o código. A causa descrita tem respaldo no código.',
        null
      ],
      [
        '16:37 legítimo',
        'decisão de Rogério Rein, card 22702, 21/12/2026: correção pedida por ele',
        'Atribuição de autoria. Não há citação nem decisão listada para conferir.',
        null
      ],
      [
        '16:53 legítimo (escopo)',
        'operação fiscal não se aplica a serviço',
        'É uma decisão do time sobre o escopo. O código de operacaoFiscal não tem tratamento de serviço, o que é coerente com a f',
        // Consequência ACEITA: o conferente abriu o código para julgar, então tem como dizer "confere"; volta uma vez e o escritor cita onde.
        /o motivo cita código \(operacaoFiscal\)/
      ],
      // O outro "legítimo" que a máquina recusa: o trecho cita `ibsCbsCtrle` e `MovimentoFiscal`. Consequência ACEITA: volta ao escritor, que
      // prova citando o arquivo ou tira o nome de código da frase.
      [
        '18:57 legítimo (cita código)',
        'Ler o ibsCbsCtrle do MovimentoFiscal deixa a recusa zerada e barrada (card 22686)',
        'É a motivação e o histórico do defeito no card. O código atual lê do Movimento, como o comentário em Movimento.php:1162 ',
        /identificador ibsCbsCtrle/
      ],
      [
        '22:49 item 10',
        'porque na recusa o Core não recalcula o IS',
        'É a motivação. Só aparece no comentário do código (valorTotalItem.php:225-226), e eu não conferi no Core.',
        /repositório Core/
      ]
    ]
    assert(REAIS.length === 17, `${REAIS.length} linhas`)
    const noCodigo = (t) => t === 'Emitente NF Produtos'
    const achados = REAIS.map(([nome, trecho, porque, esperado]) => ({
      nome,
      esperado,
      motivo: P.marcaDeCodigoNoItem(
        { trecho, porque },
        { repositorios: REPOS, existeNoCodigo: noCodigo }
      )
    }))
    for (const x of achados) {
      const certo = x.esperado ? !!x.motivo && x.esperado.test(x.motivo) : x.motivo === null
      assert(certo, `${x.nome}: esperado ${x.esperado}, veio ${JSON.stringify(x.motivo)}`)
    }
    // Dos 10 duvidosos (11 linhas: o item 3 aparece duas vezes) a máquina pega 9 itens (10 linhas): só o 9 fica de fora, como dito acima.
    // As outras duas linhas recusadas são os legítimos em que o trecho ou o motivo cita código (16:53 e 18:57).
    assert(achados.filter((x) => x.esperado).length === 12, 'a máquina devia recusar 12 linhas')
    // Sem a busca no código (git grep indisponível) o item 6 ainda volta, pelo motivo que cita `dadosTemp`.
    assert(
      /o motivo cita código \(dadosTemp\)/.test(
        P.marcaDeCodigoNoItem(
          { trecho: REAIS[6][1], porque: REAIS[6][2] },
          { repositorios: REPOS }
        ) ?? ''
      ),
      'sem a busca, o item 6 devia voltar pelo motivo que cita código'
    )

    // ---- 2. As marcas, uma a uma (e o que NÃO é marca).
    const marca = (trecho, porque = '', o = {}) =>
      P.marcaDeCodigoNoItem({ trecho, porque }, { repositorios: ['Core'], ...o })
    for (const t of [
      'o arquivo valorTotalItem.php soma o IS',
      'Movimento::calcular grava a base',
      'o objeto->base é gravado',
      'chama calcular(x) antes de gravar',
      'a tabela nfe_item guarda o valor',
      'a variável $total é somada',
      'lê dados["empresa"] da sessão',
      "lê dados['empresa'] da sessão",
      'o campo `empresa` vem da sessão',
      'grava em ./app/Http/Controller',
      'fica em /var/www/app/Http',
      'o Core recusa'
    ])
      assert(marca(t) !== null, `devia recusar: ${t}`)
    for (const t of [
      'decisão de Ana, card 22664, 15/12/2026',
      'a coluna `12` e o `card 22664` são do pedido',
      'o IBS/CBS fica em branco (s)',
      'o prazo é de R$ 100 por página(s)',
      'ela disse "sim"',
      'o time quis "Total geral" no fim', // aspas sem palavra de tela e sem a busca: passa
      'o Corel não casa com o nome do repositório', // palavra inteira: "Corel" não é "Core"
      'vale para NF-e/NFC-e/CT-e e para entrada/saída/devolução', // barras de prosa não são caminho
      'cada item(ns) e cada decisão(ões) da lista', // plural entre parênteses não é chamada
      'o time do Core pediu a mudança (card 22686)', // gente, não o sistema
      'o Rogério escreveu "manter o campo por item" no card 22686' // palavra de tela só DENTRO das aspas
    ]) {
      const m = marca(t)
      assert(m === null, `devia passar: ${t} (${m})`)
    }
    assert(
      marca('o time quis "Total geral" no fim', '', { existeNoCodigo: () => true }) !== null,
      'aspas com texto no código'
    )
    assert(
      marca('o time quis “Total geral” no fim', '', { existeNoCodigo: () => true }) !== null,
      'aspas curvas'
    )
    assert(
      marca('o time quis “Total geral” no fim', '', {
        existeNoCodigo: () => {
          throw new Error('x')
        }
      }) === null,
      'a busca que lança não recusa'
    )
    assert(
      marca('o time quis "OK" no fim') === null && marca('a tela mostra "OK"') === null,
      'aspas com menos de 4 caracteres'
    )
    assert(marca('o botão "Gravar tudo" fica ativo') !== null, 'aspas com palavra de tela')
    assert(
      marca('o time decidiu', 'não tem como ver aqui') !== null &&
        marca('o time decidiu', 'Está em outro repositório') !== null,
      'confissão'
    )
    assert(
      marca('o time decidiu', 'é decisão do time, não de código') === null,
      'motivo sem confissão'
    )
    assert(P.marcaDeCodigoNoItem({}, {}) === null, 'item vazio')

    // ---- 3. A origem do ambiente e a linha do trecho.
    for (const t of [
      'SEFAZ rejeita (card 22686)',
      'visto no card #22686',
      'visto na task 22686',
      'rejeição 1010 (atividade 21/12)',
      'visto na atividade do dia 2026-12-21'
    ])
      assert(P.temOrigemEscrita(t), `devia ter origem: ${t}`)
    for (const t of [
      'SEFAZ rejeita',
      'card 12',
      'visto na atividade de ontem',
      'a data 21/12 sem a palavra',
      'cardápio 22686'
    ])
      assert(!P.temOrigemEscrita(t), `não devia ter origem: ${t}`)
    const pagina =
      '# T\n\nA SEFAZ **rejeita** os dois juntos com `1010` (card 22686).\nMedida do render: 76,61 mm.\n'
    assert(
      P.linhaDoTrecho(pagina, 'A SEFAZ rejeita os dois juntos com 1010').includes('card 22686'),
      'a linha do trecho'
    )
    assert(
      P.linhaDoTrecho(pagina, 'Medida do render: 76,61 mm').trim() ===
        'Medida do render: 76,61 mm.',
      'a linha do trecho (2)'
    )
    assert(P.linhaDoTrecho(pagina, 'texto que não está') === null, 'trecho ausente')

    // ---- 4. O recado ao chat: uma linha por item, até 6000 caracteres.
    const itens = Array.from({ length: 80 }, (_, i) => ({
      repositorio: 'Ctrle',
      arquivo: `p${i}.md`,
      trecho: `valor ${i} `.repeat(30),
      porque: 'visto no banco'
    }))
    const recado = P.textoDoRecadoDeBanco(itens)
    assert(
      recado.length <= 6000 &&
        recado.includes('SAÍRAM da documentação') &&
        recado.includes('memória do projeto') &&
        /e mais \d+ item/.test(recado),
      recado.slice(0, 300)
    )
    const pequeno = P.textoDoRecadoDeBanco(itens.slice(0, 2))
    assert(
      pequeno.split('\n').filter((l) => l.startsWith('- ')).length === 2 &&
        !pequeno.includes('e mais'),
      pequeno
    )

    // ---- 5. A busca de verdade (git grep, sem shell): acha no código, não acha na documentação, nunca lança.
    const raiz = mkdtempSync(join(tmpdir(), 'grep-'))
    try {
      mkdirSync(join(raiz, 'docs', '.IA'), { recursive: true })
      writeFileSync(join(raiz, 'tela.php'), "echo 'Valor Líquido Total';\n", 'utf8')
      writeFileSync(join(raiz, 'docs', '.IA', 'x.md'), 'só na documentação -xyz\n', 'utf8')
      g(raiz, ['init', '-q'])
      g(raiz, ['add', '-A'])
      g(raiz, ['commit', '-q', '-m', 'x'])
      const busca = P.criarExisteNoCodigo({
        caminhos: [join(raiz, 'nao-existe'), raiz],
        prefixoIA: 'docs/.IA'
      })
      assert(busca('Valor Líquido Total') === true, 'devia achar no código')
      assert(busca('só na documentação -xyz') === false, 'a documentação não conta')
      assert(
        busca('') === false && P.criarExisteNoCodigo({ caminhos: ['/nao/existe'] })('x') === false,
        'vazio ou pasta que não existe'
      )
    } finally {
      rmSync(raiz, { recursive: true, force: true })
    }

    // ---- 6. O fluxo na passada.
    const veredito = (extra) => ({
      resultado: bloco({
        afirmacoes: [
          {
            arquivo: 'docs/.IA/verdade/api.md',
            trecho: 'o frete soma o acréscimo',
            porque: 'motivo',
            ...extra
          }
        ],
        decisoes: [{ chave: 'c297-ana-1', fiel: true, porque: 'ok' }]
      }),
      custoUsd: 0.5
    })
    const rodar = async (conferente, { chat = false } = {}) => {
      const c = montarParaConciliar()
      try {
        pistaPara(c, 'A', ['c297-ana-1'])
        if (chat)
          mkdirSync(join(c.home, 'mikoshi-ponte', 'conversas', APELIDO), { recursive: true })
        const out = await rodarPendente(c, {
          decisoes: registroComDatas([dec(297)]),
          escritor: escritorDeDecisoes(),
          conferente,
          extra: { existeNoCodigo: () => false }
        })
        const entrada = join(c.home, 'mikoshi-ponte', 'conversas', APELIDO, 'entrada.jsonl')
        const saude = P.saudeDaDocumentacao(c.home, APELIDO, {
          agora: AGORA,
          lerRegistro: () => new Map()
        })
        return {
          ...out,
          entrada: existsSync(entrada) ? readFileSync(entrada, 'utf8') : null,
          saude,
          pastaDoChat: existsSync(join(c.home, 'mikoshi-ponte', 'conversas', APELIDO))
        }
      } finally {
        c.limpar()
      }
    }
    const naRodada2Confere = (extra) => {
      let n = 0
      return () =>
        ++n === 1
          ? veredito({ veredito: 'nao-da-para-conferir', ...extra })
          : veredito({ veredito: 'confere' })
    }
    const reprovaECorrige = (r, tipo, trechoDaCorrecao) => {
      assert(r.resumo.ok, JSON.stringify([r.resumo.falhas, r.resumo.avisos]))
      const x = r.resumo.reprovacoesDoConferente
      assert(
        x.length === 1 &&
          x[0].tipoRecusado === tipo &&
          x[0].situacao === 'corrigida' &&
          r.conferentes.length === 2,
        JSON.stringify([x, r.conferentes.length])
      )
      const correcao = r.escritores.find((q) => q.prompt.startsWith('# Correção'))
      assert(
        correcao && correcao.prompt.includes(trechoDaCorrecao),
        `a correção não traz: ${trechoDaCorrecao}`
      )
      assert(r.resumo.recusados[tipo] === 1, JSON.stringify(r.resumo.recusados))
      assert(
        r.resumo.repositorios.every((q) => !(q.naoDaParaConferir ?? []).length),
        'o recusado entrou na base'
      )
      return correcao.prompt
    }

    // (a) fora-do-codigo que cita código: reprova na 1, "confere" na 2, e a correção pede a prova.
    let r = await rodar(
      naRodada2Confere({
        tipo: 'fora-do-codigo',
        trecho: 'a rotina calcularFrete() soma o acréscimo',
        porque: 'é motivação'
      })
    )
    let prompt = reprovaECorrige(
      r,
      'fora-do-codigo',
      'foi dado como fora do código, mas cita código ('
    )
    assert(
      prompt.includes('Prove citando arquivo e linha') &&
        prompt.includes('não troque por "provavelmente"'),
      'a correção não pede a prova'
    )
    assert(
      r.resumo.semConferencia['fora-do-codigo'] === 0 && r.resumo.decisoes.documentada === 1,
      JSON.stringify([r.resumo.semConferencia, r.resumo.decisoes])
    )
    // (a2) "não abri" no motivo também reprova, mesmo com o trecho limpo.
    r = await rodar(
      naRodada2Confere({
        tipo: 'fora-do-codigo',
        trecho: 'o frete soma o acréscimo',
        porque: 'Não abri o Core'
      })
    )
    reprovaECorrige(r, 'fora-do-codigo', 'cita código (o motivo diz')

    // (b) fora-do-codigo legítimo entra, e aparece no resumo (por repositório e no total) com o tipo, e na saúde.
    r = await rodar(() =>
      veredito({
        veredito: 'nao-da-para-conferir',
        tipo: 'fora-do-codigo',
        trecho: 'decisão de Ana, card 297, 15/12/2026',
        porque: 'autoria'
      })
    )
    assert(
      r.resumo.ok &&
        r.conferentes.length === 1 &&
        !(r.resumo.reprovacoesDoConferente ?? []).length &&
        r.resumo.decisoes.documentada === 1,
      JSON.stringify([r.resumo.falhas, r.resumo.reprovacoesDoConferente])
    )
    const guardados = r.resumo.repositorios.flatMap((q) => q.naoDaParaConferir ?? [])
    assert(
      guardados.length === 1 &&
        guardados[0].startsWith('[fora-do-codigo] docs/.IA/verdade/api.md: decisão de Ana'),
      JSON.stringify(guardados)
    )
    assert(
      r.resumo.repositorios.find((q) => q.nome === 'A').semConferencia['fora-do-codigo'] === 1,
      'semConferencia por repositório'
    )
    assert(
      r.resumo.semConferencia['fora-do-codigo'] === 1 &&
        r.resumo.semConferencia.ambiente === 0 &&
        r.resumo.recusados['fora-do-codigo'] === 0 &&
        r.resumo.recusados.banco === 0 &&
        r.resumo.recusados.ambiente === 0,
      JSON.stringify([r.resumo.semConferencia, r.resumo.recusados])
    )
    assert(!r.resumo.recadoAoChat, 'sem dado de banco não há recado')
    // A saúde soma os últimos 7 dias: 1 passada, 1 item `fora-do-codigo`, com o arquivo do JSON da passada.
    let sc = r.saude.semConferencia
    assert(
      sc.passadas === 1 &&
        sc.porTipo['fora-do-codigo'] === 1 &&
        sc.porTipo.ambiente === 0 &&
        sc.bancoForaDaBase === 0 &&
        sc.itens.length === 1 &&
        sc.itens[0].tipo === 'fora-do-codigo' &&
        sc.itens[0].texto.includes('decisão de Ana') &&
        sc.itens[0].em === AGORA().toISOString() &&
        sc.itens[0].arquivo.endsWith('.json') &&
        sc.desde === '2026-12-14T12:00:00.000Z',
      JSON.stringify(sc)
    )
    // O que a saúde já devolvia continua lá.
    assert(
      r.saude.ultimaPassada &&
        r.saude.fila &&
        r.saude.precisaDePessoa &&
        'ultimaConciliacao' in r.saude,
      'a saúde perdeu campos'
    )

    // (c) banco: reprova, sai da base, vai para `dadosDeBanco`; o recado só chega ao chat que já existe.
    const banco = {
      tipo: 'banco',
      trecho: 'tempfiscal.numdocfiscal vem vazio (visto no teste04)',
      porque: 'depende do dado no banco do teste04'
    }
    r = await rodar(naRodada2Confere(banco), { chat: true })
    prompt = reprovaECorrige(
      r,
      'banco',
      'é dado visto no banco; dado de banco e massa de teste não entram em nenhuma das bases (padrão, tabela "onde vai cada coisa"). Tire a afirmação; a plataforma manda o recado.'
    )
    const db = r.resumo.repositorios.flatMap((q) => q.dadosDeBanco ?? [])
    assert(
      db.length === 1 &&
        db[0].arquivo === 'docs/.IA/verdade/api.md' &&
        db[0].trecho.startsWith('tempfiscal.numdocfiscal') &&
        db[0].porque,
      JSON.stringify(db)
    )
    assert(
      r.resumo.recadoAoChat.itens === 1 && r.resumo.recadoAoChat.enfileirado === true,
      JSON.stringify(r.resumo.recadoAoChat)
    )
    const linhas = r.entrada
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
    assert(
      linhas.length === 1 &&
        linhas[0].origem === 'acompanhamento' &&
        linhas[0].em &&
        linhas[0].texto.includes('tempfiscal.numdocfiscal') &&
        linhas[0].texto.includes('A: docs/.IA/verdade/api.md'),
      JSON.stringify(linhas)
    )
    assert(
      r.saude.semConferencia.bancoForaDaBase === 1 &&
        r.saude.semConferencia.porTipo['fora-do-codigo'] === 0,
      JSON.stringify(r.saude.semConferencia)
    )
    // Projeto sem chat lê o recado na saúde: o texto do que saiu fica nela.
    assert(
      r.saude.semConferencia.itensDeBanco.length === 1 &&
        r.saude.semConferencia.itensDeBanco[0].texto.includes(banco.trecho.slice(0, 20)),
      JSON.stringify(r.saude.semConferencia.itensDeBanco)
    )
    // O mesmo trecho nas duas rodadas (a 2ª também diz banco) não duplica o item nem a contagem.
    r = await rodar(() => veredito({ veredito: 'nao-da-para-conferir', ...banco }), { chat: true })
    assert(
      r.resumo.repositorios.flatMap((q) => q.dadosDeBanco ?? []).length === 1 &&
        r.resumo.recusados.banco === 1,
      JSON.stringify([r.resumo.recusados, r.resumo.repositorios.map((q) => q.dadosDeBanco)])
    )
    // Sem a pasta do chat nada é criado: o motivo diz isso e `entrada.jsonl` não existe.
    r = await rodar(naRodada2Confere(banco))
    assert(
      r.entrada === null &&
        r.pastaDoChat === false &&
        r.resumo.recadoAoChat.enfileirado === false &&
        /sem conversas\//.test(r.resumo.recadoAoChat.motivo) &&
        r.resumo.recadoAoChat.itens === 1,
      JSON.stringify(r.resumo.recadoAoChat)
    )

    // (d) ambiente sem origem na linha reprova; com a origem na linha da página entra.
    r = await rodar(
      naRodada2Confere({
        tipo: 'ambiente',
        trecho: 'a SEFAZ rejeita os dois juntos com 1010',
        porque: 'depende da SEFAZ'
      })
    )
    reprovaECorrige(
      r,
      'ambiente',
      'depende do ambiente e está sem origem. Regra do ambiente só fica na base com a origem na mesma linha: o que foi visto (o código da rejeição, a medida) e o card ou a atividade que viu. Escreva a origem ou tire a afirmação.'
    )
    r = await rodar(() =>
      veredito({
        veredito: 'nao-da-para-conferir',
        tipo: 'ambiente',
        trecho: 'Regra c297-ana-1 (decisão de Ana, card 297, 15/12/2026)',
        porque: 'depende da SEFAZ'
      })
    )
    assert(
      r.resumo.ok &&
        !(r.resumo.reprovacoesDoConferente ?? []).length &&
        r.resumo.semConferencia.ambiente === 1 &&
        r.resumo.recusados.ambiente === 0,
      JSON.stringify([r.resumo.semConferencia, r.resumo.recusados])
    )
    assert(r.saude.semConferencia.porTipo.ambiente === 1, JSON.stringify(r.saude.semConferencia))

    // ---- 7. A saúde é tolerante a JSON antigo (texto sem tipo) e só soma os últimos 7 dias.
    const c = montarParaConciliar()
    try {
      const pasta = join(c.doc, 'passadas')
      mkdirSync(pasta, { recursive: true })
      const gravar = (nome, repos) =>
        writeFileSync(
          join(pasta, `${nome}.json`),
          JSON.stringify({ inicio: nome, repositorios: repos }),
          'utf8'
        )
      gravar('2026-12-20T10:00:00.000Z', [
        {
          nome: 'A',
          naoDaParaConferir: [
            'texto antigo sem tipo',
            '[ambiente] a.md: x — y',
            '[banco] b.md: z — w'
          ]
        },
        { nome: 'B' }
      ])
      gravar('2026-12-01T10:00:00.000Z', [
        { nome: 'A', naoDaParaConferir: ['[fora-do-codigo] velho.md: x — y'] }
      ])
      writeFileSync(join(pasta, '2026-12-19T10:00:00.000Z.json'), '{ quebrado', 'utf8')
      const s = P.saudeDaDocumentacao(c.home, APELIDO, {
        agora: AGORA,
        lerRegistro: () => new Map()
      })
      assert(
        s.semConferencia.passadas === 1 &&
          s.semConferencia.porTipo.ambiente === 1 &&
          s.semConferencia.porTipo['fora-do-codigo'] === 0 &&
          s.semConferencia.itens.length === 3 &&
          s.semConferencia.itens[0].tipo === null &&
          s.semConferencia.itens[2].tipo === 'banco',
        JSON.stringify(s.semConferencia)
      )
    } finally {
      c.limpar()
    }

    // ---- 8. Os papéis e o padrão trazem as regras.
    const conf = P.PAPEL_DO_CONFERENTE('A', 'docs/.IA')
    assert(
      conf.includes('A plataforma também confere o tipo') &&
        conf.includes('rótulo de tela ou repositório do projeto') &&
        conf.includes('"não abri" ou "não rastreei"') &&
        conf.includes('clicar, gravar, reabrir ou emitir') &&
        conf.includes('"banco" faz o dado SAIR da base') &&
        conf.includes('"ambiente" só fica com a origem'),
      'o papel do conferente não traz as regras do tipo'
    )
    assert(
      P.PAPEL_DO_ESCRITOR('A', 'docs/.IA').includes(
        '17. Dado visto no banco de teste (valor de linha, cadastro, massa) não entra em nenhuma das bases'
      ),
      'o papel do escritor'
    )
    const padrao = readFileSync(join(process.cwd(), 'docs', 'PADRAO-IA.md'), 'utf8').replace(
      /\s+/g,
      ' '
    )
    assert(
      padrao.includes(
        'a plataforma confere o tipo: "fora do código" não vale para frase que cita código'
      ) &&
        padrao.includes('regra do ambiente só fica com a origem na linha') &&
        padrao.includes('o que entrou sem conferência, por tipo'),
      'o PADRAO-IA.md não traz as frases'
    )
  }
)

await verificar(
  '(38) os caminhos da regra: outro repositório (na mesma passada e na seguinte), card aberto, card concluído e estado desconhecido',
  async () => {
    // (a) outro-repositorio, ainda nesta passada: A manda para B, B (processado depois) recebe e documenta.
    let c = montarParaConciliar()
    try {
      const entradas = [dec(291)]
      const registro = registroComDatas(entradas)
      const vistos = []
      const { resumo, conferentes } = await rodarPendente(c, {
        decisoes: registro,
        escritor: escritorPorRepo(
          {
            A: [
              {
                chave: 'c291-ana-1',
                estado: 'outro-repositorio',
                destino: 'B',
                porque: 'o código está em B'
              }
            ],
            B: [
              {
                chave: 'c291-ana-1',
                estado: 'documentada',
                destino: 'docs/.IA/verdade/prazo.md (card 291)',
                porque: 'ok'
              }
            ]
          },
          {
            vistos,
            escreve: {
              B: (a) =>
                appendFileSync(
                  join(a.cwd, 'docs/.IA/verdade/prazo.md'),
                  'Regra (decisão de Ana, card 291, 15/12/2026).\n'
                )
            }
          }
        ),
        conferente: conferenteDeDecisoes()
      })
      assert(
        resumo.ok &&
          !resumo.precisaDePessoa.length &&
          !resumo.avisos.some((x) => /sem resposta/.test(x)),
        JSON.stringify([resumo.falhas, resumo.avisos, resumo.precisaDePessoa])
      )
      assert(
        vistos.some((v) => v.nome === 'B' && v.prompt.includes('chave `c291-ana-1`')),
        'B devia ter recebido a decisão na mesma passada'
      )
      assert(
        entradas[0].estado === 'documentada' && entradas[0].destino === 'B:verdade/prazo.md',
        JSON.stringify(entradas[0])
      )
      assert(
        conferentes.some(
          (x) =>
            x.prompt.includes(
              '## Decisões que o escritor diz estarem no código de OUTRO repositório'
            ) && /worktree `[^`]+codigo-B`/.test(x.prompt)
        ),
        'o conferente de A devia receber a worktree de B'
      )
    } finally {
      c.limpar()
    }
    // (a') outro-repositorio na passada SEGUINTE: B manda para A, que já foi tratado; a pista é gravada e A recebe na próxima.
    c = montarParaConciliar()
    try {
      pistaPara(c, 'B', ['c292-ana-1'])
      const entradas = [dec(292)]
      const registro = registroComDatas(entradas)
      const vistos = []
      const r1 = await rodarPendente(c, {
        decisoes: registro,
        escritor: escritorPorRepo(
          {
            B: [
              {
                chave: 'c292-ana-1',
                estado: 'outro-repositorio',
                destino: 'A',
                porque: 'está em A'
              }
            ]
          },
          { vistos }
        ),
        conferente: conferenteDeDecisoes()
      })
      assert(
        r1.resumo.ok &&
          !r1.resumo.precisaDePessoa.length &&
          entradas[0].estado === 'a-documentar' &&
          r1.resumo.reroteadas['c292-ana-1'] === 'A',
        JSON.stringify([r1.resumo.reroteadas, entradas[0].estado, r1.resumo.avisos])
      )
      assert(
        JSON.parse(readFileSync(join(c.doc, 'conciliacao.json'), 'utf8')).resultados['c292-ana-1']
          .repositorio === 'A',
        'a pista nova não foi gravada'
      )
      const vistos2 = []
      const r2 = await rodarPendente(c, {
        decisoes: registro,
        escritor: escritorPorRepo(
          {
            A: [
              {
                chave: 'c292-ana-1',
                estado: 'aguarda-implementacao',
                destino: 'card 292',
                porque: 'x'
              }
            ]
          },
          { vistos: vistos2 }
        ),
        conferente: conferenteDeDecisoes()
      })
      assert(
        vistos2.length === 1 && vistos2[0].nome === 'A' && r2.resumo.ok,
        `a segunda passada devia abrir só A: ${vistos2.map((v) => v.nome)}`
      )
    } finally {
      c.limpar()
    }
    // (b) card aberto: aguarda-implementacao, sem tocar a base e sem "precisa de pessoa".
    c = montarParaConciliar()
    try {
      retratoDoCard(c, 293, 'Frete', 'New')
      pistaPara(c, 'A', ['c293-ana-1'])
      const entradas = [dec(293)]
      const antes = readFileSync(join(c.repos[0].ia, 'verdade', 'frete.md'), 'utf8')
      const registro = registroComDatas(entradas)
      const { resumo } = await rodarPendente(c, {
        decisoes: registro,
        escritor: escritorPorRepo({
          A: [
            {
              chave: 'c293-ana-1',
              estado: 'aguarda-implementacao',
              destino: 'qualquer coisa',
              porque: 'card novo'
            }
          ]
        }),
        conferente: conferenteDeDecisoes()
      })
      assert(
        entradas[0].estado === 'aguarda-implementacao' && entradas[0].destino === 'card 293',
        JSON.stringify(entradas[0])
      )
      assert(
        !resumo.precisaDePessoa.length &&
          resumo.ok &&
          resumo.decisoes['aguarda-implementacao'] === 1 &&
          resumo.aguardandoImplementacao.total === 1 &&
          !resumo.aguardandoImplementacao.comCardConcluido.length,
        JSON.stringify([resumo.decisoes, resumo.aguardandoImplementacao])
      )
      assert(
        readFileSync(join(c.repos[0].ia, 'verdade', 'frete.md'), 'utf8') === antes,
        'a base mudou'
      )
      assert(!D_pendentes(registro).length, 'pendentes devia estar vazio')
    } finally {
      c.limpar()
    }
    // (c) card concluído: divergência, vai para pessoa com o que o código faz. (d) sem retrato: o pedido manda tratar como concluído.
    for (const [n, estado] of [
      [294, 'Done'],
      [295, null]
    ]) {
      c = montarParaConciliar()
      try {
        if (estado) retratoDoCard(c, n, 'Totais', estado)
        pistaPara(c, 'A', [`c${n}-ana-1`])
        const entradas = [dec(n)]
        const vistos = []
        const { resumo } = await rodarPendente(c, {
          decisoes: registroComDatas(entradas),
          escritor: escritorPorRepo(
            { A: [{ chave: `c${n}-ana-1`, estado: 'precisa-de-pessoa', porque: 'divergência' }] },
            {
              vistos,
              precisa: {
                A: [
                  `card ${n}: decisão (decisão de Ana, card ${n}, 15/12/2026) "Só vale acima de R$ 100"; o código cobra sempre (src/rota.ts); procurei "frete" em A e em B`
                ]
              }
            }
          ),
          conferente: conferenteDeDecisoes()
        })
        assert(
          vistos[0].prompt.includes(
            estado ? `estado ${estado} (concluído)` : '(sem retrato: trate como concluído)'
          ),
          vistos[0].prompt.slice(-900)
        )
        assert(
          entradas[0].estado === 'precisa-de-pessoa' &&
            resumo.precisaDePessoa.length === 1 &&
            /procurei/.test(resumo.precisaDePessoa[0]),
          JSON.stringify([entradas[0], resumo.precisaDePessoa])
        )
      } finally {
        c.limpar()
      }
    }
    // O conferente que não confirma: card concluído com "aguarda" e repositório sem o código vão para pessoa.
    c = montarParaConciliar()
    try {
      retratoDoCard(c, 296, 'Totais', 'Done')
      pistaPara(c, 'A', ['c296-ana-1', 'c297-ana-1'])
      const entradas = [dec(296), dec(297)]
      const { resumo } = await rodarPendente(c, {
        decisoes: registroComDatas(entradas),
        escritor: escritorPorRepo({
          A: [
            {
              chave: 'c296-ana-1',
              estado: 'aguarda-implementacao',
              destino: 'card 296',
              porque: 'x'
            },
            { chave: 'c297-ana-1', estado: 'outro-repositorio', destino: 'B', porque: 'x' }
          ]
        }),
        conferente: conferenteDeDecisoes(() => false)
      })
      assert(
        entradas.every((e) => e.estado === 'precisa-de-pessoa') &&
          resumo.precisaDePessoa.length === 2 &&
          resumo.precisaDePessoa.some((x) => /a espera da implementação de c296/.test(x)) &&
          resumo.precisaDePessoa.some((x) => /o código no outro repositório de c297/.test(x)),
        JSON.stringify([entradas.map((e) => e.estado), resumo.precisaDePessoa])
      )
      assert(!resumo.reroteadas, 'a decisão não confirmada não é reroteada')
    } finally {
      c.limpar()
    }
  }
)
function D_pendentes(registro) {
  return registro.pendentes()
}

await verificar(
  '(39) volta ao trabalho: a fila traz o card (a decisão que aguardava volta ao lote) e a vistoria traz as de card concluído',
  async () => {
    const c = montarParaConciliar()
    try {
      retratoDoCard(c, 298, 'Entregue', 'Done')
      retratoDoCard(c, 299, 'Aberto', 'Active')
      const aguarda = (n) => ({ ...dec(n), estado: 'aguarda-implementacao', destino: `card ${n}` })
      const registro = registroComDatas([aguarda(298), aguarda(299)])
      assert(registro.pendentes().length === 0, 'as que aguardam não são pendentes')
      // A fila traz o card 98: só as dele voltam.
      const vistos = []
      await varrer(c, {
        item: { slug: 'card-98', origem: 'card', card: '298', em: AGORA().toISOString() },
        decisoes: registro,
        escritor: escritorPorRepo({}, { vistos }),
        conferente: conferenteDeDecisoes()
      })
      assert(
        vistos.length > 0 &&
          vistos.every(
            (v) =>
              v.prompt.includes('chave `c298-ana-1`') && !v.prompt.includes('chave `c299-ana-1`')
          ),
        `volta ao lote: ${vistos.map((v) => v.prompt.includes('c298-ana-1'))}`
      )
      // A vistoria: só a de card concluído (298).
      const v2 = []
      await varrer(c, {
        decisoes: registro,
        escritor: (a) => {
          v2.push(a.prompt)
          return escritorDaVistoria()(a)
        },
        conferente: conferenteDaVistoria()
      })
      assert(
        v2.some((x) => x.includes('chave `c298-ana-1`')) &&
          !v2.some((x) => x.includes('chave `c299-ana-1`')),
        'a vistoria devia trazer só a do card concluído'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(40) a saúde conta as `aguarda-implementacao` e lista à parte as de card concluído',
  () => {
    const c = montarParaConciliar()
    try {
      retratoDoCard(c, 298, 'Entregue', 'Closed')
      retratoDoCard(c, 299, 'Aberto', 'In Progress')
      const registro = registroDe([
        { ...dec(298), estado: 'aguarda-implementacao' },
        { ...dec(299), estado: 'aguarda-implementacao' },
        dec(100)
      ])
      const s = P.saudeDaDocumentacao(c.home, APELIDO, {
        agora: AGORA,
        lerRegistro: registro.lerRegistro
      })
      const a = s.decisoes.aguardandoImplementacao
      assert(
        s.decisoes.porEstado['aguarda-implementacao'] === 2 &&
          a.total === 2 &&
          a.comCardConcluido.length === 1 &&
          a.comCardConcluido[0].card === '298' &&
          a.comCardConcluido[0].titulo === 'Entregue' &&
          a.comCardConcluido[0].estado === 'Closed',
        JSON.stringify(s.decisoes)
      )
      assert(
        P.aguardandoDoRegistro(c.home, APELIDO, {
          lerRegistro: () => {
            throw new Error('x')
          }
        }).total === 0,
        'nunca lança'
      )
      // O papel traz a regra e o JSON aceita os dois estados novos.
      const papel = P.PAPEL_DO_ESCRITOR('A', 'docs/.IA')
      assert(
        papel.includes('15. Antes de dizer que uma decisão NÃO está no código') &&
          papel.includes('`outro-repositorio`, com `destino` igual ao nome dele') &&
          papel.includes('`aguarda-implementacao`, com o card em `destino`') &&
          papel.includes('"aguarda-implementacao" | "outro-repositorio"'),
        'regra 15 no papel'
      )
      assert(
        P.PAPEL_DO_CONFERENTE('A', 'docs/.IA').includes('7. Decisões que AGUARDAM IMPLEMENTAÇÃO'),
        'regra do conferente'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  '(41) a vistoria de um repositório limpa as linhas dirigidas pendentes dele (confere todas as páginas) e deixa as dos outros; não leva a seção das dirigidas',
  async () => {
    const c = montar({
      repos: [
        { nome: 'A', paginas: 2, grande: false },
        { nome: 'B', paginas: 2, grande: false }
      ]
    })
    try {
      const pendente = (pagina) => ({
        pagina,
        texto: 'Linha antiga.',
        nome: 'mostrarIbsCbs',
        arquivo: 'src/x.php',
        tipo: 'identificador',
        deFora: true,
        desde: '2026-12-20T12:00:00.000Z'
      })
      const arquivo = join(c.doc, 'dirigidas-pendentes.json')
      writeFileSync(
        arquivo,
        JSON.stringify({
          A: [pendente('docs/.IA/verdade/p01.md')],
          B: [pendente('docs/.IA/verdade/p01.md')]
        }),
        'utf8'
      )
      assert(
        P.lerDirigidasPendentes(c.home, APELIDO, 'A').length === 1 &&
          P.lerDirigidasPendentes(c.home, APELIDO, 'Nao').length === 0,
        'leitura por repositório'
      )
      const { chamadas } = await varrer(c, { extra: { so: 'A' } })
      assert(
        chamadas.every((x) => !/Linhas que citam código que MUDOU/.test(x.prompt)),
        'a vistoria não leva a seção das dirigidas'
      )
      const depois = JSON.parse(readFileSync(arquivo, 'utf8'))
      assert(!depois.A && depois.B?.length === 1, JSON.stringify(depois))
    } finally {
      c.limpar()
    }
    // Leitura e gravação nunca lançam: arquivo torto é lista vazia.
    const d = montar({ repos: [{ nome: 'A', paginas: 1, grande: false }] })
    try {
      writeFileSync(join(d.doc, 'dirigidas-pendentes.json'), '{torto', 'utf8')
      assert(P.lerDirigidasPendentes(d.home, APELIDO, 'A').length === 0, 'arquivo torto')
      assert(
        P.saudeDaDocumentacao(d.home, APELIDO, { agora: AGORA }).dirigidas.pendentes === 0,
        'a saúde com o arquivo torto'
      )
    } finally {
      d.limpar()
    }
  }
)

console.log(falhou ? `\n${falhou} falha(s)` : '\nTodos os cenários passaram.')
process.exit(falhou ? 1 : 0)
