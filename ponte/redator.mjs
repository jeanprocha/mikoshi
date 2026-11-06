#!/usr/bin/env node
/**
 * O redator do diário da atividade (06/11, pedido do Jean; docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md, S3).
 *
 * O servidor da web decide POR REGRA o que o Jean vê (o nível de cada fato do diário); este script só reescreve o TEXTO dos
 * fatos que vieram de texto técnico — o motivo de uma triagem, a fala-marco de um agente, o cartão, a resposta do chat, a fase
 * do plano — numa frase no jeito do Jean. Uma chamada por lote, num modelo barato, sem ferramentas e em um turno.
 *
 * Entrada (stdin): `{ "itens": [{ "id": "...", "tipo": "fato" | "fase", "texto": "..." }] }`.
 * Saída (stdout): `{ "ok": true, "frases": { "<id>": "<frase>" }, "custoUsd": n }` ou `{ "ok": false, "erro": "..." }`.
 * O que o modelo não devolver fica de fora: o servidor mantém o título que já tinha. Nunca derruba o servidor.
 */
import { query } from '@anthropic-ai/claude-agent-sdk'

const MODELO = process.env.MIKOSHI_REDATOR_MODELO || 'claude-haiku-4-5'
/** Teto da frase: cabe numa linha da Linha de passos. */
const TETO = 120

export const INSTRUCOES = [
  'Você reescreve fatos de uma plataforma de desenvolvimento para o dono do produto, o Jean. Ele não é dev e lê rápido.',
  'Para cada item, escreva UMA frase em português do Brasil, simples e direta, com no máximo 120 caracteres:',
  '- diga o que aconteceu ou o que muda no produto, e o que depende do Jean, se depender;',
  '- nunca use caminho de arquivo, número de linha (":123"), hash de commit, nome de função, classe ou variável, comando, crase ou markdown;',
  '- troque jargão por palavras comuns ("rotas" pode ficar; "envelope dados" vira "formato do envio"; "suíte" vira "testes");',
  '- não invente: se o texto não diz, a frase também não diz;',
  '- item do tipo "fase" é uma fase de um plano: diga o que a fase ENTREGA, começando por um verbo ("Cria…", "Corrige…", "Publica…").',
  'Responda SÓ com um objeto JSON, sem nada antes nem depois: {"<id>": "<frase>", ...}, com os mesmos ids que recebeu.'
].join('\n')

/** O prompt de um lote: as instruções e os itens, cada texto cortado (o fato longo não precisa ir inteiro para virar uma frase). */
export function promptDoLote(itens) {
  const corpo = itens.map((i) => JSON.stringify({ id: i.id, tipo: i.tipo === 'fase' ? 'fase' : 'fato', texto: String(i.texto ?? '').slice(0, 1800) })).join('\n')
  return `${INSTRUCOES}\n\nItens (um JSON por linha):\n${corpo}`
}

/** As frases da resposta: o primeiro objeto JSON do texto, só com ids pedidos e frases de texto, cortadas no teto. */
export function frasesDaResposta(texto, ids) {
  const pedidos = new Set(ids)
  const inicio = texto.indexOf('{')
  const fim = texto.lastIndexOf('}')
  if (inicio < 0 || fim <= inicio) return {}
  let obj
  try {
    obj = JSON.parse(texto.slice(inicio, fim + 1))
  } catch {
    return {}
  }
  const r = {}
  for (const [id, frase] of Object.entries(obj ?? {})) {
    if (!pedidos.has(id) || typeof frase !== 'string') continue
    const f = frase.replace(/`/g, '').replace(/\s+/g, ' ').trim()
    if (!f) continue
    r[id] = f.length > TETO ? `${f.slice(0, TETO - 1)}…` : f
  }
  return r
}

export async function redigir(itens, queryFn = query) {
  if (!Array.isArray(itens) || itens.length === 0) return { ok: true, frases: {}, custoUsd: 0 }
  let texto = ''
  let custoUsd = 0
  for await (const msg of queryFn({ prompt: promptDoLote(itens), options: { model: MODELO, tools: [], allowedTools: [], maxTurns: 1 } })) {
    if (msg.type !== 'result') continue
    if (typeof msg.total_cost_usd === 'number') custoUsd += msg.total_cost_usd
    if (msg.subtype === 'success') texto = String(msg.result ?? '')
  }
  return { ok: true, frases: frasesDaResposta(texto, itens.map((i) => i.id)), custoUsd }
}

async function main() {
  let entrada = ''
  for await (const pedaco of process.stdin) entrada += pedaco
  let itens = []
  try {
    itens = JSON.parse(entrada).itens ?? []
  } catch {
    process.stdout.write(JSON.stringify({ ok: false, erro: 'entrada não é JSON' }))
    return
  }
  try {
    process.stdout.write(JSON.stringify(await redigir(itens)))
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, erro: String(e?.message ?? e).slice(0, 300) }))
  }
}

if (!process.env.MIKOSHI_REDATOR_SEM_MAIN) await main()
