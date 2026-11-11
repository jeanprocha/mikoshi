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
 *  7. `nomeSeguroNoWindows` (G.13 §8 fase 2, `main/downloads.ts`): caracteres
 *     proibidos, ponto/espaço final, nomes reservados (CON, LPT1…), limite de
 *     180 caracteres preservando extensão, nome vazio.
 *  8. `nomeLivre`: primeiro `nome (N).ext` livre, colisões seguidas.
 *  9. `destinoPermitido`: só um destino salvo nesta sessão.
 *  10. `construirScriptStatParaDownload`/`construirScriptCatDocumento`
 *     (`main/arquivosVps.ts`): mesma recusa de caminho fora de `/home/jean`,
 *     `.ssh`, `id_*` do bloco 4 — o script de download nunca monta fora da
 *     régua de segurança.
 *
 * Rode com `npm run test:documentos`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'documentos-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    // `arquivosVps.ts` importa `sshVps.ts` → `ssh2` (CommonJS com `require`
    // dinâmico) — sem isto o bundle crasha em runtime com "Dynamic require
    // of 'net' is not supported" (achado em 2026-09-11, mesmo defeito que
    // `testar-arquivos-vps.mjs` já evitava). `EXTERNOS_DE_TESTE`
    // (`scripts/lib/externos-de-teste.mjs`) é a lista que todo script que
    // bundla `src/main/**` usa agora.
    external: EXTERNOS_DE_TESTE,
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
  versoesDoDocumento,
  tipoDeVersaoDoDocumento,
  TETO_TEXTO_DOCUMENTO,
  TETO_BINARIO_DOCUMENTO,
  TETO_LINHAS_CSV
} = await import(pathToFileURL(bundlar('src/shared/documentos.ts', 'documentos')).href)

const {
  caminhoVpsValido,
  construirScriptLeituraDocumento,
  construirCorpoLeituraDocumento,
  interpretarLeituraDocumento,
  construirScriptStatParaDownload,
  construirScriptCatDocumento
} = await import(pathToFileURL(bundlar('src/main/arquivosVps.ts', 'arquivos-vps-doc')).href)

const { nomeSeguroNoWindows, nomeLivre, destinoPermitido } = await import(
  pathToFileURL(bundlar('src/main/downloads.ts', 'downloads')).href
)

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

console.log('\n7. nomeSeguroNoWindows — caracteres proibidos, ponto final, reservados, limite, vazio')
{
  ok(nomeSeguroNoWindows('relatorio.pdf') === 'relatorio.pdf', 'nome normal passa direto')
  ok(
    nomeSeguroNoWindows('a<b>c:d"e/f\\g|h?i*j.txt') === 'abcdefghij.txt',
    `caracteres proibidos somem: ${nomeSeguroNoWindows('a<b>c:d"e/f\\g|h?i*j.txt')}`
  )
  ok(
    nomeSeguroNoWindows('nome.txt') === 'nome.txt',
    'caracteres de controle somem'
  )
  ok(nomeSeguroNoWindows('nome final...   ') === 'nome final', 'ponto e espaço do fim somem')
  ok(nomeSeguroNoWindows('') === 'documento', 'vazio vira "documento"')
  ok(nomeSeguroNoWindows('<>:"/\\|?*') === 'documento', 'só caractere proibido também vira "documento"')

  for (const reservado of ['CON', 'con', 'PRN', 'AUX', 'NUL', 'COM1', 'com9', 'LPT1', 'lpt9']) {
    ok(
      nomeSeguroNoWindows(`${reservado}.txt`) === `_${reservado}.txt`,
      `reservado "${reservado}.txt" ganha _ na frente: ${nomeSeguroNoWindows(`${reservado}.txt`)}`
    )
    ok(
      nomeSeguroNoWindows(reservado) === `_${reservado}`,
      `reservado sem extensão também: ${nomeSeguroNoWindows(reservado)}`
    )
  }
  // Não-reservado que só COMEÇA com um nome reservado não é bloqueado.
  ok(nomeSeguroNoWindows('CONFIG.txt') === 'CONFIG.txt', 'CONFIG.txt não é CON — passa direto')

  const nomeGigante = `${'a'.repeat(300)}.txt`
  const resultado = nomeSeguroNoWindows(nomeGigante)
  ok(resultado.length === 180, `300 caracteres com extensão corta para 180: ${resultado.length}`)
  ok(resultado.endsWith('.txt'), `extensão preservada no corte: "${resultado.slice(-10)}"`)
}

console.log('\n8. nomeLivre — primeiro "nome (N).ext" livre, colisões seguidas')
{
  const existentes = new Set(['/downloads/relatorio.pdf', '/downloads/relatorio (1).pdf'])
  const existe = (c) => existentes.has(c.replace(/\\/g, '/'))

  const semColisao = nomeLivre('/downloads', 'unico.txt', existe).replace(/\\/g, '/')
  ok(semColisao === '/downloads/unico.txt', `sem colisão, nome original: ${semColisao}`)

  const comColisoesSeguidas = nomeLivre('/downloads', 'relatorio.pdf', existe).replace(/\\/g, '/')
  ok(
    comColisoesSeguidas === '/downloads/relatorio (2).pdf',
    `pula (1) já ocupado, acha (2): ${comColisoesSeguidas}`
  )

  // `existe` injetado como Set em memória — nenhum `fs` de verdade tocado.
  const semExtensao = nomeLivre('/downloads', 'sem-extensao', () => false).replace(/\\/g, '/')
  ok(semExtensao === '/downloads/sem-extensao', 'nome sem extensão também funciona')
}

console.log('\n9. destinoPermitido — só um destino salvo nesta sessão')
{
  const salvos = new Set(['/downloads/SPEC.md'])
  ok(destinoPermitido('/downloads/SPEC.md', salvos) === true, 'destino salvo é permitido')
  ok(destinoPermitido('/downloads/outro.md', salvos) === false, 'destino não salvo é recusado')
  ok(destinoPermitido('', salvos) === false, 'string vazia é recusada')
  ok(destinoPermitido('/etc/passwd', salvos) === false, 'caminho inventado é recusado, mesmo fora de /home/jean')
}

console.log('\n10. construirScriptStatParaDownload / construirScriptCatDocumento — mesma recusa de caminho de sempre')
{
  for (const c of [
    '/etc/passwd',
    '../etc/passwd',
    '/home/jean/../etc/passwd',
    '/home/jean/.ssh/id_rsa',
    '/home/jean/backup/id_ed25519',
    ''
  ]) {
    let lancouStat = false
    try {
      construirScriptStatParaDownload(c)
    } catch {
      lancouStat = true
    }
    ok(lancouStat, `construirScriptStatParaDownload recusa: "${c}"`)

    let lancouCat = false
    try {
      construirScriptCatDocumento(c)
    } catch {
      lancouCat = true
    }
    ok(lancouCat, `construirScriptCatDocumento recusa: "${c}"`)
  }

  const caminhoOk = '/home/jean/atividades/x/SPEC.md'
  const scriptStat = construirScriptStatParaDownload(caminhoOk)
  ok(scriptStat.includes(`'${caminhoOk}'`), 'stat: caminho aspado no script')
  ok(scriptStat.includes('stat -c %s'), 'stat: contém o stat de tamanho')
  ok(!scriptStat.includes('base64'), 'stat: nunca transfere conteúdo, só mede')

  const scriptCat = construirScriptCatDocumento(caminhoOk)
  ok(scriptCat === `cat -- '${caminhoOk}'`, `cat: script mínimo, uma linha só: ${scriptCat}`)
}

console.log('\n11. versoesDoDocumento (G.17 §C, docs/G17-DECISOES-NA-CONVERSA.md §C) — PLAN.md/SPEC.md reais do laboratório')
{
  // Fixture copiada da VPS, só leitura (ssh -o BatchMode=yes mikoshi cat
  // "$HOME/backlog/laboratorio-2026-09-12-prioridade-nas-tarefas/{PLAN,SPEC}.md"),
  // não inventada: o PLAN.md real tem 3 versões nomeadas de plano (v1,
  // revisão, aprovado) mais 4 "Fase acrescentada durante a execução" com o
  // MESMO texto de cabeçalho e horas diferentes — o caso que quebraria um
  // parser ingênuo baseado em `indexOf`.
  const planoReal = readFileSync(join(process.cwd(), 'scripts/fixtures/g17-plan-laboratorio.md'), 'utf8')
  const specReal = readFileSync(join(process.cwd(), 'scripts/fixtures/g17-spec-laboratorio.md'), 'utf8')

  const versoesPlano = versoesDoDocumento(planoReal, 'PLAN')
  ok(versoesPlano.length === 8, `PLAN.md real: 7 marcas + atual = 8 versões (achou ${versoesPlano.length})`)
  ok(
    versoesPlano
      .slice(0, 7)
      .map((v) => `${v.rotulo} ${v.hora}`)
      .join(' | ') ===
      'v1 00:38 | revisão 00:44 | aprovado 00:49 | +fase 00:58 | +fase 00:59 | +fase 01:12 | +fase 01:15',
    `rótulos na ordem certa: ${versoesPlano.map((v) => `${v.rotulo} ${v.hora}`).join(' | ')}`
  )
  ok(versoesPlano.at(-1).rotulo === 'atual' && versoesPlano.at(-1).hora === null, 'última versão é sempre "atual", sem hora')
  ok(
    versoesPlano.at(-1).inicio === 0 && versoesPlano.at(-1).fim === planoReal.length,
    '"atual" cobre o arquivo inteiro (item §C: "atual mostra tudo")'
  )
  ok(versoesPlano[0].inicio === 0, 'a primeira versão (v1) começa no início do arquivo')
  // As quatro "+fase" têm o MESMO rótulo mas fatias DIFERENTES — prova que a
  // varredura usou a posição de cada ocorrência, não `indexOf` (que sempre
  // acharia a primeira).
  const fatiasDeFase = versoesPlano.filter((v) => v.rotulo === '+fase')
  const inicios = new Set(fatiasDeFase.map((v) => v.inicio))
  ok(fatiasDeFase.length === 4 && inicios.size === 4, 'as 4 versões "+fase" têm início diferente cada uma')
  // Cada fatia, extraída de verdade, começa pelo PRÓPRIO cabeçalho (exceto a
  // v1, que herda o que vier antes do primeiro cabeçalho — aqui, nada).
  for (const v of versoesPlano.slice(1, 7)) {
    const fatia = planoReal.slice(v.inicio, v.fim)
    ok(fatia.startsWith('##'), `fatia de "${v.rotulo} ${v.hora}" começa no próprio cabeçalho`)
  }

  const versoesSpec = versoesDoDocumento(specReal, 'SPEC')
  ok(versoesSpec.length === 3, `SPEC.md real: 2 marcas + atual = 3 versões (achou ${versoesSpec.length})`)
  ok(
    versoesSpec[0].rotulo === 'v1' && versoesSpec[0].hora === '00:37',
    `primeira versão do SPEC: ${versoesSpec[0].rotulo} ${versoesSpec[0].hora}`
  )
  ok(versoesSpec[1].rotulo === 'mudou' && versoesSpec[1].hora === '00:43', `segunda versão do SPEC: ${versoesSpec[1].rotulo} ${versoesSpec[1].hora}`)
  // O preâmbulo ("# Prioridade nas tarefas" / "## Objetivo") vem ANTES do
  // primeiro "## SPEC (hh:mm)" no arquivo real — pertence à v1, não a um
  // limbo sem versão.
  ok(versoesSpec[0].inicio === 0, 'v1 do SPEC começa no início do arquivo (inclui o preâmbulo "## Objetivo")')
  const fatiaV1Spec = specReal.slice(versoesSpec[0].inicio, versoesSpec[0].fim)
  ok(fatiaV1Spec.includes('## Objetivo') && fatiaV1Spec.includes('## SPEC (00:37)'), 'a fatia da v1 do SPEC inclui o preâmbulo inteiro')

  // Tolerante a arquivo sem seções — uma versão só, "atual".
  const semSecoes = versoesDoDocumento('só um parágrafo qualquer, sem cabeçalho nenhum.', 'PLAN')
  ok(semSecoes.length === 1 && semSecoes[0].rotulo === 'atual', 'arquivo sem seções: uma versão só, "atual"')

  // Cabeçalho sem hora não é um corte de versão — vira conteúdo comum.
  const semHora = versoesDoDocumento('## Plano\n\ntexto sem hora nenhuma no cabeçalho.', 'PLAN')
  ok(semHora.length === 1 && semHora[0].rotulo === 'atual', 'cabeçalho "## Plano" sem (hh:mm): não conta como versão')

  // Um "### " (sub-cabeçalho de fase, ex.: "### Fase 2 · instrução trocada
  // no disparo") nunca é confundido com o "## " de uma versão nova.
  const comSubCabecalho = versoesDoDocumento(
    '## Plano (00:10)\n\n### Fase 2 · instrução trocada no disparo (00:20)\n\ntexto.',
    'PLAN'
  )
  ok(comSubCabecalho.length === 2, '"### " (sub-cabeçalho de fase) não vira uma versão nova') // só v1 + atual

  ok(tipoDeVersaoDoDocumento('PLAN.md') === 'PLAN', 'tipoDeVersaoDoDocumento: PLAN.md')
  ok(tipoDeVersaoDoDocumento('spec.md') === 'SPEC', 'tipoDeVersaoDoDocumento: spec.md minúsculo também')
  ok(tipoDeVersaoDoDocumento('historico.md') === null, 'tipoDeVersaoDoDocumento: historico.md não tem versões')
}

ok(existsSync(dir), 'diretório de bundle existiu durante o teste') // sanidade — some no rmSync abaixo.
rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
