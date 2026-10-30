import { createSdkMcpServer, type tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { TETOS_DOS_AGENTES } from './agentes/descricoes'

/**
 * Campo que o modelo inventou vira ERRO, nunca sumiço silencioso.
 *
 * Por que esta camada existe: na atividade de 2026-08-31 a arquiteta chamou
 * `executar_fase` QUATRO vezes passando `instrucao_adicional` — o campo do
 * schema chama `instrucao`. O `tool()` do SDK entrega o shape cru ao
 * `registerTool`, que monta um `z.object(shape)`; e `z.object` **descarta**
 * chave desconhecida em silêncio. O executor recebeu as quatro vezes a mesma
 * instrução original e devolveu a mesma coisa; a arquiteta, vendo quatro
 * respostas idênticas, concluiu que "o executor está com viés de recusa".
 * Ela não estava enganada sobre o executor: estava enganada sobre o que ela
 * mesma tinha pedido.
 *
 * Isso é pior do que caro. O método inteiro se apoia em julgar evidência
 * (docs/G7.6-ATIVIDADES.md) — e a evidência de uma chamada que não aconteceu
 * como foi escrita é evidência falsa. Um parâmetro sumindo sem aviso faz a
 * arquiteta diagnosticar errado a realidade, e o diagnóstico errado é o único
 * defeito que ela não tem como perceber sozinha.
 *
 * O conserto tem duas metades:
 *
 * 1. O JSON Schema que o modelo enxerga passa a ter `additionalProperties:
 *    false` — o aviso chega antes do erro.
 * 2. Se ainda assim vier campo estranho, a chamada é RECUSADA com uma
 *    mensagem que diz o que veio errado E o que era aceito, para o modelo se
 *    corrigir na hora em vez de repetir. "Parâmetro inválido" não serviria:
 *    foi exatamente a ausência do nome do campo que custou as quatro fases.
 *
 * Mora num lugar só de propósito: `ferramentas.ts` e `arquiteta.ts` trocam
 * `createSdkMcpServer` por `criarServidorEstrito` e nada mais muda — as
 * ferramentas seguem declaradas com o `tool()` de sempre.
 */

/** O shape cru que o `tool()` do SDK recebe (nome do campo → schema zod). */
type Shape = Parameters<typeof tool>[2]
type Definicao = ReturnType<typeof tool>
type Config = Parameters<typeof createSdkMcpServer>[0]

/**
 * A mensagem que a arquiteta precisava ter lido em 2026-08-31, no lugar do
 * silêncio: o campo que veio errado, os que existem, e onde — o `onde` cobre
 * os objetos aninhados de `definir_fases`/`acrescentar_fase`, onde o caminho
 * é `fases.0`.
 */
function mensagem(
  nomeFerramenta: string,
  aceitos: string[],
  recebidos: string[],
  onde: string
): string {
  const lista = (xs: string[]): string => xs.map((x) => `\`${x}\``).join(', ')
  const lugar = onde ? ` em \`${onde}\`` : ''
  return (
    `Campo desconhecido em ${nomeFerramenta}${lugar}: você passou ${lista(recebidos)}. ` +
    `Os campos aceitos aqui são ${lista(aceitos)}. ` +
    'NADA foi executado — confira o nome do campo e chame de novo. ' +
    'Se o que você queria dizer não cabe em nenhum deles, diga isso em vez de inventar um campo.'
  )
}

/** O que o `zod` v4 entrega ao `error` de um schema ou de um check dele. */
interface Issue {
  code?: string
  path?: PropertyKey[]
  origin?: string
  maximum?: number | bigint
  minimum?: number | bigint
  input?: unknown
  expected?: string
  values?: unknown[]
}

/**
 * G.25 §15 item 6 (rodada 4i, decisão do Jean): o teto de `fraseParaOJean`
 * subiu de 240 para 300 — a frase falada em PT-BR com o nome da atividade
 * passa de 240 com facilidade (três recusas na reexecução do §15, de 242 e
 * 270×2 caracteres). Constante única, exportada daqui e importada por
 * `arquiteta.ts` (`problemaFraseParaOJean`), para os dois arquivos nunca
 * divergirem no número.
 */
// 300 → 400 em 28/10 (PENDENCIAS-V3 2.2): em duas atividades reais da REIN a frase veio com 333, 416 e 482 — cada recusa é uma
// volta inteira de Opus regerando o pedido. Acima de 400 ainda é texto demais para ser falado.
// PENDENCIAS-V3 1.36 (BK): o número mora em `TETOS_DOS_AGENTES`, que o prompt de cada papel também lê (`linhaDosTetosDeTexto`).
export const LIMITE_FRASE_PARA_O_JEAN: number = TETOS_DOS_AGENTES.fraseParaOJean

/**
 * G.25 §10 item 1 (rodada 4d, 2026-09-14): `fraseParaOJean` acima de 240
 * caracteres foi recusada duas vezes pelo `@modelcontextprotocol/sdk` com o
 * JSON cru do zod (`too_big`, sem dizer o que fazer) — a recusa reparadora
 * cobria só `unrecognized_keys`. Mensagem reparadora para os quatro códigos
 * que sobravam: diz o campo, o tamanho atual e o limite (ou o tipo/valores
 * esperados), e sempre fecha com "chame de novo com os outros iguais" — o
 * mesmo padrão de `mensagem()` acima, para o modelo corrigir SÓ o campo que
 * errou em vez de reescrever a chamada inteira.
 */
function mensagemCampo(iss: Issue): string | undefined {
  const campo = (iss.path ?? []).map(String).join('.') || '(raiz)'
  // "caracteres"/"itens" só fazem sentido para texto, array, set — um número
  // não tem "quantidade", ele É o valor. `descreverQuantidade` cobre os dois
  // jeitos com a mesma função de mensagem.
  const contavel = iss.origin === 'string' || iss.origin === 'array' || iss.origin === 'set'
  const unidade = iss.origin === 'string' ? 'caracteres' : 'itens'
  const descreverQuantidade = (): string =>
    contavel
      ? `com ${iss.origin === 'string' ? String(iss.input ?? '').length : String(iss.input ?? '?')} ${unidade}`
      : `com o valor ${String(iss.input ?? '?')}`
  switch (iss.code) {
    case 'too_big':
      return (
        `Campo \`${campo}\` ${descreverQuantidade()}; o limite é ${iss.maximum}` +
        ' — encurte só esse campo e chame de novo com os outros iguais.'
      )
    case 'too_small':
      return (
        `Campo \`${campo}\` ${descreverQuantidade()}; o mínimo é ${iss.minimum}` +
        ' — complete esse campo e chame de novo com os outros iguais.'
      )
    case 'invalid_type':
      return (
        `Campo \`${campo}\`: esperava ${iss.expected}, veio ${typeof iss.input}` +
        ' — confira o valor e chame de novo com os outros campos iguais.'
      )
    case 'invalid_value': {
      const aceitos = (iss.values ?? []).map((v) => `\`${String(v)}\``).join(', ')
      return (
        `Campo \`${campo}\`: valor não aceito. Use um destes: ${aceitos}` +
        ' — e chame de novo com os outros campos iguais.'
      )
    }
    default:
      return undefined
  }
}

/**
 * Planta `mensagemCampo` em cada check de tamanho (`.max()`/`.min()`) do
 * `def` recebido — é ali, no check, e não no schema que o contém, que o zod
 * guarda o `inst` de um `too_big`/`too_small` (medido em 2026-09-14: o
 * `finalizeIssue` do zod lê `iss.inst._zod.def.error`, e `inst` de um check é
 * o CHECK, não o campo). Mutar em vez de clonar é seguro aqui: cada
 * `.max()`/`.min()` no schema de uma ferramenta já é uma instância própria, e
 * `finalizeIssue` só lê `def.error` na hora de finalizar a issue — não há
 * caminho rápido pré-compilado que essa mutação invalide (diferente do
 * `catchall` do `z.object`, comentado em `apertar()` abaixo).
 */
function aplicarChecksDeLimite(def: Record<string, unknown>): void {
  const checks = (def.checks ?? []) as Array<{ _zod?: { def?: Record<string, unknown> } }>
  for (const chk of checks) {
    const alvo = chk._zod?.def
    if (alvo && !alvo.error) alvo.error = mensagemCampo
  }
}

/** Acesso ao miolo do zod v4, onde moram `shape`, `element` e `catchall`. */
function definicao(schema: unknown): Record<string, unknown> | undefined {
  const def = (schema as { _zod?: { def?: unknown } })?._zod?.def
  return def as Record<string, unknown> | undefined
}

/**
 * Clona um schema com o `def` ajustado, levando junto a descrição.
 *
 * Sempre clone, nunca mutação do `def` em cima do original: o `z.object`
 * pré-compila na construção o caminho rápido de "não tem catchall", então
 * plantar um catchall no `def` depois não tem efeito nenhum na validação — e
 * a geração do JSON Schema também sai errada (perde `minItems` e o
 * `additionalProperties` dos aninhados). Os dois testados antes de escolher.
 */
function clonarComMeta(schema: unknown, novoDef: object): unknown {
  const copia = (schema as { clone: (d: object) => unknown }).clone(novoDef)
  const meta = z.globalRegistry.get(schema as never)
  if (meta) z.globalRegistry.add(copia as never, meta)
  // Copiar o meta do registro NÃO basta: medido em 2026-08-31, o `fases` de
  // `definir_fases` chegava ao modelo sem a própria descrição depois do
  // aperto — e `fases` é o plano, o campo onde a descrição mais importa.
  // Reaplicar por `.describe()` (API pública) é o que de fato sobrevive até o
  // JSON Schema publicado. A verificação está em `checa-publicado.mjs`:
  // compare sempre contra o SDK cru, não contra a expectativa.
  const desc = (schema as { description?: string }).description
  if (desc && !(copia as { description?: string }).description) {
    return (copia as { describe: (d: string) => unknown }).describe(desc)
  }
  return copia
}

/**
 * Aperta um schema recursivamente, devolvendo a MESMA instância quando nada
 * mudou lá dentro.
 *
 * Preservar a instância não é economia: o `createSdkMcpServer` copia a
 * descrição de cada campo do topo para o registro dele indexada pela
 * INSTÂNCIA, então trocar um campo por um clone apagaria a descrição dele do
 * JSON Schema que chega ao modelo. Como só objeto (e quem o contém) precisa
 * ser reconstruído, na prática só os `fases[]` de `definir_fases` e
 * `acrescentar_fase` mudam de instância — e nenhum dos dois tem `.describe()`
 * no array.
 */
function apertar(schema: unknown, nomeFerramenta: string): unknown {
  const def = definicao(schema)
  if (!def) return schema

  // Vale para todo tipo (objeto, array, string, number, …): planta a
  // mensagem reparadora em cada `.max()`/`.min()` deste nó antes de decidir o
  // que fazer com o tipo em si.
  aplicarChecksDeLimite(def)

  switch (def.type) {
    case 'object': {
      const shape = { ...((def.shape ?? {}) as Record<string, unknown>) }
      const aceitos = Object.keys(shape)
      for (const [chave, valor] of Object.entries(shape)) {
        shape[chave] = apertar(valor, nomeFerramenta)
      }
      // `catchall: never` é o que o `z.strictObject` faz por dentro; aqui vai
      // pelo clone para não perder checks/refinements que o objeto já tenha.
      return clonarComMeta(schema, {
        ...def,
        shape,
        catchall: z.never(),
        error: (iss: Issue & { keys?: string[] }) => {
          if (iss.code === 'unrecognized_keys') {
            const caminho = (iss.path ?? []).map(String).join('.')
            return mensagem(nomeFerramenta, aceitos, iss.keys ?? [], caminho)
          }
          // G.25 §10 item 1: invalid_type no próprio objeto (raro; o comum é
          // o campo dentro dele, coberto no `default` abaixo e em
          // `aplicarChecksDeLimite`).
          return mensagemCampo(iss)
        }
      })
    }
    // Envelopes (array/optional/…) trocam o CONTEÚDO no lugar, sem clonar o
    // envelope. Clonar aqui parecia inofensivo e não é: medido em 2026-08-31
    // contra o SDK cru, o `fases` de `definir_fases` chegava ao modelo **sem a
    // própria descrição** — e `fases` é o plano, o campo onde ela mais importa.
    // A ponte de descrição do `createSdkMcpServer` é indexada pela INSTÂNCIA do
    // campo de topo e foi montada antes daqui, então qualquer troca de
    // instância no topo apaga a descrição; `.describe()` no clone não recupera,
    // porque o registro que o SDK lê é o dele, não o nosso (testado).
    //
    // Mutar o envelope é seguro justamente onde clonar o objeto não era: o que
    // pré-compila o caminho rápido na construção é o `z.object` (por isso ELE é
    // clonado, logo acima), não o array nem o optional, que resolvem o conteúdo
    // na hora de validar.
    //
    // O preço, medido e aceito: o JSON Schema publicado deixa de DECLARAR
    // `additionalProperties: false` dentro do array (o SDK converteu o envelope
    // antes da troca). A validação continua recusando campo estranho ali com a
    // mensagem certa — só não fica anunciada. Entre anunciar a restrição e
    // escondendo a instrução, ou instruir e recusar quando errar, a segunda é
    // melhor: a descrição é o que faz ela acertar de primeira.
    case 'array': {
      const novo = apertar(def.element, nomeFerramenta)
      if (novo !== def.element) def.element = novo
      return schema
    }
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'nonoptional':
    case 'readonly': {
      const novo = apertar(def.innerType, nomeFerramenta)
      if (novo !== def.innerType) def.innerType = novo
      return schema
    }
    case 'union': {
      const opcoes = def.options as unknown[]
      const novas = opcoes.map((o) => apertar(o, nomeFerramenta))
      return novas.every((n, i) => n === opcoes[i])
        ? schema
        : clonarComMeta(schema, { ...def, options: novas })
    }
    default:
      // `record`, `map`, `any`… são abertos por natureza: ali a chave é DADO,
      // não nome de parâmetro. Apertar seria mudar o contrato da ferramenta —
      // mas isso é sobre ACEITAR campo, não sobre a mensagem quando o TIPO já
      // declarado (string, number, enum, boolean, literal…) falha. G.25 §10
      // item 1: aqui é o nó folha — `too_big`/`too_small` já saíram cobertos
      // por `aplicarChecksDeLimite` acima; falta `invalid_type` (campo do
      // tipo errado) e `invalid_value` (fora do enum). Só planta se ainda não
      // tem `error` próprio, para não pisar num `.refine()`/`.check()` que a
      // ferramenta já declarou.
      if (!def.error) def.error = mensagemCampo
      return schema
  }
}

/**
 * Igual ao `createSdkMcpServer` do SDK, com uma diferença: as ferramentas
 * recusam campo desconhecido em vez de descartá-lo.
 *
 * A ordem aqui é o detalhe que faz funcionar. O servidor é criado primeiro
 * com o shape CRU, porque é durante a criação que o SDK copia a descrição de
 * cada campo para o registro que ele usa ao gerar o JSON Schema (o zod dele é
 * uma cópia própria, e não enxerga o `.describe()` do nosso). Só depois o
 * schema de validação é trocado pelo apertado — que reaproveita as mesmas
 * instâncias de campo e, por isso, mantém as descrições intactas.
 */
export function criarServidorEstrito(config: Config): ReturnType<typeof createSdkMcpServer> {
  const servidor = createSdkMcpServer(config)
  const registradas = (
    servidor.instance as unknown as {
      _registeredTools?: Record<string, { inputSchema?: unknown }>
    }
  )._registeredTools

  for (const def of (config.tools ?? []) as Definicao[]) {
    const registrada = registradas?.[def.name]
    if (!registrada) {
      // Falha ALTA de propósito: este arquivo existe para acabar com o
      // silêncio. Se uma versão nova do SDK mudar onde as ferramentas ficam
      // registradas, é melhor o app não subir do que subir com a validação
      // frouxa de novo — ninguém perceberia até custar outra atividade.
      throw new Error(
        `criarServidorEstrito: não achei a ferramenta "${def.name}" registrada no servidor MCP ` +
          '(o SDK mudou por dentro?). Sem isso a validação de campo desconhecido não estaria ligada.'
      )
    }
    registrada.inputSchema = apertar(z.object(def.inputSchema as Shape), def.name)
  }

  return servidor
}
