#!/usr/bin/env node
/**
 * O VIGIA (etapa 8.7a, docs/G8-MIKOSHI-SERVIDOR.md §8.7).
 *
 * O buraco que ele fecha está escrito na §6.2: *"hoje só o Jean (ou a conversa)
 * percebe que uma atividade parou. Ninguém vigia."* Uma atividade cuja sessão
 * caiu — turno que acabou, VPS que reiniciou, tmux que morreu — fica parada em
 * `~/atividades/` **parecendo viva**, e só volta a andar se alguém abrir o app e
 * reparar. É a diferença entre "não morre" e "anda sozinha".
 *
 * Roda no cron da VPS, a cada 5 minutos, e é deliberadamente burro: não
 * conversa com modelo nenhum, não decide nada sobre o trabalho. Ele responde
 * uma pergunta só — **tem alguém conduzindo esta atividade?** — e, se não tem,
 * chama a arquiteta de volta.
 *
 * ## Como ele sabe
 *
 * A verdade é a pasta da atividade (§0.6.3) e o tmux; ele não mantém registro
 * paralelo de quem está viva — isso seria o segundo lugar que declara a verdade
 * e desatualiza (§0.3.2). O único estado que ele guarda é o CONTADOR de
 * retomadas (`vigia.json`), que não é uma afirmação sobre o mundo: é a memória
 * dele mesmo, e se sumir o pior que acontece é ele recomeçar a contar.
 *
 * Para cada atividade viva em `~/atividades/`:
 *
 *  - **tmux de pé** → alguém está conduzindo. Zera o contador e sai. (Zerar
 *    aqui é o que solta a trava depois que o Jean responde: a resposta relança
 *    a sessão, o tique seguinte vê tmux vivo e esquece as tentativas antigas.)
 *  - **`.pergunta.json` no disco** → ela está esperando o Jean, não parada. O
 *    vigia não toca: pergunta parada é pendência dele, e retomar por cima
 *    perderia a pergunta.
 *  - **nenhum dos dois** → parada. Retoma.
 *
 * ## O teto, e por que ele existe
 *
 * Retomar sozinho é uma máquina que gasta dinheiro sem ninguém olhando. Se três
 * retomadas seguidas não mudarem NADA no `atividade.json` (estado e fases são a
 * impressão digital), o vigia desiste e **pergunta ao Jean** — escrevendo no
 * mesmo `.pergunta.json` que a arquiteta usa. Reusar o canal em vez de inventar
 * uma vitrine é de propósito: esse é o único caminho que já existe dos dois
 * lados (a Mikoshi já lê essa pergunta ao abrir, e responder já relança a
 * sessão), e um segundo caminho para a mesma coisa é onde a divergência nasce.
 */
import { execFileSync } from 'child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'fs'
import { join } from 'path'
import { chaveDe, executorEfetivo } from './chave-da-sessao.mjs'

const HOME = process.env.HOME || '/home/jean'

/**
 * Onde o vigia lê e grava, por raiz. Só `contextoDe(HOME)` roda de verdade; o teste seco passa outra raiz (e o relógio) para
 * provar a decisão sem tmux, sem cron e sem tocar no `~/` de quem roda a suíte.
 */
export function contextoDe(home, { agora = () => Date.now(), projetosJson } = {}) {
  const base = join(home, 'mikoshi-ponte')
  return {
    base,
    sessoes: join(base, 'sessoes'),
    atividades: join(home, 'atividades'),
    estado: join(base, 'vigia.json'),
    executores: join(base, 'executores'),
    // O mesmo arquivo e o mesmo override que `ambiente.mjs` usa para achar o projeto (`AMBIENTE_PROJETOS_JSON`).
    projetosJson:
      projetosJson ||
      process.env.AMBIENTE_PROJETOS_JSON ||
      join(home, 'mikoshi-web', 'projetos.json'),
    agora
  }
}
const CTX_PADRAO = contextoDe(HOME)

/**
 * EXECUTOR REMOTO. O projeto com `"executor": "<nome>"` em `projetos.json` roda a sessão noutra máquina (um notebook atrás
 * de NAT) e o vigia, que continua na VPS, NÃO fala com ela: só lê e grava arquivos de `executores/`, que o executor espelha.
 * Os dois tempos abaixo são o contrato com o executor (ele regrava batimento e sinal de vida a cada 10 s).
 */
const EXECUTOR_NO_AR_MS = 45 * 1000
/** Pedido na fila há menos que isto conta como "a sessão está subindo": sem isso o tique seguinte enfileiraria outra por cima. */
const PEDIDO_NA_FILA_MS = 120 * 1000
/**
 * Há quanto tempo o executor fora do ar vira notícia para o dono. Meia hora, o mesmo número da sessão viva que não anda
 * (`TIQUES_ATE_PARADA` x `MINUTOS_POR_TIQUE`): um notebook que fecha a tampa por alguns minutos não merece um aviso; um que sumiu a noite toda, sim.
 */
const EXECUTOR_FORA_AVISA_MS = 30 * 60 * 1000

/** Quantas retomadas sem NENHUMA mudança no estado da atividade antes de desistir e chamar o Jean. */
const TETO_TENTATIVAS = 3

/**
 * De quanto em quanto tempo este arquivo roda, segundo o cron da VPS.
 *
 * Não é ele que agenda nada — é só como o vigia converte "tiques" em minutos
 * na hora de escrever uma frase para o Jean. Se o cron mudar, muda aqui.
 */
const MINUTOS_POR_TIQUE = 5

/**
 * Quantos tiques com a MESMA impressão digital antes de dizer que a sessão
 * viva parou de andar (item 5 de docs/PONTOS-FRACOS-ARQUITETA.md).
 *
 * Seis, ou trinta minutos — e isto é um PONTO DE PARTIDA, não uma verdade. A
 * pesquisa (OneUptime, AgentCenter, MindStudio) separa três coisas que o pulso
 * juntava: *heartbeat* (está vivo), *liveness* (está progredindo) e *timeout*
 * (a tarefa toda passou do tempo). O pulso é heartbeat puro: uma atividade
 * travada há uma hora produz doze pulsos idênticos e nenhum alarme — *"um
 * deadlock congela a lógica enquanto o processo continua rodando, então uma
 * checagem de liveness precisa verificar que as threads críticas estão fazendo
 * PROGRESSO, não só que o processo está vivo"*.
 *
 * O número saiu do uso real: no aceite do laboratório uma sessão sadia levou 30
 * minutos com quatro fases `ok` e o review avançando a ~2 eventos por 45 s. Ou
 * seja, meia hora SEM NENHUMA mudança de estado ou de fase é outra coisa. Se
 * avisar cedo demais, suba; o preço de errar aqui é uma frase a mais, não uma
 * sessão morta.
 */
const TIQUES_ATE_PARADA = 6

/**
 * Nada é tocado nos primeiros dois minutos depois de o `atividade.json` mudar.
 *
 * É a janela de corrida com o lado Windows: entre o app gravar o pedido e o
 * `tmux new-session` subir existem alguns milissegundos em que a atividade
 * parece parada. Perder um tique é grátis; subir duas sessões para a mesma
 * atividade, não.
 */
const CARENCIA_MS = 2 * 60 * 1000

/**
 * Quantas sessões de arquiteta podem estar de pé ao mesmo tempo (etapa 8.7b).
 *
 * Até aqui o vigia retomava TODA atividade parada que encontrasse, no mesmo
 * tique. Com uma atividade por vez isso nunca importou; com a 8.7c cada
 * atividade abre ainda as sessões das fases paralelas, e uma VPS com cinco
 * atividades paradas subiria cinco arquitetas Opus mais os executores delas —
 * de uma vez, sem ninguém olhando, às três da manhã.
 *
 * O teto é a fila: o que não cabe agora espera o próximo tique. Dois porque a
 * máquina é uma e o gargalo real não é CPU, é dinheiro e atenção — duas
 * atividades andando já são mais do que o Jean consegue acompanhar.
 */
const TETO_SESSOES = 2

/**
 * As sessões de arquiteta vivas agora, por nome de tmux. `exec` é injetável só para o teste seco (`testar-agentes-pernas`).
 *
 * Avaliação de 30/10 (vigia): sem servidor tmux o `list-sessions` escreve "no server running on /tmp/tmux-1000/default" no stderr,
 * que herdava o do processo e ia parar no `vigia.log` — 13.568 das 17.067 linhas do log eram essa frase. O stderr é descartado
 * (`tmuxVivo`, abaixo, já fazia isso); o `catch` continua respondendo "nenhuma viva".
 */
export function sessoesVivas(exec = execFileSync) {
  try {
    const saida = exec('tmux', ['list-sessions', '-F', '#{session_name}'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    })
    return String(saida).split('\n').filter((n) => n.startsWith('mikoshi-arq-')).length
  } catch {
    return 0 // sem servidor tmux: nenhuma viva
  }
}

/** Uma linha por tique no `vigia.log` — é por ele que se descobre o que ele andou fazendo. */
function anotar(obj) {
  process.stdout.write(`${JSON.stringify({ em: new Date().toISOString(), ...obj })}\n`)
}
/** `main` tem o seu próprio `anotar` (injetável no teste seco); este é o que escreve no log. */
const anotarNoLog = anotar

function tmuxVivo(nome) {
  try {
    execFileSync('tmux', ['has-session', '-t', nome], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function lerJson(caminho) {
  try {
    return JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    return null
  }
}

/** Nome que cabe num caminho: o do executor vira nome de arquivo, e `projetos.json` é arquivo editável pela web. */
const NOME_DE_EXECUTOR = /^[A-Za-z0-9._-]{1,40}$/

/**
 * O executor do projeto (`"executor"` na entrada de `projetos.json`), ou `null`. Nunca lança: arquivo ausente, JSON inválido,
 * lista que não é lista, campo que não é texto ou nome com barra = projeto sem executor, que é o comportamento de sempre.
 */
export function executorDoProjeto(apelido, ctx = CTX_PADRAO) {
  const lista = lerJson(ctx.projetosJson)
  if (!Array.isArray(lista)) return null
  const p = lista.find((x) => x && x.apelido === apelido)
  const nome = p?.executor
  return typeof nome === 'string' && NOME_DE_EXECUTOR.test(nome) ? nome : null
}

/** Idade em ms de um `em` ISO; `null` se faltar ou for ilegível (arquivo estragado nunca conta como recente). */
function idadeDe(em, ctx) {
  const t = Date.parse(em ?? '')
  return Number.isFinite(t) ? ctx.agora() - t : null
}

/** O executor está no ar? O batimento (`executores/<nome>.json`) tem menos de 45 s. Relógio do notebook adiantado conta como no ar (não há contrato para corrigir a diferença). */
export function executorNoAr(nome, ctx = CTX_PADRAO) {
  const b = lerJson(join(ctx.executores, `${nome}.json`))
  const idade = idadeDe(b?.em, ctx)
  return { noAr: idade !== null && idade < EXECUTOR_NO_AR_MS, idadeMs: idade }
}

/**
 * A sessão do projeto com executor está viva? (sinal de vida com `ponte: "de-pe"` e menos de 45 s) OU (pedido de lançamento
 * na fila com menos de 120 s). O segundo ramo cobre o intervalo entre enfileirar e a sessão subir.
 */
export function sessaoRemotaViva(chave, ctx = CTX_PADRAO) {
  const viva = lerJson(join(ctx.executores, 'vivas', `${chave}.json`))
  const idadeViva = idadeDe(viva?.em, ctx)
  if (viva?.ponte === 'de-pe' && idadeViva !== null && idadeViva < EXECUTOR_NO_AR_MS) return true
  const idadePedido = idadeDe(lerJson(join(ctx.executores, 'fila', `${chave}.json`))?.em, ctx)
  return idadePedido !== null && idadePedido < PEDIDO_NA_FILA_MS
}

/** Pedido de lançamento na fila do executor: temporário + rename (ele nunca lê meio escrito); o mais novo sobrescreve. */
export function enfileirarLancamento(ctx, { chave, apelido, slug, modelo, sessao }) {
  const fila = join(ctx.executores, 'fila')
  mkdirSync(fila, { recursive: true })
  const agora = ctx.agora()
  const pedido = {
    id: `vigia-${agora}-${Math.random().toString(36).slice(2, 8)}`,
    chave,
    apelido,
    // Marco 2: o contrato exige chave === (slug ? 'at-'+slug : 'arq-'+apelido); slug que não casa com a chave não vai.
    ...(slug && chave === `at-${slug}` ? { slug } : {}),
    modelo,
    sessao: sessao || '',
    em: new Date(agora).toISOString(),
    origem: 'vigia'
  }
  const tmp = join(fila, `.${chave}.json.tmp`)
  writeFileSync(tmp, `${JSON.stringify(pedido)}\n`, 'utf8')
  renameSync(tmp, join(fila, `${chave}.json`))
  return pedido
}

/**
 * A última sessão do SDK anunciada neste canal, lida do próprio fluxo de
 * eventos — que já é o registro, e por isso não vira campo novo em lugar
 * nenhum. Sem ela a retomada ainda acontece, só que sem o fio de raciocínio
 * anterior: a memória que importa é a pasta da atividade.
 */
export function ultimaSessao(jsonl) {
  let linhas
  try {
    linhas = readFileSync(jsonl, 'utf8').split('\n')
  } catch {
    return { sessao: '', modelo: '' }
  }
  for (let i = linhas.length - 1; i >= 0; i--) {
    // 25/10, sobras: bytes nulos da queda da VPS (332 linhas no `arq-rein.jsonl`) colados antes do evento o faziam sumir
    // do parse; sem eles a sessão a retomar ainda é achada. O que continuar sem ser JSON é pulado.
    const linha = linhas[i].replace(/\0/g, '')
    if (!linha.includes('"sessao"')) continue
    const evt = (() => {
      try {
        return JSON.parse(linha)
      } catch {
        return null
      }
    })()
    if (evt?.event === 'sessao' && evt.sessionId) {
      return { sessao: String(evt.sessionId), modelo: String(evt.modelo || '') }
    }
  }
  return { sessao: '', modelo: '' }
}

/**
 * A LIVENESS de uma sessão VIVA, pura (exportada para o teste): ela só está "parada" se a impressão digital não mudou
 * por `TIQUES_ATE_PARADA` tiques E ninguém espera o Jean.
 *
 * 25/10, sobras. Caso real (24/10): a atividade esperava o ok de merge do Jean — a Arquiteta de pé, em laço, esperando o
 * `.pergunta.json` ser respondido — e o vigia a marcou `situacao: parada` (12 tiques) e escreveu o aviso "está VIVA mas
 * não anda". Quem lê o log ou a tela entende "travou", quando quem não anda é o Jean. Com a pergunta no disco o estado é
 * `aguardando-jean` (o mesmo nome do ramo da sessão morta, mais abaixo), o contador de parada fica em zero — a espera é
 * dele, e depois da resposta o relógio recomeça — e nenhum aviso de parada sai.
 */
export function livenessDaSessaoViva(anterior, impressaoAgora, esperandoJean) {
  if (esperandoJean) return { esperandoJean: true, tiquesParada: 0, avisouParada: false, avisar: false }
  const parada = anterior.impressao === impressaoAgora
  const tiquesParada = parada ? (anterior.tiquesParada || 0) + 1 : 0
  const avisouParada = parada ? anterior.avisouParada === true : false
  return { esperandoJean: false, tiquesParada, avisouParada, avisar: tiquesParada >= TIQUES_ATE_PARADA && !avisouParada }
}

/**
 * A idade, em minutos, da ATIVIDADE em curso (pura, exportada para o teste) — nunca a do arquivo de sessão do canal.
 * `criadaEm` (ISO, gravado ao abrir a atividade) manda; sem ele, o nascimento da pasta; sem nenhum dos dois, `null`
 * (o aviso imprime "?" em vez de um número inventado).
 */
export function idadeDaAtividadeMin(a, agoraMs, birthDaPastaMs) {
  const criada = Date.parse(a?.criadaEm ?? '')
  const inicio = Number.isFinite(criada) ? criada : Number.isFinite(birthDaPastaMs) && birthDaPastaMs > 0 ? birthDaPastaMs : null
  if (inicio === null) return null
  return Math.max(0, Math.round((agoraMs - inicio) / 60000))
}

/** O que conta como PROGRESSO: o estado da atividade e o de cada fase. Igual = nada andou. */
function impressao(a) {
  const fases = (a.fases || []).map((f) => `${f.numero}:${f.estado}:${f.tentativa}`).join(',')
  return `${a.estado}|${fases}`
}

/**
 * Chave da sessão DESTA atividade (marco 2): projeto com executor tem uma sessão por atividade (`at-<slug>`); sem executor
 * segue `arq-<apelido>`. Um ponto só: dali em diante tudo recebe `chave`, e duas atividades do mesmo projeto não se tocam.
 */
function chaveArquiteta(apelido, slug, executor) {
  return chaveDe(apelido, slug, executor)
}

/**
 * Relança a arquiteta na mesma atividade.
 *
 * **Reusa o `pedido.json` que já está lá** e troca só o texto: é ele que
 * carrega a pasta do projeto e o `home`, que existem no registro de projetos do
 * Windows e em nenhum lugar da VPS (§0.6.3 — o registro de projetos não
 * migrou). Sem ele o vigia não tem como saber onde o projeto mora, e falhar
 * dizendo isso é melhor que adivinhar.
 */
/**
 * O modelo da retomada, pela MESMA tabela por estado da ponte (G.29, `modeloDoPapel` em src/main/agentes/papeis.ts): quem
 * entende o pedido, planeja e fecha (SPEC, plano, revisão, merge) roda em Opus; quem executa e prova (`executando`, `qa`)
 * roda em Sonnet. A triagem é a exceção que o estado sozinho não mostra: a atividade está em `executando` mas quem tem a bola é
 * a Arquiteta, em Opus — por isso `triagemAberta` (o `triagem.json` sem `resposta`). O argumento só importa para a PO e a
 * Arquiteta (a ponte escolhe o do techlead e da QA sozinha), mas passar o certo evita que uma Arquiteta relançada nasça em
 * Sonnet. Estado que a tabela não conhece (arquivo de versão futura) mantém o modelo em que a sessão estava.
 */
export function modeloDaRetomada(estado, ultimo, { triagemAberta = false } = {}) {
  if (['spec', 'plano', 'aguardando-ok', 'registrada', 'recebida', 'revisao', 'aguardando-merge'].includes(estado)) return 'claude-opus-5-5'
  if (estado === 'executando' && triagemAberta) return 'claude-opus-5-5'
  if (estado === 'executando' || estado === 'qa') return 'claude-sonnet-5-5'
  return ultimo || 'claude-sonnet-5-5'
}

/** `triagem.json` existe e ainda não tem `resposta`: a bola está com a Arquiteta da triagem, não com o techlead. */
export function triagemEstaAberta(pasta) {
  const t = lerJson(join(pasta, 'triagem.json'))
  return !!t && !t.resposta
}

/**
 * O texto que o vigia manda na retomada, pelo PAPEL que está com a bola (G.29): o relançamento cai no agente do estado
 * (a ponte o escolhe do disco), então a instrução tem de falar com ele — dizer ao techlead para "fechar com
 * concluir_atividade" seria mandá-lo usar uma ferramenta que ele não tem. Em `executando` com triagem aberta quem
 * acorda é a Arquiteta, para responder a triagem. Atividade LEGADA (sem `comPo` nem `agente`: a de antes do G.29, conduzida
 * só pela Arquiteta) e os demais estados ficam com o texto de sempre. Pura (exportada para o teste).
 */
export function textoDaRetomada(a, tentativa) {
  const abertura =
    `Retomada automática pelo vigia (docs/G8-MIKOSHI-SERVIDOR.md §8.7): a sessão que conduzia ` +
    `esta atividade não está mais de pé, e ninguém a retomou — turno que acabou, processo que ` +
    `caiu ou a VPS que reiniciou. Esta é a tentativa ${tentativa} de ${TETO_TENTATIVAS}.\n\n` +
    `A atividade "${a.titulo}" (\`${a.slug}\`) está no estado "${a.estado}", em ${a.pasta}.\n\n`
  const legada = a.comPo === undefined && a.agente === undefined
  const memoria = 'Sua memória é a pasta da atividade: leia o que está lá antes de agir. '
  if (!legada) {
    if (a.estado === 'executando') {
      if (triagemEstaAberta(a.pasta)) {
        return abertura + memoria + 'O techlead pediu uma triagem e espera: leia `triagem.json` e responda com `responder_triagem`.'
      }
      return abertura + memoria + 'Você é o techlead: veja em `estado_da_atividade` qual fase está em curso ou é a próxima e siga o laço de fase de onde parou. Não refaça fase que já está ok.'
    }
    if (a.estado === 'qa') {
      return abertura + memoria + 'Você é a QA: retome a prova dos critérios da SPEC de onde parou (`spec.json`, `plano.json`; as provas já feitas estão em `provas/qa/`) e termine com `entregar_veredito_qa`.'
    }
    if (a.estado === 'revisao' || a.estado === 'aguardando-merge') {
      return abertura + memoria + 'Você é a Arquiteta, no fechamento: continue o review final, a consolidação, a documentação e o gate do merge de onde parou, e feche a atividade com `concluir_atividade`. Se falta uma decisão do Jean, peça com `perguntar_ao_jean`.'
    }
  }
  return (
    abertura +
    `Sua memória é a pasta da atividade: leia o que está lá antes de agir, entenda em que ponto ` +
    `do ciclo você parou e continue de onde parou. Se o que falta é uma decisão do Jean, peça ` +
    `com perguntar_ao_jean (ou aprovar_spec / aprovar_plano, se for o ok da SPEC ou do plano) — a chamada espera por ` +
    `arquivo e sobrevive a você não estar rodando. Se a atividade já terminou o que tinha para ` +
    `fazer, feche-a com concluir_atividade em vez de deixá-la parada aqui.`
  )
}

/**
 * O LANÇADOR de uma sessão da arquiteta no tmux — a única fiação que sobe a ponte fora da web, compartilhada pelo vigia
 * (`retomar`, abaixo) e por `npm run teste -- iniciar/etapa` (`scripts/teste-regua.mjs`, G30 §3 e §7: a rodada de teste é
 * lançada "como o vigia lança"). Extraída de `retomar` em 28/10 para o modo teste não inventar um segundo lançador que
 * divergisse deste nos sentinelas.
 *
 * `pedido`: quando vem, é gravado em `<chave>.pedido.json` (o MESMO formato que a web grava: `cmd`, `pedidoBase64`,
 * `projeto`, `home`, e no modo teste `teste`); sem ele vale o que já está lá — e sem nada lá não há como saber onde o projeto
 * mora. Limpa os sentinelas que envenenariam a sessão nova (`interromper`, `resposta.json`, `recado.json`, `jsonl.visto` —
 * ver os porquês em `retomar`) e NUNCA o `.aviso.json` (o outbox) nem o `.jsonl` (a história, aberta em append pelo
 * `rodar-arquiteta.sh`). `tmux` é injetável: o teste seco e o PC sem tmux só gravam e devolvem o comando.
 */
/** O `.recado.json` é o pedido de cancelamento da web/MCP (a frase fixa de `fraseDoCancelamento`, servidor/recado.ts da mikoshi-web)? */
export function ehPedidoDeCancelamentoNoArquivo(arquivo) {
  try {
    return /^O Jean pediu para cancelar esta atividade\b/.test(String(JSON.parse(readFileSync(arquivo, 'utf8'))?.texto ?? '').trim())
  } catch {
    return false
  }
}

export function lancarSessao(
  chave,
  {
    modelo,
    sessao = '',
    pedido = null,
    tmux = (args) => execFileSync('tmux', args, { stdio: 'ignore' }),
    ctx = CTX_PADRAO,
    enfileirar = null
  } = {}
) {
  const SESSOES = ctx.sessoes
  const BASE = ctx.base
  const pedidoArq = join(SESSOES, `${chave}.pedido.json`)
  const argumentos = ['new-session', '-d', '-s', `mikoshi-${chave}`, `${BASE}/rodar-arquiteta.sh ${chave} '${modelo}' '${sessao}'`]
  const comando = `tmux ${argumentos.slice(0, -1).join(' ')} "${argumentos.at(-1)}"`
  try {
    mkdirSync(SESSOES, { recursive: true })
    if (pedido) writeFileSync(pedidoArq, `${JSON.stringify(pedido)}\n`, 'utf8')
    else if (!existsSync(pedidoArq)) return { ok: false, motivo: `sem ${chave}.pedido.json — não sei onde o projeto mora` }
    for (const sufixo of ['interromper', 'resposta.json', 'recado.json', 'jsonl.visto']) {
      const arq = join(SESSOES, `${chave}.${sufixo}`)
      // 08/12 (Reforma, verificação no teste04): o pedido de cancelamento não é sobre o que a sessão morta fazia, é sobre a atividade.
      // Apagado aqui, ele sumiu às 14:50 sem ninguém o ler, e a atividade rodou mais duas rodadas de QA antes de a Arquiteta cancelar
      // pelo que leu nos cartões. Ele fica para a sessão nova, que passa a vez à Arquiteta (ponte-arquiteta.mjs, `pernaDoCancelamento`).
      if (sufixo === 'recado.json' && ehPedidoDeCancelamentoNoArquivo(arq)) continue
      rmSync(arq, { force: true })
    }
    // Projeto com executor: o pedido e os sentinelas são os mesmos de sempre, só o último passo muda — em vez de subir o tmux
    // aqui, entra na fila que o executor lê. O tmux nunca é chamado.
    if (enfileirar) enfileirar()
    else tmux(argumentos)
    return { ok: true, sessao, modelo, comando, pedido: pedidoArq }
  } catch (err) {
    return { ok: false, motivo: String(err?.message || err), comando, pedido: pedidoArq }
  }
}

function retomar(chave, a, tentativa, ctx = CTX_PADRAO, executor = null) {
  const SESSOES = ctx.sessoes
  const pedidoArq = join(SESSOES, `${chave}.pedido.json`)
  const anterior = lerJson(pedidoArq)
  if (!anterior || !anterior.projeto || !anterior.home) {
    return { ok: false, motivo: `sem ${chave}.pedido.json utilizável — não sei onde o projeto mora` }
  }

  const { sessao, modelo: ultimo } = ultimaSessao(join(SESSOES, `${chave}.jsonl`))
  // O modelo vem do ESTADO da atividade, não da última sessão (23/10): antes do ok do plano a condução é Opus; o
  // modelo pós-gate da atividade anterior fazia a SPEC da seguinte nascer em Sonnet.
  const modelo = modeloDaRetomada(a.estado, ultimo, { triagemAberta: a.estado === 'executando' && triagemEstaAberta(a.pasta) })
  const texto = textoDaRetomada(a, tentativa)

  const pedido = {
    ...anterior,
    pedidoBase64: Buffer.from(texto, 'utf8').toString('base64')
  }
  // A resposta prévia é de uma pergunta que já foi respondida noutra vida da
  // sessão; arrastá-la para uma retomada faria a arquiteta receber resposta de
  // pergunta que ela não fez.
  delete pedido.respostaPrevia

  // O sentinela de interrupção e a resposta velha envenenariam a sessão nova.
  // O `.visto` sai porque ele significa "este desfecho já foi mostrado ao
  // Jean" — com sessão nova escrevendo no mesmo arquivo, deixá-lo faria a
  // Mikoshi ignorar tudo o que vier agora.
  // O `.recado.json` entra na limpeza pelo mesmo motivo da resposta velha: um
  // recado escrito para a sessão que morreu ("pare com essa abordagem")
  // chegaria à sessão nova como se fosse sobre o que ela está fazendo agora.
  // O `.aviso.json` NÃO entra: ele é o outbox, e some só quando for entregue.
  // Sem truncar o `.jsonl`: ele é a história desta atividade, e o
  // `rodar-arquiteta.sh` já abre em modo append. Tudo isso mora em `lancarSessao`.
  const r = lancarSessao(chave, {
    modelo,
    sessao,
    pedido,
    ctx,
    ...(executor
      ? {
          enfileirar: () =>
            enfileirarLancamento(ctx, { chave, apelido: a.apelido, slug: a.slug, modelo, sessao })
        }
      : {}),
    ...(ctx.tmux ? { tmux: ctx.tmux } : {})
  })
  return r.ok ? { ok: true, sessao, modelo } : { ok: false, motivo: r.motivo }
}

/**
 * Desistir é PERGUNTAR, não anotar num canto. O `.pergunta.json` é o canal que
 * a Mikoshi já lê ao abrir (`perguntaPendente`) e que, ao ser respondido,
 * relança a sessão — então o que o Jean responder aqui volta para a arquiteta
 * pelo mesmo caminho de sempre.
 */
function desistir(chave, a, tentativas, SESSOES = CTX_PADRAO.sessoes) {
  const perguntaArq = join(SESSOES, `${chave}.pergunta.json`)
  const texto =
    `Retomei a atividade "${a.titulo}" (\`${a.slug}\`, estado "${a.estado}") ${tentativas} vezes ` +
    `e nada mudou: nem o estado dela, nem o de nenhuma fase. Parei de retomar para não ficar ` +
    `gastando sessão à toa.\n\n` +
    `A pasta está em ${a.pasta}, e o que aconteceu em cada tentativa está no fluxo de eventos ` +
    `(~/mikoshi-ponte/sessoes/${chave}.jsonl) e no erro (${chave}.err).\n\n` +
    `O que você quer fazer? Responder aqui relança a arquiteta com o que você disser.`
  try {
    rmSync(join(SESSOES, `${chave}.resposta.json`), { force: true })
    writeFileSync(
      perguntaArq,
      JSON.stringify(
        { id: `vigia-${Date.now()}`, tipo: 'pergunta', texto, em: new Date().toISOString() },
        null,
        2
      ),
      'utf8'
    )
    return true
  } catch {
    return false
  }
}

/**
 * A sessão está VIVA e não anda (item 5) — avisa, e só.
 *
 * Escreve no MESMO `<chave>.aviso.json` que a arquiteta usa ao concluir (item
 * 2), pelo mesmo motivo que `desistir` reusa o `.pergunta.json`: esse é o único
 * caminho que já existe dos dois lados, e um segundo caminho para "o Jean
 * precisa saber disto" é onde a divergência nasce.
 *
 * **Nunca mata a sessão.** Isso é regra, não preferência: matar é decisão do
 * Jean, avisar não precisa ser. Um teto de tempo que interrompe sozinho pararia
 * o trabalho, e o problema aqui não é o trabalho — é a falta de notícia.
 *
 * Não sobrescreve aviso que ainda não foi entregue: o arquivo é o outbox, e
 * escrever por cima de uma conclusão ainda não lida seria perder a notícia mais
 * importante das duas.
 */
function avisarParada(chave, a, tiques, pulso, SESSOES = CTX_PADRAO.sessoes) {
  const arq = join(SESSOES, `${chave}.aviso.json`)
  if (existsSync(arq)) return false
  const minutos = tiques * MINUTOS_POR_TIQUE
  const onde = pulso.fase
    ? `na fase ${pulso.fase}`
    : `com ${pulso.fasesOk}/${pulso.fasesTotal} fases feitas`
  const texto =
    `A atividade "${a.titulo}" (\`${a.slug}\`) está VIVA mas não anda há ~${minutos} minutos: ` +
    `nem o estado dela mudou, nem o de nenhuma fase, em ${tiques} tiques seguidos do vigia.\n\n` +
    `Está ${onde}, no estado "${a.estado}", viva há ${pulso.idadeMin ?? '?'} min, e já custou ` +
    `US$ ${(pulso.custoUsd ?? 0).toFixed(2)}.\n\n` +
    `Não interrompi nada — a sessão continua de pé, e pode ser só uma fase longa. ` +
    `Cortar é decisão sua: se quiser parar, diga na tela da atividade. A pasta está em ${a.pasta} e a história em ` +
    `~/mikoshi-ponte/sessoes/${chave}.jsonl.`
  try {
    writeFileSync(
      arq,
      JSON.stringify(
        {
          id: `vigia-${Date.now()}`,
          tipo: 'parada',
          em: new Date().toISOString(),
          atividade: { titulo: a.titulo, slug: a.slug },
          texto
        },
        null,
        2
      ),
      'utf8'
    )
    return true
  } catch {
    return false
  }
}

/**
 * O executor do projeto está fora do ar há tempo demais: o dono precisa saber que a atividade não anda por falta de máquina,
 * não por defeito dela. Mesmo outbox e mesmo `tipo` do aviso de parada (a web já entrega esse formato), e pelo mesmo motivo
 * não sobrescreve aviso ainda não entregue. Não cancela nada nem vira pergunta: não há decisão a tomar, só ligar o notebook.
 */
function avisarExecutorFora(chave, a, executor, foraMs, ctx) {
  const arq = join(ctx.sessoes, `${chave}.aviso.json`)
  if (existsSync(arq)) return false
  const minutos = Math.round(foraMs / 60000)
  const texto =
    `A atividade "${a.titulo}" (\`${a.slug}\`) está sem quem a conduza: o executor "${executor}", a máquina onde a sessão ` +
    `deste projeto roda, está fora do ar há ~${minutos} minutos (sem batimento).\n\n` +
    `Não retomei nada e não gastei tentativa: a atividade continua no estado "${a.estado}", em ${a.pasta}. ` +
    `Quando o executor voltar, o vigia a retoma sozinho no tique seguinte.`
  try {
    writeFileSync(
      arq,
      JSON.stringify(
        {
          id: `vigia-${ctx.agora()}`,
          tipo: 'parada',
          em: new Date(ctx.agora()).toISOString(),
          atividade: { titulo: a.titulo, slug: a.slug },
          texto
        },
        null,
        2
      ),
      'utf8'
    )
    return true
  } catch {
    return false
  }
}

/**
 * `opcoes` é só para o teste seco: `home` (a raiz), `agora` (o relógio), `projetosJson`, `tmuxVivo`, `tmux`, `exec` (do
 * `sessoesVivas`) e `anotar`. O cron chama `main()` sem nada.
 */
export function main(opcoes = {}) {
  const ctx = {
    ...contextoDe(opcoes.home ?? HOME, { agora: opcoes.agora, projetosJson: opcoes.projetosJson }),
    ...(opcoes.tmux ? { tmux: opcoes.tmux } : {})
  }
  const { sessoes: SESSOES, atividades: ATIVIDADES, estado: ESTADO } = ctx
  const vivaNoTmux = opcoes.tmuxVivo ?? tmuxVivo
  const anotar = opcoes.anotar ?? anotarNoLog
  let pastas
  try {
    pastas = readdirSync(ATIVIDADES, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  } catch {
    return // sem `~/atividades/` não há o que vigiar — é o estado normal de uma VPS nova
  }

  const estado = lerJson(ESTADO) || {}
  const novoEstado = {}
  let vagas = TETO_SESSOES - sessoesVivas(opcoes.exec)

  // Ordem por quem esta parada ha MAIS tempo, e nao alfabetica: com teto, a
  // ordem deixou de ser detalhe — ela decide quem anda e quem espera, e a
  // alfabetica faria uma atividade de nome "z" nunca sair do lugar.
  const porAntiguidade = pastas
    .map((nome) => {
      let mtime = 0
      try {
        mtime = statSync(join(ATIVIDADES, nome, 'atividade.json')).mtimeMs
      } catch {
        mtime = 0
      }
      return { nome, mtime }
    })
    .sort((x, y) => x.mtime - y.mtime)
    .map((x) => x.nome)

  for (const nome of porAntiguidade) {
    const pasta = join(ATIVIDADES, nome)
    const arquivo = join(pasta, 'atividade.json')
    const a = lerJson(arquivo)
    if (!a || !a.apelido) continue
    // `registrada` é trabalho que ainda não começou (§8.5) e as duas últimas já
    // acabaram: ninguém deveria estar conduzindo nenhuma das três. G.29: `plano`, `qa`, `revisao` e `aguardando-merge`
    // NÃO estão nesta lista de propósito — são estados vivos (a bola está com a Arquiteta, a QA, a Arquiteta do fechamento) e
    // o vigia os retoma como retoma `executando`; a ponte escolhe o papel pelo estado, então o relançamento cai no agente certo.
    if (['registrada', 'concluida', 'cancelada'].includes(a.estado)) continue
    a.pasta = pasta
    // O nome da pasta é o slug da atividade; `atividade.json` antigo pode não trazer o campo.
    if (!a.slug) a.slug = nome

    // O executor EFETIVO da atividade, não o do projeto: no projeto com executor, a atividade da pista `vps` roda na VPS como num
    // projeto sem executor (tmux `mikoshi-arq-<apelido>`, relançada pelo tmux, conta no teto de sessões, nunca vai à fila do executor
    // nem gera o aviso de "executor fora do ar"). Sem `pista` (ou com outro valor) vale a pista `instancia`, o de sempre.
    const executor = executorEfetivo(executorDoProjeto(a.apelido, ctx), a.pista)
    const chave = chaveArquiteta(a.apelido, a.slug, executor)
    const anterior = estado[nome] || { tentativas: 0, impressao: '' }

    /**
     * ASSUMIDA (G.13 §12, docs/G13-PALCO-NO-USO-REAL.md §12) — o Jean
     * pausou esta arquiteta pela Mikoshi e está no terminal embutido, na
     * MESMA sessão. `TrabalhoService.assumir` já pausa ANTES de escrever
     * este marcador, então a tmux desta chave normalmente já está morta
     * quando ele aparece — sem esta checagem, o próximo tique trataria
     * isso como "parada" e chamaria `retomar()`, subindo uma SEGUNDA
     * arquiteta para dirigir a mesma sessão que o Jean está usando à mão
     * (a regra do §12: "dois processos nunca dirigem a mesma sessão ao
     * mesmo tempo"). `devolver` apaga o arquivo antes de relançar, então o
     * vigia só volta a agir depois que o Jean sai de verdade.
     */
    if (existsSync(join(SESSOES, `${chave}.assumida`))) {
      novoEstado[nome] = { ...anterior, impressao: impressao(a), em: new Date().toISOString() }
      anotar({ atividade: nome, estado: a.estado, situacao: 'assumida' })
      continue
    }

    if (executor ? sessaoRemotaViva(chave, ctx) : vivaNoTmux(`mikoshi-${chave}`)) {
      /**
       * O PULSO (2026-09-04, decisao do Jean).
       *
       * O vigia so escrevia quando AGIA. Sessao viva e trabalhando ficava
       * invisivel: no primeiro aceite do laboratorio ela rodou meia hora sem
       * nada aparecer, e a duvida do Jean nao era "esta cara demais" nem
       * "demorou demais" — era **"esta acontecendo alguma coisa?"**.
       *
       * Teto de custo ou de tempo seria a resposta errada para isso: ele PARA o
       * trabalho, e o problema nao e o trabalho, e a falta de noticia. Entao o
       * vigia passa a bater um pulso a cada tique: idade da sessao, em que fase
       * esta, quanto ja custou. Nao interrompe nada, nao decide nada.
       *
       * Vai para os DOIS lugares, pelo mesmo motivo do canal de pergunta: o
       * `vigia.log`, que sobra quando ninguem esta olhando, e o JSONL da
       * sessao, que a Mikoshi ja segue por `tail -F` e leva ao espelho na hora.
       */
      const fases = a.fases || []
      const feitas = fases.filter((f) => f.estado === 'ok').length
      const emCurso = fases.find((f) => f.estado === 'em-curso')
      // 25/10, primeira prova de tela da REIN: o pulso dizia `idadeMin: 10637` (~7 dias) numa atividade aberta havia
      // minutos — a idade vinha do `birthtime` do jsonl do CANAL (`arq-rein.jsonl`), que atravessa todas as atividades
      // do apelido. A idade que o pulso e o aviso de parada querem é a da ATIVIDADE em curso.
      let birthDaPasta = null
      try {
        birthDaPasta = statSync(a.pasta).birthtimeMs
      } catch {
        birthDaPasta = null
      }
      const idadeMin = idadeDaAtividadeMin(a, ctx.agora(), birthDaPasta)
      // A DERIVA DO PLANO (2026-09-04) — o plano aprovado versus o executado.
      //
      // Cinco das nove fases do aceite do laboratório nasceram DEPOIS do gate,
      // e nada disso chegava ao Jean: ele aprova um plano de 3 fases e a
      // atividade fecha com 7 sem ninguém dizer. Não é gate novo (o item 4 do
      // contrato manda acrescentar quando o teste revela trabalho, e está
      // certo) — é o número aparecendo enquanto ainda dá para intervir.
      //
      // Sai do `atividade.json`, que o vigia já tem em mãos: `acrescentadaEm`
      // marca a fase que nasceu depois do plano, e `tentativa - 1` é o
      // retrabalho, porque `marcarFase('falhou')` devolve a fase a "pendente" e
      // sobe a tentativa — a falha não fica gravada em lugar nenhum além disso.
      const acrescentadas = fases.filter((f) => f.acrescentadaEm).length
      const retrabalho = fases.reduce((s, f) => s + Math.max(0, (f.tentativa || 1) - 1), 0)
      // 25/10, sobras: sessão VIVA com a pergunta no disco está esperando o Jean (o ok de merge, por exemplo), não parada.
      const esperandoJean = existsSync(join(SESSOES, `${chave}.pergunta.json`))
      const pulso = {
        event: 'pulso',
        em: new Date().toISOString(),
        atividade: a.titulo,
        estado: a.estado,
        fase: emCurso ? `${emCurso.numero} — ${emCurso.nome}` : null,
        fasesOk: feitas,
        fasesTotal: fases.length,
        acrescentadas,
        retrabalho,
        ...(esperandoJean ? { aguardandoJean: true } : {}),
        // G.25 §11 (rodada 4e, achado 2): `custoFasesUsd` é o nome certo
        // agora (`custoTotalUsd` deixou de ser o custo das fases — só fica
        // preenchido de verdade em `concluir()`/`cancelar()`, que uma
        // atividade EM CURSO, o caso que o vigia lê, nunca alcança). Cai
        // para o `custoTotalUsd` velho quando o arquivo é de antes desta
        // rodada e ainda não tem `custoFasesUsd` — mesma migração de
        // `atividades.ts#lerEstado`.
        custoUsd: Number((typeof a.custoFasesUsd === 'number' ? a.custoFasesUsd : a.custoTotalUsd || 0).toFixed(2)),
        idadeMin
      }
      try {
        appendFileSync(join(SESSOES, `${chave}.jsonl`), `${JSON.stringify(pulso)}
`, 'utf8')
      } catch {
        // Sem o evento o pulso ainda vai para o log: degradar e melhor que parar.
      }
      /**
       * A LIVENESS (item 5, 2026-09-05) — e por que ela mora aqui, ao lado do
       * pulso e não noutro lugar.
       *
       * A impressão digital já existia e já era comparada entre tiques; só que
       * para a sessão VIVA ela era jogada fora e recomeçada do zero a cada
       * tique, porque até aqui a única pergunta era "vale a pena retomar de
       * novo?". Agora ela responde a segunda pergunta: **está andando?**
       *
       * O aviso sai UMA VEZ enquanto a impressão não mudar. Repetir a cada
       * tique transformaria o alarme em ruído — que é exatamente o defeito que
       * o pulso já tem e que este item existe para não repetir.
       */
      const agoraViva = impressao(a)
      const liveness = livenessDaSessaoViva(anterior, agoraViva, esperandoJean)
      const { tiquesParada } = liveness
      let avisouParada = liveness.avisouParada
      if (liveness.avisar) {
        avisouParada = avisarParada(chave, a, tiquesParada, pulso, SESSOES)
        anotar({ atividade: nome, situacao: 'parada', tiques: tiquesParada, avisou: avisouParada })
      }
      anotar({ atividade: nome, situacao: esperandoJean ? 'aguardando-jean' : 'viva', ...(esperandoJean ? { sessao: 'viva' } : {}), ...pulso, event: undefined })
      novoEstado[nome] = {
        tentativas: 0,
        impressao: agoraViva,
        tiquesParada,
        avisouParada,
        em: new Date().toISOString()
      }
      continue
    }
    if (existsSync(join(SESSOES, `${chave}.pergunta.json`))) {
      // Esperando o Jean não é estar parada — e o contador fica como está, para
      // que uma retomada que já falhou duas vezes não recomece do zero só
      // porque houve uma pergunta no meio.
      novoEstado[nome] = { ...anterior, impressao: impressao(a), em: new Date().toISOString() }
      anotar({ atividade: nome, estado: a.estado, situacao: 'aguardando-jean' })
      continue
    }
    try {
      if (ctx.agora() - statSync(arquivo).mtimeMs < CARENCIA_MS) {
        novoEstado[nome] = anterior
        continue
      }
    } catch {
      // sem mtime, segue: o pior caso é agir um tique cedo demais
    }

    const agora = impressao(a)

    /**
     * EXECUTOR FORA DO AR (projeto com executor): sem máquina para subir a sessão, retomar seria gravar o pedido e esperar à
     * toa. Fica antes do teto de tentativas de propósito, como a fila: não gasta tentativa nem vira "desisti" por falta de
     * notebook. O que o vigia faz é anotar (a cada tique, como `na-fila`) e, passada meia hora, avisar o dono UMA vez; o
     * `foraDesde` e o `avisouForaDoAr` moram no estado do vigia e somem sozinhos quando a atividade volta a ser retomada.
     */
    if (executor) {
      const { noAr, idadeMs } = executorNoAr(executor, ctx)
      if (!noAr) {
        const foraDesde = Number.isFinite(Date.parse(anterior.foraDesde ?? ''))
          ? anterior.foraDesde
          : new Date(ctx.agora()).toISOString()
        const foraMs = ctx.agora() - Date.parse(foraDesde)
        let avisou = anterior.avisouForaDoAr === true
        if (!avisou && foraMs >= EXECUTOR_FORA_AVISA_MS) {
          avisou = avisarExecutorFora(chave, a, executor, foraMs, ctx)
        }
        anotar({
          atividade: nome,
          estado: a.estado,
          situacao: 'executor-fora-do-ar',
          executor,
          foraHaMin: Math.round(foraMs / 60000),
          semBatimentoHaMin: idadeMs === null ? null : Math.round(idadeMs / 60000),
          avisou
        })
        novoEstado[nome] = {
          ...anterior,
          impressao: agora,
          foraDesde,
          avisouForaDoAr: avisou,
          em: new Date(ctx.agora()).toISOString()
        }
        continue
      }
    }
    // Andou desde a última retomada? Então aquelas tentativas serviram, e a
    // contagem recomeça — o teto é para retomada ESTÉRIL, não para atividade
    // longa que anda devagar.
    const tentativas = agora === anterior.impressao ? anterior.tentativas : 0

    // A FILA (8.7b): o que nao cabe no teto espera o proximo tique. Fica ANTES
    // do teto de tentativas de proposito — nao gastar a tentativa de uma
    // atividade so porque a maquina estava cheia.
    // Sessão remota não gasta a VPS: o teto e a fila são só de tmux local.
    if (!executor && vagas <= 0) {
      novoEstado[nome] = { ...anterior, impressao: agora, em: new Date().toISOString() }
      anotar({ atividade: nome, estado: a.estado, situacao: 'na-fila', motivo: 'teto de sessoes' })
      continue
    }

    if (tentativas >= TETO_TENTATIVAS) {
      const perguntou = desistir(chave, a, tentativas, SESSOES)
      anotar({ atividade: nome, estado: a.estado, situacao: 'desisti', tentativas, perguntou })
      novoEstado[nome] = { ...anterior, impressao: agora, em: new Date().toISOString() }
      continue
    }

    const r = retomar(chave, a, tentativas + 1, ctx, executor)
    if (r.ok && !executor) vagas -= 1
    anotar({
      atividade: nome,
      estado: a.estado,
      situacao: r.ok ? 'retomada' : 'falhei-ao-retomar',
      ...(executor ? { executor } : {}),
      tentativa: tentativas + 1,
      ...(r.ok ? { sessao: r.sessao || '(nova)' } : { motivo: r.motivo })
    })
    novoEstado[nome] = {
      tentativas: tentativas + 1,
      impressao: agora,
      em: new Date().toISOString()
    }
  }

  // Só o que ainda existe: atividade arquivada leva o contador dela junto.
  try {
    writeFileSync(ESTADO, JSON.stringify(novoEstado, null, 2), 'utf8')
  } catch {
    // Sem o contador o vigia recomeça a contar; não vale derrubar o tique por isso.
  }
}

// `MIKOSHI_VIGIA_SEM_MAIN=1` só existe para o teste importar as funções puras sem varrer `~/atividades/`; o cron nunca o define.
if (!process.env.MIKOSHI_VIGIA_SEM_MAIN) {
  main()
  await fecharVpnsOrfas()
  await religarVpnsDasAtividades()
}

/**
 * 13/12 (decisão do Jean): no projeto que liga a VPN quando a atividade abre (`ligarNaAtividade`, tela Rede), a VPN que caiu no meio
 * da atividade volta neste tique. Roda depois do `fecharVpnsOrfas`, e os dois não se cruzam: um só derruba sem atividade viva, o outro
 * só religa com ela. Desligada à mão pelo Jean, fica fora (ambiente.mjs, `desligadaAMao`). Falhar aqui nunca derruba o vigia.
 */
async function religarVpnsDasAtividades() {
  try {
    const { religarVpnsDeAtividade } = await import(new URL('./ambiente.mjs', import.meta.url).href)
    if (typeof religarVpnsDeAtividade !== 'function') return
    for (const f of await religarVpnsDeAtividade()) anotar({ vpn: f.apelido, atividade: f.slug, situacao: f.ok ? 'vpn-religada-pela-atividade' : 'vpn-nao-religou', saida: f.saida })
  } catch (e) {
    anotar({ situacao: 'vpn-religar-falhou', motivo: String(e?.message ?? e) })
  }
}

/**
 * VPN DA ATIVIDADE (decisão do Jean, 09/11): a VPN openvpn3 que uma atividade ligou fica de pé sem timer e cai no fim da
 * atividade. O fechamento já a derruba; este tique é a garantia para o fim que não passou por ele (ponte que caiu,
 * cancelamento pela web). Falhar aqui nunca derruba o vigia. Desde 06/12 vale também para a snx-rs da DKT.
 */
async function fecharVpnsOrfas() {
  try {
    const { fecharVpnsSemAtividade } = await import(new URL('./ambiente.mjs', import.meta.url).href)
    for (const f of await fecharVpnsSemAtividade()) anotar({ vpn: f.apelido, situacao: f.ok ? 'vpn-derrubada-sem-atividade' : 'vpn-nao-derrubou', saida: f.saida })
  } catch (e) {
    anotar({ situacao: 'vpn-orfa-falhou', motivo: String(e?.message ?? e) })
  }
}
