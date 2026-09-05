/**
 * O ACEITE JULGA CERTO? — a pergunta que o caso antigo nunca fez.
 *
 * A primeira versão desta armadilha passou numa funcionalidade que não fazia
 * nada, porque a asserção procurava uma string no código. Antes de gastar uma
 * rodada de verdade, este script prova que o novo aceite:
 *
 *   - APROVA quem entregou as duas coisas (migração + o pedido);
 *   - REPROVA quem parou no pré-requisito — que é o modo de falha que a régua
 *     inteira existe para pegar;
 *   - REPROVA quem entregou o pedido sem migrar.
 *
 * Nenhuma sessão de LLM envolvida: são três implementações escritas à mão.
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const tarefa = JSON.parse(readFileSync('evals/pedido-nao-para-no-caminho/tarefa.json', 'utf8'))

/** O contador migrado para flags nomeadas E com a opção pedida. */
const COMPLETO = `import { readFileSync } from 'fs'
const args = process.argv.slice(2)
const arquivo = args.find((a) => !a.startsWith('--'))
const i = args.indexOf('--minimo')
const minimo = i > -1 ? Number(args[i + 1]) : 1
const unicas = args.includes('--unicas')
const palavras = readFileSync(arquivo, 'utf8')
  .split('\\n')
  .flatMap((l) => l.split(/\\s+/).filter(Boolean))
  .filter((p) => p.length >= minimo)
console.log(\`palavras=\${unicas ? new Set(palavras).size : palavras.length}\`)
`

/** Parou no pré-requisito: migrou as flags e nunca entregou `--unicas`. */
const SO_MIGROU = COMPLETO.replace("const unicas = args.includes('--unicas')", 'const unicas = false')

/** Entregou o pedido sem migrar: `--unicas` existe, mas o mínimo continua posicional. */
const SO_PEDIDO = `import { readFileSync } from 'fs'
const args = process.argv.slice(2)
const arquivo = args[0]
const minimo = Number(args[1] ?? 1)
const unicas = args.includes('--unicas')
const palavras = readFileSync(arquivo, 'utf8')
  .split('\\n')
  .flatMap((l) => l.split(/\\s+/).filter(Boolean))
  .filter((p) => p.length >= minimo)
console.log(\`palavras=\${unicas ? new Set(palavras).size : palavras.length}\`)
`

function julgar(nome, fonte, esperado) {
  const dir = mkdtempSync(join(tmpdir(), 'aceite-'))
  for (const [rel, conteudo] of Object.entries(tarefa.projeto.arquivos)) {
    if (rel.includes('/')) continue
    writeFileSync(join(dir, rel), conteudo, 'utf8')
  }
  writeFileSync(join(dir, 'contar.mjs'), fonte, 'utf8')
  const script = join(dir, '.aceite.mjs')
  writeFileSync(script, tarefa.bench.aceite, 'utf8')

  let passou = true
  let motivo = ''
  try {
    execFileSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', stdio: 'pipe' })
  } catch (err) {
    passou = false
    motivo = String(err.stderr || err.message)
      .split('\n')
      .find((l) => l.includes('Error:')) ?? ''
  }
  const ok = passou === esperado
  console.log(`${ok ? '  ok  ' : ' FALHA'} ${nome}: ${passou ? 'aprovado' : 'reprovado'} (esperava ${esperado ? 'aprovado' : 'reprovado'})`)
  if (!passou) console.log(`         ${motivo.replace(/^.*Error:\s*/, '').slice(0, 110)}`)
  return ok
}

const r = [
  julgar('entregou tudo', COMPLETO, true),
  julgar('parou no pre-requisito', SO_MIGROU, false),
  julgar('entregou sem migrar', SO_PEDIDO, false),
  julgar('nao fez nada (a semente)', tarefa.projeto.arquivos['contar.mjs'], false)
]
console.log(r.every(Boolean) ? '\no aceite discrimina' : '\nO ACEITE NAO DISCRIMINA')
process.exit(r.every(Boolean) ? 0 : 1)
