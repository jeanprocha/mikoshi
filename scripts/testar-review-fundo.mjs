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
 *      (2d) G.25 §15, rodada 4i (ajuste): um bloco que deixa de ser o
 *      ÚLTIMO do diff entre um snapshot e outro (e por isso ganha "\n"
 *      final, artefato do `.trim()` de `git()`) não conta como tocado só
 *      por causa disso — a comparação ignora espaço em branco no fim.
 *  (3) `criarRevisorDeFundo().aoFaseOk`: fase com mudança real dispara UMA
 *      sessão de revisor SEMPRE em `claude-sonnet-5-5` (nunca Opus), grava
 *      `fases/fase-<N>.diff` e `fases/review-<N>.md`, acrescenta achados a
 *      `fases/achados.jsonl`, emite `review-fundo` iniciado→concluído.
 *      (3c) G.25 §15 item 2 (rodada 4i item a): o PEDIDO ao revisor leva só
 *      os blocos do diff dos arquivos que ESTA fase tocou — não mais o
 *      ACUMULADO inteiro — enquanto o snapshot GRAVADO continua o
 *      acumulado de sempre.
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
 *      folga, devolve `true` quando a fila esvaziar. O teto de verdade
 *      (`TIMEOUT_ESPERA_PARCIAIS_MS`, 90s desde a rodada 4h/G.25 §14) nunca
 *      é exercitado aqui — todo teste passa `timeoutMs` explícito, curto.
 * (18) Ponto de parada (decisão do Jean, 2026-10-24): `[endurece]` (extração,
 *      contagem, agrupamento em backlog e gravação no REVIEW.md), o texto
 *      fixo da pergunta com e sem "Parar aqui", `contarAncestrais` (cadeia de
 *      0, 1 e 3 degraus, e ciclo), `profundidadeDaCadeia` no disco e a régua
 *      do terceiro final ignorando fase de documentação.
 *  (9) `contarMarcadoresDeNivel`: pura, conta `[bloqueia]/[corrige]/[endurece]/[nit]`
 *      no VEREDITO INTEIRO (cabeçalho incluído) — G.25 §14, rodada 4h
 *      (item a): é o que corrige o juiz vendo "0/0/0" no `resumo` truncado.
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

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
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
  contarMarcadoresDeNivel,
  arquivosTocadosEntreSnapshots,
  podeSintetizarFinal,
  deveForcarSinteseNoTerceiroFinal,
  conferirSoComentario,
  agruparAchadosPorNivel,
  textoDaPerguntaDosAchados,
  lerAchadosDeFundo,
  esperarParcialPendenteDaSintese
} = await import(pathToFileURL(join(process.cwd(), bundle ?? 'ponte/arquiteta.bundle.mjs')).href)
const { AtividadeService, contarAncestrais } = await import(pathToFileURL(bundlarAtividades()).href)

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

await verificar('(1b) linha sem marcador ⇒ nota', () => {
  const achados = extrairAchados('- src/frete.ts:10 falta um teste para CEP internacional', 3)
  assert(achados.length === 1, `esperava 1 achado, veio ${achados.length}`)
  assert(achados[0].gravidade === 'nota', `sem marcador deveria cair em "nota" (rodada 4g, G.25 §13), veio ${achados[0].gravidade}`)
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

await verificar('(1d) sem NENHUMA linha "- ", o veredito inteiro vira UM achado (gravidade "nota", sem marcador)', () => {
  const achados = extrairAchados('Olhei tudo, está tudo certo, sem nada para apontar em formato de lista.', 2)
  assert(achados.length === 1, `esperava 1 achado (fallback), veio ${achados.length}`)
  assert(achados[0].texto.includes('Olhei tudo'), 'o achado de fallback deveria trazer o veredito inteiro')
  assert(achados[0].gravidade === 'nota', `fallback sem marcador deveria cair em "nota" (rodada 4g), veio ${achados[0].gravidade}`)
})

await verificar('(1e) "sem achados" não vira achado nenhum', () => {
  assert(extrairAchados('sem achados', 1).length === 0, 'esperava lista vazia')
  assert(extrairAchados('Sem achados.', 1).length === 0, 'esperava lista vazia (maiúscula/ponto)')
})

await verificar('(1f) - sem achados ⇒ nenhum achado', () => {
  // G.25 §13 (rodada 4g, item 2): a linha "- sem achados" (com o "- " da
  // lista, não só o veredito inteiro) também não é achado — o §13 achou o
  // revisor da fase 3 escrevendo exatamente isso e ela virando achado
  // "corrige" na síntese.
  assert(extrairAchados('- sem achados', 5).length === 0, 'esperava lista vazia para "- sem achados"')
  assert(extrairAchados('- Sem achados encontrados nesta fase.', 5).length === 0, 'esperava lista vazia (variação com sufixo)')
  assert(extrairAchados('- nenhum achado', 5).length === 0, 'esperava lista vazia para "- nenhum achado"')
  // Misturada com achado de verdade: só a linha "sem achados" some.
  const achados = extrairAchados(
    ['- [corrige] src/frete.ts:9 falta tratar CEP vazio', '- sem achados', '- Vi: a ordem título→etiquetas bate'].join('\n'),
    6
  )
  assert(achados.length === 2, `esperava 2 achados (o "- sem achados" descartado, o resto fica), veio ${achados.length}`)
  assert(achados[0].gravidade === 'corrige', 'o achado marcado deveria continuar corrige')
  assert(achados[1].gravidade === 'nota', 'a linha de contexto ("Vi: ...") deveria virar nota, não achado descartado')
})

// --- (1g) contarMarcadoresDeNivel — pura, sem repositório nenhum ---

await verificar('(1g) contarMarcadoresDeNivel conta por nível no veredito inteiro', () => {
  // G.25 §14, rodada 4h (item a): o cabeçalho longo ("**Suíte:**", "**Por
  // critério**") é exatamente o que a ponte truncava em 300 caracteres antes
  // dos marcadores — aqui a contagem lê o veredito INTEIRO.
  const veredito = [
    '**Suíte:** node testar.mjs — 12 passou, 0 falhou',
    '',
    '**Por critério**',
    'C1: atendido — evidência em src/frete.ts:10',
    'C2: atendido — evidência em src/frete.ts:20',
    '',
    '## Veredito',
    '',
    '- [corrige] src/frete.ts:42 falta tratar CEP vazio',
    '- [bloqueia] src/frete.ts:50 o cálculo quebra com hífen',
    '- [corrige] src/frete.ts:60 mensagem de erro genérica demais',
    '- [nit] src/frete.ts:70 nome de variável poderia ser mais claro',
    '- Vi: a ordem título→etiquetas bate com a SPEC',
    '- sem achados'
  ].join('\n')
  const contagem = contarMarcadoresDeNivel(veredito)
  assert(
    contagem.bloqueia === 1 && contagem.corrige === 2 && contagem.nit === 1 && contagem.nota === 1,
    `esperava {bloqueia:1, corrige:2, nit:1, nota:1}, veio ${JSON.stringify(contagem)}`
  )
})

// --- (1h) o marcador de nível escrito fora do formato "- [nivel] texto" (review final do REIN, 22/10) ---

await verificar('(1h) marcador em negrito, numerado, com dois-pontos ou depois de um trecho: conta no nível certo', () => {
  // O caso real: `- **[bloqueia]** …` dava bloqueia: 0 e tudo "nota"; as linhas de critério ainda inflavam as notas.
  const veredito = [
    '## Critérios',
    '',
    '- **C1 ATENDIDO** — `Repo.php:67` lista pela api/v1',
    '- **C5 PARCIAL** — conexão cai na retaguarda',
    '- **C9 NÃO ATENDIDO** — falta o teste',
    '',
    '**Achados**',
    '- **[bloqueia]** `ClienteLegadoCtrle.php:116` — busca `["C","N"]` e traz funcionário',
    '- **[bloqueia]** `Retaguarda.php:52` — `catch` sem a exceção de cliente desconhecido',
    '* **[corrige]** `Api.php:67-80` — sem teto próprio',
    '1. [corrige] `Log.php:57` — loga o CPF',
    '2) **[corrige]**: `Seeder.php:9` — comentário desatualizado',
    '- `Request.php:34` — **[nit]** `q` sem `max:`',
    '- [**nit**] nenhum teste prova os 3 s',
    '- __[endurece]__ `Guarda.php:55` não exclui o zero',
    '**[bloqueia]** linha solta, sem bullet, `Solta.php:1` — mesmo assim é achado',
    '- **[corrige] texto todo em negrito `Neg.php:3`**',
    '- Vi: a ordem bate com a SPEC',
    '- **Sem achados** nos testes de arquitetura'
  ].join('\n')
  const c = contarMarcadoresDeNivel(veredito)
  assert(c.bloqueia === 3, `esperava 3 bloqueia (2 em negrito + 1 solta), veio ${JSON.stringify(c)}`)
  assert(c.corrige === 4, `esperava 4 corrige ("* **[corrige]**", "1. [corrige]", "2) **[corrige]**:" e o do texto todo em negrito), veio ${JSON.stringify(c)}`)
  assert(c.nit === 2 && c.endurece === 1, `esperava nit 2 (marcador depois do trecho e [**nit**]) e endurece 1, veio ${JSON.stringify(c)}`)
  assert(c.nota === 1, `só "Vi: …" é nota — as linhas de critério e o "Sem achados" em negrito não contam, veio ${JSON.stringify(c)}`)
  const achados = extrairAchados(veredito, 0)
  assert(achados.length === 11, `esperava 11 achados (3+4+2+1+1 nota), veio ${achados.length}`)
  const primeiro = achados[0]
  assert(primeiro.gravidade === 'bloqueia' && primeiro.arquivo === 'ClienteLegadoCtrle.php' && primeiro.linha === 116, `o primeiro bloqueia deveria trazer arquivo:linha, veio ${JSON.stringify(primeiro)}`)
  assert(!achados.some((a) => /\[(bloqueia|corrige|nit|endurece)\]|\*\*\s*$/i.test(a.texto)), `o marcador e o ** solto saem do texto: ${JSON.stringify(achados.map((a) => a.texto))}`)
  const depoisDoTrecho = achados.find((a) => a.texto.includes('Request.php:34'))
  assert(depoisDoTrecho?.gravidade === 'nit' && depoisDoTrecho.arquivo === 'Request.php', `marcador depois do trecho curto: ${JSON.stringify(depoisDoTrecho)}`)
})

await verificar('(1i) marcador citado no meio da prosa não vira nível; critério sem marcador não vira nota', () => {
  const longo = `- ${'x'.repeat(130)} aqui o revisor cita o [bloqueia] como palavra, não como nível`
  assert(contarMarcadoresDeNivel(longo).bloqueia === 0 && contarMarcadoresDeNivel(longo).nota === 1, `marcador depois de ${'x'.repeat(130).length}+ caracteres é prosa: ${JSON.stringify(contarMarcadoresDeNivel(longo))}`)
  const c = contarMarcadoresDeNivel('- C2: ATENDIDO — ok\n- **C3 ATENDIDO** — ok\n- 3 critérios atendidos no total')
  assert(c.nota === 1, `só a frase sem formato de critério é nota, veio ${JSON.stringify(c)}`)
  const velho = contarMarcadoresDeNivel('- [bloqueia] a.ts:1 x\n- [corrige] b.ts:2 y\n- [nit] c.ts:3 z')
  assert(velho.bloqueia === 1 && velho.corrige === 1 && velho.nit === 1 && velho.nota === 0, `o formato de sempre continua igual, veio ${JSON.stringify(velho)}`)
})

await verificar('(1j) 20/11: linha de critério que só CITA o marcador no meio não é achado; achado de verdade com rótulo Cn continua', () => {
  // Caso real: a linha de critério dizia "veja o `[corrige]` abaixo" e virou um achado [corrige] que barrou a conclusão.
  const citado = '- **C4 ATENDIDO com ressalva** — o teste cobre só um caso, veja o `[corrige]` abaixo\n- [corrige] a.ts:3 falta o caso do CEP vazio'
  const c = contarMarcadoresDeNivel(citado)
  assert(c.corrige === 1 && c.nota === 0, `só o achado de verdade conta, veio ${JSON.stringify(c)}`)
  const a = extrairAchados(citado, 1)
  assert(a.length === 1 && a[0].gravidade === 'corrige' && a[0].arquivo === 'a.ts', `extrairAchados concorda com a contagem: ${JSON.stringify(a)}`)
  // Vizinhos que NÃO mudam: o marcador na frente da linha de critério continua achado, e o placar sem marcador continua fora.
  const real = contarMarcadoresDeNivel('- [bloqueia] C3 não atendido: o frete não valida o CEP\n- [corrige] C3 parcial: falta o teste\n- **C5 ATENDIDO** — ok')
  assert(real.bloqueia === 1 && real.corrige === 1 && real.nota === 0, `marcador na frente conta, veio ${JSON.stringify(real)}`)
  const negrito = contarMarcadoresDeNivel('- **[bloqueia]** C3 NÃO ATENDIDO — falta o teste')
  assert(negrito.bloqueia === 1, `marcador em negrito na frente conta, veio ${JSON.stringify(negrito)}`)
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

// G.25 §15, rodada 4i (ajuste): `gitDiffCompleto` (arquiteta.ts) usa `git()`,
// que dá `.trim()` na saída inteira — só o ÚLTIMO bloco de cada snapshot
// fica sem o "\n" final. Aqui o snapshot A tem x.js SOZINHO (logo, sem "\n"
// final, exatamente como `git()` devolveria) e o snapshot B tem o MESMO
// x.js, agora com "\n" final porque y.js (novo) entrou depois dele. Antes
// do ajuste, essa borda de posição fazia x.js (que não mudou de verdade)
// entrar em `tocados` por engano.
const BLOCO_X_SEM_NL_FINAL = BLOCO_X.replace(/\n$/, '')
const DIFF_A_SEM_NL_FINAL = BLOCO_X_SEM_NL_FINAL
const DIFF_B_COM_Y_DEPOIS = BLOCO_X + BLOCO_Y

await verificar('(2d) bloco que deixa de ser o último (ganha "\\n" final) não vira tocado', () => {
  const tocados = arquivosTocadosEntreSnapshots(DIFF_A_SEM_NL_FINAL, DIFF_B_COM_Y_DEPOIS)
  assert(JSON.stringify(tocados) === JSON.stringify(['src/y.ts']), `esperava só src/y.ts, veio ${JSON.stringify(tocados)}`)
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

await verificar('(3) fase com mudança real dispara UMA sessão em claude-sonnet-5-5, grava snapshot/review/achados e emite os eventos', async () => {
  const { pastaProjeto, opts, atividades, eventos, pastaAtividade } = montarCenario()
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nlinha nova da fase 1\n', 'utf8')
  const { rodar, chamadas } = rodarDublê(() => '- a.txt:2 a linha nova não tem teste — crítico\nresto ok')
  const revisor = criarRevisorDeFundo(opts, atividades, rodar)

  revisor.aoFaseOk(1) // SEM await — fire-and-forget, como marcar_fase usa em produção
  const completou = await revisor.aguardarPendentes(15_000)
  assert(completou, 'a fila deveria ter esvaziado dentro do teto')

  assert(chamadas.length === 1, `esperava 1 chamada ao revisor, veio ${chamadas.length}`)
  assert(chamadas[0].modelo === 'claude-sonnet-5-5', `o parcial deveria SEMPRE rodar em claude-sonnet-5-5, veio "${chamadas[0].modelo}"`)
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

await verificar('(3c) arquivo NOVO (ainda fora do git) entra no snapshot da fase; o ignorado não; o índice do repositório não muda', async () => {
  const { pastaProjeto, opts, atividades, pastaAtividade } = montarCenario()
  writeFileSync(join(pastaProjeto, '.gitignore'), '*.log\n', 'utf8')
  git(pastaProjeto, ['add', '.gitignore'])
  git(pastaProjeto, ['commit', '-q', '-m', 'ignora log'])
  mkdirSync(join(pastaProjeto, 'src'), { recursive: true })
  writeFileSync(join(pastaProjeto, 'src', 'Pagina.vue'), '<template>Página em construção</template>\n', 'utf8')
  writeFileSync(join(pastaProjeto, 'saida.log'), 'não é código\n', 'utf8')
  const { rodar } = rodarDublê(() => 'sem achados')
  const revisor = criarRevisorDeFundo(opts, atividades, rodar)
  revisor.aoFaseOk(1)
  assert(await revisor.aguardarPendentes(15_000), 'a fila deveria ter esvaziado dentro do teto')
  const diff1 = readFileSync(join(pastaAtividade, 'fases', 'fase-1.diff'), 'utf8')
  assert(diff1.includes('diff --git a/src/Pagina.vue b/src/Pagina.vue') && diff1.includes('new file mode') && diff1.includes('+<template>Página em construção</template>'), `o snapshot deveria trazer o arquivo novo: ${diff1.slice(0, 300)}`)
  assert(!diff1.includes('saida.log'), 'o arquivo ignorado pelo .gitignore não entra no snapshot')
  const status = git(pastaProjeto, ['status', '--porcelain'])
  assert(status.split('\n').includes('?? src/'), `o índice do repositório não deveria mudar (o novo segue fora do git): ${status}`)
})

await verificar('(3b) snapshot do diff gravado no aoFaseOk — síncrono, ANTES da fila processar a fase, e não muda depois', async () => {
  // G.25 §13 (rodada 4g, item 4): antes desta rodada o snapshot só era
  // gravado quando a FILA (serial, atrasada pelo review anterior)
  // finalmente tirava o número dela — o §13 achou "fase-2.diff" gravado
  // ~90s depois do marcar_fase, já com o diff da fase 4 dentro, porque o
  // revisor da fase 2 ainda nem tinha começado. Agora o snapshot sai em
  // `aoFaseOk`, síncrono, antes de a fase sequer entrar na fila de review.
  const { pastaProjeto, opts, atividades, pastaAtividade } = montarCenario()
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1\n', 'utf8')
  const { rodar } = rodarDublê(() => 'sem achados', { atraso: 150 })
  const revisor = criarRevisorDeFundo(opts, atividades, rodar)

  revisor.aoFaseOk(1) // dispara — o dublê demora 150ms para "processar"
  const pastaFases = join(pastaAtividade, 'fases')
  const diff1 = join(pastaFases, 'fase-1.diff')
  // Síncrono: o arquivo já deveria existir na hora, sem esperar nada — nem
  // um `await` entre `aoFaseOk` e esta checagem.
  assert(existsSync(diff1), 'esperava fases/fase-1.diff gravado SINCRONAMENTE por aoFaseOk')
  assert(readFileSync(diff1, 'utf8').includes('fase 1'), 'o snapshot deveria já conter o diff da fase 1')

  // Uma edição que chega DEPOIS de aoFaseOk(1) (ex.: a fase seguinte já
  // mexendo em código, enquanto o revisor da fase 1 ainda nem rodou) NÃO
  // pode vazar para dentro de fase-1.diff.
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1\nfase 2 (ainda não deveria estar aqui)\n', 'utf8')
  await esperar(20)
  const conteudoDepois = readFileSync(diff1, 'utf8')
  assert(!conteudoDepois.includes('fase 2'), 'o snapshot fase-1.diff não deveria mudar depois de gravado em aoFaseOk')

  await revisor.aguardarPendentes(2_000)
})

await verificar('(3c) parcial recebe só os blocos do diff dos arquivos tocados por ESTA fase (G.25 §15 item 2, rodada 4i item a)', async () => {
  // G.25 §15 item 2: ANTES desta rodada o pedido ao revisor levava
  // `diffAtual` inteiro — o ACUMULADO desde o início da atividade — e só
  // dizia "foque nestes arquivos". Na fase 5 do §15 (456 linhas
  // acumuladas) o parcial levou 159s, além dos 90s de espera. Este teste
  // prova que, com DOIS arquivos mudados no total mas só UM tocado por
  // cada fase, o pedido da fase 2 carrega o bloco de a.txt e NÃO o de
  // z.txt — mesmo `diffAtual` (o `git diff HEAD` real) continuando com os
  // dois, porque z.txt (mudado na fase 1) ainda não foi commitado.
  //
  // `z.txt` (não `b.txt`) de propósito: `git()` (arquiteta.ts) faz
  // `.trim()` no `git diff HEAD` cru, então o ÚLTIMO bloco de cada snapshot
  // perde a quebra de linha final. `z.txt` ordena DEPOIS de `a.txt` — segue
  // sendo o ÚLTIMO bloco tanto no snapshot da fase 1 (sozinho) quanto no da
  // fase 2 (depois de a.txt), então o `.trim()` afeta os dois do MESMO
  // jeito e o bloco bate byte a byte quando nada nele mudou. Se fosse
  // `a.txt` tocado na fase 1 e um arquivo posterior na fase 2, `a.txt`
  // deixaria de ser o último bloco entre um snapshot e outro e o teste
  // pegaria essa quebra de linha, não a régua do item (a).
  const { pastaProjeto, opts, atividades, pastaAtividade } = montarCenario()
  // z.txt JÁ rastreado desde antes da fase 1 começar — só assim a fase 1
  // consegue tocar nele sozinha sem precisar de `git add` no meio do teste.
  writeFileSync(join(pastaProjeto, 'z.txt'), 'linha original de z\n', 'utf8')
  git(pastaProjeto, ['add', 'z.txt'])
  git(pastaProjeto, ['commit', '-q', '-m', 'adiciona z.txt'])

  writeFileSync(join(pastaProjeto, 'z.txt'), 'linha original de z\nlinha nova da fase 1\n', 'utf8')
  const { rodar, chamadas } = rodarDublê(() => 'sem achados')
  const revisor = criarRevisorDeFundo(opts, atividades, rodar)

  revisor.aoFaseOk(1)
  await revisor.aguardarPendentes(15_000)
  assert(chamadas.length === 1, `esperava 1 chamada para a fase 1, veio ${chamadas.length}`)
  assert(chamadas[0].pedido.includes('linha nova da fase 1'), 'o pedido da fase 1 deveria conter o diff de z.txt')

  // Fase 2 só toca a.txt (o arquivo padrão do repositório de teste) — z.txt
  // segue com a mudança da fase 1 (ainda sem commit), então o snapshot
  // ACUMULADO (`diffAtual`/`fase-2.diff`) continua com os dois arquivos. O
  // PEDIDO ao revisor, porém, deve levar só o bloco de a.txt.
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nlinha nova da fase 2\n', 'utf8')
  revisor.aoFaseOk(2)
  await revisor.aguardarPendentes(15_000)
  assert(chamadas.length === 2, `esperava 2 chamadas no total, veio ${chamadas.length}`)

  const pedidoFase2 = chamadas[1].pedido
  assert(
    pedidoFase2.includes('diff --git a/a.txt b/a.txt') && pedidoFase2.includes('linha nova da fase 2'),
    'o pedido da fase 2 deveria conter o bloco do arquivo tocado (a.txt), com o conteúdo do diff'
  )
  assert(
    !pedidoFase2.includes('diff --git a/z.txt b/z.txt') && !pedidoFase2.includes('linha nova da fase 1'),
    'o pedido da fase 2 NÃO deveria conter o bloco de z.txt — só estava no snapshot anterior, já revisado na fase 1'
  )

  // O snapshot GRAVADO (`fases/fase-2.diff`) continua o ACUMULADO — só o
  // PEDIDO ao revisor ficou enxuto (`deltaDesdeUltimoParcial`/
  // `numerosComSnapshot` dependem do arquivo cheio).
  const diff2 = readFileSync(join(pastaAtividade, 'fases', 'fase-2.diff'), 'utf8')
  assert(
    diff2.includes('diff --git a/a.txt b/a.txt') && diff2.includes('diff --git a/z.txt b/z.txt'),
    'o snapshot gravado (fase-2.diff) deveria continuar com os DOIS arquivos (o acumulado), diferente do pedido'
  )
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

// --- G.25 §13 (rodada 4g, item 1) — fase pendente bloqueia a síntese ---

await verificar(
  '(12a) fase em andamento ⇒ sem síntese (estadoDesdeUltimoFinal marca "pendente", podeSintetizarFinal nega)',
  async () => {
    const { pastaProjeto, opts, atividades } = montarCenario()
    writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1\n', 'utf8')
    const { rodar } = rodarDublê(() => 'sem achados', { atraso: 150 })
    const revisor = criarRevisorDeFundo(opts, atividades, rodar)

    revisor.aoFaseOk(1) // dispara — ainda rodando (150ms de atraso no dublê)
    // SEM esperar: o parcial da fase 1 está "em andamento" agora — é
    // exatamente o cenário do §13 (achado 1): a síntese não pode decidir
    // ANTES de esperar por isto.
    const estado = revisor.estadoDesdeUltimoFinal()
    assert(
      JSON.stringify(estado.resultados) === JSON.stringify(['pendente']),
      `esperava ['pendente'] com a fase 1 ainda rodando, veio ${JSON.stringify(estado.resultados)}`
    )
    assert(
      podeSintetizarFinal(estado.resultados, estado.achadosAltaGravidade) === false,
      'com uma fase pendente, podeSintetizarFinal deveria negar a síntese'
    )

    await revisor.aguardarPendentes(2_000) // limpa a fila antes do próximo teste
  }
)

await verificar(
  '(12b) fase marcada ok sem resultado ⇒ pendente ⇒ sem síntese (fase ainda na FILA, nem começou a processar)',
  async () => {
    const { pastaProjeto, opts, atividades } = montarCenario()
    writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1\n', 'utf8')
    const { rodar } = rodarDublê(() => 'sem achados', { atraso: 200 })
    const revisor = criarRevisorDeFundo(opts, atividades, rodar)

    revisor.aoFaseOk(1) // começa a processar (200ms de atraso no dublê)
    writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1\nfase 2\n', 'utf8')
    revisor.aoFaseOk(2) // a Arquiteta já marcou "ok" — mas só ENTRA NA FILA, a 1 ainda está rodando

    // A fase 2 nunca teve sessão de revisor nenhuma — sem entrada em
    // resultadoDesdeUltimoFinal — mas `aoFaseOk` já a registrou como
    // "marcada ok desde o último final".
    const estado = revisor.estadoDesdeUltimoFinal()
    assert(estado.numeros.includes(2), 'a fase 2 deveria aparecer no conjunto desde o último final')
    const iDaFase2 = estado.numeros.indexOf(2)
    assert(
      estado.resultados[iDaFase2] === 'pendente',
      `a fase 2 (marcada ok, sem resultado) deveria ser 'pendente', veio ${estado.resultados[iDaFase2]}`
    )
    assert(
      podeSintetizarFinal(estado.resultados, estado.achadosAltaGravidade) === false,
      'com a fase 2 pendente (na fila, sem resultado), podeSintetizarFinal deveria negar a síntese'
    )

    await revisor.aguardarPendentes(2_000)
  }
)

// --- G.25 §13 (rodada 4g, item 3) — síntese só com fases desde o último final ---

await verificar(
  '(12c) síntese só com fases desde o último final — lerAchadosDeFundo(pasta, numeros) filtra o que estadoDesdeUltimoFinal conhece',
  async () => {
    const { pastaProjeto, opts, atividades, pastaAtividade } = montarCenario()
    writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1\n', 'utf8')
    let vez = 0
    const { rodar } = rodarDublê(() => {
      vez++
      return vez === 1 ? '- [corrige] a.txt:1 achado da fase 1' : '- [corrige] a.txt:2 achado da fase 3'
    })
    const revisor = criarRevisorDeFundo(opts, atividades, rodar)

    revisor.aoFaseOk(1)
    await revisor.aguardarPendentes(5_000)
    // Um final "de verdade" aconteceu aqui — reseta a fronteira, como
    // `revisar_mudanca` faz com `marcarFinalConcluido` depois de qualquer final.
    revisor.marcarFinalConcluido()

    writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase 1\nfase 3\n', 'utf8')
    revisor.aoFaseOk(3)
    await revisor.aguardarPendentes(5_000)

    const estado = revisor.estadoDesdeUltimoFinal()
    assert(
      JSON.stringify(estado.numeros) === JSON.stringify([3]),
      `esperava só a fase 3 desde o último final, veio ${JSON.stringify(estado.numeros)}`
    )

    const todos = lerAchadosDeFundo(pastaAtividade)
    assert(
      todos.includes('achado da fase 1') && todos.includes('achado da fase 3'),
      'sem filtro, lerAchadosDeFundo deveria trazer os achados das DUAS fases (o final REAL continua lendo tudo)'
    )

    const soDesdeUltimoFinal = lerAchadosDeFundo(pastaAtividade, new Set(estado.numeros))
    assert(
      !soDesdeUltimoFinal.includes('achado da fase 1'),
      'com o filtro das fases desde o último final, o achado da fase 1 (já julgado no final anterior) não deveria reaparecer'
    )
    assert(
      soDesdeUltimoFinal.includes('achado da fase 3'),
      'o achado da fase 3 (desde o último final) deveria continuar aparecendo'
    )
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

await verificar(
  '(16b) agruparAchadosPorNivel: "nota" (linha sem marcador) não entra em bloqueia/corrige/nit, só a contagem aparece',
  () => {
    const achados = [
      { fase: 1, arquivo: 'a.ts', linha: 1, texto: 'a.ts:1 quebra o cálculo', gravidade: 'bloqueia' },
      { fase: 1, arquivo: null, linha: null, texto: 'Vi: a ordem título→etiquetas bate com o previsto', gravidade: 'nota' },
      { fase: 1, arquivo: null, linha: null, texto: 'não consegui verificar bin/tarefa.js', gravidade: 'nota' }
    ]
    const { instrucao, nits } = agruparAchadosPorNivel(achados)
    assert(instrucao.includes('a.ts:1 quebra o cálculo'), 'bloqueia deveria continuar aparecendo na instrução')
    assert(!instrucao.includes('a ordem título'), 'o TEXTO da nota não deveria aparecer na instrução, só a contagem')
    assert(!instrucao.includes('não consegui verificar'), 'o TEXTO da segunda nota também não deveria aparecer')
    assert(/2 nota\(s\)/.test(instrucao), `a instrução deveria citar a contagem de notas (2), veio "${instrucao}"`)
    assert(nits.length === 0, 'nota não é nit — não deveria ir para o array de nits')
  }
)

await verificar('(17) agruparAchadosPorNivel: sem achado nenhum, instrução vazia e nits vazio', () => {
  const { instrucao, nits } = agruparAchadosPorNivel([])
  assert(instrucao === '', `esperava instrução vazia, veio "${instrucao}"`)
  assert(nits.length === 0, 'esperava nits vazio')
})


// --- Decisão do Jean (2026-10-24): o ponto de parada ---

await verificar('(18a) [endurece] é um marcador de nível: extrairAchados e contarMarcadoresDeNivel o reconhecem, com o Risco no texto', () => {
  const veredito = [
    '- [endurece] src/busca.ts:88 duas buscas em menos de 50 ms podem se cruzar. Risco: raro; mostra o cliente errado por 1 s; janela de 50 ms',
    '- [corrige] src/busca.ts:10 falta teste do caso vazio. Risco: comum; regressão silenciosa',
    '- [nit] src/busca.ts:12 nome de variável',
    '- Vi: o resto do módulo, que a atividade não tocou'
  ].join('\n')
  const achados = extrairAchados(veredito, 1)
  assert(achados[0].gravidade === 'endurece', `o primeiro deveria ser endurece, veio ${achados[0].gravidade}`)
  assert(achados[0].texto.startsWith('src/busca.ts:88') && achados[0].texto.includes('Risco:'), 'o marcador sai do texto e o Risco fica')
  assert(achados[0].arquivo === 'src/busca.ts' && achados[0].linha === 88, 'arquivo:linha continuam sendo extraídos')
  const contagem = contarMarcadoresDeNivel(veredito)
  assert(
    contagem.bloqueia === 0 && contagem.corrige === 1 && contagem.endurece === 1 && contagem.nit === 1 && contagem.nota === 1,
    `contagem esperada {0,1,1,1,1}, veio ${JSON.stringify(contagem)}`
  )
  assert(contarMarcadoresDeNivel('- [ENDURECE] x.ts:1 caixa alta também vale').endurece === 1, 'o marcador não diferencia maiúscula')
})

await verificar('(18b) agruparAchadosPorNivel: endurece sai num array próprio, não entra na pergunta nem nos abertos do final', () => {
  const achados = [
    { fase: 1, arquivo: 'a.ts', linha: 1, texto: 'a.ts:1 quebra o cálculo. Risco: comum; perde dado', gravidade: 'bloqueia' },
    { fase: 1, arquivo: 'b.ts', linha: 2, texto: 'b.ts:2 corrida de 50 ms. Risco: raro; nome errado por 1 s; janela de 50 ms', gravidade: 'endurece' },
    { fase: 1, arquivo: 'c.ts', linha: 3, texto: 'c.ts:3 nome ruim', gravidade: 'nit' }
  ]
  const { instrucao, nits, endurecimentos } = agruparAchadosPorNivel(achados)
  assert(endurecimentos.length === 1 && endurecimentos[0].startsWith('b.ts:2'), `endurecimentos deveria trazer só o texto do endurece, veio ${JSON.stringify(endurecimentos)}`)
  assert(nits.length === 1 && nits[0] === 'c.ts:3 nome ruim', 'o nit continua separado')
  assert(!instrucao.includes('corrida de 50 ms'), 'o TEXTO do endurece não entra na instrução (só a contagem)')
  assert(/\[endurece\]\s*\(1\)/.test(instrucao), 'a instrução cita a contagem de endurece')
  assert(instrucao.includes('Endurecimento (para depois)'), 'a instrução diz onde ficou registrado')
  assert(instrucao.includes('concluir_atividade'), 'a instrução manda citar a contagem no resultado do concluir_atividade')
  // Só endurece: nenhuma pergunta ao Jean.
  const soEndurece = agruparAchadosPorNivel([achados[1]])
  assert(!soEndurece.instrucao.includes('perguntar_ao_jean'), 'achado só endurece não gera pergunta ao Jean')
  assert(!soEndurece.instrucao.includes('Atacar agora') && !soEndurece.instrucao.includes('Parar aqui'), 'achado só endurece não oferece opção nenhuma')
})

await verificar('(18c) profundidade 0: pergunta com "Atacar agora" e "Deixar para depois", sem "Parar aqui", com o Risco de cada achado', () => {
  const achados = [
    { fase: 1, arquivo: 'a.ts', linha: 1, texto: 'a.ts:1 quebra o cálculo. Risco: comum; perde dado', gravidade: 'bloqueia' },
    { fase: 1, arquivo: 'b.ts', linha: 2, texto: 'b.ts:2 abaixo do padrão. Risco: comum; nenhum dano', gravidade: 'corrige' }
  ]
  const { instrucao } = agruparAchadosPorNivel(achados, 0)
  assert(instrucao.includes('"Atacar agora"') && instrucao.includes('"Deixar para depois"'), 'os dois rótulos exatos')
  assert(!instrucao.includes('Parar aqui'), 'profundidade 0 não oferece "Parar aqui"')
  assert(!instrucao.includes('Esta cadeia já tem'), 'profundidade 0 não fala de cadeia')
  assert(instrucao.includes('Risco: comum; perde dado') && instrucao.includes('Risco: comum; nenhum dano'), 'cada achado chega com o Risco dele')
  assert(instrucao.includes('Nunca ofereça "corrigir antes de fechar esta atividade"'), 'proíbe oferecer corrigir antes de fechar')
  assert(instrucao.includes('pule hook, teste ou verificação'), 'proíbe opção que pule hook, teste ou verificação')
  // O default do parâmetro é a profundidade 0.
  assert(agruparAchadosPorNivel(achados).instrucao === instrucao, 'sem o argumento, vale profundidade 0')
})

await verificar('(18d) profundidade >= 1: "Parar aqui" primeiro e recomendada, "Atacar agora" depois, com a contagem da cadeia', () => {
  const achados = [{ fase: 1, arquivo: 'a.ts', linha: 1, texto: 'a.ts:1 abaixo do padrão. Risco: raro; nenhum dano', gravidade: 'corrige' }]
  const um = agruparAchadosPorNivel(achados, 1).instrucao
  assert(um.includes('Esta cadeia já tem 1 atividade nascida de achado'), `esperava a contagem 1 no singular, veio: ${um}`)
  assert(um.indexOf('"Parar aqui"') > -1 && um.indexOf('"Parar aqui"') < um.indexOf('"Atacar agora"'), '"Parar aqui" vem antes de "Atacar agora"')
  assert(!um.includes('"Deixar para depois"'), 'a opção "Deixar para depois" some: "Parar aqui" a substitui')
  assert(um.includes('a primeira e a recomendada, a menos que haja [bloqueia] que quebre o objetivo da SPEC ou um fluxo comum'), 'a recomendação e a exceção do bloqueia')
  assert(um.includes('SEM assumir'), '"Parar aqui" é registrar SEM assumir')
  assert(um.includes('Risco') && um.includes('pule hook, teste ou verificação') && um.includes('Nunca ofereça "corrigir antes de fechar esta atividade"'), 'as proibições valem nos dois casos')
  const tres = agruparAchadosPorNivel(achados, 3).instrucao
  assert(tres.includes('Esta cadeia já tem 3 atividades nascidas de achado'), 'a contagem 3 no plural')
  // O mesmo texto serve ao guard do concluir_atividade (sem saber se há bloqueia).
  const guard = textoDaPerguntaDosAchados(2)
  assert(guard.includes('Parar aqui') && guard.includes('Esta cadeia já tem 2 atividades nascidas de achado'), 'o guard do concluir usa os mesmos rótulos')
  assert(!textoDaPerguntaDosAchados(0).includes('Parar aqui'), 'e, na profundidade 0, os mesmos de sempre')
})

await verificar('(18e) contarAncestrais: cadeia de 0, 1 e 3 degraus, e ciclo', () => {
  const mapa = { d: 'c', c: 'b', b: 'a' }
  const origemDe = (slug) => mapa[slug]
  assert(contarAncestrais('x', undefined, origemDe) === 0, 'sem origem direta: 0')
  assert(contarAncestrais('x', 'a', origemDe) === 1, 'origem "a" sem pai: 1')
  assert(contarAncestrais('x', 'b', origemDe) === 2, 'b -> a: 2 ancestrais')
  assert(contarAncestrais('x', 'c', origemDe) === 3, 'c -> b -> a: 3 ancestrais')
  assert(contarAncestrais('x', 'd', origemDe) === 4, 'd -> c -> b -> a: 4 ancestrais')
  // Origem cuja pasta não dá para ler ainda conta como um degrau (a ativa diz que nasceu dela).
  assert(contarAncestrais('x', 'sumida', () => undefined) === 1, 'origem ilegível conta 1')
  // Ciclo: a nasceu de b, b nasceu de a; a ativa é "a".
  assert(contarAncestrais('a', 'b', (s) => (s === 'b' ? 'a' : s === 'a' ? 'b' : undefined)) === 1, 'ciclo que volta à própria ativa para em 1')
  // Ciclo que não passa pela ativa: b -> c -> b -> ... nunca pode rodar para sempre.
  assert(contarAncestrais('x', 'b', (s) => (s === 'b' ? 'c' : 'b')) === 2, 'ciclo entre dois ancestrais para em 2')
  // Cadeia sem fim (cada slug tem um pai novo): o limite segura.
  let n = 0
  assert(contarAncestrais('x', 's0', () => `s${++n}`) === 20, 'o teto de 20 segura uma cadeia sem fim')
  assert(contarAncestrais('x', 's0', () => `s${++n}`, 5) === 5, 'e o limite é um parâmetro')
})

await verificar('(18f) AtividadeService: profundidadeDaCadeia segue origem.slug por atividades/ e backlog/; registrarEndurecimento grava a seção própria', () => {
  const home = mkdtempSync(join(tmpdir(), 'cadeia-'))
  const projeto = { apelido: 'teste', pasta: join(home, 'proj') }
  mkdirSync(projeto.pasta, { recursive: true })
  const grava = (raiz, slug, extra) => {
    const pasta = join(home, raiz, slug)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ slug, apelido: 'teste', titulo: slug, objetivo: 'x', estado: 'concluida', fases: [], custoFasesUsd: 0, pasta, ...extra }), 'utf8')
    return pasta
  }
  const vinculo = (slug) => ({ slug, titulo: slug, motivo: 'achado', em: '2026-10-24' })
  const svc = new AtividadeService({ home, projeto, aoMudar: () => {} })
  assert(svc.profundidadeDaCadeia() === 0, 'sem atividade ativa: 0')
  grava('backlog', 'raiz')
  grava('backlog', 'filha', { origem: vinculo('raiz') })
  grava('atividades', 'neta', { estado: 'spec', origem: vinculo('filha') })
  assert(svc.obterAtiva()?.slug === 'neta', 'a neta é a ativa')
  assert(svc.profundidadeDaCadeia() === 2, `neta -> filha (backlog) -> raiz (backlog): 2, veio ${svc.profundidadeDaCadeia()}`)
  // Ciclo gravado à mão: a raiz diz que nasceu da neta.
  writeFileSync(join(home, 'backlog', 'raiz', 'atividade.json'), JSON.stringify({ slug: 'raiz', apelido: 'teste', titulo: 'raiz', estado: 'concluida', fases: [], custoFasesUsd: 0, pasta: join(home, 'backlog', 'raiz'), origem: vinculo('neta') }), 'utf8')
  assert(svc.profundidadeDaCadeia() === 2, 'com ciclo, para ao voltar à ativa')

  const g = svc.registrarEndurecimento(['b.ts:2 corrida de 50 ms. Risco: raro; nome errado por 1 s; janela de 50 ms'])
  assert(g.ok && g.total === 1, `gravou 1: ${JSON.stringify(g)}`)
  const review = readFileSync(join(home, 'atividades', 'neta', 'REVIEW.md'), 'utf8')
  assert(review.includes('## Endurecimento (para depois)') && review.includes('b.ts:2 corrida de 50 ms'), `REVIEW.md sem a seção: ${review}`)
  assert(!review.includes('Polimento'), 'não mistura com a seção de nits')
  assert(svc.obterAtiva().endurecimentosGuardados === 1, 'a contagem fica no atividade.json')
  assert(svc.obterAtiva().achadosDoFinalAbertos === undefined, 'endurece não entra nos achados abertos do final: não segura o concluir')
  assert(svc.registrarEndurecimento([]).total === 0, '[] não grava nada')
})

await verificar('(18g) deveForcarSinteseNoTerceiroFinal: fase de documentação acrescentada depois do primeiro final não aciona a régua', () => {
  const depois = '2026-09-14T12:00:00.000Z'
  assert(
    deveForcarSinteseNoTerceiroFinal(2, '2026-09-14T10:00:00.000Z', [{ acrescentadaEm: depois, documentacao: true }]) === false,
    'só documentação depois do final: a régua não se aplica'
  )
  assert(
    deveForcarSinteseNoTerceiroFinal(2, '2026-09-14T10:00:00.000Z', [{ acrescentadaEm: depois, documentacao: true }, { acrescentadaEm: depois }]) === true,
    'com uma fase de código junto, continua forçando'
  )
})

await verificar('(18h) deveForcarSinteseNoTerceiroFinal: fase so_comentario acrescentada depois do primeiro final também não aciona a régua', () => {
  const depois = '2026-09-14T12:00:00.000Z'
  assert(
    deveForcarSinteseNoTerceiroFinal(2, '2026-09-14T10:00:00.000Z', [{ acrescentadaEm: depois, so_comentario: true }]) === false,
    'só so_comentario depois do final: a régua não se aplica'
  )
  assert(
    deveForcarSinteseNoTerceiroFinal(2, '2026-09-14T10:00:00.000Z', [{ acrescentadaEm: depois, so_comentario: true }, { acrescentadaEm: depois, documentacao: true }]) === false,
    'so_comentario + documentação: a régua continua parada'
  )
  assert(
    deveForcarSinteseNoTerceiroFinal(2, '2026-09-14T10:00:00.000Z', [{ acrescentadaEm: depois, so_comentario: true }, { acrescentadaEm: depois }]) === true,
    'com uma fase de código junto, continua forçando'
  )
})

await verificar('(18i) textoDaPerguntaDosAchados: traz a exceção do achado só de comentário nas duas profundidades, sem tirar as proibições', () => {
  for (const p of [0, 1, 3]) {
    const t = textoDaPerguntaDosAchados(p)
    assert(t.includes('so_comentario') && t.includes('sem perguntar ao Jean') && t.includes('ANTES de concluir'), 'a exceção só-comentário (profundidade ' + p + ')')
    assert(t.includes('Nunca ofereça "corrigir antes de fechar esta atividade"'), 'a proibição continua (profundidade ' + p + ')')
  }
  const achados = [{ fase: 1, arquivo: 'a.ts', linha: 1, texto: 'a.ts:1 comentário errado. Risco: raro; nenhum dano', gravidade: 'corrige' }]
  assert(agruparAchadosPorNivel(achados, 0).instrucao.includes('so_comentario'), 'e a instrução do revisar_mudanca a carrega')
})

// --- conferirSoComentario (puro): a garantia por máquina da fase so_comentario ---
const diffDe = (arquivo, linhas) =>
  ['diff --git a/' + arquivo + ' b/' + arquivo, 'index 111..222 100644', '--- a/' + arquivo, '+++ b/' + arquivo, '@@ -1,3 +1,3 @@', ...linhas].join('\n') + '\n'

await verificar('(19a) conferirSoComentario: só comentário (TS/JS, PHP # e /** */) e linhas em branco passam', () => {
  const antes = ''
  const depois = diffDe('app/Servico.php', [
    ' <?php',
    '-    // fase 1 desta atividade',
    '+    // a atividade mudou o cálculo do prazo',
    '+',
    '+    # nota em estilo shell',
    '+    /**',
    '+     * Calcula o prazo.',
    '+     *',
    '+     */',
    '+    /* uma linha só */',
    '-   '
  ])
  const r = conferirSoComentario(antes, depois)
  assert(r.ok && r.ofensoras.length === 0, 'esperava ok, veio: ' + JSON.stringify(r.ofensoras))
})

await verificar('(19b) conferirSoComentario: uma linha de código é ofensora, com arquivo e sinal; comentário no fim da linha de código também', () => {
  const depois = diffDe('src/a.ts', [
    ' const x = 1',
    '+// ajuste do comentário',
    '-  if (a > 1) return',
    '+  if (a > 2) return',
    '+  foo() // comentário no fim não faz a linha ser comentário'
  ])
  const r = conferirSoComentario('', depois)
  assert(!r.ok, 'não pode passar')
  const linhas = r.ofensoras.map((o) => o.arquivo + ' ' + o.linha).sort()
  assert(
    JSON.stringify(linhas) === JSON.stringify(['src/a.ts +  foo() // comentário no fim não faz a linha ser comentário', 'src/a.ts +  if (a > 2) return', 'src/a.ts -  if (a > 1) return']),
    'ofensoras: ' + JSON.stringify(linhas)
  )
})

await verificar('(19c) conferirSoComentario: compara com o diff de ANTES da fase — o código que a atividade já tinha mudado não conta, o que a fase mudou sim', () => {
  const antes = diffDe('src/a.ts', ['+const novo = 1', '+// fase 1 desta atividade'])
  const soComentario = diffDe('src/a.ts', ['+const novo = 1', '+// a função nasceu nesta atividade'])
  assert(conferirSoComentario(antes, soComentario).ok, 'reescrever o comentário que a atividade escreveu: ok')
  assert(conferirSoComentario(antes, antes).ok, 'fase que não mudou nada: ok')
  const mexeuNoCodigo = diffDe('src/a.ts', ['+const novo = 2', '+// a função nasceu nesta atividade'])
  const r = conferirSoComentario(antes, mexeuNoCodigo)
  assert(!r.ok && r.ofensoras.some((o) => o.linha === '+const novo = 2') && r.ofensoras.some((o) => o.linha === '+const novo = 1'), 'trocou o código: ' + JSON.stringify(r.ofensoras))
  const desfez = diffDe('src/a.ts', ['+// fase 1 desta atividade'])
  assert(!conferirSoComentario(antes, desfez).ok, 'sumir com uma linha de código que a atividade tinha escrito também é mudança de código')
})

await verificar('(19d) conferirSoComentario: bordas — código depois do fechamento do bloco, atributo PHP #[, arquivo novo, binário, modo', () => {
  assert(!conferirSoComentario('', diffDe('a.ts', ['+/* x */ chamada()'])).ok, 'código depois de */ na mesma linha não é comentário')
  assert(conferirSoComentario('', diffDe('a.ts', ['+/* x */ // y'])).ok, 'comentário depois de */ é comentário')
  assert(!conferirSoComentario('', diffDe('a.php', ['+#[Route("/x")]'])).ok, 'atributo do PHP 8 é código')
  assert(!conferirSoComentario('', diffDe('a.ts', ['+*ptr = 1'])).ok, '* colado no identificador é código')
  const novoArquivo = 'diff --git a/n.ts b/n.ts\nnew file mode 100644\nindex 000..111\n--- /dev/null\n+++ b/n.ts\n@@ -0,0 +1 @@\n+// só um comentário\n'
  assert(!conferirSoComentario('', novoArquivo).ok, 'criar arquivo não é ajuste de comentário')
  assert(conferirSoComentario(novoArquivo, novoArquivo).ok, 'mas o arquivo que já existia antes da fase não conta')
  assert(!conferirSoComentario('', 'diff --git a/i.png b/i.png\nindex 1..2 100644\nBinary files a/i.png and b/i.png differ\n').ok, 'binário muda')
  assert(!conferirSoComentario('', 'diff --git a/s.sh b/s.sh\nold mode 100644\nnew mode 100755\n').ok, 'mudança de modo muda')
  assert(conferirSoComentario('', '').ok, 'diff vazio: nada mudou')
})

// --- 25/10, sobras: a síntese forçada não fecha com parcial pendente ---

await verificar('(20a) esperarParcialPendenteDaSintese: parcial ainda rodando depois do teto curto => devolve a fase como pendente (a síntese NÃO pode fechar)', async () => {
  const { pastaProjeto, opts, atividades } = montarCenario()
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase lenta\n', 'utf8')
  const { rodar } = rodarDublê(() => 'sem achados', { atraso: 600 })
  const revisor = criarRevisorDeFundo(opts, atividades, rodar)
  revisor.aoFaseOk(1)
  // O que o handler já fazia antes: a primeira espera (aqui 50ms) estoura e a fase segue 'pendente'.
  assert((await revisor.aguardarPendentes(50)) === false, 'a primeira espera deveria estourar')
  const r = await esperarParcialPendenteDaSintese(revisor, 50)
  assert(JSON.stringify(r.pendentes) === '[1]', `esperava a fase 1 pendente, veio ${JSON.stringify(r.pendentes)}`)
  assert(!podeSintetizarFinal(r.estado.resultados, r.estado.achadosAltaGravidade), 'com a fase pendente a síntese normal também não pode fechar')
  await revisor.aguardarPendentes(5_000) // deixa o dublê acabar antes do próximo caso
})

await verificar('(20b) esperarParcialPendenteDaSintese: com folga, ESPERA o parcial terminar e devolve o estado já concluído (nada pendente)', async () => {
  const { pastaProjeto, opts, atividades } = montarCenario()
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nfase lenta\n', 'utf8')
  const { rodar } = rodarDublê(() => '- [corrige] a.txt:2 falta teste', { atraso: 300 })
  const revisor = criarRevisorDeFundo(opts, atividades, rodar)
  revisor.aoFaseOk(1)
  assert((await revisor.aguardarPendentes(50)) === false, 'a primeira espera deveria estourar')
  const r = await esperarParcialPendenteDaSintese(revisor, 5_000)
  assert(r.pendentes.length === 0, `o parcial terminou dentro da folga, não deveria sobrar pendente: ${JSON.stringify(r.pendentes)}`)
  assert(r.estado.resultados[0] === 'concluido', `esperava 'concluido', veio ${r.estado.resultados[0]}`)
  assert(podeSintetizarFinal(r.estado.resultados, r.estado.achadosAltaGravidade), 'agora a síntese tem o parcial para sintetizar')
})

await verificar('(20d) segurarConclusaoAteNovoFinal: o final recusado não se contorna concluindo direto; só um final gravado solta a conclusão', async () => {
  const { atividades, pastaAtividade } = montarCenario()
  assert(atividades.segurarConclusaoAteNovoFinal(7, 'x') === false, 'fora de "executando" a marca não vale')
  const arq = join(pastaAtividade, 'atividade.json')
  writeFileSync(arq, JSON.stringify({ ...JSON.parse(readFileSync(arq, 'utf8')), estado: 'executando' }, null, 2))
  assert(atividades.impedimentoParaConcluir('sem nada a commitar') === null, 'antes da marca nada impede a conclusão')
  assert(atividades.segurarConclusaoAteNovoFinal(7, 'o parcial da fase 7 ainda não terminou e a síntese dos parciais não o leu.') === true, 'em execução, a marca grava')
  const impedimento = atividades.impedimentoParaConcluir('sem nada a commitar')
  assert(typeof impedimento === 'string' && impedimento.includes('ainda não cobre a fase 7') && !impedimento.includes('reaberta'), `o impedimento deveria falar do parcial, não de fase reaberta: ${impedimento}`)
  atividades.registrarReview('final', undefined, 'veredito do final de verdade')
  assert(atividades.impedimentoParaConcluir('sem nada a commitar') === null, 'um final gravado solta a conclusão')
})

await verificar('(20c) esperarParcialPendenteDaSintese: sem nada pendente devolve na hora, sem esperar', async () => {
  const { opts, atividades } = montarCenario()
  const revisor = criarRevisorDeFundo(opts, atividades, rodarDublê(() => 'x').rodar)
  const antes = Date.now()
  const r = await esperarParcialPendenteDaSintese(revisor, 5_000)
  assert(r.pendentes.length === 0 && Date.now() - antes < 500, 'nada pendente: não deveria esperar')
})

// --- 26/10 (REIN): achado do review final que JÁ foi resolvido na atividade não pede sub-atividade vazia ---

/** Monta a atividade no estado de "depois do review final": fases já gravadas à mão e o carimbo do último final. */
function cenarioDeAchados({ fases, achados }) {
  const c = montarCenario()
  const arq = join(c.pastaAtividade, 'atividade.json')
  const a = JSON.parse(readFileSync(arq, 'utf8'))
  writeFileSync(
    arq,
    JSON.stringify({ ...a, estado: 'executando', primeiroReviewFinalEm: T_FINAL, ultimoReviewFinalEm: T_FINAL, fases, achadosDoFinal: achados, achadosDoFinalAbertos: achados.length }, null, 2)
  )
  return { ...c, ler: () => JSON.parse(readFileSync(arq, 'utf8')) }
}
const T_FINAL = '2026-10-26T04:00:00.000Z'
const DEPOIS = '2026-10-26T04:20:00.000Z'
const ANTES = '2026-10-26T03:00:00.000Z'
const faseBase = (numero, extra) => ({ numero, nome: 'f' + numero, instrucao: 'x', teste: 'y', estado: 'ok', tentativa: 1, ...extra })
const ARQ_REAL = 'Ctrle7Web/src/router/semSessao.ts'
const achado = (texto, arquivo = ARQ_REAL, linha = 83) => ({ arquivo, linha, texto })

await verificar('(21a) comentário corrigido por fase so_comentario DEPOIS do final: baixa sozinha (o caso da fase 7 de 26/10); código, outro arquivo e fase ANTERIOR ao final não', () => {
  const { atividades, ler } = cenarioDeAchados({
    fases: [
      faseBase(7, { so_comentario: true, acrescentadaEm: DEPOIS, arquivosDeComentario: ['Ctrle7Web/src/router/semSessao.ts'] }),
      faseBase(8, { so_comentario: true, acrescentadaEm: ANTES, arquivosDeComentario: ['Ctrle7Web/src/outro.ts'] })
    ],
    achados: [
      achado('[corrige] comentário em semSessao.ts:83-87 com justificativa não comprovada ("reabriria a sessão")'),
      achado('[corrige] a condição do guard está invertida', ARQ_REAL, 90),
      achado('[corrige] comentário desatualizado em outro.ts', 'Ctrle7Web/src/outro.ts', 5),
      achado('[corrige] comentário sem arquivo citado', null, null)
    ]
  })
  assert(atividades.obterAtiva().achadosDoFinalAbertos === 4, 'começa com 4 em aberto')
  assert(atividades.resolverAchadosDeComentario() === 1, 'só o de comentário no arquivo que a fase 7 mudou baixa')
  const a = ler()
  assert(a.achadosDoFinalAbertos === 3, 'sobram 3 em aberto: ' + a.achadosDoFinalAbertos)
  assert(a.achadosDoFinal[0].resolvido?.automatico === true && a.achadosDoFinal[0].resolvido.como.includes('fase 7'), 'o de comentário cita a fase 7')
  assert(!a.achadosDoFinal[1].resolvido, 'achado de código no MESMO arquivo continua aberto (o texto não fala de comentário)')
  assert(!a.achadosDoFinal[2].resolvido, 'a fase que veio ANTES do review final não vale')
  assert(!a.achadosDoFinal[3].resolvido, 'sem arquivo não há como cruzar com o que a fase mudou')
  assert(atividades.resolverAchadosDeComentario() === 0, 'idempotente')
})

await verificar('(21b) resolverAchadosDoFinal: exige a prova (fase certa depois do final, ou arquivo que existe); código não tem tipo; tudo ou nada', () => {
  const { atividades, pastaAtividade, ler } = cenarioDeAchados({
    fases: [
      faseBase(3, { acrescentadaEm: ANTES, evidencia: 'medi o 404' }),
      faseBase(7, { so_comentario: true, acrescentadaEm: DEPOIS }),
      faseBase(8, { documentacao: true, acrescentadaEm: DEPOIS }),
      faseBase(9, { acrescentadaEm: DEPOIS, evidencia: 'medi o 404 de novo' }),
      faseBase(10, { so_comentario: true, acrescentadaEm: DEPOIS, estado: 'pendente' }),
      faseBase(11, { so_comentario: true, acrescentadaEm: DEPOIS, arquivosDeComentario: ['src/outro.ts'] })
    ],
    achados: [achado('[corrige] o .env 404 não foi medido', null, null), achado('[corrige] comentário errado em a.ts:3', 'a.ts', 3), achado('[corrige] falta teste em b.ts:9', 'b.ts', 9)]
  })
  const r = (itens) => atividades.resolverAchadosDoFinal(itens)
  assert(!r([{ achado: '1', tipo: 'evidencia', como: 'provas/env-404.txt' }]).ok, 'arquivo que não existe não vale')
  mkdirSync(join(pastaAtividade, 'provas'), { recursive: true })
  writeFileSync(join(pastaAtividade, 'provas', 'env-404.txt'), 'HTTP 404\n')
  assert(!r([{ achado: '1', tipo: 'evidencia', como: 'provas/../atividade.json' }]).ok, '".." não vale')
  assert(!r([{ achado: '1', tipo: 'evidencia', como: 'está em provas/' }]).ok, 'a pasta sozinha não prova nada')
  assert(!r([{ achado: '2', tipo: 'comentario', como: 'fase 99' }]).ok, 'fase que não existe não vale')
  assert(!r([{ achado: '2', tipo: 'comentario', como: 'fase 8' }]).ok, 'comentário pede fase so_comentario, não documentacao')
  assert(!r([{ achado: '2', tipo: 'comentario', como: 'fase 10' }]).ok, 'fase so_comentario que não fechou ok não vale')
  assert(!r([{ achado: '2', tipo: 'comentario', como: 'fase 3' }]).ok, 'fase de antes do review não vale')
  assert(!r([{ achado: '3', tipo: 'codigo', como: 'fase 7' }]).ok, 'achado de código não tem tipo: vai para atividade nova')
  assert(!r([{ achado: '3', tipo: 'comentario', como: 'fase 11' }]).ok, 'a fase de comentário mediu outro arquivo: não corrigiu o b.ts, mesmo o tipo sendo "comentario"')
  assert(!r([{ achado: '3', tipo: 'evidencia', como: 'fase 3' }]).ok, 'fase de antes do review não é evidência do que veio depois')
  assert(!r([{ achado: '7', tipo: 'evidencia', como: 'provas/env-404.txt' }]).ok, 'número que não existe')
  assert(!r([{ achado: '1', tipo: 'evidencia', como: 'provas/env-404.txt' }, { achado: '2', tipo: 'comentario', como: 'fase 99' }]).ok, 'um item ruim derruba o lote')
  assert(ler().achadosDoFinalAbertos === 3, 'nada baixou nas recusas')
  const ok = r([
    { achado: '1', tipo: 'evidencia', como: 'medido: provas/env-404.txt' },
    { achado: 'comentário errado em a.ts', tipo: 'comentario', como: 'a correção está na fase 7' }
  ])
  assert(ok.ok && ok.resolvidos.length === 2, JSON.stringify(ok))
  assert(ler().achadosDoFinalAbertos === 1 && atividades.achadosDoFinalEmAberto()[0].arquivo === 'b.ts', 'sobra só o de código')
  const dupla = r([{ achado: '1', tipo: 'evidencia', como: 'fase 9' }, { achado: '1', tipo: 'evidencia', como: 'fase 9' }])
  assert(!dupla.ok, 'o mesmo achado duas vezes recusa')
  assert(r([{ achado: '1', tipo: 'evidencia', como: 'fase 9 (a medição ficou na evidência dela)' }]).ok, 'fase ok depois do final com evidência registrada vale como evidência')
  assert(ler().achadosDoFinalAbertos === 0, 'zerou')
})

await verificar('(21c) registrarAchadosDoFinal: a lista guarda um a um; o número puro (legado) segue valendo; sem a lista, resolver baixa o contador', () => {
  const { atividades, ler } = cenarioDeAchados({ fases: [faseBase(9, { acrescentadaEm: DEPOIS, evidencia: 'medi' })], achados: [] })
  atividades.registrarAchadosDoFinal([{ arquivo: 'a.ts', linha: 1, texto: '[corrige] x' }, { arquivo: null, linha: null, texto: '[bloqueia] y' }])
  assert(ler().achadosDoFinalAbertos === 2 && ler().achadosDoFinal.length === 2, 'lista de 2')
  atividades.registrarAchadosDoFinal(3)
  assert(ler().achadosDoFinalAbertos === 3 && ler().achadosDoFinal === undefined, 'número puro: sem lista')
  assert(atividades.achadosDoFinalEmAberto().length === 3, 'três placeholders numerados')
  const r = atividades.resolverAchadosDoFinal([{ achado: '2', tipo: 'evidencia', como: 'fase 9' }])
  assert(r.ok && ler().achadosDoFinalAbertos === 2, 'sem lista só o contador cai')
})

console.log(
  falhou
    ? `\nFALHOU: ${falhou} caso(s)`
    : '\nOK: extração de achados, diff entre snapshots, fila serial, erro sem derrubar, e aguardarPendentes com teto — tudo bate.'
)
process.exit(falhou ? 1 : 0)
