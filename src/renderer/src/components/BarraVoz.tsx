import type { VozEstado } from '../../../shared/types'

type Props = {
  estado: VozEstado
  detalhe?: string
  gravando: boolean
  falando: boolean
  nivel: number
  mudo: boolean
  onAlternarGravacao: () => void
  onAlternarMudo: () => void
}

/** Barra de estado da voz: microfone, nível de áudio e mudo. */
function BarraVoz({
  estado,
  detalhe,
  gravando,
  falando,
  nivel,
  mudo,
  onAlternarGravacao,
  onAlternarMudo
}: Props): React.JSX.Element {
  const pronto = estado === 'pronto'

  const rotulo = gravando
    ? 'ouvindo…'
    : falando
      ? 'falando'
      : estado === 'carregando'
        ? 'carregando voz…'
        : estado === 'erro'
          ? 'voz indisponível'
          : estado === 'parado'
            ? 'voz desligada'
            : 'Ctrl+Espaço para falar'

  // Barras de nível: sobem com a intensidade da sua voz.
  const barras = [0, 1, 2, 3, 4].map((i) => {
    const limite = (i + 1) * 0.03
    const aceso = gravando && nivel > limite
    return (
      <span
        key={i}
        className={`w-0.5 rounded-full transition-all ${aceso ? 'bg-cyan-400' : 'bg-zinc-700'}`}
        style={{ height: `${6 + i * 3}px` }}
      />
    )
  })

  return (
    <div className="flex items-center gap-3 text-xs">
      <button
        onClick={onAlternarGravacao}
        disabled={!pronto}
        title={pronto ? 'Falar (Ctrl+Espaço)' : detalhe ?? 'Voz indisponível'}
        className={`flex items-center gap-2 rounded-full px-3 py-1.5 transition-colors ${
          gravando
            ? 'bg-red-900/70 text-red-200 ring-1 ring-red-700'
            : pronto
              ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              : 'bg-zinc-900 text-zinc-600'
        }`}
      >
        <span className={gravando ? 'animate-pulse' : ''}>{gravando ? '🔴' : '🎙'}</span>
        <span>{rotulo}</span>
        {gravando && <span className="flex items-end gap-0.5">{barras}</span>}
      </button>

      {pronto && (
        <button
          onClick={onAlternarMudo}
          title={mudo ? 'Ativar a fala' : 'Silenciar a fala'}
          className="rounded-full px-2 py-1 text-zinc-400 hover:bg-zinc-800"
        >
          {mudo ? '🔇' : '🔊'}
        </button>
      )}

      {estado === 'erro' && detalhe && (
        <span className="max-w-[22rem] truncate text-zinc-600" title={detalhe}>
          {detalhe}
        </span>
      )}
    </div>
  )
}

export default BarraVoz
