#!/usr/bin/env node
/**
 * `npm run test:card-pela-vps` — a CLI da VPS da leitura do card (`ponte/card-pela-vps.mjs`, 21/12/2026), rodada como o executor a roda (linha de comando,
 * saída numa pasta), contra uma web de mentira (um servidor HTTP local com a porta em `MIKOSHI_PORTA` e a chave do cofre de mentira em `~/acessos/_web`).
 *
 * Confere: o sucesso com imagens (marcador no texto, arquivos copiados byte a byte, o que é de outro card, link e arquivo fora da pasta NÃO copiados, sem
 * `arquivo` na leitura); a recusa da web (inclusive projeto sem Azure) com o mesmo código; a web fora do ar e a conversa não liberada; o retrato fora de
 * `~/tasks/<apelido>`; os argumentos tortos; a chave que nunca sai; e que importar o módulo não roda nada.
 */
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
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

const CLI = join(process.cwd(), 'ponte', 'card-pela-vps.mjs')
const casa = mkdtempSync(join(tmpdir(), 'mikoshi-card-pela-vps-'))
const CHAVE = 'ab12'.repeat(16)
mkdirSync(join(casa, 'acessos', '_web'), { recursive: true })
writeFileSync(join(casa, 'acessos', '_web', 'chave-do-claude-code'), `${CHAVE}\n`)

// ---- a web de mentira: responde ao que o teste mandar, e guarda o que recebeu
let respostaDaWeb = () => ({ status: 200, corpo: {} })
const pedidosRecebidos = []
const servidor = createServer((req, res) => {
  pedidosRecebidos.push({ metodo: req.method, url: req.url, chave: req.headers['x-mikoshi-chave'] })
  const { status, corpo } = respostaDaWeb(req.url)
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(corpo))
})
await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
const PORTA = servidor.address().port

/** Roda a CLI de verdade (processo à parte, HOME de mentira) e devolve `{ codigo, stdout, stderr, linha }`. */
function rodar(args, { porta = PORTA, env = {} } = {}) {
  return new Promise((resolver) => {
    const filho = spawn(process.execPath, [CLI, ...args], { env: { PATH: process.env.PATH, HOME: casa, MIKOSHI_PORTA: String(porta), MIKOSHI_ACAO_BASE: '/nao-deve-contar', ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    const o = []
    const e = []
    filho.stdout.on('data', (x) => o.push(x))
    filho.stderr.on('data', (x) => e.push(x))
    filho.on('close', (codigo) => {
      const stdout = Buffer.concat(o).toString('utf8')
      const linhas = stdout.split('\n').filter(Boolean)
      let linha = null
      try {
        linha = JSON.parse(linhas.at(-1))
      } catch {
        // sem JSON
      }
      resolver({ codigo, stdout, stderr: Buffer.concat(e).toString('utf8'), linha, linhas })
    })
  })
}
const arvore = (raiz) => {
  const r = {}
  const anda = (dir, pre) => {
    if (!existsSync(dir)) return
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) anda(join(dir, e.name), `${pre}${e.name}/`)
      else r[`${pre}${e.name}`] = readFileSync(join(dir, e.name))
    }
  }
  anda(raiz, '')
  return r
}

const APELIDO = 'laboratorio'
const TASKS = join(casa, 'tasks', APELIDO)
const REFERENCIA = join(TASKS, 'referencia-do-azure')
const ANEXOS = join(REFERENCIA, 'anexos', '22460')
const OUTRO_CARD = join(REFERENCIA, 'anexos', '224601')
const FORA = join(casa, 'segredo-fora-das-tasks.txt')
const PNG = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7 + 3) % 256))
const PDF = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 13 + 5) % 256))
mkdirSync(ANEXOS, { recursive: true })
mkdirSync(OUTRO_CARD, { recursive: true })
writeFileSync(join(ANEXOS, '11111111-tela.png'), PNG)
writeFileSync(join(ANEXOS, '33333333-laudo.pdf'), PDF)
writeFileSync(join(OUTRO_CARD, '99999999-de-outro-card.png'), 'OUTRO')
writeFileSync(FORA, 'SEGREDO-DE-FORA')
symlinkSync(FORA, join(ANEXOS, '44444444-ligacao.txt')) // link para fora da pasta: nunca copiado
writeFileSync(join(ANEXOS, '.escondido'), 'x') // nome que começa por ponto: nunca copiado
const RETRATO_DO_CARD = join(REFERENCIA, '22460.md')
const textoDoRetrato = (anexos) => `# Card 22460 — Ajusta o desconto\n\nVeja [imagem: ${anexos}/11111111-tela.png] e o laudo.\nDe outro card: ${OUTRO_CARD}/99999999-de-outro-card.png\n\n## Imagens e anexos (2)\n\n- ${anexos}/11111111-tela.png — lido\n- ${anexos}/33333333-laudo.pdf — lido\n`
writeFileSync(RETRATO_DO_CARD, textoDoRetrato(ANEXOS))
const corpoOk = (extra = {}) => ({ ok: true, card: 22460, titulo: 'Ajusta o desconto', lidoEm: '2026-12-21T10:00:00.000Z', arquivo: RETRATO_DO_CARD, comentarios: 3, comentariosDeOutros: 2, anexos: { lidos: 2, naoLidos: [{ nome: 'demo.mp4', motivo: 'vídeo' }] }, leitura: 'completa', ...extra })

console.log('\n(1) a leitura que deu certo')
{
  respostaDaWeb = () => ({ status: 200, corpo: corpoOk() })
  const saida = join(casa, 'espera-1')
  const r = await rodar(['ler', '--projeto', APELIDO, '--card', '22460', '--saida', saida])
  ok('saída 0, UMA linha de JSON no fim, stderr vazio', r.codigo === 0 && r.linha?.ok === true && r.stderr === '', `${r.codigo} ${r.stdout} ${r.stderr}`)
  ok('a web foi chamada na rota certa com a chave da conversa (e só ela)', pedidosRecebidos.length === 1 && pedidosRecebidos[0].metodo === 'POST' && pedidosRecebidos[0].url === `/api/projetos/${APELIDO}/tasks-azure/cards/22460/ler` && pedidosRecebidos[0].chave === CHAVE, JSON.stringify(pedidosRecebidos))
  ok('a leitura traz os campos do contrato e NÃO traz `arquivo` (o caminho é da VPS)', JSON.stringify(Object.keys(r.linha.leitura)) === JSON.stringify(['card', 'titulo', 'lidoEm', 'comentarios', 'comentariosDeOutros', 'anexos', 'leitura']) && r.linha.leitura.card === 22460 && r.linha.leitura.titulo === 'Ajusta o desconto' && r.linha.leitura.comentarios === 3 && r.linha.leitura.comentariosDeOutros === 2 && r.linha.leitura.anexos.lidos === 2 && r.linha.leitura.anexos.naoLidos[0].nome === 'demo.mp4' && r.linha.leitura.leitura === 'completa', JSON.stringify(r.linha))
  const arv = arvore(saida)
  ok('só o retrato e os anexos DESTE card foram copiados (link, nome com ponto e outro card, não)', Object.keys(arv).sort().join() === '22460.md,anexos/11111111-tela.png,anexos/33333333-laudo.pdf', Object.keys(arv).join())
  ok('os arquivos binários são byte a byte iguais', arv['anexos/11111111-tela.png'].equals(PNG) && arv['anexos/33333333-laudo.pdf'].equals(PDF))
  const texto = arv['22460.md'].toString()
  ok('no retrato o prefixo da pasta de anexos virou o marcador; o card 224601 (que começa igual) NÃO foi tocado', texto.includes('[imagem: @PASTA_DO_CARD@/anexos/11111111-tela.png]') && texto.includes('- @PASTA_DO_CARD@/anexos/33333333-laudo.pdf — lido') && texto.includes(`De outro card: ${OUTRO_CARD}/99999999-de-outro-card.png`) && !texto.includes(`${ANEXOS}/`), texto)
  ok('a chave da conversa não sai em lugar nenhum da saída', !r.stdout.includes(CHAVE) && !r.stderr.includes(CHAVE) && !JSON.stringify(arv['22460.md']).includes(CHAVE))
  ok('uma segunda leitura na mesma pasta não deixa arquivo da primeira', await (async () => {
    rmSync(join(ANEXOS, '33333333-laudo.pdf'))
    const r2 = await rodar(['ler', '--projeto', APELIDO, '--card', '22460', '--saida', saida])
    writeFileSync(join(ANEXOS, '33333333-laudo.pdf'), PDF)
    return r2.linha?.ok === true && Object.keys(arvore(saida)).sort().join() === '22460.md,anexos/11111111-tela.png'
  })())

  // card sem pasta de anexos (sem imagem): só o retrato
  const semAnexos = join(REFERENCIA, '30120.md')
  writeFileSync(semAnexos, '# Card 30120\n\nSem imagem.\n')
  respostaDaWeb = () => ({ status: 200, corpo: corpoOk({ card: 30120, arquivo: semAnexos, anexos: { lidos: 0, naoLidos: [] }, leitura: 'incompleta' }) })
  const s2 = join(casa, 'espera-2')
  const r3 = await rodar(['ler', '--projeto', APELIDO, '--card', '30120', '--saida', s2])
  ok('card sem anexos: só `30120.md` e uma pasta `anexos` vazia; a leitura incompleta passa como incompleta', r3.linha?.ok === true && r3.linha.leitura.leitura === 'incompleta' && Object.keys(arvore(s2)).join() === '30120.md' && existsSync(join(s2, 'anexos')), JSON.stringify(r3.linha))

  // o retrato de uma task (`<id>/azure.md`) também vale: está dentro de tasks/<apelido>
  const daTask = join(TASKS, '40100', 'azure.md')
  mkdirSync(join(TASKS, '40100'), { recursive: true })
  writeFileSync(daTask, '# Card 40100\n')
  respostaDaWeb = () => ({ status: 200, corpo: corpoOk({ card: 40100, arquivo: daTask }) })
  const r4 = await rodar(['ler', '--projeto', APELIDO, '--card', '40100', '--saida', join(casa, 'espera-3')])
  ok('o retrato em tasks/<apelido>/<id>/azure.md também é copiado, como `<N>.md`', r4.linha?.ok === true && existsSync(join(casa, 'espera-3', '40100.md')))
}

console.log('\n(2) a web recusou, ou não respondeu')
{
  for (const [codigo, status] of [['azure-desconectado', 409], ['sem-itens', 409], ['card-desconhecido', 404], ['azure-fora', 502], ['leitura-incompleta-transitoria', 503]]) {
    respostaDaWeb = () => ({ status, corpo: { ok: false, erro: codigo, mensagem: `recusa ${codigo}` } })
    const saida = join(casa, `espera-${codigo}`)
    const r = await rodar(['ler', '--projeto', APELIDO, '--card', '22460', '--saida', saida])
    ok(`"${codigo}": { ok: true, recusa } com o MESMO código e a mensagem da web, saída 0, nada copiado`, r.codigo === 0 && r.linha?.ok === true && r.linha.recusa?.codigo === codigo && r.linha.recusa.mensagem === `recusa ${codigo}` && r.linha.leitura === undefined && Object.keys(arvore(saida)).length === 0, `${r.codigo} ${r.stdout}`)
  }
  respostaDaWeb = () => ({ status: 200, corpo: { ok: false, mensagem: `quebrou com ${CHAVE}` } })
  const r = await rodar(['ler', '--projeto', APELIDO, '--card', '22460', '--saida', join(casa, 'espera-x')])
  ok('recusa sem código vira `erro-da-web-<status>`; chave dentro da mensagem da web sai como ***', r.linha?.recusa?.codigo === 'erro-da-web-200' && !r.stdout.includes(CHAVE) && r.linha.recusa.mensagem.includes('***'), r.stdout)
  // web fora do ar (porta sem ninguém)
  const livre = createServer()
  await new Promise((res) => livre.listen(0, '127.0.0.1', res))
  const portaMorta = livre.address().port
  await new Promise((res) => livre.close(res))
  const fora = await rodar(['ler', '--projeto', APELIDO, '--card', '22460', '--saida', join(casa, 'espera-fora')], { porta: portaMorta })
  ok('web fora do ar: recusa `web-fora` (o passo do fecho trata como falha e pergunta ao dono); chave fora da saída', fora.codigo === 0 && fora.linha?.recusa?.codigo === 'web-fora' && !fora.stdout.includes(CHAVE) && fora.stderr === '', fora.stdout)
  // conversa não liberada (sem a chave no cofre)
  const cofre = join(casa, 'acessos', '_web', 'chave-do-claude-code')
  const guardada = readFileSync(cofre)
  rmSync(cofre)
  const sem = await rodar(['ler', '--projeto', APELIDO, '--card', '22460', '--saida', join(casa, 'espera-sem')])
  writeFileSync(cofre, guardada)
  ok('sem a chave no cofre: recusa `web-fora` com a explicação, sem chamar a web', sem.linha?.recusa?.codigo === 'web-fora' && /liberad/.test(sem.linha.recusa.mensagem), sem.stdout)
}

console.log('\n(3) o que nem roda')
{
  respostaDaWeb = () => ({ status: 200, corpo: corpoOk() })
  const saida = join(casa, 'espera-n')
  const nao = async (nome, args, parte, codigoEsperado = 1) => {
    const r = await rodar(args)
    ok(nome, r.codigo === codigoEsperado && r.linha?.ok === false && String(r.linha.saida).includes(parte), `${r.codigo} ${r.stdout}`)
    return r
  }
  const antes = pedidosRecebidos.length
  await nao('sem argumentos: uso, saída 2', ['ler'], 'uso:', 2)
  await nao('subcomando desconhecido: uso, saída 2', ['apagar', '--projeto', APELIDO, '--card', '22460', '--saida', saida], 'uso:', 2)
  await nao('argumento repetido ou sobrando: uso, saída 2', ['ler', '--projeto', APELIDO, '--projeto', 'x', '--card', '22460', '--saida', saida], 'uso:', 2)
  await nao('card com 2 dígitos', ['ler', '--projeto', APELIDO, '--card', '12', '--saida', saida], 'número do card')
  await nao('card com 10 dígitos', ['ler', '--projeto', APELIDO, '--card', '1234567890', '--saida', saida], 'número do card')
  await nao('card com letra', ['ler', '--projeto', APELIDO, '--card', '22a60', '--saida', saida], 'número do card')
  await nao('apelido com barra (não vira caminho)', ['ler', '--projeto', '../x', '--card', '22460', '--saida', saida], 'apelido')
  await nao('pasta de saída relativa', ['ler', '--projeto', APELIDO, '--card', '22460', '--saida', 'relativa'], 'pasta de saída')
  await nao('pasta de saída com ".."', ['ler', '--projeto', APELIDO, '--card', '22460', '--saida', `${casa}/a/../b`], 'pasta de saída')
  ok('nada disso chegou à web', pedidosRecebidos.length === antes)

  // o retrato que a web aponta fora de tasks/<apelido>: nunca copiado
  respostaDaWeb = () => ({ status: 200, corpo: corpoOk({ arquivo: FORA }) })
  const a = await nao('retrato fora de tasks/<apelido>: nem roda', ['ler', '--projeto', APELIDO, '--card', '22460', '--saida', join(casa, 'espera-f1')], 'não está em tasks')
  ok('...e nada da pasta fora das tasks aparece na saída', !a.stdout.includes('SEGREDO-DE-FORA') && Object.keys(arvore(join(casa, 'espera-f1'))).length === 0)
  const ligacao = join(REFERENCIA, '55555.md')
  symlinkSync(FORA, ligacao)
  respostaDaWeb = () => ({ status: 200, corpo: corpoOk({ arquivo: ligacao }) })
  await nao('retrato que é link para fora das tasks: nem roda (o caminho resolvido é o que vale)', ['ler', '--projeto', APELIDO, '--card', '22460', '--saida', join(casa, 'espera-f2')], 'não está em tasks')
  respostaDaWeb = () => ({ status: 200, corpo: corpoOk({ arquivo: '' }) })
  await nao('retrato sem caminho', ['ler', '--projeto', APELIDO, '--card', '22460', '--saida', join(casa, 'espera-f3')], 'não está em tasks')
  respostaDaWeb = () => ({ status: 200, corpo: corpoOk({ arquivo: join(REFERENCIA, 'nao-existe.md') }) })
  await nao('retrato que não existe', ['ler', '--projeto', APELIDO, '--card', '22460', '--saida', join(casa, 'espera-f4')], 'não está em tasks')
  // a pasta de anexos que é link para fora das tasks: nenhum arquivo dela sai
  const outroApelido = 'outro'
  const tasksOutro = join(casa, 'tasks', outroApelido, 'referencia-do-azure')
  mkdirSync(join(tasksOutro, 'anexos'), { recursive: true })
  mkdirSync(join(casa, 'pasta-de-fora'), { recursive: true })
  writeFileSync(join(casa, 'pasta-de-fora', '11111111-x.png'), 'DE-FORA')
  symlinkSync(join(casa, 'pasta-de-fora'), join(tasksOutro, 'anexos', '22460'))
  writeFileSync(join(tasksOutro, '22460.md'), '# card\n')
  respostaDaWeb = () => ({ status: 200, corpo: corpoOk({ arquivo: join(tasksOutro, '22460.md') }) })
  const b = await rodar(['ler', '--projeto', outroApelido, '--card', '22460', '--saida', join(casa, 'espera-f5')])
  ok('a pasta de anexos do card que é link para fora das tasks não é seguida: só o retrato sai', b.linha?.ok === true && Object.keys(arvore(join(casa, 'espera-f5'))).join() === '22460.md', b.stdout)
  // pasta de saída impossível de criar (um arquivo no caminho)
  writeFileSync(join(casa, 'arquivo-no-caminho'), 'x')
  respostaDaWeb = () => ({ status: 200, corpo: corpoOk() })
  await nao('pasta de saída que não dá para criar: `ok: false` com o motivo, saída 1', ['ler', '--projeto', APELIDO, '--card', '22460', '--saida', join(casa, 'arquivo-no-caminho', 'x')], 'não consegui copiar')
}

console.log('\n(4) importar não roda nada')
{
  const modulo = await import(`${pathToFileURL(CLI).href}?importado`)
  ok('importar exporta `lerCardParaPasta` e não escreve no stdout nem encerra o processo', typeof modulo.lerCardParaPasta === 'function' && modulo.MARCADOR_DA_PASTA_DO_CARD === '@PASTA_DO_CARD@')
  // a função com a web trocada (dependência injetável): nunca lança
  const r = await modulo.lerCardParaPasta({ apelido: APELIDO, card: '22460', saida: join(casa, 'espera-inj'), casa, lerCard: async () => { throw new Error('rede caiu') } })
  ok('`lerCard` que lança vira `{ ok: false, saida }`', r.ok === false && /rede caiu/.test(r.saida), JSON.stringify(r))
}

servidor.close()
chmodSync(casa, 0o700)
rmSync(casa, { recursive: true, force: true })
console.log(`\n${falhas === 0 ? `OK — ${total} verificações` : `${falhas} FALHA(S) em ${total} verificações`}`)
process.exit(falhas === 0 ? 0 : 1)
