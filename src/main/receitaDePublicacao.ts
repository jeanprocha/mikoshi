/**
 * A RECEITA de publicação de um ambiente, como DADO da ficha (`ambientes.json`, campo `publicacao`), e as regras puras que a
 * plataforma tira dela — PENDENCIAS-V3 1.31 (BF), quinta atividade real da REIN (30/10). O caso: pela terceira atividade
 * seguida o Jean ditou a publicação em cartões ("não mexa no git do servidor: troca de pastas .novo + mv .pubNN"), a triagem
 * em Haiku decidiu `git reset --hard` no servidor, o build do Web não estava no plano (duas triagens), a publicação deixou
 * a própria camada de sobras e o techlead propôs apagar o backup de antes da atividade. Tudo isso é regra fixa do projeto,
 * e regra fixa mora na ficha, não na cabeça de quem conduz.
 *
 * Aqui não há I/O: quem lê a ficha é `ambientes.ts`; quem aplica é `arquiteta.ts` (o plano, a fase de ambiente, as guardas de
 * `executar_no_ambiente`/`enviar_ao_ambiente`/`publicar_no_ambiente`). Testes em `scripts/testar-receita-de-publicacao.mjs`.
 */

export type PublicacaoDaFicha = {
  /** Os passos da publicação em prosa, na ordem — o que o Jean ditou nos cartões; uma linha por passo. */
  receita: string[]
  /** Repositório → comando de build que precisa rodar ANTES de publicar aquele repositório (vira fase de build no plano). */
  build?: Record<string, string>
  /** Caminhos no servidor que publicação nenhuma toca (`.env`, `storage`, `vendor`). */
  naoTocar?: string[]
  /** `'nunca'`: o git do servidor não se toca — publica-se por troca de pastas. */
  git?: 'nunca'
  /** O comando que só o Jean roda depois de publicar (vira o cartão "Rodei / Ainda não"). */
  reload?: string
  /** 04/11: o servidor aceita o reload com `sudo -n` (regra só para este comando): a plataforma roda sozinha, depois dos passos e antes das conferências. */
  reloadAutomatico?: boolean
  /** O sufixo do backup da pasta trocada (ex.: `.pub<NN>`): um por publicação; o anterior sai no mesmo plano. */
  backup?: string
  /**
   * 14/11: os repositórios do projeto que este ambiente serve (REIN: homologação → Ctrle7Api e Ctrle7Web; teste05 → Ctrle). A publicação que
   * não diz de onde veio (o checkout da branch no clone do teste05) é gravada com eles, e a fase de um repositório declarado aqui sem
   * publicação própria não passa à QA (`publicacaoDefasada`).
   */
  repositorios?: string[]
  /**
   * 15/11 (etapa 3b do ambiente por atividade): o plano que a PLATAFORMA roda depois do ok do merge, a partir da base mergeada, nos
   * repositórios cobertos pelo ambiente da atividade. O build vem de `build` (um passo por repositório mergeado); aqui o projeto declara o
   * resto — envio, troca por pasta, conferência — como dado, porque a receita em prosa não se executa. Os textos aceitam `{sha7:Repo}`,
   * `{sha:Repo}` (o commit do merge de cada repositório), `{sha7}`/`{sha}` (quando só um repositório entrou no merge) e `{base}`.
   * `voltar`: os passos que devolvem o ambiente ao estado de antes (os `mv` do backup da troca por pasta) se a publicação falhar.
   * Ausente: a plataforma NÃO publica depois do merge (diz que a ficha não declara o plano), como antes da 3b.
   */
  aposMerge?: PlanoDaFichaAposOMerge
}

/**
 * 15/11 (avaliação de 14/11, ajuste final da 3b): `repositorio` opcional em cada passo e conferência. O item só entra no plano se esse
 * repositório estiver entre os mergeados (atividade só do Web não envia as pastas da Api); sem o campo, vale sempre.
 */
export type PassoDaFichaAposOMerge = ({ tipo: 'comando'; comando: string } | { tipo: 'enviar'; origem: string; destino: string }) & { repositorio?: string }
export type ConferenciaDaFichaAposOMerge = { comando?: string; url?: string; esperado_texto?: string; esperado_status?: number; esperado_vazio?: boolean; repositorio?: string }
export type PlanoDaFichaAposOMerge = { passos: PassoDaFichaAposOMerge[]; conferir: ConferenciaDaFichaAposOMerge[]; voltar?: PassoDaFichaAposOMerge[] }

/** Pasta de backup de publicação: `.pub30a`, `.anterior`, `.anterior-2026…`, `.bak`, `.backup-x`, `.old`. */
export const BACKUP_DE_PUBLICACAO = /\.(?:pub[\w-]*|anterior[\w.-]*|bak|backup[\w.-]*|old)\/?$/i

/** O texto que o plano e a fase de ambiente recebem — a receita como o Jean a escreveu, mais as regras duras. */
export function textoDaReceita(ambiente: string, p: PublicacaoDaFicha): string {
  const linhas: string[] = [`**Receita de publicação de "${ambiente}" (ficha do projeto — é a ordem, não uma sugestão):**`]
  p.receita.forEach((passo, i) => linhas.push(`${i + 1}. ${passo}`))
  const regras: string[] = []
  // FLUXO-V3 F2 (30/10): o build é um PASSO do plano de publicação, não uma fase do dev — a fase de build custava um ciclo
  // inteiro (decidir teste, executor, julgar) para um `npm run build`. O passo roda nesta VPS, na pasta do repositório.
  if (p.build && Object.keys(p.build).length) regras.push(`build ANTES de enviar, como passo \`build\` do plano de publicar_no_ambiente (roda nesta VPS, na pasta do repositório, com o comando EXATO da ficha): ${Object.entries(p.build).map(([repo, cmd]) => `{tipo:'build', repositorio:'${repo}', comando:'${cmd}'}`).join('; ')} — não é fase do plano da atividade`)
  if (p.git === 'nunca') regras.push('o git do servidor NÃO se toca (nem reset, nem checkout, nem stash, nem pull): publica-se por troca de pastas')
  if (p.backup) regras.push(`UM backup por publicação, sufixo \`${p.backup}\`: o backup da publicação ANTERIOR sai no mesmo plano; o de antes desta atividade, nunca`)
  if (p.naoTocar?.length) regras.push(`nunca tocar: ${p.naoTocar.map((c) => `\`${c}\``).join(', ')}`)
  if (p.reload) {
    regras.push(
      p.reloadAutomatico
        ? `depois de trocar: a plataforma roda \`${p.reload}\` sozinha, entre os passos e as conferências do plano; não peça ao Jean, a não ser que a resposta do plano diga que falhou`
        : `depois de trocar: \`${p.reload}\` é do Jean (executar_no_ambiente → cartão "Rodei"), e você mede em seguida`
    )
  }
  if (regras.length) linhas.push(`Regras: ${regras.join(' · ')}.`)
  return linhas.join('\n')
}

export type FaseParaAReceita = { nome: string; instrucao: string; repositorio?: string | null; tipo?: 'ambiente' }

/**
 * FLUXO-V3 (30/10): a fase de ambiente que PUBLICA (troca de pastas, envio, implantação). É o que liga o regime "review antes da
 * publicação": com uma fase destas no plano, o techlead entrega as fases de código à revisão (`entregar_para_revisao`) ANTES de
 * publicar, e a QA prova o build final. Plano sem fase de publicação segue a ordem de sempre (QA, depois o review no fechamento).
 */
export function ehFaseDePublicacao(f: Pick<FaseParaAReceita, 'nome' | 'instrucao' | 'tipo'>): boolean {
  return f.tipo === 'ambiente' && PUBLICA.test(`${f.nome}
${f.instrucao}`)
}

/** O regime do FLUXO-V3 vale para a atividade: ao menos uma fase de publicação no plano. */
export function revisaoAntesDaPublicacao(fases: readonly Pick<FaseParaAReceita, 'nome' | 'instrucao' | 'tipo'>[]): boolean {
  return fases.some(ehFaseDePublicacao)
}

/**
 * 10/11 (REIN, abas e fichário da Nova OS): o techlead publicou na homologação ANTES do review final em duas de três atividades, e
 * publicou de novo depois das correções — a plataforma só barrava na entrega à QA. Aqui a publicação (o push e o plano no ambiente)
 * é recusada enquanto há fase de código e o review do código não liberou a publicação. Plano só de ambiente (republicar) não tem o
 * que revisar e passa; review final já gravado (atividade antiga, sem `revisaoDoCodigo`) também.
 */
export function recusaDePublicacaoAntesDoReview(
  a: {
    fases: readonly (Pick<FaseParaAReceita, 'nome' | 'instrucao' | 'tipo'> & { documentacao?: boolean; medicao?: boolean })[]
    revisaoDoCodigo?: { liberadaEm?: string }
    totalReviewsFinais?: number
  },
  passos?: readonly PassoQuePublica[]
): string | null {
  if (!revisaoAntesDaPublicacao(a.fases) || a.revisaoDoCodigo?.liberadaEm || (a.totalReviewsFinais ?? 0) > 0) return null
  // 14/11 (ponto 2 da avaliação da semana): o plano que só PROVA (script de provas/ enviado e rodado, sem build, sem checkout, sem troca de
  // pasta) não publica código — e era recusado: a 7.5 ficou presa na fase 10 (POSTs no teste05) entre esta trava e o teto de cartões.
  if (passos && !planoPublicaCodigo(passos)) return null
  const deCodigo = a.fases.some((f) => f.tipo !== 'ambiente' && !f.documentacao && !f.medicao)
  if (!deCodigo) return null
  return 'o review do código vem ANTES de publicar (o plano tem fase de publicação): com as fases de código ok, chame entregar_para_revisao. Publicado antes, as correções do review obrigam a publicar de novo. Depois que a Arquiteta liberar a publicação, faça o push e a fase de ambiente.'
}

/** O passo de um plano de publicação, como esta regra o lê. */
export type PassoQuePublica = { tipo: string; origem?: string; destino?: string; comando?: string }

/** O envio que leva um script ou corpo de prova (a pasta `provas/` da atividade), e não código. */
const ORIGEM_DE_PROVA = /(?:^|\/)provas(?:\/|$)/

/**
 * 14/11: o plano troca o código que o ambiente serve? Build, envio que não sai de `provas/`, checkout/pull/merge/reset no clone, `mv`
 * (troca de pasta) e cache do artisan, sim. Comando que só roda um script de prova, `rm` de sobra de prova e conferência, não.
 */
export function planoPublicaCodigo(passos: readonly PassoQuePublica[]): boolean {
  return passos.some((p) => {
    if (p.tipo === 'build') return true
    if (p.tipo === 'enviar') return !ORIGEM_DE_PROVA.test((p.origem ?? '').replace(/\\/g, '/'))
    if (p.tipo !== 'comando') return false
    const c = (p.comando ?? '').trim()
    return /^(?:git\s+(?:-C\s+\S+\s+)?(?:checkout|switch|pull|merge|reset)|mv)\b/.test(c) || /\bphp\s+(?:\S*\/)?artisan\s+(?:(?:route|config|view|event):(?:cache|clear)|optimize)/.test(c)
  })
}

export const PUBLICA = /\b(?:publi(?:car|que|ca[çc][ãa]o)|implant(?:ar|e)|troca(?:r)? (?:de|a) pasta|p[oô]r no ar|subir (?:para|em) homolog)/i
/** A régua de "esta fase é de build": nome+instrução. Exportada porque o plano de publicação (F2) a usa para aceitar o plano antigo. */
export const BUILD = /\b(?:build|npm run build|vite build|compil(?:ar|e|a[çc][ãa]o)|dist\/)/i

/**
 * O build que FALTA no plano: a receita exige build de um repositório que o plano muda e nenhuma fase antes da publicação o faz.
 * Devolve `null` quando nada falta (sem receita, sem fase de publicação, repositório não tocado, ou fase de build presente).
 */
export function faseDeBuildQueFalta(fases: readonly FaseParaAReceita[], p: PublicacaoDaFicha | undefined): { repositorio: string; comando: string; fasePublicacao: number } | null {
  if (!p?.build) return null
  const iPublica = fases.findIndex((f) => f.tipo === 'ambiente' && PUBLICA.test(`${f.nome}\n${f.instrucao}`))
  if (iPublica < 0) return null
  for (const [repo, comando] of Object.entries(p.build)) {
    const mexe = fases.some((f, i) => i !== iPublica && f.tipo !== 'ambiente' && (f.repositorio ?? '') === repo)
    if (!mexe) continue
    const temBuild = fases.some((f, i) => i < iPublica && f.tipo !== 'ambiente' && (f.repositorio ?? '') === repo && BUILD.test(`${f.nome}\n${f.instrucao}`))
    if (!temBuild) return { repositorio: repo, comando, fasePublicacao: iPublica + 1 }
  }
  return null
}

export function recusaDeBuildQueFalta(falta: NonNullable<ReturnType<typeof faseDeBuildQueFalta>>, ambiente: string): string {
  return (
    `plano recusado, nada foi gravado: a receita de publicação de "${ambiente}" (ficha) exige o build de ${falta.repositorio} (\`${falta.comando}\`) ANTES de publicar, o plano muda ${falta.repositorio} e nenhuma fase antes da fase ${falta.fasePublicacao} (a de publicação) o gera. ` +
    `Acrescente uma fase de build no repositório ${falta.repositorio}, antes da publicação: instrução com o comando exato e a saída copiada para provas/ da atividade (sem commitar), teste "a pasta existe com index.html e COMMIT.txt", situação de teste sem-teste. ` +
    `Na quinta atividade da REIN (30/10) essa fase faltou e custou duas triagens, uma pergunta ao Jean e uma rodada de QA num build velho.`
  )
}

/** Comando comparável: espaços em sequência viram um, sem as pontas. */
const comandoNormalizado = (c: string): string => String(c ?? '').replace(/\s+/g, ' ').trim()
const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export const citaOAmbiente = (texto: string, nome: string): boolean =>
  new RegExp('(^|[^\\w-])' + semAcento(nome).replace(/[.*+?^$()|[\]\\{}]/g, '\\$&') + '([^\\w-]|$)').test(semAcento(texto))

type FaseDoPlanoParaOBuild = { numero?: number; nome?: string; tipo?: string; instrucao?: string; repositorio?: string | null }

/**
 * 07/11 (REIN, 6.3): a atividade não declarava ambiente e a receita da ficha não chegou ao plano. A fase 3 publicava o site com
 * "gerar o build pelo script build" — sem `VITE_BASE`/`VITE_API_URL`, o bundle sairia chamando a API em localhost, e nem o md5 nem
 * o `curl` pegariam (os dois lados igualmente errados). Quem viu foi o chat, e custou uma devolução ao Jean.
 * Pura: para cada fase de PUBLICAÇÃO que cita um ambiente da ficha com `publicacao.build`, cada repositório do plano que esse build
 * cobre tem de aparecer com o comando EXATO na instrução. Devolve uma linha por falta (vazio quando nada falta). Fase que não cita
 * ambiente não é adivinhada. `repositorioPadrao`: o nome das fases sem `repositorio` (projeto de uma pasta: o apelido).
 */
export function buildDaFichaQueFaltaNaPublicacao(
  fases: readonly FaseDoPlanoParaOBuild[],
  publicacoes: Readonly<Record<string, PublicacaoDaFicha | undefined>>,
  repositorioPadrao: string,
  primeiroNumero = 1,
  fasesDeContexto: readonly FaseDoPlanoParaOBuild[] = []
): string[] {
  const todas = [...fasesDeContexto, ...fases]
  const repositorios = new Set(todas.filter((f) => f.tipo !== 'ambiente').map((f) => (f.repositorio ?? '').trim() || repositorioPadrao))
  const linhas: string[] = []
  fases.forEach((f, i) => {
    const texto = `${f.nome ?? ''}\n${f.instrucao ?? ''}`
    if (!ehFaseDePublicacao({ nome: f.nome ?? '', instrucao: f.instrucao ?? '', tipo: f.tipo === 'ambiente' ? 'ambiente' : undefined })) return
    const instrucao = comandoNormalizado(f.instrucao ?? '')
    for (const [ambiente, p] of Object.entries(publicacoes)) {
      if (!p?.build || !citaOAmbiente(texto, ambiente)) continue
      for (const [repo, comando] of Object.entries(p.build)) {
        if (!repositorios.has(repo)) continue
        if (instrucao.includes(comandoNormalizado(comando))) continue
        linhas.push(`- fase ${f.numero ?? primeiroNumero + i} (publica em ${ambiente}): a instrução não traz o build de ${repo} da ficha, literal: \`${comando}\``)
      }
    }
  })
  return linhas
}

export function recusaDoBuildDaFichaNaPublicacao(linhas: readonly string[]): string {
  if (!linhas.length) return ''
  return (
    'a fase de publicação tem de trazer o build EXATO da ficha (`publicacao.build` do ambiente) — 07/11, REIN, 6.3: o plano mandava o build ' +
    'sem as variáveis, o site sairia chamando a API em localhost, e nem o md5 nem o curl pegariam:\n' +
    `${linhas.join('\n')}\n` +
    'Escreva o comando literal na instrução da fase (o passo `build` do publicar_no_ambiente usa o mesmo). Leia a receita inteira do ambiente no bloco "Receita de publicação" deste pacote.'
  )
}

/** O passo de um plano de `publicar_no_ambiente` como a receita o vê: o tipo e, no passo `build`, o repositório e o comando. */
export type PassoParaAReceita = { tipo: string; repositorio?: string; comando?: string }

/**
 * FLUXO-V3 F2 (30/10): o build que FALTA no PLANO DE PUBLICAÇÃO. A receita exige build de um repositório que a atividade
 * tocou (`repositoriosTocados`: os das fases de código já ok), o plano ENVIA (`enviar`) e nenhum passo `build` desse
 * repositório está no plano — a menos que uma fase de código já ok seja de build dele (`fasesOk` pela régua `BUILD`:
 * o plano antigo, com a fase de build do dev, continua valendo). Devolve `null` quando nada falta. Sem I/O: quem lê a
 * ficha e a atividade é o handler em `arquiteta.ts`.
 */
export function buildQueFaltaNoPlano(
  passos: readonly PassoParaAReceita[],
  p: PublicacaoDaFicha | undefined,
  repositoriosTocados: readonly string[],
  fasesOk: readonly FaseParaAReceita[]
): { repositorio: string; comando: string } | null {
  if (!p?.build) return null
  if (!passos.some((x) => x.tipo === 'enviar')) return null
  for (const [repo, comando] of Object.entries(p.build)) {
    if (!repositoriosTocados.includes(repo)) continue
    // 07/11 (REIN, 6.3): "tem um passo build" não bastava — o comando precisa ser o da ficha (um `npm run build` puro saía
    // com a API em localhost). Outros passos `build` do mesmo repositório (um md5 do dist/, por exemplo) continuam valendo ao lado.
    if (passos.some((x) => x.tipo === 'build' && x.repositorio === repo && comandoNormalizado(x.comando ?? '') === comandoNormalizado(comando))) continue
    const faseDeBuildOk = fasesOk.some((f) => f.tipo !== 'ambiente' && (f.repositorio ?? '') === repo && BUILD.test(`${f.nome}\n${f.instrucao}`))
    if (faseDeBuildOk) continue
    return { repositorio: repo, comando }
  }
  return null
}

export function recusaDeBuildQueFaltaNoPlano(falta: NonNullable<ReturnType<typeof buildQueFaltaNoPlano>>, ambiente: string): string {
  return (
    `recusado antes de perguntar ao Jean: o plano envia (passo "enviar") mas não faz o build de ${falta.repositorio} (\`${falta.comando}\`), que a receita de publicação de "${ambiente}" (ficha) exige, e a atividade mudou ${falta.repositorio}. ` +
    `Acrescente o passo {tipo:'build', repositorio:'${falta.repositorio}', comando:'${falta.comando}'} ANTES do primeiro "enviar": ele roda nesta VPS, na pasta do repositório, e o plano para se o build falhar. ` +
    `O comando tem de ser EXATAMENTE o da ficha. Na quinta atividade da REIN (30/10) o build faltou e a QA provou um build velho.`
  )
}

/** `git` que ESCREVE na árvore do servidor — o que a receita `git: 'nunca'` proíbe. `git log/status/show/diff/rev-parse/branch` são leitura e passam. */
export function ehGitDeEscrita(comando: string): boolean {
  return /(?:^|[;&|]\s*)git\s+(?:reset|checkout|restore|stash|pull|fetch|merge|rebase|clean|switch|commit|cherry-pick|revert|apply|am)\b/i.test(comando.trim())
}

/** As pastas de backup que um plano que RODOU criou: o destino de cada `mv A B` em que `B` tem cara de backup. */
export function backupsDoPlano(passos: readonly { tipo: string; comando?: string }[]): string[] {
  const out: string[] = []
  for (const p of passos) {
    if (p.tipo !== 'comando' || !p.comando) continue
    const m = p.comando.trim().match(/^mv\s+(?:-[a-zA-Z]+\s+)*(\S+)\s+(\S+)\s*$/)
    if (m && BACKUP_DE_PUBLICACAO.test(m[2]!)) out.push(m[2]!.replace(/\/$/, ''))
  }
  return out
}

/**
 * O backup desta atividade que o comando apagaria (`rm`, `rmdir`), ou `null`. Só apagar conta: um `mv X X.pubNN` repetido não destrói
 * o backup (move X para dentro dele), e repetir o mesmo plano com o mesmo nome é um caso legítimo (a suíte de publicação o prova).
 */
export function backupQueOComandoApaga(comando: string, backups: readonly string[]): string | null {
  const t = comando.trim()
  if (!/^(?:rm|rmdir)\b/.test(t)) return null
  const alvos = t.split(/\s+/).slice(1).filter((a) => !a.startsWith('-')).map((a) => a.replace(/\/$/, ''))
  for (const b of backups) {
    const sem = b.replace(/\/$/, '')
    if (alvos.some((a) => a === sem || a === `${sem}/`)) return b
    // `rm -rf web/6.6.0.pub30a` com cd na pasta do ambiente: casa pelo fim do caminho também.
    if (alvos.some((a) => !a.startsWith('/') && sem.endsWith(`/${a}`))) return b
  }
  return null
}

export function recusaDeBackupApagado(backup: string): string {
  return `recusado antes de perguntar ao Jean: \`${backup}\` é o backup que ESTA atividade criou ao publicar — o único volta-atrás. Backup só se apaga na publicação SEGUINTE (a receita da ficha: um por publicação), nunca no meio da atividade que o criou. Em 30/10 o plano propôs apagar o Web de antes da atividade e o Jean barrou.`
}

/**
 * Teto de escritas SOLTAS (um cartão cada) numa fase de ambiente — BE (1.30). Na quinta atividade o plano serviu só para os `mv`;
 * 5 envios e 6 `rm -rf` foram um cartão cada (58 min do Jean). A partir da terceira, a resposta manda juntar no plano.
 */
export const MAX_ESCRITAS_SOLTAS_POR_FASE = 2

export function recusaDeEscritaSolta(ambiente: string, ja: number, oQue: 'comando' | 'envio'): string {
  return (
    `recusado antes de perguntar ao Jean: esta fase já teve ${ja} cartão(ões) de ${ja === 1 ? 'escrita solta' : 'escritas soltas'} em "${ambiente}" — o teto é ${MAX_ESCRITAS_SOLTAS_POR_FASE}. ` +
    `Junte este ${oQue} com o resto da publicação num plano de publicar_no_ambiente (passos "enviar" e "comando": envios, \`mv\`, \`rm\` de sobras, migrate, caches, na ordem) e as conferências: UM cartão, um ok. ` +
    `Na quinta atividade da REIN (30/10) foram 22 cartões de ambiente porque só os \`mv\` foram no plano.`
  )
}

/**
 * Pergunta ao Jean sobre o ESTADO do servidor (BI, 1.34): "o dist/ está atualizado?", "existe no servidor?", opção "conferir no
 * servidor — você acessa". A Arquiteta tinha consultar_ambiente e perguntou; o Jean respondeu em 18 s mandando medir.
 */
export const PERGUNTA_SOBRE_ESTADO_DO_SERVIDOR = /\b(?:est[áa] atualizad[oa]|existe no servidor|est[áa] no ar|(?:qual|que) (?:o )?(?:commit|build|vers[ãa]o|dist)\b[^?]{0,60}\b(?:no ar|publicad|no servidor|em homolog)|confer(?:ir|e|ira|iu) no servidor|voc[êe] acessa o servidor|j[áa] est[áa] publicad|est[áa] publicad[oa] em)/i
export const OPCAO_DE_CONFERIR_NO_SERVIDOR = /\b(?:confer(?:ir|e|ira)|olhe|olhar|veja|ver|cheque|checar) no servidor\b|voc[êe] acessa o servidor|dist\/ est[áa] ok/i

export function perguntaSobreEstadoDoServidor(pergunta: string, opcoes: readonly { rotulo: string; porque?: string }[] | undefined): string | null {
  if (PERGUNTA_SOBRE_ESTADO_DO_SERVIDOR.test(pergunta)) return pergunta.match(PERGUNTA_SOBRE_ESTADO_DO_SERVIDOR)![0]
  for (const o of opcoes ?? []) {
    const t = `${o.rotulo} ${o.porque ?? ''}`
    if (OPCAO_DE_CONFERIR_NO_SERVIDOR.test(t)) return t.match(OPCAO_DE_CONFERIR_NO_SERVIDOR)![0]
  }
  return null
}

export function recusaDePerguntaSobreOServidor(trecho: string, ambientes: readonly string[]): string {
  return (
    `a pergunta pede ao Jean o ESTADO do servidor ("${trecho.trim()}"), e isso você mede: consultar_ambiente em ${ambientes.map((a) => `"${a}"`).join(' ou ')} — \`ls -la <pasta>\`, \`cat <pasta>/COMMIT.txt\`, \`git log -1\` no clone, o GET /versao, o \`grep\` do que mudou no bundle publicado. ` +
    `Meça, e se ainda houver decisão dele, pergunte com o que você mediu no texto (em 30/10 a pergunta "o dist/ está atualizado?" recomendou "está OK" e estava errada; o Jean respondeu em 18 s mandando medir).`
  )
}

/**
 * Rodada 4 da REIN (08/11): a Arquiteta pediu ao Jean "crie uma OS de teste no site do C7 de homologação e diga o número", com um roteiro de
 * cliques e a opção "Criei". A homologação é livre para a atividade criar dado, e a QA tem a tela (`testar_na_tela`, com os roteiros da
 * ficha) e o `dados_de_teste`. Pergunta que manda o Jean criar ou operar algo na tela é recusada quando o projeto tem login de tela na ficha.
 */
// Só o PEDIDO ("preciso que você crie…", "você pode abrir…", "você cria a OS agora?", um roteiro "1) Entre no site…"): a pergunta de
// produto ("quando você cria uma OS, o que espera ver?") passa.
export const PEDE_ACAO_NA_TELA = /(?:\b(?:precis[ao]|pe[çc]o)\s+que\s+voc[êe]\s+|\bvoc[êe]\s+(?:pode|consegue|poderia)\s+)(?:cri|cadastr|ger|abr|entr|preench|cliqu|salv|lanc|registr)\w*\b[^.?\n]{0,80}\b(?:OS|ordem|cliente|registro|pedido|tela|site|sistema|homologa\w*|teste05)\b|\bvoc[êe]\s+(?:cria|cadastra|gera|abre|lan[çc]a)\s+(?:a|o|uma|um)\b[^?\n]{0,60}\bagora\b|^\s*\d\)\s*(?:entre|abra|clique|escolha|preencha|salve)\b[^\n]{0,80}\b(?:site|tela|sistema|homologa\w*|OS)\b/im
export const OPCAO_DE_ACAO_FEITA_NA_TELA = /^\s*(?:j[áa]\s+)?(?:criei|cadastrei|gerei|salvei|lancei|preenchi|cliquei)\b/i

/**
 * 17/11 (noite, REIN, Ctrl-e acha o C7): a pergunta sobre a FICHA do projeto na plataforma ("você inclui o arquivo no 'escrita só em'
 * do Ctrle, em Configuração → Repositórios?", opção "Salvei agora, confira de novo") foi recusada como ação na tela. A ficha é
 * configuração da plataforma, que só o Jean muda: não há QA nem `testar_na_tela` que a opere.
 */
const FALA_DA_FICHA_DO_PROJETO = /\b(?:a|na|da)\s+ficha\b|escrita s[óo] em|\bconfigura[çc][ãa]o\s*(?:→|>|›|-)\s*(?:integra[çc][õo]es|reposit[óo]rios)/i

export function perguntaPedeAcaoNaTela(pergunta: string, frase: string | undefined, opcoes: readonly { rotulo: string }[] | undefined): string | null {
  if (/\bprodu[çc][ãa]o\b/i.test(`${pergunta} ${frase ?? ''}`)) return null
  if (FALA_DA_FICHA_DO_PROJETO.test(`${pergunta} ${frase ?? ''}`)) return null
  for (const t of [pergunta, frase ?? '']) {
    const m = t.match(PEDE_ACAO_NA_TELA)
    if (m) return m[0]
  }
  const feita = (opcoes ?? []).find((o) => OPCAO_DE_ACAO_FEITA_NA_TELA.test(o.rotulo))
  return feita ? feita.rotulo : null
}

export function recusaDePerguntaDeAcaoNaTela(trecho: string, logins: readonly string[]): string {
  return (
    `a pergunta pede ao Jean uma ação na tela ("${trecho.trim().slice(0, 120)}"), e quem opera a tela é a atividade: a QA entra com ${logins.map((l) => `"${l}"`).join(', ')} pelo testar_na_tela (os roteiros da ficha começam por "criar OS pela tela") e cria a massa no ambiente de teste com dados_de_teste. ` +
    `Ponha a criação do dado no comoProvar do critério (a QA cria e prova na mesma rodada), ou numa fase com prova de tela. Na rodada 4 da REIN (08/11) a pergunta "crie uma OS de teste" travou a fase e a triagem não achou OS nenhuma.`
  )
}

/**
 * PENDENCIAS-V3 1.31 (BF, quinta atividade da REIN, 30/10): a fase 9 da triagem t-1 ("Em `/var/www/html/ctrle7/api/6.6.0`
 * … `git reset --hard HEAD` … `git pull --ff-only origin homolog`", repositorio Ctrle7Api) passou pelo AU porque não diz
 * "publicar" — e foi ao dev, que não tem acesso ao servidor (tentativa perdida). Instrução que manda mexer no git de uma pasta
 * do servidor, ou que cita uma pasta de servidor (`/var/www`, `/srv`, `/opt`, `/home/<conta>` que não é desta VPS), é fase de
 * ambiente ou não é fase.
 */
// 17/11 (22:07, REIN, merge na homolog): a pasta oculta de `/home/jean` (`/home/jean/.docker-home-ctrle7`, parte do comando de teste que a
// própria ficha do projeto declara) é desta VPS, como `atividades`, `backlog`, `projetos` e `mikoshi`: a fase de medição da Api foi recusada
// como "mexe no servidor" por citar o comando de teste.
export const MEXE_NO_SERVIDOR = /\bgit\s+(?:reset|pull|fetch|checkout|stash|clean|restore|switch)\b[^.\n]{0,120}\b(?:servidor|homolog\w*|produ[çc][ãa]o|no ar|origin\/\w+)\b|(?:^|[\s`(])\/(?:var\/www|srv|opt)\/\S+|(?:^|[\s`(])\/home\/(?!jean\/(?:atividades|backlog|projetos|mikoshi|\.[A-Za-z0-9._-]+))[a-z0-9_-]+\/\S+/im
/**
 * 05/11 (6.1 da REIN): a fase de ambiente mandava "Escreva UM arquivo PHP", e fase de ambiente não tem executor: o techlead não escreve arquivo. O dev só entrou
 * depois de uma triagem, e o script custou 85% do gasto dos devs. Só conta código citado por nome, para não pegar "crie a pasta" nem arquivo de configuração.
 */
const MANDA_ESCREVER_ARQUIVO = /\b(?:escrev[ae]\w*|crie|criar|gere|gerar|redija|monte)\b[^.\n]{0,60}\b(?:arquivo|script)\b/i
const ARQUIVO_DE_CODIGO = /[\w./-]+\.(?:php|sh|py|mjs|js|ts|sql)\b/gi
const nomeDoArquivo = (c: string): string => c.split('/').pop()!.toLowerCase()
export function recusaDeFaseDeAmbienteSemAutor(
  rotulo: string,
  fase: { nome: string; instrucao: string; tipo?: string },
  anteriores: ReadonlyArray<{ instrucao: string; tipo?: string }>
): string | null {
  if (fase.tipo !== 'ambiente' || !MANDA_ESCREVER_ARQUIVO.test(fase.instrucao)) return null
  const citados = [...new Set((fase.instrucao.match(ARQUIVO_DE_CODIGO) ?? []).map(nomeDoArquivo))]
  if (!citados.length) return null
  const dasFases = anteriores.filter((f) => f.tipo !== 'ambiente').map((f) => f.instrucao.toLowerCase())
  const semAutor = citados.filter((c) => !dasFases.some((i) => i.includes(c)))
  if (semAutor.length < citados.length || !semAutor.length) return null
  return `${rotulo} ("${fase.nome}") manda escrever ${semAutor.map((c) => `\`${c}\``).join(', ')}, e fase de ambiente não tem executor: o techlead envia e roda, não escreve arquivo. Ponha antes uma fase de código que escreva o arquivo (repositorio "projeto", se ele fica fora dos clones) e deixe a de ambiente só enviar e rodar. Na 6.1 da REIN isso custou uma triagem e um dev fora do plano.`
}

/**
 * 05/11 (6.1 da REIN): num plano com fase de publicação, o techlead pôs o teste05 na branch por `git checkout -B`, sem cartão e antes do review. Trocar o código
 * do ambiente é publicar: vai por publicar_no_ambiente. Devolver à base continua livre, e plano sem publicação segue com a prova sem cartão.
 */
export function recusaDeCheckoutForaDaPublicacao(
  comando: string,
  fases: readonly Pick<FaseParaAReceita, 'nome' | 'instrucao' | 'tipo'>[],
  branchesDaAtividade: readonly string[]
): string | null {
  if (!revisaoAntesDaPublicacao(fases) || !/^\s*git\s+(?:-C\s+\S+\s+)?(?:checkout|switch|pull)\b/.test(comando)) return null
  const branch = branchesDaAtividade.find((b) => comando.includes(b))
  if (!branch) return null
  return `recusado antes de perguntar ao Jean: este plano tem fase de publicação, e pôr a branch ${branch} no ambiente é publicar. Use publicar_no_ambiente, na fase de ambiente, depois do review. Voltar o ambiente à branch base continua valendo por aqui.`
}

/**
 * 17/11 (REIN, Web e nginx por base): a fase "Conf nova do nginx provada em contêiner" citava `/var/www/html/ctrle7/…` como CONTEÚDO (o valor do
 * `SCRIPT_FILENAME` na conf, o ponto de montagem de um contêiner) e foi recusada como "mexe no servidor". A Arquiteta a fez passar tirando o
 * caminho ("mesmas raízes de pasta da Api e do site"), e o dev recebeu uma instrução menos exata. Com a declaração de que nada roda no servidor
 * ("nada de servidor", "sem tocar no servidor", "tudo em contêiner"), o caminho citado não aciona a guarda; a frase vai ao dev junto. O `git`
 * numa pasta publicada (a primeira parte da regra) não tem essa saída: declarado ou não, é fase de ambiente. Pura.
 */
const GIT_NA_PASTA_PUBLICADA = /\bgit\s+(?:reset|pull|fetch|checkout|stash|clean|restore|switch)\b[^.\n]{0,120}\b(?:servidor|homolog\w*|produ[çc][ãa]o|no ar|origin\/\w+)\b/im
const DIZ_QUE_NADA_RODA_NO_SERVIDOR = /\bnada\s+(?:de|roda\s+n[oa]|[eé]\s+feito\s+n[oa]|muda\s+n[oa]|acontece\s+n[oa])\s+servidor\b|\bsem\s+(?:tocar|mexer|encostar)\s+n[oa]\s+servidor\b|\b(?:tudo|s[oó])\s+em\s+cont[êe]iner(?:es)?\b/i
export function faseMexeNoServidor(texto: string): boolean {
  if (!MEXE_NO_SERVIDOR.test(texto)) return false
  return GIT_NA_PASTA_PUBLICADA.test(texto) || !DIZ_QUE_NADA_RODA_NO_SERVIDOR.test(texto)
}

export function recusaDeFaseQueMexeNoServidor(rotulo: string, nome: string, instrucao?: string): string {
  return `${rotulo} ("${nome}") manda mexer no servidor (git na pasta publicada, ou um caminho de servidor) sem tipo: 'ambiente' — o dev não tem acesso ao servidor (a fase 9 de 30/10 perdeu uma tentativa assim). Declare tipo: 'ambiente' (o techlead a cumpre com as ferramentas de ambiente, sem executor) ou reescreva a instrução sem o servidor — e lembre a receita da ficha: se ela diz git 'nunca', a fase não existe.${dicaDoFetchNoClone(instrucao)}${instrucao && !GIT_NA_PASTA_PUBLICADA.test(instrucao) ? ' Se o caminho é só CONTEÚDO (o valor de uma diretiva numa conf, o ponto de montagem de um contêiner) e o dev trabalha nesta VPS, escreva na instrução "nada de servidor" (o dev lê a mesma frase): a fase passa com o caminho citado.' : ''}`
}

/**
 * 17/11 (REIN, Api por base): a fase 1 dizia "`git fetch origin homolog` e `git merge --no-ff origin/homolog`", no CLONE, e a regra a pegou
 * pelo nome da branch (`homolog`). A recusa falava só de servidor, e a Arquiteta concluiu "a ferramenta recusa o fetch". Quando o que
 * acionou foi um `git fetch`/`git pull` sem caminho nem palavra de servidor, a recusa diz o caso do clone: o dev não busca do remoto
 * (a plataforma atualiza os clones na abertura da atividade), e basta tirar o fetch e usar a `origin/<base>` local. Pura.
 */
export function dicaDoFetchNoClone(instrucao: string | undefined): string {
  const m = instrucao ? MEXE_NO_SERVIDOR.exec(instrucao) : null
  if (!m || !/^git\s+(?:fetch|pull)\b/i.test(m[0].trim()) || /\b(?:servidor|produ[çc][ãa]o|no ar)\b/i.test(m[0])) return ''
  return ' Se o `git fetch`/`git pull` é no CLONE da atividade, e não no servidor: o dev não busca do remoto (a plataforma atualiza os clones na abertura da atividade); tire o comando e use a `origin/<base>` local, que já está em dia.'
}

/**
 * Os dois nomes de backup da receita: `.pub<número>[letra]` (o plano da atividade) e `.pub-<commit>[-letra]` (o plano depois do merge,
 * 15/11). Os mesmos da limpeza da ponte (`SUFIXO_PUB` de `ponte/ambiente.mjs`, que não importa daqui).
 */
const SUFIXO_PUB = String.raw`\.pub(?:[0-9]+[a-z]?|-[0-9a-f]{7,40}(?:-[a-z])?)`
const RM_DE_BACKUP = new RegExp(String.raw`^rm\s+(?:-[a-zA-Z]+\s+)*\S*${SUFIXO_PUB}\/?\s*$`)

/**
 * 14/11 (ponto 2): o plano que `republicar_no_ambiente` refaz. Igual ao último que rodou, com duas trocas: o `mv <pasta> <pasta>.pubNN`
 * ganha a letra seguinte no sufixo (`.pub07` → `.pub07b` → `.pub07c`), porque o backup de antes já existe e o `mv` jogaria a pasta dentro
 * dele; e o `rm` de backup antigo sai, porque a limpeza dos `.pubNN` é da plataforma (14/11, task 22462).
 * 18/11 (REIN, task 22462 de novo): o backup pelo commit (`app.pub-7c5ecb8`), refeito, vira `app.pub-7c5ecb8-b` (o hífen separa a letra
 * do hexadecimal do commit).
 */
export function planoParaRepublicar<T extends { tipo: string; comando?: string }>(passos: readonly T[]): T[] {
  return passos
    .filter((p) => !(p.tipo === 'comando' && RM_DE_BACKUP.test((p.comando ?? '').trim())))
    .map((p) => (p.tipo === 'comando' && p.comando ? { ...p, comando: proximoSufixoDoBackup(p.comando.trim()) } : p))
}

const proximaLetra = (letra: string): string => (letra ? String.fromCharCode(letra.charCodeAt(0) + 1) : 'b')

function proximoSufixoDoBackup(comando: string): string {
  return comando
    .replace(/^(mv\s+(?:-[a-zA-Z]+\s+)*\S+?\/?\s+\S+?\.pub[0-9]+)([a-y]?)(\/?)$/, (_t, base: string, letra: string, barra: string) => `${base}${proximaLetra(letra)}${barra}`)
    .replace(/^(mv\s+(?:-[a-zA-Z]+\s+)*\S+?\/?\s+\S+?\.pub-[0-9a-f]{7,40})(?:-([a-y]))?(\/?)$/, (_t, base: string, letra: string | undefined, barra: string) => `${base}-${proximaLetra(letra ?? '')}${barra}`)
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 20/11: o que a atividade mudou × o que a receita leva ao servidor

/** Passo do plano de publicação como esta conferência o lê (`enviar` com origem; `build` com repositório). */
export type PassoParaOCoberto = { tipo: string; origem?: string; repositorio?: string }

const ARQUIVO_DE_TESTE = /(?:^|\/)(?:tests?|__tests__|specs?|e2e)\/|\.(?:test|spec)\.[a-z0-9]+$|Test\.php$/i
const ARQUIVO_DE_DOCUMENTO = /\.(?:md|mdx|markdown|txt|rst)$|(?:^|\/)docs\//i

/**
 * Caso real (19/11): a atividade mudou `bootstrap/app.php`, a receita da Api enviava `app`, `routes`, `config` e `database`, e o servidor ficou com o
 * arquivo antigo, sem ninguém ver. Devolve, dos arquivos que o diff da atividade muda neste repositório (`git diff --name-only <base>...<branch>`), os que NENHUM
 * passo `enviar` leva. É AVISO do cartão do merge, nunca recusa: só conta o que seria ruído se contasse tudo, então:
 * - só arquivo que mora sob uma pasta que a receita publica EM PARTE (irmão de algo que ela envia: a mesma pasta-mãe da origem) e dentro de uma subpasta dela;
 *   arquivo solto na raiz (`composer.json`) e pasta com ponto (`.github`) ficam de fora;
 * - nunca teste nem documento;
 * - com passo `build` deste repositório o build leva o código todo: nada a avisar; repositório sem nenhum envio declarado também não tem o que comparar.
 */
export function arquivosQueAReceitaNaoLeva(arquivos: readonly string[], passos: readonly PassoParaOCoberto[], repositorio: string): string[] {
  if (passos.some((p) => p.tipo === 'build' && (!p.repositorio || p.repositorio === repositorio))) return []
  const norm = (c: string): string => c.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
  const origens = passos
    .filter((p) => p.tipo === 'enviar' && p.origem)
    .map((p) => {
      const o = norm(p.origem as string)
      // `Repo/app` (a ficha) e `/home/x/projetos/Repo/app` (caminho do clone): o que vale é o que vem depois do nome do repositório.
      const i = `/${o}`.lastIndexOf(`/${repositorio}/`)
      return i === -1 ? o : `/${o}`.slice(i + repositorio.length + 2)
    })
    .filter(Boolean)
  if (!origens.length) return []
  const paiDe = (o: string): string => (o.includes('/') ? o.slice(0, o.lastIndexOf('/')) : '')
  const maes = [...new Set(origens.map(paiDe))]
  return arquivos
    .map(norm)
    .filter((f) => {
      if (!f || ARQUIVO_DE_TESTE.test(f) || ARQUIVO_DE_DOCUMENTO.test(f)) return false
      if (origens.some((o) => f === o || f.startsWith(`${o}/`))) return false
      return maes.some((mae) => {
        const resto = mae ? (f.startsWith(`${mae}/`) ? f.slice(mae.length + 1) : null) : f
        return resto !== null && resto.includes('/') && !resto.startsWith('.')
      })
    })
}
