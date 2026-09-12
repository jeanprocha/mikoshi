import { useEffect, useRef, useState } from 'react'
import type { EntradaVps } from '../../../../shared/types'
import { useTransporte } from '../../transporte/useTransporte'

const RAIZ_ATIVIDADES = '/home/jean/atividades'
/** G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.3) — a raiz de uma atividade fechada. */
const RAIZ_BACKLOG = '/home/jean/backlog'

export type EstadoListaDocumentos = {
  /** `/home/jean/atividades/<slug>[/subcaminho]` — `null` enquanto o slug da atividade viva ainda não chegou (ver `useTrabalho.ts#slug`). */
  caminho: string | null
  /** O caminho relativo a partir da raiz da atividade — `null` na raiz, `"docs/rascunhos"` duas pastas dentro. */
  subcaminho: string | null
  entradas: EntradaVps[] | null
  erro: string | null
  carregando: boolean
  abrirPasta: (nome: string) => void
  /** Sobe um nível; na raiz não faz nada (o botão "voltar" nem aparece lá). */
  voltar: () => void
}

/**
 * A listagem da aba DOCUMENTO (G.13 §8, docs/G13-PALCO-NO-USO-REAL.md §8) —
 * `/home/jean/atividades/<slug>/`, com navegação em subpastas "no lugar"
 * (nenhuma pilha própria: o CAMINHO é a única fonte de verdade, `voltar` só
 * tira o último segmento). Mesmo padrão de `vps/useVps.ts` (pede sob
 * demanda, casa a resposta pelo `caminho` guardado em ref — nunca um
 * `vps-listagem` de um caminho que o Jean já deixou de olhar) — cuidado
 * citado no plano: como o explorador da aba VPS (`vps/ExploradorVps.tsx`)
 * também escuta `vps-listagem`, os dois só não se confundem porque CADA UM
 * filtra pelo PRÓPRIO caminho pedido, nunca pelo evento cru.
 *
 * Recarrega sozinha quando chega um evento `atividade` do MESMO projeto
 * (§8: "recarrega quando chegar um atividade do mesmo projeto") — a pasta
 * pode ter ganhado um arquivo novo (ex.: `historico.md` nascendo no fim da
 * primeira fase) sem o Jean ter clicado em nada. G.18 (docs/G18-DOCK-LATERAL-
 * DE-ATIVIDADE.md §1.3): esse recarregamento automático só vale para
 * `origem: 'viva'` — uma atividade do backlog já fechou, nada nela muda
 * sozinho.
 *
 * `origem` também decide a RAIZ: `/home/jean/atividades/<slug>` (viva,
 * o padrão) ou `/home/jean/backlog/<slug>` (backlog).
 */
export function useListaDocumentos(
  apelido: string,
  slug: string | null,
  origem: 'viva' | 'backlog' = 'viva'
): EstadoListaDocumentos {
  const transporte = useTransporte()
  const raiz = slug ? `${origem === 'backlog' ? RAIZ_BACKLOG : RAIZ_ATIVIDADES}/${slug}` : null
  const [subcaminho, setSubcaminho] = useState<string | null>(null)
  const caminho = raiz ? (subcaminho ? `${raiz}/${subcaminho}` : raiz) : null

  const [entradas, setEntradas] = useState<EntradaVps[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(false)
  const caminhoRef = useRef<string | null>(null)

  // O slug mudou (trocou a atividade selecionada, ou ela mesma trocou de
  // pasta viva) — volta para a raiz da nova, nunca mantém uma subpasta que
  // pode nem existir lá.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset de UI amarrado a uma prop (o slug), não um efeito com chamada externa — o mesmo padrão de `useTrabalho.ts` ao trocar de `apelidoForcado`.
    setSubcaminho(null)
  }, [slug])

  // O assinante entra ANTES do efeito que dispara o pedido, logo abaixo —
  // não por estética: `transporte.listarVps` pode responder SÍNCRONO (é o
  // caso da captura headless, `duble-preload.js`), e um evento emitido
  // antes de existir alguém ouvindo simplesmente se perde. `vps/useVps.ts`
  // nunca teve esse risco porque quem chama `irPara` é outro componente
  // (`ExploradorVps.tsx`), cujo efeito roda depois dos hooks do useVps já
  // montados — aqui os dois efeitos moram no MESMO hook, então a ORDEM em
  // que são declarados é o que decide quem roda primeiro.
  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind === 'vps-listagem') {
        if (evt.caminho !== caminhoRef.current) return
        setEntradas(evt.entradas)
        setErro(evt.erro ?? null)
        setCarregando(false)
      } else if (
        evt.kind === 'atividade' &&
        origem === 'viva' &&
        evt.resumo?.projeto === apelido &&
        caminhoRef.current
      ) {
        transporte.listarVps(caminhoRef.current)
      }
    })
  }, [transporte, apelido, origem])

  useEffect(() => {
    caminhoRef.current = caminho
    if (!caminho) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- "reseta e pede": o mesmo formato de `vps/useVps.ts#irPara` e do exemplo de busca de dado da própria documentação do React (estado de carregamento antes de uma chamada externa de verdade, `transporte.listarVps`).
    setEntradas(null)
    setErro(null)
    setCarregando(true)
    transporte.listarVps(caminho)
  }, [caminho, transporte])

  function abrirPasta(nome: string): void {
    setSubcaminho((atual) => (atual ? `${atual}/${nome}` : nome))
  }

  function voltar(): void {
    setSubcaminho((atual) => {
      if (!atual) return atual
      const partes = atual.split('/')
      partes.pop()
      return partes.length > 0 ? partes.join('/') : null
    })
  }

  return { caminho, subcaminho, entradas, erro, carregando, abrirPasta, voltar }
}
