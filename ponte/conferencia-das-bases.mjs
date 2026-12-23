/**
 * A CONFERÊNCIA DAS BASES DE CONHECIMENTO (15/11/2026) — funções puras que o documentador de fundo (`ponte/documentador.mjs`) e o
 * `scripts/conferir-bases.mjs` usam para barrar o que a sessão de documentação escreve ANTES de commitar.
 *
 * Por que existe: o `ARMADILHAS.md` de um repositório foi de 249 para 629 linhas em 25 dias. Era a única porta do documentador, e
 * tudo o que é verdadeiro acabava gravado ali. O pedido ao modelo já fala do teto, mas pedido não segura nada: aqui a máquina
 * mede o tamanho, os ponteiros novos e as ADRs reescritas, e a plataforma recusa o que passou.
 *
 * Só `fs`/`path` e funções puras: o arquivo roda solto na VPS (nunca importa de `src/`). Quem lê o git e o disco é quem chama
 * (`lerAntes`, `lerDepois` e `existe` são injetados).
 */
import { execFileSync, spawnSync } from 'child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'fs'
import { dirname, join, resolve } from 'path'

/** Os tetos de linhas por tipo de arquivo da base de conhecimento (decisão do dono do projeto, 15/11). */
export const TETOS = { armadilhas: 250, claude: 120, readmeDaIA: 40 }

const norm = (c) => String(c ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '')

/** `'armadilhas'` | `'claude'` | `'readmeDaIA'` | `null`, pelo caminho relativo à raiz do repositório (aceita `\` e `/`, caso-insensível). Pura. */
export function tipoDoArquivo(caminho, prefixoIA) {
  const c = norm(caminho).toLowerCase()
  const p = norm(prefixoIA).toLowerCase().replace(/\/+$/, '')
  if (c === `${p}/armadilhas.md`) return 'armadilhas'
  if (c === 'claude.md') return 'claude'
  if (c === `${p}/readme.md`) return 'readmeDaIA'
  return null
}

/** Quantas linhas tem o texto (a quebra final não conta como linha a mais; vazio = 0). Pura. */
export function contarLinhas(texto) {
  const t = String(texto ?? '').replace(/\r\n/g, '\n')
  if (!t) return 0
  const partes = t.split('\n')
  if (partes[partes.length - 1] === '') partes.pop()
  return partes.length
}

/**
 * O arquivo passou do teto? `null` = ok, ou a frase que diz o arquivo, as linhas, o teto e o que fazer. `linhasAntes` é `null`
 * quando o arquivo não existia.
 *
 * MODO PODA (20/11): arquivo que já estava ACIMA do teto tem de terminar MENOR do que começou (antes bastava não crescer). Medido na
 * REIN: o ARMADILHAS.md do Api estava com 623 linhas (teto 250) e o do Web com 616; o pedido só mandava tirar item "ligado aos arquivos
 * que a atividade tocou", numa base de 620 linhas isso nunca basta, a sessão desistia e a armadilha nova se perdia. Com "igual passa" a
 * sessão podia deixar o arquivo cheio como estava e a dívida nunca encolhia; agora cada passada que toca o arquivo paga um pedaço dela.
 * Estritamente menor, não "até o teto": o que se exige é o saldo da passada, para a poda caber em várias passadas sem a sessão ter de
 * reescrever 400 linhas de uma vez (rodada 12 do modo teste: a poda geral estourou o teto de tempo e não gravou; por isso o pedido limita a poda ao
 * item novo mais uma folga pequena). Pura.
 */
export function problemaDeTeto({ caminho, prefixoIA, linhasAntes, linhasDepois }) {
  const tipo = tipoDoArquivo(caminho, prefixoIA)
  if (!tipo) return null
  const teto = TETOS[tipo]
  if (linhasDepois <= teto) return null
  const jaAcima = linhasAntes != null && linhasAntes > teto
  if (jaAcima && linhasDepois < linhasAntes) return null
  if (jaAcima) {
    const quadro = linhasDepois === linhasAntes ? `e não diminuiu (continua com ${linhasDepois})` : `e cresceu para ${linhasDepois}`
    return `${norm(caminho)} já estava acima do teto (${linhasAntes} linhas, teto ${teto}) ${quadro}: arquivo acima do teto tem de terminar MENOR do que começou. Abra espaço só para o item novo (o tamanho dele mais uma folga pequena), sem reorganizar o arquivo: junte itens que dizem a mesma coisa ou tire os que esta atividade tornou obsoletos. O item novo só entra se o saldo do arquivo ficar menor; sem item novo, não mexa no arquivo.`
  }
  return `${norm(caminho)} passou do teto: ${linhasDepois} linhas, teto ${teto}. Tire um item pelas regras de saída antes de pôr outro, ou deixe o fato para o recado ao chat.`
}

/** Passou disto de linhas tiradas de um arquivo numa passada só: o diff do que saiu é guardado em `documentacao-pendente.md` (20/11). */
export const LIMITE_DA_PODA_GRANDE = 0.2

/**
 * A passada tirou mais de `LIMITE_DA_PODA_GRANDE` das linhas do arquivo? `{ tirou, de, ate, pct }` ou `null`. Poda grande pode ser
 * conhecimento perdido por engano (a conferência só mede tamanho, ADR e ponteiro), então quem chama guarda o diff para alguém conferir
 * depois, sem desfazer a passada. Crescer, arquivo novo (`linhasAntes` null) e vazio não contam. Pura.
 */
export function podaGrande({ linhasAntes, linhasDepois }) {
  if (linhasAntes == null || linhasAntes <= 0 || linhasDepois >= linhasAntes) return null
  const tirou = linhasAntes - linhasDepois
  if (tirou / linhasAntes <= LIMITE_DA_PODA_GRANDE) return null
  return { tirou, de: linhasAntes, ate: linhasDepois, pct: Math.round((tirou / linhasAntes) * 100) }
}

/** Os trechos entre crases que parecem caminho de arquivo (têm `/` e terminam em extensão de 2 a 5 letras), sem repetir. Pura. */
export function caminhosCitados(texto) {
  const achados = []
  for (const m of String(texto ?? '').matchAll(/`([^`\n]+)`/g)) {
    const t = m[1].trim()
    if (!t.includes('/') || /\s/.test(t) || /^https?:/i.test(t)) continue
    if (!/\.[A-Za-z0-9]{2,5}$/.test(t)) continue
    if (/[*?<>{}$]/.test(t)) continue
    if (!achados.includes(t)) achados.push(t)
  }
  return achados
}

/**
 * 15/12 (Reforma Tributária): as pastas a partir das quais um documento costuma escrever o caminho que cita — a do próprio arquivo e cada
 * uma acima dela, da mais perto para a raiz (a raiz em si fica de fora: quem chama já a procura). O índice `docs/.IA/verdade/README.md`
 * lista as páginas como `produto/x.md`, e uma página de `verdade/produto/` cita a decisão como `decisoes/y.md`: os dois são relativos a
 * `verdade/`, que só aparece aqui. Sem isto a guarda do ponteiro procurava só na raiz, na `.IA` e em `docs/`, negava toda página NOVA
 * da base da verdade e a plataforma desfazia o que o documentador tinha escrito certo (15 recusas em 12 atividades, de 09 a 14/12).
 * Caminho que sobe (`..`) ou absoluto não tem pasta que valha: devolve vazio. Pura.
 */
export function pastasDeQuemCita(de) {
  const c = norm(de)
  if (!c || c.startsWith('/') || /^[A-Za-z]:/.test(c) || c.split('/').includes('..')) return []
  const partes = c.split('/').filter(Boolean).slice(0, -1)
  const pastas = []
  for (let n = partes.length; n >= 1; n--) pastas.push(partes.slice(0, n).join('/'))
  return pastas
}

/**
 * Os caminhos citados em `depois` que não estavam em `antes` e que `existe(caminho, de)` nega. Ponteiro velho quebrado não é culpa desta
 * passada. `de` é o arquivo que cita (relativo à raiz do repositório): quem decide onde procurar usa `pastasDeQuemCita(de)`. Pura.
 */
export function ponteirosNovosQuebrados({ antes, depois, existe, de }) {
  const jaHavia = new Set(caminhosCitados(antes ?? ''))
  return caminhosCitados(depois ?? '').filter((c) => !jaHavia.has(c) && !existe(c, de))
}

/** Algo além das linhas `Status:` mudou? (ADR aceita não se reescreve: só o status anda.) Pura. */
export function corpoDaAdrMudou({ antes, depois }) {
  const semStatus = (t) =>
    String(t ?? '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .filter((l) => !/^\s*status\s*:/i.test(l))
      .join('\n')
      .trim()
  return semStatus(antes) !== semStatus(depois)
}

/** Título de seção comparável: sem `#`, espaços duplicados juntos, sem caixa. Pura. */
const chaveDeTitulo = (t) => String(t ?? '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Os títulos `##` e `###` do texto, sem os `#` e sem espaço nas pontas (na ordem, sem repetir pela chave). Pura. */
function titulosDeSecao(texto) {
  const achados = new Map()
  for (const linha of String(texto ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const m = /^#{2,3}[ \t]+(.+?)\s*$/.exec(linha)
    if (!m) continue
    const chave = chaveDeTitulo(m[1])
    if (chave && !achados.has(chave)) achados.set(chave, m[1].trim())
  }
  return achados
}

/**
 * 16/11 (tarefa 22549 da REIN): o agente fundiu três itens do ARMADILHAS.md e o título "API dá 500 em tudo depois de mexer em pasta ou
 * link do servidor" deixou de existir, mas `docs/infra/publicacao.md` (base da verdade, que ele não escreve) o citava entre aspas: ponteiro
 * quebrado fora do alcance dele. Esta devolve os títulos `##`/`###` que havia em `antes` e não há em `depois`; só caixa ou espaço
 * duplicado diferente é o mesmo título. Pura.
 */
export function titulosQueSumiram({ antes, depois }) {
  const ficou = titulosDeSecao(depois)
  return [...titulosDeSecao(antes)].filter(([chave]) => !ficou.has(chave)).map(([, titulo]) => titulo)
}

/** Títulos menores que isto dariam falso positivo na busca no repositório inteiro ("Uso", "Testes"). */
export const TITULO_MINIMO_PARA_BUSCA = 12
/** Arquivo maior que isto é pulado na busca (bundle, dump): o custo da conferência não pode crescer com ele. */
export const TAMANHO_MAXIMO_DO_ARQUIVO_BUSCADO = 400 * 1024
/** Onde uma armadilha pode ser citada: documento ou comentário de código. */
export const EXTENSOES_BUSCADAS = ['.md', '.php', '.ts', '.js', '.mjs', '.vue']

/**
 * Dos `titulos` que sumiram, os que OUTRO arquivo do repositório cita (o texto exato, sem diferenciar caixa nem espaço duplicado):
 * `[{ titulo, caminho, linha }]`, uma entrada por título (a primeira citação). `lerArquivosDoRepositorio()` devolve `[{ caminho, texto }]`
 * e só é chamada se sobrar título que valha a busca. `arquivoMudado` fica de fora (a citação ali é do próprio agente). Pura.
 */
export function titulosSumidosCitados({ titulos, arquivoMudado, lerArquivosDoRepositorio }) {
  const buscados = (titulos ?? []).map((t) => ({ titulo: t, chave: chaveDeTitulo(t) })).filter((t) => t.chave.length >= TITULO_MINIMO_PARA_BUSCA)
  if (!buscados.length) return []
  const proprio = norm(arquivoMudado).toLowerCase()
  const citados = new Map()
  for (const { caminho, texto } of lerArquivosDoRepositorio() ?? []) {
    const rel = norm(caminho)
    if (rel.toLowerCase() === proprio) continue
    const linhas = String(texto ?? '').split(/\r?\n/)
    for (const t of buscados) {
      if (citados.has(t.chave)) continue
      const i = linhas.findIndex((l) => chaveDeTitulo(l).includes(t.chave))
      if (i >= 0) citados.set(t.chave, { titulo: t.titulo, caminho: rel, linha: i + 1 })
    }
    if (citados.size === buscados.length) break
  }
  return buscados.filter((t) => citados.has(t.chave)).map((t) => citados.get(t.chave))
}

/**
 * Lê os arquivos de texto rastreados por `pasta` (`git ls-files`, como o índice de caminhos), só os das `EXTENSOES_BUSCADAS` e de até
 * `TAMANHO_MAXIMO_DO_ARQUIVO_BUSCADO`. Falha do git ou de leitura de um arquivo só o deixa de fora: nunca lança. Devolve `[{ caminho, texto }]`.
 */
export function lerArquivosRastreados(pasta) {
  let saida = ''
  try {
    saida = execFileSync('git', ['-c', 'core.quotepath=off', 'ls-files'], { cwd: pasta, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
  } catch {
    return []
  }
  const lidos = []
  for (const linha of saida.split('\n')) {
    const rel = norm(linha)
    if (!rel || !EXTENSOES_BUSCADAS.some((e) => rel.toLowerCase().endsWith(e))) continue
    try {
      const abs = join(pasta, rel)
      if (statSync(abs).size > TAMANHO_MAXIMO_DO_ARQUIVO_BUSCADO) continue
      lidos.push({ caminho: rel, texto: readFileSync(abs, 'utf8') })
    } catch {
      /* apagado na árvore ou ilegível: fica de fora */
    }
  }
  return lidos
}

// ---------------------------------------------------------------------------------------------------------------------
// LOTE 3 (23/12/2026): o que o padrão manda deixar FORA da base e só a máquina enxerga. Uma auditoria achou, em linhas já publicadas, nota
// de andamento, autoria sem lastro no card, número medido em teste e armadilha repetida em duas páginas. Todas as barreiras valem só para
// LINHA NOVA ou alterada (nunca reprovam o que já estava na página) e são estreitas de propósito: na dúvida, não acusam.
// ---------------------------------------------------------------------------------------------------------------------

/** As linhas de `depois` que `antes` não tinha, sem as em branco: `[{ n, texto }]` (n é a linha, de 1, em `depois`). Compara aparadas; repetição conta. Pura. */
export function linhasNovas(antes, depois) {
  const tinha = new Map()
  for (const l of String(antes ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const t = l.trim()
    if (t) tinha.set(t, (tinha.get(t) ?? 0) + 1)
  }
  const novas = []
  String(depois ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .forEach((l, i) => {
      const t = l.trim()
      if (!t) return
      const n = tinha.get(t) ?? 0
      if (n > 0) tinha.set(t, n - 1)
      else novas.push({ n: i + 1, texto: t })
    })
  return novas
}

const curtoDe = (t, n = 160) => (String(t).length > n ? `${String(t).slice(0, n - 1)}…` : String(t))
/** O texto sem os trechos entre crases: `p-1` ou `HML_` escritos como código não são nota de pendência. */
const semCodigoEmLinha = (t) => String(t).replace(/`[^`\n]*`/g, ' ')

/**
 * BARREIRA 1 — nota de pendência e de andamento. Casos reais que entraram na base: "(em aberto, p-1)", "o acúmulo segue em aberto para o time",
 * "(pendência p-2)", "Entrega 2 do 22690", "Defeito conhecido (card 22692, em avaliação)", "Ainda não está no código". O padrão manda isso para o backlog,
 * nunca para a base (princípio 6: nenhuma das duas é diário). Os padrões são ESTREITOS: o domínio é um ERP fiscal, onde "título em aberto", "pedido em
 * aberto", "contas em aberto" e "saldo em aberto" são termos de negócio e têm de passar; por isso "em aberto" sozinho nunca acusa, e "fica para a
 * próxima" só acusa quando não é a competência, a apuração ou a parcela que ficou. Devolve o trecho que casou, ou `null`. Pura.
 */
const NOTAS_DE_ANDAMENTO = [
  /(?<![\w./-])p-\d{1,3}(?![\w-])/i, // identificador de pendência: (em aberto, p-1), (pendência p-2)
  /\bpend[eê]ncia\s+p-/i,
  /\bentrega\s+\d+\s+d[oa]\b/i, // "Entrega 2 do 22690"
  /\bsegue\s+em\s+aberto\b/i,
  /\bdefeito\s+em\s+aberto\b/i,
  /\bem\s+avalia[cç][aã]o\s*\)/i, // "(card 22692, em avaliação)"
  /\bainda\s+n[aã]o\s+est[aá]\s+no\s+c[oó]digo\b/i,
  /\bfica\s+para\s+a\s+pr[oó]xima\b(?!\s+(?:compet[eê]ncia|apura[cç][aã]o|parcela|nota|per[ií]odo|fatura|compra|emiss[aã]o|remessa|folha|safra|compensa[cç][aã]o))/i
]
export function notaDeAndamento(linha) {
  const t = semCodigoEmLinha(linha)
  for (const rx of NOTAS_DE_ANDAMENTO) {
    const m = rx.exec(t)
    if (m) return m[0]
  }
  return null
}

/**
 * BARREIRA 3 — número medido em ambiente de teste. O dado de banco só saía quando o CONFERENTE dava o tipo `banco`; o que ele deixava passar ficou na
 * base ("no HML_, em 23/12, 562 de 574 baixas"; antes dele, "PV 10627 ... seguiu com a base 1227,93", "3,5 s com cache frio no teste04; ... varre ~78 MB").
 * Aqui a máquina acusa a linha que tem, NA MESMA LINHA, um marcador de ambiente de teste e uma MEDIDA. Identificador de massa de teste sem medida
 * ("teste04, compra 22471, card 22664", "pendência 8417") passa: a regra do ambiente com origem na linha continua como está. "no teste" só vale quando
 * não é o teste automatizado ("no teste de feature", "no teste unitário"). Devolve `{ marcador, medida }` ou `null`. Pura.
 */
const MARCADORES_DE_TESTE = [
  /\bteste\d{2}\b/i,
  /(?<![A-Za-z0-9])(?:HML|DEV)_/,
  /\bbanco\s+de\s+teste\b/i,
  /\bno\s+teste\b(?!\s+(?:de|do|da|dos|das|unit\w*|automatizad\w*|feature|que|pest|phpunit|vitest|jest|e2e)\b)/i
]
const MEDIDAS = [
  /(?<![\w.])\d[\d.]*\s+de\s+\d[\d.]*(?![\w])/, // "562 de 574"
  /(?<![\d.,])\d+(?:\.\d{3})*,\d{2}(?![\d,])/, // 1227,93 · 11,76 · 162,75
  /(?<![\d.])\d+\.\d{2}(?![\d.])/, // 11.76 (nunca versão x.y.z)
  /(?<![\w.])~?\d+(?:[.,]\d+)?\s?(?:ms|s|seg|segundos)(?![\w])/, // 3,5 s · 120 ms
  /(?<![\w.])~?\d+(?:[.,]\d+)?\s?(?:KB|MB|GB|MiB|GiB)\b/i, // ~78 MB
  /(?<![\w.])\d[\d.]*\s+(?:baixas|registros|linhas|lan[cç]amentos|parcelas|t[ií]tulos|notas|pedidos|clientes|produtos|documentos)\b/i // "562 baixas"
]
export function medidaEmTeste(linha) {
  const t = String(linha)
  let marcador = null
  for (const rx of MARCADORES_DE_TESTE) {
    const m = rx.exec(t)
    if (m) {
      marcador = m[0].trim()
      break
    }
  }
  if (!marcador) return null
  // A data (23/12/2026, 23/12) não é medida: tirada antes de procurar.
  const semData = t.replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
  for (const rx of MEDIDAS) {
    const m = rx.exec(semData)
    if (m) return { marcador, medida: m[0].trim() }
  }
  return null
}

/** Sem acento, sem caixa, espaços juntos. */
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const PARTICULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e'])
const fichaDoNome = (n) =>
  semAcento(String(n).replace(/<[^>]*>/g, ' ').replace(/[.,;()]/g, ' '))
    .split(' ')
    .filter((x) => x && !PARTICULAS.has(x))

/**
 * O nome citado na base é o de um dos autores do card? Mesmo primeiro nome e, havendo mais de um nome de cada lado, ao menos um sobrenome
 * em comum (o card traz "Rogério Rein" e a base pode dizer só "Rogério", ou "Rogério Rein da Silva"). Sem acento e sem caixa. Pura.
 */
export function mesmoAutor(citado, autor) {
  const a = fichaDoNome(citado)
  const b = fichaDoNome(autor)
  if (!a.length || !b.length || a[0] !== b[0]) return false
  if (a.length === 1 || b.length === 1) return true
  return a.slice(1).some((x) => b.slice(1).includes(x))
}

/**
 * BARREIRA 2 — a origem de uma decisão contra o registro. `problemasDeOrigem` (passada) só exigia `card <N>` na linha. Caso real: "decisão de Jean
 * Pierre Rocha, card 22693" num card com ZERO comentários; a fonte era a nota da Arquiteta da atividade, que o padrão (§3) não aceita como origem de
 * decisão do time. As linhas novas com "decisão de <Nome> ... card <N>" têm de ter, no card, comentário desse autor. `autoresDoCard(card)` devolve
 * os nomes dos autores dos comentários do card (o registro e o retrato) ou `null` quando não dá para saber (card sem retrato, registro ilegível):
 * sem saber, não acusa. Devolve `[{ n, nome, card, texto }]` das citações sem lastro. Pura.
 */
const ORIGEM_DE_DECISAO = /\b[Dd]ecis[ãa]o\s+d[eo]\s+(\p{Lu}[\p{L}'’-]*(?:\s+(?:d[aeo]s?\s+)?\p{Lu}[\p{L}'’-]*)*)[^)\n]{0,60}?\bcard\s*#?\s*(\d{3,9})(?!\d)/gu
export function origensSemLastro({ antes, depois, autoresDoCard }) {
  if (typeof autoresDoCard !== 'function') return []
  const achados = []
  const cache = new Map()
  for (const { n, texto } of linhasNovas(antes, depois)) {
    for (const m of texto.matchAll(ORIGEM_DE_DECISAO)) {
      const nome = m[1].trim()
      const card = m[2]
      if (!cache.has(card)) {
        let a = null
        try {
          a = autoresDoCard(card)
        } catch {
          a = null
        }
        cache.set(card, Array.isArray(a) ? a : null)
      }
      const autores = cache.get(card)
      if (autores === null) continue
      if (!autores.some((a) => mesmoAutor(nome, a))) achados.push({ n, nome, card, texto })
    }
  }
  return achados
}

/** As palavras de uma linha, sem acento, caixa nem pontuação (só letras e números). */
const palavrasDe = (t) =>
  semAcento(t)
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean)

/** Linha nova com tantas palavras ou mais entra na conferência de repetição (frase curta repete sem querer: "Ver o README"). */
export const PALAVRAS_DA_LINHA_REPETIDA = 12
/** Tamanho da sequência de palavras seguidas que, repetida em outra página, conta como o mesmo trecho. */
export const PALAVRAS_DA_SEQUENCIA_REPETIDA = 10

/**
 * BARREIRA 4 (AVISO, não recusa) — o mesmo trecho em duas páginas. Casos reais: a lista de pontos do CST em branco no `ARMADILHAS.md` e na página da
 * verdade, e o aviso dos centavos nos dois. A base de conhecimento aponta para a da verdade e nunca a repete (princípio 1). Decisão do dono: começar como
 * AVISO, para medir quanto acontece antes de recusar. `paginas`: `[{ caminho, texto }]`, as páginas da base já no estado de depois (a própria é pulada).
 * A linha nova com 12 palavras ou mais, que repete uma sequência de 10 ou mais palavras seguidas de uma linha de OUTRA página, vira
 * `{ pagina, linha, onde, trecho }` (`onde` = `outra/pagina.md:23`). Pura.
 */
export function trechosRepetidos({ caminho, antes, depois, paginas }) {
  const novas = linhasNovas(antes, depois)
    .map((l) => ({ ...l, palavras: palavrasDe(l.texto) }))
    .filter((l) => l.palavras.length >= PALAVRAS_DA_LINHA_REPETIDA)
  if (!novas.length) return []
  const N = PALAVRAS_DA_SEQUENCIA_REPETIDA
  const proprio = norm(caminho).toLowerCase()
  const onde = new Map()
  for (const pg of paginas ?? []) {
    const rel = norm(pg.caminho)
    if (rel.toLowerCase() === proprio) continue
    String(pg.texto ?? '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .forEach((l, i) => {
        const w = palavrasDe(l)
        for (let k = 0; k + N <= w.length; k++) {
          const chave = w.slice(k, k + N).join(' ')
          if (!onde.has(chave)) onde.set(chave, `${rel}:${i + 1}`)
        }
      })
  }
  if (!onde.size) return []
  const achados = []
  for (const l of novas) {
    for (let k = 0; k + N <= l.palavras.length; k++) {
      const ja = onde.get(l.palavras.slice(k, k + N).join(' '))
      if (ja) {
        achados.push({ pagina: norm(caminho), linha: l.n, onde: ja, trecho: curtoDe(l.texto, 200) })
        break
      }
    }
  }
  return achados
}

/** Lê as páginas `.md` da base (`docs/` do repositório e a pasta da `.IA`, onde ela estiver), até 512 KB cada: `[{ caminho, texto }]`. Nunca lança. */
export function lerPaginasDaBase(raiz, prefixoIA) {
  const achadas = new Map()
  const andar = (rel) => {
    let nomes = []
    try {
      nomes = readdirSync(join(raiz, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const d of nomes) {
      if (d.name === 'node_modules' || d.name === '.git') continue
      const sub = `${rel}/${d.name}`
      if (d.isDirectory()) andar(sub)
      else if (d.isFile() && d.name.toLowerCase().endsWith('.md') && !achadas.has(sub)) {
        try {
          if (statSync(join(raiz, sub)).size <= 512 * 1024) achadas.set(sub, readFileSync(join(raiz, sub), 'utf8'))
        } catch {
          /* ilegível: fica de fora */
        }
      }
    }
  }
  andar('docs')
  const ia = norm(prefixoIA).replace(/\/+$/, '')
  if (ia && !ia.toLowerCase().startsWith('docs/')) andar(ia)
  return [...achadas].map(([caminho, texto]) => ({ caminho, texto }))
}

/**
 * BARREIRA 5 — caminho de arquivo GERADO. `ponteirosNovosQuebrados` recusa o caminho citado que não existe, e a armadilha "um `bootstrap/cache/config.php`
 * (criado por `config:cache`) anula o `phpunit.xml`" foi recusada porque `dashboard-api/bootstrap/cache/config.php` não existe: ele só existe quando o
 * defeito acontece, e o documentador descartou TODA a atualização por causa dele. O caminho citado que não existe PASSA quando o git do repositório o
 * ignora (`git check-ignore`): arquivo gerado ou local não se rastreia, mas existe para quem tem o defeito. O caminho é resolvido pelas mesmas raízes
 * que o `existe` de quem chama já tenta (a raiz, a `.IA`, `docs/`, as pastas de quem cita) e também sem as pastas iniciais (a citação começa pelo nome do
 * repositório: `dashboard-api/bootstrap/cache/config.php` é `bootstrap/cache/config.php` dentro dele). Fora da exceção, de propósito: página `.md` e
 * qualquer coisa dentro da `.IA` (a `.IA` costuma estar no `.git/info/exclude`, e a guarda do ponteiro existe justamente para ela). Caminho inexistente e
 * não ignorado continua recusado; falha do git, pasta que não é repositório ou dúvida: não ignora. Devolve `(caminho, de) => boolean`.
 */
export function criarCaminhoIgnorado({ raizes, prefixoIA }) {
  const ia = norm(prefixoIA).replace(/\/+$/, '').toLowerCase()
  const dadas = [...new Set((raizes ?? []).filter(Boolean))]
  const cache = new Map()
  return (citado, de) => {
    const c = norm(citado)
    if (!c || c.startsWith('/') || c.startsWith('~') || c.split('/').includes('..') || c.toLowerCase().endsWith('.md')) return false
    const partes = c.split('/').filter(Boolean)
    const candidatos = new Set()
    // No máximo duas pastas iniciais saem (o nome do repositório, o do projeto): mais que isso viraria "qualquer `cache/x.php` ignorado em qualquer lugar".
    for (let i = 0; i < partes.length - 1 && i <= 2; i++) {
      const s = partes.slice(i).join('/')
      candidatos.add(s)
      if (i === 0) {
        if (prefixoIA) candidatos.add(`${norm(prefixoIA)}/${s}`)
        candidatos.add(`docs/${s}`)
        for (const p of pastasDeQuemCita(de)) candidatos.add(`${p}/${s}`)
      }
    }
    const lista = [...candidatos].filter((q) => !(ia && (q.toLowerCase() === ia || q.toLowerCase().startsWith(`${ia}/`))))
    if (!lista.length) return false
    const entrada = lista.join('\n')
    for (const raiz of dadas) {
      const chave = `${raiz}\0${entrada}`
      if (!cache.has(chave)) {
        let ignorado = false
        try {
          // `--stdin -q`: sai com 0 se ALGUM dos caminhos é ignorado; 1 se nenhum; 128 se o git falhou (não é repositório): nos dois últimos, não ignora.
          const r = spawnSync('git', ['check-ignore', '-q', '--stdin'], { cwd: raiz, input: entrada, encoding: 'utf8', timeout: 10_000, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] })
          ignorado = r.status === 0
        } catch {
          ignorado = false
        }
        cache.set(chave, ignorado)
      }
      if (cache.get(chave)) return true
    }
    return false
  }
}

/**
 * Junta tudo para a lista de caminhos mudados e devolve os problemas (vazio = ok). `lerAntes(caminho)` devolve o texto anterior
 * ou `null` (não existia); `lerDepois(caminho)` o atual ou `null` (apagado). `existe(caminhoCitado, de)` recebe o caminho como veio no
 * texto e o arquivo que o cita: quem chama decide onde procurar (ver `pastasDeQuemCita`). `raiz` fica na assinatura para quem chama; a conferência em si não toca o disco.
 * `lerArquivosDoRepositorio` (opcional, `() => [{ caminho, texto }]`) liga a checagem dos títulos removidos que outro arquivo cita;
 * sem ele essa checagem não roda.
 *
 * LOTE 3 (23/12): além dos problemas (que voltam ao escritor), a lista devolvida carrega duas propriedades NÃO enumeráveis, para quem as quer: `repetidos`
 * (barreira 4, só AVISO: `[{ pagina, linha, onde, trecho }]`) e `dadosDeTeste` (barreira 3: `[{ arquivo, trecho, marcador, medida }]`, as mesmas linhas que já
 * viraram problema, para a passada tratá-las como trata o dado de banco). Elas não entram em deepEqual nem em `.length`: quem só quer os problemas não muda.
 * `autoresDoCard(card)` (opcional) liga a barreira 2; `lerPaginasDaBase()` (opcional, `[{ caminho, texto }]`) liga a 4. Sem elas, não rodam.
 */
export function conferirMudancas({ raiz, prefixoIA, mudados, lerAntes, lerDepois, existe, lerArquivosDoRepositorio, autoresDoCard, lerPaginasDaBase }) {
  void raiz
  const problemas = []
  const repetidos = []
  const dadosDeTeste = []
  let paginasDaBase = null
  const lerPaginasUmaVez = () => (paginasDaBase ??= lerPaginasDaBase())
  // Lê o repositório no máximo uma vez por conferência, e só se algum título sumiu de fato.
  let lidos = null
  const lerTudoUmaVez = () => (lidos ??= lerArquivosDoRepositorio())
  const prefixo = norm(prefixoIA).replace(/\/+$/, '')
  for (const caminho of mudados ?? []) {
    const rel = norm(caminho)
    const antes = lerAntes(rel)
    const depois = lerDepois(rel)
    if (depois == null) continue
    const tipo = tipoDoArquivo(rel, prefixo)
    if (tipo) {
      const p = problemaDeTeto({ caminho: rel, prefixoIA: prefixo, linhasAntes: antes == null ? null : contarLinhas(antes), linhasDepois: contarLinhas(depois) })
      if (p) problemas.push(p)
    }
    // 07/12: a decisão também pode morar em `<.IA>/verdade/decisoes/` (projeto com a base da verdade dentro da `.IA`); vale a mesma regra.
    const ehDecisao = [`${prefixo}/decisoes/`, `${prefixo}/verdade/decisoes/`].some((d) => rel.toLowerCase().startsWith(d.toLowerCase()))
    if (ehDecisao && antes != null && corpoDaAdrMudou({ antes, depois })) {
      problemas.push(`${rel} é uma decisão já aceita: só a linha Status pode mudar, o corpo não se edita. Desfaça a edição do corpo e, se a decisão mudou, deixe como pendência no recado ao chat.`)
    }
    const quebrados = ponteirosNovosQuebrados({ antes, depois, existe, de: rel })
    if (quebrados.length) {
      // 15/12: "ou tire a citação" ensinou a sessão a tirar do índice a linha da página que ela tinha acabado de criar (a página existia; a
      // guarda é que não a achava). A saída agora é dizer onde o arquivo está, não esconder o ponteiro.
      problemas.push(`${rel} cita caminho que não existe: ${quebrados.map((q) => `\`${q}\``).join(', ')}. Procurei a partir da pasta deste arquivo, das pastas acima dela e da raiz do repositório. Confira com Glob: se o arquivo existe, escreva o caminho a partir de uma dessas pastas; se não existe, corrija o nome. Não tire do índice a linha de uma página que existe.`)
    }
    // 16/11: título removido ou renomeado que outro arquivo cita (ponteiro quebrado na base da verdade, que o agente não escreve).
    if (lerArquivosDoRepositorio && antes != null && rel.toLowerCase().endsWith('.md')) {
      const citados = titulosSumidosCitados({ titulos: titulosQueSumiram({ antes, depois }), arquivoMudado: rel, lerArquivosDoRepositorio: lerTudoUmaVez })
      for (const c of citados) {
        problemas.push(`o título "${c.titulo}" de ${rel} é citado em ${c.caminho}:${c.linha} e deixou de existir: mantenha esse título (você pode juntar o conteúdo nele) ou não remova o item.`)
      }
    }
    if (!rel.toLowerCase().endsWith('.md')) continue
    const novas = linhasNovas(antes, depois)
    // Barreira 1: nota de pendência ou de andamento (vai para o backlog, não para a base).
    const notas = novas.map((l) => ({ ...l, achou: notaDeAndamento(l.texto) })).filter((l) => l.achou)
    if (notas.length) {
      problemas.push(`${rel} tem nota de pendência ou de andamento em linha nova: ${notas.slice(0, 4).map((l) => `linha ${l.n} ("${curtoDe(l.texto, 120)}")`).join('; ')}${notas.length > 4 ? `; e mais ${notas.length - 4}` : ''}. A base não é diário nem backlog (padrão, princípio 6): tire a linha, ou reescreva só o que o código faz hoje; o que falta fazer, o defeito em avaliação e o andamento da entrega ficam na task e no card, não aqui.`)
    }
    // Barreira 2: "decisão de <Nome>, card <N>" sem comentário desse autor no card.
    for (const o of origensSemLastro({ antes, depois, autoresDoCard })) {
      problemas.push(`${rel}, linha ${o.n}: "decisão de ${o.nome} ... card ${o.card}": não há comentário de ${o.nome} no card ${o.card}: diga a fonte real (por exemplo, nota da Arquiteta da atividade) ou tire a atribuição.`)
    }
    // Barreira 3: número medido em ambiente de teste (o tipo `banco` que o conferente dava, agora também por máquina).
    const medidas = novas.map((l) => ({ ...l, ...(medidaEmTeste(l.texto) ?? {}) })).filter((l) => l.medida)
    if (medidas.length) {
      problemas.push(`${rel} tem número medido em ambiente de teste em linha nova: ${medidas.slice(0, 4).map((l) => `linha ${l.n} ("${curtoDe(l.texto, 120)}": ${l.marcador} com ${l.medida})`).join('; ')}${medidas.length > 4 ? `; e mais ${medidas.length - 4}` : ''}. Dado de banco, medida e massa de teste não entram em nenhuma das bases (padrão, tabela "onde vai cada coisa"): tire a medida e deixe só a regra, sem o número visto no teste; a plataforma guarda o que saiu.`)
      for (const l of medidas) dadosDeTeste.push({ arquivo: rel, trecho: curtoDe(l.texto, 200), marcador: l.marcador, medida: l.medida })
    }
    // Barreira 4 (só aviso): o mesmo trecho já está em outra página.
    if (lerPaginasDaBase && novas.length) {
      try {
        repetidos.push(...trechosRepetidos({ caminho: rel, antes, depois, paginas: lerPaginasUmaVez() }))
      } catch {
        /* a leitura das outras páginas falhou: sem aviso, nunca um problema */
      }
    }
  }
  Object.defineProperty(problemas, 'repetidos', { value: repetidos, enumerable: false })
  Object.defineProperty(problemas, 'dadosDeTeste', { value: dadosDeTeste, enumerable: false })
  return problemas
}

/**
 * O índice dos caminhos rastreados pelo git do repositório e dos irmãos (`git ls-files`, UMA vez por pasta). Um caminho citado
 * existe quando é igual a um arquivo rastreado ou TERMINA em `/<citado>` (o documento cita a partir de uma subpasta de código, ou
 * sem o nome do repositório irmão). Citação sem `/` não usa o índice. Falha do git numa pasta (não é repositório, erro) só deixa
 * a pasta de fora: nunca lança.
 */
export function criarIndiceDeCaminhos({ repositorio, irmaos = [] }) {
  const conhecidos = new Set()
  for (const pasta of [repositorio, ...irmaos].filter(Boolean)) {
    let saida = ''
    try {
      saida = execFileSync('git', ['-c', 'core.quotepath=off', 'ls-files'], { cwd: pasta, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    } catch {
      continue
    }
    for (const linha of saida.split('\n')) {
      const partes = norm(linha).split('/').filter(Boolean)
      // Todos os sufixos com 2 partes ou mais: a busca vira um `Set.has`.
      for (let i = 0; i < partes.length - 1; i++) conhecidos.add(partes.slice(i).join('/'))
    }
  }
  return {
    tem(caminho) {
      const c = norm(caminho)
      return c.includes('/') && conhecidos.has(c)
    }
  }
}

/** As pastas irmãs de `repositorio` (subpastas da pasta-mãe com `.git`), sem ele mesmo. Falha de leitura = nenhuma. */
export function acharIrmaos(repositorio) {
  const mae = dirname(resolve(repositorio))
  try {
    return readdirSync(mae, { withFileTypes: true })
      .filter((d) => d.isDirectory() && join(mae, d.name) !== resolve(repositorio) && existsSync(join(mae, d.name, '.git')))
      .map((d) => join(mae, d.name))
  } catch {
    return []
  }
}

/** Onde a `.IA` de um repositório mora, relativo à raiz (`docs/.IA`, ou `.IA` quando só a antiga existe), ou `null`. Para o CLI. */
export function acharPastaIA(pastaRepositorio) {
  if (existsSync(join(pastaRepositorio, 'docs', '.IA'))) return 'docs/.IA'
  if (existsSync(join(pastaRepositorio, '.IA'))) return '.IA'
  return null
}
