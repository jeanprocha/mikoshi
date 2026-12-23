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

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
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

const { ehComandoDeTeste, comandoDeTesteParaRodar, linhaDoComandoDaMaquina, comandosDoRevisor, paragrafoDasVerificacoes, comandosDeclarados } = await import(pathToFileURL(outfile).href)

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
// 2026-10-25: lint saiu dos corredores comuns — no Ctrle7Web é `eslint . --fix` e reescreve arquivo; só passa se o projeto declara.
caso('npm run lint NÃO é corredor comum (pode ser --fix)', 'npm run lint', [], false)
caso('npm run lint:check também só declarado', 'npm run lint:check', [], false)
caso('npm run lint declarado como verificação passa', 'npm run lint', ['npm run lint'], true)
caso('npm run lint:check declarado passa', 'npm run lint:check', ['npm run lint:check'], true)
caso('lint declarado não vira lint com outro argumento (script peculiar, só por igualdade)', 'npm run lint --fix', ['npm run lint'], false)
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

// Corredor PHP sem artisan (o revisor de uma atividade teve `vendor/bin/phpunit` recusado). Só o corredor, com argumentos:
// prefixo `VAR=valor` e cauda de shell continuam recusados.
console.log('\nvendor/bin/phpunit')
caso('vendor/bin/phpunit', 'vendor/bin/phpunit', [], true)
caso('./vendor/bin/phpunit com arquivo', './vendor/bin/phpunit tests/Unit/X.php', [], true)
caso('vendor/bin/phpunit --filter', 'vendor/bin/phpunit --filter=Caso tests/Unit/X.php', [], true)
casoCom('cd <repositório do projeto> && vendor/bin/phpunit', 'cd dashboard-api && vendor/bin/phpunit', [], { cwd: '/p', pastasDoProjeto: ['/p', '/p/dashboard-api'] }, true)
caso('prefixo VAR=valor continua recusado', 'DB_CONNECTION=pgsql vendor/bin/phpunit', [], false)
caso('cauda ; rm continua recusada', 'vendor/bin/phpunit; rm -rf x', [], false)
caso('cauda && rm continua recusada', 'vendor/bin/phpunit && rm -rf x', [], false)
caso('outro binário do vendor não entra', 'vendor/bin/pint', [], false)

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

// Item 4 do PENDENCIAS-V2 (REIN, 27/10, "versão no Sobre"): os dois casos reais. Fase 1: a fase escreveu o docker declarado com
// `"$PWD"` e `--filter`, e não casou (teste sem código). Fase 4: a fase citou só `php artisan test --testsuite=Contrato`, que casou um
// corredor comum e rodou FORA do contêiner (exit 255). Agora `$PWD`/`$(pwd)`/o caminho absoluto valem o mesmo, e o sufixo de um
// embrulho declarado roda DENTRO dele.
console.log('\nitem 4: $PWD e o caminho do repositório valem o mesmo; o sufixo de um embrulho roda dentro dele')
const PASTA = '/home/jean/projetos/rein/Ctrle7Api'
const DOCKER_PWD = 'docker run --rm -u 1000:1000 -v "$PWD":/home/jean/projetos/rein/Ctrle7Api -w /home/jean/projetos/rein/Ctrle7Api ctrle7-php85-test:latest php artisan test'
function roda(descricao, comando, extras, pasta, esperado) {
  const veio = comandoDeTesteParaRodar(comando, extras, pasta)
  if (veio === esperado) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao} — comando ${JSON.stringify(comando)}, esperava ${JSON.stringify(esperado)}, veio ${JSON.stringify(veio)}`)
  }
}
roda('fase 1 da REIN: o declarado com "$PWD" no lugar do caminho absoluto, mais --filter, casa — e o que roda é o DECLARADO (caminho absoluto) mais o --filter da fase', `${DOCKER_PWD} --filter=VersaoTest`, [DOCKER], PASTA, `${DOCKER} --filter=VersaoTest`)
if (ehComandoDeTeste(`${DOCKER_PWD} --filter=VersaoTest`, [DOCKER], PASTA)) console.log('  ✓ ...ehComandoDeTeste com a pasta diz true')
else { falhas++; console.log('  ✗ ...ehComandoDeTeste com a pasta diz true') }
roda('...sem a pasta do repositório, "$PWD" não vale como o caminho absoluto (não há como saber que são o mesmo)', `${DOCKER_PWD} --filter=VersaoTest`, [DOCKER], undefined, null)
roda('$(pwd) e ${PWD} também valem como $PWD, e o declarado é o que roda', DOCKER.replace(`-v ${PASTA}:`, '-v $(pwd):').replace(`-w ${PASTA}`, '-w "${PWD}"'), [DOCKER], PASTA, DOCKER)
roda('o declarado escrito com "$PWD" e a fase com o caminho absoluto: casa, e roda o declarado', `${DOCKER} --compact`, [DOCKER_PWD], PASTA, `${DOCKER_PWD} --compact`)
roda('$(pwd; rm -rf x) continua barrado (só o $(pwd) literal é trocado)', DOCKER.replace(`-v ${PASTA}:`, '-v $(pwd; rm -rf x):'), [DOCKER], PASTA, null)
roda('caminho parecido (/…/Ctrle7Api-velha) NÃO é o repositório', DOCKER.replace(`-v ${PASTA}:`, `-v ${PASTA}-velha:`), [DOCKER], PASTA, null)
caso('fase 4 da REIN: só o sufixo `php artisan test --testsuite=Contrato` com o docker declarado é aceito', 'php artisan test --testsuite=Contrato', [DOCKER], true)
roda('...e roda DENTRO do embrulho: o docker declarado mais o sufixo da fase', 'php artisan test --testsuite=Contrato', [DOCKER], PASTA, `${DOCKER} --testsuite=Contrato`)
roda('...o sufixo sem argumentos também roda dentro do embrulho', 'php artisan test', [DOCKER], undefined, DOCKER)
roda('...o sufixo nunca roda fora do embrulho quando há um declarado que o embrulha (nem com --filter e caminho)', 'php artisan test --filter=X tests/Feature/A.php', [DOCKER], PASTA, `${DOCKER} --filter=X tests/Feature/A.php`)
roda('sem embrulho declarado, o corredor comum roda como sempre (com $(pwd) na forma "$PWD")', 'php artisan test --testsuite=Contrato', [], PASTA, 'php artisan test --testsuite=Contrato')
roda('sufixo com cauda de shell continua barrado', 'php artisan test && rm -rf x', [DOCKER], PASTA, null)
roda('outro comando do mesmo programa não é o sufixo (php artisan migrate)', 'php artisan migrate', [DOCKER], PASTA, null)
roda('o embrulho com outra imagem não casa o declarado nem é corredor', DOCKER.replace('ctrle7-php85-test:latest', 'outra:latest'), [DOCKER], PASTA, null)
roda('embrulho de ssh: `ssh homolog npm test` declarado aceita `npm test -- --run x` dentro dele', 'npm test -- --run x', ['ssh homolog npm test'], undefined, 'ssh homolog npm test -- --run x')
roda('declarado sem corredor no fim (script próprio) não é embrulho: o sufixo não vale', 'suite-propria.sh --x', ['./scripts/suite-propria.sh'], undefined, null)
roda('declarado igual ao corredor (sem embrulho): igualdade e argumentos como antes', 'npm test -- --watch=false', ['npm test'], undefined, 'npm test -- --watch=false')
roda('--prefix: o que roda é o comando da fase (o prefixo escolhe a pasta)', 'npm run typecheck --prefix /home/jean/projetos/x/web', [], undefined, 'npm run typecheck --prefix /home/jean/projetos/x/web')

// 2026-10-25: os comandos de VERIFICAÇÃO declarados (typecheck, lint, contagem de exceções, conferência de telas) entram na
// lista do revisor do review final e passam pela MESMA regra do teste — nenhuma regra nova no envelope.
console.log('\ncomandosDeVerificacao: o revisor roda o declarado, com a mesma regra do teste')
const VERIF = ['npm run types:check', 'npm run lint', 'npm run excecoes:contar', 'npm run conferir:telas']
const PERMITIDOS = comandosDoRevisor(['./scripts/suite-propria.sh'], VERIF)
linha('a lista do revisor junta teste e verificação, sem repetir', JSON.stringify(comandosDoRevisor(['npm test', ' npm run lint '], ['npm run lint', 'npm run types:check'])), JSON.stringify(['npm test', 'npm run lint', 'npm run types:check']))
linha('sem verificação declarada, a lista é a de teste, como era', JSON.stringify(comandosDoRevisor(['npm test'], [])), JSON.stringify(['npm test']))
caso('verificação fora dos corredores comuns: aceita por igualdade (npm run types:check)', 'npm run types:check', PERMITIDOS, true)
caso('verificação: npm run excecoes:contar', 'npm run excecoes:contar', PERMITIDOS, true)
caso('verificação: npm run conferir:telas', ' npm  run   conferir:telas ', PERMITIDOS, true)
caso('sem declarar, npm run types:check não é comando de teste', 'npm run types:check', ['./scripts/suite-propria.sh'], false)
caso('verificação com cauda continua recusada (&&)', 'npm run types:check && rm -rf x', PERMITIDOS, false)
caso('verificação com pipe continua recusada', 'npm run excecoes:contar | tail -5', PERMITIDOS, false)
caso('verificação com redirecionamento continua recusada', 'npm run conferir:telas > saida.txt', PERMITIDOS, false)
caso('verificação com substituição de comando continua recusada', 'npm run types:check $(rm -rf x)', PERMITIDOS, false)
caso('verificação não vale por prefixo (script peculiar só por igualdade)', 'npm run excecoes:contar --fix', PERMITIDOS, false)
caso('script que não foi declarado não passa', 'npm run publicar', PERMITIDOS, false)
caso('verificação declarada que termina num corredor aceita argumentos simples', 'docker run --rm img:1 npx tsc --noEmit -p tsconfig.web.json', ['docker run --rm img:1 npx tsc --noEmit'], true)

console.log('\nparagrafoDasVerificacoes: o parágrafo do brief do review final')
linha('nada declarado: nenhum parágrafo (o brief fica como era)', paragrafoDasVerificacoes([], []), '')
linha('repositórios sem verificação: nenhum parágrafo', paragrafoDasVerificacoes([{ nome: 'api', pasta: '/p/api', comandos: [] }], []), '')
const unico = paragrafoDasVerificacoes([], VERIF)
linha('lista única: traz os comandos, a instrução do diff e a proibição de "fora do escopo"', unico, (v) => VERIF.every((c) => v.includes(`\`${c}\``)) && v.includes('diff em `.ts` → typecheck') && v.includes('Não escreva "fora do escopo" para uma verificação declarada') && v.includes('sem `cd`'))
const porRepo = paragrafoDasVerificacoes([{ nome: 'web', pasta: '/p/web', comandos: VERIF.slice(0, 3) }, { nome: 'api', pasta: '/p/api', comandos: [] }, { nome: 'mobile', pasta: '/p/mobile', comandos: ['npm run lint'] }], [])
linha('por repositório: cd de cada um com a lista dele, e quem não declarou fica de fora', porRepo, (v) => v.includes('web (`cd /p/web`): `npm run types:check`') && v.includes('mobile (`cd /p/mobile`): `npm run lint`') && !v.includes('/p/api') && v.includes('fora do escopo'))

// 2026-10-25: rodar a verificação de FORA da pasta do projeto (--prefix). O script continua tendo de ser um corredor ou
// um comando declarado; o --prefix só escolhe a pasta, então `build` e companhia seguem recusados.
console.log('\nnpm com --prefix: a mesma verificação, de outra pasta')
caso('npm run typecheck --prefix <pasta>', 'npm run typecheck --prefix /home/jean/projetos/x/web', [], true)
caso('npm --prefix <pasta> run typecheck', 'npm --prefix /home/jean/projetos/x/web run typecheck', [], true)
caso('lint com --prefix só se declarado', 'npm run lint --prefix /home/jean/projetos/x/web', [], false)
caso('lint declarado com --prefix passa', 'npm --prefix /home/jean/projetos/x/web run lint', ['npm run lint'], true)
caso('npm run test --prefix=<pasta>', 'npm run test --prefix=/home/jean/projetos/x/web', [], true)
caso('npm run test:unit --prefix <pasta> com argumento', 'npm run test:unit --prefix web -- --run', [], true)
caso('npm test --prefix <pasta>', 'npm test --prefix ../web', [], true)
caso('script declarado no ambiente, com --prefix depois', 'npm run types:check --prefix /home/jean/projetos/x/web', PERMITIDOS, true)
caso('script declarado no ambiente, com --prefix antes do run', 'npm --prefix web run types:check', PERMITIDOS, true)
caso('script que NÃO é de teste nem foi declarado, com --prefix, segue recusado', 'npm run build --prefix /home/jean/projetos/x/web', PERMITIDOS, false)
caso('npm install com --prefix segue recusado', 'npm install --prefix web', PERMITIDOS, false)
caso('script declarado só por igualdade: argumento a mais depois do --prefix recusa', 'npm run excecoes:contar --prefix web --fix', PERMITIDOS, false)
caso('dois --prefix recusam (script declarado)', 'npm run types:check --prefix a --prefix b', PERMITIDOS, false)
caso('--prefix com variável do shell recusa (script declarado; o envelope não veria a pasta)', 'npm run types:check --prefix $HOME/web', PERMITIDOS, false)
caso('--prefix com cauda de shell recusa', 'npm run typecheck --prefix web && rm -rf x', [], false)
caso('--prefix em outro programa não conta', 'pnpm run typecheck --prefix web', [], false)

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
// Item 4: a linha do brief também reconhece a variante com "$PWD" (com a pasta) e o sufixo do embrulho — e manda o DECLARADO.
linha('item 4: a fase cita o declarado com "$PWD" e --filter: com a pasta, a linha manda o declarado', linhaDoComandoDaMaquina([DOCKER, OUTRO], `roda \`${DOCKER_PWD} --filter=VersaoTest\``, PASTA), `Comando de teste desta máquina (use exatamente este; ${REGRA}): \`${DOCKER}\``)
linha('item 4: a fase cita só o sufixo `php artisan test --testsuite=Contrato`: a linha manda o embrulho declarado', linhaDoComandoDaMaquina([DOCKER, OUTRO], 'roda `php artisan test --testsuite=Contrato`'), `Comando de teste desta máquina (use exatamente este; ${REGRA}): \`${DOCKER}\``)

// PENDENCIAS-V3 1.16 (AQ, P2b da REIN, 29/10): o repositório da Ctrle7Api declara os comandos sob `desenvolvimento`; a atividade é de
// `homologacao` (ficha do projeto, sem comandos) — a lista voltava vazia. O ambiente só manda quando declara o campo.
console.log('\nAQ: comandosDeclarados — o ambiente da atividade sem o campo não esvazia a lista')
const AMBIENTES_DA_API = { desenvolvimento: { comandosDeTeste: [DOCKER], comandosDeVerificacao: ['pint --test'] }, homologacao: { host: 'x' } }
linha('AQ: ambiente "homologacao" sem comandosDeTeste → os de desenvolvimento', comandosDeclarados(AMBIENTES_DA_API, 'homologacao').join(' · '), DOCKER)
linha('AQ: idem para comandosDeVerificacao', comandosDeclarados(AMBIENTES_DA_API, 'homologacao', 'comandosDeVerificacao').join(' · '), 'pint --test')
linha('AQ: ambiente que não existe no arquivo → a união', comandosDeclarados(AMBIENTES_DA_API, 'producao').join(' · '), DOCKER)
linha('AQ: sem ambiente → a união (G.22)', comandosDeclarados({ a: { comandosDeTeste: [DOCKER] }, b: { comandosDeTeste: [OUTRO, DOCKER] } }, undefined).join(' · '), `${DOCKER} · ${OUTRO}`)
linha('AQ: o ambiente que DECLARA o campo manda sozinho', comandosDeclarados({ desenvolvimento: { comandosDeTeste: [DOCKER] }, homologacao: { comandosDeTeste: [OUTRO] } }, 'homologacao').join(' · '), OUTRO)
linha('AQ: ambiente com a lista vazia declarada vale como declarada (vazia)', comandosDeclarados({ desenvolvimento: { comandosDeTeste: [DOCKER] }, homologacao: { comandosDeTeste: [] } }, 'homologacao').join(' · '), '')
linha('AQ: nada declarado em lugar nenhum → vazio', comandosDeclarados({ homologacao: { host: 'x' } }, 'homologacao').join(' · '), '')

// 14/11 (ponto 5 da avaliação da semana, E7): o teste do projeto escrito como no terminal — com a cauda `; echo "EXIT=$?"` ou com
// `cd <repositório do projeto> &&` na frente — continua sendo o teste. O `cd` só vale para pasta do projeto (com `pastasDoProjeto`).
console.log('\nE7: cauda de status e cd para o repositório do projeto')
const PROJETO = { cwd: '/home/jean/projetos/rein', pastasDoProjeto: ['/home/jean/projetos/rein', '/home/jean/projetos/rein/Ctrle'] }
function casoCom(descricao, comando, extras, opcoes, esperado) {
  const veio = ehComandoDeTeste(comando, extras, undefined, opcoes)
  if (veio === esperado) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao} — comando ${JSON.stringify(comando)}, esperava ${esperado}, veio ${veio}`)
  }
}
caso('E7: npm test; echo "EXIT=$?"', 'npm test; echo "EXIT=$?"', [], true)
caso('E7: npm test 2>&1; echo "EXIT=$?"', 'npm test 2>&1; echo "EXIT=$?"', [], true)
caso('E7: npm test; echo EXIT=$?', 'npm test; echo EXIT=$?', [], true)
caso('E7: pytest -k x; echo "saiu com $?"', 'pytest -k x; echo "saiu com $?"', [], true)
caso('E7: declarado (docker) com a cauda de status', `${DOCKER} --filter=X; echo "EXIT=$?"`, [DOCKER], true)
casoCom('E7: cd <subpasta do projeto> && npm test', 'cd Ctrle7Web && npm test', [], PROJETO, true)
casoCom('E7: cd <caminho absoluto do projeto> && php artisan test; echo "EXIT=$?"', 'cd /home/jean/projetos/rein/Ctrle7Api && php artisan test; echo "EXIT=$?"', [], PROJETO, true)
casoCom('E7: cd para o repositório e o declarado com $PWD vale pela pasta do cd', `cd /home/jean/projetos/rein/Ctrle7Api && ${DOCKER_PWD}`, [DOCKER], PROJETO, true)
// o que continua recusado
caso('E7: echo sem $? não é cauda de status', 'npm test; echo pronto', [], false)
caso('E7: cauda de status com substituição', 'npm test; echo "$(touch x) $?"', [], false)
caso('E7: cauda de status e mais um comando', 'npm test; echo "EXIT=$?"; rm -rf x', [], false)
caso('E7: pipe antes da cauda de status', 'npm test | tee x; echo "EXIT=$?"', [], false)
caso('E7: | tail continua recusado (decisão de 22/10)', 'npm test 2>&1 | tail -20', [], false)
caso('E7: cd sem as pastas do projeto não vira teste', 'cd /home/jean/projetos/rein && npm test', [], false)
casoCom('E7: cd para fora do projeto', 'cd /home/jean/outro && npm test', [], PROJETO, false)
casoCom('E7: cd com .. que sai do projeto', 'cd ../.. && npm test', [], PROJETO, false)
casoCom('E7: cd com variável', 'cd "$X" && npm test', [], PROJETO, false)
casoCom('E7: cd e algo que não é teste', 'cd Ctrle7Web && npm run build', [], PROJETO, false)
casoCom('E7: dois cd na frente', 'cd a && cd b && npm test', [], PROJETO, false)
casoCom('E7: cd com ; em vez de &&', 'cd Ctrle7Web; npm test', [], PROJETO, false)

rmSync(DIST_TESTE, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
