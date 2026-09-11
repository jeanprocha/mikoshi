import { useEffect, useState } from 'react'
import { useTransporte } from '../../transporte/useTransporte'

/**
 * G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — o "assumir" que o terminal
 * embutido consome: qual projeto, e QUANDO (o `nonce`, para o mesmo apelido
 * poder assumir de novo mais tarde e o efeito disparar de novo mesmo sem o
 * apelido ter mudado — ver o comentário grande de `PainelTerminal.tsx`
 * sobre a `key` da sessão `vps`).
 */
export type PedidoAssumir = { apelido: string; nonce: number }

/**
 * Assina `assumir-pronto` (resposta de `trabalho.assumir`, ver
 * `trabalho.ts`) e guarda o pedido pronto para a aba TERMINAL consumir.
 *
 * `Ilha.tsx` é quem decide ABRIR a dock (`definirAbaDock('terminal')`,
 * `App.tsx` — outra assinatura do MESMO evento, independente desta: mesmo
 * padrão de `useAtividades`/`useTrabalho`, cada hook cuida da própria
 * fatia). Este hook só cuida de QUAL projeto/quando, para
 * `PainelTerminal` selecionar a opção `vps` e mandar `abrirTerminal('vps',
 * cols, rows, {assumir: apelido})` no lugar certo.
 *
 * Erro (item 2d do §12 — sessão da arquiteta ainda desconhecida): só um
 * aviso no console. Nada abre — é a regra do próprio evento.
 */
export function useAssumirPedido(): PedidoAssumir | null {
  const transporte = useTransporte()
  const [pedido, setPedido] = useState<PedidoAssumir | null>(null)

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind !== 'assumir-pronto') return
      if (evt.erro) {
        console.warn(`[assumir] ${evt.apelido}: ${evt.erro}`)
        return
      }
      setPedido({ apelido: evt.apelido, nonce: Date.now() })
    })
  }, [transporte])

  return pedido
}
