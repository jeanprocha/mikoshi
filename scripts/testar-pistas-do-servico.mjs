#!/usr/bin/env node
/**
 * TESTE SECO das DUAS PISTAS no serviço de atividades e na ponte (contrato das pistas, itens 1 a 7): num projeto com executor, a VPS
 * guarda em `~/atividades` também o ESPELHO das atividades que rodam nas instâncias (mesmo apelido, `atividade.json` ativo). A ponte
 * da pista `vps` (`soPistaVps`) só pode enxergar e só pode criar atividade da pista `vps`; todo o resto da pasta é de outra máquina.
 *
 * O cenário: três atividades do MESMO apelido, ordenadas para que as de instância venham ANTES da `vps` (a varredura devolve a
 * primeira não fechada):
 *   B  `recebida`, sem pista (a casca de uma atividade de instância)
 *   C  `executando`, sem pista (uma atividade de instância em andamento)
 *   A  `recebida`, pista `vps` (a que esta ponte deve adotar)
 *
 * Ligada a opção: `obterAtiva` devolve A, `iniciar` adota A e não toca B nem C (byte a byte), `assumir` de uma registrada funciona com
 * C viva e grava `pista: 'vps'`, e nenhuma função da ponte (`atividadeViva`, `fecharRecebidaAoAssumir`) enxerga ou fecha B.
 * Desligada (todo projeto sem executor e toda ponte dentro de uma instância): o resultado é o de antes.
 *
 * Seco: sem modelo, sem SSH. Rode com `npm run test:pistas-do-servico`.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'pistas-do-servico-'))
const saida = join(dir, 'atividades.mjs')
buildSync({ entryPoints: ['src/main/atividades.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: saida, logLevel: 'error' })
const { AtividadeService } = await import(pathToFileURL(saida).href)
const ponte = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
const raizTmp = mkdtempSync(join(tmpdir(), 'pistas-do-servico-'))

let falhas = 0
let total = 0
function ok(condicao, descricao, detalhe = '') {
  total++
  if (condicao) console.log(`  OK   - ${descricao}`)
  else {
    falhas++
    console.log(`  FALHOU - ${descricao}${detalhe ? `\n         ${String(detalhe).replace(/\n/g, '\n         ')}` : ''}`)
  }
}

const APELIDO = 'rein'
const B = `${APELIDO}-2026-12-01-b`
const C = `${APELIDO}-2026-12-02-c`
const A = `${APELIDO}-2026-12-03-a`
const R = `${APELIDO}-2026-12-04-r`

/** O resto (slug, título, objetivo) o `mundo` completa com o slug da pasta. */
function base(estado, extra = {}) {
  return { apelido: APELIDO, estado, fases: [], criadaEm: '2026-12-18T10:00:00.000Z', custoFasesUsd: 0, ...extra }
}

/** Um HOME de mentira com as atividades dadas (`[slug, objeto]`) e a ficha de projetos (com ou sem executor). */
function mundo(atividades, { executor = 'notebook' } = {}) {
  const home = mkdtempSync(join(raizTmp, 'home-'))
  const pastaProjeto = join(raizTmp, `projeto-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(join(pastaProjeto, '.IA'), { recursive: true })
  mkdirSync(join(home, 'mikoshi-web'), { recursive: true })
  writeFileSync(join(home, 'mikoshi-web', 'projetos.json'), JSON.stringify([{ apelido: APELIDO, pasta: pastaProjeto, ...(executor ? { executor } : {}) }]))
  for (const [slug, a] of atividades) {
    const pasta = join(home, 'atividades', slug)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ slug, titulo: `Atividade ${slug}`, objetivo: `Objetivo de ${slug}`, ...a, pasta }, null, 2))
    writeFileSync(join(pasta, 'SPEC.md'), `# ${slug}\n`)
  }
  const servico = (soPistaVps) => new AtividadeService({ home, projeto: { apelido: APELIDO, pasta: pastaProjeto }, aoMudar: () => {}, ...(soPistaVps ? { soPistaVps: true } : {}) })
  return { home, pastaProjeto, servico }
}
/** Todos os arquivos da pasta da atividade, para comparar byte a byte antes e depois. */
function retrato(home, slug) {
  const pasta = join(home, 'atividades', slug)
  const r = {}
  for (const nome of readdirSync(pasta).sort()) r[nome] = readFileSync(join(pasta, nome), 'utf8')
  return JSON.stringify(r)
}
const lerA = (home, slug) => JSON.parse(readFileSync(join(home, 'atividades', slug, 'atividade.json'), 'utf8'))
const cenario = () => [
  [B, base('recebida')],
  [C, base('executando', { agente: true })],
  [A, base('recebida', { pista: 'vps' })]
]

console.log('\n[1] opção LIGADA: só a pista vps existe para o serviço')
{
  const m = mundo(cenario())
  const svc = m.servico(true)
  ok(svc.obterAtiva()?.slug === A, 'obterAtiva devolve A (B e C, que vêm antes, são de instância)', svc.obterAtiva()?.slug)
  const antesB = retrato(m.home, B)
  const antesC = retrato(m.home, C)
  const r = svc.iniciar('Titulo da vps', 'Objetivo redigido pela Arquiteta')
  ok(r.ok && r.atividade?.slug === A, 'iniciar adota a recebida A (não recusa por B ou C)', r.mensagem)
  ok(lerA(m.home, A).pista === 'vps' && lerA(m.home, A).estado === 'spec', 'A fica em spec com pista "vps" gravada')
  ok(retrato(m.home, B) === antesB, 'B não foi tocada (byte a byte)')
  ok(retrato(m.home, C) === antesC, 'C não foi tocada (byte a byte)')
  ok(svc.obterAtiva()?.slug === A && svc.obterAtiva()?.estado === 'spec', 'depois de adotar, a ativa segue sendo A')
}

console.log('\n[2] opção LIGADA: abrir atividade nova com B e C vivas (sem recebida vps)')
{
  const m = mundo([[B, base('recebida')], [C, base('executando', { agente: true })]])
  const svc = m.servico(true)
  ok(svc.obterAtiva() === null, 'sem atividade da pista vps, obterAtiva é null')
  const antesB = retrato(m.home, B)
  const antesC = retrato(m.home, C)
  const r = svc.iniciar('Nova na vps', 'Objetivo')
  ok(r.ok && r.atividade && r.atividade.slug !== B && r.atividade.slug !== C, 'iniciar cria uma atividade nova (não adota B nem recusa por C)', r.mensagem)
  ok(r.atividade && lerA(m.home, r.atividade.slug).pista === 'vps', 'a nova nasce com pista "vps"')
  ok(retrato(m.home, B) === antesB && retrato(m.home, C) === antesC, 'B e C intactas')
}

console.log('\n[3] opção LIGADA: assumir uma registrada com C viva')
{
  const m = mundo([[B, base('recebida')], [C, base('executando', { agente: true })], [R, base('registrada')]])
  const svc = m.servico(true)
  ok(svc.listarRegistradas().some((x) => x.slug === R), 'a registrada continua visível (registrada não tem pista)')
  const antesB = retrato(m.home, B)
  const antesC = retrato(m.home, C)
  const r = svc.assumir(R)
  ok(r.ok, 'assumir funciona com C viva', r.mensagem)
  ok(lerA(m.home, R).estado === 'spec' && lerA(m.home, R).pista === 'vps', 'a assumida fica em spec com pista "vps"')
  ok(retrato(m.home, B) === antesB && retrato(m.home, C) === antesC, 'B e C intactas (a recebida B não foi fechada como "casca")')
}

console.log('\n[4] opção LIGADA: assumir com uma recebida vps (A) fecha só A, nunca B')
{
  const m = mundo([[B, base('recebida')], [A, base('recebida', { pista: 'vps' })], [R, base('registrada')]])
  const svc = m.servico(true)
  const antesB = retrato(m.home, B)
  const r = svc.assumir(R)
  ok(r.ok && lerA(m.home, R).pista === 'vps', 'assumir fecha a casca A e assume R', r.mensagem)
  ok(retrato(m.home, B) === antesB, 'B intacta')
}

console.log('\n[5] opção LIGADA: registrada NOVA não ganha pista')
{
  const m = mundo([[C, base('executando', { agente: true })], [A, base('recebida', { pista: 'vps' })]])
  const svc = m.servico(true)
  svc.iniciar('Titulo', 'Objetivo')
  const r = svc.registrarSubAtividade('Achado', 'Objetivo do achado', 'motivo')
  ok(r.ok && r.slug && lerA(m.home, r.slug).estado === 'registrada' && lerA(m.home, r.slug).pista === undefined, 'a registrada nasce sem pista', r.mensagem)
}

console.log('\n[6] opção DESLIGADA: o comportamento de antes')
{
  const m = mundo(cenario())
  const svc = m.servico(false)
  ok(svc.obterAtiva()?.slug === B, 'obterAtiva devolve a primeira não fechada (B)', svc.obterAtiva()?.slug)
  const r = svc.iniciar('Titulo', 'Objetivo')
  ok(r.ok && r.atividade?.slug === B, 'iniciar adota B (a primeira recebida), como sempre', r.mensagem)
  ok(lerA(m.home, B).pista === undefined, 'e não grava pista')
  const m2 = mundo([[C, base('executando', { agente: true })], [R, base('registrada')]])
  const r2 = m2.servico(false).assumir(R)
  ok(!r2.ok && /já existe uma atividade ativa/.test(r2.mensagem), 'assumir com C viva recusa, como sempre', r2.mensagem)
  const m3 = mundo([[R, base('registrada')]])
  const r3 = m3.servico(false).assumir(R)
  ok(r3.ok && lerA(m3.home, R).pista === undefined, 'assumir sem outra viva funciona e não grava pista')
}

console.log('\n[7] a ponte (ponte-arquiteta.mjs): atividadeViva, fecharRecebidaAoAssumir, ehPontePistaVps')
{
  delete process.env.MIKOSHI_EXECUTOR
  const m = mundo(cenario())
  ok(ponte.ehPontePistaVps(m.home, APELIDO) === true, 'projeto com executor, fora da instância: é a ponte da pista vps')
  ok(ponte.atividadeViva(m.home, APELIDO)?.slug === A, 'atividadeViva devolve A')
  const antesB = retrato(m.home, B)
  const antesC = retrato(m.home, C)
  ok(ponte.fecharRecebidaAoAssumir(m.home, APELIDO, R) === true, 'fecharRecebidaAoAssumir fecha A (a casca da pista vps)')
  ok(existsSync(join(m.home, 'backlog', A)) && !existsSync(join(m.home, 'atividades', A)), 'A foi para o backlog')
  ok(retrato(m.home, B) === antesB && retrato(m.home, C) === antesC, 'B e C intactas (byte a byte)')

  const soB = mundo([[B, base('recebida')], [C, base('executando', { agente: true })]])
  ok(ponte.atividadeViva(soB.home, APELIDO) === null, 'só com atividades de instância, atividadeViva é null')
  const anteB = retrato(soB.home, B)
  ok(ponte.fecharRecebidaAoAssumir(soB.home, APELIDO, R) === false && retrato(soB.home, B) === anteB, 'e fecharRecebidaAoAssumir nada fecha')

  const semExec = mundo(cenario(), { executor: null })
  ok(ponte.ehPontePistaVps(semExec.home, APELIDO) === false, 'projeto sem executor: não é pista vps')
  ok(ponte.atividadeViva(semExec.home, APELIDO)?.slug === B, 'sem executor, atividadeViva devolve B, como sempre')

  process.env.MIKOSHI_EXECUTOR = 'notebook'
  ok(ponte.ehPontePistaVps(m.home, APELIDO) === false, 'dentro da instância (MIKOSHI_EXECUTOR): não é pista vps')
  ok(ponte.atividadeViva(m.home, APELIDO)?.slug === B, 'dentro da instância, atividadeViva não filtra')
  delete process.env.MIKOSHI_EXECUTOR
}

console.log(`\n${total - falhas}/${total} conferências ok${falhas ? `, ${falhas} FALHARAM` : ''}`)
process.exit(falhas ? 1 : 0)
