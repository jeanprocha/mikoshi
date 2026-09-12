import { useEffect, useState } from 'react'
import { ledDoStatus, type FaixaAoVivo } from '../ilha/faixaAoVivo'

const SEM_TEMPO = '--:--'

function formatar(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const mm = String(Math.floor(total / 60)).padStart(2, '0')
  const ss = String(total % 60).padStart(2, '0')
  return `${mm}:${ss}`
}

type Props = {
  dados: FaixaAoVivo
  /**
   * G.19 (docs/G19-ASSUNTOS.md §3.2) — o assunto em foco agora, já formatado
   * `CATEGORIA · Título` (`App.tsx` monta a partir de `recentes.find(i =>
   * i.foco)`) — pin extra na faixa "ao vivo", truncado, com `title` inteiro.
   * Ausente (sem foco, ou a mesa/ilha ainda sem o evento `assuntos`): a
   * faixa desenha exatamente como antes, sem o pin.
   */
  assuntoFoco?: string
}

/**
 * A faixa "ao vivo" do cabeçalho do chat (`App.tsx`, G.14 onda 3,
 * docs/G14-REVISAO-DO-FRONTEND.md §2 item 1) — LED, "há mm:ss", a frase da
 * fase em curso (ou o rótulo de status) e o pin ferramenta·modelo·esforço.
 *
 * G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7) — o incidente de 2026-09-11:
 * o "há mm:ss" precisa de um tick por segundo, mas NADA MAIS no app precisa
 * saber que o relógio andou. Antes, o tick morava em `useRelogioDeFase`
 * (chamado direto em `Ilha.tsx`/`Mesa.tsx`), então o APP INTEIRO
 * re-renderizava a cada segundo — o chat, a lista de atividades, tudo — e
 * cada um desses renders empilhava mais `performance.measure` do react-dom
 * de dev (`zeladorUserTiming.ts`) sem nunca esvaziar. Este componente é o
 * ÚNICO que sabe da hora agora: recebe `inicio`/`correndo` (estáveis — só
 * mudam quando a fase de verdade muda, ver `faixaAoVivo.ts`) e mantém o
 * PRÓPRIO `useState`+`setInterval` — `App`/`Ilha`/`Mesa` nunca re-renderizam
 * por causa do segundo que passou, só este componente, isolado pela
 * fronteira de re-render do React.
 */
function FaixaAoVivoView({ dados, assuntoFoco }: Props): React.JSX.Element {
  const [agora, setAgora] = useState(() => Date.now())

  useEffect(() => {
    if (!dados.correndo) return
    const id = setInterval(() => setAgora(Date.now()), 1000)
    return () => clearInterval(id)
  }, [dados.correndo])

  const tempo =
    dados.correndo && dados.inicio != null ? formatar(agora - dados.inicio) : SEM_TEMPO

  return (
    <div className="ilha-faixa-ao-vivo" title={dados.frase}>
      <span className={ledDoStatus(dados.cor)} />
      <span className="mk-pin ilha-faixa-ao-vivo-tempo">há {tempo}</span>
      <span className="ilha-faixa-ao-vivo-frase">{dados.frase}</span>
      {dados.pin && <span className="mk-pin ilha-faixa-ao-vivo-pin">{dados.pin}</span>}
      {assuntoFoco && (
        // G.19 §I achado da captura / G.20: um separador entre o pin do modelo e o do assunto — sem ele os dois liam como um só ("haiku-4-5 PESSOAL · …").
        <span className="mk-pin ilha-faixa-ao-vivo-pin" title={assuntoFoco}>
          {dados.pin && <span style={{ opacity: 0.5 }}>· </span>}
          {assuntoFoco}
        </span>
      )}
    </div>
  )
}

export default FaixaAoVivoView
