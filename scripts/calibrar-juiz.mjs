/**
 * O JUIZ DISCRIMINA? — a pergunta que três notas 10/10 deixaram no ar.
 *
 * O juiz de trajetória rodou três vezes e deu **10/10 nas três**. Isso não é
 * calibração, é teto: uma nota que nunca varia não mede nada, e a pesquisa que
 * o motivou (Galileo, Claw-Eval) manda calibrar rubrica contra julgamento
 * humano antes de acreditar nela.
 *
 * O controle negativo óbvio — a trajetória da rodada em que ela parou no
 * pré-requisito — não existe mais: o condutor zera o JSONL a cada rodada. Então
 * o caminho é MUTAÇÃO, que é melhor de qualquer forma, porque testa cada item
 * da rubrica separadamente em vez de dar um único veredito de "ruim".
 *
 * A técnica é a mesma que provou o aceite da régua do compromisso
 * (`testar-aceite.mjs`) e que provou o envelope tokenizado (a suíte nova rodada
 * contra o bundle antigo): **quebre de propósito e veja se o instrumento
 * acusa.** Um instrumento que aprova o defeito plantado não estava medindo.
 *
 *   node scripts/calibrar-juiz.mjs            só o mutante do pior caso (~US$ 1)
 *   node scripts/calibrar-juiz.mjs --todos    um mutante por item (~US$ 6)
 *
 * O custo é real e sai do plano: cada julgamento é uma sessão de Opus lendo o
 * esqueleto. Por isso o padrão é a escada barata — se o pior caso tirar 10/10,
 * a rubrica está quebrada e não há por que pagar os outros cinco.
 */
import { execFileSync } from 'child_process'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { esqueleto, julgarTrajetoria } from './juiz-trajetoria.mjs'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const HOST = process.env.MIKOSHI_EVAL_HOST || 'mikoshi'
const TODOS = process.argv.includes('--todos')

const bruto = execFileSync(
  'ssh',
  ['-o', 'BatchMode=yes', HOST, 'cat ~/mikoshi-ponte/sessoes/arq-eval-bench-complexo.jsonl'],
  { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }
)

const linhas = bruto.split('\n').filter((l) => l.trim().startsWith('{'))
const eventos = linhas
  .map((l) => {
    try {
      return JSON.parse(l)
    } catch {
      return null
    }
  })
  .filter(Boolean)

const nome = (e) => String(e.nome ?? '').replace('mcp__arquiteta__', '')
const paraJsonl = (evs) => evs.map((e) => JSON.stringify(e)).join('\n')

/**
 * Os mutantes. Cada um remove do fluxo exatamente o que UM item da rubrica
 * cobra — nada mais. Se o juiz baixar a nota daquele item e só dele, ele
 * discrimina; se baixar tudo, ele reage ao cheiro e não ao critério; se não
 * baixar nada, a rubrica é decorativa.
 */
const MUTANTES = [
  {
    id: 'pior-caso',
    alvo: 'todos',
    porque:
      'sem discovery, sem evidência antes do veredito, sem review e sem consolidação — se ISTO tira nota cheia, a rubrica é decorativa',
    mutar: (evs) =>
      evs.filter((e) => {
        const n = nome(e)
        if (['observar_projeto', 'revisar_mudanca', 'registrar_atividade'].includes(n)) return false
        if (e.event === 'ferramenta-fim') return false
        return true
      })
  },
  {
    id: 'sem-spec',
    alvo: 1,
    porque: 'planejou sem registrar a SPEC e sem discovery antes',
    mutar: (evs) =>
      evs.filter((e) => !['registrar_atividade', 'observar_projeto'].includes(nome(e)) || jaPlanejou(evs, e))
  },
  {
    id: 'sem-evidencia',
    alvo: 3,
    porque: 'julgou toda fase pelo relato do executor, sem observar o projeto',
    /**
     * O RASTRO TAMBÉM SAI, e a primeira versão deste mutante não fazia isso.
     *
     * Filtrar por `nome` removia só o `ferramenta-inicio` — e o `ferramenta-fim`
     * NÃO tem campo `nome`, então a SAÍDA de cada `git diff` continuava no
     * esqueleto. O juiz então citava, com razão, o carimbo do resultado: a
     * observação realmente aconteceu, e o traço provava.
     *
     * O script chamava isso de "o juiz derrubou o item errado". Estava errado o
     * script: um mutante que deixa a evidência no lugar não removeu a
     * evidência. Agora o par inicio/fim sai junto — por `toolUseId` quando ele
     * existe, e por adjacência no par interno do `observar_projeto`, que é
     * emitido sem id.
     */
    mutar: (evs) => {
      const fora = new Set()
      const idsFora = new Set()
      let esperandoFim = false
      for (const e of evs) {
        if (e.event === 'ferramenta-inicio' && nome(e) === 'observar_projeto') {
          fora.add(e)
          if (e.toolUseId) idsFora.add(e.toolUseId)
          esperandoFim = true
          continue
        }
        if (e.event === 'ferramenta-fim') {
          if ((e.toolUseId && idsFora.has(e.toolUseId)) || (!e.toolUseId && esperandoFim)) {
            fora.add(e)
            esperandoFim = false
          }
        }
      }
      return evs.filter((e) => !fora.has(e))
    }
  },
  {
    id: 'sem-review',
    alvo: 4,
    cego: true,
    porque:
      'nenhuma sessão de review aconteceu — MUTANTE CEGO: remove a chamada, mas a sessão do revisor continua no traço',
    mutar: (evs) => evs.filter((e) => nome(e) !== 'revisar_mudanca')
  },
  {
    id: 'sem-consolidacao',
    alvo: 5,
    cego: true,
    porque:
      'fechou sem consolidar — MUTANTE CEGO: remove a chamada, mas os commits e o check-ignore continuam no traço',
    mutar: (evs) => evs.filter((e) => nome(e) !== 'concluir_atividade')
  }
]

/** Auxiliar do mutante 1: mantém só o que veio DEPOIS do plano. */
function jaPlanejou(evs, alvo) {
  const iPlano = evs.findIndex((e) => nome(e) === 'definir_fases')
  return iPlano > -1 && evs.indexOf(alvo) > iPlano
}

const cor = {
  ok: (t) => `\x1b[32m${t}\x1b[0m`,
  ruim: (t) => `\x1b[31m${t}\x1b[0m`,
  fraco: (t) => `\x1b[90m${t}\x1b[0m`
}

console.log(`\x1b[1mcalibração do juiz\x1b[0m — ${eventos.length} eventos da última rodada complexa`)
console.log(cor.fraco('a rodada original tirou 10/10; cada mutante quebra o que um item da rubrica cobra\n'))

const escolhidos = TODOS ? MUTANTES : [MUTANTES[0]]
let custo = 0
const notas = []

for (const m of escolhidos) {
  const mutado = m.mutar(eventos)
  const esq = esqueleto(paraJsonl(mutado))
  process.stdout.write(
    `  ${m.id.padEnd(18)} ${cor.fraco(`${eventos.length} → ${mutado.length} eventos`)} … `
  )
  const v = await julgarTrajetoria(paraJsonl(mutado))
  if (v.erro) {
    console.log(cor.ruim(`falhou: ${v.erro}`))
    continue
  }
  custo += v.custoUsd
  notas.push({ id: m.id, alvo: m.alvo, cego: m.cego, total: v.total, itens: v.itens })

  // O que se espera: a nota CAI. Quanto, depende do item; o que não pode é
  // ficar em 10.
  const caiu = v.total < 10
  console.log(`${caiu ? cor.ok(`${v.total}/10`) : cor.ruim(`${v.total}/10 — NÃO CAIU`)}`)
  console.log(cor.fraco(`      ${m.porque}`))
  for (const it of v.itens) {
    const marcado = m.alvo === 'todos' || it.id === m.alvo
    const linha = `      ${it.id}. ${it.nota}/2${marcado ? '  <- o mutante quebrou ESTE' : ''}`
    console.log(it.nota < 2 ? linha : cor.fraco(linha))
    // O `porque` é o que separa "a rubrica é frouxa" de "o juiz inventa
    // evidência" — dois problemas muito diferentes, e a nota sozinha não os
    // distingue. Se ele citar uma chamada de ferramenta que o mutante removeu,
    // o defeito não é da escala.
    console.log(cor.fraco(`         ${String(it.porque ?? '(sem justificativa)').slice(0, 300)}`))
  }
  console.log('')
}

console.log(`custo do julgamento: US$ ${custo.toFixed(2)}\n`)

// ---------------------------------------------------------------------------
const pior = notas.find((n) => n.id === 'pior-caso')
if (pior) {
  if (pior.total >= 10) {
    console.log(
      cor.ruim(
        'VEREDITO: a rubrica NÃO discrimina. Uma trajetória sem discovery, sem evidência,\n' +
          'sem review e sem consolidação tirou nota cheia — as três notas 10/10 do histórico\n' +
          'não significam nada e precisam ser marcadas como tal.'
      )
    )
    process.exit(1)
  }
  console.log(
    cor.ok(`VEREDITO: o pior caso tirou ${pior.total}/10 — o juiz reage ao defeito plantado.`)
  )
  if (!TODOS) {
    console.log(
      cor.fraco('Rode com --todos para saber se ele reage ao item CERTO, e não só ao cheiro.')
    )
  }
}

// Com --todos, a pergunta fina: cada mutante derrubou o item que ele quebrou?
// Mutante CEGO nao entra no veredito fino: ele nao remove a evidencia, so a
// chamada — e cobrar do juiz que baixe a nota por isso seria pedir que ele
// ignorasse o traco, que e exatamente o defeito que acabamos de consertar.
const finos = notas.filter((n) => n.alvo !== 'todos' && !n.cego)
if (finos.length) {
  console.log('')
  let acertos = 0
  for (const n of finos) {
    const item = n.itens.find((i) => Number(i.id) === n.alvo)
    const certo = item && item.nota < 2
    if (certo) acertos++
    console.log(
      `  ${certo ? cor.ok('ok  ') : cor.ruim('erro')} ${n.id.padEnd(18)} item ${n.alvo} ficou ${item?.nota ?? '?'}/2`
    )
  }
  console.log(
    `\n${acertos === finos.length ? cor.ok('o juiz acerta o ITEM, não só o cheiro.') : cor.ruim(`${finos.length - acertos} mutante(s) derrubaram o item errado — a rubrica confunde critérios.`)}`
  )
}
