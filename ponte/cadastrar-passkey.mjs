#!/usr/bin/env node
/**
 * `conversa.sh cadastrar-passkey` (docs/G9-CABINE.md §4 9.5, Fase 7b) — gera
 * o código de cadastro de uso único e imprime para o Jean digitar no
 * celular. Roda AO LADO da unidade `mikoshi-conversa` (não precisa dela no
 * ar: só escreve `~/mikoshi-conversa/cadastro.json`, o mesmo arquivo que o
 * processo da conversa lê fresco a cada `POST /auth/registrar/opcoes` — os
 * dois nunca precisam estar rodando ao mesmo tempo para isto funcionar,
 * mas a conversa PRECISA estar no ar para o celular conseguir usar o
 * código).
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Autenticacao } from './autenticacao.bundle.mjs'

const HOME = process.env.HOME || homedir()
const BASE = join(HOME, 'mikoshi-conversa')

const autenticacao = new Autenticacao({ baseDir: BASE, log: { write: () => {} } })

if (!autenticacao.estado().passkey) {
  console.error(
    `cadastrar-passkey: sem ${join(BASE, 'dominio.txt')} — crie o arquivo com o domínio da mesa antes de cadastrar uma passkey (veja ponte/LEIA-ME-MESA.md).`
  )
  process.exit(1)
}

const { codigo, expiraEmISO } = autenticacao.gerarCodigoCadastro()
console.log('')
console.log(`  código de cadastro: ${codigo}`)
console.log(`  validade: até ${expiraEmISO} (10 minutos, uso único)`)
console.log('')
console.log('  Abra a mesa no celular (ou no navegador), toque em "cadastrar passkey"')
console.log('  e digite este código quando pedido. A biometria do aparelho vira a senha.')
console.log('')
