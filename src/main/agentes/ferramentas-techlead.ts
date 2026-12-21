/**
 * G.29 (docs/PLANO-G29.md §4.3 e §4) — as ferramentas do TECHLEAD: `julgar_fase`, `registrar_achado`, `pedir_triagem`,
 * `entregar_para_qa`, e o PACOTE que `executar_fase` passa a entregar (snapshot do diff, resumo do dev, status em JSON).
 *
 * Por que módulo à parte, e não mais 600 linhas em `arquiteta.ts`: o PLANO-G29 §0.4 manda o código novo nascer em módulos
 * próprios e entrar em `arquiteta.ts` por fiação mínima — partir o arquivo de 9 mil linhas é uma atividade à parte. Os
 * handlers aqui são funções PURAS em relação ao servidor MCP: recebem o contexto (`ContextoDeAgentes`) e devolvem
 * `{ ok, texto }`; quem embrulha em `texto()/erro()` e registra o `tool(...)` é `arquiteta.ts`. Isso também evita importar
 * `arquiteta.ts` daqui (o ciclo bundlaria mal e esconderia de onde cada função vem).
 *
 * Princípio que atravessa tudo: o techlead JULGA o que o harness mostrou, não decide escopo. O que aparece além do plano vai
 * para `fases/achados.jsonl`; o que bloqueia um critério vai para a triagem; nada muda o plano por aqui.
 */
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'path'
import { z } from 'zod'
import type { Atividade, AtividadeService, Fase, TesteDecidido, VerificacaoDaFase } from '../atividades'
import { comandoDeTesteParaRodar } from '../comandosDeTeste'
import { comandoDeDentroDoEmbrulho } from '../comandoDeDentro'
import type { EntradaDoIndice } from '../indiceDoAmbiente'
import { ehFaseDeCodigoOk, horaLocal, publicacaoDefasada } from '../publicacaoNoAr'
import { fasesForaDoAmbiente, lerRegistroDoAmbiente, type CoberturaDoAmbiente, type SituacaoDoAmbienteNaEntrega } from '../ambienteDaAtividade'
import { pastaIA } from '../pastaIA'
import { classificar } from '../risco'
import { abrirTriagem, acrescentarAchado, ARQUIVO_PLANO_JSON, escreverAtomico, gravarMassaDoTechlead, lerQa, lerSpec, lerTriagem, marcarDestinoDoAchado, NIVEIS_DE_ACHADO, padroesDeFato, RE_CRITERIO_CRIA_O_DADO, RE_FALTA_DE_MASSA, RE_TELA_NAO_FAZ, triagemAberta } from './estado'
// Só o casamento área × arquivo (item 16); `ferramentas-fechamento.ts` importa daqui só tipos, então não há ciclo em tempo de execução.
import { areasDoMapaParaArquivos } from './ferramentas-fechamento'
import type { Momento, Papel } from './papeis'
import { TETOS_DOS_AGENTES } from './descricoes'
import { ehDuvidaDoDev } from './impasse'
import { arquivosDeServidorDaFase, criteriosQueDependemDoArquivo, ehComandoQueValidaServidor, problemaDaValidacaoDoServidor } from './prova-executada'
import { medidasDoProjeto, type MedidaDeComando } from '../medidasDaVerificacao'
import { fumacaQueVale, gravarFumacaDaEntrega, proximoPassoDaEntrega } from './fumaca-da-entrega'
import { vermelhosDaSaida } from '../vermelhosDaSuite'
import { cargaDaMaquina, type CargaDaMaquina } from '../cargaDaMaquina'
import { mesmoArquivoDaFase, TETO_DE_CORRECOES_DO_TECHLEAD, TETO_INSTRUCAO_DA_CORRECAO } from './correcao-do-techlead'

/** O que um handler devolve; `arquiteta.ts` o embrulha em `texto()` (ok) ou `erro()` (recusa reparadora). */
export type Resposta = { ok: boolean; texto: string }

/**
 * O que os handlers dos agentes precisam do servidor, passado por argumento (nada de variável global do módulo: a mesma
 * sessão da ponte pode criar mais de um servidor, e cada um tem a sua memória de tamanho, de papel e de pergunta).
 */
export type ContextoDeAgentes = {
  atividades: AtividadeService
  emitir: (evento: Record<string, unknown>) => void
  /** O papel desta perna (`opts.papelAtual`); ausente na ponte antiga = Arquiteta de hoje. */
  papelAtual: () => { papel: Papel; momento?: Momento }
  /** `validarTetos` de `arquiteta.ts`: a MESMA recusa reparadora e a mesma folga de 10% de todas as ferramentas. */
  validarTetos: (
    input: Record<string, unknown>,
    tetos: Record<string, readonly [number, number, string?, string?]>
  ) => string | null
  /** A pasta do projeto e o `home` (onde moram `atividades/`, `backlog/` e `acessos/`). */
  pastaDoProjeto: string
  home: string
  apelido: string
  /** O `arquivosCitados` de `arquiteta.ts` (os arquivos que uma instrução de fase cita). Ausente = quem mede "fase só de documentação" não mede. */
  arquivosCitados?: (instrucao: string) => string[]
  /**
   * As entradas do índice de escritas do ambiente (`indiceDoAmbiente.ts`) de UMA atividade — a regra "o que está no ar"
   * (`publicacaoNoAr.ts`, PENDENCIAS-V3 1.32) compara a última publicação com a hora das fases de código. Ausente = a regra fica
   * inerte (a ponte sem índice, o lab dos agentes): sem o dado, recusar seria bloquear no escuro.
   */
  entradasDoIndice?: (slug: string) => EntradaDoIndice[]
  /**
   * Os repositórios do projeto (`opts.projeto.repositorios`). `ler_tela_no_codigo` (FLUXO-V3 F7) lê a pasta do repositório que a QA nomeia;
   * ausente ou vazio = projeto de uma pasta só (a leitura vale em `pastaDoProjeto`).
   */
  repositorios?: Array<{ nome: string; pasta: string; somenteLeitura?: boolean }>
  /**
   * 01/11 (REIN, Ctrle): todos os repositórios de código da atividade não declaram comando de teste — a trava "o review não rodou a
   * suíte" não tem o que medir. Ausente = a trava vale como antes.
   */
  repositorioSemSuite?: (a: Atividade) => boolean
  /**
   * 02/11 (REIN, B1): o que o diff da fase não pode levar ao repositório — dado da massa da QA (nome, código, endereço de cliente
   * real) e rastro da plataforma (Mikoshi, agente, fase, rodada, critério). Devolve a recusa pronta ou `null`. Ausente = sem a guarda.
   */
  conferirDiffDaFase?: (a: Atividade, numero: number) => string | null
  /** 04/11 (item 3): os arquivos fora do commit: a QA provaria o que o merge não leva. Devolve a recusa pronta ou `null`. Ausente = sem a guarda. */
  arvoresForaDoCommit?: (a: Atividade) => string | null
  /** 14/11: repositório → os ambientes que a ficha diz servi-lo (`publicacao.repositorios`). Ausente = a regra do que está no ar como antes. */
  ambientesDosRepositorios?: () => Record<string, string[]>
  /**
   * 15/11 (ambiente por atividade, etapa 3a): os repositórios que o ambiente da atividade cobre (`ambienteDaAtividade` do preview.json).
   * Neles a QA prova no ambiente e a regra "o que está no ar" não vigia o código. Ausente ou sem repositório = o projeto não declarou.
   */
  coberturaDoAmbiente?: () => CoberturaDoAmbiente | null
  /** 15/11 (3a): a entrega à QA exige o ambiente de pé nas atividades que tocam repositório coberto; espera a montagem em curso. */
  situacaoDoAmbiente?: (a: Atividade) => Promise<SituacaoDoAmbienteNaEntrega>
  /** 16/11 (rodada 8, item 1): a mesma pergunta, síncrona e sem esperar o ambiente (a recusa "falta a fumaça" sai antes da espera). Ausente = só a espera diz. */
  entregaTocaAmbiente?: (a: Atividade) => boolean
  /**
   * 16/11 (rodada 6 da REIN, item 1): a assinatura da árvore de trabalho da atividade (o hash dos repositórios que ela toca), ou `null` quando não
   * dá para medir. A fumaça da entrega é gravada com ela e vale enquanto ela não mudar. Ausente = a fumaça nunca é herdada.
   */
  assinaturaDaArvore?: (a: Atividade) => string | null
  /**
   * 16/11 (rodada 7, "encerrar sem código"): quantos commits cada repositório da atividade tem além da base (git, sem rede). `null` = não deu para medir
   * (o desfecho é recusado); ausente = a ponte sem git (lab, testes): vale só o que as fases dizem ter tocado.
   */
  commitsAlemDaBase?: (a: Atividade) => Array<{ nome: string; commits: number }> | null
}

const NIVEL = z.enum(NIVEIS_DE_ACHADO)
const recusa = (texto: string): Resposta => ({ ok: false, texto })
const sucesso = (texto: string): Resposta => ({ ok: true, texto })

/**
 * O que o techlead pode fazer SOZINHO quando a fase não passa (decisão 8 do Jean, 27/10 à noite) — dito na resposta de
 * `julgar_fase passou: false` e na recusa de `passou: true` por falha nova da verificação. Na atividade "Arquivar tarefas" a fase 12
 * (README) ficou presa e o techlead só conhecia a triagem: duas triagens e 15 minutos por um problema pequeno. A triagem é o
 * ÚLTIMO degrau, não o primeiro.
 */
/**
 * 28/11 (atividade de 25/11, porte grande): a fase 2 tirava duas tabelas e quebrava de propósito 309 testes que só as fases 10 a 15 devolviam ao
 * verde. `julgar_fase` não aceita a verificação vermelha, e `executar_fase` não roda outra fase do repositório antes de a que está em curso ser
 * julgada: as duas regras juntas travavam o plano, e a saída ("fundir" o que devolve o verde na própria fase) só apareceu na terceira triagem,
 * 55 minutos e 12 fases criadas à toa depois. Não há regra nova aqui: as três mensagens do caminho passam a dizer a saída que já existia.
 */
export const SAIDA_DA_FASE_QUE_QUEBRA_DE_PROPOSITO =
  'Se a fase quebra de propósito testes que só OUTRA fase do plano devolve ao verde (migração em etapas), reexecutar não resolve e acrescentar fase também não: a plataforma não julga fase com a verificação vermelha nem roda outra fase do repositório antes desta. A saída é FUNDIR: pedir_triagem (bloqueia: true) dizendo quais fases devolvem o verde, para a Arquiteta trazer a instrução delas para esta fase (um lote por tentativa) e dispensar as que sobrarem.'

/** O aviso de `responder_triagem` quando ela acrescenta fase com outra fase presa na verificação vermelha (ver a constante acima). */
export function avisoDaFasePresaNoVermelho(fases: ReadonlyArray<{ numero: number; estado: string; verificacao?: { nova_falha?: boolean } | null }>, acrescentadas: readonly number[]): string {
  if (!acrescentadas.length) return ''
  const presa = fases.find((f) => f.estado === 'em-curso' && f.verificacao?.nova_falha === true && !acrescentadas.includes(f.numero))
  if (!presa) return ''
  return `ATENÇÃO: a fase ${presa.numero} segue em curso com a verificação do projeto vermelha. Ela não fecha assim, e fase nova do mesmo repositório não roda antes de ela ser julgada. Se as fases que você acrescentou é que devolvem o verde, elas não vão rodar: o caminho é fundir (nova resposta com a instrução delas na fase ${presa.numero}, um lote por tentativa, e \`substitui\` para dispensá-las).`
}

export function saidasDoTechleadQuandoFalha(correcoesJaAbertas: number): string {
  const restam = Math.max(0, TETO_DE_CORRECOES_DO_TECHLEAD - correcoesJaAbertas)
  return (
    'O que você pode fazer SEM triagem: (1) reexecute a fase com um complemento (executar_fase com `instrucao`: o que faltou, em uma frase); ' +
    `(2) ou abra uma fase de correção própria (acrescentar_fase com origem "techlead"; limites que a ferramenta mede: serve a critério que a SPEC já aprovou, ` +
    `a instrução cita só arquivos que a atividade já tocou ou os testes deles e nunca documentação, até ${TETO_INSTRUCAO_DA_CORRECAO} caracteres, ` +
    `motivo dizendo o que a evidência mostrou, padroes, no máximo ${TETO_DE_CORRECOES_DO_TECHLEAD} por atividade — ${restam === 0 ? 'o teto JÁ foi usado' : `restam ${restam}`}). ` +
    'Só fora disso: pedir_triagem.'
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// julgar_fase
// ---------------------------------------------------------------------------------------------------------------------

export const ESQUEMA_JULGAR_FASE = {
  numero: z.number().int().min(1).describe('Número da fase, o mesmo que executar_fase rodou.'),
  passou: z
    .boolean()
    .describe(
      'Seu veredito sobre a evidência do pacote: true fecha a fase; false abre a próxima tentativa da MESMA fase.'
    ),
  // Sem `.min()`/`.max()` no schema: o teto de verdade é checado no handler (`validarTetos`), com a recusa reparadora.
  veredito: z
    .string()
    .describe(
      `UMA linha (até ${TETOS_DOS_AGENTES.veredito} caracteres): o comando e o que ele deu — ex.: "node testar.mjs saiu 0, 12/12; diff --stat bate com a fase". A saída crua longa já está em fases/fase-N.diff e provas/: cite o arquivo.`
    ),
  achados: z
    .array(
      z.object({
        nivel: NIVEL.describe(
          'bloqueia (impede um critério da SPEC) | corrige (abaixo do padrão da casa) | endurece (caso raro) | nit (polimento).'
        ),
        oQue: z.string().describe('O fato que a evidência mostrou, não a conclusão.'),
        onde: z.string().optional().describe('arquivo:linha, quando houver um lugar exato.')
      })
    )
    .optional()
    .describe(
      'O que a evidência revelou ALÉM do plano. Omita quando não houve. `bloqueia` é aceito, mas a resposta manda pedir_triagem agora. Achado [corrige]/[bloqueia] num arquivo que ESTA fase tocou não vai para a fila: corrija na fase (ajuste_na_fase).'
    ),
  // 14/11 (ponto 2 da avaliação da semana): 22 achados do techlead na semana de 09/11 eram num arquivo da própria fase, foram para a fila e
  // voltaram como fase do review (18). Corrigir ali custa uma volta do dev; a fila custa uma fase nova inteira depois do review.
  ajuste_na_fase: z
    .boolean()
    .optional()
    .describe(
      'Com passou: false: a falha é um achado [corrige]/[bloqueia] num arquivo que esta fase tocou (diga-o em achados). A fase reabre SEM gastar tentativa (uma vez por fase) e o achado fica com destino nesta fase; rode executar_fase com resposta_ao_dev (mesma sessão do dev) ou, para refazer, com o complemento "corrija: …" em instrucao.'
    ),
  ja_existia: z
    .boolean()
    .optional()
    .describe(
      'true só com evidência de COMANDO de que o trabalho desta fase já estava feito antes dela; o boletim a conta à parte.'
    ),
  padroes_conferidos: z
    .boolean()
    .optional()
    .describe(
      'G.29 melhorias por agente, bloco 1 — obrigatório (true) em passou: true quando a fase tem `padroes` (as convenções do projeto que ela segue; o pacote de executar_fase as lista): você conferiu o diff contra CADA um e ele cumpre. Se algum não é cumprido, reprove (passou: false) dizendo qual.'
    ),
  // Item 12 do PENDENCIAS-V2 (REIN 27/10): os dois `corrige` do 1º review estavam no diff que o techlead não leu — ele via só o `--stat`.
  // Opcional no esquema porque reprovar (passou: false) não exige a leitura; a regra que exige o `true` para aprovar está em
  // `julgarFase`, com a recusa que explica — um esquema obrigatório derrubaria a reprovação por erro de forma.
  diff_lido: z
    .boolean()
    .optional()
    .describe(
      'Para passou: true é OBRIGATÓRIO: true quando você LEU o diff desta fase que executar_fase devolveu (bloco "Diff desta fase"; o inteiro em fases/fase-N.diff) e o conferiu contra os padrões e a instrução — é a sua revisão técnica do que o dev fez; o review final não vai olhar fase por fase. Sem ele, passou: true é recusado. Diga no `veredito` o que conferiu.'
    ),
  // Regra do teste (28/10): o dev escreve SÓ o caso decidido. Tocou outro arquivo de teste, o techlead justifica ou reprova.
  testes_extras_justificados: z
    .string()
    .optional()
    .describe(
      'Só quando o diff da fase tocou um arquivo de teste ALÉM do decidido em decidir_teste: UMA linha dizendo por que (contrato mudado e o teste de quem o usa; molde compartilhado). Sem isto, passou: true é recusado com a lista dos testes extras — reprove (passou: false) e mande o dev tirá-los.'
    ),
  // 16/11 (rodada 8 da REIN, item 2): o caso decidido que é uma asserção num teste que já existia não tem nome novo no diff.
  casos_em_teste_existente: z
    .array(z.string())
    .max(15)
    .optional()
    .describe(
      'Só quando a recusa disse "decidiu um caso que não aparece no diff" e o caso é uma asserção a mais num teste que JÁ existia (uma chave numa lista, um valor esperado): "<caso>: <arquivo>" por item. A plataforma confere que o arquivo está no diff com linha mudada e aceita, sem reprovar a fase.'
    ),
  // 09/11 (documentação da VPN da REIN): a fase mudou arquivo e o diff veio vazio — o arquivo está fora do git (a `.IA` da raiz) ou o
  // dev já commitou. Duas triagens só para a Arquiteta aceitar a leitura.
  arquivos_mudados: z
    .array(z.string())
    .max(20)
    .optional()
    .describe(
      'Só quando o pacote veio com o diff VAZIO mas a fase mudou arquivo (arquivo fora do git, como a .IA da raiz; ou o dev já commitou): os caminhos que ela mudou, absolutos ou relativos à pasta do projeto. A ferramenta confere que cada um existe e foi modificado depois do início desta tentativa; vale como a mudança da fase (e como o diff que você leu, conferido por observar_projeto).'
    ),
  // 12/11: fase de ambiente cuja publicação teve passo ou conferência FALHOU — aprovar só dizendo por que a conferência estava errada.
  conferencia_falha_porque: z
    .string()
    .optional()
    .describe(
      'Só em fase de AMBIENTE cuja publicação (provas/publicacao-*/publicacao.md desta tentativa) teve passo ou conferência "FALHOU": uma linha com o erro da conferência (palpite de contagem, arquivo que a própria fase apagou) e o que prova a publicação no lugar dela. Sem isto, passou: true é recusado.'
    ),
  // Avaliação de 30/10 (C3): o teste da fase NÃO iniciou (exit 255/127, ou falha em < 1 s) e o techlead aprova mesmo assim — só com a outra evidência dita.
  teste_nao_rodou_porque: z
    .string()
    .optional()
    .describe(
      `Só quando o pacote disse "o teste NÃO rodou" (exit 255/127, ou saiu diferente de 0 em menos de 1 s): até ${TETOS_DOS_AGENTES.testeNaoRodouPorque} caracteres com o motivo E a outra evidência que prova a fase (um comando que você rodou, uma prova em provas/). Sem isto, passou: true é recusado. Se o ambiente não roda o teste, o caminho é pedir_triagem, não aprovar.`
    )
}

/**
 * 09/11: os `arquivos_mudados` que o techlead declara quando o diff da fase veio vazio. Cada um precisa existir dentro da pasta do
 * projeto e ter sido modificado depois do início da tentativa (`emCursoDesdeIso`). Sem a referência (fase de antes deste campo),
 * só existir não basta: recusa, para não aprovar pela palavra.
 */
/** Onde procurar o caminho RELATIVO de `arquivos_mudados` além da pasta do projeto (16/11, rodada 9, itens 6 e 6b). */
export type PastasParaArquivosMudados = {
  /** O repositório da fase: o caminho relativo vale contra a raiz dele primeiro (a fase da Ctrle7Api escreveu `docs/infra/x.md`). */
  repositorioDaFase?: { nome: string; pasta: string }
  /** Todos os repositórios do projeto: `Ctrle7Api/docs/x.md` (o nome na frente) vale contra a pasta de cada um. */
  repositorios?: ReadonlyArray<{ nome: string; pasta: string }>
  /** A pasta da atividade, para a fase `projeto` (escreve no registro da atividade: `provas/porta-obs/LEIA.md`). */
  pastaDaAtividade?: string
  faseDoProjeto?: boolean
}

export function conferirArquivosMudados(
  pastaDoProjeto: string,
  arquivos: string[],
  desdeIso: string | undefined,
  pastaDeProvas?: string,
  onde: PastasParaArquivosMudados = {}
): { ok: true; arquivos: string[] } | { ok: false; mensagem: string } {
  if (!desdeIso) return { ok: false, mensagem: 'esta tentativa não guardou a hora de início (fase de antes de 09/11): "arquivos_mudados" não tem com o que comparar. Peça triagem com a evidência por leitura.' }
  const desde = Date.parse(desdeIso)
  const raiz = resolve(pastaDoProjeto)
  const problemas: string[] = []
  const conferidos: string[] = []
  const existe = (c: string): boolean => {
    try {
      statSync(c)
      return true
    } catch {
      return false
    }
  }
  // Relativo: procurado, NESTA ordem, no repositório da fase, na pasta da atividade (fase `projeto`), na pasta do projeto e com o nome do repositório na frente.
  // As 12 recusas da semana de 09/11 e as da rodada 9 ("provas/porta-obs/LEIA.md não existe", três docs de uma fase da Ctrle7Api) eram o caminho certo procurado no lugar errado.
  const candidatos = (bruto: string): Array<{ caminho: string; raiz: string }> => {
    const lista: Array<{ caminho: string; raiz: string }> = []
    const poe = (r: string | undefined, rel: string): void => {
      if (r) lista.push({ caminho: resolve(r, rel), raiz: resolve(r) })
    }
    poe(onde.repositorioDaFase?.pasta, bruto)
    if (onde.faseDoProjeto) poe(onde.pastaDaAtividade, bruto)
    poe(pastaDoProjeto, bruto)
    for (const r of onde.repositorios ?? []) if (bruto.replace(/\\/g, '/').startsWith(`${r.nome}/`)) poe(r.pasta, bruto.replace(/\\/g, '/').slice(r.nome.length + 1))
    return lista
  }
  for (const bruto of arquivos) {
    let caminho: string
    let raizAchada = raiz
    let procurei: string[] = []
    if (isAbsolute(bruto)) caminho = resolve(bruto)
    else {
      const todos = candidatos(bruto)
      const achado = todos.find((c) => existe(c.caminho))
      caminho = achado?.caminho ?? resolve(raiz, bruto)
      raizAchada = achado?.raiz ?? raiz
      procurei = [...new Set(todos.map((c) => c.raiz))]
    }
    const rel = relative(raizAchada, caminho)
    // 14/11 (ponto 5 da avaliação da semana): a `provas/` da atividade também vale — é o produto da fase sem teste (o script descartável,
    // a medição). As 12 recusas "arquivos_mudados não confere" da semana de 09/11 eram todas arquivos de lá.
    const relProvas = pastaDeProvas ? relative(resolve(pastaDeProvas), caminho) : '..'
    const naProva = !relProvas.startsWith('..') && !isAbsolute(relProvas)
    const foraDoProjeto = rel.startsWith('..') || isAbsolute(rel)
    if (foraDoProjeto && !naProva) {
      problemas.push(`"${bruto}" está fora da pasta do projeto${pastaDeProvas ? ' e da provas/ da atividade' : ''}`)
      continue
    }
    let mtime: number
    try {
      mtime = statSync(caminho).mtimeMs
    } catch {
      problemas.push(`"${bruto}" não existe${procurei.length ? ` (procurei em: ${procurei.join(', ')})` : ''}`)
      continue
    }
    // 2 s de folga: a hora de início é gravada um instante antes de o dev começar.
    if (mtime + 2000 < desde) problemas.push(`"${bruto}" não foi modificado nesta tentativa (última mudança ${new Date(mtime).toISOString()}, a tentativa começou ${desdeIso})`)
    else conferidos.push((foraDoProjeto ? `provas/${relProvas}` : rel).replace(/\\/g, '/'))
  }
  if (problemas.length) return { ok: false, mensagem: `arquivos_mudados não confere: ${problemas.join('; ')}. Liste só o que a fase mudou, com o caminho certo.` }
  return { ok: true, arquivos: conferidos }
}

/**
 * 12/11: os passos e as conferências que FALHARAM nas publicações desta tentativa da fase (`provas/publicacao-<hora>/publicacao.md`
 * gravados a partir de `desdeIso`, com 2 s de folga). Cada item é o comando como o registro o escreve.
 */
export function falhasDaPublicacaoDaFase(pastaDaAtividade: string, desdeIso: string | undefined): string[] {
  const provas = join(pastaDaAtividade, 'provas')
  if (!existsSync(provas)) return []
  const desde = desdeIso ? Date.parse(desdeIso) - 2000 : 0
  const falhas: string[] = []
  let pastas: string[] = []
  try {
    pastas = readdirSync(provas).filter((d) => d.startsWith('publicacao-'))
  } catch {
    return []
  }
  for (const d of pastas) {
    const arq = join(provas, d, 'publicacao.md')
    try {
      if (statSync(arq).mtimeMs < desde) continue
      for (const linha of readFileSync(arq, 'utf8').split('\n')) {
        const m = /^###\s+\d+\.\s+FALHOU\b[^—]*—\s*(.+)$/.exec(linha.trim())
        if (m) falhas.push(m[1]!.replace(/^`|`$/g, '').slice(0, 160))
      }
    } catch {
      // registro ilegível: não inventa falha
    }
  }
  return falhas
}

/** O que `arquiteta.ts` sabe fazer e este módulo não: conferir "só comentário" e dar o lembrete do preview. */
export type GanchosDoJulgamento = {
  /** Antes de fechar a fase como ok: a recusa (`ok: false`) ou os arquivos de comentário medidos. */
  antesDoOk?: (numero: number) => { ok: boolean; mensagem: string; arquivos?: string[] }
  /** Depois de fechar como ok: texto a somar à resposta (baixa de achados de comentário, lembrete do preview). */
  depoisDoOk?: (numero: number, arquivos?: string[]) => string
  /** 14/11 (ponto 5): os testes existentes da área de uma fase — vão na resposta quando a próxima fase ainda não tem teste decidido. */
  testesDaArea?: (fase: Fase) => string[]
  /** 16/11 (rodada 9, itens 6 e 6b): onde procurar o caminho relativo de `arquivos_mudados` da fase. */
  pastasParaArquivosMudados?: (fase: Fase) => PastasParaArquivosMudados
}

/**
 * 15/11 (rodada 6 da REIN, achado 2): a prova (fase de ambiente) que fecha `ok` DEPOIS de uma fase de correção (origem techlead ou triagem, criada depois
 * do plano) mudou em relação ao plano: o legado devolveu 422, a correção trocou o corpo da prova, e a instrução da fase de código que depende dela seguiu
 * dizendo o corpo velho. A evidência que o dev recebe (o envelope completo) contradiz a instrução e ele para em DÚVIDA (fase 3 da rodada 6, aos 80 s).
 * Só texto: não recusa nada. Devolve '' quando não há o que avisar.
 *
 * "Ligada": a própria fase é a correção, ou a correção depende dela, ou ela depende da correção. "Dependem": fases de código ainda não `ok`
 * que dependem da prova ou de uma correção ligada (a correção ligada e as fases de ambiente ficam de fora).
 */
export function avisoDaProvaQueMudou(fases: ReadonlyArray<Pick<Fase, 'numero' | 'tipo' | 'origem' | 'depende' | 'estado' | 'documentacao'>>, numero: number): string {
  const prova = fases.find((f) => f.numero === numero)
  if (!prova || prova.tipo !== 'ambiente') return ''
  const ehCorrecao = (f: Pick<Fase, 'origem'>): boolean => f.origem === 'techlead' || f.origem === 'triagem'
  const ligadas = fases.filter((f) => f.numero !== numero && ehCorrecao(f) && ((f.depende ?? []).includes(numero) || (prova.depende ?? []).includes(f.numero)))
  if (!ehCorrecao(prova) && !ligadas.length) return ''
  const origens = new Set([numero, ...ligadas.map((f) => f.numero)])
  // A prova corrigida pelo techlead (fase 5) tem a prova original (fase 2) como dependência: quem dependia da original depende, no fundo, desta.
  if (ehCorrecao(prova)) for (const d of prova.depende ?? []) if (fases.find((f) => f.numero === d)?.tipo === 'ambiente') origens.add(d)
  const dependentes = fases.filter((f) => f.estado !== 'ok' && f.tipo !== 'ambiente' && f.documentacao !== true && !origens.has(f.numero) && (f.depende ?? []).some((d) => origens.has(d)))
  if (!dependentes.length) return ''
  const lista = dependentes.map((f) => f.numero)
  const quem = lista.length === 1 ? `a fase ${lista[0]} depende dela` : `as fases ${lista.slice(0, -1).join(', ')} e ${lista[lista.length - 1]} dependem dela`
  return `Atenção: a prova mudou em relação ao plano (fase ${numero}): ${quem}. Antes de rodar, confira a instrução delas contra a evidência e passe a instrução corrigida em executar_fase (\`instrucao\`), ou a evidência vai contradizer o plano e o dev para em DÚVIDA.`
}

export function julgarFase(
  ctx: ContextoDeAgentes,
  args: {
    numero: number
    passou: boolean
    veredito: string
    achados?: { nivel: (typeof NIVEIS_DE_ACHADO)[number]; oQue: string; onde?: string }[]
    ja_existia?: boolean
    padroes_conferidos?: boolean
    diff_lido?: boolean
    testes_extras_justificados?: string
    casos_em_teste_existente?: string[]
    ajuste_na_fase?: boolean
    teste_nao_rodou_porque?: string
    arquivos_mudados?: string[]
    conferencia_falha_porque?: string
  },
  ganchos: GanchosDoJulgamento = {}
): Resposta {
  const { numero, passou, achados = [], ja_existia, padroes_conferidos, diff_lido, testes_extras_justificados, teste_nao_rodou_porque } = args
  let veredito = typeof args.veredito === 'string' ? args.veredito : ''
  // Veredito maior que a linha não é recusado de vez: o excesso é a saída crua, que já mora em `fases/` e em `provas/`.
  const problema = ctx.validarTetos(
    { veredito },
    {
      veredito: [
        1,
        TETOS_DOS_AGENTES.veredito,
        undefined,
        'resuma em UMA linha: o comando e o que ele deu; a saída crua longa já está em fases/fase-N.diff e em provas/ — cite o arquivo.'
      ]
    }
  )
  if (problema) return recusa(problema)
  veredito = veredito.trim()

  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa')
  const fase = a.fases.find((f) => f.numero === numero)
  if (!fase) return recusa(`não existe a fase ${numero} (a atividade tem ${a.fases.length})`)

  // Terceira falha da mesma fase: o gasto que vira pergunta. A falha É gravada (a fase volta a `pendente`, tentativa somada) e a
  // fase fica marcada `aguardaTriagem` — `executar_fase` a recusa até a Arquiteta responder. Antes a recusa deixava a fase
  // `em-curso`, e depois da decisão "fase" o techlead não tinha como rodá-la de novo (só `marcar_fase`, que ele não tem).
  // 14/11 (ponto 2): o achado [corrige]/[bloqueia] num arquivo que a fase tocou se corrige NA fase. O "passou" com ele é recusado; o ajuste
  // (passou: false + ajuste_na_fase) reabre a fase sem gastar tentativa, uma vez por fase.
  const naFase = achadosNosArquivosDaFase(achados, fase.arquivosTocados ?? [], ctx.repositorios?.map((r) => r.nome))
  const ajuste = !passou && args.ajuste_na_fase === true
  if (passou && !ja_existia && naFase.length && fase.estado === 'em-curso') {
    return recusa(
      `${naFase.length === 1 ? 'o achado' : 'os achados'} ${naFase.map((x) => `[${x.nivel}] "${x.oQue.slice(0, 120)}" (${x.onde})`).join('; ')} ${naFase.length === 1 ? 'está' : 'estão'} num arquivo que ESTA fase tocou: corrija na própria fase, não na fila (na semana de 09/11, 18 achados assim voltaram como fase do review). ` +
        'Julgue passou: false com ajuste_na_fase: true — a fase reabre sem gastar tentativa — e rode executar_fase com o complemento "corrija: …". Achado em arquivo de fora da fase vai para a fila, como antes.'
    )
  }
  if (ajuste) {
    if ((fase.ajustesNaFase ?? 0) >= 1) return recusa(`a fase ${numero} já usou o ajuste na fase; esta falha conta tentativa: julgue passou: false sem ajuste_na_fase.`)
    if (!naFase.length) return recusa('ajuste_na_fase é para achado [corrige]/[bloqueia] num arquivo que esta fase tocou: diga-o em achados (nível e onde, com o arquivo). Outra falha é passou: false comum.')
  }
  const terceiraFalha = !passou && !ajuste && fase.estado === 'em-curso' && fase.tentativa >= 3
  // PENDENCIAS-V3 1.33 (BH): a tentativa terminou em IMPASSE do dev (15 min sem alterar arquivo, ou "IMPASSE: …" no relato). Reprovar uma
  // tentativa assim não abre a seguinte sozinha: a falha é gravada e a fase fica `aguardaTriagem` (como na terceira falha), e a próxima
  // tentativa só roda depois da triagem — e sem subir o modelo (`executar_fase` lê `fase.impasse`). Se o techlead JÁ pediu a triagem
  // (como `executar_fase` mandou) e a Arquiteta respondeu depois do impasse, não há o que esperar: a falha é gravada e a fase segue livre.
  const noImpasse = !passou && fase.estado === 'em-curso' && !!fase.impasse
  const triagemRespondidaDepoisDoImpasse = ((): string | null => {
    if (!noImpasse || !fase.impasse) return null
    const t = lerTriagem(a.pasta)
    const resp = t.ok ? t.valor?.resposta : undefined
    return t.ok && t.valor && resp && resp.em > fase.impasse.em ? t.valor.id : null
  })()
  const aguardarPorImpasse = noImpasse && !triagemRespondidaDepoisDoImpasse
  if (fase.estado === 'pendente' && fase.aguardaTriagem) {
    return recusa(
      `a fase ${numero} ("${fase.nome}") aguarda triagem: falhou pela terceira vez e a Arquiteta ainda não decidiu. Chame pedir_triagem (fase ${numero}, bloqueia: true) se ainda não pediu, e encerre a sessão — não há o que julgar até a resposta.`
    )
  }
  // Triagem respondida "pendência" para uma fase presa: o que faltou virou pendência, e o techlead FECHA a fase citando a triagem
  // (a evidência é a decisão, não uma tentativa nova — por isso a trava de observação e o `marcarFase` não se aplicam).
  let fechaPelaTriagem: string | null = null
  if (passou && fase.estado === 'pendente' && fase.aguardaTriagemDesde && !fase.aguardaTriagem) {
    const t = lerTriagem(a.pasta)
    const resp = t.ok ? t.valor?.resposta : undefined
    if (t.ok && t.valor && resp && t.valor.fase === numero && resp.decisao === 'pendencia' && resp.em > fase.aguardaTriagemDesde)
      fechaPelaTriagem = t.valor.id
  }
  // 17/11 (Laboratório): a junção das fases paralelas disse "NAO MUDOU NADA" e o techlead aprovou as duas fases pelo hash de commits que
  // estavam só nos ramos `mikoshi-fase-N`; a branch da atividade ficou sem elas e a Arquiteta só viu no fechamento. Enquanto o marcador
  // `naoEntregou` estiver na fase, "passou" é recusado. Fase de medição e de ambiente não mudam arquivo por desenho (a junção nem grava o marcador
  // nelas) e `ja_existia` é a declaração de que não havia o que mudar — esses casos seguem como antes.
  if (passou && fase.naoEntregou && !ja_existia && fase.estado === 'em-curso' && !fechaPelaTriagem && !fase.medicao && fase.tipo !== 'ambiente') {
    return recusa(
      `a fase ${numero} ("${fase.nome}") não fecha ok: a plataforma não achou mudança dela na branch da atividade (${fase.naoEntregou.motivo}). ` +
        `Rode executar_fase ${numero} de novo; se o trabalho dela está num ramo \`mikoshi-fase-${numero}\`, mande o dev trazê-lo para a branch da atividade (cherry-pick ou merge do ramo) — o marcador cai quando a fase roda de novo e entrega. ` +
        'Se a fase não precisava mudar arquivo, feche com "ja_existia": true e a prova. Reprovar ("passou": false) continua disponível.'
    )
  }
  // A trava "não aprova sem ter olhado": o pacote de executar_fase conta como a observação da tentativa (ver `contarPacoteComoObservacao`).
  if (passou && !ja_existia && fase.estado === 'em-curso' && !(fase.observacoesNaTentativa ?? 0)) {
    return recusa(
      `você vai aprovar a fase ${numero} ("${fase.nome}") sem evidência nesta tentativa (v${fase.tentativa}): o pacote de executar_fase (relato, saída do teste, diff --stat e fases/fase-${numero}.diff) é o que se julga, e ele não existe para esta tentativa. ` +
        `Rode executar_fase ${numero} — ou, se a fase foi feita por outro caminho, observar_projeto com o teste que você escreveu (${fase.teste.trim().slice(0, 200)}) — e chame julgar_fase de novo. Reprovar ("passou": false) continua disponível sem esta trava.`
    )
  }
  // 07/11 (REIN, 6.3): a fase 4 foi aberta pelo review final para corrigir um teste que dizia cobrir a edição de OS e montava a Nova OS.
  // O techlead discordou e a fechou com `ja_existia` e diff vazio ("o título já descreve o que prova"); o achado ficou de pé, virou
  // pendência e uma atividade nova. Discordar do review é decisão da Arquiteta: fase do review sem arquivo mudado só fecha depois de
  // uma triagem respondida sobre ela.
  // 09/11: diff vazio com arquivo de fato mudado (fora do git, ou já commitado) — conferido pela data de modificação.
  let mudadosConferidos: string[] = []
  if (passou && args.arquivos_mudados?.length && !(fase.arquivosTocados?.length ?? 0)) {
    const c = conferirArquivosMudados(ctx.pastaDoProjeto, args.arquivos_mudados, fase.emCursoDesdeIso, join(a.pasta, 'provas'), ganchos.pastasParaArquivosMudados?.(fase) ?? {})
    if (!c.ok) return recusa(c.mensagem)
    mudadosConferidos = c.arquivos
    ctx.atividades.gravarArquivosTocadosDaFase(numero, mudadosConferidos)
  }
  if (passou && fase.origem === 'review' && fase.tipo !== 'ambiente' && !fase.medicao && !fechaPelaTriagem) {
    const semMudanca = ja_existia || (!(fase.arquivosTocados?.length ?? 0) && !mudadosConferidos.length)
    const t = semMudanca ? lerTriagem(a.pasta) : null
    const triagemRespondida = !!(t?.ok && t.valor && t.valor.fase === numero && t.valor.resposta)
    if (semMudanca && !triagemRespondida) {
      return recusa(
        `a fase ${numero} ("${fase.nome}") foi aberta pelo review final para corrigir um achado, e você vai fechá-la sem mudar arquivo. ` +
          'Discordar do review não é decisão do techlead: chame pedir_triagem (fase ' + numero + ', bloqueia: true) com o seu argumento e o trecho que o prova. ' +
          'A Arquiteta mantém a correção (você manda o dev fazer) ou aceita e registra; depois da resposta, julgar_fase fecha. Se o dev só não fez, reprove ("passou": false) com o que falta.'
      )
    }
  }
  // Item 12 do PENDENCIAS-V2 (REIN 27/10): o techlead aprovava pelo `--stat`, e os dois `corrige` do 1º review estavam no diff.
  // `executar_fase` passou a devolver o diff inteiro da fase; aprovar sem dizer que o leu é recusado. Fase de ambiente não tem diff.
  if (passou && !ja_existia && fase.estado === 'em-curso' && !fechaPelaTriagem && fase.tipo !== 'ambiente' && !fase.medicao && diff_lido !== true) {
    return recusa(
      `a fase ${numero} ("${fase.nome}"): leia o diff devolvido por executar_fase (bloco "Diff desta fase" quando coube na resposta; senão com ler_diff_da_fase, numero ${numero}) e diga em \`veredito\` o que conferiu contra os padrões — é a sua revisão técnica do que o dev fez, o review final não olha fase por fase. Chame julgar_fase de novo com "diff_lido": true.`
    )
  }
  // Avaliação de 30/10 (C2): a fase de MEDIÇÃO não muda código — com arquivo tocado ela não fecha como ok.
  // 01/11 (REIN, GET /clientes/{cod}): o marco do pacote é o último `fase-N.diff`, e a documentação que o `documentar` escreveu
  // DEPOIS dele aparecia como "tocada" pela medição. A recusa mandou `git checkout --` e o README da base da verdade se perdeu.
  // O que o documentar escreveu nesta atividade não é diff da medição.
  const tocadosPelaMedicao = (fase.arquivosTocados ?? []).filter(
    (c) => !(a.documentacoes ?? []).some((d) => d.arquivos.some((x) => mesmoArquivoDaFase(c, x)))
  )
  if (passou && fase.medicao && fase.estado === 'em-curso' && !fechaPelaTriagem && tocadosPelaMedicao.length > 0) {
    return recusa(
      `a fase ${numero} ("${fase.nome}") é de MEDIÇÃO (só roda comandos) e o diff dela tocou ${tocadosPelaMedicao.length} arquivo(s): ${tocadosPelaMedicao.map((c) => `\`${c}\``).join(', ')}. ` +
        'Fase de medição não fecha ok com mudança de código: reprove (passou: false) e rode executar_fase de novo com a instrução "desfaça SÓ o que você mudou nesta fase e só rode o comando" — nunca `git checkout --` de arquivo que outra fase ou o documentar escreveu. Se a mudança é necessária, ela é uma fase de correção (acrescentar_fase), não medição.'
    )
  }
  // 02/11 (REIN, B1): as fases 9 e 10 copiaram para testes o nome, o código e o endereço dos clientes que a QA usou, e passaram.
  // E o repositório do cliente não fala da plataforma (decisão do Jean). O diff da fase é conferido antes do ok.
  if (passou && !ja_existia && fase.estado === 'em-curso' && !fechaPelaTriagem && fase.tipo !== 'ambiente' && !fase.medicao) {
    const proibido = ctx.conferirDiffDaFase?.(a, numero)
    if (proibido) return recusa(`a fase ${numero} ("${fase.nome}") não fecha ok: ${proibido} Reprove (passou: false) e rode executar_fase de novo com essa troca na instrução.`)
  }
  // Avaliação de 30/10 (C3, executor/techlead): o teste que NÃO iniciou não é "passou". Na P2b o harness rodou `php artisan test` no host
  // (exit 255 em < 1 s) em 7 fases e o techlead aprovou pelo relato. Com `testeDaFase.semTeste`, aprovar exige a outra evidência dita.
  // 17/11 (REIN, Api por base): o teste CORTADO no teto também não é "passou" (nem "falhou"): pede a mesma outra evidência.
  if (passou && !ja_existia && fase.estado === 'em-curso' && !fechaPelaTriagem && (fase.testeDaFase?.semTeste || fase.testeDaFase?.cortadoNoTeto)) {
    const motivo = teste_nao_rodou_porque?.trim() ?? ''
    const t = fase.testeDaFase
    if (!motivo && t?.cortadoNoTeto) {
      return recusa(
        `a fase ${numero} ("${fase.nome}"): o teste da fase NÃO TERMINOU (\`${t.comando}\` foi cortado no teto aos ${Math.round(t.ms / 1000)} s) — o código de saída é o do corte, não o do teste. ` +
          `"passou": true só com \`teste_nao_rodou_porque\` (até ${TETOS_DOS_AGENTES.testeNaoRodouPorque} caracteres: o corte e a OUTRA evidência que prova a fase — as saídas do dev em provas/, ou um teste menor que você rodou). Sem outra evidência, não aprove: pedir_triagem (bloqueia: true).`
      )
    }
    if (!motivo) {
      return recusa(
        `a fase ${numero} ("${fase.nome}"): o teste da fase NÃO rodou${t ? ` (\`${t.comando}\` saiu ${t.codigo} em ${t.ms} ms${t.saida ? `: ${t.saida.split('\n').slice(-3).join(' | ').slice(0, 200)}` : ''})` : ''} — exit 255/127 ou falha em menos de 1 s é teste que não iniciou, não teste que falhou. ` +
          `"passou": true só com \`teste_nao_rodou_porque\` (até ${TETOS_DOS_AGENTES.testeNaoRodouPorque} caracteres: o motivo e a OUTRA evidência que prova a fase). Se o problema é o ambiente (sem PHP/docker nesta máquina, sem banco), não aprove: pedir_triagem (bloqueia: true) com a saída acima — a Arquiteta decide o corredor ou uma fase de medição.`
      )
    }
    const tetoDoMotivo = ctx.validarTetos({ teste_nao_rodou_porque: motivo }, { teste_nao_rodou_porque: [10, TETOS_DOS_AGENTES.testeNaoRodouPorque, 'diga o motivo e a outra evidência, não uma palavra.', 'uma frase: o motivo e a outra evidência.'] })
    if (tetoDoMotivo) return recusa(tetoDoMotivo)
    veredito = `${veredito} [teste ${t?.cortadoNoTeto ? 'não terminou' : 'não rodou'}: ${motivo}]`
  }

  // 12/11 (7.7a e 7.7b da REIN): a fase de ambiente fechava ok com a conferência da publicação FALHADA — um `grep -c` esperando "3"
  // (palpite) e um `ls` esperando um arquivo que a própria atividade apagou. Com passo ou conferência falhada na publicação desta
  // tentativa, aprovar exige dizer por quê (a conferência estava errada e o que prova a publicação no lugar dela).
  if (passou && fase.tipo === 'ambiente' && fase.estado === 'em-curso' && !fechaPelaTriagem) {
    const falhas = falhasDaPublicacaoDaFase(a.pasta, fase.emCursoDesdeIso)
    if (falhas.length && !args.conferencia_falha_porque?.trim()) {
      return recusa(
        `a fase ${numero} ("${fase.nome}") publicou com ${falhas.length === 1 ? 'um passo ou conferência que FALHOU' : `${falhas.length} passos ou conferências que FALHARAM`}: ${falhas.map((f) => `\`${f}\``).join('; ')}. ` +
          'Publicação com conferência falha não é publicação provada. Se a conferência estava errada (palpite de contagem, arquivo que a fase apagou), chame julgar_fase de novo com "conferencia_falha_porque": "<o erro da conferência e o que prova a publicação no lugar dela>"; senão reprove (passou: false) e republique.'
      )
    }
    if (falhas.length) veredito = `${veredito} [conferência falha justificada: ${args.conferencia_falha_porque!.trim().slice(0, 300)}]`
  }

  // G.29 melhorias por agente, bloco 1: as duas cobranças MECÂNICAS de `passou: true` — a verificação do projeto que passava e
  // passou a falhar (medida pelo harness, sem modelo) e os `padroes` do plano (o techlead declara que conferiu o diff contra
  // cada um). Reprovar (`passou: false`) continua livre: é o caminho de "mande o dev corrigir". Fechamento pela triagem não passa
  // por aqui — a evidência dele é a decisão da Arquiteta, não uma tentativa do dev.
  let avisoDaVerificacao = ''
  let avisoDoCasoMovido = ''
  let avisoDaParafrase = ''
  if (passou && fase.estado === 'em-curso' && !fechaPelaTriagem) {
    const v = fase.verificacao
    if (v?.nova_falha) {
      const novas = v.novas?.length ? v.novas.map((n) => `\`${comandoDeDentroDoEmbrulho(n.comando)}\` → ${n.codigo}`).join(', ') : v.resumo
      return recusa(
        (v.novas?.some((n) => n.comando.startsWith('ensaio de API')) ? 'Ensaio de API vermelho: se ele diz que o ambiente não sobe (ele ESTAVA de pé antes da fase, medido pela plataforma) e você vê no preview.log que NÃO é o código (rede, banco, cota), não gaste tentativas: pedir_triagem (bloqueia: true) com essa evidência, já agora. ' : '') +
        `a verificação do projeto que passava antes da fase ${numero} falha agora: ${novas}; mande o dev corrigir (julgue passou: false — abre a tentativa seguinte — e rode executar_fase de novo com o complemento na instrução, ex.: "o lint falha em X: corrija") ou marque falhou. ${saidasDoTechleadQuandoFalha(a.correcoesDoTechlead ?? 0)} ${SAIDA_DA_FASE_QUE_QUEBRA_DE_PROPOSITO} ` +
          `As últimas linhas da falha vêm no bloco "Verificação do projeto" do pacote, e o JSON está em fases/verificacao-fase-${numero}.depois.json.`
      )
    }
    // 20/11: o ensaio de API que não rodou por ambiente não recusa (não é falha do dev), mas o techlead precisa saber o que aconteceu e o que fazer.
    if (v?.ensaio_ambiente) avisoDaVerificacao = `Ensaio de API: não rodou por ambiente (${v.ensaio_ambiente}). Não é falha do dev: siga com o julgamento pelo código e pelo teste da fase; o critério de API fica para a QA (com o ambiente de pé) ou vira pendência.`
    if (v?.antigas?.length)
      avisoDaVerificacao = (avisoDaVerificacao ? `${avisoDaVerificacao} ` : '') + `Verificação do projeto: ${v.antigas.map((n) => `\`${comandoDeDentroDoEmbrulho(n.comando)}\` → ${n.codigo}`).join(', ')} já falhava antes da fase — não é desta fase, e não bloqueou o fechamento.`
    // 04/11: fase de medição não muda código, então não há padrão a conferir no diff (4 recusas nas linhas de base do serviço).
    const aConferir = fase.medicao ? [] : padroesDeFato(fase.padroes)
    if (aConferir.length && !ja_existia && padroes_conferidos !== true) {
      return recusa(
        `a fase ${numero} ("${fase.nome}") tem padrões do projeto a cumprir e você não declarou padroes_conferidos: true. Confira o diff (fases/fase-${numero}.diff) contra CADA um e chame julgar_fase de novo com "padroes_conferidos": true; se o diff contraria algum, reprove (passou: false) dizendo qual. Os padrões:\n${aConferir.map((p) => `- ${p}`).join('\n')}`
      )
    }
    // Regra do teste (decisão do Jean, 28/10): o dev escreve SÓ o caso decidido. Na rodada 0 o revisor achou um `[bloqueia]` por dado
    // real do teste05 ("TRYB", 975184) num teste versionado que ninguém tinha pedido. Um arquivo de teste tocado além do decidido
    // (medido em `arquivosTocados`, o pacote) só passa com a justificativa em uma linha; `ja_existia` e as fases que dispensam a
    // decisão (ambiente, documentação, só-comentário) ficam fora da régua.
    // 14/11 (ponto 2): o caso decidido que não aparece no diff da fase não foi escrito — em 11 das 36 atividades da semana de 09/11 o
    // review final cobrou caso que o plano listava. Medido aqui, a correção é a tentativa seguinte da MESMA fase, e não uma fase do review.
    // 15/11 (1.4): o caso decidido que o dev escreveu em OUTRO arquivo de teste do mesmo diff é aviso e o registro se corrige aqui, sem devolver a fase
    // (R5 da REIN: a fase 3 voltou só porque "o teste decidido aponta o arquivo errado", com o código e os testes prontos). O comando de teste da
    // fase passa a incluir o arquivo certo porque `comandoDoTesteDecidido` o monta do registro. Só o caso que não está em NENHUM arquivo recusa.
    if (!ja_existia && faseExigeTesteDecidido(fase)) {
      const movidos = casosDecididosEmOutroArquivo(fase.testeDecidido, lerDiffDaFaseInteiro(a.pasta, numero))
      if (movidos.length) {
        const corrigido = ctx.atividades.corrigirArquivoDosCasosDecididos(numero, movidos)
        if (corrigido) {
          fase.testeDecidido = corrigido
          gravarTesteDecididoNoPlano(a.pasta, numero, corrigido)
          avisoDoCasoMovido = `Aviso: ${movidos.map((m) => `o caso "${m.caso}" está em \`${m.para}\`, não em \`${m.de}\``).join('; ')} — o teste decidido da fase foi corrigido para o arquivo onde o caso está (e o comando de teste passa a incluí-lo); não é motivo para reprovar.`
        }
      }
    }
    if (!ja_existia && faseExigeTesteDecidido(fase)) {
      const diffDaFase = lerDiffDaFaseInteiro(a.pasta, numero)
      const { faltando, avisoDeExistente } = casosFaltandoDepoisDosDeTesteExistente(casosDecididosForaDoDiff(fase.testeDecidido, diffDaFase), args.casos_em_teste_existente, diffDaFase)
      if (faltando.length) {
        // 16/11 (rodada 8, item 2): o arquivo do caso ESTÁ no diff (senão o caso nem seria cobrado). A saída que não gasta tentativa vem primeiro:
        // na fase 7 da rodada 8 a asserção a mais num teste existente custou 8 min de reprovação para um conserto de 2m37.
        return recusa(
          `a fase ${numero} ("${fase.nome}") decidiu ${faltando.length === 1 ? 'um caso que não aparece' : `${faltando.length} casos que não aparecem`} no diff: ${faltando.map((c) => `"${c}"`).join(', ')}. ` +
            'Se é uma asserção a mais num teste que JÁ existia (uma chave numa lista, um valor esperado), não reprove: chame julgar_fase de novo com passou: true e casos_em_teste_existente: ["<caso>: <arquivo>"] — a plataforma confere que o arquivo está no diff com linha mudada e aceita. ' +
            'Só se o diff do arquivo do caso não traz o que ele pede é que o dev não o escreveu: aí reprove (passou: false) com "escreva também: …"; se o caso foi juntado a outro de propósito, decida o teste de novo (decidir_teste, com casos_fora dizendo o porquê; ou em_caso_existente no item de outros_casos, se for asserção).' +
            (avisoDeExistente ? ` ${avisoDeExistente}` : '')
        )
      }
      // 17/11 (Suíte da Api verde): o caso que o dev escreveu com outras palavras vale; o aviso mostra o pareamento para o techlead conferir, não reprova.
      const parafraseados = casosReconhecidosPorParafrase(fase.testeDecidido, diffDaFase)
      if (parafraseados.length) avisoDaParafrase = parafraseados.map((p) => `o caso "${p.caso.replace(/\s+/g, ' ').slice(0, 120)}" foi reconhecido no diff como "${p.titulo.replace(/\s+/g, ' ').slice(0, 120)}"${p.porSobra ? ' (pareado por sobra, não por palavras em comum: confira no diff que é o mesmo caso)' : ''}`).join('; ')
    }
    if (!ja_existia && faseExigeTesteDecidido(fase)) {
      const extras = arquivosDeTesteForaDoDecidido(fase.arquivosTocados ?? [], fase.testeDecidido, lerDiffDaFaseInteiro(a.pasta, numero))
      if (extras.length && !testes_extras_justificados?.trim()) {
        return recusa(
          `a fase ${numero} ("${fase.nome}") tocou arquivo de teste ALÉM do decidido${fase.testeDecidido ? ` (\`${fase.testeDecidido.arquivo}\`)` : ''}: ${extras.map((e) => `\`${e}\``).join(', ')}. ` +
            `O dev escreve só o caso decidido (regra do Jean, 28/10). Se houve motivo (contrato mudado e o teste de quem o usa; molde compartilhado), chame julgar_fase de novo com "testes_extras_justificados": "<uma linha>"; senão reprove (passou: false) e mande o dev tirar o teste extra na tentativa seguinte.`
        )
      }
    }
  }

  let arquivosDeComentario: string[] | undefined
  if (passou && ganchos.antesDoOk && fase.estado === 'em-curso' && !fechaPelaTriagem) {
    const conf = ganchos.antesDoOk(numero)
    if (!conf.ok) return recusa(conf.mensagem)
    arquivosDeComentario = conf.arquivos
  }

  const textoDosAchados = achados.length
    ? achados
        .map((x) => `[${x.nivel}] ${x.oQue}${x.onde ? ` (${x.onde})` : ''}`)
        .join('; ')
        .slice(0, 1500)
    : 'nada'
  const r = fechaPelaTriagem
    ? ctx.atividades.fecharFasePelaTriagem(numero, fechaPelaTriagem, veredito, textoDosAchados)
    : ctx.atividades.marcarFase(numero, passou ? 'ok' : 'falhou', veredito, textoDosAchados, ja_existia)
  if (!r.ok) return recusa(r.mensagem.replace(/marcar_fase/g, 'julgar_fase'))
  // A falha já está gravada: só agora a fase passa a esperar a triagem (um julgamento recusado não marca nada).
  if (terceiraFalha || aguardarPorImpasse) ctx.atividades.aguardarTriagem(numero)
  if (ajuste) ctx.atividades.devolverTentativaDoAjuste(numero)

  // Os achados só entram na fila DEPOIS de o julgamento valer: um julgamento recusado não deixa linha solta em `achados.jsonl`.
  const registrados = achados.map((x) =>
    acrescentarAchado(a.pasta, {
      origem: 'techlead',
      fase: numero,
      nivel: x.nivel,
      oQue: x.oQue,
      onde: x.onde ?? ''
    })
  )
  const ids = registrados.filter((x) => x.ok).map((x) => (x.ok ? x.valor.id : ''))
  // O achado do ajuste é desta fase: sai da fila com destino nela (o review e o fechamento não o cobram de novo).
  if (ajuste) {
    const chaves = new Set(naFase.map((x) => x.oQue))
    for (const x of registrados) if (x.ok && chaves.has(x.valor.oQue)) marcarDestinoDoAchado(a.pasta, x.valor.id, `fase:${numero}`)
  }
  const falhas = registrados.filter((x) => !x.ok).map((x) => (x.ok ? '' : x.erro))
  const bloqueiam = registrados
    .filter((x) => x.ok && x.valor.nivel === 'bloqueia')
    .map((x) => (x.ok ? x.valor.id : ''))

  const partes: string[] = [r.mensagem]
  let proximoPasso = ''
  if (passou) {
    // 30/10 (1.32 / BG): só aviso, não recusa — o techlead pode ter mais fases de código antes de republicar uma vez só. Mas a hora
    // fica dita aqui, no momento em que a fase fecha, e não só quando a entrega é recusada 20 minutos depois.
    {
      const agoraAtiva = ctx.atividades.obterAtiva()
      const fechada = agoraAtiva?.fases.find((x) => x.numero === numero)
      if (agoraAtiva && fechada && ehFaseDeCodigoOk(fechada)) {
        const d = publicacaoDefasada({ entradasDoIndice: ctx.entradasDoIndice?.(agoraAtiva.slug) ?? [], fases: fasesForaDoAmbiente(agoraAtiva.fases, ctx.coberturaDoAmbiente?.()), slug: agoraAtiva.slug, ambientesDosRepositorios: ctx.ambientesDosRepositorios?.() ?? {} })
        if (d.ultimaPublicacao && d.fasesDepois.some((x) => x.numero === numero)) {
          partes.push(
            `Atenção: esta fase mudou código depois da publicação das ${horaLocal(d.ultimaPublicacao.em)} em "${d.ultimaPublicacao.ambiente}": antes da QA/conclusão vai precisar republicar (fase de ambiente com publicar_no_ambiente) — entregar_para_qa e concluir_atividade recusam enquanto o que está no ar for anterior a ela.`
          )
        }
      }
    }
    const depois = ganchos.depoisDoOk?.(numero, arquivosDeComentario) ?? ''
    if (depois) partes.push(depois.trim())
    if (avisoDaVerificacao) partes.push(avisoDaVerificacao)
    if (avisoDoCasoMovido) partes.push(avisoDoCasoMovido)
    if (avisoDaParafrase) partes.push(`Aviso: ${avisoDaParafrase}.`)
    {
      const aviso = avisoDaProvaQueMudou(ctx.atividades.obterAtiva()?.fases ?? [], numero)
      if (aviso) partes.push(aviso)
    }
    const agora = ctx.atividades.obterAtiva()
    if (agora?.fases.every((f) => f.estado === 'ok')) {
      // 16/11 (rodada 6, item 1): o texto diz o passo REAL (review antes da QA onde a regra vale; fumaça gravada que vale) e não manda
      // chamar o que a plataforma recusa em seguida (duas recusas em 11 s na última fase).
      // 16/11 (rodada 9, item 4): a frase fica para o FIM do texto (`proximoPasso`, abaixo): depois da verificação e dos achados ela se perdia, e o techlead
      // chamou entregar_para_qa onde o review vinha antes.
      proximoPasso = `Todas as fases estão ok: ${agora ? proximoPassoDaEntrega(ctx, agora) : 'chame entregar_para_qa.'}`
    } else {
      const { prontas, motivoDeQuemNao } = ctx.atividades.fasesProntas()
      partes.push(
        prontas.length > 1
          ? `Podem rodar ao mesmo tempo agora: ${prontas.map((f) => f.numero).join(', ')} (executar_fases, se forem independentes; senão uma de cada vez com executar_fase).`
          : prontas.length === 1
            ? // 14/11 (ponto 5): a próxima fase sem teste decidido já recebe os testes da área aqui — antes eles só chegavam pela recusa do
              // executar_fase (28 das 29 recusas "sem teste decidido" da semana de 09/11 eram a primeira chamada da fase).
              faseExigeTesteDecidido(prontas[0]) && !prontas[0].testeDecidido && ganchos.testesDaArea
              ? `Próxima: fase ${prontas[0].numero} ("${prontas[0].nome}") — primeiro decidir_teste (o plano pede provar: ${prontas[0].teste.trim().slice(0, 300)}), depois executar_fase. Os testes existentes da área:\n${ganchos.testesDaArea(prontas[0]).join('\n')}`
              : // 17/11 (noite): o techlead chamou `decidir_teste` numa fase de documentação logo depois deste retorno; o aviso de que ela não
                // tem teste a decidir só existia na resposta do `aprovar_plano`, que é da Arquiteta.
                `Próxima: fase ${prontas[0].numero} ("${prontas[0].nome}") — executar_fase.${faseExigeTesteDecidido(prontas[0]) ? '' : ' Esta fase não tem teste a decidir (documentação, só comentário ou ambiente): NÃO chame decidir_teste, vá direto ao executar_fase.'}`
            : motivoDeQuemNao.length
              ? `Nenhuma fase pode começar: ${motivoDeQuemNao.join('; ')}.`
              : ''
      )
    }
  } else if (noImpasse) {
    const f = ctx.atividades.obterAtiva()?.fases.find((x) => x.numero === numero)
    partes.push(
      triagemRespondidaDepoisDoImpasse
        ? `A fase ${numero} ("${fase.nome}") terminou em IMPASSE; a falha desta tentativa foi gravada (pendente, tentativa ${f?.tentativa ?? '?'}) e a triagem ${triagemRespondidaDepoisDoImpasse} já respondeu: rode executar_fase ${numero} com o que a Arquiteta decidiu (a instrução pode ir ajustada). A tentativa nova não sobe o modelo — o impasse não foi falta de capacidade dele.`
        : `A fase ${numero} ("${fase.nome}") terminou em IMPASSE: a falha foi gravada (pendente, tentativa ${f?.tentativa ?? '?'}), mas a tentativa seguinte NÃO sai por conta própria e NÃO sobe o modelo — executar_fase recusa esta fase até a decisão. ` +
            `Chame pedir_triagem (fase ${numero}, bloqueia: true) com o fato que o dev mediu e as alternativas que ele apontou (motivo até ${TETOS_DOS_AGENTES.motivoDaTriagem} caracteres). ` +
            `Quando a Arquiteta responder: "fase" ou "jean" — rode executar_fase ${numero} de novo; "pendência" — feche a fase com julgar_fase passou: true citando a triagem no veredito.`
    )
  } else if (terceiraFalha) {
    const f = ctx.atividades.obterAtiva()?.fases.find((x) => x.numero === numero)
    partes.push(
      `A fase ${numero} ("${fase.nome}") falhou pela TERCEIRA vez: a falha foi gravada (pendente, tentativa ${f?.tentativa ?? '?'}), mas uma quarta tentativa não sai por conta própria — executar_fase recusa esta fase até a decisão. ` +
        `Chame pedir_triagem (fase ${numero}, bloqueia: true) com o que as tentativas mostraram (motivo até ${TETOS_DOS_AGENTES.motivoDaTriagem} caracteres): a Arquiteta decide entre uma fase de correção, pendência ou o Jean. ` +
        `Quando ela responder: "fase" ou "jean" — rode executar_fase ${numero} de novo (a quarta tentativa); "pendência" — feche a fase com julgar_fase passou: true citando a triagem no veredito.`
    )
  } else {
    const agora = ctx.atividades.obterAtiva()
    const f = agora?.fases.find((x) => x.numero === numero)
    // 15/11 (1.5): o ajuste de um ponto só tem dois caminhos, e a mesma sessão do dev é o barato (a tentativa nova começa fria, de 2 a 5 min).
    const volta = ajuste && f?.voltaNaSessao
    partes.push(
      (volta
        ? `A fase ${numero} voltou a pendente (tentativa ${f?.tentativa ?? '?'}, sem gastar tentativa). Ajuste pequeno: executar_fase ${numero} com \`resposta_ao_dev\` (o recado do que ajustar; a MESMA sessão do dev continua, até ${TETO_DE_VOLTAS_NA_SESSAO} voltas); refazer: executar_fase ${numero} com \`instrucao\` (sessão nova, a segunda tentativa sobe o modelo).`
        : `A fase ${numero} voltou a pendente (tentativa ${f?.tentativa ?? '?'}): rode executar_fase ${numero} de novo — a segunda tentativa sobe o modelo um degrau sozinha e o dev recebe o que falhou na instrução.`) +
        (f && f.tentativa >= 3
          ? ' Esta é a ÚLTIMA tentativa por conta própria: se falhar de novo, o próximo passo é pedir_triagem.'
          : '')
    )
    // Decisão 8 do Jean: a triagem deixa de ser a única saída do techlead — as duas que ele tem sozinho vêm ANTES dela.
    partes.push(saidasDoTechleadQuandoFalha(agora?.correcoesDoTechlead ?? 0))
  }
  if (ids.length)
    partes.push(
      `Achados na fila (fases/achados.jsonl): ${ids.join(', ')}. Eles esperam o fechamento, salvo os que bloqueiam.`
    )
  if (falhas.length)
    partes.push(`⚠ ${falhas.length} achado(s) não entraram na fila: ${falhas.join(' | ')}`)
  if (bloqueiam.length) {
    partes.push(
      `⚠ ${bloqueiam.join(', ')} BLOQUEIA(M) um critério da SPEC: chame pedir_triagem AGORA (bloqueia: true, achados: [${bloqueiam.map((i) => `"${i}"`).join(', ')}]) — a decisão é da Arquiteta, e a execução não segue sem ela.`
    )
  }
  // O próximo passo da entrega é a ÚLTIMA linha, curta, depois de qualquer listagem (rodada 9, item 4).
  if (proximoPasso) partes.push(proximoPasso)
  return sucesso(partes.filter(Boolean).join('\n\n'))
}

// ---------------------------------------------------------------------------------------------------------------------
// registrar_achado
// ---------------------------------------------------------------------------------------------------------------------

export const ESQUEMA_REGISTRAR_ACHADO = {
  nivel: NIVEL.describe('bloqueia (recusado aqui: pede triagem) | corrige | endurece | nit.'),
  oQue: z
    .string()
    .describe(
      `O que apareceu — um fato, não uma conclusão (até ${TETOS_DOS_AGENTES.oQueDoAchado} caracteres).`
    ),
  onde: z.string().optional().describe('arquivo:linha, quando houver um lugar exato.'),
  fase: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe('A fase em que o achado apareceu, quando for o caso.')
}

export function registrarAchado(
  ctx: ContextoDeAgentes,
  args: { nivel: (typeof NIVEIS_DE_ACHADO)[number]; oQue: string; onde?: string; fase?: number }
): Resposta {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa')
  const problema = ctx.validarTetos(
    { oQue: args.oQue },
    {
      oQue: [
        3,
        TETOS_DOS_AGENTES.oQueDoAchado,
        'diga o que apareceu — um fato, em uma frase.',
        'resuma o fato; o detalhe fica na fase ou em provas/.'
      ]
    }
  )
  if (problema) return recusa(problema)
  if (args.nivel === 'bloqueia') {
    return recusa(
      'achado [bloqueia] não entra na fila sozinho: ele impede um critério da SPEC, e quem decide é a Arquiteta. Chame pedir_triagem agora (bloqueia: true) com o fato no motivo — até ' +
        `${TETOS_DOS_AGENTES.motivoDaTriagem} caracteres, com arquivo:linha. (Se o achado apareceu no julgamento de uma fase, julgar_fase o grava na fila e já devolve o id para a triagem citar.)`
    )
  }
  if (args.fase !== undefined && !a.fases.some((f) => f.numero === args.fase)) {
    return recusa(
      `não existe a fase ${args.fase} (a atividade tem ${a.fases.length}) — omita "fase" se o achado não é de uma fase.`
    )
  }
  const r = acrescentarAchado(a.pasta, {
    origem: 'techlead',
    fase: args.fase ?? null,
    nivel: args.nivel,
    oQue: args.oQue,
    onde: args.onde ?? ''
  })
  if (!r.ok) return recusa(r.erro)
  return sucesso(
    `Achado ${r.valor.id} [${r.valor.nivel}] registrado em fases/achados.jsonl${args.fase ? ` (fase ${args.fase})` : ''}. Fica na fila para o fechamento — siga com o plano.`
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// pedir_triagem
// ---------------------------------------------------------------------------------------------------------------------

export const ESQUEMA_PEDIR_TRIAGEM = {
  motivo: z
    .string()
    .describe(
      `O fato e o que bloqueia, até ${TETOS_DOS_AGENTES.motivoDaTriagem} caracteres, com arquivo:linha. O resto vai em "achados".`
    ),
  fase: z.number().int().min(1).optional().describe('A fase de que se trata, quando for o caso.'),
  bloqueia: z
    .boolean()
    .describe(
      'true quando a execução não pode seguir sem a decisão (achado que bloqueia um critério, terceira falha da fase).'
    ),
  achados: z
    .array(z.string())
    .optional()
    .describe(
      'Ids a-N de achados JÁ registrados (julgar_fase ou registrar_achado) que a triagem deve decidir.'
    )
}

export function pedirTriagem(
  ctx: ContextoDeAgentes,
  // `criterios` não é parâmetro da ferramenta: só `classificar_reprovacao` o preenche (os Cn da reprovação que abriu a triagem).
  args: { motivo: string; fase?: number; bloqueia: boolean; achados?: string[]; criterios?: string[] }
): Resposta {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa')
  if (a.estado !== 'executando') {
    return recusa(
      `estado atual é "${a.estado}" — a triagem é do techlead durante a execução (atividade em "executando").`
    )
  }
  if (args.fase !== undefined && !a.fases.some((f) => f.numero === args.fase)) {
    return recusa(`não existe a fase ${args.fase} (a atividade tem ${a.fases.length}).`)
  }
  // Sem "fase", mas com UMA fase esperando triagem (terceira falha): a triagem é dela. É esse número que deixa o techlead fechar
  // a fase depois de uma decisão "pendência" (`julgar_fase` confere `triagem.fase`).
  const presas = a.fases.filter((f) => f.aguardaTriagem)
  const faseDaTriagem = args.fase ?? (presas.length === 1 ? presas[0].numero : undefined)
  const aberta = triagemAberta(a.pasta)
  if (aberta)
    return recusa(
      `já há uma triagem aberta (${aberta.id}) — espere a decisão da Arquiteta; uma por vez.`
    )
  const t = abrirTriagem(a.pasta, {
    motivo: args.motivo,
    fase: faseDaTriagem ?? null,
    bloqueia: args.bloqueia,
    achados: args.achados ?? [],
    ...(args.criterios?.length ? { criterios: args.criterios } : {})
  })
  if (!t.ok) return recusa(t.erro)
  const passou = ctx.atividades.abrirTriagem()
  if (!passou.ok)
    return recusa(
      `a triagem foi gravada (${t.valor.id}), mas a bola não passou: ${passou.mensagem}`
    )
  ctx.emitir({
    event: 'triagem-pedida',
    id: t.valor.id,
    ...(t.valor.fase !== null ? { fase: t.valor.fase } : {}),
    bloqueia: t.valor.bloqueia,
    motivo: t.valor.motivo
  })
  return sucesso(
    `Triagem ${t.valor.id} aberta; aguarde a decisão da arquiteta. A bola está com ela: ENCERRE o seu trabalho nesta sessão (não execute fase, não julgue nada). ` +
      'Quando ela responder, você volta com a decisão em triagem.json (resposta.texto, e as fases acrescentadas, se houve).'
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// entregar_para_qa
// ---------------------------------------------------------------------------------------------------------------------

/**
 * 14/11 (ponto 1 da avaliação da semana): a FUMAÇA da entrega. 6 rodadas de QA da semana de 09/11 reprovaram com 500, 503 ou bundle velho
 * no ar, e 6 dos 11 defeitos reais eram a primeira chamada real ao legado (422, 503, lista vazia) — tudo visível com UMA chamada antes da
 * QA. O techlead declara de 1 a 4 chamadas (a rota nova com a massa que a QA vai usar; no Web, a página com o nome do bundle novo) e a
 * PLATAFORMA as roda, sem modelo, pelo mesmo `chamar_api` da QA. 5xx, 404 ou conferência que não bate: a bola não passa.
 */
export const ESQUEMA_ENTREGAR_PARA_QA = {
  fumaca: z
    .array(
      z.object({
        metodo: z.enum(['GET', 'HEAD', 'POST']).describe('GET/HEAD para conferir; POST só para entrar (com "credencial" e o corpo da rota de sessão).'),
        url: z.string().describe('O endereço completo, de um host da ficha (o ambiente onde a QA vai provar).'),
        credencial: z.string().optional().describe('Só no POST de login: o nome de um login da ficha; o corpo leva {{usuario}} e {{senha}}.'),
        corpo: z.union([z.string(), z.record(z.string(), z.unknown())]).optional().describe('Só no POST de login.'),
        guardar_como: z.string().optional().describe('No POST de login: o nome do token para as chamadas seguintes.'),
        usar: z.string().optional().describe('O token guardado por uma chamada anterior desta fumaça.'),
        esperar: z
          .object({ status: z.number().int().optional(), contem: z.string().optional() })
          .optional()
          .describe('O que a resposta precisa ter: o status e um texto do corpo (o dado da massa, o campo novo, o nome do bundle novo).')
      })
    )
    .max(4)
    .optional()
    .describe(
      'Obrigatória quando a QA vai provar num ambiente publicado: de 1 a 4 chamadas que mostram que o ambiente serve o código NOVO e que a massa existe — o GET da rota nova ou mudada com a massa dos critérios (esperar.contem: o campo ou o dado novo); no Web, o GET da página publicada com esperar.contem = o nome do bundle do build (assets/index-<hash>.js). Login antes, se a rota pede: POST com credencial e guardar_como, e usar nas seguintes.'
    ),
  massa: z
    .array(
      z.object({
        criterios: z.array(z.string()).min(1).describe('Os critérios (Cn) que usam este dado.'),
        o_que: z.string().describe('O dado, pelo tipo ("OS", "cliente com observação longa").'),
        id: z.union([z.string(), z.number()]).describe('O identificador do dado no ambiente (o número da OS, o código do cliente).'),
        onde: z.string().describe('Onde ele está: "ambiente da atividade", "teste05".')
      })
    )
    .max(12)
    .optional()
    .describe('Obrigatória na entrega depois de reprovação com causa "massa": o que você criou (chamar_api no ambiente da atividade) ou achou, para a QA usar sem procurar. A QA recebe a lista na abertura.'),
  massa_impossivel: z
    .object({
      criterios: z.array(z.string()).min(1).describe('Os critérios cuja massa não dá para criar nem achar.'),
      motivo: z.string().describe('Por que não dá: o que você tentou e a resposta do ambiente (30 a 600 caracteres).')
    })
    .optional()
    .describe('Alternativa a "massa" quando a massa de verdade não existe nem se cria: a QA marca esses critérios nao-testavel-aqui com o motivo, e eles seguem para pendência ou para o Jean.')
}

export type ItemDaFumaca = {
  metodo: 'GET' | 'HEAD' | 'POST'
  url: string
  credencial?: string
  corpo?: string | Record<string, unknown>
  guardar_como?: string
  usar?: string
  esperar?: { status?: number; contem?: string }
}

/**
 * Beco 6 (OS Campo): o critério C2 pedia exatamente 404 em `GET …/exemplos/chamar.sh` (o arquivo tinha de sair da pasta servida) e a fumaça recusou a entrega
 * porque 404 "é ambiente ou código". O status esperado de uma rota vem de `esperar.status` do próprio item ou, na falta, dos textos da atividade (critério,
 * `comoProvar`) que citam o caminho da rota e um status perto dele ("…/exemplos/chamar.sh devolve 404"). Sem nenhum dos dois, vale a regra de sempre
 * (5xx e 404 falham). Só procura status 2xx a 5xx de três dígitos numa janela curta em volta do caminho.
 */
export function statusDeclaradoParaARota(url: string, textos: readonly string[]): number | null {
  let caminho = ''
  try {
    caminho = decodeURIComponent(new URL(url).pathname).replace(/\/+$/, '')
  } catch {
    return null
  }
  const ultimo = caminho.split('/').pop() ?? ''
  // Caminho inteiro quando tem mais de um trecho; o último trecho só quando parece um arquivo (tem extensão) — "/" ou "/api" soltos casariam com tudo.
  const chaves = [caminho.length > 6 ? caminho : '', /\.[A-Za-z0-9]{1,6}$/.test(ultimo) && ultimo.length >= 4 ? ultimo : ''].filter(Boolean)
  for (const texto of textos) {
    for (const chave of chaves) {
      const i = texto.indexOf(chave)
      if (i < 0) continue
      const janela = texto.slice(Math.max(0, i - 60), i + chave.length + 120)
      const m = /(?<![\d.\w])([2-5]\d\d)(?![\d\w])/.exec(janela)
      if (m) return Number(m[1])
    }
  }
  return null
}

/** Roda a fumaça em ordem e para na primeira que falha. `chamar` é o `chamar_api` (em `arquiteta.ts`, com o papel da QA). `textosDaAtividade`: critérios e `comoProvar`, para o status esperado (beco 6). */
export async function rodarFumaca(itens: readonly ItemDaFumaca[], chamar: (item: ItemDaFumaca) => Promise<Resposta>, textosDaAtividade: readonly string[] = []): Promise<{ ok: boolean; linhas: string[] }> {
  const linhas: string[] = []
  for (const [i, item] of itens.entries()) {
    const n = i + 1
    if (item.metodo === 'POST' && !item.credencial) {
      linhas.push(`${n}. POST ${item.url} — FALHOU: na fumaça, POST é só o login (com "credencial"); conferência é GET ou HEAD`)
      return { ok: false, linhas }
    }
    let r: Resposta
    try {
      r = await chamar(item)
    } catch (e) {
      linhas.push(`${n}. ${item.metodo} ${item.url} — FALHOU: ${String((e as Error)?.message ?? e).slice(0, 200)}`)
      return { ok: false, linhas }
    }
    const status = Number(/→\s*(\d{3})\b/.exec(r.texto)?.[1] ?? NaN)
    // Status declarado (no item ou na atividade): a fumaça compara com ele em vez de exigir sucesso. `r.ok` segue valendo (a conferência de `contem` do item).
    const declarado = item.esperar?.status ?? (item.metodo === 'POST' ? null : statusDeclaradoParaARota(item.url, textosDaAtividade))
    const statusRuim = declarado != null ? Number.isFinite(status) && status !== declarado : Number.isFinite(status) && (status >= 500 || status === 404)
    if (!r.ok || statusRuim || !Number.isFinite(status)) {
      const motivo = r.texto.split('\n').slice(0, 3).join(' ').slice(0, 400)
      linhas.push(`${n}. ${item.metodo} ${item.url} → ${Number.isFinite(status) ? status : '?'} — FALHOU${declarado != null ? ` (a atividade espera ${declarado})` : ''}: ${motivo}`)
      return { ok: false, linhas }
    }
    linhas.push(`${n}. ${item.metodo} ${item.url} → ${status}${declarado != null ? ` (esperado ${declarado}, declarado pela atividade)` : ''}${item.esperar?.contem ? ` (contém "${item.esperar.contem.slice(0, 60)}")` : ''}`)
  }
  return { ok: true, linhas }
}

/**
 * 14/11 (ponto 3, mudança 4): os critérios da atividade que o `spec.json` (o que a QA lê) não tem com o mesmo texto. `[]` quando batem,
 * ou quando não há spec.json (atividade de antes do G.29). Pura sobre os dois lados, para o teste.
 */
export function criteriosForaDoSpecJson(
  criterios: ReadonlyArray<{ id: string; texto: string }> | undefined,
  daSpec: ReadonlyArray<{ id: string; texto: string }> | null
): string[] {
  if (!daSpec) return []
  const norm = (s: string): string => s.trim().replace(/\s+/g, ' ')
  const lidos = new Map(daSpec.map((c) => [c.id.toUpperCase(), norm(c.texto)]))
  const fora = (criterios ?? []).filter((c) => lidos.get(c.id.toUpperCase()) !== norm(c.texto)).map((c) => (lidos.has(c.id.toUpperCase()) ? `${c.id} (texto mudou)` : `${c.id} (não está no spec.json)`))
  const ids = new Set((criterios ?? []).map((c) => c.id.toUpperCase()))
  return [...fora, ...daSpec.filter((c) => !ids.has(c.id.toUpperCase())).map((c) => `${c.id} (saiu da SPEC, ainda no spec.json)`)]
}

type MassaEntregue = { criterios: string[]; o_que: string; id: string | number; onde: string }

/**
 * 15/11: os critérios da reprovação em curso classificados como "massa" que a entrega ainda não cobriu com `massa` ou `massa_impossivel`.
 * Devolve a recusa pronta, ou null. Só vale para a entrega que vai à QA e só para a classificação da rodada atual (a de uma rodada antiga já
 * foi atendida pela entrega que a seguiu).
 */
export function massaQueFalta(
  a: Atividade,
  ctx: ContextoDeAgentes,
  args: { massa?: readonly MassaEntregue[]; massa_impossivel?: { criterios: string[]; motivo: string } }
): string | null {
  if (ctx.atividades.entregaVaiAoFechamento()) return null
  const rodada = a.qa?.rodada ?? 0
  const deMassa = (a.qa?.classificacoes ?? []).filter((c) => c.rodada === rodada && c.causa === 'massa').map((c) => c.id.toUpperCase())
  // 15/11 (rodada 4 da REIN, item 4): veredito só com nao-provado não tem "falhou", então não há classificação (a plataforma recusa classificar)
  // e a exigência nunca disparava — o techlead reentregou sem massa. O nao-provado do último veredito cujo "porque" é falta de massa conta igual.
  const q = lerQa(a.pasta)
  if (q.ok && q.valor && q.valor.rodada === rodada) {
    for (const c of q.valor.criterios) {
      const id = c.id.toUpperCase()
      if (c.resultado === 'nao-provado' && RE_FALTA_DE_MASSA.test(c.porque ?? '') && !deMassa.includes(id)) deMassa.push(id)
    }
  }
  if (!deMassa.length) return null
  const cobertos = new Set([...(args.massa ?? []).flatMap((m) => m.criterios), ...(args.massa_impossivel?.criterios ?? [])].map((c) => c.trim().toUpperCase()))
  const faltam = deMassa.filter((id) => !cobertos.has(id))
  if (faltam.length && !args.massa?.length && !args.massa_impossivel) {
    return (
      `a QA voltaria sem a massa de ${faltam.join(', ')} (classificada como massa na rodada ${rodada}): crie-a pela API ou pela tela do ambiente da atividade (chamar_api) ou ache-a, e diga em "massa" ({ criterios, o_que, id, onde }). ` +
      'Só se não dá para criar nem achar, use "massa_impossivel" ({ criterios, motivo }): esses critérios seguem para pendência ou para o Jean. O ambiente da atividade tem cópia própria do banco, então criar dado lá é seguro; a observação não é necessária para criar.'
    )
  }
  if (faltam.length) return `${faltam.join(', ')} está classificado como massa e não aparece em "massa" nem em "massa_impossivel": diga o dado de cada um (ou por que não dá).`
  if (args.massa_impossivel && args.massa_impossivel.motivo.trim().length < 30) return '"massa_impossivel" precisa do motivo: o que você tentou e o que o ambiente respondeu (30 caracteres ou mais).'
  return massaImpossivelIndevida(a, args.massa_impossivel)
}

/**
 * 15/11 (rodada 4 da REIN, item 5): "massa_impossivel" não vale quando a "massa" É a funcionalidade sob prova. O C6 ("o cliente nasce com a
 * observação") saiu não testável porque "o Salvar não disparou POST nem mostrou erro" — um Salvar que não faz nada é defeito, não falta de dado.
 * Recusa se o motivo descreve a tela/rota da atividade não fazendo o que promete, ou se o critério da SPEC é criar/editar aquele dado pela tela.
 * O legítimo (dado externo que o ambiente não deixa criar) segue aceito.
 */
export function massaImpossivelIndevida(a: Atividade, imp: { criterios: string[]; motivo: string } | undefined): string | null {
  if (!imp) return null
  const ids = imp.criterios.map((c) => c.trim().toUpperCase())
  const texto = (id: string): string => (a.criterios ?? []).find((c) => c.id.toUpperCase() === id)?.texto ?? ''
  const motivoDeDefeito = RE_TELA_NAO_FAZ.test(imp.motivo)
  const criam = ids.filter((id) => RE_CRITERIO_CRIA_O_DADO.test(texto(id)))
  if (!motivoDeDefeito && !criam.length) return null
  const quais = motivoDeDefeito ? ids : criam
  return (
    `"massa_impossivel" não vale para ${quais.join(', ')}: ` +
    (motivoDeDefeito ? 'o motivo descreve a tela ou a rota da atividade não fazendo o que o critério promete (não salvou, não disparou POST, sem erro), e isso é defeito provável, não falta de dado. ' : 'o critério é justamente criar ou editar esse dado pela tela, então a "massa" é a funcionalidade sob prova. ') +
    'Isso é "falhou" da QA ou triagem (defeito ou roteiro errado), não massa: se a QA o deu como não testável, devolva com pedir_triagem; se você viu o defeito, abra a correção. "massa_impossivel" é só para dado externo que o ambiente não deixa criar.'
  )
}

export async function entregarParaQa(
  ctx: ContextoDeAgentes,
  args: { fumaca?: ItemDaFumaca[]; massa?: MassaEntregue[]; massa_impossivel?: { criterios: string[]; motivo: string } } = {},
  deps: { chamar?: (item: ItemDaFumaca) => Promise<Resposta> } = {}
): Promise<Resposta> {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa')
  const aberta = triagemAberta(a.pasta)
  if (aberta)
    return recusa(
      `há uma triagem aberta (${aberta.id}) — a Arquiteta ainda não respondeu; entregar agora passaria por cima da decisão dela.`
    )
  // 16/11 (rodada 7 da REIN): TODA recusa que não depende do ambiente de pé vem antes da espera dele (`situacaoDoAmbiente`, mais abaixo): a chamada
  // esperou 134 s para recusar por fase pendente e review antes da QA. Ordem: triagem aberta; encerrada sem código, estado, fases em curso ou pendentes,
  // review antes da QA (salvo com "fumaca": ela roda para ficar gravada) e reprovação sem classificar (tudo em `recusaBarataDaEntrega`); massa;
  // spec.json; o que está no ar; reload; árvore fora do commit; SÓ ENTÃO a espera do ambiente e a fumaça.
  const barata = ctx.atividades.recusaBarataDaEntrega({ semReview: (args.fumaca?.length ?? 0) > 0 })
  if (barata) return recusa(barata)
  const semClassificar = ctx.atividades.reprovacaoSemClassificar(a)
  if (semClassificar) return recusa(semClassificar)
  // 15/11 (rodada 2 de teste da REIN): a reprovação por massa só se resolve com a massa. O techlead classificou "massa" (certo) e entregou de
  // novo sem criá-la: a QA voltou idêntica, e a rodada foi perdida. Depois de causa "massa" a entrega diz o que criou ou achou, ou por que não dá.
  const aMassa = massaQueFalta(a, ctx, args)
  if (aMassa) return recusa(aMassa)
  // 14/11 (ponto 3, mudança 4): a QA prova pelo spec.json. Na 7.5 (13/11) a rodada 2 reprovou C1 pelo texto velho — o critério tinha mudado
  // no SPEC.md e o spec.json não. Só quando a bola vai à QA: o fechamento não lê o spec.json.
  if (!ctx.atividades.entregaVaiAoFechamento() && a.qa?.exigida) {
    const sj = lerSpec(a.pasta)
    const fora = criteriosForaDoSpecJson(a.criterios, sj.ok && sj.valor ? sj.valor.criterios : null)
    if (fora.length)
      return recusa(
        `os critérios da atividade não batem com o spec.json, que é o que a QA lê: ${fora.join(', ')}. A QA provaria o texto velho. ` +
          'Não entregue assim: chame pedir_triagem com isto no motivo (bloqueia: true) — a Arquiteta leva ao Jean, e a decisão dele regrava o spec.json (criterios_reescritos).'
      )
  }
  // 30/10 (REIN, 1.32 / BG): a QA provou em homologação um build das 00:08 depois de a fase 11 corrigir o código — C6 reprovou duas
  // vezes pelo mesmo motivo (54 min). Vale também para a entrega que vai ao fechamento (sem QA): o review final e o merge também
  // acontecem sobre o que está no ar. Só vale onde a atividade já publicou; sem publicação a regra é inerte.
  const vaiAoFechamento = ctx.atividades.entregaVaiAoFechamento()
  // 15/11 (ambiente por atividade, etapa 3a): o código de repositório coberto é provado no ambiente da atividade, não numa publicação —
  // a regra do que está no ar só vigia o legado (teste05), que numa atividade mista é publicado primeiro.
  const defasagem = publicacaoDefasada({
    entradasDoIndice: ctx.entradasDoIndice?.(a.slug) ?? [],
    fases: fasesForaDoAmbiente(a.fases, ctx.coberturaDoAmbiente?.()),
    slug: a.slug,
    para: vaiAoFechamento ? 'fechamento' : 'qa',
    pendencias: a.pendencias ?? [],
    ambientesDosRepositorios: ctx.ambientesDosRepositorios?.() ?? {}
  })
  if (defasagem.defasada) return recusa(defasagem.mensagem)
  // 04/11 (item 4): a QA provou duas rodadas contra o opcache, e as fases 14 e 15 procuraram defeito que não existia.
  const reloads = Object.entries(a.reloadsPendentes ?? {})
  if (reloads.length) {
    return recusa(`falta o reload do servidor depois da publicação: ${reloads.map(([amb, cmd]) => `"${amb}" (\`${cmd}\`)`).join(', ')}. Peça ao Jean por executar_no_ambiente, meça com uma conferência funcional que o servidor serve o código novo, e entregue depois. A QA não prova código velho.`)
  }
  // 16/11 (rodada 9, item 4): com o review ainda à frente, a recusa certa é a dele. O `reviewAntesDaEntrega` NÃO deu falso na rodada 9: a chamada levou `fumaca`, que
  // deixa passar a recusa barata do review (a fumaça roda para ficar gravada), e a árvore sem commit recusou ANTES de `entregarParaQa` chegar ao review: o techlead
  // commitou (15 s na Api, 148 s no Web) para só então ouvir "o review vem antes". O commit é do que vem DEPOIS do review.
  const reviewPendente = !vaiAoFechamento && (ctx.atividades.reviewPendenteNaEntrega?.() ?? false)
  const foraDoCommit = defasagem.ultimaPublicacao && !reviewPendente ? (ctx.arvoresForaDoCommit?.(a) ?? null) : null
  if (foraDoCommit) return recusa(foraDoCommit)
  // 15/11 (etapa 3a): nos repositórios cobertos a QA prova SEMPRE no ambiente da atividade. Sem publicação a exigir, a entrega que vai à QA exige o
  // ambiente de pé (a plataforma o reinicia no código final depois da entrega e grava a foto), e a fumaça roda nele.
  // 14/11: a fumaça — obrigatória quando a bola vai à QA e a QA prova num ambiente (o publicado do legado, ou o da atividade nos cobertos).
  const itens = args.fumaca ?? []
  let linhasDaFumaca: string[] = []
  // 16/11 (rodada 6, item 1): a fumaça gravada da MESMA árvore vale (o techlead a fez antes do review, ou a sessão nova não sabia dela).
  // Com o review ainda à frente a recusa certa é a dele (atividades.ts), não "falta a fumaça".
  const reviewPrimeiro = !vaiAoFechamento && (ctx.atividades.reviewPendenteNaEntrega?.() ?? false)
  let herdada: { em: string } | null = null
  let avisoDaGravada = ''
  if (!vaiAoFechamento && a.qa?.exigida && !itens.length && !reviewPrimeiro) {
    const h = fumacaQueVale(ctx, a)
    if (h.vale && h.gravada) {
      linhasDaFumaca = h.gravada.linhas
      herdada = h.gravada
    } else if (h.gravada) avisoDaGravada = ` A fumaça gravada às ${horaLocal(h.gravada.em)} é de uma árvore que mudou depois (fase de correção), e não vale mais.`
  }
  // 16/11 (rodada 8, item 1): saber que a fumaça falta não depende do ambiente de pé (a assinatura da árvore é local): a recusa sai ANTES da espera
  // dele (a chamada esperou 25 s para recusar). A URL vem do registro do ambiente; sem registro a recusa diz como subir.
  if (!vaiAoFechamento && a.qa?.exigida && !itens.length && !herdada && !reviewPrimeiro && ctx.entregaTocaAmbiente?.(a)) {
    const url = lerRegistroDoAmbiente(a.pasta)?.url
    return recusa(
      `falta a fumaça: a QA vai provar no ambiente da atividade${url ? ` (${url})` : ''}, e antes de passar a bola a plataforma confere que ele serve o código novo e que a massa existe. ` +
        'Chame entregar_para_qa com "fumaca": de 1 a 4 chamadas com a URL COMPLETA do ambiente (comece por ela) — o GET da rota nova ou mudada com a massa dos critérios (esperar.contem: o campo ou o dado novo); no Web, o GET da página com esperar.contem = um texto novo da tela; login antes, se a rota pede (POST com credencial e guardar_como). ' +
        'O ambiente é o da atividade, não a homologação.' +
        avisoDaGravada
    )
  }
  const doAmbiente = !vaiAoFechamento && ctx.situacaoDoAmbiente ? await ctx.situacaoDoAmbiente(a) : ({ coberta: false } as const)
  if (doAmbiente.coberta && !doAmbiente.dePe) return recusa(doAmbiente.motivo)
  if (!vaiAoFechamento && a.qa?.exigida && doAmbiente.coberta && doAmbiente.dePe && !itens.length && !herdada && !reviewPrimeiro) {
    return recusa(
      `falta a fumaça: a QA vai provar no ambiente da atividade (${doAmbiente.url}), e antes de passar a bola a plataforma confere que ele serve o código novo e que a massa existe. ` +
        'Chame entregar_para_qa com "fumaca": de 1 a 4 chamadas com a URL COMPLETA do ambiente (comece por ela) — o GET da rota nova ou mudada com a massa dos critérios (esperar.contem: o campo ou o dado novo); no Web, o GET da página com esperar.contem = um texto novo da tela; login antes, se a rota pede (POST com credencial e guardar_como). ' +
        'O ambiente é o da atividade, não a homologação.' +
        avisoDaGravada
    )
  }
  if (!vaiAoFechamento && a.qa?.exigida && defasagem.ultimaPublicacao && !itens.length && !herdada && !reviewPrimeiro) {
    return recusa(
      `falta a fumaça: a QA vai provar em "${defasagem.ultimaPublicacao.ambiente}", e antes de passar a bola a plataforma confere que o ambiente serve o código novo e que a massa existe. ` +
        'Chame entregar_para_qa com "fumaca": de 1 a 4 chamadas — o GET da rota nova ou mudada com a massa dos critérios (esperar.contem: o campo ou o dado novo); no Web, o GET da página publicada com esperar.contem = o nome do bundle do build; login antes, se a rota pede (POST com credencial e guardar_como). ' +
        'Na semana de 09/11, 6 rodadas reprovaram com 500, 503 ou bundle velho no ar.' +
        avisoDaGravada
    )
  }
  if (!vaiAoFechamento && itens.length) {
    if (!deps.chamar) return recusa('a fumaça não tem como rodar nesta ponte (sem chamar_api): entregue sem "fumaca" e diga isso no relato.')
    // Beco 6: os textos que podem declarar o status que a rota deve devolver (critério, como provar das fases).
    const textosDaAtividade = [...(a.criterios ?? []).map((c) => c.texto), ...a.fases.map((f) => f.comoProvar ?? '')].filter(Boolean)
    const f = await rodarFumaca(itens, deps.chamar, textosDaAtividade)
    linhasDaFumaca = f.linhas
    // Grava só a fumaça que passou, com a assinatura da árvore de agora: se o review recusar em seguida, ela não se perde.
    const assinatura = f.ok ? (ctx.assinaturaDaArvore?.(a) ?? null) : null
    if (assinatura) gravarFumacaDaEntrega(a.pasta, { arvore: assinatura, em: new Date().toISOString(), linhas: f.linhas })
    if (!f.ok) {
      return recusa(
        `a fumaça falhou, e a bola NÃO passou à QA:\n${f.linhas.map((l) => `- ${l}`).join('\n')}\n\n` +
          'Resolva o que a linha mostra antes de entregar: 5xx ou 404 é ambiente (publicação, reload, rota em cache) ou código (a fase que mexeu na rota); o texto ausente é massa (o registro que a QA vai usar) ou o build velho no ar. Depois chame entregar_para_qa de novo.'
      )
    }
  }
  const r = ctx.atividades.entregarParaQa(linhasDaFumaca.length ? { fumaca: linhasDaFumaca } : {})
  if (!r.ok) {
    // A fumaça que acabou de passar fica dita na recusa do review: o próximo passo é entregar_para_revisao, sem refazê-la.
    const gravou = reviewPrimeiro && itens.length > 0 && !!ctx.assinaturaDaArvore?.(a)
    return recusa(gravou ? `${r.mensagem}\n\nA fumaça passou e ficou gravada: ela vale enquanto a árvore não mudar, então depois do review entregar_para_qa vai sem "fumaca".` : r.mensagem)
  }
  // A lista entra na abertura da QA (blocoDosDadosCriados); a entrega que não vai à QA não a carrega.
  if (r.destino === 'qa' && (args.massa?.length || args.massa_impossivel)) {
    gravarMassaDoTechlead(a.pasta, {
      rodada: a.qa?.rodada ?? 0,
      em: new Date().toISOString(),
      massa: (args.massa ?? []).map((m) => ({ criterios: m.criterios.map((c) => c.trim().toUpperCase()), o_que: m.o_que.trim(), id: String(m.id).trim(), onde: m.onde.trim() })),
      ...(args.massa_impossivel ? { impossivel: { criterios: args.massa_impossivel.criterios.map((c) => c.trim().toUpperCase()), motivo: args.massa_impossivel.motivo.trim() } } : {})
    })
  }
  return sucesso(
    `${r.mensagem}${linhasDaFumaca.length ? `\n\nFumaça ${herdada ? `de ${horaLocal(herdada.em)} (a árvore não mudou)` : 'ok'}:\n${linhasDaFumaca.map((l) => `- ${l}`).join('\n')}` : ''}\n\nA bola passou: a sessão agora é de outro papel — não rode mais nada por aqui.`
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// classificar_reprovacao — 14/11 (ponto 1 da avaliação da semana)
// ---------------------------------------------------------------------------------------------------------------------

export const ESQUEMA_CLASSIFICAR_REPROVACAO = {
  criterios: z
    .array(
      z.object({
        id: z.string().describe('O critério que falhou (Cn), como está no qa.json.'),
        causa: z
          .enum(['codigo', 'ambiente', 'massa', 'criterio', 'prova'])
          .describe(
            'codigo: o defeito está no código da atividade (abre fase de correção) · ambiente: o servidor não serve o código novo ou está quebrado (publicação, reload, cache, VPN) · massa: o dado que a QA usou não existe ou não serve · criterio: o roteiro da QA ou o texto do critério está errado (contradiz a SPEC ou a decisão do Jean) · prova: a QA errou ou a ferramenta não alcançou (dica, hover, iframe)'
          ),
        evidencia: z.string().describe('O que você VIU e decide a causa: arquivo:linha, a resposta do ambiente, o SELECT, a prova da QA (30 a 1200 caracteres).'),
        repositorio: z.string().optional().describe('Só em "codigo", quando nenhuma fase de código atende o critério: o repositório do defeito.'),
        mesma_causa_que: z.string().optional().describe('Só em "codigo": o OUTRO critério desta chamada que tem a mesma causa (ex. "C2"). A plataforma abre UMA fase para os dois (atende C2 e este), em vez de uma fase por critério.')
      })
    )
    .min(1)
    .describe('Um item por critério que falhou na rodada.')
}

export function classificarReprovacao(
  ctx: ContextoDeAgentes,
  args: { criterios: Array<{ id: string; causa: string; evidencia: string; repositorio?: string; mesma_causa_que?: string }> }
): Resposta {
  const r = ctx.atividades.classificarReprovacao(args.criterios)
  if (!r.ok) return recusa(r.mensagem)
  const deCriterio = r.porCausa?.criterio ?? []
  if (!deCriterio.length) return sucesso(r.mensagem)
  // O critério ou o roteiro errado é decisão da Arquiteta com o Jean: a triagem abre aqui, com a evidência — o techlead não reescreve a SPEC.
  const evidencias = args.criterios
    .filter((c) => c.causa === 'criterio')
    .map((c) => `${c.id}: ${c.evidencia.trim()}`)
    .join(' | ')
  const motivo = `A QA reprovou ${deCriterio.join(', ')} e a causa é o critério ou o roteiro, não o código: ${evidencias}`.slice(0, 590)
  // 21/12: os Cn vão na triagem, para a resposta "pendência" saber de que falha se trata (falha conhecida) sem adivinhar pelo texto.
  const t = pedirTriagem(ctx, { motivo, bloqueia: true, criterios: deCriterio })
  return t.ok
    ? sucesso(`${r.mensagem}\n\n${t.texto}`)
    : sucesso(`${r.mensagem}\n\n⚠ A triagem do critério não abriu (${t.texto}). Peça com pedir_triagem: a Arquiteta decide com o Jean se o critério muda (responder_triagem reescreve o texto no spec.json).`)
}

// ---------------------------------------------------------------------------------------------------------------------
// entregar_para_revisao — FLUXO-V3 (30/10): o review do código ANTES da publicação
// ---------------------------------------------------------------------------------------------------------------------

export function entregarParaRevisao(ctx: ContextoDeAgentes): Resposta {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa')
  const aberta = triagemAberta(a.pasta)
  if (aberta) return recusa(`há uma triagem aberta (${aberta.id}) — a Arquiteta ainda não respondeu; entregar agora passaria por cima da decisão dela.`)
  const r = ctx.atividades.entregarParaRevisao()
  if (!r.ok) return recusa(r.mensagem)
  return sucesso(`${r.mensagem}\n\nA bola passou: a sessão agora é de outro papel — não rode mais nada por aqui.`)
}

// ---------------------------------------------------------------------------------------------------------------------
// decidir_teste — a regra do teste (decisão do Jean, 28/10, depois da rodada 0 da REIN)
//
// O fato: o dev da fase 3 rodou `php artisan test --filter=Os` (673 testes, no docker) várias vezes em 106 chamadas — 20 min,
// US$ 5,29 — porque o `teste` do plano era o filtro largo e o dev o seguia; e o revisor achou um `[bloqueia]` por dado real do
// teste05 num teste versionado que ninguém tinha decidido escrever. A regra: o TECHLEAD decide arquivo, caso e situação, confere a
// redundância contra os testes da área ANTES de o dev escrever, e o dev escreve só aquele caso e roda só aquele arquivo. A
// Arquiteta é dona do `mapaDeTestes` (a revisão das suítes é atividade à parte); aqui ele é lido, não escrito.
// ---------------------------------------------------------------------------------------------------------------------

// 17/11 (atividade real da REIN, fase 1): a fase cuja entrega SÃO testes (um helper em tests/Apoio/ e a troca de um par de campos em 35 arquivos de teste;
// a prova é a suíte inteira verde) não cabia em nenhuma situação: "sem-teste" não aceita arquivo de teste, "novo"/"estendido" pedem um caso a escrever e o
// arquivo do plano, e "ja-coberto" um caso existente. Foram 4 recusas em 12 s e a saída foi declarar "ja-coberto" com um caso qualquer, sem relação com a
// fase — e o `julgar_fase` recusou depois, por "arquivo de teste além do decidido" (a fase mexe em vários de propósito). `migra-testes` é essa fase:
// não há caso novo; a decisão diz o comando que prova (a suíte ou o filtro) e o porquê.
export const SITUACOES_DO_TESTE = ['novo', 'estendido', 'ja-coberto', 'sem-suite', 'sem-teste', 'migra-testes'] as const

/**
 * PENDENCIAS-V3 1.26 (BA, prova da P2b, 29/10): as fases 1–3 não tinham teste a escrever (assinatura md5 da árvore, script
 * descartável em provas/, build do dist/) e a única saída do techlead foi `sem-suite` — afirmação sobre o REPOSITÓRIO, falsa
 * para a Ctrle7Api. Com ela o harness montou o corredor declarado sobre o arquivo errado (`php artisan test provas/api/assinatura.txt
 * --filter="grava commit, …"`, exit 2) quatro vezes, e o techlead julgou passou por cima. `sem-teste` é a fase que NÃO escreve
 * teste num repositório que até tem suíte: nenhum corredor roda; a prova é o `comoProvar`/o campo "teste" do plano e o relato
 * em provas/; o `comando`, se houver, é uma LEITURA (cat, grep, ls, md5sum, php -l) que o harness roda ao fim e anexa ao pacote.
 */
export function ehSituacaoSemCorredor(situacao: string | undefined): boolean {
  return situacao === 'sem-suite' || situacao === 'sem-teste'
}

/** O `comando` de uma fase `sem-teste`: uma leitura pela régua de sempre (`risco.ts`, classe livre) — `cat`, `grep`, `md5sum`, `php -l`, `git status`… */
export function ehComandoDeLeituraDaFase(comando: string): boolean {
  // 17/11 (noite, REIN, docs da Api por base): `git merge-base --is-ancestor 66b268f HEAD && echo DENTRO` foi recusado pelo `&&`. O
  // `&& echo PALAVRA` do fim só carimba a saída de uma leitura que responde pelo código de saída; o resto da regra segue igual.
  const c = comando.trim().replace(/\s*&&\s*echo\s+[\w.-]{1,40}\s*$/, '')
  if (!c || /[\n;]|&&|\|\||>/.test(c)) return false
  return classificar('Bash', { command: c }).classe === 'livre'
}

/**
 * Rodada 1 da REIN (28/10): o Ctrle (PHP legado, api/v1) não tem suíte nenhuma, e a regra do teste fez o techlead inventar um
 * "arquivo de teste" novo no legado só para passar. Num repositório SEM suíte a decisão é `sem-suite`: o arquivo é o de código
 * que a fase prova, não há caso a escrever, e o comando (opcional) é uma checagem só de leitura — `php -l` encadeado por `&&`.
 */
const COMANDO_SO_DE_SINTAXE = /^php -l \S+( && php -l \S+)*$/

/** BM: teto de casos extras numa decisão — fase com mais que isto é fase grande demais, e o corte é do plano. */
// 12/11 (7.7b da REIN): o plano pediu 11 casos e o techlead teve 6 recusas seguidas tentando caber em 8.
export const MAX_OUTROS_CASOS = 15

/** Os arquivos de teste de uma decisão: o principal e os dos outros casos, sem repetir, na ordem em que aparecem. */
export function arquivosDoTesteDecidido(decidido: Pick<TesteDecidido, 'arquivo' | 'outros'>): string[] {
  // 17/11: os arquivos que o plano citou como alternativa de um caso (`ou`) também são da decisão: o comando os roda e o dev pode escrever neles.
  const todos = [decidido.arquivo, ...(decidido.outros ?? []).flatMap((o) => [o.arquivo, ...(o.ou ?? [])])].map((a) => a.trim().replace(/\\/g, '/'))
  return [...new Set(todos.filter(Boolean))]
}

/**
 * 09/11 (atividade do preview ctrle): o texto mandava o techlead ler `fases/fase-N.diff` "com Read", mas a sessão dos papéis
 * nasce com `tools: []` — ninguém tem Read. Ele gastou as observações e pediu triagem duas vezes só para a Arquiteta ler o
 * diff por ele. Esta ferramenta devolve o diff DESTA fase (`fase-N.delta.diff`; o `fase-N.diff` é o acumulado) em pedaços.
 */
export const TETO_DO_PEDACO_DO_DIFF = 24_000

export const ESQUEMA_LER_DIFF_DA_FASE = {
  numero: z.number().int().min(1).describe('Número da fase cujo diff você lê (a que executar_fase acabou de rodar).'),
  de: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe(`A partir de qual caractere (0 = o começo). A resposta diz onde continuar quando o diff passa de ${TETO_DO_PEDACO_DO_DIFF} caracteres.`)
}

/** O pedaço do diff da fase, com a indicação de onde continuar. Sem o arquivo do delta (pacote antigo), o acumulado, avisado. */
export function lerDiffDaFase(pastaAtividade: string, args: { numero: number; de?: number }): { ok: boolean; texto: string } {
  const delta = join(pastaAtividade, 'fases', `fase-${args.numero}.delta.diff`)
  const acumulado = join(pastaAtividade, 'fases', `fase-${args.numero}.diff`)
  const arquivo = existsSync(delta) ? delta : existsSync(acumulado) ? acumulado : null
  if (!arquivo) return { ok: false, texto: `não há diff gravado da fase ${args.numero} (fases/fase-${args.numero}.delta.diff): ela rodou por executar_fase? O pacote grava o diff ao fim de cada fase.` }
  const tudo = readFileSync(arquivo, 'utf8')
  if (!tudo.trim()) return { ok: true, texto: `A fase ${args.numero} não mudou nenhum arquivo (diff vazio).` }
  const de = Math.min(args.de ?? 0, tudo.length)
  const ate = Math.min(de + TETO_DO_PEDACO_DO_DIFF, tudo.length)
  const aviso = arquivo === acumulado ? ' (pacote antigo: é o diff ACUMULADO da atividade, não só o desta fase)' : ''
  const resto = ate < tudo.length ? `\n\n(continua: chame ler_diff_da_fase com numero ${args.numero} e de ${ate}; faltam ${tudo.length - ate} caracteres)` : '\n\n(fim do diff)'
  return { ok: true, texto: `Diff da fase ${args.numero}${aviso}, caracteres ${de}–${ate} de ${tudo.length}:\n\`\`\`diff\n${tudo.slice(de, ate).replace(/```/g, "'''")}\n\`\`\`${resto}` }
}

/**
 * 15/11 (avaliação de 14/11, 4.1): os arquivos de TESTE que o campo `teste` do plano cita (caminho ou só o nome do arquivo), na ordem, sem
 * repetir. Vazio quando o plano não cita nenhum — aí a decisão é livre. Só o campo `teste`: a instrução cita arquivo de teste como molde.
 */
export function arquivosDeTesteDoPlano(teste: string | undefined): string[] {
  const achados: string[] = []
  for (const m of (teste ?? '').matchAll(new RegExp(ARQUIVO_DE_CODIGO_NO_TEXTO, 'gi'))) {
    // 17/11 (REIN, Web por base): "Entrar.test.ts/useEntrar.test.ts" são DOIS arquivos colados por barra, não uma pasta; lido como um caminho só,
    // nenhum dos dois "estava no plano" e a decisão pedia `fora_do_plano` sem motivo.
    for (const parte of m[0].replace(/\\/g, '/').split(ENTRE_ARQUIVOS_COLADOS)) {
      const arquivo = parte.replace(/^\.\//, '')
      if (ehArquivoDeTeste(arquivo) && !achados.some((x) => caminhoNormal(x) === caminhoNormal(arquivo))) achados.push(arquivo)
    }
  }
  return achados
}
const EXTENSAO_DE_CODIGO = '(?:php|tsx?|jsx?|mjs|cjs|py|go|rs|rb|cs)'
const ARQUIVO_DE_CODIGO_NO_TEXTO = `[\\w@.\\-/\\\\]+\\.${EXTENSAO_DE_CODIGO}\\b`
const ENTRE_ARQUIVOS_COLADOS = new RegExp(`(?<=\\.${EXTENSAO_DE_CODIGO})/`, 'i')

/** O arquivo decidido é um dos do plano? Igual, ou um é o fim do caminho do outro (o plano cita só o nome do arquivo). */
export function arquivoEstaNoPlano(arquivo: string, doPlano: readonly string[]): boolean {
  const a = caminhoNormal(arquivo)
  return doPlano.some((p) => {
    const q = caminhoNormal(p)
    return a === q || a.endsWith(`/${q}`) || q.endsWith(`/${a}`)
  })
}

/**
 * 15/11 (avaliação de 14/11, 4.1): a decisão de teste que o plano da fase já traz (arquivo e casos), pronta para copiar — o que a recusa de
 * `executar_fase` sem `decidir_teste` mostra. `''` quando o plano não cita arquivo de teste nem casos. O nome dos casos é o texto do plano:
 * o techlead o ajusta ao nome real (método PHP, `it('…')`).
 */
export function sugestaoDeDecisaoDoPlano(fase: Pick<Fase, 'numero' | 'teste'>, pastaDaFase: string | null): string {
  const arquivos = arquivosDeTesteDoPlano(fase.teste)
  const casos = casosPedidosNoPlano(fase.teste).map((c) => c.replace(/\s+/g, ' ').slice(0, 120))
  if (!arquivos.length && !casos.length) return ''
  const arquivo = arquivos[0] ?? '<arquivo de teste>'
  const decisao: Record<string, unknown> = {
    numero: fase.numero,
    arquivo,
    caso: casos[0] ?? '<nome do caso>',
    situacao: pastaDaFase && arquivos[0] && existsSync(join(pastaDaFase, arquivos[0])) ? 'estendido' : 'novo',
    redundancia: '<o teste existente mais próximo que você conferiu e o que este caso prova a mais>',
    ...(casos.length > 1 ? { outros_casos: casos.slice(1, 1 + MAX_OUTROS_CASOS).map((caso) => ({ caso })) } : {})
  }
  return (
    `O plano da fase ${fase.numero} já diz o arquivo e os casos; copie esta decisão, ajuste o nome dos casos ao do arquivo e preencha a redundancia` +
    `${arquivos.length > 1 ? ` (o plano cita mais de um arquivo: ${arquivos.map((a) => `\`${a}\``).join(', ')}; um caso noutro arquivo vai em outros_casos com o seu "arquivo")` : ''}:\n` +
    `decidir_teste ${JSON.stringify(decisao)}`
  )
}

export const ESQUEMA_DECIDIR_TESTE = {
  numero: z.number().int().min(1).describe('Número da fase cujo teste você decide (pendente; antes de executar_fase).'),
  arquivo: z
    .string()
    .describe('O arquivo de teste, relativo ao repositório da fase: `tests/Feature/OsPendenciaTest.php`, `src/os.test.ts`. Novo ou existente, conforme `situacao`.'),
  caso: z.string().describe('O nome do caso: `test_pendencia_no_cabecalho`, `"mostra a pendência no cabeçalho"`. Um só.'),
  situacao: z
    .enum(SITUACOES_DO_TESTE)
    .describe('novo (arquivo novo) | estendido (caso novo num arquivo que já existe) | ja-coberto (um caso que JÁ existe prova a fase: o dev não escreve teste, só roda aquele) | sem-suite (o repositório NÃO tem suíte de testes — PHP legado sem framework: `arquivo` é o arquivo de CÓDIGO que a fase prova, `caso` é o que o dev confere à mão ou por script descartável em provas/, e `comando`, se houver, é só `php -l <arquivo>` encadeado por &&; NUNCA invente um arquivo de teste num repositório sem suíte; recusado quando o ambientes.json declara comandos de teste) | sem-teste (a FASE não tem teste a escrever num repositório que tem suíte — medição da árvore, script descartável em provas/, build: `arquivo` é o que a fase produz ou prova, `caso` é o que se confere, nenhum corredor roda ao fim, e `comando`, se houver, é uma LEITURA — cat, grep, ls, md5sum, php -l — que o harness roda e anexa) | migra-testes (a ENTREGA da fase são testes — migrar testes antigos, criar helper de teste —, sem caso novo a escrever: `arquivo` é o apoio principal que a fase cria ou, sem apoio, o arquivo migrado mais central; `caso` diz o que a suíte passa a provar; `comando` É OBRIGATÓRIO e é o que prova, a suíte inteira ou um filtro; não vale a exigência de arquivo do plano nem de caso existente, e o julgar_fase não recusa por teste além do decidido).'),
  redundancia: z
    .string()
    .describe(
      `Até ${TETOS_DOS_AGENTES.redundanciaDoTeste} caracteres: por que este caso não repete um teste que já existe na área — cite o arquivo e o caso que você conferiu (a recusa de executar_fase os lista).`
    ),
  comando: z
    .string()
    .optional()
    .describe('Opcional: o comando exato de teste, quando o que a ferramenta monta (corredor + arquivo + caso) não serve. Precisa ser um comando de teste aceito pelo repositório (corredor comum ou declarado no ambientes.json). Em sem-teste: um comando de LEITURA (cat, grep, ls, md5sum, php -l) que o harness roda ao fim e anexa.'),
  outros_casos: z
    .array(
      z.object({
        arquivo: z.string().optional(),
        caso: z.string(),
        em_caso_existente: z
          .string()
          .optional()
          .describe('O caso é uma ASSERÇÃO a mais num teste que já existe (ex.: uma chave a mais numa lista), não um caso novo: o arquivo desse teste. A conferência passa a ser "o arquivo aparece no diff com linha mudada", não "o nome do caso aparece".')
      })
    )
    .max(MAX_OUTROS_CASOS)
    .optional()
    .describe(
      `Opcional, só em novo/estendido: os OUTROS casos que a mesma fase pede, quando a instrução manda escrever mais de um (até ${MAX_OUTROS_CASOS}). "arquivo" omitido = o mesmo de "arquivo". O dev recebe a lista inteira e o comando roda os arquivos inteiros, sem filtro de caso. Sem isto o dev lê "escreva SÓ este caso" e a fase de cinco casos volta incompleta (fases 2 e 8 da REIN, 30/10).`
    ),
  casos_fora: z
    .string()
    .optional()
    .describe(
      'Opcional: quando o campo "teste" do plano lista mais casos ("Casos: a; b; c") do que você decidiu (caso + outros_casos), os que faltam ENTRAM sozinhos em outros_casos (a resposta diz quantos foram herdados), cada um no arquivo em que o plano o põe ("Em api/http.test.ts: …"; sem arquivo no plano, no de "arquivo"); o que o plano lista depois de "Depois:" (lint, build, grep) é conferência e não entra; fase REABERTA não herda nada. Use este campo só para o que você TIRA, dizendo quais e por quê (já cobertos por outro teste, juntados num caso só). Se herdar passaria do teto de casos extras, a ferramenta recusa e pede este campo.'
    ),
  fora_do_plano: z
    .string()
    .optional()
    .describe(
      'Opcional: quando o campo "teste" do plano cita os arquivos de teste e você decide OUTRO, diga por quê (o plano mandava X e Y mudou…). Sem isto a ferramenta recusa o arquivo que o plano não cita. O motivo vai ao diário e ao dev.'
    ),
  sem_prova_executada: z
    .string()
    .optional()
    .describe(
      'Opcional, só em sem-teste: quando a fase toca arquivo de configuração de servidor (.ddev/, *.conf de nginx/apache, docker-compose, Dockerfile, *.sh de servidor) e NÃO há como executar a validação nesta máquina, o porquê (ex.: a VPS não tem ddev nem nginx). Sem ele, o "comando" precisa EXECUTAR uma validação (nginx -t, docker compose config, sh -n, php -l). A declaração entra na lista de critérios sem prova executada, que o cartão de merge mostra ao Jean.'
    ),
  validacao_de_servidor: z
    .string()
    .optional()
    .describe(
      'Opcional, nas situações com teste (novo/estendido/ja-coberto/sem-suite): quando a fase toca arquivo de servidor, UM comando que EXECUTA a validação dele (nginx -t, docker compose config, sh -n, php -l). O dev o roda junto do teste; o harness não o roda. Alternativa: sem_prova_executada.'
    ),
  so_nomes: z
    .boolean()
    .optional()
    .describe(
      'true: corrige SÓ o nome dos casos já decididos (mesmo arquivo, mesma quantidade de casos, na mesma ordem) numa fase em curso ou em julgamento, sem reprovar a fase — o nome decidido não bate com o do arquivo (ex.: `test_foo` num arquivo Pest, que usa `it(\'foo\')`). Nada mais da decisão muda.'
    )
}

/**
 * Os casos que o campo "teste" do plano lista depois de "Casos:", separados por ";" até "Passou:" (o formato que o plano
 * escreve). Vazio quando o plano não lista casos. 09/11 (preview ctrle): o plano pediu 6 e 6 casos nas fases 1 e 2, o
 * techlead decidiu 1 em cada sem `outros_casos`, e o review final achou 10 dos 12 faltando.
 */
export function casosPedidosNoPlano(teste: string | undefined): string[] {
  return lerCasosDoPlano(teste).casos
}

/**
 * 17/11 (atividade "Suíte da Api verde" da REIN): o plano escreveu, depois de "Casos:", "…; os outros 22 testes seguem passando. git diff --stat mostra só
 * tests/Feature/X.php" e "a contagem de chamadas segue > 60. git diff --stat mostra só …". Isso é CONFERÊNCIA (a regressão é da suíte; `git diff --stat` é
 * verificação), não caso de teste: herdado para `outros_casos`, o julgar_fase o cobrava no diff e recusou as duas fases sem faltar teste nenhum. Aqui a
 * conferência sai da lista (inteira, ou o pedaço colado depois de um ponto no fim do caso) e fica à parte, para a resposta do decidir_teste dizer o
 * que cortou. Conservador de propósito: só frase que COMEÇA como conferência e não tem "→" (o caso de verdade tem entrada → saída); na dúvida é caso.
 */
// O sujeito tem de ser teste, caso ou suíte, e o `git diff`/`git status` tem de dizer "só": "os outros campos ficam inalterados", "nenhum outro arquivo é
// gravado na pasta" e "git status limpo depois do comando" são casos de teste de verdade (o que o código faz), e caso perdido é pior que conferência herdada.
const CONFERENCIA_DO_PLANO = [
  /^(?:os|as)\s+(?:outr[oa]s|demais)\s+(?:\d+\s+)?(?:testes|casos|su[ií]tes)\b[^.→]{0,60}?\b(?:seguem|continuam|permanecem|ficam)\s+(?:passando|verdes?)\b/i,
  /^a\s+su[ií]te\s+(?:inteira\s+|completa\s+|toda\s+)?(?:segue|continua|fica|permanece)\s+(?:passando|verde)\b/i,
  /^git\s+(?:diff|status)\b[^→]*\b(?:s[oó]|apenas|somente)(?=\s|$)/i,
  /^nenhum\s+outro\s+(?:arquivo|teste)\s+(?:muda|mudou|quebra|quebrou|[eé]\s+tocado|foi\s+tocado|aparece\s+no\s+diff|entra\s+no\s+diff)\b/i
]
export function ehConferenciaDoPlano(frase: string): boolean {
  const t = frase.trim()
  return !!t && !/→|->/.test(t) && CONFERENCIA_DO_PLANO.some((r) => r.test(t))
}

/** Um caso do campo `teste` do plano com o arquivo de teste em que o plano o põe (quando diz) e os outros arquivos que o mesmo cabeçalho cita. */
export type CasoDoPlano = { caso: string; arquivo?: string; ou?: string[] }

export function lerCasosDoPlano(teste: string | undefined): { casos: string[]; conferencias: string[]; comArquivo: CasoDoPlano[] } {
  const { itens, depois } = casosBrutosDoPlano(teste)
  const conferencias: string[] = []
  const comArquivo: CasoDoPlano[] = []
  for (const item of itens) {
    const bruto = item.caso
    if (ehConferenciaDoPlano(bruto)) {
      conferencias.push(bruto)
      continue
    }
    // A conferência grudada no fim do caso, depois de um ponto: o ponto seguido de espaço e de uma frase de conferência.
    let corte = -1
    for (const m of bruto.matchAll(/\.\s+/g)) {
      if (ehConferenciaDoPlano(bruto.slice(m.index! + m[0].length))) {
        corte = m.index!
        break
      }
    }
    if (corte > 3) {
      comArquivo.push({ ...item, caso: bruto.slice(0, corte).trim() })
      conferencias.push(bruto.slice(corte + 1).trim())
    } else comArquivo.push(item)
  }
  conferencias.push(...depois)
  return { casos: comArquivo.map((c) => c.caso), conferencias, comArquivo }
}

/** Os casos de UM trecho da lista (sem cabeçalho de arquivo no meio): por marcador "(a)"/"(1)", ou por ";" e itens de lista. */
function separarCasosDoTrecho(trecho: string): string[] {
  // 14/11 (ponto 2 da avaliação da semana): no CPF/CNPJ (fase 3) o plano listou 7 casos como "(a) … (b) … (g)" na mesma linha; a régua
  // via 3 (os pedaços entre ";"), o techlead decidiu 4 e o review final cobrou "4 de 7". Enumeração "(a)"/"(1)" é um caso por marcador.
  const marcadores = trecho.match(/(?:^|[\s;,:])\((?:[a-z]|\d{1,2})\)\s/gi) ?? []
  if (marcadores.length >= 2) {
    return trecho
      .split(/(?:^|[\s;,:])\((?:[a-z]|\d{1,2})\)\s+/i)
      .map((c) => c.trim().replace(/^[-•]\s+/, '').replace(/[.;,\s]+$/, ''))
      .filter((c) => c.length > 3)
  }
  const porPontoEVirgula = (texto: string): string[] =>
    texto
      .replace(/^\s*[-•]\s+/, '')
      .split(/;\s*\n|\n\s*[-•]\s+|;(?!\s*$)/)
      .map((c) => c.trim().replace(/[.;\s]+$/, ''))
      .filter((c) => c.length > 3)
  // 17/11 (REIN, Api guarda a resposta do Auth): o plano listou os casos em MARCADORES que abrem com o rótulo do critério ("- C1: …",
  // "- C2: … dá 200; assertSentCount(2)"), e o ";" de dentro de cada item separa subasserções do MESMO caso. Cortada também no ";", a
  // lista de 9 rendia 17 "casos", a herança passava do teto e o `decidir_teste` foi recusado nas duas fases. Quando metade ou mais dos
  // marcadores abre com rótulo, cada marcador é UM caso e o ";" fica no texto dele; a linha não recuada depois de um item ("Falhou: …")
  // encerra a lista. Marcador sem rótulo segue cortado no ";": no plano do CLI de tarefas (Laboratório, 16/11) cada trecho era um caso.
  const MARCADOR = /(?:^|\n)[ \t]*[-•][ \t]+/
  const ABRE_COM_ROTULO = /^(?:C\d+[a-z]?|caso\s+\d+)\s*:/i
  if ((trecho.match(new RegExp(MARCADOR.source, 'g')) ?? []).length >= 2) {
    const [antes, ...itens] = trecho.split(MARCADOR)
    if (itens.filter((item) => ABRE_COM_ROTULO.test(item.trim())).length * 2 >= itens.length) {
      return [
        ...porPontoEVirgula(antes ?? ''),
        ...itens.map((item) => item.split(/\n(?=\S)/)[0]!.replace(/\s+/g, ' ').trim().replace(/[.;\s]+$/, '')).filter((c) => c.length > 3)
      ]
    }
  }
  return porPontoEVirgula(trecho)
}

/** O fim do parêntese que abre em `abre` (profundidade contada), ou -1 sem fecho. */
function fimDoParentese(texto: string, abre: number): number {
  let fundo = 0
  for (let i = abre; i < texto.length; i++) {
    if (texto[i] === '(') fundo++
    else if (texto[i] === ')' && --fundo === 0) return i
  }
  return -1
}

/**
 * 17/11 (REIN, Web por base): o plano agrupa os casos POR ARQUIVO ("Casos em a.test.ts: x; y. Em api/http.test.ts: z. Em Entrar.test.ts/
 * useEntrar.test.ts: w") e fecha com as conferências ("Depois: `npm run lint:check && …` sem falha; `npm run build` e `grep …` sem saída").
 * A lista era cortada só em ";": o último caso de um arquivo saía colado no cabeçalho e no primeiro caso do seguinte, as conferências viravam
 * casos de teste e a herança do `decidir_teste` punha tudo no arquivo principal da decisão (duas dúvidas do dev, cinco recusas e fases fechadas
 * com conferência declarada como `casos_em_teste_existente`). Aqui:
 *  - "Depois:" em começo de frase, com comando entre crases adiante, encerra a lista: o que vem é conferência (`depois`);
 *  - cabeçalho de arquivo de teste em começo de frase ("Em X:", "No X:", "Casos em X:", "Teste novo X com os casos:") abre uma seção, e os
 *    casos dela levam o arquivo; "Casos em X (o que prova), Y (o que prova)" é um caso por arquivo, com o texto do parêntese;
 *  - mais de um arquivo no cabeçalho: o caso fica no primeiro e os outros vão em `ou`.
 * Sem cabeçalho nem "Depois:", a lista sai como sempre saiu.
 */
function casosBrutosDoPlano(teste: string | undefined): { itens: CasoDoPlano[]; depois: string[] } {
  const texto = teste ?? ''
  // 11/11 (7.4): o plano escreveu "Os casos novos em CadastroDoClientePelaApiV1Test (entrada → saída):" e "Os casos (entrada →
  // saída):", seguidos de uma lista com "-": o "casos:" colado não casava, a lista de 11 virou zero e a trava não viu nada.
  const m = /\bcasos\b[^:\n]{0,120}:\s*([\s\S]*?)(?:\bpassou\s*:|$)/i.exec(texto)
  if (!m) return { itens: [], depois: [] }
  let corpo = m[1]!
  // O arquivo do primeiro grupo está no cabeçalho da própria lista: a frase em que "casos" aparece, até os dois-pontos.
  const antes = texto.slice(0, m.index)
  const inicioDaFrase = Math.max(antes.lastIndexOf('. '), antes.lastIndexOf('; '), antes.lastIndexOf('\n')) + 1
  const arquivosDoInicio = arquivosDeTesteDoPlano(texto.slice(inicioDaFrase, m.index + m[0].indexOf(':')))
  const depois: string[] = []
  const fim = /(?:^|\.\s+|\n\s*)Depois\s*:\s*/.exec(corpo)
  if (fim && corpo.slice(fim.index).includes('`')) {
    depois.push(...corpo.slice(fim.index + fim[0].length).split(/;\s*/).map((c) => c.trim().replace(/[.;\s]+$/, '')).filter((c) => c.length > 3))
    corpo = corpo.slice(0, fim.index)
  }
  const itens: CasoDoPlano[] = []
  const acrescentar = (trecho: string, arquivos: readonly string[]): void => {
    for (const caso of separarCasosDoTrecho(trecho)) itens.push({ caso, ...(arquivos[0] ? { arquivo: arquivos[0] } : {}), ...(arquivos.length > 1 ? { ou: arquivos.slice(1) } : {}) })
  }
  const UM_ARQUIVO = `${ARQUIVO_DE_CODIGO_NO_TEXTO}`
  const abreSecao = new RegExp(`(?:^|[.;]\\s+|\\n\\s*(?:[-•]\\s+)?)((?:(?:os\\s+)?casos?(?:\\s+novos?)?\\s+(?:em|de|no|na)|em|no|na|teste\\s+novo(?:\\s+em)?)\\s+)(?=${UM_ARQUIVO})`, 'gi')
  const comDoisPontos = new RegExp(`^(${UM_ARQUIVO}(?:\\s*(?:,|\\be\\b|\\bou\\b)\\s*${UM_ARQUIVO})*)\\s*(?:com\\s+os\\s+casos\\s*)?:\\s*`, 'i')
  const comParentese = new RegExp(`^\\s*(?:[,;]\\s*|\\be\\s+)?(${UM_ARQUIVO})\\s*\\(`, 'i')
  let arquivosAtuais: readonly string[] = arquivosDoInicio
  let de = 0
  for (const s of corpo.matchAll(abreSecao)) {
    const aposAPalavra = s.index! + s[0].length
    if (aposAPalavra < de) continue
    const resto = corpo.slice(aposAPalavra)
    const a = comDoisPontos.exec(resto)
    const arquivosDoCabecalho = a ? arquivosDeTesteDoPlano(a[1]!) : []
    if (a && arquivosDoCabecalho.length) {
      acrescentar(corpo.slice(de, s.index!), arquivosAtuais)
      arquivosAtuais = arquivosDoCabecalho
      de = aposAPalavra + a[0].length
      continue
    }
    // "Casos em X (o que prova), Y (o que prova)": um caso por arquivo.
    const pares: CasoDoPlano[] = []
    let p = aposAPalavra
    for (;;) {
      const par = comParentese.exec(corpo.slice(p))
      if (!par) break
      const abre = p + par[0].length - 1
      const fecha = fimDoParentese(corpo, abre)
      const arquivo = arquivosDeTesteDoPlano(par[1]!)[0]
      if (fecha < 0 || !arquivo) break
      const caso = corpo.slice(abre + 1, fecha).trim()
      if (caso.length > 3) pares.push({ caso, arquivo })
      p = fecha + 1
    }
    if (!pares.length) continue
    acrescentar(corpo.slice(de, s.index!), arquivosAtuais)
    itens.push(...pares)
    // O que vier depois dos pares, até o próximo cabeçalho, o plano não disse onde mora: fica sem arquivo.
    arquivosAtuais = []
    de = p
  }
  acrescentar(corpo.slice(de), arquivosAtuais)
  return { itens, depois }
}

const SEM_ACENTO = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
// Palavras que não distinguem um caso do outro. "sem" e "não" ficam: negação muda o que o caso prova.
const PALAVRAS_VAZIAS_DO_CASO = new Set(['de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas', 'com', 'para', 'por', 'ao', 'um', 'uma', 'os', 'as', 'que', 'se', 'ou', 'the', 'and'])
const palavrasDoCaso = (norm: string): Set<string> => new Set(norm.split(' ').filter((w) => w.length >= 3 && !PALAVRAS_VAZIAS_DO_CASO.has(w)))
/** Os trechos entre crases do caso, normalizados; só os de 2 palavras ou mais (um `nova` solto não identifica caso nenhum). */
const trechosDeCodigoDoCaso = (texto: string): string[] => [...texto.matchAll(/`([^`]{3,})`/g)].map((m) => SEM_ACENTO(m[1]!)).filter((t) => t.split(' ').length >= 2)
/**
 * O texto de um item de `outros_casos` qualquer que seja o formato que chegou: o esquema pede `{ caso }`, mas um item em texto simples (ou com o
 * texto num campo de nome parecido) também é lido, em vez de virar "caso vazio" e fazer o plano inteiro parecer faltando.
 */
export function textoDoOutroCaso(o: unknown): string {
  if (typeof o === 'string') return o
  if (o && typeof o === 'object') {
    const r = o as Record<string, unknown>
    for (const k of ['caso', 'nome', 'descricao', 'texto']) if (typeof r[k] === 'string' && (r[k] as string).trim()) return r[k] as string
  }
  return ''
}
const contemPorPalavras =(todo: string, trecho: string): boolean => ` ${todo} `.includes(` ${trecho} `)

/**
 * 17/11 (atividade real do Laboratório, fase 1): o plano listou 13 casos longos ("`listar --arquivo A` → stdout contém "x"") e o techlead decidiu 12
 * em frases curtas ("listar --arquivo A mostra x"). O formato dos `outros_casos` NÃO era o problema (chegaram como `{ caso }` e o código já lia
 * `o.caso`): a comparação exigia que um texto CONTIVESSE o outro, e a descrição do plano (com a saída esperada) nunca contém a paráfrase. Só 1 dos 13
 * foi reconhecido, os 12 "faltantes" somados aos 11 trazidos passaram do teto de 15 e a decisão foi recusada sem um caso realmente faltando.
 *
 * Pontua a coincidência de um caso do plano com um decidido (0 = não coincide), em três graus:
 *  - texto normalizado igual, ou um contém o outro (como antes; mínimo de 4 caracteres);
 *  - trecho entre crases (2+ palavras) de um aparece, por palavras inteiras, no texto do outro: o plano costuma marcar o comando em crases e o
 *    techlead o repete sem elas;
 *  - sobreposição de palavras significativas (sem as vazias) de pelo menos 60% do MENOR dos dois conjuntos e 3 palavras em comum. 60% e não mais:
 *    a paráfrase troca "erro de gravação" por "não consigo gravar"; e não menos: dois casos de recusa ("pasta inexistente", "pasta sem permissão")
 *    compartilham "não consigo gravar" e ficam abaixo disso por causa da palavra que os distingue.
 */
export function pontuarCoincidenciaDeCaso(doPlano: string, decidido: string): number {
  const p = SEM_ACENTO(doPlano)
  const d = SEM_ACENTO(decidido)
  if (!p || !d) return 0
  if (p === d) return 1000
  if ((d.length >= 4 && p.includes(d)) || (p.length >= 4 && d.includes(p))) return 500 + Math.min(p.length, d.length)
  const trechos = [...trechosDeCodigoDoCaso(doPlano).filter((t) => contemPorPalavras(d, t)), ...trechosDeCodigoDoCaso(decidido).filter((t) => contemPorPalavras(p, t))]
  if (trechos.length) return 100 + Math.max(...trechos.map((t) => t.split(' ').length))
  const a = palavrasDoCaso(p)
  const b = palavrasDoCaso(d)
  const comuns = [...a].filter((w) => b.has(w)).length
  const menor = Math.min(a.size, b.size)
  return menor > 0 && comuns >= 3 && comuns / menor >= 0.6 ? comuns / menor : 0
}

/**
 * 17/11 (REIN, Web por base): o arquivo em que entra um caso HERDADO do plano. `doPlano` é o que o plano diz (arquivo do cabeçalho e os outros que
 * ele cita junto); o plano costuma citar só o nome ("api/http.test.ts"), então o lugar é, nesta ordem: o arquivo que a decisão JÁ traz com esse
 * nome (o principal ou um de `outros_casos`: o caminho que o techlead escreveu é o que vale); o único arquivo do repositório que termina nesse
 * nome (`achar`). Sem nenhum dos dois, o caso fica no principal e `naoAchado` diz o nome que o plano citou. Os demais arquivos resolvidos vão em `ou`.
 */
export function arquivoDoCasoHerdado(
  doPlano: Pick<CasoDoPlano, 'arquivo' | 'ou'> | undefined,
  principal: string,
  declarados: readonly string[],
  achar: (nome: string) => string[]
): { arquivo: string; ou: string[]; naoAchado?: string } {
  const citados = [doPlano?.arquivo, ...(doPlano?.ou ?? [])].filter((x): x is string => !!x)
  if (!citados.length) return { arquivo: principal, ou: [] }
  const resolver = (nome: string): string | null => {
    const naDecisao = [principal, ...declarados].find((d) => arquivoEstaNoPlano(d, [nome]))
    if (naDecisao) return naDecisao
    const noRepositorio = achar(nome)
    return noRepositorio.length === 1 ? noRepositorio[0]! : null
  }
  const resolvidos = [...new Set(citados.map(resolver).filter((x): x is string => !!x))]
  if (!resolvidos.length) return { arquivo: principal, ou: [], naoAchado: citados[0]! }
  return { arquivo: resolvidos[0]!, ou: resolvidos.slice(1) }
}

/** `Repo/src/x.test.ts` numa fase do repositório `Repo` vira `src/x.test.ts`; fica como veio quando a fase não tem repositório ou quando existe a pasta `Repo/` dentro dele. */
export function semPrefixoDoRepositorio(caminho: string, repositorio: string | undefined, pastaDoRepositorio: string | null): string {
  const nome = (repositorio ?? '').trim()
  if (!nome || !caminho.toLowerCase().startsWith(`${nome.toLowerCase()}/`)) return caminho
  if (pastaDoRepositorio && existsSync(join(pastaDoRepositorio, nome))) return caminho
  return caminho.slice(nome.length + 1)
}

/** Os arquivos do repositório (rastreados ou novos, fora os ignorados) cujo caminho é `nome` ou termina em `/nome`. Sem git, ou com erro: nenhum. */
export function arquivosDoRepositorioComNome(pasta: string, nome: string): string[] {
  const alvo = caminhoNormal(nome)
  const base = alvo.split('/').pop() ?? ''
  if (!base || /[*?[\]]/.test(base)) return []
  try {
    return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', `*${nome.replace(/\\/g, '/').split('/').pop()}`], { cwd: pasta, encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => {
        const c = caminhoNormal(l)
        return !!c && (c === alvo || c.endsWith(`/${alvo}`))
      })
  } catch {
    return []
  }
}

/**
 * Os casos do plano que nenhum decidido cobre. Um decidido cobre UM caso do plano (pareamento guloso pela maior pontuação): sem isso, um caso
 * curto como "listar --arquivo A mostra x" absorveria dois do plano que citam `listar --arquivo`.
 */
export function casosDoPlanoSemPar(pedidos: readonly string[], decididos: readonly string[]): string[] {
  const pares: Array<{ p: number; d: number; v: number }> = []
  pedidos.forEach((ped, p) => decididos.forEach((dec, d) => { const v = pontuarCoincidenciaDeCaso(ped, dec); if (v > 0) pares.push({ p, d, v }) }))
  pares.sort((x, y) => y.v - x.v || x.p - y.p || x.d - y.d)
  const usadoP = new Set<number>()
  const usadoD = new Set<number>()
  for (const par of pares) {
    if (usadoP.has(par.p) || usadoD.has(par.d)) continue
    usadoP.add(par.p)
    usadoD.add(par.d)
  }
  // Segunda passada: o decidido que sobrou sem par é, quase sempre, uma paráfrase de um caso do plano que sobrou ("título com --arquivo no texto
  // preservado" para "`nova "ver --arquivo depois"` → título gravado é exatamente …"; só 2 palavras em comum, abaixo do limiar). Pareia o que
  // sobrou pela maior contagem de palavras significativas em comum (1 basta), desempatando pela proximidade da posição. Sem nenhuma palavra em comum
  // o decidido fica sem par e o caso do plano continua faltando (é herdado, ou entra na recusa).
  const fracos: Array<{ p: number; d: number; v: number; dist: number }> = []
  pedidos.forEach((ped, p) => {
    if (usadoP.has(p)) return
    const a = palavrasDoCaso(SEM_ACENTO(ped))
    decididos.forEach((dec, d) => {
      if (usadoD.has(d)) return
      const v = [...palavrasDoCaso(SEM_ACENTO(dec))].filter((w) => a.has(w)).length
      if (v > 0) fracos.push({ p, d, v, dist: Math.abs(p - d) })
    })
  })
  fracos.sort((x, y) => y.v - x.v || x.dist - y.dist || x.p - y.p)
  for (const par of fracos) {
    if (usadoP.has(par.p) || usadoD.has(par.d)) continue
    usadoP.add(par.p)
    usadoD.add(par.d)
  }
  return pedidos.filter((_, i) => !usadoP.has(i))
}

/**
 * 14/11 (ponto 2): os achados [corrige]/[bloqueia] cujo `onde` cita um arquivo que a fase tocou (pelo caminho ou pelo nome do arquivo, sem
 * a linha). No multi-repo o pacote grava "Repo/caminho"; o techlead costuma citar só o caminho no repositório.
 */
export function achadosNosArquivosDaFase<T extends { nivel: string; oQue: string; onde?: string }>(achados: readonly T[], tocados: readonly string[], repositorios: readonly string[] = []): Array<T & { onde: string }> {
  // 15/11 (avaliação de 14/11, 4.3): o `onde` que começa com o nome do repositório ("Ctrle7Api/app/Services/X.php") vale como o caminho dentro
  // dele, e o texto depois do arquivo (`::método`, `#L12`) não conta; o ajuste_na_fase era recusado por isso.
  const nomesDeRepo = repositorios.map((r) => r.trim().toLowerCase()).filter(Boolean)
  const norm = (c: string): string => c.replace(/\\/g, '/').replace(/(?:::|#).*$/, '').replace(/:\d+(?:[-–]\d+)?$/, '').replace(/^\.?\//, '').trim().toLowerCase()
  const semRepo = (c: string): string => {
    const [primeiro, ...resto] = c.split('/')
    return resto.length && nomesDeRepo.includes(primeiro!) ? resto.join('/') : c
  }
  const daFase = tocados.map((t) => semRepo(norm(t))).filter(Boolean)
  return achados.filter((x): x is T & { onde: string } => {
    if ((x.nivel !== 'corrige' && x.nivel !== 'bloqueia') || !x.onde?.trim()) return false
    const citado = semRepo(norm(x.onde.split(/[\s,;]+/)[0] ?? ''))
    if (!citado || !/\.[a-z0-9]{1,6}$/i.test(citado)) return false
    return daFase.some((t) => t === citado || t.endsWith(`/${citado}`) || citado.endsWith(`/${t}`))
  })
}

/** O diff inteiro da fase (`fases/fase-N.diff`), ou null quando o pacote não o gravou. */
export function lerDiffDaFaseInteiro(pastaDaAtividade: string, numero: number): string | null {
  try {
    const caminho = join(pastaDaAtividade, 'fases', `fase-${numero}.diff`)
    return existsSync(caminho) ? readFileSync(caminho, 'utf8') : null
  } catch {
    return null
  }
}

/**
 * 15/11 (avaliação de 14/11, 4.3): a chave de comparação do nome de um caso — sem acento nem caixa, o camelCase aberto e tudo que não é
 * letra ou número vira espaço. `test_foo_bar_baz`, `testFooBarBaz` e `it('Foo bar, baz')` dão a mesma chave (menos o prefixo "test").
 */
export function chaveDoCaso(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Os títulos de caso numa porção de código: `it('…')`/`test('…')`/`describe('…')` (Pest, Jest, Vitest) e os nomes `function testX`, `def test_x`, `func TestX`. */
export function titulosDeCasosNoTexto(codigo: string): string[] {
  const titulos: string[] = []
  for (const m of codigo.matchAll(/\b(?:it|test|describe)(?:\.(?:only|skip|each|todo|concurrent))?\s*\(\s*(['"`])((?:(?!\1)[^\\]|\\.)+)\1/g)) titulos.push(m[2]!)
  for (const m of codigo.matchAll(/\bfunction\s+(test\w*)\s*\(/g)) titulos.push(m[1]!)
  for (const m of codigo.matchAll(/\bdef\s+(test_\w+)/g)) titulos.push(m[1]!)
  for (const m of codigo.matchAll(/\bfunc\s+(Test\w+)/g)) titulos.push(m[1]!)
  return titulos
}

/** O caso decidido casa com um dos títulos (já em chave)? Igual, com ou sem o prefixo "test", ou um contido no outro. */
function casoCasaComTitulo(caso: string, titulos: readonly string[]): boolean {
  const k = chaveDoCaso(caso.replace(/^["'`]|["'`]$/g, ''))
  if (!k) return true
  const candidatas = [k, k.replace(/^test /, '')].filter(Boolean)
  return titulos.some((t) => {
    const semTest = t.replace(/^test /, '')
    return candidatas.some((c) => c === t || c === semTest || t.includes(c) || (semTest.length >= 8 && c.includes(semTest)))
  })
}

/**
 * 14/11 (ponto 2): os casos decididos (novo/estendido) que não aparecem nas linhas ACRESCENTADAS do arquivo de teste deles no diff da fase.
 * O nome do caso é procurado como está (método PHP, `it('…')` do Pest/jest), sem caixa nem espaço repetido; e, desde 15/11 (4.3), pelo texto do
 * `it('…')`/`test('…')` com acento, caixa e `_` normalizados (`test_foo_bar_baz` casa com `it('foo bar baz')`). Só se cobra o caso cujo arquivo
 * de teste está no diff: sem o arquivo no diff (ou sem diff gravado), não há como julgar, e nada é cobrado.
 */
export function casosDecididosForaDoDiff(decidido: (Pick<TesteDecidido, 'situacao' | 'caso' | 'outros'> & { arquivo?: string }) | undefined, diff: string | null): string[] {
  return analisarCasosDecididos(decidido, diff).faltam
}

/** O arquivo aparece no diff com linha acrescentada ou removida? O caminho casa pelo fim, como o do diff multi-repositório (`Ctrle7Api/tests/…`). */
export function arquivoComLinhaMudadaNoDiff(arquivo: string, diff: string | null): boolean {
  if (!diff) return false
  const norma = (c: string): string => c.replace(/\\/g, '/').replace(/^\.?\//, '').toLowerCase()
  const alvo = norma(arquivo)
  let atual = ''
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) atual = norma(l.slice(4).replace(/^b\//, '').trim())
    else if (atual && (atual === alvo || atual.endsWith(`/${alvo}`)) && ((l.startsWith('+') && !l.startsWith('+++')) || (l.startsWith('-') && !l.startsWith('--- ')))) return true
  }
  return false
}

/**
 * 16/11 (rodada 8, item 2): tira dos casos que faltam os que o techlead declarou como asserção em teste existente ("<caso>: <arquivo>") e cujo arquivo
 * está no diff com linha mudada. Entrada cujo arquivo não está no diff não vale (e diz qual); entrada que não casa com caso nenhum é ignorada.
 */
export function casosFaltandoDepoisDosDeTesteExistente(faltam: string[], declarados: string[] | undefined, diff: string | null): { faltando: string[]; avisoDeExistente: string } {
  if (!faltam.length || !declarados?.length) return { faltando: faltam, avisoDeExistente: '' }
  const norm = (t: string): string => t.replace(/^["'`]|["'`]$/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
  const aceitos = new Set<string>()
  const recusados: string[] = []
  for (const d of declarados) {
    const i = d.lastIndexOf(': ')
    const caso = norm(i > 0 ? d.slice(0, i) : d)
    const arquivo = i > 0 ? d.slice(i + 2).trim() : ''
    const alvo = faltam.find((f) => norm(f) === caso || norm(f).includes(caso) || caso.includes(norm(f)))
    if (!alvo) continue
    if (arquivo && arquivoComLinhaMudadaNoDiff(arquivo, diff)) aceitos.add(alvo)
    else recusados.push(arquivo ? `\`${arquivo}\` não aparece no diff com linha mudada` : `"${alvo}": falta o arquivo (formato "<caso>: <arquivo>")`)
  }
  return { faltando: faltam.filter((f) => !aceitos.has(f)), avisoDeExistente: recusados.length ? `Sua declaração em casos_em_teste_existente não valeu: ${recusados.join('; ')}.` : '' }
}

/** 15/11 (avaliação das rodadas da REIN, 1.4): o caso decidido que o dev escreveu em OUTRO arquivo de teste do mesmo diff — aviso, não reprovação. */
export type CasoEmOutroArquivo = { caso: string; de: string; para: string }

export function casosDecididosEmOutroArquivo(decidido: (Pick<TesteDecidido, 'situacao' | 'caso' | 'outros'> & { arquivo?: string }) | undefined, diff: string | null): CasoEmOutroArquivo[] {
  return analisarCasosDecididos(decidido, diff).movidos
}

/** 17/11: o caso decidido que o dev escreveu com outras palavras e a plataforma reconheceu no diff (aviso no julgar_fase, não recusa). */
export type CasoReconhecidoPorParafrase = { caso: string; titulo: string; /** 17/11 (noite): pareado por sobra (tantos casos quantos títulos livres), não por palavras em comum. */ porSobra?: boolean }

export function casosReconhecidosPorParafrase(decidido: (Pick<TesteDecidido, 'situacao' | 'caso' | 'outros'> & { arquivo?: string }) | undefined, diff: string | null): CasoReconhecidoPorParafrase[] {
  return analisarCasosDecididos(decidido, diff).reconhecidos
}

/**
 * 17/11 (atividade "Suíte da Api verde" da REIN): as duas fases foram recusadas na primeira chamada de julgar_fase sem faltar teste. O plano dizia
 * "where('cep','[0-9]{8}') → uri com 80010000" e o dev escreveu `it('where de formato com exemplo cadastrado monta a uri com o valor')`: o mesmo caso,
 * com as palavras dele. Depois da comparação exata (que vale primeiro), os casos sem título são pareados UM PARA UM com os títulos acrescentados no
 * mesmo arquivo que nenhum caso casou: primeiro pela mesma pontuação do `decidir_teste` (`pontuarCoincidenciaDeCaso` > 0), depois por 2 palavras
 * significativas em comum; guloso pela maior pontuação, título usado não serve a outro. Quem sobra continua faltando: 5 casos para 4 títulos deixam 1.
 */
function parearCasosPorParafrase(
  faltas: ReadonlyArray<{ caso: string }>,
  titulosLivres: readonly string[],
  /** Quantos casos a decisão tem para este arquivo (os que já casaram pela comparação exata incluídos): mede se "quase todos casaram". */
  casosDoArquivo: number = faltas.length
): Array<{ f: number; t: number; porSobra?: boolean }> {
  // 17/11 (noite, REIN, Api guarda a resposta do Auth): as palavras saem com o camelCase aberto (`chaveDoCaso`): "ResolverBase::aplicarAoComando"
  // e o título `aplicar_ao_comando_consulta_o_auth…` têm "aplicar" e "comando" em comum, e antes eram "aplicaraocomando" contra "aplicar".
  const palavras = (s: string): Set<string> => palavrasDoCaso(chaveDoCaso(s))
  const pares: Array<{ f: number; t: number; porSobra?: boolean }> = []
  const usadoF = new Set<number>()
  const usadoT = new Set<number>()
  const passada = (valor: (caso: string, titulo: string) => number): void => {
    const candidatos: Array<{ f: number; t: number; v: number }> = []
    faltas.forEach((c, f) => {
      if (usadoF.has(f)) return
      titulosLivres.forEach((titulo, t) => {
        if (usadoT.has(t)) return
        const v = valor(c.caso, titulo)
        if (v > 0) candidatos.push({ f, t, v })
      })
    })
    candidatos.sort((x, y) => y.v - x.v || x.f - y.f || x.t - y.t)
    for (const c of candidatos) {
      if (usadoF.has(c.f) || usadoT.has(c.t)) continue
      usadoF.add(c.f)
      usadoT.add(c.t)
      pares.push({ f: c.f, t: c.t })
    }
  }
  passada((caso, titulo) => pontuarCoincidenciaDeCaso(caso, titulo))
  passada((caso, titulo) => {
    const a = palavras(caso)
    const comuns = [...palavras(titulo)].filter((w) => a.has(w)).length
    return comuns >= 2 ? comuns : 0
  })
  // 17/11 (noite): o dev escreveu os 10 casos decididos com o nome no padrão do repositório (`dois_pedidos_com_menos_de_60_segundos_
  // consultam_o_auth_uma_vez` para "C1: dois GET … com 59 s entre eles → assertSentCount(1)"); 8 casaram por palavras e o `julgar_fase`
  // foi recusado duas vezes pelos 2 que sobraram. Quando QUASE TODOS os casos do arquivo já casaram (4 ou mais casos, 3/4 deles
  // reconhecidos), sobram até 3 e há pelo menos tantos títulos novos que nenhum caso usou, os que sobram são pareados na ordem em que
  // aparecem, marcados `porSobra` para o aviso dizer que o pareamento não veio das palavras. Fora disso vale a regra de sempre: caso sem
  // palavra em comum com o título livre continua faltando (um caso decidido e um teste qualquer no diff não fazem par).
  const casosQueSobram = faltas.map((_, f) => f).filter((f) => !usadoF.has(f))
  const titulosQueSobram = titulosLivres.map((_, t) => t).filter((t) => !usadoT.has(t))
  const quaseTodosCasaram = casosDoArquivo >= 4 && (casosDoArquivo - casosQueSobram.length) / casosDoArquivo >= 0.75
  if (quaseTodosCasaram && casosQueSobram.length >= 1 && casosQueSobram.length <= 3 && titulosQueSobram.length >= casosQueSobram.length) {
    casosQueSobram.forEach((f, i) => pares.push({ f, t: titulosQueSobram[i]!, porSobra: true }))
  }
  return pares
}

function analisarCasosDecididos(
  decidido: (Pick<TesteDecidido, 'situacao' | 'caso' | 'outros'> & { arquivo?: string }) | undefined,
  diff: string | null
): { faltam: string[]; movidos: CasoEmOutroArquivo[]; reconhecidos: CasoReconhecidoPorParafrase[] } {
  const vazio = { faltam: [] as string[], movidos: [] as CasoEmOutroArquivo[], reconhecidos: [] as CasoReconhecidoPorParafrase[] }
  if (!decidido || !diff || (decidido.situacao !== 'novo' && decidido.situacao !== 'estendido')) return vazio
  const norm = (t: string): string => t.replace(/^["'`]|["'`]$/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
  const caminho = (c: string): string => c.replace(/\\/g, '/').replace(/^\.?\//, '').toLowerCase()
  // As linhas acrescentadas de cada arquivo do diff ("+++ b/<caminho>" abre a seção dele).
  const porArquivo = new Map<string, string[]>()
  const mudados = new Set<string>() // os arquivos com linha acrescentada OU removida (a asserção que muda uma linha existente)
  const originais = new Map<string, string>() // o caminho com a caixa do diff (a chave de cima vai em minúsculas)
  let atual = ''
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) {
      const cru = l.slice(4).replace(/^b\//, '').trim()
      atual = caminho(cru)
      originais.set(atual, cru)
      if (!porArquivo.has(atual)) porArquivo.set(atual, [])
    } else if (atual && l.startsWith('+')) {
      porArquivo.get(atual)!.push(l.slice(1))
      mudados.add(atual)
    } else if (atual && l.startsWith('-') && !l.startsWith('--- ')) mudados.add(atual)
  }
  const doArquivo = (arquivo: string | undefined): { chave: string; texto: string; titulos: string[]; titulosBrutos: string[] } | null => {
    if (!arquivo) return null
    const alvo = caminho(arquivo)
    for (const [c, linhas] of porArquivo) {
      if (c === alvo || c.endsWith(`/${alvo}`)) {
        const bruto = linhas.join('\n')
        const titulosBrutos = titulosDeCasosNoTexto(bruto)
        return { chave: c, texto: norm(bruto), titulos: titulosBrutos.map(chaveDoCaso), titulosBrutos }
      }
    }
    return null
  }
  const casos = [
    { caso: decidido.caso, arquivo: decidido.arquivo, existente: false },
    ...(decidido.outros ?? []).map((o) => ({ caso: o.caso, arquivo: o.arquivo || decidido.arquivo, existente: o.emCasoExistente === true }))
  ]
    .filter((c) => c.caso?.trim())
    // 17/11: a conferência que chegou à decisão (copiada do plano pelo techlead, ou herdada antes desta data) não é cobrada no diff: não é teste a escrever.
    .filter((c) => !ehConferenciaDoPlano(c.caso))
  // 16/11 (rodada 8, item 2): o caso que é asserção num teste que já existe não tem nome novo no diff; vale o arquivo citado aparecer com linha mudada.
  const comLinhaMudada = (arquivo: string | undefined): boolean => {
    if (!arquivo) return false
    const alvo = caminho(arquivo)
    return [...mudados].some((c) => c === alvo || c.endsWith(`/${alvo}`))
  }
  const faltaSemParafrase = casos.filter((c) => {
    if (c.existente) return !comLinhaMudada(c.arquivo)
    const lido = doArquivo(c.arquivo)
    return lido !== null && !lido.texto.includes(norm(c.caso)) && !casoCasaComTitulo(c.caso, lido.titulos)
  })
  // 17/11: a paráfrase vem DEPOIS da comparação exata e só entre o que sobrou no mesmo arquivo (ver `parearCasosPorParafrase`).
  const reconhecidos: CasoReconhecidoPorParafrase[] = []
  const reconhecidosSet = new Set<(typeof casos)[number]>()
  const porArquivoDoCaso = new Map<string, Array<(typeof casos)[number]>>()
  for (const c of faltaSemParafrase) {
    if (c.existente) continue
    const lido = doArquivo(c.arquivo)
    if (!lido) continue
    porArquivoDoCaso.set(lido.chave, [...(porArquivoDoCaso.get(lido.chave) ?? []), c])
  }
  for (const [chave, faltas] of porArquivoDoCaso) {
    const lido = doArquivo(chave)!
    // Título livre = nenhum dos casos decididos para este arquivo (os que já casaram incluídos) o reconheceu pela comparação exata.
    const doMesmoArquivo = casos.filter((c) => !c.existente && doArquivo(c.arquivo)?.chave === chave)
    const livres = lido.titulosBrutos.filter((t) => !doMesmoArquivo.some((c) => casoCasaComTitulo(c.caso, [chaveDoCaso(t)])))
    for (const { f, t, porSobra } of parearCasosPorParafrase(faltas, livres, doMesmoArquivo.length)) {
      reconhecidosSet.add(faltas[f]!)
      reconhecidos.push({ caso: faltas[f]!.caso.trim(), titulo: livres[t]!, ...(porSobra ? { porSobra: true } : {}) })
    }
  }
  const faltaNoArquivo = faltaSemParafrase.filter((c) => !reconhecidosSet.has(c))
  // 15/11 (1.4): o caso que falta no arquivo decidido mas está em OUTRO arquivo de teste do mesmo diff não foi esquecido — o dev o pôs noutro
  // lugar (R5 da REIN: "o teste decidido aponta o arquivo errado" devolveu uma fase com o código e os testes prontos). Só o que não está em
  // NENHUM arquivo do diff continua faltando.
  const movidos: CasoEmOutroArquivo[] = []
  const faltam: typeof faltaNoArquivo = []
  for (const c of faltaNoArquivo) {
    if (c.existente) {
      faltam.push(c)
      continue
    }
    let achado: string | null = null
    for (const [caminhoDoDiff, linhas] of porArquivo) {
      if (!ehArquivoDeTeste(caminhoDoDiff) || (c.arquivo && (caminhoDoDiff === caminho(c.arquivo) || caminhoDoDiff.endsWith(`/${caminho(c.arquivo)}`)))) continue
      const bruto = linhas.join('\n')
      if (norm(bruto).includes(norm(c.caso)) || casoCasaComTitulo(c.caso, titulosDeCasosNoTexto(bruto).map(chaveDoCaso))) {
        achado = caminhoDoDiff
        break
      }
    }
    if (achado) movidos.push({ caso: c.caso.trim(), de: c.arquivo ?? '', para: originais.get(achado) ?? achado })
    else faltam.push(c)
  }
  return { faltam: [...new Set(faltam.map((c) => c.caso.trim()))], movidos, reconhecidos }
}

/** `casos_fora` que diz que NADA fica de fora ("nenhum", "todos", "o dev escreve todos") — o contrário do que o campo é. */
export function casosForaDizNenhum(casosFora: string | undefined): boolean {
  const t = (casosFora ?? '').trim()
  return !!t && /^(nenhum|nada|todos)\b|\btodos os casos\b|\bescreve todos\b|\bnenhum fica\b/i.test(t)
}

/** O que `arquiteta.ts` sabe e este módulo não: a pasta do repositório da fase, os comandos declarados e o mapa de testes dele. */
export type GanchosDaDecisaoDeTeste = {
  /** A pasta em que a fase trabalha (o repositório dela num projeto com vários; a do projeto no resto), ou `null` quando a fase não a diz. */
  pastaDaFase: (fase: Fase) => string | null
  /** Os `comandosDeTeste` declarados no ambientes.json dessa pasta. */
  extras: (pasta: string) => readonly string[]
  /** O `mapaDeTestes` do ambientes.json dessa pasta (área → argumentos), ou `null` sem mapa. */
  mapa: (pasta: string) => Readonly<Record<string, string>> | null
}

/** Fase que precisa do teste decidido antes de rodar: toda fase de código do techlead. Ambiente, documentação e só-comentário dispensam. */
export function faseExigeTesteDecidido(fase: Pick<Fase, 'tipo' | 'documentacao' | 'so_comentario' | 'medicao'>): boolean {
  // Avaliação de 30/10 (C2): a fase de medição não escreve teste — o comando dela é o do campo `teste` (a suíte, uma contagem).
  return fase.tipo !== 'ambiente' && !fase.documentacao && !fase.so_comentario && !fase.medicao
}

/** Caminho relativo de teste, normalizado (barras, `./` e maiúsculas fora) para comparar. */
const caminhoNormal = (c: string): string => c.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').toLowerCase()

/**
 * O arquivo É um arquivo de teste? Diretórios `tests/`, `testes/`, `test/`, `spec/`, `__tests__/`; sufixos `.test.*`, `.spec.*`, `*Test.php`,
 * `*_test.go`, `test_*.py`; e o `testar.mjs`/`test.mjs` da raiz (o corredor `node testar.mjs` é um dos comuns de `comandosDeTeste.ts`).
 */
export function ehArquivoDeTeste(caminho: string): boolean {
  const c = caminhoNormal(caminho)
  const nome = c.split('/').pop() ?? ''
  return (
    /(^|\/)(tests?|testes|spec|__tests__)\//.test(c) ||
    /\.(test|spec)\.[a-z0-9]+$/.test(nome) ||
    /test\.php$/.test(nome) ||
    /_test\.go$/.test(nome) ||
    /^test_.*\.py$/.test(nome) ||
    /^(testar|test)\.(mjs|cjs|js)$/.test(nome)
  )
}

/**
 * Os arquivos de teste que a fase tocou ALÉM do decidido. `tocados` vem do pacote (`arquivosTocados`), que num projeto com vários
 * repositórios traz o prefixo `nome/`: por isso o decidido casa por igualdade OU por sufixo `/arquivo`.
 */
/**
 * 14/11 (ponto 5 da avaliação da semana): o trecho do diff de UM arquivo acrescenta caso de teste novo? (`it(`, `test(`, `describe(`,
 * `function test…`, `#[Test]`, `@test`). Fixture de tipo ajustada (um campo novo num objeto de teste) não acrescenta. Pura.
 */
export function diffAcrescentaCasoDeTeste(diffDoArquivo: string): boolean {
  return diffDoArquivo
    .split('\n')
    .some((l) => l.startsWith('+') && !l.startsWith('+++') && /\b(?:it|test|describe)(?:\.each)?\s*\(|\bfunction\s+test\w*\s*\(|#\[Test\]|@test\b/.test(l))
}

/** 14/11: o trecho do diff unificado (`git diff`) de um arquivo, pelo caminho do fim (`b/<arquivo>`). `null` se o arquivo não está no diff. */
export function trechoDoDiff(diff: string, arquivo: string): string | null {
  const alvo = caminhoNormal(arquivo)
  const blocos = diff.split(/^(?=diff --git )/m)
  const bloco = blocos.find((b) => {
    const m = /^diff --git a\/\S+ b\/(\S+)/.exec(b)
    return !!m && (caminhoNormal(m[1]!) === alvo || caminhoNormal(m[1]!).endsWith(`/${alvo}`) || alvo.endsWith(`/${caminhoNormal(m[1]!)}`))
  })
  return bloco ?? null
}

export function arquivosDeTesteForaDoDecidido(
  tocados: readonly string[],
  decidido: (Pick<TesteDecidido, 'arquivo' | 'outros'> & { situacao?: string }) | undefined,
  diffDaFase?: string | null
): string[] {
  // 17/11: a fase que migra testes mexe em vários arquivos de teste de propósito (é a entrega dela); a régua "só o caso decidido" não se aplica.
  if (decidido?.situacao === 'migra-testes') return []
  // BM: os arquivos dos outros casos também são da decisão.
  const alvos = decidido ? arquivosDoTesteDecidido(decidido).map(caminhoNormal) : null
  return tocados.filter((t) => {
    if (!ehArquivoDeTeste(t)) return false
    // 14/11 (ponto 5): o arquivo de teste de OUTRO caso que só teve a fixture ajustada (nenhum caso novo no diff) não é "teste além do
    // decidido": quando um tipo ganha campo, a verificação (vue-tsc) exige a fixture nova. Na fase 3 dos dois e-mails a regra proibia o
    // ajuste que a verificação cobrava, e foram 3 tentativas e 2 triagens. 16 recusas "teste além" na semana de 09/11.
    // Só arquivo que JÁ existia: um arquivo de teste novo nunca é "fixture ajustada".
    if (diffDaFase) {
      const trecho = trechoDoDiff(diffDaFase, t)
      if (trecho && !/^new file mode|^--- \/dev\/null/m.test(trecho) && !diffAcrescentaCasoDeTeste(trecho)) return false
    }
    // 12/11 (7.6b e 7.7b da REIN): o roteiro gravado de um teste (`sonda-contrato.json`, fixture `.json`) era cobrado como "teste além
    // do decidido" e virava recusa no julgar_fase. Dado ao lado de um teste decidido no mesmo diretório é parte dele.
    if (/\.(json|ya?ml|txt|snap)$/i.test(t) && alvos?.length) {
      const pastaDe = (c: string) => c.replace(/[^/]+$/, '')
      const pastaDoTocado = pastaDe(caminhoNormal(t))
      if (alvos.some((alvo) => !!pastaDe(alvo) && (pastaDoTocado === pastaDe(alvo) || pastaDoTocado.endsWith(`/${pastaDe(alvo)}`)))) return false
    }
    if (!alvos) return true
    const n = caminhoNormal(t)
    return !alvos.some((alvo) => n === alvo || n.endsWith(`/${alvo}`))
  })
}

/**
 * PENDENCIAS-V3 1.23 (AX): o arquivo `.php` é de Pest — o caso é a descrição do `it(…)`, não um nome de método — quando o
 * repositório tem `tests/Pest.php` ou o arquivo começa um caso com `it(`/`test(` na coluna zero. Arquivo que não existe (situação
 * "novo") vale pelo `tests/Pest.php`.
 */
export function ehArquivoPest(pasta: string, arquivo: string): boolean {
  if (!/\.php$/i.test(arquivo)) return false
  if (existsSync(join(pasta, 'tests', 'Pest.php'))) return true
  try {
    const caminho = join(pasta, arquivo)
    return existsSync(caminho) && statSync(caminho).size <= 512 * 1024 && /^\s*(?:it|test)\(\s*['"]/m.test(readFileSync(caminho, 'utf8'))
  } catch {
    return false
  }
}

/** Os nomes dos casos de um arquivo de teste (`it(`, `test(`, `describe(`, `public function test…`, `#[Test]`, `def test_`, `func Test`, `#[test] fn`), na ordem. */
export function casosDoArquivoDeTeste(caminho: string): string[] {
  let texto: string
  try {
    if (!existsSync(caminho) || statSync(caminho).size > 512 * 1024) return []
    texto = readFileSync(caminho, 'utf8')
  } catch {
    return []
  }
  const casos: string[] = []
  const por = (re: RegExp, grupo: number): void => {
    for (const m of texto.matchAll(re)) {
      const nome = (m[grupo] ?? '').trim()
      if (nome && !casos.includes(nome)) casos.push(nome)
    }
  }
  por(/^\s*(?:it|test|describe)(?:\.(?:only|skip|each|todo))?\(\s*(['"`])((?:(?!\1).)+)\1/gm, 2)
  por(/public\s+function\s+(test\w+)/g, 1)
  por(/#\[Test\]\s*(?:public\s+)?function\s+(\w+)/g, 1)
  por(/^\s*def\s+(test_\w+)/gm, 1)
  por(/^\s*func\s+(Test\w+)/gm, 1)
  por(/#\[test\]\s*fn\s+(\w+)/g, 1)
  return casos
}

/** Os arquivos de teste do repositório que citam um dos `nomes` (git grep -l nos diretórios e sufixos de teste; `--untracked` para o teste recém-escrito contar). */
function arquivosDeTesteQueCitam(pasta: string, nomes: readonly string[]): string[] {
  const dirs = ['tests', 'testes', 'test', 'spec', '__tests__'].filter((d) => existsSync(join(pasta, d)))
  const pathspecs = [...dirs, '*.test.*', '*.spec.*', '*Test.php', '*_test.go', 'test_*.py']
  const rodar = (comUntracked: boolean): string[] => {
    const args = ['grep', '-l', '-I', ...(comUntracked ? ['--untracked'] : []), ...nomes.flatMap((n) => ['-e', n]), '--', ...pathspecs]
    try {
      return execFileSync('git', args, { cwd: pasta, encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'] })
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
    } catch (err) {
      // 1 = nada encontrado; qualquer outro código (git velho sem --untracked, pasta sem git) é "tente sem", depois "nada".
      const status = (err as { status?: number })?.status
      if (status === 1) return []
      throw err
    }
  }
  try {
    return rodar(true)
  } catch {
    try {
      return rodar(false)
    } catch {
      return []
    }
  }
}

/** Teto de linhas da lista de testes existentes (a recusa de `executar_fase` e o `estado_da_atividade`). */
export const TETO_DE_LINHAS_DOS_TESTES_DA_AREA = 40

/**
 * Os testes EXISTENTES da área de uma fase, em até 40 linhas — o que o techlead lê antes de `decidir_teste`: (1) as áreas do
 * `mapaDeTestes` do repositório cujo filtro/caminho casa com os arquivos citados na instrução (o mesmo casamento do item 16); (2)
 * os arquivos de teste que citam os nomes desses arquivos (`git grep -l` em tests/, testes/, *.test.*, *Test.php…), cada um com
 * os nomes dos casos. É a lista contra a qual a `redundancia` da decisão se confere.
 */
export function testesExistentesDaArea(
  pasta: string,
  arquivosCitados: readonly string[],
  mapa: Readonly<Record<string, string>> | null,
  teto: number = TETO_DE_LINHAS_DOS_TESTES_DA_AREA
): string[] {
  const linhas: string[] = []
  const citados = arquivosCitados.map((a) => a.trim()).filter(Boolean)
  if (mapa && Object.keys(mapa).length) {
    const areas = citados.length ? areasDoMapaParaArquivos(mapa, citados) : []
    if (areas.length) {
      linhas.push('Áreas do mapaDeTestes (ambientes.json) que casam com os arquivos da instrução:')
      for (const a of areas) linhas.push(`- ${a.area}: \`${a.argumentos}\` (${a.porque.join(', ')})`)
    } else linhas.push('Nenhuma área do mapaDeTestes casa com os arquivos da instrução.')
  } else linhas.push('(o repositório não tem mapaDeTestes no ambientes.json — a Arquiteta é dona do mapa; decida pelos arquivos abaixo)')
  const nomes = [...new Set(citados.map((a) => basename(a.replace(/\\/g, '/')).replace(/\.[^.]+$/, '')).filter((n) => n.length >= 3))]
  if (!nomes.length) {
    linhas.push('A instrução não cita arquivo: nada a procurar nos testes existentes.')
    return linhas
  }
  const arquivos = arquivosDeTesteQueCitam(pasta, nomes)
  if (!arquivos.length) {
    linhas.push(`Nenhum teste existente cita ${nomes.join(', ')} (git grep em tests/, testes/, *.test.*, *.spec.*, *Test.php).`)
    return linhas
  }
  linhas.push(`Testes existentes que citam ${nomes.join(', ')} (arquivo: casos):`)
  for (const [i, arq] of arquivos.entries()) {
    if (linhas.length >= teto) {
      linhas.push(`… e mais ${arquivos.length - i} arquivo(s) (teto de ${teto} linhas; leia com observar_projeto)`)
      break
    }
    const casos = casosDoArquivoDeTeste(join(pasta, arq))
    linhas.push(`- \`${arq}\`: ${casos.length ? `${casos.slice(0, 8).join(', ')}${casos.length > 8 ? ` (+${casos.length - 8})` : ''}` : '(sem caso reconhecido)'}`)
  }
  return linhas
}

/** O texto da recusa de `executar_fase`/`executar_fases` para a fase sem teste decidido — reparadora: traz os testes da área. */
export function recusaSemTesteDecidido(fase: Pick<Fase, 'numero' | 'nome' | 'teste'>, testesDaArea: readonly string[], sugestaoDoPlano = ''): string {
  return (
    `a fase ${fase.numero} ("${fase.nome}") ainda não tem o teste decidido: decida o teste desta fase com decidir_teste (arquivo, caso, situação novo | estendido | ja-coberto, e por que não é redundante) e chame executar_fase de novo. ` +
    `O teste é seu antes de ser do dev (regra do Jean, 28/10: na rodada 0 o filtro largo do plano virou 673 testes, 20 min, US$ 5,29). O que o plano pede provar: ${fase.teste.trim().slice(0, 300)}\n\n` +
    // 15/11 (avaliação de 14/11, 4.1): o que o plano já diz (arquivo e casos) vem pronto para copiar, em vez de o techlead decidir do zero.
    `${sugestaoDoPlano ? `${sugestaoDoPlano}\n\n` : ''}Aqui estão os testes existentes da área:\n${testesDaArea.join('\n')}`
  )
}

/** As famílias de corredor que sabem montar "arquivo + caso". A cabeça (`m[1]`) é o corredor sem o embrulho; o embrulho volta por `comandoDeTesteParaRodar`. */
const FAMILIAS_DE_CORREDOR: ReadonlyArray<{ re: RegExp; montar: (cabeca: string, arquivo: string, caso: string) => string }> = [
  { re: /^(php artisan test)(?:\s|$)/, montar: (c, a, k) => `${c} ${a}${k ? ` --filter=${aspas(k)}` : ''}` },
  { re: /^(npx vitest run|npx jest)(?:\s|$)/, montar: (c, a, k) => `${c} ${a}${k ? ` -t ${aspas(k)}` : ''}` },
  { re: /^(npm t|npm test|npm run test(?::[\w-]+)?)(?:\s|$)/, montar: (c, a, k) => `${c} -- ${a}${k ? ` -t ${aspas(k)}` : ''}` },
  { re: /^(pytest|python -m pytest)(?:\s|$)/, montar: (c, a, k) => `${c} ${a}${k ? ` -k ${aspas(k, false)}` : ''}` },
  { re: /^(node --test)(?:\s|$)/, montar: (c, a, k) => `${c}${k ? ` --test-name-pattern=${aspas(k)}` : ''} ${a}` },
  { re: /^(go test)(?:\s|$)/, montar: (c, a, k) => `${c} ./${dirname(a).replace(/\\/g, '/')}${k ? ` -run ${aspas(k)}` : ''}` },
  { re: /^(dotnet test)(?:\s|$)/, montar: (c, _a, k) => `${c}${k ? ` --filter ${aspas(k, false)}` : ''}` },
  { re: /^(cargo test)(?:\s|$)/, montar: (c, _a, k) => `${c}${k ? ` ${k}` : ''}` }
]

/**
 * O comando é a suíte INTEIRA do repositório (a cabeça do corredor, com no máximo flags sem valor como `--parallel`)? Sem arquivo, filtro (`--filter=x`,
 * `--testsuite X`, `-t x`) nem argumento: com qualquer um deles é um recorte, e o dev o roda como sempre. O embrulho de docker na frente não conta.
 */
export function ehComandoDaSuiteInteira(comando: string | null | undefined): boolean {
  const c = (comando ?? '').trim().replace(/\s+/g, ' ')
  if (!c || /[;&|<>]/.test(c.replace(/&&/g, ''))) return false
  const fam = familiaDoComando(c)
  if (!fam) return false
  const resto = c.slice(c.indexOf(fam.cabeca) + fam.cabeca.length).trim()
  return !resto || resto.split(' ').every((tok) => /^--?[A-Za-z][\w-]*$/.test(tok))
}

/** Os metacaracteres de expressão regular — o `--filter`/`-t`/`-run` dos corredores é um padrão, não um texto. */
const META_DE_REGEX = /[.*+?^${}()|[\]\\]/g

/**
 * Entre aspas duplas quando o caso tem espaço ou aspas simples (o nome de um `it("…")`); um identificador fica como está. Nos
 * corredores em que o caso é um PADRÃO (phpunit `--filter`, vitest/jest `-t`, node `--test-name-pattern`, go `-run`) os
 * metacaracteres são escapados: na rodada 1 da REIN (28/10) um caso com "(número e loja)" virou `--filter="…(número e loja)…"`, o
 * phpunit leu os parênteses como grupo, achou "No tests found" e o techlead reprovou uma fase que tinha passado.
 */
function aspas(caso: string, padrao = true): string {
  const limpo = caso.trim().replace(/^["']|["']$/g, '')
  const texto = padrao ? limpo.replace(META_DE_REGEX, '\\$&') : limpo
  return /^[\w:.\-\\]+$/.test(texto) ? texto : `"${texto.replace(/"/g, '\\"')}"`
}

/** A família de corredor de um comando (procurada em cada cauda de palavras, como `sufixoDoEmbrulho`: o `docker run … php artisan test` tem a família no fim). */
function familiaDoComando(comando: string): { cabeca: string; montar: (typeof FAMILIAS_DE_CORREDOR)[number]['montar'] } | null {
  const palavras = comando.trim().replace(/\s+/g, ' ').split(' ')
  for (let i = 0; i < palavras.length; i++) {
    const cauda = palavras.slice(i).join(' ')
    for (const f of FAMILIAS_DE_CORREDOR) {
      const m = f.re.exec(cauda)
      if (m) return { cabeca: m[1]!, montar: f.montar }
    }
  }
  return null
}

/**
 * Item G da rodada 0: o aviso quando o comando montado ainda cobre mais de um arquivo/classe — não aponta o arquivo decidido, ou cita
 * mais de um arquivo. Vazio quando o comando aponta só o decidido.
 */
export function avisoDeComandoLargo(comando: string, arquivoDecidido: string): string {
  const alvo = caminhoNormal(arquivoDecidido)
  const nomeDoAlvo = alvo.split('/').pop() ?? alvo
  const tokens = comando.split(/\s+/).map((t) => t.replace(/^["']|["']$/g, ''))
  const arquivosNoComando = tokens.filter((t) => /[\\/]/.test(t) || /\.(php|ts|tsx|js|jsx|mjs|cjs|py|go|rs|cs|rb)$/i.test(t)).map(caminhoNormal)
  const apontaOAlvo = arquivosNoComando.some((t) => t === alvo || t.endsWith(`/${alvo}`) || t === nomeDoAlvo)
  if (apontaOAlvo && arquivosNoComando.length === 1) return ''
  if (!apontaOAlvo)
    return `⚠ o comando de teste \`${comando}\` não aponta o arquivo decidido \`${arquivoDecidido}\` — pode cobrir mais de um arquivo/classe (rodada 0: \`--filter=Os\` eram 673 testes, 20 min). Passe \`comando\` em decidir_teste com o arquivo e o caso.`
  return `⚠ o comando de teste \`${comando}\` cita ${arquivosNoComando.length} arquivos — a decisão do teste manda rodar só \`${arquivoDecidido}\`.`
}

/**
 * O comando que a fase roda (o harness e o dev) a partir do teste decidido: `comando` dado pelo techlead, se aceito; senão o
 * corredor do repositório (a família do primeiro comando entre crases do `teste` do plano, ou de um comando declarado) mais o
 * ARQUIVO e o CASO — `php artisan test tests/Feature/X.php --filter=caso`, `npm test -- src/x.test.ts -t "caso"`. O embrulho
 * declarado (docker) volta por `aceitar` (`comandoDeTesteParaRodar`). Sem família conhecida (`node testar.mjs`), vale o comando do
 * plano como está, com o aviso do item G se ele não aponta o arquivo. `montado` é o texto que o dev lê; `comando`, o que roda.
 */
export function comandoDoTesteDecidido(
  testeDaFase: string,
  decidido: Pick<TesteDecidido, 'arquivo' | 'caso' | 'comando' | 'outros'> & { situacao?: string },
  extras: readonly string[],
  pasta: string | undefined,
  aceitar: (comando: string, extras: readonly string[], pasta?: string) => string | null = comandoDeTesteParaRodar
): { comando: string | null; montado: string | null; aviso: string } {
  // BA: fase sem teste não monta corredor nenhum — só a leitura declarada, como está (o harness a roda e anexa).
  if (decidido.situacao === 'sem-teste') {
    const leitura = decidido.comando?.trim() || null
    return { comando: leitura, montado: leitura, aviso: '' }
  }
  if (decidido.comando?.trim()) {
    const roda = aceitar(decidido.comando.trim(), extras, pasta)
    // 17/11: em migra-testes o comando é a suíte (ou um filtro dela) de propósito: não aponta o arquivo de apoio, e o aviso de "comando largo" seria falso.
    if (roda) return { comando: roda, montado: decidido.comando.trim(), aviso: decidido.situacao === 'migra-testes' ? '' : avisoDeComandoLargo(decidido.comando.trim(), decidido.arquivo) }
  }
  const doPlano = [...testeDaFase.matchAll(/`([^`]+)`/g)].map((m) => m[1]!.trim()).filter(Boolean)
  const arquivo = decidido.arquivo.trim().replace(/\\/g, '/')
  // BM: com outros casos o comando roda os arquivos decididos inteiros (um filtro de caso não junta N casos); o aviso de comando
  // largo não se aplica, porque os arquivos são exatamente os da decisão.
  const varios = (decidido.outros?.length ?? 0) > 0
  const arquivos = arquivosDoTesteDecidido(decidido)
  for (const candidato of [...doPlano, ...extras]) {
    const fam = familiaDoComando(candidato)
    if (!fam) continue
    const montado = varios ? fam.montar(fam.cabeca, arquivos.join(' '), '') : fam.montar(fam.cabeca, arquivo, decidido.caso.trim())
    const roda = aceitar(montado, extras, pasta)
    if (roda) return { comando: roda, montado, aviso: varios ? '' : avisoDeComandoLargo(montado, arquivo) }
  }
  for (const candidato of doPlano) {
    const roda = aceitar(candidato, extras, pasta)
    if (roda) return { comando: roda, montado: candidato, aviso: avisoDeComandoLargo(candidato, arquivo) }
  }
  return { comando: null, montado: null, aviso: '' }
}

/**
 * O bloco do PEDIDO do dev com o teste decidido (e o caminho absoluto de `provas/`, item J: o dev da fase 3 criou uma pasta solta
 * em `~/atividades/`). `comando` é o montado (o texto que o dev roda); `null` quando não há comando reconhecido.
 */
export function blocoDoTesteDecididoParaODev(decidido: TesteDecidido, comando: string | null, pastaDeProvas: string): string {
  // 17/11 (fase 1 da REIN): o dev rodou a suíte inteira (5m10) e, logo depois, a plataforma rodou a MESMA suíte como "teste da fase" (4m43), porque o
  // comando decidido era `php artisan test` e o pedido dizia "rode SÓ este arquivo: `php artisan test`". Quando o comando decidido é a suíte inteira,
  // quem a roda é a plataforma; o dev roda só os arquivos de teste que tocou.
  const suiteInteira = ehComandoDaSuiteInteira(comando)
  const rodar = suiteInteira
    ? `NÃO rode a suíte inteira (\`${comando}\`): a plataforma a roda ao fim da fase e devolve o resultado a você; rode só os arquivos de teste que você tocou, uma vez`
    : comando
      ? `rode SÓ este arquivo, uma vez: \`${comando}\``
      : `rode SÓ o arquivo \`${decidido.arquivo}\`, uma vez`
  const corpo =
    decidido.situacao === 'sem-suite'
      ? `Este repositório NÃO tem suíte de testes: não crie arquivo de teste nem framework. A prova da fase é \`${decidido.caso}\` sobre \`${decidido.arquivo}\` (conferida à mão ou por script descartável em provas/)${decidido.comando ? `, mais a checagem de sintaxe \`${decidido.comando}\`` : ''}.`
      : decidido.situacao === 'migra-testes'
        ? `Esta fase MIGRA testes (ou cria apoio de teste): a entrega são os arquivos de teste que a instrução manda mudar${decidido.arquivo ? ` e o apoio \`${decidido.arquivo}\`` : ''}; não há caso novo a escrever, e mexer em vários arquivos de teste é o esperado — só nos que a instrução cita. Prova: ${suiteInteira || !comando ? rodar : `rode \`${comando}\`, uma vez`} (${decidido.caso.trim()}).`
      : decidido.situacao === 'sem-teste'
        ? `Esta fase NÃO tem teste a escrever: não crie arquivo de teste e não rode a suíte. A prova da fase é \`${decidido.caso}\` sobre \`${decidido.arquivo}\`, conferida pelo que o campo "teste" da fase pede e gravada em provas/${decidido.comando ? `; o harness roda \`${decidido.comando}\` ao fim e anexa a saída` : ''}.`
      : decidido.situacao === 'ja-coberto'
      ? `Não escreva teste: o caso \`${decidido.caso}\` de \`${decidido.arquivo}\` já prova esta fase; ${rodar}.`
      : decidido.outros?.length
      ? `Escreva ESTES ${decidido.outros.length + 1} casos, todos — a fase só passa com a lista inteira:\n${[{ arquivo: decidido.arquivo, caso: decidido.caso, emCasoExistente: false, ou: undefined as string[] | undefined }, ...decidido.outros].map((o, i) => `${i + 1}. \`${o.caso}\` em \`${o.arquivo}\`${o.ou?.length ? ` (ou em ${o.ou.map((a) => `\`${a}\``).join(', ')}: o plano cita os dois; escreva onde o caso já tem as peças montadas)` : ''}${o.emCasoExistente ? ' (uma asserção a mais num teste que já existe: edite o caso dele, não crie caso novo)' : ''}`).join('\n')}\nNenhum outro caso, nenhum outro arquivo de teste; ${suiteInteira ? rodar : comando ? `rode SÓ isto, uma vez: \`${comando}\`` : `rode SÓ ${arquivosDoTesteDecidido(decidido).map((a) => `\`${a}\``).join(', ')}, uma vez`}. Nunca a suíte nem um --filter largo (a plataforma roda a área depois de você; vermelho novo volta para você). Exceção: a fixture de OUTRO teste que deixou de compilar porque um tipo que você mudou ganhou campo — ajuste-a, sem caso novo (a verificação do projeto cobra).`
      : `Escreva SÓ este caso${decidido.situacao === 'novo' ? ` (arquivo novo: \`${decidido.arquivo}\`)` : ` (no arquivo que já existe: \`${decidido.arquivo}\`)`} — nenhum outro caso, nenhum outro arquivo de teste; ${rodar}. Nunca a suíte nem um --filter largo (a plataforma roda a área depois de você; vermelho novo volta para você). Exceção: a fixture de OUTRO teste que deixou de compilar porque um tipo que você mudou ganhou campo — ajuste-a, sem caso novo (a verificação do projeto cobra).`
  return (
    (decidido.validacaoDeServidor ? `\n\n**Validação do arquivo de servidor desta fase** (o techlead a decidiu; rode-a depois do teste e relate a saída): \`${decidido.validacaoDeServidor}\`` : '') +
    `\n\n**O teste desta fase** (decidido pelo techlead): arquivo \`${decidido.arquivo}\` · caso \`${decidido.caso}\` · situação: ${decidido.situacao === 'ja-coberto' ? 'já coberto' : decidido.situacao === 'sem-suite' ? 'repositório sem suíte' : decidido.situacao === 'sem-teste' ? 'fase sem teste' : decidido.situacao}. Por que não é redundante: ${decidido.redundancia.trim()}\n${corpo}\n` +
    // 15/11 (avaliação de 14/11, 4.1): o plano citava outro arquivo; o dev lê o porquê em vez de parar em dúvida.
    (decidido.foraDoPlano?.trim() ? `O plano cita outro arquivo de teste; o techlead decidiu este porque: ${decidido.foraDoPlano.trim()}\n` : '') +
    `Prova, log de comando (\`| tee\`, \`> arquivo\`) e script descartável vão em \`${pastaDeProvas}\` (caminho absoluto) — nunca em outra pasta de ~/atividades nem em /tmp; o envelope recusa o comando inteiro.`
  )
}

/** Os números de fase que um texto cita: "fase 2", "fases 1 e 3", "fases 2 a 4", "fase 2-3". */
export function fasesCitadasNoTexto(texto: string): number[] {
  const numeros = new Set<number>()
  for (const m of texto.matchAll(/\bfases?\s+(\d+(?:\s*(?:,|;|e|ou|a|até|-|–)\s*\d+)*)/gi)) {
    const grupo = m[1]!
    for (const r of grupo.matchAll(/(\d+)\s*(?:a|até|-|–)\s*(\d+)/gi)) {
      const de = Number(r[1])
      const ate = Number(r[2])
      for (let n = de; n <= ate && n - de <= 20; n++) numeros.add(n)
    }
    for (const n of grupo.match(/\d+/g) ?? []) numeros.add(Number(n))
  }
  return [...numeros]
}

/** O que separa, no pedido do dev, a instrução do plano do texto que o techlead passou em `executar_fase.instrucao` no primeiro disparo. */
export const ROTULO_DO_AJUSTE_DO_TECHLEAD = 'Ajuste do techlead para esta execução (no que divergir do texto acima, vale o ajuste):'

/** A instrução manda o dev ao plano ("como o plano manda", "conforme o plano", "o item 3 do plano")? O dev não tem o plano: só o que vai no pedido. */
export function instrucaoApontaParaOPlano(instrucao: string): boolean {
  return (
    /\b(?:como|conforme|segundo|igual\s+a?o?|seguindo|siga)\s+(?:est[aá]\s+n)?o\s+plano\b/i.test(instrucao) ||
    /\bo\s+plano\s+(?:manda|pede|define|diz|descreve|lista|aprovado)\b/i.test(instrucao) ||
    /\b(?:instru[cç][aã]o|passos?|itens?|item|casos?)\s+(?:\d+\s+)?d[oa]\s+plano\b/i.test(instrucao)
  )
}

/**
 * 17/11 (REIN, Web por base, fase 2): o techlead abriu a fase com `instrucao: "Faça a fase 2 como o plano manda. Testes: …"`. A `instrucao`
 * SUBSTITUÍA a do plano (`instrucao ?? fase.instrucao`), o dev não tem o plano e fez a fase só com a parte dos testes: três dos quatro achados
 * do review final e uma fase de correção vieram daí. No PRIMEIRO disparo de uma fase o texto do techlead é um AJUSTE ao plano, nunca o
 * substituto: o dev recebe a instrução do plano e, depois dela, o ajuste, com a regra de que o ajuste vale no que divergir. Fica de fora o
 * ajuste que já traz o plano (o techlead o copiou). Na reexecução vale o que valia (o texto novo substitui; `blocoJaDecididoParaODev` devolve
 * o plano quando o texto é complemento ou aponta para ele). Pura.
 */
export function instrucaoDoPrimeiroDisparo(doPlano: string, doTechlead: string | undefined): { instrucao: string; comOPlano: boolean } {
  const plano = (doPlano ?? '').trim()
  const ajuste = (doTechlead ?? '').trim()
  if (!ajuste) return { instrucao: doPlano, comOPlano: false }
  const compacta = (t: string): string => t.replace(/\s+/g, ' ').trim()
  if (!plano || compacta(ajuste).includes(compacta(plano).slice(0, 160))) return { instrucao: ajuste, comOPlano: false }
  return { instrucao: `${plano}\n\n${ROTULO_DO_AJUSTE_DO_TECHLEAD}\n${ajuste}`, comOPlano: true }
}

/**
 * 15/11 (avaliação de 14/11, 3.1 e 4.1): o que já foi decidido e o dev não deve perguntar de novo, no pedido dele. (a) Os comentários do Jean
 * ainda em aberto (`cj-N`) que citam a fase, ou que são do ok do plano e não citam outra fase; o comentário do ok do plano chegava ao
 * techlead e à QA mas não ao dev (A2: ele parou com exatamente a dúvida que o cj-4 respondia). (b) A instrução da fase no plano, quando o
 * pedido não a leva (o techlead reexecutou com um complemento em \`instrucao\`, que a substitui): o mecanismo que o plano define.
 * \`''\` quando não há nada a dizer — o pedido sai como antes.
 */
export function blocoJaDecididoParaODev(
  atividade: Pick<Atividade, 'comentariosDoJean'>,
  fase: Pick<Fase, 'numero' | 'instrucao' | 'instrucaoDoPlano'>,
  instrucaoEnviada: string
): string {
  const linhas: string[] = []
  for (const c of (atividade.comentariosDoJean ?? []).filter((x) => !x.atendido)) {
    const citadas = fasesCitadasNoTexto(c.texto)
    const doOkDoPlano = c.gate === 'gate-plano' || /\bplano\b/i.test(c.cartao)
    if (citadas.length ? !citadas.includes(fase.numero) : !doOkDoPlano) continue
    linhas.push(`- ${c.id} (Jean, ${c.cartao.slice(0, 60)}): "${c.texto.replace(/\s+/g, ' ').trim().slice(0, 500)}"`)
    if (linhas.length >= 6) break
  }
  const plano = (fase.instrucaoDoPlano ?? fase.instrucao ?? '').trim()
  const compacta = (t: string): string => t.replace(/\s+/g, ' ').trim()
  // Só o COMPLEMENTO ("corrija: …", "escreva também: …", o que julgar_fase manda) tira o plano do pedido sem querer. A instrução inteira nova (depois de
  // uma triagem, por exemplo) é decisão posterior ao plano: repetir o plano ao lado dela a contradiria.
  // 17/11 (REIN, Web por base): a instrução que MANDA o dev ao plano ("faça a fase como o plano manda") também precisa dele ao lado: o dev não o tem.
  const ehComplemento = /^\s*(corrija|corrigir|escreva também|ajuste|complemento)\b/i.test(instrucaoEnviada) || instrucaoApontaParaOPlano(instrucaoEnviada)
  const levaOPlano = !plano || !ehComplemento || compacta(instrucaoEnviada).includes(compacta(plano).slice(0, 160))
  if (!linhas.length && levaOPlano) return ''
  return (
    '\n\n**Já decidido (não pergunte de novo)**\n' +
    (linhas.length ? `Decisões do Jean nos cartões, ainda em aberto — cumpra:\n${linhas.join('\n')}\n` : '') +
    (levaOPlano ? '' : `O que o plano aprovado define para esta fase (o pedido acima o complementa, não o troca):\n${plano.slice(0, 1500)}${plano.length > 1500 ? ' […]' : ''}\n`)
  )
}

/** Teto do bloco da evidência de prova no pedido do dev: o que a prova achou, não o relato inteiro dela. */
export const TETO_DA_EVIDENCIA_DA_PROVA = 1800
const TETO_POR_EVIDENCIA_DA_PROVA = 900

/**
 * 15/11 (rodada 4 da REIN, item 2): a fase 2 (Api) escreveu o PUT com só `observacao`, sem o envelope que as fases de prova (ambiente) tinham
 * acabado de provar; o defeito só apareceu na conferência no teste05 e virou a fase 10. A evidência registrada por fase de ambiente já fechada
 * e ANTERIOR (a linha da fase e, se houver, o `evidencia-fase<N>.txt` de registrar_evidencia) entra no pedido do dev das fases de código que vêm
 * depois: "Evidência da prova (fase N): …". As duas mais recentes, com teto. `''` quando não há nada.
 */
export function blocoDaEvidenciaDaProvaParaODev(
  atividade: Pick<Atividade, 'fases' | 'pasta'>,
  fase: Pick<Fase, 'numero' | 'tipo' | 'documentacao' | 'so_comentario' | 'medicao'>
): string {
  const provas = evidenciasDaProvaDeFasesAnteriores(atividade, fase)
  if (!provas.length) return ''
  let sobra = TETO_DA_EVIDENCIA_DA_PROVA
  const linhas: string[] = []
  for (const x of provas) {
    const t = x.texto.slice(0, Math.min(TETO_POR_EVIDENCIA_DA_PROVA, sobra))
    if (t.length < 20) break
    sobra -= t.length
    linhas.push(`Evidência da prova (fase ${x.numero}): ${t}${x.texto.length > t.length ? ' […]' : ''}`)
  }
  if (!linhas.length) return ''
  return `\n\n**O que a prova já mostrou (fases de ambiente anteriores)** — escreva o código para o que ela provou, não para um corpo ou rota mais simples:\n${linhas.join('\n')}\n`
}

/**
 * As (até duas) evidências de fases de ambiente JÁ fechadas e ANTERIORES à fase de código: a linha da fase e o `evidencia-fase<N>.txt`.
 * `[]` para a fase de ambiente, de documentação, só-comentário ou medição. Usada pelo pedido do dev e pelo aviso de `decidir_teste` (1.7).
 */
export function evidenciasDaProvaDeFasesAnteriores(
  atividade: Pick<Atividade, 'fases' | 'pasta'>,
  fase: Pick<Fase, 'numero' | 'tipo' | 'documentacao' | 'so_comentario' | 'medicao'>
): Array<{ numero: number; texto: string }> {
  if (fase.tipo === 'ambiente' || fase.documentacao || fase.so_comentario || fase.medicao) return []
  const compacta = (t: string): string => t.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
  const provas = atividade.fases
    .filter((f) => f.tipo === 'ambiente' && f.estado === 'ok' && f.numero < fase.numero)
    .sort((x, y) => x.numero - y.numero)
    .map((f) => {
      let texto = (f.evidencia ?? '').trim()
      try {
        const arq = join(atividade.pasta, `evidencia-fase${f.numero}.txt`)
        if (existsSync(arq)) {
          const doArquivo = compacta(readFileSync(arq, 'utf8'))
          if (doArquivo && !texto.includes(doArquivo.slice(0, 80))) texto = `${texto}${texto ? '\n' : ''}${doArquivo}`
        }
      } catch {
        // arquivo ilegível: fica a linha da fase
      }
      return { numero: f.numero, texto: compacta(texto) }
    })
    .filter((x) => x.texto.length >= 20)
    .slice(-2)
  return provas
}

/**
 * 15/11 (avaliação de 14/11, 1.7): `decidir_teste` de uma fase de código com evidência de prova de fase de ambiente anterior. Na R5 o pedido do dev
 * trouxe "envelope do legado exige flfj, codpais…" e mesmo assim o PUT saiu sem todos os campos: o teste decidido não os cobria, ele passou, e quem pegou
 * foi o techlead lendo o diff. Aviso forte (não recusa) quando nenhum caso decidido nem a `redundancia` cita o que a prova mostrou. `''` sem evidência
 * ou quando o texto da decisão a cita (ao menos 2 termos próprios da evidência) ou remete à prova ("prova da fase N", "evidência").
 */
const PALAVRAS_COMUNS_DA_EVIDENCIA = new Set(
  ('com sem que para por uma uns mais como esta este essa esse isso aqui onde quando depois antes entre sobre ainda todo toda todos todas fase fases prova provas ' +
    'legado corpo campo campos linha lida inteira envelope obrigatorio obrigatorios exige exigiu aceitou aceita recusou recusa gravada gravou grava chamada ' +
    'resposta retorno status teste testes passou falhou igual mesmo mesma depois ficou fica foram sendo tinha tinham cliente clientes json valor valores ' +
    'select resultado saida erro erros rota rotas post put patch delete get http').split(' ')
)

function termosDaEvidencia(texto: string): string[] {
  const sem = texto.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  const termos = sem.match(/[a-z][a-z0-9_]{3,}/g) ?? []
  return [...new Set(termos.filter((t) => !PALAVRAS_COMUNS_DA_EVIDENCIA.has(t)))]
}

export function avisoDaEvidenciaSemCasoNoTesteDecidido(
  atividade: Pick<Atividade, 'fases' | 'pasta'>,
  fase: Pick<Fase, 'numero' | 'tipo' | 'documentacao' | 'so_comentario' | 'medicao'>,
  decisao: { caso: string; outros?: ReadonlyArray<{ caso: string }>; redundancia: string; situacao: string }
): string {
  if (decisao.situacao === 'sem-teste' || decisao.situacao === 'sem-suite' || decisao.situacao === 'migra-testes') return ''
  const provas = evidenciasDaProvaDeFasesAnteriores(atividade, fase)
  if (!provas.length) return ''
  if (/evid[êe]ncia|prova da fase|prova da \d|fase \d+ (?:provou|mostrou)/i.test(decisao.redundancia)) return ''
  const doTexto = new Set(termosDaEvidencia(`${decisao.caso} ${(decisao.outros ?? []).map((o) => o.caso).join(' ')} ${decisao.redundancia}`))
  const faltando: Array<{ numero: number; texto: string }> = []
  for (const p of provas) {
    const termos = termosDaEvidencia(p.texto)
    if (!termos.length) continue
    const citados = termos.filter((t) => doTexto.has(t)).length
    if (citados < Math.min(2, termos.length)) faltando.push(p)
  }
  if (!faltando.length) return ''
  const resumo = (t: string): string => (t.length > 450 ? `${t.slice(0, 450)} […]` : t)
  return (
    `⚠ A prova ${faltando.length > 1 ? 'das fases' : 'da fase'} ${faltando.map((p) => p.numero).join(' e ')} mostrou isto, e nenhum caso decidido nem a "redundancia" o cita:\n` +
    `${faltando.map((p) => `- fase ${p.numero}: ${resumo(p.texto)}`).join('\n')}\n` +
    'Inclua um caso que trave isso (em "outros_casos", por exemplo: o corpo da chamada leva os campos que a prova mostrou) e chame decidir_teste de novo, ou diga em "redundancia" por que não precisa (cite a prova). Na rodada 5 da REIN o dev recebeu essa evidência no pedido, mandou o PUT sem os campos, o teste passou e só a leitura do diff pegou.'
  )
}

/** Grava `fases[N].testeDecidido` no `plano.json` sem passar pelo validador (que não conhece o campo): leitura crua, escrita atômica. */
export function gravarTesteDecididoNoPlano(pastaDaAtividade: string, numero: number, decidido: TesteDecidido): { ok: boolean; erro?: string } {
  const caminho = join(pastaDaAtividade, ARQUIVO_PLANO_JSON)
  try {
    if (!existsSync(caminho)) return { ok: false, erro: 'não há plano.json nesta atividade' }
    const plano = JSON.parse(readFileSync(caminho, 'utf8')) as { fases?: Array<{ numero?: unknown; testeDecidido?: unknown }> }
    const fase = (plano.fases ?? []).find((f) => f.numero === numero)
    if (!fase) return { ok: false, erro: `a fase ${numero} não está no plano.json` }
    fase.testeDecidido = decidido
    escreverAtomico(caminho, JSON.stringify(plano, null, 2) + '\n')
    return { ok: true }
  } catch (err) {
    return { ok: false, erro: String((err as Error)?.message ?? err) }
  }
}

/** 14/11 (ponto 5): os problemas da decisão de teste numa recusa só — um vira a frase de sempre; mais de um, lista numerada. */
function recusaDaDecisao(problemas: readonly string[], ultimo?: string): Resposta {
  // 16/11 (rodada 8, item 3): a mesma frase por item de `outros_casos` virava "3 problemas"; a repetição sai antes de numerar.
  const todos = [...new Set(ultimo ? [...problemas, ultimo] : [...problemas])]
  if (todos.length === 1) return recusa(todos[0]!)
  return recusa(`${todos.length} problemas nesta decisão, de uma vez — corrija todos e chame de novo:\n${todos.map((p, i) => `${i + 1}. ${p}`).join('\n')}`)
}

/**
 * 15/11 (avaliação de 14/11, 4.3): `decidir_teste` com `so_nomes: true` — troca SÓ o nome dos casos de um teste já decidido (mesmo arquivo, mesma
 * quantidade, mesma ordem), com a fase em curso ou em julgamento. Na atividade 2 o techlead decidiu nomes `test_*` num arquivo Pest (`it('…')`);
 * o julgar_fase recusou, o decidir_teste recusou por "em curso" e a saída foi reprovar uma fase certa e rodar uma tentativa só para trocar o nome.
 */
function corrigirSoOsNomes(
  ctx: ContextoDeAgentes,
  a: Atividade,
  fase: Fase,
  args: { numero: number; arquivo: string; caso: string; comando?: string; outros_casos?: { arquivo?: string; caso: string }[] },
  ganchos: GanchosDaDecisaoDeTeste
): Resposta {
  const atual = fase.testeDecidido
  if (!atual) return recusa(`so_nomes corrige o nome dos casos de um teste JÁ decidido, e a fase ${args.numero} não tem: decida o teste inteiro (sem so_nomes).`)
  if (fase.estado === 'ok') return recusa(`a fase ${args.numero} ("${fase.nome}") já está concluída — não há nome a corrigir.`)
  if (ehSituacaoSemCorredor(atual.situacao) || atual.situacao === 'migra-testes') return recusa(`so_nomes é para os casos de um teste (novo | estendido | ja-coberto); a fase ${args.numero} está como "${atual.situacao}".`)
  const arquivo = args.arquivo.trim().replace(/\\/g, '/').replace(/^\.\//, '')
  if (caminhoNormal(arquivo) !== caminhoNormal(atual.arquivo)) {
    return recusa(`so_nomes não troca de arquivo: a fase ${args.numero} decidiu \`${atual.arquivo}\` e veio "${arquivo}". Para trocar o arquivo, decida de novo (a fase precisa estar pendente).`)
  }
  const novosOutros = args.outros_casos ?? []
  const antigosOutros = atual.outros ?? []
  if (novosOutros.length !== antigosOutros.length) {
    return recusa(`so_nomes mantém a quantidade de casos: a decisão tem ${antigosOutros.length + 1} e vieram ${novosOutros.length + 1}. Liste os ${antigosOutros.length} de "outros_casos" na mesma ordem, só com o nome corrigido.`)
  }
  const problemas: string[] = []
  const pasta = ganchos.pastaDaFase(fase)
  const nomes = [{ arquivo: atual.arquivo, caso: args.caso.trim() }, ...novosOutros.map((o, i) => ({ arquivo: antigosOutros[i]!.arquivo, caso: o.caso.trim() }))]
  nomes.forEach((n, i) => {
    const rotulo = i === 0 ? 'caso' : `outros_casos[${i - 1}]`
    const p = ctx.validarTetos({ caso: n.caso }, { caso: [1, TETOS_DOS_AGENTES.casoDoTeste, 'diga o nome do caso.', 'o nome do caso, não a descrição dele.'] })
    if (p) {
      problemas.push(`${rotulo}: ${p}`)
      return
    }
    const dito = i > 0 ? novosOutros[i - 1]!.arquivo?.trim() : ''
    if (dito && caminhoNormal(dito) !== caminhoNormal(n.arquivo)) problemas.push(`${rotulo}: so_nomes não troca o arquivo do caso (era \`${n.arquivo}\`).`)
    const limpo = n.caso.replace(/^["']|["']$/g, '')
    if (pasta && /\.(php|py|go)$/i.test(n.arquivo) && !/^[A-Za-z_][\w:]*$/.test(limpo) && !ehArquivoPest(pasta, n.arquivo)) {
      problemas.push(`${rotulo}: em ${n.arquivo.split('.').pop()} o caso é o NOME do método/função de teste, sem espaços nem parênteses (veio "${limpo.slice(0, 80)}"). No Pest (tests/Pest.php ou it(…) no arquivo), a descrição vale.`)
    }
  })
  if (problemas.length) return recusaDaDecisao(problemas)
  const { em: _em, tentativa: _tentativa, ...base } = atual
  void _em
  void _tentativa
  const decidido: Omit<TesteDecidido, 'em' | 'tentativa'> = {
    ...base,
    caso: nomes[0]!.caso,
    ...(antigosOutros.length ? { outros: antigosOutros.map((o, i) => ({ ...o, caso: nomes[i + 1]!.caso })) } : {}),
    ...(args.comando?.trim() ? { comando: args.comando.trim() } : {})
  }
  const r = ctx.atividades.gravarTesteDecidido(args.numero, decidido, { soNomes: true })
  if (!r.ok || !r.fase?.testeDecidido) return recusa(r.mensagem)
  const noPlano = gravarTesteDecididoNoPlano(a.pasta, args.numero, r.fase.testeDecidido)
  ctx.emitir({ event: 'teste-decidido', numero: args.numero, arquivo: atual.arquivo, caso: decidido.caso, situacao: atual.situacao, soNomes: true, ...(antigosOutros.length ? { outros: antigosOutros.length } : {}) })
  return sucesso(
    `Nomes dos casos da fase ${args.numero} corrigidos (${nomes.map((n) => `"${n.caso}"`).join(', ')}) em \`${atual.arquivo}\`; arquivo, quantidade, situação e redundância ficam como estavam${noPlano.ok ? '' : ` (plano.json não: ${noPlano.erro})`}. ` +
      `A fase não foi reprovada: ${fase.estado === 'em-curso' ? `julgar_fase ${args.numero} confere o diff contra os nomes novos.` : `executar_fase ${args.numero}.`}`
  )
}

export function decidirTeste(
  ctx: ContextoDeAgentes,
  args: { numero: number; arquivo: string; caso: string; situacao: (typeof SITUACOES_DO_TESTE)[number]; redundancia: string; comando?: string; outros_casos?: { arquivo?: string; caso: string; em_caso_existente?: string }[]; casos_fora?: string; fora_do_plano?: string; so_nomes?: boolean; sem_prova_executada?: string; validacao_de_servidor?: string },
  ganchos: GanchosDaDecisaoDeTeste
): Resposta {
  if (ctx.papelAtual().papel !== 'techlead') return recusa('decidir_teste é do techlead: a Arquiteta que conduz tudo (modo antigo) não decide teste por fase — o campo "teste" do plano manda.')
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa')
  const fase = a.fases.find((f) => f.numero === args.numero)
  if (!fase) return recusa(`não existe a fase ${args.numero} (a atividade tem ${a.fases.length})`)
  if (!faseExigeTesteDecidido(fase)) return recusa(`a fase ${args.numero} ("${fase.nome}") é de ${fase.tipo === 'ambiente' ? 'ambiente' : fase.documentacao ? 'documentação' : 'só-comentário'}: não tem teste a decidir — rode executar_fase direto.`)
  // 17/11: um item de `outros_casos` em texto simples vira `{ caso }` já na entrada, para a herança e as conferências lerem o mesmo formato.
  if (args.outros_casos?.some((o) => typeof (o as unknown) === 'string')) args = { ...args, outros_casos: args.outros_casos.map((o) => (typeof (o as unknown) === 'string' ? { caso: o as unknown as string } : o)) }
  // 15/11 (avaliação de 14/11, 4.3): corrigir SÓ os nomes dos casos já decididos, sem reprovar a fase.
  if (args.so_nomes === true) return corrigirSoOsNomes(ctx, a, fase, args, ganchos)
  // 14/11 (ponto 5 da avaliação da semana): os problemas da decisão voltam juntos, numa recusa só. Na semana de 09/11 foram 81 recusas
  // do decidir_teste em 254 chamadas, 18 sequências de duas ou mais, cada uma dizendo um problema.
  const problemas: string[] = []
  const problema = ctx.validarTetos(
    { redundancia: args.redundancia, caso: args.caso },
    {
      redundancia: [3, TETOS_DOS_AGENTES.redundanciaDoTeste, 'diga por que o caso não repete um teste da área, citando o arquivo e o caso que conferiu.', 'uma linha: o teste existente mais próximo e o que este caso prova que ele não prova.'],
      caso: [1, TETOS_DOS_AGENTES.casoDoTeste, 'diga o nome do caso (test_x, ou "it" entre aspas).', 'o nome do caso, não a descrição dele.']
    }
  )
  if (problema) problemas.push(problema)
  // O plano pediu mais casos do que a decisão traz: cada um vira outros_casos, ou o porquê de ficar fora vai em casos_fora.
  const { casos: pedidos, conferencias: conferenciasDoPlano, comArquivo: pedidosComArquivo } = lerCasosDoPlano(fase.teste)
  const decididos = 1 + (args.outros_casos?.length ?? 0)
  // 11/11 (7.4 da REIN): "casos_fora: nenhum: o dev escreve todos os casos do campo teste" passou pela trava acima com UM caso
  // decidido — e o dev recebeu "escreva SÓ este caso", parou em dúvida nas fases 1, 2 e 5 e a triagem abriu uma fase só de testes.
  // "Nenhum fica de fora" é exatamente o caso de listar todos em outros_casos.
  // 16/11 (Api por base, D4): `decidir_teste` foi recusado três vezes seguidas com "o plano da fase N pede 14 casos e a decisão traz 1" e o techlead
  // só repetia a chamada com a lista copiada. Agora os casos do plano que faltam ENTRAM sozinhos em outros_casos (o techlead só escreve o que TIRA, em
  // casos_fora, com o porquê). `casos_fora` que diz "nenhum" (casosForaDizNenhum) é o mesmo pedido de herdar tudo: a herança vale e o texto é descartado.
  const escreve = args.situacao === 'novo' || args.situacao === 'estendido'
  const tiraAlgum = !!args.casos_fora?.trim() && !casosForaDizNenhum(args.casos_fora)
  let herdados: string[] = []
  /** 17/11: o arquivo em que o plano põe cada caso herdado (a chave é o texto herdado). */
  const lugarNoPlano = new Map<string, CasoDoPlano>()
  // 17/11 (REIN, Web por base, fase 1 reaberta por um recado do Jean): a fase que JÁ passou e foi reaberta tem os casos do plano escritos; a decisão
  // nova é só a do que a reabertura pede. Herdar a lista do plano punha os sete casos antigos (e as conferências) no arquivo do teste novo.
  const reaberta = (fase.reaberturas?.length ?? 0) > 0
  if (escreve && pedidos.length > decididos && !tiraAlgum && !reaberta) {
    // Por CONTEÚDO (não por posição: decidir o 3º caso do plano não pode sumir com o 1º e duplicar o 3º): herda todo caso do plano que não coincide com um
    // já decidido (texto sem caixa, acento nem pontuação; igual ou um contém o outro). Na dúvida herda: duplicata é inofensiva, caso perdido não.
    // 17/11: a comparação é por coincidência de texto OU de trechos entre crases OU de palavras (`pontuarCoincidenciaDeCaso`), um decidido para um caso do
    // plano. O `caso` de cada item de `outros_casos` é o texto que vale (o esquema é `{ arquivo?, caso, em_caso_existente? }`).
    const jaDecididos = [args.caso, ...(args.outros_casos ?? []).map(textoDoOutroCaso)].filter((c) => !!SEM_ACENTO(c))
    const semPar = casosDoPlanoSemPar(pedidos, jaDecididos)
    herdados = semPar.map((c) => c.replace(/\s+/g, ' ').trim().slice(0, TETOS_DOS_AGENTES.casoDoTeste))
    semPar.forEach((c, i) => {
      const doPlano = pedidosComArquivo.find((x) => x.caso === c)
      if (doPlano?.arquivo && !lugarNoPlano.has(herdados[i]!)) lugarNoPlano.set(herdados[i]!, doPlano)
    })
    // 17/11: a decisão traz quase todos os casos do plano (no máximo 1 a menos) e mesmo assim sobram vários "sem par": o techlead parafraseou além do
    // que a comparação alcança. Somar esses "faltantes" aos trazidos estourava o teto com uma conta que não faz sentido ("pede 13, traz 12, herdar 12
    // passaria de 15"). Aí a recusa nomeia os casos não reconhecidos e pede o que resolve: casos_fora ou o texto do caso corrigido.
    if (decididos >= pedidos.length - 1 && herdados.length > Math.max(1, pedidos.length - decididos)) {
      const lista = semPar.slice(0, 3).map((c) => `"${c.replace(/\s+/g, ' ').trim().slice(0, 110)}"`).join('; ')
      problemas.push(
        `o plano da fase ${args.numero} pede ${pedidos.length} casos e a decisão traz ${decididos}, mas não reconheci na decisão ${semPar.length === 1 ? 'este caso' : `${semPar.length} casos`} do plano: ${lista}${semPar.length > 3 ? `; e mais ${semPar.length - 3}` : ''}. ` +
          `Se algum já está na decisão com outras palavras, reescreva o "caso" dele usando o trecho do plano (o comando entre crases); se ficam de fora, diga em "casos_fora" quais e por quê (já cobertos por outro teste, juntados num caso só).`
      )
      herdados = []
    } else if ((args.outros_casos?.length ?? 0) + herdados.length > MAX_OUTROS_CASOS) {
      problemas.push(
        `o plano da fase ${args.numero} pede ${pedidos.length} casos e a decisão traz ${decididos}; herdar os ${herdados.length} que faltam passaria do teto de ${MAX_OUTROS_CASOS} casos extras por decisão. ` +
          `Diga em "casos_fora" quais ficam de fora e por quê (já cobertos por outro teste, juntados num caso só), ou liste em "outros_casos" os que cabem e deixe o resto para outra fase.`
      )
      herdados = []
    }
  }
  // 17/11 (REIN, Web por base): o techlead escreveu "Ctrle7Web/src/componentes/X.test.ts" numa fase do repositório Ctrle7Web. O caminho é relativo ao
  // repositório da fase: o nome dele na frente sai (a menos que exista mesmo uma pasta com esse nome lá dentro).
  const semORepositorio = (caminho: string): string => semPrefixoDoRepositorio(caminho, fase.repositorio, ganchos.pastaDaFase(fase))
  const arquivo = semORepositorio(args.arquivo.trim().replace(/\\/g, '/').replace(/^\.\//, ''))
  if (!arquivo || /^\//.test(arquivo) || /^[a-z]:/i.test(arquivo) || arquivo.split('/').includes('..')) {
    return recusaDaDecisao(problemas, `"arquivo" precisa ser um caminho RELATIVO ao repositório da fase (ex.: tests/Feature/OsPendenciaTest.php), sem "..": veio "${args.arquivo}".`)
  }
  if (!ehSituacaoSemCorredor(args.situacao) && args.situacao !== 'migra-testes' && !ehArquivoDeTeste(arquivo)) {
    problemas.push(`"${arquivo}" não parece um arquivo de teste (tests/, testes/, *.test.*, *.spec.*, *Test.php, *_test.go, test_*.py): o teste da fase mora num arquivo de teste. Se a fase NÃO tem teste a escrever (medição, script descartável em provas/, build), a situação é "sem-teste".`)
  }
  const pasta = ganchos.pastaDaFase(fase)
  if (!pasta) return recusaDaDecisao(problemas, `a fase ${args.numero} não diz em qual repositório trabalha ("${fase.repositorio ?? ''}") — num projeto com vários, redefina ou acrescente a fase com "repositorio" antes de decidir o teste.`)
  // Rodada 1 da REIN (28/10): em PHP (phpunit), Python e Go o caso é o NOME do método/função — uma descrição com espaços e
  // parênteses vira um `--filter` que não acha teste nenhum. Em jest/vitest/node o `it("…")` é texto livre, e passa.
  // PENDENCIAS-V3 1.23 (AX, P2b da REIN, 29/10): no Pest o caso É a descrição (`it('passa por toda rota da API no roteiro')`) e
  // o "ja-coberto" exige o texto como está no arquivo — a regra do nome de método recusava os dois jeitos (4 recusas na fase 25).
  // Pest: `tests/Pest.php` no repositório, ou o arquivo com `it(`/`test(` na coluna zero.
  const casoLimpo = args.caso.trim().replace(/^["']|["']$/g, '')
  if (!ehSituacaoSemCorredor(args.situacao) && args.situacao !== 'migra-testes' && /\.(php|py|go)$/i.test(arquivo) && !/^[A-Za-z_][\w:]*$/.test(casoLimpo) && !ehArquivoPest(pasta, arquivo)) {
    problemas.push(`"caso" em ${arquivo.split('.').pop()} é o NOME do método/função de teste (ex.: test_pendencia_no_cabecalho, testBuscaPendencia), sem espaços nem parênteses — veio "${casoLimpo.slice(0, 80)}". A descrição do que ele prova vai em "redundancia". (No Pest, com tests/Pest.php ou it(…) no arquivo, a descrição vale.)`)
  }
  const existe = existsSync(join(pasta, arquivo))
  const extras = ganchos.extras(pasta)
  let semProvaDeclarada: string | null = null
  let arquivosDeServidorDaDeclaracao: string[] = []
  if (args.situacao === 'sem-suite') {
    if (ehArquivoDeTeste(arquivo)) problemas.push(`"sem-suite" é para repositório SEM suíte: "arquivo" é o arquivo de CÓDIGO que a fase prova, não um arquivo de teste (veio "${arquivo}"). Se o repositório tem suíte, a situação é novo | estendido | ja-coberto — ou "sem-teste", quando a fase não tem teste a escrever.`)
    // BA: a Ctrle7Api declara o docker de teste e mesmo assim foi "sem-suite" três vezes — a situação é do repositório, não da fase.
    if (extras.length) problemas.push(`"sem-suite" é para repositório SEM suíte, e este declara comando de teste no ambientes.json (${extras.map((e) => `\`${e.slice(0, 60)}${e.length > 60 ? '…' : ''}\``).join(', ')}). Se a FASE não tem teste a escrever (medição, script descartável em provas/, build), a situação é "sem-teste": nenhum corredor roda, e "comando" pode ser uma leitura que o harness anexa.`)
    if (args.comando?.trim() && !COMANDO_SO_DE_SINTAXE.test(args.comando.trim())) problemas.push(`em "sem-suite" o "comando" é só a checagem de sintaxe: \`php -l <arquivo>\`, um ou mais encadeados por && (veio "${args.comando.trim().slice(0, 120)}"). Sem suíte não há corredor a rodar: a prova da fase é o comoProvar e o relato do dev em provas/.`)
  }
  if (args.situacao === 'sem-teste') {
    if (ehArquivoDeTeste(arquivo)) problemas.push(`"sem-teste" é para fase SEM teste a escrever: "arquivo" é o que a fase produz ou prova (o script em provas/, o dist/, o arquivo de código), não um arquivo de teste (veio "${arquivo}"). Se há teste a escrever ou a rodar, a situação é novo | estendido | ja-coberto.`)
    const cmd = args.comando?.trim()
    // 16/11 (A2): um comando que EXECUTA uma validação de servidor (nginx -t, docker compose config, sh -n…) também vale em "sem-teste".
    if (cmd && !ehComandoDeLeituraDaFase(cmd) && !ehComandoQueValidaServidor(cmd)) problemas.push(`em "sem-teste" o "comando" é uma LEITURA que o harness roda ao fim e anexa ao pacote — cat, grep, ls, wc, md5sum, php -l, git status… (veio "${cmd.slice(0, 120)}"), ou uma validação que executa (nginx -t, docker compose config, sh -n). Nenhum corredor roda numa fase sem teste; o que prova a fase é o comoProvar e o relato em provas/.`)
  }
  if (args.situacao === 'migra-testes' && !args.comando?.trim()) {
    problemas.push('em "migra-testes" o "comando" é obrigatório: não há caso novo, então o que prova a fase é o comando — a suíte inteira do repositório (ex.: `php artisan test`) ou um filtro dela.')
  }
  // 16/11 (Api por base, A2): fase que toca arquivo de configuração de servidor não fecha com leitura, em QUALQUER situação. O nginx do ddev (C12) foi aprovado
  // "lido, não executado" e estava quebrado (um `nginx -t` pegava em 30 s); o `.conf` nasceu na fase 3, cuja decisão era de situação COM teste (C7MigrarTest).
  // Os arquivos vêm do que se sabe agora: o arquivo decidido, a instrução e o teste do plano, o que a tentativa anterior tocou. A validação é o `comando`
  // em sem-teste (o harness o roda) e `validacao_de_servidor` nas outras (o dev a roda, junto do teste; o harness não a roda).
  {
    const doServidor = arquivosDeServidorDaFase({ arquivo, instrucao: fase.instrucao, teste: fase.teste, arquivosTocados: fase.arquivosTocados })
    const ehSemTeste = args.situacao === 'sem-teste'
    const validacaoDeServidor = args.validacao_de_servidor?.trim()
    if (validacaoDeServidor && !ehComandoQueValidaServidor(validacaoDeServidor)) {
      problemas.push(`"validacao_de_servidor" precisa ser UM comando que executa a validação (nginx -t, docker compose config, sh -n, php -l…), sem cauda de shell: veio \`${validacaoDeServidor.slice(0, 120)}\`.`)
    }
    const validacao = problemaDaValidacaoDoServidor({
      arquivos: doServidor,
      comando: ehSemTeste ? args.comando?.trim() : validacaoDeServidor,
      campo: ehSemTeste ? 'comando' : 'validacao_de_servidor',
      semProvaExecutada: args.sem_prova_executada
    })
    if (validacao.problema) problemas.push(validacao.problema)
    semProvaDeclarada = validacao.declaracao
    arquivosDeServidorDaDeclaracao = doServidor
  }
  if (args.situacao === 'novo' && existe) problemas.push(`\`${arquivo}\` JÁ existe no repositório: se o caso é novo nele, a situação é "estendido"; se o caso já existe, "ja-coberto".`)
  if (args.situacao !== 'novo' && !ehSituacaoSemCorredor(args.situacao) && args.situacao !== 'migra-testes' && !existe) problemas.push(`\`${arquivo}\` não existe no repositório (${pasta}): "${args.situacao}" exige um arquivo que já existe — confira o caminho, ou declare "novo".`)
  if (args.situacao === 'ja-coberto') {
    const casos = casosDoArquivoDeTeste(join(pasta, arquivo))
    const nome = args.caso.trim().replace(/^["']|["']$/g, '')
    if (casos.length && !casos.some((c) => c === nome || c.includes(nome) || nome.includes(c))) {
      problemas.push(`"ja-coberto" exige um caso que JÁ existe em \`${arquivo}\`, e "${args.caso}" não está entre os reconhecidos: ${casos.slice(0, 12).join(', ')}${casos.length > 12 ? ` (+${casos.length - 12})` : ''}. Cite o caso como está no arquivo, ou declare "estendido".`)
    }
  }
  if (!ehSituacaoSemCorredor(args.situacao) && args.comando?.trim() && !comandoDeTesteParaRodar(args.comando.trim(), extras, pasta)) {
    problemas.push(
      `"comando" precisa ser um comando de teste aceito pelo repositório — um corredor comum (php artisan test, npm test, npx vitest run, npx jest, pytest, go test…) ou um declarado no ambientes.json${extras.length ? ` (${extras.map((e) => `\`${e}\``).join(', ')})` : ''}, sem cauda de shell: veio \`${args.comando}\`. Omita "comando" para a ferramenta montar corredor + arquivo + caso.`
    )
  }
  // BM: os outros casos da mesma fase. Só caso a ESCREVER (novo/estendido): "ja-coberto" já roda o que existe, e sem corredor
  // não há caso. Arquivo de cada um passa pelas mesmas regras do principal (relativo, de teste, existente quando não é o principal).
  const outros: { arquivo: string; caso: string; emCasoExistente?: boolean; ou?: string[] }[] = []
  for (const [i, o] of (args.outros_casos ?? []).entries()) {
    if (args.situacao !== 'novo' && args.situacao !== 'estendido') { problemas.push(args.situacao === 'migra-testes' ? '"outros_casos" não existe em "migra-testes": não há caso novo a listar; o que a fase muda vai na instrução e o que prova vai em "comando".' : `"outros_casos" é só para novo/estendido (casos a escrever); em "${args.situacao}" decida um caso só.`); continue }
    const caso = o.caso.trim()
    const problemaDoCaso = ctx.validarTetos({ caso }, { caso: [1, TETOS_DOS_AGENTES.casoDoTeste, 'diga o nome do caso.', 'o nome do caso, não a descrição dele.'] })
    if (problemaDoCaso) { problemas.push(`outros_casos[${i}]: ${problemaDoCaso}`); continue }
    // 16/11 (rodada 8, item 2): `em_caso_existente` é o arquivo do teste que já existe e ganha a asserção; vale como o "arquivo" do caso.
    const emExistente = semORepositorio(o.em_caso_existente?.trim().replace(/\\/g, '/').replace(/^\.\//, '') ?? '') || undefined
    if (emExistente && o.arquivo?.trim() && semORepositorio(o.arquivo.trim().replace(/\\/g, '/').replace(/^\.\//, '')) !== emExistente) {
      problemas.push(`outros_casos[${i}]: "arquivo" (\`${o.arquivo.trim()}\`) e "em_caso_existente" (\`${emExistente}\`) divergem: com em_caso_existente o arquivo é ele; tire o "arquivo".`)
      continue
    }
    const arq = semORepositorio((emExistente || o.arquivo?.trim() || arquivo).replace(/\\/g, '/').replace(/^\.\//, ''))
    if (/^\//.test(arq) || /^[a-z]:/i.test(arq) || arq.split('/').includes('..')) { problemas.push(`outros_casos[${i}]: "arquivo" precisa ser RELATIVO ao repositório da fase, sem "..": veio "${o.arquivo}".`); continue }
    if (!ehArquivoDeTeste(arq)) { problemas.push(`outros_casos[${i}]: "${arq}" não parece um arquivo de teste.`); continue }
    // 17/11 (fase 3 da REIN): a instrução do plano pedia DOIS arquivos de teste novos e a decisão só podia declarar um (o resto "não existe no repositório"): o techlead
    // declarou um só e o dev parou em dúvida porque a instrução pedia o segundo. Um arquivo novo que o campo `teste` ou a instrução da fase cita é do plano, não invenção do
    // techlead; fora disso a recusa continua.
    if (arq !== arquivo && !existsSync(join(pasta, arq)) && !arquivoEstaNoPlano(arq, [...arquivosDeTesteDoPlano(fase.teste), ...arquivosDeTesteDoPlano(fase.instrucao)])) {
      problemas.push(`outros_casos[${i}]: \`${arq}\` não existe no repositório — o arquivo novo da fase é o de "arquivo"; os outros casos vão nele, num arquivo que já existe ou num arquivo novo que o campo "teste" ou a instrução da fase cita.`)
      continue
    }
    if (caso === casoLimpo && arq === arquivo) continue
    outros.push({ arquivo: arq, caso, ...(emExistente ? { emCasoExistente: true } : {}) })
  }
  // D4: os herdados entram sem repetir um caso já listado. 17/11 (REIN, Web por base): cada um no arquivo em que o PLANO o põe ("Em api/http.test.ts: …"),
  // e não mais todos no arquivo principal da decisão; sem arquivo no plano, ou com um que não achei, fica no principal (e a resposta diz qual não achei).
  const semLugarNoRepositorio = new Map<string, number>()
  for (const caso of herdados) {
    if (caso === casoLimpo || outros.some((o) => o.caso === caso)) continue
    const lugar = arquivoDoCasoHerdado(lugarNoPlano.get(caso), arquivo, outros.map((o) => o.arquivo), (nome) => arquivosDoRepositorioComNome(pasta, nome))
    outros.push({ arquivo: lugar.arquivo, caso, ...(lugar.ou.length ? { ou: lugar.ou } : {}) })
    if (lugar.naoAchado) semLugarNoRepositorio.set(lugar.naoAchado, (semLugarNoRepositorio.get(lugar.naoAchado) ?? 0) + 1)
  }
  // 15/11 (avaliação de 14/11, 4.1): o plano cita os arquivos de teste da fase e o techlead decidiu outro (A2: ClienteLegadoCtrleTest.php contra os
  // dois do plano; A3: useEnderecoDoCliente.test.ts contra useEdicaoComercial.test.ts) — dúvida do dev, teste com contador simulado, [corrige] e
  // uma fase a mais. Arquivo fora do plano só passa com o porquê (`fora_do_plano`), que vai ao diário e ao dev.
  const doPlano = ehSituacaoSemCorredor(args.situacao) || args.situacao === 'migra-testes' ? [] : arquivosDeTesteDoPlano(fase.teste)
  const foraDoPlano = doPlano.length ? [...new Set([arquivo, ...outros.map((o) => o.arquivo)])].filter((f) => !arquivoEstaNoPlano(f, doPlano)) : []
  // Na fase reaberta o arquivo fora do plano não pede `fora_do_plano`: o porquê é o motivo da reabertura, que vai ao dev no lugar dele.
  const motivoForaDoPlano = args.fora_do_plano?.trim() || (reaberta && foraDoPlano.length ? `fase reaberta: ${fase.reaberturas![fase.reaberturas!.length - 1]!.motivo.replace(/\s+/g, ' ').trim()}` : '')
  if (foraDoPlano.length && motivoForaDoPlano.length < 12) {
    problemas.push(
      `o plano da fase ${args.numero} cita ${doPlano.length === 1 ? 'o arquivo de teste' : 'os arquivos de teste'} ${doPlano.map((f) => `\`${f}\``).join(', ')} e a decisão traz ${foraDoPlano.map((f) => `\`${f}\``).join(', ')}. ` +
        'Decida o arquivo do plano; se há motivo para outro (o plano apontou um arquivo que não serve, o caso já mora noutro), diga-o em "fora_do_plano" — vai ao diário e ao dev.'
    )
  }
  if (problemas.length) return recusaDaDecisao(problemas)
  const decidido: Omit<TesteDecidido, 'em' | 'tentativa'> = {
    arquivo,
    caso: args.caso.trim(),
    situacao: args.situacao,
    redundancia: args.redundancia.trim(),
    ...(args.comando?.trim() ? { comando: args.comando.trim() } : {}),
    ...(outros.length ? { outros } : {}),
    ...(tiraAlgum ? { casosFora: args.casos_fora!.trim().slice(0, 600) } : {}),
    ...(foraDoPlano.length ? { foraDoPlano: motivoForaDoPlano.slice(0, 600) } : {}),
    ...(args.validacao_de_servidor?.trim() && args.situacao !== 'sem-teste' ? { validacaoDeServidor: args.validacao_de_servidor.trim() } : {})
  }
  const r = ctx.atividades.gravarTesteDecidido(args.numero, decidido)
  if (!r.ok || !r.fase?.testeDecidido) return recusa(r.mensagem)
  // A2: a declaração do techlead entra na lista da atividade (a do cartão do plano e a do cartão de merge); decidir de novo troca a entrada da fase.
  // 17/11 (CLI de tarefas, fase 4): a declaração era sobre UM arquivo (`Dockerfile`) e o `criterio` gravado foi a lista de tudo o que a fase atende
  // ("C1, C2, C3, C4, C5, C9"). Grava o arquivo, e do critério só os que dependem dele (o texto do critério o cita, ou é o único que a fase atende);
  // sem como saber, o critério fica vazio e o bloco mostra só o arquivo. Máximo de 4 arquivos por declaração.
  if (semProvaDeclarada) {
    const sj = lerSpec(a.pasta)
    const criteriosDaSpec = sj.ok && sj.valor ? sj.valor.criterios : []
    const porArquivo = arquivosDeServidorDaDeclaracao.slice(0, 4).map((f) => ({ arquivo: f, criterio: criteriosQueDependemDoArquivo(f, fase.atende ?? [], criteriosDaSpec).join(', ') }))
    ctx.atividades.registrarSemProvaExecutadaDoTechlead(args.numero, (fase.atende ?? []).join(', '), semProvaDeclarada.slice(0, 600), porArquivo)
  } else ctx.atividades.limparSemProvaExecutadaDoTechlead(args.numero)
  const noPlano = gravarTesteDecididoNoPlano(a.pasta, args.numero, r.fase.testeDecidido)
  const montado = comandoDoTesteDecidido(fase.teste, r.fase.testeDecidido, extras, pasta)
  ctx.emitir({ event: 'teste-decidido', numero: args.numero, arquivo, caso: decidido.caso, situacao: args.situacao, comando: montado.montado, ...(outros.length ? { outros: outros.length } : {}), ...(foraDoPlano.length ? { foraDoPlano: motivoForaDoPlano.slice(0, 300) } : {}) })
  const partes = [
    `${r.mensagem}. Gravado em fases[${args.numero}].testeDecidido${noPlano.ok ? ' (atividade.json e plano.json)' : ` (atividade.json; plano.json não: ${noPlano.erro})`}.`,
    args.situacao === 'sem-teste'
      ? `Fase SEM teste: nenhum corredor roda ao fim dela${montado.montado ? `; o harness roda a leitura \`${montado.montado}\` e anexa a saída ao pacote` : ''}. O que prova a fase é o comoProvar/o campo "teste" do plano e o relato do dev em provas/.`
      : montado.montado
        ? `O comando da fase passa a ser \`${montado.montado}\`${montado.comando !== montado.montado ? ` (roda como \`${montado.comando}\`)` : ''} — o harness o roda ao fim e o dev o recebe; o campo "teste" do plano fica só como o que provar.`
        : `Não reconheci um comando de teste para montar (o plano diz: ${fase.teste.trim().slice(0, 200)}): o harness não vai rodar teste ao fim desta fase — passe \`comando\` em decidir_teste se houver um.`,
    montado.aviso,
    // 15/11 (1.7): a evidência da prova de fase de ambiente anterior sem caso que a cubra — aviso forte, a decisão já está gravada.
    avisoDaEvidenciaSemCasoNoTesteDecidido(a, fase, { caso: args.caso, outros, redundancia: args.redundancia, situacao: args.situacao }),
    semProvaDeclarada ? `Declarado sem prova executada (${semProvaDeclarada.slice(0, 160)}): entra na lista do cartão de merge, com o seu nome.` : '',
    herdados.length
      ? `Herdei ${herdados.length} ${herdados.length === 1 ? 'caso' : 'casos'} do plano que a decisão não trazia (agora em outros_casos, cada um no arquivo em que o plano o põe): ${herdados.map((c, i) => `(${i + 1}) ${c.slice(0, 90)}${outros.find((o) => o.caso === c && o.arquivo !== arquivo) ? ` → \`${outros.find((o) => o.caso === c)!.arquivo}\`` : ''}`).join('; ')}. Para tirar algum, decida de novo com "casos_fora" dizendo quais e por quê.`
      : '',
    semLugarNoRepositorio.size
      ? `O plano põe ${[...semLugarNoRepositorio].map(([nome, n]) => `${n} ${n === 1 ? 'caso' : 'casos'} em \`${nome}\``).join(' e ')}, que não achei no repositório (arquivo novo, ou mais de um com esse nome): ${semLugarNoRepositorio.size === 1 ? 'ficou' : 'ficaram'} em \`${arquivo}\`. Se o lugar é outro, decida de novo com esses casos em outros_casos, cada um com o seu "arquivo".`
      : '',
    reaberta && escreve && pedidos.length > decididos
      ? `Fase reaberta: não herdei os ${pedidos.length} casos do campo "teste" do plano (foram escritos quando a fase passou); a decisão vale só para o que a reabertura pede.`
      : '',
    // 17/11: a conferência listada em "Casos:" não é herdada nem contada (ver `lerCasosDoPlano`); a resposta diz o que ficou de fora, para o techlead não achar que perdeu caso.
    escreve && !reaberta && conferenciasDoPlano.length
      ? `Não herdei ${conferenciasDoPlano.length} ${conferenciasDoPlano.length === 1 ? 'item' : 'itens'} do campo "teste" do plano que ${conferenciasDoPlano.length === 1 ? 'é conferência' : 'são conferência'}, não caso de teste: ${conferenciasDoPlano.map((c) => `"${c.replace(/\s+/g, ' ').slice(0, 70)}"`).join('; ')}.`
      : '',
    foraDoPlano.length ? `Arquivo fora do que o plano cita (${foraDoPlano.map((f) => `\`${f}\``).join(', ')}): "${motivoForaDoPlano.slice(0, 200)}" — o motivo vai ao dev e ao diário.` : '',
    args.situacao === 'ja-coberto'
      ? 'O dev recebe "não escreva teste; o caso já prova; rode só ele".'
      : args.situacao === 'sem-suite'
        ? 'O dev recebe "repositório sem suíte: não crie arquivo de teste; prove pelo comoProvar e pela checagem de sintaxe".'
        : args.situacao === 'migra-testes'
          ? 'O dev recebe "esta fase migra testes: não há caso novo; mexa nos testes que a instrução manda e rode o comando decidido". O julgar_fase não cobra "testes_extras_justificados" nem o caso no diff.'
        : args.situacao === 'sem-teste'
          ? 'O dev recebe "fase sem teste: não crie arquivo de teste nem rode a suíte; prove pelo comoProvar e grave em provas/".'
          : outros.length
            ? `O dev recebe a lista dos ${outros.length + 1} casos ("escreva ESTES casos, todos") e roda só ${arquivosDoTesteDecidido(decidido).length > 1 ? 'esses arquivos' : 'esse arquivo'}, uma vez.`
            : 'O dev recebe "escreva SÓ este caso; rode SÓ este arquivo, uma vez". Se a instrução da fase pede mais de um caso, decida de novo com "outros_casos": com um caso só, o dev escreve um e a fase volta incompleta.',
    `Agora: executar_fase ${args.numero}.`
  ]
  return sucesso(partes.filter(Boolean).join('\n\n'))
}

// ---------------------------------------------------------------------------------------------------------------------
// O pacote de executar_fase (snapshot, resumo, status para o dev, smoke)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Pacote como observação: o `executar_fase` do techlead devolve o resumo do dev, a saída do teste e o `git diff --stat`, e é
 * isso que `julgar_fase` julga. Só conta quando o papel é o do techlead — no modo antigo (a Arquiteta conduz tudo) a trava
 * "não aprova sem ter olhado" continua exigindo `observar_projeto`, que é a decisão de 2026-09-05 que o G.29 não revoga.
 */
export function contarPacoteComoObservacao(ctx: ContextoDeAgentes): void {
  if (ctx.papelAtual().papel === 'techlead') ctx.atividades.registrarObservacao()
}

/** Separa um `git diff` em blocos por arquivo (`diff --git a/X b/Y`); a chave é o caminho DEPOIS. */
function blocosDoDiff(diff: string): Map<string, string> {
  const mapa = new Map<string, string>()
  for (const bloco of diff.split(/(?=^diff --git )/m).filter((b) => b.trim())) {
    const m = /^diff --git a\/(.+?) b\/(.+)$/m.exec(bloco)
    const caminho = m ? m[2] || m[1] : null
    if (caminho) mapa.set(caminho, bloco)
  }
  return mapa
}

/** Os arquivos cujo bloco mudou do snapshot anterior para o atual (fim de linha aparado: a posição do bloco não importa). */
export function arquivosTocadosNaFase(anterior: string, atual: string): string[] {
  const antes = blocosDoDiff(anterior)
  const sem = (s: string): string => s.replace(/\s+$/, '')
  return [...blocosDoDiff(atual)]
    .filter(([caminho, bloco]) => sem(antes.get(caminho) ?? '') !== sem(bloco))
    .map(([caminho]) => caminho)
}

/**
 * Só os blocos dos arquivos que mudaram do snapshot `anterior` para o `atual` — o diff PRÓPRIO de uma documentação feita por
 * `documentar` (`fases/doc-N.diff`, decisão 9 do Jean): o snapshot acumulado da atividade inteira não diria o que o subagente escreveu.
 */
export function blocosTocadosEntreSnapshots(anterior: string, atual: string): string {
  const tocados = new Set(arquivosTocadosNaFase(anterior, atual))
  return [...blocosDoDiff(atual)]
    .filter(([caminho]) => tocados.has(caminho))
    .map(([, bloco]) => (bloco.endsWith('\n') ? bloco : `${bloco}\n`))
    .join('')
}

/**
 * O equivalente do `git diff --stat` calculado do próprio snapshot: o git não mostra arquivo NOVO ainda não adicionado, e o
 * snapshot (`gitDiffHead`) o inclui. Conta linhas `+`/`-` por arquivo, sem as de cabeçalho.
 */
export function statDoDiff(diff: string): string {
  const linhas: string[] = []
  let mais = 0
  let menos = 0
  for (const [caminho, bloco] of blocosDoDiff(diff)) {
    let m = 0
    let n = 0
    let dentroDoHunk = false
    for (const l of bloco.split('\n')) {
      if (l.startsWith('@@')) dentroDoHunk = true
      else if (!dentroDoHunk) continue
      else if (l.startsWith('+') && !l.startsWith('+++')) m++
      else if (l.startsWith('-') && !l.startsWith('---')) n++
    }
    mais += m
    menos += n
    linhas.push(` ${caminho} | +${m} -${n}`)
  }
  if (!linhas.length) return '(nenhuma mudança no diff)'
  const mostradas = linhas.slice(0, 40)
  return `${mostradas.join('\n')}${linhas.length > mostradas.length ? `\n … e mais ${linhas.length - mostradas.length} arquivo(s)` : ''}\n ${linhas.length} arquivo(s) alterado(s), +${mais} -${menos}`
}

/**
 * O snapshot mais recente de OUTRA fase em `fases/`, para comparar (o que esta fase tocou desde o marco anterior). `numero` pode
 * ser uma lista (item 14): o conjunto de fases em repositórios distintos que vai rodar junto lê o marco UMA vez, antes de qualquer
 * uma rodar, e nenhuma do conjunto conta como marco da outra.
 */
export function snapshotAnterior(pastaFases: string, numero: number | readonly number[]): string {
  if (!existsSync(pastaFases)) return ''
  const excluidos = new Set(typeof numero === 'number' ? [numero] : numero)
  let melhor: { nome: string; mtime: number } | null = null
  for (const nome of readdirSync(pastaFases)) {
    const m = /^fase-(\d+)\.diff$/.exec(nome)
    if (!m || excluidos.has(Number(m[1]))) continue
    const mtime = statSync(join(pastaFases, nome)).mtimeMs
    if (!melhor || mtime > melhor.mtime) melhor = { nome, mtime }
  }
  try {
    return melhor ? readFileSync(join(pastaFases, melhor.nome), 'utf8') : ''
  } catch {
    return ''
  }
}

export type PacoteDaFase = { texto: string; gravou: boolean; tocados: string[]; diffDaFase: string }

/** Item 12: quantos caracteres do diff da fase vão no retorno de `executar_fase`; acima disso, o começo mais o caminho do arquivo. */
export const TETO_DO_DIFF_NO_PACOTE = 20_000
/** Avaliação de 30/10 (C5): o diff da fase só vai INLINE até aqui; acima, arquivos com +/− e o caminho de `fases/fase-N.diff`. */
export const TETO_DO_DIFF_INLINE_NO_PACOTE: number = TETOS_DOS_AGENTES.diffInlineNoPacote

/**
 * Avaliação de 30/10 (C5, techlead): o relato do dev RESUMIDO para a resposta de `executar_fase`/`executar_fases` — cabeça e cauda
 * dentro de `teto`, com o caminho do relato inteiro (`fases/fase-N.resumo.md`). Relato que cabe volta como veio.
 */
export function resumirRelatoDoDev(relato: string, numero: number, teto: number = TETOS_DOS_AGENTES.relatoDoDevNoPacote): string {
  const t = relato.trim()
  if (t.length <= teto) return t
  const cabeca = Math.max(200, Math.floor(teto * 0.65))
  const cauda = Math.max(100, teto - cabeca)
  return `${t.slice(0, cabeca).trimEnd()}\n\n[… relato do dev com ${t.length} caracteres, resumido (avaliação de 30/10, C5): o inteiro está em fases/fase-${numero}.resumo.md — leia com Read se o que falta importa …]\n\n${t.slice(-cauda).trimStart()}`
}

/** C5: linhas acrescentadas/removidas de um bloco de diff (sem os cabeçalhos `+++`/`---`). */
function maisMenosDoBloco(bloco: string): { mais: number; menos: number } {
  let mais = 0
  let menos = 0
  for (const l of bloco.split('\n')) {
    if (l.startsWith('+++') || l.startsWith('---')) continue
    if (l.startsWith('+')) mais++
    else if (l.startsWith('-')) menos++
  }
  return { mais, menos }
}

/**
 * Grava `fases/fase-N.diff` (o diff ACUMULADO da atividade, o mesmo que o revisor de fundo gravava em `aoFaseOk`) e
 * `fases/fase-N.resumo.md` (o que o dev disse), e devolve o bloco que `executar_fase` anexa à resposta: arquivos que ESTA fase
 * tocou, o stat, onde estão os arquivos e — item 12 do PENDENCIAS-V2 (REIN 27/10: os dois `corrige` do 1º review estavam no
 * diff que o techlead só via em `--stat`) — o DIFF INTEIRO desta fase (só o delta: os blocos dos arquivos que ela tocou), com
 * teto de `TETO_DO_DIFF_NO_PACOTE`. Nunca lança: o pacote é evidência, e evidência que falha ao gravar degrada para "sem
 * snapshot" dito na resposta, não para uma fase que não roda.
 *
 * `opcoes.anterior` (item 14): o snapshot contra o qual medir, quando quem chama já o leu ANTES de um conjunto de fases em
 * repositórios distintos rodar ao mesmo tempo — medido depois, o snapshot da primeira já traria o trabalho da segunda.
 * `opcoes.soCaminhosCom`: restringe os arquivos tocados (e o delta) aos do repositório da fase, pelo mesmo motivo.
 */
export function gravarPacoteDaFase(
  a: Pick<Atividade, 'pasta'>,
  fase: Pick<Fase, 'numero' | 'tentativa'> & Partial<Pick<Fase, 'testeDecidido' | 'medicao'>>,
  diffAtual: string,
  resumoDoDev: string,
  opcoes: {
    anterior?: string
    soCaminhosCom?: (caminho: string) => boolean
    tetoDoDiffInline?: number
    /** 17/11 (noite): o bloco que compara o arquivo de ANTES da fase com o de agora (`deltaRealDaFase`, arquiteta.ts); `null` = vale o bloco contra o último commit. */
    deltaReal?: (caminho: string) => string | null
  } = {}
): PacoteDaFase {
  const pastaFases = join(a.pasta, 'fases')
  try {
    mkdirSync(pastaFases, { recursive: true })
    const anterior = opcoes.anterior ?? snapshotAnterior(pastaFases, fase.numero)
    const filtro = opcoes.soCaminhosCom ?? (() => true)
    const tocados = arquivosTocadosNaFase(anterior, diffAtual).filter(filtro)
    // 17/11 (noite): o arquivo que já vinha mexido de uma fase anterior entra com o delta de VERDADE (antes da fase → agora), não com o
    // diff inteiro dele contra o último commit. Os arquivos tocados e o `fase-N.diff` acumulado não mudam.
    const blocosDaFase = [...blocosDoDiff(blocosTocadosEntreSnapshots(anterior, diffAtual))]
      .filter(([caminho]) => filtro(caminho))
      .map(([caminho, bloco]): [string, string] => [caminho, opcoes.deltaReal?.(caminho) ?? bloco])
    const diffDaFase = blocosDaFase.map(([, bloco]) => (bloco.endsWith('\n') ? bloco : `${bloco}\n`)).join('')
    // Avaliação de 30/10 (C5): +/− por arquivo — é o que fica no pacote quando o diff não cabe inline.
    const maisMenos = new Map(blocosDaFase.map(([caminho, bloco]) => [caminho, maisMenosDoBloco(bloco)]))
    const rotuloDoArquivo = (c: string): string => {
      const mm = maisMenos.get(c)
      return mm ? `\`${c}\` (+${mm.mais} −${mm.menos})` : `\`${c}\``
    }
    writeFileSync(join(pastaFases, `fase-${fase.numero}.diff`), diffAtual, 'utf8')
    // 09/11: o `fase-N.diff` é o ACUMULADO (o marco dos snapshots); o que o techlead lê é só o desta fase.
    writeFileSync(join(pastaFases, `fase-${fase.numero}.delta.diff`), diffDaFase, 'utf8')
    writeFileSync(
      join(pastaFases, `fase-${fase.numero}.resumo.md`),
      `# Fase ${fase.numero} — tentativa ${fase.tentativa}\n\n${resumoDoDev.trim()}\n`,
      'utf8'
    )
    const stat = statDoDiff(diffAtual)
    // Avaliação de 30/10 (C5): o diff INLINE só quando cabe no teto (3 mil por padrão; menor num conjunto de várias fases) — acima disso
    // o techlead lê o diff com `ler_diff_da_fase` (09/11: ele não tem Read). Na quinta atividade da REIN o pacote de 20 mil por fase levou o contexto a 420 mil.
    const tetoInline = Math.max(0, opcoes.tetoDoDiffInline ?? TETO_DO_DIFF_INLINE_NO_PACOTE)
    const cabeInline = diffDaFase.length <= tetoInline
    const blocoDoDiff = !diffDaFase.trim()
      ? `\n**Diff desta fase:** vazio. Se a fase mudou arquivo fora do git (a .IA da raiz) ou o dev já commitou, confira o arquivo com observar_projeto e informe-o em \`arquivos_mudados\` no julgar_fase (09/11).`
      : cabeInline
        ? `\n**Diff desta fase** (é a sua revisão técnica do que o dev fez: leia-o contra os padrões e a instrução antes de julgar_fase, e declare \`diff_lido: true\`):\n\`\`\`diff\n${diffDaFase.replace(/```/g, "'''")}\n\`\`\``
        : `\n**Diff desta fase** NÃO veio inline (${diffDaFase.length} caracteres, acima do teto de ${tetoInline}; avaliação de 30/10, C5): leia-o com \`ler_diff_da_fase\` (numero ${fase.numero}; em pedaços de ${TETO_DO_PEDACO_DO_DIFF} caracteres, sem gastar observação) ANTES de julgar_fase, e só então declare \`diff_lido: true\`.`
    const cabecalho =
      `tentativa ${fase.tentativa}` +
      (fase.medicao ? ' · fase de MEDIÇÃO (não muda código)' : '') +
      (fase.testeDecidido ? ` · teste decidido: ${fase.testeDecidido.arquivo}${fase.testeDecidido.caso ? ` / ${fase.testeDecidido.caso}` : ''} (${fase.testeDecidido.situacao})` : '')
    return {
      gravou: true,
      tocados,
      diffDaFase,
      texto:
        `**Pacote da fase ${fase.numero}** (${cabecalho} · snapshot do diff em \`fases/fase-${fase.numero}.diff\`, relato inteiro do dev em \`fases/fase-${fase.numero}.resumo.md\`):\n` +
        `Arquivos que ESTA fase tocou: ${tocados.length ? tocados.map(rotuloDoArquivo).join(', ') : '(nenhum — o diff não mudou em relação ao marco anterior)'}\n` +
        `git diff --stat (acumulado da atividade, arquivos novos incluídos):\n\`\`\`\n${stat}\n\`\`\`${blocoDoDiff}`
    }
  } catch (err) {
    return {
      gravou: false,
      tocados: [],
      diffDaFase: '',
      texto: `(não consegui gravar o snapshot da fase ${fase.numero}: ${String((err as Error)?.message ?? err)} — julgue com observar_projeto.)`
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Itens 10, 14 e 19 do PENDENCIAS-V2 — o prefixo estável do dev, os grupos entre repositórios e o pacote gravado
// ---------------------------------------------------------------------------------------------------------------------

/** Item 10: quanto do `CLAUDE.md` e do mapa da `.IA` entra no system prompt do dev. */
export const PREFIXO_DO_REPOSITORIO = { claudeMd: 12_000, mapaDaIA: 4_000 } as const

function lerBruto(caminho: string): string | null {
  try {
    if (!existsSync(caminho) || !statSync(caminho).isFile()) return null
    const texto = readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n').trim()
    return texto || null
  } catch {
    return null
  }
}

function cortar(texto: string, teto: number): string {
  return texto.length > teto ? `${texto.slice(0, teto)}\n\n(cortado em ${teto} caracteres; o resto está no arquivo)` : texto
}

function lerCortado(caminho: string, teto: number): string | null {
  const texto = lerBruto(caminho)
  return texto === null ? null : cortar(texto, teto)
}

/**
 * Item P da rodada 0 (28/10): as seções de nível 2 do `CLAUDE.md` que falam da FERRAMENTA (Claude Code), não do código — skills,
 * subagentes, hooks, worktrees, modos de permissão, "como ler este arquivo". O da Ctrle7Api traz ~6 KB disso, e tudo entrava no
 * system prompt de cada dev.
 */
export const RE_SECAO_SOBRE_A_FERRAMENTA = /skills|subagentes|agents|hooks|worktree|modo(s)? de permiss|plan mode|como ler este arquivo|como este arquivo se mant/i

/**
 * O `CLAUDE.md` sem as seções `## ` cujo título casa `RE_SECAO_SOBRE_A_FERRAMENTA`. Devolve o texto e os títulos omitidos; o preâmbulo
 * (antes do primeiro `## `) e as outras seções ficam byte a byte. Seções `###` dentro de uma omitida vão junto com ela.
 */
export function enxugarClaudeMdParaODev(texto: string): { texto: string; omitidas: string[] } {
  const blocos = texto.split(/^(?=## )/m)
  const omitidas: string[] = []
  const mantidos = blocos.filter((b) => {
    if (!b.startsWith('## ')) return true
    const titulo = b.split('\n')[0]!.replace(/^##\s*/, '').trim()
    if (!RE_SECAO_SOBRE_A_FERRAMENTA.test(titulo)) return true
    omitidas.push(titulo)
    return false
  })
  return { texto: mantidos.join('').replace(/\n{3,}/g, '\n\n').trim(), omitidas }
}

/**
 * Item 10 do PENDENCIAS-V2 (REIN 27/10: o dev gastava o começo de cada fase relendo o CLAUDE.md e o README da .IA): o bloco
 * ESTÁVEL por repositório que vai no system prompt do dev, depois do contrato e antes do bloco da fase — o `CLAUDE.md` (ou
 * `AGENTS.md`) até `PREFIXO_DO_REPOSITORIO.claudeMd` e o `docs/.IA/README.md` (ou `.IA/README.md`) até `.mapaDaIA`. O
 * mesmo texto em toda fase do mesmo repositório é o que deixa o cache do prefixo valer entre fases. Vazio sem os dois arquivos.
 * Item P (28/10): as seções do CLAUDE.md sobre a ferramenta saem antes do corte, e o bloco diz quantas omitiu.
 */
export function blocoDoRepositorioParaODev(pastaDoRepositorio: string): string {
  const bruto = lerBruto(join(pastaDoRepositorio, 'CLAUDE.md')) ?? lerBruto(join(pastaDoRepositorio, 'AGENTS.md'))
  const enxuto = bruto === null ? null : enxugarClaudeMdParaODev(bruto)
  const claude = enxuto && enxuto.texto ? cortar(enxuto.texto, PREFIXO_DO_REPOSITORIO.claudeMd) : null
  const mapa = lerCortado(join(pastaIA(pastaDoRepositorio), 'README.md'), PREFIXO_DO_REPOSITORIO.mapaDaIA)
  const partes: string[] = []
  if (claude) {
    const nota = enxuto?.omitidas.length ? `\n\n(${enxuto.omitidas.length} seç${enxuto.omitidas.length === 1 ? 'ão' : 'ões'} sobre a ferramenta omitida${enxuto.omitidas.length === 1 ? '' : 's'}: ${enxuto.omitidas.join(' · ')})` : ''
    partes.push(`## Padrões deste repositório (CLAUDE.md)\n\n${claude}${nota}`)
  }
  if (mapa) partes.push(`## Mapa da .IA\n\n${mapa}`)
  return partes.length ? `\n\n---\n\n${partes.join('\n\n')}` : ''
}

/**
 * Item 19 do PENDENCIAS-V2 (a parte do dev): o pacote inteiro do dev — system prompt e pedido — em
 * `<pasta da atividade>/prompts/dev-fase-N-tT.md`, gravado atômico. É o que deixa medir e reler o que cada dev recebeu de fato.
 * Nunca lança: o arquivo é rastro, não condição da fase. Devolve o caminho, ou `null`.
 */
export function gravarPromptDoDev(
  pastaDaAtividade: string,
  fase: Pick<Fase, 'numero' | 'tentativa'>,
  conteudo: { modelo: string; pasta: string; systemPrompt: string; pedido: string },
  /** 08/11: `resposta` na retomada da dúvida — o pedido da primeira volta da tentativa não é sobrescrito. */
  sufixo?: string
): string | null {
  const caminho = join(pastaDaAtividade, 'prompts', `dev-fase-${fase.numero}-t${fase.tentativa}${sufixo ? `-${sufixo}` : ''}.md`)
  try {
    escreverAtomico(
      caminho,
      `# Dev — fase ${fase.numero}, tentativa ${fase.tentativa}\n\n- modelo: ${conteudo.modelo}\n- pasta: ${conteudo.pasta}\n- gravado em: ${new Date().toISOString()}\n\n## System prompt\n\n${conteudo.systemPrompt.trim()}\n\n## Pedido\n\n${conteudo.pedido.trim()}\n`
    )
    return caminho
  } catch {
    return null
  }
}

/**
 * Item 14 do PENDENCIAS-V2 (REIN 27/10: as fases 1 (Api) e 2 (Web) eram independentes e rodaram em série, 10 min): os grupos de
 * fases de um projeto MULTI-repositório que podem rodar juntas por `executar_fases` — mesma "onda" de dependência (nenhuma depende
 * de outra do grupo, e as de que dependem são de ondas anteriores) e repositórios DISTINTOS entre si. Sem worktree: cada uma roda
 * na pasta do seu repositório, então arquivo em comum não é questão. Fase de ambiente, de documentação, só-comentário, já ok ou
 * na pasta-raiz do projeto (`projeto`, sem git) nunca entra. Pura: quem decide se o projeto é multi-repositório é quem chama.
 */
export function gruposEntreRepositorios(
  fases: readonly { numero: number; depende?: readonly number[]; estado?: string; tipo?: string; documentacao?: boolean; so_comentario?: boolean; repositorio?: string }[]
): number[][] {
  const porNumero = new Map(fases.map((f) => [f.numero, f]))
  const onda = new Map<number, number>()
  const ondaDe = (n: number, pilha: number[] = []): number => {
    const f = porNumero.get(n)
    if (!f || f.estado === 'ok' || pilha.includes(n)) return 0
    if (onda.has(n)) return onda.get(n)!
    const o = 1 + Math.max(0, ...(f.depende ?? []).map((d) => ondaDe(d, [...pilha, n])))
    onda.set(n, o)
    return o
  }
  const elegiveis = fases.filter((f) => f.estado !== 'ok' && f.tipo !== 'ambiente' && !f.documentacao && !f.so_comentario && !!f.repositorio && f.repositorio !== 'projeto')
  const porOnda = new Map<number, number[][]>()
  for (const f of [...elegiveis].sort((x, y) => x.numero - y.numero)) {
    const o = ondaDe(f.numero)
    const grupos = porOnda.get(o) ?? []
    const casa = grupos.find((g) => g.every((n) => porNumero.get(n)?.repositorio !== f.repositorio))
    if (casa) casa.push(f.numero)
    else grupos.push([f.numero])
    porOnda.set(o, grupos)
  }
  return [...porOnda.entries()]
    .sort(([x], [y]) => x - y)
    .flatMap(([, g]) => g)
    .filter((g) => g.length >= 2)
    .sort((x, y) => x[0]! - y[0]!)
}

/** O status que o dev recebe do harness, em JSON: o que já passou, o que ESTA fase atende e o que NÃO tocar. */
export type StatusParaODev = {
  fase: {
    numero: number
    nome: string
    tentativa: number
    atende: { id: string; texto: string }[]
    teste: string
    /** Regra do teste (28/10): o que o techlead decidiu — o dev escreve só este caso e roda só este arquivo. */
    testeDecidido?: { arquivo: string; caso: string; situacao: TesteDecidido['situacao']; outros?: TesteDecidido['outros'] }
  }
  fasesOk: { numero: number; nome: string }[]
  pendentes: { numero: number; nome: string }[]
  naoTocar: { fase: number; nome: string; arquivos: string[] }[]
}

/**
 * `arquivosCitados` é o de `arquiteta.ts` (as instruções citam arquivo entre crases ou soltos, e a heurística da régua de
 * modelo já o usa): "não tocar" = arquivos citados nas instruções das OUTRAS fases pendentes, menos os que esta fase também cita.
 */
export function statusParaODev(
  a: Pick<Atividade, 'fases' | 'criterios'>,
  numero: number,
  arquivosCitados: (instrucao: string) => string[]
): StatusParaODev | null {
  const fase = a.fases.find((f) => f.numero === numero)
  if (!fase) return null
  const textoDe = new Map((a.criterios ?? []).map((c) => [c.id, c.texto]))
  const meus = new Set(arquivosCitados(fase.instrucao))
  return {
    fase: {
      numero: fase.numero,
      nome: fase.nome,
      tentativa: fase.tentativa,
      atende: (fase.atende ?? []).map((id) => ({ id, texto: textoDe.get(id) ?? '' })),
      teste: fase.teste,
      ...(fase.testeDecidido ? { testeDecidido: { arquivo: fase.testeDecidido.arquivo, caso: fase.testeDecidido.caso, situacao: fase.testeDecidido.situacao, ...(fase.testeDecidido.outros?.length ? { outros: fase.testeDecidido.outros } : {}) } } : {})
    },
    fasesOk: a.fases
      .filter((f) => f.estado === 'ok')
      .map((f) => ({ numero: f.numero, nome: f.nome })),
    pendentes: a.fases
      .filter((f) => f.estado === 'pendente' && f.numero !== numero)
      .map((f) => ({ numero: f.numero, nome: f.nome })),
    naoTocar: a.fases
      .filter((f) => f.estado === 'pendente' && f.numero !== numero)
      .map((f) => ({
        fase: f.numero,
        nome: f.nome,
        arquivos: arquivosCitados(f.instrucao).filter((c) => !meus.has(c))
      }))
      .filter((x) => x.arquivos.length > 0)
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// G.29 melhorias por agente, bloco 1 — os `padroes` da fase e a verificação mecânica do projeto
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A recusa reparadora dos `padroes` de UMA fase (`prefixo` = "fases[2]", como as outras recusas por fase): no máximo
 * `TETOS_DOS_AGENTES.padroesPorFase` itens, cada um com no máximo `TETOS_DOS_AGENTES.padrao` caracteres (mais a folga de 10% de
 * `validarTetos`, que avisa e passa). Vazio e ausente passam — quem exige o campo é o serviço (`padroesFaltando`), que conhece o repositório.
 */
export function problemaDosPadroes(
  validarTetos: ContextoDeAgentes['validarTetos'],
  padroes: readonly string[] | undefined,
  prefixo: string
): string | null {
  if (!padroes) return null
  if (padroes.length > TETOS_DOS_AGENTES.padroesPorFase) {
    return `${prefixo}.padroes tem ${padroes.length} itens — o teto é ${TETOS_DOS_AGENTES.padroesPorFase}. Fique só com as convenções que ESTA fase corre o risco de esquecer (o dev já lê o CLAUDE.md e a .IA sozinho): junte as que são da mesma regra e tire as que o dev segue sem ser lembrado.`
  }
  for (const [j, p] of padroes.entries()) {
    // Item em branco não é recusado aqui: o serviço o descarta e, se não sobrar nenhum, recusa com "sem padroes" (a saída certa).
    if (!p.trim()) continue
    const problema = validarTetos(
      { [`padroes[${j}]`]: p },
      {
        [`padroes[${j}]`]: [
          3,
          TETOS_DOS_AGENTES.padrao,
          'diga a convenção e a fonte — ex.: "CLAUDE.md: todo comando novo entra na linha de uso", ou "nenhum: <porquê>".',
          'uma convenção por item, com a fonte, em até 200 caracteres — "docs/.IA/decisoes/0003-camadas.md: domínio sem I/O"; o texto da regra fica no arquivo, não aqui.'
        ]
      }
    )
    if (problema) return `${prefixo}.${problema}`
  }
  return null
}

/** O que a verificação do projeto mediu num comando: o código de saída e as últimas linhas (para o techlead ver o que falhou). */
export type ResultadoDeVerificacao = {
  comando: string
  codigo: number
  linhas: string[]
  tentativa?: number
  /** 15/11 (avaliação de 14/11, 4.2 / C2): quanto o comando levou. Ausente nos JSONs gravados antes. */
  ms?: number
  /** 16/11: a carga da máquina quando o comando terminou (ver `cargaDaMaquina.ts`): explica o tempo de `ms` depois. Ausente nos JSONs antigos e no Windows. */
  carga?: CargaDaMaquina
  /** 15/11 (C1): quando o comando é a ÁREA do mapa de testes, o nome dela; `vermelhos` são os testes que falharam (lidos da saída inteira, não só das últimas linhas). */
  area?: string
  vermelhos?: string[]
  /**
   * 16/11 (rodada 9, item 3): o comando passou do teto de tempo (`tempoDaVerificacaoMs`, 120 s) e foi cortado. NÃO é vermelho novo nem antigo: "sem
   * veredito". O que ele imprimiu até o corte não vira `vermelhos` e a comparação com a base o ignora (o `os` da Api foi cortado antes e depois da fase,
   * 240 s por fase para uma comparação cega).
   */
  estourou?: boolean
  /** 16/11 (rodada 9, item 3): a área nem rodou — o registro do projeto diz que a última medida dela foi cortada (`estourou` junto). */
  pulada?: boolean
  /**
   * 20/11: só o ensaio de API. O vermelho é do AMBIENTE (não subiu, sessão da Api indisponível) e a plataforma o mediu: o motivo. Com ele o resultado NÃO é falha
   * nova (`fecharVerificacao`) e vira a linha "ensaio não rodou por ambiente" da fase; sem ele, o vermelho do ensaio é do código do dev.
   */
  ambiente?: string
}

/** O texto do comando cortado, no arquivo, no evento e ao techlead. */
export const textoDoComandoCortado = (tetoMs: number): string => `não terminou em ${Math.round(tetoMs / 1000)} s: sem veredito`

/**
 * 16/11 (atividade só da Api, C8.3): o diário escreveu "os: não terminou (0 s)" para uma área que NEM COMEÇOU (`pulada`: a última medida dela passou do
 * teto, então a verificação a deixa para a suíte inteira do review). Quem monta o texto lê só `estourou` (o evento também leva `pulada`, mas ele não o
 * lia) e "não terminou" com "0 s" parece comando cortado. `motivo` vai no evento e no resultado: o texto certo de cada caso, para quem o mostra não ter de adivinhar.
 */
export const motivoDoComandoSemVeredito = (r: { pulada?: boolean }, tetoMs: number): string =>
  r.pulada ? `pulada: a última medida dela passou do teto de ${Math.round(tetoMs / 1000)} s; fica para a suíte inteira do review` : `cortada no teto de ${Math.round(tetoMs / 1000)} s: sem veredito`

/** 15/11 (C1): os nomes dos testes vermelhos, pelo leitor que a suíte final já usa (`vermelhosDaSuite`); teto de 30. Sem formato reconhecido, `[]`: a comparação cai no código de saída. */
export const vermelhosDoTeste = (saida: string): string[] => vermelhosDaSaida(saida).slice(0, 30)

/**
 * 15/11 (C1): uma "foto" da árvore de trabalho — cada arquivo sujo (alterado ou novo) com o hash do conteúdo. A diferença entre a foto
 * de antes e a de depois do dev são os arquivos que ESTA fase tocou (a árvore pode já ter as fases anteriores, ainda sem commit).
 */
export type FotoDaArvore = Record<string, string>
export function arquivosMudadosEntreFotos(antes: FotoDaArvore, depois: FotoDaArvore): string[] {
  const nomes = new Set([...Object.keys(antes), ...Object.keys(depois)])
  return [...nomes].filter((n) => antes[n] !== depois[n]).sort()
}

export type AreaParaRodar = { area: string; comando: string; argumentos: string; porque: string[] }

/**
 * 15/11 (C1; avaliação de 14/11, 4.2): as áreas do `mapaDeTestes` que casam com os arquivos que a fase tocou — a MESMA regra do review
 * (`areasDoMapaParaArquivos`) — e o comando de cada uma: o comando de teste declarado do repositório com os argumentos da área no fim
 * (é como o revisor as roda). `linha` diz por que nada roda quando não há mapa, arquivo tocado, área casada ou comando de teste.
 */
export function areasDaFaseParaRodar(
  mapa: Readonly<Record<string, string>> | null,
  arquivos: readonly string[],
  comandosDeTeste: readonly string[],
  pasta?: string
): { areas: AreaParaRodar[]; linha: string } {
  if (!mapa || !Object.keys(mapa).length) return { areas: [], linha: '(áreas do mapa de testes: o repositório não tem mapa de testes; nada a rodar.)' }
  if (!arquivos.length) return { areas: [], linha: '(áreas do mapa de testes: a fase não tocou arquivo; nada a rodar.)' }
  const casadas = areasDoMapaParaArquivos(mapa, arquivos)
  if (!casadas.length) return { areas: [], linha: `(áreas do mapa de testes: nenhuma casa com ${arquivos.slice(0, 4).map((a) => `\`${a}\``).join(', ')}; nada a rodar.)` }
  const base = comandosDeTeste[0]
  if (!base) return { areas: [], linha: '(áreas do mapa de testes: o ambiente não declara comando de teste; nada a rodar.)' }
  const areas: AreaParaRodar[] = []
  for (const a of casadas) {
    const comando = comandoDeTesteParaRodar(`${base} ${a.argumentos}`.trim(), comandosDeTeste, pasta)
    if (comando) areas.push({ area: a.area, comando, argumentos: a.argumentos, porque: a.porque })
  }
  return areas.length ? { areas, linha: '' } : { areas: [], linha: '(áreas do mapa de testes: o comando da área não é um comando de teste reconhecido; nada a rodar.)' }
}

/**
 * 15/11 (avaliação das rodadas da REIN, 1.3): as checagens ESTÁTICAS da verificação do projeto que o dev roda UMA vez antes de dizer pronto —
 * tipos, lint e format (`vue-tsc --noEmit --incremental`, `eslint .`, `prettier --check`, `pint --test`, `phpstan`…). Fora: teste, build e o
 * que não reconheço como checagem (um `npm run verificar` que embrulha tudo): continuam do harness. Sem critério de velocidade desde 16/11
 * (rodada 9, item 2). Na R4 o `vue-tsc` falhou 3 vezes DEPOIS do dev, cada uma uma tentativa fria; ele custa 15 s e o dev o proibia por contrato.
 */
export const TETO_DA_CHECAGEM_DO_DEV_MS = 30_000

export function checagensEstaticasRapidas(comandos: readonly string[]): string[] {
  // 16/11 (rodada 9, item 2): a classificação é pelo comando de DENTRO do embrulho de contêiner (a imagem `ctrle7-node24-test:latest` casava "test" e a
  // lista saía vazia na REIN desde sempre). `--test` do pint é só o modo "confira" da checagem, não um teste. Tipos, lint e format entram SEMPRE, sem
  // corte de tempo: a linha de base mediu vue-tsc em 73,9 s e eslint em 34,2 s a frio, e um corte de 30 s os tirava de novo.
  const ehTesteOuBuild = (c: string): boolean => /(^|[\s:/_-])(test|tests|jest|vitest|phpunit|pest|build|compile|e2e|playwright|cypress)($|[\s:._/-])/i.test(semModoConfira(c))
  const ehChecagem = (c: string): boolean => /\b(vue-tsc|tsc|eslint|prettier|pint|phpstan|phpcs|stylelint|ruff|mypy|flake8|rubocop)\b|(^|[\s:/])(lint|format|typecheck|type-check|check-types)($|[\s:/.-])/i.test(c)
  return comandos.filter((c) => {
    const dentro = comandoDeDentroDoEmbrulho(c)
    return !!dentro && !ehTesteOuBuild(dentro) && ehChecagem(dentro)
  })
}

/** `vendor/bin/pint --test` e afins: o `--test` é o modo que só confere; sem ele o resto do comando diz o que é. */
const semModoConfira = (c: string): string => c.replace(/(^|\s)--test(?=\s|$)/g, ' ')

/**
 * 15/11 (rodada 6 da REIN, achado 4): o teste da ÁREA (o comando que a verificação roda pelo mapa de testes, `resultados[].area`), quando a última medida
 * foi de até 30 s, também é do dev: na rodada 6 o teste da área do Web (19 s) falhou DEPOIS da entrega e custou uma volta de 57 s. Sem medida, não entra
 * (a área muda com os arquivos tocados; sem número não há como saber se é rápida). Suíte inteira e build nunca são "área", então nunca entram por aqui.
 */
export function testesDeAreaRapidos(medidasDeArea: ReadonlyMap<string, number>): string[] {
  return [...medidasDeArea].filter(([, ms]) => ms <= TETO_DA_CHECAGEM_DO_DEV_MS).map(([comando]) => comando)
}

/** O `ms` dos comandos de ÁREA da verificação mais recente que mediu algum (`resultados[].area` preenchido). Sem pasta/arquivo, vazio. */
export function medidasDeAreaDaUltimaVerificacao(pastaFases: string): Map<string, number> {
  const medidas = new Map<string, number>()
  try {
    const arquivos = readdirSync(pastaFases)
      .filter((n) => /^verificacao-fase-\d+\.depois\.json$/.test(n))
      .map((n) => ({ n, em: statSync(join(pastaFases, n)).mtimeMs }))
      .sort((a, b) => b.em - a.em)
    for (const { n } of arquivos) {
      const lido = JSON.parse(readFileSync(join(pastaFases, n), 'utf8')) as { resultados?: { comando?: string; ms?: number; area?: string }[] }
      const daArea = (lido.resultados ?? []).filter((r) => r.comando && r.area && typeof r.ms === 'number')
      if (!daArea.length) continue
      for (const r of daArea) if (!medidas.has(r.comando as string)) medidas.set(r.comando as string, r.ms as number)
      break
    }
  } catch {
    // sem medida: nenhuma área entra
  }
  return medidas
}

/** O `ms` de cada comando na verificação mais recente que o mediu (`fases/verificacao-fase-N.depois.json`, o arquivo mais novo primeiro). Sem pasta/arquivo, vazio. */
export function medidasDaUltimaVerificacao(pastaFases: string): Map<string, number> {
  const medidas = new Map<string, number>()
  try {
    const arquivos = readdirSync(pastaFases)
      .filter((n) => /^verificacao-fase-\d+\.depois\.json$/.test(n))
      .map((n) => ({ n, em: statSync(join(pastaFases, n)).mtimeMs }))
      .sort((a, b) => b.em - a.em)
    for (const { n } of arquivos) {
      const lido = JSON.parse(readFileSync(join(pastaFases, n), 'utf8')) as { resultados?: { comando?: string; ms?: number; area?: string }[] }
      for (const r of lido.resultados ?? []) if (r.comando && !r.area && typeof r.ms === 'number' && !medidas.has(r.comando)) medidas.set(r.comando, r.ms)
    }
  } catch {
    // sem medida: a checagem entra (a regra é "até 30 s ou ainda sem medida")
  }
  return medidas
}

/**
 * 16/11 (rodada 8 da REIN, item H): TODOS os comandos medidos das verificações desta atividade (com e sem `area`), o mais recente de cada um (comando → medida).
 * Mesmo molde de `medidasDaUltimaVerificacao`, mas guarda a área junto: é com ela que o pacote do dev decide entre "teste fixo rápido" e "teste de área".
 */
export function medidasDaAtividade(pastaFases: string): Map<string, MedidaDeComando> {
  const medidas = new Map<string, MedidaDeComando>()
  try {
    const arquivos = readdirSync(pastaFases)
      .filter((n) => /^verificacao-fase-\d+\.depois\.json$/.test(n))
      .map((n) => ({ n, em: statSync(join(pastaFases, n)).mtimeMs }))
      .sort((a, b) => b.em - a.em)
    for (const { n, em } of arquivos) {
      const lido = JSON.parse(readFileSync(join(pastaFases, n), 'utf8')) as { resultados?: { comando?: string; ms?: number; area?: string }[] }
      for (const r of lido.resultados ?? []) {
        if (!r.comando || typeof r.ms !== 'number') continue
        const antes = medidas.get(r.comando)
        // Os arquivos vêm do mais novo ao mais velho: o `em` e a área ficam os do mais novo, o `ms` é o MENOR de todos (rodada 9, item 2).
        if (!antes) medidas.set(r.comando, { ms: r.ms, ...(r.area ? { area: r.area } : {}), em: new Date(em).toISOString() })
        else if (r.ms < antes.ms) medidas.set(r.comando, { ...antes, ms: r.ms })
      }
    }
  } catch {
    // sem medida desta atividade: vale a do projeto
  }
  return medidas
}

const EH_BUILD = /(^|[\s:/_-])(build|compile)($|[\s:._/-])/i
const EH_CORREDOR_DE_TESTE = /\b(phpunit|pest|jest|vitest|playwright|cypress)\b|(^|[\s:/_-])(test|tests|e2e)($|[\s:._/-])/i
/** Um argumento que ESTREITA o corredor: o filtro, a suíte nomeada, o grupo, o caminho de um arquivo ou pasta de teste. Sem ele o comando é a suíte inteira. */
const ESTREITA_O_TESTE = /--(?:filter|testsuite|group|testdox-filter)\b|\s-t\s|\s--(?:grep|run|reporter=)\b|(?:^|\s)(?:\.\/)?(?:tests?|testes|src|app|resources)\/\S+|\.(?:test|spec)\.[cm]?[jt]sx?\b|Test\.php\b/i

/**
 * 16/11 (rodada 8, item H): os testes que o dev roda antes de dizer pronto, ALÉM das checagens estáticas (`checagensEstaticasRapidas`). Entra todo comando da
 * verificação que não é o build nem a suíte inteira e cuja última medida foi de até `TETO_DA_CHECAGEM_DO_DEV_MS`, com ou sem `area`. A medida vem DESTA atividade
 * e, na falta, do registro do projeto (`medidasDaVerificacao.ts`): é isso que põe os rápidos no pacote da PRIMEIRA fase de código de um repositório.
 * Os de área: só os das áreas que os arquivos declarados da fase alcançam pelo mapa de testes (`areasAlcancadas`); sem arquivo declarado (`null`), os de área
 * que a última verificação do mesmo repositório rodou (`areasDaUltima`). Sem nenhuma medida (projeto novo), nada entra, como antes.
 */
export function testesRapidosDoDev(a: {
  comandosDeVerificacao: readonly string[]
  daAtividade: ReadonlyMap<string, MedidaDeComando>
  doProjeto: ReadonlyMap<string, MedidaDeComando>
  areasAlcancadas: readonly string[] | null
  areasDaUltima: readonly string[]
}): string[] {
  // 16/11 (rodada 9, item 2): vale a MENOR medida conhecida (desta atividade e do registro do projeto), não a última: a medida fria de uma rodada ruim (máquina
  // ocupada, cache vazio) não pode tirar da lista um teste que em geral leva segundos.
  const medida = (c: string): MedidaDeComando | undefined => {
    const x = a.daAtividade.get(c)
    const y = a.doProjeto.get(c)
    if (x && y) return { ...(x.ms <= y.ms ? x : y), ...(x.area || y.area ? { area: x.area ?? y.area } : {}) }
    return x ?? y
  }
  const rapido = (c: string): boolean => {
    const m = medida(c)
    return !!m && m.ms <= TETO_DA_CHECAGEM_DO_DEV_MS
  }
  const saida: string[] = []
  const poe = (c: string): void => {
    if (!saida.includes(c)) saida.push(c)
  }
  for (const bruto of a.comandosDeVerificacao) {
    const c = bruto.trim()
    // A classificação é pelo comando de dentro do embrulho (rodada 9, item 2); a medida e a lista levam o comando inteiro, que é o que se roda.
    const dentro = semModoConfira(comandoDeDentroDoEmbrulho(c))
    if (!c || EH_BUILD.test(dentro)) continue
    if (EH_CORREDOR_DE_TESTE.test(dentro) && !ESTREITA_O_TESTE.test(dentro)) continue
    if (medida(c)?.area) continue
    if (rapido(c)) poe(c)
  }
  for (const c of a.areasAlcancadas ?? a.areasDaUltima) if (rapido(c)) poe(c)
  return saida
}

/** Os comandos de ÁREA da última verificação lembrada do repositório (todos os de área que levam o `em` mais recente). */
export function areasDaUltimaVerificacao(doProjeto: ReadonlyMap<string, MedidaDeComando>): string[] {
  const deArea = [...doProjeto].filter(([, m]) => m.area)
  const ultimo = deArea.reduce((mx, [, m]) => (m.em > mx ? m.em : mx), '')
  return deArea.filter(([, m]) => m.em === ultimo).map(([c]) => c)
}

/**
 * O que o pacote do dev precisa de uma vez: lê a medida desta atividade e a do projeto, descobre as áreas que os arquivos declarados alcançam e devolve os testes
 * rápidos. `arquivosDeclarados` vazio = a fase não declara arquivos (vale a última verificação do repositório). Sem mapa de testes com arquivos declarados, nenhuma
 * área é alcançada.
 */
export function testesRapidosDaFase(a: {
  home: string
  apelido: string
  repositorio: string
  pastaFases: string
  comandosDeVerificacao: readonly string[]
  arquivosDeclarados: readonly string[]
  mapa: Readonly<Record<string, string>> | null
  comandosDeTeste: readonly string[]
  pastaDaFase: string
}): string[] {
  const doProjeto = medidasDoProjeto(a.home, a.apelido, a.repositorio)
  const alcancadas = a.arquivosDeclarados.length
    ? a.mapa
      ? areasDaFaseParaRodar(a.mapa, a.arquivosDeclarados, a.comandosDeTeste, a.pastaDaFase).areas.map((x) => x.comando)
      : []
    : null
  return testesRapidosDoDev({
    comandosDeVerificacao: a.comandosDeVerificacao,
    daAtividade: medidasDaAtividade(a.pastaFases),
    doProjeto,
    areasAlcancadas: alcancadas,
    areasDaUltima: areasDaUltimaVerificacao(doProjeto)
  })
}

/** O bloco que vai no PEDIDO do dev: os padrões da fase (os `nenhum: …` ficam de fora) e a verificação que o harness repetirá depois dele. Vazio sem nenhum dos dois. */
export function blocoDePadroesEVerificacaoParaODev(
  padroes: readonly string[] | undefined,
  comandosDeVerificacao: readonly string[],
  /** 15/11 (1.3): as checagens estáticas rápidas (`checagensEstaticasRapidas`) que o dev roda uma vez antes de dizer pronto. */
  checagensDoDev: readonly string[] = [],
  /** 15/11 (rodada 6, achado 4): o teste da ÁREA rápido (`testesDeAreaRapidos`) também é do dev. */
  areasDoDev: readonly string[] = []
): string {
  // As checagens também são medidas rápidas (`testesRapidosDoDev`): sem repetir o comando na lista.
  const doDev = [...new Set([...checagensDoDev, ...areasDoDev])]
  const partes: string[] = []
  const reais = padroesDeFato(padroes)
  if (reais.length)
    partes.push(
      `Padrões do projeto que esta fase segue (confira antes de dizer pronto):\n${reais.map((p) => `- ${p}`).join('\n')}`
    )
  // Item 9 do PENDENCIAS-V2 (REIN 27/10, fase 2): o pacote mandava "rode a verificação antes de dizer pronto" e o dev rodou sozinho o
  // `npm run verificar` inteiro (seis comandos, com build) — o mesmo bloco que o harness roda depois, duplicado. Agora o dev só
  // passa lint e format nos arquivos que tocou; a lista dos comandos do projeto fica fora do pedido de propósito (listada, ele roda).
  // 15/11 (1.3): as checagens estáticas RÁPIDAS (tipos, lint, format) passam a ser do dev também: a falha delas custava uma tentativa fria
  // (R4: vue-tsc 3 vezes). A suíte, o build e os testes de área continuam do harness.
  if (comandosDeVerificacao.length)
    partes.push(
      (doDev.length
        ? `Antes de dizer pronto, rode UMA vez cada checagem do projeto (rápidas) e corrija o que ela apontar:\n${doDev.map((c) => `- \`${c}\``).join('\n')}\nlint e format também podem ir SÓ nos arquivos que você tocou (ex.: \`npx eslint <arquivos>\`). `
        : 'Antes de dizer pronto: lint e format SÓ nos arquivos que você tocou (ex.: `npx eslint <arquivos>`, `npx prettier --check <arquivos>`, `./vendor/bin/pint --test <arquivos>`). ') +
        (areasDoDev.length ? 'Suíte, build e os demais testes de área são do harness' : 'Suíte, build e testes de área são do harness') +
        ' e rodam depois de você — não os rode; uma verificação que passava e passa a falhar volta a você na mesma sessão (até 2 vezes) e depois ao techlead.'
    )
  return partes.length ? `\n\n${partes.join('\n\n')}` : ''
}

// ---------------------------------------------------------------------------------------------------------------------
// G29 melhorias por agente, item 22 — os trechos que o plano cita, já lidos pelo harness
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Quantas referências `arquivo:linha`, quantas linhas de contexto de cada lado e quantos caracteres no total o pacote do dev leva.
 * Item 11 do PENDENCIAS-V2 (REIN 27/10, o pacote do dev): arquivo citado SEM linha com menos de `arquivoInteiroBytes` é um molde e vai
 * INTEIRO (até `arquivosInteiros` deles); acima disso, só o aviso "leia por trecho". O teto total subiu de 4 mil para 16 mil para os
 * moldes caberem.
 */
export const TRECHOS_CITADOS = { referencias: 6, contexto: 20, caracteres: 16_000, arquivoInteiroBytes: 8 * 1024, arquivosInteiros: 3 } as const

/** Os arquivos que já vão no system prompt do dev (item 10): citados como molde, não se repetem no pedido. */
const JA_NO_PREFIXO = new Set(['claude.md', 'agents.md', 'docs/.ia/readme.md', '.ia/readme.md'])

const RE_ARQUIVO_E_LINHA = /(?:^|[\s`"'(,])((?:[\w.-]+\/)*[\w.-]+\.[A-Za-z0-9]{1,8}):(\d+)(?:[-–](\d+))?(?![\w/])/g

/** Acha o arquivo citado numa das pastas (a da fase, depois a do projeto). Caminho com `..` ou absoluto nunca sai da pasta. */
function resolverArquivoCitado(arquivo: string, pastas: readonly string[]): string | null {
  const limpo = arquivo.replace(/\\/g, '/').replace(/^\.\//, '')
  if (!limpo || limpo.startsWith('/') || /^[a-z]:/i.test(limpo) || limpo.split('/').includes('..')) return null
  for (const p of pastas) {
    const caminho = join(p, limpo)
    try {
      if (existsSync(caminho) && statSync(caminho).isFile()) return caminho
    } catch {
      // segue para a próxima pasta
    }
  }
  return null
}

/**
 * Item 22 (docs/G29-MELHORIAS-POR-AGENTE.md §4 item 1): para cada `arquivo:linha` (ou `arquivo:ini-fim`) citado na instrução da fase, o
 * harness lê o trecho (±20 linhas, até 6 referências e 4 mil caracteres no total) e o anexa ao pedido do dev, numerado, para ele não
 * reler o arquivo inteiro (o `testar.mjs` do laboratório tem 86 KB e o dev o lia todo para acrescentar um caso: 65 a 139 s por fase).
 * Arquivo que não existe: "não encontrado". Arquivo grande citado SEM linha: só o aviso para ler por trecho. Vazio sem nada a dizer.
 * `arquivosCitados` é o de `arquiteta.ts` (os arquivos que a instrução cita, sem os exemplos de comando); `pastas` são onde procurar.
 */
export function blocoDosTrechosCitados(
  instrucao: string,
  pastas: readonly string[],
  arquivosCitados: (instrucao: string) => string[]
): string {
  const referencias: Array<{ arquivo: string; ini: number; fim: number }> = []
  const vistas = new Set<string>()
  RE_ARQUIVO_E_LINHA.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = RE_ARQUIVO_E_LINHA.exec(instrucao))) {
    const ini = Number(m[2])
    const fim = m[3] ? Number(m[3]) : ini
    if (!(ini >= 1) || fim < ini) continue
    const chave = `${m[1]}:${ini}-${fim}`
    if (vistas.has(chave)) continue
    vistas.add(chave)
    referencias.push({ arquivo: m[1]!, ini, fim })
  }
  const itens: string[] = []
  let usados = 0
  let cortou = false
  for (const ref of referencias.slice(0, TRECHOS_CITADOS.referencias)) {
    const rotulo = `\`${ref.arquivo}:${ref.ini}${ref.fim !== ref.ini ? `-${ref.fim}` : ''}\``
    const caminho = resolverArquivoCitado(ref.arquivo, pastas)
    if (!caminho) {
      itens.push(`- ${rotulo}: não encontrado`)
      continue
    }
    let linhas: string[]
    try {
      linhas = readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n').split('\n')
      if (linhas.length > 1 && linhas[linhas.length - 1] === '') linhas.pop() // a quebra de linha final não é uma linha
    } catch {
      itens.push(`- ${rotulo}: não consegui ler`)
      continue
    }
    if (ref.ini > linhas.length) {
      itens.push(`- ${rotulo}: o arquivo só tem ${linhas.length} linha(s)`)
      continue
    }
    const de = Math.max(1, ref.ini - TRECHOS_CITADOS.contexto)
    const ate = Math.min(linhas.length, ref.fim + TRECHOS_CITADOS.contexto)
    const largura = String(ate).length
    const corpo: string[] = []
    for (let n = de; n <= ate; n++) {
      const linha = `${String(n).padStart(largura, ' ')}| ${linhas[n - 1]}`
      if (usados + linha.length + 1 > TRECHOS_CITADOS.caracteres) {
        cortou = true
        break
      }
      corpo.push(linha)
      usados += linha.length + 1
    }
    if (!corpo.length) {
      cortou = true
      break
    }
    itens.push(`**${rotulo}** (linhas ${de}-${de + corpo.length - 1} de ${linhas.length})\n\`\`\`\n${corpo.join('\n')}\n\`\`\``)
    if (cortou) break
  }
  if (referencias.length > TRECHOS_CITADOS.referencias) itens.push(`(mais ${referencias.length - TRECHOS_CITADOS.referencias} referência(s) não lida(s): o teto é ${TRECHOS_CITADOS.referencias})`)
  if (cortou) itens.push(`(o teto de ${TRECHOS_CITADOS.caracteres} caracteres de trechos acabou: leia o resto por trecho — \`sed -n 'ini,fimp' arquivo\`)`)

  // Arquivo citado sem linha (item 11): pequeno (< 8 KB) é molde e vai INTEIRO, numerado, até 3 deles e dentro do teto total;
  // grande, só o aviso. (Os que já têm trecho lido acima, e os que já estão no system prompt, ficam de fora.)
  const comLinha = new Set(referencias.map((r) => r.arquivo.replace(/^\.\//, '').toLowerCase()))
  const grandes: string[] = []
  const moldes: string[] = []
  const vistos = new Set<string>()
  for (const citado of arquivosCitados(instrucao)) {
    const nome = citado.replace(/^\.\//, '')
    const chave = nome.replace(/\\/g, '/').toLowerCase()
    if (comLinha.has(chave) || vistos.has(chave) || JA_NO_PREFIXO.has(chave)) continue
    vistos.add(chave)
    const caminho = resolverArquivoCitado(nome, pastas)
    if (!caminho) continue
    try {
      const bytes = statSync(caminho).size
      if (bytes >= TRECHOS_CITADOS.arquivoInteiroBytes) {
        grandes.push(`- \`${nome}\`: arquivo de ${Math.round(bytes / 1024)} KB: leia por trecho (\`grep -n\`, \`sed -n\`)`)
        continue
      }
      if (moldes.length >= TRECHOS_CITADOS.arquivosInteiros) {
        grandes.push(`- \`${nome}\`: ${Math.max(1, Math.round(bytes / 1024))} KB (o pedido já leva ${TRECHOS_CITADOS.arquivosInteiros} arquivos inteiros): leia-o você`)
        continue
      }
      const linhas = readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n').split('\n')
      if (linhas.length > 1 && linhas[linhas.length - 1] === '') linhas.pop()
      const largura = String(linhas.length).length
      const corpo = linhas.map((l, i) => `${String(i + 1).padStart(largura, ' ')}| ${l}`).join('\n')
      if (usados + corpo.length + 1 > TRECHOS_CITADOS.caracteres) {
        grandes.push(`- \`${nome}\`: ${Math.max(1, Math.round(bytes / 1024))} KB (o teto de ${TRECHOS_CITADOS.caracteres} caracteres de trechos acabou): leia-o você`)
        continue
      }
      usados += corpo.length + 1
      moldes.push(`**\`${nome}\`** (inteiro: ${linhas.length} linha${linhas.length === 1 ? '' : 's'}, ${Math.max(1, Math.round(bytes / 1024))} KB)\n\`\`\`\n${corpo}\n\`\`\``)
    } catch {
      // arquivo sumiu entre a checagem e a leitura: sem aviso
    }
  }
  const partes: string[] = []
  if (itens.length || moldes.length) partes.push(`Trechos citados no plano (já lidos; use-os em vez de reler o arquivo inteiro):\n\n${[...itens, ...moldes].join('\n\n')}`)
  if (grandes.length) partes.push(`Arquivos grandes citados no plano:\n${grandes.slice(0, 4).join('\n')}`)
  return partes.length ? `\n\n${partes.join('\n\n')}` : ''
}

/** O bloco do pacote do TECHLEAD com os padrões que ele precisa declarar conferidos (`julgar_fase.padroes_conferidos`). Vazio sem padrão de fato. */
export function blocoDePadroesParaOTechlead(numero: number, padroes: readonly string[] | undefined): string {
  const reais = padroesDeFato(padroes)
  if (!reais.length) return ''
  return `\n\n**Padrões desta fase** (o plano os prometeu; confira \`fases/fase-${numero}.diff\` contra CADA um e declare \`padroes_conferidos: true\` em julgar_fase — se algum não é cumprido, reprove dizendo qual):\n${reais.map((p) => `- ${p}`).join('\n')}`
}

const caminhoDaVerificacao = (pastaFases: string, numero: number, quando: 'antes' | 'depois'): string =>
  join(pastaFases, `verificacao-fase-${numero}.${quando}.json`)

/**
 * Roda os comandos de verificação UM A UM (lint e typecheck brigam por CPU e por cache) e guarda as últimas linhas de cada.
 * `rodar` é o `executarBruto` de `arquiteta.ts` com o teto de tempo — este módulo não sabe executar, só ordenar e medir.
 */
export async function rodarVerificacoes(
  comandos: readonly string[],
  rodar: (comando: string) => Promise<{ saida: string; codigo: number; estourou?: boolean }>
): Promise<ResultadoDeVerificacao[]> {
  const saida: ResultadoDeVerificacao[] = []
  for (const comando of comandos) {
    const inicio = Date.now()
    const r = await rodar(comando)
    const ms = Date.now() - inicio
    const carga = cargaDaMaquina()
    // Saída cortada: o que veio antes do corte não diz quem passa e quem falha (rodada 9, item 3).
    const vermelhos = r.codigo !== 0 && !r.estourou ? vermelhosDoTeste(r.saida) : []
    saida.push({
      comando,
      codigo: r.codigo,
      linhas: r.saida.split('\n').slice(-TETOS_DOS_AGENTES.linhasDaVerificacao).map((l) => l.slice(0, 300)),
      ms,
      ...(carga ? { carga } : {}),
      ...(vermelhos.length ? { vermelhos } : {}),
      ...(r.estourou ? { estourou: true } : {})
    })
  }
  return saida
}

/**
 * Grava a LINHA DE BASE da fase (`fases/verificacao-fase-N.antes.json`) e devolve a que vale. Na primeira tentativa vale a medida de
 * agora. Numa tentativa seguinte (o techlead reprovou e mandou o dev de novo com um complemento) um comando que PASSAVA na base
 * anterior e falha agora continua valendo como passava: quem o quebrou foi a tentativa que falhou, e o conserto é desta fase — medir
 * a base outra vez, com o defeito já dentro, faria "já falhava antes" de uma falha que a própria fase criou.
 * Nunca lança: arquivo da base anterior ilegível = a medida de agora.
 */
export function gravarBaseDaVerificacao(
  pastaFases: string,
  numero: number,
  tentativa: number,
  agora: ResultadoDeVerificacao[],
  /** Item 1: a fase cujo "depois" foi reaproveitado como esta base (o JSON grava `"reaproveitado de": "fase M"`). */
  reaproveitadoDe?: number
): ResultadoDeVerificacao[] {
  const caminho = caminhoDaVerificacao(pastaFases, numero, 'antes')
  let anterior = new Map<string, ResultadoDeVerificacao>()
  try {
    if (tentativa > 1 && existsSync(caminho)) {
      const lido = JSON.parse(readFileSync(caminho, 'utf8')) as { resultados?: ResultadoDeVerificacao[] }
      anterior = new Map((lido.resultados ?? []).map((r) => [r.comando, r]))
    }
  } catch {
    anterior = new Map()
  }
  const vale = agora.map((r) => {
    const antes = anterior.get(r.comando)
    return antes && antes.codigo === 0 && r.codigo !== 0 && !r.estourou ? antes : { ...r, tentativa }
  })
  try {
    mkdirSync(pastaFases, { recursive: true })
    writeFileSync(caminho, JSON.stringify({ numero, tentativa, ...(reaproveitadoDe ? { 'reaproveitado de': `fase ${reaproveitadoDe}` } : {}), resultados: vale }, null, 2) + '\n', 'utf8')
  } catch {
    // a linha de base é evidência: sem gravar, ela vale na memória desta chamada e o julgamento segue
  }
  return vale
}

/**
 * Item 1 do PENDENCIAS-V2 (REIN 27/10: a verificação mecânica do Web custou ~12 min, seis comandos com `build` antes e depois de
 * cada fase): o "antes" de uma fase pode ser o "depois" da fase anterior `ok` do MESMO repositório quando nada mudou no
 * repositório desde então. `fecharVerificacao` grava no `.depois.json` a assinatura da árvore de trabalho (`arvore`, o hash que
 * `arquiteta.ts` mede); aqui, se a assinatura de agora é a mesma e os comandos são os mesmos, os resultados de lá valem como a
 * base de cá. `null` quando não dá para reaproveitar (sem arquivo, árvore diferente, comandos diferentes, JSON ilegível).
 */
/** 08/11: a base gravada na primeira volta da tentativa — a retomada da dúvida compara com ela, não com a árvore que o dev já mexeu. */
export function lerBaseDaVerificacao(pastaFases: string, numero: number): ResultadoDeVerificacao[] | null {
  try {
    const caminho = caminhoDaVerificacao(pastaFases, numero, 'antes')
    if (!existsSync(caminho)) return null
    const lido = JSON.parse(readFileSync(caminho, 'utf8')) as { resultados?: ResultadoDeVerificacao[] }
    return lido.resultados?.length ? lido.resultados : null
  } catch {
    return null
  }
}

/**
 * 08/11 (6.4 da REIN): `executar_fase` com `resposta_ao_dev` só vale para a fase cuja última volta foi DÚVIDA do dev (ou o teste vermelho
 * que o parou), com a sessão dele guardada. É o que deixa o techlead responder sem abrir tentativa nem triagem — a dúvida é dele.
 */
/** 15/11 (avaliação das rodadas da REIN, 1.5): quantas vezes o recado volta à sessão guardada do dev na mesma tentativa; depois, tentativa nova como sempre. */
export const TETO_DE_VOLTAS_NA_SESSAO = 2

export function conferirRespostaAoDev(
  a: Atividade | null | undefined,
  numero: number
): { ok: true; fase: Fase; atividade: Atividade; sessionId: string; modelo: string; daReprovacao: boolean } | { ok: false; mensagem: string } {
  if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
  if (a.estado !== 'executando') return { ok: false, mensagem: `estado atual é "${a.estado}" — a atividade precisa estar "executando" para responder ao dev` }
  const fase = a.fases.find((f) => f.numero === numero)
  if (!fase) return { ok: false, mensagem: `não existe a fase ${numero} (a atividade tem ${a.fases.length})` }
  // 15/11 (1.5): a reprovação por UM ponto (julgar_fase passou: false + ajuste_na_fase) deixa a fase pendente com a marca `voltaNaSessao`;
  // o recado volta à sessão guardada do dev, sem tentativa nova, até `TETO_DE_VOLTAS_NA_SESSAO` por tentativa.
  if (fase.estado === 'pendente' && fase.voltaNaSessao && !fase.aguardaTriagem) {
    if ((fase.voltasNaSessao ?? 0) >= TETO_DE_VOLTAS_NA_SESSAO) {
      return { ok: false, mensagem: `a fase ${numero} já teve ${TETO_DE_VOLTAS_NA_SESSAO} voltas na sessão do dev nesta tentativa: o recado vai por \`instrucao\` (tentativa nova).` }
    }
    if (!fase.sessionId || !fase.modelo) {
      return { ok: false, mensagem: `a sessão do dev da fase ${numero} não foi guardada: rode executar_fase com \`instrucao\` levando o recado (tentativa nova).` }
    }
    return { ok: true, fase, atividade: a, sessionId: fase.sessionId, modelo: fase.modelo, daReprovacao: true }
  }
  if (fase.estado !== 'em-curso' || !ehDuvidaDoDev(fase.impasse)) {
    return {
      ok: false,
      mensagem: `resposta_ao_dev só vale para a fase cuja última volta foi DÚVIDA do dev (ou o teste vermelho que o parou) ou que você reprovou com ajuste_na_fase (um ponto só, num arquivo da fase); a fase ${numero} ("${fase.nome}") está "${fase.estado}"${fase.impasse ? ` com impasse "${fase.impasse.motivo}" (esse vai à triagem)` : ', sem dúvida pendente'}. Para refazer com um complemento, julgue a tentativa e use \`instrucao\`.`
    }
  }
  if (!fase.sessionId || !fase.modelo) {
    return { ok: false, mensagem: `a sessão do dev da fase ${numero} não foi guardada: julgue passou: false e reexecute com \`instrucao\` levando a sua resposta.` }
  }
  return { ok: true, fase, atividade: a, sessionId: fase.sessionId, modelo: fase.modelo, daReprovacao: false }
}

export function verificacaoReaproveitavel(
  pastaFases: string,
  numeroAnterior: number,
  comandos: readonly string[],
  arvoreAgora: string | null
): ResultadoDeVerificacao[] | null {
  if (!arvoreAgora) return null
  try {
    const caminho = caminhoDaVerificacao(pastaFases, numeroAnterior, 'depois')
    if (!existsSync(caminho)) return null
    const lido = JSON.parse(readFileSync(caminho, 'utf8')) as { arvore?: unknown; resultados?: ResultadoDeVerificacao[] }
    if (lido.arvore !== arvoreAgora) return null
    const deLa = new Map((lido.resultados ?? []).map((r) => [r.comando, r]))
    if (comandos.some((c) => !deLa.has(c))) return null
    return comandos.map((c) => deLa.get(c)!)
  } catch {
    return null
  }
}

/**
 * 16/11 (rodada 8 da REIN, item 8): os nomes CURTOS (a classe de teste) dos vermelhos de um comando, quando TODOS já eram conhecidos: estão na lista que o Jean aceitou
 * no projeto (`.vermelhos-aceitos.json`) ou já estavam vermelhos na base do mesmo comando. `null` quando o comando passou, não traz nome de teste, ou tem algum vermelho
 * que não é conhecido (esse é da fase).
 */
export function antigosDoVermelho(
  depois: Pick<ResultadoDeVerificacao, 'codigo' | 'vermelhos'> | undefined,
  base: Pick<ResultadoDeVerificacao, 'codigo' | 'vermelhos'> | undefined,
  aceitos?: ReadonlySet<string>
): string[] | null {
  if (!depois || depois.codigo === 0 || !depois.vermelhos?.length) return null
  const conhecidos = new Set<string>([...(aceitos ?? []), ...(base && base.codigo !== 0 ? (base.vermelhos ?? []) : [])])
  if (!depois.vermelhos.every((v) => conhecidos.has(v))) return null
  const curtos = depois.vermelhos.map((v) => ((v.split(/\s*>\s*/)[0] ?? v).trim().split(/[\\/]/).pop() ?? v).trim())
  return [...new Set(curtos.filter(Boolean))]
}

/** Até dois nomes curtos de vermelho antigo para a linha ("OsFiltroPorAtividadeTest, RotasFechadasTest (+1)"). */
export function nomesDosAntigos(antigos: readonly string[]): string {
  return `${antigos.slice(0, 2).join(', ')}${antigos.length > 2 ? ` (+${antigos.length - 2})` : ''}`
}

/**
 * Depois do dev: compara com a base, grava `fases/verificacao-fase-N.depois.json` e monta o bloco que `executar_fase` devolve e
 * o `verificacao` que a fase guarda. NOVO = passava antes e falha agora (ou não havia base: sem prova de que já falhava, vale como
 * da fase); "já falhava" = a base também falhava, e isso é dito mas não bloqueia. `arvore` (item 1) é a assinatura da árvore de
 * trabalho medida junto com o "depois": é o que deixa a fase seguinte reaproveitá-lo como "antes".
 */
export function fecharVerificacao(
  pastaFases: string,
  numero: number,
  base: ResultadoDeVerificacao[],
  depois: ResultadoDeVerificacao[],
  arvore: string | null = null,
  aceitos?: ReadonlySet<string>
): {
  resultados: { comando: string; codigo: number; antes: number | null; ms?: number; carga?: CargaDaMaquina; area?: string; antigos?: string[]; estourou?: boolean; pulada?: boolean; motivo?: string }[]
  verificacao: VerificacaoDaFase
  bloco: string
} {
  // 16/11 (rodada 9, item 4): o agente lê o comando de DENTRO do embrulho (o `docker run` de ~300 caracteres escondia o fim do resumo, de 1000 caracteres).
  const rot = (c: string): string => comandoDeDentroDoEmbrulho(c)
  const daBase = new Map(base.map((r) => [r.comando, r]))
  const antigosDe = (comando: string): string[] | null => antigosDoVermelho(depois.find((x) => x.comando === comando), daBase.get(comando), aceitos)
  const resultados = depois.map((r) => {
    const antigos = antigosDe(r.comando)
    return {
      comando: r.comando,
      codigo: r.codigo,
      antes: daBase.get(r.comando)?.codigo ?? null,
      ...(r.ms !== undefined ? { ms: r.ms } : {}),
      ...(r.carga ? { carga: r.carga } : {}),
      ...(r.area ? { area: r.area } : {}),
      ...(antigos ? { antigos } : {}),
      ...(r.estourou ? { estourou: true, motivo: motivoDoComandoSemVeredito(r, TETOS_DOS_AGENTES.tempoDaVerificacaoMs) } : {}),
      ...(r.pulada ? { pulada: true } : {})
    }
  })
  const semVeredito = (comando: string): boolean => !!depois.find((x) => x.comando === comando)?.estourou
  /**
   * 15/11 (C1): numa ÁREA do mapa o vermelho é por NOME — a área que já tinha o teste A vermelho na base e agora tem A e B só traz o B como
   * novo. Sem nome em um dos lados (formato que não reconheço) vale o código de saída: base vermelha = já falhava.
   */
  const vermelhosNovosDaArea = (comando: string): string[] | null => {
    const d = depois.find((x) => x.comando === comando)
    const b = daBase.get(comando)
    if (!d?.area || !b || b.codigo === 0 || !d.vermelhos?.length || !b.vermelhos?.length) return null
    return d.vermelhos.filter((v) => !b.vermelhos!.includes(v))
  }
  const areaDe = (comando: string): string | undefined => depois.find((x) => x.comando === comando)?.area
  const ambienteDe = (comando: string): string | undefined => depois.find((x) => x.comando === comando && x.codigo !== 0)?.ambiente
  const nova = (r: { comando: string; codigo: number; antes: number | null }): boolean => {
    if (r.codigo === 0 || semVeredito(r.comando)) return false
    // 20/11: ambiente que não serve não é falha do dev (o techlead ficava sem saída: a recusa mandava reexecutar um dev sem o que corrigir).
    if (ambienteDe(r.comando)) return false
    // 15/11 (C1): área SEM linha de base não bloqueia — a Api da REIN tem vermelhos antigos conhecidos; vira aviso (`semBase`).
    if (r.antes === null && areaDe(r.comando)) return false
    if (r.antes === null || r.antes === 0) return true
    const novosNomes = vermelhosNovosDaArea(r.comando)
    return novosNomes !== null && novosNomes.length > 0
  }
  // 16/11 (rodada 8, item 8): o comando cujos testes vermelhos são TODOS antigos (já na lista que o Jean aceitou, ou vermelhos na base) é antigo mesmo sem linha de
  // base do comando; a linha dizia só "1" e duas sessões leram o vermelho aceito (OsFiltroPorAtividadeTest) como falha da fase.
  const antiga = (r: { comando: string; codigo: number; antes: number | null }): boolean => r.codigo !== 0 && !semVeredito(r.comando) && !ambienteDe(r.comando) && !nova(r) && ((r.antes !== null && r.antes !== 0) || antigosDe(r.comando) !== null)
  const semBase = resultados.filter((r) => r.codigo !== 0 && !r.estourou && r.antes === null && areaDe(r.comando) && antigosDe(r.comando) === null)
  const cortados = depois.filter((r) => r.estourou)
  const ensaioDeAmbiente = depois.find((r) => r.codigo !== 0 && r.ambiente)?.ambiente
  const novas = resultados.filter(nova).map(({ comando, codigo }) => ({ comando, codigo }))
  const antigas = resultados.filter(antiga).map(({ comando, codigo }) => ({ comando, codigo }))
  const resumo = resultados
    .map((r) => `\`${rot(r.comando)}\` → ${r.codigo} (antes ${r.antes ?? '?'}${ambienteDe(r.comando) ? ', não rodou por ambiente' : r.estourou ? `, ${r.pulada ? 'não rodou' : textoDoComandoCortado(TETOS_DOS_AGENTES.tempoDaVerificacaoMs)}` : nova(r) ? ', NOVO' : antiga(r) ? (r.antigos?.length ? `, antigo: ${nomesDosAntigos(r.antigos)}` : ', já falhava') : ''})`)
    .join(' · ')
  try {
    mkdirSync(pastaFases, { recursive: true })
    writeFileSync(caminhoDaVerificacao(pastaFases, numero, 'depois'), JSON.stringify({ numero, ...(arvore ? { arvore } : {}), resultados: depois }, null, 2) + '\n', 'utf8')
  } catch {
    // idem à base: o bloco abaixo já leva as linhas que importam
  }
  const linhasDaFalha = (comandos: { comando: string }[], titulo: string): string =>
    comandos
      .map((c) => {
        const r = depois.find((x) => x.comando === c.comando)
        if (r?.area) {
          const nomes = vermelhosNovosDaArea(c.comando) ?? r.vermelhos ?? []
          return `Vermelho novo na área ${r.area}: ${nomes.length ? nomes.join('; ') : '(sem nome reconhecido na saída)'} — \`${rot(c.comando)}\`, últimas linhas:\n\`\`\`\n${r.linhas.join('\n') || '(sem saída)'}\n\`\`\``
        }
        return `${titulo} \`${rot(c.comando)}\` — últimas linhas:\n\`\`\`\n${(r?.linhas ?? []).join('\n') || '(sem saída)'}\n\`\`\``
      })
      .join('\n')
  const bloco =
    `\n\n**Verificação do projeto** (o harness rodou antes e depois do dev; JSON em \`fases/verificacao-fase-${numero}.antes.json\` e \`.depois.json\`): ${resumo}` +
    (novas.length
      ? `\n${linhasDaFalha(novas, 'Falha NOVA:')}\n⚠ passava antes da fase e falha agora: julgar_fase não aceita passou: true. Mande o dev corrigir (passou: false e executar_fase de novo com um complemento na instrução) ou marque falhou.`
      : '') +
    // 20/11: o ensaio que não rodou por causa do ambiente é AVISO (como a área sem base): não bloqueia `julgar_fase` e diz o que fazer.
    (ensaioDeAmbiente
      ? `\n⚠ ensaio não rodou por ambiente: ${ensaioDeAmbiente}. Não é falha do dev e não bloqueia julgar_fase passou: true. Siga: julgue a fase pelo código e pelo teste dela; o critério de API fica para a QA (com o ambiente de pé) ou vira pendência.`
      : '') +
    semBase
      .map((r) => {
        const d = depois.find((x) => x.comando === r.comando)!
        const nomes = d.vermelhos ?? []
        return `\n⚠ área ${d.area} sem linha de base: ${nomes.length || '?'} vermelhos (${nomes.join('; ') || 'sem nome reconhecido na saída'}) — não sei se são desta fase; confira antes de julgar.`
      })
      .join('') +
    (antigas.length ? `\n(${antigas.map((a) => `\`${rot(a.comando)}\`${antigosDe(a.comando)?.length ? ` (antigo: ${nomesDosAntigos(antigosDe(a.comando)!)})` : ''}`).join(', ')} já falhava antes da fase: não é desta fase e não bloqueia; vermelho que já estava na linha de base não volta ao dev.)` : '') +
    // 16/11 (rodada 9, item 3): o comando cortado nos 120 s não diz nada: nem vermelho novo, nem antigo. O texto diz o que fazer com ele.
    cortados
      .map((r) =>
        r.pulada
          ? `\n⚠ ${r.linhas.join(' ')}`
          : `\n⚠ \`${rot(r.comando)}\` ${textoDoComandoCortado(TETOS_DOS_AGENTES.tempoDaVerificacaoMs)}: não é vermelho novo nem antigo, e o que ele imprimiu antes do corte não entrou na comparação. A suíte inteira do review é quem o cobre.`
      )
      .join('')
  return {
    resultados,
    verificacao: { nova_falha: novas.length > 0, resumo: resumo.slice(0, 1000), ...(novas.length ? { novas } : {}), ...(antigas.length ? { antigas } : {}), ...(ensaioDeAmbiente ? { ensaio_ambiente: ensaioDeAmbiente.slice(0, 400) } : {}) },
    bloco
  }
}

/** 15/11 (avaliação das rodadas da REIN, 1.2): quantas vezes a falha NOVA da verificação volta à sessão do dev antes de ir ao techlead, por tentativa. */
export const TETO_DE_VOLTAS_DA_VERIFICACAO = 2

/**
 * 15/11 (1.2): as falhas NOVAS da verificação que o dev conserta na mesma sessão — comando do projeto (tipos, lint, format, `excecoes:contar`)
 * e área do mapa de testes. Fora: o ensaio de API (falha ou adiamento não são do dev) e a falha que já existia (`nova_falha` só lista as novas,
 * `antes` diferente de 0 nunca entra). Vazio = nada a devolver.
 */
export function falhasQueVoltamAoDev(verificacao: Pick<VerificacaoDaFase, 'novas'> | undefined, comandoDoEnsaio: string): { comando: string; codigo: number }[] {
  return (verificacao?.novas ?? []).filter((n) => n.comando !== comandoDoEnsaio)
}

/** O pedido da volta ao dev (a MESMA sessão): o comando e as últimas linhas de cada falha nova, e "corrija só isto, rode e relate". */
export function pedidoDaVoltaDaVerificacao(falhas: readonly { comando: string; codigo: number }[], resultados: readonly ResultadoDeVerificacao[], volta: number): string {
  const corpo = falhas
    .map((f) => {
      const r = resultados.find((x) => x.comando === f.comando)
      const nomes = r?.area && r.vermelhos?.length ? ` (testes vermelhos: ${r.vermelhos.slice(0, 8).join('; ')})` : ''
      return `\`${f.comando}\` saiu ${f.codigo}${nomes} — últimas linhas:\n\`\`\`\n${(r?.linhas ?? []).slice(-TETOS_DOS_AGENTES.linhasDaVerificacao).join('\n') || '(sem saída)'}\n\`\`\``
    })
    .join('\n\n')
  return (
    `A verificação do projeto, rodada pelo harness depois da sua entrega, achou ${falhas.length === 1 ? 'uma falha NOVA' : `${falhas.length} falhas NOVAS`} (passava antes da fase; volta ${volta} de ${TETO_DE_VOLTAS_DA_VERIFICACAO}):\n\n${corpo}\n\n` +
    'Corrija SÓ isto, sem mexer no que não é desta falha. Rode o comando acima uma vez, até sair 0, e relate em uma linha o que mudou e o que ele deu. Se a falha não é da sua fase ou não cabe nela, nova DÚVIDA — não investigue.'
  )
}

/**
 * 14/11 (ponto 5 da avaliação da semana, docs/AVALIACAO-PONTO-5-FERRAMENTAS.md): o que a tentativa anterior errou, no pedido da seguinte —
 * o veredito do techlead e as últimas linhas da verificação que falhou nela (o `.depois.json` ainda é o dela). A resposta do julgar_fase
 * prometia "o dev recebe o que falhou na instrução", e 19 de 65 retentativas da semana de 09/11 saíram com o pedido idêntico: na fase 3 dos
 * dois e-mails o veredito listava as linhas das fixtures do vue-tsc e o dev da tentativa 3 não mexeu em nada. `''` na primeira tentativa.
 */
export function blocoDaTentativaAnterior(pastaFases: string, fase: Pick<Fase, 'numero' | 'tentativa' | 'ultimaFalha' | 'verificacao'>): string {
  const f = fase.ultimaFalha
  if (!f || fase.tentativa <= 1 || f.tentativa >= fase.tentativa) return ''
  let verificacao = ''
  const novas = fase.verificacao?.novas ?? []
  if (novas.length) {
    try {
      const depois = JSON.parse(readFileSync(caminhoDaVerificacao(pastaFases, fase.numero, 'depois'), 'utf8')) as { resultados?: ResultadoDeVerificacao[] }
      verificacao = novas
        .map((n) => {
          const r = (depois.resultados ?? []).find((x) => x.comando === n.comando)
          return `\`${n.comando}\` (código ${n.codigo}) — últimas linhas:\n\`\`\`\n${(r?.linhas ?? []).slice(-25).join('\n') || '(sem saída)'}\n\`\`\``
        })
        .join('\n')
    } catch {
      verificacao = novas.map((n) => `\`${n.comando}\` saiu ${n.codigo}`).join('; ')
    }
  }
  return (
    `\n\n**A tentativa ${f.tentativa} desta fase falhou.** O que o techlead viu:\n${f.veredito}` +
    (verificacao ? `\n\nA verificação do projeto que falhou nela:\n${verificacao}` : '') +
    '\n\nComece por aí: é isso que esta tentativa tem de resolver.'
  )
}

/** O bloco que vai no PEDIDO do dev (depois da instrução): o status em JSON e, se o projeto declara, o smoke que o harness já rodou. */
export function blocoDoPacoteDoDev(
  status: StatusParaODev,
  smoke?: { comando: string; codigo: number; saida: string } | null
): string {
  const partes = [
    '---',
    '**Status da atividade, do harness** (não é instrução: é onde você está no plano — ajuste o seu trabalho a isto):',
    '```json',
    JSON.stringify(status, null, 2),
    '```',
    'Não toque nos arquivos de `naoTocar`: são de outras fases ainda pendentes. Se a sua fase não pode ser cumprida sem tocá-los, pare e diga no resumo.'
  ]
  if (smoke) {
    partes.push(
      '',
      `**Smoke que o harness rodou ANTES de você começar** (\`${smoke.comando}\` saiu ${smoke.codigo}${smoke.codigo === 0 ? '' : ' — o projeto já estava quebrado, e isso NÃO é da sua fase'}):`,
      '```',
      smoke.saida.split('\n').slice(-20).join('\n').slice(0, 2000),
      '```'
    )
  }
  return `\n\n${partes.join('\n')}`
}

/**
 * O `comandoDeFumaca` do `ambientes.json` (campo opcional: o comando que diz se o projeto SOBE, mais barato que a suíte).
 * Lido do JSON cru porque `lerAmbientes` valida e reconstrói cada ambiente, e um campo que ele não conhece não sobrevive;
 * prefere o ambiente da atividade, depois o primeiro que declara. Nunca lança: sem arquivo ou campo, não há smoke.
 */
export function comandoDeFumaca(pastaIA: string, ambienteDaAtividade?: string): string | null {
  try {
    const caminho = join(pastaIA, 'environment', 'ambientes.json')
    if (!existsSync(caminho)) return null
    const bruto = JSON.parse(readFileSync(caminho, 'utf8')) as Record<
      string,
      { comandoDeFumaca?: unknown }
    >
    const doAmbiente = ambienteDaAtividade ? bruto[ambienteDaAtividade]?.comandoDeFumaca : undefined
    if (typeof doAmbiente === 'string' && doAmbiente.trim()) return doAmbiente.trim()
    for (const v of Object.values(bruto))
      if (typeof v?.comandoDeFumaca === 'string' && v.comandoDeFumaca.trim())
        return v.comandoDeFumaca.trim()
  } catch {
    // ambientes.json torto não derruba a fase: sem smoke
  }
  return null
}

/**
 * 08/11 (6.4 da REIN): o rascunho do plano. Cada `definir_fases` (gravado OU recusado) guarda os argumentos aqui, e o `ajustar_plano`
 * aplica só o que muda por cima dele. Na 6.4 a Arquiteta escreveu o plano inteiro (18 KB, ~95 s) quatro vezes: duas por recusa de forma
 * (o `repositorio` de uma fase) e uma para trocar o texto de um `comoProvar`.
 */
const ARQUIVO_RASCUNHO_DO_PLANO = 'plano-rascunho.json'

export const DICA_DO_RASCUNHO =
  'O rascunho deste plano ficou guardado: corrija SÓ o que a recusa diz com ajustar_plano (a fase pelo número e os campos novos), sem reescrever o plano inteiro.'

export function gravarRascunhoDoPlano(pastaDaAtividade: string, args: unknown): void {
  try {
    escreverAtomico(join(pastaDaAtividade, ARQUIVO_RASCUNHO_DO_PLANO), JSON.stringify(args, null, 2))
  } catch {
    // sem rascunho, o ajustar_plano pede o plano inteiro de novo
  }
}

export function lerRascunhoDoPlano(pastaDaAtividade: string): Record<string, unknown> | null {
  try {
    const caminho = join(pastaDaAtividade, ARQUIVO_RASCUNHO_DO_PLANO)
    if (!existsSync(caminho)) return null
    const r = JSON.parse(readFileSync(caminho, 'utf8')) as unknown
    return r && typeof r === 'object' && Array.isArray((r as { fases?: unknown }).fases) ? (r as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export type AjusteDoPlano = { numero: number; remover?: boolean } & Record<string, unknown>

/** Aplica os ajustes ao rascunho: cada fase pelo número (posição), `null` apaga o campo, `remover` tira a fase. Puro. */
export function aplicarAjustesAoRascunho(
  rascunho: Record<string, unknown>,
  mudancas: { ajustes?: readonly AjusteDoPlano[]; teste_final?: string; criterios_aceite?: string; escopo_de_teste?: string; qa?: unknown; testes_antigos?: unknown; sem_prova_executada?: unknown }
): { ok: true; args: Record<string, unknown> } | { ok: false; motivo: string } {
  const args = JSON.parse(JSON.stringify(rascunho)) as Record<string, unknown> & { fases: Array<Record<string, unknown>> }
  const nada = !mudancas.ajustes?.length && mudancas.teste_final === undefined && mudancas.criterios_aceite === undefined && mudancas.escopo_de_teste === undefined && mudancas.qa === undefined && mudancas.testes_antigos === undefined && mudancas.sem_prova_executada === undefined
  if (nada) return { ok: false, motivo: 'nenhum ajuste: diga as fases que mudam (ajustes) ou os campos do plano (teste_final, criterios_aceite, escopo_de_teste, qa).' }
  const remover = new Set<number>()
  for (const a of mudancas.ajustes ?? []) {
    const fase = args.fases[a.numero - 1]
    if (!fase) return { ok: false, motivo: `o rascunho tem ${args.fases.length} fase(s): não existe a fase ${a.numero}.` }
    if (a.remover) {
      remover.add(a.numero - 1)
      continue
    }
    for (const [campo, valor] of Object.entries(a)) {
      if (campo === 'numero' || campo === 'remover' || valor === undefined) continue
      if (valor === null) delete fase[campo]
      else fase[campo] = valor
    }
  }
  args.fases = args.fases.filter((_, i) => !remover.has(i))
  if (!args.fases.length) return { ok: false, motivo: 'os ajustes tiraram todas as fases: um plano precisa de ao menos uma.' }
  for (const campo of ['teste_final', 'criterios_aceite', 'escopo_de_teste', 'qa', 'testes_antigos', 'sem_prova_executada'] as const) {
    if (mudancas[campo] !== undefined) args[campo] = mudancas[campo]
  }
  return { ok: true, args }
}

/**
 * 08/11 (6.4 da REIN): a fase 1 do plano ("Provar a porta da Api na homologação") era de AMBIENTE — do techlead — e pedia 3 chamadas
 * autenticadas (Bearer do usuário Suporte). O `chamar_api` do techlead recusa credencial (é só da QA): a fase virou triagem e ~6 min.
 * Prova que precisa de login é da QA (o `comoProvar` do critério) ou da suíte do repositório. Recusado antes de gravar o plano.
 */
const RE_PEDE_LOGIN = /\bBearer\b|autenticad[ao]s?\b|\bcredencia(?:l|is)\b|token de (?:sess[aã]o|acesso)|\bentrar_como\b/i
const RE_CHAMA_A_API = /\b(?:GET|POST|PUT|PATCH|DELETE)\b|\/api\/|chamar_api|\bcurl\b/i

export function fasesDeAmbienteComLogin(fases: ReadonlyArray<{ nome: string; instrucao?: string; teste?: string; tipo?: string }>): string[] {
  const problemas: string[] = []
  fases.forEach((f, i) => {
    if (f.tipo !== 'ambiente') return
    const texto = `${f.instrucao ?? ''}\n${f.teste ?? ''}`
    if (RE_PEDE_LOGIN.test(texto) && RE_CHAMA_A_API.test(texto)) {
      problemas.push(
        `fase ${i + 1} ("${f.nome}"): é de ambiente (do techlead) e pede chamada AUTENTICADA à API — só a QA tem credencial; o chamar_api do techlead recusa. Prove isso pela QA (no comoProvar do critério) ou pela suíte de testes do repositório, e tire a chamada autenticada desta fase.`
      )
    }
  })
  return problemas
}
