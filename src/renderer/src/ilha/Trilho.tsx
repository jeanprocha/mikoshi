import ToolCard from '../components/ToolCard'
import { useTransporte } from '../transporte/useTransporte'
import type { CorLinha } from './useStatusLinha'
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

/** `CorLinha` do useStatusLinha → o modificador `.mk-led-*`. 'cinza' fica sem modificador (apagado). */
function ledDoStatus(cor: CorLinha): string {
  return cor === 'cinza' ? 'mk-led' : `mk-led mk-led-${cor}`
}

const LED_AVISO: Record<'lembrete' | 'nota' | 'erro', string> = {
  lembrete: 'mk-led mk-led-dourado',
  nota: 'mk-led',
  erro: 'mk-led mk-led-vermelho'
}

/**
 * O trilho (docs/G11-LINHA-DE-PASSOS.md §3, Agente A): a coluna direita do
 * palco — o que precisa do Jean (PENDÊNCIAS), o que ela está fazendo agora
 * (O AGORA), o que ficou represado (AVISOS) e a régua de máquina (modelo +
 * contexto). Custo e voz não moram aqui — são instrumentação, ficam no log
 * e na mesa (nota do Jean, 2026-09-10). Leitura, não configuração: a única
 * ação é PERMITIR/NEGAR (dentro do ToolCard) e interromper.
 */
function Trilho({
  vitrine,
  rotuloStatus,
  corStatus,
  tempo,
  rodando,
  onInterromper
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

  const pctContexto = vitrine.usoContexto ? vitrine.usoContexto.tokens / vitrine.usoContexto.janela : null
  const blocosAcesos = pctContexto != null ? Math.min(10, Math.round(pctContexto * 10)) : 0
  const corBloco =
    pctContexto == null ? null : pctContexto < 0.6 ? 'verde' : pctContexto < 0.8 ? 'dourado' : 'laranja'
  const tokensRotulo =
    vitrine.usoContexto != null ? `${Math.round(vitrine.usoContexto.tokens / 1000)}k` : '—'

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
      </section>

      <section className="mk-painel ilha-trilho-painel ilha-trilho-avisos">
        <div className="ilha-trilho-cabecalho">
          <span className="mk-serigrafia">avisos</span>
          <span className="mk-pin">
            {vitrine.avisos.length > 0 ? `${vitrine.avisos.length} nesta sessão` : 'nada ainda'}
          </span>
        </div>
        <div className="ilha-trilho-avisos-corpo">
          {vitrine.avisos.map((a, i) => (
            <div key={i} className="ilha-trilho-aviso">
              <span className={`${LED_AVISO[a.tipo]} ilha-trilho-aviso-led`} />
              <div className="ilha-trilho-aviso-corpo">
                <span
                  className={`ilha-trilho-aviso-texto ${a.tipo === 'erro' ? 'ilha-trilho-aviso-texto-erro' : ''}`}
                >
                  {a.texto}
                </span>
                <span className="mk-pin">{hora(a.em)}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mk-painel ilha-trilho-painel ilha-trilho-regua">
        <div className="ilha-trilho-regua-item">
          <span className="mk-serigrafia">modelo</span>
          <span className="mikoshi-mono ilha-trilho-regua-modelo">
            {vitrine.modelo?.replace(/^claude-/, '') ?? '—'}
          </span>
        </div>
        <div className="ilha-trilho-regua-divisor" />
        <div className="ilha-trilho-regua-item ilha-trilho-regua-contexto">
          <span className="mk-serigrafia">contexto</span>
          <div className="ilha-trilho-regua-barra">
            {Array.from({ length: 10 }, (_, i) => (
              <span
                key={i}
                className={`ilha-trilho-regua-bloco ${i < blocosAcesos ? 'ilha-trilho-regua-bloco-aceso' : ''}`}
              />
            ))}
          </div>
          <span className={`mikoshi-mono ilha-trilho-regua-tokens ${corBloco === 'laranja' ? 'ilha-trilho-regua-tokens-alerta' : ''}`}>
            {tokensRotulo}
          </span>
        </div>
      </section>
    </div>
  )
}

export default Trilho
