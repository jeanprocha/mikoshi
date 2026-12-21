/**
 * G.29 (docs/PLANO-G29.md §3) — os ARQUIVOS DE PASSAGEM da pasta da atividade.
 *
 * Princípio 2 do desenho: um agente nunca sabe o que o outro pensou, sabe o que o outro ESCREVEU. Cada agente entra
 * lendo arquivos e sai gravando arquivos; o que o harness lê é JSON com esquema, o que o Jean lê é markdown. Este módulo é
 * o único lugar que sabe o formato desses arquivos — leitura, validação e escrita —, para a ponte, as ferramentas e a
 * plataforma web andarem em paralelo sem cada uma reinventar o esquema (a divergência entre quem escreve e quem lê é
 * exatamente a segunda história sobre o ciclo que a §0.3.2 proíbe).
 *
 * Os seis (formatos fixados em PLANO-G29 §3, não os mude aqui sem mudar lá):
 *   spec.json · plano.json · fases/achados.jsonl · triagem.json · qa.json + QA.md · pendencias.json
 *
 * Regras que valem para todos:
 *  - A pasta entra como ARGUMENTO. Nada aqui sabe onde ficam `~/atividades` e `~/backlog`: quem chama passa `a.pasta`.
 *  - Escrita atômica (arquivo temporário + `rename`). A web e o vigia leem estes arquivos enquanto o agente escreve; um
 *    JSON pela metade lido por quem não pode esperar é um erro que só aparece de madrugada.
 *  - Escrever VALIDA antes: o formato inválido é recusado com a frase que diz o que consertar (a recusa reparadora das
 *    ferramentas), e o arquivo antigo fica intacto. Ler também valida — um arquivo editado à mão que não bate com o
 *    esquema volta como erro legível, nunca como `undefined` que estoura três funções adiante.
 *  - Ids sequenciais por arquivo: `a-N` (achados), `t-N` (triagens), `p-N` (pendências). Sequencial e não aleatório porque
 *    o Jean e a Arquiteta citam o id em prosa ("o a-7 vira a fase 9") e porque o teste consegue prever o próximo.
 *  - Funções que decidem algo (validar, gerar o markdown, calcular o próximo id) são puras; só as que tocam o disco usam `fs`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

// ---------------------------------------------------------------------------------------------------------------------
// Infraestrutura comum
// ---------------------------------------------------------------------------------------------------------------------

export const ARQUIVO_SPEC_JSON = 'spec.json'
export const ARQUIVO_PLANO_JSON = 'plano.json'
export const ARQUIVO_ACHADOS = join('fases', 'achados.jsonl')
export const ARQUIVO_TRIAGEM = 'triagem.json'
export const ARQUIVO_QA_JSON = 'qa.json'
export const ARQUIVO_QA_MD = 'QA.md'
export const ARQUIVO_PENDENCIAS = 'pendencias.json'

/** Sucesso com o valor, ou a frase de recusa — o formato que as ferramentas já usam para devolver o erro reparador. */
export type Resultado<T> = { ok: true; valor: T } | { ok: false; erro: string }

const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro })
const sucesso = <T>(valor: T): { ok: true; valor: T } => ({ ok: true, valor })

/**
 * Escrita atômica: grava num arquivo ao lado e troca por `rename`. No mesmo diretório de propósito — `rename` entre
 * discos diferentes não é atômico, e o temporário precisa morar onde o destino mora. Se a escrita falha, o temporário é
 * apagado e o arquivo antigo fica como estava.
 */
export function escreverAtomico(caminho: string, conteudo: string): void {
  mkdirSync(dirname(caminho), { recursive: true })
  const temporario = `${caminho}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(temporario, conteudo, 'utf8')
    renameSync(temporario, caminho)
  } catch (err) {
    try {
      rmSync(temporario, { force: true })
    } catch {
      /* o erro que importa é o da escrita */
    }
    throw err
  }
}

function lerTexto(caminho: string): string | null {
  try {
    return existsSync(caminho) ? readFileSync(caminho, 'utf8') : null
  } catch {
    return null
  }
}

/** Lê e interpreta um JSON da pasta. `null` = o arquivo não existe (não é erro: o agente anterior pode não ter chegado). */
function lerJson(pasta: string, arquivo: string): Resultado<unknown | null> {
  const texto = lerTexto(join(pasta, arquivo))
  if (texto === null) return sucesso(null)
  try {
    return sucesso(JSON.parse(texto))
  } catch {
    return falha(`${arquivo} não é um JSON válido — releia o arquivo e regrave-o inteiro pela ferramenta, sem editar à mão`)
  }
}

type Obj = Record<string, unknown>
const ehObjeto = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const ehTexto = (x: unknown, minimo = 1): x is string => typeof x === 'string' && x.trim().length >= minimo
const ehInteiroPositivo = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1
const ehListaDeTexto = (x: unknown): x is string[] => Array.isArray(x) && x.every((t) => typeof t === 'string')
const aparar = (s: string, max: number): string => s.trim().slice(0, max)

/** O próximo id de uma sequência (`a-7` → `a-8`): o MAIOR já usado mais um, não a contagem — um id apagado nunca é reaproveitado. */
export function proximoId(prefixo: 'a' | 't' | 'p', existentes: readonly string[]): string {
  let maior = 0
  for (const id of existentes) {
    const m = new RegExp(`^${prefixo}-(\\d+)$`).exec(id)
    if (m) maior = Math.max(maior, Number(m[1]))
  }
  return `${prefixo}-${maior + 1}`
}

const RE_ID_CRITERIO = /^C\d+$/
const RE_ID_PENDENCIA = /^p-\d+$/
const RE_ID_ACHADO = /^a-\d+$/

export const NIVEIS_DE_ACHADO = ['bloqueia', 'corrige', 'endurece', 'nit'] as const
export type NivelDeAchado = (typeof NIVEIS_DE_ACHADO)[number]
const ehNivel = (x: unknown): x is NivelDeAchado => typeof x === 'string' && (NIVEIS_DE_ACHADO as readonly string[]).includes(x)

// ---------------------------------------------------------------------------------------------------------------------
// spec.json — escrito por `aprovar_spec`, lido por todos
// ---------------------------------------------------------------------------------------------------------------------

export const PROVAS_POR = ['tela', 'api', 'codigo'] as const
export type ProvaPor = (typeof PROVAS_POR)[number]
// Cópia de TIPOS_ATIVIDADE/PORTES_ATIVIDADE (atividades.ts): este módulo não importa `atividades.ts` para não levar o
// serviço inteiro a quem só quer ler um JSON; o teste seco confere as listas contra as originais.
export const TIPOS_DA_SPEC = ['investigacao', 'verificacao', 'documentacao', 'desenvolvimento'] as const
export const PORTES_DA_SPEC = ['pequeno', 'medio', 'grande'] as const

export type CriterioDaSpec = { id: string; texto: string; provaPor: ProvaPor }
export type SpecJson = {
  tipo: (typeof TIPOS_DA_SPEC)[number]
  porte: (typeof PORTES_DA_SPEC)[number]
  objetivo: string
  dentro: string[]
  fora: string[]
  criterios: CriterioDaSpec[]
  /**
   * `muda` é o que o harness lê; o resto (o que muda e quem confirma) é da declaração de contrato da SPEC e passa adiante.
   * REIN 27/10 23:57: a PO não tem `procurar_consumidores`, então ela declara `confirmarPelaArquiteta` e o gate grava
   * `pendenteDeConsumidores: true`; a Arquiteta completa em `aprovar_plano` (o pendente some e entram `nasceEm` e `consumidores`).
   */
  contrato: {
    muda: boolean
    oQue?: string
    confirmarPelaArquiteta?: boolean
    pendenteDeConsumidores?: boolean
    nasceEm?: string
    consumidores?: { repositorio: string; onde: string; comoProcurei: string }[]
  }
  decidiSozinha: { tema: string; decisao: string; porque: string }[]
  /**
   * G.29 melhorias por agente, bloco 4 (item 15): o texto da seção "Experiência" do `SPEC.md` — o fluxo do usuário passo a passo, os
   * textos que ele lê, o que muda em cada tela e um cenário por critério. A PO a escreve quando algum critério é `tela` ou `api`
   * (`aprovar_spec` exige); é o que a Arquiteta lê para planejar e o que a QA prova. Ausente na atividade sem PO ou sem tela/API.
   */
  experiencia?: string
  /** Item 14: o "como" que a PO deixou para a Arquiteta decidir (seção "Perguntas para a Arquiteta" do `SPEC.md`), em vez de decidi-lo. */
  perguntasParaArquiteta?: string[]
  /**
   * 21/12: as decisões do time (registradas nos comentários do card do Azure) que valem para esta atividade, citadas pela PO com a origem
   * `(decisão de <nome>, card <número>, DD/MM/AAAA)`. A fase do plano que existe por causa de uma delas cita a origem, e o review final confere
   * o diff contra cada uma. `origem: "nenhuma"` (um item só) diz que nenhuma decisão do card se aplica, e `texto` diz por quê.
   */
  decisoesDoTime?: { origem: string; texto: string }[]
  /**
   * 15/11 (avaliação de 14/11, foco 1.1): `escrever_spec` grava o spec.json ANTES do ok e gera o SPEC.md dele. `origem` marca isso, e o
   * `aprovar_spec` passa a conferir pelo JSON em vez de reler o SPEC.md por regex. `specMd` guarda o tamanho e o hash do texto gerado: uma
   * edição manual do SPEC.md depois muda o prefixo, e a ferramenta avisa. Antes do ok, `aprovadaEm` é só a hora da escrita.
   */
  origem?: 'escrever_spec'
  specMd?: { sha256: string; chars: number }
  aprovadaEm: string
}

/**
 * `provaPor` é obrigatório por critério quando há PO; sem PO a ferramenta infere `codigo` e AVISA (PLANO-G29 §3). A
 * regra mora aqui porque é a mesma para `aprovar_spec` e para qualquer reescrita da SPEC: o que decide se a QA existe é
 * este campo, e um critério sem ele não pode ficar "talvez tela".
 */
export function completarProvaPor(
  criterios: ReadonlyArray<{ id: string; texto: string; provaPor?: string }>,
  comPo: boolean
): Resultado<{ criterios: CriterioDaSpec[]; avisos: string[] }> {
  const saida: CriterioDaSpec[] = []
  const semProva: string[] = []
  for (const c of criterios) {
    if (c.provaPor === undefined || c.provaPor === null || c.provaPor === '') {
      semProva.push(c.id)
      saida.push({ id: c.id, texto: c.texto, provaPor: 'codigo' })
    } else if ((PROVAS_POR as readonly string[]).includes(c.provaPor)) {
      saida.push({ id: c.id, texto: c.texto, provaPor: c.provaPor as ProvaPor })
    } else {
      return falha(`o critério ${c.id} diz provaPor "${c.provaPor}" — as opções são tela, api ou codigo (por onde alguém que não leu o código provaria que ficou certo)`)
    }
  }
  if (semProva.length && comPo) {
    return falha(
      `faltou provaPor em ${semProva.join(', ')} — com PO, cada critério diz por onde se prova: tela, api ou codigo. É esse campo que decide se a QA existe e o que ela testa.`
    )
  }
  return sucesso({
    criterios: saida,
    avisos: semProva.length ? [`sem PO: provaPor de ${semProva.join(', ')} assumido como "codigo" (só se prova lendo o código)`] : []
  })
}

export function validarSpec(x: unknown): Resultado<SpecJson> {
  const a = 'spec.json'
  if (!ehObjeto(x)) return falha(`${a}: precisa ser um objeto JSON`)
  if (!(TIPOS_DA_SPEC as readonly string[]).includes(x.tipo as string)) return falha(`${a}: "tipo" precisa ser ${TIPOS_DA_SPEC.join(', ')}`)
  if (!(PORTES_DA_SPEC as readonly string[]).includes(x.porte as string)) return falha(`${a}: "porte" precisa ser ${PORTES_DA_SPEC.join(', ')}`)
  if (!ehTexto(x.objetivo, 5)) return falha(`${a}: "objetivo" precisa ser uma frase (o que o Jean quer, não como fazer)`)
  if (!ehListaDeTexto(x.dentro)) return falha(`${a}: "dentro" precisa ser uma lista de textos`)
  if (!ehListaDeTexto(x.fora)) return falha(`${a}: "fora" precisa ser uma lista de textos (use [] se nada ficou de fora)`)
  if (!Array.isArray(x.criterios)) return falha(`${a}: "criterios" precisa ser uma lista`)
  const criterios: CriterioDaSpec[] = []
  const vistos = new Set<string>()
  for (const [i, c] of x.criterios.entries()) {
    if (!ehObjeto(c)) return falha(`${a}: criterios[${i}] precisa ser um objeto { id, texto, provaPor }`)
    if (typeof c.id !== 'string' || !RE_ID_CRITERIO.test(c.id)) return falha(`${a}: criterios[${i}].id precisa ser C1, C2… (veio ${JSON.stringify(c.id)})`)
    if (vistos.has(c.id)) return falha(`${a}: o critério ${c.id} aparece duas vezes`)
    vistos.add(c.id)
    if (!ehTexto(c.texto, 3)) return falha(`${a}: criterios[${i}].texto (${c.id}) precisa ser uma frase "quando X, então Y"`)
    if (!(PROVAS_POR as readonly string[]).includes(c.provaPor as string)) return falha(`${a}: criterios[${i}].provaPor (${c.id}) precisa ser tela, api ou codigo`)
    criterios.push({ id: c.id, texto: c.texto.trim(), provaPor: c.provaPor as ProvaPor })
  }
  if (!ehObjeto(x.contrato) || typeof x.contrato.muda !== 'boolean') return falha(`${a}: "contrato" precisa ser { "muda": true|false }`)
  const contrato: SpecJson['contrato'] = { muda: x.contrato.muda }
  if (typeof x.contrato.oQue === 'string') contrato.oQue = x.contrato.oQue
  if (typeof x.contrato.confirmarPelaArquiteta === 'boolean') contrato.confirmarPelaArquiteta = x.contrato.confirmarPelaArquiteta
  // Opcionais da confirmação pela Arquiteta (REIN 27/10): spec.json de antes continua válido; presente com o tipo errado é erro.
  if (x.contrato.pendenteDeConsumidores !== undefined) {
    if (typeof x.contrato.pendenteDeConsumidores !== 'boolean') return falha(`${a}: "contrato.pendenteDeConsumidores" precisa ser true ou false`)
    contrato.pendenteDeConsumidores = x.contrato.pendenteDeConsumidores
  }
  if (x.contrato.nasceEm !== undefined) {
    if (typeof x.contrato.nasceEm !== 'string') return falha(`${a}: "contrato.nasceEm" precisa ser o nome do repositório onde a mudança nasce`)
    contrato.nasceEm = x.contrato.nasceEm
  }
  if (x.contrato.consumidores !== undefined) {
    if (!Array.isArray(x.contrato.consumidores)) return falha(`${a}: "contrato.consumidores" precisa ser uma lista { repositorio, onde, comoProcurei }`)
    const consumidores: NonNullable<SpecJson['contrato']['consumidores']> = []
    for (const [i, c] of x.contrato.consumidores.entries()) {
      if (!ehObjeto(c) || typeof c.repositorio !== 'string' || typeof c.onde !== 'string' || typeof c.comoProcurei !== 'string') {
        return falha(`${a}: contrato.consumidores[${i}] precisa ter repositorio, onde e comoProcurei`)
      }
      consumidores.push({ repositorio: c.repositorio, onde: c.onde, comoProcurei: c.comoProcurei })
    }
    contrato.consumidores = consumidores
  }
  if (!Array.isArray(x.decidiSozinha)) return falha(`${a}: "decidiSozinha" precisa ser uma lista (use [] se nada foi decidido sem o Jean)`)
  const decidi: SpecJson['decidiSozinha'] = []
  for (const [i, d] of x.decidiSozinha.entries()) {
    if (!ehObjeto(d) || !ehTexto(d.tema) || !ehTexto(d.decisao) || !ehTexto(d.porque)) {
      return falha(`${a}: decidiSozinha[${i}] precisa ter tema, decisao e porque`)
    }
    decidi.push({ tema: d.tema, decisao: d.decisao, porque: d.porque })
  }
  if (!ehTexto(x.aprovadaEm) || Number.isNaN(Date.parse(x.aprovadaEm))) return falha(`${a}: "aprovadaEm" precisa ser uma data ISO`)
  // Campos opcionais do bloco 4: spec.json gravado antes deles continua válido; presente com o tipo errado é erro.
  if (x.experiencia !== undefined && typeof x.experiencia !== 'string') return falha(`${a}: "experiencia" precisa ser o texto da seção Experiência`)
  if (x.perguntasParaArquiteta !== undefined && !ehListaDeTexto(x.perguntasParaArquiteta)) return falha(`${a}: "perguntasParaArquiteta" precisa ser uma lista de textos`)
  let decisoesDoTime: SpecJson['decisoesDoTime']
  if (x.decisoesDoTime !== undefined) {
    if (!Array.isArray(x.decisoesDoTime) || x.decisoesDoTime.some((d) => !ehObjeto(d) || !ehTexto(d.origem) || !ehTexto(d.texto))) {
      return falha(`${a}: "decisoesDoTime" precisa ser uma lista de { origem, texto }`)
    }
    decisoesDoTime = x.decisoesDoTime.map((d) => ({ origem: (d as { origem: string }).origem, texto: (d as { texto: string }).texto }))
  }
  let specMd: SpecJson['specMd']
  if (x.origem !== undefined) {
    if (x.origem !== 'escrever_spec') return falha(`${a}: "origem" só pode ser "escrever_spec"`)
    if (!ehObjeto(x.specMd) || typeof x.specMd.sha256 !== 'string' || typeof x.specMd.chars !== 'number') return falha(`${a}: "specMd" precisa ser { sha256, chars } quando há origem`)
    specMd = { sha256: x.specMd.sha256, chars: x.specMd.chars }
  }
  return sucesso({
    tipo: x.tipo as SpecJson['tipo'],
    porte: x.porte as SpecJson['porte'],
    objetivo: x.objetivo.trim(),
    dentro: x.dentro,
    fora: x.fora,
    criterios,
    contrato,
    decidiSozinha: decidi,
    ...(typeof x.experiencia === 'string' && x.experiencia.trim() ? { experiencia: x.experiencia } : {}),
    ...(Array.isArray(x.perguntasParaArquiteta) && x.perguntasParaArquiteta.length ? { perguntasParaArquiteta: x.perguntasParaArquiteta as string[] } : {}),
    ...(decisoesDoTime?.length ? { decisoesDoTime } : {}),
    ...(specMd ? { origem: 'escrever_spec' as const, specMd } : {}),
    aprovadaEm: x.aprovadaEm
  })
}

export function escreverSpec(pasta: string, spec: unknown): Resultado<SpecJson> {
  const v = validarSpec(spec)
  if (!v.ok) return v
  escreverAtomico(join(pasta, ARQUIVO_SPEC_JSON), JSON.stringify(v.valor, null, 2) + '\n')
  return v
}

/** `valor: null` = ainda não há `spec.json` (atividade sem PO, ou SPEC ainda sem ok). */
export function lerSpec(pasta: string): Resultado<SpecJson | null> {
  const j = lerJson(pasta, ARQUIVO_SPEC_JSON)
  if (!j.ok) return j
  if (j.valor === null) return sucesso(null)
  return validarSpec(j.valor)
}

// ---------------------------------------------------------------------------------------------------------------------
// plano.json — escrito por `definir_fases`/`acrescentar_fase`
// ---------------------------------------------------------------------------------------------------------------------

export const ORIGENS_DE_FASE = ['plano', 'qa', 'review', 'triagem', 'techlead'] as const
export type OrigemDeFase = (typeof ORIGENS_DE_FASE)[number]

export type FaseDoPlano = {
  numero: number
  nome: string
  atende: string[]
  depende: number[]
  teste: string
  origem: OrigemDeFase
  /** Como a QA prova o que esta fase entrega (a seção "como provar" que a Arquiteta escreve no plano). */
  comoProvar?: string
  /**
   * G.29 melhorias por agente, bloco 1: as convenções do projeto que a fase segue, cada uma com a fonte (`CLAUDE.md: …`,
   * `docs/.IA/decisoes/0003-camadas.md: …`, "como bin/tarefa.js faz com o comando prazo: …") — ou `nenhum: <porquê>`.
   * É o que o dev lê no pedido e o techlead cobra no `julgar_fase`. Opcional na validação: plano gravado antes não o tem.
   */
  padroes?: string[]
  /**
   * Decisão do Jean depois da rodada 0 (28/10): o teste da fase é decidido pelo techlead (`decidir_teste`) e escrito pelo dev.
   * Espelho de `Fase.testeDecidido` do atividade.json; opcional (plano gravado antes, fase que dispensa). Passa pela validação para
   * não se perder quando `acrescentar_fase`/`gravarParalelizavelNoPlano` reescrevem o plano.json.
   */
  testeDecidido?: { arquivo: string; caso: string; situacao: 'novo' | 'estendido' | 'ja-coberto' | 'sem-suite' | 'sem-teste' | 'migra-testes'; redundancia: string; comando?: string; outros?: { arquivo: string; caso: string }[]; em: string; tentativa: number }
}
/**
 * Decisão do Jean depois da rodada 0 (28/10): o modelo da QA é escolhido na atividade, pela Arquiteta no plano — Sonnet por padrão,
 * Haiku só quando as provas são só tela/API simples (na rodada 0 a QA em Haiku errou em série: id, login, leitura, idioma). A ponte
 * lê `plano.json.qa.modelo`.
 */
/**
 * 08/11 (6.4 da REIN; decisão do Jean): a QA no MESMO desenho do dev — modelo rápido, esforço baixo, executa o roteiro e relata. Haiku 5.5
 * é o padrão; Sonnet 5.5 só com motivo. Os dois nomes antigos ficam na lista só para ler planos já gravados (o plano novo não os oferece).
 */
export const MODELOS_DA_QA = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5', 'claude-haiku-4-5'] as const
export const MODELOS_DA_QA_NO_PLANO = ['claude-haiku-5-5', 'claude-sonnet-5-5'] as const
export type ModeloDaQa = (typeof MODELOS_DA_QA)[number]
export const MODELO_PADRAO_DA_QA: ModeloDaQa = 'claude-haiku-5-5'
/** Sonnet na QA pede motivo (o padrão agora é o Haiku 5.5). */
export const qaPedeMotivo = (modelo: string): boolean => /sonnet/.test(modelo) || modelo === 'claude-haiku-4-5'

export type PlanoJson = {
  fases: FaseDoPlano[]
  escopoDeTeste: string
  /**
   * `exigida` é calculada pela ferramenta (algum critério `tela|api` e host na ficha); a Arquiteta pode forçar `false` com `motivo`.
   * `modelo` (decisão do Jean, 28/10): Sonnet por padrão; Haiku pede `motivoDoModelo`. Ausente em plano gravado antes = Sonnet.
   */
  qa: { exigida: boolean; motivo?: string; modelo?: ModeloDaQa; motivoDoModelo?: string }
  /** Ausente enquanto o plano está `aguardando-ok`; `marcarPlanoAprovado` preenche no `aprovar_plano`. */
  aprovadoEm?: string
  /**
   * G.29 melhorias por agente, item 12: os GRUPOS de fases que podem rodar juntas (`executar_fases`) — fases sem arquivo citado em
   * comum e sem dependência entre si, calculadas por `definir_fases`/`acrescentar_fase`. O techlead os lê em `estado_da_atividade`.
   * Ausente = o plano não tem grupo (ou foi gravado antes disto).
   */
  paralelizavel?: number[][]
}

/**
 * G.29 melhorias por agente, bloco 1: `nenhum: <porquê>` é a declaração (aceita e registrada) de que a fase não segue convenção
 * nenhuma do projeto. Um `nenhum` sem porquê não vale — o porquê é o que o techlead lê para saber que alguém pensou nisso.
 */
export const ehPadraoNenhum = (p: string): boolean => /^nenhum\s*:\s*\S/i.test(p.trim())
/** Os padrões que de fato pedem conferência (tira os `nenhum: …` e os vazios). */
export const padroesDeFato = (padroes: readonly string[] | undefined): string[] => (padroes ?? []).map((p) => p.trim()).filter((p) => p && !ehPadraoNenhum(p))

export function validarPlano(x: unknown): Resultado<PlanoJson> {
  const a = 'plano.json'
  if (!ehObjeto(x)) return falha(`${a}: precisa ser um objeto JSON`)
  if (!Array.isArray(x.fases)) return falha(`${a}: "fases" precisa ser uma lista`)
  const fases: FaseDoPlano[] = []
  const numeros = new Set<number>()
  for (const [i, f] of x.fases.entries()) {
    if (!ehObjeto(f)) return falha(`${a}: fases[${i}] precisa ser um objeto`)
    if (!ehInteiroPositivo(f.numero)) return falha(`${a}: fases[${i}].numero precisa ser um inteiro a partir de 1`)
    if (numeros.has(f.numero)) return falha(`${a}: a fase ${f.numero} aparece duas vezes`)
    numeros.add(f.numero)
    if (!ehTexto(f.nome)) return falha(`${a}: a fase ${f.numero} precisa de "nome"`)
    if (!ehListaDeTexto(f.atende)) return falha(`${a}: a fase ${f.numero} precisa de "atende" (lista de critérios; [] para "nada")`)
    if (!Array.isArray(f.depende) || !f.depende.every(ehInteiroPositivo)) return falha(`${a}: a fase ${f.numero} precisa de "depende" (lista de números de fase; [] se não depende)`)
    if (!ehTexto(f.teste)) return falha(`${a}: a fase ${f.numero} precisa de "teste"`)
    if (!(ORIGENS_DE_FASE as readonly string[]).includes(f.origem as string)) return falha(`${a}: a fase ${f.numero} precisa de "origem": ${ORIGENS_DE_FASE.join(', ')}`)
    if (f.comoProvar !== undefined && typeof f.comoProvar !== 'string') return falha(`${a}: a fase ${f.numero} tem "comoProvar" que não é texto`)
    if (f.padroes !== undefined && !ehListaDeTexto(f.padroes)) return falha(`${a}: a fase ${f.numero} tem "padroes" que não é uma lista de textos`)
    const td = f.testeDecidido
    if (td !== undefined && !(ehObjeto(td) && ehTexto(td.arquivo) && ehTexto(td.caso) && ['novo', 'estendido', 'ja-coberto', 'sem-suite', 'sem-teste', 'migra-testes'].includes(td.situacao as string) && typeof td.redundancia === 'string' && ehTexto(td.em) && ehInteiroPositivo(td.tentativa))) {
      return falha(`${a}: a fase ${f.numero} tem "testeDecidido" fora do formato { arquivo, caso, situacao, redundancia, em, tentativa }`)
    }
    fases.push({
      numero: f.numero,
      nome: f.nome,
      atende: f.atende,
      depende: f.depende as number[],
      teste: f.teste,
      origem: f.origem as OrigemDeFase,
      ...(typeof f.comoProvar === 'string' ? { comoProvar: f.comoProvar } : {}),
      ...(Array.isArray(f.padroes) && f.padroes.length ? { padroes: f.padroes as string[] } : {}),
      ...(ehObjeto(f.testeDecidido) ? { testeDecidido: f.testeDecidido as FaseDoPlano['testeDecidido'] } : {})
    })
  }
  if (typeof x.escopoDeTeste !== 'string') return falha(`${a}: "escopoDeTeste" precisa ser texto (use "" quando o tipo não exige)`)
  if (!ehObjeto(x.qa) || typeof x.qa.exigida !== 'boolean') return falha(`${a}: "qa" precisa ser { "exigida": true|false, "motivo": "…" }`)
  if (x.qa.motivo !== undefined && typeof x.qa.motivo !== 'string') return falha(`${a}: "qa.motivo" precisa ser texto`)
  if (x.qa.exigida === false && !ehTexto(x.qa.motivo)) return falha(`${a}: sem QA ("qa.exigida": false) o plano diz o motivo em "qa.motivo" — o review final fica como único veredito, e isso precisa estar escrito`)
  if (x.qa.modelo !== undefined && !(MODELOS_DA_QA as readonly string[]).includes(x.qa.modelo as string)) return falha(`${a}: "qa.modelo" precisa ser ${MODELOS_DA_QA.join(' ou ')}`)
  if (x.qa.motivoDoModelo !== undefined && typeof x.qa.motivoDoModelo !== 'string') return falha(`${a}: "qa.motivoDoModelo" precisa ser texto`)
  if (x.qa.modelo === 'claude-haiku-4-5' && !ehTexto(x.qa.motivoDoModelo)) return falha(`${a}: QA em Haiku ("qa.modelo") pede "qa.motivoDoModelo" — Haiku só quando as provas são só tela/API simples (rodada 0: a QA em Haiku errou em série)`)
  if (x.qa.modelo === 'claude-sonnet-5-5' && !ehTexto(x.qa.motivoDoModelo)) return falha(`${a}: QA em Sonnet 5.5 ("qa.modelo") pede "qa.motivoDoModelo" — o padrão é o Haiku 5.5`)
  if (x.aprovadoEm !== undefined && (typeof x.aprovadoEm !== 'string' || Number.isNaN(Date.parse(x.aprovadoEm)))) return falha(`${a}: "aprovadoEm" precisa ser uma data ISO`)
  if (x.paralelizavel !== undefined && !(Array.isArray(x.paralelizavel) && x.paralelizavel.every((g) => Array.isArray(g) && g.every(ehInteiroPositivo)))) {
    return falha(`${a}: "paralelizavel" precisa ser uma lista de grupos, cada grupo uma lista de números de fase (ex.: [[2, 3], [5, 6]])`)
  }
  return sucesso({
    fases,
    escopoDeTeste: x.escopoDeTeste,
    qa: {
      exigida: x.qa.exigida,
      ...(typeof x.qa.motivo === 'string' ? { motivo: x.qa.motivo } : {}),
      ...(typeof x.qa.modelo === 'string' ? { modelo: x.qa.modelo as ModeloDaQa } : {}),
      ...(typeof x.qa.motivoDoModelo === 'string' ? { motivoDoModelo: x.qa.motivoDoModelo } : {})
    },
    ...(typeof x.aprovadoEm === 'string' ? { aprovadoEm: x.aprovadoEm } : {}),
    ...(Array.isArray(x.paralelizavel) && x.paralelizavel.length ? { paralelizavel: x.paralelizavel as number[][] } : {})
  })
}

export function escreverPlano(pasta: string, plano: unknown): Resultado<PlanoJson> {
  const v = validarPlano(plano)
  if (!v.ok) return v
  escreverAtomico(join(pasta, ARQUIVO_PLANO_JSON), JSON.stringify(v.valor, null, 2) + '\n')
  return v
}

export function lerPlano(pasta: string): Resultado<PlanoJson | null> {
  const j = lerJson(pasta, ARQUIVO_PLANO_JSON)
  if (!j.ok) return j
  if (j.valor === null) return sucesso(null)
  return validarPlano(j.valor)
}

/** `acrescentar_fase`: soma a fase ao `plano.json` sem tocar nas outras. Plano inexistente é erro — quem acrescenta já tem plano. */
export function acrescentarFaseNoPlano(pasta: string, fase: FaseDoPlano): Resultado<PlanoJson> {
  const atual = lerPlano(pasta)
  if (!atual.ok) return atual
  if (atual.valor === null) return falha('não há plano.json nesta atividade — o plano nasce em definir_fases, antes de qualquer fase acrescentada')
  if (atual.valor.fases.some((f) => f.numero === fase.numero)) return falha(`a fase ${fase.numero} já existe em plano.json — o número é identidade, não se reaproveita`)
  return escreverPlano(pasta, { ...atual.valor, fases: [...atual.valor.fases, fase] })
}

/** Item 12: grava (ou apaga, com `[]`) os grupos paralelizáveis no `plano.json` sem tocar no resto. Sem plano.json, não faz nada. */
export function gravarParalelizavelNoPlano(pasta: string, grupos: number[][]): Resultado<PlanoJson | null> {
  const atual = lerPlano(pasta)
  if (!atual.ok) return atual
  if (atual.valor === null) return sucesso(null)
  const { paralelizavel: _antes, ...resto } = atual.valor
  return escreverPlano(pasta, grupos.length ? { ...resto, paralelizavel: grupos } : resto)
}

/** `aprovar_plano`: carimba o `aprovadoEm`. Idempotente — aprovar de novo não muda a data original. */
export function marcarPlanoAprovado(pasta: string, em: string = new Date().toISOString()): Resultado<PlanoJson> {
  const atual = lerPlano(pasta)
  if (!atual.ok) return atual
  if (atual.valor === null) return falha('não há plano.json para aprovar')
  if (atual.valor.aprovadoEm) return sucesso(atual.valor)
  return escreverPlano(pasta, { ...atual.valor, aprovadoEm: em })
}

// ---------------------------------------------------------------------------------------------------------------------
// fases/achados.jsonl — a fila da triagem (uma linha por achado)
// ---------------------------------------------------------------------------------------------------------------------

export const ORIGENS_DE_ACHADO = ['dev', 'techlead', 'qa', 'review'] as const
export type OrigemDeAchado = (typeof ORIGENS_DE_ACHADO)[number]

export type Achado = {
  id: string
  em: string
  origem: OrigemDeAchado
  fase: number | null
  nivel: NivelDeAchado
  oQue: string
  onde: string
  /** Preenchido pela Arquiteta na triagem: `fase:9`, `pendencia:p-2` ou `descartado`. `null` = ainda na fila. */
  destino: string | null
}

// D5 (rodada 0 da REIN): `superada:rodada-N` é o destino que o veredito APROVADO da QA dá às notas [bloqueia]/[corrige] das rodadas
// anteriores que a nova rodada não repetiu — a nota falsa da rodada 1 travou o techlead e a conclusão depois do aprovado da rodada 2.
const RE_DESTINO = /^(?:fase:\d+|pendencia:p-\d+|descartado|superada:rodada-\d+)$/

export function validarAchado(x: unknown): Resultado<Achado> {
  if (!ehObjeto(x)) return falha('achado: precisa ser um objeto')
  if (typeof x.id !== 'string' || !RE_ID_ACHADO.test(x.id)) return falha(`achado: "id" precisa ser a-1, a-2… (veio ${JSON.stringify(x.id)})`)
  if (!ehTexto(x.em) || Number.isNaN(Date.parse(x.em))) return falha(`achado ${x.id}: "em" precisa ser uma data ISO`)
  if (!(ORIGENS_DE_ACHADO as readonly string[]).includes(x.origem as string)) return falha(`achado ${x.id}: "origem" precisa ser ${ORIGENS_DE_ACHADO.join(', ')}`)
  if (x.fase !== null && !ehInteiroPositivo(x.fase)) return falha(`achado ${x.id}: "fase" precisa ser o número da fase ou null`)
  if (!ehNivel(x.nivel)) return falha(`achado ${x.id}: "nivel" precisa ser ${NIVEIS_DE_ACHADO.join(', ')}`)
  if (!ehTexto(x.oQue, 3)) return falha(`achado ${x.id}: "oQue" precisa dizer o que apareceu (um fato, não uma conclusão)`)
  if (typeof x.onde !== 'string') return falha(`achado ${x.id}: "onde" precisa ser texto (arquivo:linha, ou "" quando não se aplica)`)
  if (x.destino !== null && (typeof x.destino !== 'string' || !RE_DESTINO.test(x.destino))) {
    return falha(`achado ${x.id}: "destino" precisa ser fase:N, pendencia:p-N, descartado, superada:rodada-N ou null`)
  }
  return sucesso({ id: x.id, em: x.em, origem: x.origem as OrigemDeAchado, fase: x.fase as number | null, nivel: x.nivel, oQue: x.oQue, onde: x.onde, destino: x.destino as string | null })
}

/**
 * As linhas do arquivo, cada uma com o que o parse achou. O arquivo é COMPARTILHADO com o revisor de fundo de hoje
 * (`AchadoDeFundo` em arquiteta.ts: `{fase, arquivo, linha, texto, gravidade}`, sem `id`) — uma linha nesse formato não
 * é achado da triagem, mas também não pode ser apagada por quem reescreve o arquivo. Fica como `outra` e atravessa intacta.
 */
type LinhaDeAchados = { crua: string; achado: Achado | null }

function linhasDeAchados(pasta: string): LinhaDeAchados[] {
  const texto = lerTexto(join(pasta, ARQUIVO_ACHADOS))
  if (!texto) return []
  return texto
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((crua) => {
      try {
        const v = validarAchado(JSON.parse(crua))
        return { crua, achado: v.ok ? v.valor : null }
      } catch {
        return { crua, achado: null }
      }
    })
}

function gravarLinhasDeAchados(pasta: string, linhas: LinhaDeAchados[]): void {
  escreverAtomico(join(pasta, ARQUIVO_ACHADOS), linhas.length ? linhas.map((l) => l.crua).join('\n') + '\n' : '')
}

/** Os achados da triagem, na ordem em que entraram. `soAbertos` = os que a Arquiteta ainda não destinou. */
export function listarAchados(pasta: string, filtro: { soAbertos?: boolean; origem?: OrigemDeAchado; nivel?: NivelDeAchado } = {}): Achado[] {
  return linhasDeAchados(pasta)
    .map((l) => l.achado)
    .filter((a): a is Achado => a !== null)
    .filter((a) => (filtro.soAbertos ? a.destino === null : true))
    .filter((a) => (filtro.origem ? a.origem === filtro.origem : true))
    .filter((a) => (filtro.nivel ? a.nivel === filtro.nivel : true))
}

export function acrescentarAchado(
  pasta: string,
  entrada: { origem: OrigemDeAchado; fase?: number | null; nivel: NivelDeAchado; oQue: string; onde?: string },
  em: string = new Date().toISOString()
): Resultado<Achado> {
  const linhas = linhasDeAchados(pasta)
  const id = proximoId('a', linhas.flatMap((l) => (l.achado ? [l.achado.id] : [])))
  const v = validarAchado({
    id,
    em,
    origem: entrada.origem,
    fase: entrada.fase ?? null,
    nivel: entrada.nivel,
    oQue: aparar(entrada.oQue ?? '', 600),
    onde: aparar(entrada.onde ?? '', 200),
    destino: null
  })
  if (!v.ok) return v
  gravarLinhasDeAchados(pasta, [...linhas, { crua: JSON.stringify(v.valor), achado: v.valor }])
  return v
}

/** A Arquiteta destina o achado: `fase:9`, `pendencia:p-2` ou `descartado`. Troca só a linha dele; as outras ficam como estão. */
export function marcarDestinoDoAchado(pasta: string, id: string, destino: string): Resultado<Achado> {
  if (!RE_DESTINO.test(destino)) return falha(`destino "${destino}" inválido — use fase:N, pendencia:p-N ou descartado`)
  const linhas = linhasDeAchados(pasta)
  const i = linhas.findIndex((l) => l.achado?.id === id)
  if (i === -1) return falha(`não existe o achado ${id} em ${ARQUIVO_ACHADOS.replace('\\', '/')}`)
  const novo: Achado = { ...(linhas[i].achado as Achado), destino }
  linhas[i] = { crua: JSON.stringify(novo), achado: novo }
  gravarLinhasDeAchados(pasta, linhas)
  return sucesso(novo)
}

// ---------------------------------------------------------------------------------------------------------------------
// triagem.json — o techlead pergunta, a Arquiteta responde, no mesmo arquivo; uma por vez
// ---------------------------------------------------------------------------------------------------------------------

// 16/11 (rodada 7 da REIN): "encerrar" = a atividade termina SEM código (as fases pendentes são dispensadas e a bola vai ao fechamento).
export const DECISOES_DA_TRIAGEM = ['fase', 'pendencia', 'jean', 'encerrar'] as const
export type DecisaoDaTriagem = (typeof DECISOES_DA_TRIAGEM)[number]

export type RespostaDaTriagem = {
  em: string
  decisao: DecisaoDaTriagem
  fases?: number[]
  pendencias?: string[]
  texto: string
}
export type Triagem = {
  id: string
  em: string
  motivo: string
  fase: number | null
  bloqueia: boolean
  achados: string[]
  /**
   * 21/12: os critérios (Cn) que fizeram a triagem nascer, quando ela vem de `classificar_reprovacao` com causa "criterio". É o vínculo
   * ESTRUTURADO com a falha que a pendência registra (a `responder_triagem` não adivinha pelo texto do achado quando este dado existe).
   */
  criterios?: string[]
  resposta?: RespostaDaTriagem
}

export function validarTriagem(x: unknown): Resultado<Triagem> {
  const a = 'triagem.json'
  if (!ehObjeto(x)) return falha(`${a}: precisa ser um objeto JSON`)
  if (typeof x.id !== 'string' || !/^t-\d+$/.test(x.id)) return falha(`${a}: "id" precisa ser t-1, t-2…`)
  if (!ehTexto(x.em) || Number.isNaN(Date.parse(x.em))) return falha(`${a}: "em" precisa ser uma data ISO`)
  if (!ehTexto(x.motivo, 3)) return falha(`${a}: "motivo" precisa dizer por que o techlead precisa da Arquiteta`)
  if (x.fase !== null && !ehInteiroPositivo(x.fase)) return falha(`${a}: "fase" precisa ser o número da fase ou null`)
  if (typeof x.bloqueia !== 'boolean') return falha(`${a}: "bloqueia" precisa ser true|false`)
  if (!ehListaDeTexto(x.achados) || !x.achados.every((id) => RE_ID_ACHADO.test(id))) return falha(`${a}: "achados" precisa ser uma lista de ids a-N ([] se não cita nenhum)`)
  if (x.criterios !== undefined && (!ehListaDeTexto(x.criterios) || !x.criterios.every((id) => RE_ID_CRITERIO.test(id)))) return falha(`${a}: "criterios" precisa ser uma lista de ids C1, C2…`)
  const base: Triagem = { id: x.id, em: x.em, motivo: x.motivo, fase: x.fase as number | null, bloqueia: x.bloqueia, achados: x.achados, ...(Array.isArray(x.criterios) && x.criterios.length ? { criterios: x.criterios as string[] } : {}) }
  if (x.resposta === undefined) return sucesso(base)
  const r = x.resposta
  if (!ehObjeto(r)) return falha(`${a}: "resposta" precisa ser um objeto`)
  if (!ehTexto(r.em) || Number.isNaN(Date.parse(r.em))) return falha(`${a}: "resposta.em" precisa ser uma data ISO`)
  if (!(DECISOES_DA_TRIAGEM as readonly string[]).includes(r.decisao as string)) return falha(`${a}: "resposta.decisao" precisa ser ${DECISOES_DA_TRIAGEM.join(', ')}`)
  if (!ehTexto(r.texto)) return falha(`${a}: "resposta.texto" precisa dizer a decisão em palavras — é o que o techlead lê, ele não vê o raciocínio da Arquiteta`)
  if (r.fases !== undefined && (!Array.isArray(r.fases) || !r.fases.every(ehInteiroPositivo))) return falha(`${a}: "resposta.fases" precisa ser uma lista de números de fase`)
  if (r.pendencias !== undefined && (!ehListaDeTexto(r.pendencias) || !r.pendencias.every((p) => RE_ID_PENDENCIA.test(p)))) return falha(`${a}: "resposta.pendencias" precisa ser uma lista de ids p-N`)
  return sucesso({
    ...base,
    resposta: {
      em: r.em,
      decisao: r.decisao as DecisaoDaTriagem,
      ...(r.fases !== undefined ? { fases: r.fases as number[] } : {}),
      ...(r.pendencias !== undefined ? { pendencias: r.pendencias as string[] } : {}),
      texto: r.texto
    }
  })
}

export function lerTriagem(pasta: string): Resultado<Triagem | null> {
  const j = lerJson(pasta, ARQUIVO_TRIAGEM)
  if (!j.ok) return j
  if (j.valor === null) return sucesso(null)
  return validarTriagem(j.valor)
}

/** Aberta = há `triagem.json` e ele não tem `resposta`. É o que a ponte lê para trocar a perna do techlead pela da triagem. */
export function triagemAberta(pasta: string): Triagem | null {
  const t = lerTriagem(pasta)
  return t.ok && t.valor && !t.valor.resposta ? t.valor : null
}

/**
 * O techlead pede triagem. UMA por vez: com uma aberta, a segunda é recusada em vez de sobrescrever a pergunta que a
 * Arquiteta ainda não leu. O id continua o da anterior (já respondida) mais um — o arquivo é sobrescrito, mas a numeração não volta.
 */
export function abrirTriagem(
  pasta: string,
  entrada: { motivo: string; fase?: number | null; bloqueia: boolean; achados?: string[]; criterios?: string[] },
  em: string = new Date().toISOString()
): Resultado<Triagem> {
  const atual = lerTriagem(pasta)
  if (!atual.ok) return atual
  if (atual.valor && !atual.valor.resposta) {
    return falha(`já há uma triagem aberta (${atual.valor.id}: "${atual.valor.motivo.slice(0, 80)}") — espere a decisão da Arquiteta; uma por vez`)
  }
  const motivo = entrada.motivo?.trim() ?? ''
  // 06/11 (segunda atividade teste): 706 foi recusado e regerado inteiro. Os outros campos aceitam 20% acima do teto
  // (`FOLGA_DE_TAMANHO`, arquiteta.ts); a triagem passa a aceitar o mesmo. O número dito ao techlead continua 600.
  if (motivo.length > 720) return falha(`o motivo da triagem tem ${motivo.length} caracteres — o limite é 600; diga o fato e o que bloqueia, o resto vai em achados`)
  const achados = entrada.achados ?? []
  const existentes = new Set(listarAchados(pasta).map((a) => a.id))
  const faltando = achados.filter((id) => !existentes.has(id))
  if (faltando.length) return falha(`os achados ${faltando.join(', ')} não existem em fases/achados.jsonl — registre-os com registrar_achado antes de citá-los`)
  const v = validarTriagem({
    id: proximoId('t', atual.valor ? [atual.valor.id] : []),
    em,
    motivo,
    fase: entrada.fase ?? null,
    bloqueia: entrada.bloqueia,
    achados,
    ...(entrada.criterios?.length ? { criterios: entrada.criterios } : {})
  })
  if (!v.ok) return v
  escreverAtomico(join(pasta, ARQUIVO_TRIAGEM), JSON.stringify(v.valor, null, 2) + '\n')
  return v
}

/**
 * A Arquiteta responde no MESMO arquivo. `fase` precisa dizer quais fases nasceram; `pendencia`, quais ids; `jean` só o
 * texto (a ferramenta confere que houve `perguntar_ao_jean` na mesma perna — isso é da sessão, não do arquivo).
 */
export function responderTriagem(
  pasta: string,
  resposta: { decisao: DecisaoDaTriagem; fases?: number[]; pendencias?: string[]; texto: string },
  em: string = new Date().toISOString()
): Resultado<Triagem> {
  const atual = lerTriagem(pasta)
  if (!atual.ok) return atual
  if (!atual.valor) return falha('não há triagem.json — nada para responder')
  if (atual.valor.resposta) return falha(`a triagem ${atual.valor.id} já foi respondida (${atual.valor.resposta.decisao}) — o techlead precisa pedir outra se houver uma dúvida nova`)
  if (resposta.decisao === 'fase' && !(resposta.fases?.length)) return falha('decisao "fase" precisa dizer quais fases nasceram (os números que responder_triagem gravou)')
  if (resposta.decisao === 'encerrar' && !(resposta.fases?.length)) return falha('decisao "encerrar" precisa dizer as fases dispensadas')
  if (resposta.decisao === 'pendencia' && !(resposta.pendencias?.length)) return falha('decisao "pendencia" precisa dizer os ids p-N gravados em pendencias.json')
  const v = validarTriagem({
    ...atual.valor,
    resposta: {
      em,
      decisao: resposta.decisao,
      ...(resposta.fases?.length ? { fases: resposta.fases } : {}),
      ...(resposta.pendencias?.length ? { pendencias: resposta.pendencias } : {}),
      texto: aparar(resposta.texto ?? '', 1500)
    }
  })
  if (!v.ok) return v
  escreverAtomico(join(pasta, ARQUIVO_TRIAGEM), JSON.stringify(v.valor, null, 2) + '\n')
  return v
}

// ---------------------------------------------------------------------------------------------------------------------
// qa.json + QA.md — o veredito da QA por critério, com a prova
// ---------------------------------------------------------------------------------------------------------------------

/**
 * 02/11 (REIN, B1): `nao-provado` é o critério que a QA NÃO conseguiu provar nesta rodada por falta dela (o teto de tentativas de tela,
 * a massa que não achou), não por defeito visto. A rodada 1 da B1 deu "falhou" nos três e virou três fases de "corrigir código" num
 * código certo. `nao-provado` reprova sem abrir fase de código: a rodada seguinte prova de novo.
 */
export const RESULTADOS_DO_CRITERIO = ['passou', 'falhou', 'nao-provado', 'nao-testavel-aqui'] as const
export type ResultadoDoCriterio = (typeof RESULTADOS_DO_CRITERIO)[number]

export type CriterioDoQa = {
  id: string
  resultado: ResultadoDoCriterio
  prova?: string
  como?: string
  oQueVi?: string
  esperava?: string
  porque?: string
  /** 15/11: o porquê de um "passou" citar prova com passo que FALHOU (o passo não era o que o critério pede). */
  falha_aceita?: string
  /**
   * 21/12: a pendência (p-N) que já registra o defeito deste critério ("falha conhecida"). Só aparece no que a PLATAFORMA copiou da rodada
   * anterior (ou no que a QA repetiu): a QA não escreve este campo, e a rodada não refaz o que já está registrado.
   */
  falha_conhecida?: string
  /** 21/12: a rodada em que a QA VIU este resultado, quando ele foi herdado (a falha conhecida e o que depende dela não são refeitos). */
  herdada_da_rodada?: number
}
export type NotaDoQa = { nivel: NivelDeAchado; oQue: string; onde: string; prova?: string }
/**
 * Um dado que a rodada CRIOU no ambiente hospedado (`o_que`: "OS"; `id`: "17"; `onde`: "homologacao"). Quinta atividade da REIN (30/10): a
 * rodada 1 criou a OS 17 e a rodada 2 criou a 1018 em vez de reusá-la — cada OS a mais deixa uma pendência real no Ctrl-e. A rodada
 * seguinte lê esta lista no prompt ("REUSE, não crie de novo").
 */
export type DadoCriadoPelaQa = { o_que: string; id: string; onde: string }
export type QaJson = {
  rodada: number
  em: string
  veredito: 'aprovado' | 'reprovado'
  criterios: CriterioDoQa[]
  notas: NotaDoQa[]
  /** Opcional: o que esta rodada criou em ambiente hospedado. */
  dados_criados?: DadoCriadoPelaQa[]
  /**
   * 15/11 (ambiente por atividade, etapa 3a): a foto do ambiente da atividade em que a prova foi feita (repositório -> sha). Código que muda
   * depois dela invalida a prova dos critérios que a fase atende (`provasInvalidadasPelaMudanca`). Ausente = veredito sem ambiente.
   */
  ambiente?: { foto: Record<string, string>; em: string }
}

/** Quantos dados uma rodada pode declarar: passar disso é a QA criando em série, e o veredito deve dizer por quê. */
export const MAX_DADOS_CRIADOS_PELA_QA = 30

/**
 * O que a QA tem de provar para cada resultado (G29 §4.5): "passou é com prova anexada; sem prova é 'não consegui
 * testar', com o motivo. Nunca ok por omissão". Sem esta régua no esquema, a QA que escreve "passou" sem foto passaria.
 * E o veredito tem de bater com os critérios: aprovado com um "falhou" é contradição, reprovado sem nenhum também —
 * "não aprova parcialmente: ou todos os testáveis passaram, ou é reprovado".
 */
export function validarQa(x: unknown): Resultado<QaJson> {
  const a = 'qa.json'
  if (!ehObjeto(x)) return falha(`${a}: precisa ser um objeto JSON`)
  if (!ehInteiroPositivo(x.rodada)) return falha(`${a}: "rodada" precisa ser 1, 2…`)
  if (!ehTexto(x.em) || Number.isNaN(Date.parse(x.em))) return falha(`${a}: "em" precisa ser uma data ISO`)
  if (x.veredito !== 'aprovado' && x.veredito !== 'reprovado') return falha(`${a}: "veredito" precisa ser aprovado ou reprovado`)
  if (!Array.isArray(x.criterios) || x.criterios.length === 0) return falha(`${a}: "criterios" precisa listar cada critério da SPEC, na ordem dela`)
  const criterios: CriterioDoQa[] = []
  const vistos = new Set<string>()
  for (const [i, c] of x.criterios.entries()) {
    if (!ehObjeto(c)) return falha(`${a}: criterios[${i}] precisa ser um objeto`)
    if (typeof c.id !== 'string' || !RE_ID_CRITERIO.test(c.id)) return falha(`${a}: criterios[${i}].id precisa ser C1, C2…`)
    if (vistos.has(c.id)) return falha(`${a}: o critério ${c.id} aparece duas vezes`)
    vistos.add(c.id)
    if (!(RESULTADOS_DO_CRITERIO as readonly string[]).includes(c.resultado as string)) return falha(`${a}: ${c.id}: "resultado" precisa ser passou, falhou, nao-provado ou nao-testavel-aqui`)
    const r = c.resultado as ResultadoDoCriterio
    for (const campo of ['prova', 'como', 'oQueVi', 'esperava', 'porque', 'falha_aceita', 'falha_conhecida'] as const) {
      if (c[campo] !== undefined && typeof c[campo] !== 'string') return falha(`${a}: ${c.id}: "${campo}" precisa ser texto`)
    }
    if (r === 'passou' && !ehTexto(c.prova)) return falha(`${a}: ${c.id} "passou" sem "prova" — passou é com prova anexada (provas/qa/…); sem prova, o resultado é nao-testavel-aqui, com o motivo`)
    if (r === 'falhou' && (!ehTexto(c.oQueVi) || !ehTexto(c.esperava))) return falha(`${a}: ${c.id} "falhou" precisa de "oQueVi" e "esperava" — é o que o techlead lê para abrir a fase de correção`)
    if (r === 'nao-provado' && !ehTexto(c.porque)) return falha(`${a}: ${c.id} "nao-provado" precisa de "porque" (o teto de tentativas, a massa que não achou) — e da massa que a rodada seguinte usa, se você já achou`)
    if (r === 'nao-testavel-aqui' && !ehTexto(c.porque)) return falha(`${a}: ${c.id} "nao-testavel-aqui" precisa de "porque" (login que não entra, host fora da ficha, só se prova por código…)`)
    criterios.push({
      id: c.id,
      resultado: r,
      ...(typeof c.prova === 'string' ? { prova: c.prova } : {}),
      ...(typeof c.como === 'string' ? { como: c.como } : {}),
      ...(typeof c.oQueVi === 'string' ? { oQueVi: c.oQueVi } : {}),
      ...(typeof c.esperava === 'string' ? { esperava: c.esperava } : {}),
      ...(typeof c.porque === 'string' ? { porque: c.porque } : {}),
      ...(typeof c.falha_aceita === 'string' && c.falha_aceita.trim() ? { falha_aceita: c.falha_aceita } : {}),
      ...(typeof c.falha_conhecida === 'string' && c.falha_conhecida.trim() ? { falha_conhecida: c.falha_conhecida } : {}),
      ...(ehInteiroPositivo(c.herdada_da_rodada) ? { herdada_da_rodada: c.herdada_da_rodada as number } : {})
    })
  }
  const falhados = criterios.filter((c) => c.resultado === 'falhou').length
  const naoProvados = criterios.filter((c) => c.resultado === 'nao-provado').length
  if (x.veredito === 'aprovado' && falhados > 0) return falha(`${a}: veredito "aprovado" com ${falhados} critério(s) "falhou" — a QA não aprova parcialmente: ou todos os testáveis passaram, ou é reprovado`)
  if (x.veredito === 'aprovado' && naoProvados > 0) return falha(`${a}: veredito "aprovado" com ${naoProvados} critério(s) "nao-provado" — o que não foi provado não aprova: é reprovado, e a rodada seguinte prova`)
  if (x.veredito === 'reprovado' && falhados === 0 && naoProvados === 0) return falha(`${a}: veredito "reprovado" sem nenhum critério "falhou" ou "nao-provado" — reprovar é por critério da SPEC; o que a QA achou fora deles vai em "notas"`)
  const notasCruas = x.notas === undefined ? [] : x.notas
  if (!Array.isArray(notasCruas)) return falha(`${a}: "notas" precisa ser uma lista`)
  const notas: NotaDoQa[] = []
  for (const [i, n] of notasCruas.entries()) {
    if (!ehObjeto(n) || !ehNivel(n.nivel) || !ehTexto(n.oQue) || typeof n.onde !== 'string') return falha(`${a}: notas[${i}] precisa ter nivel (${NIVEIS_DE_ACHADO.join(', ')}), oQue e onde`)
    notas.push({ nivel: n.nivel, oQue: n.oQue, onde: n.onde, ...(typeof n.prova === 'string' ? { prova: n.prova } : {}) })
  }
  const dadosCrus = x.dados_criados === undefined ? [] : x.dados_criados
  if (!Array.isArray(dadosCrus)) return falha(`${a}: "dados_criados" precisa ser uma lista de { o_que, id, onde }`)
  if (dadosCrus.length > MAX_DADOS_CRIADOS_PELA_QA) return falha(`${a}: "dados_criados" tem ${dadosCrus.length} itens; o máximo é ${MAX_DADOS_CRIADOS_PELA_QA}`)
  const dados: DadoCriadoPelaQa[] = []
  for (const [i, d] of dadosCrus.entries()) {
    // O `id` costuma chegar como número (a OS 17): vale, e vira texto.
    const id = typeof d?.id === 'number' ? String(d.id) : d?.id
    if (!ehObjeto(d) || !ehTexto(d.o_que) || !ehTexto(id) || !ehTexto(d.onde)) return falha(`${a}: dados_criados[${i}] precisa ter o_que ("OS"), id ("17") e onde ("homologacao")`)
    dados.push({ o_que: aparar(d.o_que, 120), id: aparar(id, 120), onde: aparar(d.onde, 120) })
  }
  let ambiente: QaJson['ambiente']
  if (ehObjeto(x.ambiente) && ehObjeto(x.ambiente.foto) && ehTexto(x.ambiente.em)) {
    const foto = Object.fromEntries(Object.entries(x.ambiente.foto).filter((par): par is [string, string] => typeof par[1] === 'string'))
    if (Object.keys(foto).length) ambiente = { foto, em: x.ambiente.em }
  }
  return sucesso({ rodada: x.rodada, em: x.em, veredito: x.veredito, criterios, notas, ...(dados.length ? { dados_criados: dados } : {}), ...(ambiente ? { ambiente } : {}) })
}

/**
 * O veredito contra a SPEC: todo critério `tela|api` precisa de resultado, e a QA não inventa critério que a SPEC não
 * tem. Devolve a frase de recusa, ou `null`. Critério `codigo` pode aparecer (como "nao-testavel-aqui") mas não é exigido.
 */
export function conferirQaComSpec(qa: QaJson, spec: SpecJson): string | null {
  const daSpec = new Map(spec.criterios.map((c) => [c.id, c]))
  const inventados = qa.criterios.filter((c) => !daSpec.has(c.id)).map((c) => c.id)
  if (inventados.length) return `qa.json cita ${inventados.join(', ')}, que não é critério desta SPEC (critérios: ${spec.criterios.map((c) => c.id).join(', ')})`
  const dados = new Set(qa.criterios.map((c) => c.id))
  const faltando = spec.criterios.filter((c) => c.provaPor !== 'codigo' && !dados.has(c.id)).map((c) => c.id)
  if (faltando.length) return `falta o resultado de ${faltando.join(', ')} — todo critério que se prova por tela ou API precisa de resultado (passou, falhou ou nao-testavel-aqui, com o motivo)`
  return null
}

/** 21/12: o que o QA.md diz de um resultado que a plataforma herdou da rodada anterior por já estar registrado como pendência. */
const marcaDaHeranca = (c: CriterioDoQa): string =>
  c.herdada_da_rodada ? ` (${c.falha_conhecida ? `falha conhecida, pendência ${c.falha_conhecida}` : 'depende de falha conhecida'}; herdado da rodada ${c.herdada_da_rodada}: a QA não refez)` : ''

const celula = (s: string | undefined): string => (s ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim()

/**
 * O `QA.md` do Jean, gerado do JSON — nunca escrito à mão: o markdown e o JSON não podem discordar. Com a SPEC, a tabela
 * mostra o texto de cada critério; sem ela, só o id. "Provados" conta os que passaram sobre os que a QA conseguiu testar
 * ("N de M" é o que o cartão do merge mostra).
 */
export function gerarQaMd(qa: QaJson, spec?: SpecJson | null): string {
  const texto = new Map((spec?.criterios ?? []).map((c) => [c.id, c.texto]))
  // B1 (avaliação de 30/10, QA): a conta é só dos critérios de tela/API — os de código ficam com o review e a conferência da publicação.
  const deCodigo = new Set((spec?.criterios ?? []).filter((c) => c.provaPor === 'codigo').map((c) => c.id))
  const daQa = qa.criterios.filter((c) => !deCodigo.has(c.id))
  const passaram = daQa.filter((c) => c.resultado === 'passou').length
  const linhas: string[] = []
  linhas.push(`# QA — rodada ${qa.rodada}: ${qa.veredito}`)
  linhas.push('')
  linhas.push(`${qa.em} · critérios de tela/API provados: **${passaram} de ${daQa.length}**${deCodigo.size ? ` · critérios de código (${[...deCodigo].join(', ')}): com o review e a conferência da publicação` : ''}`)
  if (qa.ambiente) linhas.push('', `Ambiente da prova (foto): ${Object.entries(qa.ambiente.foto).map(([r, sha]) => `${r} ${sha.slice(0, 10)}`).join(', ')}`)
  linhas.push('')
  linhas.push('| Critério | Resultado | Prova | O que a QA fez e viu |')
  linhas.push('|---|---|---|---|')
  for (const c of qa.criterios) {
    const rotulo = texto.has(c.id) ? `**${c.id}** ${celula(texto.get(c.id))}` : `**${c.id}**`
    const detalhe =
      c.resultado === 'passou'
        ? celula(c.como)
        : c.resultado === 'falhou'
          ? `${celula(c.como)} Viu: ${celula(c.oQueVi)} Esperava: ${celula(c.esperava)}${c.porque ? ` Por quê: ${celula(c.porque)}` : ''}${marcaDaHeranca(c)}`.trim()
          : c.resultado === 'nao-provado' && c.herdada_da_rodada
            ? `Sem prova: ${celula(c.porque)}${marcaDaHeranca(c)}`
            : `Não testável aqui: ${celula(c.porque)}`
    linhas.push(`| ${rotulo} | ${c.resultado} | ${c.prova ? `\`${celula(c.prova)}\`` : '—'} | ${detalhe} |`)
  }
  linhas.push('')
  linhas.push('## Notas fora dos critérios')
  linhas.push('')
  if (qa.notas.length === 0) {
    linhas.push('_Nenhuma._')
  } else {
    for (const n of qa.notas) linhas.push(`- **[${n.nivel}]** ${celula(n.oQue)}${n.onde ? ` — ${celula(n.onde)}` : ''}${n.prova ? ` (prova: \`${celula(n.prova)}\`)` : ''}`)
  }
  if (qa.dados_criados?.length) {
    linhas.push('')
    linhas.push('## Dados que esta rodada criou')
    linhas.push('')
    for (const d of qa.dados_criados) linhas.push(`- ${celula(d.o_que)} ${celula(d.id)} (${celula(d.onde)})`)
  }
  linhas.push('')
  return linhas.join('\n')
}

/** Grava `qa.json` e `QA.md` juntos. O markdown vem do JSON já validado; se a validação recusa, nenhum dos dois é tocado. */
export function escreverQa(pasta: string, qa: unknown, spec?: SpecJson | null): Resultado<QaJson> {
  const v = validarQa(qa)
  if (!v.ok) return v
  if (spec) {
    const conf = conferirQaComSpec(v.valor, spec)
    if (conf) return falha(conf)
  }
  guardarRodadaAnteriorDaQa(pasta, v.valor.rodada)
  escreverAtomico(join(pasta, ARQUIVO_QA_JSON), JSON.stringify(v.valor, null, 2) + '\n')
  escreverAtomico(join(pasta, ARQUIVO_QA_MD), gerarQaMd(v.valor, spec))
  return v
}

/**
 * `qa.json`/`QA.md` mostram a ÚLTIMA rodada, e a anterior sumia no momento de sobrescrever (a simulação do G.29: o Jean não
 * via mais o que a QA reprovou na rodada 1 depois que a rodada 2 aprovou). Antes de gravar a nova, a antiga é RENOMEADA para
 * `qa.rodada-<n>.json` e `QA.rodada-<n>.md` (n = a rodada do arquivo antigo; a dock da plataforma os lista pela extensão).
 * Só quando a rodada é OUTRA: a mesma rodada entregue de novo é correção dela, e substitui. Nunca derruba a gravação —
 * arquivo antigo ilegível ou rodada sem número fica onde está e é sobrescrito como antes.
 */
function guardarRodadaAnteriorDaQa(pasta: string, rodadaNova: number): void {
  const antigo = lerJson(pasta, ARQUIVO_QA_JSON)
  if (!antigo.ok || antigo.valor === null) return
  const n = (antigo.valor as { rodada?: unknown }).rodada
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n === rodadaNova) return
  const pares: Array<[string, string]> = [
    [ARQUIVO_QA_JSON, `qa.rodada-${n}.json`],
    [ARQUIVO_QA_MD, `QA.rodada-${n}.md`]
  ]
  for (const [de, para] of pares) {
    const origem = join(pasta, de)
    if (!existsSync(origem)) continue
    try {
      renameSync(origem, join(pasta, para))
    } catch {
      // sem permissão ou arquivo preso (Windows): a rodada antiga é sobrescrita como antes, o veredito novo não pode falhar por isto
    }
  }
}

/**
 * Os dados que as rodadas JÁ ENTREGUES criaram (`qa.json` da última e `qa.rodada-N.json` das anteriores), do mais antigo ao mais novo e
 * sem repetir o mesmo (o_que, id, onde). Arquivo ilegível ou torto é ignorado: é auxílio de prompt, nunca motivo de derrubar a perna.
 */
export function dadosCriadosPelaQa(pasta: string): Array<DadoCriadoPelaQa & { rodada: number }> {
  let nomes: string[] = []
  try {
    nomes = readdirSync(pasta).filter((n) => /^qa(\.rodada-\d+)?\.json$/.test(n))
  } catch {
    return []
  }
  const rodadas: QaJson[] = []
  for (const n of nomes) {
    const j = lerJson(pasta, n)
    if (!j.ok || j.valor === null) continue
    const v = validarQa(j.valor)
    if (v.ok) rodadas.push(v.valor)
  }
  rodadas.sort((a, b) => a.rodada - b.rodada)
  const vistos = new Set<string>()
  const saida: Array<DadoCriadoPelaQa & { rodada: number }> = []
  for (const r of rodadas) {
    for (const d of r.dados_criados ?? []) {
      const chave = [d.o_que, d.id, d.onde].map((x) => x.toLowerCase()).join('|')
      if (vistos.has(chave)) continue
      vistos.add(chave)
      saida.push({ ...d, rodada: r.rodada })
    }
  }
  return saida
}

/** O cabeçalho do pedido do Jean no `historico.md` da atividade (quem grava: a web, na casca `recebida`; e `iniciar_atividade`, quando a atividade nasce sem a casca). */
export const CABECALHO_DO_PEDIDO_RECEBIDO = '# Pedido recebido'

/**
 * As linhas do pedido do Jean, como ele escreveu: a citação (`> `) logo abaixo do `# Pedido recebido` do `historico.md` da atividade.
 * Vazio quando o histórico não tem o pedido. Quem lê o pedido (a documentação ditada, o "sem merge", o vocabulário da régua da SPEC) parte daqui.
 */
export function linhasDoPedidoRecebido(historico: string): string[] {
  const ini = historico.indexOf(CABECALHO_DO_PEDIDO_RECEBIDO)
  if (ini < 0) return []
  const linhas: string[] = []
  for (const l of historico.slice(ini).split(/\r?\n/).slice(1)) {
    if (/^\s*>/.test(l)) linhas.push(l.replace(/^\s*>\s?/, ''))
    else if (linhas.length && l.trim()) break // a citação acabou: o resto do histórico não é pedido
  }
  return linhas
}

/**
 * O bloco do prompt/estado da QA da rodada seguinte: o que a anterior criou, para REUSAR, e a regra de criação em ambiente hospedado.
 * Vazio quando nenhuma rodada declarou dado. Quinta atividade da REIN (30/10): a rodada 1 criou a OS 17 e a rodada 2 a 1018.
 */
export function blocoDosDadosCriados(pasta: string): string {
  const dados = dadosCriadosPelaQa(pasta)
  const massa = lerMassaDoTechlead(pasta)
  const partes: string[] = []
  if (dados.length) {
    partes.push(
      `Dados que a rodada anterior criou — REUSE, não crie de novo: ${dados.map((d) => `${d.o_que} ${d.id} (${d.onde}, rodada ${d.rodada})`).join('; ')}. ` +
        'Em ambiente hospedado, crie dado uma vez por atividade; a segunda criação do mesmo tipo só se o critério for "criar", com o motivo na nota; toda criação vai em `dados_criados` do veredito.'
    )
  }
  if (massa?.massa.length) {
    partes.push(
      `Massa que o techlead criou ou achou — USE, não crie de novo: ${massa.massa.map((m) => `${m.o_que} ${m.id} (${m.onde}; critérios ${m.criterios.join(', ')})`).join('; ')}. ` +
        'Prove escrita só em dado próprio do critério: se precisar mexer na massa de outro critério, restaure-a e diga na nota.'
    )
  }
  if (massa?.impossivel) {
    partes.push(
      `O techlead declarou impossível criar a massa de ${massa.impossivel.criterios.join(', ')}: ${massa.impossivel.motivo} Não gaste a rodada procurando: marque-os nao-testavel-aqui com este motivo.`
    )
  }
  return partes.join(' ')
}

// ---------------------------------------------------------------------------------------------------------------------
// massa-do-techlead.json — 15/11 (rodada 2 de teste da REIN): a QA voltou duas vezes sem a OS que faltava porque o techlead classificou
// "massa" e entregou de novo sem criá-la. `entregar_para_qa` passou a exigir `massa` (o que criou ou achou) ou `massa_impossivel` depois de
// uma reprovação por massa; a lista mora aqui para a abertura da QA (`blocoDosDadosCriados`) mostrá-la ao lado dos dados das rodadas.
// ---------------------------------------------------------------------------------------------------------------------

/** 15/11: o "porque" de um nao-provado que é falta de massa ("não achei a OS", "Massa: criar OS…", "falta cliente"). Mora aqui porque o techlead e a QA a usam. */
export const RE_FALTA_DE_MASSA = /\bmassa\b|n[ãa]o (achei|encontrei|localizei|existe)|sem (a |o |uma |um )?(os|cliente|registro|dado)\b|falta(m)?\s+(d[aeo]s?\s+)?(os|cliente|registro|dado|massa)\b/i

/**
 * 15/11 (rodada 4 da REIN, item 5): o motivo que descreve a tela ou a rota da própria atividade NÃO fazendo o que o critério promete
 * ("o Salvar não disparou POST", "não salvou", "sem erro"). Isso é defeito provável (falhou da QA ou triagem), nunca massa nem "não testável".
 */
export const RE_TELA_NAO_FAZ = /n[ãa]o (salv|grav|dispar|envi|cri|persist|post)|salvar n[ãa]o|sem (nenhum )?(erro|mensagem|aviso|resposta)|nada (acontece|aconteceu)|n[ãa]o (houve|fez) (a |o )?(post|requisi)/i

/**
 * 15/11 (rodada 4, item 5): o critério da SPEC é CRIAR o registro pela tela ("cria um cliente no Novo cliente… o cliente nasce com ela").
 * Só criação: "salva", "grava", "edita" e "atualiza" aparecem em quase todo critério e barrariam a massa externa legítima (o C9 da
 * rodada 2, observação antiga acima de 500 que a Api não deixa criar). A tela que não salva já cai em `RE_TELA_NAO_FAZ`.
 */
export const RE_CRITERIO_CRIA_O_DADO = /\b(cria(r|m|do)?|cadastra(r|m)?|nasce(r|m)?)\b/i

export const ARQUIVO_MASSA_DO_TECHLEAD ='massa-do-techlead.json'
export type MassaDoTechlead = {
  rodada: number
  em: string
  massa: Array<{ criterios: string[]; o_que: string; id: string; onde: string }>
  impossivel?: { criterios: string[]; motivo: string }
}

export function gravarMassaDoTechlead(pasta: string, m: MassaDoTechlead): void {
  escreverAtomico(join(pasta, ARQUIVO_MASSA_DO_TECHLEAD), JSON.stringify(m, null, 2) + '\n')
}

/** Lê com tolerância (é auxílio de prompt, nunca motivo de derrubar a perna): arquivo ausente ou torto = null. */
export function lerMassaDoTechlead(pasta: string): MassaDoTechlead | null {
  const j = lerJson(pasta, ARQUIVO_MASSA_DO_TECHLEAD)
  if (!j.ok || !ehObjeto(j.valor) || typeof j.valor.rodada !== 'number' || !Array.isArray(j.valor.massa)) return null
  const v = j.valor as unknown as MassaDoTechlead
  return { rodada: v.rodada, em: String(v.em ?? ''), massa: v.massa.filter((m) => m && Array.isArray(m.criterios)), ...(v.impossivel && Array.isArray(v.impossivel.criterios) ? { impossivel: v.impossivel } : {}) }
}

export function lerQa(pasta: string): Resultado<QaJson | null> {
  const j = lerJson(pasta, ARQUIVO_QA_JSON)
  if (!j.ok) return j
  if (j.valor === null) return sucesso(null)
  return validarQa(j.valor)
}

// ---------------------------------------------------------------------------------------------------------------------
// pendencias.json — o que ficou para depois, registrado pela Arquiteta no fechamento (ou na triagem)
// ---------------------------------------------------------------------------------------------------------------------

export type Pendencia = {
  id: string
  titulo: string
  motivo: string
  achados: string[]
  nivel: NivelDeAchado
  /** O slug da sub-atividade `registrada` quando a Arquiteta pediu `registrar: true`; `null` = só anotada. */
  subAtividade: string | null
}

export function validarPendencia(x: unknown): Resultado<Pendencia> {
  if (!ehObjeto(x)) return falha('pendência: precisa ser um objeto')
  if (typeof x.id !== 'string' || !RE_ID_PENDENCIA.test(x.id)) return falha(`pendência: "id" precisa ser p-1, p-2… (veio ${JSON.stringify(x.id)})`)
  if (!ehTexto(x.titulo, 3)) return falha(`pendência ${x.id}: "titulo" precisa dizer o que ficou`)
  if (!ehTexto(x.motivo, 3)) return falha(`pendência ${x.id}: "motivo" precisa dizer por que ficou para depois — vai no boletim`)
  if (!ehListaDeTexto(x.achados) || !x.achados.every((id) => RE_ID_ACHADO.test(id))) return falha(`pendência ${x.id}: "achados" precisa ser uma lista de ids a-N ([] se não vem de achado)`)
  if (!ehNivel(x.nivel)) return falha(`pendência ${x.id}: "nivel" precisa ser ${NIVEIS_DE_ACHADO.join(', ')}`)
  if (x.subAtividade !== null && !ehTexto(x.subAtividade)) return falha(`pendência ${x.id}: "subAtividade" precisa ser o slug ou null`)
  return sucesso({ id: x.id, titulo: x.titulo.trim(), motivo: x.motivo.trim(), achados: x.achados, nivel: x.nivel, subAtividade: x.subAtividade as string | null })
}

export function lerPendencias(pasta: string): Resultado<Pendencia[]> {
  const j = lerJson(pasta, ARQUIVO_PENDENCIAS)
  if (!j.ok) return j
  if (j.valor === null) return sucesso([])
  if (!ehObjeto(j.valor) || !Array.isArray(j.valor.pendencias)) return falha(`${ARQUIVO_PENDENCIAS}: precisa ser { "pendencias": [ … ] }`)
  const lista: Pendencia[] = []
  for (const p of j.valor.pendencias) {
    const v = validarPendencia(p)
    if (!v.ok) return falha(`${ARQUIVO_PENDENCIAS}: ${v.erro}`)
    lista.push(v.valor)
  }
  return sucesso(lista)
}

function gravarPendencias(pasta: string, lista: Pendencia[]): void {
  escreverAtomico(join(pasta, ARQUIVO_PENDENCIAS), JSON.stringify({ pendencias: lista }, null, 2) + '\n')
}

/**
 * Soma pendências ao arquivo (nunca substitui as que já estão), com ids p-N a partir da última. Tudo ou nada: se uma
 * entrada é inválida, nenhuma é gravada — o lote da Arquiteta não pode ficar pela metade.
 */
export function acrescentarPendencias(
  pasta: string,
  entradas: Array<{ titulo: string; motivo: string; achados?: string[]; nivel: NivelDeAchado; subAtividade?: string | null }>
): Resultado<Pendencia[]> {
  const atuais = lerPendencias(pasta)
  if (!atuais.ok) return atuais
  const ids = atuais.valor.map((p) => p.id)
  const novas: Pendencia[] = []
  for (const e of entradas) {
    const id = proximoId('p', ids)
    const v = validarPendencia({ id, titulo: e.titulo, motivo: e.motivo, achados: e.achados ?? [], nivel: e.nivel, subAtividade: e.subAtividade ?? null })
    if (!v.ok) return v
    ids.push(id)
    novas.push(v.valor)
  }
  gravarPendencias(pasta, [...atuais.valor, ...novas])
  return sucesso(novas)
}

/**
 * 17/11 (REIN, atividade real): `registrar_pendencias` chamada duas vezes com a mesma pendência deixou p-1 e p-2 iguais. A repetida não cria
 * entrada: atualiza a que já existe (motivo e nível; os achados se somam, sem repetir id).
 */
export function atualizarPendencia(pasta: string, id: string, novo: { motivo: string; nivel: NivelDeAchado; achados?: string[] }): Resultado<Pendencia> {
  const atuais = lerPendencias(pasta)
  if (!atuais.ok) return atuais
  const i = atuais.valor.findIndex((p) => p.id === id)
  if (i === -1) return falha(`não existe a pendência ${id} em ${ARQUIVO_PENDENCIAS}`)
  const lista = [...atuais.valor]
  const antes = lista[i] as Pendencia
  const v = validarPendencia({ ...antes, motivo: novo.motivo, nivel: novo.nivel, achados: [...new Set([...antes.achados, ...(novo.achados ?? [])])] })
  if (!v.ok) return v
  lista[i] = v.valor
  gravarPendencias(pasta, lista)
  return sucesso(v.valor)
}

/** Depois de `registrarSubAtividade` em lote: liga a pendência à sub-atividade que nasceu dela. */
export function ligarPendenciaASubAtividade(pasta: string, id: string, slug: string): Resultado<Pendencia> {
  const atuais = lerPendencias(pasta)
  if (!atuais.ok) return atuais
  const i = atuais.valor.findIndex((p) => p.id === id)
  if (i === -1) return falha(`não existe a pendência ${id} em ${ARQUIVO_PENDENCIAS}`)
  const lista = [...atuais.valor]
  lista[i] = { ...lista[i], subAtividade: slug }
  gravarPendencias(pasta, lista)
  return sucesso(lista[i])
}

// ---------------------------------------------------------------------------------------------------------------------
// G30 (docs/G30-MODO-TESTE.md §3): a MARCA DE TESTE — `atividade.json.teste`. Nasce no `pedido.json` (a web, "Abrir como
// teste", ou `npm run teste -- iniciar`), a ponte completa `rodada` e `regua` e `iniciar_atividade`/`assumir_atividade` a
// copiam para a atividade. Com ela: o dublê do Jean responde os cartões, os instantâneos saem nos marcos e o merge é SEMPRE
// recusado (decisão do Jean, 28/10: fim da rodada = devolver no gate do merge e fechar sem merge, branches guardadas).
// ---------------------------------------------------------------------------------------------------------------------

/** De onde a rodada parte: `inicio` (o pedido) ou um instantâneo gravado por uma rodada anterior (G30 §7). */
export const ETAPAS_DESDE = ['inicio', 'spec-aprovada', 'plano-aprovado', 'execucao-fechada', 'qa-aprovada'] as const
export type EtapaDesde = (typeof ETAPAS_DESDE)[number]
/** Onde a rodada para: `spec` ↔ gate-spec, `plano` ↔ gate-plano, `execucao` ↔ `entregar_para_qa` (decisão 6 do G30), `qa` ↔ `entregar_veredito_qa`, `fechamento` ↔ gate-conclusao, `merge` ↔ gate-merge (a rodada inteira). */
export const ETAPAS_ATE = ['spec', 'plano', 'execucao', 'qa', 'fechamento', 'merge'] as const
export type EtapaAte = (typeof ETAPAS_ATE)[number]
/** Decisão 4 do G30 (Jean, 28/10): 20 s por cartão — a Frequência mostra o gate e a resposta, e o `medir` desconta. */
export const RITMO_PADRAO_DO_DUBLE_MS = 20_000
/** Os marcos em que a ponte grava o instantâneo da atividade (G30 §7), na ordem do ciclo. */
export const ETAPAS_DE_INSTANTANEO = ['spec-aprovada', 'plano-aprovado', 'execucao-fechada', 'qa-aprovada', 'revisao-fechada'] as const
export type EtapaDeInstantaneo = (typeof ETAPAS_DE_INSTANTANEO)[number]

export type TesteJson = {
  /** O nome da referência: `docs/referencias/<referencia>/` (gabarito e pedido) e `~/regua/<referencia>/` (as rodadas). */
  referencia: string
  /** O número desta rodada — o próximo livre em `~/regua/<referencia>/` quando a ponte a completa. */
  rodada: number
  desde: EtapaDesde
  ate: EtapaAte
  ritmoDoDubleMs: number
  /** `<HOME>/regua/<referencia>/rodada-N` — onde a medição, os instantâneos e a linha da régua desta rodada ficam. */
  regua: string
  /** Gravado pela ponte no fim da rodada: a etapa em que parou (`ate`, ou `merge` quando foi até o gate do merge). */
  paradoEm?: string
  /**
   * 02/11: o commit de onde cada repositório parte numa rodada `desde: inicio` (`docs/referencias/<ref>/inicio.json`). Sem ele a
   * PO lê o código de hoje — e a funcionalidade da referência já está na base (a "pendência na OS" entrou na homolog em 29/10).
   * Chave = nome do repositório (ou "projeto" numa pasta só); valor = sha.
   */
  inicio?: Record<string, string>
  /** 02/11: a data da referência (`inicio.json` → `data`): a sessão não vê as atividades arquivadas depois dela. */
  corte?: string
}

const ehInteiro = (v: unknown, minimo: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= minimo

/**
 * Valida a marca de teste como chega do `pedido.json`/da ponte. `desde`, `ate` e `ritmoDoDubleMs` têm padrão (`inicio`,
 * `merge`, 20 s); `referencia`, `rodada` e `regua` são obrigatórios — sem referência não há gabarito nem régua, e sem
 * rodada não há sufixo no slug.
 */
export function validarTeste(x: unknown): Resultado<TesteJson> {
  if (!x || typeof x !== 'object') return falha('teste: precisa ser um objeto { referencia, rodada, desde?, ate?, ritmoDoDubleMs?, regua }')
  const t = x as Record<string, unknown>
  if (!ehTexto(t.referencia) || !/^[a-z0-9][a-z0-9._-]*$/i.test(t.referencia.trim())) return falha('teste.referencia: o nome da referência (letras, dígitos, ".", "_" e "-"), como em docs/referencias/<referencia>/')
  if (!ehInteiro(t.rodada, 0)) return falha('teste.rodada: um inteiro a partir de 0')
  const desde = t.desde === undefined ? 'inicio' : t.desde
  if (!ETAPAS_DESDE.includes(desde as EtapaDesde)) return falha(`teste.desde: uma de ${ETAPAS_DESDE.join(', ')}`)
  const ate = t.ate === undefined ? 'merge' : t.ate
  if (!ETAPAS_ATE.includes(ate as EtapaAte)) return falha(`teste.ate: uma de ${ETAPAS_ATE.join(', ')}`)
  const ritmo = t.ritmoDoDubleMs === undefined ? RITMO_PADRAO_DO_DUBLE_MS : t.ritmoDoDubleMs
  if (!ehInteiro(ritmo, 0)) return falha('teste.ritmoDoDubleMs: milissegundos, inteiro a partir de 0')
  if (!ehTexto(t.regua)) return falha('teste.regua: a pasta da rodada na régua (<HOME>/regua/<referencia>/rodada-N)')
  if (t.paradoEm !== undefined && typeof t.paradoEm !== 'string') return falha('teste.paradoEm: texto')
  if (t.inicio !== undefined) {
    const ok = !!t.inicio && typeof t.inicio === 'object' && !Array.isArray(t.inicio) && Object.values(t.inicio as object).every((v) => typeof v === 'string' && /^[0-9a-f]{7,64}$/.test(v))
    if (!ok) return falha('teste.inicio: { "<repositório>": "<sha>" } — o commit de onde cada repositório parte')
  }
  if (t.corte !== undefined && !(typeof t.corte === 'string' && Number.isFinite(Date.parse(t.corte)))) return falha('teste.corte: uma data ISO (a data da referência)')
  return sucesso({
    ...(t.inicio !== undefined ? { inicio: { ...(t.inicio as Record<string, string>) } } : {}),
    ...(typeof t.corte === 'string' ? { corte: t.corte } : {}),
    referencia: t.referencia.trim(),
    rodada: t.rodada,
    desde: desde as EtapaDesde,
    ate: ate as EtapaAte,
    ritmoDoDubleMs: ritmo,
    regua: t.regua.trim(),
    ...(typeof t.paradoEm === 'string' ? { paradoEm: t.paradoEm } : {})
  })
}
