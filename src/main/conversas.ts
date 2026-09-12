/**
 * G.13 (docs/G13-PALCO-NO-USO-REAL.md, item 7 — lista de conversas com
 * grupos e abas, Onda 3) — em cima do cadastro de sessões que o próprio
 * Agent SDK já mantém, sem armazenamento paralelo: `listSessions`,
 * `getSessionMessages`, `renameSession`, `tagSession`.
 *
 * Mesmo desenho de `arquivosVps.ts`/`historicoProjeto.ts`: a parte que
 * DECIDE — que título mostrar, o que sobrevive da transcrição, como montar o
 * caminho do arquivo em disco — é FUNÇÃO PURA, sem `fs` nem o SDK, para
 * `testar-conversas.mjs` bundlar e testar sem sessão real nenhuma. As
 * funções do fim do arquivo são a única parte que chama o SDK de verdade
 * (ou lê o disco) — nunca lançam: falha vira lista vazia (ou log, quando um
 * `log` é passado).
 *
 * Pegadinha medida (2026-09-11, docs/G13-PALCO-NO-USO-REAL.md §Onda 3): no
 * Windows, `listSessions`/`getSessionMessages` só acham sessão com `dir` em
 * barras normais — com barra invertida os dois voltam vazios, sem erro.
 * `dirParaSdk` é essa conversão.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  getSessionMessages,
  listSessions,
  renameSession,
  tagSession,
  type SDKSessionInfo
} from '@anthropic-ai/claude-agent-sdk'
import type { ConversaResumo, ItemDeHistorico } from '../shared/types'

// --- Regras puras -----------------------------------------------------

/** No Windows, `listSessions`/`getSessionMessages` só acham sessão com o `dir` em barras normais (ver o comentário do arquivo). */
export function dirParaSdk(caminho: string): string {
  return caminho.replace(/\\/g, '/')
}

/**
 * A pasta onde o Agent SDK guarda a transcrição — MESMO caminho que ele usa
 * para escrever (`~/.claude/projects/<cwd-codificado>/<sessionId>.jsonl`),
 * respeitando `CLAUDE_CONFIG_DIR` quando definido. `cwd` é o `workspaceDir`
 * do app tal como foi passado a `query()` (ver `agent.ts`, `cwd:
 * this.opts.workspaceDir`) — a codificação abaixo funciona com `\` ou `/`
 * indiferentemente (os dois viram `-`), então não importa qual das duas
 * formas chega aqui.
 */
export function pastaDeTranscricoes(homeDir: string, cwd: string, configDirEnv?: string): string {
  const base = configDirEnv && configDirEnv.trim() ? configDirEnv : join(homeDir, '.claude')
  const pastaCodificada = cwd.replace(/[:\\/]/g, '-')
  return join(base, 'projects', pastaCodificada)
}

/** O `.jsonl` de uma sessão, dentro da pasta de `pastaDeTranscricoes`. */
export function caminhoTranscricao(pastaTranscricoes: string, sessionId: string): string {
  return join(pastaTranscricoes, `${sessionId}.jsonl`)
}

/**
 * `uuid → timestamp` (ms) lido do texto bruto do `.jsonl` — melhor esforço:
 * linha que não é JSON válido, ou sem `uuid`/`timestamp` utilizáveis, é
 * ignorada em vez de derrubar o mapa inteiro (o arquivo real intercala tipos
 * que não são mensagem — `queue-operation`, `attachment`, `ai-title` — sem
 * nenhum dos dois campos).
 */
export function mapaDeTimestamps(conteudoJsonl: string): Map<string, number> {
  const mapa = new Map<string, number>()
  for (const linha of conteudoJsonl.split('\n')) {
    const bruta = linha.trim()
    if (!bruta) continue
    let obj: unknown
    try {
      obj = JSON.parse(bruta)
    } catch {
      continue
    }
    if (!obj || typeof obj !== 'object') continue
    const { uuid, timestamp } = obj as { uuid?: unknown; timestamp?: unknown }
    if (typeof uuid !== 'string' || typeof timestamp !== 'string') continue
    const ms = Date.parse(timestamp)
    if (!Number.isFinite(ms)) continue
    mapa.set(uuid, ms)
  }
  return mapa
}

const TITULO_PADRAO = 'conversa nova'
const LIMITE_TITULO = 60

function primeiroNaoVazio(...valores: Array<string | undefined>): string | undefined {
  return valores.find((v) => typeof v === 'string' && v.trim().length > 0)
}

/** "…truncado" a `LIMITE_TITULO` caracteres — o suficiente para uma linha de aba/lista sem quebrar layout. */
function truncarTitulo(titulo: string): string {
  if (titulo.length <= LIMITE_TITULO) return titulo
  return `${titulo.slice(0, LIMITE_TITULO - 1).trimEnd()}…`
}

/** `customTitle` (o que ele renomeou) ?? `summary` (título automático) ?? `firstPrompt` ?? "conversa nova". */
export function tituloDaConversa(
  info: Pick<SDKSessionInfo, 'customTitle' | 'summary' | 'firstPrompt'>
): string {
  const bruto = primeiroNaoVazio(info.customTitle, info.summary, info.firstPrompt) ?? TITULO_PADRAO
  return truncarTitulo(bruto.trim())
}

/** Um `SDKSessionInfo` do SDK → `ConversaResumo` da UI. */
export function paraConversaResumo(info: SDKSessionInfo): ConversaResumo {
  return {
    sessionId: info.sessionId,
    titulo: tituloDaConversa(info),
    grupo: info.tag ?? null,
    criadaEm: info.createdAt ?? null,
    atualizadaEm: info.lastModified
  }
}

/** A lista inteira, convertida e ordenada por `atualizadaEm` desc (a mais recente primeiro — mesma ordem do Claude Code). */
export function paraListaDeConversas(lista: SDKSessionInfo[]): ConversaResumo[] {
  return lista.map(paraConversaResumo).sort((a, b) => b.atualizadaEm - a.atualizadaEm)
}

/** UUID (v1-v5, sem exigir a versão) — a mesma régua de `slugValido`/`apelidoValido` em outros arquivos: nunca deixa texto cru da UI virar argumento do SDK sem passar por aqui. */
export function sessionIdValido(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  )
}

// Mensagens ditas levam este marcador (index.ts, MARCADOR_VOZ/MARCADOR_URGENTE)
// — instrução para ela sobre COMO responder, nunca palavra que o Jean disse.
// Duplicado aqui (em vez de importado de index.ts, que não é um módulo
// reimportável — é o entrypoint do Electron): mesmo texto, mesma ordem
// (urgente sempre colado depois de voz), ver `enviarAoAgente` em index.ts.
const MARCADOR_VOZ = ' [voz]'
const MARCADOR_URGENTE = ' [urgente]'

/** Tira ` [voz]`/` [urgente]` do FIM do texto (nessa ordem) — `porVoz` diz se o marcador de voz estava lá. */
export function limparMarcadoresDeVoz(textoBruto: string): { texto: string; porVoz: boolean } {
  let texto = textoBruto
  if (texto.endsWith(MARCADOR_URGENTE)) texto = texto.slice(0, -MARCADOR_URGENTE.length)
  let porVoz = false
  if (texto.endsWith(MARCADOR_VOZ)) {
    texto = texto.slice(0, -MARCADOR_VOZ.length)
    porVoz = true
  }
  return { texto, porVoz }
}

/**
 * G.20 §3 (docs/G20-AJUSTES-DE-INTERFACE.md §3) — "responder": quando o
 * Jean clica "responder" numa fala dela, `chat:send` (index.ts) monta o
 * texto que vai ao modelo como este marcador + linha em branco + o texto de
 * verdade. `(.*)` (guloso, não `[^»]*`) porque o PRÓPRIO trecho pode conter
 * «» (uma citação dentro da citação) — o regex greedy acha o ÚLTIMO `»]`
 * antes da linha em branco, que é o fechamento de verdade.
 */
const REGEX_RESPOSTA_A = /^\[Respondendo diretamente à sua mensagem: «(.*)»\]\n\n/

/**
 * Tira o marcador de `REGEX_RESPOSTA_A` do INÍCIO do texto e devolve o
 * `trecho` como `respostaA` — o espelho de `limparMarcadoresDeVoz` (que
 * tira do FIM), só que este é opcional: a maioria das mensagens não
 * responde a nada. Os dois marcadores não se atropelam — um mora no início,
 * o outro no fim — então funcionam juntos, em qualquer combinação.
 */
export function extrairRespostaA(textoBruto: string): {
  texto: string
  respostaA?: { trecho: string }
} {
  const m = textoBruto.match(REGEX_RESPOSTA_A)
  if (!m) return { texto: textoBruto }
  return { texto: textoBruto.slice(m[0].length), respostaA: { trecho: m[1] } }
}

/** `[arquiteta:<apelido>]` no início — o turno sintético que o gate do plano/aviso da arquiteta injeta (index.ts, `entregar_a_arquiteta`/trabalho.ts). Não foi dito por ele. */
const REGEX_ARQUITETA = /^\[arquiteta:([^\]]+)\]/

/**
 * O SDK marca um turno interrompido com esta linha sintética (achado
 * inspecionando transcrições reais, 2026-09-11) — não é fala do Jean, é o
 * próprio encanamento anotando que o turno morreu no meio. Some do
 * histórico pela mesma razão que um `tool_result` sozinho some: não é algo
 * que ele disse.
 */
const TEXTO_INTERROMPIDO_PELO_SDK = '[Request interrupted by user]'

/** Um bloco de conteúdo de mensagem (`message.content[number]`) — o SDK tipa `message` como `unknown`; esta é a forma mínima que este arquivo precisa ler. `source.media_type` (G.13 §10): o mime real de um bloco `image`/`document`, para o anexo reconstruído no histórico. */
type BlocoDeConteudo = {
  type?: unknown
  text?: unknown
  name?: unknown
  source?: { media_type?: unknown }
}

function blocosDe(conteudo: unknown): BlocoDeConteudo[] {
  return Array.isArray(conteudo) ? (conteudo as BlocoDeConteudo[]) : []
}

/**
 * G.13 §10 (docs/G13-PALCO-NO-USO-REAL.md §10): o prefixo que `montarBlocos`
 * (`main/anexos.ts`) usa em TODO bloco de texto de anexo (embutido ou só o
 * link) — é por ele que o histórico reconhece "isto não é a fala do Jean,
 * é a linha do anexo" e some da prosa.
 */
const REGEX_ANEXO_TEXTO = /^Anexo «([^»]+)»/

/** `source.media_type` de um bloco `image`/`document`, ou `padrao` quando ausente (histórico antigo, ou fonte que não é base64). */
function mimeDoBloco(bloco: BlocoDeConteudo, padrao: string): string {
  const mt = bloco.source?.media_type
  return typeof mt === 'string' ? mt : padrao
}

/**
 * G.13 §10: separa o TEXTO de verdade dos blocos que são anexo, dentro do
 * `content` array de uma mensagem `user` — um bloco `text` cujo texto começa
 * com "Anexo «" nunca é fala do Jean (some da prosa, vira uma entrada de
 * `anexos` pelo nome entre aspas); um bloco `image`/`document` não carrega
 * nome nenhum (a Messages API não tem esse campo), por isso o rótulo
 * genérico `[imagem]`/`[pdf]` — a mesma convenção que `App.tsx` usa para uma
 * ficha "só de nome" no histórico retomado.
 */
function blocosParaTextoEAnexos(blocos: BlocoDeConteudo[]): {
  texto: string
  anexos: Array<{ nome: string; mime: string }>
} {
  const textos: string[] = []
  const anexos: Array<{ nome: string; mime: string }> = []
  for (const bloco of blocos) {
    if (bloco.type === 'text' && typeof bloco.text === 'string') {
      const doAnexo = bloco.text.match(REGEX_ANEXO_TEXTO)
      if (doAnexo) {
        // Mime não sobrevive no texto embutido/link — só o nome. `App.tsx`
        // só desenha o nome na ficha do histórico retomado, então isso não
        // perde nada que a tela mostraria de qualquer jeito.
        anexos.push({ nome: doAnexo[1], mime: '' })
      } else {
        textos.push(bloco.text)
      }
      continue
    }
    if (bloco.type === 'image') {
      anexos.push({ nome: '[imagem]', mime: mimeDoBloco(bloco, 'image/*') })
      continue
    }
    if (bloco.type === 'document') {
      anexos.push({ nome: '[pdf]', mime: mimeDoBloco(bloco, 'application/pdf') })
    }
  }
  return { texto: textos.join(''), anexos }
}

/** 'mcp__mikoshi__ver_a_tela' → 'ver_a_tela' — mesmo corte de `components/nomesFerramentas.ts` (`nomeCurto`), duplicado aqui porque aquele módulo é do renderer e este é do main (fronteira de processo, não de regra de negócio: é uma linha de regex). */
function nomeCurtoDeFerramenta(nome: string): string {
  return nome.replace(/^mcp__.*?__/, '')
}

/**
 * O texto E os anexos (G.13 §10) de uma mensagem `user` (string OU array de
 * blocos) → o que vale a pena mostrar, ou `null` quando não sobra nada (só
 * `tool_result`, só o aviso sintético de interrupção, ou vazio depois de
 * limpar E sem nenhum anexo — texto vazio COM anexo ainda vale, "texto vazio
 * com anexo também envia" é a mesma regra do envio original, G.13 §10).
 */
function textoEAnexosDoJean(
  conteudo: unknown
): { texto: string; anexos: Array<{ nome: string; mime: string }> } | null {
  if (typeof conteudo === 'string') {
    const t = conteudo.trim()
    return t && t !== TEXTO_INTERROMPIDO_PELO_SDK ? { texto: conteudo, anexos: [] } : null
  }
  const blocos = blocosDe(conteudo)
  if (blocos.length === 0) return null
  const { texto, anexos } = blocosParaTextoEAnexos(blocos)
  const textoLimpo = texto.trim()
  if (textoLimpo === TEXTO_INTERROMPIDO_PELO_SDK) return null
  if (!textoLimpo && anexos.length === 0) return null
  return { texto, anexos }
}

/** Uma entrada mínima de `SessionMessage` — só o que este arquivo lê (evita depender do tipo completo do SDK em quem monta fixtures de teste). */
export type MensagemDeSessao = {
  type: 'user' | 'assistant' | 'system'
  uuid: string
  message: unknown
}

/**
 * `SessionMessage[]` (já em ordem cronológica — é o que `getSessionMessages`
 * promete) + o mapa `uuid → timestamp` → `ItemDeHistorico[]`, na forma que
 * `App.tsx` desenha.
 *
 * Regras (G.13 item 7, docs/G13-PALCO-NO-USO-REAL.md §Onda 3):
 *  - ` [voz]`/` [urgente]` saem do texto do Jean — são instrução para ela.
 *  - `[arquiteta:<apelido>]` no início vira nota curta, não fala dele.
 *  - `user` que só carrega `tool_result` (ou só o aviso sintético de
 *    interrupção do SDK) não aparece.
 *  - Blocos `thinking` do assistente não aparecem.
 *  - Blocos `tool_use` viram a lista `ferramentas` do item — ela some do
 *    texto e vira etiqueta (o chat já sabe: `components/nomesFerramentas.ts`).
 *  - Uma sequência de mensagens `assistant` (texto/tool_use intercalados,
 *    sem uma `user` no meio) vira UM item `mikoshi` só, texto concatenado na
 *    ordem, ferramentas na ordem em que apareceram.
 */
export function paraItensDeHistorico(
  mensagens: MensagemDeSessao[],
  timestamps: Map<string, number>
): ItemDeHistorico[] {
  const itens: ItemDeHistorico[] = []
  let emAndamento: { textos: string[]; ferramentas: string[]; em: number | null } | null = null

  const fecharMikoshi = (): void => {
    if (!emAndamento) return
    const texto = emAndamento.textos.join('')
    if (texto || emAndamento.ferramentas.length > 0) {
      itens.push({
        tipo: 'mikoshi',
        texto,
        ferramentas: emAndamento.ferramentas,
        em: emAndamento.em
      })
    }
    emAndamento = null
  }

  for (const msg of mensagens) {
    const em = timestamps.get(msg.uuid) ?? null

    if (msg.type === 'user') {
      fecharMikoshi()
      const conteudo = (msg.message as { content?: unknown } | undefined)?.content
      const resultado = textoEAnexosDoJean(conteudo)
      if (resultado === null) continue
      const { texto, anexos } = resultado

      const arquiteta = texto.match(REGEX_ARQUITETA)
      if (arquiteta) {
        itens.push({ tipo: 'nota', texto: `aviso da arquiteta do ${arquiteta[1]}`, em })
        continue
      }

      // G.20 §3: o marcador de "responder" mora no INÍCIO, o de voz/urgente
      // no FIM — extrai os dois, em qualquer combinação.
      const { texto: semResposta, respostaA } = extrairRespostaA(texto)
      const limpo = limparMarcadoresDeVoz(semResposta)
      if (limpo.texto.trim() || anexos.length > 0)
        itens.push({
          tipo: 'jean',
          texto: limpo.texto,
          porVoz: limpo.porVoz,
          em,
          // G.13 §10/G.20 §3: só entram quando existem — `ItemDeHistorico` (shared/types.ts) marca os dois opcionais de propósito.
          ...(anexos.length > 0 ? { anexos } : {}),
          ...(respostaA ? { respostaA } : {})
        })
      continue
    }

    if (msg.type === 'assistant') {
      const conteudo = (msg.message as { content?: unknown } | undefined)?.content
      for (const bloco of blocosDe(conteudo)) {
        if (bloco.type === 'thinking') continue // nunca aparece
        if (bloco.type === 'text' && typeof bloco.text !== 'string') continue
        if (bloco.type === 'tool_use' && typeof bloco.name !== 'string') continue
        if (bloco.type !== 'text' && bloco.type !== 'tool_use') continue

        if (!emAndamento) emAndamento = { textos: [], ferramentas: [], em }
        if (bloco.type === 'text') emAndamento.textos.push(bloco.text as string)
        else emAndamento.ferramentas.push(nomeCurtoDeFerramenta(bloco.name as string))
      }
      continue
    }
    // 'system': só chega aqui se getSessionMessages for chamado com
    // includeSystemMessages (este módulo nunca pede) — sem tratamento.
  }
  fecharMikoshi()
  return itens
}

// --- O lado que fala com o SDK de verdade ------------------------------

/** Espelha `AuditLog.write` (src/main/logger.ts) sem importar a classe — só a forma que este arquivo precisa para logar sem lançar. */
export type LogDeConversas = { write: (evento: string, dados?: Record<string, unknown>) => void }

/**
 * `listSessions({ dir: dirParaSdk(workspaceDir) })` → `ConversaResumo[]`,
 * mais recente primeiro. Nunca lança: falha (SDK, disco) vira log e lista
 * vazia — uma lista de conversas que não carrega não pode derrubar o chat.
 */
export async function listarConversas(
  workspaceDir: string,
  log?: LogDeConversas
): Promise<ConversaResumo[]> {
  try {
    const lista = await listSessions({ dir: dirParaSdk(workspaceDir) })
    return paraListaDeConversas(lista)
  } catch (err) {
    log?.write('conversas-erro', { acao: 'listar', erro: String(err).slice(0, 300) })
    return []
  }
}

/**
 * `getSessionMessages(sessionId, { dir })` + o mapa de timestamps lido do
 * `.jsonl` em disco (melhor esforço — sem ele os itens saem com `em: null`,
 * nunca um erro) → `ItemDeHistorico[]`. Nunca lança.
 */
export async function abrirConversa(
  sessionId: string,
  workspaceDir: string,
  homeDir: string,
  log?: LogDeConversas
): Promise<ItemDeHistorico[]> {
  if (!sessionIdValido(sessionId)) return []
  try {
    const mensagens = await getSessionMessages(sessionId, { dir: dirParaSdk(workspaceDir) })
    let timestamps = new Map<string, number>()
    try {
      const pasta = pastaDeTranscricoes(homeDir, workspaceDir, process.env.CLAUDE_CONFIG_DIR)
      const conteudo = readFileSync(caminhoTranscricao(pasta, sessionId), 'utf8')
      timestamps = mapaDeTimestamps(conteudo)
    } catch (err) {
      // Melhor esforço: sem a transcrição em disco, os itens saem sem hora —
      // não é motivo para devolver a conversa vazia.
      log?.write('conversas-timestamps-ausentes', { sessionId, erro: String(err).slice(0, 200) })
    }
    return paraItensDeHistorico(mensagens as MensagemDeSessao[], timestamps)
  } catch (err) {
    log?.write('conversas-erro', { acao: 'abrir', sessionId, erro: String(err).slice(0, 300) })
    return []
  }
}

/** `renameSession` — nunca lança, falha vira log. Devolve se deu certo (quem chama decide se reemite a lista mesmo assim). */
export async function renomearConversa(
  sessionId: string,
  titulo: string,
  workspaceDir: string,
  log?: LogDeConversas
): Promise<boolean> {
  if (!sessionIdValido(sessionId)) return false
  try {
    await renameSession(sessionId, titulo, { dir: dirParaSdk(workspaceDir) })
    return true
  } catch (err) {
    log?.write('conversas-erro', { acao: 'renomear', sessionId, erro: String(err).slice(0, 300) })
    return false
  }
}

/** `tagSession` — `grupo: null` tira a conversa do grupo. Nunca lança. */
export async function agruparConversa(
  sessionId: string,
  grupo: string | null,
  workspaceDir: string,
  log?: LogDeConversas
): Promise<boolean> {
  if (!sessionIdValido(sessionId)) return false
  try {
    await tagSession(sessionId, grupo, { dir: dirParaSdk(workspaceDir) })
    return true
  } catch (err) {
    log?.write('conversas-erro', { acao: 'agrupar', sessionId, erro: String(err).slice(0, 300) })
    return false
  }
}
