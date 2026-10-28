#!/usr/bin/env node
/**
 * TESTE SECO do G.29, passo 1d (docs/PLANO-G29.md §1) — a ponte conduz a atividade em PERNAS POR PAPEL: PO, Arquiteta (plano,
 * triagem, fechamento), techlead e QA, cada um com contrato, ferramentas, modelo e sessão próprios.
 *
 *   npm run test:agentes-pernas
 *
 * Molde de `testar-sessao-por-atividade.mjs`: `main({ queryFn, ferramentas, contratos, lerFicha, sair })` num HOME temporário,
 * com um `queryFn` dublê que captura as `options` de cada perna e, entre uma perna e outra, muda o `atividade.json` como as
 * ferramentas mudariam — pelo `AtividadeService` real (`ponte/agentes.bundle.mjs`). Os contratos são os REAIS (a semente
 * `ponte/metodologia.md`, por `carregarContratos`): o que se prova é que o contrato certo chega ao papel certo.
 *
 * O que prova:
 *  (1) sem atividade a PO abre (Opus, ferramentas da PO, contrato da PO, prompt curto com o pedido);
 *  (2) PO → Arquiteta no plano → techlead → triagem (Arquiteta) → techlead por `resume` → QA (reprova) → techlead → QA (aprova,
 *      detectada no FIM da perna, sem mensagem) → Arquiteta no fechamento, numa corrida só — com sessão nova a cada papel
 *      novo, o `agente` do disco acertado, `sessoes` e `custoPorPapelUsd` gravados e o `ator` de cada evento;
 *  (3) sem PO (porte pequeno): a Arquiteta abre no plano, com o contrato da PO ao lado e `iniciar_atividade`/`aprovar_spec`;
 *  (4) a QA sem host de tela leva `qa:sem-tela`; com host, não;
 *  (5) o relançamento só retoma a sessão que é do papel (`sessoes[papel]`); senão, sessão nova com `papel-diferente`;
 *  (6) atividade LEGADA (sem `comPo` nem `agente`), `consulta` e `exec-plan`: a Arquiteta de antes, com a troca Opus → Sonnet
 *      no gate, e nada de `agente` gravado;
 *  (7) `@integracoes` só no fechamento; `contratos.avisos` vira evento e não derruba; contrato sem PO/techlead/QA desliga os papéis;
 *  (8) a recebida (casca que a plataforma cria no envio) é da PO e fecha como respondida;
 *  (9) o vigia: `modeloDaRetomada` pela mesma tabela por estado; `textoDaRetomada` fala com o papel do estado;
 *  (10) `julgar_fase` e as passagens de bola são marcos (`classificarTexto`, `criarOuvinteDoHistoriador`), o evento `agente` vai
 *       ao histórico, e TODO evento da ponte leva `ator` = papel da perna (na legada, 'arquiteta');
 *  (16) G.29 melhorias por agente, itens 9 e 10: o prompt de abertura da triagem e do fechamento traz o conteúdo inline (triagem.json,
 *       achados, fases, critérios; REVIEW.md, qa.json, pendências, stat agregado), com teto de 12 mil caracteres que corta e avisa; e
 *       `observar_projeto` tem teto de 2 por perna na triagem e no fechamento (hook PreToolUse + canUseTool, evento `observacao-recusada`),
 *       sem teto no plano, no techlead e na perna legada; o contador zera em perna nova e NÃO zera na retomada por `resume`.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Os dois bundles que a ponte importa, refeitos aqui: o teste prova o código de agora, não o de um build velho.
for (const [entrada, saida] of [
  ['src/main/agentes/para-ponte.ts', 'ponte/agentes.bundle.mjs'],
  ['src/main/metodologia.ts', 'ponte/metodologia.bundle.mjs']
]) {
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', outfile: saida, logLevel: 'error' })
}

const home = mkdtempSync(join(tmpdir(), 'agentes-pernas-'))
process.env.HOME = home
// `os.homedir()` no Windows lê USERPROFILE: sem isto o índice da ponte (`~/mikoshi-ponte/indice.db`) gravaria no do Jean.
process.env.USERPROFILE = home
delete process.env.MIKOSHI_ARQUITETA_MODELO_EXECUCAO
const sessoes = join(home, 'mikoshi-ponte', 'sessoes')
mkdirSync(sessoes, { recursive: true })
const pastaProjeto = join(home, 'projeto')
mkdirSync(join(pastaProjeto, '.IA'), { recursive: true })
const PROJETO = { apelido: 'teste', pasta: pastaProjeto }

const url = (p) => pathToFileURL(resolve(p)).href
const agentes = await import(url('ponte/agentes.bundle.mjs'))
const metodologia = await import(url('ponte/metodologia.bundle.mjs'))
const { AtividadeService, FERRAMENTAS_POR_PAPEL } = agentes

let importacoes = 0
/** A ponte lê HOME, o modelo, a sessão a retomar e a chave na carga do módulo: cada `sessao` pede uma instância nova. */
async function importarPonte(sessaoArg = '') {
  process.argv[2] = 'claude-opus-5'
  process.argv[3] = sessaoArg
  process.argv[4] = 'arq-teste'
  return import(`${url('ponte/ponte-arquiteta.mjs')}?i=${importacoes++}`)
}
const ponte = await importarPonte()

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${String(detalhe).slice(0, 700)}` : ''}`)
  } else console.log(`  ✓ ${rotulo}`)
}
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms))
const prefixo = (nomes) => nomes.map((n) => `mcp__arquiteta__${n}`)
const mesmaLista = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())

// Os contratos reais da semente (o vivo da VPS é uma cópia dela).
const vivoDir = join(home, 'vivo')
mkdirSync(vivoDir, { recursive: true })
const CONTRATOS = metodologia.carregarContratos(vivoDir, resolve('ponte'))
const { comporContrato } = metodologia

// ---------------------------------------------------------------------------
// A atividade, montada pelo serviço de verdade
// ---------------------------------------------------------------------------
const SPEC = '### Como saber que ficou certo\n\n- C1: quando abro a tela, vejo a lista\n- C2: quando chamo a API, ela devolve cinco itens\n'
const FASES = [
  { nome: 'Tela da lista', instrucao: 'monte a tela da lista', teste: 'a lista aparece', atende: ['C1'] },
  { nome: 'API da lista', instrucao: 'exponha a API da lista', teste: 'a API devolve cinco itens', atende: ['C2'] }
]
const servico = () => new AtividadeService({ home, projeto: PROJETO, aoMudar: () => {} })

function limpar() {
  for (const d of ['atividades', 'backlog']) rmSync(join(home, d), { recursive: true, force: true })
  for (const f of ['jsonl', 'pergunta.json', 'resposta.json', 'aviso.json', 'recado.json', 'interromper']) rmSync(join(sessoes, `arq-teste.${f}`), { force: true })
  rmSync(join(pastaProjeto, '.IA', 'environment'), { recursive: true, force: true })
}

function abrir(porte = 'medio', tipo = 'desenvolvimento') {
  const svc = servico()
  svc.iniciar('Lista de itens', 'Mostrar a lista de itens na tela e na API.')
  svc.definirPerfil(tipo, porte)
  svc.registrar('SPEC', SPEC)
  return svc
}
function planejar(svc) {
  const r = svc.definirFases(FASES, 'rodar os testes da área e a arquitetura', 'a lista aparece e a API devolve cinco itens', false, 'testes da área mais a arquitetura', { exigida: true, motivo: 'C1 e C2 se provam por tela e API' })
  if (!r.ok) throw new Error(`definirFases: ${r.mensagem}`)
}
function fecharFaseOk(svc, numero) {
  svc.marcarFaseEmCurso(numero, `faça a fase ${numero}`)
  svc.registrarObservacao()
  const r = svc.marcarFase(numero, 'ok', 'saída da evidência, tudo certo', 'nada')
  if (!r.ok) throw new Error(`marcarFase(${numero}): ${r.mensagem}`)
}
const aprova = {
  veredito: 'aprovado',
  criterios: [
    { id: 'C1', resultado: 'passou', prova: 'provas/qa/c1/' },
    { id: 'C2', resultado: 'passou', prova: 'provas/qa/c2/' }
  ]
}
const reprovaC2 = {
  veredito: 'reprovado',
  criterios: [
    { id: 'C1', resultado: 'passou', prova: 'provas/qa/c1/', como: 'abri a tela' },
    { id: 'C2', resultado: 'falhou', como: 'GET /itens', oQueVi: 'lista vazia', esperava: 'cinco itens' }
  ]
}
/** Leva uma atividade com PO até o estado pedido. */
function ate(estado) {
  const svc = abrir()
  const passos = ['spec', 'plano', 'aguardando-ok', 'executando', 'qa', 'revisao']
  const alvo = passos.indexOf(estado)
  if (alvo >= 1) svc.aprovarSpec('ok')
  if (alvo >= 2) planejar(svc)
  if (alvo >= 3) {
    svc.aprovarPlano()
    // Quem grava o agente é a ponte, a cada perna; aqui o teste faz o papel dela para o techlead.
    svc.definirAgente('techlead')
  }
  if (alvo >= 4) {
    fecharFaseOk(svc, 1)
    fecharFaseOk(svc, 2)
    svc.entregarParaQa()
  }
  if (alvo >= 5) svc.registrarVereditoQa(aprova)
  return svc
}
const atividadeViva = () => servico().obterAtiva()
const pastaViva = () => atividadeViva().pasta

// ---------------------------------------------------------------------------
// O queryFn dublê: cada perna devolve um roteiro curto e captura o que a ponte pediu
// ---------------------------------------------------------------------------
/**
 * Um passo do roteiro é uma perna:
 *  - `mudar`: o que as ferramentas fariam no disco (async ok). Depois dele a perna manda um `tool_result` e, se `espera`
 *    (padrão), aguarda o `interrupt()` que a troca de papel dispara — como o SDK, que só termina a query interrompida.
 *  - `semMensagem`: muda o disco e termina a perna SEM mandar `tool_result` (a ponte tem de achar a troca no fim da perna).
 *  - `texto`: o `result` da perna (vazio por padrão: texto solto numa atividade viva viraria pergunta ao Jean).
 */
function queryDeRoteiro(roteiro, capt) {
  return ({ prompt, options }) => {
    const i = capt.length
    const passo = roteiro[i] ?? {}
    const perna = {
      i,
      prompt,
      options,
      resume: options.resume,
      fork: options.forkSession,
      model: options.model,
      systemPrompt: options.systemPrompt ?? '',
      allowed: options.allowedTools ?? [],
      disallowed: options.disallowedTools ?? [],
      mcp: Object.keys(options.mcpServers ?? {}),
      env: options.env,
      interrompida: false,
      papelAtual: null,
      sessao: null,
      capt
    }
    capt.push(perna)
    return {
      async *[Symbol.asyncIterator]() {
        // Item 8: uma sessão forkada ganha id NOVO (o SDK abre outra com a história da retomada); `passo.falhar` é a retomada que não abre (sessão sumida).
        if (passo.falhar && options.resume) throw new Error(`No conversation found with session ID: ${options.resume}`)
        perna.sessao = options.forkSession ? (passo.sessao ?? `fork-${i + 1}`) : (options.resume ?? passo.sessao ?? `sess-${i + 1}`)
        yield { type: 'system', subtype: 'init', session_id: perna.sessao, model: options.model ?? 'm' }
        perna.papelAtual = capt.criarOpts?.papelAtual?.() ?? null
        // O uso de uma chamada ao modelo. A mesma `message.id` aparece duas vezes (o SDK repete): o custo conta uma vez.
        const mensagem = {
          type: 'assistant',
          message: {
            id: `m-${i}`,
            model: options.model,
            usage: { input_tokens: 10, output_tokens: 1000 * (i + 1), ...(passo.cacheLeitura ? { cache_read_input_tokens: passo.cacheLeitura } : {}) },
            content: [
              { type: 'text', text: 'olhando o estado' },
              { type: 'tool_use', id: `tu-${i}`, name: 'mcp__arquiteta__estado_da_atividade', input: {} }
            ]
          }
        }
        yield mensagem
        yield mensagem
        yield { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `tu-${i}`, content: 'estado' }] } }
        if (passo.antes) await passo.antes(perna)
        if (passo.mudar) {
          await passo.mudar(perna)
          if (!passo.semMensagem) {
            yield { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `tu-${i}-b`, content: 'feito' }] } }
            if (passo.espera !== false) for (let k = 0; k < 150 && !perna.interrompida; k++) await dormir(10)
          }
        }
        yield { type: 'result', subtype: 'success', result: passo.texto ?? '', total_cost_usd: 0.01, session_id: perna.sessao }
      },
      interrupt: async () => {
        perna.interrompida = true
      }
    }
  }
}

/** Preço de mentira, mas por modelo: Opus 5 por mil tokens de saída, os outros 1 — dá para conferir a soma por papel de cabeça. */
const ESTIMAR = (modelo, uso) => ((uso.output_tokens ?? 0) / 1000) * (/opus/.test(modelo ?? '') ? 5 : 1)

async function rodar(instancia, { roteiro = [{}], modo, pedido = 'faça o trabalho', mensagemJean = pedido, contratos = CONTRATOS, estimar = ESTIMAR, extras = {}, ferramentasExtras = {}, documento, plano } = {}) {
  const capt = []
  capt.criarOpts = null
  const saida = []
  const original = process.stdout.write.bind(process.stdout)
  process.stdout.write = (l) => (saida.push(String(l)), true)
  try {
    await instancia.main({
      pedido,
      mensagemJean,
      projeto: PROJETO,
      home,
      modo,
      ...(documento ? { documento } : {}),
      ...(plano ? { plano } : {}),
      queryFn: queryDeRoteiro(roteiro, capt),
      ferramentas: {
        criar: (opts) => {
          capt.criarOpts = opts
          return {}
        },
        estimarCustoUsd: estimar,
        blocoContextoDoProjeto: () => '\n[CONTEXTO DO PROJETO]',
        ...ferramentasExtras
      },
      contratos,
      lerFicha: null,
      sair: () => {},
      ...extras
    })
  } finally {
    process.stdout.write = original
  }
  const eventos = saida
    .join('')
    .split('\n')
    .filter((l) => l.trim().startsWith('{'))
    .map((l) => JSON.parse(l))
  return { pernas: capt, eventos, criarOpts: capt.criarOpts }
}
const agenteDe = (eventos) => eventos.filter((e) => e.event === 'agente').map((e) => `${e.papel}${e.momento ? `/${e.momento}` : ''}:${e.motivo}`)
/** Item 8: o mesmo evento `agente`, mas pelo campo `sessao` (nova, retomada, fork) em vez do motivo. */
const agenteDeSessao = (eventos) => eventos.filter((e) => e.event === 'agente').map((e) => `${e.papel}${e.momento ? `/${e.momento}` : ''}:${e.sessao}`)

const FERRAMENTAS_PO = prefixo(FERRAMENTAS_POR_PAPEL.po)
const FERRAMENTAS_TECHLEAD = prefixo(FERRAMENTAS_POR_PAPEL.techlead)
const FERRAMENTAS_QA = prefixo(FERRAMENTAS_POR_PAPEL.qa)

try {
  // =========================================================================
  console.log('\n(1) Sem atividade: a PO abre')
  // =========================================================================
  limpar()
  {
    const r = await rodar(ponte, { pedido: 'quero uma lista de itens' })
    const p = r.pernas[0]
    conferir('uma perna só, sem resume', r.pernas.length === 1 && p.resume === undefined)
    conferir('Opus (o modelo do lançador)', p.model === 'claude-opus-5', p.model)
    conferir('allowedTools = a lista da PO, nem mais nem menos', mesmaLista(p.allowed, FERRAMENTAS_PO), JSON.stringify(p.allowed))
    conferir('as ferramentas dos outros papéis estão negadas (techlead, QA, fechamento)', [...FERRAMENTAS_TECHLEAD, ...FERRAMENTAS_QA, ...prefixo(['definir_fases', 'concluir_atividade', 'registrar_pendencias'])].filter((n) => !FERRAMENTAS_PO.includes(n)).every((n) => p.disallowed.includes(n)))
    conferir('o contrato é o núcleo + o da PO', p.systemPrompt.startsWith(comporContrato(CONTRATOS, 'po')) && p.systemPrompt.includes('Você é a PO') && p.systemPrompt.includes(CONTRATOS.nucleo.slice(0, 60)))
    conferir('sem a regra de conduzir fase nem o resto do contrato da arquiteta', !p.systemPrompt.includes('Você é a arquiteta') && !p.systemPrompt.includes('### Momento: plano'))
    conferir('o contexto do projeto continua no prompt de sistema', p.systemPrompt.includes('[CONTEXTO DO PROJETO]'))
    conferir('o prompt de abertura é curto, cita o pedido e manda começar pelo estado', p.prompt.includes('quero uma lista de itens') && p.prompt.includes('estado_da_atividade') && p.prompt.length < 900, p.prompt)
    conferir('as ferramentas sabem quem é a perna (papelAtual)', JSON.stringify(p.papelAtual) === '{"papel":"po"}', JSON.stringify(p.papelAtual))
    conferir('MIKOSHI_PAPEL no ambiente da sessão', p.env?.MIKOSHI_PAPEL === 'po' && p.env.MIKOSHI_SESSAO === 'arquiteta')
    conferir('github/railway não sobem na perna da PO (só o servidor da arquiteta)', JSON.stringify(p.mcp) === '["arquiteta"]')
    conferir('evento agente: po, início, no modelo da perna', agenteDe(r.eventos).join() === 'po:inicio' && r.eventos.find((e) => e.event === 'agente').modelo === 'claude-opus-5')
    conferir('o evento sessao diz o papel', r.eventos.find((e) => e.event === 'sessao')?.papel === 'po')
    const uso = r.eventos.filter((e) => e.event === 'uso')
    const fi = r.eventos.find((e) => e.event === 'ferramenta-inicio')
    conferir('uso e ferramenta-inicio levam ator = po (e o uso repetido conta uma vez)', uso.length === 1 && uso[0].ator === 'po' && fi?.ator === 'po', JSON.stringify(uso))
  }

  // =========================================================================
  console.log('\n(2) A corrida inteira: PO → plano → techlead → triagem → techlead → QA → techlead → QA → fechamento')
  // =========================================================================
  limpar()
  {
    const svc = abrir('medio')
    const triagem = { id: 't-1', em: new Date().toISOString(), motivo: 'o campo X bloqueia o C1', fase: 1, bloqueia: true, achados: [] }
    const roteiro = [
      /* 0 po          */ { mudar: () => svc.aprovarSpec('ok') },
      /* 1 plano       */ { mudar: () => { planejar(svc); svc.aprovarPlano() } },
      /* 2 techlead    */ { mudar: () => { fecharFaseOk(svc, 1); writeFileSync(join(pastaViva(), 'triagem.json'), JSON.stringify(triagem)); svc.abrirTriagem() } },
      /* 3 triagem     */ { mudar: () => { writeFileSync(join(pastaViva(), 'triagem.json'), JSON.stringify({ ...triagem, resposta: { em: new Date().toISOString(), decisao: 'fase', fases: [3], texto: 'Acrescentei a fase 3 para tratar o campo X.' } })); svc.fecharTriagem() } },
      /* 4 techlead(r) */ { mudar: () => { fecharFaseOk(svc, 2); svc.entregarParaQa() } },
      /* 5 qa          */ { mudar: () => svc.registrarVereditoQa(reprovaC2) },
      /* 6 techlead    */ { mudar: () => { const n = atividadeViva().fases.find((f) => f.estado !== 'ok').numero; fecharFaseOk(svc, n); svc.entregarParaQa() } },
      /* 7 qa          */ { mudar: () => svc.registrarVereditoQa(aprova), semMensagem: true },
      /* 8 fechamento  */ { mudar: () => svc.marcarAguardandoMerge(), espera: false },
      /* 9 não existe  */ {}
    ]
    const r = await rodar(ponte, { roteiro, pedido: 'quero uma lista de itens' })
    const P = r.pernas
    conferir('nove pernas: uma por passagem de bola', P.length === 9, `${P.length}: ${agenteDe(r.eventos).join(' ')}`)
    conferir(
      'a sequência de agentes é a do plano (início, troca, troca, triagem, retomada, …)',
      agenteDe(r.eventos).join(' ') === 'po:inicio arquiteta/plano:troca techlead:troca arquiteta/triagem:troca techlead:retomada qa:troca techlead:troca qa:troca arquiteta/fechamento:troca',
      agenteDe(r.eventos).join(' ')
    )
    // Item 8 (28/10): a Arquiteta é UMA sessão (sess-2, a do plano) retomada na triagem e no fechamento; o techlead nasce por FORK dela
    // (fork-3) e as voltas dele (triagem, QA) retomam a sessão dele; PO e QA seguem frescos.
    conferir('PO, plano, QA (duas vezes) abrem sessão NOVA (sem resume)', [0, 1, 5, 7].every((i) => P[i].resume === undefined && P[i].fork === undefined), JSON.stringify(P.map((p) => p.resume)))
    conferir('a sequência de sessões é: nova, nova, fork, retomada, retomada, nova, retomada, nova, retomada', agenteDeSessao(r.eventos).join(' ') === 'po:nova arquiteta/plano:nova techlead:fork arquiteta/triagem:retomada techlead:retomada qa:nova techlead:retomada qa:nova arquiteta/fechamento:retomada', agenteDeSessao(r.eventos).join(' '))
    conferir('o techlead nasce por FORK da sessão da Arquiteta do plano (forkSession + resume = a dela), e o id do fork é outro', P[2].fork === true && P[2].resume === 'sess-2' && P[2].sessao === 'fork-3', JSON.stringify([P[2].fork, P[2].resume, P[2].sessao]))
    conferir('as voltas do techlead (depois da triagem e da QA) RETOMAM a sessão dele, sem fork', P[4].resume === 'fork-3' && P[4].fork === undefined && P[6].resume === 'fork-3' && P[6].fork === undefined, JSON.stringify([P[4].resume, P[4].fork, P[6].resume, P[6].fork]))
    conferir('a triagem e o fechamento RETOMAM a sessão da Arquiteta do plano (sess-2), sem fork', P[3].resume === 'sess-2' && P[8].resume === 'sess-2' && P[3].fork === undefined && P[8].fork === undefined, JSON.stringify([P[3].resume, P[8].resume]))
    conferir('as pernas trocadas por tool_result foram interrompidas; a achada no fim da perna (7) não precisou', [0, 1, 2, 3, 4, 5, 6].every((i) => P[i].interrompida) && !P[7].interrompida && !P[8].interrompida, JSON.stringify(P.map((p) => p.interrompida)))

    // (2a) plano
    const plano = P[1]
    conferir('plano: Arquiteta, Opus', plano.model === 'claude-opus-5' && JSON.stringify(plano.papelAtual) === '{"papel":"arquiteta","momento":"plano"}', `${plano.model} ${JSON.stringify(plano.papelAtual)}`)
    conferir('plano: o contrato é o momento "plano" e NÃO leva o da PO (há PO)', plano.systemPrompt.includes('### Momento: plano') && !plano.systemPrompt.includes('### Momento: triagem') && !plano.systemPrompt.includes('Você é a PO'))
    conferir('plano: ferramentas do plano, sem iniciar_atividade nem aprovar_spec (são da PO)', mesmaLista(plano.allowed, prefixo(FERRAMENTAS_POR_PAPEL['arquiteta-plano'])) && !plano.allowed.includes('mcp__arquiteta__aprovar_spec'))
    conferir('plano: o prompt manda ler SPEC/spec.json e não diz que não há PO', plano.prompt.includes('spec.json') && plano.prompt.includes('quero uma lista de itens') && !plano.prompt.includes('não há PO'), plano.prompt)
    // (2b) techlead
    const tl = P[2]
    conferir('techlead: Haiku (o padrão novo, item 18)', tl.model === 'claude-haiku-4-5', tl.model)
    conferir('techlead: ferramentas do techlead, e o contrato dele (com o núcleo)', mesmaLista(tl.allowed, FERRAMENTAS_TECHLEAD) && tl.systemPrompt.includes('Você é o techlead') && tl.systemPrompt.startsWith(comporContrato(CONTRATOS, 'techlead')))
    conferir('techlead (fork): o prompt diz que a conversa é cópia da Arquiteta do plano e aponta plano.json e spec.json', tl.prompt.includes('CÓPIA da sessão da Arquiteta') && tl.prompt.includes('plano.json') && tl.prompt.includes('spec.json') && !tl.prompt.includes('Sessão nova'), tl.prompt)
    // G.29 melhorias por agente, bloco 1b (decisão 8 do Jean, 27/10): o techlead PODE acrescentar_fase (só origem techlead, limites medidos pela ferramenta).
    conferir('techlead: não pergunta ao Jean nem redefine o plano (negadas); acrescentar_fase é dele (correção própria, decisão 8)', ['perguntar_ao_jean', 'definir_fases', 'concluir_atividade'].every((n) => tl.disallowed.includes(`mcp__arquiteta__${n}`)) && tl.allowed.includes('mcp__arquiteta__acrescentar_fase') && !tl.disallowed.includes('mcp__arquiteta__acrescentar_fase'))
    // (2c) triagem
    const tr = P[3]
    conferir('triagem: Arquiteta no momento "triagem", em Haiku (item 18), RETOMANDO a sessão do plano (item 8)', tr.model === 'claude-haiku-4-5' && JSON.stringify(tr.papelAtual) === '{"papel":"arquiteta","momento":"triagem"}' && tr.resume === P[1].sessao, JSON.stringify([tr.model, tr.resume]))
    conferir('triagem: o contrato do momento troca no resume (sem o contrato do plano) e o prompt é o da retomada: o que é NOVO, sem os critérios', !tr.systemPrompt.includes('### Momento: plano') && tr.prompt.includes('a MESMA conversa do plano') && !tr.prompt.includes('Sessão nova') && !tr.prompt.includes('### spec.json: os critérios'), tr.prompt)
    conferir('triagem: leva a situacional arquiteta:triagem e o momento certo', tr.systemPrompt.includes('### Momento: triagem') && tr.systemPrompt.includes(CONTRATOS.situacionais['arquiteta:triagem'].trim().slice(0, 60)) && !tr.systemPrompt.includes('### Momento: fechamento'))
    conferir('triagem: só as ferramentas da triagem (responder_triagem sim, executar_fase não)', mesmaLista(tr.allowed, prefixo(FERRAMENTAS_POR_PAPEL['arquiteta-triagem'])))
    conferir('triagem: o prompt traz o triagem.json (o pedido do techlead) e manda responder', tr.prompt.includes('triagem.json') && tr.prompt.includes('o campo X bloqueia o C1') && tr.prompt.includes('responder_triagem') && tr.prompt.length < 6000, tr.prompt)
    // O evento `agente` registra o modelo DA PERNA: o plano rodou em Opus e a mesma sessão volta na triagem em Haiku.
    const ag = r.eventos.filter((e) => e.event === 'agente')
    conferir('evento agente: o plano em Opus (nova) e a triagem em Haiku (retomada de sess-2), a mesma sessão mudando de modelo', ag[1].modelo === 'claude-opus-5' && ag[1].sessao === 'nova' && ag[3].modelo === 'claude-haiku-4-5' && ag[3].sessao === 'retomada' && ag[3].sessaoDe === 'sess-2', JSON.stringify([ag[1], ag[3]]))
    conferir('evento sessao: leva o modelo e o tipo de sessão da perna', r.eventos.filter((e) => e.event === 'sessao' && e.papel === 'arquiteta').map((e) => `${e.momento}:${e.sessao}:${e.modelo}`).join() === 'plano:nova:claude-opus-5,triagem:retomada:claude-haiku-4-5,fechamento:retomada:claude-opus-5', JSON.stringify(r.eventos.filter((e) => e.event === 'sessao').map((e) => [e.papel, e.momento, e.sessao, e.modelo])))
    // (2d) volta ao techlead
    const volta = P[4]
    conferir('volta da triagem: techlead RETOMA a sessão dele (o fork da perna 2), em Haiku', volta.resume === P[2].sessao && volta.model === 'claude-haiku-4-5', `${volta.resume} vs ${P[2].sessao}`)
    conferir('volta da triagem: o prompt leva a decisão por escrito, não o raciocínio', volta.prompt.includes('decisão "fase"') && volta.prompt.includes('Acrescentei a fase 3') && volta.prompt.includes('Fases novas no plano: 3'), volta.prompt)
    conferir('volta da triagem: o evento diz retomada', agenteDe(r.eventos)[4] === 'techlead:retomada')
    // (2e) QA
    const qa = P[5]
    conferir('QA: Haiku, ferramentas da QA, contrato dela, fresca', qa.model === 'claude-haiku-4-5' && mesmaLista(qa.allowed, FERRAMENTAS_QA) && qa.systemPrompt.includes('Você é a QA') && qa.resume === undefined)
    conferir('QA sem navegador.json: leva qa:sem-tela', qa.systemPrompt.includes(CONTRATOS.situacionais['qa:sem-tela'].trim().slice(0, 60)))
    conferir('QA: não lê arquivo nem muda estado (negadas)', ['observar_projeto', 'executar_fase', 'registrar_pendencias', 'concluir_atividade'].every((n) => qa.disallowed.includes(`mcp__arquiteta__${n}`)))
    // (2f) o techlead depois da QA reprovar RETOMA a sessão dele (item 8: as voltas dele — triagem, QA, review — são resume)
    conferir('techlead depois da QA reprovar: RETOMA a sessão dele, com o prompt da volta (qa.json) e sem "Sessão nova"', P[6].resume === 'fork-3' && P[6].prompt.includes('qa.json') && P[6].prompt.includes('MESMA conversa') && !P[6].prompt.includes('Sessão nova'), P[6].prompt)
    // (2g) fechamento
    const fe = P[8]
    conferir('fechamento: Arquiteta RETOMA a sessão do plano, em Opus, com o contrato do fechamento e as ferramentas do fechamento', fe.model === 'claude-opus-5' && fe.resume === 'sess-2' && fe.systemPrompt.includes('### Momento: fechamento') && !fe.systemPrompt.includes('### Momento: plano') && mesmaLista(fe.allowed, prefixo(FERRAMENTAS_POR_PAPEL['arquiteta-fechamento'].filter((n) => n !== '@integracoes'))), JSON.stringify(fe.allowed))
    conferir('fechamento: o prompt da retomada traz o que é novo (review, QA, pendências) e é a mesma conversa', ['qa.json', 'REVIEW.md', 'pendencias.json'].every((a) => fe.prompt.includes(a)) && fe.prompt.includes('a MESMA conversa do plano') && !fe.prompt.includes('Sessão nova'), fe.prompt)
    conferir('fechamento: marcar aguardando-merge no meio da perna não troca a perna', P.length === 9)

    // (2h) Item 19: os prompts de cada perna na pasta da atividade, numerados na ordem em que as pernas abriram
    const dirPrompts = join(pastaViva(), 'prompts')
    const nomesDePrompts = readdirSync(dirPrompts).sort()
    conferir('prompts/: um arquivo por perna, NN-<papel>[-<momento>].md, na ordem das pernas, sem temporário sobrando', nomesDePrompts.join() === '01-po.md,02-arquiteta-plano.md,03-techlead.md,04-arquiteta-triagem.md,05-techlead.md,06-qa.md,07-techlead.md,08-qa.md,09-arquiteta-fechamento.md', nomesDePrompts.join())
    const lidoDePrompts = (n) => readFileSync(join(dirPrompts, n), 'utf8')
    const doTechlead = lidoDePrompts('03-techlead.md')
    conferir(
      '03-techlead.md: cabeçalho (hora, papel, modelo, sessao, id da sessão, fork de) e as duas seções com os textos INTEIROS',
      /- hora: \d{4}-\d{2}-\d{2}T/.test(doTechlead) && doTechlead.includes('- papel: techlead') && doTechlead.includes('- modelo: claude-haiku-4-5') && doTechlead.includes('- sessao: fork') && doTechlead.includes('- id da sessão: fork-3') && doTechlead.includes('- fork de: sess-2') &&
        doTechlead.includes(`## System prompt\n\n${P[2].systemPrompt}\n\n## Prompt de abertura\n\n${P[2].prompt}\n`),
      doTechlead.slice(0, 400)
    )
    const doPlano = lidoDePrompts('02-arquiteta-plano.md')
    conferir('02-arquiteta-plano.md: momento, Opus, sessao nova, e o prompt inline do plano inteiro', doPlano.includes('- momento: plano') && doPlano.includes('- modelo: claude-opus-5') && doPlano.includes('- sessao: nova') && doPlano.includes('- id da sessão: sess-2') && !doPlano.includes('retomada de:') && doPlano.includes(`## Prompt de abertura\n\n${P[1].prompt}\n`))
    const daTriagem = lidoDePrompts('04-arquiteta-triagem.md')
    conferir('04-arquiteta-triagem.md: a mesma sessão do plano, retomada, agora em Haiku', daTriagem.includes('- sessao: retomada') && daTriagem.includes('- retomada de: sess-2') && daTriagem.includes('- modelo: claude-haiku-4-5') && daTriagem.includes('## System prompt\n\n') && daTriagem.includes('### Momento: triagem'))
    conferir('01-po.md e 09-arquiteta-fechamento.md têm as três partes', ['01-po.md', '09-arquiteta-fechamento.md'].every((n) => { const t = lidoDePrompts(n); return t.includes('## System prompt') && t.includes('## Prompt de abertura') && t.includes('- id da sessão: ') }))
  }
  // A atividade segue viva em `aguardando-merge` (ninguém concluiu): confere o que a ponte gravou.
  {
    const a = atividadeViva()
    conferir('o estado do disco é aguardando-merge e o agente é a Arquiteta', a.estado === 'aguardando-merge' && a.agente === 'arquiteta', `${a.estado} ${a.agente}`)
    // Item 8: UMA sessão da Arquiteta (a do plano, nos três momentos); o techlead tem a do fork (a da Arquiteta não muda); a QA, a mais recente.
    conferir('sessoes: a Arquiteta é uma só (sess-2) e o techlead o fork (fork-3), PO e QA como antes', a.sessoes?.po === 'sess-1' && a.sessoes.arquiteta === 'sess-2' && a.sessoes.techlead === 'fork-3' && a.sessoes.qa === 'sess-8', JSON.stringify(a.sessoes))
    // legs: 0 po (opus,1k) 1 arq (opus,2k) 2 tl (haiku,3k) 3 arq (HAIKU,4k) 4 tl (haiku,5k) 5 qa (haiku,6k) 6 tl (7k) 7 qa (8k) 8 arq (opus,9k)
    const c = a.custoPorPapelUsd ?? {}
    const perto = (x, y) => Math.abs((x ?? 0) - y) < 1e-9
    conferir('custoPorPapelUsd: PO 5, Arquiteta (2+9)×5 + 4 (a triagem é Haiku) = 59, techlead 3+5+7 = 15, QA 6+8 = 14', perto(c.po, 5) && perto(c.arquiteta, 59) && perto(c.techlead, 15) && perto(c.qa, 14), JSON.stringify(c))
  }
  // Os eventos por papel: o `ator` do `uso` de cada perna.
  {
    limpar()
    const svc = abrir('medio')
    const r = await rodar(ponte, { roteiro: [{ mudar: () => svc.aprovarSpec('ok') }, {}] })
    const atores = r.eventos.filter((e) => e.event === 'uso').map((e) => e.ator)
    conferir('o ator do uso acompanha a perna (po depois arquiteta)', atores.join() === 'po,arquiteta', atores.join())
    // (a `ferramenta-inicio` sai por mensagem, e o dublê repete a mensagem como o SDK: só interessa quem foi o ator, não quantas vezes)
    const fer = [...new Set(r.eventos.filter((e) => e.event === 'ferramenta-inicio').map((e) => e.ator))]
    conferir('o ator de ferramenta-inicio também', fer.join() === 'po,arquiteta', fer.join())
    const a = atividadeViva()
    conferir('o agente do disco acompanha (arquiteta) e a SPEC aprovada levou a atividade a "plano"', a.agente === 'arquiteta' && a.estado === 'plano', `${a.agente} ${a.estado}`)
  }

  // =========================================================================
  console.log('\n(3) Sem PO (porte pequeno): a Arquiteta abre no plano, com o contrato da PO ao lado')
  // =========================================================================
  limpar()
  {
    abrir('pequeno')
    const r = await rodar(ponte, { pedido: 'conserte o botão' })
    const p = r.pernas[0]
    conferir('uma perna: Arquiteta no plano, Opus', r.pernas.length === 1 && p.model === 'claude-opus-5' && JSON.stringify(p.papelAtual) === '{"papel":"arquiteta","momento":"plano"}', JSON.stringify(p.papelAtual))
    conferir('o contrato leva o momento "plano" e, ao lado, o da PO', p.systemPrompt.includes('### Momento: plano') && p.systemPrompt.includes('Você é a PO') && p.systemPrompt.includes(CONTRATOS.po.slice(0, 60)))
    conferir('iniciar_atividade e aprovar_spec liberadas (sem PO a SPEC também é dela)', p.allowed.includes('mcp__arquiteta__iniciar_atividade') && p.allowed.includes('mcp__arquiteta__aprovar_spec') && p.allowed.includes('mcp__arquiteta__definir_fases'))
    conferir('o prompt avisa que não há PO e leva o pedido literal', p.prompt.includes('não há PO') && p.prompt.includes('conserte o botão'), p.prompt)
    conferir('evento agente: arquiteta/plano desde o começo', agenteDe(r.eventos).join() === 'arquiteta/plano:inicio')
  }
  limpar()
  {
    // Atividade ainda não aberta, e a PO decide pelo perfil: abre `iniciar_atividade` e a perfil dispensa → a ponte troca para a Arquiteta.
    const svc = servico()
    const r = await rodar(ponte, {
      pedido: 'qual a versão do node?',
      roteiro: [
        {
          mudar: () => {
            svc.iniciar('Versão do node', 'Dizer a versão do node do projeto.')
            svc.definirPerfil('investigacao', 'pequeno')
          }
        },
        {}
      ]
    })
    conferir('a PO abre a atividade, o perfil dispensa a PO e a bola vai para a Arquiteta (sessão nova)', agenteDe(r.eventos).join(' ') === 'po:inicio arquiteta/plano:troca' && r.pernas[1]?.resume === undefined, agenteDe(r.eventos).join(' '))
    conferir('...com o contrato da PO ao lado (a Arquiteta sem PO escreve a SPEC)', r.pernas[1]?.systemPrompt.includes('Você é a PO'))
  }

  // =========================================================================
  console.log('\n(4) QA com e sem host de tela')
  // =========================================================================
  limpar()
  {
    ate('qa')
    mkdirSync(join(pastaProjeto, '.IA', 'environment'), { recursive: true })
    writeFileSync(join(pastaProjeto, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: ['teste.local'], logins: {} }))
    const r = await rodar(ponte)
    const sem = CONTRATOS.situacionais['qa:sem-tela'].trim().slice(0, 60)
    conferir('com hosts em navegador.json: a QA NÃO leva qa:sem-tela', r.pernas[0].systemPrompt.includes('Você é a QA') && !r.pernas[0].systemPrompt.includes(sem))
    writeFileSync(join(pastaProjeto, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: [], logins: {} }))
    const r2 = await rodar(ponte)
    conferir('navegador.json sem hosts: leva', r2.pernas[0].systemPrompt.includes(sem))
    writeFileSync(join(pastaProjeto, '.IA', 'environment', 'navegador.json'), '{ isto não é json')
    const r3 = await rodar(ponte)
    conferir('navegador.json torto conta como sem tela (a testar_na_tela também falharia)', r3.pernas[0].systemPrompt.includes(sem))
  }

  // =========================================================================
  console.log('\n(5) Relançamento (vigia/web) com a sessão do último papel')
  // =========================================================================
  limpar()
  {
    ate('executando')
    servico().gravarSessaoDoPapel('techlead', 'sessao-do-techlead')
    const p1 = await importarPonte('sessao-do-techlead')
    const r1 = await rodar(p1, { pedido: 'Retomada automática: continue de onde parou.', mensagemJean: 'quero uma lista de itens' })
    conferir('sessaoArg igual a sessoes.techlead: resume, e o prompt é o do lançador', r1.pernas[0].resume === 'sessao-do-techlead' && r1.pernas[0].prompt.startsWith('Retomada automática'), JSON.stringify([r1.pernas[0].resume, r1.pernas[0].prompt.slice(0, 40)]))
    conferir('o evento diz retomada e não há sessao-nova', agenteDe(r1.eventos).join() === 'techlead:retomada' && !r1.eventos.some((e) => e.event === 'sessao-nova'))
    const p2 = await importarPonte('sessao-de-outro-papel')
    const r2 = await rodar(p2, { pedido: 'Retomada automática: continue de onde parou.', mensagemJean: 'quero uma lista de itens' })
    const nova = r2.eventos.find((e) => e.event === 'sessao-nova')
    conferir('sessaoArg diferente de sessoes.techlead: sessão nova, com o aviso papel-diferente', r2.pernas[0].resume === undefined && nova?.motivo === 'papel-diferente' && nova.papel === 'techlead' && nova.retomadaDescartada === 'sessao-de-outro-papel', JSON.stringify(nova))
    conferir('...e o prompt é o de abertura do techlead MAIS o que o lançador mandou', r2.pernas[0].prompt.includes('Você é o techlead') && r2.pernas[0].prompt.includes('Retomada automática: continue de onde parou.'), r2.pernas[0].prompt)
    conferir('...evento agente: início', agenteDe(r2.eventos).join() === 'techlead:inicio')
  }

  // =========================================================================
  console.log('\n(6) Atividade LEGADA, consulta e exec-plan: a Arquiteta de antes')
  // =========================================================================
  limpar()
  {
    // Gravada como as de antes do G.29: sem comPo, sem agente.
    const slug = 'teste-legada'
    mkdirSync(join(home, 'atividades', slug), { recursive: true })
    writeFileSync(join(home, 'atividades', slug, 'atividade.json'), JSON.stringify({ apelido: 'teste', slug, titulo: 'Legada', estado: 'executando', fases: [], pasta: join(home, 'atividades', slug) }))
    const arquivoPergunta = join(sessoes, 'arq-teste.pergunta.json')
    const responder = new Promise((ok) => {
      const t = setInterval(() => {
        if (!existsSync(arquivoPergunta)) return
        const q = JSON.parse(readFileSync(arquivoPergunta, 'utf8'))
        // Item 15: a web grava `respostas` (id → texto) no .resposta.json; só string não vazia passa pela ponte.
        writeFileSync(join(sessoes, 'arq-teste.resposta.json'), JSON.stringify({ id: q.id, texto: 'ok', aprovado: true, respostas: { p1: ' Rodapé ', p2: '   ', p3: 5 } }))
        clearInterval(t)
        ok()
      }, 30)
    })
    let devolvido = null
    const r = await rodar(ponte, {
      roteiro: [
        {
          mudar: async (perna) => {
            ;[, devolvido] = await Promise.all([responder, perna.capt.criarOpts.perguntar({ tipo: 'gate-plano', texto: 'aprova o plano?' })])
          }
        },
        {}
      ]
    })
    const P = r.pernas
    conferir('duas pernas: Opus até o gate do plano aprovar, depois Sonnet com resume (a troca de hoje)', P.length === 2 && P[0].model === 'claude-opus-5' && P[1].model === 'claude-sonnet-5' && P[1].resume === 'sess-1', JSON.stringify(P.map((p) => [p.model, p.resume])))
    conferir('o prompt da segunda é o de continuação, como era', P[1].prompt.includes('retomada em outro modelo'))
    conferir('todas as ferramentas do ciclo, como era (ferramentasPermitidas)', P[0].allowed.includes('mcp__arquiteta__executar_fase') && P[0].allowed.includes('mcp__arquiteta__marcar_fase') && P[0].allowed.includes('mcp__arquiteta__concluir_atividade') && P[0].allowed.includes('mcp__arquiteta__definir_fases'))
    conferir('o contrato é a Arquiteta inteira (os três momentos), sem contrato de PO/techlead/QA', P[0].systemPrompt.includes('### Momento: plano') && P[0].systemPrompt.includes('### Momento: fechamento') && !P[0].systemPrompt.includes('Você é o techlead'))
    conferir('nenhum evento agente e MIKOSHI_PAPEL ausente', !r.eventos.some((e) => e.event === 'agente') && P[0].env.MIKOSHI_PAPEL === undefined)
    conferir('o evento modelo (pos-gate) continua', r.eventos.some((e) => e.event === 'modelo' && e.motivo === 'pos-gate'))
    const a = JSON.parse(readFileSync(join(home, 'atividades', slug, 'atividade.json'), 'utf8'))
    conferir('a atividade NÃO ganhou agente, sessoes nem comPo (continua legada)', a.agente === undefined && a.sessoes === undefined && a.comPo === undefined, JSON.stringify(Object.keys(a)))
    conferir('as ferramentas veem a Arquiteta sem momento', JSON.stringify(P[0].papelAtual) === '{"papel":"arquiteta"}')
    const ev = r.eventos.find((e) => e.event === 'resposta')
    conferir('item 15: as respostas do gate voltam limpas a perguntar() e ao evento resposta (vazias e não-strings fora)', JSON.stringify(devolvido?.respostas) === '{"p1":"Rodapé"}' && JSON.stringify(ev?.respostas) === '{"p1":"Rodapé"}', JSON.stringify([devolvido, ev]))
  }
  limpar()
  {
    const r = await rodar(ponte, { modo: 'consulta' })
    const p = r.pernas[0]
    conferir('consulta: só as três de leitura, MODO CONSULTA no contrato, sem agente', mesmaLista(p.allowed, prefixo(['estado_da_atividade', 'observar_projeto', 'consultar_ambiente'])) && p.systemPrompt.includes('MODO CONSULTA') && !r.eventos.some((e) => e.event === 'agente'))
    conferir('consulta: o contrato da Arquiteta inteiro (núcleo + os três momentos)', p.systemPrompt.includes(CONTRATOS.nucleo.slice(0, 60)) && p.systemPrompt.includes('### Momento: plano'))
    const e = await rodar(ponte, { modo: 'exec-plan', documento: { titulo: 'T' }, plano: { fases: [] } })
    conferir('exec-plan: nasce em Sonnet (o plano já vem aprovado), Arquiteta única', e.pernas[0].model === 'claude-sonnet-5' && !e.eventos.some((x) => x.event === 'agente') && e.pernas[0].allowed.includes('mcp__arquiteta__executar_fase'))
  }

  // =========================================================================
  console.log('\n(7) @integracoes só no fechamento; avisos dos contratos; papéis desligados')
  // =========================================================================
  limpar()
  {
    const planoAcessos = {
      mcpServers: { github: { command: 'x' } },
      permitidas: ['mcp__github__create_pull_request', 'mcp__arquiteta__vercel_deploys'],
      negadas: ['mcp__arquiteta__publicar_branch'],
      ferramentasVercel: ['vercel_deploys'],
      publicarBranch: false,
      blocoPrompt: '\n\n## ACESSOS DESTE PROJETO\n\n[FICHA]'
    }
    const extras = { lerFicha: () => ({ estado: 'ok', politica: { conta: 'c' }, documento: 'doc' }) }
    const ferramentasExtras = { planoDeIntegracoes: () => planoAcessos }
    ate('revisao')
    const f = await rodar(ponte, { extras, ferramentasExtras })
    conferir('fechamento: o @integracoes vira o que a ficha liberou, e o github sobe', f.pernas[0].allowed.includes('mcp__github__create_pull_request') && f.pernas[0].allowed.includes('mcp__arquiteta__vercel_deploys') && f.pernas[0].mcp.includes('github') && !f.pernas[0].allowed.includes('@integracoes'), JSON.stringify([f.pernas[0].allowed.slice(-4), f.pernas[0].mcp]))
    conferir('fechamento: o que a ficha negou continua negado', f.pernas[0].disallowed.includes('mcp__arquiteta__publicar_branch'))
    conferir('a ficha de acessos vai no prompt do fechamento', f.pernas[0].systemPrompt.includes('[FICHA]'))
    limpar()
    ate('executando')
    const t = await rodar(ponte, { extras, ferramentasExtras })
    conferir('techlead: as integrações NÃO são liberadas (negadas) e o github nem sobe', !t.pernas[0].allowed.includes('mcp__github__create_pull_request') && t.pernas[0].disallowed.includes('mcp__github__create_pull_request') && t.pernas[0].disallowed.includes('mcp__arquiteta__vercel_deploys') && !t.pernas[0].mcp.includes('github'), JSON.stringify([t.pernas[0].mcp, t.pernas[0].disallowed.filter((n) => /github|vercel/.test(n))]))
    conferir('...mas a ficha continua no prompt (hosts, ambiente de teste)', t.pernas[0].systemPrompt.includes('[FICHA]'))
  }
  limpar()
  {
    const avisos = ['/home/jean/metodologia.md não tem "## Núcleo"; usei a da semente', 'segundo aviso']
    const r = await rodar(ponte, { contratos: { ...CONTRATOS, avisos } })
    const e = r.eventos.find((x) => x.event === 'contratos-aviso')
    conferir('contratos.avisos vira o evento contratos-aviso e a sessão sobe do mesmo jeito', JSON.stringify(e?.avisos) === JSON.stringify(avisos) && r.pernas.length === 1 && r.eventos.some((x) => x.event === 'turno-fim'), JSON.stringify(e))
    const sem = await rodar(ponte)
    conferir('sem avisos, sem evento', !sem.eventos.some((x) => x.event === 'contratos-aviso'))
    const velho = await rodar(ponte, { contratos: { arquiteta: 'CONTRATO ANTIGO', executor: 'x', revisor: 'y', situacionais: {} } })
    const d = velho.eventos.find((x) => x.event === 'agentes-desligados')
    conferir('contrato sem PO/techlead/QA: os papéis desligam (evento diz por quê) e a Arquiteta única segue, com o contrato velho', d?.motivo?.includes('po, techlead, qa') && velho.pernas[0].systemPrompt.startsWith('CONTRATO ANTIGO') && !velho.eventos.some((x) => x.event === 'agente') && velho.pernas[0].allowed.includes('mcp__arquiteta__executar_fase'), JSON.stringify(d))
  }

  // =========================================================================
  console.log('\n(8) A recebida é da PO e fecha como respondida')
  // =========================================================================
  limpar()
  {
    const slug = 'teste-recebida'
    const pasta = join(home, 'atividades', slug)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ apelido: 'teste', slug, titulo: 'Quantas decisões?', estado: 'recebida', fases: [], pasta }))
    writeFileSync(join(pasta, 'historico.md'), '# Pedido recebido\n\n> quantas decisões existem?\n')
    const r = await rodar(ponte, { pedido: 'quantas decisões existem?', roteiro: [{ texto: 'Duas decisões em vigor.' }] })
    conferir('a casca recebida (sem comPo nem agente) NÃO é legada: a PO abre', agenteDe(r.eventos).join() === 'po:inicio' && r.pernas[0].allowed.includes('mcp__arquiteta__iniciar_atividade'), agenteDe(r.eventos).join())
    conferir('a PO respondeu sem abrir trabalho: a atividade fecha como respondida, no backlog', r.eventos.some((e) => e.event === 'atividade-respondida') && existsSync(join(home, 'backlog', slug, 'atividade.json')))
    const fechada = JSON.parse(readFileSync(join(home, 'backlog', slug, 'atividade.json'), 'utf8'))
    conferir('...com o papel gravado na casca (agente po, sessão da PO)', fechada.agente === 'po' && fechada.sessoes?.po === 'sess-1', JSON.stringify([fechada.agente, fechada.sessoes]))
  }

  // =========================================================================
  console.log('\n(9) Sessão nova por atividade volta à PO')
  // =========================================================================
  limpar()
  {
    // A Arquiteta do fechamento conclui e pergunta "e agora?"; o Jean responde com um pedido novo.
    const svc = ate('revisao')
    const arquivoPergunta = join(sessoes, 'arq-teste.pergunta.json')
    const responder = new Promise((ok) => {
      const t = setInterval(() => {
        if (!existsSync(arquivoPergunta)) return
        const q = JSON.parse(readFileSync(arquivoPergunta, 'utf8'))
        writeFileSync(join(sessoes, 'arq-teste.resposta.json'), JSON.stringify({ id: q.id, texto: 'agora quero outra coisa', aprovado: false }))
        clearInterval(t)
        ok()
      }, 30)
    })
    const r = await rodar(ponte, {
      roteiro: [
        {
          mudar: async (perna) => {
            svc.marcarAguardandoMerge()
            const c = svc.concluir('Entregue.', 'commitado na branch', 'nada')
            if (!c.ok) throw new Error(`concluir: ${c.mensagem}`)
            perna.capt.criarOpts.emitir({ event: 'aviso', tipo: 'concluida', atividade: { titulo: 'A', slug: 'a' }, texto: 'concluída' })
            await Promise.all([responder, perna.capt.criarOpts.perguntar({ tipo: 'pergunta', texto: 'Concluí. O que mais?' })])
          }
        },
        {}
      ]
    })
    conferir('fechou e o Jean pediu outra coisa: sessão nova, e o papel é o de quem abre (PO)', r.pernas.length === 2 && r.pernas[1].resume === undefined && agenteDe(r.eventos).join(' ') === 'arquiteta/fechamento:inicio po:inicio', `${r.pernas.length} ${agenteDe(r.eventos).join(' ')}`)
    conferir('...com as ferramentas, o contrato e o prompt da sessão nova', mesmaLista(r.pernas[1].allowed, FERRAMENTAS_PO) && r.pernas[1].systemPrompt.includes('Você é a PO') && r.pernas[1].prompt.includes('NOVA') && r.pernas[1].prompt.includes('agora quero outra coisa'))
    conferir('...e o contexto do projeto foi remontado', r.pernas[1].systemPrompt.includes('[CONTEXTO DO PROJETO]'))
  }

  // =========================================================================
  console.log('\n(9b) Texto solto vira pergunta também nas pernas por papel')
  // =========================================================================
  limpar()
  {
    ate('executando')
    const arquivoPergunta = join(sessoes, 'arq-teste.pergunta.json')
    let pergunta = null
    const responder = new Promise((ok) => {
      const t = setInterval(() => {
        if (!existsSync(arquivoPergunta)) return
        pergunta = JSON.parse(readFileSync(arquivoPergunta, 'utf8'))
        writeFileSync(join(sessoes, 'arq-teste.resposta.json'), JSON.stringify({ id: pergunta.id, texto: 'faça pelo caminho B', aprovado: false }))
        clearInterval(t)
        ok()
      }, 30)
    })
    const r = await rodar(ponte, { roteiro: [{ texto: 'Preciso saber qual caminho seguir.' }, {}] })
    await responder
    conferir('o techlead terminou com texto: a pergunta diz quem é (o techlead, não a Arquiteta)', pergunta?.texto.includes('O techlead terminou o turno') && pergunta.texto.includes('Preciso saber'), pergunta?.texto)
    conferir('a resposta reabre a MESMA sessão do techlead (resume) e não manda perguntar_ao_jean (ele não tem a ferramenta)', r.pernas.length === 2 && r.pernas[1].resume === r.pernas[0].sessao && r.pernas[1].prompt.includes('faça pelo caminho B') && !r.pernas[1].prompt.includes('perguntar_ao_jean') && r.pernas[1].prompt.includes('ferramentas do seu papel'), r.pernas[1]?.prompt)
    conferir('...e continua techlead, sem evento de troca', agenteDe(r.eventos).join(' ') === 'techlead:inicio')
  }

  // =========================================================================
  console.log('\n(10) O vigia: o modelo da retomada pela mesma tabela por estado')
  // =========================================================================
  {
    process.env.MIKOSHI_VIGIA_SEM_MAIN = '1'
    const vigia = await import(url('ponte/vigia.mjs'))
    const m = vigia.modeloDaRetomada
    const OPUS = 'claude-opus-5'
    const SONNET = 'claude-sonnet-5'
    conferir('spec, plano, aguardando-ok, registrada, recebida: Opus', ['spec', 'plano', 'aguardando-ok', 'registrada', 'recebida'].every((e) => m(e, SONNET) === OPUS))
    conferir('revisao e aguardando-merge: Opus (a Arquiteta do fechamento)', m('revisao', SONNET) === OPUS && m('aguardando-merge', SONNET) === OPUS)
    conferir('executando e qa: Sonnet, mesmo que a última sessão tenha sido Opus', m('executando', OPUS) === SONNET && m('qa', OPUS) === SONNET)
    conferir('executando com triagem aberta: Opus (a bola está com a Arquiteta)', m('executando', SONNET, { triagemAberta: true }) === OPUS)
    conferir('estado desconhecido: o modelo em que a sessão estava; sem ele, Sonnet', m('futuro', OPUS) === OPUS && m('futuro', '') === SONNET)
    limpar()
    ate('executando')
    const pasta = pastaViva()
    conferir('triagemEstaAberta: sem arquivo, não', vigia.triagemEstaAberta(pasta) === false)
    writeFileSync(join(pasta, 'triagem.json'), JSON.stringify({ id: 't-1' }))
    conferir('triagemEstaAberta: arquivo sem resposta, sim', vigia.triagemEstaAberta(pasta) === true)
    writeFileSync(join(pasta, 'triagem.json'), JSON.stringify({ id: 't-1', resposta: { decisao: 'fase' } }))
    conferir('triagemEstaAberta: respondida, não', vigia.triagemEstaAberta(pasta) === false)
  }

  // =========================================================================
  console.log('\n(11) Puras: decidirPerna e promptDeAbertura')
  // =========================================================================
  {
    limpar()
    const d0 = ponte.decidirPerna({ agentes, home, apelido: 'teste', modo: undefined })
    conferir('decidirPerna sem atividade: po, não legada', d0.papel === 'po' && d0.legado === false && d0.atividade === null)
    ate('plano')
    conferir('decidirPerna em "plano" (com PO): arquiteta/plano', JSON.stringify([ponte.decidirPerna({ agentes, home, apelido: 'teste' }).papel, ponte.decidirPerna({ agentes, home, apelido: 'teste' }).momento]) === '["arquiteta","plano"]')
    conferir('decidirPerna com modo ou sem o bundle: a Arquiteta de antes (legada)', ponte.decidirPerna({ agentes, home, apelido: 'teste', modo: 'consulta' }).legado === true && ponte.decidirPerna({ agentes: null, home, apelido: 'teste' }).legado === true)
    conferir('decidirPerna de outro projeto: não vê a atividade do teste', ponte.decidirPerna({ agentes, home, apelido: 'outro' }).papel === 'po')
    for (const [papel, momento] of [['po'], ['arquiteta', 'plano'], ['arquiteta', 'triagem'], ['arquiteta', 'fechamento'], ['techlead'], ['qa']]) {
      const t = ponte.promptDeAbertura(papel, momento, { pedido: 'o pedido', comPo: true })
      conferir(`promptDeAbertura(${papel}${momento ? `/${momento}` : ''}): curto, manda começar por estado_da_atividade`, t.length < 800 && t.includes('estado_da_atividade'), t)
    }
    conferir('promptDeAbertura: só a PO e a Arquiteta do plano levam o pedido do Jean', ['techlead', 'qa'].every((p) => !ponte.promptDeAbertura(p, undefined, { pedido: 'o pedido' }).includes('o pedido')) && ponte.promptDeAbertura('po', undefined, { pedido: 'o pedido' }).includes('> o pedido'))
    conferir('promptDeVoltaDaTriagem sem resposta não quebra', ponte.promptDeVoltaDaTriagem(null).includes('triagem.json'))
  }

  // =========================================================================
  console.log('\n(12) Os estados novos da ponte: a lista de "não vivos" não os pega')
  // =========================================================================
  for (const estado of ['spec', 'plano', 'aguardando-ok', 'executando', 'qa', 'revisao', 'aguardando-merge']) {
    limpar()
    const slug = `teste-${estado}`
    mkdirSync(join(home, 'atividades', slug), { recursive: true })
    writeFileSync(join(home, 'atividades', slug, 'atividade.json'), JSON.stringify({ apelido: 'teste', slug, titulo: slug, estado }))
    conferir(`atividadeViva: "${estado}" é viva`, ponte.atividadeViva(home, 'teste')?.slug === slug)
  }

  // =========================================================================
  console.log('\n(13) julgar_fase e as passagens de bola são marcos; o evento agente vai ao histórico')
  // =========================================================================
  {
    const { classificarTexto, criarOuvinteDoHistoriador, PASSAGENS_DE_BOLA } = ponte
    const marco = (ferramenta, input) => classificarTexto('Vou seguir.', { ferramenta: `mcp__arquiteta__${ferramenta}`, input })
    conferir('classificarTexto: julgar_fase com passou:true é marco; com passou:false, não', marco('julgar_fase', { passou: true }) === 'marco' && marco('julgar_fase', { passou: false }) === 'narracao')
    conferir('classificarTexto: as cinco passagens de bola são marco', PASSAGENS_DE_BOLA.length === 5 && PASSAGENS_DE_BOLA.every((n) => marco(n, {}) === 'marco'), PASSAGENS_DE_BOLA.join())
    conferir('classificarTexto: pergunta continua ganhando (perguntar_ao_jean) e marcar_fase não mudou', marco('perguntar_ao_jean', {}) === 'pergunta' && marco('marcar_fase', { resultado: 'ok' }) === 'marco' && marco('marcar_fase', { resultado: 'falhou' }) === 'narracao')

    const chamadas = []
    const ouvinte = criarOuvinteDoHistoriador({ aoMarco: (tipo, dados) => chamadas.push({ tipo, dados }) }, '/home/teste')
    ouvinte({ event: 'atividade', resumo: { slug: 'lista-de-itens' } })
    ouvinte({ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__julgar_fase', input: { numero: 2, passou: true, veredito: 'ok' }, ator: 'techlead' })
    ouvinte({ event: 'ferramenta-inicio', nome: 'mcp__arquiteta__julgar_fase', input: { numero: 3, passou: false, veredito: 'falhou' }, ator: 'techlead' })
    conferir('julgar_fase vira o marco "fase" (passou → ok, não passou → falhou), como marcar_fase', chamadas.length === 2 && chamadas[0].tipo === 'fase' && chamadas[0].dados.numero === 2 && chamadas[0].dados.resultado === 'ok' && chamadas[1].dados.resultado === 'falhou' && chamadas[0].dados.slug === 'lista-de-itens', JSON.stringify(chamadas))
    chamadas.length = 0
    const papelDe = { entregar_para_qa: 'techlead', entregar_veredito_qa: 'qa', pedir_triagem: 'techlead', responder_triagem: 'arquiteta', registrar_pendencias: 'arquiteta' }
    PASSAGENS_DE_BOLA.forEach((n, i) => ouvinte({ event: 'ferramenta-inicio', nome: `mcp__arquiteta__${n}`, input: { x: i }, ator: papelDe[n], em: `2026-10-27T10:0${i}:00.000Z` }))
    conferir(
      'cada passagem de bola é um marco "passagem" com o papel que a fez, a entrada e o carimbo',
      chamadas.length === 5 && chamadas.every((c, i) => c.tipo === 'passagem' && c.dados.marco === PASSAGENS_DE_BOLA[i] && c.dados.papel === papelDe[PASSAGENS_DE_BOLA[i]] && c.dados.input.x === i && c.dados.em.endsWith(`0${i}:00.000Z`) && c.dados.slug === 'lista-de-itens'),
      JSON.stringify(chamadas.map((c) => [c.dados.marco, c.dados.papel]))
    )
    chamadas.length = 0
    ouvinte({ event: 'agente', papel: 'techlead', motivo: 'troca', em: 'X' })
    conferir('o evento agente vira o marco "agente"', chamadas.length === 1 && chamadas[0].tipo === 'agente' && chamadas[0].dados.papel === 'techlead' && chamadas[0].dados.motivo === 'troca' && chamadas[0].dados.slug === 'lista-de-itens')
  }

  // =========================================================================
  console.log('\n(14) Todo evento da ponte leva ator = papel da perna (na legada, arquiteta)')
  // =========================================================================
  limpar()
  {
    const svc = abrir('medio')
    const r = await rodar(ponte, { roteiro: [{ mudar: () => svc.aprovarSpec('ok') }, {}] })
    const semAtor = r.eventos.filter((e) => !e.ator).map((e) => e.event)
    conferir('nenhum evento sem ator (sessao, texto, ferramenta-resultado, agente, atividade, turno-fim…)', semAtor.length === 0, semAtor.join())
    const de = (evento, papel) => r.eventos.filter((e) => e.event === evento && e.ator === papel).length
    conferir('o ator acompanha a perna: sessao, texto e ferramenta-resultado da PO e depois da Arquiteta', de('sessao', 'po') === 1 && de('sessao', 'arquiteta') === 1 && de('texto', 'po') > 0 && de('texto', 'arquiteta') > 0 && de('ferramenta-resultado', 'po') > 0 && de('ferramenta-resultado', 'arquiteta') > 0, JSON.stringify(r.eventos.filter((e) => e.event === 'sessao' || e.event === 'texto').map((e) => [e.event, e.ator])))
    const agente = r.eventos.filter((e) => e.event === 'agente').map((e) => `${e.papel}:${e.ator}`)
    conferir('o evento agente já sai com o ator do papel que assume', agente.join() === 'po:po,arquiteta:arquiteta', agente.join())
    conferir('o turno-fim leva o ator da última perna', r.eventos.find((e) => e.event === 'turno-fim')?.ator === 'arquiteta')
  }
  limpar()
  {
    const arquivoPergunta = join(sessoes, 'arq-teste.pergunta.json')
    const responder = new Promise((ok) => {
      const t = setInterval(() => {
        if (!existsSync(arquivoPergunta)) return
        const q = JSON.parse(readFileSync(arquivoPergunta, 'utf8'))
        writeFileSync(join(sessoes, 'arq-teste.resposta.json'), JSON.stringify({ id: q.id, texto: 'ok', aprovado: false }))
        clearInterval(t)
        ok()
      }, 30)
    })
    ate('executando')
    const r = await rodar(ponte, {
      roteiro: [
        {
          mudar: async (perna) => {
            await Promise.all([responder, perna.capt.criarOpts.perguntar({ tipo: 'pergunta', texto: 'qual caminho?' })])
          },
          espera: false
        }
      ]
    })
    const p = r.eventos.filter((e) => e.event === 'pergunta' || e.event === 'resposta')
    conferir('pergunta e resposta levam o ator da perna (techlead)', p.length === 2 && p.every((e) => e.ator === 'techlead'), JSON.stringify(p.map((e) => [e.event, e.ator])))
  }
  limpar()
  {
    // A legada: 'arquiteta' em tudo, inclusive no que a ponte nova passou a carimbar.
    const slug = 'teste-legada2'
    mkdirSync(join(home, 'atividades', slug), { recursive: true })
    writeFileSync(join(home, 'atividades', slug, 'atividade.json'), JSON.stringify({ apelido: 'teste', slug, titulo: 'Legada', estado: 'executando', fases: [], pasta: join(home, 'atividades', slug) }))
    const r = await rodar(ponte)
    conferir('perna legada: todo evento com ator "arquiteta"', r.eventos.length > 5 && r.eventos.every((e) => e.ator === 'arquiteta'), JSON.stringify(r.eventos.filter((e) => e.ator !== 'arquiteta').map((e) => [e.event, e.ator])))
    const c = await rodar(ponte, { modo: 'consulta' })
    conferir('consulta: idem', c.eventos.length > 3 && c.eventos.every((e) => e.ator === 'arquiteta'))
  }
  {
    // Evento que já vem etiquetado (o executor/revisor que a arquiteta.ts reemite) mantém a etiqueta dele.
    limpar()
    ate('executando')
    const r = await rodar(ponte, { roteiro: [{ mudar: (perna) => perna.capt.criarOpts.emitir({ event: 'fase-fim', fase: 1, ator: 'executor' }), espera: false }] })
    conferir('a etiqueta do executor vence a da perna', r.eventos.find((e) => e.event === 'fase-fim')?.ator === 'executor')
  }

  // =========================================================================
  console.log('\n(15) O texto de retomada do vigia fala com o papel do estado')
  // =========================================================================
  {
    const vigia = await import(url('ponte/vigia.mjs'))
    const base = { titulo: 'Lista', slug: 'lista', pasta: join(home, 'atividades', 'lista') }
    const txt = (a) => vigia.textoDaRetomada({ ...base, comPo: true, ...a }, 2)
    mkdirSync(base.pasta, { recursive: true })
    const exec = txt({ estado: 'executando', agente: 'techlead' })
    conferir('executando: ao techlead, laço de fase, sem mandar concluir', exec.includes('Você é o techlead') && exec.includes('laço de fase') && !exec.includes('concluir_atividade') && exec.includes('tentativa 2 de 3') && exec.includes('"executando"'), exec)
    writeFileSync(join(base.pasta, 'triagem.json'), JSON.stringify({ id: 't-1' }))
    conferir('executando com triagem aberta: à Arquiteta, para responder a triagem', txt({ estado: 'executando' }).includes('responder_triagem') && !txt({ estado: 'executando' }).includes('laço de fase'))
    rmSync(join(base.pasta, 'triagem.json'))
    const qa = txt({ estado: 'qa', agente: 'qa' })
    conferir('qa: à QA, retomar a prova e terminar com o veredito', qa.includes('Você é a QA') && qa.includes('entregar_veredito_qa') && !qa.includes('concluir_atividade'), qa)
    for (const estado of ['revisao', 'aguardando-merge']) {
      const f = txt({ estado })
      conferir(`${estado}: à Arquiteta, para fechar`, f.includes('Você é a Arquiteta, no fechamento') && f.includes('concluir_atividade'), f)
    }
    conferir('spec, plano, aguardando-ok, recebida: o texto de sempre', ['spec', 'plano', 'aguardando-ok', 'recebida'].every((estado) => { const t = txt({ estado }); return t.includes('aprovar_spec / aprovar_plano') && t.includes('concluir_atividade') && !t.includes('Você é o techlead') }))
    const legada = vigia.textoDaRetomada({ ...base, estado: 'executando' }, 1)
    conferir('atividade LEGADA em executando (sem comPo nem agente): o texto de sempre, não o do techlead', legada.includes('aprovar_spec / aprovar_plano') && !legada.includes('Você é o techlead') && legada.includes('tentativa 1 de 3'))
  }
  // =========================================================================
  console.log('\n(16) G.29 melhorias por agente, itens 9 e 10: abertura inline da triagem e do fechamento; teto de observações')
  // =========================================================================
  {
    const { TETO_OBSERVACOES_POR_PERNA, TETO_OBSERVACOES_NO_PLANO, TETO_PROMPT_DE_ABERTURA, MENSAGEM_TETO_DE_OBSERVACOES, MENSAGEM_TETO_DE_OBSERVACOES_NO_PLANO, comporComTeto } = ponte
    const OBSERVAR = 'mcp__arquiteta__observar_projeto'
    const agora = new Date().toISOString()
    const jsonl = (linhas) => `${linhas.map((l) => JSON.stringify(l)).join('\n')}\n`
    const diffDe = (arquivos) =>
      arquivos
        .map(([nome, mais, menos]) => `diff --git a/${nome} b/${nome}\nindex 111..222 100644\n--- a/${nome}\n+++ b/${nome}\n@@ -1,${menos} +1,${mais} @@\n${'-linha velha\n'.repeat(menos)}${'+linha nova\n'.repeat(mais)}`)
        .join('')
    const SPEC_JSON = {
      tipo: 'desenvolvimento',
      porte: 'medio',
      objetivo: 'listar itens',
      dentro: [],
      fora: [],
      criterios: [
        { id: 'C1', texto: 'quando abro a tela, vejo a lista', provaPor: 'tela' },
        { id: 'C2', texto: 'quando chamo a API, ela devolve cinco itens', provaPor: 'api' }
      ],
      contrato: { muda: false },
      decidiSozinha: [],
      aprovadaEm: agora
    }
    const FRASE = 'Decida com o que está acima; `observar_projeto` nesta perna tem teto de 2 chamadas.'
    /** A atividade no ponto da triagem: fase 1 em curso (instrução longa), fase 2 pendente, uma triagem aberta que cita a-1. */
    const montarTriagem = () => {
      const svc = ate('executando')
      const pasta = pastaViva()
      svc.marcarFaseEmCurso(1, `Monte a tela da lista de itens. ${'detalhe da instrução '.repeat(40)}FIM-DA-INSTRUCAO`)
      mkdirSync(join(pasta, 'fases'), { recursive: true })
      writeFileSync(join(pasta, 'spec.json'), JSON.stringify(SPEC_JSON))
      writeFileSync(
        join(pasta, 'fases', 'achados.jsonl'),
        jsonl([
          { id: 'a-1', em: agora, origem: 'techlead', fase: 1, nivel: 'corrige', oQue: 'falta a linha de uso do comando prazo', onde: 'bin/tarefa.js:40', destino: null },
          { id: 'a-2', em: agora, origem: 'qa', fase: null, nivel: 'bloqueia', oQue: 'a lista não aparece sem login', onde: 'src/lista.js:12', destino: null },
          { id: 'a-3', em: agora, origem: 'dev', fase: 1, nivel: 'nit', oQue: 'NIT-NAO-CITADO', onde: 'x.js:1', destino: null },
          { id: 'a-4', em: agora, origem: 'review', fase: 1, nivel: 'bloqueia', oQue: 'BLOQUEIO-JA-DESTINADO', onde: 'y.js:2', destino: 'fase:3' }
        ])
      )
      writeFileSync(join(pasta, 'fases', 'fase-1.resumo.md'), `# Fase 1 — tentativa 1\n\nImplementei a tela da lista em src/lista.js e acrescentei o teste. RESUMO-DO-DEV ${'mais um detalhe do resumo '.repeat(60)}FIM-DO-RESUMO\n`)
      writeFileSync(join(pasta, 'fases', 'fase-1.diff'), diffDe([['src/lista.js', 12, 2], ['README.md', 3, 0]]))
      writeFileSync(join(pasta, 'triagem.json'), JSON.stringify({ id: 't-1', em: agora, motivo: 'O campo X bloqueia o C1 e a guarda recusou a fase', fase: 1, bloqueia: true, achados: ['a-1'] }))
      svc.abrirTriagem()
      return { svc, pasta }
    }

    // ---- (a) a perna de triagem abre com o material inline
    limpar()
    montarTriagem()
    const triagemInline = (await rodar(ponte, { roteiro: [{}] })).pernas[0].prompt
    conferir('triagem inline: a Arquiteta/triagem abre e manda começar pelo estado', triagemInline.includes('no momento da TRIAGEM') && triagemInline.includes('estado_da_atividade') && triagemInline.includes('responder_triagem'), triagemInline.slice(0, 300))
    conferir('triagem inline: o motivo e o cabeçalho do triagem.json (id, fase, bloqueia, achados citados)', triagemInline.includes('O campo X bloqueia o C1') && triagemInline.includes('t-1 · fase 1 · bloqueia: sim · achados citados: a-1'), triagemInline)
    conferir('triagem inline: o achado citado e o bloqueio sem destino entram (id, nível, oQue, onde, origem)', triagemInline.includes('a-1 [corrige]') && triagemInline.includes('falta a linha de uso do comando prazo') && triagemInline.includes('bin/tarefa.js:40') && triagemInline.includes('a-2 [bloqueia]') && triagemInline.includes('origem qa'), triagemInline)
    conferir('triagem inline: nit não citado e bloqueio já destinado ficam de fora', !triagemInline.includes('NIT-NAO-CITADO') && !triagemInline.includes('BLOQUEIO-JA-DESTINADO'))
    conferir('triagem inline: a fase da triagem com número, nome, estado, tentativa, origem e atende', triagemInline.includes('Fase 1 «Tela da lista» — em-curso, tentativa 1, origem plano, atende C1 ← a da triagem'), triagemInline)
    conferir('triagem inline: a fase pendente também está em jogo', triagemInline.includes('Fase 2 «API da lista» — pendente'))
    conferir('triagem inline: a instrução vem resumida em 300 caracteres', triagemInline.includes('instrução (resumida): Monte a tela da lista de itens.') && !triagemInline.includes('FIM-DA-INSTRUCAO'))
    conferir('triagem inline: o resumo do dev em 800 caracteres', triagemInline.includes('RESUMO-DO-DEV') && !triagemInline.includes('FIM-DO-RESUMO') && !triagemInline.includes('# Fase 1 — tentativa 1'))
    conferir('triagem inline: o stat do fase-1.diff, contado pela ponte', triagemInline.includes('src/lista.js | +12 -2') && triagemInline.includes('README.md | +3 -0'), triagemInline)
    conferir('triagem inline: os critérios da SPEC, id e texto', triagemInline.includes('C1 [tela]: quando abro a tela, vejo a lista') && triagemInline.includes('C2 [api]: quando chamo a API, ela devolve cinco itens'))
    conferir('triagem inline: termina com a frase do teto e cabe no teto', triagemInline.endsWith(FRASE) && triagemInline.length <= TETO_PROMPT_DE_ABERTURA, `${triagemInline.length}`)
    console.log(`\n----- EXEMPLO REAL: prompt de abertura da triagem (${triagemInline.length} caracteres) -----\n${triagemInline}\n----- fim do exemplo -----\n`)

    // ---- (b) a perna de fechamento
    limpar()
    {
      const svc = ate('revisao')
      const pasta = pastaViva()
      mkdirSync(join(pasta, 'fases'), { recursive: true })
      writeFileSync(join(pasta, 'spec.json'), JSON.stringify(SPEC_JSON))
      if (!existsSync(join(pasta, 'qa.json'))) writeFileSync(join(pasta, 'qa.json'), JSON.stringify({ rodada: 1, em: agora, veredito: 'aprovado', criterios: aprova.criterios, notas: [] }))
      writeFileSync(
        join(pasta, 'REVIEW.md'),
        `# Review da fase 1\n\nFASE-1-FORA-DO-FINAL\n\n<!-- review-final -->\n# Review final — Lista de itens (2026-10-27 20:00)\n\nVeredito: corrige. REVIEW-FINAL-CONTEUDO falta a linha de uso em bin/tarefa.js:40.\n<!-- /review-final -->\n`
      )
      writeFileSync(
        join(pasta, 'pendencias.json'),
        JSON.stringify({ pendencias: [{ id: 'p-1', titulo: 'Documentar o quarto estado', motivo: 'não coube nesta atividade', achados: ['a-2'], nivel: 'endurece', subAtividade: null }] })
      )
      writeFileSync(
        join(pasta, 'fases', 'achados.jsonl'),
        jsonl([
          { id: 'a-1', em: agora, origem: 'review', fase: 1, nivel: 'corrige', oQue: 'ACHADO-ABERTO-DO-REVIEW', onde: 'bin/tarefa.js:40', destino: null },
          { id: 'a-2', em: agora, origem: 'review', fase: 2, nivel: 'endurece', oQue: 'ACHADO-JA-DESTINADO', onde: 'README.md:3', destino: 'pendencia:p-1' }
        ])
      )
      writeFileSync(join(pasta, 'fases', 'fase-1.diff'), diffDe([['src/lista.js', 12, 2], ['README.md', 3, 0]]))
      writeFileSync(join(pasta, 'fases', 'fase-2.diff'), diffDe([['src/lista.js', 20, 3], ['src/api.js', 8, 0]]))
      const r = await rodar(ponte, { roteiro: [{}] })
      const fe = r.pernas[0].prompt
      conferir('fechamento inline: a Arquiteta/fechamento abre', fe.includes('no momento do FECHAMENTO') && agenteDe(r.eventos).join() === 'arquiteta/fechamento:inicio', agenteDe(r.eventos).join())
      conferir('fechamento inline: o status das fases (número, nome, estado, origem, tentativa) e os critérios', fe.includes('Fase 1 «Tela da lista» — ok, tentativa 1, origem plano, atende C1') && fe.includes('Fase 2 «API da lista» — ok, tentativa 1') && fe.includes('C2 [api]: quando chamo a API, ela devolve cinco itens'), fe)
      conferir('fechamento inline: só o último bloco do REVIEW.md (o review final)', fe.includes('REVIEW-FINAL-CONTEUDO') && fe.includes('# Review final — Lista de itens') && !fe.includes('FASE-1-FORA-DO-FINAL') && !fe.includes('review-final -->'), fe)
      conferir('fechamento inline: o resumo da QA (veredito, rodada, critérios com resultado)', fe.includes('rodada 1, veredito: aprovado') && fe.includes('C1: passou') && fe.includes('C2: passou'), fe)
      conferir('fechamento inline: pendencias.json e só os achados SEM destino', fe.includes('p-1 [endurece] Documentar o quarto estado') && fe.includes('ACHADO-ABERTO-DO-REVIEW') && !fe.includes('ACHADO-JA-DESTINADO'))
      conferir('fechamento inline: o stat agregado é a união dos fase-N.diff (o mais novo de cada arquivo vence; o que sumiu fica marcado)', fe.includes('3 arquivo(s), +31 -3') && fe.includes('src/lista.js | +20 -3') && fe.includes('src/api.js | +8 -0') && fe.includes('README.md | +3 -0 (só até fase-1.diff)'), fe)
      conferir('fechamento inline: termina com a frase do teto e cabe no teto', fe.endsWith(FRASE) && fe.length <= TETO_PROMPT_DE_ABERTURA, `${fe.length}`)
      console.log(`\n----- EXEMPLO REAL: prompt de abertura do fechamento (${fe.length} caracteres) -----\n${fe}\n----- fim do exemplo -----\n`)

      // Na retomada (resume) nada disso é reenviado: o prompt é o do lançador.
      svc.gravarSessaoDoPapel('arquiteta', 'sessao-do-fechamento')
      const retomada = await rodar(await importarPonte('sessao-do-fechamento'), { pedido: 'Retomada automática: continue de onde parou.', roteiro: [{}] })
      const rp = retomada.pernas[0]
      conferir('retomada por resume: o prompt é o do lançador, sem o material inline', rp.resume === 'sessao-do-fechamento' && rp.prompt.startsWith('Retomada automática') && !rp.prompt.includes('REVIEW-FINAL-CONTEUDO') && !rp.prompt.includes('src/lista.js'), rp.prompt)
    }

    // ---- (d) o teto de 12 mil caracteres corta e avisa
    limpar()
    {
      ate('revisao')
      const pasta = pastaViva()
      mkdirSync(join(pasta, 'fases'), { recursive: true })
      writeFileSync(join(pasta, 'spec.json'), JSON.stringify({ ...SPEC_JSON, criterios: Array.from({ length: 40 }, (_, i) => ({ id: `C${i + 1}`, texto: `critério ${i + 1} ${'longo '.repeat(40)}`, provaPor: 'codigo' })) }))
      writeFileSync(join(pasta, 'REVIEW.md'), `<!-- review-final -->\n# Review final\n\n${'linha do review '.repeat(1500)}FIM-DO-REVIEW\n<!-- /review-final -->\n`)
      writeFileSync(join(pasta, 'qa.json'), JSON.stringify({ rodada: 2, em: agora, veredito: 'reprovado', criterios: Array.from({ length: 30 }, (_, i) => ({ id: `C${i + 1}`, resultado: 'falhou', como: 'x', oQueVi: `vi ${'coisa '.repeat(30)}`, esperava: `esperava ${'outra '.repeat(30)}` })), notas: [] }))
      writeFileSync(
        join(pasta, 'pendencias.json'),
        JSON.stringify({ pendencias: Array.from({ length: 40 }, (_, i) => ({ id: `p-${i + 1}`, titulo: `pendência ${i + 1} ${'título '.repeat(10)}`, motivo: `motivo ${'longo '.repeat(30)}`, achados: [], nivel: 'endurece', subAtividade: null })) })
      )
      writeFileSync(
        join(pasta, 'fases', 'achados.jsonl'),
        jsonl(Array.from({ length: 40 }, (_, i) => ({ id: `a-${i + 1}`, em: agora, origem: 'review', fase: 1, nivel: 'corrige', oQue: `achado ${i + 1} ${'detalhe '.repeat(40)}`, onde: `src/arquivo${i}.js:${i + 1}`, destino: null })))
      )
      writeFileSync(join(pasta, 'fases', 'fase-1.diff'), diffDe(Array.from({ length: 120 }, (_, i) => [`src/modulo/arquivo-com-nome-comprido-${i}.js`, i + 1, 1])))
      const r = await rodar(ponte, { roteiro: [{}] })
      const grande = r.pernas[0].prompt
      conferir('teto: com material demais o prompt NÃO passa de 12 mil caracteres', grande.length <= TETO_PROMPT_DE_ABERTURA, `${grande.length}`)
      conferir('teto: o review passa por 4 mil caracteres e diz que foi cortado', grande.includes('(cortado: o review final tem') && !grande.includes('FIM-DO-REVIEW'))
      conferir('teto: o aviso diz o que foi cortado ou ficou de fora, e a frase final continua no fim', grande.includes('Aviso: o prompt de abertura tem teto de 12000 caracteres') && /cortada\(s\) no fim|fora por falta de espaço/.test(grande) && grande.endsWith(FRASE), grande.slice(-900))
      console.log(`\n----- EXEMPLO: o aviso do teto (prompt de ${grande.length} caracteres) -----\n${grande.slice(grande.indexOf('(Aviso:'))}\n----- fim do exemplo -----\n`)
      conferir('teto: a ordem de importância é respeitada (o status e o review entram antes do que foi cortado)', grande.indexOf('### plano.json / atividade.json e spec.json') < grande.indexOf('### REVIEW.md') && grande.includes('Fase 1 «Tela da lista»'))
      // A conta pura: nenhum tamanho de seção estoura o teto, e sem estouro não há aviso.
      let nuncaPassa = true
      for (const tam of [0, 100, 3000, 6000, 11000, 30000]) {
        const t = comporComTeto({ abertura: 'A'.repeat(300), secoes: [1, 2, 3, 4].map((k) => ({ titulo: `S${k}`, texto: 'x'.repeat(tam) })), fecho: FRASE })
        if (t.length > TETO_PROMPT_DE_ABERTURA) nuncaPassa = false
      }
      const folgado = comporComTeto({ abertura: 'A', secoes: [{ titulo: 'S1', texto: 'pouco' }], fecho: FRASE })
      conferir('teto: comporComTeto nunca passa do teto, e não avisa quando tudo cabe', nuncaPassa && !folgado.includes('Aviso:') && folgado.includes('### S1\npouco'))
    }

    // ---- (c) o teto de observações
    limpar()
    {
      ate('executando')
      writeFileSync(join(pastaViva(), 'triagem.json'), JSON.stringify({ id: 't-1', em: agora, motivo: 'preciso de uma decisão', fase: 1, bloqueia: true, achados: [] }))
      const hook = (perna) => perna.options.hooks?.PreToolUse?.find((h) => h.matcher === OBSERVAR)?.hooks?.[0]
      const saidas = []
      const r = await rodar(ponte, {
        roteiro: [
          {
            antes: async (perna) => {
              const h = hook(perna)
              for (const id of ['o1', 'o2', 'o3']) saidas.push(await h({ tool_name: OBSERVAR, tool_input: {}, tool_use_id: id }))
              // a MESMA chamada vista também pelo canUseTool não conta duas vezes; a seguinte (4ª) é recusada de novo
              saidas.push(await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: 'o3' }))
              saidas.push(await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: 'o4' }))
            }
          }
        ]
      })
      const recusas = r.eventos.filter((e) => e.event === 'observacao-recusada')
      conferir('teto na triagem: a 1ª e a 2ª observações passam pelo hook', JSON.stringify(saidas[0]) === '{}' && JSON.stringify(saidas[1]) === '{}', JSON.stringify(saidas.slice(0, 2)))
      conferir('teto na triagem: a 3ª é recusada pelo hook (PreToolUse deny) com a mensagem do teto', saidas[2]?.hookSpecificOutput?.permissionDecision === 'deny' && saidas[2].hookSpecificOutput.permissionDecisionReason === MENSAGEM_TETO_DE_OBSERVACOES, JSON.stringify(saidas[2]))
      conferir('teto: a mensagem aponta o que o prompt trouxe e diz o que fazer se faltou algo', MENSAGEM_TETO_DE_OBSERVACOES.startsWith('teto de 2 observações nesta perna: o prompt de abertura já trouxe a triagem/o review, os achados, as fases e os critérios.') && MENSAGEM_TETO_DE_OBSERVACOES.endsWith('vira melhoria do prompt.'))
      conferir('teto na triagem: o canUseTool também recusa (cinto), a mesma chamada não conta de novo e a 4ª segue recusada', saidas[3]?.behavior === 'deny' && saidas[3].message === MENSAGEM_TETO_DE_OBSERVACOES && saidas[4]?.behavior === 'deny', JSON.stringify(saidas.slice(3)))
      conferir('evento observacao-recusada { papel, momento, n }: uma vez por chamada recusada (3 e 4)', recusas.length === 2 && recusas[0].papel === 'arquiteta' && recusas[0].momento === 'triagem' && recusas[0].n === 3 && recusas[1].n === 4, JSON.stringify(recusas))
      conferir('TETO_OBSERVACOES_POR_PERNA é 2', TETO_OBSERVACOES_POR_PERNA === 2)
    }

    // Fechamento: a 3ª recusada pelo canUseTool, com o evento do momento certo.
    limpar()
    {
      ate('revisao')
      const saidas = []
      const r = await rodar(ponte, {
        roteiro: [
          {
            antes: async (perna) => {
              for (const id of ['f1', 'f2', 'f3']) saidas.push(await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: id }))
              saidas.push(perna.options.hooks?.PreToolUse?.some((h) => h.matcher === OBSERVAR))
            }
          }
        ]
      })
      conferir('teto no fechamento: 1ª e 2ª passam, a 3ª é recusada com a mensagem', saidas[0]?.behavior === 'allow' && saidas[1]?.behavior === 'allow' && saidas[2]?.behavior === 'deny' && saidas[2].message === MENSAGEM_TETO_DE_OBSERVACOES, JSON.stringify(saidas))
      conferir('teto no fechamento: o hook também está armado', saidas[3] === true)
      const e = r.eventos.filter((x) => x.event === 'observacao-recusada')
      conferir('evento do fechamento: { arquiteta, fechamento, 3 }', e.length === 1 && e[0].papel === 'arquiteta' && e[0].momento === 'fechamento' && e[0].n === 3, JSON.stringify(e))
    }

    // Plano COM PO: teto de 6 (item 3, 28/10). Techlead, plano SEM PO e perna legada: sem teto.
    limpar()
    {
      ate('plano')
      const saidas = []
      const r = await rodar(ponte, {
        roteiro: [
          {
            antes: async (perna) => {
              for (let k = 1; k <= 7; k++) saidas.push((await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: `p${k}` })))
              saidas.push(perna.options.hooks?.PreToolUse?.some((h) => h.matcher === OBSERVAR) ?? false)
              // o hook (que é quem barra de verdade, já que allowedTools nem consulta o canUseTool) vê a 8ª do mesmo jeito
              saidas.push(await perna.options.hooks.PreToolUse.find((h) => h.matcher === OBSERVAR).hooks[0]({ tool_name: OBSERVAR, tool_input: {}, tool_use_id: 'p8' }))
            }
          }
        ]
      })
      const recusas = r.eventos.filter((e) => e.event === 'observacao-recusada')
      conferir('plano (com PO): da 1ª à 6ª observação passam', saidas.slice(0, 6).every((s) => s.behavior === 'allow'), JSON.stringify(saidas.slice(0, 6).map((s) => s.behavior)))
      conferir('plano (com PO): a 7ª é recusada, com a mensagem do plano (SPEC, perguntas da PO, discovery, .IA; "uma observação que junte vários comandos")', saidas[6].behavior === 'deny' && saidas[6].message === MENSAGEM_TETO_DE_OBSERVACOES_NO_PLANO && saidas[6].message.startsWith('teto de 6 observações nesta perna: o prompt de abertura já trouxe a SPEC, as perguntas da PO, o discovery dela e o índice da `.IA`.') && saidas[6].message.endsWith('Decida com isso; o que faltar, numa observação que junte vários comandos.'), JSON.stringify(saidas[6]))
      conferir('plano (com PO): o hook de teto está armado e a 8ª também é recusada (PreToolUse deny)', saidas[7] === true && saidas[8]?.hookSpecificOutput?.permissionDecision === 'deny' && saidas[8].hookSpecificOutput.permissionDecisionReason === MENSAGEM_TETO_DE_OBSERVACOES_NO_PLANO, JSON.stringify(saidas.slice(7)))
      conferir('plano (com PO): evento observacao-recusada { arquiteta, plano, n } uma vez por chamada recusada (7 e 8)', recusas.length === 2 && recusas[0].papel === 'arquiteta' && recusas[0].momento === 'plano' && recusas[0].n === 7 && recusas[1].n === 8, JSON.stringify(recusas))
      conferir('TETO_OBSERVACOES_NO_PLANO é 6 (e o da triagem/fechamento segue 2)', TETO_OBSERVACOES_NO_PLANO === 6 && TETO_OBSERVACOES_POR_PERNA === 2)
      conferir('plano: a perna é mesmo a da Arquiteta no plano', agenteDe(r.eventos).join() === 'arquiteta/plano:inicio', agenteDe(r.eventos).join())
    }
    limpar()
    {
      // Sem PO a Arquiteta faz o discovery inteiro (o prompt não trouxe nada dela): sem teto.
      abrir('pequeno')
      const saidas = []
      const r = await rodar(ponte, {
        roteiro: [
          {
            antes: async (perna) => {
              for (let k = 1; k <= 9; k++) saidas.push((await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: `s${k}` })).behavior)
              saidas.push(perna.options.hooks?.PreToolUse?.some((h) => h.matcher === OBSERVAR) ?? false)
            }
          }
        ]
      })
      conferir('plano SEM PO: 9 observações aceitas, sem hook de teto e sem evento', saidas.slice(0, 9).every((b) => b === 'allow') && saidas[9] === false && !r.eventos.some((e) => e.event === 'observacao-recusada') && agenteDe(r.eventos).join() === 'arquiteta/plano:inicio', JSON.stringify(saidas))
    }
    limpar()
    {
      ate('executando')
      const saidas = []
      await rodar(ponte, { roteiro: [{ antes: async (perna) => { for (let k = 1; k <= 4; k++) saidas.push((await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: `t${k}` })).behavior) } }] })
      conferir('techlead: sem teto (4 observações aceitas)', saidas.length === 4 && saidas.every((b) => b === 'allow'), JSON.stringify(saidas))
      const legada = []
      const c = await rodar(ponte, { modo: 'consulta', roteiro: [{ antes: async (perna) => { for (let k = 1; k <= 4; k++) legada.push((await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: `c${k}` })).behavior) } }] })
      conferir('perna legada (consulta): sem teto e sem evento', legada.length === 4 && legada.every((b) => b === 'allow') && !c.eventos.some((e) => e.event === 'observacao-recusada'), JSON.stringify(legada))
    }

    // O contador NÃO zera numa retomada por resume da mesma perna (o texto solto vira pergunta e a resposta reabre a sessão)...
    limpar()
    {
      ate('executando')
      writeFileSync(join(pastaViva(), 'triagem.json'), JSON.stringify({ id: 't-1', em: agora, motivo: 'preciso de uma decisão', fase: 1, bloqueia: true, achados: [] }))
      const arquivoPergunta = join(sessoes, 'arq-teste.pergunta.json')
      const responder = new Promise((ok) => {
        const t = setInterval(() => {
          if (!existsSync(arquivoPergunta)) return
          const pergunta = JSON.parse(readFileSync(arquivoPergunta, 'utf8'))
          writeFileSync(join(sessoes, 'arq-teste.resposta.json'), JSON.stringify({ id: pergunta.id, texto: 'segue sem ler mais', aprovado: false }))
          clearInterval(t)
          ok()
        }, 30)
      })
      const antes = []
      const depois = []
      const r = await rodar(ponte, {
        roteiro: [
          { antes: async (perna) => { for (const id of ['r1', 'r2']) antes.push((await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: id })).behavior) }, texto: 'Preciso confirmar uma coisa com você.' },
          { antes: async (perna) => { depois.push((await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: 'r3' })).behavior) } }
        ]
      })
      await responder
      conferir('resume da mesma perna: a 3ª observação (a 1ª depois da retomada) continua recusada', r.pernas.length === 2 && r.pernas[1].resume === r.pernas[0].sessao && antes.join() === 'allow,allow' && depois.join() === 'deny', JSON.stringify({ antes, depois, resume: r.pernas[1]?.resume }))
    }
    // ...nem quando o processo é relançado e retoma a sessão: o jsonl diz quantas a perna já fez; e uma perna NOVA zera.
    {
      const eventos = [
        { event: 'agente', papel: 'arquiteta', momento: 'triagem', motivo: 'troca' },
        { event: 'ferramenta-inicio', nome: OBSERVAR, ator: 'arquiteta' },
        { event: 'ferramenta-inicio', nome: 'mcp__arquiteta__estado_da_atividade', ator: 'arquiteta' },
        { event: 'ferramenta-inicio', nome: OBSERVAR, ator: 'arquiteta' },
        { event: 'agente', papel: 'arquiteta', momento: 'triagem', motivo: 'retomada' }
      ]
      const triagem = { papel: 'arquiteta', momento: 'triagem' }
      conferir('jsonl: a retomada da mesma perna atravessa o evento "retomada" e conta as observações de antes', ponte.observacoesJaFeitasNoJsonl(eventos, triagem) === 2)
      conferir('jsonl: outra perna (fechamento) começa do zero, e a observação do techlead não conta', ponte.observacoesJaFeitasNoJsonl(eventos, { papel: 'arquiteta', momento: 'fechamento' }) === 0 && ponte.observacoesJaFeitasNoJsonl([...eventos.slice(0, 2), { event: 'ferramenta-inicio', nome: OBSERVAR, ator: 'techlead' }], triagem) === 1)
      limpar()
      const svc = ate('executando')
      writeFileSync(join(pastaViva(), 'triagem.json'), JSON.stringify({ id: 't-1', em: agora, motivo: 'preciso de uma decisão', fase: 1, bloqueia: true, achados: [] }))
      svc.abrirTriagem()
      svc.gravarSessaoDoPapel('arquiteta', 'sessao-da-triagem')
      writeFileSync(join(sessoes, 'arq-teste.jsonl'), `${eventos.map((e) => JSON.stringify(e)).join('\n')}\n`)
      const saidas = []
      await rodar(await importarPonte('sessao-da-triagem'), {
        pedido: 'Retomada automática: continue de onde parou.',
        roteiro: [{ antes: async (perna) => { saidas.push((await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: 'j1' })).behavior) } }]
      })
      conferir('processo relançado por resume: as 2 observações do jsonl contam, a 1ª nova já é a 3ª e é recusada', saidas.join() === 'deny', JSON.stringify(saidas))
    }
    // Uma perna NOVA zera: triagem (2 observações) → techlead → segunda triagem (2 observações passam de novo).
    limpar()
    {
      const svc = ate('executando')
      const triagem = (id, resposta) => writeFileSync(join(pastaViva(), 'triagem.json'), JSON.stringify({ id, em: agora, motivo: 'preciso de uma decisão', fase: 1, bloqueia: true, achados: [], ...(resposta ? { resposta } : {}) }))
      triagem('t-1')
      svc.abrirTriagem()
      const primeira = []
      const segunda = []
      const r = await rodar(ponte, {
        roteiro: [
          /* 0 triagem  */ {
            antes: async (perna) => { for (const id of ['n1', 'n2']) primeira.push((await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: id })).behavior) },
            mudar: () => { triagem('t-1', { em: agora, decisao: 'fase', fases: [3], texto: 'Acrescentei a fase 3.' }); svc.fecharTriagem() }
          },
          /* 1 techlead */ { mudar: () => { triagem('t-2'); svc.abrirTriagem() } },
          /* 2 triagem  */ { antes: async (perna) => { for (const id of ['m1', 'm2', 'm3']) segunda.push((await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: id })).behavior) } }
        ]
      })
      conferir('perna nova zera o contador: a 2ª triagem tem as suas 2 observações (a 3ª, não)', agenteDe(r.eventos).join(' ') === 'arquiteta/triagem:inicio techlead:troca arquiteta/triagem:troca' && primeira.join() === 'allow,allow' && segunda.join() === 'allow,allow,deny', `${agenteDe(r.eventos).join(' ')} | ${primeira} | ${segunda}`)
    }
  }

  // =========================================================================
  console.log('\n(17) Item 8: guarda de contexto, techlead por fork e a reserva quando a retomada falha')
  // =========================================================================
  {
    const { decidirSessaoDaPerna, tetoDeContexto, TETO_DE_CONTEXTO_DA_ARQUITETA, contextoDaSessaoNoJsonl } = ponte
    const OPUS = 'claude-opus-5'
    const HAIKU = 'claude-haiku-4-5'
    const perna = (papel, momento, sessoes) => ({ papel, momento, legado: false, atividade: { sessoes } })
    const com = (tokens, podado = false) => () => ({ tokens, podado })
    const d = (p, extra = {}) => decidirSessaoDaPerna({ perna: p, contextoDe: com(10_000), modelo: OPUS, ...extra })

    // (a) as decisões puras
    conferir('TETO_DE_CONTEXTO_DA_ARQUITETA é 400 mil tokens; o do Haiku (janela de 200 mil) é menor', TETO_DE_CONTEXTO_DA_ARQUITETA === 400_000 && tetoDeContexto(OPUS) === 400_000 && tetoDeContexto(HAIKU) < 200_000)
    const arq = perna('arquiteta', 'triagem', { arquiteta: 'A' })
    conferir('Arquiteta com sessoes.arquiteta e contexto folgado: retoma a MESMA sessão (em qualquer momento)', ['plano', 'triagem', 'fechamento'].every((m) => { const r = d(perna('arquiteta', m, { arquiteta: 'A' })); return r.sessao === 'retomada' && r.resume === 'A' && r.mesmaPerna === false }))
    conferir('Arquiteta sem sessoes.arquiteta: nova, sem descarte', d(perna('arquiteta', 'plano', {})).sessao === 'nova' && d(perna('arquiteta', 'plano', undefined)).descarte === undefined)
    conferir('contexto acima de 400 mil: nasce nova, e o descarte diz id, razão tokens e o motivo contexto-grande', (() => { const r = d(arq, { contextoDe: com(450_000) }); return r.sessao === 'nova' && r.descarte?.sessionId === 'A' && r.descarte.razao === 'tokens' && r.descarte.motivo === 'contexto-grande' && r.descarte.tokens === 450_000 })())
    conferir('o teto é "acima de": 400.000 ainda retoma, 400.001 não', d(arq, { contextoDe: com(400_000) }).sessao === 'retomada' && d(arq, { contextoDe: com(400_001) }).sessao === 'nova')
    conferir('sessão compactada (contexto-podado) nasce nova mesmo com poucos tokens (razão podado)', (() => { const r = d(arq, { contextoDe: com(20_000, true) }); return r.sessao === 'nova' && r.descarte?.razao === 'podado' })())
    conferir('o teto do Haiku vale na triagem: 200 mil retoma em Opus e NÃO em Haiku', d(arq, { contextoDe: com(200_000), modelo: OPUS }).sessao === 'retomada' && d(arq, { contextoDe: com(200_000), modelo: HAIKU }).sessao === 'nova')
    conferir('id já descartado (Map) não volta, e o descarte guardado é repetido', (() => { const guardado = { sessionId: 'A', motivo: 'contexto-grande', razao: 'tokens', tokens: 1, teto: 2 }; const r = d(arq, { descartadas: new Map([['A', guardado]]) }); return r.sessao === 'nova' && r.descarte === guardado })())
    const tl = (s) => perna('techlead', undefined, s)
    conferir('techlead sem sessão própria e com a da Arquiteta: nasce por FORK dela (só a 1ª perna)', (() => { const r = d(tl({ arquiteta: 'A' }), { volta: true }); return r.sessao === 'fork' && r.resume === 'A' })())
    conferir('techlead que já tem sessão e volta (triagem, QA, review): RETOMA a dele, não forka', (() => { const r = d(tl({ arquiteta: 'A', techlead: 'T' }), { volta: true }); return r.sessao === 'retomada' && r.resume === 'T' })())
    conferir('techlead com a dele grande demais: nasce nova — NÃO volta a forkar a da Arquiteta', (() => { const r = d(tl({ arquiteta: 'A', techlead: 'T' }), { volta: true, contextoDe: (id) => ({ tokens: id === 'T' ? 500_000 : 1_000, podado: false }) }); return r.sessao === 'nova' && r.descarte?.sessionId === 'T' })())
    conferir('fork com a sessão da Arquiteta grande/compactada: techlead nasce novo, com o descarte', d(tl({ arquiteta: 'A' }), { volta: true, contextoDe: com(450_000) }).descarte?.sessionId === 'A' && d(tl({ arquiteta: 'A' }), { contextoDe: com(1, true) }).sessao === 'nova')
    conferir('techlead sem Arquiteta (porte pequeno, relançamento): nova', d(tl({}), { volta: true }).sessao === 'nova')
    conferir('relançamento: techlead com sessão gravada mas lançador de outra: nova (a regra de antes), com o lançador no descarte', (() => { const r = d(tl({ arquiteta: 'A', techlead: 'T' }), { lancador: 'OUTRA' }); return r.sessao === 'nova' && r.lancadorDescartado === 'OUTRA' })())
    conferir('relançamento: lançador igual ao do papel = a MESMA perna, sem guarda de contexto', (() => { const r = d(tl({ techlead: 'T' }), { lancador: 'T', contextoDe: com(900_000) }); return r.sessao === 'retomada' && r.mesmaPerna === true && r.resume === 'T' })())
    conferir('PO e QA nunca herdam sessão de outro (nova), mesmo com a da Arquiteta no disco', ['po', 'qa'].every((p) => d(perna(p, undefined, { arquiteta: 'A', techlead: 'T' }), { volta: true }).sessao === 'nova'))

    // (b) o contexto lido do jsonl de um processo anterior
    const eventos = [
      { event: 'sessao', sessionId: 'S', ator: 'arquiteta' },
      { event: 'uso', ator: 'arquiteta', entrada: 10, cacheEscrita: 1_000, cacheLeitura: 300_000 },
      { event: 'sessao', sessionId: 'E', ator: 'executor' },
      { event: 'uso', ator: 'executor', cacheLeitura: 900_000 },
      { event: 'uso', ator: 'arquiteta', entrada: 10, cacheEscrita: 5, cacheLeitura: 350_000 },
      { event: 'contexto-podado', gatilho: 'auto' },
      { event: 'sessao', sessionId: 'T', ator: 'techlead' },
      { event: 'uso', ator: 'techlead', entrada: 1, cacheEscrita: 1, cacheLeitura: 1 }
    ]
    const cs = contextoDaSessaoNoJsonl(eventos, 'S')
    const ct = contextoDaSessaoNoJsonl(eventos, 'T')
    conferir('jsonl: o ÚLTIMO uso da sessão dá os tokens (entrada + cache escrito + cache lido); o sessao/uso do processo filho (executor) não conta', cs.tokens === 350_015 && cs.cacheLeitura === 350_000, JSON.stringify(cs))
    conferir('jsonl: o contexto-podado marca a sessão em que caiu, e não a seguinte', cs.podado === true && ct.podado === false && ct.tokens === 3 && contextoDaSessaoNoJsonl(eventos, 'X').tokens === null)
    const comRabo = eventos.map((e) => (e.event === 'contexto-podado' ? { ...e, raboPreservado: true } : e))
    conferir('jsonl: compactação que PRESERVA o rabo (raboPreservado: true) não desqualifica a retomada; a que resumiu tudo, sim', contextoDaSessaoNoJsonl(comRabo, 'S').podado === false && contextoDaSessaoNoJsonl([...comRabo, { event: 'sessao', sessionId: 'S', ator: 'arquiteta' }, { event: 'contexto-podado-resumiu-tudo', gatilho: 'auto' }], 'S').podado === true)

    // (c) cacheLeitura > 400 mil na Arquiteta do plano: o techlead NÃO forka e a triagem NÃO retoma — nascem frescos, com o inline e o aviso
    limpar()
    {
      const svc = abrir('medio')
      svc.aprovarSpec('ok')
      const triagem = { id: 't-1', em: new Date().toISOString(), motivo: 'o campo X bloqueia o C1', fase: 1, bloqueia: true, achados: [] }
      const roteiro = [
        /* 0 plano    */ { cacheLeitura: 450_000, mudar: () => { planejar(svc); svc.aprovarPlano() } },
        /* 1 techlead */ { mudar: () => { fecharFaseOk(svc, 1); writeFileSync(join(pastaViva(), 'triagem.json'), JSON.stringify(triagem)); svc.abrirTriagem() } },
        /* 2 triagem  */ { mudar: () => { writeFileSync(join(pastaViva(), 'triagem.json'), JSON.stringify({ ...triagem, resposta: { em: new Date().toISOString(), decisao: 'fase', fases: [3], texto: 'Acrescentei a fase 3.' } })); svc.fecharTriagem() } },
        /* 3 techlead */ {}
      ]
      const r = await rodar(ponte, { roteiro })
      const P = r.pernas
      const novas = r.eventos.filter((e) => e.event === 'sessao-nova')
      conferir('contexto grande: plano nova, techlead NOVO (sem fork), triagem NOVA (sem resume), techlead volta por resume da sessão dele', P.length === 4 && agenteDeSessao(r.eventos).join(' ') === 'arquiteta/plano:nova techlead:nova arquiteta/triagem:nova techlead:retomada' && P[1].fork === undefined && P[1].resume === undefined && P[2].resume === undefined && P[3].resume === P[1].sessao, `${agenteDeSessao(r.eventos).join(' ')} ${JSON.stringify(P.map((p) => [p.resume, p.fork]))}`)
      conferir('sessao-nova motivo contexto-grande nas duas pernas, com papel, momento, razão e a sessão descartada', novas.length === 2 && novas.every((e) => e.motivo === 'contexto-grande' && e.razao === 'tokens' && e.retomadaDescartada === 'sess-1' && e.tokens > 400_000) && novas[0].papel === 'techlead' && novas[1].papel === 'arquiteta' && novas[1].momento === 'triagem', JSON.stringify(novas))
      conferir('a triagem fresca usa o prompt INLINE completo (a reserva): "Sessão nova" e os critérios da SPEC', P[2].prompt.includes('Sessão nova') && P[2].prompt.includes('o campo X bloqueia o C1') && P[2].prompt.includes('### spec.json: os critérios'), P[2].prompt.slice(0, 300))
      conferir('o techlead fresco usa o prompt de sempre ("Sessão nova"), não o do fork', P[1].prompt.includes('Sessão nova') && !P[1].prompt.includes('CÓPIA'))
      const a = atividadeViva()
      conferir('sessoes.arquiteta passa a ser a sessão nova da triagem (sess-3); a descartada some', a.sessoes?.arquiteta === P[2].sessao && P[2].sessao === 'sess-3', JSON.stringify(a.sessoes))
    }
    // ...e a sessão compactada pelo SDK (contexto-podado) faz o mesmo, mesmo com poucos tokens
    limpar()
    {
      const svc = abrir('medio')
      svc.aprovarSpec('ok')
      const r = await rodar(ponte, {
        roteiro: [
          { antes: async (perna) => perna.capt.criarOpts.emitir({ event: 'contexto-podado', gatilho: 'auto', tokensAntes: 90_000, tokensDepois: 20_000 }), mudar: () => { planejar(svc); svc.aprovarPlano() } },
          {}
        ]
      })
      const nova = r.eventos.find((e) => e.event === 'sessao-nova')
      conferir('sessão compactada (contexto-podado no jsonl): o techlead nasce novo, sessao-nova contexto-grande razão podado', r.pernas.length === 2 && r.pernas[1].fork === undefined && r.pernas[1].resume === undefined && nova?.motivo === 'contexto-grande' && nova.razao === 'podado' && nova.papel === 'techlead', JSON.stringify(nova))
    }
    // ...e o contexto de um processo ANTERIOR (o vigia/web relançaram): vem do jsonl
    limpar()
    {
      const svc = ate('executando')
      svc.gravarSessaoDoPapel('arquiteta', 'sessao-antiga')
      writeFileSync(join(pastaViva(), 'triagem.json'), JSON.stringify({ id: 't-1', em: new Date().toISOString(), motivo: 'preciso decidir', fase: 1, bloqueia: true, achados: [] }))
      svc.abrirTriagem()
      writeFileSync(join(sessoes, 'arq-teste.jsonl'), `${[{ event: 'sessao', sessionId: 'sessao-antiga', ator: 'arquiteta' }, { event: 'uso', ator: 'arquiteta', entrada: 5, cacheEscrita: 0, cacheLeitura: 420_000 }].map((e) => JSON.stringify(e)).join('\n')}\n`)
      const r = await rodar(await importarPonte('sessao-do-techlead'), { pedido: 'Retomada automática: continue de onde parou.', roteiro: [{}] })
      const nova = r.eventos.find((e) => e.event === 'sessao-nova')
      conferir('processo relançado: a guarda lê o contexto do jsonl (420 mil) e a Arquiteta da triagem nasce nova, com o aviso', r.pernas[0].resume === undefined && nova?.motivo === 'contexto-grande' && nova.retomadaDescartada === 'sessao-antiga', JSON.stringify(nova))
      // sem esse jsonl, a MESMA triagem, relançada com a sessão do techlead no lugar, retoma a sessão da Arquiteta (a de sempre do papel)
      rmSync(join(sessoes, 'arq-teste.jsonl'), { force: true })
      svc.gravarSessaoDoPapel('arquiteta', 'sessao-antiga') // a corrida anterior gravou a sessão nova no lugar dela
      const r2 = await rodar(await importarPonte('sessao-do-techlead'), { pedido: 'Retomada automática: continue de onde parou.', mensagemJean: 'quero uma lista de itens', roteiro: [{}] })
      conferir('...sem contexto grande, retoma a sessão da Arquiteta mesmo com o lançador trazendo a de outro papel; o prompt leva o lançador junto', r2.pernas[0].resume === 'sessao-antiga' && r2.pernas[0].prompt.includes('a MESMA conversa do plano') && r2.pernas[0].prompt.includes('Retomada automática') && !r2.eventos.some((e) => e.event === 'sessao-nova'), `${r2.pernas[0].resume} ${r2.pernas[0].prompt.slice(-200)}`)
    }

    // (d) a reserva: a retomada/fork que não abre
    limpar()
    {
      const svc = abrir('medio')
      svc.aprovarSpec('ok')
      const r = await rodar(ponte, {
        roteiro: [
          /* 0 plano                    */ { mudar: () => { planejar(svc); svc.aprovarPlano() } },
          /* 1 techlead (fork que falha) */ { falhar: true },
          /* 2 techlead (a reserva)      */ {}
        ]
      })
      const P = r.pernas
      const falha = r.eventos.find((e) => e.event === 'sessao-nova')
      conferir('fork que não abre: 3 chamadas ao SDK — plano, o fork que falhou e a reserva', P.length === 3 && P[1].fork === true && P[1].resume === 'sess-1', JSON.stringify(P.map((p) => [p.resume, p.fork])))
      conferir('...a reserva é sessão NOVA com o prompt de sempre (Sessão nova, plano.json), sem resume nem fork', P[2].resume === undefined && P[2].fork === undefined && P[2].prompt.includes('Sessão nova') && P[2].prompt.includes('plano.json'), P[2].prompt)
      conferir('...e o evento sessao-nova diz retomada-falhou, o papel e a sessão descartada', falha?.motivo === 'retomada-falhou' && falha.papel === 'techlead' && falha.retomadaDescartada === 'sess-1' && /No conversation found/.test(falha.mensagem), JSON.stringify(falha))
      conferir('...o techlead grava a sessão da reserva (a que abriu), e a da Arquiteta fica como estava', atividadeViva().sessoes?.techlead === P[2].sessao && atividadeViva().sessoes?.arquiteta === 'sess-1', JSON.stringify(atividadeViva().sessoes))
      const salvo = readFileSync(join(pastaViva(), 'prompts', '02-techlead.md'), 'utf8')
      conferir('...e prompts/02-techlead.md registra a sessão que de fato rodou (nova), com o prompt da reserva', salvo.includes('- sessao: nova') && salvo.includes('Sessão nova') && !salvo.includes('retomada de') && !salvo.includes('fork de'), salvo.slice(0, 300))
    }
    // Triagem da Arquiteta cuja retomada falha: nasce nova com o inline
    limpar()
    {
      const svc = ate('executando')
      svc.gravarSessaoDoPapel('arquiteta', 'sessao-sumida')
      writeFileSync(join(pastaViva(), 'triagem.json'), JSON.stringify({ id: 't-1', em: new Date().toISOString(), motivo: 'O campo Y trava', fase: 1, bloqueia: true, achados: [] }))
      svc.abrirTriagem()
      const r = await rodar(ponte, { roteiro: [{ falhar: true }, {}] })
      conferir('triagem cuja retomada falha: a reserva é o prompt INLINE completo (traz o triagem.json e os critérios) numa sessão nova', r.pernas.length === 2 && r.pernas[0].resume === 'sessao-sumida' && r.pernas[1].resume === undefined && r.pernas[1].prompt.includes('Sessão nova') && r.pernas[1].prompt.includes('O campo Y trava') && r.pernas[1].prompt.includes('### plano.json / atividade.json: as fases em jogo') && r.eventos.some((e) => e.event === 'sessao-nova' && e.motivo === 'retomada-falhou' && e.momento === 'triagem'))
    }
  }

  // =========================================================================
  console.log('\n(18) Item 3: o prompt de abertura do plano traz a SPEC, as perguntas da PO, o discovery dela e o índice da .IA')
  // =========================================================================
  {
    const { TETO_PROMPT_DE_ABERTURA, discoveryDaPo, indicesDaIa } = ponte
    const agora = new Date().toISOString()
    const specPlano = {
      tipo: 'desenvolvimento',
      porte: 'medio',
      objetivo: 'mostrar a versão do app na tela Sobre',
      dentro: ['a tela Sobre'],
      fora: ['changelog completo'],
      criterios: [
        { id: 'C1', texto: 'quando abro Sobre, vejo a versão do app', provaPor: 'tela' },
        { id: 'C2', texto: 'quando chamo GET /versao, ela devolve a versão', provaPor: 'api' }
      ],
      contrato: { muda: false },
      decidiSozinha: [{ tema: 'formato da versão', decisao: 'vX.Y.Z', porque: 'é o do package.json' }],
      perguntasParaArquiteta: ['De onde a tela lê a versão: do build ou da API?', 'Onde guardar a constante da versão?'],
      experiencia: `EXPERIENCIA-INICIO ${'passo a passo da tela '.repeat(80)}EXPERIENCIA-FIM`,
      aprovadaEm: agora
    }
    limpar()
    const IA = join(pastaProjeto, '.IA', 'README.md')
    writeFileSync(IA, '# Índice da .IA\n\n- [arquitetura](arquitetura.md) — INDICE-IA-PEQUENO\n')
    {
      const svc = ate('plano')
      const pasta = pastaViva()
      writeFileSync(join(pasta, 'spec.json'), JSON.stringify(specPlano))
      svc.registrar('Discovery — o que existe hoje', 'A tela Sobre fica em src/Sobre.tsx e já lê a versão do package.json. DISCOVERY-DA-PO')
      svc.registrar('Outra coisa que a PO anotou', 'FORA-DO-DISCOVERY')
      const r = await rodar(ponte, { pedido: 'quero a versão no Sobre' })
      const p = r.pernas[0].prompt
      conferir('plano inline: abre como Arquiteta/plano em sessão nova, manda começar pelo estado e diz que a PO decidiu o produto e o como é dela', agenteDe(r.eventos).join() === 'arquiteta/plano:inicio' && p.includes('no momento do PLANO. Sessão nova.') && p.includes('estado_da_atividade') && p.includes('A PO decidiu o produto; o como é seu.') && !p.includes('não há PO'), p.slice(0, 500))
      conferir('plano inline: o pedido do Jean, como ele escreveu', p.includes('O pedido do Jean, como ele escreveu') && p.includes('> quero a versão no Sobre'))
      conferir('plano inline: spec.json — objetivo, critérios com provaPor, dentro/fora, decisões da PO', p.includes('objetivo: mostrar a versão do app na tela Sobre') && p.includes('C1 [tela]: quando abro Sobre, vejo a versão do app') && p.includes('C2 [api]: quando chamo GET /versao') && p.includes('a tela Sobre') && p.includes('changelog completo') && p.includes('formato da versão: vX.Y.Z (porque: é o do package.json)'), p)
      conferir('plano inline: as perguntasParaArquiteta da PO, numeradas', p.includes('perguntasParaArquiteta') && p.includes('1. De onde a tela lê a versão: do build ou da API?') && p.includes('2. Onde guardar a constante da versão?'), p)
      conferir('plano inline: a experiência resumida em 800 caracteres (o fim fica de fora)', p.includes('EXPERIENCIA-INICIO') && !p.includes('EXPERIENCIA-FIM') && p.includes('resumo; a seção inteira está no SPEC.md'))
      conferir('plano inline: o discovery que a PO registrou entra; outras seções não', p.includes('Discovery que a PO registrou') && p.includes('DISCOVERY-DA-PO') && !p.includes('FORA-DO-DISCOVERY'), p)
      conferir('plano inline: o índice da .IA do repositório (README inteiro, pequeno)', p.includes('Índice da .IA — teste') && p.includes('INDICE-IA-PEQUENO'), p)
      conferir('plano inline: termina com a frase do teto de 6 e cabe nos 12 mil', p.endsWith('`observar_projeto` nesta perna tem teto de 6 chamadas — o que faltar, numa observação que junte vários comandos.') && p.length <= TETO_PROMPT_DE_ABERTURA, `${p.length}`)
      console.log(`\n----- EXEMPLO REAL: prompt de abertura do plano (${p.length} caracteres) -----\n${p}\n----- fim do exemplo -----\n`)
      conferir('discoveryDaPo: só as seções de discovery/descoberta/evidência, até 2 mil caracteres', (discoveryDaPo(pasta, 2000) ?? '').includes('DISCOVERY-DA-PO') && !(discoveryDaPo(pasta, 2000) ?? '').includes('FORA-DO-DISCOVERY'))
    }
    // material demais: o teto de 12 mil vale, o discovery passa por 2 mil e o índice grande vira só os títulos
    limpar()
    {
      const svc = ate('plano')
      const pasta = pastaViva()
      writeFileSync(join(pasta, 'spec.json'), JSON.stringify({ ...specPlano, criterios: Array.from({ length: 40 }, (_, i) => ({ id: `C${i + 1}`, texto: `critério ${i + 1} ${'longo '.repeat(50)}`, provaPor: 'codigo' })), perguntasParaArquiteta: Array.from({ length: 30 }, (_, i) => `pergunta ${i + 1} ${'longa '.repeat(60)}`) }))
      svc.registrar('Discovery — o que existe hoje', `${'achado do discovery '.repeat(300)}FIM-DO-DISCOVERY`)
      writeFileSync(IA, `# Índice da .IA\n\n${Array.from({ length: 40 }, (_, i) => `- [documento-${i}](documento-${i}.md) — ${'descrição longa '.repeat(8)}`).join('\n')}\n\nCORPO-DO-INDICE-GRANDE-DEMAIS ${'texto '.repeat(500)}`)
      const r = await rodar(ponte, { pedido: 'pedido enorme '.repeat(4000), mensagemJean: 'pedido enorme '.repeat(4000) })
      const p = r.pernas[0].prompt
      conferir('plano inline com material demais e pedido de 56 mil caracteres: NÃO passa de 12 mil', p.length <= TETO_PROMPT_DE_ABERTURA, `${p.length}`)
      conferir('...o discovery passa por 2 mil caracteres (cortado) e o índice da .IA grande vira só os títulos', discoveryDaPo(pasta, 2000).length <= 2000 && !discoveryDaPo(pasta, 2000).includes('FIM-DO-DISCOVERY') && indicesDaIa([{ nome: 'teste', pasta: pastaProjeto }], 1500)[0].texto.includes('só os títulos') && indicesDaIa([{ nome: 'teste', pasta: pastaProjeto }], 1500)[0].texto.length <= 1500 && !indicesDaIa([{ nome: 'teste', pasta: pastaProjeto }], 1500)[0].texto.includes('CORPO-DO-INDICE-GRANDE-DEMAIS'))
      conferir('...e a frase do teto continua no fim', p.endsWith('numa observação que junte vários comandos.'), p.slice(-300))
    }
    // dois repositórios: o índice de cada um
    limpar()
    {
      ate('plano')
      for (const nome of ['api', 'web']) {
        mkdirSync(join(pastaProjeto, nome, 'docs', '.IA'), { recursive: true })
        writeFileSync(join(pastaProjeto, nome, 'docs', '.IA', 'README.md'), `# Índice da .IA do ${nome}\n\nINDICE-DE-${nome.toUpperCase()}\n`)
      }
      const original = PROJETO.repositorios
      PROJETO.repositorios = [{ nome: 'api', pasta: join(pastaProjeto, 'api') }, { nome: 'web', pasta: join(pastaProjeto, 'web') }]
      try {
        const r = await rodar(ponte)
        const p = r.pernas[0].prompt
        conferir('projeto com dois repositórios: o índice da .IA de cada um (docs/.IA/README.md), e não o da raiz', p.includes('Índice da .IA — api (docs/.IA/README.md)') && p.includes('INDICE-DE-API') && p.includes('Índice da .IA — web') && p.includes('INDICE-DE-WEB') && !p.includes('INDICE-IA-PEQUENO'), p)
      } finally {
        if (original === undefined) delete PROJETO.repositorios
        else PROJETO.repositorios = original
        rmSync(join(pastaProjeto, 'api'), { recursive: true, force: true })
        rmSync(join(pastaProjeto, 'web'), { recursive: true, force: true })
      }
    }
    // sem PO: a SPEC é da Arquiteta, o prompt diz isso e não promete discovery da PO
    limpar()
    {
      abrir('pequeno')
      const r = await rodar(ponte, { pedido: 'conserte o botão' })
      const p = r.pernas[0].prompt
      conferir('plano sem PO: avisa que a SPEC também é dela, sem a frase da PO, e sem teto de chamadas', p.includes('não há PO') && !p.includes('A PO decidiu o produto') && p.includes('conserte o botão') && p.includes('spec.json ainda não existe') && !p.includes('teto de 6 chamadas'), p)
    }
    rmSync(IA, { force: true })
  }

  // =========================================================================
  console.log('\n(19) Item 18: o modelo de cada perna — os padrões novos e uma variável por perna')
  // =========================================================================
  {
    const OPUS = 'claude-opus-5'
    const HAIKU = 'claude-haiku-4-5'
    const abrirTriagem = () => {
      const svc = ate('executando')
      writeFileSync(join(pastaViva(), 'triagem.json'), JSON.stringify({ id: 't-1', em: new Date().toISOString(), motivo: 'preciso decidir', fase: 1, bloqueia: true, achados: [] }))
      svc.abrirTriagem()
    }
    const casos = [
      ['MIKOSHI_MODELO_PO', 'po', () => {}, OPUS],
      ['MIKOSHI_MODELO_ARQUITETA_PLANO', 'arquiteta/plano', () => ate('plano'), OPUS],
      ['MIKOSHI_MODELO_ARQUITETA_TRIAGEM', 'arquiteta/triagem', abrirTriagem, HAIKU],
      ['MIKOSHI_MODELO_ARQUITETA_FECHAMENTO', 'arquiteta/fechamento', () => ate('revisao'), OPUS],
      ['MIKOSHI_MODELO_TECHLEAD', 'techlead', () => ate('executando'), HAIKU],
      ['MIKOSHI_MODELO_QA', 'qa', () => ate('qa'), HAIKU]
    ]
    for (const [variavel, rotulo, preparar, padrao] of casos) {
      limpar()
      preparar()
      const sem = await rodar(ponte)
      conferir(`${rotulo}: sem a variável, o padrão é ${padrao}`, sem.pernas[0].model === padrao && sem.eventos.find((e) => e.event === 'agente')?.modelo === padrao, `${sem.pernas[0].model}`)
      limpar()
      preparar()
      process.env[variavel] = 'modelo-da-variavel'
      try {
        const com = await rodar(ponte)
        conferir(`${variavel} muda o modelo da perna ${rotulo} (na chamada ao SDK, no evento agente e no sessao)`, com.pernas[0].model === 'modelo-da-variavel' && com.eventos.find((e) => e.event === 'agente')?.modelo === 'modelo-da-variavel' && com.eventos.find((e) => e.event === 'sessao')?.modelo === 'modelo-da-variavel', `${com.pernas[0].model}`)
      } finally {
        delete process.env[variavel]
      }
    }
    // MIKOSHI_ARQUITETA_MODELO_EXECUCAO continua valendo como reserva do techlead e da QA — e a variável da perna vence a reserva
    process.env.MIKOSHI_ARQUITETA_MODELO_EXECUCAO = 'claude-sonnet-9'
    try {
      limpar()
      ate('executando')
      conferir('techlead: MIKOSHI_ARQUITETA_MODELO_EXECUCAO vale como reserva', (await rodar(ponte)).pernas[0].model === 'claude-sonnet-9')
      limpar()
      ate('qa')
      conferir('QA: MIKOSHI_ARQUITETA_MODELO_EXECUCAO vale como reserva', (await rodar(ponte)).pernas[0].model === 'claude-sonnet-9')
      process.env.MIKOSHI_MODELO_QA = 'claude-opus-5'
      limpar()
      ate('qa')
      conferir('QA: a variável da perna vence a reserva', (await rodar(ponte)).pernas[0].model === OPUS)
      limpar()
      abrirTriagem()
      conferir('triagem: a reserva da execução NÃO vale para a Arquiteta (continua Haiku)', (await rodar(ponte)).pernas[0].model === HAIKU)
    } finally {
      delete process.env.MIKOSHI_ARQUITETA_MODELO_EXECUCAO
      delete process.env.MIKOSHI_MODELO_QA
    }
    // o vigia relança a triagem passando Opus (a tabela dele é a de antes): o argumento NÃO desfaz o Haiku da triagem
    limpar()
    abrirTriagem()
    const peloVigia = await rodar(await importarPonte('sessao-qualquer'), { pedido: 'Retomada automática: continue de onde parou.' })
    conferir('triagem relançada pelo vigia com modelo Opus no argumento: segue em Haiku (o argumento só vale para PO, plano e fechamento)', peloVigia.pernas[0].model === HAIKU, peloVigia.pernas[0].model)
  }

  // =========================================================================
  console.log('\n(20) Item 19: prompts/ — a PO que abre antes de a atividade existir')
  // =========================================================================
  limpar()
  {
    const svc = servico()
    const r = await rodar(ponte, {
      pedido: 'quero uma lista de itens',
      roteiro: [{ mudar: () => { svc.iniciar('Lista de itens', 'Mostrar a lista.'); svc.definirPerfil('desenvolvimento', 'medio') }, espera: false }]
    })
    const arquivo = join(pastaViva(), 'prompts', '01-po.md')
    const t = existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : ''
    conferir('PO sem atividade ao abrir: o prompt espera em memória e grava 01-po.md assim que a pasta existe', agenteDe(r.eventos).join() === 'po:inicio' && t.includes('- papel: po') && t.includes('## System prompt') && t.includes('## Prompt de abertura') && t.includes('quero uma lista de itens') && t.includes(r.pernas[0].systemPrompt.slice(0, 200)), t.slice(0, 300))
    conferir('...atômico: nenhum .tmp sobrando em prompts/', !readdirSync(join(pastaViva(), 'prompts')).some((n) => n.startsWith('.') || n.endsWith('.tmp')))
  }
  limpar()
  {
    // Sem atividade nenhuma até o fim (a PO só respondeu): nada é gravado e nada quebra.
    const r = await rodar(ponte, { pedido: 'oi' })
    conferir('PO que nunca abre atividade: nenhum arquivo, nenhum erro', r.eventos.some((e) => e.event === 'turno-fim') && !r.eventos.some((e) => e.event === 'aviso' && e.tipo === 'prompts-da-perna') && !existsSync(join(home, 'atividades')))
  }
  {
    // O número é o próximo livre: o pacote do dev (dev-fase-N.md) e outros arquivos não contam, e uma segunda corrida continua de onde parou.
    limpar()
    const svc = ate('plano')
    const dir = join(pastaViva(), 'prompts')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'dev-fase-1-t1.md'), 'pacote do dev')
    writeFileSync(join(dir, '07-techlead.md'), 'já existe')
    await rodar(ponte)
    conferir('NN é o próximo número livre e ignora o prompts/dev-fase-N-tN.md do pacote do dev', existsSync(join(dir, '08-arquiteta-plano.md')) && readFileSync(join(dir, 'dev-fase-1-t1.md'), 'utf8') === 'pacote do dev', readdirSync(dir).join())
    void svc
  }

} finally {
  rmSync(home, { recursive: true, force: true })
}

console.log(`\n${total - falhou}/${total} casos passaram`)
process.exit(falhou ? 1 : 0)
