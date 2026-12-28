#!/usr/bin/env node
/**
 * TESTE SECO do instalador de padrões (`scripts/instalar-padroes.mjs`). Tudo com um HOME temporário: nunca toca
 * `~/.claude` de verdade e nunca usa ssh (a leitura "remota" é provada com um executor que roda `sh` local).
 *
 * Rode com `node scripts/testar-instalar-padroes.mjs`.
 */
import { execFileSync, spawnSync } from 'child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const novo = await import(pathToFileURL(join(RAIZ, 'scripts', 'instalar-padroes.mjs')).href)
const { PADROES, montarSkill, aplicarBloco, montarItens, instalarLocal, lerEstadoLocal, lerEstadoRemoto, compararComEstado, relatarConferencia, lerArgumentos, blocoInstalado } = novo

let falhou = 0
function verificar(nome, fn) {
  try {
    fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}

const pastas = []
const homeTemporario = () => {
  const h = mkdtempSync(join(tmpdir(), 'instalar-padroes-'))
  pastas.push(h)
  return h
}
const padrao = (nome) => PADROES.find((p) => p.nome === nome)
// O padrão técnico é escrito à parte; a suíte lê um FALSO, na pasta temporária, no lugar de docs/PADRAO-DEV.md:
// não depende de o documento já existir nem do que ele diz.
const DEV_FALSO = join(homeTemporario(), 'PADRAO-DEV.md')
writeFileSync(DEV_FALSO, '# Padrão técnico (falso)\r\n\r\nTexto de prova.\r\n')
const todos = () => montarItens(PADROES, (caminho, ...resto) => readFileSync(caminho === padrao('padrao-dev').doc ? DEV_FALSO : caminho, ...resto))
const lerNoHome = (home, ...partes) => readFileSync(join(home, '.claude', ...partes))
const diferencas = (home, nome) => compararComEstado(todos(), lerEstadoLocal(todos(), home)).find((r) => r.padrao === nome).diferencas

verificar('a lista tem os quatro padrões; o dos textos com doc, descrição, bloco e anexo', () => {
  assert(PADROES.map((p) => p.nome).join() === 'padrao-spec-plan,padrao-ia,padrao-documentos,padrao-dev', PADROES.map((p) => p.nome).join())
  const p = padrao('padrao-documentos')
  assert(p.doc.endsWith(join('docs', 'PADRAO-DOCUMENTOS.md')), p.doc)
  assert(p.descricao.startsWith('O padrão dos textos de uma task — avaliação, dúvidas, plano para o card,'), 'descrição')
  assert(p.bloco.startsWith('## Textos da task — avaliação, dúvidas, plano, conclusão, roteiro\n'), 'título do bloco')
  assert(p.bloco.includes('node ~/.claude/skills/padrao-documentos/conferir.mjs <arquivo>'), 'comando do conferidor no bloco')
  assert(p.anexos.length === 1 && p.anexos[0].como === 'conferir.mjs' && p.anexos[0].de.endsWith(join('scripts', 'conferir-documento.mjs')), JSON.stringify(p.anexos))
  assert(!padrao('padrao-ia').anexos && !padrao('padrao-spec-plan').anexos, 'os outros dois continuam sem anexo')
})

verificar('instalar grava SKILL.md (4 linhas de cabeçalho, linha em branco, o documento), o anexo idêntico e o bloco', () => {
  const home = homeTemporario()
  instalarLocal(todos(), home)
  const skill = lerNoHome(home, 'skills', 'padrao-documentos', 'SKILL.md').toString('utf8')
  const linhas = skill.split('\n')
  assert(linhas[0] === '---' && linhas[1] === 'name: padrao-documentos' && linhas[2] === `description: ${padrao('padrao-documentos').descricao}` && linhas[3] === '---' && linhas[4] === '', `cabeçalho: ${linhas.slice(0, 5).join(' | ')}`)
  const doc = readFileSync(join(RAIZ, 'docs', 'PADRAO-DOCUMENTOS.md'), 'utf8').replace(/\r\n/g, '\n').trim()
  assert(linhas.slice(5).join('\n') === `${doc}\n`, 'o corpo é o documento')
  assert(lerNoHome(home, 'skills', 'padrao-documentos', 'conferir.mjs').equals(readFileSync(join(RAIZ, 'scripts', 'conferir-documento.mjs'))), 'anexo idêntico byte a byte')
  const claude = lerNoHome(home, 'CLAUDE.md').toString('utf8')
  for (const p of PADROES) assert(claude.includes(`<!-- mikoshi:${p.nome} -->`) && claude.includes(`<!-- /mikoshi:${p.nome} -->`), `bloco de ${p.nome}`)
  assert(claude.includes('node ~/.claude/skills/padrao-documentos/conferir.mjs <arquivo>'), 'bloco novo')
  for (const nome of ['padrao-spec-plan', 'padrao-ia']) {
    let existe = true
    try {
      lerNoHome(home, 'skills', nome, 'conferir.mjs')
    } catch {
      existe = false
    }
    assert(!existe, `${nome} não leva anexo`)
  }
})

verificar('o anexo instalado roda sozinho (como conferir.mjs, sem o repositório)', () => {
  const home = homeTemporario()
  instalarLocal(todos(), home)
  const arquivo = join(home, 'comentario-1-x.md')
  writeFileSync(arquivo, '@Ana, sim.\n\nPorque assim.\n')
  const r = spawnSync(process.execPath, [join(home, '.claude', 'skills', 'padrao-documentos', 'conferir.mjs'), arquivo], { encoding: 'utf8' })
  assert(r.status === 0 && r.stdout.includes('Comentário'), `${r.status} ${r.stdout} ${r.stderr}`)
})

verificar('o CLAUDE.md global: o resto do arquivo não muda e reinstalar não duplica', () => {
  const home = homeTemporario()
  execFileSync('mkdir', ['-p', join(home, '.claude')])
  const meu = '# Minhas regras\n\nTexto meu.\n\n## Outra seção\nMais texto meu.\n'
  writeFileSync(join(home, '.claude', 'CLAUDE.md'), meu)
  instalarLocal(todos(), home)
  const primeira = lerNoHome(home, 'CLAUDE.md').toString('utf8')
  assert(primeira.startsWith(meu.trim() + '\n\n'), 'o texto do Jean ficou como estava, no começo')
  instalarLocal(todos(), home)
  const segunda = lerNoHome(home, 'CLAUDE.md').toString('utf8')
  assert(segunda === primeira, 'reinstalar dá o mesmo arquivo')
  for (const p of PADROES) assert(segunda.split(`<!-- mikoshi:${p.nome} -->`).length === 2, `bloco de ${p.nome} duplicou`)
  // Mudar o bloco muda só o trecho entre marcadores.
  const mudado = aplicarBloco(segunda, { ...padrao('padrao-documentos'), bloco: '## Novo\ntexto' })
  assert(mudado.startsWith(meu.trim()) && mudado.includes('## Novo\ntexto') && !mudado.includes('## Textos da task'), 'troca só o bloco')
  assert(blocoInstalado(segunda, padrao('padrao-ia')).startsWith('<!-- mikoshi:padrao-ia -->'), 'blocoInstalado')
  assert(blocoInstalado(meu, padrao('padrao-ia')) === null, 'sem bloco, null')
})

verificar('--conferir: "igual" depois de instalar; "difere" depois de mudar um byte do SKILL.md, do anexo ou do bloco', () => {
  const home = homeTemporario()
  const vazio = diferencas(home, 'padrao-documentos')
  assert(vazio.length === 3 && vazio.every((d) => d.includes('não está instalado')), `sem nada instalado: ${vazio}`)
  instalarLocal(todos(), home)
  for (const p of PADROES) assert(diferencas(home, p.nome).length === 0, `${p.nome} deveria estar igual`)
  assert(relatarConferencia('PC', compararComEstado(todos(), lerEstadoLocal(todos(), home))).every((l) => l.endsWith(': igual')), 'linhas "igual"')

  const skill = join(home, '.claude', 'skills', 'padrao-documentos', 'SKILL.md')
  const original = readFileSync(skill, 'utf8')
  writeFileSync(skill, original.replace('Padrão', 'Padrao'))
  assert(diferencas(home, 'padrao-documentos').join() === 'SKILL.md difere', diferencas(home, 'padrao-documentos').join())
  assert(diferencas(home, 'padrao-ia').length === 0, 'só o padrão mexido difere')
  writeFileSync(skill, original)

  const anexo = join(home, '.claude', 'skills', 'padrao-documentos', 'conferir.mjs')
  const bytes = readFileSync(anexo)
  writeFileSync(anexo, Buffer.concat([bytes, Buffer.from(' ')]))
  assert(diferencas(home, 'padrao-documentos').join() === 'anexo conferir.mjs difere', diferencas(home, 'padrao-documentos').join())
  writeFileSync(anexo, bytes)

  const claudeMd = join(home, '.claude', 'CLAUDE.md')
  const texto = readFileSync(claudeMd, 'utf8')
  writeFileSync(claudeMd, texto.replace('rode o conferidor', 'rode o Conferidor'))
  assert(diferencas(home, 'padrao-documentos').join() === 'bloco do CLAUDE.md difere', diferencas(home, 'padrao-documentos').join())
  const linhas = relatarConferencia('PC', compararComEstado(todos(), lerEstadoLocal(todos(), home)))
  assert(linhas.some((l) => l.includes('padrao-documentos: difere (bloco do CLAUDE.md difere)')) && linhas.some((l) => l.includes('padrao-ia: igual')), linhas.join('\n'))
  writeFileSync(claudeMd, texto)
  assert(PADROES.every((p) => diferencas(home, p.nome).length === 0), 'voltou a igual')
})

verificar('--conferir na linha de comando: não grava, sai 1 se algo difere e 0 se tudo é igual', () => {
  const home = homeTemporario()
  const script = join(RAIZ, 'scripts', 'instalar-padroes.mjs')
  const rodar = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } })
  let r = rodar('--conferir', '--so', 'padrao-documentos')
  assert(r.status === 1 && r.stdout.includes('difere'), `sem instalar: ${r.status} ${r.stdout} ${r.stderr}`)
  let gravou = true
  try {
    lerNoHome(home, 'CLAUDE.md')
  } catch {
    gravou = false
  }
  assert(!gravou, '--conferir não grava nada')
  r = rodar('--so', 'padrao-documentos')
  assert(r.status === 0 && r.stdout.includes('padrao-documentos'), `instalar: ${r.status} ${r.stderr}`)
  r = rodar('--conferir', '--so', 'padrao-documentos')
  assert(r.status === 0 && r.stdout.includes('padrao-documentos: igual'), `depois de instalar: ${r.status} ${r.stdout}`)
  r = rodar('--so', 'nao-existe')
  assert(r.status === 1, 'padrão desconhecido sai 1')
})

verificar('leitura "remota" (executor local, sem ssh) concorda com a leitura local', () => {
  const home = homeTemporario()
  instalarLocal(todos(), home)
  const executar = (cmd) => execFileSync('sh', ['-c', cmd], { encoding: 'utf8', env: { ...process.env, HOME: home }, stdio: ['ignore', 'pipe', 'ignore'] })
  const itens = todos()
  assert(compararComEstado(itens, lerEstadoRemoto(itens, executar)).every((r) => r.diferencas.length === 0), 'igual')
  writeFileSync(join(home, '.claude', 'skills', 'padrao-documentos', 'conferir.mjs'), 'x')
  const r = compararComEstado(itens, lerEstadoRemoto(itens, executar)).find((x) => x.padrao === 'padrao-documentos')
  assert(r.diferencas.join() === 'anexo conferir.mjs difere', r.diferencas.join())
  const vazio = compararComEstado(itens, lerEstadoRemoto(itens, () => { throw new Error('sem acesso') }))
  assert(vazio.every((x) => x.diferencas.some((d) => d.includes('não está instalado'))), 'host sem nada: não está instalado')
})

verificar('os argumentos: --vps com e sem host, --so, --conferir', () => {
  assert(lerArgumentos([]).host === null && !lerArgumentos([]).conferir, 'vazio')
  assert(lerArgumentos(['--vps']).host === 'mikoshi', '--vps sem host')
  assert(lerArgumentos(['--vps', 'linux']).host === 'linux', '--vps host')
  assert(lerArgumentos(['--vps', '--conferir']).host === 'mikoshi' && lerArgumentos(['--vps', '--conferir']).conferir, '--vps antes de --conferir')
  assert(lerArgumentos(['--so', 'padrao-ia']).so === 'padrao-ia', '--so')
})

verificar('padrao-dev: entrada sem anexo, com a descrição e o bloco', () => {
  const p = padrao('padrao-dev')
  assert(p.doc === join(RAIZ, 'docs', 'PADRAO-DEV.md'), p.doc)
  assert(!p.anexos, 'sem anexo')
  assert(p.descricao.startsWith('O padrão técnico de uma entrega de código:') && p.descricao.endsWith('com ou sem atividade da plataforma.'), 'descrição')
  assert(p.bloco.startsWith('## Entrega de código — o padrão técnico\n') && p.bloco.includes('invoque `/padrao-dev`'), 'bloco')
})

verificar('--so padrao-dev na linha de comando: instala, confere igual e acusa a diferença', () => {
  // Cópia do instalador numa árvore temporária: é onde o documento falso pode ficar em docs/.
  const repo = homeTemporario()
  const home = homeTemporario()
  mkdirSync(join(repo, 'scripts'))
  mkdirSync(join(repo, 'docs'))
  const script = join(repo, 'scripts', 'instalar-padroes.mjs')
  copyFileSync(join(RAIZ, 'scripts', 'instalar-padroes.mjs'), script)
  const rodar = (...args) => spawnSync(process.execPath, [script, ...args, '--so', 'padrao-dev'], { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } })
  let r = rodar()
  assert(r.status === 1 && r.stderr.includes('PADRAO-DEV.md'), `sem o documento: ${r.status} ${r.stderr}`)
  copyFileSync(DEV_FALSO, join(repo, 'docs', 'PADRAO-DEV.md'))
  r = rodar()
  assert(r.status === 0, `instalar: ${r.status} ${r.stdout} ${r.stderr}`)
  const skill = lerNoHome(home, 'skills', 'padrao-dev', 'SKILL.md').toString('utf8')
  assert(skill === `---\nname: padrao-dev\ndescription: ${padrao('padrao-dev').descricao}\n---\n\n# Padrão técnico (falso)\n\nTexto de prova.\n`, skill)
  const claude = lerNoHome(home, 'CLAUDE.md').toString('utf8')
  assert(claude.includes('<!-- mikoshi:padrao-dev -->') && !claude.includes('mikoshi:padrao-ia'), 'só o bloco do padrao-dev')
  r = rodar('--conferir')
  assert(r.status === 0 && r.stdout.includes('padrao-dev: igual'), `igual: ${r.status} ${r.stdout}`)
  writeFileSync(join(repo, 'docs', 'PADRAO-DEV.md'), '# Padrão técnico (mudou)\n')
  r = rodar('--conferir')
  assert(r.status === 1 && r.stdout.includes('padrao-dev: difere (SKILL.md difere)'), `difere: ${r.status} ${r.stdout}`)
})

// Os dois padrões antigos: o SKILL.md tem de ser o formato de sempre, calculado aqui sem passar por `montarSkill`
// (não depende do git: depois do commit, comparar com o HEAD não provaria nada).
verificar('os dois padrões antigos geram o SKILL.md de sempre: cabeçalho de 4 linhas, linha em branco e o documento em LF', () => {
  for (const nome of ['padrao-spec-plan', 'padrao-ia']) {
    const p = padrao(nome)
    const doc = readFileSync(p.doc, 'utf8').replace(/\r\n/g, '\n').trim()
    const esperado = '---\nname: ' + nome + '\ndescription: ' + p.descricao + '\n---\n\n' + doc + '\n'
    assert(montarSkill(p, readFileSync(p.doc, 'utf8')) === esperado, `${nome}: montarSkill`)
    const home = homeTemporario()
    instalarLocal(montarItens([p]), home)
    assert(lerNoHome(home, 'skills', nome, 'SKILL.md').toString('utf8') === esperado, `${nome}: SKILL.md instalado`)
  }
})

for (const p of pastas) rmSync(p, { recursive: true, force: true })
console.log(falhou ? `\n${falhou} falha(s).` : '\nTudo certo.')
process.exit(falhou ? 1 : 0)
