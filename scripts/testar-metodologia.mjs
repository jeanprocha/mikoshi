/**
 * TESTE SECO do recorte situacional em `src/main/metodologia.ts` (2026-09-10,
 * item 18 do PONTOS-FRACOS-ARQUITETA.md — "orçamento de instrução apertado, e
 * a arquiteta nunca foi recortada").
 *
 * O alvo é o BUNDLE (`ponte/metodologia.bundle.mjs`), não o `.ts` — mesmo
 * princípio do `testar-ambientes.mjs`: é o bundle que a ponte carrega de
 * verdade, então rodar contra ele prova que compila e se comporta certo.
 *
 * Fixture: um `metodologia.md` de MENTIRA (nunca o real), com os três
 * contratos e as cinco seções situacionais que existem hoje — as quatro da
 * arquiteta mais a do executor — mais a do revisor, seis ao todo. Os
 * títulos das seções vêm IMPORTADOS do bundle (`TITULOS_SITUACIONAIS_ARQUITETA`,
 * `TITULO_SITUACIONAL_EXECUTOR`, `TITULO_SITUACIONAL_REVISOR`), não
 * digitados à mão aqui — se um título mudar em `metodologia.ts`, a fixture
 * segue junto, e o teste continua provando a coisa certa em vez de degradar
 * em silêncio para "a seção sumiu, mas isso é normal" (ver o comentário de
 * `partirSubsecao` sobre seção ausente não ser erro).
 *
 * O que a suíte prova, um caso por vez:
 *
 *   1. Cada papel recebe SÓ o que é dele — a arquiteta não vê texto do
 *      executor nem do revisor, e vice-versa nos dois sentidos.
 *   2. Nenhuma seção situacional aparece no contrato BASE de ninguém — ela só
 *      existe em `situacionais[chave]`.
 *   3. Cada seção situacional sai inteira e correta na chave certa.
 *   4. Seção situacional AUSENTE do arquivo (alguém apagou) não derruba o
 *      carregamento — vira string vazia, como o comentário de `partirSubsecao`
 *      promete.
 *   5. A PROVA QUE MAIS IMPORTA: nenhuma instrução do original desaparece.
 *      Para cada contrato, a contagem de instruções do texto ORIGINAL
 *      (íntegro, antes do recorte) bate exatamente com a soma de
 *      (contrato BASE entregue) + (todas as seções situacionais recortadas
 *      dele) — usando a MESMA régua de `scripts/contar-instrucoes.mjs`
 *      (`contarBloco`/`analisar`, importadas de lá, não duplicadas aqui).
 *
 *   npm run test:metodologia
 */
import { execSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { resolve, join } from 'node:path'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'

const bundle = process.env.METODOLOGIA_BUNDLE
if (!bundle) {
  execSync('npm run --silent build:ponte:metodologia', { stdio: 'inherit' })
}

const {
  carregarContratos,
  ARQUIVO_METODOLOGIA,
  TITULOS_SITUACIONAIS_ARQUITETA,
  TITULO_SITUACIONAL_EXECUTOR,
  TITULO_SITUACIONAL_REVISOR
} = await import(pathToFileURL(resolve(bundle ?? 'ponte/metodologia.bundle.mjs')).href)

// A MESMA régua do orçamento de instrução — nunca reimplementada aqui, pelo
// motivo que o comentário de `contarBloco` em contar-instrucoes.mjs explica:
// uma régua reproduzida de memória diverge da original mais cedo ou mais
// tarde, e é exatamente esse tipo de divergência que este teste existe para
// pegar.
const { contarBloco, analisar } = await import(pathToFileURL(resolve('scripts/contar-instrucoes.mjs')).href)

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${detalhe}` : ''}`)
  }
}

const contar = (texto) => contarBloco((texto ?? '').split('\n'))

// ------------------------------------------------------------- a fixture
const homolog = TITULOS_SITUACIONAIS_ARQUITETA['arquiteta:homolog']
const paralelaArquiteta = TITULOS_SITUACIONAIS_ARQUITETA['arquiteta:paralela']
const gateRecusa = TITULOS_SITUACIONAIS_ARQUITETA['arquiteta:gate-recusa']
const consolidacaoPendencia = TITULOS_SITUACIONAIS_ARQUITETA['arquiteta:consolidacao-pendencia']

/** Monta um `metodologia.md` de mentira; `omitir` tira uma seção situacional, para o caso 4. */
function montarFixture(omitir) {
  const manter = (titulo, corpo) => (titulo === omitir ? '' : `\n\n### ${titulo}\n\n${corpo}`)
  return `# Metodologia FALSA (fixture de teste, não é a real)

## Contrato da arquiteta

**Regra sempre da arquiteta 1.** Prosa comum com **destaque sempre da arquiteta 2** no meio.

- Item de lista sempre da arquiteta 3
- Item de lista sempre da arquiteta 4${manter(
    homolog,
    '**Regra homolog 1.** Só vale com um problema relatado em ambiente de homologação.'
  )}${manter(
    paralelaArquiteta,
    '- Regra paralela da arquiteta 1\n- Regra paralela da arquiteta 2\n\n**Regra paralela da arquiteta 3** em prosa.'
  )}${manter(gateRecusa, '**Regra gate-recusa 1.** E mais um **destaque gate-recusa 2**.')}${manter(
    consolidacaoPendencia,
    '**Regra consolidacao-pendencia 1.**\n\n- Item consolidacao-pendencia 2'
  )}

## Contrato do executor

**Regra sempre do executor 1.** Nunca toque no que é da arquiteta ou do revisor.

- Item sempre do executor 2${manter(
    TITULO_SITUACIONAL_EXECUTOR,
    '**Regra executor-paralela 1.** Só nesta situação.\n\n- Item executor-paralela 2'
  )}

## Contrato do revisor

**Regra sempre do revisor 1.** Só leitura — nunca faz o que é do executor.${manter(
    TITULO_SITUACIONAL_REVISOR,
    '**Regra revisor-git-cego 1.**\n\n- Item revisor-git-cego 2'
  )}
`
}

const raiz = mkdtempSync(join(tmpdir(), 'metodologia-teste-'))
const sementeDir = join(raiz, 'semente')
const vivoDir = join(raiz, 'vivo')
mkdirSync(sementeDir, { recursive: true })
// vivoDir NASCE vazio de propósito: `lerVivoOuSemear` semeia a partir da
// semente no primeiro uso, exatamente como numa VPS nova — o teste exercita
// esse caminho de fábrica em vez de só o caso "arquivo já existe".

try {
  writeFileSync(join(sementeDir, ARQUIVO_METODOLOGIA), montarFixture(), 'utf8')

  const m = carregarContratos(vivoDir, sementeDir)

  // ---------------------------------------------- 1. isolamento por papel
  conferir(
    'arquiteta nao recebe texto do executor',
    !m.arquiteta.includes('Regra sempre do executor'),
    m.arquiteta
  )
  conferir('arquiteta nao recebe texto do revisor', !m.arquiteta.includes('Regra sempre do revisor'), m.arquiteta)
  conferir('executor nao recebe texto da arquiteta', !m.executor.includes('Regra sempre da arquiteta'), m.executor)
  conferir('executor nao recebe texto do revisor', !m.executor.includes('Regra sempre do revisor'), m.executor)
  conferir('revisor nao recebe texto da arquiteta', !m.revisor.includes('Regra sempre da arquiteta'), m.revisor)
  conferir('revisor nao recebe texto do executor', !m.revisor.includes('Regra sempre do executor'), m.revisor)

  conferir('arquiteta recebe a propria regra sempre', m.arquiteta.includes('Regra sempre da arquiteta 1'))
  conferir('executor recebe a propria regra sempre', m.executor.includes('Regra sempre do executor 1'))
  conferir('revisor recebe a propria regra sempre', m.revisor.includes('Regra sempre do revisor 1'))

  // A língua da Frequência (24/10): os três contratos fecham com a regra de português, venha o texto do arquivo vivo que vier.
  conferir(
    'os tres contratos terminam com a regra de idioma (portugues do Brasil, inclusive a description dos comandos)',
    [m.arquiteta, m.executor, m.revisor].every((c) => c.trimEnd().endsWith('Escreva tudo em português do Brasil, inclusive a `description` dos comandos. Não traduza nomes de código, comandos nem a saída de programas.'))
  )

  // --------------------------------- 2. situacional nao vaza pro contrato base
  conferir('base da arquiteta nao tem a secao homolog', !m.arquiteta.includes('Regra homolog 1'))
  conferir('base da arquiteta nao tem a secao paralela', !m.arquiteta.includes('Regra paralela da arquiteta 1'))
  conferir('base da arquiteta nao tem a secao gate-recusa', !m.arquiteta.includes('Regra gate-recusa 1'))
  conferir(
    'base da arquiteta nao tem a secao consolidacao-pendencia',
    !m.arquiteta.includes('Regra consolidacao-pendencia 1')
  )
  conferir('base do executor nao tem a secao paralela', !m.executor.includes('Regra executor-paralela 1'))
  conferir('base do revisor nao tem a secao git-cego', !m.revisor.includes('Regra revisor-git-cego 1'))

  // ------------------------------------- 3. situacional sai na chave certa
  conferir(
    'arquiteta:homolog tem o bloco certo',
    m.situacionais['arquiteta:homolog']?.includes('Regra homolog 1')
  )
  conferir(
    'arquiteta:paralela tem o bloco certo',
    m.situacionais['arquiteta:paralela']?.includes('Regra paralela da arquiteta 3')
  )
  conferir(
    'arquiteta:gate-recusa tem o bloco certo',
    m.situacionais['arquiteta:gate-recusa']?.includes('Regra gate-recusa 1')
  )
  conferir(
    'arquiteta:consolidacao-pendencia tem o bloco certo',
    m.situacionais['arquiteta:consolidacao-pendencia']?.includes('Regra consolidacao-pendencia 1')
  )
  conferir('executor:paralela tem o bloco certo', m.situacionais['executor:paralela']?.includes('Regra executor-paralela 1'))
  conferir('revisor:git-cego tem o bloco certo', m.situacionais['revisor:git-cego']?.includes('Regra revisor-git-cego 1'))

  // Cada bloco situacional só aparece NA PRÓPRIA chave, nunca nas outras —
  // prova que o recorte não embaralhou seção de um papel com a de outro.
  const chaves = Object.keys(m.situacionais)
  for (const chave of chaves) {
    for (const outra of chaves) {
      if (chave === outra) continue
      const meuBloco = m.situacionais[chave]
      if (!meuBloco) continue
      conferir(
        `situacionais['${chave}'] nao vaza para situacionais['${outra}']`,
        !m.situacionais[outra]?.includes(meuBloco)
      )
    }
  }

  // ------------------------------- 4. secao ausente nao derruba o carregamento
  const raizOmitido = mkdtempSync(join(tmpdir(), 'metodologia-teste-omitido-'))
  const sementeOmitido = join(raizOmitido, 'semente')
  const vivoOmitido = join(raizOmitido, 'vivo')
  mkdirSync(sementeOmitido, { recursive: true })
  try {
    writeFileSync(join(sementeOmitido, ARQUIVO_METODOLOGIA), montarFixture(homolog), 'utf8')
    const mOmitido = carregarContratos(vivoOmitido, sementeOmitido)
    conferir(
      'secao homolog apagada do arquivo vira string vazia, nao erro',
      mOmitido.situacionais['arquiteta:homolog'] === ''
    )
    conferir(
      'as outras tres secoes situacionais da arquiteta continuam intactas',
      mOmitido.situacionais['arquiteta:paralela']?.includes('Regra paralela da arquiteta 1') &&
        mOmitido.situacionais['arquiteta:gate-recusa']?.includes('Regra gate-recusa 1') &&
        mOmitido.situacionais['arquiteta:consolidacao-pendencia']?.includes('Regra consolidacao-pendencia 1')
    )
    conferir(
      'contrato base da arquiteta continua saindo inteiro sem a secao apagada',
      mOmitido.arquiteta.includes('Regra sempre da arquiteta 1')
    )
  } finally {
    rmSync(raizOmitido, { recursive: true, force: true })
  }

  // ------------- 5. a prova que mais importa: nenhuma instrução desaparece
  const fixtureCompleta = montarFixture()
  // `analisar` com um Set vazio marca NADA como situacional — o que ele
  // devolve em `instrucoes` por contrato é a contagem do texto ORIGINAL,
  // íntegro, antes de qualquer recorte. É o número contra o qual a soma
  // (base entregue + situacionais recortadas) tem que bater.
  const original = analisar(fixtureCompleta, new Set())
  const porTitulo = (titulo) => original.find((c) => c.titulo === titulo)

  const casos = [
    {
      titulo: 'Contrato da arquiteta',
      base: m.arquiteta,
      blocos: [
        m.situacionais['arquiteta:homolog'],
        m.situacionais['arquiteta:paralela'],
        m.situacionais['arquiteta:gate-recusa'],
        m.situacionais['arquiteta:consolidacao-pendencia']
      ]
    },
    { titulo: 'Contrato do executor', base: m.executor, blocos: [m.situacionais['executor:paralela']] },
    { titulo: 'Contrato do revisor', base: m.revisor, blocos: [m.situacionais['revisor:git-cego']] }
  ]

  for (const caso of casos) {
    const c = porTitulo(caso.titulo)
    conferir(`"${caso.titulo}" existe no original`, !!c, JSON.stringify(original.map((x) => x.titulo)))
    if (!c) continue
    const somaEntregue = contar(caso.base) + caso.blocos.reduce((acc, b) => acc + contar(b), 0)
    conferir(
      `"${caso.titulo}": original (${c.instrucoes}) == base entregue + situacionais (${somaEntregue})`,
      c.instrucoes === somaEntregue,
      `original=${c.instrucoes} base=${contar(caso.base)} situacionais=${caso.blocos.map(contar).join('+')}`
    )
  }
} finally {
  rmSync(raiz, { recursive: true, force: true })
}

console.log(`${total - falhou}/${total} casos passaram`)
if (falhou) process.exit(1)
