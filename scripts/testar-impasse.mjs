#!/usr/bin/env node
/**
 * TESTE SECO do teto de IMPASSE do dev (PENDENCIAS-V3 1.33 / BH, quinta atividade da REIN, 30/10).
 *
 *   npm run test:impasse
 *
 * O caso real: a fase 15 ("corrija a fórmula de tem_mais") ficou 53 min e US$ 7,42 com o dev provando que a fórmula não tinha correção
 * sem estado, e terminou sem diff. O harness agora mede o tempo sem escrita e interrompe o dev (`rodarExecutor`, arquiteta.ts).
 * Aqui só a parte PURA (`src/main/agentes/impasse.ts`), com um relógio inventado — a costura com o processo do dev, a sentinela, o
 * `fase-fim` e o `julgar_fase` são provados no laboratório (`scripts/testar-agentes-ferramentas.mjs`, seção do impasse).
 *
 * Prova, em ordem:
 *  (1) `avaliarImpasse`: sem escrita 14 min segue, 15 min é impasse; escrita há 3 min segue; escrita há 16 min com narração
 *      "impossível" é impasse; escrita há 16 min com narração normal segue (e cada palavra da expressão de impasse);
 *  (2) `ehEscritaDoDev`: Edit/Write/MultiEdit/NotebookEdit escrevem; Read/Grep não; Bash só com `>`/`>>`/`tee`/`sed -i`/`mv`/`cp`/`git apply`,
 *      e NÃO com `2>&1`, `2>/dev/null`, `=>`, `->` (senão todo `npm test 2>&1` zeraria o relógio);
 *  (3) `criarVigiaDeImpasse`: alimentado por eventos do dev, com a hora que o teste manda;
 *  (4) o teto (15 min no padrão, a variável de ambiente o baixa, valor inválido volta ao padrão) e os textos (o bloco do dev, a resposta
 *      do techlead, a frase do revisor, o relato "IMPASSE:" que o próprio dev escreve).
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'impasse-'))
const outfile = join(dir, 'impasse.mjs')
buildSync({ entryPoints: ['src/main/agentes/impasse.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
const m = await import(pathToFileURL(outfile).href)
const descricoes = await (async () => {
  const out = join(dir, 'descricoes.mjs')
  buildSync({ entryPoints: ['src/main/agentes/descricoes.ts'], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' })
  return import(pathToFileURL(out).href)
})()

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}
const MIN = 60_000
const TETO = 15 * MIN
const T0 = 1_000_000_000_000
const avalia = (e) => m.avaliarImpasse({ inicio: T0, ultimaEscrita: null, narracao: '', teto: TETO, ...e })

console.log('(1) avaliarImpasse — a decisão')
ok(avalia({ agora: T0 + 14 * MIN }).impasse === false, 'sem escrita há 14 min: segue')
{
  const d = avalia({ agora: T0 + 15 * MIN })
  ok(d.impasse === true && d.motivo === 'sem-escrita' && d.semEscritaMs === 15 * MIN, 'sem escrita há 15 min: impasse (motivo sem-escrita, 15 min)')
}
ok(avalia({ agora: T0 + 15 * MIN - 1 }).impasse === false, 'sem escrita há 14 min e 59,999 s: ainda segue (a fronteira é o teto, não antes)')
ok(avalia({ agora: T0 + 40 * MIN, ultimaEscrita: T0 + 37 * MIN, narracao: 'é impossível corrigir a fórmula' }).impasse === false, 'escrita há 3 min: segue, mesmo com narração de impossível e 40 min de fase')
{
  const d = avalia({ agora: T0 + 40 * MIN, ultimaEscrita: T0 + 24 * MIN, narracao: 'Concluí: é impossível corrigir sem estado.' })
  ok(d.impasse === true && d.motivo === 'parado-apos-escrita' && d.semEscritaMs === 16 * MIN, 'escrita há 16 min e narração "impossível": impasse (parado-apos-escrita, 16 min)')
}
ok(avalia({ agora: T0 + 40 * MIN, ultimaEscrita: T0 + 24 * MIN, narracao: 'Rodando a suíte para conferir o resultado.' }).impasse === false, 'escrita há 16 min e narração normal: segue (um dev que espera uma suíte longa não é impasse)')
ok(avalia({ agora: T0 + 40 * MIN, ultimaEscrita: T0 + 24 * MIN, narracao: '' }).impasse === false, 'escrita há 16 min e nenhuma narração: segue')
for (const frase of ['isso é impossível', 'impossivel de cumprir', 'não dá para fazer sem estado', 'não tem como calcular', 'não é corrigível aqui', 'cheguei a um impasse', 'a fórmula é sem solução']) {
  ok(avalia({ agora: T0 + 60 * MIN, ultimaEscrita: T0 + 30 * MIN, narracao: frase }).impasse === true, `narração "${frase}" + 30 min sem escrever: impasse`)
}
ok(avalia({ agora: T0 + 20 * MIN, teto: 5 * MIN, ultimaEscrita: null }).impasse === true && avalia({ agora: T0 + 4 * MIN, teto: 5 * MIN }).impasse === false, 'o teto é parâmetro (5 min): 4 min segue, 20 min é impasse')
ok(avalia({ agora: T0 - 5 }).semEscritaMs === 0, 'relógio atrasado não dá tempo negativo')

console.log('\n(2) ehEscritaDoDev — o que conta como escrever')
for (const nome of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']) ok(m.ehEscritaDoDev(nome, { file_path: 'x' }) === true, `${nome} escreve`)
for (const nome of ['Read', 'Grep', 'Glob', 'Task', 'WebFetch', 'TodoWrite']) ok(m.ehEscritaDoDev(nome, { file_path: 'x' }) === false, `${nome} só lê`)
const bash = (command) => m.ehEscritaDoDev('Bash', { command })
for (const c of ['echo oi > saida.txt', 'echo oi >> log.txt', 'node medir.mjs > provas/medida.txt', 'cat a | tee b.txt', 'sed -i "s/a/b/" f.php', "sed -n '1p' f > g", 'mv a.txt b.txt', 'cp a.txt b.txt', 'git apply correcao.patch', 'cat > f.js <<EOF\nx\nEOF', 'php artisan test 2> erros.txt', 'rm -f provas/x.txt']) {
  ok(bash(c) === true, `Bash que escreve: ${c.split('\n')[0]}`)
}
for (const c of ['npm test 2>&1', 'php artisan test --filter=Os 2>&1 | tail -30', 'ls -la 2>/dev/null', 'node -e "const f = (a) => a + 1; console.log(f(2))"', 'git log --oneline -5', 'grep -rn "->tem_mais" app/ | head', 'cat app/Foo.php', 'node x.mjs >/dev/null 2>&1', 'git diff --stat', 'echo "a >= b"', 'php -r \'echo 1 <= 2;\'', 'composer test &>/dev/null']) {
  ok(bash(c) === false, `Bash que NÃO escreve: ${c}`)
}
ok(m.ehEscritaDoDev('Bash', {}) === false && m.ehEscritaDoDev('Bash') === false && m.ehEscritaDoDev('Bash', { command: 42 }) === false, 'Bash sem comando legível não conta como escrita')

console.log('\n(3) criarVigiaDeImpasse — o estado em volta da decisão')
{
  const v = m.criarVigiaDeImpasse({ inicio: T0, teto: TETO })
  ok(v.avaliar(T0 + 14 * MIN).impasse === false && v.avaliar(T0 + 15 * MIN).impasse === true, 'sem eventos: 14 min segue, 15 min é impasse')
  v.aoEvento({ event: 'ferramenta-inicio', nome: 'Read', input: { file_path: 'a.php' } }, T0 + 5 * MIN)
  v.aoEvento({ event: 'ferramenta-inicio', nome: 'Bash', input: { command: 'php artisan test 2>&1' } }, T0 + 6 * MIN)
  ok(v.ultimaEscrita() === null && v.avaliar(T0 + 15 * MIN).impasse === true, 'leitura e Bash de leitura não zeram o relógio (a fase 15 rodou 72 chamadas assim)')
  v.aoEvento({ event: 'ferramenta-inicio', nome: 'Edit', input: { file_path: 'a.php' } }, T0 + 10 * MIN)
  ok(v.ultimaEscrita() === T0 + 10 * MIN && v.avaliar(T0 + 24 * MIN).impasse === false, 'uma escrita aos 10 min: aos 24 min (14 min depois) segue')
  v.aoEvento({ event: 'texto', texto: 'A fórmula é impossível sem guardar estado.' }, T0 + 30 * MIN)
  ok(v.narracao() === 'A fórmula é impossível sem guardar estado.', 'o evento texto guarda a narração mais recente')
  ok(v.avaliar(T0 + 24 * MIN).impasse === false && v.avaliar(T0 + 25 * MIN).impasse === true, 'com a narração de impossível, 15 min depois da última escrita (aos 25 min) é impasse')
  v.aoEvento({ event: 'texto', texto: '   ' }, T0 + 31 * MIN)
  ok(v.narracao() === 'A fórmula é impossível sem guardar estado.', 'texto vazio não apaga a narração')
  v.aoEvento({ event: 'ferramenta-inicio', nome: 'Write', input: { file_path: 'provas/x.txt' } }, T0 + 31 * MIN)
  ok(v.avaliar(T0 + 40 * MIN).impasse === false, 'uma escrita nova (Write em provas/) zera o relógio: aos 40 min segue')
}

console.log('\n(4) o teto, os textos e o relato do próprio dev')
ok(descricoes.TETOS_DOS_AGENTES.impasseDoExecutorMs === 15 * MIN && m.tetoDeImpasseMs({}) === 15 * MIN, 'o teto padrão é 15 min (TETOS_DOS_AGENTES.impasseDoExecutorMs)')
ok(m.tetoDeImpasseMs({ MIKOSHI_IMPASSE_DO_EXECUTOR_MS: '300' }) === 300 && m.tetoDeImpasseMs({ MIKOSHI_IMPASSE_DO_EXECUTOR_MS: 'abc' }) === 15 * MIN && m.tetoDeImpasseMs({ MIKOSHI_IMPASSE_DO_EXECUTOR_MS: '-5' }) === 15 * MIN, 'a variável MIKOSHI_IMPASSE_DO_EXECUTOR_MS baixa o teto (teste seco); inválida volta ao padrão')
// 16/11 (rodada 10 da REIN): a fase 7 era de MEDIÇÃO (só roda a suíte inteira da Api, nunca escreve) e o vigia a cortou aos 15 min com a suíte rodando.
{
  const MEDICAO = descricoes.TETOS_DOS_AGENTES.impasseDaMedicaoMs
  ok(MEDICAO === 25 * MIN && m.tetoDeImpasseDaFaseMs({}, true) === 25 * MIN, 'fase de medição: o teto do relógio sem escrita é 25 min (TETOS_DOS_AGENTES.impasseDaMedicaoMs)')
  ok(m.tetoDeImpasseDaFaseMs({}, false) === 15 * MIN && m.tetoDeImpasseDaFaseMs({}) === 15 * MIN, 'fase comum: segue 15 min (com ou sem o argumento)')
  ok(m.tetoDeImpasseDaFaseMs({ MIKOSHI_IMPASSE_DO_EXECUTOR_MS: '300' }, true) === 300 && m.tetoDeImpasseDaFaseMs({ MIKOSHI_IMPASSE_DO_EXECUTOR_MS: '300' }, false) === 300, 'a variável MIKOSHI_IMPASSE_DO_EXECUTOR_MS vale para as duas (teste seco)')
  ok(m.tetoDeImpasseDaFaseMs({ MIKOSHI_IMPASSE_DO_EXECUTOR_MS: 'abc' }, true) === 25 * MIN && m.tetoDeImpasseDaFaseMs({ MIKOSHI_IMPASSE_DO_EXECUTOR_MS: '-5' }, false) === 15 * MIN, 'variável inválida volta ao padrão de cada tipo de fase')
  const decide = (medicao, minutos) => m.avaliarImpasse({ inicio: T0, ultimaEscrita: null, narracao: '', teto: m.tetoDeImpasseDaFaseMs({}, medicao), agora: T0 + minutos * MIN })
  ok(decide(true, 15).impasse === false, 'fase de medição com 15 min sem escrita: NÃO é impasse (a suíte da Api levou 15m46 com a máquina disputada)')
  ok(decide(true, 24).impasse === false && decide(true, 25).impasse === true && decide(true, 25).motivo === 'sem-escrita', 'fase de medição: 24 min segue, 25 min é impasse (sem-escrita)')
  ok(decide(false, 15).impasse === true && decide(false, 14).impasse === false, 'fase comum: 15 min sem escrita continua sendo impasse')
  const arq = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok(/teto: tetoDeImpasseDaFaseMs\(process\.env, extra\.faseDeMedicao === true\)/.test(arq) && !/tetoDeImpasseMs\(/.test(arq), 'a fiação: o vigia e o relógio nascem com o teto da fase (extra.faseDeMedicao), não com o teto único')
  ok(arq.split('faseDeMedicao: true').length - 1 === 2 && /\.\.\.\(fase\.medicao \? \{ faseDeMedicao: true \} : \{\}\)/.test(arq) && /\.\.\.\(p\.fase\.medicao \? \{ faseDeMedicao: true \} : \{\}\)/.test(arq), 'a fiação: os dois pontos que disparam o dev da fase (o primeiro e a volta) passam a marca da fase de medição')
}
ok(m.intervaloDoImpasseMs(15 * MIN) === 30_000 && m.intervaloDoImpasseMs(400) === 100 && m.intervaloDoImpasseMs(10) === 20, 'o intervalo de reavaliação: 30 s no padrão, a quarta parte do teto quando ele é baixo, nunca abaixo de 20 ms')
{
  const t = m.textoDoImpasse({ minutos: 53, motivo: 'sem-escrita', narracao: 'A fórmula não tem correção sem estado.' })
  ok(t.startsWith('IMPASSE: o dev ficou 53 min sem alterar arquivo — A fórmula não tem correção sem estado.'), 'o texto do techlead abre com "IMPASSE: o dev ficou N min sem alterar arquivo — <narração>"')
  ok(t.includes('Não abra tentativa 2: registre o achado e chame pedir_triagem (bloqueia) com o fato e as alternativas que ele apontou'), '...e manda registrar o achado e pedir triagem (bloqueia), sem tentativa 2')
  const d = m.textoDoImpasse({ minutos: 7, motivo: 'declarado', narracao: 'IMPASSE: tem_mais precisa de total; A) usar meta.total (front) B) guardar estado' })
  ok(d.startsWith('IMPASSE (declarado pelo dev, depois de 7 min): IMPASSE: tem_mais') && d.includes('pedir_triagem (bloqueia)'), 'impasse que o dev declarou: o texto diz "declarado" e manda para a triagem do mesmo jeito')
  ok(m.textoDoImpasse({ minutos: 15, motivo: 'sem-escrita', narracao: '' }).includes('(sem narração)'), 'sem narração: o texto diz "(sem narração)"')
  ok(m.textoDoImpasse({ minutos: 15, motivo: 'sem-escrita', narracao: 'x'.repeat(2000) }).length < 1000, 'narração enorme é cortada (o texto cabe numa resposta de ferramenta)')
}
ok(m.relatoDeImpasse('IMPASSE: a fórmula não fecha; A) ... B) ...') && m.relatoDeImpasse('  **IMPASSE:** x') && m.relatoDeImpasse('impasse: x') && !m.relatoDeImpasse('Fiz a fase 3. Sem impasse.') && !m.relatoDeImpasse('(terminou com problema: interrompido)'), 'relatoDeImpasse: só quando o relato COMEÇA por "IMPASSE:"')
ok(/PARE NA HORA/.test(m.BLOCO_DE_IMPASSE_DO_DEV) && m.BLOCO_DE_IMPASSE_DO_DEV.includes("'DÚVIDA: <o fato medido>; <a pergunta>; <2–3 opções, cada uma com o que muda>'") && m.BLOCO_DE_IMPASSE_DO_DEV.includes('nesta mesma sessão') && m.BLOCO_DE_IMPASSE_DO_DEV.includes('4 execuções do teste vermelhas seguidas') && m.BLOCO_DE_IMPASSE_DO_DEV.includes('25 chamadas sem rodar teste') && m.BLOCO_DE_IMPASSE_DO_DEV.includes('15 minutos'), 'o bloco do dev (08/11): dúvida na hora, o formato "DÚVIDA: <fato>; <pergunta>; <opções>", e os dois tetos lidos das constantes')

console.log('\n(5) 08/11 — o dev executa: teste vermelho conta chamadas, dúvida volta ao techlead, a resposta retoma a sessão')
{
  const T = descricoes.TETOS_DOS_AGENTES
  ok(T.vermelhosSeguidosDoDev === 4 && T.vermelhosSeguidosSemContagem === 5 && T.chamadasSemTesteAposVermelho === 25 && T.vermelhosSeguidosNaVolta === 6 && T.chamadasSemTesteNaVolta === 40 && T.esforcoDoDev === 'low' && T.respostaAoDev === 1200, 'os tetos (15/11): 4 vermelhos seguidos (5 sem contagem), 25 chamadas sem teste, folga 6 e 40, esforço baixo do dev, 1200 caracteres na resposta')
  ok(m.veredictoDoTeste('\u001b[2m Tests \u001b[22m \u001b[1m\u001b[31m1 failed\u001b[39m | 38 passed') === 'vermelho', 'vitest com 1 failed (com cores) é vermelho')
  ok(m.veredictoDoTeste(' Tests  39 passed (39)') === 'verde', 'vitest só com passed é verde')
  ok(m.veredictoDoTeste('FAILURES!\nTests: 10, Assertions: 20, Failures: 1.') === 'vermelho' && m.veredictoDoTeste('OK (12 tests, 30 assertions)') === 'verde', 'phpunit: FAILURES! é vermelho, OK (n tests) é verde')
  ok(m.veredictoDoTeste('Tests:    2 failed, 5 passed, 7 total') === 'vermelho' && m.veredictoDoTeste('npm ERR! missing script') === null && m.veredictoDoTeste('', true) === 'vermelho', 'jest com failed é vermelho; saída sem resumo é null; exit diferente de 0 sem resumo é vermelho')
  ok(m.RE_COMANDO_DE_TESTE.test('npm test -- src/paginas/OsNova.test.ts 2>&1 | tail -60') && m.RE_COMANDO_DE_TESTE.test('npx vitest run src/x.test.ts -t "caso"') && m.RE_COMANDO_DE_TESTE.test('docker run --rm img php artisan test --filter=X') && !m.RE_COMANDO_DE_TESTE.test('npx eslint src/a.ts') && !m.RE_COMANDO_DE_TESTE.test('grep -n test src/a.ts'), 'o que é comando de teste: npm test, vitest, artisan test; eslint e grep não')

  // 15/11 (rodada 6, achado 7): o vigia do teste vermelho. Ferramentas para montar o roteiro de um dev.
  const montar = (opcoes = {}) => {
    let t0 = 1_000_000
    let id = 0
    const v = m.criarVigiaDeImpasse({ inicio: t0, teto: 15 * 60_000, ...opcoes })
    const ferr = (nome, input) => v.aoEvento({ event: 'ferramenta-inicio', toolUseId: `t${++id}`, nome, input }, (t0 += 5000))
    const fim = (saida, extra = {}) => v.aoEvento({ event: 'ferramenta-fim', toolUseId: `t${id}`, saida, ...extra }, (t0 += 1000))
    const teste = (saida) => { ferr('Bash', { command: 'npm test -- src/x.test.ts 2>&1 | tail -80' }); fim(saida) }
    return { v, ferr, fim, teste, agora: () => t0 }
  }

  {
    // O caso da fase 3: primeiro teste vermelho e logo 4 suítes para consertar; ler e editar não pode cortar.
    const { v, ferr, fim, teste, agora } = montar()
    teste(' Tests  12 failed | 38 passed (50)')
    for (let i = 0; i < 20; i++) { ferr(i % 2 ? 'Edit' : 'Read', { file_path: 'a.ts' }); fim('ok') }
    ok(!v.avaliar(agora()).impasse, '(item 7) 20 leituras e edições depois do primeiro vermelho (antes: corte na 12ª) seguem')
  }
  {
    // O dev que edita e testa 8 vezes com a contagem caindo não é cortado.
    const { v, ferr, fim, teste, agora } = montar()
    for (const n of [12, 10, 9, 7, 6, 4, 3, 1]) {
      ferr('Edit', { file_path: 'a.ts' }); fim('ok')
      teste(` Tests  ${n} failed | 38 passed`)
    }
    ok(!v.avaliar(agora()).impasse, '(item 7) 8 ciclos editar-e-testar com a contagem de falhas caindo não cortam')
    teste(' Tests  38 passed (38)')
    ok(!v.avaliar(agora()).impasse, 'o verde zera tudo')
  }
  {
    // 4 vermelhos seguidos sem a contagem cair: impasse, com a cauda.
    const { v, teste, agora } = montar()
    teste(' Tests  3 failed | 38 passed')
    teste(' Tests  3 failed | 38 passed')
    teste(' Tests  4 failed | 37 passed')
    ok(!v.avaliar(agora()).impasse, '3 vermelhos seguidos sem a contagem cair ainda seguem')
    teste(' Tests  3 failed | 38 passed\nFAIL src/x.test.ts > caso')
    const d = v.avaliar(agora())
    ok(d.impasse && d.motivo === 'vermelho' && d.vermelho?.causa === 'vermelhos-seguidos' && d.vermelho.n === 4, '4 vermelhos seguidos sem a contagem cair: impasse por vermelho')
    ok(d.vermelho.comando.includes('npm test') && d.vermelho.cauda.includes('FAIL src/x.test.ts'), '...com o comando e a cauda do último teste vermelho')
  }
  {
    // Sem contagem legível na saída: 5, não 4.
    const { v, teste, agora } = montar()
    for (let i = 0; i < 4; i++) teste('FAIL src/x.test.ts')
    ok(!v.avaliar(agora()).impasse, 'sem contagem legível, 4 vermelhos seguidos ainda seguem')
    teste('FAIL src/x.test.ts')
    ok(v.avaliar(agora()).impasse, 'sem contagem legível, o quinto vermelho seguido corta')
    ok(m.contagemDeFalhas('Tests: 2 failed, 5 passed') === 2 && m.contagemDeFalhas('FAILURES!\nTests: 10, Assertions: 20, Failures: 3.') === 3 && m.contagemDeFalhas('FAIL x') === null, 'contagemDeFalhas: jest, phpunit, e null quando a saída não diz')
  }
  {
    // 25 chamadas sem teste depois de um vermelho: o dev que só investiga.
    const { v, ferr, fim, teste, agora } = montar()
    teste(' Tests  1 failed | 38 passed')
    for (let i = 0; i < 24; i++) { ferr(i % 2 ? 'Edit' : 'Grep', { file_path: 'a.ts' }); fim('...') }
    ok(!v.avaliar(agora()).impasse, '24 chamadas sem teste depois de um vermelho ainda seguem')
    ferr('Read', { file_path: 'b.ts' }); fim('...')
    const d = v.avaliar(agora())
    ok(d.impasse && d.motivo === 'vermelho' && d.vermelho?.causa === 'sem-teste' && d.vermelho.n === 25, '25 chamadas sem rodar teste depois de um vermelho: impasse')
  }
  {
    // Sem vermelho nenhum, chamadas sem teste não contam (o relógio sem escrita é outro motivo).
    const { v, ferr, fim, agora } = montar()
    for (let i = 0; i < 60; i++) { ferr('Read', { file_path: 'a.ts' }); fim('...') }
    ok(!v.avaliar(agora()).impasse, 'sem teste vermelho antes, 60 leituras não são impasse por vermelho')
  }
  {
    // Volta da verificação com 2+ vermelhos: folga de 6 e 40.
    const { v, teste, agora } = montar({ folga: true })
    for (let i = 0; i < 5; i++) teste(' Tests  4 failed | 38 passed')
    ok(!v.avaliar(agora()).impasse, 'com folga, 5 vermelhos seguidos ainda seguem')
    teste(' Tests  4 failed | 38 passed')
    ok(v.avaliar(agora()).impasse, 'com folga, o sexto vermelho seguido corta')
    const w = montar({ folga: true })
    w.teste(' Tests  4 failed')
    for (let i = 0; i < 39; i++) { w.ferr('Read', { file_path: 'a.ts' }); w.fim('...') }
    ok(!w.v.avaliar(w.agora()).impasse, 'com folga, 39 chamadas sem teste ainda seguem')
    w.ferr('Read', { file_path: 'a.ts' }); w.fim('...')
    ok(w.v.avaliar(w.agora()).impasse, 'com folga, a 40ª chamada sem teste corta')
  }
  {
    // Teste de lint não conta; teste sem veredito (null) não liga o contador.
    const { v, ferr, fim, agora } = montar()
    ferr('Bash', { command: 'npx eslint x.ts' }); fim('3 problems (3 errors)')
    for (let i = 0; i < 40; i++) { ferr('Read', { file_path: 'a.ts' }); fim('...') }
    ok(!v.avaliar(agora()).impasse, 'lint vermelho não liga o contador (só teste liga)')
  }

  ok(m.relatoDeDuvida('DÚVIDA: exigir enderecoSelecionadoId desabilita o botão; aplico só a guarda?; A) só a guarda B) ...') && m.relatoDeDuvida('**DUVIDA:** x') && !m.relatoDeDuvida('Fiz. Nenhuma dúvida: tudo verde.') && !m.relatoDeDuvida('IMPASSE: x'), 'relatoDeDuvida: só quando o relato COMEÇA por "DÚVIDA:"')
  ok(m.ehDuvidaDoDev({ motivo: 'duvida' }) && m.ehDuvidaDoDev({ motivo: 'vermelho' }) && !m.ehDuvidaDoDev({ motivo: 'declarado' }) && !m.ehDuvidaDoDev({ motivo: 'sem-escrita' }) && !m.ehDuvidaDoDev(undefined), 'dúvida e vermelho voltam ao techlead; impasse (declarado, sem escrita) continua indo à triagem')
  const td = m.textoDoImpasse({ minutos: 4, motivo: 'duvida', narracao: 'DÚVIDA: o botão fica desabilitado; aplico só a guarda?' })
  ok(td.startsWith('DÚVIDA do dev (depois de 4 min): DÚVIDA: o botão') && td.includes('resposta_ao_dev') && td.includes('o MESMO dev continua') && td.includes('pedir_triagem') && !td.includes('Não abra tentativa 2'), 'o texto da dúvida manda o techlead responder com resposta_ao_dev (a triagem só para desenho fora do plano)')
  const tv = m.textoDoImpasse({ minutos: 6, motivo: 'vermelho', narracao: 'O hook continua bloqueando por causa do contêiner', vermelho: { causa: 'vermelhos-seguidos', n: 4, comando: 'npm test -- x', cauda: 'Tests 3 failed' } })
  ok(tv.includes('cortado por impasse: 4 testes vermelhos seguidos') && tv.includes('npm test -- x') && tv.includes('Tests 3 failed') && tv.includes('resposta_ao_dev') && !tv.includes('hook'), '(item 8) o texto do vermelho traz o motivo e a cauda do teste, e NÃO a fala do dev')
  const ts = m.textoDoImpasse({ minutos: 6, motivo: 'vermelho', narracao: 'x', vermelho: { causa: 'sem-teste', n: 25, comando: 'npm test', cauda: '' } })
  ok(ts.includes('25 chamadas sem rodar teste depois de um vermelho') && ts.includes('(sem saída)'), 'o corte por chamadas sem teste diz o motivo')
  ok(m.caudaDoTeste('a\n'.repeat(100) + 'fim').split('\n').length === 25 && m.caudaDoTeste('x'.repeat(5000)).length <= 1500, 'a cauda tem teto de linhas e de caracteres')
  const r = m.textoDaRespostaAoDev('  Aplique só a guarda (OsNova.vue:183); não exija enderecoSelecionadoId.  ')
  ok(r.startsWith('Resposta do techlead à sua dúvida:\n\nAplique só a guarda (OsNova.vue:183); não exija enderecoSelecionadoId.\n\n') && r.includes('nova DÚVIDA'), 'o pedido da retomada: a resposta e o resto da fase no mesmo ritmo')
}
ok(m.FRASE_DO_REVISOR_SOBRE_BLOQUEIO.includes('Um [bloqueia] numa fórmula ou num contrato diz a correção que você espera, ou "decisão de contrato — triagem"; nunca só "corrija"'), 'a frase do revisor sobre [bloqueia] de fórmula/contrato')

console.log(falhas ? `\n${falhas} verificação(ões) falharam.` : '\nTudo certo.')
process.exit(falhas ? 1 : 0)
