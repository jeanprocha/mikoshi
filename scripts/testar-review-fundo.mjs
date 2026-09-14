#!/usr/bin/env node
/**
 * TESTE SECO do REVISOR DE FASE EM SEGUNDO PLANO (G.25 §7, R4c —
 * docs/G25-LENTIDAO-DA-ARQUITETA.md §7/§8) — `criarRevisorDeFundo` e as
 * funções puras que o cercam, em `src/main/arquiteta.ts`.
 *
 * Sem rede, sem modelo de verdade: `criarRevisorDeFundo(opts, atividades,
 * rodar)` recebe `rodar` injetável — mesmo truque de `queryFn` em
 * `ponte/historiador.mjs`/`scripts/testar-historiador.mjs`, aqui aplicado a
 * `rodarExecutor` (a função que abre a sessão do revisor de verdade). O alvo
 * é o BUNDLE (`ponte/arquiteta.bundle.mjs`), não o `.ts` — mesmo molde de
 * `scripts/testar-custo.mjs`: é o bundle que a VPS carrega, e é ele quem
 * reexporta as funções que este teste usa. `AtividadeService` vem de um
 * bundle À PARTE de `src/main/atividades.ts` (esbuild, na hora), mesmo
 * molde de `scripts/testar-review-md.mjs`/`scripts/testar-boletim.mjs` —
 * `arquiteta.bundle.mjs` NÃO reexporta a classe, só o que a arquiteta usa
 * dela por fora.
 *
 * `git diff` é GIT DE VERDADE contra um repositório temporário (`git init`
 * + commits/edições reais) — dublar `git` aqui testaria outra coisa: o
 * contrato inteiro do §7 é "o snapshot é o `git diff` real".
 *
 * O que prova, em ordem:
 *  (1) `extrairAchados`: linhas "- " viram achados (com arquivo:linha e
 *      gravidade pelo marcador `[bloqueia]/[corrige]/[nit]`, G.27 §3 — sem
 *      marcador, o padrão conservador é "corrige", e "crítico"/"alta" no
 *      texto (compatibilidade com o heurístico antigo) vira "bloqueia");
 *      sem nenhuma linha nesse formato, o veredito inteiro vira UM achado;
 *      "sem achados" não vira achado nenhum.
 *  (2) `arquivosTocadosEntreSnapshots`: pura, compara dois `git diff` por
 *      BLOCO (não só nome) — arquivo com a mesma hunk não conta, arquivo com
 *      hunk nova conta, arquivo novo conta.
 *  (3) `criarRevisorDeFundo().aoFaseOk`: fase com mudança real dispara UMA
 *      sessão de revisor SEMPRE em `claude-sonnet-5` (nunca Opus), grava
 *      `fases/fase-<N>.diff` e `fases/review-<N>.md`, acrescenta achados a
 *      `fases/achados.jsonl`, emite `review-fundo` iniciado→concluído.
 *  (4) Fase SEM mudança de código desde o snapshot anterior (diff idêntico)
 *      NÃO dispara sessão nenhuma — sem custo à toa.
 *  (5) Veredito "sem achados": grava o review, mas não acrescenta nada a
 *      achados.jsonl.
 *  (6) Fila SERIAL: duas fases chamadas sem esperar uma pela outra nunca
 *      rodam a sessão do revisor ao mesmo tempo.
 *  (7) Erro na sessão do revisor NUNCA derruba a fila — emite
 *      `review-fundo-erro` (evento à parte, sem texto) e `review-fundo`
 *      `estado: 'erro'`, e o PRÓXIMO `aoFaseOk` processa normalmente.
 *  (8) `aguardarPendentes(timeoutMs)`: com um revisor lento, um teto curto
 *      devolve `false` (estourou) sem esperar o fim; chamado de novo com
 *      folga, devolve `true` quando a fila esvaziar.
 *
 * Rode com `npm run test:review-fundo`.
 */
import { execFileSync, execSync } from 'node:child_process'
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBundle = mkdtempSync(join(DIST_TESTE, 'review-fundo-'))

function bundlarAtividades() {
  const outfile = join(dirBundle, 'atividades.mjs')
  buildSync({
    entryPoints: ['src/main/atividades.ts'],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const bundle = process.env.ARQUITETA_BUNDLE
if (!bundle) {
  execSync('npm run --silent build:ponte:arquiteta', { stdio: 'inherit' })
}
const {
  criarRevisorDeFundo,
  extrairAchados,
  arquivosTocadosEntreSnapshots,
  podeSintetizarFinal,
  deveForcarSinteseNoTerceiroFinal,
  agruparAchadosPorNivel
} = await import(pathToFileURL(join(process.cwd(), bundle ?? 'ponte/arquiteta.bundle.mjs')).href)
const { AtividadeService } = await import(pathToFileURL(bundlarAtividades()).href)

let falhou = 0
async function verificar(nome, fn) {
  try {
    await fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}
function esperar(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

// --- (1) extrairAchados — pura, sem repositório nenhum ---

await verificar('(1a) linhas "- " com marcador [bloqueia]/[corrige]/[nit] viram achados dos três níveis, com arquivo:linha quando houver', () => {
  const veredito = [
    '- [bloqueia] src/frete.ts:42 o CEP com espaço ainda quebra o cálculo',
    '- [corrige] src/frete.ts:50 falta comentário explicando o desconto',
    '- [nit] src/frete.ts:60 nome de variável poderia ser mais claro',
    'Prosa solta no meio, sem o marcador — não deveria virar achado.',
    '- [bloqueia] sem arquivo nenhum citado aqui'
  ].join('\n')
  const achados = extrairAchados(veredito, 7)
  assert(achados.length === 4, `esperava 4 achados (só as linhas "- "), veio ${achados.length}`)
  assert(achados[0].fase === 7, 'o campo fase deveria ser o número passado')
  assert(achados[0].arquivo === 'src/frete.ts' && achados[0].linha === 42, `esperava arquivo:linha extraídos, veio ${JSON.stringify(achados[0])}`)
  assert(achados[0].gravidade === 'bloqueia', `[bloqueia] deveria virar gravidade "bloqueia", veio ${achados[0].gravidade}`)
  assert(!achados[0].texto.includes('[bloqueia]'), 'o marcador deveria sair do texto do achado, veio ' + achados[0].texto)
  assert(achados[1].gravidade === 'corrige', `[corrige] deveria virar gravidade "corrige", veio ${achados[1].gravidade}`)
  assert(achados[2].gravidade === 'nit', `[nit] deveria virar gravidade "nit", veio ${achados[2].gravidade}`)
  assert(achados[3].arquivo === null && achados[3].gravidade === 'bloqueia', 'achado sem arquivo mas com [bloqueia] deveria vir sem arquivo e gravidade bloqueia')
})

await verificar('(1b) sem marcador nenhum e sem palavra de gravidade, o padrão CONSERVADOR é "corrige"', () => {
  const achados = extrairAchados('- src/frete.ts:10 falta um teste para CEP internacional', 3)
  assert(achados.length === 1, `esperava 1 achado, veio ${achados.length}`)
  assert(achados[0].gravidade === 'corrige', `sem marcador deveria cair em "corrige" (conservador), veio ${achados[0].gravidade}`)
})

await verificar('(1c) sem marcador, mas com "crítico"/"alta" no texto (compatibilidade com o heurístico antigo): vira "bloqueia"', () => {
  const achados = extrairAchados(
    ['- src/frete.ts:5 isto é crítico e quebra o cálculo', '- src/frete.ts:6 achado de gravidade alta'].join('\n'),
    4
  )
  assert(achados.length === 2, `esperava 2 achados, veio ${achados.length}`)
  assert(achados[0].gravidade === 'bloqueia', `"crítico" sem marcador deveria virar "bloqueia", veio ${achados[0].gravidade}`)
  assert(achados[1].gravidade === 'bloqueia', `"alta" sem marcador deveria virar "bloqueia", veio ${achados[1].gravidade}`)
})

await verificar('(1d) sem NENHUMA linha "- ", o veredito inteiro vira UM achado (gravidade "corrige", sem marcador)', () => {
  const achados = extrairAchados('Olhei tudo, está tudo certo, sem nada para apontar em formato de lista.', 2)
  assert(achados.length === 1, `esperava 1 achado (fallback), veio ${achados.length}`)
  assert(achados[0].texto.includes('Olhei tudo'), 'o achado de fallback deveria trazer o veredito inteiro')
  assert(achados[0].gravidade === 'corrige', `fallback sem marcador deveria cair em "corrige", veio ${achados[0].gravidade}`)
})

await verificar('(1e) "sem achados" não vira achado nenhum', () => {
  assert(extrairAchados('sem achados', 1).length === 0, 'esperava lista vazia')
  assert(extrairAchados('Sem achados.', 1).length === 0, 'esperava lista vazia (maiúscula/ponto)')
})

// --- (2) arquivosTocadosEntreSnapshots — pura ---

// Cada BLOCO termina com "\n" (o último elemento vazio do array garante
// isso) — como um `git diff` de verdade sempre termina cada arquivo, para o
// prefixo compartilhado entre DIFF_A e DIFF_B ficar byte-a-byte igual, sem
// artefato de "ganhou newline porque veio outro arquivo depois".
const BLOCO_X = [
  'diff --git a/src/x.ts b/src/x.ts',
  'index 111..222 100644',
  '--- a/src/x.ts',
  '+++ b/src/x.ts',
  '@@ -1 +1 @@',
  '-linha velha',
  '+linha nova',
  ''
].join('\n')
const BLOCO_Y = [
  'diff --git a/src/y.ts b/src/y.ts',
  'index 333..444 100644',
  '--- a/src/y.ts',
  '+++ b/src/y.ts',
  '@@ -1 +1 @@',
  '-y velho',
  '+y novo',
  ''
].join('\n')
const DIFF_A = BLOCO_X
const DIFF_A_IGUAL = DIFF_A
const DIFF_B = BLOCO_X + BLOCO_Y

await verificar('(2a) arquivo com o MESMO bloco entre os dois snapshots não conta como tocado', () => {
  const tocados = arquivosTocadosEntreSnapshots(DIFF_A, DIFF_A_IGUAL)
  assert(tocados.length === 0, `esperava nenhum tocado, veio ${JSON.stringify(tocados)}`)
})

await verificar('(2b) arquivo NOVO no snapshot atual conta como tocado; o que não mudou, não', () => {
  const tocados = arquivosTocadosEntreSnapshots(DIFF_A, DIFF_B)
  assert(JSON.stringify(tocados) === JSON.stringify(['src/y.ts']), `esperava só src/y.ts, veio ${JSON.stringify(tocados)}`)
})

await verificar('(2c) snapshot anterior vazio: TODO arquivo do atual conta como tocado', () => {
  const tocados = arquivosTocadosEntreSnapshots('', DIFF_B)
  assert(tocados.includes('src/x.ts') && tocados.includes('src/y.ts'), `esperava os dois arquivos, veio ${JSON.stringify(tocados)}`)
})

// --- (3) a (8): criarRevisorDeFundo, com um repositório git de verdade ---

function git(pasta, args) {
  return execFileSync('git', args, { cwd: pasta, encoding: 'utf8' }).trim()
}

function repoTemporario() {
  const raiz = mkdtempSync(join(tmpdir(), 'review-fundo-repo-'))
  git(raiz, ['init', '-q'])
  git(raiz, ['config', 'user.email', 'teste@mikoshi.local'])
  git(raiz, ['config', 'user.name', 'Teste'])
  writeFileSync(join(raiz, 'a.txt'), 'linha original\n', 'utf8')
  git(raiz, ['add', '.'])
  git(raiz, ['commit', '-q', '-m', 'inicial'])
  return raiz
}

/** Um dublê de `rodarExecutor`: grava cada chamada (ordem, modelo, pedido) e resolve com o que `respostaFn` devolver. */
function rodarDublê(respostaFn, { atraso = 0 } = {}) {
  const chamadas = []
  const ordem = []
  const rodar = async (opts, pedido, systemPrompt, modelo, sessaoAnterior, somenteLeitura, extra, branchBase, comandosDeTeste) => {
    ordem.push('inicio')
    chamadas.push({ pedido, systemPrompt, modelo, sessaoAnterior, somenteLeitura, branchBase, comandosDeTeste })
    if (atraso) await esperar(atraso)
    const r = await respostaFn(pedido)
    ordem.push('fim')
    if (r instanceof Error) throw r
    return { resultado: r, custoUsd: 0.01, sessionId: null }
  }
  return { rodar, chamadas, ordem }
}

function montarCenario() {
  const pastaProjeto = repoTemporario()
  const home = mkdtempSync(join(tmpdir(), 'review-fundo-home-'))
  mkdirSync(join(pastaProjeto, '.IA'), { recursive: true })
  const eventos = []
  const opts = {
    home,
    base: home,
    projeto: { apelido: 'teste', pasta: pastaProjeto },
    contratoExecutor: 'contrato do executor',
    contratoRevisor: 'contrato do revisor',
    emitir: (e) => eventos.push(e),
    perguntar: async () => ({ resumo: '', resposta: '' }),
    avisar: () => {}
  }
  const atividades = new AtividadeService({
    home,
    projeto: opts.projeto,
    aoMudar: () => {}
  })
  const abertura = atividades.iniciar('Corrige o frete', 'O frete some com CEP com hífen.')
  return { pastaProjeto, opts, atividades, eventos, pastaAtividade: abertura.atividade.pasta }
}

await verificar('(3) fase com mudança real dispara UMA sessão em claude-sonnet-5, grava snapshot/review/achados e emite os eventos', async () => {
  const { pastaProjeto, opts, atividades, eventos, pastaAtividade } = montarCenario()
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nlinha nova da fase 1\n', 'utf8')
  const { rodar, chamadas } = rodarDublê(() => '- a.txt:2 a linha nova não tem teste — crítico\nresto ok')
  const revisor = criarRevisorDeFundo(opts, atividades, rodar)

  revisor.aoFaseOk(1) // SEM await — fire-and-forget, como marcar_fase usa em produção
  const completou = await revisor.aguardarPendentes(15_000)
  assert(completou, 'a fila deveria ter esvaziado dentro do teto')

  assert(chamadas.length === 1, `esperava 1 chamada ao revisor, veio ${chamadas.length}`)
  assert(chamadas[0].modelo === 'claude-sonnet-5', `o parcial deveria SEMPRE rodar em claude-sonnet-5, veio "${chamadas[0].modelo}"`)
  assert(chamadas[0].somenteLeitura === true, 'a sessão do revisor deveria ser somenteLeitura')
  assert(chamadas[0].sessaoAnterior === null, 'a sessão do revisor deveria ser sempre NOVA (sessaoAnterior null)')
  assert(chamadas[0].pedido.includes('a.txt'), 'o pedido deveria citar o arquivo tocado')
  // G.25 §9 (R4d, item 5): o teto do revisor repetido no PEDIDO em si, não só no contrato.
  assert(chamadas[0].pedido.includes('1.500 caracteres'), 'o pedido do parcial deveria repetir o teto de 1.500 caracteres')

  const pastaFases = join(pastaAtividade, 'fases')
  const diff1 = join(pastaFases, 'fase-1.diff')
  const review1 = join(pastaFases, 'review-1.md')
  const achadosJsonl = join(pastaFases, 'achados.jsonl')
  assert(existsSync(diff1), 'esperava fases/fase-1.diff')
  assert(readFileSync(diff1, 'utf8').includes('linha nova da fase 1'), 'o snapshot deveria conter o diff real da mudança')
  assert(existsSync(review1), 'esperava fases/review-1.md')
  assert(readFileSync(review1, 'utf8').includes('a linha nova não tem teste'), 'o review deveria conter o veredito do revisor')
  assert(existsSync(achadosJsonl), 'esperava fases/achados.jsonl')
  const achados = readFileSync(achadosJsonl, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert(achados.length === 1 && achados[0].fase === 1 && achados[0].arquivo === 'a.txt' && achados[0].linha === 2, `achado gravado não bate: ${JSON.stringify(achados)}`)
  assert(achados[0].gravidade === 'bloqueia', 'o achado deveria ter gravidade "bloqueia" (compatibilidade: "crítico" sem marcador)')

  assert(eventos.some((e) => e.event === 'review-fundo' && e.fase === 1 && e.estado === 'iniciado'), 'esperava review-fundo iniciado')
  assert(eventos.some((e) => e.event === 'review-fundo' && e.fase === 1 && e.estado === 'concluido'), 'esperava review-fundo concluido')
})

await verificar('(4) fase SEM mudança desde o snapshot anterior não dispara sessão nenhuma', async () => {
  const { pastaProjeto, opts, atividades, eventos } = montarCenario()
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nmudança da fase 1\n', 'utf8')
  const { rodar, chamadas } = rodarDublê(() => 'sem achados')
  const revisor = criarRevisorDeFundo(opts, atividades, rodar)

  revisor.aoFaseOk(1)
  await revisor.aguardarPendentes(15_000)
  assert(chamadas.length === 1, 'a fase 1 (com mudança) deveria ter disparado uma sessão')

  // Fase 2 "fecha ok" sem NENHUMA edição nova — o diff atual é idêntico ao snapshot da fase 1.
  revisor.aoFaseOk(2)
  await revisor.aguardarPendentes(15_000)
  assert(chamadas.length === 1, `fase sem mudança não deveria ter disparado sessão nova, veio ${chamadas.length} chamada(s) no total`)
  assert(!eventos.some((e) => e.event === 'review-fundo' && e.fase === 2), 'não deveria ter emitido review-fundo para a fase 2')
})

await verificar('(5) veredito "sem achados" grava o review mas não acrescenta nada a achados.jsonl', async () => {
  const { pastaProjeto, opts, atividades, pastaAtividade } = montarCenario()
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nmudança limpa\n', 'utf8')
  const { rodar } = rodarDublê(() => 'sem achados')
  const revisor = criarRevisorDeFundo(opts, atividades, rodar)
  revisor.aoFaseOk(1)
  await revisor.aguardarPendentes(15_000)
  const pastaFases = join(pastaAtividade, 'fases')
  assert(existsSync(join(pastaFases, 'review-1.md')), 'o review deveria ter sido gravado mesmo sem achado')
  assert(!existsSync(join(pastaFases, 'achados.jsonl')), 'achados.jsonl não deveria existir quando não há achado nenhum')
})

await verificar('(6) fila SERIAL: duas fases disparadas sem esperar uma pela outra nunca rodam ao mesmo tempo', async () => {
  const { pastaProjeto, opts, atividades } = montarCenario()
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1\n', 'utf8')
  const { rodar, ordem, chamadas } = rodarDublê(() => 'sem achados', { atraso: 60 })
  const revisor = criarRevisorDeFundo(opts, atividades, rodar)

  revisor.aoFaseOk(1) // dispara, sem esperar
  // Um respiro curto só para o snapshot da fase 1 (síncrono, git de verdade)
  // ler o CONTEÚDO DE ANTES da edição da fase 2 — o mesmo intervalo que
  // existe em produção entre um marcar_fase e o próximo (o executor da fase
  // seguinte ainda nem abriu). Sem isto o teste erraria a MEDIÇÃO (não a
  // implementação): as duas escritas em disco aconteceriam antes de
  // qualquer microtask da fila rodar.
  await esperar(20)
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1\nfase 2\n', 'utf8')
  revisor.aoFaseOk(2) // disparada em seguida, ainda com a 1 rodando (atraso de 60ms no dublê)

  // G.25 §9 (R4d, item 4): `aguardarPendentes` agora CANCELA o que ainda não
  // começou (é o comportamento do FINAL, caso (9) mais abaixo) — não serve
  // mais como "espera a fila esvaziar" genérico. Este caso prova serialização
  // pura, então espera de verdade (folga generosa sobre os 2×60ms do dublê).
  await esperar(300)
  assert(chamadas.length === 2, `esperava 2 chamadas ao revisor, veio ${chamadas.length}`)
  assert(
    JSON.stringify(ordem) === JSON.stringify(['inicio', 'fim', 'inicio', 'fim']),
    `a ordem deveria provar serialização (início/fim intercalados, nunca dois "inicio" seguidos), veio ${JSON.stringify(ordem)}`
  )
})

await verificar('(7) erro na sessão do revisor não derruba a fila — review-fundo-erro, estado "erro", e a PRÓXIMA fase processa normal', async () => {
  const { pastaProjeto, opts, atividades, eventos, pastaAtividade } = montarCenario()
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1 com erro\n', 'utf8')
  let vez = 0
  const { rodar } = rodarDublê(() => {
    vez++
    if (vez === 1) return new Error('a sessão do revisor caiu (simulado)')
    return '- a.txt:2 achado da segunda fase'
  })
  const revisor = criarRevisorDeFundo(opts, atividades, rodar)

  revisor.aoFaseOk(1)
  await revisor.aguardarPendentes(15_000)
  const erroFundo = eventos.find((e) => e.event === 'review-fundo-erro')
  assert(erroFundo, 'esperava um evento review-fundo-erro')
  assert(!('texto' in erroFundo) && !('mensagem' in erroFundo), 'o evento de erro não deveria carregar o texto/mensagem — só o marco (regra de privacidade do G.25 §8)')
  assert(eventos.some((e) => e.event === 'review-fundo' && e.fase === 1 && e.estado === 'erro'), 'esperava review-fundo com estado erro')

  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1 com erro\nfase 2 normal\n', 'utf8')
  revisor.aoFaseOk(2)
  await revisor.aguardarPendentes(15_000)
  assert(eventos.some((e) => e.event === 'review-fundo' && e.fase === 2 && e.estado === 'concluido'), 'a fase 2 deveria ter processado normalmente depois do erro da fase 1')
  assert(existsSync(join(pastaAtividade, 'fases', 'review-2.md')), 'esperava o review da fase 2 gravado')
})

await verificar('(8) aguardarPendentes(timeoutMs): teto curto devolve false sem esperar; chamado de novo com folga devolve true', async () => {
  const { pastaProjeto, opts, atividades } = montarCenario()
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase lenta\n', 'utf8')
  const { rodar } = rodarDublê(() => 'sem achados', { atraso: 300 })
  const revisor = criarRevisorDeFundo(opts, atividades, rodar)

  revisor.aoFaseOk(1)
  const antes = Date.now()
  const completouCedo = await revisor.aguardarPendentes(50)
  const duracao = Date.now() - antes
  assert(completouCedo === false, 'com teto de 50ms e revisor de 300ms, deveria ter estourado (false)')
  assert(duracao < 250, `aguardarPendentes deveria ter devolvido perto do teto (50ms), levou ${duracao}ms`)

  const completouDepois = await revisor.aguardarPendentes(5_000)
  assert(completouDepois === true, 'com folga, a segunda espera deveria ver a fila esvaziada')
})

// --- G.25 §9 (R4d) — item 4: cancelamento; item 7: síntese do final ---

await verificar(
  '(9) aguardarPendentes CANCELA fases enfileiradas que ainda não começaram (review-fundo estado "coberto"), sem chamar o revisor nelas — e a fila continua funcionando depois',
  async () => {
    const { pastaProjeto, opts, atividades, eventos } = montarCenario()
    writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1\n', 'utf8')
    const { rodar, chamadas } = rodarDublê(() => 'sem achados', { atraso: 200 })
    const revisor = criarRevisorDeFundo(opts, atividades, rodar)

    revisor.aoFaseOk(1) // começa a rodar (atraso de 200ms no dublê)
    revisor.aoFaseOk(2) // enfileirada — a 1 ainda está rodando
    revisor.aoFaseOk(3) // idem

    // Cancela 2 e 3 (ainda na fila), espera só pela 1 (teto generoso).
    const completou = await revisor.aguardarPendentes(2_000)
    assert(completou === true, 'a única em andamento (fase 1) deveria terminar dentro do teto generoso')
    assert(chamadas.length === 1, `só a fase 1 deveria ter chamado o revisor, veio ${chamadas.length}`)
    assert(
      eventos.some((e) => e.event === 'review-fundo' && e.fase === 2 && e.estado === 'coberto'),
      'esperava review-fundo fase 2 estado "coberto"'
    )
    assert(
      eventos.some((e) => e.event === 'review-fundo' && e.fase === 3 && e.estado === 'coberto'),
      'esperava review-fundo fase 3 estado "coberto"'
    )

    // Depois da cancelação, uma fase NOVA ainda roda normalmente — a fila não travou.
    writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1\nfase 4\n', 'utf8')
    revisor.aoFaseOk(4)
    await revisor.aguardarPendentes(2_000)
    assert(chamadas.length === 2, 'a fase 4, enfileirada depois da cancelação, deveria ter rodado normalmente')
  }
)

await verificar(
  '(10) podeSintetizarFinal (puro): true só quando toda fase desde o último final concluiu/ficou sem-mudança e nenhum achado de gravidade alta',
  () => {
    assert(podeSintetizarFinal([], false) === true, 'sem fase nenhuma desde o último final — nada novo, sintetiza')
    assert(podeSintetizarFinal(['concluido', 'sem-mudanca'], false) === true, 'todas cobertas, sem achado alto — sintetiza')
    assert(podeSintetizarFinal(['concluido', 'erro'], false) === false, 'uma fase com erro bloqueia a síntese')
    assert(podeSintetizarFinal(['concluido', 'coberto'], false) === false, 'uma fase cancelada ("coberto") bloqueia a síntese')
    assert(podeSintetizarFinal(['concluido'], true) === false, 'achado de gravidade alta bloqueia mesmo com tudo concluído')
  }
)

await verificar(
  '(11) estadoDesdeUltimoFinal/marcarFinalConcluido: acumula o resultado de cada fase e reseta quando o final termina',
  async () => {
    const { pastaProjeto, opts, atividades } = montarCenario()
    writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1\n', 'utf8')
    const { rodar } = rodarDublê(() => '- a.txt:1 achado normal')
    const revisor = criarRevisorDeFundo(opts, atividades, rodar)

    revisor.aoFaseOk(1)
    await revisor.aguardarPendentes(5_000)
    let estado = revisor.estadoDesdeUltimoFinal()
    assert(
      JSON.stringify(estado.resultados) === JSON.stringify(['concluido']),
      `esperava ['concluido'], veio ${JSON.stringify(estado.resultados)}`
    )
    assert(estado.achadosAltaGravidade === false, 'achado sem palavra de gravidade alta não deveria marcar achadosAltaGravidade')

    // Fase SEM mudança de código conta como 'sem-mudanca' — não bloqueia a síntese.
    revisor.aoFaseOk(2)
    await revisor.aguardarPendentes(5_000)
    estado = revisor.estadoDesdeUltimoFinal()
    assert(
      estado.resultados.includes('sem-mudanca'),
      `esperava incluir 'sem-mudanca', veio ${JSON.stringify(estado.resultados)}`
    )

    revisor.marcarFinalConcluido()
    estado = revisor.estadoDesdeUltimoFinal()
    assert(estado.resultados.length === 0, 'depois de marcarFinalConcluido, a fronteira deveria estar zerada')
  }
)

await verificar(
  '(12) estadoDesdeUltimoFinal: achadosAltaGravidade true quando o achado da fase usa palavra de gravidade alta ("crítico"/"bloqueante"/"grave")',
  async () => {
    const { pastaProjeto, opts, atividades } = montarCenario()
    writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase crítica\n', 'utf8')
    const { rodar } = rodarDublê(() => '- a.txt:1 isto é crítico e bloqueia o merge')
    const revisor = criarRevisorDeFundo(opts, atividades, rodar)
    revisor.aoFaseOk(1)
    await revisor.aguardarPendentes(5_000)
    assert(revisor.estadoDesdeUltimoFinal().achadosAltaGravidade === true, 'deveria ter detectado gravidade alta')
  }
)

// --- G.27 §1 — deveForcarSinteseNoTerceiroFinal (puro) ---

await verificar(
  '(13) deveForcarSinteseNoTerceiroFinal: false antes do terceiro final (totalReviewsFinaisAntes < 2), mesmo com fase nascida depois do primeiro',
  () => {
    const fases = [{ acrescentadaEm: '2026-09-14T12:00:00.000Z' }]
    assert(
      deveForcarSinteseNoTerceiroFinal(0, '2026-09-14T10:00:00.000Z', fases) === false,
      'antes do primeiro final (0) não deveria forçar'
    )
    assert(
      deveForcarSinteseNoTerceiroFinal(1, '2026-09-14T10:00:00.000Z', fases) === false,
      'entre o primeiro e o segundo final (1) não deveria forçar — a 4b já cobre o segundo'
    )
  }
)

await verificar(
  '(14) deveForcarSinteseNoTerceiroFinal: true a partir do terceiro final QUANDO alguma fase nasceu DEPOIS do primeiro',
  () => {
    const fasesNascidasDepois = [
      { acrescentadaEm: undefined },
      { acrescentadaEm: '2026-09-14T12:00:00.000Z' } // depois do primeiro final (10:00)
    ]
    assert(
      deveForcarSinteseNoTerceiroFinal(2, '2026-09-14T10:00:00.000Z', fasesNascidasDepois) === true,
      'terceiro final (2 antes) com fase nascida de achado de review deveria forçar síntese'
    )
    assert(
      deveForcarSinteseNoTerceiroFinal(5, '2026-09-14T10:00:00.000Z', fasesNascidasDepois) === true,
      'quarto final em diante (5 antes) continua forçando'
    )
  }
)

await verificar(
  '(15) deveForcarSinteseNoTerceiroFinal: false no terceiro final se NENHUMA fase nasceu depois do primeiro, ou sem primeiro final gravado',
  () => {
    const fasesOriginais = [{ acrescentadaEm: undefined }, { acrescentadaEm: undefined }]
    assert(
      deveForcarSinteseNoTerceiroFinal(2, '2026-09-14T10:00:00.000Z', fasesOriginais) === false,
      'sem fase acrescentada depois do primeiro final, o ciclo não é "review→achado→fase" — não força'
    )
    const fasesAntesDoPrimeiro = [{ acrescentadaEm: '2026-09-14T09:00:00.000Z' }] // ANTES do primeiro final
    assert(
      deveForcarSinteseNoTerceiroFinal(2, '2026-09-14T10:00:00.000Z', fasesAntesDoPrimeiro) === false,
      'fase acrescentada ANTES do primeiro final não é fruto de achado de review — não força'
    )
    assert(
      deveForcarSinteseNoTerceiroFinal(2, undefined, [{ acrescentadaEm: '2026-09-14T12:00:00.000Z' }]) === false,
      'sem primeiroReviewFinalEm gravado, a régua não tem como comparar — não força'
    )
  }
)

// --- G.27 §3 — agruparAchadosPorNivel (puro) ---

await verificar(
  '(16) agruparAchadosPorNivel: separa bloqueia/corrige (para a Arquiteta decidir) de nit (já resolvido, sai só a contagem)',
  () => {
    const achados = [
      { fase: 1, arquivo: 'a.ts', linha: 1, texto: 'a.ts:1 quebra o cálculo', gravidade: 'bloqueia' },
      { fase: 1, arquivo: 'b.ts', linha: 2, texto: 'b.ts:2 abaixo do padrão da casa', gravidade: 'corrige' },
      { fase: 1, arquivo: 'c.ts', linha: 3, texto: 'c.ts:3 nome de variável poderia ser melhor', gravidade: 'nit' }
    ]
    const { instrucao, nits } = agruparAchadosPorNivel(achados)
    assert(instrucao.includes('a.ts:1 quebra o cálculo'), 'bloqueia deveria aparecer na instrução')
    assert(instrucao.includes('b.ts:2 abaixo do padrão da casa'), 'corrige deveria aparecer na instrução')
    assert(!instrucao.includes('c.ts:3 nome de variável'), 'o TEXTO do nit não deveria aparecer na instrução (só a contagem)')
    assert(/\[nit\]\s*\(1\)/.test(instrucao), 'a instrução deveria citar a contagem de nits')
    assert(nits.length === 1 && nits[0] === 'c.ts:3 nome de variável poderia ser melhor', `nits deveria trazer só o texto do nit, veio ${JSON.stringify(nits)}`)
  }
)

await verificar('(17) agruparAchadosPorNivel: sem achado nenhum, instrução vazia e nits vazio', () => {
  const { instrucao, nits } = agruparAchadosPorNivel([])
  assert(instrucao === '', `esperava instrução vazia, veio "${instrucao}"`)
  assert(nits.length === 0, 'esperava nits vazio')
})

console.log(
  falhou
    ? `\nFALHOU: ${falhou} caso(s)`
    : '\nOK: extração de achados, diff entre snapshots, fila serial, erro sem derrubar, e aguardarPendentes com teto — tudo bate.'
)
process.exit(falhou ? 1 : 0)
