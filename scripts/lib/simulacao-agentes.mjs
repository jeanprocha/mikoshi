/**
 * Os AGENTES FALSOS e o JEAN simulado da simulação do G.29 (`scripts/simular-agentes.mjs`).
 *
 * Um `queryFn` roteirizado por papel, no molde de `scripts/testar-agentes-pernas.mjs`: ele recebe as `options` de cada perna
 * da ponte (modelo, ferramentas permitidas, `canUseTool`, o servidor MCP da Arquiteta) e faz o que o modelo faria — chama os
 * handlers REAIS das ferramentas (`options.mcpServers.arquiteta.instance._registeredTools[nome].handler`), passando antes
 * pelo esquema zod da ferramenta e pelo `canUseTool` da ponte, como o SDK faria. Para cada chamada emite a mensagem
 * `assistant` (texto + `tool_use`, com `usage` fictício) e a `user` (`tool_result`) que a ponte espera; é a chegada do
 * `tool_result` que faz a ponte reler o estado e trocar de perna (`interrupt()`). No fim da perna, um `result`.
 *
 * O que NÃO é falso: as ferramentas, o `atividade.json` e tudo o que elas escrevem, os gates, a troca de perna, o
 * contrato e a lista de ferramentas de cada papel. O que é falso: o raciocínio (o roteiro), o dev e o revisor (ver
 * `simulacao-dev-falso.mjs`), o navegador da QA e o Jean (no modo automático).
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  watch,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { CHAVE } from './simulacao-lab.mjs'

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms))

/** A ponte interrompeu a perna (passou a bola): o roteiro para onde está. */
class PernaInterrompida extends Error {}
/** Uma ferramenta recusou o que o roteiro esperava aceito: o roteiro para e o defeito vai para o relatório. */
class RoteiroAbortado extends Error {}

// ---------------------------------------------------------------------------------------------------------------------
// O estado em disco que os roteiros leem
// ---------------------------------------------------------------------------------------------------------------------

export function pastaViva(sim) {
  const dir = join(sim.raiz, 'atividades')
  if (!existsSync(dir)) return null
  for (const s of readdirSync(dir)) {
    try {
      const a = JSON.parse(readFileSync(join(dir, s, 'atividade.json'), 'utf8'))
      if (!['concluida', 'cancelada', 'registrada'].includes(a.estado)) return join(dir, s)
    } catch {
      // pasta sem atividade.json legível: não é desta conta
    }
  }
  return null
}

export function lerAtividade(sim) {
  const p = pastaViva(sim)
  return p ? JSON.parse(readFileSync(join(p, 'atividade.json'), 'utf8')) : null
}

function achadosDaFila(sim) {
  const p = pastaViva(sim)
  const arq = p ? join(p, 'fases', 'achados.jsonl') : null
  if (!arq || !existsSync(arq)) return []
  return readFileSync(arq, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
}

// ---------------------------------------------------------------------------------------------------------------------
// A chamada de uma ferramenta, do jeito que o SDK a faria
// ---------------------------------------------------------------------------------------------------------------------

function usoFalso(perna) {
  const opus = /opus/.test(perna.options.model ?? '')
  const n = ++perna.sim.msgs
  return {
    input_tokens: (opus ? 2200 : 1500) + (n % 7) * 40,
    output_tokens: (opus ? 420 : 280) + (n % 5) * 35,
    cache_creation_input_tokens: n % 6 === 0 ? 3200 : 0,
    cache_read_input_tokens: opus ? 14000 : 9000
  }
}

function mensagemDoModelo(perna, texto, id, nome, args) {
  const uso = usoFalso(perna)
  perna.uso.push(uso)
  return {
    type: 'assistant',
    message: {
      id: `msg_sim_${perna.sim.msgs}`,
      model: perna.options.model,
      usage: uso,
      content: [
        ...(texto ? [{ type: 'text', text: texto }] : []),
        { type: 'tool_use', id, name: `mcp__arquiteta__${nome}`, input: args }
      ]
    }
  }
}

/**
 * Uma chamada. Gera as duas mensagens e devolve `{ ok, texto }`. `tolerar`: uma recusa é aceitável (a QA decide pelo que
 * viu); `recusaEsperada`: a ferramenta DEVE recusar (a terceira falha do techlead, por exemplo) e não recusar é o defeito.
 * Qualquer outra recusa aborta o roteiro e entra em `sim.problemas`.
 */
async function* chamar(
  sim,
  perna,
  nome,
  args,
  fala,
  { tolerar = false, recusaEsperada = false } = {}
) {
  const id = `tu_sim_${++sim.seq}`
  yield mensagemDoModelo(perna, fala, id, nome, args)
  await dormir(sim.ritmo)
  const inicio = Date.now()
  const completo = `mcp__arquiteta__${nome}`
  let r
  const decisao = await perna.options.canUseTool(completo, args)
  if (decisao.behavior !== 'allow') {
    r = { texto: decisao.message ?? 'negada', erro: true, negada: true }
  } else {
    const registrada = sim.servidor.instance._registeredTools[nome]
    if (!registrada) r = { texto: `a ferramenta ${nome} não existe no servidor`, erro: true }
    else {
      // O SDK valida a entrada contra o esquema da ferramenta ANTES de chamar o handler; fazer o mesmo acha o campo que o
      // modelo erraria — e aplica os padrões e as transformações do esquema.
      let entrada = args
      const analise = registrada.inputSchema?.safeParse?.(args)
      if (analise && analise.success === false) {
        r = {
          texto: `Invalid arguments: ${JSON.stringify(analise.error?.issues ?? analise.error).slice(0, 700)}`,
          erro: true,
          esquema: true
        }
      } else {
        if (analise?.success) entrada = analise.data
        try {
          const bruto = await registrada.handler(entrada, {})
          r = { texto: bruto?.content?.[0]?.text ?? '', erro: bruto?.isError === true }
        } catch (err) {
          r = { texto: String(err?.stack ?? err), erro: true, lancou: true }
        }
      }
    }
  }
  const ms = Date.now() - inicio
  sim.chamadas.push({ papel: perna.rotulo, nome, ok: !r.erro, ms, esperadaRecusa: recusaEsperada })
  sim.imprimir(
    `  ${perna.rotulo.padEnd(20)} ${nome.padEnd(22)} ${r.erro ? (recusaEsperada || tolerar ? '↩ recusou (esperado)' : '✗ RECUSOU') : '✓'}  ${ms} ms`
  )
  yield {
    type: 'user',
    message: {
      content: [
        {
          type: 'tool_result',
          tool_use_id: id,
          content: [{ type: 'text', text: r.texto }],
          ...(r.erro ? { is_error: true } : {})
        }
      ]
    }
  }
  // A ponte já processou o `tool_result` (releu o estado e, se o papel mudou, chamou `interrupt()`) antes de nos devolver a vez.
  if (perna.interrompida) throw new PernaInterrompida()
  if (r.erro && !tolerar && !recusaEsperada) {
    sim.problemas.push(
      `${perna.rotulo}: ${nome} recusou — ${r.texto.replace(/\s+/g, ' ').slice(0, 500)}`
    )
    throw new RoteiroAbortado(`${nome} recusou`)
  }
  if (!r.erro && recusaEsperada)
    sim.problemas.push(
      `${perna.rotulo}: ${nome} devia recusar (${recusaEsperada === true ? 'esperado' : recusaEsperada}) e aceitou — ${r.texto.replace(/\s+/g, ' ').slice(0, 300)}`
    )
  return { ok: !r.erro, texto: r.texto }
}

// ---------------------------------------------------------------------------------------------------------------------
// Os roteiros
// ---------------------------------------------------------------------------------------------------------------------

const SPEC = `## Objetivo

Mostrar, na listagem de tarefas do laboratório, quais estão vencidas e agrupá-las, para o Jean ver o que está atrasado sem procurar.

### Como saber que ficou certo

- C1: quando abro a página inicial do laboratório, vejo as tarefas vencidas marcadas e agrupadas, na posição que o Jean escolheu
- C2: quando chamo GET /api/tarefas?vencidas=1, a API devolve só as tarefas vencidas, da mais antiga à mais nova
- C3: a função que separa as vencidas tem um teste automatizado que passa
`

const FRASE = (t) => t // as frases ao Jean já nascem com 15 a 240 caracteres

async function* roteiroPo(sim, perna) {
  const c = (...a) => chamar(sim, perna, ...a)
  yield* c(
    'estado_da_atividade',
    {},
    'Antes de qualquer coisa, olho o estado: já existe uma atividade recebida para este pedido?'
  )
  yield* c(
    'iniciar_atividade',
    {
      titulo: 'Tarefas vencidas na listagem',
      objetivo:
        'Mostrar na listagem do laboratório quais tarefas estão vencidas e agrupá-las, na tela e pela API, para o Jean ver o atraso sem procurar.',
      tipo: 'desenvolvimento',
      porte: 'medio'
    },
    'É desenvolvimento de porte médio: tem tela, rota e regra de negócio. Abro a atividade pelo caminho com PO.'
  )
  yield* c(
    'registrar_atividade',
    { secao: 'SPEC', texto: SPEC },
    'Escrevo a SPEC com três critérios, cada um com a forma de prová-lo: tela, API e código.'
  )
  const p = yield* c(
    'perguntar_ao_jean',
    {
      pergunta:
        'Na listagem, as tarefas vencidas devem aparecer agrupadas no topo ou no fim da lista? A SPEC deixa a posição em aberto até você escolher.',
      opcoes: [
        {
          rotulo: 'No topo',
          porque:
            'O atraso é a primeira coisa que se vê ao abrir a página; é o que costuma se querer numa lista de pendências.'
        },
        {
          rotulo: 'No fim',
          porque:
            'A ordem de cadastro continua mandando e as atrasadas ficam juntas, como um rodapé de atenção.'
        }
      ],
      recomendacao: 'No topo',
      fraseParaOJean: FRASE(
        'Uma decisão rápida: as tarefas vencidas ficam no topo da lista ou no fim?'
      )
    },
    'Uma dúvida só é sua, Jean, e muda o critério C1: onde as vencidas aparecem. Pergunto com as opções.'
  )
  sim.posicao = /No fim/i.test(p.texto) && !/No topo/i.test(p.texto) ? 'fim' : 'topo'
  process.env.SIM_POSICAO = sim.posicao
  yield* c(
    'registrar_atividade',
    {
      secao: 'Decisão',
      texto: `O Jean decidiu: as tarefas vencidas ficam ${sim.posicao === 'fim' ? 'no fim' : 'no topo'} da lista. O critério C1 vale para essa posição.`
    },
    'Registro a decisão dele na atividade, para o plano e a QA lerem.'
  )
  yield* c(
    'aprovar_spec',
    {
      dentro: [
        'a página inicial mostra as vencidas marcadas e agrupadas',
        'GET /api/tarefas?vencidas=1 devolve só as vencidas',
        'a função que separa as vencidas tem teste'
      ],
      fora: ['editar ou concluir tarefas pela página', 'notificações de vencimento'],
      decisoes: [
        `escolhi ${sim.posicao === 'fim' ? 'o fim' : 'o topo'} da lista para as vencidas, porque foi a escolha do Jean`,
        'tratei "vencida" como data de vencimento anterior a hoje, porque a SPEC não fala de hora'
      ],
      discovery_lido: ['CLAUDE.md', 'docs/.IA/README.md', 'src/cli.js', 'src/tarefas.json'],
      discovery_nao_verificado: [
        'como a página será servida em produção (o laboratório só tem a CLI)'
      ],
      criterios_prova: [
        { id: 'C1', provaPor: 'tela' },
        { id: 'C2', provaPor: 'api' },
        { id: 'C3', provaPor: 'codigo' }
      ],
      fraseParaOJean: FRASE(
        'A SPEC das tarefas vencidas está pronta: três critérios, tela, API e teste. Posso passar ao plano?'
      )
    },
    'A SPEC está fechada. Peço o seu ok antes de a Arquiteta planejar.'
  )
}

async function* roteiroPlano(sim, perna) {
  const c = (...a) => chamar(sim, perna, ...a)
  yield* c('estado_da_atividade', {}, 'Leio o estado e a SPEC aprovada: ela é o escopo do plano.')
  yield* c(
    'definir_fases',
    {
      fases: [
        {
          nome: 'Função que separa as vencidas',
          instrucao:
            'Criar `src/vencidas.js` com `separarVencidas(tarefas, hoje)`, que devolve `{ vencidas, emDia }` com as vencidas ordenadas da mais antiga; e o teste `testes/fase-1.mjs`. Só esses dois arquivos.',
          teste: 'rodar `node testes/fase-1.mjs`: sai 0 e imprime ok',
          depende: [],
          atende: ['C3'],
          comoProvar: 'o teste da função, com datas passadas e futuras'
        },
        {
          nome: 'Rota das vencidas',
          instrucao:
            'Criar `src/rota-vencidas.js` com `rotaVencidas(hoje)`, que lê as tarefas pela camada de dados e devolve só as vencidas; e o teste `testes/fase-2.mjs`. Só esses dois arquivos.',
          teste: 'rodar `node testes/fase-2.mjs`: sai 0 e imprime ok',
          depende: [1],
          atende: ['C2'],
          comoProvar:
            'GET /api/tarefas?vencidas=1 devolve 200 só com as vencidas, da mais antiga à mais nova'
        },
        {
          nome: 'Tela com as vencidas marcadas',
          instrucao:
            'Criar `src/tela.js` com `renderTela(tarefas, hoje)`, que lista as tarefas e marca as vencidas com a classe `vencida`; e o teste `testes/fase-3.mjs`. Só esses dois arquivos.',
          teste: 'rodar `node testes/fase-3.mjs`: sai 0 e imprime ok',
          depende: [1],
          atende: ['C1'],
          comoProvar:
            'abrir a página inicial: as vencidas marcadas e agrupadas na posição escolhida'
        }
      ],
      escopo_de_teste:
        'o teste de cada fase (node testes/fase-N.mjs) e a fumaça node testar.mjs; nada além',
      teste_final:
        'abrir a página inicial e chamar a rota das vencidas; as vencidas aparecem marcadas, agrupadas e na API',
      criterios_aceite: 'a página, a rota e a função mostram as mesmas tarefas vencidas'
    },
    'Três fases pequenas, uma por critério, cada uma com o teste dela. A QA prova C1 e C2 pela interface; C3 fica com o teste.'
  )
  yield* c(
    'aprovar_plano',
    {
      resumo:
        'Três fases: a função que separa as vencidas (C3), a rota das vencidas (C2) e a tela com as vencidas marcadas (C1). Cada fase entrega dois arquivos e o teste dela; a QA prova a tela e a rota depois.',
      decisoes: 'nada',
      fraseParaOJean: FRASE(
        'O plano tem três fases pequenas, uma por critério da SPEC. Posso começar a execução?'
      )
    },
    'O plano está pronto. Peço o ok para o techlead começar.'
  )
}

async function* roteiroTechlead(sim, perna) {
  const c = (...a) => chamar(sim, perna, ...a)
  const leg = ++sim.contadores.techlead
  yield* c(
    'estado_da_atividade',
    {},
    leg === 1
      ? 'Sou o techlead: leio o plano e vejo qual fase está pronta para rodar.'
      : 'Retomo o laço de fase: leio o estado para ver o que falta.'
  )

  if (leg === 1) {
    yield* c('executar_fase', { numero: 1 }, 'A fase 1 não depende de nada: rodo.')
    yield* c(
      'julgar_fase',
      {
        numero: 1,
        passou: true,
        veredito: 'node testes/fase-1.mjs saiu 0; diff --stat bate: só src/vencidas.js e o teste'
      },
      'O pacote mostra o teste verde e só os dois arquivos da fase: aprovo.'
    )
    yield* c(
      'registrar_achado',
      {
        nivel: 'nit',
        oQue: 'o comentário de src/vencidas.js poderia citar o formato da data (AAAA-MM-DD)',
        onde: 'src/vencidas.js:1',
        fase: 1
      },
      'Um detalhe que não bloqueia: vai para a fila de achados.'
    )
    yield* c('executar_fase', { numero: 2 }, 'Agora a rota das vencidas (fase 2).')
    yield* c(
      'julgar_fase',
      {
        numero: 2,
        passou: false,
        veredito:
          'node testes/fase-2.mjs saiu 1: ERR_MODULE_NOT_FOUND, a rota importa src/dados.js que não existe'
      },
      'O teste da fase caiu: a rota depende de um módulo que não está no repositório. Reprovo e peço de novo ao dev.'
    )
    yield* c(
      'executar_fase',
      { numero: 2 },
      'Segunda tentativa da fase 2, com o diagnóstico na instrução.'
    )
    yield* c(
      'julgar_fase',
      {
        numero: 2,
        passou: false,
        veredito: 'segue falhando: sem src/dados.js a rota não tem de onde ler as tarefas',
        achados: [
          {
            nivel: 'bloqueia',
            oQue: 'a rota não tem de onde ler as tarefas: falta src/dados.js, e criá-lo não é escopo da fase 2',
            onde: 'src/rota-vencidas.js:1'
          }
        ]
      },
      'De novo o mesmo erro, e agora está claro que o problema não é do dev: falta uma peça no repositório. Registro como bloqueio.'
    )
    yield* c('executar_fase', { numero: 2 }, 'Última tentativa por conta própria.')
    yield* c(
      'julgar_fase',
      { numero: 2, passou: false, veredito: 'terceira falha: continua sem src/dados.js' },
      'A terceira falha da mesma fase: a falha fica gravada e a ferramenta me manda pedir a triagem.'
    )
    yield* c(
      'executar_fase',
      { numero: 2 },
      'Tento rodar a fase 2 uma quarta vez, por reflexo.',
      { recusaEsperada: 'a fase aguarda a triagem (a quarta tentativa não sai por conta própria)' }
    )
    const bloqueia = achadosDaFila(sim)
      .filter((a) => a.nivel === 'bloqueia')
      .at(-1)?.id
    yield* c(
      'pedir_triagem',
      {
        motivo:
          'A fase 2 (rota das vencidas) falhou três vezes pelo mesmo motivo: a rota lê as tarefas de src/dados.js, que não existe no repositório. Preciso saber se a camada de dados entra como fase nova (C2 depende dela) ou se a rota muda.',
        fase: 2,
        bloqueia: true,
        ...(bloqueia ? { achados: [bloqueia] } : {})
      },
      'Não é decisão minha mudar o escopo do plano. Peço a triagem da Arquiteta e espero.'
    )
    return
  }

  if (leg === 2) {
    yield* c(
      'executar_fase',
      { numero: 4 },
      'A Arquiteta decidiu: a camada de dados é a fase 4. Rodo ela primeiro.'
    )
    yield* c(
      'julgar_fase',
      {
        numero: 4,
        passou: true,
        veredito: 'node testes/fase-4.mjs saiu 0; src/dados.js lê as quatro tarefas'
      },
      'A camada de dados existe e o teste dela passa: aprovo.'
    )
    // A terceira falha da fase 2 foi gravada (pendente, tentativa 4) e a resposta da triagem liberou a fase: o techlead roda a
    // ORIGINAL de novo, agora que a camada de dados existe, e julga o pacote dela.
    yield* c(
      'executar_fase',
      { numero: 2 },
      'A triagem respondeu e a camada de dados existe: rodo a fase 2 original de novo, a quarta tentativa.'
    )
    yield* c(
      'julgar_fase',
      {
        numero: 2,
        passou: true,
        veredito: 'node testes/fase-2.mjs saiu 0; a rota lê src/dados.js, criado pela fase 4 (triagem t-1)'
      },
      'Com a camada de dados no lugar, o teste da fase 2 passa. Fecho a fase.'
    )
    yield* c('executar_fase', { numero: 3 }, 'Resta a tela (fase 3).')
    yield* c(
      'julgar_fase',
      {
        numero: 3,
        passou: true,
        veredito: 'node testes/fase-3.mjs saiu 0; src/tela.js marca as vencidas'
      },
      'A tela marca as vencidas; o agrupamento na posição escolhida é com a QA. Aprovo a fase.'
    )
    yield* c(
      'entregar_para_qa',
      {},
      'Todas as fases estão ok. Entrego à QA, que prova a tela e a rota.'
    )
    return
  }

  if (leg === 3) {
    const f = lerAtividade(sim)
      .fases.filter((x) => x.origem === 'qa' && x.estado !== 'ok')
      .map((x) => x.numero)
    for (const numero of f) {
      yield* c(
        'executar_fase',
        { numero },
        `A QA reprovou o C1 e abriu a fase ${numero} de correção. Rodo.`
      )
      yield* c(
        'julgar_fase',
        {
          numero,
          passou: true,
          veredito: `node testes/fase-${numero}.mjs saiu 0; a ordenação das vencidas foi gravada em src/ordenacao.json`
        },
        'A correção cumpre o que a QA viu faltar: aprovo.'
      )
    }
    yield* c('entregar_para_qa', {}, 'Correção feita. Volto à QA para a segunda rodada.')
    return
  }

  const f = lerAtividade(sim)
    .fases.filter((x) => x.origem === 'review' && x.estado !== 'ok')
    .map((x) => x.numero)
  for (const numero of f) {
    yield* c('executar_fase', { numero }, `O review final pediu a fase ${numero}. Rodo.`)
    yield* c(
      'julgar_fase',
      {
        numero,
        passou: true,
        veredito: `node testes/fase-${numero}.mjs saiu 0; src/vencidas.js termina com a linha de fim padrão`
      },
      'A correção do review está feita: aprovo.'
    )
  }
  yield* c(
    'entregar_para_qa',
    {},
    'A QA já aprovou; esta correção não volta a ela. Entrego ao fechamento.'
  )
}

async function* roteiroTriagem(sim, perna) {
  const c = (...a) => chamar(sim, perna, ...a)
  yield* c(
    'estado_da_atividade',
    {},
    'Abri a triagem: leio o pedido do techlead, a fila de achados e o plano.'
  )
  yield* c(
    'responder_triagem',
    {
      decisao: 'fase',
      fases: [
        {
          nome: 'Camada de dados das tarefas',
          instrucao:
            'Criar `src/dados.js` com `lerTarefas()`, que lê `src/tarefas.json` e devolve a lista; e o teste `testes/fase-4.mjs`. Só esses dois arquivos.',
          teste: 'rodar `node testes/fase-4.mjs`: sai 0 e imprime ok',
          atende: ['C2'],
          depende: [1],
          comoProvar: 'o teste da camada de dados; a rota das vencidas passa a ter de onde ler'
        }
      ],
      texto:
        'A camada de dados estava implícita em C2: a rota precisa ler as tarefas de algum lugar. Crie-a agora (fase 4) e volte à fase 2 depois dela.'
    },
    'A rota de C2 não pode ler de um módulo que não existe, e a camada de dados cabe no escopo: é uma fase nova, antes da fase 2.'
  )
}

async function* roteiroQa(sim, perna) {
  const c = (...a) => chamar(sim, perna, ...a)
  const rodada = ++sim.contadores.qa
  yield* c(
    'estado_da_atividade',
    {},
    `Sou a QA, rodada ${rodada}: leio os critérios da SPEC e o "como provar" de cada fase.`
  )
  const url = sim.urlApi
  // C2 (api): a rota das vencidas.
  const api = yield* c(
    'chamar_api',
    {
      metodo: 'GET',
      url: `${url}/api/tarefas?vencidas=1`,
      esperar: { status: 200, contem: '"id":3' }
    },
    'C2 se prova pela API: chamo a rota das vencidas e confiro que a mais antiga (id 3) vem na resposta.',
    { tolerar: true }
  )
  const provaC2 = /provas\/qa\/\d+/.exec(api.texto)?.[0]
  const ordemDaApi = (() => {
    try {
      const corpo = /```\n([\s\S]*?)\n```/.exec(api.texto)?.[1] ?? '{}'
      return JSON.parse(corpo).tarefas?.map((t) => t.id) ?? []
    } catch {
      return []
    }
  })()
  const c2Passou = api.ok && ordemDaApi.join() === '3,1'
  // C1 (tela): na simulação não há navegador; lê o HTML da página inicial pela API do mesmo servidor.
  const pagina = yield* c(
    'chamar_api',
    { metodo: 'GET', url: `${url}/` },
    'C1 se prova pela tela. Na simulação não há navegador (testar_na_tela abriria o Playwright): leio o HTML da página inicial pela API do mesmo servidor.',
    { tolerar: true }
  )
  const esperada = `vencidas-no-${sim.posicao}`
  const encontrada = /data-ordem="([^"]+)"/.exec(pagina.texto)?.[1] ?? '(a página não respondeu)'
  const c1Passou = pagina.ok && encontrada === esperada
  const pasta = pastaViva(sim)
  const provaC1 = 'provas/qa/c1/'
  mkdirSync(join(pasta, provaC1), { recursive: true })
  writeFileSync(
    join(pasta, provaC1, 'resultado.json'),
    `${JSON.stringify({ simulacao: true, rodada, criterio: 'C1', como: 'GET / pelo chamar_api (provas/qa/' + (/provas\/qa\/(\d+)/.exec(pagina.texto)?.[1] ?? '?') + ') e conferência do atributo data-ordem do <main>', ordemEsperada: esperada, ordemEncontrada: encontrada, resultado: c1Passou ? 'passou' : 'falhou' }, null, 2)}\n`,
    'utf8'
  )
  const comoC1 = `SIMULAÇÃO — sem navegador: li o HTML de GET / pela API (testar_na_tela rodaria o Playwright) e conferi o data-ordem do <main>. Rodada ${rodada}.`
  const criterios = [
    c1Passou
      ? { id: 'C1', resultado: 'passou', prova: provaC1, como: comoC1 }
      : {
          id: 'C1',
          resultado: 'falhou',
          como: comoC1,
          oQueVi: `A página lista as quatro tarefas na ordem do cadastro (data-ordem="${encontrada}"): as vencidas, "Pagar o aluguel" e "Renovar o certificado", ficam misturadas com as que estão em dia.`,
          esperava: `As vencidas agrupadas ${sim.posicao === 'fim' ? 'no fim' : 'no topo'} da lista (data-ordem="${esperada}"), como o Jean escolheu.`
        },
    c2Passou
      ? {
          id: 'C2',
          resultado: 'passou',
          prova: provaC2,
          como: 'GET /api/tarefas?vencidas=1: 200 com só as vencidas (ids 3 e 1, da mais antiga à mais nova)'
        }
      : {
          id: 'C2',
          resultado: 'falhou',
          como: 'GET /api/tarefas?vencidas=1',
          oQueVi: `a API devolveu ids ${ordemDaApi.join(',') || '(nada)'}`,
          esperava: 'só as vencidas, ids 3 e 1, nessa ordem'
        },
    {
      id: 'C3',
      resultado: 'nao-testavel-aqui',
      porque:
        'critério de código: só se prova pelo teste da função, que o techlead rodou na fase 1 (não se vê pela interface)'
    }
  ]
  yield* c(
    'entregar_veredito_qa',
    { veredito: c1Passou && c2Passou ? 'aprovado' : 'reprovado', criterios },
    c1Passou && c2Passou
      ? 'Os dois critérios de interface passaram. Aprovo.'
      : 'A tela não agrupa as vencidas como o critério manda. Reprovo e devolvo ao techlead com o que vi.'
  )
}

async function* roteiroFechamento(sim, perna) {
  const c = (...a) => chamar(sim, perna, ...a)
  const leg = ++sim.contadores.fechamento
  const veredito = join(sim.base, 'veredito.txt')
  yield* c(
    'estado_da_atividade',
    {},
    leg === 1
      ? 'Sou a Arquiteta no fechamento: leio a SPEC, o plano, a QA e o que ficou na fila de achados.'
      : 'Voltei ao fechamento depois da correção do review: leio o estado de novo.'
  )
  if (leg === 1) {
    writeFileSync(
      veredito,
      '- [corrige] src/vencidas.js:6 o arquivo não termina com a linha de fim padrão. Risco: todo editor e todo `git diff` acusam "no newline"; dano pequeno; sem janela.\n- [nit] src/tela.js:3 o nome `marca` poderia dizer o que marca.\nComo olhei: git diff da branch contra a base e os testes das fases.\n',
      'utf8'
    )
    yield* c(
      'revisar_mudanca',
      {
        foco: 'as tarefas vencidas aparecem marcadas e agrupadas na tela e na API',
        caminhos: [
          'src/vencidas.js',
          'src/tela.js',
          'src/rota-vencidas.js',
          'src/dados.js',
          'src/ordenacao.json'
        ],
        tipo: 'final'
      },
      'Abro o review final: uma sessão separada lê o diff da atividade contra a SPEC, sabendo o que a QA já provou.'
    )
    yield* c(
      'acrescentar_fase',
      {
        fases: [
          {
            nome: 'Terminar src/vencidas.js com a linha de fim',
            instrucao:
              'Terminar `src/vencidas.js` com a linha de fim padrão e criar o teste `testes/fase-6.mjs` que confere isso. Só esses dois arquivos.',
            teste: 'rodar `node testes/fase-6.mjs`: sai 0 e imprime ok',
            depende: [],
            atende: ['C3']
          }
        ],
        motivo:
          'o review final apontou o fim de linha de src/vencidas.js; é o mesmo objetivo (C3), dentro do escopo'
      },
      'O [corrige] do review cabe numa fase pequena dentro do escopo: não precisa de gate. O nit fica na fila.'
    )
    return
  }
  writeFileSync(
    veredito,
    'sem achados\nComo olhei: git diff da branch contra a base; src/vencidas.js termina com a linha de fim padrão.\n',
    'utf8'
  )
  yield* c(
    'revisar_mudanca',
    {
      foco: 'as tarefas vencidas na tela e na API, com a correção do review',
      caminhos: ['src/vencidas.js', 'testes/fase-6.mjs'],
      tipo: 'final'
    },
    'Segundo review final, agora sobre a correção: o mesmo escopo, o diff novo.'
  )
  const nit = achadosDaFila(sim).find((a) => a.nivel === 'nit' && a.origem === 'techlead')?.id
  yield* c(
    'registrar_pendencias',
    {
      pendencias: [
        {
          titulo: 'Documentar o formato da data nas tarefas',
          motivo:
            'O techlead notou que o comentário de src/vencidas.js não diz que a data é AAAA-MM-DD; é polimento fora do escopo, sem critério da SPEC dependendo disso.',
          ...(nit ? { achados: [nit] } : {}),
          nivel: 'nit',
          registrar: true
        }
      ]
    },
    'Sobrou um polimento fora do escopo. Vale uma atividade registrada, com o motivo escrito, em vez de aumentar esta.'
  )
  // O que o projeto tem de novo e versionável: a consolidação commita só isso.
  const status = sim
    .gitDoLab(sim.pastaProjeto, 'status', '--porcelain', '-uall')
    .split('\n')
    .map((l) => l.slice(3).trim().replace(/^"|"$/g, ''))
    .filter(Boolean)
  yield* c(
    'consolidar',
    {
      mensagem: 'feat: tarefas vencidas marcadas e agrupadas na listagem, na rota e na tela',
      arquivos: status
    },
    'Consolido os arquivos da atividade num commit na branch dela.'
  )
  yield* c(
    'concluir_atividade',
    {
      resultado:
        'A listagem do laboratório marca e agrupa as tarefas vencidas na posição que o Jean escolheu, e GET /api/tarefas?vencidas=1 devolve só as vencidas, da mais antiga à mais nova. Foram seis fases: a função, a rota, a tela, a camada de dados (pedida pela triagem), a correção da QA (ordenação) e a do review (linha de fim). A QA reprovou a primeira rodada por causa do agrupamento e aprovou a segunda.',
      consolidacao:
        'consolidar commitou na branch da atividade os arquivos de src/ e testes/ das seis fases.',
      nao_confirmado:
        'A tela é a simulada pela API (sem navegador): o agrupamento foi conferido no HTML, não numa janela. O formato da data virou pendência.',
      roteiro_teste:
        'Abra http://127.0.0.1:' +
        sim.portaApi +
        '/ e confira as vencidas ("Renovar o certificado" e "Pagar o aluguel") ' +
        (sim.posicao === 'fim' ? 'no fim' : 'no topo') +
        ' da lista; depois abra /api/tarefas?vencidas=1 e veja só essas duas, a mais antiga primeiro.',
      documentacao:
        'nada — porque a atividade não muda regra de negócio nem arquitetura; o formato da data ficou como pendência.',
      fraseParaOJean: FRASE(
        'As tarefas vencidas agora aparecem marcadas e agrupadas, na tela e na API. Posso concluir a atividade?'
      )
    },
    'Está tudo no lugar: a QA aprovou, o review ficou limpo, a pendência está registrada e o commit feito. Concluo.'
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// O queryFn
// ---------------------------------------------------------------------------------------------------------------------

/** O que a perna é, para o log: `po`, `arquiteta/plano`, `techlead`… */
const rotuloDa = (p) => `${p.papel}${p.momento ? `/${p.momento}` : ''}`

export function criarQueryFn(sim) {
  return ({ prompt, options }) => {
    const i = sim.pernas.length
    const perna = {
      i,
      sim,
      prompt,
      options,
      interrompida: false,
      uso: [],
      sessao: options.resume ?? `sess-sim-${i + 1}`,
      papel: null,
      momento: undefined,
      rotulo: '?'
    }
    sim.pernas.push(perna)
    return {
      async *[Symbol.asyncIterator]() {
        yield {
          type: 'system',
          subtype: 'init',
          session_id: perna.sessao,
          model: options.model ?? 'm'
        }
        const ap = sim.ferramentasOpts.papelAtual()
        perna.papel = ap.papel
        perna.momento = ap.momento
        perna.rotulo = rotuloDa(ap)
        perna.ferramentasPermitidas = [...(options.allowedTools ?? [])]
        sim.imprimir(
          `\n▸ perna ${i + 1}: ${perna.rotulo} (${options.model}${options.resume ? ', resume' : ', sessão nova'})`
        )
        const roteiro =
          ap.papel === 'po'
            ? roteiroPo
            : ap.papel === 'techlead'
              ? roteiroTechlead
              : ap.papel === 'qa'
                ? roteiroQa
                : ap.momento === 'triagem'
                  ? roteiroTriagem
                  : ap.momento === 'fechamento'
                    ? roteiroFechamento
                    : roteiroPlano
        try {
          yield* roteiro(sim, perna)
        } catch (err) {
          if (!(err instanceof PernaInterrompida) && !(err instanceof RoteiroAbortado)) throw err
          if (err instanceof RoteiroAbortado) sim.abortou = true
        }
        const custo = perna.uso.reduce(
          (s, u) => s + (sim.estimar ? sim.estimar(options.model, u) : 0),
          0
        )
        yield {
          type: 'result',
          subtype: 'success',
          result: '',
          total_cost_usd: Number.isFinite(custo) ? custo : 0,
          session_id: perna.sessao
        }
      },
      interrupt: async () => {
        perna.interrompida = true
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// O Jean
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Observa `<sessoes>/arq-laboratorio.pergunta.json`. `automatico`: responde depois de `ritmo` ms (gate aprovado, pergunta com
 * a primeira opção). `com-jean`: não responde nada — avisa onde responder e espera o `.resposta.json` que a web grava.
 */
export function iniciarJean({ sessoes, modo, ritmo, urlWeb, slug, imprimir }) {
  const arqPergunta = join(sessoes, `${CHAVE}.pergunta.json`)
  const arqResposta = join(sessoes, `${CHAVE}.resposta.json`)
  const vistas = new Set()
  const respostas = []
  const decidir = (p) => {
    if (String(p.tipo ?? '').startsWith('gate'))
      return { id: p.id, texto: 'Aprovado pela simulação (Jean simulado).', aprovado: true }
    const o = Array.isArray(p.opcoes) && p.opcoes.length ? p.opcoes[0] : null
    return {
      id: p.id,
      texto: o
        ? o.porque
          ? `${o.rotulo} — ${o.porque}`
          : o.rotulo
        : 'Pode seguir pelo caminho que você achar melhor.'
    }
  }
  const responder = (p) => {
    const r = decidir(p)
    const tmp = `${arqResposta}.sim-${process.pid}`
    writeFileSync(tmp, `${JSON.stringify(r)}\n`, 'utf8')
    renameSync(tmp, arqResposta)
    respostas.push({ tipo: p.tipo, id: p.id, aprovado: r.aprovado, texto: r.texto.slice(0, 120) })
    imprimir(
      `   ↳ Jean simulado respondeu ${p.tipo}: ${r.aprovado === undefined ? r.texto.slice(0, 60) : r.aprovado ? 'aprovado' : 'recusado'}`
    )
  }
  const checar = () => {
    if (!existsSync(arqPergunta)) return
    let p
    try {
      p = JSON.parse(readFileSync(arqPergunta, 'utf8'))
    } catch {
      return // escrita no meio
    }
    if (!p?.id || vistas.has(p.id)) return
    vistas.add(p.id)
    if (modo === 'com-jean') {
      imprimir(
        `   ⏸ esperando resposta pela plataforma web em ${urlWeb}/a/${slug()} (${p.tipo}: ${String(
          p.texto ?? ''
        )
          .split('\n')[0]
          .slice(0, 80)})`
      )
      respostas.push({ tipo: p.tipo, id: p.id, esperando: true })
      return
    }
    setTimeout(() => responder(p), ritmo)
  }
  let watcher = null
  try {
    watcher = watch(sessoes, checar)
  } catch {
    // sem watch: o poll cobre
  }
  const poll = setInterval(checar, 150)
  return {
    respostas,
    parar() {
      clearInterval(poll)
      try {
        watcher?.close()
      } catch {
        // já fechado
      }
    }
  }
}
