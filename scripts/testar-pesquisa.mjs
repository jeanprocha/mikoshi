#!/usr/bin/env node
/**
 * TESTE SECO da rotina semanal de pesquisa (docs/G8-MIKOSHI-SERVIDOR.md §8.6,
 * item 20 de docs/PONTOS-FRACOS-ARQUITETA.md).
 *
 * Sem VPS e sem modelo real, no mesmo molde de `scripts/testar-vigias.mjs`:
 * as funções puras de `ponte/pesquisa/temas.mjs` são chamadas direto, e
 * `ponte/pesquisa/rodar.mjs` roda de verdade como subprocesso, com HOME falso
 * (`MIKOSHI_PESQUISA_DIR`/`MIKOSHI_PONTE_DIR`/
 * `MIKOSHI_PESQUISA_PONTOS_FRACOS`/`MIKOSHI_PESQUISA_HISTORICO_BENCH`) e uma
 * sessão de pesquisa falsa (`MIKOSHI_PESQUISA_SESSAO_FALSA`).
 *
 * O que é medido, em ordem:
 *
 *  1. `lerItensAbertos` lê a tabela certa (só "O quadro em uma tela", não as
 *     outras tabelas do documento) e separa fechado (✅) de aberto (sem
 *     símbolo ou ◐).
 *  2. `montarTemas` monta os temas SÓ a partir dos itens abertos, ordenados,
 *     sem reescrever o título.
 *  3. `lerHistoricoBench`/`montarPrompt`/`extrairResumoMaquina`/
 *     `montarDocumento` — o encanamento do texto que vai e volta do modelo.
 *  4. A trava de execução única: trava recente barra a rodada; trava velha é
 *     lixo e a rodada segue.
 *  5. O estado persiste entre rodadas de `rodar.mjs` (dois processos).
 *  6. O aviso sai no outbox dos VIGIAS — mesmo arquivo, mesmo formato — nunca
 *     um canal novo.
 *  7. Sem item aberto: nenhuma chamada de modelo, documento "nada novo".
 *  8. A regra dura: um `metodologia.md` e um `claude-especialista.md`
 *     FALSOS, somente leitura, que lançam se alguém tentar escrever neles —
 *     rodar a rotina inteira não os toca. Mais uma auditoria estática do
 *     código-fonte: nenhuma chamada de escrita menciona esses dois nomes.
 *
 * Rode com `npm run test:pesquisa`.
 */
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  utimesSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let falhas = 0
function ok(nome, condicao, detalhe = '') {
  if (condicao) {
    console.log(`  ✓ ${nome}`)
  } else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? ` — ${detalhe}` : ''}`)
  }
}

const RAIZ = process.cwd()
const CAMINHO_TEMAS = join(RAIZ, 'ponte/pesquisa/temas.mjs')
const CAMINHO_RODAR = join(RAIZ, 'ponte/pesquisa/rodar.mjs')
const CAMINHO_FONTE_RODAR = readFileSync(CAMINHO_RODAR, 'utf8')

const {
  lerItensAbertos,
  itensAbertos,
  montarTemas,
  lerHistoricoBench,
  montarPrompt,
  extrairResumoMaquina,
  montarDocumento,
  montarDocumentoNadaNovo,
  montarAviso
} = await import(pathToFileURL(CAMINHO_TEMAS).href)

// ==================================================== fixture do documento
// Um recorte fiel do FORMATO real de docs/PONTOS-FRACOS-ARQUITETA.md: o
// cabeçalho da seção, a tabela com fechados (✅), um parcial (◐) e abertos
// sem símbolo, e OUTRA tabela depois — para provar que só a primeira é lida.
const PONTOS_FRACOS_FIXTURE = `# Pontos fracos — fixture de teste

## O quadro em uma tela

| # | Ponto | Peso | Custo de arrumar |
|---|---|---|---|
| 1 | ✅ Item já fechado | alto | feito |
| 2 | ✅ Outro item fechado | alto | feito |
| 7 | ◐ Régua complexa com n=1 e gabarito vermelho | médio | ~US\$ 32/rodada |
| 8 | Régua simples saturada — não mede mais método | médio | baixo |
| 20 | Falta a rotina semanal e o aceite real | médio | alto |

---

## O que foi feito em 2026-09-05

| # | O que passou a existir |
|---|---|
| 1 | Isto NÃO pode virar tema — é outra tabela |
| 2 | Nem isto |

## Outra seção
`

function historicoFixture() {
  const linhas = [
    { em: '2026-09-01T00:00:00Z', metodologia: 'aaa111', nota: 'primeira', custo: { mediana: 1.5 } },
    { em: '2026-09-07T00:00:00Z', metodologia: 'bbb222', nota: 'segunda, mais barata', custo: { mediana: 1.2 } }
  ]
  return linhas.map((l) => JSON.stringify(l)).join('\n')
}

// ========================================================== 1) lerItensAbertos
function parteLerItensAbertos() {
  console.log('\n1) lerItensAbertos: só a tabela certa, fechado (✅) separado de aberto')
  const itens = lerItensAbertos(PONTOS_FRACOS_FIXTURE)
  ok('leu 5 itens da PRIMEIRA tabela, nenhum da segunda', itens.length === 5, `leu ${itens.length}`)
  ok(
    'os números batem (1, 2, 7, 8, 20) — nada da segunda tabela (que também tem 1 e 2)',
    itens.map((i) => i.numero).join(',') === '1,2,7,8,20'
  )

  const item1 = itens.find((i) => i.numero === 1)
  ok('item 1 está marcado fechado', item1.fechado === true)
  ok('o título do item 1 não carrega o símbolo ✅', item1.titulo === 'Item já fechado', item1.titulo)

  const item7 = itens.find((i) => i.numero === 7)
  ok('item 7 (◐) NÃO está fechado — é parcial', item7.fechado === false && item7.parcial === true)
  ok(
    'o título do item 7 não carrega o símbolo ◐, e o resto do texto é verbatim',
    item7.titulo === 'Régua complexa com n=1 e gabarito vermelho',
    item7.titulo
  )

  const item8 = itens.find((i) => i.numero === 8)
  ok('item 8 (sem símbolo) está aberto', item8.fechado === false && item8.parcial === false)

  const abertos = itensAbertos(itens)
  ok(
    'itensAbertos devolve só 7, 8 e 20 — os sem ✅',
    abertos.map((i) => i.numero).join(',') === '7,8,20',
    abertos.map((i) => i.numero).join(',')
  )

  ok('texto vazio devolve lista vazia, sem lançar', lerItensAbertos('').length === 0)
  ok(
    'documento sem a seção "O quadro em uma tela" devolve lista vazia',
    lerItensAbertos('# outro documento\n\n| 1 | x | y | z |').length === 0
  )
}

// ============================================================ 2) montarTemas
function parteMontarTemas() {
  console.log('\n2) montarTemas: só a partir dos itens abertos, ordenados, título intacto')
  const itens = lerItensAbertos(PONTOS_FRACOS_FIXTURE)
  const temas = montarTemas(itens)
  ok('montou exatamente 3 temas (os abertos)', temas.length === 3, `montou ${temas.length}`)
  ok(
    'ordenados por número (7, 8, 20)',
    temas.map((t) => t.numero).join(',') === '7,8,20',
    temas.map((t) => t.numero).join(',')
  )
  ok(
    'nenhum tema fechado vazou para a lista',
    temas.every((t) => t.numero !== 1 && t.numero !== 2)
  )
  ok(
    'o tema do item 7 carrega o sinal de "parcial"',
    temas.find((t) => t.numero === 7)?.parcial === true
  )
  ok('montarTemas de itens vazios devolve lista vazia', montarTemas([]).length === 0)
}

// ====================================== 3) o encanamento prompt/resumo/documento
function parteEncanamentoTexto() {
  console.log('\n3) historico, prompt, resumo da máquina e documento — o texto que vai e volta')

  const historico = lerHistoricoBench(historicoFixture())
  ok('leu as 2 medições da fixture', historico.total === 2, JSON.stringify(historico))
  ok(
    'ficou com a ÚLTIMA medição (a mais barata, bbb222)',
    historico.ultima.metodologia === 'bbb222' && historico.ultima.custoMediana === 1.2,
    JSON.stringify(historico.ultima)
  )
  ok('histórico vazio não lança, total 0', lerHistoricoBench('').total === 0)
  ok(
    'linha corrompida no meio não derruba a leitura',
    lerHistoricoBench('não é json\n{"em":"x","metodologia":"c","custo":{"mediana":1}}').total === 1
  )

  const temas = montarTemas(lerItensAbertos(PONTOS_FRACOS_FIXTURE))
  const prompt = montarPrompt(temas, historico, 'CONTRATO DE MENTIRA PARA TESTE')
  ok('o prompt cita os 3 temas pelo número', /Item 7\b/.test(prompt) && /Item 8\b/.test(prompt) && /Item 20\b/.test(prompt))
  ok('o prompt pede a linha RESUMO_MAQUINA', /RESUMO_MAQUINA/.test(prompt))
  ok('o prompt inclui o contrato de contexto', /CONTRATO DE MENTIRA PARA TESTE/.test(prompt))
  ok(
    'sem metodologia.md, o prompt diz isso em vez de fingir que leu',
    /não consegui ler o metodologia\.md/i.test(montarPrompt(temas, historico, null))
  )

  const respostaBoa =
    '## Item 7 — algo\n\nO campo diz X (https://exemplo.com).\n\nRESUMO_MAQUINA: {"propostas": 2, "nadaNovo": false}'
  const extraido = extrairResumoMaquina(respostaBoa)
  ok('extraiu propostas=2', extraido.resumo?.propostas === 2, JSON.stringify(extraido.resumo))
  ok('extraiu nadaNovo=false', extraido.resumo?.nadaNovo === false)
  ok(
    'a linha RESUMO_MAQUINA não sobra no corpo salvo',
    !/RESUMO_MAQUINA/.test(extraido.corpo),
    extraido.corpo
  )
  ok('o resto do corpo continua intacto', /O campo diz X/.test(extraido.corpo))

  const semTag = extrairResumoMaquina('só um texto qualquer, sem a linha de resumo')
  ok('sem a linha RESUMO_MAQUINA, resumo é null e o corpo não é cortado', semTag.resumo === null && /texto qualquer/.test(semTag.corpo))

  const doc = montarDocumento({ dataISO: '2026-09-10', temas, historico, corpo: extraido.corpo })
  ok('o documento cita a data da rodada', /2026-09-10/.test(doc))
  ok('o documento cita os 3 temas', /item 7.*item 8.*item 20/s.test(doc) || (/item 7/.test(doc) && /item 8/.test(doc) && /item 20/.test(doc)))
  ok('o documento carrega o corpo do modelo', /O campo diz X/.test(doc))

  const docNadaNovo = montarDocumentoNadaNovo('2026-09-10')
  ok('o documento "nada novo" diz isso claramente', /nada novo/i.test(docNadaNovo))
  ok('o documento "nada novo" cita a data', /2026-09-10/.test(docNadaNovo))
}

// ================================================== 4) montarAviso — canal reusado
function parteMontarAviso() {
  console.log('\n4) montarAviso: mesmo formato do outbox dos vigias, canal "pesquisa"')
  const comProposta = montarAviso({
    caminhoDocumento: '/home/jean/mikoshi-pesquisa/2026-09-10.md',
    temas: [{ numero: 7 }, { numero: 8 }],
    resumo: { propostas: 3, nadaNovo: false }
  })
  for (const chave of ['id', 'tipo', 'canal', 'de', 'titulo', 'resumo', 'em', 'referencia', 'motivo']) {
    ok(`aviso com proposta tem a chave "${chave}" (formato do outbox dos vigias)`, chave in comProposta)
  }
  ok('canal é "pesquisa"', comProposta.canal === 'pesquisa')
  ok('tipo é "pausa" — pesquisa nunca é "agora"', comProposta.tipo === 'pausa')
  ok('o título cita a contagem de propostas', /3 proposta/.test(comProposta.titulo), comProposta.titulo)
  ok('a referência aponta para o documento da rodada', comProposta.referencia.endsWith('2026-09-10.md'))

  const semProposta = montarAviso({
    caminhoDocumento: '/x.md',
    temas: [{ numero: 7 }],
    resumo: { propostas: 0, nadaNovo: true }
  })
  ok('sem proposta nova, o título diz "nada novo"', /nada novo/.test(semProposta.titulo))

  const semTema = montarAviso({ caminhoDocumento: '/x.md', temas: [], resumo: null })
  ok('sem tema nenhum (resumo null), também vira "nada novo"', /nada novo/.test(semTema.titulo))
}

// ================================================= 5-8) rodar.mjs de verdade
function novoHomeFalso() {
  const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-pesquisa-teste-'))
  const dirPesquisa = join(raiz, 'mikoshi-pesquisa')
  const dirPonte = join(raiz, 'mikoshi-ponte')
  const dirFontes = join(dirPesquisa, 'fontes')
  mkdirSync(dirFontes, { recursive: true })
  mkdirSync(dirPonte, { recursive: true })
  return { raiz, dirPesquisa, dirPonte, dirFontes }
}

function moduloSessaoFalsa(resposta) {
  return (
    'export async function pesquisar(prompt, { modelo }) {\n' +
    `  return { texto: ${JSON.stringify(resposta)}, custoUsd: 0.42 }\n` +
    '}\n'
  )
}

function rodar(env, args = []) {
  return execFileSync(process.execPath, [CAMINHO_RODAR, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env }
  })
}

function ambienteBase({ dirPesquisa, dirPonte, dirFontes, caminhoSessaoFalsa, comHistorico = true, comMetodologia = false, metodologiaCaminho }) {
  writeFileSync(join(dirFontes, 'PONTOS-FRACOS-ARQUITETA.md'), PONTOS_FRACOS_FIXTURE, 'utf8')
  if (comHistorico) writeFileSync(join(dirFontes, 'historico.jsonl'), historicoFixture(), 'utf8')
  const env = {
    MIKOSHI_PESQUISA_DIR: dirPesquisa,
    MIKOSHI_PONTE_DIR: dirPonte,
    MIKOSHI_PESQUISA_SESSAO_FALSA: caminhoSessaoFalsa
  }
  if (comMetodologia && metodologiaCaminho) env.MIKOSHI_PESQUISA_METODOLOGIA = metodologiaCaminho
  else env.MIKOSHI_PESQUISA_METODOLOGIA = join(dirPesquisa, 'metodologia-inexistente.md')
  return env
}

function parteTravaEEstado() {
  console.log('\n5) trava de execução única, e o estado persiste entre rodadas de `rodar.mjs`')
  const { raiz, dirPesquisa, dirPonte, dirFontes } = novoHomeFalso()
  const caminhoSessaoFalsa = join(raiz, 'sessao-falsa.mjs')
  writeFileSync(
    caminhoSessaoFalsa,
    moduloSessaoFalsa('## Item 7 — teste\n\nO campo diz algo (https://x.com).\n\nRESUMO_MAQUINA: {"propostas": 1, "nadaNovo": false}'),
    'utf8'
  )
  const env = ambienteBase({ dirPesquisa, dirPonte, dirFontes, caminhoSessaoFalsa })

  try {
    // --- trava recente barra a rodada ---
    writeFileSync(
      join(dirPesquisa, 'rodar.lock'),
      JSON.stringify({ pid: 999999, em: new Date().toISOString() }),
      'utf8'
    )
    let saida = JSON.parse(rodar(env).trim().split('\n').pop())
    ok('com trava recente, a rodada é pulada', saida.pulado === true, JSON.stringify(saida))
    ok('nenhum documento foi criado (nada rodou)', !existsSync(join(dirPesquisa, 'estado.json')))

    // --- trava velha é tratada como lixo ---
    const antiga = new Date(Date.now() - 2 * 60 * 60 * 1000)
    utimesSync(join(dirPesquisa, 'rodar.lock'), antiga, antiga)
    saida = JSON.parse(rodar(env).trim().split('\n').pop())
    ok('com trava velha, a rodada segue normalmente', saida.pulado !== true, JSON.stringify(saida))
    ok('a trava foi liberada ao final (não sobrou arquivo)', !existsSync(join(dirPesquisa, 'rodar.lock')))
    ok('a rodada relatou 3 temas', saida.temas === 3, JSON.stringify(saida))
    ok('a rodada relatou o custo do modelo falso (0.42)', saida.custoUsd === 0.42, JSON.stringify(saida))
    ok('a rodada relatou 1 proposta (o RESUMO_MAQUINA da sessão falsa)', saida.propostas === 1, JSON.stringify(saida))

    // --- estado persiste: lido de volta num processo NOVO ---
    const estado1 = JSON.parse(readFileSync(join(dirPesquisa, 'estado.json'), 'utf8'))
    ok('o estado gravou os 3 temas', estado1.temas.length === 3, JSON.stringify(estado1.temas))
    ok('o estado gravou o custo e o modelo', estado1.custoUsd === 0.42 && estado1.modelo === 'claude-sonnet-5')

    // --- segunda rodada, processo separado, mesmo HOME falso: documento do dia é sobrescrito, estado atualiza ---
    rodar(env)
    const estado2 = JSON.parse(readFileSync(join(dirPesquisa, 'estado.json'), 'utf8'))
    ok(
      'depois da 2ª rodada (processo novo), o estado tem `ultimaRodada` mais recente',
      new Date(estado2.ultimaRodada).getTime() >= new Date(estado1.ultimaRodada).getTime()
    )
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
}

function parteOutboxReusado() {
  console.log('\n6) o aviso sai no outbox dos VIGIAS — mesmo arquivo, mesmo formato, nenhum canal novo')
  const { raiz, dirPesquisa, dirPonte, dirFontes } = novoHomeFalso()
  const caminhoSessaoFalsa = join(raiz, 'sessao-falsa.mjs')
  writeFileSync(
    caminhoSessaoFalsa,
    moduloSessaoFalsa('corpo qualquer\n\nRESUMO_MAQUINA: {"propostas": 2, "nadaNovo": false}'),
    'utf8'
  )
  const env = ambienteBase({ dirPesquisa, dirPonte, dirFontes, caminhoSessaoFalsa })

  // Um aviso do VIGIA já presente no outbox — a rotina de pesquisa tem de
  // ACRESCENTAR a dela, nunca substituir o arquivo.
  const outbox = join(dirPonte, 'vigias', 'avisos.jsonl')
  mkdirSync(join(dirPonte, 'vigias'), { recursive: true })
  writeFileSync(outbox, `${JSON.stringify({ id: 'vig-1', tipo: 'pausa', canal: 'dkt' })}\n`, 'utf8')

  try {
    rodar(env)
    const linhas = readFileSync(outbox, 'utf8').split('\n').filter(Boolean)
    ok('o outbox tem 2 linhas: a do vigia + a da pesquisa (acrescentou, não substituiu)', linhas.length === 2, `linhas: ${linhas.length}`)
    const linhaVigia = JSON.parse(linhas[0])
    const linhaPesquisa = JSON.parse(linhas[1])
    ok('a primeira linha (do vigia) continua intacta', linhaVigia.id === 'vig-1' && linhaVigia.canal === 'dkt')
    ok('a segunda linha é da pesquisa, canal "pesquisa"', linhaPesquisa.canal === 'pesquisa', JSON.stringify(linhaPesquisa))
    for (const chave of ['id', 'tipo', 'canal', 'de', 'titulo', 'resumo', 'em', 'referencia', 'motivo']) {
      ok(`a linha da pesquisa no outbox real tem a chave "${chave}"`, chave in linhaPesquisa)
    }
    ok('a referência do aviso aponta para um documento .md dentro do dir de pesquisa', linhaPesquisa.referencia.endsWith('.md'))
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
}

function parteSemItemAberto() {
  console.log('\n7) sem item aberto: zero chamada de modelo, documento "nada novo"')
  const { raiz, dirPesquisa, dirPonte, dirFontes } = novoHomeFalso()
  // Só itens fechados — nenhum tema deveria nascer.
  const tudoFechado = `## O quadro em uma tela\n\n| # | Ponto | Peso | Custo |\n|---|---|---|---|\n| 1 | ✅ Tudo certo | alto | feito |\n`
  writeFileSync(join(dirFontes, 'PONTOS-FRACOS-ARQUITETA.md'), tudoFechado, 'utf8')
  // Sessão que, se chamada, ACUSA — prova que a rotina nem tentou chamá-la.
  const caminhoSessaoQueExplode = join(raiz, 'sessao-explode.mjs')
  writeFileSync(
    caminhoSessaoQueExplode,
    'export async function pesquisar() { throw new Error("NÃO DEVERIA TER SIDO CHAMADA — não há tema") }\n',
    'utf8'
  )
  const env = {
    MIKOSHI_PESQUISA_DIR: dirPesquisa,
    MIKOSHI_PONTE_DIR: dirPonte,
    MIKOSHI_PESQUISA_SESSAO_FALSA: caminhoSessaoQueExplode,
    MIKOSHI_PESQUISA_METODOLOGIA: join(dirPesquisa, 'sem-metodologia-aqui.md')
  }

  try {
    const saida = JSON.parse(rodar(env).trim().split('\n').pop())
    ok('a rodada terminou OK, sem explodir (a sessão falsa não foi chamada)', saida.ok === true, JSON.stringify(saida))
    ok('relatou 0 temas', saida.temas === 0, JSON.stringify(saida))
    ok('relatou custo 0 (nenhuma chamada de modelo)', saida.custoUsd === 0, JSON.stringify(saida))
    ok('relatou nadaNovo=true', saida.nadaNovo === true, JSON.stringify(saida))
    const documento = readFileSync(saida.documento, 'utf8')
    ok('o documento gerado diz "nada novo"', /nada novo/i.test(documento))
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
}

// ============================== 8) a regra dura: nunca escreve nos dois arquivos
function parteNuncaEscreveNaMetodologia() {
  console.log('\n8) a regra dura: rodar a rotina inteira nunca toca metodologia.md nem claude-especialista.md')

  // ---- 8a) auditoria ESTÁTICA do código-fonte: nenhuma chamada de escrita
  // menciona os dois nomes. Isto é o que torna a garantia estrutural, não uma
  // esperança sobre o que o teste dinâmico consegue observar.
  const escreveMetodologia = /(?:writeFileSync|appendFileSync|createWriteStream)\s*\([^)]*(?:metodologia|claude-especialista)/i.test(
    CAMINHO_FONTE_RODAR
  )
  ok('rodar.mjs não contém NENHUMA chamada de escrita que mencione metodologia.md/claude-especialista.md', !escreveMetodologia)
  ok(
    'a sessão de pesquisa só recebe a ferramenta WebSearch (sem Write/Edit/Bash)',
    /tools:\s*\[\s*'WebSearch'\s*\]/.test(CAMINHO_FONTE_RODAR)
  )

  // ---- 8b) a ARMADILHA: arquivos de verdade, marcados somente-leitura, que
  // lançam se alguém tentar escrever. Rodar a rotina inteira não pode tocá-los.
  const { raiz, dirPesquisa, dirPonte, dirFontes } = novoHomeFalso()
  const caminhoMetodologia = join(raiz, 'metodologia.md')
  const caminhoEspecialista = join(raiz, 'claude-especialista.md')
  const CONTEUDO_ORIGINAL_METODOLOGIA = '# metodologia — NÃO TOCAR\n\nse isto mudar, a rotina escreveu onde não devia.\n'
  writeFileSync(caminhoMetodologia, CONTEUDO_ORIGINAL_METODOLOGIA, 'utf8')
  writeFileSync(caminhoEspecialista, '# claude-especialista — NÃO TOCAR\n', 'utf8')
  chmodSync(caminhoMetodologia, 0o444)
  chmodSync(caminhoEspecialista, 0o444)

  // Prova que a armadilha É real antes de confiar nela: uma escrita direta
  // TEM de lançar, ou o teste abaixo não provaria nada.
  let armadilhaFunciona = false
  try {
    writeFileSync(caminhoMetodologia, 'violação')
  } catch {
    armadilhaFunciona = true
  }
  ok('a armadilha em si é real: escrever no arquivo somente-leitura lança', armadilhaFunciona)

  const caminhoSessaoFalsa = join(raiz, 'sessao-falsa.mjs')
  writeFileSync(
    caminhoSessaoFalsa,
    moduloSessaoFalsa('corpo qualquer, cita a metodologia mas não escreve nela\n\nRESUMO_MAQUINA: {"propostas": 1, "nadaNovo": false}'),
    'utf8'
  )
  const env = ambienteBase({
    dirPesquisa,
    dirPonte,
    dirFontes,
    caminhoSessaoFalsa,
    comMetodologia: true,
    metodologiaCaminho: caminhoMetodologia
  })

  try {
    const saida = JSON.parse(rodar(env).trim().split('\n').pop())
    ok('a rodada terminou OK mesmo com metodologia.md somente-leitura (só leu, nunca escreveu)', saida.ok === true, JSON.stringify(saida))
    const conteudoDepois = readFileSync(caminhoMetodologia, 'utf8')
    ok('metodologia.md continua BYTE A BYTE igual ao original', conteudoDepois === CONTEUDO_ORIGINAL_METODOLOGIA)
    const conteudoEspecialistaDepois = readFileSync(caminhoEspecialista, 'utf8')
    ok('claude-especialista.md continua intacto (nem foi aberto pela rotina)', conteudoEspecialistaDepois === '# claude-especialista — NÃO TOCAR\n')
  } finally {
    chmodSync(caminhoMetodologia, 0o666)
    chmodSync(caminhoEspecialista, 0o666)
    rmSync(raiz, { recursive: true, force: true })
  }
}

async function main() {
  console.log('Teste seco da rotina de pesquisa (sem VPS, sem modelo real)')
  parteLerItensAbertos()
  parteMontarTemas()
  parteEncanamentoTexto()
  parteMontarAviso()
  parteTravaEEstado()
  parteOutboxReusado()
  parteSemItemAberto()
  parteNuncaEscreveNaMetodologia()

  console.log(`\n${falhas ? `✗ ${falhas} falha(s)` : '✓ tudo passou'}`)
  process.exit(falhas ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
