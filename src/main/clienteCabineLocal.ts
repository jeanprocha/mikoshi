/**
 * O CLIENTE LOCAL da cabine (docs/G9-CABINE.md, Fase 7a — "a conversa na
 * VPS", 2026-09-09).
 *
 * `CabineService` (cabine.ts) fala com o daemon da cabine (`ponte/cabine.mjs`)
 * por SSH, porque quem o usa é o app no Windows — outra máquina. A conversa
 * que roda `ponte/conversa.mjs` já está NA MESMA VPS que o daemon: não
 * precisa de SSH nenhum, só HTTP direto em 127.0.0.1:47830, exatamente como o
 * próprio `ponte/cabine.mjs` documenta que qualquer chamador local deveria
 * falar com ele.
 *
 * O token é lido de `~/cabine/token` — pelo PRÓPRIO processo da conversa,
 * rodando na VPS. Isso não viola a regra "o token nunca sai da VPS"
 * (docs/G9-CABINE.md, comentário de `cabine.ts`): a regra é sobre o token não
 * atravessar para o Windows, e aqui ele nunca sai da máquina — só é lido por
 * outro processo dela mesma.
 *
 * Implementa o mesmo `ClienteCabine` que `CabineService` — as oito
 * ferramentas (`ferramentasCabine.ts`) não sabem, e não precisam saber, qual
 * dos dois estão chamando.
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AlvoClique, ClienteCabine, RespostaAbas, RespostaCabine, RespostaClique, RespostaLerPagina, RespostaVer } from './ferramentasCabine'

const PORTA_DAEMON = Number(process.env.CABINE_PORTA) || 47830
const HOST = '127.0.0.1'
const TIMEOUT_PADRAO_MS = 20_000
/** `ver`/`navegar` esperam o Chromium carregar página — folga maior (igual a `cabine.ts`). */
const TIMEOUT_LONGO_MS = 35_000

type RespostaDaemon = { ok: boolean; erro?: string; [chave: string]: unknown }

/**
 * Lê `~/cabine/token` a cada chamada, e não uma vez só no construtor: o
 * daemon (`cabine.mjs`, função `garantirToken`) sorteia um token novo se o
 * arquivo não existir, mas nunca o troca depois — então reler é barato
 * (um `readFileSync` local, sem rede) e evita guardar em memória um valor
 * que, no raríssimo caso de alguém apagar e o daemon recriar o arquivo,
 * ficaria desatualizado até o próximo restart deste processo.
 */
function lerToken(diretorioCabine: string): string {
  return readFileSync(join(diretorioCabine, 'token'), 'utf8').trim()
}

async function chamar(
  diretorioCabine: string,
  rota: string,
  corpo: Record<string, unknown>,
  timeoutMs: number
): Promise<RespostaDaemon> {
  const token = lerToken(diretorioCabine)
  const controlador = new AbortController()
  const temporizador = setTimeout(() => controlador.abort(), timeoutMs)
  try {
    const resp = await fetch(`http://${HOST}:${PORTA_DAEMON}/${rota}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo ?? {}),
      signal: controlador.signal
    })
    const texto = await resp.text()
    try {
      return JSON.parse(texto)
    } catch {
      return { ok: false, erro: `a cabine respondeu algo que não é JSON: ${texto.slice(0, 200)}` }
    }
  } catch (err) {
    return { ok: false, erro: `não consegui falar com a cabine local: ${String((err as Error)?.message ?? err)}` }
  } finally {
    clearTimeout(temporizador)
  }
}

/**
 * `diretorioCabine` é injetável para teste seco (`scripts/testar-conversa.mjs`)
 * apontar para um `~/cabine` falso — em produção é sempre `~/cabine` de
 * verdade, na VPS.
 */
export class ClienteCabineLocal implements ClienteCabine {
  constructor(private diretorioCabine: string = join(homedir(), 'cabine')) {}

  async ver(largura?: number): Promise<RespostaVer> {
    const r = await chamar(this.diretorioCabine, 'ver', largura ? { largura } : {}, TIMEOUT_LONGO_MS)
    if (!r.ok) return { ok: false, mensagem: r.erro ?? 'não consegui ver a cabine.' }
    return {
      ok: true,
      base64: String(r.imagemBase64),
      mimeType: String(r.mimeType ?? 'image/jpeg'),
      largura: Number(r.largura),
      altura: Number(r.altura)
    }
  }

  async navegar(url: string): Promise<RespostaCabine> {
    const r = await chamar(this.diretorioCabine, 'navegar', { url }, TIMEOUT_LONGO_MS)
    if (!r.ok) return { ok: false, mensagem: r.erro ?? 'não consegui navegar.' }
    return { ok: true, mensagem: `Naveguei para ${r.url} — título: "${r.titulo}".` }
  }

  async clicar(alvo: AlvoClique, confirmado = false): Promise<RespostaClique> {
    const corpo = { ...(alvo as unknown as Record<string, unknown>), ...(confirmado ? { confirmado: true } : {}) }
    const r = await chamar(this.diretorioCabine, 'clicar', corpo, TIMEOUT_PADRAO_MS)
    if (!r.ok) return { ok: false, mensagem: r.erro ?? 'não consegui clicar.' }
    if (r.precisaConfirmacao) {
      return {
        ok: true,
        mensagem: 'este clique precisa da confirmação do Jean.',
        precisaConfirmacao: true,
        alvoTexto: String(r.alvo ?? '(alvo sem texto identificado)')
      }
    }
    return { ok: true, mensagem: String(r.mensagem ?? 'Cliquei.') }
  }

  async digitar(texto: string): Promise<RespostaCabine> {
    const r = await chamar(this.diretorioCabine, 'digitar', { texto }, TIMEOUT_PADRAO_MS)
    return { ok: Boolean(r.ok), mensagem: r.ok ? String(r.mensagem) : (r.erro ?? 'não consegui digitar.') }
  }

  async teclar(tecla: string): Promise<RespostaCabine> {
    const r = await chamar(this.diretorioCabine, 'teclar', { tecla }, TIMEOUT_PADRAO_MS)
    return { ok: Boolean(r.ok), mensagem: r.ok ? String(r.mensagem) : (r.erro ?? 'não consegui teclar.') }
  }

  async rolar(dx: number, dy: number): Promise<RespostaCabine> {
    const r = await chamar(this.diretorioCabine, 'rolar', { dx, dy }, TIMEOUT_PADRAO_MS)
    return { ok: Boolean(r.ok), mensagem: r.ok ? String(r.mensagem) : (r.erro ?? 'não consegui rolar.') }
  }

  async lerPagina(): Promise<RespostaLerPagina> {
    const r = await chamar(this.diretorioCabine, 'ler_pagina', {}, TIMEOUT_PADRAO_MS)
    if (!r.ok) return { ok: false, mensagem: r.erro ?? 'não consegui ler a página.' }
    return {
      ok: true,
      titulo: String(r.titulo ?? ''),
      url: String(r.url ?? ''),
      texto: String(r.texto ?? ''),
      arvore: Array.isArray(r.arvore) ? r.arvore : []
    }
  }

  async abas(acao?: 'listar' | 'trocar', indice?: number): Promise<RespostaAbas> {
    const r = await chamar(this.diretorioCabine, 'abas', acao ? { acao, indice } : {}, TIMEOUT_PADRAO_MS)
    if (!r.ok) return { ok: false, mensagem: r.erro ?? 'não consegui listar as abas.' }
    return { ok: true, abas: Array.isArray(r.abas) ? r.abas : [] }
  }
}
