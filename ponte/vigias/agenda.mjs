#!/usr/bin/env node
/**
 * Vigia da Agenda (Google Calendar) — docs/G9-CABINE.md §4 9.4 — ESQUELETO.
 *
 * Irmão de `gmail.mjs`, pelo mesmo motivo: a API oficial exige OAuth com a
 * conta pessoal do Jean, que só ele pode conceder. Sem o token, avisa UMA VEZ
 * e volta vazio. Formato do token e passo a passo em `ponte/vigias/LEIA-ME.md`.
 */
import { existsSync } from 'node:fs'

export async function observar({ estado = {}, log, config = {} }) {
  const caminhoToken = config.tokenPath
  if (!caminhoToken || !existsSync(caminhoToken)) {
    if (!estado.avisouSemToken) {
      log('agenda-sem-token', { caminho: caminhoToken || '(não configurado)' })
      return { novidades: [], estado: { ...estado, avisouSemToken: true } }
    }
    return { novidades: [], estado }
  }

  // TODO (depende do Jean autorizar a conta — ver LEIA-ME.md): ler o token,
  // renovar se expirado, e comparar os eventos das próximas ~24h contra
  // `estado.eventosConhecidos` (por id) — novidade só para evento NOVO ou
  // CANCELADO, nunca para o dia inteiro relido a cada tique.
  log('agenda-token-presente-mas-nao-implementado', {})
  return { novidades: [], estado: { ...estado, avisouSemToken: false } }
}
