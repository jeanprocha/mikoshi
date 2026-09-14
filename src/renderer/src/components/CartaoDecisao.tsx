import { useContext, useEffect, useRef, useState } from 'react'
import type { GateDoPlano, PerguntaAberta } from '../../../shared/types'
import { useTransporte } from '../transporte/useTransporte'
import { ContextoAbrirDocumento } from '../ilha/documentos/contextoDocumentos'
import { caminhoDoPlano } from '../ilha/plano/gatePorCaminho'
import Markdown from './Markdown'
import './cartaoDecisao.css'

/**
 * G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A) — o item que `App.tsx`
 * guarda em `items` para um cartão de decisão: os dois modos (pergunta e
 * gate do plano) são a MESMA peça (`CartaoDecisao`, abaixo), só o `dados`
 * muda de forma. `aberta` é quem `App.tsx` desliga quando a pergunta/gate
 * some da última lista sem que ESTE cartão tenha mandado a resposta — o
 * sinal de "decidido por outro canal" (voz, ou a barra dentro do
 * `PLAN.md`).
 */
export type ItemDecisao =
  | { tipo: 'pergunta'; apelido: string; dados: PerguntaAberta; aberta: boolean }
  | { tipo: 'gate-plano'; apelido: string; dados: GateDoPlano; aberta: boolean }

type Props = {
  item: ItemDecisao
  /** G.17 §A — a chave "abrir" de um aviso rolou até aqui: 1s de destaque, ver `cartaoDecisao.css`. */
  destacado?: boolean
}

/** `PerguntaAberta.em`/`GateDoPlano.em` (ISO, quando presente) → "hh:mm" — mesma régua de `hora()` em `App.tsx`, só que a partir de uma string. */
function horaDeIso(em?: string): string {
  if (!em) return ''
  const t = new Date(em).getTime()
  if (Number.isNaN(t)) return ''
  const pad = (n: number): string => String(n).padStart(2, '0')
  const d = new Date(t)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

type RespostaPergunta = { opcao?: string; texto: string }

/** "valores" (opção) · «o resto» (texto), quando os dois vierem — nunca só o texto cru sem dizer que também havia uma opção. */
function rotuloResposta(resposta: RespostaPergunta): string {
  return resposta.opcao ?? 'outro'
}

type EstadoPergunta =
  | { tipo: 'aberto' }
  | { tipo: 'enviando'; resposta: RespostaPergunta }
  | { tipo: 'respondida'; resposta: RespostaPergunta }
  | { tipo: 'erro'; mensagem: string }

/**
 * Modo pergunta (G.17 §A): serigrafia laranja, o texto dela em markdown
 * rolável, as opções como chaves empilhadas (a recomendada pré-selecionada),
 * "outro" com campo, e a chave `responder`. `key` no `App.tsx` é o `chave`
 * do item (estável por pergunta) — este componente nunca precisa resetar o
 * próprio estado por prop, porque cada pergunta nova é sempre um item novo.
 */
function CartaoPergunta({
  apelido,
  pergunta,
  aberta,
  destacado
}: {
  apelido: string
  pergunta: PerguntaAberta
  aberta: boolean
  destacado?: boolean
}): React.JSX.Element {
  const transporte = useTransporte()
  const [estado, setEstado] = useState<EstadoPergunta>({ tipo: 'aberto' })
  const [opcaoEscolhida, setOpcaoEscolhida] = useState<string | null>(pergunta.recomendacao ?? null)
  const [outroSelecionado, setOutroSelecionado] = useState(false)
  const [campoAberto, setCampoAberto] = useState(false)
  const [texto, setTexto] = useState('')
  const [mostrarDetalhe, setMostrarDetalhe] = useState(false)

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind !== 'pergunta-respondida') return
      if (evt.apelido !== apelido || evt.id !== pergunta.id) return
      setEstado((atual) => {
        if (atual.tipo !== 'enviando') return atual
        return evt.ok
          ? { tipo: 'respondida', resposta: atual.resposta }
          : { tipo: 'erro', mensagem: evt.erro || 'não deu para entregar a resposta' }
      })
    })
  }, [transporte, apelido, pergunta.id])

  function escolherOpcao(rotulo: string): void {
    setOpcaoEscolhida(rotulo)
    setOutroSelecionado(false)
  }

  function escolherOutro(): void {
    setOutroSelecionado(true)
    setOpcaoEscolhida(null)
    setCampoAberto(true)
  }

  function responder(): void {
    const resposta: RespostaPergunta = { opcao: opcaoEscolhida ?? undefined, texto: texto.trim() }
    setEstado({ tipo: 'enviando', resposta })
    transporte.responderPergunta(apelido, pergunta.id, resposta)
  }

  // G.17 §A: a pergunta sumiu da lista (`gates-do-plano`/`perguntas-abertas`
  // reemitida sem ela) sem que ESTE cartão tenha mandado nada — o Jean
  // respondeu por voz. `estado.tipo === 'aberto'` evita apagar um "enviando"
  // em trânsito por causa de uma corrida com a MESMA resposta que este
  // cartão acabou de mandar (a lista perde a pergunta pelos dois caminhos).
  const respondidaPorVoz = estado.tipo === 'aberto' && !aberta

  if (estado.tipo === 'respondida' || respondidaPorVoz) {
    const resumo =
      estado.tipo === 'respondida'
        ? `✓ respondido: ${rotuloResposta(estado.resposta)}`
        : '✓ respondido por voz'
    return (
      <div className={`mk-cartao mk-decisao ${destacado ? 'mk-decisao-destacado' : ''}`}>
        <div className="mk-decisao-resumo">
          <span className="mk-led mk-led-verde" />
          <span className="mk-pin" style={{ color: 'var(--mk-verde)', opacity: 1 }}>
            {resumo}
          </span>
          <button
            className="mk-chave mk-chave-fantasma"
            onClick={() => setMostrarDetalhe((v) => !v)}
          >
            {mostrarDetalhe ? 'fechar' : 'abrir'}
          </button>
        </div>
        {mostrarDetalhe && (
          <div className="mk-decisao-texto">
            <Markdown text={pergunta.texto} />
            {estado.tipo === 'respondida' && estado.resposta.texto && (
              <p className="mk-pin">você escreveu: “{estado.resposta.texto}”</p>
            )}
          </div>
        )}
      </div>
    )
  }

  const enviando = estado.tipo === 'enviando'
  const desabilitarResponder = enviando || (!opcaoEscolhida && !texto.trim())

  return (
    <div className={`mk-cartao mk-decisao ${destacado ? 'mk-decisao-destacado' : ''}`}>
      <div className="mk-decisao-cabecalho">
        <span className="mk-serigrafia" style={{ color: 'var(--mk-laranja)', opacity: 1 }}>
          A ARQUITETA DO {apelido.toUpperCase()} PERGUNTA
        </span>
        {horaDeIso(pergunta.em) && <span className="mk-pin">{horaDeIso(pergunta.em)}</span>}
      </div>

      <div className="mk-decisao-texto">
        <Markdown text={pergunta.texto} />
      </div>

      {estado.tipo === 'erro' && (
        <p className="mk-pin" style={{ color: 'var(--mk-laranja)' }}>
          {estado.mensagem}
        </p>
      )}

      {pergunta.opcoes && pergunta.opcoes.length > 0 && (
        <div className="mk-decisao-opcoes">
          {pergunta.opcoes.map((op) => (
            <button
              key={op.rotulo}
              type="button"
              className={`mk-decisao-opcao ${opcaoEscolhida === op.rotulo ? 'mk-decisao-opcao-selecionada' : ''}`}
              onClick={() => escolherOpcao(op.rotulo)}
              disabled={enviando}
            >
              <span className="mk-decisao-opcao-rotulo">
                {op.rotulo}
                {op.rotulo === pergunta.recomendacao && (
                  <span className="mk-pin mk-decisao-recomendada"> · recomendada</span>
                )}
              </span>
              {op.porque && <span className="mk-pin mk-decisao-porque">{op.porque}</span>}
            </button>
          ))}
          <button
            type="button"
            className={`mk-decisao-opcao ${outroSelecionado ? 'mk-decisao-opcao-selecionada' : ''}`}
            onClick={escolherOutro}
            disabled={enviando}
          >
            <span className="mk-decisao-opcao-rotulo">outro</span>
          </button>
        </div>
      )}

      {(campoAberto || !pergunta.opcoes || pergunta.opcoes.length === 0) && (
        <textarea
          className="mk-campo mk-decisao-campo"
          placeholder="escreva a sua resposta"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          disabled={enviando}
        />
      )}

      <div className="mk-decisao-chaves">
        <button
          className="mk-chave mk-chave-primaria"
          disabled={desabilitarResponder}
          onClick={responder}
        >
          responder
        </button>
        {enviando && <span className="mk-pin">enviando…</span>}
      </div>
    </div>
  )
}

type EstadoGate =
  | { tipo: 'aberto' }
  | { tipo: 'enviando' }
  | { tipo: 'entregue'; decisao: 'aprovar' | 'reprovar' }
  | { tipo: 'erro'; mensagem: string }

/** `teste` da fase, truncado a 120 caracteres com "…" — o critério de "passou" cabe numa linha do checklist. */
function truncarTeste(teste: string): string {
  const t = teste.trim()
  return t.length <= 120 ? t : `${t.slice(0, 119).trimEnd()}…`
}

/**
 * G.24 §3.D (docs/G24-ANALISE-DE-USO-E-UX.md §3.D, "o gate como
 * checklist") — o corpo do cartão do gate: as fases em uma linha cada, o
 * bloco "decidi sem perguntar" em destaque laranja, e só então a prosa
 * completa (`gate.texto`) continua disponível por baixo — nunca escondida,
 * porque `decisoes` hoje é um recorte dela, não um substituto. Sem `fases`
 * (gate de uma ponte anterior a esta etapa, ou lido de um `.pergunta.json`
 * antigo), cai inteiro para a prosa de sempre.
 */
function ConteudoDoGate({ gate }: { gate: GateDoPlano }): React.JSX.Element {
  if (!gate.fases || gate.fases.length === 0) {
    return <Markdown text={gate.texto} />
  }
  return (
    <div className="mk-decisao-checklist">
      <ol className="mk-decisao-checklist-lista">
        {gate.fases.map((f) => (
          <li key={f.numero} className="mk-decisao-checklist-item">
            <span className="mk-decisao-checklist-nome">
              {f.numero}. {f.nome}
            </span>
            <span className="mk-pin mk-decisao-checklist-teste"> — {truncarTeste(f.teste)}</span>
          </li>
        ))}
      </ol>
      {gate.decisoes && (
        <div className="mk-decisao-decidiu-sozinha">
          <span className="mk-serigrafia" style={{ color: 'var(--mk-laranja)', opacity: 1 }}>
            decidi sem perguntar
          </span>
          <p className="mk-decisao-decidiu-sozinha-texto">{gate.decisoes}</p>
        </div>
      )}
    </div>
  )
}

/**
 * Modo gate do plano (G.17 §A) — mesma casca do cartão, o resumo dela, a
 * chave `ver o plano` (abre o `PLAN.md` pela mesma rota da §9 — G.13 §9) e
 * `aprovar`/`reprovar`, reaproveitando a LÓGICA de `plano/BarraDecisaoPlano.tsx`
 * (duplicada aqui de propósito — a barra dentro do `PLAN.md` continua
 * existindo e não é território deste cartão mexer nela).
 */
function CartaoGate({
  apelido,
  gate,
  aberta,
  destacado
}: {
  apelido: string
  gate: GateDoPlano
  aberta: boolean
  destacado?: boolean
}): React.JSX.Element {
  const transporte = useTransporte()
  // `useAbrirDocumento()` lançaria na mesa (sem `ContextoAbrirDocumento`
  // por perto — só a Ilha provê, docs/G13-PALCO-NO-USO-REAL.md §8): lendo o
  // Context diretamente, `abrirDocumento` vem `null` lá e a chave "ver o
  // plano" simplesmente não aparece, em vez de derrubar o cartão inteiro.
  const abrirDocumento = useContext(ContextoAbrirDocumento)
  const [estado, setEstado] = useState<EstadoGate>({ tipo: 'aberto' })
  const [comentario, setComentario] = useState('')
  const [campoDestacado, setCampoDestacado] = useState(false)
  const [mostrarDetalhe, setMostrarDetalhe] = useState(false)
  // Guarda qual das duas chaves foi clicada por último — `plano-decidido`
  // não carrega a decisão de volta, só `ok`/`erro` (mesmo contrato de
  // `BarraDecisaoPlano.tsx`).
  const decisaoEnviadaRef = useRef<'aprovar' | 'reprovar'>('aprovar')

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind !== 'plano-decidido' || evt.apelido !== apelido) return
      setEstado((atual) => {
        if (atual.tipo !== 'enviando') return atual
        return evt.ok
          ? { tipo: 'entregue', decisao: decisaoEnviadaRef.current }
          : { tipo: 'erro', mensagem: evt.erro || 'não deu para entregar a resposta' }
      })
    })
  }, [transporte, apelido])

  function decidir(decisao: 'aprovar' | 'reprovar'): void {
    const texto = comentario.trim()
    if (decisao === 'reprovar' && !texto) {
      setCampoDestacado(true)
      return
    }
    setCampoDestacado(false)
    decisaoEnviadaRef.current = decisao
    setEstado({ tipo: 'enviando' })
    transporte.decidirPlano(apelido, decisao, texto)
  }

  const respondidoPorVoz = estado.tipo === 'aberto' && !aberta

  if (estado.tipo === 'entregue' || respondidoPorVoz) {
    const resumo =
      estado.tipo === 'entregue'
        ? `✓ ${estado.decisao === 'aprovar' ? 'aprovado' : 'reprovado'}`
        : '✓ decidido por voz'
    return (
      <div className={`mk-cartao mk-decisao ${destacado ? 'mk-decisao-destacado' : ''}`}>
        <div className="mk-decisao-resumo">
          <span className="mk-led mk-led-verde" />
          <span className="mk-pin" style={{ color: 'var(--mk-verde)', opacity: 1 }}>
            {resumo}
          </span>
          <button
            className="mk-chave mk-chave-fantasma"
            onClick={() => setMostrarDetalhe((v) => !v)}
          >
            {mostrarDetalhe ? 'fechar' : 'abrir'}
          </button>
        </div>
        {mostrarDetalhe && (
          <div className="mk-decisao-texto">
            <ConteudoDoGate gate={gate} />
          </div>
        )}
      </div>
    )
  }

  const enviando = estado.tipo === 'enviando'

  return (
    <div className={`mk-cartao mk-decisao ${destacado ? 'mk-decisao-destacado' : ''}`}>
      <div className="mk-decisao-cabecalho">
        <span className="mk-serigrafia" style={{ color: 'var(--mk-laranja)', opacity: 1 }}>
          A ARQUITETA DO {apelido.toUpperCase()} QUER O SEU OK NO PLANO
        </span>
        {horaDeIso(gate.em) && <span className="mk-pin">{horaDeIso(gate.em)}</span>}
      </div>

      <div className="mk-decisao-texto">
        <ConteudoDoGate gate={gate} />
      </div>

      {estado.tipo === 'erro' && (
        <p className="mk-pin" style={{ color: 'var(--mk-laranja)' }}>
          {estado.mensagem}
        </p>
      )}

      {abrirDocumento && gate.slug && (
        <div>
          <button
            className="mk-chave mk-chave-acao"
            onClick={() => abrirDocumento(caminhoDoPlano(gate.slug as string), 'PLAN.md')}
            title="Abre o PLAN.md desta atividade numa aba"
          >
            ver o plano
          </button>
        </div>
      )}

      <textarea
        className={`mk-campo mk-decisao-campo ${campoDestacado ? 'mk-decisao-campo-vazio' : ''}`}
        placeholder="comentário — obrigatório para reprovar"
        value={comentario}
        onChange={(e) => {
          setComentario(e.target.value)
          if (campoDestacado) setCampoDestacado(false)
        }}
        disabled={enviando}
      />

      <div className="mk-decisao-chaves">
        <button
          className="mk-chave mk-chave-primaria"
          disabled={enviando}
          onClick={() => decidir('aprovar')}
        >
          aprovar
        </button>
        <button
          className="mk-chave mk-chave-perigo"
          disabled={enviando}
          onClick={() => decidir('reprovar')}
        >
          reprovar
        </button>
        {enviando && <span className="mk-pin">enviando…</span>}
      </div>
    </div>
  )
}

/**
 * G.17 §A — o cartão de decisão no chat: a mesma matéria do cartão de
 * confirmação (DESIGN.md "Tool Card"), num item PRÓPRIO da conversa
 * (`kind: 'decisao'`, `App.tsx`), no lugar em que a pergunta/gate chegou —
 * nunca sticky, nunca abrindo o palco sozinho.
 */
function CartaoDecisao({ item, destacado }: Props): React.JSX.Element {
  if (item.tipo === 'pergunta') {
    return (
      <CartaoPergunta
        apelido={item.apelido}
        pergunta={item.dados}
        aberta={item.aberta}
        destacado={destacado}
      />
    )
  }
  return (
    <CartaoGate
      apelido={item.apelido}
      gate={item.dados}
      aberta={item.aberta}
      destacado={destacado}
    />
  )
}

export default CartaoDecisao
