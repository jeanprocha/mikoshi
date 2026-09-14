import { existsSync, readFileSync, writeFileSync } from 'fs'
import type { ModeloPreferido, Preferencias } from '../shared/types'

/**
 * G.14 onda 3 (§11 de docs/G14-AUDITORIA.md, item "O AGORA vira CONFIGURAÇÃO"):
 * as três chaves que hoje só existiam como env var — `MIKOSHI_MODEL`,
 * `MIKOSHI_ESPECULACAO`, `MIKOSHI_BACKCHANNEL` — ganham um controle na aba
 * CONFIGURAÇÃO, persistido aqui em `~/Mikoshi/preferencias.json`. `Preferencias`
 * mora em `shared/types.ts` (uma verdade só, §0.3.2: main e renderer leem o
 * MESMO tipo). Deliberadamente NÃO inclui `MIKOSHI_USAR_API` (G14-AUDITORIA
 * §11c: "não expor — risco de gasto") nem o modo discreto manual (seria
 * feature nova, não exposição do que já existe).
 */
export type { ModeloPreferido, Preferencias }

/** Quais campos a UI deve desenhar travados (com `title` explicando o motivo) — a env var sempre manda quando definida. */
export type CamposTravados = {
  modelo: boolean
  especulacao: boolean
  backchannel: boolean
}

/**
 * G.19 (docs/G19-ASSUNTOS.md §2.7): `versao` sobe para 2 com os três números
 * ajustáveis na aba CONFIGURAÇÃO — quantos assuntos ficam abertos ao mesmo
 * tempo, depois de quantos minutos sem fala um assunto fecha sozinho, e
 * quantos dias um assunto tocado continua aparecendo na lista da tela.
 * `migrar()` (abaixo) preenche os três com o padrão em qualquer arquivo de
 * versão anterior — os campos antigos (modelo/especulacao/backchannel) são
 * preservados normalmente, campo a campo, como sempre.
 */
const PADRAO: Preferencias = {
  versao: 2,
  assuntosAbertosMax: 3,
  assuntoOciosoMin: 10,
  assuntosRecentesDias: 7,
  modelo: 'auto',
  especulacao: true,
  backchannel: true,
  atalhoCtrlEspaco: 'comandos',
  arquitetaNoChat: 'marcos'
}

/** Um inteiro dentro de [min, max] — qualquer outra coisa (tipo errado, fora da faixa, fração) cai no padrão daquele campo. */
function numeroNaFaixa(v: unknown, min: number, max: number, padrao: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return padrao
  const inteiro = Math.trunc(v)
  return inteiro >= min && inteiro <= max ? inteiro : padrao
}

/** `Preferencias.modelo` (exceto 'auto') → o nome de modelo que `agent.ts`/`roteador.ts` reconhecem — mesmos três que `MODELO_POR_COMPLEXIDADE` (roteador.ts) usa, nunca um quarto nome inventado aqui. */
const NOME_DO_MODELO: Record<Exclude<ModeloPreferido, 'auto'>, string> = {
  haiku: 'claude-haiku-4-5',
  sonnet: 'claude-sonnet-5',
  opus: 'claude-opus-5'
}

function ehModeloValido(v: unknown): v is ModeloPreferido {
  return v === 'auto' || v === 'haiku' || v === 'sonnet' || v === 'opus'
}

/**
 * G.20 §4 — "Decisão do Jean" (docs/G20-AJUSTES-DE-INTERFACE.md §4): tirou o
 * push-to-talk do Ctrl+Espaço; o atalho agora abre o menu do `/` por padrão,
 * e só quem marcar `'falar'` na aba CONFIGURAÇÃO volta a ter o push-to-talk
 * de antes ali. Ausente ou qualquer outra coisa (arquivo de uma versão
 * anterior a este campo, valor corrompido) cai em `'comandos'`, o padrão.
 */
function ehAtalhoValido(v: unknown): v is Preferencias['atalhoCtrlEspaco'] {
  return v === 'comandos' || v === 'falar'
}

/**
 * G.24 §3.E — mesma regra de `ehAtalhoValido`: ausente ou qualquer outra
 * coisa (arquivo de antes deste campo, valor corrompido) cai em `'marcos'`,
 * o padrão que o doc pediu.
 */
function ehArquitetaNoChatValido(v: unknown): v is Preferencias['arquitetaNoChat'] {
  return v === 'marcos' || v === 'tudo'
}

/**
 * Normaliza qualquer coisa lida do disco (ou vinda de um `set` parcial) para
 * uma `Preferencias` válida — arquivo corrompido (JSON quebrado, tipo errado,
 * campo faltando, `versao` de outra rodada) nunca trava o boot: cada campo
 * inválido cai no PADRÃO daquele campo, isolado dos vizinhos que ainda são
 * bons (mesmo espírito de `ilha/palco/tamanhos.ts`, G.14 onda 2).
 */
function migrar(dados: unknown): Preferencias {
  const d = (dados && typeof dados === 'object' ? dados : {}) as Record<string, unknown>
  return {
    versao: 2,
    assuntosAbertosMax: numeroNaFaixa(d.assuntosAbertosMax, 1, 5, PADRAO.assuntosAbertosMax),
    assuntoOciosoMin: numeroNaFaixa(d.assuntoOciosoMin, 2, 120, PADRAO.assuntoOciosoMin),
    assuntosRecentesDias: numeroNaFaixa(d.assuntosRecentesDias, 1, 60, PADRAO.assuntosRecentesDias),
    modelo: ehModeloValido(d.modelo) ? d.modelo : PADRAO.modelo,
    especulacao: typeof d.especulacao === 'boolean' ? d.especulacao : PADRAO.especulacao,
    backchannel: typeof d.backchannel === 'boolean' ? d.backchannel : PADRAO.backchannel,
    atalhoCtrlEspaco: ehAtalhoValido(d.atalhoCtrlEspaco) ? d.atalhoCtrlEspaco : PADRAO.atalhoCtrlEspaco,
    arquitetaNoChat: ehArquitetaNoChatValido(d.arquitetaNoChat)
      ? d.arquitetaNoChat
      : PADRAO.arquitetaNoChat
  }
}

/**
 * Lê/escreve `~/Mikoshi/preferencias.json` — mesmo molde de `EstadoSessao`
 * (estadoSessao.ts): cache em memória, escrita síncrona best-effort (não
 * persistir não derruba a sessão em curso), migração silenciosa de qualquer
 * conteúdo inesperado. Vale pela mesa também (`config:preferencias` não entra
 * em `CANAIS_SO_LOCAIS`, index.ts) — é o Jean autenticado onde estiver, só o
 * microfone é exclusivo de cada lado.
 */
export class PreferenciasService {
  private cache: Preferencias

  constructor(private caminho: string) {
    this.cache = this.ler()
  }

  private ler(): Preferencias {
    try {
      if (!existsSync(this.caminho)) return { ...PADRAO }
      return migrar(JSON.parse(readFileSync(this.caminho, 'utf8')))
    } catch {
      return { ...PADRAO }
    }
  }

  private salvar(): void {
    try {
      writeFileSync(this.caminho, JSON.stringify(this.cache), 'utf8')
    } catch {
      // não persistir a preferência não é motivo para derrubar a sessão em curso
    }
  }

  /** O que está gravado agora — sem aplicar env (ver `modeloEfetivo`/`especulacaoEfetiva`/`backchannelEfetiva` abaixo para o valor que de fato vale). */
  atual(): Preferencias {
    return { ...this.cache }
  }

  /** Set PARCIAL — só os campos presentes em `parcial` mudam; os outros mantêm o valor já gravado. */
  definir(parcial: Partial<Omit<Preferencias, 'versao'>>): Preferencias {
    this.cache = migrar({ ...this.cache, ...parcial })
    this.salvar()
    return this.atual()
  }
}

/** Quais campos a env var trava — a UI usa para desabilitar o controle com um `title` explicando. */
export function camposTravadosPorEnv(): CamposTravados {
  return {
    modelo: !!process.env.MIKOSHI_MODEL,
    especulacao: process.env.MIKOSHI_ESPECULACAO !== undefined,
    backchannel: process.env.MIKOSHI_BACKCHANNEL !== undefined
  }
}

/**
 * O modelo fixo que vale AGORA — `MIKOSHI_MODEL` primeiro (válvula de escape
 * do Jean, `env.ts`/`agent.ts`), a preferência persistida depois, `null`
 * quando é para o roteador decidir sozinho ('auto', o padrão). `agent.ts`
 * (`AgentService.rotearPeloTexto`) lê isto a cada turno — mudar a preferência
 * no meio de uma conversa vale a partir do PRÓXIMO turno, sem reiniciar a
 * sessão (mesmo mecanismo de troca que o roteador já usa, `trocaPendente`/
 * `q.setModel`).
 */
export function modeloEfetivo(pref: Preferencias): string | null {
  if (process.env.MIKOSHI_MODEL) return process.env.MIKOSHI_MODEL
  if (pref.modelo === 'auto') return null
  return NOME_DO_MODELO[pref.modelo]
}

/** Idem, para a especulação de turno (G.10.9, `especulacao.ts`) — `index.ts` recomputa a cada mudança de preferência, e cada ponto de checagem lê a variável ao vivo (nunca um valor capturado no boot). */
export function especulacaoEfetiva(pref: Preferencias): boolean {
  if (process.env.MIKOSHI_ESPECULACAO !== undefined) return process.env.MIKOSHI_ESPECULACAO !== '0'
  return pref.especulacao
}

/** Idem, para o backchannel (G.10.10, `backchannel.ts`). */
export function backchannelEfetivo(pref: Preferencias): boolean {
  if (process.env.MIKOSHI_BACKCHANNEL !== undefined) return process.env.MIKOSHI_BACKCHANNEL !== '0'
  return pref.backchannel
}
