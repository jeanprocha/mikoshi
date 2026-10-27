/**
 * G.29 (docs/PLANO-G29.md §4.5) — as ferramentas da QA: `entregar_veredito_qa` e `chamar_api`.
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
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { isAbsolute, join, relative, resolve } from 'path'
import { z } from 'zod'
import { LIMITE_DE_RODADAS_DA_QA } from '../atividades'
import {
  hostDe,
  hostPermitido,
  lerConfigNavegador,
  lerSegredosEnv,
  mascararObjeto,
  mascararTexto,
  mascararUrl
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
