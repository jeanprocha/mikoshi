import {
  IconeAjustes,
  IconeEscuta,
  IconeFechar,
  IconeMicrofone,
  IconeMudo,
  IconeSom,
  IconeVassoura
} from '../components/Icones'
import { useTransporte } from '../transporte/useTransporte'
import type { CorLinha } from './useStatusLinha'
import type { MikoshiRuntime } from './useMikoshiRuntime'
import type { EstadoVitrine } from './useVitrine'

type Props = {
  vitrine: EstadoVitrine
  /** A mesma frase que o title do fio mostra — igual à vitrine. */
  rotuloStatus: string
  corStatus: CorLinha
  /** O mm:ss de `useRelogioDeFase`, chamado uma vez só em `Ilha.tsx`. */
  tempo: string
  rodando: boolean
  onInterromper: () => void
  runtime: MikoshiRuntime
  onAbrirAjustes: () => void
  onFechar: () => void
}

/** 'mcp__mikoshi__ver_a_tela' → 'ver_a_tela' — o prefixo é encanamento. */
function nomeCurto(ferramenta: string): string {
  return ferramenta.replace(/^mcp__.*?__/, '')
}

/** `CorLinha` do useStatusLinha → o modificador `.mk-led-*`. 'cinza' fica sem modificador (apagado). */
function ledDoStatus(cor: CorLinha): string {
  return cor === 'cinza' ? 'mk-led' : `mk-led mk-led-${cor}`
}

/**
 * O conteúdo da aba O AGORA da dock lateral do chat — extraído do antigo
 * card O AGORA do Trilho, que virou a central de controles (ouvindo/voz/
 * falar/dispositivo/nova conversa/fechar). Sem cabeçalho próprio, como
 * `PainelAvisos`: só o LED de status + "há mm:ss" (a serigrafia "O AGORA"
 * já é desenhada pela dock).
 */
function PainelAgora({
  vitrine,
  rotuloStatus,
  corStatus,
  tempo,
  rodando,
  onInterromper,
  runtime,
  onAbrirAjustes,
  onFechar
}: Props): React.JSX.Element {
  const transporte = useTransporte()
  const emCurso = vitrine.atividade?.fases.find((f) => f.estado === 'em-curso')
  const frase = emCurso?.instrucao || rotuloStatus

  const agoraPin = [
    vitrine.ferramenta && nomeCurto(vitrine.ferramenta),
    vitrine.modelo?.replace(/^claude-/, ''),
    vitrine.esforco,
    emCurso && `tentativa ${emCurso.tentativa}`
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2">
        <span className={ledDoStatus(corStatus)} />
        <span className="mk-pin">há {tempo}</span>
      </div>
      <p className="ilha-trilho-agora-frase" style={{ marginTop: '8px' }}>
        {frase}
      </p>
      {agoraPin && <p className="mk-pin ilha-trilho-agora-dado">{agoraPin}</p>}
      {/* G.14 onda 1, achado #47: sem title — não dizia o que "interromper"
          de fato faz (para o turno, não desfaz o que já rodou). */}
      {rodando && (
        <button
          className="mk-chave mk-chave-perigo ilha-trilho-interromper"
          onClick={onInterromper}
          title="Interrompe o turno em andamento — o que ela já fez fica, o resto para agora"
        >
          interromper
        </button>
      )}

      <div className="ilha-trilho-controles">
        <button
          onClick={() => void runtime.alternarEscuta()}
          className={`mk-chave flex items-center gap-1.5 ${runtime.escuta ? '' : 'mk-chave-fantasma'}`}
          title={
            runtime.escuta
              ? 'Escuta contínua ligada: ela acorda ao ouvir "Mikoshi". Clique para desligar.'
              : 'Ligar a escuta contínua: ela acorda ao ouvir "Mikoshi".'
          }
        >
          <span className={runtime.escuta ? 'mk-led mk-led-verde' : 'mk-led'} />
          <IconeEscuta />
          <span>ouvindo</span>
        </button>

        <button
          onClick={runtime.alternarMudo}
          className="mk-chave mk-chave-fantasma flex items-center gap-1.5"
          title={runtime.mudo ? 'Ativar a fala' : 'Silenciar a fala'}
        >
          {runtime.mudo ? <IconeMudo /> : <IconeSom />}
          <span>voz</span>
        </button>

        <button
          onClick={() => void runtime.alternarGravacao()}
          className={
            runtime.gravando
              ? 'mk-chave mk-chave-perigo flex items-center gap-1.5'
              : 'mk-chave flex items-center gap-1.5'
          }
          title="Falar — push-to-talk (Ctrl+Espaço)"
        >
          <IconeMicrofone />
          <span>{runtime.gravando ? 'ouvindo…' : 'falar'}</span>
        </button>

        <button
          onClick={onAbrirAjustes}
          className="mk-chave mk-chave-fantasma flex items-center gap-1.5 ilha-trilho-controle-dispositivo"
          title={
            runtime.micAtivo
              ? `Microfone atual: ${runtime.micAtivo}. Clique para abrir os ajustes.`
              : 'Escolher microfone — abre os ajustes.'
          }
        >
          <IconeAjustes />
          <span className="ilha-trilho-controle-dispositivo-nome">
            {runtime.micAtivo ?? 'dispositivo'}
          </span>
        </button>

        <button
          onClick={() => transporte.novaConversa()}
          className="mk-chave mk-chave-fantasma flex items-center gap-1.5"
          title="Começar uma conversa nova — encerra a sessão atual; a memória em arquivo continua intacta."
        >
          <IconeVassoura />
          <span>nova conversa</span>
        </button>

        <button
          onClick={onFechar}
          className="mk-chave mk-chave-fantasma flex items-center gap-1.5"
          title="Fechar a Mikoshi (Esc)"
        >
          <IconeFechar />
          <span>fechar</span>
        </button>
      </div>
    </div>
  )
}

export default PainelAgora
