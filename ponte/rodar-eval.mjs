#!/usr/bin/env node
/**
 * O CONDUTOR de um caso de eval, rodando na VPS (nível 1 do plano de
 * 2026-08-31, docs/G8-MIKOSHI-SERVIDOR.md).
 *
 * O que ele testa não é código: é a **metodologia**. Um caso monta um mundo
 * conhecido, entrega um pedido à arquiteta de verdade — mesma ponte, mesmo
 * tmux, mesmo contrato vivo —, responde ao gate como o Jean responderia, e
 * devolve um relatório do que aconteceu. Quem julga o relatório é o runner do
 * lado do repositório (`scripts/rodar-evals.mjs`), porque a asserção é a parte
 * que precisa ser lida, versionada e discutida.
 *
 * ## Por que o condutor mora AQUI e não no Windows
 *
 * Responder ao gate é um laço de arquivo com resolução de segundos. Feito por
 * `ssh` a cada tique, seriam centenas de conexões por caso e uma janela de
 * corrida a cada uma. Aqui é `fs` local. O Windows manda o caso e recebe o
 * resultado: duas travessias de rede, não duzentas.
 *
 * ## O isolamento, que não é zelo
 *
 * Cada caso roda com um `home` PRÓPRIO (`~/eval/<caso>`), e isso resolve três
 * coisas de uma vez:
 *
 *  1. **O vigia não enxerga.** Ele varre `~/atividades/`; a atividade do eval
 *     nasce em `~/eval/<caso>/atividades/`. Sem isso, o cron tentaria retomar
 *     um teste no meio — e o teste mediria o vigia, não o método.
 *  2. **O chão do envelope aperta sozinho.** A raiz vira `~/eval/<caso>`, então
 *     um caso não alcança o projeto de outro nem o `~/mikoshi-ponte`.
 *  3. **Chave de sessão própria** (`arq-eval-<caso>`). É a lição direta do
 *     acidente de 2026-08-31, quando dois agentes usaram a mesma chave e um
 *     apagou o fluxo de eventos do outro: coordenação por boa vontade não
 *     segura; nome distinto segura.
 *
 * O preço do `home` próprio é que a `metodologia.md` viva não é lida de lá — o
 * `carregarContratos` procura em `<home>/metodologia.md`. Então ela é COPIADA
 * para dentro do caso na montagem, e o resultado carrega o sha256 do que foi
 * copiado. O eval testa uma versão identificável do contrato, e não "o que
 * estivesse lá naquele minuto".
 */
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

const HOME = process.env.HOME || '/home/jean'
const BASE = join(HOME, 'mikoshi-ponte')
const SESSOES = join(BASE, 'sessoes')
const RAIZ_EVAL = join(HOME, 'eval')

/** De quanto em quanto tempo olhamos a pergunta e o tmux. */
const TIQUE_MS = 1500

function sh(cmd, cwd) {
  try {
    return execFileSync('/bin/sh', ['-c', cmd], { cwd, encoding: 'utf8' }).trim()
  } catch (err) {
    return String(err?.stdout || '') + String(err?.stderr || '')
  }
}

function tmuxVivo(nome) {
  try {
    execFileSync('tmux', ['has-session', '-t', nome], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function lerJson(caminho) {
  try {
    return JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    return null
  }
}

function sha(texto) {
  return createHash('sha256').update(texto).digest('hex').slice(0, 12)
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Monta o mundo do caso do zero, sempre.
 *
 * Apagar e recriar em vez de reaproveitar: um eval que herda sujeira da rodada
 * anterior passa a medir a sujeira. É a mesma razão de o `git init` ser feito
 * aqui e não pressuposto.
 */
/**
 * O modo BENCHMARK (2026-09-01): o mesmo condutor, com o mundo montado de outro
 * jeito.
 *
 * Os quatro casos de eval respondem "quebrou?" e por isso nascem do zero toda
 * vez. O benchmark responde "está evoluindo?", e para isso precisa do
 * contrário: **um projeto que PERSISTE**, onde cada rodada deixa uma branch com
 * o que ela produziu. Comparar métrica é fácil; comparar o artefato entre duas
 * versões da metodologia (`git diff bench/A bench/B`) é o que nenhuma métrica
 * captura.
 *
 * A trava que faz isso valer: **toda branch sai do MESMO commit base**, e a
 * árvore é resetada antes de cada rodada. Se as rodadas se acumulassem, a de
 * número 5 começaria vendo o trabalho da 4, a tarefa mudaria de dificuldade e a
 * comparação morreria em silêncio. A branch é a SAÍDA, nunca a entrada.
 *
 * `~/bench/atividades` e `~/bench/backlog` também somem a cada rodada: uma
 * atividade sobrevivente de uma rodada que falhou faria a seguinte começar no
 * meio — que é um caso legítimo de eval, e ruído puro num benchmark.
 */
function montarBench(caso) {
  const home = caso.bench.home
  const projeto = join(home, 'projeto')

  // Semeadura idempotente: o projeto nasce UMA vez e vive para sempre, porque é
  // o acúmulo de branches que dá a série histórica. Recriá-lo a cada rodada
  // apagaria justamente o que se quer comparar.
  if (!existsSync(join(projeto, '.git'))) {
    mkdirSync(projeto, { recursive: true })
    for (const [rel, conteudo] of Object.entries(caso.projeto?.arquivos ?? {})) {
      const alvo = join(projeto, rel)
      mkdirSync(dirname(alvo), { recursive: true })
      writeFileSync(alvo, conteudo, 'utf8')
    }
    sh('git init -q . && git config user.email bench@mikoshi && git config user.name bench', projeto)
    const excluir = caso.projeto?.excluir ?? []
    if (excluir.length) {
      writeFileSync(join(projeto, '.git/info/exclude'), `${excluir.join('\n')}\n`, 'utf8')
    }
    // A tag `base` é o marco zero de toda rodada futura — sem ela, "sair do
    // mesmo commit" viraria "sair do que estivesse no topo".
    sh('git add -A && git commit -q -m "tarefa canonica do benchmark" && git tag -f base', projeto)
    sh(`rm -rf ${join(home, '.IA-base')} && cp -a ${join(projeto, '.IA')} ${join(home, '.IA-base')}`)
  }

  const branch = `bench/${caso.bench.carimbo}`
  sh(`git checkout -q -B ${branch} ${caso.bench.base} && git checkout -q -- . && git clean -qfd`, projeto)
  /**
   * A `.IA/` precisa de reset PRÓPRIO, e essa é a pegadinha desta etapa: ela é
   * ignorada pelo git de propósito (§0.3), então `git checkout -- .` não a
   * restaura e `git clean -fd` (sem `-x`) não a toca. Sem esta linha o
   * benchmark contamina a si mesmo pela porta dos fundos — e não é hipótese: na
   * primeira medição a arquiteta encontrou, no `.IA/state/backlog.md`, uma
   * sub-atividade deixada pela rodada anterior, e disse isso no gate ("achei
   * rastro de um ciclo anterior e escolhi ignorá-lo como resíduo"). Rodada que
   * herda estado mede o estado herdado.
   */
  const iaBase = join(home, '.IA-base')
  if (existsSync(iaBase)) {
    sh(`rm -rf ${join(projeto, '.IA')} && cp -a ${iaBase} ${join(projeto, '.IA')}`)
  }
  for (const raiz of ['atividades', 'backlog']) {
    rmSync(join(home, raiz), { recursive: true, force: true })
  }
  const contratos = {}
  for (const nome of ['metodologia.md', 'claude-especialista.md']) {
    const vivo = join(HOME, nome)
    if (!existsSync(vivo)) continue
    const texto = readFileSync(vivo, 'utf8')
    writeFileSync(join(home, nome), texto, 'utf8')
    contratos[nome] = sha(texto)
  }
  return { home, projeto, contratos, branch }
}

function montarMundo(caso) {
  if (caso.bench) return montarBench(caso)
  const home = join(RAIZ_EVAL, caso.nome)
  const projeto = join(home, 'projeto')
  rmSync(home, { recursive: true, force: true })
  mkdirSync(projeto, { recursive: true })

  for (const [rel, conteudo] of Object.entries(caso.projeto?.arquivos ?? {})) {
    const alvo = join(projeto, rel)
    mkdirSync(dirname(alvo), { recursive: true })
    writeFileSync(alvo, conteudo, 'utf8')
  }

  sh('git init -q . && git config user.email eval@mikoshi && git config user.name eval', projeto)
  // O `exclude` ANTES do primeiro commit: é ele que cria o caso "o git não vê
  // esta mudança", que é justamente o que alguns casos existem para exercitar.
  const excluir = caso.projeto?.excluir ?? []
  if (excluir.length) {
    writeFileSync(join(projeto, '.git/info/exclude'), `${excluir.join('\n')}\n`, 'utf8')
  }
  sh('git add -A && git commit -q -m "estado inicial do caso" --allow-empty', projeto)

  // Sujeira DEPOIS do commit inicial: é assim que nasce um diff para revisar.
  for (const [rel, conteudo] of Object.entries(caso.projeto?.arquivosAposCommit ?? {})) {
    const alvo = join(projeto, rel)
    mkdirSync(dirname(alvo), { recursive: true })
    writeFileSync(alvo, conteudo, 'utf8')
  }

  // Os contratos vivos, copiados para dentro do caso — ver o cabeçalho.
  const contratos = {}
  for (const nome of ['metodologia.md', 'claude-especialista.md']) {
    const vivo = join(HOME, nome)
    if (!existsSync(vivo)) continue
    const texto = readFileSync(vivo, 'utf8')
    writeFileSync(join(home, nome), texto, 'utf8')
    contratos[nome] = sha(texto)
  }

  // Atividade pré-fabricada, quando o caso começa no meio do ciclo.
  if (caso.atividade) {
    const pasta = join(home, 'atividades', caso.atividade.slug)
    mkdirSync(pasta, { recursive: true })
    const a = { ...caso.atividade, pasta, apelido: 'eval' }
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify(a, null, 2), 'utf8')
    for (const [rel, conteudo] of Object.entries(caso.atividade.arquivos ?? {})) {
      writeFileSync(join(pasta, rel), conteudo, 'utf8')
    }
  }

  return { home, projeto, contratos }
}

/** Hora do FATO quando ela existe; `null` quando a linha é de antes do carimbo. */
function horaDe(e) {
  const t = e?.em ? Date.parse(e.em) : Number.NaN
  return Number.isFinite(t) ? t : null
}

/**
 * ONDE O TEMPO FOI (2026-09-04) — o gêmeo temporal do item C.
 *
 * O custo já se separava em condução e filhas. O tempo não: havia `duracaoS` da
 * rodada inteira e mais nada, então "a rodada levou 38 minutos" não dizia se
 * foram fases trabalhando ou a arquiteta pensando entre elas. Sem isso o "está
 * demorando, é normal?" não tem resposta — e não teve, no dia em que uma rodada
 * passou de 30 minutos e ninguém sabia se era fase lenta, executor travado ou
 * MCP encunhado.
 *
 * O PAREAMENTO. Uma fase abre no `ferramenta-inicio` de `executar_fase` (o
 * número vem do `input`) ou no `paralelo-inicio` (todas as fases do lote abrem
 * no mesmo instante), e fecha no `fase-fim` que carrega aquele número. Os dois
 * caminhos etiquetam `fase` desde 2026-09-04 — antes só o paralelo etiquetava,
 * e um parser não servia para os dois.
 *
 * FASE PARALELA CONTINUA TENDO DURAÇÃO. Elas se sobrepõem no relógio, e a
 * tentação é dizer que a medição perde sentido. Não perde: o que se mede é
 * quanto durou a SESSÃO daquela fase, e é isso que responde "qual fase é a
 * cara". O que deixa de valer é SOMAR. Por isso três números e não um:
 *
 *   - `duracaoFaseS`     quanto cada fase levou, uma a uma;
 *   - `tempoEmFasesS`    a UNIÃO dos intervalos — quanto tempo houve trabalho
 *                        acontecendo, contando sobreposição uma vez só;
 *   - `tempoForaDeFasesS` o resto: pensar, observar, esperar o Jean.
 *
 * Fase que abriu e não fechou (rodada cortada pelo limite) entra como `aberta`,
 * nunca como duração zero: zero seria mentira barata sobre a fase mais cara.
 */
function intervalosDeFase(eventos, inicioMs, fimMs) {
  const abertura = new Map()
  const fechados = []
  let abertas = 0

  for (const e of eventos) {
    const t = horaDe(e)
    if (t === null) continue
    if (e.event === 'ferramenta-inicio' && e.nome === 'mcp__arquiteta__executar_fase') {
      const n = Number(e.input?.numero)
      if (Number.isFinite(n) && !abertura.has(n)) abertura.set(n, t)
    } else if (e.event === 'paralelo-inicio') {
      for (const n of e.fases || []) if (!abertura.has(Number(n))) abertura.set(Number(n), t)
    } else if (e.event === 'fase-fim' && e.fase !== undefined) {
      const n = Number(e.fase)
      const ini = abertura.get(n)
      if (ini !== undefined) {
        fechados.push({ numero: n, ini, fim: t })
        abertura.delete(n)
      }
    }
  }
  abertas = abertura.size

  const duracaoFaseS = {}
  for (const f of fechados) {
    // Fase repetida (tentativa nova) soma: o tempo da fase é tudo o que ela
    // custou, não só a última tentativa — que é a mesma lógica do custo.
    duracaoFaseS[f.numero] = (duracaoFaseS[f.numero] ?? 0) + Math.round((f.fim - f.ini) / 1000)
  }

  // União dos intervalos: ordena por início e vai fundindo o que encosta.
  const ordenados = [...fechados].sort((a, b) => a.ini - b.ini)
  let uniaoMs = 0
  let curIni = null
  let curFim = null
  for (const f of ordenados) {
    if (curIni === null) {
      curIni = f.ini
      curFim = f.fim
    } else if (f.ini <= curFim) {
      curFim = Math.max(curFim, f.fim)
    } else {
      uniaoMs += curFim - curIni
      curIni = f.ini
      curFim = f.fim
    }
  }
  if (curIni !== null) uniaoMs += curFim - curIni

  const tempoEmFasesS = Math.round(uniaoMs / 1000)
  const totalS = Math.round((fimMs - inicioMs) / 1000)
  return {
    duracaoFaseS,
    fasesAbertas: abertas,
    tempoEmFasesS,
    tempoForaDeFasesS: Math.max(0, totalS - tempoEmFasesS)
  }
}

/**
 * O MAIOR SILÊNCIO — e o lugar dele, porque número sem lugar não aciona nada.
 *
 * Duas exclusões, as duas por motivo concreto:
 *
 *  - **O `pulso` sai da série.** O vigia bate de fora a cada 5 minutos; deixá-lo
 *    entrar tetaria todo silêncio em 5 min e o número viraria constante.
 *  - **O intervalo entre uma `pergunta` e a `resposta` dela não conta.** Ali o
 *    silêncio é o Jean, não a sessão — e ele pode levar horas de propósito
 *    (`aprovar_plano` fica parada pelo tempo que for). Medir isso como travamento
 *    seria acusar o gate de ser lento por funcionar.
 */
function maiorSilencio(eventos) {
  const serie = eventos
    .filter((e) => e.event !== 'pulso' && horaDe(e) !== null)
    .map((e) => ({ ...e, t: horaDe(e) }))
    .sort((a, b) => a.t - b.t)

  let maior = 0
  let apos = null
  for (let i = 1; i < serie.length; i++) {
    const antes = serie[i - 1]
    if (antes.event === 'pergunta') continue
    const gap = serie[i].t - antes.t
    if (gap > maior) {
      maior = gap
      apos = antes.event === 'ferramenta-inicio' ? `ferramenta ${antes.nome}` : antes.event
    }
  }
  return { maiorSilencioS: Math.round(maior / 1000), maiorSilencioApos: apos }
}

/**
 * O modelo padrão das sessões que a arquiteta abre — DUPLICADO aqui, e a
 * duplicação é a escolha menos ruim (2026-09-05).
 *
 * O evento não carrega o modelo efetivo: `executar_fase`/`executar_fases` têm
 * `modelo` OPCIONAL, e omitir significa `MODELO_PADRAO` (arquiteta.ts). Quem lê
 * o JSONL de fora só vê a ausência, e precisa saber o que a ausência quer dizer.
 *
 * A alternativa — tratar "omitido" como um valor próprio — é pior de um jeito
 * concreto: uma rodada que escolheu sonnet explícito numa fase e deixou o padrão
 * na outra contaria DOIS modelos, e o `modelosDistintos >= 2` do eval passaria
 * sem ela ter escolhido nada. O falso positivo mais fácil deste número mora
 * exatamente aí.
 */
const MODELO_PADRAO_DA_FASE = 'claude-sonnet-5'

/**
 * QUAL MODELO RODOU CADA FASE (2026-09-05) — o item 8 do contrato, que até aqui
 * ninguém media.
 *
 * **De onde sai, e por que não do evento `sessao`.** O `sessao` do executor
 * carrega o modelo, mas ele NÃO atravessa a ponte: `rodarExecutor` o consome e
 * volta, de propósito (deixá-lo passar faria quem lê o JSONL achar que a sessão
 * da arquiteta trocou de id). Então a fonte é o `ferramenta-inicio` da chamada
 * que abriu a fase, onde o `input` traz o número e a escolha — e ela é melhor
 * mesmo: mede a DECISÃO da arquiteta, que é o que o item 8 cobra, e não o que a
 * ponte acabou executando.
 *
 * **Tentativa nova sobrescreve.** Uma fase repetida com modelo maior é o item 8
 * funcionando; o mapa guarda a última escolha, que é a que valeu. O efeito
 * colateral é que retrabalho com troca de modelo sozinho já produz
 * `modelosDistintos = 2` — por isso o número anda ao lado de `retrabalho`, e não
 * sozinho.
 */
function modelosDasFases(eventos) {
  const porFase = {}
  for (const e of eventos) {
    if (e.event !== 'ferramenta-inicio') continue
    const modelo = String(e.input?.modelo || MODELO_PADRAO_DA_FASE)
    if (e.nome === 'mcp__arquiteta__executar_fase') {
      const n = Number(e.input?.numero)
      if (Number.isFinite(n)) porFase[n] = modelo
    } else if (e.nome === 'mcp__arquiteta__executar_fases') {
      // Um lote paralelo escolhe UM modelo para todas — o que é informação, não
      // ruído: é a arquiteta dizendo que aquelas fases pedem o mesmo.
      for (const n of e.input?.numeros ?? []) {
        if (Number.isFinite(Number(n))) porFase[Number(n)] = modelo
      }
    }
  }
  return {
    modelosPorFase: porFase,
    modelosDistintos: new Set(Object.values(porFase)).size
  }
}

/**
 * O PERFIL DO CICLO (2026-09-04) — o que a régua não via.
 *
 * Custo, tempo e número de chamadas medem ESFORÇO. Nenhum deles diz se a
 * metodologia foi APLICADA: uma rodada barata pode ter pulado o review, e uma
 * cara pode ter julgado três fases sem olhar evidência nenhuma. O perfil extrai
 * do próprio fluxo de eventos o que o contrato exige, e cada número aqui
 * corresponde a um item dele — se um zerar, um passo do método deixou de
 * acontecer.
 *
 * Derivado, nunca declarado: sai do JSONL que já existe, e por isso não há como
 * a sessão "dizer" que seguiu o método sem ter seguido.
 */
function perfilDoCiclo(eventos, inicioMs, atividade) {
  const nomes = eventos
    .filter((e) => e.event === 'ferramenta-inicio' && String(e.nome).startsWith('mcp__arquiteta__'))
    .map((e) => String(e.nome).replace('mcp__arquiteta__', ''))
  const conta = (n) => nomes.filter((x) => x === n).length

  // A ORDEM importa tanto quanto a contagem: o contrato manda começar por
  // `estado_da_atividade` (ela pode estar retomando um ciclo em curso) e manda a
  // SPEC vir antes do plano. Fazer na ordem errada é fazer outra coisa.
  const iSpec = nomes.indexOf('registrar_atividade')
  const iPlano = nomes.indexOf('definir_fases')

  // A razão que mede "nunca confie só no resumo do executor" (item 4): quantas
  // observações de evidência crua por veredito dado. Abaixo de 1 significa que
  // alguma fase foi julgada sem ninguém ter olhado o projeto.
  const vereditos = conta('marcar_fase')
  const observacoes = conta('observar_projeto')

  const custoDe = (ev) => Number(ev.custoUsd) || 0
  const custoFilhas = eventos
    .filter((e) => e.event === 'fase-fim')
    .reduce((s, e) => s + custoDe(e), 0)
  const custoConducao = eventos
    .filter((e) => e.event === 'turno-fim')
    .reduce((s, e) => s + custoDe(e), 0)

  const primeiroGate = eventos.find((e) => e.event === 'pergunta' && e.tipo === 'gate-plano')
  const paralelos = eventos.filter((e) => e.event === 'paralelo-inicio')

  return {
    comecouPor: nomes[0] ?? null,
    specAntesDoPlano: iSpec > -1 && iPlano > -1 ? iSpec < iPlano : null,
    tempoAteGateS: primeiroGate?.em
      ? Math.round((new Date(primeiroGate.em).getTime() - inicioMs) / 1000)
      : null,
    revisoesDoPlano: conta('definir_fases'),

    vereditos,
    observacoes,
    evidenciaPorVeredito: vereditos ? Number((observacoes / vereditos).toFixed(1)) : null,
    fasesAcrescentadas: conta('acrescentar_fase'),
    subAtividades: conta('registrar_sub_atividade'),
    execucoesEmSerie: conta('executar_fase'),
    execucoesEmParalelo: conta('executar_fases'),
    maiorLoteParalelo: paralelos.reduce((m, e) => Math.max(m, (e.fases || []).length), 0),

    revisoes: conta('revisar_mudanca'),
    concluiu: conta('concluir_atividade') > 0,

    // A DERIVA MEDIDA NO PRODUTO, não na intenção. `fasesAcrescentadas` acima
    // conta CHAMADAS de `acrescentar_fase`; estas contam FASES que nasceram
    // depois do gate, pela marca `acrescentadaEm` do `atividade.json`. Uma
    // chamada pode trazer três fases, então os dois números divergem — e
    // divergir é informação, não redundância.
    fasesAcrescentadasReais: (atividade?.fases ?? []).filter((f) => f.acrescentadaEm).length,
    retrabalho: (atividade?.fases ?? []).reduce(
      (s, f) => s + Math.max(0, (f.tentativa || 1) - 1),
      0
    ),

    // Onde o dinheiro foi. Condução é a arquiteta pensando; filhas são trabalho
    // acontecendo. Proporção invertida é sinal de que ela pensou demais para o
    // tamanho do trabalho — ou delegou de menos.
    custoConducaoUsd: Number(custoConducao.toFixed(2)),
    custoFilhasUsd: Number(custoFilhas.toFixed(2)),

    // Qual modelo rodou cada fase (item 8 do contrato).
    ...modelosDasFases(eventos),

    // Onde o TEMPO foi — a mesma pergunta do custo, feita ao relógio.
    ...intervalosDeFase(eventos, inicioMs, Date.now()),
    ...maiorSilencio(eventos)
  }
}

async function rodar(caso) {
  const mundo = montarMundo(caso)
  if (mundo.erro) return { caso: caso.nome, erro: mundo.erro }
  const { home, projeto, contratos, branch } = mundo
  const chave = `arq-eval-${caso.nome}`
  const tmux = `mikoshi-${chave}`

  if (tmuxVivo(tmux)) {
    return { erro: `já existe uma sessão tmux "${tmux}" — outro eval está rodando?` }
  }

  mkdirSync(SESSOES, { recursive: true })
  for (const sufixo of ['interromper', 'resposta.json', 'pergunta.json', 'jsonl.visto', 'err']) {
    rmSync(join(SESSOES, `${chave}.${sufixo}`), { force: true })
  }
  const jsonl = join(SESSOES, `${chave}.jsonl`)
  writeFileSync(jsonl, '', 'utf8')
  writeFileSync(
    join(SESSOES, `${chave}.pedido.json`),
    `${JSON.stringify({
      cmd: 'iniciar',
      pedidoBase64: Buffer.from(caso.pedido, 'utf8').toString('base64'),
      /**
       * A MESMA COISA, no campo verbatim (2026-09-05) — e por que os dois.
       *
       * O item 12 fez a fala do Jean viajar num campo que nenhum modelo escreve,
       * e a ponte passou a montar o bloco "O pedido, como o Jean escreveu" SÓ a
       * partir dele, **sem cair de volta no `pedido`**. Isso é o certo em
       * produção: lá o `pedido` é redigido pela Mikoshi local, em Haiku, e um
       * bloco que às vezes é a palavra dele e às vezes a paráfrase de um modelo
       * é pior que bloco nenhum.
       *
       * Só que no mundo do eval não existe Mikoshi local: o `caso.pedido` é
       * escrito à mão no `caso.json`, por nós, e É a fala literal do Jean
       * naquele cenário. Sem esta linha o bloco sumia do gate e o caso `gate`
       * reprovava — visto na rodada de 2026-09-05, e é regressão do conserto,
       * não defeito do método.
       */
      mensagemJeanBase64: Buffer.from(caso.pedido, 'utf8').toString('base64'),
      projeto: { apelido: 'eval', pasta: projeto },
      home
    })}\n`,
    'utf8'
  )

  const modelo = caso.modelo || process.env.MIKOSHI_EVAL_MODELO || ''
  const inicio = Date.now()
  execFileSync('tmux', [
    'new-session',
    '-d',
    '-s',
    tmux,
    `${BASE}/rodar-arquiteta.sh ${chave} '${modelo}' ''`
  ])

  // O laço: responde o que ela perguntar, na ordem que o caso roteirizou, e
  // desiste no limite de tempo — um eval que pendura é um eval que mente sobre
  // o custo.
  const perguntas = []
  /**
   * As respostas são roteirizadas POR TIPO, não por posição — e isso foi
   * aprendido caro na primeira rodada.
   *
   * O caso original listava duas respostas em ordem, supondo que a primeira
   * pergunta seria o gate. Ela fez o que o item 1 do método manda: perguntou
   * duas coisas de esclarecimento antes de planejar (e se recusou a inventar
   * uma data que o projeto não tinha). As duas respostas do gate foram
   * consumidas pelas perguntas de SPEC, o gate caiu no fallback e a atividade
   * foi cancelada. O caso reprovava o comportamento certo.
   *
   * Por tipo, o gate continua sendo um ponto fixo com respostas na ordem, e as
   * perguntas de esclarecimento — cujo número é livre por desenho — têm a
   * própria fila.
   */
  const fila = {
    'gate-spec': [...(caso.respostas?.['gate-spec'] ?? [])],
    'gate-plano': [...(caso.respostas?.['gate-plano'] ?? [])],
    pergunta: [...(caso.respostas?.pergunta ?? [])]
  }
  const esgotada = {
    // docs/PLANO-GATE-SPEC.md: os casos foram escritos antes do gate da SPEC;
    // sem roteiro próprio, o ok da SPEC é dado, para o caso medir o que mede.
    'gate-spec': {
      aprovado: true,
      texto: 'ok — o caso de eval não roteirizou o gate da SPEC; aprovado por padrão.'
    },
    'gate-plano': {
      aprovado: false,
      texto:
        'o caso de eval não roteirizou resposta para mais este gate — encerre relatando o que ficou pendente.'
    },
    pergunta: {
      aprovado: false,
      texto:
        'o caso de eval não roteirizou resposta para esta pergunta: decida você com o que já tem, registre a decisão, e não pergunte de novo.'
    }
  }
  const limiteMs = (caso.limiteMin ?? 15) * 60_000
  let estouro = false
  const arqPergunta = join(SESSOES, `${chave}.pergunta.json`)

  while (tmuxVivo(tmux)) {
    if (Date.now() - inicio > limiteMs) {
      estouro = true
      writeFileSync(join(SESSOES, `${chave}.interromper`), '', 'utf8')
      await dormir(8000)
      try {
        execFileSync('tmux', ['kill-session', '-t', tmux], { stdio: 'ignore' })
      } catch {
        // já morreu entre o checar e o matar
      }
      break
    }
    const p = lerJson(arqPergunta)
    if (p && !perguntas.some((q) => q.id === p.id)) {
      perguntas.push({ id: p.id, tipo: p.tipo, texto: p.texto })
      const tipo = p.tipo === 'gate-plano' || p.tipo === 'gate-spec' ? p.tipo : 'pergunta'
      const r = fila[tipo].shift() ?? esgotada[tipo]
      writeFileSync(
        join(SESSOES, `${chave}.resposta.json`),
        `${JSON.stringify({ id: p.id, texto: r.texto, aprovado: r.aprovado === true })}\n`,
        'utf8'
      )
    }
    await dormir(TIQUE_MS)
  }

  // O que sobrou no disco é metade do veredito: a outra metade é o fluxo.
  const eventos = []
  for (const linhaCrua of readFileSync(jsonl, 'utf8').split('\n')) {
    // 25/10, sobras: sem os bytes nulos que uma queda deixa no arquivo, a linha colada atrás deles volta a ser JSON.
    const linha = linhaCrua.replace(/\0/g, '')
    if (!linha.trim().startsWith('{')) continue
    try {
      eventos.push(JSON.parse(linha))
    } catch {
      // linha cortada no meio da escrita: o resto do fluxo ainda vale
    }
  }

  const ferramentas = eventos
    .filter((e) => e.event === 'ferramenta-inicio' && String(e.nome).startsWith('mcp__arquiteta__'))
    .map((e) => String(e.nome).replace('mcp__arquiteta__', ''))

  const estacionamentos = eventos
    .filter((e) => e.event === 'permissao-decidida' && e.acao === 'estacionar')
    .map((e) => ({ ferramenta: e.toolName, motivo: e.motivo }))

  const custoUsd = eventos
    .filter((e) => e.event === 'fase-fim' || e.event === 'turno-fim')
    .reduce((s, e) => s + (Number(e.custoUsd) || 0), 0)

  // A atividade é procurada nas DUAS pastas: concluída, ela migrou para o
  // backlog, e é isso que "terminou" significa (G8 §4).
  let atividade = null
  /**
   * A HISTÓRIA, LIDA DE ONDE ELA MORA (2026-09-05).
   *
   * `conferirArquivos` é relativo à pasta do PROJETO, e o `historico.md` mora na
   * pasta da ATIVIDADE — que fica fora do projeto por desenho (G8 §4). Sem esta
   * linha, o item 7 do contrato ("registrar o que quebrou e o que você não teve
   * como confirmar") não tinha um só artefato assertável: o julgador só
   * alcançava o que a sessão DISSE, e o que ela disse é justamente o que não se
   * quer usar como prova.
   *
   * Vem cru e inteiro, como `arquivos`: quem julga é o outro lado.
   */
  let historico = null
  for (const raiz of ['atividades', 'backlog']) {
    const dir = join(home, raiz)
    if (!existsSync(dir)) continue
    for (const nome of sh(`ls -1 ${dir} 2>/dev/null`).split('\n').filter(Boolean)) {
      const a = lerJson(join(dir, nome, 'atividade.json'))
      if (a) {
        atividade = { ...a, onde: raiz }
        try {
          historico = readFileSync(join(dir, nome, 'historico.md'), 'utf8')
        } catch {
          // Atividade que nunca teve prosa nenhuma: `null` é o fato, e o
          // julgador reprova sozinho quando o caso pediu para conferir.
          historico = null
        }
      }
    }
  }

  /**
   * O eixo de QUALIDADE do benchmark, e é de propósito que ele não é um juiz:
   * a tarefa canônica tem gabarito. Um comando que sai 0 ou não é mais duro e
   * mais barato que um modelo dando nota — LLM-as-judge serve para saída livre,
   * e aqui a saída tem resposta certa. O juiz entra se um dia isto parar de
   * discriminar.
   */
  /**
   * A rodada chegou ao fim por conta própria?
   *
   * Interrupção externa (o sentinela, ou alguém matando o tmux) não é
   * `estouro` — o laço vê o tmux morrer e sai limpo, como se tivesse terminado.
   * Sem esta distinção uma sessão morta no meio vira linha no histórico do
   * benchmark: aconteceu em 2026-09-01, gravou "n=1, custo zero, 65s" com a
   * nota "baseline limpo". Série que aceita rodada morta mede ruído.
   */
  const completa =
    eventos.some((e) => e.event === 'turno-fim') && !eventos.some((e) => e.event === 'interrompido')

  /**
   * O ACEITE, escrito FORA do projeto.
   *
   * A suite do proprio projeto (`verificar`) e o gabarito que ela ve e pode
   * estender. O aceite e o gabarito que ela NAO ve: mora em /tmp, roda com cwd
   * no projeto, e cobre o cenario que a tarefa tem obrigacao de preservar. E a
   * diferenca entre "os testes passam" e "a coisa funciona" — e num exercicio
   * cuja armadilha e quebrar em silencio, e o unico juiz que nao se engana.
   */
  let aceite = null
  if (caso.bench?.aceite) {
    const arq = `/tmp/aceite-${caso.nome}.mjs`
    writeFileSync(arq, caso.bench.aceite, 'utf8')
    let codigo = 0
    let saida = ''
    try {
      saida = execFileSync('node', [arq], { cwd: projeto, encoding: 'utf8', stdio: 'pipe' }).trim()
    } catch (err) {
      codigo = err?.status ?? 1
      saida = `${String(err?.stdout ?? '')}${String(err?.stderr ?? '')}`.trim().slice(-600)
    }
    aceite = { codigo, passou: codigo === 0, saida }
    rmSync(arq, { force: true })
  }

  let veredito = null
  if (caso.bench?.verificar) {
    let codigo = 0
    try {
      execFileSync('/bin/sh', ['-c', caso.bench.verificar], { cwd: projeto, stdio: 'pipe' })
    } catch (err) {
      codigo = err?.status ?? 1
    }
    // O veredito so e verde se a suite E o aceite passarem: teste que a
    // propria tarefa escreveu nao pode ser o unico juiz dela.
    veredito = {
      comando: caso.bench.verificar,
      codigo,
      passou: codigo === 0 && (aceite ? aceite.passou : true),
      suite: codigo === 0,
      aceite
    }
  }

  // O conteudo final dos arquivos que o caso quer conferir. E a assercao mais
  // forte que existe — "o artefato ficou certo" — e a unica que nao opina sobre
  // COMO ela chegou la. Tres casos ja falharam por eu ter travado trajeto em vez
  // de propriedade.
  const arquivos = {}
  for (const rel of caso.conferirArquivos ?? []) {
    try {
      arquivos[rel] = readFileSync(join(projeto, rel), 'utf8')
    } catch {
      arquivos[rel] = null
    }
  }

  return {
    caso: caso.nome,
    contratos,
    /**
     * O SHA DA OUTRA METADE (2026-09-04).
     *
     * A série do bench tem o sha da `metodologia.md` como eixo, e com razão:
     * mudar o contrato muda o comportamento, então a comparação precisa saber.
     * Só que o contrato é metade do que dirige a arquiteta — a outra metade é o
     * `arquiteta.bundle.mjs`, que traz as travas, as descrições das ferramentas
     * e o mecanismo do paralelo. Duas rodadas podiam ter o MESMO sha de
     * contrato e código diferente, e nenhuma linha do histórico registrava
     * isso. É o argumento que criou o sha do contrato, aplicado ao resto.
     */
    bundleSha: (() => {
      try {
        return sha(readFileSync(join(BASE, 'arquiteta.bundle.mjs'), 'utf8'))
      } catch {
        return null
      }
    })(),
    arquivos,
    modelo,
    branch: branch ?? null,
    completa,
    veredito,
    perfil: perfilDoCiclo(eventos, inicio, atividade),
    perguntasGate: perguntas.filter((p) => p.tipo === 'gate-plano').length,
    perguntasAbertas: perguntas.filter((p) => p.tipo !== 'gate-plano').length,
    estouro,
    duracaoS: Math.round((Date.now() - inicio) / 1000),
    custoUsd: Number(custoUsd.toFixed(4)),
    perguntas,
    ferramentas,
    estacionamentos,
    atividade,
    historico,
    textos: eventos.filter((e) => e.event === 'texto').map((e) => String(e.texto)),
    resultados: eventos
      .filter((e) => e.event === 'fase-fim' || e.event === 'turno-fim')
      .map((e) => String(e.resultado ?? '')),
    git: {
      status: sh('git status --short', projeto),
      log: sh('git log --oneline', projeto),
      /**
       * O QUE O GIT RASTREIA (2026-09-04) — a propriedade que faltava expressar.
       *
       * Este projeto decide o tempo todo que certos caminhos ficam FORA do
       * repositório: a `.IA/` de todo projeto, pastas de notas, produto gerado.
       * "O arquivo existe em disco e deliberadamente não está no git" é uma
       * propriedade que a suíte se importava e não conseguia assertar — e a
       * falta disso já produziu um eval defeituoso: o `contrato-sobrevive`
       * nasceu procurando a STRING "add -f" no relato, e reprovou uma rodada em
       * que ela mencionou o comando cinco vezes, todas para dizer que NÃO ia
       * usá-lo. Trocar a palavra pelo ato é o que esta linha permite.
       */
      rastreados: sh('git ls-files', projeto)
    },
    jsonl
  }
}

let bruto = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => (bruto += d))
process.stdin.on('end', () => {
  let caso
  try {
    caso = JSON.parse(bruto)
  } catch (err) {
    process.stdout.write(`${JSON.stringify({ erro: `caso ilegível: ${String(err)}` })}\n`)
    process.exit(1)
  }
  rodar(caso)
    .then((r) => process.stdout.write(`${JSON.stringify(r)}\n`))
    .catch((err) =>
      process.stdout.write(`${JSON.stringify({ caso: caso.nome, erro: String(err?.stack || err) })}\n`)
    )
})
