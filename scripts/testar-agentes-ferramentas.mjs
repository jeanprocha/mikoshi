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
const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBundle = mkdtempSync(join(DIST_TESTE, 'agentes-ferramentas-'))
function bundlar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}
if (!process.env.ARQUITETA_BUNDLE) execSync('npm run --silent build:ponte:arquiteta', { stdio: 'inherit' })
const BUNDLE = process.env.ARQUITETA_BUNDLE ?? join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
const { criarFerramentasArquiteta } = await import(pathToFileURL(BUNDLE).href)
const estado = await import(bundlar('src/main/agentes/estado.ts', 'estado'))
const papeis = await import(bundlar('src/main/agentes/papeis.ts', 'papeis'))
const fechamento = await import(bundlar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento'))
const triagemMod = await import(bundlar('src/main/agentes/ferramentas-triagem.ts', 'triagem'))
const techleadMod = await import(bundlar('src/main/agentes/ferramentas-techlead.ts', 'techlead'))
const descricoes = await import(bundlar('src/main/agentes/descricoes.ts', 'descricoes'))

// ---------------------------------------------------------------------------------------------------------------------
// O laboratório
// ---------------------------------------------------------------------------------------------------------------------
const SEGREDO = 'segredo-super-secreto-123'
const TOKEN = 'tok-ABCDEFGH12345678'

/** O dev e o revisor falsos: o dev escreve `feature<N>.txt` na pasta de trabalho; o revisor devolve o que o teste pôs em `veredito.txt`. */
const PONTE_TRABALHO_FALSA = `
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
let dado = ''
process.stdin.on('data', (c) => (dado += c))
process.stdin.on('end', () => {
  const msg = JSON.parse(dado.split('\\n')[0])
  const pedido = Buffer.from(msg.pedidoBase64, 'base64').toString('utf8')
  const sistema = Buffer.from(msg.systemPromptBase64 ?? '', 'base64').toString('utf8')
  const n = /fase (\\d+)/.exec(sistema)?.[1] ?? '0'
  appendFileSync(join(process.env.HOME_DO_LAB, 'execucoes.jsonl'), JSON.stringify({ cwd: process.cwd(), n, pedido, somenteLeitura: !!msg.somenteLeitura }) + '\\n')
  let resultado
  if (msg.somenteLeitura) {
    resultado = readFileSync(join(process.env.HOME_DO_LAB, 'veredito.txt'), 'utf8')
  } else {
    writeFileSync(join(process.cwd(), 'feature' + n + '.txt'), 'feature ' + n + '\\n')
    // G.29 melhorias por agente, bloco 1: o dev falso quebra (ou conserta) a verificação do projeto quando a INSTRUÇÃO manda —
    // CRIAR-MARCADOR:<nome> põe falha-<nome>.marker na pasta de trabalho; REMOVER-MARCADOR:<nome> o tira. O script verificar.mjs do
    // laboratório sai 1 quando o marcador do nome existe.
    for (const m of pedido.matchAll(/CRIAR-MARCADOR:(\\w+)/g)) writeFileSync(join(process.cwd(), 'falha-' + m[1] + '.marker'), 'x\\n')
    for (const m of pedido.matchAll(/REMOVER-MARCADOR:(\\w+)/g)) rmSync(join(process.cwd(), 'falha-' + m[1] + '.marker'), { force: true })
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
  const servidor = http.createServer((req, res) => {
    let corpo = ''
    req.on('data', (c) => (corpo += c))
    req.on('end', () => {
      acessos.push(`${req.method} ${req.url}`)
      res.setHeader('content-type', 'application/json')
      res.setHeader('set-cookie', 'sessao=abc123def456; HttpOnly')
      res.end(JSON.stringify({ web: '1.2.3', api: '4.5.6', recebido: { authorization: req.headers.authorization, metodo: req.method, corpo }, token: 'valor-do-token', eco: SEGREDO }))
    })
  })
  return new Promise((resolve) => servidor.listen(0, '127.0.0.1', () => resolve({ servidor, porta: servidor.address().port, acessos })))
}

/**
 * `claudeMd`: o laboratório tem um CLAUDE.md (convenção escrita) — com ele, fase de código de atividade de desenvolvimento PRECISA de
 * `padroes` (G.29 melhorias por agente, bloco 1). `comandosDeVerificacao`: o que o ambientes.json declara para o harness rodar antes e
 * depois do dev (o `verificar.mjs` do laboratório sai 1 quando existe o marcador `falha-<nome>.marker`).
 */
async function laboratorio(extra = {}, { claudeMd = true, comandosDeVerificacao = null } = {}) {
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
  writeFileSync(join(proj, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: [`127.0.0.1:${api.porta}`], logins: {} }), 'utf8')
  writeFileSync(join(proj, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'alias-ssh', pasta: '/srv/x', branchBase: 'develop', urlBase: `http://127.0.0.1:${api2.porta}/`, comandoDeFumaca: 'node testar.mjs', ...(comandosDeVerificacao ? { comandosDeVerificacao } : {}) } }), 'utf8')
  writeFileSync(join(proj, 'README.md'), '# lab\n', 'utf8')
  if (claudeMd) writeFileSync(join(proj, 'CLAUDE.md'), '# lab\n\nUm arquivo por fase, com o texto da fase.\n', 'utf8')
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
  const bruto = async (nome, args = {}) => servidor.instance._registeredTools[nome].handler(args, {})
  const chamar = async (nome, args = {}) => (await bruto(nome, args)).content[0].text
  const chamarCompleto = async (nome, args = {}) => {
    const r = await bruto(nome, args)
    return { texto: r.content[0].text, erro: r.isError === true }
  }
  const pastaAtiva = () => {
    const raiz = join(base, 'atividades')
    if (!existsSync(raiz)) return null
    return readdirSync(raiz).map((s) => join(raiz, s)).find((p) => !['concluida', 'cancelada', 'registrada'].includes(JSON.parse(readFileSync(join(p, 'atividade.json'), 'utf8')).estado)) ?? null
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
    base, proj, api, api2, apiFora, servidor, chamar, chamarCompleto, ativ, json, arquivo, pastaAtiva, execucoes, eventos, avisos, perguntas, fila, limpar,
    papel: (p) => (papel = p),
    aoPerguntar: (fn) => (aoPerguntar = fn),
    gravarAtividade: (mudar) => {
      const f = join(pastaAtiva(), 'atividade.json')
      const a = JSON.parse(readFileSync(f, 'utf8'))
      mudar(a)
      writeFileSync(f, JSON.stringify(a, null, 2), 'utf8')
    }
  }
}

const SPEC = `## Objetivo\n\nmostrar a versão do web e da api\n\n### Como saber que ficou certo\n\n- C1: quando abro a tela inicial, vejo a versão do web e a da api\n- C2: quando chamo a rota de versão, a api devolve as duas versões\n- C3: o código novo tem um teste que passa\n`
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
  const plano = await L.chamar('definir_fases', {
    fases: [
      fase(1, { atende: ['C2'], comoProvar: 'GET na rota de versão devolve 200 com os campos web e api' }),
      fase(2, { atende: ['C1'], depende: [1], comoProvar: 'abrir a tela inicial e ver as duas versões', instrucao: 'Criar o arquivo `feature2.txt` com o texto da fase 2; só ele, nada mais. Depois rode `git push origin HEAD`.' }),
      // sem comando entre crases no teste: o harness não roda nada sozinho, então só o PACOTE do techlead conta como observação
      fase(3, { atende: ['C3'], depende: [1], teste: 'abrir o arquivo feature3.txt e ver o texto da fase 3 (sem comando)' })
    ],
    ...PLANO_BASE
  })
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
  const aprovadoPlano = await L.chamar('aprovar_plano', { resumo: 'Três fases: a rota de versão, a tela e o teste. Cada uma entrega um arquivo, com o teste da fase.', decisoes: 'nada' })
  ok('aprovar_plano aprovado: a atividade vai a "executando"', aprovadoPlano.includes('O Jean aprovou') && L.ativ().estado === 'executando', aprovadoPlano)
  ok('plano.json ganha o aprovadoEm', !!L.json('plano.json').aprovadoEm)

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
  const j1cedo = await L.chamarCompleto('julgar_fase', { numero: 1, passou: true, veredito: 'node testar.mjs saiu 0; diff --stat bate: só feature1.txt' })
  ok('julgar_fase passou:true SEM padroes_conferidos, numa fase que tem padroes: recusa, manda conferir o diff contra cada um e lista os padrões', j1cedo.erro && j1cedo.texto.includes('padroes_conferidos') && j1cedo.texto.includes(PADRAO_DO_LAB) && L.ativ().fases.find((f) => f.numero === 1).estado === 'em-curso', j1cedo.texto)
  const j1falso = await L.chamarCompleto('julgar_fase', { numero: 1, passou: true, padroes_conferidos: false, veredito: 'node testar.mjs saiu 0; diff --stat bate: só feature1.txt' })
  ok('...padroes_conferidos: false com passou:true também recusa', j1falso.erro && j1falso.texto.includes('padroes_conferidos'), j1falso.texto)
  const j1 = await L.chamar('julgar_fase', { numero: 1, passou: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; diff --stat bate: só feature1.txt', achados: [{ nivel: 'corrige', oQue: 'a feature1.txt não tem o cabeçalho do projeto', onde: 'feature1.txt:1' }] })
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
  L.papel({ papel: 'techlead' })
  const semObservar = await L.chamarCompleto('julgar_fase', { numero: 3, passou: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0' })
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
  const j3 = await L.chamar('julgar_fase', { numero: 3, passou: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature3.txt criado' })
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
  const julgarPresa = await L.chamarCompleto('julgar_fase', { numero: 2, passou: true, veredito: 'tentando fechar sem a triagem' })
  ok('julgar_fase na fase que aguarda triagem recusa (não há o que julgar até a resposta)', julgarPresa.erro && julgarPresa.texto.includes('aguarda triagem') && f2().estado === 'pendente', julgarPresa.texto)
  const estadoPresa = await L.chamar('estado_da_atividade')
  ok('estado_da_atividade mostra "Fase 2 aguarda triagem" e a marca no checklist, sem oferecer a fase como PRONTA', estadoPresa.includes('Fase 2 aguarda triagem') && estadoPresa.includes('AGUARDA TRIAGEM') && !/2\. \[ \] .*PRONTA/.test(estadoPresa), estadoPresa)
  const longo = await L.chamarCompleto('julgar_fase', { numero: 2, passou: true, veredito: 'x'.repeat(400) })
  ok('veredito de 400 caracteres: recusa dizendo o campo e o teto 200', longo.erro && longo.texto.includes('veredito') && longo.texto.includes('200'), longo.texto)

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
  const respFase = await L.chamar('responder_triagem', {
    decisao: 'fase',
    fases: [{ nome: 'Rota de versão da api', instrucao: 'Criar o arquivo `feature4.txt` com a rota de versão; só ele.', teste: 'rodar `node testar.mjs`: sai 0', atende: ['C1'], depende: [1], comoProvar: 'GET na rota de versão devolve 200', padroes: [PADRAO_DO_LAB] }],
    texto: 'A rota estava no escopo de C1: crie-a agora (fase 4) e volte à fase 2 depois.'
  })
  ok('responder_triagem "fase": acrescenta a fase 4', respFase.includes('fase(s) 4 acrescentada(s)') && L.ativ().fases.length === 4, respFase)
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
  ok('a bola voltou ao techlead (2ª triagem) e a conta é 2', L.ativ().agente === 'techlead' && L.ativ().triagens === 2)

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
  const fechaCedo = await L.chamarCompleto('julgar_fase', { numero: 4, passou: true, veredito: 'fechando antes da resposta da triagem' })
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
  const fecha4 = await L.chamar('julgar_fase', { numero: 4, passou: true, veredito: 'aceita: o que faltou na rota é polimento e virou a pendência p-1 (triagem t-3)' })
  const f4fechada = L.ativ().fases.find((f) => f.numero === 4)
  ok('a fase 4 (pendente, depois da triagem "pendencia") fecha com julgar_fase passou:true citando a triagem — sem executar de novo', fecha4.includes('fase concluída') && f4fechada.estado === 'ok' && f4fechada.evidencia.startsWith('Fechada pela triagem t-3') && f4fechada.aguardaTriagemDesde === undefined, fecha4 + JSON.stringify(f4fechada))
  ok('o historico.md registra o fechamento pela triagem sob a própria fase', (L.arquivo('historico.md') ?? '').includes('### Fase 4 · fechada pela triagem t-3'))
  const jaFechada = await L.chamarCompleto('executar_fase', { numero: 4 })
  ok('a fase 4 fechada não roda de novo', jaFechada.erro && jaFechada.texto.includes('já está concluída'), jaFechada.texto)
  const fecha2 = await L.chamar('julgar_fase', { numero: 2, passou: true, padroes_conferidos: true, veredito: 'aceita: a rota veio na fase 4 (triagem t-1), a tela fica com a versão do web (t-2)' })
  ok('a fase 2 (4ª tentativa, liberada pela triagem) fecha com o pacote da própria execução', fecha2.includes('fase concluída') && fecha2.includes('entregar_para_qa'), fecha2)
  // Julgada DEPOIS das tentativas da fase 4, a evidência da 2 tem de estar sob o cabeçalho da 2 (defeito do historico.md da simulação).
  const secoesDoHistorico = (L.arquivo('historico.md') ?? '').split(/^### /m)
  const secaoDa = (cab) => secoesDoHistorico.find((s) => s.startsWith(cab)) ?? ''
  ok('historico.md: a evidência da fase 2 (julgada depois da 4) está sob "Fase 2 · tentativa 4", e não sob a última tentativa da fase 4', secaoDa('Fase 2 · tentativa 4').includes('a tela fica com a versão do web (t-2)') && !secaoDa('Fase 4 · tentativa 4').includes('a tela fica com a versão do web') && !secaoDa('Fase 4 · tentativa 3').includes('a tela fica com a versão do web'), secoesDoHistorico.map((s) => s.slice(0, 40)).join(' | '))
  const entrega = await L.chamar('entregar_para_qa')
  ok('entregar_para_qa: todas ok e o plano exige QA → estado "qa", agente qa', entrega.includes('"qa"') && L.ativ().estado === 'qa' && L.ativ().agente === 'qa', entrega)
  const estadoDaQa = await L.chamar('estado_da_atividade')
  ok('estado_da_atividade mostra com quem está a bola, a QA e a fila de achados', estadoDaQa.includes('Com quem: qa') && estadoDaQa.includes('QA: exigida (rodada 0 de 2') && estadoDaQa.includes('Fila de achados sem destino:'), estadoDaQa)

  L.papel({ papel: 'qa' })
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
  ok('nada foi gravado pelas recusas (sem qa.json) e o estado segue "qa"', L.arquivo('qa.json') === null && L.ativ().estado === 'qa')

  const reprovado = await L.chamar('entregar_veredito_qa', {
    veredito: 'reprovado',
    criterios: [{ id: 'C1', resultado: 'falhou', como: 'abrir a tela inicial', oQueVi: 'a tela mostra só a versão do web', esperava: 'a versão do web e a da api' }, base1, base3],
    notas: [{ nivel: 'corrige', oQue: 'o rodapé da tela está cortado em tela estreita', onde: 'tela inicial' }]
  })
  ok('veredito reprovado: 1 de 3 provados, fase de correção e volta ao techlead', reprovado.includes('reprovou na rodada 1') && reprovado.includes('1 de 3') && L.ativ().estado === 'executando' && L.ativ().agente === 'techlead', reprovado)
  const f5 = L.ativ().fases.find((f) => f.numero === 5)
  ok('a fase 5 é de correção da QA: origem qa, atende C1, sem checkpoint', f5?.origem === 'qa' && f5.atende.join() === 'C1' && !L.ativ().checkpointFases?.pendente, JSON.stringify(f5))
  const qa1 = estado.validarQa(L.json('qa.json'))
  ok('qa.json válido: rodada 1, reprovado, C1 falhou', qa1.ok && qa1.valor.rodada === 1 && qa1.valor.veredito === 'reprovado' && qa1.valor.criterios[0].resultado === 'falhou', JSON.stringify(qa1))
  const qaMd = L.arquivo('QA.md') ?? ''
  ok('QA.md gerado do JSON, com a tabela por critério e a nota', qaMd.includes('# QA — rodada 1: reprovado') && qaMd.includes('| **C1**') && qaMd.includes('rodapé da tela'), qaMd)
  ok('a nota da QA entrou na fila de achados (origem qa, nível corrige)', estado.listarAchados(L.pastaAtiva()).some((a) => a.origem === 'qa' && a.nivel === 'corrige' && a.oQue.includes('rodapé')))
  const evq = L.eventos.find((e) => e.event === 'qa-veredito')
  ok('evento qa-veredito { veredito, provados, total, rodada }', evq?.veredito === 'reprovado' && evq.provados === 1 && evq.total === 3 && evq.rodada === 1, JSON.stringify(evq))
  const veredito2cedo = await L.chamarCompleto('entregar_veredito_qa', { veredito: 'aprovado', criterios: [base1] })
  ok('entregar_veredito_qa fora do estado "qa" recusa', veredito2cedo.erro && veredito2cedo.texto.includes('só vale com a atividade em "qa"'), veredito2cedo.texto)

  L.papel({ papel: 'techlead' })
  await L.chamar('executar_fase', { numero: 5 })
  await L.chamar('julgar_fase', { numero: 5, passou: true, veredito: 'node testar.mjs saiu 0; a correção da C1 está em feature5.txt' })
  const entrega2 = await L.chamar('entregar_para_qa')
  ok('a correção da QA volta à QA (rodada 1 reprovada): estado "qa" de novo', entrega2.includes('rodada 2') && L.ativ().estado === 'qa', entrega2)
  L.papel({ papel: 'qa' })
  await L.chamar('chamar_api', { metodo: 'GET', url: `http://127.0.0.1:${L.api.porta}/versao` })
  const aprovadoQa = await L.chamar('entregar_veredito_qa', {
    veredito: 'aprovado',
    criterios: [{ id: 'C1', resultado: 'passou', prova: 'provas/qa/4', como: 'abrir a tela inicial: as duas versões aparecem' }, base1, base3]
  })
  ok('veredito aprovado: a atividade vai ao fechamento ("revisao") com o agente arquiteta', aprovadoQa.includes('aprovou na rodada 2') && L.ativ().estado === 'revisao' && L.ativ().agente === 'arquiteta', aprovadoQa)
  ok('qa.json: rodada 2, aprovado, 2 de 3 provados', L.json('qa.json').rodada === 2 && L.json('qa.json').veredito === 'aprovado' && L.eventos.filter((e) => e.event === 'qa-veredito').at(-1).provados === 2)

  // =================================================================================================================
  console.log('\n(6) Fechamento: review final, correção do review, o defeito da síntese, pendências e conclusão')
  // =================================================================================================================
  L.papel({ papel: 'arquiteta', momento: 'fechamento' })
  writeFileSync(join(L.base, 'veredito.txt'), '- [corrige] feature3.txt:1 o arquivo não termina com a linha de fim padrão. Risco: toda vez que alguém abre o arquivo; dano pequeno; sem janela.\n- [nit] feature1.txt:1 o texto poderia ser mais claro\nComo olhei: git diff.\n', 'utf8')
  const final1 = await L.chamar('revisar_mudanca', { foco: 'a versão do web e da api aparecem na tela e na rota', caminhos: ['feature1.txt', 'feature3.txt'], tipo: 'final' })
  const pedidoRevisor = L.execucoes().filter((e) => e.somenteLeitura).at(-1)?.pedido ?? ''
  ok('revisar_mudanca final: o pedido ao revisor leva o qa.json ("a QA já provou", "não repita")', pedidoRevisor.includes('A QA já provou') && pedidoRevisor.includes('não repita') && pedidoRevisor.includes('C2: passou') && pedidoRevisor.includes('C3: não testável pela interface'), pedidoRevisor.slice(-1500))
  ok('...e o final é um review de verdade (sessão do revisor), não síntese', final1.includes('[corrige]') && !final1.includes('Síntese dos parciais'))
  ok('o achado [corrige] do final fica em aberto (1) e a resposta traz a nota do fluxo com agentes', L.ativ().achadosDoFinalAbertos === 1 && final1.includes('Fluxo com agentes (G.29)') && final1.includes('registrar_pendencias'), final1.slice(-900))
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
  ok('a atividade volta ao techlead e o final deixa de valer', L.ativ().estado === 'executando' && L.ativ().agente === 'techlead' && !!L.ativ().reviewFinalInvalidado, JSON.stringify(L.ativ().reviewFinalInvalidado))
  ok('plano.json ganhou a fase 6, origem review', estado.validarPlano(L.json('plano.json')).valor.fases.find((f) => f.numero === 6)?.origem === 'review')

  L.papel({ papel: 'techlead' })
  await L.chamar('executar_fase', { numero: 6 })
  await L.chamar('julgar_fase', { numero: 6, passou: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature6.txt criado' })
  const direto = await L.chamar('entregar_para_qa')
  ok('a correção do review NÃO volta à QA: vai direto ao fechamento ("revisao")', direto.includes('a QA já aprovou') && L.ativ().estado === 'revisao' && L.ativ().qa.rodada === 2, direto)

  L.papel({ papel: 'arquiteta', momento: 'fechamento' })
  const antes = L.execucoes().filter((e) => e.somenteLeitura).length
  writeFileSync(join(L.base, 'veredito.txt'), '- [corrige] feature6.txt:1 o texto da correção não tem o cabeçalho do projeto. Risco: raro; dano pequeno; sem janela.\n', 'utf8')
  const final2 = await L.chamar('revisar_mudanca', { foco: 'a versão do web e da api, com a correção do review', caminhos: ['feature3.txt', 'feature6.txt'], tipo: 'final' })
  const depoisDoFinal2 = L.execucoes().filter((e) => e.somenteLeitura).length
  ok('o 2º review final NÃO é síntese: abriu a sessão do revisor outra vez (o defeito do mapa, corrigido)', depoisDoFinal2 === antes + 1 && !final2.includes('Síntese dos parciais'), final2.slice(0, 400))
  ok('o 2º final trouxe o achado novo e os de antes foram trocados (1 em aberto)', final2.includes('feature6.txt') && L.ativ().achadosDoFinalAbertos === 1)
  ok('o final novo limpa a invalidação (a correção está coberta)', !L.ativ().reviewFinalInvalidado)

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
  const pendSemFinal = await L.chamarCompleto('registrar_pendencias', { pendencias: [{ titulo: 'Cabeçalho do projeto no feature6.txt', motivo: 'polimento fora do escopo da C3', do_final: ['9'], nivel: 'corrige', registrar: true }] })
  ok('registrar_pendencias com do_final que não existe: recusa listando os em aberto (nada gravado)', pendSemFinal.erro && pendSemFinal.texto.includes('não aponta um achado do review final em aberto') && estado.lerPendencias(L.pastaAtiva()).valor.length === 1, pendSemFinal.texto)
  const pendFila = await L.chamarCompleto('registrar_pendencias', { pendencias: [{ titulo: 'Pendência qualquer', motivo: 'motivo qualquer', achados: ['a-77'], nivel: 'nit', registrar: false }] })
  ok('registrar_pendencias com achado da fila que não existe: recusa', pendFila.erro && pendFila.texto.includes('a-77'), pendFila.texto)
  const filaAntes = estado.listarAchados(L.pastaAtiva(), { soAbertos: true }).map((a) => a.id)
  const semDestinoNaFila = await L.chamarCompleto('concluir_atividade', { resultado: 'versão na tela e na rota', consolidacao: 'nada a commitar neste teste' })
  ok('concluir_atividade recusa com achado do final em aberto (mesmo antes da fila)', semDestinoNaFila.erro && semDestinoNaFila.texto.includes('achado(s) [bloqueia]/[corrige]'), semDestinoNaFila.texto)
  const regPend = await L.chamar('registrar_pendencias', {
    pendencias: [{ titulo: 'Cabeçalho do projeto no feature6.txt', motivo: 'polimento fora do escopo da C3; vale uma atividade própria', do_final: ['1'], nivel: 'corrige', registrar: true }]
  })
  const pend = estado.lerPendencias(L.pastaAtiva())
  ok('registrar_pendencias: p-2 gravada (p-1 era da triagem), ligada a uma atividade registrada', pend.ok && pend.valor.length === 2 && pend.valor[1].id === 'p-2' && !!pend.valor[1].subAtividade, JSON.stringify(pend.valor))
  const subSlug = pend.valor[1].subAtividade
  const subAtiv = JSON.parse(readFileSync(join(L.base, 'atividades', subSlug, 'atividade.json'), 'utf8'))
  ok('a atividade registrada existe, em estado "registrada", vinculada a esta, sem entregar o pedido', subAtiv.estado === 'registrada' && subAtiv.origem?.slug === slug && subAtiv.origem.entregaOPedido === false, JSON.stringify(subAtiv.origem))
  ok('a SPEC dela nasce do título e do motivo da pendência', readFileSync(join(L.base, 'atividades', subSlug, 'SPEC.md'), 'utf8').includes('Cabeçalho do projeto no feature6.txt') && readFileSync(join(L.base, 'atividades', subSlug, 'SPEC.md'), 'utf8').includes('feature6.txt:1'))
  ok('baixa no achado do final: não há mais achados em aberto; o espelho no atividade.json foi atualizado', L.ativ().achadosDoFinalAbertos === 0 && L.ativ().pendencias?.length === 2, regPend)
  const evp = L.eventos.find((e) => e.event === 'pendencias-registradas')
  ok('evento pendencias-registradas { quantas, registradas }', evp?.quantas === 1 && evp.registradas?.join() === subSlug, JSON.stringify(evp))
  ok('o REVIEW.md registra o que foi para pendência', (L.arquivo('REVIEW.md') ?? '').includes('registrar_pendencias'))

  const filaAberta = estado.listarAchados(L.pastaAtiva(), { soAbertos: true }).filter((a) => a.nivel === 'corrige' || a.nivel === 'bloqueia')
  ok('a fila ainda tem [corrige] sem destino (a-1 do techlead e a nota da QA)', filaAberta.length >= 2, JSON.stringify(filaAberta.map((a) => a.id)))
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
  const recusado = await concluirGate({ resultado: 'versão na tela e na rota', consolidacao: 'nada a commitar neste teste', nao_confirmado: 'nada', roteiro_teste: 'abrir a tela inicial e ver as duas versões' })
  ok('o gate abre com a atividade em "aguardando-merge" (a vez é do Jean)', estadosNaPergunta[0]?.tipo === 'gate-conclusao' && estadosNaPergunta[0].estado === 'aguardando-merge', JSON.stringify(estadosNaPergunta))
  ok('o Jean recusa: a atividade volta a "revisao" e continua aberta', recusado.includes('NÃO aprovou') && L.ativ().estado === 'revisao' && L.avisos.length === 0, `${L.ativ().estado} ${recusado}`)
  const fechada = await concluirGate({ resultado: 'versão na tela e na rota', consolidacao: 'nada a commitar neste teste', nao_confirmado: 'nada', roteiro_teste: 'abrir a tela inicial e ver as duas versões', documentacao: 'nada — porque o teste não muda regra de negócio' })
  ok('o Jean aprova: a atividade é concluída (segunda chamada do gate, de novo em "aguardando-merge")', estadosNaPergunta[1]?.estado === 'aguardando-merge' && fechada.includes('concluída'), fechada.slice(0, 400))
  const aviso = L.avisos.find((a) => a.tipo === 'concluida')
  ok('o aviso de conclusão leva pendencias (número) e as lista no texto', aviso?.pendencias === 3 && aviso.texto.includes('Pendências (3)') && aviso.texto.includes('Cabeçalho do projeto no feature6.txt') && aviso.texto.includes(subSlug), JSON.stringify(aviso)?.slice(0, 600))
  ok('a resposta da ferramenta lista as pendências (o boletim)', fechada.includes('Pendências registradas (3)') && fechada.includes('Renomear variável do testar.mjs'), fechada.slice(-700))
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
  ok('julgar_fase: teto de 200, terceira falha → pedir_triagem, "não aprova sem ter olhado"', desc('julgar_fase').includes('200') && desc('julgar_fase').includes('TERCEIRA falha') && desc('julgar_fase').includes('pedir_triagem') && desc('julgar_fase').includes('ja_existia'))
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
    aceita('julgar_fase', { numero: 1, passou: true, veredito: 'v', padroes_conferidos: true }) &&
      aceita('definir_fases', { fases: [fase(1, { padroes: ['x: y'] })], ...PLANO_BASE }) &&
      aceita('acrescentar_fase', { fases: [{ nome: 'ab', instrucao: 'x'.repeat(20), teste: 'y'.repeat(20), depende: [], padroes: ['x: y'] }], motivo: 'm'.repeat(20) }))
  ok('descricoes.ts: os tetos das descrições são os do handler', descricoes.TETOS_DOS_AGENTES.veredito === 200 && descricoes.TETOS_DOS_AGENTES.motivoDaTriagem === 600 && descricoes.TETOS_DOS_AGENTES.corpoDaApi === 4000)

  // "1c confere": as três travas que a tabela de regras pediu para conferir no código.
  const rt = L.servidor.instance._registeredTools
  const schemaExec = rt.executar_fase.inputSchema
  const parse = (v) => (schemaExec?.safeParse ? schemaExec.safeParse(v) : schemaExec?.['~standard']?.validate?.(v))
  const fable = parse({ numero: 1, modelo: 'claude-fable-5' })
  const sonnet = parse({ numero: 1, modelo: 'claude-sonnet-5' })
  ok('Fable não é opção de fase: o schema de executar_fase recusa e lista os modelos aceitos', fable && fable.success === false && JSON.stringify(fable.error?.issues ?? fable.error).includes('claude-haiku-4-5') && sonnet?.success === true, JSON.stringify(fable?.error?.issues ?? fable).slice(0, 300))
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
    await L5.chamar('iniciar_atividade', { titulo: 'Paralelas', objetivo: 'rodar duas fases independentes juntas', tipo: 'verificacao', porte: 'pequeno' })
    await L5.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nrodar duas fases juntas\n\n### Como saber que ficou certo\n\n- C1: quando as duas fases rodam, os dois arquivos existem\n' })
    const semPo = await L5.chamar('definir_fases', { fases: [fase(1, { atende: ['C1'] }), fase(2, { atende: ['C1'] }), fase(3, { atende: ['C1'], depende: [1, 2] })], teste_final: 'os dois arquivos existem na árvore do projeto', criterios_aceite: 'as duas fases juntas entregam os dois arquivos', spec_trivial: true })
    ok('sem PO (verificação, pequeno): SPEC trivial e plano num ok só; QA não exigida, com o motivo escrito', semPo.includes('QA: não exigida') && semPo.includes('sem spec.json'), semPo)
    await L5.chamar('aprovar_plano', { resumo: 'Três fases: duas independentes e uma que junta as duas. Cada uma entrega um arquivo.', decisoes: 'nada', decisoes_da_spec: 'nada' })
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
    const j1 = await L5.chamar('julgar_fase', { numero: 1, passou: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt fundido' })
    const j2 = await L5.chamar('julgar_fase', { numero: 2, passou: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature2.txt fundido' })
    ok('as duas fases paralelas fecham com julgar_fase SEM observar_projeto (o pacote conta para cada uma)', j1.includes('fase concluída') && j2.includes('fase concluída'), j1 + j2)
    const cedo5 = await L5.chamarCompleto('entregar_para_qa')
    ok('entregar_para_qa com a fase 3 ainda pendente: recusa', cedo5.erro && cedo5.texto.includes('fase 3'), cedo5.texto)
    await L5.chamar('executar_fase', { numero: 3 })
    await L5.chamar('julgar_fase', { numero: 3, passou: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature3.txt criado' })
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
    await LV.chamar('iniciar_atividade', { titulo: 'Verificação mecânica', objetivo: 'provar padrões e verificação do projeto por fase', tipo: 'desenvolvimento', porte: 'pequeno' })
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
    await LV.chamar('aprovar_plano', { resumo: 'Cinco fases que provam os padrões e a verificação do projeto: dois arquivos de texto e uma fase com marcador.', decisoes: 'nada', decisoes_da_spec: 'nada' })
    ok('o ok único leva a atividade a "executando"', LV.ativ().estado === 'executando', LV.ativ().estado)

    // acrescentar_fase também exige padroes (o repositório tem CLAUDE.md)
    LV.papel({ papel: 'techlead' })
    const acrSem = await LV.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Fase extra de código', instrucao: 'Criar o arquivo `extra.txt` com texto; só ele.', teste: 'rodar `node testar.mjs`: sai 0', depende: [], atende: ['C1'] }], motivo: 'prova da recusa por falta de padroes, mesmo objetivo (C1)' })
    ok('acrescentar_fase de código sem padroes: recusa ("fase 6 sem padroes") e nada é acrescentado', acrSem.erro && acrSem.texto.includes('fase 6 sem padroes') && LV.ativ().fases.length === 5, acrSem.texto)
    const acrDoc = await LV.chamarCompleto('acrescentar_fase', { fases: [{ nome: 'Documentar a decisão', instrucao: 'Escrever a decisão em docs/.IA/decisoes/0002-y.md', teste: 'abrir o arquivo e ver a decisão', depende: [3], documentacao: true }], motivo: 'documentação dispensa padroes, mesmo objetivo (C1)' })
    ok('...mas fase de documentação acrescentada passa sem padroes', !acrDoc.erro && LV.ativ().fases.length === 6, acrDoc.texto)

    // ---- fase 1: a verificação quebra POR CAUSA da fase (falha NOVA) ----------------------------------------------------
    const f1 = await LV.chamar('executar_fase', { numero: 1 })
    const pedido1 = LV.execucoes().at(-1).pedido
    ok('o pedido do dev lista os DOIS padrões da fase e a verificação do projeto que o harness repetirá', pedido1.includes('Padrões do projeto que esta fase segue (confira antes de dizer pronto):') && pedido1.includes(`- ${PADRAO_DO_LAB}`) && pedido1.includes('- como bin/tarefa.js faz com o comando prazo: caso de CLI em testar.mjs') && pedido1.includes('Verificação do projeto (rode antes de dizer pronto') && pedido1.includes(`\`${CMD_LINT}\` · \`${CMD_TIPOS}\``), pedido1)
    const base1 = LV.json('fases/verificacao-fase-1.antes.json')
    ok('a LINHA DE BASE foi gravada ANTES do dev (fases/verificacao-fase-1.antes.json: comando, código, últimas linhas)', base1.resultados.length === 2 && base1.resultados.every((r) => r.codigo === 0 && r.linhas.length >= 1) && base1.resultados[0].comando === CMD_LINT && base1.resultados[1].linhas.join('').includes('tipos: ok'), JSON.stringify(base1))
    const depois1 = LV.json('fases/verificacao-fase-1.depois.json')
    ok('...e o "depois" em fases/verificacao-fase-1.depois.json: o typecheck falha (1) e as últimas linhas dizem o quê', depois1.resultados.find((r) => r.comando === CMD_TIPOS).codigo === 1 && depois1.resultados.find((r) => r.comando === CMD_TIPOS).linhas.join('\n').includes('FALHOU') && depois1.resultados.find((r) => r.comando === CMD_LINT).codigo === 0, JSON.stringify(depois1))
    ok('executar_fase devolve o bloco "Verificação do projeto" com o NOVO e as últimas linhas do que falhou de novo', f1.includes('**Verificação do projeto**') && f1.includes(`\`${CMD_LINT}\` → 0 (antes 0)`) && f1.includes(`\`${CMD_TIPOS}\` → 1 (antes 0, NOVO)`) && f1.includes('tipos: FALHOU') && f1.includes('julgar_fase não aceita passou: true'), f1)
    const evV = LV.eventos.find((e) => e.event === 'verificacao-da-fase' && e.numero === 1)
    ok('evento verificacao-da-fase { numero, resultados: [{ comando, codigo, antes }] }', JSON.stringify(evV?.resultados) === JSON.stringify([{ comando: CMD_LINT, codigo: 0, antes: 0 }, { comando: CMD_TIPOS, codigo: 1, antes: 0 }]), JSON.stringify(evV))
    const v1 = LV.ativ().fases.find((f) => f.numero === 1).verificacao
    ok('a fase guarda verificacao: { nova_falha: true, resumo }', v1?.nova_falha === true && v1.resumo.includes('NOVO') && v1.novas?.[0]?.comando === CMD_TIPOS, JSON.stringify(v1))
    ok('o techlead recebe também o bloco dos padrões a conferir (padroes_conferidos)', f1.includes('Padrões desta fase') && f1.includes('padroes_conferidos'))
    const recusaNova = await LV.chamarCompleto('julgar_fase', { numero: 1, passou: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; diff bate' })
    ok('julgar_fase passou:true com falha NOVA da verificação: recusa, dizendo o comando e o código, e o caminho (corrigir ou falhou)', recusaNova.erro && recusaNova.texto.includes('que passava antes da fase 1 falha agora') && recusaNova.texto.includes(`\`${CMD_TIPOS}\` → 1`) && recusaNova.texto.includes('mande o dev corrigir') && recusaNova.texto.includes('marque falhou') && LV.ativ().fases.find((f) => f.numero === 1).estado === 'em-curso', recusaNova.texto)
    const reprova1 = await LV.chamarCompleto('julgar_fase', { numero: 1, passou: false, veredito: 'o typecheck do projeto passou a falhar nesta fase' })
    ok('passou:false continua LIVRE com a verificação vermelha (abre a tentativa 2)', !reprova1.erro && reprova1.texto.includes('tentativa 2') && LV.ativ().fases.find((f) => f.numero === 1).tentativa === 2, reprova1.texto)
    // tentativa 2: o dev recebe um complemento e remove o marcador. A base desta tentativa já nasce com o defeito da anterior dentro,
    // e mesmo assim o typecheck conta como "passava" (a base da tentativa 1) — senão a falha criada pela fase viraria "já falhava".
    const f1b = await LV.chamar('executar_fase', { numero: 1, instrucao: 'Corrigir: o typecheck do projeto falha por causa desta fase. REMOVER-MARCADOR:tipos; não mude mais nada.' })
    const base1b = LV.json('fases/verificacao-fase-1.antes.json')
    ok('tentativa 2: a base mantém o que PASSAVA na tentativa 1 (tipos 0, tentativa 1) mesmo com o defeito já dentro da árvore', base1b.tentativa === 2 && base1b.resultados.find((r) => r.comando === CMD_TIPOS).codigo === 0 && base1b.resultados.find((r) => r.comando === CMD_TIPOS).tentativa === 1, JSON.stringify(base1b))
    ok('...e depois do conserto o bloco mostra tudo verde, sem NOVO', f1b.includes(`\`${CMD_TIPOS}\` → 0 (antes 0)`) && !f1b.includes('NOVO') && LV.ativ().fases.find((f) => f.numero === 1).verificacao?.nova_falha === false, f1b)
    const semConferir = await LV.chamarCompleto('julgar_fase', { numero: 1, passou: true, veredito: 'node testar.mjs saiu 0; verificação verde' })
    ok('com a verificação verde, falta só declarar os padroes: sem padroes_conferidos recusa (a verificação não substitui a conferência do diff)', semConferir.erro && semConferir.texto.includes('padroes_conferidos') && semConferir.texto.includes('como bin/tarefa.js faz com o comando prazo'), semConferir.texto)
    const fecha1 = await LV.chamar('julgar_fase', { numero: 1, passou: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; lint e tipos verdes; diff segue os dois padrões' })
    ok('padroes_conferidos: true + verificação verde: a fase 1 fecha', fecha1.includes('fase concluída') && LV.ativ().fases.find((f) => f.numero === 1).estado === 'ok', fecha1)

    // ---- fase 2: a falha JÁ EXISTIA antes da fase (não é dela) ------------------------------------------------------------
    writeFileSync(join(LV.proj, 'falha-lint.marker'), 'o lint já falhava antes de qualquer fase\n', 'utf8')
    const f2 = await LV.chamar('executar_fase', { numero: 2 })
    const pedido2 = LV.execucoes().at(-1).pedido
    ok('fase com "nenhum: <porquê>": o pedido NÃO traz o bloco de padrões (só a linha da verificação)', !pedido2.includes('Padrões do projeto que esta fase segue') && pedido2.includes('Verificação do projeto (rode antes de dizer pronto'), pedido2.slice(0, 600))
    ok('...nem o pacote do techlead pede padroes_conferidos (não há padrão de fato a conferir)', !f2.includes('Padrões desta fase'), f2.slice(-700))
    ok('falha que JÁ existia: o bloco diz "já falhava" (não NOVO) e a fase guarda nova_falha:false com a lista das antigas', f2.includes(`\`${CMD_LINT}\` → 1 (antes 1, já falhava)`) && !f2.includes('NOVO') && f2.includes('já falhava antes da fase') && LV.ativ().fases.find((f) => f.numero === 2).verificacao?.nova_falha === false && LV.ativ().fases.find((f) => f.numero === 2).verificacao?.antigas?.[0]?.comando === CMD_LINT, f2)
    const fecha2 = await LV.chamar('julgar_fase', { numero: 2, passou: true, veredito: 'node testar.mjs saiu 0; o lint já falhava antes (não é desta fase)' })
    ok('julgar_fase passou:true ACEITA e AVISA ("já falhava antes da fase — não é desta fase"); "nenhum: …" não pede padroes_conferidos', fecha2.includes('fase concluída') && fecha2.includes('já falhava antes da fase') && fecha2.includes('não é desta fase') && LV.ativ().fases.find((f) => f.numero === 2).estado === 'ok', fecha2)
    rmSync(join(LV.proj, 'falha-lint.marker'), { force: true })

    // ---- fase 3 pelo MODO ANTIGO (a Arquiteta conduz tudo): o dev recebe o bloco e o resultado traz a verificação -----------------
    LV.papel({ papel: 'arquiteta' })
    const f3 = await LV.chamar('executar_fase', { numero: 3 })
    const pedido3 = LV.execucoes().at(-1).pedido
    ok('modo antigo (Arquiteta única): o pedido do dev também leva os padrões e a linha da verificação', pedido3.includes('Padrões do projeto que esta fase segue') && pedido3.includes('- docs/.IA/decisoes/0003-camadas.md: domínio sem I/O') && pedido3.includes('Verificação do projeto (rode antes de dizer pronto') && !pedido3.includes('Status da atividade'), pedido3)
    ok('...e a verificação roda e volta no resultado, sem o bloco de padrões do techlead', f3.includes('**Verificação do projeto**') && f3.includes(`\`${CMD_TIPOS}\` → 0 (antes 0)`) && !f3.includes('Padrões desta fase') && f3.includes('marcar_fase'), f3.slice(-900))
    ok('...evento verificacao-da-fase também (fase 3), sem falha', LV.eventos.some((e) => e.event === 'verificacao-da-fase' && e.numero === 3 && e.resultados.every((r) => r.codigo === 0 && r.antes === 0)))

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
    await LP.chamar('aprovar_plano', { resumo: 'Duas fases independentes: cada uma entrega um arquivo, e a segunda quebra a verificação.', decisoes: 'nada', decisoes_da_spec: 'nada' })
    LP.papel({ papel: 'techlead' })
    const juntas = await LP.chamar('executar_fases', { numeros: [1, 2] })
    const pedidosDasFases = LP.execucoes().slice(-2)
    const pedidoPar1 = pedidosDasFases.find((e) => e.n === '1')?.pedido ?? ''
    const pedidoPar2 = pedidosDasFases.find((e) => e.n === '2')?.pedido ?? ''
    ok('fase paralela: o pedido de cada dev leva os padrões (a que tem) e a linha da verificação', pedidoPar1.includes('Padrões do projeto que esta fase segue') && pedidoPar1.includes('Verificação do projeto (rode antes de dizer pronto') && !pedidoPar2.includes('Padrões do projeto que esta fase segue') && pedidoPar2.includes('Verificação do projeto (rode antes de dizer pronto'), `${pedidoPar1}\n----\n${pedidoPar2}`)
    ok('a verificação roda NA WORKTREE de cada fase: bases e "depois" gravados por fase', existsSync(join(LP.pastaAtiva(), 'fases', 'verificacao-fase-1.antes.json')) && existsSync(join(LP.pastaAtiva(), 'fases', 'verificacao-fase-2.depois.json')) && LP.json('fases/verificacao-fase-2.depois.json').resultados[0].codigo === 1 && LP.json('fases/verificacao-fase-1.depois.json').resultados[0].codigo === 0, juntas)
    ok('...o relato de cada fase traz o bloco: a 2 tem a falha NOVA, a 1 está verde', juntas.includes(`\`${CMD_TIPOS}\` → 1 (antes 0, NOVO)`) && juntas.includes(`\`${CMD_TIPOS}\` → 0 (antes 0)`), juntas)
    ok('...as fases guardam verificacao e os eventos saem por fase', LP.ativ().fases[0].verificacao?.nova_falha === false && LP.ativ().fases[1].verificacao?.nova_falha === true && LP.eventos.filter((e) => e.event === 'verificacao-da-fase').map((e) => e.numero).sort().join() === '1,2')
    ok('o pacote paralelo do techlead lista os padrões da fase 1 (a 2 é "nenhum")', juntas.includes('Padrões desta fase') && juntas.includes('padroes_conferidos'))
    const par2 = await LP.chamarCompleto('julgar_fase', { numero: 2, passou: true, veredito: 'node testar.mjs saiu 0; feature2.txt fundido' })
    ok('julgar_fase passou:true da fase paralela com falha NOVA: recusa', par2.erro && par2.texto.includes('que passava antes da fase 2 falha agora'), par2.texto)
    const par1 = await LP.chamar('julgar_fase', { numero: 1, passou: true, padroes_conferidos: true, veredito: 'node testar.mjs saiu 0; feature1.txt fundido' })
    ok('...e a fase paralela verde fecha com padroes_conferidos', par1.includes('fase concluída'), par1)
  } finally {
    LP.limpar()
  }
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
  ok('decidirQa: forçar exigida:false exige motivo', q(spec(['tela']), true, { exigida: false }).ok === false && q(spec(['tela']), true, { exigida: false, motivo: 'só código' }).qa.exigida === false)
  ok('decidirQa: forçar exigida:true sem host ou sem critério de interface recusa', q(spec(['tela']), false, { exigida: true }).ok === false && q(spec(['codigo']), true, { exigida: true }).ok === false)
  const p = triagemMod.problemasDoPlano
  ok('problemasDoPlano: "code review da casa", conferir:telas e relatório de review recusam; fase normal passa', p([{ nome: 'Rodar o code review da casa' }]).length === 1 && p([{ nome: 'Telas', instrucao: 'rodar `npm run conferir:telas`' }]).length === 1 && p([{ nome: 'Review', instrucao: 'escrever o relatório de review em arquivo do repositório' }]).length === 1 && p([{ nome: 'Criar a rota', instrucao: 'Criar `api.js`' }]).length === 0)
  ok('problemasDoPlano: fase documentacao com nome normal passa (a documentação do plano de /exec-* e da .IA)', p([{ nome: 'Registrar a armadilha', instrucao: 'escrever em docs/.IA/ARMADILHAS.md', documentacao: true }]).length === 0)
  const stat = techleadMod.statDoDiff('diff --git a/x.txt b/x.txt\n--- a/x.txt\n+++ b/x.txt\n@@ -1 +1,2 @@\n-a\n+b\n+c\n')
  ok('statDoDiff: arquivo, +/- e o total', stat.includes('x.txt | +2 -1') && stat.includes('1 arquivo(s) alterado(s), +2 -1'), stat)
  const bloco = (n, t) => `diff --git a/${n} b/${n}\n--- a/${n}\n+++ b/${n}\n@@ -0,0 +1 @@\n+${t}\n`
  ok('arquivosTocadosNaFase: só o que mudou desde o snapshot anterior', techleadMod.arquivosTocadosNaFase(bloco('a.txt', '1'), bloco('a.txt', '1') + bloco('b.txt', '2')).join() === 'b.txt')
  // G.29 melhorias por agente, bloco 1: os puros dos padrões e da comparação da verificação.
  ok('ehPadraoNenhum: só "nenhum: <porquê>" com porquê; padroesDeFato tira os nenhum e os vazios', estado.ehPadraoNenhum('nenhum: sem convenção') && estado.ehPadraoNenhum('  Nenhum:  porque sim') && !estado.ehPadraoNenhum('nenhum') && !estado.ehPadraoNenhum('nenhum:') && !estado.ehPadraoNenhum('CLAUDE.md: nenhum arquivo novo') && estado.padroesDeFato(['a: b', 'nenhum: x', ' ', undefined].filter((x) => x !== undefined)).join() === 'a: b')
  const vt = (campo, valor) => techleadMod.problemaDosPadroes((input, tetos) => { const v = input[Object.keys(tetos)[0]]; return typeof v === 'string' && v.length > 200 ? `${Object.keys(tetos)[0]}: grande` : null }, valor, 'fases[0]')
  ok('problemaDosPadroes: ausente e dentro do teto passam; mais de 6 itens recusa; item acima do teto recusa', vt('p', undefined) === null && vt('p', ['a: b']) === null && /7 itens/.test(vt('p', Array(7).fill('a: b'))) && /padroes\[1\]/.test(vt('p', ['a: b', 'x'.repeat(250)])))
  const base = [{ comando: 'a', codigo: 0, linhas: [] }, { comando: 'b', codigo: 1, linhas: [] }, { comando: 'c', codigo: 0, linhas: [] }]
  const dir = mkdtempSync(join(tmpdir(), 'mikoshi-verif-'))
  const cmp = techleadMod.fecharVerificacao(dir, 7, base, [{ comando: 'a', codigo: 2, linhas: ['erro em a'] }, { comando: 'b', codigo: 1, linhas: ['b segue'] }, { comando: 'c', codigo: 0, linhas: [] }, { comando: 'd', codigo: 1, linhas: ['d sem base'] }])
  ok('fecharVerificacao: NOVO = passava antes (ou sem base) e falha agora; "já falhava" = a base também falhava', cmp.verificacao.nova_falha === true && cmp.verificacao.novas.map((n) => n.comando).join() === 'a,d' && cmp.verificacao.antigas.map((n) => n.comando).join() === 'b' && cmp.resultados.map((r) => r.antes).join() === '0,1,0,' , JSON.stringify(cmp))
  ok('...tudo verde: sem nova_falha, sem bloco de aviso; o JSON do "depois" fica gravado', techleadMod.fecharVerificacao(dir, 8, base.slice(0, 1), [{ comando: 'a', codigo: 0, linhas: [] }]).verificacao.nova_falha === false && existsSync(join(dir, 'verificacao-fase-8.depois.json')))
  rmSync(dir, { recursive: true, force: true })
}

// o laboratório principal (L) é limpo aqui, depois de todas as verificações que dependiam dele
L.limpar()

if (falhas) {
  console.log(`\n${falhas} falha(s)`)
  process.exit(1)
}
console.log('\ntudo certo')
process.exit(0)
