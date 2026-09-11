#!/usr/bin/env node
/**
 * PROVA REAL (não seca) do terminal embutido (G.13 §7,
 * docs/G13-PALCO-NO-USO-REAL.md) — fora do app, rodando o runtime do
 * próprio Electron via `ELECTRON_RUN_AS_NODE=1` (mesmo ABI 140 que o app usa
 * em produção — foi assim que o Jean provou `@lydell/node-pty`
 * pré-compilado nesta rodada, sem Visual Studio Build Tools na máquina).
 *
 * Abre uma sessão LOCAL de verdade (`GerenciadorTerminais` bundlado de
 * `src/main/terminais.ts`, com `pty.spawn` DE VERDADE — não um dublê),
 * escreve um comando, confere a saída, redimensiona, fecha. Se
 * `MIKOSHI_PROVAR_VPS=1` estiver no ambiente, faz o mesmo com uma sessão VPS
 * — só `echo`/`stty size`/`exit`, nada que escreva, mova ou apague nada lá
 * (a régua de "só leitura" desta rodada).
 *
 * Rode com (Git Bash, do raiz do repo):
 *   ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron.exe scripts/provar-terminais.mjs
 *   MIKOSHI_PROVAR_VPS=1 ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron.exe scripts/provar-terminais.mjs
 *
 * NÃO é um teste automatizado do `npm run test:*` — precisa de um shell de
 * verdade (e, no modo VPS, de rede/SSH) para rodar; a suíte seca fica em
 * `scripts/testar-terminais.mjs` (`npm run test:terminais`).
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import os from 'node:os'

const require = createRequire(import.meta.url)

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'provar-terminais-'))
const outfile = join(dir, 'terminais.mjs')
buildSync({
  entryPoints: ['src/main/terminais.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile,
  logLevel: 'error'
})
const { GerenciadorTerminais } = await import(pathToFileURL(outfile).href)

// O pty DE VERDADE — nada de dublê aqui, é a prova de que o binário nativo
// pré-compilado roda no ABI do Electron.
const pty = require('@lydell/node-pty')

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}
function espera(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

console.log('\n1. Sessão LOCAL de verdade')
{
  let saidaAcumulada = ''
  let ultimoEstado = null
  const gerente = new GerenciadorTerminais({
    spawnPty: pty.spawn,
    pastaUsuario: os.homedir(),
    hostVps: () => 'mikoshi',
    envBase: process.env,
    onSaida: (tipo, dados) => {
      if (tipo === 'local') saidaAcumulada += dados
    },
    onEstado: (tipo, estado) => {
      if (tipo === 'local') ultimoEstado = estado
    }
  })

  gerente.abrir('local', 80, 24)
  await espera(1500)
  ok(ultimoEstado?.vivo === true, `sessão local viva: ${JSON.stringify(ultimoEstado)}`)

  gerente.escrever('local', 'echo mikoshi-terminal-ok\r')
  await espera(1500)
  ok(
    saidaAcumulada.includes('mikoshi-terminal-ok'),
    `saída contém o eco: ${JSON.stringify(saidaAcumulada.slice(-200))}`
  )

  gerente.redimensionar('local', 120, 40)
  await espera(300)
  ok(true, 'redimensionar (120x40) não lançou')

  gerente.fechar('local')
  await espera(800)
  ok(ultimoEstado?.vivo === false, `sessão local encerrada: ${JSON.stringify(ultimoEstado)}`)
}

if (process.env.MIKOSHI_PROVAR_VPS === '1') {
  console.log('\n2. Sessão VPS — só leitura (echo / stty size / exit)')
  let saidaAcumulada = ''
  let ultimoEstado = null
  const gerente = new GerenciadorTerminais({
    spawnPty: pty.spawn,
    pastaUsuario: os.homedir(),
    hostVps: () => 'mikoshi',
    envBase: process.env,
    onSaida: (tipo, dados) => {
      if (tipo === 'vps') saidaAcumulada += dados
    },
    onEstado: (tipo, estado) => {
      if (tipo === 'vps') ultimoEstado = estado
    }
  })
  gerente.abrir('vps', 80, 24)
  await espera(4000)
  ok(ultimoEstado?.vivo === true, `sessão vps viva: ${JSON.stringify(ultimoEstado)}`)

  gerente.escrever('vps', 'echo mikoshi-vps-ok\r')
  await espera(1500)
  ok(saidaAcumulada.includes('mikoshi-vps-ok'), `eco da VPS: ${JSON.stringify(saidaAcumulada.slice(-200))}`)

  gerente.escrever('vps', 'stty size\r')
  await espera(1500)
  ok(/\d+\s+\d+/.test(saidaAcumulada), `stty size respondeu (cols/rows passados no spawn): ${JSON.stringify(saidaAcumulada.slice(-200))}`)

  gerente.escrever('vps', 'exit\r')
  await espera(1500)
  gerente.fechar('vps')
  await espera(500)
} else {
  console.log('\n2. Sessão VPS pulada (defina MIKOSHI_PROVAR_VPS=1 para provar de verdade)')
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nProva real ok.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
