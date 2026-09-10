#!/usr/bin/env node
/**
 * A ROTINA SEMANAL DE PESQUISA (docs/G8-MIKOSHI-SERVIDOR.md §8.6, segunda
 * metade; item 20 de docs/PONTOS-FRACOS-ARQUITETA.md).
 *
 * A primeira rodada foi feita À MÃO em 2026-09-04
 * (docs/PESQUISA-METODOLOGIA-2026-09.md) — este arquivo é a automação dela:
 * mesmo formato de saída, mesma regra de honestidade, agora no cron semanal
 * da VPS, no molde de `ponte/vigias/rodar.mjs` (trava de execução única,
 * estado em disco, log em JSONL, tudo parametrizável por env var).
 *
 * ## Regra dura, e ela é estrutural, não uma instrução que se espera obedecer
 *
 * Esta rotina NUNCA edita `metodologia.md` nem `claude-especialista.md`. Ela
 * escreve só três coisas: o documento da rodada
 * (`~/mikoshi-pesquisa/<data>.md`), o aviso no outbox que já existe
 * (`~/mikoshi-ponte/vigias/avisos.jsonl` — reusado, nunca um segundo canal) e
 * o próprio estado/log dela. A sessão de pesquisa (`pesquisarComModelo`,
 * abaixo) recebe SÓ a ferramenta `WebSearch` — sem `Write`, `Edit` nem
 * `Bash`, o modelo não tem COMO escrever num arquivo do projeto, mesmo que
 * tentasse. Não é uma regra de prompt esperando ser obedecida; é a mesma
 * defesa estrutural do item 12 (docs/PONTOS-FRACOS-ARQUITETA.md): a garantia
 * mora em quem tem a caneta, não em quem promete não usá-la.
 *
 * ## De onde vêm os temas
 *
 * `ponte/pesquisa/temas.mjs` lê `docs/PONTOS-FRACOS-ARQUITETA.md` (a tabela
 * "O quadro em uma tela") e monta um tema por item que ainda não está ✅ —
 * nunca uma lista fixa. `evals/bench/historico.jsonl` entra como contexto (a
 * última medição), não como fonte de tema.
 *
 * Esses dois arquivos vivem no repositório da Mikoshi, não no runtime da VPS
 * (§0.6 do G8 só migra `metodologia.md`/`claude-especialista.md`/estado da
 * atividade — não os documentos de gestão do próprio projeto). Por isso os
 * caminhos são SEMPRE injetáveis por env var: em produção apontam para uma
 * cópia sincronizada em `~/mikoshi-pesquisa/fontes/` (o comando de instalação
 * documenta como levá-la lá); em teste seco apontam direto para fixtures.
 *
 * ## Variáveis de ambiente (o mesmo espírito de `ponte/vigias/rodar.mjs`)
 *
 *  - `MIKOSHI_PESQUISA_DIR` — o lado vivo: estado, trava, documentos gerados
 *    (padrão `~/mikoshi-pesquisa`).
 *  - `MIKOSHI_PONTE_DIR` — onde fica a ponte, para o outbox dos vigias e o
 *    log (padrão `~/mikoshi-ponte`, mesma variável que `vigias/rodar.mjs` lê
 *    — as duas têm de mudar JUNTAS em teste, ou o outbox de um HOME falso
 *    vazaria para o outbox de verdade).
 *  - `MIKOSHI_PESQUISA_PONTOS_FRACOS` — caminho de
 *    `docs/PONTOS-FRACOS-ARQUITETA.md` (padrão
 *    `<MIKOSHI_PESQUISA_DIR>/fontes/PONTOS-FRACOS-ARQUITETA.md`).
 *  - `MIKOSHI_PESQUISA_HISTORICO_BENCH` — caminho de
 *    `evals/bench/historico.jsonl` (padrão
 *    `<MIKOSHI_PESQUISA_DIR>/fontes/historico.jsonl`).
 *  - `MIKOSHI_PESQUISA_METODOLOGIA` — o `metodologia.md` VIVO, só leitura,
 *    para dar contexto de "o que a Mikoshi já faz" (padrão
 *    `$HOME/metodologia.md`, o mesmo caminho de `ponte/memoria.sh`). Ausência
 *    não é erro — a rodada segue sem esse contexto e o modelo é instruído a
 *    dizer isso.
 *  - `MIKOSHI_PESQUISA_MODELO` — troca o modelo padrão (`claude-sonnet-5`).
 *  - `MIKOSHI_PESQUISA_SESSAO_FALSA` — caminho de um módulo que exporta
 *    `async function pesquisar(prompt, { modelo }) -> { texto, custoUsd }`;
 *    se setada, substitui `pesquisarComModelo` — o "modelo falso" que
 *    `scripts/testar-pesquisa.mjs` usa para provar o encanamento sem gastar
 *    um centavo nem depender de rede (mesmo desenho de
 *    `MIKOSHI_VIGIAS_TRIAGEM_FALSA`).
 *
 * ## Instalação
 *
 * `node rodar.mjs --instalar` põe a rotina no cron semanal da máquina onde
 * roda — pensado para rodar NA VPS, depois que este arquivo (e
 * `temas.mjs`) já estiverem lá. Idempotente pelo mesmo idioma de
 * `garantirLinhaNoCron` em `src/main/trabalho.ts`: procura uma marca no
 * `crontab -l` atual, e só acrescenta se ela não existir — nunca reescreve o
 * que já está agendado.
 */
import { mkdirSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { query } from '@anthropic-ai/claude-agent-sdk'
import {
  lerItensAbertos,
  montarTemas,
  lerHistoricoBench,
  montarPrompt,
  extrairResumoMaquina,
  montarDocumento,
  montarDocumentoNadaNovo,
  montarAviso
} from './temas.mjs'

const DIR_PESQUISA = process.env.MIKOSHI_PESQUISA_DIR || join(homedir(), 'mikoshi-pesquisa')
const DIR_PONTE = process.env.MIKOSHI_PONTE_DIR || join(homedir(), 'mikoshi-ponte')

const CAMINHO_PONTOS_FRACOS =
  process.env.MIKOSHI_PESQUISA_PONTOS_FRACOS ||
  join(DIR_PESQUISA, 'fontes', 'PONTOS-FRACOS-ARQUITETA.md')
const CAMINHO_HISTORICO_BENCH =
  process.env.MIKOSHI_PESQUISA_HISTORICO_BENCH || join(DIR_PESQUISA, 'fontes', 'historico.jsonl')
// $HOME/metodologia.md, o mesmo caminho vivo de `ponte/memoria.sh` — SÓ LEITURA.
const CAMINHO_METODOLOGIA =
  process.env.MIKOSHI_PESQUISA_METODOLOGIA || join(homedir(), 'metodologia.md')

const CAMINHO_ESTADO = join(DIR_PESQUISA, 'estado.json')
const CAMINHO_LOCK = join(DIR_PESQUISA, 'rodar.lock')
const CAMINHO_LOG = join(DIR_PONTE, 'logs', 'pesquisa.jsonl')
// O MESMO outbox dos vigias — `src/main/trabalho.ts` já faz `tail -F` deste
// caminho. Reusar o canal, nunca inventar um segundo (§0.3.2 do G8).
const CAMINHO_OUTBOX = join(DIR_PONTE, 'vigias', 'avisos.jsonl')

const MODELO_PADRAO = 'claude-sonnet-5'

/**
 * Uma rodada de pesquisa é lenta por natureza — várias buscas na web mais um
 * documento inteiro escrito ao final. Uma hora é folgado para isso e ainda
 * assim curto perto da semana entre um tique de cron e o próximo: uma rodada
 * travada não pode segurar a rodada da semana seguinte indefinidamente.
 */
const TRAVA_EXPIRA_MS = 60 * 60 * 1000

function lerTextoOuVazio(caminho) {
  try {
    return readFileSync(caminho, 'utf8')
  } catch {
    return ''
  }
}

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

/** Uma linha por evento em `pesquisa.jsonl` — o mesmo padrão de `vigias.jsonl`, nunca o conteúdo da pesquisa. */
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
 * A TRAVA DE EXECUÇÃO ÚNICA — mesmo mecanismo de `ponte/vigias/rodar.mjs`:
 * um arquivo com hora de início. Recente = outra rodada em curso, desiste sem
 * tocar em nada. Velha = rodada anterior morreu sem limpar, tratada como lixo.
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

/**
 * A sessão de pesquisa de verdade. `tools`/`allowedTools` restritos a
 * `WebSearch` só — nada de `Bash`, `Read`, `Write`, `Edit`, `Agent`: o modelo
 * não tem ferramenta nenhuma capaz de tocar em arquivo do projeto. É a mesma
 * defesa estrutural do `tools: []` em `triagem.mjs`, só que com UMA
 * ferramenta liberada em vez de zero. `allowedTools` pré-aprova essa única
 * ferramenta (o mesmo idioma de `ponte-arquiteta.mjs`: "bare allowedTools
 * entries auto-approve"), necessário porque a rotina roda sozinha no cron —
 * não há ninguém para responder a um pedido de permissão interativo.
 */
async function pesquisarComModelo(prompt, { modelo }) {
  const q = query({
    prompt,
    options: {
      model: modelo,
      tools: ['WebSearch'],
      allowedTools: ['WebSearch'],
      permissionMode: 'default'
    }
  })

  let texto = ''
  let custoUsd = 0
  for await (const msg of q) {
    if (msg.type === 'result') {
      texto = msg.subtype === 'success' ? msg.result : `(terminou com problema: ${msg.subtype})`
      custoUsd = msg.total_cost_usd ?? 0
    }
  }
  return { texto, custoUsd }
}

/** Real por padrão, trocável por `MIKOSHI_PESQUISA_SESSAO_FALSA` (teste seco). */
async function resolverPesquisar() {
  const falso = process.env.MIKOSHI_PESQUISA_SESSAO_FALSA
  if (!falso) return pesquisarComModelo
  const mod = await import(pathToFileURL(falso).href)
  return mod.pesquisar
}

async function rodarRodada() {
  const textoPontosFracos = lerTextoOuVazio(CAMINHO_PONTOS_FRACOS)
  if (!textoPontosFracos.trim()) {
    registrar('sem-pontos-fracos', { caminho: CAMINHO_PONTOS_FRACOS })
  }
  const textoHistorico = lerTextoOuVazio(CAMINHO_HISTORICO_BENCH)
  const metodologiaTexto = lerTextoOuVazio(CAMINHO_METODOLOGIA) || null

  const itens = lerItensAbertos(textoPontosFracos)
  const temas = montarTemas(itens)
  const historico = lerHistoricoBench(textoHistorico)
  const dataISO = new Date().toISOString().slice(0, 10)
  const caminhoDocumento = join(DIR_PESQUISA, `${dataISO}.md`)

  let documento
  let resumo
  let custoUsd = 0
  let modelo = null

  if (!temas.length) {
    // Caminho mecânico: nenhum item aberto, nenhuma chamada de modelo — o
    // jeito mais barato possível de dizer "nada novo" é não gastar nada.
    documento = montarDocumentoNadaNovo(dataISO)
    resumo = { propostas: 0, nadaNovo: true }
  } else {
    modelo = process.env.MIKOSHI_PESQUISA_MODELO || MODELO_PADRAO
    const prompt = montarPrompt(temas, historico, metodologiaTexto)
    const pesquisar = await resolverPesquisar()
    const resultado = await pesquisar(prompt, { modelo })
    custoUsd = resultado?.custoUsd || 0
    const extraido = extrairResumoMaquina(resultado?.texto || '')
    resumo = extraido.resumo || { propostas: 0, nadaNovo: false }
    documento = montarDocumento({ dataISO, temas, historico, corpo: extraido.corpo })
  }

  mkdirSync(DIR_PESQUISA, { recursive: true })
  writeFileSync(caminhoDocumento, documento, 'utf8')

  const aviso = montarAviso({ caminhoDocumento, temas, resumo })
  mkdirSync(dirname(CAMINHO_OUTBOX), { recursive: true })
  writeFileSync(CAMINHO_OUTBOX, `${JSON.stringify(aviso)}\n`, { flag: 'a' })

  escreverJson(CAMINHO_ESTADO, {
    ultimaRodada: new Date().toISOString(),
    ultimoDocumento: caminhoDocumento,
    temas: temas.map((t) => ({ numero: t.numero, titulo: t.titulo })),
    custoUsd,
    modelo,
    propostas: resumo.propostas,
    nadaNovo: resumo.nadaNovo
  })

  registrar('pesquisa-rodada', {
    temas: temas.length,
    custoUsd,
    modelo,
    propostas: resumo.propostas,
    nadaNovo: resumo.nadaNovo,
    documento: caminhoDocumento
  })

  return { temas: temas.length, custoUsd, modelo, propostas: resumo.propostas, nadaNovo: resumo.nadaNovo, documento: caminhoDocumento }
}

/**
 * `--instalar`: põe a rotina no cron semanal da máquina onde este comando
 * roda. Mesmo idioma de `garantirLinhaNoCron` (`src/main/trabalho.ts`):
 * procura a marca no `crontab -l` atual, só acrescenta se faltar — nunca
 * reescreve as linhas que já estão lá (a do vigia, a da memória).
 *
 * Domingo às 5h da manhã (hora da VPS): fora de qualquer janela em que o Jean
 * normalmente está com uma atividade em curso, e dá a semana inteira para
 * quem quiser rodar `node rodar.mjs` à mão antes disso.
 */
function instalar() {
  const marca = 'mikoshi-ponte/pesquisa/rodar.mjs'
  const linhaCron = `0 5 * * 0 /usr/bin/node $HOME/mikoshi-ponte/pesquisa/rodar.mjs >> $HOME/mikoshi-ponte/logs/pesquisa-cron.log 2>&1`
  const script = [
    `if crontab -l 2>/dev/null | grep -q '${marca}'; then echo JA; else`,
    `{ crontab -l 2>/dev/null; echo "${linhaCron}"; } | crontab - && echo INSTALADO || echo FALHOU;`,
    `fi`
  ].join(' ')

  try {
    const saida = execFileSync('bash', ['-c', script], { encoding: 'utf8' }).trim()
    console.log(JSON.stringify({ ok: saida !== 'FALHOU', resultado: saida }))
    if (saida === 'FALHOU') process.exitCode = 1
  } catch (err) {
    console.error(JSON.stringify({ ok: false, erro: String(err?.message || err) }))
    process.exitCode = 1
  }
}

async function main() {
  if (process.argv.includes('--instalar')) {
    instalar()
    return
  }

  if (!adquirirTrava()) {
    registrar('ja-rodando', {})
    console.log(JSON.stringify({ ok: true, pulado: true, motivo: 'ja-rodando' }))
    return
  }

  try {
    const resultado = await rodarRodada()
    console.log(JSON.stringify({ ok: true, ...resultado }))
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
