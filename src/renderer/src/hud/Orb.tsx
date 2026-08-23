import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { FS_NEBULOSA, UNIFORMES, VS_QUAD } from './orbShader'
import type { Atual } from './sinais'

export type OrbHandle = {
  /** Chamado pelo laço de Hud.tsx a cada quadro — nunca via re-render do React. */
  desenhar: (atual: Atual, t: number) => void
}

function compilar(gl: WebGL2RenderingContext, tipo: number, src: string): WebGLShader {
  const s = gl.createShader(tipo)
  if (!s) throw new Error('não deu para criar o shader')
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(s)
    gl.deleteShader(s)
    throw new Error(info ?? 'erro ao compilar shader')
  }
  return s
}

function criarPrograma(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram()
  if (!p) throw new Error('não deu para criar o programa')
  gl.attachShader(p, compilar(gl, gl.VERTEX_SHADER, vs))
  gl.attachShader(p, compilar(gl, gl.FRAGMENT_SHADER, fs))
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(p) ?? 'erro ao linkar o programa')
  }
  return p
}

type EstadoGl = {
  gl: WebGL2RenderingContext
  prog: WebGLProgram
  u: Partial<Record<(typeof UNIFORMES)[number], WebGLUniformLocation | null>>
  quad: WebGLBuffer
  loc: number
}

/**
 * O núcleo do HUD: canvas WebGL2 com o shader da direção F · Nebulosa
 * (orbShader.ts). Desenho imperativo de propósito — a 60fps, deixar o React
 * re-renderizar a cada quadro seria desperdiçar o próprio motivo de usar
 * WebGL. `desenhar()` é chamado direto pelo laço de Hud.tsx.
 */
const Orb = forwardRef<OrbHandle>(function Orb(_props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const estadoRef = useRef<EstadoGl | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true })
    if (!gl) {
      // WebGL2 indisponível é raro (GPU muito antiga); sem fallback — o
      // console continua funcionando normalmente sem o HUD visual.
      return
    }

    const prog = criarPrograma(gl, VS_QUAD, FS_NEBULOSA)
    const u: EstadoGl['u'] = {}
    for (const nome of UNIFORMES) u[nome] = gl.getUniformLocation(prog, nome)
    const loc = gl.getAttribLocation(prog, 'p')
    const quad = gl.createBuffer()
    if (!quad) throw new Error('não deu para criar o buffer do quad')
    gl.bindBuffer(gl.ARRAY_BUFFER, quad)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)

    estadoRef.current = { gl, prog, u, quad, loc }

    const redimensionar = (): void => {
      // DPR até 2: nítido sem gastar GPU à toa numa janela de 220px.
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (!w || !h) return
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      gl.viewport(0, 0, canvas.width, canvas.height)
    }
    redimensionar()
    const observer = new ResizeObserver(redimensionar)
    observer.observe(canvas)
    return () => {
      observer.disconnect()
      estadoRef.current = null
    }
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      desenhar(atual: Atual, t: number) {
        const e = estadoRef.current
        if (!e) return
        const { gl, prog, u, quad, loc } = e
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
        gl.useProgram(prog)
        gl.uniform2f(u.u_res!, gl.canvas.width, gl.canvas.height)
        gl.uniform1f(u.u_t!, t)
        gl.uniform1f(u.u_energia!, atual.energia)
        gl.uniform1f(u.u_escala!, atual.escala)
        gl.uniform1f(u.u_quente!, atual.quente)
        gl.uniform1f(u.u_sat!, atual.sat)
        gl.uniform1f(u.u_fluxo!, atual.fluxo)
        gl.uniform1f(u.u_nivel!, atual.nivel)
        gl.uniform1f(u.u_grave!, atual.grave)
        gl.uniform1f(u.u_agudo!, atual.agudo)
        gl.uniform1f(u.u_impulso!, atual.impulso)
        gl.uniform1f(u.u_respira!, atual.respira)
        gl.uniform1f(u.u_dispersao!, atual.dispersao)
        gl.uniform1f(u.u_x1!, atual.x[0])
        gl.uniform1f(u.u_x2!, atual.x[1])
        gl.uniform1f(u.u_x3!, atual.x[2])
        gl.uniform1f(u.u_x4!, atual.x[3])
        gl.bindBuffer(gl.ARRAY_BUFFER, quad)
        gl.enableVertexAttribArray(loc)
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
    }),
    []
  )

  return (
    <canvas
      ref={canvasRef}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
    />
  )
})

export default Orb
