#!/usr/bin/env node
/**
 * TESTE SECO de `src/main/terminais.ts` (G.13 §7, docs/G13-PALCO-NO-USO-REAL.md
 * — o terminal embutido na aba TERMINAL da dock do chat).
 *
 * Seco: nenhum pseudo-terminal de verdade. `terminais.ts` importa
 * `@lydell/node-pty` só como TIPO (`import type { IPty }`) — o esbuild
 * elide isso ao bundlar, então nem precisa de `external` (mesmo padrão de
 * `testar-arquivos-vps.mjs`/`testar-memoria-trabalho.mjs`). O `spawnPty` é
 * um DUBLÊ que devolve um pty de mentira com `onData`/`onExit`/`write`/
 * `resize`/`kill` controláveis pelo teste.
 *
 * O que prova, em ordem:
 *  1. Validação de payload: tipo desconhecido, cols/rows fracionário,
 *     negativo, fora de [2,500], dados não-string — tudo recusa silenciosa.
 *  2. `acrescentarAoBuffer`: anel com teto, descarta do INÍCIO.
 *  3. `filtrarEnvLocal`: tira `ELECTRON_*`/`NODE_OPTIONS`, preserva o resto.
 *  4. `acharShellLocal`: acha `pwsh.exe` no PATH fabricado; sem ele, cai em
 *     `powershell.exe`. As duas com `-NoLogo`.
 *  5. `GerenciadorTerminais`: abrir cria UM processo; abrir de novo com a
 *     sessão viva não cria um segundo (só reemite estado+buffer);
 *     coalescência de saída (~8ms); teto de escrita (64 KB); redimensionar
 *     ignora sessão morta e engole a corrida (`resize` lançando); fechar
 *     mata; saída do processo (`onExit`) vira estado não-vivo com código;
 *     `encerrarTudo` mata as duas; `spawn` lançando vira `erro`, não exceção.
 *  5b. G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — `comandoInicial` de
 *     "assumir": sessão `vps` NOVA nasce com o comando como terceiro
 *     argumento do `ssh.exe`; sessão `vps` já VIVA recebe o comando por
 *     `escrever` (a linha entra no pty, não um `ssh.exe` novo); `tipo:
 *     'local'` ignora `comandoInicial` (não é o terminal da arquiteta).
 *  6. Processo antigo que ainda fala (bytes ou `onExit` tardios) depois de a
 *     sessão renascer não suja nem mata a sessão nova do mesmo tipo.
 *  7. `estadoConhecido` (G.13 §7 fase B — `terminal:consultar`): só sessões
 *     que já existiram, sem buffer.
 *
 * Rode com `npm run test:terminais`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, delimiter } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'terminais-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const {
  tipoTerminalValido,
  dimensaoValida,
  payloadAbrirValido,
  payloadEscreverValido,
  payloadFecharValido,
  payloadRedimensionarValido,
  acrescentarAoBuffer,
  filtrarEnvLocal,
  acharShellLocal,
  GerenciadorTerminais,
  TETO_BUFFER,
  TETO_ESCRITA,
  JANELA_COALESCENCIA_MS
} = await import(pathToFileURL(bundlar('src/main/terminais.ts', 'terminais')).href)

function criarGerente(overrides = {}) {
  return new GerenciadorTerminais({
    spawnPty: () => criarPtyDuble().pty,
    pastaUsuario: 'C:/Users/jean',
    hostVps: () => 'mikoshi',
    envBase: { PATH: dir },
    onSaida: () => {},
    onEstado: () => {},
    ...overrides
  })
}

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

console.log('\n1. Validação de payload — recusa silenciosa')
{
  ok(tipoTerminalValido('local') && tipoTerminalValido('vps'), 'tipoTerminalValido aceita local/vps')
  ok(
    !tipoTerminalValido('web') && !tipoTerminalValido('') && !tipoTerminalValido(undefined),
    'tipoTerminalValido recusa terceiro valor'
  )
  ok(dimensaoValida(2) && dimensaoValida(500) && dimensaoValida(80), 'dimensaoValida aceita a faixa 2..500')
  for (const v of [1, 501, 0, -5, 1.5, NaN, Infinity, '80', null, undefined]) {
    ok(!dimensaoValida(v), `dimensaoValida recusa: ${String(v)}`)
  }
  ok(payloadAbrirValido({ tipo: 'local', cols: 80, rows: 24 }), 'payloadAbrirValido aceita payload bom')
  for (const p of [
    { tipo: 'web', cols: 80, rows: 24 },
    { tipo: 'local', cols: 80.5, rows: 24 },
    { tipo: 'local', cols: -1, rows: 24 },
    { tipo: 'local', cols: 80 },
    null,
    'local',
    42
  ]) {
    ok(!payloadAbrirValido(p), `payloadAbrirValido recusa: ${JSON.stringify(p)}`)
  }
  ok(payloadRedimensionarValido === payloadAbrirValido, 'redimensionar pede exatamente o mesmo trio')
  ok(payloadEscreverValido({ tipo: 'vps', dados: 'echo oi' }), 'payloadEscreverValido aceita string')
  for (const p of [{ tipo: 'vps', dados: 42 }, { tipo: 'vps' }, { tipo: 'x', dados: 'a' }, null]) {
    ok(!payloadEscreverValido(p), `payloadEscreverValido recusa: ${JSON.stringify(p)}`)
  }
  ok(payloadFecharValido({ tipo: 'local' }), 'payloadFecharValido aceita tipo válido')
  ok(!payloadFecharValido({ tipo: 'nope' }) && !payloadFecharValido({}), 'payloadFecharValido recusa o resto')
}

console.log('\n2. acrescentarAoBuffer — anel com teto, descarta do início')
{
  ok(acrescentarAoBuffer('', 'abc') === 'abc', 'junta do zero')
  ok(acrescentarAoBuffer('abc', 'def') === 'abcdef', 'junta em cima')
  const grande = acrescentarAoBuffer('x'.repeat(90), 'y'.repeat(20), 100)
  ok(grande.length === 100, `teto respeitado: ${grande.length}`)
  ok(grande.endsWith('y'.repeat(20)), 'o mais NOVO sobrevive inteiro')
  ok(grande.startsWith('x'.repeat(80)), 'só o excesso do INÍCIO foi descartado')
  ok(TETO_BUFFER === 256 * 1024, `teto padrão é 256 KB: ${TETO_BUFFER}`)
  ok(TETO_ESCRITA === 64 * 1024, `teto de escrita é 64 KB: ${TETO_ESCRITA}`)
}

console.log('\n3. filtrarEnvLocal — tira ELECTRON_*/NODE_OPTIONS, preserva o resto')
{
  const filtrado = filtrarEnvLocal({
    PATH: '/usr/bin',
    ELECTRON_RUN_AS_NODE: '1',
    ELECTRON_NO_ASAR: '1',
    NODE_OPTIONS: '--inspect',
    HOME: '/home/jean'
  })
  ok(filtrado.PATH === '/usr/bin' && filtrado.HOME === '/home/jean', 'preserva variáveis normais')
  ok(
    !('ELECTRON_RUN_AS_NODE' in filtrado) &&
      !('ELECTRON_NO_ASAR' in filtrado) &&
      !('NODE_OPTIONS' in filtrado),
    'tira toda ELECTRON_* e NODE_OPTIONS'
  )
}

console.log('\n4. acharShellLocal — pwsh.exe se existir, senão powershell.exe')
{
  const dirComPwsh = mkdtempSync(join(dir, 'path-com-pwsh-'))
  writeFileSync(join(dirComPwsh, 'pwsh.exe'), '')
  const dirSemNada = mkdtempSync(join(dir, 'path-sem-nada-'))

  const comPwsh = acharShellLocal({ PATH: [dirSemNada, dirComPwsh].join(delimiter) })
  ok(comPwsh.comando === 'pwsh.exe', `acha pwsh.exe no PATH: ${comPwsh.comando}`)
  ok(comPwsh.args.includes('-NoLogo'), 'pwsh.exe leva -NoLogo')

  const semPwsh = acharShellLocal({ PATH: dirSemNada })
  ok(semPwsh.comando === 'powershell.exe', `sem pwsh.exe: cai em powershell.exe: ${semPwsh.comando}`)
  ok(semPwsh.args.includes('-NoLogo'), 'powershell.exe leva -NoLogo')

  ok(
    acharShellLocal({}).comando === 'powershell.exe',
    'sem PATH nenhum (env vazio): ainda cai em powershell.exe, sem lançar'
  )
}

console.log('\n5. GerenciadorTerminais — com um pty de mentira')

/** Um pty controlável pelo teste: `onData`/`onExit` guardam o callback;
 * `emitirDados`/`emitirSaida` disparam como o pty real dispararia. */
function criarPtyDuble() {
  let dataCb = null
  let exitCb = null
  const escritas = []
  const resizes = []
  let morto = false
  const pty = {
    pid: 4242,
    cols: 80,
    rows: 24,
    process: 'dublê',
    handleFlowControl: false,
    onData: (cb) => {
      dataCb = cb
      return { dispose() {} }
    },
    onExit: (cb) => {
      exitCb = cb
      return { dispose() {} }
    },
    write: (d) => escritas.push(d),
    resize: (c, r) => {
      if (morto) throw new Error('resize num pty morto')
      resizes.push([c, r])
    },
    kill: () => {
      if (morto) return
      morto = true
      exitCb?.({ exitCode: 0 })
    },
    pause() {},
    resume() {},
    clear() {}
  }
  return {
    pty,
    escritas,
    resizes,
    emitirDados: (s) => dataCb?.(s),
    emitirSaida: (codigo) => {
      morto = true
      exitCb?.({ exitCode: codigo })
    },
    get morto() {
      return morto
    }
  }
}

{
  const dublesCriados = []
  let lancarNoProximoSpawn = false
  const spawnPty = (arquivo, args, opcoes) => {
    if (lancarNoProximoSpawn) {
      lancarNoProximoSpawn = false
      throw new Error('ssh.exe não encontrado')
    }
    const d = criarPtyDuble()
    dublesCriados.push({ arquivo, args, opcoes, duble: d })
    return d.pty
  }

  const saidas = []
  const estados = []
  const gerente = new GerenciadorTerminais({
    spawnPty,
    pastaUsuario: 'C:/Users/jean',
    hostVps: () => 'mikoshi',
    envBase: { PATH: dir },
    onSaida: (tipo, dados) => saidas.push({ tipo, dados }),
    onEstado: (tipo, estado) => estados.push({ tipo, ...estado })
  })

  gerente.abrir('local', 80, 24)
  ok(dublesCriados.length === 1, 'abrir cria UM processo')
  ok(dublesCriados[0].arquivo === 'powershell.exe', `local usa powershell.exe (sem pwsh no PATH fake): ${dublesCriados[0].arquivo}`)
  ok(estados.at(-1)?.vivo === true && estados.at(-1)?.buffer === '', 'onEstado: vivo, buffer vazio (sessão nova)')

  gerente.abrir('local', 80, 24)
  ok(dublesCriados.length === 1, 'abrir de novo com a sessão viva NÃO cria um segundo processo')
  ok(estados.at(-1)?.vivo === true, 'reabrir viva: onEstado de novo com vivo=true')

  gerente.abrir('vps', 100, 30)
  ok(dublesCriados.length === 2, 'vps é uma sessão separada — agora dois processos')
  ok(
    dublesCriados[1].arquivo === 'ssh.exe' && dublesCriados[1].args.includes('-tt') && dublesCriados[1].args.includes('mikoshi'),
    `vps chama ssh -tt mikoshi: ${JSON.stringify(dublesCriados[1].args)}`
  )

  // Coalescência: três pedaços em rajada viram UMA mensagem de saída.
  const duble = dublesCriados[0].duble
  const antesDeCoalescer = saidas.length
  duble.emitirDados('a')
  duble.emitirDados('b')
  duble.emitirDados('c')
  ok(saidas.length === antesDeCoalescer, 'saída ainda não foi emitida antes da janela de coalescência')
  await espera(JANELA_COALESCENCIA_MS + 40)
  const novasSaidas = saidas.slice(antesDeCoalescer)
  ok(novasSaidas.length === 1 && novasSaidas[0].dados === 'abc', `três pedaços viram uma mensagem só: ${JSON.stringify(novasSaidas)}`)
  ok(novasSaidas[0].tipo === 'local', 'a mensagem carrega o tipo certo')

  // Escrever: teto de 64 KB corta, não recusa.
  gerente.escrever('local', 'echo oi')
  ok(duble.escritas.at(-1) === 'echo oi', 'escrever manda direto pro pty')
  const enorme = 'x'.repeat(TETO_ESCRITA + 500)
  gerente.escrever('local', enorme)
  ok(duble.escritas.at(-1).length === TETO_ESCRITA, `escrita gigante cortada no teto: ${duble.escritas.at(-1).length}`)
  gerente.escrever('local', 42)
  ok(duble.escritas.at(-1).length === TETO_ESCRITA, 'dados não-string: recusa silenciosa, nada novo escrito')

  // Redimensionar.
  gerente.redimensionar('local', 120, 40)
  ok(duble.resizes.at(-1)?.[0] === 120 && duble.resizes.at(-1)?.[1] === 40, 'redimensionar chama resize no pty')
  gerente.redimensionar('local', 0, 40)
  ok(duble.resizes.length === 1, 'dimensão inválida: redimensionar não chama resize')

  // Fechar mata o processo — onExit dispara, vira estado não-vivo.
  const estadosAntesDeFechar = estados.length
  gerente.fechar('local')
  ok(duble.morto === true, 'fechar mata o pty')
  ok(estados.length > estadosAntesDeFechar, 'a morte do processo emite terminal-estado')
  ok(estados.at(-1)?.vivo === false && estados.at(-1)?.codigoSaida === 0, 'estado final: não-vivo, código 0')
  ok(estados.at(-1)?.buffer === undefined, 'onExit não reenvia o buffer — só abrir faz isso')

  // Redimensionar contra sessão morta: no-op silencioso, sem lançar.
  let lancou = false
  try {
    gerente.redimensionar('local', 100, 30)
  } catch {
    lancou = true
  }
  ok(!lancou, 'redimensionar contra sessão morta não lança')
  ok(duble.resizes.length === 1, 'e não chama resize de novo')

  // Reabrir depois de morta: um processo NOVO (o antigo não volta à vida).
  gerente.abrir('local', 80, 24)
  ok(dublesCriados.length === 3, 'reabrir depois de morta cria um processo novo')

  // Corrida: `resize` lança mesmo com `vivo=true` no gerenciador (saiu entre
  // o `onExit` assíncrono do pty real e a chamada) — `redimensionar` engole.
  const terceiro = dublesCriados[2].duble
  const resizeOriginal = terceiro.pty.resize
  terceiro.pty.resize = () => {
    throw new Error('processo já não existe mais')
  }
  let lancouCorrida = false
  try {
    gerente.redimensionar('local', 90, 30)
  } catch {
    lancouCorrida = true
  }
  ok(!lancouCorrida, '`resize` lançando por corrida não derruba o processo principal')
  terceiro.pty.resize = resizeOriginal

  // spawn lançando (ex.: ssh.exe ausente) vira `erro`, nunca exceção.
  gerente.fechar('vps')
  lancarNoProximoSpawn = true
  let lancouAbrir = false
  try {
    gerente.abrir('vps', 80, 24)
  } catch {
    lancouAbrir = true
  }
  ok(!lancouAbrir, 'spawn lançando não derruba abrir()')
  ok(estados.at(-1)?.vivo === false && typeof estados.at(-1)?.erro === 'string', `abrir() reporta erro: ${estados.at(-1)?.erro}`)

  // encerrarTudo mata as duas sessões vivas (local — reaberta acima — e vps).
  gerente.abrir('vps', 80, 24) // sessão nova, de verdade desta vez
  const duble4 = dublesCriados.at(-1).duble
  gerente.encerrarTudo()
  ok(duble4.morto === true, 'encerrarTudo mata a sessão vps')
  ok(dublesCriados[2].duble.morto === true, 'encerrarTudo mata também a sessão local')
}

console.log("\n5b. G.13 §12 — comandoInicial de \"assumir\"")
{
  const COMANDO = "cd '/home/jean/projetos/dkt' && claude --resume 'x'; exec bash -l"

  // Sessão vps NOVA: o comando entra como terceiro argumento do ssh.exe —
  // é o `ssh host <comando>` que faz o shell remoto EXECUTAR aquilo assim
  // que a conexão abre, antes de cair no `exec bash -l` do próprio comando.
  {
    const dublesCriados = []
    const spawnPty = (arquivo, args, opcoes) => {
      const d = criarPtyDuble()
      dublesCriados.push({ arquivo, args, opcoes, duble: d })
      return d.pty
    }
    const gerente = new GerenciadorTerminais({
      spawnPty,
      pastaUsuario: 'C:/Users/jean',
      hostVps: () => 'mikoshi',
      envBase: { PATH: dir },
      onSaida: () => {},
      onEstado: () => {}
    })

    gerente.abrir('vps', 80, 24, COMANDO)
    ok(dublesCriados.length === 1, 'sessão vps nova: um processo só')
    ok(
      dublesCriados[0].arquivo === 'ssh.exe' &&
        JSON.stringify(dublesCriados[0].args) === JSON.stringify(['-tt', 'mikoshi', COMANDO]),
      `ssh.exe recebe [-tt, host, comando]: ${JSON.stringify(dublesCriados[0].args)}`
    )
  }

  // Sessão local: `comandoInicial` é ignorado — o terminal local não é o
  // caminho de "assumir" (só a vps retoma a sessão da arquiteta).
  {
    const dublesCriados = []
    const spawnPty = (arquivo, args, opcoes) => {
      const d = criarPtyDuble()
      dublesCriados.push({ arquivo, args, opcoes, duble: d })
      return d.pty
    }
    const gerente = new GerenciadorTerminais({
      spawnPty,
      pastaUsuario: 'C:/Users/jean',
      hostVps: () => 'mikoshi',
      envBase: { PATH: dir },
      onSaida: () => {},
      onEstado: () => {}
    })

    gerente.abrir('local', 80, 24, COMANDO)
    ok(
      dublesCriados[0].arquivo === 'powershell.exe' && !dublesCriados[0].args.includes(COMANDO),
      'tipo local: comandoInicial não entra nos args do shell local'
    )
  }

  // Sessão vps JÁ VIVA: o comando é DIGITADO nela (escrever), sem abrir um
  // segundo ssh.exe — é o caso comum na prática (o Jean já tinha a aba
  // TERMINAL aberta quando clicou "assumir").
  {
    const dublesCriados = []
    const escritas = []
    const spawnPty = (arquivo, args, opcoes) => {
      const d = criarPtyDuble()
      dublesCriados.push({ arquivo, args, opcoes, duble: d })
      return d.pty
    }
    const gerente = new GerenciadorTerminais({
      spawnPty,
      pastaUsuario: 'C:/Users/jean',
      hostVps: () => 'mikoshi',
      envBase: { PATH: dir },
      onSaida: () => {},
      onEstado: (_tipo, estado) => {
        // `escrever` não passa por `onSaida` (é ENTRADA, não saída do pty)
        // — capturado direto no dublê do pty, abaixo.
        void estado
      }
    })

    gerente.abrir('vps', 80, 24) // já viva, sem comando
    dublesCriados[0].duble.pty.write = (d) => escritas.push(d) // intercepta a escrita

    gerente.abrir('vps', 80, 24, COMANDO) // "assumir" com a sessão já de pé
    ok(dublesCriados.length === 1, 'sessão já viva: NÃO abre um segundo ssh.exe')
    ok(escritas.includes(`${COMANDO}\n`), `o comando foi digitado na sessão viva: ${JSON.stringify(escritas)}`)
  }
}

console.log('\n6. Processo antigo que ainda fala depois de a sessão renascer')
{
  // No Windows o ConPTY pode entregar bytes (ou um segundo onExit) depois do
  // onExit — isso não pode sujar nem matar a sessão nova do mesmo tipo.
  const criados = []
  const saidas = []
  const estados = []
  const gerente = new GerenciadorTerminais({
    spawnPty: () => {
      const d = criarPtyDuble()
      criados.push(d)
      return d.pty
    },
    pastaUsuario: 'C:/Users/jean',
    hostVps: () => 'mikoshi',
    envBase: { PATH: dir },
    onSaida: (tipo, dados) => saidas.push({ tipo, dados }),
    onEstado: (tipo, estado) => estados.push({ tipo, ...estado })
  })
  gerente.abrir('local', 80, 24)
  const antigo = criados[0]
  antigo.emitirSaida(1)
  gerente.abrir('local', 80, 24)
  ok(criados.length === 2 && gerente.estado('local').vivo, 'a sessão renasceu com um processo novo')
  antigo.emitirDados('bytes-tardios')
  await espera(JANELA_COALESCENCIA_MS + 40)
  ok(!saidas.some((s) => s.dados.includes('bytes-tardios')), 'bytes tardios do antigo não chegam à tela')
  antigo.emitirSaida(1)
  ok(gerente.estado('local').vivo, 'um onExit tardio do antigo não mata a sessão nova')
  gerente.abrir('local', 80, 24)
  ok(!(estados.at(-1)?.buffer ?? '').includes('bytes-tardios'), 'e não entram no buffer reapresentado')
  gerente.encerrarTudo()
}

console.log('\n7. estadoConhecido — só sessões que já existiram, sem buffer')
{
  const gerente = criarGerente()
  ok(gerente.estadoConhecido().length === 0, 'nada aberto ainda: lista vazia (não inventa "nunca aberta")')

  gerente.abrir('local', 80, 24)
  const s1 = gerente.estadoConhecido()
  ok(s1.length === 1 && s1[0].tipo === 'local' && s1[0].vivo === true, `só local, vivo: ${JSON.stringify(s1)}`)
  ok(!('buffer' in s1[0]), 'sem buffer — terminal:consultar nunca reidrata conteúdo')

  gerente.abrir('vps', 80, 24)
  gerente.fechar('vps')
  const s2 = gerente.estadoConhecido()
  ok(s2.length === 2, 'as duas aparecem depois de abrir as duas')
  const vps = s2.find((s) => s.tipo === 'vps')
  ok(vps?.vivo === false && vps?.codigoSaida === 0, `vps encerrada aparece com o código: ${JSON.stringify(vps)}`)
  const local = s2.find((s) => s.tipo === 'local')
  ok(local?.vivo === true, 'local continua vivo, sem mexer no que já não mudou')

  gerente.encerrarTudo()
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
