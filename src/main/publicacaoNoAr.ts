/**
 * "O que está no ar" — a regra que impede a QA (e o fechamento) de seguir com código velho publicado.
 *
 * Caso real (quinta atividade da REIN, 30/10, PENDENCIAS-V3 1.32 / BG): a QA provou em HOMOLOGAÇÃO um build antigo. O critério C6
 * foi reprovado duas vezes — na 1ª o defeito era real e a fase 11 corrigiu o Web; o techlead chamou `entregar_para_qa` de novo SEM
 * republicar, e a 2ª rodada reprovou pelo mesmo motivo porque o Web no ar era o build das 00:08, anterior à fase 11. Custou 54 min,
 * duas rodadas de QA e as fases 12 e 13. Depois do review final aconteceu de novo: as correções (fases 14–18) foram mergeadas e a
 * atividade concluída sem republicar. Terceira atividade seguida.
 *
 * A plataforma já sabia as duas horas: o índice de escritas do ambiente (`indiceDoAmbiente.ts`) tem a última publicação, e a fase de
 * código tem a hora em que foi julgada ok (`Fase.concluidaEmIso`). Aqui só se compara. Função PURA — o chamador lê o índice e as
 * fases; assim a regra se testa sem disco (`scripts/testar-publicacao-no-ar.mjs`).
 *
 * Inerte onde não há publicação: sem nenhuma entrada `ok` de `publicação`/`envio` DESTA atividade (preview só, documentação,
 * atividade de verificação) a regra não diz nada — não inventa uma exigência de publicar para quem nunca publicou.
 */
import type { EntradaDoIndice } from './indiceDoAmbiente'

/** O que a regra lê de uma fase — `Fase` de `atividades.ts` satisfaz isto sem conversão. */
export type FaseParaPublicacao = {
  numero: number
  nome: string
  estado: string
  repositorio?: string
  documentacao?: boolean
  so_comentario?: boolean
  tipo?: 'ambiente'
  /** ISO da hora em que a fase foi julgada ok. Fase ok gravada antes deste campo não o tem e não pode ser comparada. */
  concluidaEmIso?: string
}

export type PendenciaParaPublicacao = { titulo: string; motivo: string }

export type ResultadoDaPublicacaoNoAr = {
  /** Há publicação nesta atividade e fase de código concluída depois dela (e nenhuma pendência de publicação a libera, no `concluir`). */
  defasada: boolean
  /** Vazia quando não está defasada. */
  mensagem: string
  /** A última entrada `ok` de publicação/envio da atividade; null = a atividade não publicou (regra inerte). */
  ultimaPublicacao: EntradaDoIndice | null
  /** As fases de código ok concluídas DEPOIS da última publicação (mesmo quando uma pendência libera o concluir). */
  fasesDepois: FaseParaPublicacao[]
  /** A pendência que liberou o `concluir` (só com `para: 'concluir'`). */
  liberadaPor: PendenciaParaPublicacao | null
}

/** Pendência em que o Jean decidiu, por escrito, deixar a publicação para depois. */
export const RE_PENDENCIA_DE_PUBLICACAO = /publica/i

const LIMITE_DO_COMANDO = 80

/** HH:MM no relógio do processo — o mesmo de `horaAgora()` (atividades.ts), que é o que o histórico.md e o checklist mostram ao techlead. */
export function horaLocal(iso: string): string {
  const d = new Date(iso)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}

/**
 * Fase que muda o que roda no servidor: está ok e não é de ambiente, de documentação nem ajuste só de comentário. NÃO exige `repositorio`:
 * projeto de uma pasta só não grava o campo (`conferirRepositorioDaFase` o recusa), e a fase dele é tão de código quanto a do multi-repo.
 */
export function ehFaseDeCodigoOk(f: FaseParaPublicacao): boolean {
  // Só comentário: o build publicado se comporta igual — exigir republicação por um comentário seria ruído que ensinaria o techlead a ignorar a recusa.
  return f.estado === 'ok' && f.tipo !== 'ambiente' && f.documentacao !== true && f.so_comentario !== true
}

export function ultimaPublicacaoDaAtividade(entradas: readonly EntradaDoIndice[], slug: string): EntradaDoIndice | null {
  let ultima: EntradaDoIndice | null = null
  for (const e of entradas) {
    if (e.atividade !== slug || !e.ok || (e.tipo !== 'publicação' && e.tipo !== 'envio')) continue
    const t = Date.parse(e.em)
    if (Number.isNaN(t)) continue
    if (!ultima || t > Date.parse(ultima.em)) ultima = e
  }
  return ultima
}

export function publicacaoDefasada(args: {
  entradasDoIndice: readonly EntradaDoIndice[]
  fases: readonly FaseParaPublicacao[]
  slug: string
  /** Quem pergunta: a QA/entrega (padrão) ou o concluir, que aceita a pendência de publicação. */
  para?: 'qa' | 'concluir'
  pendencias?: readonly PendenciaParaPublicacao[]
}): ResultadoDaPublicacaoNoAr {
  const para = args.para ?? 'qa'
  const ultimaPublicacao = ultimaPublicacaoDaAtividade(args.entradasDoIndice, args.slug)
  if (!ultimaPublicacao) return { defasada: false, mensagem: '', ultimaPublicacao: null, fasesDepois: [], liberadaPor: null }

  const publicadaEm = Date.parse(ultimaPublicacao.em)
  // Fase sem `concluidaEmIso` (ok antes do campo existir) fica de fora: sem hora não há comparação, e bloquear no escuro seria pior que não avisar.
  const fasesDepois = args.fases.filter((f) => ehFaseDeCodigoOk(f) && !!f.concluidaEmIso && Date.parse(f.concluidaEmIso) > publicadaEm)
  if (fasesDepois.length === 0) return { defasada: false, mensagem: '', ultimaPublicacao, fasesDepois: [], liberadaPor: null }

  const liberadaPor = para === 'concluir' ? ((args.pendencias ?? []).find((p) => RE_PENDENCIA_DE_PUBLICACAO.test(p.titulo) || RE_PENDENCIA_DE_PUBLICACAO.test(p.motivo)) ?? null) : null
  if (liberadaPor) return { defasada: false, mensagem: '', ultimaPublicacao, fasesDepois, liberadaPor }

  const quais = fasesDepois.map((f) => `${f.numero} (${f.nome}${f.repositorio ? `, repositório ${f.repositorio}` : ''}) concluída às ${horaLocal(f.concluidaEmIso as string)}`)
  const comando = ultimaPublicacao.comando.length > LIMITE_DO_COMANDO ? `${ultimaPublicacao.comando.slice(0, LIMITE_DO_COMANDO - 1)}…` : ultimaPublicacao.comando
  const noAr = `o que está no ar em "${ultimaPublicacao.ambiente}" é a ${ultimaPublicacao.tipo === 'envio' ? 'última entrega de arquivo' : 'publicação'} das ${horaLocal(ultimaPublicacao.em)} (${comando}), anterior à${fasesDepois.length > 1 ? 's' : ''} fase${fasesDepois.length > 1 ? 's' : ''} ${quais.join('; ')}`
  const mensagem =
    para === 'qa'
      ? `${noAr} — a QA provaria código velho (foi assim que C6 reprovou duas vezes em 30/10). Publique antes: acrescente uma fase de ambiente com o plano de publicação (publicar_no_ambiente) e entregue depois.`
      : `${noAr} — concluir agora deixaria o ambiente com o build anterior (foi assim que a homologação ficou velha em 30/10). Publique antes: acrescente uma fase de ambiente com o plano de publicação (publicar_no_ambiente) e conclua depois. ` +
        'Se o Jean decidiu deixar a publicação para depois, registre essa decisão com registrar_pendencias (título ou motivo dizendo "publicação") e chame concluir_atividade de novo.'
  return { defasada: true, mensagem, ultimaPublicacao, fasesDepois, liberadaPor: null }
}
