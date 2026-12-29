#!/usr/bin/env node
// Prova do por-conta.mjs sem a VPS: um "git do cliente" e uma "VPS" de mentira numa pasta temporária
// (POR_CONTA_VPS=local faz os comandos remotos rodarem aqui). Rode com TMPDIR apontando para onde pode sujar.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, lstatSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Em duas linhas de propósito: o mapa dos testes (scripts/lib/mapa-dos-testes.mjs) só lê `join` com um nível de parênteses,
// e é por este caminho que uma mudança na ferramenta faz esta suíte rodar no `--mudou`.
const AQUI = dirname(fileURLToPath(import.meta.url))
const FERRAMENTA = join(AQUI, '..', 'por-conta', 'por-conta.mjs')
const T = mkdtempSync(join(tmpdir(), 'testar-por-conta-'))
// Cada lado numa pasta-mãe própria, porque a raiz das tasks é irmã da raiz dos projetos.
const VPS = join(T, 'vps/projetos')
const NB = join(T, 'notebook/projetos')
const REF_VPS = join(T, 'vps/tasks/proj/referencia-do-azure')
const REF_NB = join(T, 'notebook/tasks/proj/referencia-do-azure')
const PROJ = `${VPS}/proj`
const PROTEGIDO = 'config/segredo.php'
const PROTEGIDO_DIR = 'chaves'
// A CLI de verdade é da VPS; aqui basta uma que cumpra o contrato dela. A que dá certo anota também onde o cliente
// estava na hora, que é o que prova que a declaração veio antes do push.
const PONTE = join(T, 'ponte')
const PONTE_FALHA = join(T, 'ponte-falha')
const DECLARADOS = join(T, 'vps/tasks/proj/documentacao/envios-nossos.jsonl')
const CLI_DE_MENTIRA = `import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync } from 'node:fs'
const [acao, ...resto] = process.argv.slice(2)
const o = {}
const commits = []
for (let i = 0; i < resto.length; i += 2) {
  if (resto[i] === '--commit') commits.push(resto[i + 1])
  else o[resto[i].slice(2)] = resto[i + 1]
}
const pasta = o.home + '/tasks/' + o.projeto + '/documentacao'
const clienteNaHora = spawnSync('git', ['-C', process.env.CLIENTE_DE_MENTIRA, 'rev-parse', 'main'], { encoding: 'utf8' }).stdout.trim()
mkdirSync(pasta, { recursive: true })
appendFileSync(pasta + '/envios-nossos.jsonl', JSON.stringify({ acao, ...o, commits, clienteNaHora }) + '\\n')
console.log(JSON.stringify({ ok: true, declarado: true, declarados: commits.length, arquivo: pasta + '/envios-nossos.jsonl' }))
`
const CLI_QUE_FALHA = `console.log(JSON.stringify({ ok: false, erro: 'disco cheio de mentira' }))
process.exit(2)
`
// Anota o que chegou, ao lado de si mesma, e responde o que a variante mandar.
const registroDeMentira = (resposta, codigo = 0) => `import { appendFileSync, readFileSync } from 'node:fs'
const entrada = readFileSync(0, 'utf8')
appendFileSync(new URL('recebido.jsonl', import.meta.url), JSON.stringify({ args: process.argv.slice(2), entrada }) + '\\n')
console.log(${JSON.stringify(resposta)})
process.exit(${codigo})
`
const SUCESSO = { ok: true, gravado: true, id: 'R12' }
const declarados = () => existsSync(DECLARADOS) ? readFileSync(DECLARADOS, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []
let falhas = 0

const conferir = (nome, ok, detalhe = '') => {
  console.log(`${ok ? 'passou' : 'FALHOU'}  ${nome}${ok ? '' : `\n        ${detalhe}`}`)
  if (!ok) falhas++
}
const sh = (cwd, cmd, ...args) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' })
  return { ...r, saida: `${r.stdout}${r.stderr}` }
}
const g = (cwd, ...args) => {
  const r = sh(cwd, 'git', '-c', 'commit.gpgsign=false', ...args)
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.saida}`)
  return r.stdout.trim()
}
const escrever = (caminho, texto) => { mkdirSync(dirname(caminho), { recursive: true }); writeFileSync(caminho, texto) }
const commitar = (pasta, arquivo, texto, msg) => { escrever(join(pasta, arquivo), texto); g(pasta, 'add', '--sparse', arquivo); g(pasta, 'commit', '-qm', msg) }

const ambiente = {
  ...process.env,
  POR_CONTA_VPS: 'local',
  POR_CONTA_RAIZ: NB,
  POR_CONTA_RAIZ_VPS_TESTE: VPS,
  POR_CONTA_CONFIG_TESTE: join(T, 'config.json'),
  POR_CONTA_PONTE_TESTE: PONTE,
  CLIENTE_DE_MENTIRA: join(T, 'cliente.git'),
  // Sem o git global da máquina, o teste não depende (nem vaza) da identidade de quem roda.
  GIT_CONFIG_GLOBAL: join(T, 'gitconfig')
}
const pc = (args, env = ambiente) => {
  const r = spawnSync('node', [FERRAMENTA, ...args], { encoding: 'utf8', env })
  return { status: r.status, saida: `${r.stdout}${r.stderr}` }
}
const espera = (nome, args, codigo, trecho) => {
  const r = pc(args)
  conferir(nome, r.status === codigo && r.saida.includes(trecho), `código ${r.status}; ${r.saida.trim().split('\n').slice(-4).join(' | ')}`)
  return r
}

// Retrato do que importa numa segunda rodada; index e FETCH_HEAD o próprio git regrava sem mudar nada.
function retrato (pasta, rel = '') {
  return readdirSync(join(pasta, rel), { withFileTypes: true }).flatMap((e) => {
    const r = rel ? `${rel}/${e.name}` : e.name
    if (['index', 'FETCH_HEAD'].includes(e.name) && r.includes('.git/')) return []
    if (e.isDirectory()) return e.name === 'objects' ? [] : retrato(pasta, r)
    const s = lstatSync(join(pasta, r))
    return [`${r}:${s.size}:${s.mtimeMs}`]
  })
}

try {
  // ---------- montagem
  writeFileSync(ambiente.GIT_CONFIG_GLOBAL, '[user]\n name = Teste\n email = teste@exemplo.test\n[init]\n defaultBranch = main\n')
  process.env.GIT_CONFIG_GLOBAL = ambiente.GIT_CONFIG_GLOBAL
  const cliente = join(T, 'cliente.git')
  escrever(join(PONTE, 'envios-nossos.mjs'), CLI_DE_MENTIRA)
  escrever(join(PONTE_FALHA, 'envios-nossos.mjs'), CLI_QUE_FALHA)
  const semente = join(T, 'semente')
  g(T, 'init', '-q', '--bare', '-b', 'main', cliente)
  g(T, 'clone', '-q', cliente, semente)
  commitar(semente, 'app/codigo.php', 'um\n', 'inicio')
  commitar(semente, PROTEGIDO, 'valor-secreto\n', 'protegido rastreado')
  commitar(semente, `${PROTEGIDO_DIR}/a.pem`, 'chave\n', 'pasta protegida')
  g(semente, 'push', '-q', 'origin', 'main')
  const clone = `${PROJ}/Repo`
  g(T, 'clone', '-q', cliente, clone)
  escrever(join(clone, '.git/info/exclude'), '# comentario\ndocs/.IA/\n')
  escrever(join(clone, 'docs/.IA/nota.md'), 'conhecimento\n')
  // A VPS anda atrasada na branch local: a verdade tem de ser o refs/remotes/origin dela.
  commitar(semente, 'app/novo.php', 'novo\n', 'andou no cliente')
  g(semente, 'push', '-q', 'origin', 'main')
  escrever(`${VPS}/CLAUDE.md`, 'comum\n')
  escrever(`${PROJ}/CLAUDE.md`, 'do projeto\n')
  escrever(`${PROJ}/docs/guia.md`, 'guia\n')
  escrever(`${PROJ}/apoio-7/provas/nota.txt`, 'prova\n')
  escrever(`${PROJ}/apoio-7/provas/base/config/segredo.php`, 'retrato\n')
  g(clone, 'worktree', 'add', '-q', '-b', 'na-vps', `${PROJ}/apoio-7/Repo`)
  escrever(`${PROJ}/conclusao-7.md`, 'texto\n')
  writeFileSync(ambiente.POR_CONTA_CONFIG_TESTE, JSON.stringify({
    projeto: 'proj',
    git: { identidadeDosCommits: { nome: 'Pessoa Teste', email: 'pessoa@exemplo.test' } },
    repositorios: [{ nome: 'Repo', pasta: clone, branchBase: 'main', naoLerNemCitar: [PROTEGIDO, PROTEGIDO_DIR] }]
  }))
  escrever(`${REF_VPS}/7.md`, 'retrato do card\n')
  escrever(`${REF_VPS}/anexos/7/print.png`, 'imagem\n')
  escrever(`${REF_VPS}/anexos/7/pedido.pdf`, 'pdf\n')
  const local = join(NB, 'proj/Repo')
  const semProtegido = (arvore) => !existsSync(join(arvore, PROTEGIDO)) && !existsSync(join(arvore, PROTEGIDO_DIR))

  // ---------- trazer
  const plano = espera('trazer --ensaio', ['trazer', 'proj', '7', '--ensaio'], 0, 'nada foi mudado')
  conferir('anexos: ensaio diz o que viria e não cria nada local', plano.saida.includes('2 anexo(s)') && plano.saida.includes('traria o retrato') && !existsSync(join(T, 'notebook')), plano.saida)
  const primeira = espera('trazer', ['trazer', 'proj', '7'], 0, 'ok:')
  conferir('avisa cópia de trabalho na pasta do card', primeira.saida.includes('OUTRA SESSÃO'), primeira.saida)
  conferir('clone sem os protegidos', semProtegido(local))
  conferir('árvore na base do cliente, não na branch atrasada da VPS', existsSync(join(local, 'app/novo.php')))
  conferir('status limpo', g(local, 'status', '--porcelain') === '', g(local, 'status', '--porcelain'))
  conferir('conhecimento, docs e CLAUDE.md vieram', ['proj/Repo/docs/.IA/nota.md', 'proj/docs/guia.md', 'proj/CLAUDE.md', 'CLAUDE.md'].every((f) => existsSync(join(NB, f))))
  conferir('card veio sem a cópia git e sem arquivo com nome protegido', existsSync(join(NB, 'proj/apoio-7/provas/nota.txt')) && existsSync(join(NB, 'proj/conclusao-7.md')) && !existsSync(join(NB, 'proj/apoio-7/Repo')) && !existsSync(join(NB, 'proj/apoio-7/provas/base/config/segredo.php')))
  conferir('commit sem assinatura e identidade locais', g(local, 'config', '--local', 'commit.gpgsign') === 'false' && g(local, 'config', '--local', 'user.name') === 'Pessoa Teste')
  conferir('saída não mostra a identidade', !primeira.saida.includes('Pessoa Teste') && !primeira.saida.includes('pessoa@'))
  conferir('anexos: retrato e os dois arquivos no caminho espelhado', ['7.md', 'anexos/7/print.png', 'anexos/7/pedido.pdf'].every((f) => existsSync(join(REF_NB, f))) && primeira.saida.includes(`2 anexo(s) em ${join(REF_NB, 'anexos/7')}`), primeira.saida)
  const push = sh(local, 'git', 'push', 'origin', 'HEAD:main')
  conferir('git push origin falha pelo pushurl', push.status !== 0 && push.saida.includes('nao-use-git-push'), push.saida)
  const antes = retrato(NB)
  espera('trazer de novo', ['trazer', 'proj', '7'], 0, 'ok:')
  const depois = retrato(NB)
  const mudou = [...depois.filter((x) => !antes.includes(x)), ...antes.filter((x) => !depois.includes(x))]
  conferir('segunda rodada não muda nada', !mudou.length, mudou.slice(0, 8).join(' '))

  // ---------- anexos
  rmSync(`${REF_VPS}/anexos/7/pedido.pdf`)
  espera('anexos: trazer depois de sumir um na VPS', ['trazer', 'proj', '7'], 0, '1 anexo(s)')
  conferir('anexos: o que sumiu na VPS sai daqui', !existsSync(`${REF_NB}/anexos/7/pedido.pdf`) && existsSync(`${REF_NB}/anexos/7/print.png`))
  escrever(`${REF_VPS}/anexos/7/pedido.pdf`, 'pdf\n')
  espera('anexos: volta o segundo', ['trazer', 'proj', '7'], 0, '2 anexo(s)')
  const semCard = pc(['trazer', 'proj'])
  const semAnexo = espera('anexos: card sem anexos dá ok', ['trazer', 'proj', '8'], 0, 'sem anexos na VPS')
  const quantosAvisos = (r) => r.saida.split('\n').filter((l) => l.startsWith('aviso:')).length
  conferir('anexos: card sem anexos não gera aviso nem pasta', quantosAvisos(semAnexo) === quantosAvisos(semCard) && !existsSync(`${REF_NB}/anexos/8`) && !existsSync(`${REF_NB}/8.md`), semAnexo.saida)

  // ---------- copia
  espera('copia', ['copia', 'proj', '7', 'Repo'], 0, 'ok: cópia criada')
  const copia = join(NB, 'proj/apoio-7/Repo')
  conferir('cópia na branch task-7 e sem os protegidos', g(copia, 'branch', '--show-current') === 'task-7' && semProtegido(copia) && existsSync(join(copia, 'app/novo.php')))
  conferir('cópia com status limpo', g(copia, 'status', '--porcelain') === '', g(copia, 'status', '--porcelain'))
  espera('copia de novo só informa', ['copia', 'proj', '7', 'Repo'], 0, 'já existia')

  // ---------- enviar
  const provisorias = () => g(clone, 'for-each-ref', 'refs/heads/por-conta')
  const noCliente = () => g(cliente, 'rev-parse', 'main')
  espera('enviar sem commit: nada a enviar', ['enviar', 'proj', 'Repo', 'task-7'], 1, 'nada a enviar')
  conferir('provisória não fica (nada a enviar)', provisorias() === '')
  escrever(join(copia, 'app/codigo.php'), 'dois\n')
  espera('enviar com mudança não commitada', ['enviar', 'proj', 'Repo', 'task-7'], 1, 'não commitada')
  g(copia, 'commit', '-qam', 'mudanca da tarefa')
  conferir('commit na cópia não mexe nos protegidos', g(copia, 'diff', '--name-only', 'origin/main', 'HEAD') === 'app/codigo.php' && g(copia, 'show', `HEAD:${PROTEGIDO}`) === 'valor-secreto' && g(copia, 'status', '--porcelain') === '')
  const antesDoEnsaio = noCliente()
  const doEnsaio = espera('enviar --ensaio', ['enviar', 'proj', 'Repo', 'task-7', '--ensaio'], 0, 'NADA foi enviado')
  conferir('declaração: ensaio só diz que declararia, sem criar o .jsonl', doEnsaio.saida.includes('declararia o envio à documentação (1 commit(s), card 7)') && !existsSync(DECLARADOS), doEnsaio.saida)
  conferir('ensaio não mudou o cliente nem deixou provisória', noCliente() === antesDoEnsaio && provisorias() === '')
  const cabecaDaVps = () => g(clone, 'rev-parse', 'HEAD')
  const antesNaVps = cabecaDaVps()
  conferir('clone da VPS: ensaio diz que seria avançado e não mexe na árvore', doEnsaio.saida.includes('o clone da VPS seria avançado') && antesNaVps !== antesDoEnsaio && g(clone, 'status', '--porcelain') === '', doEnsaio.saida)
  const deVerdade = espera('enviar de verdade', ['enviar', 'proj', 'Repo', 'task-7'], 0, 'ok: enviado')
  const [dito, ...aMais] = declarados()
  conferir('declaração: repositório, sha completo e card do caminho apoio-<card>', !aMais.length && dito?.acao === 'declarar' && dito.projeto === 'proj' && dito.repositorio === 'Repo' && dito.commits.join() === g(copia, 'rev-parse', 'HEAD') && dito.commits[0].length === 40 && dito.card === '7' && dito.home === join(T, 'vps') && deVerdade.saida.includes('documentação: envio declarado (1 commit(s), card 7)'), JSON.stringify(declarados()) + deVerdade.saida)
  conferir('declaração: feita antes do push para o cliente', dito?.clienteNaHora === antesDoEnsaio && noCliente() === dito.commits[0], JSON.stringify(dito))
  conferir('cliente recebeu o commit e a provisória sumiu', noCliente() === g(copia, 'rev-parse', 'HEAD') && provisorias() === '')
  conferir('clone da VPS: na base e limpo, a árvore vai para o commit enviado', cabecaDaVps() === noCliente() && readFileSync(join(clone, 'app/codigo.php'), 'utf8') === 'dois\n' && deVerdade.saida.includes(`clone da VPS avançado para ${g(clone, 'rev-parse', '--short', 'HEAD')}\n`), deVerdade.saida)

  commitar(copia, 'app/codigo.php', 'tres\n', 'outra')
  g(semente, 'pull', '-q', 'origin', 'main')
  commitar(semente, 'app/alheio.php', 'x\n', 'outra pessoa')
  g(semente, 'push', '-q', 'origin', 'main')
  const andou = noCliente()
  espera('base que andou', ['enviar', 'proj', 'Repo', 'task-7'], 1, 'a base andou')
  conferir('base andou: cliente intacto e sem provisória', noCliente() === andou && provisorias() === '')

  g(local, 'fetch', '-q', 'origin')
  g(copia, 'merge', '-q', '--no-edit', 'origin/main')
  g(copia, 'update-index', '--add', '--cacheinfo', `100644,${g(copia, 'rev-parse', 'HEAD:app/codigo.php')},${PROTEGIDO}`)
  g(copia, 'commit', '-qm', 'mexe no protegido')
  // update-index tira a marca de fora-do-sparse; sem ela a falta do arquivo apareceria como mudança não commitada.
  g(copia, 'update-index', '--skip-worktree', PROTEGIDO)
  espera('diff que toca protegido', ['enviar', 'proj', 'Repo', 'task-7'], 1, 'arquivo protegido')
  g(copia, 'revert', '--no-edit', 'HEAD')
  espera('protegido alterado e desfeito no histórico', ['enviar', 'proj', 'Repo', 'task-7'], 1, 'arquivo protegido')
  conferir('protegido: cliente intacto e sem provisória', noCliente() === andou && provisorias() === '')

  // Recusa do servidor depois de a provisória já estar na VPS: é o caso que prova a limpeza no erro.
  g(copia, 'reset', '-q', '--hard', 'HEAD~2')
  escrever(join(cliente, 'hooks/pre-receive'), '#!/bin/sh\necho recusado\nexit 1\n')
  sh(T, 'chmod', '+x', join(cliente, 'hooks/pre-receive'))
  espera('cliente recusa o push', ['enviar', 'proj', 'Repo', 'task-7'], 1, 'recusou')
  conferir('provisória some mesmo com o push recusado', provisorias() === '' && noCliente() === andou)
  rmSync(join(cliente, 'hooks/pre-receive'))

  // ---------- declaração do envio
  // Commit vazio sobre a base: dá o que enviar sem precisar de cópia de trabalho.
  const novoCommit = (branch) => {
    const sha = g(local, 'commit-tree', 'origin/main^{tree}', '-p', 'origin/main', '-m', branch)
    g(local, 'update-ref', `refs/heads/${branch}`, sha)
    return sha
  }
  const enviarNova = (branch, env = ambiente) => {
    const sha = novoCommit(branch)
    const quantos = declarados().length
    const r = pc(['enviar', 'proj', 'Repo', branch], env)
    return { ...r, sha, novos: declarados().slice(quantos), subiu: r.status === 0 && noCliente() === sha && provisorias() === '' }
  }
  const comDigitos = enviarNova('task/22685-cbenef')
  conferir('declaração: fora de apoio-<card>, o card vem dos dígitos da branch', comDigitos.subiu && comDigitos.novos.length === 1 && comDigitos.novos[0].card === '22685' && comDigitos.novos[0].commits.join() === comDigitos.sha, comDigitos.saida)
  const semDigitos = enviarNova('ajuste-v2-123')
  conferir('declaração: sem 4 a 7 dígitos, vai sem card', semDigitos.subiu && semDigitos.novos.length === 1 && !('card' in semDigitos.novos[0]) && semDigitos.saida.includes('envio declarado (1 commit(s))\n'), semDigitos.saida)
  const outraCopia = join(T, 'avulsa/apoio-31/Repo')
  g(local, 'worktree', 'add', '-q', '-b', 'task-99999', outraCopia, 'origin/main')
  g(outraCopia, 'commit', '-q', '--allow-empty', '-m', 'na copia')
  const antesDaCopia = declarados().length
  const doCaminho = pc(['enviar', 'proj', 'Repo', 'task-99999'])
  conferir('declaração: o caminho apoio-<card> vale mais que o nome da branch', doCaminho.status === 0 && declarados()[antesDaCopia]?.card === '31', doCaminho.saida)

  const copiaDaTask = join(T, 'avulsa/apoio-T3/Repo')
  g(local, 'worktree', 'add', '-q', '-b', 'ajuste-da-task', copiaDaTask, 'origin/main')
  g(copiaDaTask, 'commit', '-q', '--allow-empty', '-m', 'na copia da task')
  const antesDaTask = declarados().length
  const daTask = pc(['enviar', 'proj', 'Repo', 'ajuste-da-task'])
  conferir('card de task: o envio é declarado com o id da pasta apoio-T3', daTask.status === 0 && declarados()[antesDaTask]?.card === 'T3', daTask.saida)

  // Um merge no meio: sobe junto, mas não é declarado.
  const primeiro = novoCommit('task-5005')
  const segundo = g(local, 'commit-tree', 'origin/main^{tree}', '-p', primeiro, '-m', 'segundo')
  const juncao = g(local, 'commit-tree', 'origin/main^{tree}', '-p', 'origin/main', '-p', segundo, '-m', 'merge')
  g(local, 'update-ref', 'refs/heads/task-5005', juncao)
  const antesDosDois = declarados().length
  const dois = pc(['enviar', 'proj', 'Repo', 'task-5005'])
  const chamadas = declarados().slice(antesDosDois)
  conferir('declaração: 2 commits numa chamada só, do mais antigo ao mais novo, sem o merge', dois.status === 0 && noCliente() === juncao && chamadas.length === 1 && chamadas[0].commits.join() === [primeiro, segundo].join() && dois.saida.includes('envio declarado (2 commit(s), card 5005)'), JSON.stringify(chamadas) + dois.saida)

  const semDeclarar = (nome, branch, ponte, motivo) => {
    const r = enviarNova(branch, { ...ambiente, POR_CONTA_PONTE_TESTE: ponte })
    conferir(nome, r.subiu && !r.novos.length && r.saida.includes(`aviso: não declarei o envio à documentação (${motivo}`) && r.saida.includes('como de outra equipe') && !r.saida.includes('envio declarado'), r.saida)
  }
  semDeclarar('declaração: CLI que falha avisa e o push acontece', 'task-4001', PONTE_FALHA, 'disco cheio de mentira)')
  semDeclarar('declaração: CLI ausente avisa e o push acontece', 'task-4002', join(T, 'sem-ponte'), 'a VPS não tem o envios-nossos.mjs)')
  escrever(join(T, 'ponte-torta/envios-nossos.mjs'), "console.log('isto não é JSON')\n")
  semDeclarar('declaração: saída que não é JSON avisa e o push acontece', 'task-4003', join(T, 'ponte-torta'), 'resposta que não é a esperada)')
  semDeclarar('declaração: sem POR_CONTA_PONTE_TESTE avisa e o push acontece', 'task-4004', '', 'POR_CONTA_PONTE_TESTE não definida)')

  // ---------- clone da VPS que não pode ser avançado
  const naoAvanca = (nome, branch, motivo) => {
    const antes = [cabecaDaVps(), g(clone, 'status', '--porcelain')].join()
    novoCommit(branch)
    const ensaiado = pc(['enviar', 'proj', 'Repo', branch, '--ensaio'])
    conferir(`clone da VPS ${nome}: ensaio diz que não seria avançado`, ensaiado.status === 0 && ensaiado.saida.includes(`o clone da VPS não seria avançado (${motivo}`), ensaiado.saida)
    const r = enviarNova(branch)
    conferir(`clone da VPS ${nome}: o envio vale, avisa e não avança`, r.subiu && r.saida.includes('ok: enviado') && r.saida.includes(`aviso: o clone da VPS não foi avançado (${motivo}`) && r.saida.includes('git merge --ff-only origin/main') && !r.saida.includes('clone da VPS avançado') && [cabecaDaVps(), g(clone, 'status', '--porcelain')].join() === antes, r.saida)
  }
  g(clone, 'checkout', '-q', '-b', 'outra-coisa')
  naoAvanca('em outra branch', 'task-4101', 'está na branch outra-coisa, e não em main)')
  g(clone, 'checkout', '-q', 'main')
  escrever(join(clone, 'app/codigo.php'), 'mexido na VPS\n')
  naoAvanca('sujo', 'task-4102', 'tem mudanças')
  g(clone, 'checkout', '-q', '--', 'app/codigo.php')
  const semMudanca = cabecaDaVps()
  g(clone, 'commit', '-q', '--allow-empty', '-m', 'commit feito só na VPS')
  const soDaVps = cabecaDaVps()
  const divergido = enviarNova('task-4103')
  conferir('clone da VPS com commit próprio: o avanço falha, o envio vale e o commit dele fica', divergido.subiu && divergido.saida.includes('aviso: o clone da VPS não foi avançado (o avanço falhou') && cabecaDaVps() === soDaVps, divergido.saida)
  g(clone, 'reset', '-q', '--hard', semMudanca)

  // ---------- devolver
  escrever(join(NB, 'proj/apoio-7/anotacao.md'), 'volta\n')
  escrever(join(NB, 'proj/apoio-7/node_modules/x.js'), 'x\n')
  escrever(join(NB, 'proj/roteiro-7.md'), 'roteiro\n')
  const ensaio = espera('devolver --ensaio', ['devolver', 'proj', '7', '--ensaio'], 0, 'nada foi gravado')
  conferir('ensaio lista e não grava', ensaio.saida.includes('anotacao.md') && ensaio.saida.includes('roteiro-7.md') && !existsSync(`${PROJ}/roteiro-7.md`) && !existsSync(`${PROJ}/apoio-7/anotacao.md`), ensaio.saida)
  conferir('anexos: devolver --ensaio não apaga nada', ensaio.saida.includes('apagaria a cópia local') && ['7.md', 'anexos/7/print.png', 'anexos/7/pedido.pdf'].every((f) => existsSync(join(REF_NB, f))), ensaio.saida)
  const devolvido = espera('devolver', ['devolver', 'proj', '7'], 0, 'devolvido')
  conferir('anexos: devolver apaga a cópia local', devolvido.saida.includes('apaguei a cópia local') && !existsSync(`${REF_NB}/anexos/7`) && !existsSync(`${REF_NB}/7.md`), devolvido.saida)
  conferir('anexos: os originais da VPS ficam intactos', ['7.md', 'anexos/7/print.png', 'anexos/7/pedido.pdf'].every((f) => existsSync(join(REF_VPS, f))))

  escrever(`${REF_NB}/anexos/8/sobra.txt`, 'x\n')
  espera('anexos: devolver só com anexos locais limpa e dá ok', ['devolver', 'proj', '8'], 0, 'sem nada a devolver')
  conferir('anexos: a sobra foi apagada', !existsSync(`${REF_NB}/anexos/8`))
  espera('anexos: devolver sem nada continua erro', ['devolver', 'proj', '8'], 1, 'nada do card')

  // Envio que falha: um arquivo no lugar da pasta do card na "VPS" faz o rsync parar antes da limpeza.
  escrever(`${REF_NB}/anexos/7/print.png`, 'imagem\n')
  renameSync(`${PROJ}/apoio-7`, `${PROJ}/guardado`)
  writeFileSync(`${PROJ}/apoio-7`, 'x\n')
  espera('anexos: devolver com erro do rsync', ['devolver', 'proj', '7'], 1, 'rsync falhou')
  conferir('anexos: com erro no envio a cópia local fica', existsSync(`${REF_NB}/anexos/7/print.png`))
  rmSync(`${PROJ}/apoio-7`)
  renameSync(`${PROJ}/guardado`, `${PROJ}/apoio-7`)

  // Link no lugar da cópia local: apagar ou espelhar por ele alcançaria os originais.
  rmSync(`${REF_NB}/anexos/7`, { recursive: true })
  symlinkSync(`${REF_VPS}/anexos/7`, `${REF_NB}/anexos/7`)
  espera('anexos: devolver recusa link no lugar da cópia', ['devolver', 'proj', '7'], 1, 'não apaguei nada')
  espera('anexos: trazer recusa link no lugar da cópia', ['trazer', 'proj', '7'], 1, 'não apaguei nada')
  conferir('anexos: originais intactos depois do link', existsSync(`${REF_VPS}/anexos/7/print.png`) && existsSync(`${REF_VPS}/anexos/7/pedido.pdf`))
  rmSync(`${REF_NB}/anexos/7`)

  const juntas = pc(['trazer', 'proj'], { ...ambiente, POR_CONTA_RAIZ: join(T, 'vps/notebook') })
  conferir('anexos: modo de teste recusa raízes com as mesmas tasks', juntas.status === 1 && juntas.saida.includes('pastas-mãe'), juntas.saida)
  conferir('voltou o certo: sem a cópia git e sem node_modules', existsSync(`${PROJ}/apoio-7/anotacao.md`) && existsSync(`${PROJ}/roteiro-7.md`) && !existsSync(`${PROJ}/apoio-7/node_modules`) && !existsSync(`${PROJ}/apoio-7/Repo/app/alheio.php`))

  // ---------- tela, memória e argumentos
  writeFileSync(join(T, 'passos.json'), '[]')
  espera('tela --ensaio', ['tela', 'proj', '7', join(T, 'passos.json'), "o'brien", '--ensaio'], 1, 'entrarComo')
  espera('tela --ensaio com entrarComo', ['tela', 'proj', '7', join(T, 'passos.json'), 'suporte', '--ensaio'], 0, "'PC_ENTRAR_COMO=suporte'")
  conferir('tela --ensaio não criou nada', !existsSync(`${PROJ}/apoio-7/provas/tela`))
  espera('apelido com ;', ['trazer', 'proj;rm'], 1, 'apelido inválido')
  espera('card com letras', ['copia', 'proj', 'abc', 'Repo'], 1, 'card inválido')
  espera('branch com ..', ['enviar', 'proj', 'Repo', 'a..b'], 1, 'branch inválido')
  espera('bandeira desconhecida não vira execução real', ['devolver', 'proj', '7', '--ensaoi'], 1, 'opção não aceita')
  const semLocal = pc(['trazer', 'proj'], { ...ambiente, POR_CONTA_VPS: 'mikoshi' })
  conferir('variável de teste é recusada fora do modo local', semLocal.status === 1 && semLocal.saida.includes('só valem'), semLocal.saida)
  // Com "memoria", que não fala com a VPS: se a recusa quebrar, o teste não vira um comando real.
  const soPonte = { ...ambiente, POR_CONTA_VPS: 'mikoshi' }
  delete soPonte.POR_CONTA_CONFIG_TESTE
  delete soPonte.POR_CONTA_RAIZ_VPS_TESTE
  const comPonte = pc(['memoria', 'proj-que-nao-existe'], soPonte)
  conferir('POR_CONTA_PONTE_TESTE é recusada fora do modo de teste', comPonte.status === 1 && comPonte.saida.includes('POR_CONTA_PONTE_TESTE só valem'), comPonte.saida)
  const memo = pc(['memoria', 'proj-que-nao-existe'])
  conferir('memoria não montada sai 3', memo.status === 3, memo.saida)

  // ---------- registrar
  const recebidos = (ponte) => {
    const f = join(ponte, 'recebido.jsonl')
    return existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []
  }
  const ponteDeRegistro = (nome, fonte) => {
    const pasta = join(T, nome)
    escrever(join(pasta, 'registrar-trabalho.mjs'), fonte)
    return pasta
  }
  escrever(join(PONTE, 'registrar-trabalho.mjs'), registroDeMentira(JSON.stringify(SUCESSO)))
  const arquivoDe = (nome, conteudo) => {
    const f = join(T, 'registros', nome)
    escrever(f, typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo))
    return f
  }
  const trabalho = { assunto: 'ajuste do "cBenef"', conclusao: "linha um\nlinha dois com 'aspas' e $HOME", documentar: 'sim', fonte: 'card', gravado: 'nada' }
  const bom = arquivoDe('bom.json', trabalho)
  const registrarCom = (ponte, arquivo = bom, extra = []) => pc(['registrar', 'proj', '22685', arquivo, ...extra], { ...ambiente, POR_CONTA_PONTE_TESTE: ponte })

  const simples = registrarCom(PONTE)
  const [chegou] = recebidos(PONTE)
  const json = chegou && JSON.parse(chegou.entrada)
  conferir('registrar: a VPS recebe projeto, card como número e os campos do arquivo', json?.projeto === 'proj' && json.card === 22685 && Object.entries(trabalho).every(([k, v]) => json[k] === v) && Object.keys(json).length === 7 && chegou.args.join(' ') === `--home ${join(T, 'vps')}`, JSON.stringify(chegou))
  conferir('registrar: sucesso simples', simples.status === 0 && simples.saida === 'ok: trabalho registrado no card 22685 (R12)\n', simples.saida)
  const pedida = registrarCom(ponteDeRegistro('reg-pedida', registroDeMentira(JSON.stringify({ ...SUCESSO, documentacao: { pedida: true } }))))
  conferir('registrar: documentação pedida', pedida.status === 0 && pedida.saida === 'ok: trabalho registrado no card 22685 (R12)\ndocumentação: pedido feito\n', pedida.saida)
  const naoPedida = registrarCom(ponteDeRegistro('reg-nao-pedida', registroDeMentira(JSON.stringify({ ...SUCESSO, documentacao: { pedida: false, motivo: 'projeto sem passada' } }))))
  conferir('registrar: documentação não pedida vira aviso', naoPedida.status === 0 && naoPedida.saida === 'ok: trabalho registrado no card 22685 (R12)\naviso: projeto sem passada\n', naoPedida.saida)

  const falhaDaVps = (nome, ponte, motivo) => {
    const r = registrarCom(ponte)
    conferir(nome, r.status === 1 && r.saida.startsWith('erro: não registrei o trabalho (') && r.saida.includes(motivo) && !r.saida.includes('ok:'), `código ${r.status}; ${r.saida}`)
  }
  falhaDaVps('registrar: ok:false com código 2 é erro', ponteDeRegistro('reg-falha', registroDeMentira(JSON.stringify({ ok: false, erro: 'card desconhecido de mentira' }), 2)), 'card desconhecido de mentira')
  falhaDaVps('registrar: ok:false com código 0 é erro', ponteDeRegistro('reg-falha-zero', registroDeMentira(JSON.stringify({ ok: false, erro: 'recusado de mentira' }))), 'recusado de mentira')
  falhaDaVps('registrar: código diferente de 0 é erro mesmo com ok:true', ponteDeRegistro('reg-codigo', registroDeMentira(JSON.stringify(SUCESSO), 3)), 'código 3')
  falhaDaVps('registrar: saída que não é JSON é erro', ponteDeRegistro('reg-lixo', registroDeMentira('isto não é JSON')), 'resposta que não é a esperada')
  falhaDaVps('registrar: CLI ausente na VPS é erro', join(T, 'sem-ponte'), 'a VPS não tem o registrar-trabalho.mjs')
  falhaDaVps('registrar: sem POR_CONTA_PONTE_TESTE é erro', '', 'POR_CONTA_PONTE_TESTE não definida')

  const chamadasAntes = recebidos(PONTE).length
  const recusaLocal = (nome, arquivo, motivo) => {
    const r = registrarCom(PONTE, arquivo)
    conferir(`registrar: ${nome} é erro sem chamar a VPS`, r.status === 1 && r.saida.startsWith('erro: não registrei o trabalho (') && r.saida.includes(motivo) && recebidos(PONTE).length === chamadasAntes, r.saida)
  }
  recusaLocal('arquivo inexistente', join(T, 'registros/nao-ha.json'), 'não li o arquivo')
  recusaLocal('arquivo que não é JSON', arquivoDe('torto.json', '{ assunto'), 'não é JSON')
  recusaLocal('lista', arquivoDe('lista.json', [trabalho]), 'objeto JSON')
  recusaLocal('sem assunto', arquivoDe('sem.json', { conclusao: 'x' }), 'falta "assunto"')
  recusaLocal('conclusao em branco', arquivoDe('branco.json', { assunto: 'x', conclusao: '  \n' }), 'falta "conclusao"')
  recusaLocal('campo que não é texto', arquivoDe('numero.json', { ...trabalho, fonte: 3 }), '"fonte" precisa ser texto')
  recusaLocal('chave estranha', arquivoDe('estranha.json', { ...trabalho, 'conclução': 'x' }), 'conclução')
  recusaLocal('card diferente do argumento', arquivoDe('outro-card.json', { ...trabalho, card: 1 }), 'outro card')
  recusaLocal('projeto diferente do argumento', arquivoDe('outro-proj.json', { ...trabalho, projeto: 'solo' }), 'outro projeto')
  const ensaiado = registrarCom(PONTE, bom, ['--ensaio'])
  conferir('registrar: --ensaio mostra e não chama a VPS', ensaiado.status === 0 && ensaiado.saida.includes('registraria no card 22685: ajuste do "cBenef"') && recebidos(PONTE).length === chamadasAntes, ensaiado.saida)
  const iguais = registrarCom(PONTE, arquivoDe('iguais.json', { ...trabalho, projeto: 'proj', card: 22685 }))
  conferir('registrar: projeto e card iguais no arquivo são aceitos', iguais.status === 0 && recebidos(PONTE).length === chamadasAntes + 1, iguais.saida)

  // ---------- dados
  const comandosDeTeste = [
    { sql: "update pagrec set status = 'A' where id in (1, 2) -- \"aspas\" e $HOME\n", linhasEsperadas: 8 },
    { sql: 'delete from pendencia where obs = 1', linhasEsperadas: 2 }
  ]
  const lote = { ambiente: 'HML_', porque: "reabrir os títulos do teste 'um'", comandos: comandosDeTeste }
  const resultado = (modo, confere, afetadas = [8, 2]) => ({
    ok: true, modo, lote: 'L7', confere,
    comandos: [{ afetadas: afetadas[0], linhasEsperadas: 8, tabela: 'pagrec' }, { afetadas: afetadas[1], linhasEsperadas: 2, tabela: 'pendencia' }]
  })
  const ponteDeDados = (nome, resposta, codigo = 0) => {
    const pasta = join(T, nome)
    escrever(join(pasta, 'dados-de-teste.mjs'), registroDeMentira(typeof resposta === 'string' ? resposta : JSON.stringify(resposta), codigo))
    return pasta
  }
  const gravou = ponteDeDados('dados-gravado', resultado('gravado', true))
  const previa = ponteDeDados('dados-previa', resultado('previa', true))
  const naoConfere = ponteDeDados('dados-nao-confere', resultado('previa', false, [8, 5]))
  const loteBom = arquivoDe('lote.json', lote)
  const dadosCom = (ponte, arquivo = loteBom, extra = []) => pc(['dados', 'proj', '22641', arquivo, ...extra], { ...ambiente, POR_CONTA_PONTE_TESTE: ponte })
  const linhasBoas = '  1. pagrec: 8 linha(s) (esperado 8)\n  2. pendencia: 2 linha(s) (esperado 2)\n'

  const gravado = dadosCom(gravou)
  const [foi] = recebidos(gravou)
  const enviado = foi && JSON.parse(foi.entrada)
  conferir('dados: a VPS recebe projeto, card como número, ambiente, porque e comandos, sem ensaio', JSON.stringify(enviado) === JSON.stringify({ projeto: 'proj', card: 22641, ...lote }) && foi.args.join(' ') === `--home ${join(T, 'vps')}`, JSON.stringify(foi))
  conferir('dados: saída da gravação', gravado.status === 0 && gravado.saida === `${linhasBoas}ok: lote gravado (L7), 2 comando(s)\n`, gravado.saida)
  const ensaiada = dadosCom(previa, loteBom, ['--ensaio'])
  const [foiEnsaio] = recebidos(previa)
  conferir('dados: --ensaio vai à VPS com ensaio: true', foiEnsaio?.entrada === JSON.stringify({ projeto: 'proj', card: 22641, ...lote, ensaio: true }), JSON.stringify(foiEnsaio))
  conferir('dados: saída do ensaio que confere', ensaiada.status === 0 && ensaiada.saida === `${linhasBoas}ok: ensaio, NADA foi gravado; os números conferem\n`, ensaiada.saida)
  const diferente = dadosCom(naoConfere, loteBom, ['--ensaio'])
  conferir('dados: ensaio que não confere marca a linha e sai 0', diferente.status === 0 && diferente.saida === '  1. pagrec: 8 linha(s) (esperado 8)\n  2. pendencia: 5 linha(s) (esperado 2)  <-- DIFERENTE\nok: ensaio, NADA foi gravado; os números NÃO conferem\n', diferente.saida)

  const erroDaVps = (nome, ponte, esperado, extra = []) => {
    const r = dadosCom(ponte, loteBom, extra)
    conferir(`dados: ${nome}`, r.status === 1 && r.saida === `erro: ${esperado}\n`, `código ${r.status}; ${r.saida}`)
  }
  const naoGravou = (motivo) => `não gravei os dados de teste (${motivo})`
  const incerta = (motivo) => `a gravação ficou INCERTA (${motivo}); confira no banco antes de repetir`
  const recusa = ponteDeDados('dados-recusa', { ok: false, erro: 'tabela fora da lista de mentira', codigo: 'recusado' }, 2)
  erroDaVps('recusa com código vira erro', recusa, naoGravou('tabela fora da lista de mentira'))
  erroDaVps('recusa no ensaio também', recusa, naoGravou('tabela fora da lista de mentira'), ['--ensaio'])
  erroDaVps('ok:false com código 0 é erro', ponteDeDados('dados-zero', { ok: false, erro: 'não de mentira' }), naoGravou('não de mentira'))
  erroDaVps('gravacao-incerta tem texto próprio', ponteDeDados('dados-incerta', { ok: false, erro: 'caiu no commit de mentira', codigo: 'gravacao-incerta' }, 2), incerta('caiu no commit de mentira'))
  erroDaVps('saída que não é JSON é erro', ponteDeDados('dados-lixo', 'isto não é JSON'), naoGravou('resposta que não é a esperada'))
  erroDaVps('código diferente de 0 é erro mesmo com ok:true', ponteDeDados('dados-codigo', resultado('gravado', true), 3), naoGravou(`código 3: ${JSON.stringify(resultado('gravado', true))}`.slice(0, 300)))
  erroDaVps('prévia sem ter pedido ensaio não passa por gravado', previa, naoGravou('resposta que não é a esperada'))
  erroDaVps('gravado em resposta a um ensaio é incerteza', gravou, incerta('pedi ensaio e a VPS respondeu que gravou'), ['--ensaio'])
  erroDaVps('CLI ausente na VPS é erro', join(T, 'sem-ponte'), naoGravou('a VPS não tem o dados-de-teste.mjs'))
  erroDaVps('sem POR_CONTA_PONTE_TESTE é erro', '', naoGravou('POR_CONTA_PONTE_TESTE não definida'))

  const lotesAntes = recebidos(gravou).length
  const semChamar = (nome, arquivo, motivo) => {
    const r = dadosCom(gravou, arquivo)
    conferir(`dados: ${nome} é erro sem chamar a VPS`, r.status === 1 && r.saida.startsWith('erro: não gravei os dados de teste (') && r.saida.includes(motivo) && recebidos(gravou).length === lotesAntes, r.saida)
  }
  const com = (nome, mudanca) => arquivoDe(`lote-${nome}.json`, { ...lote, ...mudanca })
  const um = comandosDeTeste[0]
  semChamar('arquivo inexistente', join(T, 'registros/nao-ha.json'), 'não li o arquivo')
  semChamar('arquivo que não é JSON', arquivoDe('lote-torto.json', '{ ambiente'), 'não é JSON')
  semChamar('lista', arquivoDe('lote-lista.json', [lote]), 'objeto JSON')
  semChamar('ambiente PROD_', com('prod', { ambiente: 'PROD_' }), 'HML_ ou DEV_')
  semChamar('ambiente HML sem sublinhado', com('hml', { ambiente: 'HML' }), 'HML_ ou DEV_')
  semChamar('sem porque', com('sem-porque', { porque: undefined }), 'falta "porque"')
  semChamar('comandos vazio', com('vazio', { comandos: [] }), 'de 1 a 20')
  semChamar('mais de 20 comandos', com('demais', { comandos: Array(21).fill(um) }), 'de 1 a 20')
  semChamar('comando sem linhasEsperadas', com('sem-linhas', { comandos: [{ sql: um.sql }] }), '"linhasEsperadas"')
  semChamar('linhasEsperadas zero', com('zero', { comandos: [{ ...um, linhasEsperadas: 0 }] }), '"linhasEsperadas"')
  semChamar('comando sem sql', com('sem-sql', { comandos: [um, { linhasEsperadas: 1 }] }), 'comando 2: falta "sql"')
  semChamar('comando com chave estranha', com('chave-comando', { comandos: [{ ...um, banco: 'x' }] }), 'chave desconhecida: banco')
  semChamar('chave estranha no arquivo', com('chave', { ensaio: true }), 'chave desconhecida no arquivo: ensaio')
  semChamar('card diferente do argumento', com('outro-card', { card: 1 }), 'outro card')
  semChamar('projeto diferente do argumento', com('outro-proj', { projeto: 'solo' }), 'outro projeto')
  const vinte = dadosCom(gravou, com('dev-vinte', { ambiente: 'DEV_', comandos: Array(20).fill(um), projeto: 'proj', card: 22641 }))
  conferir('dados: DEV_, 20 comandos e projeto e card iguais são aceitos', vinte.status === 0 && recebidos(gravou).length === lotesAntes + 1, vinte.saida)

  // ---------- pendencia
  // A CLI de mentira cumpre o contrato: grava o que recebeu e responde conforme a variante.
  const ponteDePendencia = (nome, resposta, codigo = 0) => {
    const pasta = join(T, nome)
    escrever(join(pasta, 'registrar-pendencia.mjs'), registroDeMentira(typeof resposta === 'string' ? resposta : JSON.stringify(resposta), codigo))
    return pasta
  }
  const feita = { ok: true, id: 'P583', titulo: 't', card: '22688', nivel: 'normal', repetida: false }
  const pendNormal = ponteDePendencia('pend-normal', feita)
  const pend = { titulo: 'relatório "X" soma errado', texto: "visto em app/x.php, linha 3: soma duas vezes o mesmo 'título'; conferir $total\n" }
  const pendBoa = arquivoDe('pend.json', pend)
  const pendCom = (ponte, arquivo = pendBoa, extra = []) => pc(['pendencia', 'proj', '22688', arquivo, ...extra], { ...ambiente, POR_CONTA_PONTE_TESTE: ponte })

  const p1 = pendCom(pendNormal)
  const [foiPend] = recebidos(pendNormal)
  conferir('pendencia: chega projeto, card como número, titulo e texto, sem nivel quando não veio', foiPend?.entrada === JSON.stringify({ projeto: 'proj', card: 22688, ...pend }) && foiPend.args.join(' ') === `--home ${join(T, 'vps')}`, JSON.stringify(foiPend))
  conferir('pendencia: registrada', p1.status === 0 && p1.saida === 'ok: pendência registrada (P583)\n', p1.saida)
  const pendImportante = ponteDePendencia('pend-importante', { ...feita, nivel: 'importante' })
  const p2 = pendCom(pendImportante, arquivoDe('pend-imp.json', { ...pend, nivel: 'importante', projeto: 'proj', card: 22688 }))
  conferir('pendencia: importante', p2.status === 0 && p2.saida === 'ok: pendência registrada (P583) — importante\n' && JSON.parse(recebidos(pendImportante)[0].entrada).nivel === 'importante', p2.saida)
  const p3 = pendCom(ponteDePendencia('pend-repetida', { ...feita, repetida: true }))
  conferir('pendencia: repetida', p3.status === 0 && p3.saida === 'ok: essa pendência já estava registrada (P583)\n', p3.saida)

  const pendFalha = (nome, ponte, motivo) => {
    const r = pendCom(ponte)
    conferir(`pendencia: ${nome}`, r.status === 1 && r.saida.startsWith('erro: não registrei a pendência (') && r.saida.includes(motivo) && !r.saida.includes('ok:'), `código ${r.status}; ${r.saida}`)
  }
  pendFalha('recusa com código 2 é erro', ponteDePendencia('pend-recusa', { ok: false, erro: 'card desconhecido de mentira' }, 2), 'card desconhecido de mentira')
  pendFalha('ok:false com código 0 é erro', ponteDePendencia('pend-zero', { ok: false, erro: 'não de mentira' }), 'não de mentira')
  pendFalha('código diferente de 0 é erro mesmo com ok:true', ponteDePendencia('pend-codigo', feita, 3), 'código 3')
  pendFalha('saída que não é JSON é erro', ponteDePendencia('pend-lixo', 'isto não é JSON'), 'resposta que não é a esperada')
  pendFalha('CLI ausente na VPS é erro', join(T, 'sem-ponte'), 'a VPS não tem o registrar-pendencia.mjs')
  pendFalha('sem POR_CONTA_PONTE_TESTE é erro', '', 'POR_CONTA_PONTE_TESTE não definida')

  const pendAntes = recebidos(pendNormal).length
  const pendLocal = (nome, arquivo, motivo) => {
    const r = pendCom(pendNormal, arquivo)
    conferir(`pendencia: ${nome} é erro sem chamar a VPS`, r.status === 1 && r.saida.startsWith('erro: não registrei a pendência (') && r.saida.includes(motivo) && recebidos(pendNormal).length === pendAntes, r.saida)
  }
  const pendMudada = (nome, mudanca) => arquivoDe(`pend-${nome}.json`, { ...pend, ...mudanca })
  pendLocal('arquivo inexistente', join(T, 'registros/nao-ha.json'), 'não li o arquivo')
  pendLocal('arquivo que não é JSON', arquivoDe('pend-torto.json', '{ titulo'), 'não é JSON')
  pendLocal('lista', arquivoDe('pend-lista.json', [pend]), 'objeto JSON')
  pendLocal('sem titulo', pendMudada('sem', { titulo: undefined }), 'falta "titulo"')
  pendLocal('titulo com quebra de linha', pendMudada('quebra', { titulo: 'um\ndois' }), 'uma linha só')
  pendLocal('titulo acima de 160', pendMudada('longo', { titulo: 'a'.repeat(161) }), 'passa de 160')
  pendLocal('texto curto', pendMudada('curto', { texto: 'a'.repeat(39) }), 'pelo menos 40')
  pendLocal('nivel inválido', pendMudada('nivel', { nivel: 'urgente' }), '"nivel"')
  pendLocal('chave estranha', pendMudada('chave', { titlo: 'x' }), 'chave desconhecida no arquivo: titlo')
  pendLocal('card diferente do argumento', pendMudada('card', { card: 1 }), 'outro card')
  pendLocal('projeto diferente do argumento', pendMudada('proj', { projeto: 'solo' }), 'outro projeto')
  const pendEnsaio = pendCom(pendNormal, pendBoa, ['--ensaio'])
  conferir('pendencia: --ensaio diz o que registraria e não chama a VPS', pendEnsaio.status === 0 && pendEnsaio.saida.includes('registraria a pendência no card 22688: relatório "X"') && recebidos(pendNormal).length === pendAntes, pendEnsaio.saida)
  const noLimite = pendCom(pendNormal, pendMudada('limite', { titulo: 'a'.repeat(160), texto: 'a'.repeat(40) }))
  conferir('pendencia: 160 no titulo e 40 no texto são aceitos', noLimite.status === 0 && recebidos(pendNormal).length === pendAntes + 1, noLimite.saida)

  // ---------- registrar: campos novos
  const fonte = 'Repo/app/x.php:10'
  const novos = {
    assunto: 'a', conclusao: 'c',
    documentar: [{ fato: 'um fato', fonte }, { fato: 'outro', fonte: 'Repo/b.php' }],
    decisoes: [{ texto: 'fica assim', quem: 'Jean', fonte }],
    pendencias: ['P1', 'P58300']
  }
  const doNovo = registrarCom(PONTE, arquivoDe('novos.json', novos))
  conferir('registrar: documentar em lista, decisoes e pendencias passam iguais', doNovo.status === 0 && recebidos(PONTE).at(-1).entrada === JSON.stringify({ ...novos, projeto: 'proj', card: 22685 }), doNovo.saida)
  const saidaCom = (nome, extra) => {
    const r = registrarCom(ponteDeRegistro(nome, registroDeMentira(JSON.stringify({ ...SUCESSO, ...extra }))))
    return r.status === 0 ? r.saida.replace('ok: trabalho registrado no card 22685 (R12)\n', '') : `código ${r.status}: ${r.saida}`
  }
  const respostas = [
    ['itens, pendências e passada disparada', { itensNaDocumentacao: 2, pendencias: ['P12', 'P13'], documentacao: { pedida: true, pedido: 'pedido-1', passada: 'disparada' } },
      'documentação: 2 item(ns) pedido(s) (pedido-1)\npendências guardadas: P12, P13\ndocumentação: passada disparada\n'],
    ['vários pedidos e passada que ficou para depois', { itensNaDocumentacao: 3, documentacao: { pedida: true, pedido: 'p1', pedidos: ['p1', 'p2'], passada: 'fica para a de hora em hora', motivoDaPassada: 'serviço parado' } },
      'documentação: 3 item(ns) pedido(s) (p1, p2)\ndocumentação: a passada fica para a de hora em hora (serviço parado)\n'],
    ['parte dos itens fora da fila avisa', { itensNaDocumentacao: 1, documentacao: { pedida: true, pedido: 'p1', motivo: 'não foi pedida para todos' } },
      'documentação: 1 item(ns) pedido(s) (p1)\naviso: não foi pedida para todos\n'],
    ['zero itens, lista vazia e sem passada não mostram nada', { itensNaDocumentacao: 0, pendencias: [], documentacao: { pedida: false } }, ''],
    ['sem os campos novos não mostra nada', {}, '']
  ]
  respostas.forEach(([nome, extra, esperado], i) => {
    const saida = saidaCom(`reg-campos-${i}`, extra)
    conferir(`registrar: ${nome}`, saida === esperado, saida)
  })

  const antigaAntes = recebidos(PONTE).length
  const antiga = registrarCom(PONTE)
  conferir('registrar: a forma antiga (documentar em texto com fonte) continua passando', antiga.status === 0 && recebidos(PONTE).length === antigaAntes + 1, antiga.saida)

  const formaAntes = recebidos(PONTE).length
  const formaErrada = (nome, mudanca, motivo) => {
    const r = registrarCom(PONTE, arquivoDe(`forma-${formaAntes}-${nome.replace(/\W+/g, '-')}.json`, { ...novos, ...mudanca }))
    conferir(`registrar: ${nome} é erro sem chamar a VPS`, r.status === 1 && r.saida.startsWith('erro: não registrei o trabalho (') && r.saida.includes(motivo) && recebidos(PONTE).length === formaAntes, r.saida)
  }
  const fatoBom = novos.documentar[0]
  const decisaoBoa = novos.decisoes[0]
  formaErrada('documentar com mais de 6', { documentar: Array(7).fill(fatoBom) }, 'até 6')
  formaErrada('documentar com item que é texto', { documentar: ['um fato'] }, 'precisa ser um objeto')
  formaErrada('documentar sem fato', { documentar: [{ fonte }] }, 'falta "fato"')
  formaErrada('documentar com chave estranha', { documentar: [{ ...fatoBom, x: 1 }] }, 'chave desconhecida: x')
  formaErrada('documentar com fonte sem barra', { documentar: [{ fato: 'f', fonte: 'card' }] }, '"fonte"')
  formaErrada('documentar com fonte com espaço', { documentar: [{ fato: 'f', fonte: 'Repo/a b' }] }, '"fonte"')
  formaErrada('decisoes que não é lista', { decisoes: decisaoBoa }, 'até 8')
  formaErrada('decisoes com mais de 8', { decisoes: Array(9).fill(decisaoBoa) }, 'até 8')
  formaErrada('decisoes sem quem', { decisoes: [{ texto: 't', fonte }] }, 'falta "quem"')
  formaErrada('decisoes com texto que é número', { decisoes: [{ ...decisaoBoa, texto: 3 }] }, 'falta "texto"')
  formaErrada('pendencias que não é lista', { pendencias: 'P1' }, '"pendencias"')
  formaErrada('pendencias com id P0', { pendencias: ['P0'] }, '"pendencias"')
  formaErrada('pendencias com id número', { pendencias: [583] }, '"pendencias"')
  formaErrada('pendencias com id longo demais', { pendencias: ['P100000'] }, '"pendencias"')

  // ---------- enviar: assinatura de agente
  g(local, 'fetch', '-q', 'origin')
  const commitCom = (branch, mensagem) => {
    const sha = g(local, 'commit-tree', 'origin/main^{tree}', '-p', 'origin/main', '-m', mensagem)
    g(local, 'update-ref', `refs/heads/${branch}`, sha)
    return sha
  }
  const assinaturas = [
    ['co-autor Claude', 'Co-Authored-By: Claude Sonnet <noreply@anthropic.com>'],
    ['co-autor em caixa trocada', 'co-authored-BY: CLAUDE <x@exemplo.test>'],
    ['co-autor Anthropic', 'Co-Authored-By: Anthropic'],
    ['o e-mail sozinho', 'Signed-off-by: x <NoReply@Anthropic.com>'],
    ['generated with Claude Code', 'Generated with [Claude Code](https://claude.com/claude-code)'],
    ['generated with claude', 'generated with claude'],
    ['robô e Generated', '\u{1F916} Generated por um agente'],
    ['Claude-Session', 'Claude-Session: https://claude.ai/code/x']
  ]
  assinaturas.forEach(([nome, linha], i) => {
    const branch = `assinada-${i}`
    const sha = commitCom(branch, `fix: algo\n\n${linha}`)
    const [cliAntes, declAntes] = [noCliente(), declarados().length]
    const rs = [['--ensaio'], []].map((extra) => pc(['enviar', 'proj', 'Repo', branch, ...extra]))
    conferir(`assinatura: ${nome} é recusado no ensaio e no envio, nada sobe nem é declarado`, rs.every((r) => r.status === 1 && r.saida.includes('assinatura de agente') && r.saida.includes(sha.slice(0, 7)) && r.saida.includes('git commit --amend') && !r.saida.includes('commits que sobem')) && noCliente() === cliAntes && declarados().length === declAntes && provisorias() === '', rs.map((r) => r.saida).join(' '))
  })
  // A assinatura num commit que não é a ponta também barra, e só ele é citado.
  const suja = commitCom('assinada-no-meio', 'primeiro\n\nClaude-Session: x')
  const ponta = g(local, 'commit-tree', 'origin/main^{tree}', '-p', suja, '-m', 'limpo por cima')
  g(local, 'update-ref', 'refs/heads/assinada-no-meio', ponta)
  const noMeio = pc(['enviar', 'proj', 'Repo', 'assinada-no-meio'])
  conferir('assinatura: commit anterior à ponta é achado e só ele é citado', noMeio.status === 1 && noMeio.saida.includes(suja.slice(0, 7)) && !noMeio.saida.includes(ponta.slice(0, 7)), noMeio.saida)
  const citaApi = commitCom('task-6006', 'feat: chama a API do Claude\n\nUsa a API do Claude (Anthropic) para resumir.\nCo-Authored-By: Maria <maria@exemplo.test>')
  const passou = pc(['enviar', 'proj', 'Repo', 'task-6006'])
  conferir('assinatura: "a API do Claude" no corpo passa e o commit sobe', passou.status === 0 && noCliente() === citaApi && declarados().at(-1).commits.join() === citaApi, passou.saida)

  // ---------- projeto que é o próprio repositório, sem origin
  const solo = `${VPS}/solo`
  g(T, 'init', '-q', '-b', 'master', solo)
  commitar(solo, 'fixo-9.md', 'rastreado\n', 'inicio')
  escrever(`${solo}/.IA/n.md`, 'n\n')
  escrever(`${solo}/.git/info/exclude`, '.IA/\n')
  writeFileSync(ambiente.POR_CONTA_CONFIG_TESTE, JSON.stringify({ projeto: 'solo', repositorios: [] }))
  espera('trazer repositório único', ['trazer', 'solo', '9'], 0, 'ok:')
  conferir('refspec de heads e status limpo', g(join(NB, 'solo'), 'config', 'remote.origin.fetch') === '+refs/heads/*:refs/remotes/origin/*' && g(join(NB, 'solo'), 'status', '--porcelain') === '')
  espera('copia no repositório único', ['copia', 'solo', '9', 'solo'], 0, 'ok: cópia criada')
  conferir('pasta do card dentro do repositório não suja o status', g(join(NB, 'solo'), 'status', '--porcelain') === '')
  espera('enviar sem origin recusa', ['enviar', 'solo', 'solo', 'task-9'], 1, 'não tem origin')
  conferir('clone de mentira continua sem config de identidade', !readFileSync(join(NB, 'solo/.git/config'), 'utf8').includes('[user]'))

  // ---------- card que é id de task, e soltos por palavra inteira
  const nbSolo = join(NB, 'solo')
  for (const n of ['nota-T1.md', 'nota-T10.md', 'x-3.md', 'rel-2023.md']) escrever(join(solo, n), `${n}\n`)
  espera('card de task: copia aceita T1', ['copia', 'solo', 'T1', 'solo'], 0, 'ok: cópia criada')
  conferir('card de task: pasta apoio-T1 e branch task-T1', g(join(nbSolo, 'apoio-T1/solo'), 'branch', '--show-current') === 'task-T1')
  for (const ruim of ['T0', 'T1/..', 'X1', 't1']) espera(`card inválido: ${ruim}`, ['copia', 'solo', ruim, 'solo'], 1, 'card inválido')
  espera('card de task: trazer T1', ['trazer', 'solo', 'T1'], 0, '1 arquivo(s) solto(s)')
  conferir('soltos: T1 não leva o T10', existsSync(join(nbSolo, 'nota-T1.md')) && !existsSync(join(nbSolo, 'nota-T10.md')))
  espera('soltos: card 3 não casa 2023', ['trazer', 'solo', '3'], 0, '1 arquivo(s) solto(s)')
  conferir('soltos: veio só o do card 3', existsSync(join(nbSolo, 'x-3.md')) && !existsSync(join(nbSolo, 'rel-2023.md')))

  // ---------- exclude do clone da VPS
  const excludeSolo = () => readFileSync(join(solo, '.git/info/exclude'), 'utf8')
  const linhasDoApoio = () => excludeSolo().split('\n').filter((l) => l === '/apoio-*/').length
  escrever(join(nbSolo, 'apoio-T1/anotacao.md'), 'volta\n')
  escrever(join(nbSolo, 'volta-T1.md'), 'volta\n')
  escrever(join(nbSolo, 'volta-T10.md'), 'não volta\n')
  const ensaioSolo = espera('card de task: devolver --ensaio', ['devolver', 'solo', 'T1', '--ensaio'], 0, 'nada foi gravado')
  conferir('soltos: o devolver também casa palavra inteira', ensaioSolo.saida.includes('volta-T1.md') && !ensaioSolo.saida.includes('volta-T10.md'), ensaioSolo.saida)
  conferir('exclude: o ensaio não mexe no clone da VPS', linhasDoApoio() === 0, excludeSolo())
  espera('card de task: devolver', ['devolver', 'solo', 'T1'], 0, 'devolvido')
  conferir('exclude: /apoio-*/ entrou no clone da VPS, sem mexer no resto', excludeSolo() === '.IA/\n/apoio-*/\n', JSON.stringify(excludeSolo()))
  conferir('exclude: a pasta do card não suja o status da VPS', !g(solo, 'status', '--porcelain').includes('apoio-'), g(solo, 'status', '--porcelain'))
  espera('devolver de novo', ['devolver', 'solo', 'T1'], 0, 'devolvido')
  conferir('exclude: a linha não se repete', linhasDoApoio() === 1, excludeSolo())
  writeFileSync(join(solo, '.git/info/exclude'), '.IA/')
  // A prova em si não roda: um "node" de mentira no PATH só para o comando remoto.
  const falsos = join(T, 'falsos')
  escrever(join(falsos, 'node'), '#!/bin/sh\nexit 0\n')
  sh(T, 'chmod', '+x', join(falsos, 'node'))
  const daTela = spawnSync(process.execPath, [FERRAMENTA, 'tela', 'solo', 'T1', join(T, 'passos.json')], { encoding: 'utf8', env: { ...ambiente, PATH: `${falsos}:${process.env.PATH}` } })
  conferir('exclude: a tela também garante a linha, mesmo em arquivo sem quebra no fim', daTela.status === 0 && excludeSolo() === '.IA/\n/apoio-*/\n', `${daTela.stdout}${daTela.stderr} ${JSON.stringify(excludeSolo())}`)

  // ---------- comandos da ponte com card de task
  const comPonteDeTask = (args) => pc(args, { ...ambiente, POR_CONTA_PONTE_TESTE: PONTE })
  escrever(join(PONTE, 'registrar-pendencia.mjs'), registroDeMentira(JSON.stringify({ ok: true, id: 'P2', repetida: false })))
  const antesTrabalho = recebidos(PONTE).length
  const trabalhoT = comPonteDeTask(['registrar', 'solo', 'T3', arquivoDe('task.json', { assunto: 'a', conclusao: 'c', card: 'T3' })])
  const doTrabalho = recebidos(PONTE).slice(antesTrabalho).at(-1)
  conferir('card de task: registrar manda o card como texto', trabalhoT.status === 0 && JSON.parse(doTrabalho.entrada).card === 'T3', trabalhoT.saida + JSON.stringify(doTrabalho))
  const pendT = comPonteDeTask(['pendencia', 'solo', 'T3', arquivoDe('pend-task.json', pend)])
  conferir('card de task: pendencia manda o card como texto', pendT.status === 0 && JSON.parse(recebidos(PONTE).at(-1).entrada).card === 'T3', pendT.saida)
  const dadosT = comPonteDeTask(['dados', 'solo', 'T3', loteBom])
  conferir('card de task: dados recusa e diz que exige o número', dadosT.status === 1 && dadosT.saida.includes('exige o número do card'), dadosT.saida)
  const ajuda = pc(['--ajuda'])
  conferir('ajuda fala do id de task', ajuda.saida.includes('id de uma task'), ajuda.saida)

  // ---------- repositório deduzido pela Mikoshi
  g(solo, 'branch', 'develop')
  const comDeduzido = (extra) => writeFileSync(ambiente.POR_CONTA_CONFIG_TESTE, JSON.stringify({ projeto: 'solo', repositorios: [{ nome: 'solo', pasta: solo, deduzido: 'a pasta do projeto é o repositório', ...extra }] }))
  comDeduzido({ branchBase: 'develop' })
  const daBase = espera('deduzido com base: trazer usa a base declarada', ['trazer', 'solo'], 0, 'solo: base develop')
  conferir('deduzido com base: sem o aviso de base deduzida', !daBase.saida.includes('deduzida do clone da VPS'), daBase.saida)
  comDeduzido({})
  espera('deduzido sem base: vale a reserva, com o aviso', ['trazer', 'solo'], 0, 'deduzida do clone da VPS: master')
} catch (e) {
  conferir('o teste rodou até o fim', false, e.stack)
} finally {
  if (!process.env.MANTER) rmSync(T, { recursive: true, force: true })
  else console.log(`mantido: ${T}`)
}
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo passou')
process.exit(falhas ? 1 : 0)
