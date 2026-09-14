#!/usr/bin/env node
/**
 * TESTE SECO do G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9) — "Aprovar o
 * plano pela tela".
 *
 * Seco: nenhum SSH de verdade. `trabalho.ts` não depende de Electron (mesmo
 * achado de `testar-releitura.mjs`) — bundlamos com esbuild e instanciamos
 * `TrabalhoService` de verdade, com dublês no lugar do mundo (`projetos`,
 * `emit`, `log`, `lixeira`). O que precisa de SSH de verdade
 * (`responderArquiteta`, o depósito em si) fica de fora — não é o que este
 * arquivo prova; ver o roteiro de teste no app (§4/§9 do doc) para isso.
 *
 * O que prova, em ordem:
 *  1. `validarDecisaoDoPlano` — decisão fora de aprovar/reprovar, texto
 *     acima de 4000 caracteres, reprovar sem comentário (inclusive só
 *     espaço), aprovar sem comentário vira "Aprovado pela tela.", e o texto
 *     do Jean sai aparado nos dois casos.
 *  2. `turnoSinteticoDecisaoDoPlano` — o texto do turno sintético injetado
 *     na conversa: aprovar não menciona "o que ele pediu"; reprovar inclui
 *     o texto dele; os dois dizem para NÃO chamar `responder_a_arquiteta` e
 *     pedem UMA frase, não um parágrafo.
 *  3. `TrabalhoService.gatesDoPlano` — só `gate-plano` entra (uma `pergunta`
 *     comum fica fora), slug/titulo vêm de `atividadesVivas` quando já
 *     sincronizados (podem chegar depois — o gate aparece sem eles antes),
 *     ordenado por apelido.
 *  4. `emitirGates` — emite `gates-do-plano` com o estado atual.
 *  5. `marcarDecididoPelaTela`/`foiDecididoPelaTela` — o gate some da lista
 *     assim que a tela decide, mesmo antes do eco da VPS confirmar; uma
 *     pergunta NOVA (outro id) não é confundida com a decisão antiga.
 *  6. O eco da VPS (`case 'resposta'`, via `tratarLinha`) limpa `perguntas`
 *     E `decisoesPelaTela`, e emite `gates-do-plano` vazio.
 *  7. `case 'pergunta'` (via `tratarLinha`) emite `gates-do-plano` NA HORA —
 *     antes mesmo de `sincronizarAtividadesVivas` poder trazer o slug.
 *  8. G.17 §A — `perguntasAbertas`/`emitirPerguntas`: o irmão de
 *     `gatesDoPlano`/`emitirGates` para perguntas COMUNS. `opcoes`/
 *     `recomendacao` chegam intactos do JSON de `pergunta` (`tratarLinha`)
 *     até `perguntasAbertas()`, só tipo 'pergunta' entra (gate-plano fica
 *     fora), e a decisão pela tela também os exclui da lista.
 *  9. G.17 §A — `textoFinalDaRespostaPergunta`: o texto final montado em
 *     cada caso ("opcao" sozinha, "texto" sozinho, os dois juntos), a
 *     recusa quando "opcao" não bate com nenhum rótulo da pergunta, e a
 *     recusa "nem opção nem texto".
 * 10. G.17 §A — `turnoSinteticoRespostaPergunta`: o turno sintético da
 *     pergunta comum, irmão de `turnoSinteticoDecisaoDoPlano`.
 * 11. G.24 §3.D (docs/G24-ANALISE-DE-USO-E-UX.md §3.D, "o gate como
 *     checklist") — `fases`/`decisoes` de um evento `pergunta` (gate-plano)
 *     chegam intactas em `gatesDoPlano()` e no `gates-do-plano` emitido na
 *     hora, ao lado do `texto` em prosa de sempre.
 * 12. G.24 §3.D — compatibilidade: um gate-plano SEM `fases`/`decisoes` (uma
 *     ponte anterior a esta etapa) não ganha essas chaves no `GateDoPlano`
 *     (nunca `undefined` solto) — é o que deixa `CartaoDecisao.tsx` cair
 *     para a prosa de `texto` sem precisar checar `undefined` versus
 *     ausente.
 *
 * Rode com `npm run test:gate-do-plano`.
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { dirname, join } from 'path'
import { pathToFileURL, fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
// DENTRO de node_modules/ (já ignorado pelo git), não em os.tmpdir(): desde
// que trabalho.ts passou a importar `./sshVps` (G.15, alavanca (a) — ssh2
// como dependência de verdade), o bundle ESM precisa resolver `ssh2` como
// pacote EXTERNO em tempo de execução, e a resolução de specifier nu do Node
// sobe os ancestrais do arquivo procurando um `node_modules/<pacote>` — um
// tmp fora da árvore do projeto nunca encontraria `ssh2` (achado corrigindo
// este teste em G.15 (d), 2026-09-11; ver o mesmo comentário em
// testar-aviso-direto.mjs).
const tmp = mkdtempSync(join(RAIZ, 'node_modules', '.tmp-gate-do-plano-'))
const bundle = join(tmp, 'trabalho.mjs')

execFileSync(
  'npx',
  [
    'esbuild',
    join(RAIZ, 'src/main/trabalho.ts'),
    '--bundle',
    '--format=esm',
    '--platform=node',
    // ssh2 é dependência de verdade de `./sshVps` — nada aqui usa SSH real,
    // então fica de fora do pacote em vez de forçar o bundler a resolver o
    // binding nativo dela.
    '--external:ssh2',
    `--outfile=${bundle}`
  ],
  { stdio: 'pipe', shell: process.platform === 'win32' }
)

const {
  TrabalhoService,
  validarDecisaoDoPlano,
  turnoSinteticoDecisaoDoPlano,
  turnoSinteticoRespostaPergunta,
  textoFinalDaRespostaPergunta
} = await import(pathToFileURL(bundle).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

/** Um serviço de verdade, com dublês no lugar do mundo — mesmo molde de testar-releitura.mjs. */
function montar() {
  const perguntadas = []
  const avisados = []
  const logado = []
  const emitidos = []
  const svc = new TrabalhoService({
    raizProjeto: RAIZ,
    log: { write: (event, dados) => logado.push({ event, ...dados }) },
    projetos: { listar: () => [], obter: () => null, atualizarSessao: () => {} },
    emit: (evt) => emitidos.push(evt),
    lixeira: { guardar: () => {} },
    aoPerguntar: (apelido, p) => perguntadas.push({ apelido, id: p.id }),
    aoAvisar: (apelido, a) => avisados.push({ apelido, id: a.id })
  })
  return { svc, perguntadas, avisados, logado, emitidos }
}

const projeto = { apelido: 'testes', host: 'mikoshi', pasta: '/home/jean/projetos/testes' }
const fimMudo = { concluir: () => {}, abortar: () => {} }

// =============================================================================
console.log('\n1. validarDecisaoDoPlano — a forma do payload, antes de qualquer ida à VPS')
// =============================================================================
{
  const invalida = validarDecisaoDoPlano('talvez', 'x')
  ok(invalida.ok === false, 'decisão fora de "aprovar"/"reprovar": recusada')

  const textoGrandeDemais = validarDecisaoDoPlano('aprovar', 'x'.repeat(4001))
  ok(textoGrandeDemais.ok === false, 'texto acima de 4000 caracteres: recusado')

  const textoNoLimite = validarDecisaoDoPlano('aprovar', 'x'.repeat(4000))
  ok(textoNoLimite.ok === true, 'texto com exatamente 4000 caracteres: aceito')

  const naoString = validarDecisaoDoPlano('aprovar', 42)
  ok(naoString.ok === false, 'texto que não é string: recusado')

  const reprovarVazio = validarDecisaoDoPlano('reprovar', '')
  ok(reprovarVazio.ok === false, 'reprovar sem comentário: recusado — é o que ela usa para revisar')

  const reprovarSoEspaco = validarDecisaoDoPlano('reprovar', '   ')
  ok(
    reprovarSoEspaco.ok === false,
    'reprovar com comentário só de espaço: recusado (aparado antes de checar)'
  )

  const aprovarVazio = validarDecisaoDoPlano('aprovar', '')
  ok(
    aprovarVazio.ok === true && aprovarVazio.textoFinal === 'Aprovado pela tela.',
    'aprovar sem comentário: texto padrão "Aprovado pela tela."'
  )

  const reprovarComTexto = validarDecisaoDoPlano('reprovar', '  falta o teste da fase 2  ')
  ok(
    reprovarComTexto.ok === true && reprovarComTexto.textoFinal === 'falta o teste da fase 2',
    'reprovar com comentário: aparado, preservado'
  )

  const aprovarComTexto = validarDecisaoDoPlano('aprovar', '  ótimo, pode seguir  ')
  ok(
    aprovarComTexto.ok === true && aprovarComTexto.textoFinal === 'ótimo, pode seguir',
    'aprovar com comentário: aparado, preservado (não vira o texto padrão)'
  )
}

// =============================================================================
console.log('\n2. turnoSinteticoDecisaoDoPlano — o turno injetado na conversa')
// =============================================================================
{
  const aprovado = turnoSinteticoDecisaoDoPlano('dkt', 'aprovar', 'Aprovado pela tela.')
  ok(
    aprovado.startsWith('[arquiteta:dkt]'),
    'começa com o marcador de origem, como aoPerguntar/aoAvisar'
  )
  ok(aprovado.includes('acabou de aprovar o plano pela tela'), 'diz que aprovou')
  ok(
    aprovado.includes('NÃO chame responder_a_arquiteta'),
    'instrui a não responder de novo por cima'
  )
  ok(!aprovado.includes('o que ele pediu foi'), 'aprovar: sem a frase do que foi pedido')
  ok(aprovado.includes('em uma frase'), 'pede UMA frase, não um parágrafo falado em voz alta')

  const reprovado = turnoSinteticoDecisaoDoPlano('dkt', 'reprovar', 'falta o teste da fase 2')
  ok(reprovado.includes('acabou de reprovar o plano pela tela'), 'diz que reprovou')
  ok(
    reprovado.includes('o que ele pediu foi: falta o teste da fase 2.'),
    'reprovar: inclui o texto do Jean'
  )
  ok(
    reprovado.includes('NÃO chame responder_a_arquiteta'),
    'reprovar também instrui a não responder de novo'
  )
}

// =============================================================================
console.log(
  '\n3. gatesDoPlano — só gate-plano, slug/titulo de atividadesVivas, ordenado por apelido'
)
// =============================================================================
{
  const { svc } = montar()
  svc['perguntas'].set('dkt', {
    id: 'p1',
    tipo: 'gate-plano',
    texto: 'aprova?',
    em: '2026-09-11T10:00:00.000Z'
  })
  svc['perguntas'].set('outro', { id: 'p2', tipo: 'pergunta', texto: 'dúvida qualquer' })

  let gates = svc.gatesDoPlano()
  ok(
    gates.length === 1 && gates[0].apelido === 'dkt',
    'só o gate-plano entra — a "pergunta" comum fica fora'
  )
  ok(
    gates[0].texto === 'aprova?' && gates[0].em === '2026-09-11T10:00:00.000Z',
    'texto e em vêm da pergunta'
  )
  ok(
    !('slug' in gates[0]) && !('titulo' in gates[0]),
    'sem atividadesVivas ainda: sem slug/titulo (o slug pode chegar depois)'
  )

  svc['atividadesVivas'] = new Map([
    [
      'dkt',
      {
        projeto: 'dkt',
        titulo: 'Corrigir X',
        estado: 'aguardando-ok',
        slug: 'dkt-2026-09-11-corrigir-x',
        fases: []
      }
    ]
  ])
  gates = svc.gatesDoPlano()
  ok(
    gates[0].slug === 'dkt-2026-09-11-corrigir-x' && gates[0].titulo === 'Corrigir X',
    'com atividadesVivas sincronizado: slug e título entram'
  )

  svc['perguntas'].set('zeta', { id: 'z1', tipo: 'gate-plano', texto: 'a' })
  svc['perguntas'].set('alfa', { id: 'a1', tipo: 'gate-plano', texto: 'b' })
  const ordem = svc.gatesDoPlano().map((g) => g.apelido)
  ok(ordem.join(',') === 'alfa,dkt,zeta', `ordem alfabética por apelido: ${ordem.join(',')}`)
}

// =============================================================================
console.log('\n4. emitirGates — emite gates-do-plano com o estado atual')
// =============================================================================
{
  const { svc, emitidos } = montar()
  svc['perguntas'].set('dkt', { id: 'p1', tipo: 'gate-plano', texto: 'aprova?' })
  svc.emitirGates()
  const ultimo = emitidos.filter((e) => e.kind === 'gates-do-plano').pop()
  ok(
    !!ultimo && ultimo.gates.length === 1 && ultimo.gates[0].apelido === 'dkt',
    'emit chamado com a lista atual'
  )
}

// =============================================================================
console.log('\n5. marcarDecididoPelaTela/foiDecididoPelaTela — o eco pendente não reabre o gate')
// =============================================================================
{
  const { svc } = montar()
  svc['perguntas'].set('dkt', { id: 'p1', tipo: 'gate-plano', texto: 'aprova?' })
  ok(svc.gatesDoPlano().length === 1, 'antes de decidir: o gate aparece')
  ok(svc.foiDecididoPelaTela('dkt', 'p1') === false, 'antes de decidir: ainda não foi decidido')

  svc.marcarDecididoPelaTela('dkt', 'p1')
  ok(
    svc.foiDecididoPelaTela('dkt', 'p1') === true,
    'depois de marcar: foiDecididoPelaTela confirma'
  )
  ok(
    svc.gatesDoPlano().length === 0,
    'depois de marcar: o gate some da lista mesmo com "perguntas" ainda tendo a entrada (esperando o eco)'
  )

  // Uma pergunta NOVA (outro id) não pode ser confundida com a decisão antiga.
  svc['perguntas'].set('dkt', { id: 'p2', tipo: 'gate-plano', texto: 'aprova de novo?' })
  ok(
    svc.foiDecididoPelaTela('dkt', 'p2') === false,
    'pergunta nova (outro id): não é a mesma decisão'
  )
  ok(svc.gatesDoPlano().length === 1, 'pergunta nova: volta a aparecer na lista')
}

// =============================================================================
console.log('\n6. o eco da VPS ("case \'resposta\'", via tratarLinha) limpa tudo e reemite')
// =============================================================================
{
  const { svc, emitidos } = montar()
  svc['perguntas'].set('testes', { id: 'p1', tipo: 'gate-plano', texto: 'aprova?' })
  svc.marcarDecididoPelaTela('testes', 'p1')
  ok(svc.gatesDoPlano().length === 0, 'antes do eco: já filtrado pela decisão da tela')

  const RESPOSTA = JSON.stringify({ event: 'resposta', id: 'p1', texto: 'ok', aprovado: true })
  await svc['tratarLinha'](projeto, 'arquiteta', RESPOSTA, null, fimMudo)

  ok(svc['perguntas'].has('testes') === false, 'o eco apaga a pergunta do mapa')
  ok(svc.foiDecididoPelaTela('testes', 'p1') === false, 'o eco também limpa decisoesPelaTela')
  const ultimoGates = emitidos.filter((e) => e.kind === 'gates-do-plano').pop()
  ok(!!ultimoGates && ultimoGates.gates.length === 0, 'emitiu gates-do-plano vazio depois do eco')
}

// =============================================================================
console.log('\n6b. G.22: resposta ANTIGA relida na reconexão não apaga a pergunta viva')
// =============================================================================
{
  // O caso do ctrle2 (2026-09-13): a reconexão pôs a pergunta viva (p3) no
  // mapa e o tail releu as respostas de p1/p2 — que apagavam p3.
  const { svc } = montar()
  svc['perguntas'].set('testes', { id: 'p3', tipo: 'pergunta', texto: 'o que faço com os cinco achados?' })
  svc.marcarDecididoPelaTela('testes', 'p3')
  const ANTIGA = JSON.stringify({ event: 'resposta', id: 'p2', texto: 'fazer agora', tipo: 'pergunta' })
  await svc['tratarLinha'](projeto, 'arquiteta', ANTIGA, { historico: true }, fimMudo)
  ok(svc['perguntas'].get('testes')?.id === 'p3', 'resposta de outro id deixa a pergunta viva no mapa')
  ok(svc.foiDecididoPelaTela('testes', 'p3') === true, 'resposta de outro id não limpa a decisão da tela da pergunta viva')
  const DELA = JSON.stringify({ event: 'resposta', id: 'p3', texto: 'fazer agora', tipo: 'pergunta' })
  await svc['tratarLinha'](projeto, 'arquiteta', DELA, null, fimMudo)
  ok(svc['perguntas'].has('testes') === false, 'a resposta da própria pergunta apaga')
}

// =============================================================================
console.log('\n7. "case \'pergunta\'" (via tratarLinha) emite gates-do-plano NA HORA')
// =============================================================================
{
  const { svc, emitidos } = montar()
  const PERGUNTA_GATE = JSON.stringify({
    event: 'pergunta',
    id: 'g1',
    tipo: 'gate-plano',
    texto: 'aprova o plano?'
  })
  await svc['tratarLinha'](projeto, 'arquiteta', PERGUNTA_GATE, null, fimMudo)

  const gatesEmitidos = emitidos.filter((e) => e.kind === 'gates-do-plano')
  ok(
    gatesEmitidos.length >= 1,
    'pelo menos um gates-do-plano foi emitido antes do fim de tratarLinha'
  )
  ok(
    gatesEmitidos[0].gates.length === 1 && gatesEmitidos[0].gates[0].apelido === 'testes',
    'o gate do projeto aparece na hora — o slug pode chegar depois, numa emissão seguinte'
  )
}

// =============================================================================
console.log('\n8. G.17 §A — perguntasAbertas/emitirPerguntas: o irmão de gatesDoPlano/emitirGates')
// =============================================================================
{
  const { svc, emitidos } = montar()
  const PERGUNTA_COM_OPCOES = JSON.stringify({
    event: 'pergunta',
    id: 'q1',
    tipo: 'pergunta',
    texto: 'qual biblioteca de datas?',
    opcoes: [
      { rotulo: 'date-fns', porque: 'já é dependência de outro pacote' },
      { rotulo: 'Temporal nativo', porque: 'sem dependência nova, mas exige polyfill' }
    ],
    recomendacao: 'date-fns'
  })
  await svc['tratarLinha'](projeto, 'arquiteta', PERGUNTA_COM_OPCOES, null, fimMudo)
  svc['perguntas'].set('outro', { id: 'g1', tipo: 'gate-plano', texto: 'aprova?' })

  const perguntas = svc.perguntasAbertas()
  ok(
    perguntas.length === 1 && perguntas[0].apelido === 'testes',
    'só a "pergunta" entra — o "gate-plano" de outro projeto fica fora'
  )
  ok(
    JSON.stringify(perguntas[0].opcoes) ===
      JSON.stringify([
        { rotulo: 'date-fns', porque: 'já é dependência de outro pacote' },
        { rotulo: 'Temporal nativo', porque: 'sem dependência nova, mas exige polyfill' }
      ]),
    'opcoes chegam intactas do JSON até perguntasAbertas()'
  )
  ok(perguntas[0].recomendacao === 'date-fns', 'recomendacao chega intacta')

  svc.emitirPerguntas()
  const ultimoPerguntas = emitidos.filter((e) => e.kind === 'perguntas-abertas').pop()
  ok(
    !!ultimoPerguntas && ultimoPerguntas.perguntas.length === 1,
    'emitirPerguntas emite perguntas-abertas com o estado atual'
  )

  // A tela decide (marcarDecididoPelaTela é o MESMO mapa de gatesDoPlano —
  // reusado de propósito, só uma pergunta pendente por projeto de cada vez).
  svc.marcarDecididoPelaTela('testes', 'q1')
  ok(svc.perguntasAbertas().length === 0, 'depois de decidir pela tela: some da lista, como o gate')

  // Uma pergunta SEM opcoes (a maioria dos casos) não quebra nem inventa campo.
  const { svc: svc2 } = montar()
  const PERGUNTA_SEM_OPCOES = JSON.stringify({
    event: 'pergunta',
    id: 'q2',
    tipo: 'pergunta',
    texto: 'pode ser em inglês?'
  })
  await svc2['tratarLinha'](projeto, 'arquiteta', PERGUNTA_SEM_OPCOES, null, fimMudo)
  const semOpcoes = svc2.perguntasAbertas()
  ok(
    semOpcoes.length === 1 && !('opcoes' in semOpcoes[0]) && !('recomendacao' in semOpcoes[0]),
    'sem opcoes/recomendacao no JSON: os campos não aparecem (não viram undefined solto)'
  )
}

// =============================================================================
console.log('\n9. G.17 §A — textoFinalDaRespostaPergunta: o texto final em cada caso')
// =============================================================================
{
  const PERGUNTA = {
    id: 'q1',
    tipo: 'pergunta',
    texto: 'qual biblioteca?',
    opcoes: [
      { rotulo: 'date-fns', porque: 'já é dependência de outro pacote' },
      { rotulo: 'sem porque', porque: undefined }
    ]
  }

  const soOpcao = textoFinalDaRespostaPergunta(PERGUNTA, 'date-fns', '')
  ok(
    soOpcao.ok && soOpcao.textoFinal === 'date-fns — já é dependência de outro pacote',
    `só opção: "<rótulo> — <porque>" (achado: ${JSON.stringify(soOpcao)})`
  )

  const soTexto = textoFinalDaRespostaPergunta(PERGUNTA, undefined, '  usa outra, nenhuma das duas  ')
  ok(
    soTexto.ok && soTexto.textoFinal === 'usa outra, nenhuma das duas',
    `só texto: o texto aparado, tal e qual (achado: ${JSON.stringify(soTexto)})`
  )

  const osDois = textoFinalDaRespostaPergunta(PERGUNTA, 'date-fns', 'mas confira o tree-shaking')
  ok(
    osDois.ok &&
      osDois.textoFinal === 'date-fns — já é dependência de outro pacote. mas confira o tree-shaking',
    `os dois: "<rótulo> — <porque>. <texto>" (achado: ${JSON.stringify(osDois)})`
  )

  const semPorque = textoFinalDaRespostaPergunta(PERGUNTA, 'sem porque', '')
  ok(
    semPorque.ok && semPorque.textoFinal === 'sem porque',
    'opção sem "porque": só o rótulo, sem travessão solto'
  )

  const opcaoInvalida = textoFinalDaRespostaPergunta(PERGUNTA, 'não existe', '')
  ok(opcaoInvalida.ok === false, 'opção que não bate com nenhum rótulo: recusada')

  const nemOpcaoNemTexto = textoFinalDaRespostaPergunta(PERGUNTA, undefined, '   ')
  ok(
    nemOpcaoNemTexto.ok === false,
    'nem opção nem texto (só espaço): recusada — "nem opção nem texto"'
  )

  const textoGrandeDemais = textoFinalDaRespostaPergunta(PERGUNTA, undefined, 'x'.repeat(4001))
  ok(textoGrandeDemais.ok === false, 'texto acima de 4000 caracteres: recusado')
}

// =============================================================================
console.log('\n10. G.17 §A — turnoSinteticoRespostaPergunta: o turno da pergunta comum')
// =============================================================================
{
  const turno = turnoSinteticoRespostaPergunta('dkt', 'date-fns — já é dependência de outro pacote')
  ok(turno.startsWith('[arquiteta:dkt]'), 'começa com o marcador de origem')
  ok(
    turno.includes('NÃO chame responder_a_arquiteta'),
    'instrui a não responder de novo por cima'
  )
  ok(
    turno.includes('date-fns — já é dependência de outro pacote'),
    'cita a resposta final, para ela saber o que foi decidido'
  )
  ok(turno.includes('em uma frase'), 'pede UMA frase, não um parágrafo falado em voz alta')
}

// =============================================================================
console.log(
  '\n11. G.24 §3.D — gatesDoPlano carrega fases/decisoes quando o evento pergunta as manda'
)
// =============================================================================
{
  const { svc, emitidos } = montar()
  const PERGUNTA_GATE_COM_CHECKLIST = JSON.stringify({
    event: 'pergunta',
    id: 'g-checklist',
    tipo: 'gate-plano',
    texto: 'resumo em prosa de sempre',
    fases: [
      { numero: 1, nome: 'Normalizar o CEP', teste: 'CEP com hífen calcula igual ao sem hífen' },
      { numero: 2, nome: 'Cobrir com teste', teste: 'o caso novo passa' }
    ],
    decisoes: 'usei date-fns porque já era dependência de outro pacote'
  })
  await svc['tratarLinha'](projeto, 'arquiteta', PERGUNTA_GATE_COM_CHECKLIST, null, fimMudo)

  const gates = svc.gatesDoPlano()
  ok(gates.length === 1, 'o gate entrou na lista')
  ok(
    Array.isArray(gates[0].fases) &&
      gates[0].fases.length === 2 &&
      gates[0].fases[0].nome === 'Normalizar o CEP' &&
      gates[0].fases[0].teste === 'CEP com hífen calcula igual ao sem hífen',
    `fases chegam intactas em gatesDoPlano(), veio ${JSON.stringify(gates[0].fases)}`
  )
  ok(
    gates[0].decisoes === 'usei date-fns porque já era dependência de outro pacote',
    `decisoes chega intacto, veio "${gates[0].decisoes}"`
  )
  ok(gates[0].texto === 'resumo em prosa de sempre', 'texto em prosa continua presente ao lado de fases/decisoes')

  const gatesEmitidos = emitidos.filter((e) => e.kind === 'gates-do-plano')
  ok(
    gatesEmitidos.length >= 1 &&
      gatesEmitidos[0].gates[0]?.fases?.length === 2,
    'o evento gates-do-plano emitido na hora já carrega as fases'
  )
}

// =============================================================================
console.log('\n12. compatibilidade — gate-plano SEM fases/decisoes (ponte anterior a esta etapa)')
// =============================================================================
{
  const { svc } = montar()
  const PERGUNTA_GATE_ANTIGO = JSON.stringify({
    event: 'pergunta',
    id: 'g-antigo',
    tipo: 'gate-plano',
    texto: 'resumo em prosa de sempre, sem checklist'
  })
  await svc['tratarLinha'](projeto, 'arquiteta', PERGUNTA_GATE_ANTIGO, null, fimMudo)

  const gates = svc.gatesDoPlano()
  ok(gates.length === 1, 'o gate antigo entra igual')
  ok(
    !('fases' in gates[0]) && !('decisoes' in gates[0]),
    'sem fases/decisoes no JSON: as chaves não aparecem no GateDoPlano (nunca undefined solto) — CartaoDecisao.tsx cai para o texto em prosa'
  )
}

rmSync(tmp, { recursive: true, force: true })
console.log(falhas ? `\n${falhas} falha(s)` : '\n✓ tudo passou')
process.exit(falhas ? 1 : 0)
