#!/usr/bin/env node
// Espera o próximo cartão de uma atividade para o Jean (05/12/2026).
//
// Decisão do Jean (02/12): os cartões da Mikoshi aparecem na conversa do Claude Code. A sessão só age quando alguma coisa a chama, e o
// servidor MCP não tem como falar primeiro. Este script é o despertador: a sessão o roda em SEGUNDO PLANO logo depois de abrir a
// atividade (ou de responder um cartão), e o cliente a acorda quando ele termina. Ele termina quando:
//   - a atividade abriu um cartão para o Jean  -> {"evento":"cartao", ...}
//   - a atividade acabou (concluída, cancelada) -> {"evento":"fim", ...}
//   - passou o prazo sem nada                   -> {"evento":"tempo", ...}  (é só rodar de novo)
//   - a atividade não existe                    -> {"evento":"sem-atividade", ...}
// Só LÊ o disco da plataforma, de poucos em poucos segundos: não responde cartão, não liga nada. O cartão que ainda está na conferência
// do chat da web (atividade que tem esse chat) não conta até a web soltá-lo, senão a sessão o mostraria antes de ele ser do Jean.
//
//   node esperar-cartao.mjs <atividade> [--minutos N] [--home <dir>]
//
// O prazo padrão fica abaixo do teto de 2 h que o Claude Code dá a um comando em segundo plano.

import { readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { cartaoDoProjeto, lerAtividade, situacaoDe } from './mcp-leitura.mjs'
import { chaveDe, executorDe } from './chave-da-sessao.mjs'

export const MINUTOS_PADRAO = 100
const PASSO_MS = 3000
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,159}$/

/**
 * O cartão já foi respondido? A `.resposta.json` da MESMA chave está ao lado dele. Visto em produção: chamada logo depois de uma
 * resposta devolvia o cartão já respondido, que leva alguns segundos para sumir da VPS quando a sessão é remota (o executor
 * espelha os arquivos de dez em dez segundos). Mesma regra da ponte: resposta com `id` de OUTRA pergunta não é deste cartão, e
 * resposta ilegível ainda conta (escrita no meio quer dizer que a resposta chegou).
 */
function jaRespondido(casa, apelido, slug, cartao) {
  const chave = chaveDe(apelido, slug, executorDe(casa, apelido))
  let texto
  try {
    texto = readFileSync(join(casa, 'mikoshi-ponte', 'sessoes', `${chave}.resposta.json`), 'utf8')
  } catch {
    return false
  }
  try {
    const r = JSON.parse(texto)
    return !(r && typeof r.id === 'string' && r.id && r.id !== cartao.id)
  } catch {
    return true
  }
}

/** O que há para dizer AGORA sobre a atividade, ou `null` se é para continuar esperando. Pura sobre o disco. */
export function olhar({ casa, slug, agora = Date.now() }) {
  const achada = lerAtividade(casa, slug)
  if (!achada)
    return {
      evento: 'sem-atividade',
      atividade: slug,
      oQueFazer: 'A atividade não existe. Confira o nome com listar_atividades.'
    }
  if (situacaoDe(achada.a, achada.raiz) === 'fechada')
    return {
      evento: 'fim',
      atividade: slug,
      estado: achada.a.estado,
      oQueFazer: 'A atividade acabou. Leia como ela fechou com ver_atividade e conte ao Jean.'
    }
  const cartao =
    typeof achada.a.apelido === 'string'
      ? cartaoDoProjeto(casa, achada.a.apelido, agora, slug)
      : null
  if (!cartao || cartao.atividade !== slug || cartao.emConferenciaNaWeb) return null
  if (jaRespondido(casa, achada.a.apelido, slug, cartao)) return null
  return {
    evento: 'cartao',
    atividade: slug,
    cartao: {
      id: cartao.id,
      tipo: cartao.tipo,
      pede: cartao.pede,
      de: cartao.de,
      desde: cartao.desde
    },
    oQueFazer:
      'Há um cartão esperando o Jean. Leia-o inteiro com ver_atividade (e o que ele cita, com ler_documento). Depois, na mesma fala e ANTES de chamar responder_cartao, escreva ao Jean o que o cartão pede e a sua recomendação com o porquê: sem isso ele só vê o cartão de permissão.'
  }
}

/** Espera até haver o que dizer ou o prazo acabar. `dormir` e `agora` só o teste troca. */
export async function esperarCartao({
  casa,
  slug,
  minutos = MINUTOS_PADRAO,
  passoMs = PASSO_MS,
  agora = Date.now,
  dormir = (ms) => new Promise((ok) => setTimeout(ok, ms))
}) {
  const fim = agora() + minutos * 60_000
  for (;;) {
    const r = olhar({ casa, slug, agora: agora() })
    if (r) return r
    if (agora() >= fim)
      return {
        evento: 'tempo',
        atividade: slug,
        minutos,
        oQueFazer:
          'Nenhum cartão abriu neste prazo e a atividade segue em curso. Veja o andamento com ver_atividade e rode este comando de novo, em segundo plano, para continuar esperando.'
      }
    await dormir(passoMs)
  }
}

function argumentos(argv) {
  const o = {
    slug: undefined,
    minutos: MINUTOS_PADRAO,
    casa: process.env.MIKOSHI_HOME || homedir()
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--minutos') o.minutos = Number(argv[++i])
    else if (a === '--home') o.casa = argv[++i]
    else if (!a.startsWith('--') && o.slug === undefined) o.slug = a
    else return { erro: `argumento desconhecido: ${a}` }
  }
  if (typeof o.slug !== 'string' || !SLUG_RE.test(o.slug))
    return { erro: 'diga o nome (slug) da atividade' }
  if (!Number.isFinite(o.minutos) || o.minutos <= 0 || o.minutos > 115)
    return { erro: '--minutos: de 1 a 115 (o comando em segundo plano do Claude Code vai até 2 h)' }
  if (typeof o.casa !== 'string' || !o.casa) return { erro: '--home: falta a pasta' }
  return o
}

// Só roda quando é o arquivo executado: importado (pela suíte e pelo implantador, que importa de verdade todo .mjs que mudou) não faz nada.
let rodandoDireto = false
try {
  rodandoDireto =
    Boolean(process.argv[1]) &&
    import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
} catch {
  // sem argv[1] ou caminho inexistente: é importação
}
if (rodandoDireto) {
  const o = argumentos(process.argv.slice(2))
  if (o.erro) {
    console.error(
      `${o.erro}\nuso: node esperar-cartao.mjs <atividade> [--minutos N] [--home <dir>]`
    )
    process.exit(2)
  }
  const r = await esperarCartao({ casa: o.casa, slug: o.slug, minutos: o.minutos })
  console.log(JSON.stringify(r))
}
