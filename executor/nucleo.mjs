// O NÚCLEO PURO do executor: dadas as fotos (retratos) dos dois lados e a foto guardada do último sincronismo, devolve
// o que fazer. Sem `fs`, sem `child_process`, sem relógio próprio (o tempo entra por argumento): é o que se prova por tabela
// em scripts/testar-executor.mjs. Quem executa as ações, e grava o estado, é executor.mjs.
//
// Vocabulário: "vps" é o lado da VPS (onde a web e o vigia escrevem), "inst" é a instância Incus (onde a ponte roda).
// Duas chaves por sessão: a `chaveVps` (`at-<slug>` numa atividade de projeto com executor, `arq-<apelido>` na sessão sem atividade)
// e a `chaveLocal` (DENTRO da instância é sempre `arq-<apelido>`, porque a ponte de lá não muda). Só o executor traduz entre as duas.
import { createHash } from 'node:crypto'

export const NOME_APELIDO = /^[a-z0-9][a-z0-9-]{0,40}$/
export const SLUG_OK = /^[a-z0-9][a-z0-9-]{0,159}$/

/** A chave da VPS e a local de uma sessão. Estado do marco 1 não tem os campos: lá a mesma chave valia nos dois lados. */
export const chaveVpsDe = (s) => s.chaveVps ?? s.chave
export const chaveLocalDe = (s) => s.chaveLocal ?? s.chave

/**
 * O pedido da fila, conferido contra a regra de chaves. `{ ok, erro }` ou `{ ok, chaveVps, chaveLocal, slug }`.
 * `nomeDoArquivo` é a chave do arquivo da fila (a VPS lista por nome): o conteúdo não pode dizer outra.
 */
export function validarPedido(req, nomeDoArquivo) {
  const apelido = req?.apelido
  if (typeof apelido !== 'string' || !NOME_APELIDO.test(apelido))
    return { ok: false, erro: `apelido "${String(apelido).slice(0, 60)}" fora do padrão` }
  const slug = req.slug ?? null
  if (slug != null && (typeof slug !== 'string' || !SLUG_OK.test(slug)))
    return { ok: false, erro: 'slug fora do padrão (a-z, 0-9 e hífen, até 160 caracteres)' }
  const chaveVps = slug ? `at-${slug}` : `arq-${apelido}`
  if (req.chave !== chaveVps)
    return {
      ok: false,
      erro: `a chave "${String(req.chave).slice(0, 80)}" não bate com ${slug ? `o slug (esperada ${chaveVps})` : `o apelido (esperada ${chaveVps})`}`
    }
  if (nomeDoArquivo != null && nomeDoArquivo !== req.chave)
    return { ok: false, erro: 'a chave do pedido não é a do arquivo da fila' }
  return { ok: true, chaveVps, chaveLocal: `arq-${apelido}`, slug }
}

/** `at-<slug>` -> `mk-at-<apelido>-<8 hex do sha1 do slug>` (cabe em 63); sem slug (marco 1 e onboarding) -> `mk-at-<apelido>`. */
export function nomeDaInstancia({ apelido, slug = null }) {
  if (!slug) return `mk-at-${apelido}`
  return `mk-at-${apelido}-${createHash('sha1').update(slug).digest('hex').slice(0, 8)}`
}

/**
 * O teto de sessões simultâneas. Conta as que estão criando ou ativas; só um pedido NOVO (chave sem registro, ou de sessão já
 * encerrada) passa por aqui, o relançamento de chave registrada já está na conta. `sessoes`: o registro do executor.
 */
export function decidirTeto({ sessoes, apelido, teto }) {
  const contam = Object.values(sessoes).filter((s) => ['criando', 'ativa'].includes(s.fase))
  const doProjeto = contam.filter((s) => s.apelido === apelido).length
  if (doProjeto >= teto.porProjeto)
    return {
      ok: false,
      motivo: `teto de ${teto.porProjeto} atividade(s) simultânea(s) no projeto ${apelido} atingido (${doProjeto} em andamento); tente de novo quando uma fechar`
    }
  if (contam.length >= teto.total)
    return {
      ok: false,
      motivo: `teto de ${teto.total} atividade(s) simultânea(s) neste executor atingido (${contam.length} em andamento); tente de novo quando uma fechar`
    }
  return { ok: true }
}

/** O dono de uma chave de topo do arquivo-ponto: `<apelido>` ou `<apelido>/...`. */
export const chaveDoApelido = (chave, apelido) =>
  chave === apelido || chave.startsWith(`${apelido}/`)

/** Os arquivos de controle da sessão (`sessoes/<chave>.<sufixo>`) e quem vence quando os dois lados mudam no mesmo ciclo. */
export const CONTROLE = [
  // Estes cinco são ordens da web/vigia para a ponte: o protocolo vale por existência e a ordem vem da VPS.
  { sufixo: 'pedido.json', vence: 'vps' },
  { sufixo: 'resposta.json', vence: 'vps' },
  { sufixo: 'recado.json', vence: 'vps' },
  { sufixo: 'interromper', vence: 'vps' },
  { sufixo: 'repositorios.json', vence: 'vps' },
  // Estes dois a ponte escreve e a web consome (apaga): quem mexeu por último vale.
  { sufixo: 'pergunta.json', vence: 'ultimo' },
  { sufixo: 'aviso.json', vence: 'ultimo' }
]

/** Os arquivos-ponto de `~/atividades/`: descem na criação da instância (o executor os copia e registra) e SÓ SOBEM depois. */
export const PONTOS = [
  '.vermelhos-aceitos.json',
  '.medidas-da-verificacao.json',
  '.ambientes-fora-da-base.json',
  '.ambiente-do-projeto.json'
]

/** Id interno de cada arquivo espelhado: `c:<sufixo>` (controle da sessão) ou `p:<nome>` (arquivo-ponto). */
export const idDoControle = (sufixo) => `c:${sufixo}`
export const idDoPonto = (nome) => `p:${nome}`

export const LIMITES = {
  /** A ponte parada há mais que isto, com a atividade viva, deixa a instância parada (espera longa). */
  PARADA_PARA_PARAR_MS: 2 * 60_000,
  /** A reconciliação completa da pasta da atividade (com remoções). */
  RECONCILIAR_A_CADA_MS: 60_000,
  /** O batimento do executor e o sinal de vida da sessão. */
  BATIMENTO_A_CADA_MS: 10_000,
  /** A VPS considera o executor/sessão no ar com sinal mais novo que isto. */
  SINAL_VALE_MS: 45_000,
  /** Uma sessão impedida de avançar por mais que isto passa a mostrar `bloqueio` no sinal de vida (menos que isso é tropeço normal). */
  BLOQUEIO_VISIVEL_MS: 5 * 60_000,
  /** Pedido na fila mais novo que isto conta como "sessão viva" para a VPS. */
  PEDIDO_NA_FILA_VALE_MS: 120_000,
  /** O máximo de bytes do `.jsonl` por acréscimo. */
  TRECHO_MAXIMO: 1024 * 1024,
  /** As etapas finais do fechamento (`.IA`, pós-fechamento) que falham não se repetem a cada ciclo de 2 s. */
  FECHAMENTO_TENTA_A_CADA_MS: 20_000,
  /**
   * Atividade lançada de uma `registrada` cuja ponte parou e a atividade continua `registrada` na instância: passado este tempo
   * de ponte parada, vale como "ninguém a assumiu". Folga para um relançamento do vigia não ser tomado por abandono.
   */
  NAO_ASSUMIDA_APOS_MS: 30_000,
  /** Padrões do teto de atividades simultâneas (configuráveis em `config.teto`). */
  TETO_POR_PROJETO: 2,
  TETO_TOTAL: 4,
  /** A cópia de base da `.IA` (para a mescla de três vias no fechamento): o maior arquivo guardado e o total por sessão. Acima disso, sem mescla. */
  IA_BASE_POR_ARQUIVO: 1024 * 1024,
  IA_BASE_POR_SESSAO: 20 * 1024 * 1024
}

// ---------------------------------------------------------------------------------------------------------------------
// I1: o espelho dos arquivos de controle, nos dois sentidos, por estado.
// ---------------------------------------------------------------------------------------------------------------------

/** O que interessa de um retrato guardado: existe? e o hash (a identidade do conteúdo). */
const resumo = (r) => ({ existe: !!r?.existe, hash: r?.existe ? String(r.hash ?? '') : '' })

/** O lado mudou desde o último sincronismo? Criado, apagado ou com conteúdo diferente. */
export function mudouDesde(atual, guardado) {
  const a = resumo(atual)
  const g = resumo(guardado)
  if (a.existe !== g.existe) return true
  return a.existe && a.hash !== g.hash
}

/** Os dois lados guardam o mesmo conteúdo (ou os dois não têm o arquivo)? */
export function iguais(v, i) {
  const a = resumo(v)
  const b = resumo(i)
  return a.existe === b.existe && a.hash === b.hash
}

/**
 * Quem vence num conflito (os dois lados mudaram no mesmo ciclo, ou nenhum mudou e eles divergem).
 * 'vps' e 'inst' valem sempre; 'ultimo' é quem mexeu por último. Apagar não tem data: se um lado apagou e o outro tem o arquivo,
 * o arquivo vence (perder um cartão ou um aviso é pior que ressuscitá-lo por um ciclo). Os dois existem: vale o mtime maior, e no
 * empate a instância (a ponte é quem escreve estes dois).
 */
export function vencedor(vence, v, i) {
  if (vence === 'vps') return 'vps'
  if (vence === 'inst') return 'inst'
  if (!v?.existe && i?.existe) return 'inst'
  if (v?.existe && !i?.existe) return 'vps'
  if ((v?.mtimeMs ?? 0) > (i?.mtimeMs ?? 0)) return 'vps'
  return 'inst'
}

/**
 * Decide o espelho de uma lista de arquivos.
 *
 * `itens`: `[{ id, vence }]` — `vence` é 'vps' | 'ultimo' | 'inst' | 'so-sobe' (só mudança da instância atravessa: os arquivos-ponto).
 * `guardado`: `{ [id]: { vps: {existe,hash}, inst: {existe,hash} } }` — o retrato do último sincronismo, por arquivo e por lado.
 * `vps`, `inst`: `{ [id]: { existe, tam, mtimeMs, hash } }` — os retratos de agora.
 * `forcarVps`: no lançamento, o que a VPS tem nos arquivos que ela manda vale sobre qualquer resto da instância.
 *
 * Devolve `{ acoes, novoGuardado, conflitos }`. Cada ação é `{ id, tipo: 'copiar'|'apagar', de, para }`. `novoGuardado` supõe todas
 * as ações cumpridas (o executor regrava com o hash do que de fato leu, e só dos arquivos cuja ação deu certo).
 */
export function decidirEspelho({ itens, guardado = {}, vps = {}, inst = {}, forcarVps = false }) {
  const acoes = []
  const conflitos = []
  const novoGuardado = {}
  for (const { id, vence } of itens) {
    const v = vps[id] ?? { existe: false }
    const i = inst[id] ?? { existe: false }
    const g = guardado[id] ?? { vps: { existe: false }, inst: { existe: false } }
    if (iguais(v, i)) {
      novoGuardado[id] = { vps: resumo(v), inst: resumo(i) }
      continue
    }
    const mv = mudouDesde(v, g.vps)
    const mi = mudouDesde(i, g.inst)
    let origem
    if (vence === 'so-sobe') {
      if (!mi) {
        // A VPS mudar um arquivo-ponto depois da criação não desce: a instância é a dona. Mantém o retrato como estava.
        novoGuardado[id] = g
        continue
      }
      origem = 'inst'
    } else if (forcarVps && vence === 'vps') {
      origem = 'vps'
    } else if (mv && !mi) {
      origem = 'vps'
    } else if (mi && !mv) {
      origem = 'inst'
    } else {
      // Os dois mudaram (ou divergem sem que nenhum tenha mudado: retrato guardado em que não se confia): vale a regra do arquivo.
      origem = vencedor(vence, v, i)
      conflitos.push(id)
    }
    const de = origem
    const para = origem === 'vps' ? 'inst' : 'vps'
    const fonte = origem === 'vps' ? v : i
    acoes.push({ id, tipo: fonte.existe ? 'copiar' : 'apagar', de, para })
    novoGuardado[id] = { vps: resumo(fonte), inst: resumo(fonte) }
  }
  return { acoes, novoGuardado, conflitos }
}

/** Os itens do espelho de uma sessão: controle e arquivos-ponto. */
export function itensDoEspelho() {
  return [
    ...CONTROLE.map((c) => ({ id: idDoControle(c.sufixo), vence: c.vence })),
    ...PONTOS.map((p) => ({ id: idDoPonto(p), vence: 'so-sobe' }))
  ]
}

// ---------------------------------------------------------------------------------------------------------------------
// I2: o `.jsonl` (e o `.err`) só vai da instância para a VPS, por acréscimo.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * O que acrescentar: os bytes `[de, ate)` da instância que a VPS ainda não recebeu. `{ divergencia }` quando o deslocamento
 * guardado passa do tamanho do arquivo (a instância ficou menor que o que já enviamos: nunca se corrige truncando a VPS).
 */
export function planejarAcrescimo({ tamanhoInst, offset, maximo = LIMITES.TRECHO_MAXIMO }) {
  if (offset > tamanhoInst)
    return {
      divergencia: `o deslocamento enviado (${offset}) passa do tamanho da instância (${tamanhoInst})`
    }
  if (offset === tamanhoInst) return null
  return { de: offset, ate: Math.min(tamanhoInst, offset + maximo) }
}

/**
 * Corta o trecho lido na última quebra de linha: a web segue o arquivo por linha, e uma linha meio escrita pela ponte (ou por esta
 * leitura no meio da escrita) não deve chegar partida se dá para esperar. Sem quebra nenhuma e com o trecho cheio, manda assim
 * mesmo (linha maior que o trecho: senão nunca andaria). Devolve o tamanho a enviar (0 = esperar).
 */
export function cortarEmLinha(buffer, cheio) {
  const q = buffer.lastIndexOf(0x0a)
  if (q >= 0) return q + 1
  return cheio ? buffer.length : 0
}

/**
 * A VPS recusou o acréscimo (o `.elo` dela não bate com o deslocamento que achamos ter enviado). `recebidoNaVps` é o que o `.elo`
 * diz que já recebeu DESTE lançamento. Realinha quando cabe na instância; sem `.elo` ou fora do arquivo, não adivinha.
 */
export function resolverRecusa({ recebidoNaVps, tamanhoInst, offset }) {
  if (typeof recebidoNaVps !== 'number' || recebidoNaVps < 0)
    return { tipo: 'divergencia', motivo: 'a VPS não tem o elo deste lançamento' }
  if (recebidoNaVps > tamanhoInst)
    return {
      tipo: 'divergencia',
      motivo: `a VPS diz ter recebido ${recebidoNaVps} bytes e a instância só tem ${tamanhoInst}`
    }
  if (recebidoNaVps === offset)
    return { tipo: 'divergencia', motivo: 'recusa com o mesmo deslocamento' }
  return { tipo: 'realinhar', offset: recebidoNaVps }
}

// ---------------------------------------------------------------------------------------------------------------------
// I3: a pasta da atividade (instância -> VPS).
// ---------------------------------------------------------------------------------------------------------------------

/** Incremental quando a assinatura (mtime mais novo, contagem, bytes) mudou; completa a cada 60 s, com cartão novo e no fechamento. */
export function decidirPasta({
  assinaturaInst,
  assinaturaEnviada,
  agoraMs,
  ultimaReconciliacaoMs,
  cartaoNovo = false,
  fechando = false,
  intervaloMs = LIMITES.RECONCILIAR_A_CADA_MS
}) {
  if (assinaturaInst == null)
    return { incremental: false, reconciliar: false, motivo: 'a pasta não está na instância' }
  if (fechando) return { incremental: false, reconciliar: true, motivo: 'fechamento' }
  if (cartaoNovo) return { incremental: false, reconciliar: true, motivo: 'cartão' }
  if (agoraMs - (ultimaReconciliacaoMs ?? 0) >= intervaloMs)
    return { incremental: false, reconciliar: true, motivo: 'periódica' }
  if (assinaturaInst !== assinaturaEnviada)
    return { incremental: true, reconciliar: false, motivo: 'mudou' }
  return { incremental: false, reconciliar: false, motivo: 'em dia' }
}

/**
 * Arquivos da raiz da pasta da atividade que NASCEM NA VPS: quem os grava é a web (`servidor/diario.ts`, um tique a cada 15 s) e a
 * instância nunca os tem. Remover ou sobrescrever qualquer um apaga o diário da atividade de vez, porque a web guarda em memória os
 * ids que já gravou e não regrava. Vale só para o nome na RAIZ da pasta (`observacoes/diario.jsonl` não é protegido).
 */
export const ARQUIVOS_DA_VPS = ['diario.jsonl', 'resumo-do-plano.json']

/** Incremental: o que a instância tem de novo ou diferente do que já enviamos (`{ rel: 'tam:mtimeSeg' }`). Nunca remove. */
export function diffIncremental(listaInst, enviado = {}) {
  const enviar = Object.keys(listaInst)
    .filter((rel) => !ARQUIVOS_DA_VPS.includes(rel) && enviado[rel] !== listaInst[rel])
    .sort()
  return { enviar }
}

/**
 * Reconciliação: compara com o que a VPS tem de verdade. Remove na VPS o que a instância não tem (dentro da pasta, nunca a pasta),
 * menos os `ARQUIVOS_DA_VPS`: esses nunca são removidos nem enviados.
 */
export function diffReconciliar(listaInst, listaVps = {}) {
  const enviar = Object.keys(listaInst)
    .filter((rel) => !ARQUIVOS_DA_VPS.includes(rel) && listaVps[rel] !== listaInst[rel])
    .sort()
  const remover = Object.keys(listaVps)
    .filter((rel) => !ARQUIVOS_DA_VPS.includes(rel) && !(rel in listaInst))
    .sort()
  return { enviar, remover }
}

/**
 * O fechamento (a pasta surgiu em `~/backlog/<slug>` da instância), na ordem que não perde nada: primeiro a pasta inteira vai para
 * `~/backlog/<slug>` da VPS (temporário + rename) e SÓ DEPOIS a `~/atividades/<slug>` da VPS some. O backlog continua sendo conferido
 * enquanto a ponte vive: ela ainda acrescenta a cauda do `sessao.jsonl` depois do rename (ponte-arquiteta.mjs, acrescentarCaudaDaSessao).
 */
export function decidirFechamento({
  backlogNaInst,
  assinaturaBacklogInst,
  assinaturaBacklogEnviada,
  atividadeNaVps
}) {
  if (!backlogNaInst) return { passos: [] }
  const passos = []
  const enviado =
    assinaturaBacklogEnviada != null && assinaturaBacklogEnviada === assinaturaBacklogInst
  if (!enviado) passos.push('enviar-backlog')
  if (atividadeNaVps) passos.push('remover-atividade-na-vps')
  return { passos }
}

// ---------------------------------------------------------------------------------------------------------------------
// I4: a vida da instância.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Um pedido da fila chegou: o que fazer com a instância?
 * `instancia`: `{ existe, rodando }`; `sessao`: o registro do executor para esta chave (ou null); `ponteDePe` só vale com a instância rodando.
 */
export function decidirLancamento({ instancia, sessao, pedidoId, ponteDePe }) {
  if (sessao && sessao.pedidoId === pedidoId)
    return { acao: 'apagar-pedido', motivo: 'este pedido já foi atendido' }
  if (!instancia.existe) {
    // 'criando' é a criação que caiu no meio (o registro nasce antes do `incus copy`): recomeça. 'ativa' ou 'perdida' sem instância é
    // atividade viva cuja árvore de trabalho sumiu: recriar a partir da VPS esconderia a perda, então recusa e deixa para uma pessoa.
    if (sessao && ['ativa', 'perdida'].includes(sessao.fase))
      return {
        acao: 'recusar',
        motivo: 'o registro diz que a instância existe e o Incus não a tem: não recrio sem olhar'
      }
    return { acao: 'criar-e-lancar', motivo: 'primeira vez desta atividade' }
  }
  // A instância existe. Sem registro, ou com registro de atividade já encerrada, é resto de outra vida: na dúvida não adoto nem destruo.
  if (!sessao)
    return { acao: 'recusar', motivo: 'a instância existe e este executor não tem registro dela' }
  if (sessao.fase === 'encerrada')
    return {
      acao: 'recusar',
      motivo: 'a instância é de uma atividade já encerrada e não foi destruída'
    }
  if (!instancia.rodando)
    return { acao: 'iniciar-e-lancar', motivo: 'instância parada, atividade viva' }
  if (ponteDePe) return { acao: 'apagar-pedido', motivo: 'a ponte já está de pé' }
  return { acao: 'lancar', motivo: 'instância no ar, ponte parada' }
}

/**
 * Parar, destruir ou deixar como está. `confirmacoes` são as provas de que nada se perde ao destruir (todas verdadeiras);
 * a atividade fechada é a que tem a pasta em `~/backlog` da instância. Na dúvida (qualquer prova faltando): não destrói e diz o que falta.
 */
export function decidirInstancia({
  rodando,
  ponteDePe,
  paradaHaMs,
  atividadeFechada,
  confirmacoes = {}
}) {
  if (ponteDePe) return { acao: 'nada', motivo: 'ponte de pé' }
  if (atividadeFechada) {
    const faltam = Object.entries(confirmacoes)
      .filter(([, ok]) => ok !== true)
      .map(([nome]) => nome)
    if (faltam.length === 0)
      return { acao: 'destruir', motivo: 'atividade fechada e tudo confirmado' }
    if (rodando && paradaHaMs >= LIMITES.PARADA_PARA_PARAR_MS)
      return { acao: 'parar', motivo: `fechada, mas falta confirmar: ${faltam.join(', ')}`, faltam }
    return { acao: 'nada', motivo: `fechada, mas falta confirmar: ${faltam.join(', ')}`, faltam }
  }
  if (rodando && paradaHaMs >= LIMITES.PARADA_PARA_PARAR_MS)
    return { acao: 'parar', motivo: 'ponte parada há mais de 2 min com a atividade viva' }
  return { acao: 'nada', motivo: rodando ? 'ponte parada há pouco' : 'instância já parada' }
}

// ---------------------------------------------------------------------------------------------------------------------
// A vida, do ponto de vista da VPS (o contrato com a web e o vigia).
// ---------------------------------------------------------------------------------------------------------------------

/**
 * `bloqueadas`: quantas sessões estão com `bloqueio` visível agora (o vigia olha só o batimento para saber se vale abrir as `vivas`).
 * Versão 2: o teto e a contagem por projeto (`porProjeto: { <apelido>: { ativas, bloqueadas } }`), para a web saber se cabe mais uma.
 */
export function montarBatimento({
  nome,
  agoraIso,
  ativas,
  bloqueadas = 0,
  teto = { porProjeto: LIMITES.TETO_POR_PROJETO, total: LIMITES.TETO_TOTAL },
  porProjeto = {}
}) {
  return {
    nome,
    em: agoraIso,
    versao: 2,
    ativas,
    bloqueadas,
    teto: { porProjeto: teto.porProjeto, total: teto.total },
    porProjeto
  }
}

/**
 * O sinal de vida de uma sessão. `executor` diz de quem é o arquivo (na subida, cada executor só limpa os seus); `bloqueio` só
 * entra quando existe, para quem lê (web, vigia) nunca ver o campo vazio: ausente = nada impedindo.
 */
export function montarSinalDeVida({
  chave,
  apelido,
  slug = null,
  instancia,
  ponteDePe,
  agoraIso,
  pedidoId,
  executor,
  bloqueio = null
}) {
  return {
    chave,
    apelido,
    ...(slug ? { slug } : {}),
    instancia,
    ponte: ponteDePe ? 'de-pe' : 'parada',
    em: agoraIso,
    pedidoId,
    ...(executor ? { executor } : {}),
    ...(bloqueio ? { bloqueio } : {})
  }
}

/** Texto curto de um motivo de bloqueio: uma linha, sem quebra, limitado (vai para a VPS e para a tela). */
export const motivoCurto = (m) =>
  String(m ?? '?')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160)

/**
 * Dos bloqueios de uma sessão (`{ tipo: { desdeMs, motivo } }`), o que a VPS deve mostrar: o MAIS ANTIGO que já passou do limite,
 * ou null. Pura: o relógio entra por argumento.
 */
export function bloqueioVisivel(bloqueios, agoraMs) {
  let pior = null
  for (const b of Object.values(bloqueios ?? {})) {
    if (!b || !Number.isFinite(b.desdeMs) || agoraMs - b.desdeMs < LIMITES.BLOQUEIO_VISIVEL_MS)
      continue
    if (!pior || b.desdeMs < pior.desdeMs) pior = b
  }
  return pior
    ? { desde: new Date(pior.desdeMs).toISOString(), motivo: motivoCurto(pior.motivo) }
    : null
}

const idade = (iso, agoraMs) => {
  const t = Date.parse(String(iso ?? ''))
  return Number.isFinite(t) ? agoraMs - t : Infinity
}

/** O que a VPS faz com o batimento: o executor está no ar? */
export function executorNoAr(batimento, agoraMs) {
  return idade(batimento?.em, agoraMs) < LIMITES.SINAL_VALE_MS
}

/** O que a VPS faz com o sinal de vida e com a fila: a sessão está viva? */
export function sessaoViva({ sinal, pedidoNaFila, agoraMs }) {
  if (sinal?.ponte === 'de-pe' && idade(sinal.em, agoraMs) < LIMITES.SINAL_VALE_MS) return true
  return !!pedidoNaFila && idade(pedidoNaFila.em, agoraMs) < LIMITES.PEDIDO_NA_FILA_VALE_MS
}

// ---------------------------------------------------------------------------------------------------------------------
// I7: a devolução de código.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Quais branches da instância levar para o clone da VPS: as que não são a base e cujo sha mudou desde o que já devolvemos
 * (`devolvido`: `{ ref: sha }`, que começa com o que a instância tinha ao ser criada, porque isso veio da VPS).
 */
export function refsADevolver({ heads, base, devolvido = {} }) {
  const refs = []
  for (const [ref, sha] of Object.entries(heads).sort()) {
    if (ref === base) continue
    if (devolvido[ref] === sha) continue
    refs.push(ref)
  }
  return refs
}

/**
 * A ORDEM do lançamento, como lista de passos. Duas regras que não se invertem:
 *  - `gravar-vivas` (ponte "de-pe") vem ANTES de `apagar-fila`: apagada a fila primeiro, abre-se uma janela em que a web não vê
 *    pedido nem sinal de vida, conclui que a sessão morreu e relança por cima;
 *  - `registrar-pedido` (o id atendido, em disco) vem antes de `apagar-fila`: queda entre os dois não pode relançar a ponte.
 * Falha em qualquer passo antes de `gravar-vivas` leva o pedido para `fila/falhas` (nunca apaga a fila).
 */
export function sequenciaDoLancamento({ criar = false, iniciar = false } = {}) {
  return [
    ...(criar ? ['criar-instancia', 'preparar-instancia'] : []),
    ...(!criar && iniciar ? ['iniciar-instancia'] : []),
    'espelhar-controle',
    'lancar-ponte',
    'confirmar-ponte',
    'registrar-pedido',
    'gravar-vivas',
    'apagar-fila'
  ]
}

/** Assinatura de uma lista `{ rel: 'tam:mtime' }` (para comparar pastas sem listar tudo toda vez). */
export function assinaturaDaLista(lista) {
  return JSON.stringify(Object.entries(lista).sort(([a], [b]) => (a < b ? -1 : 1)))
}

// ---------------------------------------------------------------------------------------------------------------------
// Vários repositórios por projeto: quais são, a base de cada um e o que nunca vai para a instância.
// ---------------------------------------------------------------------------------------------------------------------

/** Nome de branch/ref aceito em qualquer lugar do executor (o mesmo padrão do contrato do git a pedido). */
export const REF_OK = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/
export const refValida = (r) =>
  typeof r === 'string' &&
  REF_OK.test(r) &&
  !r.includes('..') &&
  !r.includes('//') &&
  !r.endsWith('/') &&
  !r.endsWith('.lock')

const SEGMENTO_OK = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** `projetos/<apelido>` ou algo debaixo dele. O caminho vira argumento de `tar` e de `cd` dos dois lados: nada fora do padrão. */
export function repositorioDoProjeto(rel, apelido) {
  if (typeof rel !== 'string') return false
  const p = rel.split('/')
  return (
    p.length >= 2 &&
    p[0] === 'projetos' &&
    p[1] === apelido &&
    p.slice(2).every((x) => SEGMENTO_OK.test(x) && x !== '.git')
  )
}

/**
 * Arquivo protegido: caminho relativo ao repositório que NÃO pode chegar à instância (credencial do cliente, config com senha).
 * Entra num padrão de `tar` e numa conferência de shell, então a regra é estreita: nada de `..`, de raiz, de começo em `-` ou de
 * caractere de controle. Devolve o motivo ou null.
 */
export function motivoProtegidoInvalido(p) {
  if (typeof p !== 'string' || !p || p.length > 300) return 'vazio ou grande demais'
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(p)) return 'tem caractere de controle ou barra invertida'
  if (p.startsWith('/') || p.startsWith('-')) return 'começa por "/" ou "-"'
  if (p.split('/').some((s) => !s || s === '.' || s === '..'))
    return 'tem segmento vazio, "." ou ".."'
  return null
}

/**
 * Resolve os repositórios de uma atividade. Com a lista do pedido (`projeto.repositorios`, `pasta` ABSOLUTA na VPS) ela manda; sem
 * ela vale a configuração do executor. Os protegidos efetivos são a UNIÃO do pedido e da configuração.
 *  - `lista`: o que o pedido trouxe (ou null); `casas`: os caminhos absolutos que valem como "casa" da VPS (HOME e o realpath dele).
 *  - `base` nula = "a branch em uso quando o clone chegar à instância" (o executor a lê depois da cópia).
 * Devolve `{ erro }` ou `{ repositorios: [{ rel, nome, base, somenteLeitura }], protegidos: { rel: [..] } }`.
 */
export function resolverRepositorios({ apelido, cfgP, lista = null, casas = [] }) {
  const cfgBase = cfgP.branchBase ?? null
  const cfgProt = cfgP.protegidos ?? {}
  if (
    cfgBase != null &&
    typeof cfgBase !== 'string' &&
    (typeof cfgBase !== 'object' || Array.isArray(cfgBase))
  )
    return { erro: 'branchBase da configuração precisa ser texto ou um mapa caminho -> base' }
  if (typeof cfgProt !== 'object' || Array.isArray(cfgProt) || cfgProt === null)
    return { erro: 'protegidos da configuração precisa ser um mapa caminho -> lista' }
  const baseDaConfig = (rel) => (typeof cfgBase === 'string' ? cfgBase : (cfgBase?.[rel] ?? null))
  const protegidos = {}
  const juntar = (rel, itens) => {
    if (!Array.isArray(itens)) return `protegidos de ${rel} precisa ser uma lista`
    for (const p of itens) {
      const m = motivoProtegidoInvalido(p)
      if (m) return `protegido inválido em ${rel} (${m})`
      const l = (protegidos[rel] ??= [])
      if (!l.includes(p)) l.push(p)
    }
    return null
  }
  for (const [rel, itens] of Object.entries(cfgProt)) {
    if (!repositorioDoProjeto(rel, apelido))
      return { erro: `protegidos da configuração: ${rel} não está em projetos/${apelido}` }
    const e = juntar(rel, itens)
    if (e) return { erro: e }
  }
  let repositorios
  if (Array.isArray(lista) && lista.length) {
    repositorios = []
    for (const [i, it] of lista.entries()) {
      if (it == null || typeof it !== 'object' || typeof it.pasta !== 'string')
        return { erro: `repositório ${i + 1} do pedido sem "pasta"` }
      const casa = casas.find((c) => c && it.pasta.startsWith(`${c.replace(/\/$/, '')}/`))
      if (!casa)
        return {
          erro: `a pasta do repositório ${i + 1} do pedido não está na casa da VPS nem na da instância`
        }
      const rel = it.pasta.slice(casa.replace(/\/$/, '').length + 1)
      if (!repositorioDoProjeto(rel, apelido))
        return { erro: `a pasta ${rel} não fica dentro de projetos/${apelido}/` }
      if (repositorios.some((r) => r.rel === rel))
        return { erro: `repositório ${rel} repetido no pedido` }
      if (it.branchBase != null && !refValida(it.branchBase))
        return { erro: `branchBase do repositório ${rel} fora do padrão` }
      const e = juntar(rel, it.protegidos ?? [])
      if (e) return { erro: e }
      repositorios.push({
        rel,
        nome: typeof it.nome === 'string' && it.nome ? it.nome.slice(0, 80) : rel.split('/').pop(),
        base: it.branchBase ?? baseDaConfig(rel),
        somenteLeitura: it.somenteLeitura === true
      })
    }
  } else {
    repositorios = (cfgP.repositorios ?? [`projetos/${apelido}`]).map((rel) => ({
      rel,
      nome: rel.split('/').pop(),
      base: baseDaConfig(rel),
      somenteLeitura: false
    }))
  }
  for (const r of repositorios)
    if (r.base != null && !refValida(r.base)) return { erro: `base de ${r.rel} fora do padrão` }
  return { repositorios, protegidos }
}

/**
 * Um caminho de `extras` (pasta de referência fora do projeto que desce para a instância): relativo à casa, sem `..`, sem segmento
 * oculto (começando por `.`), começando por `projetos/` e com pelo menos mais um segmento. O auxiliar da VPS valida de novo e ainda
 * confere o realpath; esta é a barreira do lado do notebook. Devolve o motivo ou null.
 */
export function motivoDeExtraInvalido(c) {
  if (typeof c !== 'string' || !c || c.length > 300) return 'vazio, não é texto ou grande demais'
  if (c.startsWith('/')) return 'é absoluto'
  const p = c.split('/')
  if (p.some((x) => !x || x === '.' || x === '..')) return 'tem segmento vazio, "." ou ".."'
  if (p.some((x) => x.startsWith('.'))) return 'tem segmento começando por "."'
  if (!/^[\p{L}\p{N}._ /-]+$/u.test(c)) return 'tem caractere fora do permitido'
  if (p[0] !== 'projetos' || p.length < 2) return 'não fica dentro de projetos/'
  return null
}

/** Os padrões de exclusão do `tar` que copia `projetos/<apelido>` (os membros do arquivo começam por `<apelido>/`). */
export function exclusoesDoTar(apelido, protegidos) {
  return Object.entries(protegidos).flatMap(([rel, itens]) =>
    itens.map((p) => [apelido, ...rel.split('/').slice(2), p].join('/'))
  )
}

/** Tira `usuario[:senha]@` de toda URL `esquema://...` de um texto: nada que vá para log, resultado ou instância leva credencial. */
export const semCredencial = (t) =>
  String(t ?? '').replace(/([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/@\s]*@/g, '$1')

// ---------------------------------------------------------------------------------------------------------------------
// O git remoto a pedido da instância. A instância não tem credencial nem rede até o cliente: ela PEDE (arquivo `.acao.json`) e o
// executor executa no clone da VPS, só nas formas abaixo. O auxiliar da VPS valida a forma de novo (a instância não é confiável).
// ---------------------------------------------------------------------------------------------------------------------

export const ACAO = {
  /** O resultado devolvido à instância (stdout+stderr) cabe até aqui. */
  SAIDA_MAXIMA: 64 * 1024,
  TIMEOUT_MIN_MS: 5_000,
  TIMEOUT_MAX_MS: 10 * 60_000,
  TIMEOUT_PADRAO_MS: 60_000,
  /** O ok do Jean no cartão de merge vale por este tempo, para os repositórios da sessão. */
  APROVACAO_VALE_MS: 30 * 60_000
}

export const ID_DA_ACAO = /^[A-Za-z0-9-]{8,64}$/
const SHA40 = /^[0-9a-f]{40}$/

/** O teto de tempo de um git remoto: o `timeoutMs` do pedido, preso entre 5 s e 10 min (sem ele, 60 s). */
export const limitarTimeout = (ms) =>
  Number.isFinite(ms)
    ? Math.min(ACAO.TIMEOUT_MAX_MS, Math.max(ACAO.TIMEOUT_MIN_MS, Math.round(ms)))
    : ACAO.TIMEOUT_PADRAO_MS

/**
 * As ÚNICAS formas de git aceitas (o remoto é sempre literalmente `origin`). `{ ok: true, verbo, ... }` ou `{ ok: false, motivo }`:
 *  fetch [-q] origin [<ref> | +refs/heads/<ref>:refs/remotes/origin/<ref>] · ls-remote --heads origin [<ref>]
 *  push -u origin <branch> · push [--no-verify] origin <sha40>:refs/heads/<base> · push [--no-verify] origin --delete <branch>
 */
export function interpretarGit(args) {
  const nao = { ok: false, motivo: 'a forma do git não é aceita' }
  if (
    !Array.isArray(args) ||
    args.length < 2 ||
    args.length > 5 ||
    args.some((x) => typeof x !== 'string')
  )
    return nao
  const [verbo, ...r] = args
  if (verbo === 'fetch') {
    const resto = r[0] === '-q' ? r.slice(1) : r
    if (resto[0] !== 'origin' || resto.length > 2) return nao
    if (resto.length === 1) return { ok: true, verbo: 'fetch', ref: null }
    const m = /^\+refs\/heads\/(.+):refs\/remotes\/origin\/(.+)$/.exec(resto[1])
    if (m) return m[1] === m[2] && refValida(m[1]) ? { ok: true, verbo: 'fetch', ref: m[1] } : nao
    return refValida(resto[1]) ? { ok: true, verbo: 'fetch', ref: resto[1] } : nao
  }
  if (verbo === 'ls-remote') {
    if (r[0] !== '--heads' || r[1] !== 'origin' || r.length > 3) return nao
    if (r.length === 3 && !refValida(r[2])) return nao
    return { ok: true, verbo: 'ls-remote', ref: r[2] ?? null }
  }
  if (verbo === 'push') {
    if (r[0] === '-u')
      return r.length === 3 && r[1] === 'origin' && refValida(r[2]) && !SHA40.test(r[2])
        ? { ok: true, verbo: 'push-u', branch: r[2] }
        : nao
    const resto = r[0] === '--no-verify' ? r.slice(1) : r
    if (resto[0] !== 'origin') return nao
    if (resto.length === 3 && resto[1] === '--delete')
      return refValida(resto[2]) && !SHA40.test(resto[2])
        ? { ok: true, verbo: 'push-delete', branch: resto[2] }
        : nao
    if (resto.length === 2) {
      const m = /^([0-9a-f]{40}):refs\/heads\/(.+)$/.exec(resto[1])
      if (m && refValida(m[2])) return { ok: true, verbo: 'push-base', sha: m[1], base: m[2] }
    }
  }
  return nao
}

/** O pedido gravado pela ponte em `<chave>.acao.json`. `{ ok, id, repositorio, args, timeoutMs }` ou `{ ok: false, motivo }`. */
export function validarPedidoDeAcao(p) {
  if (p == null || typeof p !== 'object' || Array.isArray(p))
    return { ok: false, motivo: 'o pedido de ação não é um objeto' }
  if (typeof p.id !== 'string' || !ID_DA_ACAO.test(p.id))
    return { ok: false, motivo: 'o id do pedido de ação está fora do padrão' }
  if (p.tipo !== 'git') return { ok: false, id: p.id, motivo: 'tipo de ação não aceito (só "git")' }
  if (typeof p.repositorio !== 'string' || !p.repositorio)
    return { ok: false, id: p.id, motivo: 'pedido de ação sem repositório' }
  return {
    ok: true,
    id: p.id,
    repositorio: p.repositorio,
    args: p.args,
    timeoutMs: limitarTimeout(p.timeoutMs)
  }
}

/**
 * Por que uma branch NÃO pode ser publicada por `push -u` (ou null se pode). Só vale branch que nasceu nesta atividade: a base
 * nunca, e nenhuma que já existisse em `refs/heads` ou em `refs/remotes/origin` do clone quando a instância foi criada, a não ser
 * que ESTA sessão a tenha publicado antes (aí é só mais um push da mesma).
 */
export function motivoDeNaoPublicar({
  branch,
  base,
  inicial = {},
  remotasIniciais = {},
  publicadas = {}
}) {
  if (branch === base)
    return `${branch} é a base do repositório: só o merge, com o ok do Jean, a altera`
  if (branch === 'HEAD') return 'HEAD não é nome de branch'
  if (branch in publicadas) return null
  if (branch in inicial || branch in remotasIniciais)
    return `${branch} já existia antes desta atividade: só se publica branch nascida nela`
  return null
}

/** O ok do cartão de merge vale por 30 min a partir da hora em que o executor o viu. */
export const aprovacaoVale = (aprov, agoraMs) =>
  !!aprov &&
  Number.isFinite(aprov.emMs) &&
  agoraMs - aprov.emMs <= ACAO.APROVACAO_VALE_MS &&
  agoraMs >= aprov.emMs

/** Aparar a saída de um git: sem credencial na URL, até 64 KB. */
export const aparar = (t) =>
  semCredencial(String(t ?? ''))
    .trim()
    .slice(0, ACAO.SAIDA_MAXIMA)
