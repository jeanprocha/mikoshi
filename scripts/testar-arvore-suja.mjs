#!/usr/bin/env node
/**
 * TESTE SECO do aviso de árvore suja em `iniciar_atividade` — G.25 §13
 * (rodada 4g, item 6, docs/G25-LENTIDAO-DA-ARQUITETA.md §13).
 *
 * Seco: nenhuma sessão de modelo é aberta, nenhum dólar é gasto. Mesma
 * técnica de `scripts/testar-travas.mjs`: importar `ponte/arquiteta.bundle.mjs`
 * e chamar `iniciar_atividade` DE VERDADE, num repositório git de verdade —
 * `arquivosModificados` roda `git status --porcelain`, então só um repo real
 * prova a trava. Rode `npm run build:ponte:arquiteta` antes (ou
 * `npm run build:ponte`), senão mede o bundle velho.
 *
 * O que prova, em ordem:
 *
 *  1. Projeto SEM `branchBase` (o laboratório, sem `.IA/environment/ambientes.json`)
 *     e árvore SUJA: `iniciar_atividade` continua abrindo a atividade (não é
 *     erro), mas o TEXTO da resposta ganha o aviso "Árvore suja ANTES de
 *     começar" citando os arquivos modificados, e um evento
 *     `arvore-suja-ao-iniciar` é emitido com a lista.
 *  2. Mesmo projeto, árvore LIMPA: nenhum aviso, nenhum evento.
 *  3. Projeto COM `branchBase` declarada (`ambiente` preenchido, apontando
 *     para um ambiente com `branchBase`) e árvore suja: SEM aviso aqui — é o
 *     território de `aprovar_plano`/`criarBranchDaAtividade` (recusa lá), e
 *     item 6 diz para não duplicar.
 *
 * Rode com `npm run test:arvore-suja`.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let falhas = 0
function ok(nome, condicao, detalhe = '') {
  if (condicao) {
    console.log(`  ✓ ${nome}`)
  } else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const BUNDLE = join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
if (!existsSync(BUNDLE)) {
  console.error(`não achei ${BUNDLE} — rode \`npm run build:ponte:arquiteta\` antes`)
  process.exit(1)
}
const { criarFerramentasArquiteta } = await import(pathToFileURL(BUNDLE).href)

/**
 * Repositório git DE VERDADE (a trava mede `git status --porcelain`, então
 * sem repo real não há como provar "suja" versus "limpa"). `comAmbiente`
 * opcional grava `.IA/environment/ambientes.json` com `branchBase` — para o
 * caso (3), que prova que a trava NÃO duplica a de `aprovar_plano`.
 */
function laboratorio({ comAmbiente = false } = {}) {
  const pastaProjeto = mkdtempSync(join(tmpdir(), 'mikoshi-arvore-suja-'))
  const git = (args) => execFileSync('git', args, { cwd: pastaProjeto, encoding: 'utf8' }).trim()
  git(['init', '-q', '-b', 'master'])
  git(['config', 'user.email', 'teste@mikoshi.local'])
  git(['config', 'user.name', 'Teste'])
  writeFileSync(join(pastaProjeto, 'README.md'), '# projeto\n', 'utf8')
  // A `.IA/` é excluída do git de propósito (ver caminhosInvisiveisAoGit) — em
  // qualquer projeto de verdade ela já está no .gitignore antes de a atividade
  // nascer (mesmo padrão de `scripts/testar-travas.mjs`, laboratorioGit). Sem
  // isto, `atividades.iniciar()` grava `.IA/state/session.md` como efeito
  // COLATERAL da própria chamada, e a árvore ficaria "suja" por causa da
  // atividade que está nascendo agora — não de algo anterior a ela.
  writeFileSync(join(pastaProjeto, '.gitignore'), '.IA/\n', 'utf8')
  mkdirSync(join(pastaProjeto, '.IA'), { recursive: true })
  if (comAmbiente) {
    mkdirSync(join(pastaProjeto, '.IA', 'environment'), { recursive: true })
    writeFileSync(
      join(pastaProjeto, '.IA', 'environment', 'ambientes.json'),
      JSON.stringify({ producao: { host: 'x', pasta: '/x', branchBase: 'master' } }, null, 2),
      'utf8'
    )
  }
  git(['add', '.'])
  git(['commit', '-q', '-m', 'inicial'])

  const eventos = []
  const home = mkdtempSync(join(tmpdir(), 'mikoshi-arvore-suja-home-'))
  const servidor = criarFerramentasArquiteta({
    home,
    base: home,
    projeto: { apelido: 'teste-arvore-suja', pasta: pastaProjeto },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: (e) => eventos.push(e),
    perguntar: async () => ({ texto: 'pode ir', aprovado: true }),
    avisar: () => {}
  })
  const chamar = async (nome, args) =>
    (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text
  const pastaAtiva = () => join(home, 'atividades', readdirSync(join(home, 'atividades'))[0])
  return {
    pastaProjeto,
    git,
    chamar,
    eventos,
    pastaAtiva,
    limpar: () => {
      rmSync(pastaProjeto, { recursive: true, force: true })
      rmSync(home, { recursive: true, force: true })
    }
  }
}

console.log('(1) projeto SEM branchBase, árvore SUJA — iniciar_atividade avisa, não recusa')
{
  const lab = laboratorio()
  writeFileSync(join(lab.pastaProjeto, 'README.md'), '# projeto\nmudança sem commit\n', 'utf8')
  writeFileSync(join(lab.pastaProjeto, 'novo.txt'), 'arquivo novo\n', 'utf8')
  const resposta = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
    titulo: 'Atividade de teste',
    objetivo: 'provar o aviso de árvore suja ao iniciar (G.25 §13, rodada 4g item 6)'
  })
  ok('a atividade abriu mesmo assim (não é erro)', resposta.includes('aberta (estado: spec)'), resposta)
  ok('o texto avisa "Árvore suja ANTES de começar"', resposta.includes('Árvore suja ANTES de começar'), resposta)
  ok('cita o README.md modificado', resposta.includes('README.md'), resposta)
  ok('cita o novo.txt (untracked)', resposta.includes('novo.txt'), resposta)
  ok('menciona `ja_existia`', resposta.includes('ja_existia'), resposta)
  ok('menciona `consolidar`', resposta.includes('consolidar'), resposta)
  const evento = lab.eventos.find((e) => e.event === 'arvore-suja-ao-iniciar')
  ok('emitiu o evento arvore-suja-ao-iniciar', Boolean(evento), JSON.stringify(lab.eventos))
  ok(
    'o evento lista os dois arquivos',
    Boolean(evento) && evento.arquivos.includes('README.md') && evento.arquivos.includes('novo.txt'),
    JSON.stringify(evento)
  )
  lab.limpar()
}

console.log('(2) projeto SEM branchBase, árvore LIMPA — sem aviso, sem evento')
{
  const lab = laboratorio()
  const resposta = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
    titulo: 'Atividade de teste',
    objetivo: 'confirmar que árvore limpa não gera aviso nenhum'
  })
  ok('a atividade abriu', resposta.includes('aberta (estado: spec)'), resposta)
  ok('SEM o aviso de árvore suja', !resposta.includes('Árvore suja ANTES de começar'), resposta)
  ok('SEM evento arvore-suja-ao-iniciar', !lab.eventos.some((e) => e.event === 'arvore-suja-ao-iniciar'), JSON.stringify(lab.eventos))
  lab.limpar()
}

console.log('(3) projeto COM branchBase (ambiente declarado) e árvore suja — SEM aviso aqui (território de aprovar_plano, não duplica)')
{
  const lab = laboratorio({ comAmbiente: true })
  writeFileSync(join(lab.pastaProjeto, 'README.md'), '# projeto\nmudança sem commit\n', 'utf8')
  const resposta = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
    titulo: 'Atividade de teste',
    objetivo: 'confirmar que projeto com branchBase não duplica o aviso',
    ambiente: 'producao'
  })
  ok('a atividade abriu', resposta.includes('aberta (estado: spec)'), resposta)
  ok('SEM o aviso de árvore suja (é aprovar_plano quem trata isto)', !resposta.includes('Árvore suja ANTES de começar'), resposta)
  ok('SEM evento arvore-suja-ao-iniciar', !lab.eventos.some((e) => e.event === 'arvore-suja-ao-iniciar'), JSON.stringify(lab.eventos))
  lab.limpar()
}

console.log('')
console.log(falhas ? `FALHOU: ${falhas} caso(s)` : 'OK: aviso de árvore suja ao iniciar — avisa sem branchBase, cala com árvore limpa, e não duplica quando o projeto tem branchBase.')
process.exit(falhas ? 1 : 0)
