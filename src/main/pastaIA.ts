// Onde a `.IA` de um projeto mora, num lugar só (decisão do Jean, 2026-10-17).
//
// O padrão agora é `docs/.IA`, no formato da REIN (PADRAO-IA: README, CONTEXTO,
// ARQUITETURA, PADROES, REGRAS-NEGOCIO, ANDAMENTO, decisoes/, atividades/,
// revisoes/, historico/, rascunho/), VERSIONADA no git. Só o que é da Mikoshi
// nesta máquina fica fora do git, no `.git/info/exclude`: `environment/` (o
// ambientes.json tem caminhos e host da VPS), `state/` e `rascunho/`.
//
// A `.IA` na raiz do projeto (o esqueleto v3, inteira fora do git) é o formato
// antigo: continua valendo onde já existe e a `docs/.IA` não.

import { existsSync } from 'fs'
import { join } from 'path'

/** As partes da `docs/.IA` que não são versionadas: só desta máquina. */
export const PARTES_LOCAIS_DA_IA = ['environment', 'state', 'rascunho'] as const

/** A pasta da `.IA` do projeto: `docs/.IA`; a `.IA` da raiz só quando ela existe e a nova não. */
export function pastaIA(pastaProjeto: string): string {
  const nova = join(pastaProjeto, 'docs', '.IA')
  if (existsSync(nova)) return nova
  const antiga = join(pastaProjeto, '.IA')
  return existsSync(antiga) ? antiga : nova
}

/** A `.IA` resolvida é a nova (versionada, com só as partes locais fora do git)? */
export const iaVersionada = (ia: string) => /[\\/]docs[\\/]\.IA$/.test(ia)
