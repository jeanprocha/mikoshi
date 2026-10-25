#!/usr/bin/env node
/**
 * Confere UMA ficha de navegador (`docs/.IA/environment/navegador.json`): roda só o login dela — sem passo nenhum da Arquiteta —
 * e diz se a sessão abre. É para rodar sempre que uma ficha for escrita ou mudar (25/10, primeira prova de tela da REIN: a ficha
 * conferia o texto "Sair", que não existe na tela; o login tinha dado certo e só a prova mostrou que a FICHA estava errada).
 *
 *   node conferir-ficha-navegador.mjs <pasta-do-projeto> <login> [--apelido <x>] [--saida <pasta>]
 *   ex. na VPS:  node ~/mikoshi-ponte/conferir-ficha-navegador.mjs ~/projetos/rein suporte
 *
 * - `<pasta-do-projeto>`: a que tem `docs/.IA/environment/navegador.json`. `<login>`: o nome do login na ficha.
 * - `--apelido`: de onde vem o `~/acessos/<apelido>/segredos.env` (padrão: o nome da pasta do projeto). A senha é lida pelo
 *   `navegador.mjs`, nunca por este script, e nunca aparece na saída.
 * - `--saida`: onde ficam a foto e o resumo da conferência (padrão: `~/mikoshi-ponte/conferencias-de-ficha/<apelido>`).
 * - Saída 0 = a ficha entra; 1 = não entrou (ou a ficha/os segredos estão errados); 2 = uso errado.
 *
 * Usa as mesmas peças da `testar_na_tela` (`executarNaTela` → `navegador.mjs` → Chromium do Playwright), então precisa rodar onde o
 * Playwright está (a VPS). Acha `navegador.mjs` e o bundle ao lado deste arquivo, em `../ponte` ou em `~/mikoshi-ponte`.
 * Nunca roda contra um servidor sem a ficha declarar o host: a lista de hosts da ficha vale como sempre.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))

/** Onde moram `navegador.mjs` e `navegador.bundle.mjs`: NAVEGADOR_DIR, ao lado deste arquivo, `../ponte` ou `~/mikoshi-ponte`. */
export function acharPastaDoNavegador(candidatas = [process.env.NAVEGADOR_DIR, AQUI, join(AQUI, '..', 'ponte'), join(homedir(), 'mikoshi-ponte')]) {
  for (const c of candidatas) {
    if (c && existsSync(join(c, 'navegador.mjs')) && existsSync(join(c, 'navegador.bundle.mjs'))) return resolve(c)
  }
  return null
}

/**
 * Roda o login da ficha e devolve o veredito. `entrada.pastaDoNavegador` e `entrada.node` existem para o teste.
 * @returns {Promise<{ entra: boolean, veredito: string, detalhe: string, bloqueio?: string, pasta?: string, tela?: string, texto: string }>}
 */
export async function conferirFicha(entrada) {
  const { pastaDoProjeto, login } = entrada
  const apelido = entrada.apelido ?? basename(resolve(pastaDoProjeto))
  const pastaDoNavegador = entrada.pastaDoNavegador ?? acharPastaDoNavegador()
  if (!pastaDoNavegador) return { entra: false, veredito: 'NÃO CONFERIU', detalhe: 'não achei navegador.mjs e navegador.bundle.mjs (coloque este script ao lado deles, ou use NAVEGADOR_DIR)', texto: '' }
  const N = await import(pathToFileURL(join(pastaDoNavegador, 'navegador.bundle.mjs')).href)

  let config
  try {
    config = N.lerConfigNavegador(pastaDoProjeto)
  } catch (e) {
    return { entra: false, veredito: 'FICHA INVÁLIDA', detalhe: String(e.message ?? e), texto: '' }
  }
  if (!config) return { entra: false, veredito: 'SEM FICHA', detalhe: `não há ${N.ARQUIVO_NAVEGADOR} em ${N.caminhoDaConfigNavegador(pastaDoProjeto)}`, texto: '' }
  if (!config.logins[login]) {
    return { entra: false, veredito: 'LOGIN INEXISTENTE', detalhe: `a ficha não tem o login "${login}"; tem: ${Object.keys(config.logins).join(', ') || '(nenhum)'}`, texto: '' }
  }

  const saida = entrada.saida ?? join(homedir(), 'mikoshi-ponte', 'conferencias-de-ficha', apelido)
  mkdirSync(saida, { recursive: true })
  // Um passo só, `ler`: não muda nada no sistema e devolve o texto visível logo depois do login, que é o que o Jean precisa ver
  // para decidir se o `entrouQuando` está certo.
  const r = await N.executarNaTela({
    navegadorMjs: join(pastaDoNavegador, 'navegador.mjs'),
    pastaDaAtividade: saida,
    apelido,
    config,
    entrarComo: login,
    passos: [{ acao: 'ler' }],
    ...(entrada.node ? { node: entrada.node } : {}),
    ...(entrada.tetoMs ? { tetoMs: entrada.tetoMs } : {})
  })
  if (r.recusada) return { entra: false, veredito: 'NÃO CONFERIU', detalhe: r.texto, texto: r.texto }

  const passos = r.resultado?.passos ?? []
  const entrar = passos.find((p) => p.acao === 'entrar')
  const lido = passos.find((p) => p.fase === 'prova' && p.acao === 'ler')?.lido
  const entra = entrar?.estado === 'ok'
  const bloqueio = r.resultado?.bloqueio
  const falho = passos.find((p) => p.estado === 'falhou')
  return {
    entra,
    veredito: entra ? 'A FICHA ENTRA' : `A FICHA NÃO ENTRA${bloqueio ? ` (bloqueio: ${bloqueio})` : ''}`,
    detalhe: entra ? `a conferência entrouQuando passou${entrar?.ms ? ` em ${(entrar.ms / 1000).toFixed(1)} s` : ''}` : (falho?.detalhe ?? entrar?.detalhe ?? r.texto),
    ...(bloqueio ? { bloqueio } : {}),
    ...(r.pasta ? { pasta: r.pasta } : {}),
    ...(lido ? { tela: String(lido).replace(/\s+/g, ' ').trim().slice(0, 300) } : {}),
    texto: r.texto
  }
}

function uso() {
  console.error('uso: node conferir-ficha-navegador.mjs <pasta-do-projeto> <login> [--apelido <x>] [--saida <pasta>]')
  process.exit(2)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2)
  const valorDe = (flag) => {
    const i = args.indexOf(flag)
    if (i < 0) return undefined
    const v = args[i + 1]
    args.splice(i, 2)
    return v
  }
  const apelido = valorDe('--apelido')
  const saida = valorDe('--saida')
  const [pastaDoProjeto, login] = args
  if (!pastaDoProjeto || !login) uso()
  const r = await conferirFicha({ pastaDoProjeto: resolve(pastaDoProjeto), login, ...(apelido ? { apelido } : {}), ...(saida ? { saida: resolve(saida) } : {}) })
  console.log(`${r.veredito}`)
  console.log(`  ${r.detalhe}`)
  if (r.tela) console.log(`  tela depois do login: ${JSON.stringify(r.tela)}`)
  if (r.pasta) console.log(`  gravado em: ${r.pasta}`)
  // Sem `process.exit` um handle esquecido (o filho do navegador) poderia segurar o processo.
  process.exit(r.entra ? 0 : 1)
}
