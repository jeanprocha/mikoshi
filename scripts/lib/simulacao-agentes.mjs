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
 * contrato e a lista de ferramentas de cada papel. O que é falso: o raciocínio (o roteiro), o dev, o revisor, a documentação e o
 * observador da PO (ver `simulacao-dev-falso.mjs`), o navegador da QA e o Jean (no modo automático).
 *
 * O ROTEIRO de cada papel segue as regras de docs/G29-MELHORIAS-POR-AGENTE.md §7 (as recusas esperadas estão marcadas em `chamar`):
 *  - PO: discovery sem código (`observar_projeto` no README, `chamar_api` GET), SPEC com a seção "Experiência" e a "Perguntas para a
 *    Arquiteta", decisões de comportamento, critérios na língua do usuário, `aprovar_spec` com `criterios_prova`;
 *  - plano: `padroes` (citando o CLAUDE.md do laboratório) e `comoProvar` por fase, `qa.exigida`, e a rota e a tela sem arquivo em
 *    comum, para a resposta trazer "grupos que podem rodar juntos: [2,3]" (`sim.planoInicial` guarda o plano.json desse momento);
 *  - techlead: verificação do projeto que falha por causa da fase (`julgar_fase passou:true` recusado → reexecução com complemento),
 *    correção própria recusada por arquivo novo (limite b) → UMA triagem, e correção própria aceita (`origem: techlead`);
 *  - QA: `chamar_api` (o `ver_tela` e o `testar_na_tela` precisam do Playwright, que não existe aqui);
 *  - fechamento: review com `[corrige]` de código e de README → `documentar` + `acrescentar_fase origem review`; a correção conferida
 *    pela Arquiteta (`conferir_correcao`, item 13 da PENDENCIAS-V2: um review final por atividade); 2º review recusado; fase de
 *    review recusada; outro review "o anterior vale" (aceito, sem revisor) e a conferência repetida recusada;
 *    `registrar_pendencias`, `consolidar` e `concluir_atividade` com `achados_resolvidos` por `arquivo:linha`.
 *
 * Os números de fase do roteiro são os do dev falso (1 função, 2 rota, 3 tela, 4 camada de dados, 5 correção do techlead, 6 correção
 * da QA, 7 correção do review): mudar a ordem aqui pede mudar `obra()` lá.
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
 * viu); `recusaEsperada`: a ferramenta DEVE recusar (o `julgar_fase passou:true` com a verificação vermelha, por exemplo) e não recusar é o defeito.
 * Qualquer outra recusa aborta o roteiro e entra em `sim.problemas`.
 */
// O caso decidido tem de aparecer no diff da fase (julgar_fase passou:true confere, commit e16d960/ponto 2 de 14/11): cada um é um trecho
// do que o dev falso escreve em testes/fase-N.mjs (scripts/lib/simulacao-dev-falso.mjs).
const CASO_DECIDIDO = {
  1: 'separarVencidas separa e ordena da mais antiga',
  2: 'rotaVencidas devolve só as vencidas',
  3: 'a tela marca as vencidas',
  4: 'lerTarefas lê as quatro tarefas',
  6: 'a ordenação pedida pelo Jean',
  7: 'termina com a linha de fim padrão'
}

async function* chamar(
  sim,
  perna,
  nome,
  args,
  fala,
  { tolerar = false, recusaEsperada = false } = {}
) {
  // Regra do teste (decisão do Jean, 28/10): o techlead decide o teste da fase (`decidir_teste`) antes de `executar_fase`, e o
  // dev escreve só aquele caso. O simulador decide uma vez por fase, pela origem dela: correção própria do techlead estende o
  // teste da fase 3 (o caso da tarefa em dia); as outras têm arquivo novo `testes/fase-N.mjs`, como o dev falso escreve.
  if ((nome === 'executar_fase' || nome === 'executar_fases') && !sim.semDecisaoDeTeste) {
    const numeros = nome === 'executar_fase' ? [args.numero] : args.fases ?? args.numeros ?? []
    for (const numero of numeros) {
      const fase = lerAtividade(sim).fases.find((f) => f.numero === numero)
      if (!fase || fase.testeDecidido || fase.tipo === 'ambiente' || fase.documentacao || fase.so_comentario) continue
      const d =
        fase.origem === 'techlead'
          ? { arquivo: 'testes/fase-3.mjs', caso: 'a tarefa em dia sai com a classe em-dia', situacao: 'estendido', redundancia: 'o teste da fase 3 só cobre a vencida; nenhum teste de testes/ prova a tarefa em dia' }
          : { arquivo: `testes/fase-${numero}.mjs`, caso: CASO_DECIDIDO[fase.origem === 'qa' ? 6 : fase.origem === 'review' ? 7 : numero] ?? `fase ${numero}`, situacao: 'novo', redundancia: `nenhum teste em testes/ prova "${fase.nome}"; um arquivo por fase, como o plano manda` }
      // 14/11 (commit e16d960): o decidir_teste segue os arquivos que o plano cita; outro arquivo sem `fora_do_plano` é recusado. Uma vez, na fase 2.
      if (numero === 2 && (!fase.origem || fase.origem === 'plano') && !sim.ensaiouForaDoPlano) {
        sim.ensaiouForaDoPlano = true
        yield* chamar(
          sim,
          perna,
          'decidir_teste',
          { numero, ...d, arquivo: 'testes/rota.mjs' },
          'Tento um arquivo de teste que o plano não cita, sem dizer por quê.',
          { recusaEsperada: 'o plano cita testes/fase-2.mjs e a decisão foi outro arquivo sem fora_do_plano' }
        )
      }
      yield* chamar(sim, perna, 'decidir_teste', { numero, ...d }, `Decido o teste da fase ${numero}: ${d.arquivo} (${d.situacao}); conferi os testes da área.`)
    }
  }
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
  // `texto` fica na lista para as conferências do fim lerem o que a ferramenta respondeu (ex.: os "grupos que podem rodar juntos").
  sim.chamadas.push({ papel: perna.rotulo, nome, ok: !r.erro, ms, esperadaRecusa: recusaEsperada, texto: r.texto })
  sim.imprimir(
    `  ${perna.rotulo.padEnd(20)} ${nome.padEnd(22)} ${r.erro ? (recusaEsperada || tolerar ? '↩ recusou (esperado)' : '✗ RECUSOU') : '✓'}  ${ms} ms`
  )
  // SIM_VER_RESPOSTAS=1: imprime o que cada ferramenta respondeu (para quem está acertando o roteiro).
  if (process.env.SIM_VER_RESPOSTAS) sim.imprimir(`      ↳ ${String(r.texto).replace(/\s+/g, ' ').slice(0, Number(process.env.SIM_VER_RESPOSTAS) > 1 ? Number(process.env.SIM_VER_RESPOSTAS) : 700)}`)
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

// Critérios na língua do usuário (G.29 melhorias por agente, item 17): o que a pessoa faz e vê; o detalhe técnico (a rota, o código
// de resposta) vai para o plano da Arquiteta como `comoProvar`.
const SPEC = `## Objetivo

Mostrar, na listagem de tarefas do laboratório, quais estão vencidas e agrupá-las, para o Jean ver o que está atrasado sem procurar.

### Como saber que ficou certo

- C1: quando abro a página inicial do laboratório, vejo as tarefas vencidas marcadas e agrupadas, na posição que o Jean escolheu
- C2: quando consulto só as tarefas vencidas pela API, recebo apenas elas, da mais antiga à mais nova
- C3: o cálculo que separa as tarefas vencidas das que estão em dia tem um teste automatizado que passa
`

const FRASE = (t) => t // as frases ao Jean já nascem com 15 a 240 caracteres

/** A seção "Experiência" da SPEC (item 15): fluxo numerado, textos entre aspas, o que muda em cada tela e um cenário por critério de tela/API. */
const experienciaDaSpec = (posicao) => {
  const lugar = posicao === 'fim' ? 'no fim' : 'no topo'
  return (
    `Fluxo: 1. A pessoa abre a página inicial do laboratório. 2. Lê a lista de tarefas: as vencidas aparecem juntas ${lugar} da lista, cada uma com a marca "[VENCIDA]". 3. Para consultar só as vencidas por outro programa, o suporte pede a lista de vencidas pela API.\n` +
    `O que ela lê: o título "Tarefas"; em cada tarefa vencida, "vence 2026-10-20 [VENCIDA]"; as tarefas em dia ficam sem a marca.\n` +
    `O que muda em cada tela: Página inicial — ganha a marca "[VENCIDA]" nas tarefas atrasadas e passa a agrupá-las ${lugar} da lista. API de tarefas — ganha a consulta que devolve só as vencidas, da mais antiga à mais nova.\n` +
    `C1: quando Maria abre a página inicial, então ela vê "Pagar o aluguel" e "Renovar o certificado" marcadas com "[VENCIDA]" e juntas ${lugar} da lista.\n` +
    `C2: quando o suporte consulta só as vencidas pela API, então recebe apenas essas duas tarefas, "Renovar o certificado" primeiro.`
  )
}

/** As convenções do CLAUDE.md do laboratório (scripts/lib/simulacao-lab.mjs), citadas com a fonte em `padroes` (bloco 1). */
const PADRAO_COMENTARIO = 'CLAUDE.md: todo arquivo novo de src/ abre com um comentário de uma linha dizendo o que ele faz'
const PADRAO_TESTE = 'CLAUDE.md: um teste por fase em testes/fase-N.mjs, e todo teste termina imprimindo uma linha "ok: …"'
const PADRAO_HOJE = 'CLAUDE.md: funções de data recebem "hoje" por parâmetro (AAAA-MM-DD), nunca new Date() dentro delas'

/** Muda o atividade.json (o que o roteiro precisa forçar e nenhuma ferramenta da Arquiteta faz). */
function gravarAtividade(sim, mudar) {
  const arq = join(pastaViva(sim), 'atividade.json')
  const a = JSON.parse(readFileSync(arq, 'utf8'))
  mudar(a)
  writeFileSync(arq, JSON.stringify(a, null, 2), 'utf8')
}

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
  // O discovery da PO é pela experiência (item 16): o que o README diz do produto e como a lista responde hoje — sem abrir código.
  // (`ver_tela` fica de fora: o navegador da simulação não existe — ver o cabeçalho de scripts/simular-agentes.mjs.)
  yield* c(
    'observar_projeto',
    { objetivo: 'o que o README diz hoje sobre a listagem de tarefas', comandos: ['cat README.md'] },
    'Discovery pela experiência: leio o que o produto diz de si, sem abrir código (o observador da PO nem deixaria).'
  )
  yield* c(
    'chamar_api',
    { metodo: 'GET', url: `${sim.urlApi}/api/tarefas` },
    'Vejo como a lista responde hoje (só leitura: a PO consulta, não escreve): sem filtro, as quatro tarefas, sem destaque.'
  )
  yield* c(
    'registrar_atividade',
    { secao: 'SPEC', texto: SPEC },
    'Escrevo a SPEC com três critérios na língua de quem usa, cada um com a forma de prová-lo: tela, API e código.'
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
  // C1 (tela) e C2 (API) pedem a seção Experiência (item 15): sem ela o `aprovar_spec` recusa e traz o molde.
  yield* c(
    'registrar_atividade',
    { secao: 'SPEC — Experiência', texto: experienciaDaSpec(sim.posicao) },
    'C1 e C2 se provam por tela e API, então escrevo o que a pessoa faz e vê: o fluxo, os textos, o que muda em cada tela e um cenário por critério.'
  )
  // O "como" não é meu (item 14): vai como pergunta para a Arquiteta, e vira `perguntasParaArquiteta` no spec.json.
  yield* c(
    'registrar_atividade',
    {
      secao: 'SPEC — Perguntas para a Arquiteta',
      texto:
        '## Perguntas para a Arquiteta\n- A regra de "vencida" precisa valer igual na página e na consulta pela API: como as duas usam a mesma regra, sem duplicá-la?'
    },
    'Uma dúvida de COMO, que não é minha decisão: deixo como pergunta para a Arquiteta, na seção própria da SPEC.'
  )
  yield* c(
    'aprovar_spec',
    {
      dentro: [
        'a página inicial mostra as vencidas marcadas e agrupadas',
        'a consulta pela API devolve só as vencidas',
        'o cálculo que separa as vencidas tem teste'
      ],
      fora: ['editar ou concluir tarefas pela página', 'notificações de vencimento'],
      // Decisões de PRODUTO (item 14): comportamento, nunca arquivo, função, "estado" ou "campo".
      decisoes: [
        `as vencidas ficam ${sim.posicao === 'fim' ? 'no fim' : 'no topo'} da lista, porque foi a escolha do Jean`,
        'tarefa vencida é a que tem data de vencimento anterior a hoje; o horário não conta, porque a SPEC não fala de hora'
      ],
      discovery_lido: ['README.md', 'como a lista de tarefas responde hoje (consulta pela API, sem filtro)'],
      discovery_nao_verificado: [
        'a tela atual não foi vista (sem navegador na simulação)',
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
          padroes: [PADRAO_COMENTARIO, PADRAO_TESTE, PADRAO_HOJE],
          comoProvar: 'o teste da função, com datas passadas e futuras'
        },
        // As fases 2 e 3 dependem só da 1 e não citam arquivo em comum: a resposta traz "grupos que podem rodar juntos: [2,3]".
        {
          nome: 'Rota das vencidas',
          instrucao:
            'Criar `src/rota-vencidas.js` com `rotaVencidas(hoje)`, que lê as tarefas pela camada de dados e devolve só as vencidas; e o teste `testes/fase-2.mjs`. Só esses dois arquivos.',
          teste: 'rodar `node testes/fase-2.mjs`: sai 0 e imprime ok',
          depende: [1],
          atende: ['C2'],
          padroes: [PADRAO_COMENTARIO, PADRAO_TESTE, PADRAO_HOJE],
          comoProvar:
            // Ensaio de API (15/11, commit 05f1df6): o aprovar_plano exige a primeira chamada JÁ FEITA — a da PO (GET /api/tarefas → 200).
            'GET /api/tarefas?vencidas=1 devolve 200 só com as vencidas (ids 3 e 1), da mais antiga à mais nova\nensaio: GET /api/tarefas → 200'
        },
        {
          nome: 'Tela com as vencidas marcadas',
          instrucao:
            'Criar `src/tela.js` com `renderTela(tarefas, hoje)`, que lista as tarefas e marca as vencidas com a classe `vencida`; e o teste `testes/fase-3.mjs`. Só esses dois arquivos.',
          teste: 'rodar `node testes/fase-3.mjs`: sai 0 e imprime ok',
          depende: [1],
          atende: ['C1'],
          padroes: [PADRAO_COMENTARIO, PADRAO_TESTE, PADRAO_HOJE],
          comoProvar:
            // PENDENCIAS-V2 item 5: a fase de tela diz a ROTA (a QA não procura a tela).
            'abrir a rota / (página inicial): as vencidas ("Pagar o aluguel", "Renovar o certificado") marcadas e agrupadas na posição escolhida'
        }
      ],
      qa: { exigida: true },
      escopo_de_teste:
        'o teste de cada fase (node testes/fase-N.mjs) e a fumaça node testar.mjs; nada além',
      teste_final:
        'abrir a página inicial e chamar a rota das vencidas; as vencidas aparecem marcadas, agrupadas e na API',
      criterios_aceite: 'a página, a rota e a função mostram as mesmas tarefas vencidas'
    },
    'Três fases pequenas, uma por critério, cada uma com os padrões do CLAUDE.md e o roteiro de prova. A QA prova C1 e C2 pela interface; C3 fica com o teste.'
  )
  // O plano.json como a ferramenta o gravou: o arquivo do fim da atividade já perdeu os grupos (as fases deles terminaram), e a
  // conferência do fim precisa deste retrato.
  try {
    sim.planoInicial = JSON.parse(readFileSync(join(pastaViva(sim), 'plano.json'), 'utf8'))
  } catch {
    sim.planoInicial = null
  }
  yield* c(
    'aprovar_plano',
    {
      resumo:
        'Três fases: a função que separa as vencidas (C3), a rota das vencidas (C2) e a tela com as vencidas marcadas (C1). Cada fase entrega dois arquivos e o teste dela; a rota e a tela podem rodar juntas depois da função. A QA prova a tela e a rota no fim.',
      decisoes:
        'a regra de "vencida" mora numa função só, usada pela rota e pela tela (resposta à pergunta da PO: nada duplicado)',
      fraseParaOJean: FRASE(
        'O plano tem três fases pequenas, uma por critério da SPEC. Posso começar a execução?'
      )
    },
    'O plano está pronto. Peço o ok para o techlead começar.'
  )
}

const INSTRUCAO_FASE_1 =
  'Criar `src/vencidas.js` com `separarVencidas(tarefas, hoje)`, que devolve `{ vencidas, emDia }` com as vencidas ordenadas da mais antiga; e o teste `testes/fase-1.mjs`. Só esses dois arquivos.'

async function* roteiroTechlead(sim, perna) {
  const c = (...a) => chamar(sim, perna, ...a)
  const leg = ++sim.contadores.techlead
  // 15/11 (3c, roteiro do ambiente da atividade): o review vem antes da QA. A perna 3 é a da correção do review (depois de
  // `liberar_publicacao`) e a 4 a da correção da QA; sem `--ambiente` o mapa é o de sempre (3 = QA, 4 em diante = review).
  const daQa = sim.ambiente ? leg === 4 : leg === 3
  const doReview = sim.ambiente ? leg === 3 : leg >= 4
  yield* c(
    'estado_da_atividade',
    {},
    leg === 1
      ? 'Sou o techlead: leio o plano e vejo qual fase está pronta para rodar.'
      : 'Retomo o laço de fase: leio o estado para ver o que falta.'
  )

  if (leg === 1) {
    yield* c('executar_fase', { numero: 1 }, 'A fase 1 não depende de nada: rodo.')
    // O dev disse "pronto" com o typecheck do projeto quebrado por causa dele: o harness mediu antes e depois, e a ferramenta recusa.
    yield* c(
      'julgar_fase',
      {
        numero: 1,
        passou: true,
        diff_lido: true,
        padroes_conferidos: true,
        veredito: 'node testes/fase-1.mjs saiu 0; diff bate com os padrões'
      },
      'O teste da fase passou e o diff segue os padrões, mas o pacote traz a verificação do projeto: tentei aprovar assim mesmo.',
      { recusaEsperada: 'a verificação do projeto (tipos) passou a falhar por causa da fase 1: falha nova' }
    )
    yield* c(
      'julgar_fase',
      {
        numero: 1,
        passou: false,
        veredito:
          'o typecheck do projeto (node verificar.mjs tipos) passou a falhar nesta fase: o dev deixou o marcador falha-tipos.marker'
      },
      'A verificação mostra falha NOVA, criada pela fase. Reprovo e reexecuto com um complemento, sem triagem: é o dev que tira o marcador.'
    )
    yield* c(
      'executar_fase',
      {
        numero: 1,
        instrucao: `${INSTRUCAO_FASE_1} Complemento: a verificação do projeto \`node verificar.mjs tipos\` falha por causa desta fase — existe o marcador falha-tipos.marker na pasta. Remova esse marcador e não mude mais nada.`
      },
      'Reexecuto a fase 1 com o complemento na instrução: tentativa 2, a mesma fase.'
    )
    yield* c(
      'julgar_fase',
      {
        numero: 1,
        passou: true,
        diff_lido: true,
        padroes_conferidos: true,
        veredito:
          'node testes/fase-1.mjs saiu 0; estilo e tipos verdes; o diff segue os três padrões do CLAUDE.md'
      },
      'Agora a verificação do projeto está verde e o diff segue os padrões: aprovo.'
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
          'node testes/fase-2.mjs saiu 1: ERR_MODULE_NOT_FOUND, a rota importa src/dados.js que não existe',
        achados: [
          {
            nivel: 'bloqueia',
            oQue: 'a rota não tem de onde ler as tarefas: falta src/dados.js, e criá-lo não é escopo da fase 2',
            onde: 'src/rota-vencidas.js:3'
          }
        ]
      },
      'O teste da fase caiu: a rota depende de um módulo que não está no repositório. Reprovo e registro o bloqueio.'
    )
    // O ajuste é um ARQUIVO NOVO: fora do que a atividade tocou, então a correção própria do techlead não cabe (limite b) e é triagem.
    yield* c(
      'acrescentar_fase',
      {
        fases: [
          {
            nome: 'Camada de dados das tarefas',
            instrucao:
              'Criar `src/dados.js` com `lerTarefas()`, que lê `src/tarefas.json` e devolve a lista; e o teste `testes/fase-4.mjs`. Só esses dois arquivos.',
            teste: 'rodar `node testes/fase-4.mjs`: sai 0 e imprime ok',
            depende: [1],
            atende: ['C2'],
            padroes: [PADRAO_COMENTARIO, PADRAO_TESTE]
          }
        ],
        motivo: 'a rota da fase 2 precisa de uma camada de dados que o repositório não tem (C2)',
        origem: 'techlead'
      },
      'Tento resolver sozinho, como fase de correção minha: a camada de dados que falta.',
      { recusaEsperada: 'limite (b): src/dados.js é arquivo novo, que a atividade ainda não tocou — isso é triagem' }
    )
    const bloqueia = achadosDaFila(sim)
      .filter((a) => a.nivel === 'bloqueia')
      .at(-1)?.id
    yield* c(
      'pedir_triagem',
      {
        motivo:
          'A fase 2 (rota das vencidas) falhou: a rota lê as tarefas de src/dados.js, que não existe. Tentei abrir a correção própria e a ferramenta recusou (limite b: é arquivo novo, que a atividade não tocou). Preciso saber se a camada de dados entra como fase nova (C2 depende dela) ou se a rota muda.',
        fase: 2,
        bloqueia: true,
        ...(bloqueia ? { achados: [bloqueia] } : {})
      },
      'Arquivo novo está fora do que posso corrigir sozinho. Peço a triagem da Arquiteta e espero.'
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
        diff_lido: true,
        padroes_conferidos: true,
        veredito: 'node testes/fase-4.mjs saiu 0; src/dados.js lê as quatro tarefas e abre com o comentário'
      },
      'A camada de dados existe e o teste dela passa: aprovo.'
    )
    // A fase 2 falhou uma vez e a triagem liberou a camada de dados: tentativa 2 da ORIGINAL.
    yield* c(
      'executar_fase',
      { numero: 2 },
      'A triagem respondeu e a camada de dados existe: rodo a fase 2 original de novo, a segunda tentativa.'
    )
    yield* c(
      'julgar_fase',
      {
        numero: 2,
        passou: true,
        diff_lido: true,
        padroes_conferidos: true,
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
        diff_lido: true,
        padroes_conferidos: true,
        veredito:
          'node testes/fase-3.mjs saiu 0; src/tela.js marca as vencidas. Furo: o teste só confere a vencida, não a em dia'
      },
      'A tela marca as vencidas e o diff segue os padrões. Mas o teste só cobre a vencida: uma tela que marcasse tudo passaria. Aprovo a fase e abro um ajuste.'
    )
    // Correção pequena DENTRO do contexto (decisão 8): critério já aprovado (C1), arquivo que a atividade já tocou (o teste da fase 3),
    // instrução curta, motivo e padrões — a ferramenta mede e aceita, sem triagem e sem gate.
    yield* c(
      'acrescentar_fase',
      {
        fases: [
          {
            nome: 'Caso da tarefa em dia no teste da tela',
            instrucao:
              'Acrescentar em `testes/fase-3.mjs` o caso da tarefa em dia: ela sai com a classe `em-dia` e sem a marca de vencida; só esse arquivo.',
            teste: 'rodar `node testes/fase-3.mjs`: sai 0 e imprime ok',
            depende: [],
            atende: ['C1'],
            padroes: [PADRAO_TESTE]
          }
        ],
        motivo:
          'o teste da fase 3 só confere a tarefa vencida: uma tela que marcasse todas como vencidas passaria (C1)',
        origem: 'techlead'
      },
      'É pequeno e está no contexto: um caso a mais no teste que a fase 3 já tocou, para o critério C1. Abro a fase de correção eu mesmo, sem triagem.'
    )
    const ajuste = lerAtividade(sim).fases.find((f) => f.origem === 'techlead' && f.estado !== 'ok')?.numero
    if (ajuste) {
      yield* c('executar_fase', { numero: ajuste }, `Rodo a correção que abri (fase ${ajuste}).`)
      yield* c(
        'julgar_fase',
        {
          numero: ajuste,
          passou: true,
          diff_lido: true,
          padroes_conferidos: true,
          veredito: `node testes/fase-3.mjs saiu 0; o caso da tarefa em dia entrou e o teste termina com "ok: …"`
        },
        'O caso novo entrou no teste e passa: aprovo a correção.'
      )
    }
    // 15/11 (3c): código em repositório coberto pelo ambiente da atividade — o review final vem ANTES da QA (a correção dele depois
    // da prova a invalidaria). `entregar_para_qa` seria recusada aqui: a entrega é para a revisão.
    if (sim.ambiente) {
      yield* c(
        'entregar_para_qa',
        {},
        'Tento entregar à QA, por reflexo: o código é de repositório coberto pelo ambiente da atividade.',
        { recusaEsperada: 'em repositório coberto o review do código vem ANTES da QA: entregar_para_revisao' }
      )
      yield* c(
        'entregar_para_revisao',
        {},
        'Todas as fases de código estão ok. Entrego à revisão: a Arquiteta faz o review final antes da QA.'
      )
      return
    }
    yield* c(
      'entregar_para_qa',
      {},
      'Todas as fases estão ok. Entrego à QA, que prova a tela e a rota.'
    )
    return
  }

  if (daQa) {
    // 14/11 (ponto 1 da avaliação da semana): a reprovação da QA só abre fase de correção depois de classificada; `entregar_para_qa`
    // recusa a volta sem isso. Causa "codigo": a tela não agrupa as vencidas na posição escolhida pelo Jean.
    yield* c(
      'classificar_reprovacao',
      {
        criterios: [
          {
            id: 'C1',
            causa: 'codigo',
            evidencia:
              'provas/qa/1: GET / devolveu o <main data-ordem="cadastro">, as vencidas na ordem do cadastro e não no topo; src/tela.js:6 só marca a classe e não agrupa. É defeito do código da atividade, não do ambiente nem da massa.'
          }
        ]
      },
      'Li a prova da QA e o src/tela.js: o defeito é do código (a tela não agrupa), então a correção é fase de código.'
    )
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
          diff_lido: true,
          padroes_conferidos: true,
          veredito: `node testes/fase-${numero}.mjs saiu 0; a ordenação das vencidas foi gravada em src/ordenacao.json`
        },
        'A correção cumpre o que a QA viu faltar: aprovo.'
      )
    }
    yield* c('entregar_para_qa', fumacaDoAmbiente(sim), 'Correção feita. Volto à QA para a segunda rodada.')
    return
  }

  if (!doReview) return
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
        diff_lido: true,
        padroes_conferidos: true,
        veredito: `node testes/fase-${numero}.mjs saiu 0; src/vencidas.js termina com a linha de fim padrão`
      },
      'A correção do review está feita: aprovo.'
    )
  }
  yield* c(
    'entregar_para_qa',
    fumacaDoAmbiente(sim),
    sim.ambiente
      ? 'A correção do review está feita e o ambiente da atividade já a tem: entrego à QA, que prova sobre o código revisado.'
      : 'A QA já aprovou; esta correção não volta a ela. Entrego ao fechamento.'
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
          padroes: [PADRAO_COMENTARIO, PADRAO_TESTE],
          // 16/11 (rodada 8, item 4): a fase de API acrescentada pela triagem leva a linha do ensaio, como a do plano (a rota de C2 é a que o plano ensaia).
          comoProvar: 'ensaio: GET /api/tarefas → 200\no teste da camada de dados; a rota das vencidas passa a ter de onde ler'
        }
      ],
      texto:
        'A camada de dados estava implícita em C2: a rota precisa ler as tarefas de algum lugar. Crie-a agora (fase 4) e volte à fase 2 depois dela.'
    },
    'A rota de C2 não pode ler de um módulo que não existe, e a camada de dados cabe no escopo: é uma fase nova, antes da fase 2.'
  )
}

/** A fumaça da entrega à QA no roteiro do ambiente da atividade: a página e a rota, pela URL COMPLETA do ambiente (sem `--ambiente`, nada). */
function fumacaDoAmbiente(sim) {
  if (!sim.ambiente) return {}
  const raiz = urlDoAmbiente(sim)
  return {
    fumaca: [
      { metodo: 'GET', url: raiz, esperar: { status: 200, contem: 'Tarefas' } },
      { metodo: 'GET', url: `${raiz}api/tarefas?vencidas=1`, esperar: { status: 200, contem: '"id":3' } }
    ]
  }
}

/** A raiz do ambiente da atividade de pé (`preview-ativo.json`, com a `/` no fim). */
function urlDoAmbiente(sim) {
  const p = pastaViva(sim)
  return JSON.parse(readFileSync(join(p, 'preview-ativo.json'), 'utf8')).url
}

async function* roteiroQa(sim, perna) {
  const c = (...a) => chamar(sim, perna, ...a)
  const rodada = ++sim.contadores.qa
  yield* c(
    'estado_da_atividade',
    {},
    `Sou a QA, rodada ${rodada}: leio os critérios da SPEC e o "como provar" de cada fase.`
  )
  // 15/11 (3c): no roteiro do ambiente da atividade a QA prova SEMPRE no ambiente (o preview de pé, o do `preview-ativo.json`); a prova no
  // servidor do laboratório seria recusada. O subidor falso repassa tudo ao mesmo servidor, então o que ela vê é o código da atividade.
  const url = sim.ambiente ? urlDoAmbiente(sim).replace(/\/$/, '') : sim.urlApi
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
  // C1 (tela): na simulação não há navegador (o `ver_tela` e o `testar_na_tela` abririam o Chromium do Playwright, que não existe
  // aqui); lê o HTML da página inicial pela API do mesmo servidor.
  const pagina = yield* c(
    'chamar_api',
    { metodo: 'GET', url: `${url}/` },
    'C1 se prova pela tela. Na simulação não há navegador (ver_tela e testar_na_tela abririam o Playwright): leio o HTML da página inicial pela API do mesmo servidor.',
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
  // 15/11 (3c): no roteiro do ambiente da atividade o review final é uma perna própria (momento `revisao`, ANTES da QA) e o
  // fechamento só confere a correção e conclui; sem `--ambiente` é a perna única de sempre, em duas voltas.
  const leg = sim.ambiente ? (perna.momento === 'revisao' ? 1 : 2) : ++sim.contadores.fechamento
  const veredito = join(sim.base, 'veredito.txt')
  yield* c(
    'estado_da_atividade',
    {},
    leg === 1
      ? 'Sou a Arquiteta no fechamento: leio a SPEC, o plano, a QA e o que ficou na fila de achados.'
      : 'Voltei ao fechamento depois da correção do review: leio o estado de novo.'
  )
  // O [corrige] do README: `documentar` só existe no fechamento (no momento de revisão a ferramenta é recusada por papel), então no
  // roteiro do ambiente da atividade ele vem na perna do fechamento, depois da QA.
  const documentarReadme = async function* () {
    yield* c(
        'documentar',
        {
          arquivos: ['README.md'],
          instrucao:
            'Acrescentar ao README.md a seção "Tarefas vencidas": a listagem marca cada vencida com "[VENCIDA]" e as agrupa na posição escolhida; a consulta ?vencidas=1 da API devolve só as vencidas, da mais antiga à mais nova. Confira cada fato nos testes das fases.',
          motivo: 'o review final achou o README sem o recurso novo (README.md:3)'
        },
        'O [corrige] do README é documentação: é meu, por documentar, e não vira fase. Escrevo agora, antes de devolver o código ao techlead.'
      )
  }
  if (leg === 1) {
    // 15/11 (avaliação de 14/11, item A3): um review que volta SEM veredito não vale — não conta como review final nem como zero
    // achados. O revisor falso responde sem a forma de veredito; a Arquiteta pede de novo e a segunda chamada é a que vale.
    writeFileSync(veredito, 'Li o diff da atividade e conferi com a SPEC.\n', 'utf8')
    yield* c(
      'revisar_mudanca',
      { foco: 'as tarefas vencidas aparecem marcadas e agrupadas na tela e na API', caminhos: ['src/tela.js'], tipo: 'final' },
      'Abro o review final.'
    )
    writeFileSync(
      veredito,
      '- [corrige] src/vencidas.js:6 o arquivo não termina com a linha de fim padrão. Risco: todo editor e todo `git diff` acusam "no newline"; dano pequeno; sem janela.\n' +
        '- [corrige] README.md:3 o README só diz que o laboratório é uma CLI de tarefas: não conta que a listagem marca as vencidas nem que a API aceita ?vencidas=1. Risco: quem lê o README não descobre o recurso; dano pequeno; sem janela.\n' +
        '- [nit] src/tela.js:7 o nome `marca` poderia dizer o que marca.\n' +
        'Como olhei: git diff da branch contra a base e os testes das fases.\n',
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
    // Achado de DOCUMENTO é meu (decisão 9): `documentar`, sem fase, sem pergunta ao Jean e sem novo review. Só no fechamento ("revisao"),
    // então vem antes da fase de correção do código (que devolve a bola ao techlead).
    if (!sim.ambiente) yield* documentarReadme()
    // O [corrige] de CÓDIGO cabe numa fase pequena dentro do escopo (origem review): sem gate, o techlead roda.
    const numeroDaFase = lerAtividade(sim).fases.length + 1
    yield* c(
      'acrescentar_fase',
      {
        fases: [
          {
            nome: 'Terminar src/vencidas.js com a linha de fim',
            instrucao: `Terminar \`src/vencidas.js\` com a linha de fim padrão e criar o teste \`testes/fase-${numeroDaFase}.mjs\` que confere isso. Só esses dois arquivos.`,
            teste: `rodar \`node testes/fase-${numeroDaFase}.mjs\`: sai 0 e imprime ok`,
            depende: [],
            atende: ['C3'],
            padroes: [PADRAO_TESTE]
          }
        ],
        motivo:
          'o review final apontou o fim de linha de src/vencidas.js; é o mesmo objetivo (C3), dentro do escopo',
        origem: 'review'
      },
      'O [corrige] de código cabe numa fase pequena dentro do escopo: não precisa de gate. O nit fica na fila.'
    )
    // O review já rodou e a correção está no plano: libera a QA (a bola volta ao techlead, que cumpre a correção e entrega à QA).
    if (sim.ambiente) yield* c('liberar_publicacao', {}, 'O review final rodou e as correções estão no plano. Libero: o techlead cumpre a correção do review e entrega à QA.')
    return
  }
  // PENDENCIAS-V2 item 13 (28/10): UM review final por atividade. A correção de código (fase origem review) não vai a um 2º revisor:
  // a própria Arquiteta a confere com conferir_correcao (lê o diff da fase e a verificação mecânica, dá baixa nos achados).
  if (sim.ambiente) yield* documentarReadme()
  const correcao = lerAtividade(sim).fases.find((f) => f.origem === 'review')?.numero
  // No roteiro do ambiente a correção da QA veio DEPOIS do review final (que agora vem antes da QA): o que mudou código depois dele são as
  // duas fases (a do review e a da QA), e a conferência tem de cobrir as duas para liberar o fechamento.
  const fasesDaCorrecao = sim.ambiente
    ? [correcao, lerAtividade(sim).fases.find((f) => f.origem === 'qa')?.numero].filter(Boolean).sort((a, b) => a - b)
    : [correcao]
  yield* c(
    'revisar_mudanca',
    {
      foco: 'as tarefas vencidas na tela e na API, com a correção do review',
      caminhos: ['src/vencidas.js', `testes/fase-${correcao}.mjs`, 'README.md'],
      tipo: 'final'
    },
    'Peço um segundo review final sobre a correção, por reflexo: a regra diz que a correção é conferida por mim.',
    { recusaEsperada: 'um review final por atividade; a correção se confere com conferir_correcao' }
  )
  yield* c(
    'conferir_correcao',
    { fases: fasesDaCorrecao },
    'Leio o diff da fase de correção e a verificação mecânica dela antes de dizer o que conferi.'
  )
  yield* c(
    'conferir_correcao',
    {
      fases: fasesDaCorrecao,
      conferido: `a fase ${correcao} terminou src/vencidas.js com a linha de fim e criou o teste que confere isso; nada além dos dois arquivos; a verificação do projeto não trouxe falha nova`,
      achados_resolvidos: ['src/vencidas.js:6']
    },
    'Conferi: o diff faz só o que o achado pedia. Dou baixa no [corrige] de src/vencidas.js e gravo a conferência no REVIEW.md.'
  )
  // Uma rodada de correção por review: conferida a correção, não se abre outra fase de review (o resto é pendência)…
  yield* c(
    'acrescentar_fase',
    {
      fases: [
        {
          nome: 'Conferir a ordem na tela',
          instrucao:
            'Acrescentar em `src/tela.js` um comentário que diga onde a ordem das vencidas é decidida; só esse arquivo.',
          teste: 'rodar `node testar.mjs`: sai 0 e imprime ok',
          depende: [],
          atende: ['C1'],
          padroes: [PADRAO_COMENTARIO]
        }
      ],
      motivo: 'a conferência da correção me lembrou da ordem na tela (C1)',
      origem: 'review'
    },
    'Tento abrir mais uma fase de correção depois da conferência, por reflexo.',
    { recusaEsperada: 'uma rodada de correção por review; o resto é pendência' }
  )
  // …nem um review final novo: sem código novo depois da conferência, o anterior vale (aceito, sem revisor).
  yield* c(
    'revisar_mudanca',
    {
      foco: 'as tarefas vencidas na tela e na API',
      caminhos: ['src/tela.js'],
      tipo: 'final'
    },
    'Peço outro review por reflexo; como a correção já foi conferida, o anterior vale.'
  )
  // …e a conferência não se repete.
  yield* c(
    'conferir_correcao',
    { fases: fasesDaCorrecao, conferido: 'conferindo de novo a mesma fase, por reflexo', achados_resolvidos: [] },
    'Tento conferir a mesma correção outra vez.',
    { recusaEsperada: 'a correção já foi conferida: uma rodada por review' }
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
  // O que o projeto tem de novo e versionável: a consolidação commita só isso. (`gitDoLab` dá `trim()` na saída inteira, que come o
  // espaço da primeira linha de " M README.md": por isso o corte é por expressão e não por posição.)
  const status = sim
    .gitDoLab(sim.pastaProjeto, 'status', '--porcelain', '-uall')
    .split('\n')
    .map((l) => l.replace(/^\s*[A-Z?!]{1,2}\s+/, '').trim().replace(/^"|"$/g, ''))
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
        'A listagem do laboratório marca e agrupa as tarefas vencidas na posição que o Jean escolheu, e a consulta de vencidas da API devolve só elas, da mais antiga à mais nova. Foram sete fases: a função, a rota, a tela, a camada de dados (pedida pela triagem), o caso de teste da tarefa em dia (correção do techlead), a ordenação (correção da QA) e a linha de fim (correção do review, conferida por mim). A QA reprovou a primeira rodada por causa do agrupamento e aprovou a segunda; o README foi escrito por documentar.',
      consolidacao:
        'consolidar commitou na branch da atividade os arquivos de src/, testes/ e o README.md das sete fases e da documentação.',
      nao_confirmado:
        'A tela é a simulada pela API (sem navegador): o agrupamento foi conferido no HTML, não numa janela. O formato da data virou pendência. A correção do review foi conferida por mim no diff (conferir_correcao), sem um segundo revisor.',
      roteiro_teste:
        'Abra http://127.0.0.1:' +
        sim.portaApi +
        '/ e confira as vencidas ("Renovar o certificado" e "Pagar o aluguel") ' +
        (sim.posicao === 'fim' ? 'no fim' : 'no topo') +
        ' da lista; depois abra /api/tarefas?vencidas=1 e veja só essas duas, a mais antiga primeiro.',
      documentacao:
        'README.md atualizado por documentar d-1 (seção "Tarefas vencidas", pedida pelo review final); nada na base da verdade além disso, porque a atividade não muda regra de negócio nem arquitetura.',
      // O Jean simulado deixa um comentário em cada ok de gate; o fechamento cobra o destino de cada um (comentarios_atendidos, 15/11).
      comentarios_atendidos: [
        { comentario: 'cj-1', como: 'era só observação: aprovação automática da SPEC pelo Jean simulado, sem pedido novo.' },
        { comentario: 'cj-2', como: 'era só observação: aprovação automática do plano pelo Jean simulado, sem pedido novo.' }
      ],
      // Nenhum achado do review final ficou em aberto: o do README recebeu baixa automática em documentar (d-1, o diff tocou o
      // arquivo) e o de src/vencidas.js:6 recebeu baixa em conferir_correcao.
      fraseParaOJean: FRASE(
        'As tarefas vencidas agora aparecem marcadas e agrupadas, na tela e na API. Posso concluir a atividade?'
      )
    },
    'Está tudo no lugar: a QA aprovou, o README foi escrito, o review não tem terceira rodada, a pendência está registrada e o commit feito. Concluo.'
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
                  : ap.momento === 'fechamento' || ap.momento === 'revisao'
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
