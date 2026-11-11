#!/usr/bin/env node
/**
 * TESTE SECO de `src/main/leitura.ts` (G.20 §3, docs/G20-AJUSTES-DE-INTERFACE.md
 * §3 — "ouvir": o alto-falante de uma fala dela lê a mensagem em voz alta).
 *
 * Seco: `markdownParaFala` é função pura (sem `fs`/`electron`/sidecar por
 * perto) — bundlamos com esbuild e testamos direto, mesmo molde de
 * `testar-costura.mjs`.
 *
 * Rode com `npm run test:leitura`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'leitura-'))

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

const { markdownParaFala, dividirLongas } = await import(
  pathToFileURL(bundlar('src/main/leitura.ts', 'leitura')).href
)
const { DivisorDeSentencas } = await import(
  pathToFileURL(bundlar('src/main/sentencas.ts', 'sentencas')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}
function igual(recebido, esperado, descricao) {
  ok(recebido === esperado, `${descricao} — recebido: ${JSON.stringify(recebido)}`)
}

console.log('\n1. nunca lança — entradas degeneradas')
{
  igual(markdownParaFala(''), '', 'string vazia → vazia')
  igual(markdownParaFala(null), '', 'null → vazia, sem lançar')
  igual(markdownParaFala(undefined), '', 'undefined → vazia, sem lançar')
  igual(markdownParaFala(123), '', 'número → vazia, sem lançar')
  igual(markdownParaFala('   '), '', 'só espaço → vazia')
}

console.log('\n2. cabeçalhos')
{
  igual(markdownParaFala('# Título'), 'Título', '# vira texto puro')
  igual(markdownParaFala('## Sub\ntexto'), 'Sub\ntexto', '## também, resto intacto')
  igual(markdownParaFala('###### fundo do poço'), 'fundo do poço', 'até 6 níveis')
}

console.log('\n3. ênfase — *, _, ~~')
{
  igual(markdownParaFala('**negrito**'), 'negrito', 'negrito com **')
  igual(markdownParaFala('__negrito__'), 'negrito', 'negrito com __')
  igual(markdownParaFala('*itálico*'), 'itálico', 'itálico com *')
  igual(markdownParaFala('_itálico_'), 'itálico', 'itálico com _')
  igual(markdownParaFala('~~riscado~~'), 'riscado', 'riscado com ~~')
  igual(
    markdownParaFala('**negrito** e *itálico* e ~~riscado~~'),
    'negrito e itálico e riscado',
    'os três juntos numa frase'
  )
  igual(
    markdownParaFala('a variavel_com_underscore não muda'),
    'a variavel_com_underscore não muda',
    'underscore dentro de palavra não é ênfase'
  )
}

console.log('\n4. crase inline — mantém o conteúdo')
{
  igual(
    markdownParaFala('use `git status` para ver'),
    'use git status para ver',
    'crase some, conteúdo fica'
  )
}

console.log('\n5. cercas de código — o bloco inteiro vira uma frase, nunca lido')
{
  igual(
    markdownParaFala('antes\n```js\nconsole.log(1)\n```\ndepois'),
    'antes\n\nTrecho de código.\n\ndepois',
    'bloco fechado vira "Trecho de código."'
  )
  igual(
    markdownParaFala('texto\n```python\nsem fechar'),
    'texto\n\nTrecho de código.',
    'bloco NUNCA fechado (até o fim do texto) também vira a frase'
  )
}

console.log('\n6. links e imagens')
{
  igual(markdownParaFala('[Google](https://google.com)'), 'Google', 'link vira só o texto')
  igual(
    markdownParaFala('veja ![gráfico](img.png) aqui'),
    'veja gráfico aqui',
    'imagem com alt vira o alt'
  )
  igual(
    markdownParaFala('veja ![](img.png) aqui'),
    'veja aqui',
    'imagem sem alt não deixa nada (espaço duplo limpo)'
  )
}

console.log('\n7. listas — uma frase por item, ponto final só quando falta pontuação')
{
  igual(
    markdownParaFala('- primeiro\n- segundo!\n- terceiro'),
    'primeiro.\nsegundo!\nterceiro.',
    'lista com -: ponto adicionado só quando não tem pontuação'
  )
  igual(markdownParaFala('* um item'), 'um item.', 'lista com *')
  igual(markdownParaFala('+ outro item'), 'outro item.', 'lista com +')
  igual(markdownParaFala('1. um\n2. dois'), 'um.\ndois.', 'lista numerada com ponto')
  igual(markdownParaFala('1) um\n2) dois'), 'um.\ndois.', 'lista numerada com parêntese')
}

console.log('\n8. tabelas — vira valores separados por vírgula, separador some')
{
  igual(
    markdownParaFala('| Nome | Idade |\n| --- | --- |\n| Ana | 30 |'),
    'Nome, Idade\nAna, 30',
    'cabeçalho e dados viram linhas "a, b" — linha separadora some'
  )
  igual(markdownParaFala('a | b | c'), 'a, b, c', 'tabela sem pipes nas pontas')
}

console.log('\n9. blockquote')
{
  igual(markdownParaFala('> uma citação'), 'uma citação', '> some, texto fica')
  igual(markdownParaFala('> > aninhado'), 'aninhado', '>> aninhado some inteiro')
}

console.log('\n10. HTML solto removido')
{
  igual(
    markdownParaFala('texto <b>forte</b> aqui'),
    'texto forte aqui',
    'tags somem, conteúdo fica'
  )
  igual(markdownParaFala('quebra<br/>linha'), 'quebralinha', 'tag solta sem par também some')
}

console.log('\n11. linhas em branco múltiplas → uma')
{
  igual(markdownParaFala('a\n\n\n\nb'), 'a\n\nb', 'quatro quebras viram duas (uma linha em branco)')
  igual(markdownParaFala('a\n\nb'), 'a\n\nb', 'já era uma: sem mudança')
}

console.log('\n12. combinação — uma mensagem real, com vários elementos juntos')
{
  const md = [
    '# Resumo',
    '',
    'O que fizemos:',
    '- ajustei o **código**',
    '- rodei os `testes`',
    '',
    '```ts',
    'const x = 1',
    '```',
    '',
    'Fonte: [aqui](https://exemplo.com)'
  ].join('\n')
  const esperado = [
    'Resumo',
    '',
    'O que fizemos:',
    'ajustei o código.',
    'rodei os testes.',
    '',
    'Trecho de código.',
    '',
    'Fonte: aqui'
  ].join('\n')
  igual(markdownParaFala(md), esperado, 'cabeçalho + lista + crase + código + link, tudo junto')
}

console.log('\n13. G.20 §5.3 — markdownParaFala remove a régua horizontal (--- / *** / ___)')
{
  igual(markdownParaFala('antes\n\n---\n\ndepois'), 'antes\n\ndepois', '--- sozinha na linha (com linha em branco em volta) some, a linha em branco fica')
  igual(markdownParaFala('a\n***\nb'), 'a\nb', '*** também some (sem linha em branco em volta, a e b colam direto)')
  igual(markdownParaFala('a\n___\nb'), 'a\nb', '___ também some')
  igual(markdownParaFala('a\n  ---  \nb'), 'a\nb', '--- com espaços em volta também some')
  igual(
    markdownParaFala('a\n----\nb'),
    'a\n----\nb',
    'quatro traços NÃO é a régua (mesmo padrão de 3 de SEPARADOR_DETALHES em sentencas.ts)'
  )
}

console.log('\n14. DivisorDeSentencas — opção separadorDeDetalhes (G.20 §5.3)')
{
  // Padrão (true, sem passar nada): comportamento de sempre, preservado —
  // uma linha --- cala o resto do turno. É o texto CRU que `falar()` recebe
  // de verdade em streaming, nunca passado por markdownParaFala.
  const divisorPadrao = new DivisorDeSentencas()
  const fechadasPadrao = divisorPadrao.adicionar('Frase um. Frase dois.\n---\nFrase três nunca sai.')
  const restoPadrao = divisorPadrao.finalizar()
  ok(
    fechadasPadrao.some((s) => s.includes('Frase um')) && fechadasPadrao.some((s) => s.includes('Frase dois')),
    'divisor padrão fala o que vem antes do ---'
  )
  ok(
    !fechadasPadrao.some((s) => s.includes('nunca sai')) && restoPadrao === null,
    'divisor padrão cala depois do --- (comportamento antigo preservado)'
  )

  // { separadorDeDetalhes: false }: usado pela leitura — o --- não cala nada.
  const divisorLeitura = new DivisorDeSentencas({ separadorDeDetalhes: false })
  const fechadasLeitura = divisorLeitura.adicionar('Frase um. Frase dois.\n---\nFrase três sai também.')
  const restoLeitura = divisorLeitura.finalizar()
  const todasLeitura = [...fechadasLeitura, ...(restoLeitura ? [restoLeitura] : [])].join(' ')
  ok(todasLeitura.includes('sai também'), 'com separadorDeDetalhes:false, o texto depois do --- não é calado')
}

console.log('\n15. dividirLongas — corta sentença longa sem quebrar palavra (G.20 §5.3)')
{
  igual(dividirLongas([]).length, 0, 'lista vazia → lista vazia')
  igual(JSON.stringify(dividirLongas(['curta.'])), JSON.stringify(['curta.']), 'sentença curta passa intacta')
  igual(JSON.stringify(dividirLongas(['', 'ok.'])), JSON.stringify(['ok.']), 'pedaço vazio na entrada não vira pedaço vazio na saída')

  // ~900 chars, só espaços separando palavras — sem vírgula, ponto e vírgula
  // ou dois-pontos: o corte tem que cair em espaço, nunca no meio de uma palavra.
  let semPontuacao = ''
  let i = 0
  while (semPontuacao.length < 900) {
    semPontuacao += (semPontuacao ? ' ' : '') + 'palavra' + (i % 10)
    i++
  }
  const pedacosSemPontuacao = dividirLongas([semPontuacao], 350)
  ok(pedacosSemPontuacao.length > 1, 'sentença de 900 chars sem pontuação foi cortada em mais de um pedaço')
  ok(
    pedacosSemPontuacao.every((p) => p.length <= 350),
    `nenhum pedaço > 350: ${JSON.stringify(pedacosSemPontuacao.map((p) => p.length))}`
  )
  ok(pedacosSemPontuacao.every((p) => p.trim().length > 0), 'nenhum pedaço vazio')
  ok(
    pedacosSemPontuacao.every((p) => !/^\s|\s$/.test(p)),
    'nenhum pedaço com espaço sobrando nas pontas'
  )
  ok(
    pedacosSemPontuacao.join(' ') === semPontuacao,
    'juntando os pedaços de volta (com um espaço) recupera o texto original — nenhuma palavra foi cortada ao meio'
  )

  // ~900 chars com vírgulas fartas: o corte tem que preferir a vírgula ao espaço.
  let comVirgulas = ''
  let j = 0
  while (comVirgulas.length < 900) {
    comVirgulas += (comVirgulas ? ', ' : '') + 'item numero ' + j
    j++
  }
  const pedacosComVirgulas = dividirLongas([comVirgulas], 350)
  ok(pedacosComVirgulas.length > 1, 'sentença de 900 chars com vírgulas foi cortada em mais de um pedaço')
  ok(pedacosComVirgulas.every((p) => p.length <= 350), 'nenhum pedaço > 350 (com vírgulas)')
  ok(pedacosComVirgulas.every((p) => p.trim().length > 0), 'nenhum pedaço vazio (com vírgulas)')
  ok(
    pedacosComVirgulas.slice(0, -1).every((p) => p.endsWith(',')),
    'pedaços (menos o último) cortam logo depois de uma vírgula — preferência por vírgula sobre espaço'
  )
}

console.log('\n16. G.20 §5.3 — fixture realista: a leitura lê tudo, mesmo depois do ---')
{
  // MESMO formato do texto real que falhou (~/Mikoshi/logs/2026-09-10.jsonl,
  // ver docs/G20-AJUSTES-DE-INTERFACE.md §5.3): um parágrafo de 3 frases,
  // uma linha ---, e cinco seções em negrito com listas `- **Chave**: valor`
  // sem ponto final (4 a 10 itens cada).
  function gerarFixtureRealista() {
    const paragrafo = [
      'A Mikoshi terminou os ajustes de interface pedidos pelo Jean.',
      'Ela revisou o painel inteiro e testou cada fluxo com calma.',
      'Depois disso, o log ficou pronto para leitura.'
    ].join(' ')
    const secoes = [
      { titulo: 'Painel', chaves: ['Fio', 'Vitrine', 'Palco', 'Dock', 'Trilho', 'Pendências'] },
      { titulo: 'Voz', chaves: ['Divisor', 'Sentença', 'Turno', 'Sidecar', 'Eco', 'Guarda', 'Leitura'] },
      { titulo: 'VPS', chaves: ['SSH', 'Ponte', 'Backup', 'Deploy', 'Log', 'Sessão', 'Canal', 'Atividade'] },
      { titulo: 'Chat', chaves: ['Bloco', 'Balão', 'Hora', 'Ações', 'Copiar', 'Responder', 'Ouvir', 'Anexo', 'Citação'] },
      { titulo: 'Config', chaves: ['Atalho', 'Preferência', 'Persona', 'Esforço', 'Modelo', 'Discreto', 'Mudo', 'Idioma', 'Voz', 'Tema'] }
    ]
    const linhas = [paragrafo, '', '---', '']
    for (const secao of secoes) {
      linhas.push(`**${secao.titulo}:**`)
      for (const chave of secao.chaves) {
        linhas.push(`- **${chave}**: descrição breve sobre ${chave.toLowerCase()} e o que ela faz no fluxo`)
      }
      linhas.push('')
    }
    return linhas.join('\n')
  }

  const fixture = gerarFixtureRealista()
  ok(fixture.includes('\n---\n'), 'a fixture realmente tem uma régua --- depois do parágrafo (senão o teste não prova nada)')
  ok(fixture.length > 1500 && fixture.length < 3500, `fixture na ordem de grandeza pedida (~2000 chars), veio ${fixture.length}`)

  const textoFalado = markdownParaFala(fixture)
  ok(
    !/(?:^|\n)[ \t]*(?:---|\*\*\*|___)[ \t]*(?:\n|$)/.test(textoFalado),
    'o texto falado (markdownParaFala) não tem nenhuma linha de régua horizontal'
  )

  const divisorLeitura = new DivisorDeSentencas({ separadorDeDetalhes: false })
  const brutas = divisorLeitura.adicionar(textoFalado)
  const resto = divisorLeitura.finalizar()
  if (resto) brutas.push(resto)
  const sentencas = dividirLongas(brutas)

  ok(sentencas.length >= 30, `esperava >= 30 sentenças na leitura completa, veio ${sentencas.length}`)
  ok(
    sentencas.every((s) => s.length <= 350),
    `nenhuma sentença > 350 (maior: ${Math.max(...sentencas.map((s) => s.length))})`
  )
  ok(sentencas.every((s) => s.trim().length > 0), 'nenhuma sentença vazia')

  // O MESMO texto original (com o --- ainda dentro — o que `falar()` recebe
  // de verdade em streaming, nunca passado por markdownParaFala) no divisor
  // PADRÃO (true): continua calando depois do --- — comportamento antigo
  // da fala normal, preservado.
  const divisorNormal = new DivisorDeSentencas()
  const brutasNormal = divisorNormal.adicionar(fixture)
  const restoNormal = divisorNormal.finalizar()
  const totalNormal = brutasNormal.length + (restoNormal ? 1 : 0)
  ok(
    totalNormal < sentencas.length,
    `o divisor padrão cala bem antes do fim do turno: ${totalNormal} sentenças contra ${sentencas.length} na leitura completa`
  )
  ok(
    !brutasNormal.some((s) => s.includes('Config')) && !(restoNormal ?? '').includes('Config'),
    'o divisor padrão nunca chega na última seção (calou logo depois do parágrafo inicial)'
  )
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
