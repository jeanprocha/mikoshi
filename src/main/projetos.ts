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
import { dirname, join, posix as caminhoPosix } from 'path'
import { promisify } from 'util'
import {
  construirScriptBacklog,
  construirScriptDocumentosAtividade,
  construirScriptHistorico,
  construirScriptLeituraAtividade,
  interpretarDocumentosAtividade,
  interpretarSaidaLeituraAtividade,
  type ArquivoDeAtividade,
  type DocumentosAtividade,
  type LeituraDeAtividade
} from './historicoProjeto'
import type { AuditLog } from './logger'
import type { ServicoSsh } from './sshVps'

const execFileAsync = promisify(execFile)
const SSH_TIMEOUT_MS = 10_000
const SCP_TIMEOUT_MS = 30_000
/** Escrita de arquivo por SSH — mais folgado que uma consulta, pode ser um .md grande. */
const SSH_ESCRITA_TIMEOUT_MS = 30_000

/** Data de hoje no fuso do Jean — `toISOString()` é UTC e vira o dia seguinte à noite (ver atividades.ts). */
function hojeISO(): string {
  const d = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 'texto' com aspa simples embutida -> 'antes'\''depois' (padrão POSIX). Igual ao de trabalho.ts. */
function escaparAspaSimples(texto: string): string {
  return texto.replace(/'/g, `'\\''`)
}

/**
 * Aspas para um caminho remoto, preservando a expansão de `~`.
 *
 * Aspa simples protege espaço e metacaractere, mas TAMBÉM impede o shell de
 * expandir o `~` — e aí `mkdir -p '~/atividades/x'` cria uma pasta chamada
 * literalmente `~` dentro do home (aconteceu no primeiro teste ponta a ponta
 * da 8.1b: a atividade nasceu em `/home/jean/~/atividades/`). Então o `~/`
 * inicial vira `"$HOME"/`, que expande, e só o resto é aspado.
 */
function citarRemoto(caminho: string): string {
  if (caminho === '~') return '"$HOME"'
  if (caminho.startsWith('~/')) return `"$HOME"/'${escaparAspaSimples(caminho.slice(2))}'`
  return `'${escaparAspaSimples(caminho)}'`
}

/**
 * Roda um comando por SSH entregando o conteúdo pelo STDIN.
 *
 * O conteúdo não pode ir no comando: um `session.md` de 100 KB estoura o
 * limite de linha de comando do Windows — a mesma pedra em que a G.7.6
 * tropeçou passando o system prompt por argv (docs/G7-MODO-TRABALHO.md §2).
 *
 * G.15 (a) — docs/G15-VELOCIDADE-DA-COMUNICACAO.md §6: sobre a conexão
 * persistente (`servicoSsh`, injetado no construtor de `ProjetosService`)
 * em vez de um `ssh.exe` novo por escrita.
 */
function rodarComStdin(servicoSsh: ServicoSsh, host: string, comando: string, conteudo: string): Promise<void> {
  return servicoSsh.executar(host, comando, { entrada: conteudo, timeoutMs: SSH_ESCRITA_TIMEOUT_MS }).then(
    ({ codigo, stderr }) => {
      if (codigo !== 0) {
        throw new Error(`ssh saiu com ${codigo}: ${stderr.trim().slice(0, 300)}`)
      }
    }
  )
}

export type Projeto = {
  apelido: string
  /** 'local' = este Windows; qualquer outro valor = alias de host do ~/.ssh/config. */
  host: string
  pasta: string
  notas?: string
  /** Última sessão de trabalho do SDK neste projeto — para o resume (G.7 §2). */
  sessaoId?: string | null
  /**
   * G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — a última sessão do SDK
   * que a ARQUITETA anunciou neste projeto (canal `arquiteta`, evento
   * `sessao`), ao lado de `sessaoId` acima (o do EXECUTOR). É o que
   * "assumir" usa para montar `claude --resume <id>` no terminal embutido
   * — persistido para sobreviver a reabrir o app; `TrabalhoService` também
   * guarda uma cópia em memória (`sessoesArquiteta`), alimentada pelo
   * mesmo evento e atualizada de novo sempre que a ponte reemitir `sessao`
   * ao reconectar.
   */
  sessaoArquitetaId?: string | null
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
    private log: AuditLog,
    /** G.15 (a): a conexão SSH persistente — injetada como `log`/`projetos` já são em outros serviços (ver `sshVps.ts`). */
    private servicoSsh: ServicoSsh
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

  /** Raiz do runtime (`~/Mikoshi`) — de onde saem `atividades/` e `backlog/` de projeto LOCAL. */
  get baseDir(): string {
    return dirname(this.raiz)
  }

  /**
   * Onde a `.IA` REALMENTE mora (docs/G8-MIKOSHI-SERVIDOR.md §0.3).
   *
   * Projeto remoto: dentro do próprio projeto, na máquina dele — é a decisão da
   * G.8, e o que permitiu parar de empurrar contexto em base64 pelo túnel.
   * Projeto local (`host: 'local'`): segue em `~/Mikoshi/projetos/<apelido>/.IA`,
   * o caminho legado — o modo trabalho da G.8 pressupõe a VPS (§0.3), e mexer
   * nisso quebraria o `projeto-capacidade` sem necessidade.
   */
  caminhoIA(projeto: Projeto): { remoto: boolean; host: string; caminho: string } {
    if (projeto.host === 'local') {
      return { remoto: false, host: 'local', caminho: this.pastaIA(projeto.apelido) }
    }
    return {
      remoto: true,
      host: projeto.host,
      // POSIX de propósito: o `join` do Windows gruda barra invertida no meio
      // de um caminho remoto (mesma armadilha de importarLegado).
      caminho: caminhoPosix.join(projeto.pasta, '.IA')
    }
  }

  /**
   * Lê um arquivo na máquina do projeto (caminho já no formato do host).
   * `null` se não der.
   *
   * G.15 (a) — docs/G15-VELOCIDADE-DA-COMUNICACAO.md §6: sobre a conexão
   * persistente (`this.servicoSsh`) em vez de um `ssh.exe` por leitura.
   */
  async lerNoHost(projeto: Projeto, caminho: string): Promise<string | null> {
    if (projeto.host === 'local') {
      try {
        return existsSync(caminho) ? readFileSync(caminho, 'utf8') : null
      } catch {
        return null
      }
    }
    try {
      const { stdout, codigo } = await this.servicoSsh.executar(projeto.host, `cat ${citarRemoto(caminho)}`, {
        timeoutMs: SSH_TIMEOUT_MS,
        maxBuffer: 20 * 1024 * 1024
      })
      // A conexão persistente RESOLVE com o código de saída em vez de rejeitar
      // (o `ssh.exe` de antes do G.15 rejeitava): sem esta checagem, arquivo
      // inexistente virava "" e o onboarding de todo projeto remoto novo
      // recusava com "já existe .IA" (ctrle2, G.22, 2026-09-13).
      return codigo === 0 ? stdout : null
    } catch {
      return null
    }
  }

  /**
   * Escreve (ou acrescenta) num arquivo na máquina do projeto, criando a pasta.
   *
   * O conteúdo vai por STDIN, nunca embutido no comando: um `session.md` de
   * 100 KB estouraria o limite de linha de comando — a mesma pedra em que a
   * G.7.6 tropeçou passando o system prompt por argv.
   */
  async escreverNoHost(
    projeto: Projeto,
    caminho: string,
    conteudo: string,
    modo: 'sobrescrever' | 'acrescentar' = 'sobrescrever'
  ): Promise<void> {
    if (projeto.host === 'local') {
      mkdirSync(dirname(caminho), { recursive: true })
      if (modo === 'acrescentar') appendFileSync(caminho, conteudo, 'utf8')
      else writeFileSync(caminho, conteudo, 'utf8')
      return
    }
    const pasta = caminhoPosix.dirname(caminho)
    const redir = modo === 'acrescentar' ? '>>' : '>'
    await rodarComStdin(
      this.servicoSsh,
      projeto.host,
      `mkdir -p ${citarRemoto(pasta)} && cat ${redir} ${citarRemoto(caminho)}`,
      conteudo
    )
  }

  /**
   * Roda um comando curto de arrumação na máquina do projeto (`mkdir`, `mv`).
   *
   * NÃO é caminho para comando arbitrário vindo de modelo — isso é
   * `observar_projeto`, que passa pelo classificador. Aqui só entram comandos
   * que este arquivo monta, com caminhos que ele mesmo controla.
   */
  async arrumarNoHost(projeto: Projeto, comando: string): Promise<void> {
    if (projeto.host === 'local') return
    await execFileAsync('ssh', ['-o', 'BatchMode=yes', projeto.host, comando], {
      timeout: SSH_TIMEOUT_MS,
      windowsHide: true
    })
  }

  /**
   * G.12.2 (docs/G12-MEMORIA-DO-TRABALHO.md §12.2): UMA ida SSH que traz a(s)
   * pasta(s) de `~/atividades/<apelido>-*` e `~/backlog/<apelido>-*` — quem
   * interpreta o texto bruto é `interpretarHistoricoBruto`
   * (historicoProjeto.ts), função pura, para o teste seco não precisar de
   * SSH. `null` só quando não deu para falar com o host (SSH fora do ar,
   * timeout) — pasta vazia dos dois lados é resultado válido (script sempre
   * roda, mesmo sem match nenhum, ver `construirScriptHistorico`).
   */
  async buscarHistoricoBruto(projeto: Projeto): Promise<string | null> {
    if (projeto.host === 'local') return null
    try {
      // G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I): o terceiro bloco do
      // script lê o `.IA/state/backlog.md` do projeto na MESMA ida — o
      // caminho vem de `caminhoIA` (a mesma fonte de `lerIA`/`escreverIA`),
      // nunca escrito à mão aqui.
      const caminhoIaProjeto = this.caminhoIA(projeto).caminho
      const { stdout } = await execFileAsync(
        'ssh',
        [
          '-o',
          'BatchMode=yes',
          projeto.host,
          construirScriptHistorico(projeto.apelido, caminhoIaProjeto)
        ],
        { timeout: SSH_TIMEOUT_MS, windowsHide: true, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
      )
      return stdout
    } catch {
      return null
    }
  }

  /**
   * G.12.2: `SPEC.md`/`PLAN.md`/`historico.md` de UMA atividade — viva
   * primeiro, backlog depois, a mesma ida SSH (`construirScriptLeituraAtividade`).
   * `slug` já chega validado por `slugValido` (historicoProjeto.ts) — quem
   * chama nunca deveria montar este script com um valor cru do modelo.
   */
  async lerArquivoDeAtividade(
    projeto: Projeto,
    slug: string,
    arquivo: ArquivoDeAtividade
  ): Promise<LeituraDeAtividade | null> {
    if (projeto.host === 'local') return null
    try {
      const { stdout } = await execFileAsync(
        'ssh',
        ['-o', 'BatchMode=yes', projeto.host, construirScriptLeituraAtividade(slug, arquivo)],
        { timeout: SSH_TIMEOUT_MS, windowsHide: true, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
      )
      return interpretarSaidaLeituraAtividade(stdout)
    } catch {
      return null
    }
  }

  /**
   * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4) — os hosts remotos
   * distintos entre os projetos registrados (hoje, um: "mikoshi") —
   * `TrabalhoService.pedirBacklog` roda UMA ida SSH por host aqui, não uma
   * por projeto: `construirScriptBacklog` já lê `~/backlog` INTEIRO daquele
   * host de uma vez, então repetir por apelido seria a mesma ida SSH várias
   * vezes.
   */
  hostsRemotos(): string[] {
    return [...new Set(this.listar().filter((p) => p.host !== 'local').map((p) => p.host))]
  }

  /**
   * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4): UMA ida SSH que traz
   * `~/backlog/*\/atividade.json` inteiro do host — quem interpreta
   * (`interpretarBacklog`, historicoProjeto.ts) decide depois a qual projeto
   * cada pasta pertence. `null` só quando não deu para falar com o host (SSH
   * fora do ar, timeout) — mesma régua de `buscarHistoricoBruto`: backlog
   * vazio é resultado válido (o script sempre roda, mesmo sem pasta nenhuma).
   */
  async buscarBacklogBruto(host: string): Promise<string | null> {
    try {
      const { stdout } = await execFileAsync('ssh', ['-o', 'BatchMode=yes', host, construirScriptBacklog()], {
        timeout: SSH_TIMEOUT_MS,
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: 20 * 1024 * 1024
      })
      return stdout
    } catch {
      return null
    }
  }

  /**
   * G.13 (docs/G13-PALCO-NO-USO-REAL.md, item 10): `SPEC.md`/`PLAN.md`/
   * `historico.md` da pasta de atividade `slug` em `~/atividades`, numa ida
   * SSH só (`construirScriptDocumentosAtividade`). Quem chama já sabe que
   * `slug` é o da atividade VIVA (achada por `interpretarHistoricoBruto`,
   * como `historico_do_projeto`) — este método não escolhe pasta nenhuma, só
   * lê a que foi pedida.
   */
  async lerDocumentosDeAtividade(projeto: Projeto, slug: string): Promise<DocumentosAtividade | null> {
    if (projeto.host === 'local') return null
    try {
      const { stdout } = await execFileAsync(
        'ssh',
        ['-o', 'BatchMode=yes', projeto.host, construirScriptDocumentosAtividade(slug)],
        { timeout: SSH_TIMEOUT_MS, windowsHide: true, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
      )
      return interpretarDocumentosAtividade(stdout)
    } catch {
      return null
    }
  }

  /** Lê um arquivo da `.IA` do projeto, onde quer que ela more. */
  lerIA(projeto: Projeto, relativo: string): Promise<string | null> {
    const ia = this.caminhoIA(projeto)
    const alvo = ia.remoto ? caminhoPosix.join(ia.caminho, relativo) : join(ia.caminho, relativo)
    return this.lerNoHost(projeto, alvo)
  }

  /** Escreve num arquivo da `.IA` do projeto, onde quer que ela more. */
  escreverIA(
    projeto: Projeto,
    relativo: string,
    conteudo: string,
    modo: 'sobrescrever' | 'acrescentar' = 'sobrescrever'
  ): Promise<void> {
    const ia = this.caminhoIA(projeto)
    const alvo = ia.remoto ? caminhoPosix.join(ia.caminho, relativo) : join(ia.caminho, relativo)
    return this.escreverNoHost(projeto, alvo, conteudo, modo)
  }

  /**
   * Raiz das pastas de atividade na máquina do projeto (docs/G8 §4):
   * `~/atividades` e `~/backlog` no host remoto; dentro de `~/Mikoshi` no local.
   *
   * Sem aspas no caminho remoto de propósito — o slug é sanitizado
   * (`[a-z0-9-]`), então não há o que escapar, e `~` precisa expandir no shell.
   */
  raizAtividade(projeto: Projeto, qual: 'atividades' | 'backlog', slug: string): string {
    return projeto.host === 'local' ? join(this.baseDir, qual, slug) : `~/${qual}/${slug}`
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
      registradoEm: hojeISO()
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

  /** G.13 §12: o gêmeo de `atualizarSessao` acima, para a sessão da ARQUITETA (`sessaoArquitetaId`). */
  atualizarSessaoArquiteta(apelido: string, sessaoArquitetaId: string | null): void {
    const projeto = this.obter(apelido)
    if (!projeto) return
    projeto.sessaoArquitetaId = sessaoArquitetaId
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

    const ia = this.caminhoIA(projeto)
    // Projeto remoto: monta a .IA aqui, num temporário, e empurra para dentro
    // do projeto na máquina dele (docs/G8-MIKOSHI-SERVIDOR.md §0.3). Sem isto
    // todo projeto novo nasceria com a .IA no Windows — o bug que a 8.1
    // acabou de corrigir para o DKT.
    const destino = ia.remoto
      ? join(tmpdir(), `mikoshi-ia-${projeto.apelido}-${Date.now()}`)
      : ia.caminho

    const jaExiste = ia.remoto
      ? (await this.lerNoHost(projeto, caminhoPosix.join(ia.caminho, 'index.md'))) !== null
      : existsSync(ia.caminho)
    if (jaExiste) {
      return {
        ok: false,
        criado: false,
        origem: null,
        arquivos: 0,
        mensagem: `já existe .IA para "${projeto.apelido}" em ${ia.caminho} — apague antes se quiser refazer o onboarding`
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
      const arquivos = v.legado
        ? await this.importarLegado(projeto, v.legado, destino)
        : this.criarEsqueleto(destino, projeto)
      if (ia.remoto) await this.empurrarIA(projeto, destino, ia.caminho)
      this.log.write('projeto-onboarding', {
        apelido: projeto.apelido,
        origem: v.legado,
        arquivos,
        destino: ia.caminho
      })
      return {
        ok: true,
        criado: !v.legado,
        origem: v.legado,
        arquivos,
        mensagem: v.legado
          ? `importado de "${v.legado}" para ${ia.caminho}`
          : `esqueleto v3 novo criado em ${ia.caminho}`
      }
    } catch (err) {
      rmSync(destino, { recursive: true, force: true }) // sem meia-importação largada
      this.log.write('projeto-onboarding-erro', { apelido: projeto.apelido, erro: String(err) })
      return { ok: false, criado: false, origem: null, arquivos: 0, mensagem: `falhou: ${String(err).slice(0, 300)}` }
    } finally {
      if (ia.remoto) rmSync(destino, { recursive: true, force: true })
    }
  }

  /**
   * Empurra a `.IA` montada aqui para dentro do projeto na máquina dele, e
   * ensina o git de lá a ignorá-la.
   *
   * `.git/info/exclude` e NÃO `.gitignore`: o `.gitignore` é versionado e
   * compartilhado com o time do projeto; isto vale só para aquele clone
   * (docs/G8-MIKOSHI-SERVIDOR.md §0.3).
   */
  private async empurrarIA(projeto: Projeto, origem: string, destino: string): Promise<void> {
    await execFileAsync(
      'scp',
      ['-o', 'BatchMode=yes', '-r', origem, `${projeto.host}:${destino}`],
      { timeout: SCP_TIMEOUT_MS, windowsHide: true }
    )
    const exclude = caminhoPosix.join(projeto.pasta, '.git', 'info', 'exclude')
    const p = escaparAspaSimples(projeto.pasta)
    await execFileAsync(
      'ssh',
      [
        '-o',
        'BatchMode=yes',
        projeto.host,
        `if [ -d '${p}/.git' ]; then mkdir -p '${p}/.git/info' && grep -qxF '.IA/' '${escaparAspaSimples(exclude)}' 2>/dev/null || printf '.IA/\\n' >> '${escaparAspaSimples(exclude)}'; fi`
      ],
      { timeout: SSH_TIMEOUT_MS, windowsHide: true }
    )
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
    // Sem 'atividades': histórico de atividade mora em `~/backlog/`, não na
    // .IA (docs/G8-MIKOSHI-SERVIDOR.md §4). A .IA guarda conhecimento durável.
    for (const dominio of ['system', 'architecture', 'environment', 'standards', 'decisions', 'state', 'prompts', 'runbooks', 'contract']) {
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
