#!/usr/bin/env node
// `npm run test:ficha-para-instancia` — a ficha sintética que desce para a instância do executor (ponte/ficha-para-instancia.mjs) e
// o `deploy` do documentador sob executor (`deployDoDocumentador`, ponte/ponte-arquiteta.mjs).
// O script roda DE VERDADE, como processo filho, contra uma casa temporária com fichas de mentira; o que se mede é o contrato com o
// executor: a última linha do stdout é um JSON, o código é 0 salvo erro interno, e nada da ficha de verdade além da política desce.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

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

const SCRIPT = join(process.cwd(), 'ponte', 'ficha-para-instancia.mjs')
const casa = mkdtempSync(join(tmpdir(), 'mikoshi-ficha-instancia-'))

function gravarFicha(apelido, markdown) {
  mkdirSync(join(casa, 'acessos', apelido), { recursive: true })
  writeFileSync(join(casa, 'acessos', apelido, 'ACESSOS.md'), markdown, 'utf8')
}
function rodar(args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', timeout: 30_000 })
  const linhas = (r.stdout ?? '').split('\n').filter(Boolean)
  let json = null
  try {
    json = JSON.parse(linhas[linhas.length - 1])
  } catch {
    // sem JSON na última linha
  }
  return { codigo: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', linhas, json }
}
const bloco = (o) => `\`\`\`json\n${JSON.stringify(o, null, 2)}\n\`\`\``

// Segredos de mentira: nenhum pode aparecer na saída.
const SENHA = 'S3nh4-do-banco-ficticia'
const HOST = 'srv-interno-ficticio.cliente.local'
const TOKEN = 'tok_ficticio_9f8e7d'
const CONTA_PROJETOS = 'projeto-secreto-da-vercel'

try {
  // --- ficha de trabalho, autonoma, com identidade, integracoes totais, texto livre e campo desconhecido cheios de segredo
  gravarFicha(
    'rein',
    `# Acessos da REIN\n\nBanco em ${HOST}, senha ${SENHA}. VPN: perfil rein-1.\n\n` +
      bloco({
        tipo: 'trabalho',
        conta: 'rein',
        integracoes: {
          github: { nivel: 'total' },
          vercel: { nivel: 'total', projetos: [CONTA_PROJETOS] },
          railway: { nivel: 'total', projetos: ['outro-projeto'] }
        },
        deploy: 'autonomo',
        criar: true,
        token: TOKEN,
        banco: { host: HOST, senha: SENHA },
        git: { identidade: { nome: 'Fulana de Tal', email: 'fulana@cliente.com.br' }, remoto: HOST }
      }) +
      '\n'
  )
  const a = rodar(['rein', '--home', casa])
  console.log('\n[ficha válida, trabalho, autonomo, com identidade]')
  ok('código 0', a.codigo === 0, a.stderr)
  ok('a última linha do stdout é um JSON e é a única linha', a.json !== null && a.linhas.length === 1, a.stdout)
  ok('estado ok', a.json?.estado === 'ok')
  ok('resumo: trabalho, autonomo, identidade true', JSON.stringify(a.json?.resumo) === JSON.stringify({ tipo: 'trabalho', deploy: 'autonomo', identidade: true }), JSON.stringify(a.json?.resumo))
  ok('o markdown tem menos de 8 KB', Buffer.byteLength(a.json?.markdown ?? '', 'utf8') < 8 * 1024)
  const md = a.json?.markdown ?? ''
  ok('nada da ficha de verdade na saída (senha, host, token, lista de projetos, texto livre)', ![SENHA, HOST, TOKEN, CONTA_PROJETOS, 'rein-1', 'outro-projeto'].some((s) => a.stdout.includes(s) || a.stderr.includes(s)), a.stdout)
  const bundle = await import(pathToFileURL(join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')).href)
  const relida = bundle.interpretarFicha(md)
  ok('a sintética relida é válida', relida.ok === true, relida.motivo)
  const p = relida.politica
  ok('relida: tipo, conta, deploy e criar', p?.tipo === 'trabalho' && p.conta === 'rein' && p.deploy === 'autonomo' && p.criar === false, JSON.stringify(p))
  ok('relida: a identidade declarada', p?.identidadeDosCommits?.nome === 'Fulana de Tal' && p.identidadeDosCommits.email === 'fulana@cliente.com.br')
  ok('relida: as três integrações em nenhum e sem lista de projetos', ['github', 'vercel', 'railway'].every((k) => p?.integracoes[k].nivel === 'nenhum' && p.integracoes[k].projetos === undefined), JSON.stringify(p?.integracoes))
  ok('relida: o merge é pelo cartão (a razão de a ficha descer)', bundle.mergePeloCartao(p) === true)
  const original = bundle.lerFicha(casa, 'rein', { existsSync, readFileSync })
  ok('a original ainda tem integração total (o teste mede a diferença de verdade)', original.politica?.integracoes.github.nivel === 'total' && original.politica.integracoes.vercel.projetos?.length === 1)
  ok('o json da sintética só tem as chaves do contrato', (() => {
    const j = JSON.parse(md.match(/```json\n([\s\S]*?)```/)[1])
    return Object.keys(j).sort().join() === 'conta,criar,deploy,git,integracoes,tipo' && Object.keys(j.git).join() === 'identidade'
  })())
  ok('o parágrafo fixo está no markdown e fala do git remoto da plataforma', /git remoto é a plataforma que faz/.test(md) && /não são alcançáveis/.test(md))

  // --- sem identidade
  gravarFicha('sem-id', `# x\n\n${bloco({ tipo: 'trabalho', conta: 'sem-id', deploy: 'jean' })}\n`)
  const b = rodar(['sem-id', '--home', casa])
  console.log('\n[ficha válida sem identidade]')
  ok('ok com identidade false', b.codigo === 0 && b.json?.estado === 'ok' && b.json.resumo.identidade === false && b.json.resumo.deploy === 'jean', b.stdout + b.stderr)
  ok('sem o campo git na sintética', !/"git"/.test(b.json?.markdown ?? ''))
  ok('política relida igual (jean, trabalho: merge NÃO pelo cartão)', (() => {
    const r = bundle.interpretarFicha(b.json?.markdown ?? '')
    return r.ok && r.politica.deploy === 'jean' && r.politica.identidadeDosCommits === undefined && bundle.mergePeloCartao(r.politica) === false
  })())

  // --- projeto pessoal
  gravarFicha('pessoal', `# x\n\n${bloco({ tipo: 'pessoal', conta: 'jean', deploy: 'autonomo', integracoes: { github: { nivel: 'leitura' } } })}\n`)
  const c = rodar(['pessoal', '--home', casa])
  console.log('\n[projeto pessoal]')
  ok('tipo pessoal preservado e integração zerada', c.json?.estado === 'ok' && c.json.resumo.tipo === 'pessoal' && /"nivel": "nenhum"/.test(c.json.markdown) && !/leitura/.test(c.json.markdown), c.stdout)

  // --- identidade com crase e aspas
  gravarFicha('crase', `# x\n\n${bloco({ tipo: 'trabalho', conta: 'crase', deploy: 'autonomo', git: { identidade: { nome: 'Ana `Lima` "Dias"', email: 'ana@x.com' } } })}\n`)
  const d = rodar(['crase', '--home', casa])
  console.log('\n[identidade com crase e aspas no nome]')
  ok('não quebra o bloco: ok e a identidade volta igual', d.codigo === 0 && d.json?.estado === 'ok' && bundle.interpretarFicha(d.json.markdown).politica?.identidadeDosCommits?.nome === 'Ana `Lima` "Dias"', d.stdout + d.stderr)

  // --- inválidas
  gravarFicha('semjson', '# só texto, sem bloco\n\nsenha: ' + SENHA + '\n')
  gravarFicha('torto', '# x\n\n```json\n{ "tipo": "trabalho", \n```\n')
  gravarFicha('tipo-ruim', `# x\n\n${bloco({ tipo: 'outro', conta: 'x' })}\n`)
  console.log('\n[fichas inválidas]')
  for (const [ap, esperaMotivo] of [['semjson', /bloco/], ['torto', /quebrado/], ['tipo-ruim', /"tipo" inválido/]]) {
    const r = rodar([ap, '--home', casa])
    ok(`${ap}: invalida com motivo, código 0, uma linha`, r.codigo === 0 && r.json?.estado === 'invalida' && esperaMotivo.test(r.json.motivo ?? '') && r.linhas.length === 1, r.stdout + r.stderr)
    ok(`${ap}: sem markdown e sem o texto da ficha`, r.json && !('markdown' in r.json) && !r.stdout.includes(SENHA))
  }

  // --- ausente
  console.log('\n[ausente]')
  const e1 = rodar(['nao-tem-ficha', '--home', casa])
  ok('projeto sem ficha: ausente', e1.codigo === 0 && JSON.stringify(e1.json) === '{"estado":"ausente"}', e1.stdout + e1.stderr)
  const e2 = rodar(['geral', '--home', casa])
  ok('apelido geral: ausente (não é projeto)', e2.codigo === 0 && JSON.stringify(e2.json) === '{"estado":"ausente"}', e2.stdout + e2.stderr)
  const e3 = rodar(['nao-tem-ficha', '--home', join(casa, 'nao-existe')])
  ok('casa que não existe: ausente', e3.codigo === 0 && e3.json?.estado === 'ausente')

  // --- erro de uso: código diferente de 0, mensagem no stderr
  console.log('\n[erro de uso]')
  const f1 = rodar(['--home', casa])
  ok('sem argumento: código diferente de 0 e nada no stdout', f1.codigo !== 0 && f1.stdout === '' && f1.stderr.length > 0)
  const f2 = rodar(['../rein', '--home', casa])
  ok('apelido com caractere inválido: código diferente de 0', f2.codigo !== 0 && f2.stdout === '')
  const f3 = rodar(['Rein', '--home', casa])
  ok('apelido com maiúscula: código diferente de 0', f3.codigo !== 0)
  const f4 = rodar(['rein', '--home'])
  ok('--home sem pasta: código diferente de 0', f4.codigo !== 0)

  // --- importar o módulo não faz nada (o implantador importa todo .mjs que mudou)
  console.log('\n[importado]')
  const imp = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(SCRIPT).href)})`], { encoding: 'utf8', timeout: 30_000 })
  ok('importar não imprime nem falha', imp.status === 0 && imp.stdout === '' && imp.stderr === '', imp.stdout + imp.stderr)

  // --- o deploy do documentador sob executor
  console.log('\n[deployDoDocumentador]')
  const { deployDoDocumentador } = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  const autonomo = { estado: 'ok', politica: { deploy: 'autonomo' } }
  const jean = { estado: 'ok', politica: { deploy: 'jean' } }
  const ausente = { estado: 'ausente' }
  const invalida = { estado: 'invalida', motivo: 'x' }
  ok('fora do executor: ok autonomo → autonomo', deployDoDocumentador(autonomo, {}) === 'autonomo')
  ok('fora do executor: ok jean → jean', deployDoDocumentador(jean, {}) === 'jean')
  ok('fora do executor: ausente → jean', deployDoDocumentador(ausente, {}) === 'jean')
  ok('fora do executor: inválida → jean', deployDoDocumentador(invalida, {}) === 'jean')
  ok('MIKOSHI_EXECUTOR vazio conta como fora do executor', deployDoDocumentador(autonomo, { MIKOSHI_EXECUTOR: '' }) === 'autonomo')
  for (const [nome, estado] of [['ok autonomo', autonomo], ['ok jean', jean], ['ausente', ausente], ['inválida', invalida]]) {
    ok(`sob executor: ${nome} → jean`, deployDoDocumentador(estado, { MIKOSHI_EXECUTOR: '1' }) === 'jean')
  }
} finally {
  rmSync(casa, { recursive: true, force: true })
}

console.log(`\n${falhas ? `${falhas} de ${total} FALHARAM` : `tudo certo (${total} conferências)`}`)
process.exit(falhas ? 1 : 0)
