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
  /** Tentativa > 1 (G.14 §3): um pequeno "v2" ao lado do nome. */
  tentativa?: number
  titulo: string
  /** G.13 §9: só o ponto PLANO ganha isto, e só quando dá para abrir o `PLAN.md` — vira `<button>` em vez de `<span>`. */
  aoClicar?: () => void
}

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
 * O cabeçalho serigrafado e a chave `assumir` saíram daqui: com o card tendo
 * agora um cabeçalho só (`CardAtividades.tsx`), este componente é só o corpo
 * expandido — o título em prosa da atividade selecionada, e a trilha.
 */
function TrilhaDeFases({ atividade }: Props): React.JSX.Element {
  const fases = atividade.fases
  const plano = usePlano()
  const abrirDocumento = useAbrirDocumento()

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
    titulo: atividade.estado === 'spec' ? 'escrevendo a SPEC' : 'SPEC escrita'
  }
  const pontoPlano: Ponto = {
    chave: 'etapa-plano',
    estado: estadoDaEtapa(atividade.estado, 'plano'),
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

  const pontosFases: Ponto[] = fases.map((f) => ({
    chave: `fase-${f.numero}`,
    estado: estadoDoPonto(f.estado),
    nome: f.nome,
    tentativa: f.tentativa,
    titulo: `${f.numero}. ${f.nome}${f.tentativa > 1 ? ` (tentativa ${f.tentativa})` : ''}`
  }))

  // Só o que existe — nunca uma casa vazia (G.14 §3; era `TOTAL_TECLAS = 16`
  // com o resto apagado, G14-AUDITORIA #59/#61).
  const pontos: Ponto[] = [pontoSpec, pontoPlano, ...pontosFases]

  return (
    <div className="ilha-trilha">
      <p className="ilha-trilha-titulo">
        {atividade.titulo}
        <span className="mk-pin ilha-trilha-titulo-etapa"> · {rotuloEtapa(atividade)}</span>
      </p>

      <div className="ilha-trilha-linha">
        {pontos.map((p) =>
          p.aoClicar ? (
            <span key={p.chave} className="ilha-trilha-ponto-coluna">
              <button
                type="button"
                className={`ilha-trilha-ponto ilha-trilha-ponto-${p.estado} ilha-trilha-ponto-clicavel`}
                title={p.titulo}
                onClick={p.aoClicar}
              />
            </span>
          ) : (
            <span key={p.chave} className="ilha-trilha-ponto-coluna">
              <span className={`ilha-trilha-ponto ilha-trilha-ponto-${p.estado}`} title={p.titulo} />
            </span>
          )
        )}
      </div>

      <div className="ilha-trilha-nomes">
        {pontos.map((p) => (
          <span
            key={p.chave}
            className={`mk-pin ilha-trilha-nome ${p.estado === 'curso' ? 'ilha-trilha-nome-curso' : ''}`}
            title={p.titulo}
          >
            {p.nome}
            {p.tentativa && p.tentativa > 1 ? (
              <span className="ilha-trilha-versao"> v{p.tentativa}</span>
            ) : null}
          </span>
        ))}
      </div>
    </div>
  )
}

export default TrilhaDeFases
