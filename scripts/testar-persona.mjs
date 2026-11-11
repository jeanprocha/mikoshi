#!/usr/bin/env node
/**
 * TESTE SECO da persona (etapa 9.1, docs/G9-CABINE.md §4 9.1 e §4 9.8 item 1).
 *
 * Seco quer dizer: nenhuma sessão de modelo é aberta, nenhum dólar é gasto.
 * O que esta etapa entrega é mecânico (ler um arquivo, parsear seções,
 * sortear sem repetir, montar uma string), e mecanismo se testa
 * mecanicamente.
 *
 * `src/main/persona.ts` e `src/main/agent.ts` não têm dependência de
 * Electron (só `fs`, `path` e o SDK da Claude), então dá para testar o
 * código de verdade sem subir o app: bundlamos os dois com esbuild (mesma
 * ferramenta que já monta a ponte, ver `build:ponte:*` no package.json) e
 * importamos o bundle, como `testar-envelope.mjs` faz com `envelope.ts`.
 *
 * O que ele prova, em ordem (uma seção por item do pedido):
 *
 *  1. A semente (`ponte/persona.md`) parseia e tem as nove seções que a
 *     9.1 pede.
 *  2. `frasesDeReconhecimento()` devolve pelo menos 8 frases distintas, cada
 *     uma com menos de 40 caracteres.
 *  3. `sortearFrase()` nunca repete a frase anterior, em 200 sorteios.
 *  4. `carregarPersona()` cria o arquivo vivo a partir da semente quando ele
 *     não existe, e NUNCA sobrescreve um vivo que o Jean já editou.
 *  5. O system prompt montado por `agent.ts` contém a persona e não contém
 *     mais a linha antiga ("tom natural e direto").
 *
 * Rode com `npm run test:persona`.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

// O bundle tem de morar DENTRO do repositório, não em `os.tmpdir()`: node
// resolve um `external` do esbuild subindo diretórios a partir do arquivo que
// importa, atrás de um `node_modules` — em `os.tmpdir()` essa subida nunca
// encontra o `node_modules` do projeto, e `@anthropic-ai/claude-agent-sdk`
// (external no bundle de agent.ts) dá ERR_MODULE_NOT_FOUND. `dist-teste/` já
// está no `.gitignore`, reservado para saída descartável de teste.
const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

/** Bundla um .ts do main num .mjs isolado, para importar sem subir o Electron. */
function bundlar(entrada, externos = []) {
  const dir = mkdtempSync(join(DIST_TESTE, 'persona-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: [...externos, ...EXTERNOS_DE_TESTE],
    outfile
  })
  return outfile
}

const { carregarPersona, secaoDaPersona, frasesDeReconhecimento, sortearFrase } = await import(
  pathToFileURL(bundlar('src/main/persona.ts')).href
)
const { systemPrompt } = await import(
  pathToFileURL(bundlar('src/main/agent.ts', ['@anthropic-ai/claude-agent-sdk'])).href
)

let falhou = 0
function verificar(nome, fn) {
  try {
    fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}

const sementeTexto = readFileSync('ponte/persona.md', 'utf8')

// ------------------------------------------------------------- 1. seções
const SECOES_OBRIGATORIAS = [
  'Como ela chama o Jean',
  'A frase-assinatura da antecipação',
  'Quem ela é: a colega que se acha',
  'As referências: games, Marvel e tecnologia',
  'Contestar com dado',
  'O que ela nunca faz',
  'Relato honesto',
  'Falado versus escrito',
  'Reconhecimento imediato',
  'Iniciativa'
]

for (const nome of SECOES_OBRIGATORIAS) {
  verificar(`semente tem a seção "${nome}"`, () => {
    const conteudo = secaoDaPersona(sementeTexto, nome)
    assert(conteudo.length > 0, 'secaoDaPersona devolveu vazio')
  })
}

// ------------------------------------------------------ 2. reconhecimento
const frases = frasesDeReconhecimento(sementeTexto)

verificar('frasesDeReconhecimento devolve pelo menos 8 frases', () => {
  assert(frases.length >= 8, `só vieram ${frases.length}`)
})

verificar('as frases de reconhecimento são todas distintas', () => {
  const distintas = new Set(frases)
  assert(distintas.size === frases.length, `${frases.length - distintas.size} repetida(s)`)
})

verificar('as frases de reconhecimento têm menos de 40 caracteres', () => {
  const longas = frases.filter((f) => f.length >= 40)
  assert(longas.length === 0, `muito longa(s): ${longas.join(' | ')}`)
})

// -------------------------------------------------------------- 3. sorteio
verificar('sortearFrase nunca repete a anterior em 200 sorteios', () => {
  let ultima = null
  for (let i = 0; i < 200; i++) {
    const nova = sortearFrase(frases, ultima)
    assert(nova, `sorteio ${i} veio vazio`)
    assert(nova !== ultima, `sorteio ${i} repetiu "${nova}"`)
    ultima = nova
  }
})

// ---------------------------------------------------- 4. semente/vivo, HOME falso
verificar('HOME falso sem persona.md: carregarPersona cria a partir da semente', () => {
  const vivoDir = mkdtempSync(join(tmpdir(), 'mikoshi-home-persona-'))
  try {
    const vivoPath = join(vivoDir, 'persona.md')
    assert(!existsSync(vivoPath), 'o HOME falso já nasceu com persona.md, teste inválido')
    const texto = carregarPersona(vivoDir, 'ponte')
    assert(existsSync(vivoPath), 'carregarPersona não criou o arquivo vivo')
    assert(texto === sementeTexto, 'o texto devolvido não bate com a semente')
    assert(readFileSync(vivoPath, 'utf8') === sementeTexto, 'o vivo criado não bate com a semente')
  } finally {
    rmSync(vivoDir, { recursive: true, force: true })
  }
})

verificar('persona.md editado pelo Jean nunca é sobrescrito', () => {
  const vivoDir = mkdtempSync(join(tmpdir(), 'mikoshi-home-persona-'))
  try {
    const vivoPath = join(vivoDir, 'persona.md')
    const textoDoJean = '## Como ela chama o Jean\n\nEla me chama de "chefia", editei eu mesmo.\n'
    writeFileSync(vivoPath, textoDoJean, 'utf8')
    const texto1 = carregarPersona(vivoDir, 'ponte')
    assert(texto1 === textoDoJean, 'carregarPersona devolveu algo diferente do que o Jean escreveu')
    // Uma segunda leitura não deve mudar nada no disco nem reintroduzir a semente.
    const texto2 = carregarPersona(vivoDir, 'ponte')
    assert(texto2 === textoDoJean, 'a segunda leitura divergiu da primeira')
    assert(readFileSync(vivoPath, 'utf8') === textoDoJean, 'o arquivo em disco foi reescrito')
  } finally {
    rmSync(vivoDir, { recursive: true, force: true })
  }
})

// -------------------------------------------------------- 5. system prompt
verificar('o system prompt injeta a persona e larga a linha antiga', () => {
  const prompt = systemPrompt('/tmp/mikoshi-workspace', '', sementeTexto)
  assert(
    prompt.includes('A frase-assinatura da antecipação'),
    'o prompt montado não contém a persona'
  )
  assert(
    !prompt.includes('Converse sempre em português brasileiro, com tom natural e direto.'),
    'a linha antiga ("tom natural e direto") ainda está no prompt'
  )
})

rmSync(DIST_TESTE, { recursive: true, force: true })

console.log(falhou ? `\n${falhou} verificação(ões) falharam` : '\nOK: persona íntegra')
process.exit(falhou ? 1 : 0)
