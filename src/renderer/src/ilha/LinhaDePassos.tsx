import type { ResumoAtividade } from '../../../shared/types'

type Props = {
  atividade: ResumoAtividade
  /** O mm:ss de `useRelogioDeFase`, chamado uma vez só em `Ilha.tsx` — ver o comentário lá. */
  tempo: string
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
 * O pin do cabeçalho em linguagem humana (G.13, docs/G13-PALCO-NO-USO-REAL.md
 * §1 achado #11, §2): o ciclo real de uma atividade é
 * `spec → aguardando-ok → executando` — no gate do plano nenhuma fase
 * começou ainda, e mostrar o `estado` cru ali ("aguardando-ok") era a mesma
 * fileira toda cinza que o Jean viu e não entendeu ("não é dado errado", diz
 * o plano — a fileira só sabia desenhar fases, não as etapas antes delas).
 */
function rotuloEtapa(atividade: NonNullable<ResumoAtividade>): string {
  switch (atividade.estado) {
    case 'spec':
      return 'escrevendo a SPEC'
    case 'aguardando-ok':
      return 'esperando o seu ok no plano'
    case 'executando': {
      const emCurso = atividade.fases.find((f) => f.estado === 'em-curso')
      const total = atividade.fases.length
      if (!total) return 'executando'
      return emCurso ? `fase ${emCurso.numero} de ${total}` : `fase de ${total}`
    }
    default:
      // Outros estados (registrada/concluída/cancelada) nunca chegam aqui —
      // `Ilha.tsx` só monta este card com atividade acompanhada (G.13 §2
      // item 1). Sobrevive como rede de segurança, não caminho esperado.
      return atividade.estado
  }
}

/**
 * A fileira de passos (docs/G11-LINHA-DE-PASSOS.md §3, Agente A; etapas
 * acrescentadas no G.13 §2, Agente B): a única linha ininterrupta do palco,
 * atravessando o topo inteiro — no mínimo dezesseis teclas contando as duas
 * etapas (SPEC, PLANO) mais as fases (mais, se a atividade tiver mais fases:
 * `flex: 1 1 0` do `.mk-tecla` deixa a fileira encolher em vez de quebrar
 * linha), a luz-guia pulsando no que está em curso, e o tempo num mostrador
 * de sete segmentos. Este componente só é montado com atividade acompanhada
 * (`Ilha.tsx` filtra concluída/cancelada/registrada) — por isso não precisa
 * mais desenhar um estado "sem atividade nenhuma".
 */
function LinhaDePassos({ atividade, tempo }: Props): React.JSX.Element {
  const fases = atividade?.fases ?? []
  const emCurso = fases.some((f) => f.estado === 'em-curso')

  // As duas etapas antes das fases: o plano aprovado (`definirFases`) é o
  // que leva `spec` a `aguardando-ok`, e é isso — não uma fase — que o Jean
  // está esperando no gate do plano.
  const etapaSpec: Tile = {
    chave: 'etapa-spec',
    rotulo: 'S',
    classe: atividade?.estado === 'spec' ? 'mk-tecla-curso ilha-passo-pulsar' : 'mk-tecla-ok',
    nome: 'SPEC',
    titulo: atividade?.estado === 'spec' ? 'escrevendo a SPEC' : 'SPEC escrita'
  }
  const etapaPlano: Tile = {
    chave: 'etapa-plano',
    rotulo: 'P',
    classe:
      atividade?.estado === 'spec'
        ? ''
        : atividade?.estado === 'aguardando-ok'
          ? 'mk-tecla-curso ilha-passo-pulsar'
          : 'mk-tecla-ok',
    nome: atividade?.estado === 'aguardando-ok' ? 'aprovar plano' : 'PLANO',
    titulo:
      atividade?.estado === 'aguardando-ok'
        ? 'esperando o seu ok no plano'
        : atividade?.estado === 'spec'
          ? 'plano — depois da SPEC'
          : 'plano aprovado'
  }
  const etapas = atividade ? [etapaSpec, etapaPlano] : []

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
    <div className="mk-painel ilha-passos">
      <div className="ilha-passos-cabecalho">
        <div className="ilha-passos-info">
          <span className="mk-serigrafia">
            FASES
            {atividade ? ` · ${atividade.projeto} · ${atividade.titulo}` : ' · nenhuma atividade'}
          </span>
          {atividade && <span className="mk-pin">{rotuloEtapa(atividade)}</span>}
        </div>
        <div className="ilha-passos-tempo">
          <span className="mk-serigrafia">{emCurso ? 'tempo da fase' : 'tempo do turno'}</span>
          <span className="mk-mostrador">{tempo}</span>
        </div>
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
