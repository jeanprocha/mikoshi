import { execFile } from 'child_process'
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { join, posix as caminhoPosix } from 'path'
import { promisify } from 'util'
import type { AuditLog } from './logger'

const execFileAsync = promisify(execFile)
const SSH_TIMEOUT_MS = 10_000
const SCP_TIMEOUT_MS = 30_000

function hojeISO(): string {
  return new Date().toISOString().slice(0, 10)
}

export type Projeto = {
  apelido: string
  /** 'local' = este Windows; qualquer outro valor = alias de host do ~/.ssh/config. */
  host: string
  pasta: string
  notas?: string
  /** Última sessão de trabalho do SDK neste projeto — para o resume (G.7 §2). */
  sessaoId?: string | null
  registradoEm: string
}

export type VerificacaoProjeto = {
  pastaExiste: boolean
  /** Camada de docs legada encontrada DENTRO do projeto (a v3 mora aqui na Mikoshi). */
  legado: '.setup-boss' | 'docs/.IA' | null
  temIA: boolean
  erro?: string
}

export type ResultadoOnboarding = {
  ok: boolean
  /** true = esqueleto v3 vazio criado; false = importou uma camada legada. */
  criado: boolean
  origem: '.setup-boss' | 'docs/.IA' | null
  arquivos: number
  mensagem: string
}

/**
 * Registro dos projetos que a Mikoshi conhece (docs/G7-MODO-TRABALHO.md §3.1).
 *
 * `~/Mikoshi/projetos/<apelido>/` guarda o que o projeto em si não pode saber
 * ou não pode versionar no repo compartilhado do time:
 *   projeto.json — host + pasta + sessão (atalho operacional)
 *   .env         — credenciais reais dos credential_ref (NUNCA versionado)
 *   .IA/         — a documentação canônica do projeto (seed v3), que o Jean
 *                  versiona num repo privado dele sobre projetos/
 *
 * A verdade sobre COMO o projeto funciona mora na .IA; aqui é só o mapa de
 * acesso. Apelidos são minúsculos ("DKT" e "dkt" são o mesmo projeto).
 */
export class ProjetosService {
  private raiz: string

  constructor(
    baseDir: string,
    private log: AuditLog
  ) {
    this.raiz = join(baseDir, 'projetos')
    mkdirSync(this.raiz, { recursive: true })
  }

  private caminhoJson(apelido: string): string {
    return join(this.raiz, apelido, 'projeto.json')
  }

  /** Pasta local do projeto em ~/Mikoshi/projetos/<apelido>/ — onde .IA, atividade.json e .env moram. */
  pastaProjeto(apelido: string): string {
    return join(this.raiz, this.normalizar(apelido))
  }

  /** Pasta local da .IA do projeto — existe depois do onboarding (G.7 7.2). */
  pastaIA(apelido: string): string {
    return join(this.pastaProjeto(apelido), '.IA')
  }

  temIA(apelido: string): boolean {
    return existsSync(this.pastaIA(apelido))
  }

  private normalizar(apelido: string): string {
    return apelido.trim().toLowerCase().replace(/\s+/g, '-')
  }

  registrar(apelido: string, host: string, pasta: string, notas?: string): Projeto {
    const slug = this.normalizar(apelido)
    const projeto: Projeto = {
      apelido: slug,
      host: host.trim() || 'local',
      pasta: pasta.trim(),
      ...(notas ? { notas } : {}),
      sessaoId: this.obter(slug)?.sessaoId ?? null,
      registradoEm: new Date().toISOString().slice(0, 10)
    }
    mkdirSync(join(this.raiz, slug), { recursive: true })
    writeFileSync(this.caminhoJson(slug), JSON.stringify(projeto, null, 2), 'utf8')
    this.log.write('projeto-registrado', { apelido: slug, host: projeto.host, pasta: projeto.pasta })
    return projeto
  }

  obter(apelido: string): Projeto | null {
    const caminho = this.caminhoJson(this.normalizar(apelido))
    try {
      if (!existsSync(caminho)) return null
      return JSON.parse(readFileSync(caminho, 'utf8'))
    } catch {
      return null
    }
  }

  listar(): Projeto[] {
    let pastas: string[] = []
    try {
      pastas = readdirSync(this.raiz, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
    } catch {
      return []
    }
    return pastas
      .map((p) => this.obter(p))
      .filter((p): p is Projeto => p !== null)
      .sort((a, b) => a.apelido.localeCompare(b.apelido))
  }

  atualizarSessao(apelido: string, sessaoId: string | null): void {
    const projeto = this.obter(apelido)
    if (!projeto) return
    projeto.sessaoId = sessaoId
    writeFileSync(this.caminhoJson(projeto.apelido), JSON.stringify(projeto, null, 2), 'utf8')
  }

  /**
   * Confere que o projeto existe onde o registro diz — e se há uma camada de
   * documentação legada lá dentro (candidata a importação pelo onboarding).
   * `host: 'local'` olha o disco; o resto pergunta por SSH (BatchMode: sem
   * chave configurada falha rápido em vez de pendurar num prompt de senha).
   */
  async verificar(apelido: string): Promise<VerificacaoProjeto> {
    const projeto = this.obter(apelido)
    if (!projeto) return { pastaExiste: false, legado: null, temIA: false, erro: 'projeto não registrado' }

    const temIA = existsSync(this.pastaIA(projeto.apelido))

    if (projeto.host === 'local') {
      const pastaExiste = existsSync(projeto.pasta)
      const legado = !pastaExiste
        ? null
        : existsSync(join(projeto.pasta, '.setup-boss'))
          ? ('.setup-boss' as const)
          : existsSync(join(projeto.pasta, 'docs', '.IA'))
            ? ('docs/.IA' as const)
            : null
      return { pastaExiste, legado, temIA }
    }

    try {
      // Um round-trip só: três testes no shell remoto, resposta numa linha.
      const script = `p=${JSON.stringify(projeto.pasta)}; [ -d "$p" ] && echo -n D || echo -n -; [ -d "$p/.setup-boss" ] && echo -n S || echo -n -; [ -d "$p/docs/.IA" ] && echo -n I || echo -n -`
      const { stdout } = await execFileAsync(
        'ssh',
        ['-o', 'BatchMode=yes', '-o', `ConnectTimeout=${SSH_TIMEOUT_MS / 1000}`, projeto.host, script],
        { timeout: SSH_TIMEOUT_MS + 5000, encoding: 'utf8', windowsHide: true }
      )
      const flags = stdout.trim()
      return {
        pastaExiste: flags[0] === 'D',
        legado: flags[1] === 'S' ? '.setup-boss' : flags[2] === 'I' ? 'docs/.IA' : null,
        temIA
      }
    } catch (err) {
      this.log.write('projeto-verificacao-erro', { apelido: projeto.apelido, erro: String(err) })
      return { pastaExiste: false, legado: null, temIA, erro: `sem acesso ao host "${projeto.host}": ${String(err).slice(0, 200)}` }
    }
  }

  /**
   * Onboarding (docs/G7-MODO-TRABALHO.md §7.2): traz a documentação do
   * projeto para cá. Existindo uma camada legada (`.setup-boss` ou
   * `docs/.IA`) DENTRO do projeto, importa e reorganiza no layout v3 (raiz
   * `.IA/` só com `contract/` e a `atividades/` nova). Sem legado, cria o
   * esqueleto v3 vazio — a etapa 7.5 (discovery real) o preenche depois.
   *
   * Nunca sobrescreve uma `.IA` já existente aqui — recusa e pede para
   * apagar antes se for para refazer (evita perder edição manual do Jean
   * por engano). Puramente leitura no lado do projeto: SSH/scp para ler,
   * nada de sessão do Claude Code envolvida — não depende da ponte (7.3).
   */
  async onboarding(apelido: string): Promise<ResultadoOnboarding> {
    const projeto = this.obter(apelido)
    if (!projeto) {
      return { ok: false, criado: false, origem: null, arquivos: 0, mensagem: `projeto "${apelido}" não registrado` }
    }

    const destino = this.pastaIA(projeto.apelido)
    if (existsSync(destino)) {
      return {
        ok: false,
        criado: false,
        origem: null,
        arquivos: 0,
        mensagem: `já existe .IA para "${projeto.apelido}" em ${destino} — apague antes se quiser refazer o onboarding`
      }
    }

    const v = await this.verificar(projeto.apelido)
    if (v.erro) return { ok: false, criado: false, origem: null, arquivos: 0, mensagem: v.erro }
    if (!v.pastaExiste) {
      return {
        ok: false,
        criado: false,
        origem: null,
        arquivos: 0,
        mensagem: `a pasta ${projeto.pasta} não existe em "${projeto.host}"`
      }
    }

    try {
      if (!v.legado) {
        const arquivos = this.criarEsqueleto(destino, projeto)
        this.log.write('projeto-onboarding', { apelido: projeto.apelido, origem: null, arquivos })
        return { ok: true, criado: true, origem: null, arquivos, mensagem: `esqueleto v3 novo criado em ${destino}` }
      }
      const arquivos = await this.importarLegado(projeto, v.legado, destino)
      this.log.write('projeto-onboarding', { apelido: projeto.apelido, origem: v.legado, arquivos })
      return { ok: true, criado: false, origem: v.legado, arquivos, mensagem: `importado de "${v.legado}" para ${destino}` }
    } catch (err) {
      rmSync(destino, { recursive: true, force: true }) // sem meia-importação largada
      this.log.write('projeto-onboarding-erro', { apelido: projeto.apelido, erro: String(err) })
      return { ok: false, criado: false, origem: null, arquivos: 0, mensagem: `falhou: ${String(err).slice(0, 300)}` }
    }
  }

  private contarArquivos(pasta: string): number {
    let n = 0
    for (const item of readdirSync(pasta, { withFileTypes: true })) {
      const caminho = join(pasta, item.name)
      if (item.isDirectory()) n += this.contarArquivos(caminho)
      else n++
    }
    return n
  }

  private criarEsqueleto(destino: string, projeto: Projeto): number {
    for (const dominio of ['system', 'architecture', 'environment', 'standards', 'decisions', 'state', 'prompts', 'runbooks', 'atividades', 'contract']) {
      mkdirSync(join(destino, dominio), { recursive: true })
    }

    const hoje = hojeISO()
    // Sem aspas duplas aninhadas: dentro de um valor YAML já entre aspas
    // duplas, uma aspa dupla sem escapar quebra o parser (achado testando —
    // "linux (ssh, alias "linux")" saía como YAML inválido).
    const executionHost =
      projeto.host === 'local' ? 'windows (local)' : `linux (ssh, alias ${projeto.host})`

    writeFileSync(
      join(destino, 'index.md'),
      `---\nkind: index\ndomain: system\nversion: 1\nupdated: ${hoje}\n---\n\n# ${projeto.apelido} — Documentação operacional\n\nCriado pela Mikoshi (onboarding, docs/G7-MODO-TRABALHO.md). Sem discovery ainda — a etapa 7.5 preenche isto lendo o projeto de verdade.\n`,
      'utf8'
    )
    writeFileSync(
      join(destino, 'state', 'session.md'),
      `---\nkind: session-state\ndomain: state\nupdated: ${hoje}\n---\n\n# Estado atual\n\nProjeto registrado em ${hoje}. Nenhuma atividade ainda.\n`,
      'utf8'
    )
    writeFileSync(
      join(destino, 'contract', 'profile.yml'),
      `project: "${projeto.apelido}"\nseed_version: "3.0"\nexecution_host: "${executionHost}"\nrepositories:\n  - path: "${projeto.pasta}"\n    stack: "Requires human input"\n`,
      'utf8'
    )
    return this.contarArquivos(destino)
  }

  private async importarLegado(
    projeto: Projeto,
    legado: '.setup-boss' | 'docs/.IA',
    destino: string
  ): Promise<number> {
    const temp = join(tmpdir(), `mikoshi-onboarding-${projeto.apelido}-${Date.now()}`)
    const origem = join(temp, 'origem')
    mkdirSync(temp, { recursive: true })

    try {
      if (projeto.host === 'local') {
        const remotoLocal = legado === '.setup-boss' ? join(projeto.pasta, '.setup-boss') : join(projeto.pasta, 'docs', '.IA')
        cpSync(remotoLocal, origem, { recursive: true })
      } else {
        // Caminho remoto é POSIX (o projeto roda no Linux) — não usar o
        // `join` do Windows aqui, que gruda barra invertida no meio.
        const remoto =
          legado === '.setup-boss'
            ? caminhoPosix.join(projeto.pasta, '.setup-boss')
            : caminhoPosix.join(projeto.pasta, 'docs', '.IA')
        await execFileAsync('scp', ['-o', 'BatchMode=yes', '-r', `${projeto.host}:${remoto}`, origem], {
          timeout: SCP_TIMEOUT_MS,
          windowsHide: true
        })
      }

      mkdirSync(destino, { recursive: true })

      if (legado === '.setup-boss') {
        // .setup-boss/.IA/*      -> destino/*        (os domínios de verdade)
        // .setup-boss/contract/* -> destino/contract/* (mesmo lugar, achatado)
        // .setup-boss/output.md  -> destino/system/… (evidência histórica, não descartada)
        if (existsSync(join(origem, '.IA'))) cpSync(join(origem, '.IA'), destino, { recursive: true })
        if (existsSync(join(origem, 'contract'))) {
          mkdirSync(join(destino, 'contract'), { recursive: true })
          cpSync(join(origem, 'contract'), join(destino, 'contract'), { recursive: true })
        }
        if (existsSync(join(origem, 'output.md'))) {
          mkdirSync(join(destino, 'system'), { recursive: true })
          cpSync(join(origem, 'output.md'), join(destino, 'system', `bootstrap-original-${hojeISO()}.md`))
        }
      } else {
        cpSync(origem, destino, { recursive: true })
      }

      mkdirSync(join(destino, 'atividades'), { recursive: true })
      return this.contarArquivos(destino)
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  }

  /**
   * Grava o relatório de um discovery real (docs/G7-MODO-TRABALHO.md §7.5)
   * — uma sessão de investigação só-leitura que rodou pela ponte — como
   * `architecture/overview.md`. Só troca o `stack` do `profile.yml` quando
   * ele ainda tem o placeholder que o PRÓPRIO esqueleto vazio escreveu
   * (`criarEsqueleto`); um `profile.yml` importado de legado nunca é
   * editado por aqui — risco de corromper um YAML que não escrevemos.
   */
  registrarDiscovery(apelido: string, relatorio: string): { ok: boolean; mensagem: string } {
    const projeto = this.obter(apelido)
    if (!projeto) return { ok: false, mensagem: `projeto "${apelido}" não registrado` }

    const ia = this.pastaIA(projeto.apelido)
    if (!existsSync(ia)) {
      return { ok: false, mensagem: `ainda não existe .IA para "${projeto.apelido}" — rode o onboarding antes do discovery` }
    }

    const hoje = hojeISO()
    mkdirSync(join(ia, 'architecture'), { recursive: true })
    writeFileSync(
      join(ia, 'architecture', 'overview.md'),
      `---\nkind: architecture-overview\ndomain: architecture\nupdated: ${hoje}\nsource: discovery-mikoshi\n---\n\n# ${projeto.apelido} — Visão geral (discovery)\n\n${relatorio.trim()}\n`,
      'utf8'
    )

    let profileTocado = false
    const profilePath = join(ia, 'contract', 'profile.yml')
    if (existsSync(profilePath)) {
      const atual = readFileSync(profilePath, 'utf8')
      const placeholder = 'stack: "Requires human input"'
      if (atual.includes(placeholder)) {
        // Só a PRIMEIRA linha do bullet de stack — o relatório inteiro (com
        // markdown, crases e vários parágrafos) não cabe numa linha de YAML
        // sem quebrar o parser (achado testando: um "stack:" com o relatório
        // inteiro colado saía truncado no meio da palavra e inválido).
        const primeiraLinha = extrairSecao(relatorio, 'Stack')
          .split('\n')
          .map((l) => l.trim())
          .find(Boolean)
        const stack = primeiraLinha
          ?.replace(/^\[[a-zà-ú ]+\]\s*/i, '') // tira o marcador de confiança, ex. "[ALTA] "
          .replace(/[*`]/g, '') // markdown não serve dentro de YAML
          .replace(/"/g, "'")
          .trim()
          .slice(0, 150)
        if (stack) {
          writeFileSync(profilePath, atual.replace(placeholder, `stack: "${stack} (ver architecture/overview.md)"`), 'utf8')
          profileTocado = true
        }
      }
    }

    const sessionPath = join(ia, 'state', 'session.md')
    if (existsSync(sessionPath)) {
      appendFileSync(sessionPath, `\n## Discovery (${hoje})\n\nLevantamento automático rodado pela ponte — ver \`architecture/overview.md\`.\n`, 'utf8')
    }

    this.log.write('projeto-discovery', { apelido: projeto.apelido, profileTocado })
    return {
      ok: true,
      mensagem: `discovery salvo em ${join(ia, 'architecture', 'overview.md')}${profileTocado ? ' — profile.yml atualizado com o stack descoberto' : ''}`
    }
  }
}

/** Conteúdo da seção "## Titulo" de um markdown, até a próxima "##" ou o fim. */
function extrairSecao(md: string, titulo: string): string {
  const re = new RegExp(`##\\s*${titulo}\\s*\\n([\\s\\S]*?)(?=\\n##\\s|$)`, 'i')
  return md.match(re)?.[1]?.trim() ?? ''
}
