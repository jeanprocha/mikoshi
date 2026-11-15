/**
 * A MEMÓRIA DO PROJETO no chat da web (15/11, decisão do Jean).
 *
 * O chat de projeto e o de atividade rodam na MESMA pasta (a do projeto), e o Claude Code carrega para os dois a mesma memória automática:
 * `~/.claude/projects/<cwd com cada caractere não alfanumérico trocado por "-">/memory/`. O `MEMORY.md` dela entra sozinho no contexto no começo
 * de toda sessão (as primeiras 200 linhas). Até aqui quase nada usava isso. O desenho: o chat cuida do CONTEÚDO (o que vale lembrar); a
 * plataforma dá a FORMA: nomes fixos (`task.md`, `pendencia.md`, `feitas.md`), sementes, teto do índice e um histórico em git para o Jean
 * ver o que mudou e desfazer um engano.
 *
 * Tudo aqui é síncrono, curto e NUNCA lança: um erro vira campo `erro` no retorno, porque a memória nunca pode atrasar nem derrubar o chat.
 * Este arquivo roda solto na VPS: só importa do Node.
 */
import { execFileSync } from 'child_process'
import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { join } from 'path'

/** O Claude Code só carrega as primeiras 200 linhas do `MEMORY.md`: passou disso, o resto some do contexto sem aviso. */
export const TETO_DO_INDICE = 200

const NOME_DOS_FATOS = 'fatos-de-ambiente.md'
const LINHA_DAS_TAREFAS = '- [Tarefas](task.md) — o que o Jean priorizou; leia antes de planejar ou de avaliar um cartão'
const LINHA_DAS_PENDENCIAS = '- [Pendências](pendencia.md) — achados ainda sem decisão'
const LINHA_DOS_FATOS = `- [Fatos de ambiente](${NOME_DOS_FATOS}) — o que foi medido no ambiente de teste, com data e fonte`

/** A pasta da memória automática do Claude Code para um `cwd`: o caminho com cada caractere não alfanumérico trocado por `-`. */
export function pastaDaMemoria(home, cwd) {
  return join(home, '.claude', 'projects', String(cwd).replace(/[^a-zA-Z0-9]/g, '-'), 'memory')
}

/** As sementes dos três arquivos fixos (o texto é o combinado com o Jean: não reescrever sem decidir com ele). */
export function sementes(nome) {
  return {
    'task.md': `# Tarefas — ${nome}\n\nTarefas que o Jean priorizou. Cada uma tem número fixo (T1, T2…): não renumere. Subtarefa: T3.1. Diga a atividade ligada quando houver. Tarefa feita sai daqui para \`feitas.md\`.\n\n## Agora\n\n## Depois\n`,
    'pendencia.md': `# Pendências — ${nome}\n\nAchados e sobras ainda sem decisão do Jean. Cada uma tem número fixo (P1, P2…), a data e de onde veio. Quando ele priorizar, vira tarefa em \`task.md\`. Resolvida ou descartada, vai para \`feitas.md\`.\n`,
    'feitas.md': `# Feitas — ${nome}\n\nTarefas e pendências encerradas, uma linha cada, com a data. Este arquivo não é carregado na conversa.\n`
  }
}

/** Move; entre discos diferentes (`rename` falha), copia e só então apaga o original. */
function moverArquivo(de, para) {
  try {
    renameSync(de, para)
  } catch {
    copyFileSync(de, para)
    rmSync(de, { force: true })
  }
}

const temLink = (caminho) => {
  try {
    lstatSync(caminho)
    return true
  } catch {
    return false
  }
}

/** Acrescenta ao índice as linhas que faltam (pelo nome do arquivo entre parênteses), sem mexer no resto. Devolve o que acrescentou. */
function garantirLinhas(indice, linhas) {
  const atual = existsSync(indice) ? readFileSync(indice, 'utf8') : ''
  const faltam = linhas.filter(([arquivo]) => !atual.includes(`(${arquivo})`)).map(([, linha]) => linha)
  if (!faltam.length) return { acrescentadas: [], criado: false }
  const separador = atual && !atual.endsWith('\n') ? '\n' : ''
  writeFileSync(indice, `${atual}${separador}${faltam.join('\n')}\n`, 'utf8')
  return { acrescentadas: faltam, criado: !atual }
}

/**
 * Deixa a memória do projeto no formato combinado. Idempotente: a segunda chamada não muda nada. Nunca sobrescreve arquivo existente.
 * Devolve `{ pasta, criados, ponteiros, movido, naoMigrou, link, erro? }`; o que já estava no lugar não aparece.
 * `criarLink` existe para o teste trocar `symlinkSync`.
 */
export function garantirMemoria({ home, cwd, casa, nome, criarLink = symlinkSync }) {
  const pasta = pastaDaMemoria(home, cwd)
  const r = { pasta, criados: [], ponteiros: [], movido: false, naoMigrou: false, link: false }
  try {
    mkdirSync(pasta, { recursive: true })
    for (const [arquivo, texto] of Object.entries(sementes(nome))) {
      const alvo = join(pasta, arquivo)
      if (existsSync(alvo)) continue
      writeFileSync(alvo, texto, 'utf8')
      r.criados.push(arquivo)
    }
    const linhas = [
      ['task.md', LINHA_DAS_TAREFAS],
      ['pendencia.md', LINHA_DAS_PENDENCIAS]
    ]
    // Os fatos de ambiente que o chat anotava na casa passam a morar na memória (o `MEMORY.md` é o que entra no contexto). Só se a memória ainda não tem um.
    // A Arquiteta (`ponte-arquiteta.mjs`) ainda lê `<casa>/fatos-de-ambiente.md` no caminho antigo: o arquivo antigo vira um LINK para o novo. Sem
    // link (o Windows sem privilégio), desfaz a mudança e tenta de novo na próxima subida, em vez de quebrar a leitura dela. Link que já existe: nada a fazer.
    const fatosDaCasa = join(casa, NOME_DOS_FATOS)
    const fatosDaMemoria = join(pasta, NOME_DOS_FATOS)
    if (temLink(fatosDaCasa) && !lstatSync(fatosDaCasa).isSymbolicLink() && !existsSync(fatosDaMemoria)) {
      moverArquivo(fatosDaCasa, fatosDaMemoria)
      try {
        criarLink(fatosDaMemoria, fatosDaCasa, 'file')
        r.movido = true
        linhas.push([NOME_DOS_FATOS, LINHA_DOS_FATOS])
      } catch {
        moverArquivo(fatosDaMemoria, fatosDaCasa)
        r.naoMigrou = true
      }
    }
    const { acrescentadas, criado } = garantirLinhas(join(pasta, 'MEMORY.md'), linhas)
    r.ponteiros = acrescentadas
    if (criado) r.criados.push('MEMORY.md')
    // O atalho `<casa>/memoria` para a pasta: quem olha a casa acha a memória. Sem permissão de link (o Windows dos testes), segue sem ele.
    const atalho = join(casa, 'memoria')
    if (!temLink(atalho)) {
      try {
        mkdirSync(casa, { recursive: true })
        symlinkSync(pasta, atalho, 'dir')
        r.link = true
      } catch {
        // sem link: a memória continua onde o Claude Code a lê
      }
    }
  } catch (err) {
    r.erro = String(err?.message || err).slice(0, 300)
  }
  return r
}

/** Quantas linhas tem o `MEMORY.md` (o Claude Code lê até `TETO_DO_INDICE`). 0 sem o arquivo. */
export function linhasDoIndice(pasta) {
  try {
    const texto = readFileSync(join(pasta, 'MEMORY.md'), 'utf8')
    if (!texto) return 0
    const partes = texto.split('\n')
    return texto.endsWith('\n') ? partes.length - 1 : partes.length
  } catch {
    return 0
  }
}

/**
 * O histórico da memória num git LOCAL, sem `.git` dentro da pasta (o Claude Code lê a pasta inteira): o repositório fica em `<casa>/.memoria.git`
 * e a pasta de memória é só a árvore de trabalho. Um commit por turno que mudou algo. `index.lock` de outra sessão do mesmo projeto (o chat
 * do projeto e o da atividade dividem a pasta) vira `erro` e tenta de novo no turno seguinte.
 * Devolve `{ commit, arquivos }`, `{ nada: true }` ou `{ erro }`. O parâmetro `git` existe para o teste trocar o executável.
 */
export function registrarHistorico({ pasta, casa, mensagem, git = 'git' }) {
  const dir = join(casa, '.memoria.git')
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  const rodar = (...args) => execFileSync(git, ['-c', 'core.quotepath=off', `--git-dir=${dir}`, `--work-tree=${pasta}`, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000, windowsHide: true })
  try {
    if (!existsSync(join(dir, 'HEAD'))) {
      mkdirSync(casa, { recursive: true })
      rodar('init', '-q')
      // A identidade vai direto no `config` do repositório (só nele), sem um processo do git por chave: o primeiro turno não pode demorar.
      appendFileSync(join(dir, 'config'), '[user]\n\tname = Mikoshi\n\temail = mikoshi@localhost\n[commit]\n\tgpgsign = false\n', 'utf8')
    }
    rodar('add', '-A')
    const arquivos = rodar('diff', '--cached', '--name-only').split('\n').map((l) => l.trim()).filter(Boolean)
    if (!arquivos.length) return { nada: true }
    rodar('commit', '-q', '-m', mensagem)
    return { commit: rodar('rev-parse', '--short', 'HEAD').trim(), arquivos }
  } catch (err) {
    const saida = [err?.stderr, err?.message].filter((t) => typeof t === 'string' && t.trim()).join(' ')
    return { erro: saida.replace(/\s+/g, ' ').trim().slice(0, 300) || 'git falhou' }
  }
}
