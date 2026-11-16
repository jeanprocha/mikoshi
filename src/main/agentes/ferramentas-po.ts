/**
 * G.29 melhorias por agente, bloco 4 (docs/G29-MELHORIAS-POR-AGENTE.md §1 e §7, itens 14 a 17) — as travas da PO no `aprovar_spec`:
 * decisão sem estrutura (14), a seção "Experiência" (15), critérios na língua do usuário (17) e a leitura do `SPEC.md` que as sustenta.
 * O discovery sem código (16) mora em `leitura-da-po.ts`, que o envelope também usa.
 *
 * Por que a PO precisa de trava mecânica e não só de contrato: na primeira atividade real ("Arquivar tarefas", 27/10) ela decidiu
 * sozinha "arquivada vira um quarto estado da tarefa, para reaproveitar a guarda que já existe em `tarefas.js:160`" — estrutura de dados,
 * que é da Arquiteta — e escreveu critérios em linguagem de desenvolvedor ("código 1 e nada gravado"). O contrato já diz que decisão da
 * PO fala de comportamento; a ferramenta confere antes de acordar o Jean, que é onde a correção custa uma volta e não um cartão.
 *
 * Funções PURAS, sem importar o servidor: `arquiteta.ts` as chama de `aprovar_spec` e os testes as exercitam sozinhas.
 */
export { avaliarComandoDaPO, avaliarLeituraDaPO, MOTIVO_PO_NAO_LE_CODIGO, primeiroComandoQueLeCodigo, razaoDeRecusaDoCaminho } from './leitura-da-po'

/** A seção da SPEC onde a PO deixa o que é da Arquiteta decidir (o "como"). Opcional; vira `perguntasParaArquiteta` no spec.json. */
export const NOME_SECAO_PERGUNTAS_PARA_ARQUITETA = 'Perguntas para a Arquiteta'
/** A seção da SPEC com a experiência do usuário (fluxo, textos, o que muda em cada tela, cenários). Vira `experiencia` no spec.json. */
export const NOME_SECAO_EXPERIENCIA = 'Experiência'

/** Teto do texto da experiência guardado no `spec.json` (a SPEC.md tem o texto inteiro; o JSON leva o que o plano e a QA precisam ler). */
export const TETO_DA_EXPERIENCIA_NO_SPEC_JSON = 6000
export const TETO_DAS_PERGUNTAS_PARA_ARQUITETA = 12
export const TETO_DE_UMA_PERGUNTA_PARA_ARQUITETA = 400

const normalizar = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

const RE_SECAO_EXPERIENCIA = /\bexperiencia(?:\s+do\s+usuario)?\b/
const RE_SECAO_PERGUNTAS = /perguntas?\s+para\s+a\s+arquiteta/
const RE_SECAO_DECIDI_SOZINHA = /decidi\s+sozinha/

/**
 * O corpo da ÚLTIMA seção do `SPEC.md` cujo título bate com `nome` (já sem acento e em minúsculas): de qualquer nível de `#`, até o
 * próximo cabeçalho do mesmo nível ou acima. A última vale porque a revisão da SPEC (depois de uma devolução) é acrescentada no fim, e
 * porque `registrar_atividade` grava cada chamada como "## <seção> (<hora>)". `null` quando não há a seção.
 */
export function corpoDaSecaoDaSpec(specMd: string, nome: RegExp): string | null {
  const linhas = specMd.replace(/\r\n/g, '\n').split('\n')
  let achado: string | null = null
  for (let i = 0; i < linhas.length; i++) {
    const m = /^(#{1,6})\s+(.+?)\s*$/.exec(linhas[i]!)
    if (!m || !nome.test(normalizar(m[2]!))) continue
    const nivel = m[1]!.length
    let fim = linhas.length
    for (let j = i + 1; j < linhas.length; j++) {
      const h = /^(#{1,6})\s+\S/.exec(linhas[j]!)
      if (h && h[1]!.length <= nivel) {
        fim = j
        break
      }
    }
    achado = linhas.slice(i + 1, fim).join('\n').trim()
  }
  return achado
}

/** Os itens de uma seção: cada linha de lista (`-`, `*`, `1.`); sem lista, cada linha não vazia. */
export function itensDaSecao(corpo: string): string[] {
  const linhas = corpo.replace(/\r\n/g, '\n').split('\n')
  const deLista = linhas.map((l) => /^\s*(?:[-*•]|\d+[.)])\s+(.*\S)\s*$/.exec(l)?.[1]).filter((x): x is string => !!x)
  if (deLista.length) return deLista
  return linhas.map((l) => l.trim()).filter(Boolean)
}

export const perguntasParaArquitetaDaSpec = (specMd: string): string[] =>
  itensDaSecao(corpoDaSecaoDaSpec(specMd, RE_SECAO_PERGUNTAS) ?? '')
    .map((p) => p.slice(0, TETO_DE_UMA_PERGUNTA_PARA_ARQUITETA))
    .slice(0, TETO_DAS_PERGUNTAS_PARA_ARQUITETA)

export const decisoesDaSecaoDecidiSozinha = (specMd: string): string[] => itensDaSecao(corpoDaSecaoDaSpec(specMd, RE_SECAO_DECIDI_SOZINHA) ?? '')

/** O texto da seção "Experiência" quando ela existe, mesmo que nenhum critério a exija (vai para o `spec.json`). */
export const experienciaDaSpec = (specMd: string): string | null => corpoDaSecaoDaSpec(specMd, RE_SECAO_EXPERIENCIA)

// ---------------------------------------------------------------------------------------------------------------------
// Item 14 — a decisão da PO não fala de estrutura
// ---------------------------------------------------------------------------------------------------------------------

const EXTENSOES_DE_CODIGO = 'js|mjs|cjs|ts|tsx|jsx|php|py|rb|go|java|kt|cs|rs|sql|sh|json|ya?ml|vue'
const RE_ARQUIVO = new RegExp(`(?:^|[^\\w./-])((?:[\\w-]+/)*[\\w-]+(?:\\.[\\w-]+)*\\.(?:${EXTENSOES_DE_CODIGO}))(?![\\w-])`, 'i')
const RE_PASTA_DE_CODIGO = /(?:^|[\s"'`(])((?:src|bin|lib|tests?|scripts?|vendor|node_modules)\/[\w./-]*)/i
const RE_FUNCAO_VAZIA = /\b([A-Za-z_$][\w$]*)\(\)/
const RE_FUNCAO_CAMEL = /\b([a-z]+[A-Z][\w$]*)\(/
const RE_PASCAL = /\b([A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+)[.(]/
const RE_SNAKE = /\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b/
const RE_PALAVRA_DE_ESTRUTURA = /\b(estados?|campos?|colunas?|tabelas?|enum|schema)\b/i
const RE_PALAVRA_DE_ESTRUTURA_TODAS = new RegExp(RE_PALAVRA_DE_ESTRUTURA.source, 'gi')

/** A palavra sem plural simples e sem caixa, para comparar "campos" do pedido com "campo" da decisão. */
const raizDaPalavra = (p: string): string => p.toLowerCase().replace(/s$/, '')

/** O que, num texto de decisão ou de critério, é estrutura do sistema: arquivo, pasta de código, função/classe, `snake_case` e as palavras do modelo de dados. */
export function motivosDeEstrutura(texto: string, vocabularioDoPedido = ''): string[] {
  const motivos: string[] = []
  const acha = (re: RegExp, rotulo: (g: string) => string): void => {
    const m = re.exec(texto)
    if (m) motivos.push(rotulo(m[1] ?? m[0]))
  }
  acha(RE_ARQUIVO, (g) => `caminho de arquivo "${g}"`)
  acha(RE_PASTA_DE_CODIGO, (g) => `pasta de código "${g}"`)
  acha(RE_FUNCAO_VAZIA, (g) => `função "${g}()"`)
  acha(RE_FUNCAO_CAMEL, (g) => `função "${g}()"`)
  acha(RE_PASCAL, (g) => `classe ou função "${g}"`)
  acha(RE_SNAKE, (g) => `nome interno "${g}"`)
  // 16/11 (rodada 7 da REIN, achado 3): a palavra que o PRÓPRIO pedido usa como termo de produto ("o campo Observação") não é estrutura
  // vazada: sem esta exceção `decidiSozinha` foi barrada por "campo" numa atividade cujo assunto é um campo. Só estas palavras ganham a
  // exceção; arquivo, função, snake_case e a "tabela" que o pedido não citou seguem barrados.
  const doPedido = new Set((vocabularioDoPedido.match(RE_PALAVRA_DE_ESTRUTURA_TODAS) ?? []).map(raizDaPalavra))
  const palavra = (texto.match(RE_PALAVRA_DE_ESTRUTURA_TODAS) ?? []).find((g) => !doPedido.has(raizDaPalavra(g)))
  if (palavra) motivos.push(`a palavra "${palavra.toLowerCase()}"`)
  return motivos.slice(0, 4)
}

/**
 * Recusa reparadora das decisões que a PO tomou "sozinha": cada uma é decisão de PRODUTO (o que o usuário vê e faz). `null` quando todas
 * servem. "nada" por extenso é aceito (`ehNada` já tirou o resto). `rotulo` diz de qual lista veio, para a PO achar o que corrigir.
 */
export function problemaDeEstruturaNasDecisoes(decisoes: readonly string[], rotulo: (numero: number) => string = (n) => `decisão ${n}`, vocabularioDoPedido = ''): string | null {
  const linhas: string[] = []
  decisoes.forEach((d, i) => {
    const motivos = motivosDeEstrutura(d, vocabularioDoPedido)
    if (motivos.length) linhas.push(`${rotulo(i + 1)} fala de estrutura (${motivos.join('; ')}): a PO decide o que o usuário vê e faz; mova o como para a seção '${NOME_SECAO_PERGUNTAS_PARA_ARQUITETA}' da SPEC (registrar_atividade, secao "SPEC — ${NOME_SECAO_PERGUNTAS_PARA_ARQUITETA}") e deixe aqui o comportamento.`)
  })
  if (!linhas.length) return null
  return `${linhas.join('\n')}\nNada foi enviado ao Jean. Ex.: em vez de "arquivada vira um quarto estado da tarefa", "tarefa arquivada não pode ser concluída nem editada" — e a pergunta "arquivada é um estado novo ou um marcador?" vai para a Arquiteta.`
}

// ---------------------------------------------------------------------------------------------------------------------
// Item 15 — a seção "Experiência"
// ---------------------------------------------------------------------------------------------------------------------

export const MOLDE_DA_EXPERIENCIA =
  '## Experiência\n' +
  'Fluxo: 1. A pessoa abre a lista de tarefas. 2. Clica em "Arquivar" na tarefa. 3. A tarefa some da lista e aparece a mensagem "Tarefa arquivada".\n' +
  'O que ela lê: botão "Arquivar"; mensagem "Tarefa arquivada"; lista de arquivadas vazia: "Nenhuma tarefa arquivada".\n' +
  'O que muda em cada tela: Lista de tarefas — ganha o botão "Arquivar" e o filtro "Arquivadas"; as arquivadas saem da lista principal.\n' +
  'Cenários: C1: quando Maria arquiva uma tarefa, então ela some da lista e aparece "Tarefa arquivada". C2: quando …, então …'

/**
 * A PO escreveu a experiência do usuário? Exigido quando algum critério se prova por `tela` ou `api` (é o que a QA prova e o que o Jean
 * reconhece no gate). Confere a PRESENÇA de cada parte, não a qualidade: seção, fluxo numerado (2 passos ou mais), ao menos um texto entre
 * aspas, uma palavra sobre o que muda, e um cenário "quando … então …" por critério de tela/API. Devolve a recusa dizendo o que falta, ou
 * o texto da seção (que vai para `spec.json`).
 */
export function avaliarExperiencia(specMd: string, idsDeTelaOuApi: readonly string[]): { ok: true; texto: string } | { ok: false; mensagem: string } {
  const corpo = corpoDaSecaoDaSpec(specMd, RE_SECAO_EXPERIENCIA)
  const ids = idsDeTelaOuApi.join(', ')
  const molde = `\n\nNeste molde (a seção cabe em uma chamada de registrar_atividade com secao "SPEC — ${NOME_SECAO_EXPERIENCIA}", até 2.000 caracteres):\n${MOLDE_DA_EXPERIENCIA}`
  if (corpo === null || !corpo.trim()) {
    return { ok: false, mensagem: `${ids} se prova por tela ou API, então a SPEC precisa da seção "## ${NOME_SECAO_EXPERIENCIA}" (ou "## Experiência do usuário"): o que a pessoa faz e vê, passo a passo — é o que a QA prova e o que o Jean reconhece no gate. A SPEC.md não tem essa seção.${molde}\nNada foi enviado ao Jean.` }
  }
  const falta: string[] = []
  const passos = corpo.split('\n').filter((l) => /^\s*(?:[-*•]\s*)?\d+[.)]\s+\S/.test(l)).length
  const passosEmLinha = (corpo.match(/(?:^|[\s:])\d+[.)]\s+\S/g) ?? []).length
  if (Math.max(passos, passosEmLinha) < 2) falta.push('o fluxo passo a passo (ao menos dois passos numerados: "1. … 2. …")')
  if (!/["“”«][^"“”»\n]{2,}["“”»]/.test(corpo)) falta.push('os textos que a pessoa lê, entre aspas (rótulos, mensagens, estados vazios)')
  if (!/\bmuda(?:m|rá|ram)?\b|\bmudan[cç]as?\b|\bganha\b|\bpassa a\b/i.test(corpo)) falta.push('o que muda em cada tela ("Tela X — muda …")')
  const linhas = corpo.split('\n')
  const semCenario = idsDeTelaOuApi.filter((id) => {
    const re = new RegExp(`\\b${id}\\b`, 'i')
    const idx = linhas.findIndex((l) => re.test(l))
    if (idx < 0) return true
    const janela = `${linhas[idx]} ${linhas[idx + 1] ?? ''}`
    return !(/\bquando\b/i.test(janela) && /\bent[aã]o\b/i.test(janela))
  })
  if (semCenario.length) falta.push(`um cenário "quando … então …" para ${semCenario.join(', ')} (uma linha por critério, começando pelo identificador)`)
  if (falta.length) return { ok: false, mensagem: `A seção "${NOME_SECAO_EXPERIENCIA}" da SPEC está incompleta. Falta: ${falta.join('; ')}.${molde}\nNada foi enviado ao Jean.` }
  return { ok: true, texto: corpo.slice(0, TETO_DA_EXPERIENCIA_NO_SPEC_JSON) }
}

// ---------------------------------------------------------------------------------------------------------------------
// Item 17 — critérios na língua do usuário (aviso, não recusa)
// ---------------------------------------------------------------------------------------------------------------------

/** O que num critério é detalhe técnico: código de saída, exit, status HTTP, nome de arquivo ou de função. */
export function detalhesTecnicosDoCriterio(texto: string): string[] {
  const achados: string[] = []
  if (/c[oó]digo\s+(?:de\s+sa[ií]da\s+)?(?:d[eo]\s+)?\d+/i.test(texto)) achados.push('código de saída')
  if (/\bexit(?:\s*code|\s*\d)?\b/i.test(texto)) achados.push('"exit"')
  if (/\bstatus\s*(?:http\s*)?[1-5]\d\d\b|\bhttp\s*[1-5]\d\d\b/i.test(texto)) achados.push('status HTTP')
  const arquivo = RE_ARQUIVO.exec(texto)
  if (arquivo) achados.push(`arquivo "${arquivo[1]}"`)
  const funcao = RE_FUNCAO_VAZIA.exec(texto) ?? RE_FUNCAO_CAMEL.exec(texto)
  if (funcao) achados.push(`função "${funcao[1]}()"`)
  return achados
}

/** Um aviso por critério que fala a língua do desenvolvedor; lista vazia = todos falam a do usuário. */
export function avisosDeCriteriosTecnicos(criterios: ReadonlyArray<{ id: string; texto: string }>): string[] {
  const avisos: string[] = []
  for (const c of criterios) {
    const d = detalhesTecnicosDoCriterio(c.texto)
    if (d.length) avisos.push(`${c.id} cita ${d.join(', ')}`)
  }
  return avisos
}

/**
 * 11/11 (7.3 da REIN): o C12 era "editar e salvar, Novo endereço e trocar o endereço da OS continuam funcionando", com prova pela tela.
 * A QA nunca chegou nele em 4 rodadas (o teto de provas acabava antes) e o Jean provou a olho — e esses fluxos já tinham teste
 * automático. Regra do Jean: regressão é da suíte. Critério que diz que o que JÁ EXISTIA continua funcionando se prova por `codigo`
 * (a suíte inteira roda no review e no fechamento); a QA prova o que a atividade muda.
 */
const RE_REGRESSAO = /\bcontinua(?:m)?\s+(?:a\s+)?(?:funciona(?:ndo|r)|passa(?:ndo|r)|igua(?:l|is)|como antes|salvando|abrindo|mostrando)|\bregress[ãa]o\b|\bo que j[áa] (?:existia|funcionava)\b|\bcomo (?:era|estava) antes\b|\bnada (?:mais )?quebra\b/i
export function criteriosDeRegressaoNaTela(criterios: ReadonlyArray<{ id: string; texto: string; provaPor?: string }>): string[] {
  return criterios.filter((c) => (c.provaPor === 'tela' || c.provaPor === 'api') && RE_REGRESSAO.test(c.texto)).map((c) => c.id)
}
export const textoDaRecusaDeRegressao = (ids: readonly string[]): string =>
  `${ids.join(', ')} ${ids.length > 1 ? 'são critérios' : 'é critério'} de regressão (o que já existia continua funcionando) com prova pela tela ou API. ` +
  'Regressão é da suíte (regra do Jean; na 7.3 da REIN a QA nunca chegou nesse critério em 4 rodadas e o Jean teve de provar a olho): ' +
  `marque ${ids.length > 1 ? 'esses critérios' : 'esse critério'} com provaPor "codigo" — a suíte inteira roda no review e no fechamento — e deixe a tela e a API para o que esta atividade MUDA. ` +
  'Se um fluxo antigo for tocado diretamente pela mudança, escreva-o como comportamento novo ("quando salvo o endereço depois de apagar outro, …"), não como "continua funcionando". Nada foi enviado ao Jean.'

export const textoDoAvisoDeCriterios = (avisos: readonly string[]): string =>
  avisos.length
    ? `\n\n⚠ Critério na língua do desenvolvedor (não recusei): ${avisos.join('; ')}. O critério diz o que a pessoa faz e vê ("quando o usuário faz X, ele vê Y"); detalhe técnico (código de saída, o que foi gravado, arquivo, função) vai para o plano da Arquiteta como PROVA, não para o critério. Se mudar os critérios, o ok do Jean cai e o gate se repete — só reescreva se o Jean não puder reconhecer o critério na tela.`
    : ''

// ---------------------------------------------------------------------------------------------------------------------
// PENDENCIAS-V2 H (rodada 0 da REIN, 28/10): a PO estourou o teto de 2.000 da SPEC três vezes reescrevendo a SPEC INTEIRA a cada
// recusa. `registrar_atividade` passa a aceitar regravar UMA seção da SPEC por vez — `secao: "SPEC — Escopo"` — com teto por seção;
// o SPEC.md acumula e a última versão da seção vale (o gate lê o disco). O que mora aqui é a régua: qual seção o nome da `secao`
// nomeia, e a frase que a recusa de tamanho sugere.
// ---------------------------------------------------------------------------------------------------------------------

/** As seções da SPEC que podem ser regravadas uma a uma (o nome canônico e o que o nome da `secao` pode trazer). */
export const SECOES_DA_SPEC = ['objetivo', 'escopo', 'decisoes', 'criterios', 'experiencia', 'perguntas'] as const
export type SecaoDaSpec = (typeof SECOES_DA_SPEC)[number]

const RE_SECAO_DA_SPEC: ReadonlyArray<[SecaoDaSpec, RegExp]> = [
  ['objetivo', /\bobjetivo\b/],
  ['escopo', /\bescopo\b|\bdentro\b|\bfora\b/],
  ['decisoes', /\bdecis(?:ao|oes)\b|\bdecidi\s+sozinha\b/],
  ['criterios', /\bcriterios?\b|\bcomo\s+saber\b/],
  ['experiencia', /\bexperiencia\b/],
  ['perguntas', /\bperguntas?\b/]
]

/**
 * Qual seção da SPEC a `secao` de `registrar_atividade` nomeia ("SPEC — Escopo" → `escopo`; "SPEC — Como saber que ficou certo" →
 * `criterios`), ou `null` quando é a SPEC inteira ("SPEC", "SPEC revisada") ou outra coisa. Só vale com "spec" no nome: é a mesma
 * régua de `ehSecaoSpec` que manda o texto para o SPEC.md.
 */
export function secaoDaSpecNomeada(secao: string): SecaoDaSpec | null {
  const s = normalizar(secao)
  if (!/\bspec\b/.test(s)) return null
  const depois = s.replace(/^.*?\bspec\b/, '')
  if (!/[a-z]/.test(depois)) return null
  for (const [nome, re] of RE_SECAO_DA_SPEC) if (re.test(depois)) return nome
  return null
}

/** A sugestão que toda recusa de tamanho da SPEC traz (H): regravar só a seção que mudou, em vez da SPEC inteira. */
export const SUGESTAO_DE_REGRAVAR_UMA_SECAO = `Ou regrave SÓ a seção que mudou: secao "SPEC — <seção>" (${SECOES_DA_SPEC.join(' | ')}) com o texto dessa seção apenas — o teto vale por seção, o SPEC.md acumula e a última versão de cada seção é a que vale; não reenvie o resto.`
