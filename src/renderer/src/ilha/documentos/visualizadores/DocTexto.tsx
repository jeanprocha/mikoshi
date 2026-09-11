import { useState } from 'react'

/**
 * `texto`/`codigo`/`html`: mono, com rolagem (item 6 do plano, §8) — `html`
 * SEMPRE como código-fonte, nunca renderizado (é este mesmo componente que
 * `VisualizadorDocumento.tsx` usa para a categoria `html`, junto de `texto`
 * e `codigo`). "Quebra de linha opcional" é a única interação — nasce
 * LIGADA agora (G.13 §8 fase 2, pedido do Jean: sem isto uma linha comprida
 * virava rolagem lateral em vez de dar para ler de relance) e o Jean desliga
 * quando preferir a linha inteira visível, rolando para o lado.
 */
function DocTexto({ texto }: { texto: string }): React.JSX.Element {
  const [quebrar, setQuebrar] = useState(true)

  return (
    <div className="mk-documento-texto">
      <button
        className="mk-chave mk-documento-texto-quebrar"
        onClick={() => setQuebrar((v) => !v)}
        title="alterna se a linha comprida quebra ou rola para o lado"
      >
        {quebrar ? 'sem quebra de linha' : 'quebrar linha'}
      </button>
      <pre className={`mk-documento-pre ${quebrar ? 'mk-documento-pre-quebrada' : ''}`}>{texto}</pre>
    </div>
  )
}

export default DocTexto
