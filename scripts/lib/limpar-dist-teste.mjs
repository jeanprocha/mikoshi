/**
 * Limpeza do `dist-teste/` (15/11, etapa 3c, avaliação de 14/11): cada execução AVULSA de suíte deixa uma pasta solta ali (as suítes criam
 * `mkdtempSync(join(DIST_TESTE, …))` e várias não apagam a sua). Em 15/11 eram 205 pastas (327 MB) e a `agentes-ferramentas` ficou três
 * vezes mais lenta (235 s em vez de 80 s). O `testar-tudo.mjs` chama isto no começo: apaga as pastas soltas de nível superior com mais de
 * 1 hora. Ficam `suites/` (a pasta de cada suíte do `testar-tudo`, que ele mesmo refaz), `tempos-das-suites.json` e tudo o que é recente
 * (uma execução em curso, ou a de ontem à noite que alguém ainda quer olhar).
 */
import { readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

export const MANTIDOS_NO_DIST_TESTE = new Set(['suites', 'tempos-das-suites.json'])
export const IDADE_MAXIMA_MS = 60 * 60 * 1000

/** Apaga as entradas soltas velhas de `dist` e devolve os nomes apagados. Nunca lança: pasta presa por um processo fica para a próxima. */
export function limparDistTesteAvulso(dist, { agora = Date.now(), idadeMaximaMs = IDADE_MAXIMA_MS, mantidos = MANTIDOS_NO_DIST_TESTE } = {}) {
  let nomes
  try {
    nomes = readdirSync(dist)
  } catch {
    return []
  }
  const apagadas = []
  for (const nome of nomes) {
    if (mantidos.has(nome)) continue
    const caminho = join(dist, nome)
    try {
      if (agora - statSync(caminho).mtimeMs <= idadeMaximaMs) continue
      rmSync(caminho, { recursive: true, force: true, maxRetries: 2 })
      apagadas.push(nome)
    } catch {
      // presa por um antivírus ou um processo que ainda fecha: a próxima rodada tenta de novo
    }
  }
  return apagadas
}
