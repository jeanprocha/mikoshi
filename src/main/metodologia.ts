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
 * modelo escreve na do código que está lendo. Fica aqui, e não só no `metodologia.md`, porque o arquivo que dirige a
 * sessão é o VIVO da VPS (a semente só vale em instalação nova): uma linha no código chega ao executor (que a leva no fim
 * do contrato, depois do anexo em inglês) e à consulta `/arquiteta` sem depender de alguém copiar o texto para a VPS. Nos
 * outros papéis a regra está no `## Núcleo` (G.29), condensada.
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
 * As seções situacionais NOVAS do G.29 (2026-10-27) — chave → título exato do `###` em `## Seções situacionais`.
 *
 * Ficam numa constante à parte de `TITULOS_SITUACIONAIS_ARQUITETA` de propósito: aquela é a lista das quatro que o
 * `arquiteta.ts` de hoje já consome, e `scripts/testar-situacionais.mjs` exige consumidor para toda chave dela. Estas
 * três só ganham consumidor no passo 1c/1d (as pernas do techlead, da QA e da triagem), e uma chave nova só aparece em
 * `situacionais` quando o arquivo TEM o bloco: quem consome pergunta por `situacionais['…']?.trim()`, como já faz.
 */
export const TITULOS_SITUACIONAIS_NOVOS: Record<string, string> = {
  'techlead:paralela': 'techlead: fases em paralelo',
  'qa:sem-tela': 'qa: sem tela',
  'arquiteta:triagem': 'arquiteta: triagem'
}

/** O título da seção que reúne as situacionais da arquiteta, do techlead e da QA (as do executor e do revisor ficam DENTRO dos contratos deles). */
export const TITULO_SECAO_SITUACIONAIS = 'Seções situacionais'

/**
 * Os tetos de tamanho (em caracteres) de cada contrato — G.29 §2/§4: contrato curto por papel, porque regra em contexto
 * longo decai e o harness paga o preâmbulo a cada passo. O executor e o revisor ficam de fora: são os textos de hoje,
 * já curtos, e o executor leva o `claude-especialista.md` por cima. `scripts/testar-metodologia.mjs` FALHA acima disto.
 */
export const TETOS = { nucleo: 5000, po: 8000, arquiteta: 8000, techlead: 8000, qa: 8000 } as const

/** Os papéis que têm contrato. */
export type Papel = 'po' | 'arquiteta' | 'techlead' | 'executor' | 'qa' | 'revisor'

/** Os momentos da arquiteta: cada um é uma sessão (G.29 §4.2) com o seu `### Momento: …`. FLUXO-V3 (30/10): `revisao` é o review do código antes da publicação. */
export type Momento = 'plano' | 'triagem' | 'revisao' | 'fechamento'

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

/** Lê um arquivo de texto; ausente ou ilegível vale string vazia (a semente ausente não derruba o carregamento). */
function lerArquivo(caminho: string): string {
  try {
    return readFileSync(caminho, 'utf8')
  } catch {
    return ''
  }
}

export type Metodologia = {
  /**
   * O NÚCLEO (G.29): o que vale para todo papel, até `TETOS.nucleo` caracteres. A ponte o põe na frente do contrato de
   * cada sessão (`comporContrato`), e é nele que está a regra de idioma de todos os papéis exceto a do executor, que a
   * carrega também no fim do contrato dele, depois do anexo em inglês.
   */
  nucleo: string
  /** Contrato da PO (a sessão do entendimento e da SPEC). */
  po: string
  /**
   * Contrato da ARQUITETA — os momentos (`### Momento: plano|triagem|revisao|fechamento`) e o `### Sem PO`. Sem as seções
   * situacionais, sem o anexo do especialista e sem a regra de idioma (essa agora vem do núcleo). O nome é o mesmo de
   * antes, para `ponte-arquiteta.mjs` não mudar neste passo.
   */
  arquiteta: string
  /** Contrato do TECHLEAD (a condução das fases). */
  techlead: string
  /**
   * System prompt da sessão que roda dentro do projeto (ponte-trabalho.mjs): o contrato do executor/dev, o
   * `claude-especialista.md` e a regra de idioma. É o ÚNICO papel que recebe o especialista (G.29: quem invoca a
   * capacidade é o executor; a arquiteta não escolhe mais o mecanismo, o techlead só dá a instrução).
   */
  executor: string
  /** Contrato da QA (a prova dos critérios pela interface). */
  qa: string
  /**
   * System prompt da sessão de REVIEW (etapa 8.7a) — a mesma ponte do executor, com sessão nova e envelope somente
   * leitura.
   *
   * Contrato próprio, e não um parágrafo dentro do contrato do executor, porque o que se pede aos dois é oposto: o
   * executor faz o que foi pedido e não expande escopo; o revisor não faz nada e existe justamente para apontar o que
   * ninguém pediu. Misturar os dois num texto só é pedir que o modelo escolha metade — e a metade que ele escolheria
   * é a de agir.
   */
  revisor: string
  /**
   * As secoes que so valem em UMA situacao, recortadas e entregues so a quem esta nela (2026-09-04, progressive
   * disclosure).
   *
   * POR QUE RECORTAR. O que degrada a obediencia nao e o tamanho do texto, e o numero de instrucoes: o campo mede
   * ~150-200 seguidas com consistencia razoavel, com ~50 ja gastas pelo harness, e a degradacao e UNIFORME — o modelo
   * nao ignora a regra nova, ignora todas um pouco. Cada regra situacional que fica no contrato base enfraquece as
   * que valem sempre, e nenhum eval individual acusa isso (docs/PESQUISA-METODOLOGIA-2026-09.md, ponto 2).
   *
   * O TEXTO CONTINUA NO metodologia.md. Isto nao move regra para o codigo — o codigo so escolhe qual secao anexar, e
   * a escolha e mecanica. Chave ausente vale string vazia nas de antes: se alguem apagar a secao do arquivo vivo, o
   * pedido sai sem ela em vez de quebrar.
   *
   * Chaves de antes (sempre presentes): `executor:paralela`, `revisor:git-cego` e as quatro da arquiteta
   * (`arquiteta:homolog`, `arquiteta:paralela`, `arquiteta:gate-recusa`, `arquiteta:consolidacao-pendencia`). Chaves
   * do G.29 (só presentes quando o arquivo tem o bloco): `techlead:paralela`, `qa:sem-tela`, `arquiteta:triagem`.
   * QUEM anexa cada uma, e no momento certo, não mora aqui: é a ponte ou a ferramenta que a dispara.
   */
  situacionais: Record<string, string>
  /**
   * O que `carregarContratos` precisou contornar para não derrubar a sessão: seção que o arquivo VIVO não tem e veio
   * da semente, contrato da arquiteta ainda no formato antigo, seção ausente também da semente. Vazio quando o vivo
   * está completo. Quem monta a sessão decide o que fazer: a ponte registra, o teste confere.
   */
  avisos: string[]
}

/** Os papéis cujo contrato tem teto, com o tamanho medido e se cabe. */
export type MedidaDeContrato = { caracteres: number; teto: number; dentro: boolean }

/**
 * Mede os contratos contra os `TETOS`. É o que o teste seco chama: um contrato que passou do teto é um defeito de
 * método, não de gosto — a regra nova entra, e a menos importante sai para a descrição da ferramenta que a aplica.
 */
export function medirContratos(
  contratos: Pick<Metodologia, 'nucleo' | 'po' | 'arquiteta' | 'techlead' | 'qa'>
): Record<keyof typeof TETOS, MedidaDeContrato> {
  const medida = {} as Record<keyof typeof TETOS, MedidaDeContrato>
  for (const papel of Object.keys(TETOS) as Array<keyof typeof TETOS>) {
    const caracteres = (contratos[papel] ?? '').length
    medida[papel] = { caracteres, teto: TETOS[papel], dentro: caracteres <= TETOS[papel] }
  }
  return medida
}

/**
 * Recorta do contrato da arquiteta só o momento pedido. O contrato inteiro tem os três (`### Momento: …`), mas cada
 * momento é uma sessão nova (G.29 §4.2) e só precisa do seu: o `### Sem PO` entra no plano (é onde a SPEC se escreve),
 * a introdução e qualquer outro `###` ficam sempre. Contrato sem `### Momento:` (o formato antigo) ou momento que não
 * existe devolve o contrato inteiro — nunca um recorte vazio.
 */
function recortarMomento(contrato: string, momento: string): string {
  const alvo = momento.trim().toLowerCase()
  if (!['plano', 'triagem', 'revisao', 'fechamento'].includes(alvo)) return contrato
  const blocos = contrato.split(/\n(?=###\s)/)
  if (!blocos.some((b) => /^###\s*Momento:/i.test(b))) return contrato
  const mantidos = blocos.filter((b) => {
    const m = b.match(/^###\s*Momento:\s*(\S+)/i)
    if (m) return m[1].toLowerCase() === alvo
    if (/^###\s*Sem PO\b/i.test(b)) return alvo === 'plano'
    return true
  })
  return mantidos.join('\n').trim()
}

/**
 * O system prompt-base de um papel: o NÚCLEO e, depois, o contrato dele — `nucleo + '\n\n' + contrato`. Para a
 * arquiteta, `momento` deixa só o `### Momento:` daquela sessão. Quem monta o prompt completo (modo, repositórios,
 * contexto, ficha) acrescenta o resto depois; compor aqui, e não em cada ponte, é o que impede as pontes de anexarem
 * coisas diferentes com o tempo. Núcleo vazio (semente sem ele) não deixa linhas soltas: sai só o contrato.
 *
 * A arquiteta SEM PO (o `### Sem PO` manda escrever a SPEC pelas regras da PO) precisa do contrato da PO ao lado:
 * `comporContrato(c, 'arquiteta', 'plano') + '\n\n' + c.po`.
 */
export function comporContrato(
  contratos: Pick<Metodologia, 'nucleo' | Papel>,
  papel: Papel,
  momento?: Momento | string
): string {
  const contrato = papel === 'arquiteta' && momento ? recortarMomento(contratos.arquiteta, momento) : contratos[papel]
  return [contratos.nucleo, contrato].filter((p) => p && p.trim()).join('\n\n')
}

/**
 * Os contratos prontos, cada um já recortado das suas seções situacionais. SÓ o executor leva o
 * `claude-especialista.md` e a regra de idioma no fim (G.29): quem invoca a capacidade é ele, e a regra de idioma dos
 * outros papéis está no núcleo.
 *
 * COMPATIBILIDADE COM O ARQUIVO VIVO. O `/home/jean/metodologia.md` da VPS só muda quando o Jean aplica a metodologia
 * nova, e a ponte nova pode chegar antes. Por isso, seção que o vivo NÃO tem (núcleo, PO, techlead, QA; ou uma
 * situacional nova) vem da semente (`sementeDir`) e entra em `avisos`, em vez de derrubar a sessão. O contrato da
 * arquiteta do vivo, se ainda for o antigo (sem `## Núcleo`), segue valendo como está, com o aviso: ele traz as quatro
 * situacionais dentro de si, e elas continuam sendo recortadas de lá.
 *
 * `vivoDir` é `/home/jean` na VPS; `sementeDir` é `~/mikoshi-ponte` (ou a pasta `ponte/` do repositório, quando quem
 * chama é o lado Windows).
 */
export function carregarContratos(vivoDir: string, sementeDir: string): Metodologia {
  const vivoMd = lerVivoOuSemear(vivoDir, sementeDir, ARQUIVO_METODOLOGIA).replace(/\r\n/g, '\n')
  const sementeMd = lerArquivo(join(sementeDir, ARQUIVO_METODOLOGIA)).replace(/\r\n/g, '\n')
  // Semente igual ao vivo (instalação nova, ou vivo copiado dela): não há de onde tirar o que falta.
  const sementeDiferente = sementeMd !== '' && sementeMd !== vivoMd
  const avisos: string[] = []
  const emVivo = `${join(vivoDir, ARQUIVO_METODOLOGIA)}`

  const secao = (titulo: string): string => {
    const doVivo = extrairSecao(vivoMd, titulo)
    if (doVivo) return doVivo
    const daSemente = sementeDiferente ? extrairSecao(sementeMd, titulo) : ''
    if (daSemente) {
      avisos.push(`${emVivo} não tem "## ${titulo}"; usei a da semente em ${join(sementeDir, ARQUIVO_METODOLOGIA)}`)
      return daSemente
    }
    avisos.push(`"## ${titulo}" não existe nem em ${emVivo} nem na semente; esse contrato sai vazio`)
    return ''
  }

  const especialista = lerVivoOuSemear(vivoDir, sementeDir, ARQUIVO_ESPECIALISTA).trim()
  const anexo = especialista
    ? `\n\n---\n\n# O que o Claude Code sabe fazer\n\nO bloco abaixo é FATO verificável na documentação oficial da Anthropic, não opinião — cada afirmação carrega a URL da fonte. Use-o para escolher o mecanismo certo; se ele não menciona uma capacidade, trate como não confirmada.\n\n${especialista}`
    : ''

  const nucleo = secao('Núcleo')
  const po = secao('Contrato da PO')
  const techlead = secao('Contrato do techlead')
  const qa = secao('Contrato da QA')
  const executor = partirSubsecao(secao('Contrato do executor'), TITULO_SITUACIONAL_EXECUTOR)
  const revisor = partirSubsecao(secao('Contrato do revisor'), TITULO_SITUACIONAL_REVISOR)
  const arquiteta = partirSubsecoes(secao('Contrato da arquiteta'), Object.values(TITULOS_SITUACIONAIS_ARQUITETA))
  if (extrairSecao(vivoMd, 'Contrato da arquiteta') && !extrairSecao(vivoMd, 'Núcleo')) {
    avisos.push(`${emVivo} ainda tem o contrato da arquiteta no formato antigo (sem "## Núcleo"); ele segue valendo como está, e o núcleo e os contratos por papel vêm da semente até o vivo ser atualizado`)
  }

  // Onde está cada bloco situacional: na seção própria do vivo; dentro do contrato antigo da arquiteta (quatro delas); na
  // seção própria da semente. Nessa ordem — o vivo do Jean vence, e a semente só cobre o que faltou.
  const situVivo = extrairSecao(vivoMd, TITULO_SECAO_SITUACIONAIS)
  const situSemente = sementeDiferente ? extrairSecao(sementeMd, TITULO_SECAO_SITUACIONAIS) : ''
  const daSemente: string[] = []
  const bloco = (chave: string, titulo: string): string => {
    const proprio = situVivo ? partirSubsecao(situVivo, titulo).bloco : ''
    if (proprio) return proprio
    const antigo = arquiteta.blocos[titulo] ?? ''
    if (antigo) return antigo
    const semente = situSemente ? partirSubsecao(situSemente, titulo).bloco : ''
    if (semente) daSemente.push(chave)
    return semente
  }

  const situacionais: Record<string, string> = {
    'executor:paralela': executor.bloco,
    'revisor:git-cego': revisor.bloco
  }
  // As quatro de antes sempre têm chave (vazia se alguém apagou a seção): `arquiteta.ts` consulta cada uma.
  for (const [chave, titulo] of Object.entries(TITULOS_SITUACIONAIS_ARQUITETA)) {
    situacionais[chave] = bloco(chave, titulo)
  }
  // As novas só existem quando há o bloco.
  for (const [chave, titulo] of Object.entries(TITULOS_SITUACIONAIS_NOVOS)) {
    const texto = bloco(chave, titulo)
    if (texto) situacionais[chave] = texto
  }
  if (daSemente.length) {
    avisos.push(`${emVivo} não tem as seções situacionais ${daSemente.join(', ')}; usei as da semente`)
  }

  // No FIM do executor, depois do anexo do especialista (todo em inglês técnico, com URLs): a última instrução é a que
  // pesa mais. Os outros papéis não levam nem o anexo nem esta linha: o idioma deles está no núcleo.
  const idioma = `\n\n---\n\n${REGRA_DE_IDIOMA}`
  return {
    nucleo,
    po,
    arquiteta: arquiteta.base,
    techlead,
    executor: executor.base + anexo + idioma,
    qa,
    revisor: revisor.base,
    situacionais,
    avisos
  }
}
