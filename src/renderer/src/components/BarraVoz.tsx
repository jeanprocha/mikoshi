import type { VozEstado } from '../../../shared/types'

type Props = {
  estado: VozEstado
  detalhe?: string
  /** Falha ao abrir o microfone — distinta de o sidecar estar fora do ar. */
  micErro?: string
  gravando: boolean
  falando: boolean
  nivel: number
  mudo: boolean
  /** Sentido que a Mikoshi está usando agora, se algum. */
  sentido: string | null
  nivelPc: number
  /** Escuta contínua ligada: ela acorda ao ouvir "Mikoshi". */
  escuta: boolean
  /** Fase 8a (docs/G9-CABINE.md §4 9.8 item 2): prévia da fala em andamento — melhor esforço, nunca a transcrição definitiva. */
  transcritoParcial?: string
  onAlternarGravacao: () => void
  onAlternarMudo: () => void
  onAlternarEscuta: () => void
  onAbrirConfig: () => void
}

/** Barra de estado da voz: microfone, nível de áudio e mudo. */
function BarraVoz({
  estado,
  detalhe,
  micErro,
  gravando,
  falando,
  nivel,
  mudo,
  sentido,
  nivelPc,
  escuta,
  transcritoParcial,
  onAlternarGravacao,
  onAlternarMudo,
  onAlternarEscuta,
  onAbrirConfig
}: Props): React.JSX.Element {
  const pronto = estado === 'pronto'

  const rotulo = micErro
    ? 'microfone bloqueado'
    : gravando
      ? 'ouvindo…'
      : falando
        ? 'falando'
        : estado === 'carregando'
          ? 'carregando voz…'
          : estado === 'erro'
            ? 'voz indisponível'
            : estado === 'parado'
              ? 'voz desligada'
              : escuta
                ? 'diga "Mikoshi" ou Ctrl+Espaço'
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

      {/* Fase 8a: prévia da fala em andamento — melhor esforço do sidecar,
          por isso em cinza (a transcrição definitiva vira mensagem no chat,
          não aqui). Some sozinha quando a definitiva chega ou a gravação
          para (runtime zera transcritoParcial nos dois casos). */}
      {gravando && transcritoParcial && (
        <span className="max-w-[16rem] truncate italic text-zinc-500" title={transcritoParcial}>
          {transcritoParcial}
        </span>
      )}

      {/* Wake word: escuta contínua local. Visível e desligável a um clique —
          um microfone sempre aberto precisa de um sinal claro de que está. */}
      <button
        onClick={onAlternarEscuta}
        disabled={!pronto}
        title={
          escuta
            ? 'Escuta contínua ligada: ela acorda ao ouvir "Mikoshi". Clique para desligar.'
            : 'Ligar a escuta contínua: ela acorda ao ouvir "Mikoshi".'
        }
        className={`rounded-full px-2.5 py-1 transition-colors ${
          escuta
            ? 'bg-cyan-950/70 text-cyan-200 ring-1 ring-cyan-700'
            : pronto
              ? 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300'
              : 'text-zinc-700'
        }`}
      >
        👂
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

      {/* Aparece só enquanto a Mikoshi usa um sentido — ela decide sozinha
          quando usar, então o Jean precisa ver acontecendo. */}
      {sentido && (
        <span className="flex items-center gap-1.5 rounded-full bg-violet-950/70 px-2.5 py-1 text-violet-200 ring-1 ring-violet-700">
          <span className="animate-pulse">{sentido.includes('tela') ? '👁' : '🖥'}</span>
          <span>{sentido}</span>
          {sentido.includes('PC') && (
            <span className="flex items-end gap-0.5">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className={`w-0.5 rounded-full ${
                    nivelPc > (i + 1) * 0.02 ? 'bg-violet-300' : 'bg-violet-900'
                  }`}
                  style={{ height: `${5 + i * 3}px` }}
                />
              ))}
            </span>
          )}
        </span>
      )}

      <button
        onClick={onAbrirConfig}
        title="Escolher microfone"
        className="rounded-full px-2 py-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
      >
        ⚙
      </button>

      {(estado === 'erro' || micErro) && detalhe && (
        <span className="max-w-[20rem] truncate text-zinc-600" title={detalhe}>
          {detalhe}
        </span>
      )}
    </div>
  )
}

export default BarraVoz
