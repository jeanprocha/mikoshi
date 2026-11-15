/**
 * O redator do diário (ponte/redator.mjs, 06/11): o prompt leva as regras e os itens; a resposta vira frases só dos ids pedidos,
 * sem crase e no teto; um modelo que devolve lixo não derruba nada.
 *
 * npm run test:redator
 */
process.env.MIKOSHI_REDATOR_SEM_MAIN = '1'
const { promptDoLote, frasesDaResposta, redigir } = await import('../ponte/redator.mjs')

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 600)}` : ''}`)
  }
}

const itens = [
  { id: 'triagem:t-1', tipo: 'fato', texto: 'git diff --name-only HEAD deu 59 arquivos fora do commit em /var/www/x' },
  { id: 'fase:2:abc', tipo: 'fase', texto: 'Rotas de incluir, alterar e ler endereço\nNo repositório Ctrle7Api, crie as três rotas…' }
]
const p = promptDoLote(itens)
const { INSTRUCOES } = await import('../ponte/redator.mjs')
ok('as instruções proíbem caminho, linha e hash, e dizem quem é o sujeito', /caminho de arquivo/.test(INSTRUCOES) && /número de linha/.test(INSTRUCOES) && /hash/.test(INSTRUCOES) && /QUEM fez/.test(INSTRUCOES))
ok('as instruções trazem a regra de gravidade: nomes de nível, "não provado" não é "não funciona", diga a decisão da Arquiteta', /\[bloqueia\]/.test(INSTRUCOES) && /\[nit\]/.test(INSTRUCOES) && /não provado/.test(INSTRUCOES) && /decisão da Arquiteta/.test(INSTRUCOES) && /gravidade/.test(INSTRUCOES))
ok('o prompt leva cada item com id e tipo', p.includes('"id":"triagem:t-1"') && p.includes('"tipo":"fase"'))
let opcoesVistas = null
await redigir([itens[0]], (q) => ((opcoesVistas = q.options), (async function* () {})()))
ok('o sistema é só a instrução do redator, sem configuração do disco', opcoesVistas?.systemPrompt === INSTRUCOES && Array.isArray(opcoesVistas?.settingSources) && opcoesVistas.settingSources.length === 0 && opcoesVistas.tools.length === 0 && opcoesVistas.maxThinkingTokens === 0 && opcoesVistas.strictMcpConfig === true)

const r = frasesDaResposta('Claro! {"triagem:t-1": "Publicação parada: há `arquivos` fora do git.", "intruso": "x", "fase:2:abc": 42}', ['triagem:t-1', 'fase:2:abc'])
ok('só os ids pedidos e frases de texto', Object.keys(r).join() === 'triagem:t-1', JSON.stringify(r))
ok('a crase sai', r['triagem:t-1'] === 'Publicação parada: há arquivos fora do git.', r['triagem:t-1'])
ok('frase longa é cortada no teto', frasesDaResposta(`{"a": "${'x'.repeat(300)}"}`, ['a']).a.length === 120)
ok('resposta sem JSON vira nada', Object.keys(frasesDaResposta('não sei', ['a'])).length === 0)
// 06/11, prova na 6.2: o colchete repetido e a frase técnica.
const prova = frasesDaResposta('{"a":"[Chat] Aprovar o merge.","b":"[Você] Completa o docblock do método noBrasil() em PaisDoEndereco.php","c":"Publica em /var/www/html/x","d":"Commit f0d4ea9 foi feito","e":"Cria as rotas de endereço do cliente"}', ['a', 'b', 'c', 'd', 'e'])
ok('o colchete de quem fez sai da frase', prova.a === 'Aprovar o merge.', JSON.stringify(prova))
const daFase = frasesDaResposta('{"f":"O techlead remove citações do código","g":"você roda os testes"}', ['f', 'g'], new Set(['f', 'g']))
ok('a fase começa pelo verbo, sem "O techlead" nem "Você"', daFase.f === 'Remove citações do código' && daFase.g === 'Roda os testes', JSON.stringify(daFase))
ok('frase com arquivo, método, caminho ou hash é descartada', !prova.b && !prova.c && !prova.d && prova.e === 'Cria as rotas de endereço do cliente', JSON.stringify(prova))

// 06/11 (plano por tópicos): a fase volta como objeto; o exemplo pode ter o comando digitado, mas não arquivo.
const top = frasesDaResposta('{"f":{"faz":"o dev guarda notas na tarefa","exemplo":"anotar 2 \\"liguei\\" mostra anotada: Ligar","como":"a nota entra com a data de hoje"},"g":{"faz":"Muda src/x.js"},"h":{"faz":"Cria a porta","exemplo":"roda node bin/tarefa.js"}}', ['f','g','h'], new Set(['f','g','h']))
const tf = top.f ? JSON.parse(top.f) : null
ok('a fase volta com faz, exemplo e como', tf && tf.faz === 'Guarda notas na tarefa' && /anotar 2/.test(tf.exemplo) && /data de hoje/.test(tf.como), JSON.stringify(top))
ok('faz técnico descarta a fase; exemplo com arquivo fica vazio', !top.g && JSON.parse(top.h).exemplo === '', JSON.stringify(top))
// 06/11 (segunda atividade teste): o número do cartão não é hash; o nome em camelCase é de código.
const { tecnica } = await import('../ponte/redator.mjs')
ok('número de cartão não derruba a frase; hash com letra derruba', !tecnica('No cartão 1793979056539, marque a primeira opção') && tecnica('O commit f0d4ea9 entrou'))
ok('nome de função em camelCase é técnico', tecnica('Cria a função adiarPrazo') && !tecnica('Cria o comando adiar'))

const falsoQuery = () =>
  (async function* () {
    yield { type: 'result', subtype: 'success', result: '{"triagem:t-1":"Frase."}', total_cost_usd: 0.0012 }
  })()
const red = await redigir(itens, falsoQuery)
ok('redigir devolve as frases e o custo', red.ok && red.frases['triagem:t-1'] === 'Frase.' && red.custoUsd === 0.0012, JSON.stringify(red))
ok('lote vazio não chama o modelo', (await redigir([], () => { throw new Error('não devia chamar') })).ok)

console.log(`\n${falhas === 0 ? `OK — ${total} verificações` : `${falhas} FALHA(S) em ${total} verificações`}`)
process.exit(falhas === 0 ? 0 : 1)
