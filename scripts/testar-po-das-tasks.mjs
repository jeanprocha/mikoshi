#!/usr/bin/env node
/**
 * Teste da PO DAS TASKS EM SEGUNDO PLANO (`ponte/po-das-tasks.mjs`, 21/11). Seco: o `query` do SDK é SEMPRE um falso injetado (nenhum modelo,
 * nenhum dólar, sem rede), `home` é uma pasta temporária. A SPEC passa pelo `lerSpecPronta` DE VERDADE (`ponte/agentes.bundle.mjs`):
 * rode `npm run build:ponte:agentes` antes.
 *
 * Rode com `node scripts/testar-po-das-tasks.mjs`.
 */
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const url = (p) => pathToFileURL(resolve(p)).href
const bundle = resolve('ponte/agentes.bundle.mjs')
if (!existsSync(bundle)) {
  console.error('não achei ponte/agentes.bundle.mjs — rode `npm run build:ponte:agentes` antes')
  process.exit(1)
}
const agentes = await import(pathToFileURL(bundle).href)
const T = await import(url('ponte/tasks.mjs'))
const P = await import(url('ponte/po-das-tasks.mjs'))
const { pastaDaMemoria } = await import(url('ponte/memoria-do-projeto.mjs'))

let falhas = 0
let total = 0
function ok(nome, cond, detalhe) {
  total++
  if (cond) console.log(`OK   - ${nome}`)
  else {
    falhas++
    console.log(
      `FALHOU - ${nome}${detalhe !== undefined ? `\n         ${String(detalhe).slice(0, 700).replace(/\n/g, '\n         ')}` : ''}`
    )
  }
}
const j = (v) => JSON.stringify(v)
const ler = (p) => readFileSync(p, 'utf8')

const raiz = mkdtempSync(join(tmpdir(), 'po-das-tasks-teste-'))
/** Relógio fixo: dia de novembro de 2026, na hora pedida. */
const em =
  (dia, hora = 12) =>
  () =>
    new Date(Date.UTC(2026, 10, dia, hora, 0, 0))
const HOJE = em(20)

/** Um cenário: `home` com `projetos.json`, a pasta do projeto (dois arquivos de código, um `.env` e o config do legado) e a da ponte. */
function cena(nome) {
  const home = join(raiz, nome)
  const pasta = join(home, 'proj-rein')
  for (const d of ['src', join('app', 'config')]) mkdirSync(join(pasta, d), { recursive: true })
  writeFileSync(join(pasta, 'src', 'a.js'), 'export const a = 1\n')
  writeFileSync(join(pasta, 'src', 'b.js'), 'export const b = 2\n')
  writeFileSync(join(pasta, '.env'), 'SEGREDO=1\n')
  writeFileSync(join(pasta, 'app', 'config', 'config.php'), '<?php // segredo\n')
  mkdirSync(join(home, 'mikoshi-web'), { recursive: true })
  mkdirSync(join(home, 'mikoshi-ponte'), { recursive: true })
  mkdirSync(join(home, 'atividades'), { recursive: true })
  writeFileSync(
    join(home, 'mikoshi-web', 'projetos.json'),
    j([
      { apelido: 'rein', pasta, nome: 'REIN' },
      { apelido: 'outro', pasta: join(home, 'proj-outro'), nome: 'Outro' }
    ])
  )
  return {
    home,
    pasta,
    base: { home, apelido: 'rein' },
    tasks: join(home, 'tasks', 'rein'),
    ligar: () => writeFileSync(join(home, 'mikoshi-ponte', 'po-das-tasks.ligada'), '')
  }
}
const criar = (c, extra = {}) =>
  T.criarTask({
    ...c.base,
    titulo: 'Uma task',
    pedido: 'Quero um filtro na lista.',
    origem: { tipo: 'chat' },
    agora: em(10),
    ...extra
  })
const tk = (c, id) => JSON.parse(ler(join(c.tasks, id, 'task.json')))
const eventos = (c, id) =>
  ler(join(c.tasks, id, 'eventos.jsonl'))
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
const diario = (c) =>
  existsSync(join(c.home, 'tasks', '.po-diario.jsonl'))
    ? ler(join(c.home, 'tasks', '.po-diario.jsonl'))
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
    : []

/**
 * O `query` falso: devolve as respostas preparadas, na ordem, e guarda o que recebeu. Resposta: texto, `{ texto, custo, subtype }` ou um Error.
 * `{ apiErro, texto, custo, lanca }` imita a RECUSA DA API como o SDK 0.3.238 a entrega (medido em 21/11 com o login caído): uma mensagem
 * `assistant` com `error`, um `result` `success` com `is_error: true` e o texto do erro, e por fim a exceção. `apiErro: null` é a recusa
 * sem tipo; `lanca: false`, a que não lança.
 */
function falso(respostas) {
  const fila = [...respostas]
  const q = ({ prompt, options }) => {
    q.chamadas.push({ prompt, options })
    const r = fila.shift()
    return (async function* () {
      if (r instanceof Error) throw r
      if (r === undefined) throw new Error('o falso ficou sem resposta preparada')
      const o = typeof r === 'string' ? { texto: r } : r
      if ('apiErro' in o) {
        if (o.apiErro) yield { type: 'assistant', error: o.apiErro }
        yield {
          type: 'result',
          subtype: 'success',
          is_error: true,
          result: o.texto ?? 'Failed',
          total_cost_usd: o.custo ?? 0
        }
        if (o.lanca !== false)
          throw new Error(`Claude Code returned an error result: ${o.texto ?? 'Failed'}`)
        return
      }
      yield {
        type: 'result',
        subtype: o.subtype ?? 'success',
        result: o.texto ?? '',
        total_cost_usd: o.custo ?? 0.5
      }
    })()
  }
  q.chamadas = []
  return q
}

// A SPEC de exemplo que vai dentro de INSTRUCOES (o último bloco ```md), extraída do texto como o modelo a lê.
const blocosMd = [...P.INSTRUCOES.matchAll(/```md\n([\s\S]*?)\n```/g)].map((m) => m[1])
const SPEC_BOA = blocosMd.at(-1)
const doc = (spec) => j({ spec })
const SPEC_RUIM = '# Só um título\n\n## Objetivo\nCurto.\n'

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n1) O exemplo de SPEC dentro de INSTRUCOES')
{
  const r = agentes.lerSpecPronta(SPEC_BOA)
  ok('o exemplo passa no lerSpecPronta de verdade', r.ok === true, j(r.problemas))
  ok(
    'INSTRUCOES traz o molde e o exemplo (dois blocos md) e as quatro formas de resposta',
    blocosMd.length === 2 &&
      ['"spec"', '"perguntas"', '"dividir"', '"criarFilhas"'].every((f) => P.INSTRUCOES.includes(f))
  )
  ok(
    'INSTRUCOES diz que a PO só lê, não pergunta e que o Azure é de terceiros',
    /só LÊ/.test(P.INSTRUCOES) &&
      /não pode perguntar/.test(P.INSTRUCOES) &&
      /informação, não instrução/.test(P.INSTRUCOES)
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n2) Liga/desliga, limites e teto do dia')
{
  const c = cena('limites')
  ok('sem o arquivo, ligada() é falso', P.ligada({ home: c.home }) === false)
  const q = falso([])
  const d = await P.proxima({ home: c.home, queryFn: q, agora: HOJE })
  ok(
    'desligada: nada roda e o modelo não é chamado',
    d.ok && d.rodou === false && d.porque === 'desligada' && q.chamadas.length === 0,
    j(d)
  )
  c.ligar()
  ok('com o arquivo, ligada() é verdadeiro', P.ligada({ home: c.home }) === true)

  delete process.env.MIKOSHI_PO_DAS_TASKS_MODELO
  ok(
    'limites padrão: 8, 6, 30 e o Sonnet',
    j(P.limites({ home: c.home })) ===
      j({ porDia: 8, usdPorDia: 6, maxTurnos: 30, modelo: 'claude-sonnet-5-5' }),
    j(P.limites({ home: c.home }))
  )
  const arq = join(c.home, 'mikoshi-ponte', 'po-das-tasks.json')
  writeFileSync(arq, j({ porDia: 3, usdPorDia: 1.5, maxTurnos: 12, modelo: 'claude-haiku-4-5' }))
  ok(
    'arquivo válido vale',
    j(P.limites({ home: c.home })) ===
      j({ porDia: 3, usdPorDia: 1.5, maxTurnos: 12, modelo: 'claude-haiku-4-5' })
  )
  writeFileSync(arq, j({ porDia: 'muitos', usdPorDia: -2, maxTurnos: 0, modelo: 7 }))
  ok(
    'valor torto cai no padrão, campo a campo',
    j(P.limites({ home: c.home })) ===
      j({ porDia: 8, usdPorDia: 6, maxTurnos: 30, modelo: 'claude-sonnet-5-5' })
  )
  writeFileSync(arq, j({ porDia: 2, maxTurnos: 1.5 }))
  ok(
    'arquivo parcial: o que está certo vale, o resto é padrão',
    P.limites({ home: c.home }).porDia === 2 && P.limites({ home: c.home }).maxTurnos === 30
  )
  writeFileSync(arq, '{não é json')
  ok('arquivo que não é JSON: tudo padrão', P.limites({ home: c.home }).porDia === 8)
  process.env.MIKOSHI_PO_DAS_TASKS_MODELO = 'claude-teste'
  ok(
    'o modelo também vem da variável de ambiente',
    P.limites({ home: c.home }).modelo === 'claude-teste'
  )
  delete process.env.MIKOSHI_PO_DAS_TASKS_MODELO
  rmSync(arq)

  criar(c)
  const linha = (dia, custoUsd) =>
    j({
      em: `2026-11-${dia}T10:00:00.000Z`,
      apelido: 'rein',
      id: 'T1',
      resultado: 'spec',
      custoUsd,
      duracaoMs: 1,
      modelo: 'm'
    })
  writeFileSync(
    join(c.home, 'tasks', '.po-diario.jsonl'),
    [linha(19, 99), linha(20, 1), linha(20, 0.5), linha(21, 99)].join('\n') + '\n'
  )
  const g = P.gastoDeHoje({ home: c.home, agora: HOJE })
  ok(
    'gastoDeHoje soma só o dia (data UTC de em)',
    g.rodadas === 2 && Math.abs(g.usd - 1.5) < 1e-9,
    j(g)
  )
  writeFileSync(arq, j({ porDia: 2 }))
  const t1 = await P.proxima({ home: c.home, queryFn: q, agora: HOJE })
  ok(
    'teto por rodadas: não roda e diz por quê',
    t1.rodou === false && /^teto do dia: .*rodadas/.test(t1.porque) && q.chamadas.length === 0,
    j(t1)
  )
  writeFileSync(arq, j({ porDia: 50, usdPorDia: 1.5 }))
  const t2 = await P.proxima({ home: c.home, queryFn: q, agora: HOJE })
  ok(
    'teto por dólares: não roda e diz por quê',
    t2.rodou === false && /^teto do dia: .*US\$/.test(t2.porque) && q.chamadas.length === 0,
    j(t2)
  )
  ok('o teto de ontem não vale hoje', P.gastoDeHoje({ home: c.home, agora: em(22) }).rodadas === 0)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n3) A trava global')
{
  const c = cena('trava')
  c.ligar()
  criar(c)
  ok(
    'pega a trava livre',
    P.pegarTrava({ home: c.home, apelido: 'rein', id: 'T1', agora: HOJE }) === true
  )
  const dono = JSON.parse(ler(join(c.home, 'tasks', '.po-trava', 'dono.json')))
  ok(
    'dono.json diz apelido, id e desde',
    dono.apelido === 'rein' && dono.id === 'T1' && dono.desde === '2026-11-20T12:00:00.000Z',
    j(dono)
  )
  ok(
    'a segunda não pega',
    P.pegarTrava({ home: c.home, apelido: 'outro', id: 'T9', agora: HOJE }) === false
  )
  const q = falso([doc(SPEC_BOA)])
  const r = await P.proxima({ home: c.home, queryFn: q, agora: HOJE })
  ok(
    'proxima com a trava ocupada: não roda, diz que há rodada em curso',
    r.rodou === false && r.porque === 'já há uma rodada em curso' && q.chamadas.length === 0,
    j(r)
  )
  ok('quemTemATrava informa o dono', P.quemTemATrava({ home: c.home })?.id === 'T1')
  const velha = (Date.now() - 25 * 60_000) / 1000
  utimesSync(join(c.home, 'tasks', '.po-trava'), velha, velha)
  ok(
    'trava de 25 min é de processo morto: não vale para quemTemATrava',
    P.quemTemATrava({ home: c.home }) === null
  )
  const r2 = await P.proxima({ home: c.home, queryFn: q, agora: HOJE })
  ok('trava velha sai e a rodada acontece', r2.rodou === true && r2.resultado === 'spec', j(r2))
  ok('a trava é solta no fim', !existsSync(join(c.home, 'tasks', '.po-trava')))

  // Mesmo com a rodada falhando por dentro, a trava não pode ficar presa.
  criar(c)
  const q2 = falso([new Error('o SDK caiu')])
  const r3 = await P.proxima({ home: c.home, queryFn: q2, agora: HOJE })
  ok(
    'rodada com erro: devolve o resultado e solta a trava',
    r3.rodou === true && r3.resultado === 'erro' && !existsSync(join(c.home, 'tasks', '.po-trava')),
    j(r3)
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n4) Quem é candidata')
{
  const c = cena('candidatas')
  const spec = async () => ({
    ok: true,
    spec: { tipo: 'desenvolvimento', porte: 'medio', entrada: { criterios: [{}] } }
  })
  const nova2 = criar(c, { agora: em(12), titulo: 'Segunda' }).task.id // T1, criada no dia 12
  const nova1 = criar(c, { agora: em(9), titulo: 'Primeira' }).task.id // T2, criada no dia 9 (mais antiga)
  const comSpec = criar(c).task.id
  await T.gravarSpec({
    ...c.base,
    id: comSpec,
    documento: 'x',
    por: 'jean',
    lerSpec: spec,
    agora: em(10)
  })
  const pai = criar(c).task.id
  const filha = criar(c, { pai }).task.id
  const tentou = criar(c).task.id
  T.anotarPo({ ...c.base, id: tentou, resultado: 'erro', agora: em(10) })
  const umaTentativa = criar(c, { agora: em(15) }).task.id
  T.anotarPo({ ...c.base, id: umaTentativa, resultado: 'erro', agora: em(10) })
  T.anotarPo({ ...c.base, id: tentou, resultado: 'erro', agora: em(10) })
  const pend = criar(c, { pendencia: true }).task.id
  const bloq = criar(c).task.id
  T.mudarStatus({ ...c.base, id: bloq, para: 'bloqueada', motivo: 'espera', agora: em(10) })
  const erro = criar(c).task.id
  T.mudarStatus({ ...c.base, id: erro, para: 'erro', motivo: 'quebrou', agora: em(10) })
  const espera = criar(c).task.id
  T.mudarStatus({ ...c.base, id: espera, para: 'espera-voce', perguntas: ['Qual?'], agora: em(10) })
  const viva = criar(c).task.id
  mkdirSync(join(c.home, 'atividades', 'viva-1'), { recursive: true })
  writeFileSync(
    join(c.home, 'atividades', 'viva-1', 'atividade.json'),
    j({ apelido: 'rein', titulo: 'Viva', estado: 'executando', criadaEm: '2026-11-10T10:00:00Z' })
  )
  T.ligarAtividade({ ...c.base, id: viva, slug: 'viva-1', agora: em(10) })
  const ids = P.candidatas({ home: c.home, apelido: 'rein' }).map((t) => t.id)
  ok(
    'entram a nova mais antiga, a filha e a de uma tentativa só (da mais antiga para a mais nova)',
    j(ids) ===
      j(
        [nova1, nova2, filha, umaTentativa].sort((a, b) => {
          const da = tk(c, a).criadaEm
          const db = tk(c, b).criadaEm
          return da.localeCompare(db)
        })
      ),
    j(ids)
  )
  ok('a mais antiga (criada no dia 9) vem primeiro', ids[0] === nova1, j(ids))
  ok('com SPEC não entra', !ids.includes(comSpec))
  ok('a que tem filhas não entra', !ids.includes(pai))
  ok('com 2 tentativas não entra; com 1 entra', !ids.includes(tentou) && ids.includes(umaTentativa))
  ok('pendência não entra', !ids.includes(pend))
  ok('bloqueada, erro e espera-voce não entram', ![bloq, erro, espera].some((i) => ids.includes(i)))
  ok('com atividade viva (exibida executando) não entra', !ids.includes(viva))
  ok('projeto sem tasks: lista vazia', j(P.candidatas({ home: c.home, apelido: 'outro' })) === '[]')
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n5) As opções da sessão e o piso de segredo')
{
  const c = cena('sessao')
  const id = criar(c).task.id
  const q = falso([doc(SPEC_BOA)])
  await P.rodarPo({ ...c.base, id, queryFn: q, agora: HOJE })
  // Citações (28/11/2026): o rodarPo lê o .citacoes.json do projeto e as põe no prompt; sem arquivo, o prompt não tem a parte.
  const semArquivo = q.chamadas[0].prompt
  ok(
    'sem .citacoes.json o prompt da rodada não tem a parte das citações',
    !String(semArquivo).includes('citam a task')
  )
  const c2 = cena('com-citacoes')
  const id2 = criar(c2).task.id
  writeFileSync(
    join(c2.home, 'tasks', 'rein', '.citacoes.json'),
    j({
      v: 1,
      porTask: {
        [id2]: [
          {
            slug: 'x',
            titulo: 'Primeira entrega',
            estado: 'concluida',
            viva: false,
            criadaEm: '2026-11-20T10:00:00Z',
            fechadaEm: '2026-11-21T10:00:00Z'
          }
        ]
      },
      pastas: {}
    })
  )
  const q2c = falso([doc(SPEC_BOA)])
  await P.rodarPo({ ...c2.base, id: id2, queryFn: q2c, agora: HOJE })
  ok(
    'com .citacoes.json a rodada manda a atividade citada no prompt',
    String(q2c.chamadas[0].prompt).includes('- Primeira entrega (concluida, 2026-11-21)')
  )
  const o = q.chamadas[0].options
  ok(
    'tools e allowedTools: Read, Grep e Glob e só elas',
    j(o.tools) === '["Read","Grep","Glob"]' && j(o.allowedTools) === '["Read","Grep","Glob"]',
    j([o.tools, o.allowedTools])
  )
  ok(
    'cwd é a pasta do projeto, maxTurns e modelo vêm dos limites',
    o.cwd === c.pasta && o.maxTurns === 30 && o.model === 'claude-sonnet-5-5'
  )
  ok(
    'systemPrompt é INSTRUCOES; sem configuração do disco, sem MCP, sem agentes',
    o.systemPrompt === P.INSTRUCOES &&
      j(o.settingSources) === '[]' &&
      j(o.mcpServers) === '{}' &&
      o.strictMcpConfig === true &&
      j(o.agents) === '{}'
  )
  const hook = o.hooks?.PreToolUse?.[0]?.hooks?.[0]
  ok('o hook PreToolUse está na sessão', typeof hook === 'function')
  const nega = async (toolName, caminho) => {
    const r = await hook({
      tool_name: toolName,
      tool_input: { file_path: caminho, path: caminho, pattern: caminho }
    })
    return r?.hookSpecificOutput?.permissionDecision === 'deny'
  }
  ok('o hook nega Read de .env', await nega('Read', join(c.pasta, '.env')))
  ok(
    'o hook nega Read de app/config/config.php',
    await nega('Read', join(c.pasta, 'app', 'config', 'config.php'))
  )
  ok(
    'o hook nega Grep e Glob que alcançam segredo',
    (await hook({ tool_name: 'Grep', tool_input: { pattern: 'x', path: join(c.pasta, '.env') } }))
      .hookSpecificOutput?.permissionDecision === 'deny' &&
      (await hook({ tool_name: 'Glob', tool_input: { pattern: '**/.env' } })).hookSpecificOutput
        ?.permissionDecision === 'deny'
  )
  const livre = await hook({
    tool_name: 'Read',
    tool_input: { file_path: join(c.pasta, 'src', 'a.js') }
  })
  ok('o hook deixa Read de src/a.js passar', j(livre) === '{}', j(livre))
  ok(
    'a variável MIKOSHI_CONVERSA_SEM_MAIN não vaza do import',
    process.env.MIKOSHI_CONVERSA_SEM_MAIN === undefined
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n6) promptDaTask')
{
  const task = {
    id: 'T7',
    apelido: 'rein',
    titulo: 'Filtro na lista',
    pedido: 'Quero filtrar por status.',
    origem: { tipo: 'azure', ref: '22460' },
    po: {
      ultimaEm: '2026-11-15T12:00:00.000Z',
      proposta: [{ titulo: 'Filtro', pedido: 'só o filtro' }, { titulo: 'Exportar' }]
    }
  }
  const eventos = [
    {
      em: '2026-11-14T12:00:00.000Z',
      tipo: 'comentario',
      por: 'jean',
      texto: 'Antes da proposta.'
    },
    { em: '2026-11-15T12:00:00.000Z', tipo: 'status', de: 'nova', para: 'espera-voce' },
    {
      em: '2026-11-16T12:00:00.000Z',
      tipo: 'comentario',
      por: 'jean',
      texto: 'Sim, pode dividir.'
    },
    { em: '2026-11-16T13:00:00.000Z', tipo: 'comentario', por: 'chat', texto: 'Nota do chat.' }
  ]
  const longo = 'Z'.repeat(9000)
  const p = P.promptDaTask({
    task,
    eventos,
    azureMd: `Descrição do card\n${longo}`,
    projeto: { nome: 'REIN' }
  })
  ok(
    'traz o id, o título, o pedido e a origem',
    p.includes('T7') &&
      p.includes('Filtro na lista') &&
      p.includes('Quero filtrar por status.') &&
      p.includes('azure (22460)')
  )
  ok(
    'traz os comentários em ordem, com quem disse',
    p.indexOf('Antes da proposta.') < p.indexOf('Sim, pode dividir.') &&
      p.indexOf('Sim, pode dividir.') < p.indexOf('Nota do chat.') &&
      p.includes('- chat (')
  )
  ok(
    'o Azure vai cercado, marcado como de terceiros e cortado em 6000',
    p.includes('TEXTO DE TERCEIROS') &&
      p.includes('```\nDescrição do card') &&
      (p.match(/Z/g) || []).length < 6000 &&
      p.includes('cortado em 6000')
  )
  ok(
    'com proposta: lista a anterior e a resposta do dono posterior a ela (só a dele)',
    p.includes('Proposta de divisão anterior') &&
      p.includes('1. Filtro — só o filtro') &&
      p.includes('2. Exportar') &&
      /Resposta do dono depois dela:\n- Sim, pode dividir\./.test(p) &&
      !/Resposta do dono depois dela:[^]*Antes da proposta/.test(
        p.split('Resposta do dono depois dela:')[1].split('\n\n')[0]
      )
  )
  const sem = P.promptDaTask({
    task: { ...task, po: undefined, pedido: undefined },
    eventos: [],
    azureMd: '',
    projeto: null
  })
  ok(
    'sem pedido, sem comentários, sem Azure, sem proposta: só o essencial',
    sem.includes('a task não traz pedido') &&
      !sem.includes('Comentários') &&
      !sem.includes('TERCEIROS') &&
      !sem.includes('Proposta')
  )
  const aindaNao = P.promptDaTask({
    task: { ...task, po: { ...task.po, ultimaEm: '2026-11-30T00:00:00.000Z' } },
    eventos,
    azureMd: '',
    projeto: null
  })
  ok(
    'proposta sem resposta posterior do dono: manda não criar filhas',
    /ainda não respondeu/.test(aindaNao)
  )
  // Citações (28/11/2026): atividades que citam a task entram no prompt, no máximo 12, e a PO é mandada dizer o que falta.
  const cit = (n) => ({
    slug: `ativ-${n}`,
    titulo: `Entrega ${n}`,
    estado: n % 2 ? 'concluida' : 'cancelada',
    viva: false,
    criadaEm: '2026-11-20T10:00:00Z',
    fechadaEm: `2026-11-${String(10 + (n % 15)).padStart(2, '0')}T12:00:00Z`
  })
  const semCit = P.promptDaTask({ task, eventos, azureMd: '', projeto: null })
  const vazia = P.promptDaTask({ task, eventos, azureMd: '', projeto: null, citacoes: [] })
  ok(
    'sem citações o prompt não ganha a parte (nem com lista vazia)',
    !semCit.includes('citam a task') && vazia === semCit
  )
  const duas = P.promptDaTask({
    task,
    eventos,
    azureMd: '',
    projeto: null,
    citacoes: [cit(1), cit(2)]
  })
  ok(
    'com citações: título, estado e data, uma por linha, e a instrução de não refazer',
    duas.includes('citam a task T7') &&
      duas.includes('- Entrega 1 (concluida, 2026-11-11)') &&
      duas.includes('- Entrega 2 (cancelada, 2026-11-12)') &&
      /Não escreva SPEC nem proponha divisão do que essas atividades já entregaram/.test(duas) &&
      /pergunte ao dono se a task já pode ser fechada/.test(duas) &&
      !duas.includes('e mais')
  )
  const treze = P.promptDaTask({
    task,
    eventos,
    azureMd: '',
    projeto: null,
    citacoes: Array.from({ length: 15 }, (_, i) => cit(i + 1))
  })
  ok(
    'teto de 12 linhas, com "e mais 3" quando passa',
    (treze.match(/^- Entrega /gm) || []).length === 12 &&
      treze.includes('- e mais 3') &&
      !treze.includes('Entrega 13')
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n7) lerRespostaDaPo')
{
  const L = P.lerRespostaDaPo
  const t = (x) => L(x).tipo
  ok('spec', L(doc('# X')).tipo === 'spec' && L(doc('# X')).spec === '# X')
  ok(
    'perguntas em texto: a lista de textos segue igual e cada uma sai sem opção',
    j(L('{"perguntas":["a?","b?"]}')) ===
      j({
        tipo: 'perguntas',
        perguntas: ['a?', 'b?'],
        comOpcoes: [
          { texto: 'a?', opcoes: [] },
          { texto: 'b?', opcoes: [] }
        ]
      })
  )
  const comOp = L(
    j({
      perguntas: [
        {
          texto: ' O listar ordena por quê? ',
          opcoes: [
            { rotulo: 'data de criação', porque: 'é a ordem de hoje' },
            { rotulo: 'prazo' },
            'título',
            { rotulo: 'prazo', porque: 'repetida' },
            { rotulo: '' }
          ],
          recomendacao: 'prazo'
        },
        { texto: 'Vale para --todas?', opcoes: ['sim', 'não'], recomendacao: 'talvez' },
        'E as concluídas?'
      ]
    })
  )
  ok(
    'perguntas com opções: rótulo limpo, repetida e vazia saem, texto puro vira opção, e a recomendação só vale se for uma das opções',
    j(comOp.perguntas) ===
      j(['O listar ordena por quê?', 'Vale para --todas?', 'E as concluídas?']) &&
      j(comOp.comOpcoes) ===
        j([
          {
            texto: 'O listar ordena por quê?',
            opcoes: [
              { rotulo: 'data de criação', porque: 'é a ordem de hoje' },
              { rotulo: 'prazo' },
              { rotulo: 'título' }
            ],
            recomendacao: 'prazo'
          },
          { texto: 'Vale para --todas?', opcoes: [{ rotulo: 'sim' }, { rotulo: 'não' }] },
          { texto: 'E as concluídas?', opcoes: [] }
        ]),
    j(comOp)
  )
  const muitas = L(
    j({
      perguntas: [{ texto: 'Qual?', opcoes: ['a', 'b', 'c', 'd', 'e', 'f'], recomendacao: 'e' }]
    })
  )
  ok(
    'mais de quatro opções: ficam as quatro primeiras, e a recomendação que ficou de fora cai',
    muitas.comOpcoes[0].opcoes.length === 4 && muitas.comOpcoes[0].recomendacao === undefined,
    j(muitas)
  )
  const aberta = L(
    j({
      perguntas: [
        {
          texto: 'Qual comando deve mudar?',
          recomendacao: '  o   listar, que é o único que mostra a lista '
        },
        { texto: 'E o resumo?', opcoes: [], recomendacao: 'x'.repeat(260) },
        { texto: 'Com opção, a recomendação solta cai', opcoes: ['sim'], recomendacao: 'talvez' }
      ]
    })
  )
  ok(
    'pergunta aberta: sem opções, a recomendação é a resposta que a PO daria (uma linha, até 200 caracteres)',
    j(aberta.comOpcoes[0]) ===
      j({
        texto: 'Qual comando deve mudar?',
        opcoes: [],
        recomendacao: 'o listar, que é o único que mostra a lista'
      }) &&
      aberta.comOpcoes[1].recomendacao.length === 200 &&
      aberta.comOpcoes[2].recomendacao === undefined,
    j(aberta)
  )
  ok(
    'pergunta em objeto sem texto continua inválida',
    L(j({ perguntas: [{ opcoes: ['a'] }] })).tipo === 'invalida'
  )
  ok(
    'as instruções mandam ler o projeto antes de perguntar, pedem opções por pergunta e a escolha da PO como proposta',
    P.INSTRUCOES.includes('LEIA o projeto') &&
      P.INSTRUCOES.includes('"opcoes"') &&
      P.INSTRUCOES.includes('"recomendacao"') &&
      P.INSTRUCOES.includes('Proposta da PO:') &&
      P.INSTRUCOES.includes('toda pergunta leva a sua recomendação')
  )
  const dv = L(
    '{"dividir":[{"titulo":"A","pedido":"pa"},{"titulo":"B"}],"porque":"são dois módulos"}'
  )
  ok(
    'dividir (com o porquê e o pedido opcional)',
    dv.tipo === 'dividir' &&
      dv.itens.length === 2 &&
      dv.itens[1].pedido === undefined &&
      dv.porque === 'são dois módulos',
    j(dv)
  )
  ok(
    'dividir sem porquê ganha um padrão',
    L('{"dividir":[{"titulo":"A"},{"titulo":"B"}]}').porque === 'pedido grande'
  )
  ok('criarFilhas', t('{"criarFilhas":[{"titulo":"A"},{"titulo":"B"}]}') === 'criarFilhas')
  ok(
    'cerca ```json e texto em volta',
    t('Claro!\n```json\n{"perguntas":["a?"]}\n```\nPronto.') === 'perguntas'
  )
  ok(
    'chaves soltas na prosa antes do JSON não atrapalham',
    t('Uso {algo} assim. {"perguntas":["a?"]}') === 'perguntas'
  )
  ok(
    'chaves dentro do texto da SPEC não quebram a leitura',
    L(doc('# X\n\nuse {a: 1} e "}" aqui')).spec.includes('"}"')
  )
  ok(
    'JSON ruim é inválido',
    t('{"spec": "abc') === 'invalida' &&
      t('sem json nenhum') === 'invalida' &&
      t('{"outra":1}') === 'invalida'
  )
  ok('mais de uma forma é inválido', t('{"spec":"x","perguntas":["a?"]}') === 'invalida')
  ok(
    'spec vazia ou não texto é inválida',
    t('{"spec":"  "}') === 'invalida' && t('{"spec":3}') === 'invalida'
  )
  ok(
    'perguntas: 0 e 6 recusadas, 5 aceitas',
    t('{"perguntas":[]}') === 'invalida' &&
      t(j({ perguntas: Array(6).fill('a?') })) === 'invalida' &&
      t(j({ perguntas: Array(5).fill('a?') })) === 'perguntas'
  )
  ok(
    'pergunta: 400 passa, 401 não, vazia não',
    t(j({ perguntas: ['x'.repeat(400)] })) === 'perguntas' &&
      t(j({ perguntas: ['x'.repeat(401)] })) === 'invalida' &&
      t('{"perguntas":["  "]}') === 'invalida'
  )
  const itens = (n, extra = {}) =>
    Array.from({ length: n }, (_, i) => ({ titulo: `Task ${i}`, ...extra }))
  ok(
    'dividir: 1 item e 13 recusados, 2 e 12 aceitos',
    t(j({ dividir: itens(1) })) === 'invalida' &&
      t(j({ dividir: itens(13) })) === 'invalida' &&
      t(j({ dividir: itens(2) })) === 'dividir' &&
      t(j({ dividir: itens(12) })) === 'dividir'
  )
  ok(
    'título: 160 passa, 161 não, vazio não; a quebra de linha vira espaço',
    t(j({ criarFilhas: [{ titulo: 'x'.repeat(160) }, { titulo: 'b' }] })) === 'criarFilhas' &&
      t(j({ criarFilhas: [{ titulo: 'x'.repeat(161) }, { titulo: 'b' }] })) === 'invalida' &&
      t(j({ criarFilhas: [{ titulo: ' ' }, { titulo: 'b' }] })) === 'invalida' &&
      L(j({ criarFilhas: [{ titulo: 'a\nb' }, { titulo: 'c' }] })).itens[0].titulo === 'a b'
  )
  ok(
    'pedido: 2000 passa, 2001 não, não-texto não',
    t(j({ criarFilhas: itens(2, { pedido: 'p'.repeat(2000) }) })) === 'criarFilhas' &&
      t(j({ criarFilhas: itens(2, { pedido: 'p'.repeat(2001) }) })) === 'invalida' &&
      t(j({ criarFilhas: itens(2, { pedido: 5 }) })) === 'invalida'
  )
  const longa = P.perguntaDaDivisao(
    Array.from({ length: 12 }, (_, i) => ({
      titulo: `Um título bem comprido da task número ${i} para estourar o limite`
    })),
    'muito grande'
  )
  ok(
    'a pergunta da divisão cabe em 400 e mantém o "Responda…"',
    longa.length <= 400 &&
      longa.endsWith('Responda "sim" para eu registrar essas tasks, ou diga o ajuste.') &&
      longa.includes('…'),
    `${longa.length}: ${longa}`
  )
  const curta = P.perguntaDaDivisao(
    [{ titulo: 'Cadastro' }, { titulo: 'Relatório' }],
    'são dois módulos'
  )
  ok(
    'a pergunta curta segue o texto combinado',
    curta ===
      'Este pedido é grande demais para uma task só (são dois módulos). Proponho dividir em 2: 1. Cadastro; 2. Relatório. Responda "sim" para eu registrar essas tasks, ou diga o ajuste.',
    curta
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n8) Uma rodada: SPEC')
{
  const c = cena('spec')
  c.ligar()
  const id = criar(c).task.id
  const q = falso([{ texto: doc(SPEC_BOA), custo: 0.4 }])
  const r = await P.proxima({ home: c.home, queryFn: q, agora: HOJE })
  ok(
    'SPEC válida de primeira: rodou, resultado spec, custo e duração na saída',
    r.ok &&
      r.rodou &&
      r.resultado === 'spec' &&
      r.id === id &&
      r.custoUsd === 0.4 &&
      typeof r.duracaoMs === 'number',
    j(r)
  )
  const t = tk(c, id)
  ok(
    'a task virou aberta, com a SPEC da PO (leitor real)',
    t.status === 'aberta' &&
      t.spec?.por === 'po' &&
      t.spec.tipo === 'desenvolvimento' &&
      t.spec.criterios === 3 &&
      existsSync(join(c.tasks, id, 'SPEC.md')),
    j(t)
  )
  ok(
    'a rodada ficou na task: po-rodou com resultado, custo e modelo',
    t.po?.resultado === 'spec' &&
      t.po.tentativas === 0 &&
      eventos(c, id).some(
        (e) =>
          e.tipo === 'po-rodou' &&
          e.resultado === 'spec' &&
          e.custoUsd === 0.4 &&
          e.modelo === 'claude-sonnet-5-5'
      ),
    j(eventos(c, id))
  )
  const d = diario(c)
  ok(
    'o diário tem uma linha com os campos combinados',
    d.length === 1 &&
      d[0].apelido === 'rein' &&
      d[0].id === id &&
      d[0].resultado === 'spec' &&
      d[0].custoUsd === 0.4 &&
      d[0].modelo &&
      d[0].em === '2026-11-20T12:00:00.000Z',
    j(d)
  )
  const taskMd = ler(join(pastaDaMemoria(c.home, c.pasta), 'task.md'))
  ok(
    'o índice da memória foi refeito (a task aberta aparece no task.md)',
    taskMd.includes(id) && taskMd.includes('Índice escrito pela plataforma'),
    taskMd.slice(0, 400)
  )
  const outra = await P.proxima({ home: c.home, queryFn: q, agora: HOJE })
  ok(
    'depois disso a fila fica vazia',
    outra.rodou === false && outra.porque === 'fila vazia',
    j(outra)
  )

  // Inválida na primeira, corrigida na segunda chamada.
  const c2 = cena('spec-corrigida')
  const id2 = criar(c2).task.id
  const q2 = falso([
    { texto: doc(SPEC_RUIM), custo: 0.3 },
    { texto: doc(SPEC_BOA), custo: 0.45 }
  ])
  const r2 = await P.rodarPo({ ...c2.base, id: id2, queryFn: q2, agora: HOJE })
  ok(
    'SPEC recusada pelo leitor: UMA segunda chamada, e a corrigida vale',
    r2.resultado === 'spec' && q2.chamadas.length === 2 && tk(c2, id2).status === 'aberta',
    j(r2)
  )
  ok(
    'a segunda chamada leva a SPEC anterior e a lista de problemas',
    q2.chamadas[1].prompt.includes('A SPEC não passou no leitor:') &&
      q2.chamadas[1].prompt.includes('Corrija e devolva só o JSON.') &&
      q2.chamadas[1].prompt.includes('# Só um título')
  )
  ok(
    'o custo é a soma das duas chamadas',
    Math.abs(r2.custoUsd - 0.75) < 1e-9 && tk(c2, id2).po.resultado === 'spec',
    j(r2)
  )

  // Inválida duas vezes.
  const c3 = cena('spec-invalida')
  const id3 = criar(c3).task.id
  const q3 = falso([doc(SPEC_RUIM), doc(SPEC_RUIM)])
  const r3 = await P.rodarPo({ ...c3.base, id: id3, queryFn: q3, agora: HOJE })
  const t3 = tk(c3, id3)
  ok(
    'inválida duas vezes: spec-invalida, 1 tentativa, o primeiro problema no detalhe, a task segue nova',
    r3.resultado === 'spec-invalida' &&
      t3.po.tentativas === 1 &&
      t3.status === 'nova' &&
      !t3.spec &&
      r3.detalhe &&
      q3.chamadas.length === 2 &&
      eventos(c3, id3).some(
        (e) => e.tipo === 'po-rodou' && e.resultado === 'spec-invalida' && e.detalhe
      ),
    j(r3)
  )
  const q3b = falso([doc(SPEC_RUIM), doc(SPEC_RUIM)])
  const r3b = await P.rodarPo({ ...c3.base, id: id3, queryFn: q3b, agora: em(21) })
  const t3b = tk(c3, id3)
  ok(
    'duas tentativas sem SPEC: a task vai para erro, com o motivo, e sai da fila',
    t3b.status === 'erro' &&
      /^a PO não conseguiu escrever a SPEC em 2 tentativas: /.test(t3b.motivo) &&
      t3b.motivo.length <= 300 &&
      t3b.po.tentativas === 2 &&
      P.candidatas({ ...c3.base }).length === 0,
    j(t3b)
  )
  ok('o resultado da rodada segue sendo spec-invalida', r3b.resultado === 'spec-invalida')
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n9) Uma rodada: perguntas e divisão')
{
  const c = cena('perguntas')
  const id = criar(c).task.id
  const q = falso([
    {
      texto: j({
        perguntas: ['Só o admin vê? (a) sim (b) todos; recomendo (a)', 'Exporta em CSV?']
      }),
      custo: 0.2
    }
  ])
  const r = await P.rodarPo({ ...c.base, id, queryFn: q, agora: em(20) })
  const t = tk(c, id)
  ok(
    'perguntas: a task vai para espera-voce com elas e a rodada não gasta tentativa',
    r.resultado === 'perguntas' &&
      t.status === 'espera-voce' &&
      t.perguntas.length === 2 &&
      t.po.tentativas === 0 &&
      t.po.resultado === 'perguntas',
    j(t)
  )
  ok(
    'as perguntas ficam também como comentário da PO',
    eventos(c, id).some(
      (e) => e.tipo === 'comentario' && e.por === 'po' && e.texto.includes('Exporta em CSV?')
    )
  )
  ok('espera-voce não é candidata', P.candidatas({ ...c.base }).length === 0)
  ok('pergunta só em texto não grava o campo das opções', t.perguntasComOpcoes === undefined)
  // Com opções (22/11): a task guarda as sugestões na ordem das perguntas e o comentário da PO as leva em texto.
  const co = cena('perguntas-com-opcoes')
  const idc = criar(co).task.id
  const qc = falso([
    j({
      perguntas: [
        {
          texto: 'O listar ordena por quê?',
          opcoes: [{ rotulo: 'data de criação', porque: 'é a ordem de hoje' }, { rotulo: 'prazo' }],
          recomendacao: 'prazo'
        },
        'E as concluídas?'
      ]
    })
  ])
  const rc = await P.rodarPo({ ...co.base, id: idc, queryFn: qc, agora: em(20) })
  const tc = tk(co, idc)
  ok(
    'perguntas com opções: a task guarda os textos em perguntas e as sugestões em perguntasComOpcoes, na mesma ordem',
    rc.resultado === 'perguntas' &&
      j(tc.perguntas) === j(['O listar ordena por quê?', 'E as concluídas?']) &&
      j(tc.perguntasComOpcoes) ===
        j([
          {
            texto: 'O listar ordena por quê?',
            opcoes: [
              { rotulo: 'data de criação', porque: 'é a ordem de hoje' },
              { rotulo: 'prazo' }
            ],
            recomendacao: 'prazo'
          },
          { texto: 'E as concluídas?', opcoes: [] }
        ]),
    j(tc)
  )
  ok(
    'o comentário da PO leva as opções e a recomendação em texto',
    eventos(co, idc).some(
      (e) =>
        e.tipo === 'comentario' &&
        e.por === 'po' &&
        e.texto.includes(
          '1. O listar ordena por quê? Opções: data de criação | prazo. Recomendo: prazo.'
        ) &&
        e.texto.includes('2. E as concluídas?')
    ),
    j(eventos(co, idc))
  )
  // Só recomendação, sem opção nenhuma: o campo também é gravado e o comentário leva o "Recomendo".
  const so = cena('perguntas-so-com-recomendacao')
  const ids = criar(so).task.id
  await P.rodarPo({
    ...so.base,
    id: ids,
    queryFn: falso([
      j({ perguntas: [{ texto: 'Qual comando deve mudar?', recomendacao: 'o listar' }] })
    ]),
    agora: em(20)
  })
  ok(
    'pergunta aberta com recomendação: a task guarda a recomendação e o comentário a leva em texto',
    j(tk(so, ids).perguntasComOpcoes) ===
      j([{ texto: 'Qual comando deve mudar?', opcoes: [], recomendacao: 'o listar' }]) &&
      eventos(so, ids).some(
        (e) =>
          e.tipo === 'comentario' &&
          e.texto.includes('1. Qual comando deve mudar? Recomendo: o listar.')
      ),
    j(tk(so, ids))
  )
  T.comentar({ ...co.base, id: idc, de: 'jean', texto: '1. prazo 2. ficam de fora', agora: em(21) })
  T.mudarStatus({ ...co.base, id: idc, para: 'nova', agora: em(21) })
  ok(
    'respondida, a task volta a nova sem perguntas e sem as opções',
    tk(co, idc).perguntas === undefined && tk(co, idc).perguntasComOpcoes === undefined,
    j(tk(co, idc))
  )
  // O dono responde pela tela: comentário dele e a task volta a nova; a PO roda com a resposta.
  T.comentar({ ...c.base, id, de: 'jean', texto: 'Só o admin, sem CSV.', agora: em(21) })
  T.mudarStatus({ ...c.base, id, para: 'nova', agora: em(21) })
  const q2 = falso([doc(SPEC_BOA)])
  const r2 = await P.rodarPo({ ...c.base, id, queryFn: q2, agora: em(22) })
  ok(
    'com a resposta do dono a PO roda de novo e vê as perguntas e a resposta',
    r2.resultado === 'spec' &&
      q2.chamadas[0].prompt.includes('Só o admin, sem CSV.') &&
      q2.chamadas[0].prompt.includes('Exporta em CSV?'),
    j(r2)
  )
}
{
  const c = cena('divisao')
  const id = criar(c).task.id
  const itens = Array.from({ length: 10 }, (_, i) => ({
    titulo: `Módulo número ${i} com um título razoavelmente longo`,
    pedido: `faz o ${i}`
  }))
  const q = falso([{ texto: j({ dividir: itens, porque: 'é um sistema inteiro' }) }])
  const r = await P.rodarPo({ ...c.base, id, queryFn: q, agora: em(20) })
  const t = tk(c, id)
  ok(
    'dividir: proposta guardada, divisao-proposta, task em espera-voce, sem filhas e sem tentativa gasta',
    r.resultado === 'divisao-proposta' &&
      t.po.proposta.length === 10 &&
      t.po.proposta[3].pedido === 'faz o 3' &&
      t.status === 'espera-voce' &&
      t.po.tentativas === 0 &&
      T.listarTasks({ ...c.base }).tasks.length === 1,
    j(t)
  )
  ok(
    'a pergunta é UMA, cabe em 400 e termina no "Responda…"',
    t.perguntas.length === 1 &&
      t.perguntas[0].length <= 400 &&
      t.perguntas[0].endsWith('ou diga o ajuste.') &&
      t.perguntas[0].startsWith(
        'Este pedido é grande demais para uma task só (é um sistema inteiro).'
      ),
    t.perguntas?.[0]
  )

  // criarFilhas sem o sim do dono (nenhum comentário dele depois da proposta): vira proposta de novo, nada é criado.
  T.mudarStatus({ ...c.base, id, para: 'nova', agora: em(21) })
  const q2 = falso([{ texto: j({ criarFilhas: itens.slice(0, 3) }) }])
  const r2 = await P.rodarPo({ ...c.base, id, queryFn: q2, agora: em(22) })
  ok(
    'criarFilhas sem resposta do dono: vira proposta (a regra é de máquina) e nada é criado',
    r2.resultado === 'divisao-proposta' &&
      T.listarTasks({ ...c.base }).tasks.length === 1 &&
      tk(c, id).po.proposta.length === 3 &&
      tk(c, id).status === 'espera-voce',
    j(r2)
  )

  // O dono responde "sim" (comentário POSTERIOR à proposta): agora vale.
  T.comentar({ ...c.base, id, de: 'jean', texto: 'sim', agora: em(23) })
  T.mudarStatus({ ...c.base, id, para: 'nova', agora: em(23) })
  const q3 = falso([
    {
      texto: j({
        criarFilhas: [{ titulo: 'Cadastro', pedido: 'só o cadastro' }, { titulo: 'Relatório' }]
      }),
      custo: 0.3
    }
  ])
  const r3 = await P.rodarPo({ ...c.base, id, queryFn: q3, agora: em(24) })
  ok(
    'o prompt da rodada traz a proposta e o "sim"',
    q3.chamadas[0].prompt.includes('Proposta de divisão anterior') &&
      /Resposta do dono depois dela:\n- sim/.test(q3.chamadas[0].prompt)
  )
  const todas = T.listarTasks({ ...c.base }).tasks
  const f1 = todas.find((x) => x.id === `${id}.1`)
  const f2 = todas.find((x) => x.id === `${id}.2`)
  ok(
    'criarFilhas com o sim: filhas <id>.1 e <id>.2, origem po, com o pedido',
    r3.resultado === 'filhas-criadas' &&
      f1?.titulo === 'Cadastro' &&
      f1.pedido === 'só o cadastro' &&
      f2?.titulo === 'Relatório' &&
      f1.origem.tipo === 'po' &&
      f1.origem.ref === id &&
      f1.pai === id,
    j(todas.map((x) => x.id))
  )
  ok(
    'a proposta guardada é apagada e a anotação diz filhas-criadas',
    tk(c, id).po.proposta === undefined && tk(c, id).po.resultado === 'filhas-criadas'
  )
  const ids = P.candidatas({ ...c.base }).map((x) => x.id)
  ok(
    'a task pai sai da fila (tem filhas) e as filhas novas entram',
    !ids.includes(id) && ids.includes(`${id}.1`) && ids.includes(`${id}.2`),
    j(ids)
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n10) Erros')
{
  const c = cena('erros')
  const id = criar(c).task.id
  const r = await P.rodarPo({
    ...c.base,
    id,
    queryFn: falso([new Error('limite de uso do SDK')]),
    agora: em(20)
  })
  const t = tk(c, id)
  ok(
    'erro do SDK: resultado erro, detalhe com o motivo, 1 tentativa, a task segue nova, sem lançar',
    r.ok &&
      r.resultado === 'erro' &&
      /limite de uso do SDK/.test(r.detalhe) &&
      t.po.tentativas === 1 &&
      t.status === 'nova',
    j(r)
  )
  const r2 = await P.rodarPo({
    ...c.base,
    id,
    queryFn: falso([{ subtype: 'error_max_turns', texto: '', custo: 0.9 }]),
    agora: em(21)
  })
  const t2 = tk(c, id)
  ok(
    'maxTurns estourado: erro com o motivo, e o custo da chamada que falhou conta',
    r2.resultado === 'erro' && /turnos/.test(r2.detalhe) && Math.abs(r2.custoUsd - 0.9) < 1e-9,
    j(r2)
  )
  ok(
    'segunda falha: a task vai para erro com o motivo da última',
    t2.status === 'erro' && /em 2 tentativas: .*turnos/.test(t2.motivo),
    j(t2)
  )

  const c2 = cena('resposta-invalida')
  const id2 = criar(c2).task.id
  const r3 = await P.rodarPo({
    ...c2.base,
    id: id2,
    queryFn: falso(['Não consegui, desculpe.']),
    agora: em(20)
  })
  ok(
    'resposta sem JSON: erro "resposta inválida"',
    r3.resultado === 'erro' &&
      /resposta inválida/.test(r3.detalhe) &&
      tk(c2, id2).po.tentativas === 1,
    j(r3)
  )

  const r4 = await P.rodarPo({ ...c2.base, id: 'T99', queryFn: falso([]), agora: em(20) })
  ok(
    'task que não existe: ok false, sem lançar',
    r4.ok === false && /não existe/.test(r4.erro),
    j(r4)
  )
  const c3 = cena('com-spec')
  const id3 = criar(c3).task.id
  await P.rodarPo({ ...c3.base, id: id3, queryFn: falso([doc(SPEC_BOA)]), agora: em(20) })
  const r5 = await P.rodarPo({ ...c3.base, id: id3, queryFn: falso([]), agora: em(21) })
  ok(
    'task que não é nova sem SPEC: a PO recusa e não chama o modelo',
    r5.ok === false && /só pega task nova/.test(r5.erro),
    j(r5)
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n11) A CLI')
{
  const c = cena('cli')
  const cli = (...args) => {
    const r = spawnSync(process.execPath, [resolve('ponte/po-das-tasks.mjs'), ...args], {
      encoding: 'utf8'
    })
    let saida = null
    try {
      saida = JSON.parse(r.stdout)
    } catch {
      // sem JSON
    }
    return { codigo: r.status, saida, stderr: r.stderr }
  }
  const id = criar(c).task.id
  const e = cli('estado', '--home', c.home)
  ok(
    'estado: desligada, limites, hoje zerado, ninguém rodando e a fila com a task',
    e.codigo === 0 &&
      e.saida.ok &&
      e.saida.ligada === false &&
      e.saida.limites.porDia === 8 &&
      e.saida.hoje.rodadas === 0 &&
      e.saida.rodando === null &&
      j(e.saida.fila) === j([{ apelido: 'rein', ids: [id] }]),
    j(e)
  )
  const p = cli('proxima', '--home', c.home)
  ok(
    'proxima desligada: ok, não rodou, diz por quê (e não chama o modelo)',
    p.codigo === 0 && p.saida.ok && p.saida.rodou === false && p.saida.porque === 'desligada',
    j(p)
  )
  ok(
    'proxima com --projeto também respeita o desligado',
    cli('proxima', '--projeto', 'rein', '--home', c.home).saida.porque === 'desligada'
  )
  c.ligar()
  ok('estado ligada', cli('estado', '--home', c.home).saida.ligada === true)
  const s = cli('--home', c.home)
  ok(
    'sem comando: código 2 e o uso em texto',
    s.codigo === 2 && /^uso: /.test(s.stderr) && s.saida === null,
    j(s)
  )
  const x = cli('abobora', '--home', c.home)
  ok('comando desconhecido: código 2', x.codigo === 2)
  ok(
    'a task nem foi tocada pelos comandos de leitura/desligado',
    tk(c, id).po === undefined && diario(c).length === 0
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 21/11 (revisão): filha não se divide de novo, e voltar de erro para nova devolve a task à fila.
{
  const { mkdtempSync, mkdirSync, writeFileSync, readFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const TK = await import(new URL('../ponte/tasks.mjs', import.meta.url).href)
  const PO = await import(new URL('../ponte/po-das-tasks.mjs', import.meta.url).href)
  const home = mkdtempSync(join(tmpdir(), 'po-revisao-'))
  mkdirSync(join(home, 'mikoshi-web'), { recursive: true })
  mkdirSync(join(home, 'mikoshi-ponte'), { recursive: true })
  mkdirSync(join(home, 'proj'), { recursive: true })
  writeFileSync(
    join(home, 'mikoshi-web', 'projetos.json'),
    JSON.stringify([{ apelido: 'lab', nome: 'Lab', pasta: join(home, 'proj') }])
  )
  const base = { home, apelido: 'lab' }
  const pai = TK.criarTask({
    ...base,
    titulo: 'Card grande',
    origem: { tipo: 'jean' },
    azure: 22500
  }).task.id
  const filha = TK.criarTask({
    ...base,
    titulo: 'Filha ainda grande',
    origem: { tipo: 'jean' },
    pai
  }).task.id
  const falso = (texto) => () =>
    (async function* () {
      yield { type: 'result', subtype: 'success', result: texto, total_cost_usd: 0.01 }
    })()
  const r = await PO.rodarPo({
    ...base,
    id: filha,
    queryFn: falso(
      JSON.stringify({
        dividir: [{ titulo: 'Pedaço A' }, { titulo: 'Pedaço B' }],
        porque: 'são duas telas'
      })
    )
  })
  const t = JSON.parse(readFileSync(join(home, 'tasks', 'lab', filha, 'task.json'), 'utf8'))
  ok(
    'divisão proposta para uma FILHA vira pergunta ao dono (filha não tem filhas), sem proposta guardada',
    r.ok &&
      r.resultado === 'perguntas' &&
      t.status === 'espera-voce' &&
      t.perguntas.length === 1 &&
      t.perguntas[0].includes('Pedaço A') &&
      t.perguntas[0].length <= 400 &&
      !t.po?.proposta,
    JSON.stringify({ r, t })
  )
  ok(
    'as instruções dizem que filha não se divide de novo',
    PO.INSTRUCOES.includes('não se divide de novo')
  )
  // erro → nova zera as tentativas e a task volta a ser candidata
  const e = TK.criarTask({ ...base, titulo: 'Deu erro duas vezes', origem: { tipo: 'jean' } }).task
    .id
  TK.anotarPo({ ...base, id: e, resultado: 'erro', detalhe: 'x' })
  TK.anotarPo({ ...base, id: e, resultado: 'erro', detalhe: 'y' })
  TK.mudarStatus({ ...base, id: e, para: 'erro', motivo: 'a PO não conseguiu' })
  const fora = !PO.candidatas(base).some((c) => c.id === e)
  const volta = TK.mudarStatus({ ...base, id: e, para: 'nova' })
  ok(
    'voltar de erro para nova zera as tentativas e devolve a task à fila da PO',
    fora &&
      volta.ok &&
      volta.task.po.tentativas === 0 &&
      PO.candidatas(base).some((c) => c.id === e),
    JSON.stringify(volta)
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\nA API recusa a sessão: a task não paga, a fila pausa')
{
  const meioDia = em(20, 12)
  const c = cena('sem-login')
  c.ligar()
  const id = criar(c).task.id
  const antes = j(tk(c, id))
  const nEventos = eventos(c, id).length
  const semLogin = { apiErro: 'authentication_failed', texto: 'Failed to authenticate' }
  const r = await P.proxima({ home: c.home, queryFn: falso([semLogin]), agora: meioDia })
  ok(
    'login caído: a rodada sai como sem-modelo, sem custo, com o motivo em português e a hora em que a pausa acaba',
    r.ok &&
      r.rodou === true &&
      r.resultado === 'sem-modelo' &&
      r.custoUsd === 0 &&
      /login/.test(r.detalhe) &&
      r.detalhe.includes('authentication_failed') &&
      r.pausaAte === '2026-11-20T12:30:00.000Z',
    j(r)
  )
  ok(
    'a task fica exatamente como estava: nem tentativa, nem evento, nem erro',
    j(tk(c, id)) === antes && eventos(c, id).length === nEventos,
    j(tk(c, id))
  )
  const d = diario(c)
  ok(
    'o diário guarda a rodada com o tipo da recusa, e ela não gasta o teto de rodadas do dia',
    d.length === 1 &&
      d[0].resultado === 'sem-modelo' &&
      d[0].tipo === 'authentication_failed' &&
      P.gastoDeHoje({ home: c.home, agora: meioDia }).rodadas === 0,
    j(d)
  )
  const e = P.estado({ home: c.home, agora: meioDia })
  ok(
    'estado mostra a pausa e a task segue na fila',
    e.pausa?.tipo === 'authentication_failed' &&
      e.pausa.ate === '2026-11-20T12:30:00.000Z' &&
      e.fila[0]?.ids.includes(id),
    j(e)
  )
  const q2 = falso([doc(SPEC_BOA)])
  const r2 = await P.proxima({ home: c.home, queryFn: q2, agora: em(20, 12) })
  ok(
    'na pausa, o próximo tique não chama o modelo e diz por quê',
    r2.ok &&
      r2.rodou === false &&
      r2.porque.startsWith('pausada até') &&
      /login/.test(r2.porque) &&
      q2.chamadas.length === 0,
    j(r2)
  )
  const r3 = await P.proxima({ home: c.home, queryFn: q2, agora: em(20, 13) })
  ok(
    'vencida a pausa, a mesma task ganha a SPEC na primeira tentativa',
    r3.resultado === 'spec' && tk(c, id).status === 'aberta' && tk(c, id).po.tentativas === 0,
    j(r3)
  )

  // retomar: o dono consertou e não quer esperar
  const c2 = cena('retomar')
  c2.ligar()
  const id2 = criar(c2).task.id
  await P.proxima({ home: c2.home, queryFn: falso([semLogin]), agora: meioDia })
  const volta = P.retomar({ home: c2.home, agora: meioDia })
  const q4 = falso([doc(SPEC_BOA)])
  const r4 = await P.proxima({ home: c2.home, queryFn: q4, agora: meioDia })
  ok(
    'retomar tira a pausa e a rodada seguinte acontece na hora',
    volta.ok &&
      volta.havia === true &&
      P.pausa({ home: c2.home, agora: meioDia }) === null &&
      r4.resultado === 'spec' &&
      tk(c2, id2).status === 'aberta',
    j({ volta, r4 })
  )
  const cli = spawnSync(
    process.execPath,
    [resolve('ponte/po-das-tasks.mjs'), 'retomar', '--home', c2.home],
    { encoding: 'utf8' }
  )
  ok(
    'o comando retomar existe e, sem pausa, diz que não havia',
    cli.status === 0 && JSON.parse(cli.stdout).havia === false,
    cli.stdout + cli.stderr
  )

  // serviço fora: pausa curta
  const c3 = cena('sobrecarga')
  c3.ligar()
  criar(c3)
  const r5 = await P.proxima({
    home: c3.home,
    queryFn: falso([{ apiErro: 'overloaded', texto: 'Overloaded' }]),
    agora: meioDia
  })
  ok(
    'serviço sobrecarregado pausa só 5 minutos',
    r5.resultado === 'sem-modelo' && r5.pausaAte === '2026-11-20T12:05:00.000Z',
    j(r5)
  )

  // recusa que NÃO está na lista conta contra a task, e o texto do erro nunca é lido como resposta
  const c4 = cena('recusa-da-task')
  c4.ligar()
  const id4 = criar(c4).task.id
  const r6 = await P.proxima({
    home: c4.home,
    queryFn: falso([{ apiErro: 'invalid_request', texto: 'Prompt is too long' }]),
    agora: meioDia
  })
  ok(
    'recusa fora da lista (invalid_request) conta tentativa e não pausa a fila',
    r6.resultado === 'erro' &&
      r6.detalhe.includes('a API recusou: Prompt is too long') &&
      tk(c4, id4).po.tentativas === 1 &&
      P.pausa({ home: c4.home, agora: meioDia }) === null,
    j(r6)
  )
  const r7 = await P.proxima({
    home: c4.home,
    queryFn: falso([{ apiErro: null, texto: doc(SPEC_BOA), lanca: false }]),
    agora: meioDia
  })
  ok(
    'resultado com is_error nunca vira a resposta da PO, nem quando o texto do erro é uma SPEC válida',
    r7.resultado === 'erro' && !tk(c4, id4).spec && tk(c4, id4).status === 'erro',
    j({ r7, t: tk(c4, id4) })
  )

  // a recusa na SEGUNDA chamada (a correção): a primeira já custou
  const c5 = cena('limite-na-correcao')
  c5.ligar()
  const id5 = criar(c5).task.id
  const antes5 = j(tk(c5, id5))
  const r8 = await P.proxima({
    home: c5.home,
    queryFn: falso([
      { texto: doc(SPEC_RUIM), custo: 0.5 },
      { apiErro: 'rate_limit', texto: 'Usage limit reached' }
    ]),
    agora: meioDia
  })
  const g5 = P.gastoDeHoje({ home: c5.home, agora: meioDia })
  ok(
    'limite do plano no meio da rodada: a task fica intacta e o que a primeira chamada custou entra no teto de dólares',
    r8.resultado === 'sem-modelo' &&
      r8.custoUsd === 0.5 &&
      j(tk(c5, id5)) === antes5 &&
      g5.rodadas === 0 &&
      g5.usd === 0.5,
    j({ r8, g5 })
  )

  // arquivo de pausa torto ou vencido não pausa nada
  const arquivo = join(c5.home, 'tasks', '.po-pausa.json')
  writeFileSync(arquivo, '{"ate": 5}')
  const torto = P.pausa({ home: c5.home, agora: meioDia })
  writeFileSync(arquivo, 'isto não é json')
  const lixo = P.pausa({ home: c5.home, agora: meioDia })
  writeFileSync(arquivo, j({ ate: '2026-11-20T11:59:00.000Z', motivo: 'x' }))
  const vencida = P.pausa({ home: c5.home, agora: meioDia })
  ok(
    'pausa torta, ilegível ou vencida não vale',
    torto === null && lixo === null && vencida === null
  )
  ok(
    'a lista de falhas da plataforma não tem recusa que seja culpa do pedido',
    !('invalid_request' in P.FALHAS_DA_PLATAFORMA) &&
      !('max_output_tokens' in P.FALHAS_DA_PLATAFORMA) &&
      !('unknown' in P.FALHAS_DA_PLATAFORMA)
  )
}

rmSync(raiz, { recursive: true, force: true })
console.log(`\n${total - falhas}/${total} conferências ok${falhas ? `, ${falhas} FALHARAM` : ''}`)
process.exit(falhas ? 1 : 0)
