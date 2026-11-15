/**
 * Relógio de Brasília para tudo que o Jean (ou o techlead) lê: PLAN.md, histórico, cartões, nomes de pasta.
 * A VPS roda em UTC, e getHours()/getDate() do processo saíam 3 horas adiantados (avaliação de 14/11, G2 de 15/11).
 * Brasil sem horário de verão desde 2019: o fuso fixo é seguro.
 */
const FUSO = 'America/Sao_Paulo'

const FORMATO = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** As partes (ano, mês, dia, hora, minuto) de um instante, em Brasília. */
function partes(d: Date): Record<string, string> {
  const p: Record<string, string> = {}
  for (const x of FORMATO.formatToParts(d)) p[x.type] = x.value
  // Alguns motores devolvem "24" à meia-noite mesmo com h23: normaliza.
  if (p.hour === '24') p.hour = '00'
  return p
}

/** HH:MM em Brasília. */
export function horaBrasilia(d: Date = new Date()): string {
  const p = partes(d)
  return `${p.hour}:${p.minute}`
}

/** AAAA-MM-DD em Brasília (a pasta da atividade nasce com a data do Jean, não a de UTC). */
export function dataBrasilia(d: Date = new Date()): string {
  const p = partes(d)
  return `${p.year}-${p.month}-${p.day}`
}

/** DD/MM em Brasília. */
export function diaMesBrasilia(d: Date = new Date()): string {
  const p = partes(d)
  return `${p.day}/${p.month}`
}
