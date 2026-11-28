import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

/**
 * Arquivo temporário de editor, a classe inteira (28/11/2026).
 *
 * Caso: 24/11, atividade de verdade. `aprovar_plano` recusou porque a árvore da Ctrle7Api tinha `?? docs/infra/.publicacao.md.swp` (o
 * dono deixou o `publicacao.md` aberto no vim). A Arquiteta não tem ferramenta que apague arquivo: abriu dois cartões ao dono e a atividade
 * ficou parada até ele rodar o `rm` à mão. Lixo de editor não é trabalho de ninguém e também não pode entrar em commit.
 *
 * Decisão: a plataforma acrescenta os padrões ao `.git/info/exclude` do repositório (arquivo local, que NÃO vai para o repositório do
 * cliente) antes de qualquer `git status` ou `git add`. Em vez de cada ponto do fluxo (conferência do ok, criação da branch, commit das
 * fases, `consolidar`, documentação de fundo, ~20 `status`) lembrar de filtrar, o git deixa de enxergar o arquivo em todos eles, e
 * `git add -A` também não o leva. A exclusão só vale para arquivo NÃO rastreado: um `.swp` que alguém commitou e modificou continua
 * aparecendo como ` M` e continua barrando, e arquivo comum não rastreado continua barrando.
 */
export const PADROES_DE_LIXO_DE_EDITOR: readonly string[] = [
  '.*.swp', // vim
  '.*.swo',
  '.*.swn',
  '*~', // backup de vários editores
  '.#*', // trava do emacs
  '\\#*#', // autosave do emacs (a barra: `#` no começo da linha é comentário no gitignore)
  '.DS_Store',
  'Thumbs.db'
]

// A linha que abre o bloco no `.git/info/exclude`. O arquivo é local, mas fica dentro do clone do cliente: nada aqui cita a plataforma.
const MARCA = '# arquivos temporários de editor: não entram em commit'

/** O que a Arquiteta lê junto da recusa: ninguém precisa procurar a origem de um `.swp`. */
export const AVISO_LIXO_DE_EDITOR =
  'Arquivo temporário de editor não rastreado (.swp, ~, .DS_Store e parecidos) a plataforma ignora: não aparece acima nem entra em commit. Se um deles aparecer, está rastreado e modificado.'

/**
 * A saída da árvore suja de verdade. A Arquiteta não tem ferramenta que apague, guarde ou descarte arquivo: sem esta frase ela descobria
 * isso em dois cartões ao dono (24/11).
 */
export const SAIDA_DA_ARVORE_SUJA =
  'Você não tem ferramenta que apague, guarde ou descarte arquivo: pergunte ao Jean UMA vez (perguntar_ao_jean), com o caminho do que está sujo, as opções (guardar num ramo à parte ou descartar) e o comando exato que ele roda no terminal, e chame de novo quando ele disser que fez.'

const caminhoDoExclude = new Map<string, string | null>()

/**
 * Garante os padrões no `.git/info/exclude` da pasta. Silencioso: se não for repositório ou o arquivo não for gravável, o fluxo segue
 * como antes (barra pelo `.swp`, como hoje). `--git-path` cobre worktree e clone com `.git` em arquivo.
 */
export function ignorarLixoDeEditor(pasta: string): void {
  try {
    let alvo = caminhoDoExclude.get(pasta)
    if (alvo === undefined) {
      const bruto = String(
        execFileSync('git', ['rev-parse', '--git-path', 'info/exclude'], {
          cwd: pasta,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore']
        })
      ).trim()
      alvo = bruto ? resolve(pasta, bruto) : null
      caminhoDoExclude.set(pasta, alvo)
    }
    if (!alvo) return
    const atual = existsSync(alvo) ? readFileSync(alvo, 'utf8') : ''
    const linhas = new Set(atual.split(/\r?\n/).map((l) => l.trim()))
    const faltam = PADROES_DE_LIXO_DE_EDITOR.filter((p) => !linhas.has(p))
    if (!faltam.length) return
    mkdirSync(dirname(alvo), { recursive: true })
    appendFileSync(
      alvo,
      `${atual && !atual.endsWith('\n') ? '\n' : ''}${linhas.has(MARCA) ? '' : `${MARCA}\n`}${faltam.join('\n')}\n`
    )
  } catch {
    /* não é repositório, ou sem permissão: segue sem a exclusão */
  }
}
