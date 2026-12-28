// As ferramentas do servidor MCP da Mikoshi que GRAVAM (o protocolo está em mcp-da-mikoshi.mjs; as de leitura, em
// mcp-leitura.mjs).
//
// Decisão do Jean (29/11/2026): o que ele responde pela conversa no Claude Code é gravado EM NOME DELE, marcado como
// vindo de lá (`via: claude-code`), e cada gravação passa antes pelo cartão de permissão do cliente, que mostra o
// texto exato. Disso saem as regras deste arquivo:
// - O cartão de permissão É o ok dele. Estas ferramentas nunca entram em lista de permissão automática
//   (`mcp__mikoshi__Responder_PO` liberada sem cartão tira a única conferência que existe), e por isso se anunciam
//   ao cliente como ferramentas que gravam.
// - A autoria `jean` não é enfeite: a PO só aceita como resposta do dono, e como o "sim" de uma divisão, um
//   comentário `por: jean` (po-das-tasks.mjs). Gravado como `chat`, nada destrava e ele teria de responder na web.
// - O que o assistente escreve por conta própria vai como `chat`, nunca como `jean`: autoria não se forja.
// - Toda gravação passa pelo módulo das tasks (trava, validação, histórico) e refaz o índice como a CLI dele faz.
//   Nada aqui escreve arquivo por conta própria.
// - O ok de SPEC, plano, merge e conclusão e a resposta a uma pergunta de agente têm uma ferramenta por ação (Aprovar_*, Devolver_*,
//   Responder_Pergunta), todas pelo cartão de permissão; o cartão do PROJETO sem atividade segue só na web.
//
// Decisão do Jean (02/12/2026, feita em 05/12): a conversa ABRE a atividade. Ele pede ("gere a SPEC"), a sessão escreve o
// PEDIDO da atividade e chama `Iniciar_Atividade`; o cartão de permissão do Claude é o botão "Iniciar atividade" dele.
// Quem escreve a SPEC é a PO de dentro da atividade: a conversa não escreve SPEC e o `/exec-spec` saiu de uso.
// - A abertura NÃO é feita aqui: a ferramenta chama a rota da web (`POST /api/projetos/<apelido>/atividades`), a mesma
//   do botão "Nova atividade", para valer tudo o que ela confere (Arquiteta ocupada, onboarding, tamanho) num lugar só.
// - A web só aceita escrita de quem o Jean liberou. A conversa tem a chave dela em `~/acessos/_web/chave-do-claude-code`,
//   gerada e liberada por ele no terminal (`mikoshi-web/servidor/chave.ts conversa`, com "sim" digitado). O arquivo fica no
//   cofre que o envelope dos agentes da atividade recusa tocar: agente de atividade não abre atividade nem por aqui. A
//   chave nunca entra em resposta, erro ou registro desta ferramenta.

import {
  ID_RE,
  MAX_PEDIDO,
  MAX_TITULO,
  ativarSeVazio,
  comentar,
  criarTask,
  lerTask,
  listarTasks,
  mudarStatus,
  reindexar,
  statusAtual,
  tasksAtivas
} from './tasks.mjs'
import { existsSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assuntoDaAtividade,
  assuntoDaTask,
  atividadeVivaDoCard,
  atividadesComOAssunto,
  cartaoDoProjeto,
  cartoesAbertos,
  cartoesComOProtocolo,
  dicaDeCard,
  exigirProjeto,
  ferramentaDoCartao,
  lerAtividade,
  normalizarTextoDoCartao,
  semMarcaDaRecomendada,
  situacaoDe
} from './mcp-leitura.mjs'
import { dispararPassadaPeloServico } from './disparo-da-passada.mjs'
import { criarChamadaAWeb } from './mcp-web.mjs'
import { repositoriosDoProjeto } from './repositorios-do-projeto.mjs'
import { cartaoFoiLido, identidadeDaSessao, pastaDeLidosPadrao } from './mcp-lidos.mjs'
import { executorDe } from './chave-da-sessao.mjs'
import {
  MAX_ASSUNTO as MAX_ASSUNTO_DO_TRABALHO,
  MAX_CONCLUSAO as MAX_CONCLUSAO_DO_TRABALHO,
  MAX_DECISOES as MAX_DECISOES_DO_TRABALHO,
  MAX_FATO as MAX_FATO_DO_TRABALHO,
  MAX_FATOS as MAX_FATOS_DO_TRABALHO,
  MAX_GRAVADO as MAX_GRAVADO_DO_TRABALHO,
  MIN_ASSUNTO as MIN_ASSUNTO_DO_TRABALHO,
  MIN_CONCLUSAO as MIN_CONCLUSAO_DO_TRABALHO,
  anotarPedidoDoTrabalho,
  fatoDaDecisao,
  itensADocumentar,
  registrarTrabalho,
  validarTrabalho
} from './trabalhos-rapidos.mjs'

/** A marca de por onde a gravação chegou (ver `comentar` em tasks.mjs). */
const VIA = 'claude-code'
// O mesmo teto do comentário no módulo das tasks e da resposta na web (`responderAPo`): acima disso ele recusa.
const MAX_TEXTO = 2000
// O pedido de uma atividade vai até 20 000 caracteres na web (`LIMITE_PEDIDO`, mikoshi-web/servidor/projetos.ts): o mesmo aqui,
// para a recusa sair antes do cartão de permissão e não depois dele.
const MAX_PEDIDO_DA_ATIVIDADE = 20_000
// Menos que isto não é um pedido que a PO consiga transformar em SPEC sem perguntar tudo de novo.
const MIN_PEDIDO_DA_ATIVIDADE = 40
// O comentário e o texto livre de uma resposta de cartão vão até 4000 caracteres na web (`LIMITE_TEXTO`, servidor/respostas.ts).
const MAX_RESPOSTA_DO_CARTAO = 4000
// O porquê que vai no cartão de permissão: curto o bastante para caber no cartão do celular, longo o bastante para dizer algo.
const MIN_PORQUE_DO_CARTAO = 30
const MAX_PORQUE_DO_CARTAO = 600
// O `porque` das nove ferramentas que respondem cartão (24/12/2026): a recomendação cabe em 3 frases, e o cartão de permissão do celular
// é pequeno. Os 600 acima seguem para o `responder_cartao` antigo e para `Derrubar_Preview`.
const MAX_PORQUE_DA_RECOMENDACAO = 400
// O título do pedido (`assunto` de Iniciar_Atividade) é uma linha: vira o nome da atividade.
const MAX_ASSUNTO_DO_PEDIDO = 200
// O `resumo` de Iniciar_Atividade (24/12/2026): o `texto` do pedido é longo e o Jean precisava rolar o cartão de permissão. Duas ou três frases no topo
// dizem o que a atividade faz e o que não faz. É só do cartão: não vai para a web, como o `porque`.
const MIN_RESUMO_DO_PEDIDO = 40
const MAX_RESUMO_DO_PEDIDO = 400
// Os status que a tela deixa o Jean escolher (`STATUS_DA_TELA`, mikoshi-web/servidor/tasks.ts); os outros são da plataforma.
const STATUS_QUE_O_JEAN_MUDA = ['nova', 'pendencia', 'bloqueada', 'cancelada', 'finalizada']
const MAX_MOTIVO_DO_STATUS = 300
// Menos que isto não é um motivo que a Arquiteta consiga registrar no histórico da atividade cancelada.
const MIN_MOTIVO_DO_CANCELAMENTO = 10
const SLUG_DE_ATIVIDADE_RE = /^[a-z0-9][a-z0-9-]{0,159}$/
// As duas pistas de um projeto com executor: onde a atividade RODA. Desde 20/12/2026 quem escolhe é a PLATAFORMA (a web): sem `onde` ela abre na instância
// se o teto tem vaga e na VPS se não tem (e recusa, dizendo o que ocupa cada pista, se as duas estão ocupadas). A sessão não escolhe e não pergunta ao
// Jean (ele não escolhe pista: uma sessão foi perguntar "VPS ou instância?" por causa de uma recusa). O `onde` ficou só como exceção, e a sessão antiga que
// ainda o manda continua valendo, com o mesmo efeito de antes.
const ONDE_DA_ATIVIDADE = ['vps', 'instancia']
const COMO_ESCOLHER_ONDE =
  'Não escolha a pista e não pergunte ao Jean onde rodar: a plataforma escolhe (a instância, em paralelo, se o teto do projeto tem vaga; senão a VPS, uma por vez). Se as duas estiverem ocupadas, ela recusa e diz o que ocupa cada pista: conte isso ao Jean, sem perguntar onde abrir. `onde: "vps"` só quando a atividade precisa de preview (é a única coisa que a instância ainda recusa); `onde: "instancia"` só quando o Jean pedir de propósito.'

/**
 * O `onde` do pedido. Projeto sem executor: ignorado (`undefined`, e não vai no corpo). Com executor: opcional; ausente não vai no corpo e a web escolhe a
 * pista. Presente, tem de ser `vps` ou `instancia`: o valor torto recusa SEM falar com a web (e antes do cartão de permissão do Jean, que não deve ser
 * aberto para uma chamada que vai falhar).
 */
function ondeDoPedido(comExecutor, onde, nada) {
  if (!comExecutor) return undefined
  if (onde === undefined || onde === null) return undefined
  if (!ONDE_DA_ATIVIDADE.includes(onde))
    throw new Error(`\`onde\` inválido (${JSON.stringify(onde)}). ${COMO_ESCOLHER_ONDE} ${nada}`)
  return onde
}

/**
 * O `card` de `Iniciar_Atividade` (21/12): número do card do Azure, 3 a 9 dígitos, como número ou texto numérico. Ausente fica ausente; qualquer outra coisa
 * é erro claro (um card errado leva a plataforma a ler outro card no fim da atividade).
 */
export function cardDoPedido(card, nada) {
  if (card === undefined || card === null || card === '') return undefined
  const texto = typeof card === 'number' ? (Number.isInteger(card) ? String(card) : '') : typeof card === 'string' ? card.trim().replace(/^#/, '') : ''
  if (!/^\d{3,9}$/.test(texto)) throw new Error(`\`card\` inválido (${JSON.stringify(card)}): é o número do card do Azure (de 3 a 9 dígitos) ou fica de fora. ${nada}`)
  return Number(texto)
}

const CARD_DESCRICAO =
  'O número do card do Azure desta atividade. Procure-o no chat: o que o Jean disse ao abrir a sessão, o nome da sessão, o que foi conversado. Passe quando houver; quando não houver, deixe de fora e nunca invente.'

/** Onde a web abriu, para a sessão contar ao Jean: a `pista` devolvida e, quando não é a pedida, por quê. */
function frasePista(corpo) {
  if (corpo.pista !== 'vps' && corpo.pista !== 'instancia') return ''
  const onde = corpo.pista === 'vps' ? 'na VPS (uma por vez no projeto)' : 'na instância do executor (em paralelo, até o teto do projeto)'
  const por =
    corpo.pistaPor === 'executor-fora-do-ar'
      ? ' A plataforma abriu na VPS porque o executor está fora do ar: conte isso ao Jean.'
      : corpo.pistaPor === 'modo-teste'
        ? ' A plataforma abriu na VPS porque o modo teste sempre roda lá.'
        : corpo.pistaPor === 'instancia-cheia'
          ? ' A plataforma abriu na VPS porque a instância estava no teto do projeto.'
          : ''
  return ` Pista: ${corpo.pista}, ${onde}.${por} Diga ao Jean em que pista abriu (é só informação: ele não precisa escolher).`
}

/** O script que espera o próximo cartão de uma atividade (vizinho deste arquivo na ponte): é o que acorda a sessão sem o Jean perguntar. */
const ESPERAR_CARTAO = fileURLToPath(new URL('./esperar-cartao.mjs', import.meta.url))
/**
 * O comando que a sessão roda em segundo plano para esperar o cartão. O script mora na VPS: a sessão que roda lá o chama direto; a
 * que roda no computador do Jean (o servidor foi registrado por ssh, com `MIKOSHI_VIA_SSH=<host>` no comando do registro) o chama
 * por ssh, com o mesmo host.
 *
 * 06/12: o Jean abriu uma sessão no Windows dele, onde este servidor não existia, e perguntou da VPN; a sessão foi olhar a VPN do
 * Windows. Com o servidor registrado por ssh as ferramentas chegam lá, e este era o único texto que mandava rodar um caminho da VPS.
 * O host vem do ambiente e entra numa linha de comando: só nome simples, ou vale o comando local.
 */
export function comandoDoDespertador(slug, viaSsh = process.env.MIKOSHI_VIA_SSH) {
  const host = ehTexto(viaSsh) && /^[A-Za-z0-9][A-Za-z0-9._@-]{0,79}$/.test(viaSsh) ? viaSsh : null
  return host
    ? `ssh ${host} node --no-warnings ${ESPERAR_CARTAO} ${slug}`
    : `node ${ESPERAR_CARTAO} ${slug}`
}
const comoEsperarOCartao = (slug) =>
  `Para apresentar o próximo cartão sem o Jean precisar perguntar, rode AGORA, em segundo plano (Bash com run_in_background), \`${comandoDoDespertador(slug)}\`: ele termina quando a atividade abrir um cartão para o Jean ou acabar. Quando terminar, leia o cartão com ver_atividade e, na mesma fala, ESCREVA ao Jean o que ele pede e a sua recomendação antes de chamar a ferramenta que responde (Aprovar_*, Devolver_* ou Responder_Pergunta, a que o \`responderCom\` do cartão indica): é a leitura que libera a resposta.`

/** O que vale para as ferramentas que gravam; vai ao modelo junto com as instruções de leitura. */
export const INSTRUCOES_DA_ESCRITA = [
  // O cliente corta as instruções de um servidor em 2048 caracteres (`CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH`), somadas às de
  // leitura: linha nova aqui tem de caber, e a suíte confere. Regra de uma ferramenta só vai na descrição dela.
  'As ferramentas de nome com inicial maiúscula e descrição que começa por um verbo em MAIÚSCULAS (GRAVA, LIGA, CANCELA e outros) agem em nome do Jean, e o cliente pede o ok dele num cartão de permissão a cada chamada: esse cartão é o ok dele, não peça para liberar sem cartão.',
  // O cartão é do cliente: não se sabe se o do celular mostra a entrada inteira. O texto na conversa é o que
  // o Jean confere de certeza, e não custa uma ida e volta a mais (vai na mesma fala da chamada).
  'Na mesma fala em que chamar uma delas, escreva antes o texto exato que vai gravar, para o Jean conferir mesmo que o cartão não o mostre inteiro.',
  'Só grave como do Jean o que ele disse ou aprovou nesta conversa; nota sua vai com autor "chat". Não complete o que ele não disse: pergunte.',
  'Só registre task quando o Jean pedir para registrar; achado ou ideia sua não vira task por conta própria.',
  'Quando o Jean pedir uma atividade (ele pode dizer "gere a SPEC"), escreva o PEDIDO, não a SPEC: quem a escreve é a PO da atividade. Mostre o pedido e chame Iniciar_Atividade na mesma fala. Nunca use /exec-spec.',
  // 05/12 (decisão do Jean): o cartão da atividade aparece na conversa, com a recomendação da sessão; não há chat da web para isso.
  'Cartão aberto de uma atividade: leia-o (ver_atividade), diga em poucas linhas o que ele pede e a sua recomendação, e responda com a de `responderCom` (Aprovar_*, Devolver_*, Responder_Pergunta), copiando assunto e efeito. Se o cartão traz `perguntarAssim`, abra antes esse cartão de pergunta ao Jean (AskUserQuestion), como veio.'
].join('\n')

const ehTexto = (v) => typeof v === 'string'
const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const soOQueTemNaResposta = (o) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))

/** O nome (slug) de uma atividade tem de ter a forma de um slug antes de virar pedaço de endereço. */
function exigirAtividade(atividade) {
  if (!ehTexto(atividade) || !SLUG_DE_ATIVIDADE_RE.test(atividade))
    throw new Error(
      `atividade inválida: ${JSON.stringify(atividade)}. Use o nome que ver_atividade devolve`
    )
  return atividade
}

function exigirId(id) {
  if (!ehTexto(id) || !ID_RE.test(id))
    throw new Error(`id de task inválido: ${JSON.stringify(id)}. Exemplos: 22143, 22143.1, T3, P4`)
  return id
}

function exigirTexto(valor, nome) {
  if (!ehTexto(valor) || !valor.trim()) throw new Error(`${nome}: não pode ficar vazio`)
  const texto = valor.trim()
  if (texto.length > MAX_TEXTO)
    throw new Error(
      `${nome}: passa do limite de ${MAX_TEXTO} caracteres (tem ${texto.length}). Resuma ou divida em dois comentários`
    )
  return texto
}

/** A última atividade ligada à task, se estiver correndo: é o caso em que o "espera você" é um cartão, não a PO. */
function atividadeCorrendo(casa, task) {
  const slug = task.atividades?.[task.atividades.length - 1]
  if (!ehTexto(slug)) return null
  const achada = lerAtividade(casa, slug)
  return achada && situacaoDe(achada.a, achada.raiz) === 'viva' ? slug : null
}

/**
 * Refaz o índice da memória do projeto depois de gravar, igual a `executarComando` da CLI das tasks: reindexa quando o
 * projeto já vive no contrato das tasks, ou ativa quando está vazio. Projeto com pendência ainda escrita à mão NÃO é
 * reindexado (o índice apagaria o texto do chat): a gravação já valeu, e o índice que não saiu vira aviso, nunca erro.
 */
function refazerIndice(base) {
  const i = tasksAtivas(base) ? reindexar(base) : ativarSeVazio(base)
  if (i.ok && i.ativou === false && i.porque) return { avisoDoIndice: i.porque }
  return i.ok ? {} : { avisoDoIndice: i.erro }
}

/** O projeto cuja pasta contém `pasta` (a sessão do Claude Code roda dentro da pasta do projeto), ou null. */
function projetoDaPasta(casa, pasta) {
  if (!ehTexto(pasta) || !pasta) return null
  let lista = []
  try {
    lista = JSON.parse(readFileSync(join(casa, 'mikoshi-web', 'projetos.json'), 'utf8'))
  } catch {
    return null
  }
  const dentro = (raiz) =>
    pasta === raiz || pasta.startsWith(raiz.endsWith(sep) ? raiz : `${raiz}${sep}`)
  const achados = (Array.isArray(lista) ? lista : []).filter(
    (p) => p && ehTexto(p.apelido) && ehTexto(p.pasta) && p.pasta && dentro(p.pasta)
  )
  // Pasta de um projeto dentro da de outro: vale a mais funda.
  achados.sort((a, b) => b.pasta.length - a.pasta.length)
  return achados[0]?.apelido ?? null
}

// ---------------------------------------------------------------------------------------------------------------------
// As nove ferramentas que respondem um cartão (24/12/2026)
// ---------------------------------------------------------------------------------------------------------------------
// Antes, uma só (`responder_cartao`) respondia os quatro oks e as perguntas, e o cartão de permissão do Jean saía igual para todos: o mesmo
// cabeçalho, o nome da atividade cortado, um número de 13 dígitos e um "Porque" em prosa livre que terminava em "Aprovo". O aplicativo do
// Claude desenha o cabeçalho com o NOME da ferramenta e o corpo com os campos da chamada em ordem alfabética, então a ação passou a ser o
// nome (uma ferramenta por ação) e os campos foram escolhidos para a ordem alfabética ser a ordem de leitura: assunto, efeito, escolha(s),
// nota, porque. `assunto` e `efeito` são escritos pela plataforma (mcp-leitura.mjs) e conferidos aqui, depois do clique.

const OKS_DA_ATIVIDADE = [
  { tipo: 'gate-spec', sufixo: 'SPEC', nome: 'SPEC', ok: 'o ok da SPEC', quando: 'Aprovar libera o plano; devolver manda a PO revisar a SPEC.' },
  { tipo: 'gate-plano', sufixo: 'Plano', nome: 'Plano', ok: 'o ok do plano', quando: 'Aprovar começa a execução; devolver manda a Arquiteta revisar o plano.' },
  { tipo: 'gate-merge', sufixo: 'Merge', nome: 'Merge', ok: 'o ok do merge', quando: 'Aprovar faz o merge e fecha a atividade; devolver não mergeia e a atividade volta para ajuste. Nunca decida sem ter lido o cartão inteiro.' },
  { tipo: 'gate-conclusao', sufixo: 'Conclusao', nome: 'Conclusão', ok: 'o ok da conclusão', quando: 'Aprovar fecha a atividade; devolver a mantém aberta para ajuste. Nunca decida sem ter lido o cartão inteiro.' }
]

const DESCRICAO_DE_ASSUNTO_DO_CARTAO = 'COPIE de `responderCom` do cartão (ver_atividade ou esperando_voce): a plataforma escreve este texto e o confere; mudou, ela recusa.'
// O `protocolo` das nove ferramentas que respondem um cartão virou recurso de emergência (24/12/2026): o Jean o via no cartão de permissão
// como um código sem sentido. A trava "a resposta vai ao cartão que foi LIDO" agora é da plataforma (mcp-lidos.mjs), sem código à vista.
const DESCRICAO_DO_PROTOCOLO_DO_CARTAO = 'Só quando a plataforma pedir: o `id` do cartão que você leu.'

/** O que vale para as nove, na descrição de cada uma: o cliente corta a descrição em 2048 caracteres, então sem repetição à toa. */
const ANTES_DE_RESPONDER =
  'Antes: leia o cartão (ver_atividade) e o que ele cita (ler_documento). Na MESMA fala da chamada, e antes dela, escreva ao Jean, em poucas linhas, o que o cartão pede e a sua recomendação, também quando foi a espera em segundo plano que acordou você: sem isso ele só vê o cartão de permissão. O ok é dado UMA vez, no cartão de permissão desta chamada: chame já a ferramenta da decisão que você recomenda e, se ele negar, pergunte o que ele quer; nunca pergunte o ok antes, em cartão de pergunta.'

const COMO_COPIAR =
  '`assunto` e `efeito`: copie de `responderCom` do cartão, sem mudar nada; a plataforma os confere e, se não baterem, recusa sem gravar e diz o texto certo. A resposta só vale para o cartão que você LEU nesta sessão com ver_atividade.'

const REGRA_DO_PORQUE = (inicio) =>
  `\`porque\` é a sua recomendação, e o que o Jean lê no cartão: começa por "${inicio}" (ou por "Você pediu..." quando a decisão veio dele nesta conversa), até 3 frases (de ${MIN_PORQUE_DO_CARTAO} a ${MAX_PORQUE_DA_RECOMENDACAO} caracteres), em palavras simples e sem apelido interno do cartão ("p-3", "C5", "AC-2"): diga a coisa pelo nome. Nunca escreva "Aprovo": o ok é do Jean. Não é gravado.`

const DEPOIS_DE_RESPONDER = 'Depois de responder, siga o `proximoPasso`.'

/** Os inícios que o `porque` pode ter. "Você " é o caso em que a decisão veio do Jean na conversa ("Você pediu para devolver: ..."). */
const INICIOS_DO_PORQUE = { aprovar: ['Recomendo aprovar', 'Você '], devolver: ['Recomendo devolver', 'Você '], responder: ['Recomendo', 'Você '] }

function ferramentasDeResposta({ casa, chamarAWeb, pastaDeLidos, sessao }) {
  const campoAssunto = { type: 'string', description: `O assunto do cartão. ${DESCRICAO_DE_ASSUNTO_DO_CARTAO}` }
  const campoEfeito = { type: 'string', description: `O que acontece se o Jean permitir. ${DESCRICAO_DE_ASSUNTO_DO_CARTAO}` }
  const campoProtocolo = { type: 'string', description: DESCRICAO_DO_PROTOCOLO_DO_CARTAO }
  const campoPorque = (inicio) => ({
    type: 'string',
    description: `A sua recomendação em 1 a 3 frases (de ${MIN_PORQUE_DO_CARTAO} a ${MAX_PORQUE_DA_RECOMENDACAO} caracteres), começando por "${inicio}" (ou "Você pediu..." se a decisão veio do Jean). Sem apelido interno, nunca "Aprovo". Não é gravado.`
  })
  const campoEscolhas = {
    type: 'object',
    description: 'Só no ok da SPEC com perguntas da PO: {"<id da pergunta>": "<rótulo da opção escolhida, ou o texto do Jean>"}.',
    additionalProperties: { type: 'string' }
  }
  // As propriedades de cada esquema vão em ORDEM ALFABÉTICA de propósito: é a ordem em que o cartão de permissão as mostra, e a suíte confere.
  const deOk = ({ tipo, sufixo, nome, ok, quando }, decisao) => {
    const aprovar = decisao === 'aprovar'
    const comEscolhas = tipo === 'gate-spec'
    return {
      name: `${aprovar ? 'Aprovar' : 'Devolver'}_${sufixo}`,
      title: `${aprovar ? 'Aprovar' : 'Devolver'} ${nome}`,
      tipoDoCartao: tipo,
      decisao,
      description:
        `GRAVA em nome do Jean ${aprovar ? 'a APROVAÇÃO' : 'a DEVOLUÇÃO'} d${ok} de uma atividade. ${quando} ${ANTES_DE_RESPONDER} ${COMO_COPIAR} ` +
        `${aprovar ? '`nota` é opcional: uma observação do Jean ao aprovar, que vai para a atividade.' : '`nota` (obrigatória) diz o que mudar: é o que quem pediu o ok usa para refazer; mostre-a inteira na fala.'} ` +
        `${comEscolhas ? 'Se o cartão traz `perguntarAssim` (perguntas da PO), abra antes esse cartão de pergunta ao Jean (AskUserQuestion), como veio, só para as perguntas, e grave o que ele escolheu em `escolhas` ({"<id>": "<rótulo>"}). ' : ''}` +
        `${REGRA_DO_PORQUE(aprovar ? 'Recomendo aprovar' : 'Recomendo devolver')} ${DEPOIS_DE_RESPONDER}`,
      inputSchema: {
        type: 'object',
        properties: {
          assunto: campoAssunto,
          efeito: campoEfeito,
          ...(comEscolhas ? { escolhas: campoEscolhas } : {}),
          nota: {
            type: 'string',
            description: aprovar
              ? `Opcional: uma observação do Jean ao aprovar. Até ${MAX_RESPOSTA_DO_CARTAO} caracteres.`
              : `O que mudar (obrigatório ao devolver). Até ${MAX_RESPOSTA_DO_CARTAO} caracteres.`
          },
          porque: campoPorque(aprovar ? 'Recomendo aprovar' : 'Recomendo devolver'),
          protocolo: campoProtocolo
        },
        required: ['assunto', 'efeito', ...(aprovar ? [] : ['nota']), 'porque'],
        additionalProperties: false
      }
    }
  }
  const definicoes = [
    ...OKS_DA_ATIVIDADE.flatMap((ok) => [deOk(ok, 'aprovar'), deOk(ok, 'devolver')]),
    {
      name: 'Responder_Pergunta',
      title: 'Responder Pergunta',
      tipoDoCartao: null,
      decisao: undefined,
      description:
        `GRAVA em nome do Jean a resposta a uma PERGUNTA ou COMANDO que um agente da atividade fez (todo cartão que não é ok de SPEC, plano, merge ou conclusão). ${ANTES_DE_RESPONDER} ` +
        'Se o cartão traz `perguntarAssim` (opções), abra antes esse cartão de pergunta ao Jean (AskUserQuestion), como veio, só para as perguntas, e grave o que ele escolheu. ' +
        `${COMO_COPIAR} Cartão COM opções: \`escolha\` é o rótulo exato de uma delas (a marca "(Recomendado)" pode vir junto) e \`nota\` é o texto do Jean, sozinho ou junto da opção; pelo menos um dos dois. Cartão SEM opções: a resposta em texto livre vai em \`escolha\` ou em \`nota\` (um só). ` +
        `${REGRA_DO_PORQUE('Recomendo')} ${DEPOIS_DE_RESPONDER}`,
      inputSchema: {
        type: 'object',
        properties: {
          assunto: campoAssunto,
          efeito: campoEfeito,
          escolha: {
            type: 'string',
            description: 'O rótulo exato da opção escolhida. Em cartão sem opções, a resposta em texto livre pode vir aqui (ou em `nota`).'
          },
          nota: {
            type: 'string',
            description: `A resposta do Jean em texto, sozinha ou junto da opção. Até ${MAX_RESPOSTA_DO_CARTAO} caracteres.`
          },
          porque: campoPorque('Recomendo'),
          protocolo: campoProtocolo
        },
        required: ['assunto', 'efeito', 'porque'],
        additionalProperties: false
      }
    }
  ]

  const limpo = (v, nome) => {
    if (v === undefined || v === null) return undefined
    if (!ehTexto(v)) throw new Error(`${nome}: tem de ser texto`)
    const t = v.trim()
    if (t.length > MAX_RESPOSTA_DO_CARTAO)
      throw new Error(`${nome}: passa do limite de ${MAX_RESPOSTA_DO_CARTAO} caracteres (tem ${t.length}). Nada foi gravado.`)
    return t || undefined
  }
  const rotulosDe = (opcoes) => (Array.isArray(opcoes) ? opcoes : []).map((o) => (ehTexto(o) ? o : o?.rotulo)).filter(ehTexto)

  /** Qual a ferramenta certa para um cartão aberto (a mesma regra de `ferramentaDoCartao`, para a recusa dizer o nome). */
  const certaParaOCartao = (c) =>
    /^gate-/.test(c.tipo ?? '') ? `${ferramentaDoCartao(c.tipo, 'aprovar')} ou ${ferramentaDoCartao(c.tipo, 'devolver')}` : 'Responder_Pergunta'
  const cartaoPeloProtocolo = (id, nada) => {
    const achados = cartoesComOProtocolo(casa, id)
    if (!achados.length)
      throw new Error(`Não há cartão aberto com o protocolo ${id}: ele pode já ter sido respondido, aqui ou na web. ${nada} Confira com ver_atividade.`)
    if (achados.length > 1)
      throw new Error(
        `O protocolo ${id} é ambíguo: há ${achados.length} cartões abertos com esse id (${achados.map((c) => c.atividade ?? `projeto ${c.projeto}`).join(', ')}). ${nada} Responda pela web da Mikoshi.`
      )
    return achados[0]
  }
  return definicoes.map(({ tipoDoCartao, decisao, ...def }) => ({
    ...def,
    grava: true,
    async executar({ assunto, efeito, escolha, escolhas, nota, porque, protocolo } = {}) {
      const nada = 'Nada foi gravado.'
      // O cartão aberto do tipo desta ferramenta com este `assunto`, que a sessão leu. As recusas dizem o que fazer, e todas dizem que nada foi gravado.
      const cartaoPeloAssunto = (assuntoRecebido, nada) => {
        const procurado = normalizarTextoDoCartao(assuntoRecebido)
        if (!procurado) throw new Error(`assunto: copie o \`assunto\` de \`responderCom\` do cartão (ver_atividade). ${nada}`)
        const abertos = cartoesAbertos(casa).filter((c) => c.atividade && c.responderCom)
        const doAssunto = abertos.filter((c) => normalizarTextoDoCartao((c.responderCom.aprovar ?? c.responderCom).assunto) === procurado)
        const doTipo = doAssunto.filter((c) => (tipoDoCartao === null ? !/^gate-/.test(c.tipo ?? '') : c.tipo === tipoDoCartao))
        if (!doTipo.length) {
          if (doAssunto.length) {
            const outro = doAssunto[0]
            throw new Error(`O cartão aberto desta atividade é ${outro.pede ?? outro.tipo}: use ${certaParaOCartao(outro)}. ${nada}`)
          }
          throw new Error(
            `Não há cartão aberto com o assunto ${JSON.stringify(assuntoRecebido)}: ele pode já ter sido respondido, aqui ou na web. ${nada} Confira com ver_atividade.`
          )
        }
        const lidos = doTipo.filter((c) => cartaoFoiLido({ pasta: pastaDeLidos, sessao, id: c.id }))
        if (!lidos.length)
          throw new Error(
            `Este cartão ainda não foi lido nesta sessão, ou outro abriu no lugar do que você leu: leia-o com ver_atividade e apresente-o ao Jean antes de responder. Se você já leu e a recusa repetir, mande também \`protocolo\` com o \`id\` do cartão. ${nada}`
          )
        if (lidos.length > 1)
          throw new Error(
            `Há ${lidos.length} cartões abertos com este assunto e este tipo, e esta sessão leu todos (${lidos.map((c) => `${c.atividade}: ${c.id}`).join('; ')}). Mande \`protocolo\` com o \`id\` do que o Jean vai decidir. ${nada}`
          )
        return lidos[0]
      }
      // 1. O cartão (24/12/2026). Sem `protocolo`: o cartão aberto do tipo desta ferramenta cujo `assunto` é o recebido, e a sessão tem de TÊ-LO LIDO
      // (ver_atividade ou esperando_voce o anotam em mcp-lidos.mjs). Era o `protocolo` que garantia que a resposta vai ao cartão que a sessão leu;
      // agora a garantia é da plataforma e o código não aparece mais no cartão de permissão. Com `protocolo` (recurso de emergência) vale o de
      // antes: acha-se pelo id entre todos os cartões abertos, e o id já prova a leitura.
      if (protocolo !== undefined && protocolo !== null && !ehTexto(protocolo)) throw new Error(`protocolo: tem de ser texto (o id do cartão). ${nada}`)
      const aberto = ehTexto(protocolo) && protocolo.trim() ? cartaoPeloProtocolo(protocolo.trim(), nada) : cartaoPeloAssunto(assunto, nada)
      const id = aberto.id
      if (!aberto.atividade)
        throw new Error(`O cartão ${id} é do projeto ${aberto.projeto}, sem atividade: responde-se só na web da Mikoshi. ${nada}`)
      const atividade = exigirAtividade(aberto.atividade)
      // 2. A ferramenta é a do tipo do cartão.
      const ehOk = /^gate-/.test(aberto.tipo ?? '')
      if (aberto.tipo !== tipoDoCartao && !(tipoDoCartao === null && !ehOk)) {
        const certa = ehOk
          ? `${ferramentaDoCartao(aberto.tipo, 'aprovar')} ou ${ferramentaDoCartao(aberto.tipo, 'devolver')}`
          : 'Responder_Pergunta'
        throw new Error(`O cartão aberto é ${aberto.pede ?? aberto.tipo}: use ${certa}. ${nada}`)
      }
      // 3. O assunto e o efeito são os da plataforma para este cartão e esta decisão.
      const esperado = ehOk ? aberto.responderCom?.[decisao] : aberto.responderCom
      if (!esperado) throw new Error(`O cartão ${id} não tem o texto da plataforma para ${decisao ?? 'a resposta'}. Releia-o com ver_atividade. ${nada}`)
      for (const [campo, dado] of [['assunto', assunto], ['efeito', efeito]]) {
        if (normalizarTextoDoCartao(dado) !== normalizarTextoDoCartao(esperado[campo]))
          throw new Error(
            `${campo}: não é o texto da plataforma para este cartão${decisao ? ` e esta decisão (${decisao})` : ''}. Use exatamente: ${JSON.stringify(esperado[campo])}. ${nada}`
          )
      }
      // 4. O porquê: a recomendação em forma fixa (24/12/2026). A sessão nunca "aprova": o ok é do Jean, no cartão de permissão. Fica só nele.
      const razao = ehTexto(porque) ? porque.normalize('NFC').trim() : ''
      const inicios = INICIOS_DO_PORQUE[decisao ?? 'responder']
      if (razao.length < MIN_PORQUE_DO_CARTAO || razao.length > MAX_PORQUE_DA_RECOMENDACAO)
        throw new Error(
          `porque: diga em 1 a 3 frases (de ${MIN_PORQUE_DO_CARTAO} a ${MAX_PORQUE_DA_RECOMENDACAO} caracteres) a sua recomendação; é o que o Jean lê no cartão de permissão. ${nada}`
        )
      if (!inicios.some((i) => razao.startsWith(i)))
        throw new Error(
          `porque: tem de começar por "${inicios[0]}" (ou por "Você " quando a decisão veio do Jean nesta conversa: "Você pediu para devolver: ..."). A sessão recomenda e nunca escreve "Aprovo": o ok é do Jean, no cartão. ${nada}`
        )
      // 5. O resto, como sempre.
      const textoDaNota = limpo(nota, 'nota')
      let pedido
      if (ehOk) {
        if (decisao === 'devolver' && !textoDaNota)
          throw new Error('nota: para devolver, diga o que está errado ou faltando; é o que quem pediu o ok usa para refazer. Nada foi gravado.')
        if (escolhas !== undefined && (escolhas === null || typeof escolhas !== 'object' || Array.isArray(escolhas)))
          throw new Error('escolhas: tem de ser um objeto {"<id da pergunta>": "<resposta>"}. Nada foi gravado.')
        const doCartao = new Set((aberto.perguntasDaSpec ?? []).map((q) => q.id))
        const estranhas = Object.keys(escolhas ?? {}).filter((k) => !doCartao.has(k))
        if (estranhas.length)
          throw new Error(
            `escolhas: ${estranhas.join(', ')} não é pergunta deste cartão (${[...doCartao].join(', ') || 'ele não tem perguntas da SPEC'}). Nada foi gravado.`
          )
        // O cartão de pergunta do Claude marca a opção recomendada com "(Recomendado)"; a Mikoshi conhece o rótulo sem a marca.
        const rotulosDaPergunta = (qid) => rotulosDe((aberto.perguntasDaSpec ?? []).find((q) => q.id === qid)?.opcoes)
        const semMarca = Object.fromEntries(
          Object.entries(escolhas ?? {}).map(([qid, v]) => [
            qid,
            ehTexto(v) && rotulosDaPergunta(qid).includes(semMarcaDaRecomendada(v)) ? semMarcaDaRecomendada(v) : v
          ])
        )
        pedido = {
          tipo: 'gate',
          perguntaId: aberto.id,
          // A web chama de "reprovar" o que o cartão mostra ao Jean como "devolver".
          decisao: decisao === 'aprovar' ? 'aprovar' : 'reprovar',
          ...(textoDaNota ? { comentario: textoDaNota } : {}),
          ...(Object.keys(semMarca).length ? { respostas: semMarca } : {})
        }
      } else {
        const rotulos = rotulosDe(aberto.opcoes)
        const comoVeio = limpo(escolha, 'escolha')
        if (rotulos.length) {
          // A marca "(Recomendado)" do cartão de pergunta do Claude pode vir junto: vale o rótulo sem ela.
          const escolhida =
            comoVeio !== undefined && !rotulos.includes(comoVeio) && rotulos.includes(semMarcaDaRecomendada(comoVeio))
              ? semMarcaDaRecomendada(comoVeio)
              : comoVeio
          if (escolhida !== undefined && !rotulos.includes(escolhida))
            throw new Error(
              `escolha: "${escolhida}" não é uma das opções deste cartão. As opções são: ${rotulos.map((r) => `"${r}"`).join(', ')}. Se o Jean escreveu outra coisa, ela vai em \`nota\`. Nada foi gravado.`
            )
          if (escolhida === undefined && textoDaNota === undefined)
            throw new Error('Escolha uma das opções (escolha) ou escreva a resposta do Jean (nota). Nada foi gravado.')
          pedido = {
            tipo: 'pergunta',
            perguntaId: aberto.id,
            ...(escolhida !== undefined ? { opcao: escolhida } : {}),
            ...(textoDaNota !== undefined ? { texto: textoDaNota } : {})
          }
        } else {
          if (comoVeio !== undefined && textoDaNota !== undefined)
            throw new Error('Este cartão não tem opções: a resposta em texto livre vai em `escolha` OU em `nota`, num dos dois só. Nada foi gravado.')
          const resposta = comoVeio ?? textoDaNota
          if (resposta === undefined) throw new Error('Este cartão não tem opções: escreva a resposta do Jean em `escolha` ou em `nota`. Nada foi gravado.')
          pedido = { tipo: 'pergunta', perguntaId: aberto.id, texto: resposta }
        }
      }
      const { ok, mensagem } = await chamarAWeb(`/api/atividades/${atividade}/responder`, pedido, {
        oQue: 'responder cartão',
        comoConferir: 'veja com ver_atividade se o cartão ainda está aberto'
      })
      if (!ok) throw new Error(`A plataforma não gravou a resposta: ${mensagem} Nada foi gravado.`)
      return soOQueTemNaResposta({
        respondido: true,
        ferramenta: def.name,
        atividade,
        cartao: aberto.id,
        pedia: aberto.pede ?? aberto.tipo,
        decisao: ehOk ? decisao : undefined,
        comentario: ehOk ? textoDaNota : undefined,
        respostas: ehOk && pedido.respostas ? pedido.respostas : undefined,
        opcao: ehOk ? undefined : pedido.opcao,
        texto: ehOk ? undefined : pedido.texto,
        autor: 'jean',
        via: VIA,
        oQueAconteceAgora: 'A resposta foi entregue a quem perguntou, e a atividade segue.',
        proximoPasso: comoEsperarOCartao(atividade)
      })
    }
  }))
}

/**
 * O `assunto` das ferramentas da atividade (assumir, recado, cancelar, derrubar preview) tem de ser o que a plataforma escreve para ela
 * (`assuntoDaAtividade`): o Jean lê o assunto no cartão de permissão, e um assunto que a sessão inventou o deixaria aprovando o que não
 * leu. Não bateu, recusa dizendo o texto certo. A chamada no formato antigo (sem `assunto`) fica dispensada: a sessão aberta antes da
 * mudança não o tem, e o servidor usa o dele.
 */
function conferirAssunto(achada, atividade, assunto, formatoAntigo, nada) {
  if (formatoAntigo) return
  const certo = assuntoDaAtividade(achada.a, atividade)
  if (normalizarTextoDoCartao(assunto) !== normalizarTextoDoCartao(certo))
    throw new Error(
      `assunto: não é o da plataforma para esta atividade. Use exatamente: ${JSON.stringify(certo)} (é o \`assunto\` de ver_atividade e de listar_atividades). ${nada}`
    )
}

/**
 * O `adaptar` das quatro ferramentas da atividade: a sessão antiga manda `atividade` (hoje `protocolo`) e, no recado, `texto` (hoje
 * `mensagem`), sem `assunto`. Traduz e marca o formato antigo; `assunto` entra vazio só para passar a conferência de obrigatórios.
 */
function adaptarDaAtividade({ textoVira } = {}) {
  return (argumentos) => {
    if (!ehObjeto(argumentos) || argumentos.protocolo !== undefined || argumentos.atividade === undefined) return { argumentos }
    const { atividade, texto, ...resto } = argumentos
    return {
      argumentos: {
        ...resto,
        protocolo: atividade,
        assunto: resto.assunto ?? '',
        ...(texto !== undefined ? { [textoVira && resto[textoVira] === undefined ? textoVira : 'texto']: texto } : {})
      },
      formatoAntigo: true
    }
  }
}

/**
 * O `assunto` das três ferramentas que agem numa task que já existe (Responder_PO, Mudar_Status_da_Task, Comentar_Task) tem de ser o que
 * a plataforma escreve para ela (`assuntoDaTask`): é a primeira linha do cartão de permissão, e um assunto que a sessão inventou
 * deixaria o Jean aprovando o que não leu. Não bateu, recusa dizendo o texto certo, antes de gravar qualquer coisa. Formato antigo
 * (sem `assunto`): dispensado, como em `conferirAssunto`.
 */
function conferirAssuntoDaTask(task, assunto, formatoAntigo, nada) {
  if (formatoAntigo) return
  const certo = assuntoDaTask(task)
  if (normalizarTextoDoCartao(assunto) !== normalizarTextoDoCartao(certo))
    throw new Error(
      `assunto: não é o da plataforma para esta task. Use exatamente: ${JSON.stringify(certo)} (é o \`assunto\` de ver_task e de listar_tasks). ${nada}`
    )
}

/** O `adaptar` das três ferramentas de task: a sessão aberta antes do `assunto` chama sem ele. Entra vazio só para passar os obrigatórios. */
function adaptarDaTask() {
  return (argumentos) => {
    if (!ehObjeto(argumentos) || argumentos.assunto !== undefined) return { argumentos }
    return { argumentos: { ...argumentos, assunto: '' }, formatoAntigo: true }
  }
}

const DESCRICAO_DO_ASSUNTO_DA_TASK =
  'O assunto da task, COPIADO de `assunto` em ver_task ou listar_tasks: a plataforma o confere e recusa se mudar.'

const DESCRICAO_DO_ASSUNTO_DA_ATIVIDADE =
  'O assunto da atividade, COPIADO de `assunto` em ver_atividade ou listar_atividades: a plataforma o confere e recusa se mudar.'
// O `protocolo` (o slug) das quatro ferramentas da atividade virou opcional (24/12/2026), como o das que respondem cartão: o Jean o via no
// cartão de permissão como um nome comprido. Sem ele a atividade é achada pelo `assunto`; com ele, o `assunto` ainda é conferido.
const DESCRICAO_DO_PROTOCOLO_DA_ATIVIDADE = 'Só quando a plataforma pedir (assunto repetido): o nome (slug) da atividade, o campo `atividade` de ver_atividade.'

/**
 * A atividade, quando a sessão não mandou o `protocolo`: a que tem este `assunto` entre as em que a ferramenta pode agir hoje
 * (`situacoes`: 'viva' e/ou 'registrada'). Nenhuma recusa dizendo isso; mais de uma recusa listando os slugs e pedindo o `protocolo`.
 */
function atividadePeloAssunto(casa, assunto, situacoes, quais, nada) {
  if (!ehTexto(assunto) || !assunto.trim()) throw new Error(`assunto: copie o \`assunto\` da atividade (ver_atividade ou listar_atividades). ${nada}`)
  const todas = atividadesComOAssunto(casa, assunto)
  const servem = todas.filter((x) => situacoes.includes(x.situacao))
  if (servem.length === 1) return servem[0].slug
  if (servem.length > 1)
    throw new Error(
      `Mais de uma atividade ${quais} tem o assunto ${JSON.stringify(assunto.trim())}: ${servem.map((x) => x.slug).join(', ')}. Mande \`protocolo\` com o nome da que o Jean quer. ${nada}`
    )
  if (todas.length)
    throw new Error(
      `A atividade de assunto ${JSON.stringify(assunto.trim())} (${todas.map((x) => `${x.slug}, ${x.situacao === 'viva' ? `em andamento, estado ${x.a.estado}` : 'registrada'}`).join('; ')}) não está ${quais}. ${nada}`
    )
  throw new Error(
    `Nenhuma atividade ${quais} tem o assunto ${JSON.stringify(assunto.trim())}. Copie o \`assunto\` de ver_atividade ou de listar_atividades, ou mande \`protocolo\` com o nome da atividade. ${nada}`
  )
}

/** O slug a usar: o `protocolo` mandado, ou o achado pelo `assunto`. */
function atividadeDaChamada(casa, protocolo, assunto, situacoes, quais, nada) {
  if (protocolo !== undefined && protocolo !== null && !(ehTexto(protocolo) && !protocolo.trim())) return exigirAtividade(protocolo)
  return atividadePeloAssunto(casa, assunto, situacoes, quais, nada)
}

/**
 * As ferramentas que gravam, sobre a mesma casa da plataforma que as de leitura. As opções depois da casa só a suíte troca:
 * `fetchFn` (a rede), `pastaDaSessao` (a pasta em que a sessão do Claude Code roda; o padrão é a do processo, que o cliente
 * abre dentro da pasta do projeto), `chaveDaConversa` (o padrão lê o cofre) e `pastaDeLidos` e `sessao` (onde a leitura dos cartões
 * fica anotada e de quem ela é: o padrão é a pasta do usuário e a casca desta sessão, como nas ferramentas de leitura).
 */
/**
 * A passada de documentação, como o `Registrar_Trabalho` a usa (24/12/2026). O módulo da passada traz o SDK de agentes, então ele só é importado na hora
 * de usar (quem só lista as ferramentas não paga esse carregamento) e a suíte troca as duas funções por outras, sem carregar o SDK.
 * `ligada`: o projeto liga a passada? `enfileirar`: põe o item na fila. `disparar`: pede a passada ao systemd.
 *
 * Nunca roda o corredor de dentro deste processo (24/12/2026): o processo do MCP, numa sessão da VPS, carrega no ambiente as variáveis da sessão do Claude Code
 * (CLAUDECODE, CLAUDE_CODE_ENTRYPOINT, CLAUDE_CODE_SESSION_ID e o token de mensagens dela), e `dispararCorredor` sobe o SDK de agentes com `env: { ...process.env }`:
 * o corredor herdaria tudo isso. Desde 28/12 o registro PEDE a passada ao systemd (`disparo-da-passada.mjs`), que roda o serviço com o ambiente dele: o merge
 * que a sessão acabou de fazer não espera o temporizador de hora em hora, que fica de rede de segurança para o disparo que falhar.
 */
const FILA_SEM_SLUG_REPETIDO = 5
export const documentacaoPadrao = {
  disparar: () => dispararPassadaPeloServico(),
  ligada: async ({ home, apelido }) => (await import('./passada-de-documentacao.mjs')).documentacaoPorPassada(home, apelido, null),
  // O slug do pedido da passada é `pedido-<AAAAMMDDHHMMSS>` (sem mais nada), e o mesmo slug só REESCREVE o arquivo: dois pedidos no mesmo segundo
  // perderiam o primeiro. Sem mexer na passada, soma-se 1 segundo ao `agora` até o arquivo do slug não existir (a mesma conta de nome dela).
  enfileirar: async (argumentos) => {
    const passada = await import('./passada-de-documentacao.mjs')
    let agora = argumentos.agora instanceof Date ? argumentos.agora : new Date()
    for (let i = 0; i < FILA_SEM_SLUG_REPETIDO; i++) {
      const slug = `pedido-${agora.toISOString().replace(/[^0-9]/g, '').slice(0, 14)}`
      if (!existsSync(join(argumentos.home, 'tasks', argumentos.apelido, 'documentacao', 'fila', `${slug}.json`)))
        return passada.enfileirar({ ...argumentos, agora })
      agora = new Date(agora.getTime() + 1000)
    }
    return { ok: false, enfileirado: false, erro: 'a fila de documentação já tem pedidos em todos os segundos próximos; tente de novo em instantes' }
  }
}

export function ferramentasDeEscrita({
  casa,
  fetchFn,
  pastaDaSessao,
  chaveDaConversa,
  pastaDeLidos = pastaDeLidosPadrao(),
  sessao = identidadeDaSessao(),
  documentacao = documentacaoPadrao,
  // Só o `Registrar_Trabalho` a usa: a linha de comando `registrar-trabalho.mjs` (sessão por conta) marca os registros dela para se distinguirem dos do chat.
  viaDoTrabalho = VIA
}) {
  if (!ehTexto(casa) || !casa) throw new Error('ferramentasDeEscrita: falta a casa da plataforma')
  // A chamada à web (a chave, a espera, as recusas) é a mesma das ferramentas do ambiente: mora em mcp-web.mjs.
  const chamarAWeb = criarChamadaAWeb({ casa, fetchFn, chaveDaConversa })
  const projetoDaSessao = () => projetoDaPasta(casa, pastaDaSessao ?? process.cwd())

  const respostasDeCartao = ferramentasDeResposta({ casa, chamarAWeb, pastaDeLidos, sessao })

  return [
    {
      name: 'Iniciar_Atividade',
      // 22/12: a web passou a ignorar o `prova` (a atividade de prova no teste do cliente roda em instância, que agora tem a VPN e a credencial pela VPS). Sessão de
      // Claude Code aberta antes ainda o manda: o servidor o descarta em silêncio (`argumentosAposentados`, mcp-da-mikoshi.mjs), sem erro e sem repassar à web.
      aposentados: ['prova'],
      // O nome que o cliente pode mostrar no cartão de permissão: é o botão do Jean.
      title: 'Iniciar Atividade',
      grava: true,
      description:
        'GRAVA em nome do Jean e ABRE uma atividade na Mikoshi: ela começa a rodar e a gastar na hora. Use quando o Jean pedir a atividade (ele pode dizer "gere a SPEC": o que você escreve é o PEDIDO; a SPEC é da PO de dentro da atividade, que pergunta o que faltar pelos cartões). Na mesma fala, escreva o pedido inteiro para ele ler e chame a ferramenta: o cartão de permissão é o botão "Iniciar atividade" dele. `assunto`: o título curto, numa linha (vira o nome da atividade). `resumo`: 2 a 3 frases em palavras simples, sem apelido interno, do que a atividade vai fazer e do que NÃO vai fazer; é o que o Jean lê primeiro no cartão e não vai para a atividade. `texto`: o corpo do pedido, sem repetir o título: o que ele quer e por quê, nas palavras dele; o cartão de permissão mostra texto cru, então use lista no lugar de tabela markdown; o que vocês levantaram nesta conversa (onde fica, o que já existe, um exemplo); o card do Azure pelo código e nome, se houver, com o que dele importa (consultar_card); as decisões que ele já tomou e o que fica de fora. Não escreva critérios de aceite, fases nem o como: isso é da PO e da Arquiteta. Nunca comece com /exec-spec. `projeto` é o da pasta desta sessão. Projeto sem executor: uma atividade de cada vez, e com a Arquiteta ocupada nele a plataforma recusa. Projeto com executor: NÃO escolha a pista e NÃO pergunte ao Jean onde rodar; deixe `onde` de fora e a plataforma escolhe (a instância, em paralelo, se o teto do projeto tem vaga; senão a VPS, uma por vez; com as duas ocupadas ela recusa e diz o que ocupa cada uma: conte ao Jean). `onde: "vps"` só se a atividade precisa de preview (a instância ainda o recusa); `onde: "instancia"` só quando o Jean pedir de propósito. Se o executor estiver fora do ar ou a instância no teto, ela abre na VPS e a resposta diz (`pista`, `pistaPor`): informe ao Jean. Depois de abrir, siga o `proximoPasso` da resposta para esperar o primeiro cartão; os oks (SPEC, plano, merge) o Jean dá aqui, pelas ferramentas Aprovar_* e Devolver_*, ou na web.',
      // 24/12/2026: o cartão de permissão mostra os campos em ordem alfabética, e o Jean lia `Card`, `Pedido` (o título e o corpo juntos, com a
      // tabela em barras) e o `Projeto` só no fim. Agora o `assunto` abre, o `texto` fecha, e o servidor monta o pedido que a web recebe.
      inputSchema: {
        type: 'object',
        properties: {
          assunto: {
            type: 'string',
            description: `O título da atividade, numa linha só (até ${MAX_ASSUNTO_DO_PEDIDO} caracteres): vira o nome dela.`
          },
          card: { anyOf: [{ type: 'integer' }, { type: 'string' }], description: CARD_DESCRICAO },
          confirmar_outro_projeto: {
            type: 'boolean',
            description:
              'Só `true` quando o Jean confirmou nesta conversa que a atividade é de OUTRO projeto, que não o da pasta desta sessão.'
          },
          onde: {
            type: 'string',
            enum: ONDE_DA_ATIVIDADE,
            description:
              'Normalmente OMITA: a plataforma escolhe a pista. "vps" só quando a atividade precisa de preview (a instância ainda o recusa); "instancia" só quando o Jean pedir de propósito. Nunca pergunte ao Jean onde rodar. Em projeto sem executor é ignorado.'
          },
          projeto: {
            type: 'string',
            description: 'Apelido do projeto (ex.: rein, dkt): o da pasta desta sessão.'
          },
          resumo: {
            type: 'string',
            description: `De ${MIN_RESUMO_DO_PEDIDO} a ${MAX_RESUMO_DO_PEDIDO} caracteres, 2 a 3 frases em palavras simples (sem apelido interno): o que a atividade vai fazer e o que NÃO vai fazer. Só para o cartão de permissão: não vai para a atividade.`
          },
          texto: {
            type: 'string',
            description: `O corpo do pedido, sem repetir o título. O assunto e o texto juntos têm de ter de ${MIN_PEDIDO_DA_ATIVIDADE} a ${MAX_PEDIDO_DA_ATIVIDADE} caracteres. Texto cru: lista no lugar de tabela markdown.`
          }
        },
        required: ['assunto', 'projeto', 'resumo', 'texto'],
        additionalProperties: false
      },
      // Sessão aberta antes de 24/12/2026 chama com `pedido` (título na primeira linha) e sem `assunto`/`texto`: a primeira linha não vazia vira o
      // assunto e o resto, o texto. O pedido que a web recebe é o mesmo.
      adaptar(argumentos) {
        if (!ehObjeto(argumentos) || argumentos.pedido === undefined || argumentos.texto !== undefined) return { argumentos }
        const { pedido, ...resto } = argumentos
        // `resumo` entra vazio só para passar a conferência de obrigatórios: no formato antigo ele não existe e não é exigido.
        if (!ehTexto(pedido)) return { argumentos: { ...resto, assunto: resto.assunto ?? '', resumo: resto.resumo ?? '', texto: pedido }, formatoAntigo: true }
        if (resto.assunto !== undefined) return { argumentos: { ...resto, resumo: resto.resumo ?? '', texto: pedido }, formatoAntigo: true }
        const linhas = pedido.trim().split('\n')
        return { argumentos: { ...resto, assunto: linhas[0].trim(), resumo: resto.resumo ?? '', texto: linhas.slice(1).join('\n').trim() }, formatoAntigo: true }
      },
      async executar({ projeto, assunto, resumo, texto: corpoDoPedido, onde, card, confirmar_outro_projeto: outroProjeto } = {}, { formatoAntigo = false } = {}) {
        const apelido = exigirProjeto(casa, projeto)
        if (!ehTexto(assunto) || !assunto.trim()) throw new Error('assunto: escreva o título da atividade, numa linha. Nada foi aberto.')
        if (!ehTexto(corpoDoPedido)) throw new Error('texto: escreva o corpo do pedido. Nada foi aberto.')
        const titulo = assunto.trim()
        // O teto do assunto é do formato novo: a sessão antiga mandou o `pedido` inteiro e não conhece o campo, então a primeira linha
        // comprida dela passa como passava (a web corta o nome da atividade por conta própria).
        if (/[\r\n]/.test(titulo) || (!formatoAntigo && titulo.length > MAX_ASSUNTO_DO_PEDIDO))
          throw new Error(`assunto: uma linha só, de até ${MAX_ASSUNTO_DO_PEDIDO} caracteres (o resto vai em texto). Nada foi aberto.`)
        // O resumo é do cartão de permissão e fica só nele (a web recebe o pedido sem ele). Formato antigo (`pedido`) não o tem.
        if (!formatoAntigo) {
          const curto = ehTexto(resumo) ? resumo.normalize('NFC').trim() : ''
          if (curto.length < MIN_RESUMO_DO_PEDIDO || curto.length > MAX_RESUMO_DO_PEDIDO)
            throw new Error(
              `resumo: escreva de ${MIN_RESUMO_DO_PEDIDO} a ${MAX_RESUMO_DO_PEDIDO} caracteres (tem ${curto.length}): 2 a 3 frases em palavras simples, sem apelido interno, do que a atividade vai fazer e do que NÃO vai fazer. É o que o Jean lê primeiro no cartão. Nada foi aberto.`
            )
        }
        // O pedido que a web recebe: o título e, depois de uma linha em branco, o corpo. Os tetos de sempre valem para ele montado.
        const texto = corpoDoPedido.trim() ? `${titulo}\n\n${corpoDoPedido.trim()}` : titulo
        if (/^\/exec-(spec|plan)\b/i.test(texto))
          throw new Error(
            'pedido: não comece com /exec-spec nem /exec-plan. A conversa manda o PEDIDO; quem escreve a SPEC é a PO de dentro da atividade (decisão do Jean, 02/12). Tire a linha do comando e mande o pedido em texto. Nada foi aberto.'
          )
        if (texto.length < MIN_PEDIDO_DA_ATIVIDADE)
          throw new Error(
            `pedido: curto demais (${texto.length} caracteres entre assunto e texto; o mínimo é ${MIN_PEDIDO_DA_ATIVIDADE}). Diga o que o Jean quer e por quê. Nada foi aberto.`
          )
        if (texto.length > MAX_PEDIDO_DA_ATIVIDADE)
          throw new Error(
            `pedido: passa do limite de ${MAX_PEDIDO_DA_ATIVIDADE} caracteres (tem ${texto.length}, entre assunto e texto). O pedido diz o que e por quê; o detalhe a PO e a Arquiteta leem no código. Nada foi aberto.`
          )
        // Atividade aberta no projeto errado roda e gasta no repositório errado: a pasta da sessão diz qual é o projeto dela.
        const daSessao = projetoDaSessao()
        if (daSessao && daSessao !== apelido && outroProjeto !== true)
          throw new Error(
            `Esta sessão roda na pasta do projeto ${daSessao} e o pedido é para ${apelido}. Nada foi aberto. Se é mesmo em ${apelido}, confirme com o Jean e chame de novo com confirmar_outro_projeto: true.`
          )
        const ondeAbrir = ondeDoPedido(!!executorDe(casa, apelido), onde, 'Nada foi aberto.')
        const cardAbrir = cardDoPedido(card, 'Nada foi aberto.')
        // `semConversa` (05/12, decisão do Jean): a atividade aberta pela conversa nasce SEM o chat da atividade na web. Quem lê o
        // cartão, recomenda e mostra é esta sessão; o chat seria a segunda avaliação, com custo por atividade.
        const { ok, corpo, mensagem } = await chamarAWeb(
          `/api/projetos/${apelido}/atividades`,
          { pedido: texto, semConversa: true, ...(ondeAbrir ? { onde: ondeAbrir } : {}), ...(cardAbrir ? { card: cardAbrir } : {}) },
          {
            oQue: 'abrir atividade',
            comoConferir: 'veja com listar_atividades se a atividade nasceu'
          }
        )
        if (!ok) throw new Error(`A plataforma não abriu a atividade: ${mensagem} Nada foi aberto.`)
        if (corpo.onboarding === true) {
          return {
            iniciada: false,
            projeto: apelido,
            naFila: true,
            oQueAconteceAgora:
              'Este projeto ainda não tem a documentação (.IA): a plataforma abriu primeiro a atividade de onboarding, e o pedido ficou na fila para rodar depois dela. Acompanhe com listar_atividades e esperando_voce.'
          }
        }
        return soOQueTemNaResposta({
          iniciada: true,
          projeto: apelido,
          atividade: ehTexto(corpo.slug) ? corpo.slug : undefined,
          titulo: titulo.slice(0, 120),
          pista: corpo.pista === 'vps' || corpo.pista === 'instancia' ? corpo.pista : undefined,
          pistaPor: ehTexto(corpo.pistaPor) ? corpo.pistaPor : undefined,
          card: cardAbrir,
          autor: 'jean',
          via: VIA,
          oQueAconteceAgora:
            `A atividade está aberta e a Arquiteta já subiu, sem o chat da web: quem acompanha é esta sessão. A PO lê o pedido e escreve a SPEC, ou pergunta o que faltar.${frasePista(corpo)}`,
          proximoPasso: ehTexto(corpo.slug) ? comoEsperarOCartao(corpo.slug) : undefined
        })
      }
    },
    {
      // 18/12: começar uma atividade REGISTRADA (anotada para depois pela Arquiteta). Em projeto com executor a web lança uma
      // instância própria para ela e o slug que passa a rodar vem na resposta; por isso o próximo passo usa o slug DEVOLVIDO.
      name: 'Assumir_Atividade',
      aposentados: ['prova'], // ver o comentário de `Iniciar_Atividade`
      title: 'Assumir Atividade',
      grava: true,
      description:
        'GRAVA em nome do Jean e COMEÇA uma atividade que estava só REGISTRADA (anotada para depois, esperando a vez): ela sai de "registrada" e passa a rodar e a gastar na hora, com a PO partindo do rascunho da SPEC. Use quando o Jean pedir para começá-la. Recusa o que não está registrada, o projeto que já tem atividade viva ou chegou ao teto, e o executor fora do ar; a recusa da plataforma vem no erro, e nada começa. `assunto`: copie de listar_atividades; a plataforma o confere, recusa se mudar e acha a atividade por ele (com dois iguais ela pede `protocolo`, o nome da atividade). Projeto com executor: NÃO escolha a pista e NÃO pergunte ao Jean onde rodar; deixe `onde` de fora e a plataforma escolhe (a instância, em paralelo, se o teto tem vaga; senão a VPS, uma por vez). `onde: "vps"` só quando a atividade precisa de preview (é a única coisa que a instância ainda recusa); `onde: "instancia"` só quando o Jean pedir de propósito. Com as duas pistas ocupadas a plataforma recusa e a recusa diz o que ocupa cada uma: conte ao Jean, sem perguntar onde começar. Com o executor fora do ar ou a instância no teto a plataforma começa na VPS e a resposta diz (`pista`, `pistaPor`): informe ao Jean em que pista começou.',
      // Os campos em ordem alfabética: é a ordem em que o cartão de permissão os mostra (assunto primeiro; o `protocolo`, só quando mandado, por último).
      inputSchema: {
        type: 'object',
        properties: {
          assunto: { type: 'string', description: DESCRICAO_DO_ASSUNTO_DA_ATIVIDADE },
          onde: {
            type: 'string',
            enum: ONDE_DA_ATIVIDADE,
            description:
              'Normalmente OMITA: a plataforma escolhe a pista. "vps" só quando a atividade precisa de preview (a instância ainda o recusa); "instancia" só quando o Jean pedir de propósito. Nunca pergunte ao Jean onde rodar. Em projeto sem executor é ignorado.'
          },
          protocolo: { type: 'string', description: DESCRICAO_DO_PROTOCOLO_DA_ATIVIDADE }
        },
        required: ['assunto'],
        additionalProperties: false
      },
      adaptar: adaptarDaAtividade(),
      async executar({ assunto, onde, protocolo } = {}, { formatoAntigo = false } = {}) {
        const atividade = atividadeDaChamada(casa, protocolo, assunto, ['registrada'], 'registrada', 'Nada foi começado.')
        const achada = lerAtividade(casa, atividade)
        if (!achada)
          throw new Error(
            `A atividade ${atividade} não existe. Veja os nomes com listar_atividades. Nada foi começado.`
          )
        conferirAssunto(achada, atividade, assunto, formatoAntigo, 'Nada foi começado.')
        const situacao = situacaoDe(achada.a, achada.raiz)
        if (situacao !== 'registrada')
          throw new Error(
            `A atividade ${atividade} não está registrada (${situacao === 'viva' ? `já está em andamento, estado ${achada.a.estado}` : `está fechada, estado ${achada.a.estado}`}): só se assume a que está esperando. Nada foi começado.`
          )
        const ondeAssumir = ondeDoPedido(
          ehTexto(achada.a.apelido) && !!executorDe(casa, achada.a.apelido),
          onde,
          'Nada foi começado.'
        )
        const { ok, corpo, mensagem } = await chamarAWeb(
          `/api/atividades/${atividade}/assumir`,
          { ...(ondeAssumir ? { onde: ondeAssumir } : {}) },
          {
            oQue: 'assumir a atividade registrada',
            comoConferir: 'veja com listar_atividades se ela saiu de "registrada"'
          }
        )
        if (!ok) throw new Error(`A atividade não foi começada: ${mensagem} Nada foi começado.`)
        // O slug não muda ao assumir: o cartão é o da registrada PEDIDA. Sem executor a web pode devolver em `atividade` o slug da casca
        // `recebida` (o pedido de assumir), que fecha como respondida em segundos: esperar por ela terminaria em `fim` e a sessão perderia a atividade.
        const casca =
          ehTexto(corpo.atividade) && SLUG_DE_ATIVIDADE_RE.test(corpo.atividade) && corpo.atividade !== atividade
            ? corpo.atividade
            : undefined
        return soOQueTemNaResposta({
          iniciada: true,
          atividade,
          projeto: ehTexto(corpo.projeto) ? corpo.projeto : undefined,
          titulo: ehTexto(corpo.titulo) ? corpo.titulo : undefined,
          casca,
          pista: corpo.pista === 'vps' || corpo.pista === 'instancia' ? corpo.pista : undefined,
          pistaPor: ehTexto(corpo.pistaPor) ? corpo.pistaPor : undefined,
          autor: 'jean',
          via: VIA,
          oQueAconteceAgora: `A atividade registrada começou: a Arquiteta subiu, a PO parte do rascunho da SPEC e quem acompanha é esta sessão.${casca ? ` O pedido de assumir entrou como uma atividade-casca (${casca}) que fecha sozinha: ignore-a.` : ''}${frasePista(corpo)}`,
          proximoPasso: comoEsperarOCartao(atividade)
        })
      }
    },
    ...respostasDeCartao,
    {
      // 05/12 (pedido do Jean em 02/12: os cartões da Mikoshi na conversa do Claude, com opções, comentário, aprovar e devolver, e a
      // recomendação da sessão). A resposta é gravada pela web (`POST /api/atividades/<slug>/responder`), com as mesmas conferências
      // do cartão da tela; aqui se confere antes o que dá para conferir sem ela, para a recusa sair ANTES do cartão de permissão.
      name: 'responder_cartao',
      // 24/12/2026: substituída pelas nove ferramentas de `ferramentasDeResposta` (Aprovar_*, Devolver_*, Responder_Pergunta). Fica ATENDIDA
      // e fora do `tools/list` para a sessão aberta antes da mudança, que guarda a lista antiga e continua chamando por este nome, com
      // atividade em andamento. Sai depois que as sessões antigas acabarem.
      oculta: true,
      title: 'Responder cartão',
      grava: true,
      description:
        'GRAVA em nome do Jean a resposta ao cartão aberto de uma atividade (ok de SPEC, plano, merge ou conclusão, ou uma pergunta). Antes: leia o cartão (ver_atividade) e o que ele cita (ler_documento). Na MESMA fala da chamada, e antes dela, escreva ao Jean, em poucas linhas, o que o cartão pede e a sua recomendação com o porquê, também quando foi a espera em segundo plano que acordou você: sem isso ele só vê o cartão de permissão. `porque` repete isso em 1 a 3 frases: é o que ele lê no cartão de permissão, e não é gravado. O ok (aprovar ou devolver) é dado UMA vez, no cartão de permissão desta chamada: chame já com a decisão que você recomenda e, se ele negar, pergunte o que ele quer; nunca pergunte o ok antes, em cartão de pergunta. Se o cartão traz `perguntarAssim` (opções, ou perguntas da SPEC), abra antes esse cartão de pergunta com AskUserQuestion, como veio, só para as perguntas, e grave o que ele escolheu. `cartao` é o `id` do cartão que você leu: se outro abriu no lugar, a ferramenta recusa. Ok (tipo gate-*): `decisao` "aprovar" ou "devolver"; devolver exige `comentario` dizendo o que mudar; `respostas` leva a opção de cada pergunta da SPEC ({"<id>": "<rótulo>"}). Pergunta: `opcao` (o rótulo exato) e/ou `texto`. Nunca aprove merge ou conclusão sem ter lido o cartão inteiro. Depois de responder, siga o `proximoPasso`.',
      inputSchema: {
        type: 'object',
        properties: {
          atividade: { type: 'string', description: 'Nome (slug) da atividade dona do cartão.' },
          cartao: {
            type: 'string',
            description: 'O `id` do cartão, como ver_atividade o devolve.'
          },
          porque: {
            type: 'string',
            description: `O que o cartão pede e por que esta resposta, em 1 a 3 frases (de ${MIN_PORQUE_DO_CARTAO} a ${MAX_PORQUE_DO_CARTAO} caracteres). É o que o Jean lê no cartão de permissão antes de clicar; não vai para a atividade.`
          },
          decisao: {
            type: 'string',
            enum: ['aprovar', 'devolver'],
            description: 'Só para pedido de ok.'
          },
          comentario: {
            type: 'string',
            description: `Só para pedido de ok: o que mudar (obrigatório ao devolver) ou uma nota ao aprovar. Até ${MAX_RESPOSTA_DO_CARTAO} caracteres.`
          },
          respostas: {
            type: 'object',
            description:
              'Só no ok da SPEC com perguntas: {"<id da pergunta>": "<rótulo da opção escolhida, ou o texto do Jean>"}.',
            additionalProperties: { type: 'string' }
          },
          opcao: {
            type: 'string',
            description: 'Só para pergunta: o rótulo exato da opção escolhida.'
          },
          texto: {
            type: 'string',
            description: `Só para pergunta: a resposta do Jean em texto, sozinha ou junto da opção. Até ${MAX_RESPOSTA_DO_CARTAO} caracteres.`
          }
        },
        required: ['atividade', 'cartao', 'porque'],
        additionalProperties: false
      },
      async executar({
        atividade,
        cartao,
        porque,
        decisao,
        comentario,
        respostas,
        opcao,
        texto
      } = {}) {
        if (!ehTexto(atividade) || !SLUG_DE_ATIVIDADE_RE.test(atividade))
          throw new Error(
            `atividade inválida: ${JSON.stringify(atividade)}. Use o nome que ver_atividade devolve`
          )
        const achada = lerAtividade(casa, atividade)
        if (!achada)
          throw new Error(
            `a atividade ${atividade} não existe. Use listar_atividades para ver os nomes`
          )
        if (!ehTexto(cartao) || !cartao.trim())
          throw new Error('cartao: diga o id do cartão que você leu (ver_atividade)')
        const aberto = ehTexto(achada.a.apelido) ? cartaoDoProjeto(casa, achada.a.apelido, Date.now(), atividade) : null
        if (!aberto || aberto.atividade !== atividade)
          throw new Error(
            `A atividade ${atividade} não tem cartão aberto agora: ele pode já ter sido respondido, aqui ou na web. Nada foi gravado. Confira com ver_atividade.`
          )
        if (aberto.id !== cartao.trim())
          throw new Error(
            `O cartão aberto de ${atividade} não é mais o ${cartao.trim()}: agora é o ${aberto.id} (${aberto.pede ?? aberto.tipo}). Nada foi gravado. Leia o cartão novo com ver_atividade e apresente-o ao Jean antes de responder.`
          )
        // 05/12 (segundo cartão do Laboratório): acordada pela espera, a sessão chamou a ferramenta sem escrever nada antes, e o
        // cartão de permissão mostrava só "decisao: aprovar". O porquê vai na entrada para o cartão de permissão se explicar sozinho.
        // Fica só nele: a resposta gravada é do Jean, e a razão é da sessão.
        const razao = ehTexto(porque) ? porque.trim() : ''
        if (razao.length < MIN_PORQUE_DO_CARTAO || razao.length > MAX_PORQUE_DO_CARTAO)
          throw new Error(
            `porque: diga em 1 a 3 frases (de ${MIN_PORQUE_DO_CARTAO} a ${MAX_PORQUE_DO_CARTAO} caracteres) o que o cartão pede e por que esta resposta; é o que o Jean lê no cartão de permissão. Nada foi gravado.`
          )
        const limpo = (v, nome) => {
          if (v === undefined || v === null) return undefined
          if (!ehTexto(v)) throw new Error(`${nome}: tem de ser texto`)
          const t = v.trim()
          if (t.length > MAX_RESPOSTA_DO_CARTAO)
            throw new Error(
              `${nome}: passa do limite de ${MAX_RESPOSTA_DO_CARTAO} caracteres (tem ${t.length}). Nada foi gravado.`
            )
          return t || undefined
        }
        const nota = limpo(comentario, 'comentario')
        const livre = limpo(texto, 'texto')
        const ehOk = /^gate-/.test(aberto.tipo ?? '')
        let pedido
        if (ehOk) {
          if (opcao !== undefined || livre !== undefined)
            throw new Error(
              `Este cartão é ${aberto.pede ?? 'um pedido de ok'}: responde-se com decisao ("aprovar" ou "devolver") e, se preciso, comentario. opcao e texto são de cartão de pergunta. Nada foi gravado.`
            )
          if (decisao !== 'aprovar' && decisao !== 'devolver')
            throw new Error(
              `decisao: este cartão é ${aberto.pede ?? 'um pedido de ok'} e pede "aprovar" ou "devolver". Nada foi gravado.`
            )
          if (decisao === 'devolver' && !nota)
            throw new Error(
              'comentario: para devolver, diga o que está errado ou faltando; é o que quem pediu o ok usa para refazer. Nada foi gravado.'
            )
          if (
            respostas !== undefined &&
            (respostas === null || typeof respostas !== 'object' || Array.isArray(respostas))
          )
            throw new Error(
              'respostas: tem de ser um objeto {"<id da pergunta>": "<resposta>"}. Nada foi gravado.'
            )
          const doCartao = new Set((aberto.perguntasDaSpec ?? []).map((q) => q.id))
          const estranhas = Object.keys(respostas ?? {}).filter((k) => !doCartao.has(k))
          if (estranhas.length)
            throw new Error(
              `respostas: ${estranhas.join(', ')} não é pergunta deste cartão (${[...doCartao].join(', ') || 'ele não tem perguntas da SPEC'}). Nada foi gravado.`
            )
          // O cartão de pergunta do Claude marca a opção recomendada com "(Recomendado)"; a Mikoshi conhece o rótulo sem a marca.
          const rotulosDe = (id) =>
            ((aberto.perguntasDaSpec ?? []).find((q) => q.id === id)?.opcoes ?? [])
              .map((o) => (ehTexto(o) ? o : o?.rotulo))
              .filter(ehTexto)
          const semMarca = Object.fromEntries(
            Object.entries(respostas ?? {}).map(([id, v]) => [
              id,
              ehTexto(v) && rotulosDe(id).includes(semMarcaDaRecomendada(v))
                ? semMarcaDaRecomendada(v)
                : v
            ])
          )
          pedido = {
            tipo: 'gate',
            perguntaId: aberto.id,
            // A web chama de "reprovar" o que o cartão mostra ao Jean como "devolver".
            decisao: decisao === 'aprovar' ? 'aprovar' : 'reprovar',
            ...(nota ? { comentario: nota } : {}),
            ...(Object.keys(semMarca).length ? { respostas: semMarca } : {})
          }
        } else {
          if (decisao !== undefined || nota !== undefined || respostas !== undefined)
            throw new Error(
              'Este cartão é uma pergunta, não um pedido de ok: responde-se com opcao (o rótulo exato) e/ou texto. Nada foi gravado.'
            )
          const rotulos = (Array.isArray(aberto.opcoes) ? aberto.opcoes : [])
            .map((o) => (ehTexto(o) ? o : o?.rotulo))
            .filter(ehTexto)
          const comoVeio = limpo(opcao, 'opcao')
          // A marca "(Recomendado)" do cartão de pergunta do Claude pode vir junto: vale o rótulo sem ela.
          const escolhida =
            comoVeio !== undefined &&
            !rotulos.includes(comoVeio) &&
            rotulos.includes(semMarcaDaRecomendada(comoVeio))
              ? semMarcaDaRecomendada(comoVeio)
              : comoVeio
          if (escolhida !== undefined && !rotulos.includes(escolhida))
            throw new Error(
              `opcao: "${escolhida}" não é uma das opções deste cartão. As opções são: ${rotulos.map((r) => `"${r}"`).join(', ') || '(nenhuma: responda com texto)'}. Nada foi gravado.`
            )
          if (escolhida === undefined && livre === undefined)
            throw new Error(
              'Escolha uma das opções (opcao) ou escreva a resposta do Jean (texto). Nada foi gravado.'
            )
          pedido = {
            tipo: 'pergunta',
            perguntaId: aberto.id,
            ...(escolhida !== undefined ? { opcao: escolhida } : {}),
            ...(livre !== undefined ? { texto: livre } : {})
          }
        }
        const { ok, mensagem } = await chamarAWeb(
          `/api/atividades/${atividade}/responder`,
          pedido,
          {
            oQue: 'responder cartão',
            comoConferir: 'veja com ver_atividade se o cartão ainda está aberto'
          }
        )
        if (!ok)
          throw new Error(`A plataforma não gravou a resposta: ${mensagem} Nada foi gravado.`)
        return soOQueTemNaResposta({
          respondido: true,
          atividade,
          cartao: aberto.id,
          pedia: aberto.pede ?? aberto.tipo,
          decisao: ehOk ? decisao : undefined,
          comentario: ehOk ? nota : undefined,
          respostas: ehOk && pedido.respostas ? pedido.respostas : undefined,
          opcao: ehOk ? undefined : pedido.opcao,
          texto: ehOk ? undefined : pedido.texto,
          autor: 'jean',
          via: VIA,
          oQueAconteceAgora: 'A resposta foi entregue a quem perguntou, e a atividade segue.',
          proximoPasso: comoEsperarOCartao(atividade)
        })
      }
    },
    {
      name: 'Mandar_Recado',
      title: 'Mandar Recado',
      grava: true,
      description:
        'GRAVA em nome do Jean um recado para a Arquiteta de uma atividade EM ANDAMENTO: uma orientação ou correção no meio do caminho, que não é resposta de cartão. Não interrompe nada: ela lê na próxima volta (ao chamar a próxima ferramenta); se estiver parada esperando um cartão, só lê depois que ele for respondido. Cabe um recado por vez: com um ainda não lido, a plataforma recusa. `assunto`: copie de ver_atividade; a plataforma o confere, recusa se mudar e acha a atividade por ele (com dois iguais ela pede `protocolo`, o nome da atividade). `mensagem` são as palavras do Jean, como ele disse nesta conversa; escreva-a na fala antes de chamar. Para responder um cartão aberto são Aprovar_*, Devolver_* e Responder_Pergunta; para parar a atividade é Cancelar_Atividade.',
      inputSchema: {
        type: 'object',
        properties: {
          assunto: { type: 'string', description: DESCRICAO_DO_ASSUNTO_DA_ATIVIDADE },
          mensagem: {
            type: 'string',
            description: `O recado, nas palavras do Jean. Até ${MAX_RESPOSTA_DO_CARTAO} caracteres.`
          },
          protocolo: { type: 'string', description: DESCRICAO_DO_PROTOCOLO_DA_ATIVIDADE }
        },
        required: ['assunto', 'mensagem'],
        additionalProperties: false
      },
      adaptar: adaptarDaAtividade({ textoVira: 'mensagem' }),
      async executar({ assunto, mensagem: texto, protocolo } = {}, { formatoAntigo = false } = {}) {
        const atividade = atividadeDaChamada(casa, protocolo, assunto, ['viva'], 'em andamento', 'Nada foi gravado.')
        if (!ehTexto(texto) || !texto.trim())
          throw new Error('mensagem: escreva o recado, nas palavras do Jean. Nada foi gravado.')
        const recado = texto.trim()
        if (recado.length > MAX_RESPOSTA_DO_CARTAO)
          throw new Error(
            `mensagem: passa do limite de ${MAX_RESPOSTA_DO_CARTAO} caracteres (tem ${recado.length}). Nada foi gravado.`
          )
        const achada = lerAtividade(casa, atividade)
        if (!achada)
          throw new Error(
            `A atividade ${atividade} não existe. Veja os nomes com listar_atividades. Nada foi gravado.`
          )
        conferirAssunto(achada, atividade, assunto, formatoAntigo, 'Nada foi gravado.')
        const { ok, corpo, mensagem } = await chamarAWeb(
          `/api/atividades/${atividade}/recado`,
          { texto: recado },
          {
            oQue: 'mandar recado',
            comoConferir: 'veja com ver_atividade como a atividade está'
          }
        )
        if (!ok) throw new Error(`O recado não foi entregue: ${mensagem} Nada foi gravado.`)
        return soOQueTemNaResposta({
          entregue: true,
          atividade,
          recado,
          autor: 'jean',
          via: VIA,
          oQueAconteceAgora: corpo.mensagem,
          esperaUmCartaoAntes: corpo.esperaResposta === true ? true : undefined
        })
      }
    },
    {
      name: 'Cancelar_Atividade',
      title: 'Cancelar Atividade',
      grava: true,
      description:
        'CANCELA uma atividade em nome do Jean, só quando ele pedir. Se ela está EM ANDAMENTO, o pedido vai à Arquiteta, que é quem cancela: ela fecha a fase, a branch e o preview na próxima volta (não é na hora; se estiver parada num cartão, só depois que ele for respondido). Se está só REGISTRADA (anotada para depois, nada rodou), sai na hora para o histórico como cancelada. Atividade já fechada é recusada. `assunto`: copie de ver_atividade; a plataforma o confere, recusa se mudar e acha a atividade por ele (com dois iguais ela pede `protocolo`, o nome da atividade). `motivo` é o porquê, nas palavras do Jean: vai para a Arquiteta e é o que ele lê no cartão de permissão. Cancelar não desfaz o que já foi mergeado.',
      inputSchema: {
        type: 'object',
        properties: {
          assunto: { type: 'string', description: DESCRICAO_DO_ASSUNTO_DA_ATIVIDADE },
          motivo: {
            type: 'string',
            description: `Por que cancelar, nas palavras do Jean (de ${MIN_MOTIVO_DO_CANCELAMENTO} a ${MAX_TEXTO} caracteres).`
          },
          protocolo: { type: 'string', description: DESCRICAO_DO_PROTOCOLO_DA_ATIVIDADE }
        },
        required: ['assunto', 'motivo'],
        additionalProperties: false
      },
      adaptar: adaptarDaAtividade(),
      async executar({ assunto, motivo, protocolo } = {}, { formatoAntigo = false } = {}) {
        const atividade = atividadeDaChamada(casa, protocolo, assunto, ['viva', 'registrada'], 'registrada ou em andamento', 'Nada foi cancelado.')
        const porque = ehTexto(motivo) ? motivo.trim() : ''
        if (porque.length < MIN_MOTIVO_DO_CANCELAMENTO || porque.length > MAX_TEXTO)
          throw new Error(
            `motivo: diga por que cancelar, nas palavras do Jean (de ${MIN_MOTIVO_DO_CANCELAMENTO} a ${MAX_TEXTO} caracteres). Nada foi cancelado.`
          )
        const achada = lerAtividade(casa, atividade)
        if (!achada)
          throw new Error(
            `A atividade ${atividade} não existe. Veja os nomes com listar_atividades. Nada foi cancelado.`
          )
        conferirAssunto(achada, atividade, assunto, formatoAntigo, 'Nada foi cancelado.')
        const situacao = situacaoDe(achada.a, achada.raiz)
        if (situacao === 'fechada')
          throw new Error(
            `A atividade ${atividade} já está fechada (${achada.a.estado}): não há o que cancelar.`
          )
        if (situacao === 'registrada') {
          const { ok, mensagem } = await chamarAWeb(
            `/api/atividades/${atividade}/cancelar`,
            {},
            {
              oQue: 'cancelar atividade',
              comoConferir: 'veja com ver_atividade se ela foi cancelada'
            }
          )
          if (!ok) throw new Error(`A atividade não foi cancelada: ${mensagem}`)
          return {
            cancelada: true,
            atividade,
            estava: 'registrada',
            oQueAconteceAgora: 'Ela não chegou a rodar e foi para o histórico como cancelada.',
            autor: 'jean',
            via: VIA
          }
        }
        const { ok, corpo, mensagem } = await chamarAWeb(
          `/api/atividades/${atividade}/pedir-cancelamento`,
          { motivo: porque },
          {
            oQue: 'pedir o cancelamento',
            comoConferir: 'veja com ver_atividade se ela ainda está em andamento'
          }
        )
        if (!ok)
          throw new Error(
            `O pedido de cancelamento não foi entregue: ${mensagem} Nada foi cancelado.`
          )
        return soOQueTemNaResposta({
          pedidoEntregue: true,
          cancelada: false,
          atividade,
          estava: achada.a.estado,
          motivo: porque,
          autor: 'jean',
          via: VIA,
          oQueAconteceAgora: `${corpo.mensagem} Quem cancela é a Arquiteta: a atividade só aparece como cancelada depois que ela fechar a fase, a branch e o preview.`,
          esperaUmCartaoAntes: corpo.esperaResposta === true ? true : undefined,
          proximoPasso: comoEsperarOCartao(atividade)
        })
      }
    },
    {
      name: 'Derrubar_Preview',
      title: 'Derrubar Preview',
      grava: true,
      description:
        'DERRUBA o preview (o sistema de demonstração) que uma atividade subiu, com o ok do Jean no cartão de permissão. Só quando ele pedir: quem estiver olhando a tela do preview perde o acesso, e a QA que ainda for provar por ele precisa subi-lo de novo. Não mexe no código nem na atividade. `assunto`: copie de ver_atividade; a plataforma o confere, recusa se mudar e acha a atividade por ele (com dois iguais ela pede `protocolo`, o nome da atividade). `porque` diz em 1 a 3 frases por que derrubar: é o que ele lê no cartão.',
      inputSchema: {
        type: 'object',
        properties: {
          assunto: { type: 'string', description: DESCRICAO_DO_ASSUNTO_DA_ATIVIDADE },
          porque: {
            type: 'string',
            description: `Por que derrubar o preview agora, em 1 a 3 frases (de ${MIN_PORQUE_DO_CARTAO} a ${MAX_PORQUE_DO_CARTAO} caracteres).`
          },
          protocolo: { type: 'string', description: DESCRICAO_DO_PROTOCOLO_DA_ATIVIDADE }
        },
        required: ['assunto', 'porque'],
        additionalProperties: false
      },
      adaptar: adaptarDaAtividade(),
      async executar({ assunto, porque, protocolo } = {}, { formatoAntigo = false } = {}) {
        const atividade = atividadeDaChamada(casa, protocolo, assunto, ['viva'], 'em andamento', 'Nada foi feito.')
        const razao = ehTexto(porque) ? porque.trim() : ''
        if (razao.length < MIN_PORQUE_DO_CARTAO || razao.length > MAX_PORQUE_DO_CARTAO)
          throw new Error(
            `porque: diga em 1 a 3 frases (de ${MIN_PORQUE_DO_CARTAO} a ${MAX_PORQUE_DO_CARTAO} caracteres) por que derrubar o preview; é o que o Jean lê no cartão de permissão. Nada foi feito.`
          )
        const achada = lerAtividade(casa, atividade)
        if (!achada)
          throw new Error(
            `A atividade ${atividade} não existe. Veja os nomes com listar_atividades. Nada foi feito.`
          )
        conferirAssunto(achada, atividade, assunto, formatoAntigo, 'Nada foi feito.')
        const { ok, corpo, mensagem } = await chamarAWeb(
          `/api/atividades/${atividade}/preview/derrubar`,
          {},
          {
            oQue: 'derrubar o preview',
            comoConferir: 'veja com ver_atividade se o preview ainda aparece'
          }
        )
        if (!ok) throw new Error(`O preview não foi derrubado: ${mensagem}`)
        return {
          atividade,
          derrubado: corpo.derrubado === true,
          oQueAconteceAgora:
            corpo.derrubado === true
              ? 'O preview caiu.'
              : 'Esta atividade não tinha preview de pé: nada mudou.'
        }
      }
    },
    {
      name: 'Responder_PO',
      title: 'Responder PO',
      grava: true,
      description:
        'GRAVA em nome do Jean. Responde às perguntas (ou à proposta de divisão) que a PO deixou numa task parada em "espera você": registra a resposta como comentário do Jean e devolve a task à fila da PO, que roda de novo sozinha e lê a resposta. `resposta` é o que o Jean disse nesta conversa, nas palavras dele, cobrindo cada pergunta (para a divisão: "sim" ou o ajuste). Só chame depois de ele dar a resposta; nunca responda por ele. Leia a task com ver_task antes e copie dela o `assunto`, que a plataforma confere. Não serve para cartão de atividade (SPEC, plano, merge): esse se responde na web.',
      inputSchema: {
        type: 'object',
        properties: {
          assunto: { type: 'string', description: DESCRICAO_DO_ASSUNTO_DA_TASK },
          id: { type: 'string', description: 'Id da task que espera a resposta (ex.: T3).' },
          projeto: { type: 'string', description: 'Apelido do projeto (ex.: rein).' },
          resposta: {
            type: 'string',
            description: `A resposta do Jean, nas palavras dele, de 1 a ${MAX_TEXTO} caracteres.`
          }
        },
        required: ['assunto', 'id', 'projeto', 'resposta'],
        additionalProperties: false
      },
      adaptar: adaptarDaTask(),
      executar({ assunto, projeto, id, resposta } = {}, { formatoAntigo = false } = {}) {
        const apelido = exigirProjeto(casa, projeto)
        const base = { home: casa, apelido, id: exigirId(id) }
        const texto = exigirTexto(resposta, 'resposta')
        const lida = lerTask(base)
        if (!lida.ok) throw new Error(`${lida.erro}.${dicaDeCard(casa, apelido, id)}`)
        const task = lida.task
        conferirAssuntoDaTask(task, assunto, formatoAntigo, 'Nada foi gravado.')
        const exibido = statusAtual(task, { home: casa })
        // A mesma regra da web (`responderAPo`): só a task parada NA PO. O "espera você" que vem de uma atividade
        // correndo é um cartão da Arquiteta, e responder a PO ali devolveria à fila uma task que está executando.
        const correndo = atividadeCorrendo(casa, task)
        if (correndo && exibido === 'espera-voce') {
          throw new Error(
            `A task ${id} tem a atividade ${correndo} correndo: o que ela espera do Jean é um cartão da atividade (ok de SPEC, plano ou merge), não perguntas da PO. Esse cartão se responde na web da Mikoshi.`
          )
        }
        if (task.status !== 'espera-voce' || exibido !== 'espera-voce' || correndo) {
          throw new Error(
            `A task ${id} não está esperando resposta à PO: o status dela é "${exibido}". Responder_PO só vale para task em "espera você" com perguntas da PO; para deixar um comentário, use Comentar_Task.`
          )
        }
        const comentou = comentar({ ...base, de: 'jean', texto, via: VIA })
        if (!comentou.ok) throw new Error(`não gravei a resposta: ${comentou.erro}`)
        const voltou = mudarStatus({ ...base, para: 'nova' })
        if (!voltou.ok) {
          // O comentário já está no disco: dizer isso evita a resposta gravada duas vezes e a PO lendo as duas.
          throw new Error(
            `A resposta ficou registrada como comentário do Jean, mas a task não voltou a "nova" (${voltou.erro}). NÃO envie a resposta de novo; avise o Jean para devolver a task à PO pela web.`
          )
        }
        return {
          gravado: true,
          projeto: apelido,
          id,
          autor: 'jean',
          via: VIA,
          resposta: texto,
          status: 'nova',
          oQueAconteceAgora:
            'A PO pega a task de novo sozinha (a fila roda de poucos em poucos minutos) e lê esta resposta: a task vai a "aberta" com a SPEC, ou volta a "espera você" se sobrar dúvida. Confira depois com ver_task.',
          ...refazerIndice({ home: casa, apelido })
        }
      }
    },
    {
      name: 'Mudar_Status_da_Task',
      title: 'Mudar Status da Task',
      grava: true,
      description: `GRAVA em nome do Jean o status de uma task, só quando ele pedir. \`para\` é um dos que a tela oferece: ${STATUS_QUE_O_JEAN_MUDA.join(', ')}. Os outros ("aberta", "executando", "espera-voce", "erro") são da plataforma e não se mudam por aqui. \`motivo\` (até ${MAX_MOTIVO_DO_STATUS} caracteres) vai só com "bloqueada" ou "cancelada", nas palavras dele. Copie de ver_task o \`assunto\`, que a plataforma confere. Finalizar ou cancelar a task não mexe na atividade ligada a ela: para parar uma atividade é Cancelar_Atividade.`,
      inputSchema: {
        type: 'object',
        properties: {
          assunto: { type: 'string', description: DESCRICAO_DO_ASSUNTO_DA_TASK },
          id: { type: 'string', description: 'O id da task (por exemplo 22143.1 ou T3).' },
          motivo: {
            type: 'string',
            description: `Só com "bloqueada" ou "cancelada": o porquê, nas palavras do Jean (até ${MAX_MOTIVO_DO_STATUS} caracteres).`
          },
          para: {
            type: 'string',
            enum: [...STATUS_QUE_O_JEAN_MUDA],
            description: 'O status novo.'
          },
          projeto: { type: 'string', description: 'O apelido do projeto.' }
        },
        required: ['assunto', 'id', 'para', 'projeto'],
        additionalProperties: false
      },
      adaptar: adaptarDaTask(),
      async executar({ assunto, projeto, id, para, motivo } = {}, { formatoAntigo = false } = {}) {
        const apelido = exigirProjeto(casa, projeto)
        exigirId(id)
        if (!STATUS_QUE_O_JEAN_MUDA.includes(para))
          throw new Error(
            `para: ${JSON.stringify(para)} não é um status que se muda por aqui. Use ${STATUS_QUE_O_JEAN_MUDA.join(', ')}. Nada foi gravado.`
          )
        const porque = ehTexto(motivo) && motivo.trim() ? motivo.trim() : undefined
        if (motivo !== undefined && motivo !== null && !ehTexto(motivo))
          throw new Error('motivo: tem de ser texto. Nada foi gravado.')
        if (porque && para !== 'bloqueada' && para !== 'cancelada')
          throw new Error(
            'motivo: vai só com "bloqueada" ou "cancelada". Para os outros status, registre com Comentar_Task. Nada foi gravado.'
          )
        if (porque && porque.length > MAX_MOTIVO_DO_STATUS)
          throw new Error(
            `motivo: passa do limite de ${MAX_MOTIVO_DO_STATUS} caracteres (tem ${porque.length}). Nada foi gravado.`
          )
        // Até 24/12/2026 esta ferramenta não lia a task (só a web a achava); lê agora para conferir o `assunto` que o Jean vê no cartão.
        // No formato antigo não há assunto a conferir, e quem decide se a task existe segue sendo a web (como era).
        if (!formatoAntigo) {
          const lida = lerTask({ home: casa, apelido, id })
          if (!lida.ok) throw new Error(`${lida.erro}.${dicaDeCard(casa, apelido, id)} Nada foi gravado.`)
          conferirAssuntoDaTask(lida.task, assunto, formatoAntigo, 'Nada foi gravado.')
        }
        const { ok, corpo, mensagem } = await chamarAWeb(
          `/api/projetos/${apelido}/tasks/${id}/status`,
          soOQueTemNaResposta({ para, motivo: porque }),
          { oQue: 'mudar o status da task', comoConferir: 'veja com ver_task o status que ficou' }
        )
        if (!ok) throw new Error(`O status da task ${id} não mudou: ${mensagem} Nada foi gravado.`)
        return soOQueTemNaResposta({
          gravado: true,
          projeto: apelido,
          id,
          statusAgora: corpo.task?.status ?? para,
          motivo: porque,
          autor: 'jean',
          via: VIA
        })
      }
    },
    {
      name: 'Comentar_Task',
      title: 'Comentar Task',
      grava: true,
      description:
        'GRAVA um comentário numa task. Com `autor: "jean"` (o padrão) é o que o Jean disse nesta conversa, nas palavras dele; com `autor: "chat"` é uma nota SUA (uma análise, um achado, um resumo do que foi combinado), que nunca é atribuída a ele. Não muda o status nem acorda a PO: para responder às perguntas dela use Responder_PO. Copie de ver_task o `assunto`, que a plataforma confere.',
      inputSchema: {
        type: 'object',
        properties: {
          assunto: { type: 'string', description: DESCRICAO_DO_ASSUNTO_DA_TASK },
          autor: {
            type: 'string',
            enum: ['jean', 'chat'],
            description: '"jean": palavras do Jean (padrão). "chat": nota sua, do assistente.'
          },
          id: {
            type: 'string',
            description: 'Id da task (ex.: T3, P4). Card do Azure não é task.'
          },
          projeto: { type: 'string', description: 'Apelido do projeto (ex.: rein).' },
          texto: { type: 'string', description: `O comentário, de 1 a ${MAX_TEXTO} caracteres.` }
        },
        required: ['assunto', 'id', 'projeto', 'texto'],
        additionalProperties: false
      },
      adaptar: adaptarDaTask(),
      executar({ assunto, projeto, id, texto, autor = 'jean' } = {}, { formatoAntigo = false } = {}) {
        const apelido = exigirProjeto(casa, projeto)
        const base = { home: casa, apelido, id: exigirId(id) }
        if (autor !== 'jean' && autor !== 'chat')
          throw new Error(
            `autor inválido: ${JSON.stringify(autor)}. Use "jean" (palavras do Jean) ou "chat" (nota sua)`
          )
        const corpo = exigirTexto(texto, 'texto')
        const lida = lerTask(base)
        if (!lida.ok) throw new Error(`${lida.erro}.${dicaDeCard(casa, apelido, id)} Nada foi gravado.`)
        conferirAssuntoDaTask(lida.task, assunto, formatoAntigo, 'Nada foi gravado.')
        const comentou = comentar({ ...base, de: autor, texto: corpo, via: VIA })
        if (!comentou.ok)
          throw new Error(
            `não gravei o comentário: ${comentou.erro}.${dicaDeCard(casa, apelido, id)}`
          )
        return {
          gravado: true,
          projeto: apelido,
          id,
          autor,
          via: VIA,
          texto: corpo,
          status: statusAtual(comentou.task, { home: casa }),
          ...refazerIndice({ home: casa, apelido })
        }
      }
    },
    {
      // 02/12 (DKT): projeto sem Azure não ganha task sozinho, e o Jean registra as dele "à mão". Pela conversa, é esta
      // ferramenta. A origem é `jean`, como na tela ("quem usa a tela é o dono"), com a marca de por onde chegou.
      name: 'Registrar_Task',
      title: 'Registrar Task',
      grava: true,
      description:
        'GRAVA em nome do Jean. Registra uma task nova num projeto: o que o Jean pediu nesta conversa para registrar. `assunto` é o título da task, uma linha com o que fazer (você o escreve: a task ainda não existe, não há o que copiar); `texto` (opcional) é o pedido dele inteiro, nas palavras dele, com o que ele contou do contexto (onde aparece, um exemplo, o número do chamado). A task fica registrada em "nova", para depois; a PO das tasks só a pega se estiver ligada (desde 02/12 está desligada). Não abre atividade: para executar agora, o caminho é Iniciar_Atividade. Só chame quando ele pedir para registrar; achado ou ideia sua não vira task por conta própria. Antes, confira com listar_tasks se já não existe uma task aberta para o mesmo assunto.',
      inputSchema: {
        type: 'object',
        properties: {
          assunto: {
            type: 'string',
            description: `O título da task: o que fazer, numa linha só, de 1 a ${MAX_TITULO} caracteres.`
          },
          pai: {
            type: 'string',
            description: 'Id da task-mãe, quando o Jean pediu uma subtarefa (ex.: T3, 22143).'
          },
          projeto: { type: 'string', description: 'Apelido do projeto (ex.: dkt, rein).' },
          texto: {
            type: 'string',
            description: `O pedido do Jean, nas palavras dele, com até ${MAX_PEDIDO} caracteres. Deixe de fora se ele só deu o título.`
          }
        },
        required: ['assunto', 'projeto'],
        additionalProperties: false
      },
      // 24/12/2026: `titulo` virou `assunto` e `pedido` virou `texto`, para a ordem alfabética do cartão ler título, pai, projeto e pedido.
      // A sessão aberta antes da mudança manda os nomes antigos; um nome novo que já veio não é pisado. O que se grava não muda.
      adaptar(argumentos) {
        if (!ehObjeto(argumentos) || (argumentos.titulo === undefined && argumentos.pedido === undefined)) return { argumentos }
        const { titulo, pedido, ...resto } = argumentos
        return {
          argumentos: {
            ...resto,
            ...(resto.assunto === undefined && titulo !== undefined ? { assunto: titulo } : {}),
            ...(resto.texto === undefined && pedido !== undefined ? { texto: pedido } : {})
          },
          formatoAntigo: true
        }
      },
      executar({ projeto, assunto: titulo, texto: pedido, pai } = {}) {
        const apelido = exigirProjeto(casa, projeto)
        const base = { home: casa, apelido }
        if (!ehTexto(titulo) || !titulo.trim()) throw new Error('assunto: não pode ficar vazio')
        const linha = titulo.trim()
        if (pedido !== undefined && !ehTexto(pedido)) throw new Error('texto: tem de ser texto')
        // Pedido em branco é pedido que não veio: a task nasce só com o título, como na tela.
        const corpo = pedido?.trim() ? pedido.trim() : undefined
        const mae = pai === undefined ? undefined : exigirId(pai)
        // A conversa pode repetir a chamada (o cartão demorou, o modelo tentou de novo): duas tasks iguais abertas
        // fariam a PO escrever duas SPECs. A tela não tem esta guarda porque lá o Jean vê a lista ao criar.
        const existentes = listarTasks(base)
        if (!existentes.ok)
          throw new Error(`não consegui ler as tasks de ${apelido}: ${existentes.erro}`)
        const igual = (t) => t.replace(/\s+/g, ' ').trim().toLowerCase()
        const repetida = existentes.tasks.find(
          (t) => !['finalizada', 'cancelada'].includes(t.status) && igual(t.titulo) === igual(linha)
        )
        if (repetida) {
          throw new Error(
            `Já existe uma task aberta com este título em ${apelido}: ${repetida.id} (status "${statusAtual(repetida, { home: casa })}"). Não gravei outra. Se é o mesmo assunto, use Comentar_Task nela; se é outro, mude o título.`
          )
        }
        const criada = criarTask({
          ...base,
          titulo: linha,
          ...(corpo !== undefined ? { pedido: corpo } : {}),
          origem: { tipo: 'jean' },
          ...(mae !== undefined ? { pai: mae } : {}),
          via: VIA
        })
        if (!criada.ok) throw new Error(`não gravei a task: ${criada.erro}`)
        return {
          gravado: true,
          projeto: apelido,
          id: criada.task.id,
          titulo: criada.task.titulo,
          ...(corpo !== undefined ? { pedido: corpo } : {}),
          ...(criada.task.pai ? { pai: criada.task.pai } : {}),
          autor: 'jean',
          via: VIA,
          status: criada.task.status,
          oQueAconteceAgora: existsSync(join(casa, 'mikoshi-ponte', 'po-das-tasks.ligada'))
            ? 'A task está em "nova". A PO das tasks está ligada e a pega sozinha (a fila roda de poucos em poucos minutos): a task vai a "aberta" com a SPEC, ou a "espera você" se sobrar pergunta. Confira depois com ver_task.'
            : 'A task está registrada, em "nova", e fica parada: a PO das tasks está desligada (decisão do Jean, 02/12). Quando ele quiser executá-la, escreva o pedido e use Iniciar_Atividade.',
          ...refazerIndice({ home: casa, apelido })
        }
      }
    },
    {
      // 24/12/2026 (pedido do Jean): "faz isso rapidinho" na conversa, com ou sem atividade rodando, desde que o RESULTADO fique registrado num lugar que
      // todos leiam: outra sessão, uma sessão nova, as atividades e o documentador. Não é task nem atividade: é um registro do PROJETO
      // (ponte/trabalhos-rapidos.mjs). Os campos têm nome de uma palavra e a ordem alfabética é a de leitura do cartão de permissão.
      name: 'Registrar_Trabalho',
      title: 'Registrar Trabalho',
      grava: true,
      description:
        'GRAVA no projeto o registro de um trabalho rápido que o Jean pediu direto na conversa: tarefa pequena, verificação ou análise curta, com ou sem atividade rodando. Não é atividade nem task: é o RESULTADO, guardado onde toda sessão e a documentação do projeto o leem (trabalhos_rapidos, consultar_card, ver_task), em vez de morrer na memória desta conversa. Registre DEPOIS de fazer e de provar o que vai dizer, nunca antes. Mudança de código que vai para merge continua sendo atividade (Iniciar_Atividade). Na mesma fala, escreva o registro inteiro para o Jean conferir e chame. `assunto`: o que foi o trabalho, numa linha. `card`: o card do Azure ou a task de que trata, só se houver; nunca invente. `conclusao`: o que foi feito, o que ficou provado e como foi provado, em palavras simples. `gravado`: tudo que o trabalho deixou gravado no ambiente de teste e continua lá (tabela, linha, arquivo), com o que basta para limpar depois; na prática é obrigatório sempre que algo ficou. `documentar` (opcional): UM fato sobre o código que vale virar documentação, com `fonte` (`<Repositório>/<arquivo>`, que prova o fato), ou uma lista de até 6 {fato, fonte}. `decisoes` (opcional, exige `card`): até 8 {texto, quem, fonte}, as decisões tomadas no trabalho, com quem decidiu e o arquivo que as aplica. `pendencias` (opcional): os ids (P12) das pendências registradas neste trabalho. Se o projeto liga a passada de documentação, fatos e decisões entram na fila dela e o registro (com ou sem `documentar`) dispara a passada; o resultado aparece em saude_da_documentacao. Senão a nota fica só no registro. Se há atividade viva do mesmo card, a resposta avisa: se ela precisa saber agora, o caminho é Mandar_Recado (esta ferramenta não manda recado). Antes de refazer uma verificação, leia trabalhos_rapidos: ela pode já estar registrada.',
      inputSchema: {
        type: 'object',
        properties: {
          assunto: {
            type: 'string',
            description: `O que foi o trabalho, numa linha só, de ${MIN_ASSUNTO_DO_TRABALHO} a ${MAX_ASSUNTO_DO_TRABALHO} caracteres. Você o escreve: o registro é novo, não há o que copiar.`
          },
          card: {
            anyOf: [{ type: 'integer' }, { type: 'string' }],
            description:
              'O número do card do Azure (3 a 9 dígitos) ou o id da task de que o trabalho trata (ex.: 22460, T3). Passe quando houver; quando não houver, deixe de fora e nunca invente.'
          },
          conclusao: {
            type: 'string',
            description: `De ${MIN_CONCLUSAO_DO_TRABALHO} a ${MAX_CONCLUSAO_DO_TRABALHO} caracteres: o que foi feito, o que ficou provado e como foi provado, em palavras simples.`
          },
          decisoes: {
            type: 'array',
            maxItems: MAX_DECISOES_DO_TRABALHO,
            items: {
              type: 'object',
              properties: {
                texto: { type: 'string', description: 'A decisão, em frase completa.' },
                quem: { type: 'string', description: 'Quem decidiu (o nome).' },
                fonte: { type: 'string', description: '"<Repositório>/<caminho do arquivo onde o código a aplica>".' }
              },
              required: ['texto', 'quem', 'fonte'],
              additionalProperties: false
            },
            description: 'Opcional, exige `card`. As decisões tomadas no trabalho: ficam no registro e cada uma vai à documentação com a origem (quem, card, data).'
          },
          documentar: {
            anyOf: [
              { type: 'string' },
              {
                type: 'array',
                maxItems: MAX_FATOS_DO_TRABALHO,
                items: {
                  type: 'object',
                  properties: { fato: { type: 'string' }, fonte: { type: 'string' } },
                  required: ['fato', 'fonte'],
                  additionalProperties: false
                }
              }
            ],
            description: `Opcional. UM fato sobre o código que vale virar documentação, até ${MAX_FATO_DO_TRABALHO} caracteres, junto com \`fonte\`; ou uma lista de até ${MAX_FATOS_DO_TRABALHO} { "fato", "fonte" }, sem a \`fonte\` de fora.`
          },
          fonte: {
            type: 'string',
            description:
              'Obrigatória com `documentar`, recusada sem ele. O arquivo que prova o fato: "<Repositório>/<caminho do arquivo>" (pode terminar em :linha), com o repositório entre os do projeto e o caminho relativo a ele. Não é conferido aqui: a passada confere contra a base.'
          },
          gravado: {
            type: 'string',
            description: `Opcional, até ${MAX_GRAVADO_DO_TRABALHO} caracteres. O que o trabalho deixou gravado no ambiente de teste e continua lá, para a limpeza. Obrigatório na prática sempre que algo ficou.`
          },
          pendencias: {
            type: 'array',
            items: { type: 'string' },
            description: 'Opcional. Os ids das pendências registradas neste trabalho (ex.: ["P12"]); têm de existir no projeto.'
          },
          projeto: { type: 'string', description: 'Apelido do projeto (ex.: rein, dkt).' }
        },
        required: ['assunto', 'conclusao', 'projeto'],
        additionalProperties: false
      },
      async executar({ projeto, assunto, card, conclusao, documentar, fonte, gravado, decisoes, pendencias } = {}) {
        const apelido = exigirProjeto(casa, projeto)
        const campos = { assunto, card, conclusao, documentar, fonte, gravado, decisoes, pendencias }
        // Lidas uma vez, e só quando o registro cita pendência.
        let idsDoProjeto
        const pendenciaExiste = (id) => {
          if (!idsDoProjeto) {
            const l = listarTasks({ home: casa, apelido })
            if (!l.ok) throw new Error(`não consegui ler as pendências de ${apelido}: ${l.erro}. Nada foi gravado.`)
            idsDoProjeto = new Set(l.tasks.map((t) => t.id))
          }
          return idsDoProjeto.has(id)
        }
        // Primeiro o que não precisa de rede: a forma de cada campo. Só quem leva algo à documentação paga a ida à web.
        const previa = validarTrabalho(campos, { pendenciaExiste })
        let repositorios
        if (previa.documentar || previa.decisoes) {
          try {
            const cfg = await chamarAWeb(`/api/projetos/${apelido}/configuracao`, null, {
              metodo: 'GET',
              oQue: 'ler os repositórios do projeto',
              comoConferir: 'a leitura não grava nada: tente de novo em instantes'
            })
            const lista = cfg.corpo?.git?.repositorios
            if (!cfg.respondeu || !Array.isArray(lista)) throw new Error(cfg.mensagem ?? 'resposta sem a lista de repositórios')
            // O nome do repositório é a última parte da pasta dele na ficha (o mesmo que configuracao_do_projeto mostra).
            // Lista vazia não é "sem repositório": no projeto de pasta única ele é a própria pasta.
            repositorios = repositoriosDoProjeto({ casa, apelido, daWeb: lista }).map((r) => (ehTexto(r?.pasta) ? r.pasta.replace(/\/+$/, '').split('/').pop() : undefined)).filter(Boolean)
          } catch (e) {
            throw new Error(`não consegui ler os repositórios de ${apelido} para conferir a \`fonte\` (${e.message}). Nada foi gravado. Tente de novo, ou registre sem \`documentar\` e sem \`decisoes\`.`)
          }
        }
        const v = validarTrabalho(campos, { repositorios, pendenciaExiste })
        const registro = await registrarTrabalho({ home: casa, apelido, via: viaDoTrabalho, repositorios, pendenciaExiste, ...campos })

        // Lida uma vez só, e apenas quando alguém precisa dela.
        let ligadaLida
        const passadaLigada = async () => (ligadaLida ??= await documentacao.ligada({ home: casa, apelido }))

        // A documentação: o registro JÁ está gravado e nada daqui o desfaz. O que falhar vira texto na resposta, com o motivo.
        let documentacaoPedida = { pedida: false }
        const itens = itensADocumentar(v)
        let naFila = 0
        if (itens.length) {
          const nota = 'a nota ficou só no registro'
          try {
            if (!(await passadaLigada())) {
              documentacaoPedida = { pedida: false, motivo: `o projeto ${apelido} não liga a passada de documentação: ${nota} (trabalhos_rapidos a mostra)` }
            } else {
              // O id do item é o do registro (R12), que cabe no formato da passada e liga o item ao registro; com mais de um item, R12-1, R12-2...
              const numerados = itens.map((x, i) => ({ ...x, id: itens.length === 1 ? registro.id : `${registro.id}-${i + 1}` }))
              const repos = [...new Set(numerados.map((x) => x.repositorio))]
              const pedidos = []
              const falhas = []
              for (const repositorio of repos) {
                const doRepo = numerados.filter((x) => x.repositorio === repositorio)
                try {
                  const f = await documentacao.enfileirar({
                    home: casa,
                    apelido,
                    origem: 'pedido',
                    so: repositorio,
                    pedido: {
                      autor: 'chat',
                      itens: doRepo.map((x) => ({
                        id: x.id,
                        tipo: 'acrescentar',
                        fato: x.de === 'decisao' ? fatoDaDecisao(x, registro.card, new Date(registro.em)) : x.fato,
                        prova: x.fonte.slice(repositorio.length + 1)
                      }))
                    },
                    agora: new Date()
                  })
                  if (!f?.ok || !f.enfileirado) falhas.push(f?.erro ?? f?.motivo ?? 'a fila não aceitou o item')
                  else {
                    anotarPedidoDoTrabalho({ home: casa, apelido, id: registro.id, pedido: f.slug, ...(repos.length > 1 ? { repositorio } : {}) })
                    pedidos.push(f.slug)
                    naFila += doRepo.length
                  }
                } catch (e) {
                  falhas.push(e.message)
                }
              }
              const motivo = falhas.length ? `a documentação NÃO foi pedida${pedidos.length ? ' para todos os itens' : ''}: ${falhas.join('; ')}. O registro ficou gravado; ${nota}` : undefined
              documentacaoPedida = pedidos.length
                ? { pedida: true, pedido: pedidos[0], ...(pedidos.length > 1 ? { pedidos } : {}), ...(motivo ? { motivo } : {}) }
                : { pedida: false, motivo }
            }
          } catch (e) {
            documentacaoPedida = { pedida: false, motivo: `a documentação NÃO foi pedida: ${e.message}. O registro ficou gravado; ${nota}` }
          }
        }

        // 28/12: vale com ou sem `documentar`, porque é o merge que precisa ser documentado. Depois de enfileirar, para o pedido já estar na fila.
        const semDisparo = (motivo) => ({ passada: 'fica para a de hora em hora', motivoDaPassada: motivo })
        let disparo = null
        try {
          if (await passadaLigada()) {
            const d = await documentacao.disparar()
            disparo = d?.ok ? { passada: 'disparada' } : semDisparo(d?.motivo ?? 'o disparo não respondeu')
          }
        } catch (e) {
          disparo = semDisparo(e.message)
        }
        if (disparo) documentacaoPedida = { ...documentacaoPedida, ...disparo }
        const disparada = disparo?.passada === 'disparada'

        const viva = registro.card ? atividadeVivaDoCard(casa, apelido, registro.card) : null
        return {
          gravado: true,
          projeto: apelido,
          id: registro.id,
          assunto: registro.assunto,
          ...(registro.card ? { card: registro.card } : {}),
          documentacao: documentacaoPedida,
          ...(itens.length ? { itensNaDocumentacao: naFila } : {}),
          ...(registro.pendencias ? { pendencias: registro.pendencias } : {}),
          ...(viva ? { atividadeViva: { assunto: viva.assunto } } : {}),
          oQueAconteceAgora:
            `O registro ${registro.id} ficou no projeto ${apelido}: as sessões o veem por trabalhos_rapidos${registro.card ? ` e, por ser do card ${registro.card}, em consultar_card e ver_task` : ''}.` +
            (documentacaoPedida.pedida ? ` ${documentacaoPedida.motivo ? `${documentacaoPedida.motivo}. ` : ''}${naFila > 1 ? `${naFila} itens entraram` : 'A nota entrou'} na fila da documentação; ${disparada ? 'a passada foi disparada' : 'a passada a pega na próxima rodada (em até uma hora)'} e o resultado aparece em saude_da_documentacao.` : itens.length ? ` ${documentacaoPedida.motivo}.` : '') +
            (disparo && !documentacaoPedida.pedida ? (disparada ? ' A passada da documentação foi disparada.' : ' Não consegui disparar a passada da documentação: ela fica para a de hora em hora.') : '') +
            (viva ? ` Há uma atividade viva neste card ("${viva.assunto}") e este registro ainda não chega a ela sozinho: se ela precisa saber agora, o caminho é Mandar_Recado.` : '')
        }
      }
    }
  ]
}
