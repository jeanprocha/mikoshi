import type { Comando, SugestaoComando } from './comandos'
import './menuDeComandos.css'

type Props = {
  sugestao: SugestaoComando
  /** Índice do item realçado pelas setas ↑↓ (App.tsx é quem mexe nisto — este componente não tem estado próprio). */
  ativo: number
  /** Clique num item — o mesmo caminho de Enter/Tab no campo (App.tsx decide o que fazer com o item escolhido). */
  onEscolher: (item: Comando | string) => void
  /** Clicar no fundo do popover, fora de qualquer item — um jeito de fechar sem sair do campo (Esc/blur continuam sendo o caminho principal, tratados em App.tsx). */
  onFechar: () => void
}

/**
 * G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4) — o popover do `/`. SEM
 * `<input>` próprio: quem captura o teclado é o `<textarea>` do chat
 * (App.tsx) — ↑↓ mudam `ativo`, Enter/Tab completam, Esc fecha; este
 * componente só DESENHA a lista para o `ativo` atual e devolve o clique.
 *
 * `onMouseDown` (não `onClick`) com `preventDefault` no item: o mousedown
 * por padrão tira o foco do `<textarea>` antes do clique terminar — sem
 * isso o campo perderia o foco a cada escolha, e o `onBlur` dele (que fecha
 * o menu depois de um atraso, ver App.tsx) entraria numa corrida com o
 * clique. Prevenindo o mousedown o foco nunca sai do campo.
 */
function MenuDeComandos({ sugestao, ativo, onEscolher, onFechar }: Props): React.JSX.Element {
  return (
    <div
      className="mk-cartao mk-menu-comandos"
      role="listbox"
      onMouseDown={(e) => {
        // Só quando o clique foi no fundo do popover em si (padding), não
        // num item — os botões abaixo cuidam do próprio `preventDefault`.
        if (e.target === e.currentTarget) {
          e.preventDefault()
          onFechar()
        }
      }}
    >
      {sugestao.nivel === 'comando'
        ? sugestao.itens.map((item, i) => (
            <button
              key={item.nome}
              type="button"
              role="option"
              aria-selected={i === ativo}
              className={`mk-menu-comandos-item ${i === ativo ? 'mk-menu-comandos-item-ativo' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                onEscolher(item)
              }}
            >
              <span className="mk-menu-comandos-nome">/{item.nome}</span>
              <span className="mk-menu-comandos-descricao">{item.descricao}</span>
            </button>
          ))
        : sugestao.itens.map((apelido, i) => (
            <button
              key={apelido}
              type="button"
              role="option"
              aria-selected={i === ativo}
              className={`mk-menu-comandos-item ${i === ativo ? 'mk-menu-comandos-item-ativo' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                onEscolher(apelido)
              }}
            >
              <span className="mk-menu-comandos-nome">{apelido}</span>
            </button>
          ))}
    </div>
  )
}

export default MenuDeComandos
