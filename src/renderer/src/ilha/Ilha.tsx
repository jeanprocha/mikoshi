import { useCallback, useEffect, useRef, useState } from 'react'
import App from '../App'
import Vitrine from './Vitrine'
import Ajustes from './Ajustes'
import Espelho from './Espelho'
import CardAtividades from './CardAtividades'
import Trilho from './Trilho'
import PainelAgora from './PainelAgora'
import PainelAvisos from './PainelAvisos'
import ExploradorVps from './vps/ExploradorVps'
import PainelTerminal from './terminal/PainelTerminal'
import { ContextoAbrirDocumento } from './documentos/contextoDocumentos'
import VisualizadorDocumento from './documentos/VisualizadorDocumento'
import { ContextoPlano } from './plano/contextoPlano'
import { useGatesDoPlano } from './plano/useGatesDoPlano'
import MiniaturaCabine from '../components/MiniaturaCabine'
import { useCabineMiniatura } from '../components/useCabineMiniatura'
import { useMikoshiRuntime } from './useMikoshiRuntime'
import { useStatusLinha } from './useStatusLinha'
import { useVitrine } from './useVitrine'
import { useTrabalho } from './useTrabalho'
import { useAtividades } from './useAtividades'
import { useRelogioDeFase } from './useRelogioDeFase'
import { useTransporte } from '../transporte/useTransporte'
import { transporteIpc } from '../transporte/transporteIpc'
import { usePalcoRedimensionavel } from './palco/usePalcoRedimensionavel'
import AlcaRedimensionar from './palco/AlcaRedimensionar'
import './ilha.css'

type Modo = 'repouso' | 'vitrine' | 'palco'

/**
 * G.13 §6 (docs/G13-PALCO-NO-USO-REAL.md §6): a grade do palco (380 /
 * centro / 416) ganhou uma segunda coluna que pode sumir (a esquerda, além
 * do trilho que já sumia desde §5) — remover uma coluna do MEIO da grade
 * quebraria os índices fixos que `.ilha-chat-palco`/`.ilha-trilho` usavam
 * antes (`grid-column: 2`/`3` deixariam de bater com a coluna certa assim
 * que a esquerda sumisse). `grid-template-areas` não tem esse problema: cada
 * item recebe um NOME (`grid-area`, em ilha.css), não um índice, então
 * qualquer combinação de colunas presentes/ausentes continua colocando cada
 * um no lugar certo. A fileira do card de atividades usa o mesmo truque do
 * G.11 (`fases fases fases`, uma área repetida span-a a linha inteira,
 * qualquer que seja o número de colunas do corpo).
 *
 * G.14 onda 2, achado #51 (docs/G14-AUDITORIA.md): `larguraEsquerda`/
 * `larguraTrilho` eram 380/416 fixos — agora vêm de
 * `usePalcoRedimensionavel` (`ilha/palco/`), arrastáveis pelas alças que
 * `Ilha.tsx` desenha nas bordas das próprias colunas.
 */
function gradePalco(
  temFases: boolean,
  temEsquerda: boolean,
  temTrilho: boolean,
  larguraEsquerda: number,
  larguraTrilho: number
): React.CSSProperties {
  const colunas: string[] = []
  const corpo: string[] = []
  if (temEsquerda) {
    colunas.push(`${larguraEsquerda}px`)
    corpo.push('esquerda')
  }
  colunas.push('minmax(0, 1fr)')
  corpo.push('chat')
  if (temTrilho) {
    colunas.push(`${larguraTrilho}px`)
    corpo.push('trilho')
  }
  const linhaCorpo = corpo.join(' ')
  const linhaFases = corpo.map(() => 'fases').join(' ')
  return {
    gridTemplateColumns: colunas.join(' '),
    gridTemplateRows: temFases ? 'auto 1fr' : '1fr',
    gridTemplateAreas: temFases ? `"${linhaFases}" "${linhaCorpo}"` : `"${linhaCorpo}"`
  }
}

/**
 * A ilha (docs/G7.7-OVERLAY.md): a janela principal agora cobre a tela
 * inteira e fica clique-através por padrão — isto é o que decide, a cada
 * instante, se ela está fingindo não existir, mostrando a vitrine (status,
 * pendências, atividade — docs/G7.8-PALCO.md §6), ou com o palco aberto
 * (o véu + a coluna de chat, §7.8.3).
 *
 * `App` fica sempre montado (só o `visivel` muda) — é ele quem segura o
 * histórico da conversa; desmontar ao fechar o palco o perderia. O áudio
 * (microfone, escuta contínua) mora num hook à parte (`useMikoshiRuntime`)
 * justamente para funcionar com o palco fechado — Ctrl+Espaço e "Mikoshi"
 * não podem depender do painel estar aberto.
 */
export default function Ilha(): React.JSX.Element {
  const [modo, setModo] = useState<Modo>('repouso')
  const [ajustesAberto, setAjustesAberto] = useState(false)
  const runtime = useMikoshiRuntime()
  const status = useStatusLinha(runtime)
  const vitrine = useVitrine()
  // O card das atividades (G.13 §6, docs/G13-PALCO-NO-USO-REAL.md §6): a
  // lista inteira de quem está em andamento — a seleção (qual linha está
  // expandida) mora AQUI, na Ilha, porque governa duas coisas ao mesmo
  // tempo: o próprio card (`CardAtividades`) e a coluna esquerda inteira
  // (Espelho), que agora é dela.
  const atividades = useAtividades()
  const [selecaoBruta, setSelecaoBruta] = useState<string | null>(null)
  // Se a selecionada sumir da lista (concluiu, cancelou, ela mesma decidiu
  // parar de acompanhar), desseleciona — derivado no próprio render, não
  // num efeito com `setState` (cascata evitável: o valor já pode ser
  // calculado a partir do que chegou neste render, sem esperar o próximo).
  const selecionada =
    selecaoBruta != null && atividades.some((a) => a.projeto === selecaoBruta) ? selecaoBruta : null
  // O modo trabalho (docs/G7.8-PALCO.md §7.8.5): agora é a atividade
  // SELECIONADA quem manda (`apelidoForcado`, G.13 §6) — sem seleção, o
  // Espelho nem monta (ver `.ilha-esquerda` abaixo), então não há
  // descoberta automática para fazer aqui como a mesa ainda faz.
  const trabalho = useTrabalho(selecionada)
  // Um relógio só (docs/G11-LINHA-DE-PASSOS.md §3): chamado aqui, uma vez,
  // e descido por prop tanto para a LinhaDePassos (o mostrador) quanto para
  // o Trilho ("há mm:ss" de O AGORA) — duas leituras da MESMA contagem, não
  // dois `setInterval` em paralelo.
  const relogio = useRelogioDeFase()
  const transporte = useTransporte()
  const cabine = useCabineMiniatura()
  const zonaRef = useRef<HTMLDivElement>(null)
  // G.14 onda 2, achados #51-53 (docs/G14-AUDITORIA.md): os três tamanhos
  // que esta coluna do palco arrasta (esquerda, trilho, altura da cabine) —
  // a dock do chat tem o quarto, numa instância PRÓPRIA do mesmo hook
  // dentro de `App.tsx` (ver o comentário de `salvarCampo` em
  // `usePalcoRedimensionavel.ts` sobre por que duas instâncias não brigam
  // pelo mesmo `localStorage`). `cabineRef` mede a altura ATUAL da cabine no
  // instante em que a alça (iii) é pressionada — é como a alça sabe de onde
  // partir mesmo quando `palco.tamanhos.cabine` ainda é `null` (proporção
  // da imagem, sem número nenhum salvo).
  const palco = usePalcoRedimensionavel()
  const cabineRef = useRef<HTMLDivElement>(null)

  // G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9): os gates do plano abertos —
  // chamado uma vez aqui, descido por Context (`ContextoPlano`) para as três
  // portas que precisam da MESMA lista (a tecla PLANO em `LinhaDePassos`, a
  // chave "ver o plano" em `PainelAvisos`, a barra de decisão do
  // visualizador de documento) — nenhuma delas é descendente direta da
  // outra, mesmo raciocínio de `ContextoAbrirDocumento` abaixo.
  const plano = useGatesDoPlano()

  // --- Abas de documento (G.13 §8, docs/G13-PALCO-NO-USO-REAL.md §8) ---
  // O estado mora aqui (não em App.tsx, que também serve a mesa) porque só
  // a Ilha tem os canais da VPS para montar o visualizador. `abrirDocumento`
  // desce por Context (`ContextoAbrirDocumento`) para a lista DOCUMENTO
  // (`Espelho.tsx`) e o explorador da dock (`vps/ExploradorVps.tsx`) — os
  // dois são IRMÃOS de `App.tsx` aqui embaixo, não descendentes dele; o
  // resto (lista de abas, qual está ativa, o visualizador já montado) desce
  // para `App.tsx` como prop `documentos`, no mesmo molde de `dock`.
  const [documentosAbertos, setDocumentosAbertos] = useState<
    Array<{ caminho: string; nome: string }>
  >([])
  const [documentoAtivo, setDocumentoAtivo] = useState<string | null>(null)

  const abrirDocumento = useCallback((caminho: string, nome: string) => {
    // Abrir um já aberto só foca (§8) — nunca duplica a aba.
    setDocumentosAbertos((prev) =>
      prev.some((d) => d.caminho === caminho) ? prev : [...prev, { caminho, nome }]
    )
    setDocumentoAtivo(caminho)
  }, [])

  function focarDocumento(caminho: string): void {
    setDocumentoAtivo(caminho)
  }

  function fecharDocumento(caminho: string): void {
    setDocumentosAbertos((prev) => prev.filter((d) => d.caminho !== caminho))
    // Fechar a ATIVA volta para a conversa (§8); fechar outra aba não mexe
    // em qual está em foco.
    setDocumentoAtivo((atual) => (atual === caminho ? null : atual))
  }

  function voltarParaConversa(): void {
    setDocumentoAtivo(null)
  }

  // A miniatura da cabine no palco (docs/G9-CABINE.md §4 9.3): a vitrine
  // já cuida do próprio ciclo (monta/desmonta com o hover); o palco precisa
  // do seu — sem isto, a cabine ficaria muda assim que o Jean abrisse o
  // painel de chat (a Vitrine desmonta ao trocar de modo).
  useEffect(() => {
    if (modo !== 'palco') return
    transporte.observarCabine(true)
    return () => transporte.observarCabine(false)
  }, [modo, transporte])

  // Sem isto, reabrir o app com uma atividade em andamento deixava a
  // vitrine/dock cegas até a próxima transição de fase (evento 'atividade'
  // só é emitido em mudança, nunca no boot).
  useEffect(() => {
    transporteIpc.pedirAtividadeAtiva()
  }, [])

  // Migalha para o log (docs/G7.8-PALCO.md §7.8.5): o Jean tem content
  // protection ligado, nunca consegue tirar print da ilha — isto é como eu
  // confirmo pelo log (auditoria 'ui-observado') o que a UI realmente
  // mostrou, sem depender de screenshot.
  useEffect(() => {
    console.info(`[obs] ilha:modo=${modo}`)
  }, [modo])

  // Palco aberto: janela interativa e focável o tempo todo (não só sobre o
  // hover) — precisa funcionar mesmo quando o pedido vem de fora (bandeja,
  // clique no orb, lembrete). Fechado: volta a ser clique-através.
  useEffect(() => {
    if (modo === 'palco') {
      transporteIpc.definirHoverJanela(true)
      transporteIpc.focarChat()
    } else if (modo === 'repouso') {
      transporteIpc.definirHoverJanela(false)
      transporteIpc.desfocarChat()
    }
    // 'vitrine' é controlada pelo hover do próprio gatilho, não por aqui.
  }, [modo])

  // Pedido de fora (bandeja, orb, lembrete) para abrir o palco.
  useEffect(() => {
    return transporteIpc.onEvent((evt) => {
      if (evt.kind === 'abrir-chat') setModo('palco')
    })
  }, [])

  // Esc em camadas: com os ajustes abertos, o primeiro Esc fecha só eles —
  // o palco (e o chat por trás) continuam. Só o Esc seguinte fecha o palco.
  // G.13 §7 fase B: o ÚNICO listener global de teclado do renderer inteiro
  // (procurado em todo `src/renderer/src`, .ts e .tsx) — por isso é o único
  // que precisava da guarda abaixo. Esc dentro do terminal embutido é tecla
  // de verdade (sair do modo de inserção do vim, por exemplo): um evento
  // nascido dentro de `.xterm` nunca fecha o palco/ajustes.
  useEffect(() => {
    function aoTeclado(e: KeyboardEvent): void {
      if (e.key !== 'Escape' || modo !== 'palco') return
      if (e.target instanceof Element && e.target.closest('.xterm')) return
      if (ajustesAberto) setAjustesAberto(false)
      else setModo('repouso')
    }
    window.addEventListener('keydown', aoTeclado)
    return () => window.removeEventListener('keydown', aoTeclado)
  }, [modo, ajustesAberto])

  function aoEntrarNaZona(): void {
    if (modo !== 'palco') transporteIpc.definirHoverJanela(true)
  }

  function aoSairDaZona(): void {
    // Migalha para o log (G.13 §2 item 5): separa "o clique não chegou" de
    // "o mouse saiu da zona" na auditoria do bug "abrir a Mikoshi não
    // funciona a partir da segunda vez" (docs/G13-PALCO-NO-USO-REAL.md §1).
    console.info(`[obs] ilha:zona-saiu modo=${modo}`)
    if (modo === 'vitrine') setModo('repouso')
    // Em 'palco', sair só volta o clique-através fora da ilha (o painel
    // continua aberto — só Esc/véu/botão fecha, decisão do Jean).
    if (modo !== 'palco') transporteIpc.definirHoverJanela(false)
  }

  function abrirVitrine(): void {
    if (modo === 'repouso') setModo('vitrine')
  }

  function abrirPalco(): void {
    setModo('palco')
  }

  function fecharPalco(): void {
    setModo('repouso')
    setAjustesAberto(false)
  }

  function selecionarAtividade(projeto: string): void {
    // Clicar de novo na já selecionada recolhe (G.13 §6).
    setSelecaoBruta((atual) => (atual === projeto ? null : projeto))
  }

  function assumirAtividade(projeto: string): void {
    // "assumir" (docs/G7.8-PALCO.md §7.8.6): fecha o palco e abre o
    // terminal retomando a mesma sessão — antes era um botão do Espelho,
    // agora mora no card de atividades (G.13 §6).
    transporte.assumirTrabalho(projeto)
    fecharPalco()
  }

  // G.13 §6 (docs/G13-PALCO-NO-USO-REAL.md §6): o card das atividades só
  // existe com pelo menos uma em andamento; a coluna esquerda (cabine +
  // Espelho) só existe com uma SELECIONADA — dois eixos independentes da
  // grade do palco, calculados aqui e traduzidos em `gridTemplateAreas` por
  // `gradePalco` (abaixo). O painel de ajustes reusa a mesma coluna da
  // esquerda (`grid-area: esquerda` em ilha.css) mesmo sem seleção — por
  // isso ele também conta para `temEsquerda`, senão abrir ajustes sem
  // atividade selecionada abriria um painel de largura zero.
  const temFases = atividades.length > 0
  const temEsquerda = selecionada != null || ajustesAberto
  const temTrilho = vitrine.pendencias.length > 0

  return (
    <ContextoPlano.Provider value={plano}>
      <ContextoAbrirDocumento.Provider value={abrirDocumento}>
        <div className="ilha-raiz">
          <div
            ref={zonaRef}
            className={['ilha-zona', `ilha-zona-${modo}`].join(' ')}
            // G.13 §6: `gridTemplateAreas`/`gridTemplateColumns`/`gridTemplateRows`
            // calculados por `gradePalco` (acima) — três colunas possíveis
            // (esquerda/chat/trilho), cada uma presente ou não, e a fileira de
            // atividades por cima span-ando o que existir. Só faz sentido com o
            // palco aberto; nos outros modos a zona é a régua de 320×2 de sempre.
            style={
              modo === 'palco'
                ? gradePalco(
                    temFases,
                    temEsquerda,
                    temTrilho,
                    palco.tamanhos.esquerda,
                    palco.tamanhos.trilho
                  )
                : undefined
            }
            onMouseEnter={aoEntrarNaZona}
            onMouseLeave={aoSairDaZona}
          >
            {modo !== 'palco' && (
              <div className="ilha-gatilho" onMouseEnter={abrirVitrine} title={status.rotulo}>
                <span
                  className={[
                    'ilha-gatilho-barra',
                    `ilha-cor-${status.cor}`,
                    modo === 'vitrine' ? 'ilha-gatilho-barra-ativa' : '',
                    status.pulsante ? 'ilha-linha-pulsante' : '',
                    status.intenso ? 'ilha-linha-intensa' : ''
                  ]
                    .filter(Boolean)
                    .join(' ')}
                />
              </div>
            )}

            {modo === 'vitrine' && (
              <Vitrine
                vitrine={vitrine}
                rotuloStatus={status.rotulo}
                corStatus={status.cor}
                onAbrir={abrirPalco}
              />
            )}

            {/* O véu (docs/G7.8-PALCO.md §7.8.3): escurece o desktop sem tocá-lo
            (só opacity — não usa mikoshi-materializar, que borra e escala).
            Irmão da coluna de chat (abaixo), não ancestral: clicar na coluna
            nunca borbulha até aqui, então fechar só acontece fora dela. */}
            {modo === 'palco' && <div className="ilha-veu" onClick={fecharPalco} />}

            {/* A grade do palco (docs/G11-LINHA-DE-PASSOS.md §3; G.13 §6): o
            card de atividades, a coluna esquerda, o chat (abaixo) e o
            trilho são todos filhos diretos de `ilha-zona-palco`, cada um
            dizendo em que ÁREA entra pela própria classe (`grid-area`, ver
            `gradePalco` acima e ilha.css). G.13 §6: o card só monta com
            PELO MENOS UMA atividade em andamento — sem isso a fileira de 16
            teclas apagadas ocupava o topo o dia inteiro (queixa #6 do
            Jean); virou também a lista recolhida com a contagem e uma linha
            por atividade, expandindo na selecionada. */}
            {modo === 'palco' && temFases && (
              <CardAtividades
                atividades={atividades}
                selecionada={selecionada}
                onSelecionar={selecionarAtividade}
                onAssumir={assumirAtividade}
              />
            )}

            {/* Esquerda: a cabine (só com quadro) e o espelho — G.13 §6: a
            coluna inteira só existe com uma atividade SELECIONADA no card
            acima (antes bastava o palco estar aberto). Mesmo canto dos
            ajustes; quando os dois disputam o lugar, ajustes pinta por cima
            (a ordem no DOM decide, sem precisar de z-index). */}
            {modo === 'palco' && selecionada != null && (
              <div className="ilha-esquerda">
                {/* (i) achado #52: a borda direita da coluna — arrastar alarga
                a esquerda e encolhe o chat. `obterBase` lê o tamanho ATUAL
                (já clampado), não precisa medir o DOM: ao contrário da
                cabine, esta coluna sempre tem um número (nunca "auto"). */}
                <AlcaRedimensionar
                  eixo="x"
                  rotulo="a coluna esquerda"
                  campo="esquerda"
                  sinal={1}
                  obterBase={() => palco.tamanhos.esquerda}
                  aoArrastar={palco.aoArrastar}
                  aoSoltar={palco.aoSoltar}
                  aoRedefinir={palco.aoRedefinir}
                  arrastando={palco.arrastando === 'esquerda'}
                  className="ilha-alca-esquerda"
                />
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
                    style={
                      palco.tamanhos.cabine != null ? { height: palco.tamanhos.cabine } : undefined
                    }
                  >
                    <div className="ilha-cabine-cabecalho">
                      <span className="mk-serigrafia">cabine</span>
                      <span className="ilha-cabine-selo">
                        <span className="mk-led mk-led-ciano" />
                        <span className="mk-pin">ao vivo</span>
                      </span>
                    </div>
                    <MiniaturaCabine quadro={cabine} aoAssumir={() => transporte.assumirCabine()} />
                  </div>
                )}
                {/* (iii) achado #52/#53: entre a cabine e o espelho — só existe
                junto com a cabine (sem cabine não há o que dividir).
                `obterBase` mede a altura RENDERIZADA no instante do
                `pointerdown`: é o único jeito de saber de onde partir
                quando `palco.tamanhos.cabine` ainda é `null` (a cabine no
                tamanho "proporção da imagem", sem número nenhum salvo). */}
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
                {/* G.13 §6: apelido vem da SELEÇÃO, não mais do próprio Espelho
                  descobrindo sozinho; a aba VPS e o "assumir" saíram daqui —
                  VPS virou aba da dock do chat, assumir foi para o card de
                  atividades. */}
                <Espelho
                  apelido={selecionada}
                  trabalho={trabalho}
                  mostrarVps={false}
                  mostrarAssumir={false}
                  mostrarListaDocumentos
                />
              </div>
            )}

            {modo === 'palco' && ajustesAberto && (
              <Ajustes runtime={runtime} onFechar={() => setAjustesAberto(false)} />
            )}

            {/* Direita: o trilho — só PENDÊNCIAS agora. O AGORA e AVISOS
            viraram abas da dock lateral do próprio card do chat (mais perto
            de onde o Jean já está olhando); por isso o trilho só monta com
            pendência de verdade — sem ela a coluna inteira some (a área
            "trilho" nem entra em `gradePalco`, acima). */}
            {modo === 'palco' && temTrilho && (
              <Trilho
                vitrine={vitrine}
                // (ii) achado #52: a borda ESQUERDA do trilho — arrastar para a
                // esquerda alarga o trilho (`sinal={-1}`: mesmo eixo x da
                // esquerda, sentido oposto).
                alca={
                  <AlcaRedimensionar
                    eixo="x"
                    rotulo="o trilho"
                    campo="trilho"
                    sinal={-1}
                    obterBase={() => palco.tamanhos.trilho}
                    aoArrastar={palco.aoArrastar}
                    aoSoltar={palco.aoSoltar}
                    aoRedefinir={palco.aoRedefinir}
                    arrastando={palco.arrastando === 'trilho'}
                    className="ilha-alca-trilho"
                  />
                }
              />
            )}

            {/* `key` fixo: sem ele, o div do gatilho/dropdown/véu aparecendo e
            sumindo antes deste na árvore desloca o índice dele a cada troca
            de modo, e o React (sem key) reconcilia por posição — remontaria
            o <App> e apagaria o histórico da conversa toda vez que o palco
            fechasse. Com a key, o React sabe que é sempre o MESMO nó. */}
            <div key="chat" className={`ilha-chat ${modo === 'palco' ? 'ilha-chat-palco' : ''}`}>
              {/* O botão flutuante saiu daqui (docs/G11 §3): a chave "fechar"
              agora mora no cabeçalho do próprio App, ao lado de MIKOSHI
              (App.tsx, Agente B). PENDÊNCIAS também saiu do fluxo do chat —
              `pendenciasForaDoChat` avisa o App para só deixar o marcador de
              uma linha, o cartão de verdade mora no Trilho. `dock` dá ao App
              o conteúdo das abas avisos/o agora — ele mesmo não sabe montar
              PainelAvisos/PainelAgora (a mesa não tem runtime nem esses
              hooks), só recebe prontos daqui. */}
              <App
                runtime={runtime}
                visivel={modo === 'palco'}
                pendenciasForaDoChat={true}
                dock={{
                  agora: (
                    <PainelAgora
                      vitrine={vitrine}
                      rotuloStatus={status.rotulo}
                      corStatus={status.cor}
                      tempo={relogio.tempo}
                      rodando={trabalho.rodando}
                      onInterromper={trabalho.interromper}
                      runtime={runtime}
                      onAbrirAjustes={() => setAjustesAberto((v) => !v)}
                      onFechar={fecharPalco}
                    />
                  ),
                  avisos: {
                    conteudo: <PainelAvisos avisos={vitrine.avisos} />,
                    ems: vitrine.avisos.map((a) => a.em)
                  },
                  // G.13 item 3 (docs/G13-PALCO-NO-USO-REAL.md §7): quarta aba —
                  // os arquivos da VPS, à mão com ou sem atividade selecionada
                  // (canal só-local, a mesa não recebe esta prop).
                  vps: <ExploradorVps />,
                  // G.13 §7 fase B: quinta aba — o terminal embutido (local +
                  // VPS, cada um um pseudo-terminal de verdade). Canal só-local,
                  // mesmo motivo de `vps` acima — a mesa não recebe esta prop.
                  terminal: <PainelTerminal />
                }}
                // G.13 §8: as abas de documento do card MIKOSHI — a lista e a
                // ativa vêm do estado desta função; o visualizador em si
                // (`VisualizadorDocumento`) só é montado com uma aba ativa, e só
                // ele fala com o canal `vps:ler-documento`. A mesa não recebe
                // esta prop: sem os canais da VPS, não tem como abrir nada.
                documentos={{
                  abertos: documentosAbertos,
                  ativo: documentoAtivo,
                  onFocar: focarDocumento,
                  onFechar: fecharDocumento,
                  onVoltarConversa: voltarParaConversa,
                  conteudo: documentoAtivo && (
                    <VisualizadorDocumento
                      caminho={documentoAtivo}
                      nome={
                        documentosAbertos.find((d) => d.caminho === documentoAtivo)?.nome ??
                        documentoAtivo
                      }
                    />
                  )
                }}
              />
            </div>
          </div>
        </div>
      </ContextoAbrirDocumento.Provider>
    </ContextoPlano.Provider>
  )
}
