#!/usr/bin/env node
/**
 * `npm run test:publicacao-no-ar` — a regra "o que está no ar" (PENDENCIAS-V3 1.32 / BG, quinta atividade real da REIN, 30/10).
 *
 * O caso: a QA provou em homologação o build das 00:08, anterior à fase 11 que corrigiu o Web; C6 reprovou duas vezes pelo mesmo
 * motivo (54 min). Depois do review final as fases 14–18 foram mergeadas sem republicar. A decisão é uma função PURA
 * (`src/main/publicacaoNoAr.ts`) — seco: nenhum modelo, nenhum disco além do leitor do índice (diretório temporário).
 *
 * O que prova:
 *  1. Sem publicação na atividade → inerte (nem com fases de código ok, nem com publicação de OUTRA atividade).
 *  2. Publicação depois de todas as fases → ok.
 *  3. Fase de código ok depois da publicação → defasada, e a mensagem cita ambiente, hora da publicação, fase, repositório e hora da fase.
 *  4. Fase de ambiente, de documentação ou só de comentário depois → ok; fase ainda pendente → ok; fase ok sem hora (antiga) → ok.
 *  5. `envio` sem `publicação` conta; entrada com ok:false não conta; vale a ÚLTIMA publicação ok.
 *  6. `concluir`: pendência com /publica/i no título ou no motivo libera; sem ela recusa e a mensagem diz a saída; a `qa` ignora a pendência.
 *  7. O leitor do índice (`entradasDaAtividade`) devolve só as entradas da atividade, sem corte de dias, e sobrevive a linha estragada.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBundle = mkdtempSync(join(DIST_TESTE, 'publicacao-no-ar-'))
function bundlar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}
const { publicacaoDefasada, ultimaPublicacaoDaAtividade, ehFaseDeCodigoOk, horaLocal } = await import(bundlar('src/main/publicacaoNoAr.ts', 'regra'))
const { entradasDaAtividade, registrarNoIndiceDoAmbiente } = await import(bundlar('src/main/indiceDoAmbiente.ts', 'indice'))

// As horas são montadas no relógio LOCAL (é o que `horaLocal`/`horaAgora()` mostram), para o teste valer em qualquer fuso.
const em = (h, m) => new Date(2026, 9, 30, h, m, 0).toISOString()
const SLUG = 'rein-2026-10-29-faca-a-busca-de-peca'
const publ = (h, m, extra = {}) => ({ em: em(h, m), atividade: SLUG, ambiente: 'homologacao', tipo: 'publicação', comando: '2 passo(s), começando por: cd /srv/web && npm run build', ok: true, ...extra })
const fase = (numero, nome, h, m, extra = {}) => ({ numero, nome, estado: 'ok', repositorio: 'Ctrle7Web', concluidaEmIso: em(h, m), ...extra })

console.log('\n(1) Sem publicação: a regra é inerte')
{
  const r = publicacaoDefasada({ entradasDoIndice: [], fases: [fase(1, 'Botão', 0, 30)], slug: SLUG })
  ok('índice vazio → não defasada, sem mensagem, sem última publicação', !r.defasada && r.mensagem === '' && r.ultimaPublicacao === null && r.fasesDepois.length === 0)
  const outra = publicacaoDefasada({ entradasDoIndice: [publ(0, 8, { atividade: 'outra-atividade' })], fases: [fase(1, 'Botão', 0, 30)], slug: SLUG })
  ok('publicação de OUTRA atividade não conta (a regra é por slug)', !outra.defasada && outra.ultimaPublicacao === null)
  const semAtividade = publicacaoDefasada({ entradasDoIndice: [publ(0, 8, { atividade: null })], fases: [fase(1, 'Botão', 0, 30)], slug: SLUG })
  ok('chamada sem atividade ativa (atividade: null) não conta', !semAtividade.defasada)
  const leitura = publicacaoDefasada({ entradasDoIndice: [publ(0, 8, { tipo: 'leitura' }), publ(0, 9, { tipo: 'escrita' }), publ(0, 10, { tipo: 'sql' })], fases: [fase(1, 'Botão', 0, 30)], slug: SLUG })
  ok('leitura, sql e escrita (executar_no_ambiente) não são publicação nem envio', !leitura.defasada && leitura.ultimaPublicacao === null)
}

console.log('\n(2) Publicação depois de todas as fases: ok')
{
  const r = publicacaoDefasada({ entradasDoIndice: [publ(1, 11)], fases: [fase(11, 'Corrigir botão', 0, 40), fase(12, 'Corrigir API', 0, 55, { repositorio: 'Ctrle7Api' })], slug: SLUG })
  ok('todas as fases de código foram julgadas ok ANTES da publicação → não defasada', !r.defasada && r.mensagem === '' && r.fasesDepois.length === 0)
  ok('...e a última publicação vem preenchida (o julgar_fase usa)', r.ultimaPublicacao?.ambiente === 'homologacao' && horaLocal(r.ultimaPublicacao.em) === '01:11')
}

console.log('\n(3) Fase de código ok depois da publicação: defasada (o caso do C6)')
{
  const r = publicacaoDefasada({ entradasDoIndice: [publ(0, 8)], fases: [fase(10, 'Tela de busca', 0, 5), fase(11, 'Corrigir botão Criar OS', 0, 31)], slug: SLUG, para: 'qa' })
  ok('defasada, com a fase 11 (e só ela) em fasesDepois', r.defasada && r.fasesDepois.length === 1 && r.fasesDepois[0].numero === 11, JSON.stringify(r.fasesDepois))
  ok('a mensagem cita o ambiente e a hora da publicação (00:08) e o comando', r.mensagem.includes('"homologacao"') && r.mensagem.includes('publicação das 00:08') && r.mensagem.includes('npm run build'), r.mensagem)
  ok('...a fase, o nome, o repositório e a hora em que ela concluiu (00:31)', r.mensagem.includes('fase 11 (Corrigir botão Criar OS, repositório Ctrle7Web) concluída às 00:31'), r.mensagem)
  ok('...e a saída: fase de ambiente com publicar_no_ambiente, e o caso que a motivou', r.mensagem.includes('Publique antes') && r.mensagem.includes('publicar_no_ambiente') && r.mensagem.includes('a QA provaria código velho') && r.mensagem.includes('C6'), r.mensagem)
  const duas = publicacaoDefasada({ entradasDoIndice: [publ(0, 8)], fases: [fase(11, 'A', 0, 31), fase(14, 'B', 0, 50, { repositorio: 'Ctrle7Api' })], slug: SLUG })
  ok('duas fases depois: a mensagem põe no plural e lista as duas', duas.fasesDepois.length === 2 && duas.mensagem.includes('às fases 11 (A, repositório Ctrle7Web)') && duas.mensagem.includes('14 (B, repositório Ctrle7Api) concluída às 00:50'), duas.mensagem)
  const longo = publicacaoDefasada({ entradasDoIndice: [publ(0, 8, { comando: 'x'.repeat(140) })], fases: [fase(11, 'A', 0, 31)], slug: SLUG })
  ok('o comando da publicação vem cortado na mensagem', !longo.mensagem.includes('x'.repeat(100)) && longo.mensagem.includes('…'), longo.mensagem)
}

console.log('\n(4) O que não conta como defasagem')
{
  const doze = (extra) => publicacaoDefasada({ entradasDoIndice: [publ(0, 8)], fases: [fase(12, 'Algo', 0, 40, extra)], slug: SLUG })
  ok('fase de ambiente (tipo ambiente, sem repositório) depois → ok', !doze({ tipo: 'ambiente', repositorio: undefined }).defasada)
  ok('fase de documentação depois → ok', !doze({ documentacao: true }).defasada)
  ok('fase só de comentário depois → ok (o build publicado se comporta igual)', !doze({ so_comentario: true }).defasada)
  const umaPasta = doze({ repositorio: undefined })
  ok('projeto de uma pasta só (fase sem repositório) conta como código, e a mensagem não inventa repositório', umaPasta.defasada && umaPasta.mensagem.includes('fase 12 (Algo) concluída às 00:40') && !umaPasta.mensagem.includes('repositório'), umaPasta.mensagem)
  ok('fase ainda pendente ou em curso não conta (só a julgada ok)', !doze({ estado: 'pendente' }).defasada && !doze({ estado: 'em-curso' }).defasada)
  ok('fase ok gravada antes do campo (sem concluidaEmIso) não é comparável → ok, nunca bloqueia no escuro', !doze({ concluidaEmIso: undefined }).defasada)
  ok('mesma hora exata da publicação não é "depois"', !publicacaoDefasada({ entradasDoIndice: [publ(0, 40)], fases: [fase(12, 'Algo', 0, 40)], slug: SLUG }).defasada)
  ok('ehFaseDeCodigoOk: o filtro isolado', ehFaseDeCodigoOk(fase(1, 'x', 0, 1)) && !ehFaseDeCodigoOk(fase(1, 'x', 0, 1, { estado: 'pendente' })))
}

console.log('\n(5) Envio, ok:false e a última publicação')
{
  const envio = publicacaoDefasada({ entradasDoIndice: [publ(0, 8, { tipo: 'envio', comando: 'provas/web.tgz → /srv/web' })], fases: [fase(11, 'Corrigir', 0, 31)], slug: SLUG })
  ok('só um envio (enviar_ao_ambiente), sem publicação → conta e a regra dispara', envio.defasada && envio.ultimaPublicacao?.tipo === 'envio' && envio.mensagem.includes('última entrega de arquivo das 00:08'), envio.mensagem)
  const falhou = publicacaoDefasada({ entradasDoIndice: [publ(0, 8, { ok: false }), publ(0, 9, { tipo: 'envio', ok: false })], fases: [fase(11, 'Corrigir', 0, 31)], slug: SLUG })
  ok('publicação e envio com ok:false não contam → inerte', !falhou.defasada && falhou.ultimaPublicacao === null)
  const falhouDepois = publicacaoDefasada({ entradasDoIndice: [publ(0, 8), publ(1, 0, { ok: false })], fases: [fase(11, 'Corrigir', 0, 31)], slug: SLUG })
  ok('uma publicação posterior que FALHOU não "limpa" a defasagem: a última ok continua a das 00:08', falhouDepois.defasada && horaLocal(falhouDepois.ultimaPublicacao.em) === '00:08')
  const duas = publicacaoDefasada({ entradasDoIndice: [publ(1, 11), publ(0, 8)], fases: [fase(11, 'Corrigir', 0, 31)], slug: SLUG })
  ok('vale a ÚLTIMA publicação ok (a das 01:11, mesmo fora de ordem no índice) → a fase das 00:31 já está coberta', !duas.defasada && horaLocal(duas.ultimaPublicacao.em) === '01:11')
  ok('ultimaPublicacaoDaAtividade isolada', ultimaPublicacaoDaAtividade([publ(0, 8), publ(0, 9)], SLUG)?.em === em(0, 9))
}

console.log('\n(6) concluir_atividade: a pendência de publicação libera')
{
  const base = { entradasDoIndice: [publ(0, 8)], fases: [fase(14, 'Corrigir C6', 0, 50)], slug: SLUG }
  const sem = publicacaoDefasada({ ...base, para: 'concluir', pendencias: [{ titulo: 'Polimento do rodapé', motivo: 'fora do escopo' }] })
  ok('sem pendência de publicação: recusa', sem.defasada && sem.liberadaPor === null)
  ok('...a mensagem do concluir diz o build anterior e a saída (registrar_pendencias com "publicação")', sem.mensagem.includes('concluir agora deixaria o ambiente com o build anterior') && sem.mensagem.includes('registrar_pendencias') && sem.mensagem.includes('fase 14 (Corrigir C6, repositório Ctrle7Web) concluída às 00:50'), sem.mensagem)
  const noTitulo = publicacaoDefasada({ ...base, para: 'concluir', pendencias: [{ titulo: 'Republicar a homologação', motivo: 'o Jean decidiu deixar para amanhã' }] })
  ok('pendência com "publica" no título libera (defasada false, liberadaPor preenchida, fasesDepois guardada)', !noTitulo.defasada && noTitulo.liberadaPor?.titulo === 'Republicar a homologação' && noTitulo.fasesDepois.length === 1)
  const noMotivo = publicacaoDefasada({ ...base, para: 'concluir', pendencias: [{ titulo: 'Build do Web', motivo: 'Publicação fica para depois, por decisão do Jean' }] })
  ok('pendência com "publica" só no motivo (maiúscula) também libera', !noMotivo.defasada && noMotivo.liberadaPor !== null)
  const naQa = publicacaoDefasada({ ...base, para: 'qa', pendencias: [{ titulo: 'Republicar a homologação', motivo: 'depois' }] })
  ok('a entrega à QA NÃO aceita a pendência (a QA provaria código velho do mesmo jeito)', naQa.defasada)
  const padrao = publicacaoDefasada({ ...base, pendencias: [{ titulo: 'Republicar', motivo: 'depois' }] })
  ok('sem "para", vale como QA', padrao.defasada)
}

console.log('\n(7) O leitor do índice (entradasDaAtividade) e o registro de ponta a ponta')
{
  const pasta = mkdtempSync(join(tmpdir(), 'mikoshi-publicacao-no-ar-'))
  try {
    // Entrada de 20 dias atrás: `chamadasRecentes` (janela de 7 dias) a esconderia; a regra precisa dela.
    const velha = new Date(Date.now() - 20 * 24 * 3600 * 1000).toISOString()
    registrarNoIndiceDoAmbiente(pasta, 'lab', { atividade: SLUG, ambiente: 'homologacao', tipo: 'publicação', comando: '1 passo(s), começando por: build', ok: true, em: velha })
    registrarNoIndiceDoAmbiente(pasta, 'lab', { atividade: 'outra', ambiente: 'homologacao', tipo: 'publicação', comando: 'de outra', ok: true })
    registrarNoIndiceDoAmbiente(pasta, 'lab', { atividade: SLUG, ambiente: 'homologacao', tipo: 'leitura', comando: 'tail log', ok: true })
    const arq = join(pasta, 'sessoes', 'consultas-ao-ambiente-lab.jsonl')
    writeFileSync(arq, `${readFileSync(arq, 'utf8')}{linha estragada sem fecha\n`, 'utf8')
    const fs = { existsSync, readFileSync }
    const todas = entradasDaAtividade(pasta, 'lab', SLUG, fs)
    ok('só as entradas da atividade, inclusive a de 20 dias, e a linha estragada fica de fora', todas.length === 2 && todas.every((e) => e.atividade === SLUG) && todas.some((e) => e.tipo === 'publicação'), JSON.stringify(todas))
    const r = publicacaoDefasada({ entradasDoIndice: todas, fases: [{ numero: 1, nome: 'Código', estado: 'ok', repositorio: 'Api', concluidaEmIso: new Date().toISOString() }], slug: SLUG })
    ok('ponta a ponta: publicação de 20 dias atrás + fase de código concluída agora → defasada', r.defasada)
    ok('arquivo ausente → nenhuma entrada (regra inerte)', entradasDaAtividade(join(pasta, 'nada'), 'lab', SLUG, fs).length === 0)
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

rmSync(dirBundle, { recursive: true, force: true })
console.log(`\n${falhas === 0 ? `OK — ${total} verificações` : `${falhas} FALHA(S) em ${total} verificações`}`)
process.exit(falhas === 0 ? 0 : 1)
