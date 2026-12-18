#!/usr/bin/env node
// A entrada do serviço: `node executor/main.mjs --config <arquivo.json>`. Lê a configuração, liga os transportes de verdade (ssh e
// incus) e roda os dois laços (ciclo de 2 s; batimento de 10 s) até o SIGTERM, que fecha limpo.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Executor } from './executor.mjs'
import { tomarTrava } from './trava.mjs'
import { criarTransporteInstancia, criarTransporteVps } from './transportes.mjs'

// Os tratadores de sinal são a PRIMEIRA coisa do processo, antes de ler a configuração, tomar a trava ou abrir transporte: o systemd
// pode parar o serviço (ou o notebook desligar) no meio da subida, e sem tratador o SIGTERM mata o processo pela ação padrão
// (código null), deixando a trava órfã. Um sinal que chega cedo só vira o pedido de parar; quem sobe confere esse pedido a cada
// etapa, e o `exit` solta a trava. Se o sinal chega depois do "no ar", `limpar` já fecha os laços e retira o batimento.
let saindo = false
let limpar = null
let avisarSinal
const sinalRecebido = new Promise((resolve) => (avisarSinal = resolve))
const sair = async () => {
  if (saindo) return
  saindo = true
  avisarSinal()
  if (limpar) await limpar()
  process.exit(0)
}
process.on('SIGTERM', sair)
process.on('SIGINT', sair)

const i = process.argv.indexOf('--config')
const arquivo =
  i >= 0 ? process.argv[i + 1] : join(homedir(), '.config', 'mikoshi-executor', 'config.json')
const config = JSON.parse(readFileSync(arquivo, 'utf8'))
for (const campo of ['nome', 'vps', 'tokenArquivo', 'projetos'])
  if (!config[campo]) throw new Error(`configuração sem "${campo}"`)

const dirEstado = config.dirEstado ?? join(homedir(), '.local', 'state', 'mikoshi-executor')
const hora = () => new Date().toISOString()
// Um executor só por estado: a trava vem ANTES de qualquer transporte, para o segundo nem encostar na VPS nem no Incus. O código 3
// (e não 1) deixa o serviço distinguir "recusado por haver outro" de uma falha qualquer.
const trava = tomarTrava(dirEstado, {
  nome: config.nome,
  log: (m) => console.log(`${hora()} ${m}`)
})
if (!trava.ok) {
  console.error(`${hora()} executor "${config.nome}" não subiu: ${trava.motivo}`)
  process.exit(3)
}
process.on('exit', () => {
  try {
    trava.soltar()
  } catch {
    // já solta
  }
})

const executor = new Executor({
  config,
  vps: criarTransporteVps(config.vps),
  instancia: criarTransporteInstancia(config.incus ?? {}),
  dirEstado,
  log: (m) => console.log(`${new Date().toISOString()} ${m}`)
})

// A reconciliação pode demorar (ssh): o sinal a interrompe. Sem `limpar` ainda não há laços nem batimento nosso, então `sair` vai
// direto ao `process.exit(0)` e o `exit` solta a trava; o sinal nunca cai entre este trecho e o `limpar =` (tudo síncrono ali).
await Promise.race([
  executor
    .reconciliarAoSubir()
    .catch((e) =>
      console.log(
        `${new Date().toISOString()} reconciliação ao subir falhou: ${e.message} (segue; o ciclo reaprende)`
      )
    ),
  sinalRecebido
])
limpar = executor.iniciar()
console.log(`${new Date().toISOString()} executor "${config.nome}" no ar`)
