#!/usr/bin/env node
/**
 * TESTE SECO do esforço escolhido por turno (G.10.4, docs/G10-CONVERSA.md
 * §10.4) — `src/main/roteador.ts`.
 *
 * Até 2026-09-09 (achado do G.10 §2) nenhum turno escolhia `effort`: todo
 * turno rodava no padrão do SDK (esforço alto, raciocínio adaptativo), e a
 * medição do log `voz-latencia` mostrou que 80% da espera até a primeira
 * palavra é o modelo pensando ANTES de responder — o custo mais barato do
 * plano inteiro de conserto.
 *
 * `roteador.ts` não importa `electron` nem nada do SDK — é puro, mesmo
 * padrão de `sentencas.ts`/`chamado.ts` — então este teste bundla e chama
 * as funções direto, sem GPU, sem modelo, sem rede.
 *
 * O que prova, em ordem:
 *  (a) o mapa complexidade → esforço (`esforcoDe`), com e sem o "puxão para
 *      baixo" de um turno por voz.
 *  (b) `modeloAceitaEsforco`: só os modelos CONFIRMADOS aceitam — Haiku 4.5
 *      fica de fora de propósito (ele recusa o parâmetro com erro, achado
 *      do G.10) e um modelo desconhecido também fica de fora (falha
 *      fechada, mesmo espírito do `risco.ts`).
 *  (c) `decidirRoteamento`: modelo sem suporte NUNCA recebe `esforco`
 *      (sai `null`), mesmo que o mapa complexidade→esforço diga 'low' —
 *      é exatamente o caso de 'baixa' (Haiku).
 *  (d) `palpitarComplexidade` continua escolhendo complexidade/motivo/
 *      fixado do jeito de sempre (regressão) e agora também lê `porVoz` do
 *      MESMO marcador ` [voz]` que já stripava.
 *  (e) a escalada de mão única do roteador (`maiorComplexidade`) continua
 *      só subindo, e um turno por voz que escala de 'baixa' (Haiku, sem
 *      esforço) para 'alta' (Opus) passa a ter esforço explícito — a
 *      voz pulou de "sem parâmetro" para "com parâmetro, mas puxado para
 *      baixo" no meio do mesmo turno, sem intervenção de ninguém.
 *
 * Rode com `npm run test:esforco`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

function bundlar(entrada) {
  const dir = mkdtempSync(join(DIST_TESTE, 'esforco-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile
  })
  return outfile
}

const {
  esforcoDe,
  modeloAceitaEsforco,
  decidirRoteamento,
  palpitarComplexidade,
  maiorComplexidade,
  modeloDe
} = await import(pathToFileURL(bundlar('src/main/roteador.ts')).href)

let falhou = 0
function verificar(nome, fn) {
  try {
    fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}

verificar('(a) mapa complexidade → esforço, turno de TEXTO (sem puxão)', () => {
  assert(esforcoDe('baixa', false) === 'low', 'baixa devia ser low')
  assert(esforcoDe('media', false) === 'medium', 'media devia ser medium')
  assert(esforcoDe('alta', false) === 'high', 'alta devia ser high')
})

verificar('(a) turno por VOZ puxa o esforço um tier para baixo', () => {
  assert(esforcoDe('baixa', true) === 'low', 'baixa por voz já está no piso — não desce mais')
  assert(esforcoDe('media', true) === 'low', 'media por voz devia cair para low')
  assert(esforcoDe('alta', true) === 'medium', 'alta por voz devia cair para medium (nunca para low)')
})

verificar('(b) só modelo CONFIRMADO aceita effort — Haiku 4.5 fica de fora', () => {
  assert(modeloAceitaEsforco('claude-haiku-4-5') === false, 'Haiku 4.5 recusa o parâmetro (achado do G.10) — não deveria aceitar')
  assert(modeloAceitaEsforco('claude-sonnet-5') === true, 'Sonnet 5 deveria aceitar')
  assert(modeloAceitaEsforco('claude-opus-5') === true, 'Opus 5 deveria aceitar')
})

verificar('(b) modelo desconhecido: falha fechada (não aceita até ser confirmado)', () => {
  assert(modeloAceitaEsforco('claude-modelo-que-nao-existe-ainda') === false, 'modelo não confirmado deveria ficar de fora por padrão')
})

verificar('(c) decidirRoteamento nunca manda esforço para o Haiku, mesmo turno de texto', () => {
  const d = decidirRoteamento('baixa', false)
  assert(d.modelo === 'claude-haiku-4-5', `esperava claude-haiku-4-5, veio ${d.modelo}`)
  assert(d.esforco === null, `Haiku não aceita o parâmetro — esperava null, veio ${JSON.stringify(d.esforco)}`)
})

verificar('(c) decidirRoteamento manda o esforço certo para Sonnet e Opus, com e sem voz', () => {
  const textoMedia = decidirRoteamento('media', false)
  assert(textoMedia.modelo === 'claude-sonnet-5' && textoMedia.esforco === 'medium', JSON.stringify(textoMedia))

  const vozMedia = decidirRoteamento('media', true)
  assert(vozMedia.modelo === 'claude-sonnet-5' && vozMedia.esforco === 'low', JSON.stringify(vozMedia))

  const textoAlta = decidirRoteamento('alta', false)
  assert(textoAlta.modelo === 'claude-opus-5' && textoAlta.esforco === 'high', JSON.stringify(textoAlta))

  const vozAlta = decidirRoteamento('alta', true)
  assert(vozAlta.modelo === 'claude-opus-5' && vozAlta.esforco === 'medium', JSON.stringify(vozAlta))
})

verificar('(d) palpitarComplexidade continua escolhendo complexidade/motivo/fixado (regressão)', () => {
  const capricho = palpitarComplexidade('pensa com calma nisso antes de responder')
  assert(capricho.complexidade === 'alta' && capricho.fixado === true, JSON.stringify(capricho))

  const rapido = palpitarComplexidade('me diz rápido, qual o resultado')
  assert(rapido.complexidade === 'baixa' && rapido.fixado === true, JSON.stringify(rapido))

  const tecnico = palpitarComplexidade('conserta esse bug no código, por favor')
  assert(tecnico.complexidade === 'media' && tecnico.fixado === false, JSON.stringify(tecnico))

  const conversa = palpitarComplexidade('bom dia, como você está?')
  assert(conversa.complexidade === 'baixa', JSON.stringify(conversa))
})

verificar('(d) palpitarComplexidade lê porVoz do marcador [voz], sem afetar o resto', () => {
  const semVoz = palpitarComplexidade('conserta esse bug no código')
  const comVoz = palpitarComplexidade('conserta esse bug no código [voz]')
  assert(semVoz.porVoz === false, 'sem o marcador, porVoz deveria ser false')
  assert(comVoz.porVoz === true, 'com o marcador, porVoz deveria ser true')
  assert(
    comVoz.complexidade === semVoz.complexidade && comVoz.motivo === semVoz.motivo && comVoz.fixado === semVoz.fixado,
    'o marcador de voz não deveria mudar complexidade, motivo ou fixado — só porVoz'
  )
})

verificar('(e) a escalada continua de mão única (maiorComplexidade nunca desce)', () => {
  assert(maiorComplexidade('alta', 'baixa') === 'alta', 'alta+baixa deveria ficar alta')
  assert(maiorComplexidade('baixa', 'media') === 'media', 'baixa+media deveria subir para media')
  assert(maiorComplexidade('media', 'media') === 'media', 'media+media deveria ficar media')
  assert(maiorComplexidade('alta', 'alta') === 'alta', 'alta+alta deveria ficar alta')
})

verificar('(e) um turno por voz que escala de baixa (Haiku) para alta (Opus) ganha esforço explícito no meio do turno', () => {
  // Simula o que agent.ts faz: `porVozAtual` é fixado UMA VEZ pelo palpite
  // inicial (rotearPeloTexto) e reusado por toda escalada seguinte
  // (rotearPelaFerramenta) — aqui simulado passando `true` nas duas chamadas.
  const inicio = decidirRoteamento('baixa', true)
  assert(inicio.modelo === 'claude-haiku-4-5' && inicio.esforco === null, 'início do turno devia ser Haiku sem esforço')

  const escalado = decidirRoteamento(maiorComplexidade('baixa', 'alta'), true)
  assert(
    escalado.modelo === 'claude-opus-5' && escalado.esforco === 'medium',
    `depois de escalar para 'alta' por voz, esperava Opus com esforço 'medium' (puxado de 'high'), veio ${JSON.stringify(escalado)}`
  )
})

verificar('modeloDe segue mapeando as três complexidades (contrato que decidirRoteamento depende dele)', () => {
  assert(modeloDe('baixa') === 'claude-haiku-4-5')
  assert(modeloDe('media') === 'claude-sonnet-5')
  assert(modeloDe('alta') === 'claude-opus-5')
})

rmSync(DIST_TESTE, { recursive: true, force: true })

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log('\nOK: mapa complexidade→esforço, modelo sem suporte nunca recebe o parâmetro, escalada de mão única intacta')
