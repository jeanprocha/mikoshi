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
/** Teto de cada tópico de uma fase do plano (faz, exemplo, como): o cartão do plano tem espaço para a frase inteira. */
const TETO_DO_TOPICO = 200

export const INSTRUCOES = [
  'Você reescreve fatos de uma plataforma de desenvolvimento para o dono do produto, o Jean. Ele não é dev e lê rápido.',
  'Para cada item, escreva UMA frase em português do Brasil, simples e direta, com no máximo 120 caracteres:',
  '- diga o que aconteceu ou o que muda no produto, e o que depende do Jean, se depender;',
  '- nunca use caminho de arquivo, número de linha (":123"), hash de commit, nome de função, classe ou variável, comando, crase ou markdown;',
  '- troque jargão por palavras comuns ("rotas" pode ficar; "envelope dados" vira "formato do envio"; "suíte" vira "testes");',
  '- não invente: se o texto não diz, a frase também não diz; nada de quando ("ontem", "do dia anterior") que o texto não traz;',
  '- chame cada coisa do produto pelo nome que o texto usa (tarefa é "tarefa", nunca "aba" ou "item"); não troque por sinônimo;',
  '- só diga que o Jean precisa fazer ou validar algo quando o texto pede isso a ele com essas palavras; relato de agente não é pedido ao Jean;',
  '- o assunto da frase é o que foi feito; custo em dólares não entra quando o texto diz o que foi feito (só quando o texto é só o custo);',
  '- README é README (não traduza para "documento de boas-vindas"); número de cartão, de pergunta ou de commit não entra na frase;',
  '- o texto do fato começa por QUEM fez, entre colchetes ("[Techlead]", "[Arquiteta]", "[Chat]", "[Você]"): a frase fala de quem fez, na terceira pessoa ("O techlead parou…"), sem repetir o colchete; "você" é só o Jean, quando é ele quem fez ou quando a ação é dele;',
  '- frase com nome de arquivo, método, classe, caminho ou hash é DESCARTADA: troque por o que aquilo é para quem usa o sistema ("a tela de endereço", "o cadastro do cliente", "os testes");',
  '- item do tipo "fase" é uma fase de um plano e a resposta dele é um OBJETO com três frases: "faz" (o que a fase ENTREGA, começando por um verbo: "Cria…", "Corrige…", "Publica…", com no máximo 100 caracteres),"exemplo" (um caso real tirado do teste da fase: o que a pessoa faz e o que aparece; aqui pode citar o comando que a pessoa digita ou o texto que aparece na tela, entre aspas, mas nunca arquivo, função ou caminho) e "como" (a solução escolhida, em palavras de quem usa o sistema, sem nome de arquivo); se o texto não dá um exemplo, "exemplo" fica vazio.',
  // Regra de gravidade, a mesma de mikoshi-web/servidor/redator.ts (b083f24; avaliação de 14/11, 6.3): o redator exagerou "a publicação não funciona".
  '- não julgue gravidade nem consequência que o texto não diz: [bloqueia], [corrige], [endurece] e [nit] são nomes de nível, não alarme; "não provado" não é "não funciona"; se o texto traz a decisão da Arquiteta, diga a decisão;',
  'Responda SÓ com um objeto JSON, sem nada antes nem depois: {"<id de fato>": "<frase>", "<id de fase>": {"faz": "…", "exemplo": "…", "como": "…"}, ...}, com os mesmos ids que recebeu.'
].join('\n')

/** O prompt de um lote: as instruções e os itens, cada texto cortado (o fato longo não precisa ir inteiro para virar uma frase). */
export function promptDoLote(itens) {
  const corpo = itens.map((i) => JSON.stringify({ id: i.id, tipo: i.tipo === 'fase' ? 'fase' : 'fato', texto: String(i.texto ?? '').slice(0, 1800) })).join('\n')
  return `Itens (um JSON por linha):\n${corpo}`
}

/** As frases da resposta: o primeiro objeto JSON do texto, só com ids pedidos e frases de texto, cortadas no teto. */
export function frasesDaResposta(texto, ids, fases = new Set()) {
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
    // 06/11 (plano por tópicos): a fase volta como objeto {faz, exemplo, como}; segue ao servidor como JSON em texto, com o
    // "faz" passando pelas mesmas regras da frase. Sem "faz" aproveitável, a fase fica sem frase (o servidor usa o nome).
    if (pedidos.has(id) && fases.has(id) && frase && typeof frase === 'object') {
      const limpo = (v, teto, comando = false) => {
        let t = typeof v === 'string' ? v.replace(/`/g, '').replace(/\s+/g, ' ').trim() : ''
        if (!t || (comando ? caminhoOuHash(t) : tecnica(t))) return ''
        return t.length > teto ? `${t.slice(0, teto - 1)}…` : t
      }
      // 06/11 (terceira atividade teste): o "faz" das fases 2 e 4 passou de 120 e saiu cortado em "…" no cartão do plano. No
      // cartão cabe a frase inteira; o teto dele é o do "como".
      let faz = limpo(frase.faz, TETO_DO_TOPICO).replace(/^(?:(?:o|a)\s+(?:techlead|dev|arquiteta|qa|plataforma|revisor)|você)\s+/i, '')
      faz = faz.charAt(0).toUpperCase() + faz.slice(1)
      if (!faz) continue
      r[id] = JSON.stringify({ faz, exemplo: limpo(frase.exemplo, TETO_DO_TOPICO, true), como: limpo(frase.como, TETO_DO_TOPICO) })
      continue
    }
    if (!pedidos.has(id) || typeof frase !== 'string') continue
    // 06/11, prova na 6.2: o modelo repetia o "[Chat]" da entrada e escrevia "[Você]" até nas fases.
    let f = frase.replace(/`/g, '').replace(/^\s*\[[^\]]{1,20}\]\s*/, '').replace(/\s+/g, ' ').trim()
    // A fase diz o que entrega, começando pelo verbo; o modelo punha "O techlead remove…", "Você roda…".
    if (fases.has(id)) {
      f = f.replace(/^(?:(?:o|a)\s+(?:techlead|dev|arquiteta|qa|plataforma|revisor)|você)\s+/i, '')
      f = f.charAt(0).toUpperCase() + f.slice(1)
    }
    if (!f || tecnica(f)) continue
    r[id] = f.length > TETO ? `${f.slice(0, TETO - 1)}…` : f
  }
  return r
}

/**
 * A frase que ainda fala a língua do código não serve: o servidor fica com o título de regra. Na prova da 6.2 o modelo
 * escreveu "Completa o docblock do método noBrasil() em PaisDoEndereco.php" apesar da instrução.
 */
export function tecnica(frase) {
  // 06/11 (segunda atividade teste): o número do cartão (só dígitos) passava por hash e a frase boa era descartada; e
  // "adiarPrazo" passava por não ter parênteses. Hash tem letra; nome em camelCase é de código.
  return /\b[\w-]+\.(php|ts|tsx|js|mjs|json|md|py|sql|sh|yml|yaml)\b/i.test(frase) || /\w\(\)/.test(frase) || /::|=>|->/.test(frase) || /(^|\s)\/[\w.-]+\/[\w./-]+/.test(frase) || ehHash(frase) || /\b[a-z]+[A-Z][A-Za-z]*\b/.test(frase)
}

/** Um hash de commit: 7 a 40 caracteres hexadecimais com pelo menos uma letra (o número de um cartão é só dígitos). */
const ehHash = (frase) => /\b(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/.test(frase)

/** O exemplo pode citar o comando que a pessoa digita; caminho de arquivo e hash continuam fora. */
export function caminhoOuHash(frase) {
  return /\b[\w-]+\.(php|ts|tsx|js|mjs|json|py|sql|sh|yml|yaml)\b/i.test(frase) || /(^|\s)\/[\w.-]+\/[\w./-]+/.test(frase) || ehHash(frase)
}

export async function redigir(itens, queryFn = query) {
  if (!Array.isArray(itens) || itens.length === 0) return { ok: true, frases: {}, custoUsd: 0 }
  let texto = ''
  let custoUsd = 0
  // 06/11, medido na VPS: com o padrão do SDK uma chamada de 2 itens custou US$ 0,06 — o prompt inteiro do Claude Code, os
  // servidores MCP e ~1.000 tokens de raciocínio por frase. O redator não usa ferramenta, não lê o projeto e não precisa pensar:
  // o sistema é só a instrução dele, sem configuração do disco nem MCP, e sem raciocínio. 10 itens: US$ 0,0046.
  const opcoes = { model: MODELO, systemPrompt: INSTRUCOES, settingSources: [], mcpServers: {}, strictMcpConfig: true, agents: {}, maxThinkingTokens: 0, tools: [], allowedTools: [], maxTurns: 1 }
  for await (const msg of queryFn({ prompt: promptDoLote(itens), options: opcoes })) {
    if (msg.type !== 'result') continue
    if (typeof msg.total_cost_usd === 'number') custoUsd += msg.total_cost_usd
    if (msg.subtype === 'success') texto = String(msg.result ?? '')
  }
  return { ok: true, frases: frasesDaResposta(texto, itens.map((i) => i.id), new Set(itens.filter((i) => i.tipo === 'fase').map((i) => i.id))), custoUsd }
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
