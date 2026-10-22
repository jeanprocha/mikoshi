/**
 * O bloco "Contexto do projeto" do prompt da Arquiteta (src/main/contextoDoProjeto.ts):
 * as regras (CLAUDE.md), as decisões em vigor (decisoes.json da mikoshi-web) e
 * as últimas atividades (~/backlog). Roda contra o BUNDLE, que é o que vai à VPS.
 *
 *   npm run test:contexto-projeto
 */
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

if (!process.env.ARQUITETA_BUNDLE) execSync('npm run --silent build:ponte:arquiteta', { stdio: 'inherit' })
const { blocoContextoDoProjeto, lerDecisoes, resultadoDoHistorico, ultimasAtividades } = await import(
  pathToFileURL(resolve(process.env.ARQUITETA_BUNDLE ?? 'ponte/arquiteta.bundle.mjs')).href
)

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${String(detalhe).slice(0, 600)}` : ''}`)
  }
}
const fs = { existsSync, readFileSync, readdirSync }

const home = mkdtempSync(join(tmpdir(), 'contexto-projeto-'))
try {
  const pasta = join(home, 'projetos', 'rein')
  mkdirSync(pasta, { recursive: true })

  // Projeto vazio: nada no prompt, igual ao de antes.
  conferir('projeto sem CLAUDE.md, decisão nem histórico: bloco vazio', blocoContextoDoProjeto({ apelido: 'rein', pasta }, home, fs) === '')
  conferir('sem projeto (consulta geral): bloco vazio', blocoContextoDoProjeto(null, home, fs) === '')

  writeFileSync(join(pasta, 'CLAUDE.md'), '# REIN\n\n- `.env` real não se abre (só `.env.example`).\n')
  mkdirSync(join(home, 'acessos', 'rein'), { recursive: true })
  writeFileSync(
    join(home, 'acessos', 'rein', 'decisoes.json'),
    JSON.stringify({
      decisoes: [
        { id: 'a1', texto: 'Por ora todo teste da homologação é logado no usuário Suporte (id 1, gestor).', desde: '2026-10-21' },
        { id: 'a2', texto: '   ' },
        { id: 'a3', texto: 'x'.repeat(900), desde: '2026-10-22' }
      ]
    })
  )
  const decisoes = lerDecisoes(home, 'rein', fs)
  conferir('lerDecisoes: ignora texto vazio e corta o texto longo', decisoes.length === 2 && decisoes[1].texto.length === 400, JSON.stringify(decisoes).slice(0, 200))
  writeFileSync(join(home, 'acessos', 'outro.json'), '{')
  mkdirSync(join(home, 'acessos', 'estragado'), { recursive: true })
  writeFileSync(join(home, 'acessos', 'estragado', 'decisoes.json'), '{ isto não é json')
  conferir('lerDecisoes: arquivo estragado vira lista vazia, sem derrubar', lerDecisoes(home, 'estragado', fs).length === 0)

  // O histórico: o primeiro parágrafo do ÚLTIMO "## Resultado".
  const historico = [
    '# Atividade',
    '',
    '## Resultado (10:00)',
    '',
    'Resultado velho, de uma rodada anterior.',
    '',
    '## Resultado (19:16)',
    '',
    'A homologação da Api está publicada com a homolog atual: HEAD 7902ecb.',
    'Segunda linha do mesmo parágrafo.',
    '',
    '**Não confirmado:** o umask.',
    '',
    '## História da atividade'
  ].join('\n')
  const r = resultadoDoHistorico(historico)
  conferir(
    'resultadoDoHistorico: o primeiro parágrafo do último Resultado, numa linha',
    r === 'A homologação da Api está publicada com a homolog atual: HEAD 7902ecb. Segunda linha do mesmo parágrafo.',
    r
  )
  conferir('resultadoDoHistorico: sem Resultado, vazio', resultadoDoHistorico('# nada\n\n## História') === '')
  conferir(
    'resultadoDoHistorico: atividade cancelada usa o motivo do "## Cancelada"',
    resultadoDoHistorico('# x\n\n## Cancelada (01:09)\n\nA premissa caiu.\n\n## História') === 'A premissa caiu.'
  )

  // Backlog: 8 atividades da REIN, uma de outro projeto, uma pasta sem atividade.json.
  const backlog = join(home, 'backlog')
  for (let i = 1; i <= 8; i++) {
    const p = join(backlog, `rein-2026-10-1${i}-atividade-${i}`)
    mkdirSync(p, { recursive: true })
    writeFileSync(join(p, 'atividade.json'), JSON.stringify({ apelido: 'rein', titulo: `Atividade ${i}`, estado: 'concluida', concluidaEm: `2026-10-1${i}T12:00:00Z` }))
    writeFileSync(join(p, 'historico.md'), `## Resultado (12:00)\n\nResultado da ${i}.\n`)
  }
  mkdirSync(join(backlog, 'reinx-2026-10-19-outro'), { recursive: true })
  writeFileSync(join(backlog, 'reinx-2026-10-19-outro', 'atividade.json'), JSON.stringify({ apelido: 'reinx', titulo: 'De outro projeto', concluidaEm: '2026-10-30T00:00:00Z' }))
  mkdirSync(join(backlog, 'rein-sem-json'), { recursive: true })
  const ultimas = ultimasAtividades(home, 'rein', fs)
  conferir(
    'ultimasAtividades: só as do projeto, as 6 mais recentes, da mais nova para a mais velha',
    ultimas.length === 6 && ultimas[0].titulo === 'Atividade 8' && ultimas[5].titulo === 'Atividade 3' && ultimas.every((a) => a.titulo !== 'De outro projeto'),
    JSON.stringify(ultimas.map((a) => a.titulo))
  )

  const bloco = blocoContextoDoProjeto({ apelido: 'rein', pasta }, home, fs)
  conferir('bloco: título com o apelido', bloco.startsWith('\n\n## Contexto do projeto rein'), bloco.slice(0, 80))
  conferir('bloco: traz as regras do CLAUDE.md', bloco.includes('### As regras do projeto') && bloco.includes('`.env` real não se abre'), bloco)
  conferir(
    'bloco: traz as decisões, com a data, e manda perguntar quando o pedido contradiz',
    bloco.includes('### Decisões em vigor') && bloco.includes('(2026-10-21) Por ora todo teste') && bloco.includes('pergunte antes de seguir'),
    bloco
  )
  conferir(
    'bloco: traz as últimas atividades com o resultado e a pasta',
    bloco.includes('**Atividade 8** — concluida, 2026-10-18. Resultado da 8.') && bloco.includes(join(backlog, 'rein-2026-10-18-atividade-8')),
    bloco
  )
  conferir('bloco: cabe num custo fixo razoável (menos de 8 mil caracteres aqui)', bloco.length < 8000, `${bloco.length} caracteres`)

  // CLAUDE.md enorme é cortado, com o caminho para ler o resto.
  writeFileSync(join(pasta, 'CLAUDE.md'), 'r'.repeat(20000))
  const cortado = blocoContextoDoProjeto({ apelido: 'rein', pasta }, home, fs)
  conferir('bloco: CLAUDE.md longo é cortado e diz onde ler o resto', cortado.includes('(cortado: leia o resto em') && cortado.length < 14000, `${cortado.length}`)
} finally {
  rmSync(home, { recursive: true, force: true })
}

console.log(`${total - falhou}/${total} casos passaram`)
if (falhou) process.exit(1)
