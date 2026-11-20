/**
 * 16/11 (atividade da Api por base — D1 e a regra do D2): a fase que muda a ENTRADA do sistema inteiro.
 *
 * O fato: a fase 1 pôs um middleware na frente de TODAS as rotas da Api e 123 testes antigos quebraram; a fase 2 virou um mutirão de 80 min.
 * A saída certa (um apoio central em `tests/Apoio` em vez de editar 52 arquivos) só apareceu numa resposta do techlead no meio da fase, e o plano
 * não tinha fase para isso. Agora o plano DECLARA (`atravessa`), CONTA os testes antigos que passam pela entrada (`testes_antigos`) e reserva uma
 * fase PRÓPRIA, logo depois, para migrá-los por um helper único (`migra_testes_antigos`), antes de quem depende da fase.
 *
 * Aqui só a lógica pura: quem chama (`definir_fases`, `aprovar_plano`, a escolha do modelo do dev) recusa, grava e mostra.
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import { pastaIA } from '../pastaIA'

type FaseParaAtravessa = {
  nome: string
  instrucao: string
  depende?: readonly number[]
  atravessa?: boolean
  migra_testes_antigos?: boolean
  tipo?: string
  documentacao?: boolean
  medicao?: boolean
}

/**
 * As palavras que dizem "entrada de tudo" na instrução de uma fase: `middleware` GLOBAL/de grupo/para todas as rotas, `todas as rotas`, `toda rota`,
 * `bootstrap/app`, `prefixo` (de rota). Um empurrão barato: fase que fala nisso e não declara `atravessa` (nem true nem false) é recusada pedindo a
 * declaração explícita.
 *
 * 20/11: a palavra SOLTA "middleware" deixou de recusar (barrou uma fase de cache e uma de teste que não atravessavam nada, em 3 de 9 atividades) e
 * passa a avisar (`RE_MIDDLEWARE_SOLTO`, `avisosDeAtravessa`). Continua recusando quando o texto diz que o middleware é global, de grupo ou vale para
 * todas as rotas — em 17/11 um middleware global não declarado quebrou 123 testes antigos, e esse custo é o motivo de não soltar tudo.
 */
export const RE_ENTRADA_GLOBAL =
  /\bmiddlewares?\b(?=(?:[^.\n]|\.\w){0,60}?(?:\bglobal\b|\bglobais\b|\b(?:de|do|da) grupo\b|\bgrupo inteiro\b|\bna frente de (?:tudo|todas?)\b|\bpara (?:todas?|todo|todos|tudo)\b|\bem (?:todas|toda|tudo)\b))|(?:\bglobal\b|\bglobais\b|\bde grupo\b|\bdo grupo\b)[^.\n]{0,40}?\bmiddlewares?\b|\btodas as rotas\b|\btoda rota\b|\bbootstrap\/app\b|\bprefixos? (?:de|da|das|do|dos) (?:rotas?|endere[cç]os?|urls?)\b|\broute prefix\b/i

/** A palavra "middleware" sem dizer o alcance: só avisa (ver acima). */
export const RE_MIDDLEWARE_SOLTO = /\bmiddlewares?\b/i

const ehFaseDeCodigo = (f: FaseParaAtravessa): boolean => f.tipo !== 'ambiente' && !f.documentacao && !f.medicao

/** `true` se a fase `k` espera (direta ou indiretamente) pela fase `alvo`. */
function esperaPor(fases: readonly FaseParaAtravessa[], k: number, alvo: number, visto = new Set<number>()): boolean {
  if (visto.has(k)) return false
  visto.add(k)
  for (const d of fases[k - 1]?.depende ?? []) if (d === alvo || esperaPor(fases, d, alvo, visto)) return true
  return false
}

/**
 * As recusas do plano sobre a entrada global, juntas numa lista (a ferramenta as devolve numa recusa só).
 *  (2) instrução que fala em entrada global sem declarar `atravessa`;
 *  (1) com alguma fase `atravessa: true`: o plano traz `testes_antigos` { quantos, comando } e, se há testes (quantos > 0), uma fase PRÓPRIA logo
 *      depois (`migra_testes_antigos`, dependendo dela), e quem depende da fase que atravessa espera também a migração.
 */
export function problemasDeAtravessa(fases: readonly FaseParaAtravessa[], testesAntigos?: { quantos: number; comando: string }): string[] {
  const problemas: string[] = []
  for (const [i, f] of fases.entries()) {
    if (!ehFaseDeCodigo(f) || f.atravessa !== undefined) continue
    const m = RE_ENTRADA_GLOBAL.exec(f.instrucao)
    if (m) {
      problemas.push(
        `a fase ${i + 1} ("${f.nome}") fala em "${m[0]}" na instrução e não declara "atravessa": diga \`atravessa: true\` se ela muda a entrada de todas as rotas ou de todo o sistema ` +
          '(middleware global ou de grupo inteiro, prefixo de rota, bootstrap, autenticação/sessão ou conexão de banco de todos os pedidos) ou `atravessa: false` se só mexe numa rota ou num recurso. Na Api por base um middleware na frente de tudo quebrou 123 testes antigos e o plano não tinha fase para eles.'
      )
    }
  }
  const atravessam = fases.map((f, i) => ({ f, numero: i + 1 })).filter(({ f }) => f.atravessa === true)
  if (!atravessam.length) return problemas
  if (!testesAntigos) {
    problemas.push(
      `a fase ${atravessam.map(({ numero }) => numero).join(', ')} atravessa o sistema (\`atravessa: true\`) e o plano não traz "testes_antigos": conte quantos testes antigos passam por essa entrada ` +
        'e escreva o número e o comando de contagem usado ({ "quantos": 123, "comando": "grep -rl \'->getJson\\|->postJson\' tests | wc -l" }).'
    )
    return problemas
  }
  if (testesAntigos.quantos === 0) return problemas
  for (const { f, numero } of atravessam) {
    const migracao = fases[numero]
    if (!migracao || migracao.migra_testes_antigos !== true || !(migracao.depende ?? []).includes(numero)) {
      problemas.push(
        `a fase ${numero} ("${f.nome}") atravessa o sistema e ${testesAntigos.quantos} testes antigos passam por essa entrada: o plano precisa de uma fase PRÓPRIA logo depois (a fase ${numero + 1}, \`migra_testes_antigos: true\`, depende: [${numero}]) ` +
          'que migre os testes antigos por um apoio central (um helper único, ex.: tests/Apoio) em vez de editar arquivo por arquivo, antes das fases que dependem dela.'
      )
      continue
    }
    for (const [k, outra] of fases.entries()) {
      const n = k + 1
      if (n === numero || n === numero + 1 || !ehFaseDeCodigo(outra)) continue
      if ((outra.depende ?? []).includes(numero) && !esperaPor(fases, n, numero + 1)) {
        problemas.push(`a fase ${n} ("${outra.nome}") depende da fase ${numero}, que atravessa o sistema, mas não espera a fase ${numero + 1} (a migração dos testes antigos): inclua ${numero + 1} no "depende" dela.`)
      }
    }
  }
  return problemas
}

/**
 * Os AVISOS do plano sobre a entrada global (não recusam): a fase que só diz "middleware", sem dizer o alcance e sem declarar `atravessa`.
 * Quem chama (`definir_fases`) os põe na resposta, ao lado dos outros avisos do plano.
 */
export function avisosDeAtravessa(fases: readonly FaseParaAtravessa[]): string[] {
  const avisos: string[] = []
  for (const [i, f] of fases.entries()) {
    if (!ehFaseDeCodigo(f) || f.atravessa !== undefined) continue
    if (RE_ENTRADA_GLOBAL.test(f.instrucao) || !RE_MIDDLEWARE_SOLTO.test(f.instrucao)) continue
    avisos.push(`a fase ${i + 1} ("${f.nome}") fala em "middleware": se esta fase muda a entrada de todas as rotas, declare \`atravessa: true\` (e conte os testes antigos); se só mexe numa rota ou num recurso, declare \`atravessa: false\`.`)
  }
  return avisos
}

/** A linha do cartão do plano: "Testes antigos afetados: ~N (fase X migra)". `''` sem a contagem no plano. */
export function blocoDosTestesAntigos(
  testesAntigos: { quantos: number; comando: string } | undefined,
  fases: ReadonlyArray<{ numero: number; migraTestesAntigos?: boolean }>
): string {
  if (!testesAntigos) return ''
  const migram = fases.filter((f) => f.migraTestesAntigos).map((f) => f.numero)
  const quem = testesAntigos.quantos === 0 ? 'nenhuma fase migra: a contagem deu zero' : migram.length ? `fase ${migram.join(', ')} migra` : 'nenhuma fase migra'
  return `\n\n**Testes antigos afetados:** ~${testesAntigos.quantos} (${quem}; contados com \`${testesAntigos.comando.trim().slice(0, 160)}\`)`
}

/**
 * D2 — decisão do Jean (16/11): a fase GRANDE começa o dev em Sonnet 5.5 com esforço médio; o resto segue em Haiku 5.5 com esforço baixo. A decisão
 * inclui MEDIR num projeto de laboratório antes de valer nos outros, então a regra nasce DESLIGADA e liga por projeto.
 *
 * Onde mora o botão — duas chaves, qualquer uma liga: (1) a ficha do projeto (`fichaLigaDevGrande`, não exige mexer no serviço da ponte) ou (2) a variável de
 * ambiente da ponte, lida UMA vez: `MIKOSHI_DEV_GRANDE_EM_SONNET` com os apelidos dos projetos separados por vírgula (ex.: `laboratorio`). Nenhuma = desligado.
 */
export const VARIAVEL_DO_DEV_GRANDE = 'MIKOSHI_DEV_GRANDE_EM_SONNET'

export function lerProjetosDoDevGrande(env: Record<string, string | undefined>): Set<string> {
  return new Set(
    (env[VARIAVEL_DO_DEV_GRANDE] ?? '')
      .split(',')
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean)
  )
}

let projetosLidosDoProcesso: Set<string> | null = null

/**
 * A chave na FICHA do projeto: `docs/.IA/environment/ambientes.json` tem um ambiente por chave de primeiro nível (todo valor ali é um ambiente, validado),
 * então a chave booleana `devGrandeEmSonnet: true` vai DENTRO de qualquer ambiente da ficha (o validador de ambientes ignora chave que não conhece).
 * Lê o JSON cru, sem o validador estrito de `lerAmbientes`: ficha ausente, ilegível ou sem a chave = desligado, nunca erro.
 */
export function fichaLigaDevGrande(pastaDoProjeto: string): boolean {
  try {
    const bruto = JSON.parse(readFileSync(join(pastaIA(pastaDoProjeto), 'environment', 'ambientes.json'), 'utf8')) as unknown
    if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) return false
    return Object.values(bruto as Record<string, unknown>).some((amb) => typeof amb === 'object' && amb !== null && (amb as Record<string, unknown>).devGrandeEmSonnet === true)
  } catch {
    return false
  }
}

/**
 * A regra está ligada para este projeto? Liga se a ficha disser `true` (`pastaDoProjeto`) OU se o apelido estiver na variável. `env` só o teste passa;
 * sem ele vale a lista do processo, lida uma vez.
 */
export function devGrandeEmSonnetLigado(apelido: string, env?: Record<string, string | undefined>, pastaDoProjeto?: string): boolean {
  const lista = env ? lerProjetosDoDevGrande(env) : (projetosLidosDoProcesso ??= lerProjetosDoDevGrande(process.env))
  return lista.has(apelido.trim().toLowerCase()) || (!!pastaDoProjeto && fichaLigaDevGrande(pastaDoProjeto))
}

/**
 * D2: a fase é "grande" — começa em Sonnet com esforço médio quando a regra está ligada para o projeto. Grande = `atravessa: true` OU atende 5 critérios ou mais.
 * Um critério repetido em `atende` conta uma vez. `motivo` é o que `modeloSugeridoParaFase` devolve ao dizer por que subiu.
 */
export const CRITERIOS_DA_FASE_GRANDE = 5

export function faseGrande(fase: { atravessa?: boolean; atende?: readonly string[] }): { grande: boolean; motivo: string } {
  if (fase.atravessa === true) return { grande: true, motivo: 'fase que atravessa o sistema' }
  const criterios = new Set((fase.atende ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean)).size
  if (criterios >= CRITERIOS_DA_FASE_GRANDE) return { grande: true, motivo: `atende ${criterios} critérios` }
  return { grande: false, motivo: '' }
}
