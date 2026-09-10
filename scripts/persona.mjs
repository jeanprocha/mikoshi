#!/usr/bin/env node
/**
 * O MIGRADOR DA PERSONA (2026-09-10).
 *
 * `src/main/persona.ts` semeia `~/Mikoshi/persona.md` a partir de
 * `ponte/persona.md` na primeira vez e NUNCA sobrescreve depois — o
 * contrato certo, porque o arquivo é do Jean (ver o comentário do topo de
 * persona.ts). O problema é que esse contrato não dá nenhum jeito de o
 * conteúdo NOVO da semente (uma seção que a 9.1 não tinha, por exemplo)
 * chegar ao vivo dele sem copiar e colar à mão — e isso já aconteceu três
 * vezes (## Quando falar, ## Backchannel, e a reescrita grande da
 * personalidade). Não escala: cada evolução da semente vira um "lembrar de
 * avisar o Jean para copiar isto".
 *
 * Este script resolve SÓ isso — nunca decide no lugar do Jean:
 *
 *   node scripts/persona.mjs --diff             mostra o que mudaria, NADA escreve
 *   node scripts/persona.mjs --aplicar           acrescenta ao vivo as seções que faltam
 *   node scripts/persona.mjs --aplicar --secao "<título>"   só uma seção
 *
 * (rode com `npm run persona -- --diff`, etc. — o `--` é o npm repassando
 * os argumentos, não parte do comando.)
 *
 * ## As quatro regras do `--aplicar`, e por que elas não têm exceção
 *
 *   1. Só ACRESCENTA seção que não existe no vivo (por título). Uma seção
 *      que existe nos dois com texto diferente é EDIÇÃO DO JEAN — ele pode
 *      ter reescrito por conta própria, com a mesma seção que a semente
 *      também tem. `--aplicar` nunca toca nela; ela só aparece no `--diff`,
 *      com aviso de que a decisão é dele.
 *   2. Sempre no FIM do arquivo, na ordem em que a semente as lista. Nunca
 *      reordena o que já está lá.
 *   3. Nunca apaga nada. O texto do vivo antes do `--aplicar` é um prefixo
 *      byte a byte do texto depois.
 *   4. Faz backup do vivo ANTES de escrever (reusa `Lixeira`, a mesma cópia
 *      de segurança que outras ferramentas da Mikoshi já usam — ver
 *      `src/main/lixeira.ts` — em vez de inventar uma segunda forma de
 *      guardar cópia).
 *
 * Vivo vazio ou ausente não é "zero seções para acrescentar": é o caso que
 * `carregarPersona` (persona.ts) já resolve — semear o arquivo inteiro. Este
 * script reusa essa função em vez de reimplementar semeadura seção por
 * seção (que daria o mesmo resultado, mas por um caminho diferente do que
 * o app usa todo santo turno — duas implementações do mesmo caso é
 * exatamente o tipo de coisa que gera divergência silenciosa).
 *
 * ## Como lê o TypeScript sem subir o Electron
 *
 * Mesmo truque de `scripts/testar-persona.mjs`: `src/main/persona.ts` e
 * `src/main/lixeira.ts` não dependem de Electron (só `fs`/`fs/promises`/
 * `path`), então dá para bundlar com esbuild e importar o bundle — código de
 * produção de verdade, não uma reimplementação paralela.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { dirname, join } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const NOME_ARQUIVO = 'persona.md'

/** Bundla um .ts do main num .mjs isolado — mesma função de testar-persona.mjs. */
function bundlar(entradaAbsoluta) {
  const distTeste = join(RAIZ, 'dist-teste')
  mkdirSync(distTeste, { recursive: true })
  const dir = mkdtempSync(join(distTeste, 'persona-migrador-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entradaAbsoluta],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile
  })
  return outfile
}

const { carregarPersona, secaoDaPersona, titulosDeSecoes } = await import(
  pathToFileURL(bundlar(join(RAIZ, 'src/main/persona.ts'))).href
)
const { Lixeira } = await import(pathToFileURL(bundlar(join(RAIZ, 'src/main/lixeira.ts'))).href)

/**
 * Todas as seções de um texto, na ordem em que aparecem, com o corpo já
 * recortado (`secaoDaPersona` — a mesma marcação de sempre, nunca uma
 * segunda regra sobre onde uma seção termina).
 */
export function listarSecoes(texto) {
  return titulosDeSecoes(texto).map((titulo) => ({
    titulo,
    corpo: secaoDaPersona(texto, titulo)
  }))
}

/**
 * Compara a semente com o vivo, seção por seção da semente (nesta ordem —
 * é a ordem que `--aplicar` respeita ao acrescentar). Três estados:
 *
 *   'nova'      — a semente tem, o vivo não tem nenhuma seção com este título.
 *   'igual'     — os dois têm, e o corpo bate (comparado já sem espaço nas
 *                 pontas — uma linha em branco a mais no fim não é diferença).
 *   'diferente' — os dois têm, mas o texto diverge: EDIÇÃO DO JEAN.
 */
export function compararComVivo(sementeTexto, vivoTexto) {
  const secoesSemente = listarSecoes(sementeTexto)
  const titulosVivo = new Set(titulosDeSecoes(vivoTexto).map((t) => t.toLowerCase()))
  return secoesSemente.map(({ titulo, corpo }) => {
    if (!titulosVivo.has(titulo.toLowerCase())) {
      return { titulo, status: 'nova', sementeCorpo: corpo, vivoCorpo: '' }
    }
    const vivoCorpo = secaoDaPersona(vivoTexto, titulo)
    return {
      titulo,
      status: vivoCorpo.trim() === corpo.trim() ? 'igual' : 'diferente',
      sementeCorpo: corpo,
      vivoCorpo
    }
  })
}

/**
 * Monta o texto novo do vivo: o texto de hoje, byte a byte, seguido das
 * seções 'nova' da comparação (na ordem da semente), cada uma formatada
 * como "## Título\n\ncorpo\n". `filtroSecao`, se vier, restringe a UMA
 * seção (comparação exata de título, sem diferenciar maiúscula/minúscula);
 * se o título não existir ou não estiver marcada 'nova', nada é acrescentado.
 *
 * Nunca toca em 'igual' nem em 'diferente' — só olha para 'nova'.
 */
export function montarTextoComSecoesNovas(vivoTexto, comparacao, filtroSecao) {
  const alvo = filtroSecao?.trim().toLowerCase()
  const novas = comparacao.filter((s) => {
    if (s.status !== 'nova') return false
    if (alvo === undefined) return true
    return s.titulo.trim().toLowerCase() === alvo
  })
  if (novas.length === 0) return { novoTexto: vivoTexto, aplicadas: [] }

  // Só ACRESCENTA: `novoTexto` começa, byte a byte, com `vivoTexto` — nunca
  // um `replace`/`trim` no que já estava lá, nem para "arrumar" espaço em
  // branco no fim. O separador só ENTRA depois do que já existe.
  const separador = vivoTexto.endsWith('\n') ? '\n' : '\n\n'
  const blocos = novas.map((s) => `## ${s.titulo}\n\n${s.sementeCorpo}\n`)
  const novoTexto = vivoTexto + separador + blocos.join('\n')
  return { novoTexto, aplicadas: novas.map((s) => s.titulo) }
}

/**
 * `--diff`: só LÊ. Devolve a comparação, ou um marcador de que o vivo
 * ainda não existe (ou está vazio) — nesse caso não há "diferença" para
 * mostrar, o caso é semeadura inteira, e quem decide rodar `--aplicar`
 * para isso é o Jean.
 */
export function diffPersona(vivoDir, sementeDir) {
  const vivoPath = join(vivoDir, NOME_ARQUIVO)
  const sementeTexto = readFileSync(join(sementeDir, NOME_ARQUIVO), 'utf8')
  if (!existsSync(vivoPath)) return { semVivo: true, sementeTexto }
  const vivoTexto = readFileSync(vivoPath, 'utf8')
  if (!vivoTexto.trim()) return { vivoVazio: true, sementeTexto }
  return { comparacao: compararComVivo(sementeTexto, vivoTexto), sementeTexto, vivoTexto }
}

/**
 * `--aplicar`: escreve. Vivo ausente ou vazio cai na semeadura de sempre
 * (`carregarPersona`) — mesmo caminho que o app usa, não uma segunda
 * implementação. Caso contrário, faz backup do vivo (via `Lixeira`, ANTES
 * de qualquer escrita) e só então acrescenta as seções novas.
 */
export function aplicarPersona(vivoDir, sementeDir, filtroSecao, log) {
  const vivoPath = join(vivoDir, NOME_ARQUIVO)
  const sementeTexto = readFileSync(join(sementeDir, NOME_ARQUIVO), 'utf8')

  if (!existsSync(vivoPath) || !readFileSync(vivoPath, 'utf8').trim()) {
    const texto = carregarPersona(vivoDir, sementeDir, log)
    return { modo: 'semeadura', texto, aplicadas: [] }
  }

  const vivoTexto = readFileSync(vivoPath, 'utf8')
  const comparacao = compararComVivo(sementeTexto, vivoTexto)
  const { novoTexto, aplicadas } = montarTextoComSecoesNovas(vivoTexto, comparacao, filtroSecao)

  if (aplicadas.length === 0) return { modo: 'nada-a-fazer', aplicadas: [] }

  // Backup ANTES de escrever — se a cópia falhar, a escrita não acontece.
  const lixeira = new Lixeira(join(vivoDir, 'backup'))
  const copia = lixeira.guardar(vivoPath, 'persona-migrador')

  writeFileSync(vivoPath, novoTexto, 'utf8')
  return { modo: 'aplicado', aplicadas, backup: copia?.copia ?? null }
}

// ------------------------------------------------------------- apresentação

const cinza = (t) => `\x1b[90m${t}\x1b[0m`
const forte = (t) => `\x1b[1m${t}\x1b[0m`
const amarelo = (t) => `\x1b[33m${t}\x1b[0m`
const verde = (t) => `\x1b[32m${t}\x1b[0m`
const vermelho = (t) => `\x1b[31m${t}\x1b[0m`

/**
 * Diff de linhas por LCS (programação dinâmica) — não puxa dependência
 * nova nem chama o `diff` do sistema (que nem sempre está no PATH no
 * PowerShell do Jean; `contar-instrucoes.mjs` pode porque só roda contra a
 * VPS, via ssh, ambiente onde `diff` é garantido). As seções da persona são
 * curtas (uma dúzia de linhas), então O(n·m) não pesa.
 */
function diffLinhas(vivo, semente) {
  const A = vivo.split('\n')
  const B = semente.split('\n')
  const n = A.length
  const m = B.length
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const linhas = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      linhas.push({ tipo: '=', texto: A[i] })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      linhas.push({ tipo: '-', texto: A[i] })
      i++
    } else {
      linhas.push({ tipo: '+', texto: B[j] })
      j++
    }
  }
  while (i < n) {
    linhas.push({ tipo: '-', texto: A[i] })
    i++
  }
  while (j < m) {
    linhas.push({ tipo: '+', texto: B[j] })
    j++
  }
  return linhas
}

/** Formata o resultado de `diffPersona` em texto legível, em português. */
export function formatarDiff({ semVivo, vivoVazio, comparacao }, vivoPath, sementePath) {
  const linhas = []
  linhas.push('')
  linhas.push(forte('persona: semente x vivo'))
  linhas.push(cinza(`  semente: ${sementePath}`))
  linhas.push(cinza(`  vivo:    ${vivoPath}`))
  linhas.push('')

  if (semVivo || vivoVazio) {
    linhas.push(
      amarelo(
        semVivo
          ? '  o arquivo vivo ainda não existe — não há divergência a mostrar.'
          : '  o arquivo vivo existe mas está vazio — não há divergência a mostrar.'
      )
    )
    linhas.push(cinza('  `--aplicar` semeia o arquivo inteiro a partir da semente (mesmo caminho de sempre).'))
    linhas.push('')
    return linhas.join('\n')
  }

  let novas = 0
  let diferentes = 0
  let iguais = 0
  for (const s of comparacao) {
    if (s.status === 'nova') {
      novas++
      linhas.push(`  ${verde('[nova]     ')} ${s.titulo}`)
    } else if (s.status === 'igual') {
      iguais++
      linhas.push(cinza(`  [igual]     ${s.titulo}`))
    } else {
      diferentes++
      linhas.push(amarelo(`  [diferente] ${s.titulo}`))
      linhas.push(
        cinza('               edição do Jean — os dois têm esta seção, mas o texto diverge; a')
      )
      linhas.push(
        cinza('               decisão de qual fica é dele. `--aplicar` nunca toca aqui.')
      )
      for (const l of diffLinhas(s.vivoCorpo, s.sementeCorpo)) {
        if (l.tipo === '-') linhas.push('    ' + vermelho('- ' + l.texto))
        else if (l.tipo === '+') linhas.push('    ' + verde('+ ' + l.texto))
        else linhas.push('    ' + cinza('  ' + l.texto))
      }
    }
    linhas.push('')
  }

  linhas.push(forte(`  ${novas} nova(s) · ${diferentes} diferente(s) · ${iguais} igual(is)`))
  if (novas > 0) {
    linhas.push(cinza('  `npm run persona -- --aplicar` acrescenta as novas ao fim do vivo, sem tocar no resto.'))
  }
  linhas.push('')
  return linhas.join('\n')
}

// ---------------------------------------------------------------------- CLI

function analisarArgv(argv) {
  const secaoIdx = argv.indexOf('--secao')
  const secao = secaoIdx >= 0 ? argv[secaoIdx + 1] : undefined
  return {
    diff: argv.includes('--diff'),
    aplicar: argv.includes('--aplicar'),
    secao
  }
}

async function main() {
  const { diff, aplicar, secao } = analisarArgv(process.argv.slice(2))
  const vivoDir = join(homedir(), 'Mikoshi')
  const sementeDir = join(RAIZ, 'ponte')

  if (!diff && !aplicar) {
    console.log(
      '\nuso: node scripts/persona.mjs --diff | --aplicar [--secao "<título>"]\n' +
        '(rode via `npm run persona -- --diff`, etc.)\n'
    )
    return
  }

  if (diff) {
    const resultado = diffPersona(vivoDir, sementeDir)
    console.log(formatarDiff(resultado, join(vivoDir, NOME_ARQUIVO), join(sementeDir, NOME_ARQUIVO)))
    return
  }

  const resultado = aplicarPersona(vivoDir, sementeDir, secao)
  if (resultado.modo === 'semeadura') {
    console.log(forte('\npersona: vivo ausente ou vazio — semeado a partir de ponte/persona.md.'))
    console.log(cinza(`  ${join(vivoDir, NOME_ARQUIVO)}\n`))
  } else if (resultado.modo === 'nada-a-fazer') {
    const alvo = secao ? ` para a seção "${secao}"` : ''
    console.log(amarelo(`\nnada a aplicar${alvo} — já está tudo lá, ou o título não bate com nenhuma seção nova.\n`))
  } else {
    console.log(forte(`\npersona: ${resultado.aplicadas.length} seção(ões) acrescentada(s) ao vivo`))
    for (const t of resultado.aplicadas) console.log(`  + ${t}`)
    if (resultado.backup) console.log(cinza(`\n  backup antes de escrever: ${resultado.backup}`))
    console.log('')
  }
}

// Só roda o CLI quando este arquivo É o ponto de entrada — nunca quando é
// importado (por `scripts/testar-persona-migrador.mjs`, por exemplo), do
// mesmo jeito que `contar-instrucoes.mjs` faz para o `--diff-vps`.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main()
}
