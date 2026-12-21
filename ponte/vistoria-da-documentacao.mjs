#!/usr/bin/env node
/**
 * A VISTORIA SEMANAL da documentação (21/12/2026): percorre os projetos da Mikoshi e, em cada um que ligou a chave `documentacaoPorPassada`,
 * pede a `varredura` da passada de documentação (`ponte/passada-de-documentacao.mjs`): todas as páginas conferidas contra o código, por lotes.
 *
 * Por que existe: a passada comum só olha o que a mudança tocou e o que ela cita; a página que ninguém cita apodrece calada (a auditoria de
 * 15/12 achou 90 afirmações erradas ou velhas em 585). Quem dispara é `mikoshi-vistoria-da-documentacao.timer` (domingo 04:00, `--aplicar`).
 *
 * Um projeto por vez (cada varredura é cara e paralelizar só faria os projetos disputarem o limite de uso do modelo). A falha de um projeto
 * nunca derruba os outros: vai para o resumo e a saída sai 1 no fim. Sem `--aplicar` é ENSAIO: só lista o que faria, sem abrir sessão nem
 * gravar nada.
 *
 *   node vistoria-da-documentacao.mjs [--aplicar] [--home <pasta>] [--teto-usd <N>]
 * Uma linha JSON no fim. Saída 0 se deu certo (ou ensaio), 1 se algum projeto falhou, 2 se faltou ou sobrou argumento.
 *
 * Importar este arquivo não faz nada (o implantador faz `import()` de verdade); o principal só roda quando ele é executado direto, e tudo o
 * que toca a máquina entra por `deps` para a suíte (`scripts/testar-vistoria-da-documentacao.mjs`) provar a regra sem modelo.
 */
import { readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { caminhoDosProjetos } from './chave-da-sessao.mjs'

/** `--aplicar`, `--home <pasta>` e `--teto-usd <N>`. Argumento torto devolve `erro` e nada roda. */
export function lerArgumentos(argv, env = process.env) {
  const r = { aplicar: false, home: env.MIKOSHI_HOME || homedir(), tetoUsd: undefined }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--aplicar') r.aplicar = true
    else if (a === '--home' || a === '--teto-usd') {
      const v = argv[++i]
      if (v === undefined) return { erro: `${a}: falta o valor` }
      if (a === '--home') r.home = v
      else if (Number(v) > 0) r.tetoUsd = Number(v)
      else return { erro: '--teto-usd: diga um valor em dólares maior que zero' }
    } else return { erro: `argumento desconhecido: ${a.slice(0, 40)}` }
  }
  return r
}

/** Os projetos de `projetos.json` (a mesma leitura do conector e das tasks): `[{ apelido, pasta }]`. Arquivo ausente ou ruim = nenhum. */
export function projetosDaPlataforma(home) {
  try {
    const lista = JSON.parse(readFileSync(caminhoDosProjetos(home), 'utf8'))
    return (Array.isArray(lista) ? lista : [])
      .filter((p) => p && typeof p.apelido === 'string' && p.apelido)
      .map((p) => ({ apelido: p.apelido, pasta: typeof p.pasta === 'string' ? p.pasta : null }))
  } catch {
    return []
  }
}

/**
 * O ciclo. `deps`: `projetos(home)`, `ligada(home, apelido, pasta)`, `varrer({ home, apelido, tetoUsd })` (async) e `escrever(linha)`.
 * Devolve `{ ok, aplicado, projetos: [{ apelido, ligada, ...resultado }] }`. Sem `aplicar`, `varrer` nunca é chamada.
 */
export async function rodarVistoriaSemanal({ home, aplicar = false, tetoUsd }, deps) {
  const saida = { ok: true, aplicado: aplicar, projetos: [] }
  for (const p of deps.projetos(home)) {
    let ligada = false
    try {
      ligada = deps.ligada(home, p.apelido, p.pasta) === true
    } catch {
      ligada = false
    }
    if (!ligada) continue
    if (!aplicar) {
      saida.projetos.push({ apelido: p.apelido, faria: 'varredura' })
      continue
    }
    try {
      const r = await deps.varrer({ home, apelido: p.apelido, ...(tetoUsd ? { tetoUsd } : {}) })
      const ok = r?.ok !== false
      if (!ok) saida.ok = false
      saida.projetos.push({
        apelido: p.apelido,
        ok,
        ...(r?.ocupada ? { ocupada: true } : {}),
        custoUsd: r?.custoUsd ?? 0,
        resumos: r?.resumos ?? [],
        ...(r?.erro ? { erro: String(r.erro).slice(0, 300) } : {})
      })
    } catch (e) {
      saida.ok = false
      saida.projetos.push({
        apelido: p.apelido,
        ok: false,
        erro: String(e?.message ?? e).slice(0, 300)
      })
    }
  }
  return saida
}

/** As dependências de verdade. A passada (e o SDK dela) só é carregada ao aplicar: o ensaio não precisa dela além da chave. */
async function depsReais() {
  const passada = await import('./passada-de-documentacao.mjs')
  return {
    projetos: projetosDaPlataforma,
    ligada: (home, apelido, pasta) => passada.documentacaoPorPassada(home, apelido, pasta),
    varrer: (a) => passada.vistoria(a)
  }
}

async function principal() {
  const o = lerArgumentos(process.argv.slice(2))
  if (o.erro) {
    console.log(JSON.stringify({ ok: false, erro: o.erro }))
    process.exit(2)
  }
  const r = await rodarVistoriaSemanal(o, await depsReais())
  console.log(JSON.stringify(r))
  process.exit(r.ok ? 0 : 1)
}

let rodandoDireto = false
try {
  rodandoDireto =
    Boolean(process.argv[1]) &&
    import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
} catch {
  /* sem argv[1]: é importação */
}
if (rodandoDireto)
  principal().catch((e) => {
    console.log(JSON.stringify({ ok: false, erro: String(e?.message ?? e).slice(0, 300) }))
    process.exit(1)
  })
