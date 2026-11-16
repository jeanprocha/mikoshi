#!/usr/bin/env node
/**
 * TESTE SECO da Onda 0 do plano de performance do fluxo (15/11, rodada 5 da REIN): o ambiente da atividade não pode mais perder uma rodada.
 *
 *   node scripts/testar-derrubada-do-ambiente.mjs
 *
 *  (1) `conteineres.prefixos` do preview.json (campo opcional novo);
 *  (2) a derrubada mata de verdade: ambiente "subindo" com a ponte morta (só o `preview-processo.json` no disco), processo que ignora o
 *      SIGTERM (TERM, prazo, KILL), filho que ficou para trás, e o pid reaproveitado que não é o preview;
 *  (3) os contêineres do preview saem e os alheios nunca são tocados (executor de docker FALSO — nada de docker de verdade aqui);
 *  (4) a verdade do relato: sobra de contêiner, docker que não responde, docker ausente;
 *  (5) o `subirPreview` de verdade (com comando de verdade): pid no disco na hora do spawn, teto estourado derruba e diz o teto, comando
 *      que morre no meio também confere os contêineres;
 *  (6) o teto: 12 min na primeira subida e 6 no reinício;
 *  (7) o controlador: `fechar` derruba o que está subindo e devolve o relato; `jaFicouDePe` vai e volta.
 * Processos de verdade são sempre `node -e setInterval(...)` e morrem no `finally`.
 */
import { buildSync } from 'esbuild'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'derrubada-do-ambiente-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const P = await empacotar('src/main/preview.ts', 'preview.mjs')
const M = await empacotar('src/main/ambienteDaAtividade.ts', 'ambiente.mjs')

const pastaNova = (nome) => {
  // cada pasta de atividade mora na sua própria pasta-mãe: as irmãs só existem quando o caso as cria (regra de dono do nome fixo)
  const p = join(dir, `mae-${nome}`, 'ativ')
  mkdirSync(p, { recursive: true })
  return p
}
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))
const vivo = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const filhos = []
/** Um "preview" de verdade: processo que não faz nada. `ignoraTerm` simula o script que demora a sair; `comNeto` deixa um filho para trás. */
function subirProcesso({ marcador, ignoraTerm = false, comNeto = null }) {
  const codigo = [
    ignoraTerm ? "process.on('SIGTERM', () => {});" : '',
    comNeto ? `const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); require('fs').writeFileSync(${JSON.stringify(comNeto)}, String(c.pid));` : '',
    'setInterval(() => {}, 1000)'
  ].join(' ')
  const f = spawn(process.execPath, ['-e', codigo, marcador], { stdio: 'ignore', detached: process.platform !== 'win32', windowsHide: true })
  filhos.push(f)
  return f
}
const gravarProcesso = (pasta, p) => writeFileSync(join(pasta, 'preview-processo.json'), JSON.stringify({ iniciadoEm: '2026-11-15T00:02:14Z', pids: [], ...p }), 'utf8')

/** O `docker` falso: um dicionário nome -> estado, e o registro das chamadas. Nunca fala com o docker de verdade. */
function dockerFalso(inicial, { falhaRm = [], rmNaoRemove = [], listaFalha = null, ausente = false } = {}) {
  const itens = new Map(inicial)
  const chamadas = []
  const fn = async (args) => {
    chamadas.push(args.join(' '))
    if (ausente) return { ok: false, ausente: true, saida: 'spawn docker ENOENT' }
    if (args[0] === 'ps') return listaFalha ? { ok: false, saida: listaFalha } : { ok: true, saida: [...itens].map(([n, st]) => `${n}\t${st}`).join('\n') }
    if (args[0] === 'rm') {
      const n = args.at(-1)
      if (falhaRm.includes(n)) return { ok: false, saida: 'permission denied' }
      if (!rmNaoRemove.includes(n)) itens.delete(n)
      return { ok: true, saida: n }
    }
    if (args[0] === 'stop') {
      if (itens.has(args[1])) itens.set(args[1], 'exited')
      return { ok: true, saida: args[1] }
    }
    return { ok: false, saida: 'comando que o falso não conhece' }
  }
  return { fn, itens, chamadas }
}
const TS = '1731630000000'

try {
  // -------------------------------------------------------------------------------------------------------------------------------
  console.log('\n(1) preview.json: `conteineres.prefixos` é opcional')
  {
    const projeto = pastaNova('proj-config')
    mkdirSync(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
    const grava = (obj) => writeFileSync(join(projeto, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify(obj), 'utf8')
    grava({ comando: 'npm run preview', conteineres: { prefixos: ['ctrle7-copia-', 'mikoshi-preview-', 'x', 3, '../fora'] } })
    const c = P.lerConfigPreview(projeto)
    ok('prefixos válidos entram; o curto demais, o que não é texto e o que tem barra ficam fora', JSON.stringify(c.conteineres) === JSON.stringify({ prefixos: ['ctrle7-copia-', 'mikoshi-preview-'] }), JSON.stringify(c.conteineres))
    grava({ comando: 'npm run preview' })
    ok('sem o campo, nada muda (projeto de antes)', P.lerConfigPreview(projeto).conteineres === undefined)
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  console.log('\n(2) a derrubada mata de verdade')
  {
    // O ambiente estava "subindo", a ponte que o lançou morreu: só o `preview-processo.json` lembra quem matar.
    const pasta = pastaNova('ativ-subindo')
    writeFileSync(join(pasta, 'preview-ativo.json'), JSON.stringify({ url: 'u', entrada: 'u', login: 'preview', subidoEm: 'x', estado: 'subindo', dono: 999999 }), 'utf8')
    const marcador = `preview-fake-${process.pid}-a`
    const f = subirProcesso({ marcador })
    await esperar(300)
    gravarProcesso(pasta, { pid: f.pid, comando: marcador, pids: [f.pid] })
    const docker = dockerFalso([])
    const r = await P.derrubarPreview(pasta, { docker: docker.fn, prazoMs: 5_000 })
    await esperar(200)
    ok('mata pelo pid gravado, sem preview.json e sem a ponte que o lançou', r.achou && r.processos.mortos.includes(f.pid) && !vivo(f.pid), JSON.stringify(r))
    ok('conferido: limpo, e o resumo diz "derrubado e conferido"', r.limpo && /derrubado e conferido/.test(r.resumo), r.resumo)
    ok('o registro do processo some quando nada sobrou', !existsSync(join(pasta, 'preview-processo.json')))
  }
  {
    // Processo que ignora o SIGTERM: TERM, prazo, KILL (no Windows é o taskkill /F, que não negocia).
    const pasta = pastaNova('ativ-ignora-term')
    const marcador = `preview-fake-${process.pid}-b`
    const f = subirProcesso({ marcador, ignoraTerm: true })
    await esperar(400)
    gravarProcesso(pasta, { pid: f.pid, comando: marcador, pids: [f.pid] })
    const t0 = Date.now()
    const r = await P.derrubarPreview(pasta, { docker: dockerFalso([]).fn, prazoMs: 1_500 })
    const gasto = Date.now() - t0
    ok('processo que ignora o SIGTERM morre no fim do prazo, e só então', !vivo(f.pid) && r.limpo && (process.platform === 'win32' || gasto >= 1_400), `gasto ${gasto} ms; ${r.resumo}`)
    ok('...e o log da atividade (quando há) ganha a nota do SIGKILL — aqui sem log, nada quebra', r.limpo)
  }
  {
    // O filho que o script deixaria para trás morre junto (grupo no Linux, árvore no Windows).
    const pasta = pastaNova('ativ-neto')
    const arquivoDoNeto = join(pasta, 'neto.pid')
    const f = subirProcesso({ marcador: arquivoDoNeto, comNeto: arquivoDoNeto })
    for (let i = 0; i < 30 && !existsSync(arquivoDoNeto); i++) await esperar(100)
    const neto = Number(readFileSync(arquivoDoNeto, 'utf8'))
    ok('(o neto existe antes da derrubada)', vivo(neto) && vivo(f.pid))
    gravarProcesso(pasta, { pid: f.pid, comando: arquivoDoNeto, pids: [f.pid] })
    const r = await P.derrubarPreview(pasta, { docker: dockerFalso([]).fn, prazoMs: 3_000 })
    await esperar(300)
    ok('o filho do preview morre com o grupo', !vivo(f.pid) && !vivo(neto) && r.limpo, `${r.resumo}; neto vivo: ${vivo(neto)}`)
  }
  {
    // Num Linux o pid é reaproveitado: se o pid gravado já é OUTRO processo, não se mata. (Sem /proc — Windows — não há como negar: vale.)
    const pasta = pastaNova('ativ-pid-reaproveitado')
    const f = subirProcesso({ marcador: `outro-processo-${process.pid}` })
    await esperar(300)
    gravarProcesso(pasta, { pid: f.pid, comando: 'comando-que-o-preview-lancou-e-este-processo-nao-e', pids: [f.pid] })
    const r = await P.derrubarPreview(pasta, { docker: dockerFalso([]).fn, prazoMs: 1_000 })
    if (process.platform === 'win32') ok('(sem /proc: o pid gravado vale e é morto)', !vivo(f.pid))
    else ok('o pid gravado que virou outro processo NÃO é morto, e o relato avisa (não é "limpo")', vivo(f.pid) && !r.limpo && r.avisos.some((a) => /reaproveitou/.test(a)), JSON.stringify(r))
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  console.log('\n(3) os contêineres: só os daquele preview saem')
  {
    const pasta = pastaNova('ativ-conteineres')
    const marcador = `preview-fake-${process.pid}-c`
    const f = subirProcesso({ marcador })
    await esperar(300)
    // o `preview.js` do projeto é um dos pids do grupo (aqui: um número à parte, anotado antes de matar)
    const pidDoPreviewJs = 3790564
    gravarProcesso(pasta, { pid: f.pid, comando: marcador, pids: [f.pid, pidDoPreviewJs] })
    mkdirSync(join(pasta, 'preview-cache'), { recursive: true })
    writeFileSync(join(pasta, 'preview-cache', 'copia.json'), JSON.stringify({ container: 'ctrle7-copia-preview', porta: 40123, completa: false }), 'utf8')
    const docker = dockerFalso([
      [`ctrle7-copia-${pidDoPreviewJs}-${TS}`, 'running'], // cópia avulsa do reinício que sobrou (o pid é do preview.js que morreu)
      [`mikoshi-preview-${pidDoPreviewJs}-${TS}`, 'running'], // o contêiner da Api do preview
      ['ctrle7-copia-preview', 'running'], // a cópia guardada, ainda no meio do dump (copia.json incompleta)
      [`ctrle7-copia-77777-${TS}`, 'running'], // de OUTRO preview.js, vivo: não é nosso
      ['campo-prod-db-1', 'running'],
      ['campo-dev-api-1', 'running'],
      ['mssql', 'running'],
      ['mikoshi-manter-ctrle7-php85', 'running']
    ])
    const r = await P.derrubarPreview(pasta, { docker: docker.fn, prazoMs: 3_000 })
    const sobrou = [...docker.itens.keys()].sort()
    ok('remove a avulsa e a da Api cujo nome traz o pid do preview morto, e a cópia guardada que não terminou', !sobrou.includes(`ctrle7-copia-${pidDoPreviewJs}-${TS}`) && !sobrou.includes(`mikoshi-preview-${pidDoPreviewJs}-${TS}`) && !sobrou.includes('ctrle7-copia-preview'), sobrou.join(','))
    ok('NUNCA toca em contêiner alheio (campo-*, mssql, os da manutenção, e a cópia de outro pid)', ['campo-prod-db-1', 'campo-dev-api-1', 'mssql', 'mikoshi-manter-ctrle7-php85', `ctrle7-copia-77777-${TS}`].every((n) => sobrou.includes(n)), sobrou.join(','))
    ok('o docker recebe `rm -f -v` (com os volumes) só dos três', docker.chamadas.filter((c) => c.startsWith('rm ')).length === 3 && docker.chamadas.filter((c) => c.startsWith('rm ')).every((c) => c.startsWith('rm -f -v ')), docker.chamadas.join(' | '))
    ok('relato conferido: 3 removidos, nenhum sobrou, limpo', r.limpo && r.conteineres.removidos.length === 3 && r.conteineres.sobraram.length === 0, JSON.stringify(r.conteineres))
  }
  {
    // A cópia guardada COMPLETA fica no reinício (o próximo preview a reaproveita, 35 s em vez de 5 min) e sai na derrubada final.
    const novo = () => {
      const pasta = pastaNova(`ativ-copia-guardada-${Math.random().toString(36).slice(2, 7)}`)
      mkdirSync(join(pasta, 'preview-cache'), { recursive: true })
      writeFileSync(join(pasta, 'preview-cache', 'copia.json'), JSON.stringify({ container: 'ctrle7-copia-preview', completa: true }), 'utf8')
      return pasta
    }
    const reinicio = dockerFalso([['ctrle7-copia-preview', 'running'], ['mssql', 'running']])
    const rr = await P.derrubarPreview(novo(), { docker: reinicio.fn })
    ok('reinício: a cópia completa só PARA (não é removida), e o relato diz que parou', reinicio.itens.get('ctrle7-copia-preview') === 'exited' && !reinicio.chamadas.some((c) => c.startsWith('rm ')) && rr.conteineres.parados.length === 1 && rr.limpo, JSON.stringify(rr))
    const parada = dockerFalso([['ctrle7-copia-preview', 'exited']])
    await P.derrubarPreview(novo(), { docker: parada.fn })
    ok('reinício com a cópia já parada: nada a fazer no docker além de listar', parada.chamadas.every((c) => c.startsWith('ps ')), parada.chamadas.join(' | '))
    const final = dockerFalso([['ctrle7-copia-preview', 'exited'], ['mssql', 'running']])
    const rf = await P.derrubarPreview(novo(), { docker: final.fn, final: true })
    ok('derrubada final: a cópia guardada sai de vez (rm -f -v), o alheio fica', !final.itens.has('ctrle7-copia-preview') && final.itens.has('mssql') && rf.limpo && rf.conteineres.removidos.includes('ctrle7-copia-preview'), JSON.stringify(rf))
  }
  {
    // (c) o projeto declarou os prefixos: o contêiner de um preview que já morreu (pid inexistente) sai; o de um pid VIVO fica.
    const pasta = pastaNova('ativ-prefixos')
    const vivoFalso = (pid) => pid === 4242
    const docker = dockerFalso([
      [`mikoshi-preview-111111-${TS}`, 'running'], // pid morto: sobra
      [`ctrle7-copia-4242-${TS}`, 'running'], // pid vivo: é de outro preview.js em andamento
      ['ctrle7-copia-preview', 'running'], // sem pid no nome: nunca por prefixo
      [`ctrle7-visual-111111-${TS}`, 'running'] // prefixo que o projeto não declarou
    ])
    const sem = await P.derrubarPreview(pasta, { docker: dockerFalso([[`mikoshi-preview-111111-${TS}`, 'running']]).fn, vivo: vivoFalso })
    ok('sem pista nenhuma (sem pid, sem copia.json, sem prefixo) nem o docker é consultado', sem.limpo && sem.resumo.includes('nada de pé'))
    const r = await P.derrubarPreview(pasta, { docker: docker.fn, prefixos: ['mikoshi-preview-', 'ctrle7-copia-'], vivo: vivoFalso })
    ok('com os prefixos declarados: sai só o de pid que não existe mais', [...docker.itens.keys()].sort().join() === [`ctrle7-copia-4242-${TS}`, 'ctrle7-copia-preview', `ctrle7-visual-111111-${TS}`].sort().join() && r.limpo, [...docker.itens.keys()].join())
  }

  // (d) `conteineres.fixos`: o preview morreu entre o contêiner de nome fixo subir e o `copia.json` incompleto ser gravado.
  console.log('\n(3b) contêiner de nome fixo (`conteineres.fixos`) sem `copia.json` que o descreva')
  {
    const FIXOS = ['ctrle7-copia-preview']
    const comProcesso = async (nome) => {
      const pasta = pastaNova(nome)
      const marcador = `preview-fake-${process.pid}-${nome}`
      const f = subirProcesso({ marcador })
      await esperar(300)
      gravarProcesso(pasta, { pid: f.pid, comando: marcador, pids: [f.pid], fixos: FIXOS })
      return pasta
    }
    const escreverCopia = (pasta, obj) => {
      mkdirSync(join(pasta, 'preview-cache'), { recursive: true })
      writeFileSync(join(pasta, 'preview-cache', 'copia.json'), JSON.stringify(obj), 'utf8')
    }
    // sem copia.json, depois de matar a subida: removido; o parecido que não está em `fixos` e o alheio ficam
    const p1 = await comProcesso('fixo-sem-copia')
    const d1 = dockerFalso([['ctrle7-copia-preview', 'running'], ['ctrle7-copia-previewX', 'running'], ['mssql', 'running']])
    const r1 = await P.derrubarPreview(p1, { docker: d1.fn, prazoMs: 3_000 })
    ok('fixo sem copia.json, depois de matar a subida: REMOVIDO (rm -f -v); `ctrle7-copia-previewX` e o alheio intactos', [...d1.itens.keys()].sort().join() === 'ctrle7-copia-previewX,mssql' && d1.chamadas.includes('rm -f -v ctrle7-copia-preview') && r1.limpo, `${[...d1.itens.keys()]}; ${r1.resumo}`)
    // copia.json apontando para outro contêiner: o fixo não é descrito, sai
    const p2 = await comProcesso('fixo-copia-outra')
    escreverCopia(p2, { container: 'outro-nome', completa: true })
    const d2 = dockerFalso([['ctrle7-copia-preview', 'running']])
    await P.derrubarPreview(p2, { docker: d2.fn, prazoMs: 3_000 })
    ok('copia.json que aponta para OUTRO contêiner: o fixo é removido', !d2.itens.has('ctrle7-copia-preview'))
    // copia.json incompleta apontando para ele: removido
    const p3 = await comProcesso('fixo-incompleta')
    escreverCopia(p3, { container: 'ctrle7-copia-preview', completa: false })
    const d3 = dockerFalso([['ctrle7-copia-preview', 'running']])
    await P.derrubarPreview(p3, { docker: d3.fn, prazoMs: 3_000 })
    ok('copia.json completa:false apontando para ele: removido', !d3.itens.has('ctrle7-copia-preview'))
    // completa apontando para ele: no reinício só para; no final remove
    const p4 = await comProcesso('fixo-completa-reinicio')
    escreverCopia(p4, { container: 'ctrle7-copia-preview', completa: true })
    const d4 = dockerFalso([['ctrle7-copia-preview', 'running']])
    const r4 = await P.derrubarPreview(p4, { docker: d4.fn, prazoMs: 3_000 })
    ok('copia.json completa apontando para ele, no reinício: só PARADO', d4.itens.get('ctrle7-copia-preview') === 'exited' && !d4.chamadas.some((c) => c.startsWith('rm ')) && r4.conteineres.parados.length === 1)
    const p5 = await comProcesso('fixo-final')
    escreverCopia(p5, { container: 'ctrle7-copia-preview', completa: true })
    const d5 = dockerFalso([['ctrle7-copia-preview', 'exited']])
    await P.derrubarPreview(p5, { docker: d5.fn, prazoMs: 3_000, final: true })
    ok('no final: removido mesmo com copia.json completa', !d5.itens.has('ctrle7-copia-preview'))
    const p6 = await comProcesso('fixo-final-sem-copia')
    const d6 = dockerFalso([['ctrle7-copia-preview', 'exited']])
    await P.derrubarPreview(p6, { docker: d6.fn, prazoMs: 3_000, final: true })
    ok('no final, sem copia.json: removido', !d6.itens.has('ctrle7-copia-preview'))
    // sem processo e sem registro desta atividade: NUNCA (só opcoes.fixos, sem escopo)
    const pSem = pastaNova('fixo-sem-escopo')
    const d7 = dockerFalso([['ctrle7-copia-preview', 'running']])
    const r7 = await P.derrubarPreview(pSem, { docker: d7.fn, fixos: FIXOS })
    ok('chamada sem processo e sem registro: o fixo NÃO é tocado (nem o docker é consultado)', d7.itens.has('ctrle7-copia-preview') && d7.chamadas.length === 0 && r7.limpo, d7.chamadas.join('|'))
    // a config valida e o subirPreview grava os fixos no registro do processo
    const projeto = pastaNova('proj-fixos')
    mkdirSync(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
    writeFileSync(join(projeto, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify({ comando: 'x', conteineres: { prefixos: ['ctrle7-copia-'], fixos: ['ctrle7-copia-preview', 'a', '../x', 5] } }), 'utf8')
    ok('conteineres.fixos é validado como os prefixos', JSON.stringify(P.lerConfigPreview(projeto).conteineres) === JSON.stringify({ prefixos: ['ctrle7-copia-'], fixos: ['ctrle7-copia-preview'] }), JSON.stringify(P.lerConfigPreview(projeto).conteineres))
    const pg = pastaNova('fixo-grava')
    const andando = P.subirPreview({ config: { comando: `"${process.execPath}" -e "setInterval(() => {}, 1000)"`, conteineres: { prefixos: ['ctrle7-copia-'], fixos: FIXOS } }, cwd: dir, pastaAtividade: pg, slug: 'a', refs: {}, prazoMs: 1_500, docker: dockerFalso([]).fn })
    let gravado = null
    for (let i = 0; i < 20 && !gravado; i++) {
      await esperar(100)
      if (existsSync(join(pg, 'preview-processo.json'))) gravado = JSON.parse(readFileSync(join(pg, 'preview-processo.json'), 'utf8'))
    }
    ok('o preview-processo.json grava os fixos junto', gravado?.fixos?.[0] === 'ctrle7-copia-preview', JSON.stringify(gravado))
    await andando
  }

  console.log('\n(3c) o nome fixo é da MÁQUINA: derrubar uma atividade não mexe na cópia de outra')
  {
    const NOME = 'ctrle7-copia-preview'
    const FIXOS = [NOME]
    const mae = (nome) => join(dir, `irmas-${nome}`)
    const atividade = (parent, slug, { copia, estado } = {}) => {
      const p = join(parent, slug)
      mkdirSync(p, { recursive: true })
      if (copia) {
        mkdirSync(join(p, 'preview-cache'), { recursive: true })
        writeFileSync(join(p, 'preview-cache', 'copia.json'), JSON.stringify({ container: NOME, ...copia }), 'utf8')
      }
      if (estado) writeFileSync(join(p, 'preview-ativo.json'), JSON.stringify({ url: 'u', entrada: 'u', login: 'preview', subidoEm: 'x', estado }), 'utf8')
      return p
    }
    const comProcesso = async (pasta, extra = {}) => {
      const marcador = `preview-fake-${process.pid}-${Math.random().toString(36).slice(2, 7)}`
      const f = subirProcesso({ marcador })
      await esperar(300)
      gravarProcesso(pasta, { pid: f.pid, comando: marcador, pids: [f.pid], fixos: FIXOS, ...extra })
    }
    const velha = '2026-11-15T10:00:00.000Z'
    const nova = '2026-11-15T11:00:00.000Z'

    // 1. A dona parada, B refez a cópia: A derruba (comum e final) e o contêiner fica intacto, com o aviso e `limpo`.
    for (const final of [false, true]) {
      const m = mae(`caso1-${final}`)
      const a = atividade(m, 'rein-a', { copia: { completa: true, criadaEm: velha }, estado: 'de-pe' })
      atividade(m, 'rein-b', { copia: { completa: true, criadaEm: nova }, estado: 'de-pe' })
      await comProcesso(a)
      const d = dockerFalso([[NOME, 'running']])
      const r = await P.derrubarPreview(a, { docker: d.fn, prazoMs: 3_000, ...(final ? { final: true } : {}) })
      ok(`1. a dona parada, B refez a cópia, A derruba (${final ? 'final' : 'comum'}): o contêiner fica intacto`, d.itens.get(NOME) === 'running' && !d.chamadas.some((c) => /^(rm|stop) /.test(c)), d.chamadas.join('|'))
      ok(`1. ...o relato avisa "compartilhada com rein-b: não removida" e o limpo segue verdadeiro`, r.limpo && r.resumo.includes('compartilhada com rein-b: não removida'), r.resumo)
    }
    // a MAIS NOVA derruba: no reinício só para, no final remove
    {
      const m = mae('caso1-nova')
      atividade(m, 'rein-a', { copia: { completa: true, criadaEm: velha }, estado: 'de-pe' })
      const b = atividade(m, 'rein-b', { copia: { completa: true, criadaEm: nova }, estado: 'de-pe' })
      await comProcesso(b)
      const d = dockerFalso([[NOME, 'running']])
      await P.derrubarPreview(b, { docker: d.fn, prazoMs: 3_000, final: true })
      ok('1. a mais NOVA derruba no final e o contêiner é removido', !d.itens.has(NOME))
    }
    // outra atividade montando: nem a dona mexe
    {
      const m = mae('montando')
      const a = atividade(m, 'rein-a', { copia: { completa: true, criadaEm: nova }, estado: 'de-pe' })
      atividade(m, 'rein-b', { estado: 'subindo' })
      await comProcesso(a)
      const d = dockerFalso([[NOME, 'running']])
      const r = await P.derrubarPreview(a, { docker: d.fn, prazoMs: 3_000, final: true })
      ok('outra atividade "subindo" (pode ter acabado de recriar o contêiner): a derrubada desta não toca, e avisa', d.itens.get(NOME) === 'running' && r.limpo && /compartilhada com rein-b/.test(r.resumo), r.resumo)
    }
    // 2. A dona de pé, B avulsa sem copia.json derruba com fixos: o contêiner fica intacto (B já estava de pé, usava cópia avulsa).
    {
      const m = mae('caso2')
      atividade(m, 'rein-a', { copia: { completa: true, criadaEm: velha }, estado: 'de-pe' })
      const b = atividade(m, 'rein-b', { estado: 'de-pe' })
      writeFileSync(join(b, 'preview.json'), JSON.stringify({ pid: 999999, base: '/x/', url: 'u', rotas: [], refs: {}, subiuEm: 'x', ttlMin: 1, log: '' }), 'utf8')
      await comProcesso(b)
      const d = dockerFalso([[NOME, 'running']])
      const r = await P.derrubarPreview(b, { docker: d.fn, prazoMs: 3_000, final: true })
      ok('2. A dona de pé, B avulsa (já pronta, sem copia.json) derruba com fixos: o contêiner fica intacto', d.itens.get(NOME) === 'running' && r.limpo && /nome fixo/.test(r.resumo), r.resumo)
      // mesmo B ainda subindo: A está de pé / tem copia.json para o nome, então não é B quem remove
      const m2 = mae('caso2b')
      atividade(m2, 'rein-a', { copia: { completa: true, criadaEm: velha }, estado: 'de-pe' })
      const b2 = atividade(m2, 'rein-b')
      await comProcesso(b2)
      const d2 = dockerFalso([[NOME, 'running']])
      const r2 = await P.derrubarPreview(b2, { docker: d2.fn, prazoMs: 3_000 })
      ok('2. ...e B ainda subindo, sem copia.json, com A de pé: também intacto', d2.itens.get(NOME) === 'running' && r2.limpo && /nome fixo/.test(r2.resumo), r2.resumo)
    }
    // 3. Sozinha, morre na janela entre o contêiner subir e o marcarIncompleta: removido (preview.json ausente = ainda subindo).
    {
      const m = mae('caso3')
      const a = atividade(m, 'rein-a')
      await comProcesso(a)
      const d = dockerFalso([[NOME, 'running'], ['mssql', 'running']])
      const r = await P.derrubarPreview(a, { docker: d.fn, prazoMs: 3_000 })
      ok('3. atividade sozinha morre na janela (sem copia.json, ainda subindo): o contêiner de nome fixo é removido', !d.itens.has(NOME) && d.itens.has('mssql') && r.limpo, r.resumo)
      // irmãs sem ambiente nem cópia (encerradas) não impedem
      const m2 = mae('caso3b')
      atividade(m2, 'rein-velha', { estado: 'encerrado' })
      const a2 = atividade(m2, 'rein-a')
      await comProcesso(a2)
      const d2 = dockerFalso([[NOME, 'running']])
      await P.derrubarPreview(a2, { docker: d2.fn, prazoMs: 3_000 })
      ok('3. ...irmã encerrada e sem cópia não conta: removido', !d2.itens.has(NOME))
    }
    // atividade sozinha com copia.json: tudo como antes
    {
      const m = mae('sozinha')
      const a = atividade(m, 'rein-a', { copia: { completa: true, criadaEm: nova }, estado: 'de-pe' })
      await comProcesso(a)
      const d = dockerFalso([[NOME, 'running']])
      await P.derrubarPreview(a, { docker: d.fn, prazoMs: 3_000 })
      ok('sozinha, completa, no reinício: só para', d.itens.get(NOME) === 'exited' && !d.chamadas.some((c) => c.startsWith('rm ')))
      const a2 = atividade(mae('sozinha2'), 'rein-a', { copia: { completa: true, criadaEm: nova }, estado: 'de-pe' })
      await comProcesso(a2)
      const d2 = dockerFalso([[NOME, 'exited']])
      await P.derrubarPreview(a2, { docker: d2.fn, prazoMs: 3_000, final: true })
      ok('sozinha, no final: removida', !d2.itens.has(NOME))
    }
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  console.log('\n(4) o relato diz a verdade')
  {
    const novo = (nome) => {
      const pasta = pastaNova(nome)
      mkdirSync(join(pasta, 'preview-cache'), { recursive: true })
      writeFileSync(join(pasta, 'preview-cache', 'copia.json'), JSON.stringify({ container: 'ctrle7-copia-preview', completa: false }), 'utf8')
      return pasta
    }
    const teimoso = dockerFalso([['ctrle7-copia-preview', 'running']], { rmNaoRemove: ['ctrle7-copia-preview'] })
    const r1 = await P.derrubarPreview(novo('ativ-sobra'), { docker: teimoso.fn })
    ok('o docker diz que removeu mas o contêiner continua na lista: SOBROU, não "limpo", e o resumo diz o que', !r1.limpo && r1.conteineres.sobraram.includes('ctrle7-copia-preview') && /NÃO foi derrubado por inteiro/.test(r1.resumo) && r1.resumo.includes('ctrle7-copia-preview'), r1.resumo)
    const negado = dockerFalso([['ctrle7-copia-preview', 'running']], { falhaRm: ['ctrle7-copia-preview'] })
    const r2 = await P.derrubarPreview(novo('ativ-negado'), { docker: negado.fn })
    ok('o rm que falha vira aviso com o motivo, e o contêiner conta como sobra', !r2.limpo && r2.avisos.some((a) => a.includes('permission denied')) && r2.conteineres.sobraram.includes('ctrle7-copia-preview'), r2.resumo)
    const mudo = dockerFalso([], { listaFalha: 'Cannot connect to the Docker daemon' })
    const r3 = await P.derrubarPreview(novo('ativ-docker-mudo'), { docker: mudo.fn })
    ok('docker que não responde: não dá para conferir, então NÃO é "limpo"', !r3.limpo && r3.avisos.some((a) => a.includes('Cannot connect')), r3.resumo)
    const semDocker = dockerFalso([], { ausente: true })
    const r4 = await P.derrubarPreview(novo('ativ-sem-docker'), { docker: semDocker.fn })
    ok('máquina sem docker (projeto que não usa): nada a conferir, segue "limpo"', r4.limpo, r4.resumo)
    // com a sobra de processo o registro do pid FICA, para a próxima tentativa saber quem matar
    const pasta = pastaNova('ativ-registro-fica')
    const f = subirProcesso({ marcador: `preview-fake-${process.pid}-d` })
    await esperar(300)
    gravarProcesso(pasta, { pid: f.pid, comando: `preview-fake-${process.pid}-d`, pids: [f.pid] })
    const r5 = await P.derrubarPreview(pasta, { docker: dockerFalso([]).fn, prazoMs: 2_000 })
    ok('(controle) com tudo certo o registro do processo some', r5.limpo && !existsSync(join(pasta, 'preview-processo.json')))
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  console.log('\n(5) `subirPreview` de verdade: o pid vai ao disco na hora do spawn, e o teto estourado derruba e diz o teto')
  {
    const pasta = pastaNova('ativ-subir-teto')
    const docker = dockerFalso([])
    const config = { comando: `"${process.execPath}" -e "setInterval(() => {}, 1000)"`, conteineres: { prefixos: ['mikoshi-preview-'] } }
    const andando = P.subirPreview({ config, cwd: dir, pastaAtividade: pasta, slug: 'ativ', refs: {}, prazoMs: 2_500, rotuloDoTeto: 'primeira subida da atividade, com o banco', docker: docker.fn })
    let gravado = null
    for (let i = 0; i < 20 && !gravado; i++) {
      await esperar(100)
      if (existsSync(join(pasta, 'preview-processo.json'))) gravado = JSON.parse(readFileSync(join(pasta, 'preview-processo.json'), 'utf8'))
    }
    ok('o `preview-processo.json` existe ENQUANTO sobe (sem `preview.json`), com o pid, o comando e os prefixos', !!gravado && Number.isInteger(gravado.pid) && gravado.comando === config.comando && gravado.prefixos?.[0] === 'mikoshi-preview-' && vivo(gravado.pid) && !existsSync(join(pasta, 'preview.json')), JSON.stringify(gravado))
    const r = await andando
    await esperar(200)
    ok('estourou o teto: não ficou pronto, o motivo cita o teto e de onde ele veio', !r.ok && /não ficou pronto em/.test(r.motivo) && /teto da primeira subida da atividade, com o banco/.test(r.motivo), JSON.stringify(r))
    ok('...o processo morreu e o registro do pid saiu (nada sobrou)', gravado && !vivo(gravado.pid) && !existsSync(join(pasta, 'preview-processo.json')))
    const log = readFileSync(join(pasta, 'preview.log'), 'utf8')
    ok('o log diz o teto usado e o que a derrubada conferiu', /teto da subida: 0 min \(primeira subida da atividade, com o banco\)/.test(log) && /derrubado e conferido/.test(log), log)
  }
  {
    // O comando que morre no meio da subida (o script sem limpeza): a conferência de contêiner roda também aqui.
    const pasta = pastaNova('ativ-subir-morre')
    const docker = dockerFalso([[`mikoshi-preview-111111-${TS}`, 'running'], ['campo-prod-db-1', 'running']])
    const config = { comando: `"${process.execPath}" -e "process.exit(3)"`, conteineres: { prefixos: ['mikoshi-preview-'] } }
    const r = await P.subirPreview({ config, cwd: dir, pastaAtividade: pasta, slug: 'ativ', refs: {}, prazoMs: 5_000, docker: docker.fn })
    ok('comando que sai antes de ficar pronto: o motivo diz o código', !r.ok && /o comando saiu \(código 3\)/.test(r.motivo), JSON.stringify(r))
    ok('...e o contêiner que o script deixou (pid morto, prefixo declarado) foi removido; o alheio ficou', !docker.itens.has(`mikoshi-preview-111111-${TS}`) && docker.itens.has('campo-prod-db-1'), [...docker.itens.keys()].join())
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  console.log('\n(6) o teto: 12 min na primeira subida, 6 no reinício')
  {
    const pasta = pastaNova('ativ-teto')
    const capturas = []
    const subirFalso = async (a) => {
      capturas.push({ prazoMs: a.prazoMs, rotulo: a.rotuloDoTeto })
      return { ok: false, motivo: 'falso' }
    }
    const base = { config: { comando: 'x' }, cwd: dir, pastaAtividade: pasta, slug: 's', repos: [{ nome: 'web', pasta: '/x/web' }], fotografar: () => ({ ok: true, sha: 'aaa', limpa: true, arquivos: 0 }), subir: subirFalso, prepararCache: () => ({ dir: join(pasta, 'preview-cache'), buildCompartilhado: true }) }
    await P.subirPreviewDaArvore({ ...base, primeiraSubida: true })
    await P.subirPreviewDaArvore({ ...base, primeiraSubida: false })
    await P.subirPreviewDaArvore({ ...base })
    await P.subirPreviewDaArvore({ ...base, primeiraSubida: true, prazoMs: 1_000 })
    ok('primeira subida: 12 min, rotulada', capturas[0].prazoMs === 12 * 60_000 && /primeira subida/.test(capturas[0].rotulo) && P.PRAZO_PRIMEIRA_SUBIDA_MS === 12 * 60_000, JSON.stringify(capturas[0]))
    ok('reinício (e o padrão sem o aviso): 6 min', capturas[1].prazoMs === 6 * 60_000 && capturas[2].prazoMs === 6 * 60_000 && capturas[1].rotulo === 'reinício' && P.PRAZO_PREVIEW_DA_ARVORE_MS === 6 * 60_000, JSON.stringify(capturas))
    ok('o prazo explícito de quem chama continua mandando', capturas[3].prazoMs === 1_000)
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  console.log('\n(7) o controlador: `fechar` derruba o que está subindo, devolve o relato e leva o `jaFicouDePe` embora')
  {
    // O caso da rodada 5: estado "subindo", a ponte que lançou morreu, o `fechar` vem de outro processo — com a derrubada de verdade.
    const pasta = pastaNova('ativ-fechar-subindo')
    writeFileSync(join(pasta, 'preview-ativo.json'), JSON.stringify({ url: 'u', entrada: 'u', login: 'preview', subidoEm: 'x', estado: 'subindo', dono: 999999, jaFicouDePe: true }), 'utf8')
    const marcador = `preview-fake-${process.pid}-e`
    const f = subirProcesso({ marcador })
    await esperar(300)
    gravarProcesso(pasta, { pid: f.pid, comando: marcador, pids: [f.pid, 3790564] })
    mkdirSync(join(pasta, 'preview-cache'), { recursive: true })
    writeFileSync(join(pasta, 'preview-cache', 'copia.json'), JSON.stringify({ container: 'ctrle7-copia-preview', completa: false }), 'utf8')
    const docker = dockerFalso([[`ctrle7-copia-3790564-${TS}`, 'running'], ['ctrle7-copia-preview', 'running'], ['mssql', 'running']])
    const finais = []
    const amb = M.criarAmbienteDaAtividade({ subir: async () => ({ ok: false, motivo: 'x' }), derrubar: (p, o) => (finais.push(!!o?.final), P.derrubarPreview(p, { docker: docker.fn, prazoMs: 3_000, ...(o?.final ? { final: true } : {}) })) })
    const relato = await amb.fechar(pasta)
    await esperar(200)
    const e = JSON.parse(readFileSync(join(pasta, 'preview-ativo.json'), 'utf8'))
    ok('o fechamento mata o preview que só existia no disco e confere: limpo', !vivo(f.pid) && relato.limpo && /derrubado e conferido/.test(relato.resumo), JSON.stringify(relato))
    ok('as duas cópias do banco saem (a avulsa pelo pid, a guardada pelo copia.json); o mssql fica', [...docker.itens.keys()].join() === 'mssql', [...docker.itens.keys()].join())
    ok('estado "encerrado" e o jaFicouDePe sai (a cópia do banco foi junto: a próxima subida é de novo a primeira)', e.estado === 'encerrado' && e.jaFicouDePe === undefined && finais.at(-1) === true, JSON.stringify(e))
  }
  {
    // O relato que não é limpo chega a quem fecha (o `fechar` da régua o imprime).
    const pasta = pastaNova('ativ-fechar-sobra')
    writeFileSync(join(pasta, 'preview-ativo.json'), JSON.stringify({ url: 'u', entrada: 'u', login: 'preview', subidoEm: 'x', estado: 'de-pe' }), 'utf8')
    mkdirSync(join(pasta, 'preview-cache'), { recursive: true })
    writeFileSync(join(pasta, 'preview-cache', 'copia.json'), JSON.stringify({ container: 'ctrle7-copia-preview', completa: true }), 'utf8')
    const docker = dockerFalso([['ctrle7-copia-preview', 'running']], { rmNaoRemove: ['ctrle7-copia-preview'] })
    const amb = M.criarAmbienteDaAtividade({ subir: async () => ({ ok: false, motivo: 'x' }), derrubar: (p, o) => P.derrubarPreview(p, { docker: docker.fn, ...(o?.final ? { final: true } : {}) }) })
    const relato = await amb.fechar(pasta)
    ok('o fechamento devolve "não limpo" com o que sobrou, e não diz "derrubado"', relato.limpo === false && /NÃO foi derrubado por inteiro/.test(relato.resumo) && relato.resumo.includes('ctrle7-copia-preview'), JSON.stringify(relato))
    const quebrado = M.criarAmbienteDaAtividade({ subir: async () => ({ ok: false, motivo: 'x' }), derrubar: async () => { throw new Error('boom') } })
    const r2 = await quebrado.fechar(pastaNova('ativ-fechar-lanca'))
    ok('derrubada que lança: o fechamento não lança e diz que NÃO derrubou', r2.limpo === false && /NÃO foi derrubado/.test(r2.resumo) && r2.resumo.includes('boom'), JSON.stringify(r2))
  }
  {
    // `jaFicouDePe` nasce quando o ambiente fica de pé e é o que separa a primeira subida do reinício.
    const pasta = pastaNova('ativ-ja-ficou')
    ok('sem registro: nunca ficou de pé', M.ambienteJaFicouDePe(null) === false && M.ambienteJaFicouDePe({ estado: 'subindo' }) === false && M.ambienteJaFicouDePe({ estado: 'caiu' }) === false)
    ok('o registro de antes do campo, "de-pe", conta como já esteve de pé', M.ambienteJaFicouDePe({ estado: 'de-pe' }) === true && M.ambienteJaFicouDePe({ estado: 'caiu', jaFicouDePe: true }) === true)
    const preview = { pid: process.pid, base: '/preview/ativ/', url: 'http://127.0.0.1:47840/preview/ativ/entrar', rotas: [], refs: { web: 'aaa' }, subiuEm: 'x', ttlMin: 60, log: '' }
    const amb = M.criarAmbienteDaAtividade({ subir: async () => ({ ok: true, preview, origens: [], reiniciado: false }), derrubar: async () => ({ limpo: true, resumo: 'ok' }) })
    await amb.subirAgora({ pasta, slug: 'ativ' })
    const e = JSON.parse(readFileSync(join(pasta, 'preview-ativo.json'), 'utf8'))
    ok('ficou de pé: o registro grava jaFicouDePe e ele sobrevive a "caiu"', e.jaFicouDePe === true)
    const amb2 = M.criarAmbienteDaAtividade({ subir: async () => ({ ok: false, motivo: 'caiu depois' }), derrubar: async () => ({ limpo: true, resumo: 'ok' }) })
    await amb2.subirAgora({ pasta, slug: 'ativ' })
    const e2 = JSON.parse(readFileSync(join(pasta, 'preview-ativo.json'), 'utf8'))
    ok('...cai depois de ter ficado de pé: segue "já esteve de pé" (o reinício tem a cópia, é rápido)', e2.estado === 'caiu' && M.ambienteJaFicouDePe(e2) === true)
  }
} finally {
  for (const f of filhos) {
    try {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(f.pid), '/T', '/F'], { stdio: 'ignore' })
      else process.kill(-f.pid, 'SIGKILL')
    } catch {
      /* já tinha saído */
    }
  }
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {
    /* o limpar-dist-teste leva o resto */
  }
}

console.log(falhas ? `\n${falhas} de ${total} falharam` : `\ntudo certo (${total} casos)`)
process.exit(falhas ? 1 : 0)
