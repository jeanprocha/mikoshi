#!/usr/bin/env node
/**
 * QUANTAS INSTRUÇÕES ESTAMOS PEDINDO QUE ELA OBEDEÇA (2026-09-04).
 *
 * O contrato é medido hoje em linhas e palavras, e as duas medidas são a
 * errada. O que degrada não é o tamanho do texto: é o **número de instruções**.
 * O campo mede que modelos de fronteira seguem ~150-200 instruções com
 * consistência razoável, que o system prompt do Claude Code já consome ~50, e —
 * a parte que assusta — que a degradação é **uniforme**: o modelo não ignora as
 * últimas regras que você acrescentou, ele ignora todas um pouco
 * (docs/PESQUISA-METODOLOGIA-2026-09.md, ponto 2).
 *
 * Se isso vale para nós, cada regra nova ENFRAQUECE as anteriores, e nenhum
 * eval individual acusa: a suíte testa seis propriedades, não as cento e tantas.
 * O sinal que o campo manda procurar já apareceu na nossa própria régua — a
 * série do bench saturou (1,22 → 1,35 → 1,39 US$) quando o contrato cresceu sem
 * trazer ganho, e o único ganho real veio de UMA regra, a visibilidade de custo.
 *
 * ## A definição, e por que ela vem antes de estar certa
 *
 * Uma régua precisa ser REPRODUTÍVEL antes de ser correta. Esta conta:
 *
 *   - todo item de lista (`- ` ou `N. `) conta como 1 instrução;
 *   - todo span em **negrito** dentro de parágrafo de prosa conta como 1;
 *   - linha de tabela de dados conta como 1 (as tabelas do contrato são
 *     referências de decisão: cada linha é um caso a seguir);
 *   - cabeçalho, citação, bloco de código e prosa sem negrito não contam.
 *
 * Ela vai errar em casos particulares — um negrito que é só ênfase, um item de
 * lista que é exemplo. Não importa para o uso: o número absoluto vale pouco, o
 * que vale é a DIFERENÇA entre duas versões do mesmo arquivo. Uma régua torta
 * mas fixa mede evolução; uma régua "certa" que muda de critério não mede nada.
 *
 * Uso (descrições das ferramentas: `--descricoes`, ver `medirDescricoes` abaixo):
 *   node scripts/contar-instrucoes.mjs                  a semente do repositório
 *   node scripts/contar-instrucoes.mjs --vps            o arquivo VIVO, na VPS
 *   node scripts/contar-instrucoes.mjs --diff-vps       só o diff, nada mais (ver abaixo)
 *
 * ## `--diff-vps`: migrar o recorte para o arquivo VIVO é escolha do Jean
 *
 * O recorte desta mudança (item 18) vive em `ponte/metodologia.md`, a
 * SEMENTE — o arquivo que dirige a arquiteta de verdade é `/home/jean/
 * metodologia.md`, NA VPS, e ele não muda sozinho: só é criado a partir da
 * semente quando ainda não existe (`lerVivoOuSemear`, em
 * `src/main/metodologia.ts`), nunca sobrescrito depois. Então este recorte
 * só chega à arquiteta se o Jean decidir levar a mudança para lá — igual a
 * toda evolução da semente desde a 8.6.
 *
 * `--diff-vps` mostra o que mudaria, e SÓ isso: um `ssh ... cat` de leitura
 * (a mesma chamada do `--vps` acima) seguido de um `diff -u` local contra a
 * semente deste repositório. Nunca escreve na VPS — quem decide aplicar (por
 * exemplo colando o trecho novo no arquivo vivo, ou substituindo o arquivo
 * inteiro) é o Jean, à mão, olhando o diff.
 *
 * ## Sempre vs. situacional (2026-09-10, item 18 do PONTOS-FRACOS-ARQUITETA.md)
 *
 * `src/main/metodologia.ts` recorta seções `### <título>` de dentro de um
 * contrato e só as entrega a quem está NAQUELA situação (fase paralela, git
 * cego e, desde esta mudança, quatro seções do contrato da arquiteta). Uma
 * seção assim não soma no que a sessão recebe no caso comum — e por isso a
 * conta abaixo separa `instrucoes` (tudo que está no arquivo) de
 * `instrucoesSempre` (o que sobra sem nenhuma seção situacional). É
 * `instrucoesSempre` que mede contra o teto de referência: o que sobe se
 * alguém acrescentar prosa sempre-válida, não se acrescentar uma seção
 * situacional nova — essa é o ganho que o recorte existe para dar.
 */
import { execFileSync } from 'child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const HOST = process.env.MIKOSHI_HOST || 'mikoshi'

/**
 * QUAIS `###` SÃO SITUACIONAIS (2026-09-10, item 18 do
 * PONTOS-FRACOS-ARQUITETA.md — a arquiteta ganhou recorte).
 *
 * Até aqui, todo `###` de um contrato contava para o total que a sessão
 * recebe — certo, porque nenhum contrato tinha seção situacional dentro de
 * si (a de executor/revisor vivia FORA do que a régua de orçamento olhava:
 * `situacionais` nunca somava no `arquiteta.instrucoes`, porque a seção
 * situacional do executor mora dentro de "Contrato do executor", que ninguém
 * media contra teto). Agora "Contrato da arquiteta" tem quatro `###`
 * situacionais dentro de si, e contá-las no total é medir instrução que a
 * sessão da arquiteta NÃO recebe fora da situação — o oposto do que este
 * script existe para provar.
 *
 * A lista vem do bundle (`ponte/metodologia.bundle.mjs`), não duplicada
 * aqui à mão: `src/main/metodologia.ts` exporta os títulos exatos que
 * `carregarContratos` recorta, e é essa mesma lista que decide o que sai do
 * contrato — importar dali é o que impede as duas contas divergirem. Se o
 * bundle não existir (checkout novo, antes do primeiro `npm run
 * build:ponte`), a conta degrada para a de antes — tudo conta como sempre —
 * em vez de quebrar o script.
 */
export async function titulosSituacionais() {
  const bundle = join(RAIZ, 'ponte', 'metodologia.bundle.mjs')
  if (!existsSync(bundle)) return new Set()
  try {
    const mod = await import(pathToFileURL(bundle).href)
    const titulos = [
      ...Object.values(mod.TITULOS_SITUACIONAIS_ARQUITETA ?? {}),
      // G.29: as três seções situacionais novas (techlead:paralela, qa:sem-tela, arquiteta:triagem), que moram em
      // `## Seções situacionais` — nenhuma é regra de "sempre", todas só chegam a quem está na situação.
      ...Object.values(mod.TITULOS_SITUACIONAIS_NOVOS ?? {}),
      mod.TITULO_SITUACIONAL_EXECUTOR,
      mod.TITULO_SITUACIONAL_REVISOR
    ].filter(Boolean)
    return new Set(titulos.map((t) => t.toLowerCase()))
  } catch {
    // Bundle presente mas quebrado (build velho, formato mudou): a conta
    // degrada em vez de derrubar o script — melhor um número conservador
    // (tudo conta como sempre) do que nenhum número.
    return new Set()
  }
}

/**
 * G.29: o título do `##` que reúne as situacionais da arquiteta, do techlead e da QA (`TITULO_SECAO_SITUACIONAIS`, do bundle).
 * Ele NÃO é um contrato — é só a prateleira onde as seções situacionais moram —, então a conta o lista (a medição não esconde
 * nada) mas não o soma no total do arquivo nem o trata como "o que uma sessão recebe". Sem o bundle, o nome de sempre.
 */
export async function tituloDaSecaoSituacional() {
  const bundle = join(RAIZ, 'ponte', 'metodologia.bundle.mjs')
  if (!existsSync(bundle)) return 'Seções situacionais'
  try {
    const mod = await import(pathToFileURL(bundle).href)
    return mod.TITULO_SECAO_SITUACIONAIS ?? 'Seções situacionais'
  } catch {
    return 'Seções situacionais'
  }
}

/** Um teto de referência, não uma regra: ~150-200 no total, ~50 já gastos pelo harness. */
const ORCAMENTO = { total: 175, jaGasto: 50 }

// Exportadas para `scripts/testar-metodologia.mjs` reusar a MESMA régua em
// vez de duplicá-la — uma régua reproduzida de memória diverge da original
// mais cedo ou mais tarde, e o teste existe para pegar exatamente esse tipo
// de coisa (2026-09-10).
export function contarBloco(linhas) {
  let n = 0
  let emCodigo = false
  for (const bruta of linhas) {
    const l = bruta.trim()
    if (l.startsWith('```')) {
      emCodigo = !emCodigo
      continue
    }
    if (emCodigo || !l) continue
    if (l.startsWith('#')) continue
    if (l.startsWith('>')) continue
    if (l.startsWith('<!--') || l.startsWith('-->')) continue

    // Tabela: só as linhas de dados. O cabeçalho e o separador não são casos.
    if (l.startsWith('|')) {
      if (!/^\|[\s:|-]+\|$/.test(l)) n++
      continue
    }
    // Item de lista: um item, uma instrução — mesmo que traga negrito dentro.
    if (/^([-*]\s|\d+\.\s)/.test(l)) {
      n++
      continue
    }
    // Prosa: cada span em negrito é uma regra que alguém quis destacar.
    const negritos = l.match(/\*\*[^*]+\*\*/g)
    if (negritos) n += negritos.length
  }
  return n
}

export function analisar(texto, situacionais) {
  const linhas = texto.split('\n')
  const contratos = []
  let atual = null
  let secao = null

  for (const l of linhas) {
    const h2 = l.match(/^##\s+(.+?)\s*$/)
    const h3 = l.match(/^###\s+(.+?)\s*$/)
    if (h2 && !l.startsWith('###')) {
      atual = { titulo: h2[1], linhas: [], secoes: [] }
      contratos.push(atual)
      secao = null
      continue
    }
    if (h3 && atual) {
      secao = { titulo: h3[1], linhas: [] }
      atual.secoes.push(secao)
    }
    if (atual) atual.linhas.push(l)
    if (secao) secao.linhas.push(l)
  }

  for (const c of contratos) {
    c.instrucoes = contarBloco(c.linhas)
    c.palavras = c.linhas.join(' ').split(/\s+/).filter(Boolean).length
    let situacionaisInstrucoes = 0
    for (const s of c.secoes) {
      s.instrucoes = contarBloco(s.linhas)
      s.situacional = situacionais.has(s.titulo.toLowerCase())
      if (s.situacional) situacionaisInstrucoes += s.instrucoes
    }
    // O que a sessão recebe SEM estar numa situação específica: o total do
    // contrato menos as seções situacionais que ele carrega dentro de si.
    // Antes de existir seção situacional dentro de um contrato (só a
    // arquiteta tem, desde 2026-09-10), isto sempre foi igual a `instrucoes`.
    c.instrucoesSempre = c.instrucoes - situacionaisInstrucoes
  }
  return contratos
}

function ler() {
  if (process.argv.includes('--vps')) {
    const saida = execFileSync(
      'ssh',
      ['-o', 'BatchMode=yes', HOST, 'cat ~/metodologia.md'],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }
    )
    return { texto: saida, onde: `${HOST}:~/metodologia.md (VIVO)` }
  }
  const p = join(RAIZ, 'ponte', 'metodologia.md')
  return { texto: readFileSync(p, 'utf8'), onde: 'ponte/metodologia.md (semente)' }
}

/**
 * `--diff-vps`: só MOSTRA o que mudaria se a semente deste repositório
 * virasse o arquivo vivo na VPS. Lê os dois (a semente local, o vivo por
 * `ssh ... cat`, a mesma chamada de sempre) e roda `diff -u` — nunca
 * escreve, nunca aplica; quem decide levar a mudança para lá é o Jean, à
 * mão. Ver o comentário do topo do arquivo ("## --diff-vps") para o porquê.
 */
function mostrarDiffVps() {
  const semente = readFileSync(join(RAIZ, 'ponte', 'metodologia.md'), 'utf8')
  const vivo = execFileSync('ssh', ['-o', 'BatchMode=yes', HOST, 'cat ~/metodologia.md'], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024
  })

  if (semente === vivo) {
    console.log(`\nsem diferença entre ponte/metodologia.md e ${HOST}:~/metodologia.md\n`)
    return
  }

  const dir = mkdtempSync(join(tmpdir(), 'metodologia-diff-'))
  try {
    const arquivoVivo = join(dir, 'vivo-na-vps.md')
    writeFileSync(arquivoVivo, vivo, 'utf8')
    console.log(`\ndiff -u ${HOST}:~/metodologia.md  ponte/metodologia.md  (a VPS é o lado esquerdo)\n`)
    try {
      // `diff` sai com código 1 quando HÁ diferença — não é falha do
      // comando, é o resultado esperado. `execFileSync` lança mesmo assim;
      // o que interessa é o `stdout` que ele capturou junto.
      const saida = execFileSync('diff', ['-u', arquivoVivo, join(RAIZ, 'ponte', 'metodologia.md')], {
        encoding: 'utf8'
      })
      console.log(saida)
    } catch (err) {
      if (typeof err.stdout === 'string' && err.stdout) {
        console.log(err.stdout)
      } else {
        throw err
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * AS DESCRIÇÕES DAS FERRAMENTAS, POR PAPEL (15/11, avaliação de 14/11, focos 3.1 e 5.1).
 *
 * Por que está aqui: o contador acima só mede o `metodologia.md`, mas o agente lê também a `description` de TODA ferramenta do papel
 * dele a cada chamada (o techlead abria a perna com ~59 mil tokens, ~86 mil caracteres só de descrições em `descricoes.ts`). Cada
 * regra a mais enfraquece as outras — vale para a descrição como vale para o contrato — e esta medida faltava.
 *
 * O critério é o MESMO do `contarBloco` (item de lista e negrito contam 1) mais um acréscimo, porque descrição é prosa corrida sem
 * markdown e `contarBloco` daria ~0: cada FRASE (corte em ". ", "; " fica de fora) conta 1. Como o resto da régua, o número
 * absoluto vale pouco; vale a diferença entre duas versões.
 *
 * A constante entra no papel que tem a ferramenta (`FERRAMENTAS_POR_PAPEL`). `ACRESCIMO_*` é o parágrafo que se soma a uma descrição que
 * mora em `arquiteta.ts`: entra na conta (é o que o agente lê), mas o texto-base inline NÃO — esse a conta só lista (`inlineGrandes`).
 * Uma constante em dois papéis conta nos dois: cada papel lê a sua cópia.
 */
export function contarInstrucoesDeDescricao(texto) {
  const frases = texto.split(/(?<=[.!?:])\s+(?=\S)/).filter((f) => f.trim().length > 3).length
  return contarBloco(texto.split('\n')) + frases
}

/** `DESCRICAO_JULGAR_FASE` → { tool: 'julgar_fase', so: null }; as três `*_PO`/`SEM_PO` valem só para um papel. */
export function ferramentaDaConstante(nome) {
  const ESPECIAIS = {
    ACRESCIMO_APROVAR_SPEC_DA_PO: { tool: 'aprovar_spec', so: ['po'] },
    ACRESCIMO_OBSERVAR_PROJETO_DA_PO: { tool: 'observar_projeto', so: ['po'] },
    ACRESCIMO_INICIAR_ATIVIDADE_SEM_PO: { tool: 'iniciar_atividade', so: ['po'] },
    ACRESCIMO_APROVAR_SPEC: { tool: 'aprovar_spec', so: ['po'] }
  }
  if (ESPECIAIS[nome]) return ESPECIAIS[nome]
  const m = nome.match(/^(?:DESCRICAO|ACRESCIMO)_(.+)$/)
  return m ? { tool: m[1].toLowerCase(), so: null } : null
}

/**
 * Mede `src/main/agentes/descricoes.ts` por constante e por papel. Empacota o arquivo e `papeis.ts` com o esbuild num diretório
 * temporário (os dois são módulos puros). Devolve { total, porConstante: [{nome, tool, chars, instrucoes, papeis}], porPapel: {papel:{chars,instrucoes,constantes}} }.
 */
export async function medirDescricoes() {
  const { buildSync } = await import('esbuild')
  const dir = mkdtempSync(join(tmpdir(), 'descricoes-'))
  try {
    const carregar = (entrada, nome) => {
      const o = join(dir, nome)
      buildSync({ entryPoints: [join(RAIZ, entrada)], bundle: true, format: 'esm', platform: 'node', outfile: o, logLevel: 'error' })
      return import(pathToFileURL(o).href)
    }
    const D = await carregar('src/main/agentes/descricoes.ts', 'descricoes.mjs')
    const P = await carregar('src/main/agentes/papeis.ts', 'papeis.mjs')
    const porConstante = []
    for (const [nome, valor] of Object.entries(D)) {
      if (typeof valor !== 'string' || !/^(DESCRICAO|ACRESCIMO)_/.test(nome)) continue
      const f = ferramentaDaConstante(nome)
      if (!f) continue
      const papeis = Object.entries(P.FERRAMENTAS_POR_PAPEL)
        .filter(([papel, lista]) => lista.includes(f.tool) && (!f.so || f.so.includes(papel)))
        .map(([papel]) => papel)
      porConstante.push({ nome, tool: f.tool, chars: valor.length, instrucoes: contarInstrucoesDeDescricao(valor), papeis })
    }
    const porPapel = {}
    for (const c of porConstante) {
      for (const papel of c.papeis.length ? c.papeis : ['(fora dos papéis)']) {
        const p = (porPapel[papel] ??= { chars: 0, instrucoes: 0, constantes: 0 })
        p.chars += c.chars
        p.instrucoes += c.instrucoes
        p.constantes++
      }
    }
    return { total: porConstante.reduce((s, c) => s + c.chars, 0), porConstante, porPapel }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const cinza = (t) => `\x1b[90m${t}\x1b[0m`
const forte = (t) => `\x1b[1m${t}\x1b[0m`
const amarelo = (t) => `\x1b[33m${t}\x1b[0m`

/**
 * O corpo do CLI, isolado numa função e só chamado quando este arquivo é o
 * PONTO DE ENTRADA (guarda abaixo) — não quando é importado.
 * `scripts/testar-metodologia.mjs` importa `contarBloco`/`analisar`/
 * `titulosSituacionais` deste módulo para reusar a régua exata, e sem a
 * guarda o `import` dispararia leitura de arquivo (e, com `--vps`, `ssh`)
 * como efeito colateral — o que um teste seco não pode ter.
 */
async function main() {
  const { texto, onde } = ler()
  const situacionais = await titulosSituacionais()
  const contratos = analisar(texto, situacionais)
  const tituloSituacionais = (await tituloDaSecaoSituacional()).toLowerCase()
  // Só medição, fora do total: a prateleira das situacionais e o contrato da arquiteta v1 (guardado FORA da carga, para comparação, até a implantação).
  const soMedicao = (c) => c.titulo.toLowerCase() === tituloSituacionais || c.titulo.toLowerCase().includes('(v1,')

  console.log(forte('\ninstrucoes por contrato'))
  console.log(cinza(`  ${onde}\n`))

  let total = 0
  let totalSempre = 0
  for (const c of contratos) {
    if (!soMedicao(c)) {
      total += c.instrucoes
      totalSempre += c.instrucoesSempre
    }
    console.log(`  ${c.titulo}${soMedicao(c) ? '  (só medição: não entra na carga de nenhuma sessão — prateleira de situacionais ou contrato v1 guardado para comparação)' : ''}`)
    if (c.instrucoesSempre === c.instrucoes) {
      console.log(cinza(`    ${c.instrucoes} instrucoes · ${c.palavras} palavras`))
    } else {
      // Contrato com seção situacional dentro de si (só a arquiteta, hoje): o
      // total do arquivo e o que a sessão recebe fora de uma situação são
      // números diferentes, e escondê-los atrás de um só ia enganar a régua —
      // era exatamente a lacuna que o item 18 do PONTOS-FRACOS-ARQUITETA
      // apontou (o recorte existia mas nunca tinha sido aplicado aqui dentro).
      console.log(
        cinza(`    ${c.instrucoes} instrucoes no arquivo · ${c.palavras} palavras`) +
          amarelo(` · ${c.instrucoesSempre} sempre (fora de situação)`)
      )
    }
    // Só as subseções que pesam: uma lista de todas viraria ruído.
    const pesadas = c.secoes.filter((s) => s.instrucoes >= 3).sort((a, b) => b.instrucoes - a.instrucoes)
    for (const s of pesadas) {
      const marca = s.situacional ? amarelo(' (situacional)') : ''
      console.log(cinza(`      ${String(s.instrucoes).padStart(3)}  ${s.titulo}`) + marca)
    }
    console.log('')
  }

  const arquiteta = contratos.find((c) => /arquiteta/i.test(c.titulo))
  console.log(forte(`  TOTAL do arquivo: ${total} instrucoes (${totalSempre} fora de situação)`))
  if (arquiteta) {
    // O que importa é o contrato que UMA sessão recebe, não a soma dos três:
    // a arquiteta nunca vê o contrato do revisor, e vice-versa. E dentro dele,
    // o que importa para o teto é o que ela recebe SEM estar numa situação
    // específica — `instrucoesSempre`, não `instrucoes` — porque é isso que
    // toda sessão carrega, e a situacional só soma para quem está nela.
    const sobra = ORCAMENTO.total - ORCAMENTO.jaGasto - arquiteta.instrucoesSempre
    console.log(
      cinza(
        `  a sessão da arquiteta recebe ${arquiteta.instrucoesSempre} fora de situação ` +
          `(${arquiteta.instrucoes} no arquivo, com as situacionais); com ~${ORCAMENTO.jaGasto} ja gastos pelo harness, ` +
          `sobram ~${sobra} do teto de referencia de ${ORCAMENTO.total}`
      )
    )
    if (sobra < 0) {
      console.log(cinza('  acima do teto de referencia — regra nova deveria vir com uma candidata a sair'))
    }
    if (situacionais.size === 0) {
      console.log(
        amarelo(
          '  aviso: não encontrei ponte/metodologia.bundle.mjs (ou ele não exporta os títulos situacionais) — ' +
            'rode `npm run build:ponte:metodologia` para a conta separar sempre de situacional. Até lá, ' +
            '"fora de situação" acima é igual ao total do arquivo.'
        )
      )
    }
  }
  console.log('')
}

// Só roda o CLI quando este arquivo É o ponto de entrada (`node
// scripts/contar-instrucoes.mjs`), nunca quando é importado por outro módulo.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv.includes('--descricoes')) {
    const m = await medirDescricoes()
    console.log(forte('\ndescrições das ferramentas (src/main/agentes/descricoes.ts), por papel'))
    console.log(cinza(`  total do arquivo (constantes de descrição): ${m.total} caracteres\n`))
    for (const [papel, p] of Object.entries(m.porPapel)) console.log(`  ${papel.padEnd(22)} ${String(p.chars).padStart(6)} caracteres · ${String(p.instrucoes).padStart(4)} instrucoes · ${p.constantes} constantes`)
    console.log('')
    for (const c of [...m.porConstante].sort((a, b) => b.chars - a.chars)) console.log(cinza(`  ${String(c.chars).padStart(6)}  ${c.nome}`))
    console.log('')
  } else if (process.argv.includes('--diff-vps')) {
    mostrarDiffVps()
  } else {
    await main()
  }
}
