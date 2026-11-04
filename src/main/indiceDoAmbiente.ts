/**
 * O índice das PRÓPRIAS chamadas da Arquiteta ao ambiente (decisão do Jean, 2026-10-26, bloco 4 do checklist).
 *
 * Caso real (21/10, 0.1e): ela atribuiu a "alguém pela linha de comando" um erro no log da Api que era de um
 * comando dela mesma, da atividade anterior. As consultas já ficam em `observacoes/consultas-ao-ambiente.md` de
 * CADA atividade, mas uma sessão nova não abre a pasta da atividade que acabou de fechar — e foi esse o furo.
 * Aqui há uma linha por chamada, por PROJETO (não por atividade), que o bloco "Contexto do projeto" mostra:
 * hora, atividade, ambiente, o comando cortado e se deu certo.
 *
 * Fica em `<base da ponte>/sessoes/consultas-ao-ambiente-<apelido>.jsonl`: é a pasta de estado por projeto que a
 * ponte já usa (`arq-<apelido>.jsonl` e companhia moram ali). `~/acessos/<apelido>/` é a ficha do Jean, escrita só
 * pela mikoshi-web, e a pasta da atividade some para o `~/backlog` quando ela fecha.
 *
 * Nunca derruba a chamada: sem índice, a consulta continua valendo, só deixa de aparecer no contexto.
 */
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { join } from 'path'

export type TipoDeChamada = 'leitura' | 'sql' | 'escrita' | 'envio' | 'publicação'

export type EntradaDoIndice = {
  /** ISO. */
  em: string
  /** O slug da atividade, ou null quando a chamada foi feita sem atividade ativa. */
  atividade: string | null
  ambiente: string
  tipo: TipoDeChamada
  /** O comando (ou a consulta, ou "origem → destino"), numa linha só e cortado. */
  comando: string
  ok: boolean
  /** B2 (avaliação de 30/10, QA): os repositórios que a publicação/o envio cobriu; sem o campo, a entrada vale para a atividade inteira. */
  repositorios?: string[]
  /** B2: o que o envio disse da impressão digital (BR, ponte/ambiente.mjs). Sem o campo, nada foi conferido. */
  impressao?: 'igual' | 'diferente' | 'nao-conferida'
  /**
   * 01/11 (REIN): a primeira linha do `git log -1 --oneline` que a conferência da publicação leu no clone do ambiente — o commit que
   * ficou no ar. O cartão de merge o mostra em vez da prosa da Arquiteta, que afirmou um commit velho.
   */
  noAr?: string
  /** 04/11 (item 13): a impressão digital de cada pasta enviada (destino final, sem `.novo` → md5): é o que diz se um plano novo traz novidade. */
  digitais?: Record<string, string>
}

/** B2: os campos novos de uma linha do índice, lidos com tolerância (linha antiga não os tem). */
function camposDePublicacao(e: Partial<EntradaDoIndice>): Pick<EntradaDoIndice, 'repositorios' | 'impressao' | 'noAr' | 'digitais'> {
  return {
    ...(e.digitais && typeof e.digitais === 'object' ? { digitais: e.digitais } : {}),
    ...(typeof e.noAr === 'string' && e.noAr ? { noAr: e.noAr } : {}),
    ...(Array.isArray(e.repositorios) ? { repositorios: (e.repositorios as unknown[]).filter((r): r is string => typeof r === 'string') } : {}),
    ...(e.impressao === 'igual' || e.impressao === 'diferente' || e.impressao === 'nao-conferida' ? { impressao: e.impressao } : {})
  }
}

const LIMITE_COMANDO = 140
/** O arquivo é lido inteiro em toda sessão: passou disto, guarda só o fim. */
const LIMITE_ARQUIVO = 150_000
const LINHAS_QUE_FICAM = 400
export const DIAS_DO_INDICE = 7
export const MAX_NO_CONTEXTO = 10

export const arquivoDoIndice = (base: string, apelido: string): string => join(base, 'sessoes', `consultas-ao-ambiente-${apelido}.jsonl`)

export function registrarNoIndiceDoAmbiente(base: string | undefined, apelido: string | undefined, e: Omit<EntradaDoIndice, 'em' | 'comando'> & { comando: string; em?: string }): void {
  if (!base || !apelido) return
  try {
    const arq = arquivoDoIndice(base, apelido)
    mkdirSync(join(base, 'sessoes'), { recursive: true })
    const linha: EntradaDoIndice = { ...e, em: e.em ?? new Date().toISOString(), comando: e.comando.replace(/\s+/g, ' ').trim().slice(0, LIMITE_COMANDO) }
    appendFileSync(arq, `${JSON.stringify(linha)}\n`, 'utf8')
    if (statSync(arq).size > LIMITE_ARQUIVO) {
      const linhas = readFileSync(arq, 'utf8').split('\n').filter(Boolean)
      writeFileSync(arq, `${linhas.slice(-LINHAS_QUE_FICAM).join('\n')}\n`, 'utf8')
    }
  } catch {
    // Sem índice, a chamada continua valendo; só não aparece no contexto da próxima sessão.
  }
}

type FsLeitura = {
  existsSync: (p: string) => boolean
  readFileSync: (p: string, enc: 'utf8') => string
}

/** As chamadas dos últimos 7 dias, as `max` mais recentes, da mais nova para a mais velha. Arquivo ausente ou estragado = nenhuma. */
export function chamadasRecentes(base: string, apelido: string, agora: number, fs: FsLeitura, max = MAX_NO_CONTEXTO): EntradaDoIndice[] {
  const arq = arquivoDoIndice(base, apelido)
  if (!fs.existsSync(arq)) return []
  const corte = agora - DIAS_DO_INDICE * 24 * 3600 * 1000
  const achadas: EntradaDoIndice[] = []
  try {
    for (const l of fs.readFileSync(arq, 'utf8').split('\n')) {
      if (!l.trim()) continue
      try {
        const e = JSON.parse(l) as Partial<EntradaDoIndice>
        const t = Date.parse(String(e.em))
        if (Number.isNaN(t) || t < corte || t > agora + 60_000 || typeof e.comando !== 'string') continue
        achadas.push({ em: String(e.em), atividade: typeof e.atividade === 'string' ? e.atividade : null, ambiente: String(e.ambiente ?? '?'), tipo: (e.tipo ?? 'leitura') as TipoDeChamada, comando: e.comando, ok: e.ok !== false, ...camposDePublicacao(e) })
      } catch {
        // linha estragada (escrita cortada no meio): fica de fora, as outras valem
      }
    }
  } catch {
    return []
  }
  return achadas.sort((x, y) => Date.parse(y.em) - Date.parse(x.em)).slice(0, max)
}

/**
 * Todas as entradas de UMA atividade, sem o corte de 7 dias nem o teto do contexto (que existem para o bloco de contexto da sessão).
 * Quem usa é a regra "o que está no ar" (`publicacaoNoAr.ts`): uma atividade pode durar mais que a janela, e a publicação que importa
 * pode ser a mais antiga. Arquivo ausente ou estragado = nenhuma (a regra então fica inerte, nunca bloqueia no escuro).
 */
export function entradasDaAtividade(base: string, apelido: string, slug: string, fs: FsLeitura): EntradaDoIndice[] {
  const arq = arquivoDoIndice(base, apelido)
  if (!fs.existsSync(arq)) return []
  const achadas: EntradaDoIndice[] = []
  try {
    for (const l of fs.readFileSync(arq, 'utf8').split('\n')) {
      if (!l.trim()) continue
      try {
        const e = JSON.parse(l) as Partial<EntradaDoIndice>
        if (e.atividade !== slug || Number.isNaN(Date.parse(String(e.em))) || typeof e.comando !== 'string') continue
        achadas.push({ em: String(e.em), atividade: slug, ambiente: String(e.ambiente ?? '?'), tipo: (e.tipo ?? 'leitura') as TipoDeChamada, comando: e.comando, ok: e.ok !== false, ...camposDePublicacao(e) })
      } catch {
        // linha estragada: fica de fora, as outras valem
      }
    }
  } catch {
    return []
  }
  return achadas
}

const dataHora = (iso: string): string => {
  const p = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Sao_Paulo' }).formatToParts(new Date(iso))
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '??'
  return `${g('day')}/${g('month')} ${g('hour')}:${g('minute')}`
}

/** Uma linha por chamada, para o bloco de contexto. */
export function linhaDoIndice(e: EntradaDoIndice): string {
  return `- ${dataHora(e.em)} · ${e.ambiente} · ${e.tipo} · ${e.atividade ?? 'sem atividade'} · \`${e.comando}\` · ${e.ok ? 'ok' : 'ERRO ou recusada'}`
}

