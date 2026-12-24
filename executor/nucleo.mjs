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

/**
 * Arquivos da raiz da pasta da atividade que descrevem processos e portas DA MÁQUINA ONDE A PONTE RODA (o preview que ela subiu: pid, porta,
 * endereço). Espelhados da instância para a VPS, a web da VPS os leria com pids e portas de outra máquina (e é a instância, que não é
 * confiável, quem os escreve). Nunca saem da instância: nem no incremental, nem na reconciliação, nem no backlog do fechamento. Os que já
 * existirem na VPS (descrevem processos DELA) a reconciliação também não apaga.
 */
export const ARQUIVOS_DA_INSTANCIA = ['preview.json', 'preview-ativo.json', 'preview-processo.json']

/** Incremental: o que a instância tem de novo ou diferente do que já enviamos (`{ rel: 'tam:mtimeSeg' }`). Nunca remove. */
export function diffIncremental(listaInst, enviado = {}) {
  const enviar = Object.keys(listaInst)
    .filter(
      (rel) =>
        !ARQUIVOS_DA_VPS.includes(rel) &&
        !ARQUIVOS_DA_INSTANCIA.includes(rel) &&
        enviado[rel] !== listaInst[rel]
    )
    .sort()
  return { enviar }
}

/**
 * Reconciliação: compara com o que a VPS tem de verdade. Remove na VPS o que a instância não tem (dentro da pasta, nunca a pasta),
 * menos os `ARQUIVOS_DA_VPS` (nunca removidos nem enviados) e os `ARQUIVOS_DA_INSTANCIA` (nunca enviados e, se a VPS os tem, nunca removidos).
 */
export function diffReconciliar(listaInst, listaVps = {}) {
  const enviar = Object.keys(listaInst)
    .filter(
      (rel) =>
        !ARQUIVOS_DA_VPS.includes(rel) &&
        !ARQUIVOS_DA_INSTANCIA.includes(rel) &&
        listaVps[rel] !== listaInst[rel]
    )
    .sort()
  const remover = Object.keys(listaVps)
    .filter(
      (rel) =>
        !ARQUIVOS_DA_VPS.includes(rel) && !ARQUIVOS_DA_INSTANCIA.includes(rel) && !(rel in listaInst)
    )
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
 * As refs que um bundle do git carrega, lidas só do cabeçalho (gitformat-bundle, v2 e v3): assinatura `# v2|v3 git bundle`, linhas
 * `@capacidade[=valor]` (v3), `-<sha> comentário` (pré-requisitos) e `<sha> <ref>`, até a primeira linha vazia; depois vem o pack binário.
 * Existe porque `git bundle create` deixa de fora, SEM erro (só um aviso no stderr), a ref cuja ponta já é alcançável do que se
 * excluiu com `^sha`: quem aplica o pacote precisa saber quais refs vieram de fato. Devolve `null` se o cabeçalho não for reconhecido
 * (quem chama então se comporta como se nada soubesse, em vez de adivinhar).
 */
export function refsDoBundle(buf) {
  if (!Buffer.isBuffer(buf)) return null
  // Corta no fim do cabeçalho antes de virar texto: o pack é binário e pode ter megabytes.
  const fim = buf.indexOf('\n\n')
  if (fim < 0) return null
  const linhas = buf.subarray(0, fim).toString('utf8').split('\n')
  if (linhas[0] !== '# v2 git bundle' && linhas[0] !== '# v3 git bundle') return null
  const refs = new Set()
  for (const l of linhas.slice(1)) {
    if (l.startsWith('@')) {
      if (!/^@[A-Za-z0-9._-]+(=.*)?$/.test(l)) return null
    } else if (l.startsWith('-')) {
      if (!/^-([0-9a-f]{40}|[0-9a-f]{64})( .*)?$/.test(l)) return null
    } else {
      const m = /^([0-9a-f]{40}|[0-9a-f]{64}) (\S.*)$/.exec(l)
      if (!m) return null
      refs.add(m[2])
    }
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
 * Sem lista e sem `cfgP.repositorios`, `pastaDoPedido` (o `projeto.pasta` do pedido) DENTRO de `projetos/<apelido>/` (um nível ou mais
 * abaixo; é o projeto de um repositório só cujo clone fica numa subpasta) vale como o único repositório e vem `deduzido: true`.
 * Pasta igual a `projetos/<apelido>`, fora da casa ou fora do projeto: como antes (a configuração ou a pasta do projeto).
 * Devolve `{ erro }` ou `{ repositorios: [{ rel, nome, base, somenteLeitura }], protegidos: { rel: [..] }, deduzido? }`.
 */
export function resolverRepositorios({
  apelido,
  cfgP,
  lista = null,
  casas = [],
  pastaDoPedido = null
}) {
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
  let deduzido = false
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
    let relDaPasta = null
    if (cfgP.repositorios == null && typeof pastaDoPedido === 'string') {
      const casa = casas.find((c) => c && pastaDoPedido.startsWith(`${c.replace(/\/$/, '')}/`))
      const rel = casa
        ? pastaDoPedido.slice(casa.replace(/\/$/, '').length + 1).replace(/\/$/, '')
        : null
      if (rel?.startsWith(`projetos/${apelido}/`)) {
        if (!repositorioDoProjeto(rel, apelido))
          return {
            erro: `a pasta ${rel} do pedido não é um caminho válido dentro de projetos/${apelido}/`
          }
        relDaPasta = rel
      }
    }
    if (relDaPasta) {
      deduzido = true
      repositorios = [
        {
          rel: relDaPasta,
          nome: relDaPasta.split('/').pop(),
          base: baseDaConfig(relDaPasta),
          somenteLeitura: false
        }
      ]
    } else
      repositorios = (cfgP.repositorios ?? [`projetos/${apelido}`]).map((rel) => ({
        rel,
        nome: rel.split('/').pop(),
        base: baseDaConfig(rel),
        somenteLeitura: false
      }))
  }
  for (const r of repositorios)
    if (r.base != null && !refValida(r.base)) return { erro: `base de ${r.rel} fora do padrão` }
  return deduzido ? { repositorios, protegidos, deduzido } : { repositorios, protegidos }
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
export const semCredencial = (t) => {
  const s = String(t ?? '')
  // Sem "://" não há URL: e o esquema limitado a 41 caracteres mantém a busca linear. Com `*` solto, uma corrida longa de letras
  // (um blob base64 numa linha de 256 KB de resultado) fazia o regex testar cada início até o fim da corrida: minutos de CPU.
  return s.includes('://') ? s.replace(/([A-Za-z][A-Za-z0-9+.-]{0,40}:\/\/)[^/@\s]*@/g, '$1') : s
}

// ---------------------------------------------------------------------------------------------------------------------
// O git remoto a pedido da instância. A instância não tem credencial nem rede até o cliente: ela PEDE (arquivo `.acao.json`) e o
// executor executa no clone da VPS, só nas formas abaixo. O auxiliar da VPS valida a forma de novo (a instância não é confiável).
// ---------------------------------------------------------------------------------------------------------------------

export const ACAO = {
  /** O resultado devolvido à instância (stdout+stderr) cabe até aqui. */
  SAIDA_MAXIMA: 64 * 1024,
  TIMEOUT_MIN_MS: 5_000,
  TIMEOUT_MAX_MS: 10 * 60_000,
  /** O plano de publicação (envia pastas e roda comandos no servidor do cliente) leva mais que qualquer outra função: só ele chega a 30 min. */
  TIMEOUT_PLANO_MAX_MS: 30 * 60_000,
  /**
   * A prova de tela espera a fila do navegador da VPS (até 8 min) antes de rodar (2 min) e de copiar a pasta de volta: a ponte pede 780 s
   * (`TIMEOUT_DA_TELA_MS`), acima do teto comum de 10 min. O mesmo número está em `rodarTela` (auxiliar-vps.mjs), que roda sem importar este arquivo.
   */
  TIMEOUT_TELA_MAX_MS: 15 * 60_000,
  TIMEOUT_PADRAO_MS: 60_000,
  /** O ok do Jean no cartão de merge vale por este tempo, para os repositórios da sessão. */
  APROVACAO_VALE_MS: 30 * 60_000
}

export const ID_DA_ACAO = /^[A-Za-z0-9-]{8,64}$/
const SHA40 = /^[0-9a-f]{40}$/

/** O teto de tempo de um git remoto: o `timeoutMs` do pedido, preso entre 5 s e 10 min (sem ele, 60 s). `maximo` só o plano sobe (30 min). */
export const limitarTimeout = (ms, maximo = ACAO.TIMEOUT_MAX_MS) =>
  Number.isFinite(ms)
    ? Math.min(maximo, Math.max(ACAO.TIMEOUT_MIN_MS, Math.round(ms)))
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

// ---------------------------------------------------------------------------------------------------------------------
// O segundo canal da procuração: o ambiente do cliente (banco de homologação, comando remoto). A VPN, a credencial, as guardas e a
// máscara de segredo moram no `ambiente.mjs` da VPS; aqui só a forma do pedido, os tetos e a conferência do ok do dono para a
// ESCRITA, o ENVIO e os DADOS DE TESTE (a instância não é confiável: o ok que ela cita só vale se o executor o VIU passar pelo
// espelho). O plano de publicação NÃO passa por este canal.
// ---------------------------------------------------------------------------------------------------------------------
export const AMBIENTE = {
  TEXTO_MAXIMO: 60_000,
  /** Um argumento de linha de comando no Linux tem teto de 128 KB: o texto vai em UTF-8, então o teto é em bytes também. */
  TEXTO_MAXIMO_BYTES: 120_000,
  /** A saída que a função devolve à instância (a do git é 64 KB; leitura de banco precisa de mais). */
  SAIDA_MAXIMA: 256 * 1024,
  FUNCOES: ['sql', 'comando', 'escrita', 'tela', 'card', 'api', 'envio', 'dados-de-teste', 'ler-legado', 'plano'],
  /** As funções que só rodam com o ok do dono (cartão) ou, sem cartão, pela prova que a ficha da VPS reconhece. O plano tem três autorizações (ver `formaDoPlano`). */
  FUNCOES_COM_CARTAO: ['escrita', 'envio', 'dados-de-teste', 'plano'],
  /** A pasta de espera do envio (cópia da instância para a VPS): tetos conferidos ANTES de qualquer byte seguir para o servidor. */
  ENVIO_TOTAL_MAXIMO: 200 * 1024 * 1024,
  ENVIO_ARQUIVOS_MAXIMO: 5000,
  DESTINO_MAXIMO: 300,
  /** O plano de publicação: de 1 a 25 passos (comando ou enviar), tudo somado até 400 MB (cada pasta, até os 200 MB do envio). */
  PLANO_PASSOS_MAXIMO: 25,
  PLANO_COMANDO_MAXIMO: 4000,
  PLANO_CONFERIR_MAXIMO: 5,
  PLANO_TOTAL_MAXIMO: 400 * 1024 * 1024,
  PLANO_AUTORIZACOES: ['cartao', 'plano', 'merge'],
  /** O resultado do plano (passos, conferências, saída) cabe todo neste teto, em bytes de JSON: o mesmo da saída de uma função. */
  PLANO_RESULTADO_MAXIMO: 256 * 1024,
  PLANO_SAIDA_DO_PASSO: 4000,
  /** A leitura do legado: de 1 a 5 rotas de até 300 caracteres. */
  LEGADO_ROTAS_MAXIMO: 5,
  ROTA_MAXIMA: 300,
  /** A prova de tela: lista de passos de 1 a 40 (o mesmo teto de `testar_na_tela`), e o nome da pasta do resultado dentro de `provas/`. */
  TELA_PASSOS_MAXIMO: 40,
  TELA_NOME_DA_PASTA: /^tela-\d{8}-\d{6}(-\d{1,2})?$/,
  /** O número de um card do Azure DevOps: de 3 a 9 dígitos (o mesmo que a CLI e o auxiliar da VPS aceitam). */
  CARD_NUMERO: /^[0-9]{3,9}$/
}
export const AMBIENTE_NOME_OK = /^[\p{L}\p{N}_.-]{1,60}$/u
// O slug de uma atividade em caminho de pasta: letras, números, ponto, "_" e "-", sem "..": o mesmo que o auxiliar da VPS aceita.
const NOME_DE_SLUG_OK = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/

/**
 * O pedido de leitura que a ponte deixou em `<chave>.acao-amb.json`, conferido contra a SESSÃO (`apelido`): a pasta é do projeto
 * dela e nada mais. `{ ok, id, funcao, pasta, ambiente, texto, timeoutMs }` ou `{ ok: false, id?, motivo }` (com `id` quando há a
 * quem responder). O que a instância escreve não é confiável: o auxiliar da VPS confere tudo DE NOVO.
 */
export function validarPedidoDeAmbiente(p, apelido, slug = null) {
  if (p == null || typeof p !== 'object' || Array.isArray(p))
    return { ok: false, motivo: 'o pedido de ambiente não é um objeto' }
  if (typeof p.id !== 'string' || !ID_DA_ACAO.test(p.id))
    return { ok: false, motivo: 'o id do pedido de ambiente está fora do padrão' }
  const nao = (motivo) => ({ ok: false, id: p.id, motivo })
  if (p.tipo !== 'ambiente') return nao('tipo de pedido não aceito neste canal (só "ambiente")')
  if (!AMBIENTE.FUNCOES.includes(p.funcao))
    return nao(
      'a função tem de ser "sql", "comando", "escrita", "tela", "card", "api", "envio", "dados-de-teste", "ler-legado" ou "plano"'
    )
  if (
    typeof p.pasta !== 'string' ||
    p.pasta.length > 300 ||
    !repositorioDoProjeto(p.pasta, apelido)
  )
    return nao('a pasta tem de ser projetos/<apelido da atividade> ou algo dentro dela')
  if (typeof p.ambiente !== 'string' || !AMBIENTE_NOME_OK.test(p.ambiente))
    return nao(
      'o nome do ambiente tem de ter de 1 a 60 caracteres (letras, números, "_", "." e "-")'
    )
  if (
    typeof p.texto !== 'string' ||
    p.texto.length < 1 ||
    p.texto.length > AMBIENTE.TEXTO_MAXIMO ||
    p.texto.includes('\0') ||
    Buffer.byteLength(p.texto, 'utf8') > AMBIENTE.TEXTO_MAXIMO_BYTES
  )
    return nao(`o texto tem de ter de 1 a ${AMBIENTE.TEXTO_MAXIMO} caracteres, sem NUL`)
  // O id do cartão que autoriza: só a escrita, o envio e os dados de teste o levam, e só dígitos (o id do cartão é `Date.now()` em
  // texto). A leitura do legado nunca tem cartão: o que ela faz (ler) não pede ok, e um cartão nela seria um ok que o dono não deu.
  if (p.cartao !== undefined && p.cartao !== null) {
    if (!AMBIENTE.FUNCOES_COM_CARTAO.includes(p.funcao))
      return nao('só a escrita, o envio, os dados de teste e o plano levam cartão')
    if (typeof p.cartao !== 'string' || !/^[0-9]{1,20}$/.test(p.cartao))
      return nao('o cartão tem de ser o id do cartão (só dígitos, até 20)')
  }
  // A prova de tela não tem cartão do dono (a guarda é a lista de endereços da ficha, na VPS) e grava a pasta de resultado na
  // instância: o destino tem de ser a pasta de prova DESTA atividade, com o nome do padrão, e nada mais. Um `destino` de outra
  // atividade ou com `..` levaria o executor a escrever onde a instância não pode.
  let tela = {}
  if (p.funcao === 'tela') {
    if (p.ambiente !== 'tela') return nao('a prova de tela usa o ambiente "tela"')
    const prefixo = typeof slug === 'string' && slug ? `atividades/${slug}/provas/` : null
    if (
      !prefixo ||
      !NOME_DE_SLUG_OK.test(slug) ||
      typeof p.destino !== 'string' ||
      p.destino.length > 300 ||
      !p.destino.startsWith(prefixo) ||
      !AMBIENTE.TELA_NOME_DA_PASTA.test(p.destino.slice(prefixo.length))
    )
      return nao(
        'o destino tem de ser atividades/<esta atividade>/provas/tela-AAAAMMDD-HHMMSS (com -N opcional)'
      )
    let o = null
    try {
      o = JSON.parse(p.texto)
    } catch {
      // não é JSON
    }
    // `passos` pode faltar quando a chamada só abre a `url_inicial` (a ponte entra e captura); presente, é lista de 1 a 40.
    const semPassos =
      o != null && typeof o === 'object' && !Array.isArray(o) && o.passos === undefined
    if (
      o == null ||
      typeof o !== 'object' ||
      Array.isArray(o) ||
      (semPassos
        ? typeof o.url_inicial !== 'string' || !o.url_inicial
        : !Array.isArray(o.passos) ||
          o.passos.length < 1 ||
          o.passos.length > AMBIENTE.TELA_PASSOS_MAXIMO)
    )
      return nao(
        `o texto da prova de tela tem de ser um JSON { passos: [de 1 a ${AMBIENTE.TELA_PASSOS_MAXIMO} itens] } ou só com url_inicial`
      )
    tela = { destino: p.destino, passos: semPassos ? 0 : o.passos.length }
  }
  // A leitura do card: o texto é `{ "card": N }` e nada mais; o destino é a pasta `card` DESTA atividade (e só ela). Sem cartão, que o `FUNCOES_COM_CARTAO`
  // já recusa acima: ler o card é leitura da web local da VPS, sem ok de ninguém.
  let card = {}
  if (p.funcao === 'card') {
    if (p.ambiente !== 'card') return nao('a leitura do card usa o ambiente "card"')
    if (
      typeof slug !== 'string' ||
      !NOME_DE_SLUG_OK.test(slug) ||
      p.destino !== `atividades/${slug}/card`
    )
      return nao('o destino tem de ser atividades/<esta atividade>/card')
    let o = null
    try {
      o = JSON.parse(p.texto)
    } catch {
      // não é JSON
    }
    if (
      o == null ||
      typeof o !== 'object' ||
      Array.isArray(o) ||
      Object.keys(o).length !== 1 ||
      !Number.isInteger(o.card) ||
      !AMBIENTE.CARD_NUMERO.test(String(o.card))
    )
      return nao('o texto da leitura do card tem de ser um JSON { "card": número de 3 a 9 dígitos }')
    card = { destino: p.destino, card: o.card }
  }
  // O `chamar_api` pela VPS: o texto é `{ papel, numero, args }` e o destino é a pasta `provas/qa` DESTA atividade (e só ela); sem cartão (o
  // `FUNCOES_COM_CARTAO` já o recusa acima: quem decide host, papel, `credencial` e `usar` é a ficha da VPS, que confere de novo). O que a instância
  // escreve em `args` não é lido aqui: o roteador da VPS recusa campo desconhecido.
  let api = {}
  if (p.funcao === 'api') {
    if (p.ambiente !== 'api') return nao('a chamada de API usa o ambiente "api"')
    if (
      typeof slug !== 'string' ||
      !NOME_DE_SLUG_OK.test(slug) ||
      p.destino !== `atividades/${slug}/provas/qa`
    )
      return nao('o destino tem de ser atividades/<esta atividade>/provas/qa')
    let o = null
    try {
      o = JSON.parse(p.texto)
    } catch {
      // não é JSON
    }
    if (
      o == null ||
      typeof o !== 'object' ||
      Array.isArray(o) ||
      typeof o.papel !== 'string' ||
      !o.papel ||
      !Number.isInteger(o.numero) ||
      o.numero < 1 ||
      o.args == null ||
      typeof o.args !== 'object' ||
      Array.isArray(o.args)
    )
      return nao('o texto da chamada de API tem de ser um JSON { papel, numero (inteiro >= 1), args (objeto) }')
    api = { destino: p.destino }
  }
  let forma = {}
  if (
    p.funcao === 'envio' ||
    p.funcao === 'dados-de-teste' ||
    p.funcao === 'ler-legado' ||
    p.funcao === 'plano'
  ) {
    const f = formaDoTextoDeAmbiente(p.funcao, p.texto, p.ambiente, apelido, slug)
    if (!f.ok) return nao(f.motivo)
    forma = f.campos
  }
  // O cartão do plano é obrigatório com `autorizacao: 'cartao'` e PROIBIDO com as outras duas: um cartão junto de 'plano' ou 'merge' seria
  // um ok que o dono deu a outra coisa (ou a lembrança de um cartão antigo) sendo citado como se cobrisse esta autorização.
  if (p.funcao === 'plano') {
    const temCartao = typeof p.cartao === 'string'
    if (forma.plano.autorizacao === 'cartao' && !temCartao)
      return nao('a autorização "cartao" do plano pede o id do cartão')
    if (forma.plano.autorizacao !== 'cartao' && temCartao)
      return nao(
        'o cartão só vai com a autorização "cartao": com "plano" ou "merge" ele não existe'
      )
  }
  return {
    ok: true,
    id: p.id,
    funcao: p.funcao,
    pasta: p.pasta,
    ambiente: p.ambiente,
    texto: p.texto,
    timeoutMs: limitarTimeout(
      p.timeoutMs,
      p.funcao === 'plano'
        ? ACAO.TIMEOUT_PLANO_MAX_MS
        : p.funcao === 'tela'
          ? ACAO.TIMEOUT_TELA_MAX_MS
          : ACAO.TIMEOUT_MAX_MS
    ),
    cartao: typeof p.cartao === 'string' ? p.cartao : null,
    ...tela,
    ...card,
    ...api,
    ...forma
  }
}

/** Um segmento de caminho que vai para `tar -C` e para o servidor: ASCII sem espaço, sem começar por ponto (nada de `.git`, `.env`, `..`). */
const SEGMENTO_DE_ENVIO_OK = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/

/**
 * A `origem` de um envio: relativa à casa da instância, DENTRO de `projetos/<apelido>/` (um nível abaixo, no mínimo: o projeto inteiro
 * não é um envio) ou de `atividades/<slug>/provas/` (a própria pasta de provas também vale). Devolve o motivo ou null. A instância
 * não é confiável: o auxiliar dela confere o realpath de novo, mas a regra do que PODE sair é esta.
 */
export function motivoDaOrigemDeEnvio(origem, apelido, slug) {
  if (typeof origem !== 'string' || !origem || origem.length > 300)
    return 'a origem tem de ser um caminho relativo à casa, de até 300 caracteres'
  const seg = origem.split('/')
  if (seg.some((x) => !SEGMENTO_DE_ENVIO_OK.test(x)))
    return 'a origem tem de ter só segmentos simples (letras, números, "_", "." e "-"), sem "..", sem segmento vazio e sem segmento começando por ponto'
  const noProjeto = seg.length >= 3 && seg[0] === 'projetos' && seg[1] === apelido
  const naProva =
    typeof slug === 'string' &&
    NOME_DE_SLUG_OK.test(slug) &&
    seg.length >= 3 &&
    seg[0] === 'atividades' &&
    seg[1] === slug &&
    seg[2] === 'provas'
  if (!noProjeto && !naProva)
    return 'a origem tem de ficar dentro de projetos/<esta atividade> ou de atividades/<esta atividade>/provas'
  return null
}

/** O `destino` de um envio: absoluto no servidor, só `[\w./-]`, sem `..`, até 300 caracteres. */
export const destinoDeEnvioOk = (d) =>
  typeof d === 'string' &&
  d.length <= AMBIENTE.DESTINO_MAXIMO &&
  /^\/[A-Za-z0-9_./-]+$/.test(d) &&
  !d.split('/').includes('..')

/** Uma rota do legado: 1 a 300 caracteres, sem quebra de linha, sem NUL e sem outro caractere de controle. */
const rotaDeLegadoOk = (r) =>
  typeof r === 'string' &&
  r.length >= 1 &&
  r.length <= AMBIENTE.ROTA_MAXIMA &&
  ![...r].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) // sem controle: nem quebra de linha nem NUL

/**
 * A forma do `texto` (sempre um JSON em texto) das três funções novas. `campos` é o que o executor usa depois: nunca o texto cru.
 * - envio: `{ origem, destino }`; - dados-de-teste: `{ operacao: criar|limpar, ambiente? }` (o `ambiente` do texto, se vier, é o do
 *   pedido: o cartão cobre UM ambiente, e outro no texto rodaria em lugar que o dono não viu); - ler-legado: `{ rotas: [1 a 5] }`.
 * Campo a mais no texto é ignorado (só os conhecidos seguem), nunca repassado.
 */
function formaDoTextoDeAmbiente(funcao, texto, ambiente, apelido, slug) {
  const nao = (motivo) => ({ ok: false, motivo })
  let o = null
  try {
    o = JSON.parse(texto)
  } catch {
    // não é JSON
  }
  if (o == null || typeof o !== 'object' || Array.isArray(o))
    return nao('o texto tem de ser um objeto JSON')
  if (funcao === 'envio') {
    const m = motivoDaOrigemDeEnvio(o.origem, apelido, slug)
    if (m) return nao(m)
    if (!destinoDeEnvioOk(o.destino))
      return nao(
        'o destino tem de ser um caminho absoluto no servidor (letras, números, "_", ".", "/" e "-"), sem "..", de até 300 caracteres'
      )
    return { ok: true, campos: { origem: o.origem, destino: o.destino } }
  }
  if (funcao === 'plano') return formaDoPlano(o, apelido, slug)
  if (funcao === 'dados-de-teste') {
    if (o.operacao !== 'criar' && o.operacao !== 'limpar')
      return nao('a operação dos dados de teste tem de ser "criar" ou "limpar"')
    if (o.ambiente !== undefined) {
      if (typeof o.ambiente !== 'string' || !AMBIENTE_NOME_OK.test(o.ambiente))
        return nao(
          'o ambiente do texto tem de ter de 1 a 60 caracteres (letras, números, "_", "." e "-")'
        )
      if (o.ambiente !== ambiente)
        return nao(
          'o ambiente do texto tem de ser o mesmo do pedido (o cartão cobre um ambiente só)'
        )
    }
    return {
      ok: true,
      campos: {
        operacao: o.operacao,
        ...(o.ambiente !== undefined ? { ambienteDoTexto: o.ambiente } : {})
      }
    }
  }
  if (
    !Array.isArray(o.rotas) ||
    o.rotas.length < 1 ||
    o.rotas.length > AMBIENTE.LEGADO_ROTAS_MAXIMO ||
    !o.rotas.every(rotaDeLegadoOk)
  )
    return nao(
      `as rotas têm de ser de 1 a ${AMBIENTE.LEGADO_ROTAS_MAXIMO} textos de 1 a ${AMBIENTE.ROTA_MAXIMA} caracteres, sem quebra de linha`
    )
  return { ok: true, campos: { rotas: o.rotas } }
}

/** Um objeto simples (nem lista, nem null). */
const ehObjeto = (v) => v != null && typeof v === 'object' && !Array.isArray(v)

/** JSON com as chaves em ordem em todos os níveis: duas formas de escrever o mesmo objeto dão o mesmo texto (compara cartão e pedido). */
function jsonCanonico(v) {
  if (Array.isArray(v)) return `[${v.map(jsonCanonico).join(',')}]`
  if (ehObjeto(v))
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined) // como o JSON.stringify: campo opcional ausente e campo `undefined` são o MESMO plano
      .sort()
      .map((k) => `${JSON.stringify(k)}:${jsonCanonico(v[k])}`)
      .join(',')}}`
  return JSON.stringify(v)
}

/** Um `conferir` do plano: objeto pequeno (até 2000 caracteres de JSON), repassado como veio. */
const CONFERIR_MAXIMO_CARACTERES = 2000

/**
 * O plano reduzido ao que vale (campo a mais é ignorado, nunca repassado) e escrito sempre do mesmo jeito, ou `null` se a forma não
 * serve. `passos` aceita só `comando` (`{ tipo, comando }`) e `enviar` (`{ tipo, origem, destino }`): o `build` roda na instância e nunca
 * chega aqui. Não confere ONDE a origem fica nem o destino (isso é do pedido: `formaDoPlano`); o cartão que a instância escreveu passa por
 * aqui também, e é esta função, igual nos dois lados, que decide o que "o mesmo plano" quer dizer.
 */
export function planoCanonico({ passos, conferir, digests, opcoes }) {
  // `opcoes` entra no que o dono aprovou: sem isso uma instância forjada mudaria `reloadDepoisDosPassos` depois do ok (a opção é a única que ela escolhe).
  if (!Array.isArray(passos) || !Array.isArray(conferir) || !Array.isArray(digests) || !ehObjeto(opcoes)) return null
  const limpos = []
  for (const p of passos) {
    if (!ehObjeto(p)) return null
    if (p.tipo === 'comando' && typeof p.comando === 'string')
      limpos.push({ tipo: 'comando', comando: p.comando })
    else if (p.tipo === 'enviar' && typeof p.origem === 'string' && typeof p.destino === 'string')
      limpos.push({ tipo: 'enviar', origem: p.origem, destino: p.destino })
    else return null
  }
  if (!conferir.every(ehObjeto) || !digests.every((d) => typeof d === 'string')) return null
  return jsonCanonico({ passos: limpos, conferir, digests, opcoes })
}

/**
 * As `opcoes` do plano reduzidas ao que vale: objeto pequeno, só chaves de letras (a de fora é ignorada, nunca repassada) e valores
 * booleanos, números ou texto curto. Ausente = `{}`. É a MESMA redução para o pedido e para o cartão (`acao.opcoes`): o hash do plano compara os dois.
 */
function opcoesDoPlano(bruto) {
  const nao = (motivo) => ({ ok: false, motivo })
  const opcoes = {}
  if (bruto === undefined) return { ok: true, opcoes }
  if (!ehObjeto(bruto) || Object.keys(bruto).length > 20) return nao('as opções têm de ser um objeto pequeno')
  for (const [k, v] of Object.entries(bruto)) {
    if (!/^[A-Za-z]{1,40}$/.test(k)) continue // chave fora do padrão: não é repassada
    if (
      typeof v !== 'boolean' &&
      !(typeof v === 'number' && Number.isFinite(v)) &&
      !(typeof v === 'string' && v.length <= 200 && !v.includes('\0'))
    )
      return nao('o valor de uma opção tem de ser booleano, número ou texto curto')
    opcoes[k] = v
  }
  return { ok: true, opcoes }
}

/**
 * A forma do `texto` do plano de publicação (JSON em texto): `{ passos, conferir, digests, opcoes, autorizacao }`. `campos.plano` é o que o
 * executor usa depois, sempre reconstruído (nunca o texto cru). Regras: de 1 a 25 passos; só `comando` (1 a 4000 caracteres, sem NUL) e
 * `enviar` (origem pela mesma régua do envio, destino absoluto pela do envio); `digests` com um hexadecimal por passo `enviar`, na ordem;
 * `conferir` de até 5 objetos pequenos; `opcoes` objeto pequeno (só chaves de letras, valores booleanos, números ou texto curto).
 */
function formaDoPlano(o, apelido, slug) {
  const nao = (motivo) => ({ ok: false, motivo })
  if (
    !Array.isArray(o.passos) ||
    o.passos.length < 1 ||
    o.passos.length > AMBIENTE.PLANO_PASSOS_MAXIMO
  )
    return nao(`o plano tem de ter de 1 a ${AMBIENTE.PLANO_PASSOS_MAXIMO} passos`)
  const passos = []
  for (const p of o.passos) {
    if (!ehObjeto(p)) return nao('cada passo do plano tem de ser um objeto')
    if (p.tipo === 'build')
      return nao('o passo "build" não vai no plano: o build roda na instância, antes do pedido')
    if (p.tipo === 'comando') {
      if (
        typeof p.comando !== 'string' ||
        p.comando.length < 1 ||
        p.comando.length > AMBIENTE.PLANO_COMANDO_MAXIMO ||
        p.comando.includes('\0')
      )
        return nao(
          `o comando do passo tem de ter de 1 a ${AMBIENTE.PLANO_COMANDO_MAXIMO} caracteres, sem NUL`
        )
      passos.push({ tipo: 'comando', comando: p.comando })
    } else if (p.tipo === 'enviar') {
      const m = motivoDaOrigemDeEnvio(p.origem, apelido, slug)
      if (m) return nao(m)
      if (!destinoDeEnvioOk(p.destino))
        return nao(
          'o destino tem de ser um caminho absoluto no servidor (letras, números, "_", ".", "/" e "-"), sem "..", de até 300 caracteres'
        )
      passos.push({ tipo: 'enviar', origem: p.origem, destino: p.destino })
    } else return nao('o passo do plano tem de ser "comando" ou "enviar"')
  }
  const conferir = o.conferir ?? []
  if (
    !Array.isArray(conferir) ||
    conferir.length > AMBIENTE.PLANO_CONFERIR_MAXIMO ||
    !conferir.every(ehObjeto) ||
    conferir.some((c) => JSON.stringify(c).length > CONFERIR_MAXIMO_CARACTERES)
  )
    return nao(
      `a conferência tem de ser uma lista de até ${AMBIENTE.PLANO_CONFERIR_MAXIMO} objetos pequenos`
    )
  const nEnviar = passos.filter((p) => p.tipo === 'enviar').length
  if (
    !Array.isArray(o.digests) ||
    o.digests.length !== nEnviar ||
    !o.digests.every((d) => typeof d === 'string' && DIGEST_OK.test(d))
  )
    return nao(
      'os digests têm de ser exatamente um hexadecimal (16 a 128) por passo "enviar", na ordem'
    )
  const op = opcoesDoPlano(o.opcoes)
  if (!op.ok) return nao(op.motivo)
  const opcoes = op.opcoes
  if (!AMBIENTE.PLANO_AUTORIZACOES.includes(o.autorizacao))
    return nao('a autorização do plano tem de ser "cartao", "plano" ou "merge"')
  return {
    ok: true,
    campos: {
      plano: { passos, conferir, digests: [...o.digests], opcoes, autorizacao: o.autorizacao }
    }
  }
}

/** Lista de até 100 textos de até 200 caracteres (nomes, nunca valores): o que o resultado de ambiente aceita como "lista de nomes". */
const listaCurtaDeTextos = (v) =>
  Array.isArray(v) && v.length <= 100 && v.every((m) => typeof m === 'string' && m.length <= 200)

/**
 * Os campos de um objeto do resultado do plano (o `reload` e a `limpeza`): só chave de letras (até 12) e valor booleano, número, texto
 * (até 500; a `saida`, até 3000, o que a ponte da VPS já aparou) ou lista curta de textos (até 100 de 300 caracteres: `limpeza.apagados`,
 * que a ponte da instância lê para dizer ao Jean quais pastas da troca sumiram). Texto sempre sem credencial.
 */
function camposSimples(o) {
  const saida = {}
  for (const [k, v] of Object.entries(o).slice(0, 12)) {
    if (!/^[A-Za-z]{1,40}$/.test(k)) continue
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) saida[k] = v
    else if (typeof v === 'string') saida[k] = semCredencial(v).slice(0, k === 'saida' ? 3000 : 500)
    else if (Array.isArray(v) && v.length <= 100 && v.every((t) => typeof t === 'string' && t.length <= 300))
      saida[k] = v.map((t) => semCredencial(t))
  }
  return saida
}
/**
 * Um passo ou uma conferência do resultado, com o que a ponte da instância LÊ (`itemDaVps`): `tipo`, `estado`, `ok`, `saida` (até 4000, sem
 * credencial: a conferência traz o veredito no FIM da saída, "texto ... NÃO encontrado"), `truncado` e `duracaoMs`. O `n` e o `rotulo` ela
 * refaz do plano que o dono leu, então não passam.
 */
const itemDoPlano = (p) => ({
  tipo: typeof p.tipo === 'string' ? p.tipo.slice(0, 20) : '',
  ok: p.ok === true,
  estado: typeof p.estado === 'string' ? semCredencial(p.estado).slice(0, 200) : '',
  saida:
    typeof p.saida === 'string' ? semCredencial(p.saida).slice(0, AMBIENTE.PLANO_SAIDA_DO_PASSO) : '',
  ...(typeof p.truncado === 'boolean' ? { truncado: p.truncado } : {}),
  ...(Number.isFinite(p.duracaoMs) ? { duracaoMs: p.duracaoMs } : {})
})
/** Lista de até `max` itens do plano, ou `null` se a forma não serve (então o campo é descartado). */
const listaDeItens = (v, max) =>
  Array.isArray(v) && v.length <= max && v.every(ehObjeto) ? v.map(itemDoPlano) : null

/**
 * O que o plano de publicação acrescenta ao resultado: `passos` (até 25) e `conferencias` (até 5) com o que a ponte lê de cada um (ver
 * `itemDoPlano`), `reload` e `limpeza` (booleano, texto ou objeto simples), `vpn` (o motivo de a VPN do projeto não ter subido, texto) e
 * `recusado` (a guarda da VPS recusou: nada rodou). Tudo no teto de `PLANO_RESULTADO_MAXIMO`: se estoura, a saída dos passos e das
 * conferências encolhe e, por último, a saída geral.
 */
function extrasDoPlano(r, base) {
  const extras = {}
  const passos = listaDeItens(r.passos, AMBIENTE.PLANO_PASSOS_MAXIMO)
  if (passos) extras.passos = passos
  const conferencias = listaDeItens(r.conferencias, AMBIENTE.PLANO_CONFERIR_MAXIMO)
  if (conferencias) extras.conferencias = conferencias
  for (const k of ['reload', 'limpeza']) {
    const v = r[k]
    if (typeof v === 'boolean') extras[k] = v
    else if (typeof v === 'string') extras[k] = semCredencial(v).slice(0, 500)
    else if (ehObjeto(v)) extras[k] = camposSimples(v)
  }
  if (typeof r.vpn === 'string') extras.vpn = semCredencial(r.vpn).slice(0, 500)
  if (typeof r.recusado === 'boolean') extras.recusado = r.recusado
  if (Object.keys(extras).length === 0) return {}
  const tamanho = () => JSON.stringify({ ...base, ...extras }).length
  if (tamanho() > AMBIENTE.PLANO_RESULTADO_MAXIMO)
    for (const i of [...(extras.passos ?? []), ...(extras.conferencias ?? [])]) i.saida = i.saida.slice(0, 500)
  if (tamanho() > AMBIENTE.PLANO_RESULTADO_MAXIMO) {
    const sobra = AMBIENTE.PLANO_RESULTADO_MAXIMO - (tamanho() - base.saida.length)
    base.saida = base.saida.slice(0, Math.max(0, sobra - 200))
  }
  return extras
}

/** Do resultado que a VPS devolveu, só o que tem a forma de `ambiente.mjs`: `{ ok, saida, truncado?, duracaoMs? }` (e, do plano, `passos`, `conferencias`, `reload`, `limpeza`) ou null. */
export function resultadoDeAmbienteValido(r) {
  if (r == null || typeof r !== 'object' || Array.isArray(r)) return null
  if (typeof r.ok !== 'boolean' || typeof r.saida !== 'string') return null
  const base = {
    ok: r.ok,
    saida: semCredencial(r.saida).slice(0, AMBIENTE.SAIDA_MAXIMA),
    ...(typeof r.truncado === 'boolean' ? { truncado: r.truncado } : {}),
    ...(Number.isFinite(r.duracaoMs) ? { duracaoMs: r.duracaoMs } : {}),
    // `semMascara`: o roteador da prova de tela (`ponte/tela-pela-vps.mjs`) manda a LISTA dos nomes das chaves curtas demais para mascarar
    // (nunca o valor); o dublê antigo mandava um booleano. As duas formas passam; outra qualquer é descartada.
    ...(typeof r.semMascara === 'boolean' || listaCurtaDeTextos(r.semMascara)
      ? { semMascara: r.semMascara }
      : {}),
    // A prova de tela diz o que mascarou (um número de trocas ou uma lista curta de nomes); qualquer outra forma é descartada.
    ...(Number.isFinite(r.mascarados) || listaCurtaDeTextos(r.mascarados)
      ? { mascarados: r.mascarados }
      : {})
  }
  // O `base` pode ter a saída encolhida por `extrasDoPlano` (o resultado do plano tem teto próprio): o espalhamento vem depois dela.
  const extras = extrasDoPlano(r, base)
  return { ...base, ...extras }
}

// ---------------------------------------------------------------------------------------------------------------------
// A escrita no ambiente do cliente: o ok do dono conferido pelo executor (no molde do cartão de merge).
// ---------------------------------------------------------------------------------------------------------------------
export const ESCRITA = {
  /** O rótulo do botão que vale como ok: o clique vira `texto` começando por `<rótulo> — ` (qualquer outro, inclusive "Não executar", não vale). */
  PREFIXO_DO_OK: 'Executar — ',
  /** O rótulo do botão do cartão do PLANO: outro texto de propósito, para o "Executar" de uma escrita nunca valer para um plano (nem o contrário). */
  PREFIXO_DO_OK_DO_PLANO: 'Executar o plano — ',
  /** O ok vale por este tempo a partir da hora em que o executor o viu (e uma vez só). */
  OK_VALE_MS: 10 * 60_000,
  /** Cartões de escrita guardados por sessão (os mais recentes): o estado não cresce. */
  CARTOES_GUARDADOS: 50,
  /** Pedido que chega antes do ok (corrida do espelho) espera este tempo antes de ser recusado. */
  ESPERA_DO_OK_MS: 20_000
}

/** O que o dono lê no cartão: o comando entre cercas (três crases, quebra de linha, comando, quebra de linha, três crases). */
export const cercaDoComando = (comando) => '```\n' + comando + '\n```'

const hashDe = (t) => createHash('sha256').update(t, 'utf8').digest('hex')

/** A impressão digital que o cartão de envio mostra ao dono: de 16 a 128 caracteres hexadecimais. */
const DIGEST_OK = /^[0-9a-fA-F]{16,128}$/

/**
 * O que o executor guarda de uma pergunta vinda da INSTÂNCIA (`pergunta.json`): `null` se não é cartão de escrita, de envio ou de
 * dados de teste. O que é grande NÃO fica no estado (o comando tem até 60 000 caracteres): só o hash dele, que basta para comparar
 * byte a byte com o do pedido. `assinatura` identifica o cartão inteiro, para notar que o mesmo `id` foi reescrito com outro conteúdo.
 * O cartão de ESCRITA guarda a mesma forma de sempre (sem o campo `funcao`: ausente quer dizer escrita), para o estado já salvo valer.
 */
export function cartaoDeEscrita(o) {
  if (o == null || typeof o !== 'object' || Array.isArray(o)) return null
  if (typeof o.id !== 'string' || !/^[0-9]{1,20}$/.test(o.id)) return null
  const a = o.acao
  if (o.tipo !== 'pergunta' || a == null || typeof a !== 'object') return null
  const texto = typeof o.texto === 'string' ? o.texto : ''
  const forma = (campos) => campos.every((x) => typeof x === 'string' && x)
  let funcao = null
  let acao = null
  let contem = false
  if (a.funcao === 'escrita') {
    if (!forma([a.ambiente, a.pasta, a.comando])) return null
    funcao = 'escrita'
    acao = { ambiente: a.ambiente, pasta: a.pasta, comandoHash: hashDe(a.comando) }
    contem = texto.includes(cercaDoComando(a.comando))
  } else if (a.funcao === 'envio') {
    if (!forma([a.ambiente, a.pasta, a.origem, a.destino, a.digest]) || !DIGEST_OK.test(a.digest))
      return null
    funcao = 'envio'
    acao = {
      ambiente: a.ambiente,
      pasta: a.pasta,
      origemHash: hashDe(a.origem),
      destinoHash: hashDe(a.destino),
      digest: a.digest
    }
    // O dono tem de ter LIDO onde a pasta sai, para onde vai e a impressão digital do que vai (a que a VPS recalcula e confere).
    contem = texto.includes(a.origem) && texto.includes(a.destino) && texto.includes(a.digest)
  } else if (a.funcao === 'plano') {
    if (!forma([a.ambiente, a.pasta])) return null
    // `opcoes` é obrigatória no cartão (sem ela o dono não aprovou a opção que a instância escolhe) e passa pela MESMA redução do pedido.
    const op = a.opcoes === undefined ? { ok: false } : opcoesDoPlano(a.opcoes)
    if (!op.ok) return null
    const canonico = planoCanonico({
      passos: a.passos,
      conferir: a.conferir,
      digests: a.digests,
      opcoes: op.opcoes
    })
    if (canonico === null) return null
    funcao = 'plano'
    acao = { ambiente: a.ambiente, pasta: a.pasta, planoHash: hashDe(canonico) }
    // O dono tem de ter LIDO cada comando, cada destino e cada impressão digital do plano (substring exata no texto do cartão).
    contem =
      a.passos.every((p) =>
        p.tipo === 'comando' ? texto.includes(p.comando) : texto.includes(p.destino)
      ) && a.digests.every((d) => texto.includes(d))
  } else if (a.funcao === 'dados-de-teste') {
    if (!forma([a.ambiente, a.pasta]) || (a.operacao !== 'criar' && a.operacao !== 'limpar'))
      return null
    funcao = 'dados-de-teste'
    acao = { ambiente: a.ambiente, pasta: a.pasta, operacao: a.operacao }
    contem = true // não há comando nem pasta para ler: o cartão é só o ambiente e a operação, que o pedido tem de repetir
  } else return null
  return {
    id: o.id,
    funcao,
    acao,
    contem,
    assinatura: hashDe(
      JSON.stringify(funcao === 'escrita' ? [acao, contem] : [funcao, acao, contem])
    )
  }
}

/**
 * Anota na sessão (`registro`, `{ [id]: {...} }`) o que o espelho viu passar. Pergunta `de: 'inst'` e resposta `de: 'vps'`: um arquivo
 * da instância nunca prova que o dono respondeu, e uma pergunta que vem da VPS não é cartão de escrita. Devolve true se mudou algo.
 * - Pergunta: a primeira vista guarda a forma; se o MESMO `id` reaparece com outro conteúdo (ou sem `acao`), o cartão fica `contestado`
 *   para sempre (o dono pode ter lido outra coisa). Cartão visto uma vez e ok já consumido não volta a valer.
 * - Resposta: vale com `texto` começando por `Executar — ` e sem `respondidoPor` (o dublê da rodada de teste, o prazo e a conferência
 *   do chat gravam a marca). Outra resposta ao mesmo cartão (ex.: "Não executar") retira o ok que ainda não foi usado.
 */
export function notarCartaoDeEscrita(registro, { id, de, objeto, agoraMs }) {
  if (objeto == null || typeof objeto !== 'object' || typeof objeto.id !== 'string') return false
  const cid = objeto.id
  if (id === 'c:pergunta.json' && de === 'inst') {
    const c = cartaoDeEscrita(objeto)
    const r = registro[cid]
    if (r?.assinatura !== undefined) {
      if (r.assinatura === (c?.assinatura ?? 'sem-acao')) return false
      r.contestado = true
      return true
    }
    // Pergunta comum (sem `acao` de escrita, de envio ou de dados de teste) de um id que nunca foi cartão desses: não é conosco.
    if (!c) return false
    registro[cid] = {
      ...(r ?? { consumido: false, okEmMs: null }),
      ...(c.funcao !== 'escrita' ? { funcao: c.funcao } : {}),
      acao: c.acao,
      contem: c.contem,
      assinatura: c.assinatura
    }
    cortarCartoes(registro)
    return true
  }
  if (id === 'c:resposta.json' && de === 'vps') {
    if (!/^[0-9]{1,20}$/.test(cid)) return false
    const doPlano =
      typeof objeto.texto === 'string' && objeto.texto.startsWith(ESCRITA.PREFIXO_DO_OK_DO_PLANO)
    const vale =
      typeof objeto.texto === 'string' &&
      (objeto.texto.startsWith(ESCRITA.PREFIXO_DO_OK) || doPlano) &&
      objeto.respondidoPor == null
    let r = registro[cid]
    // Resposta comum a um cartão qualquer (sem registro) não vira registro: só o "Executar" pode ser o ok de uma escrita. A resposta
    // pode chegar no mesmo ciclo da pergunta (a VPS é lida antes da instância), então guarda-se o ok mesmo sem a pergunta ainda.
    if (!r && !vale) return false
    r ??= registro[cid] = { consumido: false, okEmMs: null }
    if (vale) {
      if (r.okEmMs != null) return false
      r.okEmMs = agoraMs
      // Só o rótulo do plano deixa marca (o formato dos outros cartões não muda): `decidirEscrita` exige a marca no plano e a recusa nos demais.
      if (doPlano) r.okDoPlano = true
    } else if (r.okEmMs != null) {
      r.okEmMs = null
      delete r.okDoPlano
    } else return false
    cortarCartoes(registro)
    return true
  }
  return false
}

/** Fica com os `CARTOES_GUARDADOS` mais recentes (pelo id, que é a hora em milissegundos). */
function cortarCartoes(registro) {
  const ids = Object.keys(registro).sort((x, y) => Number(x) - Number(y))
  for (const velho of ids.slice(0, -ESCRITA.CARTOES_GUARDADOS)) delete registro[velho]
}

/**
 * Pode rodar este pedido (escrita, envio ou dados de teste: `pedido.funcao`, escrita se faltar) com o cartão citado? `{ ok: true }`
 * (no envio, com o `digest` do cartão, que é o que vai à VPS) ou `{ ok: false, motivo, aguardar }` (`aguardar`: ainda falta o espelho
 * ver a pergunta ou a resposta, vale esperar um pouco). Os motivos são frases fixas: nunca repetem o comando, a origem nem o destino.
 * NÃO consome o ok: quem roda marca `consumido` e salva ANTES de mandar à VPS. O que tem de bater, por função: escrita = ambiente,
 * pasta e comando; envio = ambiente, pasta, origem e destino (o texto do cartão mostra origem, destino e digest); dados de teste =
 * ambiente, pasta e operação. Um cartão de uma função nunca vale para outra.
 */
export function decidirEscrita({ registro, cartao, pedido, agoraMs }) {
  const nao = (motivo, aguardar = false) => ({ ok: false, motivo, aguardar })
  const r = registro?.[cartao]
  if (!r) return nao('o executor não viu esse cartão passar: sem ok do dono não há escrita', true)
  if (r.consumido) return nao('o ok desse cartão já foi usado: cada ok vale para uma execução só')
  if (r.contestado) return nao('o cartão foi reescrito depois de aberto: peça um cartão novo')
  if (!r.acao) return nao('o executor ainda não viu a pergunta desse cartão vir da instância', true)
  const funcao = pedido.funcao ?? 'escrita'
  if ((r.funcao ?? 'escrita') !== funcao)
    return nao('esse cartão é de outra função: o ok do dono vale só para o que ele leu')
  const bate =
    r.acao.ambiente === pedido.ambiente &&
    r.acao.pasta === pedido.pasta &&
    (funcao === 'envio'
      ? r.acao.origemHash === hashDe(String(pedido.origem)) &&
        r.acao.destinoHash === hashDe(String(pedido.destino))
      : funcao === 'plano'
        ? r.acao.planoHash === hashDe(String(planoCanonico(pedido.plano ?? {})))
        : funcao === 'dados-de-teste'
          ? r.acao.operacao === pedido.operacao
          : r.acao.comandoHash === hashDe(pedido.texto))
  if (!bate)
    return nao(
      funcao === 'plano'
        ? 'o pedido não é o que o cartão mostrou ao dono (ambiente, pasta ou plano diferentes)'
        : funcao === 'envio'
          ? 'o pedido não é o que o cartão mostrou ao dono (ambiente, pasta, origem ou destino diferentes)'
          : funcao === 'dados-de-teste'
            ? 'o pedido não é o que o cartão mostrou ao dono (ambiente, pasta ou operação diferentes)'
            : 'o pedido não é o que o cartão mostrou ao dono (ambiente, pasta ou comando diferentes)'
    )
  if (!r.contem)
    return nao(
      funcao === 'plano'
        ? 'o texto do cartão não mostra cada comando, cada destino e cada impressão digital do plano: o dono não leu o que vai'
        : funcao === 'envio'
          ? 'o texto do cartão não mostra a origem, o destino e a impressão digital: o dono não leu o que vai'
          : 'o texto do cartão não mostra o comando entre cercas: o dono não o leu como vai rodar'
    )
  if (r.okEmMs == null) return nao('o dono ainda não disse Executar nesse cartão', true)
  // O botão do plano ("Executar o plano — ") e o das demais ações ("Executar — ") não se trocam: cada ok vale para o que o dono viu.
  if ((funcao === 'plano') !== (r.okDoPlano === true))
    return nao(
      funcao === 'plano'
        ? 'o ok desse cartão não veio do botão "Executar o plano": não vale para o plano'
        : 'o ok desse cartão veio do botão do plano: não vale para esta ação'
    )
  if (agoraMs < r.okEmMs || agoraMs - r.okEmMs > ESCRITA.OK_VALE_MS)
    return nao(`o ok do dono passou de ${ESCRITA.OK_VALE_MS / 60_000} min: peça um cartão novo`)
  return funcao === 'envio' ? { ok: true, digest: r.acao.digest } : { ok: true }
}

/**
 * A ficha das guardas do cliente (`ambientes.json` e `preview.json` da `.IA/environment`, em qualquer nível: `<projeto>/.IA/...` ou
 * `<repo>/docs/.IA/...`) define o que a Mikoshi pode ler e ESCREVER no ambiente do cliente, e quem a mantém é o dono, pela web, na
 * VPS. A instância não é confiável: uma ficha adulterada lá e devolvida no fechamento passaria a valer na VPS. Por isso estes
 * caminhos (relativos ao repositório ou à pasta do projeto) NUNCA voltam da instância, nem criados, nem alterados, nem apagados.
 */
export const esteCaminhoDeIAFicaNaVps = (caminho) =>
  typeof caminho === 'string' &&
  /^(docs\/)?\.IA\/environment\/(ambientes|preview)\.json$/.test(caminho)

/**
 * Única ficha das guardas que pode NASCER na instância: o `ambientes.json` que o onboarding (sessão sem slug) cria quando o projeto
 * ainda não tem um. A VPS só o grava se não existir nada ali e a forma for a mínima; um existente nunca é tocado e o `preview.json`
 * nunca volta.
 */
export const esteCaminhoDeIAPodeNascerNoOnboarding = (caminho) =>
  typeof caminho === 'string' && /^(docs\/)?\.IA\/environment\/ambientes\.json$/.test(caminho)

/**
 * O `navegador.json` da `.IA/environment` é MISTO: o dono grava pela web a guarda da prova de tela (endereços, logins, ambiente de teste,
 * `podeCriarDados`, comandos de dados de teste, observações) e a QA grava roteiros nele durante a atividade (`mesclarRoteirosNaFicha`
 * troca só a chave `roteiros`: `{ ...bruto, roteiros }`). A instância não é confiável, então só estas chaves saem da versão dela no
 * fechamento; todas as outras ficam como estão na VPS naquele momento. Quem muda aqui muda o que a QA grava: confira `ferramentas-qa.ts`.
 */
export const esteCaminhoDeIAEhMisto = (caminho) =>
  typeof caminho === 'string' && /^(docs\/)?\.IA\/environment\/navegador\.json$/.test(caminho)
export const CHAVES_DA_QA_NO_NAVEGADOR = ['roteiros']

/**
 * Os NOMES do ambiente (sem segredo) que a VPS devolve junto da ficha sintética: `{ prefixosDoBanco: [...], vpn?: { tipo,
 * ligarNaAtividade } }`. O que volta da VPS é dado, não confiança: forma estrita, nenhuma chave a mais. Devolve `{ ok, texto,
 * prefixos, vpn }` (`texto` é o JSON reserializado, o que se grava) ou `{ ok: false, motivo }`.
 */
export function validarNomesDoAmbiente(n) {
  const nao = (motivo) => ({ ok: false, motivo })
  if (n == null || typeof n !== 'object' || Array.isArray(n)) return nao('não é um objeto')
  if (Object.keys(n).some((k) => k !== 'prefixosDoBanco' && k !== 'vpn')) return nao('chave a mais')
  const p = n.prefixosDoBanco
  if (!Array.isArray(p) || p.length > 20) return nao('prefixosDoBanco não é uma lista de até 20')
  if (p.some((x) => typeof x !== 'string' || !/^[A-Z0-9_]{1,40}$/.test(x)))
    return nao('prefixo fora do padrão')
  const saida = { prefixosDoBanco: [...p] }
  if (n.vpn !== undefined) {
    const v = n.vpn
    if (v == null || typeof v !== 'object' || Array.isArray(v)) return nao('vpn não é um objeto')
    if (Object.keys(v).some((k) => k !== 'tipo' && k !== 'ligarNaAtividade'))
      return nao('chave a mais na vpn')
    if (typeof v.tipo !== 'string' || !/^[a-z0-9-]{1,20}$/.test(v.tipo))
      return nao('tipo da vpn fora do padrão')
    if (typeof v.ligarNaAtividade !== 'boolean') return nao('ligarNaAtividade não é booleano')
    saida.vpn = { tipo: v.tipo, ligarNaAtividade: v.ligarNaAtividade }
  }
  return {
    ok: true,
    texto: JSON.stringify(saida),
    prefixos: p.length,
    vpn: saida.vpn !== undefined
  }
}

/**
 * Uma branch é citada no texto do pedido da atividade? "Nome exato": a ocorrência é uma corrida INTEIRA de caracteres que podem fazer
 * parte de nome de branch (`[A-Za-z0-9._/-]`), de modo que `feat/x` citado não libera `feat/x-2` nem `feat/xy` (nem a URL que
 * termina nele: a barra antes é caractere de nome). Pontos no fim da corrida são pontuação da frase (git não aceita nome terminado em
 * "."), então "continuar na feat/x." cita `feat/x`. Sensível a maiúsculas.
 */
export function citaBranch(texto, branch) {
  if (typeof texto !== 'string' || typeof branch !== 'string' || !branch) return false
  for (const m of texto.matchAll(/[A-Za-z0-9._/-]+/g))
    if (m[0].replace(/\.+$/, '') === branch) return true
  return false
}

/**
 * Se uma branch pode ser publicada por `push -u`: `{ motivo, porCitacao }` (`motivo` null = pode). A base e HEAD nunca. Branch NASCIDA
 * nesta atividade sempre pode. Branch PREEXISTENTE (estava em `refs/heads` ou em `refs/remotes/origin` do clone quando a instância
 * foi criada, ou já existe no remoto agora: `noRemoto`) só pode se o NOME EXATO dela está no pedido (`pedidoCita`) ou se ESTA sessão
 * já a publicou (`publicadas`: aí é só mais um push da mesma).
 */
export function decidirPush({
  branch,
  base,
  inicial = {},
  remotasIniciais = {},
  publicadas = {},
  noRemoto = false,
  pedidoCita = false
}) {
  if (branch === base)
    return {
      motivo: `${branch} é a base do repositório: só o merge, com o ok do Jean, a altera`,
      porCitacao: false
    }
  if (branch === 'HEAD') return { motivo: 'HEAD não é nome de branch', porCitacao: false }
  if (branch in publicadas) return { motivo: null, porCitacao: false }
  if (branch in inicial || branch in remotasIniciais || noRemoto) {
    if (pedidoCita) return { motivo: null, porCitacao: true }
    return {
      motivo: `${branch} já existia antes desta atividade e o pedido não a cita: só se publica branch nascida na atividade ou citada no pedido`,
      porCitacao: false
    }
  }
  return { motivo: null, porCitacao: false }
}
export const motivoDeNaoPublicar = (p) => decidirPush(p).motivo

/**
 * O que fazer com a branch quando alguém commitou nela FORA da instância (a pessoa resolveu um conflito à mão e atualizou o clone da
 * VPS e/ou o remoto). `pontas` traz as duas pontas de fora que o executor conhece, cada uma já comparada com `sha` (a ponta da
 * instância): `{ sha, relacao }` com relacao `igual` | `a-frente` (a de fora descende da instância: avanço rápido) | `atras` (a
 * instância já tem tudo) | `divergiu` (cada lado tem commit que o outro não tem). `entre` é a relação do remoto com o clone da VPS
 * quando as duas existem e diferem (só ela diz qual das duas à frente é a mais nova).
 * Devolve `{ decisao: 'igual' | 'atras' | 'frente' | 'divergiu', para?, de?, divergentes? }`:
 *  - igual/atras: o caminho de sempre (nada de fora a levar);
 *  - frente: `para` é o sha para onde avançar a instância e `de` qual ponta é ('remoto' ou 'vps');
 *  - divergiu: `divergentes` são os nomes das pontas que a instância não alcança por avanço rápido. Duas pontas à frente que não
 *    descendem uma da outra também são divergência (não há uma ponta de fora única para avançar).
 */
export function decidirPontaDeFora({ pontas = {}, entre = null } = {}) {
  const dadas = Object.entries(pontas).filter(([, p]) => p && p.sha)
  const divergentes = dadas.filter(([, p]) => p.relacao === 'divergiu').map(([n]) => n)
  if (divergentes.length) return { decisao: 'divergiu', divergentes }
  const aFrente = dadas.filter(([, p]) => p.relacao === 'a-frente')
  if (aFrente.length === 2 && aFrente[0][1].sha !== aFrente[1][1].sha) {
    // `entre` é a relação do remoto com a VPS: a-frente = o remoto é o mais novo; atras = a VPS é.
    if (entre === 'a-frente') return { decisao: 'frente', de: 'remoto', para: pontas.remoto.sha }
    if (entre === 'atras') return { decisao: 'frente', de: 'vps', para: pontas.vps.sha }
    return { decisao: 'divergiu', divergentes: aFrente.map(([n]) => n) }
  }
  if (aFrente.length) return { decisao: 'frente', de: aFrente[0][0], para: aFrente[0][1].sha }
  if (dadas.length && dadas.every(([, p]) => p.relacao === 'igual')) return { decisao: 'igual' }
  return { decisao: 'atras' }
}

const nCommits = (n) => `${n} commit${n === 1 ? '' : 's'}`
const listaDeCommits = (commits, total) =>
  [
    ...commits.map((c) => `  ${c}`),
    ...(total > commits.length ? [`  ... e mais ${total - commits.length}`] : [])
  ].join('\n')

/** A recusa que acompanha o avanço da instância: nada foi publicado e a Arquiteta é quem confere e chama de novo. */
export function recusaPorCommitsDeFora({
  branch,
  sha,
  para,
  commits = [],
  total = commits.length
}) {
  return [
    `a branch ${branch} recebeu ${nCommits(total)} feito${total === 1 ? '' : 's'} fora desta atividade (por exemplo, um conflito resolvido à mão pelo dono):`,
    listaDeCommits(commits, total),
    `A instância foi atualizada para ${para.slice(0, 8)} (estava em ${sha.slice(0, 8)}); nada foi publicado. Confira o que entrou (git log ${sha.slice(0, 8)}..${para.slice(0, 8)}) e chame o push de novo. O pedido de merge deve citar esses commits.`
  ].join('\n')
}

/** A recusa quando a instância e o de fora andaram cada um para um lado: uma fase precisa juntar antes de publicar. */
export function recusaPorDivergencia({ branch, sha, pontas = [] }) {
  const partes = pontas.map((p) =>
    [
      `${p.nome === 'remoto' ? 'o remoto (origin)' : 'o clone da VPS (que o origin não tem)'} está em ${p.sha}; commits de fora que a instância não tem (${p.total ?? p.commits.length}):`,
      listaDeCommits(p.commits, p.total ?? p.commits.length)
    ].join('\n')
  )
  const juntar = pontas.map((p) =>
    p.nome === 'remoto' ? `git merge origin/${branch}` : `git merge ${p.sha}`
  )
  return [
    `a branch ${branch} divergiu: a instância está em ${sha} e houve commit feito fora da instância que ela não tem.`,
    ...partes,
    `Nada foi publicado. Uma fase precisa juntar o que veio de fora (${juntar.join(' e ')}), resolvendo os conflitos, e só depois chame o push de novo.`
  ].join('\n')
}

/** O ok do cartão de merge vale por 30 min a partir da hora em que o executor o viu. */
export const aprovacaoVale = (aprov, agoraMs) =>
  !!aprov &&
  Number.isFinite(aprov.emMs) &&
  agoraMs - aprov.emMs <= ACAO.APROVACAO_VALE_MS &&
  agoraMs >= aprov.emMs

/** Aparar a saída de um git: sem credencial na URL, até 64 KB (`max` para outro canal; o motivo de uma recusa também passa por aqui). */
export const aparar = (t, max = ACAO.SAIDA_MAXIMA) =>
  semCredencial(String(t ?? ''))
    .trim()
    .slice(0, max)
