import { useEffect, useState } from 'react'
import { useTransporte } from '../../transporte/useTransporte'

/**
 * Três estados possíveis de uma sessão (G.13 §7, docs/G13-PALCO-NO-USO-REAL.md):
 * nunca pedida ainda, viva agora, ou encerrada (processo saiu OU o `spawn`
 * nem chegou a nascer — `erro` distingue os dois casos, ver
 * `PainelTerminal.tsx`).
 */
export type EstadoSessao = 'nunca-aberto' | 'vivo' | 'encerrado'

export type InfoSessaoTerminal = {
  estado: EstadoSessao
  codigoSaida: number | null
  erro: string | null
}

const SESSAO_INICIAL: InfoSessaoTerminal = {
  estado: 'nunca-aberto',
  codigoSaida: null,
  erro: null
}

export type EstadoTerminais = {
  local: InfoSessaoTerminal
  vps: InfoSessaoTerminal
}

/**
 * Só o STATUS de cada sessão — o pontinho ao lado de "Local"/"VPS" e a
 * faixa "sessão encerrada"/"não deu para abrir" no corpo. Quem escreve de
 * verdade os bytes no xterm é `PainelTerminal.tsx`, que assina
 * `terminal-saida`/`terminal-estado` SEPARADAMENTE (duas assinaturas
 * independentes do mesmo evento) só para jogar dados na tela — misturar as
 * duas responsabilidades num hook só faria o componente de desenho depender
 * de um estado React a mais no caminho quente de toda tecla digitada.
 */
export function useTerminais(): EstadoTerminais {
  const transporte = useTransporte()
  const [local, setLocal] = useState<InfoSessaoTerminal>(SESSAO_INICIAL)
  const [vps, setVps] = useState<InfoSessaoTerminal>(SESSAO_INICIAL)

  useEffect(() => {
    const unsubscribe = transporte.onEvent((evt) => {
      if (evt.kind !== 'terminal-estado') return
      const proximo: InfoSessaoTerminal = {
        estado: evt.vivo ? 'vivo' : 'encerrado',
        codigoSaida: evt.codigoSaida ?? null,
        erro: evt.erro ?? null
      }
      if (evt.tipo === 'local') setLocal(proximo)
      else setVps(proximo)
    })
    // G.13 §7 fase B: este hook (e o `PainelTerminal` inteiro) remonta toda
    // vez que a aba TERMINAL da dock fecha e reabre, ou troca para outra aba
    // e volta — sem pedir de novo, uma sessão VPS que continua viva no main
    // (mas cuja aba de dentro nem chegou a montar ainda, ver `criadas` em
    // `PainelTerminal.tsx`) ficaria com o LED apagado até o Jean clicar nela.
    transporte.consultarTerminais()
    return unsubscribe
  }, [transporte])

  return { local, vps }
}
