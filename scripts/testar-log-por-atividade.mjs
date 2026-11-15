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
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

const { copiarSessaoParaAtividade, acrescentarCaudaDaSessao } = await import(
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

console.log('\n5) A CAUDA (G.25 §9, R4d): aviso + turno-fim, escritos DEPOIS da cópia, entram no sessao.jsonl arquivado')
{
  const origem = join(SESSOES, `${CHAVE}.jsonl`)
  const linha1 = `${JSON.stringify({ em: '2026-09-14T00:00:00.000Z', event: 'sessao', sessionId: 's5' })}\n`
  writeFileSync(origem, linha1, 'utf8')

  const pasta = novaPastaDeAtividade('atividade-e')
  // `antesDeArquivar` copia com a pasta AINDA em `atividades/` — o offset é
  // guardado aqui, antes de mais nada ser escrito no jsonl de origem.
  copiarSessaoParaAtividade(pasta)

  // Depois da cópia, este MESMO processo (a ponte) ainda escreve `aviso` e
  // `turno-fim` no jsonl de origem — exatamente como `main()` faz de
  // verdade antes de chamar `acrescentarCaudaDaSessao()`.
  const linhaAviso = `${JSON.stringify({ em: '2026-09-14T00:01:00.000Z', event: 'aviso', tipo: 'boletim' })}\n`
  const linhaTurnoFim = `${JSON.stringify({ em: '2026-09-14T00:02:00.000Z', event: 'turno-fim', custoUsd: 1.23 })}\n`
  writeFileSync(origem, linha1 + linhaAviso + linhaTurnoFim, 'utf8')

  acrescentarCaudaDaSessao()

  const conteudo = readFileSync(join(pasta, 'sessao.jsonl'), 'utf8')
  ok('o sessao.jsonl arquivado ganhou o aviso que veio depois da cópia', conteudo.includes('"boletim"'), conteudo)
  ok('e o turno-fim também', conteudo.includes('"turno-fim"'), conteudo)
  ok(
    'sem duplicar a linha que já tinha sido copiada (sessionId "s5" aparece só uma vez)',
    conteudo.split('"s5"').length - 1 === 1,
    conteudo
  )
}

console.log('\n6) A cauda é IDEMPOTENTE: chamar duas vezes não duplica nada')
{
  const origem = join(SESSOES, `${CHAVE}.jsonl`)
  writeFileSync(origem, `${JSON.stringify({ event: 'sessao', sessionId: 's6' })}\n`, 'utf8')
  const pasta = novaPastaDeAtividade('atividade-f')
  copiarSessaoParaAtividade(pasta)
  const linhaFinal = `${JSON.stringify({ event: 'turno-fim', custoUsd: 0.5 })}\n`
  writeFileSync(origem, `${JSON.stringify({ event: 'sessao', sessionId: 's6' })}\n${linhaFinal}`, 'utf8')

  acrescentarCaudaDaSessao()
  const primeiraChamada = readFileSync(join(pasta, 'sessao.jsonl'), 'utf8')
  acrescentarCaudaDaSessao() // segunda chamada — não deveria acrescentar nada de novo
  const segundaChamada = readFileSync(join(pasta, 'sessao.jsonl'), 'utf8')

  ok('a primeira chamada acrescentou o turno-fim', primeiraChamada.includes('turno-fim'))
  ok('a segunda chamada não mudou o arquivo (idempotente)', segundaChamada === primeiraChamada, segundaChamada)
}

console.log('\n7) A pasta já virou backlog/ entre a cópia e a cauda: acrescentarCaudaDaSessao acha o caminho novo')
{
  const origem = join(SESSOES, `${CHAVE}.jsonl`)
  writeFileSync(origem, `${JSON.stringify({ event: 'sessao', sessionId: 's7' })}\n`, 'utf8')
  const pasta = novaPastaDeAtividade('atividade-g') // <HOME>/atividades/atividade-g
  copiarSessaoParaAtividade(pasta)

  // `concluir_atividade` moveu a pasta de atividades/ para backlog/ DEPOIS
  // da cópia (`antesDeArquivar`) — o mesmo `renameSync` que
  // `AtividadeService.arquivarPasta` faz de verdade.
  const pastaBacklog = join(HOME, 'backlog', 'atividade-g')
  mkdirSync(join(HOME, 'backlog'), { recursive: true })
  const { renameSync } = await import('node:fs')
  renameSync(pasta, pastaBacklog)

  const linhaFinal = `${JSON.stringify({ event: 'turno-fim', custoUsd: 0.9 })}\n`
  writeFileSync(origem, `${JSON.stringify({ event: 'sessao', sessionId: 's7' })}\n${linhaFinal}`, 'utf8')
  acrescentarCaudaDaSessao()

  ok('sessao.jsonl NÃO ressuscitou em atividades/ (a pasta velha não existe mais)', !existsSync(pasta))
  const conteudo = existsSync(join(pastaBacklog, 'sessao.jsonl'))
    ? readFileSync(join(pastaBacklog, 'sessao.jsonl'), 'utf8')
    : ''
  ok('a cauda foi acrescentada no sessao.jsonl de dentro de backlog/', conteudo.includes('turno-fim'), conteudo)
}

console.log('\n8) Sem cópia nenhuma nesta sessão de processo: acrescentarCaudaDaSessao não faz nada nem lança')
{
  // O caso 7, logo acima, já deixou `ultimaCopiaDeSessao` consumida (zerada)
  // pela sua própria chamada de `acrescentarCaudaDaSessao` — o estado atual
  // já está limpo, e uma chamada extra aqui prova que "sem nada pendente"
  // não lança nem escreve em lugar nenhum.
  let lancou = false
  try {
    acrescentarCaudaDaSessao()
  } catch {
    lancou = true
  }
  ok('acrescentarCaudaDaSessao() sem cópia pendente não lança', !lancou)
}

console.log('\n9) Sessão do projeto com a atividade anterior dentro: a cópia leva só a partir do início desta (15/11)')
{
  const origem = join(SESSOES, `${CHAVE}.jsonl`)
  const l = (em, extra) => `${JSON.stringify({ em, ...extra })}\n`
  const anterior = l('2026-11-15T06:49:00.000Z', { event: 'agente', motivo: 'inicio' }) + l('2026-11-15T06:49:10.000Z', { event: 'atividade', resumo: { slug: 'x-teste-1' } }) + l('2026-11-15T07:30:00.000Z', { event: 'turno-fim', custoUsd: 9 })
  const desta =
    l('2026-11-15T15:39:30.000Z', { event: 'sessao', sessionId: 'po2' }) +
    l('2026-11-15T15:39:38.000Z', { event: 'agente', motivo: 'inicio' }) +
    l('2026-11-15T15:39:49.000Z', { event: 'atividade', resumo: { slug: 'x-teste-2' } }) +
    l('2026-11-15T16:00:00.000Z', { event: 'turno-fim', custoUsd: 1 })
  writeFileSync(origem, anterior + desta, 'utf8')
  const pasta = novaPastaDeAtividade('atividade-recorte')
  writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ slug: 'x-teste-2', criadaEm: '2026-11-15T15:39:49.000Z' }), 'utf8')
  copiarSessaoParaAtividade(pasta)
  const conteudo = readFileSync(join(pasta, 'sessao.jsonl'), 'utf8')
  ok('o sessao.jsonl começa na abertura da perna desta atividade (sessao + agente) e traz o resto', conteudo === desta, conteudo)
  ok('nada da atividade anterior foi copiado', !conteudo.includes('x-teste-1') && !conteudo.includes('06:49'))
  ok('o original continua inteiro', readFileSync(origem, 'utf8') === anterior + desta)
  // a cauda continua contando em bytes do ORIGINAL inteiro: o que chega depois da cópia entra, e só ele
  appendFileSync(origem, l('2026-11-15T16:00:05.000Z', { event: 'aviso' }), 'utf8')
  acrescentarCaudaDaSessao()
  const depois = readFileSync(join(pasta, 'sessao.jsonl'), 'utf8')
  ok('a cauda acrescenta só o que veio depois da cópia, sem repetir nem trazer a anterior', depois === desta + l('2026-11-15T16:00:05.000Z', { event: 'aviso' }), depois)
}


console.log(`\n${total - falhou}/${total} casos passaram`)
rmSync(HOME, { recursive: true, force: true })
if (falhou) process.exit(1)
