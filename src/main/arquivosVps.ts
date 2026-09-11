/**
 * G.13 (docs/G13-PALCO-NO-USO-REAL.md, item 9) — arquivos da VPS, só-leitura,
 * pela aba VPS do painel da esquerda: navegar `~/projetos/<apelido>` e abrir
 * um `.md`/código.
 *
 * Mesmo desenho de `historicoProjeto.ts` (G.12.2): a parte que decide — o que
 * é caminho válido, como montar o script remoto, como interpretar a saída —
 * é FUNÇÃO PURA, sem `fs` nem `child_process`, para `testar-arquivos-vps.mjs`
 * bundlar e testar sem SSH. `listarVps`/`lerArquivoVps`, no fim do arquivo, são
 * a única parte que faz a ida por SSH — mesmo padrão de `ProjetosService`
 * (`execFileAsync('ssh', ['-o', 'BatchMode=yes', host, script], ...)`).
 *
 * A régua de segurança (item 9 do plano, "decisões tomadas sem o Jean"): só
 * leitura, só sob `/home/jean` (inclusive a própria pasta), nunca `.ssh`,
 * `.gnupg`, chave nem token — mesmo que o Jean peça, o caminho nunca chega a
 * virar comando remoto. `.env` de projeto passa — é config dele, na tela dele.
 */
import { execFile } from 'child_process'
import { promisify } from 'util'
import type { EntradaVps } from '../shared/types'
import { categoriaDoDocumento, nomeDoCaminho, tetoDoDocumento } from '../shared/documentos'
import type { Projeto } from './projetos'

const execFileAsync = promisify(execFile)
const SSH_TIMEOUT_MS = 10_000
const MAX_BUFFER = 20 * 1024 * 1024

/** Raiz permitida — inclusive ela mesma (listar `/home/jean` é válido). */
const RAIZ = '/home/jean'

/** Segmentos que nunca podem aparecer em NENHUMA posição do caminho. */
const SEGMENTOS_BLOQUEADOS = new Set(['.ssh', '.gnupg'])

/** Nome de arquivo (o último segmento) que nunca pode ser lido nem listado dentro dele — chave, certificado ou token. */
const REGEX_NOME_BLOQUEADO = /^id_|\.pem$|\.key$|\.p12$|token/i

/**
 * Link simbólico: `caminhoVpsValido` olha o TEXTO do caminho, e `find`/`head`
 * seguiriam um link inocente dentro de `/home/jean` até onde ele aponta (uma
 * chave em `.ssh`, `/etc`). Por isso os dois scripts resolvem o caminho real
 * na VPS primeiro (`realpath -e`), recusam lá mesmo o que cair fora de
 * `/home/jean`, e devolvem esse caminho real na primeira linha — o Node o
 * valida de novo pela mesma régua antes de mostrar qualquer coisa.
 */
const MARCA_REAL = '#--MIKOSHI-VPS-REAL--#'

function scriptResolverReal(citado: string): string {
  return [
    `r=$(realpath -e -- ${citado} 2>/dev/null) || { echo '${MARCA_REAL}'; exit 0; }`,
    `echo '${MARCA_REAL}'"$r"`,
    `case "$r" in ${RAIZ}|${RAIZ}/*) ;; *) exit 0 ;; esac`
  ].join('\n')
}

/** Separa a linha do caminho real (ver `scriptResolverReal`) do resto da saída. `real` vazio = não existe. */
export function separarReal(saida: string): { real: string; resto: string } {
  const idx = saida.indexOf(MARCA_REAL)
  if (idx === -1) return { real: '', resto: saida }
  const fimLinha = saida.indexOf('\n', idx)
  const linha = fimLinha === -1 ? saida.slice(idx) : saida.slice(idx, fimLinha)
  return {
    real: linha.slice(MARCA_REAL.length).trim(),
    resto: fimLinha === -1 ? '' : saida.slice(fimLinha + 1)
  }
}

/**
 * `c` é um caminho absoluto POSIX válido para a VPS: dentro de `/home/jean`
 * (inclusive ele), sem `..`/`.` como segmento, sem `\0`/`\n` (nada que
 * confunda o shell remoto ou escape do `find`/`head` de uma linha), sem
 * `.ssh`/`.gnupg` em nenhum segmento, e cujo NOME (último segmento) não bata
 * com `REGEX_NOME_BLOQUEADO`.
 *
 * Chamada antes de QUALQUER caminho entrar num script remoto — a mesma régua
 * de `apelidoValido`/`slugValido` em historicoProjeto.ts: nada de texto cru
 * (aqui, vindo da UI) dentro do shell sem passar por aqui primeiro.
 */
export function caminhoVpsValido(c: string): boolean {
  if (typeof c !== 'string' || c.length === 0) return false
  if (c.includes('\0') || c.includes('\n')) return false
  if (!c.startsWith('/')) return false
  if (c !== RAIZ && !c.startsWith(`${RAIZ}/`)) return false

  const segmentos = c.split('/').filter(Boolean)
  for (const seg of segmentos) {
    if (seg === '.' || seg === '..') return false
    if (SEGMENTOS_BLOQUEADOS.has(seg)) return false
  }
  const nome = segmentos[segmentos.length - 1] ?? ''
  if (REGEX_NOME_BLOQUEADO.test(nome)) return false
  return true
}

/** Um NOME de entrada (não o caminho inteiro) bloqueado pela mesma régua — usado para esconder entradas de uma listagem. */
function nomeDeEntradaBloqueado(nome: string): boolean {
  return SEGMENTOS_BLOQUEADOS.has(nome) || REGEX_NOME_BLOQUEADO.test(nome)
}

/** 'texto' com aspa simples embutida -> 'antes'\''depois' (padrão POSIX). Igual ao de projetos.ts/trabalho.ts. */
function escaparAspaSimples(texto: string): string {
  return texto.replace(/'/g, `'\\''`)
}

/** Aspas simples em volta do caminho — nunca interpolado cru no shell remoto. */
function citarCaminhoVps(caminho: string): string {
  return `'${escaparAspaSimples(caminho)}'`
}

// --- Listar ---

/**
 * Monta o script de listagem (GNU find, como a VPS tem): uma linha por
 * entrada, `tipo\ttamanho\tdata\tnome`. `%y` é a letra do tipo (`d`
 * diretório, `f` arquivo regular, `l` link — o resto vira 'arquivo' na
 * interpretação); `%TY-%Tm-%TdT%TH:%TM` é a data de modificação, já no
 * formato que `EntradaVps.modificadoEm` usa.
 */
export function construirScriptListagem(caminho: string): string {
  if (!caminhoVpsValido(caminho)) throw new Error(`caminho VPS inválido: "${caminho}"`)
  return `${scriptResolverReal(citarCaminhoVps(caminho))}
find "$r" -mindepth 1 -maxdepth 1 -printf '%y\t%s\t%TY-%Tm-%TdT%TH:%TM\t%f\n'`
}

/**
 * Desfaz `construirScriptListagem`: ordena pastas primeiro e depois por nome,
 * e esconde as entradas que `caminhoVpsValido` recusaria (`.ssh`, `.gnupg`,
 * chave/token) — a régua de segurança vale também para o que aparece na
 * árvore, não só para o que pode ser aberto.
 */
export function interpretarListagem(saida: string): EntradaVps[] {
  const entradas: EntradaVps[] = []
  for (const linha of saida.split('\n')) {
    if (!linha.trim()) continue
    const [tipoBruto, tamanhoBruto, modificadoEm, ...resto] = linha.split('\t')
    const nome = resto.join('\t').trim()
    if (!nome || nomeDeEntradaBloqueado(nome)) continue
    const tipo: EntradaVps['tipo'] =
      tipoBruto === 'd' ? 'pasta' : tipoBruto === 'l' ? 'link' : 'arquivo'
    const tamanho = Number(tamanhoBruto)
    entradas.push({
      nome,
      tipo,
      tamanho: Number.isFinite(tamanho) ? tamanho : 0,
      modificadoEm: modificadoEm ?? ''
    })
  }
  entradas.sort((a, b) => {
    if (a.tipo === 'pasta' && b.tipo !== 'pasta') return -1
    if (a.tipo !== 'pasta' && b.tipo === 'pasta') return 1
    return a.nome.localeCompare(b.nome)
  })
  return entradas
}

// --- Ler ---

/** Teto de leitura: 512 KB — o suficiente para qualquer doc ou código de verdade, sem arriscar travar a UI com um arquivo gigante. */
export const TETO_LEITURA_VPS = 512 * 1024

/** Quantos bytes olhar à procura de um NUL (detecção de binário) — não vale a pena baixar o arquivo inteiro só para isto. */
const AMOSTRA_BINARIO = 8192

const MARCA_CONTEUDO = '#--MIKOSHI-VPS-CONTEUDO--#'

/**
 * Monta o script de leitura: tamanho de verdade (`stat -c %s`, do arquivo
 * INTEIRO — é o que diz `truncado`) e o conteúdo em base64 até `teto`
 * (`head -c | base64 -w0`, uma linha só, sobrevive a qualquer byte).
 * Decodificar e checar binário é trabalho do Node (`interpretarLeitura`).
 */
export function construirScriptLeitura(caminho: string, teto = TETO_LEITURA_VPS): string {
  if (!caminhoVpsValido(caminho)) throw new Error(`caminho VPS inválido: "${caminho}"`)
  const c = citarCaminhoVps(caminho)
  return `${scriptResolverReal(c)}
stat -c %s -- "$r" 2>/dev/null && echo '${MARCA_CONTEUDO}' && head -c ${teto} -- "$r" 2>/dev/null | base64 -w0`
}

export type LeituraVps = {
  tamanho: number
  conteudo: string | null
  truncado: boolean
  binario: boolean
}

/**
 * Desfaz `construirScriptLeitura`. Sem a marca (arquivo não existe, `stat`
 * falhou) devolve tamanho zero e `conteudo: null` — o chamador decide se isso
 * é "arquivo não encontrado" (mesmo padrão de `interpretarSaidaLeituraAtividade`
 * em historicoProjeto.ts, que também nunca lança).
 */
export function interpretarLeitura(saida: string, teto = TETO_LEITURA_VPS): LeituraVps {
  const idx = saida.indexOf(MARCA_CONTEUDO)
  if (idx === -1) return { tamanho: 0, conteudo: null, truncado: false, binario: false }

  const tamanho = Number(saida.slice(0, idx).trim())
  const tamanhoOk = Number.isFinite(tamanho) ? tamanho : 0
  const base64 = saida.slice(idx + MARCA_CONTEUDO.length).trim()
  const buffer = Buffer.from(base64, 'base64')
  const binario = buffer.subarray(0, AMOSTRA_BINARIO).includes(0)
  const truncado = tamanhoOk > teto

  return {
    tamanho: tamanhoOk,
    conteudo: binario ? null : buffer.toString('utf8'),
    truncado,
    binario
  }
}

// --- Ler documento (G.13 §8, docs/G13-PALCO-NO-USO-REAL.md §8) ---
// A aba de documento do card MIKOSHI: mesma validação/resolução de caminho
// real acima, mas o teto depende da CATEGORIA (texto 2 MB, binário 20 MB —
// `shared/documentos.ts`), e o tamanho é consultado ANTES de transferir —
// "grande demais" nunca manda o conteúdo, só o tamanho.

const MAX_BUFFER_DOCUMENTO = 32 * 1024 * 1024

const MARCA_TAMANHO_DOC = '#--MIKOSHI-VPS-DOC-TAMANHO--#'
const MARCA_CONTEUDO_DOC = '#--MIKOSHI-VPS-DOC-CONTEUDO--#'

/**
 * A parte do script que roda DEPOIS de `$r` já resolvido e validado por
 * `scriptResolverReal` (dentro de `construirScriptLeituraDocumento`, abaixo)
 * — separada só para `scripts/testar-documentos.mjs` rodar num `sh` de
 * verdade sem precisar de um `/home/jean` real no disco (o caso 21 de
 * `testar-memoria-trabalho.mjs` conseguia isso com `$HOME`, mas os scripts
 * desta VPS citam o caminho já resolvido, literal, não uma variável — não
 * dá para redirecionar por env var). Esta função não valida caminho nenhum:
 * é responsabilidade de quem chama (`construirScriptLeituraDocumento`, ou o
 * teste, com um `$r` de laboratório) garantir que `"$r"` é seguro.
 *
 * `stat` primeiro, sempre — só faz o `base64` (que pode ser um arquivo
 * binário de até 20 MB) quando o tamanho já visto cabe no `teto`. Mesmo
 * cuidado de `historicoProjeto.ts#construirScriptDocumentosAtividade`
 * (commit `e97396a`): o `ssh` devolve o código de saída do ÚLTIMO comando, e
 * um `stat`/`base64` que falhasse sem `|| true`/sem `if` guardando-o jogaria
 * fora tudo que já tinha sido lido antes (`execFile` rejeita em qualquer
 * saída != 0). Aqui o `if` cuida disso sozinho: sem `else`, uma condição
 * falsa também sai 0 — não precisa de `|| true` extra.
 */
export function construirCorpoLeituraDocumento(teto: number): string {
  return `t=$(stat -c %s -- "$r" 2>/dev/null) || t=-1
echo '${MARCA_TAMANHO_DOC}'"$t"
if [ "$t" -ge 0 ] && [ "$t" -le ${teto} ]; then
  echo '${MARCA_CONTEUDO_DOC}'
  base64 -w0 -- "$r" 2>/dev/null || true
fi`
}

export function construirScriptLeituraDocumento(caminho: string, teto: number): string {
  if (!caminhoVpsValido(caminho)) throw new Error(`caminho VPS inválido: "${caminho}"`)
  const c = citarCaminhoVps(caminho)
  return `${scriptResolverReal(c)}
${construirCorpoLeituraDocumento(teto)}`
}

export type LeituraDocumentoVps = {
  /** -1: `stat` falhou (arquivo sumiu entre o `realpath` e o `stat`, ou sem permissão) — nunca o tamanho de um arquivo de verdade. */
  tamanho: number
  base64: string | null
  /** `tamanho` passou do teto — `base64` continua `null` de propósito (o script nem tentou ler o conteúdo). */
  grandeDemais: boolean
}

/** Desfaz `construirScriptLeituraDocumento`. */
export function interpretarLeituraDocumento(saida: string, teto: number): LeituraDocumentoVps {
  const idxTamanho = saida.indexOf(MARCA_TAMANHO_DOC)
  if (idxTamanho === -1) return { tamanho: -1, base64: null, grandeDemais: false }

  const apósTamanho = saida.slice(idxTamanho + MARCA_TAMANHO_DOC.length)
  const idxConteudo = apósTamanho.indexOf(MARCA_CONTEUDO_DOC)
  const textoTamanho = (idxConteudo === -1 ? apósTamanho : apósTamanho.slice(0, idxConteudo))
    .split('\n')[0]
    .trim()
  const tamanhoBruto = Number(textoTamanho)
  const tamanho = Number.isFinite(tamanhoBruto) ? tamanhoBruto : -1

  if (idxConteudo === -1) {
    // Sem a marca de conteúdo: ou o `stat` falhou (`tamanho` -1) ou passou do teto.
    return { tamanho, base64: null, grandeDemais: tamanho >= 0 && tamanho > teto }
  }
  const base64 = apósTamanho.slice(idxConteudo + MARCA_CONTEUDO_DOC.length).trim()
  return { tamanho, base64, grandeDemais: false }
}

export type ResultadoLeituraDocumentoVps = {
  caminho: string
  nome: string
  tamanho: number
  base64: string | null
  erro?: string
}

/**
 * Uma ida SSH: lê um documento sob `/home/jean`, com o teto certo para a
 * CATEGORIA do nome do arquivo (`categoriaDoDocumento`/`tetoDoDocumento`,
 * `shared/documentos.ts`) — nunca lança, `erro` cobre caminho inválido,
 * arquivo inexistente, tamanho ilegível e "grande demais".
 */
export async function lerDocumentoVps(
  host: string,
  caminho: string
): Promise<ResultadoLeituraDocumentoVps> {
  const nome = nomeDoCaminho(caminho)
  const vazio = { caminho, nome, tamanho: 0, base64: null }
  if (!caminhoVpsValido(caminho)) {
    return { ...vazio, erro: `caminho inválido ou fora de ${RAIZ}: "${caminho}"` }
  }
  const teto = tetoDoDocumento(categoriaDoDocumento(nome))
  try {
    const { stdout } = await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', host, construirScriptLeituraDocumento(caminho, teto)],
      {
        timeout: SSH_TIMEOUT_MS,
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: MAX_BUFFER_DOCUMENTO
      }
    )
    const { real, resto } = separarReal(stdout)
    if (!real) return { ...vazio, erro: 'esse arquivo não existe' }
    if (!caminhoVpsValido(real)) {
      return { ...vazio, erro: 'esse arquivo aponta para fora do que dá para abrir aqui' }
    }
    const lido = interpretarLeituraDocumento(resto, teto)
    if (lido.tamanho < 0) {
      return { ...vazio, erro: 'não foi possível ler o tamanho deste arquivo' }
    }
    if (lido.grandeDemais) {
      return {
        caminho,
        nome,
        tamanho: lido.tamanho,
        base64: null,
        erro: 'grande demais para abrir aqui'
      }
    }
    return { caminho, nome, tamanho: lido.tamanho, base64: lido.base64 }
  } catch (err) {
    return { ...vazio, erro: String(err).slice(0, 300) }
  }
}

// --- O host, e o lado que fala SSH de verdade ---

/** O host da VPS entre os projetos registrados — fallback 'mikoshi' quando nenhum projeto usa esse host ainda (o alias continua sendo o certo). */
export function hostVps(projetos: Array<Pick<Projeto, 'host'>>): string {
  return projetos.find((p) => p.host === 'mikoshi')?.host ?? 'mikoshi'
}

export type ResultadoListagemVps = { caminho: string; entradas: EntradaVps[]; erro?: string }
export type ResultadoLeituraVps = {
  caminho: string
  conteudo: string | null
  tamanho: number
  truncado: boolean
  binario: boolean
  erro?: string
}

/** Uma ida SSH: lista uma pasta sob `/home/jean`. Caminho inválido ou falha de SSH viram `erro`, nunca exceção. */
export async function listarVps(host: string, caminho: string): Promise<ResultadoListagemVps> {
  if (!caminhoVpsValido(caminho)) {
    return { caminho, entradas: [], erro: `caminho inválido ou fora de ${RAIZ}: "${caminho}"` }
  }
  try {
    const { stdout } = await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', host, construirScriptListagem(caminho)],
      {
        timeout: SSH_TIMEOUT_MS,
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: MAX_BUFFER
      }
    )
    const { real, resto } = separarReal(stdout)
    if (!real) return { caminho, entradas: [], erro: 'essa pasta não existe' }
    if (!caminhoVpsValido(real)) {
      return {
        caminho,
        entradas: [],
        erro: 'esse caminho aponta para fora do que dá para abrir aqui'
      }
    }
    return { caminho, entradas: interpretarListagem(resto) }
  } catch (err) {
    return { caminho, entradas: [], erro: String(err).slice(0, 300) }
  }
}

/** Uma ida SSH: lê um arquivo sob `/home/jean`. Caminho inválido ou falha de SSH viram `erro`, nunca exceção. */
export async function lerArquivoVps(host: string, caminho: string): Promise<ResultadoLeituraVps> {
  if (!caminhoVpsValido(caminho)) {
    return {
      caminho,
      conteudo: null,
      tamanho: 0,
      truncado: false,
      binario: false,
      erro: `caminho inválido ou fora de ${RAIZ}: "${caminho}"`
    }
  }
  try {
    const { stdout } = await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', host, construirScriptLeitura(caminho)],
      {
        timeout: SSH_TIMEOUT_MS,
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: MAX_BUFFER
      }
    )
    const { real, resto } = separarReal(stdout)
    const vazio = { caminho, conteudo: null, tamanho: 0, truncado: false, binario: false }
    if (!real) return { ...vazio, erro: 'esse arquivo não existe' }
    if (!caminhoVpsValido(real))
      return { ...vazio, erro: 'esse arquivo aponta para fora do que dá para abrir aqui' }
    return { caminho, ...interpretarLeitura(resto) }
  } catch (err) {
    return {
      caminho,
      conteudo: null,
      tamanho: 0,
      truncado: false,
      binario: false,
      erro: String(err).slice(0, 300)
    }
  }
}
