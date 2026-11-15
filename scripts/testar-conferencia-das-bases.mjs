#!/usr/bin/env node
/**
 * TESTE SECO da CONFERÊNCIA DAS BASES (15/11/2026) — `ponte/conferencia-das-bases.mjs`. Só funções puras: sem git, sem modelo.
 * Cobre cada função, em especial a regra do teto (arquivo que já estava acima só pode diminuir).
 *
 * Rode com `node scripts/testar-conferencia-das-bases.mjs`.
 */
import { join } from 'path'
import { pathToFileURL } from 'url'

const url = (p) => pathToFileURL(join(process.cwd(), p)).href
const { TETOS, tipoDoArquivo, contarLinhas, problemaDeTeto, caminhosCitados, ponteirosNovosQuebrados, corpoDaAdrMudou, conferirMudancas } = await import(url('ponte/conferencia-das-bases.mjs'))

let falhou = 0
function verificar(nome, fn) {
  try {
    fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}
const linhas = (n) => Array.from({ length: n }, (_, i) => `linha ${i + 1}`).join('\n') + '\n'

verificar('TETOS tem os três números combinados', () => {
  assert(TETOS.armadilhas === 250 && TETOS.claude === 120 && TETOS.readmeDaIA === 40, JSON.stringify(TETOS))
})

verificar('tipoDoArquivo: os três tipos, com / ou \\, e null para o resto', () => {
  assert(tipoDoArquivo('docs/.IA/ARMADILHAS.md', 'docs/.IA') === 'armadilhas', 'armadilhas')
  assert(tipoDoArquivo('docs\\.IA\\ARMADILHAS.md', 'docs/.IA') === 'armadilhas', 'armadilhas com barra invertida')
  assert(tipoDoArquivo('CLAUDE.md', 'docs/.IA') === 'claude', 'claude')
  assert(tipoDoArquivo('docs/.IA/README.md', 'docs/.IA') === 'readmeDaIA', 'readme da .IA')
  assert(tipoDoArquivo('.IA/README.md', '.IA') === 'readmeDaIA', 'projeto antigo')
  assert(tipoDoArquivo('README.md', 'docs/.IA') === null && tipoDoArquivo('docs/.IA/MAPA.md', 'docs/.IA') === null && tipoDoArquivo('docs/CLAUDE.md', 'docs/.IA') === null, 'o resto é null')
})

verificar('contarLinhas: a quebra final não conta, vazio é zero, CRLF', () => {
  assert(contarLinhas('') === 0 && contarLinhas(undefined) === 0, 'vazio')
  assert(contarLinhas('a') === 1 && contarLinhas('a\n') === 1 && contarLinhas('a\nb') === 2 && contarLinhas('a\r\nb\r\n') === 2, 'contagem')
})

verificar('problemaDeTeto: dentro do teto passa, passou e antes cabia é problema, arquivo novo acima é problema', () => {
  const base = { caminho: 'docs/.IA/ARMADILHAS.md', prefixoIA: 'docs/.IA' }
  assert(problemaDeTeto({ ...base, linhasAntes: 100, linhasDepois: 250 }) === null, 'no teto exato passa')
  const p = problemaDeTeto({ ...base, linhasAntes: 200, linhasDepois: 251 })
  assert(p && p.includes('ARMADILHAS.md') && p.includes('251') && p.includes('250') && p.includes('Tire um item pelas regras de saída'), `frase: ${p}`)
  assert(problemaDeTeto({ ...base, linhasAntes: null, linhasDepois: 300 }) !== null, 'arquivo novo acima do teto')
  assert(problemaDeTeto({ caminho: 'docs/.IA/MAPA.md', prefixoIA: 'docs/.IA', linhasAntes: 1, linhasDepois: 9999 }) === null, 'outro arquivo não tem teto')
  assert(problemaDeTeto({ caminho: 'CLAUDE.md', prefixoIA: 'docs/.IA', linhasAntes: 100, linhasDepois: 121 }) !== null, 'CLAUDE.md 121')
  assert(problemaDeTeto({ caminho: 'docs/.IA/README.md', prefixoIA: 'docs/.IA', linhasAntes: 30, linhasDepois: 41 }) !== null, 'README 41')
})

verificar('problemaDeTeto: já estava acima do teto e diminuiu passa; ficou igual passa; cresceu é problema', () => {
  const base = { caminho: 'docs/.IA/ARMADILHAS.md', prefixoIA: 'docs/.IA' }
  assert(problemaDeTeto({ ...base, linhasAntes: 300, linhasDepois: 280 }) === null, 'diminuiu')
  assert(problemaDeTeto({ ...base, linhasAntes: 300, linhasDepois: 300 }) === null, 'igual')
  const p = problemaDeTeto({ ...base, linhasAntes: 300, linhasDepois: 310 })
  assert(p && p.includes('310') && p.includes('300') && p.includes('só pode diminuir'), `cresceu: ${p}`)
})

verificar('caminhosCitados: só crases com / e extensão de 2 a 5 letras, sem repetir', () => {
  const t = 'Veja `src/a.ts` e `docs/produto/x.md`, também `src/a.ts` de novo. Não: `npm run x`, `a.ts`, `src/pasta`, `https://x.com/a.html`, `src/muito.extensao`.'
  assert(caminhosCitados(t).join('|') === 'src/a.ts|docs/produto/x.md', caminhosCitados(t).join('|'))
  assert(caminhosCitados('').length === 0 && caminhosCitados(undefined).length === 0, 'vazio')
})

verificar('ponteirosNovosQuebrados: só os novos que não existem', () => {
  const existe = (c) => c === 'src/ok.ts'
  const r = ponteirosNovosQuebrados({ antes: 'velho `src/velho.ts`', depois: 'velho `src/velho.ts` novo `src/ok.ts` e `src/sumiu.ts`', existe })
  assert(r.join() === 'src/sumiu.ts', `quebrados: ${r.join()}`)
  assert(ponteirosNovosQuebrados({ antes: null, depois: '`src/ok.ts`', existe }).length === 0, 'arquivo novo com ponteiro bom')
  assert(ponteirosNovosQuebrados({ antes: null, depois: '`a/b.ts`', existe }).join() === 'a/b.ts', 'arquivo novo com ponteiro ruim')
})

verificar('corpoDaAdrMudou: só Status mudando não conta', () => {
  assert(corpoDaAdrMudou({ antes: '# ADR\n\nStatus: proposta\n\nTexto.\n', depois: '# ADR\n\nStatus: aceita\n\nTexto.\n' }) === false, 'status')
  assert(corpoDaAdrMudou({ antes: '# ADR\n\nStatus: aceita\n\nTexto.\n', depois: '# ADR\n\nStatus: aceita\n\nTexto novo.\n' }) === true, 'corpo')
})

verificar('conferirMudancas: teto, ADR e ponteiro juntos; apagado e arquivo livre passam', () => {
  const antes = { 'docs/.IA/ARMADILHAS.md': linhas(300), 'docs/.IA/decisoes/001.md': 'Status: aceita\n\nCorpo.\n', 'docs/.IA/MAPA.md': 'x\n' }
  const depois = {
    'docs/.IA/ARMADILHAS.md': linhas(310),
    'docs/.IA/decisoes/001.md': 'Status: aceita\n\nCorpo reescrito.\n',
    'docs/.IA/MAPA.md': 'veja `src/sumiu.ts`\n',
    'CLAUDE.md': linhas(130),
    'docs/.IA/novo.md': 'tudo bem\n',
    'docs/.IA/apagado.md': null
  }
  const r = conferirMudancas({
    raiz: '/x',
    prefixoIA: 'docs/.IA',
    mudados: Object.keys(depois),
    lerAntes: (c) => antes[c] ?? null,
    lerDepois: (c) => depois[c] ?? null,
    existe: () => false
  })
  assert(r.length === 4, `esperava 4 problemas: ${JSON.stringify(r)}`)
  assert(r.some((p) => p.includes('ARMADILHAS.md') && p.includes('cresceu')), 'armadilhas cresceu')
  assert(r.some((p) => p.includes('decisoes/001.md')), 'adr')
  assert(r.some((p) => p.includes('MAPA.md') && p.includes('src/sumiu.ts')), 'ponteiro')
  assert(r.some((p) => p.startsWith('CLAUDE.md')), 'claude novo acima do teto')
  const ok = conferirMudancas({ raiz: '/x', prefixoIA: 'docs/.IA', mudados: ['docs/.IA/ARMADILHAS.md'], lerAntes: () => linhas(300), lerDepois: () => linhas(280), existe: () => true })
  assert(ok.length === 0, `300 para 280 passa: ${JSON.stringify(ok)}`)
})

console.log(falhou ? `\nFALHOU: ${falhou} caso(s)` : '\nOK: a conferência das bases mede teto (arquivo acima só diminui), ponteiros novos quebrados e ADR reescrita')
process.exit(falhou ? 1 : 0)
