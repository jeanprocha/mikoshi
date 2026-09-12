import { useState } from 'react'
import type { CategoriaDeAssuntos, ItemDoAssunto } from '../../../shared/types'
import { IconeAssuntos, IconeMais, IconeMenu, IconeSeta } from './IconesConversas'
import './barraAssuntos.css'

/** Rótulo interno para "sem grupo" em `ListaDeConversas` não existe aqui —
 * toda categoria tem nome, não há "sem categoria" nesta tela (G19-ASSUNTOS.md
 * §1.2: um assunto sempre nasce dentro de uma categoria). */

/** Mesmo truque de `TIPO_ARRASTO_CONVERSA` (App.tsx/ListaDeConversas): um
 * tipo de dado PRÓPRIO no `dataTransfer`, nunca `text/plain` (que qualquer
 * seleção de texto arrastada por engano também preenche). */
const TIPO_ARRASTO_ASSUNTO = 'application/x-mikoshi-assunto'

type PropsBarraAssuntos = {
  categorias: CategoriaDeAssuntos[]
  recentes: ItemDoAssunto[]
  recolhida: boolean
  onAlternarRecolhida: () => void
  onAbrir: (id: string) => void
  onFechar: (id: string) => void
  onCriar: (categoria: string, titulo: string) => void
  onRenomear: (id: string, titulo: string) => void
  onMover: (id: string, categoria: string) => void
  /** O rodapé "+ categoria" (fluxo de dois passos: nome da categoria, depois
   * o título do primeiro assunto) — mesma assinatura de `onCriar` porque não
   * há canal separado só para nascer uma categoria vazia (G19-ASSUNTOS.md
   * §3.1: "uma categoria nasce sempre com um assunto"). Prop própria (em vez
   * de reaproveitar `onCriar` direto) só para o componente distinguir a
   * origem do clique se um dia precisar — hoje as duas costumam apontar para
   * a MESMA função em `App.tsx`. */
  onCriarCategoria: (categoria: string, titulo: string) => void
  /** "há 2 min"/"há 3 h"/"ontem 21:10"/"10/09 21:10" — o MESMO helper que
   * `App.tsx` já usa no rodapé de cada fala e em `ListaDeConversas`
   * (`haQuanto`), passado por prop para não duplicar a régua de calendário
   * (hoje/ontem/data) num segundo módulo. */
  haQuanto: (em: number) => string
}

/**
 * G.19 (docs/G19-ASSUNTOS.md §3.1) — a barra ASSUNTOS: categorias em
 * serigrafia, cada uma com os assuntos tocados nos últimos N dias
 * (`recentes`, já filtrados e ordenados pelo main). Visual e interação no
 * molde de `ListaDeConversas` (App.tsx) — grupo recolhível, menu ⋯ no hover,
 * renomear inline, arrastar entre grupos — reaproveitados sem alterar
 * aquele componente (território de outro agente nesta rodada).
 */
function BarraAssuntos({
  categorias,
  recentes,
  recolhida,
  onAlternarRecolhida,
  onAbrir,
  onFechar,
  onCriar,
  onRenomear,
  onMover,
  onCriarCategoria,
  haQuanto
}: PropsBarraAssuntos): React.JSX.Element {
  const [secoesFechadas, setSecoesFechadas] = useState<Set<string>>(new Set())
  const [menuAberto, setMenuAberto] = useState<string | null>(null)
  const [renomeando, setRenomeando] = useState<string | null>(null)
  const [tituloDraft, setTituloDraft] = useState('')
  const [movendoPara, setMovendoPara] = useState<string | null>(null)
  const [criandoEm, setCriandoEm] = useState<string | null>(null)
  const [tituloNovoAssunto, setTituloNovoAssunto] = useState('')
  // O rodapé "+ categoria": 0 fechado, 1 pedindo o nome, 2 pedindo o título
  // do primeiro assunto (G19-ASSUNTOS.md §3.1: "campo de DOIS passos").
  const [passoNovaCategoria, setPassoNovaCategoria] = useState<0 | 1 | 2>(0)
  const [novaCategoriaNome, setNovaCategoriaNome] = useState('')
  const [novaCategoriaTitulo, setNovaCategoriaTitulo] = useState('')
  // Mesmo par `arrastando`/`alvoSobre` de `ListaDeConversas` — `arrastando`
  // guarda o id do assunto (posto no `dragstart`, único jeito confiável de
  // saber a CATEGORIA de origem durante o `dragover`); `alvoSobre` é o nome
  // da categoria destacada.
  const [arrastando, setArrastando] = useState<string | null>(null)
  const [alvoSobre, setAlvoSobre] = useState<string | null>(null)

  if (recolhida) {
    return (
      <div className="mk-assuntos">
        <button className="mk-assuntos-trilho" onClick={onAlternarRecolhida} title="assuntos">
          <IconeAssuntos />
        </button>
      </div>
    )
  }

  const porCategoria = new Map<string, ItemDoAssunto[]>()
  for (const c of categorias) porCategoria.set(c.nome, [])
  for (const item of recentes) {
    const lista = porCategoria.get(item.categoria)
    if (lista) lista.push(item)
  }
  for (const lista of porCategoria.values()) {
    lista.sort((a, b) => Date.parse(b.tocadoEm) - Date.parse(a.tocadoEm))
  }

  // Categorias com assunto aberto primeiro, depois alfabética (G19-ASSUNTOS.md §3.1).
  const ordenadas = [...categorias].sort((a, b) => {
    const abertoA = (porCategoria.get(a.nome) ?? []).some((i) => i.aberto)
    const abertoB = (porCategoria.get(b.nome) ?? []).some((i) => i.aberto)
    if (abertoA !== abertoB) return abertoA ? -1 : 1
    return a.nome.localeCompare(b.nome)
  })

  function alternarSecao(nome: string): void {
    setSecoesFechadas((prev) => {
      const proximo = new Set(prev)
      if (proximo.has(nome)) proximo.delete(nome)
      else proximo.add(nome)
      return proximo
    })
  }

  function iniciarRenomear(item: ItemDoAssunto): void {
    setMenuAberto(null)
    setMovendoPara(null)
    setRenomeando(item.id)
    setTituloDraft(item.titulo)
  }

  function confirmarRenomear(id: string): void {
    const titulo = tituloDraft.trim()
    if (titulo) onRenomear(id, titulo)
    setRenomeando(null)
  }

  function abrirCampoNovoAssunto(categoria: string): void {
    setCriandoEm((atual) => (atual === categoria ? null : categoria))
    setTituloNovoAssunto('')
  }

  function confirmarNovoAssunto(categoria: string): void {
    const titulo = tituloNovoAssunto.trim()
    if (titulo) onCriar(categoria, titulo)
    setCriandoEm(null)
    setTituloNovoAssunto('')
  }

  /** A categoria de quem está sendo arrastado agora — só existe com um
   * arrasto em andamento; evita ler o `dataTransfer` (só legível de
   * verdade no `drop`) durante o `dragover`. */
  function categoriaDoArrastando(): string | null {
    if (arrastando == null) return null
    return recentes.find((i) => i.id === arrastando)?.categoria ?? null
  }

  function aoIniciarArrasto(e: React.DragEvent<HTMLDivElement>, item: ItemDoAssunto): void {
    e.dataTransfer.setData(TIPO_ARRASTO_ASSUNTO, item.id)
    e.dataTransfer.effectAllowed = 'move'
    setArrastando(item.id)
  }

  function aoTerminarArrasto(): void {
    setArrastando(null)
    setAlvoSobre(null)
  }

  function aoPassarArrastoSobreCategoria(e: React.DragEvent<HTMLElement>, nome: string): void {
    if (!e.dataTransfer.types.includes(TIPO_ARRASTO_ASSUNTO)) return
    e.preventDefault() // sem isto o navegador recusa o `drop`
    e.dataTransfer.dropEffect = 'move'
    setAlvoSobre(nome === categoriaDoArrastando() ? null : nome)
  }

  function aoSairDaCategoria(nome: string): void {
    setAlvoSobre((atual) => (atual === nome ? null : atual))
  }

  function aoSoltarNaCategoria(e: React.DragEvent<HTMLElement>, nome: string): void {
    e.preventDefault()
    const id = e.dataTransfer.getData(TIPO_ARRASTO_ASSUNTO)
    setAlvoSobre(null)
    setArrastando(null)
    if (!id) return
    if (nome === categoriaDoArrastando()) return // soltar na própria categoria não chama nada
    onMover(id, nome)
  }

  return (
    <div className="mk-assuntos mk-assuntos-expandida">
      <div className="mk-assuntos-corpo">
        <div className="mk-assuntos-cabecalho">
          <span className="mk-serigrafia" style={{ opacity: 1 }}>
            ASSUNTOS
          </span>
          <button
            className="mk-chave mk-chave-fantasma flex items-center"
            style={{ padding: '4px' }}
            onClick={onAlternarRecolhida}
            title="recolher"
          >
            <IconeAssuntos width={14} height={14} />
          </button>
        </div>

        <div className="mk-assuntos-lista mikoshi-materializar">
          {categorias.length === 0 && (
            <p className="mk-pin mk-assuntos-vazio" style={{ fontSize: '13px' }}>
              os assuntos aparecem aqui conforme você conversa
            </p>
          )}

          {ordenadas.map((cat) => {
            const itens = porCategoria.get(cat.nome) ?? []
            const semRecentes = itens.length === 0
            const fechada = semRecentes || secoesFechadas.has(cat.nome)
            return (
              <div key={cat.nome} className="mb-1">
                <div
                  className={`mk-assuntos-cabecalho-categoria ${
                    alvoSobre === cat.nome ? 'mk-assuntos-cabecalho-categoria-alvo' : ''
                  }`}
                  onDragOver={(e) => aoPassarArrastoSobreCategoria(e, cat.nome)}
                  onDragLeave={() => aoSairDaCategoria(cat.nome)}
                  onDrop={(e) => aoSoltarNaCategoria(e, cat.nome)}
                >
                  <button
                    className="mk-assuntos-cabecalho-toggle"
                    onClick={() => alternarSecao(cat.nome)}
                    disabled={semRecentes}
                    title={cat.nome}
                  >
                    <IconeSeta
                      className={`mk-lista-grupo-seta ${fechada ? 'mk-lista-grupo-seta-fechada' : ''}`}
                    />
                    <span className="mk-serigrafia mk-assuntos-cabecalho-nome">
                      {cat.nome.toUpperCase()}
                    </span>
                  </button>
                  <span className="mk-pin mk-assuntos-cabecalho-pin">· {cat.total}</span>
                  <button
                    className="mk-chave mk-chave-fantasma flex items-center"
                    style={{ padding: '3px' }}
                    onClick={() => abrirCampoNovoAssunto(cat.nome)}
                    title={`novo assunto em ${cat.nome}`}
                  >
                    <IconeMais />
                  </button>
                </div>

                {criandoEm === cat.nome && (
                  <div className="mk-assuntos-campo-inline">
                    <input
                      autoFocus
                      className="mk-campo w-full"
                      style={{ padding: '4px 8px', fontSize: '13px' }}
                      placeholder="novo assunto…"
                      value={tituloNovoAssunto}
                      onChange={(e) => setTituloNovoAssunto(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') confirmarNovoAssunto(cat.nome)
                        if (e.key === 'Escape') setCriandoEm(null)
                      }}
                      onBlur={() => setCriandoEm(null)}
                    />
                  </div>
                )}

                {!fechada &&
                  itens.map((item) => (
                    <div
                      key={item.id}
                      draggable
                      className="mk-assuntos-item"
                      onClick={() => renomeando !== item.id && onAbrir(item.id)}
                      onDragStart={(e) => aoIniciarArrasto(e, item)}
                      onDragEnd={aoTerminarArrasto}
                    >
                      <span
                        className={
                          item.foco && item.aberto
                            ? 'mk-led mk-led-ciano'
                            : item.aberto
                              ? 'mk-assuntos-marcador mk-assuntos-marcador-vazado'
                              : 'mk-assuntos-marcador mk-assuntos-marcador-recente'
                        }
                        title={item.foco ? 'em foco agora' : item.aberto ? 'aberto' : 'recente'}
                      />

                      {renomeando === item.id ? (
                        <input
                          autoFocus
                          className="mk-campo flex-1"
                          style={{ padding: '4px 8px', fontSize: '13px' }}
                          value={tituloDraft}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setTituloDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') confirmarRenomear(item.id)
                            if (e.key === 'Escape') setRenomeando(null)
                          }}
                          onBlur={() => confirmarRenomear(item.id)}
                        />
                      ) : (
                        <span
                          className={`mk-assuntos-item-titulo ${
                            item.foco ? 'mk-assuntos-item-titulo-foco' : ''
                          }`}
                          title={item.titulo}
                        >
                          {item.titulo}
                        </span>
                      )}

                      {renomeando !== item.id && (
                        <span className="mk-pin mk-assuntos-item-pin">
                          {haQuanto(Date.parse(item.tocadoEm))}
                        </span>
                      )}

                      <button
                        className="mk-chave mk-chave-fantasma flex items-center"
                        style={{ padding: '3px' }}
                        onClick={(e) => {
                          e.stopPropagation()
                          setMovendoPara(null)
                          setMenuAberto((prev) => (prev === item.id ? null : item.id))
                        }}
                        title="opções"
                      >
                        <IconeMenu />
                      </button>

                      {menuAberto === item.id && (
                        <div
                          className="mk-cartao mk-assuntos-item-menu"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {movendoPara === item.id ? (
                            categorias
                              .filter((c) => c.nome !== item.categoria)
                              .map((c) => (
                                <button
                                  key={c.nome}
                                  className="mk-lista-item-menu-opcao"
                                  onClick={() => {
                                    onMover(item.id, c.nome)
                                    setMenuAberto(null)
                                    setMovendoPara(null)
                                  }}
                                >
                                  {c.nome}
                                </button>
                              ))
                          ) : (
                            <>
                              <button
                                className="mk-lista-item-menu-opcao"
                                onClick={() => iniciarRenomear(item)}
                              >
                                renomear
                              </button>
                              <button
                                className="mk-lista-item-menu-opcao"
                                title="alternativa por teclado ao arrastar o assunto até uma categoria"
                                onClick={() => setMovendoPara(item.id)}
                              >
                                mover para categoria…
                              </button>
                              {item.aberto && (
                                <button
                                  className="mk-lista-item-menu-opcao"
                                  onClick={() => {
                                    onFechar(item.id)
                                    setMenuAberto(null)
                                  }}
                                >
                                  fechar
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            )
          })}
        </div>

        <div className="mk-assuntos-rodape">
          {passoNovaCategoria === 0 && (
            <button
              className="mk-chave mk-chave-fantasma flex w-full items-center justify-center gap-1.5"
              onClick={() => {
                setPassoNovaCategoria(1)
                setNovaCategoriaNome('')
                setNovaCategoriaTitulo('')
              }}
            >
              <IconeMais /> categoria
            </button>
          )}
          {passoNovaCategoria === 1 && (
            <input
              autoFocus
              className="mk-campo w-full"
              style={{ padding: '4px 8px', fontSize: '13px' }}
              placeholder="nome da categoria…"
              value={novaCategoriaNome}
              onChange={(e) => setNovaCategoriaNome(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && novaCategoriaNome.trim()) setPassoNovaCategoria(2)
                if (e.key === 'Escape') setPassoNovaCategoria(0)
              }}
            />
          )}
          {passoNovaCategoria === 2 && (
            <input
              autoFocus
              className="mk-campo w-full"
              style={{ padding: '4px 8px', fontSize: '13px' }}
              placeholder="título do primeiro assunto…"
              value={novaCategoriaTitulo}
              onChange={(e) => setNovaCategoriaTitulo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && novaCategoriaTitulo.trim()) {
                  onCriarCategoria(novaCategoriaNome.trim(), novaCategoriaTitulo.trim())
                  setPassoNovaCategoria(0)
                }
                if (e.key === 'Escape') setPassoNovaCategoria(0)
              }}
            />
          )}
        </div>
      </div>
    </div>
  )
}

export default BarraAssuntos
