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
import { appendFileSync, readFileSync, existsSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
/**
 * Qual regua rodar. Sao duas de proposito:
 *
 * - `bench` — a tarefa SIMPLES (uma funcao). Mede o piso: pega regressao
 *   grosseira, roda barato, e ja era atomica, entao decisao de metodo quase nao
 *   aparece nela.
 * - `bench-complexo` — atravessa as quatro camadas, tem a resposta escrita na
 *   `.IA` do projeto e um aceite que a suite nao cobre. Mede o teto, que e onde
 *   o metodo decide.
 *
 * A medicao da atomicidade mostrou por que as duas precisam existir: na tarefa
 * simples nada mudou, porque nao havia o que cortar.
 *
 * **Cada uma tem historico proprio.** Misturar as duas series num arquivo so
 * faria a curva comparar reguas diferentes — o mesmo erro que o sha da
 * metodologia existe para impedir, noutra dimensao.
 */
const QUAL = process.argv.includes('--complexo') ? 'bench-complexo' : 'bench'
const TAREFA = join(RAIZ, 'evals', QUAL, 'tarefa.json')
const HISTORICO = join(RAIZ, 'evals', QUAL, 'historico.jsonl')
const HOST = process.env.MIKOSHI_EVAL_HOST || 'mikoshi'

function arg(nome, padrao) {
  const i = process.argv.indexOf(`--${nome}`)
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : padrao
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
  const n = Number(arg('n', '3'))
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
  console.log(linhaMetrica('tempo ate o gate', md('tempoAteGateS'), 0, ' s'))
  console.log(linhaMetrica('custo da conducao', md('custoConducaoUsd'), 2, ' USD'))
  console.log(linhaMetrica('custo das filhas', md('custoFilhasUsd'), 2, ' USD'))

  const registro = {
    em: agora.toISOString(),
    nota,
    metodologia,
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
      execucoesEmParalelo: md('execucoesEmParalelo'),
      tempoAteGateS: md('tempoAteGateS'),
      custoConducaoUsd: md('custoConducaoUsd'),
      custoFilhasUsd: md('custoFilhasUsd')
    }
  }
  appendFileSync(HISTORICO, `${JSON.stringify(registro)}\n`, 'utf8')
  console.log(`\n\x1b[90mregistrado em evals/${QUAL}/historico.jsonl${existsSync(HISTORICO) ? '' : ''}\x1b[0m`)
  console.log(
    `\x1b[90mcomparar artefatos: ssh ${HOST} git -C '~/bench/projeto' diff bench/<a> bench/<b>\x1b[0m`
  )
}

principal()
