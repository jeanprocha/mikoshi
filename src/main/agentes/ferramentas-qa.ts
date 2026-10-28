/**
 * G.29 (docs/PLANO-G29.md §4.5) — as ferramentas da QA: `entregar_veredito_qa` e `chamar_api` e, desde o bloco 4/5 das melhorias por agente
 * (docs/G29-MELHORIAS-POR-AGENTE.md §7, itens 16 e 20), `ver_tela` (foto e texto de uma URL, sem roteiro: a QA explora e a PO olha o produto) e
 * `dados_de_teste` (criar e limpar a massa de teste no ambiente de teste da ficha).
 *
 * A QA prova os critérios da SPEC PELA INTERFACE (tela ou API), sem ler código, e diz critério por critério se passou, com a
 * prova. Estas duas ferramentas são o que ela tem de novo: `testar_na_tela` já existia (25/10) e `subir_preview` também.
 *
 * Duas decisões que moram aqui:
 *  - "Passou" sem prova EXISTENTE é recusado. O esquema de `qa.json` (estado.ts) exige o campo `prova`; aqui se confere que o
 *    caminho dito existe DENTRO da pasta da atividade — senão "passou" com uma pasta inventada passaria, e a QA que escreve
 *    "ok por omissão" é exatamente o defeito que o desenho do agente existe para impedir.
 *  - `chamar_api` nunca sai da lista de hosts da ficha e nunca devolve nem grava um segredo: a máscara é a do navegador
 *    (`navegador.ts`), a mesma função, para as duas provas (tela e API) nunca discordarem sobre o que é segredo.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { isAbsolute, join, relative, resolve } from 'path'
import { z } from 'zod'
import { LIMITE_DE_RODADAS_DA_QA } from '../atividades'
import {
  executarNaTela,
  hostDe,
  hostPermitido,
  lerConfigNavegador,
  lerSegredosEnv,
  mascararObjeto,
  mascararTexto,
  mascararUrl,
  type ConfigNavegador,
  type RespostaDaTela
} from '../navegador'
import { pastaIA } from '../pastaIA'
import {
  acrescentarAchado,
  escreverQa,
  lerSpec,
  NIVEIS_DE_ACHADO,
  RESULTADOS_DO_CRITERIO
} from './estado'
import { TETOS_DOS_AGENTES } from './descricoes'
import type { ContextoDeAgentes, Resposta } from './ferramentas-techlead'

const recusa = (texto: string): Resposta => ({ ok: false, texto })
const sucesso = (texto: string): Resposta => ({ ok: true, texto })

// ---------------------------------------------------------------------------------------------------------------------
// entregar_veredito_qa
// ---------------------------------------------------------------------------------------------------------------------

export const ESQUEMA_ENTREGAR_VEREDITO_QA = {
  veredito: z
    .enum(['aprovado', 'reprovado'])
    .describe(
      'aprovado só se NENHUM critério falhou (a QA não aprova parcialmente); reprovado exige ao menos um "falhou".'
    ),
  criterios: z
    .array(
      z.object({
        id: z.string().describe('O critério da SPEC (C1, C2…), na ordem dela.'),
        resultado: z
          .enum(RESULTADOS_DO_CRITERIO)
          .describe(
            'passou (com prova) | falhou (com oQueVi e esperava) | nao-testavel-aqui (com porque).'
          ),
        prova: z
          .string()
          .optional()
          .describe(
            'A pasta ou o arquivo em provas/ que prova o resultado (ex.: "provas/tela-20261027-101500", "provas/qa/1"), relativo à pasta da atividade. Obrigatório em "passou".'
          ),
        como: z
          .string()
          .optional()
          .describe('O que você fez, em uma frase: os passos ou a chamada.'),
        oQueVi: z
          .string()
          .optional()
          .describe('Só em "falhou": o que apareceu na tela ou na resposta.'),
        esperava: z
          .string()
          .optional()
          .describe('Só em "falhou": o que o critério da SPEC manda aparecer.'),
        porque: z
          .string()
          .optional()
          .describe(
            'Só em "nao-testavel-aqui": por que a interface não prova isto (login que não entra, CAPTCHA, host fora da ficha, só por código…).'
          )
      })
    )
    .min(1)
    .describe(
      'Um item por critério da SPEC, na ordem dela. Todo critério com provaPor tela ou api precisa estar aqui.'
    ),
  notas: z
    .array(
      z.object({
        nivel: z
          .enum(NIVEIS_DE_ACHADO)
          .describe(
            'bloqueia | corrige | endurece | nit — nota NUNCA reprova: o que reprova é critério.'
          ),
        oQue: z.string().describe('O que apareceu fora dos critérios.'),
        onde: z
          .string()
          .optional()
          .describe('Onde (tela, rota, arquivo:linha quando a tela o mostra).'),
        prova: z.string().optional().describe('A pasta em provas/ que mostra.')
      })
    )
    .optional()
    .describe('O que você achou FORA dos critérios. Vai para a fila de achados, com origem qa.')
}

type EntradaDoVeredito = {
  veredito: 'aprovado' | 'reprovado'
  criterios: Array<{
    id: string
    resultado: (typeof RESULTADOS_DO_CRITERIO)[number]
    prova?: string
    como?: string
    oQueVi?: string
    esperava?: string
    porque?: string
  }>
  notas?: Array<{
    nivel: (typeof NIVEIS_DE_ACHADO)[number]
    oQue: string
    onde?: string
    prova?: string
  }>
}

/** O caminho dito em `prova` precisa existir DENTRO da pasta da atividade — nada de `..` nem de caminho absoluto fora dela. */
function provaExiste(pastaDaAtividade: string, prova: string): boolean {
  const alvo = resolve(pastaDaAtividade, prova.trim().replace(/[\\/]+$/, ''))
  const rel = relative(resolve(pastaDaAtividade), alvo)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return false
  return existsSync(alvo)
}

/**
 * Item 5: de que ferramenta é a prova? `provas/tela-<hora>` é de `testar_na_tela`; `provas/qa/<n>` é de `chamar_api` quando tem
 * `requisicao.json`, e de `ver_tela` quando tem `texto.txt`/`tela.png`/`origem.json`. `null` quando não dá para dizer (pasta que
 * não é de nenhuma das duas, arquivo solto): aí ninguém é recusado — a plataforma só recusa o que mede.
 */
export function tipoDaProva(pastaDaAtividade: string, prova: string): 'tela' | 'api' | null {
  const rel = prova.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
  if (/^provas\/tela-[\w-]+(\/.*)?$/.test(rel)) return 'tela'
  const pasta = resolve(pastaDaAtividade, rel)
  const dentro = (nome: string): boolean => existsSync(join(pasta, nome))
  if (dentro('requisicao.json') || dentro('resposta.json')) return 'api'
  if (dentro('texto.txt') || dentro('tela.png') || dentro('origem.json')) return 'tela'
  return null
}

/**
 * Item 5: as linhas do `estado_da_atividade` na perna da QA — cada critério com o `provaPor`, o `comoProvar` da(s) fase(s) que o atende(m)
 * e a rota/login que o `comoProvar` traz, para ela não procurar a tela (REIN 27/10: 9 provas de tela para achar a rota de Configurações).
 * Critério `codigo`: "nao-testavel-aqui é o esperado". `''` sem spec.json.
 */
export function linhasDosCriteriosParaAQa(
  spec: { criterios: ReadonlyArray<{ id: string; texto: string; provaPor: string }> } | null,
  fases: ReadonlyArray<{ numero: number; atende?: readonly string[] | string; comoProvar?: string }>,
  logins: readonly string[] = []
): string {
  if (!spec?.criterios.length) return ''
  const linhas = spec.criterios.map((c) => {
    const id = c.id.toUpperCase()
    const dele = fases.filter((f) => (Array.isArray(f.atende) ? f.atende : typeof f.atende === 'string' ? f.atende.split(/[,;]/) : []).some((x) => x.trim().toUpperCase() === id))
    if (c.provaPor === 'codigo') return `- ${c.id} (código): ${c.texto} — nao-testavel-aqui é o esperado (o review final confere)`
    const comoProvar = dele.filter((f) => f.comoProvar?.trim()).map((f) => `fase ${f.numero}: "${f.comoProvar!.trim()}"`)
    const texto = comoProvar.join(' · ')
    const rota = /(^|[\s"'`(:])(\/[\w.~-][\w./~:?=&%-]*)|(https?:\/\/\S+)/i.exec(texto)
    const login = logins.find((l) => new RegExp(`(^|[^\\w-])${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w-]|$)`, 'i').test(texto))
    const pistas = [rota ? `rota: ${(rota[2] ?? rota[3] ?? '').replace(/[.,;:)]+$/, '')}` : '', login ? `login: ${login}` : logins.length === 1 ? `login: ${logins[0]}` : ''].filter(Boolean).join(' · ')
    return `- ${c.id} (${c.provaPor}): ${c.texto} — ${comoProvar.length ? `como provar: ${texto}${pistas ? ` (${pistas})` : ''}` : 'sem comoProvar no plano: diga isso no relato e não invente a rota'}`
  })
  return `Critérios a provar (provaPor do spec.json; a prova de cada um precisa ser do tipo dito — tela com testar_na_tela/ver_tela, api com chamar_api):\n${linhas.join('\n')}`
}

export function entregarVereditoQa(ctx: ContextoDeAgentes, args: EntradaDoVeredito): Resposta {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa')
  if (a.estado !== 'qa') {
    return recusa(
      `estado atual é "${a.estado}" — o veredito da QA só vale com a atividade em "qa" (entregar_para_qa abre a rodada).`
    )
  }
  const rodada = (a.qa?.rodada ?? 0) + 1
  const provados = args.criterios.filter((c) => c.resultado === 'passou').length
  const total = args.criterios.length

  // Terceira rodada: nada é gravado — o fim da linha da QA é o Jean, e quem fala com ele é a Arquiteta do fechamento.
  if (rodada > LIMITE_DE_RODADAS_DA_QA) {
    const r = ctx.atividades.registrarVereditoQa({
      veredito: args.veredito,
      criterios: args.criterios
    })
    return recusa(
      r.precisaDoJean
        ? `${r.mensagem} O veredito desta rodada NÃO foi gravado: a Arquiteta vai perguntar ao Jean (perguntar_ao_jean) o que fazer com o que ainda falha. Não rode a QA de novo.`
        : r.mensagem
    )
  }

  const spec = lerSpec(a.pasta)
  if (!spec.ok) return recusa(spec.erro)
  if (!spec.valor) {
    return recusa(
      'não existe spec.json nesta atividade — sem ele a QA não tem contra o que conferir (ele nasce em aprovar_spec). Diga isso no relato e não aprove: peça à Arquiteta que feche o ciclo.'
    )
  }

  // Prova que não existe não é prova. Conferida ANTES de gravar qualquer arquivo, com a lista do que faltou.
  const semProva = args.criterios.filter(
    (c) => c.resultado === 'passou' && c.prova && !provaExiste(a.pasta, c.prova)
  )
  if (semProva.length) {
    return recusa(
      `a prova de ${semProva.map((c) => `${c.id} ("${c.prova}")`).join(', ')} não existe na pasta da atividade — "passou" é com prova anexada: use a pasta que testar_na_tela (provas/tela-…) ou chamar_api (provas/qa/<n>) devolveu, relativa a ${a.pasta}. ` +
        'Se você não conseguiu provar, o resultado é nao-testavel-aqui, com o porquê.'
    )
  }
  // PENDENCIAS-V2 item 5 (REIN 27/10: a QA provou C3 chamando de C1, e o "não testável" descrevia o C2): a prova anexada precisa ser
  // do TIPO que o `provaPor` do critério pede — critério de tela com pasta de tela (testar_na_tela/ver_tela), de API com pasta de
  // chamar_api. Conferido ANTES de gravar, com a recusa que diz qual id trocou. Critério `codigo` com "passou" não é recusado (a
  // interface pode provar o que a SPEC achou que só o código provava): vai como aviso na resposta.
  const trocados = args.criterios
    .filter((c) => c.resultado === 'passou' && c.prova)
    .map((c) => ({ c, provaPor: spec.valor!.criterios.find((x) => x.id.toUpperCase() === c.id.trim().toUpperCase())?.provaPor, tipo: tipoDaProva(a.pasta, c.prova!) }))
    .filter(({ provaPor, tipo }) => tipo !== null && ((provaPor === 'tela' && tipo === 'api') || (provaPor === 'api' && tipo === 'tela')))
  if (trocados.length) {
    return recusa(
      trocados.map(({ c, provaPor, tipo }) => `${c.id} é ${provaPor}, mas a prova ("${c.prova}") é de ${tipo === 'api' ? 'API (chamar_api)' : 'tela (testar_na_tela/ver_tela)'}`).join('; ') +
        ': confira os ids — cada critério leva a prova do tipo que o spec.json diz (provaPor), na ordem da SPEC. Nada foi gravado.'
    )
  }
  const codigoProvado = args.criterios
    .filter((c) => c.resultado === 'passou' && spec.valor!.criterios.find((x) => x.id.toUpperCase() === c.id.trim().toUpperCase())?.provaPor === 'codigo')
    .map((c) => c.id)

  const em = new Date().toISOString()
  const notas = (args.notas ?? []).map((n) => ({
    nivel: n.nivel,
    oQue: n.oQue,
    onde: n.onde ?? '',
    ...(n.prova ? { prova: n.prova } : {})
  }))
  const gravado = escreverQa(
    a.pasta,
    { rodada, em, veredito: args.veredito, criterios: args.criterios, notas },
    spec.valor
  )
  if (!gravado.ok) return recusa(gravado.erro)

  // A transição de estado: aprovado → revisao; reprovado → uma fase de correção por critério (origem qa), de volta ao techlead.
  const r = ctx.atividades.registrarVereditoQa({
    veredito: gravado.valor.veredito,
    criterios: gravado.valor.criterios
  })
  if (!r.ok)
    return recusa(
      `o veredito foi gravado em qa.json, mas a atividade não mudou de estado: ${r.mensagem}`
    )

  // As notas fora dos critérios entram na fila de achados (origem qa); o review final e a triagem as leem de lá.
  const ids = notas
    .map((n) =>
      acrescentarAchado(a.pasta, {
        origem: 'qa',
        fase: null,
        nivel: n.nivel,
        oQue: n.oQue,
        onde: n.onde
      })
    )
    .filter((x) => x.ok)
    .map((x) => (x.ok ? x.valor.id : ''))

  ctx.emitir({ event: 'qa-veredito', veredito: gravado.valor.veredito, provados, total, rodada })
  return sucesso(
    `${r.mensagem}\n\nGravado: qa.json e QA.md (${provados} de ${total} critérios provados). ${ids.length ? `Notas na fila de achados: ${ids.join(', ')}. ` : ''}` +
      (codigoProvado.length ? `(${codigoProvado.join(', ')} é critério de código — "nao-testavel-aqui" era o esperado; o "passou" pela interface foi aceito e o review final confere o código.) ` : '') +
      (args.veredito === 'aprovado'
        ? 'A bola passou para o fechamento — a sessão agora é de outro papel; não rode mais nada.'
        : 'A bola voltou ao techlead, que corrige o que falhou — a sessão agora é de outro papel; não rode mais nada.')
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// chamar_api
// ---------------------------------------------------------------------------------------------------------------------

const METODOS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const

export const ESQUEMA_CHAMAR_API = {
  metodo: z.enum(METODOS).describe('O método HTTP.'),
  url: z
    .string()
    .describe('O endereço completo (http:// ou https://), de um host declarado para o projeto.'),
  cabecalhos: z
    .record(z.string(), z.string())
    .optional()
    .describe(
      'Cabeçalhos da requisição. Os sensíveis (Authorization, Cookie…) saem mascarados do que fica gravado.'
    ),
  corpo: z
    .union([z.string(), z.record(z.string(), z.unknown())])
    .optional()
    .describe(
      'O corpo: texto, ou um objeto que vira JSON (Content-Type application/json se você não disser outro).'
    ),
  esperar: z
    .object({
      status: z
        .number()
        .int()
        .optional()
        .describe('O status HTTP esperado. Sem ele não se confere o status.'),
      contem: z.string().optional().describe('Um texto que o corpo da resposta deve conter.')
    })
    .optional()
    .describe(
      'A conferência: se não bater, a resposta diz o que veio e a ferramenta falha (como um `conferir` de testar_na_tela).'
    )
}

/** Os valores do `segredos.env` do projeto (`~/acessos/<apelido>/segredos.env`): o que NUNCA pode sair em texto nenhum. */
export function segredosDoProjeto(home: string, apelido: string): string[] {
  try {
    const arquivo = join(home, 'acessos', apelido, 'segredos.env')
    if (!existsSync(arquivo)) return []
    return Object.values(lerSegredosEnv(readFileSync(arquivo, 'utf8'))).filter((v) => v.length >= 4)
  } catch {
    return []
  }
}

/** Troca, num texto livre, os valores secretos CONHECIDOS por ••••. Sem heurística de prosa: só o que se sabe que é segredo. */
export function mascararSegredosConhecidos(
  texto: string,
  segredos: readonly string[]
): { texto: string; trocados: number } {
  let t = texto
  let trocados = 0
  for (const s of segredos) {
    if (!s || s.length < 4 || !t.includes(s)) continue
    t = t.split(s).join('••••')
    trocados++
  }
  return { texto: t, trocados }
}

/** `http://127.0.0.1:8080/api/` → `127.0.0.1:8080/api/`: a forma de entrada de `hostPermitido` (host, porta E prefixo de caminho). */
function entradaDeEndereco(url: string): string {
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return ''
    return `${u.hostname.toLowerCase()}${u.port ? `:${u.port}` : ''}${u.pathname && u.pathname !== '/' ? u.pathname.toLowerCase() : ''}`
  } catch {
    return ''
  }
}

/**
 * Os endereços que o `ambientes.json` declara para cada ambiente (campos opcionais `url`, `urls`, `hosts`, `urlBase`),
 * lidos do JSON cru: `lerAmbientes` valida e reconstrói o ambiente, e o `host` dele é um alias de SSH, não um endereço http.
 */
function hostsDosAmbientes(pastaDoProjeto: string): string[] {
  try {
    const caminho = join(pastaIA(pastaDoProjeto), 'environment', 'ambientes.json')
    if (!existsSync(caminho)) return []
    const bruto = JSON.parse(readFileSync(caminho, 'utf8')) as Record<
      string,
      Record<string, unknown>
    >
    const saida: string[] = []
    for (const amb of Object.values(bruto)) {
      for (const campo of ['url', 'urlBase', 'urls', 'hosts']) {
        const v = amb?.[campo]
        for (const item of Array.isArray(v) ? v : [v]) {
          if (typeof item !== 'string' || !item.trim()) continue
          // Endereço completo vira entrada `host[:porta][/caminho]`, COM a porta e o prefixo: o ambiente é "esta máquina, esta
          // porta" (num teste local, 127.0.0.1 é de todo mundo) — só o nome da máquina deixaria passar qualquer outra porta dela.
          saida.push(/^https?:\/\//i.test(item) ? entradaDeEndereco(item) : item.trim())
        }
      }
    }
    return saida.filter(Boolean)
  } catch {
    return []
  }
}

/** Todos os hosts de prova do projeto: a ficha do navegador (hosts + os de cada login), os dos ambientes e o que o chamador somar (preview vivo). */
export function hostsDeProvaDoProjeto(
  pastaDoProjeto: string,
  extras: readonly string[] = []
): string[] {
  let config: ReturnType<typeof lerConfigNavegador> = null
  try {
    config = lerConfigNavegador(pastaDoProjeto)
  } catch {
    config = null
  }
  const dosLogins = Object.values(config?.logins ?? {}).flatMap((l) => [
    ...(l.hosts ?? []),
    ...(l.url ? [hostDe(l.url) ?? ''] : [])
  ])
  const todos = [
    ...(config?.hosts ?? []),
    ...dosLogins,
    ...hostsDosAmbientes(pastaDoProjeto),
    ...extras
  ]
  return [...new Set(todos.map((h) => h.trim().toLowerCase()).filter(Boolean))]
}

/** O próximo `provas/qa/<n>`: o maior número que já existe, mais um (a pasta de uma chamada nunca é reaproveitada). */
function proximaPastaDeProva(pastaDaAtividade: string): {
  n: number
  pasta: string
  relativa: string
} {
  const base = join(pastaDaAtividade, 'provas', 'qa')
  mkdirSync(base, { recursive: true })
  const maior = readdirSync(base).reduce(
    (m, nome) => (/^\d+$/.test(nome) ? Math.max(m, Number(nome)) : m),
    0
  )
  const n = maior + 1
  const pasta = join(base, String(n))
  mkdirSync(pasta, { recursive: true })
  return { n, pasta, relativa: `provas/qa/${n}` }
}

const CABECALHOS_RELEVANTES = [
  'content-type',
  'content-length',
  'location',
  'cache-control',
  'www-authenticate',
  'retry-after',
  'x-request-id',
  'etag'
]
/** O tamanho máximo do corpo lido da resposta: o que passa daqui é cortado antes de mascarar, para um download não encher a memória. */
const MAX_BYTES_DA_RESPOSTA = 512 * 1024

export type DependenciasDaApi = {
  /** Hosts a somar aos declarados (o preview vivo da atividade). */
  hostsExtras?: readonly string[]
  /** Só o teste troca (o padrão é o `fetch` global). */
  fetchFn?: typeof fetch
}

export async function chamarApi(
  ctx: ContextoDeAgentes,
  args: {
    metodo: (typeof METODOS)[number]
    url: string
    cabecalhos?: Record<string, string>
    corpo?: string | Record<string, unknown>
    esperar?: { status?: number; contem?: string }
  },
  deps: DependenciasDaApi = {}
): Promise<Resposta> {
  const a = ctx.atividades.obterAtiva()
  if (!a)
    return recusa(
      'sem atividade ativa — a prova de API é gravada na pasta da atividade (provas/qa/<n>).'
    )
  // G.29 melhorias por agente, bloco 4 (item 16): a PO usa esta ferramenta para saber como o produto se comporta HOJE, antes de escrever o que
  // muda — só leitura. POST/PUT/PATCH/DELETE (e qualquer corpo) escrevem no sistema: fora da perna dela, antes de qualquer conexão.
  if (ctx.papelAtual().papel === 'po' && args.metodo !== 'GET' && args.metodo !== 'HEAD') {
    return recusa(
      `Recusado, nada foi enviado: a PO só consulta — ${args.metodo} escreve no sistema. Para ela chamar_api é GET ou HEAD (ver como o produto responde hoje); o que precisa ser provado com escrita é da QA, depois do plano.`
    )
  }
  const segredos = segredosDoProjeto(ctx.home, ctx.apelido)

  // O host primeiro, antes de montar qualquer coisa: fora da lista não há conexão, e a recusa diz o que vale.
  const hosts = hostsDeProvaDoProjeto(ctx.pastaDoProjeto, deps.hostsExtras)
  if (!hosts.length) {
    return recusa(
      'nenhum host declarado para o projeto — o navegador.json da ficha (hosts/logins) ou o ambientes.json (url dos ambientes) dá a lista; o Jean declara. Sem host declarado a QA não chama API: marque o critério como nao-testavel-aqui, com este motivo.'
    )
  }
  const permitido = hostPermitido(args.url, hosts)
  if (!permitido.ok) return recusa(`Recusado, nada foi enviado: ${permitido.motivo}`)

  const cabecalhos: Record<string, string> = { ...(args.cabecalhos ?? {}) }
  let corpo: string | undefined
  if (args.corpo !== undefined) {
    if (typeof args.corpo === 'string') corpo = args.corpo
    else {
      corpo = JSON.stringify(args.corpo)
      if (!Object.keys(cabecalhos).some((k) => k.toLowerCase() === 'content-type'))
        cabecalhos['Content-Type'] = 'application/json'
    }
    if (args.metodo === 'GET' || args.metodo === 'HEAD')
      return recusa(`${args.metodo} não leva corpo — use POST, PUT ou PATCH, ou tire "corpo".`)
  }

  const prova = proximaPastaDeProva(a.pasta)
  const em = new Date().toISOString()
  // A requisição fica gravada ANTES de ir: se a conexão falhar, a prova da tentativa existe.
  const requisicaoMascarada = {
    em,
    metodo: args.metodo,
    url: mascararUrl(args.url, segredos),
    cabecalhos: mascararObjeto(cabecalhos, segredos),
    ...(corpo !== undefined ? { corpo: mascararCorpo(corpo, segredos) } : {})
  }
  writeFileSync(
    join(prova.pasta, 'requisicao.json'),
    JSON.stringify(requisicaoMascarada, null, 2) + '\n',
    'utf8'
  )

  const controle = new AbortController()
  const timer = setTimeout(() => controle.abort(), TETOS_DOS_AGENTES.timeoutDaApiMs)
  const inicio = Date.now()
  let resposta: Response
  try {
    resposta = await (deps.fetchFn ?? fetch)(args.url, {
      method: args.metodo,
      headers: cabecalhos,
      ...(corpo !== undefined ? { body: corpo } : {}),
      // Redirecionamento manual: seguir um 302 para fora da lista seria a saída do cercado por uma porta lateral.
      redirect: 'manual',
      signal: controle.signal
    })
  } catch (err) {
    clearTimeout(timer)
    const abortou = (err as Error)?.name === 'AbortError'
    const motivo = abortou
      ? `sem resposta em ${TETOS_DOS_AGENTES.timeoutDaApiMs / 1000} s`
      : `a conexão falhou: ${mascararTexto(String((err as Error)?.message ?? err), segredos)}`
    writeFileSync(
      join(prova.pasta, 'resposta.json'),
      JSON.stringify(
        { em: new Date().toISOString(), erro: motivo, ms: Date.now() - inicio },
        null,
        2
      ) + '\n',
      'utf8'
    )
    ctx.emitir({
      event: 'api',
      ator: ctx.papelAtual().papel,
      metodo: args.metodo,
      url: requisicaoMascarada.url,
      erro: true
    })
    return recusa(
      `${args.metodo} ${requisicaoMascarada.url}: ${motivo}.\nbloqueio: ${motivo} — se a causa não é óbvia, relate este bloqueio literal e marque o critério como nao-testavel-aqui; repetir a mesma chamada dá o mesmo resultado.\nGravado em: ${prova.relativa}`
    )
  }
  let texto = ''
  try {
    const bytes = new Uint8Array(await resposta.arrayBuffer())
    texto = new TextDecoder('utf-8').decode(
      bytes.length > MAX_BYTES_DA_RESPOSTA ? bytes.slice(0, MAX_BYTES_DA_RESPOSTA) : bytes
    )
  } catch {
    texto = ''
  } finally {
    clearTimeout(timer)
  }
  const ms = Date.now() - inicio
  const todosOsCabecalhos: Record<string, string> = {}
  resposta.headers.forEach((v, k) => (todosOsCabecalhos[k] = v))
  // set-cookie é lista, e o forEach a junta em uma linha: a chave sensível já mascara o valor inteiro.
  const cabecalhosMascarados = mascararObjeto(todosOsCabecalhos, segredos) as Record<string, string>
  const corpoMascarado = mascararCorpo(texto, segredos)
  writeFileSync(
    join(prova.pasta, 'resposta.json'),
    JSON.stringify(
      {
        em: new Date().toISOString(),
        status: resposta.status,
        statusText: resposta.statusText,
        cabecalhos: cabecalhosMascarados,
        corpo: corpoMascarado,
        ms
      },
      null,
      2
    ) + '\n',
    'utf8'
  )
  ctx.emitir({
    event: 'api',
    ator: ctx.papelAtual().papel,
    metodo: args.metodo,
    url: requisicaoMascarada.url,
    status: resposta.status
  })

  const relevantes = Object.entries(cabecalhosMascarados).filter(
    ([k]) => CABECALHOS_RELEVANTES.includes(k.toLowerCase()) || /cookie/i.test(k)
  )
  const conferencias: string[] = []
  if (args.esperar?.status !== undefined && resposta.status !== args.esperar.status)
    conferencias.push(`esperava status ${args.esperar.status}, veio ${resposta.status}`)
  if (
    args.esperar?.contem !== undefined &&
    !corpoMascarado.toLowerCase().includes(args.esperar.contem.toLowerCase())
  )
    conferencias.push(`o corpo não contém "${args.esperar.contem}"`)
  const cabeca =
    `${args.metodo} ${requisicaoMascarada.url} → ${resposta.status} ${resposta.statusText} (${ms} ms)` +
    (resposta.status >= 300 && resposta.status < 400
      ? ' — redirecionamento NÃO seguido (a URL de destino precisaria estar na lista de hosts; chame-a você mesma se estiver)'
      : '')
  const corpoCortado =
    corpoMascarado.length > TETOS_DOS_AGENTES.corpoDaApi
      ? `${corpoMascarado.slice(0, TETOS_DOS_AGENTES.corpoDaApi)}\n…(cortado: o corpo inteiro, mascarado, está em ${prova.relativa}/resposta.json)`
      : corpoMascarado
  const texto2 =
    `${cabeca}\nCabeçalhos relevantes:\n${relevantes.length ? relevantes.map(([k, v]) => `  ${k}: ${v}`).join('\n') : '  (nenhum dos acompanhados)'}\n` +
    `Corpo (mascarado):\n\`\`\`\n${corpoCortado || '(vazio)'}\n\`\`\`\nGravado em: ${prova.relativa}/ (requisicao.json e resposta.json) — cite essa pasta em "prova" do critério.`
  if (conferencias.length)
    return recusa(`CONFERÊNCIA FALHOU: ${conferencias.join('; ')}.\n${texto2}`)
  return sucesso(`${args.esperar ? 'Conferência passou. ' : ''}${texto2}`)
}

/** O corpo como texto mascarado: JSON passa chave a chave (chave sensível perde o valor), o resto por `mascararTexto`. */
function mascararCorpo(corpo: string, segredos: readonly string[]): string {
  try {
    return JSON.stringify(mascararObjeto(JSON.parse(corpo), segredos))
  } catch {
    return mascararTexto(corpo, segredos)
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// ver_tela (G.29 melhorias por agente, bloco 4 item 16 e bloco 5 item 20)
// ---------------------------------------------------------------------------------------------------------------------

export const ESQUEMA_VER_TELA = {
  url: z
    .string()
    .describe('O endereço completo (http:// ou https://) de um host declarado para o projeto (o navegador.json da ficha, ou o preview vivo da atividade).'),
  esperar: z
    .string()
    .optional()
    .describe('Um texto curto que precisa aparecer na tela antes de ela ser lida (espera até 10 s). Sem ele a tela é lida como carregou.'),
  entrar_como: z
    .string()
    .optional()
    .describe('O login da ficha a usar, quando há mais de um. Sem ele a ferramenta escolhe o login da ficha que serve ao host da URL; sem login para o host, abre sem entrar.')
}

export type DependenciasDaTela = {
  /** `~/mikoshi-ponte/navegador.mjs`: o processo filho que tem o Playwright. */
  navegadorMjs: string
  /** O preview vivo da atividade, que também é host permitido. */
  hostsExtras?: readonly string[]
  /** Só o teste troca: o padrão é `executarNaTela`. */
  executar?: typeof executarNaTela
  /** O evento `tela` do log (números, nunca o texto da tela): quem sabe montá-lo é `arquiteta.ts`. */
  aoTerminar?: (r: RespostaDaTela) => void
}

/**
 * O login da ficha que serve a esta URL: o que declara o host dela (`hosts` ou o da `url` do login); sem esse, o login ÚNICO da ficha se a
 * URL é um dos `hosts` dela. Preview vivo ou host sem login: nenhum — entrar numa tela que não pede login só faria a leitura falhar.
 */
export function loginParaAUrl(config: ConfigNavegador | null, url: string): string | undefined {
  const nomes = Object.keys(config?.logins ?? {})
  if (!config || !nomes.length) return undefined
  const proprios = nomes.filter((n) => {
    const l = config.logins[n]!
    const hosts = [...(l.hosts ?? []), ...(l.url ? [hostDe(l.url) ?? ''] : [])].filter(Boolean)
    return hosts.length > 0 && hostPermitido(url, hosts).ok
  })
  if (proprios.length) return proprios[0]
  if (nomes.length === 1 && config.hosts?.length && hostPermitido(url, config.hosts).ok) return nomes[0]
  return undefined
}

/**
 * Abre UMA URL, entra com o login da ficha se houver, lê o texto visível e tira uma foto — sem roteiro. É `executarNaTela` com um roteiro de
 * quatro passos que o harness escreve (abrir, esperar, ler, foto): a MESMA máquina, os mesmos hosts, a mesma máscara e o mesmo teto de
 * `testar_na_tela`, e nenhum caminho paralelo para a QA (ou a PO) chegar a um host que a ficha não declara. Grava o essencial em
 * `provas/qa/<n>/` (`tela.png`, `texto.txt`); a prova completa (rede, console) fica na `provas/tela-<hora>/` de sempre.
 */
export async function verTela(
  ctx: ContextoDeAgentes,
  args: { url: string; esperar?: string; entrar_como?: string },
  deps: DependenciasDaTela
): Promise<Resposta> {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa — a foto e o texto da tela são gravados na pasta da atividade (provas/qa/<n>); abra a atividade antes.')
  const esperar = args.esperar?.trim()
  if (esperar) {
    const problema = ctx.validarTetos({ esperar }, { esperar: [1, 200, undefined, 'um texto curto que precisa aparecer na tela (o rótulo, o título).'] })
    if (problema) return recusa(problema)
  }
  let config: ConfigNavegador | null
  try {
    config = lerConfigNavegador(ctx.pastaDoProjeto)
  } catch (err) {
    return recusa(`não consegui ler a ficha do navegador: ${String((err as Error).message ?? err)}`)
  }
  const entrarComo = args.entrar_como?.trim() || loginParaAUrl(config, args.url)
  const passos = [
    { acao: 'abrir', url: args.url },
    ...(esperar ? [{ acao: 'esperar', alvo: esperar, ms: TETOS_DOS_AGENTES.esperaDaTelaMs }] : []),
    { acao: 'ler' },
    { acao: 'foto', nome: 'tela' }
  ]
  const r = await (deps.executar ?? executarNaTela)({
    navegadorMjs: deps.navegadorMjs,
    pastaDaAtividade: a.pasta,
    apelido: ctx.apelido,
    entrarComo,
    passos,
    config,
    ...(deps.hostsExtras?.length ? { hostsExtras: deps.hostsExtras } : {})
  })
  deps.aoTerminar?.(r)
  const segredos = segredosDoProjeto(ctx.home, ctx.apelido)
  // Recusada (host fora da ficha, login que não existe…): não abriu navegador nem colheu nada.
  if (r.recusada) return recusa(r.texto)
  const lido = r.resultado?.passos.find((p) => p.fase === 'prova' && p.acao === 'ler' && p.estado === 'ok')?.lido
  if (!r.ok || lido === undefined) {
    const bloqueio = r.resultado?.bloqueio ?? r.resultado?.passos.find((p) => p.estado === 'falhou')?.detalhe ?? 'a tela não foi lida'
    return recusa(
      `${r.texto}\nbloqueio: ${bloqueio} — se a causa não é óbvia, relate este bloqueio literal; abrir a mesma tela de novo dá o mesmo resultado. Nada foi gravado em provas/qa/.`
    )
  }
  const prova = proximaPastaDeProva(a.pasta)
  const texto = mascararSegredosConhecidos(lido, segredos).texto
  const fotos = r.resultado?.fotos ?? []
  const nomeDaFoto = fotos.includes('tela.png') ? 'tela.png' : fotos[fotos.length - 1]
  let comFoto = false
  if (r.pasta && nomeDaFoto && !/[\\/]/.test(nomeDaFoto) && existsSync(join(r.pasta, nomeDaFoto))) {
    copyFileSync(join(r.pasta, nomeDaFoto), join(prova.pasta, 'tela.png'))
    comFoto = true
  }
  writeFileSync(join(prova.pasta, 'texto.txt'), `${texto}\n`, 'utf8')
  const provaCompleta = r.pasta ? relative(a.pasta, r.pasta).replace(/\\/g, '/') : null
  writeFileSync(
    join(prova.pasta, 'origem.json'),
    JSON.stringify({ em: new Date().toISOString(), url: mascararUrl(args.url, segredos), urlFinal: r.resultado?.urlFinal, entrouComo: entrarComo ?? null, provaCompleta }, null, 2) + '\n',
    'utf8'
  )
  const corte = TETOS_DOS_AGENTES.textoDaTela
  const devolvido = texto.length > corte ? `${texto.slice(0, corte)}\n…(cortado: o texto inteiro está em ${prova.relativa}/texto.txt)` : texto
  const rede = r.resultado?.rede
  return sucesso(
    `Tela de ${mascararUrl(args.url, segredos)}: lida${comFoto ? ' e fotografada' : ' (a foto não saiu)'}${entrarComo ? ` (entrou como "${entrarComo}")` : ''}${r.resultado?.urlFinal ? `; terminou em ${r.resultado.urlFinal}` : ''}.\n` +
      `Texto visível (${texto.length} caractere(s)):\n\`\`\`\n${devolvido || '(vazio)'}\n\`\`\`\n` +
      (rede ? `Rede: ${rede.total} requisição(ões), ${rede.falhas.length + rede.cortadas.falhas} com status >= 400 ou falha. ` : '') +
      (r.resultado ? `Console: ${r.resultado.console.erros} erro(s).\n` : '\n') +
      `Gravado em: ${prova.relativa}/ (${comFoto ? 'tela.png, ' : ''}texto.txt) — cite essa pasta em "prova" do critério; a prova completa (rede e console) está em ${provaCompleta ?? 'provas/'}/.`
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// dados_de_teste (G.29 melhorias por agente, bloco 5 item 20)
// ---------------------------------------------------------------------------------------------------------------------

export const ESQUEMA_DADOS_DE_TESTE = {
  acao: z
    .enum(['criar', 'limpar'])
    .describe('"criar" roda os comandos de dadosDeTeste.criar da ficha (monta a massa de teste); "limpar" roda os de dadosDeTeste.limpar (apaga o que a prova criou).'),
  ambiente: z
    .string()
    .optional()
    .describe('O ambiente de teste. Sem ele vale o `ambienteDeTeste` da ficha; se vier, precisa ser exatamente esse. Produção (nome com "prod") é sempre recusada.')
}

export type ModuloDeAmbienteDosDados = {
  avaliarEscrita: (pastaDoProjeto: string, ambiente: string, comando: string) => { ok: boolean; motivo?: string; pasta?: string }
  comandoEscrita: (pastaDoProjeto: string, ambiente: string, comando: string) => Promise<{ ok: boolean; saida: string; truncado: boolean; duracaoMs: number }>
}

export type DependenciasDosDados = {
  /** `import(ambiente.mjs)`: a MESMA ponte (guarda, VPN, SSH) de `executar_no_ambiente`; falha ao importar vira texto. */
  carregarAmbiente: () => Promise<ModuloDeAmbienteDosDados>
  /** O cartão do Jean, quando a ficha não pré-aprova (`podeCriarDados`). */
  perguntar: (cartao: Record<string, unknown>) => Promise<{ texto: string }>
  /** O botão que roda (o texto da resposta começa por ele): o mesmo de `executar_no_ambiente`. */
  rotuloDoBotao: string
  /** Cada comando que chegou a rodar entra no índice do projeto (rastro do que mudou no servidor). */
  aoRodar?: (ambiente: string, comando: string, ok: boolean) => void
}

/** O ambiente é de produção? A mesma régua de `provaSemCartao` (ambiente.mjs): o NOME contém "prod". */
export const ehAmbienteDeProducao = (nome: string): boolean => nome.toLowerCase().includes('prod')

/**
 * Roda os comandos de `dadosDeTeste.criar|limpar` da ficha no ambiente de teste da ficha (`ambienteDeTeste`), pela via de
 * `executar_no_ambiente`. A decisão do Jean (item 20): SEM cartão quando a ficha diz `podeCriarDados` e o ambiente não é produção; COM
 * o cartão de sempre caso contrário; produção nunca, de jeito nenhum. A guarda de escrita de sempre roda ANTES, em todos os comandos: um
 * comando que ela recusaria (sudo, fora da pasta do ambiente, ambiente sem `escrita: true`) recusa a lista inteira, sem rodar nada e sem
 * cartão. A saída (mascarada) fica em `provas/qa/dados-<acao>-<n>.txt`.
 */
export async function dadosDeTeste(
  ctx: ContextoDeAgentes,
  args: { acao: 'criar' | 'limpar'; ambiente?: string },
  deps: DependenciasDosDados
): Promise<Resposta> {
  if (ctx.papelAtual().papel === 'po') return recusa('a PO não cria nem apaga dado: ela só olha o produto (ver_tela e chamar_api de leitura). Massa de teste é da QA, depois do plano.')
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa — a saída dos comandos é gravada na pasta da atividade (provas/qa/dados-<acao>-<n>.txt).')
  let config: ConfigNavegador | null
  try {
    config = lerConfigNavegador(ctx.pastaDoProjeto)
  } catch (err) {
    return recusa(`não consegui ler a ficha do navegador: ${String((err as Error).message ?? err)}`)
  }
  const doTeste = config?.ambienteDeTeste
  const ambiente = args.ambiente?.trim() || doTeste
  if (!ambiente) {
    return recusa('a ficha de QA não declara o ambienteDeTeste (Configuração → QA, na web): sem ele não há onde criar dado, e a QA não escolhe um ambiente por conta própria. Marque o critério como nao-testavel-aqui, com este motivo, ou pergunte à Arquiteta.')
  }
  if (ehAmbienteDeProducao(ambiente)) return recusa(`"${ambiente}" é produção (o nome diz "prod"): dado de teste nunca é criado nem apagado em produção, nem com o ok do Jean. Recusado, nada rodou.`)
  if (!doTeste) return recusa(`a ficha de QA não declara "${ambiente}" como ambienteDeTeste (Configuração → QA, na web) — só o Jean declara onde a QA pode criar dado. Recusado, nada rodou.`)
  if (ambiente !== doTeste) return recusa(`o ambiente de teste da ficha é "${doTeste}"; "${ambiente}" não é ele — a QA só mexe no que a ficha declara. Recusado, nada rodou.`)
  const comandos = config?.dadosDeTeste?.[args.acao] ?? []
  if (!comandos.length) {
    return recusa(`a ficha de QA não tem comando em dadosDeTeste.${args.acao} (Configuração → QA, na web) — sem eles não há massa para ${args.acao === 'criar' ? 'criar' : 'limpar'}. Se o critério depende de dado, marque-o nao-testavel-aqui com este motivo.`)
  }

  let mod: ModuloDeAmbienteDosDados
  try {
    mod = await deps.carregarAmbiente()
  } catch (err) {
    return recusa(`não consegui chamar a ponte de ambientes (ambiente.mjs): ${String(err)}`)
  }
  // A guarda ANTES de tudo, em cada comando: um só recusado recusa a lista (nada rodou, ninguém foi acordado).
  const recusados = comandos
    .map((c, i) => ({ i, c, previa: mod.avaliarEscrita(ctx.pastaDoProjeto, ambiente, c) }))
    .filter((x) => !x.previa.ok)
  if (recusados.length) {
    return recusa(`Recusado antes de rodar — nada rodou, e o Jean não foi acordado. A guarda de escrita do ambiente "${ambiente}" recusa:\n${recusados.map((x) => `- comando ${x.i + 1} (${x.c.slice(0, 120)}): ${x.previa.motivo}`).join('\n')}\nQuem corrige é o Jean, na ficha (Configuração → QA); registre isto no relato.`)
  }

  const semCartao = config?.podeCriarDados === true
  if (!semCartao) {
    const resposta = await deps.perguntar({
      tipo: 'pergunta',
      texto: `Posso ${args.acao === 'criar' ? 'CRIAR' : 'LIMPAR'} dados de teste em "${ambiente}" (a ficha de QA não marca podeCriarDados)?\n\n${comandos.map((c, i) => `${i + 1}. \`${c}\``).join('\n')}\n\nSó o botão "${deps.rotuloDoBotao}" roda os comandos, em ordem, uma vez. Qualquer outra resposta não roda nada.`,
      frase: `A QA quer ${args.acao === 'criar' ? 'criar' : 'limpar'} dados de teste em ${ambiente}. Os comandos exatos estão no cartão.`,
      opcoes: [
        { rotulo: deps.rotuloDoBotao, porque: 'Roda exatamente estes comandos, em ordem, uma vez, no ambiente de teste.' },
        { rotulo: 'Não executar', porque: 'Nada roda; a QA segue sem a massa e marca o critério como não testável aqui.' }
      ]
    })
    if (!resposta.texto.startsWith(`${deps.rotuloDoBotao} — `)) {
      return sucesso(`O Jean NÃO aprovou; nada rodou. O que ele disse: ${resposta.texto}\nSem a massa de teste, o critério que depende dela é nao-testavel-aqui (com este motivo) — não contorne.`)
    }
  }

  const segredos = segredosDoProjeto(ctx.home, ctx.apelido)
  const blocos: string[] = []
  let rodaram = 0
  let falhou = false
  for (const [i, comando] of comandos.entries()) {
    if (falhou) {
      blocos.push(`$ ${comando}\n(não rodou: um comando anterior falhou)`)
      continue
    }
    const r = await mod.comandoEscrita(ctx.pastaDoProjeto, ambiente, comando)
    deps.aoRodar?.(ambiente, comando, r.ok)
    rodaram++
    if (!r.ok) falhou = true
    blocos.push(`$ ${comando}\n${mascararSegredosConhecidos(r.saida, segredos).texto}${r.truncado ? '\n(saída truncada)' : ''}\n[${r.ok ? 'ok' : 'FALHOU'} — comando ${i + 1} de ${comandos.length}]`)
  }
  const pasta = join(a.pasta, 'provas', 'qa')
  mkdirSync(pasta, { recursive: true })
  const prefixo = `dados-${args.acao}-`
  const maior = readdirSync(pasta).reduce((m, nome) => {
    const x = new RegExp(`^${prefixo}(\\d+)\\.txt$`).exec(nome)
    return x ? Math.max(m, Number(x[1])) : m
  }, 0)
  const nomeDoArquivo = `${prefixo}${maior + 1}.txt`
  const cabeca = `# dados_de_teste ${args.acao} em "${ambiente}" — ${new Date().toISOString()} — ${semCartao ? 'sem cartão (podeCriarDados na ficha)' : 'com o ok do Jean'}`
  const completo = `${cabeca}\n\n${blocos.join('\n\n')}\n`
  writeFileSync(join(pasta, nomeDoArquivo), completo, 'utf8')
  const relativa = `provas/qa/${nomeDoArquivo}`
  const corte = TETOS_DOS_AGENTES.saidaDosDadosDeTeste
  const mostrado = completo.length > corte ? `${completo.slice(0, corte)}\n…(cortado: a saída inteira está em ${relativa})` : completo
  const resumo = `Dados de teste (${args.acao}) em "${ambiente}": ${falhou ? `FALHOU — ${rodaram} de ${comandos.length} comando(s) rodaram, o último falhou e os seguintes não rodaram` : `${rodaram} de ${comandos.length} comando(s) rodaram`}; ${semCartao ? 'sem cartão (a ficha marca podeCriarDados)' : 'com o ok do Jean'}.`
  ctx.emitir({ event: 'dados-de-teste', ator: ctx.papelAtual().papel, acao: args.acao, ambiente, comandos: comandos.length, rodaram, ok: !falhou, semCartao })
  const texto = `${resumo}\n\`\`\`\n${mostrado}\`\`\`\nGravado em: ${relativa}${args.acao === 'criar' && !falhou ? ' — depois da prova, dados_de_teste limpar apaga o que foi criado.' : ''}`
  return falhou ? recusa(texto) : sucesso(texto)
}

/** A linha "Ficha de QA: …" do `estado_da_atividade` da QA: o que a ficha do projeto declara para ela agir (ou que não declara nada). */
export function linhaDaFichaDeQa(config: ConfigNavegador | null): string {
  if (!config) return 'Ficha de QA: o projeto não tem navegador.json (sem hosts de tela nem de API declarados, a QA só prova pelo preview vivo da atividade, se houver).'
  const partes: string[] = []
  partes.push(`hosts: ${config.hosts?.length ? config.hosts.join(', ') : 'nenhum declarado'}`)
  partes.push(`logins: ${Object.keys(config.logins).length ? Object.keys(config.logins).join(', ') : 'nenhum'}`)
  partes.push(`ambiente de teste: ${config.ambienteDeTeste ?? 'não declarado (dados_de_teste recusa)'}`)
  if (config.ambienteDeTeste) partes.push(`criar dado sem cartão: ${config.podeCriarDados === true ? 'sim (podeCriarDados)' : 'não — cada dados_de_teste pede o cartão do Jean'}`)
  const d = config.dadosDeTeste
  if (d) partes.push(`dados de teste: ${d.criar.length} comando(s) para criar, ${d.limpar.length} para limpar`)
  if (config.observacoes) partes.push(`observações do Jean: ${config.observacoes}`)
  return `Ficha de QA: ${partes.join(' · ')}`
}
