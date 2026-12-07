#!/usr/bin/env node
/**
 * `node scripts/testar-lote-0211.mjs` — as funções puras do lote da avaliação de 02/11 (REIN, B1 e dados fictícios;
 * docs/AVALIACAO-CLIENTE-API-V1-REIN.md). Seco: nenhum modelo, nenhum git.
 *
 *  1. Rastro da plataforma (`rastros.ts`): a mensagem real do commit 4e2a17c é recusada; uma mensagem de sistema passa; no diff, só a
 *     linha ACRESCENTADA conta.
 *  2. Massa da QA: os termos saem dos relatos reais da rodada 1 (TEMAKI, ALVARO JOSÉ, os códigos); o diff que os acrescenta é pego; o
 *     termo que já existia no repositório não conta; o código casa por número inteiro (823 não casa 4823); rótulo de tela não é massa.
 *  3. Fase só de teste não pede republicação (`soMexeuEmTeste`/`ehFaseDeCodigoOk`), e fase com código continua pedindo.
 *  4. Ciclo de dependências (`cicloDeDependencias`): o caso da B1 (7 → 4 → 7) é achado; fase ok não prende ninguém.
 *  5. O comentário de um ok que pede mudança (`comentarioPedeMudanca`): o texto real do cartão de merge da B1 pede; "Aprovado pela tela."
 *     e uma observação não pedem.
 *  6. O nome padrão da branch não cita a plataforma (`branchPadraoDaAtividade`).
 *  7. A mensagem do commit do documentador de fundo (`mensagemDoCommit`) não tem trailer nem slug.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBundle = mkdtempSync(join(DIST_TESTE, 'lote-0211-'))
function bundlar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}
const R = await import(bundlar('src/main/rastros.ts', 'rastros'))
const P = await import(bundlar('src/main/publicacaoNoAr.ts', 'publicacao'))
const A = await import(bundlar('src/main/atividades.ts', 'atividades'))
const Q = await import(bundlar('src/main/arquiteta.ts', 'arquiteta'))
process.env.MIKOSHI_DOCUMENTADOR_SEM_MAIN = '1'
const D = await import(pathToFileURL(join(process.cwd(), 'ponte', 'documentador.mjs')).href)

console.log('\n(1) Rastro da plataforma')
{
  const real = 'Testes de regressão com dados reais que travaram a QA na rodada 1 (C1/C2)'
  const r = R.rastrosDaPlataforma(real)
  ok('o commit 4e2a17c tem rastro (QA, rodada 1, (C1/C2))', r.includes('QA') && r.some((x) => /rodada 1/i.test(x)) && r.some((x) => x.includes('C1')), JSON.stringify(r))
  ok('a recusa da mensagem diz o que trocar', /não fala da Mikoshi/.test(R.recusaDeMensagemComRastro(real) ?? ''))
  ok('mensagem de sistema passa', R.recusaDeMensagemComRastro('test(cliente): cliente com dois endereços sai com o principal primeiro') === null)
  ok('"Merge branch … into homolog" + título passa', R.recusaDeMensagemComRastro("Merge branch 'feat/rein-2026-11-02-x' into homolog\n\nCliente do C7 todo pela api/v1 do Ctrl-e") === null)
  ok('"Feito pela Mikoshi" é rastro', R.rastrosDaPlataforma('Feito pela Mikoshi com o ok do Jean').length === 1)
  ok('"arquiteto de software" e "agente de vendas" não são rastro', R.rastrosDaPlataforma('o arquiteto de software e o agente de vendas').length === 0)
  const diff = ['--- a/app/X.php', '+++ b/app/X.php', '@@', '-// fase 3 do plano antigo', '+// o principal vem primeiro (fase 9 da QA)', '+$x = 1;'].join('\n')
  const noDiff = R.rastrosNoDiff(diff)
  ok('no diff, só a linha acrescentada conta, com o arquivo', noDiff.length === 2 && noDiff.every((x) => x.arquivo === 'app/X.php'), JSON.stringify(noDiff))
  // 09/11: o registro dos hooks (e o temporário dele, pego no meio do `mv`) não é código — a linha real da fase 3 das armadilhas.
  const linhaDoLog = '+2026-11-07 14:49:12 | Stop | - | passa | sessão da Mikoshi: o revisor da ponte revisa'
  const comLog = ['+++ b/.claude/hooks/ultimas-execucoes.log.3719962.tmp', linhaDoLog, '+++ b/.claude/hooks/ultimas-execucoes.log', linhaDoLog,
    '+++ b/Ctrle7Api/.claude/hooks/ultimas-execucoes.log.42.tmp', linhaDoLog, '+++ b/app/Y.php', '+// sessão da Mikoshi'].join('\n')
  const doLog = R.rastrosNoCodigo(comLog)
  ok('o log dos hooks e os temporários dele não contam; o código ao lado continua contando', doLog.length === 1 && doLog[0].arquivo === 'app/Y.php', JSON.stringify(doLog))
  ok('arquivo de código com nome parecido continua contando', R.rastrosNoCodigo(['+++ b/app/ultimas-execucoes.logger.php', '+// sessão da Mikoshi'].join('\n')).length === 1)
}

console.log('\n(2) Massa da QA')
{
  const textos = [
    "Não completei a prova: testei ACIR SILVA e A. P. DA SILVA - SISTEMAS CURITIBA … achei o cliente certo: TEMAKI CURITIBA COMERCIO DE ALIMENTOS E BEBIDAS LTDA (codcadgeral 14022, tipocadgeral C, ativo), com 2 endereços: 'Rua Gutemberg, 17 — Batel' (boolPrincipal=1, intId 32404)",
    'o cliente ALVARO JOSÉ PINTO JUNIOR (codcadgeral 8518) tem nome com acento',
    'Buscar em BUSCAR CLIENTE na NOVA OS'
  ]
  const termos = R.termosDaMassa(textos)
  ok('nomes em maiúsculas viram termos', termos.some((t) => t.startsWith('TEMAKI CURITIBA')) && termos.includes('ALVARO JOSÉ PINTO JUNIOR'), JSON.stringify(termos))
  ok('códigos depois de codcadgeral/intId viram termos', termos.includes('14022') && termos.includes('8518') && termos.includes('32404'), JSON.stringify(termos))
  ok('rótulo de tela (BUSCAR CLIENTE, NOVA OS) não é massa', !termos.includes('BUSCAR CLIENTE') && !termos.includes('NOVA OS'))
  const diff = ['+++ b/tests/Feature/ClienteDetalhePelaApiV1Test.php', "+    'nome' => 'ALVARO JOSÉ PINTO JUNIOR',", "+    'codcadgeral' => 8518,", "+    'numero' => '4823',"].join('\n')
  const achados = R.massaNoDiff(diff, termos, () => false)
  ok('o diff das fases 9/10 é pego (nome e código)', achados.some((a) => a.termo === 'ALVARO JOSÉ PINTO JUNIOR') && achados.some((a) => a.termo === '8518'), JSON.stringify(achados))
  ok('a recusa cita o termo e o arquivo', /ALVARO JOSÉ PINTO JUNIOR.*ClienteDetalhePelaApiV1Test/.test(R.recusaDeMassaNoDiff(achados) ?? ''))
  ok('termo que já existia no repositório não conta', R.massaNoDiff(diff, ['ALVARO JOSÉ PINTO JUNIOR'], () => true).length === 0)
  ok('código por número inteiro: 823 não casa 4823', R.massaNoDiff(diff, ['823'], () => false).length === 0)
  ok('sem massa, nada', R.recusaDeMassaNoDiff([]) === null)
}

console.log('\n(3) Fase só de teste não pede republicação')
{
  const base = { numero: 9, nome: 'x', estado: 'ok' }
  ok('só tests/ → soMexeuEmTeste', P.soMexeuEmTeste({ arquivosTocados: ['Ctrle7Api/tests/Feature/ClienteLegadoCtrleDetalheTest.php', 'Ctrle7Api/tests/Feature/ClienteDetalhePelaApiV1Test.php'] }))
  ok('*.test.ts e __tests__/ também', P.soMexeuEmTeste({ arquivosTocados: ['web/src/x.test.ts', 'web/src/__tests__/y.tsx'] }))
  ok('com app/ junto, não', !P.soMexeuEmTeste({ arquivosTocados: ['Ctrle7Api/tests/A.php', 'Ctrle7Api/app/B.php'] }))
  ok('sem arquivos tocados, não (fase antiga continua contando)', !P.soMexeuEmTeste({}))
  ok('ehFaseDeCodigoOk: só teste → false', !P.ehFaseDeCodigoOk({ ...base, arquivosTocados: ['Ctrle7Api/tests/A.php'] }))
  ok('ehFaseDeCodigoOk: código → true', P.ehFaseDeCodigoOk({ ...base, arquivosTocados: ['Ctrle7Api/app/A.php'] }))
}

console.log('\n(4) Ciclo de dependências')
{
  const b1 = [
    { numero: 4, estado: 'pendente', depende: [3, 5, 6, 7] },
    { numero: 5, estado: 'ok', depende: [] },
    { numero: 6, estado: 'ok', depende: [] },
    { numero: 7, estado: 'pendente', depende: [4, 5] }
  ]
  const c = A.cicloDeDependencias(b1)
  ok('o caso da B1 (7 → 4 → 7) é achado', Array.isArray(c) && c.includes(4) && c.includes(7), JSON.stringify(c))
  ok('sem ciclo, null', A.cicloDeDependencias([{ numero: 1, estado: 'pendente', depende: [] }, { numero: 2, estado: 'pendente', depende: [1] }]) === null)
  ok('fase ok não prende (depender de uma ok não é ciclo)', A.cicloDeDependencias([{ numero: 1, estado: 'ok', depende: [2] }, { numero: 2, estado: 'pendente', depende: [1] }]) === null)
}

console.log('\n(5) Comentário de um ok que pede mudança')
{
  const real = 'Ajuste antes do merge:\n1. O commit 4e2a17c põe nome, código e endereço de clientes reais … Troque por dados fictícios …'
  ok('o texto real do cartão de merge da B1 pede mudança', Q.comentarioPedeMudanca(real))
  ok('"Aprovado pela tela." não pede', !Q.comentarioPedeMudanca('Aprovado pela tela.'))
  ok('vazio não pede', !Q.comentarioPedeMudanca('  '))
  ok('observação não pede', !Q.comentarioPedeMudanca('Ótimo trabalho, a prova da tela ficou clara.'))
  ok('"não faça o merge ainda" pede', Q.comentarioPedeMudanca('Não faça o merge ainda, quero ver a tela antes'))
}

console.log('\n(6) Nome padrão da branch')
{
  const b = A.branchPadraoDaAtividade('rein-2026-11-02-faca-o-cliente')
  ok('feat/<slug>, sem "mikoshi"', b === 'feat/rein-2026-11-02-faca-o-cliente' && !/mikoshi/i.test(b), b)
}

console.log('\n(7) Mensagem do commit do documentador de fundo')
{
  const m = D.mensagemDoCommit('Cliente do C7 todo pela api/v1 do Ctrl-e')
  ok('com título, sem slug nem trailer', m === 'docs(.IA): armadilhas e decisões — Cliente do C7 todo pela api/v1 do Ctrl-e', m)
  ok('sem título, a frase padrão', D.mensagemDoCommit('') === 'docs(.IA): armadilhas e decisões de desenvolvimento')
  ok('nenhuma das duas tem rastro da plataforma', R.rastrosDaPlataforma(m).length === 0)
}

console.log('\n(8) Testes por etapa: a SPEC (modo teste, 02/11)')
{
  const M = await import(pathToFileURL(join(process.cwd(), 'scripts', 'medir-atividade.mjs')).href)
  const t = M.textoDaSpec({ objetivo: 'Cliente', criterios: [{ id: 'C1', texto: 'quando o cliente tem MAIS DE UM ENDEREÇO, o principal vem primeiro' }], fora: ['O Web não muda'] })
  ok('textoDaSpec: minúsculas e sem acento, por parte e em "tudo"', t.criterios.includes('mais de um endereco') && t.fora.includes('o web nao muda') && t.tudo.includes('principal'), JSON.stringify(t))
  process.env.MIKOSHI_PONTE_SEM_MAIN = '1'
  process.env.MIKOSHI_ARQUITETA_SEM_MAIN = '1'
  const PA = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  const cwd = process.cwd()
  const comAte = PA.localizarGabarito('rein-cliente-pela-api-v1', { cwd, env: {}, ate: 'spec' })
  ok('localizarGabarito com ate: spec prefere gabarito-spec.json', !!comAte && comAte.endsWith('gabarito-spec.json'), String(comAte))
  const semEtapa = PA.localizarGabarito('rein-pendencia-na-os', { cwd, env: {}, ate: 'merge' })
  ok('...e na rodada inteira, o gabarito.json', !!semEtapa && semEtapa.endsWith('gabarito.json'), String(semEtapa))
  const m = PA.completarTesteDoPedido({ referencia: 'rein-cliente-pela-api-v1', ate: 'spec', rodada: 0, inicio: { Ctrle7Api: '0fb16e901b190b9b80186660bc9ee473ef545f52' } }, '/tmp/home')
  ok('completarTesteDoPedido leva o inicio adiante', m.ok && m.teste.inicio?.Ctrle7Api === '0fb16e901b190b9b80186660bc9ee473ef545f52', JSON.stringify(m))
  ok('...e recusa inicio que não é sha', !PA.completarTesteDoPedido({ referencia: 'x', inicio: { Ctrle7Api: 'homolog' } }, '/tmp/home').ok)
  const E = await import(bundlar('src/main/agentes/estado.ts', 'estado'))
  const v = E.validarTeste({ referencia: 'x', rodada: 0, regua: '/r', inicio: { Ctrle: '238cb7314e0b4c03019bb0ba8aaeb2811a07020f' } })
  ok('validarTeste guarda o inicio', v.ok && v.valor.inicio?.Ctrle === '238cb7314e0b4c03019bb0ba8aaeb2811a07020f', JSON.stringify(v))
  for (const ref of ['rein-pendencia-na-os', 'rein-get-clientes-ctrle', 'rein-cliente-pela-api-v1']) {
    const { readFileSync, existsSync } = await import('node:fs')
    const pasta = join(cwd, 'docs', 'referencias', ref)
    const g = JSON.parse(readFileSync(join(pasta, 'gabarito-spec.json'), 'utf8'))
    const i = JSON.parse(readFileSync(join(pasta, 'inicio.json'), 'utf8'))
    ok(`${ref}: pedido.md, gabarito-spec.json (${g.conferencias.length} conferências, de conteúdo também) e inicio.json com shas`, existsSync(join(pasta, 'pedido.md')) && g.conferencias.some((c) => String(c.caminho ?? '').startsWith('spec.texto.')) && Object.values(i.repositorios).every((s) => /^[0-9a-f]{40}$/.test(s)))
  }
}

console.log('\n(9) O mundo da rodada termina na data da referência (corte)')
{
  const fs = await import('node:fs')
  const C = await import(bundlar('src/main/contextoDoProjeto.ts', 'contexto'))
  const home = fs.mkdtempSync(join(DIST_TESTE, 'corte-'))
  const arquivar = (slug, titulo, criadaEm) => {
    fs.mkdirSync(join(home, 'backlog', slug), { recursive: true })
    fs.writeFileSync(join(home, 'backlog', slug, 'atividade.json'), JSON.stringify({ apelido: 'rein', titulo, estado: 'concluida', criadaEm, concluidaEm: criadaEm }))
    fs.writeFileSync(join(home, 'backlog', slug, 'historico.md'), '# Pedido recebido\n')
  }
  arquivar('rein-2026-10-30-antes', 'A de antes', '2026-10-30T10:00:00Z')
  arquivar('rein-2026-11-01-depois', 'GET /clientes pelos métodos da Jeni', '2026-11-01T05:00:00Z')
  const projeto = { apelido: 'rein', pasta: join(home, 'projetos', 'rein') }
  fs.mkdirSync(projeto.pasta, { recursive: true })
  const comCorte = C.blocoContextoDoProjeto(projeto, home, fs, { corte: '2026-11-01T03:02:41Z', agora: Date.parse('2026-11-02T00:00:00Z') })
  const semCorte = C.blocoContextoDoProjeto(projeto, home, fs, { agora: Date.parse('2026-11-02T00:00:00Z') })
  ok('com corte, a atividade arquivada depois da referência não aparece', comCorte.includes('A de antes') && !comCorte.includes('GET /clientes pelos métodos'), comCorte.slice(0, 600))
  ok('sem corte, aparece como sempre', semCorte.includes('GET /clientes pelos métodos'))
}

console.log('\n(10) Fechamento à mão: sobras do clone na branch da rodada e a VPN da atividade (git em clones temporários, VPN dublê)')
{
  const fs = await import('node:fs')
  const { execFileSync } = await import('node:child_process')
  // MIKOSHI_PONTE_ARQ: aponta a ponte-arquiteta de ANTES da correção, para ver estes casos falharem (o teste "antes").
  const P = await import(pathToFileURL(process.env.MIKOSHI_PONTE_ARQ ?? join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  const A = await import(pathToFileURL(join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')).href)
  const git = (pasta, ...args) => execFileSync('git', ['-C', pasta, '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const clone = (raiz, nome) => {
    const origem = join(raiz, `${nome}-origin.git`)
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origem])
    const pasta = join(raiz, 'projetos', nome)
    fs.mkdirSync(pasta, { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main', pasta])
    git(pasta, 'remote', 'add', 'origin', origem)
    fs.writeFileSync(join(pasta, 'a.txt'), 'um\n')
    fs.writeFileSync(join(pasta, 'b.txt'), 'dois\n')
    git(pasta, 'add', '.')
    git(pasta, 'commit', '-q', '-m', 'base')
    git(pasta, 'push', '-q', 'origin', 'main')
    return pasta
  }
  const novo = (opcoes = {}) => {
    const home = fs.mkdtempSync(join(DIST_TESTE, 'fechar-sobras-'))
    const base = join(home, 'mikoshi-ponte')
    fs.mkdirSync(join(base, 'sessoes'), { recursive: true })
    const api = clone(home, 'api')
    const web = clone(home, 'web')
    const slug = 'lab-sobras'
    const pasta = join(home, 'atividades', slug)
    fs.mkdirSync(pasta, { recursive: true })
    const regua = join(home, 'regua', 'ref-lab', 'rodada-4')
    // criadaEm no passado: o arquivo novo que o teste cria agora é "da rodada"; o que ganha mtime antigo é "de antes".
    const atividade = { apelido: 'lab', slug, estado: 'dev', criadaEm: new Date(Date.now() - 3600_000).toISOString(), branch: 'feat/sobras', branches: { api: 'feat/sobras', web: 'feat/sobras' }, teste: { referencia: 'ref-lab', rodada: 4, desde: 'inicio', ate: 'merge', regua } }
    fs.writeFileSync(join(pasta, 'atividade.json'), JSON.stringify(atividade))
    for (const r of [api, web]) git(r, 'checkout', '-q', '-b', 'feat/sobras')
    const svc = {
      concluirRodadaDeTeste: (s) => {
        const destino = join(home, 'backlog', s)
        fs.mkdirSync(join(home, 'backlog'), { recursive: true })
        fs.renameSync(pasta, destino)
        fs.writeFileSync(join(destino, 'atividade.json'), JSON.stringify({ ...atividade, estado: 'concluida', merge: 'nao-feito-teste' }))
        return { ok: true, mensagem: `rodada ${s} concluída`, pasta: destino }
      }
    }
    const vpnChamadas = []
    const vpn = { tipo: () => opcoes.tipoVpn ?? 'openvpn3', derrubar: async (p) => { vpnChamadas.push(p); return { ok: true, saida: 'VPN dublê derrubada' } } }
    const projeto = { apelido: 'lab', pasta: api, repositorios: [{ nome: 'api', pasta: api, branchBase: 'main' }, { nome: 'web', pasta: web, branchBase: 'main' }] }
    const parametros = { home, base, projeto, slug, motivo: 'parou no meio da fase', svc, ferramentas: { devolverClonesABase: A.devolverClonesABase }, derrubarAmbiente: async () => ({ limpo: true, resumo: 'ok' }), vpn }
    return { home, api, web, slug, regua, parametros, vpnChamadas, atividade }
  }
  const suja = (x, { velho = false } = {}) => {
    // preparado + não preparado + novo da rodada + novo de antes
    fs.writeFileSync(join(x.api, 'a.txt'), 'um\nmudou no preparado\n')
    git(x.api, 'add', 'a.txt')
    fs.writeFileSync(join(x.api, 'b.txt'), 'dois\nmudou fora do preparado\n')
    fs.writeFileSync(join(x.api, 'novo-da-rodada.txt'), 'criado pela rodada\n')
    if (!velho) return
    fs.writeFileSync(join(x.api, 'velho.txt'), 'já estava aí\n')
    const antigo = new Date(Date.now() - 86_400_000)
    fs.utimesSync(join(x.api, 'velho.txt'), antigo, antigo)
  }
  const lerOuNulo = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null)
  const branchDe = (p) => git(p, 'rev-parse', '--abbrev-ref', 'HEAD')
  {
    // A sobra 1: clone sujo NA branch da rodada.
    const x = novo()
    suja(x)
    const r = await P.fecharRodadaDeTesteTravada(x.parametros)
    const patch = join(x.regua, 'api.patch')
    ok('10.1: clone sujo na branch da rodada: patch gravado na pasta da régua, com o nome do repositório', (lerOuNulo(patch) ?? '').includes('mudou no preparado') && (lerOuNulo(patch) ?? '').includes('mudou fora do preparado'), r.linhas.join('\n'))
    ok('10.1: a árvore volta ao HEAD e o clone vai para a base', git(x.api, 'diff', 'HEAD', '--name-only') === '' && branchDe(x.api) === 'main' && fs.readFileSync(join(x.api, 'a.txt'), 'utf8') === 'um\n', `${branchDe(x.api)}\n${r.linhas.join('\n')}`)
    ok('10.1: o patch reaplica limpo sobre o clone devolvido (prova que guarda o que foi desfeito)', (() => { try { git(x.api, 'apply', '--check', patch); return true } catch { return false } })())
    ok('10.1: arquivo novo da rodada guardado (cópia) e tirado do clone', lerOuNulo(join(x.regua, 'api-novos', 'novo-da-rodada.txt')) === 'criado pela rodada\n' && !fs.existsSync(join(x.api, 'novo-da-rodada.txt')), r.linhas.join('\n'))
    const v = novo()
    suja(v, { velho: true })
    const rv = await P.fecharRodadaDeTesteTravada(v.parametros)
    ok('10.1: arquivo novo MAIS VELHO que a atividade: não é apagado, a saída avisa e o clone fica na branch (não sei se é da rodada)', fs.existsSync(join(v.api, 'velho.txt')) && rv.linhas.some((l) => l.includes('velho.txt') && l.includes('⚠')) && fs.existsSync(join(v.regua, 'api.patch')) && branchDe(v.api) === 'feat/sobras', rv.linhas.join('\n'))
    ok('10.1: a saída diz o caminho do patch', r.linhas.some((l) => l.includes(patch) && l.includes('api')), r.linhas.join('\n'))
  }
  {
    // O vizinho: o outro repositório sujo NÃO está na branch da rodada: fica intocado, só avisa.
    const x = novo()
    git(x.web, 'checkout', '-q', 'main')
    fs.writeFileSync(join(x.web, 'a.txt'), 'um\nmexida de outra pessoa\n')
    const r = await P.fecharRodadaDeTesteTravada(x.parametros)
    ok('10.2: clone sujo FORA da branch da rodada: sem patch, árvore intocada, só o aviso de sempre', !fs.existsSync(join(x.regua, 'web.patch')) && fs.readFileSync(join(x.web, 'a.txt'), 'utf8').includes('mexida de outra pessoa') && branchDe(x.web) === 'main' && r.linhas.some((l) => l.includes('web') && l.includes('não toquei')), r.linhas.join('\n'))
  }
  {
    // Seco não escreve nada e diz o que faria (com o caminho do patch e a VPN).
    const x = novo()
    suja(x)
    const antes = git(x.api, 'status', '--porcelain')
    const r = await P.fecharRodadaDeTesteTravada({ ...x.parametros, seco: true })
    ok('10.3: --seco: nada escrito, clone igual, VPN não chamada, tudo com [seco]', r.ok && !fs.existsSync(x.regua) && git(x.api, 'status', '--porcelain') === antes && branchDe(x.api) === 'feat/sobras' && x.vpnChamadas.length === 0 && r.linhas.every((l) => l.startsWith('[seco]')), r.linhas.join('\n'))
    ok('10.3: --seco diz o caminho do patch e que derrubaria a VPN', r.linhas.some((l) => l.includes(join(x.regua, 'api.patch'))) && r.linhas.some((l) => l.includes('derrubaria a VPN')), r.linhas.join('\n'))
  }
  {
    // Patch que não pode ser escrito: nada se desfaz.
    const x = novo()
    suja(x)
    fs.mkdirSync(join(x.home, 'regua', 'ref-lab'), { recursive: true })
    fs.writeFileSync(x.regua, 'sou um arquivo, não uma pasta\n')
    const antes = git(x.api, 'status', '--porcelain')
    const r = await P.fecharRodadaDeTesteTravada(x.parametros)
    ok('10.4: patch que não escreve: a árvore e o clone ficam como estavam, e o aviso diz isso', git(x.api, 'status', '--porcelain') === antes && branchDe(x.api) === 'feat/sobras' && fs.existsSync(join(x.api, 'novo-da-rodada.txt')) && r.linhas.some((l) => l.includes('api') && l.includes('não desfiz nada')), r.linhas.join('\n'))
  }
  {
    // A sobra 2: a VPN.
    const x = novo()
    const r = await P.fecharRodadaDeTesteTravada(x.parametros)
    ok('10.5: a VPN da atividade é derrubada no fechamento, e a saída diz', x.vpnChamadas.length === 1 && r.linhas.some((l) => l.includes('VPN da atividade derrubada')), r.linhas.join('\n'))
    const y = novo()
    fs.mkdirSync(join(y.home, 'atividades', 'lab-outra'), { recursive: true })
    fs.writeFileSync(join(y.home, 'atividades', 'lab-outra', 'atividade.json'), JSON.stringify({ apelido: 'lab', slug: 'lab-outra', estado: 'dev' }))
    const r2 = await P.fecharRodadaDeTesteTravada(y.parametros)
    ok('10.5: com OUTRA atividade aberta do projeto, a VPN fica de pé e a saída diz qual', y.vpnChamadas.length === 0 && r2.linhas.some((l) => l.includes('fica de pé') && l.includes('lab-outra')), r2.linhas.join('\n'))
    // 06/12: a snx-rs da DKT passou a ficar de pé durante a atividade (ambiente.mjs, `garantirVpnDaAtividade`); o fechar a derruba como a openvpn3.
    const z = novo({ tipoVpn: 'snx-rs' })
    const r3 = await P.fecharRodadaDeTesteTravada(z.parametros)
    ok('10.5: a snx-rs (DKT) também é VPN da atividade: o fechamento a derruba', z.vpnChamadas.length === 1 && r3.ok && r3.linhas.some((l) => l.includes('VPN da atividade derrubada')), r3.linhas.join('\n'))
    const w = novo({ tipoVpn: 'nenhuma' })
    const r4 = await P.fecharRodadaDeTesteTravada(w.parametros)
    ok('10.5: projeto sem VPN: nada a derrubar', w.vpnChamadas.length === 0 && r4.ok && r4.linhas.some((l) => l.includes('nada a derrubar')), r4.linhas.join('\n'))
  }
  {
    // 07/12 (Reforma Tributária): no concluir, a branch da atividade que ficou SEM commit sai do clone; a que tem commit por mergear fica, sem aviso.
    const home = fs.mkdtempSync(join(DIST_TESTE, 'branch-vazia-'))
    const api = clone(home, 'api')
    const web = clone(home, 'web')
    const temBranch = (pasta, b) => {
      try {
        git(pasta, 'rev-parse', '-q', '--verify', `refs/heads/${b}`)
        return true
      } catch {
        return false
      }
    }
    for (const r of [api, web]) {
      git(r, 'checkout', '-q', '-b', 'feat/doc')
      git(r, 'fetch', '-q', 'origin')
    }
    // a `web` ganhou um commit na branch (ficou por mergear); a `api` não ganhou nada
    fs.writeFileSync(join(web, 'c.txt'), 'trabalho por mergear\n')
    git(web, 'add', '.')
    git(web, 'commit', '-q', '-m', 'trabalho')
    for (const r of [api, web]) git(r, 'checkout', '-q', 'main')
    const opts = { projeto: { apelido: 'lab', pasta: api, repositorios: [{ nome: 'api', pasta: api, branchBase: 'main' }, { nome: 'web', pasta: web, branchBase: 'main' }] } }
    const ativ = { apelido: 'lab', slug: 'lab-doc', branch: 'feat/doc', branches: { api: 'feat/doc', web: 'feat/doc' } }
    const linhas = A.apagarBranchesVaziasDosClones(opts, ativ)
    ok(
      '10.6: a branch da atividade sem commit sai do clone; a que tem commit por mergear fica, e sem aviso',
      !temBranch(api, 'feat/doc') && temBranch(web, 'feat/doc') && linhas.length === 1 && linhas[0].includes('api') && linhas[0].includes('apagada') && !linhas.some((l) => l.includes('⚠')),
      linhas.join('\n')
    )
    git(api, 'checkout', '-q', '-b', 'feat/doc')
    ok('10.6: com o clone ainda na branch, ela fica (e sem aviso)', A.apagarBranchesVaziasDosClones(opts, ativ).length === 0 && temBranch(api, 'feat/doc'))
    git(api, 'checkout', '-q', 'main')
    ok('10.6: rodada de teste não perde a branch (é a referência dela)', A.apagarBranchesVaziasDosClones(opts, { ...ativ, teste: { referencia: 'r', rodada: 1 } }).length === 0 && temBranch(api, 'feat/doc'))
  }
}

console.log(`\n${falhas ? `${falhas} de ${total} FALHARAM` : `tudo certo (${total} conferências)`}`)
process.exit(falhas ? 1 : 0)
