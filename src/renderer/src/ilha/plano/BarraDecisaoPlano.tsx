import { useEffect, useState } from 'react'
import type { GateDoPlano } from '../../../../shared/types'
import { useTransporte } from '../../transporte/useTransporte'
import Markdown from '../../components/Markdown'
import './plano.css'

type Estado =
  | { tipo: 'idle' }
  | { tipo: 'enviando' }
  | { tipo: 'entregue' }
  | { tipo: 'erro'; mensagem: string }

type Props = {
  gate: GateDoPlano
}

/**
 * A barra de decisão do plano (G.13 §9, docs/G13-PALCO-NO-USO-REAL.md §9) —
 * rodapé fixo do visualizador quando o documento aberto é o `PLAN.md` de um
 * gate esperando o Jean (`documentos/VisualizadorDocumento.tsx` decide
 * QUANDO montar; esta função só sabe decidir). "Comentar" não é uma terceira
 * chave — é o campo, que viaja junto com `aprovar`/`reprovar` (decisão do
 * plano, §9): reprovar sem texto não manda nada (é o que a Arquiteta usa
 * para revisar) e destaca o campo; aprovar aceita o campo vazio, o texto
 * como observação.
 *
 * Um depósito só, pelo MESMO canal que `TrabalhoService.responderArquiteta`
 * já usa quando o Jean decide pela conversa — `decidirPlano` (o contrato já
 * escrito em `shared/types.ts`) é quem faz a ponte do lado do main.
 *
 * `VisualizadorDocumento.tsx` monta esta função com `key={gate.apelido}` —
 * trocar de PLAN.md (outro projeto, outro gate) precisa REMONTAR, não só
 * receber uma prop nova: um `useEffect` resetando `comentario`/`estado` a
 * cada troca de apelido é exatamente o "derivar estado de uma prop dentro
 * de efeito" que o eslint deste projeto (`react-hooks/set-state-in-effect`)
 * recusa — a `key` resolve sem efeito nenhum (mesmo raciocínio do React:
 * "resetting state with a key").
 */
function BarraDecisaoPlano({ gate }: Props): React.JSX.Element {
  const transporte = useTransporte()
  const [comentario, setComentario] = useState('')
  const [campoDestacado, setCampoDestacado] = useState(false)
  const [estado, setEstado] = useState<Estado>({ tipo: 'idle' })

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind !== 'plano-decidido' || evt.apelido !== gate.apelido) return
      if (evt.ok) setEstado({ tipo: 'entregue' })
      else setEstado({ tipo: 'erro', mensagem: evt.erro || 'não deu para entregar a resposta' })
    })
  }, [transporte, gate.apelido])

  // G.16 §5, salto 7 ("gate na tela") — docs/G16-VALIDACAO-DO-FLUXO-PELA-MIKOSHI.md:
  // até aqui o validador só tinha um PROXY (a pergunta chegando ao PC), que
  // prova um limite inferior mas não que a barra MONTOU de fato. `[obs]` é a
  // migalha que `index.ts` (`console-message`) já sabe converter em
  // `ui-observado` — mesma técnica que outras telas já usam, nenhum canal
  // novo. Uma vez por MONTAGEM (a `key={gate.apelido}` de
  // `VisualizadorDocumento.tsx` já garante isso: gate novo é componente
  // novo), nunca por re-render.
  useEffect(() => {
    console.info(`[obs] gate:aberto apelido=${gate.apelido} slug=${gate.slug ?? '-'}`)
  }, [gate.apelido, gate.slug])

  function decidir(decisao: 'aprovar' | 'reprovar'): void {
    const texto = comentario.trim()
    if (decisao === 'reprovar' && !texto) {
      setCampoDestacado(true)
      return
    }
    setCampoDestacado(false)
    setEstado({ tipo: 'enviando' })
    transporte.decidirPlano(gate.apelido, decisao, texto)
  }

  if (estado.tipo === 'entregue') {
    return (
      <div className="mk-plano-barra mk-plano-barra-entregue">
        <span className="mk-serigrafia" style={{ color: 'var(--mk-verde)', opacity: 1 }}>
          ✓ resposta entregue — ela segue de onde parou
        </span>
      </div>
    )
  }

  const enviando = estado.tipo === 'enviando'

  return (
    <div className="mk-plano-barra">
      <div className="mk-plano-barra-cabecalho">
        <span className="mk-serigrafia" style={{ color: 'var(--mk-laranja)', opacity: 1 }}>
          O OK DO PLANO · {gate.apelido}
        </span>
        {enviando && <span className="mk-pin">enviando…</span>}
        {estado.tipo === 'erro' && (
          <span className="mk-pin" style={{ color: 'var(--mk-laranja)' }}>
            {estado.mensagem}
          </span>
        )}
      </div>

      <div className="mk-cartao mk-plano-barra-resumo">
        <Markdown text={gate.texto} />
      </div>

      <textarea
        className={`mk-campo mk-plano-barra-campo ${campoDestacado ? 'mk-plano-barra-campo-vazio' : ''}`}
        placeholder="comentário — obrigatório para reprovar"
        value={comentario}
        onChange={(e) => {
          setComentario(e.target.value)
          if (campoDestacado) setCampoDestacado(false)
        }}
      />

      <div className="mk-plano-barra-chaves">
        <button
          className="mk-chave mk-chave-primaria"
          disabled={enviando}
          onClick={() => decidir('aprovar')}
          title="aprova o plano — a Arquiteta executa"
        >
          aprovar
        </button>
        <button
          className="mk-chave mk-chave-perigo"
          disabled={enviando}
          onClick={() => decidir('reprovar')}
          title="reprova o plano — a Arquiteta revisa com o seu comentário e pede o ok de novo"
        >
          reprovar
        </button>
      </div>
    </div>
  )
}

export default BarraDecisaoPlano
