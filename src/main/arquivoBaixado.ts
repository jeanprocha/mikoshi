/**
 * O arquivo que uma tela BAIXA em vez de mostrar (14/12, Reforma, task 22577): a DANFE sai como PDF por `pdfNFCe.php`, o XML por
 * `xmlfileNFCe.php` e o lote como zip. O navegador da prova nascia com download desligado, o passo morria em "Download is starting" e a
 * QA fechou 0 de 9 critérios como "não testável aqui" — toda task de impresso ia parar na conferência à mão.
 *
 * Aqui mora a parte PURA: reconhecer o tipo pelo conteúdo (nunca pela extensão, que é o servidor que diz), arrumar o texto para quem
 * lê é um modelo (colunas do PDF, XML numa tag por linha), abrir zip sem gravar nada pelo nome de dentro, e responder a `ler`,
 * `conferir` e `foto` sobre o documento. Quem baixa, roda o leitor de PDF e grava é o filho (`ponte/arquivo-baixado.mjs`).
 */
import { inflateRawSync } from 'node:zlib'

/** Teto do arquivo baixado: acima disto é apagado e o passo falha (uma DANFE tem dezenas de KB; um lote, poucos MB). */
export const MAX_BYTES_DO_ARQUIVO_BAIXADO = 25 * 1024 * 1024
/** Quantas páginas de um PDF têm o texto lido, e quantas viram foto. */
export const MAX_PAGINAS_LIDAS_DO_PDF = 40
export const MAX_FOTOS_DE_PAGINA = 12
/** Zip: quantos nomes entram na lista, quantos arquivos de dentro são lidos e o teto do que se descompacta (bomba de zip). */
export const MAX_ARQUIVOS_DO_ZIP = 60
export const MAX_LIDOS_DO_ZIP = 12
export const MAX_BYTES_POR_ARQUIVO_DO_ZIP = 15 * 1024 * 1024
export const MAX_BYTES_DESCOMPACTADOS = 40 * 1024 * 1024
/** Quanto de texto de um documento volta por passo `ler`: uma página de DANFE com 25 itens tem perto de 9 mil caracteres. */
export const MAX_TEXTO_DE_DOCUMENTO = 12_000
/** O texto guardado de um XML ou texto puro (o arquivo inteiro fica no disco). */
export const MAX_CARACTERES_POR_PARTE = 2_000_000

export type TipoDeArquivo = 'pdf' | 'zip' | 'xml' | 'texto' | 'binario'

/** O tipo pelo CONTEÚDO: `%PDF-`, `PK`, começo de XML, texto sem byte nulo. A extensão e o `Content-Type` não são prova. */
export function tipoDoArquivo(bytes: Uint8Array): TipoDeArquivo {
  const b = bytes
  // O PDF pode trazer lixo antes do cabeçalho (o leitor aceita até 1 KB): procura o `%PDF-` nesse começo.
  const comeco = Buffer.from(b.subarray(0, 1024)).toString('latin1')
  if (comeco.includes('%PDF-')) return 'pdf'
  if (
    b.length >= 4 &&
    b[0] === 0x50 &&
    b[1] === 0x4b &&
    ((b[2] === 0x03 && b[3] === 0x04) || (b[2] === 0x05 && b[3] === 0x06))
  )
    return 'zip'
  const amostra = b.subarray(0, 8192)
  if (amostra.includes(0)) return 'binario'
  const texto = Buffer.from(amostra).toString('latin1').replace(/^ï»¿/, '').trimStart()
  if (/^<\?xml\b|^<[A-Za-z_][\w:.-]*[\s>/]/.test(texto)) return 'xml'
  return 'texto'
}

/** UTF-8 quando é válido; senão ISO-8859-1, que é o que sistema legado brasileiro ainda entrega (e o que o prólogo do XML costuma dizer). */
export function decodificarTexto(bytes: Uint8Array): string {
  const semBom =
    bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
      ? bytes.subarray(3)
      : bytes
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(semBom)
  } catch {
    return Buffer.from(semBom).toString('latin1')
  }
}

/**
 * O nome com que o arquivo é gravado na prova: `NN-<nome>`, só com letras, números, ponto, traço e sublinhado. O nome sugerido vem do
 * servidor (`Content-Disposition`) e o de dentro de um zip vem de quem o montou: nenhum dos dois pode escolher pasta, subir com `..`
 * ou virar arquivo oculto.
 */
export function nomeSeguroDeArquivo(sugerido: string | undefined, indice: number): string {
  const base = String(sugerido ?? '')
    .split(/[\\/]/)
    .pop()!
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    // O Chromium troca a barra por "_" e deixa o `..` no nome sugerido: sem pasta já não sobe, mas ponto repetido não fica.
    .replace(/\.{2,}/g, '.')
    .replace(/[-_]*\.[-_]*/g, '.')
    .replace(/-{2,}/g, '-')
    .replace(/^[._-]+/, '')
    .replace(/[._-]+$/, '')
  const ponto = base.lastIndexOf('.')
  const ext = ponto > 0 && base.length - ponto <= 8 ? base.slice(ponto) : ''
  const corpo = (ext ? base.slice(0, ponto) : base).slice(0, 72) || 'arquivo'
  return `${String(indice).padStart(2, '0')}-${corpo}${ext}`
}

/**
 * Texto de PDF para um modelo ler: o `pdftotext -layout` alinha as colunas com dezenas de espaços (33 mil caracteres numa DANFE de 3
 * páginas). Três espaços seguidos bastam para dizer "outra coluna"; o resto é custo. Linhas em branco repetidas viram uma.
 */
export function compactarLinhas(texto: string): string {
  return texto
    .split('\n')
    .map((l) => l.replace(/\s+$/, '').replace(/ {3,}/g, '   '))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '')
}

/** As páginas de um PDF a partir da saída do `pdftotext` (uma quebra de página, `\f`, entre elas). */
export function paginasDoPdf(saida: string): string[] {
  const partes = saida.split('\f')
  if (partes.length > 1 && partes[partes.length - 1]!.trim() === '') partes.pop()
  return partes.map(compactarLinhas)
}

/**
 * XML numa tag por linha, com recuo: a NF-e vem numa linha só, e `ler` com `alvo` devolve as LINHAS em volta do que se procura. Valor
 * muito longo (certificado, assinatura) vira o tamanho: não é o que a prova lê, e são milhares de caracteres.
 */
export function formatarXml(xml: string): string {
  const pedacos = xml.replace(/>\s+</g, '><').match(/<[^>]*>|[^<]+/g) ?? []
  const linhas: string[] = []
  let nivel = 0
  const recuo = (): string => ' '.repeat(Math.min(nivel, 16))
  const valor = (t: string): string => {
    const v = t.trim()
    return v.length > 300 ? `…(${v.length} caracteres)` : v
  }
  for (let i = 0; i < pedacos.length; i++) {
    const t = pedacos[i]!
    if (t.startsWith('</')) {
      nivel = Math.max(0, nivel - 1)
      linhas.push(recuo() + t)
    } else if (t.startsWith('<?') || t.startsWith('<!') || t.endsWith('/>')) {
      linhas.push(recuo() + t)
    } else if (t.startsWith('<')) {
      const prox = pedacos[i + 1]
      const depois = pedacos[i + 2]
      if (prox !== undefined && !prox.startsWith('<') && depois?.startsWith('</')) {
        linhas.push(recuo() + t + valor(prox) + depois)
        i += 2
      } else if (prox?.startsWith('</')) {
        linhas.push(recuo() + t + prox)
        i += 1
      } else {
        linhas.push(recuo() + t)
        nivel++
      }
    } else if (t.trim()) {
      linhas.push(recuo() + valor(t))
    }
  }
  return linhas.join('\n')
}

// ------------------------------------------------------------------------------------------------ zip

export type EntradaDoZip = {
  nome: string
  /** Tamanho descompactado que o zip DECLARA (quem garante o teto é o `maxOutputLength` da descompactação). */
  bytes: number
  comprimido: number
  metodo: number
  deslocamento: number
  cifrada: boolean
  pasta: boolean
}

/**
 * A lista do zip, lida do diretório central. Nada é gravado aqui e nenhum nome de dentro vira caminho: é só o índice. Zip64 e zip em
 * várias partes ficam de fora (o motivo volta por extenso) — o lote de DANFEs de uma prova não chega perto de 4 GB.
 */
export function entradasDoZip(
  buf: Buffer
): { ok: true; entradas: EntradaDoZip[]; total: number } | { ok: false; motivo: string } {
  const minimo = Math.max(0, buf.length - 65_557)
  let fim = -1
  for (let i = buf.length - 22; i >= minimo; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      fim = i
      break
    }
  }
  if (fim < 0)
    return { ok: false, motivo: 'não achei o índice do zip (arquivo cortado ou não é zip)' }
  const total = buf.readUInt16LE(fim + 10)
  const inicio = buf.readUInt32LE(fim + 16)
  if (total === 0xffff || inicio === 0xffffffff)
    return { ok: false, motivo: 'é um zip64 (mais de 65 mil arquivos ou de 4 GB): não leio' }
  const entradas: EntradaDoZip[] = []
  let p = inicio
  for (let n = 0; n < total; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50)
      return { ok: false, motivo: 'o índice do zip está corrompido' }
    const flags = buf.readUInt16LE(p + 8)
    const nomeLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const comentarioLen = buf.readUInt16LE(p + 32)
    const bruto = buf.subarray(p + 46, p + 46 + nomeLen)
    // Bit 11: nome em UTF-8. Sem ele é a página de código do DOS; latin1 é a aproximação que não quebra.
    const nome = flags & 0x800 ? bruto.toString('utf8') : bruto.toString('latin1')
    if (entradas.length < MAX_ARQUIVOS_DO_ZIP) {
      entradas.push({
        nome,
        bytes: buf.readUInt32LE(p + 24),
        comprimido: buf.readUInt32LE(p + 20),
        metodo: buf.readUInt16LE(p + 10),
        deslocamento: buf.readUInt32LE(p + 42),
        cifrada: (flags & 1) === 1,
        pasta: nome.endsWith('/')
      })
    }
    p += 46 + nomeLen + extraLen + comentarioLen
  }
  return { ok: true, entradas, total }
}

/** O conteúdo de UMA entrada, na memória, com teto: o tamanho declarado pode mentir, então quem corta é a descompactação. */
export function extrairDoZip(
  buf: Buffer,
  e: EntradaDoZip,
  teto: number = MAX_BYTES_POR_ARQUIVO_DO_ZIP
): { ok: true; dados: Buffer } | { ok: false; motivo: string } {
  if (e.cifrada) return { ok: false, motivo: 'protegido por senha' }
  if (e.bytes > teto)
    return {
      ok: false,
      motivo: `grande demais (${tamanhoLegivel(e.bytes)}; o teto é ${tamanhoLegivel(teto)})`
    }
  const p = e.deslocamento
  if (p + 30 > buf.length || buf.readUInt32LE(p) !== 0x04034b50)
    return { ok: false, motivo: 'entrada corrompida' }
  const dados = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28)
  const fatia = buf.subarray(dados, dados + e.comprimido)
  if (fatia.length < e.comprimido) return { ok: false, motivo: 'entrada cortada' }
  try {
    if (e.metodo === 0)
      return fatia.length > teto
        ? { ok: false, motivo: 'grande demais' }
        : { ok: true, dados: Buffer.from(fatia) }
    if (e.metodo === 8) return { ok: true, dados: inflateRawSync(fatia, { maxOutputLength: teto }) }
    return { ok: false, motivo: `compactação que não leio (método ${e.metodo})` }
  } catch (err) {
    const m = String((err as Error)?.message ?? err)
    return {
      ok: false,
      motivo: /maxOutputLength|larger than/i.test(m)
        ? `grande demais (passa de ${tamanhoLegivel(teto)} descompactado)`
        : 'não descompactou (entrada corrompida)'
    }
  }
}

// ------------------------------------------------------------------------------------------------ o documento e as perguntas a ele

export type ParteDoDocumento = {
  nome: string
  tipo: TipoDeArquivo
  bytes: number
  /** PDF: o texto de cada página lida (até `MAX_PAGINAS_LIDAS_DO_PDF`), e quantas o arquivo tem. */
  paginas?: string[]
  totalDePaginas?: number
  /** XML e texto: o conteúdo (até `MAX_CARACTERES_POR_PARTE`). */
  texto?: string
  /** PDF: a foto de cada página (nomes na pasta da prova), na ordem. */
  fotos?: string[]
  /** Por que não foi lido: binário, leitor de PDF ausente, protegido, fora dos limites. */
  naoLido?: string
}

export type DocumentoBaixado = {
  /** Onde ficou, relativo à pasta da prova (`arquivos/01-danfe.pdf`). */
  arquivo: string
  nome: string
  tipo: TipoDeArquivo
  bytes: number
  /** Zip: os nomes de dentro (até `MAX_ARQUIVOS_DO_ZIP`) e quantos são ao todo. */
  entradas?: Array<{ nome: string; bytes: number }>
  totalDeEntradas?: number
  /** O que se lê: o próprio arquivo (uma parte) ou, no zip, cada arquivo de dentro. */
  partes: ParteDoDocumento[]
}

/** O que os passos `ler`, `conferir` e `foto` pedem de um documento. */
export type PedidoAoDocumento = {
  pagina?: number
  alvo?: string
  arquivo?: string
  exato?: boolean
}

export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}

const ROTULO: Record<TipoDeArquivo, string> = {
  pdf: 'PDF',
  zip: 'zip',
  xml: 'XML',
  texto: 'texto',
  binario: 'binário'
}

function descreverParte(p: ParteDoDocumento): string {
  const paginas =
    p.tipo === 'pdf' && p.totalDePaginas !== undefined ? `, ${p.totalDePaginas} página(s)` : ''
  return `"${p.nome}" (${ROTULO[p.tipo]}${paginas}, ${tamanhoLegivel(p.bytes)})${p.naoLido ? ` — NÃO LIDO: ${p.naoLido}` : ''}`
}

/** A linha que entra no `detalhe` do passo que baixou: o que veio, onde ficou e como ler. */
export function descreverDocumento(doc: DocumentoBaixado): string {
  const cabeca = `veio um ARQUIVO, não uma página: `
  if (doc.tipo === 'zip') {
    const lidas = doc.partes.filter((p) => !p.naoLido).length
    return `${cabeca}"${doc.nome}" (zip, ${doc.totalDeEntradas ?? doc.entradas?.length ?? 0} arquivo(s), ${tamanhoLegivel(doc.bytes)}), salvo em ${doc.arquivo}. Li ${lidas} de dentro — \`ler\` mostra a lista; \`ler\`/\`conferir\` com \`arquivo: "<parte do nome>"\` olham um deles.`
  }
  const parte = doc.partes[0]
  if (!parte || parte.naoLido)
    return `${cabeca}${parte ? descreverParte(parte) : `"${doc.nome}"`}, salvo em ${doc.arquivo}.`
  const fotos = parte.fotos?.length ? ` Foto das páginas: ${parte.fotos.join(', ')}.` : ''
  const como =
    parte.tipo === 'pdf'
      ? '`ler` devolve o texto (`pagina: N` para uma página, `alvo: "texto"` para o trecho em volta) e `conferir` procura nele'
      : '`ler` devolve o texto (`alvo: "texto"` para o trecho em volta) e `conferir` procura nele'
  return `${cabeca}${descreverParte(parte)}, salvo em ${doc.arquivo}.${fotos} ${como}.`
}

const normalizar = (s: string): string =>
  s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()

function escolherParte(
  doc: DocumentoBaixado,
  arquivo?: string
): { ok: true; parte: ParteDoDocumento } | { ok: false; motivo: string } {
  const nomes = doc.partes.map((p) => p.nome)
  if (arquivo) {
    if (doc.tipo !== 'zip')
      return {
        ok: false,
        motivo: `\`arquivo\` escolhe um arquivo de dentro de um zip, e o que foi baixado é "${doc.nome}" (${ROTULO[doc.tipo]})`
      }
    const quer = normalizar(arquivo)
    const achadas = doc.partes.filter((p) => normalizar(p.nome).includes(quer))
    // Nome inteiro ganha de pedaço: "nota.xml" não fica ambíguo por existir "nota.xml.sig".
    const escolhida =
      achadas.find((p) => normalizar(p.nome) === quer) ??
      (achadas.length === 1 ? achadas[0] : undefined)
    if (escolhida) return { ok: true, parte: escolhida }
    return {
      ok: false,
      motivo: achadas.length
        ? `"${arquivo}" casa com ${achadas.length} arquivos do zip: ${achadas
            .slice(0, 8)
            .map((p) => p.nome)
            .join(', ')} — diga mais do nome`
        : `não há "${arquivo}" no zip. O que li de dentro: ${nomes.slice(0, 20).join(', ') || 'nada'}`
    }
  }
  const primeira = doc.partes.find((p) => !p.naoLido) ?? doc.partes[0]
  if (!primeira) return { ok: false, motivo: `"${doc.nome}" não tem nada que eu leia` }
  return { ok: true, parte: primeira }
}

/** As linhas da parte (ou de uma página dela), com o número da página de cada uma quando é PDF. */
function linhasDaParte(
  parte: ParteDoDocumento,
  pagina?: number
): Array<{ pagina?: number; linha: string }> {
  if (parte.tipo === 'pdf') {
    const paginas = parte.paginas ?? []
    const quais = pagina !== undefined ? [pagina] : paginas.map((_, i) => i + 1)
    return quais.flatMap((n) =>
      (paginas[n - 1] ?? '').split('\n').map((linha) => ({ pagina: n, linha }))
    )
  }
  return (parte.texto ?? '').split('\n').map((linha) => ({ linha }))
}

function conferirPagina(parte: ParteDoDocumento, pagina: number | undefined): string | null {
  if (pagina === undefined) return null
  if (parte.tipo !== 'pdf')
    return `\`pagina\` só vale para PDF, e "${parte.nome}" é ${ROTULO[parte.tipo]}`
  const lidas = parte.paginas?.length ?? 0
  if (pagina < 1 || pagina > lidas) {
    const total = parte.totalDePaginas ?? lidas
    return `"${parte.nome}" tem ${total} página(s)${total > lidas ? ` (li as primeiras ${lidas})` : ''}; não há página ${pagina}`
  }
  return null
}

const cortar = (texto: string, teto: number, aviso: string): string =>
  texto.length > teto ? `${texto.slice(0, teto)}\n…(${aviso})` : texto

/**
 * O passo `ler` sobre o arquivo baixado. Sem nada: o documento do começo (PDF: páginas inteiras enquanto couberem; zip: a lista e o
 * começo do primeiro que li). `pagina`: aquela página. `alvo`: as linhas em volta de cada lugar em que o texto aparece — é como se
 * chega ao bloco de totais de um XML de 200 KB sem ler os 25 itens.
 */
export function lerDoDocumento(
  doc: DocumentoBaixado,
  pedido: PedidoAoDocumento = {},
  teto: number = MAX_TEXTO_DE_DOCUMENTO
): { ok: true; lido: string; detalhe: string } | { ok: false; motivo: string } {
  const escolha = escolherParte(doc, pedido.arquivo)
  if (!escolha.ok) return escolha
  const parte = escolha.parte
  const lista =
    doc.tipo === 'zip' && !pedido.arquivo
      ? `[${doc.nome} · zip · ${doc.totalDeEntradas ?? doc.partes.length} arquivo(s)]\n${doc.partes.map((p) => `- ${descreverParte(p)}`).join('\n')}${(doc.totalDeEntradas ?? 0) > doc.partes.length ? `\n- … e mais ${(doc.totalDeEntradas ?? 0) - doc.partes.length} que não abri` : ''}\n\n`
      : ''
  if (parte.naoLido) {
    if (lista) return { ok: true, lido: lista.trimEnd(), detalhe: `lista de "${doc.nome}"` }
    return { ok: false, motivo: `"${parte.nome}" não foi lido: ${parte.naoLido}` }
  }
  const problema = conferirPagina(parte, pedido.pagina)
  if (problema) return { ok: false, motivo: problema }
  const ehPdf = parte.tipo === 'pdf'
  const totalDePaginas = parte.totalDePaginas ?? parte.paginas?.length ?? 0
  const cabeca = `[${parte.nome} · ${ROTULO[parte.tipo]}${ehPdf ? ` · ${totalDePaginas} página(s)` : ''}]`

  if (pedido.alvo) {
    const quer = normalizar(pedido.alvo)
    const linhas = linhasDaParte(parte, pedido.pagina)
    const onde = linhas.flatMap((l, i) => (normalizar(l.linha).includes(quer) ? [i] : []))
    if (!onde.length) {
      return {
        ok: false,
        motivo: `não achei ${JSON.stringify(pedido.alvo)} em "${parte.nome}"${pedido.pagina ? `, página ${pedido.pagina}` : ''} (procuro linha por linha; texto que quebra de linha se acha por um pedaço menor)`
      }
    }
    // Duas linhas antes e 25 depois: o título do bloco e o bloco. Trechos que se encostam viram um só.
    const trechos: Array<[number, number]> = []
    for (const i of onde.slice(0, 6)) {
      const de = Math.max(0, i - 2)
      const ate = Math.min(linhas.length - 1, i + 25)
      const ultimo = trechos[trechos.length - 1]
      if (ultimo && de <= ultimo[1] + 1) ultimo[1] = Math.max(ultimo[1], ate)
      else trechos.push([de, ate])
    }
    const corpo = trechos
      .map(
        ([de, ate]) =>
          `--- ${linhas[de]!.pagina ? `página ${linhas[de]!.pagina}, ` : ''}linha ${de + 1} a ${ate + 1} ---\n${linhas
            .slice(de, ate + 1)
            .map((l) => l.linha)
            .join('\n')}`
      )
      .join('\n')
    const lido = cortar(
      `${cabeca}\n${corpo}`,
      teto,
      'cortado: peça um `alvo` mais específico ou uma `pagina`'
    )
    return {
      ok: true,
      lido,
      detalhe: `${onde.length} ocorrência(s) de ${JSON.stringify(pedido.alvo)} em "${parte.nome}"${onde.length > 6 ? ' (mostrei as 6 primeiras)' : ''}`
    }
  }

  if (ehPdf) {
    const paginas = parte.paginas ?? []
    if (!paginas.some((p) => p.trim())) {
      return {
        ok: true,
        lido: `${lista}${cabeca}\n(o PDF não tem texto: as páginas são imagem. Só as fotos servem de prova${parte.fotos?.length ? `: ${parte.fotos.join(', ')}` : ''}.)`,
        detalhe: `"${parte.nome}" sem texto`
      }
    }
    if (pedido.pagina !== undefined) {
      const texto = paginas[pedido.pagina - 1] ?? ''
      const lido = cortar(
        `${cabeca}\n=== página ${pedido.pagina} de ${totalDePaginas} ===\n${texto || '(página sem texto)'}`,
        teto,
        'página cortada: o resto se lê com `alvo: "<texto>"`, e `conferir` procura na página inteira'
      )
      return {
        ok: true,
        lido,
        detalhe: `página ${pedido.pagina} de ${totalDePaginas} de "${parte.nome}"`
      }
    }
    // Páginas inteiras enquanto couberem: página cortada no meio engana quem confere a última linha.
    let corpo = ''
    let vieram = 0
    for (const [i, texto] of paginas.entries()) {
      const bloco = `=== página ${i + 1} de ${totalDePaginas} ===\n${texto || '(página sem texto)'}\n`
      if (vieram > 0 && lista.length + cabeca.length + corpo.length + bloco.length > teto) break
      corpo += bloco
      vieram++
    }
    const faltam = totalDePaginas - vieram
    const resto =
      faltam > 0
        ? `(faltam ${faltam} página(s): \`ler\` com \`pagina: ${vieram + 1}\`${faltam > 1 ? ` até ${Math.min(totalDePaginas, paginas.length)}` : ''}${totalDePaginas > paginas.length ? `; só li o texto das primeiras ${paginas.length}` : ''})`
        : ''
    const lido = cortar(
      `${lista}${cabeca}\n${corpo}${resto}`.trimEnd(),
      teto + 400,
      'página cortada: o resto se lê com `alvo: "<texto>"`, e `conferir` procura na página inteira'
    )
    return {
      ok: true,
      lido,
      detalhe: `${vieram} de ${totalDePaginas} página(s) de "${parte.nome}"`
    }
  }

  const texto = parte.texto ?? ''
  const lido = cortar(
    `${lista}${cabeca}\n${texto || '(vazio)'}`,
    teto,
    `cortado em ${teto} de ${texto.length} caracteres: o resto se lê com \`alvo: "<texto>"\`, e \`conferir\` procura no arquivo inteiro`
  )
  return { ok: true, lido, detalhe: `"${parte.nome}" (${texto.length} caracteres)` }
}

/**
 * O passo `conferir` sobre o arquivo baixado: o texto está nele? Sem `exato`, espaço e caixa não contam (o PDF alinha coluna com
 * espaço, e o texto pode quebrar de linha). No zip sem `arquivo`, procura em todos os que li.
 */
export function documentoConfere(
  doc: DocumentoBaixado,
  texto: string,
  pedido: PedidoAoDocumento = {}
): { ok: true; confere: boolean; onde: string } | { ok: false; motivo: string } {
  const emTodas = doc.tipo === 'zip' && !pedido.arquivo
  let partes: ParteDoDocumento[]
  if (emTodas) {
    partes = doc.partes.filter((p) => !p.naoLido)
    if (!partes.length)
      return {
        ok: false,
        motivo: `nada de "${doc.nome}" foi lido: ${doc.partes[0]?.naoLido ?? 'zip vazio'}`
      }
  } else {
    const escolha = escolherParte(doc, pedido.arquivo)
    if (!escolha.ok) return escolha
    if (escolha.parte.naoLido)
      return { ok: false, motivo: `"${escolha.parte.nome}" não foi lido: ${escolha.parte.naoLido}` }
    partes = [escolha.parte]
  }
  for (const parte of partes) {
    const problema = conferirPagina(parte, pedido.pagina)
    if (problema) {
      if (emTodas) continue
      return { ok: false, motivo: problema }
    }
    const inteiro = linhasDaParte(parte, pedido.pagina)
      .map((l) => l.linha)
      .join('\n')
    const achou = pedido.exato
      ? inteiro.includes(texto)
      : normalizar(inteiro).includes(normalizar(texto))
    if (achou)
      return {
        ok: true,
        confere: true,
        onde: `"${parte.nome}"${pedido.pagina ? `, página ${pedido.pagina}` : ''}`
      }
  }
  const onde = emTodas
    ? `nos ${partes.length} arquivo(s) lidos de "${doc.nome}"`
    : `"${partes[0]!.nome}"${pedido.pagina ? `, página ${pedido.pagina}` : ''}`
  return { ok: true, confere: false, onde }
}

/** O passo `foto` sobre o arquivo baixado: a foto da página pedida (a 1ª sem `pagina`). Texto e XML não têm foto, e isso não é falha. */
export function fotoDoDocumento(
  doc: DocumentoBaixado,
  pedido: PedidoAoDocumento = {}
): { ok: true; foto: string | null; detalhe: string } | { ok: false; motivo: string } {
  const escolha = escolherParte(doc, pedido.arquivo)
  if (!escolha.ok) return escolha
  const parte = escolha.parte
  if (parte.tipo !== 'pdf' || parte.naoLido)
    return {
      ok: true,
      foto: null,
      detalhe: `"${parte.nome}" é ${ROTULO[parte.tipo]}: não tem foto — o arquivo está em ${doc.arquivo}`
    }
  const fotos = parte.fotos ?? []
  const n = pedido.pagina ?? 1
  const total = parte.totalDePaginas ?? fotos.length
  if (n < 1 || n > total)
    return { ok: false, motivo: `"${parte.nome}" tem ${total} página(s); não há página ${n}` }
  const foto = fotos[n - 1]
  if (!foto)
    return {
      ok: true,
      foto: null,
      detalhe: `a página ${n} de "${parte.nome}" não foi fotografada (fotografo as ${MAX_FOTOS_DE_PAGINA} primeiras)`
    }
  return { ok: true, foto, detalhe: `página ${n} de ${total} de "${parte.nome}"` }
}

/** O que o resultado da prova guarda de cada arquivo baixado (para o resumo e para quem abre a pasta). */
export function resumoDoArquivo(doc: DocumentoBaixado): string {
  if (doc.tipo === 'zip')
    return `${doc.arquivo} (zip, ${doc.totalDeEntradas ?? doc.partes.length} arquivo(s), ${tamanhoLegivel(doc.bytes)})`
  const p = doc.partes[0]
  const paginas =
    p?.tipo === 'pdf' && p.totalDePaginas !== undefined ? `, ${p.totalDePaginas} página(s)` : ''
  return `${doc.arquivo} (${ROTULO[doc.tipo]}${paginas}, ${tamanhoLegivel(doc.bytes)})${p?.naoLido ? ` — não lido: ${p.naoLido}` : ''}`
}
