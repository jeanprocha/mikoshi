/**
 * G.29 melhorias por agente, bloco 4, item 16 (docs/G29-MELHORIAS-POR-AGENTE.md §1) — o que o discovery da PO pode LER.
 *
 * Por que existe: na primeira atividade real ("Arquivar tarefas", 27/10) o observador da PO foi ao código — `grep` em `src/` e `bin/`, a
 * leitura de `tarefas.js` — e dali a PO tirou uma decisão técnica ("arquivada vira um quarto estado da tarefa"). O olhar de quem vai
 * implementar não é o de quem usa. A PO olha o PRODUTO: README, documentos, a base de conhecimento (menos `environment/`), os textos da
 * interface (arquivos de tradução) e os templates de tela, só para ler os TEXTOS. Código-fonte é da Arquiteta.
 *
 * Módulo PURO, sem importação nenhuma, de propósito: dois consumidores precisam da MESMA régua — `observar_projeto` (recusa barata, antes
 * de abrir o observador) e o envelope (`envelope.ts`, `papel: 'observador-po'`, que decide cada leitura da sessão do observador, inclusive
 * as "leituras de pista" que a Arquiteta não escreveu). Duas réguas seriam a divergência que o envelope existe para evitar.
 *
 * O que NÃO faz: não lê o conteúdo de nada (decide pelo NOME do caminho), e `grep -r` sobre uma pasta permitida ainda enxerga tudo o que
 * há nela (uma pasta `components/` pode ter um `.ts` que não é tela): é a fronteira de um caminho, não de um parser. O contrato do
 * observador da PO diz o resto.
 */

/** O fecho de toda recusa: o caminho de quem precisa saber do código é a Arquiteta. */
export const MOTIVO_PO_NAO_LE_CODIGO = 'a PO olha o produto, não o código: pergunte à Arquiteta'

const EXT_DE_CODIGO = new Set([
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'php', 'py', 'rb', 'go', 'java', 'kt', 'cs', 'rs', 'c', 'cc', 'cpp', 'h', 'hpp',
  'sh', 'bash', 'zsh', 'sql', 'swift', 'dart', 'lua', 'pl', 'scala', 'vue', 'svelte'
])
const EXT_DE_DOCUMENTO = new Set(['md', 'markdown', 'txt', 'rst', 'adoc'])
/** Extensões de template de tela (os textos da interface moram neles). `.vue` e `.blade.php` são tratados à parte. */
const EXT_DE_TEMPLATE = new Set(['html', 'htm', 'ejs', 'hbs', 'twig', 'njk', 'vue'])
const PASTAS_DE_TEXTO_DE_INTERFACE = new Set(['locales', 'locale', 'lang', 'i18n', 'translations'])
/**
 * H (rodada 0 da REIN, 28/10): a guarda "textos de interface" recusou `src/paginas` e `src/router` do Web — os nomes em português e as
 * pastas de rota não estavam aqui. Agora entram `paginas`, `telas`, `vistas`, `componentes`, `layouts` (templates de tela, para ler os
 * TEXTOS) e `router`/`routes`/`rotas` (a tabela de rotas é o mapa do produto: que telas existem e em que endereço).
 */
const PASTAS_DE_TELA = new Set(['pages', 'views', 'screens', 'components', 'templates', 'paginas', 'páginas', 'telas', 'vistas', 'componentes', 'layouts'])
const PASTAS_DE_ROTA = new Set(['router', 'routes', 'rotas'])

/** Separa o caminho em segmentos, já relativo à raiz do projeto quando ela é dada. `..` fica no resultado (quem chama recusa). */
function segmentosDe(caminho: string, raiz?: string): string[] {
  let p = String(caminho).trim().replace(/^['"]+|['"]+$/g, '').replace(/\\/g, '/')
  if (raiz) {
    const r = raiz.replace(/\\/g, '/').replace(/\/+$/, '')
    if (p === r) p = ''
    else if (p.startsWith(`${r}/`)) p = p.slice(r.length + 1)
  }
  return p.split('/').filter((s) => s && s !== '.')
}

/**
 * Por que a PO NÃO pode ler este caminho; `null` quando pode. Vale para arquivo e para pasta (pasta = sem extensão).
 * As regras, na ordem (item 16 da lista):
 *  - `README*`, `*.md` (e .markdown, .txt, .rst) em qualquer lugar;
 *  - `docs/**` e a `.IA/**`, sem código e sem `.IA/environment/` (que é configuração de ambiente, não produto);
 *  - textos de interface: `*.po`, `*.json`/`*.yml` em `locales|locale|lang|i18n|translations`, `*.php` em `lang/`;
 *  - templates de tela: `*.blade.php`, `*.vue`, `*.html`/`*.ejs`/`*.hbs`/`*.twig`, e `*.tsx`/`*.jsx` em `pages|views|screens|components`.
 * Tudo o mais é código ou está fora do que a PO lê.
 */
export function razaoDeRecusaDoCaminho(caminho: string, raiz?: string): string | null {
  const segs = segmentosDe(caminho, raiz)
  if (!segs.length) return 'a raiz do projeto inteira (código incluso)'
  if (segs.includes('..')) return 'um caminho que sobe de pasta'
  const baixo = segs.map((s) => s.toLowerCase())
  const base = baixo[baixo.length - 1]!
  if (baixo.some((s) => s === '.git' || s === 'node_modules' || s === 'vendor')) return 'pasta de dependências ou do git'
  if (base.startsWith('.env')) return 'arquivo de ambiente'
  const naIA = baixo.includes('.ia')
  if (naIA && baixo.includes('environment')) return '.IA/environment é configuração de ambiente, não produto'
  const ponto = base.lastIndexOf('.')
  const ext = ponto > 0 ? base.slice(ponto + 1) : ''
  if (/^readme/.test(base)) return null
  if (EXT_DE_DOCUMENTO.has(ext)) return null
  const naDocs = baixo.includes('docs')
  if ((naDocs || naIA) && !EXT_DE_CODIGO.has(ext)) return null
  const emTextoDeInterface = baixo.some((s) => PASTAS_DE_TEXTO_DE_INTERFACE.has(s))
  const emTela = baixo.some((s) => PASTAS_DE_TELA.has(s))
  const emRota = baixo.some((s) => PASTAS_DE_ROTA.has(s))
  if (ext === 'po' || ext === 'pot') return null
  // H: a tabela de rotas (`src/router/index.ts`, `routes.js`) diz que telas existem e em que endereço — produto, não lógica.
  if (emRota && (ext === 'ts' || ext === 'js' || ext === 'mjs' || !ext)) return null
  if (emTextoDeInterface && (ext === 'json' || ext === 'yml' || ext === 'yaml')) return null
  if (baixo.includes('lang') && ext === 'php') return null
  if (base.endsWith('.blade.php')) return null
  if (EXT_DE_TEMPLATE.has(ext)) return null
  if ((ext === 'tsx' || ext === 'jsx') && emTela) return null
  // Pasta (sem extensão) dentro de uma zona permitida: listar/pesquisar nela é olhar o produto.
  if (!ext && (naDocs || naIA || emTextoDeInterface || emTela)) return null
  if (EXT_DE_CODIGO.has(ext) || ext === 'tsx' || ext === 'jsx') return `"${segs.join('/')}" é código-fonte`
  return `"${segs.join('/')}" está fora de README, docs/, .IA/ (menos environment/), textos de interface e telas`
}

/** Tira o que o shell não interpretaria como encadeamento: o conteúdo entre aspas e os descartes de erro (`2>/dev/null`, `2>&1`). */
function semAspasENosDescartes(cmd: string): string {
  return cmd
    .replace(/'[^']*'/g, "''")
    .replace(/"[^"]*"/g, '""')
    .replace(/\s2>\s*\/dev\/null/g, '')
    .replace(/\s2>&1/g, '')
}

/** Divide uma linha de comando em palavras, respeitando aspas simples e duplas. `null` quando uma aspa ficou aberta. */
function palavrasDo(cmd: string): string[] | null {
  const saida: string[] = []
  let atual = ''
  let aspa: string | null = null
  let temAspas = false
  for (const ch of cmd) {
    if (aspa) {
      if (ch === aspa) aspa = null
      else atual += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      aspa = ch
      temAspas = true
      continue
    }
    if (/\s/.test(ch)) {
      if (atual || temAspas) saida.push(atual)
      atual = ''
      temAspas = false
      continue
    }
    atual += ch
  }
  if (aspa) return null
  if (atual || temAspas) saida.push(atual)
  return saida
}

const LEITORES = new Set(['cat', 'head', 'tail', 'nl', 'wc', 'less', 'more', 'file', 'stat', 'sed', 'jq', 'bat'])
const PESQUISADORES = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag'])
const SO_NOMES = new Set(['ls', 'tree', 'find', 'pwd', 'dir'])
/** As opções que levam um valor SEPARADO (`head -n 5`, `grep -A 2`, `sed -e 's/a/b/'`): sem saber, o valor seria lido como se fosse um caminho. */
function opcoesComValorDe(comando: string): Set<string> {
  if (comando === 'head' || comando === 'tail') return new Set(['-n', '-c', '--lines', '--bytes'])
  if (comando === 'sed') return new Set(['-e', '-f', '--expression', '--file'])
  if (PESQUISADORES.has(comando)) {
    return new Set(['-e', '-f', '-m', '-A', '-B', '-C', '-d', '-g', '-t', '--include', '--exclude', '--exclude-dir', '--include-dir', '--max-count', '--glob', '--type', '--file', '--regexp', '--context', '--after-context', '--before-context'])
  }
  return new Set()
}
/** As opções que dão o padrão (grep) ou o script (sed) no lugar do primeiro argumento. */
const OPCOES_QUE_DAO_O_PADRAO = new Set(['-e', '-f', '--regexp', '--file', '--expression'])
const SUBCOMANDOS_DE_GIT_QUE_MOSTRAM_PRODUTO = new Set(['log', 'status', 'branch', 'tag', 'ls-files', 'rev-parse', 'describe', 'shortlog', 'remote'])

const recusaDoComando = (cmd: string, razao: string): string => `"${cmd.trim()}": ${razao} — ${MOTIVO_PO_NAO_LE_CODIGO}`

/**
 * Este comando de leitura serve à PO? `null` quando sim; o motivo (já com o fecho "a PO olha o produto, não o código") quando não.
 * Só o que lê arquivos ou lista nomes: `cat/head/tail/…`, `grep/rg` COM caminho, `ls/tree/find` (só nomes) e `git log/status/…`
 * sem mostrar diff. Teste, build, qualquer outro programa e qualquer encadeamento ficam fora — a PO não executa nada do projeto.
 */
export function avaliarComandoDaPO(comando: string, raiz?: string): string | null {
  const cmd = String(comando ?? '')
  if (!cmd.trim()) return recusaDoComando(cmd, 'comando vazio')
  if (/[;&|`<>]|\$\(/.test(semAspasENosDescartes(cmd))) return recusaDoComando(cmd, 'um comando por vez, sem encadear (`;`, `&&`, `|`) nem redirecionar')
  const t = palavrasDo(cmd)
  if (!t || !t.length) return recusaDoComando(cmd, 'aspas abertas')
  const primeiro = (t[0] ?? '').replace(/^.*\//, '')

  if (SO_NOMES.has(primeiro)) {
    if (primeiro === 'find' && t.some((x) => ['-exec', '-execdir', '-ok', '-okdir', '-delete'].includes(x))) return recusaDoComando(cmd, 'find só lista nomes aqui (sem -exec nem -delete)')
    return null
  }

  if (primeiro === 'git') {
    let i = 1
    while (i < t.length && t[i]!.startsWith('-')) i += t[i] === '-C' || t[i] === '-c' ? 2 : 1
    const sub = t[i] ?? ''
    if (!SUBCOMANDOS_DE_GIT_QUE_MOSTRAM_PRODUTO.has(sub)) return recusaDoComando(cmd, `\`git ${sub}\` mostra o código; a PO só lê o histórico e o estado (log, status, branch, ls-files)`)
    if (sub === 'log' && t.slice(i + 1).some((x) => /^(-p|--patch|-u|-G|-S|--cc|--diff-filter)/.test(x))) return recusaDoComando(cmd, '`git log` com o diff mostra o código; use só as mensagens')
    return null
  }

  const ehPesquisa = PESQUISADORES.has(primeiro)
  if (!ehPesquisa && !LEITORES.has(primeiro)) {
    return recusaDoComando(cmd, `\`${primeiro || '(vazio)'}\` não é leitura de produto (cat, head, tail, grep, ls, find, git log); a PO não roda teste, build nem programa do projeto`)
  }

  // Os argumentos que não são opção, tirando o valor das opções que levam um.
  const comValor = opcoesComValorDe(primeiro)
  const posicionais: string[] = []
  let padraoDado = false
  let fimDasOpcoes = false
  for (let i = 1; i < t.length; i++) {
    const x = t[i]!
    if (!fimDasOpcoes && x === '--') {
      fimDasOpcoes = true
      continue
    }
    if (!fimDasOpcoes && x.startsWith('-') && x.length > 1) {
      if (comValor.has(x)) {
        i++
        if (OPCOES_QUE_DAO_O_PADRAO.has(x)) padraoDado = true
      } else if (/^--(regexp|file|expression)=/.test(x)) padraoDado = true
      continue
    }
    posicionais.push(x)
  }
  let caminhos = posicionais
  if ((ehPesquisa || primeiro === 'sed' || primeiro === 'jq') && !padraoDado) caminhos = posicionais.slice(1) // o primeiro é o padrão, o script ou o filtro
  if (!caminhos.length) {
    return recusaDoComando(cmd, ehPesquisa ? 'sem caminho, a pesquisa lê o projeto inteiro (código incluso) — aponte docs/, README, .IA/, os textos de interface ou as telas' : 'informe o arquivo a ler')
  }
  for (const c of caminhos) {
    const razao = razaoDeRecusaDoCaminho(c, raiz)
    if (razao) return recusaDoComando(cmd, razao)
  }
  return null
}

/**
 * A decisão do envelope para uma ferramenta da sessão do observador da PO: `null` = pode; texto = o motivo da recusa, que a sessão
 * lê e relata em "Não verifiquei". `Glob` só lista nomes e passa; `Read` e `Grep` olham o caminho; `Bash` passa por `avaliarComandoDaPO`.
 */
export function avaliarLeituraDaPO(ferramenta: string, entrada: Record<string, unknown>, raiz?: string): string | null {
  if (ferramenta === 'Bash') return avaliarComandoDaPO(String(entrada.command ?? ''), raiz)
  if (ferramenta === 'Read') {
    const alvo = String(entrada.file_path ?? entrada.path ?? '')
    const razao = razaoDeRecusaDoCaminho(alvo, raiz)
    return razao ? `ler "${alvo}": ${razao} — ${MOTIVO_PO_NAO_LE_CODIGO}` : null
  }
  if (ferramenta === 'Grep') {
    const alvo = typeof entrada.path === 'string' ? entrada.path : ''
    if (!alvo.trim()) return `Grep sem path: lê o projeto inteiro (código incluso) — aponte docs/, README, .IA/, os textos de interface ou as telas. ${MOTIVO_PO_NAO_LE_CODIGO}`
    const razao = razaoDeRecusaDoCaminho(alvo, raiz)
    return razao ? `pesquisar em "${alvo}": ${razao} — ${MOTIVO_PO_NAO_LE_CODIGO}` : null
  }
  return null
}

/** `observar_projeto` na perna da PO: o primeiro comando da lista que lê código, com o número dele; `null` se todos servem. */
export function primeiroComandoQueLeCodigo(comandos: readonly string[], raiz?: string): string | null {
  for (const [i, c] of comandos.entries()) {
    const motivo = avaliarComandoDaPO(c, raiz)
    if (motivo) return `comando ${i + 1} da lista, ${motivo}`
  }
  return null
}
