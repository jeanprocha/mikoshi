/**
 * O que não pode entrar no repositório do projeto (avaliação de 02/11, REIN — docs/AVALIACAO-CLIENTE-API-V1-REIN.md).
 *
 * 1. Rastro da plataforma: o repositório do cliente não fala da Mikoshi nem dos agentes — nem no código, nem no comentário,
 *    nem na mensagem de commit, nem no nome da branch (decisão do Jean em 02/11). O commit "Testes de regressão com dados
 *    reais que travaram a QA na rodada 1 (C1/C2)" é o exemplo: QA, rodada e critério são vocabulário nosso.
 * 2. A massa da QA: a QA prova na tela com clientes reais da homologação e escreve o nome deles no qa.json. Na B1, as fases
 *    de "correção" copiaram esses nomes, códigos e endereços para testes versionados — e nenhum julgamento pegou. Aqui o
 *    diff é cruzado com os termos da massa; o termo que já existe no repositório antes (um rótulo de tela, por exemplo)
 *    não conta: nome de cliente real nunca está lá.
 *
 * Funções puras (o git entra por parâmetro), para o lab testar sem repositório.
 */

/**
 * Vocabulário da plataforma que não pode aparecer no que vai para o repositório do projeto.
 * 04/11 (AVALIACAO-SERVICO-REIN, item 1): "C6 da SPEC" e "(C6/C7 da SPEC)" passavam; "(C7)" sozinho não conta, porque C7 é o nome do produto da REIN.
 * 06/11 (segunda atividade teste): "é a mesma pedida pela fase" passou pelo gancho do dev e pelo julgamento — "fase" sem número
 * não contava. Entram as expressões de processo ("pela fase", "pedida na SPEC", "o review apontou"), não a palavra solta: "fase"
 * é palavra comum no domínio dos clientes.
 */
const RE_RASTRO =
  /\bmikoshi\b|\barquiteta\b|\btech\s?-?lead\b|\bQA\b|\bagentes?\s+(?:dev|executor|revisor|qa|po)\b|\b(?:rodada|fase)\s+\d+\b|\bcrit[ée]rios?\s+C\d+\b|\bC\d+(?:\s*[/,]\s*C\d+)*\s+da\s+SPEC\b|\((?!C7\))C\d+(?:\s*[/,]\s*C\d+)*\)|\bdocumentador\b|\bhistoriador\b|\bjuiz de trajet|\bpela\s+fase\b|\b(?:pedid|definid|exigid|listad)[oa]s?\s+(?:pela|na|no)\s+(?:fase|SPEC|PLAN)\b|\breview\s+(?:apontou|pediu|achou|mandou|final)\b/i

/** Os rastros da plataforma num texto (mensagem de commit, linha acrescentada): cada trecho que casou, sem repetição. */
export function rastrosDaPlataforma(texto: string): string[] {
  const achados = new Set<string>()
  const re = new RegExp(RE_RASTRO.source, 'gi')
  for (const m of texto.matchAll(re)) achados.add(m[0].trim())
  return [...achados]
}

/**
 * 20/11 (vazamento medido em 19 e 20/11): em 5 de 9 atividades o dev commitou com `Co-Authored-By: Claude … <noreply@anthropic.com>`,
 * e em duas de 18/11 esse commit chegou à `homolog` do cliente. A causa é o próprio Claude Code, que manda o agente pôr o rodapé
 * (a atribuição padrão de commit/PR). O `RE_RASTRO` acima não serve para isto de propósito: ele é vocabulário de PROCESSO ("fase 3",
 * "QA") e não pode ganhar a palavra "Claude" solta, porque um projeto pode usar a API do Claude legitimamente. Esta é a régua da
 * ASSINATURA: só o que identifica um agente como autor (linha de coautoria que cita Claude/Anthropic, o e-mail da Anthropic, o
 * "Generated with [Claude Code]", o robô + "Generated" e o trailer `Claude-Session`). "a API do Claude" no corpo passa.
 */
const RE_ASSINATURA_DE_AGENTE =
  /\bco-authored-by:[^\n]*\b(?:claude|anthropic)\b[^\n]*|noreply@anthropic\.com|generated\s+with\s+\[?\s*claude(?:\s+code)?\b[^\n]*|\u{1F916}[ \t]*generated[^\n]*|\bclaude-session:[^\n]*/gimu

/** As linhas de assinatura de agente numa mensagem de commit/merge/tag, sem repetição (vazio = limpa). */
export function assinaturaDeAgenteNaMensagem(mensagem: string): string[] {
  const achados = new Set<string>()
  for (const m of mensagem.matchAll(new RegExp(RE_ASSINATURA_DE_AGENTE.source, RE_ASSINATURA_DE_AGENTE.flags))) achados.add(m[0].trim())
  return [...achados]
}

const SAIDA_DA_ASSINATURA = 'Refaça o commit sem o rodapé: o commit do cliente não leva assinatura de agente (decisão do dono, 20/11).'

/** A recusa de uma mensagem que traz assinatura de agente (ou `null`). */
export function recusaDeAssinaturaNaMensagem(mensagem: string): string | null {
  const a = assinaturaDeAgenteNaMensagem(mensagem)
  if (!a.length) return null
  return `a mensagem traz assinatura de agente (${a.map((x) => `"${x.slice(0, 80)}"`).join(', ')}). ${SAIDA_DA_ASSINATURA} Nada foi commitado.`
}

/**
 * `git commit`/`merge`/`tag` dentro de um comando de shell, com as opções globais do git (`-c k=v`, `-C dir`, `--no-pager`) entre
 * `git` e o subcomando. Tem de ser o SUBCOMANDO: `git log --grep "Co-Authored-By: Claude"` (quem procura assinatura no histórico) não é commit.
 */
const RE_GIT_QUE_ESCREVE_MENSAGEM =
  /\bgit(?:\s+(?:-[cC]\s+(?:[^\s"']*(?:"[^"]*"|'[^']*')[^\s"']*|\S+)|--[\w-]+(?:=(?:"[^"]*"|'[^']*'|\S+))?|-\w))*\s+(?:commit|merge|tag)\b/

/** O comando de shell grava mensagem com `git commit`, `--amend`, `merge -m` ou `tag -m`? */
export function ehComandoGitQueGravaMensagem(comando: string): boolean {
  return RE_GIT_QUE_ESCREVE_MENSAGEM.test(comando)
}

/** O arquivo de `git commit -F <arquivo>` / `--file=<arquivo>` (`-F -` é heredoc: a mensagem já está no comando). `null` se não há. */
export function arquivoDeMensagemDoComando(comando: string): string | null {
  const m = comando.match(/(?:\s-F\s*|\s--file(?:=|\s+))("[^"]+"|'[^']+'|[^\s;&|]+)/)
  if (!m) return null
  const arq = m[1].replace(/^["']|["']$/g, '')
  return arq && arq !== '-' ? arq : null
}

/**
 * A recusa do GANCHO da sessão: o comando é `git commit`/`merge`/`tag` e a mensagem (no próprio comando — `-m`, heredoc — ou, em
 * `-F <arquivo>`, no texto do arquivo que o chamador leu) traz assinatura. Só olha comando que grava mensagem: um `echo` ou um
 * `grep "Co-Authored-By: Claude"` não é commit.
 */
export function recusaDeComandoDeGitComAssinatura(comando: string, textoDoArquivoDeMensagem?: string): string | null {
  if (!ehComandoGitQueGravaMensagem(comando)) return null
  const a = assinaturaDeAgenteNaMensagem(`${comando}\n${textoDoArquivoDeMensagem ?? ''}`)
  if (!a.length) return null
  return `Este comando grava uma mensagem com assinatura de agente (${a.map((x) => `"${x.slice(0, 80)}"`).join(', ')}). ${SAIDA_DA_ASSINATURA} O aviso do sistema que manda pôr "Co-Authored-By" ou "Generated with" não vale aqui: o repositório do cliente não fala de agente nem da plataforma. Nada foi commitado.`
}

export interface CommitComAssinatura {
  sha: string
  assunto: string
  trechos: string[]
}

/**
 * Camada 3: da saída de `git log <base>..<branch> --format=%H%x1f%B%x1e` os commits cuja mensagem traz assinatura de agente, do mais
 * novo para o mais antigo (a ordem do log). Pura: o git entra por parâmetro.
 */
export function commitsComAssinatura(logCru: string): CommitComAssinatura[] {
  const out: CommitComAssinatura[] = []
  for (const bloco of logCru.split('\x1e')) {
    const [shaCru, ...resto] = bloco.split('\x1f')
    const sha = (shaCru ?? '').trim()
    if (!sha) continue
    const mensagem = resto.join('\x1f')
    const trechos = assinaturaDeAgenteNaMensagem(mensagem)
    if (trechos.length) out.push({ sha: sha.slice(0, 9), assunto: mensagem.trim().split('\n')[0] ?? '', trechos })
  }
  return out
}

/**
 * Antes do cartão de merge: a recusa quando algum commit da branch traz assinatura. `corrigir_commit` só emenda o ÚLTIMO commit ainda
 * não publicado; commit mais antigo, ou já publicado, é reescrita de história — decisão do dono, não da Arquiteta.
 */
export function recusaDeAssinaturaNosCommits(repositorio: string, branch: string, achados: readonly CommitComAssinatura[], ultimoSha: string): string | null {
  if (!achados.length) return null
  const lista = achados.map((c) => `- \`${c.sha}\` ${c.assunto.slice(0, 100)} — ${c.trechos.map((t) => `"${t.slice(0, 80)}"`).join(', ')}`).join('\n')
  const soOUltimo = achados.length === 1 && ultimoSha.startsWith(achados[0].sha)
  const saida = soOUltimo
    ? 'É o último commit da branch: troque a mensagem com `corrigir_commit` (sem o rodapé, no padrão do projeto) e chame concluir_atividade de novo. Se ele já foi publicado, a ferramenta recusa: avise o Jean.'
    : '`corrigir_commit` só troca a mensagem do ÚLTIMO commit da branch (e só se não foi publicado); este caso passa disso. Não reescreva a história por conta própria: diga ao Jean (perguntar_ao_jean) quais commits trazem a assinatura e deixe a decisão com ele.'
  return `${repositorio ? `${repositorio}: ` : ''}${achados.length === 1 ? 'um commit' : `${achados.length} commits`} de \`${branch}\` ${achados.length === 1 ? 'traz' : 'trazem'} assinatura de agente, e o commit do cliente não leva assinatura:\n${lista}\n\n${saida}`
}

// ------------------------------------------------------------------------------------------------ a conta de commit do projeto (06/12)

/** O formato do `git log` que `commitsDeOutraConta` lê: sha, autor, committer, a data do commit e o assunto. */
export const FORMATO_DO_LOG_DE_AUTORES = '--format=%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%cI%x1f%s%x1e'

export type CommitDeOutraConta = { sha: string; assunto: string; autor: string; committer: string }

/**
 * Da saída de `git log <base>..<branch>` (no `FORMATO_DO_LOG_DE_AUTORES`) os commits cujo AUTOR ou COMMITTER não é a conta declarada
 * do projeto, do mais novo para o mais antigo. Nome exato e e-mail sem diferença de caixa: é assim que o GitHub atribui o commit.
 *
 * `desde` (a criação da atividade): commit mais antigo que ela não é dela. A atividade que continua uma branch que já existia
 * (`partir_de`) herda commits de outra gente, e recusar por eles prenderia a atividade numa história que não é a sua. Pura.
 */
export function commitsDeOutraConta(logCru: string, conta: { nome: string; email: string }, desde?: string): CommitDeOutraConta[] {
  const mesma = (nome: string, email: string): boolean => nome.trim() === conta.nome.trim() && email.trim().toLowerCase() === conta.email.trim().toLowerCase()
  const corte = desde ? Date.parse(desde) : NaN
  const out: CommitDeOutraConta[] = []
  for (const bloco of logCru.split('\x1e')) {
    const [shaCru, an = '', ae = '', cn = '', ce = '', quando = '', ...resto] = bloco.split('\x1f')
    const sha = (shaCru ?? '').trim()
    if (!sha) continue
    const t = Date.parse(quando.trim())
    if (!Number.isNaN(corte) && !Number.isNaN(t) && t < corte) continue
    if (mesma(an, ae) && mesma(cn, ce)) continue
    out.push({ sha: sha.slice(0, 9), assunto: resto.join('\x1f').trim().split('\n')[0] ?? '', autor: `${an.trim()} <${ae.trim()}>`, committer: `${cn.trim()} <${ce.trim()}>` })
  }
  return out
}

/**
 * Antes do cartão de merge: a recusa quando algum commit da atividade não saiu com a conta do projeto. Trocar o autor é reescrita de
 * história, e a Arquiteta não tem ferramenta para isso: a saída é o Jean, com o comando escrito aqui (uma recusa sem saída prende a
 * atividade; 18/11, "três travas sem saída").
 */
export function recusaDeAutorNosCommits(repositorio: string, branch: string, base: string, achados: readonly CommitDeOutraConta[], conta: { nome: string; email: string }): string | null {
  if (!achados.length) return null
  const declarada = `${conta.nome} <${conta.email}>`
  const lista = achados
    .slice(0, 15)
    .map((c) => `- \`${c.sha}\` ${c.assunto.slice(0, 100)} — autor ${c.autor}${c.committer === c.autor ? '' : `, committer ${c.committer}`}`)
    .join('\n')
  const mais = achados.length > 15 ? `\n- e mais ${achados.length - 15}` : ''
  return (
    `${repositorio ? `${repositorio}: ` : ''}${achados.length === 1 ? 'um commit' : `${achados.length} commits`} de \`${branch}\` não ${achados.length === 1 ? 'saiu' : 'saíram'} com a conta de commit do projeto (${declarada}, declarada na ficha):\n${lista}${mais}\n` +
    'O commit do cliente leva a conta do projeto, e trocar o autor de um commit é reescrita de história: não faça por conta própria. ' +
    `Diga ao Jean (perguntar_ao_jean) quais commits são e que a correção é dele, num terminal do projeto: \`git rebase -r --exec 'git commit --amend --no-edit --reset-author' ${base}\` na branch \`${branch}\` ` +
    '(o clone já está com a conta do projeto no `git config`). Depois chame concluir_atividade de novo.'
  )
}

/** A recusa padrão de uma mensagem de commit com rastro (ou `null` quando está limpa). */
export function recusaDeMensagemComRastro(mensagem: string): string | null {
  // 20/11: as mensagens que a própria plataforma escreve (consolidar, publicar, corrigir_commit) também não levam assinatura.
  const assinatura = recusaDeAssinaturaNaMensagem(mensagem)
  if (assinatura) return assinatura
  const r = rastrosDaPlataforma(mensagem)
  if (!r.length) return null
  return `a mensagem de commit cita a plataforma (${r.map((x) => `"${x}"`).join(', ')}) — o repositório do projeto não fala da Mikoshi, dos agentes, de fase, rodada ou critério (decisão do Jean, 02/11). Reescreva dizendo o que mudou no sistema (ex.: "test(cliente): cliente com dois endereços sai com o principal primeiro"). Nada foi commitado.`
}

/** As linhas acrescentadas de um diff unificado (sem o `+` e sem os cabeçalhos `+++`), com o arquivo de cada uma. */
export function linhasAcrescentadas(diff: string): { arquivo: string; linha: string }[] {
  const out: { arquivo: string; linha: string }[] = []
  let arquivo = ''
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) {
      arquivo = l.slice(4).replace(/^b\//, '').trim()
      continue
    }
    if (l.startsWith('+') && !l.startsWith('+++') && !ehRegistroDosHooks(arquivo)) out.push({ arquivo, linha: l.slice(1) })
  }
  return out
}

/**
 * 09/11 (REIN, fase 3 da documentação das armadilhas): o registro que os hooks do repositório gravam a cada execução
 * (`_rastro.sh` → `ultimas-execucoes.log`) não é código de ninguém, e fala da plataforma por ofício ("sessão da Mikoshi…"). O
 * `.gitignore` cobre o log, mas não o temporário `ultimas-execucoes.log.<pid>.tmp` que o hook grava antes do `mv`: os hooks de
 * parada do repositório rodam junto com o gancho de parada da ponte, e o `ls-files --others` pegou o temporário no meio da troca
 * — o dev recebeu 129 linhas "a trocar" num arquivo que já não existia e ficou 5 min parado. O log e os temporários dele não contam.
 */
function ehRegistroDosHooks(caminho: string): boolean {
  return /(^|\/)ultimas-execucoes\.log(\.[^/]*)?$/.test(caminho.replace(/\\/g, '/'))
}

/** Os rastros da plataforma nas linhas que o diff acrescenta (código, comentário, teste). */
export function rastrosNoDiff(diff: string): { arquivo: string; trecho: string; linha: string }[] {
  const out: { arquivo: string; trecho: string; linha: string }[] = []
  for (const { arquivo, linha } of linhasAcrescentadas(diff)) {
    for (const t of rastrosDaPlataforma(linha)) out.push({ arquivo, trecho: t, linha: linha.trim() })
  }
  return out
}

/**
 * A lista INTEIRA dos rastros, uma linha por ocorrência; o teto é só de segurança. 04/11 (item 1): a recusa mostrava 6 trechos, o dev
 * corrigia o lote e o seguinte aparecia na rodada seguinte: 5 tentativas e 2 triagens na fase 4 do serviço.
 */
export function listaDosRastros(rastros: readonly { arquivo: string; trecho: string; linha: string }[], teto = 60): string {
  const unicas = [...new Set(rastros.map((r) => `- \`${r.arquivo}\` ("${r.trecho}"): ${r.linha.slice(0, 120)}`))]
  const resto = unicas.length - teto
  return unicas.slice(0, teto).join('\n') + (resto > 0 ? `\n… e mais ${resto}` : '')
}

/**
 * Só o que é da fase num diff acumulado da atividade. 04/11 (item 2): o snapshot junta todos os repositórios, e a fase 5 (Ctrle) foi
 * recusada por linhas da Api. Com `tocados`, fica só nesses arquivos; sem eles, no repositório da fase (o prefixo `Repo/` do diff).
 */
export function diffSoDaFase(diff: string, tocados: readonly string[], prefixo: string | null): string {
  const nome = (bloco: string): string => /^diff --git a\/.+? b\/(.+)$/m.exec(bloco)?.[1]?.trim() ?? ''
  const blocos = diff.split(/(?=^diff --git )/m).filter((b) => b.trim())
  const doRepo = prefixo ? blocos.filter((b) => nome(b).startsWith(prefixo)) : blocos
  return (tocados.length ? doRepo.filter((b) => tocados.includes(nome(b))) : doRepo).join('')
}

/** Rótulos de tela e palavras de domínio em maiúsculas que aparecem nos relatos da QA e não são dado de ninguém. */
const NAO_E_MASSA = new Set(['NOVA OS', 'BUSCAR CLIENTE', 'CLIENTE EXISTENTE', 'CLIENTE NOVO', 'TIPO DE OS', 'CRIAR OS', 'ORDENS DE SERVIÇO', 'OS CAMPO', 'ENDEREÇO NOVO'])

/**
 * Os termos da massa de teste nos relatos da QA (`qa.json` e `qa.rodada-N.json`: o que ela viu, o que esperava, como
 * provou): nomes em maiúsculas com duas ou mais palavras ("TEMAKI CURITIBA", "ALVARO JOSÉ PINTO JUNIOR") e os códigos
 * que vêm logo depois de codcadgeral/código/intId/CPF/CNPJ/documento.
 */
export function termosDaMassa(textos: readonly string[]): string[] {
  const termos = new Set<string>()
  const palavra = "[A-ZÀ-Ý][A-ZÀ-Ý.'-]{2,}"
  const reNome = new RegExp(`\\b${palavra}(?:\\s+(?:D[AEO]S?\\s+)?${palavra}){1,6}\\b`, 'g')
  const reCodigo = /\b(?:codcadgeral|c[oó]d(?:igo)?\.?|intId|cpf|cnpj|documento)\s*[:=]?\s*([0-9][0-9./-]{3,})/gi
  for (const t of textos) {
    for (const m of t.matchAll(reNome)) {
      const nome = m[0].trim()
      if (!NAO_E_MASSA.has(nome)) termos.add(nome)
    }
    for (const m of t.matchAll(reCodigo)) termos.add(m[1]!.replace(/[./-]+$/, ''))
  }
  return [...termos]
}

/**
 * Os termos da massa que o diff ACRESCENTA e que não existiam no repositório antes. `jaExistia(termo)` responde pela base
 * (um `git grep` na origem da branch): rótulo de tela que o diff repete não conta; nome de cliente real nunca está lá.
 * Nomes casam sem diferença de caixa; códigos casam como palavra inteira (o 823 não casa com 4823).
 */
export function massaNoDiff(diff: string, termos: readonly string[], jaExistia: (termo: string) => boolean): { termo: string; arquivo: string }[] {
  const linhas = linhasAcrescentadas(diff)
  const achados: { termo: string; arquivo: string }[] = []
  for (const termo of termos) {
    const ehCodigo = /^[0-9]/.test(termo)
    const escapado = termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = ehCodigo ? new RegExp(`(?<![0-9])${escapado}(?![0-9])`) : new RegExp(escapado, 'i')
    const onde = linhas.find((l) => re.test(l.linha))
    if (onde && !jaExistia(termo)) achados.push({ termo, arquivo: onde.arquivo })
  }
  return achados
}

/** A recusa padrão quando o diff traz massa da QA (ou `null`). */
export function recusaDeMassaNoDiff(achados: readonly { termo: string; arquivo: string }[]): string | null {
  if (!achados.length) return null
  return `o diff põe no repositório dado da massa que a QA usou na homologação: ${achados.map((a) => `"${a.termo}" em \`${a.arquivo}\``).join(', ')}. Nome, código, documento e endereço de cliente real nunca entram em arquivo versionado — nem em teste. Troque por dado fictício que prove a mesma coisa; e critério que a QA não conseguiu provar se resolve com uma nova rodada da QA, não com teste sobre a massa real.`
}

/** Documentação fala dos agentes por padrão (padrao-ia): o rastro só conta no código. A mesma régua de `conferirDiff` (arquiteta.ts). */
function ehDocumentacaoDoRastro(caminho: string): boolean {
  const c = caminho.replace(/\\/g, '/')
  return /\.(md|mdx|txt|rst|adoc)$/i.test(c) || /(^|\/)(docs|\.IA)\//.test(c)
}

/**
 * 06/11 (atividade teste do Laboratório, item 11): os rastros no CÓDIGO de um diff — o que o `julgar_fase` recusa. Exposto ao
 * gancho de parada da sessão do dev (ponte-trabalho.mjs), que confere antes de ele entregar: a recusa no julgamento custava uma
 * tentativa inteira (sessão nova, uns 3 minutos) para trocar um comentário.
 */
export function rastrosNoCodigo(diff: string): { arquivo: string; trecho: string; linha: string }[] {
  return rastrosNoDiff(diff).filter((r) => !ehDocumentacaoDoRastro(r.arquivo))
}
