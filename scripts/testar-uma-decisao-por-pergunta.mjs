#!/usr/bin/env node
/**
 * TESTE SECO da trava "uma decisão por pergunta" (G.24 A4,
 * docs/G24-ANALISE-DE-USO-E-UX.md §3.A) — nasceu de um achado concreto:
 * duas vezes em 2026-09-12 uma chamada de `perguntar_ao_jean` empacotou três
 * decisões numa mensagem só, e o Jean respondeu apenas duas. E de um
 * segundo achado, irmão do primeiro: a mesma dúvida reaparecendo minutos
 * depois porque a arquiteta perdeu o fio da resposta já dada.
 *
 * Seco: nenhuma sessão de modelo é aberta. Duas partes:
 *
 *  1. **As funções PURAS** (`normalizar`, `contarPerguntas`,
 *     `jaccardDePalavras`, `perguntaRepetida`, `src/main/arquiteta.ts`,
 *     reexportadas pelo BUNDLE que a VPS carrega de verdade — mesmo
 *     princípio de `testar-custo.mjs`): dado o mesmo texto, sempre a mesma
 *     resposta, testável sem abrir servidor nenhum.
 *  2. **A ferramenta de verdade** (`perguntar_ao_jean`, via
 *     `criarFerramentasArquiteta` do bundle, roda LOCAL num HOME
 *     temporário): o texto com mais de uma pergunta é recusado ANTES de
 *     chamar `perguntar` (o Jean nunca é interrompido pela chamada
 *     recusada); com `opcoes`, o teto sobe um "?" por opção; e a mesma
 *     pergunta, respondida uma vez, é recusada na segunda vez com a
 *     resposta anterior citada.
 *
 * Rode com `npm run test:uma-decisao-por-pergunta`.
 */
import { execSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const bundle = process.env.ARQUITETA_BUNDLE
if (!bundle) {
  execSync('npm run --silent build:ponte:arquiteta', { stdio: 'inherit' })
}
const { criarFerramentasArquiteta, normalizar, contarPerguntas, jaccardDePalavras, perguntaRepetida } =
  await import(pathToFileURL(resolve(bundle ?? 'ponte/arquiteta.bundle.mjs')).href)

let total = 0
let falhou = 0
function ok(rotulo, condicao, detalhe = '') {
  total++
  if (condicao) {
    console.log(`  ✓ ${rotulo}`)
  } else {
    falhou++
    console.log(`  ✗ ${rotulo}${detalhe ? ` — ${detalhe}` : ''}`)
  }
}

console.log('1) As funções puras')

// --- normalizar: minúsculas, sem acento, pontuação vira espaço, colapsado.
ok(
  'normalizar: acento e caixa somem, pontuação vira espaço',
  normalizar('Usa TypeScript ou JavaScript, mesmo?') === 'usa typescript ou javascript mesmo',
  normalizar('Usa TypeScript ou JavaScript, mesmo?')
)
ok('normalizar: string vazia continua vazia', normalizar('') === '')

// --- contarPerguntas: conta "?" fora de crases e de aspas.
ok('contarPerguntas: uma pergunta só', contarPerguntas('Prefere a opção A?') === 1)
ok(
  'contarPerguntas: três decisões na mesma mensagem (o achado real)',
  contarPerguntas('Uso Postgres ou Mongo? E o cache fica em Redis? E o deploy, Railway ou Fly?') === 3
)
ok(
  'contarPerguntas: "?" dentro de crases não conta',
  contarPerguntas('Rode `curl -s "https://x?y=1"` e me diga o que voltou.') === 0
)
ok(
  'contarPerguntas: "?" dentro de aspas duplas não conta',
  contarPerguntas('Ele perguntou "funcionou?" só isso, sem outra dúvida.') === 0
)
ok(
  'contarPerguntas: uma pergunta de verdade MAIS um "?" citado — só a de verdade conta',
  contarPerguntas('O commit diz `fix: ainda quebra?` — mantenho essa mensagem?') === 1
)
ok('contarPerguntas: sem nenhuma pergunta', contarPerguntas('Só um relato, sem dúvida nenhuma.') === 0)

// --- jaccardDePalavras: 0 a 1, simétrico, 1 para textos idênticos.
ok('jaccardDePalavras: textos idênticos = 1', jaccardDePalavras('usa docker aqui', 'usa docker aqui') === 1)
ok(
  'jaccardDePalavras: textos totalmente diferentes = 0',
  jaccardDePalavras('usa docker aqui', 'prefere chá ou café') === 0
)
{
  // "usa react ou vue" ∩ "usa react ou svelte": {usa,react,ou} = 3 comuns.
  // União: {usa,react,ou,vue,svelte} = 5. Jaccard = 3/5 = 0.6.
  const j = jaccardDePalavras('usa react ou vue', 'usa react ou svelte')
  ok('jaccardDePalavras: sobreposição parcial bate a conta exata (3/5)', Math.abs(j - 0.6) < 1e-9, `j=${j}`)
}
ok(
  'jaccardDePalavras: simétrica (a,b) = (b,a)',
  jaccardDePalavras('mantém o nome antigo', 'troca para o novo') ===
    jaccardDePalavras('troca para o novo', 'mantém o nome antigo')
)

// --- perguntaRepetida: mesmas 12 primeiras palavras OU Jaccard >= 0.7.
{
  const respondidas = [
    {
      resumo: normalizar('mantém o nome antigo do pacote ou troca para o novo padrão da equipe').slice(0, 120),
      resposta: 'mantém o nome antigo, sem quebrar quem já importa'
    }
  ]
  const igual = perguntaRepetida(
    'Mantém o nome antigo do pacote ou troca para o novo padrão da equipe?',
    respondidas
  )
  ok(
    'perguntaRepetida: mesmo começo (12 primeiras palavras) é achado',
    igual?.resposta === 'mantém o nome antigo, sem quebrar quem já importa'
  )
  const parafraseada = perguntaRepetida(
    'O pacote mantém o nome antigo ou troca para o padrão novo da equipe?',
    respondidas
  )
  ok('perguntaRepetida: reformulada (Jaccard alto) também é achada', Boolean(parafraseada))
  const diferente = perguntaRepetida('Prefere PostgreSQL ou MySQL para o banco novo?', respondidas)
  ok('perguntaRepetida: pergunta claramente diferente não é achada', diferente === null)
  ok('perguntaRepetida: lista vazia nunca acha nada', perguntaRepetida('qualquer coisa aqui', []) === null)
}

console.log('\n2) A ferramenta de verdade (perguntar_ao_jean)')

async function comSessao(testeAsync) {
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-uma-pergunta-'))
  mkdirSync(join(base, '.IA'), { recursive: true })
  const respostas = []
  let proximaResposta = 'ok, siga assim'
  const servidor = criarFerramentasArquiteta({
    home: base,
    base,
    projeto: { apelido: 'teste-uma-pergunta', pasta: base, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async (p) => {
      respostas.push(p)
      return { texto: proximaResposta, aprovado: false }
    },
    avisar: () => {}
  })
  const chamar = async (args) => {
    const r = await servidor.instance._registeredTools.perguntar_ao_jean.handler(args, {})
    return { texto: r.content[0].text, isError: r.isError === true }
  }
  try {
    await testeAsync({
      chamar,
      chamouOPerguntar: () => respostas.length,
      definirProximaResposta: (t) => {
        proximaResposta = t
      },
      base,
      servidor
    })
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
}

await comSessao(async ({ chamar, chamouOPerguntar }) => {
  const r = await chamar({
    pergunta: 'Uso Postgres ou Mongo? E o cache fica em Redis? E o deploy, Railway ou Fly?',
    fraseParaOJean: 'preciso de três decisões suas antes de seguir com a atividade'
  })
  ok('texto com 3 "?" (sem opcoes) é RECUSADO', r.isError, r.texto.slice(0, 200))
  ok('a recusa fala em "uma decisão por pergunta"', /uma decisão por pergunta/.test(r.texto), r.texto)
  ok('a recusa NÃO chegou a chamar opts.perguntar (o Jean não foi interrompido)', chamouOPerguntar() === 0)
})

await comSessao(async ({ chamar, chamouOPerguntar }) => {
  const r = await chamar({
    pergunta: 'Uso Postgres para o banco novo?',
    fraseParaOJean: 'preciso saber qual banco usar antes de continuar o plano'
  })
  ok('texto com 1 "?" (sem opcoes) é ACEITO', !r.isError, r.texto.slice(0, 200))
  ok('o Jean foi de fato chamado', chamouOPerguntar() === 1)
})

await comSessao(async ({ chamar }) => {
  // 2 opções -> teto = 1 (texto) + 2 (uma por opção) = 3.
  const r = await chamar({
    pergunta: 'Qual banco uso? Postgres já é usado noutro serviço daqui? Mongo já roda em algum lugar?',
    opcoes: [
      { rotulo: 'Postgres', porque: 'já é usado noutro serviço deste projeto' },
      { rotulo: 'Mongo', porque: 'schema mais flexível para o formato deste dado' }
    ],
    fraseParaOJean: 'preciso saber qual banco usar, tenho duas opções pra você escolher'
  })
  ok('3 "?" com 2 opcoes (teto=3) é ACEITO — a exceção do A4', !r.isError, r.texto.slice(0, 200))
})

await comSessao(async ({ chamar }) => {
  // 4 "?" com 2 opções ainda estoura o teto de 3.
  const r = await chamar({
    pergunta:
      'Qual banco uso? Postgres já é usado noutro serviço daqui? Mongo já roda em algum lugar? E o cache, fica em Redis?',
    opcoes: [
      { rotulo: 'Postgres', porque: 'já é usado noutro serviço deste projeto' },
      { rotulo: 'Mongo', porque: 'schema mais flexível para o formato deste dado' }
    ],
    fraseParaOJean: 'preciso saber qual banco usar, tenho duas opções pra você escolher'
  })
  ok('4 "?" com 2 opcoes (teto=3) continua RECUSADO', r.isError, r.texto.slice(0, 200))
})

await comSessao(async ({ chamar, definirProximaResposta, servidor }) => {
  // A repetição só é detectada DENTRO de uma atividade (o histórico mora no
  // `atividade.json`, ver `perguntasRespondidas`) — sem uma ativa,
  // `atividades.obterAtiva()` devolve null e não há onde comparar.
  await servidor.instance._registeredTools.iniciar_atividade.handler(
    { titulo: 'Atividade de teste da repetição', objetivo: 'provar que a pergunta repetida é recusada' },
    {}
  )
  definirProximaResposta('mantém o nome antigo, sem quebrar quem já importa')
  const primeira = await chamar({
    pergunta: 'Mantém o nome antigo do pacote ou troca para o novo padrão da equipe?',
    fraseParaOJean: 'preciso saber se troco o nome do pacote ou mantenho o de sempre'
  })
  ok('a primeira vez que a pergunta aparece é ACEITA', !primeira.isError, primeira.texto.slice(0, 150))

  const repetida = await chamar({
    pergunta: 'O pacote mantém o nome antigo ou troca para o padrão novo da equipe?',
    fraseParaOJean: 'preciso saber de novo se troco o nome do pacote'
  })
  ok('a MESMA pergunta reformulada, na mesma atividade, é RECUSADA', repetida.isError, repetida.texto)
  ok(
    'a recusa cita a resposta anterior ("você já tem a resposta")',
    repetida.texto.includes('você já tem a resposta') &&
      repetida.texto.includes('mantém o nome antigo, sem quebrar quem já importa'),
    repetida.texto
  )

  const diferente = await chamar({
    pergunta: 'O deploy fica em Railway ou em Fly.io?',
    fraseParaOJean: 'preciso saber onde fazer o deploy antes de configurar o CI'
  })
  ok('uma pergunta DIFERENTE, depois de uma repetida recusada, continua ACEITA', !diferente.isError, diferente.texto)
})

console.log(`\n${total - falhou}/${total} casos passaram`)
if (falhou) process.exit(1)
