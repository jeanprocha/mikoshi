#!/usr/bin/env node
/**
 * TESTE SECO do G.19 — ASSUNTOS (docs/G19-ASSUNTOS.md) — `src/main/assuntos.ts`.
 *
 * Duas partes: as funções PURAS (parser/serializador dos dois formatos de
 * arquivo, o pacote, a linha de contexto, o filtro de recentes) direto, sem
 * `fs`; e o `AssuntosService` contra um diretório TEMPORÁRIO (nunca
 * `~/Mikoshi`), com `chamarHaiku` e `agora()` injetados — nenhum tostão
 * gasto, nenhuma rede, e o relógio de ócio provado sem esperar segundo nenhum
 * de verdade.
 *
 * O que prova, em ordem:
 *  1. slugDoAssunto / slugDaCategoria
 *  2. lerAssunto / escreverAssunto — round-trip, tolerante a CRLF e a seções
 *     faltando
 *  3. anexarTroca — corta 400 chars por lado, teto de 10 linhas
 *  4. lerCategoria / escreverCategoria / precisaCondensar
 *  5. montarPacote
 *  6. filtrarRecentes — abertos sempre entram, o resto respeita `dias`
 *  7. linhaDeContextoAssuntos — respeita o teto, corta os recentes primeiro
 *  8. AssuntosService.abrir — cria arquivo e categoria; abrir de novo só foca
 *     (sem repetir o pacote)
 *  9. AssuntosService.abrir — o 4º aberto fecha o mais antigo (motivo 'teto')
 *  10. atribuirTurno — anexa a troca do foco e corta em 10
 *  11. verificarOciosos — com relógio injetável, fecha por ócio e escreve a
 *      linha da categoria
 *  12. Haiku falhando no fechamento não perde as trocas já gravadas
 *  13. renomear / mover — movem o arquivo de verdade no disco
 *
 * Rode com `npm run test:assuntos`.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBuild = mkdtempSync(join(DIST_TESTE, 'assuntos-'))

function bundlar(entrada, nome) {
  const outfile = join(dirBuild, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: ['node:fs', 'fs', 'node:path', 'path', ...EXTERNOS_DE_TESTE],
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const {
  slugDoAssunto,
  slugDaCategoria,
  lerAssunto,
  escreverAssunto,
  anexarTroca,
  lerCategoria,
  escreverCategoria,
  precisaCondensar,
  montarPacote,
  filtrarRecentes,
  linhaDeContextoAssuntos,
  AssuntosService
} = await import(pathToFileURL(bundlar('src/main/assuntos.ts', 'assuntos')).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

// ---------------------------------------------------------------------------
console.log('\n1. slugDoAssunto / slugDaCategoria')
{
  const data = new Date('2026-09-12T14:03:10.000Z')
  ok(
    slugDoAssunto('Melhorar meu currículo', data) === 'melhorar-meu-curriculo-2026-09-12',
    'acentos somem, espaço vira hífen, data anexada'
  )
  ok(slugDoAssunto('  ', data) === 'assunto-2026-09-12', 'título vazio cai no fallback "assunto"')
  ok(slugDaCategoria('PESSOAL') === 'pessoal', 'categoria normaliza para pasta em minúsculas')
  ok(slugDaCategoria('DKT Web!') === 'dkt-web', 'pontuação vira hífen, sem hífen sobrando')
}

// ---------------------------------------------------------------------------
console.log('\n2. lerAssunto / escreverAssunto')
{
  const a = {
    titulo: 'Melhorar meu currículo',
    categoria: 'PESSOAL',
    criadoEm: '2026-09-12T14:03:10.000Z',
    tocadoEm: '2026-09-12T14:41:02.000Z',
    resumo: 'Ainda sem decisão.',
    trocas: ['- [12/09 14:03] Jean: oi', '- [12/09 14:03] Mikoshi: oi de volta']
  }
  const md = escreverAssunto(a)
  const relido = lerAssunto(md)
  ok(relido.titulo === a.titulo, 'título round-trip')
  ok(relido.categoria === a.categoria, 'categoria round-trip')
  ok(relido.resumo === a.resumo, 'resumo round-trip')
  ok(relido.trocas.length === 2 && relido.trocas[1].includes('oi de volta'), 'trocas round-trip')

  const comCRLF = md.replace(/\n/g, '\r\n')
  const relidoCRLF = lerAssunto(comCRLF)
  ok(relidoCRLF.titulo === a.titulo && relidoCRLF.resumo === a.resumo, 'tolerante a CRLF')

  const minimo = lerAssunto('# Só o título\n')
  ok(minimo.titulo === 'Só o título', 'título sozinho: lê certo')
  ok(minimo.resumo === '' && minimo.trocas.length === 0, 'sem seções: resumo vazio, trocas vazias, não lança')
  ok(minimo.categoria === '' && minimo.criadoEm === '' && minimo.tocadoEm === '', 'campos ausentes viram string vazia')
}

// ---------------------------------------------------------------------------
console.log('\n3. anexarTroca')
{
  const base = {
    titulo: 'X',
    categoria: 'PESSOAL',
    criadoEm: '2026-09-12T00:00:00.000Z',
    tocadoEm: '2026-09-12T00:00:00.000Z',
    resumo: '',
    trocas: []
  }
  const agora = new Date('2026-09-12T14:03:00.000Z')
  // A marca é em hora LOCAL (o que o Jean lê), não UTC — monta a esperada com
  // os mesmos métodos locais de Date, para o teste valer em qualquer fuso.
  const pad = (n) => String(n).padStart(2, '0')
  const marcaEsperada = `[${pad(agora.getDate())}/${pad(agora.getMonth() + 1)} ${pad(agora.getHours())}:${pad(agora.getMinutes())}]`

  const depois1 = anexarTroca(base, 'pergunta curta', 'resposta curta', agora)
  ok(depois1.trocas.length === 2, 'uma troca vira duas linhas (Jean + Mikoshi)')
  ok(depois1.trocas[0] === `- ${marcaEsperada} Jean: pergunta curta`, 'formato da linha do Jean')
  ok(depois1.trocas[1] === `- ${marcaEsperada} Mikoshi: resposta curta`, 'formato da linha da Mikoshi')
  ok(depois1.tocadoEm === agora.toISOString(), 'tocadoEm atualiza para "agora"')

  const longa = 'x'.repeat(500)
  const depois2 = anexarTroca(base, longa, longa, agora)
  const linhaJean = depois2.trocas[0]
  const prefixo = `- ${marcaEsperada} Jean: `
  ok(
    linhaJean.length - prefixo.length <= 400 && linhaJean.endsWith('…'),
    'corta em ~400 chars (sem contar a marca/rótulo) com reticências'
  )

  let acumulado = base
  for (let i = 0; i < 8; i++) {
    acumulado = anexarTroca(acumulado, `p${i}`, `r${i}`, agora)
  }
  ok(acumulado.trocas.length === 10, 'teto de 10 linhas mesmo depois de 8 chamadas (16 linhas possíveis)')
  // O corte acontece a cada chamada (não só no fim): das 8 trocas (p0..p7),
  // só as 5 últimas (p3..p7) sobrevivem às sucessivas slice(-10).
  ok(acumulado.trocas[0].includes('p3'), 'as mais antigas caem (só as últimas 5 trocas — 10 linhas — sobrevivem)')
  ok(!acumulado.trocas.some((l) => l.includes('p0') || l.includes('p1') || l.includes('p2')), 'p0/p1/p2 já caíram')
  ok(acumulado.trocas[acumulado.trocas.length - 1].includes('r7'), 'a mais recente é a última chamada')
}

// ---------------------------------------------------------------------------
console.log('\n4. lerCategoria / escreverCategoria / precisaCondensar')
{
  const c = { nome: 'PESSOAL', automatica: false, memoria: ['- linha 1', '- linha 2'], antes: '' }
  const md = escreverCategoria(c)
  const relido = lerCategoria(md)
  ok(relido.nome === 'PESSOAL' && relido.automatica === false, 'nome e automatica round-trip')
  ok(relido.memoria.length === 2, 'memória round-trip')
  ok(relido.antes === '', 'sem "## Antes": string vazia')

  const comAntes = escreverCategoria({ ...c, antes: 'Parágrafo condensado.' })
  ok(lerCategoria(comAntes).antes === 'Parágrafo condensado.', '"## Antes" round-trip quando presente')

  ok(precisaCondensar({ nome: 'X', automatica: false, memoria: Array(60).fill('- x'), antes: '' }) === false, '60 linhas: ainda não precisa')
  ok(precisaCondensar({ nome: 'X', automatica: false, memoria: Array(61).fill('- x'), antes: '' }) === true, '61 linhas: precisa condensar')

  const automatica = lerCategoria('# dkt\nautomatica: true\n\n## Memória\n')
  ok(automatica.automatica === true, 'automatica:true é lido certo')
}

// ---------------------------------------------------------------------------
console.log('\n5. montarPacote')
{
  const assunto = {
    titulo: 'Melhorar meu currículo',
    categoria: 'PESSOAL',
    criadoEm: '',
    tocadoEm: '',
    resumo: 'Já revisou até 2026.',
    trocas: ['- [12/09 14:03] Jean: oi', '- [12/09 14:03] Mikoshi: oi']
  }
  const categoria = { nome: 'PESSOAL', automatica: false, memoria: Array.from({ length: 25 }, (_, i) => `- linha ${i}`), antes: '' }
  const pacote = montarPacote(assunto, categoria)
  ok(pacote.includes('Melhorar meu currículo'), 'título do assunto no pacote')
  ok(pacote.includes('Já revisou até 2026.'), 'resumo no pacote')
  ok(pacote.includes('Jean: oi'), 'trocas no pacote')
  ok(pacote.includes('linha 19') && !pacote.includes('linha 20'), 'memória da categoria cortada a 20 linhas')

  const semNada = montarPacote({ ...assunto, resumo: '', trocas: [] }, { nome: 'PESSOAL', automatica: false, memoria: [], antes: '' })
  ok(semNada.includes('recém-aberto'), 'sem resumo nem trocas: aviso de assunto recém-aberto, não quebra')
}

// ---------------------------------------------------------------------------
console.log('\n6. filtrarRecentes')
{
  const agora = new Date('2026-09-12T12:00:00.000Z')
  const item = (id, diasAtras, aberto) => ({
    id,
    categoria: 'PESSOAL',
    titulo: id,
    criadoEm: agora.toISOString(),
    tocadoEm: new Date(agora.getTime() - diasAtras * 86_400_000).toISOString(),
    aberto,
    foco: false
  })
  const itens = [item('recente', 1, false), item('velho', 10, false), item('aberto-velho', 30, true)]
  const recentes = filtrarRecentes(itens, 7, agora)
  ok(recentes.some((i) => i.id === 'recente'), 'dentro de 7 dias: entra')
  ok(!recentes.some((i) => i.id === 'velho'), 'fora de 7 dias e fechado: não entra')
  ok(recentes.some((i) => i.id === 'aberto-velho'), 'fora de 7 dias mas ABERTO: entra sempre')
  ok(recentes[0].id === 'recente', 'ordenado por tocadoEm desc')
}

// ---------------------------------------------------------------------------
console.log('\n7. linhaDeContextoAssuntos')
{
  const aberto = { id: 'a1', categoria: 'PESSOAL', titulo: 'Melhorar meu currículo', criadoEm: '', tocadoEm: '', aberto: true, foco: true }
  const aberto2 = { id: 'a2', categoria: 'DKT', titulo: 'Visual da home', criadoEm: '', tocadoEm: '', aberto: true, foco: false }
  const recente = { id: 'r1', categoria: 'REIN', titulo: 'osField', criadoEm: '', tocadoEm: '', aberto: false, foco: false }
  const categorias = [
    { nome: 'PESSOAL', automatica: false, total: 20 },
    { nome: 'DKT', automatica: true, total: 5 }
  ]
  const linha = linhaDeContextoAssuntos([aberto, aberto2], 'a1', [aberto, aberto2, recente], categorias)
  ok(linha.startsWith('ASSUNTOS —'), 'começa com o rótulo')
  ok(linha.includes('PESSOAL·Melhorar meu currículo (foco)'), 'o foco é marcado')
  ok(linha.includes('DKT·Visual da home') && !linha.includes('DKT·Visual da home (foco)'), 'o outro aberto aparece sem "(foco)"')
  ok(linha.includes('REIN·osField'), 'o recente (não aberto) aparece em "recentes"')
  ok(linha.includes('PESSOAL(20)') && linha.includes('DKT(5)'), 'categorias com o total')

  ok(linhaDeContextoAssuntos([], null, [], []) === '', 'tudo vazio: linha vazia, não "ASSUNTOS — "')

  // Teto: monta muitos recentes e confere que corta ANTES de estourar, e que
  // os abertos nunca somem (só os recentes são cortados).
  const muitosRecentes = Array.from({ length: 40 }, (_, i) => ({
    id: `r${i}`,
    categoria: 'PESSOAL',
    titulo: `Assunto número ${i} com um título bem comprido para estourar o teto rapidinho`,
    criadoEm: '',
    tocadoEm: '',
    aberto: false,
    foco: false
  }))
  const linhaTeto = linhaDeContextoAssuntos([aberto], 'a1', muitosRecentes, categorias, 200)
  ok(linhaTeto.length <= 200, `respeita o teto de 200: ${linhaTeto.length} chars`)
  ok(linhaTeto.includes('PESSOAL·Melhorar meu currículo (foco)'), 'o aberto nunca é cortado, só os recentes')
}

// ---------------------------------------------------------------------------
// AssuntosService — diretório TEMPORÁRIO, nunca ~/Mikoshi.
// ---------------------------------------------------------------------------
const dirDados = mkdtempSync(join(DIST_TESTE, 'dados-'))

const PREFS_PADRAO = { assuntosAbertosMax: 3, assuntoOciosoMin: 10, assuntosRecentesDias: 7 }
const chamarHaikuFixo = async () =>
  'RESUMO:\nResumo condensado pelo Haiku fake.\nLINHA:\nresumo pronto pelo teste'

function novoServico(overrides = {}) {
  let agoraAtual = overrides.agoraInicial ?? new Date('2026-09-12T10:00:00.000Z')
  const raiz = overrides.raiz ?? mkdtempSync(join(dirDados, 'assuntos-'))
  const svc = new AssuntosService({
    raiz,
    obterPreferencias: overrides.obterPreferencias ?? (() => PREFS_PADRAO),
    log: overrides.log ?? { write: () => {} },
    chamarHaiku: overrides.chamarHaiku ?? chamarHaikuFixo,
    agora: () => agoraAtual
  })
  return {
    svc,
    raiz,
    avancarMinutos: (min) => (agoraAtual = new Date(agoraAtual.getTime() + min * 60_000))
  }
}

/** Lê o `.md` de um assunto direto do disco, pela MESMA regra de caminho que o serviço usa por dentro (`slugDaCategoria`). */
function lerArquivoAssuntoDoDisco(raiz, categoria, id) {
  return lerAssunto(readFileSync(join(raiz, slugDaCategoria(categoria), `${id}.md`), 'utf8'))
}

function lerArquivoCategoriaDoDisco(raiz, categoria) {
  return lerCategoria(readFileSync(join(raiz, slugDaCategoria(categoria), '_categoria.md'), 'utf8'))
}

console.log('\n8. AssuntosService.abrir — cria arquivo e categoria; abrir de novo só foca')
{
  const { svc } = novoServico()
  const r1 = await svc.abrir({ categoria: 'PESSOAL', titulo: 'Melhorar meu currículo' }, 'ferramenta')
  ok(r1.novo === true && r1.jaAberto === false, 'primeira vez: novo, não estava aberto')
  ok(!!r1.pacote && r1.pacote.includes('Melhorar meu currículo'), 'devolve o pacote')

  const { categorias, recentes } = svc.listar()
  ok(categorias.some((c) => c.nome === 'PESSOAL' && c.total === 1), 'categoria criada, com 1 assunto')
  ok(recentes.some((a) => a.id === r1.id && a.aberto && a.foco), 'aparece aberto e em foco na listagem')

  const r2 = await svc.abrir({ categoria: 'PESSOAL', titulo: 'melhorar MEU currículo  ' }, 'ferramenta')
  ok(r2.id === r1.id, 'título normalizado (case/espaço) casa com o mesmo assunto — não duplica')
  ok(r2.jaAberto === true && r2.pacote === null, 'já estava aberto: só foca, sem repetir o pacote')
}

console.log('\n9. AssuntosService.abrir — o 4º aberto fecha o mais antigo (motivo teto)')
{
  const logs = []
  const { svc, raiz, avancarMinutos } = novoServico({ log: { write: (e, d) => logs.push({ e, d }) } })

  const idsAbertos = []
  for (const titulo of ['Um', 'Dois', 'Três']) {
    const r = await svc.abrir({ categoria: 'PESSOAL', titulo }, 'ferramenta')
    idsAbertos.push(r.id)
    // cada abertura numa "hora" distinta, para o "mais antigo" ser sem ambiguidade.
    avancarMinutos(1)
  }
  ok(svc.listar().recentes.filter((a) => a.aberto).length === 3, 'três abertos, nenhum fechado ainda')

  const r4 = await svc.abrir({ categoria: 'PESSOAL', titulo: 'Quatro' }, 'ferramenta')
  ok(r4.novo === true, 'o 4º é criado normalmente')
  const listaFinal = svc.listar().recentes
  ok(listaFinal.filter((a) => a.aberto).length === 3, 'continua só 3 abertos — o teto segurou')
  ok(!listaFinal.find((a) => a.id === idsAbertos[0])?.aberto, 'o mais antigo ("Um") foi fechado')
  ok(listaFinal.find((a) => a.id === r4.id)?.aberto, 'o recém-aberto ("Quatro") está aberto')
  ok(logs.some((l) => l.e === 'assunto-fechado' && l.d.motivo === 'teto'), 'log de fechamento com motivo "teto"')

  const arquivoFechado = lerArquivoAssuntoDoDisco(raiz, 'PESSOAL', idsAbertos[0])
  ok(!!arquivoFechado.resumo, 'o fechado por teto já tem resumo (o Haiku fake rodou)')
}

console.log('\n10. atribuirTurno — anexa no foco e corta em 10')
{
  const { svc, raiz } = novoServico()
  svc.atribuirTurno('pergunta sem foco', 'resposta sem foco') // sem foco: não deve lançar

  const r = await svc.abrir({ categoria: 'PESSOAL', titulo: 'Assunto do turno' }, 'ferramenta')
  for (let i = 0; i < 7; i++) svc.atribuirTurno(`pergunta ${i}`, `resposta ${i}`)

  const lido = lerArquivoAssuntoDoDisco(raiz, 'PESSOAL', r.id)
  ok(lido.trocas.length === 10, '7 turnos (14 linhas possíveis) cortam em 10')
  ok(lido.trocas[lido.trocas.length - 1].includes('resposta 6'), 'a mais recente é a última chamada')
  ok(!lido.trocas.some((l) => l.includes('pergunta 0')), 'as mais antigas caíram')
}

console.log('\n11. verificarOciosos — relógio injetável fecha por ócio e escreve a linha da categoria')
{
  const { svc, raiz, avancarMinutos } = novoServico()
  const r = await svc.abrir({ categoria: 'PESSOAL', titulo: 'Assunto que vai ficar ocioso' }, 'ferramenta')
  svc.atribuirTurno('última pergunta antes do silêncio', 'última resposta')

  await svc.verificarOciosos()
  ok(svc.listar().recentes.find((a) => a.id === r.id)?.aberto, 'antes de passar o tempo: continua aberto')

  avancarMinutos(11) // assuntoOciosoMin padrão é 10
  await svc.verificarOciosos()
  const depois = svc.listar().recentes.find((a) => a.id === r.id)
  ok(depois && !depois.aberto, 'depois de 11 min sem fala (teto 10): fechado')

  const categoria = lerArquivoCategoriaDoDisco(raiz, 'PESSOAL')
  ok(
    categoria.memoria.some((l) => l.includes('Assunto que vai ficar ocioso') && l.includes('resumo pronto pelo teste')),
    'a memória da categoria ganhou a linha do Haiku fake'
  )
}

console.log('\n12. Haiku falhando no fechamento não perde as trocas já gravadas')
{
  const chamarHaikuQuebrado = async () => {
    throw new Error('Haiku indisponível (simulado)')
  }
  const { svc, raiz } = novoServico({ chamarHaiku: chamarHaikuQuebrado })
  const r = await svc.abrir({ categoria: 'PESSOAL', titulo: 'Assunto com Haiku quebrado' }, 'ferramenta')
  svc.atribuirTurno('pergunta importante', 'resposta importante')

  await svc.fechar(r.id, 'ferramenta')

  const arquivo = lerArquivoAssuntoDoDisco(raiz, 'PESSOAL', r.id)
  ok(arquivo.trocas.some((l) => l.includes('pergunta importante')), 'as trocas continuam no arquivo mesmo com Haiku falhando')
  ok(arquivo.resumo === '', 'sem Haiku: o resumo antigo (vazio) é preservado, não quebra')

  const categoria = lerArquivoCategoriaDoDisco(raiz, 'PESSOAL')
  ok(
    categoria.memoria.some((l) => l.includes('sem resumo — Haiku indisponível')),
    'a linha da categoria avisa que o Haiku falhou, do jeito combinado'
  )
  ok(!svc.listar().recentes.find((a) => a.id === r.id)?.aberto, 'mesmo com Haiku falhando, o assunto fecha (não trava)')
}

console.log('\n13. renomear / mover — movem o arquivo de verdade')
{
  const { svc, raiz } = novoServico()
  const r = await svc.abrir({ categoria: 'PESSOAL', titulo: 'Título original' }, 'ferramenta')

  const okRenomear = svc.renomear(r.id, 'Título corrigido')
  ok(okRenomear === true, 'renomear devolve true')
  ok(lerArquivoAssuntoDoDisco(raiz, 'PESSOAL', r.id).titulo === 'Título corrigido', 'o título no arquivo mudou')
  ok(svc.renomear('id-que-nao-existe', 'x') === false, 'renomear um id inexistente devolve false')

  const okMover = svc.mover(r.id, 'DKT')
  ok(okMover === true, 'mover devolve true')
  ok(!existsSync(join(raiz, slugDaCategoria('PESSOAL'), `${r.id}.md`)), 'o arquivo saiu da pasta antiga')
  const movido = lerArquivoAssuntoDoDisco(raiz, 'DKT', r.id)
  ok(movido.titulo === 'Título corrigido', 'o arquivo aparece na pasta nova, com o conteúdo intacto')
  ok(movido.categoria === 'DKT', 'o campo categoria: dentro do arquivo foi atualizado')
  ok(svc.listar().categorias.some((c) => c.nome === 'DKT'), 'a categoria de destino foi criada')
  ok(svc.mover('id-que-nao-existe', 'DKT') === false, 'mover um id inexistente devolve false')
}

rmSync(dirBuild, { recursive: true, force: true })
rmSync(dirDados, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
