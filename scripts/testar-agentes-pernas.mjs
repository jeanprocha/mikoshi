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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
        perna.sessao = options.resume ?? passo.sessao ?? `sess-${i + 1}`
        yield { type: 'system', subtype: 'init', session_id: perna.sessao, model: options.model ?? 'm' }
        perna.papelAtual = capt.criarOpts?.papelAtual?.() ?? null
        // O uso de uma chamada ao modelo. A mesma `message.id` aparece duas vezes (o SDK repete): o custo conta uma vez.
        const mensagem = {
          type: 'assistant',
          message: {
            id: `m-${i}`,
            model: options.model,
            usage: { input_tokens: 10, output_tokens: 1000 * (i + 1) },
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
    conferir('cada papel novo abre sessão NOVA (sem resume): plano, techlead, triagem, QA, techlead, QA, fechamento', [1, 2, 3, 5, 6, 7, 8].every((i) => P[i].resume === undefined), JSON.stringify(P.map((p) => p.resume)))
    conferir('as pernas trocadas por tool_result foram interrompidas; a achada no fim da perna (7) não precisou', [0, 1, 2, 3, 4, 5, 6].every((i) => P[i].interrompida) && !P[7].interrompida && !P[8].interrompida, JSON.stringify(P.map((p) => p.interrompida)))

    // (2a) plano
    const plano = P[1]
    conferir('plano: Arquiteta, Opus', plano.model === 'claude-opus-5' && JSON.stringify(plano.papelAtual) === '{"papel":"arquiteta","momento":"plano"}', `${plano.model} ${JSON.stringify(plano.papelAtual)}`)
    conferir('plano: o contrato é o momento "plano" e NÃO leva o da PO (há PO)', plano.systemPrompt.includes('### Momento: plano') && !plano.systemPrompt.includes('### Momento: triagem') && !plano.systemPrompt.includes('Você é a PO'))
    conferir('plano: ferramentas do plano, sem iniciar_atividade nem aprovar_spec (são da PO)', mesmaLista(plano.allowed, prefixo(FERRAMENTAS_POR_PAPEL['arquiteta-plano'])) && !plano.allowed.includes('mcp__arquiteta__aprovar_spec'))
    conferir('plano: o prompt manda ler SPEC/spec.json e não diz que não há PO', plano.prompt.includes('spec.json') && plano.prompt.includes('quero uma lista de itens') && !plano.prompt.includes('não há PO'), plano.prompt)
    // (2b) techlead
    const tl = P[2]
    conferir('techlead: Sonnet (o padrão da execução)', tl.model === 'claude-sonnet-5', tl.model)
    conferir('techlead: ferramentas do techlead, e o contrato dele (com o núcleo)', mesmaLista(tl.allowed, FERRAMENTAS_TECHLEAD) && tl.systemPrompt.includes('Você é o techlead') && tl.systemPrompt.startsWith(comporContrato(CONTRATOS, 'techlead')))
    conferir('techlead: o prompt aponta plano.json e a QA/REVIEW', tl.prompt.includes('plano.json') && tl.prompt.includes('qa.json'), tl.prompt)
    // G.29 melhorias por agente, bloco 1b (decisão 8 do Jean, 27/10): o techlead PODE acrescentar_fase (só origem techlead, limites medidos pela ferramenta).
    conferir('techlead: não pergunta ao Jean nem redefine o plano (negadas); acrescentar_fase é dele (correção própria, decisão 8)', ['perguntar_ao_jean', 'definir_fases', 'concluir_atividade'].every((n) => tl.disallowed.includes(`mcp__arquiteta__${n}`)) && tl.allowed.includes('mcp__arquiteta__acrescentar_fase') && !tl.disallowed.includes('mcp__arquiteta__acrescentar_fase'))
    // (2c) triagem
    const tr = P[3]
    conferir('triagem: Arquiteta no momento "triagem", Opus, fresca', tr.model === 'claude-opus-5' && JSON.stringify(tr.papelAtual) === '{"papel":"arquiteta","momento":"triagem"}' && tr.resume === undefined)
    conferir('triagem: leva a situacional arquiteta:triagem e o momento certo', tr.systemPrompt.includes('### Momento: triagem') && tr.systemPrompt.includes(CONTRATOS.situacionais['arquiteta:triagem'].trim().slice(0, 60)) && !tr.systemPrompt.includes('### Momento: fechamento'))
    conferir('triagem: só as ferramentas da triagem (responder_triagem sim, executar_fase não)', mesmaLista(tr.allowed, prefixo(FERRAMENTAS_POR_PAPEL['arquiteta-triagem'])))
    conferir('triagem: o prompt manda ler triagem.json e responder', tr.prompt.includes('triagem.json') && tr.prompt.includes('responder_triagem'), tr.prompt)
    // (2d) volta ao techlead
    const volta = P[4]
    conferir('volta da triagem: techlead RETOMA a sessão dele (a da perna 2), em Sonnet', volta.resume === P[2].sessao && volta.model === 'claude-sonnet-5', `${volta.resume} vs ${P[2].sessao}`)
    conferir('volta da triagem: o prompt leva a decisão por escrito, não o raciocínio', volta.prompt.includes('decisão "fase"') && volta.prompt.includes('Acrescentei a fase 3') && volta.prompt.includes('Fases novas no plano: 3'), volta.prompt)
    conferir('volta da triagem: o evento diz retomada', agenteDe(r.eventos)[4] === 'techlead:retomada')
    // (2e) QA
    const qa = P[5]
    conferir('QA: Sonnet, ferramentas da QA, contrato dela, fresca', qa.model === 'claude-sonnet-5' && mesmaLista(qa.allowed, FERRAMENTAS_QA) && qa.systemPrompt.includes('Você é a QA') && qa.resume === undefined)
    conferir('QA sem navegador.json: leva qa:sem-tela', qa.systemPrompt.includes(CONTRATOS.situacionais['qa:sem-tela'].trim().slice(0, 60)))
    conferir('QA: não lê arquivo nem muda estado (negadas)', ['observar_projeto', 'executar_fase', 'registrar_pendencias', 'concluir_atividade'].every((n) => qa.disallowed.includes(`mcp__arquiteta__${n}`)))
    // (2f) o techlead depois da QA reprovar é do zero
    conferir('techlead depois da QA reprovar: sessão NOVA, não a antiga (contexto fresco)', P[6].resume === undefined && P[6].prompt.includes('qa.json'))
    // (2g) fechamento
    const fe = P[8]
    conferir('fechamento: Arquiteta, Opus, momento certo, ferramentas do fechamento', fe.model === 'claude-opus-5' && fe.systemPrompt.includes('### Momento: fechamento') && !fe.systemPrompt.includes('### Momento: plano') && mesmaLista(fe.allowed, prefixo(FERRAMENTAS_POR_PAPEL['arquiteta-fechamento'].filter((n) => n !== '@integracoes'))), JSON.stringify(fe.allowed))
    conferir('fechamento: o prompt lista o que ler (QA.md, REVIEW.md, pendencias.json)', ['qa.json', 'QA.md', 'REVIEW.md', 'pendencias.json'].every((a) => fe.prompt.includes(a)), fe.prompt)
    conferir('fechamento: marcar aguardando-merge no meio da perna não troca a perna', P.length === 9)
  }
  // A atividade segue viva em `aguardando-merge` (ninguém concluiu): confere o que a ponte gravou.
  {
    const a = atividadeViva()
    conferir('o estado do disco é aguardando-merge e o agente é a Arquiteta', a.estado === 'aguardando-merge' && a.agente === 'arquiteta', `${a.estado} ${a.agente}`)
    conferir('sessoes: uma por papel, a MAIS RECENTE (techlead da perna 6, QA da 7, Arquiteta do fechamento)', a.sessoes?.po === 'sess-1' && a.sessoes.techlead === 'sess-7' && a.sessoes.qa === 'sess-8' && a.sessoes.arquiteta === 'sess-9', JSON.stringify(a.sessoes))
    // legs: 0 po (opus,1k) 1 arq (opus,2k) 2 tl (sonnet,3k) 3 arq (opus,4k) 4 tl (sonnet retomada: sessão igual, 5k) 5 qa (sonnet,6k) 6 tl (7k) 7 qa (8k) 8 arq (opus,9k)
    const c = a.custoPorPapelUsd ?? {}
    const perto = (x, y) => Math.abs((x ?? 0) - y) < 1e-9
    conferir('custoPorPapelUsd: PO 5, Arquiteta (2+4+9)×5 = 75, techlead 3+5+7 = 15, QA 6+8 = 14', perto(c.po, 5) && perto(c.arquiteta, 75) && perto(c.techlead, 15) && perto(c.qa, 14), JSON.stringify(c))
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
        writeFileSync(join(sessoes, 'arq-teste.resposta.json'), JSON.stringify({ id: q.id, texto: 'ok', aprovado: true }))
        clearInterval(t)
        ok()
      }, 30)
    })
    const r = await rodar(ponte, {
      roteiro: [
        {
          mudar: async (perna) => {
            await Promise.all([responder, perna.capt.criarOpts.perguntar({ tipo: 'gate-plano', texto: 'aprova o plano?' })])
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
    const { TETO_OBSERVACOES_POR_PERNA, TETO_PROMPT_DE_ABERTURA, MENSAGEM_TETO_DE_OBSERVACOES, comporComTeto } = ponte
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

    // Plano, techlead e perna legada: sem teto.
    limpar()
    {
      ate('plano')
      const saidas = []
      const r = await rodar(ponte, {
        roteiro: [
          {
            antes: async (perna) => {
              for (let k = 1; k <= 5; k++) saidas.push((await perna.options.canUseTool(OBSERVAR, {}, { toolUseID: `p${k}` })).behavior)
              saidas.push(perna.options.hooks?.PreToolUse?.some((h) => h.matcher === OBSERVAR) ?? false)
            }
          }
        ]
      })
      conferir('plano: a 3ª observação (e até a 5ª) é aceita, sem hook de teto e sem evento', saidas.slice(0, 5).every((b) => b === 'allow') && saidas[5] === false && !r.eventos.some((e) => e.event === 'observacao-recusada'), JSON.stringify(saidas))
      conferir('plano: a perna é mesmo a da Arquiteta no plano', agenteDe(r.eventos).join() === 'arquiteta/plano:inicio', agenteDe(r.eventos).join())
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

} finally {
  rmSync(home, { recursive: true, force: true })
}

console.log(`\n${total - falhou}/${total} casos passaram`)
process.exit(falhou ? 1 : 0)
