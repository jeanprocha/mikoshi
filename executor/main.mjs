#!/usr/bin/env node
// A entrada do serviço: `node executor/main.mjs --config <arquivo.json>`. Lê a configuração, liga os transportes de verdade (ssh e
// incus) e roda os dois laços (ciclo de 2 s; batimento de 10 s) até o SIGTERM, que fecha limpo.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Executor } from './executor.mjs'
import { tomarTrava } from './trava.mjs'
import { criarTransporteInstancia, criarTransporteVps } from './transportes.mjs'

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

await executor
  .reconciliarAoSubir()
  .catch((e) =>
    console.log(
      `${new Date().toISOString()} reconciliação ao subir falhou: ${e.message} (segue; o ciclo reaprende)`
    )
  )
const parar = executor.iniciar()
console.log(`${new Date().toISOString()} executor "${config.nome}" no ar`)
let saindo = false
const sair = async () => {
  if (saindo) return
  saindo = true
  await (
    await parar
  )()
  process.exit(0)
}
process.on('SIGTERM', sair)
process.on('SIGINT', sair)
