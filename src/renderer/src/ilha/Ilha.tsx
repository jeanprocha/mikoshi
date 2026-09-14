import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import App from '../App'
import Vitrine from './Vitrine'
import CardAtividades from './CardAtividades'
import Trilho from './Trilho'
import Configuracao from './Configuracao'
import PainelAvisos from './PainelAvisos'
import ExploradorVps from './vps/ExploradorVps'
import PainelTerminal from './terminal/PainelTerminal'
import { ContextoAbrirDocumento } from './documentos/contextoDocumentos'
import VisualizadorDocumento from './documentos/VisualizadorDocumento'
import { ContextoPlano } from './plano/contextoPlano'
import { useGatesDoPlano } from './plano/useGatesDoPlano'
import { useCabineMiniatura } from '../components/useCabineMiniatura'
import DockLateral from './dock/DockLateral'
import { useContextoDaDock } from './dock/useContextoDaDock'
import { useMikoshiRuntime } from './useMikoshiRuntime'
import { useStatusLinha } from './useStatusLinha'
import { useVitrine } from './useVitrine'
import { useTrabalho } from './useTrabalho'
import { useAtividades } from './useAtividades'
import { useAssumirPedido } from './terminal/useAssumirPedido'
import { useRelogioDeFase } from './useRelogioDeFase'
import { montarFaixaAoVivo } from './faixaAoVivo'
import { useZeladorMemoriaAlta } from '../observabilidade/zeladorUserTiming'
import { useTransporte } from '../transporte/useTransporte'
import { transporteIpc } from '../transporte/transporteIpc'
import { usePalcoRedimensionavel } from './palco/usePalcoRedimensionavel'
import AlcaRedimensionar from './palco/AlcaRedimensionar'
import './ilha.css'

type Modo = 'repouso' | 'vitrine' | 'palco'

/** G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.1): a largura do trilho recolhido da dock lateral de atividade — fixa, não arrastável (só a expandida tem alça). */
const LARGURA_ESQUERDA_RECOLHIDA = 44

/** G.24 §3.A6 (docs/G24-ANALISE-DE-USO-E-UX.md): o respiro antes de fechar a vitrine ao sair do hover — ver `aoSairDaZona`. */
const RESPIRO_HOVER_MS = 220

/**
 * G.13 §6 (docs/G13-PALCO-NO-USO-REAL.md §6): a grade do palco (380 /
 * centro / 416) tem uma coluna que pode sumir (o trilho, desde §5) —
 * remover uma coluna do MEIO da grade quebraria os índices fixos que
 * `.ilha-chat-palco`/`.ilha-trilho` usavam antes (`grid-column: 2`/`3`
 * deixariam de bater com a coluna certa assim que uma vizinha sumisse).
 * `grid-template-areas` não tem esse problema: cada item recebe um NOME
 * (`grid-area`, em ilha.css), não um índice, então qualquer combinação de
 * colunas presentes/ausentes continua colocando cada um no lugar certo. A
 * fileira do card de atividades usa o mesmo truque do G.11 (`fases fases
 * fases`, uma área repetida span-a a linha inteira, qualquer que seja o
 * número de colunas do corpo).
 *
 * G.14 onda 2, achado #51 (docs/G14-AUDITORIA.md): `larguraEsquerda`/
 * `larguraTrilho` eram 380/416 fixos — agora vêm de
 * `usePalcoRedimensionavel` (`ilha/palco/`), arrastáveis pelas alças que
 * `Ilha.tsx` desenha nas bordas das próprias colunas.
 *
 * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.1): a coluna esquerda
 * (a dock lateral de atividade) SEMPRE existe no palco agora — o parâmetro
 * `temEsquerda` sai; `larguraEsquerda` já chega calculada por quem chama
 * (44px recolhida, `palco.tamanhos.esquerda` expandida).
 */
function gradePalco(
  temFases: boolean,
  temTrilho: boolean,
  larguraEsquerda: number,
  larguraTrilho: number
): React.CSSProperties {
  const colunas: string[] = [`${larguraEsquerda}px`]
  const corpo: string[] = ['esquerda']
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
  const runtime = useMikoshiRuntime()
  const status = useStatusLinha(runtime)
  const vitrine = useVitrine()
  // G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7): limpa o User Timing na
  // hora quando o main avisa que a memória do renderer passou de 2,5 GB.
  useZeladorMemoriaAlta()
  // O card das atividades (G.13 §6, docs/G13-PALCO-NO-USO-REAL.md §6): a
  // lista inteira de quem está em andamento — a seleção (qual linha está
  // expandida) mora AQUI, na Ilha, porque governa duas coisas ao mesmo
  // tempo: o próprio card (`CardAtividades`) e a coluna esquerda inteira
  // (Espelho), que agora é dela.
  const { lista: atividades, mapeadas } = useAtividades()
  // G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12): qual "assumir" o
  // terminal embutido deve abrir — `PainelTerminal` consome, `App.tsx`
  // (assinatura própria do MESMO evento) decide abrir a dock.
  const assumirPedido = useAssumirPedido()
  // G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.2): o contexto da dock
  // lateral de atividade — nasce de uma linha selecionada aqui no card
  // FASES (fonte 1) ou do seletor de backlog dentro da própria dock (fonte
  // 2). `selecionada` (a linha ativa do card) passa a ser DERIVADA do
  // contexto — nenhum estado próprio de seleção sobra aqui.
  const contextoDock = useContextoDaDock(atividades)
  const selecionada =
    contextoDock.contexto?.origem === 'viva' ? contextoDock.contexto.apelido : null
  // G.24 §3.G (docs/G24-ANALISE-DE-USO-E-UX.md, "falar com a atividade que
  // está rodando"): a MESMA seleção vira o alvo do "recado" do chat — só
  // quando ela está EXECUTANDO de verdade (não em spec, aguardando-ok,
  // concluída...), lido de `atividades` (a mesma lista viva de sempre, sem
  // estado próprio). Passa para `<App>` abaixo — a mesa não tem card FASES
  // nem `contextoDock`, então nunca monta este prop.
  const atividadeExecutando =
    contextoDock.contexto?.origem === 'viva' &&
    atividades.find((a) => a.projeto === contextoDock.contexto?.apelido)?.estado === 'executando'
      ? { apelido: contextoDock.contexto.apelido }
      : null
  // O modo trabalho (docs/G7.8-PALCO.md §7.8.5): agora é a atividade
  // SELECIONADA quem manda (`apelidoForcado`, G.13 §6) — sem seleção
  // (`null`, contexto `backlog` ou "sem atividade"), fica sem descoberta
  // automática, como a mesa ainda faz; o Espelho (dentro de `DockLateral`,
  // G.18) monta sempre, mas só lê `trabalho` de verdade para a viva.
  const trabalho = useTrabalho(selecionada)
  // Um relógio só (docs/G11-LINHA-DE-PASSOS.md §3): chamado aqui, uma vez,
  // e descido por prop tanto para a LinhaDePassos (o mostrador) quanto para
  // o Trilho ("há mm:ss" de O AGORA) — duas leituras da MESMA contagem, não
  // dois `setInterval` em paralelo.
  const relogio = useRelogioDeFase()
  const transporte = useTransporte()
  const cabine = useCabineMiniatura()
  const zonaRef = useRef<HTMLDivElement>(null)
  // G.24 §3.A6 (docs/G24-ANALISE-DE-USO-E-UX.md, "respiro do hover"): o
  // timer do respiro de 220ms antes de fechar a vitrine — ver `aoSairDaZona`/
  // `aoEntrarNaZona`/`abrirVitrine` mais abaixo.
  const respiroHoverRef = useRef<ReturnType<typeof setTimeout> | null>(null)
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

  // G.24 §3.A6 — limpa o timer do respiro se a Ilha desmontar com um
  // fechamento agendado (nunca acontece na prática, `Ilha` é a raiz sempre
  // montada — defensivo, mesmo cuidado de `useVitrine.ts` com os próprios timers).
  useEffect(() => () => cancelarRespiroHover(), [])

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
      // G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7): pânico — pelo Ctrl+
      // Alt+P ou pelo main soltando a janela (`soltarJanela`, index.ts, um
      // renderer que travou e voltou a responder) — fecha o palco de
      // verdade. Sem isto, `modo` continuava 'palco' enquanto o main já
      // tinha devolvido a janela ao repouso (ignorando o mouse, sem foco):
      // o useEffect abaixo só reenvia 'janela:hover'/'janela:focar-chat'
      // quando `modo` MUDA, então a janela ficava visualmente aberta e
      // travada ao mesmo tempo — o mesmo tipo de trava que o incidente do
      // OOM causou, só que por um caminho diferente.
      else if (evt.kind === 'panico') setModo('repouso')
    })
  }, [])

  // Esc fecha o palco. G.13 §7 fase B: o ÚNICO listener global de teclado do
  // renderer inteiro (procurado em todo `src/renderer/src`, .ts e .tsx) —
  // por isso é o único que precisava da guarda abaixo. Esc dentro do
  // terminal embutido é tecla de verdade (sair do modo de inserção do vim,
  // por exemplo): um evento nascido dentro de `.xterm` nunca fecha o palco.
  // G.14 onda 3: o painel de ajustes que abria uma segunda camada de Esc
  // (fechar só ele, primeiro) saiu — CONFIGURAÇÃO é uma aba da dock, fecha
  // como qualquer outra (clicar no ícone de novo, ou o Esc daqui, que fecha
  // o palco inteiro).
  useEffect(() => {
    function aoTeclado(e: KeyboardEvent): void {
      if (e.key !== 'Escape' || modo !== 'palco') return
      if (e.target instanceof Element && e.target.closest('.xterm')) return
      setModo('repouso')
    }
    window.addEventListener('keydown', aoTeclado)
    return () => window.removeEventListener('keydown', aoTeclado)
  }, [modo])

  // G.24 §3.A6 — o respiro: cancela o fechamento agendado por `aoSairDaZona`.
  // Chamado no reentrar E ao abrir a vitrine pela primeira vez, para um
  // segundo hover rápido (o log mostrava o hover ligando/desligando quatro
  // vezes no mesmo segundo) nunca deixar dois timers correndo ao mesmo tempo.
  function cancelarRespiroHover(): void {
    if (respiroHoverRef.current) {
      clearTimeout(respiroHoverRef.current)
      respiroHoverRef.current = null
    }
  }

  function aoEntrarNaZona(): void {
    cancelarRespiroHover()
    if (modo !== 'palco') transporteIpc.definirHoverJanela(true)
  }

  function aoSairDaZona(): void {
    // Migalha para o log (G.13 §2 item 5): separa "o clique não chegou" de
    // "o mouse saiu da zona" na auditoria do bug "abrir a Mikoshi não
    // funciona a partir da segunda vez" (docs/G13-PALCO-NO-USO-REAL.md §1).
    console.info(`[obs] ilha:zona-saiu modo=${modo}`)
    // G.24 §3.A6 — 220ms de respiro antes de fechar: sem isto, um hover que
    // saiu e voltou rápido (a borda de 2px é fina, o mouse escorrega) fechava
    // e reabria a vitrine na hora, visível como um pisca. `cancelarRespiroHover`
    // (em `aoEntrarNaZona`/`abrirVitrine`) impede o fechamento de acontecer
    // quando o Jean só passou de raspão. `definirHoverJanela(false)` também
    // entra no timeout — chamá-lo agora deixaria a janela clique-através
    // ENQUANTO a vitrine ainda está de pé (os 220ms do respiro), e um botão
    // dela (responder, ouvir, abrir) não receberia o clique.
    if (modo === 'vitrine') {
      cancelarRespiroHover()
      respiroHoverRef.current = setTimeout(() => {
        respiroHoverRef.current = null
        setModo('repouso')
        transporteIpc.definirHoverJanela(false)
      }, RESPIRO_HOVER_MS)
      return
    }
    // Em 'palco', sair só volta o clique-através fora da ilha (o painel
    // continua aberto — só Esc/véu/botão fecha, decisão do Jean).
    if (modo !== 'palco') transporteIpc.definirHoverJanela(false)
  }

  function abrirVitrine(): void {
    cancelarRespiroHover()
    if (modo === 'repouso') setModo('vitrine')
  }

  function abrirPalco(): void {
    setModo('palco')
  }

  function fecharPalco(): void {
    setModo('repouso')
  }

  function selecionarAtividade(projeto: string): void {
    // Clicar de novo na já selecionada recolhe (G.13 §6) — limpa o
    // contexto da dock; qualquer outra linha vira contexto `viva` novo
    // (G.18 §1.2: "selecionar de novo no card troca para viva").
    if (contextoDock.contexto?.origem === 'viva' && contextoDock.contexto.apelido === projeto) {
      contextoDock.limpar()
      return
    }
    const resumo = atividades.find((a) => a.projeto === projeto)
    if (resumo) contextoDock.selecionarViva(resumo)
  }

  function assumirAtividade(projeto: string): void {
    // G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12): reescrito — antes
    // fechava o palco e abria o Windows Terminal (`wt.exe`) fora da
    // Mikoshi, retomando a sessão do EXECUTOR. Agora o terminal é o
    // EMBUTIDO da própria dock: fechar o palco aqui esconderia o painel
    // que acabou de abrir. A resposta (`assumir-pronto`) é quem decide se
    // dá para abrir — ver `useAssumirPedido.ts` e `App.tsx`
    // (`case 'assumir-pronto'`).
    transporte.assumirTrabalho(projeto)
  }

  function devolverAtividade(projeto: string): void {
    // G.13 §12 — o inverso: sai do terminal embutido e relança a
    // arquiteta. Sem efeito local nenhum aqui: o card reage sozinho ao
    // `atividades` que `trabalho.devolver` reemite sem `assumida`.
    transporte.devolverTrabalho(projeto)
  }

  // G.13 §6 (docs/G13-PALCO-NO-USO-REAL.md §6): o card das atividades só
  // existe com pelo menos uma em andamento. G.18 (docs/G18-DOCK-LATERAL-
  // DE-ATIVIDADE.md §1.1): a coluna esquerda (a dock lateral de atividade)
  // deixou de depender de seleção — ela SEMPRE existe no palco agora, só
  // troca de largura (recolhida 44px / expandida `palco.tamanhos.esquerda`).
  const temFases = atividades.length > 0
  const temTrilho = vitrine.pendencias.length > 0
  // G.17 §D (docs/G17-DECISOES-NA-CONVERSA.md §D): a atividade SELECIONADA
  // (`selecionada`, acima) é quem a faixa "ao vivo" do cabeçalho passa a
  // descrever — não mais `vitrine.atividade` (a última anunciada de
  // QUALQUER projeto, que nem bate com o que o Jean selecionou no card).
  // `atividades.find` devolve a MESMA referência do array já memorizado por
  // `useAtividades` (só troca quando a lista de verdade muda ou a seleção
  // muda) — por isso entra sozinho como dep do `useMemo` abaixo, no mesmo
  // espírito do antigo `vitrine.atividade`.
  const atividadeSelecionada = selecionada ? (atividades.find((a) => a.projeto === selecionada) ?? null) : null

  // G.14 onda 3 (docs/G14-REVISAO-DO-FRONTEND.md §2 item 1): a faixa "ao
  // vivo" do cabeçalho do chat — uma única fórmula (`faixaAoVivo.ts`), que a
  // mesa também chama com os próprios hooks (`Mesa.tsx`).
  //
  // G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7): `useMemo` — as deps são só
  // os campos que `montarFaixaAoVivo` de fato lê, nunca `vitrine`/`status`
  // inteiros (objetos novos a cada render dos próprios hooks). Sem isto,
  // `App` receberia um `agora` de identidade nova em TODO render da Ilha
  // (por qualquer motivo — um clique em outra aba, por exemplo), mesmo sem
  // nenhum dos valores ter mudado de verdade.
  const faixaAoVivo = useMemo(
    () => montarFaixaAoVivo(vitrine, status.rotulo, status.cor, relogio, atividadeSelecionada),
    [
      atividadeSelecionada,
      vitrine.ferramenta,
      vitrine.modelo,
      vitrine.esforco,
      status.rotulo,
      status.cor,
      relogio.inicio,
      relogio.correndo
    ]
  )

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
                    temTrilho,
                    palco.recolhida ? LARGURA_ESQUERDA_RECOLHIDA : palco.tamanhos.esquerda,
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
                // G.24 §3.B item 3 (docs/G24-ANALISE-DE-USO-E-UX.md): o MESMO
                // relógio que a faixa "ao vivo" do cabeçalho usa (`relogio`,
                // já calculado acima) — a vitrine mostra o tempo decorrido
                // da fase em curso sem abrir um segundo `setInterval`.
                relogio={relogio}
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
                mapeadas={mapeadas}
                selecionada={selecionada}
                onSelecionar={selecionarAtividade}
                onAssumir={assumirAtividade}
                onDevolver={devolverAtividade}
              />
            )}

            {/* Esquerda: a dock lateral de atividade (G.18,
            docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.1) — SEMPRE presente no
            palco agora, em dois estados (recolhida 44px / expandida). Mesmo
            canto dos ajustes; quando os dois disputam o lugar, ajustes
            pinta por cima (a ordem no DOM decide, sem precisar de z-index).
            A alça de arrasto da borda (i) só existe expandida — recolhida,
            44px é fixo, não arrastável. */}
            {modo === 'palco' && (
              <div
                className={['ilha-esquerda', palco.recolhida ? 'ilha-esquerda-recolhida' : '']
                  .filter(Boolean)
                  .join(' ')}
              >
                {!palco.recolhida && (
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
                )}
                <DockLateral
                  palco={palco}
                  contexto={contextoDock.contexto}
                  onLimparContexto={contextoDock.limpar}
                  onEscolherBacklog={contextoDock.selecionarDoBacklog}
                  trabalho={trabalho}
                  cabine={cabine}
                  cabineRef={cabineRef}
                  onAssumirCabine={() => transporte.assumirCabine()}
                />
              </div>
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
              {/* O botão flutuante saiu daqui desde o G.11 §3; G.14 onda 3: a
              chave "fechar" volta a ser passada por prop (`onFechar`, ícone
              fantasma no cabeçalho do próprio App) — o corpo da antiga
              PainelAgora virou a faixa `agora` (estado, sempre visível) mais
              a aba CONFIGURAÇÃO (`Configuracao`, o que se configura).
              PENDÊNCIAS também saiu do fluxo do chat — `pendenciasForaDoChat`
              avisa o App para só deixar o marcador de uma linha, o cartão de
              verdade mora no Trilho. `dock` dá ao App o conteúdo das abas
              avisos/configuração — ele mesmo não sabe montar
              PainelAvisos/Configuracao (a mesa não tem runtime nem esses
              hooks), só recebe prontos daqui. */}
              <App
                runtime={runtime}
                visivel={modo === 'palco'}
                pendenciasForaDoChat={true}
                agora={faixaAoVivo}
                onFechar={fecharPalco}
                atividadeExecutando={atividadeExecutando}
                dock={{
                  configuracao: <Configuracao runtime={runtime} />,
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
                  // G.13 §12: `assumirPedido` é quem faz a aba `vps` nascer já
                  // dentro da sessão da arquiteta.
                  terminal: <PainelTerminal assumirPedido={assumirPedido} />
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
