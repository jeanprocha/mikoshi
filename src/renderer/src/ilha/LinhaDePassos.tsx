import type { ResumoAtividade } from '../../../shared/types'
import { classeDaEtapa, rotuloEtapa } from './etapas'

type Atividade = NonNullable<ResumoAtividade>

type Props = {
  atividade: Atividade
  /** O mm:ss de `useRelogioDeFase`, chamado uma vez só em `Ilha.tsx` — ver o comentário lá. */
  tempo: string
  /**
   * G.13 §6 (docs/G13-PALCO-NO-USO-REAL.md): o relógio só é DESTA atividade
   * quando ela é a mesma do evento `atividade` (a última anunciada, que é
   * quem de fato alimenta `useRelogioDeFase`) — `CardAtividades.tsx` decide
   * comparando projeto+título. Falso esconde o bloco inteiro do mostrador em
   * vez de mostrar um tempo que não é dela.
   */
  mostrarTempo: boolean
}

/** Nunca menos de 16 teclas contando as etapas — o resto fica apagado e sem número, convite mudo. */
const TOTAL_TECLAS = 16

type Tile = {
  chave: string
  /** O que aparece dentro da tecla (número da fase, ou 'S'/'P' das etapas). */
  rotulo: string
  classe: string
  /** O nome na linha abaixo da fileira. */
  nome: string
  titulo?: string
}

/**
 * A fileira de passos (docs/G11-LINHA-DE-PASSOS.md §3; etapas acrescentadas
 * no G.13 §2; G.13 §6, docs/G13-PALCO-NO-USO-REAL.md §6: deixou de ser o
 * card do topo e virou o CONTEÚDO expandido de `CardAtividades.tsx` — a
 * atividade selecionada na lista, não mais `vitrine.atividade` direto) —
 * dezesseis teclas contando as duas etapas (SPEC, PLANO) mais as fases
 * (mais, se a atividade tiver mais fases: `flex: 1 1 0` do `.mk-tecla` deixa
 * a fileira encolher em vez de quebrar linha), a luz-guia pulsando no que
 * está em curso, e o tempo num mostrador de sete segmentos quando
 * `mostrarTempo` (ver o comentário na prop).
 */
function LinhaDePassos({ atividade, tempo, mostrarTempo }: Props): React.JSX.Element {
  const fases = atividade.fases
  const emCurso = fases.some((f) => f.estado === 'em-curso')

  // As duas etapas antes das fases: o plano aprovado (`definirFases`) é o
  // que leva `spec` a `aguardando-ok`, e é isso — não uma fase — que o Jean
  // está esperando no gate do plano.
  const etapaSpec: Tile = {
    chave: 'etapa-spec',
    rotulo: 'S',
    classe: classeDaEtapa(atividade.estado, 'spec'),
    nome: 'SPEC',
    titulo: atividade.estado === 'spec' ? 'escrevendo a SPEC' : 'SPEC escrita'
  }
  const etapaPlano: Tile = {
    chave: 'etapa-plano',
    rotulo: 'P',
    classe: classeDaEtapa(atividade.estado, 'plano'),
    nome: atividade.estado === 'aguardando-ok' ? 'aprovar plano' : 'PLANO',
    titulo:
      atividade.estado === 'aguardando-ok'
        ? 'esperando o seu ok no plano'
        : atividade.estado === 'spec'
          ? 'plano — depois da SPEC'
          : 'plano aprovado'
  }
  const etapas: Tile[] = [etapaSpec, etapaPlano]

  const tilesFases: Tile[] = fases.map((f) => ({
    chave: `fase-${f.numero}`,
    rotulo: `${f.numero}${f.tentativa > 1 ? `·v${f.tentativa}` : ''}`,
    classe:
      f.estado === 'ok' ? 'mk-tecla-ok' : f.estado === 'em-curso' ? 'mk-tecla-curso ilha-passo-pulsar' : '',
    nome: f.nome,
    titulo: `${f.numero}. ${f.nome}${f.tentativa > 1 ? ` (tentativa ${f.tentativa})` : ''}`
  }))

  const totalTeclas = Math.max(TOTAL_TECLAS, etapas.length + tilesFases.length)
  const tilesVazias: Tile[] = Array.from(
    { length: totalTeclas - etapas.length - tilesFases.length },
    (_, i) => ({ chave: `vazia-${i}`, rotulo: '', classe: '', nome: '' })
  )

  const tiles = [...etapas, ...tilesFases, ...tilesVazias]

  return (
    <div className="ilha-passos-corpo">
      <div className="ilha-passos-cabecalho">
        <div className="ilha-passos-info">
          <span className="mk-serigrafia">
            FASES · {atividade.projeto} · {atividade.titulo}
          </span>
          <span className="mk-pin">{rotuloEtapa(atividade)}</span>
        </div>
        {mostrarTempo && (
          <div className="ilha-passos-tempo">
            <span className="mk-serigrafia">{emCurso ? 'tempo da fase' : 'tempo do turno'}</span>
            <span className="mk-mostrador">{tempo}</span>
          </div>
        )}
      </div>

      <div className="ilha-passos-fileira">
        {tiles.map((t) => (
          <div key={t.chave} className={`mk-tecla ${t.classe}`} title={t.titulo}>
            {t.rotulo}
          </div>
        ))}
      </div>

      <div className="ilha-passos-nomes">
        {tiles.map((t) => (
          <span
            key={t.chave}
            className={`mk-pin ilha-passos-nome ${t.classe.includes('mk-tecla-curso') ? 'ilha-passos-nome-curso' : ''}`}
          >
            {t.nome}
          </span>
        ))}
      </div>
    </div>
  )
}

export default LinhaDePassos
