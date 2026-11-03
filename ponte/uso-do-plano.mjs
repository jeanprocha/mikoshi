#!/usr/bin/env node
/**
 * O USO DO PLANO (03/11, pedido do Jean): o mesmo número que o painel "Limites de uso do plano" do Claude Code mostra — quanto
 * da janela semanal já foi, por modelo, e quando ela reinicia — para a web exibir ao lado do chat.
 *
 * Abre uma sessão do Agent SDK SEM mandar mensagem nenhuma (o gerador de prompt nunca rende), pede o `/usage` estruturado e
 * fecha: nenhum turno, nenhum token. O login é o do Claude Code desta VPS, a mesma conta do Jean. Grava
 * `~/mikoshi-ponte/uso-do-plano.json` de forma atômica; quem roda é o servidor da web (a cada 5 minutos), quem lê também.
 *
 * O método do SDK é EXPERIMENTAL (o nome diz que pode mudar): se ele sumir ou falhar, o arquivo ganha `erro` e a tela esconde
 * o anel — nada mais depende disto.
 */
import { renameSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { join } from 'path'

const ARQUIVO = join(homedir(), 'mikoshi-ponte', 'uso-do-plano.json')
const TEMPO_MAXIMO_MS = 60_000

function gravar(obj) {
  const tmp = `${ARQUIVO}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(obj) + '\n', 'utf8')
  renameSync(tmp, ARQUIVO)
}

async function main() {
  const em = new Date().toISOString()
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  let soltar
  const parado = new Promise((r) => (soltar = r))
  async function* nada() {
    await parado
  }
  const q = query({ prompt: nada(), options: { cwd: tmpdir() } })
  const relogio = setTimeout(() => {
    gravar({ em, erro: 'o SDK não respondeu o uso em 60 s' })
    process.exit(2)
  }, TEMPO_MAXIMO_MS)
  try {
    const u = await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET()
    const r = u.rate_limits_available ? u.rate_limits : null
    // Só o que a tela usa: o plano, as janelas da lista `limits` (rótulo pronto por modelo) e as janelas fixas de reserva.
    gravar({ em, plano: u.subscription_type ?? null, limites: r?.limits ?? null, cincoHoras: r?.five_hour ?? null, semanal: r?.seven_day ?? null })
  } catch (err) {
    gravar({ em, erro: String(err?.message || err).slice(0, 300) })
  } finally {
    clearTimeout(relogio)
    soltar()
    await q.interrupt?.().catch?.(() => {})
  }
  process.exit(0)
}

// Só roda chamado direto (`node uso-do-plano.mjs`): o import de conferência da receita de implantação não abre sessão.
if (process.argv[1]?.endsWith('uso-do-plano.mjs')) main()
