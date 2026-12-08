/**
 * A SPEC DE PASSAGEM (20/11, decisão do Jean): com `/exec-spec` e uma SPEC pronta no padrão (`docs/PADRAO-SPEC-E-PLAN.md`), a atividade
 * abre SEM a PO regravar a SPEC. A plataforma lê o documento, sem modelo, para os mesmos campos que `escrever_spec` recebe, passa pelas
 * MESMAS validações de conteúdo (`validarEntradaDaSpec`, tetos) e grava pela mesma função; o cartão de aprovação ao Jean é o de sempre.
 *
 * Por que existe: nove atividades de 19 e 20/11 abriram com `/exec-spec` e uma SPEC pronta, e a PO só a reescrevia nos campos da
 * ferramenta (US$ 0,25 a 1,22 por atividade; em 5 das 9 a primeira chamada foi recusada por tamanho antes de ela regravar tudo).
 *
 * Como o pedido chega: a WEB não interpreta a barra. O `pedido.json` da sessão tem `cmd: 'iniciar'`, o texto em `pedidoBase64` e em
 * `mensagemJeanBase64`, e NENHUM `modo` — então o `/exec-spec REIN` entrava como pedido comum e ia para a PO (os slugs `…-exec-spec-rein-…`
 * são o texto do comando virando título). O `modo: 'exec-spec'` de `ponte-arquiteta.mjs` só existe no caminho do app desktop
 * (`index.ts` → `entregarAArquiteta`), que não é mais referência. Quem reconhece o comando, aqui, é a própria ponte, no texto.
 *
 * Duas formas de documento chegam: o markdown do padrão (`# Título`, `## Objetivo`, `- C1: …`) e o texto COPIADO DE UMA TELA RENDERIZADA, que
 * perde os `#` e os `-` (títulos viram linha solta: "Objetivo", "Dentro", "Fora"; a Experiência vem achatada numa linha só). Das 28
 * atividades `/exec-spec` do backlog da REIN, 16 chegaram assim. O leitor entende as duas.
 *
 * O perfil decide quais problemas valem (medição de 21/11, nas 28 SPECs reais de `/exec-spec`: 11 eram de perfil sem PO e 27 das 28 caíam
 * na trava "o critério fala de tela e não tem cenário"): só a SPEC de perfil COM PO é gravada pela plataforma, então só nela importam
 * seção, critério, prova e Experiência. Perfil sem PO barra apenas o que impede ABRIR a atividade (título, objetivo, tipo e porte).
 *
 * Este módulo é PURO (só lê o texto, as variáveis e a ficha); quem chama as ferramentas e emite os eventos é `ponte-arquiteta.mjs`
 * (`abrirPelaPassagemDaSpec`). Qualquer dúvida devolve `ok: false` com a LISTA do que não bateu, e a ponte entrega essa lista à PO como
 * ponto de partida: a passagem nunca impede uma atividade de abrir.
 */
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { separarComandoExec } from '../comandosDeBarra'
import { pastaIA } from '../pastaIA'
import { TIPOS_DA_SPEC, PORTES_DA_SPEC } from './estado'
import { extrairCriteriosDoRegistro } from '../atividades'
import { TETOS_DOS_AGENTES } from './descricoes'
import { gerarSpecMd, validarEntradaDaSpec, type EntradaEscreverSpec } from './ferramentas-spec'
import { semPoPeloPerfil } from './papeis'

// --- a chave para desligar --------------------------------------------------------------------------------------------------------

/** Os arquivos na pasta da ponte que ligam e desligam a passagem SEM implantar de novo (`touch ~/mikoshi-ponte/spec-de-passagem.ligada`). */
export const ARQUIVO_QUE_DESLIGA_A_PASSAGEM = 'spec-de-passagem.desligada'
export const ARQUIVO_QUE_LIGA_A_PASSAGEM = 'spec-de-passagem.ligada'
export const VARIAVEL_DA_PASSAGEM = 'MIKOSHI_SPEC_DE_PASSAGEM'

/**
 * A passagem está DESLIGADA por padrão (decisão do coordenador, 20/11): nenhum documento de hoje traz tipo, porte e a prova por critério
 * que ela exige, então ligada ela só gastaria leitura e jogaria a PO num bloco de problemas. O código fica no repositório sem mudar o
 * fluxo; liga por escolha explícita, e o `.desligada` vale sobre tudo:
 *  1. o arquivo `spec-de-passagem.desligada` na pasta da ponte — desliga, mesmo com o resto ligado;
 *  2. a variável `MIKOSHI_SPEC_DE_PASSAGEM`: 1, sim, on, true ou ligada liga; 0, nao, off, false ou desligada desliga (e vence 3 e 4);
 *  3. o arquivo `spec-de-passagem.ligada` na pasta da ponte;
 *  4. a chave `specDePassagem: true` (ou `false`, que vence) em QUALQUER ambiente de `docs/.IA/environment/ambientes.json` do projeto
 *     — o mesmo molde de `devGrandeEmSonnet`.
 */
export function passagemLigada(opcoes: {
  env?: Record<string, string | undefined>
  base?: string
  pastaDoProjeto?: string
}): { ligada: boolean; porque?: string } {
  if (opcoes.base && existsSync(join(opcoes.base, ARQUIVO_QUE_DESLIGA_A_PASSAGEM)))
    return {
      ligada: false,
      porque: `o arquivo ${ARQUIVO_QUE_DESLIGA_A_PASSAGEM} existe na pasta da ponte`
    }
  const bruto = String(opcoes.env?.[VARIAVEL_DA_PASSAGEM] ?? '')
    .trim()
    .toLowerCase()
  if (['0', 'nao', 'não', 'off', 'false', 'desligada', 'desligado'].includes(bruto))
    return { ligada: false, porque: `a variável ${VARIAVEL_DA_PASSAGEM} diz "${bruto}"` }
  if (['1', 'sim', 'on', 'true', 'ligada', 'ligado'].includes(bruto))
    return { ligada: true, porque: `a variável ${VARIAVEL_DA_PASSAGEM} diz "${bruto}"` }
  let daFicha: boolean | null = null
  if (opcoes.pastaDoProjeto) {
    try {
      const ficha = JSON.parse(
        readFileSync(join(pastaIA(opcoes.pastaDoProjeto), 'environment', 'ambientes.json'), 'utf8')
      ) as unknown
      if (typeof ficha === 'object' && ficha !== null && !Array.isArray(ficha)) {
        const valores = Object.values(ficha as Record<string, unknown>).map((amb) =>
          typeof amb === 'object' && amb !== null
            ? (amb as Record<string, unknown>).specDePassagem
            : undefined
        )
        if (valores.some((v) => v === false))
          return {
            ligada: false,
            porque: 'a ficha do projeto (ambientes.json) diz specDePassagem: false'
          }
        if (valores.some((v) => v === true)) daFicha = true
      }
    } catch {
      // ficha ausente ou ilegível: nada a ligar
    }
  }
  if (daFicha)
    return { ligada: true, porque: 'a ficha do projeto (ambientes.json) diz specDePassagem: true' }
  if (opcoes.base && existsSync(join(opcoes.base, ARQUIVO_QUE_LIGA_A_PASSAGEM)))
    return {
      ligada: true,
      porque: `o arquivo ${ARQUIVO_QUE_LIGA_A_PASSAGEM} existe na pasta da ponte`
    }
  return { ligada: false, porque: 'padrão: a passagem só liga por escolha explícita' }
}

// --- o pedido ----------------------------------------------------------------------------------------------------------------------

/**
 * O pedido é um `/exec-spec` com documento? `null` para o pedido comum (a primeira linha não é o comando, ou é `/exec-plan`, que segue como
 * hoje) — é o caso (d) dos testes: nada muda. Sem documento embaixo do comando também é `null`: não há o que ler.
 */
export function pedidoDeExecSpec(texto: string): { documento: string; apelidoDito: string } | null {
  const c = separarComandoExec(texto, ['exec-spec'])
  if (!c || !c.documento.trim()) return null
  return { documento: c.documento, apelidoDito: c.primeiraPalavraDepois }
}

// --- o leitor ----------------------------------------------------------------------------------------------------------------------

export type ContratoLido = { muda: boolean; oQue?: string }

export type SpecLida = {
  titulo: string
  /** Exatamente o que `escrever_spec` recebe. */
  entrada: EntradaEscreverSpec
  tipo: (typeof TIPOS_DA_SPEC)[number]
  porte: (typeof PORTES_DA_SPEC)[number]
  ambiente?: string
  branch?: string
  contrato?: ContratoLido
  /** Os critérios cujo `provaPor` a plataforma DEDUZIU (o documento não o diz), com o motivo — o cartão avisa. */
  provaPorDeduzida: Array<{
    id: string
    provaPor: string
    porque: string
    pareceDeTelaOuApi?: boolean
  }>
  avisos: string[]
}

export type LeituraDaSpec =
  | { ok: true; spec: SpecLida }
  | {
      ok: false
      motivo: 'nao-reconhecido' | 'validacao' | 'perfil-sem-po' | 'perfil-indeterminado'
      problemas: string[]
      /** Só em `perfil-sem-po`: o que a plataforma precisa para ABRIR a atividade pelo caminho que dispensa a PO (a Arquiteta escreve a SPEC e o plano). */
      abertura?: {
        titulo: string
        objetivo: string
        tipo: string
        porte: string
        ambiente?: string
        branch?: string
      }
      /** Só em `perfil-sem-po`: os problemas DA SPEC que ficaram de lado. Só para a ponte registrar; não vai ao agente. */
      ignorados?: string[]
      /**
       * Só em `perfil-sem-po` SEM `ignorados` (21/11): o documento inteiro lido, para a plataforma gravar a SPEC do dono em vez de a Arquiteta
       * a redigitar. Sem as validações da PO (a trava da tela e afins servem a quem grava a SPEC com `escrever_spec`).
       */
      spec?: SpecLida
    }

const sem = (t: string): string =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

const CABECALHOS: Record<string, string> = {
  objetivo: 'objetivo',
  'o pedido': 'pedido',
  pedido: 'pedido',
  contexto: 'contexto',
  escopo: 'escopo',
  dentro: 'dentro',
  fora: 'fora',
  'decisoes ja tomadas': 'decisoes',
  decisoes: 'decisoes',
  'decidi sozinha': 'decisoes',
  'como saber que ficou certo': 'criterios',
  criterios: 'criterios',
  experiencia: 'experiencia',
  'perguntas para a arquiteta': 'perguntas',
  'perguntas em aberto': 'em-aberto',
  ambiente: 'ambiente',
  contrato: 'contrato'
}

/** A linha é um cabeçalho de seção? `marcado` = tinha `#` (markdown); sem `#` só vale o nome exato e curto (a cópia da tela renderizada). */
function cabecalhoDaLinha(
  linha: string
): { chave: string | null; marcado: boolean; nome: string } | null {
  const t = linha.trim()
  if (!t) return null
  const m = /^#{1,6}\s+(.*?)\s*#*$/.exec(t)
  const nome = (m ? m[1]! : t)
    .replace(/\*\*|__/g, '')
    .replace(/\s*\((?:opcional|obrigat[óo]ri[ao])\)\s*$/i, '')
    .replace(/\s*:\s*$/, '')
    .trim()
  if (!m && nome.length > 60) return null
  const chave = CABECALHOS[sem(nome)] ?? null
  if (m) return { chave, marcado: true, nome }
  return chave ? { chave, marcado: false, nome } : null
}

const MARCADOR = /^(\s*)(?:[-*•]|\d+[.)])\s+(.*)$/

/** Os itens de uma seção em lista: um por marcador (`-`, `*`, `1.`) ou, sem marcador nenhum, um por linha. `Lead-in:` seguido de itens recuados vira prefixo deles. */
function itensDe(linhas: string[]): string[] {
  const out: string[] = []
  let lead = ''
  const soltarLead = (): void => {
    if (lead) out.push(lead)
    lead = ''
  }
  for (const bruta of linhas) {
    if (!bruta.trim()) {
      soltarLead()
      continue
    }
    const m = MARCADOR.exec(bruta)
    const recuo = (m ? m[1]! : bruta.slice(0, bruta.length - bruta.trimStart().length)).length
    const texto = (m ? m[2]! : bruta).trim()
    if (m) {
      if (lead && recuo > 0) out.push(`${lead} ${texto}`)
      else {
        soltarLead()
        out.push(texto)
      }
      continue
    }
    if (recuo > 0 && out.length && !lead) {
      out[out.length - 1] = `${out[out.length - 1]} ${texto}`
      continue
    }
    soltarLead()
    if (/:\s*$/.test(texto)) lead = texto
    else out.push(texto)
  }
  soltarLead()
  return out.filter(Boolean)
}

const paragrafo = (linhas: string[]): string =>
  linhas
    .map((l) => l.trim())
    .join('\n')
    .split(/\n{2,}|\n(?=\s*$)/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n')

const ROTULOS_DA_EXPERIENCIA: Array<{
  chave: 'fluxo' | 'textos' | 'muda' | 'cenarios'
  re: RegExp
}> = [
  { chave: 'fluxo', re: /(?:^|[\s.;])Fluxo\s*:/gi },
  { chave: 'textos', re: /(?:^|[\s.;])O que [^:\n]{2,40}?\bl[êe]\s*:/gi },
  { chave: 'muda', re: /(?:^|[\s.;])O que muda em cada tela\s*:/gi },
  { chave: 'cenarios', re: /(?:^|[\s.;])Cen[áa]rios?\s*:/gi }
]

/** A seção Experiência, em prosa ou em lista, nos quatro rótulos do padrão (Fluxo, O que ela lê, O que muda em cada tela, Cenários). */
function lerExperiencia(
  linhas: string[]
): { fluxo: string[]; textos: string[]; muda: string[]; cenarios: Map<string, string> } | null {
  const texto = linhas.join('\n').trim()
  if (!texto) return null
  const achados: Array<{ chave: string; ini: number; fim: number }> = []
  for (const { chave, re } of ROTULOS_DA_EXPERIENCIA) {
    re.lastIndex = 0
    for (let m = re.exec(texto); m; m = re.exec(texto))
      achados.push({ chave, ini: m.index, fim: m.index + m[0].length })
  }
  if (!achados.length) return null
  achados.sort((a, b) => a.ini - b.ini)
  const segmentos: Record<string, string> = {}
  achados.forEach((a, i) => {
    const corpo = texto.slice(a.fim, achados[i + 1]?.ini ?? texto.length).trim()
    segmentos[a.chave] = segmentos[a.chave] ? `${segmentos[a.chave]}\n${corpo}` : corpo
  })
  const semMarcador = (s: string): string => s.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()
  const linhasDe = (s: string): string[] => s.split('\n').map(semMarcador).filter(Boolean)
  // O fluxo vem numerado numa linha só ("1. a 2. b 3. c") ou um passo por linha.
  const fluxoBruto = segmentos.fluxo ?? ''
  const fluxo = /(?:^|\s)1[.)]\s/.test(fluxoBruto)
    ? fluxoBruto
        .split(/(?:^|\s)\d+[.)]\s+/)
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
    : linhasDe(fluxoBruto)
  // Os textos: o que está entre aspas (a anotação entre parênteses depois da aspa fica no documento do Jean, que a plataforma guarda inteiro).
  const textosBruto = segmentos.textos ?? ''
  const entreAspas = [...textosBruto.matchAll(/["“«]([^"”»\n]{1,200})["”»]/g)]
    .map((m) => m[1]!.trim())
    .filter(Boolean)
  const textos = entreAspas.length
    ? entreAspas
    : textosBruto.split(/;|\n/).map(semMarcador).filter(Boolean)
  const muda = linhasDe(segmentos.muda ?? '')
  const cenarios = new Map<string, string>()
  const cenBruto = linhasDe(segmentos.cenarios ?? '').join(' ')
  for (const m of cenBruto.matchAll(/\bC(\d+)\s*[:.)]\s*([\s\S]*?)(?=\s+C\d+\s*[:.)]\s|$)/gi))
    cenarios.set(`C${m[1]}`, m[2]!.replace(/\s+/g, ' ').trim())
  return { fluxo, textos, muda, cenarios }
}

const RE_API = /\b(api|endpoint|http|put|post|patch|delete|requisi[cç][aã]o)\b|\bresponde\b/i
// A lista é a do pedido do Jean (o que a pessoa vê e faz na tela); a trava abaixo a usa como está, sem ajuste fino para caber nos casos reais.
const RE_TELA =
  /\b(tela|telas|v[eê]|veem|vem na|clica|clicar|aparece|aparecem|campo|campos|bot[aã]o|bot[oõ]es|lista|p[aá]gina|modal|menu|aba|formul[aá]rio|mostra|exibe|digita)\b/i

/**
 * O `provaPor` que o documento não diz. A regra é a da própria plataforma, não um palpite: critério de TELA ou API exige o cenário "quando
 * <quem faz o quê>, então <o que ela vê>" na Experiência (`validarEntradaDaSpec` o cobra), e é essa prova que manda a atividade para a QA.
 * Então: com cenário na Experiência o critério é de tela (ou de API, se o cenário só fala de API); sem cenário é `codigo` — o que o padrão já
 * diz para a SPEC trazida sem PO ("assume codigo e avisa"), coberto pelo review final. O critério sem cenário que PARECE de tela ou API
 * (`pareceDeTelaOuApi`) vai nomeado no cartão, para o Jean pedir a QA acrescentando o cenário. Prova explícita (`(prova: tela)`) vence.
 */
function deduzirProva(
  texto: string,
  cenario: string | undefined
): { provaPor: string; porque: string; pareceDeTelaOuApi?: boolean; falaDeTela?: boolean } {
  if (cenario) {
    const api = RE_API.test(`${cenario} ${texto}`) && !RE_TELA.test(cenario)
    return {
      provaPor: api ? 'api' : 'tela',
      porque: `tem cenário na Experiência (${api ? 'fala de API' : 'o que a pessoa vê'})`
    }
  }
  return {
    provaPor: 'codigo',
    porque: 'sem cenário na Experiência',
    ...(RE_API.test(texto) ? { pareceDeTelaOuApi: true } : {}),
    ...(RE_TELA.test(texto) ? { falaDeTela: true } : {})
  }
}

const RE_PROVA_EXPLICITA = /\s*[[(]\s*prova(?:\s*por)?\s*[:=]?\s*(tela|api|c[óo]digo)\s*[\])]\s*$/i

/**
 * Lê o documento colado depois do `/exec-spec` nos campos de `escrever_spec` e confere tudo o que dá para conferir ANTES de qualquer
 * efeito (nada é gravado aqui). `ok: false` traz a lista dos problemas: documento fora do padrão, campo obrigatório ausente ou validação
 * de conteúdo que reprova (`validarEntradaDaSpec`, com os mesmos tetos que a PO enfrenta). A ponte entrega a lista à PO.
 *
 * Os problemas são de dois tipos (21/11): de ABERTURA (documento vazio, título, objetivo, tipo e porte ausentes ou inexistentes) barram
 * qualquer perfil; os DA SPEC (o resto) só barram o perfil com PO, porque no sem PO a plataforma não grava a SPEC — vão em `ignorados`.
 */
export function lerSpecPronta(documento: string): LeituraDaSpec {
  // Dois tipos de problema, na ordem em que aparecem: o de ABERTURA barra qualquer perfil (sem título, objetivo e perfil a plataforma nem
  // consegue abrir a atividade); o da SPEC só importa a quem a plataforma grava a SPEC (perfil com PO) — no perfil sem PO a Arquiteta escreve
  // a SPEC e o plano, e o do documento é só o pedido.
  const todos: Array<{ texto: string; deAbertura: boolean }> = []
  const deAbertura = (texto: string): void => void todos.push({ texto, deAbertura: true })
  const daSpec = (texto: string): void => void todos.push({ texto, deAbertura: false })
  const avisos: string[] = []
  const linhas = String(documento ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
  let i = linhas.findIndex((l) => l.trim())
  if (i < 0) return { ok: false, motivo: 'nao-reconhecido', problemas: ['o documento está vazio'] }

  // O título: a primeira linha, com ou sem `# ` — a menos que ela já seja o cabeçalho de uma seção (documento sem título).
  const primeira = linhas[i]!.trim()
  const cabPrimeira = cabecalhoDaLinha(primeira)
  let titulo = ''
  if (cabPrimeira?.chave)
    deAbertura(
      `sem título: o documento começa em "${cabPrimeira.nome}"; a primeira linha tem de ser o título da atividade ("# Título").`
    )
  else {
    titulo = primeira
      .replace(/^#\s+/, '')
      .replace(/\*\*|__/g, '')
      .trim()
    i++
  }
  if (titulo && (titulo.length < 3 || titulo.length > 140))
    deAbertura(`título com ${titulo.length} caracteres: de 3 a 140, curto e concreto.`)

  // Fatia em seções. O que vem antes da primeira seção reconhecida é texto solto (problema), exceto linhas em branco.
  const secoes: Record<string, string[]> = {}
  let atual: string | null = null
  let cerca = false
  const soltas: string[] = []
  for (; i < linhas.length; i++) {
    const l = linhas[i]!
    if (/^\s*```/.test(l)) cerca = !cerca
    const cab = cerca ? null : cabecalhoDaLinha(l)
    if (cab && cab.marcado && !cab.chave) {
      daSpec(
        `seção "${cab.nome}" não reconhecida (as do padrão: Objetivo, O pedido, Escopo/Dentro/Fora, Decisões já tomadas, Como saber que ficou certo, Experiência, Perguntas para a Arquiteta, Ambiente).`
      )
      atual = null
      continue
    }
    if (cab?.chave) {
      atual = cab.chave
      if (!secoes[atual]) secoes[atual] = []
      continue
    }
    if (atual) secoes[atual]!.push(l)
    else if (l.trim()) soltas.push(l.trim())
  }
  if (soltas.length)
    daSpec(
      `texto fora de qualquer seção: "${soltas[0]!.slice(0, 80)}${soltas[0]!.length > 80 ? '…' : ''}".`
    )
  if (secoes['em-aberto'])
    daSpec(
      'a seção "Perguntas em aberto" não vale numa SPEC pronta: uma SPEC aprovada não tem pergunta em aberto (o como vai em "Perguntas para a Arquiteta").'
    )
  if (secoes.escopo?.some((l) => l.trim()))
    daSpec('há texto solto em "Escopo": ponha-o em "Dentro" ou "Fora".')

  const objetivo = paragrafo(secoes.objetivo ?? [])
  if (!objetivo) deAbertura('falta a seção "Objetivo" (obrigatória).')
  const dentro = itensDe(secoes.dentro ?? [])
  if (!dentro.length) daSpec('falta o "Dentro" do Escopo (ao menos um item).')
  const fora = itensDe(secoes.fora ?? []).filter((x) => !/^(nada|nenhuma?)\b[.!]?$/i.test(x))
  const decisoes = itensDe(secoes.decisoes ?? [])
  const perguntas = itensDe(secoes.perguntas ?? [])
  const pedido = paragrafo(secoes.pedido ?? [])
  const contextoDaSecao = paragrafo(secoes.contexto ?? [])

  // Os critérios: "C1: quando…". Sem nenhum identificador a plataforma numera por posição (compatibilidade do padrão); misturar é problema.
  const brutosDosCriterios = itensDe(secoes.criterios ?? [])
  if (!brutosDosCriterios.length)
    daSpec('falta "Como saber que ficou certo" (obrigatória) com ao menos um critério.')
  const comId = brutosDosCriterios.map((b) => /^C(\d+)\s*[:.)\-–—]\s*([\s\S]+)$/i.exec(b))
  const algumComId = comId.some(Boolean)
  if (algumComId && comId.some((m) => !m))
    daSpec('os critérios misturam itens com "Cn:" e sem: todos levam o identificador (C1, C2…).')
  const experiencia = lerExperiencia(secoes.experiencia ?? [])
  if ((secoes.experiencia ?? []).some((l) => l.trim()) && !experiencia)
    daSpec(
      'a Experiência não traz nenhum dos rótulos do padrão (Fluxo:, O que ela lê:, O que muda em cada tela:, Cenários:).'
    )
  const criterios: NonNullable<EntradaEscreverSpec['criterios']> = []
  const provaPorDeduzida: SpecLida['provaPorDeduzida'] = []
  brutosDosCriterios.forEach((b, n) => {
    const m = comId[n]
    let texto = (m ? m[2]! : b).replace(/\s+/g, ' ').trim()
    const id = m ? `C${Number(m[1])}` : `C${n + 1}`
    const explicita = RE_PROVA_EXPLICITA.exec(texto)
    let provaPor: string
    const cenario = experiencia?.cenarios.get(id)
    if (explicita) {
      provaPor = explicita[1]!.toLowerCase().replace('ó', 'o')
      texto = texto.replace(RE_PROVA_EXPLICITA, '').trim()
    } else {
      const d = deduzirProva(texto, cenario)
      provaPor = d.provaPor
      // TRAVA: critério que fala de tela e ficaria como código por falta de cenário abriria a atividade PULANDO a QA. Quem decide é a PO.
      if (d.falaDeTela)
        daSpec(
          `${id} fala de tela (o que a pessoa vê ou faz) e não tem cenário na Experiência, então ficaria como critério de código e a QA não o provaria: acrescente o cenário ("${id}: quando …, então …") ou marque "(prova: codigo)" se é mesmo de código.`
        )
      provaPorDeduzida.push({
        id,
        provaPor,
        porque: d.porque,
        ...(d.pareceDeTelaOuApi ? { pareceDeTelaOuApi: true } : {})
      })
    }
    criterios.push({ id, texto, provaPor, ...(cenario ? { cenario } : {}) })
  })
  for (const id of experiencia?.cenarios.keys() ?? [])
    if (!criterios.some((c) => c.id === id))
      daSpec(`a Experiência traz um cenário de "${id}", e a SPEC não tem esse critério.`)

  // Ambiente (opcional): `chave: valor`, uma por linha.
  const chaves: Record<string, string> = {}
  for (const l of secoes.ambiente ?? []) {
    const m = /^\s*(?:[-*•]\s*)?([A-Za-zÀ-ú ]{2,20}?)\s*:\s*(.+?)\s*$/.exec(l)
    if (m) chaves[sem(m[1]!)] = m[2]!.replace(/^`|`$/g, '').trim()
    else if (l.trim()) avisos.push(`linha de "Ambiente" ignorada: "${l.trim().slice(0, 60)}".`)
  }
  // Tipo e porte NÃO têm padrão: eles decidem o fluxo inteiro (PO ou não, QA, teto de fases, custo), e nenhuma regra os reproduziu nas 28
  // atividades reais (a PO escolheu desenvolvimento médio em 16, desenvolvimento pequeno em 2, documentação em 8, verificação em 1; o que
  // está no "Dentro" não separa uma da outra). Sem os dois no "Ambiente" do documento, a PO decide como hoje.
  const tipoDito = chaves.tipo ? sem(chaves.tipo) : ''
  const porteDito = chaves.porte ? sem(chaves.porte) : ''
  const perfilIndeterminado = !chaves.tipo || !chaves.porte
  if (perfilIndeterminado)
    deAbertura(
      `tipo ou porte não determinado: o documento não diz ${!chaves.tipo && !chaves.porte ? 'um nem outro' : !chaves.tipo ? 'o tipo' : 'o porte'} no "Ambiente" ("tipo: desenvolvimento" e "porte: medio", por exemplo). Quem escolhe é a PO.`
    )
  else {
    if (!(TIPOS_DA_SPEC as readonly string[]).includes(tipoDito))
      deAbertura(`tipo "${chaves.tipo}" não existe (${TIPOS_DA_SPEC.join(', ')}).`)
    if (!(PORTES_DA_SPEC as readonly string[]).includes(porteDito))
      deAbertura(`porte "${chaves.porte}" não existe (${PORTES_DA_SPEC.join(', ')}).`)
  }
  for (const k of Object.keys(chaves))
    if (!['ambiente', 'branch', 'tipo', 'porte'].includes(k))
      avisos.push(`a chave "${k}" de "Ambiente" não é lida (valem ambiente, branch, tipo e porte).`)

  // Contrato (opcional): "muda: sim|não" e "o que: …".
  let contrato: ContratoLido | undefined
  if (secoes.contrato?.some((l) => l.trim())) {
    const t = secoes.contrato.join('\n')
    const muda = /muda[^:\n]*:\s*(sim|n[aã]o|true|false)/i.exec(t)?.[1]
    const oQue = /o que[^:\n]*:\s*(.+)/i.exec(t)?.[1]?.trim()
    if (!muda) daSpec('a seção "Contrato" não diz "muda: sim" ou "muda: não".')
    else contrato = { muda: /^(sim|true)$/i.test(muda), ...(oQue ? { oQue } : {}) }
  }

  const contexto = [pedido ? `O pedido do Jean: ${pedido}` : '', contextoDaSecao]
    .filter(Boolean)
    .join('\n\n')
  const entrada: EntradaEscreverSpec = {
    objetivo,
    ...(contexto ? { contexto } : {}),
    dentro,
    fora,
    ...(experiencia &&
    (experiencia.fluxo.length || experiencia.textos.length || experiencia.muda.length)
      ? {
          experiencia: {
            fluxo: experiencia.fluxo,
            textos: experiencia.textos,
            muda: experiencia.muda
          }
        }
      : {}),
    criterios,
    decidiSozinha: decisoes,
    perguntasParaArquiteta: perguntas,
    ...(contrato ? { contrato } : {})
  }

  const problemas = todos.map((t) => t.texto)
  const problemasDeAbertura = todos.filter((t) => t.deAbertura)

  // O PERFIL vem ANTES dos problemas da SPEC: só desenvolvimento médio ou grande tem PO. Outro perfil não é problema do documento: a PO nem
  // existiria, e a Arquiteta segue. Medido em 21/11 nas 28 SPECs reais de `/exec-spec`: 11 eram de perfil sem PO e a regra que só serve a
  // quem grava a SPEC (a trava da tela, em 27 das 28) as derrubava na PO à toa.
  if (
    !problemasDeAbertura.length &&
    semPoPeloPerfil({ tipo: tipoDito, porte: porteDito } as Parameters<typeof semPoPeloPerfil>[0])
  ) {
    const ignorados = todos.filter((t) => !t.deAbertura).map((t) => t.texto)
    return {
      ok: false,
      motivo: 'perfil-sem-po',
      abertura: {
        titulo,
        objetivo,
        tipo: tipoDito,
        porte: porteDito,
        ...(chaves.ambiente ? { ambiente: chaves.ambiente } : {}),
        ...(chaves.branch ? { branch: chaves.branch } : {})
      },
      problemas: [
        `o documento diz tipo ${tipoDito}, porte ${porteDito}: esse perfil não tem PO (SPEC e plano num ok só, da Arquiteta).`
      ],
      ...(ignorados.length ? { ignorados } : {}),
      // Medido em 21/11 (primeira atividade real aberta pela passagem, documento 100% no padrão): a Arquiteta redigitou a SPEC inteira em 10
      // chamadas de `registrar_atividade` (uma recusada por tamanho). Sem problema nenhum no documento, a ponte grava a SPEC dele.
      ...(ignorados.length
        ? {}
        : {
            spec: {
              titulo,
              entrada,
              tipo: tipoDito as SpecLida['tipo'],
              porte: porteDito as SpecLida['porte'],
              ...(chaves.ambiente ? { ambiente: chaves.ambiente } : {}),
              ...(chaves.branch ? { branch: chaves.branch } : {}),
              ...(contrato ? { contrato } : {}),
              provaPorDeduzida,
              avisos
            }
          })
    }
  }

  // Perfil com PO (ou indeterminado) e o documento torto: a lista de problemas já é o ponto de partida da PO.
  if (problemas.length)
    return {
      ok: false,
      motivo:
        perfilIndeterminado && problemas.length === 1 ? 'perfil-indeterminado' : 'nao-reconhecido',
      problemas
    }

  // As MESMAS validações de conteúdo da PO. O vocabulário do pedido é o título e o objetivo, como em `escrever_spec`; as decisões são do
  // Jean (`decisoesDoJean`), então a régua "a PO não decide estrutura" não vale — ver o comentário em `validarEntradaDaSpec`.
  const v = validarEntradaDaSpec(entrada, `${titulo}\n${objetivo}`, { decisoesDoJean: true, tipo: tipoDito })
  if (!v.ok) return { ok: false, motivo: 'validacao', problemas: v.problemas }
  return {
    ok: true,
    spec: {
      titulo,
      entrada: v.entrada,
      tipo: tipoDito as SpecLida['tipo'],
      porte: porteDito as SpecLida['porte'],
      ...(chaves.ambiente ? { ambiente: chaves.ambiente } : {}),
      ...(chaves.branch ? { branch: chaves.branch } : {}),
      ...(contrato ? { contrato } : {}),
      provaPorDeduzida,
      avisos: [...avisos, ...v.avisos]
    }
  }
}

// --- as três chamadas ----------------------------------------------------------------------------------------------------------------

/** O que a PO faria com o documento, em três chamadas de ferramenta: os argumentos de `iniciar_atividade`, `escrever_spec` e `aprovar_spec`. */
export function chamadasDaPassagem(
  spec: SpecLida,
  projeto: { multiRepo: boolean }
): {
  iniciar: Record<string, unknown>
  escrever: EntradaEscreverSpec
  aprovar: Record<string, unknown>
} {
  const e = spec.entrada
  const titulo = spec.titulo
  const iniciar = {
    titulo,
    objetivo: e.objetivo,
    tipo: spec.tipo,
    porte: spec.porte,
    ...(spec.ambiente ? { ambiente: spec.ambiente } : {}),
    ...(spec.branch ? { branch: spec.branch } : {})
  }
  // O cartão diz o que a plataforma DEDUZIU (o documento não diz por onde cada critério se prova) e, em separado, os que ficaram como código
  // mesmo parecendo de tela ou API: sem cenário na Experiência a plataforma não manda critério à QA (é a regra de `validarEntradaDaSpec`).
  const parecem = spec.provaPorDeduzida.filter((d) => d.pareceDeTelaOuApi).map((d) => d.id)
  const deduzidos = spec.provaPorDeduzida.length
    ? ` Por onde cada critério se prova: o documento não disse, e a plataforma deduziu (${spec.provaPorDeduzida.map((d) => `${d.id} ${d.provaPor}`).join(', ')}): critério com cenário na Experiência é de tela ou API, sem cenário é de código (review final).` +
      `${parecem.length ? ` ${parecem.join(', ')} parece${parecem.length > 1 ? 'm' : ''} de tela ou API e ficou${parecem.length > 1 ? 'ram' : ''} como código: para a QA provar, devolva a SPEC com o cenário (ou "(prova: tela)").` : ''}`
    : ''
  const aprovar = {
    dentro: e.dentro ?? [],
    fora: e.fora?.length ? e.fora : ['nada'],
    // O cartão rotula este campo "o que eu decidi por conta própria": as decisões aqui são do Jean, e o prefixo diz isso.
    decisoes: (e.decidiSozinha ?? []).length
      ? (e.decidiSozinha ?? []).map((d) => `Do Jean, na SPEC (não reabrir): ${d}`)
      : ['nada'],
    discovery_lido: [
      'O documento que o Jean mandou no /exec-spec, lido pela plataforma sem modelo (a PO não leu o código nem a tela).'
    ],
    discovery_nao_verificado: [
      `A plataforma não olhou a tela, a API nem o código: o que a SPEC afirma do produto de hoje é do Jean, e a Arquiteta confere no plano.${deduzidos}`
    ],
    criterios_prova: e.criterios.map((c) => ({ id: c.id, provaPor: c.provaPor })),
    // Projeto de vários repositórios: a declaração de contrato é obrigatória no gate e a PO (aqui, a passagem) não procura consumidores — a
    // Arquiteta confirma no plano (`confirmar_pela_arquiteta`, a regra da PO, mantida: protege conteúdo). Sem o documento dizer, `muda: false`
    // com essa ressalva, que a Arquiteta é obrigada a conferir procurando (a procura é obrigatória mesmo com `false` quando vem da PO).
    ...(projeto.multiRepo
      ? {
          contrato: {
            muda: spec.contrato?.muda ?? false,
            o_que:
              spec.contrato?.oQue ??
              'a SPEC pronta do Jean não declara contrato: a Arquiteta procura os consumidores no plano e corrige se houver',
            confirmar_pela_arquiteta: true
          }
        }
      : {}),
    fraseParaOJean: `A SPEC "${titulo.slice(0, 80)}" chegou pronta do Jean e está no cartão esperando o ok dele.`
  }
  return { iniciar, escrever: e, aprovar }
}

// --- a SPEC do dono no perfil sem PO ---------------------------------------------------------------------------------------------------

/** O que `registrar_atividade` recebe, uma chamada por seção, na ordem em que a Arquiteta as grava. */
export type RegistroDaSpec = { secao: string; texto: string }

/**
 * Os registros que gravam o SPEC.md do documento pelo caminho da Arquiteta (`registrar_atividade`, seções "SPEC — escopo", "SPEC — decisoes",
 * "SPEC — criterios", "SPEC — experiencia", "SPEC — contexto", "SPEC — perguntas"; o "Objetivo" já nasce em `iniciar_atividade`). O corpo de
 * cada seção sai de `gerarSpecMd`, o mesmo formato que os leitores já entendem, para não haver segundo formato.
 *
 * Valida TUDO antes da primeira gravação: `registrar_atividade` acrescenta ao arquivo e não desfaz, então tamanho acima do teto da seção
 * ou critério que o leitor não reconheceria devolvem `ok: false` e nada é gravado (nunca SPEC pela metade). Nunca corta o texto do dono.
 *
 * O perfil sem PO não tem campo de prova por critério (ela vai em `definir_fases`/`atende`): a marca "(prova: …)" que o dono escreveu fica no
 * texto do critério; a deduzida pela plataforma não entra, porque o dono não a escreveu.
 *
 * "contexto" vem DEPOIS dos critérios de propósito: uma seção sem nome de parte que fala de "critério" é recusada antes de a atividade ter
 * critérios (guarda de `registrar_atividade`).
 */
export function registrosDaSpecSemPo(
  spec: SpecLida
): { ok: true; registros: RegistroDaSpec[] } | { ok: false; porque: string } {
  const e = spec.entrada
  const deduzidos = new Set(spec.provaPorDeduzida.map((d) => d.id))
  const entrada: EntradaEscreverSpec = {
    ...e,
    decidiSozinha: (e.decidiSozinha ?? []).map((d) => `Do Jean, na SPEC (não reabrir): ${d}`),
    criterios: e.criterios.map((c) => ({
      ...c,
      texto: deduzidos.has(c.id) ? c.texto : `${c.texto} (prova: ${c.provaPor})`
    }))
  }
  const blocos = new Map<string, string>()
  for (const parte of gerarSpecMd(spec.titulo, entrada).split(/^## /m).slice(1)) {
    const [cab, ...resto] = parte.split('\n')
    blocos.set(cab!.trim(), resto.join('\n').trim())
  }
  const registros: RegistroDaSpec[] = []
  const poe = (secao: string, cabecalho: string, prefixo = ''): void => {
    const corpo = blocos.get(cabecalho)
    if (corpo) registros.push({ secao, texto: `${prefixo}${corpo}` })
  }
  poe('SPEC — escopo', 'Escopo')
  poe('SPEC — decisoes', 'Decidi sozinha')
  poe('SPEC — criterios', 'Como saber que ficou certo', '### Como saber que ficou certo\n')
  poe('SPEC — experiencia', 'Experiência')
  poe('SPEC — contexto', 'Contexto')
  poe('SPEC — perguntas', 'Perguntas para a Arquiteta')
  const teto = TETOS_DOS_AGENTES.secaoDoRegistro
  for (const r of registros)
    if (r.texto.length > teto)
      return { ok: false, porque: `a seção "${r.secao}" tem ${r.texto.length} caracteres e o limite é ${teto}` }
  const criterios = registros.find((r) => r.secao === 'SPEC — criterios')
  const lidos = criterios ? extrairCriteriosDoRegistro(criterios.secao, criterios.texto).map((c) => c.id).join() : ''
  if (lidos !== e.criterios.map((c) => c.id).join())
    return { ok: false, porque: 'os critérios não saem no formato que o leitor do SPEC.md reconhece' }
  return { ok: true, registros }
}

/** O que a Arquiteta lê no começo da perna quando a passagem gravou a SPEC do dono. */
export const BLOCO_DA_SPEC_JA_GRAVADA =
  'O Jean abriu com /exec-spec e a SPEC dele já está gravada como ele escreveu (SPEC.md). Não regrave nem reescreva a SPEC: leia, faça o discovery e escreva o plano. Se algo da SPEC impedir o plano, diga no cartão em vez de mudar o texto dele.'

// --- o que a PO recebe quando a passagem não fecha ----------------------------------------------------------------------------------------

/**
 * O bloco que vai DEPOIS da abertura da PO quando a passagem não abriu (ou abriu pela metade): a lista dos problemas é o ponto de partida,
 * e o texto diz o que JÁ foi feito (se a atividade já abriu, ela não abre outra). Sem isso a PO recomeçaria do pedido, como sempre.
 */
export function blocoParaAPo(o: {
  motivo: string
  problemas: string[]
  jaAbriu: boolean
  jaGravouASpec: boolean
  devolucao?: string
}): string {
  const lista = o.problemas.length
    ? `\n\n${o.problemas.map((p, n) => `${n + 1}. ${p}`).join('\n')}`
    : ''
  const estado = o.jaGravouASpec
    ? 'A atividade JÁ está aberta e a SPEC do Jean JÁ foi gravada como ele a escreveu (spec-proposta.json e SPEC.md). Não abra outra atividade e não reescreva do zero.'
    : o.jaAbriu
      ? 'A atividade JÁ está aberta (iniciar_atividade foi chamado pela plataforma com o título e o objetivo do documento): não abra outra. A SPEC ainda NÃO foi gravada.'
      : 'Nada foi gravado: a atividade ainda não foi aberta.'
  return (
    `**O Jean abriu esta atividade com /exec-spec e uma SPEC pronta.** A plataforma tentou passá-la direto, sem você (leu o documento, conferiu com as regras de escrever_spec e levaria ao cartão do ok), e parou: ${o.motivo}. ${estado}` +
    `${lista}` +
    `${o.devolucao ? `\n\n${o.devolucao}` : ''}` +
    '\n\nA SPEC é do Jean: a lista acima é o ponto de partida, o que vale é o que ele escreveu — corrija só o que a lista aponta (corte para caber nos tetos, complete o campo que falta, escolha o `provaPor` que o documento não disse) e siga o fluxo de sempre (escrever_spec e aprovar_spec). Não acrescente discovery nem reinterprete o pedido.'
  )
}
