#!/usr/bin/env node
/**
 * Teste da linha de comando do registro de trabalho (`ponte/registrar-trabalho.mjs`), contra uma casa de mentira, com web e documentação de
 * mentira (sem rede, sem modelo, sem o SDK).
 *
 * Rode com `node scripts/testar-registrar-trabalho.mjs`.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const importar = (p) => import(pathToFileURL(resolve(p)).href)
const CLI = resolve('ponte/registrar-trabalho.mjs')
const R = await importar('ponte/registrar-trabalho.mjs')
const M = await importar('ponte/mcp-da-mikoshi.mjs')
const E = await importar('ponte/mcp-escrita.mjs')

let falhas = 0
let total = 0
function ok(nome, cond, detalhe) {
  total++
  if (cond) console.log(`OK   - ${nome}`)
  else {
    falhas++
    console.log(
      `FALHOU - ${nome}${detalhe !== undefined ? `\n         ${String(detalhe).slice(0, 900)}` : ''}`
    )
  }
}
const j = (v) => JSON.stringify(v)

const raiz = mkdtempSync(join(tmpdir(), 'registrar-trabalho-teste-'))
let nCasas = 0
function novaCasa() {
  const casa = join(raiz, `casa-${++nCasas}`)
  for (const p of [
    'mikoshi-web',
    'atividades',
    'backlog',
    join('mikoshi-ponte', 'sessoes'),
    join('tasks', 'rein')
  ])
    mkdirSync(join(casa, p), { recursive: true })
  writeFileSync(
    join(casa, 'mikoshi-web', 'projetos.json'),
    j([{ apelido: 'rein', pasta: '/proj/rein' }])
  )
  return casa
}
const arquivo = (casa) => join(casa, 'tasks', 'rein', 'trabalhos-rapidos.jsonl')
const linhas = (casa) =>
  existsSync(arquivo(casa))
    ? readFileSync(arquivo(casa), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : []

const enfileiradas = []
const disparos = []
let respostaDoDisparo = { ok: true }
let passadaLigada = true
const deps = {
  chaveDaConversa: () => 'c0de'.repeat(16),
  fetchFn: async () =>
    new Response(j({ git: { repositorios: [{ pasta: '/proj/rein/Ctrle7Api' }] } }), {
      status: 200
    }),
  documentacao: {
    ligada: async () => passadaLigada,
    disparar: async () => {
      disparos.push(enfileiradas.length)
      return respostaDoDisparo
    },
    enfileirar: async (a) => {
      enfileiradas.push(a)
      return { ok: true, enfileirado: true, slug: 'pedido-20261228100000' }
    }
  }
}
const base = {
  projeto: 'rein',
  card: 22685,
  assunto: 'Conferir o campo cliente da ordem',
  conclusao:
    'Conferi a rota no código e rodei a consulta no banco de teste: o campo vem vazio quando a ordem não tem cliente.'
}

// 1. registro simples
const c1 = novaCasa()
const s1 = await R.registrarPorConta({ home: c1, entrada: base, ...deps })
const l1 = linhas(c1)
ok(
  'registro simples: ok, gravado, id R1 e documentação não pedida',
  s1.ok === true &&
    s1.gravado === true &&
    s1.id === 'R1' &&
    s1.documentacao?.pedida === false &&
    enfileiradas.length === 0,
  j(s1)
)
ok(
  'registro simples: uma linha com via "por-conta", card como texto, assunto e conclusão',
  l1.length === 1 &&
    l1[0].via === 'por-conta' &&
    l1[0].card === '22685' &&
    l1[0].assunto === base.assunto &&
    l1[0].conclusao === base.conclusao,
  j(l1)
)

// 2. igual à ferramenta MCP
const c2 = novaCasa()
const completo = { ...base, gravado: 'Linha 5 de os_teste no teste05' }
const servidor = M.criarServidor(E.ferramentasDeEscrita({ casa: c2, ...deps }))
const chamada = await servidor.atender({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'Registrar_Trabalho', arguments: completo }
})
const c2b = novaCasa()
const s2 = await R.registrarPorConta({ home: c2b, entrada: completo, ...deps })
// `id`, `em` e `via` são os únicos que podem diferir entre os dois caminhos.
const semVariaveis = (registro) =>
  Object.fromEntries(Object.entries(registro).filter(([k]) => !['id', 'em', 'via'].includes(k)))
ok(
  'ferramenta MCP e comando: registros iguais fora id, em e via',
  linhas(c2).length === 1 && j(semVariaveis(linhas(c2)[0])) === j(semVariaveis(linhas(c2b)[0])),
  j([linhas(c2), linhas(c2b)])
)
ok('a via da ferramenta MCP segue "claude-code"', linhas(c2)[0]?.via === 'claude-code')
const daFerramenta = JSON.parse(chamada.result.content[0].text)
ok(
  'a resposta é a da ferramenta, com `ok` a mais',
  j(s2) === j({ ok: true, ...daFerramenta }),
  j([s2, daFerramenta])
)

// 2b. o disparo da passada
disparos.length = 0
const s7 = await R.registrarPorConta({ home: novaCasa(), entrada: base, ...deps })
ok(
  'passada ligada, sem documentar: dispara UMA vez e a saída diz "disparada"',
  disparos.length === 1 &&
    s7.documentacao?.passada === 'disparada' &&
    s7.documentacao.pedida === false,
  j([s7, disparos])
)
passadaLigada = false
const s8 = await R.registrarPorConta({ home: novaCasa(), entrada: base, ...deps })
ok(
  'passada desligada: não dispara e a saída não muda',
  disparos.length === 1 && j(s8.documentacao) === j({ pedida: false }),
  j(s8)
)
passadaLigada = true
respostaDoDisparo = { ok: false, motivo: 'Failed to connect to bus' }
const c9 = novaCasa()
const s9 = await R.registrarPorConta({ home: c9, entrada: base, ...deps })
const s10 = await R.registrarPorConta({
  home: c9,
  entrada: base,
  ...deps,
  documentacao: {
    ...deps.documentacao,
    disparar: async () => {
      throw new Error('boom')
    }
  }
})
ok(
  'disparo que falha (ou lança) não derruba o registro: fica para a de hora em hora, com o motivo',
  s9.ok === true &&
    s10.ok === true &&
    linhas(c9).length === 2 &&
    s9.documentacao.passada === 'fica para a de hora em hora' &&
    s9.documentacao.motivoDaPassada === 'Failed to connect to bus' &&
    s10.documentacao.motivoDaPassada === 'boom',
  j([s9, s10])
)
respostaDoDisparo = { ok: true }

// 2c. o comando montado para o systemd (execFile de mentira)
const D = await importar('ponte/disparo-da-passada.mjs')
const chamadas = []
const falso = (erro) => (cmd, args, opcoes, cb) => {
  chamadas.push({ cmd, args, opcoes })
  cb(erro, '', erro?.stderr ?? '')
}
const d1 = await D.dispararPassadaPeloServico({
  execFileFn: falso(null),
  env: { PATH: '/bin', HOME: '/h', CLAUDE_CODE_SESSION_ID: 'x' }
})
ok(
  'disparo: systemctl --user start --no-block da unidade, prazo de 5 s, XDG_RUNTIME_DIR posto e nada da sessão herdado',
  d1.ok === true &&
    chamadas[0].cmd === 'systemctl' &&
    j(chamadas[0].args) === j(['--user', 'start', '--no-block', D.UNIDADE_DA_PASSADA]) &&
    D.UNIDADE_DA_PASSADA === 'mikoshi-base-andou-da-documentacao.service' &&
    chamadas[0].opcoes.timeout === 5000 &&
    j(chamadas[0].opcoes.env) ===
      j({ PATH: '/bin', HOME: '/h', XDG_RUNTIME_DIR: `/run/user/${process.getuid?.()}` }),
  j(chamadas)
)
await D.dispararPassadaPeloServico({ execFileFn: falso(null), env: { XDG_RUNTIME_DIR: '/x' } })
ok(
  'disparo: o XDG_RUNTIME_DIR que já existe é mantido',
  chamadas[1].opcoes.env.XDG_RUNTIME_DIR === '/x'
)
const d2 = await D.dispararPassadaPeloServico({
  execFileFn: falso(Object.assign(new Error('falhou'), { stderr: 'Unit not found.\n' })),
  env: {}
})
const d3 = await D.dispararPassadaPeloServico({
  execFileFn: falso(Object.assign(new Error('morto'), { killed: true })),
  env: {}
})
const d4 = await D.dispararPassadaPeloServico({
  execFileFn: () => {
    throw new Error('sem execFile')
  },
  env: {}
})
ok(
  'disparo: erro, prazo estourado e exceção viram { ok: false, motivo }, sem lançar',
  d2.ok === false &&
    d2.motivo === 'Unit not found.' &&
    d3.ok === false &&
    /5 s/.test(d3.motivo) &&
    d4.ok === false &&
    d4.motivo === 'sem execFile',
  j([d2, d3, d4])
)

// 3. recusas da CLI, como processo (código de saída e nada gravado)
// Os processos filhos usam o padrão da ferramenta: um `systemctl` de mentira na frente do PATH garante que o de verdade nunca é chamado.
const binFalso = join(raiz, 'bin')
mkdirSync(binFalso)
const logDoSystemctl = join(raiz, 'systemctl.log')
writeFileSync(join(binFalso, 'systemctl'), `#!/bin/sh\necho "$@" >> "${logDoSystemctl}"\n`, {
  mode: 0o755
})
const ambiente = { ...process.env, PATH: `${binFalso}:${process.env.PATH}` }
delete ambiente.MIKOSHI_DOCUMENTACAO_POR_PASSADA
const rodar = (casa, entrada, argumentos = ['--home', casa], env = ambiente) => {
  const r = spawnSync(process.execPath, [CLI, ...argumentos], {
    input: entrada,
    encoding: 'utf8',
    timeout: 30_000,
    env
  })
  const saida = r.stdout.split('\n').filter(Boolean)
  let dados = null
  try {
    dados = JSON.parse(saida[0])
  } catch {
    // fica null e o caso falha
  }
  return { codigo: r.status, saida, dados, erro: r.stderr }
}
const sem = (campo) => Object.fromEntries(Object.entries(base).filter(([k]) => k !== campo))
const c3 = novaCasa()
for (const [nome, entrada, esperado] of [
  ['sem card', j(sem('card')), /por conta de um card/],
  ['sem assunto', j(sem('assunto')), /assunto/],
  ['conclusão curta demais', j({ ...base, conclusao: 'Conferi.' }), /conclusao:.*40 a 2000/],
  [
    'documentar sem fonte',
    j({ ...base, documentar: 'A rota devolve cliente null.' }),
    /documentar:.*fonte/
  ],
  ['stdin que não é JSON', 'isto não é JSON', /não é JSON/],
  ['stdin vazio', '', /não é JSON/],
  ['lista no lugar de objeto', j([base]), /objeto JSON/],
  ['campo que a ferramenta não tem', j({ ...base, status: 'x' }), /argumento desconhecido: status/]
]) {
  const r = rodar(c3, entrada)
  ok(
    `${nome}: código 2, ok false, uma linha, sem pilha e nada gravado`,
    r.codigo === 2 &&
      r.saida.length === 1 &&
      r.dados?.ok === false &&
      esperado.test(r.dados.erro) &&
      !/\n\s+at /.test(`${r.dados.erro}${r.erro}`) &&
      !existsSync(arquivo(c3)),
    j(r)
  )
}
const torto = rodar(c3, j(base), ['--hmoe', c3])
ok(
  'argumento desconhecido na linha de comando: código 2 e nada gravado',
  torto.codigo === 2 && torto.dados?.ok === false && !existsSync(arquivo(c3)),
  j(torto)
)

// 5. documentar com fonte
const c5 = novaCasa()
const s5 = await R.registrarPorConta({
  home: c5,
  entrada: {
    ...base,
    documentar: 'A rota devolve cliente null quando a ordem não tem cliente.',
    fonte: 'Ctrle7Api/app/X.php:8'
  },
  ...deps
})
const pedido = enfileiradas.at(-1)
ok(
  'documentar com fonte: um item na fila, com o id do registro, e a resposta diz que foi pedido',
  s5.ok === true &&
    enfileiradas.length === 1 &&
    pedido.home === c5 &&
    pedido.so === 'Ctrle7Api' &&
    pedido.pedido.itens[0].id === s5.id &&
    s5.documentacao?.pedida === true &&
    s5.documentacao.pedido === 'pedido-20261228100000' &&
    /fila da documentação/.test(s5.oQueAconteceAgora),
  j(s5)
)

// 6. processo filho e o cartão da ferramenta MCP
const c6 = novaCasa()
const r6 = rodar(c6, j(base))
ok(
  'CLI como processo filho: código 0, uma linha JSON e o registro gravado',
  r6.codigo === 0 &&
    r6.saida.length === 1 &&
    r6.dados?.ok === true &&
    r6.dados.id === 'R1' &&
    linhas(c6)[0]?.via === 'por-conta',
  j(r6)
)
// 6b. a fiação de verdade: com a passada ligada, o comando chama o systemctl (o de mentira) uma vez
if (process.platform !== 'win32') {
  ok('CLI com a passada desligada não chama o systemctl', !existsSync(logDoSystemctl))
  const c11 = novaCasa()
  const r11 = rodar(c11, j(base), ['--home', c11], {
    ...ambiente,
    MIKOSHI_DOCUMENTACAO_POR_PASSADA: 'rein'
  })
  ok(
    'CLI com a passada ligada: uma chamada ao systemctl e "disparada" na saída',
    r11.codigo === 0 &&
      r11.dados?.documentacao?.passada === 'disparada' &&
      readFileSync(logDoSystemctl, 'utf8') ===
        '--user start --no-block mikoshi-base-andou-da-documentacao.service\n',
    j(r11)
  )
}
const lista = await servidor.atender({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
ok(
  'a ferramenta MCP Registrar_Trabalho segue anunciada com o cartão de permissão',
  lista.result.tools.find((t) => t.name === 'Registrar_Trabalho')?._meta?.[
    'anthropic/requiresUserInteraction'
  ] === true
)

// 7. vários fatos, decisões e pendências do trabalho
const TRM = await importar('ponte/trabalhos-rapidos.mjs')
const P = await importar('ponte/passada-de-documentacao.mjs')
const T = await importar('ponte/tasks.mjs')
const L = await importar('ponte/mcp-leitura.mjs')
ok(
  'o teto de itens por pedido e o do texto são os mesmos da passada',
  TRM.MAX_ITENS_POR_PEDIDO === P.MAXIMO_DE_ITENS_DO_PEDIDO &&
    TRM.MAX_FATO === P.MAXIMO_DO_TEXTO_DO_PEDIDO
)
// A fila de mentira destes casos dá um slug por pedido; a web devolve dois repositórios.
const fila = []
const deps7 = {
  ...deps,
  fetchFn: async () =>
    new Response(
      j({
        git: { repositorios: [{ pasta: '/proj/rein/Ctrle7Api' }, { pasta: '/proj/rein/Core' }] }
      }),
      { status: 200 }
    ),
  documentacao: {
    ...deps.documentacao,
    enfileirar: async (a) => {
      fila.push(a)
      return { ok: true, enfileirado: true, slug: `pedido-${fila.length}` }
    }
  }
}
const registrar = (casa, extra) =>
  R.registrarPorConta({ home: casa, entrada: { ...base, ...extra }, ...deps7 })
const decisao = {
  texto: 'Ordem sem cliente continua aparecendo na listagem.',
  quem: 'Jean',
  fonte: 'Ctrle7Api/app/Lista.php'
}
const fato = (n, repo = 'Ctrle7Api') => ({
  fato: `O fato número ${n} sobre a listagem.`,
  fonte: `${repo}/app/F${n}.php:3`
})

const c20 = novaCasa()
const s20 = await registrar(c20, { documentar: [fato(1), fato(2)] })
ok(
  'documentar em lista: um pedido com dois itens numerados, fato e prova sem o repositório, aceito pelo validarPedido',
  s20.ok === true &&
    fila.length === 1 &&
    j(fila[0].pedido.itens.map((i) => [i.id, i.prova])) ===
      j([
        ['R1-1', 'app/F1.php:3'],
        ['R1-2', 'app/F2.php:3']
      ]) &&
    P.validarPedido(fila[0].pedido).ok === true &&
    s20.itensNaDocumentacao === 2 &&
    s20.documentacao.pedido === 'pedido-1',
  j([s20, fila])
)
ok(
  'documentar em lista: o registro guarda a lista e a leitura junta o slug do pedido em cada fato',
  j(
    TRM.lerTrabalhos({ home: c20, apelido: 'rein' })[0].documentar.map((d) => [d.fato, d.pedido])
  ) ===
    j([
      [fato(1).fato, 'pedido-1'],
      [fato(2).fato, 'pedido-1']
    ])
)

fila.length = 0
const c21 = novaCasa()
const pend = T.criarTask({
  home: c21,
  apelido: 'rein',
  titulo: 'Uma sobra',
  origem: { tipo: 'chat' },
  pendencia: true
})
const s21 = await registrar(c21, {
  decisoes: [decisao, { ...decisao, texto: 'O Core não muda', fonte: 'Core/app/Y.php' }],
  pendencias: [pend.task.id, pend.task.id]
})
const reg21 = TRM.lerTrabalhos({ home: c21, apelido: 'rein' })[0]
const hoje = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric'
}).format(new Date(reg21.em))
ok(
  'decisões: um pedido por repositório e o fato termina pela origem, com a data de Brasília',
  s21.ok === true &&
    fila.length === 2 &&
    fila[0].so === 'Ctrle7Api' &&
    fila[1].so === 'Core' &&
    fila[0].pedido.itens[0].fato ===
      `Ordem sem cliente continua aparecendo na listagem (decisão de Jean, card 22685, ${hoje})` &&
    fila[1].pedido.itens[0].fato === `O Core não muda (decisão de Jean, card 22685, ${hoje})` &&
    fila.every((f) => P.validarPedido(f.pedido).ok),
  j(fila)
)
ok(
  'a origem usa o dia de Brasília e não o de UTC',
  TRM.fatoDaDecisao({ texto: 'X.', quem: 'Jean' }, '22685', new Date('2026-12-28T01:00:00Z')) ===
    'X (decisão de Jean, card 22685, 27/12/2026)'
)
ok(
  'decisões e pendências no registro (ids sem repetir) e na resposta',
  j(reg21.decisoes.map((d) => [d.texto, d.quem, d.fonte, d.pedido])) ===
    j([
      [decisao.texto, 'Jean', decisao.fonte, 'pedido-1'],
      ['O Core não muda', 'Jean', 'Core/app/Y.php', 'pedido-2']
    ]) &&
    j(reg21.pendencias) === j([pend.task.id]) &&
    j(s21.pendencias) === j([pend.task.id]) &&
    s21.itensNaDocumentacao === 2 &&
    j(s21.documentacao.pedidos) === j(['pedido-1', 'pedido-2']),
  j([reg21, s21])
)
const leitor = M.criarServidor(L.ferramentasDeLeitura({ casa: c21 }))
const lido = JSON.parse(
  (
    await leitor.atender({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'trabalhos_rapidos', arguments: { projeto: 'rein' } }
    })
  ).result.content[0].text
)
ok(
  'trabalhos_rapidos devolve decisoes e pendencias',
  lido.trabalhos[0].decisoes.length === 2 &&
    lido.trabalhos[0].decisoes[0].quem === 'Jean' &&
    j(lido.trabalhos[0].pendencias) === j([pend.task.id]),
  j(lido)
)

// recusas: nada de registro nem de pedido
fila.length = 0
const c22 = novaCasa()
for (const [nome, extra, esperado] of [
  ['pendência que não existe', { pendencias: ['P999'] }, /P999/],
  ['pendência em forma errada', { pendencias: ['T1'] }, /pendencias:/],
  [
    'decisão sem quem',
    { decisoes: [{ texto: 'Fica assim.', fonte: decisao.fonte }] },
    /decisoes, item 1/
  ],
  ['decisão com chave a mais', { decisoes: [{ ...decisao, x: '1' }] }, /decisoes, item 1/],
  [
    'decisão de repositório alheio',
    { decisoes: [{ ...decisao, fonte: 'Outro/a.php' }] },
    /decisoes, item 1.*não é um repositório/
  ],
  [
    'decisão que não cabe com a origem',
    { decisoes: [{ ...decisao, texto: 'x'.repeat(1180) }] },
    /1200/
  ],
  ['mais de 8 decisões', { decisoes: Array(9).fill(decisao) }, /no máximo 8/],
  ['mais de 6 fatos', { documentar: Array.from({ length: 7 }, (_, i) => fato(i)) }, /no máximo 6/],
  ['lista de fatos com fonte de fora', { documentar: [fato(1)], fonte: 'Core/a.php' }, /fonte:/],
  [
    '13 itens do mesmo repositório',
    { documentar: Array.from({ length: 6 }, (_, i) => fato(i)), decisoes: Array(7).fill(decisao) },
    /13 itens.*12/
  ]
]) {
  const r = await registrar(c22, extra)
  ok(
    `${nome}: recusa sem gravar nada`,
    r.ok === false &&
      esperado.test(r.erro) &&
      /Nada foi gravado/.test(r.erro) &&
      !existsSync(arquivo(c22)) &&
      fila.length === 0,
    j(r)
  )
}
const semCard = M.criarServidor(E.ferramentasDeEscrita({ casa: c22, ...deps7 }))
const rsc = await semCard.atender({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: {
    name: 'Registrar_Trabalho',
    arguments: {
      projeto: 'rein',
      assunto: base.assunto,
      conclusao: base.conclusao,
      decisoes: [decisao]
    }
  }
})
ok(
  'decisões sem card (pela ferramenta): recusa',
  rsc.result.isError === true &&
    /exigem o `card`/.test(rsc.result.content[0].text) &&
    !existsSync(arquivo(c22)),
  j(rsc)
)
const s23 = await registrar(novaCasa(), {
  documentar: Array.from({ length: 6 }, (_, i) => fato(i)),
  decisoes: Array(6).fill(decisao)
})
ok(
  '12 itens do mesmo repositório passam, num pedido só',
  s23.ok === true && s23.itensNaDocumentacao === 12 && fila.length === 1,
  j(s23)
)

// Projeto de UM repositório: a web devolve a lista vazia e a pasta do projeto é o repositório.
const casaUnica = novaCasa()
const pastaUnica = join(raiz, 'projetos', 'dkt')
mkdirSync(join(pastaUnica, '.git'), { recursive: true })
writeFileSync(
  join(casaUnica, 'mikoshi-web', 'projetos.json'),
  j([{ apelido: 'dkt', pasta: pastaUnica }])
)
mkdirSync(join(casaUnica, 'tasks', 'dkt'), { recursive: true })
const semLista = {
  ...deps,
  fetchFn: async () => new Response(j({ git: { repositorios: [] } }), { status: 200 })
}
const doDkt = (fonte) => ({
  ...base,
  projeto: 'dkt',
  card: 'T3',
  documentar: 'A rota de ordens devolve cliente null quando a ordem não tem cliente.',
  fonte
})
const antesDaUnica = enfileiradas.length
const u1 = await R.registrarPorConta({
  home: casaUnica,
  entrada: doDkt('dkt/app/Services/X.php'),
  ...semLista
})
ok(
  'pasta única: a fonte com o nome da pasta é aceita e o pedido vai para esse repositório',
  u1.ok === true && enfileiradas.length === antesDaUnica + 1 && enfileiradas.at(-1).so === 'dkt',
  j(u1)
)
const u2 = await R.registrarPorConta({
  home: casaUnica,
  entrada: doDkt('Outro/app/X.php'),
  ...semLista
})
ok(
  'pasta única: nome errado é recusado listando o que existe',
  u2.ok === false &&
    /Os que existem: "dkt"/.test(u2.erro) &&
    enfileiradas.length === antesDaUnica + 1,
  j(u2)
)
rmSync(join(pastaUnica, '.git'), { recursive: true })
const u3 = await R.registrarPorConta({
  home: casaUnica,
  entrada: doDkt('dkt/app/X.php'),
  ...semLista
})
ok(
  'pasta sem .git e lista vazia: segue sem repositório nenhum',
  u3.ok === false && /\(nenhum\)/.test(u3.erro),
  j(u3)
)

rmSync(raiz, { recursive: true, force: true })
console.log(`\n${total - falhas}/${total} verificações passaram`)
process.exit(falhas ? 1 : 0)
