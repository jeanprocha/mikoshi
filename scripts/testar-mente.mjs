#!/usr/bin/env node
/**
 * TESTE SECO de "uma mente" (docs/G9-CABINE.md §3 e Fase 7a, item 4 —
 * `src/main/sincronizarMente.ts`).
 *
 * Seco quer dizer: nenhum SSH, nenhuma VPS. O algoritmo de sincronização
 * (`sincronizar`) é simétrico — não sabe se está falando com disco local ou
 * com a VPS por SSH (`ladoRemoto`) — então o teste usa DOIS `ladoDiretorio`
 * locais, cada um numa pasta temporária, para provar a regra de conflito
 * sem depender de rede nenhuma. A mecânica do `ladoRemoto` (SSH/scp de
 * verdade) é provada ao vivo no relatório da etapa, mesmo padrão de
 * `cabine.ts`/`testar-cabine.mjs`.
 *
 * O que ele prova:
 *
 *  1. Arquivo que só existe de um lado é COPIADO para o outro.
 *  2. "Mais recente vence" no sentido A→B.
 *  3. "Mais recente vence" no sentido B→A (a regra é simétrica de verdade).
 *  4. Arquivo apagado de um lado NUNCA some do outro — e como não há
 *     controle de exclusão, ele volta a existir no lado onde foi apagado
 *     (consequência direta de "nunca deleta", documentada em
 *     `sincronizarMente.ts`, não um bug deste teste).
 *  5. Mtimes iguais (dentro da janela de empate) não copiam em nenhum
 *     sentido, e o empate é reportado.
 *
 * Rode com `npm run test:mente`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

function bundlar(entrada) {
  const dir = mkdtempSync(join(DIST_TESTE, 'mente-'))
  const outfile = join(dir, 'bundle.mjs')
  // G.15 (a): `sincronizarMente.ts` agora importa `ServicoSsh` (sshVps.ts,
  // que usa o pacote `ssh2`) — `ssh2` fica EXTERNO ao bundle porque tem
  // `require()` dinâmico interno (`lib/agent.js`, resolvendo `net` por
  // condição de runtime) que o shim de `require` do esbuild não sabe
  // resolver quando embutido no bundle. Externo, `ssh2` continua sendo
  // achado pela resolução normal do Node (`dist-teste/.../bundle.mjs` está
  // dentro do repo, então a busca sobe até `node_modules/ssh2`). Vem de
  // `EXTERNOS_DE_TESTE` agora (`scripts/lib/externos-de-teste.mjs`).
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    external: EXTERNOS_DE_TESTE
  })
  return outfile
}

const { sincronizar, ladoDiretorio } = await import(
  pathToFileURL(bundlar('src/main/sincronizarMente.ts')).href
)

let falhou = 0
async function verificar(nome, fn) {
  try {
    await fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}

function novaPasta() {
  return mkdtempSync(join(tmpdir(), 'mikoshi-mente-teste-'))
}

/** Escreve um arquivo (criando a pasta-mãe) com um mtime explícito (em ms) — para controlar "quem é mais recente" sem depender do relógio real. */
function escreverComMtime(caminho, conteudo, mtimeMs) {
  mkdirSync(join(caminho, '..'), { recursive: true })
  writeFileSync(caminho, conteudo, 'utf8')
  const segundos = mtimeMs / 1000
  utimesSync(caminho, segundos, segundos)
}

function novoLog() {
  const linhas = []
  return { linhas, log: { write: (evento, dados) => linhas.push({ evento, dados }) } }
}

const AGORA = Date.now()

// ---------------------------------------------------------------------- 1
await verificar('arquivo só de um lado é copiado para o outro', async () => {
  const dirA = novaPasta()
  const dirB = novaPasta()
  try {
    escreverComMtime(join(dirA, 'so-em-a.md'), 'conteúdo de A', AGORA)
    const { log } = novoLog()
    const r = await sincronizar(ladoDiretorio('A', dirA), ladoDiretorio('B', dirB), log)
    assert(r.copiadosParaB === 1, `esperava 1 cópia para B, veio ${r.copiadosParaB}`)
    assert(r.copiadosParaA === 0, `não deveria copiar nada para A, veio ${r.copiadosParaA}`)
    assert(
      readFileSync(join(dirB, 'so-em-a.md'), 'utf8') === 'conteúdo de A',
      'conteúdo não bateu em B'
    )
  } finally {
    rmSync(dirA, { recursive: true, force: true })
    rmSync(dirB, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------- 2
await verificar('mais recente vence: A mais novo sobrescreve B', async () => {
  const dirA = novaPasta()
  const dirB = novaPasta()
  try {
    escreverComMtime(join(dirA, 'perfil.md'), 'versão nova (A)', AGORA)
    escreverComMtime(join(dirB, 'perfil.md'), 'versão velha (B)', AGORA - 60_000)
    const r = await sincronizar(ladoDiretorio('A', dirA), ladoDiretorio('B', dirB))
    assert(r.copiadosParaB === 1, `esperava cópia para B, veio ${JSON.stringify(r)}`)
    assert(
      readFileSync(join(dirB, 'perfil.md'), 'utf8') === 'versão nova (A)',
      'B deveria ter recebido a versão de A'
    )
    assert(
      readFileSync(join(dirA, 'perfil.md'), 'utf8') === 'versão nova (A)',
      'A não deveria ter mudado'
    )
  } finally {
    rmSync(dirA, { recursive: true, force: true })
    rmSync(dirB, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------- 3
await verificar('mais recente vence: B mais novo sobrescreve A (o outro sentido)', async () => {
  const dirA = novaPasta()
  const dirB = novaPasta()
  try {
    escreverComMtime(join(dirA, 'perfil.md'), 'versão velha (A)', AGORA - 60_000)
    escreverComMtime(join(dirB, 'perfil.md'), 'versão nova (B)', AGORA)
    const r = await sincronizar(ladoDiretorio('A', dirA), ladoDiretorio('B', dirB))
    assert(r.copiadosParaA === 1, `esperava cópia para A, veio ${JSON.stringify(r)}`)
    assert(
      readFileSync(join(dirA, 'perfil.md'), 'utf8') === 'versão nova (B)',
      'A deveria ter recebido a versão de B'
    )
    assert(
      readFileSync(join(dirB, 'perfil.md'), 'utf8') === 'versão nova (B)',
      'B não deveria ter mudado'
    )
  } finally {
    rmSync(dirA, { recursive: true, force: true })
    rmSync(dirB, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------- 4
await verificar('apagar de um lado NÃO apaga do outro (só copia, nunca deleta)', async () => {
  const dirA = novaPasta()
  const dirB = novaPasta()
  try {
    // Primeiro os dois lados ficam iguais (uma sincronização normal).
    escreverComMtime(join(dirA, 'diario/2026-09-09.md'), 'o que aconteceu hoje', AGORA - 120_000)
    await sincronizar(ladoDiretorio('A', dirA), ladoDiretorio('B', dirB))
    assert(
      readFileSync(join(dirB, 'diario/2026-09-09.md'), 'utf8') === 'o que aconteceu hoje',
      'sincronização inicial falhou'
    )

    // Agora simula o Jean apagando o diário de um lado (ex.: limpando a pasta local).
    rmSync(join(dirA, 'diario/2026-09-09.md'), { force: true })
    const r = await sincronizar(ladoDiretorio('A', dirA), ladoDiretorio('B', dirB))

    // O lado que NÃO apagou continua com o arquivo — a garantia central do item.
    assert(
      readFileSync(join(dirB, 'diario/2026-09-09.md'), 'utf8') === 'o que aconteceu hoje',
      'B perdeu o arquivo depois que A apagou o dele — isto seria uma sincronização que DELETA, proibida pelo plano'
    )
    // Sem controle de exclusão, o lado que apagou recebe o arquivo de volta —
    // consequência aceita e documentada de "nunca deleta" (ver o comentário
    // de topo de sincronizarMente.ts), não uma falha deste teste.
    assert(
      readFileSync(join(dirA, 'diario/2026-09-09.md'), 'utf8') === 'o que aconteceu hoje',
      'A deveria ter recebido de volta o arquivo que ele mesmo apagou (comportamento aceito)'
    )
    assert(r.copiadosParaA === 1, `esperava a cópia de volta para A, veio ${JSON.stringify(r)}`)
  } finally {
    rmSync(dirA, { recursive: true, force: true })
    rmSync(dirB, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------- 5
await verificar(
  'mtimes iguais (empate): não copia em nenhum sentido, e registra o empate',
  async () => {
    const dirA = novaPasta()
    const dirB = novaPasta()
    try {
      escreverComMtime(join(dirA, 'persona.md'), 'texto A', AGORA)
      escreverComMtime(join(dirB, 'persona.md'), 'texto B', AGORA)
      const { linhas, log } = novoLog()
      const r = await sincronizar(ladoDiretorio('A', dirA), ladoDiretorio('B', dirB), log)
      assert(
        r.copiadosParaA === 0 && r.copiadosParaB === 0,
        `empate não deveria copiar nada, veio ${JSON.stringify(r)}`
      )
      assert(r.empates.includes('persona.md'), 'o empate deveria listar persona.md')
      assert(
        readFileSync(join(dirA, 'persona.md'), 'utf8') === 'texto A',
        'A não deveria ter mudado no empate'
      )
      assert(
        readFileSync(join(dirB, 'persona.md'), 'utf8') === 'texto B',
        'B não deveria ter mudado no empate'
      )
      assert(
        linhas.some((l) => l.evento === 'mente-conflito-empate'),
        'deveria ter logado mente-conflito-empate'
      )
    } finally {
      rmSync(dirA, { recursive: true, force: true })
      rmSync(dirB, { recursive: true, force: true })
    }
  }
)

rmSync(DIST_TESTE, { recursive: true, force: true })
console.log(
  falhou ? `\n${falhou} verificação(ões) falharam` : '\nOK: sincronização de mente íntegra'
)
process.exit(falhou ? 1 : 0)
