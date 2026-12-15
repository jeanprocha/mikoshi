/**
 * O arquivo que a tela BAIXA (14/12, Reforma, task 22577: a DANFE é um PDF servido como download e a QA fechou 0 de 9 critérios como
 * "não testável aqui"). O navegador da prova (`navegador.mjs`) recebe o download, grava em `<pasta da prova>/arquivos/` e chama
 * `lerArquivoBaixado`, que devolve o DOCUMENTO: o texto por página do PDF, o XML numa tag por linha, a lista e o conteúdo do zip.
 * Quem responde a `ler`, `conferir` e `foto` sobre ele é a parte pura (`src/main/arquivoBaixado.ts`, pelo bundle).
 *
 * O PDF é lido pelo poppler (`pdftotext -layout`, `pdfinfo`, `pdftoppm`), que tem de estar instalado na máquina (`poppler-utils`).
 * Sem ele o arquivo fica salvo e o passo diz o que falta: nunca inventa o conteúdo. Os comandos recebem só o caminho que ESTE módulo
 * montou (nome saneado, dentro da pasta da prova), por `execFile`, sem shell.
 */
import { execFile } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  decodificarTexto,
  entradasDoZip,
  extrairDoZip,
  formatarXml,
  mascararTexto,
  nomeSeguroDeArquivo,
  paginasDoPdf,
  tipoDoArquivo,
  MAX_BYTES_DESCOMPACTADOS,
  MAX_CARACTERES_POR_PARTE,
  MAX_FOTOS_DE_PAGINA,
  MAX_LIDOS_DO_ZIP,
  MAX_PAGINAS_LIDAS_DO_PDF
} from './navegador.bundle.mjs'

const SEM_LEITOR =
  'esta máquina não tem o leitor de PDF (`pdftotext`, do pacote poppler-utils); o arquivo ficou salvo, mas o texto não foi lido — relate este bloqueio literal: quem instala é o Jean'

/** Um comando do poppler, sem shell, com teto de tempo e de saída. `semLeitor`: o programa não existe nesta máquina. */
function rodar(comando, args, { ms = 25_000, max = 32 * 1024 * 1024 } = {}) {
  return new Promise((ok) => {
    execFile(
      comando,
      args,
      {
        timeout: ms,
        maxBuffer: max,
        encoding: 'utf8',
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' }
      },
      (e, stdout, stderr) => {
        ok({
          ok: !e,
          semLeitor: e?.code === 'ENOENT',
          saida: String(stdout ?? ''),
          erro:
            String(stderr ?? e?.message ?? '')
              .split('\n')
              .find((l) => l.trim()) ?? ''
        })
      }
    )
  })
}

/**
 * Lê um PDF que já está no disco: quantas páginas, o texto de cada uma (com as colunas) e, se `fotos`, a foto das primeiras. As fotos
 * vão para `pastaDasFotos` como `<prefixo>-pN.png`: é a prova que uma pessoa abre — o texto não diz se uma linha ficou coberta.
 */
export async function lerPdf(
  caminho,
  { pastaDasFotos, prefixo, fotos = MAX_FOTOS_DE_PAGINA, ms = 25_000 } = {}
) {
  const info = await rodar('pdfinfo', [caminho], { ms })
  if (info.semLeitor) return { naoLido: SEM_LEITOR }
  if (!info.ok)
    return {
      naoLido: `o leitor de PDF recusou o arquivo (${info.erro.slice(0, 160) || 'sem mensagem'}) — PDF com senha ou corrompido`
    }
  const totalDePaginas = Number(/^Pages:\s+(\d+)/m.exec(info.saida)?.[1] ?? 0)
  const texto = await rodar(
    'pdftotext',
    ['-layout', '-enc', 'UTF-8', '-f', '1', '-l', String(MAX_PAGINAS_LIDAS_DO_PDF), caminho, '-'],
    { ms }
  )
  if (!texto.ok)
    return {
      totalDePaginas,
      naoLido: texto.semLeitor
        ? SEM_LEITOR
        : `o texto do PDF não saiu (${texto.erro.slice(0, 160) || 'sem mensagem'})`
    }
  const paginas = paginasDoPdf(texto.saida)
  const nomes = []
  if (fotos > 0 && pastaDasFotos && prefixo) {
    // 110 pontos por polegada: uma A4 fica com 910 × 1287 px — dá para ler o corpo 6 da DANFE sem pesar a pasta da prova.
    const r = await rodar(
      'pdftoppm',
      [
        '-png',
        '-r',
        '110',
        '-f',
        '1',
        '-l',
        String(Math.min(fotos, totalDePaginas || fotos)),
        caminho,
        join(pastaDasFotos, `${prefixo}-p`)
      ],
      { ms }
    )
    if (r.ok) {
      // O pdftoppm grava `<prefixo>-p-N.png`, com zeros à esquerda conforme o total de páginas (`-1` ou `-01`): ordena pelo NÚMERO e
      // renomeia para `<prefixo>-pN.png`, que é o nome que o passo e o resumo dizem.
      const achadas = readdirSync(pastaDasFotos)
        .map((f) => ({ f, n: new RegExp(`^${prefixo}-p-0*(\\d+)\\.png$`).exec(f)?.[1] }))
        .filter((x) => x.n !== undefined)
        .sort((a, b) => Number(a.n) - Number(b.n))
      for (const { f, n } of achadas) {
        const nome = `${prefixo}-p${Number(n)}.png`
        renameSync(join(pastaDasFotos, f), join(pastaDasFotos, nome))
        nomes.push(nome)
      }
    }
  }
  return { totalDePaginas: totalDePaginas || paginas.length, paginas, fotos: nomes }
}

/** O texto de um XML ou de um arquivo de texto, pronto para ler em linhas. */
function textoDe(bytes, tipo) {
  const bruto = decodificarTexto(bytes).slice(0, MAX_CARACTERES_POR_PARTE)
  return tipo === 'xml' ? formatarXml(bruto) : bruto.replace(/\r\n?/g, '\n')
}

/** O texto inteiro de uma parte, para o `.txt` que fica ao lado do arquivo (quem revisa a prova lê sem precisar de leitor de PDF). */
function textoParaODisco(parte) {
  if (parte.naoLido) return `(não lido: ${parte.naoLido})`
  if (parte.tipo === 'pdf')
    return (parte.paginas ?? [])
      .map(
        (p, i) => `=== página ${i + 1} de ${parte.totalDePaginas ?? parte.paginas.length} ===\n${p}`
      )
      .join('\n\n')
  return parte.texto ?? ''
}

/**
 * Monta o documento de um arquivo já gravado em `<pasta>/<arquivoRelativo>`. `indice` numera as fotos e a pasta do zip; `segredos`
 * mascara o `.txt` (o que volta ao agente é mascarado de novo por quem chama).
 */
export async function lerArquivoBaixado({
  pasta,
  arquivoRelativo,
  nome,
  indice,
  segredos = [],
  ms = 25_000
}) {
  const caminho = join(pasta, arquivoRelativo)
  const bytes = readFileSync(caminho)
  const tipo = tipoDoArquivo(bytes)
  const numero = String(indice).padStart(2, '0')
  const doc = { arquivo: arquivoRelativo, nome, tipo, bytes: bytes.length, partes: [] }
  const gravarTexto = (relativo, parte) => {
    try {
      writeFileSync(
        join(pasta, `${relativo}.txt`),
        mascararTexto(textoParaODisco(parte), segredos) + '\n',
        'utf8'
      )
    } catch {
      // o `.txt` é conforto de quem revisa; sem ele a prova continua valendo
    }
  }

  if (tipo === 'pdf') {
    const lido = await lerPdf(caminho, { pastaDasFotos: pasta, prefixo: `arquivo-${numero}`, ms })
    const parte = { nome, tipo, bytes: bytes.length, ...lido }
    doc.partes.push(parte)
    gravarTexto(arquivoRelativo, parte)
    return doc
  }
  if (tipo === 'xml' || tipo === 'texto') {
    const parte = { nome, tipo, bytes: bytes.length, texto: textoDe(bytes, tipo) }
    doc.partes.push(parte)
    if (tipo === 'xml') gravarTexto(arquivoRelativo, parte)
    return doc
  }
  if (tipo === 'binario') {
    doc.partes.push({
      nome,
      tipo,
      bytes: bytes.length,
      naoLido: 'não é PDF, XML, texto nem zip: não sei ler este tipo de arquivo (ele ficou salvo)'
    })
    return doc
  }

  // zip: cada arquivo de dentro é extraído NA MEMÓRIA e gravado com nome que este módulo monta — o nome de dentro nunca vira caminho.
  const indiceDoZip = entradasDoZip(bytes)
  if (!indiceDoZip.ok) {
    doc.partes.push({ nome, tipo, bytes: bytes.length, naoLido: indiceDoZip.motivo })
    return doc
  }
  const arquivos = indiceDoZip.entradas.filter((e) => !e.pasta)
  doc.entradas = arquivos.map((e) => ({ nome: e.nome, bytes: e.bytes }))
  doc.totalDeEntradas = indiceDoZip.total - indiceDoZip.entradas.filter((e) => e.pasta).length
  const pastaDoZip = `arquivos/${numero}-zip`
  let descompactado = 0
  let pdfsComFoto = 0
  for (const [i, e] of arquivos.entries()) {
    const base = { nome: e.nome, tipo: 'binario', bytes: e.bytes }
    if (i >= MAX_LIDOS_DO_ZIP) {
      doc.partes.push({
        ...base,
        naoLido: `fora do limite: abro os ${MAX_LIDOS_DO_ZIP} primeiros arquivos de um zip`
      })
      continue
    }
    if (descompactado + e.bytes > MAX_BYTES_DESCOMPACTADOS) {
      doc.partes.push({ ...base, naoLido: 'o zip descompactado passa do teto' })
      continue
    }
    const extraido = extrairDoZip(bytes, e)
    if (!extraido.ok) {
      doc.partes.push({ ...base, naoLido: extraido.motivo })
      continue
    }
    descompactado += extraido.dados.length
    const tipoDeDentro = tipoDoArquivo(extraido.dados)
    const parte = { nome: e.nome, tipo: tipoDeDentro, bytes: extraido.dados.length }
    if (tipoDeDentro === 'pdf') {
      mkdirSync(join(pasta, pastaDoZip), { recursive: true })
      const relativo = `${pastaDoZip}/${nomeSeguroDeArquivo(e.nome, i + 1)}`
      writeFileSync(join(pasta, relativo), extraido.dados)
      // Foto só dos três primeiros PDFs do lote (quatro páginas cada): o lote inteiro em foto encheria a pasta e o tempo da prova.
      const comFoto = pdfsComFoto < 3
      if (comFoto) pdfsComFoto++
      Object.assign(
        parte,
        await lerPdf(join(pasta, relativo), {
          pastaDasFotos: pasta,
          prefixo: `arquivo-${numero}-${String(i + 1).padStart(2, '0')}`,
          fotos: comFoto ? 4 : 0,
          ms
        })
      )
      gravarTexto(relativo, parte)
    } else if (tipoDeDentro === 'xml' || tipoDeDentro === 'texto') {
      parte.texto = textoDe(extraido.dados, tipoDeDentro)
    } else {
      parte.naoLido =
        tipoDeDentro === 'zip'
          ? 'é outro zip: não abro zip dentro de zip'
          : 'tipo de arquivo que não sei ler'
    }
    doc.partes.push(parte)
  }
  return doc
}
