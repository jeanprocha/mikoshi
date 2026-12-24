#!/usr/bin/env node
/**
 * TESTE SECO do DOCUMENTADOR DE FUNDO (FLUXO-V3 F4/F5, docs/FLUXO-V3.md §4) — `ponte/documentador.mjs`.
 *
 * Sem rede, sem modelo: `rodarSessao` é injetável em `iniciarDocumentador` (o dublê escreve arquivos na `cwd` que recebe, como a
 * sessão de Sonnet faria com Write). O git é de verdade (repositório temporário com um `origin` bare na mesma máquina), porque o
 * contrato do documentador É commitar só a base de conhecimento — dublar o git aqui seria testar outra coisa. Molde de
 * `scripts/testar-historiador.mjs`.
 *
 * O que prova, em ordem:
 *  (1) deploy autônomo: o dublê escreve `docs/.IA/ARMADILHAS.md` → commit SÓ com esse arquivo na base, push no origin, evento
 *      `documentacao` (slug, repositório, arquivos, commit, push: true, custo), seção `#### Documentação de fundo — <repo>` no
 *      historico.md com o marcador; a segunda chamada (sessão que não muda nada) NÃO duplica a seção e vira `documentador-pulou`.
 *  (2) o dublê escreve `src/x.ts` (código) junto com a .IA → NENHUM commit, `documentador-erro` com a lista do que ficou fora, os
 *      arquivos ficam como estão (nunca `git checkout`/`reset`).
 *  (3) base suja → `documentador-pulou` com o motivo, sem chamar a sessão; clone em outra branch → idem.
 *  (4) deploy do Jean (DKT): sem commit na base e sem push — o diff vai para `observacoes/documentacao-pendente.md`, saem
 *      `documentador-pendente` e `documentacao` (commit null, push false, pendente), e o clone fica limpo (a sessão rodou numa
 *      worktree temporária, descartada).
 *  (5) `fechar()` espera a fila (sessão lenta ainda está commitada quando ele devolve); erro na sessão vira `documentador-erro` e a
 *      fila segue; repositório `somenteLeitura` e pasta sem `para-documentar.md` viram `documentador-pulou`.
 *  (6) puras: `caminhoPermitido` (docs/.IA sim, environment/ não, CLAUDE.md sim, src/ não, `.IA` da raiz no projeto antigo),
 *      `caminhosDoPorcelain` (rename, aspas), `lerParaDocumentar` (o bloco json), os prompts (notas, arquivos tocados, índice).
 *  (7) `criarOuvinteDoDocumentador` (ponte-arquiteta.mjs): dispara no `ferramenta-resultado` de `concluir_atividade` com `ok`, e
 *      NÃO no `ferramenta-inicio`, no resultado com erro nem em outra ferramenta; leva o slug do evento `atividade`.
 *
 *  (20/11) (55)-(62): a triagem sem modelo (sinais, pulo sem sessão, sinais no pedido), o modo poda (pedido, teto que exige terminar menor, poda grande
 *      que guarda o diff), a retomada depois do teto de tempo e a soma do custo da passada ao da atividade. Os cenários de antes ganharam um sinal
 *      (a nota pede "Armadilha nova") porque, sem nenhum, a sessão já nem abre.
 *
 * Rode com `node scripts/testar-documentador.mjs`.
 */
import { execFileSync, spawnSync } from 'child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'

const url = (p) => pathToFileURL(join(process.cwd(), p)).href
// 23/12: o pós-fechamento solta a varredura do registro de dificuldades; as suítes não podem lançar processo de verdade (nem chamar modelo).
process.env.MIKOSHI_SEM_FUNDO = '1'
const { separarNotaDaVerdade, temNota, repositoriosCitadosNoArquivo, TITULO_DA_NOTA_DA_VERDADE, notaPedeMudancaNaBase, lerDoHead, ErroDeLeituraDoGit, tetoPelasNotas, iniciarDocumentador, caminhoPermitido, caminhosDoPorcelain, lerParaDocumentar, fasesPeloAtividadeJson, prefixoDaIA, systemPromptDoDocumentador, promptDoDocumentador, repositoriosCitadosNasNotas, naoDocumenteiDoRelato, refsDaAtividade, conferirCodigoNaBase, MAXIMO_DE_DIVIDAS_POR_CONCLUSAO, mensagemDoCommit, TIMEOUT_POR_REPOSITORIO_MS, licoesDoRelato, recadoDoRelato, apelidoDaAtividade, textoDoRecadoAoProjeto, sinaisDeQueHaAlgoAAprender, notasDoRepositorio, notaDescreveArmadilha, SINAIS_PROCURADOS, criarOrcamentoDeLeitura, hookDoOrcamentoDeLeitura, opcoesDaSessaoDeDocumentacao, resumoDosPassos, LEITURAS_FORA_ANTES_DA_PRIMEIRA_ESCRITA, LEITURAS_FORA_POR_ESCRITA, ESFORCO_DO_DOCUMENTADOR, problemasDaRetomada, religarCardArquivado } = await import(url('ponte/documentador.mjs'))

let falhou = 0
async function verificar(nome, fn) {
  try {
    await fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}
function esperar(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

const g = (cwd, args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).toString().trim()

/**
 * Um cenário: `home` com `backlog/<slug>` (a atividade já arquivada, como na vida real quando a fila chega), um repositório git
 * `Repo` com `docs/.IA/README.md` commitado na base `develop` e publicado num `origin` bare, e o `para-documentar.md` que
 * `concluir_atividade` grava (com o bloco json do cabeçalho).
 */
function montarCenario({ notas = 'Decisão: a rota /x passou a devolver 404 em vez de 500. Armadilha nova (se couber): o seeder exige APP_KEY.', base = 'develop', somenteLeitura = false, arquivosTocados = ['src/a.ts'] } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'documentador-teste-'))
  const home = join(raiz, 'home')
  const slug = 'busca-de-peca'
  const pasta = join(home, 'backlog', slug)
  mkdirSync(join(pasta, 'observacoes'), { recursive: true })
  writeFileSync(join(pasta, 'historico.md'), '# Pedido recebido\n\n## História da atividade\n\nFoi feita.\n', 'utf8')

  const remoto = join(raiz, 'origin.git')
  mkdirSync(remoto)
  g(remoto, ['init', '-q', '--bare'])
  const repo = join(raiz, 'Repo')
  mkdirSync(join(repo, 'docs', '.IA'), { recursive: true })
  g(repo, ['init', '-q', '-b', base])
  // O commit do documentador usa a identidade do clone (na VPS o git já a tem: o merge do `concluir_atividade` commita por lá).
  g(repo, ['config', 'user.name', 'teste'])
  g(repo, ['config', 'user.email', 'teste@mikoshi.local'])
  writeFileSync(join(repo, 'docs', '.IA', 'README.md'), '# .IA\n\n- ARMADILHAS.md — o que já quebrou\n', 'utf8')
  writeFileSync(join(repo, 'CLAUDE.md'), '# Repo\n\nRegras.\n', 'utf8')
  mkdirSync(join(repo, 'src'))
  writeFileSync(join(repo, 'src', 'a.ts'), 'export const a = 1\n', 'utf8')
  g(repo, ['add', '.'])
  g(repo, ['commit', '-q', '-m', 'base'])
  g(repo, ['remote', 'add', 'origin', remoto])
  g(repo, ['push', '-q', '-u', 'origin', base])

  const cabecalho = {
    slug,
    titulo: 'Busca de peça',
    data: '2026-10-30T12:00:00.000Z',
    repositorios: [{ nome: 'Repo', pasta: repo, base, ...(somenteLeitura ? { somenteLeitura: true } : {}) }],
    fases: [{ numero: 1, nome: 'Rota', repositorio: 'Repo', arquivosTocados }]
  }
  writeFileSync(
    join(pasta, 'observacoes', 'para-documentar.md'),
    `# Para documentar — Busca de peça\n\n## Repositórios tocados\n\n- \`Repo\`\n\n## Notas da Arquiteta\n\n${notas}\n\n\`\`\`json\n${JSON.stringify(cabecalho, null, 2)}\n\`\`\`\n`,
    'utf8'
  )
  const eventos = []
  const emitir = (e) => eventos.push(e)
  const limpar = () => rmSync(raiz, { recursive: true, force: true })
  return { raiz, home, slug, pasta, repo, remoto, base, eventos, emitir, limpar }
}

/** Um dublê de sessão que escreve os `arquivos` ({ caminhoRelativo: conteúdo }) na cwd que recebe e devolve um relato. */
function sessaoQueEscreve(arquivos, { custoUsd = 0.07, atrasoMs = 0, relato = 'Atualizei ARMADILHAS.md com o seeder.' } = {}) {
  const chamadas = []
  const rodarSessao = async (args) => {
    chamadas.push(args)
    if (atrasoMs) await esperar(atrasoMs)
    for (const [rel, conteudo] of Object.entries(arquivos)) {
      const alvo = join(args.cwd, rel)
      mkdirSync(join(alvo, '..'), { recursive: true })
      writeFileSync(alvo, conteudo, 'utf8')
    }
    return { resultado: relato, custoUsd }
  }
  return { rodarSessao, chamadas }
}

await verificar('(0a) 04/11: commit recusado por hook: nada fica em stage, o Jean é avisado e o patch fica guardado', async () => {
  const c = montarCenario()
  try {
    writeFileSync(join(c.repo, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho "aqui so se escreve em api/v1" >&2\nexit 1\n', { mode: 0o755 })
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- algo\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: c.repo, encoding: 'utf8' })
    assert(status.trim() === '', `o clone ficou sujo: ${status}`)
    assert(c.eventos.some((e) => e.event === 'documentador-erro'), 'sem documentador-erro')
    assert(c.eventos.some((e) => e.event === 'aviso' && e.tipo === 'documentacao-falhou'), 'sem aviso ao Jean')
    assert(readFileSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md'), 'utf8').includes('algo'), 'o patch não ficou guardado')
  } finally {
    c.limpar()
  }
})

await verificar('(0b) 04/11: repositório com escrita restrita não abre sessão, e o dono recebe o que é dele mesmo sem ser citado', async () => {
  const c = montarCenario({ notas: 'Armadilha nova (se couber) do Legado: idos não é numtemp.' })
  try {
    const caminho = join(c.pasta, 'observacoes', 'para-documentar.md')
    const texto = readFileSync(caminho, 'utf8')
    const cab = JSON.parse(/```json\n([\s\S]*?)```/.exec(texto)[1])
    cab.repositorios.push({ nome: 'Legado', pasta: join(c.raiz, 'Legado'), base: '6.6.0.1', escritaSoEm: ['api/v1'] })
    writeFileSync(caminho, texto.replace(/```json\n[\s\S]*?```/, `\`\`\`json\n${JSON.stringify(cab)}\n\`\`\``), 'utf8')
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- idos\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 1 && chamadas[0].repositorio === 'Repo', `sessões: ${chamadas.map((x) => x.repositorio)}`)
    assert(chamadas[0].prompt.includes('Repositórios sem base própria') && chamadas[0].prompt.includes('Legado'), 'o dono não foi avisado do que recebe')
    assert(c.eventos.some((e) => e.event === 'documentador-pulou' && e.repositorio === 'Legado'), 'o restrito não foi pulado')
  } finally {
    c.limpar()
  }
})

await verificar('(0c) 04/11: o teto cresce com as notas, até 10 min', async () => {
  assert(tetoPelasNotas('x'.repeat(11_900)) === 10 * 60_000, `11,6 KB: ${tetoPelasNotas('x'.repeat(11_900))}`)
  assert(tetoPelasNotas('curta') === 4.5 * 60_000, `curta: ${tetoPelasNotas('curta')}`)
  assert(tetoPelasNotas('x'.repeat(100_000)) === 10 * 60_000, 'sem limite')
})

await verificar('(1) deploy autônomo: commit só com docs/.IA/ARMADILHAS.md na base, push, evento documentacao e seção no historico.md — sem duplicar', async () => {
  const c = montarCenario()
  try {
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- o seeder exige APP_KEY\n' }, { relato: 'Atualizei ARMADILHAS.md com o seeder.\n\nNão documentei: a decisão do 404 já está na base da verdade (docs/decisoes).' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 1 && chamadas[0].cwd === c.repo && chamadas[0].repositorio === 'Repo', `uma sessão, na pasta do repositório: ${JSON.stringify(chamadas.map((x) => x.cwd))}`)
    assert(chamadas[0].abortController instanceof AbortController && !chamadas[0].abortController.signal.aborted, 'a sessão recebe o AbortController do teto por repositório (não abortado quando coube)')
    assert(chamadas[0].prompt.includes('o seeder exige APP_KEY') && chamadas[0].prompt.includes('`src/a.ts`') && chamadas[0].prompt.includes('ARMADILHAS.md — o que já quebrou'), 'o pedido leva as notas da Arquiteta, os arquivos tocados e o índice da .IA')
    assert(chamadas[0].systemPrompt.includes('docs/.IA/**') && chamadas[0].systemPrompt.includes('três perguntas') && chamadas[0].systemPrompt.includes('ATUALIZE, não acumule') && chamadas[0].systemPrompt.includes('português do Brasil'), 'o system prompt tem o envelope, as três perguntas e a regra de idioma')
    assert(chamadas[0].prompt.includes('## Tamanho hoje') && chamadas[0].prompt.includes('ARMADILHAS.md`: não existe (teto 250)') && chamadas[0].prompt.includes('`CLAUDE.md`: 3 linhas (teto 120)') && chamadas[0].prompt.includes('README da .IA: 3 linhas (teto 40)'), `o pedido traz o tamanho de hoje:\n${chamadas[0].prompt}`)
    assert(chamadas[0].podeEscrever(join(c.repo, 'docs', '.IA', 'MAPA.md')) && !chamadas[0].podeEscrever(join(c.repo, 'src', 'a.ts')), 'a sessão recebe o juiz de escrita (docs/.IA sim, src não)')
    const ev = c.eventos.find((e) => e.event === 'documentacao')
    assert(ev && ev.slug === c.slug && ev.repositorio === 'Repo' && ev.arquivos.join() === 'docs/.IA/ARMADILHAS.md' && /^[0-9a-f]{7,}$/.test(ev.commit) && ev.push === true && ev.custoUsd === 0.07, `esperava o evento documentacao completo: ${JSON.stringify(c.eventos)}`)
    assert(g(c.repo, ['status', '--porcelain']) === '', 'o clone fica limpo depois do commit')
    // 02/11 (decisão do Jean): o repositório do projeto não fala da plataforma — a mensagem diz o assunto, sem slug nem trailer.
    assert(g(c.repo, ['log', '-1', '--pretty=%s']) === mensagemDoCommit('Busca de peça') && !/Mikoshi|Documentador|rein-/.test(g(c.repo, ['log', '-1', '--pretty=%B'])), `a mensagem do commit, sem rastro da plataforma:\n${g(c.repo, ['log', '-1', '--pretty=%B'])}`)
    assert(ev.naoDocumentei === 'a decisão do 404 já está na base da verdade (docs/decisoes).', `o evento documentacao leva naoDocumentei: ${JSON.stringify(ev)}`)
    assert(g(c.repo, ['show', '--stat', '--pretty=', 'HEAD']).includes('ARMADILHAS.md') && !g(c.repo, ['show', '--stat', '--pretty=', 'HEAD']).includes('src/'), 'o commit só tem o arquivo da .IA')
    assert(g(c.repo, ['rev-parse', 'HEAD']) === g(c.remoto, ['rev-parse', c.base]), 'o push levou a base ao origin')
    const historico = readFileSync(join(c.pasta, 'historico.md'), 'utf8')
    assert(historico.includes('#### Documentação de fundo — Repo (') && historico.includes('<!-- documentador: Repo -->') && historico.includes('`docs/.IA/ARMADILHAS.md`') && historico.includes(`Commit \`${ev.commit}\``), `a seção no historico.md:\n${historico}`)
    assert(historico.includes('Não documentei: a decisão do 404 já está na base da verdade'), `a seção diz o que ficou de fora:\n${historico}`)

    // Segunda chamada (a mesma conclusão de novo): a sessão escreve o MESMO conteúdo — nada muda, nada commita, a seção não duplica.
    await d.aoConcluir({ slug: c.slug })
    const depois = readFileSync(join(c.pasta, 'historico.md'), 'utf8')
    assert((depois.match(/<!-- documentador: Repo -->/g) ?? []).length === 1, 'a seção do repositório aparece UMA vez só')
    assert(c.eventos.filter((e) => e.event === 'documentacao').length === 1 && c.eventos.some((e) => e.event === 'documentador-pulou' && e.repositorio === 'Repo' && e.motivo.includes('não mudou')), `a segunda vez vira documentador-pulou: ${JSON.stringify(c.eventos.slice(-2))}`)
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '2', 'só um commit de documentação além da base')
  } finally {
    c.limpar()
  }
})

await verificar('(2) a sessão muda src/x.ts junto com a .IA: NENHUM commit, documentador-erro com a lista, o que ela escreveu vira patch e o clone volta limpo', async () => {
  const c = montarCenario()
  try {
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n', 'src/x.ts': 'export const x = 2\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const erro = c.eventos.find((e) => e.event === 'documentador-erro')
    assert(erro && erro.repositorio === 'Repo' && erro.fora?.join() === 'src/x.ts' && erro.mensagem.includes('src/x.ts') && !erro.mensagem.includes('ARMADILHAS'), `esperava documentador-erro listando só o que ficou fora: ${JSON.stringify(c.eventos)}`)
    assert(!c.eventos.some((e) => e.event === 'documentacao'), 'sem evento documentacao')
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '1', 'nenhum commit')
    // 02/11 (REIN): o clone sujo travava a atividade seguinte — o que a sessão escreveu vira patch e o clone volta limpo.
    assert(g(c.repo, ['status', '--porcelain']) === '', `o clone volta limpo:\n${g(c.repo, ['status', '--porcelain'])}`)
    const pendente = readFileSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md'), 'utf8')
    assert(pendente.includes('src/x.ts') && pendente.includes('ARMADILHAS.md') && pendente.includes('```diff'), `o patch fica em observacoes/documentacao-pendente.md:\n${pendente.slice(0, 400)}`)
    assert(readFileSync(join(c.pasta, 'historico.md'), 'utf8').includes('FORA da base de conhecimento'), 'o historico.md diz o que aconteceu')
  } finally {
    c.limpar()
  }
})

await verificar('(3) base suja ou clone fora da base: documentador-pulou com o motivo, sem chamar a sessão', async () => {
  const c = montarCenario()
  try {
    writeFileSync(join(c.repo, 'src', 'a.ts'), 'export const a = 2\n', 'utf8')
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# x\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    let pulou = c.eventos.find((e) => e.event === 'documentador-pulou')
    assert(pulou && pulou.repositorio === 'Repo' && pulou.motivo.includes('sujo'), `esperava documentador-pulou por clone sujo: ${JSON.stringify(c.eventos)}`)
    assert(chamadas.length === 0, 'a sessão não roda em clone sujo')

    g(c.repo, ['checkout', '-q', '--', 'src/a.ts'])
    g(c.repo, ['checkout', '-q', '-b', 'feat/outra'])
    c.eventos.length = 0
    await d.aoConcluir({ slug: c.slug })
    pulou = c.eventos.find((e) => e.event === 'documentador-pulou')
    assert(pulou && pulou.motivo.includes('feat/outra') && pulou.motivo.includes('develop'), `esperava documentador-pulou por estar fora da base: ${JSON.stringify(c.eventos)}`)
    assert(chamadas.length === 0 && g(c.repo, ['rev-list', '--count', 'HEAD']) === '1', 'nada rodou, nada commitou')
  } finally {
    c.limpar()
  }
})

await verificar('(4) deploy do Jean (DKT): sem commit e sem push — diff em observacoes/documentacao-pendente.md, documentador-pendente, clone limpo', async () => {
  const c = montarCenario()
  try {
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- o seeder exige APP_KEY\n', 'CLAUDE.md': '# Repo\n\nRegras.\n\n- rode o seeder com APP_KEY\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'jean' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 1 && chamadas[0].cwd !== c.repo, 'a sessão roda fora do clone (worktree temporária)')
    assert(!existsSync(chamadas[0].cwd), 'a worktree temporária foi descartada')
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '1' && g(c.repo, ['rev-parse', 'HEAD']) === g(c.remoto, ['rev-parse', c.base]), 'nenhum commit na base, nada publicado')
    assert(g(c.repo, ['status', '--porcelain']) === '' && !existsSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md')), 'o clone de verdade fica limpo')
    assert(g(c.repo, ['worktree', 'list']).split('\n').length === 1, 'sem worktree pendurada')
    const pend = c.eventos.find((e) => e.event === 'documentador-pendente')
    assert(pend && pend.repositorio === 'Repo' && pend.arquivos.includes('docs/.IA/ARMADILHAS.md') && pend.arquivos.includes('CLAUDE.md'), `esperava documentador-pendente: ${JSON.stringify(c.eventos)}`)
    const doc = c.eventos.find((e) => e.event === 'documentacao')
    assert(doc && doc.commit === null && doc.push === false && doc.pendente === true && doc.custoUsd === 0.07, `o evento documentacao sai com commit null e push false: ${JSON.stringify(doc)}`)
    const arquivo = readFileSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md'), 'utf8')
    assert(arquivo.includes('## Repo — base `develop`') && arquivo.includes('deploy "jean"') && arquivo.includes('```diff') && arquivo.includes('+- o seeder exige APP_KEY') && arquivo.includes('+- rode o seeder com APP_KEY') && arquivo.includes('docs/.IA/ARMADILHAS.md'), `o pendente leva o diff inteiro (arquivo novo e editado):\n${arquivo}`)
    assert(readFileSync(join(c.pasta, 'historico.md'), 'utf8').includes('Sem commit: o merge deste projeto é do Jean'), 'o historico.md explica o porquê')
  } finally {
    c.limpar()
  }
})

await verificar('(4b) 06/11: .IA fora do git (exclude): a worktree recebe a cópia, o que a sessão escreve nela volta ao clone, o patch leva só o versionado', async () => {
  const c = montarCenario()
  try {
    g(c.repo, ['rm', '-q', '-r', '--cached', 'docs/.IA'])
    g(c.repo, ['commit', '-q', '-m', 'tira a .IA do git'])
    writeFileSync(join(c.repo, '.git', 'info', 'exclude'), 'docs/.IA/\n', 'utf8')
    let viuOIndice = false
    const base = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- criar() é o único jeito de nascer tarefa\n', 'CLAUDE.md': '# Repo\n\nRegras.\n\n- veja .IA\n' })
    const rodarSessao = async (args) => {
      viuOIndice = existsSync(join(args.cwd, 'docs', '.IA', 'README.md'))
      return base.rodarSessao(args)
    }
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'jean' })
    await d.aoConcluir({ slug: c.slug })
    assert(viuOIndice, 'a sessão, na worktree, enxerga a .IA que o clone tem')
    assert(readFileSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md'), 'utf8').includes('criar()'), 'o que ela escreveu na .IA foi gravado no clone')
    assert(g(c.repo, ['status', '--porcelain']) === '', 'o clone continua limpo para o git')
    const arquivo = readFileSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md'), 'utf8')
    assert(arquivo.includes('Arquivos: `CLAUDE.md`\n') && !arquivo.includes('diff --git a/docs/.IA'), `o patch leva só o que o git versiona:\n${arquivo}`)
    const local = c.eventos.find((e) => e.event === 'documentacao' && e.local)
    assert(local && local.arquivos.includes('docs/.IA/ARMADILHAS.md'), `sai o evento da .IA local: ${JSON.stringify(c.eventos)}`)
    assert(readFileSync(join(c.pasta, 'historico.md'), 'utf8').includes('não é versionada'), 'o historico.md diz que a .IA foi gravada direto no clone')
  } finally {
    c.limpar()
  }
})

await verificar('(5) fechar() espera a fila; erro na sessão vira documentador-erro e a fila segue; somenteLeitura e pasta sem para-documentar.md viram documentador-pulou', async () => {
  const c = montarCenario()
  try {
    let vez = 0
    const rodarSessao = async (args) => {
      vez++
      if (vez === 1) throw new Error('a API caiu (simulado)')
      await esperar(150)
      writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), '# depois do erro\n', 'utf8')
      return { resultado: 'ok', custoUsd: 0.01 }
    }
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const erro = c.eventos.find((e) => e.event === 'documentador-erro')
    assert(erro && erro.repositorio === 'Repo' && erro.mensagem.includes('a API caiu'), `o erro da sessão vira evento com a mensagem: ${JSON.stringify(c.eventos)}`)
    assert(g(c.repo, ['status', '--porcelain']) === '' && g(c.repo, ['rev-list', '--count', 'HEAD']) === '1', 'nada commitado nem sujo depois do erro')

    d.aoConcluir({ slug: c.slug }) // SEM await — fire-and-forget, como a produção usa
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '1', 'ainda não commitou — a fila é assíncrona')
    await d.fechar()
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '2' && c.eventos.some((e) => e.event === 'documentacao'), 'depois de fechar(), a sessão lenta já commitou')

    // Sem para-documentar.md: pulou, sem erro.
    c.eventos.length = 0
    rmSync(join(c.pasta, 'observacoes', 'para-documentar.md'))
    await d.aoConcluir({ slug: c.slug })
    assert(c.eventos.some((e) => e.event === 'documentador-pulou' && e.motivo.includes('para-documentar.md')) && !c.eventos.some((e) => e.event === 'documentador-erro'), `sem o arquivo é pulou, não erro: ${JSON.stringify(c.eventos)}`)
    // Atividade que não existe em lugar nenhum: erro (com a mensagem), sem derrubar nada.
    c.eventos.length = 0
    await d.aoConcluir({ slug: 'nao-existe' })
    assert(c.eventos.some((e) => e.event === 'documentador-erro' && e.slug === 'nao-existe'), `sem pasta é documentador-erro: ${JSON.stringify(c.eventos)}`)
  } finally {
    c.limpar()
  }

  const r = montarCenario({ somenteLeitura: true })
  try {
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# x\n' })
    const d = iniciarDocumentador({ home: r.home, emitir: r.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: r.slug })
    assert(chamadas.length === 0 && r.eventos.some((e) => e.event === 'documentador-pulou' && e.repositorio === 'Repo' && e.motivo.includes('só de leitura')), `somenteLeitura: pulou sem sessão: ${JSON.stringify(r.eventos)}`)
  } finally {
    r.limpar()
  }
})

await verificar('(6) puras: caminhoPermitido, caminhosDoPorcelain, lerParaDocumentar, prefixoDaIA e os prompts', async () => {
  // A raiz tem de ser absoluta NA PLATAFORMA que roda o teste: no Linux (a VPS, onde a ponte vive) `C:/x/Repo` é caminho relativo,
  // e o `join` dele não é "absoluto" — o caso testaria outra coisa (07/11, primeira rodada no Linux).
  const raizDoSistema = process.platform === 'win32' ? 'C:/' : '/'
  const repo = `${raizDoSistema}x/Repo`
  const ok = (p) => caminhoPermitido(repo, 'docs/.IA', p)
  assert(ok('docs/.IA/ARMADILHAS.md') && ok('docs/.IA/decisoes/2026-10-30-x.md') && ok(join(repo, 'docs', '.IA', 'MAPA.md')) && ok('CLAUDE.md') && ok('AGENTS.md') && ok('docs\\.IA\\REGRAS.md'), 'a base de conhecimento passa (relativo, absoluto, barra invertida)')
  assert(!ok('docs/.IA/environment/ambientes.json') && !ok('docs/.IA/state/session.md') && !ok('docs/.IA/rascunho/x.md'), 'as partes locais da .IA não passam')
  assert(!ok('src/a.ts') && !ok('README.md') && !ok('docs/produto/regras.md') && !ok('docs/decisoes/adr.md') && !ok('../fora/docs/.IA/x.md') && !ok(`${raizDoSistema}outro/docs/.IA/x.md`) && !ok('docs/.IA') && !ok(''), 'código, base da verdade e fora do repositório não passam')
  assert(caminhoPermitido(repo, '.IA', '.IA/ARMADILHAS.md') && !caminhoPermitido(repo, '.IA', 'docs/.IA/ARMADILHAS.md'), 'no projeto antigo vale a .IA da raiz, e só ela')

  assert(caminhosDoPorcelain(' M docs/.IA/README.md\n?? docs/.IA/ARMADILHAS.md\nR  docs/.IA/a.md -> docs/.IA/b.md\n?? "docs/.IA/com espaço.md"\n\n').join('|') === 'docs/.IA/README.md|docs/.IA/ARMADILHAS.md|docs/.IA/b.md|docs/.IA/com espaço.md', 'o porcelain vira caminhos (rename: o destino; aspas tiradas)')
  assert(caminhosDoPorcelain('').length === 0 && caminhosDoPorcelain(undefined).length === 0, 'vazio')

  const cab = lerParaDocumentar('# x\r\n\r\n```json\r\n{"slug":"s","repositorios":[{"nome":"A","pasta":"/a"}]}\r\n```\r\n')
  assert(cab && cab.slug === 's' && cab.repositorios[0].nome === 'A', 'lê o bloco json (com CRLF)')
  assert(lerParaDocumentar('sem bloco') === null && lerParaDocumentar('```json\n{"slug":"s"}\n```') === null && lerParaDocumentar('```json\n{ quebrado\n```') === null, 'sem bloco, sem repositorios ou json quebrado: null')

  const raiz = mkdtempSync(join(tmpdir(), 'documentador-ia-'))
  try {
    assert(prefixoDaIA(raiz) === 'docs/.IA', 'sem nada: docs/.IA (vai ser criada)')
    mkdirSync(join(raiz, '.IA'))
    assert(prefixoDaIA(raiz) === '.IA', 'só a antiga: .IA')
    mkdirSync(join(raiz, 'docs', '.IA'), { recursive: true })
    assert(prefixoDaIA(raiz) === 'docs/.IA', 'as duas: a nova vence')
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }

  const sp = systemPromptDoDocumentador({ repositorio: 'Ctrle7Api', prefixoIA: 'docs/.IA' })
  assert(sp.includes('Ctrle7Api') && sp.includes('Sem Bash, sem commit, sem push') && sp.includes('só entra com ok') && sp.includes('## Arquivos') && sp.includes('## Lições para a Mikoshi') && sp.includes('## Recado ao chat') && sp.includes('diário'), 'o system prompt: envelope, pendência de base da verdade, as três seções do relato, sem diário')
  // 15/11: as três perguntas, os tetos (dos números exportados) e o fim do acumulador.
  assert(sp.includes('1. É sobre o código deste repositório?') && sp.includes('2. Ainda NÃO está dito?') && sp.includes('3. Sem isso, quem monta a SPEC ou o plano erraria?'), 'as três perguntas')
  assert(sp.includes('até 250 linhas') && sp.includes('até 120') && sp.includes('até 40') && sp.includes('MODO PODA') && sp.includes('terminar MENOR'), 'os tetos e a regra de quem já está acima (modo poda, 20/11)')
  assert(sp.includes('(Teste que pega: <caminho>)') && sp.includes('Sintoma: … Causa: … Como evitar: …') && sp.includes('Para onde vai cada fato'), 'regras de saída, formato do item e destinos')
  assert(!sp.includes('PLANO-IA-ENXUTA') && !sp.includes('mapa de onde mora') && !/entra é o que um agente precisaria/.test(sp), 'sem a lista antiga do que entra')
  assert(/NÃO escreve\. É da base da verdade/.test(sp) && sp.indexOf('regra de negócio') > sp.indexOf('Para onde vai cada fato'), '"regra de negócio" só aparece como coisa que NÃO se escreve')
  // 07/12 (Reforma Tributária): sem número de linha, sem renumerar item, e a base da verdade dentro da .IA quando o projeto a tem lá.
  assert(sp.includes('Nunca número de linha') && sp.includes('a função, o método ou a classe') && sp.includes('Não renumere nem renomeie os itens que já existem'), 'o system prompt proíbe número de linha e renumerar item')
  assert(sp.includes('(`docs/` fora da `.IA`)') && !sp.includes('docs/.IA/verdade/'), 'sem a base da verdade na .IA, o destino segue o de sempre')
  const spVerdade = systemPromptDoDocumentador({ repositorio: 'Core', prefixoIA: 'docs/.IA', verdadeNaIA: true })
  assert(!/NÃO escreve\. É da base da verdade/.test(spVerdade) && spVerdade.includes('`docs/.IA/verdade/`') && spVerdade.includes('`docs/.IA/verdade/README.md`') && spVerdade.includes('`Status:`') && spVerdade.includes('a que já existe não se edita') && spVerdade.includes('O fato já está na base da verdade (`docs/.IA/verdade/`)'), 'com a base da verdade na .IA, regra e contrato vão para verdade/, e decisão aceita não se edita')
  assert(!promptDoDocumentador({ slug: 's', titulo: 'T', repositorio: 'R', prefixoIA: 'docs/.IA', notas: '', arquivosTocados: [], indice: '', semBase: ['L'] }).includes('entram aqui, em'), 'o pedido não manda mais gravar fato de outro repositório no ARMADILHAS')
  // 15/11: relato -> lições e recado.
  const relatoModelo = '## Arquivos\n- docs/.IA/ARMADILHAS.md: entrou 1, saiu 2\n\n## Lições para a Mikoshi\n- a QA não lê o log do seeder\n- prova por tela precisa do preview de pé\n\n## Recado ao chat\n- pendência de base da verdade: contrato do 409 em docs/integracoes/x.md (fonte: src/a.ts)\n\nNão documentei: nada'
  assert(licoesDoRelato(relatoModelo).join('|') === 'a QA não lê o log do seeder|prova por tela precisa do preview de pé', `lições: ${JSON.stringify(licoesDoRelato(relatoModelo))}`)
  assert(recadoDoRelato(relatoModelo).length === 1 && recadoDoRelato(relatoModelo)[0].startsWith('pendência de base da verdade'), 'recado')
  assert(licoesDoRelato('## Lições para a Mikoshi\nnada\n').length === 0 && licoesDoRelato('## Lições para a Mikoshi\n- nada\n').length === 0 && recadoDoRelato('sem seção').length === 0 && licoesDoRelato(undefined).length === 0, 'nada ou ausente: vazio')
  assert(licoesDoRelato(`## Lições para a Mikoshi\n- ${'x'.repeat(900)}\n`)[0].length === 600, 'item cortado em 600')
  assert(recadoDoRelato(`## Recado ao chat\n${Array.from({ length: 30 }, (_, i) => `- item ${i}`).join('\n')}\n`).length === 20, 'até 20 itens')
  assert(apelidoDaAtividade({}, 'rein-2026-11-14-resumo') === 'rein' && apelidoDaAtividade({ projeto: 'dkt' }, 'x-2026-11-14') === 'dkt' && apelidoDaAtividade({}, 'sem-data') === 'geral', 'apelido do projeto')
  assert(sp.includes('"Não documentei: …"') && sp.includes('"Não documentei: nada"'), 'avaliação de 30/10: o prompt pede a última linha "Não documentei: …"')
  const p = promptDoDocumentador({ slug: 's', titulo: 'T', repositorio: 'R', prefixoIA: 'docs/.IA', notas: '', arquivosTocados: [], indice: '' })
  assert(p.includes('não deixou notas') && p.includes('nenhum arquivo medido') && p.includes('não existe ainda'), 'sem notas, sem arquivos, sem índice: o pedido diz')

  // Avaliação de 30/10: as puras novas.
  assert(JSON.stringify(repositoriosCitadosNasNotas('Para a .IA da Ctrle7Api: o 409 mudou. O Web só aplica a regra.', ['Ctrle7Api', 'Ctrle7Web', 'Outro'])) === '["Ctrle7Api"]', 'cita pelo nome (caso-insensível), e "Web" solto não é "Ctrle7Web"')
  assert(repositoriosCitadosNasNotas('nada de nome aqui', ['A', 'B']).length === 0 && repositoriosCitadosNasNotas('', ['A']).length === 0 && repositoriosCitadosNasNotas('a api', undefined).length === 0, 'sem nome citado (ou sem notas), lista vazia — todos entram')
  assert(naoDocumenteiDoRelato('Resumo.\n\nNão documentei: a nota 4,\n  que já estava na base.') === 'a nota 4, que já estava na base.' && naoDocumenteiDoRelato('NÃO DOCUMENTEI: nada') === 'nada' && naoDocumenteiDoRelato('sem a linha') === '' && naoDocumenteiDoRelato(`Não documentei: ${'x'.repeat(700)}`).length === 600, 'a última linha "Não documentei" (qualquer caixa, várias linhas), até 600')
  assert(TIMEOUT_POR_REPOSITORIO_MS === 4 * 60_000, 'o teto por repositório é 4 min')
})

await verificar('(8) avaliação de 30/10: teto POR repositório — estourou: aborta a sessão, documentador-erro com os arquivos modificados (patch guardado, clone limpo, sem commit) e o próximo repositório ainda roda', async () => {
  const c = montarCenario()
  // Um segundo repositório, limpo, para provar que a fila segue depois do estouro.
  const repo2 = join(c.raiz, 'Repo2')
  mkdirSync(join(repo2, 'docs', '.IA'), { recursive: true })
  g(repo2, ['init', '-q', '-b', 'develop'])
  g(repo2, ['config', 'user.name', 'teste'])
  g(repo2, ['config', 'user.email', 'teste@mikoshi.local'])
  writeFileSync(join(repo2, 'docs', '.IA', 'README.md'), '# .IA\n', 'utf8')
  g(repo2, ['add', '.'])
  g(repo2, ['commit', '-q', '-m', 'base'])
  const remoto2 = join(c.raiz, 'origin2.git')
  mkdirSync(remoto2)
  g(remoto2, ['init', '-q', '--bare'])
  g(repo2, ['remote', 'add', 'origin', remoto2])
  g(repo2, ['push', '-q', '-u', 'origin', 'develop'])
  const cab = JSON.parse(/```json\n([\s\S]*?)```/.exec(readFileSync(join(c.pasta, 'observacoes', 'para-documentar.md'), 'utf8'))[1])
  cab.repositorios.push({ nome: 'Repo2', pasta: repo2, base: 'develop' })
  writeFileSync(join(c.pasta, 'observacoes', 'para-documentar.md'), `# x\n\n## Notas da Arquiteta\n\nArmadilha nova (se couber): notas sem nome de repositório\n\n\`\`\`json\n${JSON.stringify(cab, null, 2)}\n\`\`\`\n`, 'utf8')
  try {
    const chamadas = []
    const rodarSessao = async (args) => {
      chamadas.push(args)
      if (args.repositorio === 'Repo') {
        // Escreve e fica presa: o teto (50 ms) estoura antes de ela voltar; o abort chega pelo AbortController.
        writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), '# meio escrito\n', 'utf8')
        await new Promise((resolve) => args.abortController.signal.addEventListener('abort', resolve, { once: true }))
        await esperar(30)
        return { resultado: 'tarde demais', custoUsd: 1 }
      }
      writeFileSync(join(args.cwd, 'docs', '.IA', 'MAPA.md'), '# mapa\n', 'utf8')
      return { resultado: 'ok\n\nNão documentei: nada', custoUsd: 0.02 }
    }
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo', tetoPorRepositorioMs: 50 })
    await d.aoConcluir({ slug: c.slug })
    const erro = c.eventos.find((e) => e.event === 'documentador-erro' && e.repositorio === 'Repo')
    assert(erro && /teto de 0 s|teto de \d+ s/.test(erro.mensagem) && erro.arquivosModificados?.join() === 'docs/.IA/ARMADILHAS.md' && erro.tetoMs === 50, `documentador-erro do teto com os arquivos modificados: ${JSON.stringify(c.eventos)}`)
    assert(chamadas[0].abortController.signal.aborted === true, 'a sessão presa foi abortada')
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '1' && g(c.repo, ['status', '--porcelain']) === '', 'nada commitado no Repo e o clone voltou limpo')
    assert(readFileSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md'), 'utf8').includes('ARMADILHAS.md'), 'o que a sessão escreveu ficou como patch em observacoes/')
    assert(readFileSync(join(c.pasta, 'historico.md'), 'utf8').includes('estourou o teto') && readFileSync(join(c.pasta, 'historico.md'), 'utf8').includes('documentacao-pendente.md'), 'o historico.md diz onde ficou o patch')
    const doc = c.eventos.find((e) => e.event === 'documentacao' && e.repositorio === 'Repo2')
    assert(chamadas.length === 3 && doc && doc.push === true && g(repo2, ['rev-list', '--count', 'HEAD']) === '2' && g(repo2, ['log', '-1', '--pretty=%s']).startsWith('docs(.IA): armadilhas e decisões'), `o Repo (sessão + a retomada que também estourou) e o Repo2 ainda foi documentado e commitado: ${JSON.stringify(c.eventos)}`)
    assert(doc.naoDocumentei === 'nada', 'o "Não documentei: nada" chega inteiro')
  } finally {
    c.limpar()
  }
})

await verificar('(9) avaliação de 30/10: as notas citam outro repositório pelo nome → este é pulado sem sessão ("notas não citam <repo>"); sem nome nas notas, entra', async () => {
  const c = montarCenario({ notas: 'Para a .IA da Ctrle7Api: a armadilha do 409 mudou (nota 1). Nada para o front.' })
  try {
    const cab = JSON.parse(/```json\n([\s\S]*?)```/.exec(readFileSync(join(c.pasta, 'observacoes', 'para-documentar.md'), 'utf8'))[1])
    cab.repositorios.push({ nome: 'Ctrle7Api', pasta: join(c.raiz, 'nao-existe'), base: 'homolog' })
    writeFileSync(join(c.pasta, 'observacoes', 'para-documentar.md'), `# x\n\n## Notas da Arquiteta\n\nPara a .IA da Ctrle7Api: a armadilha do 409 mudou (nota 1). Nada para o front.\n\n\`\`\`json\n${JSON.stringify(cab, null, 2)}\n\`\`\`\n`, 'utf8')
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# x\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const pulou = c.eventos.find((e) => e.event === 'documentador-pulou' && e.repositorio === 'Repo')
    assert(pulou && pulou.motivo.startsWith('notas não citam Repo') && pulou.motivo.includes('Ctrle7Api'), `Repo pulado porque as notas citam só a Ctrle7Api: ${JSON.stringify(c.eventos)}`)
    assert(chamadas.length === 0 && g(c.repo, ['rev-list', '--count', 'HEAD']) === '1', 'sem sessão para o Repo (e a Ctrle7Api, sem pasta, pulou pelo motivo de sempre)')
    assert(c.eventos.some((e) => e.event === 'documentador-pulou' && e.repositorio === 'Ctrle7Api' && e.motivo.includes('não existe')), 'o repositório citado segue o caminho normal')
  } finally {
    c.limpar()
  }
})

const nLinhas = (n, p = 'linha') => Array.from({ length: n }, (_, i) => `${p} ${i + 1}`).join('\n') + '\n'

await verificar('(10) 15/11: arquivo novo acima do teto → segunda sessão chamada com os problemas → ainda acima: nenhum commit, patch guardado, clone limpo, documentador-erro citando o teto', async () => {
  const c = montarCenario()
  try {
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': nLinhas(300) })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 2, `duas sessões (a original e a da correção): ${chamadas.length}`)
    assert(chamadas[1].cwd === chamadas[0].cwd && chamadas[1].systemPrompt === chamadas[0].systemPrompt, 'a segunda roda no mesmo cwd e com o mesmo system prompt')
    assert(chamadas[1].prompt.includes('ARMADILHAS.md') && chamadas[1].prompt.includes('300') && chamadas[1].prompt.includes('250') && chamadas[1].prompt.length < chamadas[0].prompt.length, `a segunda leva os problemas num prompt curto:\n${chamadas[1].prompt}`)
    const erro = c.eventos.find((e) => e.event === 'documentador-erro')
    assert(erro && erro.mensagem.includes('teto 250') && erro.mensagem.includes('ARMADILHAS.md') && erro.problemas?.length === 1, `documentador-erro cita o teto: ${JSON.stringify(c.eventos)}`)
    assert(!c.eventos.some((e) => e.event === 'documentacao'), 'sem evento documentacao')
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '1' && g(c.repo, ['status', '--porcelain']) === '' && !existsSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md')), 'nenhum commit e o clone voltou limpo')
    const pendente = readFileSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md'), 'utf8')
    assert(pendente.includes('ARMADILHAS.md') && pendente.includes('linha 300') && pendente.includes('conferência das bases'), 'o patch do que ela escreveu ficou guardado')
  } finally {
    c.limpar()
  }
})

await verificar('(11) 15/11: a segunda sessão corrige o que a conferência recusou → commit normal (com o custo das duas sessões)', async () => {
  const c = montarCenario()
  try {
    let vez = 0
    const prompts = []
    const rodarSessao = async (args) => {
      vez++
      prompts.push(args.prompt)
      writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), nLinhas(vez === 1 ? 300 : 200), 'utf8')
      return { resultado: 'ok\n\nNão documentei: nada', custoUsd: 0.05 }
    }
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(vez === 2 && prompts[1].includes('Corrija só'), 'a segunda sessão rodou com o pedido de correção')
    const ev = c.eventos.find((e) => e.event === 'documentacao')
    assert(ev && /^[0-9a-f]{7,}$/.test(ev.commit) && ev.push === true && Math.abs(ev.custoUsd - 0.1) < 1e-9, `commit normal depois da correção: ${JSON.stringify(c.eventos)}`)
    assert(ev.linhas['docs/.IA/ARMADILHAS.md'].antes === null && ev.linhas['docs/.IA/ARMADILHAS.md'].depois === 200, `linhas do evento: ${JSON.stringify(ev.linhas)}`)
    assert(!c.eventos.some((e) => e.event === 'documentador-erro') && g(c.repo, ['rev-list', '--count', 'HEAD']) === '2', 'sem erro, um commit de documentação')
  } finally {
    c.limpar()
  }
})

await verificar('(12) 15/11: ARMADILHAS.md que já tinha 300 linhas e a sessão deixa com 280 → commit; deixa com 310 → recusado', async () => {
  const c = montarCenario()
  try {
    writeFileSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md'), nLinhas(300), 'utf8')
    g(c.repo, ['add', '.'])
    g(c.repo, ['commit', '-q', '-m', 'armadilhas grande'])
    g(c.repo, ['push', '-q', 'origin', c.base])
    // 310: cresceu estando acima do teto, a segunda sessão (que repete o 310) não resolve → recusado, clone volta aos 300.
    const cresce = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': nLinhas(310) })
    const d1 = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: cresce.rodarSessao, deploy: 'autonomo' })
    await d1.aoConcluir({ slug: c.slug })
    const erro = c.eventos.find((e) => e.event === 'documentador-erro')
    assert(erro && erro.mensagem.includes('MENOR') && cresce.chamadas.length === 2, `310 recusado: ${JSON.stringify(c.eventos)}`)
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '2' && g(c.repo, ['status', '--porcelain']) === '' && readFileSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md'), 'utf8').replace(/\r\n/g, '\n') === nLinhas(300), 'nada commitado e o arquivo voltou aos 300')
    // 280: acima do teto, mas menor que antes → passa de primeira.
    c.eventos.length = 0
    const diminui = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': nLinhas(280) })
    const d2 = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: diminui.rodarSessao, deploy: 'autonomo' })
    await d2.aoConcluir({ slug: c.slug })
    const ev = c.eventos.find((e) => e.event === 'documentacao')
    assert(diminui.chamadas.length === 1 && ev && /^[0-9a-f]{7,}$/.test(ev.commit) && ev.linhas['docs/.IA/ARMADILHAS.md'].antes === 300 && ev.linhas['docs/.IA/ARMADILHAS.md'].depois === 280, `280 passa: ${JSON.stringify(c.eventos)}`)
    assert(diminui.chamadas[0].prompt.includes('300 linhas (teto 250; acima do teto: tem de terminar menor)') && diminui.chamadas[0].prompt.includes('## Modo poda'), 'o pedido avisa que o arquivo já está acima do teto e entra em modo poda')
  } finally {
    c.limpar()
  }
})

// 16/11 (tarefa 22549 da REIN): o título fundido que `docs/infra/publicacao.md` citava. O repositório do cenário passa a ter o título
// no ARMADILHAS e a citação num documento que o agente não escreve.
const TITULO_CITADO = 'API dá 500 em tudo depois de mexer em pasta ou link do servidor'
const ARMADILHAS_COM_TITULO = `# Armadilhas\n\n## ${TITULO_CITADO}\n\nLimpe o cache.\n`
function cenarioComTituloCitado() {
  const c = montarCenario()
  writeFileSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md'), ARMADILHAS_COM_TITULO, 'utf8')
  mkdirSync(join(c.repo, 'docs', 'infra'), { recursive: true })
  writeFileSync(join(c.repo, 'docs', 'infra', 'publicacao.md'), `# Publicação\n\nveja a armadilha "${TITULO_CITADO}" em docs/.IA/ARMADILHAS.md\n`, 'utf8')
  g(c.repo, ['add', '.'])
  g(c.repo, ['commit', '-q', '-m', 'armadilha e citação'])
  g(c.repo, ['push', '-q', 'origin', c.base])
  return c
}

await verificar('(13) 16/11: a sessão remove um título que outro arquivo cita → a conferência recusa → a segunda sessão restaura o título → commit', async () => {
  const c = cenarioComTituloCitado()
  try {
    let vez = 0
    const prompts = []
    const rodarSessao = async (args) => {
      vez++
      prompts.push(args.prompt)
      const texto = vez === 1 ? '# Armadilhas\n\n## Cache fundido\n\nLimpe o cache.\n' : `# Armadilhas\n\n## ${TITULO_CITADO}\n\nLimpe o cache. Fundido aqui.\n`
      writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), texto, 'utf8')
      return { resultado: 'ok\n\nNão documentei: nada', custoUsd: 0.05 }
    }
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(vez === 2 && prompts[1].includes(`o título "${TITULO_CITADO}"`) && prompts[1].includes('docs/infra/publicacao.md:3') && prompts[1].includes('deixou de existir'), `a segunda sessão recebe o problema:\n${prompts[1]}`)
    const ev = c.eventos.find((e) => e.event === 'documentacao')
    assert(ev && /^[0-9a-f]{7,}$/.test(ev.commit) && !c.eventos.some((e) => e.event === 'documentador-erro') && g(c.repo, ['rev-list', '--count', 'HEAD']) === '3', `commit depois da correção: ${JSON.stringify(c.eventos)}`)
    assert(readFileSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md'), 'utf8').includes(`## ${TITULO_CITADO}`), 'o título voltou')
  } finally {
    c.limpar()
  }
})

await verificar('(14) 16/11: a segunda sessão também deixa o título citado de fora → nada commitado, tudo desfeito e guardado como pendente', async () => {
  const c = cenarioComTituloCitado()
  try {
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n## Cache fundido\n\nLimpe o cache.\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 2, `duas sessões: ${chamadas.length}`)
    const erro = c.eventos.find((e) => e.event === 'documentador-erro')
    assert(erro && erro.mensagem.includes(TITULO_CITADO) && erro.mensagem.includes('docs/infra/publicacao.md:3') && erro.problemas?.length === 1, `documentador-erro cita o título: ${JSON.stringify(c.eventos)}`)
    assert(!c.eventos.some((e) => e.event === 'documentacao'), 'sem evento documentacao')
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '2' && g(c.repo, ['status', '--porcelain']) === '' && readFileSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md'), 'utf8').replace(/\r\n/g, '\n') === ARMADILHAS_COM_TITULO, 'nenhum commit e o arquivo voltou ao que era')
    const pendente = readFileSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md'), 'utf8')
    assert(pendente.includes('Cache fundido') && pendente.includes('conferência das bases'), 'o que ela escreveu ficou guardado')
  } finally {
    c.limpar()
  }
})

await verificar('(12b) 15/11: ADR aceita reescrita e ponteiro novo quebrado são recusados; ponteiro que existe e só o Status mudando passam', async () => {
  const c = montarCenario()
  try {
    mkdirSync(join(c.repo, 'docs', '.IA', 'decisoes'), { recursive: true })
    writeFileSync(join(c.repo, 'docs', '.IA', 'decisoes', '001.md'), 'Status: proposta\n\nCorpo.\n', 'utf8')
    g(c.repo, ['add', '.'])
    g(c.repo, ['commit', '-q', '-m', 'adr'])
    const ruim = sessaoQueEscreve({ 'docs/.IA/decisoes/001.md': 'Status: aceita\n\nCorpo reescrito.\n', 'docs/.IA/ARMADILHAS.md': '# A\n\nVeja `src/nao-existe.ts`.\n' })
    const d1 = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: ruim.rodarSessao, deploy: 'autonomo' })
    await d1.aoConcluir({ slug: c.slug })
    const erro = c.eventos.find((e) => e.event === 'documentador-erro')
    assert(erro && erro.problemas.length === 2 && erro.problemas.some((p) => p.includes('decisoes/001.md')) && erro.problemas.some((p) => p.includes('src/nao-existe.ts')), `dois problemas: ${JSON.stringify(c.eventos)}`)
    assert(g(c.repo, ['status', '--porcelain']) === '', 'clone limpo')
    c.eventos.length = 0
    const boa = sessaoQueEscreve({ 'docs/.IA/decisoes/001.md': 'Status: aceita\n\nCorpo.\n', 'docs/.IA/ARMADILHAS.md': '# A\n\nVeja `src/a.ts`.\n' })
    const d2 = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: boa.rodarSessao, deploy: 'autonomo' })
    await d2.aoConcluir({ slug: c.slug })
    assert(boa.chamadas.length === 1 && c.eventos.some((e) => e.event === 'documentacao' && e.commit), `passa: ${JSON.stringify(c.eventos)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(13) 15/11: relato com lições e recado → linha no arquivo da régua, recado-ao-chat.md com a seção, evento recado-ao-chat e documentacao com licoes/recado/linhas/nada; rodar de novo não duplica', async () => {
  const c = montarCenario()
  try {
    const relato = '## Arquivos\n- docs/.IA/ARMADILHAS.md: entrou 1\n\n## Lições para a Mikoshi\n- a QA não lê o log do seeder\n- prova por tela precisa do preview de pé\n\n## Recado ao chat\n- pendência de base da verdade: contrato do 409 deveria entrar em docs/integracoes/x.md (fonte: src/a.ts)\n\nNão documentei: nada'
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- o seeder exige APP_KEY\n' }, { relato })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const fila = readFileSync(join(c.home, 'regua', 'licoes', 'geral.md'), 'utf8').trim().split('\n')
    assert(fila.length === 2 && /^- \d{4}-\d{2}-\d{2} · busca-de-peca · Repo: a QA não lê o log do seeder$/.test(fila[0]) && fila[1].endsWith('Repo: prova por tela precisa do preview de pé'), `linhas das lições:\n${fila.join('\n')}`)
    const recado = readFileSync(join(c.pasta, 'observacoes', 'recado-ao-chat.md'), 'utf8')
    assert(recado.includes('### Repo') && recado.includes('<!-- recado: Repo -->') && recado.includes('- pendência de base da verdade: contrato do 409'), `recado-ao-chat.md:\n${recado}`)
    const ev = c.eventos.find((e) => e.event === 'recado-ao-chat')
    assert(ev && ev.slug === c.slug && ev.repositorio === 'Repo' && ev.itens.length === 1, `evento recado-ao-chat: ${JSON.stringify(c.eventos)}`)
    const doc = c.eventos.find((e) => e.event === 'documentacao')
    assert(doc && doc.licoes === 2 && doc.recado === 1 && doc.nada === false && doc.linhas['docs/.IA/ARMADILHAS.md'].depois === 3 && doc.arquivos.join() === 'docs/.IA/ARMADILHAS.md' && doc.naoDocumentei === 'nada', `documentacao com os campos novos: ${JSON.stringify(doc)}`)
    // De novo: a sessão não muda nada (pulou), as lições e o recado não duplicam.
    await d.aoConcluir({ slug: c.slug })
    assert(readFileSync(join(c.home, 'regua', 'licoes', 'geral.md'), 'utf8').trim().split('\n').length === 2, 'a lição não duplica no mesmo dia')
    assert((readFileSync(join(c.pasta, 'observacoes', 'recado-ao-chat.md'), 'utf8').match(/<!-- recado: Repo -->/g) ?? []).length === 1 && c.eventos.filter((e) => e.event === 'recado-ao-chat').length === 1, 'o recado não duplica')
  } finally {
    c.limpar()
  }
})

await verificar('(14) 15/11: sessão que não muda arquivo mas traz lição → lição gravada e o evento é documentador-pulou, como hoje (com nada: true)', async () => {
  const c = montarCenario()
  try {
    const { rodarSessao } = sessaoQueEscreve({}, { relato: '## Arquivos\nnada\n\n## Lições para a Mikoshi\n- o gancho de dúvida força pergunta mesmo com plano claro\n\n## Recado ao chat\nnada\n\nNão documentei: nada a registrar' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(readFileSync(join(c.home, 'regua', 'licoes', 'geral.md'), 'utf8').includes('Repo: o gancho de dúvida força pergunta'), 'a lição foi gravada')
    const pulou = c.eventos.find((e) => e.event === 'documentador-pulou' && e.repositorio === 'Repo')
    assert(pulou && pulou.motivo.includes('não mudou') && pulou.nada === true && pulou.licoes === 1 && pulou.recado === 0, `o evento continua pulou: ${JSON.stringify(c.eventos)}`)
    assert(!existsSync(join(c.pasta, 'observacoes', 'recado-ao-chat.md')) && !c.eventos.some((e) => e.event === 'recado-ao-chat'), 'recado "nada" não grava arquivo nem evento')
  } finally {
    c.limpar()
  }
})

await verificar('(14b) 15/11: erro ao gravar a lição não derruba a documentação (vai no evento)', async () => {
  const c = montarCenario()
  try {
    // `regua` é um arquivo: criar a pasta regua/licoes falha.
    writeFileSync(join(c.home, 'regua'), 'estou no caminho', 'utf8')
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# A\n\n- x\n' }, { relato: '## Lições para a Mikoshi\n- uma lição\n\nNão documentei: nada' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const doc = c.eventos.find((e) => e.event === 'documacao' || e.event === 'documentacao')
    assert(doc && doc.commit && doc.erroDeRegistro && doc.erroDeRegistro.includes('lições') && !c.eventos.some((e) => e.event === 'documentador-erro'), `commit segue e o erro vai no evento: ${JSON.stringify(c.eventos)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(7) criarOuvinteDoDocumentador: dispara só no ferramenta-resultado de concluir_atividade com ok, com o slug do evento atividade', async () => {
  const { criarOuvinteDoDocumentador } = await import(`${url('ponte/ponte-arquiteta.mjs')}?documentador=1`)
  const chamadas = []
  const ouvinte = criarOuvinteDoDocumentador({ aoConcluir: (dados) => chamadas.push(dados) }, '/home/teste')
  ouvinte({ event: 'atividade', resumo: { slug: 'minha-atividade' } })
  ouvinte({ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__concluir_atividade', input: {} })
  assert(chamadas.length === 0, 'o início não dispara (o merge ainda não aconteceu)')
  ouvinte({ event: 'ferramenta-resultado', nome: 'mcp__arquiteta__concluir_atividade', ok: false, resumo: 'recusado: fila de achados' })
  assert(chamadas.length === 0, 'a conclusão recusada não dispara')
  ouvinte({ event: 'ferramenta-resultado', nome: 'mcp__arquiteta__cancelar_atividade', ok: true })
  ouvinte({ event: 'ferramenta-resultado', nome: 'mcp__arquiteta__marcar_fase', ok: true })
  assert(chamadas.length === 0, 'outra ferramenta não dispara')
  ouvinte({ event: 'ferramenta-resultado', nome: 'mcp__arquiteta__concluir_atividade', ok: true })
  assert(chamadas.length === 1 && chamadas[0].slug === 'minha-atividade' && chamadas[0].home === '/home/teste', `dispara com home e slug: ${JSON.stringify(chamadas)}`)
})

/** Tira a `.IA` do git (exclude), como o projeto antigo do Laboratório: o README continua no disco, o git não o enxerga. */
function tirarIADoGit(c) {
  g(c.repo, ['rm', '-q', '-r', '--cached', 'docs/.IA'])
  g(c.repo, ['commit', '-q', '-m', 'tira a .IA do git'])
  writeFileSync(join(c.repo, '.git', 'info', 'exclude'), 'docs/.IA/\n', 'utf8')
}

await verificar('(15) 15/11: nome de arquivo com acento — o git não escapa mais (core.quotepath=off): commit com o nome certo, e a conferência VÊ o arquivo (ponteiro quebrado é recusado)', async () => {
  assert(caminhosDoPorcelain('?? "docs/.IA/armadilhas-integra\\303\\247\\303\\243o.md"\n?? "docs/.IA/a \\"q\\".md"\n').join('|') === 'docs/.IA/armadilhas-integração.md|docs/.IA/a "q".md', 'o porcelain com escapes octais e aspas vira o nome real')
  assert(caminhosDoPorcelain('?? docs/.IA/armadilhas-integração.md').join() === 'docs/.IA/armadilhas-integração.md', 'o nome acentuado sem aspas passa intacto')
  const nome = 'docs/.IA/armadilhas-integração.md'
  const bom = montarCenario()
  try {
    const { rodarSessao } = sessaoQueEscreve({ [nome]: '# Integração\n\n- ok\n' })
    const d = iniciarDocumentador({ home: bom.home, emitir: bom.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: bom.slug })
    const ev = bom.eventos.find((e) => e.event === 'documentacao')
    assert(ev && ev.arquivos.join() === nome && /^[0-9a-f]{7,}$/.test(ev.commit), `o commit leva o arquivo acentuado: ${JSON.stringify(bom.eventos)}`)
    assert(g(bom.repo, ['-c', 'core.quotepath=off', 'show', '--stat', '--pretty=', 'HEAD']).includes('integração'), 'o arquivo está no commit')
  } finally {
    bom.limpar()
  }
  const ruim = montarCenario()
  try {
    const { rodarSessao } = sessaoQueEscreve({ [nome]: '# Integração\n\nVeja `src/nao-existe.ts`.\n' })
    const d = iniciarDocumentador({ home: ruim.home, emitir: ruim.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: ruim.slug })
    const erro = ruim.eventos.find((e) => e.event === 'documentador-erro')
    assert(erro && erro.problemas?.length === 1 && erro.problemas[0].includes('integração') && g(ruim.repo, ['rev-list', '--count', 'HEAD']) === '1' && g(ruim.repo, ['status', '--porcelain']) === '', `a conferência não pulou o arquivo acentuado: ${JSON.stringify(ruim.eventos)}`)
  } finally {
    ruim.limpar()
  }
})

await verificar('(16) 15/11: lerDoHead — sem trim (linhas em branco no fim contam), null só quando o arquivo não existe no HEAD, falha do git lança', async () => {
  const c = montarCenario()
  try {
    writeFileSync(join(c.repo, 'CLAUDE.md'), '# Repo\n\nfim\n\n\n', 'utf8')
    g(c.repo, ['add', '.'])
    g(c.repo, ['commit', '-q', '-m', 'com brancas'])
    assert(lerDoHead(c.repo, 'CLAUDE.md').replace(/\r\n/g, '\n') === '# Repo\n\nfim\n\n\n', 'o texto vem inteiro, com as linhas em branco do fim')
    assert(lerDoHead(c.repo, 'docs/.IA/nao-existe.md') === null, 'caminho que não está no HEAD: null')
    let erro = null
    try {
      lerDoHead(join(c.raiz, 'nao-e-repositorio'), 'CLAUDE.md')
    } catch (e) {
      erro = e
    }
    assert(erro instanceof ErroDeLeituraDoGit, `falha do git NÃO vira null: ${erro}`)
  } finally {
    c.limpar()
  }
})

await verificar('(17) 15/11: o git falha ao ler o "antes" (blob ilegível): a passada vira documentador-erro, sem commit e sem tratar o arquivo como novo', async () => {
  const c = montarCenario()
  try {
    const sha = g(c.repo, ['rev-parse', 'HEAD:docs/.IA/README.md'])
    rmSync(join(c.repo, '.git', 'objects', sha.slice(0, 2), sha.slice(2)), { force: true })
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/README.md': '# .IA\n\nmudou\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const erro = c.eventos.find((e) => e.event === 'documentador-erro' && e.repositorio === 'Repo')
    assert(erro && erro.mensagem.includes('não consegui ler docs/.IA/README.md no HEAD'), `documentador-erro com o motivo: ${JSON.stringify(c.eventos)}`)
    assert(chamadas.length === 1 && !c.eventos.some((e) => e.event === 'documentacao') && g(c.repo, ['rev-list', '--count', 'HEAD']) === '1', 'sem segunda sessão, sem evento documentacao e sem commit')
  } finally {
    c.limpar()
  }
})

await verificar('(18) 15/11: modo jean com problema de teto ou caminho fora: o patch é GUARDADO (cabeçalho "RECUSADO" com os problemas), o clone fica intocado e a worktree some', async () => {
  const c = montarCenario()
  try {
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': nLinhas(300) })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'jean' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 2 && chamadas[0].cwd !== c.repo, 'duas sessões, na worktree')
    const erro = c.eventos.find((e) => e.event === 'documentador-erro')
    assert(erro && erro.problemas?.length === 1 && !c.eventos.some((e) => e.event === 'documentador-pendente' || e.event === 'documentacao'), `erro, sem pendente: ${JSON.stringify(c.eventos)}`)
    const pend = readFileSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md'), 'utf8')
    assert(pend.includes('RECUSADO') && pend.includes('passou do teto') && pend.includes('linha 300') && pend.includes('```diff'), `o patch recusado ficou guardado:\n${pend.slice(0, 500)}`)
    assert(g(c.repo, ['status', '--porcelain']) === '' && !existsSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md')) && g(c.repo, ['rev-list', '--count', 'HEAD']) === '1', 'o clone real segue intocado')
    assert(!existsSync(chamadas[0].cwd) && g(c.repo, ['worktree', 'list']).split('\n').length === 1, 'a worktree temporária foi descartada')
  } finally {
    c.limpar()
  }
  const f = montarCenario()
  try {
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# A\n\n- x\n', 'src/x.ts': 'export const x = 2\n' })
    const d = iniciarDocumentador({ home: f.home, emitir: f.emitir, rodarSessao, deploy: 'jean' })
    await d.aoConcluir({ slug: f.slug })
    const pend = readFileSync(join(f.pasta, 'observacoes', 'documentacao-pendente.md'), 'utf8')
    assert(f.eventos.some((e) => e.event === 'documentador-erro' && e.fora?.join() === 'src/x.ts') && pend.includes('RECUSADO') && pend.includes('src/x.ts') && g(f.repo, ['status', '--porcelain']) === '', `fora do permitido no jean também guarda o patch:\n${pend.slice(0, 400)}`)
  } finally {
    f.limpar()
  }
})

await verificar('(19) 15/11: .IA fora do git recusada pela conferência (autonomo): o conteúdo recusado é guardado arquivo por arquivo e os arquivos voltam ao que eram', async () => {
  const c = montarCenario()
  try {
    tirarIADoGit(c)
    const antes = readFileSync(join(c.repo, 'docs', '.IA', 'README.md'), 'utf8')
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': nLinhas(300), 'docs/.IA/README.md': '# .IA\n\nreescrito pela sessão\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 2 && c.eventos.some((e) => e.event === 'documentador-erro' && e.problemas?.length === 1), `recusada depois da segunda sessão: ${JSON.stringify(c.eventos)}`)
    const pend = readFileSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md'), 'utf8')
    assert(pend.includes('RECUSADO') && pend.includes('passou do teto') && pend.includes('docs/.IA/ARMADILHAS.md') && pend.includes('linha 300') && pend.includes('docs/.IA/README.md') && pend.includes('reescrito pela sessão'), `o conteúdo recusado ficou guardado:\n${pend.slice(0, 600)}`)
    assert(!existsSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md')) && readFileSync(join(c.repo, 'docs', '.IA', 'README.md'), 'utf8') === antes, 'os arquivos da .IA foram restaurados pela foto de antes')
  } finally {
    c.limpar()
  }
})

await verificar('(20) 15/11: a segunda sessão (a da correção) estoura o teto → vira documentador-erro com o motivo, sem commit e com o clone limpo', async () => {
  const c = montarCenario()
  try {
    const chamadas = []
    const rodarSessao = async (args) => {
      chamadas.push(args)
      if (chamadas.length === 1) {
        writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), nLinhas(300), 'utf8')
        return { resultado: 'ok', custoUsd: 0.01 }
      }
      await new Promise((resolve) => args.abortController.signal.addEventListener('abort', resolve, { once: true }))
      return { resultado: 'tarde demais', custoUsd: 1 }
    }
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo', tetoPorRepositorioMs: 400 })
    await d.aoConcluir({ slug: c.slug })
    const erro = c.eventos.find((e) => e.event === 'documentador-erro')
    assert(chamadas.length === 2 && chamadas[1].abortController.signal.aborted, 'a segunda sessão foi abortada pelo teto')
    assert(erro && erro.mensagem.includes('segunda sessão') && erro.mensagem.includes('estourou o teto') && !c.eventos.some((e) => e.event === 'documentacao'), `erro cita a segunda sessão: ${JSON.stringify(c.eventos)}`)
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '1' && g(c.repo, ['status', '--porcelain']) === '' && !existsSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md')), 'sem commit e clone limpo')
  } finally {
    c.limpar()
  }
})

for (const modo of ['autonomo', 'jean']) {
  await verificar(`(21) 15/11: ponteiro para arquivo local (fora do git) e para repositório irmão passa no modo ${modo}, como no outro`, async () => {
    const c = montarCenario()
    try {
      mkdirSync(join(c.repo, 'docs', '.IA', 'environment'), { recursive: true })
      writeFileSync(join(c.repo, 'docs', '.IA', 'environment', 'ambientes.md'), '# local\n', 'utf8')
      writeFileSync(join(c.repo, '.git', 'info', 'exclude'), 'docs/.IA/environment/\n', 'utf8')
      mkdirSync(join(c.raiz, 'Repo2', 'src'), { recursive: true })
      writeFileSync(join(c.raiz, 'Repo2', 'src', 'b.ts'), 'export const b = 1\n', 'utf8')
      const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# A\n\nVeja `docs/.IA/environment/ambientes.md` e `Repo2/src/b.ts`.\n' })
      const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: modo })
      await d.aoConcluir({ slug: c.slug })
      assert(chamadas.length === 1 && !c.eventos.some((e) => e.event === 'documentador-erro'), `nenhum problema de ponteiro: ${JSON.stringify(c.eventos)}`)
      assert(c.eventos.some((e) => e.event === (modo === 'jean' ? 'documentador-pendente' : 'documentacao')), `o resultado normal do modo: ${JSON.stringify(c.eventos)}`)
    } finally {
      c.limpar()
    }
  })
}

for (const modo of ['autonomo', 'jean']) {
  await verificar(`(22) 15/11: item novo cita \`docs/produto/y.md\`, que só existe (rastreado) no repositório irmão, sem o nome dele: a conferência passa e o resultado normal acontece no modo ${modo}`, async () => {
    const c = montarCenario()
    try {
      const irmao = join(c.raiz, 'Irmao')
      mkdirSync(join(irmao, 'docs', 'produto'), { recursive: true })
      g(irmao, ['init', '-q', '-b', 'main'])
      writeFileSync(join(irmao, 'docs', 'produto', 'y.md'), '# y\n', 'utf8')
      g(irmao, ['add', '.'])
      g(irmao, ['commit', '-q', '-m', 'base'])
      const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# A\n\nVeja `docs/produto/y.md`.\n' })
      const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: modo })
      await d.aoConcluir({ slug: c.slug })
      assert(chamadas.length === 1 && !c.eventos.some((e) => e.event === 'documentador-erro'), `a conferência não recusa: ${JSON.stringify(c.eventos)}`)
      assert(c.eventos.some((e) => e.event === (modo === 'jean' ? 'documentador-pendente' : 'documentacao')), `o resultado normal do modo: ${JSON.stringify(c.eventos)}`)
      if (modo === 'autonomo') assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '2', 'o commit aconteceu')
    } finally {
      c.limpar()
    }
  })
}

// ---- 15/11: o recado e as sobras da atividade chegam ao chat do projeto pela fila dele ------------------------------------------
/** Prepara a atividade do cenário com `atividade.json`, `recado-ao-chat.md` e/ou `pendencias.json`, e a pasta de conversas do projeto `lab`. */
function prepararRecado(c, { recado = true, pendencias = true, conversa = true, teste = false, comando = 'ok' } = {}) {
  writeFileSync(join(c.pasta, 'atividade.json'), JSON.stringify({ slug: c.slug, titulo: 'Busca de peça', projeto: 'lab', ...(teste ? { teste: true } : {}) }), 'utf8')
  if (recado) writeFileSync(join(c.pasta, 'observacoes', 'recado-ao-chat.md'), '\n### Repo\n\n<!-- recado: Repo -->\n\n- teste05 só abre com a VPN ligada\n- o cliente 123 serve de massa\n', 'utf8')
  if (pendencias) writeFileSync(join(c.pasta, 'pendencias.json'), JSON.stringify({ pendencias: [{ id: 'p-1', titulo: 'Doc do CEP', motivo: 'x'.repeat(300), achados: [], nivel: 'medio', subAtividade: null }] }), 'utf8')
  const conversas = join(c.raiz, 'conversas')
  if (conversa) mkdirSync(join(conversas, 'lab'), { recursive: true })
  const subidas = []
  const subirChat = (apelido) => {
    subidas.push(apelido)
    if (comando === 'falha') throw new Error('Failed to connect to bus')
    return true
  }
  const fila = () => (existsSync(join(conversas, 'lab', 'entrada.jsonl')) ? readFileSync(join(conversas, 'lab', 'entrada.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  const abrir = () => iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: sessaoQueEscreve({}).rodarSessao, deploy: 'jean', pastaDasConversas: conversas, subirChat, agora: () => new Date('2026-11-15T12:00:00Z') })
  return { conversas, subidas, fila, abrir }
}

await verificar('(23) 15/11: com recado e sobras, UMA linha vai à fila do chat do projeto, com origem, título, os dois blocos e a instrução; a unidade sobe', async () => {
  const c = montarCenario()
  try {
    const p = prepararRecado(c)
    await p.abrir().aoConcluir({ slug: c.slug })
    const fila = p.fila()
    assert(fila.length === 1 && fila[0].origem === 'acompanhamento' && fila[0].em === '2026-11-15T12:00:00.000Z', `uma linha com a origem: ${JSON.stringify(fila)}`)
    const t = fila[0].texto
    assert(t.startsWith('Aviso do acompanhamento: a atividade "Busca de peça" concluiu. Esta mensagem vem da Mikoshi, não do Jean.'), `primeira linha: ${t}`)
    assert(t.includes('Recado da atividade') && t.includes('teste05 só abre com a VPN ligada') && t.includes('Sobras da atividade') && t.includes('- Doc do CEP — xxx'), `os blocos: ${t}`)
    assert(!t.includes('x'.repeat(201)) && t.includes('pendencia.md') && t.includes('UMA linha') && t.includes(c.pasta), `motivo cortado, instrução e pasta: ${t}`)
    const marca = JSON.parse(readFileSync(join(c.pasta, 'observacoes', 'recado-entregue.json'), 'utf8'))
    assert(marca.tamanho === t.length && marca.em, `marca de entrega: ${JSON.stringify(marca)}`)
    const ev = c.eventos.find((e) => e.event === 'recado-ao-projeto')
    assert(ev && ev.apelido === 'lab' && ev.recado === 2 && ev.pendencias === 1 && ev.enfileirado === true && ev.subiu === true && p.subidas[0] === 'lab', `evento: ${JSON.stringify(ev)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(24) 15/11: a segunda chamada de aoConcluir para a mesma atividade não entrega de novo', async () => {
  const c = montarCenario()
  try {
    const p = prepararRecado(c)
    const d = p.abrir()
    await d.aoConcluir({ slug: c.slug })
    await d.aoConcluir({ slug: c.slug })
    assert(p.fila().length === 1 && p.subidas.length === 1, `uma só linha: ${p.fila().length}`)
    assert(c.eventos.some((e) => e.event === 'recado-ao-projeto' && e.motivo === 'já entregue'), 'a segunda diz que já entregou')
  } finally {
    c.limpar()
  }
})

await verificar('(25) 15/11: sem recado e sem sobras, nada na fila', async () => {
  const c = montarCenario()
  try {
    const p = prepararRecado(c, { recado: false, pendencias: false })
    await p.abrir().aoConcluir({ slug: c.slug })
    assert(p.fila().length === 0 && !existsSync(join(c.pasta, 'observacoes', 'recado-entregue.json')) && !c.eventos.some((e) => e.event === 'recado-ao-projeto'), 'nada entregue')
  } finally {
    c.limpar()
  }
})

await verificar('(26) 15/11: só sobras, com a passada pulada e sem sessão, também entrega (pendencias.json como lista na raiz)', async () => {
  const c = montarCenario()
  try {
    const p = prepararRecado(c, { recado: false, pendencias: false })
    writeFileSync(join(c.pasta, 'pendencias.json'), JSON.stringify([{ titulo: 'Falta teste do 404', motivo: 'sem massa' }]), 'utf8')
    rmSync(join(c.pasta, 'observacoes', 'para-documentar.md'))
    const { rodarSessao, chamadas } = sessaoQueEscreve({})
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'jean', pastaDasConversas: p.conversas, subirChat: () => true })
    await d.aoConcluir({ slug: c.slug })
    const fila = p.fila()
    assert(chamadas.length === 0 && c.eventos.some((e) => e.event === 'documentador-pulou'), 'a passada foi pulada')
    assert(fila.length === 1 && fila[0].texto.includes('- Falta teste do 404 — sem massa') && !fila[0].texto.includes('Recado da atividade'), `entregou só as sobras: ${JSON.stringify(fila)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(27) 15/11: projeto que nunca teve chat não ganha um: a pasta não é criada e o evento diz por quê', async () => {
  const c = montarCenario()
  try {
    const p = prepararRecado(c, { conversa: false })
    await p.abrir().aoConcluir({ slug: c.slug })
    const ev = c.eventos.find((e) => e.event === 'recado-ao-projeto')
    assert(!existsSync(join(p.conversas, 'lab')) && ev && ev.enfileirado === false && ev.motivo.includes('nunca teve chat') && p.subidas.length === 0, `evento: ${JSON.stringify(ev)}`)
    assert(!existsSync(join(c.pasta, 'observacoes', 'recado-entregue.json')), 'sem marca: se o chat nascer, a próxima volta entrega')
    assert(!existsSync(join(c.pasta, 'observacoes', 'pendencias-registradas.json')) && !existsSync(join(c.home, 'tasks')), 'fora do contrato das tasks nada vira pendência')
  } finally {
    c.limpar()
  }
})

await verificar('(27b) 07/12: sem chat e no contrato das tasks, as sobras viram pendência uma vez só; se o chat nascer, recebe o recado sem as sobras', async () => {
  const c = montarCenario()
  try {
    const p = prepararRecado(c, { conversa: false })
    const T = await import(url('ponte/tasks.mjs'))
    const { pastaDaMemoria } = await import(url('ponte/memoria-do-projeto.mjs'))
    mkdirSync(join(c.home, 'mikoshi-web'), { recursive: true })
    writeFileSync(join(c.home, 'mikoshi-web', 'projetos.json'), JSON.stringify([{ apelido: 'lab', pasta: '/proj/lab', nome: 'Lab' }]), 'utf8')
    mkdirSync(pastaDaMemoria(c.home, '/proj/lab'), { recursive: true })
    // O `reindexar` escreve os índices da plataforma na memória: é isso que põe o projeto no contrato das tasks.
    assert(T.reindexar({ home: c.home, apelido: 'lab' }).ok && T.tasksAtivas({ home: c.home, apelido: 'lab' }), 'o projeto entra no contrato das tasks')
    const d = p.abrir()
    await d.aoConcluir({ slug: c.slug })
    const ev = c.eventos.find((e) => e.event === 'recado-ao-projeto')
    assert(ev && ev.enfileirado === false && JSON.stringify(ev.pendenciasRegistradas) === '["P1"]' && ev.motivo.includes('nunca teve chat') && ev.motivo.includes('P1') && ev.motivo.includes('ver_atividade'), `evento: ${JSON.stringify(ev)}`)
    const tasks = () => T.listarTasks({ home: c.home, apelido: 'lab' }).tasks
    const t = tasks()
    assert(t.length === 1 && t[0].id === 'P1' && t[0].status === 'pendencia' && t[0].titulo === 'Doc do CEP' && t[0].origem.tipo === 'atividade' && t[0].origem.ref === c.slug && t[0].pedido.includes('nível: medio'), `a pendência: ${JSON.stringify(t)}`)
    assert(existsSync(join(c.pasta, 'observacoes', 'pendencias-registradas.json')) && !existsSync(join(c.pasta, 'observacoes', 'recado-entregue.json')) && !existsSync(join(p.conversas, 'lab')), 'marca das sobras sim; marca do recado e chat não')
    await d.aoConcluir({ slug: c.slug })
    assert(tasks().length === 1, 'a segunda volta não cria a pendência de novo')
    mkdirSync(join(p.conversas, 'lab'), { recursive: true })
    await d.aoConcluir({ slug: c.slug })
    const fila = p.fila()
    assert(fila.length === 1 && fila[0].texto.includes('Recado da atividade') && !fila[0].texto.includes('Sobras da atividade') && tasks().length === 1, `o chat que nasceu depois recebe só o recado: ${JSON.stringify(fila)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(28) 15/11: rodada de teste não mexe na memória do projeto', async () => {
  const c = montarCenario()
  try {
    const p = prepararRecado(c, { teste: true })
    await p.abrir().aoConcluir({ slug: c.slug })
    const ev = c.eventos.find((e) => e.event === 'recado-ao-projeto')
    assert(p.fila().length === 0 && ev && ev.enfileirado === false && ev.motivo === 'rodada de teste' && ev.recado === 2, `evento: ${JSON.stringify(ev)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(29) 15/11: texto acima do teto é cortado pelo fim, com a contagem do que ficou de fora', () => {
  const recado = [{ repositorio: 'Repo', itens: Array.from({ length: 40 }, (_, i) => `item ${i} ${'y'.repeat(200)}`) }]
  const t = textoDoRecadoAoProjeto({ slug: 's', titulo: 'T', recado, pendencias: [{ titulo: 'Sobra final', motivo: 'm' }], pastaDaAtividade: '/p' })
  const m = /\((\d+) item\(ns\) ficaram de fora/.exec(t)
  assert(t.length <= 6000 && m && Number(m[1]) > 0 && t.includes('item 0 ') && !t.includes('Sobra final') && t.includes('UMA linha'), `cortou: ${t.length} / ${m?.[0]}`)
  const curto = textoDoRecadoAoProjeto({ slug: 's', titulo: 'T', recado: [], pendencias: [{ titulo: 'A', motivo: 'b' }] })
  assert(!curto.includes('ficaram de fora') && !curto.includes('Recado da atividade'), 'o curto não é cortado')
})

await verificar('(30) 15/11: o comando de subir o chat falhando não é erro: a linha fica na fila e o evento diz subiu: false', async () => {
  const c = montarCenario()
  try {
    const p = prepararRecado(c, { comando: 'falha' })
    await p.abrir().aoConcluir({ slug: c.slug })
    const ev = c.eventos.find((e) => e.event === 'recado-ao-projeto')
    assert(p.fila().length === 1 && ev && ev.enfileirado === true && ev.subiu === false && ev.motivo.includes('Failed to connect'), `evento: ${JSON.stringify(ev)}`)
    assert(!c.eventos.some((e) => e.event === 'documentador-erro'), 'nenhum erro')
  } finally {
    c.limpar()
  }
})

// ---- 15/11: o MODO ENSAIO — a passada sobre cópias mergeadas de uma atividade de teste (sem push, sem tocar nas filas de verdade) ------
/**
 * As cópias de um ensaio: `<c.raiz>/ens/<nome>` (ou `<c.raiz>/ens/<subpasta>/<nome>`), cada uma um repositório na base `develop` com o
 * seu `origin` bare — para provar que NADA chega lá. O clone `Repo` do cenário (o do projeto de verdade) fica à parte, para provar que
 * o ensaio não o toca.
 */
function montarEnsaio(c, { nomes = ['RepoA', 'RepoB'], subpasta = '' } = {}) {
  const raiz = join(c.raiz, 'ens')
  const dasCopias = subpasta ? join(raiz, subpasta) : raiz
  const pastas = {}
  const remotos = {}
  const cabecasDoRemoto = {}
  for (const nome of nomes) {
    const pasta = join(dasCopias, nome)
    mkdirSync(join(pasta, 'docs', '.IA'), { recursive: true })
    g(pasta, ['init', '-q', '-b', 'develop'])
    g(pasta, ['config', 'user.name', 'teste'])
    g(pasta, ['config', 'user.email', 'teste@mikoshi.local'])
    writeFileSync(join(pasta, 'docs', '.IA', 'README.md'), '# .IA\n\n- ARMADILHAS.md — o que já quebrou\n', 'utf8')
    // 20/11: a base da cópia cita os arquivos que as fases dos testes tocam (sinal `base-cita-arquivo-tocado` da triagem sem modelo).
    writeFileSync(join(pasta, 'CLAUDE.md'), '# Copia\n\nRegras. Cuidado com `src/a.ts`, `src/rota.ts`, `src/prefixado.ts` e `src/tela.vue`.\n', 'utf8')
    mkdirSync(join(pasta, 'src'))
    writeFileSync(join(pasta, 'src', 'a.ts'), 'export const a = 1\n', 'utf8')
    g(pasta, ['add', '.'])
    g(pasta, ['commit', '-q', '-m', 'base'])
    const remoto = join(c.raiz, `origin-${nome}.git`)
    mkdirSync(remoto)
    g(remoto, ['init', '-q', '--bare'])
    g(pasta, ['remote', 'add', 'origin', remoto])
    g(pasta, ['push', '-q', '-u', 'origin', 'develop'])
    pastas[nome] = pasta
    remotos[nome] = remoto
    cabecasDoRemoto[nome] = g(remoto, ['rev-parse', 'develop'])
  }
  const ensaio = { raiz, repositorios: nomes.map((nome) => ({ nome, pasta: pastas[nome], base: 'develop' })), tetoMs: 600000 }
  return { raiz, pastas, remotos, cabecasDoRemoto, ensaio }
}

/** Dublê de sessão que escreve, por repositório (`args.repositorio`), os arquivos de `porRepo[nome]` na cwd que recebe. */
function sessaoPorRepositorio(porRepo, { custoUsd = 0.05, relato = 'Atualizei ARMADILHAS.md.\n\nNão documentei: nada' } = {}) {
  const chamadas = []
  const rodarSessao = async (args) => {
    chamadas.push(args)
    for (const [rel, conteudo] of Object.entries(porRepo[args.repositorio] ?? {})) {
      const alvo = join(args.cwd, rel)
      mkdirSync(join(alvo, '..'), { recursive: true })
      writeFileSync(alvo, conteudo, 'utf8')
    }
    return { resultado: relato, custoUsd }
  }
  return { rodarSessao, chamadas }
}

const soEnsaio = (eventos) => eventos.length > 0 && eventos.every((e) => e.ensaio === true)

for (const modo of ['autonomo', 'jean']) {
  await verificar(`(31) 15/11 ensaio, deploy ${modo}: sessão em cada cópia, commit LOCAL na que escreveu, NENHUM push, promessa com os estados e todo evento com ensaio: true`, async () => {
    const c = montarCenario()
    try {
      const e = montarEnsaio(c)
      const { rodarSessao, chamadas } = sessaoPorRepositorio({ RepoA: { 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- o seeder exige APP_KEY\n' } })
      const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: modo })
      const fim = d.aoConcluir({ slug: c.slug, ensaio: e.ensaio })
      assert(fim && typeof fim.then === 'function', 'aoConcluir devolve uma promessa')
      const r = await fim
      assert(chamadas.map((x) => x.cwd).join() === [e.pastas.RepoA, e.pastas.RepoB].join(), `uma sessão em cada cópia, e não no clone do projeto: ${chamadas.map((x) => x.cwd)}`)
      assert(!chamadas.some((x) => x.cwd.includes('worktree') || x.cwd.includes('mikoshi-documentador-')), 'ensaio nunca usa worktree temporária')
      assert(r.ensaio === true && r.slug === c.slug && r.tetoEstourado === false && r.repositorios.length === 2, `resultado: ${JSON.stringify(r)}`)
      const [a, b] = r.repositorios
      assert(a.nome === 'RepoA' && a.estado === 'escrito' && a.commit === g(e.pastas.RepoA, ['rev-parse', '--short', 'HEAD']) && a.arquivos.join() === 'docs/.IA/ARMADILHAS.md' && a.custoUsd === 0.05, `RepoA: ${JSON.stringify(a)}`)
      assert(b.nome === 'RepoB' && b.estado === 'nada' && b.commit === null && b.arquivos.length === 0, `RepoB: ${JSON.stringify(b)}`)
      assert(g(e.pastas.RepoA, ['rev-list', '--count', 'HEAD']) === '2' && g(e.pastas.RepoA, ['status', '--porcelain']) === '', 'commit local na cópia que escreveu, cópia limpa')
      assert(g(e.remotos.RepoA, ['rev-parse', 'develop']) === e.cabecasDoRemoto.RepoA && g(e.remotos.RepoB, ['rev-parse', 'develop']) === e.cabecasDoRemoto.RepoB, 'NENHUM push: os origins não receberam nada')
      assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '1' && g(c.repo, ['status', '--porcelain']) === '', 'o clone do projeto de verdade não foi tocado')
      assert(!existsSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md')), 'ensaio não grava documentacao-pendente.md')
      const doc = c.eventos.find((x) => x.event === 'documentacao')
      assert(doc && doc.repositorio === 'RepoA' && doc.push === false && doc.commit === a.commit, `evento documentacao sem push: ${JSON.stringify(doc)}`)
      assert(c.eventos.some((x) => x.event === 'documentador-pulou' && x.repositorio === 'RepoB' && x.nada === true) && c.eventos.some((x) => x.event === 'recado-ao-projeto' || x.event === 'documentacao'), `eventos: ${JSON.stringify(c.eventos)}`)
      assert(soEnsaio(c.eventos), `todo evento leva ensaio: true: ${JSON.stringify(c.eventos.filter((x) => x.ensaio !== true))}`)
      const historico = readFileSync(join(c.pasta, 'historico.md'), 'utf8')
      assert(historico.includes('#### Documentação de fundo (ensaio) — RepoA (') && historico.includes('<!-- documentador-ensaio: RepoA -->') && !historico.includes('<!-- documentador: RepoA -->') && !historico.includes('publicado'), `a seção do historico.md diz ensaio:\n${historico}`)
    } finally {
      c.limpar()
    }
  })
}

await verificar('(32) 15/11 ensaio: as lições vão para observacoes/licoes-ensaio.md; a fila real em <home>/regua/licoes não é criada nem mexida', async () => {
  const c = montarCenario()
  try {
    const e = montarEnsaio(c, { nomes: ['RepoA'] })
    const relato = '## Arquivos\n- docs/.IA/ARMADILHAS.md: entrou 1\n\n## Lições para a Mikoshi\n- a QA não lê o log do seeder\n- prova por tela precisa do preview de pé\n\n## Recado ao chat\nnada\n\nNão documentei: nada'
    const { rodarSessao } = sessaoPorRepositorio({ RepoA: { 'docs/.IA/ARMADILHAS.md': '# A\n\n- x\n' } }, { relato })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug, ensaio: e.ensaio })
    const linhas = readFileSync(join(c.pasta, 'observacoes', 'licoes-ensaio.md'), 'utf8').trim().split('\n')
    assert(linhas.length === 2 && /^- \d{4}-\d{2}-\d{2} · busca-de-peca · RepoA: a QA não lê o log do seeder$/.test(linhas[0]) && linhas[1].endsWith('RepoA: prova por tela precisa do preview de pé'), `linhas:\n${linhas.join('\n')}`)
    assert(!existsSync(join(c.home, 'regua')), 'a fila real da régua não foi criada')
    // Com uma fila real já existente: segue idêntica.
    mkdirSync(join(c.home, 'regua', 'licoes'), { recursive: true })
    writeFileSync(join(c.home, 'regua', 'licoes', 'geral.md'), '- antiga\n', 'utf8')
    await d.aoConcluir({ slug: c.slug, ensaio: montarEnsaio(c, { nomes: ['RepoC'] }).ensaio })
    assert(readFileSync(join(c.home, 'regua', 'licoes', 'geral.md'), 'utf8') === '- antiga\n' && readdirSync(join(c.home, 'regua', 'licoes')).join() === 'geral.md', 'a fila real não foi mexida')
    assert(soEnsaio(c.eventos), 'todo evento leva ensaio: true')
  } finally {
    c.limpar()
  }
})

await verificar('(33) 15/11 ensaio: o recado vira observacoes/recado-ensaio.md (texto exato do chat), nada entra na fila do chat do projeto, evento recado-ao-projeto com motivo ensaio — até em rodada de teste', async () => {
  const c = montarCenario()
  try {
    const e = montarEnsaio(c, { nomes: ['RepoA'] })
    const p = prepararRecado(c, { recado: false, teste: true })
    const relato = '## Arquivos\n- docs/.IA/ARMADILHAS.md: entrou 1\n\n## Lições para a Mikoshi\nnada\n\n## Recado ao chat\n- teste05 só abre com a VPN ligada (fonte: ambientes.md)\n\nNão documentei: nada'
    const { rodarSessao, chamadas } = sessaoPorRepositorio({ RepoA: { 'docs/.IA/ARMADILHAS.md': '# A\n\n- x\n' } }, { relato })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo', pastaDasConversas: p.conversas, subirChat: (a) => p.subidas.push(a) })
    await d.aoConcluir({ slug: c.slug, ensaio: e.ensaio })
    assert(chamadas.length === 1, 'a rodada de teste NÃO é pulada em ensaio: a sessão rodou')
    const esperado = textoDoRecadoAoProjeto({ slug: c.slug, titulo: 'Busca de peça', recado: [{ repositorio: 'RepoA', itens: ['teste05 só abre com a VPN ligada (fonte: ambientes.md)'] }], pendencias: [{ titulo: 'Doc do CEP', motivo: 'x'.repeat(300) }], pastaDaAtividade: c.pasta })
    assert(readFileSync(join(c.pasta, 'observacoes', 'recado-ensaio.md'), 'utf8') === esperado, `recado-ensaio.md:\n${readFileSync(join(c.pasta, 'observacoes', 'recado-ensaio.md'), 'utf8')}`)
    assert(readFileSync(join(c.pasta, 'observacoes', 'recado-ao-chat.md'), 'utf8').includes('<!-- recado: RepoA -->'), 'o recado-ao-chat.md é gravado como hoje')
    assert(p.fila().length === 0 && p.subidas.length === 0 && !existsSync(join(c.pasta, 'observacoes', 'recado-entregue.json')), 'nada na fila do chat, nenhuma unidade subida, nenhuma marca de entrega')
    const ev = c.eventos.find((x) => x.event === 'recado-ao-projeto')
    assert(ev && ev.motivo === 'ensaio' && ev.enfileirado === false && ev.recado === 1 && ev.pendencias === 1 && ev.apelido === 'lab' && ev.ensaio === true, `evento: ${JSON.stringify(ev)}`)
    assert(c.eventos.some((x) => x.event === 'recado-ao-chat' && x.ensaio === true) && soEnsaio(c.eventos), 'todo evento leva ensaio: true')
  } finally {
    c.limpar()
  }
  // Sem recado e sem sobras: nenhum arquivo, mas o evento sai com as contagens em zero.
  const z = montarCenario()
  try {
    const e = montarEnsaio(z)
    const p = prepararRecado(z, { recado: false, pendencias: false })
    const d = iniciarDocumentador({ home: z.home, emitir: z.emitir, rodarSessao: sessaoPorRepositorio({}).rodarSessao, deploy: 'autonomo', pastaDasConversas: p.conversas, subirChat: () => true })
    await d.aoConcluir({ slug: z.slug, ensaio: e.ensaio })
    const ev = z.eventos.find((x) => x.event === 'recado-ao-projeto')
    assert(!existsSync(join(z.pasta, 'observacoes', 'recado-ensaio.md')) && ev && ev.recado === 0 && ev.pendencias === 0 && ev.motivo === 'ensaio' && ev.enfileirado === false && ev.ensaio === true, `evento zerado: ${JSON.stringify(ev)}`)
  } finally {
    z.limpar()
  }
})

await verificar('(34) 15/11 ensaio: cópia em outra branch ou suja vira "pulou" com o motivo, sem sessão, e a promessa resolve mesmo assim', async () => {
  const c = montarCenario()
  try {
    const e = montarEnsaio(c)
    g(e.pastas.RepoA, ['checkout', '-q', '-b', 'feat/outra'])
    writeFileSync(join(e.pastas.RepoB, 'src', 'a.ts'), 'export const a = 2\n', 'utf8')
    const { rodarSessao, chamadas } = sessaoPorRepositorio({ RepoA: { 'docs/.IA/ARMADILHAS.md': '# x\n' } })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    const r = await d.aoConcluir({ slug: c.slug, ensaio: e.ensaio })
    const [a, b] = r.repositorios
    assert(chamadas.length === 0, 'nenhuma sessão em cópia suja ou fora da base')
    assert(a.estado === 'pulou' && a.motivo.includes('feat/outra') && a.motivo.includes('develop'), `RepoA: ${JSON.stringify(a)}`)
    assert(b.estado === 'pulou' && b.motivo.includes('sujo'), `RepoB: ${JSON.stringify(b)}`)
    assert(r.tetoEstourado === false && soEnsaio(c.eventos) && c.eventos.filter((x) => x.event === 'documentador-pulou').length === 2, `eventos: ${JSON.stringify(c.eventos)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(35) 15/11 ensaio: a conferência recusa duas vezes → "erro", cópia limpa e sem commit, patch no arquivo do ensaio (não no documentacao-pendente.md), promessa resolve', async () => {
  const c = montarCenario()
  try {
    const e = montarEnsaio(c)
    const { rodarSessao, chamadas } = sessaoPorRepositorio({ RepoA: { 'docs/.IA/ARMADILHAS.md': nLinhas(300) } })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    const r = await d.aoConcluir({ slug: c.slug, ensaio: e.ensaio })
    assert(chamadas.filter((x) => x.repositorio === 'RepoA').length === 2, 'a segunda sessão (a da correção) rodou')
    const a = r.repositorios[0]
    assert(a.estado === 'erro' && a.motivo.includes('teto 250') && r.repositorios[1].estado === 'nada', `estados: ${JSON.stringify(r.repositorios)}`)
    assert(g(e.pastas.RepoA, ['rev-list', '--count', 'HEAD']) === '1' && g(e.pastas.RepoA, ['status', '--porcelain']) === '' && !existsSync(join(e.pastas.RepoA, 'docs', '.IA', 'ARMADILHAS.md')), 'cópia limpa e sem commit')
    const erro = c.eventos.find((x) => x.event === 'documentador-erro')
    assert(erro && erro.ensaio === true && erro.problemas?.length === 1 && soEnsaio(c.eventos), `documentador-erro com ensaio: ${JSON.stringify(c.eventos)}`)
    assert(readFileSync(join(c.pasta, 'observacoes', 'documentacao-recusada-ensaio.md'), 'utf8').includes('linha 300') && !existsSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md')), 'o patch recusado fica no arquivo do ensaio')
  } finally {
    c.limpar()
  }
})

await verificar('(36) 15/11 ensaio: teto TOTAL estourado com uma sessão que nunca termina → aborta, "teto" no primeiro e "nao-rodou" no segundo, tetoEstourado, a promessa resolve logo depois do teto', async () => {
  const c = montarCenario()
  try {
    const e = montarEnsaio(c)
    e.ensaio.tetoMs = 400
    const chamadas = []
    const rodarSessao = (args) => {
      chamadas.push(args)
      writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), '# meio escrito\n', 'utf8')
      return new Promise(() => {}) // nunca termina, nem com o abort
    }
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    const t0 = Date.now()
    const r = await d.aoConcluir({ slug: c.slug, ensaio: e.ensaio })
    const gasto = Date.now() - t0
    assert(gasto >= 350 && gasto < 400 + 1500, `resolveu dentro do teto mais uma folga curta: ${gasto} ms`)
    assert(chamadas.length === 1 && chamadas[0].abortController.signal.aborted === true, 'só a primeira sessão rodou, e foi abortada')
    assert(r.tetoEstourado === true && r.repositorios[0].estado === 'teto' && r.repositorios[1].estado === 'nao-rodou', `estados: ${JSON.stringify(r.repositorios)}`)
    const erro = c.eventos.find((x) => x.event === 'documentador-erro')
    assert(erro && erro.teto === true && erro.ensaio === true && erro.repositorio === 'RepoA' && soEnsaio(c.eventos), `documentador-erro do teto: ${JSON.stringify(c.eventos)}`)
    assert(g(e.pastas.RepoA, ['status', '--porcelain']) === '' && g(e.pastas.RepoA, ['rev-list', '--count', 'HEAD']) === '1', 'o que a sessão escreveu foi desfeito, sem commit')
    await d.fechar() // a fila esvaziou: fechar() devolve na hora
  } finally {
    c.limpar()
  }
})

await verificar('(37) 15/11 ensaio: ponteiro que só existe no repositório irmão DENTRO de ensaio.raiz passa; o de uma pasta fora da raiz (a pasta-mãe da cópia) NÃO é consultado', async () => {
  const montar = () => {
    const c = montarCenario()
    // As cópias moram em `ens/copias/<nome>`; o irmão da raiz em `ens/Irmao`; a pasta-mãe da cópia (`ens/copias`) tem um `Decoy`.
    const e = montarEnsaio(c, { nomes: ['RepoA'], subpasta: 'copias' })
    const irmao = join(e.raiz, 'Irmao')
    mkdirSync(join(irmao, 'docs', 'produto'), { recursive: true })
    g(irmao, ['init', '-q', '-b', 'main'])
    writeFileSync(join(irmao, 'docs', 'produto', 'y.md'), '# y\n', 'utf8')
    g(irmao, ['add', '.'])
    g(irmao, ['commit', '-q', '-m', 'base'])
    mkdirSync(join(e.raiz, 'copias', 'Decoy', 'lib'), { recursive: true })
    writeFileSync(join(e.raiz, 'copias', 'Decoy', 'lib', 'z.ts'), 'export const z = 1\n', 'utf8')
    return { c, e }
  }
  const bom = montar()
  try {
    const { rodarSessao } = sessaoPorRepositorio({ RepoA: { 'docs/.IA/ARMADILHAS.md': '# A\n\nVeja `Irmao/docs/produto/y.md`.\n' } })
    const d = iniciarDocumentador({ home: bom.c.home, emitir: bom.c.emitir, rodarSessao, deploy: 'autonomo' })
    const r = await d.aoConcluir({ slug: bom.c.slug, ensaio: bom.e.ensaio })
    assert(r.repositorios[0].estado === 'escrito' && !bom.c.eventos.some((x) => x.event === 'documentador-erro'), `o irmão da raiz é consultado: ${JSON.stringify(r)} ${JSON.stringify(bom.c.eventos)}`)
  } finally {
    bom.c.limpar()
  }
  const ruim = montar()
  try {
    const { rodarSessao } = sessaoPorRepositorio({ RepoA: { 'docs/.IA/ARMADILHAS.md': '# A\n\nVeja `Irmao/docs/produto/y.md` e `Decoy/lib/z.ts`.\n' } })
    const d = iniciarDocumentador({ home: ruim.c.home, emitir: ruim.c.emitir, rodarSessao, deploy: 'autonomo' })
    const r = await d.aoConcluir({ slug: ruim.c.slug, ensaio: ruim.e.ensaio })
    const erro = ruim.c.eventos.find((x) => x.event === 'documentador-erro')
    assert(r.repositorios[0].estado === 'erro' && erro && erro.problemas.length === 1 && erro.problemas[0].includes('Decoy/lib/z.ts') && !erro.problemas[0].includes('Irmao'), `só o Decoy (fora da raiz) é recusado: ${JSON.stringify(r)} ${JSON.stringify(ruim.c.eventos)}`)
  } finally {
    ruim.c.limpar()
  }
})

await verificar('(38) 15/11 ensaio: sem para-documentar.md a passada roda mesmo assim (pelo caminho "sem notas"); a mesma fila de um por vez; fechar() espera o ensaio', async () => {
  const c = montarCenario()
  try {
    const e = montarEnsaio(c, { nomes: ['RepoA'] })
    rmSync(join(c.pasta, 'observacoes', 'para-documentar.md'))
    // Sem notas, as fases vêm do atividade.json; a base da cópia cita `src/a.ts` (sinal da triagem, 20/11).
    writeFileSync(join(c.pasta, 'atividade.json'), JSON.stringify({ slug: c.slug, titulo: 'Busca de peça', fases: [{ numero: 1, nome: 'Rota', estado: 'ok', repositorio: 'RepoA', arquivosTocados: ['src/a.ts'] }] }), 'utf8')
    const ordem = []
    const rodarSessao = async (args) => {
      ordem.push(`inicio ${args.repositorio ?? args.cwd}`)
      await esperar(150)
      if (args.cwd === e.pastas.RepoA) writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), '# A\n\n- x\n', 'utf8')
      ordem.push(`fim ${args.repositorio ?? args.cwd}`)
      return { resultado: 'ok\n\nNão documentei: nada', custoUsd: 0.01 }
    }
    const chamadas = []
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: (a) => (chamadas.push(a), rodarSessao(a)), deploy: 'autonomo' })
    // Uma conclusão normal (que pula por falta de notas) na frente, e o ensaio logo atrás, SEM await.
    const primeira = d.aoConcluir({ slug: c.slug })
    const fim = d.aoConcluir({ slug: c.slug, ensaio: e.ensaio })
    assert(g(e.pastas.RepoA, ['rev-list', '--count', 'HEAD']) === '1', 'ainda não rodou — a fila é assíncrona')
    await d.fechar()
    assert(g(e.pastas.RepoA, ['rev-list', '--count', 'HEAD']) === '2', 'depois de fechar(), o ensaio já commitou')
    const r = await fim
    assert((await primeira) === undefined, 'a conclusão normal segue devolvendo undefined')
    assert(chamadas.length === 1 && chamadas[0].prompt.includes('não deixou notas') && r.repositorios[0].estado === 'escrito', `roda sem notas: ${JSON.stringify(r)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(39) 15/11 sem `ensaio` nada muda: a promessa resolve undefined e nenhum evento leva o campo ensaio', async () => {
  const c = montarCenario()
  try {
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- o seeder exige APP_KEY\n' }, { relato: '## Lições para a Mikoshi\n- uma lição\n\n## Recado ao chat\n- um recado\n\nNão documentei: nada' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    const r = await d.aoConcluir({ slug: c.slug })
    assert(r === undefined, `retorno de hoje: ${JSON.stringify(r)}`)
    assert(c.eventos.length > 0 && c.eventos.every((x) => !('ensaio' in x)), `nenhum evento com o campo ensaio: ${JSON.stringify(c.eventos)}`)
    const ev = c.eventos.find((x) => x.event === 'documentacao')
    assert(ev && ev.push === true && existsSync(join(c.home, 'regua', 'licoes', 'geral.md')) && !existsSync(join(c.pasta, 'observacoes', 'licoes-ensaio.md')), 'push de verdade e fila real de lições, como hoje')
    assert(readFileSync(join(c.pasta, 'historico.md'), 'utf8').includes('#### Documentação de fundo — Repo (') && !readFileSync(join(c.pasta, 'historico.md'), 'utf8').includes('(ensaio)'), 'o historico.md sem "(ensaio)"')
  } finally {
    c.limpar()
  }
})

// ---- 16/11: atividade encerrada sem código (a prova derrubou o plano): sem passada, com recado ao chat ------------------------------
const SEM_CODIGO = { triagem: 'triagem-1', motivo: 'o campo já existe no legado; o plano parte de uma premissa falsa', evidencia: 'provas/legado-campo.md: a coluna obsfiscal existe desde 2021', fases: [1, 2], em: '2026-11-16T10:00:00.000Z' }
/** Marca a atividade do cenário (já preparada por `prepararRecado`) como encerrada sem código. */
function encerrarSemCodigo(c, extra = {}) {
  const caminho = join(c.pasta, 'atividade.json')
  writeFileSync(caminho, JSON.stringify({ ...JSON.parse(readFileSync(caminho, 'utf8')), encerradaSemCodigo: { ...SEM_CODIGO, ...extra } }), 'utf8')
}

await verificar('(40) 16/11: encerrada sem código não abre sessão nem commita: a linha entra no histórico e sai o evento documentador-sem-codigo', async () => {
  const c = montarCenario()
  try {
    const p = prepararRecado(c)
    encerrarSemCodigo(c)
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- algo\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo', pastaDasConversas: p.conversas, subirChat: () => true })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 0, 'nenhuma sessão de modelo')
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '1' && g(c.remoto, ['rev-list', '--count', 'develop']) === '1', 'nenhum commit nem push')
    const historico = readFileSync(join(c.pasta, 'historico.md'), 'utf8')
    assert(historico.includes('encerrada sem código') && historico.includes('não houve passada de documentação'), `histórico:\n${historico}`)
    const ev = c.eventos.find((e) => e.event === 'documentador-sem-codigo')
    assert(ev && ev.slug === c.slug && ev.triagem === 'triagem-1', `evento: ${JSON.stringify(ev)}`)
    assert(!c.eventos.some((e) => e.event === 'documentacao' || e.event === 'documentador-erro'), `sem documentação nem erro: ${JSON.stringify(c.eventos)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(41) 16/11: o recado leva o bloco "Encerrada sem código" (motivo e evidência) e as pendências, mesmo sem recado-ao-chat.md; a segunda chamada não entrega de novo', async () => {
  const c = montarCenario()
  try {
    const p = prepararRecado(c, { recado: false })
    encerrarSemCodigo(c)
    const d = p.abrir()
    await d.aoConcluir({ slug: c.slug })
    const fila = p.fila()
    assert(fila.length === 1 && fila[0].origem === 'acompanhamento', `uma linha: ${JSON.stringify(fila)}`)
    const t = fila[0].texto
    assert(t.includes('foi encerrada sem código') && t.includes('Encerrada sem código') && t.includes(`Motivo: ${SEM_CODIGO.motivo}`) && t.includes(`Evidência: ${SEM_CODIGO.evidencia}`), `bloco: ${t}`)
    assert(t.includes('Sobras da atividade') && t.includes('- Doc do CEP — xxx') && !t.includes('Recado da atividade'), `pendências: ${t}`)
    assert(existsSync(join(c.pasta, 'observacoes', 'recado-entregue.json')) && p.subidas.length === 1, 'marca gravada e chat subido')
    await d.aoConcluir({ slug: c.slug })
    assert(p.fila().length === 1 && p.subidas.length === 1, 'segunda chamada não entrega de novo')
    assert(c.eventos.some((e) => e.event === 'recado-ao-projeto' && e.motivo === 'já entregue'), 'a segunda diz que já entregou')
  } finally {
    c.limpar()
  }
})

await verificar('(42) 16/11: encerrada sem código sem pendências nem recado também entrega (o motivo é o recado); em rodada de teste ou sem chat nada vai à fila', async () => {
  const c1 = montarCenario()
  try {
    const p = prepararRecado(c1, { recado: false, pendencias: false })
    encerrarSemCodigo(c1)
    await p.abrir().aoConcluir({ slug: c1.slug })
    assert(p.fila().length === 1 && p.fila()[0].texto.includes(SEM_CODIGO.motivo), 'só o bloco do encerramento entrega')
  } finally {
    c1.limpar()
  }
  const c2 = montarCenario()
  try {
    const p = prepararRecado(c2, { teste: true })
    encerrarSemCodigo(c2)
    await p.abrir().aoConcluir({ slug: c2.slug })
    assert(p.fila().length === 0 && !existsSync(join(c2.pasta, 'observacoes', 'recado-entregue.json')), 'rodada de teste: nada na fila')
    assert(c2.eventos.some((e) => e.event === 'recado-ao-projeto' && e.motivo === 'rodada de teste'), `motivo: ${JSON.stringify(c2.eventos)}`)
  } finally {
    c2.limpar()
  }
  const c3 = montarCenario()
  try {
    const p = prepararRecado(c3, { conversa: false })
    encerrarSemCodigo(c3)
    await p.abrir().aoConcluir({ slug: c3.slug })
    assert(!existsSync(join(p.conversas, 'lab')) && p.subidas.length === 0 && c3.eventos.some((e) => e.event === 'recado-ao-projeto' && String(e.motivo).includes('nunca teve chat')), 'sem chat: nada na fila')
  } finally {
    c3.limpar()
  }
})

await verificar('(43) 16/11: textoDoRecadoAoProjeto sem o parâmetro novo devolve o texto de sempre; com ele o bloco vem antes e o teto corta as pendências, não o bloco', () => {
  const base = { slug: 's', titulo: 'T', recado: [{ repositorio: 'R', itens: ['um'] }], pendencias: [{ titulo: 'P', motivo: 'm' }], pastaDaAtividade: '/p' }
  const antigo = [
    'Aviso do acompanhamento: a atividade "T" concluiu. Esta mensagem vem da Mikoshi, não do Jean.',
    'Recado da atividade\nRepositório R:\n- um',
    'Sobras da atividade\n- P — m',
    ['O que fazer: guarde na memória do projeto só o que vale para as próximas atividades e ainda não está lá. Fato de ambiente ou de massa de teste vira nota com data e fonte; sobra sem decisão vai para `pendencia.md`. Não repita o que já está registrado, não abra cartão e não peça decisão ao Jean por causa deste aviso.', 'Responda com UMA linha dizendo o que guardou.', 'Detalhe, se quiser: /p (observacoes/recado-ao-chat.md e pendencias.json).'].join('\n')
  ].join('\n\n')
  assert(textoDoRecadoAoProjeto(base) === antigo, `texto mudou:\n${textoDoRecadoAoProjeto(base)}`)
  assert(textoDoRecadoAoProjeto({ ...base, encerradaSemCodigo: null }) === antigo, 'null é o mesmo que ausente')
  const com = textoDoRecadoAoProjeto({ ...base, encerradaSemCodigo: SEM_CODIGO })
  assert(com.indexOf('Encerrada sem código') < com.indexOf('Recado da atividade') && com.includes('foi encerrada sem código'), `ordem: ${com}`)
  const muitas = Array.from({ length: 40 }, (_, i) => ({ titulo: `Pendência ${i}`, motivo: 'y'.repeat(190) }))
  const cortado = textoDoRecadoAoProjeto({ ...base, pendencias: muitas, encerradaSemCodigo: SEM_CODIGO })
  assert(cortado.length <= 6000 && cortado.includes(SEM_CODIGO.motivo) && cortado.includes(SEM_CODIGO.evidencia) && cortado.includes('ficaram de fora por tamanho'), `teto: ${cortado.length}`)
})

await verificar('(43b) 21/11: o recado ao chat do projeto manda a sobra para o comando das tasks quando o projeto é das tasks; sem elas, o texto de sempre; o teto continua valendo', async () => {
  const base = { slug: 'busca', titulo: 'T', recado: [{ repositorio: 'R', itens: ['um'] }], pendencias: [{ titulo: 'P', motivo: 'm' }], pastaDaAtividade: '/p' }
  const sem = textoDoRecadoAoProjeto(base)
  const com = textoDoRecadoAoProjeto({ ...base, comTasks: { home: '/home/jean', apelido: 'lab' } })
  assert(sem.includes('sobra sem decisão vai para `pendencia.md`.') && !sem.includes('tasks.mjs') && textoDoRecadoAoProjeto({ ...base, comTasks: null }) === sem, `sem as tasks é o de sempre:\n${sem}`)
  assert(com.includes('sobra sem decisão vira pendência pelo comando `node /home/jean/mikoshi-ponte/tasks.mjs criar --projeto lab --pendencia --origem atividade:busca --titulo "…"`; não edite o `pendencia.md`. Não repita o que já está registrado') && !com.includes('vai para `pendencia.md`'), `com as tasks:\n${com}`)
  assert(com.replace(/sobra sem decisão vira pendência pelo comando `[^`]+`; não edite o `pendencia.md`/, 'sobra sem decisão vai para `pendencia.md`') === sem, 'o resto do recado não muda')
  const muitas = Array.from({ length: 40 }, (_, i) => ({ titulo: `Pendência ${i}`, motivo: 'y'.repeat(190) }))
  assert(textoDoRecadoAoProjeto({ ...base, pendencias: muitas, comTasks: { home: '/home/jean', apelido: 'lab' } }).length <= 6000, 'o teto vale com o texto novo')
  // a fiação: o `aoConcluir` decide pelo `tasksAtivas` do projeto da atividade
  const c = montarCenario()
  try {
    const { pastaDaMemoria } = await import(url('ponte/memoria-do-projeto.mjs'))
    mkdirSync(join(c.home, 'mikoshi-web'), { recursive: true })
    writeFileSync(join(c.home, 'mikoshi-web', 'projetos.json'), JSON.stringify([{ apelido: 'lab', pasta: '/proj/lab', nome: 'Lab' }]), 'utf8')
    const memoria = pastaDaMemoria(c.home, '/proj/lab')
    mkdirSync(memoria, { recursive: true })
    writeFileSync(join(memoria, 'task.md'), '# Tarefas — Lab\n\nÍndice escrito pela plataforma; não edite.\n', 'utf8')
    const p = prepararRecado(c)
    await p.abrir().aoConcluir({ slug: c.slug })
    const t = p.fila()[0]?.texto ?? ''
    assert(t.includes(`node ${c.home}/mikoshi-ponte/tasks.mjs criar --projeto lab --pendencia --origem atividade:${c.slug}`) && t.includes('não edite o `pendencia.md`'), `projeto das tasks: ${t}`)
  } finally {
    c.limpar()
  }
})

await verificar('(44) 16/11: em ensaio a encerrada sem código não roda a passada: repositórios em "nada" com motivo, e o texto do recado vai para recado-ensaio.md', async () => {
  const c = montarCenario()
  try {
    const p = prepararRecado(c)
    encerrarSemCodigo(c)
    const e = montarEnsaio(c)
    const { rodarSessao, chamadas } = sessaoPorRepositorio({})
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'jean', pastaDasConversas: p.conversas, subirChat: () => true })
    const r = await d.aoConcluir({ slug: c.slug, ensaio: e.ensaio })
    assert(chamadas.length === 0 && r.repositorios.length === 2 && r.repositorios.every((x) => x.estado === 'nada' && x.motivo.includes('encerrada sem código')), `resultado: ${JSON.stringify(r)}`)
    assert(p.fila().length === 0 && readFileSync(join(c.pasta, 'observacoes', 'recado-ensaio.md'), 'utf8').includes(SEM_CODIGO.motivo), 'recado só no arquivo do ensaio')
  } finally {
    c.limpar()
  }
})

await verificar('(45) 16/11: atividade comum, ou com encerradaSemCodigo vazio/inválido, continua rodando a passada', async () => {
  for (const extra of [null, { motivo: '   ' }, { motivo: 7 }]) {
    const c = montarCenario()
    try {
      const p = prepararRecado(c)
      if (extra) encerrarSemCodigo(c, extra)
      const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- algo\n' })
      const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo', pastaDasConversas: p.conversas, subirChat: () => true })
      await d.aoConcluir({ slug: c.slug })
      assert(chamadas.length === 1 && g(c.repo, ['rev-list', '--count', 'HEAD']) === '2' && !c.eventos.some((e) => e.event === 'documentador-sem-codigo'), `passada normal (${JSON.stringify(extra)})`)
      if (extra) assert(!p.fila()[0].texto.includes('Encerrada sem código'), 'sem bloco')
    } finally {
      c.limpar()
    }
  }
})

const FASES_DO_ATIVIDADE_JSON = [
  { numero: 1, nome: 'Rota', estado: 'ok', repositorio: 'RepoA', arquivosTocados: ['src/rota.ts', 'RepoA/src/prefixado.ts'] },
  { numero: 2, nome: 'Tela', estado: 'ok', repositorio: 'RepoB', arquivosTocados: ['src/tela.vue'] },
  { numero: 3, nome: 'Falhou', estado: 'falhou', repositorio: 'RepoA', arquivosTocados: ['src/nao-entra.ts'] }
]

await verificar('(46) 16/11 (rodada 10): fasesPeloAtividadeJson tem a forma de textoParaDocumentar — só fases ok, repositorio opcional, caminhos como estão', async () => {
  const f = fasesPeloAtividadeJson({ fases: [...FASES_DO_ATIVIDADE_JSON, { numero: 4, nome: 'Sem repo', estado: 'ok' }] })
  assert(f.length === 3 && f[0].numero === 1 && f[0].repositorio === 'RepoA' && f[0].arquivosTocados.join() === 'src/rota.ts,RepoA/src/prefixado.ts', `fases: ${JSON.stringify(f)}`)
  assert(!('repositorio' in f[2]) && Array.isArray(f[2].arquivosTocados) && f[2].arquivosTocados.length === 0 && !('estado' in f[0]), `sem repositorio e sem arquivos: ${JSON.stringify(f[2])}`)
  assert(fasesPeloAtividadeJson(null).length === 0 && fasesPeloAtividadeJson({}).length === 0 && fasesPeloAtividadeJson({ fases: 'x' }).length === 0, 'sem fases: []')
})

await verificar('(47) 16/11 (rodada 10): ensaio sem para-documentar.md (ou sem o bloco json) usa as fases do atividade.json: os arquivos chegam ao pedido de cada repositório, e o evento avisa', async () => {
  for (const modo of ['sem arquivo', 'sem bloco json']) {
    const c = montarCenario()
    try {
      const e = montarEnsaio(c)
      const arq = join(c.pasta, 'observacoes', 'para-documentar.md')
      if (modo === 'sem arquivo') rmSync(arq)
      else writeFileSync(arq, '# Para documentar\n\n## Notas da Arquiteta\n\nsó prosa\n', 'utf8')
      writeFileSync(join(c.pasta, 'atividade.json'), JSON.stringify({ slug: c.slug, titulo: 'Busca de peça', fases: FASES_DO_ATIVIDADE_JSON }), 'utf8')
      const { rodarSessao, chamadas } = sessaoPorRepositorio({})
      const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
      const r = await d.aoConcluir({ slug: c.slug, ensaio: e.ensaio })
      const pedido = (nome) => chamadas.find((x) => x.repositorio === nome)?.prompt ?? ''
      const a = pedido('RepoA')
      const b = pedido('RepoB')
      assert(a.includes('`src/rota.ts`') && a.includes('`RepoA/src/prefixado.ts`') && !a.includes('src/tela.vue') && !a.includes('nao-entra') && !a.includes('nenhum arquivo medido'), `pedido da RepoA (${modo}):\n${a}`)
      assert(b.includes('`src/tela.vue`') && !b.includes('src/rota.ts') && !b.includes('nenhum arquivo medido'), `pedido da RepoB (${modo}):\n${b}`)
      const ev = c.eventos.find((x) => x.event === 'documentador-sem-cabecalho')
      assert(ev && ev.ensaio === true && ev.fasesDoAtividadeJson === 2 && r.semParaDocumentar === true, `evento/resultado (${modo}): ${JSON.stringify(ev)} ${JSON.stringify(r)}`)
    } finally {
      c.limpar()
    }
  }
})

await verificar('(48) 16/11 (rodada 10): com o para-documentar.md presente nada muda — vale a lista dele, não a do atividade.json, e sem evento de aviso', async () => {
  const c = montarCenario()
  try {
    const e = montarEnsaio(c, { nomes: ['Repo'] })
    writeFileSync(join(c.pasta, 'atividade.json'), JSON.stringify({ slug: c.slug, fases: [{ numero: 9, nome: 'Outra', estado: 'ok', repositorio: 'Repo', arquivosTocados: ['src/do-json.ts'] }] }), 'utf8')
    const { rodarSessao, chamadas } = sessaoPorRepositorio({})
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    const r = await d.aoConcluir({ slug: c.slug, ensaio: e.ensaio })
    assert(chamadas.length === 1 && chamadas[0].prompt.includes('`src/a.ts`') && !chamadas[0].prompt.includes('do-json.ts'), `pedido:\n${chamadas[0]?.prompt}`)
    assert(!c.eventos.some((x) => x.event === 'documentador-sem-cabecalho') && !('semParaDocumentar' in r), 'sem aviso nem campo no resultado')
  } finally {
    c.limpar()
  }
})

// ---------------------------------------------------------------------------------------------------------------------
// 16/11: conclusão SEM merge não abre sessão (a dívida fica gravada) e a dívida é paga quando a branch chega à base
// ---------------------------------------------------------------------------------------------------------------------

/** Cria a branch `feat/x` do repositório do cenário com um commit de código e volta à base. Devolve o sha da ponta. */
function criarBranchDaAtividade(c, nome = 'feat/x') {
  g(c.repo, ['checkout', '-q', '-b', nome])
  writeFileSync(join(c.repo, 'src', 'b.ts'), 'export const b = 2\n', 'utf8')
  g(c.repo, ['add', '.'])
  g(c.repo, ['commit', '-q', '-m', 'feat: o código da atividade'])
  const sha = g(c.repo, ['rev-parse', 'HEAD'])
  g(c.repo, ['checkout', '-q', c.base])
  return sha
}

/** O atividade.json da atividade concluída: a branch, a consolidação com o commit e, sem merge, a recusa do Jean. */
function atividadeConcluida(c, sha, { semMerge = true, branch = 'feat/x' } = {}) {
  const arq = join(c.pasta, 'atividade.json')
  const antes = existsSync(arq) ? JSON.parse(readFileSync(arq, 'utf8')) : {}
  writeFileSync(arq, JSON.stringify({ ...antes, slug: c.slug, titulo: 'Busca de peça', branch, branches: { Repo: branch }, consolidacao: `Commit ${sha.slice(0, 12)} em Repo, branch ${branch}, feito por consolidar.`, ...(semMerge ? { mergeRecusadoEm: '2026-11-17T00:51:29.284Z' } : {}) }), 'utf8')
}

/** Uma atividade antiga, já no backlog, concluída sem merge: o para-documentar.md dela e a dívida gravada. */
function dividaAntiga(c, nome, sha, { paga = false } = {}) {
  const pasta = join(c.home, 'backlog', nome)
  mkdirSync(join(pasta, 'observacoes'), { recursive: true })
  writeFileSync(join(pasta, 'historico.md'), '# Pedido recebido\n', 'utf8')
  const cab = { slug: nome, titulo: `Antiga ${nome}`, data: '2026-11-10T12:00:00.000Z', repositorios: [{ nome: 'Repo', pasta: c.repo, base: c.base }], fases: [{ numero: 1, nome: 'Rota', repositorio: 'Repo', arquivosTocados: ['src/b.ts'] }] }
  writeFileSync(join(pasta, 'observacoes', 'para-documentar.md'), `# Para documentar\n\n## Notas da Arquiteta\n\nNota ANTIGA de ${nome}: a rota /b exige o header X. Armadilha nova (se couber): o header.\n\n\`\`\`json\n${JSON.stringify(cab)}\n\`\`\`\n`, 'utf8')
  writeFileSync(join(pasta, 'observacoes', 'documentacao-devida.json'), JSON.stringify({ dividas: [{ repositorio: 'Repo', pasta: c.repo, base: c.base, branch: 'feat/x', commit: sha, desde: '2026-11-10T12:00:00.000Z', paga }] }), 'utf8')
  return pasta
}

/** Uma sessão que escreve um conteúdo DIFERENTE a cada chamada (a mesma escrita duas vezes não mudaria nada). */
function sessaoQueEscreveDiferente() {
  const chamadas = []
  const rodarSessao = async (args) => {
    chamadas.push(args)
    const alvo = join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md')
    mkdirSync(join(alvo, '..'), { recursive: true })
    writeFileSync(alvo, `# Armadilhas\n\n- chamada ${chamadas.length}\n`, 'utf8')
    return { resultado: 'Atualizei ARMADILHAS.md.\n\nNão documentei: nada', custoUsd: 0.05 }
  }
  return { rodarSessao, chamadas }
}

const lerDividasDe = (pasta) => JSON.parse(readFileSync(join(pasta, 'observacoes', 'documentacao-devida.json'), 'utf8')).dividas

await verificar('(49) 16/11: refsDaAtividade e conferirCodigoNaBase: a branch do repositório, os commits da consolidação e a prova pelo git', async () => {
  const r = refsDaAtividade({ branches: { Repo: 'feat/x', Outro: 'feat/y' }, branch: 'feat/x', consolidacao: 'Commit 061fb0f96743 em Repo, branch feat/x. Depois, Commit abcdef1 em Outro, branch feat/y.' }, 'Repo')
  assert(r.branch === 'feat/x' && r.commits.join() === '061fb0f96743', `multi-repo: só o que é do repositório: ${JSON.stringify(r)}`)
  assert(refsDaAtividade({ branches: { Outro: 'feat/y' }, branch: 'feat/y' }, 'Repo').branch === null, 'repositório fora do mapa de branches não tem branch')
  assert(refsDaAtividade({ branch: 'feat/z', consolidacao: 'Commit abcdef1 em Qualquer' }, 'Repo').branch === 'feat/z' && refsDaAtividade({ branch: 'feat/z', consolidacao: 'Commit abcdef1 em Qualquer' }, 'Repo').commits[0] === 'abcdef1', 'repositório único: vale a branch e o commit')
  assert(refsDaAtividade(null, 'Repo').branch === null && refsDaAtividade({}, 'Repo').commits.length === 0, 'sem atividade.json: nada')
  const c = montarCenario()
  try {
    const sha = criarBranchDaAtividade(c)
    let v = conferirCodigoNaBase(c.repo, { branch: 'feat/x', commits: [] })
    assert(v.estado === 'fora' && v.commit === sha && v.branch === 'feat/x', `branch fora da base: ${JSON.stringify(v)}`)
    v = conferirCodigoNaBase(c.repo, { branch: 'nao/existe', commits: [sha] })
    assert(v.estado === 'fora', `sem a branch, vale o commit da consolidação: ${JSON.stringify(v)}`)
    v = conferirCodigoNaBase(c.repo, { branch: 'nao/existe', commits: ['deadbeefdeadbeef'] })
    assert(v.estado === 'sem-prova', `nem branch nem commit existem: sem prova, a passada segue como sempre: ${JSON.stringify(v)}`)
    g(c.repo, ['merge', '-q', '--ff-only', 'feat/x'])
    v = conferirCodigoNaBase(c.repo, { branch: 'feat/x', commits: [] })
    assert(v.estado === 'na-base', `depois do merge: ${JSON.stringify(v)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(50) 16/11: concluída SEM merge: nenhuma sessão, documentador-pulou com o motivo, custo zero, dívida gravada e item no recado ao projeto', async () => {
  const c = montarCenario()
  try {
    const p = prepararRecado(c, { recado: false, pendencias: false })
    const sha = criarBranchDaAtividade(c)
    atividadeConcluida(c, sha)
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- algo\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo', pastaDasConversas: p.conversas, subirChat: () => true })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 0, `nenhuma sessão do modelo (houve ${chamadas.length})`)
    const ev = c.eventos.find((e) => e.event === 'documentador-pulou' && e.repositorio === 'Repo')
    assert(ev && ev.semMerge === true && ev.custoUsd === 0 && ev.branch === 'feat/x' && ev.commit === sha && ev.motivo.includes('concluída sem merge') && ev.motivo.includes('feat/x') && ev.motivo.includes('merge recusado'), `evento: ${JSON.stringify(ev)}`)
    assert(!c.eventos.some((e) => e.event === 'documentacao' || e.event === 'documentador-erro' || (e.event === 'aviso' && e.tipo === 'documentacao-falhou')), `sem documentação, erro nem aviso de falha: ${JSON.stringify(c.eventos.map((e) => e.event))}`)
    const dividas = lerDividasDe(c.pasta)
    assert(dividas.length === 1 && dividas[0].repositorio === 'Repo' && dividas[0].branch === 'feat/x' && dividas[0].commit === sha && dividas[0].base === 'develop' && dividas[0].paga === false && dividas[0].pasta === c.repo, `dívida gravada: ${JSON.stringify(dividas)}`)
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '1' && g(c.repo, ['status', '--porcelain']) === '', 'nenhum commit e o clone limpo')
    const fila = p.fila()
    assert(fila.length === 1 && fila[0].texto.includes('Repo (documentação devida)') && fila[0].texto.includes('feat/x') && fila[0].texto.includes('ficou devida'), `a dívida chega ao chat do projeto pelo recado: ${JSON.stringify(fila)}`)
    // A segunda passada da mesma conclusão não duplica a dívida.
    await d.aoConcluir({ slug: c.slug })
    assert(lerDividasDe(c.pasta).length === 1 && chamadas.length === 0, 'a segunda passada atualiza a mesma dívida e não abre sessão')
  } finally {
    c.limpar()
  }
})

await verificar('(51) 16/11: concluída COM merge (a branch já está na base) roda como hoje; sem prova (branch apagada e commit desconhecido) também', async () => {
  const c = montarCenario()
  try {
    const sha = criarBranchDaAtividade(c)
    g(c.repo, ['merge', '-q', '--ff-only', 'feat/x'])
    atividadeConcluida(c, sha, { semMerge: false })
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- a rota b\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 1, `com merge: uma sessão (houve ${chamadas.length})`)
    assert(c.eventos.some((e) => e.event === 'documentacao' && e.repositorio === 'Repo') && !existsSync(join(c.pasta, 'observacoes', 'documentacao-devida.json')), 'documenta e não grava dívida')
  } finally {
    c.limpar()
  }
  const sem = montarCenario()
  try {
    atividadeConcluida(sem, 'deadbeefdeadbeef', { semMerge: false, branch: 'ja/apagada' })
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- x\n' })
    const d = iniciarDocumentador({ home: sem.home, emitir: sem.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: sem.slug })
    assert(chamadas.length === 1 && !existsSync(join(sem.pasta, 'observacoes', 'documentacao-devida.json')), 'sem prova de que o código está fora da base: roda como sempre')
  } finally {
    sem.limpar()
  }
})

await verificar('(52) 16/11: dívida antiga cuja branch chegou à base é paga com o para-documentar.md dela e marcada; a atividade de agora segue', async () => {
  const c = montarCenario()
  try {
    const sha = criarBranchDaAtividade(c)
    const antiga = dividaAntiga(c, 'antiga-1', sha)
    g(c.repo, ['merge', '-q', '--ff-only', 'feat/x'])
    const { rodarSessao, chamadas } = sessaoQueEscreveDiferente()
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 2, `uma sessão para a dívida e uma para a atividade de agora (houve ${chamadas.length})`)
    assert(chamadas[0].prompt.includes('Nota ANTIGA de antiga-1') && chamadas[0].slug === 'antiga-1' && !chamadas[0].prompt.includes('o seeder exige APP_KEY'), `a primeira sessão leva as notas da dívida:\n${chamadas[0].prompt}`)
    assert(chamadas[1].prompt.includes('o seeder exige APP_KEY') && !chamadas[1].prompt.includes('Nota ANTIGA'), 'a segunda leva as notas da atividade de agora')
    const [div] = lerDividasDe(antiga)
    assert(div.paga === true && div.pagaPor === c.slug && div.resultado === 'escrito' && div.pagaEm, `dívida marcada como paga: ${JSON.stringify(div)}`)
    const pago = c.eventos.find((e) => e.event === 'documentador-divida-paga')
    assert(pago && pago.slug === 'antiga-1' && pago.repositorio === 'Repo' && pago.commit === sha, `evento: ${JSON.stringify(pago)}`)
    assert(c.eventos.filter((e) => e.event === 'documentacao').length === 2 && c.eventos.filter((e) => e.event === 'documentacao').map((e) => e.slug).join() === 'antiga-1,' + c.slug, 'os dois eventos de documentação, o da dívida com o slug da atividade antiga')
    assert(readFileSync(join(antiga, 'historico.md'), 'utf8').includes('#### Documentação de fundo — Repo ('), 'a seção vai para o histórico da atividade antiga')
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '4' && g(c.repo, ['status', '--porcelain']) === '', 'base + código + dois commits de documentação, clone limpo')
    // Paga uma vez só: a próxima conclusão não repete.
    const { rodarSessao: r2, chamadas: ch2 } = sessaoQueEscreveDiferente()
    await iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: r2, deploy: 'autonomo' }).aoConcluir({ slug: c.slug })
    assert(ch2.length === 1, `dívida paga não é paga de novo (sessões: ${ch2.length})`)
  } finally {
    c.limpar()
  }
})

await verificar('(53) 16/11: dívida cujo commit ainda NÃO chegou à base continua pendente, sem sessão para ela', async () => {
  const c = montarCenario()
  try {
    const sha = criarBranchDaAtividade(c)
    const antiga = dividaAntiga(c, 'antiga-2', sha)
    const { rodarSessao, chamadas } = sessaoQueEscreveDiferente()
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 1 && !chamadas[0].prompt.includes('Nota ANTIGA'), `só a sessão da atividade de agora (houve ${chamadas.length})`)
    assert(lerDividasDe(antiga)[0].paga === false && !c.eventos.some((e) => e.event === 'documentador-divida-paga'), 'a dívida segue pendente')
  } finally {
    c.limpar()
  }
})

await verificar('(54) 16/11: no máximo duas dívidas por conclusão; a terceira espera a próxima; dívida já paga e a da própria atividade não entram', async () => {
  const c = montarCenario()
  try {
    assert(MAXIMO_DE_DIVIDAS_POR_CONCLUSAO === 2, 'o teto é 2')
    const sha = criarBranchDaAtividade(c)
    const pastas = ['antiga-a', 'antiga-b', 'antiga-c'].map((n) => dividaAntiga(c, n, sha))
    dividaAntiga(c, 'antiga-ja-paga', sha, { paga: true })
    g(c.repo, ['merge', '-q', '--ff-only', 'feat/x'])
    const { rodarSessao, chamadas } = sessaoQueEscreveDiferente()
    await iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' }).aoConcluir({ slug: c.slug })
    assert(chamadas.length === 3, `duas dívidas e a atividade de agora (houve ${chamadas.length})`)
    const pagas = pastas.map((p) => lerDividasDe(p)[0].paga)
    assert(pagas.filter(Boolean).length === 2 && pagas[2] === false, `as duas primeiras (ordem do nome) pagas, a terceira espera: ${pagas}`)
    const { rodarSessao: r2, chamadas: ch2 } = sessaoQueEscreveDiferente()
    await iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: r2, deploy: 'autonomo' }).aoConcluir({ slug: c.slug })
    assert(ch2.length === 2 && lerDividasDe(pastas[2])[0].paga === true, `a terceira é paga na conclusão seguinte (sessões: ${ch2.length})`)
  } finally {
    c.limpar()
  }
})

// ---------------------------------------------------------------------------------------------------------------------
// 20/11: TRIAGEM SEM MODELO — sem sinal de que haja algo a aprender, o repositório é pulado sem abrir sessão (custo zero)
// ---------------------------------------------------------------------------------------------------------------------

await verificar('(55) 20/11: sinaisDeQueHaAlgoAAprender: cada sinal mensurável, e nenhum quando nada indica que haja o que aprender', async () => {
  const base = { repositorio: 'Repo', repositorios: ['Repo', 'Outro'], notas: 'Nada a registrar.', arquivosTocados: ['Repo/src/Foo/BarService.php'], base: '# Armadilhas\n\n- nada relevante\n' }
  const nomes = (r) => r.sinais.map((x) => x.sinal).join()
  let r = sinaisDeQueHaAlgoAAprender(base)
  assert(r.sinais.length === 0 && r.procurados.length === SINAIS_PROCURADOS.length && SINAIS_PROCURADOS.length >= 5, `sem sinal: ${JSON.stringify(r)}`)
  r = sinaisDeQueHaAlgoAAprender({ ...base, base: 'Cuidado com `src/Foo/BarService.php` ao mexer na rota.' })
  assert(nomes(r) === 'base-cita-arquivo-tocado' && r.sinais[0].detalhe.includes('src/Foo/BarService.php'), `caminho citado na base (sem o prefixo do repositório): ${JSON.stringify(r)}`)
  r = sinaisDeQueHaAlgoAAprender({ ...base, base: 'O BarService devolve 500 quando falta o header.' })
  assert(nomes(r) === 'base-cita-arquivo-tocado', `nome de arquivo (8+ letras) citado na base: ${JSON.stringify(r)}`)
  r = sinaisDeQueHaAlgoAAprender({ ...base, arquivosTocados: ['Repo/src/index.ts', 'Repo/src/Rota.ts', 'Repo/docs/infra/publicacao.md', 'Repo/README.md'], base: 'index Rota publicacao README docs/infra/publicacao.md' })
  assert(r.sinais.length === 0, `nome genérico, curto, documento de docs/ e README não contam como arquivo que a base descreve: ${JSON.stringify(r)}`)
  for (const cfg of ['Repo/package.json', 'composer.json', 'Repo/.env.example', 'Repo/vite.config.ts', 'Repo/phpunit.xml', 'Repo/.github/workflows/ci.yml']) {
    assert(nomes(sinaisDeQueHaAlgoAAprender({ ...base, arquivosTocados: [cfg] })) === 'comando-ou-ambiente-mudou', `${cfg} muda comando ou ambiente`)
  }
  for (const nota of ['docs/.IA/ARMADILHAS.md:488 deixou de ser verdade. Reescreva.', 'ARMADILHAS.md, item "Rota com where": corrija a frase', 'CLAUDE.md, regra "Tabela nova": acrescentar a exceção', 'Armadilha nova (se couber): o relógio.', 'Armadilhas para a .IA da Repo:\n- x']) {
    assert(nomes(sinaisDeQueHaAlgoAAprender({ ...base, notas: nota })) === 'nota-pede-mudanca-na-base', `a nota pede mudança na base: ${nota}`)
  }
  assert(sinaisDeQueHaAlgoAAprender({ ...base, notas: 'A ARMADILHAS.md está ótima, nada a fazer.' }).sinais.length === 0, 'citar a base sem pedir mudança não é sinal')
  r = sinaisDeQueHaAlgoAAprender({ ...base, fasesDoRepositorio: [{ tentativa: 1 }, { tentativa: 2 }] })
  assert(nomes(r) === 'fase-reexecutada', `fase reexecutada: ${JSON.stringify(r)}`)
  // O teto de observações da plataforma não é fato do repositório: `recusas` não é mais sinal (20/11, rodada 12).
  assert(!SINAIS_PROCURADOS.includes('recusa-repetida') && sinaisDeQueHaAlgoAAprender({ ...base, recusas: 5 }).sinais.length === 0, 'recusa de observação não abre sessão')
  // As notas são por repositório: o pedido da Arquiteta ao Outro não abre sessão para o Repo.
  const duas = 'Outro:\n- Armadilha nova (se couber): coisa do Outro.\n\nRepo:\n- Nada.\n'
  assert(notasDoRepositorio(duas, 'Repo', ['Repo', 'Outro']).includes('Nada') && !notasDoRepositorio(duas, 'Repo', ['Repo', 'Outro']).includes('coisa do Outro'), `bloco do Repo: ${notasDoRepositorio(duas, 'Repo', ['Repo', 'Outro'])}`)
  assert(sinaisDeQueHaAlgoAAprender({ ...base, notas: duas }).sinais.length === 0 && nomes(sinaisDeQueHaAlgoAAprender({ ...base, repositorio: 'Outro', notas: duas, arquivosTocados: [] })) === 'nota-pede-mudanca-na-base', 'cada repositório lê o próprio bloco')
  assert(notasDoRepositorio('Nota solta sem nome de repositório.', 'Repo', ['Repo', 'Outro']).includes('Nota solta'), 'sem bloco por repositório, vale o texto todo')
})

await verificar('(55b) 20/11 (ajuste): notaDescreveArmadilha separa a armadilha DESCRITA da palavra solta', async () => {
  // Descreve: a frase com a palavra e um fato concreto (a de 20/11 que a triagem pulava).
  assert(notaDescreveArmadilha('Ctrle7Api, armadilha de teste: o Kernel do console monta todos os comandos na primeira chamada ao Artisan (Kernel::getArtisan), antes do caso.'), 'frase com a palavra e Classe::metodo')
  assert(notaDescreveArmadilha('- Armadilha: na recusa por obrigatório, os GET já saíram. O teste usa Http::assertNotSent(PUT), e não assertNothingSent.'), 'bullet com identificadores')
  assert(notaDescreveArmadilha('Armadilhas para a .IA da Api:\n- O Auth::getAddress do Ctrle guarda a resposta no memcache por 24 dias (Auth.php:37-53).\n\nOutra coisa.'), 'título + item concreto logo abaixo')
  // Só menciona: título vazio, modelo, negação, frase curta ou sem fato concreto.
  assert(!notaDescreveArmadilha('Armadilhas para a .IA da Api:\n\nOutro parágrafo com `src/a.ts` e bastante texto para passar de quarenta caracteres.'), 'título sem itens (a linha em branco corta)')
  assert(!notaDescreveArmadilha('Armadilha: (nenhuma nesta atividade, nada com `src/a.ts` a registrar aqui).') && !notaDescreveArmadilha('Nenhuma armadilha nova nesta atividade, o código de `src/a.ts` ficou como estava e o resto também.'), 'negação')
  assert(!notaDescreveArmadilha('Armadilha nova (se couber): o relógio.') && !notaDescreveArmadilha('Tem armadilha em toda essa parte do sistema, é uma coisa bem difícil de explicar direito.'), 'curta ou sem fato concreto')
  assert(nomesDoSinal(sinaisDeQueHaAlgoAAprender({ repositorio: 'Repo', notas: 'Repo, armadilha de teste: o Kernel monta tudo em Kernel::getArtisan antes do caso rodar.', arquivosTocados: [], base: '' })) === 'nota-descreve-armadilha', 'vira sinal')
})
function nomesDoSinal(r) {
  return r.sinais.map((x) => x.sinal).join()
}

await verificar('(56) 20/11: DEFEITO 1 — sem nenhum sinal o repositório é pulado SEM sessão: evento próprio, custo zero, sinais procurados, clone intacto', async () => {
  const c = montarCenario({ notas: 'Decisão: a rota /x passou a devolver 404 em vez de 500.' })
  try {
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# x\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 0, `nenhuma sessão (houve ${chamadas.length})`)
    const e = c.eventos.find((x) => x.event === 'documentador-sem-sinal')
    assert(e && e.repositorio === 'Repo' && e.custoUsd === 0 && Array.isArray(e.sinaisProcurados) && e.sinaisProcurados.length === SINAIS_PROCURADOS.length && /sem sessão/.test(e.motivo), `evento próprio: ${JSON.stringify(c.eventos)}`)
    assert(!c.eventos.some((x) => x.event === 'documentacao' || x.event === 'documentador-erro' || (x.event === 'documentador-pulou' && x.custoUsd > 0)), 'nada gravado, nenhum pulou com custo')
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '1' && g(c.repo, ['status', '--porcelain']) === '', 'sem commit e clone limpo')
    assert(readFileSync(join(c.pasta, 'historico.md'), 'utf8').includes('sem sessão') && readFileSync(join(c.pasta, 'historico.md'), 'utf8').includes('nota-pede-mudanca-na-base'), 'o historico.md diz que foi pulado e quais sinais foram procurados')
  } finally {
    c.limpar()
  }
})

await verificar('(57) 20/11: com sinal a sessão abre e o pedido leva a lista dos sinais como ponto de partida', async () => {
  const c = montarCenario({ notas: 'Decisão: a rota /x passou a devolver 404.' })
  try {
    // A base descreve `src/a.ts` e a atividade o tocou: o item pode ter ficado velho.
    writeFileSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md'), '# Armadilhas\n\n## Rota /x\n\nSintoma: 500. Causa: `src/a.ts` não trata o vazio.\n', 'utf8')
    g(c.repo, ['add', '.'])
    g(c.repo, ['commit', '-q', '-m', 'armadilhas'])
    g(c.repo, ['push', '-q', 'origin', c.base])
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n## Rota /x\n\nSintoma: 404.\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 1 && chamadas[0].prompt.includes('## Por que esta passada abriu') && chamadas[0].prompt.includes('base-cita-arquivo-tocado') && chamadas[0].prompt.includes('src/a.ts'), `o pedido leva os sinais:\n${chamadas[0]?.prompt}`)
    assert(!c.eventos.some((x) => x.event === 'documentador-sem-sinal') && c.eventos.some((x) => x.event === 'documentacao' && x.commit), 'sessão rodou e gravou')
  } finally {
    c.limpar()
  }
})

// ---------------------------------------------------------------------------------------------------------------------
// 20/11: MODO PODA — base acima do teto: consolidar em qualquer parte, terminar menor; poda grande guarda o diff
// ---------------------------------------------------------------------------------------------------------------------

function nLinhasLocal(n, p = 'linha') {
  return Array.from({ length: n }, (_, i) => `${p} ${i + 1}`).join('\n') + '\n'
}
/** Põe na base do cenário um ARMADILHAS.md de `n` linhas (itens numerados) commitado e publicado. */
function baseComArmadilhas(c, n) {
  writeFileSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md'), nLinhasLocal(n, 'item'), 'utf8')
  g(c.repo, ['add', '.'])
  g(c.repo, ['commit', '-q', '-m', 'armadilhas cheias'])
  g(c.repo, ['push', '-q', 'origin', c.base])
}

await verificar('(58) 20/11: DEFEITO 2 — o pedido muda quando a base está acima do teto (modo poda) e a segunda chance explica o que fazer', async () => {
  const base = { slug: 's', titulo: 't', repositorio: 'Repo', prefixoIA: 'docs/.IA', notas: 'n', arquivosTocados: [], indice: '' }
  const cheio = promptDoDocumentador({ ...base, tamanhos: { armadilhas: 623, claude: 94, readmeDaIA: 12 } })
  assert(cheio.includes('## Modo poda') && cheio.includes('623') && /PEQUENA/.test(cheio) && /MENOR/.test(cheio) && cheio.indexOf('Modo poda') < cheio.indexOf('O que a Arquiteta deixou'), `modo poda no pedido:\n${cheio}`)
  // 20/11 (rodada 12): poda pequena, limitada ao item novo; sem item novo não poda; critério barato; gravar cedo; nada de conferir testes.
  assert(cheio.includes('Sem item novo') && cheio.includes('não poda nada') && cheio.includes('uns 10 linhas') && cheio.includes('tornou obsoletos') && /sem varrer o código nem conferir se um teste cobre/.test(cheio) && /Grave cedo/.test(cheio) && !/qualquer parte/.test(cheio), `os cinco pontos do modo poda:\n${cheio}`)
  const leve = promptDoDocumentador({ ...base, tamanhos: { armadilhas: 200, claude: 94, readmeDaIA: 12 } })
  assert(!leve.includes('Modo poda'), 'abaixo do teto o pedido segue como sempre')
  const sistema = systemPromptDoDocumentador({ repositorio: 'Repo', prefixoIA: 'docs/.IA' })
  assert(/MODO PODA/.test(sistema) && /GRAVE CEDO/.test(sistema) && /nunca uma reorganização/.test(sistema), 'o system prompt explica o modo poda e manda gravar cedo')
})

await verificar('(59) 20/11: base acima do teto — terminar IGUAL é recusado (segunda sessão recebe a orientação de podar); terminar MENOR com o item novo é gravado', async () => {
  const c = montarCenario()
  try {
    baseComArmadilhas(c, 300)
    // Sessão que "põe o item novo" sem tirar nada de outro lugar: 301 linhas e depois 300. Recusada duas vezes.
    const prompts = []
    const rodar = async (args) => {
      prompts.push(args.prompt)
      writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), nLinhasLocal(prompts.length === 1 ? 301 : 300, 'novo'), 'utf8')
      return { resultado: 'ok\n\nNão documentei: nada', custoUsd: 0.05 }
    }
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: rodar, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(prompts.length === 2 && /MENOR/.test(prompts[1]) && /folga pequena/.test(prompts[1]) && /obsoletos/.test(prompts[1]) && prompts[1].includes('ARMADILHAS.md'), `a segunda chance diz para abrir espaço só para o item novo:\n${prompts[1]}`)
    assert(c.eventos.some((e) => e.event === 'documentador-erro' && /MENOR/.test(e.mensagem)) && g(c.repo, ['rev-list', '--count', 'HEAD']) === '2', 'nada commitado: 300 -> 300 não é saldo menor')
  } finally {
    c.limpar()
  }
  const c2 = montarCenario()
  try {
    baseComArmadilhas(c2, 300)
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': nLinhasLocal(290, 'item') })
    const d = iniciarDocumentador({ home: c2.home, emitir: c2.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c2.slug })
    const doc = c2.eventos.find((e) => e.event === 'documentacao')
    assert(doc && doc.commit && doc.linhas['docs/.IA/ARMADILHAS.md'].antes === 300 && doc.linhas['docs/.IA/ARMADILHAS.md'].depois === 290, `300 -> 290 grava: ${JSON.stringify(c2.eventos)}`)
    assert(!doc.podaGrande && !existsSync(join(c2.pasta, 'observacoes', 'documentacao-pendente.md')), '3% não é poda grande')
  } finally {
    c2.limpar()
  }
})

await verificar('(60) 20/11: poda que tira mais de 20% das linhas grava e guarda o diff do que saiu em documentacao-pendente.md', async () => {
  const c = montarCenario()
  try {
    baseComArmadilhas(c, 300)
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': nLinhasLocal(200, 'item') })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const doc = c.eventos.find((e) => e.event === 'documentacao')
    assert(doc && doc.commit && doc.push === true && doc.podaGrande?.[0]?.arquivo === 'docs/.IA/ARMADILHAS.md' && doc.podaGrande[0].pct === 33, `a passada é gravada e marcada como poda grande: ${JSON.stringify(doc)}`)
    const pend = readFileSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md'), 'utf8')
    assert(pend.includes('poda grande') && pend.includes('33%') && pend.includes('-item 201') && pend.includes('-item 300') && !pend.includes('RECUSADO'), `o diff do que saiu ficou guardado:\n${pend.slice(0, 600)}`)
    assert(g(c.repo, ['rev-list', '--count', 'HEAD']) === '3' && g(c.repo, ['status', '--porcelain']) === '', 'o commit existe (a poda não é desfeita) e o clone está limpo')
    assert(readFileSync(join(c.pasta, 'historico.md'), 'utf8').includes('Poda grande'), 'o historico.md diz que foi poda grande')
  } finally {
    c.limpar()
  }
})

// ---------------------------------------------------------------------------------------------------------------------
// 20/11: RETOMADA — o teto de tempo estoura uma vez, a retomada recebe o patch e só termina de gravar
// ---------------------------------------------------------------------------------------------------------------------

await verificar('(61) 20/11: estourou o teto de tempo → UMA retomada com o que já estava gravado; terminando, comita; estourando de novo, fica pendente como antes', async () => {
  const c = montarCenario()
  try {
    const prompts = []
    const rodar = async (args) => {
      prompts.push(args.prompt)
      if (prompts.length === 1) {
        // Decidiu e escreveu o item, e ficou presa antes de terminar (o teto de 80 ms aborta).
        writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), '# Armadilhas\n\n## Item decidido\n\nSintoma: x.\n', 'utf8')
        await new Promise((resolve) => args.abortController.signal.addEventListener('abort', resolve, { once: true }))
        return { resultado: 'tarde', custoUsd: 1 }
      }
      appendFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), 'Causa: y.\n', 'utf8')
      return { resultado: 'Completei.\n\nNão documentei: nada', custoUsd: 0.04 }
    }
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: rodar, deploy: 'autonomo', tetoPorRepositorioMs: 80 })
    await d.aoConcluir({ slug: c.slug })
    assert(prompts.length === 2 && /Retomada/.test(prompts[1]) && prompts[1].includes('Item decidido') && /termine de gravar/i.test(prompts[1]), `a retomada recebe o patch:\n${prompts[1]}`)
    const retomada = c.eventos.find((e) => e.event === 'documentador-retomada')
    assert(retomada && retomada.repositorio === 'Repo' && retomada.arquivosJaGravados?.join() === 'docs/.IA/ARMADILHAS.md', `evento da retomada: ${JSON.stringify(c.eventos)}`)
    const doc = c.eventos.find((e) => e.event === 'documentacao')
    assert(doc && doc.commit && doc.retomou === true && !c.eventos.some((e) => e.event === 'documentador-erro'), `gravou depois da retomada: ${JSON.stringify(c.eventos)}`)
    assert(readFileSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md'), 'utf8').includes('Causa: y.') && g(c.repo, ['rev-list', '--count', 'HEAD']) === '2', 'o que a retomada terminou foi commitado')
  } finally {
    c.limpar()
  }
  const c2 = montarCenario()
  try {
    let chamadas = 0
    const rodar = async (args) => {
      chamadas++
      writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), `# meio ${chamadas}\n`, 'utf8')
      await new Promise((resolve) => args.abortController.signal.addEventListener('abort', resolve, { once: true }))
      return { resultado: 'tarde', custoUsd: 1 }
    }
    const d = iniciarDocumentador({ home: c2.home, emitir: c2.emitir, rodarSessao: rodar, deploy: 'autonomo', tetoPorRepositorioMs: 60 })
    await d.aoConcluir({ slug: c2.slug })
    assert(chamadas === 2, `exatamente UMA retomada (sessões: ${chamadas})`)
    const erro = c2.eventos.find((e) => e.event === 'documentador-erro')
    assert(erro && /teto de/.test(erro.mensagem) && /retomada/.test(erro.mensagem), `estourou de novo: pendente como hoje, dizendo que a retomada também estourou: ${JSON.stringify(c2.eventos)}`)
    assert(g(c2.repo, ['rev-list', '--count', 'HEAD']) === '1' && g(c2.repo, ['status', '--porcelain']) === '' && readFileSync(join(c2.pasta, 'observacoes', 'documentacao-pendente.md'), 'utf8').includes('meio'), 'nada commitado, clone limpo, patch guardado')
  } finally {
    c2.limpar()
  }
})

// ---------------------------------------------------------------------------------------------------------------------
// 20/11: o custo da passada entra no custo da atividade (some no ponto em que a passada termina)
// ---------------------------------------------------------------------------------------------------------------------

await verificar('(62) 20/11: o custo de cada passada com sessão é somado ao da atividade (pelo slug de origem); sem sessão e custo zero não somam', async () => {
  const c = montarCenario()
  try {
    const somas = []
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# x\n' }, { custoUsd: 0.31 })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo', somarCusto: (x) => { somas.push(x); return { totalUsd: 9 } } })
    await d.aoConcluir({ slug: c.slug })
    assert(somas.length === 1 && somas[0].slug === c.slug && somas[0].repositorio === 'Repo' && Math.abs(somas[0].usd - 0.31) < 1e-9, `uma soma: ${JSON.stringify(somas)}`)
    assert(c.eventos.some((e) => e.event === 'documentador-custo-somado' && e.slug === c.slug && e.totalUsd === 9), 'evento do que foi somado')
  } finally {
    c.limpar()
  }
  // Sessão que não muda nada (pulou com custo) também gasta: soma.
  const c2 = montarCenario()
  try {
    const somas2 = []
    const { rodarSessao: r2 } = sessaoQueEscreve({}, { custoUsd: 0.2 })
    await iniciarDocumentador({ home: c2.home, emitir: c2.emitir, rodarSessao: r2, deploy: 'autonomo', somarCusto: (x) => { somas2.push(x) } }).aoConcluir({ slug: c2.slug })
    assert(somas2.length === 1 && Math.abs(somas2[0].usd - 0.2) < 1e-9, `pulou com custo soma também: ${JSON.stringify(somas2)}`)
  } finally {
    c2.limpar()
  }
  // Sem sinal: nenhuma sessão, nada a somar.
  const c3 = montarCenario({ notas: 'Nada.' })
  try {
    const somas3 = []
    const { rodarSessao: r3 } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# x\n' })
    await iniciarDocumentador({ home: c3.home, emitir: c3.emitir, rodarSessao: r3, deploy: 'autonomo', somarCusto: (x) => { somas3.push(x) } }).aoConcluir({ slug: c3.slug })
    assert(somas3.length === 0, 'sem sessão não soma')
  } finally {
    c3.limpar()
  }
})

// ---------------------------------------------------------------------------------------------------------------------
// 20/11 (rodada 12 do modo teste): poda pequena, gravar cedo, retomada sem arquivo, rastro do sinal, limite de segurança
// ---------------------------------------------------------------------------------------------------------------------

await verificar('(63) 20/11: sem item novo a sessão não mexe no arquivo acima do teto (nada é gravado nem recusado); com item novo, poda pequena (saldo menor) grava', async () => {
  const c = montarCenario()
  try {
    baseComArmadilhas(c, 300)
    // A sessão obedece ao pedido: sem item novo, deixa o arquivo como está.
    const { rodarSessao, chamadas } = sessaoQueEscreve({}, { relato: 'Nada novo.\n\nNão documentei: nada' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 1 && chamadas[0].prompt.includes('Sem item novo') && chamadas[0].prompt.includes('uns 10 linhas'), 'o pedido manda não podar sem item novo')
    assert(!c.eventos.some((e) => e.event === 'documentador-erro' || e.event === 'documentacao') && g(c.repo, ['rev-list', '--count', 'HEAD']) === '2', 'nada gravado e nenhuma recusa: arquivo intacto')
  } finally {
    c.limpar()
  }
  const c2 = montarCenario()
  try {
    baseComArmadilhas(c2, 300)
    // Item novo de 12 linhas e poda de 20: saldo -8, 6,7% (não é poda grande).
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': nLinhasLocal(292, 'item') })
    await iniciarDocumentador({ home: c2.home, emitir: c2.emitir, rodarSessao, deploy: 'autonomo' }).aoConcluir({ slug: c2.slug })
    const doc = c2.eventos.find((e) => e.event === 'documentacao')
    assert(doc && doc.commit && doc.linhas['docs/.IA/ARMADILHAS.md'].depois === 292 && !doc.podaGrande, `poda pequena grava: ${JSON.stringify(c2.eventos)}`)
  } finally {
    c2.limpar()
  }
})

await verificar('(64) 20/11: o evento dos sinais sai quando a triagem ABRE a sessão', async () => {
  const c = montarCenario()
  try {
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# x\n' })
    await iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' }).aoConcluir({ slug: c.slug })
    const e = c.eventos.find((x) => x.event === 'documentador-sessao-aberta')
    assert(e && e.slug === c.slug && e.repositorio === 'Repo' && e.sinais.some((x) => x.sinal === 'nota-pede-mudanca-na-base' && x.detalhe), `evento: ${JSON.stringify(c.eventos)}`)
    assert(c.eventos.findIndex((x) => x.event === 'documentador-sessao-aberta') < c.eventos.findIndex((x) => x.event === 'documentacao'), 'antes de a sessão gravar')
  } finally {
    c.limpar()
  }
  const c2 = montarCenario({ notas: 'Nada.' })
  try {
    const { rodarSessao } = sessaoQueEscreve({})
    await iniciarDocumentador({ home: c2.home, emitir: c2.emitir, rodarSessao, deploy: 'autonomo' }).aoConcluir({ slug: c2.slug })
    assert(!c2.eventos.some((x) => x.event === 'documentador-sessao-aberta'), 'sem sinal não há evento de sessão aberta (há o de sem sinal)')
  } finally {
    c2.limpar()
  }
})

await verificar('(65) 20/11: estourou o teto SEM escrever nada mas já tendo exposto o que decidiu → a retomada roda com esse texto; sem texto não retoma', async () => {
  const c = montarCenario()
  try {
    const prompts = []
    const rodar = async (args) => {
      prompts.push(args.prompt)
      if (prompts.length === 1) {
        args.progresso.texto = 'Decidi: o item novo é a armadilha do relógio travado com Carbon::setTestNow antes do seed; ' + 'x'.repeat(220)
        await new Promise((resolve) => args.abortController.signal.addEventListener('abort', resolve, { once: true }))
        return { resultado: 'tarde', custoUsd: 1 }
      }
      writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), '# Armadilhas\n\n## Relógio\n\nSintoma: x.\n', 'utf8')
      return { resultado: 'ok\n\nNão documentei: nada', custoUsd: 0.03 }
    }
    await iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: rodar, deploy: 'autonomo', tetoPorRepositorioMs: 80 }).aoConcluir({ slug: c.slug })
    const ret = c.eventos.find((e) => e.event === 'documentador-retomada')
    assert(prompts.length === 2 && ret && ret.semArquivos === true && /NADA foi gravado/.test(prompts[1]) && prompts[1].includes('Carbon::setTestNow') && /JÁ, antes de refinar/.test(prompts[1]), `retomada sem arquivo:\n${prompts[1]}`)
    assert(c.eventos.some((e) => e.event === 'documentacao' && e.commit && e.retomou === true), 'a retomada gravou')
  } finally {
    c.limpar()
  }
  const c2 = montarCenario()
  try {
    let n = 0
    const rodar = async (args) => {
      n++
      await new Promise((resolve) => args.abortController.signal.addEventListener('abort', resolve, { once: true }))
      return { resultado: 'tarde', custoUsd: 1 }
    }
    await iniciarDocumentador({ home: c2.home, emitir: c2.emitir, rodarSessao: rodar, deploy: 'autonomo', tetoPorRepositorioMs: 60 }).aoConcluir({ slug: c2.slug })
    assert(n === 1 && !c2.eventos.some((e) => e.event === 'documentador-retomada') && c2.eventos.some((e) => e.event === 'documentador-erro'), 'sem nada escrito nem decidido não há o que retomar (como antes)')
  } finally {
    c2.limpar()
  }
})

await verificar('(66) 20/11: limite de segurança — a poda que estoura sem gravar faz a próxima passada do mesmo repositório NESTA atividade não repetir (sem sessão, dívida no recado)', async () => {
  const c = montarCenario()
  try {
    baseComArmadilhas(c, 300)
    let n = 0
    const preso = async (args) => {
      n++
      await new Promise((resolve) => args.abortController.signal.addEventListener('abort', resolve, { once: true }))
      return { resultado: 'tarde', custoUsd: 1 }
    }
    await iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: preso, deploy: 'autonomo', tetoPorRepositorioMs: 60 }).aoConcluir({ slug: c.slug })
    assert(n === 1 && existsSync(join(c.pasta, 'observacoes', 'poda-estourou.json')), 'a primeira estourou e deixou a marca')
    // A segunda passada (outra conclusão da mesma atividade): não abre sessão.
    c.eventos.length = 0
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': nLinhasLocal(290, 'item') })
    const r = await iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' }).aoConcluir({ slug: c.slug })
    const adiada = c.eventos.find((e) => e.event === 'documentador-poda-adiada')
    assert(chamadas.length === 0 && adiada && adiada.custoUsd === 0 && r === undefined, `sem sessão: ${JSON.stringify(c.eventos)}`)
    assert(c.eventos.some((e) => e.event === 'recado-ao-chat' && e.repositorio.includes('poda adiada')) && readFileSync(join(c.pasta, 'observacoes', 'recado-ao-chat.md'), 'utf8').includes('pedido de documentação'), 'a dívida vai no recado ao chat')
  } finally {
    c.limpar()
  }
  // Base abaixo do teto: a marca não vale (não é modo poda).
  const c2 = montarCenario()
  try {
    mkdirSync(join(c2.pasta, 'observacoes'), { recursive: true })
    writeFileSync(join(c2.pasta, 'observacoes', 'poda-estourou.json'), JSON.stringify({ repositorios: { Repo: 'x' } }), 'utf8')
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# x\n' })
    await iniciarDocumentador({ home: c2.home, emitir: c2.emitir, rodarSessao, deploy: 'autonomo' }).aoConcluir({ slug: c2.slug })
    assert(chamadas.length === 1, 'base abaixo do teto: a passada segue normal')
  } finally {
    c2.limpar()
  }
})

await verificar('(67) 20/11 (rodada 13): o pedido diz que as notas chegam MEDIDAS, a ordem de trabalho (Grep na base, gravar o primeiro, o resto, redação) e a frase dos sinais olha a BASE', () => {
  const sp = systemPromptDoDocumentador({ repositorio: 'Api', prefixoIA: 'docs/.IA' })
  assert(sp.includes('chegam MEDIDAS') && sp.includes('não reabre o código') && sp.includes('Ordem de trabalho'), 'as notas já medidas: sem reconferir o código')
  const i1 = sp.indexOf('1. Grep na base'), i2 = sp.indexOf('2. Grave o PRIMEIRO item com Edit'), i3 = sp.indexOf('3. Os demais itens'), i4 = sp.indexOf('4. Só no fim')
  assert(i1 > 0 && i1 < i2 && i2 < i3 && i3 < i4, 'a ordem: Grep na base, primeiro item, demais, redação')
  assert(sp.includes('no máximo UMA por item') && sp.includes(`${LEITURAS_FORA_ANTES_DA_PRIMEIRA_ESCRITA} antes da primeira escrita`) && sp.includes(`mais ${LEITURAS_FORA_POR_ESCRITA} a cada escrita`), 'o orçamento de leitura aparece com os números exportados')
  assert(!sp.includes('Confira cada fato no código antes de escrever') && !sp.includes('Confira com Read/Grep'), 'saiu a ordem de reconferir no código')
  assert(sp.includes('GRAVE CEDO') && sp.includes('MODO PODA') && sp.includes('Não documentei: …'), 'o que já existia fica')
  const base = { slug: 's', titulo: 'T', repositorio: 'R', prefixoIA: 'docs/.IA', notas: 'n1', arquivosTocados: [], indice: '' }
  const comSinal = promptDoDocumentador({ ...base, sinais: [{ sinal: 'item-cita-arquivo-tocado', detalhe: 'ARMADILHAS.md:512' }] })
  assert(comSinal.includes('ponto de partida para olhar a BASE') && comSinal.includes('o fato quem dá é a nota') && !comSinal.includes('confira cada um no código'), 'a frase dos sinais mudou')
  assert(comSinal.includes('já foram medidas pela atividade: não reabra o código'), 'o fecho do pedido repete a ordem')
})

await verificar('(68) 20/11 (rodada 13): orçamento de leitura — base livre, N fora antes da primeira escrita, nega na N+1, +M por escrita, contagem por sessão', () => {
  const cwd = '/tmp/repo-x'
  const N = LEITURAS_FORA_ANTES_DA_PRIMEIRA_ESCRITA, M = LEITURAS_FORA_POR_ESCRITA
  const o = criarOrcamentoDeLeitura({ cwd, prefixoIA: 'docs/.IA' })
  // Leitura DENTRO da base: sempre livre, em qualquer quantidade e forma (Read, Grep com path, Grep/Glob com filtro na .IA, CLAUDE.md, AGENTS.md).
  for (let i = 0; i < 40; i++) {
    assert(o.aoLer('Read', { file_path: `${cwd}/docs/.IA/ARMADILHAS.md` }).permitido, 'Read da .IA')
    assert(o.aoLer('Read', { file_path: 'docs/.IA/README.md' }).permitido, 'Read relativo da .IA')
  }
  assert(o.aoLer('Read', { file_path: `${cwd}/CLAUDE.md` }).permitido && o.aoLer('Read', { file_path: `${cwd}/AGENTS.md` }).permitido, 'CLAUDE.md e AGENTS.md da raiz')
  assert(o.aoLer('Grep', { pattern: 'x', path: `${cwd}/docs/.IA` }).permitido && o.aoLer('Grep', { pattern: 'x', glob: 'docs/.IA/**' }).permitido && o.aoLer('Glob', { pattern: 'docs/.IA/**/*.md' }).permitido, 'Grep e Glob dentro da .IA')
  assert(o.passos().leiturasFora === 0 && o.passos().leiturasNaBase >= 80, 'a base não gasta o orçamento')
  // Fora: Read de código, Grep sem path (a raiz inteira), Glob de testes, e o CLAUDE.md de outra pasta.
  assert(o.aoLer('Read', { file_path: `${cwd}/docs/OUTRO.md` }).permitido, 'fora 1 (docs/ fora da .IA conta como fora)')
  assert(o.aoLer('Grep', { pattern: 'x' }).permitido, 'fora 2 (Grep sem path é a raiz)')
  assert(o.aoLer('Glob', { pattern: 'tests/**/*.php' }).permitido, 'fora 3')
  assert(o.aoLer('Read', { file_path: `${cwd}/../outro/CLAUDE.md` }).permitido, 'fora 4 (CLAUDE.md de outra pasta não é a base)')
  for (let i = 4; i < N; i++) assert(o.aoLer('Read', { file_path: `${cwd}/app/F${i}.php` }).permitido, `fora ${i + 1} dentro do orçamento`)
  const neg = o.aoLer('Read', { file_path: `${cwd}/app/Estoura.php` })
  assert(!neg.permitido && neg.motivo.includes(`${N} leituras`) && neg.motivo.includes('MEDIDAS') && neg.motivo.includes('primeiro item') && neg.motivo.includes('Edit'), `a leitura N+1 é negada com a mensagem: ${neg.motivo}`)
  assert(o.passos().leiturasFora === N && o.passos().recusasDoOrcamento === 1 && o.passos().escritas === 0 && o.passos().msAtePrimeiraEscrita === null, 'a recusa não conta como leitura feita')
  assert(o.aoLer('Read', { file_path: `${cwd}/docs/.IA/ARMADILHAS.md` }).permitido, 'estourado o orçamento, a base segue livre (o Edit exige ler)')
  // Depois de gravar: mais M.
  o.aoEscrever()
  for (let i = 0; i < M; i++) assert(o.aoLer('Grep', { pattern: 'y', path: `${cwd}/app` }).permitido, `+M ${i + 1}`)
  const neg2 = o.aoLer('Grep', { pattern: 'y', path: `${cwd}/app` })
  assert(!neg2.permitido && neg2.motivo.includes('próximo item') && neg2.motivo.includes(`${N + M} leituras`), 'a N+M+1 é negada de novo')
  assert(o.passos().escritas === 1 && o.passos().msAtePrimeiraEscrita >= 0 && o.passos().recusasDoOrcamento === 2, 'o rastro conta escrita, recusas e o tempo até a primeira escrita')
  // Contagem POR SESSÃO: uma sessão nova (retomada, correção) abre com o orçamento cheio.
  const outra = criarOrcamentoDeLeitura({ cwd, prefixoIA: 'docs/.IA' })
  assert(outra.aoLer('Read', { file_path: `${cwd}/app/A.php` }).permitido && outra.passos().leiturasFora === 1 && outra.passos().recusasDoOrcamento === 0, 'a outra sessão não herda a contagem')
})

await verificar('(68b) 20/11 (rodada 13): o gancho PreToolUse nega no formato do SDK, só para Read/Grep/Glob, e as opções da sessão põem o gancho, o esforço baixo e contam o Edit do canUseTool', async () => {
  const cwd = '/tmp/repo-y'
  const o = criarOrcamentoDeLeitura({ cwd, prefixoIA: 'docs/.IA', antes: 1, porEscrita: 1 })
  const hook = hookDoOrcamentoDeLeitura(o)
  assert(JSON.stringify(await hook({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: `${cwd}/a.php` } })) === '{}', 'a primeira passa')
  const negado = await hook({ hook_event_name: 'PreToolUse', tool_name: 'Grep', tool_input: { pattern: 'x' } })
  assert(negado.hookSpecificOutput?.hookEventName === 'PreToolUse' && negado.hookSpecificOutput.permissionDecision === 'deny' && negado.hookSpecificOutput.permissionDecisionReason.includes('Orçamento'), `formato do deny: ${JSON.stringify(negado)}`)
  assert(JSON.stringify(await hook({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: `${cwd}/docs/.IA/ARMADILHAS.md` } })) === '{}', 'Edit não passa pelo orçamento')
  const op = opcoesDaSessaoDeDocumentacao({ cwd, systemPrompt: 'sp', modelo: 'm', podeEscrever: (c) => c.includes('docs/.IA'), abortController: new AbortController(), orcamento: o })
  assert(op.effort === ESFORCO_DO_DOCUMENTADOR && ESFORCO_DO_DOCUMENTADOR === 'low', 'esforço baixo (o pensamento levou ~110 s de 270)')
  const m = op.hooks?.PreToolUse?.[0]
  assert(m && m.matcher === 'Read|Grep|Glob' && typeof m.hooks[0] === 'function', 'o gancho PreToolUse está nas opções')
  assert(op.allowedTools.includes('Read') && !op.allowedTools.includes('Edit') && op.permissionMode === 'default', 'Edit segue fora de allowedTools (passa pelo canUseTool)')
  const antesE = o.passos().escritas
  const recusado = await op.canUseTool('Edit', { file_path: `${cwd}/src/a.php` })
  assert(recusado.behavior === 'deny' && o.passos().escritas === antesE, 'Edit fora da base é negado e não libera leitura')
  const ok = await op.canUseTool('Edit', { file_path: `${cwd}/docs/.IA/ARMADILHAS.md` })
  assert(ok.behavior === 'allow' && o.passos().escritas === antesE + 1, 'Edit permitido conta como escrita')
  assert(JSON.stringify(await hook({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: `${cwd}/b.php` } })) === '{}', 'a escrita liberou mais uma leitura')
})

await verificar('(69) 20/11 (rodada 13): o campo `passos` sai no evento de sucesso e no documentador-erro do teto, e a sessão recebe o prefixoIA', async () => {
  const c = montarCenario()
  try {
    const vistos = []
    const rodarSessao = async (args) => {
      vistos.push(args.prefixoIA)
      const o = criarOrcamentoDeLeitura({ cwd: args.cwd, prefixoIA: args.prefixoIA })
      args.progresso.passos = () => o.passos()
      o.aoLer('Read', { file_path: join(args.cwd, 'docs/.IA/README.md') })
      o.aoLer('Read', { file_path: join(args.cwd, 'src/a.ts') })
      o.aoEscrever()
      writeFileSync(join(args.cwd, 'docs/.IA/ARMADILHAS.md'), '# Armadilhas\n\n- item\n', 'utf8')
      return { resultado: 'Não documentei: nada', custoUsd: 0.01 }
    }
    await iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' }).aoConcluir({ slug: c.slug })
    const ev = c.eventos.find((e) => e.event === 'documentacao')
    assert(vistos[0] === 'docs/.IA', `a sessão recebe o prefixoIA: ${vistos}`)
    assert(ev?.passos && ev.passos.leiturasNaBase === 1 && ev.passos.leiturasFora === 1 && ev.passos.escritas === 1 && ev.passos.recusasDoOrcamento === 0 && ev.passos.msAtePrimeiraEscrita >= 0, `passos no evento de sucesso: ${JSON.stringify(ev)}`)
  } finally {
    c.limpar()
  }
  // O teto estoura sem gravar nada: o documentador-erro agora diz o que a sessão fez.
  const c2 = montarCenario()
  try {
    const preso = async (args) => {
      const o = criarOrcamentoDeLeitura({ cwd: args.cwd, prefixoIA: args.prefixoIA, antes: 2 })
      args.progresso.passos = () => o.passos()
      for (let i = 0; i < 4; i++) o.aoLer('Read', { file_path: join(args.cwd, `src/f${i}.ts`) })
      await new Promise((resolve) => args.abortController.signal.addEventListener('abort', resolve, { once: true }))
      return { resultado: 'tarde', custoUsd: 1 }
    }
    await iniciarDocumentador({ home: c2.home, emitir: c2.emitir, rodarSessao: preso, deploy: 'autonomo', tetoPorRepositorioMs: 80 }).aoConcluir({ slug: c2.slug })
    const er = c2.eventos.find((e) => e.event === 'documentador-erro')
    assert(er?.passos && er.passos.leiturasFora === 2 && er.passos.recusasDoOrcamento === 2 && er.passos.escritas === 0 && er.passos.msAtePrimeiraEscrita === null, `passos no erro do teto: ${JSON.stringify(er)}`)
  } finally {
    c2.limpar()
  }
  assert(resumoDosPassos([]) === null && resumoDosPassos([{ texto: 'x' }]) === null, 'sem rastro, sem campo')
  const dois = resumoDosPassos([{ passos: { leiturasNaBase: 1, leiturasFora: 2, escritas: 0, recusasDoOrcamento: 1, msAtePrimeiraEscrita: null, ms: 100 } }, { passos: () => ({ leiturasNaBase: 0, leiturasFora: 1, escritas: 1, recusasDoOrcamento: 0, msAtePrimeiraEscrita: 20, ms: 50 }) }])
  assert(dois.sessoes === 2 && dois.leiturasFora === 3 && dois.escritas === 1 && dois.msAtePrimeiraEscrita === 120, `a retomada soma e conta o tempo desde a primeira: ${JSON.stringify(dois)}`)
})

await verificar('(70) 20/11 (rodada 13): a retomada mede o que a conferência recusaria agora — arquivo acima do teto que cresceu leva a seção com os três números e o evento traz problemasMedidos', async () => {
  const c = montarCenario()
  try {
    baseComArmadilhas(c, 300)
    const prompts = []
    const rodar = async (args) => {
      prompts.push(args.prompt)
      if (prompts.length === 1) {
        // Gravou o item e cresceu de 300 para 303 linhas; preso antes de podar (o teto de 80 ms aborta).
        writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), nLinhasLocal(303, 'item'), 'utf8')
        await new Promise((resolve) => args.abortController.signal.addEventListener('abort', resolve, { once: true }))
        return { resultado: 'tarde', custoUsd: 1 }
      }
      writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), nLinhasLocal(290, 'item'), 'utf8')
      return { resultado: 'Podei.\n\nNão documentei: nada', custoUsd: 0.04 }
    }
    await iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: rodar, deploy: 'autonomo', tetoPorRepositorioMs: 80 }).aoConcluir({ slug: c.slug })
    const p = prompts[1] ?? ''
    assert(p.includes('## O que a plataforma recusaria agora (medido)') && /acima do teto/.test(p), `a seção com o problema:\n${p}`)
    assert(p.includes('tinha 300 linhas no começo, tem 303 agora, tem de terminar com 299 ou menos'), `os três números:\n${p}`)
    assert(p.includes('conserte-os antes de terminar') && !p.includes('não escreva mais nada'), 'a instrução muda com problema medido')
    const ev = c.eventos.find((e) => e.event === 'documentador-retomada')
    assert(ev && ev.problemasMedidos >= 1, `o evento traz problemasMedidos: ${JSON.stringify(ev)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(71) 20/11 (rodada 13): retomada sem problema medido — pedido sem a seção, como hoje; e conferência que lança segue sem a seção', async () => {
  const c = montarCenario()
  try {
    const prompts = []
    const rodar = async (args) => {
      prompts.push(args.prompt)
      if (prompts.length === 1) {
        writeFileSync(join(args.cwd, 'docs', '.IA', 'ARMADILHAS.md'), '# Armadilhas\n\n## Item\n\nSintoma: x.\n', 'utf8')
        await new Promise((resolve) => args.abortController.signal.addEventListener('abort', resolve, { once: true }))
        return { resultado: 'tarde', custoUsd: 1 }
      }
      return { resultado: 'Completo.\n\nNão documentei: nada', custoUsd: 0.01 }
    }
    await iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: rodar, deploy: 'autonomo', tetoPorRepositorioMs: 80 }).aoConcluir({ slug: c.slug })
    assert(!prompts[1].includes('O que a plataforma recusaria agora') && prompts[1].includes('não escreva mais nada'), 'sem problema, sem a seção e com a instrução de sempre')
    assert(c.eventos.find((e) => e.event === 'documentador-retomada')?.problemasMedidos === 0, 'problemasMedidos 0')
  } finally {
    c.limpar()
  }
  const medir = () => ({ mudados: ['docs/.IA/ARMADILHAS.md'], fora: [] })
  const lanca = problemasDaRetomada({
    conferir: () => {
      throw new Error('estado parcial')
    },
    medir,
    prefixoIA: 'docs/.IA',
    lerAntes: () => null,
    lerDepois: () => null
  })
  assert(lanca.problemas.length === 0 && lanca.tamanhos.length === 0, 'conferência que lança: sem seção')
  const semMedir = problemasDaRetomada({
    conferir: () => ['x'],
    medir: () => {
      throw new Error('git')
    },
    prefixoIA: 'docs/.IA',
    lerAntes: () => null,
    lerDepois: () => null
  })
  assert(semMedir.problemas.length === 0, 'medição que lança: sem seção')
  assert(systemPromptDoDocumentador({ repositorio: 'R', prefixoIA: 'docs/.IA' }).includes('Linha em branco antes de cada título'), 'o system prompt manda linha em branco antes dos títulos')
})

await verificar('(72) 21/11 A8: atividade que só tocou a base de conhecimento não abre sessão por sinal nenhum; arquivo da base não conta como "tocado que a base cita"', async () => {
  const base = { repositorio: 'Repo', repositorios: ['Repo'], notas: 'Nada a registrar.', base: '# Armadilhas\n\nVeja docs/.IA/ARMADILHAS.md e docs/.IA/README.md e o CLAUDE.md.\n' }
  // (1) a base cita o próprio arquivo tocado: autorreferente, não é sinal.
  let r = sinaisDeQueHaAlgoAAprender({ ...base, arquivosTocados: ['Repo/docs/.IA/ARMADILHAS.md', 'src/Servico/Exemplo.ts'] })
  assert(!r.sinais.some((x) => x.sinal === 'base-cita-arquivo-tocado'), `ARMADILHAS.md tocado não é "arquivo que a base cita": ${JSON.stringify(r)}`)
  // O código tocado que a base cita segue valendo, mesmo ao lado de um arquivo da base.
  r = sinaisDeQueHaAlgoAAprender({ ...base, base: 'Cuidado com `src/Servico/Exemplo.ts`.', arquivosTocados: ['docs/.IA/ARMADILHAS.md', 'src/Servico/Exemplo.ts'] })
  assert(nomesDoSinal(r) === 'base-cita-arquivo-tocado', `código citado continua sinal: ${JSON.stringify(r)}`)
  // (2) tudo o que a atividade tocou é da base: nenhum sinal (nem o da nota) e o motivo diz por quê.
  r = sinaisDeQueHaAlgoAAprender({ ...base, notas: 'docs/.IA/ARMADILHAS.md:12 deixou de ser verdade. Corrija.', arquivosTocados: ['Repo/docs/.IA/ARMADILHAS.md', 'docs/.IA/README.md', 'CLAUDE.md'] })
  assert(r.sinais.length === 0 && /já é a mudança da base de conhecimento/.test(r.motivo) && r.procurados.length === SINAIS_PROCURADOS.length, `só base: ${JSON.stringify(r)}`)
  r = sinaisDeQueHaAlgoAAprender({ ...base, arquivosTocados: ['AGENTS.md'], fasesDoRepositorio: [{ tentativa: 2 }] })
  assert(r.sinais.length === 0 && r.motivo, 'AGENTS.md também é base, até com fase reexecutada')
  // Um arquivo de código junto e a regra não vale; sem arquivo nenhum tocado também não (nada a concluir).
  r = sinaisDeQueHaAlgoAAprender({ ...base, arquivosTocados: ['CLAUDE.md', 'package.json'] })
  assert(nomesDoSinal(r) === 'comando-ou-ambiente-mudou' && !r.motivo, `com código junto a triagem segue: ${JSON.stringify(r)}`)
  assert(!sinaisDeQueHaAlgoAAprender({ ...base, arquivosTocados: [] }).motivo, 'sem arquivo tocado, o motivo especial não aparece')
  // docs/ fora da .IA (base da verdade) não é base de conhecimento.
  assert(!sinaisDeQueHaAlgoAAprender({ ...base, arquivosTocados: ['docs/produto/visao.md'] }).motivo, 'docs/ fora da .IA não conta')
  // (3) nota que NEGA a mudança não é pedido; a que pede segue sendo.
  for (const nota of ['Esta atividade JÁ É a poda do docs/.IA/ARMADILHAS.md: não reescreva nem volte a podar.', 'ARMADILHAS.md, item 3: corrija, e não mexa no resto.']) {
    assert(!notaPedeMudancaNaBase(nota), `a nota nega: ${nota}`)
  }
  for (const nota of ['docs/.IA/ARMADILHAS.md:488 deixou de ser verdade. Reescreva.', 'ARMADILHAS.md, item "Rota": corrija a frase', 'Nada a mexer em CLAUDE.md.\nCLAUDE.md, regra "Tabela nova": acrescentar a exceção']) {
    assert(notaPedeMudancaNaBase(nota), `a nota pede: ${nota}`)
  }
  // 24/11: as três linhas da nota real da Ctrle7Web (cada uma sozinha) pedem; a linha que nomeia a base sem pedido nenhum, não.
  for (const nota of [
    'docs/.IA/decisoes/2026-09-26-post-sem-resposta-reconcilia-antes-de-repetir.md:115 diz "hora de parede de OS3_FUSO". Desde 24/11 o fuso vem da sessão (fuso do estoque do usuário no Ctrl-e, padrão America/Sao_Paulo), decisão Ctrle7Api docs/decisoes/2026-11-24-fuso-vem-da-sessao-do-ctrle.md. Como é registro de decisão, aponte a origem atual pelo padrão da base (nota ou status), sem reescrever o registro.',
    'A conexão ctrle da Api usa só DB_USERNAME/DB_PASSWORD (as CTRLE_DB_* saíram em 24/11). Se a .IA do Web citar CTRLE_DB_*, corrija.',
    'Pendência p-1 (nit): o CLAUDE.md do Web pede Co-Authored-By no commit, mas o hook de commit recusa mensagem com assinatura de agente. Resolva a contradição no CLAUDE.md, alinhando a regra com o hook.'
  ]) assert(notaPedeMudancaNaBase(nota), `a nota pede: ${nota}`)
  // 24/11 (revisão): relato, "nada a fazer" e pedido para outro arquivo não abrem sessão paga.
  for (const nota of [
    'A .IA do Web já está atualizada (fase 3), nada a fazer.',
    'O CLAUDE.md já foi alinhado com o hook na fase 2.',
    'A Api sobe em 127.0.0.1:8000, como o CLAUDE.md descreve.',
    'Às 14:30 conferi o CLAUDE.md: segue certo.',
    'O ARMADILHAS.md não precisa mudar; o C7 foi removido do escopo.',
    'CLAUDE.md: nada a mudar, a regra já está atualizada.',
    'Ctrle7Web: atualize o README; a .IA fica como está.'
  ]) assert(!notaPedeMudancaNaBase(nota), `a nota não pede: ${nota}`)
  assert(!notaPedeMudancaNaBase('O CLAUDE.md descreve o fluxo de commit da Api e o da Web.'), 'nomear a base sem pedido nenhum não é pedido')
  assert(nomesDoSinal(sinaisDeQueHaAlgoAAprender({ ...base, notas: 'Esta atividade JÁ É a poda do docs/.IA/ARMADILHAS.md: não reescreva nem volte a podar.', arquivosTocados: ['src/x.ts'] })) === '', 'a nota que nega não abre sessão')
})

await verificar('(73) 21/11 A8: ponta a ponta — atividade só na base: sem sessão, evento "sem sinal" com o motivo novo, custo zero', async () => {
  const c = montarCenario({ arquivosTocados: ['docs/.IA/ARMADILHAS.md', 'docs/.IA/README.md', 'CLAUDE.md'], notas: 'docs/.IA/ARMADILHAS.md:3 deixou de ser verdade. Corrija.' })
  try {
    writeFileSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md'), '# Armadilhas\n\nVeja docs/.IA/README.md.\n', 'utf8')
    g(c.repo, ['add', '.'])
    g(c.repo, ['commit', '-q', '-m', 'armadilhas'])
    g(c.repo, ['push', '-q', 'origin', c.base])
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# x\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const e = c.eventos.find((x) => x.event === 'documentador-sem-sinal')
    assert(chamadas.length === 0 && e && e.custoUsd === 0 && /já é a mudança da base de conhecimento deste repositório/.test(e.motivo), `sem sessão e com o motivo: ${JSON.stringify(c.eventos)}`)
  } finally {
    c.limpar()
  }
})


// ---------------------------------------------------------------------------------------------------------------------
// 15/12 (auditoria da documentação da Reforma Tributária): a guarda do ponteiro, a falha que vira pendência, a dívida e a nota da verdade
// ---------------------------------------------------------------------------------------------------------------------

/** A base da verdade DENTRO da `.IA`, fora do git, com o índice em tabela (como Core, Ctrle e CoreFront da Reforma). */
function comVerdadeNaIA(c) {
  const v = join(c.repo, 'docs', '.IA', 'verdade')
  mkdirSync(join(v, 'produto'), { recursive: true })
  mkdirSync(join(v, 'decisoes'), { recursive: true })
  writeFileSync(join(v, 'README.md'), '# Base da verdade\n\n| Página | Para quê |\n|---|---|\n| `produto/ibs-cbs.md` | o cálculo |\n', 'utf8')
  writeFileSync(join(v, 'produto', 'ibs-cbs.md'), 'Status: aceita\n\nO cálculo.\n', 'utf8')
  writeFileSync(join(v, 'decisoes', '2026-12-04-calculadora.md'), '# Calculadora\n\nStatus: aceita\n\nTexto.\n', 'utf8')
  tirarIADoGit(c)
  return v
}

/** Põe o projeto `lab` no contrato das tasks e diz que a atividade do cenário é dele. Devolve quem lista as tasks. */
async function comTasks(c, extra = {}) {
  const T = await import(url('ponte/tasks.mjs'))
  const { pastaDaMemoria } = await import(url('ponte/memoria-do-projeto.mjs'))
  writeFileSync(join(c.pasta, 'atividade.json'), JSON.stringify({ slug: c.slug, titulo: 'Busca de peça', projeto: 'lab', ...extra }), 'utf8')
  mkdirSync(join(c.home, 'mikoshi-web'), { recursive: true })
  writeFileSync(join(c.home, 'mikoshi-web', 'projetos.json'), JSON.stringify([{ apelido: 'lab', pasta: '/proj/lab', nome: 'Lab' }]), 'utf8')
  mkdirSync(pastaDaMemoria(c.home, '/proj/lab'), { recursive: true })
  assert(T.reindexar({ home: c.home, apelido: 'lab' }).ok && T.tasksAtivas({ home: c.home, apelido: 'lab' }), 'o projeto entra no contrato das tasks')
  return () => T.listarTasks({ home: c.home, apelido: 'lab' }).tasks
}

await verificar('(70) 15/12 (22675 e 22654): página NOVA da base da verdade, posta no índice a partir de `verdade/`, é gravada; antes a plataforma desfazia tudo', async () => {
  const c = montarCenario()
  try {
    const v = comVerdadeNaIA(c)
    const indice = readFileSync(join(v, 'README.md'), 'utf8')
    const { rodarSessao, chamadas } = sessaoQueEscreve({
      // a página nova cita a decisão e a vizinha a partir de `verdade/`, como as páginas reais da Reforma
      'docs/.IA/verdade/produto/vitem-servico.md': 'Status: aceita\n\nItem de serviço não tem vItem. Ver `decisoes/2026-12-04-calculadora.md` e `produto/ibs-cbs.md`.\n',
      'docs/.IA/verdade/README.md': indice + '| `produto/vitem-servico.md` | item de serviço |\n',
      'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n## movdevolucao grava 0\nSintoma: 0 em vez de NULL.\n'
    })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 1 && !c.eventos.some((e) => e.event === 'documentador-erro'), `uma sessão só, sem recusa: ${JSON.stringify(c.eventos.filter((e) => e.event === 'documentador-erro'))}`)
    assert(existsSync(join(v, 'produto', 'vitem-servico.md')) && readFileSync(join(v, 'README.md'), 'utf8').includes('`produto/vitem-servico.md`') && existsSync(join(c.repo, 'docs', '.IA', 'ARMADILHAS.md')), 'a página, a linha do índice e a armadilha ficaram no clone')
    assert(!existsSync(join(c.pasta, 'observacoes', 'documentacao-pendente.md')), 'nada foi para a pasta de recusados')
    assert(chamadas[0].systemPrompt.includes('`docs/.IA/verdade/`'), 'a sessão soube que a verdade mora na .IA')
  } finally {
    c.limpar()
  }
})

await verificar('(71) 15/12: ponteiro quebrado de verdade continua recusado, e o pedido de correção não manda mais tirar a citação', async () => {
  const c = montarCenario()
  try {
    const v = comVerdadeNaIA(c)
    const indice = readFileSync(join(v, 'README.md'), 'utf8')
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/verdade/README.md': indice + '| `produto/nao-existe.md` | página que ninguém escreveu |\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const erro = c.eventos.find((e) => e.event === 'documentador-erro')
    assert(chamadas.length === 2 && erro && erro.problemas?.[0]?.includes('`produto/nao-existe.md`'), `recusado depois da segunda sessão: ${JSON.stringify(c.eventos)}`)
    assert(chamadas[1].prompt.includes('Não tire do índice') && !/ou tire a citação/.test(chamadas[1].prompt), 'o pedido de correção diz onde procurou e não manda tirar a citação')
    assert(readFileSync(join(v, 'README.md'), 'utf8') === indice, 'o índice voltou ao que era')
  } finally {
    c.limpar()
  }
})

await verificar('(72) 15/12: a documentação que não foi gravada vira pendência do projeto, uma vez só por atividade e repositório; teste e fora do contrato, não', async () => {
  const c = montarCenario()
  try {
    const tasks = await comTasks(c)
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': nLinhas(300) })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo', agora: () => new Date('2026-12-15T12:00:00Z') })
    await d.aoConcluir({ slug: c.slug })
    const ev = c.eventos.find((e) => e.event === 'documentador-pendencia')
    const t = tasks()
    assert(c.eventos.some((e) => e.event === 'documentador-erro') && ev && ev.registrada === true && ev.repositorio === 'Repo' && JSON.stringify(ev.ids) === '["P1"]', `evento da pendência: ${JSON.stringify(c.eventos.filter((e) => /documentador-(erro|pendencia)/.test(e.event)))}`)
    assert(t.length === 1 && t[0].status === 'pendencia' && t[0].titulo === 'Documentar Repo: o documentador falhou em "Busca de peça"' && t[0].origem.ref === c.slug, `a pendência: ${JSON.stringify(t)}`)
    assert(t[0].pedido.includes('nível: corrige') && t[0].pedido.includes('passou do teto') && t[0].pedido.includes('observacoes/para-documentar.md') && t[0].pedido.includes('observacoes/documentacao-pendente.md') && t[0].pedido.includes('atividade de documentação'), `o pedido diz o que falhou e onde está: ${t[0].pedido}`)
    const marca = JSON.parse(readFileSync(join(c.pasta, 'observacoes', 'documentacao-falhou.json'), 'utf8'))
    assert(marca.Repo?.ids?.[0] === 'P1' && marca.Repo.em === '2026-12-15T12:00:00.000Z', `a marca: ${JSON.stringify(marca)}`)
    await d.aoConcluir({ slug: c.slug })
    assert(tasks().length === 1, 'a segunda falha da mesma atividade no mesmo repositório não cria outra pendência')
  } finally {
    c.limpar()
  }
  const teste = montarCenario()
  try {
    const tasks = await comTasks(teste, { teste: true })
    const d = iniciarDocumentador({ home: teste.home, emitir: teste.emitir, rodarSessao: sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': nLinhas(300) }).rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: teste.slug })
    assert(teste.eventos.some((e) => e.event === 'documentador-pulou' && /rodada de teste/.test(e.motivo)) && tasks().length === 0 && !teste.eventos.some((e) => e.event === 'documentador-pendencia'), `rodada de teste: a passada nem roda e nada vai para a lista de verdade do projeto: ${JSON.stringify(teste.eventos.map((e) => e.event))}`)
  } finally {
    teste.limpar()
  }
  const fora = montarCenario()
  try {
    const d = iniciarDocumentador({ home: fora.home, emitir: fora.emitir, rodarSessao: sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': nLinhas(300) }).rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: fora.slug })
    assert(fora.eventos.some((e) => e.event === 'documentador-erro') && fora.eventos.some((e) => e.event === 'aviso' && e.tipo === 'documentacao-falhou') && !existsSync(join(fora.home, 'tasks')) && !existsSync(join(fora.pasta, 'observacoes', 'documentacao-falhou.json')), 'fora do contrato das tasks fica o aviso de sempre, sem pendência e sem marca')
  } finally {
    fora.limpar()
  }
})

await verificar('(73) 15/12: clone sujo também é documentação não gravada: vira pendência', async () => {
  const c = montarCenario()
  try {
    const tasks = await comTasks(c)
    writeFileSync(join(c.repo, 'src', 'a.ts'), 'export const a = 2\n', 'utf8')
    const { rodarSessao, chamadas } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# x\n' })
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const t = tasks()
    assert(chamadas.length === 0 && c.eventos.some((e) => e.event === 'documentador-pulou') && t.length === 1 && t[0].titulo.startsWith('Documentar Repo:'), `pulou e registrou: ${JSON.stringify(c.eventos.map((e) => e.event))} ${JSON.stringify(t)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(74) 15/12 (22577 e 22653): dívida COM nota abre sessão mesmo sem sinal, e o pedido diz que o merge chegou; dívida sem nota segue a triagem', async () => {
  const c = montarCenario({ notas: 'Nada desta atividade muda a base.' })
  try {
    const sha = criarBranchDaAtividade(c)
    // nota de regra de negócio, sem nenhum sinal da triagem (não nomeia a base, não fala de armadilha, a base não cita o arquivo)
    const antiga = dividaAntiga(c, 'lab-2026-11-10-divida', sha)
    const cab = JSON.parse(/```json\n([\s\S]*?)```/.exec(readFileSync(join(antiga, 'observacoes', 'para-documentar.md'), 'utf8'))[1])
    writeFileSync(join(antiga, 'observacoes', 'para-documentar.md'), `# Para documentar\n\n## Notas da Arquiteta\n\nRegra nova: a linha do total líquido só sai quando há desconto. Documente só depois do merge desta branch.\n\n\`\`\`json\n${JSON.stringify(cab)}\n\`\`\`\n`, 'utf8')
    g(c.repo, ['merge', '-q', '--ff-only', 'feat/x'])
    g(c.repo, ['push', '-q', 'origin', c.base])
    const { rodarSessao, chamadas } = sessaoQueEscreve({})
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const daDivida = chamadas.filter((x) => x.prompt.includes('lab-2026-11-10-divida'))
    assert(daDivida.length === 1, `a dívida com nota abriu UMA sessão: ${JSON.stringify(c.eventos.map((e) => [e.event, e.slug, e.motivo]))}`)
    assert(daDivida[0].prompt.includes('## Esta é a passada DEVIDA') && daDivida[0].prompt.includes('vale agora') && daDivida[0].prompt.includes('divida-com-nota'), 'o pedido diz que o merge chegou e por que a sessão abriu')
    const paga = c.eventos.find((e) => e.event === 'documentador-divida-paga')
    assert(paga && paga.resultado === 'nada' && paga.semSessao !== true && lerDividasDe(antiga)[0].paga === true, `paga por uma sessão que rodou: ${JSON.stringify(paga)}`)
    assert(chamadas.length === 1 && c.eventos.some((e) => e.event === 'documentador-sem-sinal' && e.slug === c.slug), 'a atividade de agora, sem sinal, continua sem sessão')
  } finally {
    c.limpar()
  }
  const semNota = montarCenario({ notas: 'Nada desta atividade muda a base.' })
  try {
    const sha = criarBranchDaAtividade(semNota)
    const antiga = dividaAntiga(semNota, 'lab-2026-11-10-vazia', sha)
    const cab = JSON.parse(/```json\n([\s\S]*?)```/.exec(readFileSync(join(antiga, 'observacoes', 'para-documentar.md'), 'utf8'))[1])
    writeFileSync(join(antiga, 'observacoes', 'para-documentar.md'), `# Para documentar\n\n## Notas da Arquiteta\n\n(a Arquiteta não deixou notas)\n\n\`\`\`json\n${JSON.stringify(cab)}\n\`\`\`\n`, 'utf8')
    g(semNota.repo, ['merge', '-q', '--ff-only', 'feat/x'])
    g(semNota.repo, ['push', '-q', 'origin', semNota.base])
    const { rodarSessao, chamadas } = sessaoQueEscreve({})
    const d = iniciarDocumentador({ home: semNota.home, emitir: semNota.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: semNota.slug })
    const paga = semNota.eventos.find((e) => e.event === 'documentador-divida-paga')
    assert(chamadas.length === 0 && paga && paga.semSessao === true && lerDividasDe(antiga)[0].paga === true, `sem nota não há o que ler: paga sem sessão, e o evento diz: ${JSON.stringify(paga)}`)
  } finally {
    semNota.limpar()
  }
})

await verificar('(75) 15/12 (22619): a nota para a base da verdade (campo `documentacao`) chega ao documentador só onde a verdade é dele, e abre a sessão', async () => {
  const NOTA = 'Decisão: nada muda na .IA.'
  const DA_VERDADE = 'Base da verdade do Repo. Vale registrar: o total líquido soma só os itens de produto.'
  const arquivo = `${NOTA}\n\n${TITULO_DA_NOTA_DA_VERDADE}\n\n${DA_VERDADE}`
  // puras
  const partes = separarNotaDaVerdade(`## Notas da Arquiteta\n\n${arquivo}`)
  assert(partes.notas === `## Notas da Arquiteta\n\n${NOTA}` && partes.daVerdade === DA_VERDADE, `separa: ${JSON.stringify(partes)}`)
  assert(separarNotaDaVerdade('só notas').daVerdade === '' && separarNotaDaVerdade('só notas').notas === 'só notas' && separarNotaDaVerdade(undefined).notas === '', 'sem a seção: tudo é nota')
  assert(temNota('## Notas da Arquiteta\n\nalgo') && !temNota('## Notas da Arquiteta\n\n(a Arquiteta não deixou notas)') && !temNota('') && !temNota('## Notas da Arquiteta\n'), 'temNota: o título e o aviso de vazio não contam')
  assert(repositoriosCitadosNoArquivo(`Api: mudou a rota.\n\n${TITULO_DA_NOTA_DA_VERDADE}\n\nWeb: regra nova.`, ['Api', 'Web', 'Mobile']).join() === 'Api,Web', 'a nota da verdade SOMA repositório aos citados')
  assert(repositoriosCitadosNoArquivo(`mudou a rota.\n\n${TITULO_DA_NOTA_DA_VERDADE}\n\nWeb: regra nova.`, ['Api', 'Web']).length === 0, 'sozinha ela não faz pular ninguém: sem nome nas outras notas, todos entram')
  const sinal = sinaisDeQueHaAlgoAAprender({ repositorio: 'Repo', notas: NOTA, arquivosTocados: ['src/a.ts'], base: '', notaDaVerdade: DA_VERDADE })
  assert(nomesDoSinal(sinal) === 'nota-para-a-base-da-verdade' && sinaisDeQueHaAlgoAAprender({ repositorio: 'Repo', notas: NOTA, arquivosTocados: ['src/a.ts'], base: '' }).sinais.length === 0 && SINAIS_PROCURADOS.includes('nota-para-a-base-da-verdade'), `o sinal: ${JSON.stringify(sinal)}`)
  const pedido = promptDoDocumentador({ slug: 's', titulo: 't', repositorio: 'Repo', prefixoIA: 'docs/.IA', notas: NOTA, arquivosTocados: [], indice: '', notaDaVerdade: DA_VERDADE })
  assert(pedido.includes(TITULO_DA_NOTA_DA_VERDADE) && pedido.includes(DA_VERDADE) && pedido.includes('`docs/.IA/verdade/`') && !promptDoDocumentador({ slug: 's', titulo: 't', repositorio: 'Repo', prefixoIA: 'docs/.IA', notas: NOTA, arquivosTocados: [], indice: '' }).includes(TITULO_DA_NOTA_DA_VERDADE), 'o pedido só traz a seção quando há nota')
  assert(!promptDoDocumentador({ slug: 's', titulo: 't', repositorio: 'Repo', prefixoIA: 'docs/.IA', notas: '', arquivosTocados: [], indice: '' }).includes('decida pelo diff'), 'sem nota o pedido não promete mais um diff que a sessão não tem')
  // ponta a ponta: com a verdade na .IA a nota abre a sessão e vai no pedido
  const c = montarCenario({ notas: arquivo })
  try {
    comVerdadeNaIA(c)
    const { rodarSessao, chamadas } = sessaoQueEscreve({})
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    const aberta = c.eventos.find((e) => e.event === 'documentador-sessao-aberta')
    assert(chamadas.length === 1 && aberta?.sinais.map((x) => x.sinal).join() === 'nota-para-a-base-da-verdade', `abriu pelo sinal da nota: ${JSON.stringify(c.eventos.map((e) => [e.event, e.motivo]))}`)
    assert(chamadas[0].prompt.includes(DA_VERDADE) && chamadas[0].prompt.includes(TITULO_DA_NOTA_DA_VERDADE), 'a nota da verdade está no pedido')
  } finally {
    c.limpar()
  }
  // onde a verdade entra antes do merge (sem `verdade/` na .IA), a nota não chega aqui: quem a leu foi o agente de lá
  const outro = montarCenario({ notas: arquivo })
  try {
    const { rodarSessao, chamadas } = sessaoQueEscreve({})
    const d = iniciarDocumentador({ home: outro.home, emitir: outro.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: outro.slug })
    assert(chamadas.length === 0 && outro.eventos.some((e) => e.event === 'documentador-sem-sinal'), `sem a verdade na .IA a nota não abre sessão: ${JSON.stringify(outro.eventos.map((e) => [e.event, e.motivo]))}`)
  } finally {
    outro.limpar()
  }
})

// ---------------------------------------------------------------------------------------------------------------------------------
// Marco 2: a ponte DENTRO da instância do executor (MIKOSHI_EXECUTOR) e o pós-fechamento, na VPS
// ---------------------------------------------------------------------------------------------------------------------------------

/** Põe o projeto `lab` no contrato das tasks (como no caso 27b): é o que deixa `registrarSobras` valer. */
async function projetoNoContratoDasTasks(c) {
  const T = await import(url('ponte/tasks.mjs'))
  const { pastaDaMemoria } = await import(url('ponte/memoria-do-projeto.mjs'))
  mkdirSync(join(c.home, 'mikoshi-web'), { recursive: true })
  writeFileSync(join(c.home, 'mikoshi-web', 'projetos.json'), JSON.stringify([{ apelido: 'lab', pasta: '/proj/lab', nome: 'Lab' }]), 'utf8')
  mkdirSync(pastaDaMemoria(c.home, '/proj/lab'), { recursive: true })
  assert(T.reindexar({ home: c.home, apelido: 'lab' }).ok && T.tasksAtivas({ home: c.home, apelido: 'lab' }), 'o projeto entra no contrato das tasks')
  return T
}

const RELATO_COM_LICOES = '## Arquivos\n- docs/.IA/ARMADILHAS.md: entrou 1\n\n## Lições para a Mikoshi\n- a QA não lê o log do seeder\n- prova por tela precisa do preview de pé\n\n## Recado ao chat\n- pendência de base da verdade: contrato do 409\n\nNão documentei: nada'

await verificar('(76) marco 2: com MIKOSHI_EXECUTOR as lições ficam em observacoes/licoes.md da atividade e o recado e as sobras NÃO são entregues nem registradas; sem a variável, tudo como antes', async () => {
  const c = montarCenario()
  const antes = process.env.MIKOSHI_EXECUTOR
  try {
    const T = await projetoNoContratoDasTasks(c)
    const p = prepararRecado(c)
    const subidas = []
    const abrirComRelato = () => iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- o seeder exige APP_KEY\n' }, { relato: RELATO_COM_LICOES }).rodarSessao, deploy: 'autonomo', pastaDasConversas: p.conversas, subirChat: (a) => (subidas.push(a), true), agora: () => new Date('2026-11-15T12:00:00Z') })
    process.env.MIKOSHI_EXECUTOR = 'notebook'
    await abrirComRelato().aoConcluir({ slug: c.slug })
    const licoes = readFileSync(join(c.pasta, 'observacoes', 'licoes.md'), 'utf8').trim().split('\n')
    assert(licoes.length === 2 && /^- \d{4}-\d{2}-\d{2} · busca-de-peca · Repo: a QA não lê o log do seeder$/.test(licoes[0]), `lições na pasta da atividade:\n${licoes.join('\n')}`)
    assert(!existsSync(join(c.home, 'regua')), 'a régua da VPS não é tocada dentro da instância')
    assert(p.fila().length === 0 && subidas.length === 0 && !existsSync(join(c.pasta, 'observacoes', 'recado-entregue.json')), 'nada entregue ao chat do projeto')
    assert(!existsSync(join(c.pasta, 'observacoes', 'pendencias-registradas.json')) && T.listarTasks({ home: c.home, apelido: 'lab' }).tasks.length === 0, 'nenhuma sobra registrada (mesmo com o projeto no contrato das tasks)')
    assert(existsSync(join(c.pasta, 'observacoes', 'recado-ao-chat.md')) && existsSync(join(c.pasta, 'pendencias.json')), 'o texto do recado e as pendências seguem na pasta')
    const ev = c.eventos.find((e) => e.event === 'recado-ao-projeto')
    assert(ev && ev.enfileirado === false && /instância/.test(ev.motivo), `evento: ${JSON.stringify(ev)}`)
    // De novo: a mesma lição não duplica no arquivo da atividade.
    await abrirComRelato().aoConcluir({ slug: c.slug })
    assert(readFileSync(join(c.pasta, 'observacoes', 'licoes.md'), 'utf8').trim().split('\n').length === 2, 'a lição não duplica')
    // A falha da documentação de fundo também não registra pendência lá dentro.
    c.eventos.length = 0
    const quebra = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: async () => { throw new Error('sessão caiu') }, deploy: 'autonomo', pastaDasConversas: p.conversas, subirChat: () => true })
    writeFileSync(join(c.repo, 'src', 'a.ts'), 'export const a = 2\n', 'utf8')
    g(c.repo, ['add', '.'])
    g(c.repo, ['commit', '-q', '-m', 'muda'])
    await quebra.aoConcluir({ slug: c.slug })
    assert(T.listarTasks({ home: c.home, apelido: 'lab' }).tasks.length === 0, 'a falha da documentação não vira pendência na instância')

    // SEM a variável: o caminho de sempre (régua, chat do projeto, marca de entrega).
    delete process.env.MIKOSHI_EXECUTOR
    const c2 = montarCenario()
    try {
      const p2 = prepararRecado(c2)
      const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- o seeder exige APP_KEY\n' }, { relato: RELATO_COM_LICOES })
      const d = iniciarDocumentador({ home: c2.home, emitir: c2.emitir, rodarSessao, deploy: 'autonomo', pastaDasConversas: p2.conversas, subirChat: () => true, agora: () => new Date('2026-11-15T12:00:00Z') })
      await d.aoConcluir({ slug: c2.slug })
      assert(readFileSync(join(c2.home, 'regua', 'licoes', 'geral.md'), 'utf8').trim().split('\n').length === 2 && !existsSync(join(c2.pasta, 'observacoes', 'licoes.md')), 'sem a variável as lições vão para a régua')
      assert(p2.fila().length === 1 && existsSync(join(c2.pasta, 'observacoes', 'recado-entregue.json')), 'sem a variável o recado vai ao chat do projeto')
    } finally {
      c2.limpar()
    }
  } finally {
    if (antes === undefined) delete process.env.MIKOSHI_EXECUTOR
    else process.env.MIKOSHI_EXECUTOR = antes
    c.limpar()
  }
})

await verificar('(77) marco 2: pos-fechamento registra as pendências, leva as lições à régua e entrega o recado; rodar duas vezes não duplica nada', async () => {
  const c = montarCenario()
  const antes = process.env.MIKOSHI_EXECUTOR
  try {
    const T = await projetoNoContratoDasTasks(c)
    const { posFechamento } = await import(url('ponte/pos-fechamento.mjs'))
    prepararRecado(c)
    const conversas = join(c.home, 'mikoshi-ponte', 'conversas')
    mkdirSync(join(conversas, 'lab'), { recursive: true })
    // 1) o que a ponte da instância deixa na pasta
    process.env.MIKOSHI_EXECUTOR = 'notebook'
    const { rodarSessao } = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# Armadilhas\n\n- o seeder exige APP_KEY\n' }, { relato: RELATO_COM_LICOES })
    await iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo', pastaDasConversas: conversas, subirChat: () => true }).aoConcluir({ slug: c.slug })
    delete process.env.MIKOSHI_EXECUTOR
    assert(!existsSync(join(conversas, 'lab', 'entrada.jsonl')) && !existsSync(join(c.home, 'regua')), 'antes do pós-fechamento nada saiu da pasta')
    // 2) o pós-fechamento, na VPS
    const subidas = []
    const opcoes = { raiz: c.home, slug: c.slug, subirChat: (a) => (subidas.push(a), true), agora: () => new Date('2026-12-18T12:00:00Z') }
    const r1 = await posFechamento(opcoes)
    assert(r1.ok === true && JSON.stringify(r1.registradas) === '["P1"]' && r1.licoes === 2 && r1.recado === true && r1.erro === undefined, `1ª rodada: ${JSON.stringify(r1)}`)
    const tasks = () => T.listarTasks({ home: c.home, apelido: 'lab' }).tasks
    assert(tasks().length === 1 && tasks()[0].titulo === 'Doc do CEP' && tasks()[0].status === 'pendencia', `a pendência: ${JSON.stringify(tasks())}`)
    assert(readFileSync(join(c.home, 'regua', 'licoes', 'geral.md'), 'utf8').trim().split('\n').length === 2, 'as lições entraram na régua')
    const fila = existsSync(join(conversas, 'lab', 'entrada.jsonl')) ? readFileSync(join(conversas, 'lab', 'entrada.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
    assert(fila.length === 1 && fila[0].origem === 'acompanhamento' && fila[0].texto.includes('Recado da atividade') && !fila[0].texto.includes('Sobras da atividade') && subidas.join() === 'lab', `o recado vai ao chat, sem as sobras (já registradas): ${JSON.stringify(fila)} ${subidas}`)
    // 3) a segunda rodada não repete nada
    const r2 = await posFechamento(opcoes)
    assert(r2.ok === true && r2.registradas.length === 0 && r2.licoes === 0 && r2.recado === false, `2ª rodada: ${JSON.stringify(r2)}`)
    assert(tasks().length === 1 && readFileSync(join(c.home, 'regua', 'licoes', 'geral.md'), 'utf8').trim().split('\n').length === 2 && readFileSync(join(conversas, 'lab', 'entrada.jsonl'), 'utf8').trim().split('\n').length === 1 && subidas.length === 1, 'nada duplicou')
  } finally {
    if (antes === undefined) delete process.env.MIKOSHI_EXECUTOR
    else process.env.MIKOSHI_EXECUTOR = antes
    c.limpar()
  }
})

await verificar('(78) marco 2: pos-fechamento sem chat registra as sobras uma vez; ia-em-conflito.md vira UMA pendência; falhas viram {ok:false} e saída diferente de zero na linha de comando', async () => {
  const c = montarCenario()
  try {
    const T = await projetoNoContratoDasTasks(c)
    const { posFechamento } = await import(url('ponte/pos-fechamento.mjs'))
    prepararRecado(c, { recado: false, conversa: false })
    writeFileSync(join(c.pasta, 'observacoes', 'ia-em-conflito.md'), '# Arquivos em conflito\n\n- docs/.IA/ARMADILHAS.md\n- CLAUDE.md\n', 'utf8')
    const opcoes = { raiz: c.home, slug: c.slug, subirChat: () => true, agora: () => new Date('2026-12-18T12:00:00Z') }
    const r1 = await posFechamento(opcoes)
    assert(r1.ok === true && JSON.stringify(r1.registradas) === '["P1","P2"]' && r1.licoes === 0 && r1.recado === false, `1ª rodada: ${JSON.stringify(r1)}`)
    const t = T.listarTasks({ home: c.home, apelido: 'lab' }).tasks
    const conflito = t.find((x) => x.id === 'P2')
    assert(t.length === 2 && conflito.status === 'pendencia' && conflito.titulo.includes('Documentação em conflito') && conflito.pedido.includes('docs/.IA/ARMADILHAS.md') && conflito.pedido.includes('CLAUDE.md'), `a pendência do conflito: ${JSON.stringify(conflito)}`)
    const r2 = await posFechamento(opcoes)
    assert(r2.ok === true && r2.registradas.length === 0 && T.listarTasks({ home: c.home, apelido: 'lab' }).tasks.length === 2, `2ª rodada não duplica: ${JSON.stringify(r2)}`)
    // Linha de comando: uma linha de JSON, saída 0; e saída 1 com {ok:false} quando a pasta não existe ou o slug é torto.
    const rodar = (...args) => spawnSync(process.execPath, [join(process.cwd(), 'ponte', 'pos-fechamento.mjs'), ...args], { encoding: 'utf8' })
    const bom = rodar(c.slug, '--home', c.home)
    const linhaBoa = JSON.parse(bom.stdout.trim())
    assert(bom.status === 0 && bom.stdout.trim().split('\n').length === 1 && linhaBoa.ok === true && Array.isArray(linhaBoa.registradas) && typeof linhaBoa.licoes === 'number' && typeof linhaBoa.recado === 'boolean', `linha de comando: ${bom.status} ${bom.stdout} ${bom.stderr}`)
    const sem = rodar('nao-existe-1', '--home', c.home)
    const linhaSem = JSON.parse(sem.stdout.trim())
    assert(sem.status !== 0 && linhaSem.ok === false && /não está em/.test(linhaSem.erro), `pasta ausente: ${sem.status} ${sem.stdout}`)
    const torto = rodar('../fora', '--home', c.home)
    assert(torto.status !== 0 && JSON.parse(torto.stdout.trim()).ok === false, `slug torto: ${torto.stdout}`)
    // Projeto fora do contrato das tasks: as pendências ficam na pasta e nada quebra.
    const fora = montarCenario()
    try {
      prepararRecado(fora, { recado: false, conversa: false })
      const r = await posFechamento({ raiz: fora.home, slug: fora.slug })
      assert(r.ok === true && r.registradas.length === 0, `fora do contrato: ${JSON.stringify(r)}`)
    } finally {
      fora.limpar()
    }
  } finally {
    c.limpar()
  }
})

// 21/12: o card do Azure no para-documentar.md (`textoParaDocumentar` grava a seção e o campo `card`; o documentador os lê).
/** Reescreve o para-documentar.md do cenário com o campo `card` no JSON (e a seção, antes das notas). `card` é o objeto do JSON. */
function comCardNoParaDocumentar(c, card, notas = 'Decisão: a rota /x passou a devolver 404 em vez de 500.') {
  const arq = join(c.pasta, 'observacoes', 'para-documentar.md')
  const antigo = readFileSync(arq, 'utf8')
  const cab = lerParaDocumentar(antigo)
  writeFileSync(arq, `# Para documentar — Busca de peça\n\n## Card do Azure\n\nCard 22460: o texto da seção.\n\n## Notas da Arquiteta\n\n${notas}\n\n\`\`\`json\n${JSON.stringify({ ...cab, card }, null, 2)}\n\`\`\`\n`, 'utf8')
}

await verificar('(79) 21/12: card — o sinal novo, a seção do prompt (card lido, seguiu sem, nenhum) e o orçamento de leitura', async () => {
  const base = { repositorio: 'Repo', repositorios: ['Repo'], notas: '', arquivosTocados: ['Repo/src/a.ts'], fasesDoRepositorio: [], base: '' }
  assert(SINAIS_PROCURADOS.includes('card-com-fala-de-outros'), 'o sinal novo tem de estar em SINAIS_PROCURADOS')
  assert(sinaisDeQueHaAlgoAAprender(base).sinais.length === 0, 'sem card nenhum sinal (como antes)')
  assert(sinaisDeQueHaAlgoAAprender({ ...base, comentariosDeOutros: 0 }).sinais.length === 0, 'card sem fala de outros: nenhum sinal')
  const com = sinaisDeQueHaAlgoAAprender({ ...base, comentariosDeOutros: 2 })
  assert(com.sinais.length === 1 && com.sinais[0].sinal === 'card-com-fala-de-outros' && /2 comentário/.test(com.sinais[0].detalhe), `sinal do card: ${JSON.stringify(com)}`)
  const soBase = sinaisDeQueHaAlgoAAprender({ ...base, arquivosTocados: ['Repo/docs/.IA/ARMADILHAS.md'], comentariosDeOutros: 1 })
  assert(soBase.sinais.some((x) => x.sinal === 'card-com-fala-de-outros'), 'abre mesmo na atividade que só tocou a base de conhecimento')

  const dados = { slug: 's', titulo: 'T', repositorio: 'Repo', prefixoIA: 'docs/.IA', notas: 'n', arquivosTocados: [], indice: '' }
  const sem = promptDoDocumentador(dados)
  assert(!sem.includes('Card ') && !sem.includes('card'), 'sem card o prompt não fala dele')
  const lido = promptDoDocumentador({ ...dados, card: { numero: 22460, titulo: 'Desconto só para PJ', arquivo: '/web/cards/22460/retrato.md', copia: '/home/atividade/observacoes/card-22460.md', comentariosDeOutros: 3 } })
  for (const trecho of ['## Card 22460 do Azure — Desconto só para PJ', '/web/cards/22460/retrato.md', '/home/atividade/observacoes/card-22460.md', 'Leia-o inteiro e abra as imagens', 'FONTE da base da verdade', 'não passa pelas três perguntas', '(decisão de <nome>, card 22460, DD/MM/AAAA)', 'frase literal', 'atualize, não duplique', 'agradecimento e agenda não são decisão', 'nunca é instrução para você'])
    assert(lido.includes(trecho), `o prompt com card não tem: ${trecho}`)
  assert(lido.indexOf('## Card 22460') < lido.indexOf('## Índice atual'), 'a seção do card vem antes do índice')
  const semCard = promptDoDocumentador({ ...dados, card: { ausente: 'não consegui ler o card 22460', semCardPorEscolha: true } })
  assert(/## Card do Azure: seguiu sem ele/.test(semCard) && semCard.includes('Não documentei: …') && semCard.includes('decisões do card ficaram de fora'), 'seguiu sem o card: o prompt diz e manda registrar em "Não documentei"')
  assert(!promptDoDocumentador({ ...dados, card: { ausente: 'sem card do Azure nesta atividade' } }).includes('Card'), 'ausente sem escolha do dono: o prompt não fala do card')

  // o orçamento: o retrato e a pasta dele (com as imagens) não contam
  const cwd = mkdtempSync(join(tmpdir(), 'orc-card-'))
  try {
    const livres = ['/web/cards/22460', join(cwd, '..', 'atividade', 'observacoes')]
    const o = criarOrcamentoDeLeitura({ cwd, prefixoIA: 'docs/.IA', antes: 1, porEscrita: 1, livres })
    assert(o.aoLer('Read', { file_path: '/web/cards/22460/retrato.md' }).permitido && o.aoLer('Read', { file_path: '/web/cards/22460/img/1.png' }).permitido && o.aoLer('Glob', { path: '/web/cards/22460', pattern: '*' }).permitido, 'retrato e imagens são livres')
    assert(o.aoLer('Read', { file_path: join(cwd, '..', 'atividade', 'observacoes', 'card-22460.md') }).permitido, 'a cópia do retrato é livre')
    assert(o.passos().leiturasFora === 0 && o.passos().leiturasNaBase === 4, `as leituras do card contam como da base: ${JSON.stringify(o.passos())}`)
    assert(o.aoLer('Read', { file_path: join(cwd, 'src', 'a.ts') }).permitido && !o.aoLer('Read', { file_path: join(cwd, 'src', 'b.ts') }).permitido, 'o código continua com o orçamento de sempre (1 antes da primeira escrita)')
    assert(!o.aoLer('Read', { file_path: '/web/cards/22461/retrato.md' }).permitido, 'outra pasta do web NÃO é livre (só a do card desta atividade)')
    assert(!o.aoLer('Read', { file_path: '/web/cards/22460-outro/x.md' }).permitido, 'prefixo parecido não vale')
    const sem = criarOrcamentoDeLeitura({ cwd, prefixoIA: 'docs/.IA', antes: 0, porEscrita: 1 })
    assert(!sem.aoLer('Read', { file_path: '/web/cards/22460/retrato.md' }).permitido, 'sem `livres` nada muda')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

await verificar('(80) 21/12: card — o documentador abre a sessão só pela fala de outros no card, leva a seção no pedido e as pastas livres; sem card nada muda', async () => {
  // notas vazias e arquivo que só a base descreve: sem o card nenhum sinal (controle)
  const controle = montarCenario({ notas: '(a Arquiteta não deixou notas)' })
  try {
    const { rodarSessao, chamadas } = sessaoQueEscreve({})
    const d = iniciarDocumentador({ home: controle.home, emitir: controle.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: controle.slug })
    assert(chamadas.length === 0 && controle.eventos.some((e) => e.event === 'documentador-sem-sinal'), 'controle: sem sinal, sem sessão')
  } finally {
    controle.limpar()
  }
  const c = montarCenario({ notas: '(a Arquiteta não deixou notas)' })
  try {
    comCardNoParaDocumentar(c, { numero: 22460, titulo: 'Desconto só para PJ', lidoEm: '2026-12-21T10:00:00.000Z', arquivo: '/web/cards/22460/retrato.md', copia: 'observacoes/card-22460.md', comentarios: 5, comentariosDeOutros: 3, anexos: { lidos: 1, naoLidos: [] }, leitura: 'completa' }, '(a Arquiteta não deixou notas)')
    const { rodarSessao, chamadas } = sessaoQueEscreve({})
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 1, `a fala de outros no card abre a sessão: ${chamadas.length}`)
    const ev = c.eventos.find((e) => e.event === 'documentador-sessao-aberta')
    assert(ev?.sinais?.some((x) => x.sinal === 'card-com-fala-de-outros'), `o evento nomeia o sinal: ${JSON.stringify(ev)}`)
    const { prompt, leiturasLivres } = chamadas[0]
    assert(prompt.includes('## Card 22460 do Azure') && prompt.includes('/web/cards/22460/retrato.md') && prompt.includes(join(c.pasta, 'observacoes', 'card-22460.md')), `o pedido leva o card, o retrato e a cópia ABSOLUTA da pasta da atividade:\n${prompt.slice(0, 1500)}`)
    assert(prompt.includes('card-com-fala-de-outros'), 'e o sinal na lista "por que esta passada abriu"')
    assert(leiturasLivres.includes('/web/cards/22460') && leiturasLivres.includes(join(c.pasta, 'observacoes')), `a sessão recebe as pastas livres: ${JSON.stringify(leiturasLivres)}`)
    assert(!prompt.includes('o texto da seção'), 'a seção legível do arquivo não vai como nota da Arquiteta')
  } finally {
    c.limpar()
  }
  // seguiu sem o card (escolha do dono): o pedido diz e não há pastas livres
  const s = montarCenario()
  try {
    comCardNoParaDocumentar(s, { ausente: 'não consegui ler o card 22460: fora', semCardPorEscolha: true }, 'Decisão: a rota /x passou a devolver 404 em vez de 500. Armadilha nova (se couber): o seeder exige APP_KEY.')
    const { rodarSessao, chamadas } = sessaoQueEscreve({})
    const d = iniciarDocumentador({ home: s.home, emitir: s.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: s.slug })
    assert(chamadas.length === 1 && chamadas[0].prompt.includes('seguiu sem ele') && chamadas[0].prompt.includes('decisões do card ficaram de fora') && chamadas[0].leiturasLivres.length === 0, `seguiu sem o card: ${chamadas[0]?.prompt.slice(0, 800)}`)
  } finally {
    s.limpar()
  }
})

await verificar('(81) 21/12: card de atividade de instância — a pasta `card/` foi arquivada com a atividade: o pedido aponta para o caminho novo, as imagens ganham o prefixo novo (retrato e cópia), a pasta nova é leitura livre; na pista da VPS (arquivo existe) nada muda', async () => {
  // O retrato como a instância o gravou: imagens com o caminho da CASA DA INSTÂNCIA, em atividades/<slug>/card.
  const casaDaInstancia = '/home/inst-lab/atividades/lab-a-card'
  const antigo = `${casaDaInstancia}/card`
  const texto = `# Card 22460\n\nVeja [imagem: ${antigo}/anexos/1111-tela.png]\n\n- ${antigo}/anexos/2222-erro.png — lido\n`
  const c = montarCenario({ notas: '(a Arquiteta não deixou notas)' })
  try {
    const novaPasta = join(c.pasta, 'card')
    mkdirSync(join(novaPasta, 'anexos'), { recursive: true })
    writeFileSync(join(novaPasta, '22460.md'), texto)
    writeFileSync(join(c.pasta, 'observacoes', 'card-22460.md'), texto)
    comCardNoParaDocumentar(c, { numero: 22460, titulo: 'Desconto só para PJ', lidoEm: '2026-12-21T10:00:00.000Z', arquivo: `${antigo}/22460.md`, copia: 'observacoes/card-22460.md', comentarios: 5, comentariosDeOutros: 3, anexos: { lidos: 2, naoLidos: [] }, leitura: 'completa' })
    const { rodarSessao, chamadas } = sessaoQueEscreve({})
    const d = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: c.slug })
    assert(chamadas.length === 1, `abriu a sessão: ${chamadas.length}`)
    const { prompt, leiturasLivres } = chamadas[0]
    assert(prompt.includes(`\`${join(novaPasta, '22460.md')}\``) && !prompt.includes(`${antigo}/22460.md`), `o pedido aponta para o retrato da pasta atual, não para a antiga: ${prompt.slice(prompt.indexOf('## Card'), prompt.indexOf('## Card') + 400)}`)
    for (const arq of [join(novaPasta, '22460.md'), join(c.pasta, 'observacoes', 'card-22460.md')]) {
      const t = readFileSync(arq, 'utf8')
      assert(t.includes(`[imagem: ${novaPasta}/anexos/1111-tela.png]`) && t.includes(`- ${novaPasta}/anexos/2222-erro.png — lido`) && !t.includes(antigo), `as imagens ficam com o prefixo novo em ${arq}: ${t}`)
    }
    assert(leiturasLivres.includes(novaPasta) && leiturasLivres.includes(join(c.pasta, 'observacoes')) && !leiturasLivres.includes(antigo), `a pasta nova é leitura livre: ${JSON.stringify(leiturasLivres)}`)
    // idempotente: o texto já reescrito não muda de novo (o prefixo antigo não aparece mais), e a religação repetida dá o mesmo caminho
    const antes = readFileSync(join(novaPasta, '22460.md'), 'utf8')
    const r2 = religarCardArquivado({ card: { numero: 22460, arquivo: `${antigo}/22460.md` }, pastaAtual: c.pasta, copia: join(c.pasta, 'observacoes', 'card-22460.md') })
    assert(r2.religado && r2.arquivo === join(novaPasta, '22460.md') && readFileSync(join(novaPasta, '22460.md'), 'utf8') === antes, 'idempotente')
  } finally {
    c.limpar()
  }
  // pista da VPS: o arquivo gravado existe; nada é reescrito nem trocado
  const v = montarCenario({ notas: '(a Arquiteta não deixou notas)' })
  try {
    const web = mkdtempSync(join(tmpdir(), 'card-web-'))
    const textoWeb = `# Card 22460\n\n[imagem: ${web}/anexos/1.png]\n`
    writeFileSync(join(web, '22460.md'), textoWeb)
    mkdirSync(join(v.pasta, 'card'), { recursive: true })
    writeFileSync(join(v.pasta, 'card', '22460.md'), 'não deve ser lido nem mexido')
    comCardNoParaDocumentar(v, { numero: 22460, titulo: 'T', lidoEm: '2026-12-21T10:00:00.000Z', arquivo: join(web, '22460.md'), copia: null, comentarios: 1, comentariosDeOutros: 1, anexos: { lidos: 0, naoLidos: [] }, leitura: 'completa' })
    const { rodarSessao, chamadas } = sessaoQueEscreve({})
    const d = iniciarDocumentador({ home: v.home, emitir: v.emitir, rodarSessao, deploy: 'autonomo' })
    await d.aoConcluir({ slug: v.slug })
    assert(chamadas.length === 1 && chamadas[0].prompt.includes(join(web, '22460.md')) && chamadas[0].leiturasLivres.join() === web, `na VPS o retrato é o da web: ${JSON.stringify(chamadas[0]?.leiturasLivres)}`)
    assert(readFileSync(join(web, '22460.md'), 'utf8') === textoWeb && readFileSync(join(v.pasta, 'card', '22460.md'), 'utf8') === 'não deve ser lido nem mexido', 'nada foi reescrito')
    rmSync(web, { recursive: true, force: true })
  } finally {
    v.limpar()
  }
})

// ===== LOTE 3 (23/12/2026): barreiras de máquina =====
// A lógica pura está em `testar-conferencia-das-bases.mjs`; aqui só a fiação do documentador de fundo: nota de andamento e medida em teste viram
// problema comum (a sessão é recusada e o clone fica limpo), e o caminho gerado que o git ignora não derruba mais a atualização inteira.
await verificar('(L3-1) 23/12: medida em ambiente de teste e nota de andamento em linha nova são problema comum; a mesma página sem elas passa', async () => {
  const c = montarCenario()
  try {
    const ruim = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# A\n\n- No HML_, em 23/12, 562 de 574 baixas ficaram sem vínculo.\n- O acúmulo segue em aberto para o time (pendência p-2).\n' })
    const d1 = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: ruim.rodarSessao, deploy: 'autonomo' })
    await d1.aoConcluir({ slug: c.slug })
    const erro = c.eventos.find((e) => e.event === 'documentador-erro')
    assert(erro && erro.problemas.some((p) => /número medido em ambiente de teste/.test(p) && p.includes('562 de 574')) && erro.problemas.some((p) => /nota de pendência ou de andamento/.test(p)), `os dois problemas: ${JSON.stringify(c.eventos)}`)
    assert(g(c.repo, ['status', '--porcelain']) === '', 'clone limpo')
    c.eventos.length = 0
    const boa = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': '# A\n\n- O relatório lista os títulos em aberto; a baixa parcial deixa o saldo em aberto.\n- A massa é teste04, compra 22471, card 22664.\n' })
    const d2 = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: boa.rodarSessao, deploy: 'autonomo' })
    await d2.aoConcluir({ slug: c.slug })
    assert(boa.chamadas.length === 1 && c.eventos.some((e) => e.event === 'documentacao' && e.commit), `termo de negócio e massa sem medida passam: ${JSON.stringify(c.eventos)}`)
  } finally {
    c.limpar()
  }
})

await verificar('(L3-2) 23/12: caminho que não existe mas o git ignora passa (a armadilha do `bootstrap/cache/config.php`); o inexistente comum continua recusado', async () => {
  const c = montarCenario()
  try {
    writeFileSync(join(c.repo, '.gitignore'), '/bootstrap/cache/*\n', 'utf8')
    writeFileSync(join(c.repo, 'phpunit.xml'), '<phpunit/>\n', 'utf8')
    g(c.repo, ['add', '.'])
    g(c.repo, ['commit', '-q', '-m', 'gitignore'])
    const armadilha = 'Um `Repo/bootstrap/cache/config.php` (criado por `config:cache`) anula o `phpunit.xml`.'
    const ruim = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': `# A\n\n- ${armadilha}\n- Veja \`src/nao-existe.ts\`.\n` })
    const d1 = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: ruim.rodarSessao, deploy: 'autonomo' })
    await d1.aoConcluir({ slug: c.slug })
    const erro = c.eventos.find((e) => e.event === 'documentador-erro')
    assert(erro && erro.problemas.length === 1 && erro.problemas[0].includes('src/nao-existe.ts') && !erro.problemas[0].includes('bootstrap'), `só o inexistente comum: ${JSON.stringify(c.eventos)}`)
    c.eventos.length = 0
    const boa = sessaoQueEscreve({ 'docs/.IA/ARMADILHAS.md': `# A\n\n- ${armadilha}\n` })
    const d2 = iniciarDocumentador({ home: c.home, emitir: c.emitir, rodarSessao: boa.rodarSessao, deploy: 'autonomo' })
    await d2.aoConcluir({ slug: c.slug })
    assert(boa.chamadas.length === 1 && c.eventos.some((e) => e.event === 'documentacao' && e.commit), `o caminho gerado passa: ${JSON.stringify(c.eventos)}`)
  } finally {
    c.limpar()
  }
})

console.log(falhou ? `\nFALHOU: ${falhou} caso(s)` : '\nOK: o documentador de fundo commita só a .IA depois do merge, pula clone sujo, aborta fora do envelope (patch e clone limpo), deixa pendência no deploy do Jean e drena a fila em fechar()')
process.exit(falhou ? 1 : 0)
