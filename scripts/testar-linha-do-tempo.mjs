#!/usr/bin/env node
/**
 * TESTE SECO da LINHA DO TEMPO (G.13 §11, docs/G13-PALCO-NO-USO-REAL.md §11)
 * — `src/main/linhaDoTempo.ts`, puro.
 *
 * O que prova, em ordem:
 *  1. `diferencaDeResumos` — cada transição isolada: `registrada` (primeiro
 *     resumo visto), `spec-escrita`+`plano-proposto` (a MESMA transição
 *     spec→aguardando-ok), `plano-aprovado`, `fase-iniciada`,
 *     `fase-concluida` (com a tentativa na frase), `fase-reaberta`
 *     (tentativa subindo sem chegar a 'ok'), `concluida` quando o resumo
 *     vira `null` depois de vivo, e nenhum evento quando nada mudou.
 *  2. `eventosDoHistorico` — um trecho REAL de `historico.md` (conferido por
 *     SSH, só leitura, contra um `backlog/dkt-*` de verdade; números
 *     anonimizados) como fixture: os títulos `##` viram `anotacao` com o
 *     corpo certo, a seção `### Fase N · tentativa M` NÃO vira evento
 *     próprio (só termina o bloco anterior), e um cabeçalho sem hora é
 *     ignorado.
 *  3. `mesclar` — ordena por hora, e reprocessar a MESMA sequência duas
 *     vezes (o que acontece de verdade no reconectar, quando o tail relê o
 *     JSONL inteiro) não duplica nenhum evento.
 *  4. `mudouDeAtividade` (G.17 §J.1, docs/G17-DECISOES-NA-CONVERSA.md §J.1) —
 *     slugs diferentes é troca de atividade; mesmo slug não é; `antes`/
 *     `depois` nulo ou sem `slug` (JSONL antigo) nunca é troca.
 *  5. `eventosDeAtividadeFechada` (G.18, docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md
 *     §1.3) — `concluidaEm` válido gera o evento de fechamento no FIM da
 *     lista; `estado: 'cancelada'` vira `cancelada`, qualquer outro vira
 *     `concluida`; `concluidaEm` null/inválido não gera evento nenhum; sem
 *     `historico` (ou sem `dataBase`) sobra só o evento de fechamento.
 *
 * Rode com `npm run test:linha-do-tempo`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'linha-do-tempo-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const { diferencaDeResumos, eventosDoHistorico, mesclar, mudouDeAtividade, eventosDeAtividadeFechada } =
  await import(pathToFileURL(bundlar('src/main/linhaDoTempo.ts', 'linha-do-tempo')).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

/** Um resumo mínimo — só o que `diferencaDeResumos` de fato olha. */
function resumo(estado, fases = []) {
  return { projeto: 'dkt', titulo: 'relatório de vendas lento', estado, fases }
}

/** Idem, com `slug` — o campo que `mudouDeAtividade` de fato olha. */
function resumoComSlug(slug, estado = 'executando') {
  return { projeto: 'dkt', titulo: 'relatório de vendas lento', estado, fases: [], slug }
}

const T0 = Date.parse('2026-09-11T01:00:00')

// =============================================================================
console.log('\n1. diferencaDeResumos — cada transição, isolada')
// =============================================================================
{
  const registrada = diferencaDeResumos(null, resumo('spec'), T0)
  ok(
    registrada.length === 1 && registrada[0].tipo === 'registrada',
    'antes null, depois vivo: só "registrada" (nenhuma outra transição é inferível sem um "antes" de verdade)'
  )

  ok(
    diferencaDeResumos(null, null, T0).length === 0,
    'antes e depois null: nada (não havia atividade, continua não havendo)'
  )

  const specParaPlano = diferencaDeResumos(resumo('spec'), resumo('aguardando-ok'), T0)
  ok(
    specParaPlano.map((e) => e.tipo).join(',') === 'spec-escrita,plano-proposto',
    `spec → aguardando-ok: as DUAS frases sobre a mesma transição — ${specParaPlano.map((e) => e.tipo).join(',')}`
  )

  const aprovado = diferencaDeResumos(resumo('aguardando-ok'), resumo('executando'), T0)
  ok(
    aprovado.length === 1 && aprovado[0].tipo === 'plano-aprovado',
    'aguardando-ok → executando: "plano-aprovado"'
  )

  ok(
    diferencaDeResumos(resumo('executando'), resumo('executando'), T0).length === 0,
    'estado igual, fases iguais: nenhum evento novo'
  )

  const faseIniciada = diferencaDeResumos(
    resumo('executando', [{ numero: 1, nome: 'medir', estado: 'pendente', tentativa: 1 }]),
    resumo('executando', [{ numero: 1, nome: 'medir', estado: 'em-curso', tentativa: 1 }]),
    T0
  )
  ok(
    faseIniciada.length === 1 &&
      faseIniciada[0].tipo === 'fase-iniciada' &&
      faseIniciada[0].numero === 1 &&
      faseIniciada[0].texto.includes('1ª tentativa'),
    `fase pendente → em-curso: "fase-iniciada" — "${faseIniciada[0]?.texto}"`
  )

  const faseConcluida = diferencaDeResumos(
    resumo('executando', [{ numero: 2, nome: 'índice', estado: 'em-curso', tentativa: 1 }]),
    resumo('executando', [{ numero: 2, nome: 'índice', estado: 'ok', tentativa: 1 }]),
    T0
  )
  ok(
    faseConcluida.length === 1 &&
      faseConcluida[0].tipo === 'fase-concluida' &&
      faseConcluida[0].texto === 'fase 2 · índice — concluída (1ª tentativa)',
    `fase em-curso → ok: "fase-concluida" com a frase certa — "${faseConcluida[0]?.texto}"`
  )

  // A tentativa SOBE (marcarFase com veredito de falha grava 'pendente' e
  // incrementa `tentativa`, atividades.ts) — a fase reabre sem ter chegado a 'ok'.
  const faseReaberta = diferencaDeResumos(
    resumo('executando', [{ numero: 3, nome: 'migrar', estado: 'em-curso', tentativa: 1 }]),
    resumo('executando', [{ numero: 3, nome: 'migrar', estado: 'pendente', tentativa: 2 }]),
    T0
  )
  ok(
    faseReaberta.length === 1 &&
      faseReaberta[0].tipo === 'fase-reaberta' &&
      faseReaberta[0].tentativa === 2,
    `fase em-curso → pendente com tentativa subindo: "fase-reaberta" (tentativa ${faseReaberta[0]?.tentativa}) — "${faseReaberta[0]?.texto}"`
  )

  // A retomada da tentativa 2 (pendente com tentativa=2 → em-curso com
  // tentativa=2) É "fase-iniciada" de novo, com a tentativa nova na frase.
  const retomada = diferencaDeResumos(
    resumo('executando', [{ numero: 3, nome: 'migrar', estado: 'pendente', tentativa: 2 }]),
    resumo('executando', [{ numero: 3, nome: 'migrar', estado: 'em-curso', tentativa: 2 }]),
    T0
  )
  ok(
    retomada.length === 1 &&
      retomada[0].tipo === 'fase-iniciada' &&
      retomada[0].texto.includes('2ª tentativa'),
    `a retomada depois da fase reaberta: "fase-iniciada" de novo, agora na 2ª tentativa — "${retomada[0]?.texto}"`
  )

  // Uma fase acrescentada no meio (não existia no "antes") que já nasce
  // em-curso — mesma régua de uma fase pendente virando em-curso.
  const faseNovaEmCurso = diferencaDeResumos(
    resumo('executando', [{ numero: 1, nome: 'medir', estado: 'ok', tentativa: 1 }]),
    resumo('executando', [
      { numero: 1, nome: 'medir', estado: 'ok', tentativa: 1 },
      { numero: 4, nome: 'revisar índice', estado: 'em-curso', tentativa: 1 }
    ]),
    T0
  )
  ok(
    faseNovaEmCurso.length === 1 && faseNovaEmCurso[0].tipo === 'fase-iniciada',
    'fase acrescentada (não existia no "antes") já em-curso: "fase-iniciada" também'
  )

  const concluidaPorNull = diferencaDeResumos(resumo('executando'), null, T0)
  ok(
    concluidaPorNull.length === 1 && concluidaPorNull[0].tipo === 'concluida',
    'o resumo vira null depois de vivo (concluir/cancelar em atividades.ts não têm estado intermediário visível): "concluida" por padrão'
  )

  const estadoFinalExplicito = diferencaDeResumos(resumo('executando'), resumo('cancelada'), T0)
  ok(
    estadoFinalExplicito.length === 1 && estadoFinalExplicito[0].tipo === 'cancelada',
    'defensivo: um resumo que chegasse com estado "cancelada" explícito também é reconhecido'
  )
}

// =============================================================================
console.log(
  '\n2. eventosDoHistorico — trecho real de historico.md (SSH, só leitura, números anonimizados)'
)
// =============================================================================
{
  // Trecho de C:\...\backlog\dkt-*/historico.md, lido por
  // `ssh -o BatchMode=yes mikoshi 'cat $(ls -t /home/jean/backlog/dkt-*/historico.md | head -1)'`
  // durante o levantamento desta rodada (2026-09-11) — números trocados.
  const HISTORICO_REAL = `## Medições da duração real (fornecidas pelo Jean no gate) (01:17)

Números que eu não tinha — vêm do diagnóstico paralelo do Jean e sustentam o dimensionamento do lock:

| Medição | Tempo |
|---|---|
| Agregação em \`HOME_META_GRUPO_PRODUTO\` **sem** filtro de vendedor (caminho admin) | **11.000 ms** |
| A mesma **com** filtro de vendedor | 2.000 ms |

**Consequência direta no plano:** minha estimativa de lock (360 min) estava errada.

## Topologia do servidor (do Jean, para o relatório final) (01:25)

As duas instâncias SQL Server estão no mesmo host físico, ambas clusterizadas:
- \`CLSSQLPRD\` — produção
- \`CLSSQLHML\` — homologação

Elas dividem a mesma CPU.

### Fase 1 · tentativa 1 (01:17)

**Instrução:** Antes de qualquer alteração de código, capture o estado atual da suíte de testes.

**Evidência:**

\`\`\`
git status --short vazio.
\`\`\`

**Resultado:** ✅ passou
`

  const dataBase = '2026-09-11'
  const eventos = eventosDoHistorico(HISTORICO_REAL, dataBase)

  ok(eventos.length === 2, `só os DOIS cabeçalhos "##" viram evento — achou ${eventos.length}`)
  ok(
    eventos.every((e) => e.tipo === 'anotacao'),
    'todos os eventos são "anotacao"'
  )
  ok(
    eventos[0].titulo === 'Medições da duração real (fornecidas pelo Jean no gate)',
    `título sem a hora: "${eventos[0].titulo}"`
  )
  ok(
    eventos[0].texto === 'anotou: Medições da duração real (fornecidas pelo Jean no gate)',
    `frase pronta: "${eventos[0].texto}"`
  )
  ok(
    eventos[0].corpo.split('\n').length <= 2 &&
      eventos[0].corpo.includes('Números que eu não tinha'),
    `corpo com as 2 primeiras linhas não-vazias — "${eventos[0].corpo.replace(/\n/g, ' / ')}"`
  )
  ok(
    !eventos[0].corpo.includes('### Fase 1') && !eventos[0].corpo.includes('Instrução'),
    'o corpo da 1ª anotação NÃO engoliu a segunda anotação nem a seção de fase que vem depois dela'
  )
  ok(
    eventos[1].titulo === 'Topologia do servidor (do Jean, para o relatório final)',
    `segunda anotação: título certo — "${eventos[1].titulo}"`
  )
  ok(
    !eventos.some((e) => e.titulo.includes('Fase 1')),
    '"### Fase 1 · tentativa 1" NÃO virou evento próprio — só terminou o bloco anterior'
  )

  const esperado = new Date(`${dataBase}T01:17:00`).getTime()
  ok(
    eventos[0].em === esperado,
    'a hora do evento combina dataBase (da pasta) com a hora do título'
  )

  ok(eventosDoHistorico('', dataBase).length === 0, 'historico.md vazio: nenhum evento')
  ok(
    eventosDoHistorico('## Sem hora nenhuma\n\ntexto qualquer\n', dataBase).length === 0,
    'cabeçalho sem "(hh:mm)": ignorado (não é o formato que apendar gera)'
  )
}

// =============================================================================
console.log('\n3. mesclar — ordena por hora, sem duplicar ao reprocessar a MESMA sequência')
// =============================================================================
{
  const listaA = [
    { tipo: 'registrada', em: T0, texto: 'atividade registrada' },
    { tipo: 'plano-aprovado', em: T0 + 2000, texto: 'plano aprovado — começou a executar' }
  ]
  const listaB = [
    { tipo: 'anotacao', em: T0 + 1000, titulo: 'nota', corpo: 'x', texto: 'anotou: nota' }
  ]

  const mesclado = mesclar(listaA, listaB)
  ok(
    mesclado.map((e) => e.tipo).join(',') === 'registrada,anotacao,plano-aprovado',
    `ordenado por hora, não por lista de origem: ${mesclado.map((e) => e.tipo).join(',')}`
  )

  // O RECONECTAR relê o JSONL inteiro (o tail relê desde a linha 0) — a
  // MESMA sequência de eventos, reprocessada, não pode duplicar.
  const reprocessado = mesclar(mesclado, listaA, listaB)
  ok(
    reprocessado.length === mesclado.length,
    `reprocessar a mesma sequência duas vezes: ${reprocessado.length} eventos (esperado ${mesclado.length}), nenhuma duplicata`
  )

  // Duas fases DIFERENTES concluídas na MESMA hora não se confundem — a
  // chave leva o número da fase, não só o tipo+hora.
  const duasFasesMesmaHora = mesclar([
    {
      tipo: 'fase-concluida',
      em: T0,
      numero: 1,
      nome: 'medir',
      tentativa: 1,
      texto: 'fase 1 · medir — concluída (1ª tentativa)'
    },
    {
      tipo: 'fase-concluida',
      em: T0,
      numero: 2,
      nome: 'índice',
      tentativa: 1,
      texto: 'fase 2 · índice — concluída (1ª tentativa)'
    }
  ])
  ok(
    duasFasesMesmaHora.length === 2,
    'duas fases concluídas na mesma hora: as DUAS sobrevivem (a chave leva o número)'
  )

  ok(mesclar().length === 0, 'sem nenhuma lista: vazio')
  ok(mesclar([]).length === 0, 'uma lista vazia: vazio')
}

// =============================================================================
console.log('\n4. mudouDeAtividade — G.17 §J.1: a linha do tempo é DA ATIVIDADE')
// =============================================================================
{
  ok(
    mudouDeAtividade(resumoComSlug('dkt-2026-09-12-numeracao'), resumoComSlug('dkt-2026-09-12-esconder')) ===
      true,
    'slugs diferentes: trocou de atividade'
  )

  ok(
    mudouDeAtividade(resumoComSlug('dkt-2026-09-12-numeracao'), resumoComSlug('dkt-2026-09-12-numeracao')) ===
      false,
    'mesmo slug: não trocou'
  )

  ok(mudouDeAtividade(null, resumoComSlug('dkt-2026-09-12-numeracao')) === false, 'antes null: nada para trocar')

  ok(mudouDeAtividade(resumoComSlug('dkt-2026-09-12-numeracao'), null) === false, 'depois null: isto é conclusão, não troca')

  ok(
    mudouDeAtividade(resumo('executando'), resumoComSlug('dkt-2026-09-12-numeracao')) === false,
    '"antes" sem slug (JSONL antigo): não arrisca — mantém o comportamento de hoje'
  )

  ok(
    mudouDeAtividade(resumoComSlug('dkt-2026-09-12-numeracao'), resumo('executando')) === false,
    '"depois" sem slug (JSONL antigo): idem'
  )
}

// =============================================================================
console.log('\n5. eventosDeAtividadeFechada — G.18 §1.3: a linha do tempo de uma atividade do backlog')
// =============================================================================
{
  const HISTORICO_CURTO = `## Só uma anotação (00:10)

Corpo da anotação.
`
  const dataBase = '2026-09-11'

  const comConcluida = eventosDeAtividadeFechada(
    HISTORICO_CURTO,
    dataBase,
    'concluida',
    '2026-09-11T05:00:00.000Z'
  )
  ok(comConcluida.length === 2, `historico + fechamento: 2 eventos — achou ${comConcluida.length}`)
  ok(
    comConcluida[comConcluida.length - 1].tipo === 'concluida' &&
      comConcluida[comConcluida.length - 1].texto === 'atividade concluída',
    `o evento de fechamento vem no FIM da lista — "${comConcluida[comConcluida.length - 1]?.tipo}"`
  )
  ok(
    comConcluida[comConcluida.length - 1].em === Date.parse('2026-09-11T05:00:00.000Z'),
    'o "em" do fechamento é o concluidaEm parseado, não a hora do historico'
  )

  const comCancelada = eventosDeAtividadeFechada(
    '',
    null,
    'cancelada',
    '2026-09-11T05:00:00.000Z'
  )
  ok(
    comCancelada.length === 1 && comCancelada[0].tipo === 'cancelada',
    `estado "cancelada": vira o evento "cancelada" — achou "${comCancelada[0]?.tipo}"`
  )

  const semConcluidaEm = eventosDeAtividadeFechada(HISTORICO_CURTO, dataBase, 'concluida', null)
  ok(
    semConcluidaEm.length === 1 && semConcluidaEm[0].tipo === 'anotacao',
    'concluidaEm null: nenhum evento de fechamento — só o que o historico trouxe'
  )

  const concluidaEmInvalido = eventosDeAtividadeFechada(HISTORICO_CURTO, dataBase, 'concluida', 'não é uma data')
  ok(
    concluidaEmInvalido.length === 1 && concluidaEmInvalido[0].tipo === 'anotacao',
    'concluidaEm que não parseia: idem, nenhum evento de fechamento'
  )

  const semHistorico = eventosDeAtividadeFechada('', null, 'concluida', '2026-09-11T05:00:00.000Z')
  ok(
    semHistorico.length === 1 && semHistorico[0].tipo === 'concluida',
    'sem historico (e sem dataBase): sobra só o evento de fechamento'
  )

  const semHistoricoNemFechamento = eventosDeAtividadeFechada('', null, 'concluida', null)
  ok(semHistoricoNemFechamento.length === 0, 'sem historico e sem concluidaEm: lista vazia')
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
