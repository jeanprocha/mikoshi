/**
 * A CONFERÊNCIA DAS BASES DE CONHECIMENTO (15/11/2026) — funções puras que o documentador de fundo (`ponte/documentador.mjs`) e o
 * `scripts/conferir-bases.mjs` usam para barrar o que a sessão de documentação escreve ANTES de commitar.
 *
 * Por que existe: o `ARMADILHAS.md` de um repositório foi de 249 para 629 linhas em 25 dias. Era a única porta do documentador, e
 * tudo o que é verdadeiro acabava gravado ali. O pedido ao modelo já fala do teto, mas pedido não segura nada: aqui a máquina
 * mede o tamanho, os ponteiros novos e as ADRs reescritas, e a plataforma recusa o que passou.
 *
 * Só `fs`/`path` e funções puras: o arquivo roda solto na VPS (nunca importa de `src/`). Quem lê o git e o disco é quem chama
 * (`lerAntes`, `lerDepois` e `existe` são injetados).
 */
import { execFileSync } from 'child_process'
import { existsSync, readdirSync } from 'fs'
import { dirname, join, resolve } from 'path'

/** Os tetos de linhas por tipo de arquivo da base de conhecimento (decisão do dono do projeto, 15/11). */
export const TETOS = { armadilhas: 250, claude: 120, readmeDaIA: 40 }

const norm = (c) => String(c ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '')

/** `'armadilhas'` | `'claude'` | `'readmeDaIA'` | `null`, pelo caminho relativo à raiz do repositório (aceita `\` e `/`, caso-insensível). Pura. */
export function tipoDoArquivo(caminho, prefixoIA) {
  const c = norm(caminho).toLowerCase()
  const p = norm(prefixoIA).toLowerCase().replace(/\/+$/, '')
  if (c === `${p}/armadilhas.md`) return 'armadilhas'
  if (c === 'claude.md') return 'claude'
  if (c === `${p}/readme.md`) return 'readmeDaIA'
  return null
}

/** Quantas linhas tem o texto (a quebra final não conta como linha a mais; vazio = 0). Pura. */
export function contarLinhas(texto) {
  const t = String(texto ?? '').replace(/\r\n/g, '\n')
  if (!t) return 0
  const partes = t.split('\n')
  if (partes[partes.length - 1] === '') partes.pop()
  return partes.length
}

/**
 * O arquivo passou do teto? `null` = ok, ou a frase que diz o arquivo, as linhas, o teto e o que fazer. `linhasAntes` é `null`
 * quando o arquivo não existia. Arquivo que já estava ACIMA do teto só pode diminuir (senão a sessão ficaria presa a uma dívida
 * antiga que ela não criou, mas também não pode aumentá-la). Pura.
 */
export function problemaDeTeto({ caminho, prefixoIA, linhasAntes, linhasDepois }) {
  const tipo = tipoDoArquivo(caminho, prefixoIA)
  if (!tipo) return null
  const teto = TETOS[tipo]
  if (linhasDepois <= teto) return null
  const jaAcima = linhasAntes != null && linhasAntes > teto
  if (jaAcima && linhasDepois <= linhasAntes) return null
  if (jaAcima) {
    return `${norm(caminho)} já estava acima do teto (${linhasAntes} linhas, teto ${teto}) e cresceu para ${linhasDepois}: arquivo acima do teto só pode diminuir. Tire um item pelas regras de saída antes de pôr outro.`
  }
  return `${norm(caminho)} passou do teto: ${linhasDepois} linhas, teto ${teto}. Tire um item pelas regras de saída antes de pôr outro, ou deixe o fato para o recado ao chat.`
}

/** Os trechos entre crases que parecem caminho de arquivo (têm `/` e terminam em extensão de 2 a 5 letras), sem repetir. Pura. */
export function caminhosCitados(texto) {
  const achados = []
  for (const m of String(texto ?? '').matchAll(/`([^`\n]+)`/g)) {
    const t = m[1].trim()
    if (!t.includes('/') || /\s/.test(t) || /^https?:/i.test(t)) continue
    if (!/\.[A-Za-z0-9]{2,5}$/.test(t)) continue
    if (/[*?<>{}$]/.test(t)) continue
    if (!achados.includes(t)) achados.push(t)
  }
  return achados
}

/** Os caminhos citados em `depois` que não estavam em `antes` e que `existe(caminho)` nega. Ponteiro velho quebrado não é culpa desta passada. Pura. */
export function ponteirosNovosQuebrados({ antes, depois, existe }) {
  const jaHavia = new Set(caminhosCitados(antes ?? ''))
  return caminhosCitados(depois ?? '').filter((c) => !jaHavia.has(c) && !existe(c))
}

/** Algo além das linhas `Status:` mudou? (ADR aceita não se reescreve: só o status anda.) Pura. */
export function corpoDaAdrMudou({ antes, depois }) {
  const semStatus = (t) =>
    String(t ?? '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .filter((l) => !/^\s*status\s*:/i.test(l))
      .join('\n')
      .trim()
  return semStatus(antes) !== semStatus(depois)
}

/**
 * Junta tudo para a lista de caminhos mudados e devolve os problemas (vazio = ok). `lerAntes(caminho)` devolve o texto anterior
 * ou `null` (não existia); `lerDepois(caminho)` o atual ou `null` (apagado). `existe(caminhoCitado)` recebe o caminho como veio no
 * texto: quem chama decide onde procurar. `raiz` fica na assinatura para quem chama; a conferência em si não toca o disco.
 */
export function conferirMudancas({ raiz, prefixoIA, mudados, lerAntes, lerDepois, existe }) {
  void raiz
  const problemas = []
  const prefixo = norm(prefixoIA).replace(/\/+$/, '')
  for (const caminho of mudados ?? []) {
    const rel = norm(caminho)
    const antes = lerAntes(rel)
    const depois = lerDepois(rel)
    if (depois == null) continue
    const tipo = tipoDoArquivo(rel, prefixo)
    if (tipo) {
      const p = problemaDeTeto({ caminho: rel, prefixoIA: prefixo, linhasAntes: antes == null ? null : contarLinhas(antes), linhasDepois: contarLinhas(depois) })
      if (p) problemas.push(p)
    }
    if (rel.toLowerCase().startsWith(`${prefixo.toLowerCase()}/decisoes/`) && antes != null && corpoDaAdrMudou({ antes, depois })) {
      problemas.push(`${rel} é uma decisão já aceita: só a linha Status pode mudar, o corpo não se edita. Desfaça a edição do corpo e, se a decisão mudou, deixe como pendência no recado ao chat.`)
    }
    const quebrados = ponteirosNovosQuebrados({ antes, depois, existe })
    if (quebrados.length) {
      problemas.push(`${rel} cita caminho que não existe: ${quebrados.map((q) => `\`${q}\``).join(', ')}. Confira com Glob/Grep e corrija ou tire a citação.`)
    }
  }
  return problemas
}

/**
 * O índice dos caminhos rastreados pelo git do repositório e dos irmãos (`git ls-files`, UMA vez por pasta). Um caminho citado
 * existe quando é igual a um arquivo rastreado ou TERMINA em `/<citado>` (o documento cita a partir de uma subpasta de código, ou
 * sem o nome do repositório irmão). Citação sem `/` não usa o índice. Falha do git numa pasta (não é repositório, erro) só deixa
 * a pasta de fora: nunca lança.
 */
export function criarIndiceDeCaminhos({ repositorio, irmaos = [] }) {
  const conhecidos = new Set()
  for (const pasta of [repositorio, ...irmaos].filter(Boolean)) {
    let saida = ''
    try {
      saida = execFileSync('git', ['-c', 'core.quotepath=off', 'ls-files'], { cwd: pasta, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    } catch {
      continue
    }
    for (const linha of saida.split('\n')) {
      const partes = norm(linha).split('/').filter(Boolean)
      // Todos os sufixos com 2 partes ou mais: a busca vira um `Set.has`.
      for (let i = 0; i < partes.length - 1; i++) conhecidos.add(partes.slice(i).join('/'))
    }
  }
  return {
    tem(caminho) {
      const c = norm(caminho)
      return c.includes('/') && conhecidos.has(c)
    }
  }
}

/** As pastas irmãs de `repositorio` (subpastas da pasta-mãe com `.git`), sem ele mesmo. Falha de leitura = nenhuma. */
export function acharIrmaos(repositorio) {
  const mae = dirname(resolve(repositorio))
  try {
    return readdirSync(mae, { withFileTypes: true })
      .filter((d) => d.isDirectory() && join(mae, d.name) !== resolve(repositorio) && existsSync(join(mae, d.name, '.git')))
      .map((d) => join(mae, d.name))
  } catch {
    return []
  }
}

/** Onde a `.IA` de um repositório mora, relativo à raiz (`docs/.IA`, ou `.IA` quando só a antiga existe), ou `null`. Para o CLI. */
export function acharPastaIA(pastaRepositorio) {
  if (existsSync(join(pastaRepositorio, 'docs', '.IA'))) return 'docs/.IA'
  if (existsSync(join(pastaRepositorio, '.IA'))) return '.IA'
  return null
}
