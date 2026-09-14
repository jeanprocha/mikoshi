import { useCallback, useEffect, useRef, useState } from 'react'
// [orb hiberna — 7.8.2] SinalAudio só era usado para alimentar o HUD
import type { VozEstado } from '../../../shared/types'
import { Gravador } from '../audio/gravador'
import { Reprodutor } from '../audio/reprodutor'
import { OuvinteDoPc } from '../audio/ouvinteDoPc'
// Microfone, escuta contínua e captura do PC são sentidos exclusivos do
// Electron (docs/G9-CABINE.md §4 9.5) — este hook nunca roda na mesa, então
// fala com o transporte IPC direto, sem passar pelo TransporteProvider.
import { transporteIpc } from '../transporte/transporteIpc'

const CHAVE_MIC = 'mikoshi.microfone'
const CHAVE_PROC = 'mikoshi.processamento'
const CHAVE_ESCUTA = 'mikoshi.escuta'

function base64ParaBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer
}

let ctxAudioChamado: AudioContext | null = null

/**
 * G.24 §3.H.1 (docs/G24-ANALISE-DE-USO-E-UX.md §3.H) — earcon de ~200ms
 * quando ela reconhece o nome: hoje o único sinal era o LED, que o Jean não
 * olha se está em outra tela. Duas notas ascendentes, sutil, volume baixo —
 * mesma técnica de `hud/Hud.tsx#tocarChime('acordou')` (osciladores
 * sintetizados na hora, sem arquivo de áudio), mas com `AudioContext`
 * próprio: o HUD está hibernado (7.8.2) e a ilha não monta aquele
 * componente. Mais discreto que o chime do HUD de propósito — lá o palco
 * inteiro estava por trás; aqui é só o fio de 2px.
 */
function tocarEarconChamado(): void {
  try {
    ctxAudioChamado ??= new AudioContext()
    const c = ctxAudioChamado
    const t0 = c.currentTime
    const nota = (freq: number, inicio: number, duracao: number, ganho: number): void => {
      const osc = c.createOscillator()
      const gan = c.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, t0 + inicio)
      gan.gain.setValueAtTime(0.0001, t0 + inicio)
      gan.gain.exponentialRampToValueAtTime(ganho, t0 + inicio + 0.012)
      gan.gain.exponentialRampToValueAtTime(0.0001, t0 + inicio + duracao)
      osc.connect(gan).connect(c.destination)
      osc.start(t0 + inicio)
      osc.stop(t0 + inicio + duracao + 0.05)
    }
    nota(740, 0, 0.1, 0.05)
    nota(988, 0.07, 0.14, 0.035)
  } catch {
    // sem earcon não é motivo para incomodar o Jean com um erro
  }
}

export type MikoshiRuntime = ReturnType<typeof useMikoshiRuntime>

/**
 * Tudo que precisa sobreviver independente do chat estar visível: microfone,
 * escuta contínua, fala. Extraído do App.tsx na conversão para a ilha
 * (docs/G7.7-OVERLAY.md) — antes o Gravador/Reprodutor/OuvinteDoPc só
 * existiam porque o App ficava sempre montado (a janela nunca escondia o
 * componente, só a si mesma). Agora a janela É a tela toda e o chat pode
 * ficar fechado a maior parte do tempo — mas o atalho Ctrl+Espaço, a escuta
 * contínua e o toggle "ouvindo" do dropdown têm que continuar funcionando
 * com o painel fechado. Uma instância só, usada pelo dropdown E pelo chat —
 * duas instâncias brigariam pelo mesmo microfone.
 */
export function useMikoshiRuntime(): {
  vozEstado: VozEstado
  vozDetalhe: string | undefined
  micErro: string | undefined
  micAtivo: string | null
  processamento: boolean
  escuta: boolean
  /**
   * G.14 §7 — escuta depois do reload (docs/G14-REVISAO-DO-FRONTEND.md §7):
   * `escuta` acima é a PREFERÊNCIA (o que o Jean pediu, salva em
   * localStorage) — `escutaAtiva` é o estado REAL do `Gravador`
   * (`gravador.escutando`). As duas podiam divergir sem a tela avisar: o
   * efeito abaixo (`vozEstado`/`escuta`) desliga a escuta de verdade sempre
   * que a voz não está pronta, mas `escuta` continuava `true` — depois de um
   * reload (regressão de hoje) a chave "ouvindo" ficava marcada com o
   * `Gravador` mudo. `Configuracao.tsx` usa as duas para nunca mentir.
   */
  escutaAtiva: boolean
  gravando: boolean
  falando: boolean
  nivel: number
  nivelPc: number
  mudo: boolean
  sentido: string | null
  /** Fase 8a (docs/G9-CABINE.md §4 9.8 item 2): prévia da fala em andamento, para a barra de voz mostrar em cinza. */
  transcritoParcial: string
  alternarGravacao: () => Promise<void>
  alternarProcessamento: (ligado: boolean) => Promise<void>
  alternarEscuta: () => Promise<void>
  escolherMicrofone: (deviceId: string) => Promise<void>
  alternarMudo: () => void
  prepararSeletor: () => Promise<void>
} {
  const [vozEstado, setVozEstado] = useState<VozEstado>('parado')
  const [vozDetalhe, setVozDetalhe] = useState<string>()
  const [micErro, setMicErro] = useState<string>()
  const [micAtivo, setMicAtivo] = useState<string | null>(null)
  const [processamento, setProcessamento] = useState(
    () => localStorage.getItem(CHAVE_PROC) === 'true'
  )
  const [escuta, setEscuta] = useState(() => localStorage.getItem(CHAVE_ESCUTA) === 'true')
  // G.14 §7 — escuta depois do reload: começa falso e só sobe a `true`
  // depois de `gravador.ligarEscuta()` resolver de verdade (ver o efeito
  // `[vozEstado, escuta]` e `alternarEscuta` abaixo) — nunca otimista.
  const [escutaAtiva, setEscutaAtiva] = useState(false)
  const [gravando, setGravando] = useState(false)
  const [falando, setFalando] = useState(false)
  const [nivel, setNivel] = useState(0)
  const [nivelPc, setNivelPc] = useState(0)
  const [mudo, setMudo] = useState(false)
  const [sentido, setSentido] = useState<string | null>(null)
  const [transcritoParcial, setTranscritoParcial] = useState('')

  const gravadorRef = useRef<Gravador | null>(null)
  const reprodutorRef = useRef<Reprodutor | null>(null)
  const ouvinteRef = useRef<OuvinteDoPc | null>(null)
  // G.24 §3.H.1: o efeito de eventos abaixo assina `transporteIpc.onEvent`
  // uma vez só (dependência `[alternarGravacao]`, estável) — um `useState`
  // lido DENTRO daquele closure ficaria congelado no valor de quando o
  // efeito montou. `mudo`/`discreto` precisam estar ao vivo na hora de
  // `case 'acordou'` decidir se toca o earcon, então vivem em ref também
  // (mesmo padrão de `reprodutorRef.current`, sempre lido na hora).
  const mudoRef = useRef(false)
  const discretoRef = useRef(false)
  // [orb hiberna — 7.8.2] const nivelHudRef = useRef({ nivel: 0, grave: 0, agudo: 0 })

  if (!gravadorRef.current) {
    // Fase 8a (docs/G9-CABINE.md §4 9.8 item 2): o protocolo de pedaços é só
    // do transporte IPC (a mesa não tem microfone, nunca chama isto) — mas
    // ainda assim feature-detectamos o método em vez de assumir, porque é
    // exatamente essa checagem que decide o fallback quando o transporte não
    // reconhece `enviarAudioParcial` (ver comentário do tipo em types.ts).
    const suportaParcial = typeof transporteIpc.enviarAudioParcial === 'function'
    // G.10.7 (docs/G10-CONVERSA.md §10.7): idem — só a Ilha (IPC) implementa
    // `perguntarFimDeTurno` (ver o comentário do tipo em types.ts); a mesa
    // (WS) não tem sidecar por perto para perguntar.
    const suportaFimDeTurno = typeof transporteIpc.perguntarFimDeTurno === 'function'
    // G.10.10 (docs/G10-CONVERSA.md §10.10): idem — só a Ilha (IPC) tem o
    // sidecar/persona por perto para decidir e falar um backchannel (ver o
    // comentário do tipo em types.ts).
    const suportaBackchannel = typeof transporteIpc.pedirBackchannel === 'function'
    const g = new Gravador(
      // [orb hiberna — 7.8.2] o 2º parâmetro (bandas) alimentava só o orb.
      (rms) => {
        setNivel(rms)
      },
      (pcm, info) => {
        setGravando(false)
        setNivel(0)
        setTranscritoParcial('')
        if (!pcm) return
        // O bloco final já é o áudio INTEIRO (o gravador acumula do jeito de
        // sempre) — por isso funciona mesmo que nenhum pedaço parcial tenha
        // saído antes (fala curta) ou que o sidecar não suporte o comando
        // novo (voice.ts cai sozinho para a passada única, ver voice.ts).
        if (suportaParcial) transporteIpc.enviarAudioParcial(info.id, pcm, true, info.guardaMs)
        else transporteIpc.enviarAudio(pcm) // caminho antigo: transporte sem o método novo
      },
      // G.10.11: `info.id`/`info.guardaMs` espelham o bloco final explícito
      // (ver o comentário de `onFala` em gravador.ts) — o main usa o `id`
      // para casar com pedaço parcial já mandado (fecha a sessão incremental
      // do sidecar e resolve qualquer especulação em voo) e `guardaMs` para
      // o MESMO log de latência que já existia só no explícito.
      (pcm, info) => transporteIpc.enviarAmbiente(pcm, reprodutorRef.current?.falando ?? false, info.id, info.guardaMs),
      // G.10.11: `ambiente` (3º argumento, sempre presente agora — ver o
      // comentário de `onParcial` em gravador.ts) diz ao main de qual modo
      // este pedaço veio; ele decide se/como especular a partir disso.
      suportaParcial
        ? (id, pcmParcial, ambiente) => transporteIpc.enviarAudioParcial(id, pcmParcial, false, undefined, ambiente)
        : undefined,
      suportaFimDeTurno ? (pcm) => transporteIpc.perguntarFimDeTurno!(pcm) : undefined,
      // G.10.10: o único estado que só o RENDERER sabe (ela já estar
      // falando agora, `Reprodutor.falando`) é checado AQUI, antes de pedir
      // ao main — que não tem esse estado (ver o comentário de
      // `falarBackchannel` em index.ts). mudo/discreto são checados lá,
      // fonte de verdade: NÃO checados aqui via `useState` (`mudo`, mais
      // abaixo) de propósito — este `Gravador` é criado uma vez só (o `if
      // (!gravadorRef.current)` acima), e um valor de estado capturado nesse
      // instante ficaria congelado no que era quando a ilha abriu, nunca
      // acompanhando um toggle depois. `reprodutorRef.current` não tem esse
      // problema: é uma ref, sempre lida ao vivo na hora da chamada.
      suportaBackchannel
        ? () => {
            if (reprodutorRef.current?.falando) return
            transporteIpc.pedirBackchannel!()
          }
        : undefined
    )
    const salvo = localStorage.getItem(CHAVE_MIC)
    if (salvo) void g.definirDispositivo(salvo).catch(() => {})
    gravadorRef.current = g
  }
  if (!reprodutorRef.current) {
    // G.10.3 (docs/G10-CONVERSA.md §10.3): o segundo callback avisa o main
    // qual sentença tocou até o fim — o transporte (IPC ou WS) é quem sabe
    // levar isso até `src/main/index.ts`, este hook só encaminha.
    reprodutorRef.current = new Reprodutor(
      setFalando,
      (turnoId, sentenca) => transporteIpc.sentencaTocada(turnoId, sentenca),
      // 2026-09-10 ("ela continua me cortando"): não começa uma resposta com
      // o Jean no meio de uma frase. Só vale para captura que COMEÇOU depois
      // de ela se calar — a que começou durante a fala dela é o eco da própria
      // voz (sem cancelador de eco, ver escuta.ts), e esperar por ela a
      // travaria entre uma resposta e a próxima.
      (parouDeFalarEm) => {
        const g = gravadorRef.current
        return !!g && g.falaDoJeanEmCurso && g.capturaIniciadaEm > parouDeFalarEm + 300
      }
    )
  }
  if (!ouvinteRef.current) {
    ouvinteRef.current = new OuvinteDoPc(setNivelPc)
  }

  const alternarGravacao = useCallback(async () => {
    const gravador = gravadorRef.current!
    if (gravador.ativo) {
      gravador.parar()
      return
    }
    reprodutorRef.current?.silenciar()
    try {
      await gravador.iniciar()
      setMicErro(undefined)
      setMicAtivo(gravador.dispositivoAtivo())
      setGravando(true)
    } catch (err) {
      setGravando(false)
      setMicErro(String(err))
    }
  }, [])

  const alternarProcessamento = useCallback(async (ligado: boolean) => {
    const gravador = gravadorRef.current!
    try {
      localStorage.setItem(CHAVE_PROC, String(ligado))
      setProcessamento(ligado)
      await gravador.definirProcessamento(ligado)
      setMicAtivo(gravador.dispositivoAtivo())
    } catch (err) {
      setMicErro(String(err))
    }
  }, [])

  const alternarEscuta = useCallback(async () => {
    const gravador = gravadorRef.current!
    const ligar = !gravador.escutando
    try {
      if (ligar) await gravador.ligarEscuta()
      else gravador.desligarEscuta()
      setEscuta(ligar)
      // G.14 §7: lida do `Gravador` DEPOIS da chamada acima — nunca otimista
      // (`ligarEscuta` pode ter resolvido sem o microfone pegar, e aí
      // `escutando` já reflete isso, não o `ligar` que pedimos).
      setEscutaAtiva(gravador.escutando)
      localStorage.setItem(CHAVE_ESCUTA, String(ligar))
      setMicErro(undefined)
      setMicAtivo(gravador.dispositivoAtivo())
    } catch (err) {
      setMicErro(String(err))
      setEscutaAtiva(gravador.escutando)
    }
  }, [])

  const escolherMicrofone = useCallback(async (deviceId: string) => {
    const gravador = gravadorRef.current!
    try {
      localStorage.setItem(CHAVE_MIC, deviceId)
      await gravador.definirDispositivo(deviceId)
      setMicErro(undefined)
      setMicAtivo(gravador.dispositivoAtivo())
      setGravando(false)
    } catch (err) {
      setMicErro(String(err))
    }
  }, [])

  function alternarMudo(): void {
    setMudo((antes) => {
      const novo = !antes
      mudoRef.current = novo
      reprodutorRef.current?.definirMudo(novo)
      transporteIpc.definirMudo(novo)
      return novo
    })
  }

  /** Chamado ao abrir o seletor de microfone — liga o medidor para conferência. */
  const prepararSeletor = useCallback(async () => {
    const gravador = gravadorRef.current!
    const salvo = localStorage.getItem(CHAVE_MIC)
    try {
      if (salvo) await gravador.definirDispositivo(salvo)
      else await gravador.preparar()
      setMicAtivo(gravador.dispositivoAtivo())
    } catch (err) {
      setMicErro(String(err))
    }
  }, [])

  // Retoma a escuta contínua quando a voz fica pronta (preferência salva) e a
  // suspende se o sidecar cair — sem ele, ouvir não leva a nada.
  useEffect(() => {
    const gravador = gravadorRef.current!
    if (vozEstado === 'pronto' && escuta) {
      gravador
        .ligarEscuta()
        // G.14 §7: `escutaAtiva` segue o `Gravador` de verdade, não a
        // preferência — é o que faz a chave "ouvindo" (Configuracao.tsx)
        // parar de mentir quando a voz ainda não respondeu (ou nunca vai:
        // sidecar caído) depois de um reload.
        .then(() => setEscutaAtiva(gravador.escutando))
        .catch((err) => setMicErro(String(err)))
    } else if (vozEstado !== 'pronto') {
      gravador.desligarEscuta()
      setEscutaAtiva(gravador.escutando)
    }
  }, [vozEstado, escuta])

  // [orb hiberna — 7.8.2] Espelhava para o HUD: ele não tinha acesso direto
  // ao microfone/reprodutor, só sabia o que era contado a ele (era
  // docs/G1-HUD.md §3.2). Sem consumidor com o orb hibernado.
  // useEffect(() => {
  //   window.mikoshi.avisarOuvindo(gravando)
  // }, [gravando])
  //
  // useEffect(() => {
  //   window.mikoshi.avisarFalando(falando)
  // }, [falando])
  //
  // useEffect(() => {
  //   window.mikoshi.avisarEscutaContinua(escuta)
  // }, [escuta])
  //
  // Sinal de áudio ao vivo para o orb reagir — 30x/s.
  // useEffect(() => {
  //   const id = setInterval(() => {
  //     let sinal: SinalAudio
  //     if (gravando) sinal = nivelHudRef.current
  //     else if (falando)
  //       sinal = reprodutorRef.current?.amostrar() ?? { nivel: 0, grave: 0, agudo: 0 }
  //     else sinal = { nivel: 0, grave: 0, agudo: 0 }
  //     window.mikoshi.enviarSinalHud(sinal)
  //   }, 1000 / 30)
  //   return () => clearInterval(id)
  // }, [gravando, falando])

  // Eventos que dizem respeito só ao áudio — o resto (chat/sessão/atividade)
  // fica com o App, que assina o mesmo onEvent separadamente.
  useEffect(() => {
    const unsubscribe = transporteIpc.onEvent((evt) => {
      switch (evt.kind) {
        case 'voz-status':
          setVozEstado(evt.estado)
          setVozDetalhe(evt.detalhe)
          break
        case 'voz-mudo':
          // G.14 §7: a mesma fonte de verdade explícita tanto para o toggle
          // da própria UI (eco do main, idempotente) quanto para a bandeja
          // ou um reload (`did-finish-load`, index.ts) — sem isto o `mudo`
          // deste hook só mudava quando a PRÓPRIA aba chamava `alternarMudo`.
          setMudo(evt.mudo)
          mudoRef.current = evt.mudo
          break
        case 'contexto':
          // G.24 §3.H.1: só para o earcon de `case 'acordou'` saber se está
          // discreta (reunião/tela cheia) sem duplicar o resto do que
          // `useVitrine.ts` já faz com este mesmo evento.
          discretoRef.current = evt.resumo.discreto
          break
        case 'acordou':
          // G.24 §3.H.1: o sinal que já existia (o pulso "oi?" do HUD
          // hibernado, ver index.ts em torno de `decisao.urgente`) — o
          // earcon respeita mudo/discreto do MESMO jeito que `falar()`
          // respeita no main.
          if (!mudoRef.current && !discretoRef.current) tocarEarconChamado()
          break
        case 'voz-alternar-gravacao':
          void alternarGravacao()
          break
        case 'voz-audio':
          reprodutorRef.current?.enfileirar(base64ParaBuffer(evt.audioBase64), evt.turnoId, evt.sentenca)
          break
        case 'voz-silenciar':
          reprodutorRef.current?.silenciar(evt.turnoCortado)
          break
        case 'voz-transcrito-parcial':
          setTranscritoParcial(evt.texto)
          break
        case 'voz-transcrito':
          // Chegou a definitiva (ou "não entendi"): a prévia em cinza não
          // tem mais o que mostrar — quem trata a mensagem em si é o App.
          setTranscritoParcial('')
          break
        case 'voz-capturar-pc': {
          const { id, segundos } = evt
          void ouvinteRef.current
            ?.capturar(segundos)
            .then((pcm) => transporteIpc.responderCapturaPc(id, pcm))
            .catch(() => transporteIpc.responderCapturaPc(id, null))
          break
        }
        case 'percepcao':
          setSentido(evt.ativo ? evt.sentido : null)
          break
        case 'panico':
          gravadorRef.current?.cancelar()
          break
      }
    })
    // G.14 §7 — escuta depois do reload: cinto e suspensório — o
    // `did-finish-load` do main (index.ts) já reemite 'voz-status' sozinho
    // depois de um reload, mas este pedido cobre qualquer montagem tardia
    // deste hook que o reload não explique. `?.`: só a Ilha (IPC) implementa
    // (ver o comentário do tipo em shared/types.ts).
    transporteIpc.pedirVozStatus?.()
    return unsubscribe
  }, [alternarGravacao])

  return {
    vozEstado,
    vozDetalhe,
    micErro,
    micAtivo,
    processamento,
    escuta,
    escutaAtiva,
    gravando,
    falando,
    nivel,
    nivelPc,
    mudo,
    sentido,
    transcritoParcial,
    alternarGravacao,
    alternarProcessamento,
    alternarEscuta,
    escolherMicrofone,
    alternarMudo,
    prepararSeletor
  }
}
