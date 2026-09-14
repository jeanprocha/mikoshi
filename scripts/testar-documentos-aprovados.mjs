#!/usr/bin/env node
/**
 * TESTE SECO dos parsers de SPEC.md/PLAN.md aprovados (G.21 §1.2,
 * docs/G21-EXEC-SPEC-E-PLAN.md §1.2) — `src/main/documentosAprovados.ts`.
 * Pura, sem I/O nem Electron: só markdown entrando, `{ ok, ... }` saindo.
 *
 * A fixture principal é o exemplo do §4 de `docs/PADRAO-SPEC-E-PLAN.md` —
 * copiado aqui literal (não lido do arquivo, para o teste não quebrar se a
 * prosa do documento mudar de um jeito que não afete o formato).
 *
 * O que prova, em ordem:
 *  1. O exemplo do PADRAO §4 (um PLAN.md mínimo e válido) parseia com 2
 *     fases, `depende` `[]` e `[1]`, `## Teste final`/`## Critérios de
 *     aceite` presentes, e a SPEC aninhada com objetivo/corpo corretos.
 *  2. O mesmo exemplo com CRLF (`\r\n`) em vez de `\n` parseia IGUAL.
 *  3. Uma SPEC.md solta válida (`interpretarSpecAprovada`) — título, objetivo,
 *     corpo a partir da primeira seção, `## Ambiente` opcional.
 *  4. SPEC sem `## Objetivo` → falta.
 *  5. SPEC sem `## Como saber que ficou certo` → falta.
 *  6. SPEC com seção "Perguntas em aberto" → falta.
 *  7. SPEC sem título (`# `) → falta.
 *  8. PLAN: fase sem `teste` → falta nomeando a fase.
 *  9. PLAN: `depende de` apontando para a frente (fase 2 depende de 5) → falta.
 *  10. PLAN: `depende de` apontando para uma fase inexistente (0) → falta.
 *  11. PLAN: `## Critérios de aceite` com "a definir" → falta (mesma regra de
 *      `ehMarcadorDeIndefinicao`).
 *  12. PLAN: `## Teste final` curto demais (< 10 chars) → falta.
 *  13. PLAN: sem nenhuma fase em `## Fases` → falta.
 *  14. PLAN: `## SPEC` com seção "Perguntas em aberto" → falta.
 *  15. PLAN: sem `## SPEC` nenhuma → falta.
 *  16. PLAN: instrução de fase com 801 caracteres (LIMITE_INSTRUCAO_FASE + 1)
 *      → falta nomeando a fase e o limite (G.25 §8: mesmo limite da Arquiteta).
 *  17. PLAN: teste de fase com 301 caracteres (LIMITE_TESTE_FASE + 1) → falta.
 *  18. PLAN: instrução e teste de fase exatamente no limite (800/300) → ok.
 *
 * Rode com `npm run test:documentos-aprovados`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'documentos-aprovados-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const { interpretarSpecAprovada, interpretarPlanoAprovado, LIMITE_INSTRUCAO_FASE, LIMITE_TESTE_FASE } = await import(
  pathToFileURL(bundlar('src/main/documentosAprovados.ts', 'documentos-aprovados')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

/** O exemplo do PADRAO §4 — um PLAN.md mínimo e válido, literal. */
const PLAN_VALIDO = `# Aviso de tarefas escondidas no listar

## SPEC
### Objetivo
Fazer \`listar\` avisar quantas tarefas fechadas ficaram de fora quando o padrão esconde as fechadas, para nada desaparecer calado.
### O pedido
"Quando o listar esconder as concluídas, quero saber quantas escondeu."
### Escopo
#### Dentro
- uma linha de aviso ao fim da listagem padrão
#### Fora
- mudar o filtro \`--estado\`
### Decisões já tomadas
- o aviso mora na camada de formatação, nunca em \`bin/\`
### Como saber que ficou certo
- num arquivo com uma aberta e duas fechadas, \`listar\` imprime a aberta e a linha "2 tarefas fechadas escondidas — use --todas para ver."

## Fases

1. **listaPadrao() em formatar.js**
   - instrução: acrescente a \`src/formatar.js\` uma função exportada \`listaPadrao(exibidas, todas)\` que delega a \`lista()\` e, quando \`todas.length > exibidas.length\`, acrescenta a linha de aviso no singular ou plural. Não altere \`lista()\`. Cubra com cinco casos em \`testar.mjs\`.
   - teste: \`node testar.mjs\` sai 0 e os cinco casos novos passam; \`git diff\` mostra \`lista()\` intacta.
   - depende de: nada

2. **listar usa listaPadrao**
   - instrução: em \`bin/tarefa.js\`, no \`case 'listar'\` sem \`--estado\`, imprima \`listaPadrao(filtrar(tarefas, 'aberta'), tarefas)\`. Com \`--estado\`, nada muda.
   - teste: caso de CLI em \`testar.mjs\` com uma aberta e duas fechadas: a saída contém o título da aberta e a linha "2 tarefas fechadas escondidas".
   - depende de: 1

## Teste final
\`node testar.mjs\` verde, e à mão: \`listar\` num arquivo com uma aberta e duas fechadas mostra uma linha e o aviso; \`listar --estado concluida\` não mostra aviso.

## Critérios de aceite
Nenhuma tarefa some sem aviso na listagem padrão; o filtro explícito continua sem aviso; \`lista()\` não foi alterada.
`

function conferirPlanoValido(r, rotulo) {
  ok(r.ok === true, `${rotulo}: ok === true, veio ${JSON.stringify(r.ok === false ? r.faltas : r.ok)}`)
  if (!r.ok) return
  ok(r.spec.titulo === 'Aviso de tarefas escondidas no listar', `${rotulo}: título da SPEC, veio "${r.spec.titulo}"`)
  ok(r.spec.objetivo.startsWith('Fazer `listar` avisar'), `${rotulo}: objetivo da SPEC, veio "${r.spec.objetivo}"`)
  ok(r.spec.corpo.startsWith('### Objetivo'), `${rotulo}: corpo da SPEC começa em "### Objetivo", veio "${r.spec.corpo.slice(0, 20)}"`)
  ok(r.spec.ambiente === undefined, 'sem "## Ambiente" no exemplo — ambiente deveria ficar ausente')
  ok(Array.isArray(r.fases) && r.fases.length === 2, `2 fases, veio ${r.fases?.length}`)
  ok(r.fases[0].nome === 'listaPadrao() em formatar.js', `nome da fase 1, veio "${r.fases[0].nome}"`)
  ok(r.fases[0].instrucao.length >= 10, 'instrução da fase 1 tem conteúdo')
  ok(r.fases[0].teste.length >= 10, 'teste da fase 1 tem conteúdo')
  ok(
    Array.isArray(r.fases[0].depende) && r.fases[0].depende.length === 0,
    `depende da fase 1 é [] ("nada"), veio ${JSON.stringify(r.fases[0].depende)}`
  )
  ok(r.fases[1].nome === 'listar usa listaPadrao', `nome da fase 2, veio "${r.fases[1].nome}"`)
  ok(
    Array.isArray(r.fases[1].depende) && r.fases[1].depende.length === 1 && r.fases[1].depende[0] === 1,
    `depende da fase 2 é [1], veio ${JSON.stringify(r.fases[1].depende)}`
  )
  ok(r.testeFinal.includes('node testar.mjs'), `testeFinal tem conteúdo, veio "${r.testeFinal.slice(0, 30)}"`)
  ok(r.criteriosAceite.includes('Nenhuma tarefa'), `criteriosAceite tem conteúdo, veio "${r.criteriosAceite.slice(0, 30)}"`)
}

console.log('\n1. o exemplo do PADRAO §4 parseia certo (2 fases, depende [] e [1], teste final, critérios)')
conferirPlanoValido(interpretarPlanoAprovado(PLAN_VALIDO), 'LF')

console.log('\n2. o mesmo exemplo com CRLF parseia igual')
conferirPlanoValido(interpretarPlanoAprovado(PLAN_VALIDO.replace(/\n/g, '\r\n')), 'CRLF')

console.log('\n3. SPEC.md solta válida')
{
  const spec = `# Página de suporte

## Objetivo
Dar ao usuário um jeito de abrir um chamado sem sair do app, porque hoje ele precisa trocar de aba e perde o contexto.

## O pedido
"Quero uma página de suporte dentro do app."

## Escopo
### Dentro
- formulário com assunto e descrição
### Fora
- chat ao vivo

## Decisões já tomadas
- o formulário manda por e-mail, sem fila própria — resolve o caso de uso de hoje

## Como saber que ficou certo
- preencher o formulário e enviar chega um e-mail no suporte com o conteúdo certo

## Ambiente (opcional)
ambiente: homologacao
branch: feat/pagina-de-suporte
`
  const r = interpretarSpecAprovada(spec)
  ok(r.ok === true, `ok === true, veio ${JSON.stringify(r.ok === false ? r.faltas : r.ok)}`)
  if (r.ok) {
    ok(r.titulo === 'Página de suporte', `título, veio "${r.titulo}"`)
    ok(r.objetivo.startsWith('Dar ao usuário'), `objetivo, veio "${r.objetivo}"`)
    ok(r.corpo.startsWith('## Objetivo'), `corpo começa na primeira seção, veio "${r.corpo.slice(0, 15)}"`)
    ok(r.ambiente === 'homologacao', `ambiente lido de "## Ambiente", veio "${r.ambiente}"`)
    ok(r.branch === 'feat/pagina-de-suporte', `branch lido de "## Ambiente", veio "${r.branch}"`)
  }
}

console.log('\n4. SPEC sem "## Objetivo" → falta')
{
  const r = interpretarSpecAprovada(`# Título\n\n## Como saber que ficou certo\n- algo verificável aqui\n`)
  ok(r.ok === false, 'ok === false')
  ok(!r.ok && r.faltas.some((f) => /objetivo/i.test(f)), `faltas menciona objetivo, veio ${JSON.stringify(r.faltas)}`)
}

console.log('\n5. SPEC sem "## Como saber que ficou certo" → falta')
{
  const r = interpretarSpecAprovada(`# Título\n\n## Objetivo\nAlgum objetivo com texto suficiente aqui.\n`)
  ok(r.ok === false, 'ok === false')
  ok(!r.ok && r.faltas.some((f) => /como saber/i.test(f)), `faltas menciona "como saber", veio ${JSON.stringify(r.faltas)}`)
}

console.log('\n6. SPEC com "Perguntas em aberto" → falta')
{
  const r = interpretarSpecAprovada(
    `# Título\n\n## Objetivo\nAlgum objetivo com texto suficiente aqui.\n\n## Como saber que ficou certo\n- algo verificável\n\n## Perguntas em aberto\n- ainda não sei qual biblioteca usar\n`
  )
  ok(r.ok === false, 'ok === false')
  ok(!r.ok && r.faltas.some((f) => /pergunta/i.test(f)), `faltas menciona pergunta em aberto, veio ${JSON.stringify(r.faltas)}`)
}

console.log('\n7. SPEC sem título → falta')
{
  const r = interpretarSpecAprovada(`## Objetivo\nAlgum objetivo com texto suficiente aqui.\n\n## Como saber que ficou certo\n- algo\n`)
  ok(r.ok === false, 'ok === false')
  ok(!r.ok && r.faltas.some((f) => /t[íi]tulo/i.test(f)), `faltas menciona título, veio ${JSON.stringify(r.faltas)}`)
}

console.log('\n8. PLAN: fase sem `teste` → falta nomeando a fase')
{
  const semTeste = PLAN_VALIDO.replace(
    '   - teste: `node testar.mjs` sai 0 e os cinco casos novos passam; `git diff` mostra `lista()` intacta.\n',
    ''
  )
  const r = interpretarPlanoAprovado(semTeste)
  ok(r.ok === false, 'ok === false')
  ok(!r.ok && r.faltas.some((f) => /fase 1 sem `teste`/.test(f)), `faltas nomeia "fase 1 sem \`teste\`", veio ${JSON.stringify(r.faltas)}`)
}

console.log('\n9. PLAN: `depende de` aponta para a frente (fase 2 depende de 5) → falta')
{
  const dependeParaFrente = PLAN_VALIDO.replace('   - depende de: 1', '   - depende de: 5')
  const r = interpretarPlanoAprovado(dependeParaFrente)
  ok(r.ok === false, 'ok === false')
  ok(
    !r.ok && r.faltas.some((f) => f.includes('fase 2 aponta para a fase 5, que vem depois')),
    `faltas nomeia a dependência para a frente, veio ${JSON.stringify(r.faltas)}`
  )
}

console.log('\n10. PLAN: `depende de` aponta para uma fase inexistente (0) → falta')
{
  const dependeInexistente = PLAN_VALIDO.replace('   - depende de: 1', '   - depende de: 0')
  const r = interpretarPlanoAprovado(dependeInexistente)
  ok(r.ok === false, 'ok === false')
  ok(
    !r.ok && r.faltas.some((f) => f.includes('fase 2 aponta para a fase 0, que não existe')),
    `faltas nomeia a fase inexistente, veio ${JSON.stringify(r.faltas)}`
  )
}

console.log('\n11. PLAN: "## Critérios de aceite" com "a definir" → falta')
{
  const comADefinir = PLAN_VALIDO.replace(
    'Nenhuma tarefa some sem aviso na listagem padrão; o filtro explícito continua sem aviso; `lista()` não foi alterada.',
    '_a definir_'
  )
  const r = interpretarPlanoAprovado(comADefinir)
  ok(r.ok === false, 'ok === false')
  ok(
    !r.ok && r.faltas.some((f) => /Crit[ée]rios de aceite/.test(f) && /indefini/.test(f)),
    `faltas menciona o marcador de indefinição nos critérios, veio ${JSON.stringify(r.faltas)}`
  )
}

console.log('\n12. PLAN: "## Teste final" curto demais → falta')
{
  const testeCurto = PLAN_VALIDO.replace(
    '`node testar.mjs` verde, e à mão: `listar` num arquivo com uma aberta e duas fechadas mostra uma linha e o aviso; `listar --estado concluida` não mostra aviso.',
    'ok'
  )
  const r = interpretarPlanoAprovado(testeCurto)
  ok(r.ok === false, 'ok === false')
  ok(!r.ok && r.faltas.some((f) => /Teste final/.test(f)), `faltas menciona o teste final curto, veio ${JSON.stringify(r.faltas)}`)
}

console.log('\n13. PLAN: sem nenhuma fase em "## Fases" → falta')
{
  const semFases = PLAN_VALIDO.replace(
    /## Fases[\s\S]*?## Teste final/,
    '## Fases\n\n(nenhuma fase ainda)\n\n## Teste final'
  )
  const r = interpretarPlanoAprovado(semFases)
  ok(r.ok === false, 'ok === false')
  ok(!r.ok && r.faltas.some((f) => /nenhuma fase/i.test(f)), `faltas menciona "nenhuma fase", veio ${JSON.stringify(r.faltas)}`)
}

console.log('\n14. PLAN: "## SPEC" com "Perguntas em aberto" → falta')
{
  const comPergunta = PLAN_VALIDO.replace(
    '### Como saber que ficou certo',
    '### Perguntas em aberto\n- ainda não sei\n### Como saber que ficou certo'
  )
  const r = interpretarPlanoAprovado(comPergunta)
  ok(r.ok === false, 'ok === false')
  ok(!r.ok && r.faltas.some((f) => /pergunta/i.test(f)), `faltas menciona pergunta em aberto na SPEC, veio ${JSON.stringify(r.faltas)}`)
}

console.log('\n15. PLAN: sem "## SPEC" nenhuma → falta')
{
  const semSpec = PLAN_VALIDO.replace(/## SPEC[\s\S]*?(?=## Fases)/, '')
  const r = interpretarPlanoAprovado(semSpec)
  ok(r.ok === false, 'ok === false')
  ok(!r.ok && r.faltas.some((f) => /## SPEC/.test(f)), `faltas menciona "## SPEC" ausente, veio ${JSON.stringify(r.faltas)}`)
}

console.log('\n16. PLAN: instrução da fase 1 com 801 caracteres (limite + 1) → falta')
{
  const instrucaoAcimaDoLimite = 'x'.repeat(LIMITE_INSTRUCAO_FASE + 1)
  const comInstrucaoAcimaDoLimite = PLAN_VALIDO.replace(
    '   - instrução: acrescente a `src/formatar.js` uma função exportada `listaPadrao(exibidas, todas)` que delega a `lista()` e, quando `todas.length > exibidas.length`, acrescenta a linha de aviso no singular ou plural. Não altere `lista()`. Cubra com cinco casos em `testar.mjs`.',
    `   - instrução: ${instrucaoAcimaDoLimite}`
  )
  const r = interpretarPlanoAprovado(comInstrucaoAcimaDoLimite)
  ok(r.ok === false, 'ok === false')
  ok(
    !r.ok &&
      r.faltas.some((f) => f.includes(`fase 1: instrução com ${LIMITE_INSTRUCAO_FASE + 1} caracteres — o limite é ${LIMITE_INSTRUCAO_FASE}`)),
    `faltas nomeia a fase, a contagem e o limite da instrução, veio ${JSON.stringify(r.faltas)}`
  )
}

console.log('\n17. PLAN: teste da fase 1 com 301 caracteres (limite + 1) → falta')
{
  const testeAcimaDoLimite = 'y'.repeat(LIMITE_TESTE_FASE + 1)
  const comTesteAcimaDoLimite = PLAN_VALIDO.replace(
    '   - teste: `node testar.mjs` sai 0 e os cinco casos novos passam; `git diff` mostra `lista()` intacta.',
    `   - teste: ${testeAcimaDoLimite}`
  )
  const r = interpretarPlanoAprovado(comTesteAcimaDoLimite)
  ok(r.ok === false, 'ok === false')
  ok(
    !r.ok &&
      r.faltas.some((f) => f.includes(`fase 1: teste com ${LIMITE_TESTE_FASE + 1} caracteres — o limite é ${LIMITE_TESTE_FASE}`)),
    `faltas nomeia a fase, a contagem e o limite do teste, veio ${JSON.stringify(r.faltas)}`
  )
}

console.log('\n18. PLAN: instrução e teste da fase 1 exatamente no limite (800/300) → ok')
{
  const instrucaoNoLimite = 'x'.repeat(LIMITE_INSTRUCAO_FASE)
  const testeNoLimite = 'y'.repeat(LIMITE_TESTE_FASE)
  const noLimite = PLAN_VALIDO.replace(
    '   - instrução: acrescente a `src/formatar.js` uma função exportada `listaPadrao(exibidas, todas)` que delega a `lista()` e, quando `todas.length > exibidas.length`, acrescenta a linha de aviso no singular ou plural. Não altere `lista()`. Cubra com cinco casos em `testar.mjs`.',
    `   - instrução: ${instrucaoNoLimite}`
  ).replace(
    '   - teste: `node testar.mjs` sai 0 e os cinco casos novos passam; `git diff` mostra `lista()` intacta.',
    `   - teste: ${testeNoLimite}`
  )
  const r = interpretarPlanoAprovado(noLimite)
  ok(r.ok === true, `ok === true, veio ${JSON.stringify(r.ok === false ? r.faltas : r.ok)}`)
  if (r.ok) {
    ok(
      r.fases[0].instrucao.length === LIMITE_INSTRUCAO_FASE,
      `instrução da fase 1 tem ${LIMITE_INSTRUCAO_FASE} caracteres, veio ${r.fases[0].instrucao.length}`
    )
    ok(
      r.fases[0].teste.length === LIMITE_TESTE_FASE,
      `teste da fase 1 tem ${LIMITE_TESTE_FASE} caracteres, veio ${r.fases[0].teste.length}`
    )
  }
}

rmSync(DIST_TESTE, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
