/**
 * Suavização dos parâmetros visuais do orb — puro, sem DOM nem WebGL, para
 * poder testar sozinho (ver scripts de teste em scratchpad durante o
 * desenvolvimento; a lógica replica o `avancar()` já provado em
 * docs/hud/direcoes.html).
 *
 * Cada estado (ver estados.ts) aponta um ALVO; aqui os valores ATUAIS
 * perseguem o alvo com decaimento exponencial — reage rápido (~100ms) sem
 * saltar. `x` são os quatro sinais extra que o shader da Nebulosa consome
 * (ver orbShader.ts): ondas, aperto, rasgo, camada contra-rotante.
 */

export type AlvoVisual = {
  energia: number
  escala: number
  quente: number
  sat: number
  fluxo: number
  dispersao: number
  x: readonly [number, number, number, number]
  /** Pulso instantâneo disparado na troca de estado (acordou, lembrete, pânico). */
  impulso?: number
  /** Pulso contínuo em Hz (ex.: "esperando você" pulsando o anel). */
  pulsoHz?: number
}

export type SinalAudio = { nivel: number; grave: number; agudo: number }

export type Atual = {
  energia: number
  escala: number
  quente: number
  sat: number
  fluxo: number
  dispersao: number
  nivel: number
  grave: number
  agudo: number
  impulso: number
  respira: number
  x: [number, number, number, number]
}

export function atualInicial(): Atual {
  return {
    energia: 0.16,
    escala: 1,
    quente: 0,
    sat: 1,
    fluxo: 0.35,
    dispersao: 0.55,
    nivel: 0,
    grave: 0,
    agudo: 0,
    impulso: 0,
    respira: 0,
    x: [0, 0, 0, 0]
  }
}

const SEM_AUDIO: SinalAudio = { nivel: 0, grave: 0, agudo: 0 }

/**
 * Um passo de suavização. `dt` em segundos, `t` relógio contínuo (para a
 * respiração e o pulso contínuo). Nunca produz NaN: todo `Math.exp(-dt*k)`
 * com `dt` finito e `k` positivo fica em (0,1], e as somas partem de valores
 * finitos — silêncio total (`audio` zerado) só faz os sinais decaírem a 0.
 */
export function avancar(atual: Atual, alvo: AlvoVisual, audio: SinalAudio = SEM_AUDIO, dt: number, t: number): Atual {
  const dtSeguro = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0
  const k = 1 - Math.exp(-dtSeguro * 7)
  const kEscala = 1 - Math.exp(-dtSeguro * 5)
  const kDispersao = 1 - Math.exp(-dtSeguro * 4)
  const kAudio = 1 - Math.exp(-dtSeguro * 18)

  const x: [number, number, number, number] = [
    atual.x[0] + (alvo.x[0] - atual.x[0]) * k,
    atual.x[1] + (alvo.x[1] - atual.x[1]) * k,
    atual.x[2] + (alvo.x[2] - atual.x[2]) * k,
    atual.x[3] + (alvo.x[3] - atual.x[3]) * k
  ]

  let impulso = atual.impulso * Math.exp(-dtSeguro * 3.2)
  if (alvo.impulso) impulso = Math.max(impulso, alvo.impulso)
  if (alvo.pulsoHz) impulso = Math.max(impulso, (0.5 + 0.5 * Math.sin(t * 2 * Math.PI * alvo.pulsoHz)) * 0.55)

  return {
    energia: atual.energia + (alvo.energia - atual.energia) * k,
    escala: atual.escala + (alvo.escala - atual.escala) * kEscala,
    quente: atual.quente + (alvo.quente - atual.quente) * k,
    sat: atual.sat + (alvo.sat - atual.sat) * k,
    fluxo: atual.fluxo + (alvo.fluxo - atual.fluxo) * k,
    dispersao: atual.dispersao + (alvo.dispersao - atual.dispersao) * kDispersao,
    nivel: atual.nivel + (audio.nivel - atual.nivel) * kAudio,
    grave: atual.grave + (audio.grave - atual.grave) * kAudio,
    agudo: atual.agudo + (audio.agudo - atual.agudo) * kAudio,
    impulso,
    respira: Math.sin((t * 2 * Math.PI) / 5.0),
    x
  }
}
