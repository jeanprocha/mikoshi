import type { CorLinha } from './useStatusLinha'
import type { EstadoVitrine } from './useVitrine'
import type { RelogioFase } from './useRelogioDeFase'

/**
 * G.14 onda 3 (docs/G14-REVISAO-DO-FRONTEND.md §2 item 7;
 * docs/G14-AUDITORIA.md §11): o que `PainelAgora.tsx` calculava (a frase da
 * fase em curso, o pin ferramenta·modelo·esforço) — extraído aqui porque
 * agora DOIS lugares montam a mesma faixa "ao vivo" do cabeçalho do chat: a
 * Ilha (`Ilha.tsx`, com `useMikoshiRuntime`/`useStatusLinha`/`useRelogioDeFase`)
 * e a mesa (`Mesa.tsx`, sem microfone, mas com os MESMOS `useVitrine`/
 * `useStatusLinha`/`useRelogioDeFase` — uma verdade só, §0.3.2, em vez de a
 * mesa reinventar a leitura do estado por conta própria).
 *
 * G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7): `tempo` (a string "mm:ss" já
 * formatada) saiu — este objeto agora carrega `inicio`/`correndo` crus
 * (`RelogioFase`, sem tick nenhum). Quem soma o "há mm:ss" ao vivo é
 * `components/FaixaAoVivo.tsx`, com o PRÓPRIO relógio interno — é o que
 * impede o app inteiro de re-renderizar a cada segundo (ver o comentário de
 * `useRelogioDeFase.ts`).
 */
export type FaixaAoVivo = {
  cor: CorLinha
  /** A frase da fase em curso (`instrucao`) ou, sem nenhuma em curso, o rótulo do status (`useStatusLinha`). */
  frase: string
  /** "ferramenta · modelo · esforço · tentativa N" — vazio quando nada disso está disponível. */
  pin: string
  /** `RelogioFase.inicio` — `components/FaixaAoVivo.tsx` soma o "mm:ss" sozinho. */
  inicio: number | null
  /** `RelogioFase.correndo`. */
  correndo: boolean
}

/** 'mcp__mikoshi__ver_a_tela' → 'ver_a_tela' — o prefixo é encanamento. */
function nomeCurto(ferramenta: string): string {
  return ferramenta.replace(/^mcp__.*?__/, '')
}

/** `CorLinha` (`useStatusLinha`) → o modificador `.mk-led-*` — 'cinza' fica sem modificador (apagado). Usado pela faixa ao vivo do cabeçalho (App.tsx). */
export function ledDoStatus(cor: CorLinha): string {
  return cor === 'cinza' ? 'mk-led' : `mk-led mk-led-${cor}`
}

export function montarFaixaAoVivo(
  vitrine: EstadoVitrine,
  rotuloStatus: string,
  corStatus: CorLinha,
  relogio: RelogioFase
): FaixaAoVivo {
  const emCurso = vitrine.atividade?.fases.find((f) => f.estado === 'em-curso')
  const frase = emCurso?.instrucao || rotuloStatus
  const pin = [
    vitrine.ferramenta && nomeCurto(vitrine.ferramenta),
    vitrine.modelo?.replace(/^claude-/, ''),
    vitrine.esforco,
    emCurso && `tentativa ${emCurso.tentativa}`
  ]
    .filter(Boolean)
    .join(' · ')
  return { cor: corStatus, frase, pin, inicio: relogio.inicio, correndo: relogio.correndo }
}
