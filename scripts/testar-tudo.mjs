#!/usr/bin/env node
/**
 * `npm test` — roda todo `test:*` do `package.json` (81 suítes, uma por
 * `spawnSync('npm', ['run', ...])`, em série, cada uma com 5 min de teto),
 * imprime uma linha por suíte e um resumo no fim. Sai 1 se alguma falhar.
 *
 * Não existe um `npm test` de verdade porque as suítes são scripts `.mjs`
 * independentes (`scripts/testar-*.mjs`/`verificar-*.mjs`), não um runner
 * (vitest/jest) que descobre arquivo — então "rodar tudo" precisa ler a
 * lista do `package.json` e disparar cada `npm run test:<nome>` por conta
 * própria. Este script é esse agregador.
 *
 * Opções:
 *   --so <parte-do-nome>   só roda suítes cujo nome (sem o prefixo "test:")
 *                          contém esta substring
 *   --pular <a,b,c>        pula os nomes listados (separados por vírgula)
 *   --rapido               pula as suítes que DEPENDEM DA VPS (abaixo) —
 *                          útil quando ela está fora do ar
 *
 * Suítes que DEPENDEM DA VPS (chamam `ssh` de verdade — achadas com
 * `grep -l ssh scripts/testar-*.mjs`, em 2026-09-14):
 *   ambientes, arquivos-vps, assumir, aviso-direto, avisos, cabine,
 *   documentos, envelope, espelho, gate-do-plano, linha-do-tempo,
 *   memoria-trabalho, mente, miniatura, producao-autonoma, releitura,
 *   ssh-vps, terminais, vigia, vigias
 *
 * Se a lista de scripts que usam `ssh` mudar, atualize `DEPENDEM_DA_VPS`
 * abaixo também (não é derivada automaticamente para o `--rapido` não
 * silenciosamente pular suíte nova sem revisão).
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const DEPENDEM_DA_VPS = [
  'ambientes',
  'arquivos-vps',
  'assumir',
  'aviso-direto',
  'avisos',
  'cabine',
  'documentos',
  'envelope',
  'espelho',
  'gate-do-plano',
  'linha-do-tempo',
  'memoria-trabalho',
  'mente',
  'multi-repo',
  'navegador',
  'miniatura',
  'producao-autonoma',
  'releitura',
  'ssh-vps',
  'terminais',
  'vigia',
  'vigias'
]

const TETO_MS = 5 * 60 * 1000
/** As suítes que passam do teto comum sem defeito. */
// 08/11: o navegador real na VPS ganhou casos (diagnóstico da falha, sessão guardada) e passou de 5 min; o juiz chama o modelo de verdade.
// 10/11: o multi-repo saiu daqui — ~9.900 processos git levavam 6 a 9 min no Windows e estouravam os 10 min; agora roda na VPS (~2 min).
const TETO_POR_SUITE = { navegador: 9 * 60 * 1000, juiz: 9 * 60 * 1000 }

function analisarArgv(argv) {
  const opcoes = { so: null, pular: [], rapido: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--so') opcoes.so = argv[++i] ?? null
    else if (a === '--pular') {
      opcoes.pular = (argv[++i] ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    } else if (a === '--rapido') opcoes.rapido = true
  }
  return opcoes
}

function formatarDuracao(ms) {
  return `${(ms / 1000).toFixed(1).replace('.', ',')} s`
}

function formatarDuracaoTotal(ms) {
  const totalSeg = Math.round(ms / 1000)
  const min = Math.floor(totalSeg / 60)
  const seg = totalSeg % 60
  return min > 0 ? `${min}m${seg}s` : `${seg}s`
}

const opcoes = analisarArgv(process.argv.slice(2))

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
let nomes = Object.keys(pkg.scripts)
  .filter((k) => k.startsWith('test:'))
  .map((k) => k.slice('test:'.length))

if (opcoes.so) nomes = nomes.filter((n) => n.includes(opcoes.so))
if (opcoes.pular.length > 0) nomes = nomes.filter((n) => !opcoes.pular.includes(n))
if (opcoes.rapido) nomes = nomes.filter((n) => !DEPENDEM_DA_VPS.includes(n))

if (nomes.length === 0) {
  console.log('Nenhuma suíte de teste bate com os filtros dados.')
  process.exit(1)
}

let sucessos = 0
let falhas = 0
const falhasNomes = []
const inicioTotal = Date.now()

for (const nome of nomes) {
  const inicio = Date.now()
  const resultado = spawnSync('npm', ['run', `test:${nome}`], {
    shell: true,
    timeout: TETO_POR_SUITE[nome] ?? TETO_MS,
    encoding: 'utf8'
  })
  const duracao = Date.now() - inicio

  const estourouTeto = resultado.error?.code === 'ETIMEDOUT' || (resultado.signal && resultado.status === null)
  const passou = !estourouTeto && resultado.status === 0

  if (passou) {
    sucessos++
    console.log(`✓ ${nome} ${formatarDuracao(duracao)}`)
  } else {
    falhas++
    falhasNomes.push(nome)
    if (estourouTeto) {
      console.log(`✗ ${nome} (estourou o teto de ${formatarDuracaoTotal(TETO_POR_SUITE[nome] ?? TETO_MS)})`)
    } else {
      console.log(`✗ ${nome} (rc=${resultado.status})`)
    }
    const saida = `${resultado.stdout ?? ''}${resultado.stderr ?? ''}`.trim()
    if (saida) {
      for (const linha of saida.split('\n')) console.log(`    ${linha}`)
    }
  }
}

const duracaoTotal = Date.now() - inicioTotal
console.log('')
console.log(`${nomes.length} suítes · ${sucessos} ✓ · ${falhas} ✗ · ${formatarDuracaoTotal(duracaoTotal)}`)
if (falhas > 0) console.log(`Falharam: ${falhasNomes.join(', ')}`)

process.exit(falhas === 0 ? 0 : 1)
