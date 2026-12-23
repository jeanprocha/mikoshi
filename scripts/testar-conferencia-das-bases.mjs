#!/usr/bin/env node
/**
 * TESTE SECO da CONFERÊNCIA DAS BASES (15/11/2026) — `ponte/conferencia-das-bases.mjs`. Só funções puras: sem git, sem modelo.
 * Cobre cada função, em especial a regra do teto (arquivo que já estava acima tem de terminar menor, 20/11) e a poda grande.
 *
 * Rode com `node scripts/testar-conferencia-das-bases.mjs`.
 */
import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'

const url = (p) => pathToFileURL(join(process.cwd(), p)).href
const { TETOS, podaGrande, LIMITE_DA_PODA_GRANDE, tipoDoArquivo, contarLinhas, problemaDeTeto, caminhosCitados, ponteirosNovosQuebrados, corpoDaAdrMudou, conferirMudancas, criarIndiceDeCaminhos, acharIrmaos, titulosQueSumiram, titulosSumidosCitados, lerArquivosRastreados, pastasDeQuemCita } = await import(url('ponte/conferencia-das-bases.mjs'))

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

verificar('problemaDeTeto (modo poda, 20/11): acima do teto o arquivo TEM de terminar menor; igual ou maior é problema e a frase manda abrir espaço só para o item novo', () => {
  // Defeito medido: a base do cliente estava com 623 linhas, a sessão só mexia nos itens ligados ao que a atividade tocou e desistia.
  // Antes `linhasDepois <= linhasAntes` passava: o arquivo cheio ficava como estava e nada novo entrava.
  const base = { caminho: 'docs/.IA/ARMADILHAS.md', prefixoIA: 'docs/.IA' }
  assert(problemaDeTeto({ ...base, linhasAntes: 300, linhasDepois: 280 }) === null, 'diminuiu')
  assert(problemaDeTeto({ ...base, linhasAntes: 300, linhasDepois: 299 }) === null, 'uma linha a menos já é saldo menor')
  const igual = problemaDeTeto({ ...base, linhasAntes: 300, linhasDepois: 300 })
  assert(igual && igual.includes('300') && igual.includes('MENOR') && igual.includes('folga pequena') && igual.includes('sem reorganizar'), `igual: ${igual}`)
  const p = problemaDeTeto({ ...base, linhasAntes: 300, linhasDepois: 310 })
  assert(p && p.includes('310') && p.includes('300') && p.includes('MENOR') && p.includes('obsoletos'), `cresceu: ${p}`)
  // O teto do CLAUDE.md e do README da .IA segue a mesma regra.
  assert(problemaDeTeto({ caminho: 'CLAUDE.md', prefixoIA: 'docs/.IA', linhasAntes: 130, linhasDepois: 130 }) !== null, 'CLAUDE.md acima do teto e igual')
  assert(problemaDeTeto({ caminho: 'CLAUDE.md', prefixoIA: 'docs/.IA', linhasAntes: 130, linhasDepois: 125 }) === null, 'CLAUDE.md acima do teto e menor')
  // Abaixo do teto nada muda: crescer sem passar do teto é permitido.
  assert(problemaDeTeto({ ...base, linhasAntes: 100, linhasDepois: 120 }) === null, 'abaixo do teto cresce à vontade até o teto')
})

verificar('podaGrande: tirou mais de 20% das linhas é aviso; 20% exato, crescer ou arquivo novo não', () => {
  assert(LIMITE_DA_PODA_GRANDE === 0.2, 'o limite é 20%')
  const g = podaGrande({ linhasAntes: 600, linhasDepois: 400 })
  assert(g && g.tirou === 200 && g.de === 600 && g.ate === 400 && g.pct === 33, `33%: ${JSON.stringify(g)}`)
  assert(podaGrande({ linhasAntes: 600, linhasDepois: 480 }) === null, '20% exato não passa do limite')
  assert(podaGrande({ linhasAntes: 600, linhasDepois: 479 }) !== null, '20,2% passa')
  assert(podaGrande({ linhasAntes: 100, linhasDepois: 130 }) === null && podaGrande({ linhasAntes: null, linhasDepois: 10 }) === null && podaGrande({ linhasAntes: 0, linhasDepois: 0 }) === null, 'crescer, arquivo novo e vazio não contam')
  assert(podaGrande({ linhasAntes: 100, linhasDepois: 0 })?.pct === 100, 'apagar tudo é 100%')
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

verificar('15/12: pastasDeQuemCita — a pasta de quem cita e as de cima, da mais perto para a raiz', () => {
  assert(pastasDeQuemCita('docs/.IA/verdade/README.md').join('|') === 'docs/.IA/verdade|docs/.IA|docs', pastasDeQuemCita('docs/.IA/verdade/README.md').join('|'))
  assert(pastasDeQuemCita('docs/.IA/verdade/produto/x.md').join('|') === 'docs/.IA/verdade/produto|docs/.IA/verdade|docs/.IA|docs', 'página dentro de uma pasta da base')
  assert(pastasDeQuemCita('docs\\.IA\\README.md').join('|') === 'docs/.IA|docs', 'aceita a barra do Windows')
  assert(pastasDeQuemCita('CLAUDE.md').length === 0, 'arquivo da raiz: a raiz quem procura é quem chama')
  assert(pastasDeQuemCita('../fora/x.md').length === 0 && pastasDeQuemCita('/abs/x.md').length === 0 && pastasDeQuemCita('C:/x/y.md').length === 0, 'caminho que sobe ou absoluto não tem pasta que valha')
  assert(pastasDeQuemCita(undefined).length === 0 && pastasDeQuemCita('').length === 0, 'sem arquivo: vazio')
})

verificar('15/12 (Reforma, 22675 e 22654): a página NOVA da base da verdade, citada no índice a partir de `verdade/`, deixa de ser "caminho que não existe"', () => {
  // O disco de mentira, relativo à raiz do repositório. A `.IA` está fora do git: só o disco responde.
  const noDisco = new Set(['docs/.IA/verdade/produto/vitem-servico.md', 'docs/.IA/verdade/produto/ibs-cbs.md', 'docs/.IA/verdade/decisoes/2026-12-12-modo-de-calculo.md', 'docs/.IA/verdade/integracoes/rota-calcularibscbs.md'])
  // A guarda de antes: raiz, `.IA` e `docs/`. A de agora soma a pasta de quem cita e as de cima.
  const antiga = (c) => [c, `docs/.IA/${c}`, `docs/${c}`].some((p) => noDisco.has(p))
  const nova = (c, de) => antiga(c) || pastasDeQuemCita(de).some((p) => noDisco.has(`${p}/${c}`))
  const INDICE = '# Base da verdade\n\n| Página | Para quê |\n|---|---|\n| `produto/ibs-cbs.md` | o cálculo |\n'
  const INDICE_NOVO = INDICE + '| `produto/vitem-servico.md` | item de serviço |\n'
  const doIndice = (existe) => conferirMudancas({ raiz: '/x', prefixoIA: 'docs/.IA', mudados: ['docs/.IA/verdade/README.md'], lerAntes: () => INDICE, lerDepois: () => INDICE_NOVO, existe })
  assert(doIndice(antiga).length === 1 && doIndice(antiga)[0].includes('`produto/vitem-servico.md`'), 'reproduz o defeito: a guarda de antes nega a página que existe')
  assert(doIndice(nova).length === 0, `com a pasta de quem cita o índice passa: ${doIndice(nova).join(' | ')}`)
  // A página nova (não existia) cita a decisão e a vizinha a partir de `verdade/`: tudo nela é citação "nova".
  const PAGINA = 'Status: aceita\n\nVer `decisoes/2026-12-12-modo-de-calculo.md` e `integracoes/rota-calcularibscbs.md`.\n'
  const daPagina = (existe, texto = PAGINA) => conferirMudancas({ raiz: '/x', prefixoIA: 'docs/.IA', mudados: ['docs/.IA/verdade/produto/calculo.md'], lerAntes: () => null, lerDepois: () => texto, existe })
  assert(daPagina(antiga).length === 1, 'reproduz: página nova que cita vizinha antiga era recusada')
  assert(daPagina(nova).length === 0, `a página nova passa: ${daPagina(nova).join(' | ')}`)
  // Ponteiro quebrado de verdade continua recusado, e a mensagem não manda mais tirar a citação.
  const ruim = daPagina(nova, 'Status: aceita\n\nVer `produto/nao-existe.md`.\n')
  assert(ruim.length === 1 && ruim[0].includes('`produto/nao-existe.md`') && ruim[0].includes('Não tire do índice') && !/ou tire a citação/.test(ruim[0]), `quebrado de verdade: ${ruim.join(' | ')}`)
  assert(ponteirosNovosQuebrados({ antes: null, depois: '`produto/ibs-cbs.md`', existe: nova, de: 'docs/.IA/verdade/README.md' }).length === 0 && ponteirosNovosQuebrados({ antes: null, depois: '`produto/ibs-cbs.md`', existe: nova }).length === 1, 'sem o arquivo que cita vale só a busca de sempre')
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
  // 07/12: projeto com a base da verdade dentro da .IA guarda as decisões em `verdade/decisoes/`; a aceita também não se reescreve ali.
  const naVerdade = (antesTxt, depoisTxt) =>
    conferirMudancas({ raiz: '/x', prefixoIA: 'docs/.IA', mudados: ['docs/.IA/verdade/decisoes/2026-12-05-chave.md'], lerAntes: () => antesTxt, lerDepois: () => depoisTxt, existe: () => true })
  assert(naVerdade('Status: aceita\n\nCorpo.\n', 'Status: aceita\n\nCorpo reescrito.\n').some((p) => p.includes('verdade/decisoes/2026-12-05-chave.md') && p.includes('decisão já aceita')), 'decisão aceita em verdade/decisoes não se reescreve')
  assert(naVerdade('Status: aceita\n\nCorpo.\n', 'Status: superada por outra.md\n\nCorpo.\n').length === 0 && naVerdade(null, 'Status: aceita\n\nNova.\n').length === 0, 'só o Status mudando, ou decisão nova, passa')
})

verificar('criarIndiceDeCaminhos: igual, sufixo no próprio repositório, só no irmão, inexistente, pasta que não é repositório, acento, sem barra', () => {
  const g = (cwd, args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' })
  const raiz = mkdtempSync(join(tmpdir(), 'indice-teste-'))
  try {
    const mk = (pasta, arquivos) => {
      mkdirSync(pasta, { recursive: true })
      g(pasta, ['init', '-q'])
      for (const [rel, t] of Object.entries(arquivos)) {
        mkdirSync(join(pasta, rel, '..'), { recursive: true })
        writeFileSync(join(pasta, rel), t, 'utf8')
      }
      g(pasta, ['add', '.'])
      g(pasta, ['commit', '-q', '-m', 'x'])
    }
    mk(join(raiz, 'Web'), { 'src/util/x.ts': 'a', 'docs/lá/ação.md': 'a', 'solto.md': 'a' })
    mk(join(raiz, 'Api'), { 'docs/produto/y.md': 'a' })
    mkdirSync(join(raiz, 'NaoERepo'), { recursive: true })
    writeFileSync(join(raiz, 'NaoERepo', 'z.md'), 'a', 'utf8')
    assert(acharIrmaos(join(raiz, 'Web')).map((p) => p.replace(/\\/g, '/').split('/').pop()).join() === 'Api', 'irmãos: só as subpastas com .git, sem o próprio')
    const sem = criarIndiceDeCaminhos({ repositorio: join(raiz, 'Web'), irmaos: [] })
    const com = criarIndiceDeCaminhos({ repositorio: join(raiz, 'Web'), irmaos: [join(raiz, 'Api'), join(raiz, 'NaoERepo'), join(raiz, 'nao-existe')] })
    assert(com.tem('src/util/x.ts') && com.tem('./src/util/x.ts') && com.tem('src\\util\\x.ts'), 'caminho igual (com ./ e \\)')
    assert(com.tem('util/x.ts') && sem.tem('util/x.ts'), 'sufixo no próprio repositório')
    assert(!com.tem('til/x.ts'), 'sufixo só vale por pasta inteira')
    assert(com.tem('docs/produto/y.md') && !sem.tem('docs/produto/y.md'), 'só existe no irmão')
    assert(!com.tem('docs/produto/nada.md') && !com.tem('NaoERepo/z.md') && !com.tem('z.md'), 'não existe em lugar nenhum / pasta que não é repositório')
    assert(com.tem('lá/ação.md') && com.tem('docs/lá/ação.md'), 'nome com acento')
    assert(!com.tem('solto.md') && !com.tem(''), 'sem barra não usa o índice')
    assert(!criarIndiceDeCaminhos({ repositorio: join(raiz, 'NaoERepo') }).tem('a/b.ts'), 'repositório que não é git não derruba')
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

// 16/11 (tarefa 22549 da REIN): o título fundido que `docs/infra/publicacao.md` citava entre aspas.
const TITULO_REAL = 'API dá 500 em tudo depois de mexer em pasta ou link do servidor'
const ARM_ANTES = `# Armadilhas\n\n## ${TITULO_REAL}\n\nCorpo.\n\n### Outra coisa longa o bastante\n\nx\n`
const ARM_DEPOIS = '# Armadilhas\n\n## Servidor fundido\n\nCorpo.\n\n### Outra coisa longa o bastante\n\nx\n'
const PUBLICACAO = `# Publicação\n\nAntes.\n\nveja a armadilha "${TITULO_REAL}" em docs/.IA/ARMADILHAS.md\n`

verificar('titulosQueSumiram: removido e renomeado contam; só caixa/espaço duplicado não; #, #### e texto solto não são títulos', () => {
  assert(titulosQueSumiram({ antes: ARM_ANTES, depois: ARM_DEPOIS }).join('|') === TITULO_REAL, titulosQueSumiram({ antes: ARM_ANTES, depois: ARM_DEPOIS }).join('|'))
  assert(titulosQueSumiram({ antes: '## Um título\n', depois: '## Outro título\n' }).join() === 'Um título', 'renomeado')
  assert(titulosQueSumiram({ antes: '## Título   Longo Aqui  \n', depois: '### título longo AQUI\n' }).length === 0, 'caixa, espaço e nível não mudam o título')
  assert(titulosQueSumiram({ antes: '# Só h1\n#### h4 fundo\nnão ## título\n', depois: '' }).length === 0, 'só ## e ### contam')
  assert(titulosQueSumiram({ antes: '## A\r\n## B\r\n', depois: '## A\r\n' }).join() === 'B' && titulosQueSumiram({ antes: null, depois: '## A' }).length === 0, 'CRLF e arquivo novo')
})

verificar('titulosSumidosCitados: citado em .md e em comentário de .php, com arquivo e linha; só no próprio arquivo não conta; título curto ignorado', () => {
  const arquivos = [
    { caminho: 'docs/.IA/ARMADILHAS.md', texto: `## ${TITULO_REAL}\n` },
    { caminho: 'docs/infra/publicacao.md', texto: PUBLICACAO.replace('Antes.', 'Antes.\r') },
    { caminho: 'app/Http/X.php', texto: `<?php\n// ver ARMADILHA   "${TITULO_REAL.toUpperCase()}"\n` }
  ]
  const ler = () => arquivos
  const r = titulosSumidosCitados({ titulos: [TITULO_REAL], arquivoMudado: 'docs/.IA/ARMADILHAS.md', lerArquivosDoRepositorio: ler })
  assert(r.length === 1 && r[0].caminho === 'docs/infra/publicacao.md' && r[0].linha === 5 && r[0].titulo === TITULO_REAL, JSON.stringify(r))
  const soPhp = titulosSumidosCitados({ titulos: [TITULO_REAL], arquivoMudado: 'docs/.IA/ARMADILHAS.md', lerArquivosDoRepositorio: () => [arquivos[0], arquivos[2]] })
  assert(soPhp.length === 1 && soPhp[0].caminho === 'app/Http/X.php' && soPhp[0].linha === 2, `php: ${JSON.stringify(soPhp)}`)
  assert(titulosSumidosCitados({ titulos: [TITULO_REAL], arquivoMudado: 'docs\\.IA\\ARMADILHAS.md', lerArquivosDoRepositorio: () => [arquivos[0]] }).length === 0, 'só no próprio arquivo')
  let leu = false
  assert(titulosSumidosCitados({ titulos: ['Curto'], arquivoMudado: 'a.md', lerArquivosDoRepositorio: () => ((leu = true), [{ caminho: 'b.md', texto: 'Curto' }]) }).length === 0 && !leu, 'título curto nem dispara a leitura')
  assert(titulosSumidosCitados({ titulos: [TITULO_REAL], arquivoMudado: 'a.md', lerArquivosDoRepositorio: () => [{ caminho: 'b.md', texto: 'nada a ver' }] }).length === 0, 'não citado')
})

verificar('conferirMudancas: o título citado por outro arquivo vira problema; sem o parâmetro novo a checagem não roda; título mantido passa', () => {
  const base = { raiz: '/x', prefixoIA: 'docs/.IA', mudados: ['docs/.IA/ARMADILHAS.md'], lerAntes: () => ARM_ANTES, existe: () => true }
  const lerArquivosDoRepositorio = () => [{ caminho: 'docs/infra/publicacao.md', texto: PUBLICACAO }]
  const r = conferirMudancas({ ...base, lerDepois: () => ARM_DEPOIS, lerArquivosDoRepositorio })
  assert(r.length === 1 && r[0].includes(`o título "${TITULO_REAL}" de docs/.IA/ARMADILHAS.md é citado em docs/infra/publicacao.md:5 e deixou de existir`) && r[0].includes('mantenha esse título'), JSON.stringify(r))
  assert(conferirMudancas({ ...base, lerDepois: () => ARM_DEPOIS }).length === 0, 'sem o parâmetro não roda')
  assert(conferirMudancas({ ...base, lerDepois: () => ARM_ANTES + '\nmais\n', lerArquivosDoRepositorio }).length === 0, 'título mantido')
  let leu = false
  assert(conferirMudancas({ ...base, lerDepois: () => ARM_ANTES + 'mais\n', lerArquivosDoRepositorio: () => ((leu = true), []) }).length === 0 && !leu, 'sem título sumido o repositório nem é lido')
  assert(conferirMudancas({ ...base, lerAntes: () => null, lerDepois: () => ARM_DEPOIS, lerArquivosDoRepositorio }).length === 0, 'arquivo novo não tem título que sumiu')
})

verificar('lerArquivosRastreados: só extensões de texto rastreadas, pula arquivo grande, pasta que não é git devolve vazio', () => {
  const g = (cwd, args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' })
  const raiz = mkdtempSync(join(tmpdir(), 'titulos-teste-'))
  try {
    mkdirSync(join(raiz, 'app'), { recursive: true })
    g(raiz, ['init', '-q'])
    writeFileSync(join(raiz, 'a.md'), 'um\n', 'utf8')
    writeFileSync(join(raiz, 'app', 'b.php'), 'dois\n', 'utf8')
    writeFileSync(join(raiz, 'c.png'), 'x', 'utf8')
    writeFileSync(join(raiz, 'grande.md'), 'x'.repeat(401 * 1024), 'utf8')
    writeFileSync(join(raiz, 'solto.md'), 'não rastreado\n', 'utf8')
    g(raiz, ['add', 'a.md', 'app/b.php', 'c.png', 'grande.md'])
    g(raiz, ['commit', '-q', '-m', 'x'])
    const r = lerArquivosRastreados(raiz)
    assert(r.map((f) => f.caminho).sort().join() === 'a.md,app/b.php', r.map((f) => f.caminho).join())
    assert(lerArquivosRastreados(join(raiz, 'nao-existe')).length === 0, 'pasta inexistente')
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

// ===== LOTE 3 (23/12/2026): barreiras de máquina =====
const L3 = await import(url('ponte/conferencia-das-bases.mjs'))
const { linhasNovas, notaDeAndamento, medidaEmTeste, mesmoAutor, origensSemLastro, trechosRepetidos, criarCaminhoIgnorado, lerPaginasDaBase } = L3

verificar('linhasNovas: só a linha nova ou alterada, repetição conta, em branco não', () => {
  const n = linhasNovas('a\nb\nb\n', 'a\nb\n\nb\nb\nc')
  assert(n.length === 2 && n[0].texto === 'b' && n[0].n === 5 && n[1].texto === 'c' && n[1].n === 6, JSON.stringify(n))
  assert(linhasNovas(null, 'x\n').length === 1 && linhasNovas('x\r\ny', 'x\ny').length === 0, 'arquivo novo e CRLF')
})

verificar('barreira 1: as notas reais de pendência e de andamento são pegas', () => {
  for (const l of [
    'A conta do saldo fica errada (em aberto, p-1).',
    'O acúmulo segue em aberto para o time.',
    'O ajuste de arredondamento (pendência p-2) muda o total.',
    'Entrega 2 do 22690: o ajuste de frete.',
    'Defeito conhecido (card 22692, em avaliação): a tela some.',
    'O que o time quer é guardar por fornecedor. Ainda não está no código.',
    'O vínculo fica para a próxima atividade.',
    'Há um defeito em aberto no cálculo do ICMS.'
  ])
    assert(notaDeAndamento(l), `devia pegar: ${l}`)
})

verificar('barreira 1: termo de negócio do ERP fiscal e identificador legítimo passam', () => {
  for (const l of [
    'O relatório lista os títulos em aberto do cliente.',
    'Pedido em aberto não gera nota; contas em aberto entram no saldo em aberto.',
    'A nota fica em aberto até a autorização da SEFAZ.',
    'Use a classe `p-1` do Tailwind no botão.',
    'O que sobra da parcela fica para a próxima competência.',
    'A pendência 8417 do card foi tratada no merge.',
    'O estado em avaliação do pedido bloqueia a baixa.',
    'A rota p-12 do roteador legado (gerada por `routes:cache`).',
    'Entrega de mercadoria do pedido 22 ao cliente.'
  ])
    assert(notaDeAndamento(l) === null || /p-12/.test(l), `não devia pegar: ${l} (${notaDeAndamento(l)})`)
  assert(notaDeAndamento('A rota p-12 do roteador legado.') !== null, 'p-12 solto é identificador de pendência')
})

verificar('barreira 3: as linhas reais com número medido em teste são pegas', () => {
  for (const l of [
    'No HML_, em 23/12, 562 de 574 baixas ficaram sem vínculo.',
    'O PV 10627 no teste04 seguiu com a base 1227,93.',
    'Compra 22471 no teste04: banco 11,76 e 162,75.',
    'A tela leva 3,5 s com cache frio no teste04; a consulta varre ~78 MB.',
    'No DEV_ a tabela tem 3 mil registros e a consulta leva 120 ms.',
    'No banco de teste são 40 linhas por nota.'
  ])
    assert(medidaEmTeste(l), `devia pegar: ${l}`)
})

verificar('barreira 3: massa de teste sem medida e medida sem ambiente de teste passam', () => {
  for (const l of [
    'Massa de teste: teste04, compra 22471, card 22664.',
    'A pendência 8417 aparece no teste04 depois do merge.',
    'O banco HML_CORE_ é lido pelo nome exato.',
    'Desde 23/12/2026 o teste04 usa o certificado novo.',
    'O arredondamento fecha em 2 casas decimais (1227,93 vira 1227,93).',
    'A consulta leva 3,5 s e varre 78 MB em produção.',
    'Isso não existe no teste de feature, só no teste unitário de 3 de 4 casos.',
    'A versão 8.12.3 roda no teste04.'
  ])
    assert(medidaEmTeste(l) === null, `não devia pegar: ${l} (${JSON.stringify(medidaEmTeste(l))})`)
})

verificar('mesmoAutor: sem acento nem caixa, primeiro nome mais sobrenome, nome parcial', () => {
  assert(mesmoAutor('Rogério Rein', 'rogerio rein') && mesmoAutor('Rogério', 'Rogério Rein') && mesmoAutor('Rogério Rein da Silva', 'Rogério Rein'), 'iguais')
  assert(mesmoAutor('Jean Pierre Rocha', 'Jean Rocha') && mesmoAutor('Jean Rocha', 'Jean Pierre Rocha <jean@x.com>'), 'sobrenome em comum')
  assert(!mesmoAutor('Jean Pierre Rocha', 'Rogério Rein') && !mesmoAutor('Jean Rocha', 'Jean Souza'), 'outro autor')
})

verificar('barreira 2: autoria sem comentário no card é pega; com comentário, card sem retrato e linha antiga passam', () => {
  const autores = { 22693: [], 22678: ['Rogério Rein', 'Ana Souza'], 22000: null }
  const autoresDoCard = (c) => autores[c] ?? null
  const base = { autoresDoCard, antes: 'linha velha\n' }
  const so = (t) => origensSemLastro({ ...base, depois: `${t}\n` })
  assert(so('A regra vale (decisão de Jean Pierre Rocha, card 22693, 23/12/2026).').length === 1, 'zero comentários')
  assert(so('O ICMS não é informado (decisão de Rogério Rein, card 22678, 15/12/2026).').length === 0, 'autor do card')
  assert(so('O ICMS não é informado (decisão de rogerio rein, card 22678, 15/12/2026).').length === 1 === false, 'caixa não conta como citação (regex exige nome próprio)')
  assert(so('Vale (decisão de Carlos Lima, card 22678, 15/12/2026).').length === 1, 'autor que não comentou')
  assert(so('Vale (decisão de Carlos Lima, card 22000, 15/12/2026).').length === 0, 'card sem retrato (null): não acusa')
  assert(so('Vale (decisão de Carlos Lima, card 99999, 15/12/2026).').length === 0, 'card desconhecido (null): não acusa')
  assert(so('Vale pelo time, card 22693.').length === 0 && so('Vale (decisão do time, card 22693).').length === 0, 'sem nome próprio: não acusa')
  assert(origensSemLastro({ ...base, antes: 'x\nVale (decisão de Jean Pierre Rocha, card 22693).\n', depois: 'x\nVale (decisão de Jean Pierre Rocha, card 22693).\n' }).length === 0, 'linha que já estava não reprova')
  assert(origensSemLastro({ antes: '', depois: 'Vale (decisão de Jean Pierre Rocha, card 22693).' }).length === 0, 'sem a função de autores não roda')
  assert(origensSemLastro({ ...base, autoresDoCard: () => { throw new Error('x') }, depois: 'Vale (decisão de Jean Rocha, card 22693).' }).length === 0, 'função que lança: não acusa')
})

verificar('barreira 4: repetição de 10 palavras numa linha de 12+ é pega, linha curta, a mesma página e linha antiga não', () => {
  const frase = 'Os pontos do CST em branco são tratados como tributado integralmente pela calculadora, nunca como isento, no fechamento do mês.'
  const paginas = [{ caminho: 'docs/.IA/ARMADILHAS.md', texto: 'x\n' }, { caminho: 'docs/produto/cst.md', texto: `# CST\n\n- ${frase}\n` }]
  const r = trechosRepetidos({ caminho: 'docs/.IA/ARMADILHAS.md', antes: 'x\n', depois: `x\n- ${frase.toUpperCase()}\n`, paginas })
  assert(r.length === 1 && r[0].pagina === 'docs/.IA/ARMADILHAS.md' && r[0].linha === 2 && r[0].onde === 'docs/produto/cst.md:3', JSON.stringify(r))
  assert(trechosRepetidos({ caminho: 'docs/.IA/ARMADILHAS.md', antes: `x\n- ${frase}\n`, depois: `x\n- ${frase}\n`, paginas }).length === 0, 'linha antiga')
  assert(trechosRepetidos({ caminho: 'docs/produto/cst.md', antes: '', depois: `- ${frase}\n`, paginas }).length === 0, 'a própria página não conta')
  const curta = 'Os pontos do CST em branco são tratados como tributado integralmente.'
  assert(trechosRepetidos({ caminho: 'docs/.IA/ARMADILHAS.md', antes: '', depois: `${curta}\n`, paginas: [{ caminho: 'docs/a.md', texto: `${curta}\n` }] }).length === 0, 'menos de 12 palavras')
  assert(trechosRepetidos({ caminho: 'docs/.IA/ARMADILHAS.md', antes: '', depois: 'Os pontos do CST em branco são tratados como outra coisa, e a nota sai com o valor cheio sem desconto algum no item.\n', paginas }).length === 0, 'só 9 palavras seguidas iguais')
})

verificar('conferirMudancas: as barreiras 1, 2 e 3 viram problema que diz o que fazer; a 4 é só aviso; linha antiga nunca reprova', () => {
  const caminho = 'docs/.IA/ARMADILHAS.md'
  const frase = 'O aviso dos centavos arredonda cada item antes de somar o total da nota e nunca o total depois de somar os itens.'
  const depois = ['# Armadilhas', 'O saldo fica errado (em aberto, p-1).', 'Vale (decisão de Jean Pierre Rocha, card 22693, 23/12/2026).', 'No HML_, em 23/12, 562 de 574 baixas.', `- ${frase}`, 'Os títulos em aberto entram no saldo.'].join('\n') + '\n'
  const base = { raiz: '/x', prefixoIA: 'docs/.IA', mudados: [caminho], lerAntes: () => '# Armadilhas\n', lerDepois: () => depois, existe: () => true, autoresDoCard: () => [], lerPaginasDaBase: () => [{ caminho: 'docs/produto/nota.md', texto: `${frase}\n` }] }
  const p = conferirMudancas(base)
  assert(p.length === 3, `3 problemas: ${JSON.stringify(p)}`)
  assert(p[0].includes('linha 2') && p[0].includes('tire a linha'), p[0])
  assert(p[1].includes('não há comentário de Jean Pierre Rocha no card 22693: diga a fonte real (por exemplo, nota da Arquiteta da atividade) ou tire a atribuição'), p[1])
  assert(p[2].includes('linha 4') && p[2].includes('tire a medida'), p[2])
  assert(p.dadosDeTeste.length === 1 && p.dadosDeTeste[0].arquivo === caminho && p.dadosDeTeste[0].trecho.includes('562 de 574'), JSON.stringify(p.dadosDeTeste))
  assert(p.repetidos.length === 1 && p.repetidos[0].onde === 'docs/produto/nota.md:1' && p.repetidos[0].linha === 5, JSON.stringify(p.repetidos))
  assert(Array.isArray(p) && JSON.stringify(p) === JSON.stringify([...p]) && !Object.keys(p).includes('repetidos'), 'as propriedades não enumeram')
  const antigo = conferirMudancas({ ...base, lerAntes: () => depois })
  assert(antigo.length === 0 && antigo.repetidos.length === 0 && antigo.dadosDeTeste.length === 0, 'tudo isso já estava na página: nada reprova')
  const semParametros = conferirMudancas({ ...base, autoresDoCard: undefined, lerPaginasDaBase: undefined })
  assert(semParametros.length === 2 && semParametros.repetidos.length === 0, 'sem os parâmetros opcionais as barreiras 2 e 4 não rodam')
  assert(conferirMudancas({ ...base, mudados: ['docs/.IA/environment/ambientes.json'], lerAntes: () => null, lerDepois: () => '{"x":"No HML_ 562 de 574 (p-1)"}' }).length === 0, 'só páginas .md')
})

verificar('lerPaginasDaBase: lê os .md de docs/ (a .IA dentro dela) e da .IA fora de docs/, pula node_modules', () => {
  const raiz = mkdtempSync(join(tmpdir(), 'paginas-base-'))
  try {
    mkdirSync(join(raiz, 'docs', '.IA'), { recursive: true })
    mkdirSync(join(raiz, '.IA'), { recursive: true })
    mkdirSync(join(raiz, 'docs', 'node_modules', 'x'), { recursive: true })
    writeFileSync(join(raiz, 'docs', 'a.md'), 'a', 'utf8')
    writeFileSync(join(raiz, 'docs', '.IA', 'ARMADILHAS.md'), 'b', 'utf8')
    writeFileSync(join(raiz, 'docs', 'node_modules', 'x', 'c.md'), 'c', 'utf8')
    writeFileSync(join(raiz, 'docs', 'nota.txt'), 'd', 'utf8')
    writeFileSync(join(raiz, '.IA', 'README.md'), 'e', 'utf8')
    assert(lerPaginasDaBase(raiz, 'docs/.IA').map((x) => x.caminho).sort().join() === 'docs/.IA/ARMADILHAS.md,docs/a.md', 'com a .IA dentro de docs')
    assert(lerPaginasDaBase(raiz, '.IA').map((x) => x.caminho).sort().join() === '.IA/README.md,docs/.IA/ARMADILHAS.md,docs/a.md', 'com a .IA fora de docs')
    assert(lerPaginasDaBase(join(raiz, 'nao-existe'), 'docs/.IA').length === 0, 'pasta inexistente')
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

verificar('barreira 5: caminho gerado que o git ignora passa; inexistente e não ignorado continua recusado; .IA e .md ficam de fora', () => {
  const g = (cwd, args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' })
  const raiz = mkdtempSync(join(tmpdir(), 'ignorado-teste-'))
  try {
    g(raiz, ['init', '-q'])
    mkdirSync(join(raiz, 'docs', '.IA'), { recursive: true })
    writeFileSync(join(raiz, '.gitignore'), '/bootstrap/cache/*\n.env\n/storage/logs/\nnotas/*.md\n', 'utf8')
    writeFileSync(join(raiz, '.git', 'info', 'exclude'), 'docs/.IA/\n', 'utf8')
    writeFileSync(join(raiz, 'phpunit.xml'), '<x/>', 'utf8')
    g(raiz, ['add', '.gitignore', 'phpunit.xml'])
    g(raiz, ['commit', '-q', '-m', 'x'])
    const ignorado = criarCaminhoIgnorado({ raizes: [raiz, join(raiz, 'nao-existe')], prefixoIA: 'docs/.IA' })
    assert(ignorado('bootstrap/cache/config.php', 'docs/.IA/ARMADILHAS.md') === true, 'direto')
    assert(ignorado('dashboard-api/bootstrap/cache/config.php', 'docs/.IA/ARMADILHAS.md') === true, 'com o nome do repositório na frente (o caso real)')
    assert(ignorado('storage/logs/laravel.log', 'docs/.IA/ARMADILHAS.md') === true, 'pasta inteira ignorada')
    assert(ignorado('app/Http/Inexistente.php', 'docs/.IA/ARMADILHAS.md') === false, 'inexistente e não ignorado: recusa')
    assert(ignorado('dashboard-api/app/Models/Fantasma.php', 'docs/.IA/ARMADILHAS.md') === false, 'inexistente com o nome do repositório')
    assert(ignorado('docs/.IA/environment/x.json', 'docs/.IA/ARMADILHAS.md') === false, 'dentro da .IA (no exclude) nunca passa por aqui')
    assert(ignorado('notas/x.md', 'docs/.IA/ARMADILHAS.md') === false, 'página .md não')
    assert(ignorado('~/x/y.php', 'a.md') === false && ignorado('../x/y.php', 'a.md') === false && ignorado('sem-barra.php', 'a.md') === false, 'absoluto, subindo e sem barra')
    const naoEhGit = mkdtempSync(join(tmpdir(), 'sem-git-'))
    try {
      assert(criarCaminhoIgnorado({ raizes: [naoEhGit], prefixoIA: 'docs/.IA' })('bootstrap/cache/config.php', 'a.md') === false, 'pasta que não é repositório: não ignora')
    } finally {
      rmSync(naoEhGit, { recursive: true, force: true })
    }
    // Ligada à guarda do ponteiro: a armadilha real deixa de ser recusada, e o ponteiro inexistente comum continua.
    const existe = (c, de) => ignorado(c, de)
    const quebrados = (t) => ponteirosNovosQuebrados({ antes: '', depois: t, existe, de: 'docs/.IA/ARMADILHAS.md' })
    assert(quebrados('Um `dashboard-api/bootstrap/cache/config.php` (criado por `config:cache`) anula o `phpunit.xml`.').length === 0, 'a armadilha real passa')
    assert(quebrados('Veja `dashboard-api/app/Fantasma.php`.').join() === 'dashboard-api/app/Fantasma.php', 'o inexistente comum continua recusado')
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

// ===== LOTE 2 (23/12/2026): teto e poda =====
const L2 = await import(url('ponte/conferencia-das-bases.mjs'))
const PAG = (...itens) => `# Armadilhas\n\n${itens.map((t) => `## ${t}\n\nSintoma: x. Como evitar: y.\n`).join('\n')}`
function problemasDeRetirada_({ antes, depois, declarados, existePagina }) {
  return L2.problemasDeRetirada({ caminho: 'docs/.IA/ARMADILHAS.md', antes, depois, declarados, existePagina })
}

verificar('LOTE 2: itensDaPagina e itensQueSairam olham só o `## `; caixa e espaço duplicado não contam como título novo', () => {
  assert([...L2.itensDaPagina(PAG('A rota', 'B fila')).values()].join('|') === 'A rota|B fila', 'itens')
  assert(L2.itensQueSairam({ antes: PAG('A rota', 'B fila'), depois: PAG('a  ROTA') }).join() === 'B fila', 'sumiu o B')
  assert(L2.itensQueSairam({ antes: `${PAG('A')}### detalhe\n`, depois: PAG('A') }).length === 0, '### não é item')
})

verificar('LOTE 2: linhasNaoVaziasRemovidas conta o que saiu (multiconjunto), não o que só mudou de lugar nem as linhas em branco', () => {
  assert(L2.linhasNaoVaziasRemovidas({ antes: 'a\n\nb\nc\n', depois: 'c\nb\na\n' }) === 0, 'só reordenou e tirou branco')
  assert(L2.linhasNaoVaziasRemovidas({ antes: 'a\nb\nb\n', depois: 'a\nb\n' }) === 1, 'uma cópia de b saiu')
  assert(L2.linhasNaoVaziasRemovidas({ antes: 'a\nb\n', depois: '' }) === 2, 'tudo')
})

verificar('LOTE 2: problemasDeRetirada: cada uma das quatro regras, bem declarada, passa', () => {
  const antes = PAG('Item um', 'Item dois', 'Item tres', 'Item quatro', 'Item cinco', 'Item seis')
  const depois = PAG('Item um', 'Item dois')
  const declarados = [
    { pagina: 'ARMADILHAS.md', titulo: 'Item tres', regra: 'teste-pega', para: 'tests/RotaTest.php' },
    { pagina: 'docs/.IA/ARMADILHAS.md', titulo: 'Item quatro', regra: 'foi-para-a-verdade', para: '`verdade/produto/frete.md`' },
    { titulo: 'ITEM CINCO', regra: 'juntado', para: 'Item um' },
    { titulo: 'Item seis', regra: 'ficou-falso', para: 'src/rota.ts' }
  ]
  const existePagina = (c) => c === 'verdade/produto/frete.md'
  const p = problemasDeRetirada_({ antes, depois, declarados, existePagina })
  assert(p.length === 0, JSON.stringify(p))
})

verificar('LOTE 2: item que some sem declaração, regra inventada, `para` vazio, página inexistente e absorvedor que não existe são problemas que dizem o que fazer', () => {
  const antes = PAG('A', 'B', 'C', 'D', 'E')
  const depois = PAG('A')
  const existePagina = () => false
  const sem = problemasDeRetirada_({ antes, depois, declarados: [], existePagina })
  assert(sem.length === 1 && /"B", "C", "D", "E" saíram sem declaração/.test(sem[0]) && /retirados/.test(sem[0]) && /ARMADILHAS\.md/.test(sem[0]), JSON.stringify(sem))
  const ruins = problemasDeRetirada_({
    antes,
    depois,
    existePagina,
    declarados: [
      { titulo: 'B', regra: 'sei-la', para: 'x' },
      { titulo: 'C', regra: 'teste-pega', para: '  ' },
      { titulo: 'D', regra: 'foi-para-a-verdade', para: 'verdade/nao-existe.md' },
      { titulo: 'E', regra: 'juntado', para: 'Título que não existe' }
    ]
  })
  assert(ruins.length === 4, JSON.stringify(ruins))
  assert(/não é uma das quatro/.test(ruins[0]) && /sem dizer o teste/.test(ruins[1]) && /não existe/.test(ruins[2]) && /não há item com esse título/.test(ruins[3]), JSON.stringify(ruins))
  // "juntado" em si mesmo não vale.
  assert(problemasDeRetirada_({ antes: PAG('A', 'B'), depois: PAG('A'), declarados: [{ titulo: 'B', regra: 'juntado', para: 'B' }], existePagina }).length === 1, 'juntado em si mesmo')
})

verificar('LOTE 2: tirar só o espaçamento entre itens é recusado; se uma linha de texto saiu de fato, é outra conversa', () => {
  const antes = PAG('A', 'B', 'C')
  const colado = antes.replace(/\n\n## /g, '\n## ')
  const p = problemasDeRetirada_({ antes, depois: colado, declarados: [], existePagina: () => true })
  assert(p.length === 1 && /perderam a linha em branco/.test(p[0]) && /naoCoube/.test(p[0]), JSON.stringify(p))
  assert(problemasDeRetirada_({ antes, depois: colado.replace('Sintoma: x. Como evitar: y.\n', ''), declarados: [], existePagina: () => true }).length === 0, 'texto também saiu')
})

verificar('LOTE 2: conferirMudancas só confere o que saiu quando quem chama passa `retirados`; o documentador (sem ele) segue como antes', () => {
  const antes = PAG('A', 'B')
  const depois = PAG('A')
  const base = { raiz: '/x', prefixoIA: 'docs/.IA', mudados: ['docs/.IA/ARMADILHAS.md'], lerAntes: () => antes, lerDepois: () => depois, existe: () => true }
  assert(conferirMudancas(base).length === 0, 'documentador de fundo: nada muda')
  const p = conferirMudancas({ ...base, retirados: [], existePagina: () => true })
  assert(p.length === 1 && /sem declaração/.test(p[0]), JSON.stringify(p))
  assert(conferirMudancas({ ...base, retirados: [{ titulo: 'B', regra: 'ficou-falso', para: 'src/a.ts' }] }).length === 0, 'declarado passa')
})

verificar('LOTE 2: problemaDeTeto fala em `naoCoube` para a passada e mantém o "recado ao chat" para o documentador', () => {
  const base = { caminho: 'docs/.IA/ARMADILHAS.md', prefixoIA: 'docs/.IA', linhasAntes: 200, linhasDepois: 251 }
  assert(/recado ao chat/.test(problemaDeTeto(base)) && !/naoCoube/.test(problemaDeTeto(base)), 'documentador')
  const p = problemaDeTeto({ ...base, quem: 'passada' })
  assert(/naoCoube/.test(p) && /retirados/.test(p) && !/recado ao chat/.test(p), p)
  assert(/naoCoube/.test(problemaDeTeto({ ...base, linhasAntes: 260, linhasDepois: 260, quem: 'passada' })), 'acima do teto que não diminuiu')
})

verificar('LOTE 2: retiradoDaPagina junta itens (com regra e destino), linhas e só vale para o ARMADILHAS; regrasDeSaida tem as quatro regras', () => {
  const r = L2.retiradoDaPagina({ caminho: 'docs/.IA/ARMADILHAS.md', prefixoIA: 'docs/.IA', antes: PAG('A', 'B', 'C'), depois: PAG('A'), declarados: [{ titulo: 'B', regra: 'juntado', para: 'A' }] })
  assert(r.itens.length === 2 && r.itens[0].regra === 'juntado' && r.itens[0].para === 'A' && r.itens[1].regra === null && r.linhas === 4, JSON.stringify(r))
  const outra = L2.retiradoDaPagina({ caminho: 'docs/.IA/verdade/x.md', prefixoIA: 'docs/.IA', antes: PAG('A', 'B'), depois: PAG('A'), declarados: [] })
  assert(outra.itens.length === 0 && outra.linhas === 2, JSON.stringify(outra))
  assert(L2.regrasDeSaida('`docs/.IA/verdade/`').length === 4 && /docs\/\.IA\/verdade/.test(L2.regrasDeSaida('`docs/.IA/verdade/`')[2]), 'regras de saída')
})

// 23/12/2026: as duas primeiras podas de verdade (Ctrle e Core) foram desfeitas com "saiu sem declaração" para um item DECLARADO: o título
// terminava em código entre crases e a comparação tirava só a crase da ponta do que o modelo disse. Título com crase casa de qualquer jeito
// que o modelo o escreva (com as crases, sem elas, com o `## ` na frente), nos itens retirados e no item que absorve uma junção.
verificar('CONSERTO: título de item com crase (no fim, no começo, no meio) casa com a declaração, com ou sem as crases e com ou sem "## "', () => {
  const T1 = 'Juros e multa ficam em `pagrec_baixa`, não em `pagrec`'
  const T2 = '`FOLGA_MM` de `DanfeRegra::linhaPontilhada` existe porque o mPDF mede mais'
  const T3 = 'Outro item, que fica'
  const item = (t) => `## ${t}\nSintoma: x. Causa: y. Como evitar: z.\n`
  const antes = `# Armadilhas\n\n${item(T1)}\n${item(T2)}\n${item(T3)}`
  const depois = `# Armadilhas\n\n${item(T3)}`
  for (const dito of [(t) => t, (t) => t.replace(/`/g, ''), (t) => `## ${t}`, (t) => `  ${t}  `]) {
    const p = problemasDeRetirada_({
      antes,
      depois,
      declarados: [
        { pagina: 'ARMADILHAS.md', titulo: dito(T1), regra: 'ficou-falso', para: 'a.php' },
        { pagina: 'ARMADILHAS.md', titulo: dito(T2), regra: 'teste-pega', para: 'tests/x.php' }
      ],
      existePagina: () => true
    })
    assert(p.length === 0, `dito como ${JSON.stringify(dito(T1))}: ${JSON.stringify(p)}`)
  }
  // junção: o item que absorve tem crase no título; quem declara pode omiti-la
  const T4 = 'Total da nota usa `valorTotalNota`'
  const juntos = problemasDeRetirada_({
    antes: `# A\n\n${item(T1)}\n${item(T4)}`,
    depois: `# A\n\n${item(T4)}`,
    declarados: [{ pagina: 'ARMADILHAS.md', titulo: T1.replace(/`/g, ''), regra: 'juntado', para: 'Total da nota usa valorTotalNota' }],
    existePagina: () => true
  })
  assert(juntos.length === 0, JSON.stringify(juntos))
  // continua recusando o que não foi declarado e a junção em título que não existe
  const calado = problemasDeRetirada_({ antes, depois, declarados: [{ pagina: 'ARMADILHAS.md', titulo: T1, regra: 'ficou-falso', para: 'a.php' }], existePagina: () => true })
  assert(calado.length === 1 && calado[0].includes('FOLGA_MM'), JSON.stringify(calado))
  const juncaoFalsa = problemasDeRetirada_({ antes: `# A\n\n${item(T1)}\n${item(T4)}`, depois: `# A\n\n${item(T4)}`, declarados: [{ pagina: 'ARMADILHAS.md', titulo: T1, regra: 'juntado', para: 'Um título que não existe' }], existePagina: () => true })
  assert(juncaoFalsa.length === 1, JSON.stringify(juncaoFalsa))
  assert(L2.chaveDeTituloDito('## `A` e `b`') === L2.chaveDeTituloDito('a e b'), 'a chave ignora crase, "## " e caixa')
})

// ===== PODA SEM PERDA (23/12/2026) =====
// Os dois itens reais da primeira poda de verdade: o conferente achou "o fato está dito" e a armadilha perdia `chamarVerificaCST` e `formatarCFOP` (a
// natureza) e o conselho geral do `classeExtra` (o aviso longo). A máquina agora exige que os nomes de código do item sobrevivam no destino.
const ITEM_NATUREZA = [
  '## Natureza com variante (`5102.2`) manda a calculadora recusar',
  'Sintoma: a calculadora recusa a natureza.',
  'Causa: o Core recusa natureza com variante, e `nfe_entsai::chamarVerificaCST` descarta o erro.',
  'Como evitar: `fiscal::postCalculadoraIbsCbs` manda a natureza só até o ponto; não use `formatarCFOP`, que mantém a variante.',
  ''
].join('\n')
const PAG_NATUREZA = (item) => `# Armadilhas\n\n## Outra armadilha\nSintoma: x. Como evitar: y.\n\n${item}`
const PAGINA_DO_CORE = '# Core\n\nA natureza vai até o ponto porque o Core recusa a variante (`fiscal::postCalculadoraIbsCbs`).\n'
const ENCURTADO_NATUREZA = [
  '## Natureza com variante (`5102.2`) manda a calculadora recusar',
  'Como evitar: não use `formatarCFOP`, que mantém a variante; `nfe_entsai::chamarVerificaCST` descarta o erro. Regra: `verdade/integracoes/core.md`.',
  ''
].join('\n')
const retirarNatureza = (para, lerPagina, regra = 'foi-para-a-verdade') =>
  L2.problemasDeRetirada({
    caminho: 'docs/.IA/ARMADILHAS.md',
    antes: PAG_NATUREZA(ITEM_NATUREZA),
    depois: PAG_NATUREZA('').trimEnd() + '\n',
    declarados: [{ pagina: 'ARMADILHAS.md', titulo: 'Natureza com variante (`5102.2`) manda a calculadora recusar', regra, para }],
    existePagina: () => true,
    lerPagina
  })

verificar('PODA SEM PERDA: nomesDeCodigo pega o que está entre crases (3+ caracteres, não só número), sem repetir e sem o `()`', () => {
  assert(L2.nomesDeCodigo(ITEM_NATUREZA).join('|') === 'nfe_entsai::chamarVerificaCST|fiscal::postCalculadoraIbsCbs|formatarCFOP', L2.nomesDeCodigo(ITEM_NATUREZA).join('|'))
  assert(L2.nomesDeCodigo('`ab` e `12` e `1.5` e `Foo()` e `foo` e `a b`').join('|') === 'Foo|a b', L2.nomesDeCodigo('`ab` e `12` e `1.5` e `Foo()` e `foo` e `a b`').join('|'))
  assert(L2.nomesQueFaltam('`FormatarCFOP` e `x_y`', 'formatarcfop').join() === 'x_y', 'sem diferenciar caixa')
})

verificar('PODA SEM PERDA: item da natureza retirado para página sem `formatarCFOP` nem `chamarVerificaCST` é recusado com os dois nomes', () => {
  const p = retirarNatureza('verdade/integracoes/core.md', () => PAGINA_DO_CORE)
  assert(p.length === 1 && p[0].includes('`formatarCFOP`') && p[0].includes('`nfe_entsai::chamarVerificaCST`') && !p[0].includes('postCalculadoraIbsCbs`,') && /ENCURTADO/.test(p[0]) && /verdade\/integracoes\/core\.md/.test(p[0]), JSON.stringify(p))
  // a página que traz os nomes deixa tirar inteiro
  assert(retirarNatureza('verdade/integracoes/core.md', () => `${PAGINA_DO_CORE}\n\`nfe_entsai::chamarVerificaCST\` descarta o erro; não use \`FormatarCFOP\`.`).length === 0, 'com os nomes passa')
  // sem a função (o documentador de fundo) a conferência dos nomes não roda
  assert(retirarNatureza('verdade/integracoes/core.md', undefined).length === 0, 'sem lerPagina não confere')
})

verificar('PODA SEM PERDA: o mesmo item ENCURTADO (com os nomes) passa e aparece em `encurtados`; encurtado sem os nomes é recusado', () => {
  const antes = PAG_NATUREZA(ITEM_NATUREZA)
  const depois = PAG_NATUREZA(ENCURTADO_NATUREZA)
  const lerPagina = (c) => (c === 'verdade/integracoes/core.md' ? PAGINA_DO_CORE : null)
  const base = { caminho: 'docs/.IA/ARMADILHAS.md', antes, depois, declarados: [], existePagina: () => true, lerPagina }
  assert(L2.problemasDeRetirada(base).length === 0, JSON.stringify(L2.problemasDeRetirada(base)))
  const e = L2.encurtadosDaPagina({ antes, depois })
  assert(e.length === 1 && e[0].titulo.startsWith('Natureza') && e[0].linhasAntes === 3 && e[0].linhasDepois === 1 && e[0].para === 'verdade/integracoes/core.md', JSON.stringify(e))
  const r = L2.retiradoDaPagina({ caminho: 'docs/.IA/ARMADILHAS.md', prefixoIA: 'docs/.IA', antes, depois, declarados: [] })
  assert(r.itens.length === 0 && r.encurtados.length === 1 && r.encurtados[0].para === 'verdade/integracoes/core.md', JSON.stringify(r))
  // encurtado que perdeu `formatarCFOP`, com a página sem ele: recusado
  const sem = L2.problemasDeRetirada({ ...base, depois: PAG_NATUREZA(ENCURTADO_NATUREZA.replace('não use `formatarCFOP`, que mantém a variante; ', '')) })
  assert(sem.length === 1 && sem[0].includes('`formatarCFOP`') && /encurtado/.test(sem[0]) && !sem[0].includes('chamarVerificaCST'), JSON.stringify(sem))
  // mas se a PÁGINA apontada tem o nome, basta
  assert(L2.problemasDeRetirada({ ...base, depois: PAG_NATUREZA(ENCURTADO_NATUREZA.replace('não use `formatarCFOP`, que mantém a variante; ', '')), lerPagina: () => `${PAGINA_DO_CORE} formatarCFOP` }).length === 0, 'nome na página apontada')
  // página apontada que não existe
  const naoExiste = L2.problemasDeRetirada({ ...base, lerPagina: () => null })
  assert(naoExiste.length === 1 && /não existe/.test(naoExiste[0]), JSON.stringify(naoExiste))
})

verificar('PODA SEM PERDA: encurtado só conta com corpo que perdeu MAIS da metade e que cita verdade/ ou decisoes/; ARMADILHAS só', () => {
  const longo = (corpo) => `# A\n\n## Item\n${corpo}\n`
  const antes = longo('l1\nl2\nl3\nl4')
  assert(L2.encurtadosDaPagina({ antes, depois: longo('Regra: `verdade/a.md`.\nl2') }).length === 0, 'metade exata não conta')
  assert(L2.encurtadosDaPagina({ antes, depois: longo('Regra: `verdade/a.md`.') }).length === 1, 'um quarto conta')
  assert(L2.encurtadosDaPagina({ antes, depois: longo('Regra: `decisoes/0001.md`.') })[0].para === 'decisoes/0001.md', 'decisoes')
  assert(L2.encurtadosDaPagina({ antes, depois: longo('so um resumo') }).length === 0, 'sem ponteiro não conta')
  // item de UMA linha longa: conta pela metade dos caracteres
  assert(L2.encurtadosDaPagina({ antes: longo(`Sintoma: ${'x'.repeat(200)}.`), depois: longo('Como evitar: y. Regra: `verdade/a.md`.') }).length === 1, 'metade dos caracteres')
  assert(L2.retiradoDaPagina({ caminho: 'docs/.IA/verdade/x.md', prefixoIA: 'docs/.IA', antes, depois: longo('Regra: `verdade/a.md`.'), declarados: [] }).encurtados.length === 0, 'só o ARMADILHAS')
})

verificar('PODA SEM PERDA: `juntado` cujo item absorvedor não tem um nome do absorvido é recusado; `teste-pega` e `ficou-falso` não exigem nomes', () => {
  const absorvido = '## A fila\nSintoma: a fila trava. Como evitar: use `Fila::drenar` e não `Fila::limpar`.\n'
  const antes = `# Armadilhas\n\n${absorvido}\n## A fila geral\nSintoma: trava. Como evitar: use \`Fila::drenar\`.\n`
  const depois = '# Armadilhas\n\n## A fila geral\nSintoma: trava. Como evitar: use `Fila::drenar`.\n'
  const chamar = (regra, para) => L2.problemasDeRetirada({ caminho: 'docs/.IA/ARMADILHAS.md', antes, depois, declarados: [{ titulo: 'A fila', regra, para }], existePagina: () => true, lerPagina: () => '' })
  const j = chamar('juntado', 'A fila geral')
  assert(j.length === 1 && j[0].includes('`Fila::limpar`') && !j[0].includes('Fila::drenar`,') && /A fila geral/.test(j[0]), JSON.stringify(j))
  assert(chamar('teste-pega', 'tests/FilaTest.php').length === 0 && chamar('ficou-falso', 'src/fila.ts').length === 0, 'teste-pega e ficou-falso não exigem nomes')
  const ok = L2.problemasDeRetirada({ caminho: 'docs/.IA/ARMADILHAS.md', antes, depois: depois.replace('use `Fila::drenar`.', 'use `Fila::drenar`, nunca `fila::LIMPAR`.'), declarados: [{ titulo: 'A fila', regra: 'juntado', para: 'A fila geral' }], existePagina: () => true, lerPagina: () => '' })
  assert(ok.length === 0, JSON.stringify(ok))
})

verificar('PODA SEM PERDA: o conselho geral do aviso longo (`classeExtra`) não pode sair para uma página que só cita o caso específico', () => {
  const item = '## Aviso longo no `notifica` é cortado e some sozinho\nSintoma: o aviso é cortado. Causa: o `notifica` limita a 150 px. Como evitar: ponha o essencial no começo ou passe `classeExtra = "nbloc-sem-limite"`.\n'
  const p = L2.problemasDeRetirada({ caminho: 'docs/.IA/ARMADILHAS.md', antes: `# A\n\n${item}\n## Outro\nx\n`, depois: '# A\n\n## Outro\nx\n', declarados: [{ titulo: 'Aviso longo no `notifica` é cortado e some sozinho', regra: 'foi-para-a-verdade', para: 'verdade/ui.md' }], existePagina: () => true, lerPagina: () => 'O aviso de CNPJ é cortado e some.' })
  assert(p.length === 1 && p[0].includes('`classeExtra = "nbloc-sem-limite"`') && p[0].includes('`notifica`'), JSON.stringify(p))
})

console.log(falhou ? `\nFALHOU: ${falhou} caso(s)` : '\nOK: a conferência das bases mede teto (arquivo acima do teto tem de terminar menor), poda grande, ponteiros novos quebrados e ADR reescrita')
process.exit(falhou ? 1 : 0)
