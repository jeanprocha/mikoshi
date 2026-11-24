#!/usr/bin/env node
/**
 * TESTE SECO do lote 8 de 17/11, que saiu do acompanhamento ao vivo da atividade "Api e Web por base entram na homolog e publicam em
 * /ctrle7/teste05/6.6.0.1/" (REIN, `rein-2026-11-18-exec-spec-rein-api-e-web-por-base-entram-na-homolog-e-public`), a primeira do dia
 * com merge e publicação de verdade. Os textos são os reais da atividade.
 *
 *   node scripts/testar-lote-1711-lote8.mjs
 *
 *  (1) o retorno do `concluir_atividade` traz o que a plataforma fez no merge e na publicação;
 *  (2) o cartão de merge conta os commits de verdade;
 *  (3) a pasta oculta de `/home/jean` não é caminho de servidor;
 *  (4) a abertura do techlead não manda decidir teste em fase que não tem teste a decidir.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 1400).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1711-lote8-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
const R = await empacotar('src/main/receitaDePublicacao.ts', 'receita.mjs')
const P = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
const fonte = (arquivo) => readFileSync(join(process.cwd(), arquivo), 'utf8')

console.log('\n(1) o retorno do concluir_atividade')
{
  // Os dois blocos reais, como ficaram no histórico da atividade às 22:43.
  const merge = '\n\n**Merge** (ok do Jean: "Aprovado pela tela."):\n- Ctrle7Web: `homolog` ← `5acec05` (fast-forward)\n- Ctrle7Api: `homolog` ← `7c5ecb8` (fast-forward)\nA publicação na homologação a partir da base é feita pela plataforma logo depois do merge (o resultado vem abaixo).'
  const depois = '\n\n**homologacao igual à `homolog`** (Ctrle7Web `5acec05`, Ctrle7Api `7c5ecb8`) — publicado a partir da base mergeada, pelo ok do merge: Plano de publicação em "homologacao": Os 19 passos rodaram, pelo ok do merge.\n\n1. rodou (4,6 s) — build Ctrle7Web: `npm run build`'
  const r = A.blocoDoMergeNoRetorno(merge, depois)
  ok('1.1: o retorno traz o merge de cada repositório e o resultado da publicação (a Arquiteta escreveu "não sei se a publicação rodou")', r.includes('- Ctrle7Api: `homolog` ← `7c5ecb8` (fast-forward)') && r.includes('- Ctrle7Web: `homolog` ← `5acec05` (fast-forward)') && r.includes('Os 19 passos rodaram'), r)
  ok('1.2: e diz para contar isso ao Jean como está, sem "não sei"', r.includes('O que a plataforma fez no merge e depois dele') && r.includes('não diga que não sabe se o merge ou a publicação aconteceram'))
  ok('1.3: a publicação que falhou também vai (é o caso em que mais importa)', A.blocoDoMergeNoRetorno(merge, '\n\n**⚠ homologacao NÃO foi publicado a partir da `homolog`** — o merge já entrou, e o ambiente continua com o build de antes.').includes('NÃO foi publicado a partir da `homolog`'))
  ok('1.3b: a troca feita com conferência vermelha (24/11) também vai, dizendo que o build novo está no ar', A.blocoDoMergeNoRetorno(merge, '\n\n**⚠ homologacao publicado a partir da `homolog`, mas a conferência falhou** — o build novo já está no ar.').includes('o build novo já está no ar'))
  ok('1.4: conclusão sem merge: vai a linha do "Merge: ⚠ NÃO foi feito"; sem bloco nenhum, nada', A.blocoDoMergeNoRetorno('\n\n**Merge:** ⚠ NÃO foi feito. Motivo declarado: x', '').includes('NÃO foi feito') && A.blocoDoMergeNoRetorno('', '') === '')
  ok('1.5: a fiação: o retorno da ferramenta usa os mesmos dois blocos do aviso ao Jean', /texto\(`\$\{r\.mensagem\}\$\{blocoDoMergeNoRetorno\(producaoVerificada\.bloco, blocoDepoisDoMerge\)\}(?:\$\{linhasDaSuiteNoRetorno\(suitesDoFim, horaLocal\)\})?\$\{blocoClones\}/.test(fonte('src/main/arquiteta.ts')))
}

console.log('\n(2) a contagem de commits no cartão de merge')
{
  const cortada = A.contagemDeCommitsNoCartao(19, 10, 'homolog', 'feat/web-por-base')
  ok('2.1: o caso real: 19 commits, 10 na lista (o cartão dizia "10 commit(s)")', cortada.startsWith('19 commit(s), os 10 mais novos abaixo') && cortada.includes('os outros 9') && cortada.includes('`git log origin/homolog..feat/web-por-base`'), cortada)
  ok('2.2: lista inteira: só o total', A.contagemDeCommitsNoCartao(2, 2, 'homolog', 'feat/web-por-base') === '2 commit(s)')
  ok('2.3: a fiação: o cartão usa o total guardado pelo plano de merge', /contagemDeCommitsNoCartao\(m\.totalDeCommits \?\? m\.commits\.length, m\.commits\.length, m\.base, m\.branch\)/.test(fonte('src/main/arquiteta.ts')))
}

console.log('\n(3) a pasta oculta desta VPS não é servidor')
{
  // A instrução real da fase 1, na primeira tentativa do definir_fases (recusada às 22:07:27).
  const real = 'Fase de MEDIÇÃO: não edite, não crie e não commite arquivo nenhum. Na branch da atividade (nasce de origin/feat/web-por-base, ponta 94dcc17), rode, nesta ordem, e relate a última linha de cada um com o código de saída: 1) git rev-parse --short HEAD && git merge-base --is-ancestor origin/homolog HEAD && echo CONTEM_HOMOLOG 2) docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Api:/home/jean/projetos/rein/Ctrle7Api -w /home/jean/projetos/rein/Ctrle7Api ctrle7-php85-test:latest php artisan test'
  ok('3.1: a instrução real, com o comando de teste da ficha, não é mais "mexe no servidor"', R.faseMexeNoServidor(real) === false && !R.MEXE_NO_SERVIDOR.test(real))
  ok('3.2: conta de outro usuário, /var/www e /srv seguem sendo servidor', R.faseMexeNoServidor('copie para /home/atualizador/app/x.php') && R.faseMexeNoServidor('Em `/var/www/html/ctrle7/api/6.6.0.1` rode o comando') && R.faseMexeNoServidor('confira em /srv/app/atual/x'))
  ok('3.3: pasta de /home/jean que não é oculta nem das quatro conhecidas segue acusada (a regra só ganhou as ocultas)', R.faseMexeNoServidor('grave em /home/jean/publico/saida.txt') && !R.faseMexeNoServidor('grave em /home/jean/atividades/x/provas/saida.txt'))
  ok('3.4: o git na pasta publicada segue sem saída', R.faseMexeNoServidor('Nada de servidor. Em `/var/www/html/ctrle7/api/6.6.0` rode `git pull --ff-only origin homolog`.'))
}

console.log('\n(4) a abertura do techlead')
{
  const fase = (numero, extra = {}) => ({ numero, nome: `fase ${numero}`, estado: 'pendente', ...extra })
  // O plano real: duas medições (só comentário) e uma de ambiente.
  const real = P.comecoDoTechlead([fase(1, { so_comentario: true }), fase(2, { so_comentario: true }), fase(3, { tipo: 'ambiente' })])
  ok('4.1: plano só com medição e ambiente: "NÃO chame decidir_teste" (foram 2 recusas às 22:10)', real.includes('Nenhuma fase aberta deste plano tem teste a decidir') && real.includes('NÃO chame `decidir_teste`') && !real.includes('Em CADA fase'), real)
  const misto = P.comecoDoTechlead([fase(1), fase(2, { documentacao: true })])
  ok('4.2: plano misto (o da atividade dos documentos): a de código decide teste, a de documentação vai direto', misto.includes('Em cada fase de código, primeiro `decidir_teste`') && misto.includes('A fase 2 NÃO tem teste a decidir') && misto.includes('vá direto ao `executar_fase`'), misto)
  const varias = P.comecoDoTechlead([fase(1), fase(2, { medicao: true }), fase(3, { tipo: 'ambiente' })])
  ok('4.2: com duas fases sem teste, a frase vai no plural', varias.includes('As fases 2, 3 NÃO têm teste a decidir') && varias.includes('nelas, vá direto'), varias)
  ok('4.3: plano só de código: a frase de sempre', P.comecoDoTechlead([fase(1), fase(2)]) === 'Comece por `estado_da_atividade`. Em CADA fase, primeiro `decidir_teste` e depois `executar_fase` (sem o teste decidido, `executar_fase` é recusada).')
  ok('4.4: fase já ok não conta (a de documentação fechada não muda a frase das que faltam)', P.comecoDoTechlead([fase(1, { documentacao: true, estado: 'ok' }), fase(2)]).includes('Em CADA fase'))
  ok('4.5: a fiação: a abertura lê tipo, documentação, só comentário e medição de cada fase', /documentacao: !!\(v\.documentacao \?\? p\.documentacao\)/.test(fonte('ponte/ponte-arquiteta.mjs')) && /const comecar = comecoDoTechlead\(fases\)/.test(fonte('ponte/ponte-arquiteta.mjs')))
}

rmSync(dir, { recursive: true, force: true })
if (falhas) {
  console.log(`\n${falhas} falha(s) de ${total}`)
  process.exit(1)
}
console.log(`\ntudo certo (${total})`)
process.exit(0)
