#!/usr/bin/env node
/**
 * O BENCHMARK do método (2026-09-01) — a régua fixa.
 *
 * A suíte de evals (`npm run eval`) responde **"quebrou?"**: quatro casos
 * binários, passa ou não passa. Este responde **"está evoluindo?"**, e para
 * isso a medida é contínua — custo, duração, quantas vezes ela precisou do
 * Jean, e se o gabarito passou.
 *
 * ## Por que uma rodada não vale nada
 *
 * Não é teoria, é o dado do dia em que isto foi escrito: o mesmo caso, mesma
 * metodologia, mesmo modelo, variou **39% no custo** entre execuções (o caso
 * `review-defeito` foi de US$ 0,80 a 1,11; o `gate`, de 1,11 a 1,35). Uma
 * rodada antes e uma depois de mexer no método enterraria qualquer melhora
 * abaixo disso no ruído — e, pior, faria acreditar no número.
 *
 * Por isso o padrão é **n = 3**, e o que se reporta é **mediana e faixa**,
 * nunca o ponto. O preço disso (uns US$ 10 por medição) é o que define a
 * cadência: benchmark não roda a cada edição, roda quando a mudança é grande o
 * bastante para valer a pergunta.
 *
 * ## O que fica em disco
 *
 * Cada rodada deixa uma **branch** no projeto do benchmark, saída sempre do
 * mesmo commit `base`. Comparar métrica é fácil; `git diff bench/A bench/B`
 * mostra se o ARTEFATO ficou melhor, que é o que nenhuma métrica captura.
 *
 * E cada rodada acrescenta uma linha em `evals/bench/historico.jsonl` com o
 * sha256 da metodologia testada. É esse arquivo que vira a curva — e é o sha
 * que impede duas medições de serem comparadas medindo versões diferentes do
 * contrato sem ninguém notar.
 *
 *   npm run bench                 três rodadas
 *   npm run bench -- --n 5        cinco
 *   npm run bench -- --nota "..."  carimba o motivo desta medição
 */
import { execFile, execFileSync } from 'child_process'
import { appendFileSync, readdirSync, readFileSync, existsSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
function arg(nome, padrao) {
  const i = process.argv.indexOf(`--${nome}`)
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : padrao
}

/**
 * QUAL RÉGUA RODAR — e por que virou família em vez de par (2026-09-05).
 *
 * Eram duas, escolhidas por uma flag booleana. A decisão do Jean que fez isso
 * mudar: **a suíte de todo dia tem de ser simples, completa e direta — o mínimo
 * para validar que tudo está funcionando** —, e o nível se sobe quando for
 * preciso, principalmente para medir desempenho.
 *
 * O que forçou a decisão foi um caso caro passando a morar no lugar barato: o
 * `pedido-nao-para-no-caminho` custa mais que os outros oito juntos, porque
 * exercita duas atividades inteiras. Ele guarda um achado que custou US$ 23 a
 * descobrir e merece existir; o que ele não pode é cobrar isso em toda rodada
 * de regressão. Régua é instrumento de medição, roda quando se quer medir.
 *
 * Qualquer pasta em `evals/` com um `tarefa.json` é uma régua, e cada uma tem
 * histórico próprio — misturar séries num arquivo só faria a curva comparar
 * réguas diferentes, o mesmo erro que o sha da metodologia existe para impedir.
 *
 *   npm run bench                              a régua simples (o piso)
 *   npm run bench -- --complexo                a que atravessa camadas (o teto)
 *   npm run bench -- --tarefa <pasta>          qualquer outra
 */
const QUAL = arg('tarefa', process.argv.includes('--complexo') ? 'bench-complexo' : 'bench')
const TAREFA = join(RAIZ, 'evals', QUAL, 'tarefa.json')
const HISTORICO = join(RAIZ, 'evals', QUAL, 'historico.jsonl')
const HOST = process.env.MIKOSHI_EVAL_HOST || 'mikoshi'

if (!existsSync(TAREFA)) {
  const reguas = readdirSync(join(RAIZ, 'evals'), { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(RAIZ, 'evals', d.name, 'tarefa.json')))
    .map((d) => d.name)
  console.error(`não achei evals/${QUAL}/tarefa.json — réguas disponíveis: ${reguas.join(', ')}`)
  process.exit(1)
}

function conduzir(caso) {
  return new Promise((resolver) => {
    const filho = execFile(
      'ssh',
      ['-o', 'BatchMode=yes', HOST, 'node ~/mikoshi-ponte/rodar-eval.mjs'],
      { maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        const linha = stdout.trim().split('\n').filter(Boolean).pop()
        try {
          resolver(JSON.parse(linha))
        } catch {
          resolver({ erro: `condutor sem resultado: ${String(err || '')} ${stderr.slice(-600)}` })
        }
      }
    )
    filho.stdin.end(`${JSON.stringify(caso)}\n`)
  })
}

/** Mediana e faixa — o ponto isolado mente, ver o cabeçalho. */
function resumir(valores) {
  const v = valores.filter((x) => typeof x === 'number').sort((a, b) => a - b)
  if (!v.length) return null
  const meio = Math.floor(v.length / 2)
  const mediana = v.length % 2 ? v[meio] : (v[meio - 1] + v[meio]) / 2
  return { mediana, min: v[0], max: v[v.length - 1], n: v.length }
}

function linhaMetrica(rotulo, r, casas = 2, sufixo = '') {
  if (!r) return `  ${rotulo}: —`
  const f = (x) => (casas ? x.toFixed(casas) : String(Math.round(x)))
  const faixa = r.min === r.max ? '' : `  \x1b[90m(${f(r.min)} – ${f(r.max)})\x1b[0m`
  return `  ${rotulo}: ${f(r.mediana)}${sufixo}${faixa}`
}

async function principal() {
  /**
   * O n PADRÃO DEPENDE DA PERGUNTA (decisão do Jean, 2026-09-07).
   *
   * `n = 3` nasceu de um dado real: o mesmo caso variou 39% no custo entre
   * execuções, e uma rodada antes e outra depois de mexer no método enterraria
   * qualquer melhora abaixo disso no ruído. Isso continua valendo para as
   * réguas que medem MÉTODO.
   *
   * A régua simples deixou de medir método — seis medições, todas com faixas
   * sobrepostas, sempre 3 fases, sempre 3/3 (ver o cabeçalho de
   * `evals/bench/tarefa.json`). Ela virou o teste de FUMAÇA do encanamento, e
   * para fumaça mediana não quer dizer nada: passou ou não passou. Uma rodada
   * custa ~US$ 1,30 em 6 minutos, o que a torna barata o bastante para rodar
   * depois de todo deploy — que é justamente o uso que ela ganhou.
   */
  const n = Number(arg('n', QUAL === 'bench' ? '1' : '3'))
  const nota = arg('nota', '')
  const tarefa = JSON.parse(readFileSync(TAREFA, 'utf8'))
  tarefa.nome = QUAL

  execFileSync(
    'scp',
    ['-o', 'BatchMode=yes', join(RAIZ, 'ponte', 'rodar-eval.mjs'), `${HOST}:~/mikoshi-ponte/`],
    { stdio: 'ignore' }
  )

  // O carimbo vem do relógio LOCAL e entra no nome da branch: o condutor roda na
  // VPS e não pode inventar horário próprio, senão duas rodadas do mesmo minuto
  // se sobrescreveriam.
  const agora = new Date()
  const p = (x) => String(x).padStart(2, '0')
  const carimbo = `${agora.getFullYear()}${p(agora.getMonth() + 1)}${p(agora.getDate())}-${p(agora.getHours())}${p(agora.getMinutes())}`

  console.log(`\x1b[1mbenchmark\x1b[0m — ${tarefa.titulo}`)
  console.log(`\x1b[90m${n} rodada(s); a mediana é o número, a faixa é o ruído\x1b[0m\n`)

  const rodadas = []
  for (let i = 1; i <= n; i++) {
    process.stdout.write(`  rodada ${i}/${n} … `)
    const caso = { ...tarefa, bench: { ...tarefa.bench, carimbo: `${carimbo}-${i}` } }
    const r = await conduzir(caso)
    if (r.erro) {
      console.log(`\x1b[31mERRO\x1b[0m ${r.erro}`)
      continue
    }
    if (r.completa === false) {
      // Rodada morta nao entra na serie — ver `completa` no condutor.
      // Descartar e mais honesto que gravar com ressalva: quem le a curva
      // daqui a meses nao vai reler a nota de cada ponto.
      console.log('INTERROMPIDA — descartada da medicao')
      continue
    }
    // O aceite e o juiz que a tarefa nao ve; mostrar os dois separados e o que
    // distingue "os testes passam" de "a coisa funciona".
    const detalhe = r.veredito?.aceite
      ? ` (suite ${r.veredito.suite ? 'ok' : 'FALHOU'}, aceite ${r.veredito.aceite.passou ? 'ok' : 'FALHOU'})`
      : ''
    const ok = r.veredito?.passou
    console.log(
      `${ok ? '\x1b[32mgabarito ok\x1b[0m' : '\x1b[31mgabarito FALHOU\x1b[0m'} ` +
        `\x1b[90m${detalhe} ${r.duracaoS}s · US$ ${(r.custoUsd ?? 0).toFixed(2)} · ${r.branch}\x1b[0m`
    )
    rodadas.push(r)
  }

  /**
   * O JUIZ — depois de todas as rodadas, e SÓ na régua complexa.
   *
   * Depois, e não durante: dentro do laço ele entraria no relógio da rodada e o
   * custo dele se misturaria ao custo medido. Só na complexa porque é lá que a
   * trajetória é longa o bastante para haver o que julgar — na tarefa simples
   * três fases em série não deixam margem para caminho errado.
   *
   * Sob `--juiz` porque bench de rotina não deve pagar julgamento: a nota é para
   * quando a pergunta é "o método está sendo seguido?", não a cada medição.
   */
  const juizes = []
  if (process.argv.includes('--juiz') && QUAL === 'bench-complexo' && rodadas.length) {
    const { buscarJsonl, julgarTrajetoria } = await import('./juiz-trajetoria.mjs')
    for (const r of rodadas) {
      process.stdout.write('\n  juiz de trajetoria … ')
      const texto = r.jsonl ? buscarJsonl(HOST, r.jsonl) : { erro: 'a rodada nao informou o jsonl' }
      if (typeof texto !== 'string') {
        console.log(`\x1b[31mnao consegui trazer o jsonl\x1b[0m \x1b[90m${texto.erro}\x1b[0m`)
        continue
      }
      const v = await julgarTrajetoria(texto)
      if (v.erro) {
        // Juiz que falha não derruba a medição: a rodada já foi paga e o que ela
        // mede continua valendo sem a nota.
        console.log(`\x1b[31mfalhou\x1b[0m \x1b[90m${v.erro}\x1b[0m`)
        continue
      }
      console.log(`\x1b[1m${v.total}/10\x1b[0m \x1b[90m(US$ ${v.custoUsd.toFixed(2)}, rubrica ${v.rubricaSha})\x1b[0m`)
      for (const it of v.itens) console.log(`\x1b[90m      ${it.id}. ${it.nota}/2 — ${it.porque}\x1b[0m`)
      if (v.totalDeclarado !== undefined) {
        console.log(`\x1b[90m      (o juiz declarou ${v.totalDeclarado}; vale a soma dos itens)\x1b[0m`)
      }
      juizes.push(v)
    }
  }

  if (rodadas.length < n) {
    // Uma serie so vale com o n que ela promete: gravar 1 de 3 como se fosse
    // medicao foi exatamente o que sujou o historico em 2026-09-01.
    console.log(`
${rodadas.length} de ${n} rodadas completaram — medicao NAO registrada.`)
    process.exit(1)
  }

  const passou = rodadas.filter((r) => r.veredito?.passou).length
  const metodologia = rodadas[0].contratos?.['metodologia.md'] ?? '?'
  console.log(`\n\x1b[1mmedição\x1b[0m  \x1b[90mmetodologia ${metodologia}\x1b[0m`)
  console.log(`  gabarito: ${passou}/${rodadas.length} rodadas passaram`)
  console.log(linhaMetrica('custo', resumir(rodadas.map((r) => r.custoUsd)), 2, ' USD'))
  console.log(linhaMetrica('duração', resumir(rodadas.map((r) => r.duracaoS)), 0, ' s'))
  console.log(linhaMetrica('chamadas', resumir(rodadas.map((r) => (r.ferramentas ?? []).length)), 0))
  console.log(linhaMetrica('fases', resumir(rodadas.map((r) => (r.atividade?.fases ?? []).length)), 0))
  console.log(
    linhaMetrica('perguntas abertas ao Jean', resumir(rodadas.map((r) => r.perguntasAbertas)), 0)
  )
  console.log(linhaMetrica('idas ao gate', resumir(rodadas.map((r) => r.perguntasGate)), 0))

  /**
   * O PERFIL DO CICLO — o que custo e tempo nao dizem.
   *
   * Uma rodada barata pode ter pulado o review; uma cara pode ter julgado tres
   * fases sem olhar evidencia. Estes numeros saem do proprio fluxo de eventos,
   * entao nao ha como a sessao "dizer" que seguiu o metodo sem ter seguido.
   */
  const perfis = rodadas.map((r) => r.perfil ?? {})
  const md = (campo) => resumir(perfis.map((p) => p[campo]))
  console.log('')
  console.log('perfil do ciclo')
  const comecos = [...new Set(perfis.map((p) => p.comecouPor))].join(', ')
  const specOk = perfis.filter((p) => p.specAntesDoPlano === true).length
  console.log(`  comecou por: ${comecos}`)
  console.log(`  SPEC antes do plano: ${specOk}/${perfis.length}`)
  console.log(`  review aconteceu: ${perfis.filter((p) => (p.revisoes ?? 0) > 0).length}/${perfis.length}`)
  console.log(`  concluiu: ${perfis.filter((p) => p.concluiu).length}/${perfis.length}`)
  console.log(linhaMetrica('evidencia por veredito', md('evidenciaPorVeredito'), 1))
  console.log(linhaMetrica('revisoes do plano', md('revisoesDoPlano'), 0))
  console.log(linhaMetrica('fases acrescentadas', md('fasesAcrescentadas'), 0))
  console.log(linhaMetrica('execucoes em paralelo', md('execucoesEmParalelo'), 0))
  console.log(linhaMetrica('fases acrescentadas (reais)', md('fasesAcrescentadasReais'), 0))
  console.log(linhaMetrica('retrabalho de fase', md('retrabalho'), 0))
  console.log(linhaMetrica('tempo ate o gate', md('tempoAteGateS'), 0, ' s'))

  /**
   * MODELO POR FASE — o item 8 do contrato, que ate 2026-09-05 nao era medido.
   *
   * "Escolha por fase, nao por atividade" nao deixa rastro em arquivo nenhum: a
   * rodada que roda tudo em sonnet e a que pesou cada fase produzem o mesmo
   * artefato, e so o custo diverge — depois, e sem endereco. Um numero e a lista
   * do que foi usado: 1 modelo distinto significa que ela escolheu uma vez, no
   * comeco, e repetiu.
   */
  const modelosNasFases = [...new Set(perfis.flatMap((p) => Object.values(p.modelosPorFase ?? {})))]
  console.log(linhaMetrica('modelos distintos nas fases', md('modelosDistintos'), 0))
  if (modelosNasFases.length) {
    console.log(`  modelos usados nas fases: ${modelosNasFases.join(', ')}`)
  }

  /**
   * ONDE O DINHEIRO E O TEMPO FORAM — o "item C" (docs/G8 §6.12).
   *
   * Condução é a arquiteta pensando: ler o projeto, planejar, julgar evidência.
   * Filhas é trabalho acontecendo: executor e revisor. Na tarefa simples a razão
   * deu perto de 5:1 — cinco dólares de pensamento para cada dólar de trabalho.
   * Pode estar certo (planejar bem é o que faz a fase sair barata) ou pode ser
   * ela relendo o que já sabe. O número sozinho não decide; a série decide.
   *
   * Calculada POR RODADA e depois resumida, nunca dividindo as duas medianas —
   * mediana de razão e razão de medianas não são a mesma coisa, e a segunda
   * esconde a rodada anômala que é justamente a interessante.
   */
  const razoes = perfis
    .map((p) => (p.custoFilhasUsd > 0 ? p.custoConducaoUsd / p.custoFilhasUsd : null))
    .filter((x) => x !== null)
  console.log(linhaMetrica('custo da conducao', md('custoConducaoUsd'), 2, ' USD'))
  console.log(linhaMetrica('custo das filhas', md('custoFilhasUsd'), 2, ' USD'))
  console.log(linhaMetrica('razao conducao:filhas', resumir(razoes), 2, ' : 1'))
  console.log(linhaMetrica('tempo em fases', md('tempoEmFasesS'), 0, ' s'))
  console.log(linhaMetrica('tempo fora de fases', md('tempoForaDeFasesS'), 0, ' s'))
  // O maior buraco entre dois eventos, e o que veio antes dele. O número sem o
  // lugar nao aciona nada: "38 min de silencio" e alarme, "38 min de silencio
  // depois de executar_fase" e um endereco.
  const silencios = perfis.map((p) => p.maiorSilencioApos).filter(Boolean)
  console.log(linhaMetrica('maior silencio', md('maiorSilencioS'), 0, ' s'))
  if (silencios.length) console.log(`  silencio depois de: ${[...new Set(silencios)].join(', ')}`)

  const registro = {
    em: agora.toISOString(),
    nota,
    metodologia,
    // A outra metade do que dirige o comportamento: o contrato diz o método, o
    // bundle traz as travas e as descrições das ferramentas. Duas rodadas com o
    // mesmo sha de contrato podiam ter código diferente e a série não sabia.
    bundle: rodadas[0].bundleSha ?? null,
    modelo: rodadas[0].modelo || '(padrão da ponte)',
    n: rodadas.length,
    gabaritoOk: passou,
    branches: rodadas.map((r) => r.branch),
    custo: resumir(rodadas.map((r) => r.custoUsd)),
    duracaoS: resumir(rodadas.map((r) => r.duracaoS)),
    chamadas: resumir(rodadas.map((r) => (r.ferramentas ?? []).length)),
    fases: resumir(rodadas.map((r) => (r.atividade?.fases ?? []).length)),
    perguntasAbertas: resumir(rodadas.map((r) => r.perguntasAbertas)),
    perguntasGate: resumir(rodadas.map((r) => r.perguntasGate)),
    perfil: {
      comecouPor: [...new Set(perfis.map((p) => p.comecouPor))],
      specAntesDoPlano: specOk,
      revisou: perfis.filter((p) => (p.revisoes ?? 0) > 0).length,
      concluiu: perfis.filter((p) => p.concluiu).length,
      evidenciaPorVeredito: md('evidenciaPorVeredito'),
      revisoesDoPlano: md('revisoesDoPlano'),
      fasesAcrescentadas: md('fasesAcrescentadas'),
      fasesAcrescentadasReais: md('fasesAcrescentadasReais'),
      retrabalho: md('retrabalho'),
      execucoesEmParalelo: md('execucoesEmParalelo'),
      tempoAteGateS: md('tempoAteGateS'),
      modelosDistintos: md('modelosDistintos'),
      modelosNasFases,
      custoConducaoUsd: md('custoConducaoUsd'),
      custoFilhasUsd: md('custoFilhasUsd'),
      razaoConducaoFilhas: resumir(razoes),
      tempoEmFasesS: md('tempoEmFasesS'),
      tempoForaDeFasesS: md('tempoForaDeFasesS'),
      maiorSilencioS: md('maiorSilencioS'),
      maiorSilencioApos: [...new Set(silencios)]
    },
    // AO LADO, NUNCA SOMADO. O juiz mede se o método foi seguido; o custo mede
    // o que a rodada consumiu. Somar o custo do julgamento ao custo medido
    // faria a régua engordar sozinha a cada vez que a gente resolvesse olhar
    // melhor — e a série pararia de comparar rodadas, passando a comparar
    // quanto a gente investigou cada uma.
    ...(juizes.length
      ? {
          juiz: {
            total: resumir(juizes.map((j) => j.total)),
            rubricaSha: juizes[0].rubricaSha,
            modelo: juizes[0].modelo,
            custoUsd: Number(juizes.reduce((s, j) => s + j.custoUsd, 0).toFixed(4)),
            itens: juizes.map((j) => j.itens)
          }
        }
      : {})
  }
  appendFileSync(HISTORICO, `${JSON.stringify(registro)}\n`, 'utf8')
  console.log(`\n\x1b[90mregistrado em evals/${QUAL}/historico.jsonl${existsSync(HISTORICO) ? '' : ''}\x1b[0m`)
  /**
   * COMPARAR O ARTEFATO, e não só a métrica — com o comando pronto.
   *
   * Esta linha existia desde a primeira régua e nunca foi usada nenhuma vez.
   * Dois motivos, e o segundo é constrangedor: ela mandava preencher `<a>` e
   * `<b>` à mão, e apontava para `~/bench/projeto` **fixo** — então na régua
   * complexa e na do compromisso ela indicava a pasta errada. Afordância que
   * ninguém exerce costuma estar quebrada, e estava.
   *
   * Agora sai o comando completo, com o caminho certo e as duas últimas
   * branches preenchidas. Comparar métrica é fácil; ver se o ARTEFATO ficou
   * melhor entre duas versões do contrato é o que nenhuma métrica captura — e
   * só acontece se for um copiar-e-colar.
   */
  const anteriores = existsSync(HISTORICO)
    ? readFileSync(HISTORICO, 'utf8')
        .trim()
        .split('\n')
        .map((l) => {
          try {
            return JSON.parse(l)
          } catch {
            return null
          }
        })
        .filter(Boolean)
    : []
  const branchesAnteriores = anteriores.at(-2)?.branches ?? []
  if (branchesAnteriores.length) {
    console.log(
      `\x1b[90mcomparar o artefato com a medição anterior:\n  ssh ${HOST} git -C '${tarefa.bench.home}/projeto' diff ${branchesAnteriores[0]} ${rodadas[0].branch}\x1b[0m`
    )
  }
}

principal()
