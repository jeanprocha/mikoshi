import { useEffect, useRef, useState } from 'react'
import type { ItemTrabalho } from '../../../shared/types'
import Markdown from '../components/Markdown'
import { IconeAssumir } from '../components/Icones'

type Props = {
  apelido: string
  trabalho: {
    itens: ItemTrabalho[]
    doc: string | null
    overview: string | null
    pedirOverview: () => void
    rodando: boolean
  }
  /** Fecha o palco inteiro e abre o terminal — decisão de fora (Ilha.tsx), o espelho só avisa que foi clicado. */
  onAssumir: () => void
}

type Aba = 'execucao' | 'documento' | 'discovery'

/** 'mcp__mikoshi__executar_fase' → 'executar_fase' — o prefixo é encanamento. */
function nomeCurto(ferramenta: string): string {
  return ferramenta.replace(/^mcp__.*?__/, '')
}

function hora(em: number): string {
  const d = new Date(em)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function Item({ item }: { item: ItemTrabalho }): React.JSX.Element | null {
  switch (item.tipo) {
    case 'inicio':
      return <p className="ilha-espelho-nota">{item.texto}</p>
    case 'texto':
      return (
        <div className="ilha-espelho-texto">
          <Markdown text={item.texto} />
        </div>
      )
    case 'ferramenta':
      return (
        <p className="mikoshi-mono ilha-espelho-comando">
          <span className="ilha-espelho-hora">{hora(item.em)}</span> $ {nomeCurto(item.nome)}
        </p>
      )
    case 'saida':
      return (
        <pre className={`ilha-espelho-saida ${item.erro ? 'ilha-espelho-saida-erro' : ''}`}>
          {item.texto}
        </pre>
      )
    case 'fim':
      return (
        <p className="ilha-espelho-nota ilha-espelho-fim">
          <span className="ilha-espelho-hora">{hora(item.em)}</span> ✓ terminou · US${' '}
          {item.custoUsd.toFixed(4)}
        </p>
      )
    case 'estacionado':
      // Empresta o vocabulário do "negado" do cartão de confirmação (DESIGN.md
      // › Tool Card): selo ✗ em mono CAIXA ALTA sobre Cinza Ocioso. O mesmo
      // significado já tinha dono e cor — reusar é o que faz o Jean ler isto
      // como decisão tomada, e não como algo que quebrou.
      return (
        <p className="ilha-espelho-nota ilha-espelho-estacionado">
          <span className="ilha-espelho-hora">{hora(item.em)}</span>{' '}
          <span className="mikoshi-mono ilha-espelho-selo">
            ✗ NEGADO {nomeCurto(item.ferramenta).toUpperCase()}
          </span>{' '}
          <span className="ilha-espelho-motivo">{item.motivo}</span>
        </p>
      )
    case 'erro':
      return (
        <p className="ilha-espelho-nota ilha-espelho-erro">
          <span className="ilha-espelho-hora">{hora(item.em)}</span> ⚠ {item.mensagem}
        </p>
      )
  }
}

/**
 * O espelho de trabalho (docs/G7.8-PALCO.md §7.8.5): só leitura, por
 * construção — nenhum input, nenhum cursor. É vidro, não terminal: acompanha
 * o que a Mikoshi está fazendo com as ferramentas reais, sem oferecer edição
 * direta (princípio 1 do produto — ela media, ele não opera).
 */
function Espelho({ apelido, trabalho, onAssumir }: Props): React.JSX.Element {
  const [aba, setAba] = useState<Aba>('execucao')
  const fimRef = useRef<HTMLDivElement>(null)

  // Migalha para o log — ver Ilha.tsx.
  useEffect(() => {
    console.info(
      `[obs] espelho:apelido=${apelido} itens=${trabalho.itens.length} rodando=${trabalho.rodando}`
    )
  }, [apelido, trabalho.itens.length, trabalho.rodando])

  useEffect(() => {
    if (aba === 'execucao') fimRef.current?.scrollIntoView()
  }, [trabalho.itens, aba])

  function abrirDiscovery(): void {
    setAba('discovery')
    if (trabalho.overview == null) trabalho.pedirOverview()
  }

  return (
    <div className="mikoshi-materializar ilha-espelho">
      <div className="ilha-espelho-abas">
        <button
          className={`ilha-espelho-aba ${aba === 'execucao' ? 'ilha-espelho-aba-ativa' : ''}`}
          onClick={() => setAba('execucao')}
        >
          EXECUÇÃO
        </button>
        <button
          className={`ilha-espelho-aba ${aba === 'documento' ? 'ilha-espelho-aba-ativa' : ''}`}
          onClick={() => setAba('documento')}
        >
          DOCUMENTO
        </button>
        <button
          className={`ilha-espelho-aba ${aba === 'discovery' ? 'ilha-espelho-aba-ativa' : ''}`}
          onClick={abrirDiscovery}
        >
          DISCOVERY
        </button>
        <button
          className="ilha-espelho-assumir"
          onClick={onAssumir}
          title="Fecha os painéis e abre o terminal retomando a mesma sessão — a partir daqui, você opera."
        >
          <IconeAssumir /> assumir
        </button>
      </div>

      <div className="ilha-espelho-corpo">
        {aba === 'execucao' &&
          (trabalho.itens.length === 0 ? (
            <p className="ilha-espelho-vazio">nada rodou ainda em [{apelido}]</p>
          ) : (
            <>
              {trabalho.itens.map((item, i) => (
                <Item key={i} item={item} />
              ))}
              <div ref={fimRef} />
            </>
          ))}

        {aba === 'documento' &&
          (trabalho.doc ? (
            <Markdown text={trabalho.doc} />
          ) : (
            <p className="ilha-espelho-vazio">sem documento de atividade ainda</p>
          ))}

        {aba === 'discovery' &&
          (trabalho.overview ? (
            <Markdown text={trabalho.overview} />
          ) : (
            <p className="ilha-espelho-vazio">sem discovery rodado neste projeto</p>
          ))}
      </div>
    </div>
  )
}

export default Espelho
