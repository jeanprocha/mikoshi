/**
 * A SAÚDE do ambiente de teste do projeto (o "ambiente da atividade", o preview), guardada ENTRE atividades.
 *
 * 28/11 (semana de 22 a 27/11 da REIN): o ambiente não subiu em 5 atividades por causa do AMBIENTE, não do código (4 vezes o `composer` ausente na
 * imagem do contêiner, 1 vez o dump do banco). Cada atividade descobriu sozinha: até três subidas falhas, uma ou duas triagens e um cartão ao dono,
 * que numa delas ficou aberto 1 h 32; a QA foi dispensada nas quatro. O chat do projeto anotou a causa no dia 25 e nenhuma atividade seguinte foi
 * avisada, porque o registro do ambiente mora na pasta da ATIVIDADE e vai para o backlog com ela.
 *
 * Aqui fica, por projeto, a última sequência de falhas de subida cuja causa é do ambiente. Ela some quando o ambiente volta a subir. O molde é o
 * `ambientesForaDaBase.ts`: arquivo oculto na raiz das atividades, só memória da plataforma (sem ele o aviso some e o fluxo segue como antes).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

/**
 * `ferramenta-ausente`: o comando do ambiente chama um programa que a imagem do contêiner não tem. `copia-do-banco`: o dump da base de origem
 * falhou. `imagem`: a imagem não existe nesta máquina. `rede`: sem rede para baixar o que falta. `maquina`: docker fora ou disco cheio.
 * `antes-do-codigo`: falhou antes de qualquer fase de código rodar, com um texto que a plataforma não reconhece.
 */
export type CausaDaFalhaDeSubida = 'ferramenta-ausente' | 'copia-do-banco' | 'imagem' | 'rede' | 'maquina' | 'antes-do-codigo' | 'desconhecida'

export type FalhaDeSubida = {
  /** A causa é do ambiente (imagem, banco de origem, rede, máquina), e não do código da atividade. */
  doAmbiente: boolean
  causa: CausaDaFalhaDeSubida
  /** O programa que falta, quando a causa é `ferramenta-ausente` e o texto o diz. */
  ferramenta?: string
  /** Subir de novo, sem ninguém mexer no ambiente, dá o mesmo resultado. Falso para o que costuma ser passageiro (rede, dump). */
  repetirNaoAdianta: boolean
}

const NAO_E_DO_AMBIENTE: FalhaDeSubida = { doAmbiente: false, causa: 'desconhecida', repetirNaoAdianta: false }

/**
 * Lê o texto da falha de subida e diz se a causa é do ambiente. Conservadora de propósito: "command not found" solto NÃO conta, porque um script que a
 * própria atividade quebrou imprime o mesmo; só conta o que vem do docker (o `exec` que não acha o programa na imagem, a imagem que não existe),
 * do dump do banco de origem, da rede e da máquina. `antesDoCodigo`: a subida rodou antes de qualquer fase de código (o pré-aquecimento no ok do
 * plano), então a árvore é a da base e a falha não pode ser do código da atividade, mesmo com um texto desconhecido.
 */
export function classificarFalhaDeSubida(motivo: string, opcoes: { antesDoCodigo?: boolean } = {}): FalhaDeSubida {
  const t = String(motivo ?? '')
  if (/pedido de parar/i.test(t)) return NAO_E_DO_AMBIENTE
  const semPrograma = /exec: \\?"([\w.+-]+)\\?": executable file not found/i.exec(t)
  if (semPrograma || /OCI runtime exec failed/i.test(t) || (/saiu com c[óo]digo 127\b/i.test(t) && /\bdocker (?:exec|run)\b/i.test(t))) {
    const peloExec = /\bdocker exec(?:\s+-\S+)*\s+\S+\s+([\w./+-]+)/i.exec(t)
    const ferramenta = semPrograma?.[1] ?? peloExec?.[1]?.split('/').pop()
    return { doAmbiente: true, causa: 'ferramenta-ausente', ...(ferramenta ? { ferramenta } : {}), repetirNaoAdianta: true }
  }
  if (/Unable to find image|pull access denied|manifest unknown|No such image/i.test(t)) return { doAmbiente: true, causa: 'imagem', repetirNaoAdianta: true }
  if (/Cannot connect to the Docker daemon|no space left on device|docker: command not found/i.test(t)) return { doAmbiente: true, causa: 'maquina', repetirNaoAdianta: true }
  if (/\b(?:mariadb-dump|mysqldump|pg_dump)\b/i.test(t) && /erro|error|falh|denied|refused|timed? ?out/i.test(t)) return { doAmbiente: true, causa: 'copia-do-banco', repetirNaoAdianta: false }
  if (/Could not resolve host|Temporary failure in name resolution|Network is unreachable|TLS handshake timeout/i.test(t)) return { doAmbiente: true, causa: 'rede', repetirNaoAdianta: false }
  if (opcoes.antesDoCodigo) return { doAmbiente: true, causa: 'antes-do-codigo', repetirNaoAdianta: false }
  return NAO_E_DO_AMBIENTE
}

/** A causa em palavras, para quem lê a recusa, o contexto e o cartão. */
export function fraseDaCausa(f: Pick<FalhaDeSubida, 'causa' | 'ferramenta'>): string {
  switch (f.causa) {
    case 'ferramenta-ausente':
      return f.ferramenta ? `falta o programa \`${f.ferramenta}\` dentro do contêiner que o comando do ambiente cria` : 'falta um programa dentro do contêiner que o comando do ambiente cria'
    case 'copia-do-banco':
      return 'a cópia do banco de origem (o dump) falhou'
    case 'imagem':
      return 'a imagem do contêiner não existe nesta máquina'
    case 'rede':
      return 'a máquina ficou sem rede para baixar o que o ambiente precisa'
    case 'maquina':
      return 'o docker não respondeu ou o disco encheu nesta máquina'
    case 'antes-do-codigo':
      return 'o ambiente falhou antes de qualquer fase de código rodar'
    default:
      return 'causa não identificada'
  }
}

/** O conserto, que é de quem cuida da máquina e não da atividade. */
export function consertoDaCausa(f: Pick<FalhaDeSubida, 'causa' | 'ferramenta'>): string {
  switch (f.causa) {
    case 'ferramenta-ausente':
      return `instalar ${f.ferramenta ? `\`${f.ferramenta}\`` : 'o programa'} na imagem que o comando do ambiente usa`
    case 'copia-do-banco':
      return 'conferir a VPN e o acesso ao banco de origem; costuma passar sozinho'
    case 'imagem':
      return 'gerar a imagem pela receita do projeto'
    case 'rede':
      return 'esperar a rede voltar; costuma passar sozinho'
    case 'maquina':
      return 'subir o docker ou liberar disco na máquina'
    default:
      return 'ler o preview.log da atividade que falhou'
  }
}

export type AmbienteDoProjetoFora = {
  /** Quando a sequência de falhas com esta causa começou (ISO). */
  desde: string
  /** A última falha (ISO). */
  em: string
  causa: CausaDaFalhaDeSubida
  ferramenta?: string
  repetirNaoAdianta: boolean
  /** O texto da última falha, cortado. */
  motivo: string
  /** A atividade da última falha e as que bateram na mesma parede (as mais novas por último, até 12). */
  atividade: string
  atividades: string[]
  /** Quantas subidas falharam nesta sequência. */
  vezes: number
}

const TETO_DO_MOTIVO = 400
const TETO_DE_ATIVIDADES = 12

/** O arquivo, oculto na raiz das atividades (os laços `for d in *` de lá não o veem). */
export function arquivoDoAmbienteDoProjeto(home: string): string {
  return join(home, 'atividades', '.ambiente-do-projeto.json')
}

function ler(home: string): Record<string, AmbienteDoProjetoFora> {
  try {
    const arq = arquivoDoAmbienteDoProjeto(home)
    if (!existsSync(arq)) return {}
    const v = JSON.parse(readFileSync(arq, 'utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

function gravar(home: string, tudo: Record<string, AmbienteDoProjetoFora>): void {
  try {
    const arq = arquivoDoAmbienteDoProjeto(home)
    mkdirSync(dirname(arq), { recursive: true })
    const tmp = `${arq}.${process.pid}.tmp`
    writeFileSync(tmp, `${JSON.stringify(tudo, null, 2)}\n`, 'utf8')
    renameSync(tmp, arq)
  } catch {
    // só memória da plataforma: sem ela o aviso some, como antes
  }
}

const ehRegistro = (r: unknown): r is AmbienteDoProjetoFora => {
  const x = r as AmbienteDoProjetoFora
  return !!x && typeof x === 'object' && typeof x.desde === 'string' && typeof x.em === 'string' && typeof x.causa === 'string' && typeof x.atividade === 'string' && Number.isFinite(x.vezes)
}

/** A falha de subida que segue valendo para o projeto, ou `null` quando o ambiente subiu por último (ou nunca falhou por causa dele). */
export function ambienteDoProjetoFora(home: string, apelido: string): AmbienteDoProjetoFora | null {
  const r = ler(home)[apelido]
  return ehRegistro(r) ? { ...r, atividades: Array.isArray(r.atividades) ? r.atividades.filter((s) => typeof s === 'string') : [r.atividade] } : null
}

/**
 * Uma subida falhou. Só entra na memória do projeto quando a causa é do ambiente: a falha do código de uma atividade não é fato do projeto.
 * A mesma causa (e a mesma ferramenta) continua a sequência; outra causa começa uma nova. Devolve o registro gravado, ou `null` se não gravou.
 */
export function registrarFalhaDoAmbienteDoProjeto(home: string, apelido: string, falha: { em: string; atividade: string; motivo: string; antesDoCodigo?: boolean }): AmbienteDoProjetoFora | null {
  if (!apelido) return null
  const c = classificarFalhaDeSubida(falha.motivo, { antesDoCodigo: falha.antesDoCodigo })
  if (!c.doAmbiente) return null
  const tudo = ler(home)
  const antes = ehRegistro(tudo[apelido]) ? tudo[apelido] : null
  const mesma = !!antes && antes.causa === c.causa && (antes.ferramenta ?? '') === (c.ferramenta ?? '')
  const atividades = [...(mesma && Array.isArray(antes!.atividades) ? antes!.atividades : []).filter((s) => s !== falha.atividade), falha.atividade].slice(-TETO_DE_ATIVIDADES)
  const registro: AmbienteDoProjetoFora = {
    desde: mesma ? antes!.desde : falha.em,
    em: falha.em,
    causa: c.causa,
    ...(c.ferramenta ? { ferramenta: c.ferramenta } : {}),
    repetirNaoAdianta: c.repetirNaoAdianta,
    motivo: String(falha.motivo ?? '').replace(/\s+/g, ' ').trim().slice(0, TETO_DO_MOTIVO),
    atividade: falha.atividade,
    atividades,
    vezes: (mesma ? antes!.vezes : 0) + 1
  }
  tudo[apelido] = registro
  gravar(home, tudo)
  return registro
}

/** O ambiente subiu: o que estava guardado deixa de valer. Devolve o registro apagado (para quem quiser dizer "voltou"), ou `null`. */
export function registrarSubidaDoAmbienteDoProjeto(home: string, apelido: string): AmbienteDoProjetoFora | null {
  const tudo = ler(home)
  const antes = ehRegistro(tudo[apelido]) ? tudo[apelido] : null
  if (!(apelido in tudo)) return null
  delete tudo[apelido]
  gravar(home, tudo)
  return antes
}

const quando = (iso: string): string => `${iso.slice(0, 16).replace('T', ' ')}Z`

/** "3 subidas falhas em 2 atividades, a última em <slug>". */
function contagem(r: AmbienteDoProjetoFora): string {
  const n = Math.max(1, r.atividades.length)
  return `${r.vezes} ${r.vezes === 1 ? 'subida falha' : 'subidas falhas'} em ${n} ${n === 1 ? 'atividade' : 'atividades'}, a última em ${r.atividade}`
}

/**
 * O aviso CEDO, para o contexto do projeto (que a Arquiteta lê ao abrir a atividade) e para o cartão do plano. Vazio sem falha guardada.
 * Não manda desistir do ambiente: a plataforma tenta de novo no ok do plano e apaga o aviso se subir (alguém pode ter consertado).
 */
export function avisoDoAmbienteDoProjeto(r: AmbienteDoProjetoFora | null): string {
  if (!r) return ''
  const passageira = !r.repetirNaoAdianta
  return (
    `⚠ **O ambiente de teste deste projeto não sobe** desde ${quando(r.desde)}: ${fraseDaCausa(r)} (${contagem(r)}). A causa é do ambiente, não do código de nenhuma atividade. ` +
    (passageira
      ? 'Pode ter sido passageiro: a plataforma tenta subir de novo no ok do plano e apaga este aviso se der certo. '
      : 'Enquanto ninguém consertar, critério de tela ou de API fica sem prova executada e sem QA: a plataforma tenta subir uma vez no ok do plano e apaga este aviso se der certo. ') +
    `Conserto, fora da atividade: ${consertoDaCausa(r)}.`
  )
}

/**
 * O que a recusa da subida diz quando a causa é do ambiente: de quem é, se repetir adianta e a saída. `r` é o registro do projeto já com esta falha
 * (para dizer há quanto tempo e em quantas atividades); sem ele, vale só a classificação. O texto serve aos dois papéis que o leem: o techlead (na
 * recusa da entrega, no subir_preview e no aviso do pré-aquecimento) e a Arquiteta (no aviso e no cartão do merge).
 */
export function saidaDaFalhaDoAmbiente(c: FalhaDeSubida, r: AmbienteDoProjetoFora | null): string {
  if (!c.doAmbiente) return ''
  const historico = r && (r.vezes > 1 || r.atividades.length > 1) ? ` É a mesma falha desde ${quando(r.desde)} (${contagem(r)}).` : ''
  return (
    `Isto é do AMBIENTE, não do código da atividade: ${fraseDaCausa(c)}.${historico} ` +
    (c.repetirNaoAdianta
      ? 'Subir de novo dá o mesmo resultado: NÃO chame subir_preview outra vez. '
      : 'Pode ser passageiro: tente subir_preview UMA vez mais; se repetir, pare. ') +
    `A escolha é do Jean: provar pelo código ou esperar o conserto (${consertoDaCausa(c)}). Techlead: pedir_triagem (bloqueia: true) com esta mensagem. Arquiteta: pergunte a ele agora (perguntar_ao_jean), sem esperar a QA travar.`
  )
}
