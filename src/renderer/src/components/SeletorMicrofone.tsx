import { useEffect, useState } from 'react'
import { Gravador } from '../audio/gravador'

type Props = {
  atual: string | null
  nivel: number
  processamento: boolean
  onEscolher: (deviceId: string) => void
  onAlternarProcessamento: (ligado: boolean) => void
}

/**
 * Escolha do microfone com medidor ao vivo — uma seção dentro do painel de
 * ajustes (docs/G7.8-PALCO.md §7.8.4), sem invólucro ou cabeçalho próprio.
 *
 * Existe porque o "padrão" do Chromium diverge do padrão do Windows: sem
 * escolher explicitamente, o app pode acabar gravando o áudio do PC.
 */
function SeletorMicrofone({
  atual,
  nivel,
  processamento,
  onEscolher,
  onAlternarProcessamento
}: Props): React.JSX.Element {
  const [dispositivos, setDispositivos] = useState<MediaDeviceInfo[]>([])
  const [erro, setErro] = useState<string>()

  useEffect(() => {
    Gravador.listarMicrofones()
      .then(setDispositivos)
      .catch((e) => setErro(String(e)))
  }, [])

  const preenchido = Math.min(100, Math.round(nivel * 1400))

  return (
    <div>
      {/* G.14 onda 3, achado #64: reescrito com tokens `--mk-*` — era o único
          componente do sistema ainda em zinc/cyan cru do Tailwind. */}
      {erro && (
        <p className="mk-pin mb-2" style={{ color: 'var(--mk-vermelho)' }}>
          {erro}
        </p>
      )}

      <div className="ilha-config-mic-lista">
        {dispositivos.length === 0 && <p className="mk-pin">nenhum microfone encontrado</p>}
        {dispositivos.map((d) => {
          const ativo = atual ? d.label === atual : d.deviceId === 'default'
          return (
            <button
              key={d.deviceId}
              onClick={() => onEscolher(d.deviceId)}
              className={`ilha-config-mic-item ${ativo ? 'ilha-config-mic-item-ativo' : ''}`}
              title={ativo ? 'microfone atual' : 'usar este microfone'}
            >
              <span className={ativo ? 'mk-led mk-led-ciano' : 'mk-led'} />
              <span className="ilha-config-mic-item-nome">
                {d.label || `dispositivo ${d.deviceId.slice(0, 8)}`}
              </span>
            </button>
          )
        })}
      </div>

      <div className="ilha-config-mic-medidor-bloco">
        <p className="ilha-config-texto">
          Fale para testar — a barra tem que se mexer (e ficar parada quando só o PC estiver
          tocando):
        </p>
        <div className="ilha-config-mic-medidor">
          <div
            className="ilha-config-mic-medidor-preenchido"
            style={{
              width: `${preenchido}%`,
              background: preenchido > 8 ? 'var(--mk-ciano)' : 'var(--mk-ocioso)'
            }}
          />
        </div>
      </div>

      <label className="ilha-config-opcao ilha-config-mic-processamento" title="Desligado é o recomendado com fone: o cancelador de eco usa o som do PC como referência e pode deixá-lo entrar na gravação.">
        <input
          type="checkbox"
          checked={processamento}
          onChange={(e) => onAlternarProcessamento(e.target.checked)}
        />
        <span>
          processamento do Chromium (eco, ruído, ganho)
          <span className="ilha-config-mic-processamento-nota">
            desligado é o recomendado com fone
          </span>
        </span>
      </label>
    </div>
  )
}

export default SeletorMicrofone
