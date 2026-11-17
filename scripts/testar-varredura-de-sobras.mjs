#!/usr/bin/env node
/**
 * TESTE SECO da varredura de sobras (17/11): contêiner e processo esquecidos depois do trabalho de uma atividade.
 *
 *   node scripts/testar-varredura-de-sobras.mjs
 *
 * Nada de docker nem de processo de verdade: o docker, a lista de processos, os sinais, a espera e o relógio entram por injeção (roda em Windows).
 *  (1) as peças puras: imagens dos `docker run` da ficha, dentro da pasta, idade;
 *  (2) cada regra de contêiner (mata / avisa / ignora), na conclusão e na abertura;
 *  (3) cada regra de processo (descendente: SIGTERM e, se não morre, SIGKILL; não descendente: avisa; protegidos; fora da pasta);
 *  (4) a leitura da ficha e do `preview.json` do projeto de verdade (sem injetar `imagensDaFicha` nem `ehDoAmbiente`);
 *  (5) o que nunca pode acontecer: lançar, passar do teto, matar no modo simulado, varrer com outra atividade viva;
 *  (6) o evento, o aviso e a fiação no `arquiteta.ts`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'varredura-de-sobras-'))
buildSync({ entryPoints: ['src/main/varreduraDeSobras.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: join(dir, 'v.mjs'), logLevel: 'error' })
const V = await import(pathToFileURL(join(dir, 'v.mjs')).href)

const PROJ = '/srv/proj'
const INICIO = '2026-11-17T10:00:00.000Z'
const DEPOIS = '2026-11-17T11:00:00.123456789Z' // com nanossegundos, como o docker devolve
const ANTES = '2026-11-17T09:00:00.000000000Z'
const AGORA = Date.parse('2026-11-17T13:00:00.000Z')
const IMG_TESTE = 'ghcr.io/x/php-teste:8.3'

// ---- o docker de mentira ----
function inspecao({ id, nome, imagem = 'alpine', rotulos = {}, montagens = [], criado = DEPOIS, reinicio = '' }) {
  return JSON.stringify([{ Id: id, Name: `/${nome}`, Created: criado, Config: { Image: imagem, Labels: rotulos }, Mounts: montagens.map((Source) => ({ Type: 'bind', Source })), HostConfig: { RestartPolicy: { Name: reinicio } } }])
}
function dockerFalso(conteineres, opcoes = {}) {
  const chamadas = []
  const fn = async (args) => {
    chamadas.push(args)
    if (opcoes.ps) return opcoes.ps(args)
    if (args[0] === 'ps') return { ok: true, saida: conteineres.map((c) => c.id).join('\n') + '\n' }
    if (args[0] === 'inspect') {
      const c = conteineres.find((x) => x.id === args[1])
      return c ? { ok: true, saida: inspecao(c) } : { ok: false, saida: 'Error: No such object' }
    }
    if (args[0] === 'kill') return opcoes.kill ? opcoes.kill(args) : { ok: true, saida: args[1] }
    return { ok: false, saida: 'comando inesperado' }
  }
  fn.chamadas = chamadas
  fn.mortos = () => chamadas.filter((a) => a[0] === 'kill').map((a) => a[1])
  return fn
}
const base = (extra) => ({ momento: 'conclusao', pastasDoProjeto: [PROJ], atividadeCriadaEm: INICIO, imagensDaFicha: [IMG_TESTE], ehDoAmbiente: (n) => /^ctrle7-copia-/.test(n), agora: () => AGORA, plataforma: 'win32', ...extra })
const nomes = (itens) => itens.map((i) => i.nome).sort()

console.log('\n(1) peças puras')
{
  const img = V.imagensDosComandos([
    'docker run --rm -u 1000:1000 -v /srv/proj/api:/app -w /app ghcr.io/x/php-teste:8.3 php artisan test',
    "cd /srv/proj && docker run --rm --network=none -e 'A=b c' --name t img-dois:1 vendor/bin/pint --test | tail -5",
    'docker run -v $PWD:/app $IMAGEM ls',
    'npm test',
    'docker run \\\n  --rm -it \\\n  img-tres sh'
  ])
  ok('P1: extrai a imagem de cada `docker run`, pulando opções com valor, `=`, aspas e continuação de linha', JSON.stringify(img) === JSON.stringify(['ghcr.io/x/php-teste:8.3', 'img-dois:1', 'img-tres']), JSON.stringify(img))
  ok('P2: imagem em variável de shell e comando sem docker ficam de fora', !img.includes('$IMAGEM') && V.imagensDosComandos(['npm test', 'docker ps']).length === 0)
  ok('P3: mesma imagem ignora docker.io/ e :latest', V.mesmaImagem('docker.io/php:latest', 'php') && !V.mesmaImagem('php:8.3', 'php:8.2'))
  ok('P4: dentroDaPasta: a própria pasta e o que está abaixo; irmã de prefixo parecido não', V.dentroDaPasta('/srv/proj', '/srv/proj') && V.dentroDaPasta('/srv/proj/api/x', '/srv/proj/') && !V.dentroDaPasta('/srv/proj-outro', '/srv/proj') && !V.dentroDaPasta('/srv', '/srv/proj'))
  ok('P5: idade em texto', V.textoDaIdade(40) === '40 s' && V.textoDaIdade(300) === '5 min' && V.textoDaIdade(13 * 3600 + 120) === '13 h 02 min')
}

console.log('\n(2) contêineres')
{
  const R = 'mikoshi.plataforma'
  const montaProjeto = [`${PROJ}/api`]
  const conteineres = [
    { id: 'c1', nome: 'nosso-rotulado', imagem: 'qualquer', rotulos: { [R]: '1' }, montagens: montaProjeto, criado: ANTES },
    { id: 'c2', nome: 'teste-do-dev', imagem: IMG_TESTE, montagens: montaProjeto, criado: DEPOIS },
    { id: 'c3', nome: 'outra-imagem', imagem: 'postgres:16', montagens: montaProjeto, criado: DEPOIS },
    { id: 'c4', nome: 'compose-svc', imagem: IMG_TESTE, rotulos: { 'com.docker.compose.project': 'x', [R]: '1' }, montagens: montaProjeto },
    { id: 'c5', nome: 'reinicia', imagem: IMG_TESTE, rotulos: { [R]: '1' }, montagens: montaProjeto, reinicio: 'always' },
    { id: 'c6', nome: 'ctrle7-copia-preview', imagem: IMG_TESTE, rotulos: { [R]: '1' }, montagens: montaProjeto },
    { id: 'c7', nome: 'fora-do-projeto', imagem: IMG_TESTE, rotulos: { [R]: '1' }, montagens: ['/srv/outro/api', '/srv'] },
    { id: 'c8', nome: 'ficha-mas-antigo', imagem: IMG_TESTE, montagens: montaProjeto, criado: ANTES },
    { id: 'c9', nome: 'reinicio-no', imagem: 'x', rotulos: { [R]: '1' }, montagens: montaProjeto, reinicio: 'no' }
  ]
  const d = dockerFalso(conteineres)
  const r = await V.varrerSobras(base({ docker: d }))
  ok('C1: rotulado nosso e montando o projeto: MATA (`docker kill <id>`) — também com política `no`', d.mortos().sort().join() === 'c1,c2,c9' && nomes(r.mortos).includes('nosso-rotulado') && nomes(r.mortos).includes('reinicio-no'), JSON.stringify(d.chamadas))
  ok('C2: na conclusão, sem rótulo + imagem da ficha + criado depois do início: MATA', nomes(r.mortos).includes('teste-do-dev'))
  ok('C3: sem rótulo com outra imagem: só AVISA (e o da imagem da ficha mas criado ANTES da atividade também)', nomes(r.avisados).join() === 'ficha-mas-antigo,outra-imagem' && !d.mortos().includes('c3') && !d.mortos().includes('c8'), JSON.stringify(r.avisados))
  ok('C4: compose (mesmo com o rótulo nosso), política de reinício, contêiner do ambiente e o que não monta o projeto: IGNORA (nem mata nem avisa)', !d.mortos().some((i) => ['c4', 'c5', 'c6', 'c7'].includes(i)) && !nomes(r.avisados).some((n) => ['compose-svc', 'reinicia', 'ctrle7-copia-preview', 'fora-do-projeto'].includes(n)))
  ok('C5: o item morto traz nome, imagem e idade legível (`Created` com nanossegundos lido)', r.mortos.find((m) => m.nome === 'teste-do-dev')?.idade === '2 h 00 min' && r.mortos.find((m) => m.nome === 'teste-do-dev')?.imagem === IMG_TESTE, JSON.stringify(r.mortos))

  const dAb = dockerFalso(conteineres)
  const rAb = await V.varrerSobras(base({ momento: 'abertura', docker: dAb, atividadeCriadaEm: undefined }))
  ok('C6: na ABERTURA o sem rótulo (mesmo com a imagem da ficha) só AVISA; o rotulado continua morrendo', dAb.mortos().sort().join() === 'c1,c9' && nomes(rAb.avisados).includes('teste-do-dev'), JSON.stringify(rAb))

  const dCanc = dockerFalso(conteineres)
  await V.varrerSobras(base({ momento: 'cancelamento', docker: dCanc }))
  ok('C7: no cancelamento vale a mesma regra da conclusão', dCanc.mortos().sort().join() === 'c1,c2,c9')

  const dSim = dockerFalso(conteineres)
  const rSim = await V.varrerSobras(base({ docker: dSim, simular: true }))
  ok('C8: simular decide tudo e não mata nada', dSim.mortos().length === 0 && rSim.mortos.length === 0 && nomes(rSim.mataria).join() === 'nosso-rotulado,reinicio-no,teste-do-dev' && rSim.simulado === true, JSON.stringify(rSim))

  const rSemData = await V.varrerSobras(base({ docker: dockerFalso([{ id: 'x1', nome: 'sem-data', imagem: IMG_TESTE, montagens: montaProjeto, criado: 'lixo' }]), atividadeCriadaEm: undefined }))
  ok('C9: sem a data de início da atividade (ou data ilegível) o sem rótulo nunca morre', rSemData.mortos.length === 0 && rSemData.avisados.length === 1)

  const dLeva = dockerFalso([{ id: 'k1', nome: 'sumiu', rotulos: { [R]: '1' }, montagens: montaProjeto }], { kill: () => ({ ok: false, saida: 'Error: No such container: k1' }) })
  const rLeva = await V.varrerSobras(base({ docker: dLeva }))
  ok('C10: contêiner que saiu sozinho entre o inspect e o kill não é erro', rLeva.erros.length === 0 && rLeva.mortos.length === 1)
  const dFalha = dockerFalso([{ id: 'k2', nome: 'teimoso', rotulos: { [R]: '1' }, montagens: montaProjeto }], { kill: () => ({ ok: false, saida: 'permission denied' }) })
  const rFalha = await V.varrerSobras(base({ docker: dFalha }))
  ok('C11: `docker kill` que falha de verdade vira erro e NÃO conta como morto', rFalha.mortos.length === 0 && rFalha.erros.some((e) => /teimoso/.test(e)), JSON.stringify(rFalha))
}

console.log('\n(3) processos (Linux)')
{
  const P = process.pid
  const lista = [
    { pid: P, ppid: 1, comando: 'node ponte-arquiteta.mjs', idadeSeg: 99999, cwd: PROJ },
    { pid: 200, ppid: P, comando: 'sh -c while true; do sleep 60; done', idadeSeg: 3600, cwd: `${PROJ}/api` },
    { pid: 201, ppid: P, comando: 'node servidor-solto.js', idadeSeg: 7200, cwd: PROJ },
    { pid: 203, ppid: 200, comando: 'sleep 60', idadeSeg: 59, cwd: PROJ },
    { pid: 204, ppid: 200, comando: 'sleep 60', idadeSeg: 3000, cwd: '/srv/proj/api' },
    { pid: 210, ppid: 1, comando: 'node orfao.js', idadeSeg: 3600, cwd: PROJ },
    { pid: 220, ppid: P, comando: 'node em-outra-pasta.js', idadeSeg: 3600, cwd: '/srv/outro' },
    { pid: 221, ppid: P, comando: 'node recem-nascido.js', idadeSeg: 60, cwd: PROJ },
    { pid: 222, ppid: P, comando: 'node sem-cwd.js', idadeSeg: 3600, cwd: null },
    { pid: 230, ppid: P, comando: 'node /home/jean/mikoshi-ponte/ponte-trabalho.mjs sonnet', idadeSeg: 3600, cwd: PROJ },
    { pid: 231, ppid: 230, comando: 'docker run --rm img php artisan test', idadeSeg: 3000, cwd: PROJ },
    { pid: 232, ppid: 230, comando: 'claude --print', idadeSeg: 3000, cwd: PROJ },
    { pid: 240, ppid: P, comando: '/home/jean/.nvm/node_modules/@anthropic-ai/claude-agent-sdk/cli.js --output-format stream-json', idadeSeg: 9000, cwd: PROJ },
    { pid: 241, ppid: 240, comando: 'sleep 99999', idadeSeg: 46800, cwd: PROJ },
    { pid: 250, ppid: 1, comando: '-bash', idadeSeg: 9000, cwd: PROJ },
    { pid: 251, ppid: 1, comando: 'tmux: server', idadeSeg: 9000, cwd: PROJ },
    { pid: 260, ppid: P, comando: 'php -S 127.0.0.1:8000', idadeSeg: 9000, cwd: PROJ },
    { pid: 261, ppid: 260, comando: 'php-worker', idadeSeg: 9000, cwd: PROJ },
    { pid: 270, ppid: P, comando: 'node trabalho-na-worktree.js', idadeSeg: 9000, cwd: '/home/jean/worktrees/fase-2' }
  ]
  const sinais = []
  // 200 ignora o SIGTERM (laço de espera); os outros morrem com ele.
  const vivos = new Set(lista.map((p) => p.pid))
  const sinalizar = (pid, sinal) => {
    sinais.push([pid, sinal])
    if (sinal === 'SIGKILL' || pid !== 200) vivos.delete(pid)
  }
  const esperas = []
  const r = await V.varrerSobras(base({ plataforma: 'linux', docker: dockerFalso([]), processos: async () => lista, sinalizar, vivo: (pid) => vivos.has(pid), esperar: async (ms) => void esperas.push(ms), pastasDeProcesso: ['/home/jean/worktrees'], pidDaPonte: P, pidsDoPreview: [260] }))
  const termos = sinais.filter((s) => s[1] === 'SIGTERM').map((s) => s[0]).sort((a, b) => a - b)
  const kills = sinais.filter((s) => s[1] === 'SIGKILL').map((s) => s[0])
  ok('PR1: descendente da ponte na pasta, com mais de 2 min: SIGTERM (laço, servidor solto, o sleep neto, o sleep filho do Claude Code, o da worktree)', termos.join() === '200,201,204,241,270', termos.join())
  ok('PR2: quem não morreu com o SIGTERM leva SIGKILL depois da espera; quem morreu não', kills.join() === '200' && esperas.length === 1, JSON.stringify(sinais))
  ok('PR3: o SIGKILL vem DEPOIS de todos os SIGTERM', sinais.findIndex((s) => s[1] === 'SIGKILL') === sinais.length - 1)
  ok('PR4: não descendente (órfão de ppid 1) só AVISA; shell do Jean e tmux não viram aviso', nomes(r.avisados).join() === 'node orfao.js' && r.avisados[0].pid === 210, JSON.stringify(r.avisados))
  ok('PR5: fora da pasta, mais novo que 2 min, sem cwd legível: ignorados', ![220, 221, 222, 203].some((p) => termos.includes(p)) && !r.avisados.some((a) => [220, 221, 222].includes(a.pid)))
  ok('PR6: a ponte, o processo corrente, a sessão de agente (ponte-trabalho.mjs) com TODA a árvore, o Claude Code e o preview (e os filhos dele) nunca são tocados', ![P, 230, 231, 232, 240, 260, 261].some((p) => termos.includes(p)))
  ok('PR7: o item morto de processo traz pid, comando cortado e idade', r.mortos.find((m) => m.pid === 241)?.idade === '13 h 00 min' && r.mortos.find((m) => m.pid === 241)?.nome === 'sleep 99999')

  const sinais2 = []
  const r2 = await V.varrerSobras(base({ plataforma: 'linux', docker: dockerFalso([]), processos: async () => lista, sinalizar: (p, s) => void sinais2.push([p, s]), esperar: async () => undefined, pidDaPonte: P, pidsDoPreview: [260], simular: true }))
  ok('PR8: simular não manda sinal nenhum e diz quem morreria', sinais2.length === 0 && r2.mataria.map((m) => m.pid).sort((a, b) => a - b).join() === '200,201,204,241', JSON.stringify(r2.mataria.map((m) => m.pid)))

  let chamou = false
  const rWin = await V.varrerSobras(base({ plataforma: 'win32', docker: dockerFalso([]), processos: async () => { chamou = true; return lista } }))
  ok('PR9: fora do Linux a parte de processos devolve vazio (nem lista)', !chamou && rWin.mortos.length === 0 && rWin.avisados.length === 0)

  const rSem = await V.varrerSobras(base({ plataforma: 'linux', docker: dockerFalso([]), processos: async () => { throw new Error('/proc sumiu') }, pidDaPonte: P }))
  ok('PR10: a lista de processos que quebra vira erro, sem lançar', rSem.erros.some((e) => /processos: .*\/proc sumiu/.test(e)))
}

console.log('\n(4) ficha e preview.json lidos de verdade')
{
  const proj = join(dir, 'projeto')
  mkdirSync(join(proj, 'docs', '.IA', 'environment'), { recursive: true })
  writeFileSync(join(proj, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ local: { host: 'x', pasta: '/p', branchBase: 'main', comandosDeTeste: ['docker run --rm -v /a:/b img-da-ficha:1 php artisan test'], comandosDeVerificacao: ['cd /a && docker run --rm img-pint:2 pint --test'] } }))
  writeFileSync(join(proj, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify({ comando: 'bash sobe.sh', conteineres: { prefixos: ['ctrle7-copia-'], fixos: ['banco-fixo'] } }))
  const atividade = join(dir, 'atividade')
  mkdirSync(join(atividade, 'preview-cache'), { recursive: true })
  writeFileSync(join(atividade, 'preview-cache', 'copia.json'), JSON.stringify({ container: 'copia-da-atividade', completa: true, criadaEm: INICIO }))
  const m = [`${proj}/api`]
  const d = dockerFalso([
    { id: 'f1', nome: 'dev-testando', imagem: 'img-da-ficha:1', montagens: m },
    { id: 'f2', nome: 'dev-linter', imagem: 'img-pint:2', montagens: m },
    { id: 'f3', nome: 'ctrle7-copia-4242-1763380000', imagem: 'img-da-ficha:1', montagens: m },
    { id: 'f4', nome: 'banco-fixo', imagem: 'img-da-ficha:1', montagens: m },
    { id: 'f5', nome: 'copia-da-atividade', imagem: 'img-da-ficha:1', montagens: m },
    { id: 'f6', nome: 'mikoshi-preview-9', imagem: 'img-da-ficha:1', montagens: m },
    { id: 'f7', nome: 'outra', imagem: 'redis', montagens: m }
  ])
  const emitidos = []
  const r = await V.varrerSobrasDoProjeto({ home: dir, projeto: { apelido: 'p', pasta: proj }, emitir: (e) => emitidos.push(e), momento: 'conclusao', atividade: { pasta: atividade, criadaEm: INICIO }, docker: d, agora: () => AGORA, plataforma: 'win32' })
  ok('F1: imagens de comandosDeTeste E comandosDeVerificacao da ficha valem; ficha ausente = lista vazia (testado em C1..C11 com pasta sem ficha)', d.mortos().sort().join() === 'f1,f2', JSON.stringify(d.chamadas.filter((c) => c[0] === 'kill')))
  ok('F2: o ambiente é reconhecido pelo preview.json (prefixo, nome fixo), pelo copia.json da atividade e por `mikoshi-preview-`', !d.mortos().some((i) => ['f3', 'f4', 'f5', 'f6'].includes(i)) && nomes(r.avisados).join() === 'outra', JSON.stringify(r.avisados))
  ok('F3: o evento sai com momento, mortos, avisados e ms', emitidos.some((e) => e.event === 'varredura-de-sobras' && e.momento === 'conclusao' && e.mortos.length === 2 && e.avisados.length === 1 && typeof e.ms === 'number'), JSON.stringify(emitidos))
  const aviso = emitidos.find((e) => e.event === 'aviso')
  ok('F4: com avisados, também um `aviso` curto para a tela, dizendo o que ficou', aviso?.tipo === 'sobras-na-maquina' && aviso.texto.startsWith('Sobrou na máquina, não mexi: ') && aviso.texto.includes('outra') && aviso.texto.length < 300, JSON.stringify(aviso))

  const semFicha = join(dir, 'sem-ficha')
  mkdirSync(semFicha, { recursive: true })
  const d2 = dockerFalso([{ id: 's1', nome: 'dev', imagem: 'img-da-ficha:1', montagens: [`${semFicha}/x`] }])
  const r2 = await V.varrerSobrasDoProjeto({ home: dir, projeto: { apelido: 'p', pasta: semFicha }, emitir: () => undefined, momento: 'conclusao', atividade: { pasta: atividade, criadaEm: INICIO }, docker: d2, agora: () => AGORA, plataforma: 'win32' })
  ok('F5: projeto sem ficha (nem preview.json): sem imagens de teste, o sem rótulo só avisa, sem erro', d2.mortos().length === 0 && r2.avisados.length === 1 && r2.erros.length === 0)

  const d3 = dockerFalso([{ id: 'r1', nome: 'no-repo', rotulos: { 'mikoshi.plataforma': '1' }, montagens: ['/srv/repo-b/tests'] }])
  const r3 = await V.varrerSobrasDoProjeto({ home: dir, projeto: { apelido: 'p', pasta: '/srv/raiz', repositorios: [{ pasta: '/srv/repo-a' }, { pasta: '/srv/repo-b' }] }, emitir: () => undefined, momento: 'conclusao', docker: d3, plataforma: 'win32' })
  ok('F6: montar a pasta de um repositório do projeto conta como montar o projeto', d3.mortos().join() === 'r1' && r3.mortos.length === 1)

  const d4 = dockerFalso([{ id: 'z1', nome: 'nosso', rotulos: { 'mikoshi.plataforma': '1' }, montagens: [`${proj}/api`] }])
  await V.varrerSobrasNaAbertura({ home: dir, projeto: { apelido: 'p', pasta: proj }, emitir: () => undefined }, { estado: 'planejando' }, { docker: d4, plataforma: 'win32' })
  ok('F7: na abertura, com OUTRA atividade viva no projeto, não varre (o contêiner rotulado seria dela)', d4.chamadas.length === 0)
  await V.varrerSobrasNaAbertura({ home: dir, projeto: { apelido: 'p', pasta: proj }, emitir: () => undefined }, null, { docker: d4, plataforma: 'win32' })
  ok('F8: na abertura sem atividade ativa, varre: rotulado montando o projeto morre', d4.mortos().join() === 'z1')
  const d5 = dockerFalso([{ id: 'z2', nome: 'nosso', rotulos: { 'mikoshi.plataforma': '1' }, montagens: [`${proj}/api`] }])
  await V.varrerSobrasNaAbertura({ home: dir, projeto: { apelido: 'p', pasta: proj }, emitir: () => undefined }, { estado: 'recebida' }, { docker: d5, plataforma: 'win32' })
  ok('F9: a atividade `recebida` (a que a abertura assume) não impede a varredura', d5.mortos().join() === 'z2')
}

console.log('\n(5) nunca lança, teto, erros')
{
  const em = []
  const rAus = await V.varrerSobras(base({ docker: async () => ({ ok: false, saida: 'spawn docker ENOENT', ausente: true }), emitir: (e) => em.push(e) }))
  ok('E1: sem docker na máquina não é erro e não avisa nada', rAus.erros.length === 0 && !em.some((e) => e.event === 'aviso' || e.event === 'varredura-de-sobras-erro'))

  const emErr = []
  const rErr = await V.varrerSobras(base({ docker: async () => ({ ok: false, saida: 'Cannot connect to the Docker daemon' }), emitir: (e) => emErr.push(e) }))
  const evErro = emErr.find((e) => e.event === 'varredura-de-sobras-erro')
  ok('E2: docker que não responde: NÃO lança, o erro vai no resultado e vira evento de erro; o evento da varredura sai igual', rErr.erros.length === 1 && /Docker daemon/.test(rErr.erros[0]) && !!evErro && emErr.some((e) => e.event === 'varredura-de-sobras'), JSON.stringify(emErr))

  let lancou = null
  let rLanca
  try {
    rLanca = await V.varrerSobras(base({ docker: async () => { throw new Error('explodiu') }, emitir: () => { throw new Error('emitir também explode') } }))
  } catch (e) {
    lancou = e
  }
  ok('E3: docker que lança e emitir que lança: a varredura não lança', lancou === null && rLanca.erros.some((e) => /explodiu/.test(e)))

  const dBruta = dockerFalso([{ id: 'b1', nome: 'bruto', montagens: [`${PROJ}/a`] }], { ps: (args) => (args[0] === 'ps' ? { ok: true, saida: 'b1\n' } : { ok: true, saida: 'isto não é json' }) })
  const rBruta = await V.varrerSobras(base({ docker: dBruta }))
  ok('E4: inspect com saída ilegível vira erro daquele contêiner e a varredura segue', rBruta.erros.length === 1 && rBruta.mortos.length === 0)

  const t0 = Date.now()
  const rTeto = await V.varrerSobras({ ...base({ docker: () => new Promise(() => undefined) }), agora: undefined, tetoMs: 80 })
  const gasto = Date.now() - t0
  ok('E5: o teto de tempo para a varredura e relata (não espera o docker que não responde)', rTeto.esgotouTempo === true && gasto < 2000 && rTeto.ms >= 70, `gasto ${gasto} ms, ms ${rTeto.ms}`)

  const emTeto = []
  await V.varrerSobras({ ...base({ docker: () => new Promise(() => undefined), emitir: (e) => emTeto.push(e) }), agora: undefined, tetoMs: 30 })
  ok('E6: estourar o teto também vai no evento (esgotouTempo)', emTeto.some((e) => e.event === 'varredura-de-sobras' && e.esgotouTempo === true))

  const emVazio = []
  await V.varrerSobras(base({ docker: dockerFalso([]), emitir: (e) => emVazio.push(e) }))
  ok('E7: nada a dizer: o evento sai (para o diário) mas nenhum aviso para a tela', emVazio.length === 1 && emVazio[0].event === 'varredura-de-sobras' && emVazio[0].mortos.length === 0)
}

console.log('\n(6) a fiação')
{
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('W1: concluir_atividade varre logo depois de derrubar o ambiente', /await fecharAmbienteDaAtividade\(opts, a\.pasta\)\n\s+if \(a\) await varrerSobrasDaAtividade\(opts, a, 'conclusao'\)/.test(fonte))
  ok('W2: cancelar_atividade varre logo depois de derrubar o ambiente e antes de cancelar', /await fecharAmbienteDaAtividade\(opts, a\.pasta\)\n\s+if \(a\) await varrerSobrasDaAtividade\(opts, a, 'cancelamento'\)[^\n]*\n\s+const r = atividades\.cancelar\(motivo\)/.test(fonte))
  ok('W3: iniciar_atividade varre ANTES de abrir a atividade, dizendo qual é a ativa', /await varrerSobrasNaAbertura\(opts, atividades\.obterAtiva\(\)\)[^\n]*\n\s+const r = atividades\.iniciar\(/.test(fonte))
  ok('W4: o bundle da Arquiteta exporta `varrerSobrasDoProjeto` (a prova na VPS chama por ele, com simular: true)', /export \{ varrerSobrasDoProjeto \} from '\.\/varreduraDeSobras'/.test(fonte))
}

try {
  rmSync(dir, { recursive: true, force: true })
} catch {
  /* o limpar-dist-teste leva o resto */
}
console.log(falhas ? `\n${falhas} de ${total} falharam` : `\ntudo certo (${total} casos)`)
process.exit(falhas ? 1 : 0)
