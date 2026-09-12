import { useState } from 'react'
import type { ResumoAtividade } from '../../../shared/types'
import { estadoDaEtapa, estadoDoPonto, rotuloEtapa, type EstadoPonto } from './etapas'
import { usePlano } from './plano/usePlano'
import { useAbrirDocumento } from './documentos/useAbrirDocumento'
import { caminhoDoPlano } from './plano/gatePorCaminho'

type Atividade = NonNullable<ResumoAtividade>

type Props = {
  atividade: Atividade
}

type Ponto = {
  chave: string
  estado: EstadoPonto
  /** O nome na linha abaixo da trilha. */
  nome: string
  /**
   * G.17 §G (docs/G17-DECISOES-NA-CONVERSA.md §G): o texto dentro do
   * círculo — a letra da etapa (`S`/`P`) ou o número da fase. Nunca o mesmo
   * texto de `nome`, que só aparece condicionalmente embaixo (ver
   * `mostraNome`, abaixo).
   */
  rotuloPonto: string
  /**
   * S e P sempre mostram o nome embaixo, qualquer que seja o estado
   * (DESIGN.md "Trilha de Fases": "Etapas antes das fases: S e P sempre com
   * nome") — as fases só mostram em curso ou sob o mouse.
   */
  sempreComNome?: boolean
  /** Tentativa > 1 (G.14 §3): um pequeno "v2" ao lado do nome. */
  tentativa?: number
  titulo: string
  /** G.13 §9: só o ponto PLANO ganha isto, e só quando dá para abrir o `PLAN.md` — vira `<button>` em vez de `<span>`. */
  aoClicar?: () => void
}

/** G.17 §G: acima disto a trilha quebra em duas fileiras de tamanho igual — nunca uma fileira só, comprida demais para nome nenhum caber sem se encavalar. */
const MAX_PONTOS_POR_FILEIRA = 8

/**
 * A trilha de fases da atividade selecionada, dentro do card de atividades
 * (G.14 §3, docs/G14-REVISAO-DO-FRONTEND.md §3 "O card FASES, minimalista":
 * "as fases da selecionada viram uma trilha, não uma fileira de teclas").
 * Antes (`LinhaDePassos.tsx`, G.11/G.13) era uma fileira de sempre-dezesseis
 * teclas de 44px, com o resto apagado e sem número — um convite mudo que a
 * G.14-AUDITORIA §9 (achados #58–#61) mediu como o maior custo de altura do
 * card e o pior contraste do sistema (Ferro sobre Tecla, 1,50:1, achado #20).
 * Esta versão desenha só o que existe: um ponto por etapa (S, P) e por fase
 * (1…N), nunca uma casa vazia — resolve #20/#21 "de graça", como prevê a
 * G14-AUDITORIA §"Ordem sugerida de ondas".
 *
 * G.17 §G (docs/G17-DECISOES-NA-CONVERSA.md §G, 2026-09-11): uma atividade
 * de verdade pode ter muito mais que 3-5 fases — o teste do laboratório
 * chegou a 11. Uma trilha só, com nome embaixo de TODO ponto, encavalava a
 * partir de umas 8-9 fases. Duas mudanças: (1) o número/letra passa a viver
 * DENTRO do ponto (por isso o ponto cresce de 12px para 16px) — o nome por
 * extenso só aparece para S, P, o ponto EM CURSO e o que está sob o mouse
 * (`hover`, abaixo); (2) com mais de `MAX_PONTOS_POR_FILEIRA` pontos, a
 * trilha quebra em duas fileiras de tamanho igual, cada uma com a própria
 * linha fina contínua.
 *
 * O cabeçalho serigrafado e a chave `assumir` saíram daqui: com o card tendo
 * agora um cabeçalho só (`CardAtividades.tsx`), este componente é só o corpo
 * expandido — o título em prosa da atividade selecionada, e a trilha.
 */
function TrilhaDeFases({ atividade }: Props): React.JSX.Element {
  const fases = atividade.fases
  const plano = usePlano()
  const abrirDocumento = useAbrirDocumento()
  // G.17 §G: qual ponto está sob o mouse agora — só ele (além de S/P/curso)
  // ganha o nome por extenso embaixo. `null` fora de qualquer ponto.
  const [pontoSobOMouse, setPontoSobOMouse] = useState<string | null>(null)

  // G.13 §9: o ponto PLANO só abre o `PLAN.md` quando há UM slug para achar
  // a pasta — o da própria atividade (`ResumoAtividade.slug`) ou, na falta
  // dele, o do gate aberto do mesmo projeto (o apelido do gate É o projeto,
  // ver `GateDoPlano`/`trabalho.ts`). Sem nenhum dos dois, o ponto continua
  // inerte — não dá para abrir um documento sem saber onde ele mora.
  const slugDoPlano = atividade.slug || plano.gateDe(atividade.projeto)?.slug
  const planoClicavel =
    atividade.estado === 'aguardando-ok' && slugDoPlano
      ? () => abrirDocumento(caminhoDoPlano(slugDoPlano), 'PLAN.md')
      : undefined

  // As duas etapas antes das fases: o plano aprovado (`definirFases`) é o
  // que leva `spec` a `aguardando-ok`, e é isso — não uma fase — que o Jean
  // está esperando no gate do plano.
  const pontoSpec: Ponto = {
    chave: 'etapa-spec',
    estado: estadoDaEtapa(atividade.estado, 'spec'),
    nome: 'SPEC',
    rotuloPonto: 'S',
    sempreComNome: true,
    // G.17 §G pede número/letra + nome + tentativa no `title` de todo ponto
    // — mas o `title` do ponto PLANO clicável ('esperando o seu ok — abrir
    // o plano') é um SELETOR de verdade da captura headless compartilhada
    // (`scripts/captura/capturar.cjs#rectPorTitle`, texto EXATO). Prefixar
    // "S."/"P." aqui quebraria aquele script de outro agente — a letra já
    // está visível dentro do próprio ponto (`rotuloPonto`), então o título
    // continua só a descrição, sem prefixo.
    titulo: atividade.estado === 'spec' ? 'escrevendo a SPEC' : 'SPEC escrita'
  }
  const pontoPlano: Ponto = {
    chave: 'etapa-plano',
    estado: estadoDaEtapa(atividade.estado, 'plano'),
    nome: atividade.estado === 'aguardando-ok' ? 'aprovar plano' : 'PLANO',
    rotuloPonto: 'P',
    sempreComNome: true,
    titulo: planoClicavel
      ? 'esperando o seu ok — abrir o plano'
      : atividade.estado === 'aguardando-ok'
        ? 'esperando o seu ok no plano'
        : atividade.estado === 'spec'
          ? 'plano — depois da SPEC'
          : 'plano aprovado',
    aoClicar: planoClicavel
  }

  const pontosFases: Ponto[] = fases.map((f) => ({
    chave: `fase-${f.numero}`,
    estado: estadoDoPonto(f.estado),
    nome: f.nome,
    rotuloPonto: String(f.numero),
    tentativa: f.tentativa,
    titulo: `${f.numero}. ${f.nome}${f.tentativa > 1 ? ` (tentativa ${f.tentativa})` : ''}`
  }))

  // Só o que existe — nunca uma casa vazia (G.14 §3; era `TOTAL_TECLAS = 16`
  // com o resto apagado, G14-AUDITORIA #59/#61).
  const pontos: Ponto[] = [pontoSpec, pontoPlano, ...pontosFases]

  // G.17 §G: mais de 8 pontos quebra em duas fileiras de tamanho igual (uma
  // só, se couber). `Math.ceil` deixa a primeira com um a mais quando o
  // total é ímpar — o mais perto de "igual" que dá para chegar sem ponto
  // partido ao meio.
  const fileiras: Ponto[][] =
    pontos.length > MAX_PONTOS_POR_FILEIRA
      ? [pontos.slice(0, Math.ceil(pontos.length / 2)), pontos.slice(Math.ceil(pontos.length / 2))]
      : [pontos]

  function mostraNome(p: Ponto): boolean {
    return Boolean(p.sempreComNome) || p.estado === 'curso' || p.estado === 'aguardando' || pontoSobOMouse === p.chave
  }

  return (
    <div className="ilha-trilha">
      <p className="ilha-trilha-titulo">
        {atividade.titulo}
        <span className="mk-pin ilha-trilha-titulo-etapa"> · {rotuloEtapa(atividade)}</span>
      </p>

      <div className="ilha-trilha-fileiras">
        {fileiras.map((fileira, i) => (
          <div key={i} className="ilha-trilha-fileira">
            <div className="ilha-trilha-linha">
              {fileira.map((p) => {
                const eventosDeHover = {
                  onMouseEnter: () => setPontoSobOMouse(p.chave),
                  onMouseLeave: () => setPontoSobOMouse((atual) => (atual === p.chave ? null : atual))
                }
                return (
                  <span key={p.chave} className="ilha-trilha-ponto-coluna">
                    {p.aoClicar ? (
                      <button
                        type="button"
                        className={`ilha-trilha-ponto ilha-trilha-ponto-${p.estado} ilha-trilha-ponto-clicavel`}
                        title={p.titulo}
                        onClick={p.aoClicar}
                        {...eventosDeHover}
                      >
                        {p.rotuloPonto}
                      </button>
                    ) : (
                      <span
                        className={`ilha-trilha-ponto ilha-trilha-ponto-${p.estado}`}
                        title={p.titulo}
                        {...eventosDeHover}
                      >
                        {p.rotuloPonto}
                      </span>
                    )}
                  </span>
                )
              })}
            </div>

            <div className="ilha-trilha-nomes">
              {fileira.map((p) => (
                <span
                  key={p.chave}
                  className={`mk-pin ilha-trilha-nome ${
                    p.estado === 'curso'
                      ? 'ilha-trilha-nome-curso'
                      : p.estado === 'aguardando'
                        ? 'ilha-trilha-nome-aguardando'
                        : ''
                  }`}
                  title={p.titulo}
                >
                  {mostraNome(p) ? (
                    <>
                      {p.nome}
                      {p.tentativa && p.tentativa > 1 ? (
                        <span className="ilha-trilha-versao"> v{p.tentativa}</span>
                      ) : null}
                    </>
                  ) : null}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default TrilhaDeFases
