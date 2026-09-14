import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { Boletim } from '../shared/types'

/**
 * G.24 §3.F (docs/G24-ANALISE-DE-USO-E-UX.md §3.F, "a Mikoshi no bolso") —
 * a Arquiteta no Telegram. As esperas de horas por uma decisão acontecem
 * quando o Jean não está no PC; ao vivo ele decide em 20s — este serviço
 * leva as decisões (pergunta comum, gate do plano) e o boletim de entrega
 * até o celular, pela Bot API por HTTPS puro (`fetch`, sem dependência
 * nova, mesmo espírito de `iniciativas.ts`: sem `electron`, bundlável e
 * testável em Node puro).
 *
 * DOIS ARQUIVOS em `~/Mikoshi/` (nunca no repo, nunca em log/chat/código —
 * mesma régua de qualquer token nesta casa):
 *  - `telegram.txt`: o token do bot (primeira linha). Sem ele, o serviço
 *    fica DESLIGADO — `iniciar()` loga `telegram-desligado` uma vez e para.
 *  - `telegram-chat.txt`: o chat id autorizado. Se já existir, é lido no
 *    boot. Se não existir, o PRÓPRIO serviço grava o chat id sozinho na
 *    primeira mensagem `/start` que receber de alguém — e a partir daí só
 *    aceita ESSE chat; qualquer outro é ignorado e logado como
 *    `telegram-ignorado` (nunca o texto, só o motivo).
 *
 * Long polling (`getUpdates`, `timeout: 50`) em vez de webhook: não exige
 * porta aberta nem domínio público — o mesmo motivo de a conexão SSH da VPS
 * (G.15) ser persistente em vez de exigir um servidor batendo na Mikoshi.
 * Reconexão com backoff exponencial (1s → 30s, resetado a cada sucesso).
 *
 * Auditoria: só ids/tipos, NUNCA o texto da pergunta/resposta (mesma régua
 * do resto da casa — ver o comentário de `AuditLog`).
 */

/** Uma pergunta comum da Arquiteta, pronta para virar um cartão no Telegram. */
export type DecisaoParaTelegram = {
  id: string
  apelido: string
  texto: string
  /** Rótulos das opções (já sem o `porque`, que não cabe num botão) — ver `OpcaoDaArquiteta` em shared/types.ts. */
  opcoes?: string[]
  /** O rótulo da opção recomendada, quando houver — marcada com "· recomendada". */
  recomendacao?: string
}

/** Um gate do plano, pronto para virar um cartão no Telegram. */
export type GateParaTelegram = {
  id: string
  apelido: string
  texto: string
  titulo?: string
  /** As fases do plano — só para o botão "ver fases"; sem isto o botão ainda aparece, mas devolve "sem checklist". */
  fases?: Array<{ numero: number; nome: string; teste: string }>
}

/** O boletim de entrega (G.24 §3.C) — as mesmas quatro linhas do painel, mais o apelido/título para dar contexto sem o palco por perto. */
export type BoletimParaTelegram = Boletim & { apelido: string; titulo?: string }

/**
 * O que volta de uma resposta pelo Telegram — `tipo` diz qual despacho
 * chamar (`arquiteta:responder-pergunta` ou `arquiteta:decidir-plano`, ver
 * `index.ts`), do MESMO jeito que a tela já decide entre os dois.
 */
export type RespostaPeloTelegram = {
  apelido: string
  tipo: 'pergunta' | 'gate-plano'
  opcao?: string
  texto: string
  decisao?: 'aprovar' | 'reprovar'
}

type Log = { write: (evento: string, dados?: Record<string, unknown>) => void }

type Opcoes = {
  /** ~/Mikoshi — mesmo baseDir de `iniciativas.ts`; os dois arquivos moram direto nele, sem subpasta. */
  baseDir: string
  log?: Log
  /** A resposta chegou — index.ts chama o MESMO caminho que a tela usa (`trabalho.responderPergunta`/`responderArquiteta`). */
  aoResponder: (id: string, resposta: RespostaPeloTelegram) => void
  /** Injetável para o teste seco — sem isto o teste bateria na API de verdade. */
  fetchImpl?: typeof fetch
  /** Injetável para o teste seco não esperar o backoff de verdade (mesmo padrão de `agora` em `iniciativas.ts`). */
  esperar?: (ms: number) => Promise<void>
}

const ARQUIVO_TOKEN = 'telegram.txt'
const ARQUIVO_CHAT = 'telegram-chat.txt'
const BACKOFF_INICIAL_MS = 1000
const BACKOFF_MAX_MS = 30_000

type AtualizacaoTelegram = {
  update_id: number
  message?: { chat: { id: number | string }; text?: string }
  callback_query?: {
    id: string
    data?: string
    message?: { chat: { id: number | string } }
  }
}

export class TelegramService {
  private token: string | null
  private chatId: string | null
  private offset = 0
  private parando = false
  private backoffMs = BACKOFF_INICIAL_MS
  private fetchImpl: typeof fetch
  private esperar: (ms: number) => Promise<void>
  /** "outro…" pediu texto livre — a PRÓXIMA mensagem de texto do chat autorizado é a resposta a esta pergunta. */
  private idEsperandoTextoLivre: string | null = null
  /** Perguntas com cartão vivo no Telegram — precisa do `apelido`/rótulos para montar `RespostaPeloTelegram` quando o botão chega (`callback_data` só carrega o índice). */
  private perguntasAbertas = new Map<string, { apelido: string; opcoes: string[] }>()
  private gatesAbertos = new Map<
    string,
    { apelido: string; fases?: Array<{ numero: number; nome: string; teste: string }> }
  >()

  constructor(private opts: Opcoes) {
    this.fetchImpl = opts.fetchImpl ?? fetch
    this.esperar = opts.esperar ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.token = this.lerLinha(this.caminhoToken())
    this.chatId = this.lerLinha(this.caminhoChat())
  }

  private caminhoToken(): string {
    return join(this.opts.baseDir, ARQUIVO_TOKEN)
  }

  private caminhoChat(): string {
    return join(this.opts.baseDir, ARQUIVO_CHAT)
  }

  private lerLinha(caminho: string): string | null {
    try {
      if (!existsSync(caminho)) return null
      const linha = readFileSync(caminho, 'utf8').split('\n')[0]?.trim()
      return linha || null
    } catch {
      return null
    }
  }

  private salvarChatId(id: string): void {
    try {
      mkdirSync(this.opts.baseDir, { recursive: true })
      writeFileSync(this.caminhoChat(), id, 'utf8')
    } catch (err) {
      this.opts.log?.write('telegram-erro', { etapa: 'salvar-chat', erro: String(err) })
    }
  }

  /** Verdadeiro só quando há token E chat autorizado — o que a tela/vitrine podem perguntar antes de contar com o Telegram. */
  get pronto(): boolean {
    return !!this.token && !!this.chatId
  }

  /** Liga o long polling se houver token — chamar UMA vez no boot. Sem token, `telegram-desligado` uma vez e nada mais acontece. */
  iniciar(): void {
    if (!this.token) {
      this.opts.log?.write('telegram-desligado')
      return
    }
    this.parando = false
    void this.laco()
  }

  parar(): void {
    this.parando = true
  }

  private async chamar<T>(metodo: string, corpo: Record<string, unknown>): Promise<T | null> {
    if (!this.token) return null
    try {
      const r = await this.fetchImpl(`https://api.telegram.org/bot${this.token}/${metodo}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(corpo)
      })
      const j = (await r.json()) as { ok: boolean; result?: T; error_code?: number }
      if (!j.ok) {
        this.opts.log?.write('telegram-api-erro', { metodo, codigo: j.error_code ?? null })
        return null
      }
      return j.result ?? null
    } catch (err) {
      this.opts.log?.write('telegram-api-erro', { metodo, erro: String(err) })
      return null
    }
  }

  // --- envio ---------------------------------------------------------------

  async enviar(texto: string): Promise<void> {
    if (!this.chatId) {
      this.opts.log?.write('telegram-sem-chat')
      return
    }
    await this.chamar('sendMessage', { chat_id: this.chatId, text: texto })
  }

  /** `pergunta.tipo === 'pergunta'` (não o gate) — um botão por opção, a recomendada marcada, mais "outro…". */
  async enviarDecisao(pergunta: DecisaoParaTelegram): Promise<void> {
    if (!this.chatId) {
      this.opts.log?.write('telegram-sem-chat')
      return
    }
    const opcoes = pergunta.opcoes ?? []
    this.perguntasAbertas.set(pergunta.id, { apelido: pergunta.apelido, opcoes })
    const linhas = opcoes.map((rotulo, i) => [
      {
        text: rotulo === pergunta.recomendacao ? `${rotulo} · recomendada` : rotulo,
        callback_data: `p|${pergunta.id}|o${i}`
      }
    ])
    linhas.push([{ text: 'outro…', callback_data: `p|${pergunta.id}|outro` }])
    await this.chamar('sendMessage', {
      chat_id: this.chatId,
      text: `🏗 ${pergunta.apelido}\n\n${pergunta.texto}`,
      reply_markup: { inline_keyboard: linhas }
    })
  }

  /** O gate do plano: aprovar / reprovar / ver fases — "ver fases" não decide nada, só manda o checklist em texto. */
  async enviarGate(gate: GateParaTelegram): Promise<void> {
    if (!this.chatId) {
      this.opts.log?.write('telegram-sem-chat')
      return
    }
    this.gatesAbertos.set(gate.id, { apelido: gate.apelido, fases: gate.fases })
    const linhas: Array<Array<{ text: string; callback_data: string }>> = [
      [
        { text: 'aprovar', callback_data: `g|${gate.id}|aprovar` },
        { text: 'reprovar', callback_data: `g|${gate.id}|reprovar` }
      ]
    ]
    if (gate.fases?.length) linhas.push([{ text: 'ver fases', callback_data: `g|${gate.id}|fases` }])
    const titulo = gate.titulo ? ` — ${gate.titulo}` : ''
    await this.chamar('sendMessage', {
      chat_id: this.chatId,
      text: `🚦 gate do plano — ${gate.apelido}${titulo}\n\n${gate.texto}`,
      reply_markup: { inline_keyboard: linhas }
    })
  }

  /** O boletim de entrega (G.24 §3.C) — quatro linhas fixas, sem botão (é notícia, não pede decisão). */
  async enviarBoletim(boletim: BoletimParaTelegram): Promise<void> {
    if (!this.chatId) {
      this.opts.log?.write('telegram-sem-chat')
      return
    }
    const titulo = boletim.titulo ? ` — ${boletim.titulo}` : ''
    const texto =
      `📦 ${boletim.apelido}${titulo}\n\n` +
      // G.25 §9 (R4d, item 6): Produção vai PRIMEIRO, quando existe — a
      // mesma régua do texto do aviso (arquiteta.ts): a prova de que foi
      // para produção não pode ficar atrás de nada que possa cortar.
      (boletim.producao ? `Produção: ${boletim.producao}\n` : '') +
      `Pronto: ${boletim.pronto}\n` +
      `Do plano: ${boletim.doPlano}\n` +
      `Não confirmei: ${boletim.naoConfirmado}\n` +
      `Custo e tempo: ${boletim.custoTempo}` +
      // G.27 §3: a SEXTA linha, só quando existe — mesma régua de `producao`,
      // logo acima.
      (boletim.nits ? `\nPolimento: ${boletim.nits}` : '') +
      // G.28 §3 E5: a SÉTIMA linha, só quando a atividade tem critérios
      // numerados na SPEC — mesma régua de `nits`, logo acima.
      (boletim.criterios ? `\nCritérios: ${boletim.criterios}` : '')
    await this.chamar('sendMessage', { chat_id: this.chatId, text: texto })
  }

  // --- recebimento -----------------------------------------------------------

  private async processarMensagem(msg: NonNullable<AtualizacaoTelegram['message']>): Promise<void> {
    const chatId = String(msg.chat.id)
    const texto = typeof msg.text === 'string' ? msg.text.trim() : ''

    if (!this.chatId) {
      // Ninguém registrado ainda: só `/start` grava — qualquer outra coisa
      // que chegue antes disso é ignorada sem virar registro (não sabemos
      // ainda se é o Jean).
      if (texto.startsWith('/start')) {
        this.chatId = chatId
        this.salvarChatId(chatId)
        this.opts.log?.write('telegram-chat-registrado')
        await this.chamar('sendMessage', {
          chat_id: chatId,
          text: 'Pronto — as decisões e os boletins da Mikoshi chegam por aqui a partir de agora.'
        })
      } else {
        this.opts.log?.write('telegram-ignorado', { motivo: 'sem-registro' })
      }
      return
    }

    if (chatId !== this.chatId) {
      // Um chat diferente do registrado — nunca aceito, nunca logado com o texto.
      this.opts.log?.write('telegram-ignorado', { motivo: 'outro-chat' })
      return
    }

    if (texto.startsWith('/start')) {
      await this.chamar('sendMessage', { chat_id: chatId, text: 'Já estamos conectados.' })
      return
    }

    if (this.idEsperandoTextoLivre) {
      const id = this.idEsperandoTextoLivre
      const aberta = this.perguntasAbertas.get(id)
      this.idEsperandoTextoLivre = null
      this.perguntasAbertas.delete(id)
      this.opts.log?.write('telegram-resposta', { id, tipo: 'pergunta', via: 'outro' })
      this.opts.aoResponder(id, { apelido: aberta?.apelido ?? '', tipo: 'pergunta', texto })
      return
    }

    // Texto solto, sem nenhuma pergunta esperando "outro…" — fora do escopo
    // desta rodada (G.24 §7 decisão 3: conversa comum não chega por aqui).
    this.opts.log?.write('telegram-texto-sem-uso')
  }

  private async processarCallback(
    cq: NonNullable<AtualizacaoTelegram['callback_query']>
  ): Promise<void> {
    const chatId = cq.message?.chat ? String(cq.message.chat.id) : null
    if (!this.chatId || chatId !== this.chatId) {
      await this.chamar('answerCallbackQuery', { callback_query_id: cq.id })
      this.opts.log?.write('telegram-ignorado', { motivo: 'outro-chat' })
      return
    }

    const data = cq.data ?? ''
    const [prefixo, id, acao] = data.split('|')

    if (prefixo === 'p' && id && acao) {
      const aberta = this.perguntasAbertas.get(id)
      if (acao === 'outro') {
        this.idEsperandoTextoLivre = id
        await this.chamar('answerCallbackQuery', {
          callback_query_id: cq.id,
          text: 'Manda a resposta em texto.'
        })
        return
      }
      const idx = Number(acao.slice(1))
      const rotulo = aberta?.opcoes[idx]
      await this.chamar('answerCallbackQuery', {
        callback_query_id: cq.id,
        text: rotulo ? `Ok: ${rotulo}` : 'Ok.'
      })
      this.perguntasAbertas.delete(id)
      this.opts.log?.write('telegram-resposta', { id, tipo: 'pergunta', via: 'botao' })
      this.opts.aoResponder(id, {
        apelido: aberta?.apelido ?? '',
        tipo: 'pergunta',
        opcao: rotulo,
        texto: rotulo ?? ''
      })
      return
    }

    if (prefixo === 'g' && id && acao) {
      const aberta = this.gatesAbertos.get(id)
      if (acao === 'fases') {
        await this.chamar('answerCallbackQuery', { callback_query_id: cq.id })
        const linhas = (aberta?.fases ?? []).map((f) => `${f.numero}. ${f.nome} — ${f.teste}`)
        await this.chamar('sendMessage', {
          chat_id: this.chatId,
          text: linhas.length ? linhas.join('\n') : 'sem checklist de fases nesta sessão.'
        })
        return
      }
      const decisao = acao === 'aprovar' ? 'aprovar' : 'reprovar'
      await this.chamar('answerCallbackQuery', {
        callback_query_id: cq.id,
        text: decisao === 'aprovar' ? 'Aprovado.' : 'Reprovado.'
      })
      this.gatesAbertos.delete(id)
      this.opts.log?.write('telegram-resposta', { id, tipo: 'gate-plano', via: 'botao' })
      this.opts.aoResponder(id, {
        apelido: aberta?.apelido ?? '',
        tipo: 'gate-plano',
        decisao,
        texto: decisao === 'aprovar' ? 'aprovado pelo Telegram' : 'reprovado pelo Telegram'
      })
    }
  }

  // --- long polling ----------------------------------------------------------

  /**
   * Uma volta: `getUpdates`, processa cada atualização, avança o offset.
   * Erro de rede/API cresce o backoff; sucesso (mesmo com zero atualizações)
   * reseta. Exposto à parte de `laco()` para o teste seco rodar uma volta
   * de cada vez, sem loop infinito nem esperar de verdade.
   */
  async cicloDeAtualizacoes(): Promise<void> {
    const atualizacoes = await this.chamar<AtualizacaoTelegram[]>('getUpdates', {
      offset: this.offset,
      timeout: 50,
      allowed_updates: ['message', 'callback_query']
    })
    if (atualizacoes === null) {
      await this.esperar(this.backoffMs)
      this.backoffMs = Math.min(this.backoffMs * 2, BACKOFF_MAX_MS)
      return
    }
    this.backoffMs = BACKOFF_INICIAL_MS
    for (const upd of atualizacoes) {
      if (typeof upd.update_id === 'number') this.offset = upd.update_id + 1
      if (upd.message) await this.processarMensagem(upd.message)
      if (upd.callback_query) await this.processarCallback(upd.callback_query)
    }
  }

  private async laco(): Promise<void> {
    while (!this.parando) {
      try {
        await this.cicloDeAtualizacoes()
      } catch (err) {
        this.opts.log?.write('telegram-erro', { etapa: 'laco', erro: String(err) })
        await this.esperar(this.backoffMs)
        this.backoffMs = Math.min(this.backoffMs * 2, BACKOFF_MAX_MS)
      }
    }
  }

  /** Só para o teste seco — nunca expõe token nem chat id, só o número do backoff atual. */
  backoffAtualMs(): number {
    return this.backoffMs
  }
}
