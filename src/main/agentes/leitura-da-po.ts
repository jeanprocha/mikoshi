/**
 * G.29 melhorias por agente, bloco 4, item 16 (docs/G29-MELHORIAS-POR-AGENTE.md §1) — o que o discovery da PO pode LER.
 *
 * Por que existe: na primeira atividade real ("Arquivar tarefas", 27/10) o observador da PO foi ao código — `grep` em `src/` e `bin/`, a
 * leitura de `tarefas.js` — e dali a PO tirou uma decisão técnica ("arquivada vira um quarto estado da tarefa"). O olhar de quem vai
 * implementar não é o de quem usa. A PO olha o PRODUTO: README, documentos, a base de conhecimento (menos `environment/`), os textos da
 * interface (arquivos de tradução) e os templates de tela, só para ler os TEXTOS. Código-fonte é da Arquiteta.
 *
 * Módulo PURO de propósito: dois consumidores precisam da MESMA régua — `observar_projeto` (recusa barata, antes
 * de abrir o observador) e o envelope (`envelope.ts`, `papel: 'observador-po'`, que decide cada leitura da sessão do observador, inclusive
 * as "leituras de pista" que a Arquiteta não escreveu). Duas réguas seriam a divergência que o envelope existe para evitar. A única
 * importação é o `risco.ts` (também puro, sem import nenhum): o `awk`/`sed` depois de um `|` (E9) é julgado pelo classificador de
 * leitura de sempre, para o furo do `awk 'BEGIN{system(…)}'` não reabrir aqui.
 *
 * O que NÃO faz: não lê o conteúdo de nada (decide pelo NOME do caminho), e `grep -r` sobre uma pasta permitida ainda enxerga tudo o que
 * há nela (uma pasta `components/` pode ter um `.ts` que não é tela): é a fronteira de um caminho, não de um parser. O contrato do
 * observador da PO diz o resto.
 */

import { classificar } from '../risco'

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
/**
 * 14/11 (ponto 5 da avaliação da semana, E9): a PO lê o que a plataforma registrou da atividade — `SPEC.md`, `historico.md`, `QA.md`
 * e `pendencias.json` em `~/backlog/<slug>` e `~/atividades/<slug>` —, e uma pasta dali quando a pesquisa é só em `.md`
 * (`grep -rn x ~/backlog/<slug> --include=*.md`). Antes `pendencias.json` era "fora do que a PO lê" e a pasta, recusada.
 */
const ARQUIVOS_DA_ATIVIDADE = new Set(['spec.md', 'historico.md', 'qa.md', 'pendencias.json'])
function dentroDeAtividadeOuBacklog(caminho: string): { resto: string } | null {
  const p = String(caminho).trim().replace(/^['"]+|['"]+$/g, '').replace(/\\/g, '/')
  const m = /^(?:~|\$HOME|\$\{HOME\}|\/home\/[^/]+|\/root)\/(?:backlog|atividades)\/[^/]+(?:\/(.*))?$/.exec(p)
  return m ? { resto: m[1] ?? '' } : null
}

export function razaoDeRecusaDoCaminho(caminho: string, raiz?: string, opcoes?: { soMd?: boolean }): string | null {
  const segs = segmentosDe(caminho, raiz)
  if (!segs.length) return 'a raiz do projeto inteira (código incluso)'
  if (segs.includes('..')) return 'um caminho que sobe de pasta'
  const baixo = segs.map((s) => s.toLowerCase())
  const base = baixo[baixo.length - 1]!
  if (baixo.some((s) => s === '.git' || s === 'node_modules' || s === 'vendor')) return 'pasta de dependências ou do git'
  if (base.startsWith('.env')) return 'arquivo de ambiente'
  const daAtividade = dentroDeAtividadeOuBacklog(caminho)
  if (daAtividade) {
    if (ARQUIVOS_DA_ATIVIDADE.has(base)) return null
    // a pasta (sem extensão) da atividade, numa pesquisa só em .md
    if (opcoes?.soMd && !/\.[a-z0-9]{1,8}$/.test(base)) return null
  }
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

/**
 * 14/11 (ponto 5 da avaliação da semana, E9): a linha cortada nos encadeamentos (`;`, `&&`, `||`, `|`, quebra de linha) fora de
 * aspas, já sem os descartes de erro (`2>/dev/null`, `2>&1`) — eles saem ANTES de separar as palavras, e não ficam como "caminho"
 * `2>/dev/null` (como ficavam). Cada pedaço diz se veio depois de um `|`. `null` quando sobra algo que a PO não usa: redirecionar
 * (`>`, `<`), substituir (`$(…)`, crase), `&` sozinho (segundo plano), grupo `( … )`, ou aspas abertas.
 */
function pedacosDaLinha(cmd: string): Array<{ texto: string; depoisDePipe: boolean }> | null {
  const pedacos: Array<{ texto: string; depoisDePipe: boolean }> = []
  let atual = ''
  let depoisDePipe = false
  let aspa: string | null = null
  const fechar = (proximoDepoisDePipe: boolean): void => {
    pedacos.push({ texto: atual, depoisDePipe })
    atual = ''
    depoisDePipe = proximoDepoisDePipe
  }
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i]!
    if (aspa) {
      if (aspa === '"' && c === '\\' && i + 1 < cmd.length) {
        atual += c + cmd[++i]
        continue
      }
      if (aspa === '"' && (c === '`' || (c === '$' && cmd[i + 1] === '('))) return null
      if (c === aspa) aspa = null
      atual += c
      continue
    }
    if (c === '\\' && i + 1 < cmd.length) {
      atual += c + cmd[++i]
      continue
    }
    if (c === '"' || c === "'") {
      aspa = c
      atual += c
      continue
    }
    const descarte = /^\s*2>(?:\s*\/dev\/null|&1)(?=\s|$|[;&|])/.exec(cmd.slice(i))
    if (/\s/.test(c) && descarte) {
      i += descarte[0].length - 1
      atual += ' '
      continue
    }
    if (i === 0 && descarte) {
      i += descarte[0].length - 1
      continue
    }
    if (c === ';' || c === '\n') {
      fechar(false)
      continue
    }
    if ((c === '&' || c === '|') && cmd[i + 1] === c) {
      fechar(false)
      i++
      continue
    }
    if (c === '|') {
      fechar(true)
      continue
    }
    if (c === '&' || c === '<' || c === '>' || c === '`' || c === '(' || c === ')' || (c === '$' && cmd[i + 1] === '(')) return null
    atual += c
  }
  if (aspa) return null
  fechar(false)
  return pedacos
}

/** Divide um pedaço de comando em palavras, respeitando aspas simples e duplas (e `\"` dentro das duplas). `null` quando uma aspa ficou aberta. */
function palavrasDo(cmd: string): string[] | null {
  const saida: string[] = []
  let atual = ''
  let aspa: string | null = null
  let temAspas = false
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i]!
    if (aspa) {
      if (aspa === '"' && ch === '\\' && i + 1 < cmd.length && /["\\$`]/.test(cmd[i + 1]!)) atual += cmd[++i]
      else if (ch === aspa) aspa = null
      else atual += ch
      continue
    }
    if (ch === '\\' && i + 1 < cmd.length) {
      atual += cmd[++i]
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
 * sem mostrar diff. Teste, build e qualquer outro programa ficam fora — a PO não executa nada do projeto.
 *
 * 14/11 (ponto 5 da avaliação da semana, E9): leituras permitidas se ENCADEIAM (`;`, `&&`, `||`, `|`) — 33 bloqueios e recusas da
 * PO na semana eram `cat docs/a.md | head`, `ls docs; cat README.md` e o `2>/dev/null` lido como caminho. Cada pedaço passa pela
 * mesma régua; depois de um `|`, só filtro SEM arquivo (grep, head, tail, wc, sort, uniq, cut, awk/sed só leitura), que lê o que o
 * pedaço anterior mostrou. Redirecionar e substituir continuam fora.
 */
export function avaliarComandoDaPO(comando: string, raiz?: string): string | null {
  const cmd = String(comando ?? '')
  if (!cmd.trim()) return recusaDoComando(cmd, 'comando vazio')
  const pedacos = pedacosDaLinha(cmd)
  if (!pedacos) return recusaDoComando(cmd, 'sem redirecionar (`>`, `<`), substituir (`$(…)`) nem rodar em segundo plano — encadear leituras com `;`, `&&` e `|` pode')
  if (pedacos.some((p) => !p.texto.trim() && p.depoisDePipe)) return recusaDoComando(cmd, 'um `|` sem o filtro depois')
  for (const p of pedacos) {
    if (!p.texto.trim()) continue
    const razao = p.depoisDePipe ? avaliarFiltroDaPO(p.texto) : avaliarUmComandoDaPO(p.texto, raiz)
    if (razao) return recusaDoComando(p.texto, razao)
  }
  return null
}

const FILTROS_DEPOIS_DO_PIPE = 'depois de `|` só filtro sem arquivo (grep, head, tail, wc, sort, uniq, cut, awk/sed só leitura)'

/**
 * E9: o filtro depois de um `|` — lê só o que veio do pedaço anterior. `null` quando serve; a razão quando não. Nenhum argumento é
 * arquivo (fora o padrão do grep e o script do awk/sed), e nenhuma opção lê o disco (`grep -r`, `-f`), grava (`sort -o`) ou executa.
 */
function avaliarFiltroDaPO(pedaco: string): string | null {
  const t = palavrasDo(pedaco.trim())
  if (!t || !t.length) return 'aspas abertas'
  const nome = (t[0] ?? '').replace(/^.*\//, '')
  const args = t.slice(1)
  const soltos: string[] = []
  const comValor = (curtas: string, longas: RegExp): boolean => {
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!
      if (a === '--') {
        soltos.push(...args.slice(i + 1))
        return true
      }
      if (/^--/.test(a)) {
        if (!longas.test(a)) return false
        continue
      }
      if (/^-./.test(a)) {
        if (/^-\d+$/.test(a)) continue
        for (let k = 1; k < a.length; k++) {
          const c = a[k]!
          if (VALOR_SEPARADO[nome]?.includes(c)) {
            if (k === a.length - 1) i++
            break
          }
          if (!curtas.includes(c)) return false
        }
        continue
      }
      soltos.push(a)
    }
    return true
  }
  if (nome === 'grep' || nome === 'egrep' || nome === 'fgrep') {
    if (!comValor('EFGPiwxvcnohlLsqmABCe', /^--(?:ignore-case|invert-match|word-regexp|line-regexp|count|line-number|only-matching|no-filename|files-with-matches|quiet|silent|extended-regexp|fixed-strings|basic-regexp|perl-regexp|max-count=\d+|color(?:=\w+)?|colour(?:=\w+)?|regexp=.+|after-context=\d+|before-context=\d+|context=\d+)$/)) return FILTROS_DEPOIS_DO_PIPE
    const padraoPorOpcao = args.some((a) => a === '-e' || /^-[a-zA-Z]*e/.test(a) || a.startsWith('--regexp='))
    return soltos.length === (padraoPorOpcao ? 0 : 1) ? null : FILTROS_DEPOIS_DO_PIPE
  }
  if (nome === 'head' || nome === 'tail') {
    if (!comValor('ncqv', /^--(?:lines|bytes)=\S+$|^--(?:quiet|silent|verbose)$/)) return FILTROS_DEPOIS_DO_PIPE
    return soltos.length === 0 || (soltos.length === 1 && /^[+-]?\d+$/.test(soltos[0]!)) ? null : FILTROS_DEPOIS_DO_PIPE
  }
  if (nome === 'wc') return comValor('lwcmL', /^--(?:lines|words|chars|bytes|max-line-length)$/) && !soltos.length ? null : FILTROS_DEPOIS_DO_PIPE
  if (nome === 'sort') {
    return comValor('bdfghiMnRrsuVzkt', /^--(?:numeric-sort|reverse|unique|ignore-case|human-numeric-sort|version-sort|stable|zero-terminated|general-numeric-sort|month-sort|dictionary-order|ignore-leading-blanks|key=\S+|field-separator=.+)$/) && !soltos.length ? null : FILTROS_DEPOIS_DO_PIPE
  }
  if (nome === 'uniq') return comValor('cdDiuzfsw', /^--(?:count|repeated|all-repeated|ignore-case|unique|zero-terminated|skip-fields=\d+|skip-chars=\d+|check-chars=\d+)$/) && !soltos.length ? null : FILTROS_DEPOIS_DO_PIPE
  if (nome === 'cut') return comValor('dfcbsz', /^--(?:delimiter=.+|fields=\S+|characters=\S+|bytes=\S+|complement|only-delimited|output-delimiter=.*|zero-terminated)$/) && !soltos.length ? null : FILTROS_DEPOIS_DO_PIPE
  if (nome === 'awk' || nome === 'gawk' || nome === 'mawk' || nome === 'nawk' || nome === 'sed') {
    // o script é o primeiro solto (ou o do -e); arquivo depois dele, não. A leitura do script é a do classificador (sem
    // `system(`, sem `print > "x"`, sem `w`/`e` do sed, sem `-i`).
    const ehSed = nome === 'sed'
    if (!comValor(ehSed ? 'nErszue' : 'Fv', ehSed ? /^--(?:quiet|silent|regexp-extended|separate|unbuffered|null-data|posix|expression=.+)$/ : /^--(?:field-separator=.+|assign=.+)$/)) return FILTROS_DEPOIS_DO_PIPE
    const scriptPorOpcao = ehSed && args.some((a) => a === '-e' || /^-[a-zA-Z]*e/.test(a) || a.startsWith('--expression='))
    if (soltos.length !== (scriptPorOpcao ? 0 : 1)) return FILTROS_DEPOIS_DO_PIPE
    return classificar('Bash', { command: pedaco.trim() }).classe === 'livre' ? null : `${nome} só de leitura (sem gravar nem executar)`
  }
  return FILTROS_DEPOIS_DO_PIPE
}

/** Por filtro, as opções curtas cujo valor vem no token seguinte (ou colado no resto do grupo). */
const VALOR_SEPARADO: Record<string, string> = {
  grep: 'mABCe', egrep: 'mABCe', fgrep: 'mABCe', head: 'nc', tail: 'nc', sort: 'kt', uniq: 'fsw', cut: 'dfcb', awk: 'Fv', gawk: 'Fv', mawk: 'Fv', nawk: 'Fv', sed: 'e'
}

/** Um pedaço (sem encadeamento) que lê arquivo ou lista nomes — a régua do item 16, de antes do E9. */
function avaliarUmComandoDaPO(pedaco: string, raiz?: string): string | null {
  const t = palavrasDo(pedaco.trim())
  if (!t || !t.length) return 'aspas abertas'
  const primeiro = (t[0] ?? '').replace(/^.*\//, '')

  if (SO_NOMES.has(primeiro)) {
    if (primeiro === 'find' && t.some((x) => ['-exec', '-execdir', '-ok', '-okdir', '-delete'].includes(x))) return 'find só lista nomes aqui (sem -exec nem -delete)'
    return null
  }

  if (primeiro === 'git') {
    let i = 1
    while (i < t.length && t[i]!.startsWith('-')) i += t[i] === '-C' || t[i] === '-c' ? 2 : 1
    const sub = t[i] ?? ''
    if (!SUBCOMANDOS_DE_GIT_QUE_MOSTRAM_PRODUTO.has(sub)) return `\`git ${sub}\` mostra o código; a PO só lê o histórico e o estado (log, status, branch, ls-files)`
    if (sub === 'log' && t.slice(i + 1).some((x) => /^(-p|--patch|-u|-G|-S|--cc|--diff-filter)/.test(x))) return '`git log` com o diff mostra o código; use só as mensagens'
    return null
  }

  const ehPesquisa = PESQUISADORES.has(primeiro)
  if (!ehPesquisa && !LEITORES.has(primeiro)) {
    return `\`${primeiro || '(vazio)'}\` não é leitura de produto (cat, head, tail, grep, ls, find, git log); a PO não roda teste, build nem programa do projeto`
  }

  // Os argumentos que não são opção, tirando o valor das opções que levam um.
  const comValor = opcoesComValorDe(primeiro)
  const posicionais: string[] = []
  // E9: os `--include` (e o `-g`/`--glob` do rg) da pesquisa — só `*.md` deixa a pesquisa entrar numa pasta de `~/backlog/<slug>`.
  const incluidos: string[] = []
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
        if (x === '--include' || x === '--glob' || x === '-g') incluidos.push(t[i + 1] ?? '')
        i++
        if (OPCOES_QUE_DAO_O_PADRAO.has(x)) padraoDado = true
      } else if (/^--(regexp|file|expression)=/.test(x)) padraoDado = true
      else if (/^--(?:include|glob)=/.test(x)) incluidos.push(x.slice(x.indexOf('=') + 1))
      continue
    }
    posicionais.push(x)
  }
  let caminhos = posicionais
  if ((ehPesquisa || primeiro === 'sed' || primeiro === 'jq') && !padraoDado) caminhos = posicionais.slice(1) // o primeiro é o padrão, o script ou o filtro
  if (!caminhos.length) {
    return ehPesquisa ? 'sem caminho, a pesquisa lê o projeto inteiro (código incluso) — aponte docs/, README, .IA/, os textos de interface ou as telas' : 'informe o arquivo a ler'
  }
  const soMd = ehPesquisa && incluidos.length > 0 && incluidos.every((g) => /^(?:\*\*\/)?\*\.(?:md|markdown)$/i.test(g))
  for (const c of caminhos) {
    const razao = razaoDeRecusaDoCaminho(c, raiz, { soMd })
    if (razao) return razao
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
    // E9: a pasta de `~/backlog/<slug>` ou `~/atividades/<slug>` entra quando o Grep é só em .md (glob `*.md` ou type md).
    const glob = typeof entrada.glob === 'string' ? entrada.glob : ''
    const soMd = /^(?:\*\*\/)?\*\.(?:md|markdown)$/i.test(glob) || entrada.type === 'md' || entrada.type === 'markdown'
    const razao = razaoDeRecusaDoCaminho(alvo, raiz, { soMd })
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
