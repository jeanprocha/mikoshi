#!/usr/bin/env node
/**
 * Teste da MEMÓRIA DO PROJETO (`ponte/memoria-do-projeto.mjs`, 15/11): nome da pasta, sementes, ponteiros, a mudança dos fatos de ambiente
 * e o histórico em git. Pasta temporária e git de verdade; sem rede e sem modelo.
 *
 * Rode com `node scripts/testar-memoria-do-projeto.mjs`.
 */
import { existsSync, lstatSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { execFileSync } from 'child_process'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'

const M = await import(pathToFileURL(join(process.cwd(), 'ponte/memoria-do-projeto.mjs')).href)
let falhas = 0
let total = 0
function ok(nome, cond, detalhe) {
  total++
  if (cond) console.log(`OK   - ${nome}`)
  else {
    falhas++
    console.log(`FALHOU - ${nome}${detalhe !== undefined ? `\n         ${String(detalhe).slice(0, 400)}` : ''}`)
  }
}
const ler = (p) => readFileSync(p, 'utf8')
const raiz = mkdtempSync(join(tmpdir(), 'memoria-teste-'))
const cenario = (nome) => {
  const home = join(raiz, nome, 'home')
  const casa = join(home, 'claude', 'rein')
  mkdirSync(casa, { recursive: true })
  return { home, casa, cwd: '/home/jean/projetos/rein', nome: 'REIN' }
}

// ---------------------------------------------------------------------------------------------------------------------------------
{
  const p = M.pastaDaMemoria('/home/jean', '/home/jean/projetos/rein').split('\\').join('/')
  ok('o nome da pasta de memória troca cada caractere não alfanumérico por "-"', p === '/home/jean/.claude/projects/-home-jean-projetos-rein/memory', p)
  const q = M.pastaDaMemoria('/h', '/home/jean/projetos/meu_app.v2').split('\\').join('/')
  ok('ponto e sublinhado também viram "-"', q === '/h/.claude/projects/-home-jean-projetos-meu-app-v2/memory', q)
  ok('o teto do índice é 200', M.TETO_DO_INDICE === 200)
}

// ---------------------------------------------------------------------------------------------------------------------------------
{
  const c = cenario('sementes')
  const r = M.garantirMemoria(c)
  const pasta = M.pastaDaMemoria(c.home, c.cwd)
  ok('a primeira chamada cria a pasta, as três sementes e o MEMORY.md', !r.erro && ['task.md', 'pendencia.md', 'feitas.md'].every((a) => existsSync(join(pasta, a))) && existsSync(join(pasta, 'MEMORY.md')) && r.criados.length === 4, JSON.stringify(r))
  ok('task.md: título, regra dos números, seções Agora e Depois', ler(join(pasta, 'task.md')).startsWith('# Tarefas — REIN\n') && ler(join(pasta, 'task.md')).includes('Cada uma tem número fixo (T1, T2…): não renumere. Subtarefa: T3.1.') && ler(join(pasta, 'task.md')).includes('## Agora') && ler(join(pasta, 'task.md')).includes('## Depois'))
  ok('pendencia.md e feitas.md: título com o nome e o parágrafo combinado', ler(join(pasta, 'pendencia.md')).startsWith('# Pendências — REIN\n') && ler(join(pasta, 'pendencia.md')).includes('(P1, P2…)') && ler(join(pasta, 'feitas.md')).startsWith('# Feitas — REIN\n') && ler(join(pasta, 'feitas.md')).includes('não é carregado na conversa'))
  const indice = ler(join(pasta, 'MEMORY.md'))
  ok('o índice nasce com as duas linhas de ponteiro', indice.includes('- [Tarefas](task.md) — o que o Jean priorizou; leia antes de planejar ou de avaliar um cartão') && indice.includes('- [Pendências](pendencia.md) — achados ainda sem decisão') && M.linhasDoIndice(pasta) === 2, indice)
  ok('o atalho <casa>/memoria aponta para a pasta, ou é pulado sem erro (sem permissão de link)', r.link ? existsSync(join(c.casa, 'memoria', 'task.md')) : true)

  const antes = ler(join(pasta, 'task.md')) + ler(join(pasta, 'MEMORY.md'))
  const r2 = M.garantirMemoria(c)
  ok('a segunda chamada não cria, não move e não muda nada', !r2.erro && r2.criados.length === 0 && r2.ponteiros.length === 0 && !r2.movido && ler(join(pasta, 'task.md')) + ler(join(pasta, 'MEMORY.md')) === antes, JSON.stringify(r2))
}

// ---------------------------------------------------------------------------------------------------------------------------------
{
  const c = cenario('existente')
  const pasta = M.pastaDaMemoria(c.home, c.cwd)
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'task.md'), '# Minhas tarefas\n- T1 já escrita\n', 'utf8')
  writeFileSync(join(pasta, 'MEMORY.md'), '- [Perfil](perfil.md) — quem é o Jean\n- [Tarefas](task.md) — já tinha esta', 'utf8')
  const r = M.garantirMemoria(c)
  const indice = ler(join(pasta, 'MEMORY.md'))
  ok('task.md que já existe não é sobrescrito; só as sementes que faltam nascem', ler(join(pasta, 'task.md')) === '# Minhas tarefas\n- T1 já escrita\n' && existsSync(join(pasta, 'pendencia.md')) && !r.criados.includes('task.md'))
  ok('o índice mantém o que tinha (sem duplicar o ponteiro das tarefas) e ganha só o que faltava, em linha própria', indice.startsWith('- [Perfil](perfil.md) — quem é o Jean\n- [Tarefas](task.md) — já tinha esta\n') && (indice.match(/\(task\.md\)/g) ?? []).length === 1 && indice.includes('- [Pendências](pendencia.md)') && !indice.includes('esta- [Pend'), indice)
}

// ---------------------------------------------------------------------------------------------------------------------------------
{
  const c = cenario('fatos')
  const pasta = M.pastaDaMemoria(c.home, c.cwd)
  const antigo = join(c.casa, 'fatos-de-ambiente.md')
  writeFileSync(antigo, '2026-11-13 — cidade vai pelo nome (fonte: 7.5)\n', 'utf8')
  // A Arquiteta ainda lê o caminho antigo (ponte-arquiteta.mjs): o arquivo vai para a memória e o caminho antigo vira link. Num Windows sem privilégio de link
  // simbólico o teste cai no link físico (a leitura é a mesma); o ramo de falha é coberto com um criador de link que lança.
  const criarLink = (alvo, caminho, tipo) => {
    try {
      symlinkSync(alvo, caminho, tipo)
    } catch {
      linkSync(alvo, caminho)
    }
  }
  const r = M.garantirMemoria({ ...c, criarLink })
  const indice = ler(join(pasta, 'MEMORY.md'))
  ok('os fatos de ambiente da casa são MOVIDOS para a memória, com a linha no índice', r.movido && !r.naoMigrou && ler(join(pasta, 'fatos-de-ambiente.md')).includes('cidade vai pelo nome') && indice.includes('- [Fatos de ambiente](fatos-de-ambiente.md) — o que foi medido no ambiente de teste, com data e fonte'), JSON.stringify(r))
  ok('a leitura pelo caminho antigo (a da Arquiteta) devolve o mesmo conteúdo, pelo link', existsSync(antigo) && ler(antigo) === ler(join(pasta, 'fatos-de-ambiente.md')) && ler(antigo).includes('cidade vai pelo nome'))
  const r2 = M.garantirMemoria({ ...c, criarLink })
  ok('mover de novo não há: a segunda chamada não muda o índice, o arquivo nem o link', !r2.movido && !r2.naoMigrou && ler(join(pasta, 'MEMORY.md')) === indice && ler(antigo).includes('cidade vai pelo nome'))

  // O link não pode ser criado: o movimento é desfeito, o índice fica sem a linha e o retorno diz que não migrou; na próxima subida tenta de novo.
  const e = cenario('fatos-sem-link')
  const pastaE = M.pastaDaMemoria(e.home, e.cwd)
  const antigoE = join(e.casa, 'fatos-de-ambiente.md')
  writeFileSync(antigoE, 'fato que não pode se perder\n', 'utf8')
  const falha = () => {
    throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' })
  }
  const re = M.garantirMemoria({ ...e, criarLink: falha })
  ok('sem link: o arquivo continua no lugar antigo, a memória não o tem, o índice não ganha a linha e o retorno diz que não migrou', re.naoMigrou === true && !re.movido && !re.erro && ler(antigoE) === 'fato que não pode se perder\n' && !lstatSync(antigoE).isSymbolicLink() && !existsSync(join(pastaE, 'fatos-de-ambiente.md')) && !ler(join(pastaE, 'MEMORY.md')).includes('fatos-de-ambiente'), JSON.stringify(re))
  const re2 = M.garantirMemoria({ ...e, criarLink })
  ok('na subida seguinte, com o link possível, migra e a leitura antiga segue igual', re2.movido && !re2.naoMigrou && ler(antigoE) === 'fato que não pode se perder\n' && ler(join(pastaE, 'fatos-de-ambiente.md')) === 'fato que não pode se perder\n' && ler(join(pastaE, 'MEMORY.md')).includes('(fatos-de-ambiente.md)'), JSON.stringify(re2))

  const d = cenario('fatos-ja-na-memoria')
  const pastaD = M.pastaDaMemoria(d.home, d.cwd)
  mkdirSync(pastaD, { recursive: true })
  writeFileSync(join(pastaD, 'fatos-de-ambiente.md'), 'o da memória\n', 'utf8')
  writeFileSync(join(d.casa, 'fatos-de-ambiente.md'), 'o da casa\n', 'utf8')
  const rd = M.garantirMemoria(d)
  ok('com fatos já na memória, o da casa fica onde está e nada é sobrescrito', !rd.movido && ler(join(pastaD, 'fatos-de-ambiente.md')) === 'o da memória\n' && ler(join(d.casa, 'fatos-de-ambiente.md')) === 'o da casa\n' && !ler(join(pastaD, 'MEMORY.md')).includes('fatos-de-ambiente'))
}

// ---------------------------------------------------------------------------------------------------------------------------------
{
  const c = cenario('erro')
  // a pasta de memória não pode ser criada: um ARQUIVO ocupa o lugar de `.claude`
  writeFileSync(join(c.home, '.claude'), 'arquivo', 'utf8')
  let lancou = false
  let r = null
  try { r = M.garantirMemoria(c) } catch { lancou = true }
  ok('garantirMemoria nunca lança: o erro vira campo `erro`', !lancou && typeof r?.erro === 'string' && r.erro.length > 0, JSON.stringify(r))
}

// ---------------------------------------------------------------------------------------------------------------------------------
{
  const c = cenario('historico')
  M.garantirMemoria(c)
  const pasta = M.pastaDaMemoria(c.home, c.cwd)
  const gitdir = join(c.casa, '.memoria.git')
  const h1 = M.registrarHistorico({ pasta, casa: c.casa, mensagem: 'projeto rein: turno' })
  ok('o primeiro turno cria o repositório FORA da pasta de memória e commita as sementes', Boolean(h1.commit) && h1.arquivos.includes('task.md') && h1.arquivos.includes('MEMORY.md') && existsSync(join(gitdir, 'HEAD')) && !existsSync(join(pasta, '.git')), JSON.stringify(h1))
  const h2 = M.registrarHistorico({ pasta, casa: c.casa, mensagem: 'projeto rein: turno' })
  ok('turno sem mudança: { nada: true }, sem commit novo', h2.nada === true && !h2.commit && !h2.erro, JSON.stringify(h2))
  writeFileSync(join(pasta, 'task.md'), `${ler(join(pasta, 'task.md'))}- T1 primeira tarefa\n`, 'utf8')
  writeFileSync(join(pasta, 'decisão-acentuada.md'), 'nota\n', 'utf8')
  const h3 = M.registrarHistorico({ pasta, casa: c.casa, mensagem: 'atividade ca-x: turno' })
  ok('mudança dá commit com os arquivos, e o nome com acento sai sem aspas nem octal', Boolean(h3.commit) && h3.arquivos.includes('task.md') && h3.arquivos.includes('decisão-acentuada.md'), JSON.stringify(h3))
  const log = execFileSync('git', [`--git-dir=${gitdir}`, 'log', '--format=%an <%ae> %s'], { encoding: 'utf8' }).trim().split('\n')
  ok('o autor é a Mikoshi e a mensagem diz o tipo, a chave e "turno"; são 2 commits', log.length === 2 && log[0] === 'Mikoshi <mikoshi@localhost> atividade ca-x: turno' && log[1].endsWith('projeto rein: turno'), log.join(' | '))
  // outra sessão do mesmo projeto segurando o índice: erro, sem lançar; no turno seguinte volta a funcionar
  writeFileSync(join(gitdir, 'index.lock'), '', 'utf8')
  writeFileSync(join(pasta, 'pendencia.md'), `${ler(join(pasta, 'pendencia.md'))}- P1 achado\n`, 'utf8')
  const h4 = M.registrarHistorico({ pasta, casa: c.casa, mensagem: 'projeto rein: turno' })
  ok('index.lock de outra sessão: devolve `erro` sem lançar', typeof h4.erro === 'string' && h4.erro.length > 0 && !h4.commit, JSON.stringify(h4))
  rmSync(join(gitdir, 'index.lock'), { force: true })
  const h5 = M.registrarHistorico({ pasta, casa: c.casa, mensagem: 'projeto rein: turno' })
  ok('sem o lock, o turno seguinte commita o que ficou para trás', Boolean(h5.commit) && h5.arquivos.includes('pendencia.md'), JSON.stringify(h5))
  let lancou = false
  let h6 = null
  try { h6 = M.registrarHistorico({ pasta, casa: c.casa, mensagem: 'x', git: 'git-que-nao-existe-aqui' }) } catch { lancou = true }
  ok('git que falha (executável ausente): `erro`, nunca exceção', !lancou && typeof h6?.erro === 'string' && h6.erro.length > 0, JSON.stringify(h6))
  ok('linhasDoIndice conta as linhas do MEMORY.md e dá 0 sem o arquivo', M.linhasDoIndice(pasta) === 2 && M.linhasDoIndice(join(raiz, 'nao-existe')) === 0)
  writeFileSync(join(pasta, 'MEMORY.md'), `${'- linha\n'.repeat(M.TETO_DO_INDICE + 5)}`, 'utf8')
  ok('linhasDoIndice passa de 200 quando o índice passa', M.linhasDoIndice(pasta) === M.TETO_DO_INDICE + 5)
}

rmSync(raiz, { recursive: true, force: true })
if (falhas) {
  console.log(`\nFALHOU: ${falhas} de ${total}`)
  process.exit(1)
}
console.log(`\nOK: ${total} verificações da memória do projeto passaram`)
