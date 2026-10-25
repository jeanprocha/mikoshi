#!/usr/bin/env node
/**
 * TESTE SECO de `ehComandoDeTeste` (G23 §2, `src/main/comandosDeTeste.ts`) —
 * pura, sem I/O: um `comando` (e extras opcionais) entrando, `boolean` saindo.
 *
 * Prova, em ordem:
 *  1–17. Cada corredor comum aceito (um caso por corredor, com e sem args
 *        simples onde faz sentido).
 *  18–21. Cauda proibida recusa mesmo em cima de um corredor válido: `&&`,
 *         `;`, `|`, redirecionamento `>`.
 *  22–23. `extras` aceito por igualdade EXATA do comando normalizado, e
 *         recusado quando ganha cauda (o texto deixa de bater e a cauda
 *         reprova de qualquer jeito).
 *  24–25. `git status` e `rm -rf` NÃO são comando de teste.
 *
 * Rode com `npm run test:comandos-de-teste`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'comandos-de-teste-'))

const outfile = join(dir, 'comandos-de-teste.mjs')
buildSync({
  entryPoints: ['src/main/comandosDeTeste.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile,
  logLevel: 'error'
})

const { ehComandoDeTeste, linhaDoComandoDaMaquina } = await import(pathToFileURL(outfile).href)

let falhas = 0
function caso(descricao, comando, extras, esperado) {
  const veio = ehComandoDeTeste(comando, extras)
  if (veio === esperado) {
    console.log(`  ✓ ${descricao}`)
  } else {
    falhas++
    console.log(`  ✗ ${descricao} — comando ${JSON.stringify(comando)}, esperava ${esperado}, veio ${veio}`)
  }
}

console.log('\nCorredores comuns aceitos')
caso('npm test', 'npm test', [], true)
caso('npm t', 'npm t', [], true)
caso('npm test com args', 'npm test -- --watch=false', [], true)
caso('npm run test', 'npm run test', [], true)
caso('npm run test:algo', 'npm run test:comandos-de-teste', [], true)
caso('npm run typecheck', 'npm run typecheck', [], true)
caso('npm run lint', 'npm run lint', [], true)
caso('node testar.mjs', 'node testar.mjs', [], true)
caso('node --test', 'node --test test/', [], true)
caso('node <arquivo>.test.mjs', 'node tests/soma.test.mjs', [], true)
caso('node <arquivo>.test.js', 'node tests/soma.test.js', [], true)
caso('npx vitest run', 'npx vitest run', [], true)
caso('npx jest', 'npx jest --ci', [], true)
caso('npx tsc --noEmit', 'npx tsc --noEmit', [], true)
caso('pytest', 'pytest -k soma', [], true)
caso('python -m pytest', 'python -m pytest tests/', [], true)
caso('go test', 'go test ./...', [], true)
caso('dotnet test', 'dotnet test', [], true)
caso('php artisan test', 'php artisan test', [], true)
caso('cargo test', 'cargo test', [], true)

console.log('\nEspaços múltiplos e pontas normalizam antes de julgar')
caso('espaços múltiplos e trim colapsam para um corredor válido', '   npm   test  ', [], true)

console.log('\nCauda proibida recusa mesmo em cima de um corredor válido')
caso('npm test && rm -rf x', 'npm test && rm -rf x', [], false)
caso('npm test; rm -rf x', 'npm test; rm -rf x', [], false)
caso('npm test | tee saida.txt', 'npm test | tee saida.txt', [], false)
caso('node testar.mjs > saida.txt', 'node testar.mjs > saida.txt', [], false)
caso('npm test com substituição de comando', 'npm test $(rm -rf x)', [], false)
caso('npm test com crase', 'npm test `rm -rf x`', [], false)
caso('npm test com quebra de linha escondendo outro comando', 'npm test\nrm -rf x', [], false)
caso('npm test com & de segundo plano no fim', 'npm test &', [], false)

console.log('\nextras do ambiente: igualdade exata')
caso('extra aceito por igualdade exata', './scripts/suite-propria.sh', ['./scripts/suite-propria.sh'], true)
caso(
  'extra com cauda acrescentada não bate mais (e reprova pela cauda de qualquer jeito)',
  './scripts/suite-propria.sh && rm -rf x',
  ['./scripts/suite-propria.sh'],
  false
)
caso('extra não bate por prefixo', './scripts/suite-propria.sh --extra', ['./scripts/suite-propria.sh'], false)

// 2026-10-22: o declarado que termina num corredor aceita argumentos simples (o revisor de fase roda só o que mudou).
const DOCKER = 'docker run --rm -u 1000:1000 -v /home/jean/projetos/rein/Ctrle7Api:/home/jean/projetos/rein/Ctrle7Api -w /home/jean/projetos/rein/Ctrle7Api ctrle7-php85-test:latest php artisan test'
caso('extra docker aceito por igualdade', DOCKER, [DOCKER], true)
caso('extra docker + arquivo de teste', `${DOCKER} tests/Feature/ClienteTest.php`, [DOCKER], true)
caso('extra docker + --filter e --compact', `${DOCKER} --compact --filter=EspelhoClienteApiV1Test`, [DOCKER], true)
caso('extra docker + --testsuite', `${DOCKER} --testsuite=Arquitetura`, [DOCKER], true)
caso('extra docker + cauda continua recusado', `${DOCKER} --compact && rm -rf x`, [DOCKER], false)
caso('extra docker + pipe continua recusado', `${DOCKER} | tail -40`, [DOCKER], false)
caso('outro docker (prefixo diferente) não bate', DOCKER.replace('ctrle7-php85-test:latest', 'outra:latest') + ' --compact', [DOCKER], false)
caso('docker sem extra declarado não é teste', `${DOCKER} --compact`, [], false)

console.log('\nO que NÃO é comando de teste')
caso('git status não é teste', 'git status', [], false)
caso('rm -rf não é teste', 'rm -rf /tmp/x', [], false)

// 2026-10-24: o comando de teste da máquina chega ao executor como o que MANDA (o executor seguiu a receita do CLAUDE.md duas vezes).
console.log('\nlinhaDoComandoDaMaquina: a linha do brief do executor')
function linha(descricao, veio, esperado) {
  const certo = typeof esperado === 'function' ? esperado(veio) : veio === esperado
  if (certo) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao} — veio ${JSON.stringify(veio)}`)
  }
}
const REGRA = 'ignore receitas de docker do CLAUDE.md do repositório'
const OUTRO = 'node conferir.mjs'
linha('sem comando no ambientes.json: nenhuma linha', linhaDoComandoDaMaquina([], 'roda `php artisan test`'), '')
linha('só comandos em branco: nenhuma linha', linhaDoComandoDaMaquina(['  ', ''], ''), '')
linha('um comando: a linha manda usar exatamente ele', linhaDoComandoDaMaquina([DOCKER], 'roda `php artisan test`'), `Comando de teste desta máquina (use exatamente este; ${REGRA}): \`${DOCKER}\``)
linha('comando repetido conta uma vez só', linhaDoComandoDaMaquina([DOCKER, ` ${DOCKER} `]), `Comando de teste desta máquina (use exatamente este; ${REGRA}): \`${DOCKER}\``)
linha('vários comandos, a fase cita um: só o citado', linhaDoComandoDaMaquina([DOCKER, OUTRO], `roda \`${OUTRO}\``), `Comando de teste desta máquina (use exatamente este; ${REGRA}): \`${OUTRO}\``)
linha('vários comandos, a fase cita o declarado com argumentos: o declarado', linhaDoComandoDaMaquina([DOCKER, OUTRO], `roda \`${DOCKER} --compact\``), `Comando de teste desta máquina (use exatamente este; ${REGRA}): \`${DOCKER}\``)
linha('vários comandos, a fase não cita nenhum: a lista toda', linhaDoComandoDaMaquina([DOCKER, OUTRO], 'nada entre crases'), (v) => v.startsWith('Comandos de teste desta máquina (use exatamente um destes;') && v.includes(DOCKER) && v.includes(OUTRO))

rmSync(DIST_TESTE, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
