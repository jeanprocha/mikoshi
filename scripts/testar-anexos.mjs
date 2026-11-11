#!/usr/bin/env node
/**
 * TESTE SECO de `src/shared/anexos.ts`, `src/main/anexos.ts` e da parte de
 * `src/main/conversas.ts` que reconstrói anexos do histórico (G.13 §10,
 * docs/G13-PALCO-NO-USO-REAL.md §10 — "Anexos na conversa").
 *
 * Seco: nenhum agente de verdade, nenhum IPC. `guardarAnexos` é a única
 * exceção — grava de VERDADE numa pasta temporária (`dist-teste/anexos-*`),
 * apagada no fim, mesmo espírito de `testar-documentos.mjs` bloco 6.
 *
 * O que prova, em ordem:
 *  1. `categoriaDoAnexo`/`limiteDoAnexo`: as quatro categorias, pela
 *     extensão E pelo mime; svg/html caem em "outro" (G.13 §10 só lista
 *     "texto, markdown, código, json e csv" entre os embutidos).
 *  2. `formatarTamanho`/`tamanhoBase64`: MB/KB com vírgula, tamanho real do
 *     base64 (com e sem padding).
 *  3. `validarAnexos`: cada teto (imagem 5 MB, pdf 30 MB, texto 200 KB,
 *     outro 20 MB), nome vazio, arquivo vazio, o décimo-primeiro anexo.
 *  4. `nomeSeguroNoWindows` (`main/downloads.ts`) reaproveitado por
 *     `caminhoDoAnexo` — mesma régua de sempre.
 *  5. `montarBlocos`: os quatro caminhos (imagem, pdf, texto embutido,
 *     link), a ORDEM (texto do Jean primeiro), o `media_type` real, texto
 *     vazio não vira bloco.
 *  6. `guardarAnexos`: grava de verdade em `AAAA-MM-DD/hhmmss-<nome
 *     seguro>`, conteúdo bate byte a byte.
 *  7. `paraItensDeHistorico` (`main/conversas.ts`) com `content` array: uma
 *     mensagem com blocos texto+anexo (embutido, link, imagem, pdf) vira um
 *     item `jean` com `texto` limpo (sem as linhas "Anexo «…") e `anexos`
 *     pelos nomes certos; mensagem SÓ com anexo (texto vazio) ainda vira
 *     item; histórico antigo (`content` string) continua intacto.
 *
 * Rode com `npm run test:anexos`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'anexos-'))

function bundlar(entrada, nome, externos = []) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: [...externos, ...EXTERNOS_DE_TESTE],
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const {
  categoriaDoAnexo,
  limiteDoAnexo,
  formatarTamanho,
  tamanhoBase64,
  validarAnexos,
  TETO_IMAGEM,
  TETO_PDF,
  TETO_TEXTO,
  TETO_OUTRO,
  MAX_ANEXOS
} = await import(pathToFileURL(bundlar('src/shared/anexos.ts', 'anexos-shared')).href)

const { nomeSeguroNoWindows } = await import(
  pathToFileURL(bundlar('src/main/downloads.ts', 'downloads')).href
)

const { caminhoDoAnexo, guardarAnexos, montarBlocos } = await import(
  pathToFileURL(bundlar('src/main/anexos.ts', 'anexos-main')).href
)

const { paraItensDeHistorico } = await import(
  pathToFileURL(bundlar('src/main/conversas.ts', 'conversas', ['@anthropic-ai/claude-agent-sdk']))
    .href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

console.log('\n1. categoriaDoAnexo / limiteDoAnexo')
{
  ok(categoriaDoAnexo('image/png', 'print.png') === 'imagem', 'png + mime image/png: imagem')
  ok(categoriaDoAnexo('image/jpeg', 'foto.jpg') === 'imagem', 'jpg + mime image/jpeg: imagem')
  ok(categoriaDoAnexo('application/pdf', 'relatorio.pdf') === 'pdf', 'pdf: pdf')
  ok(categoriaDoAnexo('text/markdown', 'notas.md') === 'texto', 'md: texto embutido')
  ok(categoriaDoAnexo('text/plain', 'notas.txt') === 'texto', 'txt: texto embutido')
  ok(categoriaDoAnexo('application/json', 'dados.json') === 'texto', 'json: texto embutido')
  ok(categoriaDoAnexo('text/csv', 'tabela.csv') === 'texto', 'csv: texto embutido')
  ok(categoriaDoAnexo('', 'index.ts') === 'texto', 'código (ts): texto embutido')
  ok(
    categoriaDoAnexo('image/svg+xml', 'diagrama.svg') === 'outro',
    'svg: outro (G.13 §10 não lista svg entre os embutidos, e a API não aceita svg como imagem)'
  )
  ok(categoriaDoAnexo('text/html', 'pagina.html') === 'outro', 'html: outro (não listado)')
  ok(
    categoriaDoAnexo(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'proposta.docx'
    ) === 'outro',
    'docx: outro'
  )
  ok(categoriaDoAnexo('application/zip', 'pacote.zip') === 'outro', 'zip: outro')
  ok(
    categoriaDoAnexo('image/png', 'sem-extensao') === 'imagem',
    'sem extensão reconhecida, mime de imagem ainda vale (cai no fallback por mime)'
  )

  ok(limiteDoAnexo('image/png', 'a.png') === TETO_IMAGEM, 'teto imagem')
  ok(limiteDoAnexo('application/pdf', 'a.pdf') === TETO_PDF, 'teto pdf')
  ok(limiteDoAnexo('text/plain', 'a.txt') === TETO_TEXTO, 'teto texto')
  ok(limiteDoAnexo('application/zip', 'a.zip') === TETO_OUTRO, 'teto outro')
  ok(TETO_IMAGEM === 5 * 1024 * 1024, 'imagem: 5 MB')
  ok(TETO_PDF === 30 * 1024 * 1024, 'pdf: 30 MB')
  ok(TETO_TEXTO === 200 * 1024, 'texto: 200 KB')
  ok(MAX_ANEXOS === 10, 'máximo 10 anexos por mensagem')
}

console.log('\n2. formatarTamanho / tamanhoBase64')
{
  ok(formatarTamanho(5 * 1024 * 1024) === '5 MB', `5 MB: ${formatarTamanho(5 * 1024 * 1024)}`)
  ok(
    formatarTamanho(1.5 * 1024 * 1024) === '1,5 MB',
    `1,5 MB com vírgula: ${formatarTamanho(1.5 * 1024 * 1024)}`
  )
  ok(formatarTamanho(200 * 1024) === '200 KB', `200 KB: ${formatarTamanho(200 * 1024)}`)

  const base64SemPadding = Buffer.from('abc').toString('base64') // 3 bytes, sem '='
  ok(tamanhoBase64(base64SemPadding) === 3, `sem padding: ${tamanhoBase64(base64SemPadding)}`)
  const base64UmPadding = Buffer.from('ab').toString('base64') // 2 bytes, um '='
  ok(tamanhoBase64(base64UmPadding) === 2, `um '=': ${tamanhoBase64(base64UmPadding)}`)
  const base64DoisPadding = Buffer.from('a').toString('base64') // 1 byte, dois '=='
  ok(tamanhoBase64(base64DoisPadding) === 1, `dois '==': ${tamanhoBase64(base64DoisPadding)}`)
  const grande = Buffer.alloc(10_000, 65).toString('base64')
  ok(tamanhoBase64(grande) === 10_000, `10000 bytes reais: ${tamanhoBase64(grande)}`)
  ok(tamanhoBase64('') === 0, 'vazio: 0')
}

console.log('\n3. validarAnexos — teto por categoria, nome/arquivo vazio, o décimo-primeiro')
{
  const base64Curto = Buffer.from('x').toString('base64')
  const imagemOk = { nome: 'a.png', mime: 'image/png', tamanho: 1024, base64: base64Curto }
  const imagemGrande = {
    nome: 'b.png',
    mime: 'image/png',
    tamanho: TETO_IMAGEM + 1,
    base64: base64Curto
  }
  const pdfGrande = {
    nome: 'c.pdf',
    mime: 'application/pdf',
    tamanho: TETO_PDF + 1,
    base64: base64Curto
  }
  const textoGrande = {
    nome: 'd.txt',
    mime: 'text/plain',
    tamanho: TETO_TEXTO + 1,
    base64: base64Curto
  }
  const semNome = { nome: '', mime: 'text/plain', tamanho: 10, base64: base64Curto }
  const vazio = { nome: 'e.txt', mime: 'text/plain', tamanho: 0, base64: '' }

  const erros = validarAnexos([imagemOk, imagemGrande, pdfGrande, textoGrande, semNome, vazio])
  ok(erros[0] === null, 'anexo válido: sem erro')
  ok(typeof erros[1] === 'string' && erros[1].includes('teto'), `imagem grande: ${erros[1]}`)
  ok(typeof erros[2] === 'string' && erros[2].includes('teto'), `pdf grande: ${erros[2]}`)
  ok(typeof erros[3] === 'string' && erros[3].includes('teto'), `texto grande: ${erros[3]}`)
  ok(typeof erros[4] === 'string', `sem nome: ${erros[4]}`)
  ok(typeof erros[5] === 'string', `arquivo vazio: ${erros[5]}`)

  const onze = Array.from({ length: 11 }, (_, i) => ({
    nome: `f${i}.txt`,
    mime: 'text/plain',
    tamanho: 10,
    base64: base64Curto
  }))
  const errosOnze = validarAnexos(onze)
  ok(
    errosOnze.slice(0, 10).every((e) => e === null),
    'os dez primeiros: sem erro'
  )
  ok(
    typeof errosOnze[10] === 'string' && errosOnze[10].includes('máximo'),
    `o décimo-primeiro: ${errosOnze[10]}`
  )
}

console.log('\n4. caminhoDoAnexo — mesma régua de nomeSeguroNoWindows')
{
  const agora = new Date(2026, 8, 11, 9, 5, 3) // 2026-09-11 09:05:03 (mês 0-based)
  const caminho = caminhoDoAnexo('C:\\Users\\pierr\\Mikoshi\\anexos', 'a<b>c.txt', agora).replace(
    /\\/g,
    '/'
  )
  ok(
    caminho === 'C:/Users/pierr/Mikoshi/anexos/2026-09-11/090503-abc.txt',
    `AAAA-MM-DD/hhmmss-<nome seguro>: ${caminho}`
  )
  ok(
    nomeSeguroNoWindows('a<b>c.txt') === 'abc.txt',
    'nomeSeguroNoWindows reaproveitado de downloads.ts'
  )
}

console.log('\n5. montarBlocos — os quatro caminhos, ordem, media_type')
{
  const guardados = [
    {
      nome: 'print.png',
      mime: 'image/png',
      tamanho: 3,
      base64: Buffer.from('abc').toString('base64'),
      caminho: 'C:/Mikoshi/anexos/2026-09-11/090000-print.png'
    },
    {
      nome: 'relatorio.pdf',
      mime: 'application/pdf',
      tamanho: 3,
      base64: Buffer.from('pdf').toString('base64'),
      caminho: 'C:/Mikoshi/anexos/2026-09-11/090001-relatorio.pdf'
    },
    {
      nome: 'notas.md',
      mime: 'text/markdown',
      tamanho: 12,
      base64: Buffer.from('# Título\ntexto').toString('base64'),
      caminho: 'C:/Mikoshi/anexos/2026-09-11/090002-notas.md'
    },
    {
      nome: 'planilha.xlsx',
      mime: 'application/vnd.ms-excel',
      tamanho: 3,
      base64: Buffer.from('xls').toString('base64'),
      caminho: 'C:/Mikoshi/anexos/2026-09-11/090003-planilha.xlsx'
    }
  ]
  const blocos = montarBlocos('olha isso', guardados)
  ok(blocos.length === 5, `texto + 4 anexos = 5 blocos: ${blocos.length}`)
  ok(blocos[0].type === 'text' && blocos[0].text === 'olha isso', 'bloco 0: texto do Jean primeiro')

  ok(blocos[1].type === 'image', 'bloco 1 (png): tipo image')
  ok(
    blocos[1].source.type === 'base64' && blocos[1].source.media_type === 'image/png',
    `bloco 1: media_type real (${blocos[1].source.media_type})`
  )
  ok(blocos[1].source.data === Buffer.from('abc').toString('base64'), 'bloco 1: base64 intacto')

  ok(blocos[2].type === 'document', 'bloco 2 (pdf): tipo document')
  ok(blocos[2].source.media_type === 'application/pdf', 'bloco 2: media_type application/pdf')

  ok(blocos[3].type === 'text', 'bloco 3 (md): tipo text (embutido)')
  ok(
    blocos[3].text.startsWith('Anexo «notas.md» (guardado em'),
    `bloco 3: prefixo "Anexo «nome»": ${blocos[3].text.slice(0, 40)}`
  )
  ok(blocos[3].text.includes('# Título\ntexto'), 'bloco 3: conteúdo decodificado embutido')

  ok(blocos[4].type === 'text', 'bloco 4 (xlsx): tipo text (link)')
  ok(
    blocos[4].text.startsWith('Anexo «planilha.xlsx» guardado em'),
    `bloco 4: prefixo "Anexo «nome» guardado em": ${blocos[4].text.slice(0, 45)}`
  )
  ok(
    !blocos[4].text.includes(Buffer.from('xls').toString('base64')),
    'bloco 4: nunca embute o conteúdo binário (só o nome/caminho/mime/tamanho)'
  )

  const semTexto = montarBlocos('', guardados.slice(0, 1))
  ok(
    semTexto.length === 1 && semTexto[0].type === 'image',
    'texto vazio: nenhum bloco de texto do Jean, só o anexo (G.13 §10: "texto vazio com anexo também envia")'
  )

  const jpegSemMimeCerto = montarBlocos('', [
    {
      nome: 'foto.jpg',
      mime: 'image/jpg',
      tamanho: 3,
      base64: Buffer.from('abc').toString('base64'),
      caminho: 'x'
    }
  ])
  ok(
    jpegSemMimeCerto[0].source.media_type === 'image/jpeg',
    `mime 'image/jpg' inválido → cai na extensão: ${jpegSemMimeCerto[0].source.media_type}`
  )
}

console.log('\n6. guardarAnexos — grava de verdade numa pasta temporária')
{
  const pastaAnexos = mkdtempSync(join(dir, 'guardados-'))
  const agora = new Date(2026, 8, 11, 14, 30, 0)
  const conteudo = 'conteúdo de verdade, com acento'
  const anexo = {
    nome: 'notas ecom espaço.txt',
    mime: 'text/plain',
    tamanho: Buffer.byteLength(conteudo, 'utf8'),
    base64: Buffer.from(conteudo, 'utf8').toString('base64')
  }
  const [guardado] = guardarAnexos(pastaAnexos, [anexo], agora)
  ok(
    guardado.caminho.replace(/\\/g, '/').includes('/2026-09-11/143000-'),
    `caminho com AAAA-MM-DD/hhmmss-: ${guardado.caminho}`
  )
  const lido = readFileSync(guardado.caminho, 'utf8')
  ok(lido === conteudo, `conteúdo gravado bate byte a byte: "${lido}"`)
}

console.log('\n7. paraItensDeHistorico — content array com anexo (G.13 §10)')
{
  const mensagens = [
    // texto + anexo embutido (md) + anexo link (xlsx) + imagem + pdf, tudo
    // na mesma mensagem — o texto do Jean sobrevive, as linhas "Anexo «" não.
    {
      type: 'user',
      uuid: 'u1',
      message: {
        role: 'user',
        content: [
          { type: 'text', text: 'olha os arquivos' },
          {
            type: 'text',
            text: 'Anexo «notas.md» (guardado em C:/x/notas.md):\n```\n# Título\n```'
          },
          {
            type: 'text',
            text: 'Anexo «planilha.xlsx» guardado em C:/x/planilha.xlsx (application/vnd.ms-excel, 3 KB) — abra com as ferramentas se precisar'
          },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'abc' } },
          {
            type: 'document',
            source: { type: 'base64', media_type: 'application/pdf', data: 'xyz' }
          }
        ]
      }
    },
    // texto vazio, SÓ anexo — ainda vira item jean (G.13 §10: "texto vazio com anexo também envia").
    {
      type: 'user',
      uuid: 'u2',
      message: {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'qqq' } }
        ]
      }
    },
    // histórico antigo (content string, sem anexo nenhum) — continua intacto.
    {
      type: 'user',
      uuid: 'u3',
      message: { role: 'user', content: 'mensagem de antes do G.13 §10' }
    }
  ]
  const timestamps = new Map([
    ['u1', 1000],
    ['u2', 2000],
    ['u3', 3000]
  ])
  const itens = paraItensDeHistorico(mensagens, timestamps)

  ok(itens.length === 3, `3 itens: ${itens.length}`)

  ok(
    itens[0].tipo === 'jean' && itens[0].texto === 'olha os arquivos',
    `item 1: texto sem as linhas de anexo — "${itens[0].texto}"`
  )
  ok(
    JSON.stringify(itens[0].anexos) ===
      JSON.stringify([
        { nome: 'notas.md', mime: '' },
        { nome: 'planilha.xlsx', mime: '' },
        { nome: '[imagem]', mime: 'image/png' },
        { nome: '[pdf]', mime: 'application/pdf' }
      ]),
    `item 1: anexos pelos nomes certos — ${JSON.stringify(itens[0].anexos)}`
  )

  ok(itens[1].tipo === 'jean' && itens[1].texto === '', 'item 2: texto vazio')
  ok(
    JSON.stringify(itens[1].anexos) === JSON.stringify([{ nome: '[imagem]', mime: 'image/jpeg' }]),
    `item 2: só a imagem — ${JSON.stringify(itens[1].anexos)}`
  )

  ok(
    itens[2].tipo === 'jean' && itens[2].texto === 'mensagem de antes do G.13 §10',
    'item 3: histórico antigo intacto'
  )
  ok(itens[2].anexos === undefined, 'item 3: sem `anexos` nenhum (nunca inventa um array vazio)')
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
