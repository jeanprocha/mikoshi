#!/usr/bin/env node
/**
 * TESTE SECO do log evento a evento POR ATIVIDADE (G.24 A5,
 * docs/G24-ANALISE-DE-USO-E-UX.md §3.A) — `copiarSessaoParaAtividade`, em
 * `ponte/ponte-arquiteta.mjs`.
 *
 * O achado: `~/mikoshi-ponte/sessoes/arq-<apelido>.jsonl` mora numa chave
 * por PROJETO, não por atividade. Quando a atividade seguinte do mesmo
 * projeto começa, o rastro evento a evento da que acabou de fechar já era —
 * 6 de 9 atividades dos últimos 5 dias perderam o rastro assim. A correção
 * é copiar o jsonl para dentro da pasta da atividade (`sessao.jsonl`) ANTES
 * dela virar backlog (`AtividadeService.arquivarPasta`, `antesDeArquivar`,
 * em `src/main/atividades.ts`).
 *
 * Seco: nenhuma sessão de modelo é aberta, nenhum SSH — só `fs`, num HOME
 * temporário. `SESSOES` e `chaveArg` (`ponte-arquiteta.mjs`) são constantes
 * de módulo lidas de `process.env.HOME`/`process.argv` na hora do import —
 * por isso as duas são fixadas ANTES do `import()` dinâmico, só para este
 * processo (mesmo truque de injeção que `testar-poda-arquiteta.mjs` já usa
 * para `main`/`configCompactacao`).
 *
 * Rode com `npm run test:log-por-atividade`.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const HOME = mkdtempSync(join(tmpdir(), 'mikoshi-log-atividade-'))
const CHAVE = 'arq-teste-log-atividade'
const SESSOES = join(HOME, 'mikoshi-ponte', 'sessoes')
mkdirSync(SESSOES, { recursive: true })

process.env.HOME = HOME
process.argv[2] = 'modelo-fake'
process.argv[3] = 'sessao-fake'
process.argv[4] = CHAVE

const { copiarSessaoParaAtividade } = await import(
  pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href
)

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

function novaPastaDeAtividade(nome) {
  const p = join(HOME, 'atividades', nome)
  mkdirSync(p, { recursive: true })
  return p
}

console.log('1) Cópia simples: o jsonl da sessão vira sessao.jsonl na pasta da atividade')
{
  const origem = join(SESSOES, `${CHAVE}.jsonl`)
  const linha1 = `${JSON.stringify({ em: '2026-09-13T10:00:00.000Z', event: 'sessao', sessionId: 's1' })}\n`
  const linha2 = `${JSON.stringify({ em: '2026-09-13T10:05:00.000Z', event: 'turno-fim', custoUsd: 0.42 })}\n`
  writeFileSync(origem, linha1 + linha2, 'utf8')

  const pasta = novaPastaDeAtividade('atividade-a')
  copiarSessaoParaAtividade(pasta)

  const destino = join(pasta, 'sessao.jsonl')
  ok('sessao.jsonl nasceu na pasta da atividade', existsSync(destino))
  const conteudo = existsSync(destino) ? readFileSync(destino, 'utf8') : ''
  ok('o conteúdo é EXATAMENTE o do jsonl original (as duas linhas)', conteudo === linha1 + linha2, conteudo)

  ok('o jsonl ORIGINAL continua no lugar de sempre (não foi movido, só copiado)', existsSync(origem))
  ok(
    'o jsonl original não foi alterado pela cópia',
    readFileSync(origem, 'utf8') === linha1 + linha2
  )
}

console.log('\n2) Append: uma atividade com MAIS de uma sessão (reconexão) não perde a primeira cópia')
{
  const origem = join(SESSOES, `${CHAVE}.jsonl`)
  const pasta = novaPastaDeAtividade('atividade-b')

  // Primeira "sessão de condução" desta atividade.
  const daPrimeiraSessao = `${JSON.stringify({ em: '2026-09-13T09:00:00.000Z', event: 'sessao', sessionId: 'primeira' })}\n`
  writeFileSync(origem, daPrimeiraSessao, 'utf8')
  copiarSessaoParaAtividade(pasta)

  // A VPS reinicia / o Jean reconecta: um `ponte-arquiteta.mjs` NOVO começa
  // um jsonl NOVO na mesma chave (mesmo apelido de projeto) — é o cenário
  // que o comentário de `copiarSessaoParaAtividade` chama de reconexão.
  const daSegundaSessao = `${JSON.stringify({ em: '2026-09-13T11:00:00.000Z', event: 'sessao', sessionId: 'segunda' })}\n`
  writeFileSync(origem, daSegundaSessao, 'utf8')
  copiarSessaoParaAtividade(pasta)

  const conteudo = readFileSync(join(pasta, 'sessao.jsonl'), 'utf8')
  ok('a PRIMEIRA sessão continua no sessao.jsonl depois da segunda cópia', conteudo.includes('"primeira"'), conteudo)
  ok('a SEGUNDA sessão foi ACRESCENTADA, não substituiu a primeira', conteudo.includes('"segunda"'), conteudo)
  ok(
    'as duas ficam em linhas JSONL válidas, separadas — nenhuma colou na outra',
    conteudo
      .trim()
      .split('\n')
      .every((linha) => {
        try {
          JSON.parse(linha)
          return true
        } catch {
          return false
        }
      }),
    conteudo
  )
}

console.log('\n3) Sem jsonl nenhum (sessão que nunca escreveu nada): não cria arquivo, não lança')
{
  // As seções 1 e 2 deixaram um jsonl de origem gravado — este cenário
  // exige que ele NÃO exista (a sessão nunca chegou a escrever um evento).
  const origem = join(SESSOES, `${CHAVE}.jsonl`)
  rmSync(origem, { force: true })
  ok('confirma que não existe jsonl de origem para este cenário', !existsSync(origem))
  const pasta = novaPastaDeAtividade('atividade-c')
  let lancou = false
  try {
    copiarSessaoParaAtividade(pasta)
  } catch {
    lancou = true
  }
  ok('não lança mesmo sem jsonl de origem', !lancou)
  ok('não cria sessao.jsonl quando não havia o que copiar', !existsSync(join(pasta, 'sessao.jsonl')))
}

console.log('\n4) Pasta de destino problemática: nunca lança (falha de cópia não pode travar o fechamento)')
{
  const origem = join(SESSOES, `${CHAVE}.jsonl`)
  writeFileSync(origem, `${JSON.stringify({ event: 'sessao' })}\n`, 'utf8')
  // Pasta que não existe e não vai ser criada — `appendFileSync` não cria
  // diretórios ausentes, só o arquivo dentro de um diretório que já existe.
  const pastaInexistente = join(HOME, 'atividades', 'esta-pasta-nao-existe', 'de-verdade')
  let lancou = false
  try {
    copiarSessaoParaAtividade(pastaInexistente)
  } catch {
    lancou = true
  }
  ok('mesmo com a pasta de destino inexistente, a função NUNCA lança', !lancou)
}

console.log(`\n${total - falhou}/${total} casos passaram`)
rmSync(HOME, { recursive: true, force: true })
if (falhou) process.exit(1)
