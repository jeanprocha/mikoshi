import { tamanhoLegivel } from '../../vps/formato'

/** `outro` (`xlsx`, `zip`, binário sem categoria conhecida): um cartão com nome, tamanho e "sem visualizador para este tipo ainda" (item 6 do plano, §8). */
function DocOutro({ nome, tamanho }: { nome: string; tamanho: number }): React.JSX.Element {
  return (
    <div className="mk-cartao mk-documento-outro">
      <p className="mk-documento-outro-nome">{nome}</p>
      <p className="mk-pin">{tamanhoLegivel(tamanho)}</p>
      <p className="mk-espelho-vazio">sem visualizador para este tipo ainda</p>
    </div>
  )
}

export default DocOutro
