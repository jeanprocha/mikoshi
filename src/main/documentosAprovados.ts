/**
 * G.21 §1.2 (docs/G21-EXEC-SPEC-E-PLAN.md §1.2): os parsers PUROS de um
 * SPEC.md/PLAN.md já aprovados pelo Jean, que `/exec-spec [projeto]` e
 * `/exec-plan [projeto]` entregam prontos à Arquiteta. Sem I/O, sem
 * Electron, testável sozinho (`npm run test:documentos-aprovados`) — quem
 * decide O QUE FAZER com o resultado (entregar de verdade, mostrar a `nota`
 * com o que faltou) é `index.ts`, não este módulo.
 *
 * O formato aceito é `docs/PADRAO-SPEC-E-PLAN.md` — é o documento que o Jean
 * segue para escrever, e este arquivo é a especificação dos parsers que o
 * §3 daquele documento descreve em prosa. O exemplo do §4 (um PLAN.md
 * mínimo) é a fixture do teste seco.
 *
 * Os campos batem 1:1 com o que as ferramentas da Arquiteta recebem
 * (`iniciar_atividade`, `registrar_atividade`, `definir_fases` —
 * `src/main/arquiteta.ts`), porque é isto que `trabalho.entregarAArquiteta`
 * (o `extra`) e a ponte (`BLOCO_EXEC_SPEC`/`BLOCO_EXEC_PLAN`) mandam para
 * ela chamar sem reinterpretar.
 */

/**
 * G.25 §8: a Arquiteta recusa `instrucao`/`teste` de fase acima destes
 * tamanhos (`LIMITE_INSTRUCAO_FASE`/`LIMITE_TESTE_FASE` em
 * `src/main/arquiteta.ts`, ~linhas 152–153, aplicados também em
 * `definir_fases`) — ela escreve para a máquina executar, não para o Jean
 * ler. Duplicado aqui de propósito, não importado: este módulo é puro, sem
 * SDK por perto, e a Mikoshi precisa recusar um PLAN.md que já nasceria
 * recusado na VPS ANTES de entregar, não depois. Se os números de lá
 * mudarem, atualize aqui também.
 */
export const LIMITE_INSTRUCAO_FASE = 800
export const LIMITE_TESTE_FASE = 300

/**
 * G.28 §3 E5 (docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3, "SPEC com
 * critérios testáveis"): um critério de aceite numerado da seção "## Como
 * saber que ficou certo" — `id` é `C1`, `C2`… (explícito na SPEC, ou gerado
 * por posição quando ela não numerou).
 */
export type Criterio = { id: string; texto: string }

/** Uma SPEC já interpretada — os mesmos campos que `iniciar_atividade`/`registrar_atividade` recebem. */
export type DocumentoSpec = {
  titulo: string
  objetivo: string
  /** O markdown inteiro a partir da primeira seção (sem a linha `# título`) — vai literal para o SPEC.md via `registrar_atividade`. */
  corpo: string
  ambiente?: string
  branch?: string
  /**
   * G.28 §3 E5 — os critérios extraídos de "## Como saber que ficou certo"
   * (`extrairCriterios`, abaixo). Uma SPEC anterior a esta mudança, sem
   * identificador nenhum, continua válida: os critérios saem com `id` por
   * posição (`C1`, `C2`…) — nunca fica vazio quando a seção tem conteúdo em
   * lista, e fica `[]` só quando a seção é prosa sem marcador de item nenhum.
   */
  criterios: Criterio[]
}

export type ResultadoSpec = ({ ok: true } & DocumentoSpec) | { ok: false; faltas: string[] }

/** Uma fase do PLAN — os mesmos campos (+ número, pela posição) que `definir_fases` recebe. */
export type FaseDoPlano = {
  nome: string
  instrucao: string
  teste: string
  /** Números de fases anteriores (posição na lista `fases`, 1-based) — vazio = sem dependência. */
  depende: number[]
  /**
   * G.28 §3 E5 — quais `Criterio.id` da SPEC esta fase atende (`- atende: C1,
   * C3`). `[]` é `nada` (só para fase de infraestrutura — o porquê vai na
   * instrução, o parser não confere isso).
   */
  atende: string[]
}

export type ResultadoPlano =
  | {
      ok: true
      spec: DocumentoSpec
      fases: FaseDoPlano[]
      testeFinal: string
      criteriosAceite: string
    }
  | { ok: false; faltas: string[] }

/**
 * Uma seção de markdown, do nível pedido (`indice` = onde o `#`/`##`/`###`
 * da linha do cabeçalho começa no texto original — usado para reconstruir o
 * `corpo` da SPEC "a partir da primeira seção", sem reformatar nada).
 */
type Secao = { titulo: string; corpo: string; indice: number }

/**
 * Divide `md` pelas seções de um NÍVEL exato de cabeçalho (`nivel` = número
 * de `#`) — `^##\s+` nunca casa com `### ...` (o caractere depois dos dois
 * `#` é outro `#`, não espaço), então isto separa `## SPEC` (nível 2, no
 * PLAN.md) dos `### Objetivo` (nível 3) que moram DENTRO dela sem precisar
 * de dois parsers diferentes — um `dividirPorNivel(corpoDaSpec, 3)` sobre o
 * `corpo` da seção `SPEC` já resolvida basta.
 */
function dividirPorNivel(md: string, nivel: number): Secao[] {
  const marca = '#'.repeat(nivel)
  const re = new RegExp(`^${marca}\\s+(.+?)\\s*$`, 'gm')
  const pontos: Array<{ titulo: string; indice: number; fimCabecalho: number }> = []
  let m: RegExpExecArray | null
  while ((m = re.exec(md))) {
    pontos.push({ titulo: m[1].trim(), indice: m.index, fimCabecalho: m.index + m[0].length })
  }
  return pontos.map((p, i) => ({
    titulo: p.titulo,
    indice: p.indice,
    corpo: md.slice(p.fimCabecalho, i + 1 < pontos.length ? pontos[i + 1].indice : md.length).trim()
  }))
}

/** Minúsculo, sem acento, sem espaço nas pontas — para comparar título de seção/rótulo de campo sem depender de como o Jean acentuou. */
function normalizarChave(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
}

function acharSecao(secoes: Secao[], chaveNormalizada: string): Secao | undefined {
  return secoes.find((s) => normalizarChave(s.titulo) === chaveNormalizada)
}

/**
 * `## Ambiente (opcional)` (PADRAO-SPEC-E-PLAN.md §1) tem o "(opcional)" na
 * própria linha do cabeçalho — `acharSecao` (match exato) não bate com isso,
 * então "ambiente" usa `startsWith` em vez de igualdade.
 */
function acharSecaoAmbiente(secoes: Secao[]): Secao | undefined {
  return secoes.find((s) => normalizarChave(s.titulo).startsWith('ambiente'))
}

/**
 * G.28 §3 E5 — os critérios de "## Como saber que ficou certo", numerados.
 * Três formatos, todos válidos, na ordem em que aparecem no texto:
 *
 *  - `- C1: texto` — identificador explícito, o que o padrão novo pede.
 *  - `1. texto` (ou `1) texto`) — lista numerada sem `Cn`: vira `C1` pela
 *    POSIÇÃO na lista de critérios já extraídos, não pelo número da linha.
 *  - `- texto` — bullet solto, sem identificador nenhum: MESMA regra de
 *    posição. É o formato de toda SPEC anterior a esta mudança
 *    (PADRAO-SPEC-E-PLAN.md §1 sempre pediu só "- critério"), e por isso ela
 *    continua parseando sem precisar ser reescrita (compatibilidade, §3).
 *
 * Prosa sem marcador de item nenhum (nem `-`, nem `N.`) não vira critério —
 * devolve `[]`, e quem usa isto decide o que fazer com uma seção vazia de
 * critérios (hoje, `interpretarPlanoAprovado` só cobra `atende` contra
 * critérios que existem).
 */
function extrairCriterios(corpoSecao: string): Criterio[] {
  const criterios: Criterio[] = []
  for (const linhaBruta of corpoSecao.split('\n')) {
    const linha = linhaBruta.trim()
    if (!linha) continue
    const comId = /^-\s*([Cc]\d+)\s*:\s*(.+)$/.exec(linha)
    if (comId) {
      criterios.push({ id: comId[1].toUpperCase(), texto: comId[2].trim() })
      continue
    }
    const semId = /^(?:\d+[.)]|-)\s+(.+)$/.exec(linha)
    if (semId) {
      criterios.push({ id: `C${criterios.length + 1}`, texto: semId[1].trim() })
    }
  }
  return criterios
}

/**
 * `nada`/vazio → `[]`; senão os tokens que casam `C<número>` (maiúsculo,
 * qualquer caixa na entrada) — mesma tolerância de `interpretarDepende`
 * (abaixo): token que não bate o formato é ignorado, não é falta aqui (a
 * falta de "critério inexistente" é responsabilidade de quem chama, que
 * compara contra os critérios de verdade da SPEC).
 *
 * "Começa com nada" (não "é exatamente nada"): `nada (domínio; C1 e C2
 * ficam observáveis na fase 5)` também é `[]` — o parêntese depois de
 * `nada` é comentário, não lista de critérios.
 */
function interpretarAtende(atendeTexto: string): string[] {
  const chave = normalizarChave(atendeTexto)
  if (!chave || chave.startsWith('nada')) return []
  return atendeTexto
    .split(/[,;\s]+/)
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^C\d+$/.test(s))
}

/** A primeira linha não vazia, se for `# algo` (título — nível 1, nunca confundido com `## algo`). */
function extrairTitulo(normalizado: string): string | null {
  const primeiraNaoVazia = normalizado.split('\n').find((l) => l.trim() !== '') ?? ''
  const m = /^#\s+(.+)$/.exec(primeiraNaoVazia.trim())
  return m ? m[1].trim() : null
}

/**
 * Duplicado de `ehMarcadorDeIndefinicao` (`src/main/atividades.ts`) — MESMA
 * lista de marcadores, MESMA normalização (tira `_`/`*`/espaço das pontas
 * antes de comparar). Duplicado de propósito, não importado: este parser
 * roda ANTES da entrega à Arquiteta, num módulo puro sem SDK/zod por perto,
 * e importar `atividades.ts` só por esta função de cinco linhas puxaria essa
 * dependência inteira junto. Se a lista de lá mudar, atualize aqui também.
 */
function ehMarcadorDeIndefinicao(s: string): boolean {
  const normalizado = s
    .trim()
    .toLowerCase()
    .replace(/^[_*\s]+|[_*\s]+$/g, '')
  return ['a definir', 'a combinar', 'tbd', '-'].includes(normalizado)
}

/**
 * `objetivo`/`como saber que ficou certo`/`ambiente`+`branch`/"tem seção de
 * perguntas em aberto" — os quatro sinais que tanto a SPEC solta (nível 2)
 * quanto a SPEC aninhada no PLAN (nível 3, sob `## SPEC`) precisam checar,
 * do MESMO jeito (PADRAO-SPEC-E-PLAN.md §3: "PLAN: tudo da SPEC").
 */
function analisarSecoesDaSpec(secoes: Secao[]): {
  objetivo: string | null
  comoSaber: string | null
  perguntaAberta: boolean
  ambiente?: string
  branch?: string
  /** G.28 §3 E5 — `extrairCriterios(comoSaber)`; `[]` quando não há seção ou ela é prosa sem lista. */
  criterios: Criterio[]
} {
  const objetivo = acharSecao(secoes, 'objetivo')?.corpo.trim() || null
  const comoSaber = acharSecao(secoes, 'como saber que ficou certo')?.corpo.trim() || null
  const perguntaAberta = secoes.some((s) => {
    const chave = normalizarChave(s.titulo)
    return chave.includes('pergunta') && chave.includes('abert')
  })
  const secaoAmbiente = acharSecaoAmbiente(secoes)
  let ambiente: string | undefined
  let branch: string | undefined
  if (secaoAmbiente) {
    const mAmbiente = /ambiente\s*:\s*(.+)/i.exec(secaoAmbiente.corpo)
    const mBranch = /branch\s*:\s*(.+)/i.exec(secaoAmbiente.corpo)
    if (mAmbiente?.[1]?.trim()) ambiente = mAmbiente[1].trim()
    if (mBranch?.[1]?.trim()) branch = mBranch[1].trim()
  }
  const criterios = extrairCriterios(comoSaber ?? '')
  return { objetivo, comoSaber, perguntaAberta, ambiente, branch, criterios }
}

/**
 * `interpretarSpecAprovada` (G.21 §1.2) — a SPEC.md solta, para `/exec-spec`.
 * Tolerante a CRLF (normaliza para `\n` antes de tudo — o repo é CRLF, mas o
 * que o Jean cola/anexa pode vir de qualquer editor).
 */
export function interpretarSpecAprovada(md: string): ResultadoSpec {
  const normalizado = md.replace(/\r\n/g, '\n')
  const titulo = extrairTitulo(normalizado)
  const secoesTopo = dividirPorNivel(normalizado, 2)
  // "corpo = o markdown inteiro a partir da primeira seção" — a primeira
  // ocorrência de `## algo`, sem tocar no que vier antes dela (a linha do
  // título e qualquer prosa solta, se houver).
  const corpo = secoesTopo.length > 0 ? normalizado.slice(secoesTopo[0].indice).trim() : ''
  const { objetivo, comoSaber, perguntaAberta, ambiente, branch, criterios } = analisarSecoesDaSpec(secoesTopo)

  const faltas: string[] = []
  if (!titulo) faltas.push('sem título — a primeira linha precisa ser "# Título da atividade"')
  if (!objetivo) faltas.push('sem "## Objetivo" (ou a seção está vazia)')
  if (!comoSaber) faltas.push('sem "## Como saber que ficou certo" (ou a seção está vazia)')
  if (perguntaAberta) {
    faltas.push('tem uma seção de "perguntas em aberto" — uma SPEC aprovada não tem pergunta pendente')
  }

  if (faltas.length > 0) return { ok: false, faltas }
  return {
    ok: true,
    titulo: titulo as string,
    objetivo: objetivo as string,
    corpo,
    criterios,
    ...(ambiente ? { ambiente } : {}),
    ...(branch ? { branch } : {})
  }
}

/**
 * Uma fase, do bloco de texto entre o marcador `N. **nome**` dela e o
 * próximo (ou o fim de `## Fases`) — lê `- instrução:`/`- instrucao:`,
 * `- teste:`, `- depende de:`, cada um podendo continuar em várias linhas
 * (PADRAO-SPEC-E-PLAN.md §2: "instrução: ... Pode ter várias linhas") até o
 * próximo rótulo. `dependeTexto: null` quando a fase não tem a linha
 * `depende de` nenhuma (falta de verdade); string vazia é "vazio" (== `[]`,
 * a mesma regra de "nada").
 */
function extrairCamposDaFase(blocoTexto: string): {
  instrucao: string
  teste: string
  dependeTexto: string | null
  /** G.28 §3 E5 — `null` quando a fase não tem a linha `- atende:` nenhuma (falta, salvo compatibilidade); string vazia nunca acontece (`- atende:` sem nada depois cai em `interpretarAtende('')` = `[]`, igual a `nada`). */
  atendeTexto: string | null
} {
  const campos: { instrucao: string[]; teste: string[]; depende: string[]; atende: string[] } = {
    instrucao: [],
    teste: [],
    depende: [],
    atende: []
  }
  let atual: keyof typeof campos | null = null
  const reCampo = /^\s*-\s*(instru[cç][aã]o|teste|depende\s+de|atende)\s*:\s*(.*)$/i
  for (const linha of blocoTexto.split('\n')) {
    const m = reCampo.exec(linha)
    if (m) {
      const chave = normalizarChave(m[1])
      atual = chave.startsWith('instru')
        ? 'instrucao'
        : chave.startsWith('depende')
          ? 'depende'
          : chave.startsWith('atende')
            ? 'atende'
            : 'teste'
      campos[atual].push(m[2].trim())
    } else if (atual && linha.trim() !== '') {
      campos[atual].push(linha.trim())
    }
  }
  return {
    instrucao: campos.instrucao.join(' ').trim(),
    teste: campos.teste.join(' ').trim(),
    dependeTexto: campos.depende.length > 0 ? campos.depende.join(' ').trim() : null,
    atendeTexto: campos.atende.length > 0 ? campos.atende.join(' ').trim() : null
  }
}

/**
 * `nada`/vazio → `[]`; senão números separados por vírgula/espaço —
 * não-números são ignorados (o formato só promete dígitos).
 *
 * "Começa com nada" (não "é exatamente nada"): `nada (a fase 1 é a
 * primeira)` também é `[]` — o parêntese depois de `nada` é comentário.
 */
function interpretarDepende(dependeTexto: string): number[] {
  const limpo = normalizarChave(dependeTexto)
  if (!limpo || limpo.startsWith('nada')) return []
  return limpo
    .split(/[,\s]+/)
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isInteger(n))
}

/**
 * `interpretarPlanoAprovado` (G.21 §1.2) — o PLAN.md com a SPEC dentro
 * (`## SPEC`, seções em `###`) e as fases (`## Fases`), para `/exec-plan`.
 * Mesma tolerância a CRLF de `interpretarSpecAprovada`.
 */
export function interpretarPlanoAprovado(md: string): ResultadoPlano {
  const normalizado = md.replace(/\r\n/g, '\n')
  const titulo = extrairTitulo(normalizado)
  const secoesTopo = dividirPorNivel(normalizado, 2)
  const secaoSpec = acharSecao(secoesTopo, 'spec')
  const secaoFases = acharSecao(secoesTopo, 'fases')
  const secaoTesteFinal = acharSecao(secoesTopo, 'teste final')
  const secaoCriterios = acharSecao(secoesTopo, 'criterios de aceite')

  const faltas: string[] = []
  if (!titulo) faltas.push('sem título — a primeira linha precisa ser "# Título da atividade"')

  let objetivo: string | null = null
  let corpoSpec = ''
  let ambiente: string | undefined
  let branch: string | undefined
  // G.28 §3 E5 — os critérios da SPEC embutida, contra os quais o `atende`
  // de cada fase (abaixo) é conferido. `[]` quando não há "## SPEC" (a
  // atividade inteira já falta por outro motivo) ou quando a seção é prosa
  // sem lista nenhuma.
  let criteriosDaSpec: Criterio[] = []
  if (!secaoSpec) {
    faltas.push('sem "## SPEC"')
  } else {
    corpoSpec = secaoSpec.corpo
    const analise = analisarSecoesDaSpec(dividirPorNivel(secaoSpec.corpo, 3))
    objetivo = analise.objetivo
    ambiente = analise.ambiente
    branch = analise.branch
    criteriosDaSpec = analise.criterios
    if (!analise.objetivo) faltas.push('a "## SPEC" não tem "### Objetivo" (ou a seção está vazia)')
    if (!analise.comoSaber) {
      faltas.push('a "## SPEC" não tem "### Como saber que ficou certo" (ou a seção está vazia)')
    }
    if (analise.perguntaAberta) faltas.push('a "## SPEC" tem uma seção de "perguntas em aberto"')
  }

  const fases: FaseDoPlano[] = []
  if (!secaoFases) {
    faltas.push('sem "## Fases"')
  } else {
    const marcadores = [...secaoFases.corpo.matchAll(/^(\d+)\.\s*\*\*(.+?)\*\*\s*$/gm)]
    if (marcadores.length === 0) {
      faltas.push('"## Fases" não tem nenhuma fase — cada fase é "N. **nome**" com instrução/teste/depende de')
    } else {
      const brutas = marcadores.map((m, i) => {
        const inicio = (m.index ?? 0) + m[0].length
        const fim = i + 1 < marcadores.length ? (marcadores[i + 1].index ?? secaoFases.corpo.length) : secaoFases.corpo.length
        const numero = i + 1
        const nome = m[2].trim()
        const { instrucao, teste, dependeTexto, atendeTexto } = extrairCamposDaFase(secaoFases.corpo.slice(inicio, fim))
        if (!instrucao || instrucao.length < 10) {
          faltas.push(`fase ${numero} sem \`instrução\` (ou com menos de 10 caracteres)`)
        } else if (instrucao.length > LIMITE_INSTRUCAO_FASE) {
          faltas.push(
            `fase ${numero}: instrução com ${instrucao.length} caracteres — o limite é ${LIMITE_INSTRUCAO_FASE} (o que não couber vai para a SPEC ou vira outra fase)`
          )
        }
        if (!teste || teste.length < 10) {
          faltas.push(`fase ${numero} sem \`teste\` (ou com menos de 10 caracteres)`)
        } else if (teste.length > LIMITE_TESTE_FASE) {
          faltas.push(
            `fase ${numero}: teste com ${teste.length} caracteres — o limite é ${LIMITE_TESTE_FASE} (o que não couber vai para a SPEC ou vira outra fase)`
          )
        }
        if (dependeTexto === null) faltas.push(`fase ${numero} sem \`depende de\``)
        const depende = dependeTexto === null ? [] : interpretarDepende(dependeTexto)
        return { numero, nome, instrucao, teste, depende, atendeTexto }
      })
      for (const f of brutas) {
        for (const dep of f.depende) {
          if (dep < 1) {
            faltas.push(`\`depende de\` da fase ${f.numero} aponta para a fase ${dep}, que não existe`)
          } else if (dep >= f.numero) {
            faltas.push(`\`depende de\` da fase ${f.numero} aponta para a fase ${dep}, que vem depois`)
          }
        }
      }

      // G.28 §3 E5 — `atende` de cada fase, conferido contra `criteriosDaSpec`.
      // Compatibilidade: um PLAN.md de antes desta mudança não tem `atende`
      // em NENHUMA fase — isso vira UMA falta só, dizendo o formato novo, em
      // vez de uma por fase (que seria a mesma notícia repetida N vezes) e
      // sem cobrar "critério sem fase" (nada foi declarado, então toda
      // conferência daria falta e o retrato ficaria pior do que "atualize o
      // formato").
      const idsValidos = new Set(criteriosDaSpec.map((c) => c.id))
      const algumaFaseTemAtende = brutas.some((f) => f.atendeTexto !== null)
      if (idsValidos.size > 0) {
        if (!algumaFaseTemAtende) {
          faltas.push(
            'o PLAN não declara "atende" em nenhuma fase (G.28 §3 E5) — formato novo: cada fase precisa dizer quais critérios atende ("- atende: C1, C3"), ou "nada" só para fase de infraestrutura, dizendo o porquê na instrução'
          )
        } else {
          const atendidos = new Set<string>()
          for (const f of brutas) {
            if (f.atendeTexto === null) {
              faltas.push(
                `fase ${f.numero} sem \`atende\` — diga quais critérios ela atende ("- atende: C1, C3") ou "nada" (fase de infraestrutura, com o porquê na instrução)`
              )
              continue
            }
            for (const id of interpretarAtende(f.atendeTexto)) {
              if (!idsValidos.has(id)) {
                faltas.push(
                  `fase ${f.numero} declara "atende: ${id}", mas esse critério não existe na SPEC (critérios: ${[...idsValidos].join(', ') || '(nenhum)'})`
                )
              } else {
                atendidos.add(id)
              }
            }
          }
          for (const c of criteriosDaSpec) {
            if (!atendidos.has(c.id)) faltas.push(`${c.id} não é atendido por nenhuma fase`)
          }
        }
      }

      for (const f of brutas) {
        fases.push({
          nome: f.nome,
          instrucao: f.instrucao,
          teste: f.teste,
          depende: f.depende,
          atende: f.atendeTexto === null ? [] : interpretarAtende(f.atendeTexto)
        })
      }
    }
  }

  let testeFinal = ''
  if (!secaoTesteFinal || !secaoTesteFinal.corpo.trim()) {
    faltas.push('sem "## Teste final"')
  } else {
    testeFinal = secaoTesteFinal.corpo.trim()
    if (testeFinal.length < 10 || ehMarcadorDeIndefinicao(testeFinal)) {
      faltas.push(
        '"## Teste final" está com um marcador de indefinição ("a definir"/"a combinar"/"tbd"/"-") ou é curto demais'
      )
    }
  }

  let criteriosAceite = ''
  if (!secaoCriterios || !secaoCriterios.corpo.trim()) {
    faltas.push('sem "## Critérios de aceite"')
  } else {
    criteriosAceite = secaoCriterios.corpo.trim()
    if (criteriosAceite.length < 10 || ehMarcadorDeIndefinicao(criteriosAceite)) {
      faltas.push(
        '"## Critérios de aceite" está com um marcador de indefinição ("a definir"/"a combinar"/"tbd"/"-") ou é curto demais'
      )
    }
  }

  if (faltas.length > 0) return { ok: false, faltas }

  return {
    ok: true,
    spec: {
      titulo: titulo as string,
      objetivo: objetivo as string,
      corpo: corpoSpec,
      criterios: criteriosDaSpec,
      ...(ambiente ? { ambiente } : {}),
      ...(branch ? { branch } : {})
    },
    fases,
    testeFinal,
    criteriosAceite
  }
}
