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

console.log(falhou ? `\nFALHOU: ${falhou} caso(s)` : '\nOK: a conferência das bases mede teto (arquivo acima do teto tem de terminar menor), poda grande, ponteiros novos quebrados e ADR reescrita')
process.exit(falhou ? 1 : 0)
