import { useEffect, useRef, useState } from 'react'
import type { ItemTrabalho } from '../../../shared/types'
import { useTransporte } from '../transporte/useTransporte'

/** As três seções do documento (G.13, docs/G13-PALCO-NO-USO-REAL.md item 10) — só as que existirem chegam preenchidas. */
export type PartesDoc = { spec?: string; plano?: string; historico?: string }

/**
 * G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7): `itens` empilhava sem teto
 * enquanto uma sessão remota ficava rodando com o espelho aberto — cada
 * evento `trabalho` (texto/ferramenta/saída) virava `[...prev, evt.item]`
 * para sempre, sem cortar. Mesmo teto de espírito que `ITENS_MAX` (App.tsx)
 * e `AVISOS_MAX` (useVitrine.ts): a lista continua útil por muito mais
 * tempo do que qualquer sessão de verdade dura, e ainda assim não cresce
 * para sempre num palco esquecido aberto.
 */
const ITENS_TRABALHO_MAX = 500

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
 * está fazendo agora. Sem `apelidoForcado` (a mesa, `undefined`), descobre o
 * PRÓPRIO projeto: `trabalhar_no_projeto`/`discovery_projeto` rodam pela
 * ponte sem abrir uma atividade (G7.6) — se o hook só soubesse do projeto
 * pela atividade ativa, um discovery avulso nunca apareceria no espelho
 * (achado testando a etapa, 2026-08-26). Regra de posse: o INÍCIO de uma
 * sessão (`tipo: 'inicio'`) ou uma atividade que vira ativa sempre assume o
 * espelho — a última coisa que começou é o que interessa acompanhar. Uma
 * sessão que termina não perde o espelho: ele continua mostrando o que
 * aconteceu até algo novo começar.
 *
 * `apelidoForcado` (G.13 §6, docs/G13-PALCO-NO-USO-REAL.md §6): a Ilha passa
 * a atividade SELECIONADA no card — quando presente (mesmo `null`, "nenhuma
 * selecionada"), ele manda: a descoberta automática acima desliga, e só os
 * eventos do próprio apelido forçado entram no buffer. `undefined` (o
 * default do parâmetro, o que a mesa passa ao chamar `useTrabalho()` sem
 * argumento) mantém o comportamento de sempre.
 *
 * Assinante próprio de onEvent, mesmo padrão de useVitrine/useStatusLinha/
 * Ajustes. Hidrata com `pedirEspelhoTrabalho`/`pedirDocAtividade` ao trocar
 * de projeto; re-pede o doc a cada evento `atividade` (o .md é append-only,
 * sempre cresce).
 */
export function useTrabalho(apelidoForcado?: string | null): EstadoTrabalho {
  const transporte = useTransporte()
  const [apelido, setApelido] = useState<string | null>(apelidoForcado ?? null)
  const [itens, setItens] = useState<ItemTrabalho[]>([])
  const [doc, setDoc] = useState<string | null>(null)
  const [slug, setSlug] = useState<string | null>(null)
  const [partes, setPartes] = useState<PartesDoc | null>(null)
  const [overview, setOverview] = useState<string | null>(null)
  const apelidoRef = useRef(apelido)
  // Espelha o parâmetro num ref pelo mesmo motivo de `abaDockRef` em
  // App.tsx: o assinante de `onEvent` monta uma vez só (deps `[transporte]`)
  // e precisa saber, na chegada de cada evento, se o modo é "forçado" SEM
  // ler um `apelidoForcado` velho de fechadura (stale closure). Escrito num
  // efeito, não durante o render — mutar um ref no corpo da função é a
  // mesma classe de problema que `Date.now()` em `useRelogioDeFase.ts`.
  const forcadoRef = useRef(apelidoForcado)
  useEffect(() => {
    forcadoRef.current = apelidoForcado
  }, [apelidoForcado])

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

  // O apelido forçado muda (a Ilha trocou/limpou a seleção): decide na hora,
  // sem esperar o próximo evento 'trabalho'/'atividade' para descobrir
  // sozinho — é o que faz o Espelho trocar de conteúdo no MESMO clique que
  // seleciona a linha no card de atividades.
  useEffect(() => {
    if (apelidoForcado === undefined || apelidoForcado === apelidoRef.current) return
    console.info(
      `[obs] trabalho:forcado apelido=${apelidoForcado ?? '-'} (antes=${apelidoRef.current ?? '-'})`
    )
    apelidoRef.current = apelidoForcado
    setApelido(apelidoForcado)
    setItens([])
    setDoc(null)
    setSlug(null)
    setPartes(null)
    setOverview(null)
    if (apelidoForcado) {
      transporte.pedirEspelhoTrabalho(apelidoForcado)
      transporte.pedirDocAtividade(apelidoForcado, 'atividade')
    }
  }, [apelidoForcado, transporte])

  useEffect(() => {
    return transporte.onEvent((evt) => {
      switch (evt.kind) {
        case 'trabalho':
          console.info(`[obs] trabalho:evento apelido=${evt.apelido} tipo=${evt.item.tipo}`)
          // Em modo forçado, quem decide qual projeto é o próprio parâmetro —
          // nunca reassume sozinho num 'inicio' de outro projeto.
          if (forcadoRef.current === undefined && evt.item.tipo === 'inicio') assumir(evt.apelido)
          if (evt.apelido === apelidoRef.current)
            setItens((prev) => {
              const proximo = [...prev, evt.item]
              return proximo.length > ITENS_TRABALHO_MAX
                ? proximo.slice(proximo.length - ITENS_TRABALHO_MAX)
                : proximo
            })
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
          if (!evt.resumo) break
          if (forcadoRef.current !== undefined) {
            // O .md é append-only: qualquer transição de fase da atividade
            // SELECIONADA o fez crescer — mas quem é a selecionada continua
            // sendo decisão da Ilha, não deste evento.
            if (evt.resumo.projeto === apelidoRef.current)
              transporte.pedirDocAtividade(evt.resumo.projeto, 'atividade')
            break
          }
          assumir(evt.resumo.projeto)
          // O .md é append-only: qualquer transição de fase o fez crescer.
          if (evt.resumo.projeto === apelidoRef.current)
            transporte.pedirDocAtividade(evt.resumo.projeto, 'atividade')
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
