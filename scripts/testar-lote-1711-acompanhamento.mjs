#!/usr/bin/env node
/**
 * TESTE SECO do lote de 17/11 que saiu do acompanhamento ao vivo da atividade "Api por base atualizada com a homolog" (REIN):
 *
 *   node scripts/testar-lote-1711-acompanhamento.mjs
 *
 *  (1) o teste da fase que É a suíte inteira ganha o teto da suíte, e o corte no teto sai "não terminou: sem veredito" (não "saiu 1");
 *  (2) o `consolidar` só espera a suíte em segundo plano quando a trava dele vai ler a medida;
 *  (3) o "sem merge" escrito no PEDIDO chega ao fechamento: o cartão de merge não é montado e o motivo vale sem a recusa do cartão;
 *  (4) a base do diff da fase em que o dev commitou: o HEAD de antes; com merge no caminho, só os arquivos mexidos à mão.
 *
 * O fluxo inteiro (dev falso que commita, julgar_fase com o teste cortado) está em scripts/testar-agentes-ferramentas.mjs, seção "17/11 acompanhamento".
 */
import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1711-acompanhamento-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')

// O embrulho real da ficha da Ctrle7Api (encurtado): é o comando que a fase 1 da atividade rodou e que foi cortado aos 300 s.
const EMBRULHO = 'docker run --rm -u 1000:1000 -v /home/jean/projetos/rein/Ctrle7Api:/home/jean/projetos/rein/Ctrle7Api -w /home/jean/projetos/rein/Ctrle7Api ctrle7-php85-test:latest'
const SUITE = `${EMBRULHO} php artisan test`

console.log('\n(1) o teto do teste da fase e o texto do corte')
{
  const cinco = 5 * 60_000
  const vinte = 20 * 60_000
  ok('1.1: o comando que é a suíte declarada do repositório ganha o teto da suíte (20 min)', A.tetoDoTesteDaFase(SUITE, SUITE) === vinte, String(A.tetoDoTesteDaFase(SUITE, SUITE)))
  ok('1.1: espaço a mais ou a menos não muda a comparação', A.tetoDoTesteDaFase(`  ${SUITE.replace(' php ', '   php ')} `, SUITE) === vinte)
  ok('1.2: a suíte com um filtro ou um arquivo é teste pontual: teto das leituras de teste (5 min)', A.tetoDoTesteDaFase(`${SUITE} --filter=BasePorEndereco`, SUITE) === cinco && A.tetoDoTesteDaFase(`${SUITE} tests/Feature/RotasFechadasTest.php`, SUITE) === cinco)
  ok('1.2: sem suíte declarada, ou com outro comando, vale o teto de sempre', A.tetoDoTesteDaFase('node testar.mjs', undefined) === cinco && A.tetoDoTesteDaFase('npm test', SUITE) === cinco && A.tetoDoTesteDaFase('', SUITE) === cinco)
  const bloco = A.blocoDoTesteDaFaseCortado(SUITE, 300290, cinco, '  ✓ it acusa a violação plantada no app real 1.47s')
  ok('1.3: o bloco do teste cortado diz "não terminou em 300 s: sem veredito" e quando foi interrompido', bloco.includes('não terminou em 300 s: sem veredito') && bloco.includes('interrompido aos 300 s') && bloco.includes('**Teste da fase:**'), bloco)
  ok('1.3: ...não chama de falha nem repete o "saiu 1 … forte evidência de falhou" que mandou o techlead atrás do vermelho', !bloco.includes('saiu 1') && !bloco.includes('forte evidência') && bloco.includes('Não é "falhou" nem "passou"'), bloco)
  ok('1.3: ...e diz o que fazer: não repetir o comando por observação, teste_nao_rodou_porque com a outra evidência, ou triagem', bloco.includes('observar_projeto') && bloco.includes('teste_nao_rodou_porque') && bloco.includes('pedir_triagem'), bloco)
  ok('1.3: a leitura de uma fase sem teste cortada sai com o rótulo dela', A.blocoDoTesteDaFaseCortado('cat x', 300000, cinco, '', true).includes('**Conferência da fase:**'))
}

console.log('\n(2) o consolidar só espera a suíte em segundo plano quando a trava depende da medida')
{
  ok('2.1: review "não rodada" com a plataforma medindo em paralelo (a REIN): NÃO espera', A.consolidarEsperaASuite({ estado: 'nao-rodada', texto: 'a plataforma mede', em: '2026-11-17T13:26:05.000Z', emParaleloPelaPlataforma: true }) === false)
  ok('2.2: review "não rodada" sem a plataforma medindo em paralelo: espera (a trava vai ler suitesMedidas)', A.consolidarEsperaASuite({ estado: 'nao-rodada', texto: 'não rodei', em: '2026-11-17T13:26:05.000Z' }) === true)
  ok('2.3: review que rodou a suíte, ou atividade sem review: nada a esperar', A.consolidarEsperaASuite({ estado: 'rodada', texto: '1553 testes', em: '2026-11-17T13:26:05.000Z' }) === false && A.consolidarEsperaASuite(undefined) === false)
}

console.log('\n(3) o "sem merge" escrito no pedido')
{
  // O pedido real da atividade, só com as linhas que falam de merge (e as vizinhas), como o historico.md o guarda.
  const historico = [
    '# Pedido recebido',
    '',
    '> /exec-spec REIN',
    '> # Api por base atualizada com a homolog e com a resposta real do Auth',
    '> ',
    '> ## Escopo',
    '> ### Dentro',
    '> - merge da `homolog` na `feat/api-por-base`, com o conflito de `tests/Feature/RotasFechadasTest.php`',
    '> ### Fora',
    '> - merge na `homolog` e publicação: fase 6 do plano da tarefa',
    '> ',
    '> ## Decisões já tomadas',
    '> - A branch se atualiza por merge da `homolog`, sem rebase: ela já está no Azure e não se reescreve.',
    '> - No fim, o cartão de merge será recusado: a branch espera o Web e o nginx (fase 6) e só precisa ficar atualizada no Azure.',
    '> ',
    '> ## Ambiente',
    '> branch: feat/api-por-base',
    '',
    '## Branch parte de outra branch (09:51)',
    '',
    '- Ctrle7Api: conclua sem merge (isto NÃO é do pedido: está depois da citação)'
  ].join('\n')
  const frase = A.semMergeDitoNoPedido(historico)
  ok('3.1: o pedido real: vale a linha "No fim, o cartão de merge será recusado…", sem o marcador de lista', frase === 'No fim, o cartão de merge será recusado: a branch espera o Web e o nginx (fase 6) e só precisa ficar atualizada no Azure.', String(frase))
  const pedido = (...linhas) => ['# Pedido recebido', '', ...linhas.map((l) => `> ${l}`), '', '## Outra seção'].join('\n')
  ok('3.2: "merge da homolog na branch", "sem rebase" e "merge na homolog: fase 6" NÃO são pedido de sem merge', A.semMergeDitoNoPedido(pedido('- merge da `homolog` na branch, sem rebase', '- merge na `homolog` e publicação: fase 6')) === null)
  ok('3.2: "sem merge" solto ("sem merge commit") não basta no pedido (a regra é mais estreita que a dos comentários)', A.semMergeDitoNoPedido(pedido('Atualize a branch sem merge commit, por rebase.')) === null && A.pedidoDeConcluirSemMerge('Atualize a branch sem merge commit, por rebase.') === true)
  ok('3.3: valem "conclua sem merge", "não faça o merge na homolog", "sem merge na homolog", "vou recusar o cartão de merge", "não haverá merge"', ['Conclua sem merge.', 'Não faça o merge na homolog agora.', 'Fecha sem merge na homolog.', 'Eu vou recusar o cartão de merge.', 'Não haverá merge nesta atividade.'].every((l) => A.semMergeDitoNoPedido(pedido(l)) === l))
  ok('3.4: o que vem depois da citação do pedido não é pedido; histórico sem pedido devolve null', A.semMergeDitoNoPedido('## Decisão\n\n- conclua sem merge') === null && A.semMergeDitoNoPedido('') === null)

  const semNada = { comentariosDoJean: [], perguntasRespondidas: [] }
  const doPedido = A.pedidoDoJeanDeConcluirSemMerge(semNada, frase)
  ok('3.5: sem comentário nem resposta sobre merge, vale a frase do pedido (origem "pedido")', doPedido?.origem === 'pedido' && doPedido.texto === frase, JSON.stringify(doPedido))
  ok('3.5: sem a frase do pedido, tudo como era (nada escrito: null)', A.pedidoDoJeanDeConcluirSemMerge(semNada) === null && A.pedidoDoJeanDeConcluirSemMerge(semNada, null) === null)
  const comentario = (texto, gate, em = '2026-11-17T13:53:05.509Z') => ({ id: 'cj-1', em, cartao: 'Aprovação', texto, ...(gate ? { gate } : {}) })
  ok('3.6: o que ele escreveu DEPOIS sobre merge vale mais que o pedido: "pode fazer o merge agora" desfaz', A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [comentario('Mudei de ideia: pode fazer o merge agora.', 'gate-plano')] }, frase) === null)
  ok('3.6: comentário posterior que não fala de merge não desfaz o pedido', A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [comentario('Use o nome base_nao_encontrada.', 'gate-plano')] }, frase)?.origem === 'pedido')
  ok('3.6: "não faça o merge" num comentário continua valendo, e é dele a origem (mais novo que o pedido)', A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [comentario('Não faça o merge agora.', 'gate-merge')] }, frase)?.origem === 'cj-1')
  ok('3.7: cartão de CONCLUSÃO já comentado por ele: o pedido deixa de valer sozinho (sem isto, recusar a conclusão sem escrever "merge" voltava ao mesmo cartão)', A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [comentario('Não, quero que entre na homolog.', 'gate-conclusao')] }, frase) === null)

  const recusa = A.recusaDoCartaoDeMergeContraOPedido(9, undefined, false, doPedido)
  ok('3.8: concluir_atividade SEM motivo, com o sem-merge do pedido: recusa antes de medir a suíte, cita a frase e manda o sem_producao_motivo', typeof recusa === 'string' && recusa.includes('antes de medir a suíte') && recusa.includes('o cartão de merge será recusado') && recusa.includes('sem_producao_motivo') && recusa.includes('conclusão sem merge'), String(recusa))
  ok('3.8: ...só o PEDIDO conta aqui: o "não faça o merge" de um comentário segue como era (a Arquiteta escolhe)', A.recusaDoCartaoDeMergeContraOPedido(9, undefined, false, { origem: 'cj-1', texto: 'Não faça o merge agora.' }) === null && A.recusaDoCartaoDeMergeContraOPedido(9, undefined, false, null) === null)
  ok('3.8: ...e não vale com o merge já recusado no cartão, sem commit a mergear ou em rodada de teste', A.recusaDoCartaoDeMergeContraOPedido(9, '2026-11-17T13:53:05.672Z', false, doPedido) === null && A.recusaDoCartaoDeMergeContraOPedido(0, undefined, false, doPedido) === null && A.recusaDoCartaoDeMergeContraOPedido(9, undefined, true, doPedido) === null)
  ok('3.9: COM o motivo, a frase do pedido vale como a recusa do cartão (antes: "sem_producao_motivo recusado: … abra o cartão")', A.recusaDoSemMergeSemRecusaDoJean(9, undefined, false, doPedido) === null && typeof A.recusaDoSemMergeSemRecusaDoJean(9, undefined, false, null) === 'string')
}

console.log('\n(4) a base do diff da fase em que o dev commitou')
{
  const git = (pasta, ...args) => execFileSync('git', args, { cwd: pasta, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const repo = mkdtempSync(join(dir, 'repo-'))
  const escrever = (nome, texto) => writeFileSync(join(repo, nome), texto, 'utf8')
  git(repo, 'init', '-q', '-b', 'base')
  git(repo, 'config', 'user.email', 'lab@teste.local')
  git(repo, 'config', 'user.name', 'Lab')
  escrever('conflito.txt', 'a\nb\nc\n')
  escrever('limpo.txt', '1\n2\n3\n4\n5\n6\n7\n8\n')
  escrever('so-base.txt', 'x\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'inicial')
  git(repo, 'checkout', '-q', '-b', 'feat')
  escrever('conflito.txt', 'a\nB-feat\nc\n')
  escrever('limpo.txt', '1-feat\n2\n3\n4\n5\n6\n7\n8\n')
  git(repo, 'commit', '-q', '-a', '-m', 'feat muda')
  const h0 = git(repo, 'rev-parse', 'HEAD')

  ok('4.1: HEAD parado (o dev não commitou): null, vale o git diff HEAD de sempre', A.baseDoDiffDaFaseComCommit(repo, h0) === null)

  // Um commit comum (a fase 3 da atividade: a correção do review, commitada pelo dev).
  escrever('comum.txt', 'z\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'test: commit comum do dev')
  const comum = A.baseDoDiffDaFaseComCommit(repo, h0)
  ok('4.2: commit comum: a base é o HEAD de antes, sem lista de caminhos e sem merge', comum?.ref === h0 && comum.comMerge === false && comum.caminhos === undefined && comum.commits.length === 1 && comum.commits[0].includes('commit comum do dev'), JSON.stringify(comum))
  const aviso = A.avisoDoDiffComCommit(comum)
  ok('4.2: o aviso do pacote diz que o dev commitou, cita o commit e a base, e não fala de merge', aviso.includes('O dev COMMITOU nesta fase') && aviso.includes('1 commit(s)') && aviso.includes('commit comum do dev') && aviso.includes(h0.slice(0, 9)) && !aviso.includes('MERGE'), aviso)
  const h1 = git(repo, 'rev-parse', 'HEAD')

  // O merge (a fase 1 da atividade): a base muda os dois arquivos e traz dois que a branch não tinha; um conflito é resolvido à mão.
  git(repo, 'checkout', '-q', 'base')
  escrever('conflito.txt', 'a\nB-base\nc\n')
  escrever('limpo.txt', '1\n2\n3\n4\n5\n6\n7\n8-base\n')
  escrever('novo-da-base.txt', 'y\n')
  escrever('so-base.txt', 'x2\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'base muda')
  git(repo, 'checkout', '-q', 'feat')
  try {
    git(repo, 'merge', '--no-ff', 'base', '-m', 'merge')
  } catch {
    // o conflito é o esperado
  }
  escrever('conflito.txt', 'a\nB-resolvido\nc\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', "Merge branch 'base' into feat")
  escrever('depois.txt', 'w\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'test: depois do merge')
  escrever('limpo.txt', '1-feat\n2\n3\n4\n5\n6\n7\n8-base\nsem commit\n')
  escrever('novo-sem-commit.txt', 'n\n')
  const comMerge = A.baseDoDiffDaFaseComCommit(repo, h1)
  const caminhos = [...(comMerge?.caminhos ?? [])].sort()
  ok('4.3: com merge no caminho: a base é o HEAD de antes e a marca de merge vem', comMerge?.ref === h1 && comMerge.comMerge === true && comMerge.commits.length === 2, JSON.stringify(comMerge))
  ok('4.3: ...os caminhos são SÓ os mexidos à mão: o conflito resolvido, o commit comum, o que ficou sem commit e o arquivo novo', caminhos.join() === ['conflito.txt', 'depois.txt', 'limpo.txt', 'novo-sem-commit.txt'].sort().join(), caminhos.join())
  ok('4.3: ...o que o merge só trouxe da outra branch (novo-da-base.txt, so-base.txt) fica de fora', !caminhos.includes('novo-da-base.txt') && !caminhos.includes('so-base.txt'), caminhos.join())
  ok('4.3: ...e o aviso do pacote explica o recorte do merge', A.avisoDoDiffComCommit(comMerge).includes('Há MERGE no caminho') && A.avisoDoDiffComCommit(comMerge).includes('2 commit(s)'))

  // HEAD que não descende do de antes (a pasta foi para outra branch, ou a história foi reescrita): não presume nada.
  git(repo, 'checkout', '-q', '-f', 'base')
  ok('4.4: HEAD que não descende do de antes (outra branch, história reescrita): null', A.baseDoDiffDaFaseComCommit(repo, h1) === null)
  const semGit = mkdtempSync(join(tmpdir(), 'mikoshi-lote-1711-sem-git-'))
  ok('4.4: pasta sem git (a raiz de um projeto com vários repositórios): null', A.baseDoDiffDaFaseComCommit(semGit, h1) === null)
  rmSync(semGit, { recursive: true, force: true })
}

if (falhas) {
  console.log(`\n${falhas} falha(s) de ${total}`)
  process.exit(1)
}
console.log(`\ntudo certo (${total})`)
process.exit(0)
