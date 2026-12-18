/**
 * A CHAVE da sessão na VPS (marco 2): de quem é cada arquivo de `sessoes/`.
 *
 *   sessão sem atividade (onboarding) ou projeto sem executor: `arq-<apelido>`
 *   atividade de projeto com executor:                         `at-<slug>`
 *   atividade de PISTA `vps` de projeto com executor:          `arq-<apelido>` (roda na VPS como se o projeto não tivesse executor)
 *
 * Por que existe: num projeto com executor várias atividades rodam ao mesmo tempo, e com a chave por projeto os cartões, os
 * pedidos e os recados de uma atividade pisariam nos da outra. Projeto sem executor continua com UMA sessão por projeto, e
 * `arq-<apelido>` segue sendo a chave dele. A ponte que roda DENTRO da instância continua usando `arq-<apelido>` (quem
 * traduz é o executor), por isso este módulo só vale para quem lê a VPS: vigia, MCP, tasks, PO.
 *
 * Só imports de Node, de propósito: a web escreve a mesma regra no outro repositório e a tabela de casos do teste tem de ser
 * a mesma nos dois lados.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

/** Slug de atividade: o mesmo padrão do contrato com o executor e a web. */
export const SLUG_DE_ATIVIDADE = /^[a-z0-9][a-z0-9-]{0,159}$/
/** Nome de executor que cabe num caminho (igual ao do vigia: `projetos.json` é editável pela web). */
const NOME_DE_EXECUTOR = /^[A-Za-z0-9._-]{1,40}$/

/** A chave de sessão sem atividade: o apelido vira nome de arquivo, então o que está fora do padrão vira `_`. */
export function chaveDoProjeto(apelido) {
  return `arq-${String(apelido).replace(/[^A-Za-z0-9._-]/g, '_')}`
}

/**
 * A regra pura. `executor` é o nome do executor do projeto (ou vazio). Slug fora do padrão cai em `arq-<apelido>`: uma chave
 * `at-` que a web e o executor não reconhecem apontaria para arquivos que ninguém lê, e cair no canal do projeto é o
 * comportamento de antes do marco 2.
 */
export function chaveDe(apelido, slug, executor) {
  if (executor && typeof slug === 'string' && SLUG_DE_ATIVIDADE.test(slug)) return `at-${slug}`
  return chaveDoProjeto(apelido)
}

/** Caminho do `projetos.json`: o mesmo override que `ambiente.mjs` e o vigia usam. */
export function caminhoDosProjetos(home, projetosJson) {
  return (
    projetosJson || process.env.AMBIENTE_PROJETOS_JSON || join(home, 'mikoshi-web', 'projetos.json')
  )
}

/** O executor do projeto, ou `null`. Nunca lança: arquivo ausente, JSON ruim ou nome inválido = projeto sem executor. */
export function executorDe(home, apelido, { projetosJson } = {}) {
  try {
    const lista = JSON.parse(readFileSync(caminhoDosProjetos(home, projetosJson), 'utf8'))
    if (!Array.isArray(lista)) return null
    const nome = lista.find((x) => x && x.apelido === apelido)?.executor
    return typeof nome === 'string' && NOME_DE_EXECUTOR.test(nome) ? nome : null
  } catch {
    return null
  }
}

/** `chaveDaSessao(home, apelido, slug?)`: a chave da sessão que conduz esta atividade (ou o projeto, sem slug). */
export function chaveDaSessao(home, apelido, slug, opcoes = {}) {
  return chaveDe(apelido, slug, executorEfetivoDe(home, apelido, slug, opcoes))
}

/**
 * AS DUAS PISTAS de um projeto com executor. Cada atividade é da pista `instancia` (roda na instância do executor, como antes)
 * ou da pista `vps` (roda na VPS, como projeto sem executor). A web grava `pista` no `atividade.json` ao abrir; ausente ou
 * com outro valor vale `instancia`. Projeto sem executor não tem pista: o campo é ignorado.
 *
 * A pista efetiva: sem executor no projeto, `null`; com executor, `vps` só se a pista gravada for exatamente `"vps"`.
 */
export function pistaEfetiva(executorDoProjeto, pistaGravada) {
  if (!executorDoProjeto) return null
  return pistaGravada === 'vps' ? 'vps' : 'instancia'
}

/** O executor que conduz ESTA atividade: o do projeto na pista `instancia`, nenhum na pista `vps` ou sem executor. */
export function executorEfetivo(executorDoProjeto, pistaGravada) {
  return pistaEfetiva(executorDoProjeto, pistaGravada) === 'instancia' ? executorDoProjeto : null
}

/**
 * Lê a `pista` gravada no `atividade.json` da atividade: em `atividades/<slug>` e, só se ele NÃO EXISTE lá, em `backlog/<slug>`
 * (a web grava no backlog antes de a atividade começar). Arquivo que existe mas não se lê (JSON ruim) vale `undefined` e não
 * cai para o backlog: dois lugares decidindo a mesma atividade dariam duas chaves. Slug fora do padrão nunca vira caminho.
 * `undefined` vale `instancia`. Nunca lança.
 */
export function pistaGravadaDe(home, slug) {
  if (typeof slug !== 'string' || !SLUG_DE_ATIVIDADE.test(slug)) return undefined
  for (const pasta of ['atividades', 'backlog']) {
    let texto
    try {
      texto = readFileSync(join(home, pasta, slug, 'atividade.json'), 'utf8')
    } catch (e) {
      if (e && e.code === 'ENOENT') continue
      return undefined
    }
    try {
      const a = JSON.parse(texto)
      return a && typeof a === 'object' ? a.pista : undefined
    } catch {
      return undefined
    }
  }
  return undefined
}

/** Pista efetiva da atividade lida do disco: `null` (projeto sem executor), `"vps"` ou `"instancia"`. */
export function pistaDaAtividade(home, apelido, slug, opcoes = {}) {
  return pistaEfetiva(executorDe(home, apelido, opcoes), pistaGravadaDe(home, slug))
}

/** O executor EFETIVO da atividade (item 3 do contrato das pistas): é ele que decide a chave e quem a vigia. */
export function executorEfetivoDe(home, apelido, slug, opcoes = {}) {
  return executorEfetivo(executorDe(home, apelido, opcoes), pistaGravadaDe(home, slug))
}
