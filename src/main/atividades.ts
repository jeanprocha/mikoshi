import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import type { MikoshiEvent, ResumoAtividade } from '../shared/types'
import type { AuditLog } from './logger'
import type { ProjetosService } from './projetos'

export type EstadoFase = 'pendente' | 'em-curso' | 'ok' | 'falhou'

export type Fase = {
  numero: number
  nome: string
  instrucao: string
  estado: EstadoFase
  /** Sobe a cada nova tentativa da MESMA fase (docs/G7.6-ATIVIDADES.md §1: "a tentativa nova aparece, não se esconde"). */
  tentativa: number
  evidencia?: string
}

export type EstadoAtividade =
  | 'spec'
  | 'plano'
  | 'aguardando-ok'
  | 'executando'
  | 'review'
  | 'consolidacao'
  | 'concluida'
  | 'cancelada'

export type Atividade = {
  apelido: string
  slug: string
  titulo: string
  objetivo: string
  estado: EstadoAtividade
  fases: Fase[]
  criadaEm: string
  concluidaEm?: string
  custoTotalUsd: number
  /** Caminho do .md que conta a história (docs/G7-MODO-TRABALHO.md §4.4). */
  arquivo: string
}

function hojeISO(): string {
  return new Date().toISOString().slice(0, 10)
}

function horaAgora(): string {
  const d = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function slugificar(texto: string): string {
  return (
    texto
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'atividade'
  )
}

/**
 * Conduz o ciclo de uma atividade (docs/G7.6-ATIVIDADES.md): as ferramentas
 * são os trilhos — cada transição de estado tem uma trava aqui, para que o
 * rigor da metodologia não dependa só de o modelo se comportar. Uma
 * atividade ativa por projeto; o estado vivo fica em
 * `~/Mikoshi/projetos/<apelido>/atividade.json`, e a história em
 * `.IA/atividades/<data>-<slug>.md` (a arquiteta redige; o executor nunca).
 */
export class AtividadeService {
  constructor(
    private projetos: ProjetosService,
    private log: AuditLog,
    /** Console (chip) e HUD (microtexto) escutam este evento — G.7.6 §4/etapa 7.6.4. */
    private emit: (evt: MikoshiEvent) => void
  ) {}

  private caminhoEstado(apelido: string): string {
    return join(this.projetos.pastaProjeto(apelido), 'atividade.json')
  }

  private resumo(a: Atividade): ResumoAtividade {
    return {
      projeto: a.apelido,
      titulo: a.titulo,
      estado: a.estado,
      fases: a.fases.map((f) => ({
        numero: f.numero,
        nome: f.nome,
        estado: f.estado,
        tentativa: f.tentativa,
        // Só na fase em curso — a dock mostra sem abrir o doc (docs/G7.8-PALCO.md §7.8.5).
        instrucao: f.estado === 'em-curso' ? f.instrucao : undefined
      }))
    }
  }

  /**
   * O texto cru do `.md` da atividade — a dock/espelho renderiza (§7.8.5).
   * `null` quando não há atividade (ativa ou já concluída) com esse arquivo.
   */
  lerDocAtividade(apelido: string): string | null {
    const ativa = this.obterAtiva(apelido)
    const caminho = ativa?.arquivo
    if (!caminho || !existsSync(caminho)) return null
    try {
      return readFileSync(caminho, 'utf8')
    } catch {
      return null
    }
  }

  private avisar(a: Atividade | null): void {
    this.emit({ kind: 'atividade', resumo: a ? this.resumo(a) : null })
  }

  /**
   * Varre os projetos e avisa a UI se algum já tem atividade ativa em disco
   * (docs/G7.8-PALCO.md §7.8.5) — sem isto, reabrir o app com uma atividade
   * em andamento deixava a UI cega até a próxima transição de estado. Uma
   * atividade ativa por vez no produto inteiro (cada projeto só permite uma),
   * então o primeiro achado já é a resposta.
   */
  hidratarBoot(apelidos: string[]): void {
    for (const apelido of apelidos) {
      const a = this.obterAtiva(apelido)
      if (a) {
        this.avisar(a)
        return
      }
    }
  }

  obterAtiva(apelido: string): Atividade | null {
    const caminho = this.caminhoEstado(apelido)
    try {
      if (!existsSync(caminho)) return null
      const a: Atividade = JSON.parse(readFileSync(caminho, 'utf8'))
      return a.estado === 'concluida' || a.estado === 'cancelada' ? null : a
    } catch {
      return null
    }
  }

  private salvar(a: Atividade): void {
    writeFileSync(this.caminhoEstado(a.apelido), JSON.stringify(a, null, 2), 'utf8')
  }

  private apendar(a: Atividade, texto: string): void {
    mkdirSync(dirname(a.arquivo), { recursive: true })
    appendFileSync(a.arquivo, texto.endsWith('\n') ? texto : `${texto}\n`, 'utf8')
  }

  /** Abre uma atividade nova. Recusa se já houver uma ativa para o projeto (uma de cada vez, de propósito). */
  iniciar(
    apelido: string,
    titulo: string,
    objetivo: string
  ): { ok: boolean; mensagem: string; atividade?: Atividade } {
    if (!this.projetos.temIA(apelido)) {
      return {
        ok: false,
        mensagem: `ainda não existe .IA para "${apelido}" — rode o onboarding antes de abrir uma atividade`
      }
    }
    const existente = this.obterAtiva(apelido)
    if (existente) {
      return {
        ok: false,
        mensagem: `já existe uma atividade ativa em "${apelido}" ("${existente.titulo}", estado ${existente.estado}) — conclua ou cancele antes de abrir outra`
      }
    }

    const hoje = hojeISO()
    const slug = slugificar(titulo)
    const arquivo = join(this.projetos.pastaIA(apelido), 'atividades', `${hoje}-${slug}.md`)

    const atividade: Atividade = {
      apelido,
      slug,
      titulo,
      objetivo,
      estado: 'spec',
      fases: [],
      criadaEm: new Date().toISOString(),
      custoTotalUsd: 0,
      arquivo
    }

    mkdirSync(dirname(arquivo), { recursive: true })
    writeFileSync(
      arquivo,
      `---\nkind: atividade\ndomain: atividades\ncriada: ${hoje}\n---\n\n# ${titulo}\n\n## Objetivo\n\n${objetivo.trim()}\n`,
      'utf8'
    )
    this.salvar(atividade)
    this.avisar(atividade)
    this.log.write('atividade-iniciada', { apelido, titulo, slug })
    return {
      ok: true,
      mensagem: `atividade "${titulo}" aberta (estado: spec) — arquivo em ${arquivo}`,
      atividade
    }
  }

  /** Registra prosa na história da atividade — SEMPRE a arquiteta quem escreve (nunca o executor). */
  registrar(apelido: string, secao: string, texto: string): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva(apelido)
    if (!a) return { ok: false, mensagem: `sem atividade ativa em "${apelido}"` }
    this.apendar(a, `\n## ${secao} (${horaAgora()})\n\n${texto.trim()}\n`)
    return { ok: true, mensagem: 'registrado' }
  }

  /** Grava o plano em fases. Estado vai para "aguardando-ok" — o gate principal (§0.3/§1). */
  definirFases(
    apelido: string,
    fases: Array<{ nome: string; instrucao: string }>
  ): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva(apelido)
    if (!a) return { ok: false, mensagem: `sem atividade ativa em "${apelido}"` }
    if (a.estado !== 'spec' && a.estado !== 'plano') {
      return { ok: false, mensagem: `não dá para redefinir fases no estado "${a.estado}"` }
    }
    if (fases.length === 0) return { ok: false, mensagem: 'o plano precisa de pelo menos uma fase' }

    a.fases = fases.map((f, i) => ({
      numero: i + 1,
      nome: f.nome,
      instrucao: f.instrucao,
      estado: 'pendente',
      tentativa: 1
    }))
    a.estado = 'aguardando-ok'
    this.salvar(a)
    this.avisar(a)

    const checklist = a.fases.map((f) => `${f.numero}. [ ] ${f.nome}`).join('\n')
    this.apendar(a, `\n## Plano (${horaAgora()})\n\n${checklist}\n`)
    return {
      ok: true,
      mensagem: `plano com ${a.fases.length} fase(s) registrado — apresente ao Jean e chame aprovar_plano só depois do ok dele`
    }
  }

  /** "aguardando-ok" → "executando". Só chame depois do ok explícito do Jean no chat. */
  aprovarPlano(apelido: string): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva(apelido)
    if (!a) return { ok: false, mensagem: `sem atividade ativa em "${apelido}"` }
    if (a.estado !== 'aguardando-ok') {
      return {
        ok: false,
        mensagem: `estado atual é "${a.estado}", não "aguardando-ok" — nada para aprovar`
      }
    }
    a.estado = 'executando'
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n## Plano aprovado pelo Jean (${horaAgora()})\n`)
    return { ok: true, mensagem: 'plano aprovado — pode chamar executar_fase a partir da fase 1' }
  }

  /** Confere se a fase pode começar (ordem, estado da atividade) ANTES de gastar uma sessão de trabalho de verdade. */
  podeExecutarFase(
    apelido: string,
    numero: number
  ): { ok: boolean; mensagem: string; fase?: Fase; atividade?: Atividade } {
    const a = this.obterAtiva(apelido)
    if (!a) return { ok: false, mensagem: `sem atividade ativa em "${apelido}"` }
    if (a.estado !== 'executando') {
      return {
        ok: false,
        mensagem: `estado atual é "${a.estado}" — a atividade precisa estar "executando" (plano aprovado) para rodar fases`
      }
    }
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase)
      return {
        ok: false,
        mensagem: `não existe a fase ${numero} (a atividade tem ${a.fases.length})`
      }
    if (fase.estado === 'ok') return { ok: false, mensagem: `a fase ${numero} já está concluída` }
    if (fase.estado === 'em-curso')
      return { ok: false, mensagem: `a fase ${numero} já está em curso` }
    const anterior = a.fases.find((f) => f.numero === numero - 1)
    if (anterior && anterior.estado !== 'ok') {
      return {
        ok: false,
        mensagem: `a fase ${numero - 1} ainda não foi concluída — fases rodam em ordem`
      }
    }
    return { ok: true, mensagem: 'pode executar', fase, atividade: a }
  }

  marcarFaseEmCurso(apelido: string, numero: number, instrucao: string): void {
    const a = this.obterAtiva(apelido)
    if (!a) return
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return
    fase.estado = 'em-curso'
    fase.instrucao = instrucao
    this.salvar(a)
    this.avisar(a)
    this.apendar(
      a,
      `\n### Fase ${numero} · tentativa ${fase.tentativa} (${horaAgora()})\n\n**Instrução:** ${instrucao.trim()}\n`
    )
  }

  /** Soma o custo da sessão que rodou a fase — a atividade acumula o próprio total, além do que já foi ao orçamento do mês. */
  somarCusto(apelido: string, custoUsd: number): void {
    const a = this.obterAtiva(apelido)
    if (!a || custoUsd <= 0) return
    a.custoTotalUsd += custoUsd
    this.salvar(a)
  }

  /**
   * O julgamento é da arquiteta, sobre evidência — nunca sobre o resumo do
   * executor (docs/G7.6-ATIVIDADES.md §1). `falhou` NÃO avança: sobe a
   * tentativa e a mesma fase volta a poder ser executada (v2, v3…).
   */
  marcarFase(
    apelido: string,
    numero: number,
    resultado: 'ok' | 'falhou',
    evidencia: string
  ): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva(apelido)
    if (!a) return { ok: false, mensagem: `sem atividade ativa em "${apelido}"` }
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return { ok: false, mensagem: `não existe a fase ${numero}` }
    if (fase.estado !== 'em-curso')
      return { ok: false, mensagem: `a fase ${numero} não está em curso` }

    fase.evidencia = evidencia.slice(0, 2000)
    if (resultado === 'ok') {
      fase.estado = 'ok'
    } else {
      fase.estado = 'pendente'
      fase.tentativa += 1
    }
    this.salvar(a)
    this.avisar(a)
    this.apendar(
      a,
      `\n**Evidência:**\n\n\`\`\`\n${evidencia.trim().slice(0, 2000)}\n\`\`\`\n\n**Resultado:** ${resultado === 'ok' ? '✅ passou' : `❌ falhou — nova tentativa (v${fase.tentativa})`}\n`
    )

    const todasOk = a.fases.every((f) => f.estado === 'ok')
    return {
      ok: true,
      mensagem:
        resultado === 'ok'
          ? todasOk
            ? 'fase concluída — todas as fases estão ok, pode seguir para o review'
            : 'fase concluída — siga para a próxima'
          : `fase marcada como falha — tentativa ${fase.tentativa} está pendente`
    }
  }

  /** Recusa com fase aberta (a menos que seja cancelamento — ver `cancelar`). */
  concluir(apelido: string, resultado: string): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva(apelido)
    if (!a) return { ok: false, mensagem: `sem atividade ativa em "${apelido}"` }
    const aberta = a.fases.find((f) => f.estado === 'em-curso')
    if (aberta)
      return {
        ok: false,
        mensagem: `a fase ${aberta.numero} ainda está em curso — feche-a (marcar_fase) antes de concluir`
      }
    const pendente = a.fases.find((f) => f.estado === 'pendente' || f.estado === 'falhou')
    if (pendente) {
      return {
        ok: false,
        mensagem: `a fase ${pendente.numero} ("${pendente.nome}") ainda não passou — conclua-a ou cancele a atividade se for abandonar`
      }
    }

    a.estado = 'concluida'
    a.concluidaEm = new Date().toISOString()
    this.salvar(a)
    this.avisar(null)
    this.apendar(
      a,
      `\n## Resultado (${horaAgora()})\n\n${resultado.trim()}\n\n**Custo total da atividade:** US$ ${a.custoTotalUsd.toFixed(4)}\n`
    )

    const sessionPath = join(this.projetos.pastaIA(apelido), 'state', 'session.md')
    if (existsSync(sessionPath)) {
      appendFileSync(
        sessionPath,
        `\n## ${a.titulo} (${hojeISO()})\n\nAtividade concluída — ver \`atividades/${hojeISO()}-${a.slug}.md\`. ${resultado.trim().slice(0, 300)}\n`,
        'utf8'
      )
    }
    this.log.write('atividade-concluida', {
      apelido,
      titulo: a.titulo,
      custoTotalUsd: a.custoTotalUsd
    })
    return { ok: true, mensagem: `atividade "${a.titulo}" concluída — histórico em ${a.arquivo}` }
  }

  /** Encerra sem concluir — a história do que foi tentado fica registrada (não é apagada). */
  cancelar(apelido: string, motivo: string): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva(apelido)
    if (!a) return { ok: false, mensagem: `sem atividade ativa em "${apelido}"` }
    a.estado = 'cancelada'
    a.concluidaEm = new Date().toISOString()
    this.salvar(a)
    this.avisar(null)
    this.apendar(a, `\n## Cancelada (${horaAgora()})\n\n${motivo.trim()}\n`)
    this.log.write('atividade-cancelada', { apelido, titulo: a.titulo, motivo })
    return { ok: true, mensagem: `atividade "${a.titulo}" cancelada` }
  }
}
