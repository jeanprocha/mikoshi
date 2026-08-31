import { createSdkMcpServer, type tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'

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
        error: (iss: { code: string; path?: PropertyKey[]; keys?: string[] }) => {
          if (iss.code !== 'unrecognized_keys') return undefined
          const caminho = (iss.path ?? []).map(String).join('.')
          return mensagem(nomeFerramenta, aceitos, iss.keys ?? [], caminho)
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
      // não nome de parâmetro. Apertar seria mudar o contrato da ferramenta.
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
