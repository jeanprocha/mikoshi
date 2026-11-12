/**
 * Os testes vermelhos de uma suíte inteira, lidos da saída do corredor (Pest/PHPUnit e Vitest), e a lista dos que o Jean já
 * aceitou num projeto.
 *
 * 11/11 (7.2 e 7.4 da REIN): toda atividade da Api parava num cartão "a suíte tem 2 vermelhos que já existiam, fecho assim?" — os
 * mesmos `RotasFechadasTest` e `OsFiltroPorAtividadeTest`, aceitos pelo Jean a cada vez. A plataforma passa a lembrar o que ele
 * aceitou (por projeto e repositório) e só pergunta quando aparece vermelho NOVO, ou quando a atividade mexeu no arquivo do teste.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g

/** O nome normalizado de um teste: sem espaço repetido e sem a reticência do corte do terminal. */
function normalizar(nome: string): string {
  return nome.replace(/\s+/g, ' ').replace(/\s*(…|\.\.\.)\s*$/, '').trim()
}

/**
 * Os vermelhos da saída inteira. Pest/PHPUnit: "FAILED  Tests\Feature\XTest > nome do caso". Vitest: " FAIL  caminho.test.ts > bloco >
 * caso". Sem repetição, na ordem em que aparecem. Lista vazia quando não reconhece nenhum (a comparação, então, não aceita nada).
 */
export function vermelhosDaSaida(saida: string): string[] {
  const vistos = new Set<string>()
  for (const linhaCrua of saida.split('\n')) {
    const linha = linhaCrua.replace(ANSI, '')
    const m = /^\s*(?:FAILED|FAIL|×|✗)\s+((?:Tests\\|tests\/|testes\/|src\/)[^\s>]+(?:\s*>\s*.+)?)$/.exec(linha)
    if (!m) continue
    const nome = normalizar(m[1]!)
    if (nome) vistos.add(nome)
  }
  return [...vistos]
}

/** Quantos testes a própria saída diz que falharam ("Tests: 3 failed", "Tests  2 failed | 120 passed"); `null` sem a linha. */
export function quantosFalharam(saida: string): number | null {
  const limpa = saida.replace(ANSI, '')
  const m = /^\s*Tests:?\s+(\d+)\s+failed/im.exec(limpa)
  return m ? Number(m[1]) : null
}

/** O arquivo de um vermelho: "Tests\Feature\XTest > …" → "tests/Feature/XTest.php"; "testes/lint/x.test.ts > …" → o caminho. */
export function arquivoDoVermelho(nome: string): string {
  const antes = nome.split(/\s*>\s*/)[0]!.trim()
  if (/^Tests\\/.test(antes)) return `${antes.replace(/^Tests\\/, 'tests\\').replace(/\\/g, '/')}.php`
  return antes
}

export type VermelhoAceito = { teste: string; aceitoEm: string; atividade: string; resposta: string }

/** O arquivo da lista, na raiz das atividades (oculto: os laços `for d in *` de lá não o veem). */
export function arquivoDosVermelhosAceitos(home: string): string {
  return join(home, 'atividades', '.vermelhos-aceitos.json')
}

function ler(home: string): Record<string, VermelhoAceito[]> {
  try {
    const arq = arquivoDosVermelhosAceitos(home)
    if (!existsSync(arq)) return {}
    const v = JSON.parse(readFileSync(arq, 'utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

const chave = (apelido: string, repositorio: string) => `${apelido}/${repositorio || '(projeto)'}`

/** Os testes que o Jean já aceitou vermelhos neste projeto e repositório. */
export function vermelhosAceitos(home: string, apelido: string, repositorio: string): Set<string> {
  return new Set((ler(home)[chave(apelido, repositorio)] ?? []).map((v) => v.teste))
}

/** Acrescenta à lista os vermelhos que o Jean acabou de aceitar (sem repetir). Nunca derruba quem chama. */
export function lembrarVermelhosAceitos(home: string, apelido: string, repositorio: string, testes: readonly string[], atividade: string, resposta: string): void {
  if (!testes.length) return
  try {
    const tudo = ler(home)
    const k = chave(apelido, repositorio)
    const ja = new Set((tudo[k] ?? []).map((v) => v.teste))
    const agora = new Date().toISOString()
    tudo[k] = [...(tudo[k] ?? []), ...testes.filter((t) => !ja.has(t)).map((teste) => ({ teste, aceitoEm: agora, atividade, resposta: resposta.slice(0, 200) }))]
    const arq = arquivoDosVermelhosAceitos(home)
    mkdirSync(dirname(arq), { recursive: true })
    const tmp = `${arq}.${process.pid}.tmp`
    writeFileSync(tmp, `${JSON.stringify(tudo, null, 2)}\n`, 'utf8')
    renameSync(tmp, arq)
  } catch {
    // só memória da plataforma: sem ela, o cartão volta a perguntar, como antes
  }
}

/**
 * Quantos testes FALHARAM nesta lista de vermelhos. O Pest escreve cada falha duas vezes: a linha da classe
 * ("Tests\Feature\XTest") e a do caso ("Tests\Feature\XTest > it faz y"). 12/11 (7.7b da REIN): 2 falhas viravam 4 nomes, a
 * contagem nunca batia com o "Tests: 2 failed" e os vermelhos já aceitos voltaram a ser cartão. Conta cada caso uma vez, e a
 * classe só quando ela aparece sem nenhum caso.
 */
export function quantosCasos(vermelhos: readonly string[]): number {
  const casos = vermelhos.filter((t) => /\s>\s/.test(t))
  const classesComCaso = new Set(casos.map((t) => t.split(/\s*>\s*/)[0]!.trim()))
  const soltos = vermelhos.filter((t) => !/\s>\s/.test(t) && !classesComCaso.has(t.trim()))
  return casos.length + soltos.length
}

/**
 * A medida vermelha que se aceita sozinha: todos os vermelhos já foram aceitos pelo Jean neste repositório, a contagem da saída bate
 * com os nomes lidos (nenhum vermelho escondido) e a atividade não tocou no arquivo de nenhum deles. `null` quando não se aceita.
 */
export function vermelhosJaConhecidos(
  medida: { codigo: number; vermelhos?: readonly string[]; falharam?: number | null },
  aceitos: ReadonlySet<string>,
  arquivosTocados: readonly string[]
): string[] | null {
  const v = medida.vermelhos ?? []
  if (medida.codigo === 0 || !v.length) return null
  if (medida.falharam != null && medida.falharam !== quantosCasos(v)) return null
  if (!v.every((t) => aceitos.has(t))) return null
  const tocados = new Set(arquivosTocados.map((f) => f.replace(/\\/g, '/')))
  if (v.some((t) => tocados.has(arquivoDoVermelho(t)))) return null
  return [...v]
}
