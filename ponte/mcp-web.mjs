// Servidor MCP da Mikoshi: a chamada à web da plataforma com a chave da conversa.
//
// A web só aceita escrita (e a leitura do que é do cliente: VPN, banco) de quem traz a chave que o Jean liberou
// (`mikoshi-web/servidor/chaves.ts`). A conversa do Claude Code tem a sua, guardada no cofre que os agentes da atividade não leem.
// Quem a usa são as ferramentas que gravam (mcp-escrita.mjs), as do ambiente do projeto (mcp-ambiente.mjs) e as que mudam a
// Configuração (mcp-configuracao.mjs); este arquivo existe para todas falarem com a web do mesmo jeito: as mesmas recusas, e a
// chave nunca num texto.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Onde a web escuta na VPS (`MIKOSHI_PORTA`, padrão 47840, só em 127.0.0.1: mikoshi-web/servidor/config.ts). */
export const ENDERECO_DA_WEB = `http://127.0.0.1:${process.env.MIKOSHI_PORTA || 47840}`
export const ESPERA_DA_WEB_MS = 60_000
/** O comando que só o Jean roda, no terminal dele (pede um "sim" digitado): libera a conversa para falar com a web. */
export const COMANDO_DA_CHAVE =
  'ssh -t mikoshi node --no-warnings mikoshi-web/servidor/chave.ts conversa'

const ehTexto = (v) => typeof v === 'string'

/** A chave da conversa, do cofre. `null` quando o Jean ainda não a liberou. */
export function chaveDoCofre(casa) {
  const arquivo = join(casa, 'acessos', '_web', 'chave-do-claude-code')
  if (!existsSync(arquivo)) return null
  const chave = readFileSync(arquivo, 'utf8').trim()
  return /^[0-9a-f]{64}$/.test(chave) ? chave : null
}

/**
 * Devolve a função que chama a web. `fetchFn` (a rede) e `chaveDaConversa` (o padrão lê o cofre) só a suíte troca.
 *
 * A função devolvida faz um pedido à web com a chave da conversa (POST com corpo, ou GET com `metodo: 'GET'`) e devolve
 * `{ status, ok, respondeu, corpo, mensagem }` quando a web respondeu: `ok` é o `ok: true` do corpo (as rotas de escrita o mandam),
 * `respondeu` é só o status 2xx (as rotas que devolvem o dado direto, como a da VPN, não mandam `ok`). Lança, com o texto pronto
 * para o modelo, quando não há chave, quando ela foi recusada ou quando a web não respondeu. `oQue` e `comoConferir` entram nessas
 * mensagens ("abrir atividade" / "veja com listar_atividades se ela nasceu"). A chave nunca entra em texto nenhum. `esperaMs` só
 * muda para o que a web demora de propósito (um teste de rede sobe a VPN e confere endereço por endereço).
 */
export function criarChamadaAWeb({ casa, fetchFn, chaveDaConversa }) {
  const rede = fetchFn ?? fetch
  const lerChave = chaveDaConversa ?? (() => chaveDoCofre(casa))
  return async function chamarAWeb(
    caminho,
    corpoDoPedido,
    { oQue, comoConferir, metodo = 'POST', esperaMs = ESPERA_DA_WEB_MS }
  ) {
    const chave = lerChave()
    if (!chave)
      throw new Error(
        `A conversa ainda não está liberada para ${oQue}, e nada foi feito. Quem libera é o Jean, uma vez, no terminal dele: \`${COMANDO_DA_CHAVE}\` (pede um "sim" digitado). Enquanto isso, ele faz o mesmo pela web da Mikoshi.`
      )
    const controle = new AbortController()
    const prazo = setTimeout(() => controle.abort(), esperaMs)
    let resposta
    try {
      resposta = await rede(`${ENDERECO_DA_WEB}${caminho}`, {
        method: metodo,
        // Sem Origin: a web aceita o pedido local que traz a chave (é o mesmo que ela exige do navegador).
        headers:
          metodo === 'GET'
            ? { 'x-mikoshi-chave': chave }
            : { 'content-type': 'application/json', 'x-mikoshi-chave': chave },
        ...(metodo === 'GET' ? {} : { body: JSON.stringify(corpoDoPedido) }),
        signal: controle.signal
      })
    } catch (e) {
      const porque =
        e?.name === 'AbortError' ? `sem resposta em ${esperaMs / 1000} s` : String(e?.message ?? e)
      // Sem resposta não dá para saber se a web recebeu: repetir às cegas poderia fazer a mesma coisa duas vezes.
      throw new Error(
        `A web da Mikoshi não respondeu (${porque.split(chave).join('***')}). NÃO chame de novo sem conferir: ${comoConferir}, e avise o Jean.`
      )
    } finally {
      clearTimeout(prazo)
    }
    let corpo = null
    try {
      corpo = await resposta.json()
    } catch {
      // resposta sem JSON: vale o status
    }
    if (resposta.status === 401)
      throw new Error(
        `A plataforma recusou a chave da conversa (não liberada, ou revogada), e nada foi feito. Quem libera é o Jean, no terminal dele: \`${COMANDO_DA_CHAVE}\`.`
      )
    const mensagem =
      ehTexto(corpo?.mensagem) && corpo.mensagem
        ? corpo.mensagem
        : `a web respondeu ${resposta.status}`
    return {
      status: resposta.status,
      ok: resposta.ok && corpo?.ok === true,
      respondeu: resposta.ok,
      corpo,
      mensagem
    }
  }
}
