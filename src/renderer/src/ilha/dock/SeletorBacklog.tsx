import { useState } from 'react'
import type { ItemDoBacklog } from '../../../../shared/types'
import { dataCurta } from '../vps/formato'
import type { EstadoBacklog } from './useBacklog'

type Props = {
  backlog: EstadoBacklog
  onEscolher: (item: ItemDoBacklog) => void
  onFechar: () => void
}

const FILTRO_TODOS = 'todos'

/** `"2026-09-11"` → `"11/09"` — o mesmo corte curto do pin de dia, "sempre o mais atual em cima" (pedido do Jean, G.18 §1.2). Fora do formato, volta como veio. */
function diaCurto(dataSlug: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataSlug)
  if (!m) return dataSlug
  const [, , mes, dia] = m
  return `${dia}/${mes}`
}

/** A "data" da linha — o dia da pasta quando existe (o dado mais estável, sempre presente); `concluidaEm` só como fallback (o carimbo pode faltar num item derivado, G.18 §1.2 último parágrafo). */
function rotuloData(item: ItemDoBacklog): string {
  if (item.dataSlug) return diaCurto(item.dataSlug)
  if (item.concluidaEm) return dataCurta(item.concluidaEm).split(' ')[0]
  return '—'
}

/**
 * G.18 §1.2/§1.4 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md) — o seletor de
 * backlog, dentro da dock lateral: dois filtros em cima (PROJETO, DIA), a
 * lista filtrada embaixo, sempre com o mais recente em cima. **Pedido do
 * Jean (mesmo dia): "filtrar por projeto e também por dia, sempre o mais
 * atual em cima."**
 *
 * A lista já vem ORDENADA do main (mais recente primeiro) — este componente
 * só FILTRA, nunca reordena; os pins de PROJETO/DIA nascem na ordem em que
 * os valores aparecem pela primeira vez em `backlog.itens` (que já é a
 * ordem de recência), então "mais recente à esquerda" (o pedido do DIA)
 * sai de graça de um `Set`, sem precisar ordenar de novo aqui.
 */
function SeletorBacklog({ backlog, onEscolher, onFechar }: Props): React.JSX.Element {
  const [filtroProjeto, setFiltroProjeto] = useState<string>(FILTRO_TODOS)
  const [filtroDia, setFiltroDia] = useState<string>(FILTRO_TODOS)

  const projetos = [...new Set(backlog.itens.map((i) => i.apelido))]
  const dias = [...new Set(backlog.itens.flatMap((i) => (i.dataSlug ? [i.dataSlug] : [])))]

  const filtrados = backlog.itens.filter(
    (i) =>
      (filtroProjeto === FILTRO_TODOS || i.apelido === filtroProjeto) &&
      (filtroDia === FILTRO_TODOS || i.dataSlug === filtroDia)
  )

  return (
    <div className="ilha-dock-seletor">
      <div className="ilha-dock-seletor-cabecalho">
        <span className="mk-serigrafia">backlog</span>
        <button className="mk-chave mk-chave-fantasma" onClick={onFechar}>
          fechar
        </button>
      </div>

      {projetos.length > 1 && (
        <div className="ilha-dock-seletor-filtros">
          <button
            className={`mk-pin ilha-dock-seletor-pin ${filtroProjeto === FILTRO_TODOS ? 'ilha-dock-seletor-pin-ativo' : ''}`}
            onClick={() => setFiltroProjeto(FILTRO_TODOS)}
          >
            todos
          </button>
          {projetos.map((apelido) => (
            <button
              key={apelido}
              className={`mk-pin ilha-dock-seletor-pin ${filtroProjeto === apelido ? 'ilha-dock-seletor-pin-ativo' : ''}`}
              onClick={() => setFiltroProjeto(apelido)}
            >
              {apelido}
            </button>
          ))}
        </div>
      )}

      {dias.length > 1 && (
        <div className="ilha-dock-seletor-filtros">
          <button
            className={`mk-pin ilha-dock-seletor-pin ${filtroDia === FILTRO_TODOS ? 'ilha-dock-seletor-pin-ativo' : ''}`}
            onClick={() => setFiltroDia(FILTRO_TODOS)}
          >
            todos
          </button>
          {dias.map((dataSlug) => (
            <button
              key={dataSlug}
              className={`mk-pin ilha-dock-seletor-pin ${filtroDia === dataSlug ? 'ilha-dock-seletor-pin-ativo' : ''}`}
              onClick={() => setFiltroDia(dataSlug)}
            >
              {diaCurto(dataSlug)}
            </button>
          ))}
        </div>
      )}

      {backlog.carregando && <p className="mk-espelho-vazio">carregando…</p>}
      {!backlog.carregando && backlog.erro && <p className="mk-espelho-erro">{backlog.erro}</p>}
      {!backlog.carregando && !backlog.erro && filtrados.length === 0 && (
        <p className="mk-espelho-vazio">nada no backlog</p>
      )}

      {!backlog.carregando && !backlog.erro && filtrados.length > 0 && (
        <div className="ilha-dock-seletor-lista">
          {filtrados.map((item) => (
            <button
              key={`${item.apelido}-${item.slug}`}
              className="ilha-dock-seletor-item"
              title={item.slug}
              onClick={() => onEscolher(item)}
            >
              <span className="mk-pin ilha-dock-seletor-item-data">{rotuloData(item)}</span>
              <span className="ilha-dock-seletor-item-titulo">{item.titulo}</span>
              {filtroProjeto === FILTRO_TODOS && (
                <span className="mk-pin ilha-dock-seletor-item-projeto">{item.apelido}</span>
              )}
              <span className="mk-pin ilha-dock-seletor-item-estado">{item.estado}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default SeletorBacklog
