import { useState } from 'react'
import type { RefObject } from 'react'
import type { ItemDoBacklog } from '../../../../shared/types'
import {
  IconeDocumentosAba,
  IconeExpandirDock,
  IconeFechar,
  IconeLinhaDoTempoAba,
  IconeRecolherDock
} from '../../components/Icones'
import MiniaturaCabine from '../../components/MiniaturaCabine'
import type { QuadroCabine } from '../../components/useCabineMiniatura'
import { dataCurta } from '../vps/formato'
import type { usePalcoRedimensionavel } from '../palco/usePalcoRedimensionavel'
import AlcaRedimensionar from '../palco/AlcaRedimensionar'
import Espelho, { type Aba } from '../Espelho'
import type { EstadoTrabalho } from '../useTrabalho'
import type { ContextoDaDock } from './useContextoDaDock'
import { useBacklog } from './useBacklog'
import SeletorBacklog from './SeletorBacklog'

/** Só estas duas — o trilho recolhido só tem ícone para LINHA DO TEMPO e DOCUMENTOS (§1.1); VPS/DISCOVERY não existem na ilha (`mostrarVps={false}`, `MOSTRAR_DISCOVERY` desligado). */
type AbaDaDock = Extract<Aba, 'execucao' | 'documento'>

type Props = {
  palco: ReturnType<typeof usePalcoRedimensionavel>
  contexto: ContextoDaDock
  onLimparContexto: () => void
  onEscolherBacklog: (item: ItemDoBacklog) => void
  trabalho: EstadoTrabalho
  cabine: QuadroCabine | null
  cabineRef: RefObject<HTMLDivElement | null>
  onAssumirCabine: () => void
}

/** `contexto.origem === 'backlog'`: "concluida 12/09 03:08", ou só "concluida" sem o carimbo (o caso derivado do §1.2 último parágrafo, antes do backlog de verdade responder). */
function rotuloEncerrada(estado: string, concluidaEm: string | null): string {
  return concluidaEm ? `${estado} ${dataCurta(concluidaEm)}` : estado
}

/**
 * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md) — a dock lateral de
 * atividade: a coluna esquerda do palco, agora SEMPRE presente (§1.1), em
 * dois estados. Recolhida: um trilho de 44px com um ícone por aba e o
 * ícone de expandir no rodapé — clicar num ícone expande JÁ naquela aba.
 * Expandida: cabeçalho com o contexto (§1.2), a miniatura da cabine (só com
 * quadro), e o Espelho — ou o seletor de backlog no lugar dele, quando
 * aberto.
 */
function DockLateral({
  palco,
  contexto,
  onLimparContexto,
  onEscolherBacklog,
  trabalho,
  cabine,
  cabineRef,
  onAssumirCabine
}: Props): React.JSX.Element {
  const [aba, setAba] = useState<AbaDaDock>('execucao')
  const [seletorAberto, setSeletorAberto] = useState(false)
  const backlog = useBacklog()

  function abrirAba(nova: AbaDaDock): void {
    setAba(nova)
    setSeletorAberto(false)
    if (palco.recolhida) palco.alternarRecolhida()
  }

  // O Espelho, aqui, nunca chama com 'vps'/'discovery' (`mostrarVps={false}`,
  // MOSTRAR_DISCOVERY desligado em Espelho.tsx) — o cast é seguro; sem ele o
  // tipo de `setAba` (só as duas abas da dock) não bateria com o `Aba`
  // inteiro que `onAbaControlada` aceita.
  function aoEspelhoMudarAba(nova: Aba): void {
    setAba(nova as AbaDaDock)
  }

  function abrirSeletor(): void {
    setSeletorAberto(true)
    backlog.pedir()
  }

  function escolherDoBacklog(item: ItemDoBacklog): void {
    onEscolherBacklog(item)
    setSeletorAberto(false)
  }

  if (palco.recolhida) {
    return (
      <div className="ilha-dock-trilho">
        <button
          className={`ilha-dock-trilho-icone ${aba === 'execucao' ? 'ilha-dock-trilho-icone-ativo' : ''}`}
          title="linha do tempo"
          onClick={() => abrirAba('execucao')}
        >
          <IconeLinhaDoTempoAba />
        </button>
        <button
          className={`ilha-dock-trilho-icone ${aba === 'documento' ? 'ilha-dock-trilho-icone-ativo' : ''}`}
          title="documentos"
          onClick={() => abrirAba('documento')}
        >
          <IconeDocumentosAba />
        </button>
        <button
          className="ilha-dock-trilho-icone ilha-dock-trilho-expandir"
          title="expandir"
          onClick={palco.alternarRecolhida}
        >
          <IconeExpandirDock />
        </button>
      </div>
    )
  }

  return (
    <div className="ilha-dock-expandida">
      <div className="ilha-dock-cabecalho">
        <div className="ilha-dock-cabecalho-contexto">
          {contexto ? (
            <>
              <p className="ilha-dock-titulo" title={contexto.slug}>
                {contexto.titulo}
              </p>
              {contexto.origem === 'viva' ? (
                <span className="ilha-dock-selo">
                  <span className="mk-led mk-led-ciano" />
                  <span className="mk-pin">{contexto.apelido} · viva</span>
                </span>
              ) : (
                <span className="ilha-dock-selo">
                  <span className="mk-pin">
                    {contexto.apelido} · {rotuloEncerrada(contexto.estado, contexto.concluidaEm)}
                  </span>
                </span>
              )}
            </>
          ) : (
            <>
              <p className="ilha-dock-titulo">sem atividade</p>
              <p className="ilha-dock-dica">
                selecione uma no card FASES, ou escolha uma do backlog
              </p>
            </>
          )}
        </div>
        <div className="ilha-dock-cabecalho-chaves">
          <button className="mk-chave" onClick={abrirSeletor}>
            backlog
          </button>
          {contexto && (
            <button
              className="mk-chave mk-chave-fantasma"
              title="limpar a atividade selecionada"
              onClick={() => {
                onLimparContexto()
                setSeletorAberto(false)
              }}
            >
              <IconeFechar />
            </button>
          )}
          <button
            className="mk-chave mk-chave-fantasma"
            title="recolher"
            onClick={palco.alternarRecolhida}
          >
            <IconeRecolherDock />
          </button>
        </div>
      </div>

      {cabine && (
        <div
          ref={cabineRef}
          className={[
            'mk-painel',
            'ilha-cabine',
            palco.tamanhos.cabine != null ? 'ilha-cabine-redimensionada' : ''
          ]
            .filter(Boolean)
            .join(' ')}
          style={palco.tamanhos.cabine != null ? { height: palco.tamanhos.cabine } : undefined}
        >
          <div className="ilha-cabine-cabecalho">
            <span className="mk-serigrafia">cabine</span>
            <span className="ilha-cabine-selo">
              <span className="mk-led mk-led-ciano" />
              <span className="mk-pin">ao vivo</span>
            </span>
          </div>
          <MiniaturaCabine quadro={cabine} aoAssumir={onAssumirCabine} />
        </div>
      )}
      {cabine && (
        <AlcaRedimensionar
          eixo="y"
          rotulo="a altura da cabine"
          campo="cabine"
          sinal={1}
          obterBase={() => cabineRef.current?.getBoundingClientRect().height ?? 240}
          aoArrastar={palco.aoArrastar}
          aoSoltar={palco.aoSoltar}
          aoRedefinir={palco.aoRedefinir}
          arrastando={palco.arrastando === 'cabine'}
          className="ilha-alca-cabine"
        />
      )}

      {seletorAberto ? (
        <SeletorBacklog
          backlog={backlog}
          onEscolher={escolherDoBacklog}
          onFechar={() => setSeletorAberto(false)}
        />
      ) : (
        <Espelho
          apelido={contexto?.apelido ?? null}
          trabalho={trabalho}
          mostrarVps={false}
          mostrarAssumir={false}
          mostrarListaDocumentos
          contexto={contexto}
          onAbrirBacklog={abrirSeletor}
          abaControlada={aba}
          onAbaControlada={aoEspelhoMudarAba}
        />
      )}
    </div>
  )
}

export default DockLateral
