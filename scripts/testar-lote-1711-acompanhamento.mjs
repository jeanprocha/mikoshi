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
 * Lote 2 (mesmo dia, à tarde), os achados que tinham ficado abertos:
 *  (5) o modo cru aceita `git merge-base`, `rev-list`, `ls-tree`, `describe`, `count-objects` e `check-ignore`;
 *  (6) a recusa "mexe no servidor" orienta o caso do `git fetch`/`git pull` no clone;
 *  (9) o glob do envelope não lança com o texto de um heredoc;
 *  (4, segunda seção) o texto que vai ao dev não manda `git stash`, `reset --hard`, `clean`, `checkout --` nem `restore`;
 *  (10) a condução de cada papel é conciliada com o custo real da chamada.
 * O teto de observações do techlead por fase fechada está em scripts/testar-agentes-pernas.mjs ("teto por fase").
 *
 * O fluxo inteiro (dev falso que commita, julgar_fase com o teste cortado) está em scripts/testar-agentes-ferramentas.mjs, seção "17/11 acompanhamento".
 */
import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  // O pedido da atividade seguinte ("Web e nginx por base"), no plural: a regra de antes só pegava "o cartão de merge será recusado".
  const noPlural = 'No fim, os cartões de merge serão recusados: tudo entra na `homolog` junto, na fase 6.'
  ok('3.3b: o plural vale: "os cartões de merge serão recusados", "os merges vão ser recusados", "vamos recusar os cartões de merge"', [noPlural, 'Os merges vão ser recusados no fim.', 'Vamos recusar os cartões de merge.'].every((l) => A.semMergeDitoNoPedido(pedido(`- ${l}`)) === l), [noPlural, 'Os merges vão ser recusados no fim.', 'Vamos recusar os cartões de merge.'].map((l) => `${l} → ${A.semMergeDitoNoPedido(pedido(`- ${l}`))}`).join('\n'))
  ok('3.4: o que vem depois da citação do pedido não é pedido; histórico sem pedido devolve null', A.semMergeDitoNoPedido('## Decisão\n\n- conclua sem merge') === null && A.semMergeDitoNoPedido('') === null)

  const semNada = { comentariosDoJean: [], perguntasRespondidas: [] }
  const doPedido = A.pedidoDoJeanDeConcluirSemMerge(semNada, frase)
  ok('3.5: sem comentário nem resposta sobre merge, vale a frase do pedido (origem "pedido")', doPedido?.origem === 'pedido' && doPedido.texto === frase, JSON.stringify(doPedido))
  ok('3.5: sem a frase do pedido, tudo como era (nada escrito: null)', A.pedidoDoJeanDeConcluirSemMerge(semNada) === null && A.pedidoDoJeanDeConcluirSemMerge(semNada, null) === null)
  const comentario = (texto, gate, em = '2026-11-17T13:53:05.509Z') => ({ id: 'cj-1', em, cartao: 'Aprovação', texto, ...(gate ? { gate } : {}) })
  ok('3.6: o que ele escreveu DEPOIS sobre merge vale mais que o pedido: "pode fazer o merge agora" desfaz', A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [comentario('Mudei de ideia: pode fazer o merge agora.', 'gate-plano')] }, frase) === null)
  ok('3.6: comentário posterior que não fala de merge não desfaz o pedido', A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [comentario('Use o nome base_nao_encontrada.', 'gate-plano')] }, frase)?.origem === 'pedido')
  ok('3.6: "não faça o merge" num comentário continua valendo, e é dele a origem (mais novo que o pedido)', A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [comentario('Não faça o merge agora.', 'gate-merge')] }, frase)?.origem === 'cj-1')
  // 17/11 (noite): antes o pedido deixava de valer aqui, e uma NOTA no cartão de conclusão abria o cartão de merge. Agora ele continua
  // autorizando o sem merge e só deixa de OBRIGAR: sem o motivo, a Arquiteta abre o cartão de merge (é assim que o laço se desfaz).
  const comentada = A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [comentario('Não, quero que entre na homolog.', 'gate-conclusao')] }, frase)
  ok('3.7: cartão de CONCLUSÃO já comentado por ele: o pedido continua valendo, marcado `depoisDeComentarAConclusao`', comentada?.origem === 'pedido' && comentada.depoisDeComentarAConclusao === true, JSON.stringify(comentada))
  ok('3.7: ...com o motivo, a conclusão sem merge é aceita; sem o motivo, o cartão de merge abre (não há recusa)', A.recusaDoSemMergeSemRecusaDoJean(9, undefined, false, comentada) === null && A.recusaDoCartaoDeMergeContraOPedido(9, undefined, false, comentada) === null)
  ok('3.7: ...sem comentário na conclusão a marca não aparece', A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [comentario('Use o nome base_nao_encontrada.', 'gate-plano')] }, frase)?.depoisDeComentarAConclusao === undefined)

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

// =====================================================================================================================
// Lote 2 (17/11, à tarde): os achados que tinham ficado abertos.
// =====================================================================================================================

console.log('\n(5) o modo cru aceita as leituras do git que o classificador de risco já dava como leitura')
{
  const C = await empacotar('src/main/agentes/observar-cru.ts', 'observar-cru.mjs')
  const cwd = process.cwd()
  const cru = (comando) => C.motivoDeRecusaDoCru(comando, cwd, [cwd])
  ok('5.1: `git merge-base HEAD origin/homolog` (recusado duas vezes na atividade) passa', cru('git merge-base HEAD origin/homolog') === null, String(cru('git merge-base HEAD origin/homolog')))
  ok('5.1: `git merge-base --is-ancestor 0dfcec4 HEAD` passa', cru('git merge-base --is-ancestor 0dfcec4 HEAD') === null, String(cru('git merge-base --is-ancestor 0dfcec4 HEAD')))
  ok('5.2: rev-list, ls-tree, describe, count-objects e check-ignore passam', ['git rev-list --count 5414e5b --not HEAD', 'git ls-tree -r --name-only HEAD', 'git describe --always', 'git count-objects -v', 'git check-ignore -v vendor'].every((c) => cru(c) === null), ['git rev-list --count 5414e5b --not HEAD', 'git ls-tree -r --name-only HEAD', 'git describe --always', 'git count-objects -v', 'git check-ignore -v vendor'].map((c) => `${c}: ${cru(c)}`).join('\n'))
  // 20/11: o `cat-file` saiu desta lista (só imprime o objeto; `git cat-file blob <sha> | md5sum` foi recusado de verdade) — o teste fixava o comportamento errado.
  // O `merge-tree` segue fora (grava objetos), e as formas do `cat-file` que leem comando da entrada ou rodam programa do repositório também.
  ok('5.3: merge-tree (grava objetos) segue fora do cru, e cat-file entra só nas formas que imprimem', /não é leitura pura/.test(cru('git merge-tree --write-tree HEAD origin/homolog') ?? '') && cru('git cat-file -p HEAD') === null && cru('git cat-file -t HEAD') === null && cru('git cat-file --batch-command') !== null && cru('git cat-file --textconv HEAD:a') !== null, `${cru('git merge-tree --write-tree HEAD origin/homolog')} | ${cru('git cat-file -p HEAD')} | ${cru('git cat-file --batch-command')}`)
  ok('5.3: o que escreve continua barrado (commit, checkout, stash, --output)', ['git commit -m x', 'git checkout -- a.txt', 'git stash', 'git rev-list --output=x HEAD'].every((c) => cru(c) !== null))
}

console.log('\n(6) a recusa "mexe no servidor" orienta o caso do git fetch no clone')
{
  const R = await empacotar('src/main/receitaDePublicacao.ts', 'receita.mjs')
  // A instrução real da fase 1, como a Arquiteta a escreveu na primeira tentativa do definir_fases.
  const doClone = 'Na branch feat/api-por-base, rode `git fetch origin homolog` e `git merge --no-ff origin/homolog` (NUNCA rebase, reset, amend nem push --force).'
  ok('6.1: a instrução real casa a regra (pelo nome da branch) e a recusa passa a dizer o caso do clone', R.MEXE_NO_SERVIDOR.test(doClone) && R.recusaDeFaseQueMexeNoServidor('fase 1', 'Merge da homolog', doClone).includes('no CLONE da atividade') && R.recusaDeFaseQueMexeNoServidor('fase 1', 'Merge da homolog', doClone).includes('origin/<base>'), R.recusaDeFaseQueMexeNoServidor('fase 1', 'Merge da homolog', doClone))
  ok('6.2: caminho de servidor ou a palavra "servidor": a dica do clone não aparece', R.dicaDoFetchNoClone('Em `/var/www/html/ctrle7/api/6.6.0` rode `git pull --ff-only origin homolog`.') === '' && R.dicaDoFetchNoClone('rode `git pull origin homolog` no servidor de homologação') === '' && R.dicaDoFetchNoClone('`git reset --hard origin/homolog` na pasta publicada') === '')
  ok('6.3: sem a instrução (quem chama do jeito antigo), a recusa é a de sempre', R.recusaDeFaseQueMexeNoServidor('fase 1', 'x') === R.recusaDeFaseQueMexeNoServidor('fase 1', 'x', undefined) && !R.recusaDeFaseQueMexeNoServidor('fase 1', 'x').includes('CLONE') && R.dicaDoFetchNoClone('criar o arquivo feature1.txt') === '')
}

console.log('\n(9) o glob do envelope não lança com texto de heredoc')
{
  const E = await empacotar('src/main/envelope.ts', 'envelope.mjs')
  // O trecho real: o link de markdown dentro do `python3 - <<\'E\'` do agente de documentação ("Range out of order in character class").
  const link = '[../integracoes/ctrle-legado-api.md](../integracoes/ctrle-legado-api.md).'
  let lancou = null
  let re = null
  try {
    re = E.globParaRegex(link)
  } catch (err) {
    lancou = err
  }
  ok('9.1: o link de markdown que derrubou o pedido de permissão não lança mais', lancou === null && re instanceof RegExp, String(lancou))
  ok('9.1: ...e vale como texto literal (casa com ele mesmo, não com outra coisa)', !!re && re.test(link) && !re.test('integracoes/ctrle-legado-api.md'))
  ok('9.2: glob de verdade segue igual: classe, estrela, chaves e a pasta que alcança o que há dentro', E.globParaRegex('src/[ab].ts').test('src/a.ts') && !E.globParaRegex('src/[ab].ts').test('src/c.ts') && E.globParaRegex('docs/*.md').test('docs/x.md') && !E.globParaRegex('docs/*.md').test('docs/a/x.md') && E.globParaRegex('docs/**').test('docs/a/b.md') && E.globParaRegex('{a,b}.txt').test('b.txt') && E.globParaRegex('docs').test('docs/a.md'))
}

console.log('\n(4) o texto que vai ao dev não manda mexer na árvore de trabalho')
{
  // A resposta real do techlead na fase 2.
  const real = 'Se a causa é sua mudança, corrija; se vinha da homolog (a suíte inteira passou antes desta fase), prove com o teste na base: `git stash -u`, rode o arquivo, `git stash pop`.'
  ok('4.1: a resposta real do techlead (`git stash -u` … `git stash pop`) é pega, com o comando', A.comandoQueMexeNaArvoreDoDev(real) === 'git stash -u', String(A.comandoQueMexeNaArvoreDoDev(real)))
  ok('4.1: a recusa cita o comando, diz por quê e dá o caminho (worktree temporária ou a suíte já medida)', A.recusaDeComandoQueMexeNaArvoreDoDev('git stash -u').includes('`git stash -u`') && A.recusaDeComandoQueMexeNaArvoreDoDev('git stash -u').includes('worktree') && A.recusaDeComandoQueMexeNaArvoreDoDev('git stash -u').includes('suíte que a plataforma mediu'))
  ok('4.2: também `git reset --hard`, `git clean -fd`, `git checkout -- arquivo`, `git checkout .` e `git restore`', ['desfaça com `git reset --hard HEAD`', 'limpe com git clean -fd', 'volte o arquivo: git checkout -- app/X.php', 'rode `git checkout .` e refaça', 'use git restore app/X.php'].every((t) => A.comandoQueMexeNaArvoreDoDev(t) !== null))
  ok('4.3: a menção dentro de uma PROIBIÇÃO não conta ("não use git stash", "NUNCA git reset --hard", "sem git stash")', ['Não use git stash: outra sessão está no repositório.', 'NUNCA `git reset --hard` nem rebase.', 'Prove numa worktree, sem git stash.'].every((t) => A.comandoQueMexeNaArvoreDoDev(t) === null), ['Não use git stash: outra sessão está no repositório.', 'NUNCA `git reset --hard` nem rebase.', 'Prove numa worktree, sem git stash.'].map((t) => `${t} → ${A.comandoQueMexeNaArvoreDoDev(t)}`).join('\n'))
  ok('4.4: o que só lê ou não mexe na árvore passa: stash list/show, checkout de branch, merge, worktree, texto comum', ['veja `git stash list`', 'git stash show -p', 'git checkout -b feat/x', 'git merge --no-ff origin/homolog (NUNCA rebase, reset nem amend)', 'git worktree add --detach provas/base HEAD', 'Rode o teste e traga o caso vermelho.', ''].every((t) => A.comandoQueMexeNaArvoreDoDev(t) === null), ['veja `git stash list`', 'git stash show -p', 'git checkout -b feat/x', 'git merge --no-ff origin/homolog (NUNCA rebase, reset nem amend)', 'git worktree add --detach provas/base HEAD'].map((t) => `${t} → ${A.comandoQueMexeNaArvoreDoDev(t)}`).join('\n'))
}

console.log('\n(10) a condução de cada papel é conciliada com o custo real da chamada')
{
  const CUSTO = await import(pathToFileURL(join(process.cwd(), 'ponte', 'custo-da-sessao.mjs')).href)
  const perto = (a, b) => Math.abs(a - b) < 1e-6
  ok('10.1: o caso real do revisor: estimado 0,466, real 0,8206: o ajuste é 0,3546', perto(CUSTO.ajusteDaConducao(0.466, 0.8206), 0.3546), String(CUSTO.ajusteDaConducao(0.466, 0.8206)))
  ok('10.2: só para cima: estimativa acima do real (o dev em Haiku: 0,128 contra 0,086) não baixa a conta', CUSTO.ajusteDaConducao(0.128, 0.086) === 0 && CUSTO.ajusteDaConducao(0.5, 0.5) === 0 && CUSTO.ajusteDaConducao(0.5, 0.5003) === 0)
  ok('10.3: sem custo real (chamada interrompida, total ausente ou zero) ou com número inválido: nada a ajustar', CUSTO.ajusteDaConducao(0.3, 0) === 0 && CUSTO.ajusteDaConducao(0.3, undefined) === 0 && CUSTO.ajusteDaConducao(NaN, 1) === 0 && CUSTO.ajusteDaConducao(0.3, -1) === 0)
  ok('10.4: sem estimativa nenhuma (uso não veio), o real inteiro entra', perto(CUSTO.ajusteDaConducao(0, 0.42), 0.42))
  // 17/11 (tarde), visto na atividade "Web e nginx por base": a perna do plano terminou pela troca de papel (a ponte interrompe a query, e o
  // resultado sai `error_during_execution`) e o total dela, 1,734043, não era lembrado; o fechamento retomou a mesma sessão, o total foi a
  // 2,516221 e a conta marcou 2,52 em vez de 0,78. Com a conciliação acima, o papel da Arquiteta ganhou US$ 1,73 a mais do que gastou.
  const medidor = CUSTO.criarMedidorDeCusto({ acumulado: true })
  const plano = medidor.custoDaChamada('s-arq', 1.734043, 'error_during_execution', { interrompidaDeProposito: true })
  const fechamento = medidor.custoDaChamada('s-arq', 2.516221, 'success')
  ok('10.6: a perna interrompida de propósito tem o total lembrado: o fechamento que retoma a sessão custa 0,782178, não 2,516221', perto(plano.custo, 1.734043) && perto(fechamento.custo, 0.782178) && perto(medidor.ultimoTotal('s-arq'), 2.516221), JSON.stringify({ plano, fechamento }))
  const comFalha = CUSTO.criarMedidorDeCusto({ acumulado: true })
  comFalha.custoDaChamada('s', 1, 'success')
  comFalha.custoDaChamada('s', 5, 'error_during_execution')
  ok('10.6: a falha de verdade (sem a marca) continua sem atualizar o último total, como antes', perto(comFalha.ultimoTotal('s'), 1))
  const zerada = CUSTO.criarMedidorDeCusto({ acumulado: true })
  zerada.custoDaChamada('s', 0.5, 'success')
  zerada.custoDaChamada('s', 0, 'error_during_execution', { interrompidaDeProposito: true })
  ok('10.6: interrupção de propósito com total 0 não derruba a memória', perto(zerada.ultimoTotal('s'), 0.5))
  // A fiação na ponte: lida do fonte, porque a ponte não se exercita sem o SDK.
  const ponte = readFileSync(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs'), 'utf8')
  ok('10.5: a ponte soma a estimativa da chamada, concilia no `result` e emite custo-conciliado', ponte.includes('estimadoDaChamadaUsd += custoEstimadoUsd') && ponte.includes('ajusteDaConducao(estimadoDaChamadaUsd, daChamada.custo)') && ponte.includes("event: 'custo-conciliado'"))
  // 17/11 (noite), atividade das decisões da 22460: a marca só tinha a troca de MODELO (`trocouNestaPerna`); a troca de PAPEL, que é a de toda
  // atividade, usa `trocaDePapel`. A Arquiteta do plano fechou em 1,253879 pela troca de papel, a perna retomada foi a 2,101362 e a conta
  // marcou 2,10 em vez de 0,847483; o techlead, 0,58 em vez de 0,164027.
  const marca = /custoDaChamada\([^\n]*\{ interrompidaDeProposito: ([^}]+) \}\)/.exec(ponte)?.[1] ?? ''
  ok('10.6: a ponte diz ao medidor quando foi ela que interrompeu a perna: troca de papel, troca de modelo, sessão nova e fim da rodada de teste', ['trocaDePapel', 'trocouNestaPerna', 'abrindoSessaoNova', 'encerrandoRodada'].every((v) => new RegExp(`\\b${v}\\b`).test(marca)), marca)
  // A marca da troca de papel é posta ANTES do `result` da perna (no `tool_result` da entrega, com o `interrupt()`), e é a mesma variável do laço.
  ok('10.6: a troca de papel é marcada no ponto em que a ponte interrompe a query, antes do resultado da perna', /trocaDePapel = alvo\s+await queryAtual\.interrupt\(\)/.test(ponte) && ponte.indexOf('let trocaDePapel = null') < ponte.indexOf('let trocouNestaPerna = false'))
  const real = CUSTO.criarMedidorDeCusto({ acumulado: true })
  const pernaDoPlano = real.custoDaChamada('s-arq-22460', 1.253879, 'error_during_execution', { interrompidaDeProposito: true })
  const pernaRetomada = real.custoDaChamada('s-arq-22460', 2.101362, 'success')
  ok('10.6: com a marca, a perna retomada da Arquiteta das decisões da 22460 custa 0,847483, não 2,101362', perto(pernaDoPlano.custo, 1.253879) && perto(pernaRetomada.custo, 0.847483), JSON.stringify({ pernaDoPlano, pernaRetomada }))
  ok('10.5: o ajuste da perna que FECHA a atividade não vaza para a atividade seguinte da mesma conversa', /if \(contaFechadaNaChamada\) \{[\s\S]{0,1400}conducaoJaAtribuidaUsd \+= doFimUsd/.test(ponte) && /conducaoJaAtribuidaUsd = conducaoEstimadaUsd\s+contaFechadaNaChamada = true/.test(ponte))
}

if (falhas) {
  console.log(`\n${falhas} falha(s) de ${total}`)
  process.exit(1)
}
console.log(`\ntudo certo (${total})`)
process.exit(0)
