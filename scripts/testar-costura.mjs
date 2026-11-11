#!/usr/bin/env node
/**
 * TESTE SECO da costura da fala (2026-09-10) — `src/main/costura.ts`, e o
 * `podeDisparar` que ela empresta a `src/main/especulacao.ts`.
 *
 * O caso que motivou: o log de 2026-09-10, 22:25:25 a 22:25:45 — o Jean
 * falando com pausa de hesitação e cada fragmento ("Dentro da VPS tem
 * uma...", "Tem uma pasta chamada...") virando um turno próprio.
 *
 * O que prova, em ordem:
 *  1. `pareceInacabada` reconhece os fragmentos reais do log e deixa passar
 *     as frases completas do mesmo log.
 *  2. Frase completa segue na hora, sem costura.
 *  3. Fragmento inacabado fica segurado, e o pedaço seguinte é emendado nele
 *     — um turno só, com a marca de hesitação removida.
 *  4. Janela esgotada em silêncio: o texto segurado segue sozinho, intacto.
 *  5. Sinal de fala estica a janela (ele voltou a falar, a resposta ainda
 *     não chegou).
 *  6. Fala que nunca "termina": no quarto pedaço segue de qualquer jeito.
 *  7. Urgência (o nome dito) sobrevive à emenda.
 *  8. Descartar (pânico/"chega") nunca deixa o texto escapar depois.
 *  9. A especulação não dispara sobre texto estável mas inacabado — e não
 *     deixa nada em voo para `resolverFinal` julgar.
 * 10. A sequência de três fragmentos vira uma fala só.
 *
 * Rode com `npm run test:costura`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'costura-'))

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

const { CosturaDeFala, pareceInacabada, JANELA_COSTURA_MS, deveEmendarNoTurnoAnterior, JANELA_CONTINUACAO_MS } = await import(
  pathToFileURL(bundlar('src/main/costura.ts', 'costura')).href
)
const { EspeculacaoDeTurno } = await import(pathToFileURL(bundlar('src/main/especulacao.ts', 'especulacao')).href)
const { normalizar } = await import(pathToFileURL(bundlar('src/main/chamado.ts', 'chamado')).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

// --- Relógio falso: o teste controla o tempo, nada de esperar de verdade. ---
function relogio() {
  let agora = 0
  let seq = 0
  const timers = new Map()
  return {
    agendar: (fn, ms) => {
      const h = ++seq
      timers.set(h, { fn, em: agora + ms })
      return h
    },
    cancelar: (h) => timers.delete(h),
    avancar(ms) {
      const alvo = agora + ms
      for (;;) {
        const prox = [...timers.entries()].filter(([, t]) => t.em <= alvo).sort((a, b) => a[1].em - b[1].em)[0]
        if (!prox) break
        timers.delete(prox[0])
        agora = prox[1].em
        prox[1].fn()
      }
      agora = alvo
    }
  }
}

function montar(extra = {}) {
  const r = relogio()
  const enviadas = []
  const costura = new CosturaDeFala({ onEnviar: (f) => enviadas.push(f), agendar: r.agendar, cancelar: r.cancelar, ...extra })
  return { r, enviadas, costura }
}

console.log('\n1. pareceInacabada — os fragmentos reais do log de 2026-09-10')
for (const t of ['Dentro da VPS tem uma...', 'Tem uma pasta chamada...', 'Dentro da VPS…', 'quero falar sobre', 'abre o navegador e', 'o seguinte:']) {
  ok(pareceInacabada(t) === true, `inacabada: «${t}»`)
}
for (const t of ['Tá me ouvindo?', 'Na verdade não foi bem isso não', 'Tem uma pasta chamada backup', 'Obrigado.', 'Fala pra mim qual foi a última tarefa feita na DKT', 'Onde ela está', '']) {
  ok(pareceInacabada(t) === false, `completa: «${t}»`)
}

console.log('\n2. Frase completa segue na hora')
{
  const { enviadas, costura } = montar()
  ok(costura.entregar('Que horas são?', false, 250) === 'enviada', 'devolve "enviada"')
  ok(enviadas.length === 1 && enviadas[0].motivo === 'direta' && enviadas[0].pedacos === 1, 'um envio, motivo "direta", 1 pedaço')
  ok(!costura.segurando, 'nada segurado')
}

console.log('\n3. Fragmento inacabado é segurado e emendado no seguinte')
{
  const { r, enviadas, costura } = montar()
  ok(costura.entregar('Dentro da VPS tem uma...', false, 244) === 'segurada', 'o fragmento fica segurado')
  ok(enviadas.length === 0 && costura.segurando, 'nenhum turno ainda')
  r.avancar(1200)
  costura.sinalDeFala()
  ok(costura.entregar('pasta chamada backup', false, 250) === 'enviada', 'o pedaço seguinte fecha a fala')
  ok(enviadas.length === 1, 'um turno só')
  ok(enviadas[0]?.texto === 'Dentro da VPS tem uma pasta chamada backup', `texto emendado sem as reticências: «${enviadas[0]?.texto}»`)
  ok(enviadas[0]?.motivo === 'costurada' && enviadas[0]?.pedacos === 2, 'motivo "costurada", 2 pedaços')
  r.avancar(JANELA_COSTURA_MS * 2)
  ok(enviadas.length === 1, 'o timer da janela foi cancelado (nenhum envio duplicado)')
}

console.log('\n4. Janela esgota em silêncio: o segurado segue sozinho')
{
  const { r, enviadas, costura } = montar()
  costura.entregar('Sei lá, tipo...', false, 300)
  r.avancar(JANELA_COSTURA_MS - 1)
  ok(enviadas.length === 0, 'um ms antes da janela, ainda nada')
  r.avancar(1)
  ok(enviadas.length === 1 && enviadas[0].texto === 'Sei lá, tipo...' && enviadas[0].motivo === 'janela', 'na janela, segue intacto com motivo "janela"')
  ok(!costura.segurando, 'nada mais segurado')
}

console.log('\n5. Sinal de fala estica a janela')
{
  const { r, enviadas, costura } = montar()
  costura.entregar('tem uma...', false)
  r.avancar(2000)
  costura.sinalDeFala()
  r.avancar(2000)
  ok(enviadas.length === 0, '4s depois do fragmento, com sinal no meio: ainda segurado')
  r.avancar(1000)
  ok(enviadas.length === 1, 'janela inteira depois do último sinal: segue')
}

console.log('\n6. Fala que nunca termina segue no quarto pedaço')
{
  const { enviadas, costura } = montar()
  ok(costura.entregar('então...', false) === 'segurada', 'pedaço 1 segurado')
  ok(costura.entregar('é que...', false) === 'segurada', 'pedaço 2 segurado')
  ok(costura.entregar('tipo...', false) === 'segurada', 'pedaço 3 segurado')
  ok(costura.entregar('assim...', false) === 'enviada', 'pedaço 4 segue de qualquer jeito')
  ok(enviadas[0]?.pedacos === 4, '4 pedaços na fala entregue')
}

console.log('\n7. Urgência sobrevive à emenda')
{
  const { enviadas, costura } = montar()
  costura.entregar('abre o arquivo da', true)
  costura.entregar('DKT agora', false)
  ok(enviadas[0]?.urgente === true && enviadas[0]?.texto === 'abre o arquivo da DKT agora', 'urgente e emendado')
}

console.log('\n8. Descartar nunca deixa o texto escapar depois')
{
  const { r, enviadas, costura } = montar()
  costura.entregar('manda apagar a pasta de...', false)
  ok(costura.descartar() === 'manda apagar a pasta de...', 'devolve o texto descartado')
  r.avancar(JANELA_COSTURA_MS * 3)
  ok(enviadas.length === 0 && !costura.segurando, 'nenhum envio depois da janela')
  ok(costura.descartar() === null, 'descartar sem nada segurado devolve null')
}

console.log('\n9. Especulação não dispara sobre texto estável mas inacabado')
{
  const especulacao = new EspeculacaoDeTurno({ normalizar, podeDisparar: (t) => !pareceInacabada(t) })
  especulacao.avaliarParcial('a1', 'Dentro da VPS tem uma...')
  const r2 = especulacao.avaliarParcial('a1', 'Dentro da VPS tem uma...')
  ok(r2.tipo === 'nada', 'estável e inacabado: nada')
  ok(especulacao.emVooAgora === null, 'nada em voo')
  ok(especulacao.resolverFinal('a1', 'Dentro da VPS tem uma pasta').tipo === 'sem-especulacao', 'o final não encontra especulação para julgar')
  especulacao.avaliarParcial('a2', 'Abre o navegador e pesquisa gatos')
  const r4 = especulacao.avaliarParcial('a2', 'Abre o navegador e pesquisa gatos')
  ok(r4.tipo === 'disparar', 'estável e completo: dispara como antes')
  const semOpcao = new EspeculacaoDeTurno({ normalizar })
  semOpcao.avaliarParcial('b1', 'Dentro da VPS tem uma...')
  ok(semOpcao.avaliarParcial('b1', 'Dentro da VPS tem uma...').tipo === 'disparar', 'sem `podeDisparar`, o comportamento antigo fica intacto')
}

console.log('\n10. Três fragmentos com hesitação viram uma fala só')
{
  const { r, enviadas, costura } = montar()
  costura.entregar('Dentro da VPS tem uma...', false, 244)
  r.avancar(900)
  costura.sinalDeFala()
  costura.entregar('pasta que...', false, 250)
  r.avancar(1500)
  costura.sinalDeFala()
  costura.entregar('se chama backup', false, 249)
  ok(enviadas.length === 1 && enviadas[0].texto === 'Dentro da VPS tem uma pasta que se chama backup', `«${enviadas[0]?.texto}»`)
  ok(enviadas[0]?.pedacos === 3 && enviadas[0]?.guardaMs === 249, '3 pedaços, guarda do último')
}

console.log('\n11. Continuação: frase completa + respiro + frase seguinte (log 22:41:12)')
{
  const base = { msDesdeAEntrega: 1500, mesmoTurno: true, turnoEmCurso: true, usouFerramenta: false, geradas: 0, ouvidas: 0 }
  ok(deveEmendarNoTurnoAnterior(base) === true, 'turno ainda pensando, nada ouvido: emenda')
  ok(deveEmendarNoTurnoAnterior({ ...base, turnoEmCurso: false, geradas: 1 }) === true, 'turno terminou mas a resposta está esperando a vez: emenda')
  ok(deveEmendarNoTurnoAnterior({ ...base, turnoEmCurso: false, geradas: 0 }) === false, 'turno terminou sem nada a falar: não emenda')
  ok(deveEmendarNoTurnoAnterior({ ...base, ouvidas: 1 }) === false, 'ele já ouviu parte da resposta: conversa nova')
  ok(deveEmendarNoTurnoAnterior({ ...base, usouFerramenta: true }) === false, 'ela já chamou ferramenta: não recomeça trabalho')
  ok(deveEmendarNoTurnoAnterior({ ...base, mesmoTurno: false }) === false, 'outro turno começou no meio: não emenda')
  ok(deveEmendarNoTurnoAnterior({ ...base, msDesdeAEntrega: JANELA_CONTINUACAO_MS + 1 }) === false, 'tempo demais: não emenda')
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
