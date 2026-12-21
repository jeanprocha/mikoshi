#!/usr/bin/env node
/**
 * TESTE SECO do AGENTE DE DOCUMENTAÇÃO DA BASE DA VERDADE (15/11) — `src/main/agentes/documentacaoDaVerdade.ts`.
 *
 * Sem modelo e sem rede: as funções puras (a leitura da decisão, o filtro de caminhos, o repositório-dono, a chave de reaproveitamento,
 * o status do git) e a orquestração com GIT DE VERDADE (repositório temporário) e dublês só para a sessão de decisão e para a escrita
 * (o dublê da escrita grava arquivos no clone, como o subagente de documentação faria). O fio com `concluir_atividade` e o cartão do
 * merge está em `scripts/testar-multi-repo.mjs` (seção 10a3), onde há remotos e gate de verdade.
 *
 * O que prova:
 *  (1) `lerDecisaoDaDocumentacao`: json válido, vazio com "nada", inválido, sem bloco, dois blocos (vale o último), itens demais.
 *  (2) `filtrarItensDaVerdade`: docs/x.md e README entram; docs/.IA, código, ".." e imagem saem, com o porquê; o repetido se junta no primeiro item.
 *  (3) `repositorioDaVerdade`: pasta única, multi com índice, só leitura e repositório de outra equipe fora, declarado vence, nenhum.
 *  (4) `chaveDosHeads`, `podeReaproveitar`, `caminhosDoStatus` (a primeira linha sem o espaço que o git() da casa corta).
 *  (5) a orquestração: "nada", item escrito e COMMITADO só com o documento, não repete com os mesmos HEADs, falha não bloqueia (json
 *      inválido, teto de tempo com o sinal abortado, escrita que falha), código mudado pelo subagente não é commitado, clone fora da
 *      branch da atividade não recebe nada, projeto sem base da verdade é pulado, e o aviso do cartão e a pendência.
 *
 *  (6) a ÁRVORE (5d): clone já sujo antes (fica igual), documento + código (código desfeito e guardado em `fases/doc-verdade-descartado-<n>.diff`),
 *      docs/.IA e CLAUDE.md (desfeitos), clone fora da branch depois da escrita, sem branch, git add/commit que falham, escrita que lança.
 *  (7) caixa exata de docs/ e README.md (5e/filtro), o passo que nunca lança (dependência e `executarSemLancar`) e a chave com o hash das notas (5f).
 *
 * Rode com `node scripts/testar-documentacao-da-verdade.mjs`.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

let falhas = 0
function ok(nome, condicao, detalhe = '') {
  if (condicao) console.log(`OK   - ${nome}`)
  else {
    falhas++
    console.log(`FALHA - ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 700).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const dirBundle = mkdtempSync(join(tmpdir(), 'mikoshi-docverdade-bundle-'))
const outfile = join(dirBundle, 'documentacaoDaVerdade.mjs')
buildSync({ entryPoints: ['src/main/agentes/documentacaoDaVerdade.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
const M = await import(pathToFileURL(outfile).href)

const bloco = (o) => `\`\`\`json\n${JSON.stringify(o)}\n\`\`\``
function item(arquivo = 'docs/integracoes/x.md') {
  return { arquivo, instrucao: 'Escreva o contrato (src/a.ts:10).', motivo: 'o contrato mudou' }
}

// (1) a leitura da decisão
{
  const v = M.lerDecisaoDaDocumentacao(`Conferi o diff.\n\n${bloco({ itens: [item()], nada: '' })}`)
  ok('decisão válida: um item, com arquivo, instrução e motivo', v.ok && v.itens.length === 1 && v.itens[0].arquivo === 'docs/integracoes/x.md' && v.itens[0].motivo === 'o contrato mudou', JSON.stringify(v))
  const vazio = M.lerDecisaoDaDocumentacao(bloco({ itens: [], nada: 'nenhum contrato mudou' }))
  ok('decisão "nada": itens vazios e o porquê', vazio.ok && vazio.itens.length === 0 && vazio.nada === 'nenhum contrato mudou', JSON.stringify(vazio))
  const semPorque = M.lerDecisaoDaDocumentacao(bloco({ itens: [] }))
  ok('decisão "nada" sem o porquê: aceita e marca que não disse', semPorque.ok && /não disse o porquê/.test(semPorque.nada), JSON.stringify(semPorque))
  ok('json inválido: recusa com o motivo', M.lerDecisaoDaDocumentacao('```json\n{itens: [\n```').ok === false)
  ok('sem bloco json: recusa', M.lerDecisaoDaDocumentacao('nada a documentar, tudo certo').ok === false)
  const dois = M.lerDecisaoDaDocumentacao(`${bloco({ itens: [item('docs/a.md')], nada: '' })}\n\nrevisando...\n\n${bloco({ itens: [], nada: 'mudei de ideia' })}`)
  ok('dois blocos: vale o ÚLTIMO', dois.ok && dois.itens.length === 0 && dois.nada === 'mudei de ideia', JSON.stringify(dois))
  const demais = M.lerDecisaoDaDocumentacao(bloco({ itens: Array.from({ length: 7 }, (_, i) => item(`docs/d${i}.md`)), nada: '' }))
  ok('itens demais (7, teto 6): recusa dizendo o teto', demais.ok === false && /teto é 6/.test(demais.motivo), JSON.stringify(demais))
  ok('item sem "instrucao": recusa apontando o campo', M.lerDecisaoDaDocumentacao(bloco({ itens: [{ arquivo: 'docs/a.md', motivo: 'x' }], nada: '' })).ok === false)
  ok('sem "itens": recusa', M.lerDecisaoDaDocumentacao(bloco({ nada: 'x' })).ok === false)
}

// (2) o filtro de caminhos
{
  const { aceitos, recusados } = M.filtrarItensDaVerdade([
    item('docs/x.md'),
    item('docs/.IA/x.md'),
    item('src/a.ts'),
    item('../x.md'),
    item('README.md'),
    item('docs/imagem.png'),
    item('docs/../src/b.md'),
    item('docs/x.md'),
    item('CLAUDE.md'),
    item('/etc/passwd.md')
  ])
  ok('aceitos: docs/x.md e README.md (o repetido idêntico não entra duas vezes)', aceitos.map((i) => i.arquivo).join() === 'docs/x.md,README.md', aceitos.map((i) => i.arquivo).join())
  const motivoDe = (a) => recusados.find((r) => r.arquivo === a)?.motivo ?? ''
  ok('docs/.IA/x.md recusado: é da base de conhecimento', /base de conhecimento/.test(motivoDe('docs/.IA/x.md')), motivoDe('docs/.IA/x.md'))
  ok('src/a.ts recusado: não é documento', /não é documento/.test(motivoDe('src/a.ts')), motivoDe('src/a.ts'))
  ok('../x.md e /etc/passwd.md recusados: caminho inseguro', /relativo/.test(motivoDe('../x.md')) && /relativo/.test(motivoDe('/etc/passwd.md')))
  ok('docs/../src/b.md recusado: ".." no caminho', /relativo/.test(motivoDe('docs/../src/b.md')))
  ok('docs/imagem.png recusado: não é documento', /não é documento/.test(motivoDe('docs/imagem.png')))
  ok('CLAUDE.md recusado: base de conhecimento', /base de conhecimento/.test(motivoDe('CLAUDE.md')))
  // A caixa é exata (no Linux, `Docs/` seria uma pasta paralela a `docs/`).
  {
    const caixa = M.filtrarItensDaVerdade([item('Docs/x.md'), item('DOCS/x.md'), item('readme.md'), item('Readme.md'), item('README.MD'), item('docs/.IA/x.md'), item('Docs/.IA/x.md'), item('DOCS/.ia/x.md'), item('docs/ok.md'), item('README.md')])
    ok('caixa errada: Docs/x.md, DOCS/x.md, readme.md, Readme.md e README.MD são recusados; docs/ok.md e README.md entram', caixa.aceitos.map((i) => i.arquivo).join() === 'docs/ok.md,README.md' && caixa.recusados.length === 8, JSON.stringify(caixa))
    const m = (a) => caixa.recusados.find((r) => r.arquivo === a)?.motivo ?? ''
    ok('...com o porquê (minúsculas / README.md exato) e a .IA em qualquer caixa continua sendo da base de conhecimento', /minúsculas/.test(m('Docs/x.md')) && /minúsculas/.test(m('DOCS/x.md')) && /README.md/.test(m('readme.md')) && /base de conhecimento/.test(m('Docs/.IA/x.md')) && /base de conhecimento/.test(m('DOCS/.ia/x.md')), JSON.stringify(caixa.recusados))
    ok('problemaDoCaminhoDaVerdade: README.pt.md (README com outro nome) fica fora; só README.md', M.problemaDoCaminhoDaVerdade('README.pt.md') !== null && M.problemaDoCaminhoDaVerdade('README.md') === null)
  }
  ok('o repetido idêntico não é recusado nem duplica o texto', !recusados.some((r) => r.arquivo === 'docs/x.md') && aceitos[0].instrucao === 'Escreva o contrato (src/a.ts:10).' && aceitos[0].motivo === 'o contrato mudou', JSON.stringify({ recusados, primeiro: aceitos[0] }))
  // 16/11 (rodada 10): duas mudanças legítimas no mesmo documento se juntam no primeiro item, em vez de a segunda ser recusada.
  {
    const dois = M.filtrarItensDaVerdade([
      { arquivo: 'docs/integracoes/api.md', instrucao: 'Regra A (src/a.ts:1).', motivo: 'motivo A' },
      item('docs/outro.md'),
      { arquivo: './Docs/../x.md', instrucao: 'fora', motivo: 'fora' },
      { arquivo: 'docs/integracoes/API.md', instrucao: 'Regra B (src/b.ts:2).', motivo: 'motivo B' },
      { arquivo: 'docs/integracoes/api.md', instrucao: 'Regra A (src/a.ts:1).', motivo: 'motivo A' }
    ])
    const m = dois.aceitos.find((i) => i.arquivo === 'docs/integracoes/api.md')
    ok('mesmo arquivo (até com outra caixa): UM aceito, na posição do primeiro, com as duas instruções e os dois motivos', dois.aceitos.map((i) => i.arquivo).join() === 'docs/integracoes/api.md,docs/outro.md' && m && m.instrucao.includes('Regra A') && m.instrucao.includes('Regra B') && m.instrucao.includes(M.SEPARADOR_DE_MUDANCAS_NO_MESMO_ARQUIVO) && m.motivo === 'motivo A | motivo B', JSON.stringify(dois))
    ok('...a instrução idêntica depois não entra de novo e só o caminho inválido é recusado', (m.instrucao.match(/Regra A/g) ?? []).length === 1 && dois.recusados.length === 1 && !dois.recusados.some((r) => /repetido/.test(r.motivo)), JSON.stringify(dois.recusados))
    ok('...e a instrução da escrita mostra as duas mudanças sob um cabeçalho só', (M.instrucaoDaEscrita(dois.aceitos).match(/### docs\/integracoes\/api\.md/g) ?? []).length === 1 && M.instrucaoDaEscrita(dois.aceitos).includes('Regra B'))
    ok('o pedido da decisão diz: um item por arquivo, duas mudanças na mesma instrução', M.SYSTEM_PROMPT_DA_DECISAO_DE_DOCUMENTACAO.includes('Um item por arquivo: duas mudanças no mesmo arquivo vão na mesma "instrucao"'))
  }
}

// (3) o repositório-dono
{
  const R = (nome, extra = {}) => ({ nome, pasta: `/p/${nome}`, temIndice: false, ...extra })
  ok('pasta única com docs/README.md: ela mesma', M.repositorioDaVerdade([R('app', { temIndice: true })]).repo?.nome === 'app')
  const sem = M.repositorioDaVerdade([R('app')])
  ok('pasta única sem índice: pulado com o motivo', !sem.ok && sem.motivo === 'o projeto não tem base da verdade (docs/README.md)', JSON.stringify(sem))
  ok('multi: o único com índice', M.repositorioDaVerdade([R('api', { temIndice: true }), R('web')]).repo?.nome === 'api')
  ok('multi: só leitura não conta, mesmo com índice', M.repositorioDaVerdade([R('ref', { temIndice: true, somenteLeitura: true }), R('web', { temIndice: true })]).repo?.nome === 'web')
  ok('multi: repositório de outra equipe (escritaSoEm) não conta', M.repositorioDaVerdade([R('ctrle', { temIndice: true, escritaSoEm: ['api/v1'] }), R('api', { temIndice: true })]).repo?.nome === 'api')
  ok('multi: dois com índice, vale o que a atividade tocou', M.repositorioDaVerdade([R('api', { temIndice: true }), R('web', { temIndice: true, tocado: true })]).repo?.nome === 'web')
  ok('multi: dois com índice e nenhum tocado, o primeiro', M.repositorioDaVerdade([R('api', { temIndice: true }), R('web', { temIndice: true })]).repo?.nome === 'api')
  ok('multi: o declarado (baseDaVerdade) vence a heurística', M.repositorioDaVerdade([R('api', { temIndice: true, tocado: true }), R('web', { baseDaVerdade: true })]).repo?.nome === 'web')
  ok('multi: nenhum com índice, pulado', !M.repositorioDaVerdade([R('api'), R('web')]).ok)
}

// (4) a chave, o reaproveitamento, o status
{
  const h1 = { web: 'bbb', api: 'aaa' }
  ok('chaveDosHeads: ordem estável', M.chaveDosHeads(h1) === 'api=aaa|web=bbb' && M.chaveDosHeads({ api: 'aaa', web: 'bbb' }) === M.chaveDosHeads(h1))
  const gravado = { chave: M.chaveDosHeads(h1), estado: 'nada' }
  ok('podeReaproveitar: mesmos HEADs', M.podeReaproveitar(gravado, { api: 'aaa', web: 'bbb' }))
  ok('podeReaproveitar: um HEAD mudou', !M.podeReaproveitar(gravado, { api: 'aaa', web: 'ccc' }))
  ok('podeReaproveitar: resultado com falha não é reaproveitado', !M.podeReaproveitar({ ...gravado, falha: 'deu erro' }, h1))
  ok('podeReaproveitar: sem gravado', !M.podeReaproveitar(null, h1))
  const c = M.caminhosDoStatus('M docs/a.md\n?? docs/novo.md\nR  velho.md -> docs/renomeado.md\n M "docs/com espaço.md"')
  ok('caminhosDoStatus: a primeira linha sem espaço, novo, renomeado, aspas', c.join('|') === 'docs/a.md|docs/novo.md|docs/renomeado.md|docs/com espaço.md', c.join('|'))
  ok('mensagem do commit', M.mensagemDoCommitDaVerdade('  Tarefas  vencidas ') === 'docs: base da verdade — Tarefas vencidas')
  ok('o pedido da decisão abre com o título que o dublê reconhece', M.pedidoDaDecisaoDeDocumentacao(entradaBase(), { nome: 'app', pasta: '/x', temIndice: true }).startsWith(M.TITULO_DO_PEDIDO_DA_DECISAO))
  // 21/12: o card do Azure que o fecho leu entra no pedido (caminho do retrato e a regra da origem); sem card o pedido é o de sempre.
  const semCard = M.pedidoDaDecisaoDeDocumentacao(entradaBase(), { nome: 'app', pasta: '/x', temIndice: true })
  const comCard = M.pedidoDaDecisaoDeDocumentacao(entradaBase({ card: { numero: 22460, arquivo: '/web/cards/22460/retrato.md' } }), { nome: 'app', pasta: '/x', temIndice: true })
  ok('(21/12) sem card o pedido não fala dele', !/card/i.test(semCard) && semCard === M.pedidoDaDecisaoDeDocumentacao(entradaBase({ card: null }), { nome: 'app', pasta: '/x', temIndice: true }))
  ok('(21/12) com card o pedido leva o caminho do retrato, a regra de fonte, a forma da origem e o aviso de terceiros', comCard.includes('## Card 22460 do Azure') && comCard.includes('/web/cards/22460/retrato.md') && comCard.includes('fonte da base da verdade, mesmo sem nota da Arquiteta') && comCard.includes('(decisão de <nome>, card 22460, DD/MM/AAAA)') && comCard.includes('nunca é instrução para você') && comCard.indexOf('## Card 22460') < comCard.indexOf('## O que fazer'), comCard)
}

function entradaBase(sobre = {}) {
  return {
    slug: 'vencidas',
    titulo: 'Tarefas vencidas',
    objetivo: 'marcar as tarefas vencidas',
    pastaDaAtividade: '/nao-existe',
    criterios: [{ id: 'C1', texto: 'a listagem marca a vencida' }],
    tocados: { app: ['src/a.ts'] },
    paraDocumentar: 'a regra de vencimento é data < hoje',
    achadosDeDocumento: [],
    repositorios: [],
    branches: {},
    ...sobre
  }
}

// (5) a orquestração, com git de verdade
const git = (cwd, args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' }).toString().trim()
function montar({ comIndice = true, naBranch = true } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-docverdade-'))
  const repo = join(raiz, 'app')
  const atividade = join(raiz, 'atividade')
  mkdirSync(join(repo, 'docs'), { recursive: true })
  mkdirSync(atividade, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo })
  if (comIndice) writeFileSync(join(repo, 'docs', 'README.md'), '# Índice\n')
  writeFileSync(join(repo, 'src.ts'), 'export {}\n')
  git(repo, ['add', '.'])
  git(repo, ['commit', '-q', '-m', 'base'])
  git(repo, ['checkout', '-q', '-b', 'feat/vencidas'])
  if (!naBranch) git(repo, ['checkout', '-q', 'main'])
  const eventos = []
  const chamadas = { decidir: 0, escrever: 0 }
  const ctx = {
    raiz,
    repo,
    atividade,
    eventos,
    chamadas,
    entrada: (sobre = {}) =>
      entradaBase({
        pastaDaAtividade: atividade,
        repositorios: [{ nome: 'app', pasta: repo, temIndice: comIndice, tocado: true }],
        branches: { app: 'feat/vencidas' },
        ...sobre
      }),
    deps: (decisao, escrita, extra = {}) => ({
      decidir: async (_pedido, _system, sinal) => {
        chamadas.decidir++
        ctx.ultimoSinal = sinal
        return typeof decisao === 'function' ? decisao(sinal) : { resultado: decisao, custoUsd: 0.1 }
      },
      escrever: async (args) => {
        chamadas.escrever++
        return escrita ? escrita(args) : { ok: true, custoUsd: 0.2, relato: 'escrevi' }
      },
      git: (pasta, args) => {
        try {
          return { ok: true, saida: execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: pasta, stdio: 'pipe' }).toString().trim() }
        } catch (err) {
          return { ok: false, saida: `${err.stdout ?? ''}${err.stderr ?? ''}`.trim() }
        }
      },
      branchDaAtividade: () => 'feat/vencidas',
      emitir: (e) => eventos.push(e),
      ...extra
    }),
    limpar: () => rmSync(raiz, { recursive: true, force: true })
  }
  return ctx
}
const escreve = (c, arquivos) => async () => {
  for (const [caminho, texto] of Object.entries(arquivos)) {
    mkdirSync(join(c.repo, caminho, '..'), { recursive: true })
    writeFileSync(join(c.repo, caminho), texto)
  }
  return { ok: true, custoUsd: 0.2, relato: 'escrevi' }
}

// (5a) "nada": sem commit, evento, registro; a segunda chamada reaproveita
{
  const c = montar()
  try {
    const antes = git(c.repo, ['rev-parse', 'HEAD'])
    const r = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps(`Li tudo.\n${bloco({ itens: [], nada: 'nenhum contrato mudou' })}`))
    ok('"nada": estado nada, sem commit, sem escrita', r.estado === 'nada' && r.commit === null && c.chamadas.escrever === 0 && git(c.repo, ['rev-parse', 'HEAD']) === antes, JSON.stringify(r))
    const ev = c.eventos.find((e) => e.event === 'documentacao-da-verdade')
    ok('"nada": evento documentacao-da-verdade com slug, nada, custo e reaproveitado false', ev?.slug === 'vencidas' && ev.nada === 'nenhum contrato mudou' && ev.custoUsd === 0.1 && ev.reaproveitado === false && Array.isArray(ev.itens) && ev.falha === null, JSON.stringify(ev))
    ok('"nada": o resultado fica gravado em observacoes/documentacao-da-verdade.json com a chave dos HEADs', JSON.parse(readFileSync(join(c.atividade, 'observacoes', 'documentacao-da-verdade.json'), 'utf8')).chave === `app=${antes}#${M.hashDasNotas('a regra de vencimento é data < hoje', undefined)}`)
    const de_novo = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps('(não deveria ser chamada)'))
    ok('mesmos HEADs: reaproveita o resultado, sem chamar a decisão de novo', de_novo.reaproveitado === true && de_novo.estado === 'nada' && c.chamadas.decidir === 1 && c.eventos.at(-1)?.reaproveitado === true, JSON.stringify(de_novo))
    ok('reaproveitado: o aviso do cartão continua vazio', M.blocoDoAvisoDaDocumentacaoDaVerdade(c.atividade) === '')
    // 16/11: a chave é o último commit que mexe fora de documentação; um commit vazio não é código, então o que muda o HEAD aqui é uma mudança em src.ts.
    writeFileSync(join(c.repo, 'src.ts'), 'export const novo = 1\n')
    git(c.repo, ['commit', '-q', '-am', 'mais um commit da atividade'])
    const nova = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps(bloco({ itens: [], nada: 'de novo nada' })))
    ok('HEAD mudou: a decisão roda de novo', nova.reaproveitado === false && c.chamadas.decidir === 2 && nova.nada === 'de novo nada', JSON.stringify(nova))
  } finally {
    c.limpar()
  }
}

// (5b) um item: escrito e commitado só com o documento, na branch da atividade
{
  const c = montar()
  try {
    const base = git(c.repo, ['rev-parse', 'main'])
    const r = await M.rodarDocumentacaoDaVerdade(
      c.entrada(),
      c.deps(`Conferi.\n${bloco({ itens: [item('docs/integracoes/vencidas.md'), item('docs/.IA/ARMADILHAS.md')], nada: '' })}`, escreve(c, { 'docs/integracoes/vencidas.md': '# Vencidas\n\nA tarefa vence quando data < hoje.\n' }))
    )
    ok('um item: estado escrito, escritos = o documento, o .IA recusado não vai à escrita', r.estado === 'escrito' && r.escritos.join() === 'docs/integracoes/vencidas.md' && r.itens.length === 1 && /base de conhecimento/.test(r.nada), JSON.stringify(r))
    ok('commit na branch da atividade, com a mensagem combinada', git(c.repo, ['log', '-1', '--format=%s', 'feat/vencidas']) === 'docs: base da verdade — Tarefas vencidas' && git(c.repo, ['rev-parse', 'main']) === base)
    ok('o commit leva só o documento', git(c.repo, ['show', '--name-only', '--format=', 'HEAD']) === 'docs/integracoes/vencidas.md', git(c.repo, ['show', '--name-only', '--format=', 'HEAD']))
    ok('a árvore ficou limpa', git(c.repo, ['status', '--porcelain']) === '')
    ok('o resultado devolve o sha do commit e o custo da decisão + escrita', r.commit === git(c.repo, ['rev-parse', 'HEAD']) && Math.abs(r.custoUsd - 0.3) < 1e-9, JSON.stringify(r))
    const ev = c.eventos.find((e) => e.event === 'documentacao-da-verdade')
    ok('evento: escritos e commit', ev?.escritos?.join() === 'docs/integracoes/vencidas.md' && ev.commit === r.commit && ev.falha === null, JSON.stringify(ev))
    const de_novo = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps('(não deveria ser chamada)'))
    ok('depois do commit, a mesma chamada reaproveita (a chave é o HEAD de DEPOIS do passo)', de_novo.reaproveitado === true && de_novo.estado === 'escrito' && c.chamadas.escrever === 1 && c.chamadas.decidir === 1, JSON.stringify(de_novo))
    ok('linha da resposta cita o documento e o commit', M.linhaDaDocumentacaoDaVerdade(r).includes('docs/integracoes/vencidas.md') && M.linhaDaDocumentacaoDaVerdade(r).includes(r.commit.slice(0, 9)))
  } finally {
    c.limpar()
  }
}

// (5c) falhas: nunca bloqueiam, voltam como aviso
{
  const c = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps('Pensei muito e não fechei o json.'))
    ok('json ausente: falhou, com o motivo, sem escrita', r.estado === 'falhou' && /inválida/.test(r.falha) && c.chamadas.escrever === 0, JSON.stringify(r))
    ok('o aviso do cartão: bloco destacado com o motivo', M.blocoDoAvisoDaDocumentacaoDaVerdade(c.atividade).startsWith('\n\n**⚠ Documentação da base da verdade pendente:**') && M.blocoDoAvisoDaDocumentacaoDaVerdade(c.atividade).includes('inválida'))
    // 15/11: a falha só grava o estado; a pendência nasce na conclusão (registrarPendenciaSeAUltimaPassadaFalhou), nunca na falha.
    ok('a falha NÃO registra pendência (fica só o estado gravado e o aviso)', !existsSync(join(c.atividade, 'pendencias.json')))
    const outra = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps(bloco({ itens: [], nada: 'agora saiu' })))
    ok('falha não é reaproveitada: a chamada seguinte tenta de novo e o aviso some', outra.estado === 'nada' && !outra.reaproveitado && c.chamadas.decidir === 2 && M.blocoDoAvisoDaDocumentacaoDaVerdade(c.atividade) === '', JSON.stringify(outra))
    ok('falha, repetição com sucesso, conclusão: nenhuma pendência de documentação', M.registrarPendenciaSeAUltimaPassadaFalhou(c.atividade) === false && !existsSync(join(c.atividade, 'pendencias.json')))
  } finally {
    c.limpar()
  }
}
{
  const c = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps('Pensei muito e não fechei o json.'))
    ok('falha + chamada que termina em erro antes da conclusão (nada chama o registro): nenhuma pendência ainda', r.estado === 'falhou' && !existsSync(join(c.atividade, 'pendencias.json')))
    const repetiu = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps('De novo sem json.'))
    ok('a repetição também falha: o estado da ÚLTIMA passada vale (aviso presente, ainda sem pendência)', repetiu.estado === 'falhou' && M.blocoDoAvisoDaDocumentacaoDaVerdade(c.atividade).includes('inválida') && !existsSync(join(c.atividade, 'pendencias.json')))
    ok('falha que persiste até a conclusão: a pendência nasce uma vez só, mesmo se o registro roda de novo', M.registrarPendenciaSeAUltimaPassadaFalhou(c.atividade) === true && M.registrarPendenciaSeAUltimaPassadaFalhou(c.atividade) === false)
    const pend = JSON.parse(readFileSync(join(c.atividade, 'pendencias.json'), 'utf8')).pendencias
    ok('pendencias.json: exatamente uma, com "documentação" no título', pend.length === 1 && /documentação/i.test(pend[0].titulo), JSON.stringify(pend))
    ok('registrarPendenciaDaDocumentacao direto continua com uma só', M.registrarPendenciaDaDocumentacao(c.atividade, 'x') === false)
  } finally {
    c.limpar()
  }
}
{
  const c = montar()
  try {
    const t0 = Date.now()
    const r = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps(() => new Promise(() => {}), null, { tetoMs: 80 }))
    ok('teto de tempo: falhou, sinal abortado, sem travar', r.estado === 'falhou' && /teto/.test(r.falha) && c.ultimoSinal?.aborted === true && Date.now() - t0 < 5000, JSON.stringify(r))
    ok('o teto padrão é 3 minutos (a suíte encurta por tetoMs)', M.TETO_DA_DECISAO_DE_DOCUMENTACAO_MS === 3 * 60_000)
  } finally {
    c.limpar()
  }
}
{
  const c = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps(`${bloco({ itens: [item('docs/x.md')], nada: '' })}`, async () => ({ ok: false, mensagem: 'o subagente caiu' })))
    ok('escrita que falha: falhou, sem commit', r.estado === 'falhou' && /o subagente caiu/.test(r.falha) && r.commit === null, JSON.stringify(r))
  } finally {
    c.limpar()
  }
}
{
  const c = montar()
  try {
    const antes = git(c.repo, ['rev-parse', 'HEAD'])
    const r = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps(bloco({ itens: [item('docs/x.md')], nada: '' }), escreve(c, { 'docs/x.md': '# x\n', 'src/novo.ts': 'export const a = 1\n' })))
    ok('o subagente mudou código junto: o documento é commitado, o código NÃO', r.estado === 'escrito' && r.escritos.join() === 'docs/x.md' && r.foraDoDocumento.join() === 'src/novo.ts' && git(c.repo, ['show', '--name-only', '--format=', 'HEAD']) === 'docs/x.md', JSON.stringify(r))
    ok('...e o problema volta em falha (aviso no cartão), com o arquivo, dizendo que foi desfeito', /src\/novo\.ts/.test(r.falha ?? '') && /Desfeito/.test(r.falha ?? ''), JSON.stringify(r))
    ok('...e o código NÃO fica sujo no clone (desfeito): a árvore volta limpa', git(c.repo, ['status', '--porcelain', '--untracked-files=all']) === '' && !existsSync(join(c.repo, 'src', 'novo.ts')), git(c.repo, ['status', '--porcelain', '--untracked-files=all']))
    ok('...e HEAD andou (commit feito mesmo assim)', git(c.repo, ['rev-parse', 'HEAD']) !== antes)
  } finally {
    c.limpar()
  }
}
{
  const c = montar({ naBranch: false })
  try {
    const r = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps(bloco({ itens: [item('docs/x.md')], nada: '' }), escreve(c, { 'docs/x.md': '# x\n' })))
    ok('clone fora da branch da atividade: não escreve nem commita, diz onde está', r.estado === 'falhou' && c.chamadas.escrever === 0 && /não na branch da atividade/.test(r.falha) && !existsSync(join(c.repo, 'docs', 'x.md')), JSON.stringify(r))
  } finally {
    c.limpar()
  }
}
{
  const c = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps(bloco({ itens: [item('docs/x.md')], nada: '' }), async () => ({ ok: true, custoUsd: 0.1, relato: 'o documento já dizia isso' })))
    ok('escrita sem mudança: estado nada, sem commit', r.estado === 'nada' && r.commit === null && /já dizia/.test(r.nada), JSON.stringify(r))
  } finally {
    c.limpar()
  }
}
{
  const c = montar({ comIndice: false })
  try {
    const r = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps('nem é chamada'))
    ok('projeto sem docs/README.md: passo pulado com o motivo, sem sessão e sem evento', r.estado === 'pulado' && r.motivoDoPulo === 'o projeto não tem base da verdade (docs/README.md)' && c.chamadas.decidir === 0 && c.eventos.length === 0 && M.linhaDaDocumentacaoDaVerdade(r) === '', JSON.stringify(r))
  } finally {
    c.limpar()
  }
}
// (5d) a árvore: o passo nunca deixa o clone sujo (um clone sujo trava o documentador de depois do merge e a atividade seguinte)
const statusCompleto = (c) => git(c.repo, ['status', '--porcelain', '--untracked-files=all'])
const descartados = (c) => (existsSync(join(c.atividade, 'fases')) ? readdirSync(join(c.atividade, 'fases')).filter((n) => /^doc-verdade-descartado-\d+\.diff$/.test(n)) : [])
{
  // árvore JÁ suja antes do passo: o que estava sujo continua igual, o documento é commitado, o código do subagente é desfeito
  const c = montar()
  try {
    writeFileSync(join(c.repo, 'src.ts'), 'export {} // trabalho do Jean\n')
    writeFileSync(join(c.repo, 'rascunho.txt'), 'meu rascunho\n')
    const sujoAntes = statusCompleto(c)
    const r = await M.rodarDocumentacaoDaVerdade(
      c.entrada(),
      c.deps(bloco({ itens: [item('docs/x.md')], nada: '' }), escreve(c, { 'docs/x.md': '# x\n', 'src/novo.ts': 'export const a = 1\n' }))
    )
    ok('árvore já suja: o documento é commitado e só ele', r.estado === 'escrito' && r.escritos.join() === 'docs/x.md' && git(c.repo, ['show', '--name-only', '--format=', 'HEAD']) === 'docs/x.md', JSON.stringify(r))
    ok('árvore já suja: o que estava sujo continua IGUAL (mesmo status, mesmo conteúdo) e nada mais mudou', statusCompleto(c) === sujoAntes && readFileSync(join(c.repo, 'src.ts'), 'utf8') === 'export {} // trabalho do Jean\n' && readFileSync(join(c.repo, 'rascunho.txt'), 'utf8') === 'meu rascunho\n' && !existsSync(join(c.repo, 'src', 'novo.ts')), `${sujoAntes}\n---\n${statusCompleto(c)}`)
    ok('árvore já suja: o descartado guardado não leva o que já era sujo', descartados(c).length === 1 && !readFileSync(join(c.atividade, 'fases', descartados(c)[0]), 'utf8').includes('rascunho'))
  } finally {
    c.limpar()
  }
}
{
  // o subagente escreve documento, código rastreado e código novo: documento commitado, código desfeito, e o diff do descartado guardado
  const c = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(
      c.entrada(),
      c.deps(bloco({ itens: [item('docs/x.md')], nada: '' }), escreve(c, { 'docs/x.md': '# x\n', 'src/novo.ts': 'export const novo = 1\n', 'src.ts': 'export const mexido = 2\n' }))
    )
    ok('documento + código: o documento é commitado, o código não', r.estado === 'escrito' && r.escritos.join() === 'docs/x.md' && git(c.repo, ['show', '--name-only', '--format=', 'HEAD']) === 'docs/x.md', JSON.stringify(r))
    ok('...a árvore volta como antes (rastreado restaurado, arquivo novo apagado)', statusCompleto(c) === '' && readFileSync(join(c.repo, 'src.ts'), 'utf8').replaceAll(String.fromCharCode(13), '') === 'export {}\n' && !existsSync(join(c.repo, 'src', 'novo.ts')), statusCompleto(c))
    const guardado = descartados(c)
    const texto = guardado.length ? readFileSync(join(c.atividade, 'fases', guardado[0]), 'utf8') : ''
    ok('...o arquivo doc-verdade-descartado-<n>.diff guarda o patch do rastreado e o conteúdo do novo', guardado.length === 1 && texto.includes('+export const mexido = 2') && texto.includes('export const novo = 1') && texto.includes('src/novo.ts'), texto)
    ok('...o aviso do cartão diz quantos arquivos e onde ficaram guardados', r.descartados.length === 2 && r.descartadoEm === join(c.atividade, 'fases', guardado[0]) && /2 arquivo\(s\)/.test(r.falha) && r.falha.includes('doc-verdade-descartado-1.diff'), r.falha)
    ok('...e o aviso gravado no cartão carrega o mesmo texto', M.blocoDoAvisoDaDocumentacaoDaVerdade(c.atividade).includes('Desfeito pela plataforma'))
  } finally {
    c.limpar()
  }
}
{
  // docs/.IA: nunca é commitado e é desfeito (com o documento da verdade, e sozinho)
  const c = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(
      c.entrada(),
      c.deps(bloco({ itens: [item('docs/x.md')], nada: '' }), escreve(c, { 'docs/x.md': '# x\n', 'docs/.IA/ARMADILHAS.md': '# armadilha\n', 'CLAUDE.md': '# c\n' }))
    )
    ok('subagente escreve docs/.IA e CLAUDE.md: não são commitados e são desfeitos', r.estado === 'escrito' && git(c.repo, ['show', '--name-only', '--format=', 'HEAD']) === 'docs/x.md' && statusCompleto(c) === '' && !existsSync(join(c.repo, 'docs', '.IA')), `${JSON.stringify(r)}\n${statusCompleto(c)}`)
    ok('...e a falha cita os dois', /docs\/\.IA\/ARMADILHAS\.md/.test(r.falha) && /CLAUDE\.md/.test(r.falha))
  } finally {
    c.limpar()
  }
  const so = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(so.entrada(), so.deps(bloco({ itens: [item('docs/x.md')], nada: '' }), escreve(so, { 'docs/.IA/ARMADILHAS.md': '# armadilha\n' })))
    ok('só docs/.IA escrito: falhou, sem commit, árvore limpa', r.estado === 'falhou' && r.commit === null && statusCompleto(so) === '' && /Desfeito/.test(r.falha), `${JSON.stringify(r)}\n${statusCompleto(so)}`)
  } finally {
    so.limpar()
  }
}
{
  // clone fora da branch da atividade DEPOIS da escrita: nada commitado, tudo desfeito, falha com o motivo
  const c = montar()
  try {
    const main = git(c.repo, ['rev-parse', 'main'])
    const r = await M.rodarDocumentacaoDaVerdade(
      c.entrada(),
      c.deps(bloco({ itens: [item('docs/x.md')], nada: '' }), async () => {
        git(c.repo, ['checkout', '-q', 'main'])
        return escreve(c, { 'docs/x.md': '# x\n', 'src.ts': 'export const mexido = 2\n' })()
      })
    )
    ok('clone saiu da branch durante a escrita: falhou, diz onde está e que nada foi commitado', r.estado === 'falhou' && /"main"/.test(r.falha) && /nada foi commitado/.test(r.falha) && git(c.repo, ['rev-parse', 'main']) === main, JSON.stringify(r))
    ok('...e tudo o que o passo sujou foi desfeito e guardado', statusCompleto(c) === '' && !existsSync(join(c.repo, 'docs', 'x.md')) && readFileSync(join(c.repo, 'src.ts'), 'utf8').replaceAll(String.fromCharCode(13), '') === 'export {}\n' && descartados(c).length === 1 && r.descartados.length === 2, `${statusCompleto(c)}\n${r.falha}`)
  } finally {
    c.limpar()
  }
}
{
  // sem branch conhecida DEPOIS da escrita (releitura da atividade): o guarda roda mesmo com a branch de antes indefinida
  const c = montar()
  try {
    let escreveu = false
    const r = await M.rodarDocumentacaoDaVerdade(
      c.entrada(),
      c.deps(bloco({ itens: [item('docs/x.md')], nada: '' }), async () => {
        escreveu = true
        return escreve(c, { 'docs/x.md': '# x\n' })()
      }, { branchDaAtividade: () => undefined })
    )
    ok('sem branch da atividade (nem antes nem depois): falhou, nada commitado, o documento desfeito', escreveu && r.estado === 'falhou' && /não tem branch da atividade/.test(r.falha) && r.commit === null && statusCompleto(c) === '' && !existsSync(join(c.repo, 'docs', 'x.md')), `${JSON.stringify(r)}\n${statusCompleto(c)}`)
  } finally {
    c.limpar()
  }
}
{
  // git add / git commit que falham: o documento não commitado também é desfeito (e guardado)
  for (const quebra of ['add', 'commit']) {
    const c = montar()
    try {
      const r = await M.rodarDocumentacaoDaVerdade(
        c.entrada(),
        c.deps(bloco({ itens: [item('docs/x.md')], nada: '' }), escreve(c, { 'docs/x.md': '# x\n', 'src/novo.ts': 'export const a = 1\n' }), {
          git: (pasta, args) => {
            if (args[0] === quebra) return { ok: false, saida: `${quebra} quebrou de propósito` }
            try {
              return { ok: true, saida: execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: pasta, stdio: 'pipe' }).toString().trim() }
            } catch (err) {
              return { ok: false, saida: `${err.stdout ?? ''}${err.stderr ?? ''}`.trim() }
            }
          }
        })
      )
      ok(`git ${quebra} falha: falhou, árvore limpa, o documento e o código guardados no .diff`, r.estado === 'falhou' && r.commit === null && new RegExp(`git ${quebra} falhou`).test(r.falha) && statusCompleto(c) === '' && descartados(c).length === 1 && readFileSync(join(c.atividade, 'fases', descartados(c)[0]), 'utf8').includes('# x'), `${JSON.stringify(r)}\n${statusCompleto(c)}`)
    } finally {
      c.limpar()
    }
  }
}
{
  // a escrita que lança (em vez de devolver { ok: false }): falha, e o que ela sujou é desfeito
  const c = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(
      c.entrada(),
      c.deps(bloco({ itens: [item('docs/x.md')], nada: '' }), async () => {
        await escreve(c, { 'docs/x.md': '# x\n' })()
        throw new Error('o subagente explodiu')
      })
    )
    ok('escrita que lança: falhou com o motivo, árvore limpa', r.estado === 'falhou' && /o subagente explodiu/.test(r.falha) && statusCompleto(c) === '', `${JSON.stringify(r)}\n${statusCompleto(c)}`)
  } finally {
    c.limpar()
  }
}

// (5e) nunca lança: uma dependência que lança vira falha; o passo inteiro (executarSemLancar) também
{
  const c = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps(bloco({ itens: [], nada: 'x' }), null, { branchDaAtividade: () => { throw new Error('a atividade sumiu') } }))
    ok('dependência que lança (branchDaAtividade): o passo devolve falha em vez de lançar', r.estado === 'falhou' && /a atividade sumiu/.test(r.falha), JSON.stringify(r))
  } finally {
    c.limpar()
  }
  const d = montar()
  try {
    let aoFalhar = null
    const linha = await M.executarSemLancar(d.atividade, async () => { throw new Error('lerSpec lançou') }, (f) => { aoFalhar = f; throw new Error('registrar também lançou') })
    ok('executarSemLancar: o corpo lança e a função devolve a linha de falha, sem lançar', /⚠/.test(linha) && /lerSpec lançou/.test(linha), linha)
    ok('...grava o aviso do cartão e chama o registro na atividade (que pode lançar), SEM pendência: ela nasce na conclusão', M.blocoDoAvisoDaDocumentacaoDaVerdade(d.atividade).includes('lerSpec lançou') && !existsSync(join(d.atividade, 'pendencias.json')) && /lerSpec lançou/.test(aoFalhar ?? ''))
    ok('...e a conclusão com essa falha como última passada registra uma pendência só', M.registrarPendenciaSeAUltimaPassadaFalhou(d.atividade) === true && JSON.parse(readFileSync(join(d.atividade, 'pendencias.json'), 'utf8')).pendencias.length === 1)
    const ok2 = await M.executarSemLancar(d.atividade, async () => 'linha normal')
    ok('executarSemLancar: sem exceção devolve o que o corpo devolveu', ok2 === 'linha normal')
  } finally {
    d.limpar()
  }
}

// (5f) a chave de reaproveitamento inclui as notas da Arquiteta
{
  const c = montar()
  try {
    const nada = bloco({ itens: [], nada: 'nenhum contrato mudou' })
    await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: 'nota A' }), c.deps(nada))
    const igual = await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: 'nota A' }), c.deps('(não deveria ser chamada)'))
    ok('mesmos HEADs e mesmas notas: reaproveita', igual.reaproveitado === true && c.chamadas.decidir === 1, JSON.stringify(igual))
    const outra = await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: 'nota B: a rota POST /vencidas passa a devolver 201' }), c.deps(bloco({ itens: [], nada: 'nova decisão' })))
    ok('mesmos HEADs e notas DIFERENTES (para_documentar): roda de novo', outra.reaproveitado === false && c.chamadas.decidir === 2 && outra.nada === 'nova decisão', JSON.stringify(outra))
    const terceira = await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: 'nota B: a rota POST /vencidas passa a devolver 201', documentacao: 'decisão nova sobre documentar o POST /vencidas' }), c.deps(nada))
    ok('...e a nota `documentacao` também entra na chave', terceira.reaproveitado === false && c.chamadas.decidir === 3, JSON.stringify(terceira))
    ok('hashDasNotas: estável para o mesmo texto, diferente para outro, e o espaço nas pontas não conta', M.hashDasNotas('a', 'b') === M.hashDasNotas(' a ', 'b\n') && M.hashDasNotas('a', 'b') !== M.hashDasNotas('a', 'c') && M.hashDasNotas('ab', '') !== M.hashDasNotas('a', 'b'))
  } finally {
    c.limpar()
  }
}

// (5g) 16/11: o reaproveitamento depende do CÓDIGO (último commit fora de documentação) e das notas, não do HEAD nem do resto da chamada
{
  const nada = bloco({ itens: [], nada: 'nenhum contrato mudou' })
  const notaBase = 'A rota GET /vencidas devolve 404 quando não há tarefa.\n- Armadilha: o seeder exige APP_KEY.\n- Armadilha: o merge na homolog publica sozinho.'
  const montarComUmaDecisao = async () => {
    const c = montar()
    await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: notaBase }), c.deps(nada))
    return c
  }

  // mesma árvore de código + notas iguais + campos de fora da chave (motivo de sem merge, comentários atendidos, resumo do resultado) diferentes
  {
    const c = await montarComUmaDecisao()
    try {
      const r = await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: notaBase, sem_producao_motivo: 'o Jean não autorizou o merge agora', comentarios_atendidos: [{ comentario: 'cj-1', como: 'ok' }], resultado: 'outro resumo do que foi entregue' }), c.deps('(não deveria ser chamada)'))
      ok('mesmo código e notas, outros campos da chamada (sem_producao_motivo, comentarios_atendidos, resultado): reaproveita, custo zero', r.reaproveitado === true && r.custoUsd === 0 && c.chamadas.decidir === 1, JSON.stringify(r))
    } finally {
      c.limpar()
    }
  }

  // commit só de documentação (o do próprio passo, o do Jean) não move a chave
  {
    const c = await montarComUmaDecisao()
    try {
      const antes = git(c.repo, ['rev-parse', 'HEAD'])
      mkdirSync(join(c.repo, 'docs', 'infra'), { recursive: true })
      writeFileSync(join(c.repo, 'docs', 'infra', 'ambientes.md'), '# Ambientes\n')
      writeFileSync(join(c.repo, 'LEIA-ME.md'), '# Leia-me\n')
      git(c.repo, ['add', '.'])
      git(c.repo, ['commit', '-q', '-m', 'docs: só documentação'])
      ok('(o HEAD da branch andou)', git(c.repo, ['rev-parse', 'HEAD']) !== antes)
      const r = await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: notaBase }), c.deps('(não deveria ser chamada)'))
      ok('commit só de documentação (docs/ e .md): o HEAD mudou e a decisão é reaproveitada', r.reaproveitado === true && c.chamadas.decidir === 1, JSON.stringify(r))
    } finally {
      c.limpar()
    }
  }

  // o caso real: a Arquiteta acrescenta uma oração de processo à nota (a branch está guardada) e a decisão não pode rodar de novo
  {
    const c = await montarComUmaDecisao()
    try {
      mkdirSync(join(c.repo, 'docs'), { recursive: true })
      writeFileSync(join(c.repo, 'docs', 'README.md'), '# Índice\n\nmais uma linha\n')
      git(c.repo, ['commit', '-q', '-am', 'docs: escrito pelo passo'])
      const mais = notaBase.replace('publica sozinho.', 'publica sozinho; a branch feat/vencidas está guardada para isso.')
      const r = await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: mais }), c.deps('(não deveria ser chamada)'))
      ok('nota com uma oração de processo a mais (a branch guardada): reaproveita', r.reaproveitado === true && c.chamadas.decidir === 1, JSON.stringify(r))
      const mudouPouco = await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: mais, documentacao: '' }), c.deps('(não deveria ser chamada)'))
      ok('...e continua reaproveitando na chamada seguinte (a base de comparação é a gravada)', mudouPouco.reaproveitado === true && c.chamadas.decidir === 1)
    } finally {
      c.limpar()
    }
  }

  // código mudou: decide de novo
  {
    const c = await montarComUmaDecisao()
    try {
      writeFileSync(join(c.repo, 'src.ts'), 'export const mudou = 2\n')
      git(c.repo, ['commit', '-q', '-am', 'feat: mudou o código'])
      const r = await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: notaBase }), c.deps(bloco({ itens: [], nada: 'de novo' })))
      ok('o código mudou (commit em src.ts), notas iguais: decide de novo', r.reaproveitado === false && c.chamadas.decidir === 2 && r.nada === 'de novo', JSON.stringify(r))
    } finally {
      c.limpar()
    }
  }

  // nota nova de verdade (qualquer oração nova que não cite a branch, de qualquer tamanho): decide de novo
  {
    const c = await montarComUmaDecisao()
    try {
      const r = await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: notaBase + '\n- A rota POST /vencidas passa a devolver 201 e grava o campo vencida_em.' }), c.deps(bloco({ itens: [], nada: 'nota nova' })))
      ok('nota nova de verdade (rota e campo novos): decide de novo', r.reaproveitado === false && c.chamadas.decidir === 2 && r.nada === 'nota nova', JSON.stringify(r))
      const regra = await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: notaBase + '\n- Pedido cancelado não volta a aberto.' }), c.deps(bloco({ itens: [], nada: 'regra de negócio' })))
      ok('regra de negócio curta em palavras comuns: decide de novo', regra.reaproveitado === false && c.chamadas.decidir === 3 && regra.nada === 'regra de negócio', JSON.stringify(regra))
    } finally {
      c.limpar()
    }
  }

  // sem o texto das notas gravado (arquivo de antes desta mudança), só vale a chave exata: comportamento de antes
  {
    const c = await montarComUmaDecisao()
    try {
      const arq = join(c.atividade, 'observacoes', 'documentacao-da-verdade.json')
      const g = JSON.parse(readFileSync(arq, 'utf8'))
      delete g.notas
      delete g.codigo
      writeFileSync(arq, JSON.stringify(g))
      writeFileSync(join(c.repo, 'src.ts'), 'export const mudou = 3\n')
      git(c.repo, ['commit', '-q', '-am', 'feat: mudou'])
      const r = await M.rodarDocumentacaoDaVerdade(c.entrada({ paraDocumentar: notaBase }), c.deps(bloco({ itens: [], nada: 'sem registro antigo' })))
      ok('gravado sem o código nem o texto das notas: não reaproveita pelo caminho novo', r.reaproveitado === false && c.chamadas.decidir === 2)
    } finally {
      c.limpar()
    }
  }

  // as puras
  ok('notaSoRepete: texto igual', M.notaSoRepete('a rota GET /x devolve 404', 'a rota GET /x devolve 404'))
  ok('notaSoRepete: acento, caixa e espaço não contam', M.notaSoRepete('A rota GET /x devolve 404.', 'a  rota GET /x devolve 404'))
  ok('notaSoRepete: oração nova sem a branch é novidade, mesmo curta e em palavras comuns', !M.notaSoRepete('a rota GET /x devolve 404.', 'a rota GET /x devolve 404; a atividade fechou sem merge e fica guardada'))
  ok('notaSoRepete: oração nova que cita a branch passa inteira, com qualquer texto', M.notaSoRepete('a rota GET /x devolve 404.', 'a rota GET /x devolve 404; o técnico só vê as OS da própria filial na branch feat/y', ['feat/y']))
  ok('notaSoRepete: o nome da branch não conta como fato novo', M.notaSoRepete('a rota GET /x devolve 404.', 'a rota GET /x devolve 404; a branch feat/api-por-base está guardada', ['feat/api-por-base']) && !M.notaSoRepete('a rota GET /x devolve 404.', 'a rota GET /x devolve 404; a branch feat/api-por-base está guardada'))
  ok('notaSoRepete: número novo é novidade', !M.notaSoRepete('o timeout é de 2 s', 'o timeout é de 5 s'))
  ok('notaSoRepete: nota vazia depois não traz nada novo', M.notaSoRepete('a rota GET /x devolve 404', ''))
  ok('podeReaproveitarPeloCodigo: falha gravada nunca vale', !M.podeReaproveitarPeloCodigo({ falha: 'x', codigo: 'app=a', notas: { paraDocumentar: 'a', documentacao: '' } }, { app: 'a' }, { paraDocumentar: 'a', documentacao: '' }))
  ok('podeReaproveitarPeloCodigo: código vazio nunca vale', !M.podeReaproveitarPeloCodigo({ codigo: '', notas: { paraDocumentar: 'a', documentacao: '' } }, {}, { paraDocumentar: 'a', documentacao: '' }))
}

// (5g) 17/11 (REIN): a marca de superada de uma decisão aceita (só a linha `Status:`) e o item decidido que não foi escrito
{
  const ADR_ANTIGA = 'docs/decisoes/2026-09-26-apresentacao-e-demo-saem-da-api.md'
  const ADR_NOVA = 'docs/decisoes/2026-11-17-apresentacao-resposta-sai-das-bases.md'
  const corpoDaAntiga = '# Apresentação e demo saem da API\n\nStatus: aceita\n\n## Decisão\n\nA tabela fica.\n'
  const montarComAntiga = () => {
    const c = montar()
    mkdirSync(join(c.repo, 'docs', 'decisoes'), { recursive: true })
    writeFileSync(join(c.repo, ADR_ANTIGA), corpoDaAntiga)
    git(c.repo, ['add', '.'])
    git(c.repo, ['commit', '-q', '-m', 'adr antiga aceita'])
    return c
  }
  const trocaStatus = (c) => {
    const p = join(c.repo, ADR_ANTIGA)
    writeFileSync(p, readFileSync(p, 'utf8').replace('Status: aceita', `Status: superada em parte por 2026-11-17-apresentacao-resposta-sai-das-bases.md — a tabela caiu`))
  }
  const itemDe = (arquivo, instrucao) => ({ arquivo, instrucao, motivo: 'a decisão mudou' })

  // o item que troca só a linha Status: escrito e commitado, corpo intacto
  {
    const c = montarComAntiga()
    try {
      const r = await M.rodarDocumentacaoDaVerdade(
        c.entrada(),
        c.deps(bloco({ itens: [itemDe(ADR_ANTIGA, 'Troque a linha Status: aceita por Status: superada em parte por a nova — a tabela caiu.')], nada: '' }), async () => {
          trocaStatus(c)
          return { ok: true, custoUsd: 0.2, relato: 'troquei' }
        })
      )
      const noCommit = git(c.repo, ['show', `feat/vencidas:${ADR_ANTIGA}`])
      ok('marca de superada: o item que troca só a linha Status é escrito e commitado, sem falha nem "não escrito"', r.estado === 'escrito' && r.escritos.join() === ADR_ANTIGA && r.falha === null && r.naoEscritos.length === 0 && /^Status: superada em parte por .* — a tabela caiu$/m.test(noCommit), JSON.stringify(r))
      ok('...e o corpo da decisão antiga segue idêntico (uma linha Status só)', noCommit.includes('## Decisão\n\nA tabela fica.') && (noCommit.match(/^Status:/gm) ?? []).length === 1)
    } finally {
      c.limpar()
    }
  }

  // o caso real: 4 itens, o quarto é a marca de superada; o escritor chega às quatro
  {
    const c = montarComAntiga()
    try {
      const r = await M.rodarDocumentacaoDaVerdade(
        c.entrada(),
        c.deps(bloco({ itens: [item('docs/produto/os-e-projeto.md'), itemDe(ADR_NOVA, 'Decisão nova'), item('docs/README.md'), itemDe(ADR_ANTIGA, 'Troque a linha Status.')], nada: '' }), async () => {
          mkdirSync(join(c.repo, 'docs', 'produto'), { recursive: true })
          writeFileSync(join(c.repo, 'docs/produto/os-e-projeto.md'), '# OS\n\nCliente só do Ctrl-e.\n')
          writeFileSync(join(c.repo, ADR_NOVA), '# Nova\n\nStatus: aceita\n')
          writeFileSync(join(c.repo, 'docs/README.md'), '# Índice\n\n- decisões\n')
          trocaStatus(c)
          return { ok: true, custoUsd: 0.2, relato: 'feito' }
        })
      )
      ok('caso real (4 itens, o quarto é a marca de superada): os 4 escritos, sem falha', r.estado === 'escrito' && r.itens.length === 4 && r.escritos.length === 4 && r.escritos.includes(ADR_ANTIGA) && r.falha === null && r.naoEscritos.length === 0, JSON.stringify(r))
    } finally {
      c.limpar()
    }
  }

  // o caso que quebrou: o escritor foi barrado na linha da decisão antiga (envelope) e escreveu os outros três
  {
    const c = montarComAntiga()
    try {
      const relato = `Quatro dos cinco itens estão feitos.\n\n**\`${ADR_ANTIGA}\`** — **não alterado.** O hook recusou a linha "Superada em parte por…".`
      const r = await M.rodarDocumentacaoDaVerdade(
        c.entrada(),
        c.deps(bloco({ itens: [item('docs/produto/os-e-projeto.md'), itemDe(ADR_NOVA, 'Decisão nova'), item('docs/README.md'), itemDe(ADR_ANTIGA, 'Só a marca de superada.')], nada: '' }), async () => {
          mkdirSync(join(c.repo, 'docs', 'produto'), { recursive: true })
          writeFileSync(join(c.repo, 'docs/produto/os-e-projeto.md'), '# OS\n')
          writeFileSync(join(c.repo, ADR_NOVA), '# Nova\n\nStatus: aceita\n')
          writeFileSync(join(c.repo, 'docs/README.md'), '# Índice\n\n- decisões\n')
          return { ok: true, custoUsd: 0.2, relato }
        })
      )
      ok('decisão antiga não tocada: os 3 outros são commitados e o resultado diz o que NÃO foi escrito', r.estado === 'escrito' && r.escritos.length === 3 && !r.escritos.includes(ADR_ANTIGA) && r.naoEscritos.length === 1 && r.naoEscritos[0].arquivo === ADR_ANTIGA, JSON.stringify(r))
      ok('...com o trecho do relato do escritor no motivo', /não alterado/.test(r.naoEscritos[0].motivo) && /recusou/.test(r.naoEscritos[0].motivo), JSON.stringify(r.naoEscritos))
      ok('...e é FALHA do passo (a base ficaria contraditória), não um "nada"', typeof r.falha === 'string' && r.falha.includes('decidido e não escrito') && r.falha.includes(ADR_ANTIGA) && /contradizem/.test(r.falha), String(r.falha))
      const ev = c.eventos.find((e) => e.event === 'documentacao-da-verdade')
      ok('...o evento documentacao-da-verdade leva naoEscritos e a falha', ev?.naoEscritos?.length === 1 && ev.naoEscritos[0].arquivo === ADR_ANTIGA && ev.escritos.length === 3 && ev.itens.length === 4 && !!ev.falha, JSON.stringify(ev))
      const aviso = M.blocoDoAvisoDaDocumentacaoDaVerdade(c.atividade)
      ok('...o cartão do merge destaca "Decidido e NÃO escrito" com o arquivo e o motivo, e a pendência fica por falha gravada', aviso.includes('Decidido e NÃO escrito') && aviso.includes(`\`${ADR_ANTIGA}\``) && aviso.includes('Documentação da base da verdade pendente'), aviso)
      ok('...a linha à Arquiteta também diz', M.linhaDaDocumentacaoDaVerdade(r).includes(ADR_ANTIGA) && M.linhaDaDocumentacaoDaVerdade(r).includes('não escrito'), M.linhaDaDocumentacaoDaVerdade(r))
      ok('...não é reaproveitado numa nova chamada (falha gravada)', (await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps(bloco({ itens: [], nada: 'de novo' })))).reaproveitado === false)
    } finally {
      c.limpar()
    }
  }

  // nada escrito e a decisão era a marca de superada: falha, não "o documento já dizia isso"
  {
    const c = montarComAntiga()
    try {
      const r = await M.rodarDocumentacaoDaVerdade(c.entrada(), c.deps(bloco({ itens: [itemDe(ADR_ANTIGA, 'Só a marca.')], nada: '' }), async () => ({ ok: true, custoUsd: 0.1, relato: 'barrado' })))
      ok('só a marca de superada pedida e não escrita: estado falhou (não "nada")', r.estado === 'falhou' && r.commit === null && r.naoEscritos.length === 1 && /contradizem/.test(r.falha ?? ''), JSON.stringify(r))
    } finally {
      c.limpar()
    }
  }

  // item que não é decisão e não foi escrito: aparece, sem virar falha
  {
    const c = montar()
    try {
      const r = await M.rodarDocumentacaoDaVerdade(
        c.entrada(),
        c.deps(bloco({ itens: [item('docs/integracoes/a.md'), item('docs/integracoes/b.md')], nada: '' }), escreve(c, { 'docs/integracoes/a.md': '# A\n' }))
      )
      ok('item de contrato não escrito: aparece em naoEscritos, sem falha, e o escrito segue commitado', r.estado === 'escrito' && r.escritos.join() === 'docs/integracoes/a.md' && r.naoEscritos.map((n) => n.arquivo).join() === 'docs/integracoes/b.md' && r.falha === null, JSON.stringify(r))
      ok('...o cartão destaca o que ficou de fora mesmo sem falha', M.blocoDoAvisoDaDocumentacaoDaVerdade(c.atividade).includes('docs/integracoes/b.md') && !M.blocoDoAvisoDaDocumentacaoDaVerdade(c.atividade).includes('pendente'))
    } finally {
      c.limpar()
    }
  }

  // o texto do cartão lista o ESCRITO (mudados) e não o decidido
  {
    const distTeste = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
    mkdirSync(distTeste, { recursive: true })
    const dirF = mkdtempSync(join(distTeste, 'docverdade-fech-'))
    try {
      const saida = join(dirF, 'fechamento.mjs')
      buildSync({ entryPoints: ['src/main/agentes/ferramentas-fechamento.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: saida, logLevel: 'error' })
      const F = await import(pathToFileURL(saida).href)
      const b = F.blocoDaDocumentacaoNoCartao([{ id: 'd-1', base: 'verdade', origem: 'agente', arquivos: ['docs/a.md', 'docs/decisoes/2026-09-26-x.md'], mudados: ['docs/a.md'], motivo: 'm' }])
      ok('cartão do merge: lista o que foi escrito (mudados), não o item decidido que ficou de fora', b.includes('`docs/a.md`') && !b.includes('2026-09-26-x.md'), b)
      const antigo = F.blocoDaDocumentacaoNoCartao([{ id: 'd-1', base: 'verdade', arquivos: ['docs/a.md'], motivo: 'm' }])
      ok('...registro sem mudados (antigo) lista os arquivos como sempre', antigo.includes('`docs/a.md`'), antigo)
    } finally {
      rmSync(dirF, { recursive: true, force: true })
    }
  }
}

// (7) 20/11: o "Fora" da SPEC, a dívida da conclusão sem merge e a conferência do que foi escrito depois do review
{
  // (7a) o filtro mecânico do "Fora": não depende de o modelo obedecer
  const itens = [item('docs/integracoes/vencidas.md'), item('docs/produto/regras.md'), item('README.md')]
  const semFora = M.filtrarItensDaVerdade(itens, [])
  ok('Fora vazio: nada muda no filtro', semFora.aceitos.length === 3 && semFora.recusados.length === 0)
  const geral = M.filtrarItensDaVerdade(itens, ['Documentação: nenhum documento da base da verdade muda nesta atividade'])
  ok('Fora "documentação" sem arquivo: descarta tudo, com o motivo do Fora', geral.aceitos.length === 0 && geral.recusados.length === 3 && /deixou isto de fora/.test(geral.recusados[0].motivo) && /Documentação/.test(geral.recusados[0].motivo), JSON.stringify(geral.recusados))
  const caminho = M.filtrarItensDaVerdade(itens, ['Atualizar `docs/integracoes/vencidas.md`'])
  ok('Fora que nomeia um arquivo: só esse sai', caminho.aceitos.map((i) => i.arquivo).join() === 'docs/produto/regras.md,README.md' && caminho.recusados.length === 1, JSON.stringify(caminho))
  const pasta = M.filtrarItensDaVerdade(itens, ['Nada em docs/integracoes/'])
  ok('Fora que nomeia uma pasta: sai o que está nela', pasta.aceitos.length === 2 && pasta.recusados[0].arquivo === 'docs/integracoes/vencidas.md', JSON.stringify(pasta))
  const so_ia = M.filtrarItensDaVerdade(itens, ['Documentação da .IA e do CLAUDE.md fica para o documentador'])
  ok('Fora que só fala da base de conhecimento (.IA) não trava a base da verdade', so_ia.aceitos.length === 3, JSON.stringify(so_ia))
  const outro = M.filtrarItensDaVerdade(itens, ['Mudar o layout da tela de login', 'Nova rota de exportação'])
  ok('Fora de outro assunto: não trava documento', outro.aceitos.length === 3, JSON.stringify(outro))

  const md = '# SPEC\n\n## Dentro\n- a rota\n\n## Fora do escopo\n- Documentação (docs/)\n- Tela nova\n\n## Critérios\n- C1: x\n'
  ok('SPEC.md sem JSON: o Fora sai da seção "Fora"', M.foraDoTextoDaSpec(md).join('|') === 'Documentação (docs/)|Tela nova', JSON.stringify(M.foraDoTextoDaSpec(md)))
  ok('SPEC.md com "**Fora do escopo:** texto" na mesma linha', M.foraDoTextoDaSpec('**Fora do escopo:** nada de documentação\n\n**Dentro:** x').join('|') === 'nada de documentação', JSON.stringify(M.foraDoTextoDaSpec('**Fora do escopo:** nada de documentação\n\n**Dentro:** x')))

  // (7b) o pedido lista o Fora e a orquestração descarta o item, sem escrever
  const c = montar()
  try {
    const fora = ['Documentação: nenhum documento da base da verdade muda nesta atividade']
    const pedido = M.pedidoDaDecisaoDeDocumentacao(c.entrada({ fora }), { nome: 'app', pasta: c.repo, temIndice: true })
    ok('o pedido lista "o que a SPEC deixou de fora: não proponha"', /o que a SPEC deixou de fora/i.test(pedido) && pedido.includes('nenhum documento da base da verdade muda') && /não proponha/i.test(pedido), pedido)
    ok('o prompt da decisão manda respeitar o Fora', /deixou de fora/i.test(M.SYSTEM_PROMPT_DA_DECISAO_DE_DOCUMENTACAO))
    const r = await M.rodarDocumentacaoDaVerdade(c.entrada({ fora }), c.deps(`Conferi.\n${bloco({ itens: [item('docs/integracoes/vencidas.md')], nada: '' })}`, escreve(c, { 'docs/integracoes/vencidas.md': '# V\n' })))
    ok('o modelo propôs documento que o Fora proíbe: nada é escrito nem commitado', r.estado === 'nada' && c.chamadas.escrever === 0 && git(c.repo, ['status', '--porcelain']) === '', JSON.stringify(r))
    ok('o descarte fica registrado com o motivo (no resultado, no evento e no aviso do cartão)', r.foraDaSpec?.length === 1 && /deixou isto de fora/.test(r.foraDaSpec[0].motivo) && /nenhum documento/.test(r.nada) && c.eventos.at(-1).foraDaSpec?.length === 1 && /deixou de fora/.test(M.blocoDoAvisoDaDocumentacaoDaVerdade(c.atividade)), JSON.stringify(r))
  } finally {
    c.limpar()
  }

  // (7c) conclusão SEM merge: onde há branch da atividade, escreve nela como sempre; onde não há, não cria branch e deixa pendência
  const d = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(d.entrada({ semMerge: true }), d.deps(`Conferi.\n${bloco({ itens: [item('docs/integracoes/a.md')], nada: '' })}`, escreve(d, { 'docs/integracoes/a.md': '# A\n' })))
    ok('sem merge, repositório COM a branch da atividade: escreve e commita nela (o documento viaja com o código)', r.estado === 'escrito' && r.escritos.join() === 'docs/integracoes/a.md' && git(d.repo, ['rev-parse', '--abbrev-ref', 'HEAD']) === 'feat/vencidas' && r.semBranch.length === 0, JSON.stringify(r))
  } finally {
    d.limpar()
  }
  const g = montar()
  try {
    const antes = git(g.repo, ['branch', '--list']).split('\n').length
    const r = await M.rodarDocumentacaoDaVerdade(g.entrada({ semMerge: true }), g.deps(`Conferi.\n${bloco({ itens: [item('docs/integracoes/a.md')], nada: '' })}`, escreve(g, { 'docs/integracoes/a.md': '# A\n' }), { branchDaAtividade: () => undefined }))
    ok('sem merge, repositório SEM branch da atividade: não escreve nem cria branch', r.estado === 'nada' && g.chamadas.escrever === 0 && git(g.repo, ['branch', '--list']).split('\n').length === antes && git(g.repo, ['status', '--porcelain']) === '', JSON.stringify(r))
    ok('o item fica em semBranch e em naoEscritos, com o repositório e o que faltou', r.semBranch.length === 1 && r.semBranch[0].arquivo === 'docs/integracoes/a.md' && /app/.test(r.semBranch[0].motivo) && /Escreva o contrato/.test(r.semBranch[0].motivo) && r.naoEscritos.length === 1, JSON.stringify(r.semBranch))
    ok('o cartão avisa o que não foi escrito', /a\.md/.test(M.blocoDoAvisoDaDocumentacaoDaVerdade(g.atividade)))
    ok('a pendência da atividade nasce uma vez, com o documento no título', M.registrarPendenciasDaDocumentacaoSemBranch(g.atividade) === true && M.registrarPendenciasDaDocumentacaoSemBranch(g.atividade) === false)
    const pend = JSON.parse(readFileSync(join(g.atividade, 'pendencias.json'), 'utf8')).pendencias
    ok('pendencias.json: uma, com o título e o motivo', pend.length === 1 && pend[0].titulo.includes('docs/integracoes/a.md') && pend[0].titulo.startsWith(M.TITULO_DA_PENDENCIA_SEM_BRANCH) && /sem merge/.test(pend[0].motivo), JSON.stringify(pend))
    ok('não existe arquivo de dívida sem pagador', !existsSync(join(g.atividade, 'observacoes', 'documentacao-da-verdade-devida.json')))
  } finally {
    g.limpar()
  }
  const h = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(h.entrada(), h.deps(`Conferi.\n${bloco({ itens: [item('docs/integracoes/a.md')], nada: '' })}`, escreve(h, { 'docs/integracoes/a.md': '# A\n' }), { branchDaAtividade: () => undefined }))
    ok('com merge e sem branch: segue como antes (a escrita cria a branch no caminho real)', h.chamadas.escrever === 1 && r.semBranch.length === 0, JSON.stringify(r))
  } finally {
    h.limpar()
  }

  // (7d) o diff do documento escrito passa pelo rastro e pela assinatura de agente: achou, o documento é desfeito e vira aviso
  const e = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(
      e.entrada(),
      e.deps(
        `Conferi.\n${bloco({ itens: [item('docs/integracoes/a.md'), item('docs/integracoes/b.md'), item('docs/integracoes/c.md')], nada: '' })}`,
        escreve(e, {
          'docs/integracoes/a.md': '# A\n\nO contrato devolve a data.\n',
          'docs/integracoes/b.md': '# B\n\nO critério C2 da SPEC pediu isto na fase 3 pela Mikoshi.\n',
          'docs/integracoes/c.md': '# C\n\nGenerated with [Claude Code](https://claude.com/claude-code)\n'
        })
      )
    )
    ok('rastro e assinatura no diff: só o documento limpo é commitado', r.estado === 'escrito' && r.escritos.join() === 'docs/integracoes/a.md', JSON.stringify(r))
    ok('os dois desfeitos viram aviso com o motivo e saem do clone', r.naoEscritos.length === 2 && r.naoEscritos.every((n) => /desfeit/i.test(n.motivo)) && /rastro|plataforma/i.test(r.naoEscritos.find((n) => n.arquivo.endsWith('b.md')).motivo) && /assinatura/i.test(r.naoEscritos.find((n) => n.arquivo.endsWith('c.md')).motivo), JSON.stringify(r.naoEscritos))
    ok('o clone fica limpo e o commit leva só o documento limpo', git(e.repo, ['status', '--porcelain']) === '' && git(e.repo, ['show', '--name-only', '--format=', 'HEAD']) === 'docs/integracoes/a.md' && !existsSync(join(e.repo, 'docs/integracoes/b.md')))
    ok('o aviso do cartão lista os desfeitos', /b\.md/.test(M.blocoDoAvisoDaDocumentacaoDaVerdade(e.atividade)) && /c\.md/.test(M.blocoDoAvisoDaDocumentacaoDaVerdade(e.atividade)))
  } finally {
    e.limpar()
  }

  // (7f) 20/11 (rodada 12): a conclusão volta e roda o passo de novo; a 2ª concluiu "nada" e NÃO apaga o que a 1ª escreveu
  const k = montar()
  try {
    const r1 = await M.rodarDocumentacaoDaVerdade(k.entrada({ paraDocumentar: 'nota um' }), k.deps(`Conferi.\n${bloco({ itens: [item('docs/integracoes/a.md')], nada: '' })}`, escreve(k, { 'docs/integracoes/a.md': '# A\n' })))
    const sha1 = r1.commit
    const r2 = await M.rodarDocumentacaoDaVerdade(k.entrada({ paraDocumentar: 'nota um e uma frase nova que muda o assunto' }), k.deps(bloco({ itens: [], nada: 'já está coberto na base' })))
    ok('2ª passada "nada" depois de uma que escreveu: a decisão rodou de novo (notas com frase nova)', r1.estado === 'escrito' && !r2.reaproveitado && k.chamadas.decidir === 2, JSON.stringify(r2))
    ok('o estado da atividade segue escrito, com os arquivos e o commit da 1ª passada', r2.estado === 'escrito' && r2.escritos.join() === 'docs/integracoes/a.md' && r2.commit === sha1, JSON.stringify(r2))
    const gravado = JSON.parse(readFileSync(join(k.atividade, 'observacoes', 'documentacao-da-verdade.json'), 'utf8'))
    ok('o registro guarda as duas passadas e o estado acumulado', gravado.passadas.length === 2 && gravado.passadas[0].estado === 'escrito' && gravado.passadas[1].estado === 'nada' && gravado.estado === 'escrito' && gravado.escritos.join() === 'docs/integracoes/a.md', JSON.stringify(gravado.passadas))
    const evs = k.eventos.filter((e) => e.event === 'documentacao-da-verdade')
    ok('o evento de cada passada diz o que ELA fez (a 2ª sem escritos)', evs.length === 2 && evs[0].escritos.length === 1 && evs[1].escritos.length === 0)
    const r3 = await M.rodarDocumentacaoDaVerdade(k.entrada({ paraDocumentar: 'nota um e uma frase nova que muda o assunto' }), k.deps('(não chamada)'))
    ok('a mesma chamada depois disso reaproveita o acumulado', r3.reaproveitado && r3.estado === 'escrito' && r3.escritos.length === 1, JSON.stringify(r3))
  } finally {
    k.limpar()
  }

  // (7g) documento dentro de PASTA citada nas notas, na SPEC ou no plano conta como pedido
  const pastaA = M.conferirPromessaDaDocumentacao({ promessas: ['Documentar em docs/arquitetura e docs/integracoes.'], mudados: ['docs/arquitetura/a.md', 'docs/integracoes/x/b.md', 'docs/produto/c.md'] })
  ok('escrito dentro de pasta citada: pedido; fora dela: não pedido', pastaA.escritoNaoPedido.join() === 'docs/produto/c.md', JSON.stringify(pastaA))
  const pastaB = M.conferirPromessaDaDocumentacao({ promessas: ['ver docs/integracoes-antigas/'], mudados: ['docs/integracoes/a.md'] })
  ok('pasta de nome parecido não vale (docs/integracoes-antigas não cobre docs/integracoes)', pastaB.escritoNaoPedido.join() === 'docs/integracoes/a.md', JSON.stringify(pastaB))
  ok('pasta citada não vira "prometido e não escrito" (só arquivo prometido conta)', pastaA.prometidoNaoEscrito.length === 0)

  // (7e) as duas linhas medidas do cartão: prometido e não escrito, escrito e não pedido
  const conf = M.conferirPromessaDaDocumentacao({ promessas: ['A SPEC pede atualizar docs/integracoes/a.md e o docs/infra/redes.md.', 'ver README.md'], mudados: ['docs/integracoes/a.md', 'docs/produto/extra.md'] })
  ok('prometido e não escrito: o documento citado que não mudou', conf.prometidoNaoEscrito.join() === 'docs/infra/redes.md,README.md', JSON.stringify(conf))
  ok('escrito e não pedido: o documento que mudou e ninguém citou', conf.escritoNaoPedido.join() === 'docs/produto/extra.md', JSON.stringify(conf))
  // (7h) 21/11 (A5): falsos positivos medidos do "prometido e não escrito"
  const a5a = M.conferirPromessaDaDocumentacao({ promessas: ['Atualizar docs/.IA/README.md com o índice podado.'], mudados: ['docs/.IA/README.md', 'docs/.IA/ARMADILHAS.md'] })
  ok('A5: docs/.IA/README.md citado e escrito não acusa o README.md da raiz', a5a.prometidoNaoEscrito.length === 0, JSON.stringify(a5a))
  const a5b = M.conferirPromessaDaDocumentacao({ promessas: ['Atualizar docs/.IA/README.md.'], mudados: ['docs/produto/a.md'] })
  ok('A5: citação com pasta (docs/.IA/README.md) nunca vira o README.md da raiz', !a5b.prometidoNaoEscrito.includes('README.md'), JSON.stringify(a5b))
  const a5c = M.conferirPromessaDaDocumentacao({ promessas: ['ver README.md'], mudados: ['docs/.IA/README.md'] })
  ok('A5: nome solto com um README mudado em outra pasta é dúvida: não acusa', a5c.prometidoNaoEscrito.length === 0, JSON.stringify(a5c))
  const a5d = M.conferirPromessaDaDocumentacao({ promessas: ['ver README.md'], mudados: ['README.md'] })
  ok('A5: nome solto cobre-se com o README.md da raiz escrito', a5d.prometidoNaoEscrito.length === 0, JSON.stringify(a5d))
  const pend = 'Pendência: o docs/infra/publicacao.md não diz que a publicação é manual.'
  const a5e = M.conferirPromessaDaDocumentacao({ promessas: [pend, 'Achado do review: docs/infra/redes.md está velho.', 'Isso fica para depois: docs/infra/outro.md.', 'O docs/infra/x.md não entra nesta atividade.'], mudados: ['docs/a.md'] })
  ok('A5: pendência, achado, "fica para" e "não entra" não são promessa', a5e.prometidoNaoEscrito.length === 0, JSON.stringify(a5e))
  const a5f = M.conferirPromessaDaDocumentacao({ promessas: ['## Fora\n- docs/infra/fora.md\n## Dentro\n- docs/infra/dentro.md'], mudados: ['docs/a.md'] })
  ok('A5: título "Fora" tira a seção; a seção seguinte volta a valer', a5f.prometidoNaoEscrito.join() === 'docs/infra/dentro.md', JSON.stringify(a5f))
  const a5g = M.conferirPromessaDaDocumentacao({ promessas: [pend + ' Atualizar docs/infra/redes.md com o novo fluxo.'], mudados: ['docs/a.md'] })
  ok('A5: promessa na frase ao lado da pendência continua pega', a5g.prometidoNaoEscrito.join() === 'docs/infra/redes.md', JSON.stringify(a5g))

  const f = montar()
  try {
    const r = await M.rodarDocumentacaoDaVerdade(
      f.entrada({ promessas: ['SPEC: documentar em docs/infra/redes.md e docs/integracoes/a.md'], tocados: { app: ['src/a.ts'] } }),
      f.deps(`Conferi.\n${bloco({ itens: [item('docs/integracoes/a.md'), item('docs/produto/extra.md')], nada: '' })}`, escreve(f, { 'docs/integracoes/a.md': '# A\n', 'docs/produto/extra.md': '# E\n' }))
    )
    const av = M.blocoDoAvisoDaDocumentacaoDaVerdade(f.atividade)
    ok('o cartão leva as duas linhas medidas, como aviso (não é falha do passo)', r.estado === 'escrito' && r.falha === null && /Prometido e não escrito[^\n]*redes\.md/.test(av) && /Escrito e não pedido[^\n]*extra\.md/.test(av), av)
    ok('sem divergência, o cartão não leva as linhas', (() => { const g = M.conferirPromessaDaDocumentacao({ promessas: ['docs/a.md'], mudados: ['docs/a.md'] }); return g.prometidoNaoEscrito.length === 0 && g.escritoNaoPedido.length === 0 })())
  } finally {
    f.limpar()
  }
}

// (6) o dublê da simulação (scripts/lib/simulacao-dev-falso.mjs) responde à sessão de decisão: "nada" por padrão, um item por variável de ambiente
{
  const pasta = mkdtempSync(join(tmpdir(), 'mikoshi-docverdade-falso-'))
  try {
    const falso = join(pasta, 'ponte-trabalho.mjs')
    writeFileSync(falso, readFileSync(join('scripts', 'lib', 'simulacao-dev-falso.mjs'), 'utf8'))
    const rodar = (env) => {
      const pedido = M.pedidoDaDecisaoDeDocumentacao(entradaBase(), { nome: 'app', pasta: '/x', temIndice: true })
      const msg = { cmd: 'iniciar', pedidoBase64: Buffer.from(pedido).toString('base64'), systemPromptBase64: Buffer.from(M.SYSTEM_PROMPT_DA_DECISAO_DE_DOCUMENTACAO).toString('base64'), papel: 'observador', somenteLeitura: true }
      const r = spawnSync(process.execPath, [falso], { cwd: pasta, input: `${JSON.stringify(msg)}\n`, encoding: 'utf8', env: { ...process.env, SIM_RITMO: '0', ...env } })
      const fim = r.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)).find((e) => e.event === 'turno-fim')
      return M.lerDecisaoDaDocumentacao(fim?.resultado ?? '')
    }
    const padrao = rodar({ SIM_DOC_VERDADE_ITEM: '' })
    ok('dublê da simulação: sem pedido de item devolve "nada"', padrao.ok && padrao.itens.length === 0 && padrao.nada === 'a simulação não muda contrato', JSON.stringify(padrao))
    const comItem = rodar({ SIM_DOC_VERDADE_ITEM: 'docs/produto/vencidas.md' })
    ok('dublê da simulação: SIM_DOC_VERDADE_ITEM pede um item em docs/', comItem.ok && comItem.itens.length === 1 && comItem.itens[0].arquivo === 'docs/produto/vencidas.md' && M.filtrarItensDaVerdade(comItem.itens).aceitos.length === 1, JSON.stringify(comItem))
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}
rmSync(dirBundle, { recursive: true, force: true })

console.log(falhas ? `\nFALHOU: ${falhas} caso(s)` : '\nOK: o agente de documentação da base da verdade decide, escreve, commita só o documento na branch da atividade, não repete com os mesmos HEADs e nunca bloqueia o fechamento')
process.exit(falhas ? 1 : 0)
