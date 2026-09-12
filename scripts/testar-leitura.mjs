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

const DIST_TESTE = join(process.cwd(), 'dist-teste')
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

const { markdownParaFala } = await import(
  pathToFileURL(bundlar('src/main/leitura.ts', 'leitura')).href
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

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
