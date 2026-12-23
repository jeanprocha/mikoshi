/**
 * A ENTRADA do bundle `ponte/api.bundle.mjs`: o que `ponte/api-pela-vps.mjs` precisa para rodar o `chamar_api` de uma atividade de INSTÂNCIA
 * na VPS, com o MESMO código da pista da VPS (`chamarApi`, em `ferramentas-qa.ts`) e não uma cópia.
 *
 * Por que um bundle à parte: `agentes.bundle.mjs` é pequeno de propósito (a ponte o carrega só para decidir a perna) e este arrasta o
 * `ferramentas-qa.ts` inteiro, com o `zod` dentro (o roteador é um módulo solto, sem `node_modules` ao lado).
 */
import { z } from 'zod'
import { chamarApi, ESQUEMA_CHAMAR_API, type DependenciasDaApi, type PortaDeTokens } from './ferramentas-qa'
import type { ContextoDeAgentes } from './ferramentas-techlead'
import { FERRAMENTAS_POR_PAPEL, PAPEIS, type Papel } from './papeis'

export { hostsDeProvaDoProjeto, mascararSegredosConhecidos, segredosDoProjeto, type DependenciasDaApi, type PortaDeTokens, type TokenGuardado } from './ferramentas-qa'
export { ehUrlDePreviewDaPlataforma, pastaDasSessoesDeTela } from '../navegador'
export { projetoPodeTerVpn } from '../estadoDaVpn'

/** Os papéis que têm `chamar_api` na própria lista (a tabela é UMA, `papeis.ts`): a PO, a Arquiteta (plano), o techlead e a QA. */
export function papeisComChamarApi(): Papel[] {
  return PAPEIS.filter((p) => Object.entries(FERRAMENTAS_POR_PAPEL).some(([chave, lista]) => (chave === p || chave.startsWith(`${p}-`)) && (lista as readonly string[]).includes('chamar_api')))
}

/** Os argumentos de `chamar_api` EXATAMENTE como a ferramenta os recebe: campo que o esquema não conhece é recusado, não ignorado. */
const ARGUMENTOS = z.object(ESQUEMA_CHAMAR_API).strict()

/** Confere os argumentos; devolve o motivo (curto, sem eco do valor) ou os argumentos prontos. */
export function conferirArgumentosDaApi(args: unknown): { ok: true; args: z.infer<typeof ARGUMENTOS> } | { ok: false; motivo: string } {
  const r = ARGUMENTOS.safeParse(args)
  if (r.success) return { ok: true, args: r.data }
  const i = r.error.issues[0]
  return { ok: false, motivo: `${i?.path.join('.') || 'args'}: ${i?.message ?? 'inválido'}` }
}

/**
 * O endereço é a própria VPS (`localhost`, `127.0.0.0/8`, `0.0.0.0/8`, `::`, `::1`, o mesmo em IPv6 mapeado)? O canal da instância não pode servir
 * para ela alcançar serviço local da VPS (a web da Mikoshi, o preview, o executor), mesmo que a ficha liste o endereço (a ficha do teste local lista).
 * Só olha o nome literal: o `URL` já normaliza as formas esquisitas (`0x7f.1`, `2130706433`) para o decimal pontuado.
 */
export function ehAlvoDaPropriaVps(url: string): boolean {
  let h: string
  try {
    h = new URL(url).hostname.toLowerCase()
  } catch {
    return false
  }
  h = h.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (h === 'localhost' || h.endsWith('.localhost')) return true
  if (h === '::' || h === '::1') return true
  if (/^(127|0)\.\d+\.\d+\.\d+$/.test(h)) return true
  const mapeado = /^::ffff:(?:([0-9a-f]{1,4}):([0-9a-f]{1,4})|(\d+\.\d+\.\d+\.\d+))$/.exec(h)
  if (mapeado) {
    if (mapeado[3]) return /^(127|0)\./.test(mapeado[3])
    const alto = parseInt(mapeado[1], 16)
    return alto >> 8 === 127 || alto >> 8 === 0
  }
  return false
}

export type EntradaDaApiNaVps = {
  papel: Papel
  args: z.infer<typeof ARGUMENTOS>
  pastaDoProjeto: string
  home: string
  apelido: string
  /** Faz as vezes da pasta da atividade: a prova sai em `<pastaDeSaida>/provas/qa/<n>`. */
  pastaDeSaida: string
  primeiraPasta: number
  portaTokens: PortaDeTokens
  fetchFn?: DependenciasDaApi['fetchFn']
  vpn?: DependenciasDaApi['vpn']
}

/**
 * Roda o `chamarApi` de verdade com um contexto mínimo: o que ele usa de `ContextoDeAgentes` é a atividade ativa (só a pasta), o papel, o `home`/apelido
 * (o `segredos.env`), a pasta do projeto (a ficha) e `emitir` (o rastro do app, que aqui não existe). Sem `hostsExtras` (preview não existe para
 * instância) e sem `sessaoDoPreview`.
 */
export async function chamarApiNaVps(e: EntradaDaApiNaVps): Promise<{ ok: boolean; texto: string }> {
  const ctx = {
    atividades: { obterAtiva: () => ({ pasta: e.pastaDeSaida }) },
    emitir: () => {},
    papelAtual: () => ({ papel: e.papel }),
    validarTetos: () => null,
    pastaDoProjeto: e.pastaDoProjeto,
    home: e.home,
    apelido: e.apelido
  } as unknown as ContextoDeAgentes
  return chamarApi(ctx, e.args, { portaTokens: e.portaTokens, primeiraPasta: e.primeiraPasta, ...(e.fetchFn ? { fetchFn: e.fetchFn } : {}), ...(e.vpn ? { vpn: e.vpn } : {}) })
}
