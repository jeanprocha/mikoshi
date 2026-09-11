#!/usr/bin/env node
/**
 * TESTE SECO de `src/shared/documentos.ts` e da parte de leitura de
 * documento de `src/main/arquivosVps.ts` (G.13 §8,
 * docs/G13-PALCO-NO-USO-REAL.md §8 — "DOCUMENTO vira lista; o documento abre
 * numa aba do chat").
 *
 * Seco: nenhum SSH de verdade (mesmo espírito de `testar-arquivos-vps.mjs`).
 * A única exceção é o bloco 6, que roda de propósito um `sh` de verdade
 * contra um arquivo real em disco — para provar que o script sobrevive a
 * `stat`/`base64` falhando (o mesmo bug de e97396a), sem precisar de um
 * `/home/jean` real: usa `construirCorpoLeituraDocumento`, a metade do
 * script que fica DEPOIS da validação/resolução de caminho (ver o comentário
 * dela em `arquivosVps.ts`) — a validação real (`caminhoVpsValido`) nunca é
 * contornada, só não faz parte deste bloco específico.
 *
 * O que prova, em ordem:
 *  1. `categoriaDoDocumento`/`extensaoDoDocumento`: por extensão, sem
 *     diferenciar caixa; `tetoDoDocumento` por categoria (texto 2 MB, binário
 *     20 MB); `iconeDaCategoria`.
 *  2. `ordenarDocumentosDaAtividade`: SPEC/PLAN/histórico primeiro, pastas
 *     antes de arquivos, o resto por nome.
 *  3. `interpretarCsv`: aspas (com aspa embutida), vírgula, ponto-e-vírgula,
 *     teto de linhas.
 *  4. `construirScriptLeituraDocumento`: recusa caminho fora de
 *     `/home/jean`, `.ssh`, `id_*`, `..` — nunca monta o script.
 *  5. `interpretarLeituraDocumento`: tamanho, "grande demais" (sem
 *     conteúdo), stat falhou (-1), conteúdo normal.
 *  6. O script RODA num `sh` de verdade — arquivo inexistente sai 0 (não
 *     rejeita), arquivo real abaixo do teto lê certo, arquivo real acima do
 *     teto não manda conteúdo.
 *
 * Rode com `npm run test:documentos`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'documentos-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const {
  extensaoDoDocumento,
  categoriaDoDocumento,
  tetoDoDocumento,
  ehCategoriaTexto,
  iconeDaCategoria,
  ordenarDocumentosDaAtividade,
  interpretarCsv,
  TETO_TEXTO_DOCUMENTO,
  TETO_BINARIO_DOCUMENTO,
  TETO_LINHAS_CSV
} = await import(pathToFileURL(bundlar('src/shared/documentos.ts', 'documentos')).href)

const {
  caminhoVpsValido,
  construirScriptLeituraDocumento,
  construirCorpoLeituraDocumento,
  interpretarLeituraDocumento
} = await import(pathToFileURL(bundlar('src/main/arquivosVps.ts', 'arquivos-vps-doc')).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

console.log('\n1. categoriaDoDocumento / tetoDoDocumento / iconeDaCategoria')
{
  const casos = [
    ['SPEC.md', 'markdown'],
    ['plano.MD', 'markdown'],
    ['notas.txt', 'texto'],
    ['index.TS', 'codigo'],
    ['app.tsx', 'codigo'],
    ['config.json', 'json'],
    ['dados.CSV', 'csv'],
    ['pagina.html', 'html'],
    ['foto.PNG', 'imagem'],
    ['foto.jpg', 'imagem'],
    ['icone.svg', 'svg'],
    ['relatorio.pdf', 'pdf'],
    ['proposta.DOCX', 'docx'],
    ['sem-extensao', 'outro'],
    ['planilha.xlsx', 'outro'],
    ['arquivo.zip', 'outro']
  ]
  for (const [nome, esperado] of casos) {
    ok(categoriaDoDocumento(nome) === esperado, `${nome} → ${esperado}`)
  }
  ok(extensaoDoDocumento('SPEC.md') === 'md', 'extensaoDoDocumento minúscula')
  ok(extensaoDoDocumento('sem-extensao') === '', 'sem extensão: string vazia')

  ok(ehCategoriaTexto('markdown') && ehCategoriaTexto('csv') && ehCategoriaTexto('codigo'), 'texto/código/csv são categoria texto')
  ok(!ehCategoriaTexto('imagem') && !ehCategoriaTexto('pdf') && !ehCategoriaTexto('docx'), 'imagem/pdf/docx não são categoria texto')
  ok(tetoDoDocumento('markdown') === TETO_TEXTO_DOCUMENTO, 'markdown: teto texto')
  ok(tetoDoDocumento('imagem') === TETO_BINARIO_DOCUMENTO, 'imagem: teto binário')
  ok(TETO_TEXTO_DOCUMENTO === 2 * 1024 * 1024, 'teto texto é 2 MB')
  ok(TETO_BINARIO_DOCUMENTO === 20 * 1024 * 1024, 'teto binário é 20 MB')

  ok(iconeDaCategoria('codigo') === 'codigo', 'ícone código')
  ok(iconeDaCategoria('imagem') === 'imagem' && iconeDaCategoria('svg') === 'imagem', 'ícone imagem cobre svg também')
  ok(iconeDaCategoria('pdf') === 'pdf', 'ícone pdf')
  ok(iconeDaCategoria('csv') === 'planilha', 'ícone csv é planilha')
  ok(iconeDaCategoria('markdown') === 'documento' && iconeDaCategoria('docx') === 'documento' && iconeDaCategoria('outro') === 'documento', 'markdown/docx/outro caem no ícone genérico de documento')
}

console.log('\n2. ordenarDocumentosDaAtividade — SPEC/PLAN/histórico primeiro, pastas depois, resto por nome')
{
  const entrada = [
    { nome: 'zzz.md', tipo: 'arquivo', tamanho: 1, modificadoEm: '' },
    { nome: 'historico.md', tipo: 'arquivo', tamanho: 1, modificadoEm: '' },
    { nome: 'aaa-pasta', tipo: 'pasta', tamanho: 0, modificadoEm: '' },
    { nome: 'PLAN.md', tipo: 'arquivo', tamanho: 1, modificadoEm: '' },
    { nome: 'zzz-pasta', tipo: 'pasta', tamanho: 0, modificadoEm: '' },
    { nome: 'SPEC.md', tipo: 'arquivo', tamanho: 1, modificadoEm: '' },
    { nome: 'aaa.md', tipo: 'arquivo', tamanho: 1, modificadoEm: '' }
  ]
  const ordenado = ordenarDocumentosDaAtividade(entrada).map((e) => e.nome)
  ok(
    ordenado[0] === 'SPEC.md' && ordenado[1] === 'PLAN.md' && ordenado[2] === 'historico.md',
    `SPEC, PLAN, histórico primeiro nesta ordem: ${ordenado.join(', ')}`
  )
  ok(ordenado[3] === 'aaa-pasta' && ordenado[4] === 'zzz-pasta', 'pastas em seguida, por nome')
  ok(ordenado[5] === 'aaa.md' && ordenado[6] === 'zzz.md', 'arquivos comuns por último, por nome')

  // Caixa: 'spec.md' minúsculo ainda é reconhecido como prioritário.
  const minusculo = ordenarDocumentosDaAtividade([
    { nome: 'zzz.md', tipo: 'arquivo', tamanho: 1, modificadoEm: '' },
    { nome: 'spec.md', tipo: 'arquivo', tamanho: 1, modificadoEm: '' }
  ])
  ok(minusculo[0].nome === 'spec.md', 'spec.md minúsculo também vem primeiro')

  // Não muta a entrada recebida.
  const original = [...entrada]
  ordenarDocumentosDaAtividade(entrada)
  ok(JSON.stringify(entrada) === JSON.stringify(original), 'não muta o array recebido')
}

console.log('\n3. interpretarCsv — aspas, vírgula, ponto-e-vírgula, teto de linhas')
{
  const simples = 'nome,idade\nJean,40\nMikoshi,1'
  const r = interpretarCsv(simples)
  ok(r.delimitador === ',', 'delimitador vírgula detectado')
  ok(JSON.stringify(r.cabecalho) === JSON.stringify(['nome', 'idade']), `cabeçalho: ${JSON.stringify(r.cabecalho)}`)
  ok(r.linhas.length === 2 && r.linhas[0][0] === 'Jean', 'duas linhas de dado, primeira "Jean"')
  ok(r.truncado === false && r.totalLinhas === 2, 'não truncado, total 2')

  const comPontoEVirgula = 'nome;cidade\nJean;São Paulo\nAna;Rio de Janeiro'
  const rPv = interpretarCsv(comPontoEVirgula)
  ok(rPv.delimitador === ';', 'delimitador ponto-e-vírgula detectado (pt-BR)')
  ok(rPv.linhas[0][1] === 'São Paulo', 'campo com acento preservado')

  const comAspas = 'nome,frase\n"Jean","ele disse ""oi"" e saiu"\nMikoshi,"sem vírgula"'
  const rAspas = interpretarCsv(comAspas)
  ok(rAspas.linhas[0][1] === 'ele disse "oi" e saiu', `aspa dupla escapada: ${JSON.stringify(rAspas.linhas[0][1])}`)
  ok(rAspas.linhas[0][0] === 'Jean', 'campo entre aspas sem a aspa em si')

  const comVirgulaDentroDeAspas = 'a,b\n"1,2",3'
  const rVirgulaDentro = interpretarCsv(comVirgulaDentroDeAspas)
  ok(
    rVirgulaDentro.linhas[0][0] === '1,2' && rVirgulaDentro.linhas[0][1] === '3',
    'vírgula dentro de aspas não quebra o campo'
  )

  const linhas = ['a,b']
  for (let i = 0; i < 10; i++) linhas.push(`${i},x`)
  const rTeto = interpretarCsv(linhas.join('\n'), 5)
  ok(rTeto.linhas.length === 5, `teto de linhas respeitado: ${rTeto.linhas.length}`)
  ok(rTeto.truncado === true, 'truncado quando passa do teto')
  ok(rTeto.totalLinhas === 10, `totalLinhas conta TODAS as linhas de dado: ${rTeto.totalLinhas}`)
  ok(TETO_LINHAS_CSV === 500, 'teto padrão de linhas é 500')
}

console.log('\n4. construirScriptLeituraDocumento — recusa fora de /home/jean, .ssh, id_*, ..')
{
  for (const c of [
    '/etc/passwd',
    '../etc/passwd',
    '/home/jean/../etc/passwd',
    '/home/jean/.ssh/id_rsa',
    '/home/jean/backup/id_ed25519',
    '/home/jean/projetos/dkt/.',
    ''
  ]) {
    let lancou = false
    try {
      construirScriptLeituraDocumento(c, TETO_TEXTO_DOCUMENTO)
    } catch {
      lancou = true
    }
    ok(lancou, `recusa e nunca monta o script: "${c}"`)
    ok(caminhoVpsValido(c) === false, `caminhoVpsValido também recusa: "${c}"`)
  }
  const script = construirScriptLeituraDocumento('/home/jean/atividades/x/SPEC.md', TETO_TEXTO_DOCUMENTO)
  ok(script.includes(`'/home/jean/atividades/x/SPEC.md'`), 'caminho válido: script montado com o caminho aspado')
  ok(script.includes('stat -c %s'), 'contém o stat de tamanho')
  ok(script.includes(`-le ${TETO_TEXTO_DOCUMENTO}`), 'compara contra o teto certo')
}

console.log('\n5. interpretarLeituraDocumento — tamanho, grande demais, stat falhou, conteúdo normal')
{
  const MARCA_TAMANHO = '#--MIKOSHI-VPS-DOC-TAMANHO--#'
  const MARCA_CONTEUDO = '#--MIKOSHI-VPS-DOC-CONTEUDO--#'

  const conteudo = '# SPEC\n\num documento de verdade.'
  const base64 = Buffer.from(conteudo, 'utf8').toString('base64')
  const saidaOk = `${MARCA_TAMANHO}${conteudo.length}\n${MARCA_CONTEUDO}\n${base64}`
  const rOk = interpretarLeituraDocumento(saidaOk, TETO_TEXTO_DOCUMENTO)
  ok(rOk.tamanho === conteudo.length, `tamanho real: ${rOk.tamanho}`)
  ok(rOk.base64 === base64, 'base64 devolvido igual')
  ok(rOk.grandeDemais === false, 'não é grande demais')

  // Sem a marca de conteúdo — o script nem tentou (passou do teto).
  const saidaGrande = `${MARCA_TAMANHO}99999999\n`
  const rGrande = interpretarLeituraDocumento(saidaGrande, TETO_TEXTO_DOCUMENTO)
  ok(rGrande.tamanho === 99999999, `tamanho real reportado mesmo sem conteúdo: ${rGrande.tamanho}`)
  ok(rGrande.base64 === null, 'sem conteúdo — nunca tentou transferir')
  ok(rGrande.grandeDemais === true, 'grandeDemais true')

  const saidaStatFalhou = `${MARCA_TAMANHO}-1\n`
  const rStatFalhou = interpretarLeituraDocumento(saidaStatFalhou, TETO_TEXTO_DOCUMENTO)
  ok(rStatFalhou.tamanho === -1, 'stat falhou: tamanho -1')
  ok(rStatFalhou.grandeDemais === false, '-1 não conta como "grande demais" — é outro tipo de falha')

  const semMarca = interpretarLeituraDocumento('nada disso aqui', TETO_TEXTO_DOCUMENTO)
  ok(semMarca.tamanho === -1 && semMarca.base64 === null, 'sem a marca de tamanho nenhuma: -1, sem conteúdo')
}

console.log('\n6. O script RODA de verdade num `sh` — stat/base64 falhando não quebra o exit code')
{
  const shDisponivel = spawnSync('sh', ['-c', 'echo ok'], { encoding: 'utf8' })
  if (shDisponivel.error || shDisponivel.stdout?.trim() !== 'ok') {
    console.log(`  - (sem \`sh\` neste ambiente, prova de execução pulada: ${shDisponivel.error?.code ?? shDisponivel.status})`)
  } else {
    const casaFalsa = mkdtempSync(join(dir, 'casa-')).replace(/\\/g, '/')
    const arquivoReal = join(casaFalsa, 'SPEC.md')
    const conteudoReal = '# SPEC de verdade\n\nlinha 2.'
    writeFileSync(arquivoReal, conteudoReal, 'utf8')
    const caminhoPosix = arquivoReal.replace(/\\/g, '/')
    const caminhoInexistente = join(casaFalsa, 'nao-existe.md').replace(/\\/g, '/')

    // Caso A: arquivo inexistente — `stat` falha, mas o script SAI 0
    // (nenhum `cat`/`head` sem guarda no meio do caminho, o defeito de
    // e97396a). `r=''` simula `$r` já resolvido por `scriptResolverReal`
    // com um caminho que não existe — a mesma forma que ele produziria.
    const scriptA = `r='${caminhoInexistente}'\n${construirCorpoLeituraDocumento(TETO_TEXTO_DOCUMENTO)}`
    const rodadaA = spawnSync('sh', ['-c', scriptA], { encoding: 'utf8' })
    ok(rodadaA.status === 0, `arquivo inexistente: sai 0 (saiu ${rodadaA.status})`)
    const interpretadoA = interpretarLeituraDocumento(rodadaA.stdout, TETO_TEXTO_DOCUMENTO)
    ok(interpretadoA.tamanho === -1, 'stat de verdade falhou: tamanho -1')
    ok(interpretadoA.base64 === null, 'sem conteúdo')

    // Caso B: arquivo real, dentro do teto — lê certo.
    const scriptB = `r='${caminhoPosix}'\n${construirCorpoLeituraDocumento(TETO_TEXTO_DOCUMENTO)}`
    const rodadaB = spawnSync('sh', ['-c', scriptB], { encoding: 'utf8' })
    ok(rodadaB.status === 0, `arquivo real, dentro do teto: sai 0 (saiu ${rodadaB.status})`)
    const interpretadoB = interpretarLeituraDocumento(rodadaB.stdout, TETO_TEXTO_DOCUMENTO)
    ok(interpretadoB.tamanho === Buffer.byteLength(conteudoReal, 'utf8'), `tamanho real bate: ${interpretadoB.tamanho}`)
    ok(
      interpretadoB.base64 != null && Buffer.from(interpretadoB.base64, 'base64').toString('utf8') === conteudoReal,
      'conteúdo lido e decodificado bate com o arquivo'
    )
    ok(interpretadoB.grandeDemais === false, 'não é grande demais')

    // Caso C: mesmo arquivo real, teto minúsculo — grande demais, sem conteúdo.
    const scriptC = `r='${caminhoPosix}'\n${construirCorpoLeituraDocumento(4)}`
    const rodadaC = spawnSync('sh', ['-c', scriptC], { encoding: 'utf8' })
    ok(rodadaC.status === 0, `arquivo real, acima do teto: sai 0 (saiu ${rodadaC.status})`)
    const interpretadoC = interpretarLeituraDocumento(rodadaC.stdout, 4)
    ok(interpretadoC.tamanho === Buffer.byteLength(conteudoReal, 'utf8'), 'tamanho real ainda reportado')
    ok(interpretadoC.base64 === null, 'sem conteúdo — passou do teto')
    ok(interpretadoC.grandeDemais === true, 'grandeDemais true')
  }
}

ok(existsSync(dir), 'diretório de bundle existiu durante o teste') // sanidade — some no rmSync abaixo.
rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
