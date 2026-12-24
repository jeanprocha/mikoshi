#!/usr/bin/env node
/**
 * `npm run test:card-pela-vps` — a CLI da VPS da leitura do card (`ponte/card-pela-vps.mjs`, 21/12/2026), rodada como o executor a roda (linha de comando,
 * saída numa pasta), contra uma web de mentira (um servidor HTTP local com a porta em `MIKOSHI_PORTA` e a chave do cofre de mentira em `~/acessos/_web`).
 *
 * Confere: o sucesso com imagens (marcador no texto, arquivos copiados byte a byte, o que é de outro card, link e arquivo fora da pasta NÃO copiados, sem
 * `arquivo` na leitura); a recusa da web (inclusive projeto sem Azure) com o mesmo código; a web fora do ar e a conversa não liberada; o retrato fora de
 * `~/tasks/<apelido>`; os trabalhos rápidos do card (`<N>.trabalhos.json`, 24/12); os argumentos tortos; a chave que nunca sai; e que importar o módulo não roda nada.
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
    const filho = spawn(process.execPath, [CLI, ...args], { env: { PATH: process.env.PATH, HOME: casa, MIKOSHI_PORTA: String(porta), MIKOSHI_ACAO_BASE: '/nao-deve-contar', MIKOSHI_CARD_CLASSIFICAR: 'nao', ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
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

console.log('\n(5) as decisões do time e o estado da documentação (21/12)')
{
  const apelido5 = 'decisoes'
  const tasks5 = join(casa, 'tasks', apelido5)
  mkdirSync(join(tasks5, 'referencia-do-azure'), { recursive: true })
  const retrato5 = join(tasks5, 'referencia-do-azure', '50500.md')
  writeFileSync(retrato5, '# Card 50500\n\nSem comentários novos.\n')
  const entrada = (chave, extra) => ({ v: 1, comentario: chave, card: '50500', autor: 'Ana Lima', em: '2026-12-03T15:00:00.000Z', texto: 't', temImagem: false, chave, item: 1, tipo: 'regra', peso: 'decisao', resumo: `resumo ${chave}`, citacao: 'c', respondeA: null, estado: 'a-documentar', ...extra })
  writeFileSync(join(tasks5, 'decisoes-do-time.jsonl'), [entrada('k1', {}), entrada('k2', { tipo: 'escopo', estado: 'sem-efeito' }), entrada('k3', { tipo: 'conversa', peso: 'nenhum', estado: 'sem-efeito' })].map((l) => `${JSON.stringify(l)}\n`).join(''))
  respostaDaWeb = () => ({ status: 200, corpo: corpoOk({ card: 50500, arquivo: retrato5 }) })

  // a CLI de verdade com a classificação ligada: o registro já tem os comentários lidos (nenhum comentário novo no retrato) e nenhuma chamada de modelo acontece
  const saida = join(casa, 'espera-dec')
  const r = await rodar(['ler', '--projeto', apelido5, '--card', '50500', '--saida', saida], { env: { MIKOSHI_CARD_CLASSIFICAR: '' } })
  ok('a CLI grava `<N>.decisoes.json` ao lado do retrato (desce junto com ele)', r.linha?.ok === true && existsSync(join(saida, '50500.decisoes.json')), `${r.stdout} ${Object.keys(arvore(saida)).join()}`)
  const o = JSON.parse(readFileSync(join(saida, '50500.decisoes.json'), 'utf8'))
  ok('com as decisões do card (inclusive a sem efeito, para o leitor filtrar), cada uma com chave, origem, tipo, peso, resumo, citação, respondeA e estado', o.card === 50500 && o.decisoes.length === 2 && o.decisoes[0].chave === 'k1' && o.decisoes[0].origem === '(decisão de Ana Lima, card 50500, 03/12/2026)' && o.decisoes[0].tipo === 'regra' && o.decisoes[0].peso === 'decisao' && o.decisoes[0].resumo === 'resumo k1' && o.decisoes[0].estado === 'a-documentar' && 'citacao' in o.decisoes[0] && 'respondeA' in o.decisoes[0] && o.decisoes[1].estado === 'sem-efeito', JSON.stringify(o))
  ok('a linha de sucesso traz `documentacao` ao lado de `leitura` (sem a passada de documentação: ligada false, em dia)', r.linha.documentacao && r.linha.documentacao.ligada === false && r.linha.documentacao.emDia === true && Array.isArray(r.linha.documentacao.pendentes), JSON.stringify(r.linha.documentacao))
  const mdd = existsSync(join(saida, '50500.decisoes.md')) ? readFileSync(join(saida, '50500.decisoes.md'), 'utf8') : ''
  ok('a CLI grava também `<N>.decisoes.md` com as decisões em vigor, a citação e o aviso de terceiros (sem a sem-efeito)', mdd.includes('escrito por terceiros') && mdd.includes('## Decisões em vigor (1)') && mdd.includes('resumo k1') && mdd.includes('citação: "c"') && !mdd.includes('resumo k2'), mdd)
  ok('o retrato e os anexos continuam saindo (os arquivos de decisões são os únicos a mais)', Object.keys(arvore(saida)).sort().join() === '50500.decisoes.json,50500.decisoes.md,50500.md', Object.keys(arvore(saida)).join())

  // a função com dublês: classificação, estado da documentação e falhas
  const modulo = await import(`${pathToFileURL(CLI).href}?decisoes`)
  const chamadas = []
  const s2 = join(casa, 'espera-dec2')
  const r2 = await modulo.lerCardParaPasta({
    apelido: apelido5, card: '50500', saida: s2, casa, lerCard: async () => corpoOk({ card: 50500, arquivo: retrato5 }),
    classificar: async (a) => { chamadas.push(a); return { decisoes: [{ chave: 'x', origem: '(decisão de Zé, card 50500, 01/12/2026)', tipo: 'escopo', peso: 'decisao', resumo: 'só o Lab', citacao: '', respondeA: null, estado: 'a-documentar' }], classificacao: { ok: true, novas: 1 } } },
    estadoDaDocumentacao: async () => ({ ligada: true, emDia: false, rodando: true, pendentes: [{ origem: 'card', card: '50500', desde: '2026-12-21T01:00:00Z' }] })
  })
  const o2 = JSON.parse(readFileSync(join(s2, '50500.decisoes.json'), 'utf8'))
  ok('o retrato original (com os caminhos da VPS) vai ao classificador, com o teto de 120 s no máximo', chamadas.length === 1 && chamadas[0].apelido === apelido5 && chamadas[0].card === '50500' && chamadas[0].textoDoRetrato.includes('Sem comentários novos') && chamadas[0].tetoMs <= 120_000 && chamadas[0].tetoMs >= 15_000, JSON.stringify(chamadas[0]))
  ok('o que o classificador devolveu é o que vai ao arquivo, e a documentação atrasada passa inteira na linha', o2.decisoes.length === 1 && o2.decisoes[0].resumo === 'só o Lab' && r2.documentacao.ligada === true && r2.documentacao.emDia === false && r2.documentacao.pendentes[0].card === '50500', JSON.stringify(r2))
  const s3 = join(casa, 'espera-dec3')
  const r3 = await modulo.lerCardParaPasta({ apelido: apelido5, card: '50500', saida: s3, casa, lerCard: async () => corpoOk({ card: 50500, arquivo: retrato5 }), classificar: async () => { throw new Error('o modelo caiu') }, estadoDaDocumentacao: async () => { throw new Error('sem passada') } })
  ok('classificador que lança e estado da documentação que lança NÃO derrubam a leitura: o retrato sai, sem arquivo de decisões e sem `documentacao`', r3.ok === true && existsSync(join(s3, '50500.md')) && !existsSync(join(s3, '50500.decisoes.json')) && r3.documentacao === undefined, JSON.stringify(r3))
}

console.log('\n(6) os trabalhos rápidos do card (24/12/2026)')
{
  const apelido6 = 'rapidos'
  const tasks6 = join(casa, 'tasks', apelido6)
  mkdirSync(join(tasks6, 'referencia-do-azure'), { recursive: true })
  const retrato6 = join(tasks6, 'referencia-do-azure', '60600.md')
  writeFileSync(retrato6, '# Card 60600\n\nSem comentários.\n')
  respostaDaWeb = () => ({ status: 200, corpo: corpoOk({ card: 60600, arquivo: retrato6 }) })
  const tr = (n, extra = {}) => ({ id: `R${n}`, em: `2026-12-1${n}T12:00:00.000Z`, por: 'chat', via: 'teste', assunto: `a tela só recebe o numtemp pelo menu (${n})`, card: '60600', conclusao: `Abri pelo menu e pela URL: só o menu manda o numtemp (${n}).`, ...extra })
  const grava = (linhas) => writeFileSync(join(tasks6, 'trabalhos-rapidos.jsonl'), `${linhas.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n')}\n`)

  // sem registro: a leitura é a de sempre, sem arquivo e sem o campo `trabalhos` na linha
  const s0 = join(casa, 'espera-tr0')
  const r0 = await rodar(['ler', '--projeto', apelido6, '--card', '60600', '--saida', s0])
  ok('sem registro de trabalhos: a leitura segue, nenhum `.trabalhos.json` e a linha não ganha campo a mais', r0.linha?.ok === true && !existsSync(join(s0, '60600.trabalhos.json')) && !('trabalhos' in r0.linha), `${r0.stdout} ${Object.keys(arvore(s0)).join()}`)

  // com registro: só os do card, até 5, os mais novos; o longo vem cortado dizendo que cortou
  grava([tr(1), tr(2), tr(3), tr(4), tr(5), tr(6), tr(7, { card: '12345' }), tr(8, { card: undefined }), tr(9, { conclusao: 'y'.repeat(900), gravado: 'a linha 5 de api_x', documentar: { fato: 'f', fonte: 'Repo/a.php', repositorio: 'Repo' } }), 'lixo que não é json'])
  const s1 = join(casa, 'espera-tr1')
  const r1 = await rodar(['ler', '--projeto', apelido6, '--card', '60600', '--saida', s1])
  const f1 = existsSync(join(s1, '60600.trabalhos.json')) ? JSON.parse(readFileSync(join(s1, '60600.trabalhos.json'), 'utf8')) : null
  ok('a CLI grava `<N>.trabalhos.json` ao lado do retrato só com os do card: até 5, os mais novos primeiro (R9, R6, R5, R4, R3)', r1.linha?.ok === true && f1?.card === 60600 && f1.trabalhos.map((t) => t.id).join() === 'R9,R6,R5,R4,R3', `${r1.stdout} ${JSON.stringify(f1)}`)
  ok('cada trabalho leva id, em, assunto, conclusão e, se houver, gravado; nunca `documentar`, `fonte` nem `card`', f1.trabalhos.every((t) => t.id && t.em && t.assunto && t.conclusao && !('documentar' in t) && !('fonte' in t) && !('card' in t)) && f1.trabalhos[0].gravado === 'a linha 5 de api_x' && !('gravado' in f1.trabalhos[1]))
  ok('a conclusão acima de 600 sai cortada e dizendo que cortou', f1.trabalhos[0].conclusao.startsWith('y'.repeat(600)) && f1.trabalhos[0].conclusao.includes('cortado em 600') && f1.trabalhos[0].conclusao.length < 700, f1.trabalhos[0].conclusao.slice(580))
  ok('a linha de sucesso diz quantos desceram (`trabalhos: 5`) e o resto da saída não mudou (retrato, decisões e anexos como sempre)', r1.linha.trabalhos === 5 && existsSync(join(s1, '60600.md')) && r1.linha.leitura.card === 60600, JSON.stringify(r1.linha))

  // registro estragado inteiro: a leitura do card não quebra
  writeFileSync(join(tasks6, 'trabalhos-rapidos.jsonl'), '{{{\n\u0000\n[1]\n')
  const s2 = join(casa, 'espera-tr2')
  const r2 = await rodar(['ler', '--projeto', apelido6, '--card', '60600', '--saida', s2])
  ok('registro estragado: a leitura do card segue (retrato gravado, sem arquivo de trabalhos, sem campo a mais)', r2.linha?.ok === true && existsSync(join(s2, '60600.md')) && !existsSync(join(s2, '60600.trabalhos.json')) && !('trabalhos' in r2.linha), r2.stdout)
  // o registro virou DIRETÓRIO (a leitura lança por dentro): idem
  rmSync(join(tasks6, 'trabalhos-rapidos.jsonl'), { force: true })
  mkdirSync(join(tasks6, 'trabalhos-rapidos.jsonl'))
  const s3 = join(casa, 'espera-tr3')
  const r3 = await rodar(['ler', '--projeto', apelido6, '--card', '60600', '--saida', s3])
  ok('registro que nem é arquivo: a leitura do card segue igual', r3.linha?.ok === true && existsSync(join(s3, '60600.md')) && !existsSync(join(s3, '60600.trabalhos.json')), r3.stdout)
  rmSync(join(tasks6, 'trabalhos-rapidos.jsonl'), { recursive: true, force: true })

  // pasta de saída que sobrou de uma leitura anterior: sem trabalhos agora, o arquivo velho não passa por esta leitura
  grava([tr(1)])
  const s4 = join(casa, 'espera-tr4')
  await rodar(['ler', '--projeto', apelido6, '--card', '60600', '--saida', s4])
  ok('(preparo) a primeira leitura gravou o arquivo', existsSync(join(s4, '60600.trabalhos.json')))
  rmSync(join(tasks6, 'trabalhos-rapidos.jsonl'), { force: true })
  await rodar(['ler', '--projeto', apelido6, '--card', '60600', '--saida', s4])
  ok('leitura nova na mesma pasta, agora sem trabalhos: o arquivo velho é apagado', !existsSync(join(s4, '60600.trabalhos.json')))
}

servidor.close()
chmodSync(casa, 0o700)
rmSync(casa, { recursive: true, force: true })
console.log(`\n${falhas === 0 ? `OK — ${total} verificações` : `${falhas} FALHA(S) em ${total} verificações`}`)
process.exit(falhas === 0 ? 0 : 1)
