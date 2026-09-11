import type { ResumoAtividade } from '../../../shared/types'
import { classeDaEtapa, rotuloEtapa } from './etapas'
import { IconeAssumir } from '../components/Icones'
import { usePlano } from './plano/usePlano'
import { useAbrirDocumento } from './documentos/useAbrirDocumento'
import { caminhoDoPlano } from './plano/gatePorCaminho'

type Atividade = NonNullable<ResumoAtividade>

type Props = {
  atividade: Atividade
  /** "assumir" (docs/G7.8-PALCO.md §7.8.6): fecha o palco e abre o terminal — decisão de fora (`Ilha.tsx`), esta função só avisa que foi clicado. G.13 §9: saiu do rodapé do card para o cabeçalho da fileira, no lugar do mostrador de tempo. */
  onAssumir: () => void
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
  /** G.13 §9: só a tecla PLANO ganha isto, e só quando dá para abrir o `PLAN.md` — vira `<button>` em vez de `<div>`. */
  aoClicar?: () => void
}

/**
 * A fileira de passos (docs/G11-LINHA-DE-PASSOS.md §3; etapas acrescentadas
 * no G.13 §2; G.13 §6, docs/G13-PALCO-NO-USO-REAL.md §6: deixou de ser o
 * card do topo e virou o CONTEÚDO expandido de `CardAtividades.tsx` — a
 * atividade selecionada na lista, não mais `vitrine.atividade` direto) —
 * dezesseis teclas contando as duas etapas (SPEC, PLANO) mais as fases
 * (mais, se a atividade tiver mais fases: `flex: 1 1 0` do `.mk-tecla` deixa
 * a fileira encolher em vez de quebrar linha), a luz-guia pulsando no que
 * está em curso. G.13 §9: o mostrador de tempo saiu do cabeçalho (foi para
 * a aba O AGORA da dock desde o §5) — no lugar dele, a chave `assumir`.
 */
function LinhaDePassos({ atividade, onAssumir }: Props): React.JSX.Element {
  const fases = atividade.fases
  const plano = usePlano()
  const abrirDocumento = useAbrirDocumento()

  // G.13 §9: a tecla PLANO só abre o `PLAN.md` quando há UM slug para achar
  // a pasta — o da própria atividade (`ResumoAtividade.slug`) ou, na falta
  // dele, o do gate aberto do mesmo projeto (o apelido do gate É o projeto,
  // ver `GateDoPlano`/`trabalho.ts`). Sem nenhum dos dois, a tecla continua
  // `<div>`, nunca clicável — não dá para abrir um documento sem saber onde
  // ele mora.
  const slugDoPlano = atividade.slug || plano.gateDe(atividade.projeto)?.slug
  const planoClicavel =
    atividade.estado === 'aguardando-ok' && slugDoPlano
      ? () => abrirDocumento(caminhoDoPlano(slugDoPlano), 'PLAN.md')
      : undefined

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
    titulo: planoClicavel
      ? 'esperando o seu ok — abrir o plano'
      : atividade.estado === 'aguardando-ok'
        ? 'esperando o seu ok no plano'
        : atividade.estado === 'spec'
          ? 'plano — depois da SPEC'
          : 'plano aprovado',
    aoClicar: planoClicavel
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
        <button
          className="mk-chave ilha-atividades-assumir"
          onClick={onAssumir}
          title="Fecha o palco e abre o terminal retomando a mesma sessão — a partir daqui, você opera."
        >
          <IconeAssumir /> assumir
        </button>
      </div>

      <div className="ilha-passos-fileira">
        {tiles.map((t) =>
          t.aoClicar ? (
            <button
              key={t.chave}
              type="button"
              className={`mk-tecla ilha-passos-tecla-clicavel ${t.classe}`}
              title={t.titulo}
              onClick={t.aoClicar}
            >
              {t.rotulo}
            </button>
          ) : (
            <div key={t.chave} className={`mk-tecla ${t.classe}`} title={t.titulo}>
              {t.rotulo}
            </div>
          )
        )}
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
