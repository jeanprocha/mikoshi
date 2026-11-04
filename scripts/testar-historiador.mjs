#!/usr/bin/env node
/**
 * TESTE SECO do HISTORIADOR (G.25 §8, docs/G25-LENTIDAO-DA-ARQUITETA.md
 * §7/§8) — `ponte/historiador.mjs`.
 *
 * Sem rede, sem modelo: `queryFn` é injetável em `iniciarHistoriador`, mesmo
 * padrão de `queryFn` em `ponte-arquiteta.mjs`/`ponte-trabalho.mjs`
 * (`scripts/testar-poda-arquiteta.mjs` já usa o mesmo truque). Cada teste
 * monta uma pasta temporária própria (`historico.md` de verdade, `fs` real),
 * porque o contrato do historiador É escrever arquivo — dublar `fs` aqui
 * seria testar outra coisa.
 *
 * O que prova, em ordem:
 *  (1) um marco `'fase'` vira UMA seção `#### Fase N · tentativa T — o que
 *      aconteceu (HH:MM)` no historico.md, com o marcador de dedupe
 *      (`<!-- historiador: fase N tentativa T -->`) e o corpo que o Haiku
 *      "escreveu" (dublê).
 *  (2a) o `### Fase N · tentativa T (HH:MM)` que `atividades.ts` já escreve
 *      no INÍCIO da fase (achado do R4b nesta rodada) NÃO tem o marcador do
 *      historiador — o historiador AINDA escreve o desfecho dele, sem
 *      confundir o cabeçalho de outro código com o próprio.
 *  (2b) o MARCADOR já existente (mesma fase/tentativa, escrito pelo próprio
 *      historiador) NÃO duplica — nem chama o modelo de novo, nem acrescenta
 *      uma segunda seção.
 *  (3) erro na chamada do modelo (ou na escrita) NUNCA derruba a fila: vira
 *      `historiador-erro` (emitido, sem o texto do prompt) e o PRÓXIMO
 *      marco ainda processa normalmente.
 *  (4) `fechar()` espera a fila esvaziar antes de devolver — um marco lento
 *      (Haiku artificialmente atrasado) ainda está escrito no disco quando
 *      `fechar()` resolve, não antes.
 *  (5) `tipo: 'review'` escreve "#### Review final" com
 *      `<!-- historiador: review-final -->` (sem duplicar numa 2ª chamada,
 *      mesma regra do marcador); `tipo: 'conclusao'` escreve "## História da
 *      atividade" com `<!-- historiador: historia -->` e NÃO duplica numa
 *      segunda chamada.
 *  (6) `dados.home`/`dados.slug` resolvem a pasta NA HORA (não no instante
 *      do `aoMarco`) — prefere `backlog/<slug>` quando ele já existe,
 *      senão cai em `atividades/<slug>`.
 *
 * Rode com `node scripts/testar-historiador.mjs`.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'

const { iniciarHistoriador, ajustarEventos, estimarTokens, linhaDaPassagemSemModelo } = await import(pathToFileURL(join(process.cwd(), 'ponte', 'historiador.mjs')).href)

let falhou = 0
async function verificar(nome, fn) {
  try {
    await fn()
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
function esperar(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * Um dublê de `query()`: devolve `respostaFn(promptTexto)` como o "resultado"
 * do turno único do Haiku — string direta vira sucesso; lançar dentro de
 * `respostaFn` simula uma chamada que falhou (erro de rede, resposta vazia
 * tratada como erro pelo chamador, etc.).
 */
function queryFalsaQueDevolve(respostaFn) {
  const chamadas = []
  const opcoes = []
  const queryFn = (config) => {
    chamadas.push(config.prompt)
    opcoes.push(config.options)
    return {
      // eslint-disable-next-line require-yield -- dublê do SDK: devolve o result sem iterar
      [Symbol.asyncIterator]: async function* () {
        const resultado = await respostaFn(config.prompt)
        yield { type: 'result', subtype: 'success', result: resultado }
      }
    }
  }
  return { queryFn, chamadas, opcoes }
}

/** O mesmo dublê, com `total_cost_usd` no result (avaliação de 30/10: o custo do fundo passa a ser medido). */
function queryFalsaQueDevolveComCusto(texto, custoUsd) {
  const chamadas = []
  const queryFn = (config) => {
    chamadas.push(config.prompt)
    return {
      // eslint-disable-next-line require-yield -- dublê do SDK: devolve o result sem iterar
      [Symbol.asyncIterator]: async function* () {
        yield { type: 'result', subtype: 'success', result: texto, total_cost_usd: custoUsd }
      }
    }
  }
  return { queryFn, chamadas }
}

/** Uma pasta de atividade + arquivo de sessão (jsonl) temporários, limpos no fim de cada teste. */
function montarCenario() {
  const raiz = mkdtempSync(join(tmpdir(), 'historiador-teste-'))
  const pasta = join(raiz, 'atividade')
  mkdirSync(pasta, { recursive: true })
  const arquivoSessao = join(raiz, 'sessao.jsonl')
  writeFileSync(arquivoSessao, '', 'utf8')
  const eventos = []
  const emitir = (e) => eventos.push(e)
  const limpar = () => rmSync(raiz, { recursive: true, force: true })
  return { raiz, pasta, arquivoSessao, eventos, emitir, limpar }
}

function acrescentarEvento(arquivoSessao, obj) {
  writeFileSync(arquivoSessao, `${readFileSync(arquivoSessao, 'utf8')}${JSON.stringify(obj)}\n`, 'utf8')
}

await verificar('(1) um marco "fase" vira uma seção "#### Fase N · tentativa T — o que aconteceu" com marcador, no historico.md', async () => {
  const { pasta, arquivoSessao, emitir, eventos, limpar } = montarCenario()
  try {
    acrescentarEvento(arquivoSessao, { event: 'ferramenta-fim', toolUseId: 'x', saida: 'node testar.mjs saiu 0' })
    const { queryFn, opcoes } = queryFalsaQueDevolve(() => 'A fase rodou o teste e ele passou, 3/3.')
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    await h.aoMarco('fase', { numero: 3, resultado: 'ok' })
    assert(String(opcoes[0]?.systemPrompt ?? '').includes('português do Brasil'), `o resumo precisa sair em português: a chamada ao modelo leva a regra de idioma, veio ${JSON.stringify(opcoes[0])}`)
    const caminho = join(pasta, 'historico.md')
    assert(existsSync(caminho), 'historico.md deveria existir depois do marco')
    const conteudo = readFileSync(caminho, 'utf8')
    assert(conteudo.includes('#### Fase 3 · tentativa 1 — o que aconteceu'), `esperava o cabeçalho da fase 3, veio:\n${conteudo}`)
    assert(conteudo.includes('<!-- historiador: fase 3 tentativa 1 -->'), 'esperava o marcador de dedupe da fase 3 tentativa 1')
    assert(conteudo.includes('A fase rodou o teste'), 'esperava o corpo devolvido pelo modelo dublê')
    assert(
      eventos.some((e) => e.event === 'historiador-escreveu' && e.tipo === 'fase' && e.numero === 3),
      'esperava o evento historiador-escreveu'
    )
  } finally {
    limpar()
  }
})

await verificar(
  '(2a) header da fase já existe pelo atividades.ts (início, sem marcador) → historiador AINDA escreve a sua seção',
  async () => {
    const { pasta, arquivoSessao, emitir, limpar } = montarCenario()
    try {
      const caminho = join(pasta, 'historico.md')
      // Exatamente o formato que `atividades.ts#marcarFaseEmCurso` escreve no
      // INÍCIO da fase — sem o marcador do historiador, porque quem escreveu
      // isto foi outro código, não este arquivo.
      writeFileSync(caminho, '### Fase 5 · tentativa 1 (10:00)\n\n**Instrução:** faça o que for preciso.\n', 'utf8')
      const { queryFn, chamadas } = queryFalsaQueDevolve(() => 'O desfecho da fase 5, escrito pelo historiador.')
      const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
      await h.aoMarco('fase', { numero: 5, resultado: 'ok', tentativa: 1 })
      assert(chamadas.length === 1, `deveria ter chamado o modelo (o header de atividades.ts não é o marcador do historiador) — chamou ${chamadas.length} vez(es)`)
      const conteudo = readFileSync(caminho, 'utf8')
      assert(conteudo.includes('**Instrução:** faça o que for preciso.'), 'a seção original de atividades.ts deveria continuar lá')
      assert(conteudo.includes('#### Fase 5 · tentativa 1 — o que aconteceu'), 'o desfecho do historiador deveria ter sido acrescentado')
      assert(conteudo.includes('O desfecho da fase 5, escrito pelo historiador.'), 'esperava o corpo do desfecho')
    } finally {
      limpar()
    }
  }
)

await verificar('(2b) marcador já existente (mesma fase/tentativa) não duplica nem chama o modelo de novo', async () => {
  const { pasta, arquivoSessao, emitir, limpar } = montarCenario()
  try {
    const caminho = join(pasta, 'historico.md')
    writeFileSync(
      caminho,
      '#### Fase 5 · tentativa 1 — o que aconteceu (10:05)\n\n<!-- historiador: fase 5 tentativa 1 -->\n\nJá escrito antes por mim mesmo.\n',
      'utf8'
    )
    const { queryFn, chamadas } = queryFalsaQueDevolve(() => 'NÃO deveria aparecer no arquivo')
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    await h.aoMarco('fase', { numero: 5, resultado: 'ok', tentativa: 1 })
    assert(chamadas.length === 0, `não deveria ter chamado o modelo — chamou ${chamadas.length} vez(es)`)
    const conteudo = readFileSync(caminho, 'utf8')
    assert(!conteudo.includes('NÃO deveria aparecer'), 'a seção duplicada não deveria ter sido escrita')
    assert(
      (conteudo.match(/<!-- historiador: fase 5 tentativa 1 -->/g) ?? []).length === 1,
      'deveria continuar havendo só UM marcador para a fase 5 tentativa 1'
    )
  } finally {
    limpar()
  }
})

await verificar('(3) erro na chamada do modelo não derruba a fila — vira historiador-erro e o próximo marco processa normal', async () => {
  const { pasta, arquivoSessao, emitir, eventos, limpar } = montarCenario()
  try {
    let vez = 0
    const { queryFn } = queryFalsaQueDevolve(() => {
      vez++
      if (vez === 1) throw new Error('a API caiu no meio do teste (simulado)')
      return 'A segunda fase escreveu normalmente, depois do erro da primeira.'
    })
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    // Marco 1: vai falhar. NÃO deve rejeitar a promise nem lançar.
    await h.aoMarco('fase', { numero: 1, resultado: 'ok' })
    const erro = eventos.find((e) => e.event === 'historiador-erro')
    assert(erro, 'esperava um evento historiador-erro depois da falha')
    assert(erro.tipo === 'fase', 'o evento de erro deveria dizer qual marco falhou')
    assert(
      typeof erro.mensagem === 'string' && erro.mensagem.includes('a API caiu'),
      'o evento deveria trazer a MENSAGEM do erro (não o conteúdo processado)'
    )
    // Marco 2: fase DIFERENTE, deveria escrever normalmente — prova que a fila seguiu viva.
    await h.aoMarco('fase', { numero: 2, resultado: 'ok' })
    const conteudo = readFileSync(join(pasta, 'historico.md'), 'utf8')
    assert(conteudo.includes('### Fase 2 · tentativa 1'), 'a fase 2 deveria ter sido escrita normalmente depois do erro da fase 1')
    assert(conteudo.includes('segunda fase escreveu normalmente'), 'esperava o corpo do segundo marco')
  } finally {
    limpar()
  }
})

await verificar('(4) fechar() espera a fila esvaziar antes de devolver (marco lento ainda está no disco)', async () => {
  const { pasta, arquivoSessao, emitir, limpar } = montarCenario()
  try {
    const { queryFn } = queryFalsaQueDevolve(async () => {
      await esperar(150) // simula uma chamada de Haiku "lenta"
      return 'Escrita que só termina depois de um tempinho.'
    })
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    h.aoMarco('fase', { numero: 7, resultado: 'ok' }) // SEM await — fire-and-forget, como a produção usa
    const caminho = join(pasta, 'historico.md')
    assert(!existsSync(caminho) || !readFileSync(caminho, 'utf8').includes('Escrita que só termina'), 'não deveria ter escrito ainda — a fila é assíncrona')
    await h.fechar()
    assert(existsSync(caminho), 'depois de fechar(), o arquivo deveria existir')
    assert(readFileSync(caminho, 'utf8').includes('Escrita que só termina'), 'depois de fechar(), o marco lento deveria estar escrito')
  } finally {
    limpar()
  }
})

await verificar(
  '(5) "review" escreve "#### Review final" (sem duplicar numa 2ª chamada); "conclusao" escreve a História uma vez só',
  async () => {
  const { pasta, arquivoSessao, emitir, limpar } = montarCenario()
  try {
    const { queryFn, chamadas } = queryFalsaQueDevolve((prompt) =>
      prompt.includes('review FINAL') ? 'O revisor aprovou, achados menores viraram fase 4.' : 'Resumo final da atividade inteira.'
    )
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    await h.aoMarco('review', {})
    await h.aoMarco('review', {}) // segunda chamada — mesma regra da fase/conclusão: não duplica
    await h.aoMarco('conclusao', {})
    await h.aoMarco('conclusao', {}) // segunda chamada — não deveria duplicar
    const conteudo = readFileSync(join(pasta, 'historico.md'), 'utf8')
    assert(conteudo.includes('#### Review final — o que aconteceu'), 'esperava a seção do review final')
    assert(conteudo.includes('<!-- historiador: review-final -->'), 'esperava o marcador do review final')
    assert(conteudo.includes('O revisor aprovou'), 'esperava o corpo do review')
    assert(
      (conteudo.match(/<!-- historiador: review-final -->/g) ?? []).length === 1,
      'o review final deveria aparecer UMA vez só, mesmo com duas chamadas de review'
    )
    assert(
      (conteudo.match(/## História da atividade/g) ?? []).length === 1,
      'a "História da atividade" deveria aparecer UMA vez só, mesmo com duas chamadas de conclusao'
    )
    assert(conteudo.includes('<!-- historiador: historia -->'), 'esperava o marcador da história')
    assert(conteudo.includes('Resumo final da atividade inteira'), 'esperava o corpo da história')
    assert(
      chamadas.filter((p) => p.includes('review FINAL')).length === 1,
      'o modelo só deveria ter sido chamado UMA vez para o review (a segunda foi deduplicada antes)'
    )
  } finally {
    limpar()
  }
})

await verificar('(6) dados.home/dados.slug resolvem a pasta na hora — backlog vence atividades quando já arquivada', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'historiador-teste-'))
  try {
    const home = raiz
    const slug = 'minha-atividade'
    const emAtividades = join(home, 'atividades', slug)
    const emBacklog = join(home, 'backlog', slug)
    mkdirSync(emAtividades, { recursive: true })
    const arquivoSessao = join(raiz, 'sessao.jsonl')
    writeFileSync(arquivoSessao, '', 'utf8')
    const { queryFn } = queryFalsaQueDevolve(() => 'Corpo qualquer.')

    // Ainda "em atividades/" (não arquivada) — deveria escrever lá.
    const h1 = iniciarHistoriador({ resumirFasesComModelo: true, pasta: null, arquivoSessao, emitir: () => {}, queryFn })
    await h1.aoMarco('fase', { numero: 1, resultado: 'ok', home, slug })
    assert(existsSync(join(emAtividades, 'historico.md')), 'deveria ter escrito em atividades/<slug> (ainda não arquivada)')

    // Agora "arquivada" — backlog/<slug> passa a existir e deve VENCER atividades/<slug>.
    mkdirSync(emBacklog, { recursive: true })
    const h2 = iniciarHistoriador({ resumirFasesComModelo: true, pasta: null, arquivoSessao, emitir: () => {}, queryFn })
    await h2.aoMarco('fase', { numero: 2, resultado: 'ok', home, slug })
    assert(existsSync(join(emBacklog, 'historico.md')), 'deveria ter escrito em backlog/<slug> (já arquivada)')
    assert(
      !readFileSync(join(emAtividades, 'historico.md'), 'utf8').includes('Fase 2'),
      'a fase 2 NÃO deveria ter ido para atividades/<slug> — a atividade já arquivou'
    )
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

await verificar(
  '(7) G.25 §10 item 4 — a pasta muda de atividades/ para backlog/ DURANTE o await do Haiku; escreve na nova, sem ENOENT',
  async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'historiador-teste-'))
    try {
      const home = raiz
      const slug = 'atividade-que-vai-arquivar'
      const emAtividades = join(home, 'atividades', slug)
      const emBacklog = join(home, 'backlog', slug)
      mkdirSync(emAtividades, { recursive: true })
      const arquivoSessao = join(raiz, 'sessao.jsonl')
      writeFileSync(arquivoSessao, '', 'utf8')

      // `respostaFn` roda DENTRO do `await chamarHaiku(...)` — é exatamente
      // onde `concluir_atividade`/`cancelar_atividade` teria tempo de mover
      // a pasta na vida real (a chamada ao modelo leva segundos). Simula a
      // mudança: cria backlog/<slug> e apaga atividades/<slug>, ainda DENTRO
      // do turno único do Haiku, antes de `iniciarHistoriador` voltar a
      // resolver a pasta para escrever.
      const { queryFn } = queryFalsaQueDevolve(async () => {
        mkdirSync(emBacklog, { recursive: true })
        rmSync(emAtividades, { recursive: true, force: true })
        return 'O desfecho, escrito depois da pasta já ter mudado de lugar.'
      })
      const eventos = []
      const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta: null, arquivoSessao, emitir: (e) => eventos.push(e), queryFn })

      await h.aoMarco('fase', { numero: 4, resultado: 'ok', home, slug })

      assert(
        eventos.every((e) => e.event !== 'historiador-erro'),
        `não deveria ter emitido historiador-erro: ${JSON.stringify(eventos)}`
      )
      assert(
        existsSync(join(emBacklog, 'historico.md')),
        'deveria ter escrito em backlog/<slug> — a pasta NOVA, resolvida DEPOIS do await'
      )
      assert(
        readFileSync(join(emBacklog, 'historico.md'), 'utf8').includes('Fase 4'),
        'o historico.md em backlog/<slug> deveria ter a seção da fase 4'
      )
    } finally {
      rmSync(raiz, { recursive: true, force: true })
    }
  }
)

// --- 26/10 (REIN, 00:12): "Prompt is too long · ~266194 tokens (limit 200000)" — o pedido tem de caber ---

/** Um log sintético GRANDE: `n` eventos de saída de comando, cada um com `tamanho` caracteres de saída, numerados para achar o último. */
function logGrande(n, tamanho) {
  const linhas = []
  for (let i = 0; i < n; i++) {
    linhas.push(JSON.stringify({ event: i % 3 === 0 ? 'ferramenta-inicio' : 'ferramenta-resultado', toolUseId: 't' + i, nome: 'Bash', saida: ('linha de saida ' + i + ' ').repeat(Math.ceil(tamanho / 20)).slice(0, tamanho) }))
  }
  return linhas.join('\n') + '\n'
}

await verificar('(21a) ajustarEventos (puro): log de ~270 mil tokens estimados cabe no orçamento; o recente manda, o resto vira UMA linha de resumo por tipo', () => {
  const brutos = logGrande(400, 2000) // 400 eventos de 2 mil caracteres: ~800 mil caracteres, ~270 mil tokens estimados
  assert(estimarTokens(brutos) > 200_000, 'o log sintético precisa estourar o limite de 200 mil: ' + estimarTokens(brutos))
  const orcamento = 150_000 * 3 - 5000
  const r = ajustarEventos(brutos, orcamento)
  assert(r.texto.length <= orcamento, 'cabe no orçamento: ' + r.texto.length)
  assert(r.omitidos > 0 && r.omitidos < 400, 'omitiu só os mais antigos: ' + r.omitidos)
  assert(r.texto.includes('"toolUseId":"t399"'), 'o último evento está')
  assert(!r.texto.includes('"toolUseId":"t0"'), 'o primeiro (mais antigo) saiu')
  assert(/^\(\d+ evento\(s\) MAIS ANTIGO\(S\) foram omitidos/.test(r.texto) && r.texto.split('\n')[0].includes('ferramenta-resultado ×') && r.texto.split('\n')[0].includes('ferramenta-inicio ×'), 'o resumo conta por tipo: ' + r.texto.split('\n')[0])
  // ordem cronológica preservada nas que ficaram
  const ids = [...r.texto.matchAll(/"toolUseId":"t(\d+)"/g)].map((m) => Number(m[1]))
  assert(ids.every((v, i) => i === 0 || v === ids[i - 1] + 1), 'as mantidas seguem em ordem e sem buraco')
})

await verificar('(21b) ajustarEventos (puro): um evento gigante tem teto; log pequeno passa intacto; orçamento zero devolve só o resumo', () => {
  const gigante = JSON.stringify({ event: 'ferramenta-resultado', saida: 'x'.repeat(2_000_000) })
  const r = ajustarEventos(gigante + '\n', 150_000 * 3)
  assert(r.texto.length < 4200 && r.texto.includes('caracteres cortados'), 'um evento de 2 milhões de caracteres vira ~4 mil: ' + r.texto.length)
  const pequeno = '{"event":"a"}\n{"event":"b"}\n'
  assert(ajustarEventos(pequeno, 10_000).texto === '{"event":"a"}\n{"event":"b"}' && ajustarEventos(pequeno, 10_000).omitidos === 0, 'log pequeno passa intacto')
  const zero = ajustarEventos(pequeno, 0)
  assert(zero.omitidos === 2 && zero.texto.includes('2 evento(s) MAIS ANTIGO(S)'), 'sem orçamento: só o resumo ' + zero.texto)
  assert(ajustarEventos('', 1000).texto === '' && ajustarEventos(undefined, 1000).texto === '', 'vazio e undefined')
})

await verificar('(21c) marco "fase" com ~270 mil tokens de eventos: o pedido ao modelo fica abaixo de 150 mil estimados, traz o desfecho, e a seção é escrita (sem historiador-erro)', async () => {
  const { pasta, arquivoSessao, emitir, eventos, limpar } = montarCenario()
  try {
    writeFileSync(arquivoSessao, logGrande(400, 2000), 'utf8')
    const { queryFn, chamadas } = queryFalsaQueDevolve(() => 'A fase fez o que devia, apesar do log enorme.')
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    await h.aoMarco('fase', { numero: 7, resultado: 'ok' })
    assert(chamadas.length === 1, 'uma chamada ao modelo')
    assert(estimarTokens(chamadas[0]) < 150_000, 'pedido de ' + estimarTokens(chamadas[0]) + ' tokens estimados (o limite do modelo é 200 mil; a meta é abaixo de 150 mil)')
    assert(chamadas[0].includes('"toolUseId":"t399"') && chamadas[0].includes('MAIS ANTIGO(S) foram omitidos'), 'o fim do log está e o aviso do corte também')
    assert(!eventos.some((e) => e.event === 'historiador-erro'), 'sem historiador-erro: ' + JSON.stringify(eventos))
    assert(readFileSync(join(pasta, 'historico.md'), 'utf8').includes('A fase fez o que devia'), 'a seção da fase foi escrita')
  } finally {
    limpar()
  }
})

await verificar('(21d) marco "review" e marco "conclusao" também ficam abaixo do limite com o mesmo log', async () => {
  const { pasta, arquivoSessao, emitir, eventos, limpar } = montarCenario()
  try {
    writeFileSync(arquivoSessao, logGrande(400, 2000), 'utf8')
    const { queryFn, chamadas } = queryFalsaQueDevolve(() => 'Texto do historiador.')
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    await h.aoMarco('review', {})
    writeFileSync(arquivoSessao, logGrande(400, 2000), 'utf8')
    await h.aoMarco('conclusao', {})
    assert(chamadas.length === 2, 'duas chamadas: ' + chamadas.length)
    assert(chamadas.every((c) => estimarTokens(c) < 150_000), 'pedidos de ' + chamadas.map((c) => estimarTokens(c)).join(' e ') + ' tokens estimados')
    assert(!eventos.some((e) => e.event === 'historiador-erro'), 'sem historiador-erro: ' + JSON.stringify(eventos))
  } finally {
    limpar()
  }
})

// ---------------------------------------------------------------------- 22
// G.29 — as passagens de bola (`tipo: 'passagem'`) e o evento `agente` (`tipo: 'agente'`).

await verificar('(22a) marco "passagem" escreve uma seção curta "#### <rótulo> — <papel>" com marcador do carimbo, e chama o modelo com a entrada da ferramenta', async () => {
  const { pasta, arquivoSessao, emitir, eventos, limpar } = montarCenario()
  try {
    const { queryFn, chamadas } = queryFalsaQueDevolve(() => 'O techlead entregou as fases 1 e 2; a QA prova C1 e C2.')
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    await h.aoMarco('passagem', { marco: 'entregar_para_qa', papel: 'techlead', input: { observacao: 'tudo ok' }, em: '2026-10-27T10:00:00.000Z' })
    const conteudo = readFileSync(join(pasta, 'historico.md'), 'utf8')
    assert(conteudo.includes('#### Entrega do techlead — techlead'), `esperava o cabeçalho da passagem, veio:\n${conteudo}`)
    assert(conteudo.includes('<!-- historiador: passagem entregar_para_qa 2026-10-27T10:00:00.000Z -->'), 'esperava o marcador com o carimbo do evento')
    assert(conteudo.includes('a QA prova C1 e C2'), 'esperava o corpo do modelo dublê')
    assert(chamadas.length === 1 && chamadas[0].includes('entregar_para_qa') && chamadas[0].includes('tudo ok') && chamadas[0].includes('o techlead'), 'o pedido leva a passagem, o papel e a entrada da ferramenta')
    assert(eventos.some((e) => e.event === 'historiador-escreveu' && e.tipo === 'passagem' && e.marco === 'entregar_para_qa' && e.papel === 'techlead'), 'esperava historiador-escreveu')
  } finally {
    limpar()
  }
})

await verificar('(22b) a mesma passagem (mesmo carimbo) não duplica; a outra rodada (carimbo novo) entra', async () => {
  const { pasta, arquivoSessao, emitir, limpar } = montarCenario()
  try {
    const { queryFn, chamadas } = queryFalsaQueDevolve(() => 'Veredito escrito.')
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    const rodada1 = { marco: 'entregar_veredito_qa', papel: 'qa', input: { veredito: 'reprovado' }, em: '2026-10-27T10:00:00.000Z' }
    await h.aoMarco('passagem', rodada1)
    await h.aoMarco('passagem', rodada1)
    assert(chamadas.length === 1, `a duplicata não chama o modelo de novo (chamadas: ${chamadas.length})`)
    await h.aoMarco('passagem', { ...rodada1, input: { veredito: 'aprovado' }, em: '2026-10-27T11:30:00.000Z' })
    const conteudo = readFileSync(join(pasta, 'historico.md'), 'utf8')
    assert((conteudo.match(/#### Veredito da QA — qa/g) ?? []).length === 2, `duas rodadas, duas seções:\n${conteudo}`)
  } finally {
    limpar()
  }
})

await verificar('(22c) cada passagem com modelo tem rótulo; passagem desconhecida ganha o rótulo genérico "Passagem: <marco>" (não é erro) e a fila segue', async () => {
  const { pasta, arquivoSessao, emitir, eventos, limpar } = montarCenario()
  try {
    const { queryFn, opcoes } = queryFalsaQueDevolve(() => 'texto')
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    const rotulos = { entregar_para_qa: 'Entrega do techlead', entregar_para_revisao: 'Código entregue para a revisão', liberar_publicacao: 'Publicação liberada', entregar_veredito_qa: 'Veredito da QA', pedir_triagem: 'Triagem pedida' }
    let i = 0
    for (const marco of Object.keys(rotulos)) await h.aoMarco('passagem', { marco, papel: 'arquiteta', em: `t${i++}` })
    // Avaliação de 30/10: na VPS as duas passagens do FLUXO-V3 caíram em "passagem desconhecida" — marco novo não pode ser erro.
    await h.aoMarco('passagem', { marco: 'inventada', papel: 'qa', em: 'tx' })
    await h.aoMarco('passagem', { marco: 'pedir_triagem', papel: 'techlead', em: 'ty' })
    const conteudo = readFileSync(join(pasta, 'historico.md'), 'utf8')
    for (const r of Object.values(rotulos)) assert(conteudo.includes(`#### ${r} — `), `faltou a seção "${r}"`)
    assert(conteudo.includes('#### Passagem: inventada — qa'), `a passagem desconhecida ganha o rótulo genérico:\n${conteudo}`)
    assert(!eventos.some((e) => e.event === 'historiador-erro'), `nenhum historiador-erro: ${JSON.stringify(eventos.filter((e) => e.event === 'historiador-erro'))}`)
    assert((conteudo.match(/#### Triagem pedida/g) ?? []).length === 2, 'e o marco seguinte ainda processa')
    assert(opcoes.every((o) => Array.isArray(o.tools) && o.tools.length === 0 && Array.isArray(o.allowedTools) && o.allowedTools.length === 0 && o.maxTurns === 1), `toda chamada vai com tools: [] (e allowedTools: []): ${JSON.stringify(opcoes[0])}`)
  } finally {
    limpar()
  }
})

await verificar('(23) avaliação de 30/10: turno único estourado (error_max_turns ou o erro lançado) ganha UMA segunda tentativa; o custo do result vai em historiador-escreveu', async () => {
  const { pasta, arquivoSessao, emitir, eventos, limpar } = montarCenario()
  try {
    // (a) o `result` com subtype error_max_turns na 1ª chamada; sucesso na 2ª — a seção sai, custo somado das duas, tentativas: 2.
    let chamadas = 0
    const queryFn = () => ({
      // eslint-disable-next-line require-yield -- dublê do SDK: devolve o result sem iterar
      [Symbol.asyncIterator]: async function* () {
        chamadas++
        if (chamadas === 1) yield { type: 'result', subtype: 'error_max_turns', is_error: true, total_cost_usd: 0.002 }
        else yield { type: 'result', subtype: 'success', result: 'A fase passou.', total_cost_usd: 0.003 }
      }
    })
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    await h.aoMarco('fase', { numero: 1, resultado: 'ok' })
    assert(chamadas === 2, `uma segunda tentativa, e só uma (chamadas: ${chamadas})`)
    assert(readFileSync(join(pasta, 'historico.md'), 'utf8').includes('A fase passou.'), 'a seção foi escrita na 2ª tentativa')
    const escreveu = eventos.find((e) => e.event === 'historiador-escreveu' && e.tipo === 'fase')
    assert(escreveu && Math.abs(escreveu.custoUsd - 0.005) < 1e-9 && escreveu.tentativas === 2, `custoUsd somado e tentativas: ${JSON.stringify(escreveu)}`)
    assert(!eventos.some((e) => e.event === 'historiador-erro'), 'sem erro quando a 2ª tentativa dá certo')

    // (b) estoura nas duas: vira historiador-erro com a mensagem do estouro, sem a 3ª chamada; o marco seguinte segue.
    chamadas = 0
    eventos.length = 0
    const queryQueSempreEstoura = () => ({
      // eslint-disable-next-line require-yield -- dublê do SDK: devolve o result sem iterar
      [Symbol.asyncIterator]: async function* () {
        chamadas++
        throw new Error('Reached maximum number of turns (1)')
      }
    })
    const h2 = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn: queryQueSempreEstoura })
    await h2.aoMarco('fase', { numero: 2, resultado: 'ok' })
    assert(chamadas === 2, `duas tentativas e para (chamadas: ${chamadas})`)
    assert(eventos.some((e) => e.event === 'historiador-erro' && e.tipo === 'fase' && /maximum number of turns/.test(e.mensagem)), `vira historiador-erro: ${JSON.stringify(eventos)}`)

    // (c) erro que NÃO é estouro de turno não ganha retry (uma chamada só).
    chamadas = 0
    const queryQueCai = () => ({
      // eslint-disable-next-line require-yield -- dublê do SDK: devolve o result sem iterar
      [Symbol.asyncIterator]: async function* () {
        chamadas++
        throw new Error('ECONNRESET')
      }
    })
    const h3 = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn: queryQueCai })
    await h3.aoMarco('fase', { numero: 3, resultado: 'ok' })
    assert(chamadas === 1, `erro comum: sem retry (chamadas: ${chamadas})`)

    // (d) o custo também vai no review, na história e na passagem com modelo; a linha do agente não tem custo nenhum.
    eventos.length = 0
    const { queryFn: qf } = queryFalsaQueDevolveComCusto('texto', 0.011)
    const h4 = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn: qf })
    await h4.aoMarco('review', {})
    await h4.aoMarco('passagem', { marco: 'entregar_para_qa', papel: 'techlead', em: 'c1' })
    await h4.aoMarco('conclusao', {})
    await h4.aoMarco('agente', { papel: 'qa', motivo: 'inicio', em: 'c2' })
    const comModelo = eventos.filter((e) => e.event === 'historiador-escreveu' && ['review', 'passagem', 'conclusao'].includes(e.tipo))
    assert(comModelo.length === 3 && comModelo.every((e) => e.custoUsd === 0.011 && e.tentativas === undefined), `custoUsd em review/passagem/história (sem "tentativas" quando foi de primeira): ${JSON.stringify(comModelo)}`)
    const agente = eventos.find((e) => e.event === 'historiador-escreveu' && e.tipo === 'agente')
    assert(agente && !('custoUsd' in agente), `a linha do agente não gasta modelo: ${JSON.stringify(agente)}`)
  } finally {
    limpar()
  }
})

await verificar('(24) avaliação de 30/10: registrar_pendencias e responder_triagem viram UMA linha de fato, sem chamar o modelo (e sem duplicar pelo carimbo)', async () => {
  const { pasta, arquivoSessao, emitir, eventos, limpar } = montarCenario()
  try {
    const { queryFn, chamadas } = queryFalsaQueDevolve(() => 'não deveria ser chamado')
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    const pend = { marco: 'registrar_pendencias', papel: 'arquiteta', em: 'p1', input: { pendencias: [{ titulo: 'Medir C4 inteiro', motivo: 'ficou por áreas' }, { titulo: 'Suíte com md5', motivo: 'p-4' }] } }
    await h.aoMarco('passagem', pend)
    await h.aoMarco('passagem', pend)
    await h.aoMarco('passagem', { marco: 'responder_triagem', papel: 'arquiteta', em: 'r1', input: { decisao: 'fase', fases: [{ nome: 'x' }], texto: 'O opcache do host precisa de reload; fase de ambiente, não de código.' } })
    const conteudo = readFileSync(join(pasta, 'historico.md'), 'utf8')
    assert(chamadas.length === 0, `nenhuma chamada ao modelo (chamadas: ${chamadas.length})`)
    assert(conteudo.includes('a Arquiteta registrou 2 pendência(s) (`registrar_pendencias`): Medir C4 inteiro; Suíte com md5'), `a linha das pendências:\n${conteudo}`)
    assert((conteudo.match(/registrou 2 pendência/g) ?? []).length === 1, 'o mesmo carimbo não duplica')
    assert(conteudo.includes('respondeu a triagem (`responder_triagem`) — decisão "fase", 1 fase(s) nova(s): O opcache do host'), `a linha da triagem:\n${conteudo}`)
    assert(!conteudo.includes('#### Pendências registradas') && !conteudo.includes('#### Triagem respondida'), 'sem seção de modelo para essas duas passagens')
    assert(eventos.filter((e) => e.event === 'historiador-escreveu' && e.tipo === 'passagem').every((e) => e.custoUsd === 0), 'o evento sai com custoUsd 0')
    assert(linhaDaPassagemSemModelo('registrar_pendencias', 'arquiteta', {}).includes('registrou as pendência(s)'), 'sem lista, ainda é uma linha')
  } finally {
    limpar()
  }
})

await verificar('(22d) a passagem NÃO consome os eventos: o marco de fase seguinte ainda vê o que aconteceu antes dela', async () => {
  const { pasta, arquivoSessao, emitir, limpar } = montarCenario()
  try {
    acrescentarEvento(arquivoSessao, { event: 'ferramenta-fim', toolUseId: 'antes-da-triagem', saida: 'a fase 4 rodou o teste' })
    const { queryFn, chamadas } = queryFalsaQueDevolve(() => 'texto')
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    await h.aoMarco('passagem', { marco: 'pedir_triagem', papel: 'techlead', em: 'a' })
    assert(chamadas[0].includes('antes-da-triagem'), 'a passagem vê os eventos recentes')
    await h.aoMarco('fase', { numero: 4, resultado: 'ok' })
    assert(chamadas[1].includes('antes-da-triagem'), 'a fase 4 ainda vê o evento de antes da triagem (a passagem não consumiu)')
  } finally {
    limpar()
  }
})

await verificar('(22e) o evento "agente" vira UMA linha no historico.md, sem chamar o modelo; sem historico ou sem pasta, não é erro', async () => {
  const { pasta, arquivoSessao, emitir, eventos, limpar } = montarCenario()
  try {
    const { queryFn, chamadas } = queryFalsaQueDevolve(() => 'não deveria ser chamado')
    const h = iniciarHistoriador({ resumirFasesComModelo: true, pasta, arquivoSessao, emitir, queryFn })
    await h.aoMarco('agente', { papel: 'techlead', motivo: 'troca', em: 'e1' })
    assert(!existsSync(join(pasta, 'historico.md')) && !eventos.some((e) => e.event === 'historiador-erro'), 'sem historico.md ainda: nada escrito e nenhum erro')
    writeFileSync(join(pasta, 'historico.md'), '# Pedido recebido\n', 'utf8')
    await h.aoMarco('agente', { papel: 'techlead', motivo: 'troca', em: 'e1' })
    await h.aoMarco('agente', { papel: 'techlead', motivo: 'troca', em: 'e1' })
    await h.aoMarco('agente', { papel: 'arquiteta', momento: 'triagem', motivo: 'troca', em: 'e2' })
    await h.aoMarco('agente', { papel: 'techlead', motivo: 'retomada', em: 'e3' })
    await h.aoMarco('agente', { papel: 'qa', motivo: 'inicio', em: 'e4' })
    const conteudo = readFileSync(join(pasta, 'historico.md'), 'utf8')
    assert(conteudo.includes('a bola passou para o techlead') && conteudo.includes('a bola passou para a Arquiteta (triagem)'), `as passagens viram frases:\n${conteudo}`)
    assert(conteudo.includes('o techlead retomou a própria conversa') && conteudo.includes('a QA abriu esta etapa'), 'retomada e início também')
    assert((conteudo.match(/a bola passou para o techlead/g) ?? []).length === 1, 'o mesmo evento (mesmo carimbo) não duplica')
    assert(chamadas.length === 0, 'nenhuma chamada ao modelo para uma linha de fato')
    await h.aoMarco('agente', { papel: 'po', motivo: 'inicio', em: 'e5', pasta: join(pasta, 'inexistente') })
    assert(!eventos.some((e) => e.event === 'historiador-erro'), 'pasta que não tem historico.md não é erro')
  } finally {
    limpar()
  }
})

console.log(falhou ? `\nFALHOU: ${falhou} caso(s)` : '\nOK: o historiador escreve por marco, não duplica, sobrevive a erro e drena a fila em fechar()')
process.exit(falhou ? 1 : 0)
