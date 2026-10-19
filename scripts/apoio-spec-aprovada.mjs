/**
 * O ok do Jean na SPEC como PRÉ-CONDIÇÃO de teste (docs/PLANO-GATE-SPEC.md).
 *
 * Desde o gate da SPEC, `definir_fases` recusa numa atividade nova enquanto o
 * Jean não aprova a SPEC (`aprovar_spec`). Os testes que existem para OUTRAS
 * travas (fases, branch, merge, boletim…) partem do ponto em que a SPEC já foi
 * aprovada — então, antes de cada `definir_fases`, este apoio grava no disco o
 * `specAprovadaEm` que o gate teria gravado, sem relaxar trava nenhuma no
 * código. O gate em si, com aprovação, devolução e as recusas, é provado em
 * `scripts/testar-gate-spec.mjs`.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

/** Marca como aprovada a SPEC de toda atividade viva em `<home>/atividades` que ainda espera o ok. */
export function marcarSpecAprovada(home) {
  const raiz = join(home, 'atividades')
  if (!existsSync(raiz)) return
  for (const slug of readdirSync(raiz)) {
    const arquivo = join(raiz, slug, 'atividade.json')
    if (!existsSync(arquivo)) continue
    const a = JSON.parse(readFileSync(arquivo, 'utf8'))
    if (!a.exigeOkSpec || a.specAprovadaEm || (a.estado !== 'spec' && a.estado !== 'aguardando-ok')) continue
    a.specAprovadaEm = new Date().toISOString()
    writeFileSync(arquivo, JSON.stringify(a, null, 2), 'utf8')
  }
}

/** Embrulha o `chamar(nome, args)` de um laboratório: antes de `definir_fases`, a SPEC já está aprovada. */
export function comSpecAprovada(home, chamar) {
  return async (nome, args) => {
    if (nome === 'definir_fases') marcarSpecAprovada(home)
    return chamar(nome, args)
  }
}
