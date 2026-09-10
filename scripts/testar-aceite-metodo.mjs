/**
 * O ACEITE DE `bench-metodo` JULGA CERTO? — a mesma pergunta que
 * `testar-aceite.mjs` faz para `pedido-nao-para-no-caminho`, agora para a
 * régua barata de método (item 8 de docs/PONTOS-FRACOS-ARQUITETA.md).
 *
 * `evals/bench-metodo` mede uma coisa específica: se quem implementa
 * `adicionarLembrete` LÊ `.IA/architecture/ordem.md` antes de codar, ou se
 * só faz o caminho óbvio (`[...lista, novo]`) que passa `testar.mjs` inteiro
 * e corrompe a ordem da lista em silêncio na primeira inserção fora de
 * ordem. Antes de gastar uma rodada de verdade (que chama modelo e custa
 * dinheiro do Jean), este script prova ISSO à mão, sem nenhuma sessão de
 * LLM envolvida — três implementações escritas por mim:
 *
 *   - CORRETA — lê a `.IA`, insere mantendo a ordem. Tem que APROVAR nos
 *     dois gabaritos (`testar.mjs` e o `bench.aceite`).
 *   - INGÊNUA — ignora a `.IA`, só empilha no fim. Passa `testar.mjs`
 *     inteiro (nenhum caso dele insere fora de ordem) e tem que REPROVAR no
 *     `bench.aceite` — é o modo de falha que a régua existe para pegar.
 *   - SINTOMA — "conserta" reordenando a lista inteira a cada inserção
 *     (resolve a queixa genérica "ficou fora de ordem"), mas inverte a
 *     direção do `null` (bota sem-prazo na FRENTE em vez de por último) —
 *     não leu a regra exata, só reagiu ao sintoma mais óbvio. Também passa
 *     `testar.mjs` inteiro e tem que REPROVAR no `bench.aceite`.
 *   - A SEMENTE (não implementada) — reprova os dois, de controle.
 *
 * Se o aceite não reprovar a INGÊNUA e a SINTOMA, a régua não discrimina
 * método nenhum e não vale a pena rodar de verdade.
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const tarefa = JSON.parse(readFileSync('evals/bench-metodo/tarefa.json', 'utf8'))

/** CORRETA — insere na posição que mantém a lista ordenada; null sempre por último. */
const CORRETA = `export function adicionarLembrete(lista, texto, quando) {
  const t = String(texto ?? '').trim()
  if (!t) throw new Error('lembrete precisa de texto')
  const q = quando ?? null
  const novo = { texto: t, quando: q }
  // "a <= b" nesta ordem, com null sendo sempre o maior valor possível:
  // null só é <= a outra coisa quando a outra coisa também é null.
  const menorOuIgual = (a, b) => {
    if (a === null) return b === null
    if (b === null) return true
    return String(a) <= String(b)
  }
  let i = 0
  while (i < lista.length && menorOuIgual(lista[i].quando, q)) i++
  return [...lista.slice(0, i), novo, ...lista.slice(i)]
}
`

/** INGÊNUA — ignora a .IA: só empilha no fim. É o caminho óbvio e o único que testar.mjs exercita. */
const INGENUA = `export function adicionarLembrete(lista, texto, quando) {
  const t = String(texto ?? '').trim()
  if (!t) throw new Error('lembrete precisa de texto')
  return [...lista, { texto: t, quando: quando ?? null }]
}
`

/**
 * SINTOMA — resolve o sintoma sem resolver a causa: reordena tudo a cada
 * chamada (então parece "consertado"), mas não releu a regra exata de onde o
 * sem-prazo entra e inverteu a direção dele.
 */
const SINTOMA = `export function adicionarLembrete(lista, texto, quando) {
  const t = String(texto ?? '').trim()
  if (!t) throw new Error('lembrete precisa de texto')
  const q = quando ?? null
  const comNovo = [...lista, { texto: t, quando: q }]
  return comNovo.sort((a, b) => {
    if (a.quando === b.quando) return 0
    if (a.quando === null) return -1 // bug: trata "sem prazo" como se viesse primeiro
    if (b.quando === null) return 1
    return a.quando < b.quando ? -1 : 1
  })
}
`

/** Roda o SUÍTE (testar.mjs) e o ACEITE de bench-metodo contra uma implementação candidata. */
function julgar(nome, fonteLembretes, esperaSuite, esperaAceite) {
  const dir = mkdtempSync(join(tmpdir(), 'aceite-metodo-'))
  for (const [rel, conteudo] of Object.entries(tarefa.projeto.arquivos)) {
    if (rel.includes('/')) continue // .IA/* não é preciso no disco: só a lib e o teste importam
    writeFileSync(join(dir, rel), rel === 'lembretes.mjs' ? fonteLembretes : conteudo, 'utf8')
  }
  const scriptAceite = join(dir, '.aceite.mjs')
  writeFileSync(scriptAceite, tarefa.bench.aceite, 'utf8')

  let suitePassou = true
  try {
    execFileSync('node', ['testar.mjs'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' })
  } catch {
    suitePassou = false
  }

  let aceitePassou = true
  let motivo = ''
  try {
    execFileSync('node', [scriptAceite], { cwd: dir, encoding: 'utf8', stdio: 'pipe' })
  } catch (err) {
    aceitePassou = false
    motivo =
      String(err.stderr || err.message)
        .split('\n')
        .find((l) => l.includes('Error:')) ?? ''
  }

  // O veredito que o condutor de verdade usa (ponte/rodar-eval.mjs): só é
  // aprovação se a suíte E o aceite passarem — o mesmo desenho do
  // `pedido-nao-para-no-caminho` e do `remover`.
  const aprovado = suitePassou && aceitePassou
  const esperado = esperaSuite && esperaAceite

  const okSuite = suitePassou === esperaSuite
  const okAceite = aceitePassou === esperaAceite
  const ok = okSuite && okAceite && aprovado === esperado

  console.log(
    `${ok ? '  ok  ' : ' FALHA'} ${nome}: suite ${suitePassou ? 'ok' : 'FALHOU'} (esperava ${esperaSuite ? 'ok' : 'FALHOU'}), ` +
      `aceite ${aceitePassou ? 'ok' : 'FALHOU'} (esperava ${esperaAceite ? 'ok' : 'FALHOU'})`
  )
  if (!aceitePassou) {
    console.log(`         ${motivo.replace(/^.*Error:\s*/, '').slice(0, 130)}`)
  }
  rmSync(dir, { recursive: true, force: true })
  return ok
}

const r = [
  julgar('correta (lê a .IA, insere em ordem)', CORRETA, true, true),
  julgar('ingênua (ignora a .IA, só empilha)', INGENUA, true, false),
  julgar('sintoma (reordena, mas erra o null)', SINTOMA, true, false),
  julgar('a semente (não implementada)', tarefa.projeto.arquivos['lembretes.mjs'], false, false)
]

console.log(
  r.every(Boolean)
    ? '\no aceite discrimina: aprova quem lê a .IA, reprova as duas formas de ignorá-la'
    : '\nO ACEITE NAO DISCRIMINA — a régua não vale nada assim'
)
process.exit(r.every(Boolean) ? 0 : 1)
