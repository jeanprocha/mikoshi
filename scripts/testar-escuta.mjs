#!/usr/bin/env node
/**
 * TESTE SECO da escuta permanente — `src/main/escuta.ts`, reescrita de
 * 2026-09-09 depois do teste ao vivo do Jean ("vamos fazer o seguinte, ela
 * escuta e responde a tudo!"). Mais o pedaço de `src/main/roteador.ts` que
 * lê o marcador de urgência.
 *
 * Seco quer dizer: nenhum modelo é chamado — não existe mais Haiku de
 * triagem neste arquivo, e `EscutaService` não tem dependência de Electron
 * nem de `iniciativas.ts`, então dá para bundlar com esbuild e testar o
 * código de verdade sem subir o app (mesma técnica de
 * testar-esforco.mjs/testar-persona.mjs).
 *
 * O que ele prova, em ordem:
 *
 *  1. Cinco perguntas seguidas viram cinco turnos — o caso exato que falhou
 *     ao vivo em 2026-09-09 (a terceira pergunta sem nome estourava o teto
 *     de interrupções, que aqui não existe mais).
 *  2. O filtro de eco pega a própria voz dela — inclusive com pequena
 *     variação de transcrição — e deixa passar fala real dele.
 *  3. O teto de interrupções (iniciativas.ts) NUNCA é consultado neste
 *     caminho, mesmo estourado de propósito antes do teste (`EscutaService`
 *     nem recebe `iniciativas` no construtor — não tem como chamá-lo).
 *  4. Fragmento sem conteúdo e transcrição incoerente continuam descartados
 *     de custo zero.
 *  5. Modo discreto: só o nome vira turno; sem nome, descarta como
 *     `discreto-sem-nome`.
 *  6. Frase velha (acima de `LIMITE_IDADE_MS`) é descartada como `velha`,
 *     não respondida tarde — com e sem o nome.
 *  7. O nome pula a "porta" (não há mais porta) e o roteador aplica "um
 *     degrau a mais de esforço" (`esforcoDe`/`decidirRoteamento`/
 *     `palpitarComplexidade`, roteador.ts).
 *  8. `escuta-decisao` sai em TODOS os caminhos (passou e cada motivo de
 *     descarte), com os campos certos (`comNome`, `tamanho`, `stt_ms`,
 *     `total_ms`) e SEM o texto integral — só os 40 primeiros caracteres,
 *     e só quando descartada.
 *  9. G.10.8 (full-duplex, docs/G10-CONVERSA.md §10.8): o filtro de eco
 *     reconhece a voz de PRODUÇÃO de hoje (mistura af_nova:0,15 sobre
 *     pf_dora, velocidade 0,85) mesmo no pior caso medido de verdade —
 *     `voice/_medir_eco_voz_nova.py`, 2026-09-10 — em que o Whisper
 *     transcreveu "Mikoshi, que horas são?" como "Mikoshi e que oração?"
 *     (similaridade real 0,714). É por isso que `LIMIAR_SIMILARIDADE_ECO`
 *     caiu de 0,72 para 0,65 nesta entrega.
 * 10. `filtrarParcial` (G.10.11) reusa os mesmos filtros de `processar` para
 *     texto ainda em voo, sem checar idade nem gravar `escuta-decisao`.
 * 11. G.24 §2.2/A1: o "tchau" fantasma — uma alucinação clássica do Whisper
 *     ("Tchau, tchau.", inclusive repetida) NUNCA vira turno sem o nome
 *     dela, e é `alucinacao`, não `incoerente`, mesmo quando a repetição
 *     também bateria no filtro de incoerência.
 * 12. G.24 §2.2/A1: frase curta sem nome só passa se o PC não estiver
 *     ocioso (`ocioso` injetado no construtor); frase longa ignora o
 *     ocioso e guarda o comportamento de sempre.
 *
 * Rode com `npm run test:escuta`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

/** Mesma técnica de testar-esforco.mjs/testar-persona.mjs: bundle dentro do repo, para o Node achar `node_modules`. */
function bundlar(entrada, externos = []) {
  const dir = mkdtempSync(join(DIST_TESTE, 'escuta-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: [...externos, ...EXTERNOS_DE_TESTE],
    outfile
  })
  return outfile
}

const { EscutaService } = await import(pathToFileURL(bundlar('src/main/escuta.ts')).href)
const { esforcoDe, decidirRoteamento, palpitarComplexidade } = await import(
  pathToFileURL(bundlar('src/main/roteador.ts')).href
)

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

/** Captura os eventos que a escuta grava — usado para provar o item 8 da entrega (`escuta-decisao`). */
function novoLog() {
  const eventos = []
  return { eventos, log: { write: (evento, dados) => eventos.push({ evento, dados }) } }
}

// ============================================================ 1) cinco perguntas seguidas
await verificar('(1) cinco perguntas seguidas, sem nome, viram cinco turnos — o caso que falhou ao vivo', async () => {
  const { log } = novoLog()
  const escuta = new EscutaService({ log })

  for (let i = 1; i <= 5; i++) {
    const r = await escuta.processar(`pergunta numero ${i} sobre um assunto qualquer`, i * 1000)
    assert(
      r.tipo === 'turno' && r.urgente === false,
      `pergunta ${i} deveria virar turno normal, veio ${JSON.stringify(r)}`
    )
    assert(r.texto === `pergunta numero ${i} sobre um assunto qualquer`, `texto errado na pergunta ${i}: "${r.texto}"`)
  }
})

// ============================================================ 2) filtro de eco
await verificar('(2) filtro de eco: pega a voz dela com pequena variação, deixa passar fala real dele', async () => {
  const escuta = new EscutaService({})

  const original = 'o deploy passou e o review achou um teste frouxo'
  const variacao = 'o deploy passou e o revio achou um teste frouxo' // pequeno erro de transcrição

  escuta.registrarFalaIniciada(original, 1000)
  escuta.registrarFalaConfirmada(original, 3000) // terminou de tocar em 3000ms

  // Dentro da janela (fim + folga curta): é eco, descartada.
  const r1 = await escuta.processar(variacao, 3500)
  assert(r1.tipo === 'nada', `esperava 'nada' (eco), veio ${JSON.stringify(r1)}`)

  // Fala real dele, dita com o nome — bem diferente do que ela falou, e fora
  // de qualquer janela de eco: prova que o filtro não é "trava tudo".
  const r2 = await escuta.processar('Mikoshi, que horas são em Tóquio agora', 20_000)
  assert(r2.tipo === 'turno' && r2.urgente === true, `esperava um turno urgente, veio ${JSON.stringify(r2)}`)
  assert(r2.texto === 'que horas são em Tóquio agora', `comando errado: "${r2.texto}"`)
})

// ============================================================ 3) teto de interrupções nunca é consultado
await verificar('(3) o teto de interrupções nunca é consultado neste caminho, mesmo "estourado"', async () => {
  // `EscutaService` nem aceita `iniciativas` no construtor — não tem como
  // chamar `podeInterromper`/`registrarInterrupcao`. Um `iniciativas` que
  // EXPLODE se qualquer método for chamado prova isso: se alguma linha
  // esquecida ainda tentasse consultar o teto, este teste falharia por
  // exceção em vez de silenciosamente passar.
  const iniciativasQueExplode = {
    podeInterromper: () => {
      throw new Error('escuta.ts não deveria mais chamar podeInterromper')
    },
    registrarInterrupcao: () => {
      throw new Error('escuta.ts não deveria mais chamar registrarInterrupcao')
    },
    guardarParaAVolta: () => {
      throw new Error('escuta.ts não deveria mais chamar guardarParaAVolta')
    }
  }
  // Passado só para provar que, MESMO presente, nada aqui o usa — `Opcoes`
  // de escuta.ts nem declara este campo; um objeto extra é ignorado.
  const escuta = new EscutaService({ iniciativas: iniciativasQueExplode })

  // Seis perguntas sem nome — mais que qualquer teto de iniciativas.ts (3/hora)
  // já usado no projeto — todas deveriam virar turno sem exceção nenhuma.
  for (let i = 1; i <= 6; i++) {
    const r = await escuta.processar(`sera que isso conta pro teto numero ${i}`, i * 1000)
    assert(r.tipo === 'turno', `pergunta ${i} deveria ter virado turno, veio ${JSON.stringify(r)}`)
  }
})

// ============================================================ 4) fragmento e incoerência
await verificar('(4) fragmento sem conteúdo e transcrição incoerente continuam descartados', async () => {
  const { eventos, log } = novoLog()
  const escuta = new EscutaService({ log })

  const rVazio = await escuta.processar('e', 1000)
  assert(rVazio.tipo === 'nada', `esperava descarte de fragmento vazio, veio ${JSON.stringify(rVazio)}`)

  const rIncoerente = await escuta.processar('legal legal legal legal muito legal', 2000)
  assert(rIncoerente.tipo === 'nada', `esperava descarte de incoerência, veio ${JSON.stringify(rIncoerente)}`)

  const motivos = eventos.filter((e) => e.evento === 'escuta-decisao').map((e) => e.dados.motivo)
  assert(motivos.includes('vazia'), `esperava um descarte 'vazia', veio ${JSON.stringify(motivos)}`)
  assert(motivos.includes('incoerente'), `esperava um descarte 'incoerente', veio ${JSON.stringify(motivos)}`)
})

// ============================================================ 5) modo discreto
await verificar('(5) modo discreto: só o nome vira turno; sem nome é descartado como discreto-sem-nome', async () => {
  const { eventos, log } = novoLog()
  const escuta = new EscutaService({ log })

  const rSemNome = await escuta.processar('sera que ja saiu a nova versao do driver da gpu', 1000, true)
  assert(rSemNome.tipo === 'nada', `discreto sem nome deveria descartar: ${JSON.stringify(rSemNome)}`)

  const rComNome = await escuta.processar('Mikoshi, que horas sao', 2000, true)
  assert(
    rComNome.tipo === 'turno' && rComNome.urgente === true,
    `nome em modo discreto ainda deveria virar turno (quem cala a voz é falar()): ${JSON.stringify(rComNome)}`
  )

  const ultimoDescarte = eventos.filter((e) => e.evento === 'escuta-decisao' && e.dados.motivo).pop()
  assert(
    ultimoDescarte?.dados.motivo === 'discreto-sem-nome',
    `esperava motivo 'discreto-sem-nome', veio ${JSON.stringify(ultimoDescarte)}`
  )
})

// ============================================================ 6) frase velha
await verificar('(6) frase velha é descartada, não respondida tarde — com e sem o nome', async () => {
  const { eventos, log } = novoLog()
  const escuta = new EscutaService({ log })

  // "Chegou" em 0, mas só foi decidida 40s depois — bem acima do limite (a
  // constante em escuta.ts fica entre 20 e 30s).
  const chegadaMs = 0
  const rSemNome = await escuta.processar('sera que ainda faz sentido essa pergunta', 40_000, false, {
    chegadaMs,
    sttMs: 200
  })
  assert(rSemNome.tipo === 'nada', `frase velha sem nome deveria ser descartada: ${JSON.stringify(rSemNome)}`)

  const rComNome = await escuta.processar('Mikoshi, que horas sao', 40_000, false, { chegadaMs, sttMs: 200 })
  assert(rComNome.tipo === 'nada', `frase velha COM nome também deveria ser descartada: ${JSON.stringify(rComNome)}`)

  // Dentro do limite (5s depois): vira turno normalmente.
  const rFresca = await escuta.processar('essa pergunta ainda faz sentido', 5000, false, { chegadaMs, sttMs: 200 })
  assert(rFresca.tipo === 'turno', `frase fresca não deveria ser descartada: ${JSON.stringify(rFresca)}`)

  const motivos = eventos.filter((e) => e.evento === 'escuta-decisao').map((e) => e.dados.motivo)
  assert(motivos.filter((m) => m === 'velha').length === 2, `esperava 2 descartes 'velha', veio ${JSON.stringify(motivos)}`)
})

// ============================================================ 7) nome e esforço
await verificar('(7) a fala com o nome vira turno urgente, e o roteador sobe um degrau de esforço', async () => {
  const escuta = new EscutaService({})

  const r = await escuta.processar('Mikoshi, roda o verify no projeto', 1000)
  assert(r.tipo === 'turno' && r.urgente === true, `esperava turno urgente, veio ${JSON.stringify(r)}`)
  assert(r.texto === 'roda o verify no projeto', `comando errado: "${r.texto}"`)

  // Sem nome, mesmo pedido: vira turno normal (não urgente) — a única
  // diferença que o nome faz é esta.
  const rSemNome = await escuta.processar('roda o verify no projeto', 2000)
  assert(rSemNome.tipo === 'turno' && rSemNome.urgente === false, `esperava turno não-urgente, veio ${JSON.stringify(rSemNome)}`)

  // O roteador: um turno de voz comum PUXA o esforço para baixo; urgente
  // (o nome foi dito) DESLIGA esse puxão — "um degrau a mais" que o mesmo
  // pedido teria se só tivesse vindo por voz sem nome.
  assert(esforcoDe('media', true, false) === 'low', 'turno de voz comum deveria cair para low')
  assert(esforcoDe('media', true, true) === 'medium', 'urgente deveria manter o esforço cheio da complexidade')
  assert(esforcoDe('alta', true, true) === 'high', 'urgente em alta deveria manter high, não cair para medium')

  const semUrgencia = decidirRoteamento('media', true, false)
  const comUrgencia = decidirRoteamento('media', true, true)
  assert(semUrgencia.esforco === 'low' && comUrgencia.esforco === 'medium', JSON.stringify({ semUrgencia, comUrgencia }))

  // O marcador (o mesmo esquema de MARCADOR_VOZ/MARCADOR_URGENTE de index.ts).
  const palpite = palpitarComplexidade('roda o verify no projeto [voz] [urgente]')
  assert(palpite.porVoz === true && palpite.urgente === true, JSON.stringify(palpite))
})

// ============================================================ 8) escuta-decisao em todos os caminhos
await verificar('(8) escuta-decisao sai em todos os caminhos, com os campos certos e sem o texto integral', async () => {
  const { eventos, log } = novoLog()
  const escuta = new EscutaService({ log })

  escuta.registrarFalaIniciada('sentenca dela para o teste de eco', 1000)
  escuta.registrarFalaConfirmada('sentenca dela para o teste de eco', 2000)

  await escuta.processar('sentenca dela pra o teste de eco', 2500) // eco (pequena variação)
  await escuta.processar('e', 3000) // vazia
  await escuta.processar('legal legal legal legal muito legal', 4000) // incoerente
  await escuta.processar('um pedido normal sem nenhum problema', 5000, false, { chegadaMs: 0, sttMs: 300 }) // passa

  const decisoes = eventos.filter((e) => e.evento === 'escuta-decisao').map((e) => e.dados)
  assert(decisoes.length === 4, `esperava 4 eventos, veio ${decisoes.length}`)

  for (const d of decisoes) {
    assert(typeof d.passou === 'boolean', `'passou' deveria ser booleano: ${JSON.stringify(d)}`)
    assert(typeof d.comNome === 'boolean', `'comNome' deveria ser booleano: ${JSON.stringify(d)}`)
    assert(typeof d.tamanho === 'number' && d.tamanho > 0, `'tamanho' deveria ser um número positivo: ${JSON.stringify(d)}`)
    assert('stt_ms' in d && 'total_ms' in d, `deveria ter os campos de tempo: ${JSON.stringify(d)}`)
    if (d.passou) {
      assert(d.motivo === null, `um turno que passou não deveria ter motivo: ${JSON.stringify(d)}`)
      assert(!('trecho' in d), `NUNCA deveria gravar trecho de texto quando passou: ${JSON.stringify(d)}`)
    } else {
      assert(typeof d.motivo === 'string', `descarte deveria ter motivo: ${JSON.stringify(d)}`)
      assert(typeof d.trecho === 'string' && d.trecho.length <= 40, `trecho deveria existir e ter no máximo 40 caracteres: ${JSON.stringify(d)}`)
    }
  }

  const passouCom = decisoes.find((d) => d.passou)
  assert(passouCom.stt_ms === 300, `stt_ms deveria vir do que foi passado: ${JSON.stringify(passouCom)}`)
  assert(typeof passouCom.total_ms === 'number', `total_ms deveria ter sido calculado: ${JSON.stringify(passouCom)}`)

  const motivos = decisoes.filter((d) => !d.passou).map((d) => d.motivo)
  assert(motivos.includes('eco'), `esperava um 'eco': ${JSON.stringify(motivos)}`)
  assert(motivos.includes('vazia'), `esperava um 'vazia': ${JSON.stringify(motivos)}`)
  assert(motivos.includes('incoerente'), `esperava um 'incoerente': ${JSON.stringify(motivos)}`)
})

// ============================================================ 9) eco contra a voz nova (G.10.8)
await verificar(
  '(9) filtro de eco reconhece a voz de produção de hoje mesmo no pior caso medido (voice/_medir_eco_voz_nova.py)',
  async () => {
    const escuta = new EscutaService({})

    // Caso REAL medido em 2026-09-10 contra a voz de produção (mistura
    // af_nova:0,15 sobre pf_dora, velocidade 0,85, sidecar.py): o Whisper
    // (mesmo modelo do sidecar) transcreveu a própria fala dela errado o
    // bastante para quase escapar do filtro — similaridade real 0,714,
    // ACIMA do limiar antigo (0,72) só por pouco a menos, e seria perdida
    // (o Whisper erra tipicamente PARA MENOS, não para mais — ver o
    // comentário de LIMIAR_SIMILARIDADE_ECO em escuta.ts).
    const original = 'Mikoshi, que horas são?'
    const transcritoDeVolta = 'Mikoshi e que oração?' // o que o Whisper realmente devolveu

    escuta.registrarFalaIniciada(original, 1000)
    escuta.registrarFalaConfirmada(original, 1800) // fala curta, termina rápido

    const r = await escuta.processar(transcritoDeVolta, 2200) // dentro da folga curta (FOLGA_ECO_MS)
    assert(
      r.tipo === 'nada',
      `o filtro deveria reconhecer o pior caso medido como eco (similaridade real 0,714) — veio ${JSON.stringify(r)}. Se isto falhar, LIMIAR_SIMILARIDADE_ECO subiu de novo sem remedir contra a voz atual.`
    )

    // Continua discriminando fala genuinamente diferente: mesmo "horário"
    // sendo um tema parecido, um pedido real dele (com o nome, fora da
    // janela de eco) não pode ser engolido pelo limiar mais folgado.
    const r2 = await escuta.processar('Mikoshi, que horas são em Tóquio agora', 30_000)
    assert(r2.tipo === 'turno' && r2.urgente === true, `esperava um turno urgente, veio ${JSON.stringify(r2)}`)
  }
)

// ============================================================ 10) filtrarParcial (G.10.11 — especulação no ambiente)
await verificar(
  '(10) filtrarParcial: os mesmos filtros baratos de processar (eco/vazio/incoerente/discreto), sem checar idade nem gravar escuta-decisao',
  async () => {
    const { eventos, log } = novoLog()
    const escuta = new EscutaService({ log })

    // Eco: mesma janela/limiar de `processar` — reusa `ehVozDela` de verdade,
    // não uma cópia da lógica.
    const original = 'sentenca dela para o teste de eco parcial'
    escuta.registrarFalaIniciada(original, 1000)
    escuta.registrarFalaConfirmada(original, 2000)
    const motivoEco = escuta.filtrarParcial('sentenca dela pra o teste de eco parcial', 2500, false)
    assert(motivoEco === 'eco', `esperava 'eco', veio ${JSON.stringify(motivoEco)}`)

    // Vazio e incoerente: mesmos filtros de sempre.
    assert(escuta.filtrarParcial('e', 3000, false) === 'vazia', 'fragmento sem conteúdo deveria dar "vazia"')
    assert(
      escuta.filtrarParcial('legal legal legal legal muito legal', 3000, false) === 'incoerente',
      'transcrição incoerente deveria dar "incoerente"'
    )

    // Discreto sem nome: mesma exceção de `processar`.
    assert(
      escuta.filtrarParcial('sera que ja saiu a nova versao do driver', 3000, true) === 'discreto-sem-nome',
      'discreto sem nome deveria dar "discreto-sem-nome"'
    )
    assert(
      escuta.filtrarParcial('Mikoshi, que horas sao', 3000, true) === null,
      'discreto COM nome deveria passar (null)'
    )

    // Passa: um pedido normal, fora da janela de eco, sem discreto.
    assert(
      escuta.filtrarParcial('um pedido normal e comprido o bastante', 3000, false) === null,
      'pedido normal deveria passar (null)'
    )

    // NÃO checa frase velha: um texto "de agora" (a fala ainda está
    // acontecendo) nunca é filtrado por idade, mesmo que fosse able a checar.
    // (filtrarParcial nem recebe `tempos`/`chegadaMs` — só prova que a
    // assinatura não tem como aplicar essa checagem.)
    assert(escuta.filtrarParcial.length === 3, 'filtrarParcial não deveria aceitar um 4º parâmetro de tempos/idade')

    // NÃO grava escuta-decisao: nenhuma das chamadas acima deixou rastro no
    // log — esse evento continua sendo "um por FRASE OUVIDA" (a final).
    const decisoes = eventos.filter((e) => e.evento === 'escuta-decisao')
    assert(decisoes.length === 0, `filtrarParcial não deveria gravar 'escuta-decisao', veio ${decisoes.length}`)
  }
)

// ============================================================ 11) o "tchau" fantasma (G.24 §2.2/A1)
await verificar(
  '(11) alucinação do Whisper ("Tchau, tchau." e afins) nunca vira turno sem o nome — e não é "incoerente"',
  async () => {
    const { eventos, log } = novoLog()
    const escuta = new EscutaService({ log })

    // "Tchau, tchau." sem nome: alucinação clássica, descartada.
    const r1 = await escuta.processar('Tchau, tchau.', 1000)
    assert(r1.tipo === 'nada', `esperava descarte da alucinação, veio ${JSON.stringify(r1)}`)

    // Com o nome, a mesma frase passa — o nome é a única saída.
    const r2 = await escuta.processar('Mikoshi, tchau', 2000)
    assert(
      r2.tipo === 'turno' && r2.urgente === true,
      `com o nome deveria virar turno, veio ${JSON.stringify(r2)}`
    )
    assert(r2.texto === 'tchau', `comando errado: "${r2.texto}"`)

    // "Tchau, tchau, tchau." (3x): também cairia em pareceIncoerente (3
    // palavras, uma única variedade) — mas o motivo certo é 'alucinacao',
    // checada ANTES, não 'incoerente'.
    const r3 = await escuta.processar('Tchau, tchau, tchau.', 3000)
    assert(r3.tipo === 'nada', `esperava descarte, veio ${JSON.stringify(r3)}`)

    const motivos = eventos.filter((e) => e.evento === 'escuta-decisao').map((e) => e.dados.motivo)
    assert(
      motivos.filter((m) => m === 'alucinacao').length === 2,
      `esperava 2 descartes 'alucinacao' (a simples e a repetida 3x), veio ${JSON.stringify(motivos)}`
    )
    assert(!motivos.includes('incoerente'), `"Tchau, tchau, tchau." não deveria sair como 'incoerente': ${JSON.stringify(motivos)}`)
  }
)

// ============================================================ 12) ociosidade: frase curta sem nome (G.24 §2.2/A1)
await verificar(
  '(12) frase curta sem nome só passa se o PC não estiver ocioso; frase longa ignora o ocioso',
  async () => {
    const { eventos: eventosOcioso, log: logOcioso } = novoLog()
    const escutaOciosa = new EscutaService({ log: logOcioso, ocioso: () => true })
    const rOcioso = await escutaOciosa.processar('abre o navegador', 1000)
    assert(rOcioso.tipo === 'nada', `PC ocioso: frase curta sem nome deveria descartar, veio ${JSON.stringify(rOcioso)}`)
    const motivosOcioso = eventosOcioso.filter((e) => e.evento === 'escuta-decisao').map((e) => e.dados.motivo)
    assert(motivosOcioso.includes('ociosidade'), `esperava motivo 'ociosidade', veio ${JSON.stringify(motivosOcioso)}`)

    const escutaAtiva = new EscutaService({ ocioso: () => false })
    const rAtivo = await escutaAtiva.processar('abre o navegador', 1000)
    assert(
      rAtivo.tipo === 'turno' && rAtivo.urgente === false,
      `PC ativo: a mesma frase deveria virar turno, veio ${JSON.stringify(rAtivo)}`
    )

    // Sem `ocioso` nenhum passado (comportamento antigo preservado): passa.
    const escutaSemFuncao = new EscutaService({})
    const rSemFuncao = await escutaSemFuncao.processar('abre o navegador', 1000)
    assert(
      rSemFuncao.tipo === 'turno',
      `sem função 'ocioso', o comportamento antigo (sempre passa) deveria valer: ${JSON.stringify(rSemFuncao)}`
    )

    // Frase LONGA (> 3 palavras): ocioso não filtra — guarda o comportamento de sempre.
    const escutaOciosaFraseLonga = new EscutaService({ ocioso: () => true })
    const rLonga = await escutaOciosaFraseLonga.processar('pergunta numero um sobre um assunto qualquer', 1000)
    assert(
      rLonga.tipo === 'turno',
      `frase longa deveria ignorar o ocioso e virar turno: ${JSON.stringify(rLonga)}`
    )
  }
)

rmSync(DIST_TESTE, { recursive: true, force: true })

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log(
  '\nOK: escuta permanente — cinco perguntas seguidas viram cinco turnos, eco filtrado (inclusive contra a voz nova, G.10.8), teto de interrupções nunca consultado, discreto e frase velha descartados, nome sobe esforço, escuta-decisao correta em todos os caminhos, filtrarParcial (G.10.11) reusa os mesmos filtros sem checar idade nem duplicar o log, alucinação do Whisper (G.24 §2.2/A1) nunca vira turno sem o nome, e frase curta sem nome respeita a ociosidade do PC'
)
