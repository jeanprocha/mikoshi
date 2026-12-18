// A TRAVA do `dirEstado`: um executor só por estado. Na prova real dois executores (um antigo esquecido e um novo) rodaram sobre o
// mesmo `estado.json`, e os dois escreviam fila e sinal de vida. Esta trava é tomada ANTES de qualquer coisa (inclusive de tocar a
// VPS) e vale até o desligamento limpo; se o processo morre à força, quem vier depois reconhece a trava órfã e a assume.
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'

const NOME = 'executor.trava'

/**
 * A hora de início do processo em ticks desde o boot (campo 22 de /proc/<pid>/stat). Serve para distinguir "o mesmo processo" de
 * "outro que herdou o número do pid". Fora do Linux, ou sem permissão de leitura, devolve null (aí só o pid decide).
 */
export function inicioDoProcesso(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    // O nome do comando (campo 2) vem entre parênteses e pode ter espaço: conta os campos a partir do último `)`.
    const resto = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    return resto[19] ?? null // campo 22 = índice 19 depois do estado (campo 3)
  } catch {
    return null
  }
}

/** O processo da trava ainda é o mesmo? Pid inexistente = órfã; pid vivo com outro início = pid reaproveitado = órfã. */
function donoVivo(dados) {
  const pid = Number(dados?.pid)
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
  } catch (e) {
    if (e.code !== 'EPERM') return false // ESRCH: não existe
  }
  const agora = inicioDoProcesso(pid)
  // Sem como comparar o início, confia no pid (melhor recusar um executor a mais do que subir dois).
  if (agora == null || dados.inicio == null) return true
  return String(agora) === String(dados.inicio)
}

const ler = (arq) => {
  try {
    return { texto: readFileSync(arq, 'utf8') }
  } catch (e) {
    return e.code === 'ENOENT' ? null : { texto: '' }
  }
}
const interpretar = (texto) => {
  try {
    return JSON.parse(texto)
  } catch {
    return null
  }
}

/** Cria a trava de forma atômica: escreve um temporário e o `link` falha se já existe (nunca há trava pela metade). */
function criar(arq, dados) {
  const tmp = `${arq}.tmp-${process.pid}`
  writeFileSync(tmp, JSON.stringify(dados), 'utf8')
  try {
    linkSync(tmp, arq)
    return true
  } catch (e) {
    if (e.code === 'EEXIST') return false
    throw e
  } finally {
    rmSync(tmp, { force: true })
  }
}

/**
 * Toma a trava. Devolve `{ ok: true, soltar }` ou `{ ok: false, motivo }` (outro executor vivo). Trava órfã é assumida e avisada
 * no log. Quem recebe `ok:false` não pode tocar a VPS nem o estado.
 */
export function tomarTrava(dirEstado, { nome = null, log = () => {} } = {}) {
  mkdirSync(dirEstado, { recursive: true })
  const arq = join(dirEstado, NOME)
  const meus = {
    pid: process.pid,
    inicio: inicioDoProcesso(process.pid),
    nome,
    em: new Date().toISOString()
  }
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    if (criar(arq, meus)) {
      return {
        ok: true,
        soltar() {
          // Só remove se ainda é a MINHA (um assumo indevido de outro nunca pode ser apagado por mim).
          const l = ler(arq)
          if (l && interpretar(l.texto)?.pid === process.pid) unlinkSync(arq)
        }
      }
    }
    const l = ler(arq)
    if (!l) continue // sumiu entre o link e a leitura: tenta de novo
    const dados = interpretar(l.texto)
    if (dados && donoVivo(dados))
      return {
        ok: false,
        motivo: `já há um executor rodando sobre ${dirEstado} (pid ${dados.pid}, desde ${dados.em ?? '?'}${dados.nome ? `, "${dados.nome}"` : ''})`
      }
    // Órfã (ou ilegível). `rename` para um nome só meu: se dois a assumirem ao mesmo tempo só um consegue mover.
    const orfa = `${arq}.orfa-${process.pid}`
    try {
      renameSync(arq, orfa)
    } catch {
      continue
    }
    const movida = ler(orfa)?.texto
    rmSync(orfa, { force: true })
    if (movida !== l.texto) {
      // Entre a minha leitura e o rename outro executor trocou a trava: o que movi podia ser a dele. Devolve se possível e recusa.
      const dele = interpretar(movida ?? '')
      if (dele && donoVivo(dele)) {
        try {
          writeFileSync(`${arq}.tmp-${process.pid}`, movida, 'utf8')
          linkSync(`${arq}.tmp-${process.pid}`, arq)
        } catch {
          // quem chegou depois já criou a sua
        }
        rmSync(`${arq}.tmp-${process.pid}`, { force: true })
        return {
          ok: false,
          motivo: `já há um executor rodando sobre ${dirEstado} (pid ${dele.pid})`
        }
      }
    }
    log(
      `trava órfã de ${dados?.pid != null ? `pid ${dados.pid}` : 'conteúdo ilegível'} (${dados?.em ?? '?'}): o processo não existe mais; assumida`
    )
  }
  return { ok: false, motivo: `não consegui tomar a trava de ${dirEstado} (disputa)` }
}

export const caminhoDaTrava = (dirEstado) => join(dirEstado, NOME)
export const travaExiste = (dirEstado) => existsSync(join(dirEstado, NOME))
