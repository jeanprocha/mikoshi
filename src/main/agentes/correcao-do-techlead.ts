/**
 * G.29 melhorias por agente, bloco 1b (docs/G29-AGENTES-DA-ATIVIDADE.md §10, decisão 8 do Jean, 27/10 à noite): O TECHLEAD
 * CORRIGE COM AUTONOMIA o que é pequeno e está no contexto da atividade.
 *
 * O caso que pagou: na atividade "Arquivar tarefas" (27/10) a fase 12 ("README") ficou presa quando a guarda recusou prosa de
 * documento numa fase `so_comentario`; o techlead foi para a triagem (correto pelo contrato de então), a triagem decidiu, a guarda
 * seguiu recusando, e duas triagens e 15 minutos depois ele não tinha como fechar. Problema pequeno, dentro do contexto da
 * fase, que um techlead resolve em uma instrução curta — mas ele não tinha como abrir a fase.
 *
 * Agora ele tem, com limites que ESTA FERRAMENTA MEDE (o contrato diz a regra; a máquina a aplica — nunca a palavra do modelo):
 *  (a) a fase serve a critério que a SPEC já aprovou;
 *  (b) a instrução cita só arquivos que a atividade já tocou, ou os testes deles — e nunca documentação (essa é da Arquiteta);
 *  (c) a instrução tem até 400 caracteres;
 *  (d) o `motivo` diz o que o review, o teste ou a verificação mostrou;
 *  (e) no máximo `TETO_DE_CORRECOES_DO_TECHLEAD` por atividade;
 *  (f) `padroes`, como em qualquer fase de código (o serviço confere).
 * Acima do teto, ou fora dos limites, o caminho é `pedir_triagem` — a recusa diz qual limite estourou.
 *
 * Módulo PURO em relação ao servidor (o `fs` só lê os `fases/fase-N.diff`): `arquiteta.ts` junta o estado e chama.
 */
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { ehDocumentacaoDeFase } from './documentacao'
import { TETOS_DOS_AGENTES } from './descricoes'

/** Quantas fases de correção o techlead abre sozinho por atividade. A 4ª é triagem: a Arquiteta decide se vale o replanejamento. */
export const TETO_DE_CORRECOES_DO_TECHLEAD = TETOS_DOS_AGENTES.correcoesDoTechlead
/** A instrução de uma correção do techlead: curta de propósito — se não cabe, o problema não é "pequeno e no contexto". */
export const TETO_INSTRUCAO_DA_CORRECAO = TETOS_DOS_AGENTES.instrucaoDaCorrecao
/** O `motivo` (o que o review, o teste ou a verificação mostrou): o mesmo teto de `acrescentar_fase`. */
export const TETO_MOTIVO_DA_CORRECAO = TETOS_DOS_AGENTES.motivoDaCorrecao

/** O que fecha toda recusa: o caminho que sobra. */
const SAIDA = ' Fora desses limites o caminho é pedir_triagem — a arquiteta decide.'

/** Caminho como o diff e as instruções o escrevem: barras normais, sem `./`, sem crases. */
function limpo(arquivo: string): string {
  return arquivo.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/`/g, '')
}

/** Mesmo arquivo? O diff traz o caminho a partir da raiz do repositório e a instrução pode citar só o final (ou o contrário). */
export function mesmoArquivoDaFase(a: string, b: string): boolean {
  const x = limpo(a).toLowerCase()
  const y = limpo(b).toLowerCase()
  if (!x || !y) return false
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`)
}

/** O nome do teste sem os marcadores (`foo.test.js`, `foo.spec.ts`, `foo_test.py`, `test_foo.py`, `testar-foo.mjs`) — para achar de quem ele é. */
function raizDoTeste(caminho: string): { teste: boolean; raiz: string } {
  const partes = limpo(caminho).toLowerCase().split('/').filter(Boolean)
  const nome = partes[partes.length - 1] ?? ''
  const semExt = nome.replace(/\.[^.]+$/, '')
  const pastaDeTeste = partes.slice(0, -1).some((p) => ['tests', 'test', '__tests__', 'spec', 'specs'].includes(p))
  const marcador = /\.(test|spec)$|_test$|_spec$|^test_|^testar[-_.]?/.test(semExt)
  const raiz = semExt.replace(/\.(test|spec)$/, '').replace(/_(test|spec)$/, '').replace(/^test_/, '').replace(/^testar[-_.]?/, '')
  return { teste: pastaDeTeste || marcador, raiz }
}

/** O nome de um arquivo sem pasta nem extensão — o que o seu teste repete (`src/foo.js` → `foo`). */
function raizDoArquivo(caminho: string): string {
  const nome = limpo(caminho).toLowerCase().split('/').filter(Boolean).pop() ?? ''
  return nome.replace(/\.[^.]+$/, '')
}

/** O `candidato` é arquivo de teste de algum dos `tocados` (mesmo nome com `.test`/`.spec`/`testar`/`tests/`)? */
export function ehTesteDeArquivoTocado(candidato: string, tocados: readonly string[]): boolean {
  const { teste, raiz } = raizDoTeste(candidato)
  if (!teste || !raiz) return false
  return tocados.some((t) => raizDoArquivo(t) === raiz)
}

/** Os caminhos de um `git diff` (a chave `diff --git a/X b/Y` → Y). */
export function caminhosDoDiff(diff: string): string[] {
  const achados = new Set<string>()
  const re = /^diff --git a\/(.+?) b\/(.+)$/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(diff))) achados.add((m[2] || m[1]).trim())
  return [...achados]
}

/** A união dos arquivos de todos os `fases/fase-N.diff` da atividade (o snapshot acumulado que `executar_fase` grava). */
export function arquivosDosSnapshotsDeFase(pastaDaAtividade: string): string[] {
  const pasta = join(pastaDaAtividade, 'fases')
  if (!existsSync(pasta)) return []
  const todos = new Set<string>()
  for (const nome of readdirSync(pasta)) {
    if (!/^fase-\d+\.diff$/.test(nome)) continue
    try {
      for (const c of caminhosDoDiff(readFileSync(join(pasta, nome), 'utf8'))) todos.add(c)
    } catch {
      // snapshot ilegível: o que ele tinha ainda aparece nas instruções das fases ok
    }
  }
  return [...todos]
}

/** O que a atividade já tocou, como a ferramenta mede: snapshots das fases + o que as fases ok tocaram (medido) + o que as instruções das fases ok citam. */
export function arquivosTocadosPelaAtividade(
  pastaDaAtividade: string,
  fases: ReadonlyArray<{ estado: string; instrucao: string; arquivosTocados?: string[] }>,
  citados: (instrucao: string) => string[]
): string[] {
  const todos = new Set<string>(arquivosDosSnapshotsDeFase(pastaDaAtividade))
  for (const f of fases) {
    if (f.estado !== 'ok') continue
    for (const c of f.arquivosTocados ?? []) todos.add(limpo(c))
    for (const c of citados(f.instrucao)) todos.add(limpo(c))
  }
  return [...todos]
}

export type FaseDaCorrecao = {
  nome: string
  instrucao: string
  atende?: string[] | string
  documentacao?: boolean
  so_comentario?: boolean
  tipo?: string
  repositorio?: string
}

/**
 * Os limites da correção do techlead, medidos. Devolve a recusa reparadora (qual limite estourou, o que fazer) ou `null`.
 * `criterios` são os `Cn` da SPEC; `jaAbertas` quantas correções do techlead a atividade já tem; `tocados` o que ela já mexeu.
 */
export function problemaDaCorrecaoDoTechlead(entrada: {
  fases: readonly FaseDaCorrecao[]
  motivo: string
  criterios: readonly string[]
  jaAbertas: number
  tocados: readonly string[]
  citados: (instrucao: string) => string[]
}): string | null {
  const { fases, motivo, criterios, jaAbertas, tocados, citados } = entrada
  // (e) o teto, antes de tudo: com ele estourado nenhuma instrução boa muda o caminho.
  if (jaAbertas + fases.length > TETO_DE_CORRECOES_DO_TECHLEAD) {
    return (
      `limite (e) da correção do techlead: já foram abertas ${jaAbertas} de ${TETO_DE_CORRECOES_DO_TECHLEAD} por atividade e esta chamada abriria mais ${fases.length}.` +
      ' Uma quarta correção é sinal de que o problema não é pequeno — o plano pode estar errado.' +
      SAIDA
    )
  }
  // (d) o motivo: o fato que o review, o teste ou a verificação mostrou.
  const m = motivo.trim()
  if (m.length < 10) {
    return `limite (d) da correção do techlead: "motivo" é obrigatório — diga o que o review, o teste ou a verificação MOSTROU (o fato, até ${TETO_MOTIVO_DA_CORRECAO} caracteres), não "ajuste".${SAIDA}`
  }
  const ids = new Set(criterios.map((c) => c.toUpperCase()))
  for (const [i, f] of fases.entries()) {
    const rotulo = `fases[${i}] ("${f.nome}")`
    if (f.documentacao === true) {
      return `${rotulo}: documentação é da arquiteta (decisão 9 do Jean): ela a faz no fechamento com \`documentar\`. Registre o que faltou em registrar_achado (nível corrige) e siga.`
    }
    if (f.tipo === 'ambiente') return `${rotulo}: fase de ambiente não é correção do techlead.${SAIDA}`
    // (c) a instrução curta.
    const instrucao = f.instrucao.trim()
    if (instrucao.length > TETO_INSTRUCAO_DA_CORRECAO) {
      return `limite (c) da correção do techlead: ${rotulo}.instrucao tem ${instrucao.length} caracteres e o limite é ${TETO_INSTRUCAO_DA_CORRECAO} — corte para o essencial (o QUE mudar e COMO entregar, em que arquivo).${SAIDA}`
    }
    // (a) o critério já aprovado.
    const atende = (Array.isArray(f.atende) ? f.atende : typeof f.atende === 'string' ? f.atende.split(/[,;]/) : []).map((x) => x.trim().toUpperCase()).filter((x) => x && !/^(NADA|NENHUM|NENHUMA|-|—|N\/A)$/.test(x))
    const inexistentes = atende.filter((id) => !ids.has(id))
    if (inexistentes.length) {
      return `limite (a) da correção do techlead: ${rotulo} atende ${inexistentes.join(', ')}, que não existe na SPEC aprovada (critérios: ${[...ids].join(', ') || 'nenhum'}). A correção do techlead serve só a critério que a SPEC já prometeu.${SAIDA}`
    }
    if (ids.size > 0 && atende.length === 0 && f.so_comentario !== true) {
      return `limite (a) da correção do techlead: ${rotulo} não diz qual critério da SPEC (${[...ids].join(', ')}) ela cumpre — "atende" é obrigatório: correção que não serve a critério aprovado é escopo, não correção.${SAIDA}`
    }
    // (b) os arquivos: só os que a atividade tocou (ou os testes deles), e nunca documentação.
    const citadosNaFase = citados(instrucao).map(limpo).filter(Boolean)
    if (citadosNaFase.length === 0) {
      return `limite (b) da correção do techlead: ${rotulo}.instrucao não cita arquivo nenhum — a ferramenta mede o que a correção toca, então diga o(s) arquivo(s) entre crases (ex.: \`bin/tarefa.js\`), todos já tocados pela atividade.${SAIDA}`
    }
    const docs = citadosNaFase.filter((c) => ehDocumentacaoDeFase(c))
    if (docs.length) {
      return `limite (b) da correção do techlead: ${rotulo} cita documentação (${docs.map((d) => `\`${d}\``).join(', ')}) — documentação é da arquiteta, no fechamento (\`documentar\`, decisão 9 do Jean), nunca de fase do techlead. Se faltou documento, registre o fato com registrar_achado.`
    }
    const fora = citadosNaFase.filter((c) => !tocados.some((t) => mesmoArquivoDaFase(t, c)) && !ehTesteDeArquivoTocado(c, tocados))
    if (fora.length) {
      const lista = tocados.slice(0, 8).map((t) => `\`${t}\``).join(', ')
      return `limite (b) da correção do techlead: ${rotulo} cita ${fora.map((c) => `\`${c}\``).join(', ')}, que a atividade ainda não tocou nem é teste de arquivo tocado (tocados: ${lista || 'nenhum'}${tocados.length > 8 ? ` e mais ${tocados.length - 8}` : ''}).${SAIDA}`
    }
  }
  return null
}

/**
 * Os números das fases `ok` que tocaram os mesmos arquivos que a correção cita — a correção depende delas (ela corrige o que
 * elas fizeram, e não pode rodar antes). `tocadosPorFase` junta o medido e o citado na instrução de cada fase ok.
 */
export function fasesQueTocaramOsMesmosArquivos(
  citadosDaCorrecao: readonly string[],
  fasesOk: ReadonlyArray<{ numero: number; tocados: readonly string[] }>
): number[] {
  return fasesOk
    .filter((f) => f.tocados.some((t) => citadosDaCorrecao.some((c) => mesmoArquivoDaFase(t, c)) || citadosDaCorrecao.some((c) => ehTesteDeArquivoTocado(c, [t]))))
    .map((f) => f.numero)
}
