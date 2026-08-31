import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync
} from 'fs'
import { dirname, join } from 'path'
import type { ResumoAtividade } from '../shared/types'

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
   * Sessão do SDK que o EXECUTOR está usando neste projeto — o `--resume` que
   * faz as fases acumularem contexto do repo (docs/G7.6-ATIVIDADES.md §0.3).
   * Mora aqui, e não num registro à parte, porque a memória da arquiteta é a
   * pasta da atividade (docs/G8-MIKOSHI-SERVIDOR.md §0.6.3, item 2).
   */
  sessaoExecutor?: string | null
  /**
   * Pasta da atividade (docs/G8-MIKOSHI-SERVIDOR.md §4): `~/atividades/<slug>`
   * enquanto viva, `~/backlog/<slug>` depois de fechada.
   */
  pasta: string
}

/** Os dois artefatos que o método exige como porta; o resto da pasta é dela (G8 §4). */
const ARQUIVO_SPEC = 'SPEC.md'
const ARQUIVO_PLANO = 'PLAN.md'
/** Onde cai a narrativa que não é SPEC nem plano. */
const ARQUIVO_HISTORICO = 'historico.md'
/**
 * O estado vivo, DENTRO da pasta da atividade (etapa 8.4b).
 *
 * Antes morava em `~/Mikoshi/projetos/<apelido>/atividade.json`, no Windows do
 * Jean — o que amarrava a atividade ao app estar aberto: quem retomasse do
 * outro lado não tinha como saber que ela existia. Com o estado ao lado dos
 * artefatos, a pasta da atividade é auto-suficiente e a arquiteta se
 * reencontra sozinha depois de qualquer queda (docs/G8-MIKOSHI-SERVIDOR.md
 * §0.6.3, item 2: "a memória da arquiteta é a pasta da atividade").
 */
const ARQUIVO_ESTADO = 'atividade.json'

/**
 * Data de HOJE no fuso local da máquina, não em UTC.
 *
 * `toISOString()` é UTC: das 21h em diante (BRT = UTC-3) ele já devolve o dia
 * seguinte, e a pasta da atividade nascia com data de amanhã — a própria
 * Mikoshi notou isso no 1º teste ponta a ponta da 8.1b, às 23h56. É a mesma
 * pedra que o `logger.ts` já tinha pisado com o nome do arquivo de log.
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

/** O projeto, como a arquiteta o recebe no hand-off — não há registro de projetos na VPS (etapa 8.4b). */
export type ProjetoDaArquiteta = {
  apelido: string
  /** Caminho absoluto do projeto NESTA máquina. */
  pasta: string
}

export type OpcoesAtividade = {
  /** Raiz onde moram `atividades/` e `backlog/` (docs/G8 §4) — `/home/jean` na VPS. */
  home: string
  projeto: ProjetoDaArquiteta
  /** Cada transição vira um evento no JSONL, que é como a Mikoshi enxerga o checklist. */
  aoMudar: (resumo: ResumoAtividade) => void
}

/**
 * Conduz o ciclo de uma atividade (docs/G7.6-ATIVIDADES.md): as ferramentas
 * são os trilhos — cada transição de estado tem uma trava aqui, para que o
 * rigor da metodologia não dependa só de o modelo se comportar.
 *
 * **Roda ONDE os arquivos estão** (etapa 8.4b, docs/G8-MIKOSHI-SERVIDOR.md
 * §0.6.3): esta classe é compilada para dentro da VPS e trabalha com `fs`
 * comum. O encanamento `host !== 'local'` que existia aqui — `escreverNoHost`
 * por SSH, ramo remoto do `caminhoIA`, `arrumarNoHost` — colapsou: do lado de
 * lá tudo é local, e recriar SSH dentro da VPS seria um segundo caminho para
 * a mesma coisa (a divergência que a §0.3.2 proibiu).
 *
 * Um projeto por instância: a arquiteta é uma sessão por projeto, então não há
 * o que resolver por apelido dentro daqui.
 */
export class AtividadeService {
  constructor(private opts: OpcoesAtividade) {}

  private get raizAtividades(): string {
    return join(this.opts.home, 'atividades')
  }

  private get raizBacklog(): string {
    return join(this.opts.home, 'backlog')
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

  private avisar(a: Atividade | null): void {
    this.opts.aoMudar(a ? this.resumo(a) : null)
  }

  /**
   * Acha a atividade viva deste projeto varrendo `~/atividades/`.
   *
   * Varredura e não ponteiro de propósito: um arquivo que diz "a atividade
   * ativa é aquela" é um segundo lugar que declara a verdade, e desatualiza
   * (§0.3.2). A pasta com o `atividade.json` dentro É a verdade — e é o que
   * permite a arquiteta se reencontrar depois de a VPS reiniciar.
   */
  obterAtiva(): Atividade | null {
    let pastas: string[] = []
    try {
      pastas = readdirSync(this.raizAtividades, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
    } catch {
      return null
    }
    for (const nome of pastas.sort()) {
      const a = this.lerEstado(join(this.raizAtividades, nome))
      if (!a) continue
      if (a.apelido !== this.opts.projeto.apelido) continue
      if (a.estado === 'concluida' || a.estado === 'cancelada') continue
      return a
    }
    return null
  }

  private lerEstado(pasta: string): Atividade | null {
    try {
      const caminho = join(pasta, ARQUIVO_ESTADO)
      if (!existsSync(caminho)) return null
      const a: Atividade = JSON.parse(readFileSync(caminho, 'utf8'))
      // A pasta manda: se alguém moveu a atividade à mão, o caminho gravado
      // dentro dela está velho e todo `apendar` seguinte erraria o alvo.
      a.pasta = pasta
      return a
    } catch {
      return null
    }
  }

  private salvar(a: Atividade): void {
    mkdirSync(a.pasta, { recursive: true })
    writeFileSync(join(a.pasta, ARQUIVO_ESTADO), JSON.stringify(a, null, 2), 'utf8')
  }

  /** Acrescenta narrativa no arquivo certo da pasta da atividade. */
  private apendar(a: Atividade, texto: string, arquivo = ARQUIVO_HISTORICO): void {
    const alvo = join(a.pasta, arquivo)
    mkdirSync(dirname(alvo), { recursive: true })
    appendFileSync(alvo, texto.endsWith('\n') ? texto : `${texto}\n`, 'utf8')
  }

  /**
   * Para qual arquivo da pasta vai um trecho de narrativa.
   *
   * `SPEC.md` e `PLAN.md` são os dois obrigatórios porque o método depende
   * deles como porta (G8 §4) — o resto vira `historico.md`.
   */
  private arquivoDaSecao(secao: string): string {
    const s = secao.toLowerCase()
    if (s.includes('spec')) return ARQUIVO_SPEC
    if (s.startsWith('plano') || s.startsWith('plan')) return ARQUIVO_PLANO
    return ARQUIVO_HISTORICO
  }

  private caminhoIA(relativo: string): string {
    return join(this.opts.projeto.pasta, '.IA', relativo)
  }

  /**
   * Mantém o `state/session.md` do projeto falando SÓ do presente (G8 §4):
   * a atividade entra ao nascer e SAI ao fechar — não fica um "concluída"
   * para trás. O bloco é delimitado por marcador HTML para a remoção ser
   * exata, sem depender de casar título (que o Jean pode ter editado).
   */
  private marcarNoSession(a: Atividade, presente: boolean): void {
    const caminho = this.caminhoIA('state/session.md')
    const abre = `<!-- atividade:${a.slug} -->`
    const fecha = `<!-- /atividade:${a.slug} -->`
    let atual = ''
    try {
      atual = existsSync(caminho) ? readFileSync(caminho, 'utf8') : ''
    } catch {
      atual = ''
    }
    const semBloco = atual.replace(new RegExp(`\\n*${abre}[\\s\\S]*?${fecha}\\n*`, 'g'), '\n')
    const conteudo = presente
      ? `${semBloco.trimEnd()}\n\n${abre}\n## ${a.titulo}\n\n${a.objetivo.trim()}\n\nEstado: **${a.estado}** · pasta: \`${a.pasta}\`\n${fecha}\n`
      : `${semBloco.trimEnd()}\n`
    try {
      mkdirSync(dirname(caminho), { recursive: true })
      writeFileSync(caminho, conteudo, 'utf8')
    } catch {
      // O session.md é conveniência para a próxima sessão; falhar aqui não
      // pode derrubar a atividade, que vive na própria pasta.
    }
  }

  /** Abre uma atividade nova. Recusa se já houver uma ativa para o projeto (uma de cada vez, de propósito). */
  iniciar(
    titulo: string,
    objetivo: string
  ): { ok: boolean; mensagem: string; atividade?: Atividade } {
    if (!existsSync(join(this.opts.projeto.pasta, '.IA'))) {
      return {
        ok: false,
        mensagem: `ainda não existe .IA em ${this.opts.projeto.pasta} — o onboarding do projeto precisa ter rodado antes de abrir uma atividade`
      }
    }
    const existente = this.obterAtiva()
    if (existente) {
      return {
        ok: false,
        mensagem: `já existe uma atividade ativa em "${this.opts.projeto.apelido}" ("${existente.titulo}", estado ${existente.estado}) — conclua ou cancele antes de abrir outra`
      }
    }

    const hoje = hojeISO()
    // <projeto>-<data>-<objetivo>: a pasta convive no backlog com as de todos
    // os projetos, e o nome é a única busca do passado (G8 §4).
    const slug = `${this.opts.projeto.apelido}-${hoje}-${slugificar(titulo)}`
    const pasta = join(this.raizAtividades, slug)

    const atividade: Atividade = {
      apelido: this.opts.projeto.apelido,
      slug,
      titulo,
      objetivo,
      estado: 'spec',
      fases: [],
      criadaEm: new Date().toISOString(),
      custoTotalUsd: 0,
      pasta
    }

    mkdirSync(pasta, { recursive: true })
    // A SPEC nasce com o objetivo; é um dos dois artefatos obrigatórios (G8 §4).
    writeFileSync(
      join(pasta, ARQUIVO_SPEC),
      `# ${titulo}\n\n> SPEC — o que precisa ser feito e por quê. Complete interrogando antes de planejar.\n\n## Objetivo\n\n${objetivo.trim()}\n`,
      'utf8'
    )
    this.salvar(atividade)
    this.avisar(atividade)
    this.marcarNoSession(atividade, true)
    return {
      ok: true,
      mensagem: `atividade "${titulo}" aberta (estado: spec) — pasta em ${pasta}`,
      atividade
    }
  }

  /** Registra prosa na história da atividade — SEMPRE a arquiteta quem escreve (nunca o executor). */
  registrar(secao: string, texto: string): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const arquivo = this.arquivoDaSecao(secao)
    this.apendar(a, `\n## ${secao} (${horaAgora()})\n\n${texto.trim()}\n`, arquivo)
    return { ok: true, mensagem: `registrado em ${arquivo}` }
  }

  /** Grava o plano em fases. Estado vai para "aguardando-ok" — o gate principal (§0.3/§1). */
  definirFases(fases: Array<{ nome: string; instrucao: string; teste: string }>): {
    ok: boolean
    mensagem: string
  } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    // "aguardando-ok" entra na lista porque aguardando-ok é justamente ANTES do
    // ok: travar aí impedia ela de corrigir o próprio plano depois de reler
    // (aconteceu no 1º teste ponta a ponta da 8.1b). O gate que importa é o do
    // Jean, e ele acontece em aprovar_plano.
    if (a.estado !== 'spec' && a.estado !== 'plano' && a.estado !== 'aguardando-ok') {
      return {
        ok: false,
        mensagem: `não dá para redefinir fases no estado "${a.estado}" — o plano já foi aprovado e a execução começou`
      }
    }
    if (fases.length === 0) return { ok: false, mensagem: 'o plano precisa de pelo menos uma fase' }
    const revisao = a.fases.length > 0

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
    // troca fazem parte da história.
    this.apendar(
      a,
      `\n## Plano${revisao ? ' — revisão' : ''} (${horaAgora()})\n\n${checklist}\n\n## Teste final\n\n_a definir_\n\n## Critérios de aceite\n\n_a definir_\n`,
      ARQUIVO_PLANO
    )
    return {
      ok: true,
      mensagem: `plano${revisao ? ' revisado' : ''} com ${a.fases.length} fase(s) gravado em ${ARQUIVO_PLANO} — complete o teste de cada fase, o teste final e os critérios de aceite (registrar_atividade com seção "plano") e então chame aprovar_plano, que leva o plano ao Jean e espera a resposta dele`
    }
  }

  /**
   * "aguardando-ok" → "executando". Só é chamado pelo `aprovar_plano` da
   * arquiteta DEPOIS de o Jean ter respondido que aprova — o gate mora no
   * canal de pergunta (arquiteta.ts), não aqui.
   */
  aprovarPlano(): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.estado !== 'aguardando-ok') {
      return {
        ok: false,
        mensagem: `estado atual é "${a.estado}", não "aguardando-ok" — nada para aprovar`
      }
    }
    a.estado = 'executando'
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n## Plano aprovado pelo Jean (${horaAgora()})\n`, ARQUIVO_PLANO)
    this.marcarNoSession(a, true)
    return { ok: true, mensagem: 'plano aprovado — pode chamar executar_fase a partir da fase 1' }
  }

  /** Confere se a fase pode começar (ordem, estado da atividade) ANTES de gastar uma sessão de trabalho de verdade. */
  podeExecutarFase(numero: number): {
    ok: boolean
    mensagem: string
    fase?: Fase
    atividade?: Atividade
  } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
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

  marcarFaseEmCurso(numero: number, instrucao: string): void {
    const a = this.obterAtiva()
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

  /** Guarda o `sessionId` do executor para a fase seguinte retomar a MESMA sessão. */
  gravarSessaoExecutor(sessaoId: string | null): void {
    const a = this.obterAtiva()
    if (!a) return
    a.sessaoExecutor = sessaoId
    this.salvar(a)
  }

  /** Soma o custo da sessão que rodou a fase — a atividade acumula o próprio total. */
  somarCusto(custoUsd: number): void {
    const a = this.obterAtiva()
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
    numero: number,
    resultado: 'ok' | 'falhou',
    evidencia: string
  ): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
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

  /**
   * Move a pasta da atividade de `atividades/` para `backlog/` — é o que
   * "finalizada" significa (G8 §4). Falha aqui não desfaz a conclusão: a
   * atividade está fechada de qualquer jeito, e a pasta parada em
   * `atividades/` é problema visível, não silencioso.
   */
  private arquivarPasta(a: Atividade): string {
    const destino = join(this.raizBacklog, a.slug)
    try {
      mkdirSync(this.raizBacklog, { recursive: true })
      renameSync(a.pasta, destino)
      a.pasta = destino
      this.salvar(a)
      return destino
    } catch {
      return a.pasta
    }
  }

  /** Recusa com fase aberta (a menos que seja cancelamento — ver `cancelar`). */
  concluir(resultado: string): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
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

    // SAI do session.md em vez de virar um "concluída" ali: o arquivo de
    // estado fala só do presente (G8 §4). Foi acrescentando uma seção por
    // atividade fechada que o session.md do DKT virou log de 1639 linhas.
    this.marcarNoSession(a, false)
    const destino = this.arquivarPasta(a)
    return { ok: true, mensagem: `atividade "${a.titulo}" concluída — arquivada em ${destino}` }
  }

  /** Encerra sem concluir — a história do que foi tentado fica registrada (não é apagada). */
  cancelar(motivo: string): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    a.estado = 'cancelada'
    a.concluidaEm = new Date().toISOString()
    this.salvar(a)
    this.avisar(null)
    this.apendar(a, `\n## Cancelada (${horaAgora()})\n\n${motivo.trim()}\n`)
    this.marcarNoSession(a, false)
    const destino = this.arquivarPasta(a)
    return { ok: true, mensagem: `atividade "${a.titulo}" cancelada — arquivada em ${destino}` }
  }
}
