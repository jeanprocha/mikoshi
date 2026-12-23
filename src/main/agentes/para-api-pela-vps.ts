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
 * O endereço é a própria máquina (a VPS aqui, a instância do lado dela)? A régua é UMA só, de `ferramentas-qa.ts` (`ehAlvoDaPropriaMaquina`): a instância
 * a usa para deixar o serviço local dela no caminho de sempre, e a VPS para recusar o pedido que a instância mandou contra o serviço local DELA (a web da
 * Mikoshi, o preview, o executor), mesmo que a ficha liste o endereço.
 */
export { ehAlvoDaPropriaMaquina as ehAlvoDaPropriaVps } from './ferramentas-qa'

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
