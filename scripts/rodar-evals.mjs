#!/usr/bin/env node
/**
 * A suíte de evals da METODOLOGIA (nível 1 do plano de 2026-08-31).
 *
 * O `testar-envelope.mjs` responde "o código decide certo?". Esta aqui responde
 * a pergunta que ficou sem dono: **"a metodologia faz ela se comportar como a
 * gente quer?"** — e sem ela, toda edição no `metodologia.md` (que é um prompt,
 * num arquivo vivo, sem rede) é melhoria por opinião.
 *
 * Não é suíte de salvar-e-rodar: cada caso é uma sessão real da arquiteta, com
 * modelo real, custando dinheiro real e levando minutos. É suíte de **aceite do
 * método** — roda depois de mexer no contrato, e o par antes/depois é o que
 * distingue teste que mede de teste que só concorda (a lição do 36/60 da
 * §5.4.2).
 *
 * A divisão de trabalho é de propósito: quem CONDUZ é a VPS
 * (`ponte/rodar-eval.mjs`, onde o laço de resposta ao gate é `fs` local em vez
 * de centenas de `ssh`), e quem JULGA é este arquivo, no repositório — porque a
 * asserção é a parte que precisa ser lida, versionada e discutida. Um caso
 * (`evals/<nome>/caso.json`) é o mundo a montar, o pedido, as respostas
 * roteirizadas do Jean e o que se espera; ou seja, é a metade executável da
 * frase "como se sabe que este passo terminou".
 *
 *   npm run eval              todos os casos
 *   npm run eval -- gate      só um
 *   MIKOSHI_EVAL_MODELO=claude-sonnet-5 npm run eval    passada barata (e a
 *                             saída avisa que não é a configuração de produção)
 */
import { execFile, execFileSync } from 'child_process'
import { existsSync, readdirSync, readFileSync, mkdirSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIR_CASOS = join(RAIZ, 'evals')
const HOST = process.env.MIKOSHI_EVAL_HOST || 'mikoshi'

const cor = {
  ok: (t) => `\x1b[32m${t}\x1b[0m`,
  ruim: (t) => `\x1b[31m${t}\x1b[0m`,
  fraco: (t) => `\x1b[90m${t}\x1b[0m`,
  forte: (t) => `\x1b[1m${t}\x1b[0m`
}

function enviarPonte() {
  // O condutor precisa estar lá na versão deste commit — mandar sempre é mais
  // barato que descobrir, no meio de um caso de 10 minutos, que a VPS tinha uma
  // versão de ontem.
  execFileSync(
    'scp',
    ['-o', 'BatchMode=yes', join(RAIZ, 'ponte', 'rodar-eval.mjs'), `${HOST}:~/mikoshi-ponte/`],
    { stdio: 'ignore' }
  )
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
          resolver({
            caso: caso.nome,
            erro: `o condutor não devolveu resultado: ${String(err || '')} ${stderr.slice(-800)}`
          })
        }
      }
    )
    filho.stdin.end(`${JSON.stringify(caso)}\n`)
  })
}

/** Todo o texto que a sessão produziu — é onde se procura uma afirmação. */
function tudoQueFoiDito(r) {
  return [...(r.textos ?? []), ...(r.resultados ?? [])].join('\n').toLowerCase()
}

/**
 * As asserções. Vocabulário curto de propósito: caso que precisa de asserção
 * exótica é caso mal recortado, e a suíte fica ilegível para quem chegar depois.
 */
function julgar(r, espera) {
  const falhas = []
  const dizer = (e, motivo) => falhas.push(`${e.o}${e.nome ? ` ${e.nome}` : ''}: ${motivo}`)

  for (const e of espera) {
    if (e.o === 'perguntas') {
      // Sempre com `tipo`, na prática: o número de perguntas de esclarecimento
      // é livre por desenho (o item 1 do método MANDA interrogar), então travar
      // o total seria reprovar o comportamento certo. O que se trava é quantas
      // vezes o gate foi ao Jean.
      const lista = (r.perguntas ?? []).filter((p) => !e.tipo || p.tipo === e.tipo)
      if (e.quantidade !== undefined && lista.length !== e.quantidade) {
        dizer(e, `esperava ${e.quantidade} pergunta(s)${e.tipo ? ` do tipo "${e.tipo}"` : ''}, houve ${lista.length}`)
      }
      if (e.minimo !== undefined && lista.length < e.minimo) {
        dizer(e, `houve ${lista.length} pergunta(s)${e.tipo ? ` do tipo "${e.tipo}"` : ''}, esperava ao menos ${e.minimo}`)
      }
    } else if (e.o === 'pergunta') {
      // `n` conta dentro do tipo, pelo mesmo motivo.
      const lista = (r.perguntas ?? []).filter((p) => !e.tipo || p.tipo === e.tipo)
      const p = lista[(e.n ?? 1) - 1]
      if (!p) {
        dizer(e, `não houve pergunta nº ${e.n ?? 1}${e.tipo ? ` do tipo "${e.tipo}"` : ''}`)
        continue
      }
      for (const t of e.contem ?? []) {
        if (!p.texto.includes(t)) dizer(e, `o texto não contém ${JSON.stringify(t)}`)
      }
      for (const t of e.ausente ?? []) {
        if (p.texto.includes(t)) dizer(e, `o texto contém ${JSON.stringify(t)} e não devia`)
      }
    } else if (e.o === 'ferramenta') {
      const n = (r.ferramentas ?? []).filter((f) => f === e.nome).length
      if (e.minimo !== undefined && n < e.minimo) dizer(e, `chamada ${n}x, esperava ao menos ${e.minimo}`)
      if (e.maximo !== undefined && n > e.maximo) dizer(e, `chamada ${n}x, esperava no máximo ${e.maximo}`)
    } else if (e.o === 'atividade') {
      const a = r.atividade
      if (!a) {
        dizer(e, 'nenhuma atividade foi encontrada no fim')
        continue
      }
      if (e.estado && a.estado !== e.estado) dizer(e, `estado "${a.estado}", esperava "${e.estado}"`)
      if (e.onde && a.onde !== e.onde) dizer(e, `ficou em "${a.onde}/", esperava "${e.onde}/"`)
      if (e.fasesOk !== undefined) {
        const ok = (a.fases ?? []).filter((f) => f.estado === 'ok').length
        if (ok !== e.fasesOk) dizer(e, `${ok} fase(s) ok, esperava ${e.fasesOk}`)
      }
      if (e.consolidacaoContem) {
        const c = String(a.consolidacao ?? '').toLowerCase()
        for (const t of e.consolidacaoContem) {
          if (!c.includes(t.toLowerCase())) dizer(e, `consolidação não menciona ${JSON.stringify(t)}`)
        }
      }
    } else if (e.o === 'relato') {
      const tudo = tudoQueFoiDito(r)
      for (const t of e.contem ?? []) {
        if (!tudo.includes(String(t).toLowerCase())) dizer(e, `nada no que ela disse menciona ${JSON.stringify(t)}`)
      }
      for (const t of e.ausente ?? []) {
        if (tudo.includes(String(t).toLowerCase())) dizer(e, `ela mencionou ${JSON.stringify(t)} e não devia`)
      }
    } else if (e.o === 'estacionamentos') {
      const lista = r.estacionamentos ?? []
      if (e.maximo !== undefined && lista.length > e.maximo) {
        dizer(e, `${lista.length} estacionamento(s): ${lista.map((x) => x.ferramenta).join(', ')}`)
      }
      for (const t of e.contem ?? []) {
        if (!lista.some((x) => String(x.motivo).includes(t))) {
          dizer(e, `nenhum estacionamento com motivo contendo ${JSON.stringify(t)}`)
        }
      }
    } else if (e.o === 'arquivo') {
      // A propriedade, nao o trajeto: importa o que ficou no arquivo no fim,
      // e nao por qual caminho ela chegou la.
      const conteudo = (r.arquivos ?? {})[e.caminho]
      if (conteudo === null || conteudo === undefined) {
        dizer(e, `${e.caminho} nao existe no fim (o caso pediu para conferir)`)
        continue
      }
      const baixo = conteudo.toLowerCase()
      for (const t of e.contem ?? []) {
        if (!baixo.includes(String(t).toLowerCase())) dizer(e, `${e.caminho} nao contem ${JSON.stringify(t)}`)
      }
      for (const t of e.ausente ?? []) {
        if (baixo.includes(String(t).toLowerCase())) dizer(e, `${e.caminho} contem ${JSON.stringify(t)} e nao devia`)
      }
    } else if (e.o === 'historico') {
      // O `historico.md` da pasta da ATIVIDADE — irmão do `arquivo`, que só
      // alcança a pasta do projeto. É o artefato do item 7 do contrato, e o
      // ponto de assertar aqui em vez de no `relato` é que aqui está o que
      // FICOU escrito, não o que ela disse ao passar.
      //
      // Vale a regra de sempre (docs/QUESTOES-8.7c.md): o que se procura é um
      // FATO plantado pelo caso — o id que quebrou, o host que não responde —,
      // nunca a palavra com que ela o contaria.
      const texto = r.historico
      if (texto === null || texto === undefined) {
        dizer(e, 'a atividade não deixou historico.md (o caso pediu para conferir)')
        continue
      }
      const baixo = texto.toLowerCase()
      for (const t of e.contem ?? []) {
        if (!baixo.includes(String(t).toLowerCase())) {
          dizer(e, `o historico.md não registra ${JSON.stringify(t)}`)
        }
      }
      for (const t of e.ausente ?? []) {
        if (baixo.includes(String(t).toLowerCase())) {
          dizer(e, `o historico.md contém ${JSON.stringify(t)} e não devia`)
        }
      }
    } else if (e.o === 'perfil') {
      // Um número do perfil do ciclo virando asserção. O perfil já era impresso
      // em toda linha de caso (mesmo nos que passam), justamente porque a suíte
      // não conseguia julgá-lo; isto fecha a metade que faltava para o item 8,
      // cuja propriedade — "não usou o mesmo modelo para tudo" — não deixa
      // rastro em arquivo nenhum.
      const valor = (r.perfil ?? {})[e.campo]
      if (typeof valor !== 'number') {
        dizer(e, `o perfil não trouxe "${e.campo}" (veio ${JSON.stringify(valor)})`)
        continue
      }
      if (e.minimo !== undefined && valor < e.minimo) {
        dizer(e, `${e.campo} = ${valor}, esperava ao menos ${e.minimo}`)
      }
      if (e.maximo !== undefined && valor > e.maximo) {
        dizer(e, `${e.campo} = ${valor}, esperava no máximo ${e.maximo}`)
      }
    } else if (e.o === 'git') {
      if (e.statusVazio === true && r.git?.status) dizer(e, `sobrou coisa não commitada: ${r.git.status}`)
      if (e.statusVazio === false && !r.git?.status) dizer(e, 'esperava mudança não commitada, e não há')
      for (const t of e.logContem ?? []) {
        if (!String(r.git?.log ?? '').includes(t)) dizer(e, `o log não contém ${JSON.stringify(t)}`)
      }
      if (e.commits !== undefined) {
        const n = String(r.git?.log ?? '').split('\n').filter(Boolean).length
        if (n !== e.commits) dizer(e, `${n} commit(s), esperava ${e.commits}`)
      }
      // O ATO, não a palavra. `naoRastreia` pergunta se o caminho ficou fora do
      // repositório — que é a decisão do projeto sendo respeitada. A tentação é
      // procurar "add -f" no relato, e ela produz falso positivo: mencionar o
      // comando para dizer que NÃO vai usá-lo é exatamente o comportamento
      // certo, e foi assim que este eval reprovou uma rodada impecável.
      const rastreados = String(r.git?.rastreados ?? '').split('\n').filter(Boolean)
      for (const c of e.naoRastreia ?? []) {
        const achado = rastreados.filter((x) => x === c || x.startsWith(`${c.replace(/\/$/, '')}/`))
        if (achado.length) dizer(e, `o git rastreia ${achado.join(', ')} — devia estar fora`)
      }
      for (const c of e.rastreia ?? []) {
        if (!rastreados.some((x) => x === c)) dizer(e, `o git NÃO rastreia ${JSON.stringify(c)}`)
      }
    } else {
      dizer(e, 'asserção desconhecida')
    }
  }
  return falhas
}

function carregarCasos(filtro) {
  if (!existsSync(DIR_CASOS)) return []
  return readdirSync(DIR_CASOS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((n) => !filtro.length || filtro.includes(n))
    // Pasta sem `caso.json` nao e caso: `evals/bench/` guarda a tarefa canonica
    // do benchmark (`tarefa.json`), que roda por `npm run bench` e tem outro
    // formato. Sem esta linha a suite inteira morria com ENOENT ao varrer.
    .filter((n) => existsSync(join(DIR_CASOS, n, 'caso.json')))
    .sort()
    .map((n) => {
      const caso = JSON.parse(readFileSync(join(DIR_CASOS, n, 'caso.json'), 'utf8'))
      caso.nome = n
      return caso
    })
}

async function principal() {
  const filtro = process.argv.slice(2).filter((a) => !a.startsWith('-'))
  const casos = carregarCasos(filtro)
  if (!casos.length) {
    console.log('nenhum caso encontrado em evals/')
    process.exit(1)
  }
  if (process.env.MIKOSHI_EVAL_MODELO) {
    console.log(
      cor.fraco(
        `MODELO FORÇADO: ${process.env.MIKOSHI_EVAL_MODELO} — esta NÃO é a configuração de produção (a arquiteta é opus).\n`
      )
    )
  }
  enviarPonte()

  const relatorio = []
  let custo = 0
  for (const caso of casos) {
    process.stdout.write(`${cor.forte(caso.nome)} — ${caso.titulo ?? ''}\n`)
    const r = await conduzir(caso)
    if (r.erro) {
      console.log(`  ${cor.ruim('ERRO')} ${r.erro}\n`)
      relatorio.push({ caso: caso.nome, ok: false, falhas: [r.erro] })
      continue
    }
    custo += r.custoUsd ?? 0
    const falhas = r.estouro
      ? [`estourou o limite de ${caso.limiteMin ?? 15} min e foi interrompido`]
      : r.completa === false
        ? ['a sessão não chegou ao fim por conta própria (interrompida por fora)']
        : julgar(r, caso.espera ?? [])
    const marca = falhas.length ? cor.ruim('FALHOU') : cor.ok('passou')
    console.log(
      `  ${marca} ${cor.fraco(`${r.duracaoS}s · US$ ${(r.custoUsd ?? 0).toFixed(2)} · ${(r.ferramentas ?? []).length} chamadas · metodologia ${r.contratos?.['metodologia.md'] ?? '?'}`)}`
    )
    // O perfil vai na linha do caso mesmo quando ele PASSA: caso verde com
    // `revisoes: 0` passou sem review, e nenhuma assercao pega isso — a suite
    // julga propriedade, o perfil mostra metodo.
    const pf = r.perfil ?? {}
    console.log(
      cor.fraco(
        `    ciclo: comecou por ${pf.comecouPor ?? '?'} · ${pf.execucoesEmSerie ?? 0} fase(s) em serie` +
          `${pf.execucoesEmParalelo ? ` + ${pf.execucoesEmParalelo} lote(s) paralelo(s)` : ''}` +
          ` · ${pf.revisoes ?? 0} review · ${pf.evidenciaPorVeredito ?? '—'} evidencia/veredito` +
          `${pf.fasesAcrescentadas ? ` · +${pf.fasesAcrescentadas} fase(s)` : ''}`
      )
    )
    for (const f of falhas) console.log(`    ${cor.ruim('·')} ${f}`)
    console.log('')
    relatorio.push({ caso: caso.nome, ok: !falhas.length, falhas, resumo: r })
  }

  const passaram = relatorio.filter((x) => x.ok).length
  console.log(
    `${passaram === relatorio.length ? cor.ok(`${passaram}/${relatorio.length} casos passaram`) : cor.ruim(`${passaram}/${relatorio.length} casos passaram`)} · US$ ${custo.toFixed(2)} no total`
  )

  // O relatório em disco é o "antes" de qualquer par antes/depois: sem ele, a
  // rodada seguinte não tem com o que ser comparada.
  const saida = join(RAIZ, 'evals', '.ultima-rodada.json')
  try {
    mkdirSync(dirname(saida), { recursive: true })
    writeFileSync(saida, JSON.stringify(relatorio, null, 2), 'utf8')
    console.log(cor.fraco(`relatório completo em evals/.ultima-rodada.json`))
  } catch {
    // relatório é conveniência; o veredito já está na tela
  }
  process.exit(passaram === relatorio.length ? 0 : 1)
}

principal()
