#!/usr/bin/env node
/**
 * TESTE SECO de `src/main/dockerImagens.ts` — puro, sem docker: texto entrando, imagens saindo.
 *
 * O caso real (2026-10-24): o merge da Ctrle7Api falhou no hook de pre-push (CaptainHook), que roda dentro de
 * `ctrle7-php85-test-git:latest`; a limpeza diária do docker tinha apagado a tag. A plataforma agora confere, antes do
 * merge, as imagens do comando de teste do `ambientes.json` e as da configuração de hooks.
 *
 * Prova, em ordem:
 *  1. `imagensDockerDoTexto`: o comando da Ctrle7Api, flags com valor separado/colado/`=`, flags booleanas juntas, várias
 *     imagens, `captainhook.json` (JSON com `\"` escapado), script com continuação de linha, e o que NÃO tem imagem.
 *  2. `imagensFaltando`: a checagem é injetável (aqui, uma lista; na plataforma, `docker image inspect`).
 *  3. `dockerfilesParaImagem`: o Dockerfile certo entre os `Dockerfile.*` da ponte.
 *
 * Rode com `npm run test:imagens-docker`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'imagens-docker-'))
const outfile = join(dir, 'docker-imagens.mjs')
buildSync({ entryPoints: ['src/main/dockerImagens.ts'], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error' })
const { imagensDockerDoTexto, imagensFaltando, dockerfilesParaImagem } = await import(pathToFileURL(outfile).href)

let falhas = 0
function caso(descricao, veio, esperado) {
  const a = JSON.stringify(veio)
  const b = JSON.stringify(esperado)
  if (a === b) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}\n      esperava ${b}\n      veio     ${a}`)
  }
}

console.log('imagensDockerDoTexto: o comando de teste da Ctrle7Api')
const P = '/home/jean/projetos/rein/Ctrle7Api'
caso(
  'docker run da Ctrle7Api (-u, -e, -v, -w) → a imagem de teste',
  imagensDockerDoTexto(`docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v ${P}:${P} -w ${P} ctrle7-php85-test:latest php artisan test`),
  ['ctrle7-php85-test:latest']
)
caso(
  'a receita genérica do CLAUDE.md ("$PWD":/app) também acha a imagem',
  imagensDockerDoTexto('docker run --rm -e HOME=/tmp -v "$PWD":/app -w /app ctrle7-php85-test:latest php artisan test'),
  ['ctrle7-php85-test:latest']
)

console.log('\nimagensDockerDoTexto: formas das flags')
caso('flags com = e valor colado', imagensDockerDoTexto('docker run --user=1000 -u1000 -eA=b --name=x img:1 cmd'), ['img:1'])
caso('booleanas juntas (-it) e --rm', imagensDockerDoTexto('docker run -it --rm img cmd'), ['img'])
caso('-itv: a letra com valor no meio do bloco leva o próximo token', imagensDockerDoTexto('docker run -itv /a:/b minha/img:2 cmd'), ['minha/img:2'])
caso('valor entre aspas com espaço não vira imagem', imagensDockerDoTexto('docker run -e "A=um valor" img cmd'), ['img'])
caso('imagem de registro com porta e digest', imagensDockerDoTexto('docker run --rm registro.local:5000/time/app@sha256:0123456789abcdef0123456789abcdef cmd'), ['registro.local:5000/time/app@sha256:0123456789abcdef0123456789abcdef'])
caso('docker container run, e sudo na frente', imagensDockerDoTexto('sudo docker container run --rm img cmd'), ['img'])
caso('-- separa as flags da imagem', imagensDockerDoTexto('docker run --rm -- img cmd'), ['img'])
caso('o comando depois do && não entra nos argumentos da imagem', imagensDockerDoTexto('docker run --rm img php -v && docker run outra:1 ls'), ['img', 'outra:1'])

console.log('\nimagensDockerDoTexto: várias imagens e repetidas')
caso(
  'várias linhas, cada uma com a sua imagem; a repetida entra uma vez',
  imagensDockerDoTexto('docker run --rm a:1 x\ndocker run --rm b:2 y\ndocker run --rm a:1 z\n'),
  ['a:1', 'b:2']
)

console.log('\nimagensDockerDoTexto: configuração de hooks')
const CAPTAINHOOK = JSON.stringify({
  'pre-push': { enabled: true, actions: [{ action: 'docker run --rm -u 1000:1000 -e HOME=/tmp -v "$PWD":/app -w /app ctrle7-php85-test-git:latest vendor/bin/phpunit' }, { action: 'vendor/bin/phpcs' }] }
}, null, 2)
caso('captainhook.json (a string JSON tem \\" escapado)', imagensDockerDoTexto(CAPTAINHOOK), ['ctrle7-php85-test-git:latest'])
caso(
  'script de hook com continuação de linha',
  imagensDockerDoTexto('#!/bin/sh\ndocker run --rm \\\n  -v "$PWD":/app \\\n  -w /app \\\n  ctrle7-php85-test-git:latest \\\n  vendor/bin/phpunit\n'),
  ['ctrle7-php85-test-git:latest']
)

console.log('\nimagensDockerDoTexto: o que não tem imagem')
caso('texto sem docker', imagensDockerDoTexto('npm test && npm run lint'), [])
caso('vazio', imagensDockerDoTexto(''), [])
caso('docker ps / docker build não são run', imagensDockerDoTexto('docker ps -a\ndocker build -t x .'), [])
caso('imagem em variável de shell fica de fora, sem chute', imagensDockerDoTexto('docker run --rm $IMAGEM php -v\ndocker run --rm ${TESTE_IMG} php -v'), [])
caso('docker-compose run não é docker run', imagensDockerDoTexto('docker-compose run --rm app php -v'), [])
caso('docker run sem nada depois', imagensDockerDoTexto('docker run'), [])

console.log('\nimagensFaltando: a checagem é injetável')
const existentes = new Set(['a:1'])
caso('devolve só as que o docker não conhece', imagensFaltando(['a:1', 'b:2', 'c:3'], (i) => existentes.has(i)), ['b:2', 'c:3'])
caso('todas existem: nada falta', imagensFaltando(['a:1'], (i) => existentes.has(i)), [])
caso('lista vazia: nada falta', imagensFaltando([], () => false), [])

console.log('\ndockerfilesParaImagem: o Dockerfile que reconstrói')
const ARQ = ['Dockerfile.php85-test', 'Dockerfile.php85-test-git', 'ponte-trabalho.mjs', 'Dockerfile']
caso('ctrle7-php85-test-git → o -git, não o -test', dockerfilesParaImagem('ctrle7-php85-test-git:latest', ARQ), ['Dockerfile.php85-test-git'])
caso('ctrle7-php85-test → o -test', dockerfilesParaImagem('ctrle7-php85-test:latest', ARQ), ['Dockerfile.php85-test'])
caso('sem casamento: todos os Dockerfile.* (a Arquiteta escolhe)', dockerfilesParaImagem('outra/coisa:1', ARQ), ['Dockerfile.php85-test', 'Dockerfile.php85-test-git'])
caso('nenhum Dockerfile.*: lista vazia', dockerfilesParaImagem('x:1', ['ponte-trabalho.mjs']), [])

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
