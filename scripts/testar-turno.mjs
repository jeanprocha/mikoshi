#!/usr/bin/env node
/**
 * TESTE SECO do `RegistradorDeTurno` (G.17 §B — registro fantasma,
 * docs/G17-DECISOES-NA-CONVERSA.md §B) — o achado do Agente D, fora do
 * território daquela rodada:
 *
 * Até esta correção, `RegistradorDeTurno` (src/main/turno.ts) guardava um
 * único `this.atual`. Quando a costura emendava uma segunda frase
 * (`cortar('fala')` + reenvio com o MESMO `turnoId`, ver `enviarAoAgente`/
 * `turnoIdReaproveitado` em index.ts), o `iniciar()` SÍNCRONO do reenvio
 * pisava em `this.atual` ANTES do `finalizar()` ASSÍNCRONO do turno cortado
 * rodar — o resultado era um registro `turno` com a pergunta certa e a
 * resposta em branco (o "segundo turno" que o Jean viu no teste de
 * 2026-09-11 às 21:35), e o turno de verdade podia acabar sem registro
 * nenhum (o `this.atual` já tinha virado `null` pelo fechamento fantasma).
 *
 * A correção: os turnos abertos vivem por `turnoId` (um mapa, não um único
 * `this.atual`); `iniciar()` com um id já aberto ATUALIZA o mesmo registro
 * em vez de abrir outro; a conclusão atrasada do turno cortado (sempre
 * `errorText: 'interrompido'`, `agent.ts`, mesmo quando `isError` é falso)
 * só CONSOME um reaproveitamento pendente, sem fechar/registrar nada — quem
 * fecha de fato é a conclusão de verdade do reenvio.
 *
 * O que este teste prova, em ordem:
 *  1. O par real da emenda: iniciar A → corte → iniciar A' (mesmo turnoId) →
 *     a conclusão atrasada do corte chega (`errorText: 'interrompido'`) →
 *     a conclusão de verdade chega depois. Resultado: UM registro só, com o
 *     texto de A' e a resposta de verdade (nunca em branco).
 *  2. Um turno normal (sem emenda nenhuma) registra exatamente como antes.
 *  3. Um corte de VERDADE (pânico/botão/barge-in sem reenvio nenhum depois)
 *     continua fechando e registrando normalmente — a correção não muda
 *     esse caminho.
 *  4. `finalizar()` de um `turnoId` desconhecido não lança, e só grava
 *     `turno-finalizar-orfao` UMA vez (não uma linha de log por chamada).
 *  5. Dois turnos com `turnoId`s diferentes, intercalados (o segundo começa
 *     antes do primeiro finalizar), fecham cada um o registro certo — sem
 *     misturar pergunta/resposta de um com o do outro.
 *
 * Rode com `npm run test:turno`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'turno-'))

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

const { RegistradorDeTurno } = await import(
  pathToFileURL(bundlar('src/main/turno.ts', 'turno')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

/** Um AuditLog falso: só junta o que foi escrito, na ordem, sem tocar em disco. */
function logFalso() {
  const registros = []
  return {
    registros,
    write: (event, data) => registros.push({ event, data }),
    doTipo: (event) => registros.filter((r) => r.event === event)
  }
}

console.log(
  "\n1. O par real da emenda: um turno só, com o texto e a resposta de A' (nunca em branco)"
)
{
  const log = logFalso()
  const r = new RegistradorDeTurno(log)

  // Frase 1 vira turno "8" — como enviarAoAgente(frase1, ..., novoTurnoDeVoz()).
  r.iniciar('As prioridades devem ser baixa, média e alta.', 'jean', '8')
  // O turno 1 começou a gerar algo antes de ser cortado — a mesma pegada do
  // log real (`geradas:0` no evento da costura, mas cobrindo também o caso em
  // que já saiu uma sentença antes do corte chegar).
  r.observar({ kind: 'text-delta', text: 'Uma prioridade de' })

  // Corte + reenvio da costura: MESMO turnoId "8", texto emendado — o
  // `iniciar()` do reenvio roda ANTES da conclusão atrasada do corte chegar
  // (mesma ordem de index.ts: `cortar('fala')` é síncrono, `enviarAoAgente`
  // é chamado logo em seguida, na mesma passada).
  r.iniciar(
    'As prioridades devem ser baixa, média e alta. E precisa de um comando prioridade para que eu consiga alterar depois.',
    'jean',
    '8'
  )
  ok(log.doTipo('turno').length === 0, 'nada foi registrado só por reaproveitar o turnoId')

  // A conclusão ATRASADA do turno 1 (cortado) chega agora — sempre
  // `errorText: 'interrompido'`, `isError` falso (agent.ts força isso para
  // não virar card de erro no AVISOS).
  r.observar({
    kind: 'turn-done',
    costUsd: 0.0369,
    custoDoTurno: 0.0369,
    durationMs: 40,
    isError: false,
    errorText: 'interrompido',
    turnoId: '8',
    entrada: 0,
    saida: 0
  })
  ok(
    log.doTipo('turno').length === 0,
    'a conclusão atrasada do corte NÃO fecha nem registra nada — é o bug do registro fantasma'
  )
  ok(
    log.doTipo('turno-finalizar-orfao').length === 0,
    'e não é tratada como órfã: o turnoId "8" está aberto'
  )

  // Só agora a resposta de verdade (do reenvio) começa a chegar.
  r.observar({ kind: 'text-delta', text: 'Combinado: baixa, média e alta, ' })
  r.observar({ kind: 'text-delta', text: 'e um comando de prioridade para você alterar depois.' })
  r.observar({
    kind: 'turn-done',
    costUsd: 0.041,
    custoDoTurno: 0.0041,
    durationMs: 5000,
    isError: false,
    turnoId: '8',
    entrada: 30,
    saida: 634
  })

  const turnos = log.doTipo('turno')
  ok(turnos.length === 1, `UM registro só para a pergunta inteira (achou ${turnos.length})`)
  const registro = turnos[0]?.data
  ok(
    registro?.pergunta ===
      'As prioridades devem ser baixa, média e alta. E precisa de um comando prioridade para que eu consiga alterar depois.',
    "a pergunta registrada é o texto emendado (A'), não a frase 1 sozinha"
  )
  ok(
    registro?.resposta ===
      'Combinado: baixa, média e alta, e um comando de prioridade para você alterar depois.',
    `a resposta é a de verdade, NUNCA em branco (veio: "${registro?.resposta}")`
  )
  ok(registro?.turnoId === '8', 'o turnoId do registro é o mesmo do início ao fim')
  ok(
    registro?.erro === undefined,
    'sem "erro" no registro final — quem fechou foi a conclusão de sucesso'
  )
}

console.log('\n2. Turno normal (sem emenda nenhuma): registra como sempre')
{
  const log = logFalso()
  const r = new RegistradorDeTurno(log)
  r.iniciar('oi, tudo bem?', 'jean', '1')
  r.observar({ kind: 'text-delta', text: 'oi! ' })
  r.observar({ kind: 'text-delta', text: 'tudo ótimo.' })
  r.observar({ kind: 'tool-start', toolName: 'buscar_google' })
  r.observar({ kind: 'tool-request', request: { id: 'x', tipo: 'comando', descricao: 'x' } })
  r.observar({ kind: 'tool-resolved', id: 'x', approved: false })
  r.observar({
    kind: 'turn-done',
    costUsd: 0.01,
    custoDoTurno: 0.01,
    durationMs: 900,
    isError: false,
    turnoId: '1'
  })
  const turnos = log.doTipo('turno')
  ok(turnos.length === 1, 'um registro para o turno normal')
  const registro = turnos[0]?.data
  ok(registro?.pergunta === 'oi, tudo bem?', 'pergunta certa')
  ok(registro?.resposta === 'oi! tudo ótimo.', 'resposta certa, junta os dois text-delta')
  ok(
    registro?.ferramentas?.length === 1 && registro.ferramentas[0] === 'buscar_google',
    'ferramenta registrada'
  )
  ok(registro?.confirmacoesPedidas === 1, 'confirmação pedida contada')
  ok(registro?.confirmacoesNegadas === 1, 'confirmação negada contada')
  ok(registro?.turnoId === '1', 'turnoId certo')
}

console.log('\n3. Corte de VERDADE (pânico/botão/barge-in sem reenvio): continua fechando normal')
{
  const log = logFalso()
  const r = new RegistradorDeTurno(log)
  r.iniciar('conta uma piada', 'jean', '2')
  r.observar({ kind: 'text-delta', text: 'por que o' })
  // Nenhum iniciar() novo reaproveita o "2" depois disto — é um corte sem
  // reenvio nenhum (pânico/botão/barge-in que vira conversa nova).
  r.observar({
    kind: 'turn-done',
    costUsd: 0.005,
    custoDoTurno: 0.005,
    durationMs: 300,
    isError: false,
    errorText: 'interrompido',
    turnoId: '2'
  })
  const turnos = log.doTipo('turno')
  ok(
    turnos.length === 1,
    'fecha e registra — não é tratado como reaproveitamento (não havia nenhum)'
  )
  ok(turnos[0]?.data?.resposta === 'por que o', 'guarda o que já tinha sido gerado até o corte')
  ok(
    turnos[0]?.data?.erro === undefined,
    'sem "erro" no registro (isError é falso) — igual ao comportamento de antes'
  )
}

console.log('\n4. finalizar() de um turnoId desconhecido: não lança, avisa uma vez só')
{
  const log = logFalso()
  const r = new RegistradorDeTurno(log)
  let lancou = false
  try {
    r.observar({
      kind: 'turn-done',
      costUsd: 0,
      custoDoTurno: 0,
      durationMs: 10,
      isError: false,
      turnoId: 'nunca-existiu-1'
    })
    r.observar({
      kind: 'turn-done',
      costUsd: 0,
      custoDoTurno: 0,
      durationMs: 10,
      isError: false,
      turnoId: 'nunca-existiu-2'
    })
    r.observar({ kind: 'error', message: 'algo' }) // sem turno em foco nenhum — também não pode lançar
  } catch {
    lancou = true
  }
  ok(!lancou, 'nenhuma chamada lança')
  ok(log.doTipo('turno').length === 0, 'nada foi registrado como turno de verdade')
  ok(
    log.doTipo('turno-finalizar-orfao').length === 1,
    `só UM aviso de órfão, mesmo com duas finalizações desconhecidas (achou ${log.doTipo('turno-finalizar-orfao').length})`
  )
}

console.log('\n5. Dois turnos com ids diferentes, intercalados: cada um fecha com o texto certo')
{
  const log = logFalso()
  const r = new RegistradorDeTurno(log)
  r.iniciar('pergunta A', 'jean', 'A1')
  r.observar({ kind: 'text-delta', text: 'resposta A' })
  // B começa antes de A finalizar — ex.: um turno de texto do Jean enquanto
  // a fala anterior ainda está sendo processada.
  r.iniciar('pergunta B', 'jean', 'B1')
  r.observar({ kind: 'text-delta', text: 'resposta B' })
  r.observar({
    kind: 'turn-done',
    costUsd: 0,
    custoDoTurno: 0,
    durationMs: 50,
    isError: false,
    turnoId: 'B1'
  })
  r.observar({
    kind: 'turn-done',
    costUsd: 0,
    custoDoTurno: 0,
    durationMs: 80,
    isError: false,
    turnoId: 'A1'
  })
  const turnos = log.doTipo('turno')
  ok(turnos.length === 2, 'dois registros, um para cada turnoId')
  const porId = Object.fromEntries(turnos.map((t) => [t.data.turnoId, t.data]))
  ok(
    porId.A1?.pergunta === 'pergunta A' && porId.A1?.resposta === 'resposta A',
    'A fechou com o texto de A'
  )
  ok(
    porId.B1?.pergunta === 'pergunta B' && porId.B1?.resposta === 'resposta B',
    'B fechou com o texto de B, sem se misturar com A'
  )
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
