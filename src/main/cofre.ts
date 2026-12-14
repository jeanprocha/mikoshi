/**
 * O cofre de acessos (`~/acessos`) e os arquivos de configuração dos clientes de banco, vistos pelo caminho RESOLVIDO.
 *
 * Por que existe (revisão de ataque de dezembro/2026): o piso do cofre em `envelope.ts` era uma regex sobre o TEXTO do comando
 * (`~/acessos`, `$HOME/acessos`, `/home/<x>/acessos`). Qualquer variação que o shell resolve para o mesmo lugar passava:
 * `/home/jean/./acessos`, `/home/jean//acessos`, `projetos/../acessos`, `~/acesso*`, `ac''essos`, `cd ~ && cd acessos`. Os agentes
 * rodam com o MESMO usuário do sistema que guarda os segredos, então o envelope é a única parede entre eles e o cofre.
 *
 * Este arquivo só tem a parte PURA (sem `decidir`): resolver um caminho (`~`, `$HOME`, `..`, `.`, `//`, relativo contra uma pasta
 * conhecida), casar um segmento com `glob` e dizer se o resultado cai no cofre ou num arquivo de cliente de banco. Quem percorre o
 * comando (seguindo o `cd`, trecho a trecho) é `envelope.ts`. O que não dá para resolver sem rodar o shell (variável de ambiente,
 * `$(…)`, caminho montado por concatenação dentro de `node -e`/`python -c`) NÃO é adivinhado aqui.
 */

/** O cofre, no texto do comando: as formas explícitas de chegar nele (a mesma regra que sempre houve; agora aplicada também à visão normalizada). */
export const COFRE_NO_TEXTO = /(?:~|\$HOME|\$\{HOME\}|\/home\/[^\s"'/\\]+|\/root)[\\/]acessos(?=[\\/]|["'\s;|&)]|$)/i

/**
 * A casa seguida de variável ou substituição NO PRIMEIRO NÍVEL (`~/$x$y/a`, `$HOME/$(echo acessos)/x`): o tokenizador joga a
 * substituição para um trecho à parte e o operando some do trecho de fora, então só o texto mostra. O nome da pasta é desconhecido e
 * pode ser `acessos`. Um nível abaixo (`~/projetos/$X`) não conta. A substituição pode vir em qualquer ponto do nome
 * (`~/ac$(echo e)ssos`, `~/ac${x}sos`), não só no começo: o resto do nome não diz nada sobre o que ela vira. `:`, `=` e `,` encerram
 * o nome: `PATH=/home/jean/bin:$PATH` é uma lista de pastas, não um nome montado.
 */
export const CASA_E_VARIAVEL_NO_TEXTO = /(?:~|\$HOME|\$\{HOME\}|\/home\/[^\s"'/\\$`]+|\/root)\/[^\s/"'|;&<>()$`:=,]*(?:\$\(|`|\$[A-Za-z_{])/

/** Arquivos que mudam o comportamento de quem tem a senha: o cliente de banco os lê sozinho, de `$HOME` (item B). */
export const ARQUIVOS_DE_CLIENTE_DE_BANCO = ['.my.cnf', '.mylogin.cnf', '.psqlrc', '.pgpass', '.pg_service.conf']
/** Pasta de configuração de cliente MySQL/MariaDB em `~/.config` (`mysql`, `mysql.d`…). */
export const PASTA_DE_CLIENTE_EM_CONFIG = 'mysql'

export const CONFIG_DE_CLIENTE_NO_TEXTO =
  /(?:~|\$HOME|\$\{HOME\}|\/home\/[^\s"'/\\]+|\/root)[\\/](?:\.my\.cnf|\.mylogin\.cnf|\.psqlrc|\.pgpass|\.pg_service\.conf|\.config[\\/]mysql)/i

const EH_GLOB = /[*?[{]/

/** A pasta pessoal que a `raiz` da sessão implica (`/home/jean`), ou `null` quando a raiz não está numa. */
export function homeDe(raiz: string): string | null {
  return /^\/(?:home\/[^/]+|root)(?=\/|$)/.exec(raiz.replace(/\\/g, '/'))?.[0] ?? null
}

/** Resolve `.`, `..` e barras repetidas, sem tocar o disco. Um glob é só texto aqui. */
export function normalizarCaminho(bruto: string): string {
  const plano = bruto.replace(/\\/g, '/').replace(/\/{2,}/g, '/')
  const pilha: string[] = []
  for (const parte of plano.split('/')) {
    if (parte === '.') continue
    if (parte === '..') {
      if (pilha.length > 1) pilha.pop()
      continue
    }
    pilha.push(parte)
  }
  let r = pilha.join('/')
  if (r.length > 1 && r.endsWith('/')) r = r.slice(0, -1)
  return r
}

/** Um segmento de caminho (com `*`, `?`, `[..]`, `{a,b}`) casa com este nome? Sem glob, é igualdade sem caixa. Nunca lança. */
export function segmentoCasa(segmento: string, nome: string): boolean {
  if (!EH_GLOB.test(segmento)) return segmento.toLowerCase() === nome.toLowerCase()
  let r = ''
  for (let i = 0; i < segmento.length; i++) {
    const c = segmento[i]!
    if (c === '*') {
      while (segmento[i + 1] === '*') i++
      r += '.*'
    } else if (c === '?') r += '.'
    else if (c === '[' && segmento.indexOf(']', i + 2) > i + 1) {
      const f = segmento.indexOf(']', i + 2)
      r += `[${segmento.slice(i + 1, f).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`
      i = f
    } else if (c === '{' && segmento.indexOf('}', i + 1) > i) {
      const f = segmento.indexOf('}', i + 1)
      r += `(?:${segmento
        .slice(i + 1, f)
        .split(',')
        .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('|')})`
      i = f
    } else r += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  try {
    return new RegExp(`^${r}$`, 'i').test(nome)
  } catch {
    return false
  }
}

/** O segmento é só coringa (`*`, `**`, `?`…), sem nenhuma letra? Casa com tudo — por isso não vale como pista quando não se sabe a pasta. */
export function soCoringa(segmento: string): boolean {
  return EH_GLOB.test(segmento) && !/[A-Za-z0-9._-]/.test(segmento)
}

export type CaminhoResolvido =
  /** Caminho absoluto, já normalizado (pode conter glob). */
  | { tipo: 'abs'; caminho: string }
  /** Relativo e a pasta de onde ele parte não é conhecida: só o texto normalizado (sem `./` à frente). */
  | { tipo: 'rel'; caminho: string }
  /** Começa numa variável ou substituição que ninguém resolveu (`$X/acessos`, `$(pwd)/acessos`). */
  | { tipo: 'var'; caminho: string }

/** `~`, `~user`, `$HOME` e `${HOME}` à frente do caminho viram a pasta pessoal; sem pasta conhecida, uma sentinela que ainda casa `/home/<x>/`. */
export function expandirCasa(bruto: string, home: string | null): string {
  const t = bruto.replace(/^\$(?:HOME|\{HOME\})(?=[/\\]|$)/, '~')
  const m = /^~([A-Za-z0-9._-]*)(?=[/\\]|$)/.exec(t)
  if (!m) return t
  const resto = t.slice(m[0].length)
  if (m[1]) return `/home/${m[1]}${resto}`
  return `${home ?? '/home/~'}${resto}`
}

export function resolverCaminho(bruto: string, cwd: string | undefined, home: string | null): CaminhoResolvido {
  const t = expandirCasa(bruto.trim(), home)
  if (/^(?:\$|`)/.test(t)) return { tipo: 'var', caminho: normalizarCaminho(t) }
  if (t.startsWith('/') || t.startsWith('\\')) return { tipo: 'abs', caminho: normalizarCaminho(t) }
  if (cwd) return { tipo: 'abs', caminho: normalizarCaminho(`${cwd}/${t}`) }
  return { tipo: 'rel', caminho: t.replace(/^(?:\.\/)+/, '') }
}

/** Parte um caminho absoluto em segmentos e acha onde começa o que há DENTRO da casa (`/home/<u>/X` → X é o índice 3; `/root/X` → 2). */
function indiceDentroDaCasa(p: string[]): number {
  if (segmentoCasa(p[1] ?? '', 'home')) return 3
  if (segmentoCasa(p[1] ?? '', 'root')) return 2
  return -1
}

/**
 * O segmento logo abaixo da casa casa com `nome`? Um segmento com variável ou substituição que ninguém resolveu (`$x$y`, `$(echo …)`)
 * pode ser qualquer coisa, inclusive `acessos`: conta como casa. Só vale neste nível (o nome da pasta logo sob a casa) — `~/projetos/$X`
 * segue livre, e é só o primeiro nível que decide se o cofre foi tocado.
 */
function casaOuVariavel(segmento: string, nome: string): boolean {
  // Só o nome que COMEÇA na variável. A substituição no meio do nome (`ac$(echo e)ssos`) é vista no texto do comando, com a casa por
  // extenso na frente (`CASA_E_VARIAVEL_NO_TEXTO`); aqui ela dava falso positivo em operando que não é caminho (`HEAD:$f`, `X=${X:-}`).
  return /^(?:\$|`)/.test(segmento) || segmentoCasa(segmento, nome)
}

/** O caminho absoluto (talvez com glob) cai dentro do cofre, ou é um glob que casa o cofre ou o que há nele? A própria casa NÃO conta (ver `ehAncestralDoCofre`). */
export function tocaCofre(abs: string): boolean {
  const p = abs.split('/')
  if (p.length < 3) return false
  // `**` em qualquer das três primeiras posições atravessa níveis: qualquer segmento que case `acessos` serve.
  if (p.slice(1, 4).some((s) => s.includes('**'))) return p.slice(1).some((s) => segmentoCasa(s, 'acessos'))
  const i = indiceDentroDaCasa(p)
  if (i < 0 || p.length <= i) return false
  return casaOuVariavel(p[i]!, 'acessos')
}

/**
 * A casa, sem glob: o que é varrido por inteiro contém o cofre. `/` e `/home` ficam de fora de propósito: estão fora do chão de
 * qualquer sessão, e a recusa certa para elas é a do chão ("fora de /home/jean"), que diz o motivo verdadeiro.
 */
export function ehAncestralDoCofre(abs: string): boolean {
  if (EH_GLOB.test(abs)) return false
  return /^\/home\/[^/]+$/.test(abs) || abs === '/root'
}

/** O caminho absoluto é (ou casa) um arquivo de configuração de cliente de banco na casa? */
export function ehConfigDeClienteDeBanco(abs: string): boolean {
  const p = abs.split('/')
  const i = indiceDentroDaCasa(p)
  if (i < 0 || p.length <= i) return false
  const nome = p[i]!
  if ((/^(?:\$|`)/.test(nome) && p.length === i + 1) || ARQUIVOS_DE_CLIENTE_DE_BANCO.some((a) => segmentoCasa(nome, a))) return true
  if (!segmentoCasa(nome, '.config') || p.length <= i + 1) return false
  const sub = p[i + 1]!
  return EH_GLOB.test(sub) ? segmentoCasa(sub, PASTA_DE_CLIENTE_EM_CONFIG) : sub.toLowerCase().startsWith(PASTA_DE_CLIENTE_EM_CONFIG)
}

/**
 * As aspas ANSI-C do bash (`$'…'`) escrevem letra por código: `$'/home/jean/\\x61cessos'` é o cofre e nenhuma regra de texto o vê.
 * Aqui o trecho vira o texto que o shell montaria (hexadecimal, octal e unicode decodificados; `\\n`, `\\t` e `\\r` viram espaço). Só
 * para PROCURAR: o comando que roda é o original.
 */
export function semAspasAnsiC(texto: string): string {
  if (!texto.includes("$'")) return texto
  return texto.replace(/\$'((?:[^'\\]|\\.)*)'/g, (_tudo, corpo: string) =>
    corpo.replace(/\\(x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|U[0-9a-fA-F]{1,8}|[0-7]{1,3}|.)/g, (_escape, s: string) => {
      try {
        if (/^[xuU][0-9a-fA-F]/.test(s)) return String.fromCodePoint(parseInt(s.slice(1), 16))
        if (/^[0-7]/.test(s)) return String.fromCharCode(parseInt(s, 8))
      } catch {
        return ''
      }
      return s === 'n' || s === 't' || s === 'r' ? ' ' : s
    })
  )
}

/**
 * O texto do comando como o shell o veria depois de tirar o que só enfeita o caminho: aspas vazias (`ac''essos`), aspas em volta de
 * pedaço (`"ac"essos`), barra invertida (`ac\essos`), `$HOME`/`${HOME}` (viram `~`), `//`, `/./` e `x/../`. Só serve para PROCURAR
 * (nunca para executar): quem usa casa as regras de texto contra ele, além do texto cru.
 */
export function visaoNormalizada(texto: string): string {
  let v = semAspasAnsiC(texto).replace(/\$\{HOME\}|\$HOME\b/g, '~')
  v = v.replace(/\\(?=[A-Za-z0-9._-])/g, '')
  // `ac''essos` e `ac""essos`: o par vazio some; `"ac"essos` e `'ac'essos`: a aspa que só emenda pedaços de palavra também.
  let antes = ''
  while (antes !== v) {
    antes = v
    v = v.replace(/''|""/g, '').replace(/(\w)(["'])([^"'\s]*)\2(?=[\w/.~*?[{])/g, '$1$3').replace(/(["'])([^"'\s/]*)\1(?=\w)/g, '$2')
  }
  antes = ''
  while (antes !== v) {
    antes = v
    v = v.replace(/\/{2,}/g, '/').replace(/\/\.(?=\/)/g, '').replace(/\/[^/\s'"`$]+\/\.\.(?=\/|$)/g, '')
  }
  return v
}

/**
 * Interpretador com código inline (`node -e`, `python -c`, `perl -e`, `php -r`, `ruby -e`): o caminho costuma ser MONTADO
 * (`os.homedir()+'/acess'+'os'`) e nenhuma regra de texto o vê. Pista barata: o código vai buscar a casa do usuário POR CÓDIGO
 * (`homedir`, `process.env.HOME`, `expanduser`, `getenv`, `os.environ`) E escreve `acessos`, inteiro ou soletrado em pedaços
 * (`'ac'+'essos'`, `"acess"."os"`). Caminho por extenso (`/home/jean/…`, `~/…`) fica de fora de propósito: é da regra de texto, e citá-lo
 * (`/home/jean/projetos/x/acessos.md`) é trabalho normal. Não pega o que não soletra a palavra (`chr(97)`, base64, `ls | grep ^ac`).
 */
export function codigoInlineQueMontaOCofre(codigo: string): boolean {
  const buscaACasaPorCodigo = /homedir|expanduser|getenv|environ/i.test(codigo) || /\bHOME\b/.test(codigo)
  return buscaACasaPorCodigo && /a\W{0,6}c\W{0,6}e\W{0,6}s\W{0,6}s\W{0,6}o\W{0,6}s/i.test(codigo)
}
