#!/usr/bin/env node
/**
 * TESTE SECO do G.29, passo 1c (docs/PLANO-G29.md §4 e docs/G29-REGRAS-PARA-FERRAMENTAS.md) — as FERRAMENTAS por papel e a
 * fiação delas em `src/main/arquiteta.ts`.
 *
 * Seco: nenhuma sessão de modelo, nenhum dólar. Chama os handlers DE VERDADE do `ponte/arquiteta.bundle.mjs`
 * (`servidor.instance._registeredTools[nome].handler(args)`, molde de `testar-gate-spec.mjs`) num HOME temporário, contra um
 * repositório git real; o `ponte-trabalho.mjs` é falso (escreve um arquivo e imprime `turno-fim`) e o `perguntar` responde em
 * fila. O papel da perna (`opts.papelAtual`) é controlado pelo teste, como a ponte (passo 1d) o controlará. Rode
 * `npm run build:ponte:arquiteta` antes (o teste constrói, se o bundle não vier em `ARQUITETA_BUNDLE`).
 *
 * O que prova, em ordem — o fluxo inteiro de uma atividade com PO, ponta a ponta:
 *  (1) PO: `iniciar_atividade`, `registrar_atividade` (a máscara de segredo), `aprovar_spec` com `criterios_prova` → `spec.json`
 *      válido e o estado `plano`; `provaPor` faltando recusa ANTES de acordar o Jean.
 *  (2) Arquiteta: `definir_fases` (3 fases, `comoProvar`, QA calculada) → `plano.json` válido; as fases proibidas do plano
 *      recusam; `aprovar_plano` carimba `aprovadoEm` e a atividade vai a `executando`.
 *  (3) Techlead: `executar_fase` entrega o pacote (diff --stat, `fases/fase-N.diff`, `fase-N.resumo.md`, o status em JSON no
 *      pedido do dev); `julgar_fase` sem `observar_projeto`; o modo antigo (Arquiteta) NÃO ganha pacote nem observação;
 *      `registrar_achado`; a terceira falha da mesma fase GRAVA a falha, marca a fase `aguardaTriagem` (executar_fase a recusa) e
 *      manda `pedir_triagem`; depois de `responder_triagem` "fase" a fase original roda de novo (4ª tentativa), e depois de
 *      "pendência" o techlead a fecha com `julgar_fase passou:true` citando a triagem.
 *  (4) Triagem: `pedir_triagem` (uma por vez) → a bola vai à Arquiteta; `responder_triagem` "jean" sem pergunta é recusado,
 *      "fase" acrescenta a fase (origem triagem) no `atividade.json` e no `plano.json`; a "jean" vale depois de `perguntar_ao_jean`.
 *  (5) QA: `entregar_para_qa` → `qa`; `chamar_api` (host da ficha e dos ambientes, máscara de segredo, recusa de host fora,
 *      `esperar`); `entregar_veredito_qa` reprovado (fase de correção origem qa, `QA.md`), aprovado → `revisao`.
 *  (6) Fechamento: `revisar_mudanca` final leva o `qa.json` no pedido; `acrescentar_fase` origem review é aceito depois do final;
 *      a correção NÃO volta à QA; o 2º final NÃO é síntese (o defeito do mapa); `registrar_pendencias` (atividade registrada e
 *      ligada, baixa nos achados do final); `concluir_atividade` recusa a fila sem destino, abre o gate do merge com o estado
 *      `aguardando-merge` e volta a `revisao` se o Jean recusa; o boletim e o aviso levam as pendências; `custo-final.porPapel`.
 *  (7) O papel nos eventos (`ator`), as listas de ferramentas por papel (todas existem), as descrições novas e as travas "1c confere".
 *  (10)(11) G.29 melhorias por agente, bloco 1 (docs/G29-MELHORIAS-POR-AGENTE.md §2 item 2, §3 itens 2 e 3, §4 itens 1 e 2): `padroes` por
 *      fase (obrigatório em fase de código quando o repositório tem CLAUDE.md/.IA; `nenhum: <porquê>`; dispensa de documentação e
 *      ambiente; PLAN.md e plano.json), o pedido do dev com os padrões e a linha da verificação (serial, modo antigo e paralelo),
 *      `comandosDeVerificacao` rodados pelo harness antes e depois do dev (linha de base, falha NOVA × "já falhava", evento
 *      `verificacao-da-fase`, `Fase.verificacao`, a base mantida na segunda tentativa) e `julgar_fase` cobrando
 *      `padroes_conferidos` e recusando `passou: true` com falha nova. O dev falso quebra/conserta a verificação por marcador
 *      (`CRIAR-MARCADOR:<nome>` / `REMOVER-MARCADOR:<nome>` na instrução; `verificar.mjs` do laboratório sai 1 com o marcador).
 *
 *  (12)(13)(14)(15) G.29 melhorias por agente, bloco 1b (decisões 8 e 9 do Jean, 27/10 à noite): o techlead corrige com autonomia (`acrescentar_fase`
 *      com origem techlead: limites medidos, teto de 3, fora do checkpoint, `julgar_fase passou:false` aponta as saídas), `documentar` (subagente de
 *      documentação sem fase: `documentacoes`, `fases/doc-N.diff`, evento, custo, Haiku×Sonnet, baixa dos achados de documento do review),
 *      `definir_fases`/`acrescentar_fase`/`responder_triagem` recusam fase só de documento (exceto atividade de tipo documentacao) e o envelope
 *      `papel: 'documentacao'` (escreve só documento; sem commit/push). O subagente de documentação falso acrescenta uma linha a cada .md do pedido.
 *
 *  (16)(17)(18) G.29 melhorias por agente, itens 11, 12, 13, 19, 22 e 23 (docs/G29-MELHORIAS-POR-AGENTE.md §7, atividade "Arquivar tarefas" de 27/10): fase por
 *      entrega (aviso do corte acima de 3/6/10 fases por porte: retorno, PLAN.md e cartão do gate), paralelismo sugerido (grupos sem arquivo em comum,
 *      aviso de dependência só de ordem, `plano.json`/`atividade.json`, `acrescentar_fase`, `estado_da_atividade`), `comoProvar` obrigatório em critério
 *      de tela/API (na seção (2)), trechos citados pré-lidos no pacote do dev, uma rodada de correção por review (o anterior vale; 3º recusado; origem
 *      review recusada depois do 2º), o evento `review-veredito` com as contagens e a baixa de `achados_resolvidos` por `arquivo:linha` e por índice. O
 *      item 21 (régua de modelo) está em testar-modelo-por-fase.mjs. Os puros estão em (8).
 *
 *  (P5) REIN 27/10 23:57, o contrato da PO: ela não tem `procurar_consumidores`, então `aprovar_spec` (PO) aceita `contrato: { muda, o_que, confirmar_pela_arquiteta: true }`
 *      SEM consumidores e grava o contrato pendente (cartão: "a confirmar pela Arquiteta no plano"); sem a marca recusa; `definir_fases` avisa; `aprovar_plano` recusa sem o
 *      `contrato` completo e sem a procura rodada, e completo tira o pendente e atualiza o `spec.json`; a Arquiteta sem PO segue com a regra de sempre.
 *
 * Rode com `npm run test:agentes-ferramentas`.
 */
import { execFileSync, execSync } from 'node:child_process'
import { buildSync } from 'esbuild'
import http from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

// 05/12: no ok único (SPEC junto do plano) o escopo da SPEC é campo obrigatório do aprovar_plano; fora do ok único os campos são ignorados.
const ESCOPO_DA_SPEC = { dentro_da_spec: ['o que a atividade de teste entrega'], fora_da_spec: [] }

let falhas = 0
function ok(nome, condicao, detalhe = '') {
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 700).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Os módulos
// ---------------------------------------------------------------------------------------------------------------------
const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBundle = mkdtempSync(join(DIST_TESTE, 'agentes-ferramentas-'))
function bundlar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}
if (!process.env.ARQUITETA_BUNDLE) execSync('npm run --silent build:ponte:arquiteta', { stdio: 'inherit' })
const BUNDLE = process.env.ARQUITETA_BUNDLE ?? join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
const { criarFerramentasArquiteta, agruparAchadosPorNivel, arquivosCitados, registrarNoIndiceDoAmbiente, modeloSugeridoParaFase, correcaoDaDevolucaoDoMergeDisponivel, problemaDasFasesDaDevolucaoDoMerge, guardarSuiteEmCurso } = await import(pathToFileURL(BUNDLE).href)
const estado = await import(bundlar('src/main/agentes/estado.ts', 'estado'))
const atividadesMod = await import(bundlar('src/main/atividades.ts', 'atividades'))
const papeis = await import(bundlar('src/main/agentes/papeis.ts', 'papeis'))
const fechamento = await import(bundlar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento'))
const triagemMod = await import(bundlar('src/main/agentes/ferramentas-triagem.ts', 'triagem'))
const techleadMod = await import(bundlar('src/main/agentes/ferramentas-techlead.ts', 'techlead'))
const descricoes = await import(bundlar('src/main/agentes/descricoes.ts', 'descricoes'))
const documentacaoMod = await import(bundlar('src/main/agentes/documentacao.ts', 'documentacao'))
const correcaoMod = await import(bundlar('src/main/agentes/correcao-do-techlead.ts', 'correcao'))
const envelopeMod = await import(bundlar('src/main/envelope.ts', 'envelope'))

// ---------------------------------------------------------------------------------------------------------------------
// O laboratório
// ---------------------------------------------------------------------------------------------------------------------
const SEGREDO = 'segredo-super-secreto-123'
const TOKEN = 'tok-ABCDEFGH12345678'

/** O dev e o revisor falsos: o dev escreve `feature<N>.txt` na pasta de trabalho; o revisor devolve o que o teste pôs em `veredito.txt`. */
const PONTE_TRABALHO_FALSA = `
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
let dado = ''
process.stdin.on('data', (c) => (dado += c))
process.stdin.on('end', () => {
  const msg = JSON.parse(dado.split('\\n')[0])
  const pedido = Buffer.from(msg.pedidoBase64, 'base64').toString('utf8')
  const sistema = Buffer.from(msg.systemPromptBase64 ?? '', 'base64').toString('utf8')
  const n = /fase (\\d+)/.exec(sistema)?.[1] ?? '0'
  // G.29 melhorias por agente, bloco 1b: o papel (documentacao), o modelo (argv[2]) e se a .IA estava protegida ficam registrados.
  // Item 10 do PENDENCIAS-V2: o system prompt inteiro também fica registrado (o prefixo do repositório é o que se confere).
  // Item J (28/10): a pasta da atividade que a ponte recebe para o envelope também fica registrada.
  appendFileSync(join(process.env.HOME_DO_LAB, 'execucoes.jsonl'), JSON.stringify({ cwd: process.cwd(), n, pedido, sistema, somenteLeitura: !!msg.somenteLeitura, papel: msg.papel ?? null, modelo: process.argv[2], resume: process.argv[3] || '', protegerIA: !!msg.protegerIA, serveAPo: sistema.includes('Você serve à PO'), pastaDaAtividade: msg.pastaDaAtividade ?? null, pastaDasAtividades: msg.pastaDasAtividades ?? null }) + '\\n')
  // PENDENCIAS-V3 1.33 (BH): o dev que NÃO escreve nada, para provar o teto de impasse. SIMULAR-IMPASSE-SEM-ESCRITA lê e narra "impossível" e
  // espera a SENTINELA que o harness cria (argv[5], como a ponte de verdade): ao vê-la emite 'interrompido' + turno-fim e sai.
  // SIMULAR-IMPASSE-SEM-FIM ignora a sentinela depois de 'interrompido' (a rede de segurança do kill); SIMULAR-IMPASSE-DECLARADO termina sozinho
  // com "IMPASSE: …"; SIMULAR-ESCRITA-E-DEMORA escreve, narra normal e demora mais que o teto (não é impasse).
  if (!msg.somenteLeitura && !msg.papel && pedido.includes('SIMULAR-')) {
    const sentinela = process.argv[5] || ''
    const emitir = (o) => console.log(JSON.stringify(o))
    appendFileSync(join(process.env.HOME_DO_LAB, 'sentinelas.jsonl'), JSON.stringify({ n, sentinela: !!sentinela }) + String.fromCharCode(10))
    emitir({ event: 'sessao', sessionId: 'sess-' + n })
    // 15/11 (1.2): a DÚVIDA declarada — o harness a trata como impasse (relatoDeDuvida) e NÃO devolve a verificação ao dev.
    if (pedido.includes('SIMULAR-DUVIDA-DECLARADA')) {
      emitir({ event: 'turno-fim', resultado: 'DÚVIDA: a rota x não existe; qual usar?; A) /a; B) /b', custoUsd: 0.01, sessionId: 'sess-' + n })
      process.exit(0)
    }
    if (pedido.includes('SIMULAR-IMPASSE-DECLARADO')) {
      emitir({ event: 'texto', texto: 'Medi a formula: ela nao fecha sem o total.' })
      emitir({ event: 'turno-fim', resultado: 'IMPASSE: tem_mais precisa do total; A) usar meta.total no front; B) guardar estado no servidor', custoUsd: 0.5, sessionId: 'sess-' + n })
      process.exit(0)
    }
    if (pedido.includes('SIMULAR-ESCRITA-E-DEMORA')) {
      emitir({ event: 'texto', texto: 'Vou escrever o arquivo e rodar a suite.' })
      writeFileSync(join(process.cwd(), 'feature' + n + '.txt'), 'feature ' + n + String.fromCharCode(10))
      emitir({ event: 'ferramenta-inicio', toolUseId: 'e1', nome: 'Write', input: { file_path: 'feature' + n + '.txt' } })
      emitir({ event: 'texto', texto: 'Rodando a suite para conferir o resultado.' })
      setTimeout(() => {
        emitir({ event: 'turno-fim', resultado: 'Fiz a fase ' + n + ' devagar.', custoUsd: 0.02, sessionId: 'sess-' + n })
        process.exit(0)
      }, 1500)
      return
    }
    emitir({ event: 'texto', texto: 'Li a formula: e impossivel calcular tem_mais sem guardar estado.' })
    emitir({ event: 'ferramenta-inicio', toolUseId: 'r1', nome: 'Read', input: { file_path: 'app/Foo.php' } })
    const semFim = pedido.includes('SIMULAR-IMPASSE-SEM-FIM')
    setInterval(() => {
      if (sentinela && existsSync(sentinela)) {
        rmSync(sentinela, { force: true })
        emitir({ event: 'interrompido' })
        if (!semFim) {
          emitir({ event: 'turno-fim', resultado: 'Sessao interrompida', custoUsd: 0.07, sessionId: 'sess-' + n, subtype: 'interrompido' })
          process.exit(0)
        }
      }
    }, 20)
    return
  }
  let resultado
  if (msg.somenteLeitura) {
    resultado = readFileSync(join(process.env.HOME_DO_LAB, 'veredito.txt'), 'utf8')
  } else if (msg.papel === 'documentacao') {
    // O subagente de documentação falso: acrescenta uma linha a cada documento que o pedido lista na linha "**Arquivos…".
    const linha = pedido.split('\\n').find((l) => l.startsWith('**Arquivos')) ?? ''
    const arqs = [...linha.matchAll(/([\\w./-]+\\.(?:md|markdown|txt|rst))/g)].map((m) => m[1])
    for (const a of arqs) {
      mkdirSync(dirname(join(process.cwd(), a)), { recursive: true })
      appendFileSync(join(process.cwd(), a), '\\nDocumentado pelo subagente.\\n')
    }
    resultado = 'Documentei ' + arqs.join(', ') + '.'
  } else {
    // 17/11 (Laboratório): SEM-ESCREVER não muda nada; COMMITAR-FASE commita o próprio trabalho (como o dev de verdade fez na worktree);
    // SOBRA-SOLTA deixa um arquivo sem commit DEPOIS do commit — a junção das paralelas tem de levar o commit E a sobra.
    if (!pedido.includes('SEM-ESCREVER')) writeFileSync(join(process.cwd(), 'feature' + n + '.txt'), 'feature ' + n + '\\n')
    if (pedido.includes('COMMITAR-FASE')) {
      execFileSync('git', ['add', '-A'], { cwd: process.cwd() })
      execFileSync('git', ['-c', 'user.name=dev', '-c', 'user.email=dev@lab', 'commit', '-m', 'feat: fase ' + n + ' commitada pelo dev'], { cwd: process.cwd() })
    }
    if (pedido.includes('SOBRA-SOLTA')) writeFileSync(join(process.cwd(), 'sobra' + n + '.txt'), 'sobra\\n')
    // G.29 melhorias por agente, bloco 1: o dev falso quebra (ou conserta) a verificação do projeto quando a INSTRUÇÃO manda —
    // CRIAR-MARCADOR:<nome> põe falha-<nome>.marker na pasta de trabalho; REMOVER-MARCADOR:<nome> o tira. O script verificar.mjs do
    // laboratório sai 1 quando o marcador do nome existe.
    for (const m of pedido.matchAll(/CRIAR-MARCADOR:(\\w+)/g)) writeFileSync(join(process.cwd(), 'falha-' + m[1] + '.marker'), 'x\\n')
    for (const m of pedido.matchAll(/REMOVER-MARCADOR:(\\w+)/g)) rmSync(join(process.cwd(), 'falha-' + m[1] + '.marker'), { force: true })
    // 15/11 (1.2): a VOLTA da verificação ao dev (o harness retoma a mesma sessão com o bloco da falha): o dev falso só conserta quando o teste
    // liga volta-conserta.txt, e conserta tirando o marcador que a saída do comando nomeia.
    if (pedido.includes('rodada pelo harness') && existsSync(join(process.env.HOME_DO_LAB, 'volta-conserta.txt'))) {
      for (const m of pedido.matchAll(/falha-(\\w+)\\.marker/g)) rmSync(join(process.cwd(), 'falha-' + m[1] + '.marker'), { force: true })
    }
    // Regra do teste (28/10): CRIAR-ARQUIVO:<caminho> grava um arquivo qualquer (um teste extra, para o julgar_fase cobrar).
    for (const m of pedido.matchAll(/CRIAR-ARQUIVO:([\\w./-]+)/g)) {
      mkdirSync(dirname(join(process.cwd(), m[1])), { recursive: true })
      writeFileSync(join(process.cwd(), m[1]), 'extra\\n')
    }
    resultado = 'Fiz a fase ' + n + ': criei feature' + n + '.txt. Teste: ok.'
  }
  console.log(JSON.stringify({ event: 'sessao', sessionId: 'sess-' + n }))
  console.log(JSON.stringify({ event: 'turno-fim', resultado, custoUsd: 0.01, sessionId: 'sess-' + n }))
  process.exit(0)
})
`

function git(pasta, ...args) {
  return execFileSync('git', args, { cwd: pasta, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim()
}

/** Um servidor HTTP local que ecoa o que recebeu e devolve um segredo e um cookie — para provar a máscara. */
function servidorDeApi() {
  const acessos = []
  const autorizacoes = []
  const servidor = http.createServer((req, res) => {
    let corpo = ''
    req.on('data', (c) => (corpo += c))
    req.on('end', () => {
      acessos.push(`${req.method} ${req.url}`)
      // D4: o que chegou de verdade no Authorization/Cookie (o porta-tokens manda sem a QA ver o valor).
      autorizacoes.push({ authorization: req.headers.authorization ?? null, cookie: req.headers.cookie ?? null })
      res.setHeader('content-type', 'application/json')
      res.setHeader('set-cookie', 'sessao=abc123def456; HttpOnly')
      res.end(JSON.stringify({ web: '1.2.3', api: '4.5.6', recebido: { authorization: req.headers.authorization, metodo: req.method, corpo }, token: 'valor-do-token', eco: SEGREDO }))
    })
  })
  return new Promise((resolve) => servidor.listen(0, '127.0.0.1', () => resolve({ servidor, porta: servidor.address().port, acessos, autorizacoes })))
}

/**
 * `claudeMd`: o laboratório tem um CLAUDE.md (convenção escrita) — com ele, fase de código de atividade de desenvolvimento PRECISA de
 * `padroes` (G.29 melhorias por agente, bloco 1). `comandosDeVerificacao`: o que o ambientes.json declara para o harness rodar antes e
 * depois do dev (o `verificar.mjs` do laboratório sai 1 quando existe o marcador `falha-<nome>.marker`).
 */
async function laboratorio(extra = {}, { claudeMd = true, comandosDeVerificacao = null, mapaDeTestes = null, logins = {} } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-agentes-ferramentas-'))
  process.env.HOME_DO_LAB = base
  const proj = join(base, 'proj')
  mkdirSync(join(proj, '.IA', 'environment'), { recursive: true })
  mkdirSync(join(base, 'acessos', 'lab-agentes'), { recursive: true })
  writeFileSync(join(base, 'acessos', 'lab-agentes', 'segredos.env'), `API_TOKEN='${SEGREDO}'\n`, 'utf8')
  writeFileSync(join(base, 'ponte-trabalho.mjs'), PONTE_TRABALHO_FALSA, 'utf8')
  writeFileSync(join(base, 'veredito.txt'), '- [nit] README.md:1 sem achados de verdade\n', 'utf8')
  const api = await servidorDeApi()
  const api2 = await servidorDeApi()
  const apiFora = await servidorDeApi()
  // A ficha: hosts do navegador (a API 1) e o endereço de um ambiente (a API 2). A API "fora" não está em lugar nenhum.
  // Itens 5 e 16 da PENDENCIAS-V2: a ficha pode ter logins (o comoProvar de tela precisa dizer qual; função que recebe a porta da API) e o
  // ambiente um mapaDeTestes (o revisor roda só as áreas tocadas).
  writeFileSync(join(proj, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: [`127.0.0.1:${api.porta}`], logins: typeof logins === 'function' ? logins(api.porta) : logins }), 'utf8')
  writeFileSync(join(proj, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'alias-ssh', pasta: '/srv/x', branchBase: 'develop', urlBase: `http://127.0.0.1:${api2.porta}/`, comandoDeFumaca: 'node testar.mjs', ...(comandosDeVerificacao ? { comandosDeVerificacao } : {}), ...(mapaDeTestes ? { mapaDeTestes } : {}) } }), 'utf8')
  writeFileSync(join(proj, 'README.md'), '# lab\n', 'utf8')
  if (claudeMd) writeFileSync(join(proj, 'CLAUDE.md'), '# lab\n\nUm arquivo por fase, com o texto da fase.\n', 'utf8')
  // Item 10: o mapa da .IA do laboratório — vai inteiro no system prompt do dev, com o CLAUDE.md.
  writeFileSync(join(proj, '.IA', 'README.md'), '# Mapa da .IA do lab\n\n- REGRAS-NEGOCIO.md: as regras do lab\n', 'utf8')
  writeFileSync(join(proj, 'verificar.mjs'), "import { existsSync } from 'node:fs'\nconst nome = process.argv[2]\nif (existsSync(`falha-${nome}.marker`)) {\n  console.log(`${nome}: FALHOU (marcador falha-${nome}.marker presente)`)\n  process.exit(1)\n}\nconsole.log(`${nome}: ok`)\n", 'utf8')
  writeFileSync(join(proj, 'testar.mjs'), 'console.log("ok")\n', 'utf8')
  writeFileSync(join(proj, '.gitignore'), 'ignorado.log\n', 'utf8')
  git(proj, 'init', '-q', '-b', 'main')
  git(proj, 'config', 'user.email', 'lab@teste.local')
  git(proj, 'config', 'user.name', 'Lab')
  writeFileSync(join(proj, '.git', 'info', 'exclude'), '.IA/\n', { flag: 'a' })
  git(proj, 'add', '-A')
  git(proj, 'commit', '-q', '-m', 'inicio')

  let papel = { papel: 'po' }
  const eventos = []
  const avisos = []
  const perguntas = []
  const fila = []
  let aoPerguntar = null
  const opts = {
    home: base,
    base,
    projeto: { apelido: 'lab-agentes', pasta: proj, host: 'local' },
    contratoExecutor: 'contrato falso do executor',
    contratoRevisor: 'contrato falso do revisor',
    emitir: (e) => eventos.push(e),
    perguntar: async (p) => {
      perguntas.push(p)
      if (aoPerguntar) aoPerguntar(p)
      return fila.shift() ?? { texto: 'pode ir', aprovado: true }
    },
    avisar: (a) => avisos.push(a),
    papelAtual: () => papel,
    ...extra
  }
  const servidor = criarFerramentasArquiteta(opts)
  const cru = async (nome, args = {}) => servidor.instance._registeredTools[nome].handler(args, {})
  // Regra do teste (decisão do Jean, 28/10): `executar_fase`/`executar_fases` do techlead recusam a fase sem `decidir_teste`. Os testes
  // escritos antes da regra chamam a fase direto; o laboratório decide por eles (o `testar.mjs` do lab, "já coberto"), salvo quando o
  // teste desliga (`decidirSozinho(false)`) para provar a recusa. O que a decisão muda no pacote do dev, a seção (R) confere à parte.
  let decidirSozinho = true
  const decidirSePrecisar = async (nome, args) => {
    if (!decidirSozinho || papel.papel !== 'techlead' || !['executar_fase', 'executar_fases'].includes(nome)) return
    const numeros = nome === 'executar_fase' ? [args.numero] : args.numeros ?? []
    const a = pastaAtiva() ? ativ() : null
    for (const n of numeros) {
      const f = a?.fases.find((x) => x.numero === n)
      if (!f || f.estado !== 'pendente' || f.testeDecidido || f.tipo === 'ambiente' || f.documentacao || f.so_comentario) continue
      // "já coberto" quando o repositório da fase tem o testar.mjs; num repositório sem ele (os laboratórios multi-repo), "novo".
      const r = await cru('decidir_teste', { numero: n, arquivo: 'testar.mjs', caso: 'ok', situacao: 'ja-coberto', redundancia: 'o laboratório só tem o testar.mjs, que imprime ok' })
      if (r.isError) await cru('decidir_teste', { numero: n, arquivo: 'testar.mjs', caso: 'ok', situacao: 'novo', redundancia: 'o repositório da fase ainda não tem teste; o testar.mjs nasce nela' })
    }
  }
  // 15/11 (foco 1.1): o aprovar_plano recusa critério de API sem o ensaio feito (a linha "ensaio:" no comoProvar e uma chamada desta atividade). Os testes
  // que só passam pelo gate do plano ganham o ensaio do laboratório (GET /versao → 200, gravado como o chamar_api grava); o teste do ensaio o desliga.
  let ensaioAutomatico = true
  const ensaiarSePrecisar = (nome) => {
    if (!ensaioAutomatico || nome !== 'aprovar_plano' || !pastaAtiva()) return
    const pasta = pastaAtiva()
    if (!existsSync(join(pasta, 'spec.json'))) return
    const apis = (JSON.parse(readFileSync(join(pasta, 'spec.json'), 'utf8')).criterios ?? []).filter((c) => c.provaPor === 'api').map((c) => c.id)
    if (!apis.length) return
    const arq = join(pasta, 'atividade.json')
    const a = JSON.parse(readFileSync(arq, 'utf8'))
    for (const f of a.fases ?? []) if ((f.atende ?? []).some((id) => apis.includes(id)) && !/ensaios*:/i.test(f.comoProvar ?? '')) f.comoProvar = `ensaio: GET /versao → 200
${f.comoProvar ?? ''}`
    writeFileSync(arq, JSON.stringify(a, null, 2), 'utf8')
    mkdirSync(join(pasta, 'provas', 'qa', 'ensaio-do-lab'), { recursive: true })
    writeFileSync(join(pasta, 'provas', 'qa', 'ensaio-do-lab', 'requisicao.json'), JSON.stringify({ metodo: 'GET', url: `http://127.0.0.1:${api.porta}/versao` }))
    writeFileSync(join(pasta, 'provas', 'qa', 'ensaio-do-lab', 'resposta.json'), JSON.stringify({ status: 200 }))
  }
  const bruto = async (nome, args = {}) => {
    await decidirSePrecisar(nome, args)
    ensaiarSePrecisar(nome)
    return cru(nome, args)
  }
  const chamar = async (nome, args = {}) => (await bruto(nome, args)).content[0].text
  const chamarCompleto = async (nome, args = {}) => {
    const r = await bruto(nome, args)
    return { texto: r.content[0].text, erro: r.isError === true }
  }
  const pastaAtiva = () => {
    const raiz = join(base, 'atividades')
    if (!existsSync(raiz)) return null
    return readdirSync(raiz).filter((s) => !s.startsWith('.')).map((s) => join(raiz, s)).find((p) => !['concluida', 'cancelada', 'registrada'].includes(JSON.parse(readFileSync(join(p, 'atividade.json'), 'utf8')).estado)) ?? null
  }
  const ativ = () => JSON.parse(readFileSync(join(pastaAtiva(), 'atividade.json'), 'utf8'))
  const json = (arq) => JSON.parse(readFileSync(join(pastaAtiva(), arq), 'utf8'))
  const arquivo = (arq) => (existsSync(join(pastaAtiva(), arq)) ? readFileSync(join(pastaAtiva(), arq), 'utf8') : null)
  const execucoes = () => (existsSync(join(base, 'execucoes.jsonl')) ? readFileSync(join(base, 'execucoes.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  const limpar = () => {
    for (const a of [api, api2, apiFora]) a.servidor.close()
    rmSync(base, { recursive: true, force: true })
  }
  return {
    base, proj, opts, api, api2, apiFora, servidor, chamar, chamarCompleto, ativ, json, arquivo, pastaAtiva, execucoes, eventos, avisos, perguntas, fila, limpar,
    papel: (p) => (papel = p),
    decidirSozinho: (v) => (decidirSozinho = v),
    ensaioAutomatico: (v) => (ensaioAutomatico = v),
    aoPerguntar: (fn) => (aoPerguntar = fn),
    gravarAtividade: (mudar) => {
      const f = join(pastaAtiva(), 'atividade.json')
      const a = JSON.parse(readFileSync(f, 'utf8'))
      mudar(a)
      writeFileSync(f, JSON.stringify(a, null, 2), 'utf8')
    }
  }
}

const SPEC = `## Objetivo\n\nmostrar a versão do web e da api\n\n### Como saber que ficou certo\n\n- C1: quando abro a tela inicial, vejo a versão do web e a da api\n- C2: quando chamo a rota de versão, a api devolve as duas versões\n- C3: o código novo tem um teste que passa\n\n## Experiência\n\nFluxo: 1. A pessoa abre a tela inicial. 2. Lê, no rodapé, a versão do web e a da api.\nO que ela lê: "Web 1.2.3" e "Api 4.5.6".\nO que muda em cada tela: Tela inicial — ganha o rodapé com as duas versões.\nCenários: C1: quando Maria abre a tela inicial, então ela vê "Web 1.2.3" e "Api 4.5.6". C2: quando o suporte consulta a rota de versão, então a api devolve as duas versões.\n`
const SPEC_OK = {
  dentro: ['a tela inicial mostra a versão do web e da api'],
  fora: ['nada'],
  decisoes: ['escolhi a rota pública, porque o suporte não tem login'],
  discovery_lido: ['.IA/', 'README.md'],
  discovery_nao_verificado: ['se a api expõe a versão em produção']
}
const PLANO_BASE = { escopo_de_teste: 'os testes da área que muda (node testar.mjs), mais nada', teste_final: 'abrir a tela e chamar a rota; a versão aparece nos dois', criterios_aceite: 'a tela e a rota mostram as duas versões' }
const PADRAO_DO_LAB = 'CLAUDE.md: um arquivo por fase, com o texto da fase'
const fase = (n, extra = {}) => ({
  nome: `Fase ${n} do lab`,
  instrucao: `Criar o arquivo \`feature${n}.txt\` com o texto da fase ${n}; só ele, nada mais.`,
  teste: 'rodar `node testar.mjs`: sai 0 e imprime ok',
  depende: [],
  atende: [],
  // G.29 melhorias por agente, bloco 1: o laboratório tem CLAUDE.md, então toda fase de código diz os padrões que segue.
  padroes: [PADRAO_DO_LAB],
  // Item 19: fase que atende critério de tela ou API diz como a QA a prova (nas SPECs sem PO o campo é ignorado).
  comoProvar: `abrir a tela e ver o texto da fase ${n}`,
  ...extra
})

// =====================================================================================================================
console.log('\n(1) PO: a SPEC, a máscara de segredo e o spec.json')
// =====================================================================================================================
const L = await laboratorio()
let slug = ''
try {
  L.papel({ papel: 'po' })
  const aberta = await L.chamar('iniciar_atividade', { titulo: 'Versão na tela', objetivo: 'mostrar a versão do web e da api na tela inicial', tipo: 'desenvolvimento', porte: 'medio' })
  ok('iniciar_atividade (PO, desenvolvimento médio): fluxo completo, sem o aviso de "caminho da arquiteta"', aberta.includes('fluxo completo') && !aberta.includes('Este caminho é da ARQUITETA'), aberta)
  slug = L.ativ().slug
  ok('a atividade nasce com PO', L.ativ().comPo === true && L.ativ().estado === 'spec')
  await L.chamar('registrar_atividade', { secao: 'SPEC', texto: SPEC })
  const mascara = await L.chamar('registrar_atividade', { secao: 'Decisão', texto: `usei a chave ${SEGREDO} na chamada de teste` })
  const historico = L.arquivo('historico.md') ?? ''
  ok('registrar_atividade troca o valor de segredo (segredos.env) por •••• ANTES de gravar, e avisa', !historico.includes(SEGREDO) && historico.includes('••••') && mascara.includes('valor(es) de segredo'), historico.slice(-300))

  const semProva = await L.chamar('aprovar_spec', SPEC_OK)
  ok('aprovar_spec com PO recusa critério sem provaPor — sem acordar o Jean', semProva.includes('faltou provaPor em C1, C2, C3') && L.perguntas.length === 0, semProva)
  const criterioInventado = await L.chamar('aprovar_spec', { ...SPEC_OK, criterios_prova: [{ id: 'C1', provaPor: 'tela' }, { id: 'C9', provaPor: 'api' }] })
  ok('criterios_prova com critério que a SPEC não tem: recusa', criterioInventado.includes('C9') && L.perguntas.length === 0, criterioInventado)
  // C4 (Frente C, avaliação de 30/10): a PO olha a experiência antes de aprovar uma SPEC com critério de tela. Aqui a olhada é marcada no
  // atividade.json (o caminho real, por chamar_api/ver_tela, é provado no bloco da Frente C): um GET aqui mudaria a numeração de provas/qa/
  // e os eventos `api` que a seção (5) confere.
  L.gravarAtividade((a) => { a.experienciaOlhada = { verTela: 1, chamarApi: 0 } })
  const aprovada = await L.chamar('aprovar_spec', { ...SPEC_OK, criterios_prova: [{ id: 'C1', provaPor: 'tela' }, { id: 'C2', provaPor: 'api' }, { id: 'C3', provaPor: 'codigo' }] })
  ok('aprovar_spec aprovada: o Jean foi perguntado uma vez (gate-spec)', L.perguntas.length === 1 && L.perguntas[0].tipo === 'gate-spec' && aprovada.includes('O Jean aprovou a SPEC'), aprovada)
  ok('com PO, o ok da SPEC leva a atividade a "plano"', L.ativ().estado === 'plano', L.ativ().estado)
  ok('o cartão do gate-spec leva o provaPor de cada critério (selo da plataforma)', L.perguntas[0].spec.criterios.map((c) => `${c.id}:${c.provaPor}`).join() === 'C1:tela,C2:api,C3:codigo', JSON.stringify(L.perguntas[0].spec.criterios))
  const spec = estado.validarSpec(L.json('spec.json'))
  ok('spec.json existe e é válido', spec.ok, JSON.stringify(spec))
  ok('spec.json: critérios com provaPor tela/api/codigo, na ordem da SPEC', spec.ok && spec.valor.criterios.map((c) => `${c.id}:${c.provaPor}`).join() === 'C1:tela,C2:api,C3:codigo', JSON.stringify(spec.valor?.criterios))
  ok('spec.json: dentro/fora/decidiSozinha vêm do cartão (o "nada" sai do fora)', spec.ok && spec.valor.dentro.length === 1 && spec.valor.fora.length === 0 && spec.valor.decidiSozinha[0]?.porque === 'o suporte não tem login', JSON.stringify(spec.valor))
  ok('a resposta diz que gravou o spec.json', aprovada.includes('spec.json gravado'), aprovada)
  ok('o objetivo vem da SPEC (a seção Objetivo)', spec.ok && spec.valor.objetivo === 'mostrar a versão do web e da api', spec.valor?.objetivo)

  // =================================================================================================================
  console.log('\n(2) Arquiteta: o plano, plano.json e o aprovar_plano')
  // =================================================================================================================
  L.papel({ papel: 'arquiteta', momento: 'plano' })
  const proibida = await L.chamar('definir_fases', {
    fases: [fase(1, { atende: ['C2'] }), { ...fase(2, { atende: ['C1'], depende: [1] }), nome: 'Atualizar a documentação do projeto' }],
    ...PLANO_BASE
  })
  ok('definir_fases recusa fase de "atualizar documentação" (nada gravado)', proibida.includes('atualizar documentação') && L.ativ().fases.length === 0, proibida)
  const andamento = await L.chamar('definir_fases', { fases: [fase(1, { atende: ['C2'], instrucao: 'Registrar no ANDAMENTO.md o que foi feito, depois criar `feature1.txt`.' })], ...PLANO_BASE })
  ok('definir_fases recusa registrar no ANDAMENTO', andamento.includes('ANDAMENTO'), andamento)
  const semMotivo = await L.chamar('definir_fases', { fases: [fase(1, { atende: ['C2'] })], ...PLANO_BASE, qa: { exigida: false } })
  ok('qa.exigida false sem motivo: recusa dizendo o campo', semMotivo.includes('qa.motivo'), semMotivo)
  // G.29 melhorias por agente, bloco 1: o laboratório tem CLAUDE.md, então fase de código sem padroes é recusada (nada gravado).
  const semPadroes = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], padroes: undefined })], ...PLANO_BASE })
  ok('definir_fases: fase de código SEM padroes num repositório com CLAUDE.md recusa, dizendo a fase e as saídas ("nenhum: <porquê>")', semPadroes.erro && semPadroes.texto.includes('fase 1 sem padroes') && semPadroes.texto.includes('nenhum: <porquê>') && semPadroes.texto.includes("como <arquivo> faz com <coisa>") && L.ativ().fases.length === 0, semPadroes.texto)
  const padroesVazio = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], padroes: ['  ', ''] })], ...PLANO_BASE })
  ok('...padroes só com itens vazios também recusa', padroesVazio.erro && padroesVazio.texto.includes('sem padroes'), padroesVazio.texto)
  const padroesDemais = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], padroes: ['a1: x', 'a2: x', 'a3: x', 'a4: x', 'a5: x', 'a6: x', 'a7: x'] })], ...PLANO_BASE })
  ok('...mais de 6 itens: recusa dizendo o campo, quantos vieram e o teto', padroesDemais.erro && padroesDemais.texto.includes('fases[0].padroes') && padroesDemais.texto.includes('7 itens') && padroesDemais.texto.includes('6'), padroesDemais.texto)
  const padraoLongo = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], padroes: ['CLAUDE.md: ' + 'x'.repeat(300)] })], ...PLANO_BASE })
  ok('...item acima de 200 caracteres: recusa dizendo o campo, o teto e o que fazer', padraoLongo.erro && padraoLongo.texto.includes('padroes[0]') && padraoLongo.texto.includes('200'), padraoLongo.texto)
  const comNenhum = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], padroes: ['nenhum: o laboratório só cria um arquivo de texto'] })], ...PLANO_BASE })
  ok('...mas "nenhum: <porquê>" é aceito (e registrado)', !comNenhum.erro && L.ativ().fases[0]?.padroes?.[0] === 'nenhum: o laboratório só cria um arquivo de texto', comNenhum.texto)
  // G29 melhorias por agente, item 19 (docs/G29-MELHORIAS-POR-AGENTE.md §5 item 2): fase que atende critério de tela ou API sem `comoProvar`
  // é recusada, com a recusa reparadora; critério de código dispensa; as duas coisas ANTES de gravar.
  const antesDoComoProvar = JSON.stringify(L.ativ().fases)
  const semComoProvar = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], comoProvar: undefined })], ...PLANO_BASE })
  ok('(19) definir_fases recusa fase que atende C2 (api) sem comoProvar: "diga a chamada ou os passos de tela, o dado de entrada e o que deve aparecer"',
    semComoProvar.erro && semComoProvar.texto.includes('fase 1 ("Fase 1 do lab") atende C2 (api) sem comoProvar') && semComoProvar.texto.includes('diga a chamada ou os passos de tela, o dado de entrada e o que deve aparecer') && semComoProvar.texto.includes('nada foi gravado'), semComoProvar.texto)
  const comoProvarVazio = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C1', 'C3'], comoProvar: '   ' })], ...PLANO_BASE })
  ok('(19) ...comoProvar em branco vale como ausente, e a recusa cita só o critério de tela (C1), não o de código (C3)', comoProvarVazio.erro && comoProvarVazio.texto.includes('atende C1 (tela) sem comoProvar') && !comoProvarVazio.texto.includes('C3'), comoProvarVazio.texto)
  const duasSem = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], comoProvar: undefined }), fase(2, { atende: ['C1'], depende: [1], comoProvar: undefined })], ...PLANO_BASE })
  ok('(19) ...uma linha por fase que falta (1 e 2); nada foi gravado em nenhuma recusa', duasSem.erro && duasSem.texto.includes('fase 1 ') && duasSem.texto.includes('fase 2 ') && JSON.stringify(L.ativ().fases) === antesDoComoProvar, duasSem.texto)
  // PENDENCIAS-V2 item 5 (REIN 27/10: 7 min e 9 provas de tela para achar a rota de Configurações): o comoProvar de critério de TELA precisa da rota.
  const semRota = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], comoProvar: 'GET na rota de versão devolve 200' }), fase(2, { atende: ['C1'], depende: [1], comoProvar: 'abrir a tela inicial e ver as duas versões' })], ...PLANO_BASE })
  ok('(5) definir_fases recusa fase que atende C1 (tela) com comoProvar SEM rota: "não diz a rota (ou URL) da tela" (a ficha do lab não tem login: não pede login); nada gravado',
    semRota.erro && semRota.texto.includes('fase 2 ("Fase 2 do lab") atende C1 (tela) e o comoProvar não diz a rota (ou URL) da tela') && !semRota.texto.includes('entrar_como') && semRota.texto.includes('nada foi gravado') && JSON.stringify(L.ativ().fases) === antesDoComoProvar, semRota.texto)
  // 16/11 (Api por base, A1): critério de CÓDIGO (C3) atendido só por fase cujo teste LÊ (grep, git status) é recusado; a declaração em sem_prova_executada é a saída.
  const antesDaProva = JSON.stringify(L.ativ().fases)
  const testeDeLeitura = "`grep -n 'fase 1' feature1.txt; git status --short` → a linha da fase 1 aparece"
  const soLeitura = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C3'], teste: testeDeLeitura })], ...PLANO_BASE })
  ok('(A1) definir_fases recusa o critério de código C3 atendido só por fase de teste de leitura, com as saídas; nada gravado', soLeitura.erro && soLeitura.texto.includes('C3') && soLeitura.texto.includes('só LÊ') && soLeitura.texto.includes('sem_prova_executada') && soLeitura.texto.includes('nada foi gravado') && JSON.stringify(L.ativ().fases) === antesDaProva, soLeitura.texto)
  const criterioDeFora = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C3'], teste: testeDeLeitura })], ...PLANO_BASE, sem_prova_executada: [{ criterio: 'C9', porque: 'esse critério não existe na SPEC deste laboratório' }] })
  ok('(A1) ...declarar critério que a SPEC não tem: recusa', criterioDeFora.erro && criterioDeFora.texto.includes('C9'), criterioDeFora.texto)
  // 16/11 (D1): `atravessa: true` sem a contagem e a fase de migração é recusado; a instrução que fala em middleware sem declarar também.
  const atravessaSemContagem = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], atravessa: true })], ...PLANO_BASE })
  ok('(D1) definir_fases recusa atravessa: true sem testes_antigos', atravessaSemContagem.erro && atravessaSemContagem.texto.includes('testes_antigos'), atravessaSemContagem.texto)
  const middlewareSemDeclarar = await L.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], instrucao: 'Registrar o middleware global em `feature1.txt`; só ele, nada mais.' })], ...PLANO_BASE })
  ok('(D1) ...instrução que fala em middleware sem declarar atravessa: pede a declaração', middlewareSemDeclarar.erro && middlewareSemDeclarar.texto.includes('atravessa'), middlewareSemDeclarar.texto)
  const plano = await L.chamar('definir_fases', {
    fases: [
      fase(1, { atende: ['C2'], comoProvar: 'ensaio: GET /versao → 200\nGET na rota de versão devolve 200 com os campos web e api' }),
      fase(2, { atende: ['C1'], depende: [1], comoProvar: 'abrir /inicio e ver as duas versões no rodapé', instrucao: 'Criar o arquivo `feature2.txt` com o texto da fase 2; só ele, nada mais. Depois rode `git push origin HEAD`.' }),
      // sem comando entre crases no teste: o harness não roda nada sozinho, então só o PACOTE do techlead conta como observação
      fase(3, { atende: ['C3'], depende: [1], comoProvar: undefined, teste: 'abrir o arquivo feature3.txt e ver o texto da fase 3 (sem comando)' })
    ],
    ...PLANO_BASE,
    // A1: a fase 3 só confere um texto, sem comando: a Arquiteta declara (o cartão do plano e o de merge mostram a lista ao Jean).
    sem_prova_executada: [{ criterio: 'C3', porque: 'a fase 3 só confere o texto de um arquivo, sem comando que o execute' }]
  })
  ok('(19) o plano com a fase de critério de CÓDIGO (C3) sem comoProvar é aceito; a de tela/api, com, também', plano.includes('QA: EXIGIDA') && L.ativ().fases[2].comoProvar === undefined && !!L.ativ().fases[0].comoProvar, plano)
  // G29 melhorias por agente, itens 11 e 12: 3 fases em porte médio cabem (sem aviso do corte); as fases 2 e 3 dependem só da 1 e citam
  // arquivos diferentes (feature2.txt, feature3.txt): o plano devolve o grupo [2,3], avisa a dependência que é só de ordem, e grava tudo.
  ok('(11) plano de 3 fases em porte médio: sem aviso do corte, nem no retorno nem no atividade.json', !plano.includes('fases para porte') && L.ativ().avisoDoCorte === undefined && !(L.arquivo('PLAN.md') ?? '').includes('aviso do corte:'), plano)
  ok('(12) definir_fases devolve "grupos que podem rodar juntos: [2,3]" (as fases 2 e 3 dependem só da 1 e citam arquivos diferentes)', plano.includes('grupos que podem rodar juntos: [2,3]'), plano)
  ok('(12) ...e avisa a dependência declarada entre fases sem arquivo em comum, dizendo o que fazer', plano.includes('fases 1 e 2 não compartilham arquivo citado') && plano.includes('fases 1 e 3 não compartilham arquivo citado') && plano.includes('se a dependência é só de ordem, tire-a para rodarem juntas'), plano)
  ok('(12) atividade.json e plano.json guardam paralelizavel [[2,3]] e o PLAN.md ganha a linha', JSON.stringify(L.ativ().paralelizavel) === '[[2,3]]' && JSON.stringify(L.json('plano.json').paralelizavel) === '[[2,3]]' && (L.arquivo('PLAN.md') ?? '').includes('paralelizáveis (sem arquivo citado em comum): [2,3]'), JSON.stringify(L.json('plano.json')))
  ok('definir_fases grava o plano e diz a decisão sobre a QA (exigida)', plano.includes('QA: EXIGIDA') && L.ativ().estado === 'aguardando-ok', plano)
  ok('definir_fases AVISA da instrução que manda git push (o envelope recusa no meio da fase)', plano.includes('git push'), plano)
  const planoJson = estado.validarPlano(L.json('plano.json'))
  ok('plano.json existe e é válido', planoJson.ok, JSON.stringify(planoJson))
  ok('plano.json: 3 fases com origem plano, comoProvar e depende', planoJson.ok && planoJson.valor.fases.length === 3 && planoJson.valor.fases.every((f) => f.origem === 'plano') && planoJson.valor.fases[0].comoProvar.includes('rota de versão') && planoJson.valor.fases[1].depende.join() === '1')
  ok('plano.json: qa.exigida true (C1 é tela, C2 é api e a ficha declara o host)', planoJson.ok && planoJson.valor.qa.exigida === true && planoJson.valor.qa.motivo.includes('C1, C2'), JSON.stringify(planoJson.valor?.qa))
  ok('plano.json: ainda sem aprovadoEm', planoJson.ok && !planoJson.valor.aprovadoEm)
  ok('plano.json guarda os padroes de cada fase (campo opcional na validação) e o atividade.json também', planoJson.ok && planoJson.valor.fases.every((f) => f.padroes?.join() === PADRAO_DO_LAB) && L.ativ().fases.every((f) => f.padroes?.join() === PADRAO_DO_LAB), JSON.stringify(planoJson.valor?.fases[0]))
  ok('PLAN.md: a linha "padrões:" por fase', (L.arquivo('PLAN.md') ?? '').split(`- padrões: ${PADRAO_DO_LAB}`).length - 1 === 3, (L.arquivo('PLAN.md') ?? '').slice(-900))
  ok('plano.json de antes dos padroes continua válido (campo opcional)', estado.validarPlano({ fases: [{ numero: 1, nome: 'x', atende: [], depende: [], teste: 't', origem: 'plano' }], escopoDeTeste: '', qa: { exigida: true } }).ok === true && estado.validarPlano({ fases: [{ numero: 1, nome: 'x', atende: [], depende: [], teste: 't', origem: 'plano', padroes: 'não é lista' }], escopoDeTeste: '', qa: { exigida: true } }).ok === false)
  ok('o atividade.json guarda a decisão da QA', L.ativ().qa?.exigida === true && L.ativ().qa.rodada === 0)
  // 15/11 (foco 1.1): o aprovar_plano confere o "ensaio:" do critério de API contra as chamadas da atividade. Sem a chamada, recusa (e nada vai ao Jean);
  // com a chamada gravada como o chamar_api grava (provas/qa/<n>/requisicao.json + resposta.json), aprova. A pasta tem nome próprio para não mexer na numeração das provas.
  L.ensaioAutomatico(false)
  const semEnsaioFeito = await L.chamarCompleto('aprovar_plano', { resumo: 'Três fases: a rota de versão, a tela e o teste. Cada uma entrega um arquivo, com o teste da fase.', decisoes: 'nada' })
  ok('(F3) aprovar_plano recusa o ensaio "GET /versao → 200" que nenhuma chamada desta atividade fez, e NADA vai ao Jean', semEnsaioFeito.erro && semEnsaioFeito.texto.includes('C2 (api), fase 1') && semEnsaioFeito.texto.includes('chame-a agora') && semEnsaioFeito.texto.includes('NADA foi enviado ao Jean') && L.ativ().estado === 'aguardando-ok', semEnsaioFeito.texto)
  mkdirSync(join(L.pastaAtiva(), 'provas', 'qa', 'ensaio'), { recursive: true })
  writeFileSync(join(L.pastaAtiva(), 'provas', 'qa', 'ensaio', 'requisicao.json'), JSON.stringify({ metodo: 'GET', url: `http://127.0.0.1:${L.api.porta}/versao` }))
  writeFileSync(join(L.pastaAtiva(), 'provas', 'qa', 'ensaio', 'resposta.json'), JSON.stringify({ status: 200 }))
  L.ensaioAutomatico(true)
  const aprovadoPlano = await L.chamar('aprovar_plano', { resumo: 'Três fases: a rota de versão, a tela e o teste. Cada uma entrega um arquivo, com o teste da fase.', decisoes: 'nada' })
  ok('aprovar_plano aprovado: a atividade vai a "executando"', aprovadoPlano.includes('O Jean aprovou') && L.ativ().estado === 'executando', aprovadoPlano)
  ok('plano.json ganha o aprovadoEm', !!L.json('plano.json').aprovadoEm)
  const cartaoDoPlano = L.perguntas.filter((p) => p.tipo === 'gate-plano').at(-1)?.texto ?? ''
  ok('(A1) o cartão do plano (aprovar_plano) mostra "Critérios sem prova executada" com o C3, o porquê e as saídas; a lista fica na atividade', cartaoDoPlano.includes('**Critérios sem prova executada:**') && cartaoDoPlano.includes('- C3 — a fase 3 só confere o texto') && cartaoDoPlano.includes('aceitar por leitura') && L.ativ().semProvaExecutada?.[0]?.criterio === 'C3', cartaoDoPlano.slice(-900))
  ok('(D1) o cartão do plano sem fase que atravessa não ganha a linha de testes antigos', !cartaoDoPlano.includes('Testes antigos afetados'))

  // =================================================================================================================
  console.log('\n(3) Techlead: o pacote da fase, julgar_fase, achados e a terceira falha')
  // =================================================================================================================
  L.papel({ papel: 'techlead' })
  const f1 = await L.chamar('executar_fase', { numero: 1 })
  ok('executar_fase (techlead) devolve o pacote: arquivos tocados e git diff --stat', f1.includes('Pacote da fase 1') && f1.includes('feature1.txt') && f1.includes('git diff --stat') && f1.includes('1 arquivo(s) alterado(s), +1 -0'), f1)
  ok('grava fases/fase-1.diff (o diff acumulado, arquivo novo incluído)', (L.arquivo('fases/fase-1.diff') ?? '').includes('feature1.txt'))
  ok('grava fases/fase-1.resumo.md com o resumo do dev', (L.arquivo('fases/fase-1.resumo.md') ?? '').includes('Fiz a fase 1'))
  const pedido1 = L.execucoes().at(-1).pedido
  const status = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(pedido1)?.[1] ?? '{}')
  ok('o pedido do dev leva o status em JSON: esta fase atende C2, e as outras pendentes são "não tocar"', status.fase?.atende?.[0]?.id === 'C2' && status.naoTocar?.some((x) => x.fase === 2 && x.arquivos.includes('feature2.txt')) && status.naoTocar?.some((x) => x.fase === 3 && x.arquivos.includes('feature3.txt')), JSON.stringify(status).slice(0, 500))
  ok('o dev recebe o resultado do smoke (comandoDeFumaca do ambientes.json) que o harness rodou antes, e o evento smoke-da-fase sai', pedido1.includes('Smoke que o harness rodou ANTES de você começar') && pedido1.includes('node testar.mjs') && L.eventos.some((e) => e.event === 'smoke-da-fase' && e.numero === 1), pedido1.slice(-600))
  ok('o status não manda tocar nos arquivos da própria fase', !status.naoTocar?.some((x) => x.arquivos.includes('feature1.txt')))
  // G.29 melhorias por agente, bloco 1: o pedido do dev leva os padrões da fase; sem comandosDeVerificacao, nada roda e nada aparece.
  ok('o pedido do dev leva o bloco "Padrões do projeto que esta fase segue (confira antes de dizer pronto)" com o padrão da fase', pedido1.includes('Padrões do projeto que esta fase segue (confira antes de dizer pronto):') && pedido1.includes(`- ${PADRAO_DO_LAB}`), pedido1.slice(0, 700))
  ok('...e o padrão vem DEPOIS da instrução e ANTES do status do harness', pedido1.indexOf('Criar o arquivo `feature1.txt`') < pedido1.indexOf('Padrões do projeto que esta fase segue') && pedido1.indexOf('Padrões do projeto que esta fase segue') < pedido1.indexOf('Status da atividade'))
  ok('sem comandosDeVerificacao no ambientes.json: nenhuma linha de verificação no pedido, nenhum bloco no pacote, nenhum evento, nenhum arquivo', !pedido1.includes('Verificação do projeto') && !f1.includes('Verificação do projeto') && !L.eventos.some((e) => e.event === 'verificacao-da-fase') && !existsSync(join(L.pastaAtiva(), 'fases', 'verificacao-fase-1.antes.json') ) && L.ativ().fases[0].verificacao === undefined)
  ok('o pacote do TECHLEAD lista os padrões a conferir e manda declarar padroes_conferidos', f1.includes('Padrões desta fase') && f1.includes('padroes_conferidos') && f1.includes(`- ${PADRAO_DO_LAB}`), f1.slice(-900))
  ok('a fase 1 conta o pacote como a observação da tentativa', L.ativ().fases.find((f) => f.numero === 1).observacoesNaTentativa >= 1)
  // Item 12 do PENDENCIAS-V2 (REIN 27/10: os dois `corrige` do 1º review estavam no diff que o techlead só via em --stat): o pacote traz o
  // diff INTEIRO da fase, e julgar_fase passou:true sem `diff_lido` é recusado.
  ok('(12) executar_fase devolve o DIFF INTEIRO desta fase no pacote ("Diff desta fase", bloco ```diff com a linha nova de feature1.txt) e manda declarar diff_lido', f1.includes('**Diff desta fase**') && /```diff\n[\s\S]*\+feature 1[\s\S]*```/.test(f1) && f1.includes('diff_lido: true'), f1.slice(-1200))
  const semDiffLido = await L.chamarCompleto('julgar_fase', { numero: 1, passou: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; diff --stat bate: só feature1.txt' })
  ok('(12) julgar_fase passou:true SEM diff_lido: recusa mandando ler o diff devolvido por executar_fase e dizer no veredito o que conferiu', semDiffLido.erro && semDiffLido.texto.includes('leia o diff devolvido por executar_fase') && semDiffLido.texto.includes('o que conferiu contra os padrões') && semDiffLido.texto.includes('"diff_lido": true') && L.ativ().fases.find((f) => f.numero === 1).estado === 'em-curso', semDiffLido.texto)
  const diffLidoFalso = await L.chamarCompleto('julgar_fase', { numero: 1, passou: true, diff_lido: false, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0' })
  ok('(12) ...diff_lido: false também recusa; a descrição de julgar_fase explica o campo', diffLidoFalso.erro && diffLidoFalso.texto.includes('diff_lido') && L.servidor.instance._registeredTools.julgar_fase.description.includes('`diff_lido: true` é OBRIGATÓRIO'), diffLidoFalso.texto)
  // Item 19 (a parte do dev) e item 10: o pacote inteiro do dev gravado em prompts/, e o CLAUDE.md mais o mapa da .IA no system prompt.
  const promptDev1 = L.arquivo('prompts/dev-fase-1-t1.md') ?? ''
  const sistema1 = L.execucoes().find((e) => e.n === '1')?.sistema ?? ''
  ok('(19) o pacote do dev fica gravado em prompts/dev-fase-1-t1.md: system prompt e pedido inteiros, modelo e pasta', promptDev1.startsWith('# Dev — fase 1, tentativa 1') && promptDev1.includes('## System prompt') && promptDev1.includes('## Pedido') && promptDev1.includes('Criar o arquivo `feature1.txt`') && promptDev1.includes('Status da atividade') && promptDev1.includes('- modelo: claude-') && promptDev1.includes(`- pasta: ${L.proj}`), promptDev1.slice(0, 600))
  ok('(10) o system prompt do dev leva, depois do contrato e antes do bloco da fase, "## Padrões deste repositório (CLAUDE.md)" com o CLAUDE.md inteiro e "## Mapa da .IA" com o README da .IA', sistema1.indexOf('contrato falso do executor') < sistema1.indexOf('## Padrões deste repositório (CLAUDE.md)') && sistema1.includes('Um arquivo por fase, com o texto da fase.') && sistema1.includes('## Mapa da .IA') && sistema1.includes('REGRAS-NEGOCIO.md: as regras do lab') && sistema1.indexOf('## Mapa da .IA') < sistema1.indexOf('Este pedido é a **fase 1**'), sistema1.slice(0, 700))
  ok('(10) ...e o prompts/dev-fase-1-t1.md guarda o mesmo system prompt', promptDev1.includes('## Padrões deste repositório (CLAUDE.md)') && promptDev1.includes('## Mapa da .IA'))
  const j1cedo = await L.chamarCompleto('julgar_fase', { numero: 1, passou: true, diff_lido: true, veredito: 'node testar.mjs saiu 0; diff --stat bate: só feature1.txt' })
  ok('julgar_fase passou:true SEM padroes_conferidos, numa fase que tem padroes: recusa, manda conferir o diff contra cada um e lista os padrões', j1cedo.erro && j1cedo.texto.includes('padroes_conferidos') && j1cedo.texto.includes(PADRAO_DO_LAB) && L.ativ().fases.find((f) => f.numero === 1).estado === 'em-curso', j1cedo.texto)
  const j1falso = await L.chamarCompleto('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: false, veredito: 'node testar.mjs saiu 0; diff --stat bate: só feature1.txt' })
  ok('...padroes_conferidos: false com passou:true também recusa', j1falso.erro && j1falso.texto.includes('padroes_conferidos'), j1falso.texto)
  const j1 = await L.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; diff --stat bate: só feature1.txt', achados: [{ nivel: 'corrige', oQue: 'o README.md não cita a feature nova', onde: 'README.md:1' }] })
  ok('julgar_fase fecha a fase SEM observar_projeto (o pacote bastou)', j1.includes('fase concluída') && L.ativ().fases.find((f) => f.numero === 1).estado === 'ok', j1)
  ok('o achado entra em fases/achados.jsonl com origem techlead e fase 1', estado.listarAchados(L.pastaAtiva()).some((a) => a.id === 'a-1' && a.origem === 'techlead' && a.fase === 1 && a.nivel === 'corrige'))
  ok('a resposta lista o achado e diz qual é a próxima fase', j1.includes('a-1') && j1.includes('Podem rodar ao mesmo tempo agora: 2, 3'), j1)

  // O modo antigo (a fase 3 depende da 1, que agora passou): a Arquiteta que conduz tudo NÃO ganha pacote nem observação —
  // a trava "não aprova sem ter olhado" continua exigindo observar_projeto lá.
  L.papel({ papel: 'arquiteta' })
  const antigo = await L.chamar('executar_fase', { numero: 3 })
  ok('modo antigo: executar_fase não grava snapshot nem anexa o pacote', !existsSync(join(L.pastaAtiva(), 'fases', 'fase-3.diff')) && !antigo.includes('Pacote da fase') && antigo.includes('marcar_fase'), antigo)
  const pedidoAntigo = L.execucoes().at(-1)?.pedido ?? ''
  ok('modo antigo: o pedido do dev é o de sempre (sem status em JSON)', !pedidoAntigo.includes('Status da atividade'), pedidoAntigo)
  // Item 10: o prefixo do repositório é o MESMO em toda fase do mesmo repositório (é o que deixa o cache do prefixo valer), nos dois modos.
  const prefixoDe = (s) => s.slice(0, s.indexOf('Este pedido é a **fase'))
  const sistema3 = L.execucoes().at(-1)?.sistema ?? ''
  ok('(10) o prefixo do system prompt (contrato + CLAUDE.md + mapa da .IA) é idêntico entre a fase 1 (techlead) e a fase 3 (modo antigo) do mesmo repositório', prefixoDe(sistema1).length > 100 && prefixoDe(sistema1) === prefixoDe(sistema3), `${prefixoDe(sistema1).slice(-200)}\n----\n${prefixoDe(sistema3).slice(-200)}`)
  ok('(19) o pacote do dev da fase 3 (modo antigo) também fica gravado (prompts/dev-fase-3-t1.md)', (L.arquivo('prompts/dev-fase-3-t1.md') ?? '').includes('## Pedido'))
  L.papel({ papel: 'techlead' })
  const semObservar = await L.chamarCompleto('julgar_fase', { numero: 3, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0' })
  ok('julgar_fase recusa aprovar sem evidência nesta tentativa (o modo antigo não deixou pacote)', semObservar.erro && semObservar.texto.includes('sem evidência nesta tentativa'), semObservar.texto)
  const reprova3 = await L.chamar('julgar_fase', { numero: 3, passou: false, veredito: 'reexecutar como techlead, para ter o pacote' })
  ok('julgar_fase "passou: false" abre a tentativa 2 e diz para rodar executar_fase', reprova3.includes('tentativa 2') && L.ativ().fases.find((f) => f.numero === 3).tentativa === 2, reprova3)

  const nit = await L.chamar('registrar_achado', { nivel: 'nit', oQue: 'nome de variável poderia ser melhor', onde: 'testar.mjs:1', fase: 1 })
  ok('registrar_achado nit: vai para a fila (a-2) e espera o fechamento', nit.includes('a-2') && nit.includes('fila'), nit)
  const bloqueiaSolto = await L.chamarCompleto('registrar_achado', { nivel: 'bloqueia', oQue: 'a rota de versão não existe', onde: 'api.js:1' })
  ok('registrar_achado bloqueia: recusa e manda pedir_triagem', bloqueiaSolto.erro && bloqueiaSolto.texto.includes('pedir_triagem') && estado.listarAchados(L.pastaAtiva()).length === 2, bloqueiaSolto.texto)
  const semFase = await L.chamarCompleto('registrar_achado', { nivel: 'nit', oQue: 'um achado de uma fase que não existe', fase: 99 })
  ok('registrar_achado com fase inexistente recusa', semFase.erro && semFase.texto.includes('99'), semFase.texto)

  // A fase 3 (tentativa 2): fecha agora, com o pacote.
  await L.chamar('executar_fase', { numero: 3 })
  const j3 = await L.chamar('julgar_fase', { numero: 3, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature3.txt criado' })
  ok('fase 3 (tentativa 2) fecha com o pacote', j3.includes('fase concluída') && L.ativ().fases.find((f) => f.numero === 3).estado === 'ok', j3)
  ok('o snapshot da fase 3 conta o que ela tocou desde o marco anterior', (L.arquivo('fases/fase-3.diff') ?? '').includes('feature3.txt'))

  // A fase 2 falha três vezes.
  await L.chamar('executar_fase', { numero: 2 })
  const falha1 = await L.chamar('julgar_fase', { numero: 2, passou: false, veredito: 'a tela não mostra a versão da api' })
  ok('1ª falha da fase 2: tentativa 2 aberta', falha1.includes('tentativa 2') && L.ativ().fases.find((f) => f.numero === 2).tentativa === 2, falha1)
  await L.chamar('executar_fase', { numero: 2 })
  const falha2 = await L.chamar('julgar_fase', {
    numero: 2,
    passou: false,
    veredito: 'a tela segue sem a versão da api',
    achados: [{ nivel: 'bloqueia', oQue: 'a rota de versão da api não existe, a tela não tem de onde ler', onde: 'api.js:1' }]
  })
  ok('2ª falha da fase 2: tentativa 3 aberta, avisando que é a última por conta própria', falha2.includes('tentativa 3') && falha2.includes('ÚLTIMA'), falha2)
  const idBloqueia = estado.listarAchados(L.pastaAtiva()).find((a) => a.nivel === 'bloqueia')?.id
  ok('o achado "bloqueia" é ACEITO por julgar_fase (id na fila) e a resposta manda pedir_triagem agora', !!idBloqueia && falha2.includes(idBloqueia) && falha2.includes('pedir_triagem'), falha2)
  await L.chamar('executar_fase', { numero: 2 })
  const f2 = () => L.ativ().fases.find((f) => f.numero === 2)
  const terceira = await L.chamarCompleto('julgar_fase', { numero: 2, passou: false, veredito: 'continua sem a versão da api' })
  ok('3ª falha da fase 2: a falha é aceita e a resposta manda pedir_triagem', !terceira.erro && terceira.texto.includes('pedir_triagem') && terceira.texto.includes('TERCEIRA'), terceira.texto)
  ok('a falha é GRAVADA: a fase volta a pendente, tentativa 4, marcada aguardaTriagem (com a hora da marca)', f2().estado === 'pendente' && f2().tentativa === 4 && f2().aguardaTriagem === true && !!f2().aguardaTriagemDesde, JSON.stringify(f2()))
  const execsAntes = L.execucoes().length
  const presa = await L.chamarCompleto('executar_fase', { numero: 2 })
  ok('executar_fase recusa a fase que aguarda triagem e manda pedir_triagem (nenhum dev é aberto)', presa.erro && presa.texto.includes('aguarda triagem') && presa.texto.includes('pedir_triagem') && L.execucoes().length === execsAntes, presa.texto)
  const julgarPresa = await L.chamarCompleto('julgar_fase', { numero: 2, passou: true, diff_lido: true, veredito: 'tentando fechar sem a triagem' })
  ok('julgar_fase na fase que aguarda triagem recusa (não há o que julgar até a resposta)', julgarPresa.erro && julgarPresa.texto.includes('aguarda triagem') && f2().estado === 'pendente', julgarPresa.texto)
  const estadoPresa = await L.chamar('estado_da_atividade')
  ok('estado_da_atividade mostra "Fase 2 aguarda triagem" e a marca no checklist, sem oferecer a fase como PRONTA', estadoPresa.includes('Fase 2 aguarda triagem') && estadoPresa.includes('AGUARDA TRIAGEM') && !/2\. \[ \] .*PRONTA/.test(estadoPresa), estadoPresa)
  const longo = await L.chamarCompleto('julgar_fase', { numero: 2, passou: true, diff_lido: true, veredito: 'x'.repeat(500) })
  // Item E da rodada 0 (28/10): o teto subiu de 200 para 300; à noite, para 400 (PENDENCIAS-V3 2.2).
  ok('veredito de 500 caracteres: recusa dizendo o campo e o teto 400', longo.erro && longo.texto.includes('veredito') && longo.texto.includes('400'), longo.texto)

  // =================================================================================================================
  console.log('\n(4) Triagem: pedir, responder (fase e jean)')
  // =================================================================================================================
  const entregaCedo = await L.chamarCompleto('entregar_para_qa')
  ok('entregar_para_qa com a fase 2 pendente (aguardando triagem) recusa', entregaCedo.erro && entregaCedo.texto.includes('ainda não passou'), entregaCedo.texto)
  const pedida = await L.chamar('pedir_triagem', { motivo: 'a rota de versão da api não existe e a tela depende dela (C1)', fase: 2, bloqueia: true, achados: [idBloqueia] })
  ok('pedir_triagem: "aguarde a decisão da arquiteta"', pedida.includes('aguarde a decisão da arquiteta'), pedida)
  const t1 = estado.lerTriagem(L.pastaAtiva())
  ok('triagem.json aberta (t-1), com o achado e a fase', t1.ok && t1.valor.id === 't-1' && !t1.valor.resposta && t1.valor.fase === 2 && t1.valor.achados.join() === idBloqueia && t1.valor.bloqueia === true)
  ok('a bola está com a arquiteta e a triagem foi contada', L.ativ().agente === 'arquiteta' && L.ativ().triagens === 1)
  const ev = L.eventos.find((e) => e.event === 'triagem-pedida')
  ok('evento triagem-pedida { id, fase, bloqueia, motivo }', ev?.id === 't-1' && ev.fase === 2 && ev.bloqueia === true && ev.motivo.includes('rota de versão'), JSON.stringify(ev))
  const segunda = await L.chamarCompleto('pedir_triagem', { motivo: 'outra dúvida qualquer do techlead', bloqueia: false })
  ok('pedir_triagem com uma aberta: recusa (uma por vez)', segunda.erro && segunda.texto.includes('já há uma triagem aberta'), segunda.texto)
  const entregaComTriagem = await L.chamarCompleto('entregar_para_qa')
  ok('entregar_para_qa com triagem aberta recusa', entregaComTriagem.erro && entregaComTriagem.texto.includes('triagem aberta'), entregaComTriagem.texto)

  L.papel({ papel: 'arquiteta', momento: 'triagem' })
  const semPerguntar = await L.chamarCompleto('responder_triagem', { decisao: 'jean', texto: 'o Jean disse para seguir' })
  ok('responder_triagem "jean" SEM perguntar_ao_jean nesta perna: recusa', semPerguntar.erro && semPerguntar.texto.includes('perguntar_ao_jean') && estado.lerTriagem(L.pastaAtiva()).valor.resposta === undefined, semPerguntar.texto)
  const longaDemais = await L.chamarCompleto('responder_triagem', {
    decisao: 'fase',
    fases: [{ nome: 'Rota de versão', instrucao: 'x'.repeat(1000), teste: 'rodar `node testar.mjs`: sai 0' }],
    texto: 'criar a rota de versão antes da tela'
  })
  ok('responder_triagem: instrução acima do teto de 800 recusa, dizendo o campo (a triagem segue aberta)', longaDemais.erro && longaDemais.texto.includes('instrucao') && longaDemais.texto.includes('800') && L.ativ().fases.length === 3, longaDemais.texto)
  const triagemSemPadroes = await L.chamarCompleto('responder_triagem', {
    decisao: 'fase',
    fases: [{ nome: 'Rota de versão da api', instrucao: 'Criar o arquivo `feature4.txt` com a rota de versão; só ele.', teste: 'rodar `node testar.mjs`: sai 0', atende: ['C1'], depende: [1] }],
    texto: 'criar a rota de versão antes da tela'
  })
  ok('responder_triagem "fase" SEM padroes num repositório com CLAUDE.md: recusa ("fase 4 sem padroes"), nada acrescentado, a triagem segue aberta', triagemSemPadroes.erro && triagemSemPadroes.texto.includes('fase 4 sem padroes') && L.ativ().fases.length === 3 && !!estado.triagemAberta(L.pastaAtiva()), triagemSemPadroes.texto)
  // PENDENCIAS-V3 1.20 (AU, P2b da REIN): fase que manda publicar no servidor sem tipo ambiente iria ao dev, que não tem ferramenta de ambiente.
  const publicaSemTipo = await L.chamarCompleto('responder_triagem', {
    decisao: 'fase',
    fases: [{ nome: 'Republicar app/ em homologação', instrucao: 'Publique o app/ da branch desta atividade em homologação, trocando no ar num passo.', teste: 'GET /versao devolve 200', atende: [], depende: [1], padroes: ['nenhum: publicação, sem código'] }],
    texto: 'republicar antes da QA'
  })
  ok('(AU) responder_triagem "fase" que manda publicar no servidor SEM tipo ambiente: recusa pedindo tipo: \'ambiente\', nada acrescentado, a triagem segue aberta', publicaSemTipo.erro && publicaSemTipo.texto.includes("tipo: 'ambiente'") && L.ativ().fases.length === 3 && !!estado.triagemAberta(L.pastaAtiva()), publicaSemTipo.texto)
  ok('(AU) o esquema de responder_triagem aceita tipo "ambiente"; MANDA_PUBLICAR_NO_SERVIDOR casa a fase 20 da P2b e não casa a correção de código que só cita homologação',
    triagemMod.ESQUEMA_RESPONDER_TRIAGEM.fases.safeParse([{ nome: 'Republicar', instrucao: 'x', teste: 'y', tipo: 'ambiente' }]).success &&
      atividadesMod.MANDA_PUBLICAR_NO_SERVIDOR.test('Publique o app/ (Ctrle7Api/app/) da branch desta atividade em homologação para que o código corrigido de AppServiceProvider.php esteja disponível') &&
      atividadesMod.MANDA_PUBLICAR_NO_SERVIDOR.test('Envie dist/ do Ctrle7Web para o servidor e troque no ar') &&
      !atividadesMod.MANDA_PUBLICAR_NO_SERVIDOR.test('Bug: GerarPendenciaDaOs chama o Ctrl-e sem o X-Sessao. A QA viu em homologação. Corrija e envie o cabeçalho da sessão no gateway.'))
  // PENDENCIAS-V3 1.17 (AR, P2b da REIN): a Arquiteta chamava acrescentar_fase e depois responder_triagem com a mesma fase — duas gravações.
  // A perna de triagem não oferece mais acrescentar_fase; e se a fase já foi gravada depois de a triagem abrir, responder_triagem a reaproveita.
  const pelaOutraPorta = await L.chamar('acrescentar_fase', {
    fases: [{ nome: 'Rota de versão da api', instrucao: 'Criar o arquivo `feature4.txt` com a rota de versão; só ele.', teste: 'rodar `node testar.mjs`: sai 0', atende: ['C1'], depende: [1], comoProvar: 'abrir /versao: a tela mostra a rota de versão com a versão do web e da api', padroes: [PADRAO_DO_LAB] }],
    motivo: 'a mesma fase pela porta que a Arquiteta usava antes do AR'
  })
  ok('(AR) acrescentar_fase na triagem grava a fase 4 com origem triagem (a lista da perna é que deixou de oferecê-la)', pelaOutraPorta.includes('acrescentada') && L.ativ().fases.length === 4 && L.ativ().fases[3].origem === 'triagem', pelaOutraPorta)
  ok('(AR) papeis: a perna de triagem não tem acrescentar_fase; o techlead e o fechamento continuam com ela', !papeis.FERRAMENTAS_POR_PAPEL['arquiteta-triagem'].includes('acrescentar_fase') && papeis.FERRAMENTAS_POR_PAPEL.techlead.includes('acrescentar_fase') && papeis.FERRAMENTAS_POR_PAPEL['arquiteta-fechamento'].includes('acrescentar_fase'))
  const respFase = await L.chamar('responder_triagem', {
    decisao: 'fase',
    fases: [{ nome: 'Rota de versão da api', instrucao: 'Criar o arquivo `feature4.txt` com a rota de versão; só ele.', teste: 'rodar `node testar.mjs`: sai 0', atende: ['C1'], depende: [1], comoProvar: 'GET na rota de versão devolve 200', padroes: [PADRAO_DO_LAB] }],
    texto: 'A rota estava no escopo de C1: crie-a agora (fase 4) e volte à fase 2 depois.'
  })
  ok('(AR) responder_triagem "fase" com a MESMA fase: reaproveita a 4, nada em dobro (a atividade segue com 4 fases)', respFase.includes('reaproveitada') && respFase.includes('fase(s) 4 ') && !respFase.includes('fase(s) 5') && L.ativ().fases.length === 4, respFase)
  const f4 = L.ativ().fases.find((f) => f.numero === 4)
  ok('a fase 4 tem origem triagem, atende C1 e comoProvar no atividade.json', f4?.origem === 'triagem' && f4.atende.join() === 'C1' && f4.comoProvar.includes('rota de versão') && !!f4.acrescentadaEm, JSON.stringify(f4))
  const planoDepois = estado.validarPlano(L.json('plano.json'))
  ok('a fase 4 também está no plano.json, origem triagem', planoDepois.ok && planoDepois.valor.fases.find((f) => f.numero === 4)?.origem === 'triagem', JSON.stringify(planoDepois))
  ok('...com os padroes (plano.json e atividade.json)', planoDepois.valor.fases.find((f) => f.numero === 4)?.padroes?.join() === PADRAO_DO_LAB && f4.padroes?.join() === PADRAO_DO_LAB, JSON.stringify(f4))
  const t1b = estado.lerTriagem(L.pastaAtiva())
  ok('triagem.json ganhou a resposta (decisao fase, fases [4]) e o texto', t1b.ok && t1b.valor.resposta?.decisao === 'fase' && t1b.valor.resposta.fases.join() === '4' && t1b.valor.resposta.texto.includes('rota estava no escopo'), JSON.stringify(t1b.valor?.resposta))
  ok('a bola voltou ao techlead', L.ativ().agente === 'techlead')
  ok('o achado que a triagem citou ganhou destino fase:4', estado.listarAchados(L.pastaAtiva()).find((a) => a.id === idBloqueia)?.destino === 'fase:4')
  const evr = L.eventos.find((e) => e.event === 'triagem-respondida')
  ok('evento triagem-respondida { id, decisao, fases }', evr?.id === 't-1' && evr.decisao === 'fase' && evr.fases?.join() === '4', JSON.stringify(evr))
  const outraVez = await L.chamarCompleto('responder_triagem', { decisao: 'pendencia', pendencias: [{ titulo: 'x', motivo: 'y y y', nivel: 'nit' }], texto: 'de novo' })
  ok('responder de novo uma triagem já respondida: recusa', outraVez.erro && outraVez.texto.includes('não há triagem aberta'), outraVez.texto)

  // A fase 2, que esperava a triagem, volta a rodar: responder_triagem limpou a marca e o techlead roda a ORIGINAL (4ª tentativa).
  ok('responder_triagem limpa aguardaTriagem da fase 2 (a âncora aguardaTriagemDesde fica)', f2().aguardaTriagem === false && !!f2().aguardaTriagemDesde, JSON.stringify(f2()))
  L.papel({ papel: 'techlead' })
  const quarta = await L.chamar('executar_fase', { numero: 2 })
  ok('executar_fase da fase 2 ORIGINAL aceita depois de responder_triagem "fase": 4ª tentativa em curso, com pacote', quarta.includes('Pacote da fase 2') && f2().estado === 'em-curso' && f2().tentativa === 4 && f2().aguardaTriagem === undefined && f2().aguardaTriagemDesde === undefined, quarta)
  ok('o status que o dev recebe diz tentativa 4', L.execucoes().at(-1).pedido.includes('"tentativa": 4'), L.execucoes().at(-1).pedido.slice(-400))

  // A segunda triagem, agora pelo caminho "jean": só vale depois de uma pergunta respondida DEPOIS dela.
  L.papel({ papel: 'techlead' })
  await L.chamar('pedir_triagem', { motivo: 'a fase 2 pode esperar a rota? a decisão muda o escopo da C1', fase: 2, bloqueia: false })
  L.papel({ papel: 'arquiteta', momento: 'triagem' })
  L.fila.push({ texto: 'Manter a C1 como está; a tela mostra só a versão do web por enquanto.' })
  await L.chamar('perguntar_ao_jean', { pergunta: 'A C1 pode mostrar só a versão do web nesta atividade?' })
  const respJean = await L.chamar('responder_triagem', { decisao: 'jean', texto: 'O Jean decidiu: a C1 mostra só a versão do web por enquanto.' })
  ok('responder_triagem "jean" depois de perguntar_ao_jean: aceita', respJean.includes('respondida (jean)') && estado.lerTriagem(L.pastaAtiva()).valor.resposta?.decisao === 'jean', respJean)

  // PENDENCIAS-V3 1.28 (BC, prova da P2b): ação do Jean no servidor nunca é botão no imperativo — e o techlead tem o cartão "faça você".
  const imperativa = await L.chamarCompleto('perguntar_ao_jean', { pergunta: 'A Api está publicada; falta só o reload do php8.5-fpm (sudo). Você faz agora?', opcoes: [{ rotulo: 'Faça o reload', porque: 'Deixe C1 completo e eu sigo com a prova.' }, { rotulo: 'Depois', porque: 'A atividade fica parada aqui.' }] })
  ok('(BC) perguntar_ao_jean com ação no servidor e opção no imperativo ("Faça o reload") recusa, pedindo "Rodei"/"Ainda não" ou o executar_no_ambiente', imperativa.erro && imperativa.texto.includes('imperativo') && imperativa.texto.includes('"Rodei"') && imperativa.texto.includes('executar_no_ambiente') && L.perguntas.every((p) => !/Faça o reload/.test(p.texto ?? '')), imperativa.texto)
  const perguntasAntesDoJean = L.perguntas.length
  L.fila.push({ texto: 'Rodei — pronto, recarreguei agora.' })
  const noPassado = await L.chamarCompleto('perguntar_ao_jean', { pergunta: 'Falta só o reload do php8.5-fpm (sudo), que é seu. Já rodou?', opcoes: [{ rotulo: 'Rodei', porque: 'A atividade segue e confere.' }, { rotulo: 'Ainda não', porque: 'A atividade espera.' }] })
  ok('(BC) a mesma pergunta com opções no passado vai ao Jean', !noPassado.erro && L.perguntas.length === perguntasAntesDoJean + 1, noPassado.texto)
  ok('(6.3) a recusa do imperativo diz que é de forma e não autoriza decidir o contrário', imperativa.texto.includes('decisão do plano') && imperativa.texto.includes('não autoriza decidir sozinha'), imperativa.texto)
  // 6.3 (07/11): decisão de plano em que quem publica é a atividade — "Publicar a branch" não é ação do Jean.
  const perguntasAntesDaDecisao = L.perguntas.length
  L.fila.push({ texto: 'Publicar a branch; QA antes do merge' })
  const decisaoDoPlano = await L.chamarCompleto('perguntar_ao_jean', { pergunta: 'Onde a QA prova a tela? A homologação serve o site publicado a partir da homolog; publicar no servidor da Rein é decisão sua.', opcoes: [{ rotulo: 'Publicar a branch; QA antes do merge', porque: 'Entra uma fase de ambiente e a QA prova antes do merge.' }, { rotulo: 'Código agora; aceite depois', porque: 'Plano de 2 fases, sem QA.' }], recomendacao: 'Publicar a branch; QA antes do merge' })
  ok('(6.3) decisão de plano com "Publicar a branch" e "no servidor" vai ao Jean: publicar é da atividade', !decisaoDoPlano.erro && L.perguntas.length === perguntasAntesDaDecisao + 1, decisaoDoPlano.texto)
  L.papel({ papel: 'techlead' })
  L.fila.push({ texto: 'Rodei — feito às 16:20.' })
  const facaVoce = await L.chamarCompleto('executar_no_ambiente', { ambiente: 'homologacao', comando: 'sudo systemctl reload php8.5-fpm', porque: 'opcache.validate_timestamps=0: o código novo só vale depois do reload, que exige sudo.' })
  const cartaoFacaVoce = L.perguntas.at(-1)
  ok('(BC) executar_no_ambiente com sudo vira o cartão "faça você": comando exato, botões Rodei / Ainda não, e nada roda', !facaVoce.erro && facaVoce.texto.includes('disse que RODOU') && facaVoce.texto.includes('não medição') && facaVoce.texto.includes('consultar_ambiente') && cartaoFacaVoce?.texto.includes('sudo systemctl reload php8.5-fpm') && cartaoFacaVoce?.texto.includes('é SEU') && JSON.stringify(cartaoFacaVoce?.opcoes.map((o) => o.rotulo)) === '["Rodei","Ainda não"]', `${facaVoce.texto}\n${JSON.stringify(cartaoFacaVoce)}`)
  ok('(BC) a resposta do Jean fica registrada em observacoes/consultas-ao-ambiente.md como "comando do Jean"', existsSync(join(L.pastaAtiva(), 'observacoes', 'consultas-ao-ambiente.md')) && /comando do Jean[\s\S]*sudo systemctl reload php8\.5-fpm[\s\S]*Rodei — feito às 16:20/.test(readFileSync(join(L.pastaAtiva(), 'observacoes', 'consultas-ao-ambiente.md'), 'utf8')))
  L.fila.push({ texto: 'Ainda não — só depois do almoço.' })
  const aindaNao = await L.chamarCompleto('executar_no_ambiente', { ambiente: 'homologacao', comando: 'sudo systemctl reload php8.5-fpm', porque: 'opcache.validate_timestamps=0: o código novo só vale depois do reload, que exige sudo.' })
  ok('(BC) "Ainda não" devolve sem dar o passo por feito', !aindaNao.erro && aindaNao.texto.includes('ainda NÃO rodou') && aindaNao.texto.includes('não dê o passo por feito'), aindaNao.texto)

  // (BI, 1.34) A Arquiteta pergunta ao Jean o estado do servidor ("o dist/ está atualizado?", opção "Conferir no servidor — você acessa") num projeto
  // com ambiente na ficha: recusa mandando medir com consultar_ambiente. Pergunta de decisão (contrato) segue passando.
  L.papel({ papel: 'arquiteta', momento: 'triagem' })
  const perguntasAntesDoServidor = L.perguntas.length
  const sobreOServidor = await L.chamarCompleto('perguntar_ao_jean', { pergunta: 'O dist/ em /srv/x/web existe e está atualizado para o commit e8fd8af? Ou preciso gerar um dist/ novo?', opcoes: [{ rotulo: 'dist/ está OK, use o que tem', porque: 'A publicação anterior já deixou o dist/ pronto' }, { rotulo: 'Gerar dist/ novo', porque: 'O código do Web mudou' }, { rotulo: 'Conferir no servidor', porque: 'Você acessa o servidor remoto; confira e me volta a resposta' }] })
  ok('(BI) perguntar_ao_jean sobre o estado do servidor recusa, cita consultar_ambiente e o ambiente, e o Jean não vê cartão', sobreOServidor.erro && sobreOServidor.texto.includes('consultar_ambiente') && sobreOServidor.texto.includes('"homologacao"') && L.perguntas.length === perguntasAntesDoServidor, sobreOServidor.texto)
  L.fila.push({ texto: 'Front envia itens carregados — o Web já acumula a lista.' })
  const contrato = await L.chamarCompleto('perguntar_ao_jean', { pergunta: 'Para o "Ver mais" sumir na última página, qual caminho você aprova?', opcoes: [{ rotulo: 'Campo novo na resposta', porque: 'GET /pecas devolve meta.itensNestaPagina' }, { rotulo: 'Front envia itens carregados', porque: 'Novo parâmetro no contrato' }] })
  ok('(BI) pergunta de decisão de contrato continua indo ao Jean', !contrato.erro && L.perguntas.length === perguntasAntesDoServidor + 1, contrato.texto)

  L.papel({ papel: 'arquiteta', momento: 'triagem' })
  ok('a bola voltou ao techlead (2ª triagem) e a conta é 2', L.ativ().agente === 'techlead' && L.ativ().triagens === 2)

  // 06/11: uma fase por vez na perna do techlead — a 2 (4ª tentativa, em curso) é julgada antes de a 4 rodar; antes, a 4 rodava
  // com a 2 sem julgamento, e na segunda atividade teste duas fases assim se misturaram na mesma pasta.
  L.papel({ papel: 'techlead' })
  const fecha2 = await L.chamar('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'aceita: a rota veio na fase 4 (triagem t-1), a tela fica com a versão do web (t-2)' })
  ok('a fase 2 (4ª tentativa, liberada pela triagem) fecha com o pacote da própria execução', fecha2.includes('fase concluída'), fecha2)
  // A terceira: pendência — de uma fase (a 4) que falhou três vezes. O techlead a FECHA com passou:true citando a triagem,
  // mesmo ela estando pendente (a falha já foi gravada); antes da resposta, nem executar nem julgar.
  L.papel({ papel: 'techlead' })
  for (const i of [1, 2, 3]) {
    await L.chamar('executar_fase', { numero: 4 })
    await L.chamar('julgar_fase', { numero: 4, passou: false, veredito: `a rota de versão ainda falha no teste (${i}ª)` })
  }
  const f4presa = L.ativ().fases.find((f) => f.numero === 4)
  ok('a fase 4 também falhou três vezes: pendente, tentativa 4, aguardaTriagem', f4presa.estado === 'pendente' && f4presa.tentativa === 4 && f4presa.aguardaTriagem === true, JSON.stringify(f4presa))
  await L.chamar('pedir_triagem', { motivo: 'a fase 4 falhou três vezes; o que falta é polimento que talvez valha pendência', bloqueia: false, achados: ['a-2'] })
  ok('pedir_triagem sem "fase" assume a ÚNICA fase que aguarda triagem (é o número que depois deixa fechá-la)', estado.lerTriagem(L.pastaAtiva()).valor.fase === 4, JSON.stringify(estado.lerTriagem(L.pastaAtiva()).valor))
  const fechaCedo = await L.chamarCompleto('julgar_fase', { numero: 4, passou: true, diff_lido: true, veredito: 'fechando antes da resposta da triagem' })
  ok('antes da resposta, julgar_fase passou:true na fase presa recusa', fechaCedo.erro && fechaCedo.texto.includes('aguarda triagem') && L.ativ().fases.find((f) => f.numero === 4).estado === 'pendente', fechaCedo.texto)
  L.papel({ papel: 'arquiteta', momento: 'triagem' })
  const respPend = await L.chamar('responder_triagem', { decisao: 'pendencia', pendencias: [{ titulo: 'Renomear variável do testar.mjs', motivo: 'polimento fora do escopo', achados: ['a-2'], nivel: 'nit' }], texto: 'Fica para o fechamento.' })
  ok('responder_triagem "pendencia" também limpa aguardaTriagem da fase 4', L.ativ().fases.find((f) => f.numero === 4).aguardaTriagem === false, JSON.stringify(L.ativ().fases.find((f) => f.numero === 4)))
  const pend1 = estado.lerPendencias(L.pastaAtiva())
  ok('responder_triagem "pendencia": grava p-1 em pendencias.json e espelha no atividade.json', respPend.includes('p-1') && pend1.ok && pend1.valor.length === 1 && pend1.valor[0].subAtividade === null && L.ativ().pendencias?.length === 1, respPend)
  ok('o achado a-2 ganhou destino pendencia:p-1', estado.listarAchados(L.pastaAtiva()).find((a) => a.id === 'a-2')?.destino === 'pendencia:p-1')

  // =================================================================================================================
  console.log('\n(5) Fases restantes, QA (chamar_api, veredito reprovado e aprovado)')
  // =================================================================================================================
  L.papel({ papel: 'techlead' })
  const fecha4 = await L.chamar('julgar_fase', { numero: 4, passou: true, diff_lido: true, veredito: 'aceita: o que faltou na rota é polimento e virou a pendência p-1 (triagem t-3)' })
  const f4fechada = L.ativ().fases.find((f) => f.numero === 4)
  ok('a fase 4 (pendente, depois da triagem "pendencia") fecha com julgar_fase passou:true citando a triagem — sem executar de novo', fecha4.includes('fase concluída') && f4fechada.estado === 'ok' && f4fechada.evidencia.startsWith('Fechada pela triagem t-3') && f4fechada.aguardaTriagemDesde === undefined, fecha4 + JSON.stringify(f4fechada))
  ok('o historico.md registra o fechamento pela triagem sob a própria fase', (L.arquivo('historico.md') ?? '').includes('### Fase 4 · fechada pela triagem t-3'))
  const jaFechada = await L.chamarCompleto('executar_fase', { numero: 4 })
  ok('a fase 4 fechada não roda de novo', jaFechada.erro && jaFechada.texto.includes('já está concluída'), jaFechada.texto)
  ok('fechada a 4, a última pendente, o julgamento manda entregar_para_qa', fecha4.includes('entregar_para_qa'), fecha4)
  // Julgada DEPOIS das tentativas da fase 4, a evidência da 2 tem de estar sob o cabeçalho da 2 (defeito do historico.md da simulação).
  const secoesDoHistorico = (L.arquivo('historico.md') ?? '').split(/^### /m)
  const secaoDa = (cab) => secoesDoHistorico.find((s) => s.startsWith(cab)) ?? ''
  ok('historico.md: a evidência da fase 2 (julgada antes da 4) está sob "Fase 2 · tentativa 4", e não sob a última tentativa da fase 4', secaoDa('Fase 2 · tentativa 4').includes('a tela fica com a versão do web (t-2)') && !secaoDa('Fase 4 · tentativa 4').includes('a tela fica com a versão do web') && !secaoDa('Fase 4 · tentativa 3').includes('a tela fica com a versão do web'), secoesDoHistorico.map((s) => s.slice(0, 40)).join(' | '))
  const entrega = await L.chamar('entregar_para_qa')
  ok('entregar_para_qa: todas ok e o plano exige QA → estado "qa", agente qa', entrega.includes('"qa"') && L.ativ().estado === 'qa' && L.ativ().agente === 'qa', entrega)
  const estadoDaQa = await L.chamar('estado_da_atividade')
  ok('estado_da_atividade mostra com quem está a bola, a QA e a fila de achados', estadoDaQa.includes('Com quem: qa') && estadoDaQa.includes('QA: exigida (rodada 0; 0 de 2 com defeito de código; teto total 6') && estadoDaQa.includes('Fila de achados sem destino:'), estadoDaQa)

  L.papel({ papel: 'qa' })
  // PENDENCIAS-V2 item 5: a QA lê no estado cada critério com o provaPor, o comoProvar da fase e a rota — para não procurar a tela.
  const estadoParaAQa = await L.chamar('estado_da_atividade')
  // B1 (avaliação de 30/10): o critério de código não é listado um a um — vira a linha-resumo "ficam com o review e a conferência da publicação".
  ok('(5) estado_da_atividade (QA) lista os critérios de tela/api com provaPor, o comoProvar da fase e a rota: "C1 (tela)… fase 2… rota: /inicio", "C2 (api)"; o de código (C3) vira a linha-resumo',
    estadoParaAQa.includes('Critérios a provar') && estadoParaAQa.includes('- C1 (tela):') && estadoParaAQa.includes('fase 2: "abrir /inicio') && estadoParaAQa.includes('rota: /inicio') && estadoParaAQa.includes('- C2 (api):') && !estadoParaAQa.includes('- C3 (') && estadoParaAQa.includes('Critérios de código (C3): ficam com o review e a conferência da publicação; não entram no seu veredito'), estadoParaAQa)
  const hostFora = await L.chamarCompleto('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${L.apiFora.porta}/versao` })
  ok('chamar_api: host fora da ficha é recusado ANTES de conectar', hostFora.erro && hostFora.texto.includes('não está entre os declarados') && L.apiFora.acessos.length === 0, hostFora.texto)
  const hostExterno = await L.chamarCompleto('chamar_api', { metodo: 'GET', url: 'https://example.org/versao' })
  ok('chamar_api: host externo recusado', hostExterno.erro && hostExterno.texto.includes('não está entre os declarados'), hostExterno.texto)
  const arquivoLocal = await L.chamarCompleto('chamar_api', { metodo: 'GET', url: 'file:///etc/passwd' })
  ok('chamar_api: só http e https', arquivoLocal.erro, arquivoLocal.texto)
  const r1 = await L.chamarCompleto('chamar_api', {
    metodo: 'POST',
    url: `http://127.0.0.1:${L.api.porta}/versao?token=ABCDEFGH&q=1`,
    cabecalhos: { Authorization: `Bearer ${TOKEN}`, 'X-Teste': 'sim' },
    corpo: { pergunta: 'versao', senha: 'minha-senha-123' },
    esperar: { status: 200, contem: '1.2.3' }
  })
  ok('chamar_api no host da ficha: status 200, conferência passou, corpo com as duas versões', !r1.erro && r1.texto.includes('200') && r1.texto.includes('Conferência passou') && r1.texto.includes('"web":"1.2.3"'), r1.texto)
  ok('chamar_api: o valor do segredos.env, o Bearer, o cookie e o campo "token" NÃO aparecem na resposta', !r1.texto.includes(SEGREDO) && !r1.texto.includes(TOKEN) && !r1.texto.includes('abc123def456') && !r1.texto.includes('valor-do-token') && r1.texto.includes('••••'), r1.texto)
  const reqJson = L.arquivo('provas/qa/1/requisicao.json') ?? ''
  const respJson = L.arquivo('provas/qa/1/resposta.json') ?? ''
  ok('provas/qa/1: requisicao.json e resposta.json gravados', reqJson.includes('"metodo": "POST"') && respJson.includes('"status": 200'))
  ok('...e mascarados (Authorization, senha do corpo, token na URL, segredo, cookie)', ![SEGREDO, TOKEN, 'minha-senha-123', 'ABCDEFGH', 'abc123def456'].some((s) => reqJson.includes(s) || respJson.includes(s)), reqJson + respJson)
  ok('o servidor recebeu o Authorization de verdade (a máscara é só na saída)', L.api.acessos.length === 1)
  const r2 = await L.chamarCompleto('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${L.api.porta}/versao`, esperar: { status: 201 } })
  ok('chamar_api com esperar.status errado: falha e diz o que veio', r2.erro && r2.texto.includes('CONFERÊNCIA FALHOU') && r2.texto.includes('veio 200'), r2.texto)
  const r3 = await L.chamarCompleto('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${L.api2.porta}/versao`, esperar: { contem: '4.5.6' } })
  ok('chamar_api no endereço de um AMBIENTE (ambientes.json urlBase): permitido', !r3.erro && L.api2.acessos.length === 1, r3.texto)
  const evApi = L.eventos.filter((e) => e.event === 'api')
  ok('evento api { metodo, url, status } com o ator qa e a URL mascarada', evApi.length === 3 && evApi[0].ator === 'qa' && evApi[0].status === 200 && !evApi[0].url.includes('ABCDEFGH'), JSON.stringify(evApi[0]))

  const base1 = { id: 'C2', resultado: 'passou', prova: 'provas/qa/1', como: 'POST na rota de versão: 200 com web e api' }
  const base3 = { id: 'C3', resultado: 'nao-testavel-aqui', porque: 'só se prova lendo o código' }
  const semProvaPassou = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'falhou', oQueVi: 'a tela mostra só o web', esperava: 'web e api', como: 'abrir a tela' }, { ...base1, prova: undefined }, base3] })
  ok('entregar_veredito_qa: "passou" sem prova é recusado', semProvaPassou.erro && semProvaPassou.texto.includes('prova'), semProvaPassou.texto)
  const provaFalsa = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'falhou', oQueVi: 'a tela mostra só o web', esperava: 'web e api' }, { ...base1, prova: 'provas/qa/99' }, base3] })
  ok('"passou" com prova que não existe na pasta da atividade: recusa', provaFalsa.erro && provaFalsa.texto.includes('provas/qa/99') && provaFalsa.texto.includes('não existe'), provaFalsa.texto)
  const foraDaPasta = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'falhou', oQueVi: 'a tela mostra só o web', esperava: 'web e api' }, { ...base1, prova: '../../README.md' }, base3] })
  ok('prova com ".." (fora da pasta da atividade): recusa', foraDaPasta.erro && foraDaPasta.texto.includes('não existe'), foraDaPasta.texto)
  const faltaC1 = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [base1, base3] })
  ok('critério de tela/api da SPEC sem resultado (C1): recusa', faltaC1.erro && faltaC1.texto.includes('falta o resultado de C1'), faltaC1.texto)
  const aprovaFalhando = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'falhou', oQueVi: 'a', esperava: 'b' }, base1, base3] })
  ok('"aprovado" com critério que falhou: recusa (não aprova parcialmente)', aprovaFalhando.erro && aprovaFalhando.texto.includes('aprova parcialmente'), aprovaFalhando.texto)
  // PENDENCIAS-V2 item 5 (REIN 27/10: a QA provou C3 chamando de C1): prova de API num critério de tela é id trocado — recusa.
  const idTrocado = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'passou', prova: 'provas/qa/1', como: 'POST na rota de versão' }, base1, base3] })
  ok('(5) C1 é tela e a prova anexada é de chamar_api (provas/qa/1): recusa "C1 é tela, mas a prova ("provas/qa/1") é de API (chamar_api): confira os ids"', idTrocado.erro && idTrocado.texto.includes('C1 é tela, mas a prova ("provas/qa/1") é de API (chamar_api)') && idTrocado.texto.includes('confira os ids'), idTrocado.texto)
  mkdirSync(join(L.pastaAtiva(), 'provas', 'tela-20261028-120000'), { recursive: true })
  writeFileSync(join(L.pastaAtiva(), 'provas', 'tela-20261028-120000', 'resultado.json'), '{"ok":true}\n', 'utf8')
  const apiComTela = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'passou', prova: 'provas/tela-20261028-120000', como: 'abrir /inicio' }, { ...base1, prova: 'provas/tela-20261028-120000' }, base3] })
  ok('(5) ...e o contrário também: C2 é api com prova de tela (provas/tela-…) — recusa', apiComTela.erro && apiComTela.texto.includes('C2 é api, mas a prova') && apiComTela.texto.includes('é de tela'), apiComTela.texto)
  // Rodada 4 da REIN (08/11): a prova de tela em que o passo `resposta` leu a Api (respostas-api.json) vale para o critério de API.
  mkdirSync(join(L.pastaAtiva(), 'provas', 'tela-20261108-065100'), { recursive: true })
  writeFileSync(join(L.pastaAtiva(), 'provas', 'tela-20261108-065100', 'resultado.json'), '{"ok":true}\n', 'utf8')
  writeFileSync(join(L.pastaAtiva(), 'provas', 'tela-20261108-065100', 'respostas-api.json'), '[{"metodo":"GET","url":"x/api/os/25","status":200,"corpo":"{}"}]\n', 'utf8')
  // C1 "falhou" com "aprovado": a recusa vem DEPOIS da conferência do tipo (aprova parcialmente), e nada é gravado.
  const apiPelaTela = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'falhou', oQueVi: 'a', esperava: 'b' }, { ...base1, prova: 'provas/tela-20261108-065100', como: 'resposta da Api na tela' }, base3] })
  ok('(08/11) critério de API com prova de tela que tem respostas-api.json: passa a conferência do tipo', apiPelaTela.erro && apiPelaTela.texto.includes('aprova parcialmente') && !apiPelaTela.texto.includes('C2 é api, mas a prova'), apiPelaTela.texto)
  // 02/11 (REIN, B1): `nao-provado` é "não consegui provar nesta rodada" (teto, massa) — não é defeito e não aprova.
  const naoProvadoSemPorque = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'nao-provado' }, base1, base3] })
  ok('(02/11) "nao-provado" sem "porque": recusa', naoProvadoSemPorque.erro && naoProvadoSemPorque.texto.includes('"nao-provado" precisa de "porque"'), naoProvadoSemPorque.texto)
  const aprovaNaoProvado = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'nao-provado', porque: 'teto de tentativas de tela' }, base1, base3] })
  ok('(02/11) "aprovado" com critério "nao-provado": recusa (o que não foi provado não aprova)', aprovaNaoProvado.erro && aprovaNaoProvado.texto.includes('não foi provado não aprova'), aprovaNaoProvado.texto)
  ok('nada foi gravado pelas recusas (sem qa.json) e o estado segue "qa"', L.arquivo('qa.json') === null && L.ativ().estado === 'qa')

  const reprovado = await L.chamar('entregar_veredito_qa', {
    veredito: 'reprovado',
    criterios: [{ id: 'C1', resultado: 'falhou', como: 'abrir a tela inicial', oQueVi: 'a tela mostra só a versão do web', esperava: 'a versão do web e a da api' }, base1, base3],
    notas: [{ nivel: 'corrige', oQue: 'o rodapé da tela está cortado em tela estreita', onde: 'tela inicial (C1)' }],
    // 30/10 (REIN, quinta atividade): a rodada 1 criou a OS 17 — o id chega como número, como o modelo costuma mandar.
    dados_criados: [{ o_que: 'OS', id: 17, onde: 'homologacao' }]
  })
  // B1 (avaliação de 30/10): a conta é só dos critérios de tela/API — C3 (código) não entra: "1 de 2", não "1 de 3".
  ok('veredito reprovado: 1 de 2 provados (C3 é de código e não conta), fase de correção e volta ao techlead', reprovado.includes('reprovou na rodada 1') && reprovado.includes('1 de 2') && !reprovado.includes('1 de 3') && L.ativ().estado === 'executando' && L.ativ().agente === 'techlead', reprovado)
  // 14/11 (ponto 1 da avaliação da semana): o veredito não abre fase sozinho — o techlead classifica, e só "codigo" abre a correção.
  ok('(14/11) o veredito não abre fase: a reprovação espera a classificação', !L.ativ().fases.some((f) => f.numero === 5) && L.ativ().qa.aClassificar?.criterios?.[0]?.id === 'C1')
  L.papel({ papel: 'techlead' })
  const classificada = await L.chamar('classificar_reprovacao', { criterios: [{ id: 'C1', causa: 'codigo', evidencia: 'a tela inicial não chama o /versao da api (feature1.txt não tem a chamada)' }] })
  ok('(14/11) classificar_reprovacao com "codigo": abre a fase 5', classificada.includes('fase(s) 5'), classificada)
  L.papel({ papel: 'qa' })
  const f5 = L.ativ().fases.find((f) => f.numero === 5)
  ok('a fase 5 é de correção da QA: origem qa, atende C1, sem checkpoint', f5?.origem === 'qa' && f5.atende.join() === 'C1' && !L.ativ().checkpointFases?.pendente, JSON.stringify(f5))
  const qa1 = estado.validarQa(L.json('qa.json'))
  ok('qa.json válido: rodada 1, reprovado, C1 falhou', qa1.ok && qa1.valor.rodada === 1 && qa1.valor.veredito === 'reprovado' && qa1.valor.criterios[0].resultado === 'falhou', JSON.stringify(qa1))
  const qaMd = L.arquivo('QA.md') ?? ''
  ok('QA.md gerado do JSON, com a tabela por critério e a nota', qaMd.includes('# QA — rodada 1: reprovado') && qaMd.includes('| **C1**') && qaMd.includes('rodapé da tela'), qaMd)
  ok('a nota da QA entrou na fila de achados (origem qa, nível corrige)', estado.listarAchados(L.pastaAtiva()).some((a) => a.origem === 'qa' && a.nivel === 'corrige' && a.oQue.includes('rodapé')))
  const evq = L.eventos.find((e) => e.event === 'qa-veredito')
  ok('evento qa-veredito { veredito, provados, total, rodada } — total só de tela/API (B1)', evq?.veredito === 'reprovado' && evq.provados === 1 && evq.total === 2 && evq.deCodigo === 1 && evq.rodada === 1, JSON.stringify(evq))
  const veredito2cedo = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [base1] })
  ok('entregar_veredito_qa fora do estado "qa" recusa', veredito2cedo.erro && veredito2cedo.texto.includes('só vale com a atividade em "qa"'), veredito2cedo.texto)

  L.papel({ papel: 'techlead' })
  await L.chamar('executar_fase', { numero: 5 })
  await L.chamar('julgar_fase', { numero: 5, passou: true, diff_lido: true, veredito: 'node testar.mjs saiu 0; a correção da C1 está em feature5.txt' })
  const entrega2 = await L.chamar('entregar_para_qa')
  ok('a correção da QA volta à QA (rodada 1 reprovada): estado "qa" de novo', entrega2.includes('rodada 2') && L.ativ().estado === 'qa', entrega2)
  L.papel({ papel: 'qa' })
  // 30/10 (C, quinta atividade da REIN): a QA da rodada 2 lê, no estado, o que a rodada 1 criou — e a regra de criar uma vez.
  const estadoRodada2 = await L.chamar('estado_da_atividade')
  ok('(C) rodada 2: estado_da_atividade traz "Dados que a rodada anterior criou — REUSE, não crie de novo: OS 17 (homologacao, rodada 1)" e a regra de criar uma vez por atividade', estadoRodada2.includes('Dados que a rodada anterior criou — REUSE, não crie de novo: OS 17 (homologacao, rodada 1)') && estadoRodada2.includes('crie dado uma vez por atividade') && estadoRodada2.includes('toda criação vai em `dados_criados`'), estadoRodada2)
  await L.chamar('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${L.api.porta}/versao` })
  // Item 5: C1 é tela — a prova é a pasta de testar_na_tela (provas/tela-…), não a de chamar_api.
  // 15/11 (avaliação de 14/11, item 3.2): "passou" citando prova com passo FALHOU no resumo.md é recusado; com falha_aceita (o porquê) é aceito.
  const provaComFalha = 'provas/tela-20261028-130000'
  mkdirSync(join(L.pastaAtiva(), provaComFalha), { recursive: true })
  writeFileSync(join(L.pastaAtiva(), provaComFalha, 'resumo.md'), ['Prova de tela: FALHOU no passo 12 (conferir) — 11 passo(s) ok antes, 4.0 s.', '', 'passo 11 · clicar "Novo" → ok', 'passo 12 · conferir "CEP 80000" → FALHOU — não achei "CEP 80000" na tela', ''].join('\n'), 'utf8')
  const passouComFalha = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'passou', prova: provaComFalha, como: 'abrir /inicio: as duas versões aparecem' }, base1, base3] })
  ok('(D1) "passou" com prova cujo resumo.md tem passo FALHOU: recusa, diz o passo 12 e as duas saídas, e nada é gravado', passouComFalha.erro && passouComFalha.texto.includes('passo 12') && passouComFalha.texto.includes('FALHOU') && passouComFalha.texto.includes('outra prova') && passouComFalha.texto.includes('falha_aceita') && L.ativ().estado === 'qa', passouComFalha.texto)
  const falhaCurta = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'passou', prova: provaComFalha, como: 'abrir /inicio', falha_aceita: 'ok' }, base1, base3] })
  ok('(D1) ...falha_aceita de duas letras não vale (precisa dizer o porquê)', falhaCurta.erro && falhaCurta.texto.includes('falha_aceita'), falhaCurta.texto)
  const aprovadoQa = await L.chamar('entregar_veredito_qa', {
    veredito: 'aprovado',
    criterios: [{ id: 'C1', resultado: 'passou', prova: provaComFalha, como: 'abrir /inicio: as duas versões aparecem', falha_aceita: 'o passo 12 conferia o CEP no card inteiro; o formulário não abriu, o que prova o C1' }, base1, base3]
  })
  ok('(D1) com falha_aceita o mesmo "passou" é aceito e o porquê fica gravado em qa.json', aprovadoQa.includes('aprovou na rodada 2') && L.json('qa.json').criterios.find((c) => c.id === 'C1')?.falha_aceita?.includes('o formulário não abriu'), aprovadoQa)
  ok('veredito aprovado: a atividade vai ao fechamento ("revisao") com o agente arquiteta', aprovadoQa.includes('aprovou na rodada 2') && L.ativ().estado === 'revisao' && L.ativ().agente === 'arquiteta', aprovadoQa)
  ok('qa.json: rodada 2, aprovado, 2 de 3 provados', L.json('qa.json').rodada === 2 && L.json('qa.json').veredito === 'aprovado' && L.eventos.filter((e) => e.event === 'qa-veredito').at(-1).provados === 2)
  // PENDENCIAS-V2 D5 (rodada 0 da REIN): a nota [corrige] da rodada 1 ("rodapé") não foi repetida na rodada 2 aprovada → fechada como
  // superada (destino superada:rodada-2); o techlead e o concluir_atividade (soAbertos) não a veem mais. O a-1 do techlead segue aberto.
  // Beco 1 (20/11): a nota cita C1 e a classificação da rodada 1 abriu a fase de correção do C1, então ela já nasceu com `fase:N` — o mesmo efeito (fora da fila aberta).
  const notaDaQa = estado.listarAchados(L.pastaAtiva()).find((a) => a.origem === 'qa' && a.oQue.includes('rodapé'))
  ok('(D5) o aprovado da rodada 2 fecha a nota [corrige] da rodada 1 que não repetiu: destino superada:rodada-2, fora da fila aberta, e a resposta diz', /^(superada:rodada-2|fase:\d+)$/.test(notaDaQa?.destino ?? '') && !estado.listarAchados(L.pastaAtiva(), { soAbertos: true }).some((a) => a.id === notaDaQa.id) && (notaDaQa.destino !== 'superada:rodada-2' || aprovadoQa.includes(`fechadas como superadas (destino superada:rodada-2): ${notaDaQa.id}`)), `${JSON.stringify(notaDaQa)}\n${aprovadoQa}`)
  ok('(D5) ...e o achado do techlead (a-1, origem techlead) continua aberto: só as notas da QA são superadas pelo veredito dela', estado.listarAchados(L.pastaAtiva(), { soAbertos: true }).some((a) => a.id === 'a-1'))

  // 30/10 (C, REIN quinta atividade): dados_criados — gravado em qa.json/QA.md, guardado em qa.rodada-1.json quando a rodada 2 sobrescreve, validado e lido pela rodada seguinte.
  {
    const q1 = JSON.parse(L.arquivo('qa.rodada-1.json') ?? 'null')
    ok('(C) dados_criados: o id numérico vira texto e a rodada 1 guarda { o_que, id, onde } em qa.rodada-1.json', JSON.stringify(q1?.dados_criados) === JSON.stringify([{ o_que: 'OS', id: '17', onde: 'homologacao' }]), JSON.stringify(q1?.dados_criados))
    ok('(C) ...a rodada 2 não criou nada: o qa.json dela não leva o campo, e a lista das rodadas (blocoDosDadosCriados) continua trazendo a OS 17', L.json('qa.json').dados_criados === undefined && estado.blocoDosDadosCriados(L.pastaAtiva()).includes('OS 17 (homologacao, rodada 1)') && estado.dadosCriadosPelaQa(L.pastaAtiva()).length === 1)
    ok('(C) o QA.md da rodada 1 lista "Dados que esta rodada criou"', (L.arquivo('QA.rodada-1.md') ?? '').includes('## Dados que esta rodada criou') && (L.arquivo('QA.rodada-1.md') ?? '').includes('- OS 17 (homologacao)'))
    const base = { rodada: 1, em: new Date().toISOString(), veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'passou', prova: 'provas/x' }] }
    ok('(C) validarQa recusa dados_criados que não é lista, sem id ou com mais de 30 itens; sem o campo, o qa.json antigo segue válido', !estado.validarQa({ ...base, dados_criados: 'OS 17' }).ok && !estado.validarQa({ ...base, dados_criados: [{ o_que: 'OS', onde: 'h' }] }).ok && !estado.validarQa({ ...base, dados_criados: Array.from({ length: 31 }, (_, i) => ({ o_que: 'OS', id: String(i), onde: 'h' })) }).ok && estado.validarQa(base).ok && estado.validarQa(base).valor.dados_criados === undefined)
    ok('(C) sem nenhum dado declarado, o bloco é vazio (a QA não ganha linha à toa)', estado.blocoDosDadosCriados(join(L.base, 'pasta-que-nao-existe')) === '')
    const ferramentaVeredito = L.servidor.instance._registeredTools.entregar_veredito_qa
    ok('(C) a ferramenta aceita dados_criados no esquema e a descrição manda declarar toda criação', !!ferramentaVeredito.inputSchema?.shape?.dados_criados && ferramentaVeredito.description.includes('dados_criados') && ferramentaVeredito.description.includes('REUSA'))
  }

  // =================================================================================================================
  console.log('\n(6) Fechamento: review final, correção do review, o defeito da síntese, pendências e conclusão')
  // =================================================================================================================
  L.papel({ papel: 'arquiteta', momento: 'fechamento' })
  // Dois [corrige]: o do feature3.txt a correção do review resolve (e a Arquiteta confere, item 13); o do feature1.txt vira pendência.
  writeFileSync(join(L.base, 'veredito.txt'), '- [corrige] feature3.txt:1 o arquivo não termina com a linha de fim padrão. Risco: toda vez que alguém abre o arquivo; dano pequeno; sem janela.\n- [corrige] feature1.txt:2 o texto da fase não tem o cabeçalho do projeto. Risco: raro; dano pequeno; sem janela.\n- [nit] feature1.txt:1 o texto poderia ser mais claro\nComo olhei: git diff.\n', 'utf8')
  // 21/12: as decisões do time que a SPEC cita (`decisoesDoTime` do spec.json) entram no pedido do revisor final, com a frase de conferir o diff contra cada uma.
  const specAntesDasDecisoes = readFileSync(join(L.pastaAtiva(), 'spec.json'), 'utf8')
  writeFileSync(join(L.pastaAtiva(), 'spec.json'), JSON.stringify({ ...JSON.parse(specAntesDasDecisoes), decisoesDoTime: [{ origem: '(decisão de Ana Lima, card 100200, 03/12/2026)', texto: 'a versão da api nunca aparece sem a do web' }, { origem: '(decisão de Bia Souza, card 100200, 05/12/2026)', texto: 'o rodapé não muda' }] }, null, 2), 'utf8')
  const final1 = await L.chamar('revisar_mudanca', { foco: 'a versão do web e da api aparecem na tela e na rota', caminhos: ['feature1.txt', 'feature3.txt'], tipo: 'final' })
  const pedidoRevisor = L.execucoes().filter((e) => e.somenteLeitura).at(-1)?.pedido ?? ''
  writeFileSync(join(L.pastaAtiva(), 'spec.json'), specAntesDasDecisoes, 'utf8')
  ok('(21/12) o pedido do revisor final lista as decisões do time da SPEC e manda conferir o diff contra cada uma (achado que bloqueia)', pedidoRevisor.includes('**Decisões do time que valem nesta atividade** (2):') && pedidoRevisor.includes('- (decisão de Ana Lima, card 100200, 03/12/2026) a versão da api nunca aparece sem a do web') && pedidoRevisor.includes('Confira o diff contra cada uma. Código que contraria uma decisão do time é achado que bloqueia.') && pedidoRevisor.indexOf('Critérios de aceite da SPEC') < pedidoRevisor.indexOf('Decisões do time que valem'), pedidoRevisor.slice(-1800))
  // PENDENCIAS-V3 1.33 (BH): a régua de níveis do revisor diz que [bloqueia] numa fórmula ou num contrato traz a correção esperada ou vai à triagem.
  ok('(BH) revisar_mudanca final: o pedido ao revisor traz "[bloqueia] numa fórmula ou num contrato diz a correção que você espera, ou \'decisão de contrato — triagem\'; nunca só corrija"', pedidoRevisor.includes('Um [bloqueia] numa fórmula ou num contrato diz a correção que você espera, ou "decisão de contrato — triagem"; nunca só "corrija"'), pedidoRevisor.slice(-1200))
  ok('revisar_mudanca final: o pedido ao revisor leva o qa.json ("a QA já provou", "não repita")', pedidoRevisor.includes('A QA já provou') && pedidoRevisor.includes('não repita') && pedidoRevisor.includes('C2: passou') && pedidoRevisor.includes('C3: não testável pela interface'), pedidoRevisor.slice(-1500))
  // PENDENCIAS-V2 Q (rodada 0: o pedido ao revisor de 15 min não ficou gravado): prompts/revisor-1.md com o system prompt e o pedido inteiros.
  const promptDoRevisor = L.arquivo('prompts/revisor-1.md') ?? ''
  ok('(Q) revisar_mudanca grava prompts/revisor-1.md (modelo, system prompt = contrato do revisor, pedido = o mesmo que a sessão recebeu)', promptDoRevisor.startsWith('# Revisor — review 1 (final)') && promptDoRevisor.includes('- modelo: ') && promptDoRevisor.includes('## System prompt\n\ncontrato falso do revisor') && promptDoRevisor.includes('## Pedido\n\n') && promptDoRevisor.includes('A QA já provou'), promptDoRevisor.slice(0, 600))
  ok('...e o final é um review de verdade (sessão do revisor), não síntese', final1.includes('[corrige]') && !final1.includes('Síntese dos parciais'))
  // PENDENCIAS-V2 item 16: o laboratório principal NÃO tem mapaDeTestes — o pedido avisa e o REVIEW.md grava "sem mapa de testes: suíte inteira".
  // F (rodada 0): sem mapa E sem filtro no escopo_de_teste do plano ("os testes da área que muda (node testar.mjs), mais nada" não cita filtro) → suíte inteira, com a regra dita.
  ok('(16)(F) sem mapaDeTestes no ambientes.json e sem filtro no plano: o pedido diz "sem mapa de testes … e sem filtro … — rode a suíte inteira" e o REVIEW.md grava a regra que valeu',
    pedidoRevisor.includes('**O que rodar (só isto):**') && pedidoRevisor.includes('sem mapa de testes no ambientes.json e sem filtro no escopo de teste do plano — rode a suíte inteira uma vez') && (L.arquivo('REVIEW.md') ?? '').includes('## Testes pedidos ao revisor (áreas do mapa de testes)') && (L.arquivo('REVIEW.md') ?? '').includes('- suíte inteira [regra: sem mapa de testes e sem filtro no escopo_de_teste do plano]'), pedidoRevisor.slice(-2500) + (L.arquivo('REVIEW.md') ?? '').slice(0, 800))
  // Item 23: o evento leva as contagens por nível soltas e em `achados` (a tela e o juiz leem nomes diferentes), `final` e `sintese`.
  const evFinal1 = L.eventos.filter((e) => e.event === 'review-veredito').at(-1)
  ok('(23) review-veredito: bloqueia 0, corrige 2, endurece 0, nit 1 (soltos), final true, sintese false', evFinal1?.bloqueia === 0 && evFinal1.corrige === 2 && evFinal1.endurece === 0 && evFinal1.nit === 1 && evFinal1.final === true && evFinal1.sintese === false && evFinal1.tipo === 'final', JSON.stringify(evFinal1))
  ok('(23) ...e as mesmas contagens em achados { bloqueia, corrige, endurece, nit, nota } e o ms (o juiz lê achados.<nível>)', evFinal1?.achados?.corrige === 2 && evFinal1.achados.nit === 1 && evFinal1.achados.bloqueia === 0 && evFinal1.achados.endurece === 0 && typeof evFinal1.ms === 'number', JSON.stringify(evFinal1))
  ok('os 2 achados [corrige] do final ficam em aberto e a resposta traz a nota do fluxo com agentes', L.ativ().achadosDoFinalAbertos === 2 && final1.includes('Fluxo com agentes (G.29)') && final1.includes('registrar_pendencias'), final1.slice(-900))
  ok('o REVIEW.md tem o veredito', (L.arquivo('REVIEW.md') ?? '').includes('Review final'))

  const concluirCedo = await L.chamarCompleto('concluir_atividade', { resultado: 'versão na tela e na rota', consolidacao: 'nada a commitar neste teste' })
  ok('concluir_atividade recusa com achado do review final em aberto', concluirCedo.erro && concluirCedo.texto.includes('achado(s) [bloqueia]/[corrige]'), concluirCedo.texto)

  const reviewSemPadroes = await L.chamarCompleto('acrescentar_fase', {
    fases: [{ nome: 'Corrigir fim de linha', instrucao: 'Terminar `feature3.txt` com a linha de fim padrão; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C3'] }],
    motivo: 'o review final apontou o fim de linha do feature3.txt; é o mesmo objetivo (C3)'
  })
  ok('acrescentar_fase de CÓDIGO sem padroes (também a correção do review): recusa com "fase 6 sem padroes" e nada é acrescentado', reviewSemPadroes.erro && reviewSemPadroes.texto.includes('fase 6 sem padroes') && L.ativ().fases.length === 5, reviewSemPadroes.texto)
  const semOrigem = await L.chamar('acrescentar_fase', {
    fases: [{ nome: 'Corrigir fim de linha', instrucao: 'Terminar `feature3.txt` com a linha de fim padrão; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C3'], padroes: [PADRAO_DO_LAB] }],
    motivo: 'o review final apontou o fim de linha do feature3.txt; é o mesmo objetivo (C3)'
  })
  ok('acrescentar_fase DEPOIS do review final, em "revisao", é aceito (origem review por padrão)', semOrigem.includes('acrescentada') && L.ativ().fases.find((f) => f.numero === 6)?.origem === 'review', semOrigem)
  ok('(13) ...e a resposta manda conferir a correção com conferir_correcao (fases: [6]), não rodar o review final outra vez', semOrigem.includes('conferir_correcao (fases: [6])') && semOrigem.includes('Não chame revisar_mudanca de novo') && !semOrigem.includes('roda o review final outra vez'), semOrigem)
  ok('a atividade volta ao techlead e o final deixa de valer', L.ativ().estado === 'executando' && L.ativ().agente === 'techlead' && !!L.ativ().reviewFinalInvalidado, JSON.stringify(L.ativ().reviewFinalInvalidado))
  ok('plano.json ganhou a fase 6, origem review', estado.validarPlano(L.json('plano.json')).valor.fases.find((f) => f.numero === 6)?.origem === 'review')

  L.papel({ papel: 'techlead' })
  await L.chamar('executar_fase', { numero: 6 })
  await L.chamar('julgar_fase', { numero: 6, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature6.txt criado' })
  const direto = await L.chamar('entregar_para_qa')
  ok('a correção do review NÃO volta à QA: vai direto ao fechamento ("revisao")', direto.includes('a QA já aprovou') && L.ativ().estado === 'revisao' && L.ativ().qa.rodada === 2, direto)

  L.papel({ papel: 'arquiteta', momento: 'fechamento' })
  // PENDENCIAS-V2 item 13 (28/10, decisão do Jean: só duas revisões): UM review final por atividade. A correção que saiu dele NÃO vai a um 2º
  // revisor — a Arquiteta a confere com `conferir_correcao` (o diff da fase 6 e a verificação mecânica), dá baixa no achado e concluir aceita.
  const antes = L.execucoes().filter((e) => e.somenteLeitura).length
  writeFileSync(join(L.base, 'veredito.txt'), '- [corrige] feature6.txt:1 o texto da correção não tem o cabeçalho do projeto. Risco: raro; dano pequeno; sem janela.\n', 'utf8')
  const final2 = await L.chamarCompleto('revisar_mudanca', { foco: 'a versão do web e da api, com a correção do review', caminhos: ['feature3.txt', 'feature6.txt'], tipo: 'final' })
  ok('(13) o 2º revisar_mudanca final (código mudou na fase 6) é RECUSADO: "um review final por atividade; a correção se confere com conferir_correcao (fases: [6])" — sem abrir revisor, totalReviewsFinais segue 1',
    final2.erro && final2.texto.includes('um review final por atividade; a correção se confere com conferir_correcao') && final2.texto.includes('fases: [6]') && L.execucoes().filter((e) => e.somenteLeitura).length === antes && L.ativ().totalReviewsFinais === 1 && !!L.ativ().reviewFinalInvalidado, final2.texto)
  const svcL = new atividadesMod.AtividadeService({ home: L.base, projeto: { apelido: 'lab-agentes', pasta: L.proj, host: 'local' }, aoMudar: () => {} })
  const semConferir = svcL.impedimentoParaConcluir('nada a commitar neste teste')
  ok('(13) sem conferir, o concluir fica preso: impedimentoParaConcluir pede conferir_correcao (fases: [6]), não revisar_mudanca', typeof semConferir === 'string' && semConferir.includes('conferir_correcao (fases: [6])') && semConferir.includes('Um review final por atividade') && !semConferir.includes('revisar_mudanca'), semConferir)
  const diffDaCorrecao = await L.chamarCompleto('conferir_correcao', { fases: [6] })
  ok('(13) conferir_correcao 1ª chamada (sem conferido): devolve o diff da fase 6 (feature6.txt, bloco ```diff), a verificação mecânica e os achados em aberto numerados — e não grava nada',
    !diffDaCorrecao.erro && diffDaCorrecao.texto.includes('### Fase 6') && diffDaCorrecao.texto.includes('```diff') && diffDaCorrecao.texto.includes('feature6.txt') && diffDaCorrecao.texto.includes('**Verificação mecânica:**') && diffDaCorrecao.texto.includes('1. feature3.txt:1') && diffDaCorrecao.texto.includes('2. feature1.txt:2') && !L.ativ().conferenciaDaCorrecao && !(L.arquivo('REVIEW.md') ?? '').includes('Conferência da correção'), diffDaCorrecao.texto.slice(0, 1200))
  const naoEhCorrecao = await L.chamarCompleto('conferir_correcao', { fases: [3], conferido: 'a fase 3 já estava coberta pelo review' })
  ok('(13) fase que o review já cobriu (3) não é correção: recusa "não é correção do review final" e nada é gravado', naoEhCorrecao.erro && naoEhCorrecao.texto.includes('a fase 3 não é correção do review final') && !L.ativ().conferenciaDaCorrecao, naoEhCorrecao.texto)
  const conferida = await L.chamarCompleto('conferir_correcao', { fases: [6], conferido: 'feature6.txt termina com a linha de fim padrão (resolve o achado do feature3.txt); o cabeçalho do feature1.txt ficou de fora', achados_resolvidos: ['feature3.txt:1'] })
  const revisao = L.arquivo('REVIEW.md') ?? ''
  ok('(13) 2ª chamada (com conferido): grava "## Conferência da correção pela arquiteta" no REVIEW.md com as fases, a verificação e o achado resolvido',
    !conferida.erro && revisao.includes('## Conferência da correção pela arquiteta (') && revisao.includes('**Fases de correção lidas (diff em fases/fase-N.diff):** 6') && revisao.includes('**Verificação mecânica:** fase 6:') && revisao.includes('feature3.txt:1 —'), conferida.texto + revisao.slice(-900))
  ok('(13) ...atividade.json.conferenciaDaCorrecao { fases: [6], conferido, achadosResolvidos: 1 }, baixa no achado (resolvido.tipo "correcao"), sobra 1 em aberto, e a marca "o final não viu a correção" cai',
    JSON.stringify(L.ativ().conferenciaDaCorrecao?.fases) === '[6]' && L.ativ().conferenciaDaCorrecao.achadosResolvidos === 1 && L.ativ().conferenciaDaCorrecao.conferido.startsWith('feature6.txt termina') && L.ativ().achadosDoFinal.find((x) => x.arquivo === 'feature3.txt')?.resolvido?.tipo === 'correcao' && L.ativ().achadosDoFinalAbertos === 1 && L.ativ().reviewFinalInvalidado === undefined, JSON.stringify(L.ativ().conferenciaDaCorrecao) + JSON.stringify(L.ativ().achadosDoFinal))
  const evConferencia = L.eventos.filter((e) => e.event === 'conferencia-da-correcao').at(-1)
  ok('(13) evento conferencia-da-correcao { fases, resolvidos, abertos }', evConferencia?.fases?.join() === '6' && evConferencia.resolvidos === 1 && evConferencia.abertos === 1, JSON.stringify(evConferencia))
  ok('(13) conferida, o concluir deixa de ficar preso pela correção (impedimentoParaConcluir null; o que sobra é o achado em aberto, dado abaixo a pendência)', svcL.impedimentoParaConcluir('nada a commitar neste teste') === null, svcL.impedimentoParaConcluir('nada a commitar neste teste'))
  const deNovo = await L.chamarCompleto('conferir_correcao', { fases: [6], conferido: 'conferir de novo a mesma fase' })
  ok('(13) conferir a mesma correção de novo: recusa "já foi conferida"', deNovo.erro && deNovo.texto.includes('já foi conferida'), deNovo.texto)
  const segundaRodada = await L.chamarCompleto('acrescentar_fase', {
    fases: [{ nome: 'Cabeçalho do feature1', instrucao: 'Acrescentar o cabeçalho do projeto na primeira linha de `feature1.txt`; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C1'], padroes: [PADRAO_DO_LAB] }],
    motivo: 'o review final apontou o cabeçalho do feature1.txt (C1)', origem: 'review'
  })
  ok('(13) uma rodada de correção por review: a 2ª acrescentar_fase origem review (a fase 6 já rodou e foi conferida) é recusada — "o resto é pendência", citando conferir_correcao', segundaRodada.erro && segundaRodada.texto.includes('uma rodada de correção por review; o resto é pendência') && segundaRodada.texto.includes('conferir_correcao') && L.ativ().fases.length === 6 && L.ativ().estado === 'revisao', segundaRodada.texto)

  // 16/11 (B3): o cartão de merge DEVOLVIDO abre UMA correção depois da rodada do review. O estado é restaurado no fim do bloco: o resto desta
  // seção segue com a fase 6 como última e a atividade em "revisao".
  {
    // 17/11 (Laboratório): este laboratório não tem cartão de merge (repositório único, sem remoto Azure) — a recusa NÃO fala de devolução;
    // a Arquiteta leu "só se reabre se você devolver o cartão" e prometeu ao Jean uma saída que não existe aqui.
    ok('(17/11) sem cartão de merge a recusa continua, mas NÃO cita a devolução do cartão nem "UMA saída"', segundaRodada.erro && segundaRodada.texto.includes('uma rodada de correção por review; o resto é pendência') && !/devolu|UMA saída|cartão de merge/i.test(segundaRodada.texto), segundaRodada.texto)
    // Com cartão de merge (política autônoma + remoto Azure, o `mergeComGate` do projeto), o texto é o de sempre.
    // (O servidor do laboratório copia as opções ao nascer: o do cartão é um segundo servidor sobre as mesmas pastas e o mesmo papel.)
    git(L.proj, 'remote', 'add', 'origin', 'https://dev.azure.com.invalid/org/proj/_git/lab')
    const servidorComCartao = criarFerramentasArquiteta({ ...L.opts, integracoes: { politica: { deploy: 'autonomo', integracoes: { vercel: {} } }, ferramentasVercel: [], publicarBranch: false, caminhoContaEnv: join(L.base, 'conta.env') } })
    const comCartao = async (nome, args) => {
      const r = await servidorComCartao.instance._registeredTools[nome].handler(args, {})
      return { texto: r.content[0].text, erro: r.isError === true }
    }
    const segundaRodadaComGate = await comCartao('acrescentar_fase', {
      fases: [{ nome: 'Cabeçalho do feature1', instrucao: 'Acrescentar o cabeçalho do projeto na primeira linha de `feature1.txt`; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C1'], padroes: [PADRAO_DO_LAB] }],
      motivo: 'o review final apontou o cabeçalho do feature1.txt (C1)', origem: 'review'
    })
    ok('B3: com cartão de merge e sem devolução registrada a recusa continua, e diz que a saída existe e que não há devolução', segundaRodadaComGate.erro && segundaRodadaComGate.texto.includes('UMA saída') && segundaRodadaComGate.texto.includes('não tem devolução registrada'), segundaRodadaComGate.texto)
    const arquivoAtiv = join(L.pastaAtiva(), 'atividade.json')
    const arquivoPlano = join(L.pastaAtiva(), 'plano.json')
    const guardado = { ativ: readFileSync(arquivoAtiv, 'utf8'), plano: readFileSync(arquivoPlano, 'utf8') }
    const faseDaDevolucao = { nome: 'Nginx do ddev', instrucao: 'Corrigir a configuração de nginx do ddev para o domínio resolver; só ela.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C3'], padroes: [PADRAO_DO_LAB] }
    const motivoLongo = 'o chat devolveu o cartão de merge: a configuração de nginx do ddev está quebrada (C3)'
    try {
      L.gravarAtividade((a) => { a.conferenciaDoChat = { gate: 'gate-merge', em: new Date().toISOString(), pontos: 'A configuração de nginx do ddev está quebrada: o domínio não resolve.' } })
      const curto = await comCartao('acrescentar_fase', { fases: [faseDaDevolucao], motivo: 'nginx do ddev', origem: 'review' })
      ok('B3: com o cartão devolvido, o motivo curto (menos de 30 caracteres) é recusado com os pontos devolvidos', curto.erro && curto.texto.includes('30 caracteres') && curto.texto.includes('nginx do ddev está quebrada') && L.ativ().fases.length === 6, curto.texto)
      const duas = await comCartao('acrescentar_fase', { fases: [faseDaDevolucao, { ...faseDaDevolucao, nome: 'Outra' }], motivo: motivoLongo, origem: 'review' })
      ok('B3: com o cartão devolvido, duas fases de uma vez são recusadas (a exceção é UMA fase)', duas.erro && duas.texto.includes('UMA fase') && L.ativ().fases.length === 6, duas.texto)
      const aceita = await comCartao('acrescentar_fase', { fases: [faseDaDevolucao], motivo: motivoLongo, origem: 'review' })
      ok('B3: rodada do review já rodou + cartão devolvido pelo chat: acrescenta UMA fase (a 7)', !aceita.erro && L.ativ().fases.length === 7 && L.ativ().fases.at(-1).origem === 'review', aceita.texto)
      ok('B3: ...a marca fica na atividade (origem chat, fase 7, com os pontos) e o motivo gravado cita a devolução', L.ativ().correcaoDaDevolucaoDoMerge?.origem === 'chat' && L.ativ().correcaoDaDevolucaoDoMerge.fases.join() === '7' && L.ativ().correcaoDaDevolucaoDoMerge.pontos.includes('nginx do ddev') && (L.arquivo('PLAN.md') ?? '').includes('devolução do cartão de merge'), JSON.stringify(L.ativ().correcaoDaDevolucaoDoMerge))
      ok('B3: ...a resposta diz que é a única, manda conferir_correcao e medir a suíte; o final deixa de valer', aceita.texto.includes('ÚNICA correção') && aceita.texto.includes('conferir_correcao (fases: [7])') && !!L.ativ().reviewFinalInvalidado, aceita.texto)
      ok('B3: ...o evento correcao-da-devolucao-do-merge sai', L.eventos.some((e) => e.event === 'correcao-da-devolucao-do-merge' && e.fases?.join() === '7'))
      const segunda = await comCartao('acrescentar_fase', { fases: [{ ...faseDaDevolucao, nome: 'Outra correção' }], motivo: motivoLongo, origem: 'review' })
      ok('B3: a segunda tentativa na mesma atividade é recusada ("já foi usada", fase 7)', segunda.erro && segunda.texto.includes('já foi usada') && segunda.texto.includes('fase 7') && L.ativ().fases.length === 7, segunda.texto)
    } finally {
      writeFileSync(arquivoAtiv, guardado.ativ, 'utf8')
      writeFileSync(arquivoPlano, guardado.plano, 'utf8')
      git(L.proj, 'remote', 'remove', 'origin')
    }
    // A devolução pelo Jean (comentário que pede mudança no cartão de merge) vale; "conclua sem merge" não é devolução; comentário atendido não vale.
    const puro = correcaoDaDevolucaoDoMergeDisponivel
    const comJean = (texto, extra = {}) => ({ agente: 'arquiteta', comentariosDoJean: [{ id: 'cj-1', em: 'x', cartao: 'Aprovação · merge na base', texto, gate: 'gate-merge', ...extra }] })
    ok('B3: comentário do Jean no cartão de merge que pede mudança abre a correção', puro(comJean('Ajuste o texto do botão antes do merge'))?.origem === 'jean')
    ok('B3: "não faça o merge, conclua sem merge" NÃO é devolução (é o B4)', puro(comJean('Não faça o merge agora: conclua sem merge')) === null)
    ok('B3: comentário já atendido, sem devolução e atividade sem agentes: nada abre', puro(comJean('Ajuste o texto', { atendido: { em: 'x', como: 'feito' } })) === null && puro({ comentariosDoJean: [] }) === null && puro({ agente: 'arquiteta', conferenciaDoChat: { gate: 'gate-spec', em: 'x', pontos: 'p' } }) === null && puro({ ...comJean('Ajuste o texto'), agente: undefined }) === null)
    ok('B3: marca de uso: a segunda correção não abre', puro({ ...comJean('Ajuste o texto'), correcaoDaDevolucaoDoMerge: { em: 'x', origem: 'jean', pontos: 'p', fases: [7] } }) === null)
    // 07/12 (Reforma Tributária, task 22589): pontos devolvidos em dois repositórios cabem na mesma rodada, uma fase por repositório.
    const fasesOk = problemaDasFasesDaDevolucaoDoMerge
    ok('B3: projeto de vários repositórios: uma fase por repositório passa (e uma fase só também)', fasesOk([{ repositorio: 'Ctrle' }, { repositorio: 'Core' }], ['Ctrle', 'Core']) === null && fasesOk([{ repositorio: 'Core' }], ['Ctrle', 'Core']) === null && fasesOk([{}], []) === null)
    ok('B3: ...duas fases no MESMO repositório são recusadas, dizendo que é uma por repositório', /mais de uma no mesmo repositório/.test(fasesOk([{ repositorio: 'Core' }, { repositorio: 'Core' }], ['Ctrle', 'Core']) ?? ''))
    ok('B3: ...fase sem repositório do projeto é recusada', /sem "repositorio" do projeto/.test(fasesOk([{ repositorio: 'Core' }, {}], ['Ctrle', 'Core']) ?? '') && /sem "repositorio" do projeto/.test(fasesOk([{ repositorio: 'Core' }, { repositorio: 'Outro' }], ['Ctrle', 'Core']) ?? ''))
    ok('B3: ...projeto de uma pasta só segue com UMA fase', /UMA fase só/.test(fasesOk([{}, {}], []) ?? '') && /UMA fase só/.test(fasesOk([], ['Ctrle', 'Core']) ?? ''))
  }

  // 20/11 (rodada 13, defeito 1): a suíte do review que ainda corre é ESPERADA pelo acrescentar_fase, e a suíte vermelha depois da rodada abre UMA correção a mais.
  // O estado do laboratório é restaurado no fim (como no B3).
  {
    const arquivoAtiv = join(L.pastaAtiva(), 'atividade.json')
    const arquivoPlano = join(L.pastaAtiva(), 'plano.json')
    const guardado = { ativ: readFileSync(arquivoAtiv, 'utf8'), plano: readFileSync(arquivoPlano, 'utf8') }
    // O repositório do laboratório não declara comando de suíte; sem ele o portão não tem o que medir (`temSuite`). Declarado só durante o bloco.
    const caminhoDosAmbientes = join(L.proj, '.IA', 'environment', 'ambientes.json')
    const ambientesGuardados = readFileSync(caminhoDosAmbientes, 'utf8')
    const comSuite = JSON.parse(ambientesGuardados)
    for (const nome of Object.keys(comSuite)) comSuite[nome].comandosDeTeste = ['node testar.mjs']
    writeFileSync(caminhoDosAmbientes, JSON.stringify(comSuite), 'utf8')
    const iso = (minutos) => new Date(Date.now() + minutos * 60_000).toISOString()
    const fase = (nome) => ({ nome, instrucao: 'Corrigir a lista de chaves do teste de caracterização; só ela.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C3'], padroes: [PADRAO_DO_LAB] })
    const motivo = 'a suíte inteira saiu vermelha: seis testes de caracterização com a chave nova (C1)'
    const vermelha = (em) => ({ repositorio: '', em, comando: 'node testar.mjs', codigo: 1, ms: 5000, resumo: '1) Resource caracterização: chave nova fora da lista', vermelhos: ['Resource caracterização'], falharam: 1 })
    const prepara = (mudar) => L.gravarAtividade((a) => {
      a.suiteDoReview = { estado: 'nao-rodada', texto: 'não rodada (a plataforma mede)', em: iso(-60) }
      const ultima = a.fases.at(-1)
      ultima.concluidaEmIso = iso(-30)
      ultima.arquivosTocados = ['src/feature6.js']
      a.suitesMedidas = []
      mudar?.(a)
    })
    const volta = () => { writeFileSync(arquivoAtiv, guardado.ativ, 'utf8'); writeFileSync(arquivoPlano, guardado.plano, 'utf8') }
    try {
      const n0 = L.ativ().fases.length
      // (b) rodada gasta + medida vermelha da plataforma para a árvore atual: UMA fase a mais
      prepara((a) => { a.suitesMedidas = [{ ...vermelha(iso(-10)) }] })
      const curto = await L.chamarCompleto('acrescentar_fase', { fases: [fase('Chaves do teste')], motivo: 'chaves do teste', origem: 'review' })
      ok('rodada 13 (b): suíte vermelha depois da rodada: o motivo curto (menos de 30 caracteres) é recusado com o resumo da suíte', curto.erro && curto.texto.includes('30 caracteres') && curto.texto.includes('chave nova fora da lista') && L.ativ().fases.length === n0, curto.texto)
      const duas = await L.chamarCompleto('acrescentar_fase', { fases: [fase('Chaves do teste'), fase('Outra')], motivo, origem: 'review' })
      ok('rodada 13 (b): duas fases de uma vez são recusadas (a exceção é UMA fase)', duas.erro && duas.texto.includes('UMA fase') && L.ativ().fases.length === n0, duas.texto)
      const aceita = await L.chamarCompleto('acrescentar_fase', { fases: [fase('Chaves do teste')], motivo, origem: 'review' })
      ok('rodada 13 (b): a rodada já rodou + suíte vermelha: acrescenta UMA fase de correção (origem review)', !aceita.erro && L.ativ().fases.length === n0 + 1 && L.ativ().fases.at(-1).origem === 'review', aceita.texto)
      ok('rodada 13 (b): ...a marca fica (fase, repositório, hora da medida), o motivo gravado cita a suíte vermelha, o final deixa de valer e o evento sai',
        L.ativ().correcaoDaSuiteVermelha?.fases.join() === String(n0 + 1) && L.ativ().correcaoDaSuiteVermelha.repositorio === '' && !!L.ativ().correcaoDaSuiteVermelha.medidaEm && (L.arquivo('PLAN.md') ?? '').includes('suíte vermelha de o projeto') && !!L.ativ().reviewFinalInvalidado && L.eventos.some((e) => e.event === 'correcao-da-suite-vermelha'), JSON.stringify(L.ativ().correcaoDaSuiteVermelha))
      ok('rodada 13 (b): ...a resposta diz que é a ÚNICA, manda conferir_correcao e medir a suíte de novo', aceita.texto.includes('ÚNICA correção extra') && aceita.texto.includes(`conferir_correcao (fases: [${n0 + 1}])`), aceita.texto)
      const segunda = await L.chamarCompleto('acrescentar_fase', { fases: [fase('Outra correção')], motivo, origem: 'review' })
      ok('rodada 13 (b): a segunda tentativa é recusada e diz que a correção extra da suíte já foi usada', segunda.erro && segunda.texto.includes('que a suíte vermelha abre também já foi usada') && L.ativ().fases.length === n0 + 1, segunda.texto)

      // (d) perguntar_ao_jean com a rodada e a exceção da suíte gastas: a correção é recusada, o aceite do vermelho passa (as três opções da rodada 13)
      const opcoes = [
        { rotulo: 'Devolver o merge p/ corrigir', porque: 'Você devolve o cartão do merge pedindo para atualizar as listas de chaves. Aí eu abro uma fase só para isso, e a suíte é medida de novo.' },
        { rotulo: 'Aceitar vermelho e seguir', porque: 'Faz o merge com 6 vermelhos só em teste. O comportamento da Api foi provado pela QA. A p-5 corrige as listas logo depois, e até lá a homolog fica com a suíte vermelha.' },
        { rotulo: 'Devolver ao techlead', porque: 'Você reabre a atividade com o techlead pela plataforma. Ele acrescenta a fase com origem techlead só nas listas de teste, e a suíte é medida de novo.' }
      ]
      const pergunta = 'A suíte saiu vermelha depois da correção: o que fazemos com os 6 testes?'
      const p1 = await L.chamarCompleto('perguntar_ao_jean', { pergunta, opcoes: [opcoes[0], opcoes[1]] })
      ok('rodada 13 (d): sem correção disponível, "Devolver o merge p/ corrigir" é recusada com a saída real', p1.erro && p1.texto.includes('Devolver o merge p/ corrigir') && p1.texto.includes('não existe') && p1.texto.includes('já foi usada'), p1.texto)
      const p3 = await L.chamarCompleto('perguntar_ao_jean', { pergunta, opcoes: [opcoes[2], opcoes[1]] })
      ok('rodada 13 (d): sem correção disponível, "Devolver ao techlead" é recusada', p3.erro && p3.texto.includes('Devolver ao techlead'), p3.texto)
      const p2 = await L.chamarCompleto('perguntar_ao_jean', { pergunta, opcoes: [opcoes[1], { rotulo: 'Concluir sem merge', porque: 'A branch fica e o Jean decide depois.' }] })
      ok('rodada 13 (d): "Aceitar vermelho e seguir" e "Concluir sem merge" passam (o porquê falar em "corrige" não os torna opção de correção)', !p2.erro, p2.texto)
      volta()

      // (d) com a exceção da suíte ainda disponível, a opção de corrigir passa (a ferramenta a aceita)
      prepara((a) => { a.suitesMedidas = [{ ...vermelha(iso(-10)) }] })
      const pDisponivel = await L.chamarCompleto('perguntar_ao_jean', { pergunta: 'A suíte saiu vermelha depois da rodada: abro a correção extra?', opcoes: [opcoes[0], opcoes[1]] })
      ok('rodada 13 (d): com a exceção da suíte disponível a opção de corrigir NÃO é recusada por "não existe"', !pDisponivel.erro, pDisponivel.texto)
      volta()

      // (a) prevenção: o acrescentar_fase espera a suíte que ainda corre. Rodada AINDA disponível (a fase 6 passa a ser da triagem): o vermelho é mostrado uma vez.
      const slug = L.ativ().slug
      const emitidos = L.eventos.length
      prepara((a) => { delete a.conferenciaDaCorrecao; a.fases.at(-1).origem = 'triagem' })
      let terminar
      guardarSuiteEmCurso(slug, '', new Promise((resolve) => { terminar = resolve }))
      const t0 = Date.now()
      const espera = L.chamarCompleto('acrescentar_fase', { fases: [fase('Chaves do teste')], motivo, origem: 'review' })
      await new Promise((r) => setTimeout(r, 250))
      const aindaPendente = await Promise.race([espera.then(() => false), new Promise((r) => setTimeout(() => r(true), 50))])
      ok('rodada 13 (a): enquanto a suíte do review corre, acrescentar_fase espera (não responde nem grava)', aindaPendente === true && L.ativ().fases.length === n0)
      L.gravarAtividade((a) => { a.suitesMedidas = [vermelha(new Date(t0 + 100).toISOString())] })
      terminar()
      const primeira = await espera
      ok('rodada 13 (a): suíte vermelha ao terminar + rodada disponível: recusa UMA vez, sem gravar fase, com o rabo da saída e a instrução',
        primeira.erro && primeira.texto.includes('terminou VERMELHA') && primeira.texto.includes('chave nova fora da lista') && primeira.texto.includes('inclua nela a correção') && primeira.texto.includes('já existia antes da atividade') && L.ativ().fases.length === n0, primeira.texto)
      ok('rodada 13 (a): ...o vermelho mostrado fica gravado (repositório + hora da medida) e o evento diz quanto esperou e o código',
        L.ativ().suiteVermelhaMostradaNaCorrecao?.length === 1 && L.eventos.slice(emitidos).some((e) => e.event === 'suite-esperada-antes-da-correcao' && e.codigo === 1 && e.ms >= 200 && e.repositorio === ''), JSON.stringify(L.eventos.slice(emitidos).filter((e) => e.event === 'suite-esperada-antes-da-correcao')))
      const segundaChamada = await L.chamarCompleto('acrescentar_fase', { fases: [fase('Chaves do teste')], motivo, origem: 'review' })
      ok('rodada 13 (a): a segunda chamada passa, sem esperar nem recusar de novo', !segundaChamada.erro && L.ativ().fases.length === n0 + 1, segundaChamada.texto)
      volta()
      // suíte que termina VERDE: segue como hoje
      prepara((a) => { delete a.conferenciaDaCorrecao; a.fases.at(-1).origem = 'triagem' })
      let terminarVerde
      guardarSuiteEmCurso(slug, '', new Promise((resolve) => { terminarVerde = resolve }))
      const t1 = Date.now()
      const verde = L.chamarCompleto('acrescentar_fase', { fases: [fase('Chaves do teste')], motivo, origem: 'review' })
      await new Promise((r) => setTimeout(r, 100))
      L.gravarAtividade((a) => { a.suitesMedidas = [{ ...vermelha(new Date(t1 + 50).toISOString()), codigo: 0, resumo: 'ok', vermelhos: [], falharam: 0 }] })
      terminarVerde()
      const rVerde = await verde
      ok('rodada 13 (a): suíte verde ao terminar: a correção segue como hoje', !rVerde.erro && L.ativ().fases.length === n0 + 1, rVerde.texto)
    } finally {
      volta()
      writeFileSync(caminhoDosAmbientes, ambientesGuardados, 'utf8')
    }
  }

  // Os casos puros do defeito: o que conta como "mudou desde o último final".
  const f = fechamento
  const fasesOk = [{ numero: 1, nome: 'a', estado: 'ok' }, { numero: 2, nome: 'b', estado: 'ok' }]
  const base0 = { fases: fasesOk, ultimoReviewFinalEm: '2026-10-27T10:00:00.000Z' }
  ok('(puro) nada mudou desde o final: síntese possível', f.fasesMudaramDesdeOUltimoFinal(base0).mudou === false)
  ok('(puro) fase acrescentada depois do final: mudou', f.fasesMudaramDesdeOUltimoFinal({ ...base0, fases: [...fasesOk, { numero: 3, nome: 'c', estado: 'ok', acrescentadaEm: '2026-10-27T11:00:00.000Z' }] }).mudou === true)
  ok('(puro) fase acrescentada ANTES do final: não conta', f.fasesMudaramDesdeOUltimoFinal({ ...base0, fases: [...fasesOk, { numero: 3, nome: 'c', estado: 'ok', acrescentadaEm: '2026-10-27T09:00:00.000Z' }] }).mudou === false)
  ok('(puro) fase reaberta depois do final: mudou', f.fasesMudaramDesdeOUltimoFinal({ ...base0, fases: [{ ...fasesOk[0], reaberturas: [{ em: '2026-10-27T12:00:00.000Z', motivo: 'x' }] }, fasesOk[1]] }).mudou === true)
  ok('(puro) fase pendente ou em curso: mudou', f.fasesMudaramDesdeOUltimoFinal({ ...base0, fases: [fasesOk[0], { numero: 2, nome: 'b', estado: 'pendente' }] }).mudou === true)
  ok('(puro) reviewFinalInvalidado: mudou', f.fasesMudaramDesdeOUltimoFinal({ ...base0, reviewFinalInvalidado: { em: 'x', fase: 2, motivo: 'm' } }).mudou === true)
  ok('(puro) sem review final ainda: mudou (não há o que sintetizar)', f.fasesMudaramDesdeOUltimoFinal({ fases: fasesOk }).mudou === true)

  // Pendências
  const pendSemFinal = await L.chamarCompleto('registrar_pendencias', { pendencias: [{ titulo: 'Cabeçalho do projeto no feature1.txt', motivo: 'polimento fora do escopo da C3', do_final: ['9'], nivel: 'corrige', registrar: true }] })
  ok('registrar_pendencias com do_final que não existe: recusa listando os em aberto (nada gravado)', pendSemFinal.erro && pendSemFinal.texto.includes('não aponta um achado do review final em aberto') && estado.lerPendencias(L.pastaAtiva()).valor.length === 1, pendSemFinal.texto)
  const pendFila = await L.chamarCompleto('registrar_pendencias', { pendencias: [{ titulo: 'Pendência qualquer', motivo: 'motivo qualquer', achados: ['a-77'], nivel: 'nit', registrar: false }] })
  ok('registrar_pendencias com achado da fila que não existe: recusa', pendFila.erro && pendFila.texto.includes('a-77'), pendFila.texto)
  const filaAntes = estado.listarAchados(L.pastaAtiva(), { soAbertos: true }).map((a) => a.id)
  const semDestinoNaFila = await L.chamarCompleto('concluir_atividade', { resultado: 'versão na tela e na rota', consolidacao: 'nada a commitar neste teste' })
  ok('concluir_atividade recusa com achado do final em aberto (mesmo antes da fila)', semDestinoNaFila.erro && semDestinoNaFila.texto.includes('achado(s) [bloqueia]/[corrige]'), semDestinoNaFila.texto)
  const regPend = await L.chamar('registrar_pendencias', {
    pendencias: [{ titulo: 'Cabeçalho do projeto no feature1.txt', motivo: 'polimento fora do escopo da C3; vale uma atividade própria', do_final: ['1'], nivel: 'corrige', registrar: true }]
  })
  const pend = estado.lerPendencias(L.pastaAtiva())
  ok('registrar_pendencias: p-2 gravada (p-1 era da triagem), ligada a uma atividade registrada', pend.ok && pend.valor.length === 2 && pend.valor[1].id === 'p-2' && !!pend.valor[1].subAtividade, JSON.stringify(pend.valor))
  const subSlug = pend.valor[1].subAtividade
  const subAtiv = JSON.parse(readFileSync(join(L.base, 'atividades', subSlug, 'atividade.json'), 'utf8'))
  ok('a atividade registrada existe, em estado "registrada", vinculada a esta, sem entregar o pedido', subAtiv.estado === 'registrada' && subAtiv.origem?.slug === slug && subAtiv.origem.entregaOPedido === false, JSON.stringify(subAtiv.origem))
  ok('a SPEC dela nasce do título e do motivo da pendência', readFileSync(join(L.base, 'atividades', subSlug, 'SPEC.md'), 'utf8').includes('Cabeçalho do projeto no feature1.txt') && readFileSync(join(L.base, 'atividades', subSlug, 'SPEC.md'), 'utf8').includes('feature1.txt:2'))
  ok('baixa no achado do final: não há mais achados em aberto; o espelho no atividade.json foi atualizado', L.ativ().achadosDoFinalAbertos === 0 && L.ativ().pendencias?.length === 2, regPend)
  const evp = L.eventos.find((e) => e.event === 'pendencias-registradas')
  ok('evento pendencias-registradas { quantas, registradas }', evp?.quantas === 1 && evp.registradas?.join() === subSlug, JSON.stringify(evp))
  ok('o REVIEW.md registra o que foi para pendência', (L.arquivo('REVIEW.md') ?? '').includes('registrar_pendencias'))

  const filaAberta = estado.listarAchados(L.pastaAtiva(), { soAbertos: true }).filter((a) => a.nivel === 'corrige' || a.nivel === 'bloqueia')
  // D5: a nota da QA foi superada pelo aprovado da rodada 2; sobra o a-1 do techlead.
  ok('a fila ainda tem [corrige] sem destino (a-1 do techlead; a nota da QA foi superada pelo aprovado, D5)', filaAberta.length >= 1 && filaAberta.some((a) => a.id === 'a-1') && !filaAberta.some((a) => a.origem === 'qa'), JSON.stringify(filaAberta.map((a) => a.id)))
  void filaAntes
  const filaBarra = await L.chamarCompleto('concluir_atividade', { resultado: 'versão na tela e na rota', consolidacao: 'nada a commitar neste teste' })
  ok('concluir_atividade recusa a FILA de achados [corrige] sem destino, listando os ids e os dois caminhos', filaBarra.erro && filaBarra.texto.includes('fila de achados') && filaBarra.texto.includes(filaAberta[0].id) && filaBarra.texto.includes('registrar_pendencias') && filaBarra.texto.includes('acrescentar_fase'), filaBarra.texto)
  const regPend2 = await L.chamar('registrar_pendencias', {
    pendencias: [{ titulo: 'Achados soltos do techlead e da QA', motivo: 'polimento e rodapé cortado, sem critério da SPEC dependendo disso', achados: filaAberta.map((a) => a.id), nivel: 'corrige', registrar: false }]
  })
  ok('registrar_pendencias registrar:false: só anotada (sem atividade nova) e os achados ganham destino', regPend2.includes('só anotada') && estado.lerPendencias(L.pastaAtiva()).valor[2].subAtividade === null && estado.listarAchados(L.pastaAtiva(), { soAbertos: true }).filter((a) => a.nivel === 'corrige' || a.nivel === 'bloqueia').length === 0, regPend2)
  ok('só uma atividade registrada foi criada (a da pendência registrar:true)', readdirSync(join(L.base, 'atividades')).length === 2)

  // O gate do merge: o remoto "azure" faz o merge passar pelo ok do Jean; sem branch, é o gate-conclusao (a vez é do Jean).
  git(L.proj, 'remote', 'add', 'origin', 'https://dev.azure.com.invalid/org/proj/_git/lab')
  L.gravarAtividade((a) => {
    a.custoPorPapelUsd = { arquiteta: 0.5, techlead: 0.2, qa: 0.1 }
    // 17/11: declarações do techlead (a mesma fase 3 e a 4 declararam o mesmo Dockerfile) — o cartão de conclusão e o aviso as mostram, uma vez só.
    a.semProvaExecutada = [
      { criterio: 'C9', porque: 'a prova é a sequência docker que o dev executa; o harness não roda docker', por: 'techlead', fase: 3, arquivo: 'Dockerfile' },
      { criterio: 'C9', porque: 'a prova é a sequência docker que o dev executa; o harness não roda docker', por: 'techlead', fase: 4, arquivo: 'Dockerfile' }
    ]
  })
  const ficha = {
    home: L.base,
    base: L.base,
    projeto: { apelido: 'lab-agentes', pasta: L.proj, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: (e) => L.eventos.push(e),
    perguntar: async (p) => {
      L.perguntas.push(p)
      estadosNaPergunta.push({ tipo: p.tipo, estado: L.ativ().estado })
      return respostasDoMerge.shift() ?? { texto: 'pode', aprovado: true }
    },
    avisar: (a) => L.avisos.push(a),
    papelAtual: () => ({ papel: 'arquiteta', momento: 'fechamento' }),
    integracoes: { politica: { deploy: 'autonomo', integracoes: { vercel: {} } }, ferramentasVercel: [], publicarBranch: false, caminhoContaEnv: join(L.base, 'conta.env') }
  }
  const estadosNaPergunta = []
  const respostasDoMerge = [{ texto: 'ainda não: confira o rodapé antes', aprovado: false }, { texto: 'pode fechar', aprovado: true }]
  const servidorComGate = criarFerramentasArquiteta(ficha)
  const concluirGate = async (args) => (await servidorComGate.instance._registeredTools.concluir_atividade.handler(args, {})).content[0].text
  // 14/11 (ponto 3, mudança 3): as respostas livres do Jean às perguntas desta atividade viraram comentários (cj-N); o fechamento os
  // cobra UMA vez, antes de qualquer cartão. A segunda chamada segue (o que ficou sem destino vai ao cartão do merge como "em aberto").
  const cobrado = await concluirGate({ resultado: 'versão na tela e na rota', consolidacao: 'nada a commitar neste teste', nao_confirmado: 'nada', roteiro_teste: 'abrir a tela inicial e ver as duas versões' })
  ok('(14/11) o fechamento cobra uma vez os comentários do Jean sem destino, antes de qualquer cartão', cobrado.includes('ainda não têm destino') && cobrado.includes('cj-1') && cobrado.includes('comentarios_atendidos') && estadosNaPergunta.length === 0 && !!L.ativ().comentariosCobradosEm, cobrado.slice(0, 400))
  const recusado = await concluirGate({ resultado: 'versão na tela e na rota', consolidacao: 'nada a commitar neste teste', nao_confirmado: 'nada', roteiro_teste: 'abrir a tela inicial e ver as duas versões' })
  ok('o gate abre com a atividade em "aguardando-merge" (a vez é do Jean)', estadosNaPergunta[0]?.tipo === 'gate-conclusao' && estadosNaPergunta[0].estado === 'aguardando-merge', JSON.stringify(estadosNaPergunta))
  ok('o Jean recusa: a atividade volta a "revisao" e continua aberta', recusado.includes('NÃO aprovou') && L.ativ().estado === 'revisao' && L.avisos.length === 0, `${L.ativ().estado} ${recusado}`)
  const fechada = await concluirGate({ resultado: 'versão na tela e na rota', consolidacao: 'nada a commitar neste teste', nao_confirmado: 'nada', roteiro_teste: 'abrir a tela inicial e ver as duas versões', documentacao: 'nada — porque o teste não muda regra de negócio' })
  ok('o Jean aprova: a atividade é concluída (segunda chamada do gate, de novo em "aguardando-merge")', estadosNaPergunta[1]?.estado === 'aguardando-merge' && fechada.includes('concluída'), fechada.slice(0, 400))
  const aviso = L.avisos.find((a) => a.tipo === 'concluida')
  ok('o aviso de conclusão leva pendencias (número) e as lista no texto', aviso?.pendencias === 3 && aviso.texto.includes('Pendências (3)') && aviso.texto.includes('Cabeçalho do projeto no feature1.txt') && aviso.texto.includes(subSlug), JSON.stringify(aviso)?.slice(0, 600))
  ok('a resposta da ferramenta lista as pendências (o boletim)', fechada.includes('Pendências registradas (3)') && fechada.includes('Renomear variável do testar.mjs'), fechada.slice(-700))
  // 17/11: o bloco "Critérios sem prova executada" também no cartão de conclusão sem merge e no aviso de conclusão (o Laboratório não tem cartão de merge).
  const cartaoDeConclusao = L.perguntas.find((p) => p.tipo === 'gate-conclusao')
  ok('o cartão de conclusão sem merge traz o bloco, com o arquivo e as duas fases juntas (uma linha só)', !!cartaoDeConclusao && cartaoDeConclusao.texto.includes('**Critérios sem prova executada**') && cartaoDeConclusao.texto.includes('- C9 · arquivo `Dockerfile` (fases 3 e 4) —') && cartaoDeConclusao.texto.split('Dockerfile').length === 2, cartaoDeConclusao?.texto.slice(-700))
  ok('o aviso de conclusão traz o mesmo bloco', aviso?.texto.includes('**Critérios sem prova executada**') && aviso.texto.includes('arquivo `Dockerfile` (fases 3 e 4)'), aviso?.texto.slice(-900))
  const custoFinal = L.eventos.find((e) => e.event === 'custo-final')
  ok('custo-final leva porPapel (o custo de condução por papel)', custoFinal?.porPapel?.arquiteta === 0.5 && custoFinal.porPapel.techlead === 0.2 && custoFinal.porPapel.qa === 0.1, JSON.stringify(custoFinal))
  const arquivada = join(L.base, 'backlog', slug)
  ok('a pasta foi para o backlog com pendencias.json e o histórico lista as pendências', existsSync(join(arquivada, 'pendencias.json')) && readFileSync(join(arquivada, 'historico.md'), 'utf8').includes('**Pendências (3):**'))
  ok('o boletim da atividade chegou ao aviso (pronto/doPlano)', !!aviso?.boletim?.pronto && aviso.boletim.doPlano.includes('3 fase(s) aprovada(s)'), JSON.stringify(aviso?.boletim))
  const aindaAtiva = L.pastaAtiva()
  ok('a única que sobra viva é a registrada (nenhuma atividade ativa)', aindaAtiva === null || JSON.parse(readFileSync(join(aindaAtiva, 'atividade.json'), 'utf8')).estado === 'registrada')

  // =================================================================================================================
  console.log('\n(7) O papel nos eventos, as listas por papel, as descrições e as travas "1c confere"')
  // =================================================================================================================
  const sim = (p) => L.chamar('simular_guarda', { papel: 'executor', comando: 'git status' })
  const eventosAntes = L.eventos.length
  L.papel({ papel: 'qa' })
  await sim()
  const doQa = L.eventos.slice(eventosAntes).filter((e) => e.event === 'ferramenta-inicio')
  ok('o ator do evento segue opts.papelAtual (qa)', doQa.length >= 1 && doQa.every((e) => e.ator === 'qa'), JSON.stringify(doQa))
  L.papel({ papel: 'techlead' })
  const n2 = L.eventos.length
  await sim()
  ok('...e muda com o papel (techlead)', L.eventos.slice(n2).filter((e) => e.event === 'ferramenta-inicio').every((e) => e.ator === 'techlead'))
  const semPapel = criarFerramentasArquiteta({ ...ficha, integracoes: undefined, papelAtual: undefined, emitir: (e) => L.eventos.push(e) })
  const n3 = L.eventos.length
  await semPapel.instance._registeredTools.simular_guarda.handler({ papel: 'executor', comando: 'git status' }, {})
  ok('sem opts.papelAtual (ponte antiga): o ator é "arquiteta", como sempre foi', L.eventos.slice(n3).filter((e) => e.event === 'ferramenta-inicio').every((e) => e.ator === 'arquiteta'))

  const registradas = new Set(Object.keys(L.servidor.instance._registeredTools))
  for (const [chave, lista] of Object.entries(papeis.FERRAMENTAS_POR_PAPEL)) {
    const faltam = lista.filter((n) => n !== papeis.MARCADOR_INTEGRACOES && !registradas.has(n))
    ok(`FERRAMENTAS_POR_PAPEL["${chave}"]: toda ferramenta listada existe no servidor`, faltam.length === 0, `faltam: ${faltam.join(', ')}`)
  }
  const novas = ['julgar_fase', 'registrar_achado', 'pedir_triagem', 'responder_triagem', 'entregar_para_qa', 'entregar_veredito_qa', 'chamar_api', 'registrar_pendencias']
  ok('as oito ferramentas novas estão registradas', novas.every((n) => registradas.has(n)), novas.filter((n) => !registradas.has(n)).join(', '))
  const desc = (n) => L.servidor.instance._registeredTools[n].description
  // Item E da rodada 0 (28/10): o teto do veredito subiu de 200 para 300 (o techlead em Haiku estourou 200 três vezes).
  ok('julgar_fase: teto de 400, terceira falha → pedir_triagem, "não aprova sem ter olhado"', desc('julgar_fase').includes('400') && desc('julgar_fase').includes('TERCEIRA falha') && desc('julgar_fase').includes('pedir_triagem') && desc('julgar_fase').includes('ja_existia'))
  ok('pedir_triagem: uma por vez, nunca o Jean, teto de 600', desc('pedir_triagem').includes('uma por vez') && desc('pedir_triagem').includes('NUNCA fala com o Jean') && desc('pedir_triagem').includes('600'))
  ok('responder_triagem: as três saídas, "jean" só depois de perguntar_ao_jean', desc('responder_triagem').includes('perguntar_ao_jean') && desc('responder_triagem').includes('pendencia') && desc('responder_triagem').includes('800'))
  ok('entregar_veredito_qa: passou com prova, não aprova parcialmente, duas rodadas', desc('entregar_veredito_qa').includes('Passou SEM prova é recusado') && desc('entregar_veredito_qa').includes('parcialmente') && desc('entregar_veredito_qa').includes('duas rodadas'))
  ok('chamar_api: só hosts da ficha, máscara, 4000 caracteres, 30 s', desc('chamar_api').includes('navegador.json') && desc('chamar_api').includes('mascarad') && desc('chamar_api').includes('4000') && desc('chamar_api').includes('30 s'))
  ok('registrar_pendencias: lote, registrar:true cria atividade, só no fechamento', desc('registrar_pendencias').includes('registrar: true') && desc('registrar_pendencias').includes('FECHAMENTO') && desc('registrar_pendencias').includes('Tudo ou nada'))
  ok('as existentes ganharam o parágrafo do G.29: definir_fases (plano.json/QA), acrescentar_fase (origem review), executar_fase (pacote), aprovar_spec (criterios_prova)',
    desc('definir_fases').includes('plano.json') && desc('acrescentar_fase').includes('origem') && desc('executar_fase').includes('fases/fase-N.diff') && desc('aprovar_spec').includes('criterios_prova') && desc('concluir_atividade').includes('aguardando-merge') && desc('revisar_mudanca').includes('qa.json'))
  ok('...e o texto de antes continua lá (as frases que outros testes conferem)', desc('executar_fase').includes('RODA o comando de teste da fase') && desc('acrescentar_fase').includes('ACRESCENTA fase(s)') && desc('definir_fases').includes('Grava o PLANO'))
  ok('G.29 melhorias por agente, bloco 1: as descrições dizem padroes (definir_fases, acrescentar_fase), a verificação do harness (executar_fase) e as duas cobranças (julgar_fase)',
    desc('definir_fases').includes('padroes') && desc('definir_fases').includes('OBRIGATÓRIO') && desc('definir_fases').includes('nenhum: <porquê>') && desc('acrescentar_fase').includes('padroes') && desc('executar_fase').includes('comandosDeVerificacao') && desc('executar_fase').includes('verificacao-da-fase') && desc('julgar_fase').includes('padroes_conferidos') && desc('julgar_fase').includes('já falhava antes'))
  const aceita = (nome, v) => rt0[nome].inputSchema.safeParse(v).success
  const rt0 = L.servidor.instance._registeredTools
  ok('os schemas aceitam o campo novo: padroes_conferidos em julgar_fase e padroes por fase em definir_fases e acrescentar_fase',
    aceita('julgar_fase', { numero: 1, passou: true, diff_lido: true, veredito: 'v', padroes_conferidos: true }) &&
      aceita('definir_fases', { fases: [fase(1, { padroes: ['x: y'] })], ...PLANO_BASE }) &&
      aceita('acrescentar_fase', { fases: [{ nome: 'ab', instrucao: 'x'.repeat(20), teste: 'y'.repeat(20), depende: [], padroes: ['x: y'] }], motivo: 'm'.repeat(20) }))
  ok('descricoes.ts: os tetos das descrições são os do handler (veredito 400 desde a noite de 28/10)', descricoes.TETOS_DOS_AGENTES.veredito === 400 && descricoes.TETOS_DOS_AGENTES.motivoDaTriagem === 600 && descricoes.TETOS_DOS_AGENTES.corpoDaApi === 4000)

  // "1c confere": as três travas que a tabela de regras pediu para conferir no código.
  const rt = L.servidor.instance._registeredTools
  const schemaExec = rt.executar_fase.inputSchema
  const parse = (v) => (schemaExec?.safeParse ? schemaExec.safeParse(v) : schemaExec?.['~standard']?.validate?.(v))
  const fable = parse({ numero: 1, modelo: 'claude-fable-5' })
  const sonnet = parse({ numero: 1, modelo: 'claude-sonnet-5-5' })
  ok('Fable não é opção de fase: o schema de executar_fase recusa e lista os modelos aceitos', fable && fable.success === false && JSON.stringify(fable.error?.issues ?? fable.error).includes('claude-haiku-5-5') && sonnet?.success === true, JSON.stringify(fable?.error?.issues ?? fable).slice(0, 300))
} catch (err) {
  falhas++
  console.log(`  ✗ o teste quebrou: ${err?.stack ?? err}`)
}

// consolidar com arquivo ignorado: o laboratório principal já fechou a atividade, então abre uma nova e curta.
{
  const L3 = await laboratorio()
  try {
    L3.papel({ papel: 'arquiteta' })
    await L3.chamar('iniciar_atividade', { titulo: 'Consolidar ignorado', objetivo: 'provar que o arquivo ignorado não entra num commit', tipo: 'investigacao', porte: 'pequeno' })
    // `consolidar` recusa a branch protegida (master/develop/base); este laboratório está em `main`, que não é nenhuma delas.
    writeFileSync(join(L3.proj, 'ignorado.log'), 'lixo\n', 'utf8')
    const consolidar = await L3.chamar('consolidar', { mensagem: 'chore: tentar commitar um ignorado', arquivos: ['ignorado.log'] })
    ok('"1c confere" consolidar: arquivo ignorado pelo git é recusado ("sem mudança pendente"), nunca com git add -f', consolidar.includes('sem mudança pendente em ignorado.log') && git(L3.proj, 'log', '--oneline').split('\n').length === 1, consolidar)
    ok('...e nada foi commitado nem adicionado', git(L3.proj, 'status', '--porcelain', '--ignored').includes('!! ignorado.log') && !git(L3.proj, 'ls-files').includes('ignorado.log'))
    // iniciar_atividade da PO num caminho sem PO (porte pequeno): a ferramenta diz que é da arquiteta.
  } finally {
    L3.limpar()
  }
}
{
  const L4 = await laboratorio()
  try {
    L4.papel({ papel: 'po' })
    const semPo = await L4.chamar('iniciar_atividade', { titulo: 'Ajuste pequeno', objetivo: 'ajustar um texto num arquivo só', tipo: 'desenvolvimento', porte: 'pequeno' })
    ok('iniciar_atividade da PO num caminho SEM PO (desenvolvimento pequeno): "este caminho é da arquiteta" e encerrar o turno', semPo.includes('Este caminho é da ARQUITETA') && semPo.includes('ENCERRE'), semPo)
    ok('...a atividade foi aberta mesmo assim e não tem PO', L4.ativ().comPo === false && L4.ativ().estado === 'spec')
    ok('...a PO não escreve o spec.json: o caminho sem PO é da Arquiteta (SPEC e plano num ok só)', L4.arquivo('spec.json') === null)
    const desc = L4.servidor.instance._registeredTools.iniciar_atividade.description
    ok('a descrição de iniciar_atividade diz o caminho sem PO', desc.includes('SEM PO') && desc.includes('caminho da ARQUITETA'))
  } finally {
    L4.limpar()
  }
}

// --- fases em paralelo ----------------------------------------------------------------------------------------------
console.log('\n(9) Fases em paralelo (techlead): o pacote por fase e a seção situacional do techlead; SPEC e plano num ok só')
{
  const L5 = await laboratorio({ situacionais: { 'techlead:paralela': 'SEÇÃO-DO-TECHLEAD-EM-PARALELO', 'arquiteta:paralela': 'SEÇÃO-DA-ARQUITETA-EM-PARALELO' } })
  try {
    L5.papel({ papel: 'arquiteta' })
    // FLUXO-V3 §3: três fases de código passam do teto do porte pequeno (2); verificação dispensa a PO em qualquer porte.
    await L5.chamar('iniciar_atividade', { titulo: 'Paralelas', objetivo: 'rodar duas fases independentes juntas', tipo: 'verificacao', porte: 'medio' })
    await L5.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nrodar duas fases juntas\n\n### Como saber que ficou certo\n\n- C1: quando as duas fases rodam, os dois arquivos existem\n' })
    const semPo = await L5.chamar('definir_fases', { fases: [fase(1, { atende: ['C1'] }), fase(2, { atende: ['C1'] }), fase(3, { atende: ['C1'], depende: [1, 2] })], teste_final: 'os dois arquivos existem na árvore do projeto', criterios_aceite: 'as duas fases juntas entregam os dois arquivos', spec_trivial: true })
    ok('sem PO (verificação, pequeno): SPEC trivial e plano num ok só; QA não exigida, com o motivo escrito', semPo.includes('QA: não exigida') && semPo.includes('sem spec.json'), semPo)
    await L5.chamar('aprovar_plano', { resumo: 'Três fases: duas independentes e uma que junta as duas. Cada uma entrega um arquivo.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    ok('o ok único leva a atividade a "executando" (sem passar por "plano": não há PO)', L5.ativ().estado === 'executando' && L5.ativ().comPo === false, L5.ativ().estado)
    const specFundida = estado.validarSpec(L5.json('spec.json'))
    ok('a SPEC que foi junto no gate do plano também vira spec.json, tudo "codigo" (não há PO para dizer provaPor)', specFundida.ok && specFundida.valor.criterios.every((c) => c.provaPor === 'codigo'), JSON.stringify(specFundida))
    ok('plano.json: qa não exigida, com motivo', estado.validarPlano(L5.json('plano.json')).valor?.qa.exigida === false && !!L5.json('plano.json').qa.motivo)
    L5.papel({ papel: 'techlead' })
    const juntas = await L5.chamar('executar_fases', { numeros: [1, 2] })
    ok('executar_fases (techlead): o pacote de CADA fase, com o diff dela', juntas.includes('Pacote da fase 1') && juntas.includes('Pacote da fase 2') && (L5.arquivo('fases/fase-1.diff') ?? '').includes('feature1.txt') && (L5.arquivo('fases/fase-2.diff') ?? '').includes('feature2.txt'), juntas)
    ok('...o snapshot de uma fase paralela é o DELA (a fase 1 não tem o arquivo da 2)', !(L5.arquivo('fases/fase-1.diff') ?? '').includes('feature2.txt'))
    ok('...e grava o resumo de cada uma', (L5.arquivo('fases/fase-1.resumo.md') ?? '').includes('Fiz a fase 1') && (L5.arquivo('fases/fase-2.resumo.md') ?? '').includes('Fiz a fase 2'))
    ok('a seção situacional é a do TECHLEAD (techlead:paralela), não a da arquiteta', juntas.includes('SEÇÃO-DO-TECHLEAD-EM-PARALELO') && !juntas.includes('SEÇÃO-DA-ARQUITETA-EM-PARALELO'), juntas.slice(-300))
    const j1 = await L5.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt fundido' })
    const j2 = await L5.chamar('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature2.txt fundido' })
    ok('as duas fases paralelas fecham com julgar_fase SEM observar_projeto (o pacote conta para cada uma)', j1.includes('fase concluída') && j2.includes('fase concluída'), j1 + j2)
    const cedo5 = await L5.chamarCompleto('entregar_para_qa')
    ok('entregar_para_qa com a fase 3 ainda pendente: recusa', cedo5.erro && cedo5.texto.includes('fase 3'), cedo5.texto)
    await L5.chamar('executar_fase', { numero: 3 })
    await L5.chamar('julgar_fase', { numero: 3, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature3.txt criado' })
    const entrega5 = await L5.chamar('entregar_para_qa')
    ok('plano sem QA: entregar_para_qa vai direto ao fechamento ("revisao"), dizendo o motivo', entrega5.includes('sem QA') && L5.ativ().estado === 'revisao' && L5.ativ().agente === 'arquiteta', entrega5)
  } finally {
    L5.limpar()
  }
}

// --- G.29 melhorias por agente, bloco 1: padroes e a verificação mecânica -----------------------------------------------
console.log('\n(10) Padrões por fase e verificação mecânica do projeto (comandosDeVerificacao): o harness mede, julgar_fase cobra')
{
  const CMD_LINT = 'node verificar.mjs lint'
  const CMD_TIPOS = 'node verificar.mjs tipos'
  const LV = await laboratorio({}, { comandosDeVerificacao: [CMD_LINT, CMD_TIPOS] })
  try {
    LV.papel({ papel: 'arquiteta' })
    // FLUXO-V3 §3: três fases de código passam do teto do porte pequeno (2) e cabem no médio (3); a regra dos padroes é só de desenvolvimento.
    await LV.chamar('iniciar_atividade', { titulo: 'Verificação mecânica', objetivo: 'provar padrões e verificação do projeto por fase', tipo: 'desenvolvimento', porte: 'medio' })
    await LV.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar padrões e verificação do projeto por fase\n\n### Como saber que ficou certo\n\n- C1: quando uma fase passa, o harness mediu a verificação do projeto\n- C2: quando a verificação quebra por causa da fase, ela não fecha como ok\n' })
    const plano = await LV.chamar('definir_fases', {
      fases: [
        fase(1, { atende: ['C1'], instrucao: 'Criar o arquivo `feature1.txt` com o texto da fase 1 e o marcador CRIAR-MARCADOR:tipos; só eles.', padroes: [PADRAO_DO_LAB, 'como bin/tarefa.js faz com o comando prazo: caso de CLI em testar.mjs'] }),
        fase(2, { atende: ['C1'], padroes: ['nenhum: a fase só cria um arquivo de texto, sem convenção aplicável'] }),
        fase(3, { atende: ['C2'], padroes: [PADRAO_DO_LAB, 'docs/.IA/decisoes/0003-camadas.md: domínio sem I/O'] }),
        // documentação e ambiente dispensam os padroes (não seguem convenção de código)
        { nome: 'Registrar a decisão', instrucao: 'Escrever a decisão em docs/.IA/decisoes/0001-x.md', teste: 'abrir o arquivo e ver a decisão escrita', depende: [], documentacao: true },
        { nome: 'Provar em homologação', instrucao: 'Abrir a tela de homologação e conferir a versão com o Jean.', teste: 'o Jean confirma a versão na tela', depende: [3], tipo: 'ambiente' }
      ],
      ...PLANO_BASE,
      spec_trivial: true
    })
    ok('definir_fases: fase de documentação e fase de ambiente dispensam padroes (o plano com as duas passa)', plano.includes('plano') && LV.ativ().fases.length === 5 && LV.ativ().fases[3].padroes === undefined && LV.ativ().fases[4].padroes === undefined, plano)
    ok('...e "nenhum: <porquê>" ficou registrado no plano.json', estado.validarPlano(LV.json('plano.json')).valor?.fases[1].padroes?.join() === 'nenhum: a fase só cria um arquivo de texto, sem convenção aplicável', JSON.stringify(LV.json('plano.json').fases[1]))
    ok('...o PLAN.md mostra os padrões da fase 1 numa linha', (LV.arquivo('PLAN.md') ?? '').includes(`- padrões: ${PADRAO_DO_LAB} · como bin/tarefa.js faz com o comando prazo: caso de CLI em testar.mjs`), (LV.arquivo('PLAN.md') ?? '').slice(0, 900))
    await LV.chamar('aprovar_plano', { resumo: 'Cinco fases que provam os padrões e a verificação do projeto: dois arquivos de texto e uma fase com marcador.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    ok('o ok único leva a atividade a "executando"', LV.ativ().estado === 'executando', LV.ativ().estado)

    // acrescentar_fase também exige padroes (o repositório tem CLAUDE.md). Pela Arquiteta única (modo antigo, sem momento): a correção do
    // techlead tem limites próprios (seção 12) e a fase de documentação já não existe no fluxo com agentes (seção 14).
    LV.papel({ papel: 'arquiteta' })
    const acrSem = await LV.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Fase extra de código', instrucao: 'Criar o arquivo `extra.txt` com texto; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C1'] }], motivo: 'prova da recusa por falta de padroes, mesmo objetivo (C1)' })
    ok('acrescentar_fase de código sem padroes: recusa ("fase 6 sem padroes") e nada é acrescentado', acrSem.erro && acrSem.texto.includes('fase 6 sem padroes') && LV.ativ().fases.length === 5, acrSem.texto)
    const acrDoc = await LV.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Documentar a decisão', instrucao: 'Escrever a decisão em docs/.IA/decisoes/0002-y.md', teste: 'abrir o arquivo e ver a decisão', depende: [3], documentacao: true }], motivo: 'documentação dispensa padroes, mesmo objetivo (C1)' })
    ok('...mas fase de documentação acrescentada passa sem padroes', !acrDoc.erro && LV.ativ().fases.length === 6, acrDoc.texto)

    // ---- fase 1: a verificação quebra POR CAUSA da fase (falha NOVA) ----------------------------------------------------
    LV.papel({ papel: 'techlead' })
    const f1 = await LV.chamar('executar_fase', { numero: 1 })
    // 15/11 (1.2): a falha nova da verificação volta ao dev na mesma sessão (duas vezes aqui, o dev falso não conserta): o pedido da fase é o PRIMEIRO da fase 1.
    const pedido1 = LV.execucoes().find((e) => Number(e.n) === 1).pedido
    // Item 9 do PENDENCIAS-V2 (REIN 27/10, fase 2: o dev rodou sozinho os seis comandos do `npm run verificar` porque o pacote mandava): o
    // pedido diz "lint e format SÓ nos arquivos que você tocou; a verificação do projeto inteiro é do harness" e NÃO lista os comandos.
    ok('(9) o pedido do dev lista os DOIS padrões da fase e a regra da verificação: lint e format só no que tocou; a do projeto inteiro é do harness, depois dele — sem listar os comandos', pedido1.includes('Padrões do projeto que esta fase segue (confira antes de dizer pronto):') && pedido1.includes(`- ${PADRAO_DO_LAB}`) && pedido1.includes('- como bin/tarefa.js faz com o comando prazo: caso de CLI em testar.mjs') && pedido1.includes('Antes de dizer pronto, rode UMA vez cada checagem do projeto (rápidas)') && pedido1.includes('- `' + CMD_LINT + '`') && !pedido1.includes(CMD_TIPOS) && pedido1.includes('Suíte, build e testes de área são do harness') && !pedido1.includes('Verificação do projeto (rode antes'), pedido1)
    const base1 = LV.json('fases/verificacao-fase-1.antes.json')
    ok('a LINHA DE BASE foi gravada ANTES do dev (fases/verificacao-fase-1.antes.json: comando, código, últimas linhas)', base1.resultados.length === 2 && base1.resultados.every((r) => r.codigo === 0 && r.linhas.length >= 1) && base1.resultados[0].comando === CMD_LINT && base1.resultados[1].linhas.join('').includes('tipos: ok'), JSON.stringify(base1))
    // Item 1: a primeira fase do repositório MEDE a base (não há "depois" anterior); o "depois" grava a assinatura da árvore (`arvore`).
    ok('(1) a primeira fase do repositório mede a linha de base (sem "reaproveitado de"), e o evento diz antesReaproveitado: false', base1['reaproveitado de'] === undefined && LV.eventos.find((e) => e.event === 'verificacao-da-fase' && e.numero === 1)?.antesReaproveitado === false, JSON.stringify(LV.eventos.find((e) => e.event === 'verificacao-da-fase' && e.numero === 1)))
    ok('(1) o "depois" guarda a assinatura da árvore de trabalho (arvore: hash do git write-tree)', /^[0-9a-f]{40,64}$/.test(LV.json('fases/verificacao-fase-1.depois.json').arvore ?? ''), JSON.stringify(LV.json('fases/verificacao-fase-1.depois.json')).slice(0, 300))
    const depois1 = LV.json('fases/verificacao-fase-1.depois.json')
    ok('...e o "depois" em fases/verificacao-fase-1.depois.json: o typecheck falha (1) e as últimas linhas dizem o quê', depois1.resultados.find((r) => r.comando === CMD_TIPOS).codigo === 1 && depois1.resultados.find((r) => r.comando === CMD_TIPOS).linhas.join('\n').includes('FALHOU') && depois1.resultados.find((r) => r.comando === CMD_LINT).codigo === 0, JSON.stringify(depois1))
    ok('executar_fase devolve o bloco "Verificação do projeto" com o NOVO e as últimas linhas do que falhou de novo', f1.includes('**Verificação do projeto**') && f1.includes(`\`${CMD_LINT}\` → 0 (antes 0)`) && f1.includes(`\`${CMD_TIPOS}\` → 1 (antes 0, NOVO)`) && f1.includes('tipos: FALHOU') && f1.includes('julgar_fase não aceita passou: true'), f1)
    const evV = LV.eventos.find((e) => e.event === 'verificacao-da-fase' && e.numero === 1)
    ok('evento verificacao-da-fase { numero, resultados: [{ comando, codigo, antes, ms }] }', JSON.stringify(evV?.resultados?.map(({ ms, carga, ...r }) => r)) === JSON.stringify([{ comando: CMD_LINT, codigo: 0, antes: 0 }, { comando: CMD_TIPOS, codigo: 1, antes: 0 }]) && evV.resultados.every((r) => typeof r.ms === 'number'), JSON.stringify(evV))
    const v1 = LV.ativ().fases.find((f) => f.numero === 1).verificacao
    ok('a fase guarda verificacao: { nova_falha: true, resumo }', v1?.nova_falha === true && v1.resumo.includes('NOVO') && v1.novas?.[0]?.comando === CMD_TIPOS, JSON.stringify(v1))
    ok('o techlead recebe também o bloco dos padrões a conferir (padroes_conferidos)', f1.includes('Padrões desta fase') && f1.includes('padroes_conferidos'))
    const recusaNova = await LV.chamarCompleto('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; diff bate' })
    ok('julgar_fase passou:true com falha NOVA da verificação: recusa, dizendo o comando e o código, e o caminho (corrigir ou falhou)', recusaNova.erro && recusaNova.texto.includes('que passava antes da fase 1 falha agora') && recusaNova.texto.includes(`\`${CMD_TIPOS}\` → 1`) && recusaNova.texto.includes('mande o dev corrigir') && recusaNova.texto.includes('marque falhou') && LV.ativ().fases.find((f) => f.numero === 1).estado === 'em-curso', recusaNova.texto)
    // 28/11 (atividade de 25/11): a fase que quebra de propósito o que só outra fase conserta ficava presa entre duas regras, e a saída só apareceu na
    // terceira triagem. As três mensagens do caminho passam a dizê-la.
    ok('28/11: a recusa da verificação vermelha diz a saída da fase que quebra de propósito (fundir, pela triagem)', recusaNova.texto.includes('A saída é FUNDIR') && recusaNova.texto.includes('pedir_triagem (bloqueia: true)'), recusaNova.texto)
    const outraComAVermelha = await LV.chamarCompleto('executar_fase', { numero: 2 })
    ok(
      '28/11: executar_fase de outra fase do repositório com a 1 em curso e vermelha: a recusa diz que a 1 só fecha verde, e a saída',
      outraComAVermelha.erro && outraComAVermelha.texto.includes('ainda está rodando ou sem julgamento') && outraComAVermelha.texto.includes('A fase 1 está com a verificação do projeto vermelha e só fecha verde') && outraComAVermelha.texto.includes('A saída é FUNDIR') && LV.ativ().fases.find((f) => f.numero === 2).estado === 'pendente',
      outraComAVermelha.texto
    )
    {
      const presas = [{ numero: 2, estado: 'em-curso', verificacao: { nova_falha: true } }, { numero: 3, estado: 'pendente' }, { numero: 10, estado: 'pendente' }]
      const av = techleadMod.avisoDaFasePresaNoVermelho(presas, [10, 11])
      ok('28/11: responder_triagem que acrescenta fase com outra presa no vermelho avisa que elas não rodam, e o caminho (fundir, com substitui)', av.includes('a fase 2 segue em curso com a verificação do projeto vermelha') && av.includes('elas não vão rodar') && av.includes('fundir') && av.includes('`substitui`'), av)
      ok(
        '28/11: sem fase acrescentada, sem fase em curso vermelha, ou com a vermelha já julgada: nenhum aviso',
        techleadMod.avisoDaFasePresaNoVermelho(presas, []) === '' && techleadMod.avisoDaFasePresaNoVermelho([{ numero: 2, estado: 'em-curso', verificacao: { nova_falha: false } }], [3]) === '' && techleadMod.avisoDaFasePresaNoVermelho([{ numero: 2, estado: 'ok', verificacao: { nova_falha: true } }], [3]) === '' && techleadMod.avisoDaFasePresaNoVermelho([{ numero: 2, estado: 'em-curso' }], [3]) === ''
      )
    }
    const reprova1 = await LV.chamarCompleto('julgar_fase', { numero: 1, passou: false, veredito: 'o typecheck do projeto passou a falhar nesta fase' })
    ok('passou:false continua LIVRE com a verificação vermelha (abre a tentativa 2)', !reprova1.erro && reprova1.texto.includes('tentativa 2') && LV.ativ().fases.find((f) => f.numero === 1).tentativa === 2, reprova1.texto)
    // tentativa 2: o dev recebe um complemento e remove o marcador. A base desta tentativa já nasce com o defeito da anterior dentro,
    // e mesmo assim o typecheck conta como "passava" (a base da tentativa 1) — senão a falha criada pela fase viraria "já falhava".
    const f1b = await LV.chamar('executar_fase', { numero: 1, instrucao: 'Corrigir: o typecheck do projeto falha por causa desta fase. REMOVER-MARCADOR:tipos; não mude mais nada.' })
    const base1b = LV.json('fases/verificacao-fase-1.antes.json')
    ok('tentativa 2: a base mantém o que PASSAVA na tentativa 1 (tipos 0, tentativa 1) mesmo com o defeito já dentro da árvore', base1b.tentativa === 2 && base1b.resultados.find((r) => r.comando === CMD_TIPOS).codigo === 0 && base1b.resultados.find((r) => r.comando === CMD_TIPOS).tentativa === 1, JSON.stringify(base1b))
    ok('...e depois do conserto o bloco mostra tudo verde, sem NOVO', f1b.includes(`\`${CMD_TIPOS}\` → 0 (antes 0)`) && !f1b.includes('NOVO') && LV.ativ().fases.find((f) => f.numero === 1).verificacao?.nova_falha === false, f1b)
    const semConferir = await LV.chamarCompleto('julgar_fase', { numero: 1, passou: true, diff_lido: true, veredito: 'node testar.mjs saiu 0; verificação verde' })
    ok('com a verificação verde, falta só declarar os padroes: sem padroes_conferidos recusa (a verificação não substitui a conferência do diff)', semConferir.erro && semConferir.texto.includes('padroes_conferidos') && semConferir.texto.includes('como bin/tarefa.js faz com o comando prazo'), semConferir.texto)
    const fecha1 = await LV.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; lint e tipos verdes; diff segue os dois padrões' })
    ok('padroes_conferidos: true + verificação verde: a fase 1 fecha', fecha1.includes('fase concluída') && LV.ativ().fases.find((f) => f.numero === 1).estado === 'ok', fecha1)

    // ---- fase 2: a falha JÁ EXISTIA antes da fase (não é dela) ------------------------------------------------------------
    writeFileSync(join(LV.proj, 'falha-lint.marker'), 'o lint já falhava antes de qualquer fase\n', 'utf8')
    const f2 = await LV.chamar('executar_fase', { numero: 2 })
    const pedido2 = LV.execucoes().at(-1).pedido
    ok('fase com "nenhum: <porquê>": o pedido NÃO traz o bloco de padrões (só a regra da verificação)', !pedido2.includes('Padrões do projeto que esta fase segue') && pedido2.includes('Antes de dizer pronto, rode UMA vez cada checagem do projeto'), pedido2.slice(0, 600))
    // Item 1: o marcador foi escrito FORA da fase depois do "depois" da fase 1 — a árvore mudou, então a base da fase 2 é MEDIDA de novo.
    const base2 = LV.json('fases/verificacao-fase-2.antes.json')
    ok('(1) algo mudou no repositório fora da fase (o marcador): a fase 2 mede a base de novo (sem "reaproveitado de"; o lint já sai 1 na base; antesReaproveitado: false)', base2['reaproveitado de'] === undefined && base2.resultados.find((r) => r.comando === CMD_LINT).codigo === 1 && LV.eventos.find((e) => e.event === 'verificacao-da-fase' && e.numero === 2)?.antesReaproveitado === false, JSON.stringify(base2))
    ok('...nem o pacote do techlead pede padroes_conferidos (não há padrão de fato a conferir)', !f2.includes('Padrões desta fase'), f2.slice(-700))
    ok('falha que JÁ existia: o bloco diz "já falhava" (não NOVO) e a fase guarda nova_falha:false com a lista das antigas', f2.includes(`\`${CMD_LINT}\` → 1 (antes 1, já falhava)`) && !f2.includes('NOVO') && f2.includes('já falhava antes da fase') && LV.ativ().fases.find((f) => f.numero === 2).verificacao?.nova_falha === false && LV.ativ().fases.find((f) => f.numero === 2).verificacao?.antigas?.[0]?.comando === CMD_LINT, f2)
    // 20/11: ensaio de API que não rodou por AMBIENTE não é falha nova (o techlead ficava sem saída): julgar_fase aceita e diz o que fazer.
    LV.gravarAtividade((x) => {
      const v = x.fases.find((f) => f.numero === 2).verificacao
      x.fases.find((f) => f.numero === 2).verificacao = { ...v, ensaio_ambiente: 'o ambiente não subiu: composer install falhou' }
    })
    const fecha2 = await LV.chamar('julgar_fase', { numero: 2, passou: true, diff_lido: true, veredito: 'node testar.mjs saiu 0; o lint já falhava antes (não é desta fase)' })
    ok('(20/11) ensaio_ambiente na fase: julgar_fase passou:true ACEITA e diz "não rodou por ambiente", o motivo e o que fazer (a QA ou pendência)', fecha2.includes('fase concluída') && fecha2.includes('Ensaio de API: não rodou por ambiente (o ambiente não subiu: composer install falhou)') && fecha2.includes('fica para a QA'), fecha2)
    ok('julgar_fase passou:true ACEITA e AVISA ("já falhava antes da fase — não é desta fase"); "nenhum: …" não pede padroes_conferidos', fecha2.includes('fase concluída') && fecha2.includes('já falhava antes da fase') && fecha2.includes('não é desta fase') && LV.ativ().fases.find((f) => f.numero === 2).estado === 'ok', fecha2)

    // ---- fase 3 pelo MODO ANTIGO (a Arquiteta conduz tudo): o dev recebe o bloco e o resultado traz a verificação -----------------
    // Item 1 (REIN 27/10: ~12 min de verificação do Web, antes e depois de cada fase): NADA mudou no repositório desde o "depois" da
    // fase 2 (o marcador continua lá), então o "antes" da fase 3 é aquele "depois", reaproveitado — os comandos não rodam de novo.
    LV.papel({ papel: 'arquiteta' })
    const f3 = await LV.chamar('executar_fase', { numero: 3 })
    const pedido3 = LV.execucoes().at(-1).pedido
    ok('modo antigo (Arquiteta única): o pedido do dev também leva os padrões e a regra da verificação', pedido3.includes('Padrões do projeto que esta fase segue') && pedido3.includes('- docs/.IA/decisoes/0003-camadas.md: domínio sem I/O') && pedido3.includes('Antes de dizer pronto, rode UMA vez cada checagem do projeto') && !pedido3.includes('Status da atividade'), pedido3)
    ok('...e a verificação roda e volta no resultado, sem o bloco de padrões do techlead', f3.includes('**Verificação do projeto**') && f3.includes(`\`${CMD_TIPOS}\` → 0 (antes 0)`) && !f3.includes('Padrões desta fase') && f3.includes('marcar_fase'), f3.slice(-900))
    const base3 = LV.json('fases/verificacao-fase-3.antes.json')
    const evV3 = LV.eventos.find((e) => e.event === 'verificacao-da-fase' && e.numero === 3)
    ok('(1) nada mudou desde o "depois" da fase 2: o "antes" da fase 3 é REAPROVEITADO ("reaproveitado de": "fase 2" no antes.json; os resultados são os do depois da 2: lint 1, tipos 0)', base3['reaproveitado de'] === 'fase 2' && base3.resultados.find((r) => r.comando === CMD_LINT).codigo === 1 && base3.resultados.find((r) => r.comando === CMD_TIPOS).codigo === 0, JSON.stringify(base3))
    ok('(1) ...o evento verificacao-da-fase da fase 3 diz antesReaproveitado: true, e o bloco diz de qual fase veio', evV3?.antesReaproveitado === true && evV3.resultados.find((r) => r.comando === CMD_TIPOS).antes === 0 && f3.includes('reaproveitado: nada mudou no repositório desde então'), JSON.stringify(evV3))
    ok('(1) o lint que já falhava (reaproveitado da base) segue "já falhava", não NOVO', f3.includes(`\`${CMD_LINT}\` → 1 (antes 1, já falhava)`) && !f3.includes('NOVO'), f3.slice(-900))
    rmSync(join(LV.proj, 'falha-lint.marker'), { force: true })

    // ---- fases de documentação não rodam a verificação do código -----------------------------------------------------------
    LV.papel({ papel: 'techlead' })
    const f4 = await LV.chamar('executar_fase', { numero: 4 })
    ok('fase de documentação NÃO roda a verificação do código (sem base, sem bloco, sem a linha no pedido) e não leva padroes', !existsSync(join(LV.pastaAtiva(), 'fases', 'verificacao-fase-4.antes.json')) && !f4.includes('**Verificação do projeto**') && !LV.execucoes().at(-1).pedido.includes('Verificação do projeto') && LV.ativ().fases[3].padroes === undefined, f4.slice(-500))
  } finally {
    LV.limpar()
  }
}

console.log('\n(11) Fases em paralelo: padrões no pedido e verificação na worktree de cada fase')
{
  const CMD_TIPOS = 'node verificar.mjs tipos'
  const LP = await laboratorio({}, { comandosDeVerificacao: [CMD_TIPOS] })
  try {
    LP.papel({ papel: 'arquiteta' })
    await LP.chamar('iniciar_atividade', { titulo: 'Paralelas com verificação', objetivo: 'duas fases juntas, uma quebra a verificação', tipo: 'desenvolvimento', porte: 'pequeno' })
    await LP.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nduas fases juntas, uma quebra a verificação\n\n### Como saber que ficou certo\n\n- C1: quando as duas fases rodam juntas, cada uma tem a verificação medida na sua worktree\n' })
    await LP.chamar('definir_fases', {
      fases: [fase(1, { atende: ['C1'], padroes: ['CLAUDE.md: um arquivo por fase, com o texto da fase'] }), fase(2, { atende: ['C1'], instrucao: 'Criar o arquivo `feature2.txt` com o texto da fase 2 e o marcador CRIAR-MARCADOR:tipos; só eles.', padroes: ['nenhum: prova da verificação na worktree'] })],
      teste_final: 'os dois arquivos existem na árvore do projeto', criterios_aceite: 'as duas fases juntas entregam os dois arquivos', escopo_de_teste: 'node testar.mjs, só', spec_trivial: true
    })
    await LP.chamar('aprovar_plano', { resumo: 'Duas fases independentes: cada uma entrega um arquivo, e a segunda quebra a verificação.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    LP.papel({ papel: 'techlead' })
    const juntas = await LP.chamar('executar_fases', { numeros: [1, 2] })
    // 15/11 (1.2): a falha nova da fase 2 volta ao dev dela (resume) — os pedidos das fases são os das PRIMEIRAS execuções
    const pedidosDasFases = LP.execucoes().filter((e) => e.resume === '').slice(-2)
    const pedidoPar1 = pedidosDasFases.find((e) => e.n === '1')?.pedido ?? ''
    const pedidoPar2 = pedidosDasFases.find((e) => e.n === '2')?.pedido ?? ''
    ok('fase paralela: o pedido de cada dev leva os padrões (a que tem) e a regra da verificação (item 9)', pedidoPar1.includes('Padrões do projeto que esta fase segue') && pedidoPar1.includes('Antes de dizer pronto: lint e format SÓ nos arquivos que você tocou') && !pedidoPar2.includes('Padrões do projeto que esta fase segue') && pedidoPar2.includes('Antes de dizer pronto: lint e format SÓ nos arquivos que você tocou'), `${pedidoPar1}\n----\n${pedidoPar2}`)
    ok('(1) em paralelo (worktree) a base continua MEDIDA: os eventos dizem antesReaproveitado: false', LP.eventos.filter((e) => e.event === 'verificacao-da-fase').every((e) => e.antesReaproveitado === false))
    ok('(10)(19) a fase paralela também leva o prefixo do repositório no system prompt e grava prompts/dev-fase-N-t1.md', pedidosDasFases.every((e) => e.sistema.includes('## Padrões deste repositório (CLAUDE.md)')) && (LP.arquivo('prompts/dev-fase-1-t1.md') ?? '').includes('## Pedido') && (LP.arquivo('prompts/dev-fase-2-t1.md') ?? '').includes('CRIAR-MARCADOR:tipos'), JSON.stringify(pedidosDasFases.map((e) => e.sistema.slice(0, 200))))
    ok('a verificação roda NA WORKTREE de cada fase: bases e "depois" gravados por fase', existsSync(join(LP.pastaAtiva(), 'fases', 'verificacao-fase-1.antes.json')) && existsSync(join(LP.pastaAtiva(), 'fases', 'verificacao-fase-2.depois.json')) && LP.json('fases/verificacao-fase-2.depois.json').resultados[0].codigo === 1 && LP.json('fases/verificacao-fase-1.depois.json').resultados[0].codigo === 0, juntas)
    ok('...o relato de cada fase traz o bloco: a 2 tem a falha NOVA, a 1 está verde', juntas.includes(`\`${CMD_TIPOS}\` → 1 (antes 0, NOVO)`) && juntas.includes(`\`${CMD_TIPOS}\` → 0 (antes 0)`), juntas)
    ok('...as fases guardam verificacao e os eventos saem por fase', LP.ativ().fases[0].verificacao?.nova_falha === false && LP.ativ().fases[1].verificacao?.nova_falha === true && [...new Set(LP.eventos.filter((e) => e.event === 'verificacao-da-fase').map((e) => e.numero))].sort().join() === '1,2')
    ok('o pacote paralelo do techlead lista os padrões da fase 1 (a 2 é "nenhum")', juntas.includes('Padrões desta fase') && juntas.includes('padroes_conferidos'))
    const par2 = await LP.chamarCompleto('julgar_fase', { numero: 2, passou: true, diff_lido: true, veredito: 'node testar.mjs saiu 0; feature2.txt fundido' })
    ok('julgar_fase passou:true da fase paralela com falha NOVA: recusa', par2.erro && par2.texto.includes('que passava antes da fase 2 falha agora'), par2.texto)
    const par1 = await LP.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt fundido' })
    ok('...e a fase paralela verde fecha com padroes_conferidos', par1.includes('fase concluída'), par1)
  } finally {
    LP.limpar()
  }
}

console.log('\n(11b) 17/11 (Laboratório): a junção das fases paralelas traz o que o dev COMMITOU, e julgar_fase não aceita "passou" de fase que a plataforma disse não ter entregado')
{
  const LJ = await laboratorio()
  try {
    LJ.papel({ papel: 'arquiteta' })
    await LJ.chamar('iniciar_atividade', { titulo: 'Junção com commit do dev', objetivo: 'provar a junção das paralelas quando o dev commita na worktree', tipo: 'desenvolvimento', porte: 'grande' })
    await LJ.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar a junção das paralelas quando o dev commita na worktree\n\n### Como saber que ficou certo\n\n- C1: o que o dev commitou na worktree chega à branch da atividade\n' })
    await LJ.chamar('definir_fases', {
      fases: [
        fase(1, { atende: ['C1'], instrucao: 'COMMITAR-FASE: criar o arquivo `feature1.txt` com o texto da fase 1; só ele.' }),
        fase(2, { atende: ['C1'] }),
        fase(3, { atende: ['C1'], instrucao: 'SEM-ESCREVER: não mudar nada; a fase 3 não entrega.' }),
        fase(4, { atende: ['C1'], instrucao: 'COMMITAR-FASE SOBRA-SOLTA: criar o arquivo `feature4.txt` com o texto da fase 4; só ele.' }),
        fase(5, { atende: ['C1'], instrucao: 'SEM-ESCREVER: só rodar o comando e medir; a fase 5 é de medição.' })
      ],
      ...PLANO_BASE, spec_trivial: true
    })
    await LJ.chamar('aprovar_plano', { resumo: 'Cinco fases independentes: provam a junção das paralelas com commit do dev, mudança solta, nada e as duas juntas.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    LJ.gravarAtividade((a) => { a.fases.find((f) => f.numero === 5).medicao = true })
    LJ.papel({ papel: 'techlead' })
    const juntas = await LJ.chamar('executar_fases', { numeros: [1, 2, 3, 4, 5] })
    const ramo = (n) => git(LJ.proj, 'log', '--format=%s', '-n', '40')
    const log = ramo(0)
    ok('(1) dev que COMMITA na worktree: a fase 1 é fundida (não "NAO MUDOU NADA"), o commit dele chegou à branch e o arquivo está na árvore', juntas.includes('**Fase 1** — fundida') && log.includes('feat: fase 1 commitada pelo dev') && existsSync(join(LJ.proj, 'feature1.txt')), juntas)
    ok('(1) ...sem commit vazio por cima do trabalho dele (só o commit do dev e o merge dela)', !log.includes('fase 1 (paralela)'), log)
    ok('(1) ...e o diff da fase é gravado (fases/fase-1.diff cita feature1.txt)', (LJ.arquivo('fases/fase-1.diff') ?? '').includes('feature1.txt'), LJ.arquivo('fases/fase-1.diff') ?? '(sem diff)')
    ok('(1) dev que deixa mudança SOLTA: como sempre — commit da plataforma "fase 2 (paralela)", fundida, arquivo na árvore', juntas.includes('**Fase 2** — fundida') && log.includes('fase 2 (paralela)') && existsSync(join(LJ.proj, 'feature2.txt')), juntas)
    ok('(1) dev que NÃO muda nada: "NAO MUDOU NADA" como sempre, nada na árvore', juntas.includes('**Fase 3** — NAO MUDOU NADA') && !existsSync(join(LJ.proj, 'feature3.txt')) && !log.includes('fase 3 (paralela)'), juntas)
    ok('(1) dev que commita E deixa sobra: as duas coisas entram (o commit dele e o da plataforma com a sobra)', juntas.includes('**Fase 4** — fundida') && log.includes('feat: fase 4 commitada pelo dev') && log.includes('fase 4 (paralela)') && existsSync(join(LJ.proj, 'feature4.txt')) && existsSync(join(LJ.proj, 'sobra4.txt')), log)
    ok('(1) a árvore do projeto fica limpa e os eventos paralelo-fim saem sem conflito', git(LJ.proj, 'status', '--porcelain') === '' && LJ.eventos.some((e) => e.event === 'paralelo-fim' && e.fases.join() === '1,2,3,4,5' && e.conflitos.length === 0))

    // ---- (2) o marcador: só a fase que a junção disse que não entregou, e só ela --------------------------------------------
    const fs = () => LJ.ativ().fases
    ok('(2) a fase 3 ganha naoEntregou (com motivo); as fundidas não', !!fs().find((f) => f.numero === 3)?.naoEntregou?.motivo && [1, 2, 4].every((n) => !fs().find((f) => f.numero === n)?.naoEntregou), JSON.stringify(fs().map((f) => [f.numero, f.naoEntregou])))
    const aprova3 = await LJ.chamarCompleto('julgar_fase', { numero: 3, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'li os commits pelo hash; parece certo' })
    ok('(2) julgar_fase passou:true na fase com o marcador: RECUSA, dizendo que a plataforma não achou mudança dela e que é executar_fase de novo ou trazer o ramo mikoshi-fase-3', aprova3.erro && aprova3.texto.includes('a plataforma não achou mudança dela na branch') && aprova3.texto.includes('executar_fase 3') && aprova3.texto.includes('mikoshi-fase-3') && fs().find((f) => f.numero === 3).estado === 'em-curso', aprova3.texto)
    const reprova3 = await LJ.chamarCompleto('julgar_fase', { numero: 3, passou: false, veredito: 'a fase não entregou' })
    ok('(2) passou:false continua livre (a fase volta a pendente)', !reprova3.erro && fs().find((f) => f.numero === 3).estado === 'pendente', reprova3.texto)
    // fase de medição que não muda arquivo: a junção não grava o marcador e o julgamento é o de sempre
    ok('(2) fase de MEDIÇÃO sem mudança (a 5, no mesmo conjunto): "NAO MUDOU NADA" no relato, mas sem o marcador naoEntregou', juntas.includes('**Fase 5** — NAO MUDOU NADA') && !fs().find((f) => f.numero === 5).naoEntregou, JSON.stringify(fs().find((f) => f.numero === 5)))
    // ...e, mesmo se o marcador existisse (atividade gravada por outra versão), a medição não é recusada por ele.
    LJ.gravarAtividade((a) => { a.fases.find((f) => f.numero === 5).naoEntregou = { motivo: 'teste', em: new Date().toISOString() } })
    const medida = await LJ.chamarCompleto('julgar_fase', { numero: 5, passou: true, veredito: 'node testar.mjs saiu 0; 1 teste, 0 vermelhos' })
    ok('(2) julgar_fase passou:true de fase de medição não é recusada pelo marcador', !medida.texto.includes('a plataforma não achou mudança dela'), medida.texto)
    // ja_existia: a declaração de que não havia o que mudar também passa
    LJ.gravarAtividade((a) => { a.fases.find((f) => f.numero === 4).naoEntregou = { motivo: 'teste', em: new Date().toISOString() } })
    const jaExistia = await LJ.chamarCompleto('julgar_fase', { numero: 4, passou: true, ja_existia: true, veredito: 'node testar.mjs saiu 0; já estava pronto' })
    ok('(2) ja_existia:true também não é recusado pelo marcador', !jaExistia.texto.includes('a plataforma não achou mudança dela'), jaExistia.texto)
    // As outras fases do conjunto fecham antes (duas fases em curso na mesma pasta se misturam: regra de sempre de executar_fase).
    const aprova1 = await LJ.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt fundido' })
    ok('(2) a fase fundida com commit do dev fecha normalmente', aprova1.includes('fase concluída'), aprova1)
    await LJ.chamar('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature2.txt fundido' })

    // ---- a fase 3 roda de novo, entrega, e o marcador cai --------------------------------------------------------------------
    await LJ.chamar('executar_fase', { numero: 3, instrucao: 'Criar o arquivo `feature3.txt` com o texto da fase 3; só ele, nada mais.' })
    ok('(2) rodar de novo derruba o marcador', !fs().find((f) => f.numero === 3).naoEntregou && existsSync(join(LJ.proj, 'feature3.txt')))
    const aprova3b = await LJ.chamar('julgar_fase', { numero: 3, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature3.txt criado' })
    ok('(2) depois de rodar de novo e entregar, passou:true é aceito', aprova3b.includes('fase concluída'), aprova3b)
  } finally {
    LJ.limpar()
  }
}

console.log('\n(11c) 17/11 (Laboratório): a rodada de correção do review só conta fase acrescentada DEPOIS do review final')
{
  const LR = await laboratorio()
  try {
    LR.papel({ papel: 'arquiteta' })
    await LR.chamar('iniciar_atividade', { titulo: 'Rodada do review', objetivo: 'provar que a fase de review acrescentada antes do review final não gasta a rodada', tipo: 'desenvolvimento', porte: 'pequeno' })
    await LR.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar que a fase de review acrescentada antes do review final não gasta a rodada\n\n### Como saber que ficou certo\n\n- C1: o trabalho que ficou de fora do plano entra antes do review final\n' })
    await LR.chamar('definir_fases', { fases: [fase(1, { atende: ['C1'] })], ...PLANO_BASE, spec_trivial: true })
    await LR.chamar('aprovar_plano', { resumo: 'Uma fase: prova a conta da rodada de correção do review.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    LR.papel({ papel: 'techlead' })
    await LR.chamar('executar_fase', { numero: 1 })
    await LR.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt criado' })
    const fechamento = () => LR.papel({ papel: 'arquiteta', momento: 'fechamento' })
    const correcao = (n) => ({ fases: [{ nome: `Correção ${n}`, instrucao: `Criar o arquivo \`feature${n}.txt\` com o texto da fase ${n}; só ele, nada mais.`, teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C1'], padroes: [PADRAO_DO_LAB] }], motivo: `o que ficou de fora do plano (feature${n}.txt) entra como fase de review (C1)`, origem: 'review' })
    const fasesOk = (n) => LR.ativ().fases.find((f) => f.numero === n)
    const rodar = async (n) => {
      LR.papel({ papel: 'techlead' })
      await LR.chamar('executar_fase', { numero: n })
      await LR.chamar('julgar_fase', { numero: n, passou: true, diff_lido: true, padroes_conferidos: true, veredito: `node testar.mjs saiu 0; feature${n}.txt criado` })
    }

    // (a) no estado revisao ANTES do review final: a origem errada recusa (com a frase nova) e a de review é aceita, marcada como anterior
    LR.gravarAtividade((a) => { a.estado = 'revisao'; a.agente = 'arquiteta' })
    fechamento()
    const origemErrada = await LR.chamarCompleto('acrescentar_fase', { ...correcao(2), origem: 'triagem' })
    ok('(3) antes do review final, a recusa de origem continua e diz em uma frase que a fase aceita ali não gasta a rodada', origemErrada.erro && origemErrada.texto.includes('só pode ter origem "review"') && origemErrada.texto.includes('não gasta a rodada de correção'), origemErrada.texto)
    const antes = await LR.chamarCompleto('acrescentar_fase', correcao(2))
    ok('(3) fase de origem review acrescentada ANTES do review final: aceita e gravada com anteriorAoReview', !antes.erro && fasesOk(2)?.origem === 'review' && fasesOk(2)?.anteriorAoReview === true, antes.texto)
    ok('(3) ...e uma fase de plano ou acrescentada depois do review não leva a marca', fasesOk(1)?.anteriorAoReview === undefined)
    await rodar(2)

    // (b) o review final roda e acha algo; a fase 2 (ok, anterior ao review) NÃO gastou a rodada: a correção é aceita
    LR.gravarAtividade((a) => { a.estado = 'revisao'; a.primeiroReviewFinalEm = new Date().toISOString() })
    // atividade ANTIGA: sem o campo na fase 2, vale como sempre valeu (a fase de review ok gasta a rodada)
    LR.gravarAtividade((a) => { delete a.fases.find((f) => f.numero === 2).anteriorAoReview })
    fechamento()
    const antiga = await LR.chamarCompleto('acrescentar_fase', correcao(3))
    ok('(3) atividade antiga (fase de review ok sem o campo): a rodada conta como sempre — "uma rodada de correção por review" recusa', antiga.erro && antiga.texto.includes('uma rodada de correção por review; o resto é pendência') && LR.ativ().fases.length === 2, antiga.texto)
    LR.gravarAtividade((a) => { a.fases.find((f) => f.numero === 2).anteriorAoReview = true })
    const apos = await LR.chamarCompleto('acrescentar_fase', correcao(3))
    ok('(3) achado do review final depois de uma fase de review anterior a ele: a correção é ACEITA (a rodada não tinha sido gasta) e NÃO leva a marca', !apos.erro && LR.ativ().fases.length === 3 && fasesOk(3)?.anteriorAoReview === undefined && fasesOk(3)?.origem === 'review', apos.texto)
    ok('(3) ...e o final que tinha rodado deixa de valer (o resto do fluxo de correção, como sempre)', !!LR.ativ().reviewFinalInvalidado, JSON.stringify(LR.ativ().reviewFinalInvalidado))

    // (c) a fase acrescentada DEPOIS do review gasta a rodada, como hoje
    await rodar(3)
    LR.gravarAtividade((a) => { a.estado = 'revisao' })
    fechamento()
    const gasta = await LR.chamarCompleto('acrescentar_fase', correcao(4))
    ok('(3) fase de review acrescentada depois do review final e ok: gasta a rodada — a próxima é recusada', gasta.erro && gasta.texto.includes('uma rodada de correção por review; o resto é pendência') && LR.ativ().fases.length === 3, gasta.texto)
    // (d) a pergunta ao Jean usa a mesma conta (não oferece "corrigir" só depois de a rodada gasta)
    const pergunta = await LR.chamarCompleto('perguntar_ao_jean', { pergunta: 'O review deixou um achado de arquitetura. Como seguimos com ele agora?', opcoes: [{ rotulo: 'Corrigir agora', porque: 'abre mais uma fase de correção nesta atividade' }, { rotulo: 'Pendência', porque: 'fica para a próxima atividade' }], fraseParaOJean: 'O review achou um ponto de arquitetura; corrigimos agora ou deixamos como pendência?' })
    ok('(3) perguntar_ao_jean com a rodada gasta: "Corrigir agora" recusado, e sem cartão de merge a recusa não cita devolução', pergunta.erro && pergunta.texto.includes('Corrigir agora') && !/devolu|cartão de merge/i.test(pergunta.texto), pergunta.texto)
  } finally {
    LR.limpar()
  }
}

// --- G.29 melhorias por agente, bloco 1b: decisões 8 e 9 do Jean (27/10 à noite) -----------------------------------------
// Na atividade "Arquivar tarefas" (27/10) a fase 12 "README" ficou presa: a guarda recusou prosa de documento numa fase `so_comentario`,
// o techlead só conhecia a triagem, e duas triagens e 15 minutos depois ninguém fechava. Agora o techlead corrige o que é pequeno
// (origem techlead, limites medidos pela ferramenta) e documentação não é fase: é da Arquiteta, por `documentar`.
console.log('\n(12) Decisão 8: o techlead corrige com autonomia (origem techlead, limites medidos) e julgar_fase aponta as saídas')
console.log('(13) Decisão 9: documentar (subagente de documentação, sem fase), achado de documento do review, envelope de documentação')
{
  const LC = await laboratorio()
  try {
    LC.papel({ papel: 'arquiteta' })
    await LC.chamar('iniciar_atividade', { titulo: 'Correção do techlead', objetivo: 'provar a correção autônoma do techlead e o documentar', tipo: 'desenvolvimento', porte: 'pequeno' })
    await LC.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar a correção autônoma do techlead e o documentar\n\n### Como saber que ficou certo\n\n- C1: quando a fase 1 entrega, o arquivo dela existe\n- C2: quando a fase 2 entrega, o arquivo dela existe\n' })
    LC.papel({ papel: 'arquiteta', momento: 'plano' })
    await LC.chamar('definir_fases', { fases: [fase(1, { atende: ['C1'] }), fase(2, { atende: ['C2'], depende: [1] })], ...PLANO_BASE, spec_trivial: true })
    await LC.chamar('aprovar_plano', { resumo: 'Duas fases em cadeia: cada uma entrega um arquivo, para provar a correção autônoma do techlead.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    ok('(setup) plano aprovado: executando, duas fases aprovadas', LC.ativ().estado === 'executando' && LC.ativ().fases.length === 2, LC.ativ().estado)
    const perguntasDoSetup = LC.perguntas.length

    // ---- (b) julgar_fase passou:false aponta as saídas do techlead, ANTES da triagem ----------------------------------------
    LC.papel({ papel: 'techlead' })
    await LC.chamar('executar_fase', { numero: 1 })
    const reprova = await LC.chamar('julgar_fase', { numero: 1, passou: false, veredito: 'faltou o cabeçalho do projeto no feature1.txt' })
    ok('(b) julgar_fase passou:false cita as duas saídas sem triagem (executar_fase com instrucao; acrescentar_fase origem techlead, com os limites e o teto) e só depois pedir_triagem',
      reprova.includes('executar_fase com `instrucao`') && reprova.includes('acrescentar_fase') && reprova.includes('origem "techlead"') && reprova.includes('restam 3') && reprova.includes('600 caracteres') && reprova.indexOf('acrescentar_fase') < reprova.lastIndexOf('pedir_triagem'), reprova)
    await LC.chamar('executar_fase', { numero: 1, instrucao: 'Criar o arquivo `feature1.txt` com o texto da fase 1 e o cabeçalho do projeto; só ele, nada mais.' })
    await LC.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt criado' })
    await LC.chamar('executar_fase', { numero: 2 })
    await LC.chamar('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature2.txt criado' })
    ok('o pacote guarda o que cada fase tocou (Fase.arquivosTocados): é com isso que a correção escolhe de que fases depende', JSON.stringify(LC.ativ().fases[0].arquivosTocados) === '["feature1.txt"]' && JSON.stringify(LC.ativ().fases[1].arquivosTocados) === '["feature2.txt"]', JSON.stringify(LC.ativ().fases.map((f) => f.arquivosTocados)))

    // ---- (a) as recusas: cada limite estourado diz qual é e manda pedir_triagem; nada é acrescentado ---------------------------
    const correcao = (extra = {}, fasePatch = {}) => ({
      fases: [{ nome: 'Ajuste do feature1', instrucao: 'Acrescentar o cabeçalho do projeto na primeira linha de `feature1.txt`; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C1'], padroes: [PADRAO_DO_LAB], ...fasePatch }],
      motivo: 'o julgamento da fase 1 mostrou que o feature1.txt não tem o cabeçalho do projeto (C1)',
      ...extra
    })
    const recusada = async (rotulo, args, ...trechos) => {
      const r = await LC.chamarCompleto('acrescentar_fase', args)
      ok(`(a) recusa — ${rotulo}`, r.erro && trechos.every((t) => r.texto.includes(t)) && LC.ativ().fases.length === 2 && !LC.ativ().correcoesDoTechlead, r.texto)
    }
    await recusada('critério que a SPEC não tem (C9): limite (a)', correcao({}, { atende: ['C9'] }), 'limite (a)', 'C9', 'pedir_triagem')
    await recusada('fase sem "atende": limite (a), a correção serve a critério aprovado', correcao({}, { atende: [] }), 'limite (a)', 'atende', 'pedir_triagem')
    await recusada('arquivo que a atividade não tocou: limite (b)', correcao({}, { instrucao: 'Acrescentar o cabeçalho do projeto na primeira linha de `outro.js`; só ele.' }), 'limite (b)', 'outro.js', 'ainda não tocou', 'pedir_triagem')
    await recusada('arquivo .md: documentação é da arquiteta (documentar)', correcao({}, { instrucao: 'Acrescentar a seção de uso no `README.md`; só ele.' }), 'limite (b)', 'README.md', 'documentar', 'decisão 9')
    await recusada('instrução de 740 caracteres: limite (c)', correcao({}, { instrucao: `Acrescentar o cabeçalho do projeto na primeira linha de \`feature1.txt\`; ${'e depois conferir de novo, '.repeat(28)}só ele.` }), 'limite (c)', '600', 'pedir_triagem')
    await recusada('sem motivo', correcao({ motivo: '' }), 'motivo')
    await recusada('instrução sem arquivo citado: a ferramenta não consegue medir', correcao({}, { instrucao: 'Acrescentar o cabeçalho do projeto na primeira linha do arquivo da fase um; só ele.' }), 'limite (b)', 'não cita arquivo')
    await recusada('origem "review" na perna do techlead: só "techlead"', correcao({ origem: 'review' }), 'só com origem "techlead"')
    await recusada('fase de documentação (documentacao: true) na perna do techlead', correcao({}, { documentacao: true }), 'documentação é da arquiteta')
    const semPadroes = await LC.chamarCompleto('acrescentar_fase', correcao({}, { padroes: undefined }))
    ok('(f) os padroes continuam obrigatórios na correção do techlead (o repositório tem CLAUDE.md): recusa "sem padroes"', semPadroes.erro && semPadroes.texto.includes('sem padroes') && LC.ativ().fases.length === 2, semPadroes.texto)
    LC.papel({ papel: 'arquiteta', momento: 'triagem' })
    const arquitetaComOrigem = await LC.chamarCompleto('acrescentar_fase', correcao({ origem: 'techlead' }))
    ok('a arquiteta não usa origem "techlead" (a origem é da perna do techlead)', arquitetaComOrigem.erro && arquitetaComOrigem.texto.includes('perna do techlead'), arquitetaComOrigem.texto)
    LC.papel({ papel: 'techlead' })

    // ---- (a) as aceitas: dentro dos limites, SEM triagem e SEM checkpoint (o plano aprovado tinha 2 fases) ----------------------
    const umaCorrecao = await LC.chamarCompleto('acrescentar_fase', correcao())
    const f3 = LC.ativ().fases.find((f) => f.numero === 3)
    ok('(a) correção dentro dos limites (origem omitida = techlead): aceita, fase 3 com origem techlead, atende C1 e depende da fase que tocou o mesmo arquivo (1)', !umaCorrecao.erro && f3?.origem === 'techlead' && f3.atende.join() === 'C1' && f3.depende.join() === '1' && !!f3.acrescentadaEm && f3.estado === 'pendente', umaCorrecao.texto + JSON.stringify(f3))
    ok('...a resposta diz que é correção do techlead, "1 de 3", sem triagem e sem checkpoint; o contador está em atividade.json', umaCorrecao.texto.includes('Correção do techlead') && umaCorrecao.texto.includes('1 de 3') && LC.ativ().correcoesDoTechlead === 1, umaCorrecao.texto)
    ok('...plano.json recebe a fase, com origem techlead (e os padroes)', estado.validarPlano(LC.json('plano.json')).valor.fases.find((f) => f.numero === 3)?.origem === 'techlead' && LC.json('plano.json').fases.find((f) => f.numero === 3).padroes?.join() === PADRAO_DO_LAB, JSON.stringify(LC.json('plano.json').fases[2]))
    const evCorrecao = LC.eventos.find((e) => e.event === 'correcao-do-techlead')
    ok('...evento correcao-do-techlead { fases, restantes }', evCorrecao?.fases?.join() === '3' && evCorrecao.restantes === 2, JSON.stringify(evCorrecao))
    const correcaoDeTeste = await LC.chamarCompleto('acrescentar_fase', correcao({ origem: 'techlead' }, { nome: 'Caso de teste do feature2', atende: ['C2'], instrucao: 'Cobrir o cabeçalho com um caso em `tests/feature2.test.js`; só ele.' }))
    const f4 = LC.ativ().fases.find((f) => f.numero === 4)
    ok('(a) o ARQUIVO DE TESTE de um arquivo tocado (tests/feature2.test.js, de feature2.txt) vale: fase 4 aceita, depende da fase 2', !correcaoDeTeste.erro && f4?.origem === 'techlead' && f4.depende.join() === '2', correcaoDeTeste.texto + JSON.stringify(f4))
    const duasPontas = await LC.chamarCompleto('acrescentar_fase', correcao({}, { nome: 'Ajuste dos dois', atende: ['C1', 'C2'], instrucao: 'Alinhar o cabeçalho de `feature1.txt` e de `feature2.txt`; só eles.' }))
    const f5 = LC.ativ().fases.find((f) => f.numero === 5)
    ok('(a) a 3ª correção (cita dois arquivos tocados) depende das duas fases (1, 2)', !duasPontas.erro && f5?.depende.join() === '1,2' && LC.ativ().correcoesDoTechlead === 3, duasPontas.texto + JSON.stringify(f5))
    ok('(a) as três correções NÃO contam no checkpoint de replanejamento (3 acrescentadas contra 2 aprovadas): o Jean não foi perguntado e não há checkpoint armado', LC.perguntas.length === perguntasDoSetup && LC.ativ().checkpointFases === undefined, JSON.stringify(LC.ativ().checkpointFases))
    const quarta = await LC.chamarCompleto('acrescentar_fase', correcao({}, { nome: 'Quarta correção', instrucao: 'Alinhar de novo o cabeçalho de `feature1.txt`; só ele.' }))
    ok('(e) a 4ª correção é recusada pelo teto (3 por atividade) e manda pedir_triagem', quarta.erro && quarta.texto.includes('limite (e)') && quarta.texto.includes('3 de 3') && quarta.texto.includes('pedir_triagem') && LC.ativ().fases.length === 5, quarta.texto)
    const estadoTech = await LC.chamar('estado_da_atividade')
    ok('estado_da_atividade (techlead) mostra "Correções do techlead: 3 de 3"', estadoTech.includes('Correções do techlead: 3 de 3'), estadoTech)

    // a fase de correção roda e é julgada como as outras
    const rodou3 = await LC.chamar('executar_fase', { numero: 3 })
    ok('(a) a fase de correção roda como as outras (pacote com o diff e os padrões a conferir)', rodou3.includes('Pacote da fase 3') && rodou3.includes('Padrões desta fase'), rodou3)
    const julgou3 = await LC.chamar('julgar_fase', { numero: 3, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; o cabeçalho entrou no feature1.txt' })
    ok('...e é julgada com julgar_fase (fecha ok, sem triagem)', julgou3.includes('fase concluída') && LC.ativ().fases.find((f) => f.numero === 3).estado === 'ok', julgou3)
    for (const n of [4, 5]) {
      await LC.chamar('executar_fase', { numero: n })
      await LC.chamar('julgar_fase', { numero: n, passou: true, diff_lido: true, padroes_conferidos: true, veredito: `node testar.mjs saiu 0; correção ${n} entregue` })
    }

    // ---- decisão 9 na triagem: o documento que faltou NÃO vira fase (vira pendência, e o fechamento o escreve) ----------------
    await LC.chamar('pedir_triagem', { motivo: 'faltou o README do comando; o documento é do escopo da C1?', bloqueia: false })
    LC.papel({ papel: 'arquiteta', momento: 'triagem' })
    const faseDeReadme = await LC.chamarCompleto('responder_triagem', {
      decisao: 'fase',
      fases: [{ nome: 'README do comando', instrucao: 'Escrever no `README.md` a seção de uso do comando; só ele.', teste: 'abrir o README.md e ver a seção de uso', atende: ['C1'], padroes: ['nenhum: documento'] }],
      texto: 'Criar a fase do README agora.'
    })
    ok('(d) responder_triagem "fase" com fase de README: recusa ("documentação não é fase", documentar), nada acrescentado e a triagem segue aberta', faseDeReadme.erro && faseDeReadme.texto.includes('documentar') && faseDeReadme.texto.includes('decisão 9') && LC.ativ().fases.length === 5 && !!estado.triagemAberta(LC.pastaAtiva()), faseDeReadme.texto)
    const pendReadme = await LC.chamarCompleto('responder_triagem', { decisao: 'pendencia', pendencias: [{ titulo: 'README do comando', motivo: 'documento: o fechamento o escreve com documentar', nivel: 'nit' }], texto: 'O README fica para o fechamento (documentar).' })
    ok('...e o documento que faltou fica como pendência (a triagem fecha)', !pendReadme.erro && !estado.triagemAberta(LC.pastaAtiva()), pendReadme.texto)

    // ---- documentar só vale no fechamento ----------------------------------------------------------------------------------
    LC.papel({ papel: 'arquiteta', momento: 'fechamento' })
    const cedo = await LC.chamarCompleto('documentar', { arquivos: ['README.md'], instrucao: 'Acrescentar a seção de uso ao README.md, com o comando e um exemplo.', motivo: 'o README não diz como usar o comando novo' })
    ok('(c) documentar durante a execução (estado "executando"): recusa, é do FECHAMENTO', cedo.erro && cedo.texto.includes('FECHAMENTO') && !(LC.ativ().documentacoes ?? []).length && LC.execucoes().at(-1).papel !== 'documentacao', cedo.texto)

    LC.papel({ papel: 'techlead' })
    const entregou = await LC.chamar('entregar_para_qa')
    ok('(setup) a entrega vai ao fechamento ("revisao")', LC.ativ().estado === 'revisao' && LC.ativ().agente === 'arquiteta', entregou)

    // ---- (e) o review final acha erro em documento: destino documentar, sem fase, sem segunda rodada ---------------------------
    LC.papel({ papel: 'arquiteta', momento: 'fechamento' })
    writeFileSync(join(LC.base, 'veredito.txt'), '- [corrige] README.md:3 a seção de uso descreve um comando que não existe. Risco: raro; dano pequeno; sem janela.\nComo olhei: git diff.\n', 'utf8')
    const finalDoc = await LC.chamar('revisar_mudanca', { foco: 'o arquivo de cada fase existe, e o README descreve o comando', caminhos: ['feature1.txt', 'README.md'], tipo: 'final' })
    ok('(e) achado [corrige] em README.md: o destino é "documentação: documentar" — sem fase, sem a pergunta ao Jean ("Atacar agora" como opção) e sem o fecho da atividade nova', finalDoc.includes('DOCUMENTAÇÃO') && finalDoc.includes('`documentar`') && !finalDoc.includes('com as opções "Atacar agora"') && !finalDoc.includes('antes de documentar:') && !finalDoc.includes('UMA atividade nova vinculada') && finalDoc.includes('sem fase, sem pergunta ao Jean e sem novo review'), finalDoc.slice(-1400))
    ok('...a nota do fluxo com agentes também manda documentar, e o achado conta como aberto até a documentação (1)', finalDoc.includes('Achado de DOCUMENTAÇÃO') && LC.ativ().achadosDoFinalAbertos === 1, finalDoc.slice(-500))
    const fasesAntes = LC.ativ().fases.length
    const custoAntes = LC.ativ().custoFasesUsd
    const eventosAntes = LC.eventos.length
    const docs1 = await LC.chamarCompleto('documentar', { arquivos: ['README.md'], instrucao: 'Corrigir a seção de uso do README.md: o comando citado não existe; use o comando real.', motivo: 'o review final achou a seção de uso do README.md errada sobre o produto' })
    const d1 = (LC.ativ().documentacoes ?? [])[0]
    ok('(c) documentar grava documentacoes { id d-1, arquivos, instrucao, motivo, base verdade, resumo, custoUsd, diff }', !docs1.erro && d1?.id === 'd-1' && d1.arquivos.join() === 'README.md' && d1.base === 'verdade' && d1.resumo.includes('Documentei README.md') && d1.custoUsd === 0.01 && d1.diff === 'fases/doc-1.diff' && d1.motivo.includes('review final') && !!d1.em, docs1.texto + JSON.stringify(d1))
    ok('...snapshot fases/doc-1.diff é o diff PRÓPRIO do documento (README.md, e não os feature*.txt da atividade)', (LC.arquivo('fases/doc-1.diff') ?? '').includes('README.md') && !(LC.arquivo('fases/doc-1.diff') ?? '').includes('feature'), LC.arquivo('fases/doc-1.diff'))
    ok('...o README.md foi escrito pelo subagente (e a resposta traz o relato e o --stat)', readFileSync(join(LC.proj, 'README.md'), 'utf8').includes('Documentado pelo subagente') && docs1.texto.includes('Documentei README.md') && docs1.texto.includes('README.md |') && docs1.texto.includes('git diff --stat'), docs1.texto)
    ok('...NÃO cria fase (nem invalida o review final: o concluir não fica segurado por documentar)', LC.ativ().fases.length === fasesAntes && !LC.ativ().reviewFinalInvalidado && LC.ativ().estado === 'revisao', JSON.stringify(LC.ativ().reviewFinalInvalidado))
    ok('...soma o custo em custoFasesUsd (+0,01)', Math.abs(LC.ativ().custoFasesUsd - custoAntes - 0.01) < 1e-9, `${custoAntes} -> ${LC.ativ().custoFasesUsd}`)
    const evDoc = LC.eventos.slice(eventosAntes).find((e) => e.event === 'documentacao-feita')
    ok('...emite documentacao-feita { id, arquivos } e NÃO emite fase-fim (o fim da documentação não é o do review final)', evDoc?.id === 'd-1' && evDoc.arquivos.join() === 'README.md' && !LC.eventos.slice(eventosAntes).some((e) => e.event === 'fase-fim'), JSON.stringify(evDoc))
    const execDoc = LC.execucoes().at(-1)
    ok('...o subagente roda como papel "documentacao" (envelope só de documentação), em Haiku (instrução curta, um arquivo), com a .IA liberada e o pedido com o arquivo', execDoc.papel === 'documentacao' && execDoc.modelo === 'claude-haiku-5-5' && execDoc.protegerIA === false && execDoc.somenteLeitura === false && execDoc.pedido.includes('`README.md`'), JSON.stringify({ ...execDoc, pedido: execDoc.pedido.slice(0, 200) }))
    ok('(e) a baixa do achado de documento é automática (o arquivo que a documentação mudou): nada em aberto, e a resposta diz', LC.ativ().achadosDoFinalAbertos === 0 && docs1.texto.includes('Baixa automática em 1 achado'), docs1.texto)
    ok('...o achado fica resolvido com tipo documentacao, "documentar d-1"', LC.ativ().achadosDoFinal?.[0]?.resolvido?.tipo === 'documentacao' && LC.ativ().achadosDoFinal[0].resolvido.como === 'documentar d-1', JSON.stringify(LC.ativ().achadosDoFinal))
    const estadoFech = await LC.chamar('estado_da_atividade')
    ok('estado_da_atividade lista a documentação feita (d-1)', estadoFech.includes('Documentação feita por documentar: d-1 (README.md)'), estadoFech)

    // Sonnet: instrução longa e dois arquivos da base da verdade
    const docs2 = await LC.chamarCompleto('documentar', { arquivos: ['docs/produto/regras.md', 'docs/arquitetura/camadas.md'], instrucao: `Descrever as regras do comando e as camadas, com o arquivo:linha de cada fato. ${'Detalhe da regra, conferido no código. '.repeat(15)}`, motivo: 'a decisão de estrutura nova precisa ficar escrita' })
    ok('(c) documentar com dois arquivos e instrução longa: Sonnet; base "verdade" deduzida; doc-2.diff com os dois', !docs2.erro && LC.execucoes().at(-1).modelo === 'claude-sonnet-5-5' && LC.ativ().documentacoes[1].base === 'verdade' && (LC.arquivo('fases/doc-2.diff') ?? '').includes('docs/produto/regras.md') && (LC.arquivo('fases/doc-2.diff') ?? '').includes('docs/arquitetura/camadas.md') && docs2.texto.includes('Base da verdade'), docs2.texto)
    // FLUXO-V3 F4 (30/10): a base de CONHECIMENTO saiu do fechamento — é do documentador de fundo, depois do merge (`para_documentar`).
    const docs3 = await LC.chamarCompleto('documentar', { arquivos: ['CLAUDE.md'], instrucao: 'Acrescentar ao CLAUDE.md a linha de uso do comando novo.', motivo: 'comando novo: a linha de uso entra no CLAUDE.md', base: 'conhecimento' })
    ok('...CLAUDE.md (base de conhecimento) é RECUSADO: a .IA é do documentador de fundo, depois do merge — para_documentar de concluir_atividade', docs3.erro && docs3.texto.includes('documentador de fundo') && docs3.texto.includes('para_documentar') && LC.ativ().documentacoes.length === 2, docs3.texto)
    const docs3b = await LC.chamarCompleto('documentar', { arquivos: ['README.md', 'docs/.IA/ARMADILHAS.md'], instrucao: 'Acrescentar a armadilha do seeder nos dois arquivos, com o arquivo:linha.', motivo: 'comando novo: a armadilha precisa estar escrita' })
    ok('...um arquivo da .IA no meio de uma chamada "verdade" também recusa, nomeando o arquivo', docs3b.erro && docs3b.texto.includes('`docs/.IA/ARMADILHAS.md`') && docs3b.texto.includes('documentador de fundo') && LC.ativ().documentacoes.length === 2, docs3b.texto)
    ok('...o cartão do merge lista a documentação escrita pela arquiteta (d-1, d-2, com a base e o motivo; uma de conhecimento antiga ainda aparece)', (() => { const b = fechamento.blocoDaDocumentacaoNoCartao([...LC.ativ().documentacoes, { id: 'd-9', arquivos: ['CLAUDE.md'], base: 'conhecimento', motivo: 'antiga' }]); return b.includes('Documentação escrita pela arquiteta') && b.includes('d-1 (base da verdade)') && b.includes('d-9 (base de conhecimento)') && b.includes('`CLAUDE.md`') && fechamento.blocoDaDocumentacaoNoCartao([]) === '' })())

    // as recusas de documentar
    const nDocs = LC.ativ().documentacoes.length
    const recDoc = async (rotulo, args, ...trechos) => {
      const r = await LC.chamarCompleto('documentar', { instrucao: 'Escrever a seção que falta, com o fato conferido no código.', motivo: 'o review mostrou que falta esta seção', ...args })
      ok(`(c) documentar recusa — ${rotulo}`, r.erro && trechos.every((t) => r.texto.includes(t)) && LC.ativ().documentacoes.length === nDocs, r.texto)
    }
    await recDoc('arquivo de código (src/app.js)', { arquivos: ['src/app.js'] }, 'só DOCUMENTAÇÃO', 'src/app.js', 'so_comentario')
    await recDoc('código dentro de docs/ (docs/exemplo.js)', { arquivos: ['docs/exemplo.js'] }, 'só DOCUMENTAÇÃO')
    // 02/11: folga de 20% (30% na 2ª tentativa: 1.560) — o caso acima dela é 1.600.
    await recDoc('instrução de 1600 caracteres', { arquivos: ['README.md'], instrucao: 'x'.repeat(1600) }, 'instrucao', '1200')
    await recDoc('11 arquivos', { arquivos: Array.from({ length: 11 }, (_, i) => `docs/produto/p${i}.md`) }, 'teto é 10')
    await recDoc('caminho absoluto', { arquivos: ['/etc/passwd.md'] }, 'caminho relativo')
    await recDoc('caminho com ".."', { arquivos: ['../fora/README.md'] }, 'caminho relativo')
    await recDoc('base "conhecimento" para o README.md (da verdade)', { arquivos: ['README.md'], base: 'conhecimento' }, 'base da verdade')
    await recDoc('motivo vazio', { arquivos: ['README.md'], motivo: '' }, 'motivo')
    await recDoc('lista vazia', { arquivos: [] }, 'arquivos')

    // ---- (d)(7) as fases de documentação não existem no fluxo com agentes; so_comentario volta a ser só código ------------------
    const faseDoc = await LC.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Documentar a decisão', instrucao: 'Escrever a decisão em docs/.IA/decisoes/2026-10-27-x.md', teste: 'abrir o arquivo e ver a decisão', depende: [], documentacao: true }], motivo: 'etapa documentar do fechamento' })
    ok('(d) acrescentar_fase com fase de documentação (a etapa "documentar" de antes): recusa, "documentação não é fase", use documentar', faseDoc.erro && faseDoc.texto.includes('documentação não é fase') && faseDoc.texto.includes('documentar') && LC.ativ().fases.length === fasesAntes, faseDoc.texto)
    const soComDoc = await LC.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Ajuste de comentário', instrucao: 'Corrigir o texto da seção de uso no `README.md`; só ele.', teste: 'abrir o README.md e ver o texto', depende: [], so_comentario: true }], motivo: 'achado de comentário do review final' })
    ok('(7) fase so_comentario cujo alvo é só um documento não nasce (comentário em CÓDIGO continua fase; documento é do documentar)', soComDoc.erro && soComDoc.texto.includes('documentar') && LC.ativ().fases.length === fasesAntes, soComDoc.texto)
    const soComCodigo = await LC.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Ajuste de comentário', instrucao: 'Corrigir o comentário do cabeçalho em `feature1.txt`; só ele.', teste: 'abrir o feature1.txt e ver o comentário', depende: [], so_comentario: true }], motivo: 'achado de comentário do review final' })
    ok('...e a fase so_comentario sobre arquivo de código segue aceita (do techlead)', !soComCodigo.erro && LC.ativ().fases.length === fasesAntes + 1 && LC.ativ().fases.at(-1).so_comentario === true, soComCodigo.texto)

    // ---- agruparAchadosPorNivel: achado de documento sai da pergunta ao Jean, o de código fica -------------------------------
    const mistura = agruparAchadosPorNivel([
      { fase: 0, arquivo: 'README.md', linha: 3, texto: 'README.md:3 a seção de uso está errada', gravidade: 'corrige' },
      { fase: 0, arquivo: 'docs/produto/regras.md', linha: 9, texto: 'regra falsa sobre o produto', gravidade: 'bloqueia' },
      { fase: 0, arquivo: 'src/a.js', linha: 5, texto: 'src/a.js:5 falta o caso de erro', gravidade: 'corrige' }
    ], 0)
    ok('(e) agruparAchadosPorNivel: README.md e docs/ vão para o bloco de DOCUMENTAÇÃO (destino documentar); o de código fica na pergunta ao Jean',
      mistura.instrucao.includes('de DOCUMENTAÇÃO (2)') && mistura.instrucao.includes('`documentar`') && mistura.instrucao.includes('NÃO pede novo review') && mistura.instrucao.includes('**[corrige] (1)**') && !mistura.instrucao.includes('**[bloqueia] (') && mistura.instrucao.includes('Atacar agora'), mistura.instrucao)
    const soDocs = agruparAchadosPorNivel([{ fase: 0, arquivo: 'docs/.IA/ARMADILHAS.md', linha: 2, texto: 'armadilha errada', gravidade: 'corrige' }], 0)
    ok('...só achado de documento: nenhuma pergunta ao Jean (sem "Atacar agora")', soDocs.instrucao.includes('DOCUMENTAÇÃO') && !soDocs.instrucao.includes('Atacar agora'), soDocs.instrucao)
    ok('...achado sem arquivo (onde vazio) segue como código: a máquina não decide por ela', agruparAchadosPorNivel([{ fase: 0, arquivo: null, linha: null, texto: 'algo errado', gravidade: 'corrige' }], 0).instrucao.includes('Atacar agora'))

    // ---- as listas por papel e as descrições -----------------------------------------------------------------------------------
    ok('papeis: o techlead ganhou acrescentar_fase e a arquiteta do fechamento ganhou documentar (e a da triagem/plano não)', papeis.FERRAMENTAS_POR_PAPEL.techlead.includes('acrescentar_fase') && papeis.FERRAMENTAS_POR_PAPEL['arquiteta-fechamento'].includes('documentar') && !papeis.FERRAMENTAS_POR_PAPEL['arquiteta-plano'].includes('documentar') && !papeis.FERRAMENTAS_POR_PAPEL['arquiteta-triagem'].includes('documentar') && !papeis.FERRAMENTAS_POR_PAPEL.techlead.includes('documentar'))
    const descC = (n) => LC.servidor.instance._registeredTools[n].description
    ok('descrições: acrescentar_fase diz origem techlead (limites, teto, não conta no checkpoint); documentar diz sem fase, só documentação e o envelope; julgar_fase aponta as saídas do techlead',
      descC('acrescentar_fase').includes('origem: techlead') && descC('acrescentar_fase').includes('NÃO conta no checkpoint') && descC('documentar').includes('sem fase') && descC('documentar').includes('SÓ documentação') && descC('documentar').includes('consolidar') && descC('julgar_fase').includes('origem: techlead') && descC('definir_fases').includes('DOCUMENTAÇÃO NÃO É FASE') && descC('revisar_mudanca').includes('documentar'))
    ok('os tetos da decisão 8 e 9 estão em TETOS_DOS_AGENTES (3 correções, 600, 10 arquivos, 1200)', descricoes.TETOS_DOS_AGENTES.correcoesDoTechlead === 3 && correcaoMod.TETO_DE_CORRECOES_DO_TECHLEAD === 3 && descricoes.TETOS_DOS_AGENTES.instrucaoDaCorrecao === 600 && descricoes.TETOS_DOS_AGENTES.documentacaoArquivos === 10 && descricoes.TETOS_DOS_AGENTES.documentacaoInstrucao === 1200)
  } finally {
    LC.limpar()
  }
}

console.log('\n(14) Decisão 9 no plano: definir_fases recusa fase só de documento; a atividade de tipo documentacao segue com as dela')
{
  const LD = await laboratorio()
  try {
    LD.papel({ papel: 'arquiteta' })
    await LD.chamar('iniciar_atividade', { titulo: 'Plano sem documentação', objetivo: 'provar que o plano não tem fase de documento', tipo: 'desenvolvimento', porte: 'pequeno' })
    await LD.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar que o plano não tem fase de documento\n\n### Como saber que ficou certo\n\n- C1: quando o plano é aceito, não tem fase de documentação\n' })
    LD.papel({ papel: 'arquiteta', momento: 'plano' })
    const planoCom = (f) => ({ fases: [fase(1, { atende: ['C1'] }), f], ...PLANO_BASE, spec_trivial: true })
    const recusaPlano = async (rotulo, f, ...trechos) => {
      const r = await LD.chamarCompleto('definir_fases', planoCom(f))
      ok(`(d) definir_fases recusa — ${rotulo}`, r.erro && r.texto.includes('documentação não é fase') && trechos.every((t) => r.texto.includes(t)) && LD.ativ().fases.length === 0, r.texto)
    }
    await recusaPlano('fase "README" que cita só o README.md', { nome: 'README do comando', instrucao: 'Escrever no `README.md` a seção de uso do comando; só ele.', teste: 'abrir o README.md e ver a seção de uso', depende: [1], atende: ['C1'], padroes: ['nenhum: documento'] }, 'README.md', 'documentar')
    await recusaPlano('fase com documentacao: true (em atividade de desenvolvimento)', { nome: 'Registrar a decisão', instrucao: 'Escrever a decisão em docs/.IA/decisoes/2026-10-27-x.md', teste: 'abrir o arquivo e ver a decisão escrita', depende: [1], documentacao: true }, 'documentar')
    await recusaPlano('nome que começa por "Documentar" sem citar arquivo de código', { nome: 'Documentar o comando', instrucao: 'Explicar para quem usa como o comando novo funciona e o que ele devolve.', teste: 'ler a explicação e ver o comando', depende: [1], atende: ['C1'], padroes: ['nenhum: texto'] }, 'documentar')
    await recusaPlano('instrução que começa por "ADR" sem arquivo de código', { nome: 'Decisão de estrutura', instrucao: 'ADR da decisão de usar um quarto estado na tarefa, com o porquê.', teste: 'ler a ADR e ver a decisão', depende: [1], atende: ['C1'], padroes: ['nenhum: texto'] }, 'documentar')
    const mista = await LD.chamarCompleto('definir_fases', planoCom({ nome: 'Comando novo com a linha de uso', instrucao: 'Criar `bin/tarefa.js` com o comando novo e acrescentar a linha de uso no `README.md`.', teste: 'rodar `node testar.mjs`: sai 0', depende: [1], atende: ['C1'], padroes: [PADRAO_DO_LAB] }))
    ok('...mas a fase de CÓDIGO que cita também o README.md passa (o alvo não é só documento)', !mista.erro && LD.ativ().fases.length === 2, mista.texto)
    const txt = await LD.chamarCompleto('definir_fases', planoCom({ nome: 'Dependência nova', instrucao: 'Acrescentar a dependência em `requirements.txt`; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [1], atende: ['C1'], padroes: [PADRAO_DO_LAB] }))
    ok('...e o .txt solto (requirements.txt) não conta como documentação para o plano (falso positivo evitado)', !txt.erro && LD.ativ().fases.length === 2, txt.texto)
  } finally {
    LD.limpar()
  }
  const LE = await laboratorio()
  try {
    LE.papel({ papel: 'arquiteta' })
    await LE.chamar('iniciar_atividade', { titulo: 'Documentar o comando', objetivo: 'a própria documentação é o objetivo', tipo: 'documentacao', porte: 'pequeno' })
    await LE.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\na própria documentação é o objetivo\n\n### Como saber que ficou certo\n\n- C1: o README descreve o comando\n' })
    LE.papel({ papel: 'arquiteta', momento: 'plano' })
    const docOk = await LE.chamarCompleto('definir_fases', { fases: [{ nome: 'README do comando', instrucao: 'Escrever no `README.md` a seção de uso do comando; só ele.', teste: 'abrir o README.md e ver a seção de uso', depende: [], documentacao: true }], ...PLANO_BASE, spec_trivial: true })
    ok('(d) atividade de tipo "documentacao" (o objetivo É a doc): a fase documentacao: true segue aceita, como hoje', !docOk.erro && LE.ativ().fases.length === 1 && LE.ativ().fases[0].documentacao === true, docOk.texto)
  } finally {
    LE.limpar()
  }
}

console.log('\n(15) Funções puras e o envelope da sessão de documentação')
{
  const dm = documentacaoMod
  ok('ehDocumentacao: .md/.markdown/.txt/.rst, CLAUDE.md, AGENTS.md, docs/ sem código, .IA/ (menos environment/state/rascunho)',
    ['README.md', 'docs/produto/regras.md', 'docs/.IA/decisoes/2026-10-27-x.md', 'CLAUDE.md', 'pkg/AGENTS.md', 'notas.txt', 'a/b.rst', 'x.markdown', 'docs/imagens/fluxo.png', '.IA/ARMADILHAS.md', '/home/jean/proj/docs/produto/x.md', 'docs\\produto\\x.md'].every(dm.ehDocumentacao) &&
      ['src/app.js', 'docs/exemplo.js', 'docs/config.json', 'bin/tarefa.js', 'package.json', 'docs/.IA/environment/ambientes.json', '.IA/state/session.md', '.claude/hooks/x.sh', ''].every((c) => !dm.ehDocumentacao(c)))
  ok('ehDocumentacaoDeFase: igual, menos o .txt solto (requirements.txt é código para quem planeja; .txt em docs/ conta)', !dm.ehDocumentacaoDeFase('requirements.txt') && dm.ehDocumentacaoDeFase('docs/notas.txt') && dm.ehDocumentacaoDeFase('README.md') && dm.ehDocumentacaoDeFase('docs/.IA/x.md'))
  ok('ehDaBaseDeConhecimento: docs/.IA, CLAUDE.md e AGENTS.md; o resto da documentação é da verdade', dm.ehDaBaseDeConhecimento('docs/.IA/ARMADILHAS.md') && dm.ehDaBaseDeConhecimento('CLAUDE.md') && !dm.ehDaBaseDeConhecimento('README.md') && !dm.ehDaBaseDeConhecimento('docs/produto/x.md'))
  const citados = (s) => [...s.matchAll(/`?([\w./-]+\.[A-Za-z0-9]{1,8})`?/g)].map((m) => m[1])
  const so = (f) => dm.problemaDeFaseSoDeDocumentacao(f, citados)
  ok('problemaDeFaseSoDeDocumentacao: README/docs/ADR/documentar sem código, documentacao: true e só-documentos recusam; código (mesmo com README junto) e ambiente passam',
    !!so({ nome: 'README', instrucao: 'escrever o uso' }) && !!so({ nome: 'Docs do comando', instrucao: 'x' }) && !!so({ nome: 'x', instrucao: 'ADR da decisão' }) && !!so({ nome: 'Registrar', instrucao: 'em `docs/a.md`', documentacao: true }) && !!so({ nome: 'Atualizar', instrucao: 'editar `docs/a.md` e `README.md`' }) &&
      so({ nome: 'Criar a rota', instrucao: 'criar `api.js` e `README.md`' }) === null && so({ nome: 'Provar', instrucao: 'abrir README', tipo: 'ambiente' }) === null && so({ nome: 'Documentos fiscais', instrucao: 'emitir o PDF em `nota.js`' }) === null)
  const c = correcaoMod
  ok('ehTesteDeArquivoTocado: .test/.spec/_test/test_/testar-/tests/ do MESMO nome; outro nome e arquivo que não é teste não valem',
    c.ehTesteDeArquivoTocado('src/foo.test.js', ['src/foo.js']) && c.ehTesteDeArquivoTocado('tests/foo.js', ['src/foo.js']) && c.ehTesteDeArquivoTocado('foo_test.py', ['foo.py']) && c.ehTesteDeArquivoTocado('test_foo.py', ['foo.py']) && c.ehTesteDeArquivoTocado('scripts/testar-foo.mjs', ['src/foo.ts']) &&
      !c.ehTesteDeArquivoTocado('src/bar.test.js', ['src/foo.js']) && !c.ehTesteDeArquivoTocado('src/foo.js', ['src/foo.js']) && !c.ehTesteDeArquivoTocado('src/foo.test.js', []))
  ok('mesmoArquivoDaFase: caminho completo × final do caminho, barras e caixa', c.mesmoArquivoDaFase('src/a/foo.js', 'foo.js') && c.mesmoArquivoDaFase('a\\b.js', 'a/b.js') && !c.mesmoArquivoDaFase('src/foo.js', 'oo.js'))
  ok('caminhosDoDiff lê o caminho de depois (b/)', c.caminhosDoDiff('diff --git a/x.txt b/y.txt\n--- a/x.txt\n+++ b/y.txt\n').join() === 'y.txt')
  const problema = (extra) => c.problemaDaCorrecaoDoTechlead({ fases: [{ nome: 'f', instrucao: 'Alinhar `a.js`; só ele.', atende: ['C1'] }], motivo: 'o teste mostrou o defeito em a.js', criterios: ['C1'], jaAbertas: 0, tocados: ['a.js'], citados, ...extra })
  ok('problemaDaCorrecaoDoTechlead: dentro dos limites = null; sem critérios na SPEC o "atende" não é exigido; so_comentario dispensa o "atende"; cada limite fora diz o seu número',
    problema({}) === null && problema({ criterios: [], fases: [{ nome: 'f', instrucao: 'Alinhar `a.js`; só ele.' }] }) === null && problema({ fases: [{ nome: 'f', instrucao: 'Alinhar `a.js`; só ele.', so_comentario: true }] }) === null &&
      /limite \(a\)/.test(problema({ fases: [{ nome: 'f', instrucao: 'Alinhar `a.js`; só ele.', atende: ['C2'] }] })) && /limite \(b\)/.test(problema({ tocados: [] })) && /limite \(c\)/.test(problema({ fases: [{ nome: 'f', instrucao: `Alinhar \`a.js\`; ${'x'.repeat(620)}`, atende: ['C1'] }] })) && /limite \(d\)/.test(problema({ motivo: 'curto' })) && /limite \(e\)/.test(problema({ jaAbertas: 3 })) && problema({ jaAbertas: 2 }) === null)
  ok('fasesQueTocaramOsMesmosArquivos: só as fases ok que tocaram (ou cujo teste é) o arquivo citado', c.fasesQueTocaramOsMesmosArquivos(['src/b.js'], [{ numero: 1, tocados: ['src/a.js'] }, { numero: 2, tocados: ['src/b.js'] }, { numero: 3, tocados: ['src/b.js', 'src/c.js'] }]).join() === '2,3' && c.fasesQueTocaramOsMesmosArquivos(['tests/c.test.js'], [{ numero: 1, tocados: ['src/c.js'] }]).join() === '1')
  const arq = (a, base) => dm.problemaDosArquivosDeDocumentacao(a, base)
  ok('problemaDosArquivosDeDocumentacao: vazio, 11, absoluto, "..", código e base incoerente recusam; a base é deduzida dos arquivos', !!arq([]).problema && !!arq(Array(11).fill('docs/a.md')).problema && !!arq(['/a.md']).problema && !!arq(['../a.md']).problema && !!arq(['a.js']).problema && !!arq(['README.md'], 'conhecimento').problema && !!arq(['CLAUDE.md'], 'verdade').problema &&
      arq(['README.md']).base === 'verdade' && arq(['CLAUDE.md', 'docs/.IA/x.md']).base === 'conhecimento' && arq(['CLAUDE.md', 'README.md']).base === 'verdade' && arq(['README.md']).problema === null)
  ok('modeloDaDocumentacao: Haiku só com instrução de até 400 caracteres E um arquivo; Sonnet no resto', dm.modeloDaDocumentacao('curta', ['a.md']).modelo === 'claude-haiku-5-5' && dm.modeloDaDocumentacao('curta', ['a.md', 'b.md']).modelo === 'claude-sonnet-5-5' && dm.modeloDaDocumentacao('x'.repeat(401), ['a.md']).modelo === 'claude-sonnet-5-5')

  // O envelope da sessão de documentação (papel "documentacao"): escreve só documento; commit/push e comando que muda estado, nunca.
  const RAIZ = '/home/jean'
  const dec = (ferramenta, entrada, ctx = {}) => envelopeMod.decidir(ferramenta, entrada, { raiz: RAIZ, papel: 'documentacao', ...ctx })
  const acao = (r) => r.acao
  ok('envelope (documentacao): Write/Edit em README.md, docs/, docs/.IA e CLAUDE.md liberam',
    ['/home/jean/proj/README.md', '/home/jean/proj/docs/produto/regras.md', '/home/jean/proj/docs/.IA/ARMADILHAS.md', '/home/jean/proj/CLAUDE.md'].every((p) => acao(dec('Write', { file_path: p, content: 'x' })) !== 'estacionar' && acao(dec('Edit', { file_path: p, old_string: 'a', new_string: 'b' })) !== 'estacionar'))
  const codigoRecusado = dec('Write', { file_path: '/home/jean/proj/src/app.js', content: 'x' })
  ok('envelope (documentacao): escrever em CÓDIGO é recusado, com o motivo (sessão de documentação, só documento)', acao(codigoRecusado) === 'estacionar' && codigoRecusado.motivo.includes('DOCUMENTAÇÃO') && codigoRecusado.motivo.includes('src/app.js'), JSON.stringify(codigoRecusado))
  ok('envelope (documentacao): código em docs/ (docs/x.js) e config da .IA (environment/ambientes.json) também são recusados', acao(dec('Write', { file_path: '/home/jean/proj/docs/x.js', content: 'x' })) === 'estacionar' && acao(dec('Edit', { file_path: '/home/jean/proj/docs/.IA/environment/ambientes.json', old_string: 'a', new_string: 'b' })) === 'estacionar')
  ok('envelope (documentacao): git commit, git push, redirecionamento e rm são recusados', ['git commit -am "docs"', 'git push origin HEAD', 'echo x > /home/jean/proj/README.md', 'rm /home/jean/proj/README.md', 'npm install'].every((c) => acao(dec('Bash', { command: c })) === 'estacionar'))
  ok('envelope (documentacao): LER é livre (cat, grep, git diff, Read)', ['cat /home/jean/proj/README.md', 'grep -rn comando /home/jean/proj/bin', 'git -C /home/jean/proj diff --stat'].every((c) => acao(dec('Bash', { command: c })) !== 'estacionar') && acao(dec('Read', { file_path: '/home/jean/proj/src/app.js' })) !== 'estacionar')
  ok('envelope (documentacao): o piso e o chão continuam valendo (fora da raiz, segredo)', acao(dec('Write', { file_path: '/etc/README.md', content: 'x' })) === 'estacionar' && acao(dec('Read', { file_path: '/home/jean/proj/.env' })) === 'estacionar')
  ok('envelope (documentacao): ADR aceita não se edita (adrsExistentes continua valendo); a nova, sim', acao(dec('Edit', { file_path: '/home/jean/proj/docs/.IA/decisoes/2026-10-01-x.md', old_string: 'a', new_string: 'b' }, { adrsExistentes: ['/home/jean/proj/docs/.IA/decisoes/2026-10-01-x.md'], cwd: '/home/jean/proj', lerNoHead: () => 'Status: aceita\n' })) === 'estacionar' && acao(dec('Write', { file_path: '/home/jean/proj/docs/.IA/decisoes/2026-10-27-y.md', content: 'Status: aceita\n' }, { adrsExistentes: ['/home/jean/proj/docs/.IA/decisoes/2026-10-01-x.md'], cwd: '/home/jean/proj' })) !== 'estacionar')
  ok('envelope: o executor comum (sem papel) segue escrevendo código como sempre', acao(envelopeMod.decidir('Write', { file_path: '/home/jean/proj/src/app.js', content: 'x' }, { raiz: RAIZ })) !== 'estacionar')
}

// --- G.29 melhorias por agente, itens 11, 12, 13, 19, 21, 22 e 23 (docs/G29-MELHORIAS-POR-AGENTE.md §7) -------------------------------------
// A atividade de 27/10 ("Arquivar tarefas", 71 min, US$ 21,70): 9 fases por camada em cadeia (item 11), nenhuma declarada independente
// (12), dois reviews finais e uma fase de README por causa do 2º (13), o dev relendo o `testar.mjs` de 86 KB (22), o evento do review sem
// as contagens e o `achados_resolvidos` que não casou o texto (23). O item 19 (`comoProvar`) está na seção (2); o 21, em testar-modelo-por-fase.mjs.
console.log('\n(16) Itens 11 e 12 (e FLUXO-V3 §3): fase por entrega (o teto de fases de código por porte é RECUSA; fase só de pontos de prova recusada) e paralelismo sugerido (grupos, dependência sem arquivo em comum, acrescentar_fase, estado_da_atividade)')
{
  const LP = await laboratorio()
  try {
    LP.papel({ papel: 'arquiteta' })
    // FLUXO-V3 §3 (30/10): o teto por porte virou recusa (pequeno 2, médio 3, grande 5 fases de código). O bloco usa porte grande para
    // os planos de 3 e 4 fases do paralelismo caberem; verificação dispensa a PO em qualquer porte (o que o bloco já assumia).
    await LP.chamar('iniciar_atividade', { titulo: 'Corte por entrega', objetivo: 'provar o corte por entrega e os grupos paralelizáveis', tipo: 'verificacao', porte: 'grande' })
    await LP.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar o aviso do corte e os grupos paralelizáveis\n\n### Como saber que ficou certo\n\n- C1: quando a fase 1 entrega, o arquivo dela existe\n- C2: quando a fase 3 entrega, o arquivo dela existe\n' })
    LP.papel({ papel: 'arquiteta', momento: 'plano' })
    const em = (n) => ({ atende: [n <= 2 ? 'C1' : 'C2'] })
    // FLUXO-V3 §3: 6 fases de código em porte grande passam do teto (5) — RECUSA, nada gravado; a fase só de pontos de prova também recusa.
    const seis = await LP.chamarCompleto('definir_fases', { fases: [fase(1, em(1)), fase(2, em(2)), fase(3, em(3)), fase(4, em(4)), fase(5, em(5)), fase(6, em(6))], ...PLANO_BASE, spec_trivial: true })
    ok('(FLUXO-V3 §3) 6 fases de código em porte grande: RECUSA — "6 fases de código para porte grande, e o teto é 5", nada gravado', seis.erro && seis.texto.includes('6 fases de código para porte grande, e o teto é 5') && seis.texto.includes('ENTREGA TESTÁVEL') && LP.ativ().fases.length === 0, seis.texto)
    const comAmbiente = await LP.chamarCompleto('definir_fases', { fases: [fase(1, em(1)), fase(2, em(2)), fase(3, em(3)), fase(4, em(4)), fase(5, em(5)), { nome: 'Conferir em homologação', instrucao: 'Conferir o /versao em homologação.', teste: 'o /versao responde', depende: [5], atende: ['C2'], tipo: 'ambiente', comoProvar: 'GET /versao' }], ...PLANO_BASE, spec_trivial: true })
    ok('(FLUXO-V3 §3) 5 de código + 1 de ambiente cabem: a fase de ambiente não conta no teto', !comAmbiente.erro && LP.ativ().fases.length === 6, comAmbiente.texto)
    const pontos = await LP.chamarCompleto('definir_fases', { fases: [fase(1, em(1)), { ...fase(2, em(2)), nome: 'Pontos de prova da QA (data-testid)' }], ...PLANO_BASE, spec_trivial: true })
    ok('(FLUXO-V3 §3) fase só de pontos de prova: RECUSA ("entra na fase da tela")', pontos.erro && pontos.texto.includes('só de pontos de prova') && pontos.texto.includes('entra na fase da tela'), pontos.texto)
    // 4 fases em porte grande cabem: plano gravado, sem aviso do corte (o aviso de 27/10 ficou para a atividade sem porte).
    const quatro = [fase(1, em(1)), fase(2, { ...em(2), depende: [1] }), fase(3, { ...em(3), depende: [1] }), fase(4, { ...em(4), depende: [2, 3] })]
    const planoQuatro = await LP.chamarCompleto('definir_fases', { fases: quatro, ...PLANO_BASE, spec_trivial: true })
    ok('(11, FLUXO-V3) 4 fases em porte grande cabem: plano gravado, sem aviso do corte no retorno, no atividade.json nem no PLAN.md',
      !planoQuatro.erro && !planoQuatro.texto.includes('fases para porte') && LP.ativ().fases.length === 4 && LP.ativ().avisoDoCorte === undefined && !(LP.arquivo('PLAN.md') ?? '').includes('aviso do corte:'), planoQuatro.texto)
    ok('(12) 2 e 3 (mesma onda, arquivos diferentes) formam o grupo: "grupos que podem rodar juntos: [2,3]"; a 4 depende das duas e fica sozinha', planoQuatro.texto.includes('grupos que podem rodar juntos: [2,3]') && !planoQuatro.texto.includes('[2,3,4]') && JSON.stringify(LP.ativ().paralelizavel) === '[[2,3]]', planoQuatro.texto)
    ok('(12) cada dependência declarada entre fases que não compartilham arquivo é avisada: "fases 1 e 2 não compartilham arquivo citado: se a dependência é só de ordem, tire-a para rodarem juntas"', ['1 e 2', '1 e 3', '2 e 4', '3 e 4'].every((par) => planoQuatro.texto.includes(`fases ${par} não compartilham arquivo citado: se a dependência é só de ordem, tire-a para rodarem juntas`)), planoQuatro.texto)
    ok('(12) plano.json guarda paralelizavel [[2,3]] (válido) e o PLAN.md ganha a linha "paralelizáveis"', JSON.stringify(LP.json('plano.json').paralelizavel) === '[[2,3]]' && estado.validarPlano(LP.json('plano.json')).ok && (LP.arquivo('PLAN.md') ?? '').includes('paralelizáveis (sem arquivo citado em comum): [2,3]'), JSON.stringify(LP.json('plano.json')))
    // 3 fases em porte pequeno cabem: o plano refeito não leva aviso (o do plano anterior sai do atividade.json), e as três, sem dependência
    // e com arquivos diferentes, saem como UM grupo.
    const tres = await LP.chamar('definir_fases', { fases: [fase(1, em(1)), fase(2, em(2)), fase(3, em(3))], ...PLANO_BASE, spec_trivial: true })
    ok('(11) 3 fases em porte grande: sem aviso do corte — nem no retorno nem no atividade.json', !tres.includes('fases para porte') && LP.ativ().avisoDoCorte === undefined, tres)
    ok('(12) ...e as três (sem dependência, arquivos diferentes) saem como um grupo: "grupos que podem rodar juntos: [1,2,3]", sem aviso de dependência', tres.includes('grupos que podem rodar juntos: [1,2,3]') && !tres.includes('não compartilham') && JSON.stringify(LP.ativ().paralelizavel) === '[[1,2,3]]', tres)
    const mesmoArquivo = await LP.chamar('definir_fases', { fases: [fase(1, em(1)), fase(2, { ...em(2), instrucao: 'Criar o arquivo `feature2.txt` e acrescentar o texto da fase 2 em `feature1.txt`; só eles.' }), fase(3, em(3))], ...PLANO_BASE, spec_trivial: true })
    ok('(12) fases que citam o MESMO arquivo (a 1 e a 2 em feature1.txt) nunca saem no mesmo grupo: só [1,3] (a 2 conflita com a 1)', mesmoArquivo.includes('grupos que podem rodar juntos: [1,3]') && !mesmoArquivo.includes('[1,2') && !mesmoArquivo.includes('2,3') && JSON.stringify(LP.ativ().paralelizavel) === '[[1,3]]', mesmoArquivo)
    const quatroDeNovo = await LP.chamarCompleto('definir_fases', { fases: quatro, ...PLANO_BASE, spec_trivial: true })
    ok('(11) refeito com 4 fases: aceito, sem aviso (e o plano.json guarda os grupos outra vez)', !quatroDeNovo.erro && LP.ativ().avisoDoCorte === undefined && JSON.stringify(LP.json('plano.json').paralelizavel) === '[[2,3]]', quatroDeNovo.texto)
    // O cartão do gate: a linha do aviso vai em `decisoes` (o campo que o Jean lê) e no texto.
    const aprovada = await LP.chamar('aprovar_plano', { resumo: 'Quatro fases: cada uma entrega um arquivo; a 2 e a 3 podem rodar juntas, a 4 fecha. Cada uma tem o seu teste.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    const cartao = LP.perguntas.at(-1)
    ok('(11, FLUXO-V3) o cartão do gate sai sem a linha do aviso (o plano cabe no porte) e com a natureza declarada', cartao?.tipo === 'gate-plano' && cartao.decisoes === 'nada' && !cartao.texto.includes('aviso do corte:') && cartao.natureza === 'aprovacao' && cartao.rotulo === 'Aprovação · SPEC e plano' && aprovada.includes('O Jean aprovou'), JSON.stringify({ decisoes: cartao?.decisoes, natureza: cartao?.natureza, rotulo: cartao?.rotulo, aviso: cartao?.texto?.includes('aviso do corte'), aprovada: aprovada.slice(0, 200) }))

    // acrescentar_fase: as fases novas entram na conta (duas, depois da 4, com arquivos diferentes: outro grupo) e a dependência sem arquivo é avisada.
    const acrescentar = (n) => ({ nome: `Fase ${n} acrescentada`, instrucao: `Criar o arquivo \`feature${n}.txt\` com o texto da fase ${n}; só ele, nada mais.`, teste: 'rodar `node testar.mjs`: sai 0 e imprime ok', depende: [4], atende: ['C2'], padroes: [PADRAO_DO_LAB] })
    const acr = await LP.chamarCompleto('acrescentar_fase', { fases: [acrescentar(5), acrescentar(6)], motivo: 'o teste da fase 4 mostrou duas entregas que faltam no mesmo objetivo (C2)' })
    ok('(12) acrescentar_fase devolve os grupos recalculados com as fases novas: "[2,3], [5,6]", e avisa a dependência da 4 sem arquivo em comum', !acr.erro && acr.texto.includes('grupos que podem rodar juntos: [2,3], [5,6]') && acr.texto.includes('fases 4 e 5 não compartilham arquivo citado') && acr.texto.includes('fases 4 e 6 não compartilham arquivo citado'), acr.texto)
    ok('(12) ...atividade.json e plano.json guardam [[2,3],[5,6]]', JSON.stringify(LP.ativ().paralelizavel) === '[[2,3],[5,6]]' && JSON.stringify(LP.json('plano.json').paralelizavel) === '[[2,3],[5,6]]' && estado.validarPlano(LP.json('plano.json')).ok, JSON.stringify(LP.json('plano.json').paralelizavel))
    ok('(12, FLUXO-V3) ...e o plano aprovado segue sem aviso do corte (o teto por porte é recusa em definir_fases, não aviso)', LP.ativ().avisoDoCorte === undefined)
    // estado_da_atividade para o techlead mostra os grupos; o que já rodou sai do grupo (um grupo de uma fase só não é grupo).
    LP.papel({ papel: 'techlead' })
    const estado1 = await LP.chamar('estado_da_atividade')
    ok('(12) estado_da_atividade mostra "Grupos que podem rodar juntos … [2,3], [5,6]" e manda usar executar_fases', estado1.includes('Grupos que podem rodar juntos') && estado1.includes('[2,3], [5,6]') && estado1.includes('executar_fases'), estado1)
    await LP.chamar('executar_fase', { numero: 1 })
    await LP.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt criado' })
    await LP.chamar('executar_fase', { numero: 2 })
    await LP.chamar('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature2.txt criado' })
    const estado2 = await LP.chamar('estado_da_atividade')
    ok('(12) com a fase 2 ok, o grupo [2,3] some (sobra uma só) e [5,6] continua', !estado2.includes('[2,3]') && estado2.includes('Grupos que podem rodar juntos') && estado2.includes('[5,6]'), estado2)
    const descE = LP.servidor.instance._registeredTools.executar_fases.description
    const descD = LP.servidor.instance._registeredTools.definir_fases.description
    ok('(12) a descrição de executar_fases manda usar os grupos do plano (estado_da_atividade, plano.json paralelizavel); a de definir_fases explica os grupos e o aviso de dependência',
      descE.includes('estado_da_atividade') && descE.includes('paralelizavel') && descD.includes('grupos que podem rodar juntos') && descD.includes('tire-a para rodarem juntas') && descD.includes('RECUSA o plano acima do teto de fases de código do porte') && descD.includes('comoProvar') && descD.includes('OBRIGATÓRIO em toda fase que atende critério com'), descE.slice(-500))
  } finally {
    LP.limpar()
  }
}

console.log('\n(17) Item 22: trechos citados no plano, já lidos pelo harness no pacote do dev (±20 linhas, até 6 referências e 4 mil caracteres; inexistente e arquivo grande)')
{
  const LT = await laboratorio()
  try {
    mkdirSync(join(LT.proj, 'src'), { recursive: true })
    mkdirSync(join(LT.proj, 'testes'), { recursive: true })
    writeFileSync(join(LT.proj, 'src', 'exemplo.js'), Array.from({ length: 80 }, (_, i) => `linha ${i + 1} de exemplo`).join('\n') + '\n', 'utf8')
    writeFileSync(join(LT.proj, 'testes', 'grande.test.js'), Array.from({ length: 1000 }, (_, i) => `// caso ${String(i + 1).padStart(4, '0')}: ${'x'.repeat(28)}`).join('\n') + '\n', 'utf8')
    const kb = Math.round(readFileSync(join(LT.proj, 'testes', 'grande.test.js')).length / 1024)
    // Item 11 do PENDENCIAS-V2: um molde pequeno (< 8 KB) citado sem linha vai INTEIRO; um médio (entre 8 e 30 KB) só ganha o aviso.
    writeFileSync(join(LT.proj, 'src', 'molde.js'), Array.from({ length: 30 }, (_, i) => `// molde linha ${i + 1}`).join('\n') + '\n', 'utf8')
    writeFileSync(join(LT.proj, 'src', 'medio.js'), Array.from({ length: 300 }, (_, i) => `// medio ${String(i + 1).padStart(3, '0')} ${'m'.repeat(30)}`).join('\n') + '\n', 'utf8')
    const kbMedio = Math.round(readFileSync(join(LT.proj, 'src', 'medio.js')).length / 1024)
    LT.papel({ papel: 'arquiteta' })
    await LT.chamar('iniciar_atividade', { titulo: 'Trechos citados', objetivo: 'provar os trechos pré-lidos no pacote do dev', tipo: 'desenvolvimento', porte: 'pequeno' })
    await LT.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar os trechos pré-lidos no pacote do dev\n\n### Como saber que ficou certo\n\n- C1: quando a fase 1 entrega, o arquivo dela existe\n' })
    LT.papel({ papel: 'arquiteta', momento: 'plano' })
    const instrucao = 'Em `src/exemplo.js:30` e em `src/exemplo.js:60-61` acrescentar a linha nova, como `src/molde.js` faz (e não como `src/medio.js`); `src/sumiu.js:5` já não existe e `../fora.js:3` não conta; os casos de teste novos vão em `testes/grande.test.js`.'
    await LT.chamar('definir_fases', { fases: [fase(1, { atende: ['C1'], instrucao }), fase(2, { atende: ['C1'], depende: [1], instrucao })], ...PLANO_BASE, spec_trivial: true })
    await LT.chamar('aprovar_plano', { resumo: 'Duas fases com a mesma instrução, para ver o pacote do dev com e sem techlead. Cada uma tem o seu teste.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    LT.papel({ papel: 'techlead' })
    await LT.chamar('executar_fase', { numero: 1 })
    const pedido = LT.execucoes().at(-1).pedido
    ok('(22) o pacote do dev (techlead) traz "Trechos citados no plano (já lidos; use-os em vez de reler o arquivo inteiro)"', pedido.includes('Trechos citados no plano (já lidos; use-os em vez de reler o arquivo inteiro):'), pedido.slice(-1500))
    ok('(22) ...o trecho de src/exemplo.js:30 vai numerado, com ±20 linhas (10 a 50) e sem a linha 9', pedido.includes('src/exemplo.js:30') && pedido.includes('30| linha 30 de exemplo') && pedido.includes('10| linha 10 de exemplo') && !pedido.includes('linha 9 de exemplo'), pedido.slice(-1800))
    ok('(22) ...e o intervalo src/exemplo.js:60-61 (40 até o fim do arquivo, 80)', pedido.includes('src/exemplo.js:60-61') && pedido.includes('61| linha 61 de exemplo') && pedido.includes('80| linha 80 de exemplo'), pedido.slice(-1800))
    ok('(22) arquivo inexistente: "não encontrado"; caminho com ".." (fora do repositório) nunca é lido, também "não encontrado"', pedido.includes('`src/sumiu.js:5`: não encontrado') && pedido.includes('`../fora.js:3`: não encontrado'), pedido.slice(-1800))
    ok(`(22) arquivo grande citado SEM linha: só o aviso "arquivo de ${kb} KB: leia por trecho (\`grep -n\`, \`sed -n\`)", sem o conteúdo`, pedido.includes(`\`testes/grande.test.js\`: arquivo de ${kb} KB: leia por trecho (\`grep -n\`, \`sed -n\`)`) && !pedido.includes('caso 0500'), pedido.slice(-900))
    ok('(11) molde pequeno citado SEM linha (src/molde.js, < 8 KB) vai INTEIRO e numerado no bloco de trechos', pedido.includes('**`src/molde.js`** (inteiro: 30 linhas, 1 KB)') && pedido.includes(' 1| // molde linha 1') && pedido.includes('30| // molde linha 30'), pedido.slice(-2500))
    ok(`(11) arquivo de ${kbMedio} KB citado sem linha (acima de 8 KB): só o aviso "leia por trecho", sem o conteúdo`, pedido.includes(`\`src/medio.js\`: arquivo de ${kbMedio} KB: leia por trecho`) && !pedido.includes('// medio 150'), pedido.slice(-900))
    ok('(22) o bloco vem antes do status/pacote do harness e depois da instrução (o dev lê a instrução primeiro)', pedido.indexOf('Em `src/exemplo.js:30`') < pedido.indexOf('Trechos citados no plano') && (pedido.includes('Status da atividade') ? pedido.indexOf('Trechos citados no plano') < pedido.indexOf('Status da atividade') : true), pedido.slice(-2500))
    // Regra do teste (28/10): o `testes/grande.test.js` da montagem deste laboratório entra no diff como teste tocado além do decidido — justificado.
    await LT.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt criado', testes_extras_justificados: 'testes/grande.test.js é da montagem do laboratório, não do dev' })
    // O modo antigo (a Arquiteta conduz tudo) segue com o pedido de sempre, byte a byte.
    LT.papel({ papel: 'arquiteta' })
    await LT.chamar('executar_fase', { numero: 2 })
    ok('(22) o modo antigo (Arquiteta conduz, sem techlead) não ganha o bloco de trechos', !LT.execucoes().at(-1).pedido.includes('Trechos citados no plano'), LT.execucoes().at(-1).pedido.slice(-600))
    ok('(22)(11) a descrição de executar_fase explica os trechos citados (arquivo:linha, ±20 linhas, 6 referências, 16 mil caracteres, "não encontrado") e os moldes (menos de 8 KB inteiro, até 3)',
      /TRECHOS CITADOS[^]*arquivo:linha[^]*±20 linhas[^]*6 referências[^]*16 mil caracteres[^]*não encontrado[^]*MOLDES[^]*menos de 8 KB vai INTEIRO/.test(LT.servidor.instance._registeredTools.executar_fase.description))
  } finally {
    LT.limpar()
  }
  // Os tetos, direto na função pura (sem laboratório): 6 referências, 16 mil caracteres (item 11) e o corte avisado; e os moldes.
  const dirTrechos = mkdtempSync(join(tmpdir(), 'mikoshi-trechos-'))
  try {
    writeFileSync(join(dirTrechos, 'larga.js'), Array.from({ length: 300 }, (_, i) => `L${String(i + 1).padStart(3, '0')} ${'y'.repeat(94)}`).join('\n') + '\n', 'utf8')
    writeFileSync(join(dirTrechos, 'curta.js'), Array.from({ length: 200 }, (_, i) => `c${i + 1}`).join('\n') + '\n', 'utf8')
    for (const n of [1, 2, 3, 4]) writeFileSync(join(dirTrechos, `molde${n}.js`), Array.from({ length: 10 }, (_, i) => `m${n}-${i + 1}`).join('\n') + '\n', 'utf8')
    const citar = arquivosCitados
    const bloco = techleadMod.blocoDosTrechosCitados
    const sete = ['curta.js:5', 'curta.js:50', 'curta.js:90', 'curta.js:120', 'curta.js:150', 'curta.js:180', 'curta.js:195'].map((r) => `\`${r}\``).join(', ')
    const seis = bloco(`Ajustar ${sete}.`, [dirTrechos], citar)
    ok('(22) mais de 6 referências: lê só as 6 primeiras e diz quantas ficaram de fora', seis.includes('curta.js:180') && !seis.includes('curta.js:195') && seis.includes('(mais 1 referência(s) não lida(s): o teto é 6)'), seis.slice(-700))
    const duas = bloco('Ajustar `larga.js:100` e `larga.js:200`.', [dirTrechos], citar)
    ok('(11) duas referências de ~4 mil caracteres cada cabem no teto novo de 16 mil (antes cortava em 4 mil)', duas.includes('larga.js:200') && !duas.includes('caracteres de trechos acabou'), duas.slice(-400))
    const larga = bloco('Ajustar `larga.js:40`, `larga.js:100`, `larga.js:150`, `larga.js:200`, `larga.js:250` e `larga.js:280`.', [dirTrechos], citar)
    const conteudoLido = (larga.match(/^\s*\d+\| .*$/gm) ?? []).join('\n').length
    ok('(22)(11) o teto de 16 mil caracteres vale no TOTAL do conteúdo lido e o corte é avisado', conteudoLido <= 16000 && larga.includes('o teto de 16000 caracteres de trechos acabou'), `${conteudoLido} caracteres lidos\n${larga.slice(-400)}`)
    ok('(22) sem referência nenhuma (nem arquivo existente citado): bloco vazio — o pedido sai como sempre', bloco('Criar `nova.js` do zero; só ele.', [dirTrechos], citar) === '' && bloco('Sem nenhum arquivo citado.', [dirTrechos], citar) === '')
    ok('(22) referência além do fim do arquivo é dita, não inventada', bloco('Ajustar `curta.js:999`.', [dirTrechos], citar).includes('o arquivo só tem 200 linha(s)'))
    const quatroMoldes = bloco('Fazer como `molde1.js`, `molde2.js`, `molde3.js` e `molde4.js`.', [dirTrechos], citar)
    ok('(11) até 3 moldes inteiros por fase: o 4º fica de fora, com o aviso', quatroMoldes.includes('**`molde1.js`** (inteiro: 10 linhas') && quatroMoldes.includes('**`molde3.js`** (inteiro') && !quatroMoldes.includes('**`molde4.js`** (inteiro') && quatroMoldes.includes('`molde4.js`: 1 KB (o pedido já leva 3 arquivos inteiros): leia-o você'), quatroMoldes.slice(-500))
    ok('(11) o molde citado COM linha não se repete inteiro (vai só o trecho); CLAUDE.md citado como molde não vai (já está no system prompt)', !bloco('Veja `molde1.js:3`.', [dirTrechos], citar).includes('(inteiro') && bloco('Siga o `CLAUDE.md`.', [dirTrechos], citar) === '')
  } finally {
    rmSync(dirTrechos, { recursive: true, force: true })
  }
}

console.log('\n(A3) 15/11, avaliação de 14/11: review final SEM veredito não vale — nem zero achados, nem "segundo review final"')
{
  const LS3 = await laboratorio()
  try {
    LS3.papel({ papel: 'arquiteta' })
    await LS3.chamar('iniciar_atividade', { titulo: 'Review sem veredito', objetivo: 'provar que o revisor sem veredito não conta como review', tipo: 'desenvolvimento', porte: 'pequeno' })
    await LS3.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar que o revisor sem veredito não conta como review\n\n### Como saber que ficou certo\n\n- C1: quando a fase 1 entrega, o arquivo dela existe\n' })
    LS3.papel({ papel: 'arquiteta', momento: 'plano' })
    await LS3.chamar('definir_fases', { fases: [fase(1, { atende: ['C1'] })], ...PLANO_BASE, spec_trivial: true })
    await LS3.chamar('aprovar_plano', { resumo: 'Uma fase que entrega um arquivo, para provar o review sem veredito. A fase tem o seu teste.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    LS3.papel({ papel: 'techlead' })
    await LS3.chamar('executar_fase', { numero: 1 })
    await LS3.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt criado' })
    await LS3.chamar('entregar_para_qa')
    LS3.papel({ papel: 'arquiteta', momento: 'fechamento' })
    const rodar = (veredito) => {
      writeFileSync(join(LS3.base, 'veredito.txt'), veredito, 'utf8')
      return LS3.chamarCompleto('revisar_mudanca', { foco: 'o arquivo da fase existe e segue o padrão', caminhos: ['feature1.txt'], tipo: 'final' })
    }
    const ultimoEvento = () => LS3.eventos.filter((e) => e.event === 'review-veredito').at(-1)
    const sem = await rodar('Não consegui cumprir o hook de parada: há um contêiner vivo de outra sessão.')
    ok('(A3) o texto sem forma de veredito volta como "REVIEW SEM VEREDITO ... NÃO valeu", dizendo o que fazer (chamar de novo, aceito)',
      sem.texto.includes('REVIEW SEM VEREDITO') && sem.texto.includes('NÃO valeu') && sem.texto.includes('DE NOVO') && sem.texto.includes('não é "segundo review final"'), sem.texto)
    ok('(A3) ...o evento review-veredito sai com semVeredito: true e zero achados (a web não mostra "aprovou")', ultimoEvento()?.semVeredito === true && ultimoEvento()?.bloqueia === 0 && ultimoEvento()?.final === true, JSON.stringify(ultimoEvento()))
    const reviewSem = LS3.arquivo('REVIEW.md') ?? ''
    ok('(A3) ...o REVIEW.md diz "Sem veredito: o revisor não entregou o veredito (texto final: …)" e não tem o bloco de review final',
      reviewSem.includes('Sem veredito: o revisor não entregou o veredito (texto final: Não consegui cumprir o hook de parada') && !reviewSem.includes('## Veredito do revisor') && !reviewSem.includes('<!-- review-final -->'), reviewSem)
    ok('(A3) ...não conta como review final (totalReviewsFinais), nem grava suíte, nem achados', !(LS3.ativ().totalReviewsFinais ?? 0) && !LS3.ativ().achadosDoFinal?.length, JSON.stringify({ t: LS3.ativ().totalReviewsFinais, a: LS3.ativ().achadosDoFinal }))
    const real = await rodar('- [nit] feature1.txt:1 o cabeçalho poderia ser mais claro\nComo olhei: git diff.\nSuíte: rodada (1 teste, 0 vermelhos, node testar.mjs)')
    ok('(A3) a chamada seguinte é ACEITA e roda um revisor de verdade (não é recusada como "segundo review final")', !real.erro && !real.texto.includes('REVIEW SEM VEREDITO') && !real.texto.includes('um review final por atividade') && LS3.execucoes().filter((e) => e.somenteLeitura).length === 2, real.texto)
    const reviewReal = LS3.arquivo('REVIEW.md') ?? ''
    ok('(A3) ...agora sim vale: totalReviewsFinais 1, evento sem semVeredito, REVIEW.md com o veredito e sem o registro do "sem veredito"',
      LS3.ativ().totalReviewsFinais === 1 && ultimoEvento()?.semVeredito === undefined && reviewReal.includes('## Veredito do revisor') && !reviewReal.includes('Sem veredito:'), reviewReal)
  } finally {
    LS3.limpar()
  }
}

console.log('\n(18) Itens 13 e 23: uma rodada de correção por review (o anterior vale; 3º recusado; origem review recusada) e a baixa dos achados por arquivo:linha e por índice')
{
  const LF = await laboratorio()
  try {
    LF.papel({ papel: 'arquiteta' })
    await LF.chamar('iniciar_atividade', { titulo: 'Uma rodada de correção', objetivo: 'provar que o review final roda no máximo duas vezes', tipo: 'desenvolvimento', porte: 'pequeno' })
    await LF.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar que o review final roda no máximo duas vezes\n\n### Como saber que ficou certo\n\n- C1: quando a fase 1 entrega, o arquivo dela existe\n' })
    LF.papel({ papel: 'arquiteta', momento: 'plano' })
    await LF.chamar('definir_fases', { fases: [fase(1, { atende: ['C1'] })], ...PLANO_BASE, spec_trivial: true })
    await LF.chamar('aprovar_plano', { resumo: 'Uma fase que entrega um arquivo, para provar as regras do review final. A fase tem o seu teste.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    LF.papel({ papel: 'techlead' })
    await LF.chamar('executar_fase', { numero: 1 })
    await LF.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt criado' })
    await LF.chamar('entregar_para_qa')
    ok('(setup) a atividade está no fechamento ("revisao") e o arquivo da fase foi medido (arquivosTocados)', LF.ativ().estado === 'revisao' && JSON.stringify(LF.ativ().fases[0].arquivosTocados) === '["feature1.txt"]', JSON.stringify(LF.ativ().fases[0]))
    LF.papel({ papel: 'arquiteta', momento: 'fechamento' })
    const revisores = () => LF.execucoes().filter((e) => e.somenteLeitura).length
    const finalEm = (veredito) => {
      writeFileSync(join(LF.base, 'veredito.txt'), veredito, 'utf8')
      return LF.chamarCompleto('revisar_mudanca', { foco: 'o arquivo da fase existe e segue o padrão', caminhos: ['feature1.txt'], tipo: 'final' })
    }
    const risco = 'Risco: raro; dano pequeno; sem janela.'
    await finalEm(`- [corrige] feature1.txt:1 a primeira linha não segue o cabeçalho do projeto. ${risco}\n- [corrige] feature1.txt:7 o fim do arquivo não tem a quebra de linha padrão. ${risco}\n- [corrige] lib/util.js:12 a função cita um nome que não existe. ${risco}\nComo olhei: git diff.\n`)
    ok('(setup) o 1º final rodou (1 revisor, totalReviewsFinais 1) e deixou 3 achados em aberto', revisores() === 1 && LF.ativ().totalReviewsFinais === 1 && LF.ativ().achadosDoFinalAbertos === 3, JSON.stringify({ r: revisores(), t: LF.ativ().totalReviewsFinais, a: LF.ativ().achadosDoFinalAbertos }))

    // ---- item 23: baixa por arquivo:linha e por índice; a recusa lista os abertos com índice e `onde` ------------------------------
    mkdirSync(join(LF.pastaAtiva(), 'provas'), { recursive: true })
    writeFileSync(join(LF.pastaAtiva(), 'provas', 'ok.txt'), 'medido pela Arquiteta\n', 'utf8')
    const baixa = (achado) => ({ resultado: 'o arquivo da fase existe', consolidacao: 'nada a commitar neste teste', achados_resolvidos: [{ achado, tipo: 'evidencia', como: 'provas/ok.txt' }] })
    const ambigua = await LF.chamarCompleto('concluir_atividade', baixa('feature1.txt'))
    ok('(23) referência só pelo arquivo, com dois achados nele: ambígua, recusa listando os abertos com índice e "onde" (nada baixado)', ambigua.erro && ambigua.texto.includes('1. feature1.txt:1') && ambigua.texto.includes('2. feature1.txt:7') && ambigua.texto.includes('3. lib/util.js:12') && LF.ativ().achadosDoFinalAbertos === 3, ambigua.texto)
    const porLinha = await LF.chamarCompleto('concluir_atividade', baixa('./feature1.txt:7'))
    const resolvidos1 = (LF.ativ().achadosDoFinal ?? []).filter((x) => x.resolvido)
    ok('(23) achados_resolvidos casa por arquivo:linha do "onde" (também com "./"): baixa o feature1.txt:7 e só ele', resolvidos1.length === 1 && resolvidos1[0].linha === 7 && resolvidos1[0].resolvido.tipo === 'evidencia' && LF.ativ().achadosDoFinalAbertos === 2, JSON.stringify(resolvidos1))
    ok('(23) ...e o concluir segue recusando pelos 2 que sobraram, com a lista renumerada ("1. feature1.txt:1", "2. lib/util.js:12")', porLinha.erro && porLinha.texto.includes('1. feature1.txt:1') && porLinha.texto.includes('2. lib/util.js:12') && !porLinha.texto.includes('feature1.txt:7 —'), porLinha.texto)
    const porIndice = await LF.chamarCompleto('concluir_atividade', baixa('2'))
    const resolvidos2 = (LF.ativ().achadosDoFinal ?? []).filter((x) => x.resolvido)
    ok('(23) achados_resolvidos casa pelo ÍNDICE da lista em aberto: "2" é o lib/util.js:12 (a lista tinha sido renumerada)', resolvidos2.length === 2 && resolvidos2.some((x) => x.arquivo === 'lib/util.js') && LF.ativ().achadosDoFinalAbertos === 1 && porIndice.erro && porIndice.texto.includes('1. feature1.txt:1'), porIndice.texto)
    const inexistente = await LF.chamarCompleto('concluir_atividade', baixa('nada.js:9'))
    ok('(23) referência que não aponta nenhum achado: a recusa diz como apontar (número, arquivo:linha, trecho) e lista o que está em aberto', inexistente.erro && inexistente.texto.includes('não aponta um achado em aberto') && inexistente.texto.includes('arquivo:linha') && inexistente.texto.includes('1. feature1.txt:1') && LF.ativ().achadosDoFinalAbertos === 1, inexistente.texto)
    const emAberto = LF.ativ().achadosDoFinal.filter((x) => !x.resolvido)
    ok('(23) o trecho do texto continua valendo (6 caracteres ou mais); o número fora da lista, não', atividadesMod.indiceDoAchadoAberto(emAberto, 'cabeçalho do projeto') === 0 && atividadesMod.indiceDoAchadoAberto(emAberto, '9') >= emAberto.length)
    // O que decide se a atividade pode concluir (as travas do `concluir`, sem os gates do merge): o serviço lê o mesmo atividade.json.
    const svc = new atividadesMod.AtividadeService({ home: LF.base, projeto: { apelido: 'lab-agentes', pasta: LF.proj, host: 'local' }, aoMudar: () => {} })

    // ---- item 13 (a): só documentação mudou desde o final → "o anterior vale", sem revisor, e o concluir não exige ----------------
    const dataFutura = (min) => new Date(Date.now() + min * 60_000).toISOString()
    LF.gravarAtividade((a) => {
      a.fases[0].reaberturas = [{ em: dataFutura(1), motivo: 'ajustar o README da fase' }]
      a.fases[0].arquivosTocados = ['README.md', 'docs/uso.md']
      a.reviewFinalInvalidado = { em: dataFutura(1), fase: 1, motivo: 'fase reaberta para ajustar o README' }
    })
    ok('(13a) fase reaberta que só mexeu em documentação NÃO segura o concluir (impedimentoParaConcluir não exige o final que não vai rodar)', svc.impedimentoParaConcluir('nada a commitar neste teste') === null, svc.impedimentoParaConcluir('nada a commitar neste teste'))
    const antesDoVale = { r: revisores(), eventos: LF.eventos.filter((e) => e.event === 'review-veredito').length, total: LF.ativ().totalReviewsFinais }
    const vale = await LF.chamarCompleto('revisar_mudanca', { foco: 'o arquivo da fase existe e segue o padrão', caminhos: ['feature1.txt', 'README.md'], tipo: 'final' })
    ok('(13a) 2º final com só documentação mudada: "O review final anterior vale: só documentação mudou desde ele" — sem revisor, sem síntese, sem evento, sem contar como final',
      !vale.erro && vale.texto.includes('O review final anterior vale: só documentação mudou desde ele') && !vale.texto.includes('Síntese dos parciais') && revisores() === antesDoVale.r && LF.eventos.filter((e) => e.event === 'review-veredito').length === antesDoVale.eventos && LF.ativ().totalReviewsFinais === antesDoVale.total, vale.texto)
    ok('(13a) ...a marca "o final não viu a correção" cai (reviewFinalInvalidado apagado) e os achados do 1º final seguem como estavam (1 em aberto)', LF.ativ().reviewFinalInvalidado === undefined && LF.ativ().achadosDoFinalAbertos === 1)
    const valeDeNovo = await LF.chamarCompleto('revisar_mudanca', { foco: 'o arquivo da fase existe e segue o padrão', caminhos: ['feature1.txt'], tipo: 'final' })
    ok('(13a) nada mudou desde o final (nem documentação): também "o anterior vale" — o 2º final não é síntese de nada', !valeDeNovo.erro && valeDeNovo.texto.includes('O review final anterior vale') && revisores() === antesDoVale.r, valeDeNovo.texto)

    // ---- PENDENCIAS-V2 item 13 (28/10): UM review final por atividade. A correção que sai dele (acrescentar_fase origem review, uma
    // rodada) é conferida pela PRÓPRIA Arquiteta com `conferir_correcao`: a 1ª chamada devolve o diff das fases, a 2ª grava e dá baixa.
    // O 2º `revisar_mudanca` final é recusado; sem a conferência o `concluir` fica preso; conferida, passa.
    LF.gravarAtividade((a) => {
      // a reabertura de documentação de (13a) sai de cena: o que vale daqui em diante é a fase de correção de verdade
      delete a.fases[0].reaberturas
      a.fases[0].arquivosTocados = ['feature1.txt']
    })
    const correcao = await LF.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Corrigir o cabeçalho', instrucao: 'Acrescentar o cabeçalho do projeto na primeira linha de `feature1.txt`; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [1], atende: ['C1'], padroes: [PADRAO_DO_LAB] }], motivo: 'o review final apontou o cabeçalho do feature1.txt (C1)', origem: 'review' })
    ok('(13) depois do 1º final, acrescentar_fase origem review é ACEITA (a única rodada): fase 2 com origem review, a atividade volta ao techlead, e a resposta manda conferir com conferir_correcao, não rodar o review de novo',
      !correcao.erro && LF.ativ().fases.find((f) => f.numero === 2)?.origem === 'review' && LF.ativ().estado === 'executando' && correcao.texto.includes('conferir_correcao (fases: [2])') && !correcao.texto.includes('roda o review final outra vez'), correcao.texto)
    const cedo = await LF.chamarCompleto('conferir_correcao', { fases: [2] })
    ok('(13) conferir_correcao fora do fechamento (a fase ainda é do techlead, atividade em executando): recusa', cedo.erro && cedo.texto.includes('a correção se confere no FECHAMENTO'), cedo.texto)
    LF.papel({ papel: 'techlead' })
    await LF.chamar('executar_fase', { numero: 2 })
    await LF.chamar('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature2.txt criado' })
    const entregaDaCorrecao = await LF.chamar('entregar_para_qa')
    ok('(setup) a correção fechou ok e voltou ao fechamento ("revisao")', entregaDaCorrecao.includes('revisao') && LF.ativ().estado === 'revisao' && LF.ativ().fases[1].estado === 'ok', entregaDaCorrecao)
    const impedimentoPendente = svc.impedimentoParaConcluir('nada a commitar neste teste')
    ok('(13) com a correção fechada mas ainda por conferir, impedimentoParaConcluir pede conferir_correcao (fases: [2]) — não revisar_mudanca', typeof impedimentoPendente === 'string' && impedimentoPendente.includes('conferir_correcao (fases: [2])') && !impedimentoPendente.includes('revisar_mudanca'), impedimentoPendente)
    LF.papel({ papel: 'arquiteta', momento: 'fechamento' })
    const segundo = await finalEm(`- [nit] feature2.txt:1 nada grave\nComo olhei: git diff.\n`)
    ok('(13) o 2º revisar_mudanca final com código mudado (fase 2) é RECUSADO: "um review final por atividade; a correção se confere com conferir_correcao" — sem revisor, totalReviewsFinais segue 1',
      segundo.erro && segundo.texto.includes('um review final por atividade; a correção se confere com conferir_correcao') && segundo.texto.includes('fases: [2]') && revisores() === antesDoVale.r && LF.ativ().totalReviewsFinais === 1, segundo.texto)
    const diff = await LF.chamarCompleto('conferir_correcao', { fases: [2] })
    ok('(13) conferir_correcao 1ª chamada: o diff da fase 2 (feature2.txt), a verificação mecânica e os achados em aberto; nada gravado', !diff.erro && diff.texto.includes('### Fase 2') && diff.texto.includes('feature2.txt') && diff.texto.includes('1. feature1.txt:1') && !LF.ativ().conferenciaDaCorrecao, diff.texto.slice(0, 900))
    const pendenteOuInexistente = await LF.chamarCompleto('conferir_correcao', { fases: [9], conferido: 'fase que não existe' })
    ok('(13) fase que não existe: recusa', pendenteOuInexistente.erro && pendenteOuInexistente.texto.includes('não existe a fase 9'), pendenteOuInexistente.texto)
    LF.gravarAtividade((a) => {
      a.fases[1].verificacao = { nova_falha: true, resumo: '`node verificar.mjs lint` → 1 (antes 0, NOVO)', novas: [{ comando: 'node verificar.mjs lint', codigo: 1 }] }
    })
    const comFalhaNova = await LF.chamarCompleto('conferir_correcao', { fases: [2], conferido: 'o cabeçalho entrou na primeira linha do feature1.txt', achados_resolvidos: ['feature1.txt:1'] })
    ok('(13) 2ª chamada com falha NOVA na verificação mecânica da fase de correção: recusa, nada gravado, achado segue em aberto', comFalhaNova.erro && comFalhaNova.texto.includes('tem falha NOVA') && comFalhaNova.texto.includes('node verificar.mjs lint') && !LF.ativ().conferenciaDaCorrecao && LF.ativ().achadosDoFinalAbertos === 1, comFalhaNova.texto)
    LF.gravarAtividade((a) => {
      a.fases[1].verificacao = { nova_falha: false, resumo: '`node verificar.mjs lint` → 0 (antes 0)' }
    })
    ok('(20/11) a recusa da falha NOVA na conferência diz as saídas reais (reabrir pelo techlead, ou perguntar ao Jean; pendência não libera) sem ficar cortada', comFalhaNova.texto.includes('o techlead reexecuta a fase de correção') && comFalhaNova.texto.includes('perguntar_ao_jean') && comFalhaNova.texto.includes('NÃO libera') && comFalhaNova.texto.trim().endsWith('Nada foi gravado.'), comFalhaNova.texto)
    LF.gravarAtividade((a) => {
      a.fases[1].verificacao = { nova_falha: false, resumo: '`ensaio de API` → 1 (antes ?, não rodou por ambiente)', ensaio_ambiente: 'o ambiente não subiu: sem rede' }
    })
    const comAmbiente = await LF.chamarCompleto('conferir_correcao', { fases: [2] })
    ok('(20/11) conferir_correcao com o ensaio de ambiente na fase: nenhuma recusa por falha nova, e a linha da verificação diz que o ensaio não rodou por ambiente', !comAmbiente.erro && comAmbiente.texto.includes('ensaio não rodou por ambiente: o ambiente não subiu: sem rede') && !comAmbiente.texto.includes('FALHA NOVA'), comAmbiente.texto.slice(-900))
    LF.gravarAtividade((a) => {
      a.fases[1].verificacao = { nova_falha: false, resumo: '`node verificar.mjs lint` → 0 (antes 0)' }
    })
    const achadoErrado = await LF.chamarCompleto('conferir_correcao', { fases: [2], conferido: 'o cabeçalho entrou na primeira linha do feature1.txt', achados_resolvidos: ['nada.js:9'] })
    ok('(13) achados_resolvidos que não aponta achado em aberto: recusa listando os abertos (tudo ou nada)', achadoErrado.erro && achadoErrado.texto.includes('não aponta um achado em aberto') && achadoErrado.texto.includes('1. feature1.txt:1') && !LF.ativ().conferenciaDaCorrecao, achadoErrado.texto)
    const curto = await LF.chamarCompleto('conferir_correcao', { fases: [2], conferido: 'ok' })
    ok('(13) conferido curto demais ("ok"): recusa reparadora', curto.erro && curto.texto.includes('conferido'), curto.texto)
    const conferida = await LF.chamarCompleto('conferir_correcao', { fases: [2], conferido: 'o cabeçalho entrou na primeira linha do feature1.txt, como o CLAUDE.md pede; nada além disso mudou', achados_resolvidos: ['feature1.txt:1'] })
    const reviewMd = LF.arquivo('REVIEW.md') ?? ''
    ok('(13) 2ª chamada boa: grava "## Conferência da correção pela arquiteta" no REVIEW.md (fases, verificação, achado resolvido) e conferenciaDaCorrecao no atividade.json',
      !conferida.erro && conferida.texto.includes('conferência gravada em REVIEW.md') && reviewMd.includes('## Conferência da correção pela arquiteta (') && reviewMd.includes('**Fases de correção lidas (diff em fases/fase-N.diff):** 2') && reviewMd.includes('node verificar.mjs lint') && reviewMd.includes('feature1.txt:1 —') && JSON.stringify(LF.ativ().conferenciaDaCorrecao?.fases) === '[2]', conferida.texto + reviewMd.slice(-700))
    ok('(13) ...baixa no achado (resolvido.tipo "correcao", como "conferir_correcao (fases 2)"), nenhum em aberto, marca apagada, e o concluir deixa de ficar preso',
      LF.ativ().achadosDoFinalAbertos === 0 && LF.ativ().achadosDoFinal.find((x) => x.linha === 1 && x.arquivo === 'feature1.txt')?.resolvido?.tipo === 'correcao' && LF.ativ().achadosDoFinal.find((x) => x.linha === 1 && x.arquivo === 'feature1.txt').resolvido.como === 'conferir_correcao (fases 2)' && LF.ativ().reviewFinalInvalidado === undefined && svc.impedimentoParaConcluir('nada a commitar neste teste') === null, JSON.stringify(LF.ativ().achadosDoFinal))
    ok('(13) a resposta diz que nenhum achado sobrou e manda seguir para concluir', conferida.texto.includes('Nenhum achado do review final em aberto'), conferida.texto)
    // uma rodada só: a 2ª acrescentar_fase origem review (a correção já rodou e foi conferida) é recusada; o 3º revisar também
    const reviewRecusada = await LF.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Corrigir de novo', instrucao: 'Alinhar de novo o cabeçalho de `feature1.txt`; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C1'], padroes: [PADRAO_DO_LAB] }], motivo: 'sobrou um detalhe do cabeçalho do feature1.txt (C1)', origem: 'review' })
    ok('(13) depois da rodada de correção, acrescentar_fase com origem review é recusada: "uma rodada de correção por review; o resto é pendência" (nada acrescentado, estado intacto)',
      reviewRecusada.erro && reviewRecusada.texto.includes('uma rodada de correção por review; o resto é pendência') && reviewRecusada.texto.includes('registrar_pendencias') && reviewRecusada.texto.includes('perguntar_ao_jean') && LF.ativ().fases.length === 2 && LF.ativ().estado === 'revisao', reviewRecusada.texto)
    const semOrigem = await LF.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Corrigir de novo', instrucao: 'Alinhar de novo o cabeçalho de `feature1.txt`; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C1'], padroes: [PADRAO_DO_LAB] }], motivo: 'sobrou um detalhe do cabeçalho do feature1.txt (C1)' })
    ok('(13) ...também sem dizer a origem (em "revisao" o padrão é review)', semOrigem.erro && semOrigem.texto.includes('uma rodada de correção por review') && LF.ativ().fases.length === 2, semOrigem.texto)
    const terceiro = await finalEm(`- [nit] feature2.txt:1 nada grave\nComo olhei: git diff.\n`)
    ok('(13) outro revisar_mudanca final depois da conferência: "o anterior vale: a correção (fases 2) já foi conferida por você" — sem revisor', !terceiro.erro && terceiro.texto.includes('O review final anterior vale: a correção (fases 2) já foi conferida por você') && revisores() === antesDoVale.r && LF.ativ().totalReviewsFinais === 1, terceiro.texto)
    // Atividade LEGADA (sem agente): a regra de antes — o 2º final roda quando código mudou, e não há 3º (LIMITE_DE_REVIEWS_FINAIS_LEGADO).
    ok('(13) LIMITE_DE_REVIEWS_FINAIS é 1 (com agentes) e o legado segue em 2: limiteDeReviewsFinais({agente}) = 1, sem agente = 2', atividadesMod.LIMITE_DE_REVIEWS_FINAIS === 1 && atividadesMod.LIMITE_DE_REVIEWS_FINAIS_LEGADO === 2 && atividadesMod.limiteDeReviewsFinais({ agente: 'arquiteta' }) === 1 && atividadesMod.limiteDeReviewsFinais({}) === 2)
    const descR = LF.servidor.instance._registeredTools.revisar_mudanca.description
    ok('(13) a descrição de revisar_mudanca explica a regra (um review final por atividade, conferir_correcao, "o anterior vale", áreas do mapa, verificações da casa)', descR.includes('UM REVIEW FINAL POR ATIVIDADE') && descR.includes('conferir_correcao') && descR.includes('o review final anterior vale') && descR.includes('ÁREAS DO MAPA DE TESTES') && descR.includes('VERIFICAÇÕES DA CASA') && descR.includes('review-veredito'), descR.slice(-900))
    const descA = LF.servidor.instance._registeredTools.acrescentar_fase.description
    const descC = LF.servidor.instance._registeredTools.concluir_atividade.description
    const descK = LF.servidor.instance._registeredTools.conferir_correcao.description
    ok('(13)(23) acrescentar_fase diz que origem review é uma rodada e manda conferir_correcao; concluir_atividade diz como apontar o achado e que a correção sem conferência recusa; conferir_correcao explica as duas chamadas',
      descA.includes('uma rodada de correção por review; o resto é pendência') && descA.includes('conferir_correcao') && descC.includes('arquivo:linha') && descC.includes('índice') && descC.includes('conferir_correcao') && descK.includes('DUAS CHAMADAS') && descK.includes('20 mil') && descK.includes('600'), descA.slice(-600))
    ok('(13)(7) papeis.ts: o fechamento tem conferir_correcao; o techlead ganhou ver_tela (item 7 b)', papeis.FERRAMENTAS_POR_PAPEL['arquiteta-fechamento'].includes('conferir_correcao') && papeis.FERRAMENTAS_POR_PAPEL.techlead.includes('ver_tela') && !papeis.FERRAMENTAS_POR_PAPEL.techlead.includes('testar_na_tela'))
    ok('(7) a descrição de subir_preview diz ao techlead que a prova de critério é da QA e que ele só confere que subiu (ver_tela); a de ver_tela, que não se sonda endereço inventado', LF.servidor.instance._registeredTools.subir_preview.description.includes('a prova de critério é da QA; aqui você só confere que subiu') && LF.servidor.instance._registeredTools.ver_tela.description.includes('Não sonde a ferramenta com endereço inventado'))
  } finally {
    LF.limpar()
  }
}

// --- Item 14 do PENDENCIAS-V2 (REIN 27/10): fases em repositórios diferentes rodam juntas ------------------------------------------
// Na REIN de 27/10 as fases 1 (Api) e 2 (Web) eram independentes e rodaram em série (10 min) porque `executar_fases` recusava projeto
// com vários repositórios. Agora: repositórios DISTINTOS rodam juntos, cada um na sua pasta, sem worktree; dois do mesmo, recusados.
console.log('\n(19) Item 14: executar_fases num projeto com vários repositórios — repositórios distintos juntos, o mesmo repositório recusado; gruposEntreRepositorios')
{
  const raizMR = mkdtempSync(join(tmpdir(), 'mikoshi-multi-paralelo-'))
  const gitMR = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, stdio: 'pipe' })
  const proj = join(raizMR, 'rein')
  mkdirSync(join(proj, 'docs', '.IA'), { recursive: true })
  const repositorios = []
  for (const nome of ['api', 'web']) {
    const pasta = join(proj, nome)
    mkdirSync(pasta, { recursive: true })
    gitMR(pasta, 'init', '-q', '-b', 'main')
    writeFileSync(join(pasta, 'README.md'), `# ${nome}\n`, 'utf8')
    gitMR(pasta, 'add', '.')
    gitMR(pasta, 'commit', '-q', '-m', 'um')
    // A branch da atividade nasce de origin/<base> no ok do plano: cada repositório ganha um remoto nu.
    const bare = join(raizMR, 'remotos', `${nome}.git`)
    mkdirSync(join(raizMR, 'remotos'), { recursive: true })
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
    gitMR(pasta, 'remote', 'add', 'origin', bare)
    gitMR(pasta, 'push', '-q', 'origin', 'main')
    repositorios.push({ nome, pasta, branchBase: 'main' })
  }
  const LM = await laboratorio({ projeto: { apelido: 'lab-multi-paralelo', pasta: proj, host: 'local', repositorios } })
  try {
    const faseMR = (n, repositorio, extra = {}) => ({ nome: `Fase ${n} (${repositorio})`, instrucao: `Criar o arquivo \`feature${n}.txt\` com o texto da fase ${n}; só ele, nada mais.`, teste: `abrir feature${n}.txt e ver o texto da fase ${n} (sem comando)`, depende: [], atende: ['C1'], repositorio, ...extra })
    LM.papel({ papel: 'arquiteta' })
    // FLUXO-V3 §3: quatro fases de código cabem no porte grande (teto 5); verificação dispensa a PO em qualquer porte.
    const abertaMR = await LM.chamarCompleto('iniciar_atividade', { titulo: 'Paralelas entre repositórios', objetivo: 'rodar a fase da api e a do web juntas', tipo: 'verificacao', porte: 'grande' })
    ok('(14) a atividade abre no projeto com dois repositórios', !abertaMR.erro && !!LM.pastaAtiva(), abertaMR.texto)
    await LM.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nrodar a fase da api e a do web juntas\n\n### Como saber que ficou certo\n\n- C1: quando as fases rodam, cada repositório tem o seu arquivo\n' })
    const plano = await LM.chamarCompleto('definir_fases', { fases: [faseMR(1, 'api'), faseMR(2, 'web'), faseMR(3, 'api'), faseMR(4, 'web', { depende: [1, 2] })], teste_final: 'cada repositório tem o seu arquivo', criterios_aceite: 'api e web entregam juntos', escopo_de_teste: 'nada: teste seco', spec_trivial: true })
    ok('(14) o plano multi-repositório é gravado (4 fases: api, web, api, web)', !plano.erro && LM.ativ().fases.length === 4, plano.texto)
    const aprovado = await LM.chamar('aprovar_plano', { resumo: 'Quatro fases: api e web independentes, mais uma da api e uma que fecha. Cada uma entrega um arquivo.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    ok('(14) o ok do plano leva a "executando" com a branch da atividade em cada repositório', aprovado.includes('O Jean aprovou') && LM.ativ().estado === 'executando' && !!LM.ativ().branches?.api && !!LM.ativ().branches?.web, aprovado)
    LM.papel({ papel: 'techlead' })
    const mesmoRepo = await LM.chamarCompleto('executar_fases', { numeros: [1, 3] })
    ok('(14) duas fases do MESMO repositório (1 e 3, api): recusa — "no mesmo repositório, worktree; em multi-repositório só repositórios distintos"', mesmoRepo.erro && mesmoRepo.texto.includes('no mesmo repositório, worktree; em multi-repositório só repositórios distintos') && mesmoRepo.texto.includes('1 e 3 (api)') && LM.ativ().fases.every((f) => f.estado === 'pendente'), mesmoRepo.texto)
    const dependente = await LM.chamarCompleto('executar_fases', { numeros: [1, 4] })
    ok('(14) fase que depende de outra do conjunto (4 depende de 1 e 2, pendentes): recusa como no paralelo de sempre (a checagem de "pode começar" é a mesma da fase em série)', dependente.erro && dependente.texto.includes('fase 4:') && dependente.texto.includes('depende de 1') && LM.ativ().fases.every((f) => f.estado === 'pendente'), dependente.texto)
    const juntas = await LM.chamarCompleto('executar_fases', { numeros: [1, 2] })
    ok('(14) fases de repositórios DISTINTOS (1 api, 2 web) rodam juntas, cada uma na pasta do seu repositório, sem worktree', !juntas.erro && juntas.texto.includes('**Fase 1** (repositório api') && juntas.texto.includes('**Fase 2** (repositório web') && juntas.texto.includes('sem worktree nem merge') && existsSync(join(proj, 'api', 'feature1.txt')) && existsSync(join(proj, 'web', 'feature2.txt')) && !existsSync(join(proj, 'api', 'feature2.txt')) && !existsSync(join(LM.base, 'worktrees')), juntas.texto)
    const execsMR = LM.execucoes().slice(-2)
    ok('(14) cada dev rodou com cwd no seu repositório e com o aviso de que outros repositórios rodam ao mesmo tempo', execsMR.find((e) => e.n === '1')?.cwd === join(proj, 'api') && execsMR.find((e) => e.n === '2')?.cwd === join(proj, 'web') && execsMR.every((e) => e.sistema.includes('roda AO MESMO TEMPO que fases de OUTROS repositórios')) && execsMR.find((e) => e.n === '1')?.sistema.includes('(web)'), JSON.stringify(execsMR.map((e) => [e.n, e.cwd])))
    ok('(14) o pacote de CADA fase é só do repositório dela: a 1 tocou api/feature1.txt, a 2 tocou web/feature2.txt (snapshot, resumo e diff por fase)', juntas.texto.includes('Arquivos que ESTA fase tocou: `api/feature1.txt`') && juntas.texto.includes('Arquivos que ESTA fase tocou: `web/feature2.txt`') && (LM.arquivo('fases/fase-1.resumo.md') ?? '').includes('Fiz a fase 1') && (LM.arquivo('fases/fase-2.resumo.md') ?? '').includes('Fiz a fase 2') && LM.ativ().fases[0].arquivosTocados?.join() === 'api/feature1.txt' && LM.ativ().fases[1].arquivosTocados?.join() === 'web/feature2.txt', juntas.texto)
    ok('(14) ...o diff desta fase no pacote da 1 é só o da api, e o da 2 só o do web', /\*\*Fase 1\*\*[\s\S]*Diff desta fase[\s\S]*\+feature 1[\s\S]*---[\s\S]*\*\*Fase 2\*\*[\s\S]*Diff desta fase[\s\S]*\+feature 2/.test(juntas.texto) && !/\*\*Fase 1\*\*[\s\S]*?\+feature 2[\s\S]*?\*\*Fase 2\*\*/.test(juntas.texto), juntas.texto)
    ok('(14) eventos paralelo-inicio (com os repositórios) e paralelo-fim; prompts gravados para as duas', LM.eventos.some((e) => e.event === 'paralelo-inicio' && e.fases.join() === '1,2' && e.repositorios?.join() === 'api,web') && LM.eventos.some((e) => e.event === 'paralelo-fim' && e.fases.join() === '1,2') && (LM.arquivo('prompts/dev-fase-1-t1.md') ?? '').includes('- pasta: ' + join(proj, 'api')) && (LM.arquivo('prompts/dev-fase-2-t1.md') ?? '').includes('- pasta: ' + join(proj, 'web')))
    const j1 = await LM.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, veredito: 'feature1.txt na api; diff só da api' })
    const j2 = await LM.chamar('julgar_fase', { numero: 2, passou: true, diff_lido: true, veredito: 'feature2.txt no web; diff só do web' })
    ok('(14)(17) julgar_fase continua um por fase, e o pacote de cada uma conta como a observação dela', j1.includes('fase concluída') && j2.includes('fase concluída') && LM.ativ().fases[0].estado === 'ok' && LM.ativ().fases[1].estado === 'ok', j1 + j2)
    const descE = LM.servidor.instance._registeredTools.executar_fases.description
    ok('(14)(17) a descrição de executar_fases traz a regra do grupo pronto e a dos repositórios distintos', descE.includes('grupo PRONTO (todas as dependências dele ok) roda junto') && descE.includes('em série, por `executar_fase`, só o que o plano não agrupou') && descE.includes('só repositórios distintos'), descE.slice(-600))
  } finally {
    LM.limpar()
    rmSync(raizMR, { recursive: true, force: true })
  }
  // A função pura dos grupos entre repositórios (quem a liga ao plano é definir_fases/acrescentar_fase).
  const g = techleadMod.gruposEntreRepositorios
  const fasesMR = [{ numero: 1, repositorio: 'api' }, { numero: 2, repositorio: 'web' }, { numero: 3, repositorio: 'api' }, { numero: 4, repositorio: 'web', depende: [1, 2] }]
  ok('(14) gruposEntreRepositorios: mesma onda e repositórios distintos formam o grupo ([1,2]); a 3 (api, como a 1) fica fora; a 4 depende e fica sozinha', JSON.stringify(g(fasesMR)) === '[[1,2]]', JSON.stringify(g(fasesMR)))
  ok('(14) ...com um terceiro repositório na mesma onda, o grupo cresce ([1,2,3]); fase ok, de ambiente, de documentação ou na raiz do projeto nunca entra', JSON.stringify(g([...fasesMR.slice(0, 2), { numero: 3, repositorio: 'mobile' }])) === '[[1,2,3]]' && JSON.stringify(g([{ numero: 1, repositorio: 'api', estado: 'ok' }, { numero: 2, repositorio: 'web' }, { numero: 3, repositorio: 'projeto' }, { numero: 5, repositorio: 'mobile', tipo: 'ambiente' }, { numero: 6, repositorio: 'core', documentacao: true }])) === '[]')
}

// --- os puros do plano e do pacote ---------------------------------------------------------------------------------
console.log('\n(8) Funções puras: decidirQa, problemasDoPlano, statDoDiff, arquivos tocados')
{
  const spec = (provas) => ({ criterios: provas.map((p, i) => ({ id: `C${i + 1}`, texto: 't', provaPor: p })) })
  const q = triagemMod.decidirQa
  ok('decidirQa: tela/api + host → exigida', q(spec(['tela', 'codigo']), true).qa.exigida === true)
  ok('decidirQa: tela/api SEM host → não exigida, motivo diz que falta o host', q(spec(['tela']), false).qa.exigida === false && q(spec(['tela']), false).qa.motivo.includes('não declara host'))
  ok('decidirQa: só código → não exigida', q(spec(['codigo']), true).qa.exigida === false)
  ok('decidirQa: sem spec.json (fluxo antigo) → não exigida, com motivo', q(null, true).qa.exigida === false && q(null, true).qa.motivo.includes('sem spec.json'))
  // 07/11 (6.3): com critério de tela e host, dispensar a QA só depois de o Jean ser perguntado (opcoes.jeanDispensouAQa).
  ok('decidirQa: forçar exigida:false exige motivo', q(spec(['tela']), true, { exigida: false }).ok === false && q(spec(['tela']), true, { exigida: false, motivo: 'só código' }, { jeanDispensouAQa: true }).qa.exigida === false)
  ok('decidirQa: exigida:false com critério de tela e host, sem o Jean: recusa', q(spec(['tela']), true, { exigida: false, motivo: 'fica para depois' }).ok === false)
  ok('decidirQa: forçar exigida:true sem host ou sem critério de interface recusa', q(spec(['tela']), false, { exigida: true }).ok === false && q(spec(['codigo']), true, { exigida: true }).ok === false)
  const p = triagemMod.problemasDoPlano
  ok('problemasDoPlano: "code review da casa", conferir:telas e relatório de review recusam; fase normal passa', p([{ nome: 'Rodar o code review da casa' }]).length === 1 && p([{ nome: 'Telas', instrucao: 'rodar `npm run conferir:telas`' }]).length === 1 && p([{ nome: 'Review', instrucao: 'escrever o relatório de review em arquivo do repositório' }]).length === 1 && p([{ nome: 'Criar a rota', instrucao: 'Criar `api.js`' }]).length === 0)
  // 21/11 (A2): a fase é de review pelo que FAZ; citar "conferir:telas" num exemplo, ou numa fase de documentação, não é review.
  ok('problemasDoPlano (A2): instrução que só CITA conferir:telas / conferência visual num exemplo passa', p([{ nome: 'Podar o ARMADILHAS.md', instrucao: 'Tire os itens que o código já diz (ex.: como rodar conferir:telas, a conferência visual, capturas de tela).' }]).length === 0)
  ok('problemasDoPlano (A2): fase de documentação que cita conferir:telas passa, mesmo mandando "rodar"', p([{ nome: 'Podar o guia', documentacao: true, instrucao: 'Remova a linha que manda rodar `npm run conferir:telas`.' }]).length === 0)
  ok('problemasDoPlano (A2): o nome continua pegando (code review da casa, conferir:telas) e a instrução que MANDA rodar também', p([{ nome: 'Conferir:telas do Web' }]).length === 1 && p([{ nome: 'Rodar o code review da casa' }]).length === 1 && p([{ nome: 'Telas', instrucao: 'Execute a conferência visual das telas e anexe as capturas.' }]).length === 1 && p([{ nome: 'Telas', instrucao: 'Depois rode `npm run conferir:telas`.' }]).length === 1)
  // 21/11 (A1): escrita na pasta da atividade fora de provas/ — o envelope só deixa provas/; ler a pasta é livre.
  const esc = (instrucao, teste) => p([{ nome: 'Podar', instrucao, teste }])
  ok('problemasDoPlano (A1): "Grave a lista em /home/x/atividades/slug/podas/api.md" recusa e manda para provas/', esc('Grave a lista em /home/jean/atividades/poda-docs/podas/api.md.').length === 1 && esc('Grave a lista em /home/jean/atividades/poda-docs/podas/api.md.')[0].includes('provas/api.md'))
  ok('problemasDoPlano (A1): ~/atividades, redirecionamento (>) e o campo teste também', esc('Gere a saída em ~/atividades/poda-docs/lista.txt').length === 1 && esc('Liste os itens', 'grep -n x docs/a.md > /home/jean/atividades/poda-docs/saida.txt').length === 1)
  ok('problemasDoPlano (A1): "pasta da atividade, em `podas/`" recusa; em `provas/` passa', esc('Grave a lista na pasta da atividade, em `podas/api.md`.').length === 1 && esc('Grave a lista na pasta da atividade, em `provas/api.md`.').length === 0)
  ok('problemasDoPlano (A1): gravar em provas/ passa; LER SPEC.md, PLAN.md e o caderno da pasta passa', esc('Grave a lista em /home/jean/atividades/poda-docs/provas/api.md.').length === 0 && esc('Leia /home/jean/atividades/poda-docs/SPEC.md e o PLAN.md em ~/atividades/poda-docs/PLAN.md antes de podar.').length === 0 && esc('Grave a lista de itens podados conforme /home/jean/atividades/poda-docs/SPEC.md').length === 0 && esc('Confira com `cat /home/jean/atividades/poda-docs/PLAN.md`', 'grep -c x /home/jean/atividades/poda-docs/SPEC.md').length === 0)
  ok('problemasDoPlano (A1): fase sem caminho da atividade passa', esc('Grave a lista em docs/podas/api.md do repositório.').length === 0)
  ok('problemasDoPlano: fase documentacao com nome normal passa (a documentação do plano de /exec-* e da .IA)', p([{ nome: 'Registrar a armadilha', instrucao: 'escrever em docs/.IA/ARMADILHAS.md', documentacao: true }]).length === 0)
  const stat = techleadMod.statDoDiff('diff --git a/x.txt b/x.txt\n--- a/x.txt\n+++ b/x.txt\n@@ -1 +1,2 @@\n-a\n+b\n+c\n')
  ok('statDoDiff: arquivo, +/- e o total', stat.includes('x.txt | +2 -1') && stat.includes('1 arquivo(s) alterado(s), +2 -1'), stat)
  const bloco = (n, t) => `diff --git a/${n} b/${n}\n--- a/${n}\n+++ b/${n}\n@@ -0,0 +1 @@\n+${t}\n`
  ok('arquivosTocadosNaFase: só o que mudou desde o snapshot anterior', techleadMod.arquivosTocadosNaFase(bloco('a.txt', '1'), bloco('a.txt', '1') + bloco('b.txt', '2')).join() === 'b.txt')
  // G.29 melhorias por agente, bloco 1: os puros dos padrões e da comparação da verificação.
  ok('ehPadraoNenhum: só "nenhum: <porquê>" com porquê; padroesDeFato tira os nenhum e os vazios', estado.ehPadraoNenhum('nenhum: sem convenção') && estado.ehPadraoNenhum('  Nenhum:  porque sim') && !estado.ehPadraoNenhum('nenhum') && !estado.ehPadraoNenhum('nenhum:') && !estado.ehPadraoNenhum('CLAUDE.md: nenhum arquivo novo') && estado.padroesDeFato(['a: b', 'nenhum: x', ' ', undefined].filter((x) => x !== undefined)).join() === 'a: b')
  const vt = (campo, valor) => techleadMod.problemaDosPadroes((input, tetos) => { const v = input[Object.keys(tetos)[0]]; return typeof v === 'string' && v.length > 200 ? `${Object.keys(tetos)[0]}: grande` : null }, valor, 'fases[0]')
  ok('problemaDosPadroes: ausente e dentro do teto passam; mais de 6 itens recusa; item acima do teto recusa', vt('p', undefined) === null && vt('p', ['a: b']) === null && /7 itens/.test(vt('p', Array(7).fill('a: b'))) && /padroes\[1\]/.test(vt('p', ['a: b', 'x'.repeat(250)])))
  // G29 melhorias por agente, itens 11, 12, 13, 19 e 23: os puros.
  const corte = triagemMod.avisoDoCorteDoPlano
  ok('(11) avisoDoCorteDoPlano: pequeno até 3, médio até 6, grande até 10; acima, o aviso "N fases para porte X: uma fase é o que um teste prova…"; porte desconhecido não avisa',
    corte(3, 'pequeno') === null && corte(6, 'medio') === null && corte(10, 'grande') === null && corte(2, undefined) === null && corte(40, 'enorme') === null &&
      corte(4, 'pequeno').startsWith('4 fases para porte pequeno: uma fase é o que um teste prova') && corte(7, 'medio').startsWith('7 fases para porte medio:') && corte(11, 'grande').startsWith('11 fases para porte grande:') && corte(9, 'medio').includes('até 6'))
  const cam = (txt) => triagemMod.caminhosDaInstrucao(txt, arquivosCitados)
  ok('(12) caminhosDaInstrucao: arquivos entre crases ou soltos e diretórios (src/, bin/, docs/…); versão ("1.2.3"), abreviatura e exemplo de comando não contam; normaliza ./ e maiúsculas',
    JSON.stringify(cam('Em `src/Formatar.js` e ./bin/tarefa.js, versão 1.2.3 (e.g. a 2.0); rode `node testes/x.js`.')) === JSON.stringify(['src/formatar.js', 'bin/tarefa.js']) &&
      JSON.stringify(cam('Mexer só em `src/` e em docs/guia.')) === JSON.stringify(['src/', 'docs/guia/']) && cam('Sem nenhum caminho aqui.').length === 0, JSON.stringify(cam('Em `src/Formatar.js` e ./bin/tarefa.js, versão 1.2.3 (e.g. a 2.0); rode `node testes/x.js`.')))
  const se = triagemMod.caminhosSeSobrepoem
  ok('(12) caminhosSeSobrepoem: o mesmo arquivo (também api/x.ts × x.ts), diretório que contém o arquivo; arquivos diferentes e diretórios irmãos não',
    se('a.js', 'a.js') && se('api/x.ts', 'x.ts') && se('src/', 'src/a.js') && se('src/a.js', 'src/') && !se('a.js', 'b.js') && !se('src/', 'bin/b.js') && !se('src/a.js', 'src/ab.js') && !se('xa.js', 'a.js'))
  const f = (numero, instrucao, extra = {}) => ({ numero, instrucao, depende: [], ...extra })
  const pz = (fases, foco) => triagemMod.paralelizavelDoPlano(fases, arquivosCitados, foco)
  const cadeia = pz([f(1, 'Criar `a.js`.'), f(2, 'Criar `b.js`.', { depende: [1] }), f(3, 'Criar `c.js`.', { depende: [1] }), f(4, 'Criar `d.js`.', { depende: [2, 3] })])
  ok('(12) paralelizavelDoPlano: 2 e 3 (mesma onda, arquivos diferentes) são um grupo; a 4 depende das duas; cada dependência sem arquivo em comum é avisada',
    JSON.stringify(cadeia.grupos) === '[[2,3]]' && cadeia.avisos.length === 4 && cadeia.avisos[0] === 'fases 1 e 2 não compartilham arquivo citado: se a dependência é só de ordem, tire-a para rodarem juntas', JSON.stringify(cadeia))
  ok('(12) ...arquivo em comum separa (a 2 e a 3 citam b.js); diretório que contém o arquivo também; dependência com arquivo em comum não é avisada',
    JSON.stringify(pz([f(1, 'Criar `a.js`.'), f(2, 'Criar `b.js`.', { depende: [1] }), f(3, 'Ajustar `b.js` e `c.js`.', { depende: [1] })]).grupos) === '[]' &&
      JSON.stringify(pz([f(1, 'Criar `src/a.js`.'), f(2, 'Mexer em `src/`.'), f(3, 'Criar `bin/c.js`.')]).grupos) === '[[1,3]]' &&
      pz([f(1, 'Criar `a.js`.'), f(2, 'Ajustar `a.js` de novo.', { depende: [1] })]).avisos.length === 0)
  ok('(12) ...fase sem arquivo citado, de ambiente, de documentação ou só-comentário nunca entra em grupo; fase já ok conta como dependência satisfeita e sai',
    JSON.stringify(pz([f(1, 'Ler o ambiente e relatar.'), f(2, 'Criar `b.js`.'), f(3, 'Criar `c.js`.', { tipo: 'ambiente' }), f(4, 'Escrever `README.md`.', { documentacao: true }), f(5, 'Ajustar comentário em `e.js`.', { so_comentario: true })]).grupos) === '[]' &&
      JSON.stringify(pz([f(1, 'Criar `a.js`.', { estado: 'ok' }), f(2, 'Criar `b.js`.', { depende: [1] }), f(3, 'Criar `c.js`.', { depende: [1] })]).grupos) === '[[2,3]]')
  ok('(12) ...só as fases do mesmo repositório se agrupam; "foco" limita o aviso às fases novas; e o texto dos grupos sai "[2,3], [5,6]"',
    JSON.stringify(pz([f(1, 'Criar `a.js`.', { repositorio: 'api' }), f(2, 'Criar `b.js`.', { repositorio: 'web' })]).grupos) === '[]' &&
      pz([f(1, 'Criar `a.js`.'), f(2, 'Criar `b.js`.', { depende: [1] }), f(3, 'Criar `c.js`.', { depende: [2] })], [3]).avisos.length === 1 && triagemMod.textoDosGrupos([[2, 3], [5, 6]]) === '[2,3], [5,6]')
  const sp = (...provas) => ({ criterios: provas.map((p, i) => ({ id: `C${i + 1}`, texto: 't', provaPor: p })) })
  const cp = triagemMod.problemasDeComoProvar
  ok('(19) problemasDeComoProvar: fase que atende critério tela/api sem comoProvar → recusa por fase ("fase N atende C2 (api) sem comoProvar: diga a chamada ou os passos de tela, o dado de entrada e o que deve aparecer"); código, "nada", comoProvar dito e sem spec passam',
    cp([{ nome: 'x', atende: ['C1', 'C2'] }], sp('codigo', 'api')).join() === 'fase 1 ("x") atende C2 (api) sem comoProvar: diga a chamada ou os passos de tela, o dado de entrada e o que deve aparecer' &&
      // item 5: C2 é tela, então o comoProvar dito precisa da rota (sem ela seria mais uma recusa)
      cp([{ atende: ['C1'] }, { atende: 'nada' }, { atende: [] }, { atende: ['C2'], comoProvar: 'abrir /versao e ver 200' }, { atende: 'C2, C1' }], sp('codigo', 'tela')).length === 1 && cp([{ atende: ['C1'] }], sp('tela', 'tela')).length === 1 && cp([{ atende: ['C1'] }], null).length === 0 && cp([{ atende: ['C9'] }], sp('tela')).length === 0)
  const at = atividadesMod
  const aberto = (arquivo, linha, texto) => ({ arquivo, linha, texto })
  const abertos = [aberto('src/a.js', 12, 'o nome da função não existe'), aberto('src/a.js', 40, 'falta o teste do caso vazio'), aberto('README.md', null, 'o exemplo está errado'), aberto(null, null, 'critério relatado, não medido')]
  const ix = (ref, escolhidos) => at.indiceDoAchadoAberto(abertos, ref, new Set(escolhidos ?? []))
  ok('(23) indiceDoAchadoAberto: número da lista ("2", "#2", "achado 2"), arquivo:linha (com ./ e maiúsculas, também faixa), arquivo sozinho só quando único, trecho do texto (6+ caracteres)',
    ix('2') === 1 && ix('#3') === 2 && ix('Achado 4') === 3 && ix('src/a.js:12') === 0 && ix('./SRC/a.js:40') === 1 && ix('a.js:40') === 1 && ix('src/a.js:10-14') === 0 && ix('README.md') === 2 && ix('src/a.js') === -1 && ix('falta o teste') === 1 && ix('não medido') === 3 && ix('abc') === -1 && ix('src/b.js:1') === -1)
  ok('(23) ...um achado já escolhido não é apontado de novo (dois no mesmo arquivo:linha pegam um de cada vez); a lista tem índice e "onde"',
    at.indiceDoAchadoAberto([aberto('x.js', 1, 'primeiro achado'), aberto('x.js', 1, 'segundo achado')], 'x.js:1', new Set([0])) === 1 &&
      at.listaDosAchadosAbertos(abertos).split('\n').join('|') === '1. src/a.js:12 — o nome da função não existe|2. src/a.js:40 — falta o teste do caso vazio|3. README.md — o exemplo está errado|4. (sem arquivo) — critério relatado, não medido', at.listaDosAchadosAbertos(abertos))
  const final = '2026-10-27T10:00:00.000Z'
  const depois = '2026-10-27T11:00:00.000Z'
  const mc = (fases, extra = {}) => documentacaoMod.mudancaDeCodigoDesdeOFinal({ fases, ultimoReviewFinalEm: final, ...extra })
  const ok1 = { numero: 1, nome: 'a', estado: 'ok', arquivosTocados: ['src/a.js'] }
  ok('(13) mudancaDeCodigoDesdeOFinal: nada mudou → sem código; fase acrescentada ou reaberta depois do final com arquivo de código → código; só documentação → sem código',
    mc([ok1]).codigo === false &&
      mc([ok1, { numero: 2, nome: 'b', estado: 'ok', acrescentadaEm: depois, arquivosTocados: ['src/b.js', 'README.md'] }]).codigo === true &&
      mc([{ ...ok1, reaberturas: [{ em: depois }] }]).fases.join() === '1' &&
      mc([ok1, { numero: 2, nome: 'b', estado: 'ok', acrescentadaEm: depois, arquivosTocados: ['README.md', 'docs/uso.md', 'docs/.IA/decisoes/x.md'] }]).codigo === false)
  ok('(13) ...fase acrescentada ANTES do final não conta; documentacao/so_comentario não contam; sem arquivosTocados medidos (modo antigo) conta como código; fase não ok conta; reviewFinalInvalidado aponta a fase; sem final ainda: código',
    mc([ok1, { numero: 2, nome: 'b', estado: 'ok', acrescentadaEm: '2026-10-27T09:00:00.000Z', arquivosTocados: ['src/b.js'] }]).codigo === false &&
      mc([{ numero: 2, nome: 'b', estado: 'ok', acrescentadaEm: depois, documentacao: true, arquivosTocados: ['src/b.js'] }, { numero: 3, nome: 'c', estado: 'ok', acrescentadaEm: depois, so_comentario: true, arquivosTocados: ['src/c.js'] }]).codigo === false &&
      mc([ok1, { numero: 2, nome: 'b', estado: 'ok', acrescentadaEm: depois }]).codigo === true && mc([ok1, { numero: 2, nome: 'b', estado: 'pendente' }]).codigo === true &&
      mc([ok1], { reviewFinalInvalidado: { fase: 1 } }).codigo === true && mc([{ ...ok1, arquivosTocados: ['README.md'] }], { reviewFinalInvalidado: { fase: 1 } }).codigo === false && documentacaoMod.mudancaDeCodigoDesdeOFinal({ fases: [ok1] }).codigo === true)
  ok('(13) ...o .txt solto (requirements.txt) é código para esta decisão (como na recusa de fase só de documento), mas o .txt de docs/ não',
    mc([{ numero: 2, nome: 'b', estado: 'ok', acrescentadaEm: depois, arquivosTocados: ['requirements.txt'] }]).codigo === true && mc([{ numero: 2, nome: 'b', estado: 'ok', acrescentadaEm: depois, arquivosTocados: ['docs/notas.txt'] }]).codigo === false)
  const base = [{ comando: 'a', codigo: 0, linhas: [] }, { comando: 'b', codigo: 1, linhas: [] }, { comando: 'c', codigo: 0, linhas: [] }]
  const dir = mkdtempSync(join(tmpdir(), 'mikoshi-verif-'))
  const cmp = techleadMod.fecharVerificacao(dir, 7, base, [{ comando: 'a', codigo: 2, linhas: ['erro em a'] }, { comando: 'b', codigo: 1, linhas: ['b segue'] }, { comando: 'c', codigo: 0, linhas: [] }, { comando: 'd', codigo: 1, linhas: ['d sem base'] }])
  ok('fecharVerificacao: NOVO = passava antes (ou sem base) e falha agora; "já falhava" = a base também falhava', cmp.verificacao.nova_falha === true && cmp.verificacao.novas.map((n) => n.comando).join() === 'a,d' && cmp.verificacao.antigas.map((n) => n.comando).join() === 'b' && cmp.resultados.map((r) => r.antes).join() === '0,1,0,' , JSON.stringify(cmp))
  ok('...tudo verde: sem nova_falha, sem bloco de aviso; o JSON do "depois" fica gravado', techleadMod.fecharVerificacao(dir, 8, base.slice(0, 1), [{ comando: 'a', codigo: 0, linhas: [] }]).verificacao.nova_falha === false && existsSync(join(dir, 'verificacao-fase-8.depois.json')))
  rmSync(dir, { recursive: true, force: true })
}

// --- G.29 melhorias por agente, blocos 4 e 5 (itens 14 a 17 e 20) -----------------------------------------------------------
// Os laboratórios abaixo são independentes de L (cada um tem o próprio HOME temporário); ficam aqui só para a ordem do arquivo.
{
  const poMod = await import(bundlar('src/main/agentes/ferramentas-po.ts', 'po'))
  const qaMod = await import(bundlar('src/main/agentes/ferramentas-qa.ts', 'qa'))
  const navegadorMod = await import(bundlar('src/main/navegador.ts', 'navegador'))
  const SPEC_SEM_EXPERIENCIA = SPEC.slice(0, SPEC.indexOf('\n## Experiência')) + '\n'
  const PROVAS = [{ id: 'C1', provaPor: 'tela' }, { id: 'C2', provaPor: 'api' }, { id: 'C3', provaPor: 'codigo' }]
  const SO_CODIGO = [{ id: 'C1', provaPor: 'codigo' }, { id: 'C2', provaPor: 'codigo' }, { id: 'C3', provaPor: 'codigo' }]
  const DECISAO_DE_PRODUTO = 'tarefa arquivada não pode ser concluída nem editada, porque o Jean quer congelá-la'
  const abrirComoPo = async (lab, spec) => {
    lab.papel({ papel: 'po' })
    await lab.chamar('iniciar_atividade', { titulo: 'Versão na tela', objetivo: 'mostrar a versão do web e da api na tela inicial', tipo: 'desenvolvimento', porte: 'medio' })
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: spec })
  }

  // =====================================================================================================================
  console.log('\n(P1) Bloco 4 — itens 14, 15 e 17: a PO decide comportamento, escreve a Experiência e fala a língua do usuário')
  // =====================================================================================================================
  const LP = await laboratorio()
  try {
    await abrirComoPo(LP, SPEC_SEM_EXPERIENCIA)
    // (14) decisão com estrutura
    const tecnica = await LP.chamarCompleto('aprovar_spec', { ...SPEC_OK, decisoes: ['arquivada vira um quarto estado da tarefa, para reaproveitar a guarda que já existe em `tarefas.js:160`', DECISAO_DE_PRODUTO], criterios_prova: PROVAS })
    ok('(14) aprovar_spec (PO) recusa decisão com arquivo e "estado": diz qual decisão, o que achou e para onde vai o como; só a 1 (a 2 é comportamento); o Jean não é acordado',
      tecnica.erro && tecnica.texto.includes('decisão 1 fala de estrutura') && tecnica.texto.includes('caminho de arquivo "tarefas.js"') && tecnica.texto.includes('a palavra "estado"') && tecnica.texto.includes("seção 'Perguntas para a Arquiteta'") && tecnica.texto.includes('deixe aqui o comportamento') && !tecnica.texto.includes('decisão 2') && LP.perguntas.length === 0, tecnica.texto)
    const varias = await LP.chamarCompleto('aprovar_spec', { ...SPEC_OK, decisoes: ['usar data_arquivamento na lista', 'chamar arquivar() ao clicar', 'a coluna Arquivadas fica à direita', 'TarefaService.arquivar decide'], criterios_prova: PROVAS })
    ok('(14) ...snake_case, função(), "coluna" e PascalCase.método também: as quatro de uma vez, cada uma com o número', varias.erro && [1, 2, 3, 4].every((n) => varias.texto.includes(`decisão ${n} fala de estrutura`)) && varias.texto.includes('"data_arquivamento"') && varias.texto.includes('"arquivar()"') && varias.texto.includes('a palavra "coluna"') && varias.texto.includes('"TarefaService"'), varias.texto)
    const nada = await LP.chamarCompleto('aprovar_spec', { ...SPEC_OK, decisoes: ['nada'], criterios_prova: PROVAS })
    ok('(14) ...["nada"] e a decisão de comportamento passam por esta trava (o erro que sobra é o da Experiência, o próximo)', nada.erro && !nada.texto.includes('fala de estrutura') && nada.texto.includes('Experiência'), nada.texto)

    // (15) a seção Experiência
    const semExp = await LP.chamarCompleto('aprovar_spec', { ...SPEC_OK, decisoes: [DECISAO_DE_PRODUTO], criterios_prova: PROVAS })
    ok('(15) com critério tela/api e SEM a seção Experiência: recusa dizendo que C1, C2 se provam por tela/API e que a seção não existe, com o molde; o Jean não é acordado',
      semExp.erro && semExp.texto.includes('C1, C2 se prova por tela ou API') && semExp.texto.includes('A SPEC.md não tem essa seção') && semExp.texto.includes('## Experiência') && semExp.texto.includes('Cenários:') && semExp.texto.includes('Nada foi enviado ao Jean') && LP.perguntas.length === 0, semExp.texto)
    await LP.chamar('registrar_atividade', { secao: 'SPEC — Experiência', texto: '## Experiência\nA pessoa abre a tela inicial e vê a versão.' })
    const incompleta = await LP.chamarCompleto('aprovar_spec', { ...SPEC_OK, decisoes: [DECISAO_DE_PRODUTO], criterios_prova: PROVAS })
    ok('(15) seção presente mas incompleta: diz TUDO o que falta (fluxo numerado, textos entre aspas, o que muda, cenário de C1, C2) e traz o molde',
      incompleta.erro && incompleta.texto.includes('está incompleta') && incompleta.texto.includes('o fluxo passo a passo') && incompleta.texto.includes('entre aspas') && incompleta.texto.includes('o que muda em cada tela') && incompleta.texto.includes('um cenário "quando … então …" para C1, C2') && incompleta.texto.includes('Fluxo: 1.'), incompleta.texto)
    await LP.chamar('registrar_atividade', { secao: 'SPEC — Experiência', texto: 'Fluxo: 1. A pessoa abre a tela inicial. 2. Lê a linha da versão.\nO que ela lê: "Versão: web 1.2.3 · api 4.5.6" e "api indisponível".\nO que muda em cada tela: a tela inicial ganha a linha de versão.\nC1: quando a Maria abre a tela inicial, então ela vê a versão do web e a da api.\nC2: quando o suporte chama a rota de versão, então a api devolve as duas versões.\n' })
    const meio = await LP.chamarCompleto('aprovar_spec', { ...SPEC_OK, decisoes: [DECISAO_DE_PRODUTO], criterios_prova: [{ id: 'C1', provaPor: 'tela' }, { id: 'C2', provaPor: 'api' }, { id: 'C3', provaPor: 'tela' }] })
    ok('(15) ...a última seção Experiência vale (a revisão é acrescentada no fim); C3 virou tela e não tem cenário: recusa só por ele', meio.erro && meio.texto.includes('um cenário "quando … então …" para C3') && !meio.texto.includes('o fluxo passo a passo') && !meio.texto.includes('para C1'), meio.texto)
    await LP.chamar('registrar_atividade', { secao: 'SPEC — Perguntas para a Arquiteta', texto: '## Perguntas para a Arquiteta\n- arquivada é um estado novo da tarefa ou um marcador à parte?\n- onde guardar a data de arquivamento?' })
    // C4 (Frente C, avaliação de 30/10): a PO olha a experiência antes de aprovar uma SPEC com critério de tela — um GET na API do lab basta.
    await LP.chamar('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${LP.api.porta}/versao` })
    const aprovada = await LP.chamarCompleto('aprovar_spec', { ...SPEC_OK, decisoes: [DECISAO_DE_PRODUTO], criterios_prova: PROVAS })
    ok('(15) com a Experiência completa o gate abre (uma pergunta gate-spec) e a atividade vai a "plano"', !aprovada.erro && aprovada.texto.includes('O Jean aprovou a SPEC') && LP.perguntas.length === 1 && LP.perguntas[0].tipo === 'gate-spec' && LP.ativ().estado === 'plano', aprovada.texto)
    const sj = estado.validarSpec(LP.json('spec.json'))
    ok('(15) spec.json válido, com `experiencia` (o texto da seção: fluxo, textos, cenários)', sj.ok && typeof sj.valor.experiencia === 'string' && sj.valor.experiencia.includes('Fluxo: 1.') && sj.valor.experiencia.includes('C2: quando o suporte chama a rota') && !sj.valor.experiencia.startsWith('##'), JSON.stringify(sj))
    ok('(14) spec.json: `perguntasParaArquiteta` com as duas perguntas da seção (o que o prompt de abertura do plano lê por ler spec.json)', sj.ok && sj.valor.perguntasParaArquiteta?.length === 2 && sj.valor.perguntasParaArquiteta[0].includes('estado novo da tarefa') && sj.valor.perguntasParaArquiteta[1].includes('data de arquivamento'), JSON.stringify(sj.valor?.perguntasParaArquiteta))
    ok('(17) critérios na língua do usuário (os de sempre): nenhum aviso na resposta', !aprovada.texto.includes('língua do desenvolvedor'), aprovada.texto)
    const base = { tipo: 'desenvolvimento', porte: 'medio', objetivo: 'arquivar tarefas', dentro: ['x'], fora: [], criterios: [{ id: 'C1', texto: 'quando x, então y', provaPor: 'tela' }], contrato: { muda: false }, decidiSozinha: [], aprovadaEm: new Date().toISOString() }
    ok('spec.json: sem os campos novos (de antes do bloco 4) continua válido, e não ganha chave vazia', estado.validarSpec(base).ok && !('experiencia' in estado.validarSpec(base).valor) && !('perguntasParaArquiteta' in estado.validarSpec(base).valor))
    ok('spec.json: `experiencia` e `perguntasParaArquiteta` com o tipo errado são recusados, dizendo o campo', estado.validarSpec({ ...base, experiencia: 5 }).erro?.includes('experiencia') && estado.validarSpec({ ...base, perguntasParaArquiteta: 'x' }).erro?.includes('perguntasParaArquiteta') && estado.validarSpec({ ...base, experiencia: 'texto', perguntasParaArquiteta: ['a'] }).ok)
  } finally {
    LP.limpar()
  }

  // (14) a seção "Decidi sozinha" do SPEC.md e (17) o aviso, com critérios só de código (a Experiência não é exigida)
  const LQ = await laboratorio()
  try {
    const SPEC_TECNICA = '## Objetivo\n\narquivar tarefas\n\n### Como saber que ficou certo\n\n- C1: quando rodo arquivar sem id, o programa sai com código 1 e nada é gravado\n- C2: quando abro a lista, vejo só as ativas\n- C3: tarefas.js recusa concluir tarefa arquivada\n'
    await abrirComoPo(LQ, SPEC_TECNICA)
    await LQ.chamar('registrar_atividade', { secao: 'SPEC — Decidi sozinha', texto: '## Decidi sozinha\n- arquivada vira um estado novo da tarefa em tarefas.js' })
    const daSecao = await LQ.chamarCompleto('aprovar_spec', { ...SPEC_OK, decisoes: [DECISAO_DE_PRODUTO], criterios_prova: SO_CODIGO })
    ok('(14) a seção "Decidi sozinha" do SPEC.md passa pela mesma régua: recusa dizendo o item da seção, antes do Jean', daSecao.erro && daSecao.texto.includes('item 1 da seção "Decidi sozinha" do SPEC.md fala de estrutura') && LQ.perguntas.length === 0, daSecao.texto)
    await LQ.chamar('registrar_atividade', { secao: 'SPEC — Decidi sozinha', texto: '## Decidi sozinha\n- tarefa arquivada não pode ser concluída nem editada' })
    const aprovadaQ = await LQ.chamarCompleto('aprovar_spec', { ...SPEC_OK, decisoes: [DECISAO_DE_PRODUTO], criterios_prova: SO_CODIGO })
    ok('(14) ...corrigida (a última seção vale), o gate abre', !aprovadaQ.erro && aprovadaQ.texto.includes('O Jean aprovou a SPEC') && LQ.perguntas.length === 1, aprovadaQ.texto)
    ok('(15) só critérios de código: a seção Experiência NÃO é exigida, e o spec.json não ganha `experiencia`', !('experiencia' in LQ.json('spec.json')) && !('perguntasParaArquiteta' in LQ.json('spec.json')))
    ok('(17) AVISA (não recusa) o critério que cita código de saída e arquivo: C1 e C3, não o C2; diz que detalhe técnico é prova do plano',
      aprovadaQ.texto.includes('Critério na língua do desenvolvedor (não recusei)') && aprovadaQ.texto.includes('C1 cita código de saída') && aprovadaQ.texto.includes('C3 cita arquivo "tarefas.js"') && !aprovadaQ.texto.includes('C2 cita') && aprovadaQ.texto.includes('vai para o plano da Arquiteta como PROVA'), aprovadaQ.texto)
  } finally {
    LQ.limpar()
  }

  // sem PO (a Arquiteta escreve a própria SPEC): nenhuma das travas da PO vale
  const LA = await laboratorio()
  try {
    const SPEC_TECNICA = '## Objetivo\n\narquivar tarefas\n\n### Como saber que ficou certo\n\n- C1: quando rodo arquivar sem id, o programa sai com código 1\n- C2: quando abro a lista, vejo só as ativas\n- C3: o código novo tem um teste que passa\n'
    await abrirComoPo(LA, SPEC_TECNICA)
    LA.papel({ papel: 'arquiteta', momento: 'plano' })
    const daArquiteta = await LA.chamarCompleto('aprovar_spec', { ...SPEC_OK, decisoes: ['arquivada vira um quarto estado da tarefa em tarefas.js'], criterios_prova: PROVAS })
    ok('fora da perna da PO (a Arquiteta): decisão com estrutura, critério tela sem Experiência e critério técnico NÃO são barrados nem avisados', !daArquiteta.erro && daArquiteta.texto.includes('O Jean aprovou a SPEC') && !daArquiteta.texto.includes('língua do desenvolvedor') && !('experiencia' in LA.json('spec.json')), daArquiteta.texto)
  } finally {
    LA.limpar()
  }

  // =====================================================================================================================
  console.log('\n(P2) Bloco 4 — item 16: o discovery da PO é pela experiência (observar_projeto sem código, envelope observador-po, chamar_api de leitura)')
  // =====================================================================================================================
  const chamadasDoObservador = []
  const LO = await laboratorio({ observador: async (a) => (chamadasDoObservador.push(a), { resultado: '**Resposta:** ok', custoUsd: 0, leituras: [] }) })
  try {
    LO.papel({ papel: 'po' })
    const recusaCodigo = async (comandos) => LO.chamarCompleto('observar_projeto', { objetivo: 'como arquivar funciona hoje', comandos })
    const r1 = await recusaCodigo(['cat src/tarefas.js'])
    ok('(16) observar_projeto (PO) recusa comando que lê código-fonte: "a PO olha o produto, não o código: pergunte à Arquiteta", aponta a seção Perguntas e o ver_tela; nenhum observador abriu',
      r1.erro && r1.texto.includes('a PO olha o produto, não o código: pergunte à Arquiteta') && r1.texto.includes('comando 1 da lista') && r1.texto.includes('Perguntas para a Arquiteta') && r1.texto.includes('ver_tela') && chamadasDoObservador.length === 0, r1.texto)
    // 14/11 (E9): `cat docs/a.md | head` passou a valer (leituras se encadeiam); o encadeamento recusado aqui é o pipe para quem não é filtro.
    const outras = [['grep -rn arquivar src/'], ['grep -rn arquivar bin/'], ['grep -rn arquivar'], ['npm test'], ['cat README.md', 'cat src/x.js'], ['git diff'], ['cat .IA/environment/ambientes.json'], ['cat docs/a.md | xargs cat']]
    const respostas = []
    for (const c of outras) respostas.push(await recusaCodigo(c))
    ok('(16) ...grep em src/ e bin/, grep sem caminho, npm test, um comando de código no meio da lista, git diff, a .IA/environment e o pipe para um não-filtro: todos recusados', respostas.every((r) => r.erro && r.texto.includes('a PO olha o produto')) && respostas[4].texto.includes('comando 2 da lista') && chamadasDoObservador.length === 0, respostas.map((r) => r.texto.slice(0, 160)).join('\n'))
    const bons = await LO.chamarCompleto('observar_projeto', { objetivo: 'o que o README e os docs dizem de arquivar', comandos: ['cat README.md', 'grep -rn Arquivar docs/produto', 'cat resources/lang/pt/messages.php', 'git log --oneline -5'] })
    ok('(16) ...README, grep em docs/, texto de interface e git log passam, SEM ter gasto a conta de "observações sem atividade" (as 8 recusas antes não contaram: o limite é 3); o observador recebeu daPO e nenhum comando de teste',
      !bons.erro && chamadasDoObservador.length === 1 && chamadasDoObservador[0].daPO === true && chamadasDoObservador[0].comandosDeTeste.length === 0 && chamadasDoObservador[0].comandos.length === 4, bons.texto)
    LO.papel({ papel: 'arquiteta', momento: 'plano' })
    const daArquiteta = await LO.chamarCompleto('observar_projeto', { objetivo: 'ler o código', comandos: ['cat src/tarefas.js'] })
    ok('(16) a Arquiteta continua lendo código (a trava é da perna da PO): o observador dela roda sem daPO', !daArquiteta.erro && chamadasDoObservador.length === 2 && !chamadasDoObservador[1].daPO, daArquiteta.texto)
    ok('(16) a descrição do observar_projeto diz o que a PO lê e manda para ver_tela/chamar_api', LO.servidor.instance._registeredTools.observar_projeto.description.includes('PARA A PO') && LO.servidor.instance._registeredTools.observar_projeto.description.includes('ver_tela'))

    // chamar_api só leitura para a PO
    LO.papel({ papel: 'po' })
    await LO.chamar('iniciar_atividade', { titulo: 'Versão na tela', objetivo: 'mostrar a versão do web e da api na tela inicial', tipo: 'desenvolvimento', porte: 'medio' })
    const url = `http://127.0.0.1:${LO.api.porta}/versao`
    const antes = LO.api.acessos.length
    const post = await LO.chamarCompleto('chamar_api', { metodo: 'POST', url, corpo: { x: 1 } })
    ok('(16) chamar_api (PO) recusa POST antes de qualquer conexão: "a PO só consulta"; nenhuma pasta de prova', post.erro && post.texto.includes('a PO só consulta') && post.texto.includes('GET ou HEAD') && LO.api.acessos.length === antes && !existsSync(join(LO.pastaAtiva(), 'provas')), post.texto)
    const outros = []
    for (const metodo of ['PUT', 'PATCH', 'DELETE', 'OPTIONS']) outros.push(await LO.chamarCompleto('chamar_api', { metodo, url }))
    ok('(16) ...PUT, PATCH, DELETE e OPTIONS também (só GET e HEAD)', outros.every((r) => r.erro && r.texto.includes('a PO só consulta')) && LO.api.acessos.length === antes)
    const get = await LO.chamarCompleto('chamar_api', { metodo: 'GET', url, esperar: { status: 200, contem: '1.2.3' } })
    const head = await LO.chamarCompleto('chamar_api', { metodo: 'HEAD', url })
    ok('(16) ...GET e HEAD funcionam para a PO (host da ficha), gravando a prova em provas/qa/', !get.erro && !head.erro && get.texto.includes('Conferência passou') && LO.api.acessos.slice(antes).join() === 'GET /versao,HEAD /versao' && existsSync(join(LO.pastaAtiva(), 'provas', 'qa', '1', 'resposta.json')), get.texto + head.texto)
    LO.papel({ papel: 'qa' })
    const qaPost = await LO.chamarCompleto('chamar_api', { metodo: 'POST', url, corpo: { x: 1 } })
    ok('(16) a QA continua podendo POST (a restrição é só da PO)', !qaPost.erro && LO.api.acessos.at(-1) === 'POST /versao', qaPost.texto)
  } finally {
    LO.limpar()
  }

  // o observador de verdade (sessão filha): papel `observador-po` e o contrato da PO vão para a ponte-trabalho
  const LS = await laboratorio()
  try {
    LS.papel({ papel: 'po' })
    const daPo = await LS.chamarCompleto('observar_projeto', { objetivo: 'o que o README diz', comandos: ['cat README.md'] })
    const execPo = LS.execucoes().at(-1)
    ok('(16) a sessão do observador da PO vai à ponte com papel "observador-po", somente leitura e o contrato "Você serve à PO"', !daPo.erro && execPo?.papel === 'observador-po' && execPo.somenteLeitura === true && execPo.serveAPo === true, JSON.stringify(execPo)?.slice(0, 400))
    LS.papel({ papel: 'arquiteta', momento: 'plano' })
    await LS.chamarCompleto('observar_projeto', { objetivo: 'o que o README diz', comandos: ['cat README.md'] })
    const execArq = LS.execucoes().at(-1)
    ok('(16) ...e a da Arquiteta segue com papel "observador" e o contrato de sempre', execArq?.papel === 'observador' && execArq.serveAPo === false, JSON.stringify(execArq)?.slice(0, 300))
  } finally {
    LS.limpar()
  }

  // o envelope: as leituras de pista do observador da PO (Read, Grep, Bash) passam pela mesma régua
  const decPo = (ferramenta, entrada) => envelopeMod.decidir(ferramenta, entrada, { raiz: '/home/jean', somenteLeitura: true, papel: 'observador-po', cwd: '/home/jean/proj' })
  const decObs = (ferramenta, entrada) => envelopeMod.decidir(ferramenta, entrada, { raiz: '/home/jean', somenteLeitura: true, papel: 'observador', cwd: '/home/jean/proj' })
  const acaoDe = (d) => d.acao
  ok('envelope (observador-po): Read de código (src/tarefas.js) é recusado com "a PO olha o produto, não o código"', acaoDe(decPo('Read', { file_path: '/home/jean/proj/src/tarefas.js' })) === 'estacionar' && decPo('Read', { file_path: '/home/jean/proj/src/tarefas.js' }).motivo.includes('a PO olha o produto, não o código: pergunte à Arquiteta'))
  ok('envelope (observador-po): Read de README, docs/produto, texto de interface e template de tela passa', ['/home/jean/proj/README.md', '/home/jean/proj/docs/produto/arquivar.md', '/home/jean/proj/docs/.IA/produto/regras.md', '/home/jean/proj/locales/pt.json', '/home/jean/proj/resources/views/tarefas.blade.php', '/home/jean/proj/src/components/Lista.vue'].every((f) => acaoDe(decPo('Read', { file_path: f })) === 'liberar'))
  ok('envelope (observador-po): .IA/environment, package.json e src/hooks/x.ts são recusados', ['/home/jean/proj/docs/.IA/environment/navegador.json', '/home/jean/proj/package.json', '/home/jean/proj/src/hooks/x.ts'].every((f) => acaoDe(decPo('Read', { file_path: f })) === 'estacionar'))
  ok('envelope (observador-po): Bash grep/cat em src/ e bin/ recusados; grep em docs/ e cat de README passam', acaoDe(decPo('Bash', { command: 'grep -rn arquivar src/' })) === 'estacionar' && acaoDe(decPo('Bash', { command: 'cat bin/tarefa.js' })) === 'estacionar' && acaoDe(decPo('Bash', { command: 'grep -rn Arquivar docs/produto' })) === 'liberar' && acaoDe(decPo('Bash', { command: 'cat README.md' })) === 'liberar')
  ok('envelope (observador-po): Grep sem path (lê o projeto todo) recusado; com path em docs/ passa; Glob (só nomes) passa', acaoDe(decPo('Grep', { pattern: 'arquivar' })) === 'estacionar' && acaoDe(decPo('Grep', { pattern: 'arquivar', path: '/home/jean/proj/docs' })) === 'liberar' && acaoDe(decPo('Grep', { pattern: 'arquivar', path: '/home/jean/proj/src' })) === 'estacionar' && acaoDe(decPo('Glob', { pattern: 'src/**/*.js' })) === 'liberar')
  ok('envelope (observador-po): escrever continua recusado (a trava de só leitura vem antes); o observador comum continua lendo código', acaoDe(decPo('Write', { file_path: '/home/jean/proj/docs/x.md', content: 'x' })) === 'estacionar' && acaoDe(decObs('Read', { file_path: '/home/jean/proj/src/tarefas.js' })) === 'liberar' && acaoDe(decObs('Bash', { command: 'grep -rn arquivar src/' })) === 'liberar')

  // as funções puras: a régua do que a PO lê
  const pode = (c) => poMod.avaliarComandoDaPO(c, '/home/jean/proj') === null
  const casosDe = (lista) => lista.map(([c, esperado]) => `${esperado === pode(c) ? '' : 'ERRADO '}${c}`).filter((x) => x.startsWith('ERRADO')).join(' | ')
  const tabela = [
    ['cat README.md', true], ['cat src/tarefas.js', false], ['grep -rn arquivar src/', false], ['grep -rn "Arquivar" docs/', true], ['grep -n -A 2 Salvar resources/lang/pt/messages.php', true],
    ['grep -rn x', false], ['head -n 20 docs/produto/x.md', true], ['sed -n 1,20p docs/a.md', true], ['sed -n 1,20p src/a.js', false], ['ls src', true], ['find . -name "*.md"', true], ['find . -exec rm {} +', false],
    ['git log --oneline -5', true], ['git log -p', false], ['git show HEAD', false], ['git status --short', true], ['npm test', false], ['cat .IA/environment/ambientes.json', false], ['cat docs/.IA/state/x.md', true],
    ['cat resources/views/tarefas.blade.php', true], ['cat src/components/Lista.tsx', true], ['cat src/hooks/useX.ts', false], ['cat /home/jean/proj/README.md', true], ['cat /home/jean/proj/src/a.js', false],
    // 14/11 (E9): `cat docs/a.md | head` passou a valer — leituras se encadeiam, e depois do `|` vem filtro sem arquivo
    ['grep -rn "x" locales/', true], ['cat locales/pt.json', true], ['cat package.json', false], ['cat tarefas.js', false], ['wc -l README.md', true], ['cat docs/a.md | head', true], ['cat docs/a.md > /tmp/x', false], ['cat ../outro/README.md', false]
  ]
  ok('ferramentas-po: a tabela de comandos (cat/grep/sed/head/ls/find/git/npm) bate com a régua do item 16', casosDe(tabela) === '', casosDe(tabela))
  // 14/11 (ponto 5 da avaliação da semana, E9): encadear leituras permitidas, `2>/dev/null` fora antes de separar as palavras, e o que a
  // plataforma registrou da atividade (SPEC, historico, QA, pendencias) em ~/backlog/<slug> e ~/atividades/<slug>.
  const tabelaE9 = [
    ['cat docs/a.md | head -n 5', true], ['ls docs; cat README.md', true], ['cat README.md && grep -n x docs/a.md', true], ['cat README.md || cat docs/a.md', true], ['grep -rn x docs 2>/dev/null', true],
    ['grep -rn x docs 2>/dev/null | wc -l', true], ['cat docs/a.md 2>&1 | grep -c Salvar', true], ['cat docs/a.md | grep -n Salvar | sort | uniq -c', true], ["cat docs/a.md | awk '{print $1}'", true],
    ["cat docs/a.md | sed -n '1,5p'", true], ['cat docs/a.md | cut -d: -f1 | sort -u', true], ['cat docs/a.md | tail -n +3', true], ['ls docs\ncat README.md', true],
    ['cat ~/backlog/s1/SPEC.md', true], ['cat ~/atividades/s1/historico.md', true], ['cat ~/backlog/s1/QA.md', true], ['cat ~/backlog/s1/pendencias.json', true], ['cat /home/jean/atividades/s1/pendencias.json', true],
    ['grep -rn Arquivar ~/backlog/s1 --include=*.md', true], ["grep -rn x ~/atividades/s1 --include='*.md'", true], ['grep -rn x ~/backlog/s1 --include *.md 2>/dev/null | head', true],
    // o que continua fora
    ['cat docs/a.md | cat src/a.js', false], ['cat docs/a.md | grep x src/a.js', false], ['cat docs/a.md | grep -r x', false], ['cat docs/a.md | grep -f padroes.txt', false], ['cat docs/a.md | sort -o saida', false],
    ["cat docs/a.md | awk 'BEGIN{system(\"touch x\")}'", false], ["cat docs/a.md | awk '{print > \"x\"}'", false], ["cat docs/a.md | sed 'w x'", false], ['cat docs/a.md | sed -i s/a/b/', false],
    ['cat docs/a.md | awk -f p.awk', false], ['cat docs/a.md | tee x', false], ['cat docs/a.md | xargs cat', false], ['ls docs; cat src/a.js', false], ['cat README.md && npm test', false],
    ['cat docs/a.md > /tmp/x', false], ['cat $(ls docs)', false], ['cat docs/a.md &', false], ['cat docs/a.md |', false], ['(cat docs/a.md)', false], ['cat docs/a.md 2>/tmp/erro', false],
    ['grep -rn x ~/backlog/s1', false], ['grep -rn x ~/backlog/s1 --include=*.js', false], ['grep -rn x ~/backlog/s1 --include=*.md --include=*.ts', false], ['cat ~/backlog/s1/atividade.json', false],
    ['cat ~/backlog/s1/../outro/SPEC.md', false], ['cat ~/backlog/s1/.env', false]
  ]
  ok('ferramentas-po (E9): encadear leituras, 2>/dev/null e o backlog/atividades da PO', casosDe(tabelaE9) === '', casosDe(tabelaE9))
  ok('ferramentas-po (E9): Grep só em .md numa pasta do backlog passa; sem o filtro, não', poMod.avaliarLeituraDaPO('Grep', { pattern: 'x', path: '/home/jean/backlog/s1', glob: '*.md' }, '/home/jean/proj') === null && poMod.avaliarLeituraDaPO('Grep', { pattern: 'x', path: '/home/jean/backlog/s1' }, '/home/jean/proj') !== null)
  ok('ferramentas-po: a recusa de caminho diz a razão (código-fonte × fora do que a PO lê × .IA/environment)', poMod.razaoDeRecusaDoCaminho('src/tarefas.js').includes('código-fonte') && poMod.razaoDeRecusaDoCaminho('package.json').includes('fora de README') && poMod.razaoDeRecusaDoCaminho('docs/.IA/environment/x.json').includes('environment') && poMod.razaoDeRecusaDoCaminho('docs/produto/x.md') === null)
  ok('ferramentas-po: motivosDeEstrutura acha arquivo, pasta de código, função, snake_case e as palavras do modelo de dados; comportamento e "tarefa(s)" não', poMod.motivosDeEstrutura('mexer em src/lib/x e bin/y').length >= 1 && poMod.motivosDeEstrutura('rodar tarefa()').join().includes('tarefa()') && poMod.motivosDeEstrutura('a tabela e o enum').length === 1 && poMod.motivosDeEstrutura('a lista mostra tarefa(s) arquivada(s) e some ao concluir').length === 0 && poMod.motivosDeEstrutura(DECISAO_DE_PRODUTO).length === 0)

  // =====================================================================================================================
  console.log('\n(P3) Bloco 5 — item 20: ver_tela (foto e texto de uma URL) e a ficha de QA lida pela ponte')
  // =====================================================================================================================
  // O navegador de verdade (Playwright + Chromium) não roda nesta máquina. O filho é um dublê: lê passos.json, ABRE a URL de verdade com `fetch`
  // (o servidor HTTP local), tira o HTML e devolve o resultado.json no formato do filho real. O que isto prova é a ferramenta: validação, host
  // da ficha, login, o roteiro de quatro passos, o que é gravado em provas/qa/<n>/ e a máscara. O que NÃO prova: o Chromium.
  const NAVEGADOR_FALSO = `
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const entrada = JSON.parse(readFileSync(process.argv[2], 'utf8'))
appendFileSync(join(process.env.HOME_DO_LAB, 'navegador-entradas.jsonl'), JSON.stringify(entrada) + '\\n')
const resultado = { ok: true, geradoEm: new Date().toISOString(), pasta: entrada.pasta, ms: 5, passos: [], fotos: [], rede: { total: 1, falhas: [], api: [], cortadas: { falhas: 0, api: 0 } }, console: { erros: 0, avisos: 0 }, navegacoesBloqueadas: [] }
let corpo = ''
let n = 0
for (const p of entrada.passos) {
  n++
  const passo = { fase: 'prova', n, acao: p.acao, descricao: p.acao, estado: 'ok', ms: 1 }
  if (!resultado.ok) passo.estado = 'nao-executado'
  else if (p.acao === 'abrir') {
    const r = await fetch(p.url)
    corpo = (await r.text()).replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim()
    resultado.urlFinal = p.url
  } else if (p.acao === 'esperar' && p.alvo && !corpo.includes(p.alvo)) {
    passo.estado = 'falhou'
    passo.detalhe = 'não achei ' + p.alvo + ' visível a tempo'
    resultado.ok = false
  } else if (p.acao === 'ler') passo.lido = corpo
  else if (p.acao === 'foto') {
    const arq = (p.nome ?? 'foto') + '.png'
    writeFileSync(join(entrada.pasta, arq), Buffer.from('89504e470d0a1a0a', 'hex'))
    resultado.fotos.push(arq)
  }
  resultado.passos.push(passo)
}
writeFileSync(join(entrada.pasta, 'resultado.json'), JSON.stringify(resultado))
writeFileSync(join(entrada.pasta, 'resumo.md'), 'resumo do navegador falso\\n')
`
  let longo
  const LT = await laboratorio()
  try {
    longo = http.createServer((req, res) => (res.setHeader('content-type', 'text/html'), res.end('<html><body>' + 'palavra '.repeat(900) + '</body></html>')))
    await new Promise((r) => longo.listen(0, '127.0.0.1', r))
    const portaLonga = longo.address().port
    writeFileSync(join(LT.base, 'navegador.mjs'), NAVEGADOR_FALSO, 'utf8')
    const fichaDe = (extra = {}) => writeFileSync(join(LT.proj, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: [`127.0.0.1:${LT.api.porta}`, `127.0.0.1:${portaLonga}`], logins: {}, ...extra }), 'utf8')
    fichaDe()
    const entradas = () => (existsSync(join(LT.base, 'navegador-entradas.jsonl')) ? readFileSync(join(LT.base, 'navegador-entradas.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
    const provasQa = () => (existsSync(join(LT.pastaAtiva() ?? '', 'provas', 'qa')) ? readdirSync(join(LT.pastaAtiva(), 'provas', 'qa')).sort() : [])
    const urlVersao = `http://127.0.0.1:${LT.api.porta}/versao`

    LT.papel({ papel: 'qa' })
    const semAtividade = await LT.chamarCompleto('ver_tela', { url: urlVersao })
    ok('(20) ver_tela sem atividade ativa: recusa dizendo onde a prova seria gravada', semAtividade.erro && semAtividade.texto.includes('sem atividade ativa') && entradas().length === 0, semAtividade.texto)

    LT.papel({ papel: 'po' })
    await LT.chamar('iniciar_atividade', { titulo: 'Versão na tela', objetivo: 'mostrar a versão do web e da api na tela inicial', tipo: 'desenvolvimento', porte: 'medio' })
    const v1 = await LT.chamarCompleto('ver_tela', { url: urlVersao })
    const ent1 = entradas().at(-1)
    ok('(20) ver_tela (PO, host da ficha): lê o texto visível, grava provas/qa/1/{tela.png, texto.txt, origem.json} e devolve o texto e o caminho',
      !v1.erro && v1.texto.includes('Tela de http://127.0.0.1') && v1.texto.includes('1.2.3') && v1.texto.includes('4.5.6') && v1.texto.includes('Gravado em: provas/qa/1/') && existsSync(join(LT.pastaAtiva(), 'provas', 'qa', '1', 'tela.png')) && readFileSync(join(LT.pastaAtiva(), 'provas', 'qa', '1', 'texto.txt'), 'utf8').includes('1.2.3') && existsSync(join(LT.pastaAtiva(), 'provas', 'qa', '1', 'origem.json')), v1.texto)
    ok('(20) ...o roteiro que o harness escreveu é abrir → ler → foto "tela" (sem esperar, sem roteiro da PO)', ent1.passos.map((p) => p.acao).join() === 'abrir,ler,foto' && ent1.passos[0].url === urlVersao && ent1.passos[2].nome === 'tela' && !ent1.entrarComo, JSON.stringify(ent1.passos))
    ok('(20) ...valor do segredos.env que a página ecoa sai mascarado (do texto devolvido e do texto.txt)', !v1.texto.includes(SEGREDO) && v1.texto.includes('••••') && !readFileSync(join(LT.pastaAtiva(), 'provas', 'qa', '1', 'texto.txt'), 'utf8').includes(SEGREDO))
    ok('(20) ...e o evento `tela` do log leva o ator (po) e números, nunca o texto', LT.eventos.some((e) => e.event === 'tela' && e.ator === 'po' && e.ok === true) && !JSON.stringify(LT.eventos.filter((e) => e.event === 'tela')).includes('4.5.6'))

    LT.papel({ papel: 'qa' })
    const v2 = await LT.chamarCompleto('ver_tela', { url: urlVersao, esperar: '1.2.3' })
    ok('(20) ver_tela (QA) com `esperar`: o roteiro vira abrir → esperar(texto, 10 s) → ler → foto, e a prova é a pasta seguinte (provas/qa/2)', !v2.erro && entradas().at(-1).passos.map((p) => p.acao).join() === 'abrir,esperar,ler,foto' && entradas().at(-1).passos[1].alvo === '1.2.3' && entradas().at(-1).passos[1].ms === 10000 && provasQa().join() === '1,2', v2.texto)
    const v3 = await LT.chamarCompleto('ver_tela', { url: urlVersao, esperar: 'um texto que a tela não tem' })
    ok('(20) `esperar` que nunca aparece: falha com o passo, o "bloqueio" literal e NADA gravado em provas/qa (só a prova de tela de sempre)', v3.erro && v3.texto.includes('bloqueio:') && v3.texto.includes('não achei um texto que a tela não tem') && v3.texto.includes('Nada foi gravado em provas/qa/') && provasQa().join() === '1,2', v3.texto)
    const antesDeFora = entradas().length
    const fora = await LT.chamarCompleto('ver_tela', { url: `http://127.0.0.1:${LT.apiFora.porta}/versao` })
    ok('(20) host FORA da ficha: recusado ANTES de abrir o navegador (o dublê nem rodou) e sem conexão ao servidor', fora.erro && fora.texto.includes('Recusado, nada foi aberto') && fora.texto.includes('não está entre os declarados') && entradas().length === antesDeFora && LT.apiFora.acessos.length === 0, fora.texto)
    const arquivoLocal = await LT.chamarCompleto('ver_tela', { url: 'file:///etc/passwd' })
    ok('(20) só http e https: file:// recusado', arquivoLocal.erro && entradas().length === antesDeFora, arquivoLocal.texto)
    const demais = await LT.chamarCompleto('ver_tela', { url: urlVersao, esperar: 'x'.repeat(260) })
    ok('(20) `esperar` acima de 200 caracteres: recusa pelo teto, dizendo o campo (nada rodou)', demais.erro && demais.texto.includes('esperar') && demais.texto.includes('200') && entradas().length === antesDeFora, demais.texto)
    const grande = await LT.chamarCompleto('ver_tela', { url: `http://127.0.0.1:${portaLonga}/` })
    const nGrande = provasQa().at(-1)
    ok('(20) texto maior que 4.000 caracteres: devolve o corte com o aviso de onde está o inteiro; texto.txt tem tudo', !grande.erro && grande.texto.includes('cortado: o texto inteiro está em provas/qa/') && grande.texto.length < 5500 && readFileSync(join(LT.pastaAtiva(), 'provas', 'qa', nGrande, 'texto.txt'), 'utf8').length > 4000, `${grande.texto.length} caracteres`)

    // o login da ficha
    fichaDe({ logins: { suporte: { url: `http://127.0.0.1:${LT.api.porta}/entrar`, passos: [{ acao: 'clicar', alvo: 'Entrar' }], entrouQuando: { texto: 'ok' }, hosts: [`127.0.0.1:${LT.api.porta}`] } } })
    await LT.chamarCompleto('ver_tela', { url: urlVersao })
    ok('(20) com login declarado para o host da URL: ver_tela entra com ele (o filho recebe `entrarComo` e o login da ficha)', entradas().at(-1).entrarComo === 'suporte' && entradas().at(-1).login?.entrouQuando?.texto === 'ok', JSON.stringify(entradas().at(-1))?.slice(0, 300))
    await LT.chamarCompleto('ver_tela', { url: `http://127.0.0.1:${portaLonga}/` })
    ok('(20) ...o login ÚNICO da ficha também serve aos outros hosts da ficha (a URL é um dos `hosts` dela)', entradas().at(-1).entrarComo === 'suporte')
    const loginErrado = await LT.chamarCompleto('ver_tela', { url: urlVersao, entrar_como: 'naoexiste' })
    ok('(20) entrar_como com login que não existe: recusa listando os que existem', loginErrado.erro && loginErrado.texto.includes('suporte'), loginErrado.texto)
    const cfg = (hosts, logins) => ({ hosts, logins })
    const lg = (hosts) => ({ passos: [], entrouQuando: { texto: 'x' }, hosts })
    ok('loginParaAUrl: o login que declara o host; o único login quando a URL é um host da ficha; nenhum para preview/host sem login',
      qaMod.loginParaAUrl(cfg(['a.com', 'b.com'], { suporte: lg(['a.com']), admin: lg(['b.com']) }), 'https://b.com/x') === 'admin' && qaMod.loginParaAUrl(cfg(['a.com'], { unico: lg(undefined) }), 'https://a.com/') === 'unico' && qaMod.loginParaAUrl(cfg(['a.com'], { unico: lg(undefined) }), 'https://preview.local/') === undefined && qaMod.loginParaAUrl(cfg(['a.com', 'b.com'], { x: lg(undefined), y: lg(undefined) }), 'https://a.com/') === undefined && qaMod.loginParaAUrl(null, 'https://a.com/') === undefined)

    // a ficha: a ponte lê os campos novos com tolerância e a QA os recebe em estado_da_atividade
    const nova = navegadorMod.validarConfigNavegador({ hosts: ['a.com'], logins: {}, ambienteDeTeste: ' teste05 ', podeCriarDados: true, dadosDeTeste: { criar: ['php a.php', '  ', 3], limpar: 'x' }, observacoes: '  Use o cliente 12345.  ' })
    ok('(20) navegador.ts lê ambienteDeTeste, podeCriarDados, dadosDeTeste e observacoes (limpando espaço, descartando o que não é texto)', nova.ambienteDeTeste === 'teste05' && nova.podeCriarDados === true && nova.dadosDeTeste.criar.join() === 'php a.php' && nova.dadosDeTeste.limpar.length === 0 && nova.observacoes === 'Use o cliente 12345.', JSON.stringify(nova))
    const antiga = navegadorMod.validarConfigNavegador({ hosts: ['a.com'], logins: {} })
    const torta = navegadorMod.validarConfigNavegador({ hosts: ['a.com'], logins: {}, ambienteDeTeste: 5, podeCriarDados: 'sim', dadosDeTeste: [], observacoes: {} })
    ok('(20) ...ficha de antes dos campos fica igual (só hosts e logins); campo com o tipo errado é ignorado, nunca derruba a leitura', JSON.stringify(antiga) === JSON.stringify({ hosts: ['a.com'], logins: {} }) && JSON.stringify(torta) === JSON.stringify({ hosts: ['a.com'], logins: {} }), JSON.stringify([antiga, torta]))
    fichaDe({ ambienteDeTeste: 'teste05', podeCriarDados: true, dadosDeTeste: { criar: ['php artisan qa:semear'], limpar: ['php artisan qa:limpar'] }, observacoes: 'Use o cliente 12345.' })
    const estadoQa = await LT.chamar('estado_da_atividade')
    ok('(20) estado_da_atividade (QA) traz a linha "Ficha de QA: …" com ambiente de teste, "sem cartão", os comandos e as observações do Jean', estadoQa.includes('Ficha de QA:') && estadoQa.includes('ambiente de teste: teste05') && estadoQa.includes('criar dado sem cartão: sim (podeCriarDados)') && estadoQa.includes('1 comando(s) para criar, 1 para limpar') && estadoQa.includes('observações do Jean: Use o cliente 12345.'), estadoQa)
    LT.papel({ papel: 'arquiteta', momento: 'plano' })
    ok('(20) ...e só a QA a recebe (a Arquiteta não)', !(await LT.chamar('estado_da_atividade')).includes('Ficha de QA:'))
    ok('(20) linhaDaFichaDeQa sem navegador.json diz que o projeto não tem a ficha', qaMod.linhaDaFichaDeQa(null).includes('não tem navegador.json') && qaMod.linhaDaFichaDeQa({ hosts: ['a.com'], logins: {} }).includes('ambiente de teste: não declarado'))

    // 30/10 (D, REIN quinta atividade): roteiros de tela na ficha — a linha de QA os lista, com os passos em JSON compacto
    {
      const roteiros = [{ nome: 'criar OS pela tela', para: 'abrir a Nova OS e escolher a loja', nota: 'a loja é <select> nativo', passos: [{ acao: 'abrir', url: 'https://a.com/os' }, { acao: 'escolher', alvo: 'css=[data-testid=os-loja]', opcao: 'MATRIZ' }] }]
      const comRoteiros = navegadorMod.validarConfigNavegador({ hosts: ['a.com'], logins: {}, roteiros })
      const linha = qaMod.linhaDaFichaDeQa(comRoteiros)
      ok('(D) linhaDaFichaDeQa lista os roteiros (nome, para, nota, passos em JSON compacto) e manda começar por eles e dizer na nota o que mudou', linha.includes('ROTEIROS DE TELA') && linha.includes('"criar OS pela tela" — abrir a Nova OS e escolher a loja (a loja é <select> nativo)') && linha.includes(JSON.stringify(roteiros[0].passos)) && linha.includes('comece por eles') && linha.includes('diga na nota o passo e o que mudou'), linha)
      ok('(D) ...sem roteiros a linha não ganha nada (ficha antiga igual)', !qaMod.linhaDaFichaDeQa({ hosts: ['a.com'], logins: {} }).includes('ROTEIROS'))
      LT.papel({ papel: 'qa' })
      fichaDe({ roteiros })
      ok('(D) estado_da_atividade (QA) traz os roteiros da ficha em disco', (await LT.chamar('estado_da_atividade')).includes('ROTEIROS DE TELA do projeto'))
    }

    // as listas de ferramentas
    ok('papeis: a PO ganhou ver_tela e chamar_api; a QA, ver_tela e dados_de_teste; todas existem no servidor', papeis.FERRAMENTAS_POR_PAPEL.po.includes('ver_tela') && papeis.FERRAMENTAS_POR_PAPEL.po.includes('chamar_api') && !papeis.FERRAMENTAS_POR_PAPEL.po.includes('dados_de_teste') && papeis.FERRAMENTAS_POR_PAPEL.qa.includes('ver_tela') && papeis.FERRAMENTAS_POR_PAPEL.qa.includes('dados_de_teste') && ['ver_tela', 'dados_de_teste'].every((n) => !!LT.servidor.instance._registeredTools[n]))
    ok('as descrições: ver_tela (sem roteiro, hosts da ficha, provas/qa) e dados_de_teste (podeCriarDados, produção nunca)', LT.servidor.instance._registeredTools.ver_tela.description.includes('provas/qa/<n>/') && LT.servidor.instance._registeredTools.ver_tela.description.includes('NÃO clica') && LT.servidor.instance._registeredTools.dados_de_teste.description.includes('podeCriarDados') && LT.servidor.instance._registeredTools.dados_de_teste.description.includes('produção'))
  } finally {
    longo?.close()
    LT.limpar()
  }

  // =====================================================================================================================
  console.log('\n(P4) Bloco 5 — item 20: dados_de_teste (sem cartão com podeCriarDados em ambiente de teste, com cartão sem ele, produção nunca)')
  // =====================================================================================================================
  // O servidor é um dublê de `ssh` (AMBIENTE_SSH_CMD, o caminho dos outros testes da ponte): grava cada script que recebeu e responde "feito: …";
  // um script com "FALHA" sai 3. `ponte/ambiente.mjs` lê as variáveis na carga do módulo: o primeiro import dele neste processo é o daqui.
  const raizSsh = mkdtempSync(join(tmpdir(), 'mikoshi-dados-teste-'))
  const logDoSsh = join(raizSsh, 'ssh.log')
  writeFileSync(logDoSsh, '')
  const dubleSsh = join(raizSsh, 'ssh-duble.mjs')
  writeFileSync(dubleSsh, "import { appendFileSync } from 'node:fs'\nconst script = process.argv[process.argv.length - 1] || ''\nappendFileSync(process.env.FAKE_SSH_LOG, script + '\\n')\nif (script.includes('FALHA')) { process.stderr.write('falha simulada do servidor\\n'); process.exit(3) }\nprocess.stdout.write('feito: ' + script + '\\n')\nprocess.exit(0)\n", 'utf8')
  process.env.AMBIENTE_SSH_CMD = dubleSsh
  process.env.FAKE_SSH_LOG = logDoSsh
  process.env.AMBIENTE_ACESSOS_DIR = join(raizSsh, 'acessos')
  process.env.AMBIENTE_PROJETOS_JSON = join(raizSsh, 'acessos', 'projetos.json')
  const chamadasAoSsh = () => readFileSync(logDoSsh, 'utf8').split('\n').filter(Boolean)
  const LD = await laboratorio()
  try {
    const ambientesDoLab = { homologacao: { host: 'h-hml', pasta: '/var/www/hml', branchBase: 'homolog', escrita: true }, teste05: { host: 'h-teste', pasta: '/var/www/teste05', branchBase: 'homolog', escrita: true }, producao: { host: 'h-prod', pasta: '/var/www/prod', branchBase: 'master', escrita: true }, 'prod-eu': { host: 'h-prod-eu', pasta: '/var/www/prod-eu', branchBase: 'master', escrita: true } }
    writeFileSync(join(LD.proj, '.IA', 'environment', 'ambientes.json'), JSON.stringify(ambientesDoLab), 'utf8')
    const ficha = (extra = {}) => writeFileSync(join(LD.proj, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: [`127.0.0.1:${LD.api.porta}`], logins: {}, ambienteDeTeste: 'teste05', podeCriarDados: true, dadosDeTeste: { criar: ['php artisan qa:semear', 'php artisan qa:semear --extra'], limpar: ['php artisan qa:limpar'] }, ...extra }), 'utf8')
    ficha()
    LD.papel({ papel: 'po' })
    await LD.chamar('iniciar_atividade', { titulo: 'Versão na tela', objetivo: 'mostrar a versão do web e da api na tela inicial', tipo: 'desenvolvimento', porte: 'medio' })
    const daPo = await LD.chamarCompleto('dados_de_teste', { acao: 'criar' })
    ok('(20) dados_de_teste: a PO não cria nem apaga dado (recusa, nada no servidor)', daPo.erro && daPo.texto.includes('a PO não cria nem apaga dado') && chamadasAoSsh().length === 0, daPo.texto)

    LD.papel({ papel: 'qa' })
    const c1 = await LD.chamarCompleto('dados_de_teste', { acao: 'criar' })
    ok('(20) podeCriarDados + ambiente de teste: roda os dois comandos de dadosDeTeste.criar SEM cartão, na pasta do ambiente, em ordem', !c1.erro && LD.perguntas.length === 0 && chamadasAoSsh().length === 2 && chamadasAoSsh()[0].includes("cd '/var/www/teste05' && php artisan qa:semear") && chamadasAoSsh()[1].endsWith('--extra') && c1.texto.includes('2 de 2 comando(s) rodaram') && c1.texto.includes('sem cartão'), c1.texto)
    const arq1 = join(LD.pastaAtiva(), 'provas', 'qa', 'dados-criar-1.txt')
    ok('(20) ...a saída fica em provas/qa/dados-criar-1.txt (comando, saída e a marca ok) e a resposta cita o caminho; a próxima chamada é a -2', existsSync(arq1) && readFileSync(arq1, 'utf8').includes('feito: cd') && readFileSync(arq1, 'utf8').includes('[ok — comando 2 de 2]') && c1.texto.includes('provas/qa/dados-criar-1.txt'), c1.texto)
    await LD.chamarCompleto('dados_de_teste', { acao: 'criar' })
    const l1 = await LD.chamarCompleto('dados_de_teste', { acao: 'limpar', ambiente: 'teste05' })
    ok('(20) criar de novo vira dados-criar-2.txt; limpar roda dadosDeTeste.limpar (ambiente igual ao da ficha é aceito) e vira dados-limpar-1.txt', existsSync(join(LD.pastaAtiva(), 'provas', 'qa', 'dados-criar-2.txt')) && !l1.erro && existsSync(join(LD.pastaAtiva(), 'provas', 'qa', 'dados-limpar-1.txt')) && chamadasAoSsh().at(-1).endsWith('php artisan qa:limpar'), l1.texto)
    ok('(20) o evento dados-de-teste sai com o ator qa, a ação, o ambiente e se foi sem cartão', LD.eventos.some((e) => e.event === 'dados-de-teste' && e.ator === 'qa' && e.acao === 'criar' && e.semCartao === true && e.ok === true))

    ficha({ dadosDeTeste: { criar: ['php artisan qa:semear', 'php artisan FALHA', 'php artisan depois'], limpar: [] } })
    const antesFalha = chamadasAoSsh().length
    const f1 = await LD.chamarCompleto('dados_de_teste', { acao: 'criar' })
    const arqFalha = readFileSync(join(LD.pastaAtiva(), 'provas', 'qa', 'dados-criar-3.txt'), 'utf8')
    ok('(20) o segundo comando falha: PARA ali (o terceiro não roda), a resposta é erro com "FALHOU" e o arquivo marca "não rodou"', f1.erro && chamadasAoSsh().length === antesFalha + 2 && f1.texto.includes('FALHOU — 2 de 3 comando(s) rodaram') && arqFalha.includes('[FALHOU — comando 2 de 3]') && arqFalha.includes('(não rodou: um comando anterior falhou)') && arqFalha.includes('falha simulada do servidor'), f1.texto)

    // sem podeCriarDados: o cartão de sempre
    ficha({ podeCriarDados: false })
    const antesCartao = chamadasAoSsh().length
    const semOk = await LD.chamarCompleto('dados_de_teste', { acao: 'criar' })
    ok('(20) SEM podeCriarDados: pede o cartão do Jean com a lista numerada e o botão "Executar"; sem o clique nada roda (resposta não é erro, e diz para não contornar)',
      !semOk.erro && semOk.texto.includes('O Jean NÃO aprovou; nada rodou') && semOk.texto.includes('nao-testavel-aqui') && chamadasAoSsh().length === antesCartao && LD.perguntas.at(-1).texto.includes('1. `php artisan qa:semear`') && LD.perguntas.at(-1).texto.includes('2. `php artisan qa:semear --extra`') && LD.perguntas.at(-1).opcoes[0].rotulo === 'Executar' && LD.perguntas.at(-1).opcoes.length === 2, semOk.texto)
    LD.fila.push({ texto: 'Executar — pode rodar', aprovado: true })
    const comOk = await LD.chamarCompleto('dados_de_teste', { acao: 'criar' })
    ok('(20) ...com o clique em "Executar" roda a lista inteira ("com o ok do Jean")', !comOk.erro && chamadasAoSsh().length === antesCartao + 2 && comOk.texto.includes('com o ok do Jean') && !comOk.texto.includes('sem cartão'), comOk.texto)
    ficha({ podeCriarDados: undefined })
    const semFlag = await LD.chamarCompleto('dados_de_teste', { acao: 'limpar' })
    ok('(20) podeCriarDados ausente vale como não: pergunta (limpar também)', LD.perguntas.at(-1).texto.includes('LIMPAR') && semFlag.texto.includes('O Jean NÃO aprovou'), semFlag.texto)

    // produção nunca
    const antesProd = chamadasAoSsh().length
    const perguntasAntes = LD.perguntas.length
    ficha({ ambienteDeTeste: 'producao', podeCriarDados: true })
    const prod1 = await LD.chamarCompleto('dados_de_teste', { acao: 'criar' })
    ficha({ ambienteDeTeste: 'prod-eu', podeCriarDados: true })
    const prod2 = await LD.chamarCompleto('dados_de_teste', { acao: 'criar' })
    ficha()
    const prod3 = await LD.chamarCompleto('dados_de_teste', { acao: 'criar', ambiente: 'producao' })
    ok('(20) produção (nome com "prod") é recusada SEMPRE — na ficha, com podeCriarDados, ou pelo parâmetro `ambiente`: sem cartão, sem SSH',
      [prod1, prod2, prod3].every((r) => r.erro && r.texto.includes('produção') && r.texto.includes('nem com o ok do Jean')) && chamadasAoSsh().length === antesProd && LD.perguntas.length === perguntasAntes, [prod1, prod2, prod3].map((r) => r.texto).join('\n'))
    const outroAmb = await LD.chamarCompleto('dados_de_teste', { acao: 'criar', ambiente: 'homologacao' })
    ok('(20) `ambiente` diferente do ambienteDeTeste da ficha (homologacao): recusado — a QA só mexe no que a ficha declara', outroAmb.erro && outroAmb.texto.includes('o ambiente de teste da ficha é "teste05"') && chamadasAoSsh().length === antesProd, outroAmb.texto)

    // a ficha incompleta e a guarda de sempre
    ficha({ ambienteDeTeste: undefined })
    const semAmb = await LD.chamarCompleto('dados_de_teste', { acao: 'criar' })
    ok('(20) ficha sem ambienteDeTeste: recusa dizendo onde o Jean declara e que o critério vira nao-testavel-aqui', semAmb.erro && semAmb.texto.includes('não declara o ambienteDeTeste') && semAmb.texto.includes('Configuração → QA') && semAmb.texto.includes('nao-testavel-aqui'), semAmb.texto)
    ficha({ dadosDeTeste: { criar: [], limpar: ['php artisan qa:limpar'] } })
    const semComandos = await LD.chamarCompleto('dados_de_teste', { acao: 'criar' })
    ok('(20) ficha sem comando em dadosDeTeste.criar: recusa dizendo qual lista está vazia', semComandos.erro && semComandos.texto.includes('dadosDeTeste.criar'), semComandos.texto)
    ficha({ dadosDeTeste: { criar: ['php artisan qa:semear', 'sudo rm -rf /var/www/teste05'], limpar: [] } })
    const antesGuarda = chamadasAoSsh().length
    const perguntasDaGuarda = LD.perguntas.length
    const guarda = await LD.chamarCompleto('dados_de_teste', { acao: 'criar' })
    ok('(20) comando que a guarda de escrita recusaria (sudo): recusa a lista INTEIRA antes de rodar qualquer comando e sem cartão, apontando o comando 2', guarda.erro && guarda.texto.includes('Recusado antes de rodar') && guarda.texto.includes('comando 2') && chamadasAoSsh().length === antesGuarda && LD.perguntas.length === perguntasDaGuarda, guarda.texto)
    const ambSemEscrita = { ...ambientesDoLab, teste05: { host: 'h-teste', pasta: '/var/www/teste05', branchBase: 'homolog' } }
    writeFileSync(join(LD.proj, '.IA', 'environment', 'ambientes.json'), JSON.stringify(ambSemEscrita), 'utf8')
    ficha()
    const semEscrita = await LD.chamarCompleto('dados_de_teste', { acao: 'criar' })
    ok('(20) ambiente de teste sem "escrita": true no ambientes.json: a guarda de sempre recusa (podeCriarDados não passa por cima dela)', semEscrita.erro && semEscrita.texto.includes('Recusado antes de rodar') && semEscrita.texto.includes('escrita') && chamadasAoSsh().length === antesGuarda, semEscrita.texto)
    ok('a descrição de dados_de_teste está registrada para a QA e diz: sem cartão com podeCriarDados, produção recusada sempre, a PO não tem', LD.servidor.instance._registeredTools.dados_de_teste.description.includes('SEM cartão quando a ficha marca `podeCriarDados`') && LD.servidor.instance._registeredTools.dados_de_teste.description.includes('SEMPRE') && LD.servidor.instance._registeredTools.dados_de_teste.description.includes('A PO não tem esta ferramenta'))
  } finally {
    LD.limpar()
    rmSync(raizSsh, { recursive: true, force: true })
  }
}

// --- REIN 27/10 23:57: o contrato da PO (`confirmar_pela_arquiteta`) e a conclusão pela Arquiteta no plano -------------------------
// Na primeira atividade real com PO na REIN (5 repositórios), `aprovar_spec` recusou a PO por "Falta o campo contrato" e pediu os consumidores
// de `procurar_consumidores` — que a PO NÃO tem. Ela contornou declarando `{ muda: false }` sem olhar. Agora a PO declara que o contrato muda e
// deixa a procura para a Arquiteta, que completa em `aprovar_plano` (com a procura rodada); a Arquiteta sem PO segue com a regra de sempre.
{
  console.log('\n(P5) REIN 27/10 — contrato: a PO declara confirmar_pela_arquiteta (sem consumidores); a Arquiteta completa em aprovar_plano')
  const raizM = mkdtempSync(join(tmpdir(), 'mikoshi-contrato-po-'))
  const gitM = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, stdio: 'pipe' })
  /** O projeto de dois repositórios (api, onde a mudança nasce, e web, que a consome), como a ficha da REIN em miniatura. */
  const projetoMulti = (nome) => {
    const proj = join(raizM, nome)
    mkdirSync(join(proj, 'docs', '.IA'), { recursive: true })
    for (const [repo, arquivo, conteudo] of [['api', 'app/Busca.php', "<?php\nreturn ['codcadgeral' => $c->codcadgeral];\n"], ['web', 'src/Cliente.vue', '// linha 1\nconst rotulo = item.codcadgeral\n']]) {
      const pasta = join(proj, repo)
      mkdirSync(join(pasta, arquivo, '..'), { recursive: true })
      gitM(pasta, 'init', '-q', '-b', 'main')
      writeFileSync(join(pasta, arquivo), conteudo, 'utf8')
      gitM(pasta, 'add', '.')
      gitM(pasta, 'commit', '-q', '-m', 'um')
    }
    return { apelido: 'lab-multi', pasta: proj, host: 'local', repositorios: [{ nome: 'api', pasta: join(proj, 'api'), branchBase: 'main' }, { nome: 'web', pasta: join(proj, 'web'), branchBase: 'main' }] }
  }
  const SPEC_MULTI = '## Objetivo\n\ntrocar o identificador da busca de clientes\n\n### Como saber que ficou certo\n\n- C1: quando busco um cliente, a resposta traz o identificador novo\n- C2: quando abro o cadastro, o rótulo mostra o identificador novo\n'
  const SPEC_MULTI_OK = {
    dentro: ['a busca de clientes devolve o identificador novo'],
    fora: ['nada'],
    decisoes: ['escolhi manter o identificador antigo por uma versão, porque o app antigo ainda o lê'],
    discovery_lido: ['api/app/Busca.php'],
    discovery_nao_verificado: ['nada'],
    criterios_prova: [{ id: 'C1', provaPor: 'codigo' }, { id: 'C2', provaPor: 'codigo' }]
  }
  const O_QUE = 'a busca leve de clientes deixa de devolver id e devolve codcadgeral'
  const CONTRATO_DA_PO = { muda: true, o_que: O_QUE, confirmar_pela_arquiteta: true }
  const CONTRATO_COMPLETO = { muda: true, o_que: O_QUE, nasce_em: 'api', consumidores: [{ repositorio: 'web', onde: 'src/Cliente.vue:2', como_procurei: 'procurar_consumidores com "codcadgeral": uma ocorrência no web' }] }
  const FASES_MULTI = [
    { nome: 'Trocar o campo na busca da api', instrucao: 'Trocar `id` por `codcadgeral` em `app/Busca.php`; só ele, nada mais.', teste: 'rodar `node testar.mjs`: sai 0 e imprime ok', depende: [], atende: ['C1'], repositorio: 'api' },
    { nome: 'Ler o campo novo no web', instrucao: 'Ler `codcadgeral` em `src/Cliente.vue`; só ele, nada mais.', teste: 'rodar `node testar.mjs`: sai 0 e imprime ok', depende: [1], atende: ['C2'], repositorio: 'web' }
  ]
  const APROVAR_MULTI = { resumo: 'duas fases: a api troca o campo da busca e o web passa a ler o novo', decisoes: 'nenhuma decisão: é o que a PO pediu' }
  const abrirMulti = async (lab) => {
    lab.papel({ papel: 'po' })
    await lab.chamar('iniciar_atividade', { titulo: 'Campo novo na busca', objetivo: 'trocar id por codcadgeral na busca leve de clientes', tipo: 'desenvolvimento', porte: 'medio' })
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: SPEC_MULTI })
  }

  const LM = await laboratorio({ projeto: projetoMulti('rein-a') })
  try {
    await abrirMulti(LM)
    // --- a PO
    const semCampo = await LM.chamarCompleto('aprovar_spec', SPEC_MULTI_OK)
    ok('(P5) PO sem `contrato`: recusa dizendo que a PO não procura consumidores e ensinando confirmar_pela_arquiteta (não pede a lista de consumidores); o Jean não é acordado',
      semCampo.erro && semCampo.texto.includes('a PO não procura consumidores') && semCampo.texto.includes('contrato: { muda, o_que, confirmar_pela_arquiteta: true }') && semCampo.texto.includes('deixe a procura para a Arquiteta') && !semCampo.texto.includes('procurar_consumidores NÃO rodou') && LM.perguntas.length === 0, semCampo.texto)
    // 20/11: a marca AUSENTE vale como true (a PO não pode declarar outra coisa); o `false` explícito continua recusado.
    const falsoSemOlhar = await LM.chamarCompleto('aprovar_spec', { ...SPEC_MULTI_OK, contrato: { muda: false, confirmar_pela_arquiteta: false } })
    ok('(P5) PO com `confirmar_pela_arquiteta: false` explícito: recusa com a mesma orientação, em vez de aceitar o "não muda" sem olhar',
      falsoSemOlhar.erro && falsoSemOlhar.texto.includes('a PO não procura consumidores') && falsoSemOlhar.texto.includes('diferente de true') && LM.perguntas.length === 0, falsoSemOlhar.texto)
    const semOQue = await LM.chamarCompleto('aprovar_spec', { ...SPEC_MULTI_OK, contrato: { muda: true } })
    ok('(P5) PO com muda: true e sem `o_que`: recusa pedindo o que muda (é o que a Arquiteta vai procurar)', semOQue.erro && semOQue.texto.includes('falta "o_que"') && LM.perguntas.length === 0, semOQue.texto)

    const aceita = await LM.chamarCompleto('aprovar_spec', { ...SPEC_MULTI_OK, contrato: { muda: CONTRATO_DA_PO.muda, o_que: CONTRATO_DA_PO.o_que } })
    ok('(P5) PO com `{ muda, o_que }` (sem a marca: ausente vale true) e SEM consumidores: aceita, o gate-spec abre e a atividade vai a "plano"',
      !aceita.erro && aceita.texto.includes('O Jean aprovou a SPEC') && LM.perguntas.length === 1 && LM.perguntas[0].tipo === 'gate-spec' && LM.ativ().estado === 'plano', aceita.texto)
    ok('(P5) o cartão do gate diz "Contrato: a confirmar pela Arquiteta no plano" (texto e spec.contrato estruturado, pendente)',
      LM.perguntas[0].texto.includes('**Contrato:** a confirmar pela Arquiteta no plano') && LM.perguntas[0].texto.includes(O_QUE) && LM.perguntas[0].spec?.contrato?.pendenteDeConsumidores === true && LM.perguntas[0].spec.contrato.consumidores.length === 0, LM.perguntas[0].texto.slice(0, 900))
    const c0 = LM.ativ().contrato
    ok('(P5) atividade.json grava o contrato pendente: muda, o que, confirmarPelaArquiteta e pendenteDeConsumidores, sem consumidores',
      c0?.muda === true && c0.oQue === O_QUE && c0.confirmarPelaArquiteta === true && c0.pendenteDeConsumidores === true && c0.consumidores.length === 0, JSON.stringify(c0))
    const sj0 = estado.validarSpec(LM.json('spec.json'))
    ok('(P5) spec.json é válido e leva `contrato.confirmarPelaArquiteta` e `pendenteDeConsumidores`',
      sj0.ok && sj0.valor.contrato.muda === true && sj0.valor.contrato.confirmarPelaArquiteta === true && sj0.valor.contrato.pendenteDeConsumidores === true && !('consumidores' in sj0.valor.contrato), JSON.stringify(LM.json('spec.json').contrato))
    ok('(P5) o SPEC.md ganha a seção do contrato dizendo "a confirmar pela Arquiteta"', (LM.arquivo('SPEC.md') ?? '').includes('## Contrato e consumidores nos outros repositórios') && (LM.arquivo('SPEC.md') ?? '').includes('a confirmar pela Arquiteta no plano'))

    // --- a Arquiteta, no plano
    LM.papel({ papel: 'arquiteta', momento: 'plano' })
    const plano = await LM.chamarCompleto('definir_fases', { fases: FASES_MULTI, ...PLANO_BASE })
    ok('(P5) definir_fases AVISA (não recusa) que o contrato da SPEC está pendente e manda procurar_consumidores e declarar em aprovar_plano',
      !plano.erro && LM.ativ().estado === 'aguardando-ok' && plano.texto.includes('o contrato da SPEC está pendente') && plano.texto.includes('procurar_consumidores') && plano.texto.includes('aprovar_plano') && plano.texto.includes(O_QUE), plano.texto)
    const antes = LM.perguntas.length
    const semContrato = await LM.chamarCompleto('aprovar_plano', APROVAR_MULTI)
    ok('(P5) aprovar_plano SEM `contrato` com o pendente: recusa dizendo que o contrato veio a confirmar pela Arquiteta; o Jean não é acordado',
      semContrato.erro && semContrato.texto.includes('CONFIRMAR PELA ARQUITETA') && semContrato.texto.includes('Falta o campo "contrato"') && LM.perguntas.length === antes && LM.ativ().contrato.pendenteDeConsumidores === true, semContrato.texto)
    // 15/11 (G6b): a recusa acima já rodou o procurar_consumidores pela plataforma, com o `o_que` da PO, e mostrou o resultado. Antes a recusa
    // só mandava a Arquiteta rodar a ferramenta e voltar; agora a procura já está feita e a checagem seguinte é a de sempre.
    ok('(P5) ...a recusa trouxe a procura que a plataforma rodou sozinha (o contrato estava a confirmar e nenhuma procura tinha rodado)', semContrato.texto.includes('a plataforma rodou procurar_consumidores por você') && semContrato.texto.includes('Procurei') && semContrato.texto.includes('codcadgeral'), semContrato.texto.slice(-600))
    const procuraRegistrada = LM.ativ().procurasDeConsumidores ?? []
    ok('(P5) ...e a procura ficou registrada na atividade, uma só e com o nome que a PO deixou (o gate a reconhece)', procuraRegistrada.length === 1 && procuraRegistrada[0].termos.length === 1 && procuraRegistrada[0].termos[0] === O_QUE, JSON.stringify(procuraRegistrada))
    const semCobrir = await LM.chamarCompleto('aprovar_plano', { ...APROVAR_MULTI, contrato: { ...CONTRATO_COMPLETO, consumidores: [] } })
    ok('(P5) ...com a procura feita pela plataforma, o contrato que não cobre o web continua recusado, e a procura não roda de novo', semCobrir.erro && semCobrir.texto.includes('não cobre o repositório web') && !semCobrir.texto.includes('a plataforma rodou procurar_consumidores') && (LM.ativ().procurasDeConsumidores ?? []).length === 1 && LM.perguntas.length === antes, semCobrir.texto.slice(0, 300))

    await LM.chamar('procurar_consumidores', { termos: ['codcadgeral'], repositorio: 'api' })
    const parcial = await LM.chamarCompleto('aprovar_plano', { ...APROVAR_MULTI, contrato: { ...CONTRATO_COMPLETO, consumidores: [] } })
    ok('(P5) ...com a procura rodada mas sem cobrir o web: recusa, e o pendente continua', parcial.erro && parcial.texto.includes('não cobre o repositório web') && LM.ativ().contrato.pendenteDeConsumidores === true && LM.perguntas.length === antes, parcial.texto)

    LM.fila.push({ texto: 'devolvo o plano só para ver o cartão', aprovado: false })
    const completa = await LM.chamarCompleto('aprovar_plano', { ...APROVAR_MULTI, contrato: CONTRATO_COMPLETO })
    const p = LM.perguntas[antes]
    ok('(P5) com o `contrato` completo e a procura rodada: o gate do plano abre, com o contrato e o consumidor (src/Cliente.vue:2) no cartão',
      !completa.erro && p?.tipo === 'gate-plano' && p.texto.includes('**Contrato e consumidores nos outros repositórios**') && p.texto.includes('web: src/Cliente.vue:2') && p.texto.indexOf('**Contrato e consumidores') < p.texto.indexOf('**O que eu decidi por conta própria:**'), p?.texto.slice(0, 900))
    const c1 = LM.ativ().contrato
    ok('(P5) atividade.json: o pendente SOME, o contrato ganha nasceEm e o consumidor, e fica registrado que veio da PO (confirmarPelaArquiteta)',
      c1.muda === true && c1.nasceEm === 'api' && c1.consumidores.length === 1 && c1.consumidores[0].repositorio === 'web' && c1.confirmarPelaArquiteta === true && !('pendenteDeConsumidores' in c1), JSON.stringify(c1))
    const sj1 = estado.validarSpec(LM.json('spec.json'))
    ok('(P5) spec.json é atualizado: sem `pendenteDeConsumidores`, com `nasceEm` e `consumidores[]` (o que o review final e o techlead leem)',
      sj1.ok && !('pendenteDeConsumidores' in sj1.valor.contrato) && sj1.valor.contrato.nasceEm === 'api' && sj1.valor.contrato.consumidores?.length === 1 && sj1.valor.contrato.consumidores[0].onde === 'src/Cliente.vue:2' && sj1.valor.contrato.confirmarPelaArquiteta === true, JSON.stringify(LM.json('spec.json').contrato))
    ok('(P5) o SPEC.md ganha a segunda seção, com o consumidor (a primeira, "a confirmar", fica como história)', (LM.arquivo('SPEC.md').match(/## Contrato e consumidores nos outros repositórios/g) ?? []).length === 2 && LM.arquivo('SPEC.md').includes('web: src/Cliente.vue:2'))
    ok('(P5) a recusa do Jean volta como de sempre', completa.texto.includes('O Jean NÃO aprovou o plano'), completa.texto)
    // AK (REIN, 28/10): a seção entrou no SPEC.md depois do ok da SPEC, nesta chamada — o cartão a mostra UMA vez, no bloco do
    // contrato, dizendo o que o ok do plano significa para ela; nunca mais sob "A SPEC mudou depois do seu ok".
    ok('(AK) a seção do contrato vai uma vez só, no bloco do contrato, e não sob "a SPEC mudou depois do seu ok"',
      !p.texto.includes('**A SPEC mudou depois do seu ok:**') && p.texto.includes('o seu ok no plano é o ok nela') && (p.texto.match(/Contrato e consumidores nos outros repositórios/g) ?? []).length === 1, p?.texto.slice(-1200))
    // Outra volta do plano (o Jean devolveu): o contrato já está gravado, então não se exige de novo; o cartão o mostra de novo, uma vez,
    // dizendo que veio da volta anterior — não como "a PO deixou a confirmar" nem como "a SPEC mudou".
    LM.fila.push({ texto: 'devolvo de novo', aprovado: false })
    const denovo = await LM.chamarCompleto('aprovar_plano', APROVAR_MULTI)
    const p2 = LM.perguntas[antes + 1]
    ok('(P5) pedir o ok do plano de novo, sem o campo: não recusa (o contrato já foi completado) e o gate abre', !denovo.erro && denovo.texto.includes('O Jean NÃO aprovou o plano') && LM.perguntas.length === antes + 2 && !p2.texto.includes('a PO deixou a confirmar'), denovo.texto)
    ok('(AK) na volta seguinte a seção aparece uma vez, como "declarou na volta anterior", e nada sob "mudou"',
      p2.texto.includes('a Arquiteta declarou na volta anterior') && p2.texto.includes('web: src/Cliente.vue:2') && !p2.texto.includes('**A SPEC mudou depois do seu ok:**') && (p2.texto.match(/Contrato e consumidores nos outros repositórios/g) ?? []).length === 1, p2.texto.slice(-1200))
  } finally {
    LM.limpar()
  }

  // PO que declara `muda: false` COM a marca: aceito como pendente; a Arquiteta ainda procura antes de confirmar o "não muda"
  const LF = await laboratorio({ projeto: projetoMulti('rein-b') })
  try {
    await abrirMulti(LF)
    const aceita = await LF.chamarCompleto('aprovar_spec', { ...SPEC_MULTI_OK, contrato: { muda: false, confirmar_pela_arquiteta: true } })
    ok('(P5) PO com `{ muda: false, confirmar_pela_arquiteta: true }`: aceita, pendente, e o cartão diz que a PO não vê mudança e que a Arquiteta confere',
      !aceita.erro && LF.ativ().contrato.pendenteDeConsumidores === true && LF.ativ().contrato.muda === false && LF.perguntas[0].texto.includes('a confirmar pela Arquiteta no plano') && LF.perguntas[0].texto.includes('A PO não vê mudança de contrato'), aceita.texto + LF.perguntas[0]?.texto)
    LF.papel({ papel: 'arquiteta', momento: 'plano' })
    await LF.chamar('definir_fases', { fases: FASES_MULTI, ...PLANO_BASE })
    await LF.chamar('procurar_consumidores', { termos: ['codcadgeral'], repositorio: 'api' })
    LF.fila.push({ texto: 'devolvo', aprovado: false })
    const confirma = await LF.chamarCompleto('aprovar_plano', { ...APROVAR_MULTI, contrato: { muda: false } })
    const c = LF.ativ().contrato
    ok('(P5) a Arquiteta confirma o "não muda" DEPOIS de procurar: o gate abre, o pendente some e spec.json segue válido com muda: false',
      !confirma.erro && LF.perguntas[1]?.tipo === 'gate-plano' && c.muda === false && c.confirmarPelaArquiteta === true && !('pendenteDeConsumidores' in c) && estado.validarSpec(LF.json('spec.json')).ok && !('pendenteDeConsumidores' in LF.json('spec.json').contrato), JSON.stringify(c))
  } finally {
    LF.limpar()
  }

  // A Arquiteta sem PO: a regra de hoje, inalterada
  const LS = await laboratorio({ projeto: projetoMulti('rein-c') })
  try {
    await abrirMulti(LS)
    LS.papel({ papel: 'arquiteta', momento: 'plano' })
    const sem = await LS.chamarCompleto('aprovar_spec', SPEC_MULTI_OK)
    ok('(P5) Arquiteta (sem PO) sem `contrato`: a recusa de sempre, pedindo os consumidores — não a da PO', sem.erro && sem.texto.includes('Falta o campo "contrato"') && sem.texto.includes('a SPEC só vai ao Jean com a declaração de contrato') && !sem.texto.includes('a PO não procura') && LS.perguntas.length === 0, sem.texto)
    const marcaDela = await LS.chamarCompleto('aprovar_spec', { ...SPEC_MULTI_OK, contrato: CONTRATO_DA_PO })
    ok('(P5) ...e `confirmar_pela_arquiteta` não a dispensa de procurar: ela não pode confirmar para si mesma (muda: true sem a procura recusa)', marcaDela.erro && marcaDela.texto.includes('não cobre') && LS.perguntas.length === 0 && !LS.ativ().contrato, marcaDela.texto)
    const falso = await LS.chamarCompleto('aprovar_spec', { ...SPEC_MULTI_OK, contrato: { muda: false } })
    ok('(P5) Arquiteta com `{ muda: false }`: passa como sempre, sem pendente, e o spec.json guarda só `{ muda: false }`',
      !falso.erro && LS.perguntas.length === 1 && !('pendenteDeConsumidores' in LS.ativ().contrato) && !('confirmarPelaArquiteta' in LS.ativ().contrato) && JSON.stringify(LS.json('spec.json').contrato) === '{"muda":false}' && !LS.perguntas[0].texto.includes('a confirmar pela Arquiteta'), JSON.stringify(LS.json('spec.json').contrato))
  } finally {
    LS.limpar()
    rmSync(raizM, { recursive: true, force: true })
  }
}

// --- PENDENCIAS-V2 itens 5, 6, 7, 15 e 16 (28/10, segunda atividade real com agentes na REIN) ---------------------------------------
// A QA gastou 7 min e 9 provas de tela para achar a rota de Configurações e provou C3 chamando de C1 (5); o CLAUDE.md do Web exigia
// `conferir:telas` para .vue, o plano não o tinha nos padroes e o revisor o cobrou em vez de rodar (6); a 1ª perguntar_ao_jean da PO
// foi recusada sem `resumo` (7a); a pergunta da PO que não trava a SPEC custava um cartão a mais (15); o revisor rodou as suítes
// completas dos dois repositórios duas vezes, ~19 min (16).
{
  console.log('\n(P6) PENDENCIAS-V2 itens 5, 6, 7, 15 e 16: rota e login no comoProvar e ids conferidos; padrão exigido pelo CLAUDE.md; recusa com resumo; perguntas no gate da SPEC; áreas do mapa de testes no pedido ao revisor')
  const login = (porta) => ({ url: `http://127.0.0.1:${porta}/entrar`, passos: [{ acao: 'clicar', alvo: 'Entrar' }], entrouQuando: { texto: 'ok' } })
  // (15) e (5): a PO num projeto cuja ficha tem DOIS logins; a Arquiteta planeja depois.
  const LQ = await laboratorio({}, { logins: (porta) => ({ admin: login(porta), vendedor: login(porta) }) })
  try {
    LQ.papel({ papel: 'po' })
    await LQ.chamar('iniciar_atividade', { titulo: 'Versão na tela', objetivo: 'mostrar a versão do web e da api na tela inicial', tipo: 'desenvolvimento', porte: 'medio' })
    await LQ.chamar('registrar_atividade', { secao: 'SPEC', texto: SPEC })
    const provas = { criterios_prova: [{ id: 'C1', provaPor: 'tela' }, { id: 'C2', provaPor: 'api' }, { id: 'C3', provaPor: 'codigo' }] }
    const p1 = { id: 'p1', texto: 'A versão aparece no rodapé ou no cabeçalho da tela inicial?', opcoes: [{ rotulo: 'Rodapé', porque: 'é onde o suporte já procura a versão' }, { rotulo: 'Cabeçalho', porque: 'fica visível em qualquer rolagem' }], recomendacao: 'Rodapé' }
    const p2 = { id: 'p2', texto: 'Quando a api não responde, a versão dela some ou mostra "indisponível"?', opcoes: [{ rotulo: 'Mostra indisponível', porque: 'o suporte sabe que a api caiu' }, { rotulo: 'Some', porque: 'tela mais limpa' }] }
    const recomendacaoErrada = await LQ.chamarCompleto('aprovar_spec', { ...SPEC_OK, ...provas, perguntas: [{ ...p1, recomendacao: 'Topo' }] })
    ok('(15) perguntas com recomendacao que não é rótulo de nenhuma opção: recusa ANTES de acordar o Jean', recomendacaoErrada.erro && recomendacaoErrada.texto.includes('não é o rótulo de nenhuma opção') && LQ.perguntas.length === 0, recomendacaoErrada.texto)
    const idRepetido = await LQ.chamarCompleto('aprovar_spec', { ...SPEC_OK, ...provas, perguntas: [p1, { ...p2, id: 'p1' }] })
    ok('(15) id repetido entre as perguntas: recusa', idRepetido.erro && idRepetido.texto.includes('se repete') && LQ.perguntas.length === 0, idRepetido.texto)
    const quatro = LQ.servidor.instance._registeredTools.aprovar_spec.inputSchema.safeParse({ ...SPEC_OK, ...provas, fraseParaOJean: 'A SPEC está pronta para o seu ok.', perguntas: [p1, p2, { ...p2, id: 'p3' }, { ...p2, id: 'p4' }] })
    ok('(15) o schema aceita até 3 perguntas (4 é recusado)', quatro.success === false, JSON.stringify(quatro.error?.issues).slice(0, 200))
    LQ.fila.push({ texto: 'pode ir', aprovado: true, respostas: { p1: 'Rodapé' } })
    // C4 (Frente C, avaliação de 30/10): a PO olha a experiência antes de aprovar uma SPEC com critério de tela — um GET na API do lab basta.
    await LQ.chamar('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${LQ.api.porta}/versao` })
    const aprovada = await LQ.chamarCompleto('aprovar_spec', { ...SPEC_OK, ...provas, perguntas: [p1, p2] })
    const cartao = LQ.perguntas.at(-1)
    ok('(15) o cartão do gate-spec leva spec.perguntas [{ id, texto, opcoes: [{ rotulo, porque }], recomendacao? }] — o formato que a web renderiza', cartao?.tipo === 'gate-spec' && JSON.stringify(cartao.spec?.perguntas) === JSON.stringify([p1, p2]), JSON.stringify(cartao?.spec?.perguntas))
    ok('(15) a resposta do Jean volta à PO por id junto com o ok ("p1: Rodapé"); a pergunta que ele não respondeu é dita, não inventada', !aprovada.erro && aprovada.texto.includes('O Jean aprovou a SPEC') && aprovada.texto.includes('- p1: Rodapé') && aprovada.texto.includes('- p2: (sem resposta'), aprovada.texto)
    ok('(15) sem perguntas, o cartão não leva o campo (as outras chamadas de aprovar_spec seguem iguais)', !('perguntas' in (L.perguntas[0]?.spec ?? {})))
    // (5) na perna da Arquiteta: o comoProvar de critério de TELA precisa da rota e, com dois logins na ficha, do login.
    LQ.papel({ papel: 'arquiteta', momento: 'plano' })
    const semLogin = await LQ.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], comoProvar: 'GET /api/versao devolve 200 com web e api' }), fase(2, { atende: ['C1'], depende: [1], comoProvar: 'abrir /inicio e ver as duas versões' })], ...PLANO_BASE })
    ok('(5) dois logins na ficha e comoProvar de tela COM rota mas SEM o login: recusa "não diz qual login da ficha usar (entrar_como: admin | vendedor)"', semLogin.erro && semLogin.texto.includes('fase 2 ("Fase 2 do lab") atende C1 (tela) e o comoProvar não diz qual login da ficha usar (entrar_como: admin | vendedor)') && !semLogin.texto.includes('a rota (ou URL) da tela') && LQ.ativ().fases.length === 0, semLogin.texto)
    const semRota = await LQ.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], comoProvar: 'GET /api/versao devolve 200 com web e api' }), fase(2, { atende: ['C1'], depende: [1], comoProvar: 'entrar como admin e abrir a tela inicial' })], ...PLANO_BASE })
    ok('(5) ...com o login mas sem a rota: recusa só pela rota', semRota.erro && semRota.texto.includes('não diz a rota (ou URL) da tela') && !semRota.texto.includes('qual login'), semRota.texto)
    const semNada = await LQ.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], comoProvar: 'GET /api/versao devolve 200 com web e api' }), fase(2, { atende: ['C1'], depende: [1], comoProvar: 'abrir a tela inicial e ver as versões' })], ...PLANO_BASE })
    ok('(5) ...sem os dois: a recusa diz os dois ("a rota (ou URL) da tela nem qual login")', semNada.erro && semNada.texto.includes('a rota (ou URL) da tela nem qual login da ficha usar'), semNada.texto)
    const comRotaELogin = await LQ.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C2'], comoProvar: 'GET /api/versao devolve 200 com web e api' }), fase(2, { atende: ['C1'], depende: [1], comoProvar: 'entrar como admin, abrir /inicio e ver as duas versões no rodapé' })], ...PLANO_BASE })
    ok('(5) com a rota (/inicio) e o login (admin): o plano é gravado', !comRotaELogin.erro && LQ.ativ().fases.length === 2 && LQ.ativ().estado === 'aguardando-ok', comRotaELogin.texto)
    const urlVale = triagemMod.faltaNoComoProvarDeTela('abrir http://127.0.0.1:8080/inicio como vendedor', ['admin', 'vendedor'])
    ok('(5) faltaNoComoProvarDeTela (puro): a raiz / sozinha vale como rota (página inicial); "e/ou" no meio de palavra não', triagemMod.faltaNoComoProvarDeTela('abrir a rota / (página inicial) e ver a lista', []).length === 0 && triagemMod.faltaNoComoProvarDeTela('abrir /', []).length === 0 && triagemMod.faltaNoComoProvarDeTela('ver a tela e/ou a lista', []).length === 1)
    ok('(5) faltaNoComoProvarDeTela (puro): URL completa vale como rota; o login é casado por palavra inteira', urlVale.length === 0 && triagemMod.faltaNoComoProvarDeTela('abrir /x como administrador', ['admin', 'vendedor']).length === 1)
    await LQ.chamar('aprovar_plano', { resumo: 'Duas fases: a rota da api e a tela. Cada uma com o seu teste.', decisoes: 'nada' })
    // (5) acrescentar_fase (triagem) confere o mesmo; a correção do techlead não (herda o roteiro da fase).
    LQ.papel({ papel: 'arquiteta', momento: 'triagem' })
    const acrescentada = await LQ.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Tela de ajuda', instrucao: 'Criar `feature3.txt` com o texto da ajuda; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C1'], padroes: [PADRAO_DO_LAB], comoProvar: 'abrir a tela de ajuda e ler o texto' }], motivo: 'o teste da fase 2 mostrou que a tela de ajuda também precisa da versão (C1)' })
    ok('(5) acrescentar_fase (triagem) com fase de tela sem rota nem login: recusa "fase 3 … não diz a rota (ou URL) da tela nem qual login"; nada acrescentado', acrescentada.erro && acrescentada.texto.includes('fase 3 ("Tela de ajuda") atende C1 (tela) e o comoProvar não diz a rota (ou URL) da tela nem qual login') && LQ.ativ().fases.length === 2, acrescentada.texto)
    const ocaDesc = LQ.servidor.instance._registeredTools.definir_fases.description
    ok('(5)(6) a descrição de definir_fases explica a rota/login do comoProvar e o padrão exigido pelo CLAUDE.md; a de entregar_veredito_qa, os ids conferidos', ocaDesc.includes('ROTA E LOGIN') && ocaDesc.includes('entrar_como') && ocaDesc.includes('PADRÃO EXIGIDO PELO CLAUDE.md') && LQ.servidor.instance._registeredTools.entregar_veredito_qa.description.includes('IDS CONFERIDOS') && LQ.servidor.instance._registeredTools.aprovar_spec.description.includes('PERGUNTA QUE NÃO TRAVA A SPEC VAI JUNTO NO GATE'))
  } finally {
    LQ.limpar()
  }

  // (6) e (16): o CLAUDE.md exige um comando para .vue; o ambiente tem um mapaDeTestes por área.
  const LC = await laboratorio({}, { mapaDeTestes: { sobre: '--filter=Sobre', clientes: '--filter=Cliente', telas: 'src/telas' } })
  try {
    writeFileSync(join(LC.proj, 'CLAUDE.md'), '# lab\n\nUm arquivo por fase, com o texto da fase.\n\nToda mudança em `.vue` exige `npm run conferir:telas` antes de dizer pronto.\nRode `npm run lint` sempre que mudar `.ts`.\n', 'utf8')
    mkdirSync(join(LC.proj, 'src'), { recursive: true })
    writeFileSync(join(LC.proj, 'src', 'Sobre.vue'), '<template>versão</template>\n', 'utf8')
    git(LC.proj, 'add', '-A')
    git(LC.proj, 'commit', '-q', '-m', 'vue')
    LC.papel({ papel: 'arquiteta' })
    await LC.chamar('iniciar_atividade', { titulo: 'Versão no Sobre', objetivo: 'mostrar a versão na tela Sobre', tipo: 'desenvolvimento', porte: 'pequeno' })
    await LC.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nmostrar a versão na tela Sobre\n\n### Como saber que ficou certo\n\n- C1: quando a fase 1 entrega, o arquivo dela existe\n' })
    LC.papel({ papel: 'arquiteta', momento: 'plano' })
    const instrucaoVue = 'Mostrar a versão em `src/Sobre.vue` e criar `feature1.txt` com o texto da fase 1; só eles, nada mais.'
    const semOPadrao = await LC.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C1'], instrucao: instrucaoVue })], ...PLANO_BASE, spec_trivial: true })
    ok('(6) fase que toca .vue sem `npm run conferir:telas` nos padroes: AVISO (o plano é gravado) com a linha do CLAUDE.md', !semOPadrao.erro && LC.ativ().fases.length === 1 && semOPadrao.texto.includes('fase 1 ("Fase 1 do lab") toca .vue e o CLAUDE.md exige `npm run conferir:telas` para isso (linha: "Toda mudança em `.vue` exige') && semOPadrao.texto.includes('inclua-o nos padroes da fase'), semOPadrao.texto)
    ok('(6) ...e não avisa do `npm run lint` (exigido para .ts, que a fase não toca)', !semOPadrao.texto.includes('npm run lint'), semOPadrao.texto)
    const semVue = await LC.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C1'] })], ...PLANO_BASE, spec_trivial: true })
    ok('(6) fase que não toca .vue: sem aviso', !semVue.erro && !semVue.texto.includes('CLAUDE.md exige'), semVue.texto)
    const comOPadrao = await LC.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C1'], instrucao: instrucaoVue, padroes: [PADRAO_DO_LAB, 'CLAUDE.md: toda mudança em .vue roda `npm run conferir:telas`'] })], ...PLANO_BASE, spec_trivial: true })
    ok('(6) com o comando nos padroes: sem aviso', !comOPadrao.erro && !comOPadrao.texto.includes('CLAUDE.md exige'), comOPadrao.texto)
    await LC.chamar('aprovar_plano', { resumo: 'Uma fase que mostra a versão no Sobre.vue e entrega o arquivo da fase, com o teste da fase.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    LC.papel({ papel: 'techlead' })
    await LC.chamar('executar_fase', { numero: 1 })
    await LC.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt criado' })
    await LC.chamar('entregar_para_qa')
    ok('(setup) sem QA (critério de código): a atividade está no fechamento', LC.ativ().estado === 'revisao', LC.ativ().estado)
    LC.papel({ papel: 'arquiteta', momento: 'fechamento' })
    writeFileSync(join(LC.base, 'veredito.txt'), '- [nit] feature1.txt:1 nada grave\nComo olhei: git diff.\n', 'utf8')
    await LC.chamar('revisar_mudanca', { foco: 'a versão aparece no Sobre', caminhos: ['feature1.txt', 'src/Sobre.vue'], tipo: 'final' })
    const pedido = LC.execucoes().filter((e) => e.somenteLeitura).at(-1)?.pedido ?? ''
    const review = LC.arquivo('REVIEW.md') ?? ''
    ok('(16) o pedido ao revisor lista a área do mapa que casa com os arquivos tocados ("sobre" → `--filter=Sobre`, por src/Sobre.vue) e NÃO a que não casa (clientes), e manda rodar só essas', pedido.includes('**O que rodar (só isto):**') && pedido.includes('área **sobre** → `--filter=Sobre`') && pedido.includes('src/sobre.vue') && !pedido.includes('--filter=Cliente') && pedido.includes('NÃO rode a suíte inteira onde há área casada') && pedido.includes('rode SÓ as áreas do mapa de testes listadas abaixo'), pedido.slice(-3000))
    ok('(16) ...o REVIEW.md grava a lista do que foi pedido', review.includes('## Testes pedidos ao revisor (áreas do mapa de testes)') && review.includes('- sobre (`--filter=Sobre`)') && !review.includes('clientes'), review.slice(0, 1200))
    ok('(6) o pedido ao revisor lista `npm run conferir:telas` como verificação da casa a rodar (o CLAUDE.md exige para .vue) e o REVIEW.md grava; o `npm run lint` (.ts) fica de fora', pedido.includes('**Verificações da casa a rodar**') && pedido.includes('`npm run conferir:telas`') && !pedido.includes('`npm run lint`') && review.includes('## Verificações da casa pedidas (CLAUDE.md)') && review.includes('- `npm run conferir:telas`'), pedido.slice(-3000))
    // os puros
    // F (rodada 0): "suíte inteira" só com MOTIVO e em frase afirmativa — "toda a suíte" solta, e "a suíte inteira só se…", não contam mais.
    ok('(16)(F) planoPedeSuiteInteira (puro): "suíte inteira"/"suíte completa" COM motivo; "toda a suíte" sem motivo e a frase de passagem não', fechamento.planoPedeSuiteInteira('a suíte inteira, porque a mudança atravessa o sistema') && fechamento.planoPedeSuiteInteira('suíte completa: a mudança atravessa o sistema') && !fechamento.planoPedeSuiteInteira('toda a suíte') && !fechamento.planoPedeSuiteInteira('os testes da área do cliente'))
    const comSuite = fechamento.pedidoDeTestesPorArea([{ nome: 'api', areas: [{ area: 'cliente', argumentos: '--filter=Cliente', porque: ['app/x.php'] }], semMapa: false, arquivos: ['app/x.php'] }], 'a suíte inteira, porque a mudança atravessa o sistema')
    ok('(16) com "suíte inteira" justificada no escopo_de_teste: o pedido manda a suíte inteira e a lista diz a regra', comSuite.paragrafo.includes('a SUÍTE INTEIRA, porque o plano pediu') && comSuite.lista[0] === 'api: suíte inteira [regra: o plano pediu a suíte inteira com motivo: a suíte inteira, porque a mudança atravessa o sistema]', JSON.stringify(comSuite))
    const nenhuma = fechamento.pedidoDeTestesPorArea([{ nome: 'web', areas: [], semMapa: false, arquivos: ['src/outro.vue'] }], 'os testes da área')
    ok('(16) mapa sem área casada: manda rodar só o escopo do plano, e diz que o diff a mais é achado, não suíte inteira', nenhuma.paragrafo.includes('nenhuma área do mapa de testes casa') && nenhuma.paragrafo.includes('isso é achado, não motivo para a suíte inteira') && nenhuma.lista[0].startsWith('web: nenhuma área do mapa casou'), JSON.stringify(nenhuma))
    const areas = fechamento.areasDoMapaParaArquivos({ cliente: '--filter=Cliente', arquitetura: '--testsuite=Arquitetura', telas: 'src/telas', os: '--filter=OrdemServico' }, ['app/Http/Controllers/ClienteController.php', 'src/telas/Sobre.vue'])
    ok('(16) areasDoMapaParaArquivos (puro): casa pelo valor do filtro (cliente ↔ ClienteController) e pelo caminho (src/telas); arquitetura e os ficam de fora', areas.map((a) => a.area).join() === 'cliente,telas' && areas[0].porque[0] === 'app/http/controllers/clientecontroller.php', JSON.stringify(areas))
    const exig = triagemMod.exigenciasDoClaudeMd('# x\n\nToda mudança em `.vue` exige `npm run conferir:telas`.\nAo mexer em `src/telas/`, rode `npm run telas`.\n`npm test` é o teste.\nArquivos `.md` são documentação.\nSempre que mudar *.blade.php, precisa de `php artisan view:cache`.\n')
    ok('(6) exigenciasDoClaudeMd (puro): extrai comando + alvo das linhas com crases e exige|roda|precisa|obrigatório|sempre; linha sem alvo ou sem comando não é exigência', exig.length === 3 && exig[0].comando === 'npm run conferir:telas' && exig[0].alvos.join() === '.vue' && exig[1].comando === 'npm run telas' && exig[1].alvos.join() === 'src/telas/' && exig[2].comando === 'php artisan view:cache' && exig[2].alvos.join() === '.blade.php', JSON.stringify(exig))
    ok('(6) arquivoCasaComAlvo (puro): extensão, pasta e glob', triagemMod.arquivoCasaComAlvo('resources/views/x.blade.php', '.blade.php') && triagemMod.arquivoCasaComAlvo('src/telas/Sobre.vue', 'src/telas/') && !triagemMod.arquivoCasaComAlvo('src/Sobre.vue', 'src/telas/') && triagemMod.arquivoCasaComAlvo('a/b.blade.php', '*.blade.php'))
  } finally {
    LC.limpar()
  }

  // (7a) a RECUSA de qualquer ferramenta leva `resumo` no ferramenta-resultado — inclusive a de perguntar_ao_jean (a 1ª da PO em 27/10 saiu sem).
  const { resultadoDeFerramenta } = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  const recusaDaPergunta = resultadoDeFerramenta('perguntar_ao_jean', 'Recusado: não há checkpoint de fases armado', false)
  ok('(7a) ponte: a recusa de perguntar_ao_jean sai com ok false E resumo; a resposta ok do Jean segue sem resumo', recusaDaPergunta.ok === false && recusaDaPergunta.resumo === 'Recusado: não há checkpoint de fases armado' && !('resumo' in resultadoDeFerramenta('perguntar_ao_jean', 'Faça em Haiku.', false)), JSON.stringify(recusaDaPergunta))
}

// --- (R) Regra do teste (decisão do Jean, 28/10, depois da rodada 0 da REIN) e os itens E, G, J, P da rodada 0 --------------------------
// Fatos medidos na rodada 0: o dev da fase 3 rodou `php artisan test --filter=Os` (673 testes, no docker) várias vezes em 106 chamadas (20 min,
// US$ 5,29); o revisor achou um [bloqueia] por dado real do teste05 num teste versionado; o techlead em Haiku estourou o teto de 200 do
// veredito 3×; o dev criou `~/atividades/<outra>/provas/`; o CLAUDE.md da Ctrle7Api entra inteiro no system prompt do dev (~6 KB sobre a
// ferramenta). A regra: o techlead decide arquivo, caso e situação do teste e confere a redundância contra os testes da área ANTES do dev.
console.log('\n(R) Regra do teste: decidir_teste antes de executar_fase, o comando do arquivo/caso, o pacote do dev, julgar_fase e o teste extra; E, G, J, P')
{
  const CLAUDE_MD_COM_FERRAMENTA = [
    '# lab',
    '',
    'Um arquivo por fase, com o texto da fase.',
    '',
    '## Comandos',
    '',
    '- `node testar.mjs` roda a suíte do lab.',
    '',
    '## Skills e subagentes',
    '',
    'Use a skill `code-review-lab` ao fim de cada tarefa. O subagente `revisor` lê o diff.',
    '',
    '## Hooks do Claude Code',
    '',
    'O hook PreToolUse bloqueia `git push`.',
    '',
    '### Worktrees',
    '',
    'Cada tarefa numa worktree.',
    '',
    '## Modos de permissão',
    '',
    'Plan mode para explorar; acceptEdits para editar.',
    '',
    '## Regras de ouro',
    '',
    '- Nunca commite .env.',
    ''
  ].join('\n')
  // O mapa casa como o item F manda (valor do filtro contra o nome do arquivo sem extensão): `feature1` ↔ feature1.txt; `outra` não casa.
  const LR = await laboratorio({}, { mapaDeTestes: { feature: '--filter=feature1', outra: '--filter=outra' } })
  try {
    // Os testes existentes da área: um arquivo que cita feature1 (dois casos) e outro que não cita; o CLAUDE.md com seções sobre a ferramenta (P).
    mkdirSync(join(LR.proj, 'tests'), { recursive: true })
    writeFileSync(join(LR.proj, 'tests', 'feature1.test.mjs'), "import { test, it } from 'node:test'\ntest('cria feature1', () => {})\nit('lê feature1', () => {})\n", 'utf8')
    writeFileSync(join(LR.proj, 'tests', 'outro.test.mjs'), "import { test } from 'node:test'\ntest('outra coisa', () => {})\n", 'utf8')
    writeFileSync(join(LR.proj, 'CLAUDE.md'), CLAUDE_MD_COM_FERRAMENTA, 'utf8')
    git(LR.proj, 'add', '-A')
    git(LR.proj, 'commit', '-q', '-m', 'testes da área')

    // PENDENCIAS-V3 1.16 (AQ, P2b da REIN): o repositório declara os comandos de teste sob `desenvolvimento` (a regra do ambiente da
    // atividade que não declara nenhum é a função pura `comandosDeclarados`, provada em testar-comandos-de-teste). Aqui, o encanamento
    // até decidir_teste: um script próprio (sem corredor) só é aceito por igualdade com o declarado — é o que prova que a lista chegou.
    const caminhoDosAmbientes = join(LR.proj, '.IA', 'environment', 'ambientes.json')
    const ambientesDoLab = JSON.parse(readFileSync(caminhoDosAmbientes, 'utf8'))
    ambientesDoLab.desenvolvimento = { host: 'local', pasta: LR.proj, branchBase: 'main', comandosDeTeste: ['./suite-lab.sh'] }
    writeFileSync(caminhoDosAmbientes, JSON.stringify(ambientesDoLab), 'utf8')

    LR.papel({ papel: 'arquiteta' })
    await LR.chamar('iniciar_atividade', { titulo: 'Regra do teste', objetivo: 'provar que o techlead decide o teste da fase antes do dev', tipo: 'desenvolvimento', porte: 'pequeno' })
    await LR.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar que o techlead decide o teste da fase antes do dev\n\n### Como saber que ficou certo\n\n- C1: quando a fase 1 entrega, o arquivo dela existe\n- C2: quando a fase 2 entrega, o arquivo dela existe\n- C3: o ambiente foi conferido\n' })
    LR.papel({ papel: 'arquiteta', momento: 'plano' })
    await LR.chamar('definir_fases', {
      fases: [
        fase(1, { atende: ['C1'], teste: 'rodar `node --test tests/feature1.test.mjs`: sai 0 e o caso novo passa' }),
        fase(2, { atende: ['C2'], teste: 'rodar `node --test tests/feature1.test.mjs`: sai 0' }),
        { nome: 'Conferir o ambiente', instrucao: 'Conferir no ambiente que a pasta do lab existe, com consultar_ambiente.', teste: 'a consulta mostra a pasta', depende: [], atende: ['C3'], tipo: 'ambiente', comoProvar: 'ver a consulta' }
      ],
      ...PLANO_BASE,
      spec_trivial: true
    })
    await LR.chamar('aprovar_plano', { resumo: 'Duas fases de código e uma de ambiente: cada fase de código entrega um arquivo e prova com um caso de teste decidido pelo techlead.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    ok('(R setup) plano aprovado com 3 fases (duas de código, uma de ambiente)', LR.ativ().estado === 'executando' && LR.ativ().fases.length === 3, LR.ativ().estado)

    // ---- a recusa reparadora: executar_fase sem decidir_teste traz os testes da área (mapa + git grep), e nenhum dev abre --------------
    LR.papel({ papel: 'techlead' })
    LR.decidirSozinho(false)
    const execucoesAntes = LR.execucoes().length
    const semDecisao = await LR.chamarCompleto('executar_fase', { numero: 1 })
    ok('(R) executar_fase (techlead) sem decidir_teste RECUSA, mandando decidir o teste desta fase com decidir_teste', semDecisao.erro && semDecisao.texto.includes('decida o teste desta fase com decidir_teste') && semDecisao.texto.includes('Aqui estão os testes existentes da área'), semDecisao.texto)
    ok('(R) ...a recusa lista a área do mapaDeTestes que casa com feature1.txt (e não a outra)', semDecisao.texto.includes('feature: `--filter=feature1`') && !semDecisao.texto.includes('outra: `--filter=outra`'), semDecisao.texto)
    ok('(R) ...e o arquivo de teste que cita feature1, com os nomes dos casos (git grep), sem o que não cita', semDecisao.texto.includes('`tests/feature1.test.mjs`: cria feature1, lê feature1') && !semDecisao.texto.includes('outro.test.mjs`:'), semDecisao.texto)
    ok('(R) ...nenhum dev abriu e a fase segue pendente', LR.execucoes().length === execucoesAntes && LR.ativ().fases[0].estado === 'pendente' && LR.ativ().fases[0].testeDecidido === undefined)
    const juntasSem = await LR.chamarCompleto('executar_fases', { numeros: [1, 2] })
    ok('(R) executar_fases também recusa a fase sem decisão, dizendo qual', juntasSem.erro && juntasSem.texto.includes('fase 1: a fase 1 ("Fase 1 do lab") ainda não tem o teste decidido') && LR.execucoes().length === execucoesAntes, juntasSem.texto)
    ok('(R) a descrição de executar_fase explica a regra (decidir_teste, arquivo/caso, o bloco do dev, o aviso do comando largo, provas/) e a meta de observações', /decidir_teste[^]*ARQUIVO\/CASO decidido[^]*O teste desta fase \(decidido pelo techlead\)[^]*AVISA[^]*provas\/[^]*meta do techlead é 2/.test(LR.servidor.instance._registeredTools.executar_fase.description))

    // ---- decidir_teste: as recusas reparadoras ------------------------------------------------------------------------------------------
    LR.papel({ papel: 'arquiteta' })
    const daArquiteta = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/feature1.test.mjs', caso: 'x', situacao: 'estendido', redundancia: 'nenhum caso cria o arquivo da fase' })
    ok('(R) decidir_teste é do techlead: a Arquiteta (modo antigo) é recusada', daArquiteta.erro && daArquiteta.texto.includes('é do techlead'), daArquiteta.texto)
    LR.papel({ papel: 'techlead' })
    const longa = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/feature1.test.mjs', caso: 'x', situacao: 'estendido', redundancia: 'x'.repeat(520) })
    ok('(R) redundancia acima de 400 recusa dizendo o teto', longa.erro && longa.texto.includes('redundancia') && longa.texto.includes('400'), longa.texto)
    const naoTeste = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'src/feature1.mjs', caso: 'x', situacao: 'novo', redundancia: 'nenhum caso cria o arquivo da fase' })
    ok('(R) arquivo que não é de teste recusa', naoTeste.erro && naoTeste.texto.includes('não parece um arquivo de teste'), naoTeste.texto)
    const novoExistente = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/feature1.test.mjs', caso: 'x', situacao: 'novo', redundancia: 'nenhum caso cria o arquivo da fase' })
    ok('(R) "novo" num arquivo que já existe recusa, apontando "estendido"', novoExistente.erro && novoExistente.texto.includes('JÁ existe') && novoExistente.texto.includes('estendido'), novoExistente.texto)
    const estendidoSemArquivo = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/nada.test.mjs', caso: 'x', situacao: 'estendido', redundancia: 'nenhum caso cria o arquivo da fase' })
    ok('(R) "estendido" num arquivo que não existe recusa', estendidoSemArquivo.erro && estendidoSemArquivo.texto.includes('não existe no repositório'), estendidoSemArquivo.texto)
    const casoErrado = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/feature1.test.mjs', caso: 'caso que não existe', situacao: 'ja-coberto', redundancia: 'o caso já existe' })
    ok('(R) "ja-coberto" com caso que não está no arquivo recusa, listando os casos reconhecidos', casoErrado.erro && casoErrado.texto.includes('cria feature1, lê feature1'), casoErrado.texto)
    const comandoRuim = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/feature1.test.mjs', caso: 'x', situacao: 'estendido', redundancia: 'nenhum caso cria o arquivo da fase', comando: 'rm -rf tests' })
    ok('(R) comando que não é de teste aceito recusa', comandoRuim.erro && comandoRuim.texto.includes('comando de teste aceito'), comandoRuim.texto)
    // PENDENCIAS-V3 1.16 (AQ): a atividade é de `homologacao`, que não declara comandos; o declarado em `desenvolvimento` vale mesmo assim.
    ok('(AQ) a recusa lista o comando declarado no ambientes.json do repositório (`desenvolvimento`)', comandoRuim.texto.includes('`./suite-lab.sh`'), comandoRuim.texto)
    // sem-suite (rodada 1 da REIN, 28/10): repositório sem suíte — arquivo de código, comando só php -l; nunca um arquivo de teste
    const semSuiteComTeste = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/feature1.test.mjs', caso: 'x', situacao: 'sem-suite', redundancia: 'o repositório não tem suíte' })
    ok('(Y) "sem-suite" com arquivo de teste recusa (é para repositório SEM suíte)', semSuiteComTeste.erro && semSuiteComTeste.texto.includes('repositório SEM suíte'), semSuiteComTeste.texto)
    const semSuiteComandoRuim = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'api/v1/recursos/Pendencias.php', caso: 'GET /pendencias?idos= devolve número e loja', situacao: 'sem-suite', redundancia: 'o repositório não tem suíte', comando: 'php artisan test' })
    // BA (1.26): o lab declara ./suite-lab.sh, então "sem-suite" cai antes, na regra do repositório com suíte (a do php -l fica para repositório sem declarado).
    ok('(Y/BA) "sem-suite" num repositório com comando declarado recusa antes de olhar o comando', semSuiteComandoRuim.erro && semSuiteComandoRuim.texto.includes('declara comando de teste'), semSuiteComandoRuim.texto)
    const deAmbiente = await LR.chamarCompleto('decidir_teste', { numero: 3, arquivo: 'tests/feature1.test.mjs', caso: 'x', situacao: 'estendido', redundancia: 'nenhum' })
    ok('(R) fase de ambiente não tem teste a decidir', deAmbiente.erro && deAmbiente.texto.includes('não tem teste a decidir'), deAmbiente.texto)
    ok('(R) nada foi gravado pelas recusas', LR.ativ().fases.every((f) => f.testeDecidido === undefined))
    // PENDENCIAS-V3 1.16 (AQ): o encanamento do declarado até decidir_teste (a decisão de verdade da fase 1 vem logo abaixo e a substitui).
    const declaradoDoRepo = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/feature1.test.mjs', caso: 'x', situacao: 'estendido', redundancia: 'nenhum caso cria o arquivo da fase', comando: './suite-lab.sh' })
    ok('(AQ) decidir_teste aceita o comando declarado sob `desenvolvimento` do repositório (script próprio, só por igualdade)', !declaradoDoRepo.erro && LR.ativ().fases[0].testeDecidido?.comando === './suite-lab.sh', declaradoDoRepo.texto)
    // PENDENCIAS-V3 1.23 (AX): no Pest o caso é a descrição; num phpunit clássico continua sendo o nome do método.
    writeFileSync(join(LR.proj, 'tests', 'PestLab.php'), "<?php\n\nit('passa por toda rota da API no roteiro', fn () => expect(true)->toBeTrue());\n", 'utf8')
    writeFileSync(join(LR.proj, 'tests', 'UnitLab.php'), "<?php\n\nclass UnitLab extends TestCase\n{\n    public function test_passa(): void\n    {\n    }\n}\n", 'utf8')
    git(LR.proj, 'add', '-A')
    git(LR.proj, 'commit', '-q', '-m', 'testes php do lab')
    const pestComDescricao = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/PestLab.php', caso: 'passa por toda rota da API no roteiro', situacao: 'ja-coberto', redundancia: 'o caso já confere o roteiro inteiro', fora_do_plano: 'o lab não tem arquivo de Pest no plano; a regra do nome é o que se prova aqui' })
    ok('(AX) Pest: a descrição do it(…) é aceita como caso e casa com o ja-coberto', !pestComDescricao.erro && LR.ativ().fases[0].testeDecidido?.caso === 'passa por toda rota da API no roteiro', pestComDescricao.texto)
    const pestNovo = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/OutroPestLab.php', caso: 'descrição livre de caso novo', situacao: 'novo', redundancia: 'não há caso para isto' })
    ok('(AX) ...arquivo Pest que ainda não existe, sem tests/Pest.php: a regra do nome de método continua (recusa)', pestNovo.erro && pestNovo.texto.includes('NOME do método'), pestNovo.texto)
    const phpunitComEspaco = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/UnitLab.php', caso: 'passa com espaço', situacao: 'ja-coberto', redundancia: 'o caso test_passa já cobre' })
    ok('(AX) phpunit clássico: caso com espaço continua recusado como nome de método', phpunitComEspaco.erro && phpunitComEspaco.texto.includes('NOME do método'), phpunitComEspaco.texto)
    ok('(AX) ehArquivoPest: it(…) no arquivo ou tests/Pest.php no repositório; .mjs nunca', techleadMod.ehArquivoPest(LR.proj, 'tests/PestLab.php') && !techleadMod.ehArquivoPest(LR.proj, 'tests/UnitLab.php') && !techleadMod.ehArquivoPest(LR.proj, 'tests/feature1.test.mjs'))

    // PENDENCIAS-V3 1.26 (BA, prova da P2b): `sem-suite` é do repositório (o lab declara ./suite-lab.sh → recusa); a fase sem teste é `sem-teste`,
    // que não monta corredor nenhum e aceita uma LEITURA como comando.
    const semSuiteComDeclarado = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'provas/assinatura.txt', caso: 'md5 agregado da árvore', situacao: 'sem-suite', redundancia: 'a fase só mede a árvore e grava a assinatura em provas/' })
    ok('(BA) "sem-suite" num repositório que declara comando de teste recusa, apontando "sem-teste"', semSuiteComDeclarado.erro && semSuiteComDeclarado.texto.includes('declara comando de teste') && semSuiteComDeclarado.texto.includes('"sem-teste"') && semSuiteComDeclarado.texto.includes('./suite-lab.sh'), semSuiteComDeclarado.texto)
    const semTesteComEscrita = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'provas/assinatura.txt', caso: 'md5 agregado da árvore', situacao: 'sem-teste', redundancia: 'a fase só mede a árvore e grava a assinatura em provas/', comando: 'rm -rf provas' })
    ok('(BA) "sem-teste" com comando que não é leitura recusa', semTesteComEscrita.erro && semTesteComEscrita.texto.includes('é uma LEITURA'), semTesteComEscrita.texto)
    const semTesteComCorredor = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'provas/assinatura.txt', caso: 'md5 agregado da árvore', situacao: 'sem-teste', redundancia: 'a fase só mede a árvore e grava a assinatura em provas/', comando: './suite-lab.sh' })
    ok('(BA) "sem-teste" com o corredor como comando recusa (nenhum corredor roda numa fase sem teste)', semTesteComCorredor.erro && semTesteComCorredor.texto.includes('é uma LEITURA'), semTesteComCorredor.texto)
    const semTesteArquivoDeTeste = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/feature1.test.mjs', caso: 'x', situacao: 'sem-teste', redundancia: 'a fase só mede a árvore e grava a assinatura em provas/' })
    ok('(BA) "sem-teste" com arquivo de teste recusa (é para fase SEM teste a escrever)', semTesteArquivoDeTeste.erro && semTesteArquivoDeTeste.texto.includes('fase SEM teste'), semTesteArquivoDeTeste.texto)
    const semTeste = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'provas/assinatura.txt', caso: 'md5 agregado da árvore', situacao: 'sem-teste', redundancia: 'a fase só mede a árvore e grava a assinatura em provas/', comando: 'cat README.md' })
    ok('(BA) "sem-teste" com leitura: aceita, grava e diz que nenhum corredor roda e que a leitura é anexada', !semTeste.erro && semTeste.texto.includes('Fase SEM teste: nenhum corredor roda') && semTeste.texto.includes('roda a leitura `cat README.md`') && LR.ativ().fases[0].testeDecidido?.situacao === 'sem-teste' && LR.ativ().fases[0].testeDecidido?.comando === 'cat README.md', semTeste.texto)
    const semTesteSemComando = await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'dist/index.html', caso: 'build de produção com COMMIT.txt', situacao: 'sem-teste', redundancia: 'empacotamento, não comportamento: nenhum caso da suíte cobre o build' })
    ok('(BA) "sem-teste" sem comando: aceita um arquivo que ainda não existe, sem corredor', !semTesteSemComando.erro && semTesteSemComando.texto.includes('nenhum corredor roda') && !semTesteSemComando.texto.includes('roda a leitura'), semTesteSemComando.texto)
    const montadoSemTeste = techleadMod.comandoDoTesteDecidido('`./suite-lab.sh` passa', { arquivo: 'provas/assinatura.txt', caso: 'md5', situacao: 'sem-teste', comando: 'cat README.md' }, ['./suite-lab.sh'], LR.proj)
    const montadoSemTesteVazio = techleadMod.comandoDoTesteDecidido('`./suite-lab.sh` passa', { arquivo: 'dist/index.html', caso: 'build', situacao: 'sem-teste' }, ['./suite-lab.sh'], LR.proj)
    ok('(BA puro) comandoDoTesteDecidido em sem-teste: a leitura como está, ou nada — nunca o corredor do plano/declarado', montadoSemTeste.comando === 'cat README.md' && montadoSemTeste.montado === 'cat README.md' && montadoSemTesteVazio.comando === null && montadoSemTesteVazio.montado === null, JSON.stringify([montadoSemTeste, montadoSemTesteVazio]))
    const blocoSemTeste = techleadMod.blocoDoTesteDecididoParaODev({ arquivo: 'provas/assinatura.txt', caso: 'md5 agregado', situacao: 'sem-teste', redundancia: 'só mede', comando: 'cat README.md', em: 'x', tentativa: 1 }, 'cat README.md', '/home/x/atividades/a/provas')
    ok('(BA puro) o bloco do dev em sem-teste diz "NÃO tem teste a escrever", "não rode a suíte", "fase sem teste" e a leitura', blocoSemTeste.includes('NÃO tem teste a escrever') && blocoSemTeste.includes('não rode a suíte') && blocoSemTeste.includes('fase sem teste') && blocoSemTeste.includes('roda `cat README.md`'), blocoSemTeste)
    ok('(BA puro) ehComandoDeLeituraDaFase: cat/md5sum/php -l/git status sim; rm, corredor e redirecionamento não', ['cat x.txt', 'md5sum app/a.php', 'php -l provas/prova.php', 'git status --short', 'grep -rl Pendência dist/assets'].every((c) => techleadMod.ehComandoDeLeituraDaFase(c)) && ['rm -rf x', './suite-lab.sh', 'cat x > y', 'php artisan test', 'cat a && rm b'].every((c) => !techleadMod.ehComandoDeLeituraDaFase(c)))
    // Volta a fase 1 ao teste que as seções seguintes esperam.
    await LR.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'tests/feature1.test.mjs', caso: 'cria feature1', situacao: 'ja-coberto', redundancia: 'o caso já existe e prova a fase' })

    // ---- a decisão grava na fase e no plano.json, e monta o comando do arquivo/caso ---------------------------------------------------
    const decidida = await LR.chamar('decidir_teste', { numero: 1, arquivo: 'tests/feature1.test.mjs', caso: 'cria feature1 de novo', situacao: 'estendido', redundancia: 'os casos "cria feature1" e "lê feature1" não conferem o texto da fase; este caso confere' })
    const COMANDO_1 = 'node --test --test-name-pattern="cria feature1 de novo" tests/feature1.test.mjs'
    ok('(R) decidir_teste grava fases[1].testeDecidido no atividade.json e no plano.json', decidida.includes('Gravado em fases[1].testeDecidido (atividade.json e plano.json)') && LR.ativ().fases[0].testeDecidido?.arquivo === 'tests/feature1.test.mjs' && LR.ativ().fases[0].testeDecidido?.situacao === 'estendido' && LR.ativ().fases[0].testeDecidido?.tentativa === 1 && LR.json('plano.json').fases[0].testeDecidido?.caso === 'cria feature1 de novo', decidida)
    ok('(R) ...o comando da fase passa a ser o do arquivo/caso (família node --test), montado sobre o corredor do plano', decidida.includes(`O comando da fase passa a ser \`${COMANDO_1}\``) && decidida.includes('executar_fase 1'), decidida)
    ok('(R) ...e sai o evento teste-decidido', LR.eventos.some((e) => e.event === 'teste-decidido' && e.numero === 1 && e.situacao === 'estendido' && e.comando === COMANDO_1))
    ok('(R) o plano.json continua válido para o validador (o campo é ignorado por ele)', estado.validarPlano(LR.json('plano.json')).ok === true, JSON.stringify(estado.validarPlano(LR.json('plano.json'))))

    // ---- executar_fase com a decisão: o dev recebe o bloco, o harness roda o comando decidido, o status leva o teste -------------------
    // 15/11 (avaliação de 14/11, 3.1): o comentário do Jean no ok do plano que cita a fase chega ao pedido do dev ("Já decidido").
    const caminhoDaAtividade = join(LR.pastaAtiva(), 'atividade.json')
    const comAtividade = (muda) => {
      const j = JSON.parse(readFileSync(caminhoDaAtividade, 'utf8'))
      muda(j)
      writeFileSync(caminhoDaAtividade, JSON.stringify(j))
    }
    comAtividade((j) => {
      j.comentariosDoJean = [
        { id: 'cj-4', em: new Date().toISOString(), cartao: 'Aprovação · plano', texto: 'Na fase 1 leia sempre o cabeçalho do arquivo, nunca o cache.' },
        { id: 'cj-5', em: new Date().toISOString(), cartao: 'Aprovação · plano', texto: 'Só na fase 7 use o prefixo antigo.' }
      ]
    })
    const f1 = await LR.chamar('executar_fase', { numero: 1 })
    const pedido1 = LR.execucoes().at(-1).pedido
    ok('(R)(3.1) o pedido do dev da fase 1 leva o cj do ok do plano que cita a fase, em "Já decidido (não pergunte de novo)", e não o de outra fase', pedido1.includes('**Já decidido (não pergunte de novo)**') && pedido1.includes('cj-4') && pedido1.includes('leia sempre o cabeçalho') && !pedido1.includes('cj-5'), pedido1.slice(-900))
    comAtividade((j) => {
      delete j.comentariosDoJean
    })
    const sistema1 = LR.execucoes().at(-1).sistema
    ok('(R) executar_fase aceita a fase decidida e o harness roda o comando do arquivo/caso (não o filtro largo)', f1.includes('Pacote da fase 1') && f1.includes(`**Teste da fase:** \`${COMANDO_1}\``) && LR.eventos.some((e) => e.event === 'teste-da-fase' && e.numero === 1 && e.comando === COMANDO_1), f1.slice(0, 900))
    ok('(R) o pedido do dev leva "O teste desta fase (decidido pelo techlead)": arquivo, caso, situação, por que não é redundante, "escreva SÓ este caso", "rode SÓ este arquivo, uma vez" com o comando',
      pedido1.includes('**O teste desta fase** (decidido pelo techlead): arquivo `tests/feature1.test.mjs` · caso `cria feature1 de novo` · situação: estendido. Por que não é redundante: os casos') && pedido1.includes('Escreva SÓ este caso (no arquivo que já existe: `tests/feature1.test.mjs`)') && pedido1.includes(`rode SÓ este arquivo, uma vez: \`${COMANDO_1}\``), pedido1.slice(-1200))
    ok('(R)(J) ...e o caminho absoluto de provas/ da atividade', pedido1.includes(`e script descartável vão em \`${join(LR.pastaAtiva(), 'provas')}\``), pedido1.slice(-600))
    const status1 = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(pedido1)?.[1] ?? '{}')
    ok('(R) o status em JSON do dev leva fase.testeDecidido (arquivo, caso, situação)', status1.fase?.testeDecidido?.arquivo === 'tests/feature1.test.mjs' && status1.fase?.testeDecidido?.situacao === 'estendido', JSON.stringify(status1.fase))
    ok('(R) sem aviso de comando largo: o comando aponta só o arquivo decidido', !f1.includes('não aponta o arquivo decidido') && !f1.includes('cita 2 arquivos'), f1.slice(0, 600))
    ok('(R)(J) a ponte recebe pastaDaAtividade e pastaDasAtividades (o envelope recusa escrita em outra pasta de ~/atividades)', LR.execucoes().at(-1).pastaDaAtividade === LR.pastaAtiva() && LR.execucoes().at(-1).pastaDasAtividades === join(LR.base, 'atividades'), JSON.stringify({ a: LR.execucoes().at(-1).pastaDaAtividade, b: LR.pastaAtiva() }))
    // (P) o CLAUDE.md no system prompt do dev sem as seções sobre a ferramenta, com a nota de quantas saíram.
    ok('(P) o system prompt do dev leva o CLAUDE.md SEM as seções sobre a ferramenta (skills/subagentes, hooks + worktrees, modos de permissão) e com as de código', sistema1.includes('## Comandos') && sistema1.includes('## Regras de ouro') && sistema1.includes('Nunca commite .env') && !sistema1.includes('code-review-lab') && !sistema1.includes('PreToolUse') && !sistema1.includes('Cada tarefa numa worktree') && !sistema1.includes('acceptEdits'), sistema1.slice(0, 1200))
    ok('(P) ...e diz "3 seções sobre a ferramenta omitidas", nomeando-as', sistema1.includes('(3 seções sobre a ferramenta omitidas: Skills e subagentes · Hooks do Claude Code · Modos de permissão)'), sistema1.slice(0, 1200))
    const j1 = await LR.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: `${COMANDO_1} rodou; feature1.txt criado; nenhum teste extra` })
    ok('(R) julgar_fase passou:true sem teste extra fecha a fase', j1.includes('fase concluída') && LR.ativ().fases[0].estado === 'ok', j1)

    // ---- ja-coberto: o dev não escreve teste; o dev que toca outro teste é cobrado em julgar_fase ---------------------------------------
    const coberta = await LR.chamar('decidir_teste', { numero: 2, arquivo: 'tests/feature1.test.mjs', caso: 'lê feature1', situacao: 'ja-coberto', redundancia: 'o caso "lê feature1" já abre o arquivo da fase 2 e confere o texto' })
    ok('(R) ja-coberto: a resposta diz que o dev não escreve teste', coberta.includes('não escreva teste'), coberta)
    await LR.chamar('executar_fase', { numero: 2, instrucao: 'Criar o arquivo `feature2.txt` com o texto da fase 2; só ele, nada mais. CRIAR-ARQUIVO:tests/extra.test.mjs' })
    const pedido2 = LR.execucoes().at(-1).pedido
    ok('(R) ja-coberto no pacote do dev: "Não escreva teste: o caso `lê feature1` de `tests/feature1.test.mjs` já prova esta fase; rode SÓ este arquivo, uma vez"', pedido2.includes('situação: já coberto') && pedido2.includes('Não escreva teste: o caso `lê feature1` de `tests/feature1.test.mjs` já prova esta fase; rode SÓ este arquivo, uma vez: `node --test --test-name-pattern="lê feature1" tests/feature1.test.mjs`'), pedido2.slice(-900))
    ok('(R) o dev falso tocou um teste extra (tests/extra.test.mjs) e o pacote o mediu', (LR.ativ().fases[1].arquivosTocados ?? []).includes('tests/extra.test.mjs'), JSON.stringify(LR.ativ().fases[1].arquivosTocados))
    const extraSemMotivo = await LR.chamarCompleto('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'rodou; feature2.txt criado' })
    ok('(R) julgar_fase passou:true com teste extra SEM testes_extras_justificados: recusa, listando o arquivo e as duas saídas', extraSemMotivo.erro && extraSemMotivo.texto.includes('tocou arquivo de teste ALÉM do decidido (`tests/feature1.test.mjs`): `tests/extra.test.mjs`') && extraSemMotivo.texto.includes('"testes_extras_justificados"') && LR.ativ().fases[1].estado === 'em-curso', extraSemMotivo.texto)
    const extraVazio = await LR.chamarCompleto('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'rodou; feature2.txt criado', testes_extras_justificados: '   ' })
    ok('(R) ...justificativa em branco não vale', extraVazio.erro && extraVazio.texto.includes('ALÉM do decidido'), extraVazio.texto)
    const extraComMotivo = await LR.chamar('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'rodou; feature2.txt criado', testes_extras_justificados: 'o molde do teste é compartilhado com a fase 1' })
    ok('(R) ...com a justificativa, a fase fecha', extraComMotivo.includes('fase concluída') && LR.ativ().fases[1].estado === 'ok', extraComMotivo)
    ok('(R) a descrição de julgar_fase diz a régua do teste extra e a meta de observações', /testes_extras_justificados[^]*observar_projeto[^]*por perna/.test(LR.servidor.instance._registeredTools.julgar_fase.description))

    // ---- a fase de ambiente dispensa a decisão -------------------------------------------------------------------------------------------
    const ambiente = await LR.chamarCompleto('executar_fase', { numero: 3 })
    ok('(R) fase de ambiente roda sem decidir_teste (dispensa)', !ambiente.erro && ambiente.texto.includes('é de AMBIENTE') && LR.ativ().fases[2].estado === 'em-curso', ambiente.texto)

    // ---- (E) os textos e o teto 400 ------------------------------------------------------------------------------------------------------
    const descE = (n) => LR.servidor.instance._registeredTools[n].description
    ok('(E) entregar_para_qa: "a correção se confere com conferir_correcao", não "o review seguinte"', descE('entregar_para_qa').includes('a correção se confere com `conferir_correcao`') && !descE('entregar_para_qa').includes('o review seguinte é o veredito') && descE('entregar_para_qa').includes('não encerre o turno com texto'))
    ok('(E) TETOS_DOS_AGENTES.veredito é 400, observacoesDoTechlead 2, redundanciaDoTeste 400', descricoes.TETOS_DOS_AGENTES.veredito === 400 && descricoes.TETOS_DOS_AGENTES.observacoesDoTechlead === 2 && descricoes.TETOS_DOS_AGENTES.redundanciaDoTeste === 400)
    ok('(E) a descrição e o esquema de julgar_fase dizem o teto 400', descE('julgar_fase').includes('até 400 caracteres') && techleadMod.ESQUEMA_JULGAR_FASE.veredito.description.includes('400'))
    LR.papel({ papel: 'techlead' })
    const veredito250 = await LR.chamarCompleto('julgar_fase', { numero: 3, passou: false, veredito: 'a'.repeat(250) })
    ok('(E) veredito de 250 caracteres passa pelo teto (a fase 3 reprovada volta a pendente)', !veredito250.erro && LR.ativ().fases[2].estado === 'pendente', veredito250.texto)
    // 02/11: a recusa anterior do mesmo campo (no mesmo processo) dá 30% à 2ª tentativa (520): o caso acima dela é 600.
    const veredito400 = await LR.chamarCompleto('julgar_fase', { numero: 3, passou: false, veredito: 'a'.repeat(600) })
    ok('(E) veredito de 600 caracteres é recusado dizendo o teto 400', veredito400.erro && veredito400.texto.includes('400'), veredito400.texto)
    ok('(E) entregarParaQa (atividades.ts): o motivo com a QA aprovada diz conferir_correcao', readFileSync(join(process.cwd(), 'src', 'main', 'atividades.ts'), 'utf8').includes("motivo = 'a QA já aprovou; o que mudou desde então é a correção do review final, e a correção se confere com conferir_correcao'"))
    ok('(R) decidir_teste está registrada, com a descrição que diz os dois lados (ja-coberto, recusa de executar_fase, julgar_fase, dispensas)', /ja-coberto[^]*executar_fase[^]*testes_extras_justificados[^]*Dispensam a decisão/.test(descE('decidir_teste')))
  } finally {
    LR.limpar()
  }

  // ---- os puros: faseExigeTesteDecidido, ehArquivoDeTeste, arquivosDeTesteForaDoDecidido, comandoDoTesteDecidido (G), enxugarClaudeMdParaODev (P)
  ok('(R puro) faseExigeTesteDecidido: código sim; ambiente, documentação e só-comentário não', techleadMod.faseExigeTesteDecidido({}) === true && techleadMod.faseExigeTesteDecidido({ tipo: 'ambiente' }) === false && techleadMod.faseExigeTesteDecidido({ documentacao: true }) === false && techleadMod.faseExigeTesteDecidido({ so_comentario: true }) === false)
  ok('(R puro) ehArquivoDeTeste: tests/, testes/, .test., .spec., Test.php, _test.go, test_*.py, testar.mjs; não app/ nem README', ['tests/Feature/OsTest.php', 'testes/x.mjs', 'src/x.test.ts', 'src/x.spec.js', 'app/OsTest.php', 'pkg/os_test.go', 'tests/test_os.py', 'testar.mjs', 'src/__tests__/a.ts'].every(techleadMod.ehArquivoDeTeste) && !['app/Services/Os/OsService.php', 'README.md', 'src/testar-ajuda.ts'].some(techleadMod.ehArquivoDeTeste))
  ok('(R puro) arquivosDeTesteForaDoDecidido: ignora código, aceita o decidido por igualdade ou por sufixo (prefixo do repositório), acusa o resto', JSON.stringify(techleadMod.arquivosDeTesteForaDoDecidido(['api/app/Os.php', 'api/tests/Feature/OsTest.php', 'api/tests/Feature/OutroTest.php', 'web/src/x.test.ts'], { arquivo: 'tests/Feature/OsTest.php' })) === JSON.stringify(['api/tests/Feature/OutroTest.php', 'web/src/x.test.ts']) && JSON.stringify(techleadMod.arquivosDeTesteForaDoDecidido(['tests/a.test.ts'], undefined)) === JSON.stringify(['tests/a.test.ts']))
  // BM (AVALIACAO-FECHAMENTO-REIN, 30/10): a fase de cinco casos com um caso decidido voltava incompleta.
  const comOutros = { arquivo: 'src/a.test.ts', caso: 'um', situacao: 'estendido', outros: [{ arquivo: 'src/a.test.ts', caso: 'dois' }, { arquivo: 'src/b.test.ts', caso: 'três' }] }
  ok('(BM puro) arquivosDeTesteForaDoDecidido: os arquivos dos outros casos também são da decisão', JSON.stringify(techleadMod.arquivosDeTesteForaDoDecidido(['web/src/a.test.ts', 'web/src/b.test.ts', 'web/src/c.test.ts'], comOutros)) === JSON.stringify(['web/src/c.test.ts']))
  const montadoComOutros = techleadMod.comandoDoTesteDecidido('rodar `npm test`', comOutros, [], '/srv/web')
  ok('(BM puro) comandoDoTesteDecidido com outros casos: os arquivos inteiros, sem filtro de caso e sem aviso de comando largo', montadoComOutros.montado === 'npm test -- src/a.test.ts src/b.test.ts' && montadoComOutros.aviso === '', JSON.stringify(montadoComOutros))
  const blocoComOutros = techleadMod.blocoDoTesteDecididoParaODev({ ...comOutros, redundancia: 'nenhum cobre', em: 'x', tentativa: 1 }, montadoComOutros.montado, '/home/x/atividades/a/provas')
  ok('(BM puro) o bloco do dev lista os 3 casos e nunca diz "escreva SÓ este caso"', blocoComOutros.includes('Escreva ESTES 3 casos') && blocoComOutros.includes('`dois` em `src/a.test.ts`') && blocoComOutros.includes('`três` em `src/b.test.ts`') && !blocoComOutros.includes('SÓ este caso'), blocoComOutros)
  const blocoSemSuite = techleadMod.blocoDoTesteDecididoParaODev({ arquivo: 'api/v1/recursos/Pendencias.php', caso: 'GET /pendencias?idos= devolve número e loja', situacao: 'sem-suite', redundancia: 'o Ctrle não tem suíte', comando: 'php -l api/v1/recursos/Pendencias.php', em: 'x', tentativa: 1 }, null, '/home/x/atividades/a/provas')
  ok('(Y puro) o bloco do dev em sem-suite diz "NÃO tem suíte", "não crie arquivo de teste", a prova e o php -l', blocoSemSuite.includes('NÃO tem suíte de testes') && blocoSemSuite.includes('não crie arquivo de teste') && blocoSemSuite.includes('repositório sem suíte') && blocoSemSuite.includes('php -l api/v1/recursos/Pendencias.php'), blocoSemSuite)
  const docker = 'docker run --rm -v /srv/api:/srv/api ctrle7-php85-test:latest php artisan test'
  // (AA, rodada 1 da REIN, 28/10): o caso é um PADRÃO no --filter/-t/-run — metacaracteres escapados; em pytest/dotnet não
  const comParenteses = techleadMod.comandoDoTesteDecidido('rodar `php artisan test`', { arquivo: 'tests/Feature/XTest.php', caso: 'percorre os três desfechos (número e loja)' }, [docker], '/srv/api')
  ok('(AA) phpunit --filter com parênteses e espaços: entre aspas e com os metacaracteres escapados', comParenteses.montado === 'php artisan test tests/Feature/XTest.php --filter="percorre os três desfechos \\(número e loja\\)"', comParenteses.montado)
  const vitestPonto = techleadMod.comandoDoTesteDecidido('rodar `npx vitest run`', { arquivo: 'src/x.test.ts', caso: 'lê feature1.txt' }, [], undefined)
  ok('(AA) vitest -t: o ponto do nome é escapado', vitestPonto.montado === 'npx vitest run src/x.test.ts -t "lê feature1\\.txt"', vitestPonto.montado)
  const pytestK = techleadMod.comandoDoTesteDecidido('rodar `pytest`', { arquivo: 'tests/test_x.py', caso: 'test_x' }, [], undefined)
  ok('(AA) pytest -k com identificador fica como está', pytestK.montado === 'pytest tests/test_x.py -k test_x', pytestK.montado)
  const phpunit = techleadMod.comandoDoTesteDecidido('rodar `php artisan test --filter=Os`: a classe nova passa', { arquivo: 'tests/Feature/OsPendenciaTest.php', caso: 'test_pendencia_no_cabecalho' }, [docker], '/srv/api')
  ok('(R puro)(G) php artisan: o filtro largo `--filter=Os` vira `php artisan test tests/Feature/OsPendenciaTest.php --filter=test_pendencia_no_cabecalho`, e roda DENTRO do embrulho de docker declarado', phpunit.montado === 'php artisan test tests/Feature/OsPendenciaTest.php --filter=test_pendencia_no_cabecalho' && phpunit.comando === `${docker} tests/Feature/OsPendenciaTest.php --filter=test_pendencia_no_cabecalho` && phpunit.aviso === '', JSON.stringify(phpunit))
  const npmTest = techleadMod.comandoDoTesteDecidido('rodar `npm test`: passa', { arquivo: 'src/os.test.ts', caso: 'mostra a pendência' }, [], '/srv/web')
  ok('(R puro) npm test: `npm test -- src/os.test.ts -t "mostra a pendência"`', npmTest.montado === 'npm test -- src/os.test.ts -t "mostra a pendência"' && npmTest.comando === npmTest.montado, JSON.stringify(npmTest))
  const vitest = techleadMod.comandoDoTesteDecidido('rodar `npx vitest run src/`', { arquivo: 'src/os.test.ts', caso: 'it_mostra' }, [], '/srv/web')
  ok('(R puro) vitest: `npx vitest run src/os.test.ts -t it_mostra` (a cauda larga do plano sai)', vitest.montado === 'npx vitest run src/os.test.ts -t it_mostra', JSON.stringify(vitest))
  const pytest = techleadMod.comandoDoTesteDecidido('rodar `pytest tests/`', { arquivo: 'tests/test_os.py', caso: 'test_pendencia' }, [], '/srv/py')
  ok('(R puro) pytest: `pytest tests/test_os.py -k test_pendencia`', pytest.montado === 'pytest tests/test_os.py -k test_pendencia', JSON.stringify(pytest))
  const dado = techleadMod.comandoDoTesteDecidido('rodar `php artisan test`', { arquivo: 'tests/Feature/OsTest.php', caso: 'test_x', comando: 'php artisan test tests/Feature/OsTest.php --filter=test_x --compact' }, [docker], '/srv/api')
  ok('(R puro) o `comando` dado pelo techlead manda, quando aceito (e ganha o embrulho)', dado.montado === 'php artisan test tests/Feature/OsTest.php --filter=test_x --compact' && dado.comando.startsWith(docker), JSON.stringify(dado))
  const semFamilia = techleadMod.comandoDoTesteDecidido('rodar `node testar.mjs`: sai 0', { arquivo: 'tests/novo.test.mjs', caso: 'x' }, [], '/srv/lab')
  ok('(R puro)(G) sem família conhecida (`node testar.mjs`): o comando do plano fica, com o AVISO de que não aponta o arquivo decidido', semFamilia.montado === 'node testar.mjs' && semFamilia.aviso.includes('não aponta o arquivo decidido `tests/novo.test.mjs`'), JSON.stringify(semFamilia))
  ok('(R puro)(G) avisoDeComandoLargo: dois arquivos no comando avisa; só o decidido não', techleadMod.avisoDeComandoLargo('php artisan test tests/A.php tests/B.php', 'tests/A.php').includes('cita 2 arquivos') && techleadMod.avisoDeComandoLargo('php artisan test tests/A.php --filter=x', 'tests/A.php') === '' && techleadMod.avisoDeComandoLargo('php artisan test --filter=Os', 'tests/Feature/OsTest.php').includes('673 testes'))
  const semComando = techleadMod.comandoDoTesteDecidido('abrir o arquivo e ver (sem comando)', { arquivo: 'tests/a.test.mjs', caso: 'x' }, [], '/srv/lab')
  ok('(R puro) sem comando reconhecido no plano nem declarado: comando null (o harness não roda nada)', semComando.comando === null && semComando.montado === null, JSON.stringify(semComando))
  const enxuto = techleadMod.enxugarClaudeMdParaODev(CLAUDE_MD_COM_FERRAMENTA)
  ok('(P puro) enxugarClaudeMdParaODev corta as 3 seções `##` sobre a ferramenta (com as `###` dentro) e preserva preâmbulo, Comandos e Regras de ouro', enxuto.omitidas.join('|') === 'Skills e subagentes|Hooks do Claude Code|Modos de permissão' && enxuto.texto.startsWith('# lab\n\nUm arquivo por fase') && enxuto.texto.includes('## Comandos') && enxuto.texto.includes('## Regras de ouro') && !enxuto.texto.includes('Worktrees') && !enxuto.texto.includes('Plan mode'), enxuto.texto)
  ok('(P puro) o regex casa os títulos do PENDENCIAS (skills, subagentes, agents, hooks, worktree, modo(s) de permissão, plan mode, como ler este arquivo, como este arquivo se mantém) e não casa seções de código', ['Skills', 'Subagentes', 'Agents', 'Hooks', 'Worktrees', 'Modo de permissão', 'Modos de permissão', 'Plan mode', 'Como ler este arquivo', 'Como este arquivo se mantém'].every((t) => techleadMod.RE_SECAO_SOBRE_A_FERRAMENTA.test(t)) && !['Comandos', 'Regras de ouro', 'Armadilhas', 'Arquitetura', 'Testes'].some((t) => techleadMod.RE_SECAO_SOBRE_A_FERRAMENTA.test(t)))
  ok('(P puro) CLAUDE.md sem seção sobre a ferramenta sai byte a byte, sem nota', techleadMod.enxugarClaudeMdParaODev('# x\n\n## Comandos\n\nnpm test\n').omitidas.length === 0 && techleadMod.enxugarClaudeMdParaODev('# x\n\n## Comandos\n\nnpm test\n').texto === '# x\n\n## Comandos\n\nnpm test')
}

// --- PENDENCIAS-V2, rodada 0 da REIN (28/10, "pendência na OS"): D1 a D6, F, H, K, Q e qa.modelo ------------------------------------
// A QA ficou 45 min presa na ferramenta (3 cartões, 20 recusas): o comoProvar mandou o login da ficha e o preview só abre pela entrada
// de demonstração (D1); "<id de uma OS>" no comoProvar — 1016 era o número, o id era 17 (D2); `ler a tela` cortava em 3.000 e a doca
// ficava fora (D3, em testar-navegador.mjs); o token do handoff saía mascarado e a chamada autenticada deu 401 (D4); a nota [bloqueia]
// falsa da rodada 1 sobreviveu ao aprovado da rodada 2 (D5, na seção 5); a QA em Haiku escreveu em espanhol (D6, metodologia); o
// item 16 mandou "suíte inteira" nos três repositórios com o mapa existindo (F); a PO reescreveu a SPEC inteira 3× e a guarda recusou
// src/paginas e src/router (H); "C6 sem fase" para critério de documentação (K); o pedido ao revisor não ficou em prompts/ (Q, seção 6).
{
  console.log('\n(R0) PENDENCIAS-V2 rodada 0 da REIN: login preview, id concreto, porta-tokens, notas superadas, mapa de testes por segmento, SPEC por seção, critério de documentação, qa.modelo')
  const qaMod = await import(bundlar('src/main/agentes/ferramentas-qa.ts', 'qa'))
  const navegadorMod = await import(bundlar('src/main/navegador.ts', 'navegador'))
  const poMod = await import(bundlar('src/main/agentes/ferramentas-po.ts', 'po'))
  const login = (porta) => ({ url: `http://127.0.0.1:${porta}/entrar`, passos: [{ acao: 'clicar', alvo: 'Entrar' }], entrouQuando: { texto: 'ok' } })
  const LR = await laboratorio({}, { logins: (porta) => ({ admin: login(porta), vendedor: login(porta) }), mapaDeTestes: { os: '--filter=Os', clientes: '--filter=Cliente' } })
  try {
    // O projeto DECLARA o preview (preview.json com o comando): é o que faz "atividade com preview" para o aviso do plano (D1).
    writeFileSync(join(LR.proj, '.IA', 'environment', 'preview.json'), JSON.stringify({ comando: 'node preview-que-nao-roda.mjs' }), 'utf8')
    LR.papel({ papel: 'po' })
    await LR.chamar('iniciar_atividade', { titulo: 'Pendência na OS', objetivo: 'mostrar a pendência do Ctrl-e no cabeçalho da OS', tipo: 'desenvolvimento', porte: 'medio' })
    const SPEC_R0 = `## Objetivo\n\nmostrar a pendência do Ctrl-e no cabeçalho da OS\n\n### Como saber que ficou certo\n\n- C1: quando abro uma OS com pendência, vejo "Pendência no Ctrl-e" na doca\n- C2: quando chamo a rota da OS, a api devolve a pendência\n- C3: o código novo tem um teste que passa\n- C4: a base da verdade documenta a pendência no catálogo da OS\n\n## Experiência\n\nFluxo: 1. A pessoa abre a OS. 2. Lê, na doca, a linha "Pendência no Ctrl-e".\nO que ela lê: "Pendência no Ctrl-e".\nO que muda em cada tela: Tela da OS — ganha a linha na doca.\nCenários: C1: quando Marcela abre a OS 17, então ela vê "Pendência no Ctrl-e". C2: quando o suporte consulta a rota da OS, então a api devolve a pendência.\n`
    await LR.chamar('registrar_atividade', { secao: 'SPEC', texto: SPEC_R0 })
    // (H) regravar UMA seção da SPEC: secao "SPEC — Escopo" com o texto dela só; a resposta diz; o SPEC.md acumula.
    const soEscopo = await LR.chamarCompleto('registrar_atividade', { secao: 'SPEC — Escopo', texto: 'Dentro: a linha de pendência na doca da OS. Fora: a tela do Ctrl-e, porque ela é de outro sistema.' })
    ok('(H) registrar_atividade com secao "SPEC — Escopo": grava e diz que regravou SÓ a seção "escopo" (o resto não precisou vir)', !soEscopo.erro && soEscopo.texto.includes('registrado em SPEC.md') && soEscopo.texto.includes('seção "escopo" da SPEC regravada sozinha') && (LR.arquivo('SPEC.md') ?? '').includes('## SPEC — Escopo'), soEscopo.texto)
    const specGrande = await LR.chamarCompleto('registrar_atividade', { secao: 'SPEC', texto: `${SPEC_R0}\n\n## O que existe hoje\n\n${'detalhe do discovery. '.repeat(120)}` })
    ok('(H) a recusa de tamanho da SPEC inteira sugere regravar SÓ a seção que mudou ("SPEC — <seção>", objetivo | escopo | decisoes | criterios | experiencia | perguntas)', specGrande.erro && specGrande.texto.includes('regrave SÓ a seção que mudou') && specGrande.texto.includes('objetivo | escopo | decisoes | criterios | experiencia | perguntas'), specGrande.texto)
    ok('(H) secaoDaSpecNomeada (puro): "SPEC — Escopo" → escopo, "SPEC — Como saber que ficou certo" → criterios, "SPEC — Decisões" → decisoes; "SPEC" e "SPEC revisada" → null', poMod.secaoDaSpecNomeada('SPEC — Escopo') === 'escopo' && poMod.secaoDaSpecNomeada('SPEC — Como saber que ficou certo') === 'criterios' && poMod.secaoDaSpecNomeada('SPEC — Decisões') === 'decisoes' && poMod.secaoDaSpecNomeada('SPEC — Experiência') === 'experiencia' && poMod.secaoDaSpecNomeada('SPEC') === null && poMod.secaoDaSpecNomeada('SPEC revisada') === null && poMod.secaoDaSpecNomeada('Decisão') === null)
    // (H) a guarda de leitura da PO aceita src/paginas, src/router e os .vue (textos de interface); serviço continua código.
    ok('(H) razaoDeRecusaDoCaminho (puro): src/paginas, src/paginas/Os.vue, src/router e src/router/index.ts passam; src/servicos/os.ts é código', poMod.razaoDeRecusaDoCaminho('src/paginas') === null && poMod.razaoDeRecusaDoCaminho('src/paginas/Os.vue') === null && poMod.razaoDeRecusaDoCaminho('src/router') === null && poMod.razaoDeRecusaDoCaminho('src/router/index.ts') === null && poMod.razaoDeRecusaDoCaminho('src/componentes/os/Doca.vue') === null && poMod.razaoDeRecusaDoCaminho('src/servicos/os.ts') !== null, poMod.razaoDeRecusaDoCaminho('src/router/index.ts'))
    LR.fila.push({ texto: 'pode ir', aprovado: true })
    // C4 (Frente C, avaliação de 30/10): a PO olha a experiência antes de aprovar uma SPEC com critério de tela — um GET na API do lab basta.
    await LR.chamar('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${LR.api.porta}/versao` })
    const specOk = await LR.chamarCompleto('aprovar_spec', { ...SPEC_OK, criterios_prova: [{ id: 'C1', provaPor: 'tela' }, { id: 'C2', provaPor: 'api' }, { id: 'C3', provaPor: 'codigo' }, { id: 'C4', provaPor: 'codigo' }] })
    ok('(setup) SPEC aprovada com C4 de documentação (provaPor codigo)', !specOk.erro && LR.ativ().estado === 'plano', specOk.texto)

    LR.papel({ papel: 'arquiteta', momento: 'plano' })
    const planoR0 = { ...PLANO_BASE, escopo_de_teste: 'Api: --filter=OsPendencia; Web: src/componentes/os. A suíte inteira só se a mudança atravessar o sistema.' }
    const f1 = fase(1, { atende: ['C2'], comoProvar: 'GET /api/os/17 devolve 200 com pendencia' })
    // 17/11 (CLI de tarefas, Laboratório): critério de documentação sem fase só é dispensado quando o fechamento tem quem escreva o documento. Este
    // laboratório não tem cartão de merge (nem remoto Azure, nem docs/README.md): o passo da base da verdade NÃO roda, e o C4 (catálogo, "base da
    // verdade") não pode ficar sem fase. A fase 1 passa a atender o C4 (uma fase de código que também entrega o documento) e o resto da seção segue.
    const semPasso = await LR.chamarCompleto('definir_fases', { fases: [f1, fase(2, { atende: ['C1'], depende: [1], comoProvar: 'no preview, entre pelo login preview, abra /os?id=17 e veja "Pendência no Ctrl-e" na doca' })], ...planoR0 })
    ok('(17/11) critério de documentação sem fase, projeto sem o passo da base da verdade: recusa com a orientação e nada gravado', semPasso.erro && semPasso.texto.includes('o C4 pede documentação em `docs/`, que nenhum passo do fechamento escreve neste projeto') && semPasso.texto.includes('ponha o documento numa fase que também entregue código') && LR.ativ().fases.length === 0, semPasso.texto)
    f1.atende = ['C2', 'C4']
    // (D2) o marcador "<id de uma OS>" é recusado antes de gravar.
    const comMarcador = await LR.chamarCompleto('definir_fases', { fases: [f1, fase(2, { atende: ['C1'], depende: [1], comoProvar: 'entrar como admin, abrir /os?id=<id de uma OS> e ver a doca' })], ...planoR0 })
    ok('(D2) comoProvar com "<id de uma OS>": recusa com o marcador, o fato da rodada 0 (1016 × 17) e as duas saídas (valor concreto | como obter); nada gravado', comMarcador.erro && comMarcador.texto.includes('o comoProvar tem o marcador "<id de uma OS>"') && comMarcador.texto.includes('1016 é o número da OS, o id é 17') && comMarcador.texto.includes('valor concreto') && comMarcador.texto.includes('instrução de como obter') && LR.ativ().fases.length === 0, comMarcador.texto)
    ok('(D2) marcadorNoComoProvar (puro): "<id>" e "<número da OS>" contam; "<br>" e "</b>" (tag curta) não', triagemMod.marcadorNoComoProvar('abrir /os?id=<id da OS>') === '<id da OS>' && triagemMod.marcadorNoComoProvar('ver <número da OS>') === '<número da OS>' && triagemMod.marcadorNoComoProvar('a linha <br> aparece') === null && triagemMod.marcadorNoComoProvar('ver <b>x</b>') === null && triagemMod.marcadorNoComoProvar('abrir /os?id=17') === null)
    // 20/11: `<endereço do preview>` é o único marcador que a plataforma resolve (URL do preview-ativo.json, na abertura da QA); só vale com preview no projeto.
    ok('(20/11) marcadorNoComoProvar: "<endereço do preview>" passa com preview e é recusado sem; "<endereço da homologação>" e "<id da OS>" seguem recusados mesmo com preview',
      triagemMod.marcadorNoComoProvar('abra <endereço do preview>/os', { temPreview: true }) === null && triagemMod.marcadorNoComoProvar('abra <endereço do preview>/os') === '<endereço do preview>' && triagemMod.marcadorNoComoProvar('abra <endereço da homologação>/os', { temPreview: true }) === '<endereço da homologação>' && triagemMod.marcadorNoComoProvar('use <id da OS>', { temPreview: true }) === '<id da OS>')
    const spec20 = { criterios: [{ id: 'C1', texto: 'x', provaPor: 'tela' }] }
    const faseTela = (como) => [{ nome: 'f', atende: ['C1'], comoProvar: como }]
    const comPreview = triagemMod.problemasDeComoProvar(faseTela('Abra <endereço do preview>/os?id=17 pelo login preview e veja a doca'), spec20, { logins: ['preview'], temPreview: true })
    ok('(20/11) problemasDeComoProvar: "<endereço do preview>" com preview não recusa', !comPreview.some((p) => p.includes('marcador')), comPreview.join('\n'))
    const semPreview = triagemMod.problemasDeComoProvar(faseTela('Abra <endereço do preview>/os?id=17 e veja a doca'), spec20, { logins: [], temPreview: false })
    ok('(20/11) ...sem preview no projeto: recusa e diz o que escrever no lugar (endereço literal da ficha ou rota)', semPreview.some((p) => p.includes('marcador "<endereço do preview>"') && p.includes('não declara preview') && p.includes('endereço literal')), semPreview.join('\n'))
    const homolog = triagemMod.problemasDeComoProvar(faseTela('Abra <endereço da homologação>/os?id=17 e veja a doca'), spec20, { logins: [], temPreview: true })
    ok('(20/11) "<endereço da homologação>" segue recusado, com a recusa nova (não a do valor de dado)', homolog.some((p) => p.includes('"<endereço da homologação>"') && p.includes('Só `<endereço do preview>`') && !p.includes('1016')), homolog.join('\n'))
    ok('(20/11) resolverMarcadoresDoComoProvar: troca pela URL, deixa como está sem preview e não toca em outro marcador',
      triagemMod.resolverMarcadoresDoComoProvar('abra <endereço do preview>/os e <id da OS>', 'http://127.0.0.1:5101') === 'abra http://127.0.0.1:5101/os e <id da OS>' && triagemMod.resolverMarcadoresDoComoProvar('abra <endereço do preview>/os', null) === 'abra <endereço do preview>/os')
    {
      const { trocarEnderecoDoPreview } = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
      ok('(20/11) a gêmea da ponte (prompt da QA) troca igual à do bundle', trocarEnderecoDoPreview('abra <endereço do preview>/os', 'http://127.0.0.1:5101') === triagemMod.resolverMarcadoresDoComoProvar('abra <endereço do preview>/os', 'http://127.0.0.1:5101') && trocarEnderecoDoPreview('abra <endereço do preview>/os', null) === 'abra <endereço do preview>/os')
    }
    // (qa.modelo, 08/11) Sonnet 5.5 sem motivo é recusado antes de gravar — o padrão é o Haiku 5.5.
    const haikuSemMotivo = await LR.chamarCompleto('definir_fases', { fases: [f1, fase(2, { atende: ['C1'], depende: [1], comoProvar: 'entrar com o login da ficha (admin), abrir /os?id=17 e ver "Pendência no Ctrl-e" na doca' })], ...planoR0, qa: { modelo: 'claude-sonnet-5-5' } })
    ok('(qa.modelo) qa.modelo claude-sonnet-5-5 sem motivo_do_modelo: recusa dizendo que o padrão é o Haiku 5.5; nada gravado', haikuSemMotivo.erro && haikuSemMotivo.texto.includes('qa.modelo claude-sonnet-5-5 pede qa.motivo_do_modelo') && LR.ativ().fases.length === 0, haikuSemMotivo.texto)
    // 08/11 (6.4 da REIN): a recusa guarda o rascunho e o ajustar_plano corrige SÓ o que ela disse, pelo mesmo caminho de gravação.
    ok('(ajustar_plano) a recusa do definir_fases aponta o ajustar_plano', haikuSemMotivo.texto.includes('ajustar_plano'), haikuSemMotivo.texto)
    const ajustado = await LR.chamarCompleto('ajustar_plano', { qa: { modelo: 'claude-sonnet-5-5', motivo_do_modelo: 'a prova lê um relatório longo' } })
    ok('(ajustar_plano) só o qa corrigido sobre o rascunho recusado: o plano é gravado com as 2 fases e o motivo', !ajustado.erro && LR.ativ().fases.length === 2 && LR.json('plano.json').qa.motivoDoModelo === 'a prova lê um relatório longo', ajustado.texto)
    const semRascunhoMas = await LR.chamarCompleto('ajustar_plano', { ajustes: [{ numero: 9, nome: 'não existe' }] })
    ok('(ajustar_plano) fase que o rascunho não tem é recusada sem mexer no plano gravado', semRascunhoMas.erro && semRascunhoMas.texto.includes('não existe a fase 9') && LR.ativ().fases.length === 2, semRascunhoMas.texto)
    const modeloErrado = triagemMod.decidirModeloDaQa({ modelo: 'claude-opus-5-5' })
    ok('(qa.modelo) decidirModeloDaQa (puro): modelo fora da lista é recusado; sem pedido é Haiku 5.5; Sonnet 5.5 com motivo passa', !modeloErrado.ok && modeloErrado.erro.includes('claude-haiku-5-5 ou claude-sonnet-5-5') && triagemMod.decidirModeloDaQa().qa.modelo === 'claude-haiku-5-5' && triagemMod.decidirModeloDaQa({ modelo: 'claude-sonnet-5-5', motivo_do_modelo: 'a prova lê um relatório de 40 linhas e soma os totais' }).qa.motivoDoModelo === 'a prova lê um relatório de 40 linhas e soma os totais')
    // 11/11 (7.3 da REIN): o motivo de roteiro longo foi recusado e o Haiku gastou 4 rodadas. Qualquer motivo escrito vale agora.
    const roteiro = triagemMod.decidirModeloDaQa({ modelo: 'claude-sonnet-5-5', motivo_do_modelo: 'roteiro longo em duas telas com criação e apagamento de massa, recarga e 390 px' })
    ok('(qa.modelo) Sonnet com motivo de roteiro longo é aceito e o motivo fica registrado', roteiro.ok && roteiro.qa.modelo === 'claude-sonnet-5-5' && roteiro.qa.motivoDoModelo.startsWith('roteiro longo'), JSON.stringify(roteiro))
    // (D1)(K)(qa.modelo) o plano gravado: aviso do login da ficha com preview; C4 é documentação; qa.modelo no plano.json.
    const gravado = await LR.chamarCompleto('definir_fases', { fases: [f1, fase(2, { atende: ['C1'], depende: [1], comoProvar: 'entrar com o login da ficha (admin), abrir /os?id=17 e ver "Pendência no Ctrl-e" na doca' })], ...planoR0, qa: { modelo: 'claude-haiku-5-5', motivo_do_modelo: 'duas provas: uma tela e um GET, sem dado de teste' } })
    ok('(D1) comoProvar de tela que manda "entrar com o login da ficha" numa atividade com preview: o plano é gravado COM aviso ("o preview local só abre pela entrada de demonstração (login \\"preview\\"…")', !gravado.erro && LR.ativ().fases.length === 2 && gravado.texto.includes('fase 2 ("Fase 2 do lab"): o comoProvar manda entrar com o login da ficha, mas esta atividade tem preview') && gravado.texto.includes('no preview, entre pelo login preview'), gravado.texto)
    // (K) era "C4 é documentação: `documentar` no fechamento" com o C4 sem fase; desde 17/11 isso só vale com o passo da base da verdade rodando (coberto em testar-lote-1611-plano.mjs). Aqui o C4 tem fase.
    ok('(K) com o C4 (documentação) atendido pela fase 1: não sai como "sem fase"; C3 (código, sem fase) continua no aviso', gravado.texto.includes('sem nenhuma fase que os atenda: C3') && !/sem nenhuma fase que os atenda: [^\n]*C4/.test(gravado.texto), gravado.texto)
    ok('(qa.modelo) plano.json.qa leva modelo claude-haiku-5-5 e motivoDoModelo; atividade.json espelha; a resposta diz o modelo', LR.json('plano.json').qa.modelo === 'claude-haiku-5-5' && LR.json('plano.json').qa.motivoDoModelo === 'duas provas: uma tela e um GET, sem dado de teste' && LR.ativ().qa.modelo === 'claude-haiku-5-5' && gravado.texto.includes('Modelo da QA: claude-haiku-5-5'), JSON.stringify(LR.json('plano.json').qa))
    const padrao = await LR.chamarCompleto('definir_fases', { fases: [f1, fase(2, { atende: ['C1'], depende: [1], comoProvar: 'no preview, entre pelo login preview, abra /os?id=17 e veja "Pendência no Ctrl-e" na doca' })], ...planoR0 })
    ok('(qa.modelo)(D1) sem qa.modelo o plano.json grava claude-haiku-5-5 (o padrão) e estado.validarPlano aceita; comoProvar que já diz "login preview" não ganha aviso', !padrao.erro && LR.json('plano.json').qa.modelo === 'claude-haiku-5-5' && estado.validarPlano(LR.json('plano.json')).ok && !padrao.texto.includes('manda entrar com o login da ficha'), `${padrao.texto}\n${JSON.stringify(LR.json('plano.json').qa)}`)
    ok('(qa.modelo) validarPlano (puro): Sonnet 5.5 sem motivoDoModelo é recusado; modelo fora da lista também', !estado.validarPlano({ ...LR.json('plano.json'), qa: { exigida: true, modelo: 'claude-sonnet-5-5' } }).ok && !estado.validarPlano({ ...LR.json('plano.json'), qa: { exigida: true, modelo: 'gpt' } }).ok)
    await LR.chamar('aprovar_plano', { resumo: 'Duas fases: a rota da api e a doca da OS.', decisoes: 'nada' })

    // (F) o item 16 por segmento: a área `os` do mapa casa com app/Services/Os/ e src/componentes/os/; os filtros do plano valem sem área.
    const porSegmento = fechamento.areasDoMapaParaArquivos({ os: '--filter=Os', clientes: '--filter=Cliente' }, ['app/Services/Os/PendenciaService.php', 'tests/Feature/Os/PendenciaTest.php'])
    ok('(F) areasDoMapaParaArquivos (puro): a área "os" (2 letras, filtro sem caminho) casa pelo SEGMENTO app/Services/Os/ — o caso da Api na rodada 0; "clientes" fica de fora', porSegmento.length === 1 && porSegmento[0].area === 'os' && porSegmento[0].porque.includes('app/services/os/pendenciaservice.php'), JSON.stringify(porSegmento))
    const doWeb = fechamento.areasDoMapaParaArquivos({ os: '-- src/composables/os src/componentes/os', cliente: '-- src/componentes/cliente' }, ['src/componentes/os/Doca.vue', 'src/paginas/Os.vue'])
    ok('(F) ...e a do Web ("os: -- src/composables/os src/componentes/os") casa src/componentes/os/Doca.vue pelo segmento e pelo caminho; sem acento e sem caixa (Ós ↔ os)', doWeb.length === 1 && doWeb[0].area === 'os' && doWeb[0].porque.includes('src/componentes/os/doca.vue') && fechamento.areasDoMapaParaArquivos({ 'ós': '--filter=X' }, ['app/Os/A.php']).length === 1, JSON.stringify(doWeb))
    // 16/11 (rodada 8 da REIN, item 9): antes só a PASTA casava (osDaSemana.php ficava de fora); agora casa o PEDAÇO do nome do arquivo, por igualdade, nunca por substring.
    ok('(F) ...o nome da área casa contra segmentos de PASTA e contra PEDAÇOS do nome do arquivo (os × osDaSemana.php e OsResource.php), nunca por substring (custos.php fica de fora)', fechamento.areasDoMapaParaArquivos({ os: '--filter=Os' }, ['app/Services/Cliente/osDaSemana.php']).length === 1 && fechamento.areasDoMapaParaArquivos({ os: '--filter=Os' }, ['app/Http/Resources/OsResource.php']).length === 1 && fechamento.areasDoMapaParaArquivos({ os: '--filter=Os' }, ['app/Services/Cliente/custos.php']).length === 0)
    ok('(F) planoPedeSuiteInteira (puro): o escopo da rodada 0 ("…A suíte inteira só se a mudança atravessar o sistema") NÃO pede a suíte inteira; "sem rodar a suíte inteira" também não', !fechamento.planoPedeSuiteInteira(planoR0.escopo_de_teste) && !fechamento.planoPedeSuiteInteira('os testes da área, sem rodar a suíte inteira') && !fechamento.planoPedeSuiteInteira('não rode a suíte inteira'))
    const filtrosApi = fechamento.filtrosDoEscopoDeTeste(planoR0.escopo_de_teste, 'Api')
    const filtrosWeb = fechamento.filtrosDoEscopoDeTeste(planoR0.escopo_de_teste, 'Web')
    ok('(F) filtrosDoEscopoDeTeste (puro): por repositório quando o texto separa ("Api: …; Web: …"); repositório não citado não ganha nada; sem separação, todos', filtrosApi.join() === '--filter=OsPendencia' && filtrosWeb.join() === 'src/componentes/os' && fechamento.filtrosDoEscopoDeTeste(planoR0.escopo_de_teste, 'Mobile').length === 0 && fechamento.filtrosDoEscopoDeTeste('rode --filter=Os e tests/Unit/OsTest.php', 'Api').join() === '--filter=Os,tests/Unit/OsTest.php', JSON.stringify({ filtrosApi, filtrosWeb }))
    const semMapaComFiltro = fechamento.pedidoDeTestesPorArea([{ nome: 'Api', areas: [], semMapa: true, arquivos: ['app/Services/Os/X.php'] }, { nome: 'Web', areas: [], semMapa: false, arquivos: ['src/outra/Y.vue'] }, { nome: 'Mobile', areas: [], semMapa: true, arquivos: ['lib/z.dart'] }], planoR0.escopo_de_teste)
    ok('(F) pedidoDeTestesPorArea: sem área casada valem os FILTROS do plano por repositório (Api → --filter=OsPendencia; Web → src/componentes/os), nunca "suíte inteira"; Mobile sem mapa e sem filtro: suíte inteira dita; cada linha diz a regra', semMapaComFiltro.lista[0] === 'Api: `--filter=OsPendencia` [regra: filtros do escopo_de_teste do plano — sem mapa de testes no ambientes.json]' && semMapaComFiltro.lista[1].startsWith('Web: `src/componentes/os` [regra: filtros do escopo_de_teste do plano — nenhuma área do mapa casou') && semMapaComFiltro.lista[2] === 'Mobile: suíte inteira [regra: sem mapa de testes e sem filtro no escopo_de_teste do plano]' && semMapaComFiltro.paragrafo.includes('rode SÓ o que o escopo de teste do plano pede: `--filter=OsPendencia`') && !semMapaComFiltro.paragrafo.includes('a SUÍTE INTEIRA, porque o plano pediu'), JSON.stringify(semMapaComFiltro))
    const comArea = fechamento.pedidoDeTestesPorArea([{ nome: 'Api', areas: porSegmento, semMapa: false, arquivos: ['app/Services/Os/PendenciaService.php'] }], planoR0.escopo_de_teste)
    ok('(F) ...com área casada a lista diz "[regra: mapa de testes, área × arquivos tocados]"', comArea.lista[0] === 'Api: os (`--filter=Os`) [regra: mapa de testes, área × arquivos tocados]', JSON.stringify(comArea.lista))

    // (D1)(D2)(D4) a QA com o preview de pé: a ficha ganha o login `preview`, o estado repete a entrada por critério, o hospedado é recusado no preview.
    LR.papel({ papel: 'techlead' })
    // Regra do teste (28/10): o checklist do estado mostra o teste decidido por fase; a pendente sem decisão, na perna do techlead, lembra de decidir.
    const estadoSemTeste = await LR.chamar('estado_da_atividade')
    ok('(teste decidido) estado_da_atividade (techlead) com fase pendente sem decisão: "sem teste decidido: decidir_teste (ela lista os testes da área)"', estadoSemTeste.includes('1. [ ] Fase 1 do lab — pendente') && estadoSemTeste.includes('sem teste decidido: decidir_teste (ela lista os testes da área)'), estadoSemTeste)
    LR.gravarAtividade((a) => {
      a.fases[0].testeDecidido = { arquivo: 'tests/Feature/OsPendenciaTest.php', caso: 'test_pendencia_no_cabecalho', situacao: 'novo', redundancia: 'não há teste da pendência na área', em: new Date().toISOString(), tentativa: 1 }
    })
    const estadoComTeste = await LR.chamar('estado_da_atividade')
    ok('(teste decidido) ...com testeDecidido gravado: "teste: <arquivo> · <caso> (<situacao>)" na fase, e a fase 2 segue sem decisão', estadoComTeste.includes('Fase 1 do lab — pendente · PRONTA · teste: tests/Feature/OsPendenciaTest.php · test_pendencia_no_cabecalho (novo)') && /Fase 2 do lab — pendente[^\n]*sem teste decidido/.test(estadoComTeste), estadoComTeste)
    for (const n of [1, 2]) {
      await LR.chamar('executar_fase', { numero: n })
      await LR.chamar('julgar_fase', { numero: n, passou: true, diff_lido: true, padroes_conferidos: true, veredito: `node testar.mjs saiu 0; feature${n}.txt criado` })
    }
    await LR.chamar('entregar_para_qa')
    ok('(setup) a atividade está na QA', LR.ativ().estado === 'qa', LR.ativ().estado)
    // O preview "de pé": o registro vivo (preview.json, pid deste processo) e o preview-ativo.json que subir_preview grava (D1).
    const raizDoPreview = `http://127.0.0.1:${LR.api.porta}/preview/pendencia-na-os/`
    const entradaDoPreview = `${raizDoPreview}entrar?cliente=demo&codigo=demo:marcela`
    writeFileSync(join(LR.pastaAtiva(), 'preview.json'), JSON.stringify({ pid: process.pid, base: '/preview/pendencia-na-os/', url: entradaDoPreview, rotas: [{ prefixo: '/preview/pendencia-na-os/', porta: LR.api.porta }], entrada: '/entrar?cliente=demo&codigo=demo:marcela', refs: {}, subiuEm: new Date().toISOString(), ttlMin: 60, log: join(LR.pastaAtiva(), 'preview.log') }, null, 2), 'utf8')
    writeFileSync(join(LR.pastaAtiva(), 'preview-ativo.json'), JSON.stringify({ url: raizDoPreview, entrada: entradaDoPreview, login: 'preview', subidoEm: new Date().toISOString(), repositorio: 'Web' }, null, 2), 'utf8')
    LR.papel({ papel: 'qa' })
    const estadoR0 = await LR.chamar('estado_da_atividade')
    ok('(D1) estado_da_atividade (QA) com preview de pé: a ficha lista o login "preview" com a entrada de demonstração e avisa que o login da ficha hospedada não entra no preview', estadoR0.includes('PREVIEW DE PÉ: ' + raizDoPreview) && estadoR0.includes(`entre pelo login "preview" (abre ${entradaDoPreview} e espera "Início"`) && estadoR0.includes('logins: admin, vendedor, preview'), estadoR0)
    ok('(qa.modelo) ...e na perna da QA o estado diz "QA em <modelo>" (o plano aprovado ficou com o padrão Haiku 5.5)', estadoR0.includes('QA: exigida (rodada 0; 0 de 2 com defeito de código; teto total 6') && estadoR0.includes(' · QA em claude-haiku-5-5'), estadoR0)
    ok('(D2) ...e por critério de TELA repete o comoProvar E a entrada do preview ("no preview: abra …; login: preview; o login da ficha "admin" é do sistema hospedado")', estadoR0.includes('- C1 (tela):') && estadoR0.includes('fase 2: "no preview, entre pelo login preview, abra /os?id=17') && estadoR0.includes(`no preview: abra ${entradaDoPreview} (login: preview`) && estadoR0.includes('- C2 (api):') && !/- C2 \(api\):[^\n]*no preview: abra/.test(estadoR0), estadoR0)
    const hospedadoNoPreview = await LR.chamarCompleto('ver_tela', { url: `${raizDoPreview}os?id=17`, entrar_como: 'admin' })
    ok('(D1) ver_tela numa URL do preview com entrar_como "admin" (login da ficha hospedada): RECUSADO antes de abrir — "no preview, entre pelo login preview"', hospedadoNoPreview.erro && hospedadoNoPreview.texto.includes('no preview, entre pelo login preview') && hospedadoNoPreview.texto.includes('"admin" é da ficha hospedada') && hospedadoNoPreview.texto.includes('Recusado, nada foi aberto'), hospedadoNoPreview.texto)
    const telaHospedadaNoPreview = await LR.chamarCompleto('testar_na_tela', { url_inicial: `${raizDoPreview}os?id=17`, entrar_como: 'vendedor', passos: [{ acao: 'ler' }] })
    const semProvaDeTela = !existsSync(join(LR.pastaAtiva(), 'provas')) || !readdirSync(join(LR.pastaAtiva(), 'provas')).some((p) => p.startsWith('tela-'))
    ok('(D1) testar_na_tela idem (url_inicial do preview + entrar_como da ficha): recusado antes de abrir o navegador', telaHospedadaNoPreview.erro && telaHospedadaNoPreview.texto.includes('no preview, entre pelo login preview') && semProvaDeTela, telaHospedadaNoPreview.texto)
    // 30/10 (B, REIN quinta atividade — 66 provas, 18 falhas, o "pare após 3" do plano ignorado): o limite é da FERRAMENTA. O histórico da rodada
    // (provas/limites-de-tela.json, rodada 1 = a primeira da QA) é semeado como se o passo já tivesse falhado 3 vezes; a 4ª tentativa é recusada ANTES de
    // abrir o navegador (este laboratório nem tem navegador.mjs: se tentasse abrir, a mensagem seria outra) e nenhuma pasta tela-* nasce.
    {
      const chaveNovaOs = navegadorMod.chaveDoPassoDeTela({ acao: 'clicar', alvo: 'Nova OS' })
      mkdirSync(join(LR.pastaAtiva(), 'provas'), { recursive: true })
      writeFileSync(join(LR.pastaAtiva(), 'provas', 'limites-de-tela.json'), JSON.stringify({ 1: { chamadas: 4, falhas: { [chaveNovaOs]: { n: 3, passo: 'clicar em "Nova OS"', pasta: join(LR.pastaAtiva(), 'provas', 'tela-20261030-100000') } } } }), 'utf8')
      const quarta = await LR.chamarCompleto('testar_na_tela', { url_inicial: `${raizDoPreview}os?id=17`, passos: [{ acao: 'clicar', alvo: '  nova   OS ' }] })
      ok('(B) testar_na_tela (QA): o mesmo passo (outra caixa/espaço) que já falhou 3 vezes na rodada é RECUSADO antes de abrir, com o passo, o caminho alternativo e a pasta da última prova', quarta.erro && quarta.texto.startsWith('Recusado, nada foi aberto: este passo já falhou 3 vezes nesta rodada') && quarta.texto.includes('clicar em "Nova OS"') && quarta.texto.includes('`escolher`') && quarta.texto.includes('nao-testavel-aqui') && quarta.texto.includes('tela-20261030-100000'), quarta.texto)
      ok('(B) ...nenhuma pasta provas/tela-* nasceu e a recusa não conta como prova (chamadas segue 4)', !readdirSync(join(LR.pastaAtiva(), 'provas')).some((p) => p.startsWith('tela-')) && JSON.parse(readFileSync(join(LR.pastaAtiva(), 'provas', 'limites-de-tela.json'), 'utf8'))[1].chamadas === 4)
      writeFileSync(join(LR.pastaAtiva(), 'provas', 'limites-de-tela.json'), JSON.stringify({ 1: { chamadas: 15, falhas: {} } }), 'utf8')
      const dezesseis = await LR.chamarCompleto('testar_na_tela', { url_inicial: `${raizDoPreview}os?id=17`, passos: [{ acao: 'ler' }] })
      ok('(B) testar_na_tela (QA): a 16ª prova da rodada é recusada — "15 provas nesta rodada: feche o veredito com o que tem"', dezesseis.erro && dezesseis.texto.includes('15 provas nesta rodada: feche o veredito com o que tem'), dezesseis.texto)
      rmSync(join(LR.pastaAtiva(), 'provas', 'limites-de-tela.json'), { force: true })
      // 28/12: o esquema é `z.object`, que DESCARTA campo não declarado; sem `limite` nele, o mapa rodava sempre com 80 e sem recusa.
      const esquemaDosPassos = LR.servidor.instance._registeredTools.testar_na_tela.inputSchema.shape.passos
      const navDoMapa = await import(bundlar('src/main/navegador.ts', 'nav-mapa'))
      const doEsquema = (limite) => navDoMapa.validarPassos(esquemaDosPassos.parse([{ acao: 'mapa', limite }]))
      const trinta = doEsquema(30)
      const fora = doEsquema(500)
      ok('(28/12) testar_na_tela: `mapa` com `limite` passa pelo esquema e chega à validação; fora da faixa, a validação recusa', trinta.ok === true && trinta.passos[0].limite === 30 && fora.ok === false && fora.motivo.includes('`limite` precisa ser um inteiro de 20 a 200'), JSON.stringify([trinta, fora]))
      ok('(B) o teto vive em TETOS_DOS_AGENTES (15 provas, 3 falhas no mesmo passo) e a descrição da ferramenta fala de escolher e do limite', descricoes.TETOS_DOS_AGENTES.provasDeTelaPorRodada === 15 && descricoes.TETOS_DOS_AGENTES.falhasNoMesmoPassoDeTela === 3 && LR.servidor.instance._registeredTools.testar_na_tela.description.includes('`escolher`') && LR.servidor.instance._registeredTools.testar_na_tela.description.includes('LIMITE DA RODADA') && !!LR.servidor.instance._registeredTools.testar_na_tela.inputSchema?.shape?.passos)
    }
    // `verTela` por dentro (sem Chromium): numa URL do preview o login é `preview`, sintético, sem segredos, com o host com porta e prefixo.
    const chamadas = []
    const ctxFalso = { atividades: { obterAtiva: () => ({ pasta: LR.pastaAtiva() }) }, pastaDoProjeto: LR.proj, apelido: 'lab-agentes', home: LR.base, validarTetos: () => null, papelAtual: () => ({ papel: 'qa' }), emitir: () => {} }
    const executarFalso = async (c) => {
      chamadas.push(c)
      return { ok: false, texto: 'não abri (dublê)', recusada: false }
    }
    await qaMod.verTela(ctxFalso, { url: `${raizDoPreview}os?id=17` }, { navegadorMjs: 'x', hostsExtras: [`127.0.0.1:${LR.api.porta}/preview/pendencia-na-os/`], executar: executarFalso })
    const c1 = chamadas[0]
    ok('(D1) verTela numa URL do preview sem entrar_como: entra como "preview" — login sintético (abrir <entrada>; esperar "Início"), sem usuário/senha (semSegredos), host com porta e prefixo', c1?.entrarComo === 'preview' && c1.config.logins.preview?.url === entradaDoPreview && c1.config.logins.preview.semSegredos === true && c1.config.logins.preview.passos[0].alvo === 'Início' && c1.config.logins.preview.entrouQuando.texto === 'Início' && c1.config.logins.preview.hosts.join() === `127.0.0.1:${LR.api.porta}/preview/pendencia-na-os/` && 'admin' in c1.config.logins, JSON.stringify(c1?.config?.logins?.preview))
    await qaMod.verTela(ctxFalso, { url: `http://127.0.0.1:${LR.api.porta}/fora-do-preview` }, { navegadorMjs: 'x', hostsExtras: [`127.0.0.1:${LR.api.porta}/preview/pendencia-na-os/`], executar: executarFalso })
    ok('(D1) ...fora do preview vale a regra de sempre (o login da ficha que serve ao host da URL: "admin", o primeiro que declara 127.0.0.1)', chamadas[1]?.entrarComo === 'admin', JSON.stringify(chamadas[1]?.entrarComo))
    ok('(D1) hostsDaChamada (puro): o login preview NÃO abre a porta inteira (só host:porta/prefixo); um login comum com url e sem hosts continua somando o host nu', navegadorMod.hostsDaChamada(null, c1.config.logins.preview, []).join() === `127.0.0.1:${LR.api.porta}/preview/pendencia-na-os/` && navegadorMod.hostsDaChamada(null, { url: 'http://c5.rein.net.br/entrar', passos: [], entrouQuando: { texto: 'x' } }, []).join() === 'c5.rein.net.br')

    // 14/12 (DANFE da 22577): a URL entrega um ARQUIVO. A `ver_tela` diz isso, devolve o texto do arquivo com o teto do documento e não reclama de foto num XML.
    {
      const pastaDaTela = join(LR.pastaAtiva(), 'provas', 'tela-arquivo')
      mkdirSync(pastaDaTela, { recursive: true })
      writeFileSync(join(pastaDaTela, 'tela.png'), 'png')
      const paginaLonga = `[DANFE 303.pdf · PDF · 2 página(s)]\n=== página 1 de 2 ===\n${'P001 - Produto   21,82\n'.repeat(260)}VALOR TOTAL DA NOTA 654,58`
      const comArquivo = (lido, fotos, arquivos) => async () => ({ ok: true, texto: 'ok', recusada: false, pasta: pastaDaTela, resultado: { ok: true, passos: [{ fase: 'prova', n: 2, acao: 'ler', estado: 'ok', lido, emLinhas: true }], fotos, arquivos, rede: { total: 1, falhas: [], api: [], cortadas: { falhas: 0, api: 0 } }, console: { erros: 0, avisos: 0 } } })
      const urlDoPdf = `http://127.0.0.1:${LR.api.porta}/pdfNFCe.php?numdoc=303`
      const doPdf = await qaMod.verTela(ctxFalso, { url: urlDoPdf }, { navegadorMjs: 'x', executar: comArquivo(paginaLonga, ['arquivo-01-p1.png', 'arquivo-01-p2.png', 'tela.png'], ['arquivos/01-DANFE-303.pdf (PDF, 2 página(s), 51 KB)']) })
      ok('ver_tela numa URL que entrega PDF: diz que veio um ARQUIVO, cita-o, devolve o texto dele inteiro (acima dos 4 mil da tela) e a foto da 1ª página', doPdf.ok && doPdf.texto.includes('entregou um ARQUIVO, não uma página: arquivos/01-DANFE-303.pdf (PDF, 2 página(s), 51 KB)') && doPdf.texto.includes('tela.png é a foto da 1ª página') && doPdf.texto.includes('Texto do arquivo (') && doPdf.texto.includes('VALOR TOTAL DA NOTA 654,58') && paginaLonga.length > descricoes.TETOS_DOS_AGENTES.textoDaTela, doPdf.texto.slice(0, 500))
      const doXml = await qaMod.verTela(ctxFalso, { url: urlDoPdf.replace('pdfNFCe', 'xmlfileNFCe') }, { navegadorMjs: 'x', executar: comArquivo(`[nota.xml · XML]\n${'<det/>\n'.repeat(3000)}`, [], ['arquivos/01-nota.xml (XML, 14 KB)']) })
      ok('ver_tela numa URL que entrega XML: sem foto não é "a foto não saiu", e o corte manda ler por `alvo` no testar_na_tela', doXml.ok && !doXml.texto.includes('a foto não saiu') && !doXml.texto.includes('tela.png é a foto') && doXml.texto.includes('o resto se lê com testar_na_tela') && doXml.texto.includes('texto.txt)'), doXml.texto.slice(-700))
      ok('a descrição das duas ferramentas de tela fala do arquivo baixado', descricoes.DESCRICAO_VER_TELA.includes('entrega um ARQUIVO') && descricoes.ACRESCIMO_TESTAR_NA_TELA.includes('ARQUIVO BAIXADO') && descricoes.ACRESCIMO_TESTAR_NA_TELA.includes('NÃO é "não testável aqui"'))
    }

    // (D4) o porta-tokens: guardar_como na chamada que devolve o token; usar na seguinte; o valor nunca aparece.
    qaMod.esquecerTokens(LR.pastaAtiva())
    const guardou = await LR.chamarCompleto('chamar_api', { metodo: 'POST', url: `http://127.0.0.1:${LR.api.porta}/handoff`, corpo: { codigo: 'demo:marcela' }, guardar_como: 'sessao' })
    ok('(D4) chamar_api com guardar_como "sessao": a resposta diz "Token guardado como \\"sessao\\" (bearer, de o corpo JSON; o valor nunca aparece)" e o valor não sai', !guardou.erro && guardou.texto.includes('Token guardado como "sessao" (bearer, de o corpo JSON; o valor nunca aparece)') && !guardou.texto.includes('valor-do-token') && guardou.texto.includes('usar: "sessao"'), guardou.texto)
    const tokensJson = LR.arquivo('provas/qa/tokens.json') ?? ''
    // (o porta-tokens mora na memória do bundle da arquiteta; `qaMod` é outro bundle, com outra memória — por isso a prova é o arquivo de nomes)
    ok('(D4) provas/qa/tokens.json tem só os NOMES (nome, tipo, origem), nunca o valor', tokensJson.includes('"nome": "sessao"') && tokensJson.includes('"tipo": "bearer"') && !tokensJson.includes('valor-do-token'), tokensJson)
    const usou = await LR.chamarCompleto('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${LR.api.porta}/os/17`, usar: 'sessao', esperar: { status: 200 } })
    const recebido = LR.api.autorizacoes.at(-1)
    ok('(D4) chamar_api com usar "sessao": o servidor recebe "Authorization: Bearer valor-do-token" de verdade; a resposta diz "autenticada com o token" e o valor segue mascarado (inclusive no eco do corpo)', !usou.erro && recebido?.authorization === 'Bearer valor-do-token' && usou.texto.includes('(autenticada com o token "sessao")') && !usou.texto.includes('valor-do-token') && !(LR.arquivo('provas/qa/2/requisicao.json') ?? '').includes('valor-do-token'), `${usou.texto}\n${JSON.stringify(recebido)}`)
    const naoExiste = await LR.chamarCompleto('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${LR.api.porta}/os/17`, usar: 'outro' })
    ok('(D4) usar com nome que não existe: recusa ANTES de conectar, listando os guardados', naoExiste.erro && naoExiste.texto.includes('não há token guardado com esse nome') && naoExiste.texto.includes('guardados: sessao') && LR.api.acessos.filter((a) => a === 'GET /os/17').length === 1, naoExiste.texto)
    const nomeRuim = await LR.chamarCompleto('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${LR.api.porta}/x`, guardar_como: 'a b' })
    ok('(D4) guardar_como com nome inválido: recusa antes de conectar', nomeRuim.erro && nomeRuim.texto.includes('só aceita letras'), nomeRuim.texto)
    const cookie = qaMod.extrairTokenDaResposta('não é json', { 'set-cookie': 'sessao=abc123def456; Path=/; HttpOnly' })
    const cabecalho = qaMod.extrairTokenDaResposta('{"ok":true}', { authorization: 'Bearer xyz12345678' })
    const aninhado = qaMod.extrairTokenDaResposta('{"dados":{"usuario":{"access_token":"tok-98765432"}}}', {})
    ok('(D4) extrairTokenDaResposta (puro): corpo JSON (em qualquer nível) > Authorization > Set-Cookie (só nome=valor, sem atributos); corpo sem token e sem cabeçalho → null', aninhado?.valor === 'tok-98765432' && cabecalho?.valor === 'xyz12345678' && cookie?.tipo === 'cookie' && cookie.valor === 'sessao=abc123def456' && qaMod.extrairTokenDaResposta('{"token":"curto"}', {}) === null, JSON.stringify({ cookie, cabecalho, aninhado }))
    ok('(D4) a descrição de chamar_api explica o porta-tokens (guardar_como/usar) e a de entregar_veredito_qa as notas superadas (D5)', LR.servidor.instance._registeredTools.chamar_api.description.includes('PORTA-TOKENS') && LR.servidor.instance._registeredTools.entregar_veredito_qa.description.includes('NOTAS SUPERADAS') && LR.servidor.instance._registeredTools.definir_fases.description.includes('é RECUSADO — a QA não adivinha'))
  } finally {
    LR.limpar()
  }
}

// --- G30 — MODO TESTE (docs/G30-MODO-TESTE.md §3; decisões do Jean em PENDENCIAS-V2, 28/10) --------------------------------------
// A marca de teste chega às ferramentas por `opts.teste` (a ponte a completa do pedido.json): `iniciar_atividade`/`assumir_atividade`
// a copiam para o `atividade.json` e o slug ganha `-teste-N`; o merge é sempre recusado (a guarda dura); `cancelar_atividade` não
// apaga branch nenhuma (as branches são a referência da rodada).
{
  console.log('\n(G30) Modo teste: a marca copiada na abertura, o sufixo -teste-N, assumir_atividade, cancelar sem apagar branch e o concluir sem merge')
  const marca = { referencia: 'ref-lab', rodada: 7, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 10, regua: join(tmpdir(), 'regua-lab', 'ref-lab', 'rodada-7') }
  const LT = await laboratorio({ teste: marca })
  try {
    const { MENSAGEM_SEM_MERGE_NO_TESTE } = await import(pathToFileURL(BUNDLE).href)
    ok('(G30) MENSAGEM_SEM_MERGE_NO_TESTE (a guarda dura do merge) começa pelo texto fixo que a ponte reconhece', typeof MENSAGEM_SEM_MERGE_NO_TESTE === 'string' && MENSAGEM_SEM_MERGE_NO_TESTE.startsWith('rodada de teste: sem merge'))
    LT.papel({ papel: 'po' })
    const aberta = await LT.chamar('iniciar_atividade', { titulo: 'Rodada de teste', objetivo: 'provar a marca de teste na abertura da atividade', tipo: 'desenvolvimento', porte: 'medio' })
    const a1 = LT.ativ()
    ok('(G30) iniciar_atividade com opts.teste: a resposta diz MODO TESTE, o slug termina em -teste-7, a pasta foi renomeada e atividade.json.teste é a marca inteira', aberta.includes('MODO TESTE (G30)') && aberta.includes('rodada de teste 7 da referência "ref-lab"') && a1.slug.endsWith('-teste-7') && LT.pastaAtiva().endsWith('-teste-7') && a1.pasta === LT.pastaAtiva() && JSON.stringify(a1.teste) === JSON.stringify(marca), aberta)
    ok('(G30) o evento atividade saiu com o slug novo (a web e o juiz seguem o slug pelo evento)', LT.eventos.filter((e) => e.event === 'atividade').at(-1)?.resumo?.slug === a1.slug, JSON.stringify(LT.eventos.filter((e) => e.event === 'atividade').at(-1)?.resumo))
    const sessionMd = existsSync(join(LT.proj, '.IA', 'state', 'session.md')) ? readFileSync(join(LT.proj, '.IA', 'state', 'session.md'), 'utf8') : ''
    ok('(G30) o session.md do projeto marca o slug novo e não deixou o bloco do slug velho', sessionMd.includes(`<!-- atividade:${a1.slug} -->`) && !sessionMd.includes(`<!-- atividade:${a1.slug.replace(/-teste-7$/, '')} -->`), sessionMd.slice(-400))
    // A filha registrada aqui é assumida depois do cancelamento: também vira -teste-7.
    await LT.chamar('registrar_sub_atividade', { titulo: 'Filha da rodada', objetivo: 'provar que assumir_atividade também copia a marca', motivo: 'é outro objetivo, achado no teste da fase 1', entrega_o_pedido: false })
    const slugDaFilha = readdirSync(join(LT.base, 'atividades')).find((s) => s.startsWith('lab-agentes-') && JSON.parse(readFileSync(join(LT.base, 'atividades', s, 'atividade.json'), 'utf8')).estado === 'registrada')
    // Uma branch da atividade no clone: cancelar NÃO pode apagá-la (nem local nem remota) — ela é a referência da rodada.
    git(LT.proj, 'branch', 'mikoshi/rodada-de-teste-x')
    LT.gravarAtividade((a) => {
      a.branch = 'mikoshi/rodada-de-teste-x'
    })
    LT.papel({ papel: 'arquiteta', momento: 'plano' })
    const cancelada = await LT.chamarCompleto('cancelar_atividade', { motivo: 'provar que o cancelamento mantém a branch', fraseParaOJean: 'Cancelei a rodada de teste para provar que a branch fica.' })
    ok('(G30) cancelar_atividade numa rodada de teste: cancela, arquiva, e a branch da atividade continua no clone', !cancelada.erro && git(LT.proj, 'branch', '--list', 'mikoshi/rodada-de-teste-x').includes('mikoshi/rodada-de-teste-x') && existsSync(join(LT.base, 'backlog', a1.slug, 'atividade.json')) && JSON.parse(readFileSync(join(LT.base, 'backlog', a1.slug, 'atividade.json'), 'utf8')).estado === 'cancelada', cancelada.texto)
    ok('(G30) …e o atividade.json cancelado guarda a marca (teste) — a régua sabe que foi uma rodada', JSON.parse(readFileSync(join(LT.base, 'backlog', a1.slug, 'atividade.json'), 'utf8')).teste?.rodada === 7)
    LT.papel({ papel: 'po' })
    const assumida = await LT.chamar('assumir_atividade', { slug: slugDaFilha, tipo: 'investigacao', porte: 'pequeno' })
    const a2 = LT.ativ()
    ok('(G30) assumir_atividade copia a marca: slug da filha com -teste-7, pasta renomeada, teste gravado, resposta com MODO TESTE', assumida.includes('MODO TESTE (G30)') && a2.slug === `${slugDaFilha}-teste-7` && LT.pastaAtiva().endsWith('-teste-7') && a2.teste?.referencia === 'ref-lab' && a2.estado === 'spec', `${assumida}\n${slugDaFilha} → ${a2.slug}`)
    // A guarda do merge no projeto SEM gate (uma pasta, sem deploy autônomo): o concluir fecha com "sem merge", sem cartão de merge e
    // sem cobrar `producao`. (Com gate — vários repositórios/Azure — `mergeComOkDoJean` recusa depois do cartão: `MENSAGEM_SEM_MERGE_NO_TESTE`.)
    LT.papel({ papel: 'arquiteta', momento: 'fechamento' })
    const perguntasAntes = LT.perguntas.length
    const concluida = await LT.chamarCompleto('concluir_atividade', { resultado: 'a atividade de investigação da rodada de teste terminou', consolidacao: 'nada a commitar: investigação', nao_confirmado: 'nada', fraseParaOJean: 'Concluí a atividade da rodada de teste, sem merge.' })
    ok('(G30) concluir_atividade numa rodada de teste sem gate: fecha com "rodada de teste — sem merge" no bloco, sem cartão de merge/conclusão', !concluida.erro && concluida.texto.includes('rodada de teste — sem merge') && LT.perguntas.length === perguntasAntes && JSON.parse(readFileSync(join(LT.base, 'backlog', a2.slug, 'atividade.json'), 'utf8')).estado === 'concluida', concluida.texto)
    ok('(G30) o historico.md da atividade guarda o bloco "Merge: rodada de teste — sem merge"', (readFileSync(join(LT.base, 'backlog', a2.slug, 'historico.md'), 'utf8')).includes('**Merge:** rodada de teste — sem merge'))
    // Sem `opts.teste` (o laboratório principal): nenhuma marca — provado por todas as seções acima, que nunca viram -teste- no slug.
    ok('(G30) sem opts.teste a abertura não marca nada (o laboratório principal nunca ganhou -teste-N)', !readdirSync(join(L.base, 'backlog')).some((s) => /-teste-\d+$/.test(s)))
    // estado.validarTeste (puro): o formato fixo da marca.
    const v = estado.validarTeste({ referencia: 'rein-pendencia-na-os', rodada: 3, regua: '/home/jean/regua/rein-pendencia-na-os/rodada-3' })
    ok('(G30) validarTeste: padrões desde=inicio, ate=merge, ritmo 20 s; referencia/rodada/regua obrigatórios; etapas fora da lista recusam', v.ok && v.valor.desde === 'inicio' && v.valor.ate === 'merge' && v.valor.ritmoDoDubleMs === 20_000 && !estado.validarTeste({ referencia: 'x', regua: 'r' }).ok && !estado.validarTeste({ referencia: 'x', rodada: 1, regua: 'r', desde: 'merge' }).ok && !estado.validarTeste({ referencia: 'x', rodada: 1, regua: 'r', ate: 'review' }).ok && !estado.validarTeste({ referencia: 'a b', rodada: 1, regua: 'r' }).ok, JSON.stringify(v))
  } finally {
    LT.limpar()
    rmSync(join(tmpdir(), 'regua-lab'), { recursive: true, force: true })
  }
}

// =====================================================================================================================
// PENDENCIAS-V3 1.32 (BG, quinta atividade da REIN, 30/10): a QA provou em homologação o build das 00:08, anterior à fase 11 que corrigiu o
// código; C6 reprovou duas vezes. entregar_para_qa (e a entrega ao fechamento) recusa quando a última publicação da atividade é anterior a uma
// fase de código ok; concluir_atividade idem, salvo pendência de publicação; julgar_fase avisa. A decisão pura tem teste à parte
// (scripts/testar-publicacao-no-ar.mjs); aqui está a fiação: o índice real em <base>/sessoes e as ferramentas do servidor.
// =====================================================================================================================
console.log('\n(BG) O que está no ar: entregar_para_qa e concluir_atividade recusam publicação anterior a fase de código; julgar_fase avisa')
{
  const LG = await laboratorio()
  const pausa = (ms) => new Promise((r) => setTimeout(r, ms))
  try {
    LG.papel({ papel: 'arquiteta' })
    await LG.chamar('iniciar_atividade', { titulo: 'No ar', objetivo: 'provar a recusa de publicação defasada', tipo: 'verificacao', porte: 'pequeno' })
    await LG.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar a recusa\n\n### Como saber que ficou certo\n\n- C1: quando as duas fases rodam, os dois arquivos existem\n' })
    await LG.chamar('definir_fases', { fases: [fase(1, { atende: ['C1'] }), fase(2, { atende: ['C1'] })], ...PLANO_BASE, spec_trivial: true })
    await LG.chamar('aprovar_plano', { resumo: 'Duas fases independentes; entre elas entra uma publicação no índice do ambiente.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    const slug = LG.ativ().slug
    const publicar = (extra = {}) => registrarNoIndiceDoAmbiente(LG.base, 'lab-agentes', { atividade: slug, ambiente: 'homologacao', tipo: 'publicação', comando: '2 passo(s), começando por: npm run build', ok: true, ...extra })
    LG.papel({ papel: 'techlead' })
    await LG.chamar('executar_fase', { numero: 1 })
    const j1 = await LG.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt criado' })
    ok('(BG) sem publicação na atividade, julgar_fase não avisa nada (a regra é inerte)', j1.includes('fase concluída') && !j1.includes('depois da publicação'), j1)
    ok('(BG) a fase ok grava a hora em ISO (concluidaEmIso) junto do HH:MM — é o que a regra compara', /^\d{4}-\d{2}-\d{2}T/.test(LG.ativ().fases[0].concluidaEmIso ?? '') && /^\d{2}:\d{2}$/.test(LG.ativ().fases[0].concluidaEm ?? ''), JSON.stringify(LG.ativ().fases[0]))
    await pausa(30)
    publicar()
    await pausa(30)
    await LG.chamar('executar_fase', { numero: 2 })
    const j2 = await LG.chamar('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature2.txt criado' })
    ok('(BG) julgar_fase de fase de código DEPOIS da publicação: fecha a fase e acrescenta o aviso (só aviso, sem recusar), com o ambiente', j2.includes('fase concluída') && j2.includes('mudou código depois da publicação das') && j2.includes('"homologacao"') && j2.includes('precisar republicar'), j2)
    const recusa = await LG.chamarCompleto('entregar_para_qa')
    ok('(BG) entregar_para_qa (plano sem QA, vai ao fechamento) recusa: cita ambiente, publicação, fase 2 e a saída; a atividade segue em executando', recusa.erro && recusa.texto.includes('o que está no ar em "homologacao"') && recusa.texto.includes('fase 2 (Fase 2 do lab)') && recusa.texto.includes('publicar_no_ambiente') && LG.ativ().estado === 'executando', recusa.texto)
    await pausa(30)
    publicar({ comando: 'provas/web.tgz → /srv/web', tipo: 'envio' })
    const entrega = await LG.chamar('entregar_para_qa')
    ok('(BG) com uma publicação (aqui, um envio) POSTERIOR à fase 2, a entrega passa: vai ao fechamento', entrega.includes('sem QA') && LG.ativ().estado === 'revisao', entrega)

    // concluir_atividade: a mesma regra, com a saída da pendência registrada. A fase 2 passa a ter sido concluída depois da última publicação.
    LG.gravarAtividade((a) => {
      a.fases[1].concluidaEmIso = new Date(Date.now() + 60_000).toISOString()
    })
    LG.papel({ papel: 'arquiteta', momento: 'fechamento' })
    const concluirArgs = { resultado: 'a atividade de prova da regra terminou', consolidacao: 'nada a commitar: laboratório', nao_confirmado: 'nada' }
    const recusaConcluir = await LG.chamarCompleto('concluir_atividade', concluirArgs)
    ok('(BG) concluir_atividade recusa com o que está no ar e diz a saída (registrar_pendencias com "publicação")', recusaConcluir.erro && recusaConcluir.texto.includes('o que está no ar em "homologacao"') && recusaConcluir.texto.includes('registrar_pendencias') && LG.ativ().estado === 'revisao', recusaConcluir.texto)
    LG.gravarAtividade((a) => {
      a.pendencias = [{ id: 'p-1', titulo: 'Republicar a homologação', motivo: 'o Jean decidiu deixar a publicação para depois', achados: [], nivel: 'nit', subAtividade: null }]
    })
    const liberada = await LG.chamarCompleto('concluir_atividade', concluirArgs)
    ok('(BG) com a pendência de publicação registrada, concluir_atividade não recusa mais por isso', !liberada.texto.includes('o que está no ar em'), liberada.texto)
  } finally {
    LG.limpar()
  }
}

// =====================================================================================================================
// PENDENCIAS-V3 1.31 (BF) e 1.30 (BE), quinta atividade da REIN (30/10): a receita de publicação da ficha entra no pacote da fase de
// ambiente e é guarda (git "nunca"); numa fase de ambiente em curso valem 2 cartões de escrita solta — a terceira vai para o plano.
// Laboratório próprio, DEPOIS do bloco (20): o primeiro import de `ponte/ambiente.mjs` neste processo tem de ser o de lá (fakes de SSH
// na carga do módulo). Os cartões são respondidos com "Não executar": nada chega ao SSH; só o que acontece ANTES do cartão está em jogo.
// =====================================================================================================================
console.log('\n(BF/BE) Receita de publicação na ficha e teto de escritas soltas na fase de ambiente')
{
  const LB = await laboratorio()
  try {
    const fichaPath = join(LB.proj, '.IA', 'environment', 'ambientes.json')
    const ficha = JSON.parse(readFileSync(fichaPath, 'utf8'))
    ficha.homologacao = { ...ficha.homologacao, escrita: true, publicacao: { receita: ['Api por troca de pastas (.novo → mv .pubNN)', 'Web por build e troca de pasta'], git: 'nunca', backup: '.pub<NN>', reload: 'sudo systemctl reload php8.5-fpm' } }
    writeFileSync(fichaPath, JSON.stringify(ficha), 'utf8')
    LB.papel({ papel: 'arquiteta' })
    await LB.chamar('iniciar_atividade', { titulo: 'Receita', objetivo: 'provar a receita e o teto de escritas soltas', tipo: 'verificacao', porte: 'pequeno' })
    await LB.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar a receita\n\n### Como saber que ficou certo\n\n- C1: quando a fase roda, o arquivo existe e a publicação foi feita\n' })
    const plano = await LB.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C1'] }), { nome: 'Publicar em homologação', instrucao: 'Publicar por troca de pastas, conforme a receita da ficha, e conferir o site.', teste: 'o site responde com a versão nova', depende: [1], atende: ['C1'], tipo: 'ambiente', comoProvar: 'ver a versão na tela' }], ...PLANO_BASE, spec_trivial: true })
    ok('(BF) o plano com fase de ambiente de publicação é aceito (ficha sem build: a regra do build é inerte)', !plano.erro, plano.texto)
    const aprovacao = await LB.chamarCompleto('aprovar_plano', { resumo: 'Uma fase de código e a publicação.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    ok('(BF) o plano é aprovado e a atividade vai para executando', !aprovacao.erro && LB.ativ().estado === 'executando', aprovacao.texto)
    LB.papel({ papel: 'techlead' })
    await LB.chamar('executar_fase', { numero: 1 })
    await LB.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt criado' })
    // O ambiente entra na atividade só agora: com ele no iniciar_atividade, aprovar_plano quer um `origin` que o laboratório não tem.
    LB.gravarAtividade((a) => {
      a.ambiente = 'homologacao'
    })
    const faseDeAmbiente = await LB.chamar('executar_fase', { numero: 2 })
    const temAmbiente = LB.ativ().ambiente === 'homologacao'
    ok('(BF) a fase de ambiente recebe a receita da ficha e o teto de escritas soltas no pacote', faseDeAmbiente.includes('é de AMBIENTE') && faseDeAmbiente.includes('no máximo 2') && (!temAmbiente || (faseDeAmbiente.includes('Receita de publicação de "homologacao"') && faseDeAmbiente.includes('git do servidor NÃO se toca'))), `ambiente=${LB.ativ().ambiente} · ${faseDeAmbiente.slice(0, 900)}`)
    const gitNunca = await LB.chamarCompleto('executar_no_ambiente', { ambiente: 'homologacao', comando: 'git pull --ff-only origin homolog', porque: 'Atualizar a pasta publicada para o topo da branch antes de trocar.' })
    ok('(BF) git de escrita no servidor com receita git "nunca": recusado antes do cartão, citando a troca de pastas', gitNunca.erro && gitNunca.texto.includes('git do servidor NÃO se toca') && gitNunca.texto.includes('troca de pastas'), gitNunca.texto)
    const antes = LB.perguntas.length
    const soltas = []
    for (const n of [1, 2, 3]) {
      LB.fila.push({ texto: 'Não executar — Nada roda; a Arquiteta segue sem este passo ou propõe outro.' })
      soltas.push(await LB.chamarCompleto('executar_no_ambiente', { ambiente: 'homologacao', comando: `rm -rf sobra-${n}`, porque: `Sobra ${n} da publicação anterior, uma das listadas no pedido.` }))
    }
    ok('(BE) as duas primeiras escritas soltas da fase de ambiente viram cartão; a terceira é recusada mandando para o plano', !soltas[0].erro && !soltas[1].erro && soltas[2].erro && soltas[2].texto.includes('teto é 2') && soltas[2].texto.includes('publicar_no_ambiente') && LB.perguntas.length === antes + 2, `${soltas.map((x) => x.texto.slice(0, 140)).join(' | ')} · cartões ${LB.perguntas.length - antes}`)
    const gitLog = await LB.chamarCompleto('executar_no_ambiente', { ambiente: 'homologacao', comando: 'git log --oneline -1', porque: 'Só ler o commit publicado.' })
    ok('(BF) git de leitura não cai na receita', !gitLog.texto.includes('git do servidor NÃO se toca'), gitLog.texto.slice(0, 200))
  } finally {
    LB.limpar()
  }
}

// =====================================================================================================================
console.log('\n(BH) Teto de impasse do dev: a sessão é interrompida, o fase-fim leva impasse, julgar_fase não repete sozinha')
// =====================================================================================================================
// PENDENCIAS-V3 1.33 (quinta atividade da REIN, 30/10): a fase 15 ficou 53 min e US$ 7,42 com o dev provando que a fórmula não tinha correção.
// O dev falso (SIMULAR-…) não escreve nada; o teto cai de 15 min para 400 ms (MIKOSHI_IMPASSE_DO_EXECUTOR_MS) para o teste não esperar.
{
  process.env.MIKOSHI_IMPASSE_DO_EXECUTOR_MS = '400'
  const LI = await laboratorio()
  try {
    LI.papel({ papel: 'arquiteta' })
    // FLUXO-V3 §3: quatro fases de código cabem no porte grande (teto 5); verificação dispensa a PO como o pequeno dispensava.
    await LI.chamar('iniciar_atividade', { titulo: 'Impasse do dev', objetivo: 'provar o teto de impasse', tipo: 'verificacao', porte: 'grande' })
    await LI.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar o teto de impasse\n\n### Como saber que ficou certo\n\n- C1: quando o dev não escreve nada, a fase volta como impasse\n' })
    const instr = (n, marca) => `Criar o arquivo \`feature${n}.txt\` com o texto da fase ${n}; só ele. ${marca}`
    const plano = await LI.chamarCompleto('definir_fases', {
      fases: [
        fase(1, { atende: ['C1'], comoProvar: undefined, instrucao: instr(1, 'SIMULAR-IMPASSE-SEM-ESCRITA') }),
        fase(2, { atende: ['C1'], comoProvar: undefined, instrucao: instr(2, 'SIMULAR-IMPASSE-DECLARADO') }),
        fase(3, { atende: ['C1'], comoProvar: undefined, instrucao: instr(3, 'SIMULAR-ESCRITA-E-DEMORA') }),
        fase(4, { atende: ['C1'], comoProvar: undefined, instrucao: instr(4, 'SIMULAR-IMPASSE-SEM-FIM') })
      ],
      ...PLANO_BASE,
      spec_trivial: true
    })
    ok('(BH) o plano das quatro fases do impasse é aceito', !plano.erro, plano.texto)
    const aprov = await LI.chamarCompleto('aprovar_plano', { resumo: 'Quatro fases que simulam o dev.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    ok('(BH) o plano é aprovado e a atividade vai para executando', !aprov.erro && LI.ativ().estado === 'executando', aprov.texto)
    LI.papel({ papel: 'techlead' })
    const fim = (n) => LI.eventos.filter((e) => e.event === 'fase-fim' && e.fase === n).at(-1)
    const f = (n) => LI.ativ().fases.find((x) => x.numero === n)

    // ---- (1) o dev que lê e narra "impossível" sem escrever: o relógio interrompe pela sentinela
    const r1 = await LI.chamar('executar_fase', { numero: 1 })
    ok('(BH) executar_fase: "IMPASSE: o dev ficou N min sem alterar arquivo — <última narração>"', /^IMPASSE: o dev ficou \d+ min sem alterar arquivo — Li a formula: e impossivel calcular tem_mais sem guardar estado\./.test(r1), r1.slice(0, 300))
    ok('(BH) ...e manda "Não abra tentativa 2: registre o achado e chame pedir_triagem (bloqueia) com o fato e as alternativas que ele apontou"', r1.includes('Não abra tentativa 2: registre o achado e chame pedir_triagem (bloqueia) com o fato e as alternativas que ele apontou'), r1.slice(0, 500))
    ok('(BH) nenhum teste rodou (não há o que provar de uma tentativa que parou) e o fecho manda pedir_triagem', r1.includes('Nenhum teste rodou') && !r1.includes('Teste da fase:') && r1.includes('Fase 1 em IMPASSE'), r1.slice(-500))
    ok('(BH) o dev recebeu a sentinela como 5º argumento (a ponte a observa) e não escreveu arquivo', JSON.parse(readFileSync(join(LI.base, 'sentinelas.jsonl'), 'utf8').split('\n')[0]).sentinela === true && !existsSync(join(LI.proj, 'feature1.txt')))
    const fim1 = fim(1)
    ok('(BH) o fase-fim da fase 1 leva impasse: true, o motivo e os minutos', fim1?.impasse === true && fim1.impasseMotivo === 'sem-escrita' && fim1.impasseMin >= 1, JSON.stringify(fim1))
    ok('(BH) o custo do turno cortado entra no fase-fim (0,07 do turno-fim da ponte)', fim1?.custoUsd === 0.07)
    ok('(BH) o evento impasse sai com o motivo e a narração; o "interrompido" do dev NÃO vai ao JSONL (a plataforma o leria como interrupção do Jean)', LI.eventos.some((e) => e.event === 'impasse' && e.fase === 1 && e.motivo === 'sem-escrita' && e.narracao.includes('impossivel')) && !LI.eventos.some((e) => e.event === 'interrompido'))
    ok('(BH) a fase guarda o impasse (motivo, minutos, narração) e segue em-curso até o julgamento', f(1).impasse?.motivo === 'sem-escrita' && f(1).impasse.narracao.includes('impossivel') && f(1).estado === 'em-curso', JSON.stringify(f(1).impasse))
    ok('(BH) o historico.md registra o impasse', (LI.arquivo('historico.md') ?? '').includes('Impasse do dev (sem-escrita'))
    ok('(BH, 08/11) o pedido do dev leva o bloco "Dúvida": parar na hora com "DÚVIDA: <o fato medido>; <a pergunta>; <opções>"', LI.execucoes()[0].pedido.includes('**Dúvida:**') && LI.execucoes()[0].pedido.includes('PARE NA HORA') && LI.execucoes()[0].pedido.includes('DÚVIDA: <o fato medido>'))

    // ---- (2) julgar_fase passou:false no impasse: a falha é gravada, mas a fase AGUARDA a triagem e nada repete sozinho
    const rej = await LI.chamarCompleto('julgar_fase', { numero: 1, passou: false, veredito: 'o dev parou em impasse: a fórmula não tem correção sem estado' })
    ok('(BH) julgar_fase passou:false numa fase em impasse: grava a falha e manda pedir_triagem — "NÃO sai por conta própria e NÃO sobe o modelo"', !rej.erro && rej.texto.includes('terminou em IMPASSE') && rej.texto.includes('NÃO sai por conta própria e NÃO sobe o modelo') && rej.texto.includes('pedir_triagem'), rej.texto)
    ok('(BH) ...a fase fica pendente, tentativa 2, aguardaTriagem — e a resposta NÃO diz "a segunda tentativa sobe o modelo"', f(1).estado === 'pendente' && f(1).tentativa === 2 && f(1).aguardaTriagem === true && !rej.texto.includes('sobe o modelo um degrau sozinha'), JSON.stringify([f(1).estado, f(1).tentativa, f(1).aguardaTriagem]))
    const presa = await LI.chamarCompleto('executar_fase', { numero: 1 })
    ok('(BH) executar_fase na fase em impasse recusa: "o dev chegou a um impasse e a próxima tentativa não sai por conta própria"', presa.erro && presa.texto.includes('o dev chegou a um impasse') && presa.texto.includes('pedir_triagem'), presa.texto)
    const execsAntes = LI.execucoes().length
    ok('(BH) ...e nenhum dev foi aberto', LI.execucoes().length === execsAntes)

    // ---- (3) a triagem: o motivo vem do impasse; a Arquiteta responde "fase"; só então a tentativa 2 roda — no MESMO degrau de modelo
    await LI.chamar('pedir_triagem', { motivo: 'o dev mediu: a fórmula de tem_mais não tem correção sem estado; alternativas: A) usar meta.total no front, B) guardar estado', fase: 1, bloqueia: true })
    LI.papel({ papel: 'arquiteta', momento: 'triagem' })
    const resp = await LI.chamarCompleto('responder_triagem', {
      decisao: 'fase',
      fases: [{ nome: 'Total no front', instrucao: 'Criar o arquivo `feature5.txt` com o texto da fase 5; só ele.', teste: 'rodar `node testar.mjs`: sai 0', atende: ['C1'], depende: [1], padroes: [PADRAO_DO_LAB] }],
      texto: 'A opção A: o front decide pelo meta.total; a fase 1 roda de novo com a instrução ajustada.'
    })
    ok('(BH) responder_triagem "fase" aceita e libera a fase 1', !resp.erro && !f(1).aguardaTriagem, resp.texto)
    LI.papel({ papel: 'techlead' })
    const nova = await LI.chamar('executar_fase', { numero: 1, instrucao: 'Criar o arquivo `feature1.txt` com o texto da fase 1, usando o total da meta; só ele.' })
    ok('(BH) depois da triagem a tentativa 2 roda (com a instrução ajustada) e entrega o pacote', nova.includes('Pacote da fase 1') && existsSync(join(LI.proj, 'feature1.txt')) && !f(1).impasse, nova.slice(0, 200))
    const modelos = LI.execucoes().filter((e) => e.n === '1').map((e) => e.modelo)
    ok('(BH) o modelo NÃO sobe na tentativa depois do impasse (as duas rodam no mesmo degrau: ' + modelos.join(' → ') + ')', modelos.length === 2 && modelos[0] === modelos[1], modelos.join(' → '))
    ok('(BH) ...e a prova de que a regra é o que segura: a régua mecânica, para a MESMA instrução na tentativa 2 sem impasse, subiria para Sonnet', modeloSugeridoParaFase({ instrucao: 'Criar o arquivo `feature1.txt` com o texto da fase 1, usando o total da meta; só ele.' }, 2).modelo === 'claude-sonnet-5-5')

    // 06/11: uma fase por vez na perna do techlead — a 1 é julgada antes de a 2 rodar.
    await LI.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'aceita: feature1.txt criado com o total da meta' })
    // ---- (4) o dev que PARA sozinho escrevendo "IMPASSE: …": marcado sem esperar o teto
    const r2 = await LI.chamar('executar_fase', { numero: 2 })
    ok('(BH) relato que começa por "IMPASSE:" é marcado como impasse declarado, com o texto do techlead', r2.startsWith('IMPASSE (declarado pelo dev, depois de ') && r2.includes('IMPASSE: tem_mais precisa do total') && r2.includes('pedir_triagem (bloqueia)'), r2.slice(0, 300))
    ok('(BH) ...o fase-fim leva impasse: true (motivo declarado) e o custo real do turno (0,5)', fim(2)?.impasse === true && fim(2).impasseMotivo === 'declarado' && fim(2).custoUsd === 0.5 && f(2).impasse?.motivo === 'declarado', JSON.stringify(fim(2)))

    // ---- (5) o techlead pede a triagem ANTES de reprovar (como o executar_fase manda): depois da resposta, reprovar não prende a fase de novo
    await LI.chamar('pedir_triagem', { motivo: 'impasse declarado na fase 2: A) meta.total no front B) estado no servidor', fase: 2, bloqueia: true })
    LI.papel({ papel: 'arquiteta', momento: 'triagem' })
    const resp2 = await LI.chamarCompleto('responder_triagem', {
      decisao: 'fase',
      fases: [{ nome: 'Total no servidor', instrucao: 'Criar o arquivo `feature6.txt` com o texto da fase 6; só ele.', teste: 'rodar `node testar.mjs`: sai 0', atende: ['C1'], depende: [1], padroes: [PADRAO_DO_LAB] }],
      texto: 'A fase 2 roda de novo com a opção A.'
    })
    ok('(BH) segunda triagem respondida', !resp2.erro, resp2.texto)
    LI.papel({ papel: 'techlead' })
    const rej2 = await LI.chamarCompleto('julgar_fase', { numero: 2, passou: false, veredito: 'impasse declarado pelo dev; a triagem t-2 já decidiu' })
    ok('(BH) julgar_fase passou:false com a triagem JÁ respondida depois do impasse: grava a falha, NÃO prende a fase e manda rodar executar_fase', !rej2.erro && rej2.texto.includes('já respondeu') && rej2.texto.includes('rode executar_fase 2') && f(2).aguardaTriagem !== true && f(2).tentativa === 2, rej2.texto)

    // ---- (6) controle: escrita e depois demora mais que o teto, com narração normal — NÃO é impasse
    const r3 = await LI.chamar('executar_fase', { numero: 3 })
    ok('(BH) dev que escreveu e demora mais que o teto com narração normal NÃO é impasse (fase 3: pacote normal, sem IMPASSE, sem marca)', !r3.includes('IMPASSE') && r3.includes('Pacote da fase 3') && !f(3).impasse && fim(3)?.impasse === undefined, r3.slice(0, 200))

    // 06/11: uma fase por vez — a 3 é julgada antes de a 4 rodar.
    await LI.chamar('julgar_fase', { numero: 3, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'aceita: feature3.txt criado' })
    // ---- (7) a rede de segurança: a sentinela não é obedecida (sem turno-fim) — o filho é morto e a fase volta como impasse
    const r4 = await LI.chamar('executar_fase', { numero: 4 })
    ok('(BH) ponte que não responde à sentinela: o harness mata o filho e devolve o impasse (custo estimado)', r4.startsWith('IMPASSE: o dev ficou') && fim(4)?.impasse === true && fim(4).subtype === 'impasse' && f(4).impasse?.motivo === 'sem-escrita', (r4 + JSON.stringify(fim(4))).slice(0, 400))
    ok('(BH) ...e não sobra sentinela no disco', !readdirSync(join(tmpdir(), 'mikoshi-impasse')).some((n) => n.endsWith('.interromper')))
  } finally {
    delete process.env.MIKOSHI_IMPASSE_DO_EXECUTOR_MS
    LI.limpar()
  }
}

// =====================================================================================================================
// FLUXO-V3 F6 e F7 (30/10, quinta atividade da REIN): a rodada 2 da QA re-provava tudo (54 min) e a QA gastava 66 provas de tela
// adivinhando seletor e rota. F6: o veredito da rodada >= 2 pode ser PARCIAL — o que passou (ou não era testável) na rodada anterior e não
// vem é HERDADO (a prova leva "rodada N: "), e o que falhou e não vem é recusado. F7: `ler_tela_no_codigo` (buscar/ler/listar só o código de
// tela e de rota; nunca .env, .IA/environment, acessos, chaves). Laboratório próprio, depois dos blocos de ambiente (BG/BF/BH).
// =====================================================================================================================
// =====================================================================================================================
// FLUXO-V3 F1 (30/10): o review do código ANTES da publicação. Com fase de publicação no plano, o techlead entrega as fases de
// código à revisão (`entregar_para_revisao`), a Arquiteta (momento `revisao`) faz o review final, abre as correções sem devolver a
// bola e libera a publicação (`liberar_publicacao`); só então a fase de ambiente roda e `entregar_para_qa` vale.
// =====================================================================================================================
console.log('\n(F1) Review antes da publicação: entregar_para_revisao → revisar_mudanca final → acrescentar_fase (review) → liberar_publicacao → entregar_para_qa')
{
  const LR1 = await laboratorio()
  try {
    LR1.papel({ papel: 'arquiteta' })
    await LR1.chamar('iniciar_atividade', { titulo: 'Review antes de publicar', objetivo: 'provar a ordem código → revisão → publicação → QA', tipo: 'verificacao', porte: 'pequeno' })
    await LR1.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar a ordem\n\n### Como saber que ficou certo\n\n- C1: quando a fase 1 entrega, o arquivo dela existe e está publicado\n' })
    LR1.papel({ papel: 'arquiteta', momento: 'plano' })
    const plano = await LR1.chamarCompleto('definir_fases', {
      fases: [fase(1, { atende: ['C1'] }), { nome: 'Publicar em homologação', instrucao: 'Publicar por troca de pastas, conforme a receita da ficha, e conferir o site.', teste: 'o site responde com a versão nova', depende: [1], atende: ['C1'], tipo: 'ambiente', comoProvar: 'ver a versão na tela' }],
      ...PLANO_BASE,
      spec_trivial: true
    })
    ok('(F1) plano com fase de código e fase de publicação gravado', !plano.erro && LR1.ativ().fases.length === 2, plano.texto)
    await LR1.chamar('aprovar_plano', { resumo: 'Uma fase de código e a publicação.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    LR1.papel({ papel: 'techlead' })
    const cedo = await LR1.chamarCompleto('entregar_para_revisao')
    ok('(F1) entregar_para_revisao com a fase de código pendente: recusa cita a fase 1', cedo.erro && cedo.texto.includes('fase 1'), cedo.texto)
    await LR1.chamar('executar_fase', { numero: 1 })
    await LR1.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt criado' })
    const qaCedo = await LR1.chamarCompleto('entregar_para_qa')
    ok('(F1) entregar_para_qa antes do review, com fase de publicação pendente: recusa manda à revisão', qaCedo.erro && qaCedo.texto.includes('entregar_para_revisao') && qaCedo.texto.includes('fase de publicação (2)') && LR1.ativ().estado === 'executando', qaCedo.texto)
    const entrega = await LR1.chamar('entregar_para_revisao')
    ok('(F1) entregar_para_revisao: executando → revisao, agente arquiteta, revisaoDoCodigo gravado; a resposta diz que a bola passou', entrega.includes('"revisao"') && entrega.includes('A bola passou') && LR1.ativ().estado === 'revisao' && LR1.ativ().agente === 'arquiteta' && !!LR1.ativ().revisaoDoCodigo?.entregueEm, entrega)
    ok('(F1) papelAtual: Arquiteta no momento revisao', JSON.stringify(papeis.papelAtual({ estado: 'revisao', revisaoDoCodigoAberta: true })) === JSON.stringify({ papel: 'arquiteta', momento: 'revisao' }))
    LR1.papel({ papel: 'arquiteta', momento: 'revisao' })
    const semReview = await LR1.chamarCompleto('liberar_publicacao')
    ok('(F1) liberar_publicacao sem o review final: recusa pede revisar_mudanca', semReview.erro && semReview.texto.includes('revisar_mudanca'), semReview.texto)
    writeFileSync(join(LR1.base, 'veredito.txt'), '- [corrige] feature1.txt:1 a primeira linha não segue o cabeçalho do projeto. Risco: raro; dano pequeno; sem janela.\nComo olhei: git diff.\n', 'utf8')
    const final = await LR1.chamarCompleto('revisar_mudanca', { foco: 'o arquivo da fase existe e segue o padrão', caminhos: ['feature1.txt'], tipo: 'final' })
    ok('(F1) o review final roda na revisão (antes da publicação) e deixa um achado [corrige] em aberto', !final.erro && LR1.ativ().totalReviewsFinais === 1 && LR1.ativ().achadosDoFinalAbertos === 1, final.texto)
    const semDestino = await LR1.chamarCompleto('liberar_publicacao')
    ok('(F1) liberar_publicacao com achado [corrige] sem destino: recusa lista o achado e pede fase de correção ou pendência', semDestino.erro && semDestino.texto.includes('sem destino') && semDestino.texto.includes('feature1.txt:1'), semDestino.texto)
    const correcao = await LR1.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Corrigir o cabeçalho', instrucao: 'Pôr a primeira linha de `feature1.txt` no padrão do projeto; só isso.', teste: 'rodar `node testar.mjs`: sai 0', depende: [1], atende: ['C1'], origem: 'review', padroes: [PADRAO_DO_LAB] }], motivo: 'o review final pediu o cabeçalho' })
    ok('(F1) a correção do review entra no plano SEM devolver a bola: a atividade segue em revisao, e a resposta aponta liberar_publicacao', !correcao.erro && correcao.texto.includes('liberar_publicacao') && LR1.ativ().estado === 'revisao' && LR1.ativ().agente === 'arquiteta' && LR1.ativ().fases.length === 3 && LR1.ativ().fases[2].origem === 'review', correcao.texto)
    const liberada = await LR1.chamar('liberar_publicacao')
    ok('(F1) liberar_publicacao: revisao → executando, techlead; cita a correção (3) e a fase de ambiente (2), e a bola passou', liberada.includes('fases 3') && liberada.includes('fase de ambiente 2') && liberada.includes('A bola passou') && LR1.ativ().estado === 'executando' && LR1.ativ().agente === 'techlead' && !!LR1.ativ().revisaoDoCodigo.liberadaEm, liberada)
    LR1.papel({ papel: 'techlead' })
    const deNovo = await LR1.chamarCompleto('entregar_para_revisao')
    ok('(F1) entregar_para_revisao de novo: recusa ("um review final por atividade")', deNovo.erro && deNovo.texto.includes('um review final por atividade'), deNovo.texto)
    const ferramentas = LR1.servidor.instance._registeredTools
    ok('(F1) as descrições: entregar_para_revisao diz "ANTES da publicação" e "liberar_publicacao"; liberar_publicacao diz "conferir_correcao"; entregar_para_qa continua inteira',
      ferramentas.entregar_para_revisao.description.includes('ANTES da publicação') && ferramentas.entregar_para_revisao.description.includes('liberar_publicacao') && ferramentas.liberar_publicacao.description.includes('conferir_correcao') && ferramentas.entregar_para_qa.description.includes('não encerre o turno com texto'))
  } finally {
    LR1.limpar()
  }
}

// =====================================================================================================================
// Avaliação de 30/10, Frente B (QA e entrega): B1 a QA só recebe o que é dela (o estado lista só tela/API e a conta do veredito é só deles);
// B2 a entrega recusa o envio cuja impressão digital deu DIFERENTE (e o BG por atividade segue valendo); B3 roteiros aprendidos no veredito —
// só os que ANDARAM numa prova de tela da atividade — mesclados na ficha do projeto; B4 os três tetos de tela (16ª prova, 5 falhas somadas,
// 3 no mesmo passo) são recusas da FERRAMENTA na perna da QA, pelo handler real de testar_na_tela.
// =====================================================================================================================
console.log('\n(B1–B4) QA e entrega: critérios de código fora da QA, entrega com impressão digital, roteiros aprendidos, tetos de tela')
{
  const LB = await laboratorio()
  const pausa = (ms) => new Promise((r) => setTimeout(r, ms))
  try {
    const SPEC_B = `## Objetivo\n\nmostrar a versão do web e da api\n\n### Como saber que ficou certo\n\n- C1: quando abro a tela inicial, vejo a versão do web\n- C2: quando abro a tela de configuração, vejo a versão da api\n- C3: o código novo tem um teste que passa\n- C4: a cobertura não cai\n- C5: a documentação da .IA cita a rota\n\n## Experiência\n\nFluxo: 1. A pessoa abre a tela inicial. 2. Lê, no rodapé, a versão do web; em Configuração, a da api.\nO que ela lê: "Web 1.2.3" e "Api 4.5.6".\nO que muda em cada tela: Tela inicial — ganha o rodapé com a versão do web; Configuração — a da api.\nCenários: C1: quando Maria abre a tela inicial, então ela vê "Web 1.2.3". C2: quando Maria abre Configuração, então ela vê "Api 4.5.6".\n`
    LB.papel({ papel: 'po' })
    // porte grande: o teto de fases de código por porte (FLUXO-V3) é 2/3/5, e este plano tem 5.
    await LB.chamar('iniciar_atividade', { titulo: 'Só o que é da QA', objetivo: 'mostrar a versão do web e da api', tipo: 'desenvolvimento', porte: 'grande' })
    await LB.chamar('registrar_atividade', { secao: 'SPEC', texto: SPEC_B })
    // C4 (Frente C, mesmo lote): a PO olha a experiência antes de aprovar uma SPEC com critério de tela — um GET na API do lab basta.
    await LB.chamar('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${LB.api.porta}/versao` })
    const specB = await LB.chamarCompleto('aprovar_spec', { ...SPEC_OK, criterios_prova: [{ id: 'C1', provaPor: 'tela' }, { id: 'C2', provaPor: 'tela' }, { id: 'C3', provaPor: 'codigo' }, { id: 'C4', provaPor: 'codigo' }, { id: 'C5', provaPor: 'codigo' }] })
    ok('(B1) SPEC com 2 critérios de tela e 3 de código aprovada', !specB.erro, specB.texto)
    LB.papel({ papel: 'arquiteta', momento: 'plano' })
    const planoB = await LB.chamarCompleto('definir_fases', {
      fases: [
        fase(1, { atende: ['C1'], comoProvar: 'abrir /inicio e ver a versão do web no rodapé' }),
        fase(2, { atende: ['C2'], depende: [1], comoProvar: 'abrir /configuracao e ver a versão da api' }),
        fase(3, { atende: ['C3'], depende: [1], comoProvar: undefined, teste: 'abrir o arquivo feature3.txt e ver o texto da fase 3 (sem comando)' }),
        fase(4, { atende: ['C4'], depende: [1], comoProvar: undefined, teste: 'abrir o arquivo feature4.txt e ver o texto da fase 4 (sem comando)' }),
        fase(5, { atende: ['C5'], depende: [1], comoProvar: undefined, teste: 'abrir o arquivo feature5.txt e ver o texto da fase 5 (sem comando)' })
      ],
      ...PLANO_BASE
    })
    ok('(B1) plano com 5 fases aceito', !planoB.erro, planoB.texto)
    await LB.chamar('aprovar_plano', { resumo: 'Cinco fases: duas telas e três de código.', decisoes: 'nada' })
    LB.papel({ papel: 'techlead' })
    for (const n of [1, 2, 3, 4, 5]) {
      const ex = await LB.chamarCompleto('executar_fase', { numero: n })
      const ju = await LB.chamarCompleto('julgar_fase', { numero: n, passou: true, diff_lido: true, padroes_conferidos: true, veredito: `node testar.mjs saiu 0; feature${n}.txt criado` })
      ok(`(B1) a fase ${n} executa e é julgada ok`, !ex.erro && !ju.erro, `${ex.texto.slice(0, 600)}\n---- julgar: ${ju.texto.slice(0, 600)}`)
    }
    const slugB = LB.ativ().slug
    ok('(B1) as 5 fases estão ok', LB.ativ().fases.length === 5 && LB.ativ().fases.every((f) => f.estado === 'ok'), JSON.stringify(LB.ativ().fases.map((f) => f.estado)))

    // ---- B2: a entrega lê a impressão digital do envio. A regra e a fiação (ferramentas-techlead → publicacaoNoAr) são provadas com um ctx cujo
    // índice traz `impressao`; pelo handler real o campo ainda não chega — `indiceDoAmbiente.ts` o descarta na leitura e a ponte não o grava
    // (patches de indiceDoAmbiente.ts e arquiteta.ts no relatório da Frente B). `obterAtiva()` lê do disco: um segundo AtividadeService é seguro.
    const svcB = new atividadesMod.AtividadeService({ home: LB.base, projeto: { apelido: 'lab-agentes', pasta: LB.proj, host: 'local' }, aoMudar: () => {} })
    const ctxB = (entradas) => ({ atividades: svcB, emitir: () => {}, papelAtual: () => ({ papel: 'techlead' }), validarTetos: () => null, pastaDoProjeto: LB.proj, home: LB.base, apelido: 'lab-agentes', entradasDoIndice: () => entradas })
    const t0 = Date.now()
    const envioDiferente = { em: new Date(t0).toISOString(), atividade: slugB, ambiente: 'homologacao', tipo: 'envio', comando: 'provas/web → /srv/web.novo', ok: false, impressao: 'diferente' }
    const rDiferente = await techleadMod.entregarParaQa(ctxB([envioDiferente]))
    ok('(B2) entregar_para_qa (ferramentas-techlead) com o último envio de impressão digital DIFERENTE: recusa dizendo "impressão digital DIFERENTE" e a saída (reenviar, "igual nos dois lados"); a atividade segue em executando', !rDiferente.ok && rDiferente.texto.includes('impressão digital DIFERENTE') && rDiferente.texto.includes('igual nos dois lados') && LB.ativ().estado === 'executando', rDiferente.texto)
    const rFalhouDepois = await techleadMod.entregarParaQa(ctxB([envioDiferente, { ...envioDiferente, em: new Date(t0 + 500).toISOString(), impressao: 'nao-conferida' }]))
    ok('(B2) uma tentativa posterior que também falhou não limpa a divergência: recusa de novo', !rFalhouDepois.ok && rFalhouDepois.texto.includes('impressão digital DIFERENTE') && LB.ativ().estado === 'executando', rFalhouDepois.texto)
    const pubModB = await import(bundlar('src/main/publicacaoNoAr.ts', 'publicacao-b'))
    const envioIgual = { ...envioDiferente, em: new Date(t0 + 1000).toISOString(), comando: 'provas/web → /srv/web.novo2', ok: true, impressao: 'igual' }
    ok('(B2) um envio ok ("igual nos dois lados") DEPOIS do diferente limpa: a regra não recusa mais, com as fases reais desta atividade', pubModB.publicacaoDefasada({ entradasDoIndice: [envioDiferente, envioIgual], fases: LB.ativ().fases, slug: slugB }).defasada === false)
    // O envio ok fica no índice real (o leitor descarta `impressao`, mas a hora vale): é o que faz o BG por atividade valer no resto do bloco.
    await pausa(30)
    registrarNoIndiceDoAmbiente(LB.base, 'lab-agentes', { atividade: slugB, ambiente: 'homologacao', tipo: 'envio', comando: 'provas/web → /srv/web.novo2', ok: true, impressao: 'igual' })
    // 14/11: com publicação no índice, a entrega à QA leva a fumaça (a plataforma confere o ambiente antes de passar a bola).
    const semFumacaB = await LB.chamarCompleto('entregar_para_qa')
    ok('(14/11) com o envio ok no índice, a entrega sem fumaça recusa', semFumacaB.erro && semFumacaB.texto.includes('falta a fumaça') && LB.ativ().estado === 'executando', semFumacaB.texto)
    const entregaB = await LB.chamarCompleto('entregar_para_qa', { fumaca: [{ metodo: 'GET', url: `http://127.0.0.1:${LB.api.porta}/versao`, esperar: { status: 200, contem: 'web' } }] })
    ok('(B2) pelo handler real, com o envio ok no índice, a entrega passa: a atividade está em qa (rodada 1)', !entregaB.erro && LB.ativ().estado === 'qa', entregaB.texto)

    // ---- B1 (a): o estado da QA lista só tela/api e resume os de código numa linha
    LB.papel({ papel: 'qa' })
    const estadoB = await LB.chamar('estado_da_atividade')
    ok('(B1) estado_da_atividade (QA) lista C1 e C2 (tela) com o comoProvar e NÃO lista C3, C4, C5 um a um', estadoB.includes('- C1 (tela):') && estadoB.includes('abrir /inicio') && estadoB.includes('- C2 (tela):') && !estadoB.includes('- C3 (') && !estadoB.includes('- C4 (') && !estadoB.includes('- C5 ('), estadoB)
    ok('(B1) ...e traz a linha-resumo: "Critérios de código (C3, C4, C5): ficam com o review e a conferência da publicação; não entram no seu veredito"', estadoB.includes('Critérios de código (C3, C4, C5): ficam com o review e a conferência da publicação; não entram no seu veredito'), estadoB)

    // ---- B4: os tetos são da FERRAMENTA, pelo handler real de testar_na_tela (o navegador.mjs não existe no lab: cada chamada passa pelo limite, tenta abrir, falha e CONTA)
    const abrir = { passos: [{ acao: 'abrir', url: `http://127.0.0.1:${LB.api.porta}/` }] }
    let ultima = null
    // 16/11 (rodada 6): a 1ª prova da rodada sem ler_tela_no_codigo antes é recusada uma vez, sem abrir o navegador e sem contar nas 15.
    const semLeitura = await LB.chamarCompleto('testar_na_tela', abrir)
    ok('(B4) a 1ª prova da rodada sem leitura da tela no código é recusada uma vez ("leia os seletores primeiro")', semLeitura.erro && semLeitura.texto.includes('Recusado, nada foi aberto') && semLeitura.texto.includes('leia os seletores primeiro'), semLeitura.texto)
    for (let i = 0; i < 15; i++) ultima = await LB.chamarCompleto('testar_na_tela', abrir)
    ok('(B4) 15 chamadas de testar_na_tela na rodada passaram pelo limite (a 15ª tentou abrir o navegador: falhou por ele não existir no lab, não por recusa)', ultima.erro && ultima.texto.includes('saiu sem resultado') && !ultima.texto.includes('Recusado'), ultima.texto)
    const dezesseis = await LB.chamarCompleto('testar_na_tela', abrir)
    ok('(B4) a 16ª é RECUSADA pela ferramenta: "Recusado, nada foi aberto: 15 provas nesta rodada: feche o veredito com o que tem"', dezesseis.erro && dezesseis.texto.includes('Recusado, nada foi aberto: 15 provas nesta rodada: feche o veredito com o que tem') && dezesseis.texto.includes('entregar_veredito_qa'), dezesseis.texto)
    const limites = JSON.parse(LB.arquivo('provas/limites-de-tela.json'))
    ok('(B4) provas/limites-de-tela.json da rodada 1 conta 15 chamadas (a recusada não conta)', limites['1']?.chamadas === 15, JSON.stringify(limites))
    writeFileSync(join(LB.pastaAtiva(), 'provas', 'limites-de-tela.json'), JSON.stringify({ 1: { chamadas: 4, falhas: { 'clicar|a': { n: 2, passo: 'clicar em "A"' }, 'digitar|b': { n: 3, passo: 'digitar em "B"' } } } }), 'utf8')
    const cincoFalhas = await LB.chamarCompleto('testar_na_tela', abrir)
    ok('(B4) com 5 falhas somadas em passos diferentes na rodada, a próxima prova é recusada mandando ler a tela no código', cincoFalhas.erro && cincoFalhas.texto.includes('Recusado, nada foi aberto: 5 provas falharam nesta rodada') && cincoFalhas.texto.includes('ler_tela_no_codigo'), cincoFalhas.texto)
    writeFileSync(join(LB.pastaAtiva(), 'provas', 'limites-de-tela.json'), JSON.stringify({ 1: { chamadas: 4, falhas: { 'clicar|nova os': { n: 3, passo: 'clicar em "Nova OS"', pasta: 'provas/tela-x' } } } }), 'utf8')
    const mesmoPassoB = await LB.chamarCompleto('testar_na_tela', { passos: [{ acao: 'abrir', url: `http://127.0.0.1:${LB.api.porta}/` }, { acao: 'clicar', alvo: 'Nova OS' }] })
    ok('(B4) o passo que já falhou 3 vezes na rodada é recusado com o passo e a pasta da última prova', mesmoPassoB.erro && mesmoPassoB.texto.includes('Recusado, nada foi aberto: este passo já falhou 3 vezes') && mesmoPassoB.texto.includes('provas/tela-x'), mesmoPassoB.texto)
    const outroPasso = await LB.chamarCompleto('testar_na_tela', { passos: [{ acao: 'abrir', url: `http://127.0.0.1:${LB.api.porta}/` }, { acao: 'clicar', alvo: 'Editar' }] })
    ok('(B4) outro passo da mesma rodada ainda passa pelo limite (só falha ao abrir o navegador que não existe)', outroPasso.texto.includes('saiu sem resultado') && !outroPasso.texto.includes('Recusado'), outroPasso.texto)
    rmSync(join(LB.pastaAtiva(), 'provas', 'limites-de-tela.json'), { force: true })

    // ---- as provas de tela desta atividade (o que o navegador recebeu e o que deu), para o veredito e para os roteiros
    const provaDeTela = (nome, passos, estados) => {
      const pasta = join(LB.pastaAtiva(), 'provas', nome)
      mkdirSync(pasta, { recursive: true })
      writeFileSync(join(pasta, 'passos.json'), JSON.stringify({ apelido: 'lab-agentes', pasta, passos, hosts: ['127.0.0.1'], tetoMs: 1 }), 'utf8')
      writeFileSync(join(pasta, 'resultado.json'), JSON.stringify({ ok: estados.every((e) => e === 'ok'), geradoEm: new Date().toISOString(), pasta, ms: 1, passos: estados.map((estado, i) => ({ fase: 'prova', n: i + 1, acao: passos[i].acao, descricao: `${passos[i].acao} ${passos[i].alvo ?? passos[i].url ?? ''}`, estado, ms: 1 })), fotos: [], rede: {}, console: { erros: 0, avisos: 0 }, navegacoesBloqueadas: [] }), 'utf8')
      return `provas/${nome}`
    }
    const urlB = `http://127.0.0.1:${LB.api.porta}/`
    const passosNovaOs = [{ acao: 'abrir', url: urlB }, { acao: 'clicar', alvo: 'Nova OS' }, { acao: 'digitar', alvo: 'rotulo=Cliente', texto: 'Maria' }, { acao: 'conferir', texto: 'OS criada' }]
    const provaNovaOs = provaDeTela('tela-20261029-235959', passosNovaOs, ['ok', 'ok', 'ok', 'ok'])
    const provaEditar = provaDeTela('tela-20261029-235958', [{ acao: 'abrir', url: urlB }, { acao: 'clicar', alvo: 'Editar itens' }, { acao: 'clicar', alvo: 'Salvar' }], ['ok', 'ok', 'falhou'])

    // ---- B1 (b): rodada 1 reprovada; os de código VIERAM (C3 nao-testavel, C4 "passou" pela tela) e não contam
    const c1Falhou = { id: 'C1', resultado: 'falhou', como: 'abrir /inicio', oQueVi: 'sem rodapé', esperava: 'a versão do web' }
    const c2Passou = { id: 'C2', resultado: 'passou', prova: provaNovaOs, como: 'abrir /configuracao: a versão da api aparece' }
    const r1 = await LB.chamarCompleto('entregar_veredito_qa', { veredito: 'reprovado', criterios: [c1Falhou, c2Passou, { id: 'C3', resultado: 'nao-testavel-aqui', porque: 'só por código' }, { id: 'C4', resultado: 'passou', prova: provaEditar, como: 'vi na tela' }] })
    ok('(B1) rodada 1 reprovada: a conta é "1 de 2 critérios de tela/API provados" e a resposta diz que C3, C4, C5 ficam com o review e não entram na conta', !r1.erro && r1.texto.includes('reprovou na rodada 1') && r1.texto.includes('1 de 2') && !r1.texto.includes('de 4') && r1.texto.includes('1 de 2 critérios de tela/API provados') && r1.texto.includes('os de código — C3, C4, C5 — ficam com o review e a conferência da publicação e não entram na conta'), r1.texto)
    ok('(B1) ...o "passou" de C4 (código) foi aceito como evidência, fora da conta', r1.texto.includes('C4 é critério de código: o "passou" pela interface ficou gravado como evidência, fora da conta'), r1.texto)
    const qaB1 = LB.json('qa.json')
    ok('(B1) qa.json guarda o que veio (C1, C2, C3, C4) — o que a interface mostrou é evidência; C5 não veio e não faltou', qaB1.criterios.map((c) => c.id).join() === 'C1,C2,C3,C4', JSON.stringify(qaB1.criterios.map((c) => c.id)))
    const evB1 = LB.eventos.filter((e) => e.event === 'qa-veredito').at(-1)
    ok('(B1) o evento qa-veredito leva provados 1, total 2 e deCodigo 3', evB1?.provados === 1 && evB1.total === 2 && evB1.deCodigo === 3, JSON.stringify(evB1))
    // 14/11 (ponto 1): o veredito não abre fase; o techlead classifica a falha da C1 (a única que falhou) e só "codigo" abre a correção.
    ok('(B1) a reprovação espera a classificação só da C1 (o de código que não falhou não entra)', LB.ativ().qa?.aClassificar?.criterios?.map((c) => c.id).join() === 'C1', JSON.stringify(LB.ativ().qa?.aClassificar))
    LB.papel({ papel: 'techlead' })
    await LB.chamar('classificar_reprovacao', { criterios: [{ id: 'C1', causa: 'codigo', evidencia: 'a tela /inicio não mostra a versão: feature1.txt não tem a chamada da api' }] })
    LB.papel({ papel: 'qa' })
    ok('(B1) só C1 (tela) virou fase de correção; nenhuma para os de código; a bola voltou ao techlead', LB.ativ().fases.filter((f) => f.origem === 'qa').map((f) => f.atende.join()).join('|') === 'C1' && LB.ativ().estado === 'executando', JSON.stringify(LB.ativ().fases.filter((f) => f.origem === 'qa')))
    ok('(B1) o historico.md conta "1 de 2 critérios provados"', (LB.arquivo('historico.md') ?? '').includes('1 de 2 critérios provados'))

    // ---- correção e segunda entrega (com uma publicação ok DEPOIS da correção, senão o BG recusa — e é assim que deve ser)
    LB.papel({ papel: 'techlead' })
    const correcao = LB.ativ().fases.find((f) => f.origem === 'qa').numero
    await LB.chamar('executar_fase', { numero: correcao })
    await LB.chamar('julgar_fase', { numero: correcao, passou: true, diff_lido: true, veredito: `node testar.mjs saiu 0; a correção da C1 está em feature${correcao}.txt` })
    const semRepublicar = await LB.chamarCompleto('entregar_para_qa')
    ok('(B2) a correção julgada ok DEPOIS do último envio recusa a entrega (BG, por atividade): "o que está no ar"', semRepublicar.erro && semRepublicar.texto.includes('o que está no ar em "homologacao"'), semRepublicar.texto)
    await pausa(30)
    registrarNoIndiceDoAmbiente(LB.base, 'lab-agentes', { atividade: slugB, ambiente: 'homologacao', tipo: 'publicação', comando: '2 passo(s), começando por: build', ok: true })
    await LB.chamar('entregar_para_qa', { fumaca: [{ metodo: 'GET', url: `http://127.0.0.1:${LB.api.porta}/versao`, esperar: { status: 200 } }] })
    ok('(B2) republicada, a entrega passa: rodada 2', LB.ativ().estado === 'qa' && (LB.ativ().qa?.rodada ?? 0) === 1, LB.ativ().estado)

    // ---- B3: roteiros no veredito da rodada 2 — só o que ANDOU
    LB.papel({ papel: 'qa' })
    const c1Passou = { id: 'C1', resultado: 'passou', prova: provaNovaOs, como: 'abrir /inicio: a versão aparece' }
    const roteiroNovaOs = { nome: 'Nova OS', para: 'criar uma OS pela tela', passos: passosNovaOs.slice(1) }
    const inventado = await LB.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [c1Passou], roteiros: [roteiroNovaOs, { nome: 'Relatórios', para: 'abrir relatórios', passos: [{ acao: 'clicar', alvo: 'Relatórios' }] }] })
    ok('(B3) roteiro cujos passos NUNCA rodaram numa prova desta atividade: recusa dizendo o roteiro e o que fazer; nada gravado (qa.json segue na rodada 1)', inventado.erro && inventado.texto.includes('roteiro "Relatórios": nenhuma prova de tela desta atividade') && inventado.texto.includes('Nada foi gravado') && LB.json('qa.json').rodada === 1 && LB.ativ().estado === 'qa', inventado.texto)
    const falhouNoMeio = await LB.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [c1Passou], roteiros: [{ nome: 'Salvar', para: 'salvar a OS', passos: [{ acao: 'clicar', alvo: 'Editar itens' }, { acao: 'clicar', alvo: 'Salvar' }] }] })
    ok('(B3) roteiro cujo último passo FALHOU na prova também é recusado (só o trecho que andou vale)', falhouNoMeio.erro && falhouNoMeio.texto.includes('roteiro "Salvar"'), falhouNoMeio.texto)
    const longo = await LB.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [c1Passou], roteiros: [{ nome: 'Longo', para: 'x', passos: Array.from({ length: 31 }, () => ({ acao: 'clicar', alvo: 'Nova OS' })) }] })
    ok('(B3) roteiro com 31 passos é recusado pelo teto (30), e a recusa diz "por roteiro"', longo.erro && longo.texto.includes('roteiro "Longo"') && longo.texto.includes('o máximo por roteiro é 30') && !longo.texto.includes('por chamada'), longo.texto)
    const treze = await LB.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [c1Passou], roteiros: [{ nome: 'Treze', para: 'x', passos: Array.from({ length: 13 }, () => ({ acao: 'clicar', alvo: 'Nova OS' })) }] })
    ok('(B3) roteiro com 13 passos já não esbarra no teto de passos (o fluxo real de venda tem de 13 a 30)', !treze.texto.includes('o máximo por roteiro'), treze.texto)
    const semPara = await LB.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [c1Passou], roteiros: [{ nome: 'Nova OS', para: '', passos: passosNovaOs.slice(1) }] })
    ok('(B3) roteiro sem "para" é recusado', semPara.erro && semPara.texto.includes('"para"'), semPara.texto)
    ok('(B3) as recusas não tocaram a ficha do projeto (navegador.json sem roteiros)', JSON.parse(readFileSync(join(LB.proj, '.IA', 'environment', 'navegador.json'), 'utf8')).roteiros === undefined)

    const aprovadoB = await LB.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [c1Passou], roteiros: [roteiroNovaOs, { nome: 'Editar itens', para: 'abrir a edição dos itens da OS', passos: [{ acao: 'clicar', alvo: 'Editar itens' }], nota: 'o botão só aparece com a OS aberta' }] })
    ok('(B1/B3) rodada 2 aprovada só com C1: "2 de 2 critérios de tela/API", herdados C2, C3, C4, e "Roteiros aprendidos (2) … novos: "Nova OS", "Editar itens""', !aprovadoB.erro && aprovadoB.texto.includes('2 de 2 critérios de tela/API provados') && aprovadoB.texto.includes('Herdados da rodada 1') && aprovadoB.texto.includes('C2, C3, C4') && aprovadoB.texto.includes('Roteiros aprendidos (2)') && aprovadoB.texto.includes('novos: "Nova OS", "Editar itens"'), aprovadoB.texto)
    const fichaB = JSON.parse(readFileSync(join(LB.proj, '.IA', 'environment', 'navegador.json'), 'utf8'))
    ok('(B3) a ficha do projeto ganhou os 2 roteiros, com os passos que rodaram e a nota marcando a origem (QA: <slug>, rodada 2); hosts e logins ficaram como estavam', fichaB.roteiros?.length === 2 && fichaB.roteiros[0].nome === 'Nova OS' && fichaB.roteiros[0].passos.length === 3 && fichaB.roteiros[0].passos[0].alvo === 'Nova OS' && fichaB.roteiros[1].nota.includes('o botão só aparece') && fichaB.roteiros[1].nota.includes(`(QA: ${slugB}, rodada 2)`) && fichaB.hosts?.[0] === `127.0.0.1:${LB.api.porta}` && typeof fichaB.logins === 'object', JSON.stringify(fichaB))
    const rastro = LB.json('provas/qa/roteiros.json')
    ok('(B3) provas/qa/roteiros.json guarda a rodada e cada roteiro com a prova em que andou', rastro.rodada === 2 && rastro.roteiros.length === 2 && rastro.roteiros[0].prova === provaNovaOs && rastro.roteiros[1].prova === provaEditar, JSON.stringify(rastro))
    const evRot = LB.eventos.find((e) => e.event === 'qa-roteiros')
    ok('(B3) o evento qa-roteiros leva os nomes e se foram para a ficha', evRot?.naFicha === true && evRot.nomes.join() === 'Nova OS,Editar itens' && evRot.novos.length === 2, JSON.stringify(evRot))
    const evB3 = LB.eventos.filter((e) => e.event === 'qa-veredito').at(-1)
    ok('(B1) o evento da rodada 2: provados 2, total 2, herdados 3', evB3?.provados === 2 && evB3.total === 2 && evB3.herdados === 3, JSON.stringify(evB3))
    ok('(B1/B3) a descrição do campo "criterios" diz que os de código não são da QA; a de "roteiros" diz "ANDARAM"', (LB.servidor.instance._registeredTools.entregar_veredito_qa.inputSchema?.shape?.criterios?.description ?? '').includes('os de código NÃO são seus') && (LB.servidor.instance._registeredTools.entregar_veredito_qa.inputSchema?.shape?.roteiros?.description ?? '').includes('ANDARAM'))

    // ---- a próxima QA lê os roteiros na ficha (linhaDaFichaDeQa) e a mesclagem pura: atualizar pelo nome, teto da ficha, sem ficha
    const qaModB = await import(bundlar('src/main/agentes/ferramentas-qa.ts', 'qa-b'))
    const navB = await import(bundlar('src/main/navegador.ts', 'nav-b'))
    const linhaFicha = qaModB.linhaDaFichaDeQa(navB.lerConfigNavegador(LB.proj))
    ok('(B3) a ficha lida pela ponte lista os roteiros para a próxima QA ("ROTEIROS DE TELA do projeto … "Nova OS"")', linhaFicha.includes('ROTEIROS DE TELA do projeto') && linhaFicha.includes('"Nova OS" — criar uma OS pela tela'), linhaFicha)
    const atualiza = qaModB.mesclarRoteirosNaFicha(LB.proj, [{ nome: 'nova os', para: 'criar uma OS pela tela (caminho novo)', passos: [{ acao: 'clicar', alvo: 'Nova OS' }] }], 'outra-atividade, rodada 1')
    const fichaB2 = JSON.parse(readFileSync(join(LB.proj, '.IA', 'environment', 'navegador.json'), 'utf8'))
    ok('(B3) mesclar de novo com o MESMO nome (outra caixa) atualiza o roteiro em vez de duplicar, mantendo o nome da ficha; os outros ficam', atualiza.ok && atualiza.atualizados.join() === 'nova os' && fichaB2.roteiros.length === 2 && fichaB2.roteiros[0].nome === 'Nova OS' && fichaB2.roteiros[0].para === 'criar uma OS pela tela (caminho novo)' && fichaB2.roteiros[1].nome === 'Editar itens', JSON.stringify(atualiza))
    const muitos = Array.from({ length: 29 }, (_, i) => ({ nome: `R${i}`, para: 'x', passos: [{ acao: 'clicar', alvo: 'x' }] }))
    const teto = qaModB.mesclarRoteirosNaFicha(LB.proj, muitos, 'teto')
    ok('(B3) o teto da ficha (30) vale: 28 entram, o 29º fica de fora e a resposta diz quais', teto.ok && teto.novos.length === 28 && teto.foraDoTeto.join() === 'R28' && teto.texto.includes('fora do teto de 30'), JSON.stringify({ novos: teto.novos.length, fora: teto.foraDoTeto }))
    ok('(B3) a lista de hosts e os logins sobreviveram a todas as mesclagens', JSON.parse(readFileSync(join(LB.proj, '.IA', 'environment', 'navegador.json'), 'utf8')).hosts?.[0] === `127.0.0.1:${LB.api.porta}`)
    const semFicha = mkdtempSync(join(tmpdir(), 'mikoshi-sem-ficha-'))
    try {
      const r = qaModB.mesclarRoteirosNaFicha(semFicha, [roteiroNovaOs], 'x')
      ok('(B3) projeto sem navegador.json: não cria a ficha, diz que os roteiros ficaram na atividade', !r.ok && r.texto.includes('não tem navegador.json') && !existsSync(join(semFicha, '.IA')), r.texto)
    } finally {
      rmSync(semFicha, { recursive: true, force: true })
    }
    ok('(B3) roteiroAndouNaAtividade: o trecho que andou vale (prefixo da prova que falhou depois); o passo que falhou não; passos iguais com outra caixa casam; texto diferente não', qaModB.roteiroAndouNaAtividade(LB.pastaAtiva(), [{ acao: 'clicar', alvo: 'editar  ITENS' }]).andou === true && qaModB.roteiroAndouNaAtividade(LB.pastaAtiva(), [{ acao: 'clicar', alvo: 'Salvar' }]).andou === false && qaModB.roteiroAndouNaAtividade(LB.pastaAtiva(), [{ acao: 'digitar', alvo: 'rotulo=Cliente', texto: 'Outra' }]).andou === false)
    ok('(B1) linhasDosCriteriosParaAQa com SÓ critérios de código devolve a linha-resumo; sem spec, vazio', qaModB.linhasDosCriteriosParaAQa({ criterios: [{ id: 'C1', texto: 'x', provaPor: 'codigo' }] }, []).includes('Critérios de código (C1)') && qaModB.linhasDosCriteriosParaAQa(null, []) === '')
  } finally {
    LB.limpar()
  }
}

console.log('\n(F6/F7) Rodada 2 da QA só com o que falhou (herança) e ler_tela_no_codigo')
{
  const LQ6 = await laboratorio()
  try {
    LQ6.papel({ papel: 'po' })
    await LQ6.chamar('iniciar_atividade', { titulo: 'Rodada parcial', objetivo: 'mostrar a versão do web e da api', tipo: 'desenvolvimento', porte: 'medio' })
    await LQ6.chamar('registrar_atividade', { secao: 'SPEC', texto: SPEC })
    // C4 (Frente C, avaliação de 30/10): a PO olha a experiência antes de aprovar uma SPEC com critério de tela — um GET na API do lab basta.
    await LQ6.chamar('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${LQ6.api.porta}/versao` })
    await LQ6.chamar('aprovar_spec', { ...SPEC_OK, criterios_prova: [{ id: 'C1', provaPor: 'tela' }, { id: 'C2', provaPor: 'api' }, { id: 'C3', provaPor: 'codigo' }] })
    LQ6.papel({ papel: 'arquiteta', momento: 'plano' })
    await LQ6.chamar('definir_fases', {
      fases: [
        fase(1, { atende: ['C2'], comoProvar: 'GET na rota de versão devolve 200 com os campos web e api' }),
        fase(2, { atende: ['C1'], depende: [1], comoProvar: 'abrir /inicio e ver as duas versões no rodapé' }),
        fase(3, { atende: ['C3'], depende: [1], comoProvar: undefined, teste: 'abrir o arquivo feature3.txt e ver o texto da fase 3 (sem comando)' })
      ],
      ...PLANO_BASE
    })
    await LQ6.chamar('aprovar_plano', { resumo: 'Três fases: a rota de versão, a tela e o teste.', decisoes: 'nada' })
    LQ6.papel({ papel: 'techlead' })
    for (const n of [1, 2, 3]) {
      await LQ6.chamar('executar_fase', { numero: n })
      await LQ6.chamar('julgar_fase', { numero: n, passou: true, diff_lido: true, padroes_conferidos: true, veredito: `node testar.mjs saiu 0; feature${n}.txt criado` })
    }
    await LQ6.chamar('entregar_para_qa')
    ok('(F6) a atividade chegou à QA (rodada 1)', LQ6.ativ().estado === 'qa', LQ6.ativ().estado)

    // ---- rodada 1: C1 falha, C2 passa (prova de API de verdade), C3 não é testável pela interface
    LQ6.papel({ papel: 'qa' })
    await LQ6.chamar('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${LQ6.api.porta}/versao` })
    const c2 = { id: 'C2', resultado: 'passou', prova: 'provas/qa/1', como: 'GET na rota de versão: 200 com web e api' }
    const c3 = { id: 'C3', resultado: 'nao-testavel-aqui', porque: 'só se prova lendo o código' }
    const c1Falhou = { id: 'C1', resultado: 'falhou', como: 'abrir a tela inicial', oQueVi: 'a tela mostra só a versão do web', esperava: 'a versão do web e a da api' }
    const r1 = await LQ6.chamarCompleto('entregar_veredito_qa', { veredito: 'reprovado', criterios: [c1Falhou, c2, c3] })
    ok('(F6) rodada 1 completa: reprovada, sem herança na resposta', !r1.erro && r1.texto.includes('reprovou na rodada 1') && !r1.texto.includes('Herdados'), r1.texto)
    LQ6.papel({ papel: 'techlead' })
    // 14/11 (ponto 1): a reprovação é classificada pelo techlead antes; "codigo" abre a fase 4.
    await LQ6.chamar('classificar_reprovacao', { criterios: [{ id: 'C1', causa: 'codigo', evidencia: 'a tela inicial não chama a rota de versão da api (feature1.txt)' }] })
    await LQ6.chamar('executar_fase', { numero: 4 })
    await LQ6.chamar('julgar_fase', { numero: 4, passou: true, diff_lido: true, veredito: 'node testar.mjs saiu 0; a correção da C1 está em feature4.txt' })
    await LQ6.chamar('entregar_para_qa')
    ok('(F6) a correção volta à QA: rodada 2', LQ6.ativ().estado === 'qa', LQ6.ativ().estado)

    // ---- a abertura da rodada 2 diz o que provar e o que herda (aberturaInlineDaQa, ponte)
    const { promptDeAbertura } = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
    const abertura = promptDeAbertura('qa', undefined, { pasta: LQ6.pastaAtiva(), ferramentas: ['mcp__arquiteta__entregar_veredito_qa', 'mcp__arquiteta__ler_tela_no_codigo'] })
    ok('(F6) a abertura da rodada 2 lista "A PROVAR nesta rodada (2): C1 (falharam na rodada 1)", os "Já provados na rodada 1 (herdam sem reprova…): C2" e os não testáveis (C3)', abertura.includes('A PROVAR nesta rodada (2): C1 (falharam na rodada 1)') && abertura.includes('Já provados na rodada 1 (herdam sem reprova') && abertura.includes('C2.') && abertura.includes('Não testáveis na rodada 1 (herdam o motivo): C3'), abertura.slice(abertura.indexOf('qa.json')))
    ok('(F6) ...e o fecho manda entregar SÓ os que falharam', abertura.includes('prove SÓ C1 (falharam na rodada anterior)') && abertura.includes('herdam a prova da rodada anterior'), abertura.slice(-900))
    ok('(F7) com ler_tela_no_codigo na lista, a abertura da QA troca o "não leia o código" por "use ler_tela_no_codigo (código lido não é prova)"', abertura.includes('use `ler_tela_no_codigo`') && !abertura.includes('não leia o código nem o diff'))
    const aberturaSemLeitura = promptDeAbertura('qa', undefined, { pasta: LQ6.pastaAtiva(), ferramentas: ['mcp__arquiteta__entregar_veredito_qa'] })
    ok('(F7) sem a ferramenta na lista, a abertura segue como antes ("não leia o código nem o diff")', aberturaSemLeitura.includes('não leia o código nem o diff'))

    // ---- recusa: o que falhou na rodada 1 não pode faltar na 2
    LQ6.papel({ papel: 'qa' })
    mkdirSync(join(LQ6.pastaAtiva(), 'provas', 'tela-20261030-100000'), { recursive: true })
    writeFileSync(join(LQ6.pastaAtiva(), 'provas', 'tela-20261030-100000', 'resultado.json'), '{"ok":true}\n', 'utf8')
    const semC1 = await LQ6.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [c2] })
    ok('(F6) rodada 2 sem o C1 (que falhou na 1): recusa "C1 falhou na rodada 1 e não veio: prove-o", com o que a rodada 1 viu; nada gravado', semC1.erro && semC1.texto.includes('C1 falhou na rodada 1 e não veio: prove-o') && semC1.texto.includes('a tela mostra só a versão do web') && semC1.texto.includes('Nada foi gravado') && LQ6.json('qa.json').rodada === 1 && LQ6.ativ().estado === 'qa', semC1.texto)

    // ---- rodada 2 parcial: só o C1; C2 e C3 herdam
    const c1Passou = { id: 'C1', resultado: 'passou', prova: 'provas/tela-20261030-100000', como: 'abrir /inicio: as duas versões aparecem' }
    const parcial = await LQ6.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [c1Passou] })
    ok('(F6) rodada 2 só com C1: aprovada, e a resposta diz o que foi herdado — "Herdados da rodada 1 … C2, C3"; a conta é "2 de 2" (C3 é de código, B1)', !parcial.erro && parcial.texto.includes('aprovou na rodada 2') && parcial.texto.includes('Herdados da rodada 1') && parcial.texto.includes('C2, C3') && parcial.texto.includes('2 de 2'), parcial.texto)
    const q2 = LQ6.json('qa.json')
    ok('(F6) qa.json da rodada 2 tem os 3 critérios, na ordem da SPEC', q2.rodada === 2 && q2.criterios.map((c) => c.id).join() === 'C1,C2,C3', JSON.stringify(q2.criterios.map((c) => c.id)))
    const h2 = q2.criterios.find((c) => c.id === 'C2')
    const h3 = q2.criterios.find((c) => c.id === 'C3')
    ok('(F6) C2 herdado: resultado passou, prova "rodada 1: provas/qa/1" e o mesmo "como"', h2.resultado === 'passou' && h2.prova === 'rodada 1: provas/qa/1' && h2.como === c2.como, JSON.stringify(h2))
    ok('(F6) C3 herdado: nao-testavel-aqui com o mesmo porquê', h3.resultado === 'nao-testavel-aqui' && h3.porque === c3.porque && h3.prova === undefined, JSON.stringify(h3))
    ok('(F6) C1 é o que a rodada 2 entregou, com a prova dela (sem prefixo)', q2.criterios[0].prova === 'provas/tela-20261030-100000', JSON.stringify(q2.criterios[0]))
    ok('(F6) o QA.md mostra a prova herdada com o prefixo; a rodada 1 segue guardada', (LQ6.arquivo('QA.md') ?? '').includes('rodada 1: provas/qa/1') && !!LQ6.arquivo('qa.rodada-1.json'))
    const evq = LQ6.eventos.filter((e) => e.event === 'qa-veredito').at(-1)
    ok('(F6) o evento qa-veredito leva provados 2, total 2 (só tela/API, B1), herdados 2', evq?.provados === 2 && evq.total === 2 && evq.herdados === 2, JSON.stringify(evq))
    const esquema = LQ6.servidor.instance._registeredTools.entregar_veredito_qa.inputSchema?.shape?.criterios?.description ?? ''
    ok('(F6) a descrição do campo "criterios" de entregar_veredito_qa fala em "HERDA" e em "só o que FALHOU"', esquema.includes('HERDA') && esquema.includes('só o que FALHOU'), esquema)

    // ---- função pura: sem rodada anterior, nada muda; o que vem agora vale mais que o da anterior
    const qaMod6 = await import(bundlar('src/main/agentes/ferramentas-qa.ts', 'qa-f6'))
    const lista = [{ id: 'C1', resultado: 'passou', prova: 'provas/x', como: 'a' }]
    ok('(F6) herdarDaRodadaAnterior sem rodada anterior devolve a lista como veio', qaMod6.herdarDaRodadaAnterior(null, lista, ['C1', 'C2']).criterios === lista)
    const anterior = { rodada: 1, em: new Date().toISOString(), veredito: 'reprovado', notas: [], criterios: [{ id: 'C1', resultado: 'falhou', oQueVi: 'x', esperava: 'y' }, { id: 'C2', resultado: 'nao-testavel-aqui', porque: 'sem login' }, { id: 'C3', resultado: 'passou', prova: 'rodada 0: provas/z', como: 'b' }] }
    const h = qaMod6.herdarDaRodadaAnterior(anterior, [{ id: 'c2', resultado: 'passou', prova: 'provas/qa/9', como: 'agora deu' }, { id: 'C1', resultado: 'passou', prova: 'provas/tela-1', como: 'c' }], ['C1', 'C2', 'C3'])
    ok('(F6) o que vem agora vale mais que o da anterior (id sem caixa), e o prefixo "rodada N:" não se repete', h.ok && h.herdados.join() === 'C3' && h.criterios.find((c) => c.id === 'C3').prova === 'rodada 0: provas/z' && h.criterios.map((c) => c.id.toUpperCase()).join() === 'C1,C2,C3', JSON.stringify(h))

    // =================================================================================================================
    // F7: ler_tela_no_codigo
    // =================================================================================================================
    const raizL = LQ6.proj
    mkdirSync(join(raizL, 'src', 'pages', 'os'), { recursive: true })
    mkdirSync(join(raizL, 'node_modules', 'pacote'), { recursive: true })
    mkdirSync(join(raizL, 'vendor'), { recursive: true })
    mkdirSync(join(raizL, 'acessos'), { recursive: true })
    mkdirSync(join(raizL, 'docs', 'sub'), { recursive: true })
    writeFileSync(join(raizL, 'src', 'pages', 'os', 'Nova.vue'), '<template>\n  <form data-testid="form-os">\n    <button data-testid="salvar-os">Salvar OS</button>\n  </form>\n</template>\n', 'utf8')
    writeFileSync(join(raizL, 'src', 'rotas.ts'), "export const rotas = [{ path: '/os/nova', nome: 'Nova OS' }]\n", 'utf8')
    writeFileSync(join(raizL, 'src', 'grande.ts'), Array.from({ length: 800 }, (_, i) => `const linha${i + 1} = 'dado-${i + 1}'`).join('\n') + '\n', 'utf8')
    writeFileSync(join(raizL, 'src', 'imagem.bin'), Buffer.from([0, 1, 2, 3, 0, 0]))
    writeFileSync(join(raizL, 'src', 'AcessosController.php'), '<?php\n// data-testid do módulo de acessos do produto\n', 'utf8')
    writeFileSync(join(raizL, '.env'), `SEGREDO_DO_ENV=${SEGREDO}\n`, 'utf8')
    writeFileSync(join(raizL, 'src', '.env.local'), `DATA_TESTID=${SEGREDO}\n`, 'utf8')
    writeFileSync(join(raizL, 'src', 'chave.pem'), `data-testid ${SEGREDO}\n`, 'utf8')
    writeFileSync(join(raizL, 'node_modules', 'pacote', 'index.js'), "module.exports = 'data-testid-do-pacote'\n", 'utf8')
    writeFileSync(join(raizL, 'vendor', 'x.php'), '<?php // data-testid-do-vendor\n', 'utf8')
    writeFileSync(join(raizL, 'acessos', 'tela.js'), '// data-testid em acessos/\n', 'utf8')
    writeFileSync(join(raizL, 'docs', 'sub', 'nota.md'), '# data-testid na documentação\n', 'utf8')
    writeFileSync(join(raizL, 'rota-solta.php'), "<?php Route::get('/os/nova'); // data-testid\n", 'utf8')
    writeFileSync(join(raizL, '.IA', 'environment', 'segredo.js'), `// data-testid ${SEGREDO}\n`, 'utf8')
    const ler = (args) => LQ6.chamarCompleto('ler_tela_no_codigo', args)

    LQ6.papel({ papel: 'qa' })
    const achou = await ler({ acao: 'buscar', padrao: 'data-testid="salvar' })
    ok('(F7) buscar acha o data-testid como "arquivo:linha: trecho"', !achou.erro && achou.texto.includes('src/pages/os/Nova.vue:3: <button data-testid="salvar-os">Salvar OS</button>'), achou.texto)
    const emTudo = await ler({ acao: 'buscar', padrao: 'data-testid' })
    const limite = await ler({ acao: 'buscar', padrao: 'linha\\d+ =' })
    ok('(F7) a busca no repositório todo acha src/ e o .php solto da raiz, e NÃO acha node_modules, vendor, acessos/, .env, .pem, .IA/environment nem a documentação',
      emTudo.texto.includes('src/pages/os/Nova.vue') && emTudo.texto.includes('rota-solta.php:1') && emTudo.texto.includes('src/AcessosController.php:2') && !/node_modules|vendor|acessos\/tela|\.env|chave\.pem|environment|nota\.md/.test(emTudo.texto) && !emTudo.texto.includes(SEGREDO), emTudo.texto.slice(0, 900))
    ok('(F7) o limite da busca: no máximo 40 ocorrências, com o aviso de refinar', (limite.texto.match(/^[\w./-]+:\d+: /gm) ?? []).length === 40 && limite.texto.includes('há mais de 40 ocorrências'), limite.texto.slice(-300))
    ok('(F7) a resposta cabe em 6 KB (corte com "…")', limite.texto.length <= 6 * 1024 + 200, String(limite.texto.length))
    const regex = await ler({ acao: 'buscar', padrao: "path: '/os/\\w+'", caminho: 'src' })
    ok('(F7) padrão como regex, restrito a uma pasta', !regex.erro && regex.texto.includes('src/rotas.ts:1') && !regex.texto.includes('rota-solta'), regex.texto)
    const invalida = await ler({ acao: 'buscar', padrao: 'salvar(', caminho: 'src/pages' })
    ok('(F7) regex inválida (um "(" solto) vale como texto literal, sem estourar', !invalida.erro, invalida.texto)
    const semPadrao = await ler({ acao: 'buscar' })
    ok('(F7) buscar sem padrao: recusa dizendo o campo', semPadrao.erro && semPadrao.texto.includes('padrao'), semPadrao.texto)

    const lido = await ler({ acao: 'ler', caminho: 'src/pages/os/Nova.vue' })
    ok('(F7) ler devolve o arquivo com número de linha', !lido.erro && lido.texto.includes('3:     <button data-testid="salvar-os">Salvar OS</button>') && lido.texto.includes('linhas 1-5 de 5'), lido.texto)
    const trecho = await ler({ acao: 'ler', caminho: 'src/grande.ts', linhas: '120-123' })
    ok('(F7) ler com "linhas" devolve só o trecho', !trecho.erro && trecho.texto.includes('linhas 120-123 de 800') && trecho.texto.includes('120: const linha120') && trecho.texto.includes('123: const linha123') && !trecho.texto.includes('124: ') && !trecho.texto.includes('119: '), trecho.texto)
    const inteiro = await ler({ acao: 'ler', caminho: 'src/grande.ts' })
    ok('(F7) ler um arquivo grande sem trecho: corta em 6 KB com "…" e diz como pedir o resto', !inteiro.erro && inteiro.texto.length <= 6 * 1024 + 300 && inteiro.texto.includes('…(cortado em 6 KB') && inteiro.texto.includes('"linhas"'), inteiro.texto.slice(-250))
    const mal = await ler({ acao: 'ler', caminho: 'src/grande.ts', linhas: 'abc' })
    ok('(F7) "linhas" torto: recusa mostrando o formato', mal.erro && mal.texto.includes('120-160'), mal.texto)
    const alem = await ler({ acao: 'ler', caminho: 'src/grande.ts', linhas: '9000-9010' })
    ok('(F7) "linhas" além do fim: recusa com o tamanho do arquivo', alem.erro && alem.texto.includes('800'), alem.texto)

    const lista7 = await ler({ acao: 'listar', caminho: 'src' })
    ok('(F7) listar mostra os nomes da pasta (pastas com "/"), sem o que é sensível', !lista7.erro && lista7.texto.includes('pages/') && lista7.texto.includes('rotas.ts') && lista7.texto.includes('grande.ts') && !lista7.texto.includes('.env.local') && !lista7.texto.includes('chave.pem'), lista7.texto)
    const listaRaiz = await ler({ acao: 'listar' })
    ok('(F7) listar a raiz esconde node_modules, vendor, acessos/ e o .env; mostra src/ e o .php solto', !listaRaiz.erro && listaRaiz.texto.includes('src/') && listaRaiz.texto.includes('rota-solta.php') && !/node_modules|vendor|acessos|\.env|CLAUDE|README/.test(listaRaiz.texto), listaRaiz.texto)

    // as recusas, com o motivo
    const env = await ler({ acao: 'ler', caminho: '.env' })
    ok('(F7) ler .env: recusa citando segredo; o conteúdo nunca aparece', env.erro && env.texto.includes('.env') && !env.texto.includes(SEGREDO), env.texto)
    const envLocal = await ler({ acao: 'ler', caminho: 'src/.env.local' })
    ok('(F7) .env.local dentro de src/ também', envLocal.erro && !envLocal.texto.includes(SEGREDO), envLocal.texto)
    const ambiente = await ler({ acao: 'ler', caminho: 'docs/.IA/environment/ambientes.json' })
    ok('(F7) docs/.IA/environment/ recusa (mesmo sem o arquivo existir: a regra vem antes)', ambiente.erro && ambiente.texto.includes('environment'), ambiente.texto)
    const ambienteReal = await ler({ acao: 'ler', caminho: '.IA/environment/segredo.js' })
    ok('(F7) .IA/environment/ (o que o laboratório tem) recusa, mesmo sendo .js', ambienteReal.erro && !ambienteReal.texto.includes(SEGREDO), ambienteReal.texto)
    const buscaNoAmbiente = await ler({ acao: 'buscar', padrao: 'data-testid', caminho: '.IA/environment' })
    ok('(F7) buscar dentro de .IA/environment também recusa', buscaNoAmbiente.erro, buscaNoAmbiente.texto)
    const acessos = await ler({ acao: 'ler', caminho: 'acessos/tela.js' })
    ok('(F7) pasta acessos/ recusa', acessos.erro && acessos.texto.includes('acessos'), acessos.texto)
    const pem = await ler({ acao: 'ler', caminho: 'src/chave.pem' })
    ok('(F7) .pem recusa', pem.erro && !pem.texto.includes(SEGREDO), pem.texto)
    const git7 = await ler({ acao: 'listar', caminho: '.git' })
    ok('(F7) .git/ recusa', git7.erro && git7.texto.includes('.git'), git7.texto)
    const nm = await ler({ acao: 'ler', caminho: 'node_modules/pacote/index.js' })
    const vd = await ler({ acao: 'buscar', padrao: 'x', caminho: 'vendor' })
    ok('(F7) node_modules/ e vendor/ recusam', nm.erro && vd.erro, nm.texto + vd.texto)
    const doc = await ler({ acao: 'ler', caminho: 'docs/sub/nota.md' })
    ok('(F7) arquivo que não é de tela nem de rota (documentação .md fora das pastas de interface) recusa', doc.erro && doc.texto.includes('não é arquivo de tela'), doc.texto)
    const bin = await ler({ acao: 'ler', caminho: 'src/imagem.bin' })
    ok('(F7) binário recusa', bin.erro && bin.texto.includes('binário'), bin.texto)
    const sobe = await ler({ acao: 'ler', caminho: '../fora.ts' })
    const absoluto = await ler({ acao: 'ler', caminho: join(LQ6.base, 'acessos', 'lab-agentes', 'segredos.env') })
    ok('(F7) ".." e caminho absoluto recusam; o segredos.env do projeto nunca é lido', sobe.erro && absoluto.erro && !absoluto.texto.includes(SEGREDO), sobe.texto + absoluto.texto)
    const inexistente = await ler({ acao: 'ler', caminho: 'src/nao-existe.ts' })
    ok('(F7) arquivo inexistente: recusa e manda usar listar', inexistente.erro && inexistente.texto.includes('listar'), inexistente.texto)
    const semCaminho = await ler({ acao: 'ler' })
    ok('(F7) ler sem caminho recusa', semCaminho.erro && semCaminho.texto.includes('caminho'), semCaminho.texto)
    const pastaComoArquivo = await ler({ acao: 'ler', caminho: 'src/pages' })
    ok('(F7) ler uma pasta recusa mandando usar listar', pastaComoArquivo.erro && pastaComoArquivo.texto.includes('listar'), pastaComoArquivo.texto)
    const repoEmUnico = await ler({ acao: 'listar', repositorio: 'api' })
    ok('(F7) projeto de uma pasta só: "repositorio" é recusado', repoEmUnico.erro && repoEmUnico.texto.includes('uma pasta só'), repoEmUnico.texto)

    const evl = LQ6.eventos.filter((e) => e.event === 'leitura-da-qa')
    ok('(F7) o evento leitura-da-qa leva acao, repositorio, caminho e padrao — nunca o conteúdo', evl.length >= 5 && evl[0].acao === 'buscar' && evl[0].padrao === 'data-testid="salvar' && !JSON.stringify(evl).includes('Salvar OS') && !JSON.stringify(evl).includes(SEGREDO), JSON.stringify(evl.slice(0, 2)))
    ok('(F7) as recusas não emitem leitura-da-qa (só leitura que aconteceu)', !evl.some((e) => ['.env', 'src/.env.local', 'acessos/tela.js'].includes(e.caminho)))

    LQ6.papel({ papel: 'techlead' })
    const deOutro = await ler({ acao: 'listar' })
    ok('(F7) a ferramenta é só da QA: o techlead é recusado por dentro', deOutro.erro && deOutro.texto.includes('só da QA'), deOutro.texto)
    const ferramenta = LQ6.servidor.instance._registeredTools.ler_tela_no_codigo
    ok('(F7) a descrição: achar seletor, rota, data-testid e texto — "NUNCA para julgar", código lido não é prova, sem .env/environment', ferramenta.description.includes('data-testid') && ferramenta.description.includes('NUNCA para julgar') && ferramenta.description.includes('Código lido não é prova') && ferramenta.description.includes('.env') && ferramenta.description.includes('docs/.IA/environment'), ferramenta.description)

    // ---- projeto com vários repositórios: o nome é obrigatório e cada um lê a própria pasta
    const multi = mkdtempSync(join(tmpdir(), 'mikoshi-ler-tela-'))
    try {
      mkdirSync(join(multi, 'api', 'routes'), { recursive: true })
      mkdirSync(join(multi, 'web', 'src'), { recursive: true })
      writeFileSync(join(multi, 'api', 'routes', 'os.php'), "<?php Route::post('/api/v1/os');\n", 'utf8')
      writeFileSync(join(multi, 'web', 'src', 'Nova.vue'), '<button data-testid="salvar">Salvar</button>\n', 'utf8')
      const eventos7 = []
      const ctx = { papelAtual: () => ({ papel: 'qa' }), emitir: (e) => eventos7.push(e), pastaDoProjeto: multi, home: LQ6.base, apelido: 'lab-agentes', repositorios: [{ nome: 'api', pasta: join(multi, 'api') }, { nome: 'web', pasta: join(multi, 'web'), somenteLeitura: true }] }
      // 08/11: sem "repositorio", vale o único com "web" no nome — a QA lê tela (antes era recusa, três vezes na 6.4 da REIN).
      const semNome = qaMod6.lerTelaNoCodigo(ctx, { acao: 'buscar', padrao: 'data-testid' })
      ok('(F7) vários repositórios: sem "repositorio" lê o repositório web', semNome.ok && semNome.texto.includes('src/Nova.vue:1') && semNome.texto.includes('em web:'), semNome.texto)
      eventos7.length = 0
      const naoExiste = qaMod6.lerTelaNoCodigo(ctx, { acao: 'listar', repositorio: 'mobile' })
      ok('(F7) ...repositório que não existe recusa com os que existem', !naoExiste.ok && naoExiste.texto.includes('api, web'), naoExiste.texto)
      const daApi = qaMod6.lerTelaNoCodigo(ctx, { acao: 'buscar', padrao: 'Route', repositorio: 'api' })
      const daWeb = qaMod6.lerTelaNoCodigo(ctx, { acao: 'buscar', padrao: 'data-testid', repositorio: 'web' })
      ok('(F7) ...cada repositório lê a própria pasta, e a resposta e o evento levam o nome', daApi.ok && daApi.texto.includes('routes/os.php:1') && daApi.texto.includes('em api:') && daWeb.ok && daWeb.texto.includes('src/Nova.vue:1') && !daWeb.texto.includes('os.php') && eventos7[0].repositorio === 'api' && eventos7[1].repositorio === 'web', daApi.texto + daWeb.texto + JSON.stringify(eventos7))
      const cruzado = qaMod6.lerTelaNoCodigo(ctx, { acao: 'ler', repositorio: 'web', caminho: '../api/routes/os.php' })
      ok('(F7) ...e não sai de um repositório para o outro por ".."', !cruzado.ok, cruzado.texto)
    } finally {
      rmSync(multi, { recursive: true, force: true })
    }
  } finally {
    LQ6.limpar()
  }
}

// =====================================================================================================================
// FRENTE C do lote "avaliação dos agentes" (30/10/2026, tarde) — docs/AVALIACAO-AGENTES.md §4. Os itens C1 a C8, provados a seco:
//  C3 teste que não iniciou (exit 127 em < 1 s) não é ok; C5 dieta do pacote; C7 a história é do historiador; C6 "md5 conferido" sem prova;
//  C4 a PO com a tela na mão; C8 massa de teste conferida; C1/C2 review sem suíte não libera e a fase de medição destrava.
// =====================================================================================================================
{
  console.log('\n(C3/C5/C7/C6) Frente C: teste que não rodou, dieta do pacote, história do historiador, conferência sem prova')
  const LC = await laboratorio()
  try {
    const PROVAS_DE_CODIGO = [{ id: 'C1', provaPor: 'codigo' }, { id: 'C2', provaPor: 'codigo' }, { id: 'C3', provaPor: 'codigo' }]
    LC.papel({ papel: 'po' })
    await LC.chamar('iniciar_atividade', { titulo: 'Teste que não roda', objetivo: 'mostrar a versão do web e da api', tipo: 'desenvolvimento', porte: 'medio' })
    await LC.chamar('registrar_atividade', { secao: 'SPEC', texto: SPEC })
    // (C7) a história é do historiador
    const historia = await LC.chamarCompleto('registrar_atividade', { secao: 'História da atividade', texto: 'A atividade começou e terminou bem.' })
    ok('(C7) registrar_atividade com "História da atividade" é RECUSADO citando o historiador e o que registrar em vez', historia.erro && historia.texto.includes('historiador') && historia.texto.includes('Decisão') && !(LC.arquivo('historico.md') ?? '').includes('A atividade começou'), historia.texto)
    const historiaMin = await LC.chamarCompleto('registrar_atividade', { secao: 'historia da atividade', texto: 'sem acento também' })
    ok('(C7) ...o nome sem acento/maiúscula cai na mesma recusa', historiaMin.erro && historiaMin.texto.includes('historiador'), historiaMin.texto)
    ok('(C7) a descrição de registrar_atividade diz que a seção é recusada (historiador) e a de concluir_atividade também', LC.servidor.instance._registeredTools.registrar_atividade.description.includes('é RECUSADA') && LC.servidor.instance._registeredTools.concluir_atividade.description.includes('HISTORIADOR'), '')
    await LC.chamar('aprovar_spec', { ...SPEC_OK, criterios_prova: PROVAS_DE_CODIGO })
    ok('(setup) SPEC só de código aprovada sem olhar a experiência (C4 não se aplica)', LC.ativ().estado === 'plano', LC.ativ().estado)
    LC.papel({ papel: 'arquiteta', momento: 'plano' })
    await LC.chamar('definir_fases', { fases: [fase(1, { atende: ['C1'], comoProvar: undefined }), fase(2, { atende: ['C2'], depende: [], comoProvar: undefined })], ...PLANO_BASE })
    const aprovadoC = await LC.chamar('aprovar_plano', { resumo: 'Duas fases, dois arquivos.', decisoes: 'nada' })
    ok('(setup) plano de duas fases aprovado (sem QA: tudo código)', aprovadoC.includes('O Jean aprovou') && LC.ativ().estado === 'executando' && LC.ativ().qa?.exigida === false, aprovadoC)

    // (C3) o testar.mjs passa a sair 127 em menos de 1 s: o teste da fase NÃO inicia.
    const testarOriginal = readFileSync(join(LC.proj, 'testar.mjs'), 'utf8')
    writeFileSync(join(LC.proj, 'testar.mjs'), 'console.log("ok")\nprocess.exit(127)\n', 'utf8')
    LC.papel({ papel: 'techlead' })
    const f1c = await LC.chamar('executar_fase', { numero: 1 })
    const v1 = () => LC.ativ().fases.find((f) => f.numero === 1)
    ok('(C3) executar_fase com o teste saindo 127: a resposta diz "O TESTE NÃO RODOU", cita exit 255/127 e manda teste_nao_rodou_porque / pedir_triagem', f1c.includes('O TESTE NÃO RODOU') && f1c.includes('saiu 127') && f1c.includes('teste_nao_rodou_porque') && f1c.includes('pedir_triagem'), f1c.slice(0, 1500))
    ok('(C3) a fase guarda testeDaFase { comando, codigo 127, ms, saida, semTeste: true } — e NÃO inventa verificacao (sem comandosDeVerificacao ela continua ausente)', v1().testeDaFase?.semTeste === true && v1().testeDaFase?.codigo === 127 && typeof v1().testeDaFase?.ms === 'number' && (v1().testeDaFase?.comando ?? '').includes('testar.mjs') && v1().verificacao === undefined, JSON.stringify(v1().testeDaFase))
    ok('(C3) o evento teste-da-fase leva semTeste: true', LC.eventos.some((e) => e.event === 'teste-da-fase' && e.numero === 1 && e.semTeste === true), JSON.stringify(LC.eventos.filter((e) => e.event === 'teste-da-fase')))
    const semMotivo = await LC.chamarCompleto('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 127; feature1.txt criado' })
    ok('(C3) julgar_fase passou:true sem teste_nao_rodou_porque: RECUSA dizendo que o teste não iniciou, o campo e o pedir_triagem para ambiente', semMotivo.erro && semMotivo.texto.includes('NÃO rodou') && semMotivo.texto.includes('teste_nao_rodou_porque') && semMotivo.texto.includes('pedir_triagem') && v1().estado === 'em-curso', semMotivo.texto)
    const motivoLongo = await LC.chamarCompleto('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 127; feature1.txt criado', teste_nao_rodou_porque: 'x'.repeat(400) })
    ok('(C3) ...teste_nao_rodou_porque acima de 300 é recusado pelo teto (TETOS_DOS_AGENTES.testeNaoRodouPorque)', motivoLongo.erro && motivoLongo.texto.includes('300') && descricoes.TETOS_DOS_AGENTES.testeNaoRodouPorque === 300, motivoLongo.texto)
    const reprovar = await LC.chamarCompleto('julgar_fase', { numero: 1, passou: false, veredito: 'o teste não iniciou (exit 127): reprovo para rodar de novo' })
    ok('(C3) passou:false continua livre (a fase volta a pendente, tentativa 2)', !reprovar.erro && v1().estado === 'pendente' && v1().tentativa === 2, reprovar.texto)
    const f1c2 = await LC.chamar('executar_fase', { numero: 1 })
    ok('(C3) a tentativa 2 mede de novo (semTeste de novo: o testar.mjs ainda sai 127)', f1c2.includes('O TESTE NÃO RODOU') && v1().testeDaFase?.semTeste === true, f1c2.slice(0, 600))
    const comMotivo = await LC.chamarCompleto('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 127 (não iniciou); feature1.txt criado', teste_nao_rodou_porque: 'o node desta máquina sai 127 no testar.mjs; conferi feature1.txt com cat e o conteúdo é o da fase' })
    ok('(C3) com teste_nao_rodou_porque a aprovação entra, e a evidência da fase leva o motivo', !comMotivo.erro && v1().estado === 'ok' && (v1().evidencia ?? '').includes('[teste não rodou: o node desta máquina'), comMotivo.texto)
    writeFileSync(join(LC.proj, 'testar.mjs'), testarOriginal, 'utf8')
    ok('(C3) a descrição de julgar_fase explica "teste que não iniciou" e o campo', LC.servidor.instance._registeredTools.julgar_fase.description.includes('TESTE QUE NÃO INICIOU') && LC.servidor.instance._registeredTools.julgar_fase.description.includes('teste_nao_rodou_porque'), '')

    // (C5) a dieta: a fase 2 com o teste normal — a resposta é um resumo com caminhos, não um despejo.
    const f2c = await LC.chamar('executar_fase', { numero: 2 })
    const v2 = () => LC.ativ().fases.find((f) => f.numero === 2)
    ok('(C5) o teste normal (saiu 0) NÃO é semTeste, e testeDaFase grava o código 0', v2().testeDaFase?.semTeste === undefined && v2().testeDaFase?.codigo === 0, JSON.stringify(v2().testeDaFase))
    ok('(C5) o pacote da fase traz tentativa, teste decidido, arquivos com +/−, os caminhos do diff e do relato, e o diff inline (coube no teto)', f2c.includes('Pacote da fase 2') && f2c.includes('tentativa 1') && f2c.includes('teste decidido: testar.mjs') && /`feature2\.txt` \(\+1 −0\)/.test(f2c) && f2c.includes('fases/fase-2.diff') && f2c.includes('fases/fase-2.resumo.md') && f2c.includes('**Diff desta fase**') && f2c.includes('diff_lido: true'), f2c.slice(-1200))
    ok('(C5) a resposta de executar_fase cabe folgada (menos de 4 mil caracteres neste laboratório)', f2c.length < 4000, String(f2c.length))
    // Os puros: o relato longo volta resumido com o caminho; o diff grande não vai inline e o pacote manda ler com Read.
    const relatoLongo = techleadMod.resumirRelatoDoDev('linha do relato do dev. '.repeat(400), 7)
    ok('(C5) resumirRelatoDoDev: relato de 9.600 caracteres volta com menos de 1.800, cabeça e cauda, e cita fases/fase-7.resumo.md', relatoLongo.length < 1800 && relatoLongo.startsWith('linha do relato') && relatoLongo.endsWith('linha do relato do dev.') && relatoLongo.includes('fases/fase-7.resumo.md') && /959\d caracteres/.test(relatoLongo), String(relatoLongo.length))
    ok('(C5) resumirRelatoDoDev: relato curto volta como veio', techleadMod.resumirRelatoDoDev('curto', 1) === 'curto')
    const pastaC5 = mkdtempSync(join(tmpdir(), 'mikoshi-c5-'))
    try {
      const linhas = Array.from({ length: 300 }, (_, i) => `+linha nova ${i} ${'x'.repeat(20)}`).join('\n')
      const diffGrande = `diff --git a/src/grande.ts b/src/grande.ts\nnew file mode 100644\n--- /dev/null\n+++ b/src/grande.ts\n@@ -0,0 +1,300 @@\n${linhas}\n`
      const pacote = techleadMod.gravarPacoteDaFase({ pasta: pastaC5 }, { numero: 3, tentativa: 2, medicao: false }, diffGrande, 'relato', {})
      ok('(C5) gravarPacoteDaFase com diff de ' + diffGrande.length + ' caracteres: NÃO vai inline, diz o teto, manda ler com ler_diff_da_fase (09/11: o techlead não tem Read), grava o delta e lista +300 −0', pacote.gravou && !pacote.texto.includes('```diff') && pacote.texto.includes('NÃO veio inline') && pacote.texto.includes(`acima do teto de ${descricoes.TETOS_DOS_AGENTES.diffInlineNoPacote}`) && pacote.texto.includes('ler_diff_da_fase') && !pacote.texto.includes('com Read') && pacote.texto.includes('`src/grande.ts` (+300 −0)') && pacote.texto.includes('tentativa 2'), pacote.texto.slice(0, 800))
      ok('(C5) ...o texto do pacote cabe em 1.500 caracteres mesmo com o diff grande; o diff inteiro está no arquivo', pacote.texto.length < 1500 && readFileSync(join(pastaC5, 'fases', 'fase-3.diff'), 'utf8').includes('linha nova 299'), String(pacote.texto.length))
      const menor = techleadMod.gravarPacoteDaFase({ pasta: pastaC5 }, { numero: 4, tentativa: 1 }, diffGrande, 'relato', { anterior: '', tetoDoDiffInline: 20000 })
      ok('(C5) ...com teto maior passado por opção, o mesmo diff vai inline (o teto é parâmetro: o conjunto encolhe por fase)', menor.texto.includes('```diff') && menor.texto.includes('linha nova 299'), String(menor.texto.length))
    } finally {
      rmSync(pastaC5, { recursive: true, force: true })
    }
    ok('(C5) os tetos moram em TETOS_DOS_AGENTES (3000 inline, 1500 relato, 1500 saída do teste, 12000 a resposta do conjunto) e a descrição de executar_fase(s) os cita', descricoes.TETOS_DOS_AGENTES.diffInlineNoPacote === 3000 && descricoes.TETOS_DOS_AGENTES.relatoDoDevNoPacote === 1500 && descricoes.TETOS_DOS_AGENTES.saidaDoTesteNoPacote === 1500 && descricoes.TETOS_DOS_AGENTES.respostaDeExecutarFases === 12000 && LC.servidor.instance._registeredTools.executar_fase.description.includes('DIETA DE CONTEXTO') && LC.servidor.instance._registeredTools.executar_fases.description.includes('RESUMIDO'), '')
    ok('(C5) a linha de tetos do techlead cita teste_nao_rodou_porque', descricoes.linhaDosTetosDeTexto('techlead').includes('teste_nao_rodou_porque 300'), descricoes.linhaDosTetosDeTexto('techlead'))

    // (C6) "md5 conferido" sem prova: concluir_atividade recusa ANTES das outras réguas (a atividade nem está no fechamento).
    await LC.chamar('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature2.txt criado' })
    LC.papel({ papel: 'arquiteta', momento: 'fechamento' })
    // Com `agente` gravado (como a ponte faz), concluir de "executando" é recusado pelas réguas de sempre — o que interessa aqui é a régua da prova vir ANTES.
    LC.gravarAtividade((a) => { a.agente = 'arquiteta' })
    const semProva = await LC.chamarCompleto('concluir_atividade', { resultado: 'Publicado em homologação; o md5 da pasta app foi conferido nos dois lados.', consolidacao: 'nada a commitar neste teste', nao_confirmado: 'nada' })
    ok('(C6) concluir_atividade que afirma "md5 … conferido" sem fase de ambiente "igual nos dois lados" nem provas/publicacao-*: RECUSA dizendo o campo, o trecho e o que fazer', semProva.erro && semProva.texto.includes('"resultado"') && semProva.texto.includes('md5 da pasta app foi conferido') && semProva.texto.includes('igual nos dois lados') && semProva.texto.includes('não conferido'), semProva.texto)
    const negado = await LC.chamarCompleto('concluir_atividade', { resultado: 'Publicado em homologação; o md5 NÃO foi conferido (sem acesso ao servidor).', consolidacao: 'nada a commitar neste teste', nao_confirmado: 'o md5 não foi conferido' })
    ok('(C6) ...dizer "md5 NÃO foi conferido" passa por esta régua (cai nas réguas de sempre: a atividade ainda não está no fechamento)', negado.erro && !negado.texto.includes('afirma conferência'), negado.texto)
    mkdirSync(join(LC.pastaAtiva(), 'provas', 'publicacao-2026-10-30T12-00-00'), { recursive: true })
    const comProva = await LC.chamarCompleto('concluir_atividade', { resultado: 'Publicado em homologação; o md5 da pasta app foi conferido nos dois lados.', consolidacao: 'nada a commitar neste teste', nao_confirmado: 'nada' })
    ok('(C6) ...com provas/publicacao-* na atividade, a afirmação passa por esta régua', comProva.erro && !comProva.texto.includes('afirma conferência'), comProva.texto)
    // Os puros, com os quatro jeitos de dizer.
    ok('(C6) recusaDeConferenciaSemProva (puro): "impressão digital conferida", "hash bate", "checksum validado" recusam; "não conferido"/"sem conferir" e texto sem o termo passam',
      ['a impressão digital foi conferida', 'o hash bate nos dois lados', 'checksum validado contra o clone'].every((t) => fechamento.recusaDeConferenciaSemProva({ resultado: t }, { pasta: join(LC.base, 'nao-existe'), fases: [] }) !== null) &&
        ['md5 não conferido', 'publicado sem conferir o md5', 'a tela abre e mostra a versão'].every((t) => fechamento.recusaDeConferenciaSemProva({ resultado: t }, { pasta: join(LC.base, 'nao-existe'), fases: [] }) === null) &&
        fechamento.recusaDeConferenciaSemProva({ resultado: 'md5 conferido' }, { pasta: join(LC.base, 'nao-existe'), fases: [{ tipo: 'ambiente', evidencia: 'enviado: impressão digital abc, igual nos dois lados' }] }) === null)
  } finally {
    LC.limpar()
  }
}

{
  console.log('\n(C4/C8) Frente C: a PO com a tela na mão; a massa de teste conferida no plano')
  const LX = await laboratorio()
  try {
    LX.papel({ papel: 'po' })
    // Com `ambiente` declarado: é onde a massa mora, e é por lá que a régua da massa (C8) vale.
    await LX.chamar('iniciar_atividade', { titulo: 'Massa conferida', objetivo: 'mostrar a versão do web e da api na tela inicial', tipo: 'desenvolvimento', porte: 'medio', ambiente: 'homologacao' })
    await LX.chamar('registrar_atividade', { secao: 'SPEC', texto: SPEC })
    const PROVAS_X = [{ id: 'C1', provaPor: 'tela' }, { id: 'C2', provaPor: 'api' }, { id: 'C3', provaPor: 'codigo' }]
    const semOlhar = await LX.chamarCompleto('aprovar_spec', { ...SPEC_OK, criterios_prova: PROVAS_X })
    ok('(C4) aprovar_spec (PO) com critério de tela/API e nenhum ver_tela/chamar_api: RECUSA citando C1, C2, a URL da ficha para ver_tela e o GET da API do ambiente — sem acordar o Jean', semOlhar.erro && semOlhar.texto.includes('C1, C2') && semOlhar.texto.includes('ver_tela em `https://127.0.0.1:') && semOlhar.texto.includes(`chamar_api GET em \`http://127.0.0.1:${LX.api2.porta}/\``) && semOlhar.texto.includes('Nada foi enviado ao Jean') && LX.perguntas.length === 0, semOlhar.texto)
    const getFora = await LX.chamarCompleto('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${LX.apiFora.porta}/versao` })
    ok('(C4) um chamar_api que FALHA (host fora da ficha) não conta como olhada', getFora.erro && !LX.ativ().experienciaOlhada, JSON.stringify(LX.ativ().experienciaOlhada))
    const getOk = await LX.chamarCompleto('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${LX.api.porta}/versao` })
    ok('(C4) chamar_api GET que deu certo grava experienciaOlhada.chamarApi = 1', !getOk.erro && LX.ativ().experienciaOlhada?.chamarApi === 1 && (LX.ativ().experienciaOlhada?.verTela ?? 0) === 0, JSON.stringify(LX.ativ().experienciaOlhada))
    const aprovadaX = await LX.chamarCompleto('aprovar_spec', { ...SPEC_OK, criterios_prova: PROVAS_X })
    ok('(C4) ...e aprovar_spec passa a aceitar (o Jean foi perguntado uma vez)', !aprovadaX.erro && LX.perguntas.length === 1 && LX.ativ().estado === 'plano', aprovadaX.texto)
    ok('(C4) a descrição de aprovar_spec traz a trava (6) da tela na mão', LX.servidor.instance._registeredTools.aprovar_spec.description.includes('A TELA NA MÃO'), '')

    // (C8) massa de teste no comoProvar
    LX.papel({ papel: 'arquiteta', momento: 'plano' })
    const planoX = (comoProvar2) => ({ fases: [fase(1, { atende: ['C2'], comoProvar: 'GET na rota de versão devolve 200 com os campos web e api' }), fase(2, { atende: ['C1'], depende: [1], comoProvar: comoProvar2 })], ...PLANO_BASE })
    const porTipo = await LX.chamarCompleto('definir_fases', planoX('abrir /os e escolher na lista uma OS do C7 com pendência; ver "Pendência no Ctrl-e" na doca'))
    ok('(C8) comoProvar que descreve a massa pelo TIPO passa sem consulta ao ambiente', !porTipo.erro && LX.ativ().fases.length === 2, porTipo.texto.slice(0, 400))
    const comId = await LX.chamarCompleto('definir_fases', planoX('abrir /os?id=17 e ver "Pendência no Ctrl-e" na doca'))
    ok('(C8) comoProvar com "/os?id=17" sem nenhum consultar_ambiente na atividade: RECUSA citando a fase, o trecho, consultar_ambiente e "pelo tipo"', comId.erro && comId.texto.includes('fase 2') && comId.texto.includes('id=17') && comId.texto.includes('consultar_ambiente') && comId.texto.includes('pelo TIPO') && comId.texto.includes('nada foi gravado'), comId.texto)
    const comOs = await LX.chamarCompleto('definir_fases', planoX('entrar como admin, abrir a OS 17 pela lista e ver a doca'))
    ok('(C8) ..."a OS 17" também é registro concreto', comOs.erro && comOs.texto.includes('OS 17'), comOs.texto)
    ok('(C8) registroConcretoNoComoProvar (puro): "cliente 15493", "pedido 9", "id 123" e "?os=1016" casam; "página 2", "status 200", "C7", "6.6.0" e "uma OS da lista" não',
      ['o cliente 15493 tem pendência', 'o pedido 9 aparece', 'use o id 123', 'abra /os?os=1016'].every((t) => triagemMod.registroConcretoNoComoProvar(t) !== null) && ['vá à página 2', 'a API responde status 200', 'o C7 abre em cdn', 'a versão 6.6.0 no rodapé', 'uma OS da lista com pendência'].every((t) => triagemMod.registroConcretoNoComoProvar(t) === null))
    // Uma consulta que NÃO chegou ao servidor (recusada/erro) não conta; uma que chegou, conta.
    mkdirSync(join(LX.pastaAtiva(), 'observacoes'), { recursive: true })
    writeFileSync(join(LX.pastaAtiva(), 'observacoes', 'consultas-ao-ambiente.md'), '\n## 2026-10-30T12:00:00.000Z · homologacao · sql (recusada ou com erro)\n\n```\nSELECT 1\n```\n\n```\nrecusado\n```\n', 'utf8')
    const soRecusada = await LX.chamarCompleto('definir_fases', planoX('abrir /os?id=17 e ver "Pendência no Ctrl-e" na doca'))
    ok('(C8) uma consulta recusada/com erro não vale como conferência: continua recusado', soRecusada.erro && soRecusada.texto.includes('consultar_ambiente'), soRecusada.texto.slice(0, 300))
    writeFileSync(join(LX.pastaAtiva(), 'observacoes', 'consultas-ao-ambiente.md'), '\n## 2026-10-30T12:01:00.000Z · homologacao · sql\n\n```\nSELECT idos, temp_osn FROM cabmov_osn WHERE idos = 17 LIMIT 1\n```\n\n```\n17 | 31\n```\n', { flag: 'a' })
    const conferida = await LX.chamarCompleto('definir_fases', planoX('abrir /os?id=17 (conferido: temp_osn 31) e ver "Pendência no Ctrl-e" na doca'))
    ok('(C8) com um consultar_ambiente que chegou ao servidor, o comoProvar com o registro passa', !conferida.erro && LX.ativ().estado === 'aguardando-ok', conferida.texto.slice(0, 400))
    ok('(C8) a descrição de definir_fases traz a regra da massa conferida', LX.servidor.instance._registeredTools.definir_fases.description.includes('MASSA DE TESTE CONFERIDA'), '')
  } finally {
    LX.limpar()
  }
}

{
  console.log('\n(C1/C2) Frente C: review sem suíte não libera; a fase de medição destrava')
  const LS = await laboratorio()
  try {
    // Os puros da linha "Suíte: …"
    const s = fechamento.suiteDoVeredito
    ok('(C1) suiteDoVeredito (puro): "Suíte: rodada (1302 testes, 1 vermelho, php artisan test)" → rodada, com o texto', s('- [nit] x\nSuíte: rodada (1302 testes, 1 vermelho, php artisan test)').estado === 'rodada' && s('Suíte: rodada (1302 testes, 1 vermelho, php artisan test)').texto.includes('1302 testes'), JSON.stringify(s('Suíte: rodada (1302 testes, 1 vermelho, php artisan test)')))
    ok('(C1) ..."**Suíte:** não rodada (docker recusado)" em negrito → nao-rodada; a ÚLTIMA linha vale', s('**Suíte:** não rodada (docker recusado)').estado === 'nao-rodada' && s('Suíte: não rodada (x)\n…\nSuíte: rodada (10 testes, 0 vermelhos, npm test)').estado === 'rodada', JSON.stringify(s('**Suíte:** não rodada (docker recusado)')))
    ok('(C1) ...sem a linha, a frase "não consegui rodar a suíte PHP" vale como não rodada; sem nada → nao-declarada', s('Como olhei: git diff. Não consegui rodar a suíte PHP: docker recusado pelo envelope.').estado === 'nao-rodada' && s('- [nit] x\nComo olhei: git diff.').estado === 'nao-declarada')
    // liberarPublicacao (puro, com um serviço de mentira): sem medição recusa; com medição pendente libera.
    const base = { fases: [], achadosDoFinal: [], suiteDoReview: { estado: 'nao-rodada', texto: 'não rodada (docker recusado)', em: '2026-10-30T12:00:00.000Z' } }
    const ctxDe = (a) => ({ atividades: { obterAtiva: () => a, liberarPublicacao: () => ({ ok: true, mensagem: 'liberada' }), achadosDoFinalEmAberto: () => [] } })
    const presa = fechamento.liberarPublicacao(ctxDe(base))
    ok('(C1) liberarPublicacao com "Suíte: não rodada" e nenhuma fase de medição: RECUSA mandando acrescentar_fase medicao: true', !presa.ok && presa.texto.includes('NÃO rodou a suíte') && presa.texto.includes('medicao: true'), presa.texto)
    const comPendente = fechamento.liberarPublicacao(ctxDe({ ...base, fases: [{ numero: 5, nome: 'Medir a suíte', estado: 'pendente', medicao: true, acrescentadaEm: '2026-10-30T12:05:00.000Z' }] }))
    ok('(C1) ...com uma fase de medição PENDENTE no plano, libera (o techlead a roda antes de publicar)', comPendente.ok, comPendente.texto)
    const naoDeclarada = fechamento.liberarPublicacao(ctxDe({ ...base, suiteDoReview: { estado: 'nao-declarada', texto: '', em: '' } }))
    ok('(C1) ..."não declarada" libera com aviso', naoDeclarada.ok && naoDeclarada.texto.includes('não declarada'), naoDeclarada.texto)
    ok('(C1) suiteDoReviewPendente(…, "ok"): a medição pendente não basta para consolidar; a ok com teste 0 basta; a ok com teste 1 não',
      fechamento.suiteDoReviewPendente({ ...base, fases: [{ numero: 5, estado: 'pendente', medicao: true }] }, 'ok') !== null &&
        fechamento.suiteDoReviewPendente({ ...base, fases: [{ numero: 5, estado: 'ok', medicao: true, testeDaFase: { comando: 'php artisan test', codigo: 0, ms: 90000 } }] }, 'ok') === null &&
        (fechamento.suiteDoReviewPendente({ ...base, fases: [{ numero: 5, estado: 'ok', medicao: true, testeDaFase: { comando: 'php artisan test', codigo: 1, ms: 90000 } }] }, 'ok') ?? '').includes('não saiu 0'))
    // 01/11 (REIN, GET /clientes/{cod} no Ctrle): repositório sem comando de teste, e a pendência "suíte" que o próprio texto oferece.
    ok('(01/11) suiteDoReviewPendente: repositório sem suíte (repositorioSemSuite) não trava nem liberar nem consolidar',
      fechamento.suiteDoReviewPendente(base, 'ok', undefined, { repositorioSemSuite: true }) === null && fechamento.suiteDoReviewPendente(base, 'pendente-ou-ok', undefined, { repositorioSemSuite: true }) === null)
    const comPendenciaDaSuite = { ...base, pendencias: [{ id: 'p-1', titulo: 'Suíte: o Ctrle não tem suíte de testes', motivo: 'PHP legado', nivel: 'endurece' }] }
    ok('(01/11) ...a pendência com "suíte" no título libera (era a saída prometida e não honrada); outra pendência não',
      fechamento.suiteDoReviewPendente(comPendenciaDaSuite, 'ok') === null && fechamento.suiteDoReviewPendente({ ...base, pendencias: [{ id: 'p-2', titulo: 'endereço exterior', motivo: 'sem massa' }] }, 'ok') !== null)
    const semSuiteNoCtx = fechamento.liberarPublicacao({ ...ctxDe(base), repositorioSemSuite: () => true })
    ok('(01/11) liberarPublicacao com o contexto dizendo "repositório sem suíte": libera', semSuiteNoCtx.ok, semSuiteNoCtx.texto)
    ok('(01/11) ...o texto da recusa diz que a pendência libera a trava', (fechamento.suiteDoReviewPendente(base, 'ok') ?? '').includes('isso libera esta trava'))

    // O fluxo inteiro, a seco: plano só de código (sem QA) → techlead → fechamento com "Suíte: não rodada" → consolidar preso → medição → consolidar.
    LS.papel({ papel: 'po' })
    await LS.chamar('iniciar_atividade', { titulo: 'Review sem suíte', objetivo: 'mostrar a versão do web e da api', tipo: 'desenvolvimento', porte: 'medio' })
    await LS.chamar('registrar_atividade', { secao: 'SPEC', texto: SPEC })
    await LS.chamar('aprovar_spec', { ...SPEC_OK, criterios_prova: [{ id: 'C1', provaPor: 'codigo' }, { id: 'C2', provaPor: 'codigo' }, { id: 'C3', provaPor: 'codigo' }] })
    LS.papel({ papel: 'arquiteta', momento: 'plano' })
    await LS.chamar('definir_fases', { fases: [fase(1, { atende: ['C1', 'C2', 'C3'], comoProvar: undefined })], ...PLANO_BASE })
    const aprovadoS = await LS.chamar('aprovar_plano', { resumo: 'Uma fase de código, um arquivo; o review final no fechamento.', decisoes: 'nada' })
    ok('(setup) plano aprovado', aprovadoS.includes('O Jean aprovou') && LS.ativ().estado === 'executando', aprovadoS)
    // O feature2.txt já existe ANTES da fase 1 (com o texto que o dev falso escreve): a fase de medição 2, depois, não vai "tocar" nada.
    writeFileSync(join(LS.proj, 'feature2.txt'), 'feature 2\n', 'utf8')
    LS.papel({ papel: 'techlead' })
    await LS.chamar('executar_fase', { numero: 1 })
    await LS.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt criado' })
    const entregue = await LS.chamar('entregar_para_qa')
    ok('(setup) sem QA, a entrega vai ao fechamento', entregue.includes('revisao') && LS.ativ().estado === 'revisao', entregue)
    LS.papel({ papel: 'arquiteta', momento: 'fechamento' })
    writeFileSync(join(LS.base, 'veredito.txt'), '- [nit] feature1.txt:1 poderia ter cabeçalho\nComo olhei: git diff.\nNão consegui verificar: a suíte.\nSuíte: não rodada (docker recusado pelo envelope da sessão)\n', 'utf8')
    const review = await LS.chamar('revisar_mudanca', { tipo: 'final', foco: 'a versão na tela e na rota', caminhos: ['feature1.txt'] })
    ok('(21/12) sem `decisoesDoTime` na SPEC o pedido do revisor não ganha o trecho das decisões do time', !(LS.arquivo('prompts/revisor-1.md') ?? '').includes('Decisões do time que valem') && !(LS.arquivo('prompts/revisor-1.md') ?? '').includes('Confira o diff contra cada uma'))
  ok('(C1) o pedido ao revisor exige a linha "Suíte: rodada (…)" ou "Suíte: não rodada (…)" (gravado em prompts/revisor-1.md)', (LS.arquivo('prompts/revisor-1.md') ?? '').includes('Termine o veredito com UMA linha fixa') && (LS.arquivo('prompts/revisor-1.md') ?? '').includes('Suíte: não rodada (<motivo>)'), (LS.arquivo('prompts/revisor-1.md') ?? '').slice(-600))
    ok('(C1) o veredito com "Suíte: não rodada" grava suiteDoReview { estado nao-rodada, texto } e a resposta avisa a fase de medição', LS.ativ().suiteDoReview?.estado === 'nao-rodada' && (LS.ativ().suiteDoReview?.texto ?? '').includes('docker recusado') && review.includes('SUÍTE NÃO RODADA') && review.includes('medicao: true'), review.slice(-900))
    ok('(C1) o evento review-veredito leva suite: "nao-rodada"', LS.eventos.some((e) => e.event === 'review-veredito' && e.suite === 'nao-rodada'), JSON.stringify(LS.eventos.filter((e) => e.event === 'review-veredito')))
    const consolidarPreso = await LS.chamarCompleto('consolidar', { mensagem: 'versão na tela', arquivos: ['feature1.txt'] })
    ok('(C1) consolidar com o review sem suíte e nenhuma medição: RECUSA citando a suíte não rodada e a fase de medição; nada commitado', consolidarPreso.erro && consolidarPreso.texto.includes('consolidar recusado') && consolidarPreso.texto.includes('NÃO rodou a suíte') && consolidarPreso.texto.includes('medicao: true') && git(LS.proj, 'status', '--porcelain').includes('feature1.txt'), consolidarPreso.texto)
    // (C2) a fase de medição: aceita no fechamento, sem atende/padroes, com o comando entre crases; sem crases recusa.
    const semCrases = await LS.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Medir a suíte', instrucao: 'Rode só o comando do teste e relate a contagem; não altere arquivo nenhum.', teste: 'rodar node testar.mjs e ver ok', depende: [], medicao: true }], motivo: 'o revisor não rodou a suíte; a medição prova o que ele não pôde' })
    ok('(C2) acrescentar_fase medicao: true SEM o comando entre crases no teste: recusa dizendo o formato', semCrases.erro && semCrases.texto.includes('ENTRE CRASES'), semCrases.texto)
    const medicao = await LS.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Medir a suíte', instrucao: 'Rode só o comando do teste e relate a contagem; não altere arquivo nenhum.', teste: 'rodar `node testar.mjs`: sai 0 e imprime ok', depende: [], medicao: true }], motivo: 'o revisor não rodou a suíte; a medição prova o que ele não pôde' })
    const fm = () => LS.ativ().fases.find((f) => f.numero === 2)
    ok('(C2) acrescentar_fase medicao: true no fechamento é ACEITA sem atende nem padroes, grava medicao e origem review, e devolve a bola ao techlead', !medicao.erro && fm()?.medicao === true && fm()?.origem === 'review' && fm()?.padroes === undefined && LS.ativ().estado === 'executando', medicao.texto)
    ok('(C2) ...a fase de medição não invalida o review final (reviewFinalInvalidado não nasce por ela) e o PLAN.md a marca como medição', !LS.ativ().reviewFinalInvalidado && (LS.arquivo('PLAN.md') ?? '').includes('· medição (sem mudança de código)'), JSON.stringify(LS.ativ().reviewFinalInvalidado))
    LS.papel({ papel: 'techlead' })
    LS.decidirSozinho(false)
    const rodouMedicao = await LS.chamar('executar_fase', { numero: 2 })
    ok('(C2) executar_fase da medição roda sem decidir_teste, o dev recebe o aviso de MEDIÇÃO, o teste da fase roda (saiu 0) e o pacote diz "fase de MEDIÇÃO"', rodouMedicao.includes('Teste da fase:') && rodouMedicao.includes('saiu 0') && rodouMedicao.includes('fase de MEDIÇÃO (não muda código)') && (LS.execucoes().at(-1)?.sistema ?? '').includes('Esta fase é de MEDIÇÃO'), rodouMedicao.slice(0, 900))
    ok('(C2) ...a medição não tocou arquivo (o feature2.txt já existia) e testeDaFase tem código 0', (fm()?.arquivosTocados ?? []).length === 0 && fm()?.testeDaFase?.codigo === 0, JSON.stringify({ tocados: fm()?.arquivosTocados, teste: fm()?.testeDaFase }))
    // A recusa do ok com diff: simulada pelo campo que o pacote grava (o dev falso não escreve nada além do featureN.txt).
    LS.gravarAtividade((a) => { a.fases.find((f) => f.numero === 2).arquivosTocados = ['src/x.php'] })
    const okComDiff = await LS.chamarCompleto('julgar_fase', { numero: 2, passou: true, veredito: 'node testar.mjs saiu 0; 1 teste, 0 vermelhos' })
    ok('(C2) julgar_fase passou:true numa medição com arquivo tocado: RECUSA (fase de medição não muda código) mandando desfazer', okComDiff.erro && okComDiff.texto.includes('é de MEDIÇÃO') && okComDiff.texto.includes('src/x.php') && fm()?.estado === 'em-curso', okComDiff.texto)
    ok('(01/11) ...a recusa não manda mais `git checkout --` (apagou a documentação do documentar no Ctrle)', okComDiff.erro && !okComDiff.texto.includes('git checkout -- <arquivo>') && okComDiff.texto.includes('documentar'), okComDiff.texto)
    // 01/11: o README que o documentar escreveu antes da medição aparece como tocado (o marco é o último fase-N.diff) — não conta.
    LS.gravarAtividade((a) => {
      a.fases.find((f) => f.numero === 2).arquivosTocados = ['Ctrle/api/v1/README.md']
      a.documentacoes = [{ id: 'd-1', diff: 'fases/doc-1.diff', em: '2026-11-01T07:19:21.000Z', arquivos: ['api/v1/README.md'], instrucao: 'x', motivo: 'y', base: 'verdade', resumo: 'z', custoUsd: 0, modelo: 'm' }]
    })
    const okComDoc = await LS.chamarCompleto('julgar_fase', { numero: 2, passou: true, veredito: 'node testar.mjs saiu 0; 1 teste, 0 vermelhos' })
    ok('(01/11) medição cujo único "tocado" é o arquivo do documentar: a recusa da medição não dispara', !okComDoc.texto.includes('é de MEDIÇÃO (só roda comandos)'), okComDoc.texto)
    if (fm()?.estado === 'ok') LS.gravarAtividade((a) => { const f = a.fases.find((x) => x.numero === 2); f.estado = 'em-curso'; delete f.concluidaEm })
    LS.gravarAtividade((a) => { a.fases.find((f) => f.numero === 2).arquivosTocados = []; delete a.documentacoes })
    const okMedicao = await LS.chamarCompleto('julgar_fase', { numero: 2, passou: true, veredito: 'node testar.mjs saiu 0; 1 teste, 0 vermelhos' })
    ok('(C2) ...sem arquivo tocado, passou:true fecha a medição SEM exigir diff_lido nem padroes_conferidos; a fase ok leva concluidaEmIso desde 06/11 (a republicação a ignora por medicao)', !okMedicao.erro && fm()?.estado === 'ok' && !!fm()?.concluidaEmIso && !!fm()?.concluidaEm, okMedicao.texto)
    LS.decidirSozinho(true)
    const entregue2 = await LS.chamar('entregar_para_qa')
    ok('(setup) a entrega volta ao fechamento', LS.ativ().estado === 'revisao', entregue2)
    LS.papel({ papel: 'arquiteta', momento: 'fechamento' })
    const consolidado = await LS.chamarCompleto('consolidar', { mensagem: 'versão na tela', arquivos: ['feature1.txt', 'feature2.txt'] })
    ok('(C1) com a medição ok (teste 0), consolidar passa e commita', !consolidado.erro && consolidado.texto.includes('Commit ') && !git(LS.proj, 'status', '--porcelain').includes('feature1.txt'), consolidado.texto)
    // (C2) depois da rodada de correção (simulada pela conferência gravada), a pergunta ao Jean não oferece "corrigir", mas oferece medição.
    LS.gravarAtividade((a) => { a.agente = 'arquiteta'; a.conferenciaDaCorrecao = { em: new Date().toISOString(), fases: [1], conferido: 'ok', achadosResolvidos: 0 } })
    const perguntaCorrigir = await LS.chamarCompleto('perguntar_ao_jean', { pergunta: 'O review deixou um achado de arquitetura. Como seguimos com ele agora?', opcoes: [{ rotulo: 'Corrigir agora', porque: 'abre mais uma fase de correção nesta atividade' }, { rotulo: 'Pendência', porque: 'fica para a próxima atividade' }], fraseParaOJean: 'Decida o destino do achado do review.' })
    ok('(C2) perguntar_ao_jean depois da rodada: "Corrigir agora" é recusado e a dica cita a fase de MEDIÇÃO e a pendência', perguntaCorrigir.erro && perguntaCorrigir.texto.includes('Corrigir agora') && perguntaCorrigir.texto.includes('MEDIÇÃO'), perguntaCorrigir.texto)
    const perguntaMedir = await LS.chamarCompleto('perguntar_ao_jean', { pergunta: 'O review não rodou a suíte. Rodamos a suíte inteira numa fase de medição agora ou fica pendência?', opcoes: [{ rotulo: 'Medir agora', porque: 'acrescenta uma fase de medição: só rodar a suíte, sem código' }, { rotulo: 'Pendência', porque: 'fica para depois, registrada' }], recomendacao: 'Medir agora', fraseParaOJean: 'A suíte não rodou no review.' })
    ok('(C2) ...a opção de MEDIÇÃO passa e chega ao Jean', !perguntaMedir.erro && LS.perguntas.at(-1)?.opcoes?.some?.((o) => o.rotulo === 'Medir agora') !== false, perguntaMedir.texto)
    const codigoDepois = await LS.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Corrigir de novo', instrucao: 'Criar o arquivo `feature9.txt` com o cabeçalho; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C1'], padroes: [PADRAO_DO_LAB] }], motivo: 'mais uma correção do review', origem: 'review' })
    ok('(C2) acrescentar_fase de CÓDIGO (origem review) depois da rodada continua recusada ("uma rodada de correção por review")', codigoDepois.erro && codigoDepois.texto.includes('uma rodada de correção por review'), codigoDepois.texto)
    const medicaoDepois = await LS.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Medir a arquitetura', instrucao: 'Rode só o comando e relate a contagem; não altere arquivo nenhum.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], medicao: true }], motivo: 'medir a suíte de arquitetura que o review não rodou' })
    ok('(C2) ...e a fase de MEDIÇÃO depois da rodada é aceita', !medicaoDepois.erro && LS.ativ().fases.some((f) => f.numero === 3 && f.medicao === true), medicaoDepois.texto)
    ok('(C1/C2) as descrições: liberar_publicacao (SUÍTE DO REVIEW), acrescentar_fase (FASE DE MEDIÇÃO), revisar_mudanca (SUÍTE DECLARADA), conferir_correcao (SUÍTE)', LS.servidor.instance._registeredTools.liberar_publicacao.description.includes('SUÍTE DO REVIEW') && LS.servidor.instance._registeredTools.acrescentar_fase.description.includes('FASE DE MEDIÇÃO') && LS.servidor.instance._registeredTools.revisar_mudanca.description.includes('SUÍTE DECLARADA') && LS.servidor.instance._registeredTools.conferir_correcao.description.includes('SUÍTE: a conferência não roda a suíte'), '')
  } finally {
    LS.limpar()
  }
}

console.log('\n(V1) Onda 1-B (15/11, avaliação das rodadas da REIN, 1.2 e 1.5): a falha nova da verificação e o ajuste de um ponto voltam à MESMA sessão do dev, sem tentativa nova')
{
  const CMD_LINT = 'node verificar.mjs lint'
  const CMD_TIPOS = 'node verificar.mjs tipos'
  const LV = await laboratorio({}, { comandosDeVerificacao: [CMD_LINT, CMD_TIPOS] })
  try {
    LV.papel({ papel: 'arquiteta' })
    await LV.chamar('iniciar_atividade', { titulo: 'Volta da verificação', objetivo: 'provar a volta da verificação ao dev na mesma sessão', tipo: 'desenvolvimento', porte: 'grande' })
    await LV.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar a volta da verificação ao dev na mesma sessão\n\n### Como saber que ficou certo\n\n- C1: a falha nova da verificação volta ao dev antes do techlead\n- C2: a reprovação por um ponto volta à sessão do dev\n' })
    await LV.chamar('definir_fases', {
      fases: [
        fase(1, { atende: ['C1'], instrucao: 'Criar o arquivo `feature1.txt` com o texto da fase 1 e o marcador CRIAR-MARCADOR:tipos; só eles.' }),
        fase(2, { atende: ['C1'], instrucao: 'Criar o arquivo `feature2.txt` com o texto da fase 2 e o marcador CRIAR-MARCADOR:tipos; só eles.' }),
        fase(3, { atende: ['C1'], instrucao: 'SIMULAR-DUVIDA-DECLARADA: criar `feature3.txt` com o texto da fase 3; só ele.' }),
        fase(4, { atende: ['C2'] })
      ],
      ...PLANO_BASE,
      spec_trivial: true
    })
    await LV.chamar('aprovar_plano', { resumo: 'Quatro fases que provam a volta da verificação ao dev e o ajuste de um ponto na mesma sessão.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    LV.papel({ papel: 'techlead' })
    const fasesDe = (n) => LV.execucoes().filter((e) => Number(e.n) === n)
    const faseAtiva = (n) => LV.ativ().fases.find((f) => f.numero === n)
    const eventosDe = (nome, n) => LV.eventos.filter((e) => e.event === nome && e.numero === n)

    // ---- 1.2: uma volta que conserta ----------------------------------------------------------------------------------
    writeFileSync(join(LV.base, 'volta-conserta.txt'), 'sim\n', 'utf8')
    const f1 = await LV.chamar('executar_fase', { numero: 1 })
    const e1 = fasesDe(1)
    ok('(1.2) uma volta que conserta: o dev roda 2 vezes, a 2ª retomando a MESMA sessão (resume) com o bloco da falha, e a fase continua na tentativa 1', e1.length === 2 && e1[0].resume === '' && e1[1].resume === 'sess-1' && e1[1].pedido.includes('rodada pelo harness') && e1[1].pedido.includes(`\`${CMD_TIPOS}\` saiu 1`) && e1[1].pedido.includes('tipos: FALHOU') && faseAtiva(1).tentativa === 1, JSON.stringify(e1.map((e) => ({ resume: e.resume, pedido: e.pedido.slice(0, 120) }))))
    ok('(1.2) ...o evento verificacao-devolvida-ao-dev { numero, volta, comandos } sai uma vez, e a linha entra no registro da atividade (historico.md)', eventosDe('verificacao-devolvida-ao-dev', 1).length === 1 && eventosDe('verificacao-devolvida-ao-dev', 1)[0].volta === 1 && JSON.stringify(eventosDe('verificacao-devolvida-ao-dev', 1)[0].comandos) === JSON.stringify([CMD_TIPOS]) && (LV.arquivo('historico.md') ?? '').includes('a verificação do projeto voltou ao dev na mesma sessão (volta 1'), JSON.stringify(eventosDe('verificacao-devolvida-ao-dev', 1)))
    ok('(1.2) ...o pacote do techlead já chega verde (tipos 0, sem NOVO) e a fase guarda verificacao sem falha nova', f1.includes(`\`${CMD_TIPOS}\` → 0 (antes 0)`) && !f1.includes('NOVO') && faseAtiva(1).verificacao?.nova_falha === false, f1.slice(-900))
    const ev1 = eventosDe('verificacao-da-fase', 1)
    ok('(1.2) ...o evento verificacao-da-fase sai na medição e de novo depois da volta (volta: 1, tipos 0)', ev1.length === 2 && ev1[1].volta === 1 && ev1[1].resultados.find((r) => r.comando === CMD_TIPOS).codigo === 0, JSON.stringify(ev1.map((e) => e.volta)))
    const fecha1 = await LV.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; lint e tipos verdes; diff segue o padrão' })
    ok('(1.2) ...e a fase fecha na tentativa 1, sem triagem nem reprovação', fecha1.includes('fase concluída') && faseAtiva(1).tentativa === 1 && faseAtiva(1).estado === 'ok', fecha1)

    // ---- 1.2: duas voltas que não consertam, e a terceira vai ao techlead ---------------------------------------------
    rmSync(join(LV.base, 'volta-conserta.txt'), { force: true })
    rmSync(join(LV.proj, 'falha-tipos.marker'), { force: true })
    const f2 = await LV.chamar('executar_fase', { numero: 2 })
    const e2 = fasesDe(2)
    ok('(1.2) duas voltas que não consertam: o dev roda 3 vezes (a original e duas voltas, as duas pela mesma sessão), e não há terceira volta', e2.length === 3 && e2[1].resume === 'sess-2' && e2[2].resume === 'sess-2' && e2[2].pedido.includes('volta 2 de 2') && eventosDe('verificacao-devolvida-ao-dev', 2).map((e) => e.volta).join() === '1,2' && faseAtiva(2).tentativa === 1, JSON.stringify(e2.map((e) => e.resume)))
    ok('(1.2) ...a falha NOVA segue ao techlead como hoje (bloco com NOVO, nova_falha true) e julgar_fase passou:true continua recusando', f2.includes(`\`${CMD_TIPOS}\` → 1 (antes 0, NOVO)`) && faseAtiva(2).verificacao?.nova_falha === true, f2.slice(-900))
    const recusa2 = await LV.chamarCompleto('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0' })
    ok('(1.2) ...recusa do passou:true com a falha nova da verificação', recusa2.erro && recusa2.texto.includes('que passava antes da fase 2 falha agora'), recusa2.texto)
    await LV.chamar('julgar_fase', { numero: 2, passou: false, veredito: 'o typecheck do projeto passou a falhar nesta fase' })
    rmSync(join(LV.proj, 'falha-tipos.marker'), { force: true })

    // ---- 1.2: a DÚVIDA do dev não devolve a verificação ---------------------------------------------------------------
    const f3 = await LV.chamar('executar_fase', { numero: 3 })
    ok('(1.2) o dev parado em DÚVIDA não recebe a verificação de volta: uma execução só, nenhum evento verificacao-devolvida-ao-dev, e o pacote manda responder com resposta_ao_dev', fasesDe(3).length === 1 && eventosDe('verificacao-devolvida-ao-dev', 3).length === 0 && f3.includes('resposta_ao_dev'), f3.slice(-500))
    await LV.chamar('julgar_fase', { numero: 3, passou: false, veredito: 'a dúvida do dev é decisão de desenho; reexecuto depois' })

    // ---- 1.2: a falha que JÁ EXISTIA não volta; 1.5: a reprovação por um ponto volta à sessão guardada ----------------------
    writeFileSync(join(LV.proj, 'falha-lint.marker'), 'o lint já falhava antes de qualquer fase\n', 'utf8')
    await LV.chamar('executar_fase', { numero: 4 })
    ok('(1.2) a falha que já existia antes da fase (lint, antes 1) não volta ao dev: uma execução só da fase 4', fasesDe(4).length === 1 && eventosDe('verificacao-devolvida-ao-dev', 4).length === 0, JSON.stringify(fasesDe(4).length))
    const ajuste = await LV.chamarCompleto('julgar_fase', { numero: 4, passou: false, ajuste_na_fase: true, veredito: 'o texto do arquivo está errado', achados: [{ nivel: 'corrige', oQue: 'o texto da fase está errado', onde: 'feature4.txt:1' }] })
    ok('(1.5) julgar_fase reprovado com ajuste_na_fase: a resposta diz os dois caminhos (resposta_ao_dev para um ponto, instrucao para refazer), sem gastar tentativa', !ajuste.erro && ajuste.texto.includes('Ajuste pequeno: executar_fase 4 com `resposta_ao_dev`') && ajuste.texto.includes('refazer: executar_fase 4 com `instrucao`') && faseAtiva(4).tentativa === 1 && faseAtiva(4).voltaNaSessao === true, ajuste.texto)
    const volta = await LV.chamarCompleto('executar_fase', { numero: 4, resposta_ao_dev: 'troque o texto de feature4.txt por "texto certo"' })
    const e4 = fasesDe(4)
    ok('(1.5) executar_fase com resposta_ao_dev depois do ajuste: retoma a mesma sessão (resume sess-4), sem tentativa nova, e o pedido é o do ajuste (não o de dúvida)', !volta.erro && e4.length === 2 && e4[1].resume === 'sess-4' && e4[1].pedido.includes('pede UM ajuste') && e4[1].pedido.includes('texto certo') && faseAtiva(4).tentativa === 1 && faseAtiva(4).estado === 'em-curso' && faseAtiva(4).voltasNaSessao === 1, volta.texto.slice(0, 400))
    ok('(1.5) ...o evento reprovacao-na-mesma-sessao { numero: 4, volta: 1 } e a linha no registro', eventosDe('reprovacao-na-mesma-sessao', 4).length === 1 && eventosDe('reprovacao-na-mesma-sessao', 4)[0].volta === 1 && (LV.arquivo('historico.md') ?? '').includes('o recado do techlead voltou à sessão do dev (volta 1'), JSON.stringify(eventosDe('reprovacao-na-mesma-sessao', 4)))
    // O ajuste é de uma vez por fase: a segunda reprovação é a comum (tentativa 2) e o recado já não volta à sessão guardada.
    const segundoAjuste = await LV.chamarCompleto('julgar_fase', { numero: 4, passou: false, ajuste_na_fase: true, veredito: 'ainda errado', achados: [{ nivel: 'corrige', oQue: 'ainda errado', onde: 'feature4.txt:1' }] })
    ok('(1.5) o ajuste é uma vez por fase: o segundo é recusado, e a reprovação comum abre a tentativa 2', segundoAjuste.erro && segundoAjuste.texto.includes('já usou o ajuste na fase'))
    const comum = await LV.chamar('julgar_fase', { numero: 4, passou: false, veredito: 'ainda errado' })
    const semVolta = await LV.chamarCompleto('executar_fase', { numero: 4, resposta_ao_dev: 'troque o texto de feature4.txt por "texto certo"' })
    ok('(1.5) depois da reprovação comum (tentativa 2) a resposta_ao_dev é recusada e manda por instrucao: o caminho de hoje, com tentativa nova', comum.includes('tentativa 2') && semVolta.erro && semVolta.texto.includes('instrucao') && faseAtiva(4).tentativa === 2, semVolta.texto)
    rmSync(join(LV.proj, 'falha-lint.marker'), { force: true })
  } finally {
    LV.limpar()
  }
}

console.log('\n(V2) Onda 1-B (15/11, 1.2 e 1.3 no caminho paralelo): duas fases juntas, uma com falha nova de tipos que conserta na volta à mesma sessão, a outra passa direto')
{
  const CMD_LINT = 'node verificar.mjs lint'
  const CMD_TIPOS = 'node verificar.mjs tipos'
  const LV = await laboratorio({}, { comandosDeVerificacao: [CMD_LINT, CMD_TIPOS] })
  try {
    LV.papel({ papel: 'arquiteta' })
    await LV.chamar('iniciar_atividade', { titulo: 'Volta em paralelo', objetivo: 'duas fases juntas, a falha de tipos de uma volta ao dev da fase', tipo: 'desenvolvimento', porte: 'pequeno' })
    await LV.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nduas fases juntas, a falha de tipos de uma volta ao dev da fase\n\n### Como saber que ficou certo\n\n- C1: a falha nova da verificação de uma fase paralela volta ao dev dela antes do grupo voltar ao techlead\n' })
    await LV.chamar('definir_fases', {
      fases: [
        fase(1, { atende: ['C1'] }),
        fase(2, { atende: ['C1'], instrucao: 'Criar o arquivo `feature2.txt` com o texto da fase 2 e o marcador CRIAR-MARCADOR:tipos; só eles.', padroes: ['nenhum: prova da volta na worktree'] })
      ],
      teste_final: 'os dois arquivos existem na árvore do projeto', criterios_aceite: 'as duas fases juntas entregam os dois arquivos', escopo_de_teste: 'node testar.mjs, só', spec_trivial: true
    })
    await LV.chamar('aprovar_plano', { resumo: 'Duas fases independentes: cada uma entrega um arquivo, e a segunda quebra os tipos e conserta na volta.', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    LV.papel({ papel: 'techlead' })
    writeFileSync(join(LV.base, 'volta-conserta.txt'), 'sim\n', 'utf8')
    const juntas = await LV.chamar('executar_fases', { numeros: [1, 2] })
    const de = (n) => LV.execucoes().filter((e) => Number(e.n) === n)
    const faseN = (n) => LV.ativ().fases.find((f) => f.numero === n)
    ok('(1.3) o pacote do dev da fase paralela lista a checagem rápida (o lint) e manda rodar uma vez', de(1)[0].pedido.includes('rode UMA vez cada checagem do projeto (rápidas)') && de(1)[0].pedido.includes('- `' + CMD_LINT + '`'), de(1)[0].pedido.slice(-600))
    ok('(1.2) a fase 2 roda 2 vezes: a original e uma volta retomando a MESMA sessão (resume sess-2) com a falha de tipos; a fase 1 roda uma vez', de(2).length === 2 && de(2)[1].resume === 'sess-2' && de(2)[1].pedido.includes('rodada pelo harness') && de(2)[1].pedido.includes('tipos: FALHOU') && de(1).length === 1, JSON.stringify(de(2).map((e) => e.resume)))
    ok('(1.2) o evento verificacao-devolvida-ao-dev sai só para a fase 2, com o número dela e o comando de tipos', LV.eventos.filter((e) => e.event === 'verificacao-devolvida-ao-dev').length === 1 && LV.eventos.find((e) => e.event === 'verificacao-devolvida-ao-dev').numero === 2 && LV.eventos.find((e) => e.event === 'verificacao-devolvida-ao-dev').comandos.join() === CMD_TIPOS)
    ok('(1.2) o relato do grupo chega com as duas fases fundidas e verdes (sem NOVO), e cada uma segue na tentativa 1', juntas.includes('**Fase 1** — fundida') && juntas.includes('**Fase 2** — fundida') && !juntas.includes('NOVO') && faseN(1).tentativa === 1 && faseN(2).tentativa === 1 && faseN(2).verificacao?.nova_falha === false, juntas.slice(0, 1200))
    const f1 = await LV.chamar('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt fundido' })
    const f2 = await LV.chamar('julgar_fase', { numero: 2, passou: true, diff_lido: true, veredito: 'node testar.mjs saiu 0; feature2.txt fundido; tipos verdes depois da volta' })
    ok('(1.2) o grupo fecha com as duas fases ok, uma tentativa cada', f1.includes('fase concluída') && f2.includes('fase concluída') && faseN(1).estado === 'ok' && faseN(2).estado === 'ok', f2)
  } finally {
    LV.limpar()
  }
}

// =====================================================================================================================
// 17/11 (acompanhamento da atividade "Api por base" da REIN): o teste da fase CORTADO no teto não é "falhou" (a suíte de 317 s cortada
// aos 300 s chegou ao techlead como "saiu 1"), e o dev que COMMITA por ordem do plano não deixa o pacote da fase vazio (fase-1.diff
// com 0 byte, três observações gastas com `git show`).
// =====================================================================================================================
{
  console.log('\n(17/11 acompanhamento) teste cortado no teto e pacote da fase com commit do dev')
  const LK = await laboratorio()
  try {
    LK.papel({ papel: 'po' })
    await LK.chamar('iniciar_atividade', { titulo: 'Teste cortado e dev que commita', objetivo: 'mostrar a versão do web e da api', tipo: 'desenvolvimento', porte: 'medio' })
    await LK.chamar('registrar_atividade', { secao: 'SPEC', texto: SPEC })
    await LK.chamar('aprovar_spec', { ...SPEC_OK, criterios_prova: [{ id: 'C1', provaPor: 'codigo' }, { id: 'C2', provaPor: 'codigo' }, { id: 'C3', provaPor: 'codigo' }] })
    LK.papel({ papel: 'arquiteta', momento: 'plano' })
    await LK.chamar('definir_fases', {
      fases: [
        fase(1, { atende: ['C1'], comoProvar: undefined }),
        fase(2, { atende: ['C2'], depende: [], comoProvar: undefined, instrucao: 'COMMITAR-FASE: criar o arquivo `feature2.txt` com o texto da fase 2; só ele.' })
      ],
      ...PLANO_BASE
    })
    const aprovadoK = await LK.chamar('aprovar_plano', { resumo: 'Duas fases, dois arquivos; a segunda commita o próprio trabalho.', decisoes: 'nada' })
    ok('(setup) plano de duas fases aprovado', aprovadoK.includes('O Jean aprovou') && LK.ativ().estado === 'executando', aprovadoK)
    LK.papel({ papel: 'techlead' })

    // (teto) o teste normal não leva a marca; o corte não se reproduz a seco (5 min), então grava-se o que executar_fase grava quando o
    // executarBruto devolve `estourou`, e confere-se o que o julgar_fase faz com isso.
    const k1 = await LK.chamar('executar_fase', { numero: 1 })
    const w1 = () => LK.ativ().fases.find((f) => f.numero === 1)
    ok('(teto) o teste que terminou (saiu 0) não leva a marca de corte, nem o texto', w1().testeDaFase?.codigo === 0 && w1().testeDaFase?.cortadoNoTeto === undefined && !k1.includes('NÃO TERMINOU'), JSON.stringify(w1().testeDaFase))
    LK.gravarAtividade((a) => {
      a.fases.find((f) => f.numero === 1).testeDaFase = { comando: 'node testar.mjs', codigo: 1, ms: 300290, saida: 'ok', cortadoNoTeto: true }
    })
    const cortadoSemMotivo = await LK.chamarCompleto('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs cortado no teto; feature1.txt criado' })
    ok(
      '(teto) julgar_fase passou:true com o teste CORTADO e sem teste_nao_rodou_porque: recusa dizendo que não terminou (não que não iniciou), com o campo',
      cortadoSemMotivo.erro && cortadoSemMotivo.texto.includes('NÃO TERMINOU') && cortadoSemMotivo.texto.includes('cortado no teto aos 300 s') && cortadoSemMotivo.texto.includes('teste_nao_rodou_porque') && !cortadoSemMotivo.texto.includes('exit 255/127') && w1().estado === 'em-curso',
      cortadoSemMotivo.texto
    )
    const cortadoComMotivo = await LK.chamarCompleto('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs cortado no teto; feature1.txt criado', teste_nao_rodou_porque: 'a suíte foi cortada no teto; a saída verde do arquivo da fase está em provas/ e o diff confere' })
    ok('(teto) com teste_nao_rodou_porque a fase fecha, e a evidência diz "teste não terminou"', !cortadoComMotivo.erro && w1().estado === 'ok' && (w1().evidencia ?? '').includes('[teste não terminou: a suíte foi cortada'), cortadoComMotivo.texto)

    // (stash) o techlead mandou o dev provar um vermelho antigo com `git stash -u` … `git stash pop`: o que vai ao dev não manda
    // guardar, descartar nem trocar a árvore de trabalho. A recusa vem antes de a fase rodar.
    const comStash = await LK.chamarCompleto('executar_fase', { numero: 2, instrucao: 'Crie o `feature2.txt`. Se o teste já falhava, prove na base: `git stash -u`, rode o arquivo, `git stash pop`.' })
    ok(
      '(stash) executar_fase com instrução que manda `git stash -u`: recusa citando o comando e o caminho da worktree, e a fase não roda',
      comStash.erro && comStash.texto.includes('`git stash -u`') && comStash.texto.includes('worktree') && LK.ativ().fases.find((f) => f.numero === 2).estado === 'pendente' && !LK.execucoes().some((e) => Number(e.n) === 2),
      comStash.texto
    )

    // (commit) a fase 2 manda o dev commitar: o pacote é medido desde o HEAD de quando a fase começou.
    const k2 = await LK.chamar('executar_fase', { numero: 2 })
    const w2 = () => LK.ativ().fases.find((f) => f.numero === 2)
    const ultimoCommit = git(LK.proj, 'log', '--format=%s', '-1')
    ok('(commit) o dev falso commitou a fase 2: o commit é o último e o feature2.txt não está mais pendente', String(ultimoCommit).includes('fase 2 commitada pelo dev') && !String(git(LK.proj, 'status', '--short')).includes('feature2.txt'), String(ultimoCommit))
    ok('(commit) o pacote lista feature2.txt como tocado e traz o diff dele, mesmo já commitado', k2.includes('`feature2.txt`') && k2.includes('+feature 2') && !k2.includes('**Diff desta fase:** vazio'), k2.slice(0, 2500))
    ok('(commit) o pacote diz que o dev commitou, cita o commit e não fala de merge', k2.includes('O dev COMMITOU nesta fase') && k2.includes('fase 2 commitada pelo dev') && !k2.includes('Há MERGE no caminho'), k2.slice(-1200))
    ok('(commit) arquivosTocados da fase 2 tem o feature2.txt e o fase-2.delta.diff não está vazio', (w2().arquivosTocados ?? []).includes('feature2.txt') && (LK.arquivo('fases/fase-2.delta.diff') ?? '').includes('feature2.txt'), JSON.stringify(w2().arquivosTocados))
    ok('(commit) o feature1.txt, que a fase 2 não mexeu (só entrou no commit dela), não conta como tocado por ela', !(w2().arquivosTocados ?? []).includes('feature1.txt'), JSON.stringify(w2().arquivosTocados))
    ok('(commit) cada fase guarda o HEAD de quando começou (fases/head-fase-N.antes.json)', /"head": "[0-9a-f]{40}"/.test(LK.arquivo('fases/head-fase-2.antes.json') ?? '') && /"head": "[0-9a-f]{40}"/.test(LK.arquivo('fases/head-fase-1.antes.json') ?? ''))
    ok('(commit) a fase 1, em que o dev não commitou, segue com o pacote de sempre (sem o aviso)', !k1.includes('O dev COMMITOU'), k1.slice(-600))
    const j2 = await LK.chamarCompleto('julgar_fase', { numero: 2, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature2.txt criado e commitado' })
    ok('(commit) julgar_fase da fase commitada fecha sem pedir arquivos_mudados', !j2.erro && w2().estado === 'ok', j2.texto)
  } finally {
    LK.limpar()
  }
}

// =====================================================================================================================
// 17/11 (lote 3, acompanhamento da atividade "Web e nginx por base" da REIN): a `instrucao` do techlead no primeiro disparo não
// substitui a do plano; os casos herdados do plano entram no arquivo em que o plano os põe e as conferências de depois de "Depois:"
// não entram; a fase reaberta não herda a lista do plano nem pede `fora_do_plano`.
// =====================================================================================================================
{
  console.log('\n(17/11 lote 3) instrução do plano com o ajuste do techlead, herança dos casos por arquivo e fase reaberta')
  const LM = await laboratorio()
  try {
    mkdirSync(join(LM.proj, 'src', 'util'), { recursive: true })
    mkdirSync(join(LM.proj, 'src', 'api'), { recursive: true })
    writeFileSync(join(LM.proj, 'src', 'util', 'sessao.test.mjs'), '// casos de sessão\n', 'utf8')
    writeFileSync(join(LM.proj, 'src', 'api', 'http.test.mjs'), '// casos de http\n', 'utf8')
    git(LM.proj, 'add', '-A')
    git(LM.proj, 'commit', '-q', '-m', 'testes da área')
    const TESTE_POR_ARQUIVO =
      'Casos em src/util/sessao.test.mjs: guarda o token por base; limpar numa base não apaga a outra. Em api/http.test.mjs: sem token o pedido sai sem Authorization. Em Novo.test.mjs: mostra o 401. Depois: `node testar.mjs` sem falha; `grep -rl x dist/` sem saída. Passou: verde.'
    LM.papel({ papel: 'po' })
    await LM.chamar('iniciar_atividade', { titulo: 'Casos por arquivo e ajuste do techlead', objetivo: 'mostrar a versão do web e da api', tipo: 'desenvolvimento', porte: 'medio' })
    await LM.chamar('registrar_atividade', { secao: 'SPEC', texto: SPEC })
    await LM.chamar('aprovar_spec', { ...SPEC_OK, criterios_prova: [{ id: 'C1', provaPor: 'codigo' }, { id: 'C2', provaPor: 'codigo' }, { id: 'C3', provaPor: 'codigo' }] })
    LM.papel({ papel: 'arquiteta', momento: 'plano' })
    const definidas = await LM.chamarCompleto('definir_fases', { fases: [fase(1, { atende: ['C1'], comoProvar: undefined, teste: TESTE_POR_ARQUIVO }), fase(2, { atende: ['C2'], comoProvar: undefined })], ...PLANO_BASE })
    ok('(setup) plano com o campo "teste" por arquivo aceito', !definidas.erro, definidas.texto)
    const aprovadoM = await LM.chamar('aprovar_plano', { resumo: 'Duas fases; a primeira tem casos em três arquivos de teste.', decisoes: 'nada' })
    ok('(setup) plano aprovado', aprovadoM.includes('O Jean aprovou') && LM.ativ().estado === 'executando', aprovadoM)
    LM.papel({ papel: 'techlead' })
    LM.decidirSozinho(false)
    const m1 = () => LM.ativ().fases.find((f) => f.numero === 1)
    const planoDaFase1 = m1().instrucao

    // (herança) um caso decidido; os outros três do plano entram sozinhos, cada um no arquivo do plano.
    const dec = await LM.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'src/util/sessao.test.mjs', caso: 'guarda o token por base', situacao: 'estendido', redundancia: 'os casos de sessão usam uma chave só; nenhum troca a base' })
    const outros = m1().testeDecidido?.outros ?? []
    ok('(herança) a decisão com um caso é aceita e herda os três que faltam do plano', !dec.erro && outros.length === 3 && dec.texto.includes('Herdei 3 casos'), dec.texto)
    ok('(herança) o caso do mesmo arquivo fica no arquivo principal', outros.some((o) => o.caso === 'limpar numa base não apaga a outra' && o.arquivo === 'src/util/sessao.test.mjs'), JSON.stringify(outros))
    ok('(herança) o caso de "Em api/http.test.mjs:" vai para o arquivo do repositório com esse nome, e a resposta diz onde', outros.some((o) => o.caso === 'sem token o pedido sai sem Authorization' && o.arquivo === 'src/api/http.test.mjs') && dec.texto.includes('→ `src/api/http.test.mjs`'), `${JSON.stringify(outros)}\n${dec.texto}`)
    ok('(herança) o caso de um arquivo que não existe fica no principal, e a resposta diz qual nome não achou e o que fazer', outros.some((o) => o.caso === 'mostra o 401' && o.arquivo === 'src/util/sessao.test.mjs') && dec.texto.includes('`Novo.test.mjs`, que não achei no repositório') && dec.texto.includes('outros_casos'), dec.texto)
    ok('(herança) as conferências de depois de "Depois:" não viram caso, e a resposta diz que ficaram de fora', !outros.some((o) => /node testar|grep -rl/.test(o.caso)) && dec.texto.includes('Não herdei 2 itens') && dec.texto.includes('conferência'), dec.texto)

    // (ajuste) o primeiro disparo com `instrucao`: o dev recebe o plano e, depois, o ajuste.
    const ajuste = 'Faça a fase 1 como o plano manda. Rode só os arquivos de teste que tocar.'
    const k1 = await LM.chamar('executar_fase', { numero: 1, instrucao: ajuste })
    const pedido1 = LM.execucoes().filter((e) => Number(e.n) === 1).at(-1)?.pedido ?? ''
    ok('(ajuste) o pedido do dev traz a instrução do PLANO, o rótulo do ajuste e o texto do techlead, nessa ordem', pedido1.includes(planoDaFase1) && pedido1.indexOf(planoDaFase1) < pedido1.indexOf('Ajuste do techlead para esta execução') && pedido1.indexOf('Ajuste do techlead para esta execução') < pedido1.indexOf(ajuste), pedido1.slice(0, 900))
    ok('(ajuste) a resposta ao techlead diz que o plano foi junto', k1.startsWith('O dev recebeu a instrução do PLANO'), k1.slice(0, 300))
    ok('(ajuste) a instrução do plano fica guardada na fase', m1().instrucaoDoPlano === planoDaFase1 && m1().instrucao.includes(ajuste), JSON.stringify({ instrucao: m1().instrucao, doPlano: m1().instrucaoDoPlano }))
    ok('(ajuste) o bloco do teste do dev lista cada caso no seu arquivo', pedido1.includes('`sem token o pedido sai sem Authorization` em `src/api/http.test.mjs`') && pedido1.includes('`limpar numa base não apaga a outra` em `src/util/sessao.test.mjs`'), pedido1.slice(-2200))
    const j1 = await LM.chamarCompleto('julgar_fase', { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt criado' })
    ok('(ajuste) a fase fecha', !j1.erro && m1().estado === 'ok', j1.texto)

    // (reaberta) a fase volta por um pedido do Jean: a decisão nova é só a do que a reabertura pede.
    LM.papel({ papel: 'arquiteta', momento: 'triagem' })
    const reaberta = await LM.chamarCompleto('reabrir_fase', { numero: 1, motivo: 'O Jean pediu, depois da fase: a regra do proxy ganha função própria (proxy.mjs) para ser testada.' })
    ok('(reaberta) a fase 1 volta a pendente com a reabertura registrada', !reaberta.erro && m1().estado === 'pendente' && (m1().reaberturas ?? []).length === 1, reaberta.texto)
    LM.papel({ papel: 'techlead' })
    const dec2 = await LM.chamarCompleto('decidir_teste', { numero: 1, arquivo: 'src/util/proxy.test.mjs', caso: 'o caminho com base passa intacto', situacao: 'novo', redundancia: 'nenhum teste cobre a regra do proxy; os de sessão e http não passam por ela' })
    ok('(reaberta) arquivo fora do plano é aceito SEM fora_do_plano, e o motivo da reabertura vira o porquê que vai ao dev', !dec2.erro && (m1().testeDecidido?.foraDoPlano ?? '').startsWith('fase reaberta: O Jean pediu'), `${dec2.texto}\n${JSON.stringify(m1().testeDecidido)}`)
    ok('(reaberta) nenhum caso do plano é herdado, e a resposta diz por quê', (m1().testeDecidido?.outros ?? []).length === 0 && dec2.texto.includes('Fase reaberta: não herdei') && !dec2.texto.includes('Herdei'), dec2.texto)
    const correcao = 'CORREÇÃO (fase já feita; só isto): extraia a regra do proxy para `proxy.mjs`.'
    await LM.chamar('executar_fase', { numero: 1, instrucao: correcao })
    const pedido2 = LM.execucoes().filter((e) => Number(e.n) === 1).at(-1)?.pedido ?? ''
    ok('(reaberta) na reexecução a instrução nova SUBSTITUI: o pedido não repete o plano nem leva o rótulo do ajuste', pedido2.includes(correcao) && !pedido2.includes(planoDaFase1) && !pedido2.includes('Ajuste do techlead para esta execução'), pedido2.slice(0, 900))
  } finally {
    LM.limpar()
  }
}

// o laboratório principal (L) é limpo aqui, depois de todas as verificações que dependiam dele

L.limpar()

// 15/12 (auditoria da documentação da Reforma, 22619): o campo `documentacao` de concluir_atividade vai no para-documentar.md, e o
// documentador de fundo (que roda solto, sem o bundle) o separa das notas pelo MESMO título.
{
  const D = await import(pathToFileURL(join(process.cwd(), 'ponte', 'documentador.mjs')).href)
  const base = { slug: 's', titulo: 'T', data: '2026-12-15T00:00:00.000Z', repositorios: [{ nome: 'Ctrle', pasta: '/x/Ctrle', base: '6.6.1' }], fases: [{ numero: 1, nome: 'F', estado: 'ok', repositorio: 'Ctrle', arquivosTocados: ['a.php'] }] }
  ok('(15/12) notaParaABaseDaVerdade: "nada — porque X" e vazio não são nota; o resto vai inteiro', fechamento.notaParaABaseDaVerdade('nada — só comentário') === '' && fechamento.notaParaABaseDaVerdade('  Nada.') === '' && fechamento.notaParaABaseDaVerdade(undefined) === '' && fechamento.notaParaABaseDaVerdade('  Regra: X.  ') === 'Regra: X.' && fechamento.notaParaABaseDaVerdade('Nadador não é nada') === 'Nadador não é nada')
  const comNota = fechamento.textoParaDocumentar({ ...base, notas: 'Ctrle: a armadilha do total.', notaDaVerdade: 'Base da verdade do Ctrle. Vale registrar: o total líquido soma só produto.' })
  const semNota = fechamento.textoParaDocumentar({ ...base, notas: 'Ctrle: a armadilha do total.' })
  ok('(15/12) o título da seção é o mesmo nos dois lados (o documentador roda solto, sem o bundle)', fechamento.TITULO_DA_NOTA_DA_VERDADE === D.TITULO_DA_NOTA_DA_VERDADE)
  ok('(15/12) sem nota da verdade o arquivo sai como sempre', !semNota.includes(fechamento.TITULO_DA_NOTA_DA_VERDADE) && D.lerParaDocumentar(semNota)?.slug === 's')
  const notasLidas = comNota.slice(comNota.indexOf('## Notas da Arquiteta'), comNota.indexOf('```json')).trim()
  const partes = D.separarNotaDaVerdade(notasLidas)
  ok('(15/12) com a nota: o documentador lê o cabeçalho, as notas e a nota da verdade, cada uma no seu lugar', D.lerParaDocumentar(comNota)?.repositorios?.[0]?.nome === 'Ctrle' && partes.notas === '## Notas da Arquiteta\n\nCtrle: a armadilha do total.' && partes.daVerdade === 'Base da verdade do Ctrle. Vale registrar: o total líquido soma só produto.', JSON.stringify(partes))
}

// 21/12: o card do Azure no para-documentar.md. A seção legível vem ANTES das notas (o documentador pega o que está entre as notas e o json), o
// campo `card` entra no json, e quem lê o arquivo (lerParaDocumentar, notas, nota da verdade) continua achando cada coisa onde estava.
{
  const D = await import(pathToFileURL(join(process.cwd(), 'ponte', 'documentador.mjs')).href)
  const base = { slug: 's', titulo: 'T', data: '2026-12-21T00:00:00.000Z', repositorios: [{ nome: 'Ctrle', pasta: '/x/Ctrle', base: '6.6.1' }], fases: [{ numero: 1, nome: 'F', estado: 'ok', repositorio: 'Ctrle', arquivosTocados: ['a.php'] }], notas: 'Ctrle: a armadilha do total.', notaDaVerdade: 'Base da verdade: o total líquido soma só produto.' }
  const lido = { situacao: 'lido', numero: 22460, titulo: 'Desconto só para PJ', lidoEm: '2026-12-21T10:00:00.000Z', arquivo: '/web/cards/22460/retrato.md', copia: 'observacoes/card-22460.md', comentarios: 5, comentariosDeOutros: 3, anexos: { lidos: 2, naoLidos: [{ nome: 'a.zip', motivo: 'zip' }] }, leitura: 'completa' }
  const sem = fechamento.textoParaDocumentar(base)
  ok('(21/12) sem a leitura do card o arquivo sai como sempre (sem seção e sem campo)', !sem.includes('## Card do Azure') && D.lerParaDocumentar(sem)?.card === undefined)
  const t = fechamento.textoParaDocumentar({ ...base, card: lido })
  const cab = D.lerParaDocumentar(t)
  ok('(21/12) card lido: o campo `card` do json leva número, título, retrato, cópia, contagens e leitura', cab?.card?.numero === 22460 && cab.card.titulo === 'Desconto só para PJ' && cab.card.arquivo === '/web/cards/22460/retrato.md' && cab.card.copia === 'observacoes/card-22460.md' && cab.card.comentarios === 5 && cab.card.comentariosDeOutros === 3 && cab.card.anexos.lidos === 2 && cab.card.leitura === 'completa' && cab.card.lidoEm === lido.lidoEm, JSON.stringify(cab?.card))
  ok('(21/12) e o cabeçalho de antes segue certo (repositórios e fases)', cab?.repositorios?.[0]?.nome === 'Ctrle' && cab.fases?.[0]?.arquivosTocados?.[0] === 'a.php')
  ok('(21/12) a seção `## Card do Azure` vem ANTES das notas da Arquiteta', t.indexOf('## Card do Azure') > 0 && t.indexOf('## Card do Azure') < t.indexOf('## Notas da Arquiteta'))
  const notasLidas = t.slice(t.indexOf('## Notas da Arquiteta'), t.indexOf('```json')).trim()
  const partes = D.separarNotaDaVerdade(notasLidas)
  ok('(21/12) as notas e a nota da verdade lidas como o documentador as lê NÃO levam o card', !notasLidas.includes('Card do Azure') && !notasLidas.includes('22460') && partes.notas === '## Notas da Arquiteta\n\nCtrle: a armadilha do total.' && partes.daVerdade === 'Base da verdade: o total líquido soma só produto.', JSON.stringify(partes))
  const ausente = fechamento.textoParaDocumentar({ ...base, card: { situacao: 'ausente', numero: 22460, motivo: 'não consegui ler o card 22460: fora', seguiuSemCard: true } })
  const cabAusente = D.lerParaDocumentar(ausente)
  ok('(21/12) seguiu sem o card: o json leva `ausente` e a marca da escolha, e a seção diz que as decisões não foram lidas', cabAusente?.card?.ausente === 'não consegui ler o card 22460: fora' && cabAusente.card.semCardPorEscolha === true && /NÃO foram lidas/.test(ausente), JSON.stringify(cabAusente?.card))
  const semCard = D.lerParaDocumentar(fechamento.textoParaDocumentar({ ...base, card: { situacao: 'ausente', motivo: 'sem card do Azure nesta atividade' } }))
  ok('(21/12) sem card: `{ ausente }` e nada de marca de escolha', semCard?.card?.ausente === 'sem card do Azure nesta atividade' && semCard.card.semCardPorEscolha === undefined)
}

// 18/12: assumir_atividade sob executor. A instância roda UMA atividade e o canal leva o slug dela: só a registrada que a abertura
// trouxe (MIKOSHI_ASSUMIR_SLUG) pode ser assumida; as outras recusam ANTES de qualquer efeito. Sem MIKOSHI_EXECUTOR nada muda.
{
  console.log('\n(18/12) assumir_atividade sob executor: a guarda e a lição da Arquiteta')
  const { recusaDeAssumirSobExecutor } = await import(pathToFileURL(BUNDLE).href)
  const env = (o) => ({ ...o })
  ok('(18/12) recusaDeAssumirSobExecutor: sem executor nada muda (com ou sem slug da abertura)', recusaDeAssumirSobExecutor('x', env({})) === null && recusaDeAssumirSobExecutor('x', env({ MIKOSHI_ASSUMIR_SLUG: 'y' })) === null)
  ok('(18/12) recusaDeAssumirSobExecutor: sob executor aceita só o slug da abertura; outro slug ou abertura sem slug recusam', recusaDeAssumirSobExecutor('x', env({ MIKOSHI_EXECUTOR: '1', MIKOSHI_ASSUMIR_SLUG: 'x' })) === null && /própria instância/.test(recusaDeAssumirSobExecutor('x', env({ MIKOSHI_EXECUTOR: '1', MIKOSHI_ASSUMIR_SLUG: 'y' })) ?? '') && /assumir_atividade no Claude Code ou pelo botão Assumir da web/.test(recusaDeAssumirSobExecutor('x', env({ MIKOSHI_EXECUTOR: '1' })) ?? ''))
  const LE = await laboratorio({})
  const antes = { e: process.env.MIKOSHI_EXECUTOR, s: process.env.MIKOSHI_ASSUMIR_SLUG }
  try {
    LE.papel({ papel: 'po' })
    await LE.chamar('iniciar_atividade', { titulo: 'Origem sob executor', objetivo: 'a atividade que registra a outra', tipo: 'desenvolvimento', porte: 'medio' })
    await LE.chamar('registrar_sub_atividade', { titulo: 'Esperando a vez', objetivo: 'registrada para provar a guarda do executor', motivo: 'achado no caminho', entrega_o_pedido: false })
    const registrada = readdirSync(join(LE.base, 'atividades')).find((n) => JSON.parse(readFileSync(join(LE.base, 'atividades', n, 'atividade.json'), 'utf8')).estado === 'registrada')
    const origem = readdirSync(join(LE.base, 'atividades')).find((n) => n !== registrada)
    const estadoDe = (slug) => JSON.parse(readFileSync(join(LE.base, 'atividades', slug, 'atividade.json'), 'utf8')).estado
    process.env.MIKOSHI_EXECUTOR = '1'
    delete process.env.MIKOSHI_ASSUMIR_SLUG
    const semSlug = await LE.chamarCompleto('assumir_atividade', { slug: registrada, tipo: 'investigacao', porte: 'pequeno' })
    ok('(18/12) sob executor sem MIKOSHI_ASSUMIR_SLUG: recusa com a mensagem do executor e não muda nada (registrada segue registrada, origem segue viva)', semSlug.erro && semSlug.texto.includes('cada atividade roda na sua própria instância') && estadoDe(registrada) === 'registrada' && existsSync(join(LE.base, 'atividades', origem)), JSON.stringify(semSlug))
    process.env.MIKOSHI_ASSUMIR_SLUG = 'outra-atividade'
    const divergente = await LE.chamarCompleto('assumir_atividade', { slug: registrada, tipo: 'investigacao', porte: 'pequeno' })
    ok('(18/12) sob executor com slug divergente: recusa do mesmo jeito', divergente.erro && divergente.texto.includes('não começa daqui') && estadoDe(registrada) === 'registrada')
    // Igual ao slug da abertura passa da guarda (a ferramenta segue e recusa pelo que já recusava: há outra atividade viva — a origem).
    process.env.MIKOSHI_ASSUMIR_SLUG = registrada
    const igual = await LE.chamarCompleto('assumir_atividade', { slug: registrada, tipo: 'investigacao', porte: 'pequeno' })
    ok('(18/12) sob executor com o slug da abertura: a guarda deixa passar (a recusa que sobra é a de sempre, a origem ainda viva)', igual.erro && !igual.texto.includes('própria instância') && igual.texto.includes('já existe uma atividade ativa'), JSON.stringify(igual))
    delete process.env.MIKOSHI_EXECUTOR
    delete process.env.MIKOSHI_ASSUMIR_SLUG
    const semExecutor = await LE.chamarCompleto('assumir_atividade', { slug: registrada, tipo: 'investigacao', porte: 'pequeno' })
    ok('(18/12) sem executor a guarda não existe: a recusa é só a de sempre', semExecutor.erro && !semExecutor.texto.includes('própria instância') && semExecutor.texto.includes('já existe uma atividade ativa'))
  } finally {
    if (antes.e === undefined) delete process.env.MIKOSHI_EXECUTOR
    else process.env.MIKOSHI_EXECUTOR = antes.e
    if (antes.s === undefined) delete process.env.MIKOSHI_ASSUMIR_SLUG
    else process.env.MIKOSHI_ASSUMIR_SLUG = antes.s
    LE.limpar()
  }
  // A lição da Arquiteta no fechamento: fora do executor vai para a fila da régua; sob executor, para a pasta da atividade (a fila morreria
  // com a instância), no formato que o pós-fechamento lê, e sem repetir a linha na segunda chamada.
  const homeL = mkdtempSync(join(tmpdir(), 'licoes-exec-'))
  try {
    const viva = join(homeL, 'atividades', 'rein-x')
    mkdirSync(viva, { recursive: true })
    const base = { home: homeL, apelido: 'rein', slug: 'rein-x', pastaViva: viva, pastaNoBacklog: join(homeL, 'backlog', 'rein-x'), teste: false, itens: [{ tipo: 'texto', texto: 'a ferramenta recusou sem dizer o porquê' }], agora: new Date(2026, 11, 18, 10) }
    fechamento.gravarLicoesDaConclusao(base)
    ok('(18/12) lição da conclusão sem executor: na fila da régua, como sempre, e nada na pasta da atividade', readFileSync(join(homeL, 'regua', 'licoes', 'rein.md'), 'utf8').includes('- 2026-12-18 · rein-x · fechamento: ') && !existsSync(join(viva, 'observacoes', 'licoes.md')))
    rmSync(join(homeL, 'regua'), { recursive: true, force: true })
    fechamento.gravarLicoesDaConclusao({ ...base, executor: true })
    fechamento.gravarLicoesDaConclusao({ ...base, executor: true })
    const doArquivo = readFileSync(join(viva, 'observacoes', 'licoes.md'), 'utf8')
    ok('(18/12) lição da conclusão sob executor: em observacoes/licoes.md da atividade, uma linha no formato da fila, sem repetir, e a régua da instância fica sem nada', doArquivo.startsWith('- 2026-12-18 · rein-x · fechamento: ') && doArquivo.trim().split('\n').length === 1 && !existsSync(join(homeL, 'regua')), doArquivo)
    const P = await import(pathToFileURL(join(process.cwd(), 'ponte', 'pos-fechamento.mjs')).href)
    ok('(18/12) o pós-fechamento lê o mesmo arquivo (o nome é o que ele procura)', typeof P.posFechamento === 'function' && readFileSync(join(process.cwd(), 'ponte', 'pos-fechamento.mjs'), 'utf8').includes("'observacoes', 'licoes.md'"))
  } finally {
    rmSync(homeL, { recursive: true, force: true })
  }
}

if (falhas) {
  console.log(`\n${falhas} falha(s)`)
  process.exit(1)
}
console.log('\ntudo certo')
process.exit(0)
