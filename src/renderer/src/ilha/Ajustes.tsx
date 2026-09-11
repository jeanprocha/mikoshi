import { useEffect, useState } from 'react'
import SeletorMicrofone from '../components/SeletorMicrofone'
import { IconeFechar } from '../components/Icones'
import { useTransporte } from '../transporte/useTransporte'
import type { MikoshiRuntime } from './useMikoshiRuntime'

type Props = {
  runtime: MikoshiRuntime
  onFechar: () => void
}

/**
 * O painel de ajustes do palco (docs/G7.8-PALCO.md §7.8.4): configuração sai
 * do cabeçalho do chat e ganha casa própria — um painel lateral, ao lado da
 * coluna de conversa, para ajustar vendo o efeito ao vivo (medidor do
 * microfone, escuta ligando) sem perder o chat de vista. Assinante próprio
 * de onEvent para autostart/contexto-percebendo, no mesmo padrão de
 * useVitrine/useStatusLinha — o main continua sendo a única fonte de
 * verdade, cada consumidor só lê o que precisa.
 */
function Ajustes({ runtime, onFechar }: Props): React.JSX.Element {
  const transporte = useTransporte()
  const [autostart, setAutostart] = useState(false)
  const [percebendoContexto, setPercebendoContexto] = useState(true)

  useEffect(() => {
    void runtime.prepararSeletor()
  }, [runtime])

  useEffect(() => {
    const unsubscribe = transporte.onEvent((evt) => {
      if (evt.kind === 'autostart') setAutostart(evt.ligado)
      else if (evt.kind === 'contexto-percebendo') setPercebendoContexto(evt.ligado)
    })
    transporte.pedirAutostart()
    transporte.pedirContexto()
    return unsubscribe
  }, [transporte])

  return (
    <div className="mikoshi-materializar ilha-ajustes">
      <button className="ilha-chat-fechar" onClick={onFechar} title="Fechar (Esc)">
        <IconeFechar />
      </button>
      <h2 className="mikoshi-mono ilha-ajustes-titulo">AJUSTES</h2>

      <div className="ilha-ajustes-corpo">
        <section className="ilha-ajustes-secao">
          {/* G.14 onda 1, achado #23: título de seção discreta agora é
              `.mk-serigrafia` de verdade — Branco de Serigrafia em vez de
              Cinza Ocioso (2,25:1, reprovava). */}
          <h3 className="mk-serigrafia ilha-ajustes-secao-titulo">MICROFONE</h3>
          <SeletorMicrofone
            atual={runtime.micAtivo}
            nivel={runtime.nivel}
            processamento={runtime.processamento}
            onEscolher={(id) => void runtime.escolherMicrofone(id)}
            onAlternarProcessamento={(v) => void runtime.alternarProcessamento(v)}
          />
        </section>

        <section className="ilha-ajustes-secao">
          <h3 className="mk-serigrafia ilha-ajustes-secao-titulo">SISTEMA</h3>
          <label
            title="Abrir a Mikoshi sozinha quando o Windows ligar. Desligado por padrão — só muda se você marcar."
            className="ilha-ajustes-opcao"
          >
            <input
              type="checkbox"
              checked={autostart}
              onChange={(e) => transporte.definirAutostart(e.target.checked)}
            />
            iniciar com o Windows
          </label>
          <label
            title="Ela percebe janela em foco, o que está tocando e se você está em reunião — entra no turno sem virar ferramenta. Desligar não apaga nada, só congela o que ela já sabia."
            className="ilha-ajustes-opcao"
          >
            <input
              type="checkbox"
              checked={percebendoContexto}
              onChange={(e) => transporte.definirContexto(e.target.checked)}
            />
            ela percebe o PC
          </label>
        </section>
      </div>
    </div>
  )
}

export default Ajustes
