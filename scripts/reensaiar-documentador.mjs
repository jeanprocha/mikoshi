#!/usr/bin/env node
/**
 * REENSAIO do DOCUMENTADOR DE FUNDO (20/11, rodada 13) — repete SÓ a passada do documentador, em modo ensaio, sobre uma atividade já
 * arquivada, sem refazer a atividade inteira (que leva ~2 h e uns US$ 20). Serve para provar uma mudança do documentador
 * (pedido, orçamento de leitura, esforço) em minutos: a ponte implantada chama a mesma entrada (`iniciarDocumentador(...).aoConcluir`).
 *
 * NÃO é suíte e NÃO tem `test:*` no package.json: sem `--seco` ele CHAMA O MODELO (Sonnet, custa dinheiro) e precisa da VPS (SDK e login).
 *
 * Nunca escreve no clone de verdade nem na pasta da atividade arquivada: cada repositório vira uma CÓPIA descartável (clone local, base +
 * a branch da atividade mergeada, como o merge de ensaio da plataforma, `copiaMergeada` em `src/main/mergeDeEnsaio.ts`) numa pasta
 * temporária, e a pasta da atividade também é copiada (a passada grava em `observacoes/` e no `historico.md`). A `.IA` fora do git
 * (`iaForaDoGit`) não vem num clone: é copiada para a cópia e fica fora do git dela, como no clone de origem.
 *
 * Uso:
 *   node scripts/reensaiar-documentador.mjs \
 *     --atividade ~/mikoshi-ponte/backlog/<slug> \
 *     --repositorio Ctrle7Api=/home/jean/projetos/rein/Ctrle7Api@<branch-da-atividade> \
 *     [--repositorio Outro=<pasta>@<ref>] [--base homolog] [--teto-s 270] [--teto-total-s 600] [--ponte ~/mikoshi-ponte] [--seco] [--manter]
 *
 *   --atividade     pasta da atividade ARQUIVADA (tem atividade.json e observacoes/para-documentar.md).
 *   --repositorio   nome=pasta-do-clone@ref; a ref é a branch local da atividade naquele clone. Repetível.
 *   --base          branch base das cópias (padrão homolog); tem de existir no clone (local ou origin/).
 *   --teto-s        teto por SESSÃO de cada repositório, em segundos. Sem ele vale o da ponte (pelo tamanho das notas).
 *   --teto-total-s  teto TOTAL do ensaio, em segundos. Sem ele vale o da ponte (10 min), que é o que a rodada de verdade usa: o primeiro reensaio
 *                   (20/11) amarrou o total a `teto-s + 60` e cortou a sessão da correção aos 44 s, coisa que a plataforma não faria.
 *   --ponte         de onde importar `documentador.mjs` (padrão: a pasta `ponte/` deste repositório; na VPS use ~/mikoshi-ponte, que tem o SDK).
 *   --seco          monta tudo e IMPRIME o pedido (system prompt e prompt) que iria ao modelo; NÃO chama o modelo.
 *   --manter        não apaga as cópias no fim (o caminho é impresso).
 *
 * Saída: um evento por linha (JSON) enquanto roda e, no fim, por repositório: estado, custo, `passos` e o `git diff --stat` do que a passada
 * commitou (ou deixou) na cópia.
 */
import { execFileSync } from 'child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { basename, dirname, join, resolve } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

function lerArgumentos(argv) {
  const a = { repositorios: [], base: 'homolog', seco: false, manter: false, tetoS: null, tetoTotalS: null, atividade: null, ponte: null }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    const v = () => {
      const x = argv[++i]
      if (x == null) throw new Error(`${k} pede um valor`)
      return x
    }
    if (k === '--atividade') a.atividade = v()
    else if (k === '--repositorio') a.repositorios.push(v())
    else if (k === '--base') a.base = v()
    else if (k === '--teto-s') a.tetoS = Number(v())
    else if (k === '--teto-total-s') a.tetoTotalS = Number(v())
    else if (k === '--ponte') a.ponte = v()
    else if (k === '--seco') a.seco = true
    else if (k === '--manter') a.manter = true
    else throw new Error(`argumento desconhecido: ${k}`)
  }
  if (!a.atividade) throw new Error('falta --atividade <pasta da atividade arquivada>')
  if (!a.repositorios.length) throw new Error('falta --repositorio <nome>=<pasta do clone>@<ref> (um ou mais)')
  if (a.tetoS != null && !(a.tetoS > 0)) throw new Error('--teto-s tem de ser um número de segundos maior que zero')
  if (a.tetoTotalS != null && !(a.tetoTotalS > 0)) throw new Error('--teto-total-s tem de ser um número de segundos maior que zero')
  a.repositorios = a.repositorios.map((r) => {
    const m = /^([^=]+)=(.+)@([^@]+)$/.exec(r)
    if (!m) throw new Error(`--repositorio "${r}" não bate com nome=pasta@ref`)
    return { nome: m[1], pasta: resolve(m[2].replace(/^~(?=\/|$)/, process.env.HOME ?? '~')), ref: m[3] }
  })
  return a
}

function git(cwd, args) {
  try {
    return { ok: true, saida: execFileSync('git', ['-c', 'user.name=Mikoshi (reensaio)', '-c', 'user.email=ensaio@mikoshi.invalid', ...args], { cwd, stdio: 'pipe', encoding: 'utf8', timeout: 300_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim() }
  } catch (err) {
    return { ok: false, saida: String(err?.stderr || err?.message || err).trim() }
  }
}

/** A cópia mergeada de UM repositório, no mesmo molde de `copiaMergeada` (base no commit do clone + branch da atividade). Lança com o motivo. */
function copiarRepositorio(repo, base, raizDasCopias, iaForaDoGit, prefixoDaIA) {
  const sha = (ref) => {
    const r = git(repo.pasta, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
    return r.ok && r.saida ? r.saida.split('\n')[0] : null
  }
  const baseSha = sha(`refs/heads/${base}`) ?? sha(`refs/remotes/origin/${base}`)
  if (!baseSha) throw new Error(`${repo.nome}: a base "${base}" não existe no clone ${repo.pasta}`)
  const branchSha = sha(`refs/heads/${repo.ref}`) ?? sha(repo.ref)
  if (!branchSha) throw new Error(`${repo.nome}: a ref "${repo.ref}" não existe no clone ${repo.pasta}`)
  const copia = join(raizDasCopias, repo.nome)
  const clone = git(raizDasCopias, ['clone', '-q', '--local', '--no-checkout', repo.pasta, copia])
  if (!clone.ok) throw new Error(`${repo.nome}: o clone local falhou: ${clone.saida.split('\n')[0]}`)
  // Nunca há push: a URL de push da cópia não existe.
  git(copia, ['config', 'remote.origin.pushurl', 'ensaio-sem-push://nunca'])
  git(copia, ['config', 'user.name', 'Mikoshi (ensaio)'])
  git(copia, ['config', 'user.email', 'ensaio@mikoshi.invalid'])
  const sai = git(copia, ['checkout', '-q', '-B', base, baseSha])
  if (!sai.ok) throw new Error(`${repo.nome}: não consegui pôr a cópia na base: ${sai.saida.split('\n')[0]}`)
  const ff = git(copia, ['merge', '-q', '--ff-only', branchSha])
  if (!ff.ok) {
    const m = git(copia, ['merge', '-q', '--no-ff', '-m', `ensaio: merge de ${repo.ref} em ${base}`, branchSha])
    if (!m.ok) {
      git(copia, ['merge', '--abort'])
      throw new Error(`${repo.nome}: o merge de ${repo.ref} em ${base} não entrou: ${m.saida.split('\n')[0]}`)
    }
  }
  // A `.IA` que o clone de origem mantém FORA do git não vem no clone: copia o conteúdo e a esconde do git da cópia (o documentador confere a limpeza).
  const prefixo = prefixoDaIA(repo.pasta)
  if (iaForaDoGit(repo.pasta, prefixo) && existsSync(join(repo.pasta, prefixo))) {
    cpSync(join(repo.pasta, prefixo), join(copia, prefixo), { recursive: true })
    appendFileSync(join(copia, '.git', 'info', 'exclude'), `\n${prefixo}/\n`)
  }
  return { copia, mergeSha: git(copia, ['rev-parse', 'HEAD']).saida, base }
}

async function principal() {
  const a = lerArgumentos(process.argv.slice(2))
  const aqui = dirname(fileURLToPath(import.meta.url))
  const pastaDaPonte = a.ponte ? resolve(a.ponte.replace(/^~(?=\/|$)/, process.env.HOME ?? '~')) : join(aqui, '..', 'ponte')
  const { iniciarDocumentador, iaForaDoGit, prefixoDaIA } = await import(pathToFileURL(join(pastaDaPonte, 'documentador.mjs')).href)

  const origem = resolve(a.atividade.replace(/^~(?=\/|$)/, process.env.HOME ?? '~'))
  if (!existsSync(join(origem, 'atividade.json'))) throw new Error(`${origem} não tem atividade.json: aponte para a pasta de uma atividade arquivada`)
  const temp = mkdtempSync(join(tmpdir(), 'reensaio-documentador-'))
  const resultado = { repositorios: [] }
  try {
    // A pasta da atividade é COPIADA: a passada grava em observacoes/ e no historico.md, e o arquivo de verdade não pode mudar.
    // O slug que a ponte usa é o do atividade.json (a pasta tem o mesmo nome na vida real); sem ele, o nome da pasta.
    let slug = basename(origem)
    try {
      const doJson = JSON.parse(readFileSync(join(origem, 'atividade.json'), 'utf8'))?.slug
      if (typeof doJson === 'string' && doJson) slug = doJson
    } catch {
      /* fica o nome da pasta */
    }
    const pastaDaAtividade = join(temp, 'atividade', slug)
    cpSync(origem, pastaDaAtividade, { recursive: true })
    // A atividade arquivada pode trazer a marca "a poda já estourou nesta atividade" da passada original; com ela o reensaio não abriria sessão
    // (`documentador-poda-adiada`) e não provaria nada. O reensaio é uma passada nova: a marca sai da CÓPIA (o arquivo de verdade não muda).
    for (const marca of ['poda-estourou.json', 'poda-estourou-ensaio.json']) rmSync(join(pastaDaAtividade, 'observacoes', marca), { force: true })
    const home = join(temp, 'home')
    mkdirSync(home, { recursive: true })
    const copias = join(temp, 'copias')
    mkdirSync(copias, { recursive: true })
    const montados = a.repositorios.map((r) => ({ nome: r.nome, ...copiarRepositorio(r, a.base, copias, iaForaDoGit, prefixoDaIA) }))
    console.log(JSON.stringify({ reensaio: 'montado', slug, copias, atividade: pastaDaAtividade, repositorios: montados.map((m) => ({ nome: m.nome, copia: m.copia, mergeSha: m.mergeSha })) }))

    const eventos = []
    const emitir = (e) => {
      eventos.push(e)
      console.log(JSON.stringify(e))
    }
    // `--seco`: o dublê imprime o pedido e não chama o modelo (devolve um relato vazio: a passada termina em "nada").
    const rodarSessao = a.seco
      ? async ({ repositorio, systemPrompt, prompt }) => {
          console.log(`\n===== SYSTEM PROMPT (${repositorio}) =====\n${systemPrompt}\n\n===== PROMPT (${repositorio}) =====\n${prompt}\n===== FIM (${repositorio}) =====\n`)
          return { resultado: '## Arquivos\nnada\n\n## Lições para a Mikoshi\nnada\n\n## Recado ao chat\nnada\n\nNão documentei: nada (--seco, sem modelo)', custoUsd: 0 }
        }
      : undefined
    const doc = iniciarDocumentador({ home, emitir, ...(rodarSessao ? { rodarSessao } : {}), deploy: 'autonomo', ...(a.tetoS ? { tetoPorRepositorioMs: a.tetoS * 1000 } : {}) })
    const tetoMs = a.tetoTotalS ? a.tetoTotalS * 1000 : undefined
    const r = await doc.aoConcluir({ slug, pasta: pastaDaAtividade, ensaio: { raiz: copias, repositorios: montados.map((m) => ({ nome: m.nome, pasta: m.copia, base: m.base })), ...(tetoMs ? { tetoMs } : {}) } })
    await doc.fechar()

    console.log('\n===== RESULTADO POR REPOSITÓRIO =====')
    for (const rep of r?.repositorios ?? []) {
      const m = montados.find((x) => x.nome === rep.nome)
      // `passos` vem do último evento do repositório que o traz (sucesso, "nada a mudar" ou o erro do teto).
      const comPassos = [...eventos].reverse().find((e) => e.repositorio === rep.nome && e.passos)
      const diff = m ? git(m.copia, ['diff', '--stat', `${m.mergeSha}..HEAD`]).saida : ''
      const sujo = m ? git(m.copia, ['status', '--short']).saida : ''
      const linha = { repositorio: rep.nome, estado: rep.estado, custoUsd: rep.custoUsd, commit: rep.commit ?? null, ...(rep.motivo ? { motivo: rep.motivo } : {}), passos: comPassos?.passos ?? null }
      resultado.repositorios.push(linha)
      console.log(JSON.stringify(linha))
      console.log(`  git diff --stat (commit da passada): ${diff || '(nada commitado)'}`)
      if (sujo) console.log(`  git status (o que ficou sem commit na cópia):\n${sujo}`)
    }
    console.log(`\nTeto total estourado: ${r?.tetoEstourado ? 'sim' : 'não'}`)
    if (a.manter) console.log(`Cópias mantidas em ${temp}`)
  } finally {
    if (!a.manter) rmSync(temp, { recursive: true, force: true })
  }
}

principal().catch((err) => {
  console.error(`reensaiar-documentador: ${err?.message ?? err}`)
  process.exit(1)
})
