/**
 * TESTE SECO dos contratos em `src/main/metodologia.ts` (2026-09-10, item 18 do PONTOS-FRACOS-ARQUITETA.md — recorte
 * situacional; 2026-10-27, G.29 passo 1b — o contrato único da arquiteta partido em NÚCLEO + um contrato por papel).
 *
 * O alvo é o BUNDLE (`ponte/metodologia.bundle.mjs`), não o `.ts` — mesmo princípio do `testar-ambientes.mjs`: é o
 * bundle que a ponte carrega de verdade, então rodar contra ele prova que compila e se comporta certo.
 *
 * Três fixtures de MENTIRA (nunca o arquivo real) e uma parte contra o arquivo REAL:
 *
 *   A. FORMATO ANTIGO — o `metodologia.md` de antes do G.29 (três contratos, as situacionais dentro deles). É o que o
 *      `/home/jean/metodologia.md` da VPS é até o Jean aplicar a metodologia nova, e a ponte nova tem que carregá-lo
 *      sem cair. Aqui ficam os casos de sempre: cada papel recebe SÓ o que é dele; situacional não vaza para o
 *      contrato base; secção ausente vira string vazia; e a PROVA QUE MAIS IMPORTA: nenhuma instrução desaparece no
 *      recorte (a MESMA régua de `scripts/contar-instrucoes.mjs`, importada de lá, não duplicada).
 *   B. FORMATO NOVO — núcleo, PO, arquiteta (com `### Sem PO` e os três `### Momento:`), techlead, executor, QA,
 *      revisor, `## Seções situacionais` e, no fim, o contrato antigo `(v1 …)`, que NÃO pode entrar em nenhuma carga.
 *      Prova `comporContrato`, `medirContratos` e os tetos.
 *   C. FALLBACK — vivo antigo (ou incompleto) + semente nova: as seções que faltam vêm da semente e entram em
 *      `avisos`; nada derruba a sessão.
 *   D. O ARQUIVO REAL (`ponte/metodologia.md`): as seções existem, os TETOS valem (o teste FALHA se um contrato
 *      passar do teto), o contrato v1 fica fora da carga, e as chaves das situacionais de antes continuam as mesmas.
 *
 *   npm run test:metodologia
 */
import { execSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { resolve, join } from 'node:path'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'

const bundle = process.env.METODOLOGIA_BUNDLE
if (!bundle) {
  execSync('npm run --silent build:ponte:metodologia', { stdio: 'inherit' })
}

const {
  carregarContratos,
  comporContrato,
  medirContratos,
  TETOS,
  REGRA_DE_IDIOMA,
  ARQUIVO_METODOLOGIA,
  ARQUIVO_ESPECIALISTA,
  TITULOS_SITUACIONAIS_ARQUITETA,
  TITULOS_SITUACIONAIS_NOVOS,
  TITULO_SITUACIONAL_EXECUTOR,
  TITULO_SITUACIONAL_REVISOR
} = await import(pathToFileURL(resolve(bundle ?? 'ponte/metodologia.bundle.mjs')).href)

// A MESMA régua do orçamento de instrução — nunca reimplementada aqui, pelo motivo que o comentário de `contarBloco`
// em contar-instrucoes.mjs explica: uma régua reproduzida de memória diverge da original mais cedo ou mais tarde, e é
// exatamente esse tipo de divergência que este teste existe para pegar.
const { contarBloco, analisar } = await import(pathToFileURL(resolve('scripts/contar-instrucoes.mjs')).href)

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${String(detalhe).slice(0, 600)}` : ''}`)
  }
}

const contar = (texto) => contarBloco((texto ?? '').split('\n'))

// ------------------------------------------------------------- as fixtures
const homolog = TITULOS_SITUACIONAIS_ARQUITETA['arquiteta:homolog']
const paralelaArquiteta = TITULOS_SITUACIONAIS_ARQUITETA['arquiteta:paralela']
const gateRecusa = TITULOS_SITUACIONAIS_ARQUITETA['arquiteta:gate-recusa']
const consolidacaoPendencia = TITULOS_SITUACIONAIS_ARQUITETA['arquiteta:consolidacao-pendencia']
const CHAVES_DE_ANTES = [
  'executor:paralela',
  'revisor:git-cego',
  'arquiteta:homolog',
  'arquiteta:paralela',
  'arquiteta:gate-recusa',
  'arquiteta:consolidacao-pendencia'
]
const CHAVES_NOVAS = ['techlead:paralela', 'qa:sem-tela', 'arquiteta:triagem']

/** A fixture do FORMATO ANTIGO; `omitir` tira uma seção situacional, para o caso 4. */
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

/** A fixture do FORMATO NOVO, na ordem do arquivo real; `semBlocosNovos` tira as três situacionais novas. */
function montarFixtureNova({ semBlocosNovos = false, semNucleo = false } = {}) {
  const novas = semBlocosNovos
    ? ''
    : `

### ${TITULOS_SITUACIONAIS_NOVOS['techlead:paralela']}

**Regra techlead-paralela 1.**

### ${TITULOS_SITUACIONAIS_NOVOS['qa:sem-tela']}

**Regra qa-sem-tela 1.**

### ${TITULOS_SITUACIONAIS_NOVOS['arquiteta:triagem']}

**Regra arquiteta-triagem 1.**`
  return `# Metodologia FALSA nova

${semNucleo ? '' : '## Núcleo\n\n**Regra do nucleo 1.** Vale para todo papel.\n'}
## Contrato da PO

**Regra sempre da PO 1.**

## Contrato da arquiteta

**Regra intro da arquiteta 1.**

### Sem PO

**Regra sem-PO da arquiteta 1.**

### Momento: plano

**Regra do momento plano 1.**

### Momento: triagem

**Regra do momento triagem 1.**

### Momento: fechamento

**Regra do momento fechamento 1.**

## Contrato do techlead

**Regra sempre do techlead 1.**

## Contrato do executor

**Regra sempre do executor 1.**

### ${TITULO_SITUACIONAL_EXECUTOR}

**Regra executor-paralela 1.**

## Contrato da QA

**Regra sempre da QA 1.**

## Contrato do revisor

**Regra sempre do revisor 1.**

### ${TITULO_SITUACIONAL_REVISOR}

**Regra revisor-git-cego 1.**

## Seções situacionais

### ${homolog}

**Regra homolog 1.**

### ${paralelaArquiteta}

**Regra paralela da arquiteta 1.**

### ${gateRecusa}

**Regra gate-recusa 1.**

### ${consolidacaoPendencia}

**Regra consolidacao-pendencia 1.**${novas}

## Contrato da arquiteta (v1, até 2026-10-27)

**SENTINELA-V1 regra do contrato antigo.**

### ${homolog}

**SENTINELA-V1 homolog antigo.**
`
}

const ESPECIALISTA = '# Especialista\n\nSENTINELA-ESPECIALISTA: fato sobre o Claude Code.\n'

/** Cria uma pasta de teste com `semente/` (e `vivo/` só quando `vivo` é dado) e devolve os caminhos. */
function lab(prefixo, { semente, vivo, especialista = true }) {
  const raiz = mkdtempSync(join(tmpdir(), `metodologia-${prefixo}-`))
  const sementeDir = join(raiz, 'semente')
  const vivoDir = join(raiz, 'vivo')
  mkdirSync(sementeDir, { recursive: true })
  mkdirSync(vivoDir, { recursive: true })
  if (semente != null) writeFileSync(join(sementeDir, ARQUIVO_METODOLOGIA), semente, 'utf8')
  // `vivo` ausente de propósito: `lerVivoOuSemear` semeia a partir da semente no primeiro uso, como numa VPS nova.
  if (vivo != null) writeFileSync(join(vivoDir, ARQUIVO_METODOLOGIA), vivo, 'utf8')
  if (especialista) writeFileSync(join(sementeDir, ARQUIVO_ESPECIALISTA), ESPECIALISTA, 'utf8')
  return { raiz, sementeDir, vivoDir, limpar: () => rmSync(raiz, { recursive: true, force: true }) }
}

const IDIOMA = 'Escreva tudo em português do Brasil, inclusive a `description` dos comandos. Não traduza nomes de código, comandos nem a saída de programas.'

// =============================================================================== A. FORMATO ANTIGO
{
  const L = lab('antigo', { semente: montarFixture(), especialista: false })
  try {
    const m = carregarContratos(L.vivoDir, L.sementeDir)

    // ---------------------------------------------- 1. isolamento por papel
    conferir('arquiteta nao recebe texto do executor', !m.arquiteta.includes('Regra sempre do executor'), m.arquiteta)
    conferir('arquiteta nao recebe texto do revisor', !m.arquiteta.includes('Regra sempre do revisor'), m.arquiteta)
    conferir('executor nao recebe texto da arquiteta', !m.executor.includes('Regra sempre da arquiteta'), m.executor)
    conferir('executor nao recebe texto do revisor', !m.executor.includes('Regra sempre do revisor'), m.executor)
    conferir('revisor nao recebe texto da arquiteta', !m.revisor.includes('Regra sempre da arquiteta'), m.revisor)
    conferir('revisor nao recebe texto do executor', !m.revisor.includes('Regra sempre do executor'), m.revisor)

    conferir('arquiteta recebe a propria regra sempre', m.arquiteta.includes('Regra sempre da arquiteta 1'))
    conferir('executor recebe a propria regra sempre', m.executor.includes('Regra sempre do executor 1'))
    conferir('revisor recebe a propria regra sempre', m.revisor.includes('Regra sempre do revisor 1'))

    // A língua da Frequência (24/10): o EXECUTOR fecha com a regra de português, venha o texto do arquivo vivo que vier.
    // Desde o G.29 os outros papéis não levam a linha no fim do contrato: a regra deles está no núcleo.
    conferir('o executor termina com a regra de idioma (portugues do Brasil, inclusive a description dos comandos)', m.executor.trimEnd().endsWith(IDIOMA))
    conferir('a regra de idioma exportada e a de sempre', REGRA_DE_IDIOMA === IDIOMA)
    conferir('arquiteta e revisor NAO terminam mais com a regra de idioma (ela vem do nucleo)', !m.arquiteta.includes(IDIOMA) && !m.revisor.includes(IDIOMA))

    // --------------------------------- 2. situacional nao vaza pro contrato base
    conferir('base da arquiteta nao tem a secao homolog', !m.arquiteta.includes('Regra homolog 1'))
    conferir('base da arquiteta nao tem a secao paralela', !m.arquiteta.includes('Regra paralela da arquiteta 1'))
    conferir('base da arquiteta nao tem a secao gate-recusa', !m.arquiteta.includes('Regra gate-recusa 1'))
    conferir('base da arquiteta nao tem a secao consolidacao-pendencia', !m.arquiteta.includes('Regra consolidacao-pendencia 1'))
    conferir('base do executor nao tem a secao paralela', !m.executor.includes('Regra executor-paralela 1'))
    conferir('base do revisor nao tem a secao git-cego', !m.revisor.includes('Regra revisor-git-cego 1'))

    // ------------------------------------- 3. situacional sai na chave certa
    conferir('arquiteta:homolog tem o bloco certo', m.situacionais['arquiteta:homolog']?.includes('Regra homolog 1'))
    conferir('arquiteta:paralela tem o bloco certo', m.situacionais['arquiteta:paralela']?.includes('Regra paralela da arquiteta 3'))
    conferir('arquiteta:gate-recusa tem o bloco certo', m.situacionais['arquiteta:gate-recusa']?.includes('Regra gate-recusa 1'))
    conferir('arquiteta:consolidacao-pendencia tem o bloco certo', m.situacionais['arquiteta:consolidacao-pendencia']?.includes('Regra consolidacao-pendencia 1'))
    conferir('executor:paralela tem o bloco certo', m.situacionais['executor:paralela']?.includes('Regra executor-paralela 1'))
    conferir('revisor:git-cego tem o bloco certo', m.situacionais['revisor:git-cego']?.includes('Regra revisor-git-cego 1'))

    // Cada bloco situacional só aparece NA PRÓPRIA chave, nunca nas outras — prova que o recorte não embaralhou seção de
    // um papel com a de outro.
    const chaves = Object.keys(m.situacionais)
    for (const chave of chaves) {
      for (const outra of chaves) {
        if (chave === outra) continue
        const meuBloco = m.situacionais[chave]
        if (!meuBloco) continue
        conferir(`situacionais['${chave}'] nao vaza para situacionais['${outra}']`, !m.situacionais[outra]?.includes(meuBloco))
      }
    }

    // ---- G.29, compatibilidade: o vivo antigo não tem núcleo nem os contratos novos, e nada disso derruba o carregamento
    conferir('vivo antigo: as chaves de antes continuam as mesmas', CHAVES_DE_ANTES.every((c) => c in m.situacionais), Object.keys(m.situacionais).join(', '))
    conferir('vivo antigo: as chaves NOVAS so aparecem quando ha o bloco (aqui nao ha: o consumidor de hoje nao as conhece)', CHAVES_NOVAS.every((c) => !(c in m.situacionais)), Object.keys(m.situacionais).join(', '))
    conferir('vivo antigo: nucleo, PO, techlead e QA saem vazios e vao para os avisos, sem lancar', m.nucleo === '' && m.po === '' && m.techlead === '' && m.qa === '' && m.avisos.length >= 4, JSON.stringify(m.avisos))
    conferir('vivo antigo: o aviso diz que o contrato da arquiteta esta no formato antigo', m.avisos.some((a) => a.includes('formato antigo')), JSON.stringify(m.avisos))
    conferir('vivo antigo: comporContrato sem nucleo devolve so o contrato (sem linhas soltas)', comporContrato(m, 'arquiteta') === m.arquiteta)

    // ------------------------------- 4. secao ausente nao derruba o carregamento
    const Lo = lab('omitido', { semente: montarFixture(homolog), especialista: false })
    try {
      const mOmitido = carregarContratos(Lo.vivoDir, Lo.sementeDir)
      conferir('secao homolog apagada do arquivo vira string vazia, nao erro', mOmitido.situacionais['arquiteta:homolog'] === '')
      conferir(
        'as outras tres secoes situacionais da arquiteta continuam intactas',
        mOmitido.situacionais['arquiteta:paralela']?.includes('Regra paralela da arquiteta 1') &&
          mOmitido.situacionais['arquiteta:gate-recusa']?.includes('Regra gate-recusa 1') &&
          mOmitido.situacionais['arquiteta:consolidacao-pendencia']?.includes('Regra consolidacao-pendencia 1')
      )
      conferir('contrato base da arquiteta continua saindo inteiro sem a secao apagada', mOmitido.arquiteta.includes('Regra sempre da arquiteta 1'))
    } finally {
      Lo.limpar()
    }

    // ------------- 5. a prova que mais importa: nenhuma instrução desaparece
    const fixtureCompleta = montarFixture()
    // `analisar` com um Set vazio marca NADA como situacional — o que ele devolve em `instrucoes` por contrato é a
    // contagem do texto ORIGINAL, íntegro, antes de qualquer recorte. É o número contra o qual a soma (base entregue +
    // situacionais recortadas) tem que bater.
    const original = analisar(fixtureCompleta, new Set())
    const porTitulo = (titulo) => original.find((c) => c.titulo === titulo)
    const casos = [
      {
        titulo: 'Contrato da arquiteta',
        base: m.arquiteta,
        blocos: [m.situacionais['arquiteta:homolog'], m.situacionais['arquiteta:paralela'], m.situacionais['arquiteta:gate-recusa'], m.situacionais['arquiteta:consolidacao-pendencia']]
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
    L.limpar()
  }
}

// =============================================================================== B. FORMATO NOVO
{
  const L = lab('novo', { semente: montarFixtureNova() })
  try {
    const m = carregarContratos(L.vivoDir, L.sementeDir)

    conferir('novo: todas as secoes novas sao extraidas', m.nucleo.includes('Regra do nucleo 1') && m.po.includes('Regra sempre da PO 1') && m.arquiteta.includes('Regra intro da arquiteta 1') && m.techlead.includes('Regra sempre do techlead 1') && m.qa.includes('Regra sempre da QA 1') && m.executor.includes('Regra sempre do executor 1') && m.revisor.includes('Regra sempre do revisor 1'))
    conferir('novo: vivo completo, sem avisos', m.avisos.length === 0, JSON.stringify(m.avisos))
    conferir('novo: a arquiteta tem o Sem PO e os tres momentos', ['Sem PO', 'Momento: plano', 'Momento: triagem', 'Momento: fechamento'].every((t) => m.arquiteta.includes(`### ${t}`)))
    conferir('novo: o que e de um contrato nao aparece em outro', !m.po.includes('Regra intro da arquiteta') && !m.techlead.includes('Regra sempre da QA') && !m.qa.includes('Regra sempre do techlead') && !m.nucleo.includes('Regra sempre da PO') && !m.arquiteta.includes('Regra sempre do techlead'))

    // O contrato antigo `(v1 …)` fica no fim, fora da carga: nenhum contrato, situacional ou composição o carrega.
    const tudo = [m.nucleo, m.po, m.arquiteta, m.techlead, m.executor, m.qa, m.revisor, ...Object.values(m.situacionais)]
    conferir('novo: "## Contrato da arquiteta (v1 …)" NAO entra em nenhum contrato nem situacional', tudo.every((t) => !t.includes('SENTINELA-V1')), tudo.find((t) => t.includes('SENTINELA-V1')))
    conferir('novo: a situacional homolog e a da secao propria, nao a do v1', m.situacionais['arquiteta:homolog'].includes('Regra homolog 1') && !m.situacionais['arquiteta:homolog'].includes('SENTINELA-V1'))
    for (const papel of ['po', 'arquiteta', 'techlead', 'executor', 'qa', 'revisor']) {
      conferir(`novo: comporContrato('${papel}') nao tem o v1`, !comporContrato(m, papel).includes('SENTINELA-V1'))
    }

    // As situacionais: as de antes com as mesmas chaves, as novas com as chaves do G.29.
    conferir('novo: as chaves de antes continuam existindo', CHAVES_DE_ANTES.every((c) => c in m.situacionais), Object.keys(m.situacionais).join(', '))
    conferir('novo: as tres situacionais novas existem, cada uma com o seu bloco', m.situacionais['techlead:paralela']?.includes('Regra techlead-paralela 1') && m.situacionais['qa:sem-tela']?.includes('Regra qa-sem-tela 1') && m.situacionais['arquiteta:triagem']?.includes('Regra arquiteta-triagem 1'), JSON.stringify(m.situacionais))
    conferir('novo: as situacionais da arquiteta nao ficam no contrato base', !m.arquiteta.includes('Regra homolog 1') && !m.arquiteta.includes('Regra arquiteta-triagem 1'))
    conferir('novo: executor:paralela e revisor:git-cego saem dos contratos deles', m.situacionais['executor:paralela']?.includes('Regra executor-paralela 1') && m.situacionais['revisor:git-cego']?.includes('Regra revisor-git-cego 1') && !m.executor.includes('Regra executor-paralela 1') && !m.revisor.includes('Regra revisor-git-cego 1'))
    const chaves = Object.keys(m.situacionais)
    for (const chave of chaves) {
      for (const outra of chaves) {
        if (chave === outra || !m.situacionais[chave]) continue
        conferir(`novo: situacionais['${chave}'] nao vaza para ['${outra}']`, !m.situacionais[outra]?.includes(m.situacionais[chave]))
      }
    }

    // O especialista e a regra de idioma: SÓ o executor.
    conferir('novo: o especialista vai SO para o executor', m.executor.includes('SENTINELA-ESPECIALISTA') && [m.nucleo, m.po, m.arquiteta, m.techlead, m.qa, m.revisor].every((c) => !c.includes('SENTINELA-ESPECIALISTA')))
    conferir('novo: a regra de idioma fecha o executor e nao fecha mais os outros', m.executor.trimEnd().endsWith(IDIOMA) && [m.po, m.arquiteta, m.techlead, m.qa, m.revisor].every((c) => !c.includes(IDIOMA)))

    // comporContrato: núcleo + contrato do papel; o especialista só no executor.
    for (const papel of ['po', 'arquiteta', 'techlead', 'executor', 'qa', 'revisor']) {
      const c = comporContrato(m, papel)
      conferir(`comporContrato('${papel}') comeca pelo nucleo e traz o contrato do papel`, c.startsWith(m.nucleo) && c.includes(m[papel]) && c === `${m.nucleo}\n\n${m[papel]}`, c.slice(0, 200))
      conferir(`comporContrato('${papel}') ${papel === 'executor' ? 'traz' : 'nao traz'} o especialista`, c.includes('SENTINELA-ESPECIALISTA') === (papel === 'executor'))
    }

    // O momento recorta o contrato da arquiteta: cada sessão recebe só o seu.
    const plano = comporContrato(m, 'arquiteta', 'plano')
    const triagem = comporContrato(m, 'arquiteta', 'triagem')
    const fechamento = comporContrato(m, 'arquiteta', 'fechamento')
    conferir('momento plano: tem o plano e o Sem PO, nao tem triagem nem fechamento', plano.includes('Regra do momento plano 1') && plano.includes('Regra sem-PO da arquiteta 1') && !plano.includes('Regra do momento triagem 1') && !plano.includes('Regra do momento fechamento 1'), plano)
    conferir('momento triagem: so a triagem (sem o Sem PO)', triagem.includes('Regra do momento triagem 1') && !triagem.includes('Regra do momento plano 1') && !triagem.includes('Regra sem-PO da arquiteta 1') && !triagem.includes('Regra do momento fechamento 1'), triagem)
    conferir('momento fechamento: so o fechamento', fechamento.includes('Regra do momento fechamento 1') && !fechamento.includes('Regra do momento plano 1') && !fechamento.includes('Regra do momento triagem 1'), fechamento)
    conferir('os tres momentos levam o nucleo e a introducao da arquiteta', [plano, triagem, fechamento].every((c) => c.startsWith(m.nucleo) && c.includes('Regra intro da arquiteta 1')))
    conferir('momento desconhecido devolve o contrato inteiro', comporContrato(m, 'arquiteta', 'qualquer-coisa') === comporContrato(m, 'arquiteta'))
    conferir('momento em papel que nao tem momentos e ignorado', comporContrato(m, 'techlead', 'plano') === comporContrato(m, 'techlead'))

    // medirContratos: o tamanho de cada contrato com teto, e o teste FALHA acima dele.
    const medida = medirContratos(m)
    conferir('medirContratos devolve os cinco contratos com teto', JSON.stringify(Object.keys(medida)) === JSON.stringify(['nucleo', 'po', 'arquiteta', 'techlead', 'qa']) && medida.po.caracteres === m.po.length && medida.po.teto === TETOS.po && medida.po.dentro === true, JSON.stringify(medida))
    conferir('TETOS: 5.000 no nucleo e 8.000 nos contratos', TETOS.nucleo === 5000 && TETOS.po === 8000 && TETOS.arquiteta === 8000 && TETOS.techlead === 8000 && TETOS.qa === 8000)
    const estourado = medirContratos({ ...m, qa: 'x'.repeat(TETOS.qa + 1), nucleo: 'x'.repeat(TETOS.nucleo) })
    conferir('medirContratos acusa o contrato que passa do teto (e aceita o que bate no teto)', estourado.qa.dentro === false && estourado.nucleo.dentro === true && estourado.qa.caracteres === TETOS.qa + 1, JSON.stringify(estourado))
  } finally {
    L.limpar()
  }
}

// =============================================================================== C. FALLBACK PARA A SEMENTE
{
  // C1. Vivo no formato antigo (a VPS até a implantação) + semente nova.
  const semente = montarFixtureNova()
  const vivoAntigo = `${montarFixture().replace('Regra sempre da arquiteta 1', 'Regra sempre da arquiteta 1 (VIVO ANTIGO)')}`
  const L = lab('fallback', { semente, vivo: vivoAntigo })
  try {
    const m = carregarContratos(L.vivoDir, L.sementeDir)
    conferir('fallback: o nucleo, a PO, o techlead e a QA vem da semente', m.nucleo.includes('Regra do nucleo 1') && m.po.includes('Regra sempre da PO 1') && m.techlead.includes('Regra sempre do techlead 1') && m.qa.includes('Regra sempre da QA 1'), JSON.stringify(m).slice(0, 300))
    conferir('fallback: cada secao que veio da semente tem o seu aviso', ['Núcleo', 'Contrato da PO', 'Contrato do techlead', 'Contrato da QA'].every((t) => m.avisos.some((a) => a.includes(`"## ${t}"`) && a.includes('semente'))), JSON.stringify(m.avisos))
    conferir('fallback: o contrato da arquiteta do vivo (antigo) segue valendo como esta, com aviso', m.arquiteta.includes('VIVO ANTIGO') && !m.arquiteta.includes('Regra do momento plano 1') && m.avisos.some((a) => a.includes('formato antigo')), JSON.stringify(m.avisos))
    conferir('fallback: as quatro situacionais de antes saem do contrato antigo do vivo', m.situacionais['arquiteta:homolog']?.includes('Regra homolog 1') && !m.arquiteta.includes('Regra homolog 1'))
    conferir('fallback: as situacionais novas vem da semente, com aviso', CHAVES_NOVAS.every((c) => m.situacionais[c]) && m.avisos.some((a) => a.includes('situacionais') && CHAVES_NOVAS.every((c) => a.includes(c))), JSON.stringify(m.avisos))
    conferir('fallback: nada do v1 da semente entra', [m.nucleo, m.po, m.techlead, m.qa, ...Object.values(m.situacionais)].every((t) => !t.includes('SENTINELA-V1')))
    conferir('fallback: comporContrato com o nucleo da semente funciona para todo papel', ['po', 'arquiteta', 'techlead', 'executor', 'qa', 'revisor'].every((p) => comporContrato(m, p).startsWith('## Núcleo') === false && comporContrato(m, p).startsWith(m.nucleo)))
  } finally {
    L.limpar()
  }

  // C2. Vivo no formato novo, mas sem as três situacionais novas (o Jean aplicou a metodologia sem elas).
  const L2 = lab('fallback-situacionais', { semente: montarFixtureNova(), vivo: montarFixtureNova({ semBlocosNovos: true }) })
  try {
    const m = carregarContratos(L2.vivoDir, L2.sementeDir)
    conferir('fallback situacionais: o vivo completo nos contratos nao gera aviso de contrato', !m.avisos.some((a) => a.includes('"## ')), JSON.stringify(m.avisos))
    conferir('fallback situacionais: as tres novas vem da semente, com um aviso que as nomeia', CHAVES_NOVAS.every((c) => m.situacionais[c]) && m.avisos.length === 1 && CHAVES_NOVAS.every((c) => m.avisos[0].includes(c)), JSON.stringify(m.avisos))
  } finally {
    L2.limpar()
  }

  // C3. Vivo sem o núcleo e semente sem o núcleo: sai vazio, avisa, não lança.
  const L3 = lab('fallback-sem-nada', { semente: montarFixtureNova({ semNucleo: true }), vivo: montarFixtureNova({ semNucleo: true }) })
  try {
    const m = carregarContratos(L3.vivoDir, L3.sementeDir)
    conferir('fallback sem nucleo em lugar nenhum: sai vazio e avisa, sem lancar', m.nucleo === '' && m.avisos.some((a) => a.includes('Núcleo') && a.includes('nem na semente')), JSON.stringify(m.avisos))
    conferir('fallback sem nucleo: comporContrato devolve so o contrato', comporContrato(m, 'qa') === m.qa)
  } finally {
    L3.limpar()
  }

  // C4. Nenhum dos dois arquivos existe: não lança, tudo vazio.
  const L4 = lab('fallback-nada', { especialista: false })
  try {
    const m = carregarContratos(L4.vivoDir, L4.sementeDir)
    conferir('sem vivo nem semente: nao lanca e os contratos saem vazios', m.nucleo === '' && m.arquiteta === '' && m.po === '' && m.avisos.length > 0)
  } finally {
    L4.limpar()
  }
}

// =============================================================================== D. O ARQUIVO REAL
{
  const semente = readFileSync(resolve('ponte/metodologia.md'), 'utf8').replace(/\r\n/g, '\n')
  const raiz = mkdtempSync(join(tmpdir(), 'metodologia-real-'))
  const vivoVazio = join(raiz, 'vivo')
  mkdirSync(vivoVazio, { recursive: true })
  try {
    // vivo vazio: semeia a partir da semente do repositório, como numa instalação nova.
    const m = carregarContratos(vivoVazio, resolve('ponte'))
    conferir('real: o arquivo carrega sem nenhum aviso', m.avisos.length === 0, JSON.stringify(m.avisos))

    for (const campo of ['nucleo', 'po', 'arquiteta', 'techlead', 'executor', 'qa', 'revisor']) {
      conferir(`real: "${campo}" nao e vazio`, typeof m[campo] === 'string' && m[campo].length > 200, String(m[campo]?.length))
    }

    // Os TETOS: o teste FALHA se um contrato passar do teto.
    const medida = medirContratos(m)
    for (const [papel, x] of Object.entries(medida)) {
      conferir(`real: contrato "${papel}" cabe no teto (${x.caracteres} de ${x.teto} caracteres)`, x.dentro, `${x.caracteres} > ${x.teto}`)
    }
    console.log(`        (tamanhos: ${Object.entries(medida).map(([p, x]) => `${p} ${x.caracteres}/${x.teto}`).join(' · ')})`)

    // A estrutura que o resto do G.29 (1c e 1d) vai ler.
    conferir('real: a arquiteta tem o Sem PO e os tres momentos', ['Sem PO', 'Momento: plano', 'Momento: triagem', 'Momento: fechamento'].every((t) => m.arquiteta.includes(`### ${t}`)))
    conferir('real: cada momento da arquiteta compoe sozinho, mais curto que o contrato inteiro', ['plano', 'triagem', 'fechamento'].every((mo) => comporContrato(m, 'arquiteta', mo).length < comporContrato(m, 'arquiteta').length))
    conferir('real: o executor tem os dois paragrafos do A5 (continuar ate o fim; verificacao real antes de dizer pronto)', m.executor.includes('**Continue até o fim do que foi pedido.**') && m.executor.includes('**Rode uma verificação real antes de dizer pronto.**'))
    conferir('real: o executor mantem as regras de hoje (fatos, contrato mudado, sem suite inteira)', m.executor.includes('relate FATOS, não conclusões') && m.executor.includes('procure quem a usa (grep) e rode também os testes desses usuários; relate') && m.executor.includes('nunca a suíte inteira'))
    // G.29 melhorias por agente, bloco 1b (decisões 8 e 9 do Jean, 27/10 à noite): o que o contrato promete é o que as ferramentas medem.
    conferir('real: o techlead corrige o que e pequeno (origem techlead, 400 caracteres, 3 por atividade) e a correcao propria vem antes da triagem; documentacao nao e dele', m.techlead.includes('é pequeno e está no contexto da atividade é seu') && m.techlead.includes('`origem: techlead`') && m.techlead.includes('400 caracteres') && m.techlead.includes('no máximo 3 por atividade') && m.techlead.includes('antes da triagem, a fase de correção própria') && m.techlead.includes('Documentação não é sua nem do dev') && !m.techlead.includes('Você não acrescenta fase'))
    // FLUXO-V3 (30/10): a .IA é do documentador de fundo (depois do merge, via `para_documentar`); a base da verdade continua por `documentar`.
    conferir('real: a .IA e do documentador de fundo (para_documentar), a base da verdade por `documentar`, e o plano nao tem fase de documentacao', m.arquiteta.includes('Documentação não é fase: a `.IA` é do documentador de fundo') && m.arquiteta.includes('`para_documentar` de `concluir_atividade`') && m.arquiteta.includes('A base da verdade (ADR nova, regra em `docs/produto/`) é sua, por `documentar`') && !m.arquiteta.includes('Uma fase `documentacao: true` grava') && m.arquiteta.includes('só comentário em código: fase `so_comentario`'))
    // G.29 melhorias por agente, itens 11, 12, 13, 19 e 22 (docs/G29-MELHORIAS-POR-AGENTE.md §7): o que o contrato promete é o que as ferramentas medem.
    conferir('real: a arquiteta corta por entrega, nao por camada (uma fase e o que um teste prova; os limites por porte) e o contrato nao diz mais "quatro camadas sao quatro"',
      // FLUXO-V3 §3 (30/10): fase por entrega testável por repositório; o teto por porte é recusa (2/3/5 fases de código).
      m.arquiteta.includes('**Fase por entrega testável, por repositório.**') && m.arquiteta.includes('UMA fase da Api (o teste de feature cobre as três)') && m.arquiteta.includes('A ferramenta recusa acima de 2 fases de código (pequeno), 3 (médio) e 5 (grande)') && m.arquiteta.includes('os pontos de prova da QA entram na fase da tela') && m.arquiteta.includes('O build do repositório é um passo do plano de publicação, não uma fase') && !m.arquiteta.includes('quatro camadas são quatro') && !m.arquiteta.includes('uma linha é uma fase;'))
    conferir('real: a arquiteta cita os arquivos (e arquivo:linha) para os grupos paralelos e os trechos, e o comoProvar e obrigatorio para tela ou API',
      m.arquiteta.includes('`comoProvar` (obrigatório se atende critério de tela ou API') && m.arquiteta.includes('`arquivo:linha`') && m.arquiteta.includes('os grupos que rodam juntos') && m.arquiteta.includes('a dependência só de ordem'))
    // PENDENCIAS-V2 item 13 (28/10): UM review final; a correção é conferida pela própria Arquiteta (conferir_correcao), sem 2º revisor.
    conferir('real: o fechamento tem UM review final e uma rodada de correcao conferida pela arquiteta (conferir_correcao), sem 2o revisor',
      // FLUXO-V3 (30/10): o review final mora no momento `revisao` (antes da publicação); o fechamento confere a correção.
      m.arquiteta.includes('### Momento: revisao') && m.arquiteta.includes('**1. Review final, um só**') && m.arquiteta.includes('quem confere é você, com `conferir_correcao`') && m.arquiteta.includes('Não há segundo review nem 2º revisor') && m.arquiteta.includes('roda só as áreas do mapa de testes') && m.arquiteta.includes('`liberar_publicacao`') && !m.arquiteta.includes('o 2º review final só roda') && !m.arquiteta.includes('se o segundo review ainda achar `bloqueia`, pergunte ao Jean'))
    conferir('real: o techlead usa os grupos de estado_da_atividade com executar_fases e sabe que o harness le os trechos citados',
      m.techlead.includes('`estado_da_atividade` os mostra') && m.techlead.includes('você roda cada grupo numa chamada') && m.techlead.includes('Os trechos que o plano cita (`arquivo:linha`) o harness já lê e anexa'))
    conferir('real: a regua de modelo do contrato v1 diz haiku ate 400 caracteres e um arquivo, mesmo com teste (quem roda o teste e o harness)',
      semente.includes('haiku quando a instrução tem até 400 caracteres e cita um único arquivo, MESMO que a fase tenha teste a rodar'))
    // G.29 melhorias por agente, blocos 4 e 5 (itens 14 a 17 e 20): o que o contrato da PO e o da QA prometem é o que as ferramentas medem.
    conferir('real: a PO descobre pela experiencia (README, docs, textos de tela, ver_tela e chamar_api de leitura), codigo nao e dela, e o que so o codigo responde vai para as Perguntas para a Arquiteta',
      m.po.includes('**O discovery é da experiência:**') && m.po.includes('`ver_tela` e `chamar_api` de leitura; código não é seu') && m.po.includes('seção "Perguntas para a Arquiteta" da SPEC') && !m.po.includes('O discovery é do `observar_projeto`'))
    conferir('real: a decisao da PO e de produto (nunca estrutura), os criterios falam a lingua do usuario e a Experiencia e exigida com criterio de tela ou API',
      m.po.includes('**Sua decisão é de produto:**') && m.po.includes('`aprovar_spec` recusa a decisão que cita estrutura') && m.po.includes('`C1: quando o usuário faz X, ele vê Y`') && m.po.includes('não para o critério; `aprovar_spec` avisa') && m.po.includes('`## Experiência` (`aprovar_spec` exige') && m.po.includes('um cenário por critério de tela ou API'))
    conferir('real: a QA lista ver_tela e dados_de_teste, le a ficha em estado_da_atividade, nao cria dado em producao, e a situacional qa:sem-tela repete isso',
      m.qa.includes('- `ver_tela`:') && m.qa.includes('- `dados_de_teste`:') && m.qa.includes('"Ficha de QA"') && m.qa.includes('em produção, nunca, nem criar dado') && m.qa.includes('`podeCriarDados`') && (m.situacionais['qa:sem-tela'] ?? '').includes('`dados_de_teste criar`') && (m.situacionais['qa:sem-tela'] ?? '').includes('`ver_tela`'))
    conferir('real: o revisor manda nao repetir o que a QA provou', m.revisor.includes('`qa.json`') && m.revisor.includes('não repita o que a QA já provou'))
    conferir('real: o revisor mantem o veredito por nivel e a secao do git cego (como situacional)', m.revisor.includes('`[bloqueia]`') && (m.situacionais['revisor:git-cego'] ?? '').includes('Diga que estava cego'))
    conferir('real: o nucleo traz a regra de idioma e o executor tambem a leva no fim', m.nucleo.includes('Português do Brasil') && m.executor.trimEnd().endsWith(IDIOMA))
    conferir('real: o especialista so no executor', m.executor.includes('O que o Claude Code sabe fazer') && [m.nucleo, m.po, m.arquiteta, m.techlead, m.qa, m.revisor].every((c) => !c.includes('O que o Claude Code sabe fazer')))
    for (const papel of ['po', 'arquiteta', 'techlead', 'executor', 'qa', 'revisor']) {
      conferir(`real: comporContrato('${papel}') = nucleo + contrato`, comporContrato(m, papel) === `${m.nucleo}\n\n${m[papel]}`)
      conferir(`real: comporContrato('${papel}') ${papel === 'executor' ? 'traz' : 'nao traz'} o especialista`, comporContrato(m, papel).includes('O que o Claude Code sabe fazer') === (papel === 'executor'))
    }

    // O contrato antigo: existe no fim do arquivo (para comparar) e nao entra em nenhuma carga.
    const posV1 = semente.indexOf('## Contrato da arquiteta (v1')
    conferir('real: o contrato v1 esta no FIM do arquivo, depois de todas as secoes novas', posV1 > semente.indexOf('## Seções situacionais') && posV1 > semente.indexOf('## Contrato do revisor'))
    conferir('real: nenhuma outra secao de nivel 2 vem depois do v1', !/\n## /.test(semente.slice(posV1 + 5)))
    const v1 = semente.slice(posV1)
    conferir('real: o v1 e o contrato inteiro de antes (tem a sua marca e os itens 0 a 9)', v1.includes('**Comece SEMPRE por `estado_da_atividade`.**') && v1.includes('9. **Esforço proporcional, e o custo é dele.**') && v1.includes('### Onde a atividade mora'))
    const tudo = [m.nucleo, m.po, m.arquiteta, m.techlead, m.executor, m.qa, m.revisor, ...Object.values(m.situacionais)]
    conferir('real: o v1 NAO entra em nenhum contrato nem situacional (marca do v1 e a "Onde a atividade mora" dele)', tudo.every((t) => !t.includes('**Comece SEMPRE por `estado_da_atividade`.**') && !t.includes('### Onde a atividade mora')))
    const cabecalho = semente.slice(0, semente.indexOf('## Núcleo'))
    conferir('real: o cabecalho do arquivo diz que ha um contrato por papel', /contrato por papel/.test(cabecalho) && cabecalho.includes('ESTA CÓPIA É A SEMENTE'))

    // Situacionais: as de antes com as mesmas chaves e título de sempre; as novas existem.
    conferir('real: as seis chaves de antes existem e nao estao vazias', CHAVES_DE_ANTES.every((c) => (m.situacionais[c] ?? '').length > 50), CHAVES_DE_ANTES.map((c) => `${c}:${(m.situacionais[c] ?? '').length}`).join(' '))
    conferir('real: cada situacional de antes comeca pelo mesmo titulo de sempre', Object.entries(TITULOS_SITUACIONAIS_ARQUITETA).every(([c, t]) => m.situacionais[c].startsWith(`### ${t}`)) && m.situacionais['executor:paralela'].startsWith(`### ${TITULO_SITUACIONAL_EXECUTOR}`) && m.situacionais['revisor:git-cego'].startsWith(`### ${TITULO_SITUACIONAL_REVISOR}`))
    conferir('real: as tres situacionais novas existem (techlead:paralela, qa:sem-tela, arquiteta:triagem)', CHAVES_NOVAS.every((c) => (m.situacionais[c] ?? '').length > 50), CHAVES_NOVAS.map((c) => `${c}:${(m.situacionais[c] ?? '').length}`).join(' '))
    conferir('real: os titulos das tres novas sao os do G.29', Object.entries(TITULOS_SITUACIONAIS_NOVOS).every(([c, t]) => m.situacionais[c].startsWith(`### ${t}`)))
    conferir('real: as situacionais nao ficam em nenhum contrato base', Object.values(m.situacionais).every((b) => ![m.nucleo, m.po, m.arquiteta, m.techlead, m.executor, m.qa, m.revisor].some((c) => c.includes(b))))

    // A prova que mais importa, no arquivo real: nenhuma instrução se perde no recorte.
    const original = analisar(semente, new Set())
    const porTitulo = (titulo) => original.find((c) => c.titulo === titulo)
    const confere = (titulo, base, blocos) => {
      const c = porTitulo(titulo)
      conferir(`real: "${titulo}" existe`, !!c)
      if (!c) return
      const soma = contar(base) + blocos.reduce((a, b) => a + contar(b), 0)
      conferir(`real: "${titulo}": original (${c.instrucoes}) == base entregue + situacionais (${soma})`, c.instrucoes === soma)
    }
    confere('Contrato do executor', m.executor.split('\n\n---\n\n# O que o Claude Code sabe fazer')[0], [m.situacionais['executor:paralela']])
    confere('Contrato do revisor', m.revisor, [m.situacionais['revisor:git-cego']])
    confere('Contrato da arquiteta', m.arquiteta, [])
    confere('Contrato da PO', m.po, [])
    confere('Contrato do techlead', m.techlead, [])
    confere('Contrato da QA', m.qa, [])
    confere('Núcleo', m.nucleo, [])
    confere('Seções situacionais', '', Object.values(m.situacionais).filter((b, i) => !['executor:paralela', 'revisor:git-cego'].includes(Object.keys(m.situacionais)[i])))
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
}

console.log(`${total - falhou}/${total} casos passaram`)
if (falhou) process.exit(1)
