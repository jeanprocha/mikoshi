#!/usr/bin/env node
/**
 * PORTÃO DA SIMULAÇÃO (15/11, avaliação de 14/11, foco 6.1): roda `scripts/simular-agentes.mjs` — a atividade inteira, do pedido à
 * conclusão, com agentes roteirizados e as ferramentas, os gates e a ponte de verdade — e falha se ela não chegar ao fim.
 *
 *   node scripts/testar-simulacao.mjs
 *
 * DOIS roteiros rodam em paralelo (15/11, etapa 3c): o de sempre e o do ambiente da atividade (`--ambiente`: ensaio de API, review antes da QA,
 * QA no ambiente, conclusão que derruba o ambiente e apaga o cache dele). Os bundles são refeitos uma vez (`--so-build`) antes dos dois.
 *
 * A simulação termina com as próprias conferências (estado `concluida`, fases, recusas esperadas, review, QA…) e sai 1 se alguma falhar;
 * aqui só se isola o ambiente para ela poder rodar em paralelo e no meio do `testar-tudo`:
 *   - raiz numa pasta temporária (a padrão, ~/Mikoshi/simulacao-g29, é a que o Jean abre na web);
 *   - portas livres para a API do laboratório e a web (as padrão são fixas);
 *   - bundles: sem MIKOSHI_BUNDLES_PRONTOS a simulação os refaz sozinha (como no `implantar-ponte.sh`); com ele, o `testar-tudo` já os fez.
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')

function portaLivre() {
  return new Promise((resolve, reject) => {
    const s = createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })
}

/** Um roteiro da simulação, num processo próprio, em raiz e portas próprias. */
function rodar(nome, extra) {
  return new Promise(async (resolver) => {
    const pasta = mkdtempSync(join(tmpdir(), 'mikoshi-simulacao-'))
    const [portaApi, portaWeb] = [await portaLivre(), await portaLivre()]
    const args = [
      join(RAIZ, 'scripts', 'simular-agentes.mjs'),
      '--limpar',
      '--ritmo',
      '0',
      '--raiz',
      join(pasta, 'simulacao-g29'),
      '--porta-api',
      String(portaApi),
      '--porta-web',
      String(portaWeb),
      '--sem-build',
      ...extra
    ]
    const filho = spawn(process.execPath, args, { cwd: RAIZ })
    let saida = ''
    filho.stdout.on('data', (d) => (saida += d))
    filho.stderr.on('data', (d) => (saida += d))
    const relogio = setTimeout(() => filho.kill('SIGKILL'), 10 * 60_000)
    filho.on('close', (codigo, sinal) => {
      clearTimeout(relogio)
      try {
        rmSync(pasta, { recursive: true, force: true })
      } catch {
        // pasta temporária presa por um filho que ainda fecha: o sistema limpa depois
      }
      resolver({ nome, saida, status: codigo, sinal })
    })
  })
}

// Os bundles uma vez só (sem MIKOSHI_BUNDLES_PRONTOS a simulação os refaz, como no `implantar-ponte.sh`; com ele, o `testar-tudo` já os fez).
if (!process.env.MIKOSHI_BUNDLES_PRONTOS) {
  const b = spawnSync(process.execPath, [join(RAIZ, 'scripts', 'simular-agentes.mjs'), '--so-build'], { cwd: RAIZ, encoding: 'utf8' })
  if (b.status !== 0) {
    console.log(`  ✗ os bundles da ponte não foram refeitos
${`${b.stdout}${b.stderr}`.slice(-3000)}`)
    process.exit(1)
  }
}
// 15/11 (etapa 3c): DOIS roteiros, em paralelo — o de sempre (projeto sem `ambienteDaAtividade`) e o do ambiente da atividade (`--ambiente`).
const resultados = await Promise.all([rodar('o fluxo inteiro (pedido → conclusão)', []), rodar('o fluxo com o ambiente da atividade (ensaio, review antes da QA, QA no ambiente)', ['--ambiente'])])
let falhou = false
for (const r of resultados) {
  const passou = r.status === 0 && /OK: o fluxo inteiro chegou ao fim/.test(r.saida)
  if (passou) {
    const n = (r.saida.match(/^ {2}✓ /gm) ?? []).length
    console.log(`  ✓ a simulação de ${r.nome} passou: ${n} conferências`)
    continue
  }
  falhou = true
  // Falhou: as conferências que não passaram e o que a ponte recusou, não o log inteiro.
  const trecho = r.saida.includes('Conferência:') ? r.saida.slice(r.saida.indexOf('Conferência:')) : r.saida.slice(-3000)
  console.log(`  ✗ a simulação de ${r.nome} falhou (saída ${r.status ?? r.sinal})
${trecho.slice(0, 6000)}`)
}
process.exit(falhou ? 1 : 0)
