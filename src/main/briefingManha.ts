import { query } from '@anthropic-ai/claude-agent-sdk'
import type { IniciativasService } from './iniciativas'

/**
 * O BRIEFING DA MANHÃ (etapa 9.7, docs/G9-CABINE.md §4 9.7).
 *
 * Falado na PRIMEIRA atividade do Jean no dia (primeiro "não ocioso" depois
 * das 5h) — não num horário fixo, porque um horário fixo falaria sozinho
 * numa sala vazia ou esperaria o Jean sentado. Quem decide QUANDO chamar
 * `tentar()` é `index.ts`, olhando o `ContextoService`; este arquivo só sabe
 * "é hora?" (via `IniciativasService.jaBriefouHoje`) e "o que dizer?".
 *
 * Sem `electron` de propósito (mesmo motivo de `reflexaoDiaria.ts`, que
 * segue o mesmo padrão de chamada ao Haiku): só o SDK e o estado que
 * `IniciativasService` já persiste.
 */

const HORA_MINIMA = 5
const MODELO = 'claude-haiku-4-5'

/** Injetável para o teste seco — nenhum tostão gasto, nenhuma rede. */
export type ChamarHaiku = (prompt: string) => Promise<string>

const chamarHaikuDeVerdade: ChamarHaiku = async (prompt) => {
  const q = query({
    prompt,
    options: { model: MODELO, maxTurns: 1, permissionMode: 'default' }
  })
  let texto = ''
  for await (const msg of q) {
    if (msg.type === 'result') texto = msg.subtype === 'success' ? msg.result : ''
  }
  return texto
}

export type IngredientesBriefing = {
  lembretesDeHoje: string[]
  /** Resumo em uma linha da atividade da arquiteta, se houver (ex.: "dkt: relatório de vendas — fase 2/3"). */
  atividadeArquiteta: string | null
  avisosRepresados: string[]
  /** O que a reflexão da noite anterior deixou como "fica para amanhã" (reflexaoDiaria.ts) — '' se não houver. */
  paraAmanha: string
}

type Log = { write: (evento: string, dados?: Record<string, unknown>) => void }

type Opcoes = {
  iniciativas: IniciativasService
  log?: Log
  agora?: () => Date
  chamarHaiku?: ChamarHaiku
}

function semNadaNovo(ing: IngredientesBriefing): boolean {
  return (
    ing.lembretesDeHoje.length === 0 &&
    !ing.atividadeArquiteta &&
    ing.avisosRepresados.length === 0 &&
    !ing.paraAmanha.trim()
  )
}

export function montarPromptBriefing(ing: IngredientesBriefing): string {
  const blocos: string[] = []
  if (ing.lembretesDeHoje.length) {
    blocos.push(`Lembretes de hoje:\n${ing.lembretesDeHoje.map((l) => `- ${l}`).join('\n')}`)
  }
  if (ing.atividadeArquiteta) {
    blocos.push(`Atividade da arquiteta:\n- ${ing.atividadeArquiteta}`)
  }
  if (ing.avisosRepresados.length) {
    blocos.push(`Avisos represados:\n${ing.avisosRepresados.map((a) => `- ${a}`).join('\n')}`)
  }
  if (ing.paraAmanha.trim()) {
    blocos.push(`Da reflexão de ontem à noite, o que ficou para hoje:\n- ${ing.paraAmanha.trim()}`)
  }
  return (
    `Monte um briefing de bom dia curto para o Jean, com estas informações:\n\n${blocos.join('\n\n')}\n\n` +
    'No máximo quatro frases faladas (o essencial, sem listas). Se houver detalhe que valha registro, ' +
    'uma linha só com --- separa o que é falado do que fica só no chat (tudo depois dela não é lido em ' +
    'voz alta). Comece direto por "Bom dia" e o que importa — sem introdução, sem "aqui está seu resumo".'
  )
}

/**
 * Monta e "fala" (devolve o texto pronto — quem toca voz/chat é `index.ts`)
 * o briefing, uma vez por dia. `tentar` devolve `null` quando não é hora
 * ainda ou já foi feito hoje — index.ts não faz nada nesse caso.
 */
export class BriefingManha {
  private rodando = false
  private chamarHaiku: ChamarHaiku
  private agora: () => Date

  constructor(private opts: Opcoes) {
    this.chamarHaiku = opts.chamarHaiku ?? chamarHaikuDeVerdade
    this.agora = opts.agora ?? ((): Date => new Date())
  }

  /**
   * `coletar` só é chamado depois de confirmado que é hora — evita ida à VPS
   * (avisos represados) ou leitura de disco à toa em cada "não ocioso" do
   * dia inteiro, quando na prática só a primeira chamada depois das 5h faz
   * alguma coisa.
   */
  async tentar(
    coletar: () => Promise<IngredientesBriefing> | IngredientesBriefing
  ): Promise<string | null> {
    if (this.rodando) return null
    const agora = this.agora()
    if (agora.getHours() < HORA_MINIMA) return null
    if (this.opts.iniciativas.jaBriefouHoje(agora)) return null

    // Marca ANTES de coletar/chamar o modelo — mesma regra de
    // reflexaoDiaria.ts: uma falha não pode virar retry-storm o dia inteiro.
    this.opts.iniciativas.marcarBriefingFeito(agora)
    this.rodando = true
    try {
      const ingredientes = await coletar()
      return await this.montar(ingredientes)
    } catch (err) {
      this.opts.log?.write('briefing-erro', { etapa: 'coletar', erro: String(err) })
      return 'Bom dia. Nada novo.'
    } finally {
      this.rodando = false
    }
  }

  private async montar(ing: IngredientesBriefing): Promise<string> {
    if (semNadaNovo(ing)) {
      this.opts.log?.write('briefing', { resultado: 'nada-novo' })
      return 'Bom dia. Nada novo.'
    }
    try {
      const texto = (await this.chamarHaiku(montarPromptBriefing(ing))).trim()
      this.opts.log?.write('briefing', { resultado: 'falado', tamanho: texto.length })
      return texto || 'Bom dia. Nada novo.'
    } catch (err) {
      this.opts.log?.write('briefing-erro', { etapa: 'haiku', erro: String(err) })
      return 'Bom dia. Nada novo.'
    }
  }
}
