#!/usr/bin/env node
/**
 * TESTE SECO do G.13 §13 (docs/G13-PALCO-NO-USO-REAL.md §13) — "o code
 * review final também deve gerar um documento".
 *
 * Seco: nenhum SSH, nenhuma sessão de modelo. `AtividadeService` é a mesma
 * classe que roda DENTRO da VPS (etapa 8.4b) — aqui ela roda contra uma
 * pasta temporária de verdade em disco (mesmo espírito de
 * `testar-atividades-vivas.mjs`: bundlar com esbuild e rodar o `fs` real
 * contra um diretório descartável, não um dublê).
 *
 * O que prova, em ordem:
 *  1. `registrarReview('final', …)` num diretório novo: cria `REVIEW.md` com
 *     cabeçalho (`# Review final — <título>`), e todas as seções do corpo
 *     que a ferramenta compõe (pedido, caminhos, cobertura, veredito).
 *  2. `registrarReview('fase', N, …)` depois do final: a seção `## Review da
 *     fase N` entra ACIMA do bloco do final — "o documento conta a história
 *     inteira" mesmo fora de ordem.
 *  3. Uma SEGUNDA chamada `registrarReview('final', …)`: substitui o bloco
 *     anterior (um `# Review final —` só no arquivo, conteúdo novo, conteúdo
 *     velho sumiu) e NÃO mexe na seção de fase.
 *  4. `registrar('O que a Arquiteta decidiu com cada achado', …)`: cai no
 *     MESMO `REVIEW.md` (roteamento de `arquivoDaSecao` por "review"/
 *     "achado"), sempre depois do bloco final.
 *  5. `ordenarDocumentosDaAtividade` (`src/shared/documentos.ts`): SPEC,
 *     PLAN, REVIEW, historico, resto — nesta ordem.
 *  6. `construirScriptLeituraAtividade` (`src/main/historicoProjeto.ts`):
 *     aceita `REVIEW.md` como quarto arquivo válido, recusa qualquer outro
 *     nome.
 *  7. Compatibilidade: atividade sem review nenhum não tem `REVIEW.md` na
 *     pasta, e nada quebra.
 *  8. `ler_atividade` (`src/main/ferramentas.ts`, a ferramenta que a Ada usa
 *     — não a Arquiteta): o `zod.enum` do campo `arquivo` aceita `REVIEW.md`
 *     e recusa qualquer outro nome. Bundla `ferramentas.ts` de verdade
 *     (externos de `scripts/lib/externos-de-teste.mjs`) e lê o schema real
 *     que `criarServidorEstrito` registra — não uma cópia reescrita à mão do
 *     enum, que poderia divergir do arquivo sem o teste perceber.
 *  9. `registrarPolimento` (G.27 §3): grava a seção "## Polimento (nits
 *     guardados)" no MESMO `REVIEW.md`, ACRESCENTA em chamadas seguintes
 *     (nunca troca), conta em `nitsGuardados` na atividade, e `[]`/só
 *     espaço não grava nada.
 *
 * Rode com `npm run test:review-md`.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'review-md-'))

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

const { AtividadeService } = await import(
  pathToFileURL(bundlar('src/main/atividades.ts', 'atividades')).href
)
const { ordenarDocumentosDaAtividade } = await import(
  pathToFileURL(bundlar('src/shared/documentos.ts', 'documentos')).href
)
const { construirScriptLeituraAtividade } = await import(
  pathToFileURL(bundlar('src/main/historicoProjeto.ts', 'historico')).href
)

const CONF = await import(pathToFileURL(bundlar('src/main/conferenciaDoReview.ts', 'conferencia')).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

// --- Uma atividade de verdade, numa pasta descartável ---

const home = mktempHome()
function mktempHome() {
  return mkdtempSync(join(dir, 'home-'))
}
const pastaProjeto = join(dir, 'projeto')
mkdirSync(join(pastaProjeto, '.IA'), { recursive: true })

const svc = new AtividadeService({
  home,
  projeto: { apelido: 'teste', pasta: pastaProjeto },
  aoMudar: () => {}
})

const abertura = svc.iniciar('Corrige o cálculo do frete', 'O frete some quando o CEP tem hífen.')
ok(abertura.ok, `atividade aberta: ${abertura.mensagem}`)
const pastaAtividade = abertura.atividade.pasta
const caminhoReview = join(pastaAtividade, 'REVIEW.md')

console.log('\n1. registrarReview("final", …) num diretório novo')
{
  ok(!existsSync(caminhoReview), 'REVIEW.md ainda não existe antes da primeira chamada')
  const r = svc.registrarReview(
    'final',
    undefined,
    [
      '**Modelo do revisor:** claude-opus-5',
      '**Tipo:** final — a atividade inteira, antes de propor commit (item 5 do contrato)',
      '',
      '## O que ela deveria ter feito',
      '',
      'Corrigir o cálculo do frete quando o CEP vem com hífen.',
      '',
      '## Caminhos declarados como tocados',
      '',
      '`src/frete.ts`',
      '',
      '## Cobertura medida pelo git',
      '',
      'O git enxerga todos os caminhos declarados — o revisor partiu do diff de verdade.',
      '',
      '## Veredito do revisor',
      '',
      'APROVADO — o CEP com hífen agora normaliza antes do cálculo. Achado menor: falta teste para CEP com espaço.'
    ].join('\n')
  )
  ok(r.ok, `registrarReview final ok: ${r.mensagem}`)
  ok(existsSync(caminhoReview), 'REVIEW.md nasceu na pasta da atividade')
  const conteudo = readFileSync(caminhoReview, 'utf8')
  ok(
    conteudo.includes('# Review final — Corrige o cálculo do frete'),
    'cabeçalho com o título da atividade'
  )
  ok(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(conteudo), 'cabeçalho leva data e hora')
  ok(conteudo.includes('**Modelo do revisor:** claude-opus-5'), 'seção: modelo do revisor')
  ok(conteudo.includes('## O que ela deveria ter feito'), 'seção: o que ela deveria ter feito')
  ok(conteudo.includes('## Caminhos declarados como tocados'), 'seção: caminhos declarados')
  ok(conteudo.includes('## Cobertura medida pelo git'), 'seção: cobertura do git')
  ok(conteudo.includes('## Veredito do revisor'), 'seção: veredito do revisor')
  ok(conteudo.includes('APROVADO'), 'o veredito íntegro está no arquivo')
  ok(conteudo.includes('<!-- review-final -->'), 'o bloco final está marcado')
}

console.log('\n2. registrarReview("fase", N, …) entra ACIMA do bloco final')
{
  const r = svc.registrarReview('fase', 3, 'Review da fase 3: instrução cumprida, sem achado.')
  ok(r.ok, `registrarReview fase ok: ${r.mensagem}`)
  const conteudo = readFileSync(caminhoReview, 'utf8')
  ok(conteudo.includes('## Review da fase 3'), 'a seção da fase 3 existe')
  ok(
    conteudo.indexOf('## Review da fase 3') < conteudo.indexOf('<!-- review-final -->'),
    'a seção da fase 3 vem ANTES do bloco do review final'
  )
  ok(conteudo.includes('instrução cumprida, sem achado'), 'o corpo da fase está no arquivo')
}

console.log('\n3. Segunda chamada final SUBSTITUI o bloco, sem duplicar cabeçalho')
{
  const r = svc.registrarReview(
    'final',
    undefined,
    '**Modelo do revisor:** claude-opus-5\n\n## Veredito do revisor\n\nAPROVADO na segunda passada — o achado do CEP com espaço foi corrigido também.'
  )
  ok(r.ok, `segunda registrarReview final ok: ${r.mensagem}`)
  const conteudo = readFileSync(caminhoReview, 'utf8')
  const ocorrencias = conteudo.split('# Review final —').length - 1
  ok(ocorrencias === 1, `só um cabeçalho "# Review final —" no arquivo (achou ${ocorrencias})`)
  ok(conteudo.includes('segunda passada'), 'o conteúdo NOVO está no arquivo')
  ok(!conteudo.includes('Achado menor: falta teste para CEP com espaço'), 'o veredito VELHO sumiu')
  ok(conteudo.includes('## Review da fase 3'), 'a seção da fase 3 sobrevive à segunda chamada final')
  ok(
    conteudo.indexOf('## Review da fase 3') < conteudo.indexOf('<!-- review-final -->'),
    'a fase 3 continua ACIMA do (novo) bloco final'
  )
}

console.log('\n4. registrar("…achados…") cai no mesmo REVIEW.md, depois do bloco final')
{
  const r = svc.registrar(
    'O que a Arquiteta decidiu com cada achado',
    'O achado do CEP com espaço virou a fase 4, mesmo objetivo desta atividade.'
  )
  ok(r.ok && r.mensagem.includes('REVIEW.md'), `registrar roteou para REVIEW.md: ${r.mensagem}`)
  const conteudo = readFileSync(caminhoReview, 'utf8')
  ok(
    conteudo.includes('## O que a Arquiteta decidiu com cada achado'),
    'a seção de decisão está no arquivo'
  )
  ok(
    conteudo.indexOf('<!-- /review-final -->') < conteudo.indexOf('O que a Arquiteta decidiu'),
    'a decisão vem DEPOIS do bloco final — a Arquiteta decide depois de ler o veredito'
  )
  // Nenhum vazamento para o historico.md — é o arquivo antigo, e a decisão
  // do review pertence ao REVIEW.md agora.
  const historico = join(pastaAtividade, 'historico.md')
  const conteudoHistorico = existsSync(historico) ? readFileSync(historico, 'utf8') : ''
  ok(!conteudoHistorico.includes('O que a Arquiteta decidiu'), 'historico.md não recebeu a seção de review')
  // 25/10 (1.1 da REIN, "A seção 'Achado — C1' foi parar no REVIEW.md"): achado de uma INVESTIGAÇÃO é relatório e vai ao
  // historico.md; só seção de review (nome com "review", ou a decisão sobre os achados do review) cai no REVIEW.md.
  const antesRelatorio = readFileSync(caminhoReview, 'utf8')
  const rel = svc.registrar('Achado — C1', 'A rota existe e o método devolve o CEP sem espaço.')
  ok(rel.ok && rel.mensagem.includes('historico.md') && !rel.mensagem.includes('REVIEW.md'), `"Achado — C1" foi para o historico.md: ${rel.mensagem}`)
  ok(readFileSync(caminhoReview, 'utf8') === antesRelatorio, 'o REVIEW.md não mudou com o achado de investigação')
  const rev = svc.registrar('Review da fase 2 — decisão', 'Segui o achado 1.')
  ok(rev.ok && rev.mensagem.includes('REVIEW.md'), `seção com "review" no nome continua no REVIEW.md: ${rev.mensagem}`)
}

console.log('\n5. ordenarDocumentosDaAtividade: SPEC, PLAN, REVIEW, historico, resto')
{
  const entradas = [
    { nome: 'zebra.txt', tipo: 'arquivo' },
    { nome: 'historico.md', tipo: 'arquivo' },
    { nome: 'REVIEW.md', tipo: 'arquivo' },
    { nome: 'PLAN.md', tipo: 'arquivo' },
    { nome: 'anexos', tipo: 'pasta' },
    { nome: 'SPEC.md', tipo: 'arquivo' }
  ]
  const ordenado = ordenarDocumentosDaAtividade(entradas).map((e) => e.nome)
  ok(
    ordenado[0] === 'SPEC.md' &&
      ordenado[1] === 'PLAN.md' &&
      ordenado[2] === 'REVIEW.md' &&
      ordenado[3] === 'historico.md',
    `ordem esperada SPEC, PLAN, REVIEW, historico — obtida: ${ordenado.join(', ')}`
  )
  ok(ordenado[4] === 'anexos', 'pasta vem antes do resto dos arquivos')
  ok(ordenado[5] === 'zebra.txt', 'o resto (arquivo comum) fecha a lista')

  // Caixa não importa (a VPS é case-sensitive, a régua não deveria depender disso).
  const comMaiuscula = ordenarDocumentosDaAtividade([
    { nome: 'review.md', tipo: 'arquivo' },
    { nome: 'PLAN.MD', tipo: 'arquivo' },
    { nome: 'spec.md', tipo: 'arquivo' }
  ]).map((e) => e.nome)
  ok(
    comMaiuscula[0] === 'spec.md' && comMaiuscula[1] === 'PLAN.MD' && comMaiuscula[2] === 'review.md',
    `ordem sem diferenciar caixa: ${comMaiuscula.join(', ')}`
  )
}

console.log('\n6. construirScriptLeituraAtividade aceita REVIEW.md, recusa o resto')
{
  const script = construirScriptLeituraAtividade('dkt-2026-09-11-frete', 'REVIEW.md')
  ok(script.includes('REVIEW.md'), 'o script monta com REVIEW.md')
  ok(script.includes('atividades/dkt-2026-09-11-frete/REVIEW.md'), 'caminho da atividade viva correto')
  ok(script.includes('backlog/dkt-2026-09-11-frete/REVIEW.md'), 'caminho do backlog correto')

  let recusou = false
  try {
    construirScriptLeituraAtividade('dkt-2026-09-11-frete', 'X.md')
  } catch {
    recusou = true
  }
  ok(recusou, 'construirScriptLeituraAtividade recusa arquivo fora da lista (X.md)')

  // Os três de sempre continuam aceitos — a mudança é aditiva, não troca a régua.
  for (const arquivo of ['SPEC.md', 'PLAN.md', 'historico.md']) {
    let lancou = false
    try {
      construirScriptLeituraAtividade('dkt-2026-09-11-frete', arquivo)
    } catch {
      lancou = true
    }
    ok(!lancou, `construirScriptLeituraAtividade continua aceitando ${arquivo}`)
  }
}

console.log('\n7. Compatibilidade: atividade sem review nenhum não tem REVIEW.md')
{
  const outraPasta = join(dir, 'projeto2')
  mkdirSync(join(outraPasta, '.IA'), { recursive: true })
  const svc2 = new AtividadeService({
    home: mktempHome(),
    projeto: { apelido: 'teste2', pasta: outraPasta },
    aoMudar: () => {}
  })
  const a2 = svc2.iniciar('Atividade sem review', 'Nunca passou por revisar_mudanca.')
  ok(a2.ok, 'segunda atividade aberta')
  svc2.registrar('Decisão', 'Uma decisão qualquer, sem review envolvido.')
  ok(!existsSync(join(a2.atividade.pasta, 'REVIEW.md')), 'REVIEW.md não nasce sozinho')
  ok(existsSync(join(a2.atividade.pasta, 'historico.md')), 'historico.md nasce normalmente')
}

console.log('\n8. ler_atividade (src/main/ferramentas.ts): o zod.enum aceita REVIEW.md')
{
  const { criarFerramentas } = await import(
    pathToFileURL(bundlar('src/main/ferramentas.ts', 'ferramentas')).href
  )

  // 17 argumentos posicionais de `criarFerramentas` — a maioria tipos
  // (`import type`, apagados pelo esbuild) que nada aqui invoca: nenhum
  // deles é chamado enquanto o array de ferramentas é MONTADO (só dentro dos
  // handlers `async`, que este teste nunca dispara). Os dois pontos que o
  // arquivo de fato usa na montagem — `criarFerramentasCabine({cabine: ...})`
  // e `criarFerramentasMemoria(memoria, onMemoria)` — recebem só o suficiente
  // para não estourar (closures guardam a referência, sem chamar nada agora).
  const servidor = criarFerramentas(
    /* percepcao */ {},
    /* lixeira */ {},
    /* memoria */ {},
    /* onMemoria */ () => {},
    /* log */ { write: () => {} },
    /* emit */ () => {},
    /* computador */ {},
    /* lembretes */ {},
    /* abrirExterno */ async () => {},
    /* abrirCaminho */ async () => '',
    /* contexto */ {},
    /* projetos */ {},
    /* trabalho */ { cabine: {} },
    /* sementeDir */ dir,
    /* ultimaMensagemDoJean */ () => '',
    /* iniciativas */ {},
    /* buscaGoogle */ {}
  )

  const registradas = servidor.instance._registeredTools
  const lerAtividade = registradas?.ler_atividade
  ok(!!lerAtividade, 'a ferramenta ler_atividade está registrada no servidor MCP')

  const schemaArquivo = lerAtividade?.inputSchema?.shape?.arquivo
  ok(!!schemaArquivo, 'o schema do campo "arquivo" existe (z.object real, pós criarServidorEstrito)')

  ok(schemaArquivo?.safeParse('REVIEW.md').success === true, 'arquivo aceita "REVIEW.md"')
  ok(schemaArquivo?.safeParse('SPEC.md').success === true, 'arquivo continua aceitando "SPEC.md"')
  ok(schemaArquivo?.safeParse('PLAN.md').success === true, 'arquivo continua aceitando "PLAN.md"')
  ok(schemaArquivo?.safeParse('historico.md').success === true, 'arquivo continua aceitando "historico.md"')
  ok(schemaArquivo?.safeParse('X.md').success === false, 'arquivo recusa "X.md"')

  const descricao = String(lerAtividade?.description ?? '')
  ok(descricao.includes('REVIEW.md'), 'a descrição da ferramenta cita REVIEW.md')

  const chamada = lerAtividade?.inputSchema?.safeParse({ slug: 'dkt-2026-09-11-frete', arquivo: 'REVIEW.md' })
  ok(chamada?.success === true, 'o objeto inteiro (slug + arquivo: REVIEW.md) valida')
  const chamadaInvalida = lerAtividade?.inputSchema?.safeParse({ slug: 'dkt-2026-09-11-frete', arquivo: 'X.md' })
  ok(chamadaInvalida?.success === false, 'o objeto inteiro com arquivo: X.md é recusado')
}

console.log('\n9. registrarPolimento (G.27 §3): grava "## Polimento (nits guardados)" no REVIEW.md, acrescenta, e conta em nitsGuardados')
{
  const r1 = svc.registrarPolimento([
    'c.ts:12 nome de variável poderia ser mais claro',
    'd.ts:5 comentário desatualizado'
  ])
  ok(r1.ok && r1.total === 2, `registrarPolimento gravou 2 nits: ${JSON.stringify(r1)}`)
  let conteudo = readFileSync(caminhoReview, 'utf8')
  ok(conteudo.includes('## Polimento (nits guardados)'), 'a seção "Polimento" existe no REVIEW.md')
  ok(conteudo.includes('c.ts:12 nome de variável poderia ser mais claro'), 'o primeiro nit está no arquivo')
  ok(conteudo.includes('d.ts:5 comentário desatualizado'), 'o segundo nit está no arquivo')

  const ativa1 = svc.obterAtiva()
  ok(ativa1?.nitsGuardados === 2, `nitsGuardados deveria ser 2, veio ${ativa1?.nitsGuardados}`)

  // Uma SEGUNDA chamada ACRESCENTA — nunca troca (nits de reviews diferentes se somam).
  const r2 = svc.registrarPolimento(['e.ts:1 outro nit, de um review depois'])
  ok(r2.ok && r2.total === 1, `segunda chamada gravou 1 nit a mais: ${JSON.stringify(r2)}`)
  conteudo = readFileSync(caminhoReview, 'utf8')
  ok(
    conteudo.includes('c.ts:12 nome de variável poderia ser mais claro') &&
      conteudo.includes('e.ts:1 outro nit, de um review depois'),
    'os nits da primeira E da segunda chamada convivem no arquivo (acrescenta, não troca)'
  )
  const ocorrenciasSecao = conteudo.split('## Polimento (nits guardados)').length - 1
  ok(ocorrenciasSecao === 2, `duas chamadas deveriam gerar duas seções "Polimento" (uma por chamada), achou ${ocorrenciasSecao}`)

  const ativa2 = svc.obterAtiva()
  ok(ativa2?.nitsGuardados === 3, `nitsGuardados deveria acumular para 3, veio ${ativa2?.nitsGuardados}`)

  // `[]`/só espaço não grava nada — sem seção vazia a cada review sem nit.
  const r3 = svc.registrarPolimento([])
  ok(r3.ok && r3.total === 0, `lista vazia: ok sem gravar nada, veio ${JSON.stringify(r3)}`)
  const r4 = svc.registrarPolimento(['   '])
  ok(r4.ok && r4.total === 0, `só espaço: ok sem gravar nada, veio ${JSON.stringify(r4)}`)
  const ativa3 = svc.obterAtiva()
  ok(ativa3?.nitsGuardados === 3, `nitsGuardados não deveria mudar com lista vazia/só espaço, veio ${ativa3?.nitsGuardados}`)
}


console.log('\n10. 21/11: a plataforma desmente por máquina o review que diz que um arquivo não existe')
{
  const { execFileSync } = await import('node:child_process')
  const repo = join(dir, 'repo-conferencia')
  mkdirSync(join(repo, 'tests', 'Arquitetura'), { recursive: true })
  // Um arquivo de teste SEM `class`, como o caso medido: só o nome do arquivo o revela.
  writeFileSync(join(repo, 'tests', 'Arquitetura', 'TravasGenericasTest.php'), '<?php\n// sem class\n')
  writeFileSync(join(repo, 'README.md'), '# r\n')
  execFileSync('git', ['init', '-q'], { cwd: repo })
  execFileSync('git', ['add', '.'], { cwd: repo })
  const repos = [{ nome: 'Api', pasta: repo }]
  const texto = '[corrige] docs/a.md: dizem que as travas são pegas pelo `TravasGenericasTest`, que não existe.\n[nit] x'
  ok(CONF.nomesDadosComoInexistentes(texto).join() === 'TravasGenericasTest', `nome achado perto de "não existe": ${CONF.nomesDadosComoInexistentes(texto)}`)
  const d = await CONF.conferirInexistenciasDoReview(texto, repos)
  ok(d.length === 1 && d[0].nome === 'TravasGenericasTest' && d[0].caminho === 'tests/Arquitetura/TravasGenericasTest.php' && d[0].repositorio === 'Api', JSON.stringify(d))
  const bloco = CONF.blocoDaConferenciaDoReview(d)
  ok(bloco.includes('CONFERÊNCIA DA PLATAFORMA: o review diz que `TravasGenericasTest` não existe; `git ls-files` acha `tests/Arquitetura/TravasGenericasTest.php` em `Api`. Confira antes de decidir este achado.'), bloco)
  ok((await CONF.conferirInexistenciasDoReview('o `TravasInventadasTest` não existe.', repos)).length === 0, 'nome que de fato não existe: nada muda')
  ok((await CONF.conferirInexistenciasDoReview('o `TravasGenericasTest` cobre isto.', repos)).length === 0, 'sem frase de inexistência: nada muda')
  ok(CONF.blocoDaConferenciaDoReview([]) === '', 'sem ocorrência, bloco vazio')
  const porCaminho = await CONF.conferirInexistenciasDoReview('o arquivo `tests/Arquitetura/TravasGenericasTest.php` não existe', repos)
  ok(porCaminho.length === 1, 'caminho exato também é conferido')
  ok(CONF.nomesDadosComoInexistentes('`config` não existe e `git` não há').length === 0, 'palavra minúscula solta não é nome de arquivo')
  const semGit = await CONF.conferirInexistenciasDoReview(texto, [{ nome: 'X', pasta: join(dir, 'nao-existe') }])
  ok(semGit.length === 0, 'erro do git não derruba: sem lista, sem bloco')
  let chamadas = 0
  await CONF.conferirInexistenciasDoReview('`AaaTest` e `BbbTest` não existem', repos, async () => { chamadas++; return [] })
  ok(chamadas === 1, `uma listagem por repositório (guardada em memória): ${chamadas}`)
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
