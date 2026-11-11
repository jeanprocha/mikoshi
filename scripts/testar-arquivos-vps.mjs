#!/usr/bin/env node
/**
 * TESTE SECO de `src/main/arquivosVps.ts` (G.13, docs/G13-PALCO-NO-USO-REAL.md
 * item 9 — arquivos da VPS, aba VPS do painel da esquerda).
 *
 * Seco: nenhum SSH de verdade. A validação, o script remoto e o parser da
 * saída são função pura de propósito — bundlamos com esbuild (mesmo padrão de
 * `testar-costura.mjs`/`testar-memoria-trabalho.mjs`) e testamos direto, com
 * fixtures que imitam a saída real do `find`/`stat`/`head` GNU da VPS.
 *
 * O que prova, em ordem:
 *  1. `caminhoVpsValido`: recusa relativo, `..`, fora de `/home/jean`, `.ssh`,
 *     `.gnupg`, chave (`id_*`, `.pem`, `.key`, `.p12`) e token; aceita um
 *     caminho de verdade dentro de um projeto.
 *  2. Aspas de shell: nome com `'` embutido não escapa do comando.
 *  3. `interpretarListagem`: ordem (pastas primeiro, depois nome) e as
 *     entradas bloqueadas somem da lista, mesmo vindo do `find`.
 *  4. `interpretarLeitura`: tamanho, truncado (arquivo maior que o teto) e
 *     detecção de binário (byte NUL nos primeiros 8 KB).
 *  5. `hostVps`: acha o host "mikoshi" no registro, cai no fallback sem ele.
 *
 * Rode com `npm run test:arquivos-vps`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'arquivos-vps-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  // G.15 (a): `arquivosVps.ts` agora importa `servicoSshPadrao` (sshVps.ts,
  // que usa o pacote `ssh2`) — `ssh2` fica EXTERNO ao bundle: tem
  // `require()` dinâmico interno (`lib/agent.js`) que o shim de `require`
  // do esbuild não resolve quando embutido. Externo, continua achado pela
  // resolução normal do Node (o bundle mora dentro do repo). Vem de
  // `EXTERNOS_DE_TESTE` agora (`scripts/lib/externos-de-teste.mjs`) — a
  // mesma lista que todo script que bundla `src/main/**` usa.
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    logLevel: 'error',
    external: EXTERNOS_DE_TESTE
  })
  return outfile
}

const {
  caminhoVpsValido,
  construirScriptListagem,
  interpretarListagem,
  construirScriptLeitura,
  interpretarLeitura,
  hostVps,
  TETO_LEITURA_VPS,
  separarReal
} = await import(pathToFileURL(bundlar('src/main/arquivosVps.ts', 'arquivos-vps')).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

console.log('\n1. caminhoVpsValido — recusa e aceita')
for (const c of [
  'projetos/dkt',
  '../etc/passwd',
  '/home/jean/../etc/passwd',
  '/etc/passwd',
  '/home/jeanzinho/x', // prefixo parecido, mas não é /home/jean
  '/home/jean/.ssh/id_rsa',
  '/home/jean/.ssh',
  '/home/jean/projetos/dkt/.gnupg/secring',
  '/home/jean/backup/id_rsa',
  '/home/jean/backup/id_ed25519.pub',
  '/home/jean/chave.pem',
  '/home/jean/chave.key',
  '/home/jean/certificado.p12',
  '/home/jean/mesa-token.txt',
  '/home/jean/projetos/dkt/API_TOKEN.md',
  '/home/jean/projetos/dkt/.',
  '/home/jean/projetos/./dkt',
  ''
]) {
  ok(caminhoVpsValido(c) === false, `recusa: "${c}"`)
}
for (const c of [
  '/home/jean',
  '/home/jean/',
  '/home/jean/projetos/dkt/.IA/index.md',
  '/home/jean/projetos/dkt/.env'
]) {
  ok(caminhoVpsValido(c) === true, `aceita: "${c}"`)
}

console.log('\n2. Aspas de shell — nome com aspa simples não escapa do comando')
{
  const caminho = `/home/jean/projetos/dkt/arquivo's.txt`
  const script = construirScriptListagem(`/home/jean/projetos/dkt`)
  ok(script.includes(`'/home/jean/projetos/dkt'`), 'caminho simples vai entre aspas simples')
  const scriptLeitura = construirScriptLeitura(caminho)
  // 'antes'\''depois' — a aspa embutida sai como '\'' no meio da string aspada.
  ok(
    scriptLeitura.includes(`arquivo'\\''s.txt`),
    `aspa embutida escapada corretamente: ${scriptLeitura.slice(0, 120)}`
  )
  ok(
    scriptLeitura.includes(`'/home/jean/projetos/dkt/arquivo'\\''s.txt'`),
    'o caminho inteiro vai aspado, com a aspa embutida escapada no meio'
  )
}
{
  let lancou = false
  try {
    construirScriptListagem('/etc/passwd')
  } catch {
    lancou = true
  }
  ok(lancou, 'construirScriptListagem recusa caminho inválido — nunca monta o script')
}

console.log('\n3. interpretarListagem — ordem e entradas bloqueadas somem')
{
  const saida = [
    'f\t1234\t2026-09-10T10:00\thistorico.md',
    'd\t4096\t2026-09-09T08:00\tzzz-pasta',
    'd\t4096\t2026-09-08T08:00\taaa-pasta',
    'l\t0\t2026-09-10T10:00\tlink-simbolico',
    'f\t512\t2026-09-10T10:00\t.ssh',
    'd\t4096\t2026-09-10T10:00\t.gnupg',
    'f\t100\t2026-09-10T10:00\tid_rsa',
    'f\t100\t2026-09-10T10:00\tmesa-token.txt',
    'f\t2048\t2026-09-10T10:00\t.env',
    ''
  ].join('\n')
  const entradas = interpretarListagem(saida)
  ok(
    entradas.length === 5,
    `5 entradas sobrevivem (4 bloqueadas somem): ${entradas.map((e) => e.nome).join(', ')}`
  )
  ok(
    entradas[0].nome === 'aaa-pasta' && entradas[1].nome === 'zzz-pasta',
    'pastas primeiro, entre elas por nome'
  )
  ok(
    entradas[2].tipo === 'arquivo' && entradas[2].nome === '.env',
    '.env do projeto aparece — não é chave nem token'
  )
  ok(
    entradas.some((e) => e.tipo === 'link' && e.nome === 'link-simbolico'),
    'link identificado pelo tipo "l"'
  )
  ok(
    entradas.every(
      (e) =>
        e.nome !== '.ssh' &&
        e.nome !== '.gnupg' &&
        e.nome !== 'id_rsa' &&
        e.nome !== 'mesa-token.txt'
    ),
    'nenhum bloqueado sobrou'
  )
  ok(
    entradas.find((e) => e.nome === 'historico.md').tamanho === 1234,
    'tamanho interpretado como número'
  )
}

console.log('\n4. interpretarLeitura — tamanho, truncado e binário')
{
  const conteudo = 'linha 1\nlinha 2\n'
  const base64 = Buffer.from(conteudo, 'utf8').toString('base64')
  const saida = `${conteudo.length}\n#--MIKOSHI-VPS-CONTEUDO--#\n${base64}`
  const r = interpretarLeitura(saida)
  ok(r.tamanho === conteudo.length, `tamanho real: ${r.tamanho}`)
  ok(r.conteudo === conteudo, `conteúdo decodificado: ${JSON.stringify(r.conteudo)}`)
  ok(r.truncado === false, 'não truncado — cabe no teto')
  ok(r.binario === false, 'não binário')
}
{
  // Tamanho real MAIOR que o teto — truncado, mesmo com o conteúdo lido inteiro (é só o que head -c trouxe).
  const parcial = 'x'.repeat(100)
  const saida = `999999\n#--MIKOSHI-VPS-CONTEUDO--#\n${Buffer.from(parcial).toString('base64')}`
  const r = interpretarLeitura(saida, 500)
  ok(r.truncado === true, 'tamanho real > teto: truncado')
  ok(r.conteudo === parcial, 'o que veio (até o teto) ainda é devolvido')
}
{
  // Byte NUL nos primeiros 8 KB -> binário, conteúdo null.
  const bin = Buffer.concat([Buffer.from('PNG'), Buffer.from([0]), Buffer.from('resto')])
  const saida = `${bin.length}\n#--MIKOSHI-VPS-CONTEUDO--#\n${bin.toString('base64')}`
  const r = interpretarLeitura(saida)
  ok(r.binario === true, 'byte NUL detectado: binário')
  ok(r.conteudo === null, 'binário: conteúdo não vem para a UI')
}
{
  const r = interpretarLeitura('sem a marca nenhuma aqui')
  ok(
    r.conteudo === null && r.tamanho === 0 && r.binario === false,
    'sem a marca (stat falhou — arquivo não existe): vazio, não erro'
  )
}
ok(TETO_LEITURA_VPS === 512 * 1024, `teto é 512 KB: ${TETO_LEITURA_VPS}`)

console.log('\n5. hostVps — acha "mikoshi" no registro, cai no fallback sem ele')
{
  ok(
    hostVps([{ host: 'local' }, { host: 'mikoshi' }, { host: 'linux' }]) === 'mikoshi',
    'acha entre vários'
  )
  ok(hostVps([{ host: 'local' }]) === 'mikoshi', 'sem "mikoshi" registrado: fallback')
  ok(hostVps([]) === 'mikoshi', 'registro vazio: fallback')
}

console.log('\nLink simbólico: o caminho real volta na primeira linha e é validado de novo')
{
  const saida =
    '#--MIKOSHI-VPS-REAL--#/home/jean/projetos/dkt/README.md\n1234\n#--MIKOSHI-VPS-CONTEUDO--#abc'
  const { real, resto } = separarReal(saida)
  ok(real === '/home/jean/projetos/dkt/README.md', 'o caminho real sai da primeira linha')
  ok(resto.startsWith('1234'), 'o resto começa depois dessa linha')
  ok(separarReal('#--MIKOSHI-VPS-REAL--#\n').real === '', 'real vazio quando o caminho não existe')
  ok(!caminhoVpsValido('/etc/passwd'), 'um link que resolve para /etc é recusado')
  ok(
    !caminhoVpsValido('/home/jean/.ssh/id_ed25519'),
    'um link que resolve para dentro de .ssh é recusado'
  )
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
