#!/usr/bin/env node
/**
 * Vigia do Gmail (docs/G9-CABINE.md §4 9.4) — ESQUELETO.
 *
 * A API oficial do Google exige OAuth com a conta PESSOAL do Jean — algo que
 * nenhuma sessão automática pode fazer por ele (consentimento na tela do
 * Google é dele, não desta ponte). Este arquivo só faz a parte que não
 * depende disso: olha se `~/mikoshi-vigias/google-token.json` existe e, se
 * não existir, avisa UMA VEZ e volta vazio — sem inventar OAuth aqui.
 *
 * O passo a passo para o Jean autorizar (e o formato exato do token que este
 * arquivo vai procurar) está em `ponte/vigias/LEIA-ME.md`. Quando o token
 * existir, a implementação real troca o bloco marcado abaixo — o contrato
 * de `observar` não muda.
 */
import { existsSync } from 'node:fs'

export async function observar({ estado = {}, log, config = {} }) {
  const caminhoToken = config.tokenPath
  if (!caminhoToken || !existsSync(caminhoToken)) {
    if (!estado.avisouSemToken) {
      log('gmail-sem-token', { caminho: caminhoToken || '(não configurado)' })
      return { novidades: [], estado: { ...estado, avisouSemToken: true } }
    }
    return { novidades: [], estado }
  }

  // TODO (depende do Jean autorizar a conta — ver LEIA-ME.md): ler o token,
  // renovar se expirado, listar mensagens não lidas desde `estado.ultimaChecagem`
  // pela Gmail API (histórico por `historyId`, não "todas as mensagens" a
  // cada tique), e devolver uma novidade por remetente com mensagem nova.
  log('gmail-token-presente-mas-nao-implementado', {})
  return { novidades: [], estado: { ...estado, avisouSemToken: false } }
}
