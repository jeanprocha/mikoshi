/**
 * PENDENCIAS-V3 1.33 (BH, quinta atividade da REIN, 30/10) — o TETO DE IMPASSE do dev.
 *
 * O caso: a fase 15 (correção do review: "corrija a fórmula de tem_mais") ficou 53 min e US$ 7,42 (12% da atividade, 72 chamadas,
 * contexto a 399 mil) com o dev PROVANDO que a fórmula não tinha correção sem estado — e terminou sem diff do item. Só então o techlead
 * pediu triagem, e o Jean resolveu em 30 s com uma quarta opção (o front decide pelo `meta.total`). O dev não tinha teto de impasse: a
 * instrução veio do review como [bloqueia] sem olhar se era corrigível, e ele insistiu nela por uma hora.
 *
 * Este módulo é PURO (sem I/O, sem relógio próprio): o harness (`rodarExecutor`, arquiteta.ts) alimenta o vigia com os eventos do dev e
 * com a hora, e o teste seco (`scripts/testar-impasse.mjs`) faz o mesmo com um relógio inventado. Quatro peças:
 *  - `ehEscritaDoDev`: este uso de ferramenta altera arquivo? (Edit, Write, MultiEdit, NotebookEdit; Bash só quando o comando escreve);
 *  - `avaliarImpasse`: a decisão — passou o teto sem NENHUMA escrita desde o início, ou passou o teto desde a última escrita com a
 *    narração mais recente dizendo que não tem saída;
 *  - `criarVigiaDeImpasse`: o estado (última escrita, última narração) em volta da decisão;
 *  - os TEXTOS: o bloco que o dev recebe no pedido, a resposta que o techlead recebe e a frase do revisor sobre [bloqueia] de fórmula.
 */
import { TETOS_DOS_AGENTES } from './descricoes'

/** A narração do dev que, junto de um tempo sem escrever, caracteriza impasse (e não só uma exploração longa). */
export const RE_NARRACAO_DE_IMPASSE = /imposs[ií]vel|não (dá|tem como|é corrig)|impasse|sem solução/i

/** Quem escreve arquivo, pelo nome da ferramenta. O resto (Read, Grep, Glob, Task…) só lê. */
const FERRAMENTAS_DE_ESCRITA = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

/**
 * O Bash que escreve: redireciona para arquivo (`>`, `>>`), `tee`, `sed -i`, `mv`, `cp`, `git apply` (e os parentes óbvios: `patch`,
 * `touch`, `rm`, `mkdir`). Antes de procurar o `>` tira o que NÃO é escrita em arquivo — `2>&1`, `>&2`, `2>/dev/null`, `> /dev/null`,
 * `=>` e `->` de código —, senão todo `npm test 2>&1` zeraria o relógio e o impasse nunca seria visto (o dev da fase 15 rodou scripts
 * assim o tempo todo). Errar para "é escrita" só adia o impasse (o status de antes); errar para "não é" interrompe um dev que trabalha —
 * por isso a lista é de comandos que escrevem DE VERDADE.
 */
export function bashEscreve(comando: string): boolean {
  const limpo = comando
    .replace(/\d*>&\d+/g, ' ')
    .replace(/&?\d*>>?\s*\/dev\/null/g, ' ')
    .replace(/=>|->|<-|>=|<=/g, ' ')
  if (/(^|[^<>])>{1,2}\s*[^\s&>=]/.test(limpo)) return true
  return /(^|[\s;&|(])(tee|mv|cp|patch|touch|rm|mkdir)(\s|$)/.test(limpo) || /\bsed\s+(-[a-zA-Z]*i\b|--in-place)/.test(limpo) || /\bgit\s+apply\b/.test(limpo)
}

/** Este uso de ferramenta do dev (evento `ferramenta-inicio`: `nome` e `input`) altera arquivo? */
export function ehEscritaDoDev(nome: string, input?: unknown): boolean {
  if (FERRAMENTAS_DE_ESCRITA.has(nome)) return true
  if (nome !== 'Bash') return false
  const comando = input && typeof input === 'object' ? (input as { command?: unknown }).command : undefined
  return typeof comando === 'string' && bashEscreve(comando)
}

export type EntradaDoImpasse = {
  /** Quando a execução da fase começou (ms). */
  inicio: number
  /** Quando o dev usou a última ferramenta de escrita (ms); `null` se ainda não escreveu nada. */
  ultimaEscrita: number | null
  agora: number
  /** A narração mais recente do dev (o último texto antes de uma ferramenta). */
  narracao: string
  /** Quanto tempo sem escrita vale impasse (ms). */
  teto: number
}

export type DecisaoDeImpasse = {
  impasse: boolean
  /** `sem-escrita`: o teto inteiro sem escrever nada; `parado-apos-escrita`: o teto desde a última escrita, e o dev diz que não tem saída. */
  motivo?: 'sem-escrita' | 'parado-apos-escrita'
  /** Há quanto tempo o dev não altera arquivo (desde a última escrita, ou desde o início), em ms. */
  semEscritaMs: number
}

/**
 * A decisão. Sem nenhuma escrita desde o início: impasse no teto, sem olhar a narração (o dev que leu 15 min e não escreveu nada está
 * explorando demais ou preso — nos dois casos o techlead precisa saber). Com escrita: o relógio é o da ÚLTIMA escrita, e o tempo sozinho
 * não basta (um dev que escreveu, rodou uma suíte de 20 min e voltou trabalha) — a narração tem de dizer que não há saída.
 */
export function avaliarImpasse(e: EntradaDoImpasse): DecisaoDeImpasse {
  if (e.ultimaEscrita === null) {
    const semEscritaMs = Math.max(0, e.agora - e.inicio)
    return semEscritaMs >= e.teto ? { impasse: true, motivo: 'sem-escrita', semEscritaMs } : { impasse: false, semEscritaMs }
  }
  const semEscritaMs = Math.max(0, e.agora - e.ultimaEscrita)
  if (semEscritaMs >= e.teto && RE_NARRACAO_DE_IMPASSE.test(e.narracao)) return { impasse: true, motivo: 'parado-apos-escrita', semEscritaMs }
  return { impasse: false, semEscritaMs }
}

/**
 * O teto em vigor: `TETOS_DOS_AGENTES.impasseDoExecutorMs` (15 min), ou o `MIKOSHI_IMPASSE_DO_EXECUTOR_MS` do ambiente (o teste seco o
 * baixa para milissegundos; na VPS ninguém o define). Valor inválido volta ao padrão.
 */
export function tetoDeImpasseMs(env: Record<string, string | undefined> = {}): number {
  const n = Number(env.MIKOSHI_IMPASSE_DO_EXECUTOR_MS)
  return Number.isFinite(n) && n > 0 ? n : TETOS_DOS_AGENTES.impasseDoExecutorMs
}

/** De quanto em quanto tempo o harness reavalia (o dev pode ficar minutos sem emitir evento nenhum): a quarta parte do teto, entre 20 ms e 30 s. */
export function intervaloDoImpasseMs(teto: number): number {
  return Math.min(TETOS_DOS_AGENTES.intervaloDoImpasseMs, Math.max(20, Math.floor(teto / 4)))
}

export type VigiaDeImpasse = {
  /** Cada evento repassado do dev (`texto` guarda a narração, `ferramenta-inicio` de escrita zera o relógio). */
  aoEvento: (msg: Record<string, unknown>, agora?: number) => void
  avaliar: (agora?: number) => DecisaoDeImpasse
  narracao: () => string
  ultimaEscrita: () => number | null
}

export function criarVigiaDeImpasse(opcoes: { inicio: number; teto: number }): VigiaDeImpasse {
  let ultimaEscrita: number | null = null
  let narracao = ''
  return {
    aoEvento(msg, agora = Date.now()) {
      if (msg.event === 'texto' && typeof msg.texto === 'string' && msg.texto.trim()) narracao = msg.texto
      else if (msg.event === 'ferramenta-inicio' && ehEscritaDoDev(String(msg.nome ?? ''), msg.input)) ultimaEscrita = agora
    },
    avaliar: (agora = Date.now()) => avaliarImpasse({ inicio: opcoes.inicio, ultimaEscrita, agora, narracao, teto: opcoes.teto }),
    narracao: () => narracao,
    ultimaEscrita: () => ultimaEscrita
  }
}

/** O dev terminou DECLARANDO o impasse (o bloco do pedido manda escrever "IMPASSE: …" e parar)? Então o harness marca a fase sem esperar o teto. */
export function relatoDeImpasse(resultado: string): boolean {
  return /^\s*\**\s*IMPASSE\s*:/i.test(resultado)
}

/** Um trecho do relato/narração, numa linha, para o texto do impasse. */
const trecho = (s: string, n = 700): string => {
  const limpo = s.replace(/\s+/g, ' ').trim()
  return limpo.length > n ? `${limpo.slice(0, n - 1)}…` : limpo
}

export type ImpassePersistido = {
  /** ISO. */
  em: string
  minutos: number
  motivo: 'sem-escrita' | 'parado-apos-escrita' | 'declarado'
  /** A última narração do dev (ou o "IMPASSE: …" que ele escreveu), até 700 caracteres. */
  narracao: string
}

/** O que `executar_fase` diz ao techlead quando o dev bateu no teto (ou declarou o impasse). */
export function textoDoImpasse(i: Pick<ImpassePersistido, 'minutos' | 'motivo' | 'narracao'>): string {
  const instrucao =
    'Não abra tentativa 2: registre o achado e chame pedir_triagem (bloqueia) com o fato e as alternativas que ele apontou.'
  if (i.motivo === 'declarado') {
    return `IMPASSE (declarado pelo dev, depois de ${i.minutos} min): ${trecho(i.narracao)}. ${instrucao}`
  }
  const base = `IMPASSE: o dev ficou ${i.minutos} min sem alterar arquivo — ${trecho(i.narracao) || '(sem narração)'}.`
  return `${base} ${instrucao}`
}

/**
 * O bloco que o dev recebe no pedido de toda fase de código (`rodarFaseNaPasta`): parar cedo e dizer o fato, em vez de provar a
 * impossibilidade por uma hora. Curto de propósito — o dev lê o pedido inteiro antes de agir.
 */
export const BLOCO_DE_IMPASSE_DO_DEV =
  "**Impasse:** se concluir que a instrução não se cumpre como está escrita (fórmula impossível, contrato que precisa mudar, decisão que não é sua), PARE em até 10 minutos: escreva 'IMPASSE: <fato medido>; <2–3 alternativas, cada uma com o que muda>' e termine — não prove a impossibilidade por horas. " +
  `A plataforma interrompe a fase que passa ${TETOS_DOS_AGENTES.impasseDoExecutorMs / 60_000} minutos sem você alterar arquivo e a devolve ao techlead como impasse.`

/** A frase que o revisor recebe junto da régua de níveis: [bloqueia] numa fórmula ou num contrato diz a correção, ou manda para a triagem. */
export const FRASE_DO_REVISOR_SOBRE_BLOQUEIO =
  'Um [bloqueia] numa fórmula ou num contrato diz a correção que você espera, ou "decisão de contrato — triagem"; nunca só "corrija" (o dev da quinta atividade da REIN gastou 53 min provando que a fórmula não tinha a correção que o review pediu).'
