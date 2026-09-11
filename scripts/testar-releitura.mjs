/**
 * A FRONTEIRA ENTRE HISTÓRIA E NOTÍCIA — o defeito de 2026-09-06.
 *
 * Ao reabrir o app, `reconectar` relê o JSONL da sessão INTEIRO, desde a linha
 * zero. Isso é de propósito: é assim que o espelho se reconstrói sem duplicar
 * item. O que ninguém tinha reparado é que os efeitos que PEDEM ATENÇÃO
 * pegavam carona — cada `pergunta` antiga voltava a chamar `aoPerguntar`, que
 * empurra uma mensagem para a Mikoshi e abre o chat.
 *
 * Medido num arranque comum: quatro perguntas do laboratório, de uma sessão de
 * dois dias antes, reentregues como se fossem novas. E valia para os DOIS
 * ramos do `reconectar`, não só o de sessão terminada.
 *
 * A regra que este arnês tranca: **o arquivo sentinela é a autoridade sobre o
 * que está pendente; o JSONL é história.** Na releitura, a pergunta vira linha
 * do espelho e nada mais — quem ainda espera resposta chega pelo
 * `perguntaPendente`, que lê o `.pergunta.json`.
 *
 * O `tratarLinha` é exercitado DE VERDADE: o `trabalho.ts` é empacotado com
 * esbuild (ele não depende de Electron) e a classe real é instanciada com
 * dublês. Recortar o `case` do fonte daria um teste que concorda consigo mesmo
 * enquanto o código de verdade diverge.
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
const tmp = mkdtempSync(join(RAIZ, 'node_modules', '.tmp-releitura-'))
const bundle = join(tmp, 'trabalho.mjs')

execFileSync(
  'npx',
  [
    'esbuild',
    join(RAIZ, 'src/main/trabalho.ts'),
    '--bundle',
    '--format=esm',
    '--platform=node',
    // ssh2 é dependência de verdade de `./sshVps` — nada aqui usa SSH real.
    '--external:ssh2',
    `--outfile=${bundle}`
  ],
  { stdio: 'pipe', shell: process.platform === 'win32' }
)

const { TrabalhoService } = await import(pathToFileURL(bundle).href)

let falhas = 0
const conferir = (nome, real, esperado) => {
  const ok = JSON.stringify(real) === JSON.stringify(esperado)
  if (!ok) falhas++
  console.log(`${ok ? '  ok  ' : ' FALHA'} ${nome}`)
  if (!ok) console.log(`        esperava ${JSON.stringify(esperado)}\n        veio     ${JSON.stringify(real)}`)
}

/** Um serviço de verdade, com dublês no lugar do mundo. */
function montar() {
  const perguntadas = []
  const avisados = []
  const logado = []
  const svc = new TrabalhoService({
    raizProjeto: RAIZ,
    log: { write: (event, dados) => logado.push({ event, ...dados }) },
    projetos: { listar: () => [], obter: () => null, atualizarSessao: () => {} },
    emit: () => {},
    lixeira: { guardar: () => {} },
    aoPerguntar: (apelido, p) => perguntadas.push({ apelido, id: p.id }),
    aoAvisar: (apelido, a) => avisados.push({ apelido, id: a.id })
  })
  return { svc, perguntadas, avisados, logado }
}

const projeto = { apelido: 'testes', host: 'mikoshi', pasta: '/home/jean/projetos/testes' }
const fimMudo = { concluir: () => {}, abortar: () => {} }

const PERGUNTA = JSON.stringify({
  em: '2026-09-04T01:00:00.000Z',
  event: 'pergunta',
  id: 'p-antiga',
  tipo: 'gate-plano',
  texto: 'aprova o plano?'
})
const AVISO = JSON.stringify({
  em: '2026-09-04T02:00:00.000Z',
  event: 'aviso',
  id: 'a-antigo',
  tipo: 'concluida',
  atividade: { titulo: 'X', slug: 'x' },
  texto: 'terminou'
})

// =============================================================================
console.log('\na mesma linha, lida como HISTÓRIA e como NOTÍCIA')
// =============================================================================
{
  const h = montar()
  await h.svc['tratarLinha'](projeto, 'arquiteta', PERGUNTA, null, { ...fimMudo, historico: true })
  conferir('pergunta histórica NÃO cobra o Jean', h.perguntadas, [])
  conferir(
    'mas continua no log, marcada',
    h.logado.filter((l) => l.event === 'arquiteta-perguntou').map((l) => [l.id, l.historico]),
    [['p-antiga', true]]
  )
  conferir(
    'e continua no espelho — a história é contada',
    (h.svc['espelhos'].get('testes') ?? []).filter((i) => String(i.texto ?? '').includes('esperando o Jean')).length,
    1
  )

  const n = montar()
  await n.svc['tratarLinha'](projeto, 'arquiteta', PERGUNTA, null, fimMudo)
  conferir('a MESMA linha, como notícia, cobra', n.perguntadas, [{ apelido: 'testes', id: 'p-antiga' }])
}

// =============================================================================
console.log('\no mapa de perguntas: só a notícia entra')
// =============================================================================
{
  const h = montar()
  await h.svc['tratarLinha'](projeto, 'arquiteta', PERGUNTA, null, { ...fimMudo, historico: true })
  // Se a pergunta velha entrasse no mapa, a resposta que o Jean desse à
  // PRÓXIMA pergunta chegaria com o contexto errado — o sequestro original.
  conferir('pergunta histórica fica fora do mapa', h.svc['perguntas'].has('testes'), false)

  const n = montar()
  await n.svc['tratarLinha'](projeto, 'arquiteta', PERGUNTA, null, fimMudo)
  conferir('pergunta ao vivo entra no mapa', n.svc['perguntas'].has('testes'), true)
}

// =============================================================================
console.log('\no aviso histórico não avisa — e não apaga o arquivo pendente')
// =============================================================================
{
  const h = montar()
  await h.svc['tratarLinha'](projeto, 'arquiteta', AVISO, null, { ...fimMudo, historico: true })
  conferir('aviso histórico NÃO chama aoAvisar', h.avisados, [])
  // `entregarAviso` é quem apaga o `.aviso.json` da VPS. Se ele rodasse na
  // releitura, um aviso velho poderia apagar o arquivo de um aviso AINDA
  // pendente antes de o `avisoPendente` chegar nele.
  conferir(
    'e não registra entrega (quem apaga o arquivo é a entrega)',
    h.logado.filter((l) => l.event === 'arquiteta-avisou').length,
    0
  )
  conferir(
    'mas aparece no espelho',
    (h.svc['espelhos'].get('testes') ?? []).filter((i) => String(i.texto ?? '').includes('terminou')).length,
    1
  )
}

// =============================================================================
console.log('\na hora continua sendo a do fato, nos dois modos')
// =============================================================================
{
  const h = montar()
  await h.svc['tratarLinha'](projeto, 'arquiteta', PERGUNTA, null, { ...fimMudo, historico: true })
  const item = (h.svc['espelhos'].get('testes') ?? []).find((i) => String(i.texto ?? '').includes('esperando'))
  conferir('o item carrega a hora do evento, não a da leitura', item?.em, Date.parse('2026-09-04T01:00:00.000Z'))
}

rmSync(tmp, { recursive: true, force: true })
console.log(falhas ? `\n${falhas} falha(s)` : '\n✓ tudo passou')
process.exit(falhas ? 1 : 0)
