/**
 * AudioWorklet que coleta os quadros do microfone.
 *
 * Vive como arquivo estático (e não como blob:) porque a CSP do app permite
 * apenas scripts da própria origem — afrouxar a CSP num app que executa
 * comandos no PC do usuário não vale a conveniência.
 */
class Coletor extends AudioWorkletProcessor {
  process(entradas) {
    const canal = entradas[0]?.[0]
    if (canal && canal.length) {
      this.port.postMessage(new Float32Array(canal))
    }
    return true
  }
}

registerProcessor('coletor', Coletor)
