import { useEffect, useRef, useState } from 'react'
import Aneis from './Aneis'
import { ALVOS, MaquinaDeEstados, type Estado, type MicroTexto } from './estados'
import Microtexto from './Microtexto'
import Orb, { type OrbHandle } from './Orb'
import { atualInicial, avancar } from './sinais'
import './hud.css'

/** Abaixo disso a rotação fica visualmente parada — evita dividir por ~0. */
const FLUXO_MINIMO = 0.05
/** Depois de 30s sem nenhuma atividade, cai para o fps mais baixo. */
const OCIOSO_MS = 30_000
const LIMIAR_ARRASTO_PX = 4

let ctxAudio: AudioContext | null = null

/**
 * Chime de ~200ms, sintetizado na hora — sem asset de áudio (decisão do Jean:
 * sim, só nesses dois casos). Um soluço do dispositivo de áudio (observado
 * uma vez, não reproduzido de novo) não pode virar erro visível por algo tão
 * cosmético — mesmo espírito de `reprodutor.ts`: silêncio é melhor que travar.
 */
function tocarChime(tipo: 'acordou' | 'esperando'): void {
  try {
    ctxAudio ??= new AudioContext()
    const c = ctxAudio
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
    if (tipo === 'acordou') {
      nota(880, 0, 0.22, 0.1)
      nota(1320, 0.04, 0.26, 0.05)
    } else {
      nota(660, 0, 0.18, 0.1)
      nota(990, 0.16, 0.26, 0.08)
    }
  } catch {
    // sem chime não é motivo para incomodar o Jean com um erro
  }
}

/**
 * A janela de presença inteira. Orb desenha via WebGL a cada quadro
 * (imperativo — ver Orb.tsx); anéis e micro-texto são React normal, só
 * atualizados ~10x/s (dado discreto, não precisa de 60fps).
 */
export default function Hud(): React.JSX.Element {
  const maquinaRef = useRef(new MaquinaDeEstados())
  const atualRef = useRef(atualInicial())
  const audioRef = useRef({ nivel: 0, grave: 0, agudo: 0 })
  const orbRef = useRef<OrbHandle>(null)
  const cenaRef = useRef<HTMLDivElement>(null)
  const raizRef = useRef<HTMLDivElement>(null)

  const [estado, setEstado] = useState<Estado>('repouso')
  const [microTexto, setMicroTexto] = useState<MicroTexto | null>(null)
  // Literal, não `maquinaRef.current.snapshot()`: ler um ref durante o render
  // é o que o eslint-plugin-react-hooks recusa, mesmo quando é seguro (o ref
  // é sempre a mesma instância) — e o valor de uma máquina recém-criada é
  // sempre este mesmo, sem observar nenhum evento ainda.
  const [snapshot, setSnapshot] = useState<ReturnType<MaquinaDeEstados['snapshot']>>({
    fracaoOrcamento: 0,
    vendo: false,
    ouvindo: false,
    pensando: false,
    modelo: '?',
    motivoModelo: '',
    escutaContinua: false,
    economico: false
  })

  // Eventos da Mikoshi (os mesmos que o console recebe) — vira estado.
  useEffect(() => {
    return window.hud.onEvent((evt) => {
      const agora = performance.now()
      const maquina = maquinaRef.current
      const antes = maquina.estadoBase(agora)
      maquina.observar(evt, agora)
      if (evt.kind === 'acordou') tocarChime('acordou')
      if (evt.kind === 'tool-request') tocarChime('esperando')
      const depois = maquina.estadoBase(agora)
      if (depois !== antes) setEstado(depois)
    })
  }, [])

  // Sinal de áudio ao vivo (mic ou fala dela) — só modula o shader, não muda estado.
  useEffect(() => {
    return window.hud.onSinal((sinal) => {
      audioRef.current = sinal
    })
  }, [])

  // O laço de desenho: fps regulado pela atividade (docs/G1-HUD.md §3.2).
  useEffect(() => {
    const t0 = performance.now()
    let ultimoQuadro = t0
    let ultimaAtividadeEm = t0
    let ultimaAtualizacaoDiscreta = t0
    let vivo = true
    let raf = 0

    function laco(agora: number): void {
      if (!vivo) return
      const maquina = maquinaRef.current
      const estadoAgora = maquina.estadoBase(agora)
      const audioAtivo = audioRef.current.nivel > 0.02
      if (estadoAgora !== 'repouso' || audioAtivo) ultimaAtividadeEm = agora

      const ocioso = agora - ultimaAtividadeEm > OCIOSO_MS
      const intervaloAlvo = ocioso ? 1000 / 10 : estadoAgora === 'repouso' ? 1000 / 30 : 1000 / 60
      if (agora - ultimoQuadro < intervaloAlvo - 1) {
        raf = requestAnimationFrame(laco)
        return
      }
      const dt = Math.min(0.05, (agora - ultimoQuadro) / 1000)
      ultimoQuadro = agora

      const alvo = maquina.alvoAtual(agora)
      atualRef.current = avancar(atualRef.current, alvo, audioRef.current, dt, (agora - t0) / 1000)
      orbRef.current?.desenhar(atualRef.current, (agora - t0) / 1000)

      if (agora - ultimaAtualizacaoDiscreta > 90) {
        ultimaAtualizacaoDiscreta = agora
        // Devolver o valor ANTERIOR quando nada mudou faz o React desistir do
        // re-render. Sem isto, `snapshot()` retorna um objeto novo a cada tick
        // e o overlay re-renderizava 11x/s parado, recriando os ~60 elementos
        // SVG dos anéis à toa — o consumo de memória subia ~1,5 MB/min.
        const mt = maquina.microTexto(agora)
        setMicroTexto((antes) =>
          antes?.rotulo === mt?.rotulo && antes?.texto === mt?.texto ? antes : mt
        )
        const snap = maquina.snapshot()
        setSnapshot((antes) =>
          antes.fracaoOrcamento === snap.fracaoOrcamento &&
          antes.vendo === snap.vendo &&
          antes.ouvindo === snap.ouvindo &&
          antes.pensando === snap.pensando &&
          antes.modelo === snap.modelo &&
          antes.escutaContinua === snap.escutaContinua &&
          antes.economico === snap.economico
            ? antes
            : snap
        )
      }

      raf = requestAnimationFrame(laco)
    }
    raf = requestAnimationFrame(laco)
    return () => {
      vivo = false
      cancelAnimationFrame(raf)
    }
  }, [])

  // Velocidade de rotação dos anéis reflete o fluxo do estado — não é à toa.
  useEffect(() => {
    const fluxo = Math.max(ALVOS[estado].fluxo, FLUXO_MINIMO)
    const raiz = raizRef.current
    if (!raiz) return
    raiz.style.setProperty('--hud-vel-ext', `${(18 / fluxo).toFixed(2)}s`)
    raiz.style.setProperty('--hud-vel-med', `${(6 / fluxo).toFixed(2)}s`)
  }, [estado])

  const arrastandoRef = useRef(false)
  const inicioRef = useRef<{ x: number; y: number } | null>(null)
  const ultimoRef = useRef<{ x: number; y: number } | null>(null)

  function aoPressionar(e: React.PointerEvent<HTMLDivElement>): void {
    e.currentTarget.setPointerCapture(e.pointerId)
    arrastandoRef.current = false
    inicioRef.current = { x: e.screenX, y: e.screenY }
    ultimoRef.current = { x: e.screenX, y: e.screenY }
  }

  function aoMover(e: React.PointerEvent<HTMLDivElement>): void {
    // Paralaxe: inclina ~6° na direção do mouse, mesmo sem arrastar.
    if (raizRef.current && cenaRef.current && !arrastandoRef.current) {
      const rect = raizRef.current.getBoundingClientRect()
      const x = (e.clientX - rect.left) / rect.width - 0.5
      const y = (e.clientY - rect.top) / rect.height - 0.5
      cenaRef.current.style.transform = `rotateY(${x * 6}deg) rotateX(${-y * 6}deg)`
    }

    if (!ultimoRef.current || !inicioRef.current) return
    if (!arrastandoRef.current) {
      const total = Math.hypot(e.screenX - inicioRef.current.x, e.screenY - inicioRef.current.y)
      if (total > LIMIAR_ARRASTO_PX) arrastandoRef.current = true
    }
    if (arrastandoRef.current) {
      const dx = e.screenX - ultimoRef.current.x
      const dy = e.screenY - ultimoRef.current.y
      if (dx !== 0 || dy !== 0) {
        window.hud.arrastar(dx, dy)
        ultimoRef.current = { x: e.screenX, y: e.screenY }
      }
    }
  }

  function aoSoltar(): void {
    if (arrastandoRef.current) window.hud.soltarArraste()
    else window.hud.abrirConsole()
    arrastandoRef.current = false
    inicioRef.current = null
    ultimoRef.current = null
  }

  function aoEntrar(): void {
    window.hud.definirHover(true)
  }

  function aoSair(): void {
    window.hud.definirHover(false)
    if (cenaRef.current) cenaRef.current.style.transform = ''
  }

  return (
    <div ref={raizRef} className="hud-root">
      <div
        className="hud-hotspot"
        onMouseEnter={aoEntrar}
        onMouseLeave={aoSair}
        onPointerDown={aoPressionar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
      >
        <div ref={cenaRef} className="hud-cena">
          <Orb ref={orbRef} />
          <Aneis
            estado={estado}
            economico={snapshot.economico}
            fracaoOrcamento={snapshot.fracaoOrcamento}
            vendo={snapshot.vendo}
            ouvindo={snapshot.ouvindo}
            pensando={snapshot.pensando}
            modelo={snapshot.modelo}
            escutaContinua={snapshot.escutaContinua}
          />
          <Microtexto valor={microTexto} />
        </div>
      </div>
    </div>
  )
}
