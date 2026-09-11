import type { VozEstado } from '../../../shared/types'
import {
  IconeAjustes,
  IconeMicrofone,
  IconeEscuta,
  IconeMonitor,
  IconeMudo,
  IconeOlho,
  IconeSom
} from './Icones'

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
        className="w-0.5 rounded-full transition-all"
        style={{
          height: `${6 + i * 3}px`,
          background: aceso ? 'var(--mk-ciano)' : 'var(--mk-tecla-borda)'
        }}
      />
    )
  })

  return (
    <div className="mk-pin flex items-center gap-2" style={{ fontSize: '12px' }}>
      <button
        onClick={onAlternarGravacao}
        disabled={!pronto}
        title={pronto ? 'Falar (Ctrl+Espaço)' : (detalhe ?? 'Voz indisponível')}
        className={
          gravando
            ? 'mk-chave mk-chave-perigo flex items-center gap-1.5'
            : 'mk-chave flex items-center gap-1.5'
        }
      >
        <IconeMicrofone />
        <span>{rotulo}</span>
        {gravando && <span className="flex items-end gap-0.5">{barras}</span>}
      </button>

      {/* Fase 8a: prévia da fala em andamento — melhor esforço do sidecar,
          por isso discreta (a transcrição definitiva vira mensagem no chat,
          não aqui). Some sozinha quando a definitiva chega ou a gravação
          para (runtime zera transcritoParcial nos dois casos). */}
      {gravando && transcritoParcial && (
        <span
          className="max-w-[16rem] truncate italic"
          style={{ color: 'var(--mk-discreto)' }}
          title={transcritoParcial}
        >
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
        className={escuta ? 'mk-chave' : 'mk-chave mk-chave-fantasma'}
        style={escuta ? { color: 'var(--mk-ciano-claro)' } : undefined}
      >
        <IconeEscuta />
      </button>

      {pronto && (
        <button
          onClick={onAlternarMudo}
          title={mudo ? 'Ativar a fala' : 'Silenciar a fala'}
          className="mk-chave mk-chave-fantasma"
        >
          {mudo ? <IconeMudo /> : <IconeSom />}
        </button>
      )}

      {/* Aparece só enquanto a Mikoshi usa um sentido — ela decide sozinha
          quando usar, então o Jean precisa ver acontecendo. */}
      {sentido && (
        <span
          className="mk-chave flex items-center gap-1.5"
          style={{ background: 'transparent', color: 'var(--mk-ciano-claro)' }}
        >
          {sentido.includes('tela') ? <IconeOlho /> : <IconeMonitor />}
          <span>{sentido}</span>
          {sentido.includes('PC') && (
            <span className="flex items-end gap-0.5">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="w-0.5 rounded-full"
                  style={{
                    height: `${5 + i * 3}px`,
                    background:
                      nivelPc > (i + 1) * 0.02 ? 'var(--mk-ciano-claro)' : 'var(--mk-tecla-borda)'
                  }}
                />
              ))}
            </span>
          )}
        </span>
      )}

      <button
        onClick={onAbrirConfig}
        title="Escolher microfone"
        className="mk-chave mk-chave-fantasma"
      >
        <IconeAjustes />
      </button>

      {(estado === 'erro' || micErro) && detalhe && (
        <span
          className="max-w-[20rem] truncate"
          style={{ color: 'var(--mk-ferro)' }}
          title={detalhe}
        >
          {detalhe}
        </span>
      )}
    </div>
  )
}

export default BarraVoz
