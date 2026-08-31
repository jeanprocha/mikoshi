import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { MikoshiEvent, ResumoAtividade } from '../shared/types'
import type { AuditLog } from './logger'
import type { Projeto, ProjetosService } from './projetos'

export type EstadoFase = 'pendente' | 'em-curso' | 'ok' | 'falhou'

export type Fase = {
  numero: number
  nome: string
  instrucao: string
  /**
   * Como julgar que a fase passou — campo, não recomendação.
   *
   * A metodologia sempre exigiu teste por fase, mas era prosa: o `PLAN.md`
   * nascia com "_a definir_" e ninguém era obrigado a preencher (visto no 1º
   * teste ponta a ponta da 8.1b, onde as cinco fases ficaram sem teste até o
   * Jean cobrar). Aqui vira trilho, como o resto das travas desta classe.
   */
  teste: string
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
  /**
   * Pasta da atividade NA MÁQUINA DO PROJETO (docs/G8-MIKOSHI-SERVIDOR.md §4):
   * `~/atividades/<slug>` enquanto viva, `~/backlog/<slug>` depois de fechada.
   * Era um `.md` único dentro de `.IA/atividades/` — pasta abolida na 8.2.
   */
  pasta: string
}

/** Os dois artefatos que o método exige como porta; o resto da pasta é dela (G8 §4). */
const ARQUIVO_SPEC = 'SPEC.md'
const ARQUIVO_PLANO = 'PLAN.md'
/** Onde cai a narrativa que não é SPEC nem plano. */
const ARQUIVO_HISTORICO = 'historico.md'

/**
 * Data de HOJE no fuso do Jean, não em UTC.
 *
 * `toISOString()` é UTC: das 21h em diante (BRT = UTC-3) ele já devolve o dia
 * seguinte, e a pasta da atividade nascia com data de amanhã — a própria
 * Mikoshi notou isso no 1º teste ponta a ponta da 8.1b, às 23h56. É a mesma
 * pedra que o `logger.ts` já tinha pisado com o nome do arquivo de log, e que
 * lá foi resolvida exatamente assim.
 */
function hojeISO(): string {
  const d = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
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
  async lerDocAtividade(apelido: string): Promise<string | null> {
    const ativa = this.obterAtiva(apelido)
    const projeto = this.projetos.obter(apelido)
    if (!ativa || !projeto) return null
    return this.projetos.lerNoHost(projeto, this.arquivoDa(projeto, ativa, ARQUIVO_HISTORICO))
  }

  /** Caminho de um arquivo dentro da pasta da atividade, no formato do host. */
  private arquivoDa(projeto: Projeto, a: Atividade, nome: string): string {
    // Remoto é POSIX; o `join` do Windows grudaria barra invertida no meio.
    return projeto.host === 'local' ? join(a.pasta, nome) : `${a.pasta}/${nome}`
  }

  /**
   * Para qual arquivo da pasta vai um trecho de narrativa.
   *
   * `SPEC.md` e `PLAN.md` são os dois obrigatórios porque o método depende
   * deles como porta (G8 §4) — o resto vira `historico.md`. Antes tudo caía
   * num `.md` só; a pasta é que permite o plano ser um documento de verdade,
   * revisável, em vez de uma seção perdida no meio da história.
   */
  private arquivoDaSecao(secao: string): string {
    const s = secao.toLowerCase()
    if (s.includes('spec')) return ARQUIVO_SPEC
    if (s.startsWith('plano') || s.startsWith('plan')) return ARQUIVO_PLANO
    return ARQUIVO_HISTORICO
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

  /** Acrescenta narrativa no arquivo certo da pasta da atividade, na máquina do projeto. */
  private async apendar(a: Atividade, texto: string, arquivo = ARQUIVO_HISTORICO): Promise<void> {
    const projeto = this.projetos.obter(a.apelido)
    if (!projeto) return
    await this.projetos.escreverNoHost(
      projeto,
      this.arquivoDa(projeto, a, arquivo),
      texto.endsWith('\n') ? texto : `${texto}\n`,
      'acrescentar'
    )
  }

  /**
   * Mantém o `state/session.md` do projeto falando SÓ do presente (G8 §4):
   * a atividade entra ao nascer e SAI ao fechar — não fica um "concluída"
   * para trás. O bloco é delimitado por marcador HTML para a remoção ser
   * exata, sem depender de casar título (que o Jean pode ter editado).
   */
  private async marcarNoSession(a: Atividade, presente: boolean): Promise<void> {
    const projeto = this.projetos.obter(a.apelido)
    if (!projeto) return
    const abre = `<!-- atividade:${a.slug} -->`
    const fecha = `<!-- /atividade:${a.slug} -->`
    const atual = (await this.projetos.lerIA(projeto, 'state/session.md')) ?? ''
    const semBloco = atual.replace(new RegExp(`\\n*${abre}[\\s\\S]*?${fecha}\\n*`, 'g'), '\n')
    if (!presente) {
      await this.projetos.escreverIA(projeto, 'state/session.md', `${semBloco.trimEnd()}\n`)
      return
    }
    const bloco = `${abre}\n## ${a.titulo}\n\n${a.objetivo.trim()}\n\nEstado: **${a.estado}** · pasta: \`${a.pasta}\`\n${fecha}`
    await this.projetos.escreverIA(
      projeto,
      'state/session.md',
      `${semBloco.trimEnd()}\n\n${bloco}\n`
    )
  }

  /** Abre uma atividade nova. Recusa se já houver uma ativa para o projeto (uma de cada vez, de propósito). */
  async iniciar(
    apelido: string,
    titulo: string,
    objetivo: string
  ): Promise<{ ok: boolean; mensagem: string; atividade?: Atividade }> {
    const projeto = this.projetos.obter(apelido)
    if (!projeto) return { ok: false, mensagem: `projeto "${apelido}" não registrado` }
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
    // <projeto>-<data>-<objetivo>: a pasta convive no backlog com as de todos
    // os projetos, e o nome é a única busca do passado (G8 §4).
    const slug = `${projeto.apelido}-${hoje}-${slugificar(titulo)}`
    const pasta = this.projetos.raizAtividade(projeto, 'atividades', slug)

    const atividade: Atividade = {
      apelido,
      slug,
      titulo,
      objetivo,
      estado: 'spec',
      fases: [],
      criadaEm: new Date().toISOString(),
      custoTotalUsd: 0,
      pasta
    }

    // A SPEC nasce com o objetivo; é um dos dois artefatos obrigatórios (G8 §4).
    await this.projetos.escreverNoHost(
      projeto,
      this.arquivoDa(projeto, atividade, ARQUIVO_SPEC),
      `# ${titulo}\n\n> SPEC — o que precisa ser feito e por quê. Complete interrogando antes de planejar.\n\n## Objetivo\n\n${objetivo.trim()}\n`
    )
    this.salvar(atividade)
    this.avisar(atividade)
    await this.marcarNoSession(atividade, true)
    this.log.write('atividade-iniciada', { apelido, titulo, slug, pasta })
    return {
      ok: true,
      mensagem: `atividade "${titulo}" aberta (estado: spec) — pasta em ${pasta}`,
      atividade
    }
  }

  /** Registra prosa na história da atividade — SEMPRE a arquiteta quem escreve (nunca o executor). */
  async registrar(
    apelido: string,
    secao: string,
    texto: string
  ): Promise<{ ok: boolean; mensagem: string }> {
    const a = this.obterAtiva(apelido)
    if (!a) return { ok: false, mensagem: `sem atividade ativa em "${apelido}"` }
    const arquivo = this.arquivoDaSecao(secao)
    await this.apendar(a, `\n## ${secao} (${horaAgora()})\n\n${texto.trim()}\n`, arquivo)
    return { ok: true, mensagem: `registrado em ${arquivo}` }
  }

  /** Grava o plano em fases. Estado vai para "aguardando-ok" — o gate principal (§0.3/§1). */
  async definirFases(
    apelido: string,
    fases: Array<{ nome: string; instrucao: string; teste: string }>
  ): Promise<{ ok: boolean; mensagem: string }> {
    const a = this.obterAtiva(apelido)
    if (!a) return { ok: false, mensagem: `sem atividade ativa em "${apelido}"` }
    // "aguardando-ok" entra na lista porque aguardando-ok é justamente ANTES do
    // ok: travar aí impedia ela de corrigir o próprio plano depois de reler
    // (aconteceu no 1º teste ponta a ponta da 8.1b — percebeu que tinha posto
    // "executar" antes de "verificar se é seguro" e não conseguiu arrumar). O
    // gate que importa é o do Jean, e ele acontece em aprovar_plano.
    if (a.estado !== 'spec' && a.estado !== 'plano' && a.estado !== 'aguardando-ok') {
      return {
        ok: false,
        mensagem: `não dá para redefinir fases no estado "${a.estado}" — o plano já foi aprovado e a execução começou`
      }
    }
    const revisao = a.fases.length > 0
    if (fases.length === 0) return { ok: false, mensagem: 'o plano precisa de pelo menos uma fase' }

    a.fases = fases.map((f, i) => ({
      numero: i + 1,
      nome: f.nome,
      instrucao: f.instrucao,
      teste: f.teste,
      estado: 'pendente',
      tentativa: 1
    }))
    a.estado = 'aguardando-ok'
    this.salvar(a)
    this.avisar(a)

    const checklist = a.fases
      .map(
        (f) =>
          `${f.numero}. [ ] **${f.nome}**\n   - instrução: ${f.instrucao.trim()}\n   - **teste:** ${f.teste.trim()}`
      )
      .join('\n')
    // Vai para o PLAN.md, não para a história: o plano é o documento que o
    // Jean aprova, e aprovar ele aprova o envelope de permissão (G8 §4/§5.3).
    // A revisão é APENDADA, não substitui: o plano descartado e o porquê da
    // troca fazem parte da história (mesmo princípio da tentativa v2 de fase,
    // que aparece no checklist em vez de sumir).
    await this.apendar(
      a,
      `\n## Plano${revisao ? ' — revisão' : ''} (${horaAgora()})\n\n${checklist}\n\n## Teste final\n\n_a definir_\n\n## Critérios de aceite\n\n_a definir_\n`,
      ARQUIVO_PLANO
    )
    return {
      ok: true,
      mensagem: `plano${revisao ? ' revisado' : ''} com ${a.fases.length} fase(s) gravado em ${ARQUIVO_PLANO} — complete o teste de cada fase, o teste final e os critérios de aceite (registrar_atividade com seção "plano"), apresente ao Jean, e chame aprovar_plano só depois do ok dele`
    }
  }

  /** "aguardando-ok" → "executando". Só chame depois do ok explícito do Jean no chat. */
  async aprovarPlano(apelido: string): Promise<{ ok: boolean; mensagem: string }> {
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
    await this.apendar(a, `\n## Plano aprovado pelo Jean (${horaAgora()})\n`, ARQUIVO_PLANO)
    await this.marcarNoSession(a, true)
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

  async marcarFaseEmCurso(apelido: string, numero: number, instrucao: string): Promise<void> {
    const a = this.obterAtiva(apelido)
    if (!a) return
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return
    fase.estado = 'em-curso'
    fase.instrucao = instrucao
    this.salvar(a)
    this.avisar(a)
    await this.apendar(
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
  async marcarFase(
    apelido: string,
    numero: number,
    resultado: 'ok' | 'falhou',
    evidencia: string
  ): Promise<{ ok: boolean; mensagem: string }> {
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
    await this.apendar(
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

  /**
   * Move a pasta da atividade de `atividades/` para `backlog/` — é o que
   * "finalizada" significa (G8 §4). Falha aqui não desfaz a conclusão: a
   * atividade está fechada de qualquer jeito, e a pasta parada em
   * `atividades/` é problema visível, não silencioso.
   */
  private async arquivarPasta(a: Atividade): Promise<string> {
    const projeto = this.projetos.obter(a.apelido)
    if (!projeto) return a.pasta
    const destino = this.projetos.raizAtividade(projeto, 'backlog', a.slug)
    try {
      if (projeto.host === 'local') {
        mkdirSync(join(this.projetos.baseDir, 'backlog'), { recursive: true })
        renameSync(a.pasta, destino)
      } else {
        await this.projetos.arrumarNoHost(projeto, `mkdir -p ~/backlog && mv ${a.pasta} ${destino}`)
      }
      a.pasta = destino
      this.salvar(a)
      return destino
    } catch (err) {
      this.log.write('atividade-arquivar-erro', {
        apelido: a.apelido,
        slug: a.slug,
        erro: String(err)
      })
      return a.pasta
    }
  }

  /** Recusa com fase aberta (a menos que seja cancelamento — ver `cancelar`). */
  async concluir(apelido: string, resultado: string): Promise<{ ok: boolean; mensagem: string }> {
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
    await this.apendar(
      a,
      `\n## Resultado (${horaAgora()})\n\n${resultado.trim()}\n\n**Custo total da atividade:** US$ ${a.custoTotalUsd.toFixed(4)}\n`
    )

    // SAI do session.md em vez de virar um "concluída" ali: o arquivo de
    // estado fala só do presente (G8 §4). Antes acrescentava uma seção a cada
    // atividade fechada — foi assim que o session.md do DKT virou um log de
    // 1639 linhas (§4.1).
    await this.marcarNoSession(a, false)
    const destino = await this.arquivarPasta(a)

    this.log.write('atividade-concluida', {
      apelido,
      titulo: a.titulo,
      custoTotalUsd: a.custoTotalUsd,
      pasta: destino
    })
    return { ok: true, mensagem: `atividade "${a.titulo}" concluída — arquivada em ${destino}` }
  }

  /** Encerra sem concluir — a história do que foi tentado fica registrada (não é apagada). */
  async cancelar(apelido: string, motivo: string): Promise<{ ok: boolean; mensagem: string }> {
    const a = this.obterAtiva(apelido)
    if (!a) return { ok: false, mensagem: `sem atividade ativa em "${apelido}"` }
    a.estado = 'cancelada'
    a.concluidaEm = new Date().toISOString()
    this.salvar(a)
    this.avisar(null)
    await this.apendar(a, `\n## Cancelada (${horaAgora()})\n\n${motivo.trim()}\n`)
    // Cancelada também é fim de vida: sai do presente e vai para o backlog,
    // com a história do que foi tentado — que não se apaga.
    await this.marcarNoSession(a, false)
    const destino = await this.arquivarPasta(a)
    this.log.write('atividade-cancelada', { apelido, titulo: a.titulo, motivo, pasta: destino })
    return { ok: true, mensagem: `atividade "${a.titulo}" cancelada — arquivada em ${destino}` }
  }
}
