import type { ResumoAtividade } from '../../../shared/types'
import TrilhaDeFases from './TrilhaDeFases'
import { rotuloEtapa } from './etapas'
import { IconeAssumir, IconeDevolver } from '../components/Icones'

type Atividade = NonNullable<ResumoAtividade>

type Props = {
  atividades: Atividade[]
  /**
   * G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I) — quantas `registrada`
   * (achados que viraram outra atividade, esperando a vez) cada projeto tem
   * agora, pelo apelido. Aditivo: projeto sem nenhuma nem aparece na chave.
   */
  mapeadas: Record<string, number>
  /** O `projeto` da linha selecionada — `null` é o padrão: "nenhuma vem selecionada sozinha" (G.13 §6). */
  selecionada: string | null
  onSelecionar: (projeto: string) => void
  /**
   * G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — pausa a arquiteta e
   * prepara a sessão dela para o terminal embutido; decisão de fora
   * (`Ilha.tsx`), este card só avisa qual projeto.
   */
  onAssumir: (projeto: string) => void
  /** G.13 §12 — o inverso: sai do terminal e relança a arquiteta de onde parou. */
  onDevolver: (projeto: string) => void
}

/**
 * O card FASES virou o card das atividades (G.13 §6,
 * docs/G13-PALCO-NO-USO-REAL.md §6), e ganhou a versão minimalista da G.14
 * §3 (docs/G14-REVISAO-DO-FRONTEND.md §3 "O card FASES, minimalista"): um
 * cabeçalho SÓ (`FASES · N em andamento` + `assumir`, quando há seleção — o
 * segundo cabeçalho serigrafado que a fileira desenhava sozinha,
 * `FASES · <projeto> · <título>`, G14-AUDITORIA #58, some), uma linha por
 * atividade mais leve (sem fundo/borda de tecla — só LED, pin do projeto,
 * título e etapa; a selecionada ganha o filete ciano à esquerda), e a
 * trilha de pontos da atividade selecionada (`TrilhaDeFases.tsx`, ex-
 * `LinhaDePassos.tsx`) em vez da fileira de dezesseis teclas antiga.
 */
/** O rótulo do pin — "1 mapeada"/"N mapeadas". */
function rotuloMapeadas(n: number): string {
  return n === 1 ? '1 mapeada' : `${n} mapeadas`
}

const TITULO_MAPEADAS =
  'Achados que viraram outra atividade, esperando a vez — pergunte à Mikoshi o que está mapeado.'

function CardAtividades({
  atividades,
  mapeadas,
  selecionada,
  onSelecionar,
  onAssumir,
  onDevolver
}: Props): React.JSX.Element {
  const atividadeSelecionada = atividades.find((a) => a.projeto === selecionada) ?? null
  // G.13 §12: a mesma chave alterna entre pausar (assumir) e devolver,
  // conforme `assumida` do resumo — aditivo, nasce de `TrabalhoService.assumidas`.
  const assumida = atividadeSelecionada?.assumida === true

  const contagem =
    atividades.length === 1
      ? '1 atividade em andamento'
      : `${atividades.length} atividades em andamento`

  // G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I): projeto com registradas
  // mas SEM nenhuma atividade em andamento não tem linha na lista abaixo —
  // ganha uma linha própria no cabeçalho, sem LED, só para o Jean ver que tem
  // coisa esperando mesmo com tudo parado (o caso real da dkt: 4 registradas,
  // nenhuma viva).
  const projetosSoMapeados = Object.keys(mapeadas)
    .filter((apelido) => !atividades.some((a) => a.projeto === apelido))
    .sort((a, b) => a.localeCompare(b))

  return (
    <div
      className={`mk-painel ilha-atividades ${atividadeSelecionada ? 'ilha-atividades-expandida' : ''}`}
    >
      <div className="ilha-atividades-cabecalho">
        <span className="mk-serigrafia">FASES · {contagem}</span>
        {atividadeSelecionada &&
          (assumida ? (
            <button
              className="mk-chave ilha-atividades-assumir"
              onClick={() => onDevolver(atividadeSelecionada.projeto)}
              title="Sai do terminal e relança a arquiteta de onde parou."
            >
              <IconeDevolver /> devolver
            </button>
          ) : (
            <button
              className="mk-chave ilha-atividades-assumir"
              onClick={() => onAssumir(atividadeSelecionada.projeto)}
              title="Pausa a arquiteta e abre a sessão dela no terminal — a partir daqui, você opera."
            >
              <IconeAssumir /> assumir
            </button>
          ))}
      </div>

      <div className="ilha-atividades-lista">
        {atividades.map((a) => {
          const ativa = a.projeto === selecionada
          const nMapeadas = mapeadas[a.projeto]
          return (
            <button
              key={a.projeto}
              className={`ilha-atividades-linha ${ativa ? 'ilha-atividades-linha-ativa' : ''}`}
              onClick={() => onSelecionar(a.projeto)}
              title={`${a.projeto} · ${a.titulo} · ${rotuloEtapa(a)}`}
            >
              {/* G.17 §E (docs/G17-DECISOES-NA-CONVERSA.md §E): "modo trabalho"
                  deixou de acender dourado — `spec`/`executando` (trabalhando
                  normalmente) é ciano, o mesmo "ela está viva" de sempre;
                  `aguardando-ok` continua laranja, "esperando você" (a única
                  categoria que pode interromper o olhar). */}
              <span
                className={`mk-led ${a.estado === 'aguardando-ok' ? 'mk-led-laranja' : 'mk-led-ciano'}`}
              />
              <span className="mk-pin ilha-atividades-projeto">{a.projeto}</span>
              <span className="ilha-atividades-titulo">{a.titulo}</span>
              {a.assumida && (
                <span className="mk-pin ilha-atividades-assumida">assumida por você</span>
              )}
              {/* G.17 §I: o pin discreto de quem está mapeado, esperando a vez
                  — à ESQUERDA da etapa, de propósito: a etapa é o dado mais
                  quente da linha (o que está rodando AGORA) e continua por
                  último, mais perto da borda. */}
              {!!nMapeadas && (
                <span className="mk-pin ilha-atividades-mapeadas" title={TITULO_MAPEADAS}>
                  {rotuloMapeadas(nMapeadas)}
                </span>
              )}
              <span className="mk-pin ilha-atividades-etapa">{rotuloEtapa(a)}</span>
            </button>
          )
        })}
      </div>

      {/* G.17 §I: projeto com achados mapeados mas SEM nada em andamento —
          uma linha leve, sem LED (não é "ao vivo"), só para o Jean ver que
          tem coisa esperando mesmo com tudo parado. */}
      {projetosSoMapeados.length > 0 && (
        <div className="ilha-atividades-lista ilha-atividades-so-mapeadas">
          {projetosSoMapeados.map((apelido) => (
            <div key={apelido} className="ilha-atividades-linha-mapeada" title={TITULO_MAPEADAS}>
              <span className="mk-pin ilha-atividades-projeto">{apelido}</span>
              <span className="mk-pin ilha-atividades-mapeadas">{rotuloMapeadas(mapeadas[apelido])}</span>
            </div>
          ))}
        </div>
      )}

      {atividadeSelecionada && <TrilhaDeFases atividade={atividadeSelecionada} />}
    </div>
  )
}

export default CardAtividades
