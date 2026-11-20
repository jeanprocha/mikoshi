#!/usr/bin/env node
/**
 * TESTE SECO dos comandos de barra do campo de digitar (G.20 §4,
 * docs/G20-AJUSTES-DE-INTERFACE.md §4) — `src/main/comandosDeBarra.ts`,
 * `interpretarComando`. Pura, sem Electron nem SSH: só a interpretação do
 * texto contra o `ctx` que `index.ts` monta (`ctxComandos()`).
 *
 * O que prova, em ordem:
 *  1. Texto que não começa com `/` devolve `null` (não é comando).
 *  2. `/xyz` (comando desconhecido) devolve `{ tipo: 'desconhecido', nome: 'xyz' }`.
 *  3. `/` sozinho (sem nome nenhum) também é `desconhecido`, com `nome: ''`.
 *  4. `/arquiteta` é reconhecido case-insensitive (`/Arquiteta`, `/ARQUITETA`).
 *  5. Apelido explícito (primeira palavra bate com um projeto registrado):
 *     vira `apelido`, o resto vira `pergunta`.
 *  6. Apelido explícito em outra caixa (`DKT`) ainda casa (case-insensitive
 *     contra `ctx.apelidos`, que são sempre slugs minúsculos).
 *  7. Primeira palavra que NÃO é um projeto registrado: fica na pergunta
 *     inteira, e a inferência decide o apelido.
 *  8. Inferência, na ordem do §4: apelido do foco (quando ele é um projeto)
 *     vence atividade viva única, que vence projeto remoto único.
 *  9. Foco presente mas não é um projeto registrado (categoria qualquer):
 *     pula para o próximo critério.
 *  10. Duas atividades vivas (ambíguo): pula para projeto remoto único.
 *  11. Sem nenhum jeito de inferir (G.20 §7): `apelido: null` — modo geral —,
 *      pergunta preservada, sem `motivoSemProjeto` (o campo não existe mais).
 *  12. Pergunta vazia com apelido resolvido: `perguntaVazia: true`.
 *  13. `/arquiteta` sozinho, sem projeto pra inferir: `apelido: null` E
 *      `perguntaVazia` juntos (G.20 §7 — modo geral com pergunta vazia).
 *  14. Pergunta com espaço/quebra de linha extra nas pontas: só as pontas são
 *      cortadas, o meio (inclusive quebras de linha) fica intacto.
 *
 * G.21 §1.1 (docs/G21-EXEC-SPEC-E-PLAN.md §1.1) — `/exec-spec`/`/exec-plan`:
 *  15. Apelido explícito na primeira linha: `documentoInline` é só o que vem
 *      DEPOIS da primeira linha (quebra de linha, não espaço, é a fronteira).
 *  16. Sem apelido explícito: a MESMA inferência de `/arquiteta` decide.
 *  17. Sem como inferir: `apelido: null` E `motivoSemProjeto` (ao contrário
 *      de `/arquiteta`, que não tem mais esse campo — G.20 §7).
 *  18. `/exec-plan` reconhecido, case-insensitive, com `documentoInline` vazio
 *      (só o comando, sem nada colado abaixo — o anexo resolve, em `index.ts`).
 *  19. Documento colado com várias linhas: `documentoInline` preserva as
 *      quebras de linha internas, só as pontas são cortadas.
 *
 * Rode com `npm run test:comandos-de-barra`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'comandos-de-barra-'))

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

const { interpretarComando, separarComandoExec } = await import(
  pathToFileURL(bundlar('src/main/comandosDeBarra.ts', 'comandos-de-barra')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

/** Um `ctx` vazio por padrão — cada caso sobrescreve só o que importa. */
function ctx(extra = {}) {
  return {
    apelidos: [],
    apelidoDoFoco: null,
    apelidosComAtividadeViva: [],
    apelidosRemotos: [],
    ...extra
  }
}

console.log('\n1. não começa com "/" → null')
{
  ok(interpretarComando('oi, tudo bem?', ctx()) === null, 'texto comum devolve null')
  ok(interpretarComando('', ctx()) === null, 'string vazia devolve null')
}

console.log('\n2. comando desconhecido')
{
  const r = interpretarComando('/xyz alguma coisa', ctx())
  ok(r?.tipo === 'desconhecido', 'tipo é "desconhecido"')
  ok(r?.nome === 'xyz', `nome é "xyz", veio "${r?.nome}"`)
}

console.log('\n3. "/" sozinho → desconhecido, nome vazio')
{
  const r = interpretarComando('/', ctx())
  ok(r?.tipo === 'desconhecido', 'tipo é "desconhecido"')
  ok(r?.nome === '', `nome é "" , veio "${r?.nome}"`)
}

console.log('\n4. /arquiteta case-insensitive')
{
  for (const texto of ['/arquiteta dkt oi', '/Arquiteta dkt oi', '/ARQUITETA dkt oi']) {
    const r = interpretarComando(texto, ctx({ apelidos: ['dkt'] }))
    ok(r?.tipo === 'arquiteta' && r.apelido === 'dkt', `"${texto}" reconhece o comando (apelido dkt)`)
  }
}

console.log('\n5. apelido explícito — primeira palavra bate com um projeto registrado')
{
  const r = interpretarComando('/arquiteta dkt revise o commit de ontem', ctx({ apelidos: ['dkt', 'outro'] }))
  ok(r?.tipo === 'arquiteta', 'tipo arquiteta')
  ok(r?.apelido === 'dkt', `apelido "dkt", veio "${r?.apelido}"`)
  ok(r?.pergunta === 'revise o commit de ontem', `pergunta sem o apelido, veio "${r?.pergunta}"`)
}

console.log('\n6. apelido explícito em outra caixa ainda casa (ctx.apelidos é sempre minúsculo)')
{
  const r = interpretarComando('/arquiteta DKT como está a fila?', ctx({ apelidos: ['dkt'] }))
  ok(r?.apelido === 'dkt', `"DKT" digitado resolve para o slug "dkt", veio "${r?.apelido}"`)
  ok(r?.pergunta === 'como está a fila?', `pergunta preservada, veio "${r?.pergunta}"`)
}

console.log('\n7. primeira palavra NÃO é projeto registrado → fica na pergunta, inferência decide o apelido')
{
  const r = interpretarComando('/arquiteta explique o commit de ontem', ctx({ apelidos: ['dkt'], apelidosRemotos: ['dkt'] }))
  ok(r?.apelido === 'dkt', `apelido inferido "dkt" (único remoto), veio "${r?.apelido}"`)
  ok(
    r?.pergunta === 'explique o commit de ontem',
    `pergunta inteira preservada (nada foi "comido" como apelido), veio "${r?.pergunta}"`
  )
}

console.log('\n8. inferência — foco (quando é projeto) vence atividade viva única, que vence remoto único')
{
  const base = { apelidos: ['dkt', 'outro', 'terceiro'] }

  const porFoco = interpretarComando('/arquiteta o que falta?', {
    ...ctx(base),
    apelidoDoFoco: 'outro',
    apelidosComAtividadeViva: ['terceiro'],
    apelidosRemotos: ['dkt']
  })
  ok(porFoco?.apelido === 'outro', `foco vence quando ele é um projeto registrado, veio "${porFoco?.apelido}"`)

  const porAtividadeViva = interpretarComando('/arquiteta o que falta?', {
    ...ctx(base),
    apelidoDoFoco: null,
    apelidosComAtividadeViva: ['terceiro'],
    apelidosRemotos: ['dkt']
  })
  ok(
    porAtividadeViva?.apelido === 'terceiro',
    `sem foco, a única atividade viva vence o remoto único, veio "${porAtividadeViva?.apelido}"`
  )

  const porRemotoUnico = interpretarComando('/arquiteta o que falta?', {
    ...ctx(base),
    apelidoDoFoco: null,
    apelidosComAtividadeViva: [],
    apelidosRemotos: ['dkt']
  })
  ok(
    porRemotoUnico?.apelido === 'dkt',
    `sem foco nem atividade viva, o único projeto remoto resolve, veio "${porRemotoUnico?.apelido}"`
  )
}

console.log('\n9. foco presente mas NÃO é um projeto registrado — pula para o próximo critério')
{
  const r = interpretarComando('/arquiteta o que falta?', {
    ...ctx({ apelidos: ['dkt'] }),
    apelidoDoFoco: 'uma-categoria-qualquer-de-assunto',
    apelidosComAtividadeViva: [],
    apelidosRemotos: ['dkt']
  })
  ok(r?.apelido === 'dkt', `foco que não é projeto é ignorado, cai no remoto único, veio "${r?.apelido}"`)
}

console.log('\n10. duas atividades vivas (ambíguo) — pula para projeto remoto único')
{
  const r = interpretarComando('/arquiteta o que falta?', {
    ...ctx({ apelidos: ['dkt', 'outro'] }),
    apelidosComAtividadeViva: ['dkt', 'outro'],
    apelidosRemotos: ['dkt']
  })
  ok(r?.apelido === 'dkt', `duas atividades vivas não resolve sozinho, cai no remoto único, veio "${r?.apelido}"`)
}

console.log('\n11. sem nenhum jeito de inferir → apelido null (G.20 §7: modo geral), pergunta preservada')
{
  const r = interpretarComando('/arquiteta o que falta?', ctx({ apelidos: ['dkt', 'outro'] }))
  ok(r?.tipo === 'arquiteta', 'tipo arquiteta mesmo sem projeto')
  ok(r?.apelido === null, `apelido null, veio "${r?.apelido}"`)
  ok(!('motivoSemProjeto' in (r ?? {})), 'motivoSemProjeto não existe mais no resultado')
  ok(r?.pergunta === 'o que falta?', `pergunta preservada, veio "${r?.pergunta}"`)
  ok(!r?.perguntaVazia, 'perguntaVazia ausente (a pergunta em si não está vazia)')
}

console.log('\n12. pergunta vazia com apelido resolvido → perguntaVazia: true')
{
  const r = interpretarComando('/arquiteta dkt', ctx({ apelidos: ['dkt'] }))
  ok(r?.apelido === 'dkt', 'apelido explícito resolvido mesmo sem pergunta')
  ok(r?.perguntaVazia === true, 'perguntaVazia é true')
  ok(r?.pergunta === '', `pergunta é string vazia, veio "${r?.pergunta}"`)
}

console.log('\n13. "/arquiteta" sozinho, sem projeto pra inferir → apelido null (modo geral) E perguntaVazia juntos')
{
  const r = interpretarComando('/arquiteta', ctx({ apelidos: ['dkt', 'outro'] }))
  ok(r?.apelido === null, 'apelido null')
  ok(!('motivoSemProjeto' in (r ?? {})), 'motivoSemProjeto não existe mais no resultado')
  ok(r?.perguntaVazia === true, 'perguntaVazia também true')
}

console.log('\n14. espaço/quebra de linha nas pontas: só as pontas cortam, o meio fica intacto')
{
  const r = interpretarComando('/arquiteta dkt   linha um\nlinha dois   ', ctx({ apelidos: ['dkt'] }))
  ok(r?.apelido === 'dkt', 'apelido resolvido')
  ok(
    r?.pergunta === 'linha um\nlinha dois',
    `pergunta com a quebra de linha do meio preservada, veio "${JSON.stringify(r?.pergunta)}"`
  )
}

console.log('\n15. /exec-spec com apelido explícito — documentoInline só a partir da SEGUNDA linha')
{
  const texto = '/exec-spec dkt\n# Título da atividade\n\n## Objetivo\nAlgo aqui.\n'
  const r = interpretarComando(texto, ctx({ apelidos: ['dkt'] }))
  ok(r?.tipo === 'exec', `tipo "exec", veio "${r?.tipo}"`)
  ok(r?.comando === 'exec-spec', `comando "exec-spec", veio "${r?.comando}"`)
  ok(r?.apelido === 'dkt', `apelido "dkt", veio "${r?.apelido}"`)
  ok(
    r?.documentoInline === '# Título da atividade\n\n## Objetivo\nAlgo aqui.',
    `documentoInline só a partir da 2ª linha, veio ${JSON.stringify(r?.documentoInline)}`
  )
  ok(!('motivoSemProjeto' in (r ?? {})), 'motivoSemProjeto ausente quando o apelido foi resolvido')
}

console.log('\n16. /exec-plan sem apelido explícito — a mesma inferência de /arquiteta decide')
{
  const texto = '/exec-plan\n# Título\n'
  const r = interpretarComando(texto, ctx({ apelidos: ['dkt'], apelidosRemotos: ['dkt'] }))
  ok(r?.tipo === 'exec' && r.comando === 'exec-plan', 'tipo exec, comando exec-plan')
  ok(r?.apelido === 'dkt', `apelido inferido "dkt" (único remoto), veio "${r?.apelido}"`)
  ok(r?.documentoInline === '# Título', `documentoInline preservado, veio ${JSON.stringify(r?.documentoInline)}`)
}

console.log('\n17. /exec-spec sem como inferir → apelido null COM motivoSemProjeto (ao contrário de /arquiteta)')
{
  const r = interpretarComando('/exec-spec\n# Título\n', ctx({ apelidos: ['dkt', 'outro'] }))
  ok(r?.tipo === 'exec', 'tipo exec')
  ok(r?.apelido === null, `apelido null, veio "${r?.apelido}"`)
  ok(
    typeof r?.motivoSemProjeto === 'string' && r.motivoSemProjeto.length > 0,
    `motivoSemProjeto presente (G.21 §1.1, ao contrário do modo geral de /arquiteta), veio ${JSON.stringify(r?.motivoSemProjeto)}`
  )
}

console.log('\n18. /Exec-Plan case-insensitive, sem nada colado abaixo → documentoInline vazio')
{
  const r = interpretarComando('/Exec-Plan dkt', ctx({ apelidos: ['dkt'] }))
  ok(r?.tipo === 'exec' && r.comando === 'exec-plan', `reconhece case-insensitive, veio "${r?.comando}"`)
  ok(r?.apelido === 'dkt', `apelido "dkt", veio "${r?.apelido}"`)
  ok(r?.documentoInline === '', `documentoInline vazio (nada colado — o anexo resolve em index.ts), veio "${r?.documentoInline}"`)
}

console.log('\n19. documento colado com várias linhas — quebras internas preservadas, só as pontas cortadas')
{
  const texto = '/exec-spec dkt  \n\n# Título\n\n## Fases\n\n1. **fase um**\n   - instrução: algo\n\n'
  const r = interpretarComando(texto, ctx({ apelidos: ['dkt'] }))
  ok(
    r?.documentoInline === '# Título\n\n## Fases\n\n1. **fase um**\n   - instrução: algo',
    `quebras internas preservadas, só as pontas cortadas, veio ${JSON.stringify(r?.documentoInline)}`
  )
}

console.log('\n20. separarComandoExec — o MESMO corte da primeira linha, para o pedido da web (a ponte não tem `ctx`, nem `modo`)')
{
  const c = separarComandoExec('/exec-spec REIN\n\n\nTítulo\nObjetivo\nalgo\n')
  ok(c?.comando === 'exec-spec' && c.primeiraPalavraDepois === 'REIN', `comando e apelido, veio ${JSON.stringify(c)}`)
  ok(c?.documento === 'Título\nObjetivo\nalgo', `documento = tudo depois da primeira linha, sem as pontas, veio ${JSON.stringify(c?.documento)}`)
  ok(separarComandoExec('\n\n  /exec-spec rein\n# T')?.primeiraPalavraDepois === 'rein', 'linhas em branco antes do comando (colar costuma trazê-las) não impedem')
  ok(separarComandoExec('/exec-spec rein\r\n# T\r\n## Objetivo\r\nx')?.documento === '# T\n## Objetivo\nx', 'CRLF vira LF')
  ok(separarComandoExec('/EXEC-SPEC\n# T')?.comando === 'exec-spec' && separarComandoExec('/EXEC-SPEC\n# T')?.primeiraPalavraDepois === '', 'case-insensitive, sem apelido')
  ok(separarComandoExec('/exec-plan rein\n# T')?.comando === 'exec-plan', '/exec-plan também é reconhecido por padrão...')
  ok(separarComandoExec('/exec-plan rein\n# T', ['exec-spec']) === null, '...e some quando o chamador só quer /exec-spec (a passagem não toca no /exec-plan)')
  ok(separarComandoExec('/exec-specs rein\n# T') === null, '"/exec-specs" não é o comando')
  ok(separarComandoExec('Quero um /exec-spec depois\n# T') === null && separarComandoExec('') === null, 'pedido comum (o comando não é a primeira linha) e vazio dão null')
  const igual = interpretarComando('/exec-spec dkt  \n\n# Título\n\n## Fases', ctx({ apelidos: ['dkt'] }))
  ok(igual?.documentoInline === separarComandoExec('/exec-spec dkt  \n\n# Título\n\n## Fases')?.documento, 'o app desktop (interpretarComando) e a ponte cortam o documento do mesmo jeito')
}

rmSync(DIST_TESTE, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
