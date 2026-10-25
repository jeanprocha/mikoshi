#!/usr/bin/env node
/**
 * TESTE SECO do G.28 §3 E9 (docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3,
 * "modelo por fase mecânico") — `modeloSugeridoParaFase`/`resolverModeloDaFase`
 * em `src/main/arquiteta.ts`. Puras: instrução e tentativa entrando, `{
 * modelo, motivo }` saindo — sem sessão, sem SDK, sem rede.
 *
 * O que prova, em ordem:
 *  1. Instrução curta citando um único arquivo `.md` → haiku — pela regra
 *     GERAL (curta + um arquivo só), não por ser documentação: G.25 §15 item
 *     1 (rodada 4i, item d1) tirou o ramo "só .md/.txt basta sozinho".
 *  2. Instrução curta citando um único arquivo `.txt` → haiku (mesma regra).
 *  3. Instrução curta (< 400 caracteres) citando UM único arquivo de código
 *     → haiku, motivo menciona "menos de 400 caracteres e um único arquivo".
 *  4. Instrução LONGA (≥ 400 caracteres) citando um único arquivo de código
 *     → sonnet (o padrão — a regra do "curta" exige as DUAS condições).
 *  5. Instrução curta citando DOIS arquivos de código → sonnet (a regra do
 *     "um único arquivo" exige exatamente um).
 *  6. Instrução citando um arquivo `.md` E um `.js` juntos → sonnet (dois
 *     arquivos não é "um único" — documentação não dá passe livre).
 *  7. Instrução sem nenhum arquivo citado → sonnet (padrão; a regra de haiku
 *     não bate sem arquivo pra medir).
 *  8. 2ª tentativa de uma fase cuja base seria haiku (curta, um `.md`) →
 *     sobe um degrau para sonnet, motivo menciona "2ª tentativa".
 *  9. 2ª tentativa de uma fase cuja base seria sonnet (padrão) → sobe para
 *     opus.
 *  10. 3ª tentativa continua subindo só até opus — não estoura o topo da
 *      escada (`MODELOS` tem só três degraus).
 *  11. `resolverModeloDaFase`: sem `modelo` pedido → usa a sugestão, sem
 *      aviso.
 *  12. `resolverModeloDaFase`: `modelo` pedido ACIMA do sugerido (opus onde
 *      a régua sugere sonnet) → usa o pedido, motivo diz "pedido pela
 *      Arquiteta, acima do sugerido", sem aviso.
 *  13. `resolverModeloDaFase`: `modelo` pedido ABAIXO do sugerido (haiku
 *      onde a régua sugere sonnet) → IGNORADO — mantém o sugerido, e o
 *      `aviso` diz que a descida não foi aceita.
 *  14. `resolverModeloDaFase`: `modelo` pedido IGUAL ao sugerido → usa o
 *      sugerido, motivo da sugestão original (nada a destacar), sem aviso.
 *
 * Rode com `npm run test:modelo-por-fase`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'modelo-por-fase-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: ['@anthropic-ai/claude-agent-sdk', 'zod', ...EXTERNOS_DE_TESTE],
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const { modeloSugeridoParaFase, resolverModeloDaFase, faseExigeRodarTeste } = await import(
  pathToFileURL(bundlar('src/main/arquiteta.ts', 'arquiteta')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

console.log('\n1. curta e um único `.md` → haiku (regra geral, não é mais "documentação basta sozinha")')
{
  const r = modeloSugeridoParaFase(
    { instrucao: 'Em `docs/README.md`, acrescente um parágrafo curto explicando o comando novo.' },
    1
  )
  ok(r.modelo === 'claude-haiku-4-5', `modelo é haiku, veio "${r.modelo}"`)
  // G.25 §15 item 1 (rodada 4i, item d1): o motivo não fala mais em
  // ".md/.txt" — é a MESMA regra de "curta e um único arquivo" de qualquer
  // fase, documentação incluída.
  ok(
    r.motivo.includes('400') && r.motivo.includes('único arquivo'),
    `motivo menciona o critério geral (curta + um arquivo), veio "${r.motivo}"`
  )
}

console.log('\n2. só cita `.txt` → haiku')
{
  const r = modeloSugeridoParaFase({ instrucao: 'Atualize `CHANGELOG.txt` com a linha da versão nova.' }, 1)
  ok(r.modelo === 'claude-haiku-4-5', `modelo é haiku, veio "${r.modelo}"`)
}

console.log('\n3. curta (< 400) e um único arquivo de código → haiku')
{
  const instrucao = 'Em `src/formatar.js`, exporte `listaPadrao(exibidas, todas)` que delega a `lista()`.'
  ok(instrucao.length < 400, 'fixture: instrução tem menos de 400 caracteres')
  const r = modeloSugeridoParaFase({ instrucao }, 1)
  ok(r.modelo === 'claude-haiku-4-5', `modelo é haiku, veio "${r.modelo}"`)
  ok(r.motivo.includes('400') && r.motivo.includes('único arquivo'), `motivo menciona o critério, veio "${r.motivo}"`)
}

console.log('\n4. LONGA (>= 400) e um único arquivo de código → sonnet (padrão)')
{
  const instrucao = `Em \`src/formatar.js\`, exporte \`listaPadrao(exibidas, todas)\`. ${'x'.repeat(400)}`
  ok(instrucao.length >= 400, 'fixture: instrução tem 400 caracteres ou mais')
  const r = modeloSugeridoParaFase({ instrucao }, 1)
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet, veio "${r.modelo}"`)
}

console.log('\n5. curta e DOIS arquivos de código → sonnet (não é "um único")')
{
  const r = modeloSugeridoParaFase(
    { instrucao: 'Em `src/formatar.js` e `bin/tarefa.js`, ligue a função nova ao comando.' },
    1
  )
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet, veio "${r.modelo}"`)
}

console.log('\n6. um `.md` E um `.js` juntos → sonnet (dois arquivos não é "um único")')
{
  const r = modeloSugeridoParaFase(
    { instrucao: 'Em `docs/README.md` e `src/formatar.js`, documente e implemente a função nova.' },
    1
  )
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet, veio "${r.modelo}"`)
}

console.log('\n7. nenhum arquivo citado → sonnet (padrão)')
{
  const r = modeloSugeridoParaFase({ instrucao: 'Investigue por que o teste está instável e relate a causa.' }, 1)
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet, veio "${r.modelo}"`)
  ok(r.motivo.includes('padrão'), `motivo diz "padrão", veio "${r.motivo}"`)
}

console.log('\n8. 2ª tentativa de uma base haiku (curta, um `.md`) → sobe para sonnet')
{
  const r = modeloSugeridoParaFase({ instrucao: 'Em `docs/README.md`, corrija o parágrafo do comando.' }, 2)
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet, veio "${r.modelo}"`)
  ok(r.motivo.includes('2ª tentativa'), `motivo menciona a 2ª tentativa, veio "${r.motivo}"`)
}

console.log('\n9. 2ª tentativa de uma base sonnet (padrão) → sobe para opus')
{
  const r = modeloSugeridoParaFase({ instrucao: 'Investigue por que o teste está instável e relate a causa.' }, 2)
  ok(r.modelo === 'claude-opus-5', `modelo é opus, veio "${r.modelo}"`)
}

console.log('\n10. 3ª tentativa não estoura o topo da escada (fica em opus)')
{
  const r = modeloSugeridoParaFase({ instrucao: 'Investigue por que o teste está instável e relate a causa.' }, 3)
  ok(r.modelo === 'claude-opus-5', `modelo continua opus, veio "${r.modelo}"`)
}

console.log('\n11. resolverModeloDaFase sem `modelo` pedido → usa a sugestão, sem aviso')
{
  const r = resolverModeloDaFase('Investigue por que o teste está instável e relate a causa.', 1, undefined)
  ok(r.modelo === 'claude-sonnet-5', `modelo é o sugerido (sonnet), veio "${r.modelo}"`)
  ok(r.aviso === '', `sem aviso, veio "${r.aviso}"`)
}

console.log('\n12. resolverModeloDaFase com `modelo` ACIMA do sugerido → usa o pedido, sem aviso')
{
  const r = resolverModeloDaFase('Investigue por que o teste está instável e relate a causa.', 1, 'claude-opus-5')
  ok(r.modelo === 'claude-opus-5', `modelo é o pedido (opus), veio "${r.modelo}"`)
  ok(r.motivo.includes('acima do sugerido'), `motivo diz "acima do sugerido", veio "${r.motivo}"`)
  ok(r.aviso === '', `sem aviso — subir é permitido, veio "${r.aviso}"`)
}

console.log('\n13. resolverModeloDaFase com `modelo` ABAIXO do sugerido → ignorado, com aviso')
{
  const r = resolverModeloDaFase('Investigue por que o teste está instável e relate a causa.', 1, 'claude-haiku-4-5')
  ok(r.modelo === 'claude-sonnet-5', `mantém o sugerido (sonnet), veio "${r.modelo}"`)
  ok(r.aviso.includes('não é permitido'), `aviso diz que descer não é permitido, veio "${r.aviso}"`)
}

console.log('\n14. resolverModeloDaFase com `modelo` IGUAL ao sugerido → usa o sugerido, sem aviso')
{
  const r = resolverModeloDaFase('Investigue por que o teste está instável e relate a causa.', 1, 'claude-sonnet-5')
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet, veio "${r.modelo}"`)
  ok(r.aviso === '', `sem aviso, veio "${r.aviso}"`)
}

console.log('\n15. G.25 §11/§15 — instrução REAL da fase 3 de docs/exemplos/PLAN-laboratorio-renomear.md (408 caracteres) → sonnet')
{
  // Copiada do PLAN: cita `README.md` fora de qualquer exemplo de comando
  // (deve contar) e `bin/tarefa.js` só DENTRO de um exemplo `node ...`
  // entre crases (não deve contar) — a exclusão do exemplo continua valendo
  // (é o que o teste 17, abaixo, prova isolado, com uma instrução curta).
  //
  // G.25 §15 item 1 (rodada 4i, item d1): esta instrução tem 408 caracteres
  // — passou dos 400 — e ANTES desta rodada isso não importava: "só cita
  // README.md" bastava sozinho para haiku. Agora documentação não tem mais
  // passe livre: com 408 caracteres ela cai no ramo "padrão" como qualquer
  // fase, e vai para sonnet.
  const instrucao =
    'em `README.md`, acrescente `node bin/tarefa.js renomear 1 "comprar pão integral"` à lista de "Rodar", logo depois de `reabrir 1`, e um parágrafo curto no tom dos existentes: `renomear N <novo título>` troca o título mantendo número, estado, prazo, prioridade e dependência; funciona em tarefa fechada também; título vazio é recusado com `erro: tarefa precisa de título` e código 1. Nada mais muda no arquivo.'
  ok(instrucao.length >= 400, `fixture: instrução tem 400 caracteres ou mais (${instrucao.length})`)
  const r = modeloSugeridoParaFase({ instrucao }, 1)
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet (408 caracteres, documentação não basta mais sozinha), veio "${r.modelo}"`)
  ok(r.motivo.includes('padrão'), `motivo diz "padrão", veio "${r.motivo}"`)
}

console.log('\n16. exemplo de comando `git diff --stat` sozinho, sem arquivo real citado → sonnet (padrão, zero arquivo tocado)')
{
  const r = modeloSugeridoParaFase(
    { instrucao: 'Rode `git diff --stat` para conferir o que mudou e relate se bateu com o esperado.' },
    1
  )
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet (nenhum arquivo tocado, só o comando de exemplo), veio "${r.modelo}"`)
  ok(r.motivo.includes('padrão'), `motivo diz "padrão", veio "${r.motivo}"`)
}

console.log('\n17. `npm test` OU `grep -n foo src/x.js` como exemplo não conta como arquivo, mas o MESMO arquivo citado fora do exemplo continua contando')
{
  const r = modeloSugeridoParaFase(
    {
      instrucao:
        'Em `src/formatar.js`, corrija o bug relatado. Depois rode `npm test` e confirme com `grep -n formatar src/formatar.js` que a função aparece.'
    },
    1
  )
  ok(r.modelo === 'claude-haiku-4-5', `modelo é haiku (um único arquivo de código, curto) — arquivo fora do exemplo ainda conta, veio "${r.modelo}"`)
}

console.log('\n18. README com 640 caracteres → sonnet (G.25 §15 item 1, rodada 4i item d1)')
{
  // G.25 §15 item 1: a fase 6 do §15 (README, 640 caracteres, régua ANTIGA
  // "só .md/.txt basta sozinho") escreveu o CONTRÁRIO da instrução — um
  // README codifica regra de comportamento, e o erro custou um ciclo de
  // review inteiro numa fase de 37s. Este teste fixa o caso concreto que
  // motivou a mudança: documentação, um arquivo `.md` só, 640 caracteres →
  // sonnet. O caso de Haiku para documentação CURTA continua no teste 1.
  const instrucao =
    'Em `README.md`, reescreva a seção "Como rodar" para descrever com precisão o comportamento de `--vencidas`: ele SOMA à listagem tarefas vencidas que já estariam fora do filtro atual (não troca o filtro, e não é o mesmo que `--todas`, que ignora prazo por completo). Cubra o caso de `--vencidas` combinado com `--projeto` e com `--prioridade`, e feche com um exemplo de saída mostrando uma tarefa vencida aparecendo mesmo fora da janela do filtro base — inclua também uma frase avisando que a ordem da listagem não muda quando a flag entra. Mantenha o tom do resto do arquivo — direto, sem jargão, sem exagerar no tamanho do parágrafo novo.'
  ok(instrucao.length >= 600 && instrucao.length <= 700, `fixture: instrução perto de 640 caracteres (veio ${instrucao.length})`)
  const arquivos = (instrucao.match(/`([^`]+\.(md|txt))`/g) ?? []).length
  ok(arquivos === 1, `fixture: cita um único arquivo .md/.txt (achou ${arquivos})`)
  const r = modeloSugeridoParaFase({ instrucao }, 1)
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet (documentação longa não é mais Haiku só por ser .md/.txt), veio "${r.modelo}"`)
  ok(r.motivo.includes('padrão'), `motivo diz "padrão", veio "${r.motivo}"`)
}

console.log('\n19. fase curta de um arquivo COM teste a rodar → sonnet, nunca haiku (2026-10-25: uma fase de teste dada ao Haiku voltou sem o teste rodado)')
{
  const instrucao = 'Em `src/formatar.js`, exporte `listaPadrao(exibidas, todas)` que delega a `lista()`.'
  ok(modeloSugeridoParaFase({ instrucao }, 1).modelo === 'claude-haiku-4-5', 'sem a marca, a régua continua dando haiku (o comportamento de antes não mudou)')
  const r = modeloSugeridoParaFase({ instrucao, exigeRodarTeste: true }, 1)
  ok(r.modelo === 'claude-sonnet-5', `com teste a rodar vai para sonnet, veio "${r.modelo}"`)
  ok(r.motivo.includes('teste a rodar'), `o motivo registra o porquê, veio "${r.motivo}"`)
  const r2 = modeloSugeridoParaFase({ instrucao, exigeRodarTeste: true }, 2)
  ok(r2.modelo === 'claude-opus-5' && r2.motivo.includes('2ª tentativa'), 'a 2ª tentativa continua subindo a partir do sonnet')
}

console.log('\n20. a Arquiteta PEDE haiku para fase com teste a rodar → ignorado, com o porquê no motivo e no aviso')
{
  const instrucao = 'Em `src/formatar.js`, exporte `listaPadrao(exibidas, todas)` que delega a `lista()`.'
  const r = resolverModeloDaFase(instrucao, 1, 'claude-haiku-4-5', true)
  ok(r.modelo === 'claude-sonnet-5', `usa sonnet, veio "${r.modelo}"`)
  ok(r.motivo.includes('haiku pedido e ignorado') && r.motivo.includes('teste a rodar'), `o motivo gravado na fase diz por quê, veio "${r.motivo}"`)
  ok(r.aviso.includes('Haiku não roda o teste'), 'o aviso à Arquiteta diz por quê')
  const sem = resolverModeloDaFase(instrucao, 1, undefined, true)
  ok(sem.modelo === 'claude-sonnet-5' && sem.aviso === '', 'sem pedido: sonnet, sem aviso')
  const sobe = resolverModeloDaFase(instrucao, 1, 'claude-opus-5', true)
  ok(sobe.modelo === 'claude-opus-5', 'subir para opus continua permitido')
  const doc = resolverModeloDaFase('Em `docs/README.md`, acrescente uma linha.', 1, 'claude-haiku-4-5', false)
  ok(doc.modelo === 'claude-haiku-4-5' && doc.aviso === '', 'fase sem teste a rodar (documentação curta) continua aceitando haiku')
}

console.log('\n21. faseExigeRodarTeste: código com `teste` preenchido sim; documentação e teste vazio não')
{
  ok(faseExigeRodarTeste({ teste: 'rodar `npm test` e ver passar' }) === true, 'fase de código com teste')
  ok(faseExigeRodarTeste({ teste: 'rodar `npm test`', documentacao: true }) === false, 'fase de documentação: não')
  ok(faseExigeRodarTeste({ teste: '   ' }) === false && faseExigeRodarTeste({}) === false, 'teste vazio ou ausente: não')
}

rmSync(DIST_TESTE, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
