import { useEffect, useRef, useState } from 'react'
import type { ItemTrabalho } from '../../../shared/types'
import { useTransporte } from '../transporte/useTransporte'

/** As três seções do documento (G.13, docs/G13-PALCO-NO-USO-REAL.md item 10) — só as que existirem chegam preenchidas. */
export type PartesDoc = { spec?: string; plano?: string; historico?: string }

export type EstadoTrabalho = {
  /** O projeto que o espelho está acompanhando agora — null = nada rodou ainda nesta sessão da ilha. */
  apelido: string | null
  itens: ItemTrabalho[]
  /** O `.md` inteiro (SPEC+Plano+Histórico já juntos) — mantido por compatibilidade (a mesa, G.12.2). */
  doc: string | null
  /** O slug da pasta de atividade viva por trás do `doc` atual — discreto, no topo da aba DOCUMENTO. */
  slug: string | null
  /** SPEC/plano/histórico separados (G.13 item 10) — a aba DOCUMENTO mostra em seções, não o `.md` cru. */
  partes: PartesDoc | null
  overview: string | null
  /** Chama sob demanda — a aba DISCOVERY só existe se o Jean clicar nela. */
  pedirOverview: () => void
  /** A chave "atualizar" da aba DOCUMENTO — repete o mesmo pedido (o `.md` é append-only, sempre pode ter crescido). */
  atualizarDoc: () => void
  interromper: () => void
  /** "Assumir" (docs/G7.8-PALCO.md §7.8.6) — fecha os painéis dela e abre o terminal retomando a mesma sessão. */
  assumirTerminal: () => void
  /** Última linha 'fim'/'erro' do buffer — a dock e o espelho usam para saber se ainda está rodando. */
  rodando: boolean
}

/**
 * O espelho de trabalho (docs/G7.8-PALCO.md §7.8.5) — o que a sessão remota
 * está fazendo agora. Descobre o PRÓPRIO projeto em vez de recebê-lo como
 * prop: `trabalhar_no_projeto`/`discovery_projeto` rodam pela ponte sem
 * abrir uma atividade (G7.6) — se o hook só soubesse do projeto pela
 * atividade ativa, um discovery avulso nunca apareceria no espelho (achado
 * testando a etapa, 2026-08-26). Regra de posse: o INÍCIO de uma sessão
 * (`tipo: 'inicio'`) ou uma atividade que vira ativa sempre assume o
 * espelho — a última coisa que começou é o que interessa acompanhar. Uma
 * sessão que termina não perde o espelho: ele continua mostrando o que
 * aconteceu até algo novo começar.
 *
 * Assinante próprio de onEvent, mesmo padrão de useVitrine/useStatusLinha/
 * Ajustes. Hidrata com `pedirEspelhoTrabalho`/`pedirDocAtividade` ao trocar
 * de projeto; re-pede o doc a cada evento `atividade` (o .md é append-only,
 * sempre cresce).
 */
export function useTrabalho(): EstadoTrabalho {
  const transporte = useTransporte()
  const [apelido, setApelido] = useState<string | null>(null)
  const [itens, setItens] = useState<ItemTrabalho[]>([])
  const [doc, setDoc] = useState<string | null>(null)
  const [slug, setSlug] = useState<string | null>(null)
  const [partes, setPartes] = useState<PartesDoc | null>(null)
  const [overview, setOverview] = useState<string | null>(null)
  const apelidoRef = useRef(apelido)

  function assumir(novoApelido: string): void {
    if (apelidoRef.current === novoApelido) return
    console.info(
      `[obs] trabalho:assumiu apelido=${novoApelido} (antes=${apelidoRef.current ?? '-'})`
    )
    apelidoRef.current = novoApelido
    setApelido(novoApelido)
    setItens([])
    setDoc(null)
    setSlug(null)
    setPartes(null)
    setOverview(null)
    transporte.pedirEspelhoTrabalho(novoApelido)
    transporte.pedirDocAtividade(novoApelido, 'atividade')
  }

  useEffect(() => {
    return transporte.onEvent((evt) => {
      switch (evt.kind) {
        case 'trabalho':
          console.info(`[obs] trabalho:evento apelido=${evt.apelido} tipo=${evt.item.tipo}`)
          if (evt.item.tipo === 'inicio') assumir(evt.apelido)
          if (evt.apelido === apelidoRef.current) setItens((prev) => [...prev, evt.item])
          break
        case 'trabalho-espelho':
          console.info(`[obs] trabalho:hidratou apelido=${evt.apelido} itens=${evt.itens.length}`)
          if (evt.apelido === apelidoRef.current) setItens(evt.itens)
          break
        case 'atividade-doc':
          console.info(
            `[obs] trabalho:doc apelido=${evt.apelido} tipo=${evt.tipo} tamanho=${evt.markdown?.length ?? 0}`
          )
          if (evt.apelido !== apelidoRef.current) break
          if (evt.tipo === 'atividade') {
            setDoc(evt.markdown)
            setSlug(evt.slug ?? null)
            setPartes(evt.partes ?? null)
          } else {
            setOverview(evt.markdown)
          }
          break
        case 'atividade':
          if (evt.resumo) {
            assumir(evt.resumo.projeto)
            // O .md é append-only: qualquer transição de fase o fez crescer.
            if (evt.resumo.projeto === apelidoRef.current)
              transporte.pedirDocAtividade(evt.resumo.projeto, 'atividade')
          }
          break
      }
    })
  }, [transporte])

  const ultimo = itens[itens.length - 1]
  // 'estacionado' NÃO entra nesta lista: o envelope negar uma ferramenta não
  // encerra a sessão, ela relata e segue. Enquanto o estacionamento vinha como
  // 'erro', a dock dizia "parou" no meio de uma fase que continuava rodando.
  const rodando = itens.length > 0 && ultimo?.tipo !== 'fim' && ultimo?.tipo !== 'erro'

  return {
    apelido,
    itens,
    doc,
    slug,
    partes,
    overview,
    pedirOverview: () => {
      if (apelido) transporte.pedirDocAtividade(apelido, 'overview')
    },
    atualizarDoc: () => {
      if (apelido) transporte.pedirDocAtividade(apelido, 'atividade')
    },
    interromper: () => {
      if (apelido) transporte.interromperTrabalho(apelido)
    },
    assumirTerminal: () => {
      if (apelido) {
        console.info(`[obs] trabalho:assumir apelido=${apelido}`)
        transporte.assumirTrabalho(apelido)
      }
    },
    rodando
  }
}
