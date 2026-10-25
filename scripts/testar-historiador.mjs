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

const { iniciarHistoriador } = await import(pathToFileURL(join(process.cwd(), 'ponte', 'historiador.mjs')).href)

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
      [Symbol.asyncIterator]: async function* () {
        const resultado = await respostaFn(config.prompt)
        yield { type: 'result', subtype: 'success', result: resultado }
      }
    }
  }
  return { queryFn, chamadas, opcoes }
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
    const h = iniciarHistoriador({ pasta, arquivoSessao, emitir, queryFn })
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
      const h = iniciarHistoriador({ pasta, arquivoSessao, emitir, queryFn })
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
    const h = iniciarHistoriador({ pasta, arquivoSessao, emitir, queryFn })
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
    const h = iniciarHistoriador({ pasta, arquivoSessao, emitir, queryFn })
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
    const h = iniciarHistoriador({ pasta, arquivoSessao, emitir, queryFn })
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
    const h = iniciarHistoriador({ pasta, arquivoSessao, emitir, queryFn })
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
    const h1 = iniciarHistoriador({ pasta: null, arquivoSessao, emitir: () => {}, queryFn })
    await h1.aoMarco('fase', { numero: 1, resultado: 'ok', home, slug })
    assert(existsSync(join(emAtividades, 'historico.md')), 'deveria ter escrito em atividades/<slug> (ainda não arquivada)')

    // Agora "arquivada" — backlog/<slug> passa a existir e deve VENCER atividades/<slug>.
    mkdirSync(emBacklog, { recursive: true })
    const h2 = iniciarHistoriador({ pasta: null, arquivoSessao, emitir: () => {}, queryFn })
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
      const h = iniciarHistoriador({ pasta: null, arquivoSessao, emitir: (e) => eventos.push(e), queryFn })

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

console.log(falhou ? `\nFALHOU: ${falhou} caso(s)` : '\nOK: o historiador escreve por marco, não duplica, sobrevive a erro e drena a fila em fechar()')
process.exit(falhou ? 1 : 0)
