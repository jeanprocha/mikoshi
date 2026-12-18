/**
 * A CHAVE da sessão na VPS (marco 2): de quem é cada arquivo de `sessoes/`.
 *
 *   sessão sem atividade (onboarding) ou projeto sem executor: `arq-<apelido>`
 *   atividade de projeto com executor:                         `at-<slug>`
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
  return chaveDe(apelido, slug, executorDe(home, apelido, opcoes))
}
