#!/usr/bin/env node
/**
 * QUAL VERSÃO DO CONTRATO TIROU A MELHOR NOTA (2026-09-05).
 *
 * A etapa 8.6 pede que o método EVOLUA com base no atrito medido. Metade disso
 * já existe há dias, montada por outros motivos, e nunca se falaram:
 *
 *   - a **linhagem**: o `~/.memoria.git` (§6.15) versiona o `metodologia.md`
 *     vivo a cada 15 minutos, então cada edição do contrato virou um commit
 *     datado e reversível;
 *   - a **nota**: toda linha de `evals/<régua>/historico.jsonl` já grava
 *     `metodologia: <sha12>` ao lado do custo, do gabarito e do perfil — o sha
 *     é `sha256(conteúdo).slice(0,12)`, como o `sha()` do `rodar-eval.mjs`.
 *
 * O que faltava era o JOIN. Sem ele, responder "qual versão do contrato mediu
 * melhor?" é arqueologia manual, e a literatura de agentes auto-evolutivos é
 * unânime em que essa resposta precisa ser barata: o Autogenesis Protocol
 * (arXiv 2604.15034) e o Governed Capability Evolution (arXiv 2604.08059)
 * tratam linhagem versionada e rollback como recursos de primeira classe —
 * *cada passo evolutivo rastreável, reversível, e sujeito a decisão explícita
 * de commit ou rollback* —, e a receita prática do cookbook da OpenAI para
 * agentes auto-evolutivos é literalmente guardar cada versão do prompt junto
 * com a nota do eval dela, para que o revert seja UMA LINHA
 * (`prompt_atual = melhor_prompt()`).
 *
 * É isso que este script entrega: a tabela, e o comando de volta.
 *
 * ## A armadilha honesta: a linhagem é mais nova que as medições
 *
 * O `~/.memoria.git` nasceu em 2026-09-05. As réguas medem desde 2026-09-01.
 * Então a MAIORIA dos shas do histórico não tem commit correspondente — não
 * porque algo quebrou, mas porque aquelas versões do contrato foram editadas
 * num tempo em que ninguém guardava o antes. Uma ferramenta honesta diz isso
 * como um fato sobre o que sabemos, e não some com as linhas nem finge erro:
 * elas aparecem agrupadas em "medição sem versão conhecida". Daqui para a
 * frente esse grupo para de crescer sozinho.
 *
 * ## Lente, não portão
 *
 * Sem `~/.memoria.git`, sem ssh ou sem histórico de régua, ele diz o que falta
 * e sai 0. Nada aqui deve reprovar ninguém: quem reprova é o aceite e a suíte.
 *
 * Uso:
 *   npm run linhagem
 */
import { execFileSync } from 'child_process'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const HOST = process.env.MIKOSHI_HOST || 'mikoshi'

/** O dia em que o `~/.memoria.git` passou a existir (§6.15). Antes disto, não há antes. */
const LINHAGEM_COMECA = '2026-09-05'

const cinza = (t) => `\x1b[90m${t}\x1b[0m`
const forte = (t) => `\x1b[1m${t}\x1b[0m`

/**
 * Um comando só, e do lado de lá.
 *
 * O sha que casa com a régua é o do CONTEÚDO, não o do commit — por isso o
 * `sha256sum` roda na VPS, onde o `git show` já entrega os bytes. Trazer cada
 * versão do arquivo por ssh para calcular aqui seria dezenas de round-trips
 * para chegar ao mesmo número.
 */
const COMANDO_REMOTO = `
set -u
R="$HOME/.memoria.git"
[ -d "$R" ] || { echo "SEM_REPO"; exit 0; }
[ -f "$HOME/metodologia.md" ] && echo "VIVO $(sha256sum < "$HOME/metodologia.md" | cut -c1-12)"
git --git-dir="$R" log --reverse --format='%H %aI %s' -- metodologia.md | while read -r c d s; do
  echo "V $c $d $(git --git-dir="$R" show "$c:metodologia.md" | sha256sum | cut -c1-12) $s"
done
`

function lerLinhagem() {
  let saida
  try {
    saida = execFileSync('ssh', ['-o', 'BatchMode=yes', HOST, COMANDO_REMOTO], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 8 * 1024 * 1024
    })
  } catch (err) {
    return {
      erro: `não consegui falar com ${HOST}: ${
        String(err.stderr || err.message)
          .trim()
          .split('\n')[0]
      }`
    }
  }
  if (saida.includes('SEM_REPO')) {
    return { erro: `${HOST} não tem ~/.memoria.git — rode \`memoria.sh init\` lá (§6.15)` }
  }
  const versoes = []
  let vivo = null
  for (const linha of saida.split('\n')) {
    const v = linha.match(/^VIVO\s+([0-9a-f]{12})/)
    if (v) vivo = v[1]
    const m = linha.match(/^V\s+(\S+)\s+(\S+)\s+([0-9a-f]{12})\s*(.*)$/)
    if (m) versoes.push({ commit: m[1], em: m[2], sha: m[3], assunto: m[4] })
  }
  return { versoes, vivo }
}

/** As réguas são descobertas pela existência do histórico, não por lista fixa. */
function lerReguas() {
  const base = join(RAIZ, 'evals')
  if (!existsSync(base)) return []
  const reguas = []
  for (const nome of readdirSync(base).sort()) {
    const arq = join(base, nome, 'historico.jsonl')
    if (!existsSync(arq)) continue
    const medicoes = readFileSync(arq, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l)
        } catch {
          return null
        }
      })
      .filter(Boolean)
    if (medicoes.length) reguas.push({ nome, medicoes })
  }
  return reguas
}

const mediana = (xs) => {
  const s = [...xs].filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  if (!s.length) return null
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * Agrupa as medições de uma régua por sha do contrato.
 *
 * O custo do grupo é a mediana das medianas: cada linha do histórico já é uma
 * rodada de n execuções resumida, e uma média das médias esconderia justo o
 * outlier caro que a série existe para mostrar.
 */
function agrupar(medicoes) {
  const grupos = new Map()
  for (const m of medicoes) {
    const sha = m.metodologia || '(sem sha)'
    if (!grupos.has(sha)) grupos.set(sha, [])
    grupos.get(sha).push(m)
  }
  const resumo = []
  for (const [sha, linhas] of grupos) {
    const nTotal = linhas.reduce((s, m) => s + (Number(m.n) || 0), 0)
    const okTotal = linhas.reduce((s, m) => s + (Number(m.gabaritoOk) || 0), 0)
    const juizes = linhas.map((m) => m.juiz?.total).filter((x) => Number.isFinite(x))
    resumo.push({
      sha,
      rodadas: linhas.length,
      custo: mediana(linhas.map((m) => m.custo?.mediana)),
      gabarito: nTotal ? `${okTotal}/${nTotal}` : '—',
      acerto: nTotal ? okTotal / nTotal : null,
      juiz: juizes.length ? mediana(juizes) : null,
      ultima: linhas
        .map((m) => m.em)
        .sort()
        .at(-1)
    })
  }
  return resumo
}

/**
 * A "melhor" versão: mais acerto no gabarito primeiro, menor custo como
 * desempate.
 *
 * Nesta ordem de propósito. O gabarito é a única coisa que o benchmark sabe
 * julgar sem opinião, e uma versão barata que erra a tarefa não é uma economia
 * — é uma rodada jogada fora. Custo só decide entre versões que entregaram.
 *
 * E versão que acertou ZERO nunca é eleita, mesmo sendo a única: chamar de
 * "melhor" a única medição de uma régua que ninguém passou seria transformar
 * ausência de comparação em recomendação — exatamente o erro que uma lente de
 * rollback não pode cometer.
 */
function melhor(resumo) {
  const candidatos = resumo.filter((r) => r.acerto > 0)
  if (!candidatos.length) return null
  return [...candidatos].sort(
    (a, b) => b.acerto - a.acerto || (a.custo ?? Infinity) - (b.custo ?? Infinity)
  )[0]
}

const dia = (iso) => (iso ? String(iso).slice(0, 10) : '—')

const linhagem = lerLinhagem()
const reguas = lerReguas()

console.log(forte('\nlinhagem do contrato × o que as reguas mediram'))

if (linhagem.erro) {
  console.log(cinza(`  ${linhagem.erro}`))
  console.log(cinza('  sem linhagem nao ha join — mas as reguas continuam medindo.\n'))
  process.exit(0)
}
if (!reguas.length) {
  console.log(cinza('  nenhum evals/*/historico.jsonl — nenhuma regua rodou ainda.\n'))
  process.exit(0)
}

const porSha = new Map(linhagem.versoes.map((v) => [v.sha, v]))
console.log(
  cinza(
    `  ${HOST}:~/.memoria.git — ${linhagem.versoes.length} versao(oes) do metodologia.md desde ${LINHAGEM_COMECA}` +
      `${linhagem.vivo ? `; a viva e ${linhagem.vivo}` : ''}\n`
  )
)

let semVersaoNoTotal = 0

for (const regua of reguas) {
  const resumo = agrupar(regua.medicoes).sort((a, b) =>
    String(a.ultima).localeCompare(String(b.ultima))
  )
  console.log(`  ${forte(regua.nome)}  ${cinza(`${regua.medicoes.length} medicao(oes)`)}`)
  console.log(cinza('    versao        passou a valer  rodadas  custo med.  gabarito  juiz'))
  for (const r of resumo) {
    const v = porSha.get(r.sha)
    if (!v) semVersaoNoTotal++
    const quando = v ? dia(v.em) : cinza('sem versao'.padEnd(14))
    console.log(
      `    ${r.sha.padEnd(13)} ${String(quando).padEnd(v ? 15 : 24)} ${String(r.rodadas).padStart(7)}  ` +
        `${(r.custo === null ? '—' : `US$ ${r.custo.toFixed(2)}`).padStart(10)}  ${String(r.gabarito).padStart(8)}  ` +
        `${r.juiz === null ? '—' : r.juiz.toFixed(1)}`
    )
  }

  // Versão do contrato que ninguém mediu é informação, não vazio: significa que
  // mudamos o método e nunca perguntamos se ficou melhor.
  const medidos = new Set(resumo.map((r) => r.sha))
  for (const v of linhagem.versoes) {
    if (medidos.has(v.sha)) continue
    console.log(
      cinza(
        `    ${v.sha.padEnd(13)} ${dia(v.em).padEnd(15)} SEM MEDICAO — mudou o metodo e nunca foi medido`
      )
    )
  }

  const m = melhor(resumo)
  if (!m) {
    console.log(cinza('    nenhuma versao acertou o gabarito nesta regua — nada a eleger'))
  } else {
    const v = porSha.get(m.sha)
    const eAtual = linhagem.vivo && m.sha === linhagem.vivo
    console.log(
      `    ${forte('melhor:')} ${m.sha} ` +
        cinza(
          `(${m.gabarito} no gabarito${m.custo === null ? '' : `, US$ ${m.custo.toFixed(2)} medianos`})`
        ) +
        (eAtual ? cinza(' — e a versao viva') : '')
    )
    if (!eAtual && v) {
      // O `melhor_prompt()` da receita: voltar tem de ser uma linha.
      console.log(
        cinza(
          `    voltar a ela:  ssh ${HOST} 'git --git-dir=$HOME/.memoria.git show ${v.commit}:metodologia.md > ~/metodologia.md'`
        )
      )
    } else if (!eAtual) {
      console.log(
        cinza(
          '    voltar a ela: impossivel — esta versao e anterior a linhagem, o texto dela nao existe em lugar nenhum'
        )
      )
    }
  }
  console.log('')
}

if (semVersaoNoTotal) {
  console.log(
    cinza(
      `  ${semVersaoNoTotal} linha(s) acima sao medicoes de versoes que a linhagem nao conhece.\n` +
        `  Nao e defeito: o ~/.memoria.git nasceu em ${LINHAGEM_COMECA} e as reguas medem desde antes disso,\n` +
        '  quando uma edicao do contrato nao deixava rastro. Daqui para a frente esse grupo nao cresce sozinho.\n'
    )
  )
}
