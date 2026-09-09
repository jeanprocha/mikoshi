#!/usr/bin/env node
/**
 * O ARCABOUÇO DOS VIGIAS (docs/G9-CABINE.md §4 9.4 — Fase 5 do G.9).
 *
 * `ponte/vigia.mjs` (etapa 8.7a) responde uma pergunta só — "tem alguém
 * conduzindo esta atividade?" — sobre UM assunto: sessão de arquiteta parada.
 * Este arquivo generaliza o padrão para QUALQUER canal que precise responder
 * "houve algo novo desde a última vez?" sem o Jean estar olhando: e-mail,
 * agenda, WhatsApp, a saúde do DKT. Roda no cron da VPS a cada 5 minutos,
 * chama cada vigia habilitado, manda cada novidade pela triagem (§5) e
 * escreve o que passou no outbox durável que `src/main/trabalho.ts` já lê.
 *
 * ## O contrato de um vigia
 *
 * Um módulo em `ponte/vigias/<nome>.mjs` que exporta:
 *
 *   async function observar({ estado, cabine, ambiente, log, config })
 *     → { novidades: Novidade[], estado }
 *
 * `Novidade = { canal, de, titulo, resumo, em, referencia }`. **Nunca** o
 * corpo integral de uma mensagem — nem aqui, nem no log (§4 9.4: "Nada de
 * conteúdo integral de mensagem no log"); `resumo` é a prévia curta que o
 * próprio canal já mostra numa lista (o que o WhatsApp Web mostra na lista de
 * conversas, o assunto de um e-mail), não o corpo inteiro.
 *
 * `estado` é o que sobrou da rodada anterior (lido de
 * `~/mikoshi-vigias/<nome>.json`, `{}` na primeira vez) e volta gravado no
 * mesmo arquivo — cada vigia decide sozinho o que precisa lembrar ("o que já
 * vi"). `cabine`/`ambiente` são clientes prontos (HTTP para a cabine, as
 * funções de `ambiente.mjs` para o DKT); `log` grava uma linha estruturada em
 * `~/mikoshi-ponte/logs/vigias.jsonl`; `config` é o bloco do vigia dentro de
 * `~/mikoshi-vigias/config.json` (pode não existir).
 *
 * ## Por que os diretórios são dois, não um
 *
 * `~/mikoshi-ponte/vigias/` é PONTE: reescrito a cada `garantirPonte` (o scp
 * espelha `ponte/vigias/*` para lá), então é onde o CÓDIGO mora — inclusive
 * este arquivo. `~/mikoshi-vigias/` é o lado VIVO (padrão semente/vivo,
 * docs/G8-MIKOSHI-SERVIDOR.md §0.6): `config.json`, o estado de cada vigia e
 * o token do Google moram lá, e nada que rode um `scp` de deploy encosta
 * nessa pasta. Perder isso trocado apagaria a lista `sempreMeAvisa` do Jean
 * no próximo deploy.
 *
 * ## Injeção para teste seco (`scripts/testar-vigias.mjs`)
 *
 * Três variáveis de ambiente tornam este arquivo inteiramente testável sem
 * VPS e sem tmux/crontab (ele não usa nenhum dos dois, ao contrário do
 * `vigia.mjs`):
 *
 *  - `MIKOSHI_VIGIAS_DIR` — onde fica o lado vivo (padrão `~/mikoshi-vigias`).
 *  - `MIKOSHI_PONTE_DIR` — onde fica a ponte, para achar `../ambiente.mjs`
 *    (padrão `~/mikoshi-ponte`, e este arquivo mesmo mora em `<isto>/vigias/`).
 *  - `MIKOSHI_VIGIAS_MODS_DIR` — de onde os módulos `<nome>.mjs` são
 *    importados (padrão: a própria pasta deste arquivo). O teste aponta para
 *    uma pasta de fixtures com vigias de mentira, sem tocar em
 *    `dkt.mjs`/`whatsapp.mjs` de verdade.
 *  - `MIKOSHI_VIGIAS_TRIAGEM_FALSA` — caminho de um módulo que exporta
 *    `chamarModelo(novidade)`; se setada, substitui `chamarHaiku` de
 *    `triagem.mjs` (o "Haiku falso" do item 6 do plano).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { triar, chamarHaiku } from './triagem.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))

const DIR_VIGIAS = process.env.MIKOSHI_VIGIAS_DIR || join(homedir(), 'mikoshi-vigias')
const DIR_PONTE = process.env.MIKOSHI_PONTE_DIR || join(homedir(), 'mikoshi-ponte')
const DIR_MODULOS = process.env.MIKOSHI_VIGIAS_MODS_DIR || AQUI

const CAMINHO_CONFIG = join(DIR_VIGIAS, 'config.json')
const CAMINHO_LOCK = join(DIR_VIGIAS, 'rodar.lock')
const CAMINHO_LOG = join(DIR_PONTE, 'logs', 'vigias.jsonl')
// Ao lado do próprio script EM PRODUÇÃO (`~/mikoshi-ponte/vigias/avisos.jsonl`
// — `src/main/trabalho.ts` faz `tail -F` exatamente deste caminho), mas
// derivado de `DIR_PONTE` (e não de `AQUI`, a pasta real deste arquivo): em
// teste seco (`scripts/testar-vigias.mjs`) os dois precisam mudar juntos, ou
// o outbox de um HOME falso vazaria para dentro do repositório de verdade.
const CAMINHO_OUTBOX = join(DIR_PONTE, 'vigias', 'avisos.jsonl')

/**
 * Uma trava é considerada MORTA depois disto — um pouco menos que o
 * intervalo do cron (5 min), para que uma rodada travada não segure o
 * próximo tique indefinidamente, mas alta o suficiente para nunca confundir
 * "ainda rodando" com "morreu".
 */
const TRAVA_EXPIRA_MS = 4.5 * 60 * 1000

const CONFIG_PADRAO = { habilitados: [], sempreMeAvisa: [] }

function lerJson(caminho, padrao) {
  try {
    return JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    return padrao
  }
}

function escreverJson(caminho, valor) {
  mkdirSync(dirname(caminho), { recursive: true })
  writeFileSync(caminho, `${JSON.stringify(valor, null, 2)}\n`, 'utf8')
}

/** Uma linha por evento em `vigias.jsonl` — nunca conteúdo de mensagem, só o que aconteceu. */
function registrar(evento, extra = {}) {
  try {
    mkdirSync(dirname(CAMINHO_LOG), { recursive: true })
    const linha = { em: new Date().toISOString(), evento, ...extra }
    writeFileSync(CAMINHO_LOG, `${JSON.stringify(linha)}\n`, { flag: 'a' })
  } catch {
    // log é apoio; uma falha de disco aqui não pode derrubar a rodada
  }
}

/**
 * A TRAVA DE EXECUÇÃO ÚNICA.
 *
 * O cron dispara a cada 5 minutos sem saber se a rodada anterior terminou —
 * um vigia lento (a cabine, sobretudo: navegar e ler página tem latência de
 * rede) poderia se sobrepor a si mesmo. A trava é um arquivo com hora de
 * início; se existir e for RECENTE, esta rodada desiste sem tocar em nada. Se
 * for velha (rodada anterior morreu sem limpar), ela é tratada como lixo e
 * esta rodada segue — errar aqui para o lado de "roda de novo" é seguro
 * (os próprios vigias são idempotentes por natureza: "houve novidade desde a
 * última vez", não "faça algo que não pode repetir").
 */
function adquirirTrava() {
  try {
    const idade = Date.now() - statSync(CAMINHO_LOCK).mtimeMs
    if (idade < TRAVA_EXPIRA_MS) return false
  } catch {
    // sem trava anterior: segue
  }
  escreverJson(CAMINHO_LOCK, { pid: process.pid, em: new Date().toISOString() })
  return true
}

function liberarTrava() {
  rmSync(CAMINHO_LOCK, { force: true })
}

/** O cliente da cabine (`ponte/cabine.mjs`) — HTTP local, mesma porta e token que qualquer chamador na VPS usa. */
function criarClienteCabine() {
  const PORTA = Number(process.env.CABINE_PORTA) || 47830
  const caminhoToken = join(homedir(), 'cabine', 'token')

  async function chamar(rota, corpo = {}) {
    const token = existsSync(caminhoToken) ? readFileSync(caminhoToken, 'utf8').trim() : ''
    const resp = await fetch(`http://127.0.0.1:${PORTA}/${rota}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo)
    })
    return resp.json()
  }

  return {
    navegar: (url) => chamar('navegar', { url }),
    lerPagina: () => chamar('ler_pagina'),
    abas: (acao, indice) => chamar('abas', acao ? { acao, indice } : {}),
    ver: (largura) => chamar('ver', largura ? { largura } : {})
  }
}

/** As funções de `ambiente.mjs` (Fase 3 do G8.8a) — o mesmo caminho que `consultar_ambiente` usa. */
async function criarClienteAmbiente() {
  const caminho = join(DIR_PONTE, 'ambiente.mjs')
  if (!existsSync(caminho)) {
    // Sem `ambiente.mjs` na ponte (deploy incompleto, ou teste local sem
    // `garantirPonte` ainda ter rodado): devolve um cliente que sempre falha
    // de forma explícita, em vez de estourar um import inexistente.
    const falha = async () => ({
      ok: false,
      saida: `ambiente.mjs não encontrado em ${caminho}`,
      truncado: false,
      duracaoMs: 0
    })
    return { estado: falha, comando: falha, sql: falha }
  }
  const mod = await import(pathToFileURL(caminho).href)
  return { estado: mod.estado, comando: mod.comando, sql: mod.sql }
}

/** O modelo de triagem: real (Haiku) por padrão, trocável por `MIKOSHI_VIGIAS_TRIAGEM_FALSA` (teste seco). */
async function resolverChamarModelo() {
  const falso = process.env.MIKOSHI_VIGIAS_TRIAGEM_FALSA
  if (!falso) return chamarHaiku
  const mod = await import(pathToFileURL(falso).href)
  return mod.chamarModelo
}

async function rodarVigia(nome, ctx) {
  const caminhoEstado = join(DIR_VIGIAS, `${nome}.json`)
  const estadoAnterior = lerJson(caminhoEstado, {})
  const caminhoModulo = join(DIR_MODULOS, `${nome}.mjs`)

  let mod
  try {
    mod = await import(pathToFileURL(caminhoModulo).href)
  } catch (err) {
    registrar('vigia-sem-modulo', { vigia: nome, erro: String(err?.message || err) })
    return
  }
  if (typeof mod.observar !== 'function') {
    registrar('vigia-sem-observar', { vigia: nome })
    return
  }

  let resultado
  try {
    resultado = await mod.observar({
      estado: estadoAnterior,
      cabine: ctx.cabine,
      ambiente: ctx.ambiente,
      log: (evento, extra) => registrar(evento, { vigia: nome, ...extra }),
      config: ctx.config[nome] || {}
    })
  } catch (err) {
    registrar('vigia-erro', { vigia: nome, erro: String(err?.message || err).slice(0, 300) })
    return
  }

  const novidades = Array.isArray(resultado?.novidades) ? resultado.novidades : []
  const contagem = { agora: 0, pausa: 0, suspeita: 0, ignorada: 0 }

  for (const novidade of novidades) {
    const { urgencia, motivo, resumo } = await triar(novidade, {
      sempreMeAvisa: ctx.config.sempreMeAvisa || [],
      chamarModelo: ctx.chamarModelo
    })
    if (urgencia === 'ignorar') {
      contagem.ignorada++
      continue
    }
    contagem[urgencia === 'agora' ? 'agora' : urgencia === 'suspeita' ? 'suspeita' : 'pausa']++
    const linha = {
      id: `vig-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      tipo: urgencia,
      canal: novidade.canal,
      de: novidade.de,
      titulo: novidade.titulo,
      resumo,
      em: novidade.em || new Date().toISOString(),
      referencia: novidade.referencia,
      motivo
    }
    mkdirSync(dirname(CAMINHO_OUTBOX), { recursive: true })
    writeFileSync(CAMINHO_OUTBOX, `${JSON.stringify(linha)}\n`, { flag: 'a' })
  }

  if ('estado' in (resultado || {})) escreverJson(caminhoEstado, resultado.estado)
  registrar('vigia-tique', { vigia: nome, novidades: novidades.length, ...contagem })
}

async function main() {
  const umaVez = process.argv.includes('--uma-vez')

  if (!adquirirTrava()) {
    registrar('ja-rodando', {})
    console.log(JSON.stringify({ ok: true, pulado: true, motivo: 'ja-rodando' }))
    return
  }

  try {
    const config = { ...CONFIG_PADRAO, ...lerJson(CAMINHO_CONFIG, {}) }
    // Semeia um config.json inicial só se ele não existir — nunca sobrescreve
    // o que o Jean já editou (padrão semente/vivo). Google desabilitado por
    // padrão de propósito: exige o OAuth que só ele pode conceder (LEIA-ME.md).
    if (!existsSync(CAMINHO_CONFIG)) {
      escreverJson(CAMINHO_CONFIG, {
        habilitados: ['dkt', 'whatsapp'],
        sempreMeAvisa: [],
        dkt: { pastaProjeto: null, ambiente: 'homologacao' },
        google: false
      })
      registrar('config-semeado', {})
    }
    if (config.google) {
      config.gmail = { ...config.gmail, tokenPath: join(DIR_VIGIAS, 'google-token.json') }
      config.agenda = { ...config.agenda, tokenPath: join(DIR_VIGIAS, 'google-token.json') }
    }

    const ctx = {
      cabine: criarClienteCabine(),
      ambiente: await criarClienteAmbiente(),
      chamarModelo: await resolverChamarModelo(),
      config
    }

    for (const nome of config.habilitados) {
      await rodarVigia(nome, ctx)
    }

    console.log(JSON.stringify({ ok: true, umaVez, habilitados: config.habilitados }))
  } finally {
    liberarTrava()
  }
}

main().catch((err) => {
  registrar('rodar-falhou', { erro: String(err?.message || err).slice(0, 500) })
  console.error(JSON.stringify({ ok: false, erro: String(err?.message || err) }))
  liberarTrava()
  process.exit(1)
})
