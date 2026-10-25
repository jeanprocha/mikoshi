import { copyFileSync, existsSync, readFileSync } from 'fs'
import { join } from 'path'

/**
 * Os DOIS DOCUMENTOS VIVOS do modo trabalho (etapa 8.6,
 * docs/G8-MIKOSHI-SERVIDOR.md §0.6 e §6.1).
 *
 * ONDE ELES MORAM, e por quê: em `/home/jean/` **na VPS**, ao lado de
 * `atividades/` e `backlog/`. A decisão do Jean (§0.6) é que tudo de que o modo
 * trabalho precisa mora na VPS, porque o destino é ele trabalhar do celular ou
 * do PC de outra pessoa — e um contrato que só existe no Windows é uma porta a
 * menos. Não vão para `~/mikoshi-ponte/`: aquela pasta é destino de `scp` e é
 * reescrita a cada arranque do app, e arquivo que o Jean edita não pode morar
 * onde a máquina sobrescreve.
 *
 * QUEM LÊ: a própria VPS, nos dois lugares onde um contrato vira system prompt
 * — `ponte-arquiteta.mjs` (a arquiteta) e `ponte-trabalho.mjs` (o executor).
 * Este arquivo é compilado para `ponte/metodologia.bundle.mjs` por
 * `npm run build:ponte`, do mesmo jeito que o `envelope.ts` e o `arquiteta.ts`:
 * uma implementação só, na linguagem do repositório, rodando dos dois lados.
 *
 * A SEMENTE deixou de ser um template literal aqui dentro e virou
 * `ponte/metodologia.md` (+ `ponte/claude-especialista.md`), copiados para
 * `~/mikoshi-ponte/` junto com a ponte. Motivo: a semente divergir do arquivo
 * vivo já causou bug (§0.3.3 — ela não apontava a `.IA` e o executor avulso
 * nascia cego), e enquanto era código escapado dentro de uma crase a
 * divergência era invisível. Sendo um `.md`, é um `diff` de uma linha.
 */

/** Nome dos dois arquivos, igual na semente e no lugar vivo — o que muda é a pasta. */
export const ARQUIVO_METODOLOGIA = 'metodologia.md'
export const ARQUIVO_ESPECIALISTA = 'claude-especialista.md'

/**
 * A língua de tudo que a Frequência mostra (24/10): o Jean via mensagens em inglês — a narração, o resumo de fase e a
 * `description` que o Claude Code põe em cada comando Bash são texto de MODELO, e sem uma linha dizendo a língua o
 * modelo escreve na do código que está lendo. Fica aqui, e não no `metodologia.md`, porque o arquivo que dirige a
 * sessão é o VIVO da VPS (a semente só vale em instalação nova): uma linha no código chega aos três contratos
 * (arquiteta, executor, revisor) e à consulta `/arquiteta` sem depender de alguém copiar o texto para a VPS.
 */
export const REGRA_DE_IDIOMA =
  'Escreva tudo em português do Brasil, inclusive a `description` dos comandos. Não traduza nomes de código, comandos nem a saída de programas.'

/** Extrai o conteúdo entre "## <título>" e o próximo "##" (ou o fim). */
function extrairSecao(md: string, titulo: string): string {
  const re = new RegExp(`##\\s*${titulo}\\s*\\n([\\s\\S]*?)(?=\\n##\\s|$)`, 'i')
  return md.match(re)?.[1]?.trim() ?? ''
}

/**
 * Recorta uma subsecao `### <titulo>` de dentro de um contrato ja extraido.
 *
 * Ela vai ate o proximo `###` ou ate o fim — e por isso as secoes situacionais
 * foram movidas para o FIM dos seus contratos antes desta mudanca. No meio, o
 * recorte levaria junto o que vem depois: no contrato do revisor, "O que
 * procurar, nesta ordem" e prosa solta apos a subsecao do git cego, e cortar
 * uma teria cortado os quatro criterios centrais do review.
 */
function partirSubsecao(contrato: string, titulo: string): { base: string; bloco: string } {
  const re = new RegExp(`\\n?###\\s*${titulo}\\s*\\n[\\s\\S]*?(?=\\n###\\s|$)`, 'i')
  const m = contrato.match(re)
  // Subseção ausente (alguém a apagou do arquivo vivo) não é erro: o contrato
  // sai inteiro e o pedido sai sem o bloco, em vez de quebrar o ciclo.
  if (!m) return { base: contrato, bloco: '' }
  const base = (contrato.slice(0, m.index) + contrato.slice(m.index! + m[0].length))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { base, bloco: m[0].trim() }
}

/**
 * `partirSubsecao`, repetida para VÁRIOS títulos do mesmo contrato (2026-09-10,
 * item 18 do PONTOS-FRACOS-ARQUITETA).
 *
 * O executor e o revisor tinham uma seção situacional cada; o contrato da
 * arquiteta — o maior dos três, e o único que nunca tinha sido recortado —
 * tem quatro (homolog, fase paralela, recusa no gate, pendência de
 * consolidação). Cada `partirSubsecao` já devolve a base SEM aquele bloco, e
 * como a extração é por título (não por posição), aplicar uma de cada vez
 * sobre a base anterior funciona não importa a ordem dos títulos na lista:
 * cada `###` só encontra o próprio bloco, nunca o de outro título já
 * removido.
 */
function partirSubsecoes(
  contrato: string,
  titulos: string[]
): { base: string; blocos: Record<string, string> } {
  let base = contrato
  const blocos: Record<string, string> = {}
  for (const titulo of titulos) {
    const r = partirSubsecao(base, titulo)
    base = r.base
    blocos[titulo] = r.bloco
  }
  return { base, blocos }
}

/**
 * As seções situacionais recortadas de DENTRO do contrato da arquiteta
 * (2026-09-10, item 18 do PONTOS-FRACOS-ARQUITETA.md) — chave que
 * `carregarContratos` devolve em `situacionais` → título exato do `###` no
 * `metodologia.md`. A chave é o que o chamador (quem constrói o system
 * prompt de cada turno, ou anexa a um resultado de ferramenta) usa para pedir
 * o bloco certo na hora certa; o título é só o que liga a chave ao texto.
 *
 * Por que estas quatro, e não outras: das nove fases do contrato, só estas
 * têm um GATILHO detectável antes de a fase começar — o pedido menciona
 * homolog/prod, `executar_fases` está rodando fases em paralelo,
 * `aprovar_plano` voltou com recusa, `observar_projeto`/`git status` mostrou
 * nada para commitar ou um caminho ignorado. As outras cinco fases (SPEC,
 * PLANO, EXECUÇÃO em série, REVIEW, HISTÓRIA, MODELO, esforço proporcional)
 * acontecem em toda atividade, sem exceção — cortá-las não economizaria
 * orçamento no caso comum, só tiraria delas quem precisa na hora comum.
 */
export const TITULOS_SITUACIONAIS_ARQUITETA: Record<string, string> = {
  'arquiteta:homolog': 'Pedido sobre um problema relatado em homolog ou produção',
  'arquiteta:paralela': 'Executando fases em paralelo',
  'arquiteta:gate-recusa': 'Quando o gate recusa o plano',
  'arquiteta:consolidacao-pendencia': 'Quando não há commit, ou um arquivo está ignorado'
}

/**
 * Os títulos `###` do executor e do revisor (8.7a) — já existiam como string
 * literal solta nas duas chamadas de `partirSubsecao`, dentro de
 * `carregarContratos`. Exportados aqui (2026-09-10) para não duplicar a lista
 * em `scripts/contar-instrucoes.mjs`: o script importa estas constantes do
 * bundle para saber quais `###` são situacionais e não contá-las na conta de
 * "o que a sessão recebe sempre" — sem isso, cada seção situacional nova
 * teria que ser ensinada aos dois arquivos, e um dos dois ia ficar para trás.
 */
export const TITULO_SITUACIONAL_EXECUTOR = 'Quando você é uma fase PARALELA'
export const TITULO_SITUACIONAL_REVISOR = 'Quando o git não mostra a mudança'

/**
 * Lê o arquivo vivo, criando-o a partir da semente quando ainda não existe.
 *
 * É aqui que "instalação nova não nasce sem contrato" se resolve: o primeiro
 * pedido que chega numa VPS limpa encontra o arquivo faltando e o cria antes de
 * ler. Nenhum passo de instalação para alguém esquecer.
 */
function lerVivoOuSemear(vivoDir: string, sementeDir: string, nome: string): string {
  const vivo = join(vivoDir, nome)
  const semente = join(sementeDir, nome)
  try {
    if (!existsSync(vivo) && existsSync(semente)) copyFileSync(semente, vivo)
    return readFileSync(vivo, 'utf8')
  } catch {
    // Degradar para a semente é melhor que subir sem contrato: sem ela o
    // executor volta a ser cego (§0.3.3) e a arquiteta perde o ciclo inteiro.
    try {
      return readFileSync(semente, 'utf8')
    } catch {
      return ''
    }
  }
}

export type Metodologia = {
  /** System prompt da sessão da ARQUITETA (ponte-arquiteta.mjs). */
  arquiteta: string
  /** System prompt da sessão que roda dentro do projeto (ponte-trabalho.mjs). */
  executor: string
  /**
   * System prompt da sessão de REVIEW (etapa 8.7a) — a mesma ponte do
   * executor, com sessão nova e envelope somente leitura.
   *
   * Contrato próprio, e não um parágrafo dentro do contrato do executor,
   * porque o que se pede aos dois é oposto: o executor faz o que foi pedido e
   * não expande escopo; o revisor não faz nada e existe justamente para
   * apontar o que ninguém pediu. Misturar os dois num texto só é pedir que o
   * modelo escolha metade — e a metade que ele escolheria é a de agir.
   */
  revisor: string
  /**
   * As secoes que so valem em UMA situacao, recortadas dos contratos acima e
   * entregues so a quem esta nela (2026-09-04, progressive disclosure).
   *
   * POR QUE RECORTAR. O que degrada a obediencia nao e o tamanho do texto, e o
   * numero de instrucoes: o campo mede ~150-200 seguidas com consistencia
   * razoavel, com ~50 ja gastas pelo harness, e a degradacao e UNIFORME — o
   * modelo nao ignora a regra nova, ignora todas um pouco. Cada regra
   * situacional que fica no contrato base enfraquece as que valem sempre, e
   * nenhum eval individual acusa isso: a suite testa seis propriedades, nao as
   * cento e tantas instrucoes (docs/PESQUISA-METODOLOGIA-2026-09.md, ponto 2).
   *
   * O TEXTO CONTINUA NO metodologia.md. Isto nao move regra para o codigo — o
   * codigo so escolhe qual secao anexar, e a escolha e mecanica (esta fase e
   * paralela? o git enxerga estes caminhos?). A regra de lugar (docs/G8 §6.11)
   * fica intacta: passos no contrato, mecanica no codigo.
   *
   * Chave ausente vale string vazia: se alguem apagar a secao do arquivo vivo,
   * o pedido sai sem ela em vez de quebrar.
   *
   * Chaves de hoje: `executor:paralela`, `revisor:git-cego` (8.7a) e, desde
   * 2026-09-10 (item 18 do PONTOS-FRACOS-ARQUITETA.md), quatro recortadas do
   * contrato da arquiteta — `arquiteta:homolog`, `arquiteta:paralela`,
   * `arquiteta:gate-recusa`, `arquiteta:consolidacao-pendencia` (ver
   * `TITULOS_SITUACIONAIS_ARQUITETA`, acima). Este arquivo só extrai e
   * nomeia os blocos; QUEM anexa cada um, e no momento certo, é quem monta o
   * system prompt do turno da arquiteta ou o resultado da ferramenta
   * correspondente — isso não mora aqui, do mesmo jeito que anexar
   * `executor:paralela` não mora aqui (é `ponte-arquiteta.mjs` quem decide).
   */
  situacionais: Record<string, string>
}

/**
 * Os dois contratos prontos para virar system prompt — cada um já com o
 * `claude-especialista.md` anexado.
 *
 * O especialista vai para os DOIS de propósito (§6.1): quem escreve a
 * instrução da fase é a arquiteta ("o quê fazer e como entregar"), então ela
 * precisa saber que capacidade existe para mandar usar; quem invoca é o
 * executor, que precisa saber como. Ligar só num dos lados deixaria o outro
 * adivinhando — e é a arquiteta que decide modelo por fase.
 *
 * Compor aqui, e não em cada ponte, é o que impede as duas de anexarem coisas
 * diferentes com o tempo.
 *
 * `vivoDir` é `/home/jean` na VPS; `sementeDir` é `~/mikoshi-ponte` (ou a pasta
 * `ponte/` do repositório, quando quem chama é o lado Windows).
 */
export function carregarContratos(vivoDir: string, sementeDir: string): Metodologia {
  const md = lerVivoOuSemear(vivoDir, sementeDir, ARQUIVO_METODOLOGIA)
  const especialista = lerVivoOuSemear(vivoDir, sementeDir, ARQUIVO_ESPECIALISTA).trim()
  const anexo = especialista
    ? `\n\n---\n\n# O que o Claude Code sabe fazer\n\nO bloco abaixo é FATO verificável na documentação oficial da Anthropic, não opinião — cada afirmação carrega a URL da fonte. Use-o para escolher o mecanismo certo; se ele não menciona uma capacidade, trate como não confirmada.\n\n${especialista}`
    : ''
  const executor = partirSubsecao(extrairSecao(md, 'Contrato do executor'), TITULO_SITUACIONAL_EXECUTOR)
  const revisor = partirSubsecao(extrairSecao(md, 'Contrato do revisor'), TITULO_SITUACIONAL_REVISOR)
  const arquiteta = partirSubsecoes(
    extrairSecao(md, 'Contrato da arquiteta'),
    Object.values(TITULOS_SITUACIONAIS_ARQUITETA)
  )
  // Chave → bloco: TITULOS_SITUACIONAIS_ARQUITETA guarda chave → título; o
  // que `partirSubsecoes` devolve é título → bloco. Uma chave cujo título não
  // existe mais no arquivo vivo (alguém apagou a seção) cai no mesmo caso já
  // tratado por `partirSubsecao`: bloco vazio, nunca erro.
  const situacionaisArquiteta: Record<string, string> = {}
  for (const [chave, titulo] of Object.entries(TITULOS_SITUACIONAIS_ARQUITETA)) {
    situacionaisArquiteta[chave] = arquiteta.blocos[titulo] ?? ''
  }

  // No FIM, depois do anexo do especialista (todo em inglês técnico, com URLs): a última instrução é a que pesa mais.
  const idioma = `\n\n---\n\n${REGRA_DE_IDIOMA}`
  return {
    arquiteta: arquiteta.base + anexo + idioma,
    executor: executor.base + anexo + idioma,
    revisor: revisor.base + anexo + idioma,
    situacionais: {
      'executor:paralela': executor.bloco,
      'revisor:git-cego': revisor.bloco,
      ...situacionaisArquiteta
    }
  }
}
