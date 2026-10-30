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
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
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
ok(/PARE em até 10 minutos/.test(m.BLOCO_DE_IMPASSE_DO_DEV) && m.BLOCO_DE_IMPASSE_DO_DEV.includes("'IMPASSE: <fato medido>; <2–3 alternativas, cada uma com o que muda>'") && m.BLOCO_DE_IMPASSE_DO_DEV.includes('não prove a impossibilidade por horas') && m.BLOCO_DE_IMPASSE_DO_DEV.includes('15 minutos'), 'o bloco do dev: parar em até 10 min, o formato "IMPASSE: <fato>; <alternativas>", e o teto de 15 min lido da constante')
ok(m.FRASE_DO_REVISOR_SOBRE_BLOQUEIO.includes('Um [bloqueia] numa fórmula ou num contrato diz a correção que você espera, ou "decisão de contrato — triagem"; nunca só "corrija"'), 'a frase do revisor sobre [bloqueia] de fórmula/contrato')

console.log(falhas ? `\n${falhas} verificação(ões) falharam.` : '\nTudo certo.')
process.exit(falhas ? 1 : 0)
