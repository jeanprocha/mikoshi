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
 * G.28 §3 E5 (docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3, "SPEC com
 * critérios testáveis e rastreabilidade fase → critério"):
 *  19. SPEC com `- C3: texto` explícito → `criterios` com o `id` exato,
 *      fora de ordem.
 *  20. SPEC com bullets soltos, sem identificador nenhum (formato anterior a
 *      esta mudança) → `criterios` numerados por POSIÇÃO (`C1`, `C2`…) —
 *      compatibilidade.
 *  21. PLAN: critério da SPEC (`C2`) não citado por `atende` de fase nenhuma
 *      → falta "C2 não é atendido por nenhuma fase".
 *  22. PLAN: fase declara `atende: C9`, que não existe na SPEC → falta
 *      nomeando a fase e o critério inexistente.
 *  23. PLAN: uma fase sem a linha `atende` nenhuma, com outras fases do MESMO
 *      plano declarando `atende` → falta nomeando SÓ aquela fase (não é a
 *      compatibilidade do caso 24).
 *  24. PLAN: NENHUMA fase declara `atende` (formato anterior a esta mudança)
 *      → UMA falta só, pedindo o formato novo — não uma por fase nem uma por
 *      critério.
 *  25. PLAN: `atende: nada` numa fase → `atende: []`, sem falta (fase de
 *      infraestrutura).
 *  25b. PLAN: `atende: nada (comentário)` e `depende de: nada (comentário)`
 *      — o valor só precisa COMEÇAR com "nada"; o que vem depois do
 *      parêntese é comentário, não lista. Ambos viram `[]`.
 *  26. `/exec-spec` (G.28 §3 E5, src/main/index.ts): o literal `documento`
 *      que `entregarAArquiteta` recebe — montado aqui com o MESMO espalhamento
 *      condicional de `index.ts` (`...(resultado.criterios?.length ? {
 *      criterios: resultado.criterios } : {})`) — leva `criterios` até a
 *      Arquiteta quando a SPEC tem critérios numerados, e OMITE o campo
 *      (não `criterios: []`) quando a SPEC não tem nenhum.
 *
 * Rode com `npm run test:documentos-aprovados`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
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
- C1: quando o padrão esconder tarefas concluídas, \`listar\` deve imprimir a linha "N tarefas fechadas escondidas — use --todas para ver." ao final
- C2: quando \`--estado\` for usado explicitamente, \`listar\` não deve imprimir a linha de aviso

## Fases

1. **listaPadrao() em formatar.js**
   - instrução: acrescente a \`src/formatar.js\` uma função exportada \`listaPadrao(exibidas, todas)\` que delega a \`lista()\` e, quando \`todas.length > exibidas.length\`, acrescenta a linha de aviso no singular ou plural. Não altere \`lista()\`. Cubra com cinco casos em \`testar.mjs\`.
   - teste: \`node testar.mjs\` sai 0 e os cinco casos novos passam; \`git diff\` mostra \`lista()\` intacta.
   - depende de: nada
   - atende: nada (a função ainda não está ligada ao CLI — nenhum critério fica observável sozinha; quem liga é a fase 2)

2. **listar usa listaPadrao**
   - instrução: em \`bin/tarefa.js\`, no \`case 'listar'\` sem \`--estado\`, imprima \`listaPadrao(filtrar(tarefas, 'aberta'), tarefas)\`. Com \`--estado\`, nada muda.
   - teste: caso de CLI em \`testar.mjs\` com uma aberta e duas fechadas: a saída contém o título da aberta e a linha "2 tarefas fechadas escondidas".
   - depende de: 1
   - atende: C1, C2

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
  ok(
    Array.isArray(r.spec.criterios) &&
      r.spec.criterios.length === 2 &&
      r.spec.criterios[0].id === 'C1' &&
      r.spec.criterios[1].id === 'C2',
    `criterios da SPEC é [C1, C2], veio ${JSON.stringify(r.spec.criterios)}`
  )
  ok(Array.isArray(r.fases) && r.fases.length === 2, `2 fases, veio ${r.fases?.length}`)
  ok(r.fases[0].nome === 'listaPadrao() em formatar.js', `nome da fase 1, veio "${r.fases[0].nome}"`)
  ok(r.fases[0].instrucao.length >= 10, 'instrução da fase 1 tem conteúdo')
  ok(r.fases[0].teste.length >= 10, 'teste da fase 1 tem conteúdo')
  ok(
    Array.isArray(r.fases[0].depende) && r.fases[0].depende.length === 0,
    `depende da fase 1 é [] ("nada"), veio ${JSON.stringify(r.fases[0].depende)}`
  )
  ok(
    Array.isArray(r.fases[0].atende) && r.fases[0].atende.length === 0,
    `atende da fase 1 é [] ("nada"), veio ${JSON.stringify(r.fases[0].atende)}`
  )
  ok(r.fases[1].nome === 'listar usa listaPadrao', `nome da fase 2, veio "${r.fases[1].nome}"`)
  ok(
    Array.isArray(r.fases[1].depende) && r.fases[1].depende.length === 1 && r.fases[1].depende[0] === 1,
    `depende da fase 2 é [1], veio ${JSON.stringify(r.fases[1].depende)}`
  )
  ok(
    Array.isArray(r.fases[1].atende) &&
      r.fases[1].atende.length === 2 &&
      r.fases[1].atende[0] === 'C1' &&
      r.fases[1].atende[1] === 'C2',
    `atende da fase 2 é [C1, C2], veio ${JSON.stringify(r.fases[1].atende)}`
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

console.log('\n19. SPEC com "- C3: texto" explícito, fora de ordem → criterios com o id exato')
{
  const spec = `# Título\n\n## Objetivo\nAlgum objetivo com texto suficiente aqui.\n\n## Como saber que ficou certo\n- C3: texto do terceiro critério\n- C1: texto do primeiro critério\n`
  const r = interpretarSpecAprovada(spec)
  ok(r.ok === true, `ok === true, veio ${JSON.stringify(r.ok === false ? r.faltas : r.ok)}`)
  if (r.ok) {
    ok(r.criterios.length === 2, `2 critérios, veio ${r.criterios.length}`)
    ok(
      r.criterios[0].id === 'C3' && r.criterios[0].texto === 'texto do terceiro critério',
      `1º critério é C3, veio ${JSON.stringify(r.criterios[0])}`
    )
    ok(
      r.criterios[1].id === 'C1' && r.criterios[1].texto === 'texto do primeiro critério',
      `2º critério é C1, veio ${JSON.stringify(r.criterios[1])}`
    )
  }
}

console.log('\n19b. 25/10: "C1. texto", "C2: texto" e "- **C3**: texto" também são critérios (a mesma função da VPS, criterios.ts)')
{
  const spec = `# Título\n\n## Objetivo\nAlgum objetivo com texto suficiente aqui.\n\n## Como saber que ficou certo\nC1. texto do primeiro critério\nC2: texto do segundo critério\n- **C3**: texto do terceiro critério\n- C4. texto do quarto critério\n`
  const r = interpretarSpecAprovada(spec)
  ok(r.ok === true, `ok === true, veio ${JSON.stringify(r.ok === false ? r.faltas : r.ok)}`)
  if (r.ok) {
    ok(r.criterios.map((c) => c.id).join() === 'C1,C2,C3,C4', `ids C1..C4 (sem renumerar por posição), veio ${JSON.stringify(r.criterios)}`)
    ok(r.criterios.every((c, i) => c.texto === `texto do ${['primeiro', 'segundo', 'terceiro', 'quarto'][i]} critério`), `os textos vêm sem o identificador, veio ${JSON.stringify(r.criterios)}`)
  }
}

console.log('\n20. SPEC com bullets soltos, sem identificador nenhum → criterios numerados por posição (compatibilidade)')
{
  const spec = `# Título\n\n## Objetivo\nAlgum objetivo com texto suficiente aqui.\n\n## Como saber que ficou certo\n- primeiro critério sem id\n- segundo critério sem id\n`
  const r = interpretarSpecAprovada(spec)
  ok(r.ok === true, `ok === true, veio ${JSON.stringify(r.ok === false ? r.faltas : r.ok)}`)
  if (r.ok) {
    ok(
      r.criterios.length === 2 && r.criterios[0].id === 'C1' && r.criterios[1].id === 'C2',
      `criterios numerados por posição [C1, C2], veio ${JSON.stringify(r.criterios)}`
    )
  }
}

console.log('\n21. PLAN: critério C2 não citado por `atende` de fase nenhuma → falta')
{
  const semC2 = PLAN_VALIDO.replace('   - atende: C1, C2', '   - atende: C1')
  const r = interpretarPlanoAprovado(semC2)
  ok(r.ok === false, 'ok === false')
  ok(
    !r.ok && r.faltas.some((f) => f.includes('C2 não é atendido por nenhuma fase')),
    `faltas nomeia C2 sem fase, veio ${JSON.stringify(r.faltas)}`
  )
}

console.log('\n22. PLAN: fase declara `atende: C9`, que não existe na SPEC → falta')
{
  const comCriterioInexistente = PLAN_VALIDO.replace('   - atende: C1, C2', '   - atende: C1, C9')
  const r = interpretarPlanoAprovado(comCriterioInexistente)
  ok(r.ok === false, 'ok === false')
  ok(
    !r.ok && r.faltas.some((f) => f.includes('fase 2') && f.includes('atende: C9') && f.includes('não existe')),
    `faltas nomeia a fase e o critério inexistente, veio ${JSON.stringify(r.faltas)}`
  )
}

console.log('\n23. PLAN: uma fase sem `atende`, com a outra do mesmo plano declarando → falta só daquela fase')
{
  const semAtendeNaFase1 = PLAN_VALIDO.replace(
    '   - atende: nada (a função ainda não está ligada ao CLI — nenhum critério fica observável sozinha; quem liga é a fase 2)\n',
    ''
  )
  const r = interpretarPlanoAprovado(semAtendeNaFase1)
  ok(r.ok === false, 'ok === false')
  ok(
    !r.ok && r.faltas.some((f) => f.includes('fase 1') && f.includes('sem `atende`')),
    `faltas nomeia a fase 1 sem atende, veio ${JSON.stringify(r.faltas)}`
  )
  ok(
    !r.ok && !r.faltas.some((f) => f.includes('formato novo')),
    'não é a falta única de compatibilidade — a fase 2 declarou atende, então o formato já é o novo'
  )
}

console.log('\n24. PLAN: NENHUMA fase declara `atende` (formato anterior) → UMA falta só, pedindo o formato novo')
{
  const semAtendeNenhuma = PLAN_VALIDO.replace(
    '   - atende: nada (a função ainda não está ligada ao CLI — nenhum critério fica observável sozinha; quem liga é a fase 2)\n',
    ''
  ).replace('   - atende: C1, C2\n', '')
  const r = interpretarPlanoAprovado(semAtendeNenhuma)
  ok(r.ok === false, 'ok === false')
  const faltasAtende = r.ok ? [] : r.faltas.filter((f) => /atende/i.test(f))
  ok(faltasAtende.length === 1, `só UMA falta sobre atende, veio ${JSON.stringify(faltasAtende)}`)
  ok(
    !!faltasAtende[0] && faltasAtende[0].includes('formato novo'),
    `a falta única pede o formato novo, veio "${faltasAtende[0]}"`
  )
}

console.log('\n25. PLAN: `atende: nada` numa fase → atende: [], sem falta (já coberto por 1/2, aqui só o valor isolado)')
{
  const r = interpretarPlanoAprovado(PLAN_VALIDO)
  ok(r.ok === true, `ok === true, veio ${JSON.stringify(r.ok === false ? r.faltas : r.ok)}`)
  if (r.ok) {
    ok(
      Array.isArray(r.fases[0].atende) && r.fases[0].atende.length === 0,
      `"atende: nada" vira [], veio ${JSON.stringify(r.fases[0].atende)}`
    )
  }
}

console.log(
  '\n25b. PLAN: `atende: nada (comentário com "C1"/"C2" dentro)` → [] (o parêntese não é lista de critérios)'
)
{
  // O comentário cita "C1" e "C2" por extenso — o parser antigo (que só
  // tratava "nada" exato como vazio) caía no caminho de tokenizar a frase
  // inteira e "C1"/"C2" batiam o formato de token válido, sendo lidos como
  // se a fase realmente atendesse os dois. O correto é: começou com "nada",
  // then o resto é comentário, ponto.
  const comComentario = PLAN_VALIDO.replace(
    '   - atende: nada (a função ainda não está ligada ao CLI — nenhum critério fica observável sozinha; quem liga é a fase 2)',
    '   - atende: nada (domínio; C1 e C2 ficam observáveis na fase 5)'
  )
  const r = interpretarPlanoAprovado(comComentario)
  // A fase 2 continua declarando "atende: C1, C2" sem mudança nenhuma —
  // então C1 e C2 seguem atendidos e o plano continua válido. Se o parser
  // tivesse o bug (lendo "C1"/"C2" do comentário como se a FASE 1 os
  // atendesse também), o resultado seria o mesmo `ok === true` aqui — o
  // bug só aparece no valor de `atende` da fase 1, conferido abaixo.
  ok(r.ok === true, `ok === true, veio ${JSON.stringify(r.ok === false ? r.faltas : r.ok)}`)
  if (r.ok) {
    ok(
      Array.isArray(r.fases[0].atende) && r.fases[0].atende.length === 0,
      `"atende: nada (comentário com C1/C2)" vira [], veio ${JSON.stringify(r.fases[0].atende)}`
    )
  }
}

console.log('\n25c. PLAN: `depende de: nada (comentário com um número dentro)` → depende: [] (idem, não é dependência)')
{
  // O comentário da fase 1 cita "fase 2" — o parser antigo tokenizava a
  // frase inteira em busca de números e leria "2" como dependência real,
  // e como a fase 1 (número 1) "dependendo" da fase 2 (que vem depois) é
  // inválido, isso vazava como falta "aponta para a fase 2, que vem depois".
  const comComentario = PLAN_VALIDO.replace(
    '   - depende de: nada',
    '   - depende de: nada (a fase 2 é quem usa o que esta fase cria)'
  )
  const r = interpretarPlanoAprovado(comComentario)
  ok(r.ok === true, `ok === true, veio ${JSON.stringify(r.ok === false ? r.faltas : r.ok)}`)
  if (r.ok) {
    ok(
      Array.isArray(r.fases[0].depende) && r.fases[0].depende.length === 0,
      `"depende de: nada (comentário)" vira [], veio ${JSON.stringify(r.fases[0].depende)}`
    )
  }
}

console.log(
  '\n26. /exec-spec: o literal `documento` de index.ts leva `criterios` até a Arquiteta quando a SPEC os declara'
)
{
  // Mesma montagem do bloco `comando.comando === 'exec-spec'` em
  // src/main/index.ts — reproduzida aqui, não importada (é código inline
  // dentro do handler do chat, sem export), para provar que o `resultado`
  // do parser chega íntegro ao objeto entregue a `entregarAArquiteta`.
  const montarDocumento = (resultado) => ({
    titulo: resultado.titulo,
    objetivo: resultado.objetivo,
    corpo: resultado.corpo,
    ...(resultado.criterios?.length ? { criterios: resultado.criterios } : {}),
    ...(resultado.ambiente ? { ambiente: resultado.ambiente } : {}),
    ...(resultado.branch ? { branch: resultado.branch } : {})
  })

  const specComCriterios = `# Título\n\n## Objetivo\nAlgum objetivo com texto suficiente aqui.\n\n## Como saber que ficou certo\n- C1: primeiro critério\n- C2: segundo critério\n`
  const rComCriterios = interpretarSpecAprovada(specComCriterios)
  ok(rComCriterios.ok === true, `SPEC com critérios parseia, veio ${JSON.stringify(rComCriterios.ok === false ? rComCriterios.faltas : rComCriterios.ok)}`)
  if (rComCriterios.ok) {
    const documento = montarDocumento(rComCriterios)
    ok(
      Array.isArray(documento.criterios) &&
        documento.criterios.length === 2 &&
        documento.criterios[0].id === 'C1' &&
        documento.criterios[1].id === 'C2',
      `documento.criterios é [C1, C2], veio ${JSON.stringify(documento.criterios)}`
    )
  }

  const specSemComoSaberComLista = `# Título\n\n## Objetivo\nAlgum objetivo com texto suficiente aqui.\n\n## Como saber que ficou certo\nprosa solta, sem lista de critérios nenhuma aqui.\n`
  const rSemCriterios = interpretarSpecAprovada(specSemComoSaberComLista)
  ok(
    rSemCriterios.ok === true,
    `SPEC sem lista de critérios ainda parseia, veio ${JSON.stringify(rSemCriterios.ok === false ? rSemCriterios.faltas : rSemCriterios.ok)}`
  )
  if (rSemCriterios.ok) {
    ok(rSemCriterios.criterios.length === 0, `parser devolve criterios: [], veio ${JSON.stringify(rSemCriterios.criterios)}`)
    const documento = montarDocumento(rSemCriterios)
    ok(
      !('criterios' in documento),
      `documento OMITE "criterios" (não manda [] vazio), veio ${JSON.stringify(Object.keys(documento))}`
    )
  }
}

rmSync(DIST_TESTE, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
