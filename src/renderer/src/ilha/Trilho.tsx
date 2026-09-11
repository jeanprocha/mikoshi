import ToolCard from '../components/ToolCard'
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
  /** O mm:ss de `useRelogioDeFase`, chamado uma vez só em `Ilha.tsx` — ver o comentário lá. */
  tempo: string
  rodando: boolean
  onInterromper: () => void
  /** G.13 (docs/G13-PALCO-NO-USO-REAL.md §2): O AGORA virou a central de
   * controles — precisa do runtime (microfone/voz) e dos dois gestos que só
   * a Ilha sabe fazer (abrir os ajustes, fechar o palco). */
  runtime: MikoshiRuntime
  onAbrirAjustes: () => void
  onFechar: () => void
}

/** 'mcp__mikoshi__ver_a_tela' → 'ver_a_tela' — o prefixo é encanamento. */
function nomeCurto(ferramenta: string): string {
  return ferramenta.replace(/^mcp__.*?__/, '')
}

function hora(em: number): string {
  const d = new Date(em)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** `em` recente (< 60s) mostra "agora" — a hora exata só importa depois disso. */
function horaAviso(em: number): string {
  return Date.now() - em < 60_000 ? 'agora' : hora(em)
}

/** `CorLinha` do useStatusLinha → o modificador `.mk-led-*`. 'cinza' fica sem modificador (apagado). */
function ledDoStatus(cor: CorLinha): string {
  return cor === 'cinza' ? 'mk-led' : `mk-led mk-led-${cor}`
}

/**
 * G.13 §2: erro pede vermelho (é o único dono da cor); lembrete pede laranja
 * — é a categoria que quer a atenção do Jean, a mesma cor de PENDÊNCIAS;
 * arquiteta e vigia (ela contando o que está fazendo, não pedindo nada) ficam
 * em dourado, o tom de "trabalho acontecendo".
 */
const LED_AVISO: Record<'lembrete' | 'arquiteta' | 'vigia' | 'erro', string> = {
  lembrete: 'mk-led mk-led-laranja',
  arquiteta: 'mk-led mk-led-dourado',
  vigia: 'mk-led mk-led-dourado',
  erro: 'mk-led mk-led-vermelho'
}

/**
 * O trilho (docs/G11-LINHA-DE-PASSOS.md §3; virou central de controles no
 * G.13 §2): a coluna direita do palco — o que precisa do Jean (PENDÊNCIAS),
 * o que ela está fazendo agora e os controles de voz/conversa (O AGORA), o
 * que ficou represado (AVISOS). A régua de modelo/contexto saiu (G.13 §1
 * item 3: "instrumentação, não decisão" — o Jean pediu) — o modelo mudou de
 * casa para o pin de O AGORA, que já carregava `modelo · esforço`.
 */
function Trilho({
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
    <div className="ilha-trilho">
      {vitrine.pendencias.length > 0 && (
        <section className="mk-painel ilha-trilho-painel ilha-trilho-pendencias">
          <div className="ilha-trilho-cabecalho">
            <span className="mk-serigrafia ilha-trilho-titulo-laranja">pendências</span>
            <span className="ilha-trilho-selo">
              <span className="mk-led mk-led-laranja" />
              <span className="mk-pin">{vitrine.pendencias.length} esperando você</span>
            </span>
          </div>
          <div className="ilha-trilho-cartoes">
            {vitrine.pendencias.map((p) => (
              <ToolCard
                key={p.request.id}
                request={p.request}
                state={p.estado}
                onRespond={(id, approved) => transporte.respondTool(id, approved)}
              />
            ))}
          </div>
        </section>
      )}

      <section className="mk-painel ilha-trilho-painel">
        <div className="ilha-trilho-cabecalho">
          <span className="mk-serigrafia">o agora</span>
          <span className="ilha-trilho-selo">
            <span className={ledDoStatus(corStatus)} />
            <span className="mk-pin">há {tempo}</span>
          </span>
        </div>
        <p className="ilha-trilho-agora-frase">{frase}</p>
        {agoraPin && <p className="mk-pin ilha-trilho-agora-dado">{agoraPin}</p>}
        {rodando && (
          <button className="mk-chave mk-chave-perigo ilha-trilho-interromper" onClick={onInterromper}>
            interromper
          </button>
        )}

        {/* G.13 §2: O AGORA vira a central de controles — os mesmos gestos
            que a BarraVoz do cabeçalho do chat já fazia (não editada aqui;
            ela sai do cabeçalho na onda 2, Agente C), agora ao lado da
            instrução da fase, sem precisar rolar até o rodapé do chat. */}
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
      </section>

      <section className="mk-painel ilha-trilho-painel ilha-trilho-avisos">
        <div className="ilha-trilho-cabecalho">
          <span className="mk-serigrafia">avisos</span>
          <span className="mk-pin">
            {vitrine.avisos.length > 0 ? `${vitrine.avisos.length} nesta sessão` : 'nada ainda'}
          </span>
        </div>
        <div className="ilha-trilho-avisos-corpo">
          {vitrine.avisos.length === 0 && (
            <p className="ilha-trilho-avisos-vazio">nada por enquanto</p>
          )}
          {vitrine.avisos.map((a, i) => (
            <div key={i} className="ilha-trilho-aviso">
              <span className={`${LED_AVISO[a.tipo]} ilha-trilho-aviso-led`} />
              <div className="ilha-trilho-aviso-corpo">
                <span className="ilha-trilho-aviso-texto">{a.texto}</span>
                <span className="mk-pin">
                  {a.apelido ? `${a.apelido} · ${horaAviso(a.em)}` : horaAviso(a.em)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

export default Trilho
