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
 *  8. B2 (avaliação de 30/10, QA): por REPOSITÓRIO — com entradas que trazem `repositorios`, a fase do Web se compara à última publicação
 *     do Web, não à da Api; sem o campo, vale a da atividade, como antes.
 *  9. B2: impressão digital — o envio com `impressao: 'diferente'` sem envio/publicação ok depois recusa (QA e concluir, e a pendência de
 *     publicação NÃO libera); um envio ok posterior limpa; uma tentativa posterior que FALHOU não limpa.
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

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBundle = mkdtempSync(join(DIST_TESTE, 'publicacao-no-ar-'))
function bundlar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}
const { publicacaoDefasada, ultimaPublicacaoDaAtividade, ultimaPublicacaoDoRepositorio, envioComImpressaoDiferente, ehFaseDeCodigoOk, horaLocal, contaComoPublicacao } = await import(bundlar('src/main/publicacaoNoAr.ts', 'regra'))
const { entradasDaAtividade, registrarNoIndiceDoAmbiente } = await import(bundlar('src/main/indiceDoAmbiente.ts', 'indice'))

// As horas são montadas em Brasília (UTC-3), que é o que `horaLocal`/`horaAgora()` mostram, para o teste valer em qualquer fuso do processo.
const em = (h, m) => new Date(Date.UTC(2026, 9, 30, h + 3, m, 0)).toISOString() // Brasília = UTC-3 (G2 de 15/11)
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
  // 05/11 (6.1 da REIN): a decisão "pendência" da triagem não abria a única porta para o fechamento.
  {
    const pendencias = [{ titulo: 'Publicação fica para depois', motivo: 'decisão da triagem' }]
    const args = { entradasDoIndice: [publ(0, 8)], fases: [fase(1, 'Botão', 0, 30)], slug: SLUG, pendencias }
    ok('sem QA, a pendência de publicação libera a entrega ao fechamento', !publicacaoDefasada({ ...args, para: 'fechamento' }).defasada)
    ok('sem pendência, a entrega ao fechamento continua recusada e ensina a saída', publicacaoDefasada({ ...args, para: 'fechamento', pendencias: [] }).mensagem.includes('republicar_no_ambiente'))
    ok('com QA, a pendência não libera: ela provaria código velho', publicacaoDefasada({ ...args, para: 'qa' }).defasada)
  }
  const leitura = publicacaoDefasada({ entradasDoIndice: [publ(0, 8, { tipo: 'leitura' }), publ(0, 9, { tipo: 'escrita' }), publ(0, 10, { tipo: 'sql' })], fases: [fase(1, 'Botão', 0, 30)], slug: SLUG })
  ok('leitura, sql e escrita (executar_no_ambiente) não são publicação nem envio', !leitura.defasada && leitura.ultimaPublicacao === null)
}

console.log('\n(2) Publicação depois de todas as fases: ok')
{
  const r = publicacaoDefasada({ entradasDoIndice: [publ(1, 11)], fases: [fase(11, 'Corrigir botão', 0, 40), fase(12, 'Corrigir API', 0, 55, { repositorio: 'Ctrle7Api' })], slug: SLUG })
  ok('todas as fases de código foram julgadas ok ANTES da publicação → não defasada', !r.defasada && r.mensagem === '' && r.fasesDepois.length === 0)
  ok('...e a última publicação vem preenchida (o julgar_fase usa)', r.ultimaPublicacao?.ambiente === 'homologacao' && horaLocal(r.ultimaPublicacao.em) === '01:11')
}

console.log('\n(2b) 05/11: fase do repositório "projeto" depois da publicação não pede republicar (o script de prova da 6.1)')
{
  const prova = fase(6, 'Script de prova', 1, 40, { repositorio: 'projeto' })
  ok('ehFaseDeCodigoOk: fase de projeto não é código publicado', !ehFaseDeCodigoOk(prova))
  const r = publicacaoDefasada({ entradasDoIndice: [publ(1, 11)], fases: [fase(1, 'Rotas', 0, 40), prova], slug: SLUG })
  ok('só a fase de projeto veio depois da publicação → não defasada, a entrega passa', !r.defasada && r.fasesDepois.length === 0, r.mensagem)
  const c = publicacaoDefasada({ entradasDoIndice: [publ(1, 11)], fases: [fase(1, 'Rotas', 0, 40), prova], slug: SLUG, para: 'concluir' })
  ok('...e o concluir também passa', !c.defasada, c.mensagem)
  const comCodigo = publicacaoDefasada({ entradasDoIndice: [publ(1, 11)], fases: [fase(1, 'Rotas', 1, 50), prova], slug: SLUG })
  ok('fase de código depois da publicação continua pedindo republicar, e a de projeto não entra na lista', comCodigo.defasada && comCodigo.fasesDepois.length === 1 && comCodigo.fasesDepois[0].numero === 1)
}

console.log('\n(3) Fase de código ok depois da publicação: defasada (o caso do C6)')
{
  const r = publicacaoDefasada({ entradasDoIndice: [publ(0, 8)], fases: [fase(10, 'Tela de busca', 0, 5), fase(11, 'Corrigir botão Criar OS', 0, 31)], slug: SLUG, para: 'qa' })
  ok('defasada, com a fase 11 (e só ela) em fasesDepois', r.defasada && r.fasesDepois.length === 1 && r.fasesDepois[0].numero === 11, JSON.stringify(r.fasesDepois))
  ok('a mensagem cita o ambiente e a hora da publicação (00:08) e o comando', r.mensagem.includes('"homologacao"') && r.mensagem.includes('publicação das 00:08') && r.mensagem.includes('npm run build'), r.mensagem)
  ok('...a fase, o nome, o repositório e a hora em que ela concluiu (00:31)', r.mensagem.includes('fase 11 (Corrigir botão Criar OS, repositório Ctrle7Web) concluída às 00:31'), r.mensagem)
  ok('...e a saída: fase de ambiente com publicar_no_ambiente, e o caso que a motivou', r.mensagem.includes('Republique antes') && r.mensagem.includes('republicar_no_ambiente') && r.mensagem.includes('a QA provaria código velho') && r.mensagem.includes('C6'), r.mensagem)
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

console.log('\n(8) B2 — por repositório: a publicação da Api não cobre a fase do Web')
{
  // O caso da REIN: Web publicado às 00:08, fase do Web corrigida às 00:30, Api publicada às 01:00. Antes, a última publicação (01:00) cobria tudo.
  const web = publ(0, 8, { repositorios: ['Ctrle7Web'], comando: '3 passo(s), começando por: build Ctrle7Web' })
  const api = publ(1, 0, { repositorios: ['Ctrle7Api'], comando: '2 passo(s), começando por: /srv/api.novo → /srv/api' })
  const faseWeb = fase(11, 'Corrigir botão', 0, 30, { repositorio: 'Ctrle7Web' })
  const faseApi = fase(12, 'Rota', 0, 50, { repositorio: 'Ctrle7Api' })
  const r = publicacaoDefasada({ entradasDoIndice: [web, api], fases: [faseWeb, faseApi], slug: SLUG })
  ok('fase do Web (00:30) depois da publicação do Web (00:08) → defasada, mesmo com a Api publicada às 01:00', r.defasada && r.fasesDepois.map((f) => f.numero).join() === '11', JSON.stringify(r.fasesDepois))
  ok('...a mensagem cita a publicação DO REPOSITÓRIO (00:08, build Ctrle7Web) e diz "para o repositório Ctrle7Web"', r.mensagem.includes('para o repositório Ctrle7Web') && r.mensagem.includes('publicação das 00:08') && r.mensagem.includes('build Ctrle7Web') && !r.mensagem.includes('01:00'), r.mensagem)
  ok('...e a última publicação da atividade continua sendo a da Api (01:00), para quem só quer saber a última', horaLocal(r.ultimaPublicacao.em) === '01:00')
  const webDepois = publicacaoDefasada({ entradasDoIndice: [web, api, publ(1, 10, { repositorios: ['Ctrle7Web'] })], fases: [faseWeb, faseApi], slug: SLUG })
  ok('publicação do Web depois da fase do Web (01:10) → ok', !webDepois.defasada)
  const semCampo = publicacaoDefasada({ entradasDoIndice: [publ(0, 8), publ(1, 0)], fases: [faseWeb, faseApi], slug: SLUG })
  ok('entradas SEM `repositorios` (as de hoje): vale a última da atividade (01:00) → ok, como antes', !semCampo.defasada)
  const mista = publicacaoDefasada({ entradasDoIndice: [publ(0, 8), api], fases: [faseWeb, faseApi], slug: SLUG })
  ok('repositório que nenhuma entrada nomeia (Web) cai na última da atividade (01:00) — a regra não inventa que ele nunca foi publicado', !mista.defasada)
  const umaPasta = publicacaoDefasada({ entradasDoIndice: [web, api], fases: [fase(13, 'X', 0, 30, { repositorio: undefined })], slug: SLUG })
  ok('fase sem repositório (projeto de uma pasta) compara com a última da atividade (01:00) → ok', !umaPasta.defasada)
  ok('ultimaPublicacaoDoRepositorio isolada: a do Web é a das 00:08; de um repositório que ninguém nomeia é null; entrada ok:false não conta', horaLocal(ultimaPublicacaoDoRepositorio([web, api], SLUG, 'Ctrle7Web').em) === '00:08' && ultimaPublicacaoDoRepositorio([web, api], SLUG, 'Mobile') === null && ultimaPublicacaoDoRepositorio([{ ...web, ok: false }], SLUG, 'Ctrle7Web') === null)
  const duasDepois = publicacaoDefasada({ entradasDoIndice: [web, api], fases: [faseWeb, fase(14, 'Outra do Web', 0, 45, { repositorio: 'Ctrle7Web' })], slug: SLUG })
  ok('duas fases do Web depois da publicação do Web: as duas em fasesDepois, no plural', duasDepois.fasesDepois.length === 2 && duasDepois.mensagem.includes('às fases 11'), duasDepois.mensagem)
}

console.log('\n(9) B2 — impressão digital: o envio que chegou DIFERENTE recusa até um envio/publicação ok depois')
{
  const diferente = publ(0, 20, { tipo: 'envio', ok: false, impressao: 'diferente', comando: '/srv/web.novo ← provas/web' })
  const r = publicacaoDefasada({ entradasDoIndice: [publ(0, 8), diferente], fases: [fase(1, 'Botão', 0, 5)], slug: SLUG, para: 'qa' })
  ok('envio diferente depois da publicação ok, sem nada ok depois → defasada, com envioDiferente preenchido e fasesDepois vazia', r.defasada && r.envioDiferente?.em === diferente.em && r.fasesDepois.length === 0, JSON.stringify(r))
  ok('...a mensagem da QA diz a hora, o comando, "impressão digital DIFERENTE" e a saída (reenviar e conferir "igual nos dois lados")', r.mensagem.includes('00:20') && r.mensagem.includes('/srv/web.novo') && r.mensagem.includes('impressão digital DIFERENTE') && r.mensagem.includes('igual nos dois lados') && r.mensagem.includes('A QA provaria'), r.mensagem)
  const soDiferente = publicacaoDefasada({ entradasDoIndice: [diferente], fases: [], slug: SLUG })
  ok('só o envio diferente (nenhuma publicação ok na atividade) também recusa — antes a regra era inerte aqui', soDiferente.defasada && soDiferente.ultimaPublicacao === null, soDiferente.mensagem)
  const concluir = publicacaoDefasada({ entradasDoIndice: [publ(0, 8), diferente], fases: [], slug: SLUG, para: 'concluir', pendencias: [{ titulo: 'Republicar a homologação', motivo: 'depois' }] })
  ok('concluir: recusa com a mensagem do concluir, e a pendência de publicação NÃO libera (o Jean adiou publicar, não aceitou publicar errado)', concluir.defasada && concluir.liberadaPor === null && concluir.mensagem.includes('Concluir agora'), concluir.mensagem)
  const limpo = publicacaoDefasada({ entradasDoIndice: [publ(0, 8), diferente, publ(0, 30, { tipo: 'envio', impressao: 'igual' })], fases: [fase(1, 'Botão', 0, 5)], slug: SLUG })
  ok('um envio ok DEPOIS do diferente limpa a divergência → não defasada', !limpo.defasada && limpo.envioDiferente === null)
  const falhouDepois = publicacaoDefasada({ entradasDoIndice: [publ(0, 8), diferente, publ(0, 30, { tipo: 'envio', ok: false })], fases: [], slug: SLUG })
  ok('uma tentativa posterior que FALHOU não limpa', falhouDepois.defasada && falhouDepois.envioDiferente?.em === diferente.em)
  const antes = publicacaoDefasada({ entradasDoIndice: [diferente, publ(0, 40)], fases: [], slug: SLUG })
  ok('publicação ok depois do diferente limpa também', !antes.defasada)
  const outra = publicacaoDefasada({ entradasDoIndice: [{ ...diferente, atividade: 'outra' }], fases: [], slug: SLUG })
  ok('envio diferente de OUTRA atividade não conta', !outra.defasada)
  ok('impressao "igual" ou "nao-conferida" (ou ausente) com ok:false é falha comum do envio: não é divergência', !publicacaoDefasada({ entradasDoIndice: [publ(0, 20, { tipo: 'envio', ok: false, impressao: 'nao-conferida' }), publ(0, 21, { tipo: 'envio', ok: false })], fases: [], slug: SLUG }).defasada)
  ok('envioComImpressaoDiferente isolada', envioComImpressaoDiferente([publ(0, 8), diferente], SLUG)?.em === diferente.em && envioComImpressaoDiferente([publ(0, 8)], SLUG) === null)
  const publicacaoDiferente = publicacaoDefasada({ entradasDoIndice: [publ(0, 50, { ok: false, impressao: 'diferente' })], fases: [], slug: SLUG })
  ok('um plano de publicar_no_ambiente cujo envio chegou DIFERENTE também recusa, e a mensagem diz "a última publicação"', publicacaoDiferente.defasada && publicacaoDiferente.mensagem.startsWith('a última publicação para "homologacao"'), publicacaoDiferente.mensagem)
  // Quando há divergência E fase depois da publicação, a divergência fala primeiro (um servidor quebrado vem antes de um servidor velho).
  const ambos = publicacaoDefasada({ entradasDoIndice: [publ(0, 8), diferente], fases: [fase(1, 'Botão', 0, 30)], slug: SLUG })
  ok('divergência e defasagem juntas: a mensagem é a da impressão digital', ambos.defasada && ambos.mensagem.includes('impressão digital DIFERENTE'))
}

console.log('\n(10) 01/11 (REIN, Ctrle): o git que troca o código no clone conta; o envio de provas/ não conta; o índice guarda o commit no ar')
{
  const escrita = (h, m, comando, extra = {}) => ({ em: em(h, m), atividade: SLUG, ambiente: 'teste05', tipo: 'escrita', comando, ok: true, ...extra })
  ok('git checkout -B da branch conta como publicação', contaComoPublicacao({ tipo: 'escrita', comando: 'git checkout -B mikoshi/x origin/mikoshi/x' }))
  ok('git pull, git -C <pasta> switch e git reset --hard também', ['git pull --ff-only', 'git -C /var/www/html/teste05 switch 6.6.0.1', 'git reset --hard origin/x', 'git merge --ff-only origin/x'].every((c) => contaComoPublicacao({ tipo: 'escrita', comando: c })))
  ok('git fetch, php da prova e rm não contam', ['git fetch origin x', 'php /home/atualizador/mikoshi-prova/f3/prova.php --multi=8', 'rm -rf /home/atualizador/mikoshi-prova/f3'].every((c) => !contaComoPublicacao({ tipo: 'escrita', comando: c })))
  ok('o envio da pasta provas/ da atividade não conta; o envio do build conta', !contaComoPublicacao({ tipo: 'envio', comando: '/home/jean/atividades/s/provas/f3 → /home/atualizador/mikoshi-prova/f3' }) && contaComoPublicacao({ tipo: 'envio', comando: '/home/jean/projetos/rein/Ctrle7Web/dist → /var/www/html/c7/web/6.6.0.novo' }))
  // O caso real: prova enviada às 04:39 e fase 1 corrigida às 04:42; o techlead pôs o teste05 na branch às 05:21 por executar_no_ambiente.
  const entradas = [
    { em: em(4, 39), atividade: SLUG, ambiente: 'teste05', tipo: 'envio', comando: '/home/jean/atividades/s/provas/f3 → /home/atualizador/mikoshi-prova/f3', ok: true, impressao: 'igual' },
    escrita(4, 38, 'git checkout -B mikoshi/x origin/mikoshi/x'),
    escrita(5, 21, 'git checkout -B mikoshi/x origin/mikoshi/x')
  ]
  const r = publicacaoDefasada({ entradasDoIndice: entradas, fases: [fase(1, 'Rota pelos métodos', 4, 42, { repositorio: 'Ctrle' })], slug: SLUG })
  ok('o checkout das 05:21 cobre a fase das 04:42 — sem plano de publicação de faz-de-conta', !r.defasada && r.ultimaPublicacao?.tipo === 'escrita', JSON.stringify(r))
  const r2 = publicacaoDefasada({ entradasDoIndice: entradas.slice(0, 2), fases: [fase(1, 'Rota pelos métodos', 4, 42, { repositorio: 'Ctrle' })], slug: SLUG })
  ok('só o checkout das 04:38 (antes da fase): defasada, e a mensagem diz "troca de código no clone", não "entrega de arquivo" da prova', r2.defasada && r2.mensagem.includes('troca de código no clone') && !r2.mensagem.includes('entrega de arquivo'), r2.mensagem)
  const pasta = mkdtempSync(join(tmpdir(), 'mikoshi-publicacao-no-ar-'))
  try {
    registrarNoIndiceDoAmbiente(pasta, 'lab', { atividade: SLUG, ambiente: 'teste05', tipo: 'publicação', comando: '2 passo(s)', ok: true, noAr: 'e48b75911 api/v1: correções do review' })
    const lidas = entradasDaAtividade(pasta, 'lab', SLUG, { existsSync, readFileSync })
    ok('o índice guarda e devolve o commit no ar (noAr)', lidas[0]?.noAr === 'e48b75911 api/v1: correções do review', JSON.stringify(lidas))
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

rmSync(dirBundle, { recursive: true, force: true })
console.log(`\n${falhas === 0 ? `OK — ${total} verificações` : `${falhas} FALHA(S) em ${total} verificações`}`)
process.exit(falhas === 0 ? 0 : 1)
