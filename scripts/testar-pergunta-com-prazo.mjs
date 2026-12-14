#!/usr/bin/env node
/**
 * TESTE SECO da pergunta com prazo (decisão do Jean, 14/12): `perguntar_ao_jean` com `recomendacao` espera 15 min (padrão); sem resposta, a
 * chamada volta dizendo para SEGUIR a recomendação, e isso NÃO é resposta do Jean.
 *
 * Quatro partes, sem modelo e sem VPS:
 *  1. As funções puras (`src/main/agentes/prazo-da-pergunta.ts`) e as duas guardas que aceitam o prazo (`suite_vermelha_aceita`, a dispensa da QA),
 *     com a prova de que as outras guardas não o enxergam.
 *  2. O `perguntar()` REAL da ponte (`ponte/ponte-arquiteta.mjs`), num HOME temporário: o prazo vence, a resposta do Jean antes vale, a corrida
 *     no instante do vencimento, o gate que nunca vence.
 *  3. A ferramenta `perguntar_ao_jean` de verdade (bundle da Arquiteta): quem ganha prazo, cada exceção, o teto de 3, a pergunta repetida, o que
 *     fica gravado (e o que NÃO fica) e o texto devolvido.
 *  4. O bloco "Decidi sem a sua resposta" nos dois cartões e a medição (`esperasDoJean`).
 *
 * Rode com `npm run test:pergunta-com-prazo`.
 */
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..')
let total = 0
let falhou = 0
function ok(rotulo, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${rotulo}`)
  else {
    falhou++
    console.log(`  ✗ ${rotulo}${detalhe ? ` — ${detalhe}` : ''}`)
  }
}
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))

if (!process.env.ARQUITETA_BUNDLE) execSync('npm run --silent build:ponte:arquiteta', { stdio: 'inherit', cwd: RAIZ })
const A = await import(pathToFileURL(resolve(process.env.ARQUITETA_BUNDLE ?? join(RAIZ, 'ponte/arquiteta.bundle.mjs'))).href)

// Um bundle só com o que as partes 1 precisam (dentro de node_modules, ignorado pelo git, para resolver os pacotes).
const pastaTmp = mkdtempSync(join(RAIZ, 'node_modules', '.tmp-prazo-'))
const saida = join(pastaTmp, 'prazo.mjs')
await build({
  stdin: {
    contents: `export * from './src/main/agentes/prazo-da-pergunta'
export { respostaQueAceitaVermelho } from './src/main/agentes/ferramentas-fechamento'
export { jeanFoiPerguntadoSobreAQa } from './src/main/agentes/ferramentas-triagem'`,
    resolveDir: RAIZ,
    loader: 'ts'
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: saida,
  logLevel: 'silent'
})
const P = await import(pathToFileURL(saida).href)

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('1) As funções puras e as guardas')
{
  ok('o padrão é 15 min', P.PRAZO_PADRAO_MIN === 15 && P.prazoDaPerguntaMs({}) === 900_000)
  ok('o teto é 3', P.TETO_DE_DECISOES_POR_PRAZO === 3)
  ok('a variável muda o prazo (minutos, aceita fração e vírgula)', P.prazoDaPerguntaMs({ [P.VARIAVEL_DO_PRAZO]: '2' }) === 120_000 && P.prazoDaPerguntaMs({ [P.VARIAVEL_DO_PRAZO]: '0,5' }) === 30_000)
  ok('0 desliga', P.prazoDaPerguntaMs({ [P.VARIAVEL_DO_PRAZO]: '0' }) === null)
  ok('valor inválido ou negativo volta ao padrão', P.prazoDaPerguntaMs({ [P.VARIAVEL_DO_PRAZO]: 'abc' }) === 900_000 && P.prazoDaPerguntaMs({ [P.VARIAVEL_DO_PRAZO]: '-3' }) === 900_000)

  const base = { prazoMs: 900_000, recomendacao: 'A', checkpoint: false, triagemAberta: false, faseDeAmbienteEmCurso: false, pedeConcluirSemMerge: false, decisoesPorPrazo: 0, rodadaDeTeste: false }
  ok('pergunta com recomendação ganha prazo', P.motivoDeNaoTerPrazo(base) === null)
  ok('sem recomendação espera o Jean', P.motivoDeNaoTerPrazo({ ...base, recomendacao: undefined }) === 'sem-recomendacao')
  ok('checkpoint de replanejamento espera o Jean', P.motivoDeNaoTerPrazo({ ...base, checkpoint: true }) === 'checkpoint')
  ok('triagem aberta espera o Jean', P.motivoDeNaoTerPrazo({ ...base, triagemAberta: true }) === 'triagem')
  ok('fase de ambiente em curso espera o Jean', P.motivoDeNaoTerPrazo({ ...base, faseDeAmbienteEmCurso: true }) === 'ambiente')
  ok('pergunta de concluir sem merge espera o Jean', P.motivoDeNaoTerPrazo({ ...base, pedeConcluirSemMerge: true }) === 'sem-merge')
  ok('com 3 decisões por prazo espera o Jean', P.motivoDeNaoTerPrazo({ ...base, decisoesPorPrazo: 3 }) === 'teto' && P.motivoDeNaoTerPrazo({ ...base, decisoesPorPrazo: 2 }) === null)
  ok('rodada de teste não tem prazo', P.motivoDeNaoTerPrazo({ ...base, rodadaDeTeste: true }) === 'teste')
  ok('prazo desligado (0) não tem prazo', P.motivoDeNaoTerPrazo({ ...base, prazoMs: null }) === 'desligado')

  const t = P.textoDoPrazoVencido({ prazoMin: 15, opcao: 'Tirar dos cinco pontos', porque: 'Fica coerente com o C1.', restantes: 2 })
  ok('o texto diz que NÃO foi resposta do Jean', /NÃO respondeu/.test(t) && /NÃO é resposta dele/.test(t), t)
  ok('o texto diz qual opção seguir, o cartão do merge e que ela não escreve "o Jean decidiu"', t.includes('"Tirar dos cinco pontos"') && /cartão do merge/.test(t) && /Nunca escreva "o Jean decidiu"/.test(t), t)

  const depois = '2026-12-14T12:00:00.000Z'
  const antes = '2026-12-14T11:00:00.000Z'
  const decisao = { em: depois, prazoMin: 15, resumo: 'o que fazer com a suite vermelha', pergunta: 'O que fazer com a suíte vermelha?', opcao: 'Aceitar o vermelho conhecido', porque: 'a falha já existia na base' }
  const a = { perguntasRespondidas: [], decisoesPorPrazo: [decisao] }
  const vistas = P.respostasParaAsGuardas(a)
  ok('as guardas que aceitam o prazo veem a decisão (opção + porquê, com a hora)', vistas.length === 1 && vistas[0].resposta === 'Aceitar o vermelho conhecido — a falha já existia na base' && vistas[0].em === depois)
  ok('suite_vermelha_aceita ACEITA a decisão por prazo', P.respostaQueAceitaVermelho(vistas, antes, 'aceitar o vermelho conhecido') !== null)
  ok('suite_vermelha_aceita: decisão ANTES da medida não vale', P.respostaQueAceitaVermelho(vistas, '2026-12-14T13:00:00.000Z', 'aceitar o vermelho conhecido') === null)
  ok('quem lê só `perguntasRespondidas` (as outras guardas) NÃO vê o prazo', P.respostaQueAceitaVermelho(a.perguntasRespondidas, antes, 'aceitar o vermelho conhecido') === null)
  const qa = { perguntasRespondidas: [], decisoesPorPrazo: [{ ...decisao, resumo: 'como fazer a qa das telas depois do merge', opcao: 'Verificação depois do merge', porque: undefined }] }
  ok('a dispensa da QA ACEITA a decisão por prazo', P.jeanFoiPerguntadoSobreAQa(P.respostasParaAsGuardas(qa)) === true)
  ok('a dispensa da QA: sem o prazo na lista, a QA continua exigida', P.jeanFoiPerguntadoSobreAQa(qa.perguntasRespondidas) === false)
  const semMerge = { perguntasRespondidas: [], comentariosDoJean: [], decisoesPorPrazo: [{ ...decisao, resumo: 'concluir sem merge', pergunta: 'Concluo sem merge?', opcao: 'Concluir sem merge' }] }
  ok('concluir sem merge NÃO enxerga a decisão por prazo', A.pedidoDoJeanDeConcluirSemMerge(semMerge, null) === null)
  ok('o bloco do cartão vem vazio sem decisão', P.blocoDasDecisoesPorPrazo([]) === '' && P.blocoDasDecisoesPorPrazo(undefined) === '' && A.blocoDoPrazoNoTopo({}) === '')
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n2) O perguntar() da ponte')
{
  const casa = mkdtempSync(join(tmpdir(), 'mikoshi-prazo-ponte-'))
  mkdirSync(join(casa, 'mikoshi-ponte', 'sessoes'), { recursive: true })
  process.env.HOME = casa
  process.argv[4] = 'arq-prazo'
  const eventos = []
  const escreverOriginal = process.stdout.write.bind(process.stdout)
  const logOriginal = console.log
  // Durante a captura dos eventos da ponte o `console.log` do teste vai direto ao stream de verdade.
  console.log = (...partes) => escreverOriginal(`${partes.join(' ')}\n`)
  process.stdout.write = (chunk, ...resto) => {
    for (const linha of String(chunk).split('\n')) {
      if (!linha.trim()) continue
      try {
        eventos.push(JSON.parse(linha))
      } catch {
        // linha de outro assunto
      }
    }
    return typeof resto.at(-1) === 'function' ? resto.at(-1)() : true
  }
  const sessoes = join(casa, 'mikoshi-ponte', 'sessoes')
  const arqPergunta = join(sessoes, 'arq-prazo.pergunta.json')
  const arqResposta = join(sessoes, 'arq-prazo.resposta.json')
  // O `fs.watch` que a ponte usa pode ser desligado por um caso (`semWatcher`): sem ele só o poll de 5 s e o vencimento leem a resposta, que é
  // o que torna a corrida do vencimento determinística (o `watch` entregaria a resposta antes e o teste não provaria a releitura).
  const watchDeVerdade = fs.watch
  let semWatcher = false
  fs.watch = (...a) => (semWatcher ? { close: () => undefined } : watchDeVerdade(...a))
  syncBuiltinESMExports()
  const { perguntar } = await import(pathToFileURL(join(RAIZ, 'ponte/ponte-arquiteta.mjs')).href)
  const opcoes = [
    { rotulo: 'Opção A', porque: 'o caminho que eu recomendo' },
    { rotulo: 'Opção B', porque: 'o outro caminho possível' }
  ]
  const lerPergunta = () => JSON.parse(readFileSync(arqPergunta, 'utf8'))
  const doTipo = (id) => eventos.filter((e) => e.event === 'resposta' && e.id === id)
  try {
    {
      const inicio = Date.now()
      const p = perguntar({ tipo: 'pergunta', texto: 'Qual caminho seguir?', opcoes, recomendacao: 'Opção A', prazoMs: 400 })
      await esperar(100)
      const aberta = lerPergunta()
      ok('o `.pergunta.json` ganha `venceEm` (hora + prazo)', typeof aberta.venceEm === 'string' && Math.abs(Date.parse(aberta.venceEm) - Date.parse(aberta.em) - 400) < 60, aberta.venceEm)
      const r = await p
      ok('o prazo vence: volta `porPrazo`, sem aprovar', r.porPrazo === true && r.aprovado === false, JSON.stringify(r))
      ok('só voltou depois do prazo', Date.now() - inicio >= 380)
      ok('o cartão sai do disco', !existsSync(arqPergunta) && !existsSync(arqResposta))
      const ev = doTipo(aberta.id)
      ok('o evento `resposta` diz `respondidoPor: "prazo"` (não é o Jean)', ev.length === 1 && ev[0].respondidoPor === 'prazo' && ev[0].aprovado === false, JSON.stringify(ev))
    }
    {
      const p = perguntar({ tipo: 'pergunta', texto: 'Outra dúvida?', opcoes, recomendacao: 'Opção A', prazoMs: 1500 })
      await esperar(100)
      const aberta = lerPergunta()
      writeFileSync(arqResposta, JSON.stringify({ id: aberta.id, texto: 'Opção B — o outro caminho possível' }))
      const r = await p
      ok('a resposta do Jean antes do prazo vale', r.texto.startsWith('Opção B') && !r.porPrazo, JSON.stringify(r))
      await esperar(1600)
      ok('o temporizador do prazo morre com a resposta (nenhum evento de prazo depois)', doTipo(aberta.id).every((e) => e.respondidoPor !== 'prazo') && doTipo(aberta.id).length === 1)
    }
    {
      // A corrida: a resposta é gravada um instante ANTES de o prazo vencer, sem `fs.watch` para entregá-la e com o poll de 5 s longe. Quem salva a
      // resposta do Jean é a releitura que o vencimento faz antes de decidir.
      semWatcher = true
      setTimeout(() => writeFileSync(arqResposta, JSON.stringify({ texto: 'Jean, no último instante' })), 250)
      const r = await perguntar({ tipo: 'pergunta', texto: 'E agora, qual?', opcoes, recomendacao: 'Opção A', prazoMs: 300 })
      semWatcher = false
      ok('a resposta que chega no instante do vencimento vale (o Jean não perde para o relógio)', r.texto === 'Jean, no último instante' && !r.porPrazo, JSON.stringify(r))
      ok('e não sobra cartão nem resposta no disco', !existsSync(arqPergunta) && !existsSync(arqResposta))
    }
    {
      let resolvido = false
      const p = perguntar({ tipo: 'gate-merge', texto: 'Posso mergear?', prazoMs: 150 }).then((r) => {
        resolvido = true
        return r
      })
      await esperar(100)
      ok('o gate nunca ganha prazo: o `.pergunta.json` não tem `venceEm`', !('venceEm' in lerPergunta()))
      await esperar(500)
      ok('o gate segue esperando o Jean depois do prazo', resolvido === false)
      writeFileSync(arqResposta, JSON.stringify({ id: lerPergunta().id, texto: 'Aprovado pela tela.', aprovado: true }))
      const r = await p
      ok('e vale a resposta dele', r.aprovado === true && !r.porPrazo)
    }
    {
      let resolvido = false
      const p = perguntar({ tipo: 'pergunta', texto: 'Sem prazo nenhum?', opcoes, recomendacao: 'Opção A' }).then((r) => {
        resolvido = true
        return r
      })
      await esperar(400)
      ok('sem `prazoMs` a pergunta espera para sempre, como antes', resolvido === false && !('venceEm' in lerPergunta()))
      writeFileSync(arqResposta, JSON.stringify({ id: lerPergunta().id, texto: 'Opção A' }))
      await p
    }
  } finally {
    process.stdout.write = escreverOriginal
    console.log = logOriginal
  }
  rmSync(casa, { recursive: true, force: true })
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n3) A ferramenta perguntar_ao_jean')

const OPCOES = [
  { rotulo: 'Tirar dos cinco pontos', porque: 'Uma fase de correção deixa o kit coerente com o C1.' },
  { rotulo: 'Deixar como está', porque: 'Registra a diferença como pendência conhecida.' }
]
const FRASE = 'preciso saber qual correção do bloqueio do kit você prefere, com a minha recomendação'

async function comSessao(teste) {
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-pergunta-prazo-'))
  mkdirSync(join(base, '.IA'), { recursive: true })
  const cartoes = []
  const comportamento = { resposta: { texto: 'Tirar dos cinco pontos — Uma fase de correção.', aprovado: false } }
  const servidor = A.criarFerramentasArquiteta({
    home: base,
    base,
    projeto: { apelido: 'teste-prazo', pasta: base, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async (p) => {
      cartoes.push(p)
      return comportamento.resposta
    },
    avisar: () => {}
  })
  const chamar = async (args) => {
    const r = await servidor.instance._registeredTools.perguntar_ao_jean.handler(args, {})
    return { texto: r.content[0].text, isError: r.isError === true }
  }
  await servidor.instance._registeredTools.iniciar_atividade.handler({ titulo: 'Atividade da pergunta com prazo', objetivo: 'provar o prazo da pergunta' }, {})
  const pasta = join(base, 'atividades', readdirSync(join(base, 'atividades'))[0])
  const arquivo = join(pasta, 'atividade.json')
  const lerA = () => JSON.parse(readFileSync(arquivo, 'utf8'))
  const mudarA = (f) => writeFileSync(arquivo, JSON.stringify(f(lerA()), null, 2))
  try {
    await teste({ chamar, cartoes, comportamento, lerA, mudarA })
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
}
const comRecomendacao = (pergunta, extra = {}) => ({ pergunta, opcoes: OPCOES, recomendacao: 'Tirar dos cinco pontos', fraseParaOJean: FRASE, ...extra })

delete process.env[P.VARIAVEL_DO_PRAZO]

await comSessao(async ({ chamar, cartoes, comportamento, lerA }) => {
  await chamar(comRecomendacao('O review final achou um bloqueio na fase 5 do kit. Como corrijo?'))
  ok('com recomendação a pergunta sai com `prazoMs` de 15 min', cartoes.at(-1).prazoMs === 900_000, String(cartoes.at(-1).prazoMs))
  ok('o Jean respondendo: vale como sempre (`perguntasRespondidas`) e nada vai para `decisoesPorPrazo`', lerA().perguntasRespondidas?.length === 1 && !lerA().decisoesPorPrazo)

  await chamar({ pergunta: 'Qual o nome do módulo novo?', fraseParaOJean: FRASE })
  ok('sem recomendação não há prazo', cartoes.at(-1).prazoMs === undefined)
  await chamar({ pergunta: 'Qual banco uso, Postgres ou Mongo?', opcoes: OPCOES, fraseParaOJean: FRASE })
  ok('opções sem recomendação também não', cartoes.at(-1).prazoMs === undefined)

  process.env[P.VARIAVEL_DO_PRAZO] = '0'
  await chamar(comRecomendacao('Pergunta com o prazo desligado pela variável, qual caminho?'))
  ok('MIKOSHI_PRAZO_DA_PERGUNTA_MIN=0 desliga', cartoes.at(-1).prazoMs === undefined)
  process.env[P.VARIAVEL_DO_PRAZO] = '2'
  await chamar(comRecomendacao('Pergunta com o prazo de dois minutos pela variável, qual caminho?'))
  ok('a variável é lida a cada pergunta (2 min)', cartoes.at(-1).prazoMs === 120_000)
  delete process.env[P.VARIAVEL_DO_PRAZO]

  await chamar(comRecomendacao('Esta atividade pode concluir sem merge ou segue o fluxo?', { opcoes: [{ rotulo: 'Concluir sem merge', porque: 'A branch fica para depois.' }, { rotulo: 'Seguir para o merge', porque: 'O cartão do merge abre agora.' }], recomendacao: 'Seguir para o merge' }))
  ok('pergunta que casa com "concluir sem merge" não ganha prazo', cartoes.at(-1).prazoMs === undefined)

  const antesDoPrazo = cartoes.length
  const respondidasAntes = lerA().perguntasRespondidas.length
  const comentariosAntes = lerA().comentariosDoJean?.length ?? 0
  comportamento.resposta = { texto: '', aprovado: false, porPrazo: true }
  const r = await chamar(comRecomendacao('Qual correção do bloqueio do kit devo fazer agora na fase cinco?'))
  ok('o prazo vencendo NÃO é erro: a Arquiteta recebe o texto do prazo', !r.isError && /NÃO respondeu/.test(r.texto) && r.texto.includes('"Tirar dos cinco pontos"'), r.texto)
  ok('o texto não diz "O Jean respondeu"', !/O Jean respondeu/.test(r.texto))
  const a = lerA()
  ok('grava em `decisoesPorPrazo` (hora, prazo, pergunta, opção, porquê)', a.decisoesPorPrazo?.length === 1 && a.decisoesPorPrazo[0].opcao === 'Tirar dos cinco pontos' && a.decisoesPorPrazo[0].prazoMin === 15 && a.decisoesPorPrazo[0].porque === OPCOES[0].porque && /kit/.test(a.decisoesPorPrazo[0].pergunta) && !!a.decisoesPorPrazo[0].em, JSON.stringify(a.decisoesPorPrazo))
  ok('NÃO grava como resposta do Jean (`perguntasRespondidas` e comentários não crescem)', a.perguntasRespondidas.length === respondidasAntes && (a.comentariosDoJean?.length ?? 0) === comentariosAntes)
  ok('o texto diz quantas decisões por prazo ainda cabem (2)', /ainda aceita 2 decisão/.test(r.texto), r.texto)
  ok('a chamada chegou ao cartão uma vez', cartoes.length === antesDoPrazo + 1)

  const repetida = await chamar(comRecomendacao('Qual correção do bloqueio do kit devo fazer agora na fase cinco, então?'))
  ok('a mesma dúvida de novo: "já decidido por prazo: siga <opção>"', repetida.isError && repetida.texto.includes('já decidido por prazo: siga Tirar dos cinco pontos'), repetida.texto)
  ok('e não abre outro cartão', cartoes.length === antesDoPrazo + 1)
  comportamento.resposta = { texto: 'Deixar como está — Registra a diferença.', aprovado: false }
})

await comSessao(async ({ chamar, cartoes, comportamento, lerA, mudarA }) => {
  const decisao = (i) => ({ em: `2026-12-14T0${i}:00:00.000Z`, prazoMin: 15, resumo: `decisao ${i}`, pergunta: `Pergunta ${i}?`, opcao: 'Tirar dos cinco pontos' })
  mudarA((a) => ({ ...a, decisoesPorPrazo: [decisao(1), decisao(2)] }))
  await chamar(comRecomendacao('Com duas decisões por prazo ainda cabe uma, qual caminho?'))
  ok('com 2 decisões por prazo a pergunta ainda ganha prazo', cartoes.at(-1).prazoMs === 900_000)
  mudarA((a) => ({ ...a, decisoesPorPrazo: [decisao(1), decisao(2), decisao(3)] }))
  const r = await chamar(comRecomendacao('Com três decisões por prazo a pergunta espera o Jean, qual caminho?'))
  ok('com 3 (o teto) a pergunta NÃO ganha prazo e NÃO é recusada', cartoes.at(-1).prazoMs === undefined && !r.isError, r.texto)
  ok('o texto devolvido depois diz por quê', /esperou por ele/.test(r.texto) && /teto/.test(r.texto), r.texto)
  ok('e a resposta dele segue registrada como resposta do Jean', lerA().perguntasRespondidas?.length >= 1)
  comportamento.resposta = { texto: 'x', aprovado: false }
})

await comSessao(async ({ chamar, cartoes, mudarA }) => {
  mudarA((a) => ({ ...a, fases: [{ numero: 1, nome: 'Publicar no teste04', estado: 'em-curso', tipo: 'ambiente', tentativa: 1 }] }))
  await chamar(comRecomendacao('A prova no navegador da fase de ambiente passou, posso marcar a fase?'))
  ok('fase de ambiente em curso: a resposta dele é a prova, sem prazo', cartoes.at(-1).prazoMs === undefined)
})

await comSessao(async ({ chamar, cartoes, mudarA }) => {
  mudarA((a) => ({ ...a, teste: { rodada: 1, ate: 'merge', regua: '/tmp/x', ritmoDoDubleMs: 20_000 } }))
  await chamar(comRecomendacao('Na rodada de teste o dublê responde sozinho, qual caminho?'))
  ok('rodada de teste (dublê): prazo desligado', cartoes.at(-1).prazoMs === undefined)
})

await comSessao(async ({ cartoes, chamar }) => {
  // O checkpoint de replanejamento ignora a `recomendacao` do texto (o código a anula) e portanto nunca tem prazo.
  await chamar({ pergunta: 'Qual correção devo fazer agora na fase cinco do kit?', fraseParaOJean: FRASE })
  ok('sem recomendação no cartão não há campo `recomendacao` nem `prazoMs`', cartoes.at(-1).recomendacao === undefined && cartoes.at(-1).prazoMs === undefined)
})

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n4) Os cartões e a medição')
{
  const d1 = { em: '2026-12-14T15:32:00.000Z', prazoMin: 15, resumo: 'a', pergunta: 'Qual correção do bloqueio do kit?', opcao: 'Tirar dos cinco pontos' }
  const d2 = { em: '2026-12-14T17:10:00.000Z', prazoMin: 15, resumo: 'b', pergunta: 'Aceito o vermelho que já existia?', opcao: 'Aceitar o vermelho' }
  const bloco = P.blocoDasDecisoesPorPrazo([d1, d2])
  ok('o bloco traz o título com o prazo e, por item, a pergunta, a opção e a hora', bloco.includes('**Decidi sem a sua resposta (prazo de 15 min):**') && bloco.includes('12:32 — "Qual correção do bloqueio do kit?" → Tirar dos cinco pontos') && bloco.includes('14:10 — "Aceito o vermelho que já existia?" → Aceitar o vermelho'), bloco)
  const topo = A.blocoDoPrazoNoTopo({ decisoesPorPrazo: [d1] })
  ok('no cartão o bloco vai no TOPO, separado do resto por uma linha', topo.startsWith('**Decidi sem a sua resposta') && topo.endsWith('---\n\n'), topo)

  // O cartão de conclusão sem merge, de verdade: `okDaConclusaoSemMerge` com um `perguntar` que guarda o texto.
  const cartoes = []
  const opts = { perguntar: async (p) => (cartoes.push(p), { texto: 'Aprovado pela tela.', aprovado: true }) }
  const a = { titulo: 'Atividade X', decisoesPorPrazo: [d1] }
  await A.okDaConclusaoSemMerge(opts, a, 'Resultado da atividade', undefined, '\n\n**Merge:** nada a mergear.', 'não há o que mergear')
  ok('o cartão de conclusão sem merge traz o bloco, antes do "Concluir"', cartoes[0].texto.startsWith('**Decidi sem a sua resposta (prazo de 15 min)') && cartoes[0].texto.includes('**Concluir** —'), cartoes[0].texto.slice(0, 200))
  await A.okDaConclusaoSemMerge(opts, { titulo: 'Atividade Y' }, 'Resultado', undefined, '', 'não há o que mergear')
  ok('sem decisão por prazo o cartão de conclusão é o de sempre', cartoes[1].texto.startsWith('**Concluir** —'))
  // O cartão do merge é montado dentro de `concluir_atividade` (precisa de repositório, review e suíte); aqui só se confere que o mesmo
  // helper entra no texto dele, no topo, junto do aviso de pendência que bloqueia.
  const fonte = readFileSync(join(RAIZ, 'src/main/arquiteta.ts'), 'utf8')
  ok('o cartão do merge usa o mesmo bloco, logo depois do aviso de bloqueio', fonte.includes('texto: `${avisoDeBloqueio}${blocoDoPrazoNoTopo(atividades.obterAtiva() ?? a)}**Merge na base** —'))
  ok('o cartão de conclusão sem merge usa o mesmo bloco', fonte.includes('texto: `${blocoDoPrazoNoTopo(a)}**Concluir** — a atividade'))

  const { esperasDoJean } = await import(pathToFileURL(join(RAIZ, 'scripts/medir-atividade.mjs')).href)
  const em = (min) => new Date(Date.parse('2026-12-14T10:00:00.000Z') + min * 60_000).toISOString()
  const evs = [
    { event: 'pergunta', id: '1', em: em(0), tipo: 'pergunta', ator: 'arquiteta', recomendacao: 'A' },
    { event: 'resposta', id: '1', em: em(15), tipo: 'pergunta', respondidoPor: 'prazo', aprovado: false },
    { event: 'pergunta', id: '2', em: em(20), tipo: 'pergunta', ator: 'arquiteta' },
    { event: 'resposta', id: '2', em: em(25), tipo: 'pergunta' }
  ]
  const e = esperasDoJean(evs, Date.parse(em(30)))
  ok('`respondidoPor: "prazo"` não conta como espera do Jean (só os 5 min dele)', e.totalMs === 5 * 60_000, String(e.totalMs))
  ok('soma à parte (`prazoMs` = 15 min)', e.prazoMs === 15 * 60_000, String(e.prazoMs))
  ok('aparece na lista de esperas, marcado `prazo`', e.lista[0].respondidoPor === 'prazo' && e.lista[1].respondidoPor === 'jean')
  ok('o intervalo do prazo não entra nos intervalos de espera do Jean', e.intervalos.length === 1)
}

rmSync(pastaTmp, { recursive: true, force: true })
console.log(`\n${total - falhou}/${total} casos passaram`)
process.exit(falhou ? 1 : 0)
