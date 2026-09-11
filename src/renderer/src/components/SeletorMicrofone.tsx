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
      {erro && <p className="mb-2 text-xs text-red-400">{erro}</p>}

      <div className="mb-3 flex flex-col gap-1">
        {dispositivos.length === 0 && (
          <p className="text-xs text-zinc-500">nenhum microfone encontrado</p>
        )}
        {dispositivos.map((d) => {
          const ativo = atual ? d.label === atual : d.deviceId === 'default'
          return (
            <button
              key={d.deviceId}
              onClick={() => onEscolher(d.deviceId)}
              className={`truncate rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                ativo
                  ? 'bg-cyan-950 text-cyan-200 ring-1 ring-cyan-800'
                  : 'text-zinc-400 hover:bg-zinc-800'
              }`}
            >
              {ativo && <span className="mr-1">●</span>}
              {d.label || `dispositivo ${d.deviceId.slice(0, 8)}`}
            </button>
          )
        })}
      </div>

      <div>
        <p className="mb-1 text-xs text-zinc-500">
          Fale para testar — a barra tem que se mexer (e ficar parada quando só o PC estiver
          tocando):
        </p>
        <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
          <div
            className={`h-full transition-all duration-75 ${
              preenchido > 8 ? 'bg-cyan-500' : 'bg-zinc-600'
            }`}
            style={{ width: `${preenchido}%` }}
          />
        </div>
      </div>

      <label className="mt-3 flex cursor-pointer items-start gap-2 border-t border-zinc-800 pt-2.5">
        <input
          type="checkbox"
          checked={processamento}
          onChange={(e) => onAlternarProcessamento(e.target.checked)}
          className="mt-0.5"
        />
        <span className="text-xs leading-snug text-zinc-400">
          Processamento do Chromium (eco, ruído, ganho)
          <span className="block text-zinc-600">
            Desligado é o recomendado com fone: o cancelador de eco usa o som do PC como referência
            e pode deixá-lo entrar na gravação.
          </span>
        </span>
      </label>
    </div>
  )
}

export default SeletorMicrofone
