#!/usr/bin/env node
/**
 * TESTE SECO do G.24 §3.C (docs/G24-ANALISE-DE-USO-E-UX.md §3.C, "o boletim
 * de entrega") — a parte que mora em `AtividadeService`
 * (`src/main/atividades.ts`): quem monta as quatro linhas do boletim que
 * `concluir_atividade` (arquiteta.ts) manda para `opts.avisar`.
 *
 * Seco: nenhum SSH, nenhuma sessão de modelo. Mesmo molde de
 * `testar-review-md.mjs` — `AtividadeService` é a classe que roda DENTRO da
 * VPS (etapa 8.4b); aqui ela roda contra uma pasta temporária de verdade em
 * disco (bundlada com esbuild), não um dublê.
 *
 * O que prova, em ordem:
 *  1. `concluir()` recusa quando `nao_confirmado` fica em branco — mesma lei
 *     de `consolidacao` (G.24 §3.C).
 *  2. `concluir()` devolve `boletim` com as QUATRO linhas certas, a partir de
 *     um plano com fases do plano aprovado, uma acrescentada pelo review
 *     (`acrescentarFases`) e uma refeita (uma tentativa que falhou antes de
 *     passar) — o exemplo do §3.C ("N aprovadas, M acrescentadas, K
 *     refeitas"). `pronto` ecoa o `resultado`; `naoConfirmado` ecoa o que foi
 *     dito; `custoTempo` soma fases+condução e leva a duração HH:MM.
 *  3. O `historico.md` da pasta arquivada grava a linha "Não confirmado:"
 *     (a autocrítica deixa de morar só solta no turno-fim).
 *  4. Compatibilidade: um plano de UMA fase, sem acréscimo nem retrabalho,
 *     fecha com "0 acrescentada(s)" e "0 refeita(s)" — a mesma régua de
 *     `deriva()`, nunca escondendo a ausência.
 *  5. `"nada"` é resposta legítima para `nao_confirmado` — mesma lei de
 *     `achados`/`consolidacao`.
 *  7. `boletim.nits` (G.27 §3): a linha OPCIONAL, "N nits guardados em
 *     REVIEW.md", só quando `registrarPolimento` já gravou algum nit nesta
 *     atividade — ausente quando `nitsGuardados` é zero, mesma régua de
 *     `boletim.producao`.
 *
 * Rode com `npm run test:boletim`.
 */
import { execFileSync } from 'node:child_process'
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { comSpecAprovada } from './apoio-spec-aprovada.mjs'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'boletim-'))

function bundlar(entrada, nome, externos = []) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: [...externos, ...EXTERNOS_DE_TESTE],
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const { AtividadeService } = await import(
  pathToFileURL(bundlar('src/main/atividades.ts', 'atividades')).href
)
// G.25 §9 (R4d, item 6) — `verificarProducaoAoConcluir` mora em arquiteta.ts,
// não em atividades.ts: é ELA que mede a linha curta do boletim
// (`producao`), a partir do que `concluir_atividade` recebe/valida. Bundle à
// parte, mesmo molde de `scripts/testar-review-fundo.mjs`.
// G.25 §10 item 5 (rodada 4d) também usa este bundle: `criarFerramentasArquiteta`,
// para provar que `boletim.criterios` chega até o `avisar()` de VERDADE — o
// bug estava em `concluir_atividade` (arquiteta.ts) remontando o boletim
// campo a campo e esquecendo `criterios`; `AtividadeService.boletim()`
// sozinho (o resto deste arquivo) sempre computou certo, então só um teste
// que passa pela ferramenta de verdade pega esta classe de defeito.
const { verificarProducaoAoConcluir, criarFerramentasArquiteta, observadorCru } = await import(
  pathToFileURL(bundlar('src/main/arquiteta.ts', 'arquiteta', ['@anthropic-ai/claude-agent-sdk', 'zod'])).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

/** Um `AtividadeService` de verdade, contra um `home`/projeto descartáveis — devolve os dois, para quem chama montar o caminho do backlog depois. */
function novoServico(apelido) {
  const home = mkdtempSync(join(dir, 'home-'))
  const pastaProjeto = join(dir, `projeto-${apelido}`)
  mkdirSync(join(pastaProjeto, '.IA'), { recursive: true })
  const svc = new AtividadeService({
    home,
    projeto: { apelido, pasta: pastaProjeto },
    aoMudar: () => {}
  })
  // docs/PLANO-GATE-SPEC.md: estes testes partem da SPEC já aprovada pelo Jean
  // (o gate tem teste próprio, scripts/testar-gate-spec.mjs) — antes de cada
  // plano, o mesmo `aprovarSpec` que o gate chama depois do ok dele.
  const definirFases = svc.definirFases.bind(svc)
  svc.definirFases = (...args) => {
    const a = svc.obterAtiva()
    if (a?.exigeOkSpec && !a.specAprovadaEm) svc.aprovarSpec('')
    return definirFases(...args)
  }
  return { svc, home }
}

/** Faz uma fase passar de "em-curso" a "ok", satisfazendo a trava da evidência (item 6, `Fase.observacoesNaTentativa`). */
function fecharFaseOk(svc, numero, instrucao) {
  svc.marcarFaseEmCurso(numero, instrucao)
  svc.registrarObservacao()
  const r = svc.marcarFase(numero, 'ok', 'saída da evidência, tudo certo', 'nada')
  if (!r.ok) throw new Error(`marcarFase(${numero}, 'ok') falhou: ${r.mensagem}`)
}

// =============================================================================
console.log('\n1. concluir() recusa nao_confirmado em branco')
// =============================================================================
{
  const { svc } = novoServico('branco')
  svc.iniciar('Atividade mínima', 'Objetivo qualquer, só para o teste.')
  svc.definirFases(
    [{ nome: 'Única fase', instrucao: 'faça a coisa', teste: 'a coisa está feita' }],
    'teste final com conteúdo suficiente',
    'critérios de aceite com conteúdo suficiente'
  )
  svc.aprovarPlano()
  fecharFaseOk(svc, 1, 'faça a coisa')

  const semNada = svc.concluir('Resultado qualquer, com conteúdo.', 'Nada a commitar.', '')
  ok(semNada.ok === false, `nao_confirmado vazio: recusado (${semNada.mensagem.slice(0, 50)}…)`)

  const soEspaco = svc.concluir('Resultado qualquer, com conteúdo.', 'Nada a commitar.', '   ')
  ok(soEspaco.ok === false, 'nao_confirmado só com espaço: recusado igual')
}

// =============================================================================
console.log('\n2. boletim com as quatro linhas — plano + acrescentada pelo review + refeita')
// =============================================================================
let homePrincipal
let slugPrincipal
{
  const { svc, home } = novoServico('laboratorio')
  homePrincipal = home
  const abertura = svc.iniciar('Corrige o cálculo do frete', 'O frete some quando o CEP tem hífen.')
  ok(abertura.ok, `atividade aberta: ${abertura.mensagem}`)
  slugPrincipal = abertura.atividade.slug

  const plano = svc.definirFases(
    [
      {
        nome: 'Normalizar o CEP',
        instrucao: 'tire o hífen antes do cálculo',
        teste: 'CEP com hífen calcula igual ao sem hífen'
      },
      {
        nome: 'Cobrir com teste',
        instrucao: 'acrescente o caso do hífen',
        teste: 'o caso novo passa'
      },
      {
        nome: 'Revisar o arredondamento',
        instrucao: 'confira o arredondamento final',
        teste: 'o valor bate com a tabela dos Correios'
      }
    ],
    'rodar a suíte inteira e conferir três CEPs com hífen à mão',
    'nenhum frete errado para CEP com ou sem hífen'
  )
  ok(plano.ok, `plano de 3 fases gravado: ${plano.mensagem}`)
  ok(svc.aprovarPlano().ok, 'plano aprovado — passou a "executando"')

  // Uma fase ACRESCENTADA pelo review (depois do gate) — 3 aprovadas, esta é
  // a 4ª: `acrescentadas(1) > aprovadas(3)` é falso, então não pede `revisao`.
  const acrescimo = svc.acrescentarFases(
    [
      {
        nome: 'Ajustar a mensagem de erro',
        instrucao: 'o review achou uma mensagem confusa',
        teste: 'a mensagem nova é clara'
      }
    ],
    'o review apontou uma mensagem de erro confusa no mesmo fluxo do frete'
  )
  ok(acrescimo.ok, `fase acrescentada pelo review: ${acrescimo.mensagem}`)

  // Fase 1: REFEITA — falha na 1ª tentativa, passa na 2ª.
  svc.marcarFaseEmCurso(1, 'tire o hífen antes do cálculo')
  svc.registrarObservacao()
  const falhou = svc.marcarFase(1, 'falhou', 'o hífen no meio do CEP ainda quebra', 'nada')
  ok(
    falhou.ok && falhou.mensagem.includes('tentativa 2'),
    `1ª tentativa da fase 1 falhou, reabriu: ${falhou.mensagem}`
  )
  fecharFaseOk(svc, 1, 'tire o hífen antes do cálculo, cobrindo hífen no meio também')

  // Fases 2, 3 (do plano aprovado) e 4 (acrescentada) — sem retrabalho.
  fecharFaseOk(svc, 2, 'acrescente o caso do hífen')
  fecharFaseOk(svc, 3, 'confira o arredondamento final')
  fecharFaseOk(svc, 4, 'o review achou uma mensagem confusa')

  svc.somarCusto(0.5)
  svc.somarCusto(0.25)
  svc.registrarCustoConducao(1.1)

  const r = svc.concluir(
    'O frete agora calcula certo com CEP com ou sem hífen.',
    'Commitei em mikoshi/corrige-frete: "corrige cálculo do frete com CEP hifenizado".',
    'Não confirmei o comportamento com CEP internacional — não apareceu nenhum caso nos dados de teste.'
  )
  ok(r.ok, `concluir() ok: ${r.mensagem.slice(0, 60)}…`)
  ok(!!r.boletim, 'concluir() devolveu boletim')

  if (r.boletim) {
    ok(
      r.boletim.pronto === 'O frete agora calcula certo com CEP com ou sem hífen.',
      `pronto ecoa o resultado, veio "${r.boletim.pronto}"`
    )
    ok(
      r.boletim.doPlano === '3 fase(s) aprovada(s), 1 acrescentada(s) pelo review, 1 refeita(s)',
      `doPlano com as três contas certas, veio "${r.boletim.doPlano}"`
    )
    ok(
      r.boletim.naoConfirmado ===
        'Não confirmei o comportamento com CEP internacional — não apareceu nenhum caso nos dados de teste.',
      `naoConfirmado ecoa o que foi dito, veio "${r.boletim.naoConfirmado}"`
    )
    ok(
      /^US\$ 1\.8500 \(fases US\$ 0\.7500 \+ condução US\$ 1\.1000\) em \d{2}:\d{2}$/.test(r.boletim.custoTempo),
      `custoTempo soma fases+condução e leva a duração HH:MM, veio "${r.boletim.custoTempo}"`
    )
  }

  // G.25 §11 (rodada 4e, achado 2 — "um custo só"): `concluir()` devolve os
  // TRÊS números crus, e são os MESMOS que foram gravados DE VERDADE em
  // `atividade.json` — antes desta rodada `custoTotalUsd` nunca chegava a
  // ser persistido (só existia como `const totalUsd` local), e o boletim
  // (0,75 + 1,10 = 1,85, conferido acima) e o arquivo divergiam.
  ok(r.custoFasesUsd === 0.75, `concluir() devolve custoFasesUsd=0.75, veio ${r.custoFasesUsd}`)
  ok(r.custoConducaoUsd === 1.1, `concluir() devolve custoConducaoUsd=1.1, veio ${r.custoConducaoUsd}`)
  ok(Math.abs((r.custoTotalUsd ?? 0) - 1.85) < 1e-9, `concluir() devolve custoTotalUsd=1.85, veio ${r.custoTotalUsd}`)

  if (slugPrincipal && homePrincipal) {
    const atividadeArquivada = JSON.parse(
      readFileSync(join(homePrincipal, 'backlog', slugPrincipal, 'atividade.json'), 'utf8')
    )
    ok(
      atividadeArquivada.custoFasesUsd === 0.75,
      `atividade.json (arquivada) tem custoFasesUsd=0.75, veio ${atividadeArquivada.custoFasesUsd}`
    )
    ok(
      atividadeArquivada.custoConducaoUsd === 1.1,
      `atividade.json (arquivada) tem custoConducaoUsd=1.1, veio ${atividadeArquivada.custoConducaoUsd}`
    )
    ok(
      Math.abs((atividadeArquivada.custoTotalUsd ?? 0) - 1.85) < 1e-9,
      `atividade.json (arquivada) tem custoTotalUsd=1.85 GRAVADO DE VERDADE (fases+condução), veio ${atividadeArquivada.custoTotalUsd}`
    )
  }
}

// =============================================================================
console.log('\n3. o historico.md da pasta arquivada grava "Não confirmado:"')
// =============================================================================
{
  ok(!!slugPrincipal && !!homePrincipal, 'pré-condição: a atividade do teste 2 tem slug e home')
  if (slugPrincipal && homePrincipal) {
    const caminho = join(homePrincipal, 'backlog', slugPrincipal, 'historico.md')
    ok(existsSync(caminho), `historico.md existe em ${caminho}`)
    if (existsSync(caminho)) {
      const conteudo = readFileSync(caminho, 'utf8')
      ok(
        conteudo.includes(
          '**Não confirmado:** Não confirmei o comportamento com CEP internacional — não apareceu nenhum caso nos dados de teste.'
        ),
        'a linha "Não confirmado:" está gravada, com o texto por extenso'
      )
    }
  }
}

// =============================================================================
console.log('\n4. compatibilidade — plano de 1 fase, sem acréscimo nem retrabalho')
// =============================================================================
{
  const { svc } = novoServico('simples')
  svc.iniciar('Corrige o typo no rótulo', 'O botão diz "Concluír" com acento errado.')
  svc.definirFases(
    [{ nome: 'Tirar o acento', instrucao: 'troque "Concluír" por "Concluir"', teste: 'o botão mostra "Concluir"' }],
    'abrir a tela e ler o rótulo do botão',
    'o botão nunca mais mostra o acento errado'
  )
  svc.aprovarPlano()
  fecharFaseOk(svc, 1, 'troque "Concluír" por "Concluir"')

  const r = svc.concluir('Rótulo corrigido.', 'Commitei a troca de uma linha.', 'nada')
  ok(r.ok, `concluir() ok: ${r.mensagem.slice(0, 60)}…`)
  ok(
    r.boletim?.doPlano === '1 fase(s) aprovada(s), 0 acrescentada(s) pelo review, 0 refeita(s)',
    `sem acréscimo nem retrabalho: os dois ficam em zero, nunca somem — veio "${r.boletim?.doPlano}"`
  )
}

// =============================================================================
console.log('\n5. "nada" é resposta legítima para nao_confirmado')
// =============================================================================
{
  const { svc } = novoServico('nada-ok')
  svc.iniciar('Atividade qualquer', 'Objetivo qualquer, só para o teste.')
  svc.definirFases(
    [{ nome: 'Única fase', instrucao: 'faça a coisa', teste: 'a coisa está feita' }],
    'teste final com conteúdo suficiente',
    'critérios de aceite com conteúdo suficiente'
  )
  svc.aprovarPlano()
  fecharFaseOk(svc, 1, 'faça a coisa')

  const r = svc.concluir('Resultado com conteúdo suficiente.', 'Nada a commitar.', 'nada')
  ok(r.ok, `"nada" passa a trava: ${r.mensagem.slice(0, 50)}…`)
  ok(r.boletim?.naoConfirmado === 'nada', `a linha "não confirmei" vira "nada", veio "${r.boletim?.naoConfirmado}"`)
}

// =============================================================================
console.log('\n6. boletim.producao (G.25 §9, R4d, item 6) — a linha curta que não some do aviso')
// =============================================================================
{
  function git(pasta, args) {
    return execFileSync('git', args, { cwd: pasta, encoding: 'utf8' }).trim()
  }

  // "origin" de verdade (não um caminho inventado) — `verificarProducaoAoConcluir`
  // roda `git fetch origin <base>` e precisa de um remoto que responda. BARE
  // (sem árvore de trabalho): um `origin` normal recusa `push` na branch que
  // está checked out nele — bare não tem essa branch "aberta" nunca.
  const origem = mkdtempSync(join(dir, 'origin-'))
  git(origem, ['init', '-q', '--bare', '-b', 'main'])

  const pastaProjeto = mkdtempSync(join(dir, 'clone-'))
  git(dir, ['clone', '-q', origem, pastaProjeto])
  git(pastaProjeto, ['config', 'user.email', 'teste@mikoshi.local'])
  git(pastaProjeto, ['config', 'user.name', 'Teste'])
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\n', 'utf8')
  git(pastaProjeto, ['add', '.'])
  git(pastaProjeto, ['commit', '-q', '-m', 'inicial'])
  git(pastaProjeto, ['push', '-q', 'origin', 'main'])
  mkdirSync(join(pastaProjeto, '.IA', 'environment'), { recursive: true })
  writeFileSync(
    join(pastaProjeto, '.IA', 'environment', 'ambientes.json'),
    JSON.stringify({ producao: { host: 'x', pasta: '/x', branchBase: 'main' } }),
    'utf8'
  )

  git(pastaProjeto, ['checkout', '-q', '-b', 'atividade/corrige-x'])
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nlinha nova\n', 'utf8')
  git(pastaProjeto, ['add', '.'])
  git(pastaProjeto, ['commit', '-q', '-m', 'corrige x'])
  git(pastaProjeto, ['checkout', '-q', 'main'])
  // SQUASH, não `--no-ff`: um merge de verdade deixaria a branch como
  // ANCESTRAL de origin/main depois do push, e `verificarProducaoAoConcluir`
  // mede "o que a branch mudou desde a BASE" com `merge-base(origin/base,
  // branch)` — se a branch já é ancestral, o merge-base é ela mesma e o
  // diff dá vazio ("nada a publicar", o caso 6b). Squash é o caso que o
  // comentário da função cita explicitamente ("funciona para squash, onde o
  // commit da branch nunca vira ancestral") — main ganha um commit NOVO com
  // o mesmo conteúdo, sem link de ancestralidade com a branch.
  git(pastaProjeto, ['merge', '-q', '--squash', 'atividade/corrige-x'])
  git(pastaProjeto, ['commit', '-q', '-m', 'squash merge da atividade'])
  const shaDoMerge = git(pastaProjeto, ['rev-parse', 'HEAD'])
  git(pastaProjeto, ['push', '-q', 'origin', 'main'])

  const atividadeFake = { branch: 'atividade/corrige-x', ambiente: 'producao' }
  const optsSemVercel = {
    projeto: { apelido: 'teste', pasta: pastaProjeto },
    integracoes: {
      politica: { deploy: 'autonomo', integracoes: { vercel: { nivel: 'nenhum' } } },
      ferramentasVercel: [],
      publicarBranch: true,
      caminhoContaEnv: join(dir, 'inexistente.env')
    }
  }

  const r = await verificarProducaoAoConcluir(
    optsSemVercel,
    atividadeFake,
    { pr: '42', merge: shaDoMerge, deploys: 'nenhuma plataforma configurada' },
    undefined
  )
  ok(r.ok === true, `verificarProducaoAoConcluir confere o merge de verdade: ${r.ok ? 'ok' : r.mensagem}`)
  if (r.ok) {
    ok(r.bloco.includes('**Produção:**'), 'o bloco prosa (para o historico.md) continua existindo')
    ok(!!r.linha, 'a LINHA curta (para o boletim) existe quando a produção foi verificada')
    ok(
      r.linha === `PR 42 · merge \`${shaDoMerge.slice(0, 7)}\` em main`,
      `linha no formato "PR #N · merge <hash> em <base>", veio "${r.linha}"`
    )
    // A linha cabe INTEIRA bem abaixo do teto de truncamento do aviso (1600) —
    // é exatamente por isso que ela existe: nunca corta.
    ok(r.linha.length < 100, `a linha é curta o bastante para nunca ser cortada, veio ${r.linha.length} chars`)
  }

  console.log('\n6b. sem "producao" (deploy não autônomo): sem bloco nem linha, concluir() passa normal')
  const optsDeployJean = { ...optsSemVercel, integracoes: { ...optsSemVercel.integracoes, politica: { deploy: 'jean', integracoes: { vercel: { nivel: 'nenhum' } } } } }
  const rJean = await verificarProducaoAoConcluir(optsDeployJean, atividadeFake, undefined, undefined)
  ok(rJean.ok === true && rJean.bloco === '' && !rJean.linha, 'deploy "jean" (não autônomo): sem bloco, sem linha — nada muda')

  console.log('\n6c. sem_producao_motivo preenchido: bloco existe (a autocrítica), mas SEM linha (não foi para produção)')
  git(pastaProjeto, ['checkout', '-q', '-b', 'atividade/segura'])
  writeFileSync(join(pastaProjeto, 'a.txt'), 'linha original\nlinha nova\noutra mudança\n', 'utf8')
  git(pastaProjeto, ['add', '.'])
  git(pastaProjeto, ['commit', '-q', '-m', 'outra mudança, ainda não publicada'])
  const rSegura = await verificarProducaoAoConcluir(
    optsSemVercel,
    { branch: 'atividade/segura', ambiente: 'producao' },
    undefined,
    'o Jean pediu para segurar até amanhã'
  )
  ok(rSegura.ok === true, `sem_producao_motivo: conclui mesmo assim (${rSegura.ok ? 'ok' : rSegura.mensagem})`)
  if (rSegura.ok) {
    ok(rSegura.bloco.includes('NÃO foi para produção'), 'o bloco prosa registra que NÃO foi para produção')
    ok(!rSegura.linha, 'sem linha no boletim — não houve produção de verdade para resumir')
  }
}

// =============================================================================
console.log('\n7. boletim.nits (G.27 §3) — a linha opcional dos nits guardados')
// =============================================================================
{
  const { svc } = novoServico('nits')
  svc.iniciar('Atividade com nit no review', 'Objetivo qualquer, só para o teste.')
  svc.definirFases(
    [{ nome: 'Única fase', instrucao: 'faça a coisa', teste: 'a coisa está feita' }],
    'teste final com conteúdo suficiente',
    'critérios de aceite com conteúdo suficiente'
  )
  svc.aprovarPlano()
  fecharFaseOk(svc, 1, 'faça a coisa')

  const semNit = svc.concluir('Resultado com conteúdo suficiente.', 'Nada a commitar.', 'nada')
  ok(semNit.ok && !semNit.boletim?.nits, `sem registrarPolimento, boletim.nits deveria ficar ausente, veio ${JSON.stringify(semNit.boletim?.nits)}`)
}
{
  const { svc } = novoServico('nits-com')
  svc.iniciar('Outra atividade com nit', 'Objetivo qualquer, só para o teste.')
  svc.definirFases(
    [{ nome: 'Única fase', instrucao: 'faça a coisa', teste: 'a coisa está feita' }],
    'teste final com conteúdo suficiente',
    'critérios de aceite com conteúdo suficiente'
  )
  svc.aprovarPlano()
  const registrado = svc.registrarPolimento(['a.ts:1 nome de variável poderia ser melhor', 'b.ts:2 comentário solto'])
  ok(registrado.ok && registrado.total === 2, `registrarPolimento gravou 2 nits: ${JSON.stringify(registrado)}`)
  fecharFaseOk(svc, 1, 'faça a coisa')

  const r = svc.concluir('Resultado com conteúdo suficiente.', 'Nada a commitar.', 'nada')
  ok(r.ok, `concluir() ok: ${r.mensagem.slice(0, 50)}…`)
  ok(
    r.boletim?.nits === '2 nits guardados em REVIEW.md',
    `boletim.nits deveria ser "2 nits guardados em REVIEW.md", veio "${r.boletim?.nits}"`
  )
}

/**
 * Um laboratório pela ferramenta de VERDADE (`criarFerramentasArquiteta`),
 * mesmo molde de `scripts/testar-travas.mjs#laboratorio`: chama os
 * `_registeredTools[...].handler` direto, sem passar pelo validador zod do
 * SDK MCP (não é o que estes testes provam). `avisar` CAPTURA cada chamada
 * — é onde `boletim.criterios`/`boletim.doPlano` precisam aparecer.
 */
function laboratorioComAviso(apelido) {
  const base = mkdtempSync(join(dir, `lab-${apelido}-`))
  mkdirSync(join(base, '.IA'), { recursive: true })
  // Efeito de `executar_fase` (marcar a fase em-curso) sem child process de
  // verdade — mesmo truque de `testar-travas.mjs`.
  writeFileSync(join(base, 'ponte-trabalho.mjs'), 'process.exit(0)\n', 'utf8')
  const avisos = []
  const servidor = criarFerramentasArquiteta({
    // A lista crua, sem o observador Sonnet: estes testes medem as travas e o texto.
    observador: observadorCru,
    home: base,
    base,
    projeto: { apelido: `teste-boletim-${apelido}`, pasta: base, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async () => ({ texto: 'pode ir', aprovado: true }),
    avisar: (a) => avisos.push(a)
  })
  const chamar = comSpecAprovada(base, async (nome, args) =>
    (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text)
  // `marcar_fase('ok')` dispara `revisorDeFundo.aoFaseOk` (G.25 §7, R4c) SEM
  // `await` — e esta função, sem `queryFn` injetável até `OpcoesArquiteta`
  // (só `criarRevisorDeFundo` aceita um `rodar` de teste, não exposto por
  // `criarFerramentasArquiteta`), chama o `rodarExecutor` DE VERDADE: um
  // child process que ainda pode estar de pé, segurando um handle na pasta,
  // no instante em que o teste chama `limpar()`. `maxRetries`/`retryDelay`
  // dão a ele um instante para soltar; se mesmo assim persistir (Windows,
  // AV/indexador), a limpeza AVISA e segue — não é a asserção que falhou, é
  // só a faxina do `dist-teste/` (já fora do git), e não vale derrubar um
  // script inteiro com dezenas de `ok()` já verificados por causa disso.
  return {
    base,
    chamar,
    avisos,
    limpar: () => {
      try {
        rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      } catch (err) {
        console.log(`  (aviso: não consegui limpar ${base} agora: ${String(err?.message || err)})`)
      }
    }
  }
}

// =============================================================================
console.log('\n8. boletim.criterios (G.28 §3 E5 / G.25 §10 item 5) chega até o avisar() de verdade')
// =============================================================================
{
  const lab = laboratorioComAviso('criterios')
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Atividade com critérios numerados',
      objetivo: 'Objetivo qualquer, só para o teste, suficientemente longo.'
    })
    await lab.chamar('registrar_atividade', {
      secao: 'SPEC',
      texto:
        '## Como saber que ficou certo\n\n' +
        '- C1: quando X acontece, Y deve acontecer\n' +
        '- C2: quando A acontece, B deve acontecer\n' +
        '- C3: quando P acontece, Q deve acontecer\n' +
        '- C4: quando M acontece, N deve acontecer\n'
    })
    await lab.chamar('definir_fases', {
      fases: [
        { nome: 'Fase 1', instrucao: 'faça a coisa 1', teste: 'a coisa 1 está feita', depende: [], atende: ['C1'] },
        { nome: 'Fase 2', instrucao: 'faça a coisa 2', teste: 'a coisa 2 está feita', depende: [], atende: ['C2', 'C3'] },
        { nome: 'Fase 3', instrucao: 'faça a coisa 3', teste: 'a coisa 3 está feita', depende: [], atende: ['C4'] }
      ],
      escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'teste final com conteúdo suficiente para passar na trava',
      criterios_aceite: 'critérios de aceite com conteúdo suficiente para passar na trava'
    })
    await lab.chamar('aprovar_plano', {
      resumo: 'Três fases: implementar C1, depois C2/C3 juntos, depois C4 — plano simples para o teste seco.',
      decisoes: 'nada além do que a SPEC pedia',
      fraseParaOJean: 'O plano de três fases está pronto para o seu ok.'
    })

    async function fecharFaseOkPelaFerramenta(numero) {
      await lab.chamar('executar_fase', { numero, modelo: 'claude-haiku-5' })
      await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
      const r = await lab.chamar('marcar_fase', { numero, resultado: 'ok', evidencia: 'evidência ok', achados: 'nada' })
      if (r.startsWith('Recusado') || r.toLowerCase().includes('não está em curso')) {
        throw new Error(`marcar_fase(${numero}, 'ok') falhou: ${r}`)
      }
    }

    // Fase 2 falha na 1ª tentativa e passa na 2ª — o cenário exato do achado
    // da rodada 4d ("fase ok só na tentativa 2"), para provar que o
    // retrabalho não é o que derruba a linha `criterios`.
    await fecharFaseOkPelaFerramenta(1)
    await lab.chamar('executar_fase', { numero: 2, modelo: 'claude-haiku-5' })
    await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
    await lab.chamar('marcar_fase', { numero: 2, resultado: 'falhou', evidencia: 'ainda não', achados: 'nada' })
    await fecharFaseOkPelaFerramenta(2)
    await fecharFaseOkPelaFerramenta(3)

    await lab.chamar('concluir_atividade', {
      resultado: 'Resultado final com conteúdo suficiente para passar na trava.',
      consolidacao: 'Nada a commitar — laboratório de teste seco.',
      nao_confirmado: 'nada',
      fraseParaOJean: 'A atividade de teste dos critérios foi concluída.'
    })

    const avisoDeConclusao = lab.avisos.find((a) => a.tipo === 'concluida')
    ok(!!avisoDeConclusao, 'concluir_atividade chamou opts.avisar com tipo "concluida"')
    ok(!!avisoDeConclusao?.boletim, 'o aviso de conclusão trouxe um boletim')
    ok(
      avisoDeConclusao?.boletim?.criterios === '4 de 4',
      `boletim.criterios deveria ser "4 de 4" (4 críterios, todos cobertos por fase ok), veio ${JSON.stringify(avisoDeConclusao?.boletim?.criterios)}`
    )
  } finally {
    lab.limpar()
  }
}

// =============================================================================
console.log('\n9. marcar_fase idempotente (G.25 §10 item 8) — segunda chamada na MESMA fase já ok')
// =============================================================================
{
  const lab = laboratorioComAviso('idempotente')
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Atividade de teste', objetivo: 'Objetivo qualquer, suficientemente longo para o teste.' })
    await lab.chamar('definir_fases', {
      fases: [{ nome: 'Única fase', instrucao: 'faça a coisa', teste: 'a coisa está feita', depende: [] }],
      escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'teste final com conteúdo suficiente para passar na trava',
      criterios_aceite: 'critérios de aceite com conteúdo suficiente para passar na trava'
    })
    await lab.chamar('aprovar_plano', {
      resumo: 'Uma fase só, para provar a idempotência de marcar_fase.',
      decisoes: 'nada',
      fraseParaOJean: 'Plano de uma fase pronto.'
    })
    await lab.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
    await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
    const primeira = await lab.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'evidência ok', achados: 'nada' })
    ok(!primeira.startsWith('Recusado') && !primeira.toLowerCase().includes('não está em curso'), `1ª chamada deveria passar, veio "${primeira}"`)

    // 2ª chamada, MESMA fase, MESMO resultado 'ok' — não é erro, é confirmação.
    const segunda = await lab.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'evidência ok de novo', achados: 'nada' })
    ok(!segunda.startsWith('Recusado'), `2ª chamada com o MESMO resultado 'ok' não deveria ser recusada, veio "${segunda}"`)
    ok(
      segunda.includes('já está ok') && /\d{2}:\d{2}/.test(segunda),
      `2ª chamada deveria dizer "já está ok (marcada às HH:MM)", veio "${segunda}"`
    )
    ok(!segunda.toLowerCase().includes('não está em curso'), `2ª chamada não deveria mais cair em "não está em curso", veio "${segunda}"`)

    // 3ª chamada, MESMA fase, resultado DIVERGENTE ('falhou' depois de 'ok') — isso continua sendo erro.
    const terceira = await lab.chamar('marcar_fase', { numero: 1, resultado: 'falhou', evidencia: 'agora achei um problema', achados: 'nada' })
    ok(
      terceira.includes('não dá para marcar "falhou" depois de "ok"'),
      `resultado DIVERGENTE (falhou depois de ok) deveria continuar recusado, veio "${terceira}"`
    )
    ok(terceira.includes('já está ok'), `a recusa deveria citar que a fase já está ok, veio "${terceira}"`)
  } finally {
    lab.limpar()
  }
}

// =============================================================================
console.log('\n10. marcar_fase com ja_existia (G.25 §10 item 9) — origem gravada, boletim conta à parte')
// =============================================================================
{
  const lab = laboratorioComAviso('ja-existia')
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Atividade com fase já pronta', objetivo: 'Objetivo qualquer, suficientemente longo para o teste.' })
    await lab.chamar('definir_fases', {
      fases: [
        { nome: 'Fase nova', instrucao: 'faça a coisa 1', teste: 'a coisa 1 está feita', depende: [] },
        { nome: 'Fase que já existia', instrucao: 'faça a coisa 2', teste: 'a coisa 2 está feita', depende: [] }
      ],
      escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'teste final com conteúdo suficiente para passar na trava',
      criterios_aceite: 'critérios de aceite com conteúdo suficiente para passar na trava'
    })
    await lab.chamar('aprovar_plano', {
      resumo: 'Duas fases: uma nova, uma que o executor disse já estar pronta.',
      decisoes: 'nada',
      fraseParaOJean: 'O plano das duas fases está pronto.'
    })

    await lab.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
    await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
    await lab.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'evidência ok', achados: 'nada' })

    await lab.chamar('executar_fase', { numero: 2, modelo: 'claude-haiku-5' })
    await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
    const r2 = await lab.chamar('marcar_fase', {
      numero: 2,
      resultado: 'ok',
      evidencia: 'grep -c confirma que já existia, 0 diferenças',
      achados: 'nada',
      ja_existia: true
    })
    ok(!r2.startsWith('Recusado'), `marcar_fase com ja_existia:true não deveria ser recusado, veio "${r2}"`)

    const estadoAtiva = JSON.parse(readFileSync(join(lab.base, 'atividades', readdirSync(join(lab.base, 'atividades'))[0], 'atividade.json'), 'utf8'))
    const fase2 = estadoAtiva.fases.find((f) => f.numero === 2)
    ok(fase2?.origem === 'ja-existia', `Fase.origem deveria ser "ja-existia", veio ${JSON.stringify(fase2?.origem)}`)
    ok(estadoAtiva.fases.find((f) => f.numero === 1)?.origem === undefined, 'a fase 1 (trabalho de verdade) não deveria ter origem "ja-existia"')

    await lab.chamar('concluir_atividade', {
      resultado: 'Resultado final com conteúdo suficiente para passar na trava.',
      consolidacao: 'Nada a commitar — laboratório de teste seco.',
      nao_confirmado: 'nada',
      fraseParaOJean: 'Atividade concluída.'
    })
    const avisoDeConclusao = lab.avisos.find((a) => a.tipo === 'concluida')
    ok(!!avisoDeConclusao?.boletim, 'concluir_atividade trouxe um boletim')
    ok(
      avisoDeConclusao?.boletim?.doPlano?.includes('1 já existia'),
      `doPlano deveria citar "1 já existia(m)", veio "${avisoDeConclusao?.boletim?.doPlano}"`
    )
    ok(
      avisoDeConclusao?.boletim?.doPlano?.startsWith('2 fase(s) aprovada(s)'),
      `doPlano continua contando as 2 fases como aprovadas do plano (a régua de "já existia" não some com elas), veio "${avisoDeConclusao?.boletim?.doPlano}"`
    )
  } finally {
    lab.limpar()
  }
}

// =============================================================================
console.log(
  '\n11. G.25 §12 item 3 — fraseParaOJean acima do limite responde em português (o handler valida, não só o schema)'
)
// =============================================================================
{
  // Mesmo molde da seção 8 (`laboratorioComAviso`): chama o handler
  // registrado direto, sem passar pelo validador zod do SDK MCP — a amostra
  // do "teste complexo" (G.25 §12, docs/G25-LENTIDAO-DA-ARQUITETA.md §12)
  // mostrou que aquela camada ANTES do handler nem sempre entrega a
  // mensagem reparadora (`"code": "too_big"` cru chegou ao modelo mesmo com
  // `mensagemCampo` plantada nos checks — rodada 4d). Este teste prova que,
  // com a validação DENTRO do handler (`validarTetos`/`problemaFraseParaOJean`,
  // arquiteta.ts), a mensagem em português chega de qualquer jeito — a prova
  // não depende de qual camada intercepta antes.
  const lab = laboratorioComAviso('frase-grande')
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Atividade qualquer',
      objetivo: 'Só para exercitar a validação de fraseParaOJean, sem trabalho de verdade.'
    })
    // G.25 §15 item 6 (rodada 4i): o limite subiu de 240 para 300 — a frase
    // de prova sobe junto, para continuar acima do teto novo.
    // 28/10: o teto subiu para 400 (PENDENCIAS-V3 2.2); 02/11: a folga é 20% (480), e a frase de prova é 490.
    const fraseDe320 = 'x'.repeat(490)
    const resposta = await lab.chamar('cancelar_atividade', {
      motivo: 'Motivo de cancelamento qualquer, com tamanho suficiente para passar na trava.',
      fraseParaOJean: fraseDe320
    })
    ok(
      resposta.includes('"fraseParaOJean" com 490 caracteres; o limite é 400'),
      `a recusa deveria citar o campo e os dois tamanhos, em português, veio "${resposta.slice(0, 200)}"`
    )
    ok(
      resposta.includes('é a frase FALADA em voz alta'),
      `a recusa deveria trazer o "como consertar" de fraseParaOJean, veio "${resposta.slice(0, 200)}"`
    )
    ok(
      !resposta.includes('"code"') && !resposta.includes('too_big') && !resposta.includes('"maximum"'),
      `a recusa NÃO deveria ser o JSON cru do validador MCP, veio "${resposta.slice(0, 200)}"`
    )
  } finally {
    lab.limpar()
  }
}

// =============================================================================
console.log('\n12. concluir_atividade: recados_ao_chat e licoes_da_plataforma (21/11) — recusa na hora, gravação nos arquivos que o fluxo já lê, caminho do backlog')
// =============================================================================
{
  const lab = laboratorioComAviso('recados')
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Atividade de recados', objetivo: 'Objetivo qualquer, suficientemente longo para o teste.' })
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Como saber que ficou certo\n\n- C1: quando X acontece, Y deve acontecer\n' })
    await lab.chamar('definir_fases', {
      fases: [{ nome: 'Única fase', instrucao: 'faça a coisa', teste: 'a coisa está feita', depende: [], atende: ['C1'] }],
      escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'teste final com conteúdo suficiente para passar na trava',
      criterios_aceite: 'critérios de aceite com conteúdo suficiente para passar na trava'
    })
    await lab.chamar('aprovar_plano', { resumo: 'Uma fase só, para provar os recados da conclusão.', decisoes: 'nada', fraseParaOJean: 'Plano de uma fase pronto.' })
    await lab.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
    await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
    await lab.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'evidência ok', achados: 'nada' })
    const viva = join(lab.base, 'atividades', readdirSync(join(lab.base, 'atividades')).find((n) => !n.startsWith('.')))
    mkdirSync(join(viva, 'provas'), { recursive: true })
    writeFileSync(join(viva, 'provas', 'repo-podas.md'), '## Recados ao chat\n- fato de ambiente 1\n', 'utf8')
    const base = { resultado: 'Resultado final com conteúdo suficiente para passar na trava.', consolidacao: 'Nada a commitar — laboratório de teste seco.', nao_confirmado: 'nada', fraseParaOJean: 'A atividade de recados foi concluída.' }

    // Recusas na hora, dizendo qual item.
    let r = await lab.chamar('concluir_atividade', { ...base, recados_ao_chat: ['provas/nao-existe.md'] })
    ok(r.includes('recados_ao_chat') && r.includes('provas/nao-existe.md') && r.includes('não existe'), `caminho inexistente é recusado dizendo qual: "${r.slice(0, 200)}"`)
    r = await lab.chamar('concluir_atividade', { ...base, licoes_da_plataforma: ['../fora.md'] })
    ok(r.includes('licoes_da_plataforma') && r.includes('../fora.md') && r.includes('fora da pasta'), `caminho fora da pasta é recusado dizendo qual: "${r.slice(0, 200)}"`)
    r = await lab.chamar('concluir_atividade', { ...base, recados_ao_chat: Array.from({ length: 13 }, (_, i) => `item ${i}`) })
    ok(r.includes('13 itens') && r.includes('12'), `mais de 12 itens é recusado: "${r.slice(0, 200)}"`)
    r = await lab.chamar('concluir_atividade', { ...base, recados_ao_chat: ['x '.repeat(250)] })
    ok(r.includes('o item 1') && r.includes('400'), `item de mais de 400 caracteres é recusado: "${r.slice(0, 200)}"`)
    ok(!existsSync(join(viva, 'observacoes', 'recado-ao-chat.md')), 'recusa não grava nada')

    // Aceita: texto e caminho. Rodada de teste (a atividade do laboratório é local): a fila real da régua não é tocada.
    r = await lab.chamar('concluir_atividade', { ...base, recados_ao_chat: ['O seeder exige APP_KEY.', 'provas/repo-podas.md'], licoes_da_plataforma: ['a QA não lê o log do seeder', 'provas/repo-podas.md'] })
    const slug = basename(viva)
    const noBacklog = join(lab.base, 'backlog', slug)
    ok(!r.startsWith('Recusado') && existsSync(noBacklog), `a conclusão passou e a pasta foi ao backlog: "${r.slice(0, 200)}"`)
    const recado = readFileSync(join(noBacklog, 'observacoes', 'recado-ao-chat.md'), 'utf8')
    ok(recado.includes('### atividade (Arquiteta)') && recado.includes('- O seeder exige APP_KEY.'), `o texto foi para recado-ao-chat.md: ${recado}`)
    ok(recado.includes(`- A atividade deixou recados em \`${join(noBacklog, 'provas', 'repo-podas.md')}\` (seção de recados): leia e guarde na sua memória o que ainda servir.`), `o caminho virou o do BACKLOG: ${recado}`)
    ok(!recado.includes(join(lab.base, 'atividades')), 'nenhum caminho da pasta viva no recado')
    const fila = join(lab.base, 'regua', 'licoes', 'teste-boletim-recados.md')
    const licoes = existsSync(fila) ? readFileSync(fila, 'utf8') : ''
    ok(licoes.includes(`${slug} · fechamento: a QA não lê o log do seeder`) && licoes.includes(join(noBacklog, 'provas', 'repo-podas.md')), `a lição vai para a fila da régua (a mesma das lições do documentador): ${licoes}`)
    ok(lab.avisos.some((a) => a.tipo === 'concluida'), 'a conclusão seguiu')
  } finally {
    lab.limpar()
  }
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
