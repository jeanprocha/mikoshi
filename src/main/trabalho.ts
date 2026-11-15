import { execFile, spawn, type ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { createInterface } from 'readline'
import { join } from 'path'
import { promisify } from 'util'
import type {
  Boletim,
  EventoDaLinhaDoTempo,
  GateDoPlano,
  ItemDoBacklog,
  ItemTrabalho,
  MikoshiEvent,
  OpcaoDaArquiteta,
  PerguntaAberta,
  ResumoAtividade
} from '../shared/types'
import {
  aplicarResumoAtividade,
  construirScriptAtividadesVivas,
  contarRegistradas,
  escolherAtividadeViva,
  interpretarAtividadesVivas,
  listaDeAtividadesVivas,
  MAPA_VAZIO,
  type MapaAtividadesVivas
} from './atividadesVivas'
import { CabineService } from './cabine'
import { sessionIdValido } from './conversas'
import { decidir } from './envelope'
import { interpretarBacklog, ordenarBacklog, slugValido } from './historicoProjeto'
import {
  diferencaDeResumos,
  eventosDeAtividadeFechada,
  eventosDoHistorico,
  mesclar,
  mudouDeAtividade
} from './linhaDoTempo'
import type { AuditLog } from './logger'
import type { Lixeira } from './lixeira'
import type { Projeto, ProjetosService } from './projetos'
import { RECONEXAO_MAX, backoffReconexao, type ServicoSsh } from './sshVps'

const execFileAsync = promisify(execFile)
const SSH_TIMEOUT_MS = 15_000
const SCP_TIMEOUT_MS = 30_000
/**
 * O teto de `pedirAtividades` (G.13 §6, correção do card FASES sumido no
 * gate do plano) — o card remonta várias vezes seguidas (troca de aba, o
 * painel reabrindo) e cada remontagem pede a lista; sem teto, cada uma
 * dispararia uma ida SSH por projeto remoto, à toa.
 */
const ATIVIDADES_VIVAS_INTERVALO_MS = 30_000
/**
 * G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11): debounce entre um evento
 * novo do JSONL que muda a linha do tempo e a reemissão dela — uma linha
 * `atividade` pode produzir mais de um evento de uma vez (fase concluída E
 * fase seguinte iniciada), e sem debounce cada um dispararia uma emissão.
 */
const LINHA_DO_TEMPO_DEBOUNCE_MS = 300
/** G.13 §11: teto de releitura do `historico.md` por `pedirLinhaDoTempo` — mesmo espírito de `ATIVIDADES_VIVAS_INTERVALO_MS`, uma ida SSH a cada 30s no máximo, não uma por clique/evento. */
const HISTORICO_LINHA_DO_TEMPO_INTERVALO_MS = 30_000
/** G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4): cache de `pedirBacklog` — uma ida SSH por host a cada 60s no máximo, não uma toda vez que o seletor da dock abre. */
const BACKLOG_CACHE_MS = 60_000
const NPM_INSTALL_TIMEOUT_MS = 3 * 60_000
/**
 * `consultar_ambiente` pode subir VPN (até ~45s, ambiente.mjs) e rodar um
 * comando remoto (até 60s) OU uma consulta SQL (até 60s) — folga generosa em
 * cima da soma para o SSH em si não ser o primeiro a estourar.
 */
const CONSULTAR_AMBIENTE_TIMEOUT_MS = 2 * 60_000
// O CONFIRMATION_TIMEOUT_MS de 10 min saiu daqui na 8.3: com o envelope
// (docs/G8-MIKOSHI-SERVIDOR.md §5) nada mais ESPERA por uma resposta, então
// não há mais o que expirar — e nada é negado por silêncio.

/** Modelo padrão de uma sessão de trabalho — mesmo ponto de partida do roteador de conversa (ROTEADOR.md). */
const MODELO_PADRAO = 'claude-sonnet-5'

/**
 * A ARQUITETA é sempre Opus por padrão — decisão do Jean, 2026-08-31.
 *
 * Não é um parâmetro genérico, e a diferença importa: ela não executa nada:
 * **ela decide.** Escreve a SPEC, quebra o trabalho em fases, julga a
 * evidência de cada uma e escolhe o modelo de cada sessão-filha. É o único
 * lugar do sistema onde um julgamento errado não é pego por ninguém depois —
 * as fases têm teste, o código tem review, o plano tem o gate; o critério
 * dela não tem revisor.
 *
 * A regra que isso protege é contra ECONOMIZAR nesse julgamento — trocá-lo por
 * um modelo mais barato e mais fraco sem ninguém notar, porque não há quem
 * revise para notar. Por isso não existe (e não deve existir) um parâmetro
 * que abaixe a arquiteta para Sonnet ou Haiku: reabriria exatamente esse
 * buraco.
 *
 * Subir é outra história — serve à MESMA regra, não a fere: gastar mais para
 * ter mais capacidade no julgamento que ninguém revisa é o oposto de
 * economizar nele. Por isso `entregar_a_arquiteta` aceita um `capricho`
 * booleano (ferramentas.ts) que troca este padrão por
 * `MODELO_ARQUITETA_CAPRICHO` numa atividade específica — nunca o inverso, e
 * nunca uma escolha livre de modelo.
 *
 * Custa: a condução de uma atividade real ficou em US$ 0,80 em Sonnet, em
 * Opus fica em alguns dólares (US$ 5 / US$ 25 por milhão de tokens de
 * entrada/saída) — e em Fable 5.1 (US$ 10 / US$ 50, o dobro de Opus) o
 * capricho custa o que custa. É gasto escolhido, e fica escrito aqui para não
 * virar surpresa em fatura.
 *
 * O que continua sendo escolha DELA é o modelo das sessões que ela abre
 * (`executar_fase`, `revisar_mudanca`) — trabalho, não julgamento.
 */
const MODELO_ARQUITETA = 'claude-opus-5-5'

/**
 * O capricho da arquiteta (ver comentário de `MODELO_ARQUITETA` acima) — só
 * para cima, só este modelo, só quando o Jean pede pelas palavras dele.
 */
export const MODELO_ARQUITETA_CAPRICHO = 'claude-fable-5-1'

type Opcoes = {
  /** Raiz do repositório da Mikoshi — onde mora ponte/ponte-trabalho.mjs (mesmo padrão de raizProjeto em index.ts). */
  raizProjeto: string
  log: AuditLog
  projetos: ProjetosService
  emit: (evt: MikoshiEvent) => void
  /** Backup para projeto LOCAL (mesma lixeira da conversa principal — o caminho já é do Windows). */
  lixeira: Lixeira
  /** G.15 (a), docs/G15-VELOCIDADE-DA-COMUNICACAO.md §6: a conexão SSH persistente — substitui `execFileAsync('ssh', …)`/`spawn('ssh', …)`/`sshComEntrada` nos pontos migrados (ver o §6 do doc para a lista). */
  servicoSsh: ServicoSsh
  /**
   * A arquiteta na VPS quer falar com o Jean (etapa 8.4b, §C).
   *
   * Injetado em vez de resolvido aqui porque "alcançar o Jean" é assunto do
   * `index.ts` — ele é quem sabe abrir o chat e alimentar o turno da conversa.
   * Este arquivo só sabe que um evento chegou pelo túnel.
   */
  aoPerguntar?: (apelido: string, pergunta: PerguntaDaArquiteta) => void
  /**
   * A atividade TERMINOU (ou parou de andar) — item 2 de
   * docs/PONTOS-FRACOS-ARQUITETA.md. Injetado pelo mesmo motivo do
   * `aoPerguntar`: alcançar o Jean é assunto do `index.ts`.
   */
  aoAvisar?: (apelido: string, aviso: AvisoDaArquiteta) => void
  /**
   * G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — a sessão `vps` do
   * terminal embutido (`src/main/terminais.ts`), injetada pelo mesmo
   * motivo de `aoPerguntar`/`aoAvisar`: "o terminal" é assunto do
   * `index.ts` (é lá que `GerenciadorTerminais` nasce), e este arquivo só
   * precisa mandar `/exit` para ela em `devolver` — nunca gerenciar um pty.
   * Ausente (mesa/web, ou testes que não montam terminal nenhum): `devolver`
   * pula o passo 1 e vai direto para tirar o marcador e relançar.
   */
  terminalVps?: {
    vivo: () => boolean
    escrever: (dados: string) => void
  }
}

/** Uma pergunta da arquiteta esperando o Jean (etapa 8.4b, §C). */
export type PerguntaDaArquiteta = {
  id: string
  /** `gate-plano` é o ok sobre o `PLAN.md`; `pergunta` é qualquer outra dúvida. */
  tipo: 'gate-plano' | 'pergunta'
  texto: string
  em?: string
  /**
   * G.15 (d), docs/G15-VELOCIDADE-DA-COMUNICACAO.md §5: a frase que a
   * arquiteta redigiu (campo `fraseParaOJean` de `aprovar_plano`/
   * `perguntar_ao_jean`, arquiteta.ts) para a Mikoshi FALAR na hora, sem
   * turno de modelo. Ausente numa sessão que ainda roda o bundle ANTERIOR a
   * esta mudança — `aoPerguntar` (index.ts) cobre a ausência com um banco de
   * frases fixas por tipo.
   */
  frase?: string
  /**
   * G.17 §A — só em `tipo: 'pergunta'`: as opções que a arquiteta escreveu em
   * `perguntar_ao_jean` (campo `opcoes`), para o cartão de decisão mostrar
   * como botões. Ausente quando ela não deu opções (a dúvida não tinha
   * caminhos claros) ou numa sessão presa a um bundle anterior.
   */
  opcoes?: OpcaoDaArquiteta[]
  /** G.17 §A: o `rotulo` da opção recomendada, quando `opcoes` veio e ela recomendou uma. */
  recomendacao?: string
  /**
   * G.17 §A: slug/título da atividade, quando já conhecidos NO INSTANTE em
   * que a pergunta chegou — usados só para o `aviso` de `aoPerguntar`
   * (index.ts) navegar direto ao cartão. `perguntasAbertas()` NÃO lê estes
   * dois campos: ela recomputa slug/titulo a partir de `atividadesVivas` a
   * cada chamada, como `gatesDoPlano()` já faz (a sincronização pode
   * terminar depois da pergunta ter chegado — ver o comentário de
   * `emitirGates`), então uma leitura estática aqui ficaria desatualizada.
   */
  slug?: string
  titulo?: string
  /**
   * G.24 §3.D (docs/G24-ANALISE-DE-USO-E-UX.md §3.D, "o gate como
   * checklist") — só em `tipo: 'gate-plano'`: as fases do plano, para
   * `gatesDoPlano()` montar o `GateDoPlano.fases` do checklist. Ausente numa
   * sessão presa a um bundle anterior a esta etapa.
   */
  fases?: Array<{ numero: number; nome: string; teste: string }>
  /** G.24 §3.D — só em `tipo: 'gate-plano'`: o `GateDoPlano.decisoes`, estruturado. */
  decisoes?: string
}

/**
 * Um aviso durável esperando ser entregue ao Jean (item 2).
 *
 * Irmão da pergunta, e pelo mesmo desenho: a pergunta sobrevive ao app fechado
 * porque vira arquivo; a CONCLUSÃO não virava nada, e uma atividade que fechava
 * com o app fechado só era descoberta quando ele reabria e reparava na falta.
 *
 * `concluida`/`cancelada` nascem na própria ferramenta, na VPS; `parada` nasce
 * no vigia (item 5) e usa o mesmo arquivo de propósito — um canal só para "o
 * Jean precisa saber disto".
 *
 * `vigia-agora`/`vigia-pausa`/`vigia-suspeita` (docs/G9-CABINE.md §4 9.4 —
 * Fase 5 do G.9) são o MESMO tipo, reusado de propósito: são os três avisos
 * que a triagem dos vigias (`ponte/vigias/triagem.mjs`) produz depois de
 * decidir se uma novidade (e-mail, WhatsApp, saúde do DKT) merece interromper
 * o Jean agora ou entrar no relato da próxima pausa — e `suspeita` é o caso do
 * §5: uma mensagem de terceiro com instrução para a Mikoshi, neutralizada,
 * nunca promovida a "agora". Entram aqui em vez de ganharem um tipo/canal
 * próprios porque a entrega (voz respeitando modo discreto, represada se
 * ocioso) É a mesma — ver `seguirVigias`/`entregarAvisoDeVigia` abaixo.
 */
export type AvisoDaArquiteta = {
  id: string
  tipo: 'concluida' | 'cancelada' | 'parada' | 'conflito' | 'vigia-agora' | 'vigia-pausa' | 'vigia-suspeita'
  texto: string
  atividade?: { titulo: string; slug: string }
  em?: string
  /**
   * G.15 (d): a mesma ideia da `PerguntaDaArquiteta.frase` acima, do lado do
   * aviso — `concluir_atividade`/`cancelar_atividade` mandam a delas;
   * `parada` (o vigia) e `conflito` nunca mandam, porque não há modelo
   * redigindo naquele instante — `aoAvisar` (index.ts) usa o banco de frases
   * fixas nesses casos, e também quando falta por sessão antiga.
   */
  frase?: string
  /**
   * G.24 §3.C (docs/G24-ANALISE-DE-USO-E-UX.md §3.C, "o boletim de
   * entrega") — só em `tipo: 'concluida'`: as quatro linhas fixas que
   * `concluir_atividade` (arquiteta.ts) manda junto. Ausente numa sessão
   * presa a um bundle anterior a esta etapa — quem não o conhece continua
   * lendo só `texto`, como sempre leu.
   */
  boletim?: Boletim
}

type LinhaPonte = (
  | { event: 'sessao'; sessionId: string; modelo?: string }
  /**
   * G.24 §3.E (docs/G24-ANALISE-DE-USO-E-UX.md §3.E, "o filtro de fala da
   * Arquiteta"): `tipo` vem de `classificarTexto` (ponte-arquiteta.mjs) —
   * SÓ o canal `arquiteta` classifica; o executor manda `texto` sem este
   * campo (nunca passou pela ponte da arquiteta), e é assim que o filtro
   * abaixo (`case 'texto'`) sabe que não é dela para decidir nada.
   */
  | { event: 'texto'; texto: string; tipo?: 'narracao' | 'marco' | 'achado' | 'pergunta' }
  | { event: 'ferramenta-inicio'; toolUseId?: string; nome: string; input: Record<string, unknown> }
  /** A saída real da ferramenta — sem isto o espelho só narrava "usando X…" (docs/G7.8-PALCO.md §7.8.5). */
  | { event: 'ferramenta-fim'; toolUseId?: string; saida: string; erro: boolean }
  | {
      event: 'permissao-pedido'
      id: string
      toolName: string
      input: Record<string, unknown>
      title?: string
      description?: string
    }
  | {
      event: 'turno-fim'
      sessionId: string | null
      custoUsd: number
      resultado: string
      subtype: string
    }
  | { event: 'erro'; mensagem: string }
  /** Só no modo destacado: quem decidiu foi o envelope NA VPS — isto é o aviso, não o pedido. */
  | {
      event: 'permissao-decidida'
      toolName: string
      acao: 'liberar' | 'liberar-com-copia' | 'estacionar'
      motivo?: string
      caminhos?: string[]
      guardados?: number
    }
  /** Só no modo destacado: o `interrupt()` do SDK foi disparado pelo arquivo sentinela. */
  | { event: 'interrompido' }
  /**
   * Só no canal da ARQUITETA (8.4b): o `turno-fim` da sessão do EXECUTOR,
   * renomeado ao atravessar. Tem de ser outro nome — `turno-fim` é o que
   * encerra o acompanhamento, e a arquiteta continua viva depois da fase.
   */
  | {
      event: 'fase-fim'
      custoUsd: number
      resultado: string
      subtype: string
    }
  /** Só no canal da arquiteta: o checklist mudou — é o que a dock mostra. */
  | { event: 'atividade'; resumo: ResumoAtividade }
  /** Só no canal da arquiteta: ela precisa do Jean e está esperando (§C). */
  | {
      event: 'pergunta'
      id: string
      tipo: 'gate-plano' | 'pergunta'
      texto: string
      em?: string
      /** G.15 (d): a frase para falar na hora — ver o comentário de `PerguntaDaArquiteta.frase`. */
      frase?: string
      /** G.17 §A: as opções/recomendação — ver o comentário de `PerguntaDaArquiteta.opcoes`. */
      opcoes?: OpcaoDaArquiteta[]
      recomendacao?: string
      /** G.24 §3.D: só em `gate-plano` — ver o comentário de `PerguntaDaArquiteta.fases`. */
      fases?: Array<{ numero: number; nome: string; teste: string }>
      decisoes?: string
    }
  /**
   * O PULSO do vigia (2026-09-04): sinal de vida de uma sessão que está
   * trabalhando. Não vem da sessão — vem do cron, de fora, e por isso existe
   * mesmo quando ela está ocupada demais para dizer qualquer coisa.
   */
  | {
      event: 'pulso'
      atividade?: string
      estado?: string
      fase?: string | null
      fasesOk?: number
      fasesTotal?: number
      /** Deriva do plano (2026-09-04): fases que nasceram DEPOIS do gate. */
      acrescentadas?: number
      /** Soma de `tentativa - 1`: quantas vezes uma fase teve de ser refeita. */
      retrabalho?: number
      custoUsd?: number
      idadeMin?: number | null
    }
  /**
   * Só no canal da arquiteta: a resposta chegou pelo arquivo e ela seguiu.
   * `tipo` (G.17 §H) é o mesmo `tipo` da `pergunta` respondida — `ponte-
   * arquiteta.mjs` já manda (`enviar({ event: 'resposta', id, tipo, ... })`
   * em `perguntar()`), só faltava o tipo declarar o campo; é o que deixa
   * `case 'resposta'` saber se ESTA resposta foi ao gate do plano sem
   * depender de `this.perguntas` (que, na releitura pura do JSONL desde a
   * linha 0, nunca chega a ser preenchido pelas perguntas históricas — ver o
   * comentário de `case 'pergunta'`).
   */
  | { event: 'resposta'; id: string; tipo?: 'gate-plano' | 'pergunta'; texto: string; aprovado?: boolean }
  /**
   * Só no canal da arquiteta (item 2): a atividade terminou. Gêmeo do arquivo
   * `.aviso.json` — o evento é o que chega na hora quando o app está aberto, o
   * arquivo é o que sobra quando não está.
   */
  | {
      event: 'aviso'
      id: string
      tipo: 'concluida' | 'cancelada' | 'parada' | 'conflito'
      texto: string
      atividade?: { titulo: string; slug: string }
      /** G.15 (d): a frase para falar na hora — ver o comentário de `AvisoDaArquiteta.frase`. */
      frase?: string
      /** G.24 §3.C: só em `concluida` — ver o comentário de `AvisoDaArquiteta.boletim`. */
      boletim?: Boletim
    }
  /** Só no canal da arquiteta (item 4): o recado do Jean foi anexado a um resultado de ferramenta. */
  | { event: 'recado-entregue'; texto: string }
  /**
   * Só no modo destacado: escrito pelo `rodar-sessao.sh`, SEMPRE, como última
   * linha. É o que diferencia "a sessão acabou" de "o arquivo parou de crescer
   * porque a ponte morreu" — sem ele, o `tail` seguiria para sempre um arquivo
   * que nunca mais muda.
   */
  | { event: 'processo-fim'; code: number }
) & {
  /**
   * A HORA DO FATO (2026-09-04). Carimbada na origem pelo `enviar()` da
   * ponte-arquiteta e pelo `pulso` do vigia. Opcional porque o `processo-fim`
   * vem do shell sem carimbo, e porque JSONL escrito antes desta mudanca
   * continua sendo lido — nesses casos vale o `Date.now()` da leitura, que e o
   * que sempre valeu. Ver `quando()`.
   */
  em?: string
}

/**
 * A hora do FATO, com a hora da LEITURA como rede.
 *
 * Antes de 2026-09-04 todo item do espelho nascia com `Date.now()` do instante
 * em que a linha era consumida. Parece igual e nao e: quando o `tail -F`
 * reconecta e relê o backlog, eventos separados por horas chegam juntos e
 * ganham o mesmo carimbo — o espelho passa a mentir sobre quando as coisas
 * aconteceram, e foi assim que uma sessao antiga apareceu como se fosse agora.
 *
 * Agora a ponte carimba na origem (`enviar`). Aqui so se prefere esse carimbo
 * quando ele existe e e parseavel; linha velha, `processo-fim` do shell ou
 * carimbo corrompido continuam caindo no comportamento de sempre.
 */
export function quando(msg: { em?: string }): number {
  const t = msg.em ? Date.parse(msg.em) : Number.NaN
  return Number.isFinite(t) ? t : Date.now()
}

/**
 * A linha do PULSO no espelho — sinal de vida de uma sessão que está trabalhando.
 *
 * Ela nasceu curta de propósito (2026-09-04): pulso que ocupa espaço vira ruído
 * e ninguém lê os de verdade. Por isso a DERIVA do plano só aparece quando
 * existe — atividade que segue o plano aprovado continua com a linha
 * exatamente como era antes de a deriva ser medida.
 *
 * Está aqui fora, e não embutida no `case`, para poder ser exercitada sem subir
 * o app inteiro (`npm run test:espelho`). O que ela decide — quando o número
 * aparece e quando cala — é regra, e regra sem rede volta a mentir sozinha.
 */
export function linhaDoPulso(p: {
  fase?: string | null
  fasesOk?: number
  fasesTotal?: number
  acrescentadas?: number
  retrabalho?: number
  custoUsd?: number
  idadeMin?: number | null
}): string {
  const onde = p.fase ? `fase ${p.fase}` : `${p.fasesOk ?? 0}/${p.fasesTotal ?? 0} fases`
  const deriva =
    (p.acrescentadas ? ` · +${p.acrescentadas} fase${p.acrescentadas > 1 ? 's' : ''}` : '') +
    (p.retrabalho ? ` · ${p.retrabalho} retrabalho` : '')
  return `◍ viva há ${p.idadeMin ?? '?'} min · ${onde}${deriva} · US$ ${(p.custoUsd ?? 0).toFixed(2)}`
}
/**
 * G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9, "Aprovar o plano pela tela"):
 * valida o payload de `arquiteta:decidir-plano` ANTES de qualquer ida à VPS
 * — pura, sem Electron, para poder ser provada a seco
 * (`scripts/testar-memoria-trabalho.mjs`) sem depender do canal IPC de
 * verdade. `apelido` registrado é responsabilidade de quem chama
 * (`index.ts`, via `projetos.obter`) — aqui só a forma do payload em si.
 *
 * `textoFinal` já sai pronto para o depósito: o texto do Jean, aparado, ou
 * "Aprovado pela tela." quando ele aprovou sem escrever nada (reprovar
 * exige comentário — é o que a arquiteta usa para revisar o plano, e por
 * isso nunca cai no texto padrão).
 */
export function validarDecisaoDoPlano(
  decisao: unknown,
  texto: unknown
):
  | { ok: true; decisao: 'aprovar' | 'reprovar'; textoFinal: string }
  | { ok: false; erro: string } {
  if (decisao !== 'aprovar' && decisao !== 'reprovar') {
    return { ok: false, erro: 'decisão inválida — precisa ser "aprovar" ou "reprovar"' }
  }
  if (typeof texto !== 'string' || texto.length > 4000) {
    return { ok: false, erro: 'comentário inválido — até 4000 caracteres' }
  }
  const textoJean = texto.trim()
  if (decisao === 'reprovar' && !textoJean) {
    return {
      ok: false,
      erro: 'reprovar exige um comentário — é o que a arquiteta usa para revisar o plano'
    }
  }
  return { ok: true, decisao, textoFinal: textoJean || 'Aprovado pela tela.' }
}

/**
 * G.13 §9: o turno sintético injetado na conversa da Mikoshi depois de uma
 * decisão pela TELA — o mesmo `enviarAoAgente` de `aoPerguntar`/`aoAvisar`
 * (index.ts), só que aqui o texto é montado à parte para poder ser provado a
 * seco. Diz a ela para NÃO chamar `responder_a_arquiteta` de novo (a
 * resposta já foi depositada) e pede UMA frase, não um parágrafo — quem
 * decide se ela é falada em voz alta é o resto do turno de sempre, mas o
 * pedido de brevidade está aqui, no texto que ela lê.
 */
export function turnoSinteticoDecisaoDoPlano(
  apelido: string,
  decisao: 'aprovar' | 'reprovar',
  textoFinal: string
): string {
  const partePedido =
    decisao === 'reprovar' ? ` Se ele reprovou, o que ele pediu foi: ${textoFinal}.` : ''
  return (
    `[arquiteta:${apelido}] O Jean acabou de ${decisao} o plano pela tela, e a resposta já foi ` +
    `entregue à arquiteta. NÃO chame responder_a_arquiteta.${partePedido} Diga a ele em uma ` +
    `frase que ela segue de onde parou.`
  )
}

/**
 * G.17 §A: a variante de `turnoSinteticoDecisaoDoPlano` para uma pergunta
 * COMUM respondida pela tela (não o gate do plano) — mesmo papel, mesmo
 * "NÃO chame responder_a_arquiteta de novo", mesmo pedido de uma frase só;
 * sem o ramo `aprovar`/`reprovar` porque uma pergunta qualquer não tem essa
 * dicotomia — só a resposta, que aqui é sempre citada (é o único jeito de a
 * Mikoshi saber o que dizer sem reabrir o cartão).
 */
export function turnoSinteticoRespostaPergunta(apelido: string, textoFinal: string): string {
  return (
    `[arquiteta:${apelido}] O Jean acabou de responder a pergunta pela tela, e a resposta já foi ` +
    `entregue à arquiteta. NÃO chame responder_a_arquiteta. O que ele respondeu: ${textoFinal}. Diga ` +
    `a ele em uma frase que ela segue de onde parou.`
  )
}

/**
 * G.17 §A: monta o TEXTO FINAL que vai para `responderArquiteta` a partir do
 * que o Jean escolheu no cartão — pura, sem Electron, para ser provada a
 * seco (mesmo espírito de `validarDecisaoDoPlano`, acima).
 *
 * As três formas, na ordem em que o cartão as produz:
 *  - só `opcao`: "`<rotulo>` — `<porque>`" (ou só `<rotulo>` quando a opção
 *    não tem `porque` — o tipo compartilhado marca `porque` opcional).
 *  - só `texto` (o campo "outro"): o texto, aparado, tal e qual.
 *  - os dois (escolheu uma opção E completou o campo "outro"): a linha da
 *    opção seguida do texto dele, como uma frase à parte.
 *
 * Recusa quando `opcao` não bate com o `rotulo` de nenhuma das opções da
 * PERGUNTA (evita depositar uma resposta que não corresponde a botão nenhum
 * que o Jean viu) e quando não veio nem opção nem texto.
 */
export function textoFinalDaRespostaPergunta(
  pergunta: PerguntaDaArquiteta,
  opcao: unknown,
  texto: unknown
): { ok: true; textoFinal: string } | { ok: false; erro: string } {
  if (typeof texto !== 'string' || texto.length > 4000) {
    return { ok: false, erro: 'texto inválido — até 4000 caracteres' }
  }
  const textoJean = texto.trim()
  if (opcao !== undefined) {
    if (typeof opcao !== 'string' || !opcao) {
      return { ok: false, erro: '"opcao" inválida' }
    }
    const escolhida = pergunta.opcoes?.find((o) => o.rotulo === opcao)
    if (!escolhida) {
      const rotulos = (pergunta.opcoes ?? []).map((o) => o.rotulo)
      return {
        ok: false,
        erro: `"opcao" precisa ser igual ao rótulo de uma das opções desta pergunta — recebi "${opcao}" e as opções são: ${rotulos.join(', ') || '(esta pergunta não tem opções)'}`
      }
    }
    const base = escolhida.porque ? `${escolhida.rotulo} — ${escolhida.porque}` : escolhida.rotulo
    return { ok: true, textoFinal: textoJean ? `${base}. ${textoJean}` : base }
  }
  if (!textoJean) {
    return {
      ok: false,
      erro: 'nem opção nem texto — escolha uma das opções ou escreva a resposta no campo "outro"'
    }
  }
  return { ok: true, textoFinal: textoJean }
}

/** Itens do espelho por projeto — o suficiente para hidratar um painel recém-aberto sem sobreviver ao reinício do app. */
const ESPELHO_MAX_ITENS = 200

/**
 * G.13 §11: `AAAA-MM-DD` extraído do slug `<apelido>-AAAA-MM-DD-...` — a
 * data da PASTA da atividade, que `eventosDoHistorico` (linhaDoTempo.ts)
 * usa para completar a hora que o cabeçalho do `historico.md` carrega
 * sozinho. Duplica `extrairDataDoSlug` (historicoProjeto.ts, privada e fora
 * do território desta rodada) de propósito — mesma régua de pequena
 * duplicação que `AtividadeService.resumo`/`interpretarAtividadesVivas` já
 * praticam entre si (ver o comentário desta última).
 */
function dataDoSlug(slug: string, apelido: string): string | null {
  const prefixo = `${apelido}-`
  if (!slug.startsWith(prefixo)) return null
  const m = slug.slice(prefixo.length).match(/^(\d{4}-\d{2}-\d{2})-/)
  return m ? m[1] : null
}

export function escaparAspaSimples(texto: string): string {
  // 'texto' com aspa simples embutida -> 'antes'\''depois' (padrão POSIX).
  return texto.replace(/'/g, `'\\''`)
}

/**
 * G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — o comando exato que o
 * terminal embutido abre para "assumir": entra na pasta do projeto e
 * retoma, pelo Claude Code de VERDADE (não o SDK), a MESMA sessão que a
 * arquiteta estava conduzindo; `exec bash -l` no fim é o que faz `/exit`
 * (devolver, mais abaixo) cair de volta num shell comum, em vez de fechar
 * a sessão SSH inteira.
 *
 * Pura e EXPORTADA de propósito — `scripts/testar-assumir.mjs` prova o
 * escape de aspa simples na pasta e a validação do id de sessão sem
 * precisar de SSH nem de um `Projeto` de verdade. `sessaoArquitetaId`
 * nunca entra sem passar por `sessionIdValido` (mesma régua de UUID de
 * `conversas.ts`) — é o que impede um texto cru (de um registro corrompido,
 * por exemplo) virar argumento de shell.
 */
export function construirComandoAssumir(pasta: string, sessaoArquitetaId: string): string | null {
  if (!sessionIdValido(sessaoArquitetaId)) return null
  return `cd '${escaparAspaSimples(pasta)}' && claude --resume '${sessaoArquitetaId}'; exec bash -l`
}

/** Chão da §5.3 quando a pasta do projeto não revela outro home. */
const CHAO_REMOTO = '/home/jean'

/** Onde a ponte mora na máquina do projeto. Sem aspas: o `~` precisa expandir no shell remoto. */
const PONTE_REMOTA = '~/mikoshi-ponte'
const SESSOES_REMOTA = `${PONTE_REMOTA}/sessoes`

/**
 * OS VIGIAS (docs/G9-CABINE.md §4 9.4 — Fase 5 do G.9): host único, fora do
 * conceito de "projeto" que domina o resto deste arquivo — eles rodam no
 * cron da VPS, sempre, e não em nome de nenhum projeto do Jean. Mesmo padrão
 * de variável de `cabine.ts`/`tunelCabine.ts` (`CABINE_SSH_HOST`): útil para
 * apontar a um host de teste sem tocar código.
 */
const HOST_VIGIAS = process.env.VIGIAS_SSH_HOST || 'mikoshi'
/** Onde `ponte/vigias/rodar.mjs` escreve o outbox — UM arquivo, para TODOS os vigias (ver `seguirVigias`). */
const VIGIAS_AVISOS_REMOTO = `${PONTE_REMOTA}/vigias/avisos.jsonl`
/** Quantas linhas do outbox já foram ENTREGUES — o cursor do `tail`, guardado na própria VPS (mesmo espírito do `.jsonl.visto`). */
const VIGIAS_ENTREGUES_REMOTO = `${VIGIAS_AVISOS_REMOTO}.entregues`

/**
 * Nome previsível de sessão tmux e de arquivo a partir do apelido — previsível
 * é requisito, não conveniência: é por ele que a Mikoshi reencontra um
 * trabalho que ela não iniciou nesta execução do app (reconectar, §6 Fase A),
 * e é o que o Jean vê num `tmux ls`.
 *
 * Os dois canais destacados de um projeto.
 *
 * `executor` é a sessão da 8.4 — o `trabalhar_no_projeto` avulso. `arquiteta`
 * é a da 8.4b, que conduz o ciclo. Chaves separadas, e não uma só, porque as
 * duas podem estar vivas ao mesmo tempo: a arquiteta roda o executor de uma
 * fase como processo filho DELA, mas nada impede o Jean de pedir uma
 * investigação avulsa no mesmo projeto enquanto isso.
 */
/**
 * G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): `'arquiteta-consulta'` é o
 * terceiro canal — a consulta avulsa do comando `/arquiteta`, sessão NOVA a
 * cada pergunta, sem ciclo (`modo: 'consulta'` na ponte). Chave própria
 * (`arqc-<apelido>`, nunca `arq-<apelido>`) de propósito: PODE rodar ao lado
 * de uma atividade de verdade da arquiteta no mesmo projeto, porque não
 * escreve nada — as duas sessões nunca disputam a mesma sessão tmux.
 */
export type Canal = 'executor' | 'arquiteta' | 'arquiteta-consulta'

function chaveSessao(apelido: string, canal: Canal = 'executor'): string {
  const k = apelido.replace(/[^A-Za-z0-9._-]/g, '_')
  if (canal === 'arquiteta') return `arq-${k}`
  if (canal === 'arquiteta-consulta') return `arqc-${k}`
  return k
}

function nomeTmux(chave: string): string {
  return `mikoshi-${chave}`
}

type CaminhosSessao = {
  jsonl: string
  pedido: string
  interromper: string
  visto: string
  /** Só no canal da arquiteta: a pergunta parada esperando o Jean (§C). */
  pergunta: string
  /** Só no canal da arquiteta: onde a resposta dele é depositada. */
  resposta: string
  /**
   * Só no canal da arquiteta: o aviso durável de que a atividade terminou (ou
   * parou de andar) — item 2. Apagado só depois de entregue.
   */
  aviso: string
  /** Só no canal da arquiteta: o recado do Jean para a atividade em curso — item 4. */
  recado: string
  /**
   * G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — só no canal da
   * arquiteta: o marcador que diz "o Jean assumiu esta sessão pelo
   * terminal" (`{ em, por: 'jean' }`). É o que `ponte/vigia.mjs` respeita
   * (não avisa "parada sem progresso" nem retoma sozinho enquanto ele
   * existir — vale só depois de implantar a ponte, ver o comentário no
   * topo dela) — e a MESMA verdade que `TrabalhoService.assumidas` guarda
   * em memória do lado do Windows.
   */
  assumida: string
}

function caminhosSessao(chave: string): CaminhosSessao {
  return {
    jsonl: `${SESSOES_REMOTA}/${chave}.jsonl`,
    pedido: `${SESSOES_REMOTA}/${chave}.pedido.json`,
    interromper: `${SESSOES_REMOTA}/${chave}.interromper`,
    visto: `${SESSOES_REMOTA}/${chave}.jsonl.visto`,
    pergunta: `${SESSOES_REMOTA}/${chave}.pergunta.json`,
    resposta: `${SESSOES_REMOTA}/${chave}.resposta.json`,
    aviso: `${SESSOES_REMOTA}/${chave}.aviso.json`,
    recado: `${SESSOES_REMOTA}/${chave}.recado.json`,
    assumida: `${SESSOES_REMOTA}/${chave}.assumida`
  }
}

// G.15 (h), docs/G15-VELOCIDADE-DA-COMUNICACAO.md §6: a espera antes de
// reabrir o `tail` que caiu (com a sessão remota ainda viva) e o teto de
// reaberturas seguidas vieram de `sshVps.ts` — `RECONEXAO_MAX` (import
// acima) e `backoffReconexao(tentativa)` trocaram o antigo
// `RECONEXAO_ESPERA_MS` fixo (3000 ms) por um backoff exponencial com
// jitter e teto de 15s, e o próprio `RECONEXAO_MAX` caiu de 40 para 12 —
// ver o comentário de `backoffReconexao` em `sshVps.ts` para a conta de
// por que o tempo até desistir fica na mesma ordem de grandeza com menos
// tentativas.

/**
 * O chão de uma sessão (docs/G8-MIKOSHI-SERVIDOR.md §5.3).
 *
 * Remoto: a HOME inteira, não a pasta do projeto — a fronteira foi ampliada
 * em 2026-08-30 porque a atividade escreve em `~/atividades/`, FORA do
 * projeto; do jeito anterior toda atividade estacionaria pedindo permissão
 * para escrever o próprio SPEC.md. Local: só a pasta do projeto, porque ali
 * não é clone descartável — são os arquivos de verdade do Jean, e o raio de
 * explosão que justifica o chão livre (§5.2) não vale.
 *
 * Só chega aqui projeto local por `executar_fase` — que é território da G.8 e
 * já pressupõe a VPS (§0.3). O caminho local mais usado, o
 * `trabalhar_no_projeto` avulso, não passa por este arquivo: vai para o
 * `subagenteProjeto.ts`, que segue com o cartão de confirmação de sempre.
 */
function raizDoEnvelope(projeto: Projeto): string {
  if (projeto.host === 'local') return projeto.pasta
  const home = projeto.pasta.match(/^(\/home\/[^/]+|\/root)(?:\/|$)/)
  return home ? home[1] : CHAO_REMOTO
}

/**
 * Orquestra sessões de trabalho na máquina do projeto (docs/G7-MODO-TRABALHO.md
 * §2/§7.3) — a "ponte". Copia `ponte/ponte-trabalho.mjs` para lá (por SSH; em
 * projeto local, roda a mesma pasta direto, sem SSH — um caminho só de
 * código, aproveitando o node_modules da própria Mikoshi por resolução de
 * módulo do Node) e conversa com o processo por stdio JSONL.
 *
 * O `canUseTool` da ponte não decide nada: cada pedido de ferramenta chega
 * aqui como evento `permissao-pedido` e a decisão volta pelo túnel. Quem
 * decide é o `envelope.ts` (§5), não mais o cartão de confirmação: dentro do
 * chão passa (guardando cópia na lixeira quando dá), e o que cai no piso ou
 * fora do chão **estaciona** — a ferramenta é negada com o motivo e a sessão
 * encerra relatando.
 *
 * Mudou na 8.3 (2026-08-31). Antes, "irreversível" virava o MESMO cartão da
 * conversa principal e a sessão ficava PARADA até alguém clicar, negando por
 * silêncio depois de 10 minutos. Isso inviabiliza trabalho autônomo: uma
 * pergunta parada travava a fila inteira, e bastava um `php -v` para pará-la
 * (§4.2). Agora nada espera — e por isso não há mais timeout.
 *
 * Mudou de novo na 8.4 (a Fase A da §6), e só do lado REMOTO: a sessão passa a
 * rodar destacada, sob tmux na VPS, escrevendo o fluxo de eventos num arquivo
 * lá — e a Mikoshi vira leitora daquele arquivo por `tail -F`. O parágrafo
 * acima descreve o que ainda vale para o caminho local; no remoto **a decisão
 * de permissão migrou junto com a sessão**, para o envelope compilado que roda
 * dentro da VPS (`envelope.bundle.mjs`). Tinha de migrar: a ponte pergunta
 * antes de CADA chamada de ferramenta, então destacar sem mover a decisão
 * deixaria a sessão destacada e PARADA, esperando resposta de um app que
 * fechou. Ver `executarDestacado`, `seguirArquivo` e `reconectar`.
 */
export class TrabalhoService {
  private pontesGarantidas = new Set<string>()
  private ativos = new Map<string, ChildProcess>()
  /** Ring buffer por projeto — hidrata o espelho (Espelho.tsx) ao abrir o painel sem ter visto o começo. */
  private espelhos = new Map<string, ItemTrabalho[]>()
  /**
   * Último checklist que a arquiteta anunciou (8.4b).
   *
   * O `AtividadeService` saiu do lado local, então não há mais disco local
   * para a UI consultar no boot: o resumo passa a ser um reflexo do que veio
   * pelo JSONL. Reconectar relê o arquivo desde a primeira linha, então o
   * reflexo se refaz sozinho — e é por isso que ele pode viver em memória.
   */
  private atividadeAtiva: ResumoAtividade = null
  /**
   * Uma atividade viva POR PROJETO (G.13, docs/G13-PALCO-NO-USO-REAL.md §6) —
   * ao lado de `atividadeAtiva` acima, não no lugar dela: a vitrine, o HUD, o
   * relógio de fase e a linha de status continuam lendo o evento `atividade`
   * (a última anunciada, de qualquer projeto); o card FASES novo é quem lê
   * `atividades` (a lista inteira). A regra de quem entra/sai do mapa mora em
   * `atividadesVivas.ts`, pura e testável sem Electron — aqui só se guarda o
   * resultado e se emite.
   */
  private atividadesVivas: MapaAtividadesVivas = MAPA_VAZIO
  /**
   * G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I) — quantas `registrada` cada
   * projeto tem AGORA, pelo apelido; alimentado na MESMA varredura de
   * `sincronizarAtividadesVivasDeUmProjeto` (`contarRegistradas`,
   * atividadesVivas.ts), sem ida SSH extra. Só entra no mapa quem tem 1 ou
   * mais — `emitirAtividades` lê daqui para montar o `mapeadas` do evento.
   */
  private mapeadas = new Map<string, number>()
  /**
   * Sincronizações de `atividadesVivas` em andamento, por projeto (G.13 §6)
   * — uma ida SSH de cada vez por projeto: se o boot, um aviso da arquiteta
   * e `pedirAtividades` pedirem sincronizar o MESMO projeto ao mesmo tempo,
   * os três reaproveitam a mesma promessa em vez de abrir três conexões.
   */
  private sincronizacoesAtividadesVivas = new Map<string, Promise<void>>()
  /** Instante da última sincronização COMPLETA (todos os projetos) disparada por `pedirAtividades` — o teto de `ATIVIDADES_VIVAS_INTERVALO_MS`. */
  private ultimaSincronizacaoAtividadesVivas = 0
  /**
   * G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11) — os eventos da LINHA DO
   * TEMPO derivados do JSONL de cada projeto (diff de resumo + pergunta/
   * resposta, ver `tratarLinha`). Reconstruída do ZERO a cada reconexão — o
   * `tail` relê o arquivo desde a linha 0 (mesmo padrão de `espelhos`
   * acima) — e não duplica porque a chave de `mesclar` (linhaDoTempo.ts) é
   * estável.
   */
  private eventosLinhaDoTempo = new Map<string, EventoDaLinhaDoTempo[]>()
  /**
   * O último `ResumoAtividade` visto POR PROJETO — a ponta "antes" de
   * `diferencaDeResumos`. Separado de `atividadeAtiva` (que só guarda o
   * último de QUALQUER projeto) de propósito: comparar o resumo do dkt com
   * o último resumo visto, que pode ter sido do laboratorio, produziria
   * transições que nunca aconteceram.
   */
  private ultimoResumoLinhaDoTempo = new Map<string, ResumoAtividade>()
  /** Cache do `historico.md` por projeto — teto de leitura em `eventosDoHistoricoDeUmProjeto`. */
  private historicoLinhaDoTempo = new Map<string, string>()
  private ultimaLeituraHistoricoLinhaDoTempo = new Map<string, number>()
  /** O timer do debounce de `agendarLinhaDoTempo`, por projeto. */
  private temporizadoresLinhaDoTempo = new Map<string, NodeJS.Timeout>()
  /**
   * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4) — o backlog inteiro
   * (todos os projetos, todos os hosts), sob o teto de `BACKLOG_CACHE_MS`.
   * `pedirLinhaDoTempo` também consulta aqui (sem forçar SSH novo) para achar
   * `estado`/`concluidaEm` de uma atividade fechada — se o Jean nunca abriu o
   * seletor de backlog ainda, o cache está vazio e a linha do tempo cai no
   * padrão (`estado: 'concluida'`, `concluidaEm: null`), como o §1.3 do doc
   * prevê.
   */
  private backlogCache: { itens: ItemDoBacklog[]; em: number } | null = null

  /** Pergunta parada por projeto (§C) — o que a UI e a conversa precisam ver. */
  private perguntas = new Map<string, PerguntaDaArquiteta>()
  /**
   * G.13 §9: apelido → id da pergunta `gate-plano` que a TELA já decidiu
   * (`decidirPlano`, chamado pelo canal `arquiteta:decidir-plano` em
   * index.ts). `responderArquiteta` deposita a resposta, mas só apaga
   * `perguntas` quando o ECO da VPS chega (`case 'resposta'`, mais abaixo) —
   * entre o depósito e o eco, `perguntas` continua com a MESMA pergunta.
   * Sem este mapa, `gatesDoPlano()` mostraria o gate como aberto de novo por
   * alguns segundos, e a ferramenta `responder_a_arquiteta` (ferramentas.ts)
   * depositaria uma segunda resposta por cima se o modelo chamasse antes do
   * eco. Limpo quando o eco chega (`case 'resposta'`) — uma pergunta NOVA
   * para o mesmo projeto tem outro id, então nunca é confundida com esta.
   */
  private decisoesPelaTela = new Map<string, string>()
  /**
   * G.17 §H: apelido → a ÚLTIMA decisão sobre o gate do plano DESTE projeto
   * foi reprovar (`true`) ou não (`false`/ausente) — alimentado em
   * `case 'resposta'`, consultado em `case 'pergunta'` para saber se o
   * PRÓXIMO gate-plano que chegar é um plano refeito, sem depender de
   * transição de estado (ver o comentário de `case 'atividade'` no
   * `plano-proposto`, e o de `contadorGatesPlano` logo abaixo).
   */
  private ultimaDecisaoReprovou = new Map<string, boolean>()
  /**
   * G.17 §H: apelido → quantos gates do plano (tipo `gate-plano`) já
   * passaram por `case 'pergunta'` — o `gateN` de `fluxo-plano-refeito`.
   * Conta TODO gate (historico incluso) para o número não reiniciar a cada
   * reconexão — só a decisão de ESCREVER o log é que olha se é ao vivo.
   */
  private contadorGatesPlano = new Map<string, number>()
  /** Motivo do último estacionamento por projeto — só para reconhecer o eco dele no `ferramenta-fim`. */
  private ultimoEstacionamento = new Map<string, string>()
  /** Avisos já entregues nesta execução do app (item 2) — ver `entregarAviso`. */
  private avisosEntregues = new Set<string>()
  /**
   * A mensagem literal que abriu a atividade de cada projeto (item 12).
   *
   * Serve a UM caso: o relançamento de uma sessão morta (`responderArquiteta`
   * abaixo), onde o "pedido" é um texto que o próprio app redige e o Jean não
   * escreveu nada de novo — mas o gate que vier depois ainda é o gate DAQUELA
   * atividade, e a mensagem que a abriu continua sendo a régua certa.
   *
   * Em memória e só nesta execução, de propósito: se o app foi reaberto, o
   * relançamento vai sem o bloco. Perder o bloco é o degradar aceitável;
   * ressuscitá-lo de um lugar que não é a boca do Jean, não.
   */
  private mensagensDoJean = new Map<string, string>()

  /**
   * G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — a última sessão do SDK
   * que a ARQUITETA anunciou, POR PROJETO (`case 'sessao'`, canal
   * `arquiteta`, em `tratarLinha`) — o que "assumir" usa para montar
   * `claude --resume <id>`. Alimentado a cada `sessao` (inclusive na
   * releitura de uma sessão viva, que reemite o próprio evento) e
   * persistido em paralelo no registro (`projetos.atualizarSessaoArquiteta`)
   * para sobreviver a reabrir o app; este mapa em memória é só o caminho
   * quente — `sessaoArquiteta()` cai para o registro quando o mapa ainda
   * não sabe (app acabou de abrir, ponte não reemitiu `sessao` ainda).
   */
  private sessoesArquiteta = new Map<string, string>()
  /**
   * G.13 §12 — apelidos cuja atividade está ASSUMIDA agora: a arquiteta
   * pausada, o Jean no terminal embutido, na mesma sessão dela. Em
   * memória (mesmo molde de `mensagensDoJean` acima): reabrir o app perde
   * a marca daqui, mas não o marcador de verdade (`<chave>.assumida` na
   * VPS, que é quem o vigia lê) — um "assumida" que sobrevive a fechar o
   * app é trabalho futuro, se fizer falta.
   */
  private assumidas = new Set<string>()

  /**
   * A cabine (docs/G9-CABINE.md, item 9.2) — o computador DELA na VPS.
   *
   * Instanciada aqui, e não recebida por parâmetro, de propósito: ela só
   * precisa de `log`/`emit`, que `TrabalhoService` já tem em `opts` — dar a
   * ela um construtor próprio evitou acrescentar um parâmetro a
   * `criarFerramentas`/`new TrabalhoService({...})` (ambos em `index.ts`,
   * que nesta fase do G.9 é editado por outra frente em paralelo). `public
   * readonly` porque quem usa é `ferramentas.ts`, através do `trabalho` que
   * já chega lá — um segundo canal para a mesma coisa (getter, evento...)
   * seria o "segundo lugar declarando a mesma verdade" que a §0.3.2 proíbe.
   */
  readonly cabine: CabineService

  /** Trava de `seguirVigias` — chamado uma vez, no primeiro `garantirPonte` bem-sucedido (ver o comentário do método). */
  private tailVigiasIniciado = false

  constructor(private opts: Opcoes) {
    this.cabine = new CabineService({ log: opts.log, emit: opts.emit })
  }

  /**
   * Empurra um item para o espelho de um projeto e avisa o renderer — as
   * notas de progresso `[apelido] …` no chat SAÍRAM daqui (docs/G7.8-PALCO.md
   * §7.8.5, decisão do Jean): o progresso bruto agora vive só no painel;
   * o chat guarda conversa e confirmações.
   *
   * Público (não só uso interno): `trabalhar_no_projeto` em projeto LOCAL
   * não passa pela ponte, usa `subagenteProjeto.ts` — que empurra aqui pelo
   * mesmo cano, para o espelho cobrir os dois caminhos (achado testando a
   * 7.8.5, 2026-08-26: sem isto, o caso mais comum do Jean — projeto no
   * próprio Windows — ficava cego).
   */
  registrarNoEspelho(apelido: string, item: ItemTrabalho): void {
    const lista = this.espelhos.get(apelido) ?? []
    lista.push(item)
    if (lista.length > ESPELHO_MAX_ITENS) lista.splice(0, lista.length - ESPELHO_MAX_ITENS)
    this.espelhos.set(apelido, lista)
    // Compacto de propósito (só o tipo, não o conteúdo — isso já vai para
    // 'trabalho-tool-request' etc. quando importa) — confirma pelo log que
    // o item saiu do main, sem depender do Jean ver a tela (ele tem content
    // protection ligado; achado testando a 7.8.5, 2026-08-26).
    this.opts.log.write('trabalho-espelho-item', { apelido, tipo: item.tipo })
    this.opts.emit({ kind: 'trabalho', apelido, item })
  }

  /** Chamado pelo IPC quando o painel abre — devolve o que já aconteceu. */
  pedirEspelho(apelido: string): void {
    this.opts.emit({ kind: 'trabalho-espelho', apelido, itens: this.espelhos.get(apelido) ?? [] })
  }

  /** Chamado pelo IPC quando a dock abre — o checklist que a arquiteta anunciou por último. */
  pedirAtividade(): void {
    this.opts.emit({ kind: 'atividade', resumo: this.atividadeAtiva })
  }

  /**
   * G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11) — a LINHA DO TEMPO de UMA
   * atividade: junta os eventos já derivados do JSONL
   * (`eventosLinhaDoTempo`), as anotações do `historico.md` (sob o teto de
   * `eventosDoHistoricoDeUmProjeto`) e o nó `agora` (só com sessão rodando),
   * mescla (`linhaDoTempo.ts#mesclar`, estável, sem duplicar) e emite.
   *
   * Chamado pelo IPC quando a aba abre (`pedirLinhaDoTempo`, index.ts) e de
   * novo, com debounce, a cada evento novo do JSONL daquele projeto
   * (`agendarLinhaDoTempo`, abaixo) — a tela nunca precisa perguntar de novo
   * sozinha.
   *
   * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.3) — `slug` opcional: sem
   * ele, ou com o MESMO slug da viva atual daquele apelido
   * (`atividadesVivas.get(apelido)?.slug`), é exatamente o comportamento de
   * sempre (acima), só que o evento carrega `slug` de volta quando o pedido
   * veio com um. Um slug DIFERENTE é uma atividade FECHADA (do backlog): lê
   * o `historico.md` dela por `lerDocumentosDeAtividade` (que já procura em
   * `~/atividades` e depois `~/backlog`), pega `estado`/`concluidaEm` do
   * cache de `pedirBacklog` quando o item já foi visto (senão assume
   * `'concluida'`/`null` — o padrão do §1.3 do doc) e monta os eventos com
   * `eventosDeAtividadeFechada` (linhaDoTempo.ts) — SEM tocar nos mapas da
   * viva (`eventosLinhaDoTempo`/`ultimoResumoLinhaDoTempo`/
   * `historicoLinhaDoTempo`), que continuam sendo só da atividade em
   * andamento. `slugValido` corre ANTES de qualquer SSH — um slug inválido
   * nunca vira comando remoto, só uma lista vazia.
   */
  async pedirLinhaDoTempo(apelido: string, slug?: string): Promise<void> {
    const slugDaViva = this.atividadesVivas.get(apelido)?.slug
    if (slug === undefined || slug === slugDaViva) {
      const eventosJsonl = this.eventosLinhaDoTempo.get(apelido) ?? []
      const eventosHistorico = await this.eventosDoHistoricoDeUmProjeto(apelido)
      const agora = this.eventoAgoraDeUmProjeto(apelido)
      const eventos = mesclar(eventosJsonl, eventosHistorico, agora ? [agora] : [])
      this.opts.emit(
        slug === undefined
          ? { kind: 'linha-do-tempo', apelido, eventos }
          : { kind: 'linha-do-tempo', apelido, slug, eventos }
      )
      return
    }

    if (!slugValido(slug)) {
      this.opts.emit({ kind: 'linha-do-tempo', apelido, slug, eventos: [] })
      return
    }
    const projeto = this.opts.projetos.obter(apelido)
    if (!projeto || projeto.host === 'local') {
      this.opts.emit({ kind: 'linha-do-tempo', apelido, slug, eventos: [] })
      return
    }

    const docs = await this.opts.projetos.lerDocumentosDeAtividade(projeto, slug).catch(() => null)
    const itemBacklog = this.backlogCache?.itens.find((i) => i.apelido === apelido && i.slug === slug)
    const eventos = eventosDeAtividadeFechada(
      docs?.historico ?? '',
      dataDoSlug(slug, apelido),
      itemBacklog?.estado ?? 'concluida',
      itemBacklog?.concluidaEm ?? null
    )
    this.opts.emit({ kind: 'linha-do-tempo', apelido, slug, eventos })
  }

  /**
   * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4) — TODA atividade
   * fechada (`~/backlog/*`) dos hosts remotos distintos dos projetos
   * registrados (`ProjetosService.hostsRemotos`), uma ida SSH por HOST (não
   * por projeto — `construirScriptBacklog` já lê o backlog inteiro daquele
   * host de uma vez). Cache de `BACKLOG_CACHE_MS`: dentro da janela, reemite
   * o que já tem — chamado toda vez que o seletor da dock abre, não é para
   * abrir uma conexão nova a cada clique.
   *
   * Um host que falha (SSH fora do ar) contribui lista vazia, sem derrubar
   * os outros; só quando TODOS falham é que o evento carrega `erro` — um
   * host bom entre hosts ruins ainda mostra o que deu para ler.
   */
  async pedirBacklog(): Promise<void> {
    const agora = Date.now()
    if (this.backlogCache && agora - this.backlogCache.em < BACKLOG_CACHE_MS) {
      this.opts.emit({ kind: 'backlog', itens: this.backlogCache.itens })
      return
    }

    const inicio = Date.now()
    const hosts = this.opts.projetos.hostsRemotos()
    if (hosts.length === 0) {
      this.backlogCache = { itens: [], em: agora }
      this.opts.emit({ kind: 'backlog', itens: [] })
      return
    }

    const projetos = this.opts.projetos.listar()
    let algumHostRespondeu = false
    const listasPorHost = await Promise.all(
      hosts.map(async (host) => {
        const apelidosDoHost = projetos.filter((p) => p.host === host).map((p) => p.apelido)
        const bruto = await this.opts.projetos.buscarBacklogBruto(host)
        if (bruto === null) return []
        algumHostRespondeu = true
        return interpretarBacklog(bruto, apelidosDoHost)
      })
    )
    const itens = ordenarBacklog(listasPorHost.flat())
    this.opts.log.write('backlog-lido', { hosts: hosts.length, itens: itens.length, ms: Date.now() - inicio })

    if (!algumHostRespondeu) {
      this.backlogCache = { itens: [], em: agora }
      this.opts.emit({ kind: 'backlog', itens: [], erro: 'não deu para ler o backlog na VPS' })
      return
    }
    this.backlogCache = { itens, em: agora }
    this.opts.emit({ kind: 'backlog', itens })
  }

  /** O debounce de 300ms entre um evento novo do JSONL e a reemissão da linha do tempo — ver `LINHA_DO_TEMPO_DEBOUNCE_MS`. */
  private agendarLinhaDoTempo(apelido: string): void {
    const existente = this.temporizadoresLinhaDoTempo.get(apelido)
    if (existente) clearTimeout(existente)
    const t = setTimeout(() => {
      this.temporizadoresLinhaDoTempo.delete(apelido)
      void this.pedirLinhaDoTempo(apelido)
    }, LINHA_DO_TEMPO_DEBOUNCE_MS)
    this.temporizadoresLinhaDoTempo.set(apelido, t)
  }

  /**
   * As anotações de `historico.md` de UM projeto — só remoto (mesmo motivo
   * de `lerDocumentosDeAtividade`: projeto local não tem pasta de atividade
   * na VPS), só quando já se sabe o slug da atividade viva
   * (`atividadesVivas`, alimentado por `sincronizarAtividadesVivas`/`case
   * 'atividade'` — pode não saber ainda, mesma ressalva de `gatesDoPlano`).
   *
   * Sob o teto de `HISTORICO_LINHA_DO_TEMPO_INTERVALO_MS`: fora da janela,
   * reusa o cache em vez de outra ida SSH — o mesmo espírito de
   * `sincronizarAtividadesVivas`, uma ida por vez, nunca uma por clique.
   */
  private async eventosDoHistoricoDeUmProjeto(apelido: string): Promise<EventoDaLinhaDoTempo[]> {
    const projeto = this.opts.projetos.obter(apelido)
    if (!projeto || projeto.host === 'local') return []
    const slug = this.atividadesVivas.get(apelido)?.slug
    if (!slug) return []
    const dataBase = dataDoSlug(slug, apelido)
    if (!dataBase) return []

    const agora = Date.now()
    const ultimaLeitura = this.ultimaLeituraHistoricoLinhaDoTempo.get(apelido) ?? 0
    if (agora - ultimaLeitura > HISTORICO_LINHA_DO_TEMPO_INTERVALO_MS) {
      this.ultimaLeituraHistoricoLinhaDoTempo.set(apelido, agora)
      try {
        const docs = await this.opts.projetos.lerDocumentosDeAtividade(projeto, slug)
        this.historicoLinhaDoTempo.set(apelido, docs?.historico ?? '')
      } catch (erro) {
        this.opts.log.write('linha-do-tempo-historico-erro', {
          apelido,
          erro: String(erro).slice(0, 300)
        })
      }
    }
    return eventosDoHistorico(this.historicoLinhaDoTempo.get(apelido) ?? '', dataBase)
  }

  /**
   * O nó `agora` de um projeto — só quando há sessão rodando (executor OU
   * arquiteta; `sessaoRodando` cobre os dois canais e o caminho local, onde
   * `ativos` é chaveado só pelo apelido cru). `null` sem sessão, ou se o
   * espelho ainda não tem nenhum item de texto/ferramenta (ex.: só 'inicio'
   * até agora).
   */
  private eventoAgoraDeUmProjeto(apelido: string): EventoDaLinhaDoTempo | null {
    if (!this.sessaoRodando(apelido)) return null
    const itens = this.espelhos.get(apelido) ?? []
    for (let i = itens.length - 1; i >= 0; i--) {
      const item = itens[i]
      if (item.tipo === 'texto') return { tipo: 'agora', em: item.em, texto: item.texto }
      if (item.tipo === 'ferramenta') {
        return { tipo: 'agora', em: item.em, ferramenta: { nome: item.nome, input: item.input } }
      }
    }
    return null
  }

  /** `ativos` é chaveado de dois jeitos (chaveSessao no destacado, apelido cru no local) — checa os três para não perder nenhum. */
  private sessaoRodando(apelido: string): boolean {
    return (
      this.ativos.has(apelido) ||
      this.ativos.has(chaveSessao(apelido, 'executor')) ||
      this.ativos.has(chaveSessao(apelido, 'arquiteta'))
    )
  }

  /**
   * G.13 §12 — a sessão da arquiteta que "assumir" reabre: o mapa em
   * memória primeiro (alimentado por `case 'sessao'`, o caminho quente),
   * o registro depois (sobrevive a reabrir o app antes de a ponte
   * reemitir `sessao` de novo). `null` quando nenhum dos dois sabe.
   */
  private sessaoArquiteta(apelido: string): string | null {
    return this.sessoesArquiteta.get(apelido) ?? this.opts.projetos.obter(apelido)?.sessaoArquitetaId ?? null
  }

  /**
   * G.13 §12 — o comando que o terminal embutido abre para "assumir",
   * MONTADO AQUI (nunca no renderer, que só manda o apelido): resolve o
   * projeto e a sessão da arquiteta a partir do registro/memória e delega
   * o escape/validação para `construirComandoAssumir` (pura, testável sem
   * `Projeto` nenhum). `null` cobre os dois jeitos de não dar — projeto não
   * registrado, ou sessão da arquiteta ainda desconhecida — sem distinguir
   * um do outro: quem precisa da distinção é `assumir()`, que já checou
   * antes de chegar aqui.
   */
  comandoAssumir(apelido: string): string | null {
    const projeto = this.opts.projetos.obter(apelido)
    const sessaoId = this.sessaoArquiteta(apelido)
    if (!projeto || !sessaoId) return null
    return construirComandoAssumir(projeto.pasta, sessaoId)
  }

  /**
   * G.13 §12 — carimba `assumida: true` em cada atividade cujo apelido está
   * no Set `assumidas`, e emite `atividades`. ÚNICO lugar que faz essa
   * mistura: os três pontos que emitiam `{kind:'atividades', lista: ...}`
   * direto (o boot, o eco do resumo por linha, a sincronização de
   * `atividadesVivas`) passam a chamar este método — nunca o `emit` cru —
   * senão o card veria o pin "assumida por você" sumir sempre que a lista
   * se refizesse por qualquer OUTRO motivo (uma fase avançando, por
   * exemplo) sem passar por aqui.
   */
  private emitirAtividades(lista: NonNullable<ResumoAtividade>[]): void {
    const comAssumida =
      this.assumidas.size === 0
        ? lista
        : lista.map((a) => (this.assumidas.has(a.projeto) ? { ...a, assumida: true } : a))
    // G.17 §I: `mapeadas` viaja em TODO envio deste evento, não só quando
    // mudou — o mesmo espírito de `comAssumida` acima (o card sempre recebe o
    // estado inteiro, nunca um delta).
    const mapeadas: Record<string, number> = {}
    for (const [apelido, n] of this.mapeadas) mapeadas[apelido] = n
    this.opts.emit({ kind: 'atividades', lista: comAssumida, mapeadas })
  }

  /**
   * Chamado pelo IPC (e pela mesa, ao conectar) — a lista inteira de
   * atividades vivas, uma por projeto. Emite o mapa que já tem NA HORA (não
   * espera a VPS) e, se a última sincronização completa foi há mais de
   * `ATIVIDADES_VIVAS_INTERVALO_MS`, dispara uma nova em segundo plano — é
   * assim que o card se refaz sozinho depois de reabrir o app no meio do
   * gate do plano (G.13 §6), sem o Jean precisar fazer nada.
   *
   * O instante é guardado ANTES de disparar (otimista), não depois de
   * terminar: `CardAtividades` remonta várias vezes seguidas (troca de aba),
   * e sem isso cada remontagem no meio de uma ida SSH ainda em curso
   * disparava outra.
   */
  pedirAtividades(): void {
    this.emitirAtividades(listaDeAtividadesVivas(this.atividadesVivas))
    const agora = Date.now()
    if (agora - this.ultimaSincronizacaoAtividadesVivas > ATIVIDADES_VIVAS_INTERVALO_MS) {
      this.ultimaSincronizacaoAtividadesVivas = agora
      void this.sincronizarAtividadesVivas()
    }
  }

  /**
   * G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): os apelidos com atividade
   * viva AGORA (o mapa já em memória, sem ida SSH) — é a segunda régua da
   * inferência de projeto do comando `/arquiteta` (`comandosDeBarra.ts`),
   * quando o apelido não veio dito e o foco de assuntos não resolve sozinho.
   */
  apelidosComAtividadeViva(): string[] {
    return [...this.atividadesVivas.keys()]
  }

  /** G.22: o resumo da atividade viva de um projeto, como o card FASES o conhece agora (memória, sem SSH). */
  atividadeVivaDe(apelido: string): ResumoAtividade | null {
    return (this.atividadesVivas.get(apelido) as ResumoAtividade | undefined) ?? null
  }

  /** G.22: há processo da arquiteta deste projeto acompanhado por este app agora. */
  arquitetaAcompanhada(apelido: string): boolean {
    return this.ativos.has(chaveSessao(apelido, 'arquiteta'))
  }

  /**
   * G.22 (2026-09-13) — a VERDADE da VPS sobre o trabalho de um projeto, para
   * a ferramenta `estado_do_trabalho`: sincroniza a atividade viva, lê a
   * pergunta pendente (o arquivo sentinela, não o mapa em memória) e
   * pergunta ao tmux se a sessão da arquiteta está de pé. Quando a memória
   * do app diverge da VPS numa pergunta, CONSERTA o mapa e reemite os
   * cartões — o caso de hoje: a pergunta existia na VPS e tinha sumido daqui.
   */
  async estadoReal(projeto: Projeto): Promise<{
    atividade: ResumoAtividade | null
    pergunta: PerguntaDaArquiteta | null
    sessaoDePe: boolean | null
    acompanhada: boolean
    corrigiuPergunta: boolean
  }> {
    await this.sincronizarAtividadesVivas(projeto.apelido)
    const pergunta = await this.perguntaPendente(projeto)
    const naMemoria = this.perguntas.get(projeto.apelido) ?? null
    let corrigiuPergunta = false
    if (pergunta && naMemoria?.id !== pergunta.id) {
      this.perguntas.set(projeto.apelido, pergunta)
      corrigiuPergunta = true
    } else if (!pergunta && naMemoria) {
      this.perguntas.delete(projeto.apelido)
      corrigiuPergunta = true
    }
    if (corrigiuPergunta) {
      this.opts.log.write('pergunta-reconciliada', { apelido: projeto.apelido, id: pergunta?.id ?? null })
      this.emitirGates()
      this.emitirPerguntas()
    }
    let sessaoDePe: boolean | null = null
    try {
      sessaoDePe = await this.sessaoViva(projeto, chaveSessao(projeto.apelido, 'arquiteta'))
    } catch {
      sessaoDePe = null
    }
    return {
      atividade: this.atividadeVivaDe(projeto.apelido),
      pergunta,
      sessaoDePe,
      acompanhada: this.arquitetaAcompanhada(projeto.apelido),
      corrigiuPergunta
    }
  }

  /**
   * Vai buscar na VPS o estado REAL das atividades vivas de cada projeto
   * (G.13 §6, correção de 2026-09-11: o card FASES sumia no gate do plano —
   * ver o comentário no topo de `atividadesVivas.ts`) e atualiza o mapa por
   * projeto de acordo.
   *
   * Sem `apelido`, sincroniza TODOS os projetos remotos; com um `apelido`,
   * só aquele — é o caminho mais barato para o boot (todos) e para os
   * gatilhos pontuais (`aoPerguntar`/`entregarAviso`, um projeto só).
   * `host === 'local'` fica de fora: não há SSH para projeto local, e o
   * `atividade.json` dele nunca escapa do JSONL local mesmo assim.
   */
  async sincronizarAtividadesVivas(apelido?: string): Promise<void> {
    const projetos = (apelido ? [this.opts.projetos.obter(apelido)] : this.opts.projetos.listar()).filter(
      (p): p is Projeto => !!p && p.host !== 'local'
    )
    await Promise.all(projetos.map((p) => this.sincronizarAtividadesVivasDeUmProjeto(p)))
  }

  /**
   * A ida por UM projeto — dedupicada (ver `sincronizacoesAtividadesVivas`
   * acima) e sem NUNCA lançar: falha de SSH vira log e o mapa fica como
   * estava, a mesma régua do resto deste arquivo para trabalho em segundo
   * plano que não pode virar nota de erro na tela.
   */
  private sincronizarAtividadesVivasDeUmProjeto(projeto: Projeto): Promise<void> {
    const emAndamento = this.sincronizacoesAtividadesVivas.get(projeto.apelido)
    if (emAndamento) return emAndamento

    const promessa = (async (): Promise<void> => {
      try {
        const script = construirScriptAtividadesVivas(projeto.apelido)
        // G.15 (a): sobre a conexão persistente.
        const { stdout } = await this.opts.servicoSsh.executar(projeto.host, script, {
          timeoutMs: SSH_TIMEOUT_MS
        })
        const itens = interpretarAtividadesVivas(stdout, projeto.apelido)
        const escolhida = escolherAtividadeViva(itens)

        const antesViva = this.atividadesVivas.get(projeto.apelido)
        const antes = listaDeAtividadesVivas(this.atividadesVivas)
        this.atividadesVivas = aplicarResumoAtividade(this.atividadesVivas, projeto.apelido, escolhida)
        const depois = listaDeAtividadesVivas(this.atividadesVivas)
        // G.16 §5, salto 13 (o outro lado): a pasta que estava viva em
        // `~/atividades` deixou de existir nesta varredura — sinal de que
        // migrou para `~/backlog` (concluída ou cancelada sem a linha
        // `atividade` correspondente ter chegado pelo JSONL).
        if (!escolhida && antesViva) {
          this.opts.log.write('fluxo-backlog', { apelido: projeto.apelido, slug: antesViva.slug })
        }
        // G.17 §I: quantas `registrada` esta MESMA varredura achou — sem ida
        // SSH extra (`itens` já tem todas as pastas). Muda o pin mesmo quando
        // a lista de vivas (`depois`/`antes`) não mudou nada — é exatamente o
        // caso do projeto sem nenhuma atividade em andamento (`depois` fica
        // vazio o tempo todo), que só o `mapeadas` do card consegue mostrar.
        const registradasAgora = contarRegistradas(itens)
        const registradasAntes = this.mapeadas.get(projeto.apelido) ?? 0
        const mapeadasMudou = registradasAgora !== registradasAntes
        if (registradasAgora > 0) this.mapeadas.set(projeto.apelido, registradasAgora)
        else this.mapeadas.delete(projeto.apelido)
        if (JSON.stringify(depois) !== JSON.stringify(antes) || mapeadasMudou) {
          this.emitirAtividades(depois)
        }

        // G.13 §6: se `atividadeAtiva` (o reflexo de sempre — vitrine, HUD,
        // relógio de fase) ainda não tinha nada e a VPS mostra uma atividade
        // viva, preenche e emite para os dois a verem. NUNCA sobrescreve uma
        // `atividadeAtiva` que o JSONL já preencheu — quem lê linha por linha
        // é sempre mais atual do que uma varredura periódica.
        if (!this.atividadeAtiva && escolhida) {
          this.atividadeAtiva = escolhida
          this.opts.emit({ kind: 'atividade', resumo: escolhida })
        } else if (!escolhida && this.atividadeAtiva?.projeto === projeto.apelido) {
          // O outro lado: a VPS diz que este projeto não tem mais atividade
          // viva (concluída ou cancelada sem linha no JSONL, com a executora
          // parada) — a vitrine não pode seguir mostrando uma que acabou.
          this.atividadeAtiva = null
          this.opts.emit({ kind: 'atividade', resumo: null })
        }
      } catch (erro) {
        this.opts.log.write('atividades-vivas-erro', { apelido: projeto.apelido, erro: String(erro).slice(0, 300) })
      }
    })().finally(() => {
      this.sincronizacoesAtividadesVivas.delete(projeto.apelido)
    })
    this.sincronizacoesAtividadesVivas.set(projeto.apelido, promessa)
    return promessa
  }

  /** A pergunta parada de um projeto, se houver (§C). */
  perguntaEmAberto(apelido: string): PerguntaDaArquiteta | null {
    return this.perguntas.get(apelido) ?? null
  }

  /**
   * G.13 §9: os gates do plano ABERTOS, um por projeto — a lista que viaja
   * no evento `gates-do-plano`. Filtra `perguntas` por `tipo === 'gate-plano'`
   * e completa `slug`/`titulo` com o que `atividadesVivas` já souber daquele
   * projeto (pode não saber ainda — a sincronização por SSH é assíncrona;
   * ver o comentário de `emitirGates` sobre o disparo depois dela).
   *
   * Exclui o que a TELA já decidiu (`decisoesPelaTela`) mesmo que o eco da
   * VPS ainda não tenha limpado `perguntas` — sem isto o card AVISOS
   * mostraria o gate como aberto por alguns segundos depois de decidido.
   */
  gatesDoPlano(): GateDoPlano[] {
    const gates: GateDoPlano[] = []
    for (const [apelido, pergunta] of this.perguntas) {
      if (pergunta.tipo !== 'gate-plano') continue
      if (this.decisoesPelaTela.get(apelido) === pergunta.id) continue
      const viva = this.atividadesVivas.get(apelido)
      gates.push({
        apelido,
        texto: pergunta.texto,
        ...(pergunta.em ? { em: pergunta.em } : {}),
        ...(viva?.slug ? { slug: viva.slug } : {}),
        ...(viva?.titulo ? { titulo: viva.titulo } : {}),
        // G.24 §3.D: idem — ver o comentário de `PerguntaDaArquiteta.fases`.
        ...(pergunta.fases ? { fases: pergunta.fases } : {}),
        ...(pergunta.decisoes ? { decisoes: pergunta.decisoes } : {})
      })
    }
    return gates.sort((a, b) => a.apelido.localeCompare(b.apelido))
  }

  /**
   * Emite `gates-do-plano` com o estado ATUAL de `gatesDoPlano()` — chamado
   * de todo lugar onde `perguntas` muda (os dois `.set` do gatilho de
   * `aoPerguntar`, os `.delete` de `responderArquiteta`/`case 'resposta'`) e
   * pelo canal `arquiteta:pedir-gates` (index.ts), que hidrata a tela ao
   * abrir o palco.
   */
  emitirGates(): void {
    this.opts.emit({ kind: 'gates-do-plano', gates: this.gatesDoPlano() })
  }

  /**
   * G.17 §A — o irmão de `gatesDoPlano()` para as perguntas COMUNS (tipo
   * `pergunta`, não o gate do plano): a lista que viaja no evento
   * `perguntas-abertas`, uma por projeto, para o cartão de decisão no chat.
   * Mesmo desenho, ponto por ponto: completa `slug`/`titulo` com o que
   * `atividadesVivas` já souber (idem a ressalva de `gatesDoPlano` — pode
   * não saber ainda) e exclui o que a TELA já decidiu (`decisoesPelaTela`),
   * mesmo mapa dos dois tipos — só há uma pergunta pendente por projeto de
   * cada vez, então reusar o mapa não confunde gate com pergunta comum.
   */
  perguntasAbertas(): PerguntaAberta[] {
    const perguntas: PerguntaAberta[] = []
    for (const [apelido, pergunta] of this.perguntas) {
      if (pergunta.tipo !== 'pergunta') continue
      if (this.decisoesPelaTela.get(apelido) === pergunta.id) continue
      const viva = this.atividadesVivas.get(apelido)
      perguntas.push({
        apelido,
        id: pergunta.id,
        texto: pergunta.texto,
        ...(pergunta.frase ? { frase: pergunta.frase } : {}),
        ...(pergunta.opcoes ? { opcoes: pergunta.opcoes } : {}),
        ...(pergunta.recomendacao ? { recomendacao: pergunta.recomendacao } : {}),
        ...(pergunta.em ? { em: pergunta.em } : {}),
        ...(viva?.slug ? { slug: viva.slug } : {}),
        ...(viva?.titulo ? { titulo: viva.titulo } : {})
      })
    }
    return perguntas.sort((a, b) => a.apelido.localeCompare(b.apelido))
  }

  /**
   * G.17 §A: emite `perguntas-abertas` com o estado ATUAL de
   * `perguntasAbertas()` — chamado exatamente nos MESMOS pontos que
   * `emitirGates()` (§0.3.2: um só gatilho para os dois, nunca dois
   * mecanismos que podem desalinhar) e pelo canal `arquiteta:pedir-perguntas`
   * (index.ts), que hidrata a tela ao abrir o palco.
   */
  emitirPerguntas(): void {
    this.opts.emit({ kind: 'perguntas-abertas', perguntas: this.perguntasAbertas() })
  }

  /**
   * G.13 §9: marca que a TELA decidiu a pergunta `perguntaId` do projeto
   * `apelido` — chamado pelo canal `arquiteta:decidir-plano` (index.ts) logo
   * depois de `responderArquiteta` ter depositado a resposta. Ver o
   * comentário de `decisoesPelaTela`.
   */
  marcarDecididoPelaTela(apelido: string, perguntaId: string): void {
    this.decisoesPelaTela.set(apelido, perguntaId)
  }

  /**
   * G.13 §9: true quando a TELA já decidiu esta pergunta — é a checagem que
   * `responder_a_arquiteta` (ferramentas.ts) faz antes de depositar, para
   * não responder duas vezes (uma pela tela, outra pelo modelo por cima) na
   * janela entre o depósito e o eco da VPS confirmando. Ver `decisoesPelaTela`.
   */
  foiDecididoPelaTela(apelido: string, perguntaId: string): boolean {
    return this.decisoesPelaTela.get(apelido) === perguntaId
  }

  /**
   * Guarda o estado atual de cada caminho antes de uma ação reversível —
   * o que permite liberar sem perguntar (docs/G7-MODO-TRABALHO.md §7.4).
   *
   * Só o caminho LOCAL passa por aqui desde a 8.4: na sessão destacada quem
   * decide é o envelope compilado dentro da VPS, e é ele que copia para
   * `~/mikoshi-ponte/lixeira/` lá mesmo (ver `guardarCopias` em
   * ponte-trabalho.mjs). Um `ssh ... cp` disparado daqui a cada Write seria o
   * round-trip que a 8.4 veio tirar — e um round-trip que some quando o app
   * do Jean fecha, que é justamente o caso que esta etapa existe para cobrir.
   */
  private guardarReversivel(caminhos: string[], ferramenta: string): number {
    let guardados = 0
    for (const caminho of caminhos) {
      if (this.opts.lixeira.guardar(caminho, ferramenta)) guardados++
    }
    return guardados
  }

  /**
   * A ferramenta `consultar_ambiente` LOCAL (docs/G8.8-AMBIENTE-DKT.md, Fase 3
   * do G.8.8a) — mesmo padrão do `observar` logo abaixo: um comando cru, só
   * que desta vez rodado pela ponte `ambiente.mjs` na máquina do projeto, que
   * é quem sabe onde ficam homologação/produção (`.IA/environment/
   * ambientes.json`) e quem sobe a VPN quando precisa.
   *
   * Só existe para projeto REMOTO: a ponte lê `ambientes.json`/`.env.ambientes`
   * de DENTRO da pasta do projeto, e um projeto `host: 'local'` não tem VPN
   * nem servidor de homologação/produção alcançável por SSH a partir daqui —
   * recusa antes de tentar qualquer coisa.
   */
  async consultarAmbiente(
    projeto: Projeto,
    ambiente: string,
    tipo: 'comando' | 'sql',
    texto: string
  ): Promise<{ ok: boolean; saida: string; truncado: boolean; duracaoMs: number }> {
    if (projeto.host === 'local') {
      throw new Error(
        'consultar_ambiente é só para projeto remoto (SSH) — este projeto é local e não tem VPN nem servidor de homologação/produção alcançável daqui'
      )
    }
    await this.garantirPonte(projeto.host)
    const script = [
      `node ${PONTE_REMOTA}/ambiente.mjs`,
      `'${escaparAspaSimples(projeto.pasta)}'`,
      tipo,
      `'${escaparAspaSimples(ambiente)}'`,
      `'${escaparAspaSimples(texto)}'`
    ].join(' ')
    const { stdout, stderr } = await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', projeto.host, script],
      { timeout: CONSULTAR_AMBIENTE_TIMEOUT_MS, windowsHide: true, encoding: 'utf8' }
    ).catch((err) => ({ stdout: '', stderr: String(err) }))
    // A saída de `ambiente.mjs` é UMA linha de JSON (`{ ok, saida, truncado,
    // duracaoMs }`) — se não vier JSON, o SSH falhou antes de a ponte rodar
    // (host inalcançável, ponte não copiada, etc.), e isso vira "ok: false"
    // com o que saiu, sem nunca lançar stack cru para quem chamou.
    const bruto = (stdout + stderr).trim()
    try {
      const linha = bruto.split('\n').filter(Boolean).pop() ?? bruto
      const json = JSON.parse(linha) as { ok?: unknown; saida?: unknown; truncado?: unknown; duracaoMs?: unknown }
      return {
        ok: json.ok === true,
        saida: typeof json.saida === 'string' ? json.saida : bruto || '(sem saída)',
        truncado: json.truncado === true,
        duracaoMs: typeof json.duracaoMs === 'number' ? json.duracaoMs : 0
      }
    } catch {
      return { ok: false, saida: bruto || '(sem saída)', truncado: false, duracaoMs: 0 }
    }
  }

  /**
   * Roda um comando cru (não uma sessão de agente) na máquina do projeto —
   * a evidência que a arquiteta colhe entre fases (docs/G7.6-ATIVIDADES.md
   * §0.1/§1: "afirmação de IA não é evidência"). Quem decide se o comando é
   * seguro é sempre o chamador (risco.ts), antes de chegar aqui.
   */
  async observar(projeto: Projeto, comando: string): Promise<string> {
    if (projeto.host === 'local') {
      const { stdout, stderr } = await execFileAsync('cmd.exe', ['/d', '/s', '/c', comando], {
        cwd: projeto.pasta,
        timeout: SSH_TIMEOUT_MS,
        windowsHide: true,
        encoding: 'utf8'
      }).catch((err) => ({ stdout: '', stderr: String(err) }))
      return (stdout + stderr).trim() || '(sem saída)'
    }
    const script = `cd '${escaparAspaSimples(projeto.pasta)}' && ${comando}`
    const { stdout, stderr } = await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', projeto.host, script],
      {
        timeout: SSH_TIMEOUT_MS,
        windowsHide: true,
        encoding: 'utf8'
      }
    ).catch((err) => ({ stdout: '', stderr: String(err) }))
    return (stdout + stderr).trim() || '(sem saída)'
  }

  /**
   * Copia a ponte para o host (uma vez por host, por execução do app) e garante
   * o SDK instalado lá.
   *
   * Desde a 8.4 vão junto o **envelope compilado** (a decisão de permissão
   * mora na VPS — §5/§6) e o **rodar-sessao.sh** (o que o tmux executa).
   *
   * E desde a 8.6, a **semente dos dois documentos vivos** (`metodologia.md` e
   * `claude-especialista.md`) mais o `metodologia.bundle.mjs` que os lê. Eles
   * chegam em `~/mikoshi-ponte/`, que é reescrito a cada arranque — o arquivo
   * VIVO é `/home/jean/<nome>.md`, criado da semente no primeiro uso e nunca
   * sobrescrito por aqui. É essa separação de pastas que deixa o Jean editar o
   * comportamento sem que o próximo `scp` desfaça (§0.6).
   */
  private async garantirPonte(host: string): Promise<void> {
    if (host === 'local' || this.pontesGarantidas.has(host)) return

    const local = join(this.opts.raizProjeto, 'ponte')
    const bundle = join(local, 'envelope.bundle.mjs')
    const bundleArquiteta = join(local, 'arquiteta.bundle.mjs')
    const bundleMetodologia = join(local, 'metodologia.bundle.mjs')
    // O modelo dos ambientes do DKT (Fase 3 do G.8.8a): o bundle é gerado de
    // src/main/ambientes.ts, e `ambiente.mjs`/`vpn.sh`/`consulta.php` são
    // hand-written em `ponte/` — a CLI que importa o bundle e faz VPN/SSH/SQL
    // de verdade (docs/G8.8-AMBIENTE-DKT.md).
    const bundleAmbientes = join(local, 'ambientes.bundle.mjs')
    const ambienteMjs = join(local, 'ambiente.mjs')
    const vpnSh = join(local, 'vpn.sh')
    const consultaPhp = join(local, 'consulta.php')
    // A cabine (docs/G9-CABINE.md, item 9.2): script hand-written, como
    // `vpn.sh` acima — não há `.ts` para compilar, é infraestrutura de shell
    // pura. `cabine-prova.mjs` roda à mão na VPS (não por systemd nem cron),
    // então não entra na lista de `chmod +x` nem no cron — só precisa estar
    // lá quando o Jean, ou uma sessão futura, quiser provar a cabine de novo.
    const cabineSh = join(local, 'cabine.sh')
    const cabineProva = join(local, 'cabine-prova.mjs')
    // O daemon da cabine (9.2, Fase 3): hand-written em JS puro, como
    // `ambiente.mjs` — não há `.ts` para compilar. Importa
    // `segredo.bundle.mjs` (abaixo) para não duplicar a heurística de
    // "isto parece um segredo" que `computador.ts` já usa no PC do Jean.
    const cabineMjs = join(local, 'cabine.mjs')
    const bundleSegredo = join(local, 'segredo.bundle.mjs')
    // A CONVERSA NA VPS (Fase 7a): `mesa.bundle.mjs` é o MESMO servidor da
    // mesa que o app usa localmente (src/main/mesa.ts, sem mudança — ele já
    // recebia `baseDir`/`diretorioEstatico` por parâmetro); `conversa.mjs`
    // (hand-written, como `ambiente.mjs`) é quem sobe as duas metades sob
    // `systemd --user` (`conversa.sh`, ao lado de `cabine.sh`).
    const bundleMesa = join(local, 'mesa.bundle.mjs')
    const bundleConversa = join(local, 'conversa.bundle.mjs')
    const conversaMjs = join(local, 'conversa.mjs')
    const conversaSh = join(local, 'conversa.sh')
    // OS VIGIAS (docs/G9-CABINE.md §4 9.4 — Fase 5 do G.9): pasta inteira,
    // hand-written em JS puro (como `ambiente.mjs`/`cabine.mjs` — não há
    // `.ts` para compilar aqui, é orquestração de cron, não lógica que a
    // arquiteta ou o envelope precisem reusar). Copiada com `scp -r` (abaixo,
    // depois do bloco principal) porque precisa virar SUBPASTA
    // `~/mikoshi-ponte/vigias/`, e o `scp` principal copia tudo achatado para
    // `${PONTE_REMOTA}/`.
    const vigiasDir = join(local, 'vigias')
    // G.22 (fase 4/5, docs/G22-INTEGRACOES-E-ACESSOS.md §2.5 item 4): os
    // wrappers do GitHub/Railway MCP — hand-written em bash, como `vpn.sh` —
    // que leem `~/acessos/_contas/<conta>.env` e fazem `exec` do servidor
    // oficial. Pasta própria (como `vigias/`) porque `planoDeIntegracoes`
    // (`src/main/acessos.ts`) monta o `command` como
    // `${ponteDir}/integracoes/mcp-<provedor>.sh` — precisa existir como
    // SUBPASTA de `~/mikoshi-ponte/`, não achatada com o resto.
    const integracoesDir = join(local, 'integracoes')
    // A cópia de `out/renderer` (a UI da mesa, compilada pelo `npm run
    // build`) é OPCIONAL de propósito: nem toda etapa de desenvolvimento
    // roda o build do renderer antes de subir a ponte, e sem essa pasta a
    // conversa da VPS ainda funciona por WebSocket puro (só a página HTML
    // que falta). `existsSync` decide se o bloco de cópia roda, mais abaixo.
    const outRendererDir = join(this.opts.raizProjeto, 'out', 'renderer')
    // Falha ALTA e explicada, nunca silenciosa: sem o envelope a sessão
    // destacada subiria sem juiz de permissão, e sem o bundle da arquiteta ela
    // subiria sem ferramenta nenhuma. `npm run build:ponte` roda sozinho no
    // `predev` e no `prebuild`, então chegar aqui significa que alguém apagou
    // o arquivo ou rodou o app por um caminho que os pula.
    for (const [caminho, origem] of [
      [bundle, 'src/main/envelope.ts'],
      [bundleArquiteta, 'src/main/arquiteta.ts'],
      [bundleMetodologia, 'src/main/metodologia.ts'],
      [bundleAmbientes, 'src/main/ambientes.ts'],
      [bundleSegredo, 'src/main/segredo.ts'],
      [bundleMesa, 'src/main/mesa.ts'],
      [bundleConversa, 'src/main/conversa.ts'],
      [join(local, 'autenticacao.bundle.mjs'), 'src/main/autenticacao.ts'],
      [join(local, 'navegador.bundle.mjs'), 'src/main/navegador.ts']
    ]) {
      if (!existsSync(caminho)) {
        throw new Error(
          `o bundle compilado não existe em ${caminho} — rode \`npm run build:ponte\` no repositório da Mikoshi (ele é gerado de ${origem} e não é versionado)`
        )
      }
    }

    await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', host, `mkdir -p ${PONTE_REMOTA} ${SESSOES_REMOTA}`],
      {
        timeout: SSH_TIMEOUT_MS,
        windowsHide: true
      }
    )
    await execFileAsync(
      'scp',
      [
        '-o',
        'BatchMode=yes',
        join(local, 'ponte-trabalho.mjs'),
        join(local, 'ponte-arquiteta.mjs'),
        // G.25 §12 item 1 (rodada 4f): a lista de ferramentas de harness
        // negadas, compartilhada — `ponte-trabalho.mjs` E `ponte-arquiteta.mjs`
        // a importam por caminho relativo, então tem que viajar com os dois.
        join(local, 'ferramentas-negadas.mjs'),
        // 2026-10-25: a saída dos testes guardada e a limpeza de contêineres — `ponte-trabalho.mjs` importa por caminho relativo.
        join(local, 'provas-e-conteineres.mjs'),
        // O historiador (G.25 §8): a `ponte-arquiteta.mjs` importa por caminho relativo.
        join(local, 'historiador.mjs'),
        // G.28 E8/E6: o índice consultável e o juiz de trajetória — os dois
        // importados por caminho relativo por `ponte-arquiteta.mjs`, e o
        // juiz importa `historiador.mjs` (reusa `resolverPasta`) e
        // `indice.mjs` (reusa `registrarNotaJuiz`), então os três têm que
        // viajar juntos.
        join(local, 'indice.mjs'),
        join(local, 'juiz.mjs'),
        join(local, 'package.json'),
        bundle,
        bundleArquiteta,
        bundleMetodologia,
        bundleAmbientes,
        // O modelo dos ambientes do DKT (Fase 3 do G.8.8a): CLI + VPN + SQL.
        ambienteMjs,
        vpnSh,
        consultaPhp,
        // A SEMENTE dos dois documentos vivos (8.6). Vai para
        // ~/mikoshi-ponte/, não para /home/jean/ — quem copia para o lugar
        // vivo é o `carregarContratos`, e só quando ele ainda não existe.
        join(local, 'metodologia.md'),
        join(local, 'claude-especialista.md'),
        join(local, 'rodar-sessao.sh'),
        join(local, 'rodar-arquiteta.sh'),
        // O vigia (8.7a). Vai junto com o resto da ponte porque é ponte: quem
        // o executa é o cron da VPS, não o app.
        join(local, 'vigia.mjs'),
        // A memória (§6.15). Vai junto pelo mesmo motivo do vigia: quem o
        // executa é o cron da VPS. E o repositório que ele mantém fica FORA
        // de ~/mikoshi-ponte/ (em ~/.memoria.git), que é reescrito a cada
        // arranque — o script é ponte, a história não é.
        join(local, 'memoria.sh'),
        // A cabine (9.2) — ver o comentário de `cabineSh`/`cabineMjs` acima.
        cabineSh,
        cabineProva,
        cabineMjs,
        bundleSegredo,
        // A conversa na VPS (Fase 7a) — ver o comentário acima.
        bundleMesa,
        bundleConversa,
        conversaMjs,
        conversaSh,
        // A porta na internet (Fase 7b): o bundle da autenticação (passkey,
        // sessão assinada) que `conversa.mjs` importa, o CLI que gera o
        // código de cadastro, e o modelo do Caddyfile que `conversa.sh
        // caddy-instalar` preenche com o domínio. Nenhum dos três abre porta
        // sozinho — sem `~/mikoshi-conversa/dominio.txt` a passkey fica
        // desligada e o Caddy fica instalado mas inativo.
        join(local, 'autenticacao.bundle.mjs'),
        join(local, 'cadastrar-passkey.mjs'),
        join(local, 'Caddyfile'),
        // 2026-10-25: o navegador da `testar_na_tela` (Playwright em processo filho) e a parte pura dele, que o filho importa.
        join(local, 'navegador.mjs'),
        join(local, 'navegador.bundle.mjs'),
        `${host}:${PONTE_REMOTA}/`
      ],
      { timeout: SCP_TIMEOUT_MS, windowsHide: true }
    )
    await execFileAsync(
      'ssh',
      [
        '-o',
        'BatchMode=yes',
        host,
        `chmod +x ${PONTE_REMOTA}/rodar-sessao.sh ${PONTE_REMOTA}/rodar-arquiteta.sh ${PONTE_REMOTA}/memoria.sh ${PONTE_REMOTA}/vpn.sh ${PONTE_REMOTA}/cabine.sh ${PONTE_REMOTA}/conversa.sh ${PONTE_REMOTA}/cadastrar-passkey.mjs`
      ],
      { timeout: SSH_TIMEOUT_MS, windowsHide: true }
    )

    // A cópia de `out/renderer` (Fase 7a, item 2) — só quando existe
    // localmente (ver o comentário de `outRendererDir` acima). `scp -r`
    // manda a pasta inteira com o nome `renderer`; o `mv` por SSH é o que a
    // deixa com o nome que `conversa.mjs` espera (`~/mikoshi-ponte/mesa`) —
    // evita a ambiguidade de `scp -r origem/. destino/` (o comportamento do
    // trailing `/.` varia entre implementações de scp).
    if (existsSync(outRendererDir)) {
      await execFileAsync(
        'ssh',
        ['-o', 'BatchMode=yes', host, `rm -rf ${PONTE_REMOTA}/renderer`],
        { timeout: SSH_TIMEOUT_MS, windowsHide: true }
      )
      await execFileAsync(
        'scp',
        ['-o', 'BatchMode=yes', '-r', outRendererDir, `${host}:${PONTE_REMOTA}/renderer`],
        { timeout: Math.max(SCP_TIMEOUT_MS, 120_000), windowsHide: true }
      )
      await execFileAsync(
        'ssh',
        ['-o', 'BatchMode=yes', host, `rm -rf ${PONTE_REMOTA}/mesa && mv ${PONTE_REMOTA}/renderer ${PONTE_REMOTA}/mesa`],
        { timeout: SSH_TIMEOUT_MS, windowsHide: true }
      )
    } else {
      this.opts.log.write('ponte-sem-renderer', {
        motivo: `${outRendererDir} não existe — rode 'npm run build' antes para a mesa da VPS servir a UI`
      })
    }

    // OS VIGIAS: `scp -r` da pasta inteira — ela é pequena (poucos arquivos
    // `.mjs` + um `.md`) e reescrita a cada deploy, como o resto da ponte.
    // NUNCA toca `~/mikoshi-vigias/` (o lado VIVO: `config.json`, estado de
    // cada vigia, token do Google) — só `${PONTE_REMOTA}/vigias/`, onde mora
    // o CÓDIGO. `rm -rf` antes evita lixo de um arquivo removido numa versão
    // anterior sobrevivendo ao deploy (o mesmo cuidado do bloco do renderer).
    await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', host, `rm -rf ${PONTE_REMOTA}/vigias`],
      { timeout: SSH_TIMEOUT_MS, windowsHide: true }
    )
    await execFileAsync(
      'scp',
      ['-o', 'BatchMode=yes', '-r', vigiasDir, `${host}:${PONTE_REMOTA}/vigias`],
      { timeout: SCP_TIMEOUT_MS, windowsHide: true }
    )
    await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', host, `chmod +x ${PONTE_REMOTA}/vigias/rodar.mjs`],
      { timeout: SSH_TIMEOUT_MS, windowsHide: true }
    )

    // OS WRAPPERS DE INTEGRAÇÃO (G.22 §2.5 item 4) — mesmo padrão dos vigias:
    // `rm -rf` antes evita lixo de uma versão anterior, `scp -r` manda a
    // pasta inteira, `chmod +x` nos dois scripts.
    await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', host, `rm -rf ${PONTE_REMOTA}/integracoes`],
      { timeout: SSH_TIMEOUT_MS, windowsHide: true }
    )
    await execFileAsync(
      'scp',
      ['-o', 'BatchMode=yes', '-r', integracoesDir, `${host}:${PONTE_REMOTA}/integracoes`],
      { timeout: SCP_TIMEOUT_MS, windowsHide: true }
    )
    await execFileAsync(
      'ssh',
      [
        '-o',
        'BatchMode=yes',
        host,
        `chmod +x ${PONTE_REMOTA}/integracoes/mcp-github.sh ${PONTE_REMOTA}/integracoes/mcp-railway.sh`
      ],
      { timeout: SSH_TIMEOUT_MS, windowsHide: true }
    )

    const { stdout } = await execFileAsync(
      'ssh',
      [
        '-o',
        'BatchMode=yes',
        host,
        'test -d ~/mikoshi-ponte/node_modules/@anthropic-ai/claude-agent-sdk && echo SIM || echo NAO'
      ],
      { timeout: SSH_TIMEOUT_MS, windowsHide: true, encoding: 'utf8' }
    )
    if (stdout.trim() !== 'SIM') {
      this.opts.log.write('ponte-instalando', { host })
      await execFileAsync(
        'ssh',
        [
          '-o',
          'BatchMode=yes',
          host,
          'cd ~/mikoshi-ponte && npm install --omit=dev --no-audit --no-fund'
        ],
        {
          timeout: NPM_INSTALL_TIMEOUT_MS,
          windowsHide: true
        }
      )
    }
    await this.garantirVigiaNoCron(host)
    await this.garantirVigiasNoCron(host)
    await this.garantirMemoriaNoCron(host)
    this.pontesGarantidas.add(host)
    // O acompanhamento do outbox dos vigias (ver `seguirVigias` abaixo) começa
    // aqui, e não no construtor: o construtor roda para QUALQUER instância de
    // `TrabalhoService` — inclusive as de teste seco (`scripts/testar-
    // releitura.mjs`, que fabrica uma com `projetos: { listar: () => [] }`) —
    // e abrir um `ssh` de verdade contra `HOST_VIGIAS` como efeito colateral
    // de construir o objeto tornaria esse teste dependente de rede, e pior:
    // numa máquina com acesso real à VPS, ele passaria a AVANÇAR o cursor de
    // entrega de avisos de verdade sem nenhum Jean do outro lado para vê-los.
    // `garantirPonte` só roda quando o app de fato usa um projeto remoto —
    // sinal muito mais seguro de "isto é uso real" — e `tailVigiasIniciado`
    // garante que o tail sobe uma vez só, não importa quantos hosts passem
    // por aqui.
    void this.seguirVigias()
  }

  /**
   * Põe `ponte/vigias/rodar.mjs` (docs/G9-CABINE.md §4 9.4 — Fase 5) no cron
   * do host, do MESMO jeito que `garantirVigiaNoCron` já faz para o vigia da
   * arquiteta — cron e não processo nosso, pelo mesmo motivo (§0.3.2: uma
   * regra, um lugar). A cada 5 minutos, igual: é o intervalo que o plano fixa
   * para todos os vigias, e não há razão para variar por canal ainda — se um
   * dia o WhatsApp precisar de outro ritmo, ele decide isso sozinho dentro de
   * `observar()` (ex.: só agir a cada N tiques), sem mexer no cron.
   */
  private async garantirVigiasNoCron(host: string): Promise<void> {
    await this.garantirLinhaNoCron(
      host,
      'mikoshi-ponte/vigias/rodar.mjs',
      `*/5 * * * * /usr/bin/node $HOME/mikoshi-ponte/vigias/rodar.mjs >> $HOME/mikoshi-ponte/logs/vigias-cron.log 2>&1`,
      'vigias'
    )
  }

  /**
   * Põe o vigia (8.7a) no cron do host, se ainda não estiver.
   *
   * **No cron e não num processo nosso**, porque o ponto inteiro da etapa é
   * vigiar quando ninguém está olhando: um vigia que só roda com o app aberto
   * vigiaria exatamente o que o Jean já vê. E aqui, junto do resto do
   * provisionamento, porque é a mesma pergunta que o `npm install` acima
   * responde — "esta máquina tem o que precisa para rodar sozinha?".
   *
   * Idempotente pela linha em si: a linha existente é a verdade, não um
   * registro nosso de tê-la instalado. Caminho absoluto do `node` porque o PATH
   * do cron é mínimo, e a saída vai para um log — um vigia que falha em
   * silêncio é pior que vigia nenhum.
   *
   * Falhar aqui NÃO derruba o trabalho: sem cron a Mikoshi continua inteira, só
   * volta a depender de alguém reparar que uma atividade parou.
   */
  private async garantirVigiaNoCron(host: string): Promise<void> {
    await this.garantirLinhaNoCron(
      host,
      'mikoshi-ponte/vigia.mjs',
      `*/5 * * * * /usr/bin/node $HOME/mikoshi-ponte/vigia.mjs >> $HOME/mikoshi-ponte/vigia.log 2>&1`,
      'vigia'
    )
  }

  /**
   * Põe a memória (§6.15) no cron do host, se ainda não estiver.
   *
   * A cada 15 minutos e não a cada 5 como o vigia: o vigia responde uma
   * pergunta sobre AGORA (esta atividade travou?), a memória responde uma sobre
   * DEPOIS (o disco morreu, o que sobrou?). Quinze minutos é a janela de perda
   * aceitável para texto que alguém escreveu — e é folgada o bastante para o
   * `salvar` nunca cair em cima do anterior.
   *
   * `salvar` e `enviar` na mesma linha, em sequência: são as duas pernas
   * distintas do 3-2-1-1-0 (versionar aqui, copiar para longe) e não faz
   * sentido uma sem a outra. Sem remoto configurado o `enviar` sai 0 dizendo
   * isso, então a linha é a mesma nos dois estados.
   *
   * Os dois `>>` vão para o mesmo log e o `salvar` é mudo quando nada mudou,
   * então o `memoria.log` só cresce quando houve o que dizer.
   */
  private async garantirMemoriaNoCron(host: string): Promise<void> {
    await this.garantirLinhaNoCron(
      host,
      'mikoshi-ponte/memoria.sh',
      `*/15 * * * * /bin/bash $HOME/mikoshi-ponte/memoria.sh salvar >> $HOME/mikoshi-ponte/memoria.log 2>&1; /bin/bash $HOME/mikoshi-ponte/memoria.sh enviar >> $HOME/mikoshi-ponte/memoria.log 2>&1`,
      'memoria'
    )
  }

  /**
   * O mecanismo comum das duas de cima: ACRESCENTA uma linha ao crontab se
   * nenhuma linha existente casar com `marca`.
   *
   * O `{ crontab -l; echo ... } | crontab -` é o ponto delicado do arquivo
   * inteiro — ele reescreve o crontab do zero, e perder a linha do vigia aqui
   * quebraria a retomada de atividade em silêncio. Por isso o `crontab -l` vem
   * PRIMEIRO no pipe (o que já existe é preservado por construção, não por
   * cuidado) e o `2>/dev/null` cobre o caso legítimo de crontab vazio, que o
   * cron reporta como erro.
   */
  private async garantirLinhaNoCron(
    host: string,
    marca: string,
    linha: string,
    rotulo: string
  ): Promise<void> {
    const script = [
      `if crontab -l 2>/dev/null | grep -q '${marca}'; then echo JA; else`,
      `{ crontab -l 2>/dev/null; echo "${linha}"; } | crontab - && echo INSTALADO || echo FALHOU;`,
      `fi`
    ].join(' ')
    try {
      const { stdout } = await execFileAsync('ssh', ['-o', 'BatchMode=yes', host, script], {
        timeout: SSH_TIMEOUT_MS,
        windowsHide: true,
        encoding: 'utf8'
      })
      const r = stdout.trim()
      if (r !== 'JA') this.opts.log.write(`${rotulo}-cron`, { host, resultado: r })
    } catch (err) {
      this.opts.log.write(`${rotulo}-cron-falhou`, { host, erro: String(err) })
    }
  }

  /**
   * Roda um pedido no projeto (retomando a sessão anterior, se houver) e
   * devolve o resultado final + o custo deste turno (para quem chama somar
   * numa atividade — docs/G7.6-ATIVIDADES.md). Progresso e permissões
   * acontecem por eventos enquanto o processo roda — ver `tratarLinha`.
   *
   * `contratoDoExecutor` liga o contrato da metodologia nesta sessão. Vai como
   * BOOLEANO, não como texto: desde a 8.6 o `metodologia.md` mora na VPS
   * (§0.6), então o lado local decide SE a sessão leva contrato e a ponte lê o
   * que ele diz. Fica desligado no `discovery_projeto`, que tem prompt próprio
   * e sempre rodou sem contrato.
   */
  async executar(
    projeto: Projeto,
    pedido: string,
    modelo: string = MODELO_PADRAO,
    contratoDoExecutor = false
  ): Promise<{ resultado: string; custoUsd: number }> {
    if (this.ativos.has(chaveSessao(projeto.apelido))) {
      throw new Error(
        `já tem uma sessão de trabalho rodando no "${projeto.apelido}" — espere terminar ou interrompa antes`
      )
    }

    await this.garantirPonte(projeto.host)

    // O pedido vai pelo STDIN (primeira linha), não por argv: ele carrega o
    // contexto que o Jean deu e passa fácil de dezenas de KB, e isso estourava
    // o limite de tamanho de linha de comando do Windows ao montar
    // `ssh host "... 'base64-gigante' ..."` — o comando chegava truncado do
    // outro lado (achado testando a 7.6, "zsh: unmatched '"). Só
    // `modelo`/`resume` (curtos, formato fixo) continuam por argv.
    const abertura = `${JSON.stringify({
      cmd: 'iniciar',
      pedidoBase64: Buffer.from(pedido, 'utf8').toString('base64'),
      contratoDoExecutor
    })}\n`

    return projeto.host === 'local'
      ? this.executarInline(projeto, abertura, modelo)
      : this.executarDestacado(projeto, {
          abertura,
          modelo,
          canal: 'executor',
          script: 'rodar-sessao.sh',
          // A ponte do executor recebe pasta e raiz do envelope; a da
          // arquiteta não precisa (ela não trabalha numa árvore de código).
          argumentos: [
            projeto.apelido,
            projeto.pasta,
            modelo,
            projeto.sessaoId ?? '',
            raizDoEnvelope(projeto)
          ]
        })
  }

  /**
   * Entrega o trabalho à ARQUITETA na VPS (etapa 8.4b,
   * docs/G8-MIKOSHI-SERVIDOR.md §0.6.3) — o hand-off.
   *
   * A partir daqui a Mikoshi local **para de conduzir**: ela não chama mais
   * `executar_fase`, não colhe evidência e não julga fase. Vira janela
   * (o espelho), roteadora (foi ela quem reconheceu que era modo trabalho) e
   * mensageira (o canal de pergunta). Quem conduz é a sessão destacada.
   *
   * O que vai no hand-off é o que a arquiteta precisa e não tem como descobrir
   * sozinha: o pedido do Jean e os **dados do projeto** — porque o registro de
   * projetos NÃO migrou nesta etapa, de propósito (§A: `listar_projetos`,
   * `onboarding_projeto` e `discovery_projeto` continuam locais).
   *
   * Os DOIS CONTRATOS saíram do hand-off na 8.6: o `metodologia.md` mora na
   * VPS agora (§0.6) e a `ponte-arquiteta.mjs` o lê de lá. Mandar daqui
   * significaria que editar o arquivo vivo na VPS não mudaria nada enquanto o
   * Windows tivesse outra cópia — exatamente o "segundo lugar que declara a
   * verdade" que a §0.3.2 proibiu.
   */
  async entregarAArquiteta(
    projeto: Projeto,
    pedido: string,
    /**
     * Sempre Opus, e por isso sem parâmetro para escolher (ver
     * `MODELO_ARQUITETA`). O argumento existe só para quem já tem um modelo em
     * mãos — o relançamento de uma sessão morta, logo abaixo — e não para
     * abrir a decisão de novo.
     */
    modelo: string = MODELO_ARQUITETA,
    /**
     * Resposta do Jean a uma pergunta que a sessão ANTERIOR fez e não viveu
     * para ouvir (8.7a). Vai no pedido e é consumida pela primeira pergunta do
     * mesmo tipo lá dentro — sem isso, a arquiteta relançada refaria o gate do
     * plano e ficaria esperando de novo o ok que o Jean acabou de dar.
     */
    respostaPrevia?: { tipo: 'gate-plano' | 'pergunta'; texto: string; aprovado?: boolean },
    /**
     * A MENSAGEM DO JEAN, LETRA POR LETRA (item 12 de
     * docs/PONTOS-FRACOS-ARQUITETA.md) — o texto que ele digitou ou falou, tal
     * como chegou ao app, sem passar por modelo nenhum.
     *
     * É outra coisa que o `pedido` acima: aquele é REDIGIDO pela Mikoshi local
     * (Haiku, pelo roteador) ao chamar `entregar_a_arquiteta`, e no primeiro
     * uso no laboratório ele já apareceu no gate com um caminho que o Jean
     * nunca digitou. Aqui não há autor: `index.ts` copia a mensagem do turno e
     * ela viaja em campo próprio até o gate (`mensagemJeanBase64`).
     *
     * Vazio é resposta legítima — turno que não começou com fala dele (a
     * notícia da arquiteta, o arnês de teste). O gate então sai sem o bloco, em
     * vez de sair com a paráfrase: ver o comentário em `ponte-arquiteta.mjs`.
     */
    mensagemDoJean?: string,
    /**
     * G.21 §1.3 (docs/G21-EXEC-SPEC-E-PLAN.md §1.3): `/exec-spec`/`/exec-plan`
     * — o Jean já entregou um SPEC.md ou PLAN.md APROVADO (`documentosAprovados.ts`
     * já validou), e a abertura leva o documento pronto para a Arquiteta
     * chamar `iniciar_atividade`/`registrar_atividade`/`definir_fases` sem
     * reinterpretar nada (ver `BLOCO_EXEC_SPEC`/`BLOCO_EXEC_PLAN` em
     * `ponte-arquiteta.mjs`). ADITIVO e OPCIONAL de propósito: quem não passa
     * `extra` (o hand-off de sempre, o relançamento de sessão morta) não muda
     * em nada — `modo`/`documentoBase64`/`planoBase64` só entram na abertura
     * quando ele existe.
     */
    extra?: {
      modo: 'exec-spec' | 'exec-plan'
      documento: {
        titulo: string
        objetivo: string
        corpo: string
        criterios?: Array<{ id: string; texto: string }>
        ambiente?: string
        branch?: string
      }
      fases?: Array<{ nome: string; instrucao: string; teste: string; depende: number[] }>
      testeFinal?: string
      criteriosAceite?: string
    }
  ): Promise<{ resultado: string; custoUsd: number }> {
    if (projeto.host === 'local') {
      throw new Error(
        `o modo trabalho exige um projeto na VPS (docs/G8-MIKOSHI-SERVIDOR.md §0.6.1) — "${projeto.apelido}" está registrado como local`
      )
    }
    const chave = chaveSessao(projeto.apelido, 'arquiteta')
    if (this.ativos.has(chave)) {
      throw new Error(
        `a arquiteta já está trabalhando no "${projeto.apelido}" — espere terminar, responda o que ela perguntou, ou interrompa antes`
      )
    }
    await this.garantirPonte(projeto.host)

    const b64 = (t: string): string => Buffer.from(t, 'utf8').toString('base64')
    // Quem trouxe a mensagem literal manda; quem não trouxe (o relançamento)
    // herda a da atividade que já estava em curso — e nunca o `pedido`.
    const literal = (mensagemDoJean ?? '').trim() || this.mensagensDoJean.get(projeto.apelido) || ''
    if (literal) this.mensagensDoJean.set(projeto.apelido, literal)
    const abertura = `${JSON.stringify({
      cmd: 'iniciar',
      pedidoBase64: b64(pedido),
      ...(literal ? { mensagemJeanBase64: b64(literal) } : {}),
      projeto: { apelido: projeto.apelido, pasta: projeto.pasta },
      home: raizDoEnvelope(projeto),
      ...(respostaPrevia ? { respostaPrevia } : {}),
      // G.21 §1.3: só entra quando `extra` existe (`/exec-spec`/`/exec-plan`)
      // — o hand-off de sempre e o relançamento de sessão morta não passam
      // `extra`, então a abertura deles fica IDÊNTICA a antes desta mudança.
      ...(extra
        ? {
            modo: extra.modo,
            documentoBase64: b64(JSON.stringify(extra.documento)),
            ...(extra.modo === 'exec-plan'
              ? {
                  planoBase64: b64(
                    JSON.stringify({
                      fases: extra.fases,
                      testeFinal: extra.testeFinal,
                      criteriosAceite: extra.criteriosAceite
                    })
                  )
                }
              : {})
          }
        : {})
    })}\n`

    await this.executarDestacado(projeto, {
      abertura,
      modelo,
      canal: 'arquiteta',
      script: 'rodar-arquiteta.sh',
      argumentos: [chave, modelo, ''],
      esperar: false
    })
    return {
      resultado:
        `entreguei a atividade para a arquiteta do "${projeto.apelido}" — ela está conduzindo na VPS. ` +
        `Ela te procura quando precisar do seu ok no plano ou tiver uma dúvida, e o painel mostra o andamento. ` +
        `NÃO fique esperando: diga isso ao Jean e siga com a conversa.`,
      custoUsd: 0
    }
  }

  /**
   * G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): a consulta AVULSA do
   * comando `/arquiteta [apelido] pergunta` — sessão NOVA a cada pergunta,
   * `modo: 'consulta'` na ponte (só ferramentas de leitura, sem ciclo, ver
   * `ponte/ponte-arquiteta.mjs`). Ao contrário de `entregarAArquiteta`, esta
   * ESPERA o turno inteiro (`esperar: true`) — é uma pergunta e resposta, não
   * um hand-off — e usa a chave `arquiteta-consulta` (`arqc-<apelido>`),
   * separada da `arquiteta` de verdade: as duas podem rodar ao mesmo tempo no
   * mesmo projeto porque a consulta não toca em atividade nenhuma.
   *
   * `id` é o mesmo id que `index.ts` já mintou para o bloco `ARQUITETA` no
   * chat (`consulta-arquiteta`, `String(Date.now())`) — só entra no log, o
   * texto da pergunta/resposta nunca.
   *
   * G.20 §7 (docs/G20-AJUSTES-DE-INTERFACE.md §7): `projeto === null` é o
   * MODO GERAL — o Jean perguntou `/arquiteta …` e `interpretarComando` não
   * teve como inferir o projeto. A Arquiteta ainda mora na VPS, então usa o
   * primeiro host remoto entre os projetos registrados (só para achar a
   * máquina — ela não lê nada do projeto em si nesse modo: as três
   * ferramentas ligadas a projeto ficam fechadas, ver `ferramentasPermitidas`
   * em `ponte/ponte-arquiteta.mjs`), chave própria `arqc-geral` (nunca
   * disputa com a consulta de um projeto de verdade), e o envelope
   * `{ apelido: 'geral', pasta: '$HOME' }` — `'$HOME'` nunca casa o regex de
   * `raizDoEnvelope` (só `/home/<user>` ou `/root`), então `home` cai no
   * MESMO chão remoto padrão (`CHAO_REMOTO`) que qualquer projeto sem home
   * discernível já usa: um caminho real na VPS, não a string literal.
   */
  async consultarArquiteta(
    projeto: Projeto | null,
    pergunta: string,
    id: string
  ): Promise<{ resultado: string; custoUsd: number }> {
    if (projeto && projeto.host === 'local') {
      throw new Error(
        `a Arquiteta só existe num projeto da VPS (docs/G8-MIKOSHI-SERVIDOR.md §0.6.1) — "${projeto.apelido}" está registrado como local`
      )
    }
    const host = projeto ? projeto.host : this.opts.projetos.hostsRemotos()[0]
    if (!host) {
      throw new Error(
        'não há projeto remoto registrado — a Arquiteta mora na VPS (docs/G8-MIKOSHI-SERVIDOR.md §0.6.1); registre um projeto remoto antes de consultar sem apelido'
      )
    }
    const alvo: Projeto =
      projeto ?? { apelido: 'geral', host, pasta: '$HOME', registradoEm: new Date().toISOString() }
    const chave = chaveSessao(alvo.apelido, 'arquiteta-consulta')
    if (this.ativos.has(chave)) {
      throw new Error(`já tem uma consulta rodando no "${alvo.apelido}" — espere a consulta anterior terminar`)
    }
    await this.garantirPonte(host)

    const b64 = (t: string): string => Buffer.from(t, 'utf8').toString('base64')
    const abertura = `${JSON.stringify({
      cmd: 'iniciar',
      modo: 'consulta',
      pedidoBase64: b64(pergunta),
      // A mensagem literal do Jean (item 12 de docs/PONTOS-FRACOS-ARQUITETA.md)
      // é a PRÓPRIA pergunta aqui — não há paráfrase de nenhum modelo entre o
      // que ele digitou e o que chega à ponte, mesmo espírito de
      // `entregarAArquiteta`. Em modo consulta ninguém lê este campo (o gate
      // do plano não existe nela), mas mandá-lo mantém as duas aberturas no
      // mesmo formato.
      mensagemJeanBase64: b64(pergunta),
      projeto: { apelido: alvo.apelido, pasta: alvo.pasta },
      home: raizDoEnvelope(alvo)
    })}\n`

    const inicioEm = Date.now()
    const { resultado, custoUsd } = await this.executarDestacado(alvo, {
      abertura,
      modelo: MODELO_ARQUITETA,
      canal: 'arquiteta-consulta',
      script: 'rodar-arquiteta.sh',
      argumentos: [chave, MODELO_ARQUITETA, ''],
      esperar: true
    })
    // Nunca o texto — só o tamanho e o tempo (mesma régua de privacidade dos
    // outros logs de conversa deste arquivo).
    this.opts.log.write('consulta-arquiteta', {
      apelido: alvo.apelido,
      id,
      chars: resultado.length,
      ms: Date.now() - inicioEm,
      custoUsd
    })
    return { resultado, custoUsd }
  }

  /**
   * Deposita a resposta do Jean para a arquiteta (§C).
   *
   * Arquivo, e não stdin, pelo mesmo motivo do sentinela do `interromper`: a
   * sessão está sob tmux e não tem o nosso stdin. E arquivo é o que permite a
   * pergunta esperar indefinidamente sem ninguém do lado de cá — nada é
   * negado por silêncio (§5.3).
   */
  async responderArquiteta(
    projeto: Projeto,
    resposta: { id?: string; texto: string; aprovado?: boolean }
  ): Promise<void> {
    const chave = chaveSessao(projeto.apelido, 'arquiteta')
    const c = caminhosSessao(chave)
    const pendente = this.perguntas.get(projeto.apelido)

    // A pergunta espera DENTRO do processo dela. Se ele não está mais de pé
    // (VPS reiniciada, tmux derrubado, turno cortado), o arquivo de resposta
    // cai onde ninguém lê — e a atividade fica parada *parecendo respondida*,
    // que é pior que parecer parada, porque some da lista de coisas a olhar.
    // Este era o buraco que a 8.7a abriu ao ir procurar o que ninguém vigia.
    if (!(await this.sessaoViva(projeto, chave))) {
      this.opts.log.write('arquiteta-morta-ao-responder', {
        apelido: projeto.apelido,
        tipo: pendente?.tipo
      })
      // A pergunta e qualquer resposta velha somem: quem vai ouvir esta é a
      // sessão nova, pelo `respostaPrevia`, e deixar o arquivo de pergunta para
      // trás faria o vigia achar que ainda há alguém esperando o Jean.
      // G.15 (a): sobre a conexão persistente.
      await this.opts.servicoSsh
        .executar(projeto.host, `rm -f ${c.pergunta} ${c.resposta}`, { timeoutMs: SSH_TIMEOUT_MS })
        .catch(() => undefined)
      this.perguntas.delete(projeto.apelido)
      // G.13 §9: a mesma pergunta que saiu do mapa não é mais um gate aberto
      // — o card AVISOS/a tela precisam saber na hora, não só na próxima
      // sincronização.
      this.decisoesPelaTela.delete(projeto.apelido)
      this.emitirGates()
      this.emitirPerguntas() // G.17 §A: mesmo gatilho, para o cartão de pergunta comum.

      const tipo = pendente?.tipo ?? 'pergunta'
      await this.entregarAArquiteta(
        projeto,
        `O Jean respondeu o que você tinha perguntado — mas a sessão que perguntou não estava ` +
          `mais de pé, então você está sendo relançada com a resposta em mãos.\n\n` +
          (pendente ? `Sua pergunta era:\n\n${pendente.texto}\n\n` : '') +
          `A resposta dele:\n\n${resposta.texto}\n\n` +
          (tipo === 'gate-plano'
            ? `Isso era o gate do plano, e ele ${resposta.aprovado ? 'APROVOU' : 'NÃO aprovou'}. ` +
              `Refaça a chamada de aprovar_plano com o mesmo resumo: a resposta dele já está ` +
              `carregada aqui e volta na hora, sem incomodá-lo de novo.\n\n`
            : `Retome de onde parou levando isso em conta.\n\n`) +
          `Sua memória é a pasta da atividade: releia o que está lá antes de agir.`,
        MODELO_ARQUITETA,
        { tipo, texto: resposta.texto, aprovado: resposta.aprovado }
      )
      return
    }

    await this.sshComEntrada(
      projeto.host,
      `mkdir -p ${SESSOES_REMOTA} && cat > ${c.resposta}`,
      `${JSON.stringify(resposta)}\n`
    )
    this.opts.log.write('arquiteta-respondida', {
      apelido: projeto.apelido,
      aprovado: resposta.aprovado
    })
  }

  /**
   * A pergunta que ficou esperando (§C): se a Mikoshi estava fechada quando a
   * arquiteta perguntou, o evento passou no arquivo de log e ninguém viu — o
   * que sobra é este arquivo, e é por ele que o Jean descobre que alguém o
   * espera.
   */
  async perguntaPendente(projeto: Projeto): Promise<PerguntaDaArquiteta | null> {
    if (projeto.host === 'local') return null
    const c = caminhosSessao(chaveSessao(projeto.apelido, 'arquiteta'))
    // G.15 (a): sobre a conexão persistente.
    const { stdout } = await this.opts.servicoSsh
      .executar(projeto.host, `cat ${c.pergunta} 2>/dev/null || true`, { timeoutMs: SSH_TIMEOUT_MS })
      .catch(() => ({ stdout: '' }))
    try {
      const p = JSON.parse(stdout)
      return p && typeof p.texto === 'string' ? (p as PerguntaDaArquiteta) : null
    } catch {
      return null
    }
  }

  /**
   * O aviso que ficou esperando (item 2), ao lado da `perguntaPendente` e pelo
   * mesmo motivo dela.
   *
   * A pergunta já sobrevivia ao app fechado; a CONCLUSÃO não. A pasta migrava
   * para `~/backlog/`, o vigia deixava de olhar e a atividade fechava com a
   * branch commitada esperando alguém reparar. Agora a conclusão grava um
   * arquivo igualzinho ao da pergunta, e este é o despachante que o drena.
   */
  async avisoPendente(projeto: Projeto): Promise<AvisoDaArquiteta | null> {
    if (projeto.host === 'local') return null
    const c = caminhosSessao(chaveSessao(projeto.apelido, 'arquiteta'))
    // G.15 (a): sobre a conexão persistente.
    const { stdout } = await this.opts.servicoSsh
      .executar(projeto.host, `cat ${c.aviso} 2>/dev/null || true`, { timeoutMs: SSH_TIMEOUT_MS })
      .catch(() => ({ stdout: '' }))
    try {
      const a = JSON.parse(stdout)
      return a && typeof a.texto === 'string' ? (a as AvisoDaArquiteta) : null
    } catch {
      return null
    }
  }

  /**
   * Entrega um aviso ao Jean e SÓ ENTÃO apaga o arquivo — a metade do
   * *transactional outbox* que faz a entrega ser confirmada em vez de
   * esperançosa (docs/SOLUCOES-PONTOS-FRACOS.md §2). Se o app morrer no meio,
   * o arquivo continua lá e a entrega acontece na próxima abertura.
   *
   * O `id` guardado é o que impede o outro extremo: o `tail` relê o JSONL
   * desde a primeira linha ao reconectar, então o evento `aviso` de uma
   * conclusão já entregue reaparece — e o Jean seria avisado duas vezes da
   * mesma coisa. Em memória basta: entre duas execuções do app quem manda é o
   * arquivo, que a esta altura já não existe.
   */
  private async entregarAviso(projeto: Projeto, aviso: AvisoDaArquiteta): Promise<void> {
    if (aviso.id) {
      if (this.avisosEntregues.has(aviso.id)) return
      this.avisosEntregues.add(aviso.id)
    }
    const rotulo =
      aviso.tipo === 'concluida'
        ? '✅'
        : aviso.tipo === 'cancelada'
          ? '⊘'
          : aviso.tipo === 'conflito'
            ? '⚔ conflito no merge —'
            : '⚠ sem progresso —'
    this.registrarNoEspelho(projeto.apelido, {
      tipo: 'texto',
      em: quando(aviso),
      texto: `${rotulo} ${aviso.texto.slice(0, 4000)}`
    })
    this.opts.log.write('arquiteta-avisou', {
      apelido: projeto.apelido,
      tipo: aviso.tipo,
      id: aviso.id,
      // G.16 §5, salto 13: `slug`/`em` a mais para o validador achar a
      // conclusão/cancelamento sem precisar casar pelo texto — o custo fica
      // no `trabalho-turno-fim` mais próximo (mesmo apelido), que já loga
      // `custoUsd`; a atividade não termina o processo no mesmo instante do
      // aviso, então não há um `custoUsd` pronto para carregar aqui.
      slug: aviso.atividade?.slug,
      em: aviso.em ?? null
    })
    // G.13 §6: antes de avisar o Jean, atualiza o mapa por projeto com o que
    // a VPS diz agora — mesmo motivo do gatilho em `aoPerguntar` (o gate do
    // plano) e mesma régua: dispara e não espera, o aviso não pode esperar
    // uma ida SSH para ser entregue.
    void this.sincronizarAtividadesVivas(projeto.apelido)
    this.opts.aoAvisar?.(projeto.apelido, aviso)
    const c = caminhosSessao(chaveSessao(projeto.apelido, 'arquiteta'))
    // G.15 (a): sobre a conexão persistente.
    await this.opts.servicoSsh
      .executar(projeto.host, `rm -f ${c.aviso}`, { timeoutMs: SSH_TIMEOUT_MS })
      .catch(() => undefined)
  }

  /**
   * O OUTBOX DOS VIGIAS (docs/G9-CABINE.md §4 9.4 — Fase 5 do G.9): um
   * `tail -F` de UM arquivo só, `ponte/vigias/rodar.mjs` no lado da VPS,
   * compartilhado por TODOS os vigias — ao contrário do resto deste arquivo,
   * que segue sessão POR PROJETO (`chaveSessao`, `caminhosSessao`). Os vigias
   * não têm projeto: eles rodam no cron da VPS o dia inteiro, então o canal
   * de entrega também precisa existir fora do conceito de projeto.
   *
   * Reusa a MESMA forma de reconexão de `seguirArquivo`/`reconectar` acima —
   * reabre com espera fixa e desiste depois de `RECONEXAO_MAX`, sem nunca
   * derrubar o app por causa disto — mas não é a mesma função: não há
   * `chave`/`tmux` para verificar "a sessão ainda existe" (o outbox não
   * termina nunca, ele só cresce), e a posição de leitura é o próprio cursor
   * do outbox (`VIGIAS_ENTREGUES_REMOTO`), não uma pergunta ou uma sessão.
   *
   * O cursor mora NA VPS (e não em memória, nem num arquivo do lado do
   * Windows) pelo mesmo motivo do `.jsonl.visto`: se o Jean fechar o app por
   * duas horas, os avisos escritos nesse intervalo não podem nem reaparecer
   * do zero a cada reabertura (reentrega infinita) nem sumir (outbox que
   * finge que entregou sem ninguém ter visto) — o número de linhas já lidas
   * é a única verdade que precisa sobreviver ao app fechado, e ela sobrevive
   * onde o outbox mesmo está.
   */
  private async seguirVigias(): Promise<void> {
    if (this.tailVigiasIniciado) return
    this.tailVigiasIniciado = true

    // G.15 (a): sobre a conexão persistente.
    const { stdout } = await this.opts.servicoSsh
      .executar(HOST_VIGIAS, `cat ${VIGIAS_ENTREGUES_REMOTO} 2>/dev/null || echo 0`, { timeoutMs: SSH_TIMEOUT_MS })
      .catch(() => ({ stdout: '0' }))
    let linhas = Number(String(stdout).trim()) || 0
    let reaberturas = 0

    const marcarEntregue = (n: number): void => {
      // Perder esta marca (VPS caiu no meio, SSH falhou) só reentrega no
      // próximo boot — pior caso é um aviso repetido, nunca um silenciado.
      // G.15 (a): sobre a conexão persistente.
      void this.opts.servicoSsh
        .executar(HOST_VIGIAS, `echo ${n} > ${VIGIAS_ENTREGUES_REMOTO}`, { timeoutMs: SSH_TIMEOUT_MS })
        .catch(() => undefined)
    }

    const abrir = (): void => {
      const proc = spawn(
        'ssh',
        [
          '-o',
          'BatchMode=yes',
          '-o',
          'ServerAliveInterval=30',
          HOST_VIGIAS,
          // `mkdir -p`/`touch`: o outbox só existe depois do primeiro tique do
          // cron — sem isto, o primeiro `tail -F` antes do vigia rodar uma vez
          // falharia com "arquivo não encontrado" e cairia direto na reconexão.
          `mkdir -p $(dirname ${VIGIAS_AVISOS_REMOTO}) && touch ${VIGIAS_AVISOS_REMOTO} && tail -n +${linhas + 1} -F ${VIGIAS_AVISOS_REMOTO}`
        ],
        { windowsHide: true }
      )
      proc.stderr?.on('data', (d: Buffer) => this.logarStderr('vigias', d))
      createInterface({ input: proc.stdout! }).on('line', (linha) => {
        linhas++
        try {
          this.entregarAvisoDeVigia(JSON.parse(linha))
        } catch {
          // linha corrompida (escrita no meio de um append): conta como lida
          // e segue — travar o outbox inteiro numa linha ruim é pior do que
          // perder aquele um aviso.
        }
        marcarEntregue(linhas)
      })

      let jaTratouQueda = false
      const queda = (motivo: string): void => {
        if (jaTratouQueda) return
        jaTratouQueda = true
        if (++reaberturas > RECONEXAO_MAX) {
          this.opts.log.write('vigias-tail-desistiu', { motivo, reaberturas })
          return
        }
        const esperaMs = backoffReconexao(reaberturas)
        this.opts.log.write('vigias-tail-reconectando', { motivo, tentativa: reaberturas, esperaMs })
        setTimeout(abrir, esperaMs)
      }
      proc.on('error', (err) => queda(String(err)))
      proc.on('exit', (code) => queda(`o tail dos vigias encerrou (código ${code})`))
    }
    abrir()
  }

  /** O rótulo de cada urgência da triagem dos vigias — ver o comentário de `AvisoDaArquiteta` acima. */
  private static readonly ROTULO_VIGIA: Record<string, string> = {
    agora: '🔔',
    pausa: '🕰',
    suspeita: '🛡'
  }

  /**
   * Entrega UM aviso do outbox dos vigias — irmã de `entregarAviso`, mas sem
   * ssh nenhum no fim: não há arquivo por item para apagar (o outbox é
   * append-only), quem confirma a entrega é o cursor que `seguirVigias`
   * já avança linha a linha.
   *
   * `apelido: 'vigias'` é uma chave de espelho sintética — não existe projeto
   * nenhum chamado assim, é só o balde onde este canal aparece no painel
   * (`Espelho.tsx` não sabe, e não precisa saber, a diferença).
   */
  private entregarAvisoDeVigia(v: {
    id?: string
    tipo?: string
    canal?: string
    de?: string
    titulo?: string
    resumo?: string
    em?: string
  }): void {
    if (!v || typeof v.resumo !== 'string') return
    if (v.id) {
      if (this.avisosEntregues.has(v.id)) return
      this.avisosEntregues.add(v.id)
    }
    const rotulo = TrabalhoService.ROTULO_VIGIA[v.tipo ?? ''] ?? '•'
    const cabecalho = [v.canal, v.de, v.titulo].filter(Boolean).join(' · ')
    const texto = `${rotulo} ${cabecalho ? `${cabecalho}: ` : ''}${v.resumo}`.slice(0, 4000)
    const aviso: AvisoDaArquiteta = {
      id: v.id ?? `vig-${Date.now()}`,
      tipo: v.tipo === 'agora' ? 'vigia-agora' : v.tipo === 'suspeita' ? 'vigia-suspeita' : 'vigia-pausa',
      texto,
      em: v.em
    }
    this.registrarNoEspelho('vigias', { tipo: 'texto', em: quando(aviso), texto })
    this.opts.log.write('vigia-avisou', { tipo: v.tipo, canal: v.canal, id: v.id })
    // Mesmo canal de entrega da arquiteta (voz respeitando modo discreto,
    // represado se ocioso) — ver o comentário de `AvisoDaArquiteta`: o ganho
    // desta etapa é reusar, não reimplementar essa política.
    this.opts.aoAvisar?.('vigias', aviso)
  }

  /**
   * O RECADO (item 4): o Jean fala com uma atividade EM CURSO sem cortá-la.
   *
   * Até aqui existiam dois canais e nenhum servia: responder só vale enquanto
   * há pergunta pendente, e interromper mata o turno. Ver pelo pulso que o
   * plano cresceu de 3 para 7 fases e discordar dava uma opção só — matar a
   * sessão.
   *
   * O arquivo é lido no limite de ferramenta lá na VPS e anexado ao resultado
   * da próxima ferramenta que ela chamar (*steering*, não interrupção — ver
   * `entregar` em arquiteta.ts). Aqui é só escrever e contar a história no
   * espelho: sem isso, o Jean escreve e não fica registro nenhum de que
   * escreveu.
   */
  async recado(apelido: string, texto: string): Promise<boolean> {
    const corpo = texto.trim()
    if (!corpo) return false
    const projeto = this.opts.projetos.obter(apelido)
    // Recado é sentinela em arquivo na VPS; o caminho local não tem sessão
    // destacada para receber um.
    if (!projeto || projeto.host === 'local') return false
    const c = caminhosSessao(chaveSessao(apelido, 'arquiteta'))
    try {
      await this.sshComEntrada(
        projeto.host,
        `mkdir -p ${SESSOES_REMOTA} && cat > ${c.recado}`,
        `${JSON.stringify({ texto: corpo, em: new Date().toISOString() })}\n`
      )
    } catch (err) {
      this.opts.log.write('arquiteta-recado-erro', { apelido, erro: String(err).slice(0, 300) })
      return false
    }
    this.opts.log.write('arquiteta-recado', { apelido, tamanho: corpo.length })
    this.registrarNoEspelho(apelido, {
      tipo: 'texto',
      em: Date.now(),
      texto: `📩 recado do Jean para a arquiteta (chega na próxima ferramenta):\n\n${corpo.slice(0, 4000)}`
    })
    return true
  }

  /**
   * O caminho LOCAL, inalterado pela 8.4 de propósito.
   *
   * A sessão nasce e morre com o app, conversando por stdio — que é o certo
   * quando o projeto está no Windows do Jean: não há tmux, não há SSH para
   * cair, e o cartão de confirmação (o `permissao-pedido` que volta por este
   * mesmo cano) continua sendo o comportamento desejado ali (§5.4).
   */
  private executarInline(
    projeto: Projeto,
    abertura: string,
    modelo: string
  ): Promise<{ resultado: string; custoUsd: number }> {
    const sessaoAnterior = projeto.sessaoId ?? ''
    const scriptLocal = join(this.opts.raizProjeto, 'ponte', 'ponte-trabalho.mjs')
    const proc = spawn('node', [scriptLocal, modelo, sessaoAnterior], {
      cwd: projeto.pasta,
      windowsHide: true
    })

    this.ativos.set(projeto.apelido, proc)
    this.anunciarInicio(projeto, modelo, sessaoAnterior ? 'retomando' : 'novo')
    proc.stdin?.write(abertura)

    return new Promise<{ resultado: string; custoUsd: number }>((resolvePromise, rejectPromise) => {
      let finalizado = false
      const finalizarUmaVez = (fn: () => void): void => {
        if (finalizado) return
        finalizado = true
        this.ativos.delete(projeto.apelido)
        fn()
      }

      proc.stderr?.on('data', (d: Buffer) => this.logarStderr(projeto.apelido, d))

      createInterface({ input: proc.stdout! }).on('line', (linha) => {
        void this.tratarLinha(projeto, 'executor', linha, proc, {
          concluir: (resultado, custoUsd) =>
            finalizarUmaVez(() => resolvePromise({ resultado, custoUsd })),
          abortar: (motivo) => finalizarUmaVez(() => rejectPromise(new Error(motivo)))
        })
      })

      proc.on('error', (err) => finalizarUmaVez(() => rejectPromise(err)))
      // 15/11 (avaliação de 14/11): `exit` pode chegar antes de o stdout ser lido (o filho escreve o turno-fim e sai); `close` vem
      // depois da leitura. O teto de 5 s evita prender a promessa se um neto segurar o pipe. Mesmo padrão de arquiteta.ts.
      const encerrou = (code: number | null): void => {
        this.opts.log.write('trabalho-encerrado', { apelido: projeto.apelido, code })
        finalizarUmaVez(() =>
          rejectPromise(new Error(`a ponte encerrou sem responder (código ${code})`))
        )
      }
      proc.on('exit', (code) => {
        const teto = setTimeout(() => encerrou(code), 5_000)
        teto.unref?.()
        proc.once('close', () => clearTimeout(teto))
      })
      proc.on('close', (code) => encerrou(code))
    })
  }

  /**
   * O caminho REMOTO da 8.4: a sessão se destaca do app.
   *
   * Antes, o comando era `ssh host "cd <pasta> && node ponte-trabalho.mjs"` e
   * o processo remoto era FILHO daquele SSH — o app do Jean fechar (ou o
   * notebook dormir) matava o trabalho no meio. Agora são três peças
   * independentes:
   *
   *  1. **tmux** segura o processo na VPS, com nome previsível (`mikoshi-<apelido>`).
   *     Escolhido em vez de `nohup` por ser inspecionável: `tmux ls` mostra o
   *     que está rodando, e dá para `attach` e olhar com os próprios olhos —
   *     `nohup` só deixa um PID solto.
   *  2. o fluxo de eventos vira **arquivo** (`sessoes/<apelido>.jsonl`), que é
   *     o que sobrevive à queda da conexão e o que permite reconstruir o
   *     espelho depois. De quebra conserta a limitação do espelho ser um
   *     buffer em memória que morria no reinício (§6).
   *  3. a Mikoshi vira leitora: `ssh host "tail -F"`. Matar esse SSH não
   *     encosta na sessão — é o teste da etapa.
   *
   * O pedido não cabe em linha de comando (o mesmo motivo do stdin, acima), e
   * um processo sob tmux não tem stdin nosso: então ele é gravado ANTES num
   * arquivo (`<apelido>.pedido.json`) por um `ssh ... cat > arquivo`, e o
   * rodar-sessao.sh redireciona esse arquivo para a ponte.
   */
  private async executarDestacado(
    projeto: Projeto,
    opts: {
      abertura: string
      modelo: string
      canal: Canal
      /** Qual script o tmux executa — `rodar-sessao.sh` ou `rodar-arquiteta.sh`. */
      script: string
      /** Argumentos POSICIONAIS do script. Nunca comando inline: ver §6.2. */
      argumentos: string[]
      /**
       * `false` devolve assim que a sessão sobe, sem aguardar o fim dela.
       *
       * É o que a arquiteta precisa: ela para para perguntar, então esperar o
       * fim é esperar para sempre. O executor de uma fase continua esperando —
       * ali o fim existe e a arquiteta precisa dele para julgar.
       */
      esperar?: boolean
    }
  ): Promise<{ resultado: string; custoUsd: number }> {
    const chave = chaveSessao(projeto.apelido, opts.canal)
    const c = caminhosSessao(chave)
    const tmux = nomeTmux(chave)
    const args = opts.argumentos.map((a) => `'${escaparAspaSimples(a)}'`).join(' ')

    // Uma ida ao servidor só: recusa se já houver sessão daquela chave viva
    // (inclusive de outra execução do app — é o preço de a sessão sobreviver a
    // nós), grava o pedido, zera o arquivo de eventos e sobe o tmux.
    const prep = [
      `mkdir -p ${SESSOES_REMOTA}`,
      `if tmux has-session -t '${tmux}' 2>/dev/null; then echo OCUPADO; exit 0; fi`,
      `cat > ${c.pedido}`,
      // O `.recado.json` entra aqui com a resposta velha, pelo mesmo motivo:
      // um recado escrito para a sessão anterior ("pare com essa abordagem")
      // chegaria à sessão nova como se fosse sobre o que ela faz agora. O
      // `.aviso.json` NÃO entra — ele é o outbox, e some só depois de entregue.
      `rm -f ${c.interromper} ${c.visto} ${c.pergunta} ${c.resposta} ${c.recado}`,
      `: > ${c.jsonl}`,
      `tmux new-session -d -s '${tmux}' "${PONTE_REMOTA}/${opts.script} ${args}"`,
      `echo OK`
    ].join('\n')

    const saida = await this.sshComEntrada(projeto.host, prep, opts.abertura)
    if (saida.includes('OCUPADO')) {
      throw new Error(
        `já existe uma sessão tmux "${tmux}" viva na VPS para o "${projeto.apelido}" — interrompa antes (ou peça para eu reconectar)`
      )
    }
    if (!saida.includes('OK')) {
      throw new Error(`não consegui subir a sessão destacada no "${projeto.apelido}": ${saida}`)
    }

    this.anunciarInicio(projeto, opts.modelo, opts.canal)
    this.opts.log.write('trabalho-destacado', {
      apelido: projeto.apelido,
      canal: opts.canal,
      tmux,
      arquivo: c.jsonl
    })

    const seguir = this.seguirArquivo(projeto, {
      chave,
      canal: opts.canal,
      desdeLinha: 0,
      acompanhar: true
    })

    // Quem entrega não espera (achado no aceite da 8.4b, 2026-08-31): a
    // arquiteta PARA para perguntar, então a sessão dela não termina enquanto
    // não houver resposta. Se `entregar_a_arquiteta` aguardasse o fim, o turno
    // local ficaria preso dentro da própria ferramenta — e aí a pergunta não
    // teria como ser mostrada nem respondida, porque mostrar exige o agente
    // rodar. Espera circular: o agente espera a arquiteta, a arquiteta espera
    // o Jean, e a resposta do Jean precisa do agente. O app inteiro travava.
    //
    // Contradizia o desenho da 8.4, aliás: a sessão é DESTACADA, então o lado
    // local não tem por que bloquear nela. O acompanhamento segue vivo em
    // segundo plano alimentando o espelho.
    if (opts.esperar === false) {
      void seguir.catch((err) =>
        this.opts.log.write('trabalho-destacado-erro', {
          apelido: projeto.apelido,
          canal: opts.canal,
          erro: String(err)
        })
      )
      return { resultado: '', custoUsd: 0 }
    }
    return seguir
  }

  /** Log e item de espelho de abertura — comum a todos os caminhos. */
  private anunciarInicio(
    projeto: Projeto,
    modelo: string,
    quem: Canal | 'retomando' | 'novo'
  ): void {
    this.opts.log.write('trabalho-iniciado', {
      apelido: projeto.apelido,
      host: projeto.host,
      modelo,
      quem
    })
    const rotulo =
      quem === 'arquiteta'
        ? 'a arquiteta assumiu na VPS'
        : quem === 'arquiteta-consulta'
          ? 'a arquiteta está respondendo uma consulta'
          : quem === 'retomando'
            ? 'iniciando, retomando'
            : 'iniciando'
    this.registrarNoEspelho(projeto.apelido, {
      tipo: 'inicio',
      em: Date.now(),
      texto: `${rotulo} (${modelo})…`
    })
  }

  private logarStderr(apelido: string, d: Buffer): void {
    const texto = d.toString().trim()
    if (texto) this.opts.log.write('trabalho-stderr', { apelido, texto: texto.slice(0, 1000) })
  }

  /**
   * `ssh host <script>` com o stdin alimentado por nós — o jeito de mandar
   * KBs sem tocar na linha de comando.
   *
   * G.15 (a), docs/G15-VELOCIDADE-DA-COMUNICACAO.md §6: sobre a conexão
   * persistente (`this.opts.servicoSsh`) em vez de um `ssh.exe` novo por
   * chamada — é o ponto central migrado (`responderArquiteta`,
   * `executarDestacado`/`entregarAArquiteta` e `recado` chamam este método,
   * então os três ganham de uma vez só). `SCP_TIMEOUT_MS` como teto — o
   * `spawn` de antes não tinha teto nenhum, e o pedido que passa por aqui
   * pode carregar dezenas de KB (`pedidoBase64`); 30s é folga generosa sobre
   * o que uma escrita de stdin sobre conexão já viva leva de verdade.
   */
  private async sshComEntrada(host: string, script: string, entrada: string): Promise<string> {
    const { stdout, stderr, codigo } = await this.opts.servicoSsh.executar(host, script, {
      entrada,
      timeoutMs: SCP_TIMEOUT_MS
    })
    if (codigo !== 0) {
      throw new Error(`ssh saiu com ${codigo}: ${(stderr || stdout).slice(0, 500)}`)
    }
    return stdout
  }

  /**
   * Acompanha o arquivo de eventos de uma sessão destacada.
   *
   * `desdeLinha` é o que impede item duplicado: ao reabrir um `tail` que caiu,
   * a contagem de linhas já consumidas vira o `-n +N` do próximo — a Mikoshi
   * retoma exatamente onde parou em vez de reprocessar o começo. Reconectar
   * depois de reabrir o app começa em 0 de propósito: ali o espelho está
   * vazio, e o arquivo inteiro É a reconstrução.
   */
  private seguirArquivo(
    projeto: Projeto,
    opts: {
      chave: string
      canal: Canal
      desdeLinha: number
      acompanhar: boolean
      /**
       * Quantas linhas do arquivo já existiam quando este acompanhamento
       * começou — tudo até aí é HISTÓRIA, não notícia. Ver `tratarLinha`.
       */
      historicoAte?: number
    }
  ): Promise<{ resultado: string; custoUsd: number }> {
    const apelido = projeto.apelido
    const chave = opts.chave
    const c = caminhosSessao(chave)

    return new Promise<{ resultado: string; custoUsd: number }>((resolvePromise, rejectPromise) => {
      let linhas = opts.desdeLinha
      let reaberturas = 0
      let finalizado = false
      let procAtual: ChildProcess | null = null

      const finalizarUmaVez = (fn: () => void): void => {
        if (finalizado) return
        finalizado = true
        this.ativos.delete(chave)
        procAtual?.kill()
        fn()
      }

      const abrirTail = (): void => {
        // `-F` (e não `-f`): segue pelo NOME, então um arquivo recriado ou
        // ainda inexistente não derruba o acompanhamento.
        const seguidor = opts.acompanhar ? '-F' : ''
        const proc = spawn(
          'ssh',
          [
            '-o',
            'BatchMode=yes',
            '-o',
            'ServerAliveInterval=30',
            projeto.host,
            `tail -n +${linhas + 1} ${seguidor} ${c.jsonl}`
          ],
          { windowsHide: true }
        )
        procAtual = proc
        this.ativos.set(chave, proc)

        let jaTratouQueda = false
        const queda = (motivo: string): void => {
          if (jaTratouQueda || finalizado) return
          jaTratouQueda = true
          void reabrirOuDesistir(motivo)
        }

        proc.stderr?.on('data', (d: Buffer) => this.logarStderr(apelido, d))
        createInterface({ input: proc.stdout! }).on('line', (linha) => {
          linhas++
          const historico = linhas <= (opts.historicoAte ?? 0)
          void this.tratarLinha(projeto, opts.canal, linha, proc, {
            historico,
            concluir: (resultado, custoUsd) =>
              finalizarUmaVez(() => resolvePromise({ resultado, custoUsd })),
            abortar: (motivo) => finalizarUmaVez(() => rejectPromise(new Error(motivo)))
          })
        })
        proc.on('error', (err) => queda(String(err)))
        proc.on('exit', (code) => queda(`o tail encerrou (código ${code})`))
      }

      const reabrirOuDesistir = async (motivo: string): Promise<void> => {
        // A pergunta que importa: a SESSÃO morreu, ou só a nossa janela? Se o
        // tmux continua de pé, o trabalho continua — reabrimos o tail de onde
        // paramos e ninguém percebe. É este ramo que faz o app poder cair.
        const viva = await this.sessaoViva(projeto, chave).catch(() => false)
        if (finalizado) return
        if (!viva) {
          this.opts.log.write('trabalho-encerrado', { apelido, motivo })
          finalizarUmaVez(() =>
            rejectPromise(
              new Error(`a sessão destacada no "${apelido}" terminou sem responder (${motivo})`)
            )
          )
          return
        }
        if (++reaberturas > RECONEXAO_MAX) {
          finalizarUmaVez(() =>
            rejectPromise(
              new Error(
                `perdi contato com a sessão do "${apelido}" ${RECONEXAO_MAX} vezes seguidas — ela CONTINUA rodando na VPS (tmux ${nomeTmux(chave)}); reconecte quando a rede voltar`
              )
            )
          )
          return
        }
        const esperaMs = backoffReconexao(reaberturas)
        this.opts.log.write('trabalho-reconectando', { apelido, tentativa: reaberturas, motivo, esperaMs })
        setTimeout(() => {
          if (!finalizado) abrirTail()
        }, esperaMs)
      }

      abrirTail()
    })
  }

  /** A sessão tmux daquela chave ainda existe na máquina do projeto? G.15 (a): sobre a conexão persistente. */
  private async sessaoViva(projeto: Projeto, chave: string): Promise<boolean> {
    if (projeto.host === 'local') return false
    const { stdout } = await this.opts.servicoSsh.executar(
      projeto.host,
      `tmux has-session -t '${nomeTmux(chave)}' 2>/dev/null && echo VIVA || echo MORTA`,
      { timeoutMs: SSH_TIMEOUT_MS }
    )
    return stdout.trim() === 'VIVA'
  }

  /**
   * Reconecta a uma sessão que o app não iniciou nesta execução — o "fechei o
   * notebook e voltei" da §6.
   *
   * Dois desfechos possíveis, e os dois importam:
   * - **viva**: relê o arquivo desde o começo (o espelho está vazio, então
   *   reler é reconstruir, não duplicar) e volta a acompanhar até o fim;
   * - **terminada enquanto estávamos fora**: lê o arquivo até o fim sem
   *   `-F`, registra o desfecho e marca o arquivo como visto — senão todo
   *   reinício do app ressuscitaria o mesmo trabalho velho no painel.
   */
  async reconectar(
    projeto: Projeto,
    canal: Canal = 'executor'
  ): Promise<'viva' | 'terminada' | 'nada'> {
    const chave = chaveSessao(projeto.apelido, canal)
    if (projeto.host === 'local' || this.ativos.has(chave)) return 'nada'
    const c = caminhosSessao(chave)
    // O `wc -l` vem no MESMO comando remoto, e não numa segunda ida: entre
    // duas conexões a sessão pode escrever mais linhas, e aí a fronteira entre
    // história e notícia cairia no lugar errado — que é justamente o defeito
    // que ela existe para consertar.
    const script = `if tmux has-session -t '${nomeTmux(chave)}' 2>/dev/null; then echo VIVA; elif [ -s ${c.jsonl} ] && [ ! -f ${c.visto} ]; then echo TERMINADA; else echo NADA; fi; wc -l < ${c.jsonl} 2>/dev/null || echo 0`

    // G.15 (a): sobre a conexão persistente.
    const { stdout } = await this.opts.servicoSsh
      .executar(projeto.host, script, { timeoutMs: SSH_TIMEOUT_MS })
      .catch(() => ({ stdout: 'NADA\n0', stderr: '', codigo: null }))
    const [estado = 'NADA', contagem = '0'] = stdout.trim().split('\n')
    // Tudo que já estava escrito quando olhamos é história. O que chegar
    // depois, pelo `tail -F`, é notícia — e só notícia cobra atenção.
    const historicoAte = Number(String(contagem).trim()) || 0
    if (estado !== 'VIVA' && estado !== 'TERMINADA') return 'nada'

    // O arquivo é a verdade; o que estiver no espelho é um pedaço dele.
    // Zerar antes de reler é o que garante "reconstrói sem duplicar item".
    this.espelhos.delete(projeto.apelido)
    this.opts.log.write('trabalho-reconectado', { apelido: projeto.apelido, canal, estado })
    this.registrarNoEspelho(projeto.apelido, {
      tipo: 'inicio',
      em: Date.now(),
      texto:
        estado === 'VIVA'
          ? canal === 'arquiteta'
            ? 'reconectando à arquiteta, que continuou conduzindo a atividade na VPS…'
            : 'reconectando à sessão que continuou rodando na VPS…'
          : 'relendo o que aconteceu enquanto o app estava fechado…'
    })

    const acompanhar = estado === 'VIVA'
    this.seguirArquivo(projeto, { chave, canal, desdeLinha: 0, acompanhar, historicoAte })
      .then(({ custoUsd }) =>
        this.opts.log.write('trabalho-reconectado-fim', { apelido: projeto.apelido, custoUsd })
      )
      .catch((err) =>
        this.opts.log.write('trabalho-reconectado-fim', {
          apelido: projeto.apelido,
          erro: String(err).slice(0, 300)
        })
      )
      .finally(() => {
        // G.15 (a): sobre a conexão persistente.
        void this.opts.servicoSsh
          .executar(projeto.host, `touch ${c.visto}`, { timeoutMs: SSH_TIMEOUT_MS })
          .catch(() => {})
      })

    return estado === 'VIVA' ? 'viva' : 'terminada'
  }

  /**
   * Varre os projetos remotos ao abrir o app e reata o que ficou rodando —
   * os DOIS canais (8.4b). A arquiteta primeiro, de propósito: é ela que pode
   * estar com uma pergunta parada esperando o Jean, e é o que ele mais precisa
   * ver ao reabrir o app.
   */
  async reconectarTudo(): Promise<void> {
    for (const projeto of this.opts.projetos.listar()) {
      if (projeto.host === 'local') continue
      for (const canal of ['arquiteta', 'executor'] as const) {
        try {
          await this.reconectar(projeto, canal)
        } catch (err) {
          this.opts.log.write('trabalho-reconectar-erro', {
            apelido: projeto.apelido,
            canal,
            erro: String(err).slice(0, 300)
          })
        }
      }
      // Uma pergunta feita com o app fechado só existe no arquivo: reler o
      // JSONL mostra o evento no espelho, mas quem tem que SABER é o Jean.
      try {
        const p = await this.perguntaPendente(projeto)
        if (p) {
          // No mapa também, e não só no aviso: é daqui que sai o texto da
          // pergunta quando o Jean responde, e sem isso a resposta a uma
          // pergunta feita com o app fechado chegaria sem contexto nenhum
          // (visível na 8.7a, ao relançar a sessão morta com a resposta).
          this.perguntas.set(projeto.apelido, p)
          // G.13 §9: emite com o que já tem (sem slug, se a sincronização
          // abaixo ainda não voltou) e de novo quando ela voltar — o slug
          // pode chegar depois da pergunta (ver o comentário de `emitirGates`).
          this.emitirGates()
          this.emitirPerguntas() // G.17 §A: mesmo gatilho, para o cartão de pergunta comum.
          // G.13 §6: o mesmo gatilho de `case 'pergunta'` abaixo — reabrir o
          // app achando uma pergunta parada É o caso do bug original (o
          // gate do plano sobrevivendo ao app fechado).
          void this.sincronizarAtividadesVivas(projeto.apelido).then(() => {
            this.emitirGates()
            this.emitirPerguntas()
          })
          // G.17 §A: idem ao `case 'pergunta'` — slug/titulo se já souber.
          const vivaReconectada = this.atividadesVivas.get(projeto.apelido)
          this.opts.aoPerguntar?.(projeto.apelido, {
            ...p,
            ...(vivaReconectada?.slug ? { slug: vivaReconectada.slug } : {}),
            ...(vivaReconectada?.titulo ? { titulo: vivaReconectada.titulo } : {})
          })
        }
      } catch {
        // sem acesso ao host agora: o `reconectar` seguinte tenta de novo
      }
      // E o desfecho, logo depois (item 2): uma atividade que CONCLUIU com o
      // app fechado deixa o mesmo tipo de arquivo que uma pergunta parada
      // deixa. A ordem importa pouco, mas a pergunta vem antes de propósito —
      // ela é a que ainda bloqueia trabalho.
      try {
        const a = await this.avisoPendente(projeto)
        if (a) await this.entregarAviso(projeto, a)
      } catch {
        // idem: o arquivo continua lá, e é o ponto do outbox — a próxima
        // abertura do app entrega.
      }
    }
  }

  private async tratarLinha(
    projeto: Projeto,
    canal: Canal,
    linha: string,
    proc: ChildProcess,
    fim: {
      concluir: (texto: string, custoUsd: number) => void
      abortar: (motivo: string) => void
      /**
       * ESTA LINHA JÁ EXISTIA quando o acompanhamento começou (2026-09-06).
       *
       * Ao reabrir o app, `reconectar` relê o JSONL inteiro desde a linha 0 —
       * de propósito, porque é assim que o espelho se reconstrói sem duplicar
       * item. O que ninguém tinha reparado é que os efeitos que PEDEM ATENÇÃO
       * pegavam carona: cada `pergunta` antiga voltava a chamar `aoPerguntar`,
       * que empurra uma mensagem para a Mikoshi e abre o chat.
       *
       * Medido em 2026-09-06, num arranque comum: **4 perguntas do laboratório
       * reentregues como se fossem novas**, de uma sessão de dois dias antes,
       * junto com 606 itens de espelho. O `.jsonl` tinha 580 KB e o `.visto`
       * estava zerado, então o `tail -n +1` releu tudo.
       *
       * A regra que sai disso: **o arquivo sentinela é a autoridade sobre o que
       * está pendente; o JSONL é história.** Uma pergunta que ainda espera
       * resposta existe como `.pergunta.json` e chega pelo `perguntaPendente`
       * do `reconectarTudo` — que é o caminho medido, e não o inferido. Na
       * releitura, a pergunta vira linha do espelho e nada mais.
       *
       * O que NÃO é suprimido: espelho, log, e o `turno-fim` que resolve a
       * leitura de uma sessão terminada. História continua sendo contada; ela
       * só para de cobrar.
       */
      historico?: boolean
    }
  ): Promise<void> {
    const resolverComResultado = fim.concluir
    let msg: LinhaPonte
    try {
      msg = JSON.parse(linha)
    } catch {
      return // linha de ruído (ex.: log do node): ignora
    }

    switch (msg.event) {
      case 'sessao':
        // O executor grava `sessaoId` (o `--resume` do modo trabalho avulso,
        // G.7 §2); a arquiteta grava `sessaoArquitetaId` — campo IRMÃO, não o
        // mesmo (G.13 §12): é ESTE que "assumir" usa para abrir o terminal
        // embutido já dentro da sessão dela. Os dois em `projeto.json`
        // (`ProjetosService`), e o da arquiteta também em memória
        // (`sessoesArquiteta`) — o caminho quente que `sessaoArquiteta()`
        // lê primeiro; o registro é só o que sobrevive a reabrir o app.
        // Na releitura de uma sessão viva a ponte reemite o MESMO `sessao`
        // — os dois lugares atualizam de novo, sem custo extra.
        if (canal === 'executor') {
          this.opts.projetos.atualizarSessao(projeto.apelido, msg.sessionId)
        } else if (canal === 'arquiteta') {
          this.sessoesArquiteta.set(projeto.apelido, msg.sessionId)
          this.opts.projetos.atualizarSessaoArquiteta(projeto.apelido, msg.sessionId)
          this.opts.log.write('arquiteta-sessao', { apelido: projeto.apelido, id: msg.sessionId })
        }
        // G.20 §4: 'arquiteta-consulta' não grava nada aqui — cada consulta
        // é uma sessão EFÊMERA, sem `--resume` (nasce e morre num turno só,
        // ver `consultarArquiteta`), e gravar o `sessionId` dela por cima do
        // `sessoesArquiteta`/`atualizarSessaoArquiteta` de verdade quebraria
        // o "assumir" (G.13 §12): o terminal embutido abriria dentro da
        // sessão da CONSULTA, não da atividade que o Jean quer assumir.
        break

      case 'pulso': {
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'texto',
          em: quando(msg),
          texto: linhaDoPulso(msg)
        })
        break
      }
      case 'texto':
        // Cap generoso (não os 500 chars da antiga nota de chat) — aqui é
        // painel dedicado, não uma linha entre lembretes e mensagens do sistema.
        //
        // G.24 §3.E: `classe` é só REPASSADA — o espelho (e, por tabela, a
        // LINHA DO TEMPO/"ver tudo", que lê o MESMO buffer) continua
        // recebendo os quatro tipos sempre, narração inclusa; é
        // `FluxoBruto.tsx` (o que renderiza este buffer), pela preferência
        // `arquitetaNoChat`, quem decide o que aparece como "chat" — nunca
        // este método. `msg.tipo` só existe quando `canal === 'arquiteta'`
        // (o executor nunca classifica).
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'texto',
          em: quando(msg),
          texto: msg.texto.trim().slice(0, 4000),
          ...(msg.tipo ? { classe: msg.tipo } : {})
        })
        break

      case 'ferramenta-inicio': {
        // G.16 §5, salto 12 / G.17 §H: `revisar_mudanca` roda por FASE
        // (`tipo: 'fase'`) e no FINAL que antecede a conclusão — as duas
        // chamadas viram log, com o `tipo` do input junto. Antes só o final
        // era logado, e o validador não tinha como distinguir "não rodou
        // review nenhum" de "rodou só o de fase" — agora ele decide olhando
        // o campo, em vez de a INSTRUMENTAÇÃO decidir por ele.
        //
        // G.17 §H — achado rodando o validador contra o log de 2026-09-11:
        // `msg.nome` chega como `mcp__arquiteta__revisar_mudanca` (o nome
        // COM o prefixo do servidor MCP, não o nome curto da ferramenta) —
        // `=== 'revisar_mudanca'` nunca batia, então `fluxo-review` NUNCA
        // foi escrito em produção, nem antes nem depois desta etapa, e o
        // item 9 do roteiro (§2.6) sempre deu ✗ mesmo com o review final
        // tendo rodado de verdade. Mesmo corte de `nomeCurtoDeFerramenta`
        // (conversas.ts) — duplicado aqui de propósito, mesma régua daquele
        // comentário: renderer e main são processos diferentes, e ali é
        // regex, não regra de negócio.
        const nomeCurto = msg.nome.replace(/^mcp__.*?__/, '')
        if (canal === 'arquiteta' && nomeCurto === 'revisar_mudanca') {
          this.opts.log.write('fluxo-review', {
            apelido: projeto.apelido,
            slug: this.atividadesVivas.get(projeto.apelido)?.slug,
            tipo: typeof msg.input?.tipo === 'string' ? msg.input.tipo : null,
            // G.17 §J.2: idem — a releitura do boot também passa por
            // `ferramenta-inicio`, e sem este campo o validador conta a
            // review de uma atividade antiga como se fosse de hoje.
            ...(fim.historico ? { historico: true } : {})
          })
        }
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'ferramenta',
          em: quando(msg),
          nome: msg.nome,
          input: msg.input
        })
        break
      }

      case 'ferramenta-fim':
        // Um estacionamento já virou item logo acima; este é o eco dele.
        if (this.ecoDeEstacionamento(projeto.apelido, msg.saida, msg.erro)) break
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'saida',
          em: quando(msg),
          texto: msg.saida,
          erro: msg.erro
        })
        break

      case 'permissao-pedido': {
        // SÓ o caminho local (host: 'local') chega aqui desde a 8.4 — na
        // sessão destacada o envelope roda na própria VPS e a decisão nunca
        // atravessa o túnel (chega como 'permissao-decidida', abaixo).
        //
        // O envelope (docs/G8-MIKOSHI-SERVIDOR.md §5) decide, não mais a
        // reversibilidade sozinha: nada aqui ESPERA por um clique. Fora do
        // chão ou no piso, a ferramenta é negada com o motivo e a sessão
        // encerra relatando — em vez de congelar até alguém responder
        // (§4.2, bug 5: `php -v` virou cartão no meio de uma fase).
        const decisao = decidir(msg.toolName, msg.input, { raiz: raizDoEnvelope(projeto) })
        const aprovado = decisao.acao !== 'estacionar'

        if (decisao.acao === 'liberar-com-copia') {
          const guardados = this.guardarReversivel(decisao.caminhos, msg.toolName)
          if (guardados > 0) {
            this.opts.emit({ kind: 'backup-feito', arquivos: decisao.caminhos })
          }
        } else if (decisao.acao === 'estacionar') {
          this.registrarEstacionamento(projeto.apelido, msg.toolName, decisao.motivo)
        }

        this.opts.log.write('trabalho-permissao', {
          apelido: projeto.apelido,
          toolName: msg.toolName,
          acao: decisao.acao,
          aprovado
        })
        proc.stdin?.write(
          `${JSON.stringify({
            cmd: 'permissao-resposta',
            id: msg.id,
            aprovado,
            motivo: decisao.acao === 'estacionar' ? decisao.motivo : undefined
          })}\n`
        )
        break
      }

      case 'permissao-decidida':
        // A decisão JÁ aconteceu, na VPS. Aqui só resta ser a janela (§0.2):
        // o log e o espelho continuam vendo tudo o que a sessão tentou, que é
        // como o Jean descobre um estacionamento sem estar presente.
        this.opts.log.write('trabalho-permissao', {
          apelido: projeto.apelido,
          toolName: msg.toolName,
          acao: msg.acao,
          aprovado: msg.acao !== 'estacionar',
          onde: 'vps'
        })
        if (msg.acao === 'estacionar') {
          this.registrarEstacionamento(projeto.apelido, msg.toolName, msg.motivo ?? '(sem motivo)')
        } else if (msg.acao === 'liberar-com-copia' && (msg.guardados ?? 0) > 0) {
          this.opts.emit({ kind: 'backup-feito', arquivos: msg.caminhos ?? [] })
        }
        break

      case 'fase-fim':
        // O turno do EXECUTOR acabou; a arquiteta segue. O espelho mostra o
        // desfecho da fase como mostra o de qualquer sessão, mas NADA aqui
        // resolve a promessa: quem encerra o acompanhamento é o `turno-fim` da
        // própria arquiteta, lá no fim da atividade.
        this.opts.log.write('trabalho-fase-fim', {
          apelido: projeto.apelido,
          custoUsd: msg.custoUsd,
          subtype: msg.subtype
        })
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'fim',
          em: quando(msg),
          resultado: msg.resultado || '(sem resumo)',
          custoUsd: msg.custoUsd
        })
        break

      case 'atividade': {
        // G.13 §11: a diferença contra o ÚLTIMO resumo visto DESTE projeto —
        // não `fim.historico`-gated, de propósito: reler o JSONL do começo é
        // exatamente como `eventosLinhaDoTempo` se reconstrói sem duplicar
        // (a chave de `mesclar` é estável, ver linhaDoTempo.ts).
        let antesLinhaDoTempo = this.ultimoResumoLinhaDoTempo.get(projeto.apelido) ?? null
        // G.17 §J.1 (docs/G17-DECISOES-NA-CONVERSA.md §J.1): a linha do tempo
        // é DA ATIVIDADE, não do projeto — ao trocar de atividade (slug
        // diferente do último resumo visto), zera os quatro mapas por
        // apelido ANTES de calcular a diferença, e usa `antes = null` na
        // conta (produz o "atividade registrada" da nova, como se fosse o
        // primeiro resumo visto — que, para a linha do tempo, é).
        if (mudouDeAtividade(antesLinhaDoTempo, msg.resumo)) {
          this.eventosLinhaDoTempo.delete(projeto.apelido)
          this.ultimoResumoLinhaDoTempo.delete(projeto.apelido)
          this.historicoLinhaDoTempo.delete(projeto.apelido)
          this.ultimaLeituraHistoricoLinhaDoTempo.delete(projeto.apelido)
          antesLinhaDoTempo = null
        }
        const novosEventos = diferencaDeResumos(antesLinhaDoTempo, msg.resumo, quando(msg))
        this.ultimoResumoLinhaDoTempo.set(projeto.apelido, msg.resumo)
        if (novosEventos.length > 0) {
          const listaAtual = this.eventosLinhaDoTempo.get(projeto.apelido) ?? []
          const listaNova = mesclar(listaAtual, novosEventos)
          this.eventosLinhaDoTempo.set(projeto.apelido, listaNova)
          this.agendarLinhaDoTempo(projeto.apelido)

          // G.16 (docs/G16-VALIDACAO-DO-FLUXO-PELA-MIKOSHI.md §5): uma linha
          // de log por salto do fluxo (3, 4, 10, 11) — derivada dos MESMOS
          // eventos que a linha do tempo acabou de calcular, sem duplicar a
          // lógica de `diferencaDeResumos`. Nunca loga o TEXTO do resumo, só
          // estado/tamanhos/ids.
          if (msg.resumo) {
            const faseEmCurso = msg.resumo.fases.find((f) => f.estado === 'em-curso')
            this.opts.log.write('fluxo-atividade', {
              apelido: projeto.apelido,
              slug: msg.resumo.slug,
              estado: msg.resumo.estado,
              fases: msg.resumo.fases.length,
              faseEmCurso: faseEmCurso?.numero ?? null,
              tentativa: faseEmCurso?.tentativa ?? null,
              // G.17 §J.2: o validador precisa distinguir a releitura do
              // boot (o tail relê o JSONL inteiro) de um evento AO VIVO —
              // mesmo campo que `arquiteta-perguntou` já carrega.
              ...(fim.historico ? { historico: true } : {})
            })
          }
          for (const evento of novosEventos) {
            if (evento.tipo === 'spec-escrita') {
              // A MESMA transição (spec → aguardando-ok) também propõe o
              // plano — ver o comentário de `diferencaDeResumos` — por isso
              // 'fluxo-plano' sai do PRÓXIMO evento do laço, não deste.
              this.opts.log.write('fluxo-spec', {
                apelido: projeto.apelido,
                slug: msg.resumo?.slug,
                ...(fim.historico ? { historico: true } : {})
              })
            } else if (evento.tipo === 'plano-proposto') {
              // gateN pela contagem de 'plano-proposto' já acumulados na
              // própria linha do tempo do projeto — sem Map novo só para
              // contar: a lista mesclada já é a fonte única disto.
              const gateN = listaNova.filter((e) => e.tipo === 'plano-proposto').length
              //
              // G.17 §H: `fluxo-plano-refeito` NÃO sai mais daqui. O teste do
              // laboratório (2026-09-11) achou este `gateN >= 2` cego num caso
              // real — a transição `spec → aguardando-ok` que `diferencaDeResumos`
              // observa nem sempre se repete quando o gate volta depois de uma
              // reprovação (o resumo relido pode já chegar em `aguardando-ok`,
              // sem passar de novo por `spec`, dependendo de quando a sincronização
              // por SSH pegou o estado). Quem agora decide "isto é um plano
              // refeito" é o `case 'pergunta'` abaixo, olhando se a ÚLTIMA decisão
              // foi reprovar — sem depender de transição de estado nenhuma. `gateN`
              // aqui continua servindo só a `fluxo-plano` (salto 4), sem mudança.
              this.opts.log.write('fluxo-plano', {
                apelido: projeto.apelido,
                slug: msg.resumo?.slug,
                gateN,
                ...(fim.historico ? { historico: true } : {})
              })
            } else if (
              evento.tipo === 'fase-iniciada' ||
              evento.tipo === 'fase-concluida' ||
              evento.tipo === 'fase-reaberta'
            ) {
              this.opts.log.write('fluxo-fase', {
                apelido: projeto.apelido,
                slug: msg.resumo?.slug,
                tipo: evento.tipo,
                numero: evento.numero,
                tentativa: evento.tentativa,
                ...(fim.historico ? { historico: true } : {})
              })
            }
          }
        }

        // A dock e o microtexto do HUD (G.7.6 etapa 7.6.4) continuam ouvindo o
        // MESMO evento de sempre — só que agora ele nasce na VPS e chega pelo
        // JSONL, em vez de sair de um serviço local. A UI não sabe da diferença.
        this.atividadeAtiva = msg.resumo
        this.opts.emit({ kind: 'atividade', resumo: msg.resumo })
        // G.13 §6: o mapa por projeto, ao lado do reflexo de sempre acima —
        // `projeto.apelido` é o apelido de QUEM está sendo lido neste `tail`
        // (este método roda uma vez por linha do JSONL de UM projeto só), e é
        // a chave certa mesmo quando `msg.resumo` é `null` e não carrega
        // projeto nenhum para descobrir sozinho.
        this.atividadesVivas = aplicarResumoAtividade(
          this.atividadesVivas,
          projeto.apelido,
          msg.resumo
        )
        this.emitirAtividades(listaDeAtividadesVivas(this.atividadesVivas))
        break
      }

      case 'pergunta': {
        // O canal de pergunta (§C). A arquiteta está PARADA esperando — e
        // esperar sem prazo é o desenho (§5.3: nada é negado por silêncio).
        const pergunta: PerguntaDaArquiteta = {
          id: msg.id,
          tipo: msg.tipo,
          texto: msg.texto,
          em: msg.em,
          // G.15 (d): ausente numa sessão que ainda roda o bundle anterior —
          // `aoPerguntar` (index.ts) sabe cobrir a ausência com o banco de
          // frases fixas.
          ...(msg.frase ? { frase: msg.frase } : {}),
          // G.17 §A: idem, só em `tipo: 'pergunta'` e só quando ela escreveu.
          ...(msg.opcoes ? { opcoes: msg.opcoes } : {}),
          ...(msg.recomendacao ? { recomendacao: msg.recomendacao } : {}),
          // G.24 §3.D: idem, só em `tipo: 'gate-plano'`.
          ...(msg.fases ? { fases: msg.fases } : {}),
          ...(msg.decisoes ? { decisoes: msg.decisoes } : {})
        }
        // G.17 §H: `fluxo-plano-refeito` sem depender de transição de estado
        // (ver o comentário no `case 'atividade'`, no `plano-proposto`) —
        // conta TODO gate-plano que passa por aqui (historico incluso, para o
        // número não reiniciar a cada reconexão) e só ESCREVE o log quando
        // este gate chegou depois de uma reprovação E é um evento AO VIVO
        // (senão cada reconexão reescreveria a mesma linha no log do dia).
        if (pergunta.tipo === 'gate-plano') {
          const numeroGate = (this.contadorGatesPlano.get(projeto.apelido) ?? 0) + 1
          this.contadorGatesPlano.set(projeto.apelido, numeroGate)
          if (!fim.historico && this.ultimaDecisaoReprovou.get(projeto.apelido)) {
            this.opts.log.write('fluxo-plano-refeito', {
              apelido: projeto.apelido,
              slug: this.atividadesVivas.get(projeto.apelido)?.slug,
              gateN: numeroGate
            })
          }
        }
        this.opts.log.write('arquiteta-perguntou', {
          apelido: projeto.apelido,
          tipo: msg.tipo,
          id: msg.id,
          // G.16 §5, salto 5: a pergunta chegou ao PC — `em` é o carimbo da
          // VPS (`quando(msg)`/`msg.em`), `chegouEm` é o relógio do PC agora,
          // e a diferença entre os dois é o que o validador soma ao atraso da
          // fala (salto 6). `temFrase` diz se `aoPerguntar` vai falar a frase
          // da própria arquiteta ou cair no banco fixo.
          em: msg.em ?? null,
          chegouEm: new Date().toISOString(),
          temFrase: !!msg.frase,
          ...(fim.historico ? { historico: true } : {})
        })
        // G.13 §11: entra na linha do tempo MESMO na releitura — ali é
        // história, não pendência viva (o `if (!fim.historico)` abaixo é
        // sobre `perguntas`/`aoPerguntar`, que são outra coisa).
        {
          const eventoPergunta: EventoDaLinhaDoTempo = {
            tipo: 'pergunta',
            em: quando(msg),
            texto:
              msg.tipo === 'gate-plano'
                ? 'pediu o seu ok no plano'
                : `perguntou: «${msg.texto.slice(0, 300)}»`
          }
          const listaPergunta = this.eventosLinhaDoTempo.get(projeto.apelido) ?? []
          this.eventosLinhaDoTempo.set(projeto.apelido, mesclar(listaPergunta, [eventoPergunta]))
          this.agendarLinhaDoTempo(projeto.apelido)
        }
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'texto',
          em: quando(msg),
          texto: `⏸ esperando o Jean — ${msg.tipo === 'gate-plano' ? 'ok do plano' : 'pergunta'}:\n\n${msg.texto.slice(0, 4000)}`
        })
        // Na releitura a pergunta é HISTÓRIA: vira linha do espelho e para aí.
        // Quem ainda espera resposta existe como arquivo sentinela e chega pelo
        // `perguntaPendente` do `reconectarTudo` — o caminho medido. O mapa
        // também só é preenchido lá, senão uma pergunta velha sequestraria a
        // resposta que o Jean der à próxima.
        if (!fim.historico) {
          this.perguntas.set(projeto.apelido, pergunta)
          // G.13 §9: idem ao `reconectarTudo` — emite já, e de novo quando o
          // slug chegar da sincronização (abaixo).
          this.emitirGates()
          this.emitirPerguntas() // G.17 §A: mesmo gatilho, para o cartão de pergunta comum.
          // G.13 §6 (o bug original): o gate do plano é exatamente esta
          // pergunta — a sessão executora não está rodando, então sem isto
          // o mapa por projeto ficaria vazio até a próxima linha `atividade`
          // (que pode nunca vir, se a atividade morrer aqui). Dispara e não
          // espera: a pergunta não pode esperar uma ida SSH para aparecer.
          void this.sincronizarAtividadesVivas(projeto.apelido).then(() => {
            this.emitirGates()
            this.emitirPerguntas()
          })
          // G.17 §A: `slug`/`titulo`, quando `atividadesVivas` já souber AGORA
          // — só para o `aviso` (index.ts) montar a chave "abrir" com o slug
          // certo; `perguntasAbertas()` (acima) não lê estes dois campos e
          // recomputa sozinha a cada chamada, então não fica desatualizada se
          // a sincronização acima trouxer o slug DEPOIS deste envio único.
          const viva = this.atividadesVivas.get(projeto.apelido)
          this.opts.aoPerguntar?.(projeto.apelido, {
            ...pergunta,
            ...(viva?.slug ? { slug: viva.slug } : {}),
            ...(viva?.titulo ? { titulo: viva.titulo } : {})
          })
        }
        break
      }

      case 'resposta': {
        // G.17 §H: guarda se ESTA decisão foi reprovar, ANTES de apagar
        // `perguntas` — é o que `case 'pergunta'` consulta para saber se o
        // PRÓXIMO gate-plano é um plano refeito. Por `msg.tipo` (o tipo da
        // PERGUNTA respondida, ver o comentário do `LinhaPonte['resposta']`),
        // não por `this.perguntas`: roda igual numa releitura pura desde a
        // linha 0, onde o mapa nunca foi populado pelas perguntas históricas.
        if (msg.tipo === 'gate-plano') {
          this.ultimaDecisaoReprovou.set(projeto.apelido, msg.aprovado !== true)
        }
        // G.22 (2026-09-13): só apaga a pergunta que ESTA resposta responde.
        // Na reconexão, `perguntaPendente` recoloca a pergunta viva no mapa e
        // o `tail` relê o JSONL inteiro — as respostas ANTIGAS (de perguntas
        // já encerradas) apagavam a viva: o cartão sumiu, a linha "PERGUNTA
        // ABERTA" deixou de ir ao modelo e a Mikoshi disse ao Jean que ele já
        // tinha respondido (ctrle2, pergunta das 18:41 parada por horas).
        const pendenteAgora = this.perguntas.get(projeto.apelido)
        if (!pendenteAgora || !msg.id || pendenteAgora.id === msg.id) {
          this.perguntas.delete(projeto.apelido)
        }
        // G.13 §9: o ECO da VPS — é aqui que uma decisão pela tela termina
        // de ser confirmada (ver `decisoesPelaTela`), e é aqui que o gate
        // realmente sai da lista, não importa se a resposta veio pela
        // conversa ou pela tela.
        if (!msg.id || this.decisoesPelaTela.get(projeto.apelido) === msg.id) {
          this.decisoesPelaTela.delete(projeto.apelido)
        }
        this.emitirGates()
        this.emitirPerguntas() // G.17 §A: mesmo gatilho, para o cartão de pergunta comum.
        // G.16 §5, salto 9: a Arquiteta LEU a resposta — `em` é o carimbo da
        // VPS no instante em que `tentarLer()` (ponte-arquiteta.mjs) resolveu
        // a promessa e mandou este evento (todo `enviar()` já carimba `em`
        // por padrão, ver `quando()` acima), então nada novo precisou ser
        // adicionado do lado da ponte.
        this.opts.log.write('arquiteta-seguiu', { apelido: projeto.apelido, id: msg.id, em: msg.em ?? null })
        // G.13 §11: idem à pergunta — sempre entra, mesmo na releitura.
        const eventoResposta: EventoDaLinhaDoTempo = {
          tipo: 'resposta',
          em: quando(msg),
          texto:
            msg.aprovado === true
              ? `você aprovou: «${msg.texto.slice(0, 300)}»`
              : msg.aprovado === false
                ? `você reprovou: «${msg.texto.slice(0, 300)}»`
                : `você respondeu: «${msg.texto.slice(0, 300)}»`,
          ...(msg.aprovado !== undefined ? { aprovado: msg.aprovado } : {})
        }
        const listaResposta = this.eventosLinhaDoTempo.get(projeto.apelido) ?? []
        this.eventosLinhaDoTempo.set(projeto.apelido, mesclar(listaResposta, [eventoResposta]))
        this.agendarLinhaDoTempo(projeto.apelido)
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'texto',
          em: quando(msg),
          texto: `▶ resposta recebida${msg.aprovado ? ' (aprovado)' : ''} — a arquiteta seguiu`
        })
        break
      }

      case 'aviso': {
        // G.24 §3.C: o boletim CASA com o nó `concluida` que `case 'atividade'`
        // já pôs na linha do tempo (a transição de resumo para `null` chega
        // antes — `atividades.concluir()` chama `avisar(null)` antes de
        // `arquiteta.ts` chamar `opts.avisar` com o boletim pronto). Em vez de
        // um segundo nó `concluida` (duplicaria a linha), ACRESCENTA o
        // boletim ao que já está lá. Roda nos dois braços (ao vivo E
        // releitura) — mesma régua do G.13 §11 que já vale para
        // pergunta/resposta: fato de linha do tempo entra sempre.
        if (msg.tipo === 'concluida' && msg.boletim) {
          const lista = this.eventosLinhaDoTempo.get(projeto.apelido) ?? []
          let casou = false
          const comBoletim = lista.map((e) => {
            if (!casou && e.tipo === 'concluida' && !e.boletim) {
              casou = true
              return { ...e, boletim: msg.boletim }
            }
            return e
          })
          if (casou) {
            this.eventosLinhaDoTempo.set(projeto.apelido, comBoletim)
            this.agendarLinhaDoTempo(projeto.apelido)
          }
        }
        // O app está aberto e acompanhando: o aviso chega pelo evento, é
        // entregue na hora e o arquivo é apagado em seguida. Se o app estivesse
        // fechado, quem entregaria seria o `reconectarTudo` — o mesmo
        // `entregarAviso`, pelo arquivo.
        //
        // Na RELEITURA, não. Aviso antigo no JSONL é notícia velha, e entregá-lo
        // teria um custo pior que o barulho: `entregarAviso` apaga o
        // `.aviso.json` da VPS ao terminar, então um aviso histórico poderia
        // apagar o arquivo de um aviso AINDA PENDENTE antes de o
        // `avisoPendente` chegar nele. O `id` já entregue segura a duplicata
        // dentro de uma execução; isto segura a releitura entre execuções.
        if (!fim.historico) {
          void this.entregarAviso(projeto, {
            id: msg.id,
            tipo: msg.tipo,
            texto: msg.texto,
            atividade: msg.atividade,
            em: msg.em,
            // G.15 (d): idem ao `case 'pergunta'` acima.
            ...(msg.frase ? { frase: msg.frase } : {}),
            // G.24 §3.C: idem.
            ...(msg.boletim ? { boletim: msg.boletim } : {})
          })
        } else {
          this.registrarNoEspelho(projeto.apelido, {
            tipo: 'texto',
            em: quando(msg),
            texto: `${msg.tipo === 'concluida' ? '✅' : msg.tipo === 'cancelada' ? '⊘' : '⚠'} ${String(msg.texto ?? '').slice(0, 4000)}`
          })
        }
        break
      }

      case 'recado-entregue':
        // A confirmação de leitura do item 4: sem ela, o Jean escreve um
        // recado e nunca sabe se ela chegou a ver.
        this.opts.log.write('arquiteta-recado-entregue', { apelido: projeto.apelido })
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'texto',
          em: quando(msg),
          texto: '📩 a arquiteta recebeu o recado'
        })
        break

      case 'interrompido':
        this.opts.log.write('trabalho-interrompido', { apelido: projeto.apelido })
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'texto',
          em: quando(msg),
          texto: '⏹ interrupção entregue à sessão — ela está fechando o turno'
        })
        break

      case 'processo-fim':
        // A ponte terminou. Se o `turno-fim` já veio, isto é ruído (a promessa
        // já foi resolvida e o tail já morreu). Se NÃO veio, é a única
        // notícia que existe de que o trabalho acabou mal — sem ela o tail
        // seguiria um arquivo que nunca mais cresce.
        this.opts.log.write('trabalho-encerrado', { apelido: projeto.apelido, code: msg.code })
        fim.abortar(
          `a sessão destacada no "${projeto.apelido}" encerrou sem resultado (código ${msg.code}) — veja ~/mikoshi-ponte/sessoes/${chaveSessao(projeto.apelido)}.err na máquina do projeto`
        )
        break

      case 'turno-fim':
        // O custo daqui NÃO entra no orçamento mensal (decisão do Jean,
        // 2026-08-25): a ponte roda no `claude` logado por OAuth na máquina
        // do projeto — consome a ASSINATURA dele, não a API paga. O
        // total_cost_usd que o SDK reporta é estimativa de referência; fica
        // neste log e no custo somado da atividade, para visibilidade, mas
        // não conta contra o limite de US$ 20 nem contra a trava dos 90%.
        this.opts.log.write('trabalho-turno-fim', {
          apelido: projeto.apelido,
          custoUsd: msg.custoUsd,
          subtype: msg.subtype,
          consumo: 'plano'
        })
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'fim',
          em: quando(msg),
          resultado: msg.resultado || '(sem resumo)',
          custoUsd: msg.custoUsd
        })
        resolverComResultado(msg.resultado || '(sem resumo)', msg.custoUsd)
        break

      case 'erro':
        this.opts.log.write('trabalho-erro', { apelido: projeto.apelido, mensagem: msg.mensagem })
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'erro',
          em: quando(msg),
          mensagem: msg.mensagem.slice(0, 500)
        })
        resolverComResultado(`Deu erro na sessão remota: ${msg.mensagem.slice(0, 500)}`, 0)
        break
    }
  }

  /** Estacionamento (§5.3): o log e o espelho são como o Jean fica sabendo sem estar presente. */
  private registrarEstacionamento(apelido: string, toolName: string, motivo: string): void {
    this.opts.log.write('trabalho-estacionado', { apelido, toolName, motivo })
    // Guarda o motivo para reconhecer o eco: o SDK devolve a negação como
    // tool_result com is_error, que volta como 'ferramenta-fim' e viraria um
    // SEGUNDO item — o mesmo fato contado duas vezes, e a segunda em cor de
    // problema. Ver `ecoDeEstacionamento`.
    this.ultimoEstacionamento.set(apelido, motivo)
    this.registrarNoEspelho(apelido, {
      tipo: 'estacionado',
      em: Date.now(),
      ferramenta: toolName,
      motivo
    })
  }

  /**
   * O `ferramenta-fim` que chega logo depois de um estacionamento é o texto da
   * própria negação voltando pelo SDK ("Fora do envelope desta sessão: …",
   * "Fora do papel da arquiteta: …"). Casar pelo MOTIVO, e não pelo prefixo,
   * é o que impede engolir a saída de uma ferramenta que rebentou de verdade
   * e por acaso cite o envelope: o motivo é uma frase inteira e específica,
   * montada aqui mesmo, poucos milissegundos antes.
   */
  private ecoDeEstacionamento(apelido: string, saida: string, erro: boolean): boolean {
    if (!erro) return false
    const motivo = this.ultimoEstacionamento.get(apelido)
    if (!motivo || !saida.includes(motivo)) return false
    this.ultimoEstacionamento.delete(apelido)
    return true
  }

  /**
   * Interrompe a sessão de trabalho de um projeto específico (docs/G7 §2).
   *
   * Destacada, ela não tem mais o nosso stdin — o sinal vira um arquivo
   * sentinela que a ponte observa (ver `observarSentinela` em
   * ponte-trabalho.mjs). `tmux kill-session` foi descartado: mataria o node no
   * meio de uma ferramenta e levaria junto o `turno-fim` (custo, resumo,
   * sessionId atualizado) — e o `assumir` depende de a sessão do SDK ter
   * fechado limpa para reabrir com `claude --resume`.
   *
   * Devolve true por ter ENVIADO o pedido, não por ele ter surtido efeito — a
   * confirmação chega depois, pelo evento `interrompido`.
   */
  interromper(apelido: string): boolean {
    const projeto = this.opts.projetos.obter(apelido)
    // Os DOIS canais (8.4b): "para o trabalho no dkt" não pode parar a fase e
    // deixar a arquiteta viva esperando por ela — a atividade travaria de pé.
    let algum = false
    for (const canal of ['arquiteta', 'executor'] as const) {
      const chave = chaveSessao(apelido, canal)
      const proc = this.ativos.get(chave)
      if (!proc) continue
      algum = true
      if (projeto && projeto.host !== 'local') void this.pedirParadaRemota(projeto, chave)
      else proc.stdin?.write(`${JSON.stringify({ cmd: 'interromper' })}\n`)
    }
    return algum
  }

  private async pedirParadaRemota(projeto: Projeto, chave: string): Promise<void> {
    const c = caminhosSessao(chave)
    try {
      // G.15 (a): sobre a conexão persistente.
      await this.opts.servicoSsh.executar(
        projeto.host,
        `mkdir -p ${SESSOES_REMOTA} && touch ${c.interromper}`,
        { timeoutMs: SSH_TIMEOUT_MS }
      )
    } catch (err) {
      this.opts.log.write('trabalho-interromper-erro', {
        apelido: projeto.apelido,
        erro: String(err).slice(0, 300)
      })
    }
  }

  /** Chamado pelo pânico (Ctrl+Alt+P) — mata TODAS as sessões de trabalho em andamento. */
  interromperTudo(): void {
    // Pelo registro de projetos, e não pelas chaves de `ativos`: a chave da
    // arquiteta é `arq-<apelido>`, que não é apelido nenhum — passá-la para o
    // `interromper` não acharia projeto e o sinal remoto nunca sairia.
    for (const apelido of this.opts.projetos.listar().map((p) => p.apelido)) {
      if (!this.interromper(apelido)) continue
      this.opts.log.write('trabalho-panico', { apelido })
    }
  }

  /**
   * G.13 §12 — espera até `timeoutMs` a sessão tmux da `chave` sair
   * sozinha (o sentinela de `pedirParadaRemota` some do disco e a ponte
   * fecha limpo, escrevendo `turno-fim`). Sai cedo assim que ela morrer;
   * devolve `false` se o teto bater com ela ainda viva — é quem chama
   * (`assumir`) que decide o `tmux kill-session` a partir daí.
   */
  private async esperarSessaoSair(projeto: Projeto, chave: string, timeoutMs: number): Promise<boolean> {
    const PASSO_MS = 1000
    const tentativas = Math.max(1, Math.ceil(timeoutMs / PASSO_MS))
    for (let i = 0; i < tentativas; i++) {
      if (!(await this.sessaoViva(projeto, chave).catch(() => false))) return true
      await new Promise((resolve) => setTimeout(resolve, PASSO_MS))
    }
    return !(await this.sessaoViva(projeto, chave).catch(() => false))
  }

  /**
   * G.13 §12 (b) — o marcador que `ponte/vigia.mjs` respeita (só depois de
   * implantar a ponte com esta mudança: até lá, o arquivo é escrito do
   * mesmo jeito, mas nada na VPS ainda o lê). Nunca lança: falhar em
   * escrever o marcador não deveria impedir o Jean de assumir — o pior
   * caso é o vigia continuar sem saber, não a sessão travar.
   */
  private async escreverMarcadorAssumida(projeto: Projeto, chave: string): Promise<void> {
    if (projeto.host === 'local') return
    const c = caminhosSessao(chave)
    const corpo = `${JSON.stringify({ em: new Date().toISOString(), por: 'jean' })}\n`
    try {
      await this.sshComEntrada(projeto.host, `mkdir -p ${SESSOES_REMOTA} && cat > ${c.assumida}`, corpo)
    } catch (err) {
      this.opts.log.write('trabalho-assumir-marcador-erro', {
        apelido: projeto.apelido,
        erro: String(err).slice(0, 300)
      })
    }
  }

  /** G.13 §12 (4) — o gêmeo de `escreverMarcadorAssumida`, chamado por `devolver`. */
  private async apagarMarcadorAssumida(projeto: Projeto, chave: string): Promise<void> {
    if (projeto.host === 'local') return
    const c = caminhosSessao(chave)
    try {
      await this.opts.servicoSsh
        .executar(projeto.host, `rm -f ${c.assumida}`, { timeoutMs: SSH_TIMEOUT_MS })
        .catch(() => undefined)
    } catch (err) {
      this.opts.log.write('trabalho-devolver-marcador-erro', {
        apelido: projeto.apelido,
        erro: String(err).slice(0, 300)
      })
    }
  }

  /**
   * "Assumir" (G.13 §12, docs/G13-PALCO-NO-USO-REAL.md §12) — reescrito
   * nesta rodada: a versão anterior (docs/G7.8-PALCO.md §7.8.6) abria o
   * Windows Terminal (`wt.exe`), FORA da Mikoshi, retomando a sessão do
   * EXECUTOR — que nunca foi a sessão que conduz a atividade. Agora:
   * pausa a ARQUITETA sem cancelar a atividade (o mesmo sentinela de
   * `interromper`, nunca `tmux kill-session` direto — só como último
   * recurso, se ela não sair a tempo) e prepara a MESMA sessão dela para o
   * terminal EMBUTIDO — "dentro da Mikoshi nunca se opera" vira "operar
   * sem sair da Mikoshi", na própria dock.
   *
   * Não abre nada sozinho: devolve por `assumir-pronto`, e é o renderer
   * quem chama `abrirTerminal('vps', cols, rows, {assumir: apelido})` —
   * o comando de verdade nasce no main (`comandoAssumir`), a partir do
   * registro, nunca do renderer (o §12 é explícito nisso).
   */
  async assumir(apelido: string): Promise<void> {
    const projeto = this.opts.projetos.obter(apelido)
    if (!projeto) {
      // Espelho de pasta avulsa (chaveado pelo nome da pasta, sem registro
      // — ver ferramentas.ts): sem projeto registrado não há host/sessão
      // para reabrir.
      const texto = `Não consigo assumir "${apelido}": não é um projeto registrado (registre com registrar_projeto para o assumir funcionar).`
      this.opts.emit({ kind: 'nota', texto })
      // G.13 item 2 (docs/G13-PALCO-NO-USO-REAL.md): falha que ele precisa
      // ver no card AVISOS, não só passar no chat.
      this.opts.emit({ kind: 'aviso', tipo: 'erro', texto, apelido, em: Date.now() })
      this.opts.emit({ kind: 'assumir-pronto', apelido, erro: texto })
      return
    }

    const sessaoId = this.sessaoArquiteta(apelido)
    if (!sessaoId || !sessionIdValido(sessaoId)) {
      // G.13 §12 item 2d: nada abre — nem pausa, nem terminal. Acontece
      // sobretudo ANTES da primeira vez que a arquiteta roda neste projeto
      // depois desta rodada (a ponte antiga não persistia esta sessão).
      const erro = 'ainda não sei a sessão da arquiteta deste projeto'
      this.opts.log.write('trabalho-assumir-sem-sessao', { apelido })
      this.opts.emit({ kind: 'assumir-pronto', apelido, erro })
      return
    }

    const chave = chaveSessao(apelido, 'arquiteta')
    if (projeto.host !== 'local' && (await this.sessaoViva(projeto, chave).catch(() => false))) {
      // (a) pausa SEM cancelar — espera ela sair de verdade antes de
      // seguir: dois processos nunca dirigem a mesma sessão ao mesmo tempo
      // (regra do §12), e só depois de ela estar fora é seguro o Jean
      // pegar o volante.
      await this.pedirParadaRemota(projeto, chave)
      const saiu = await this.esperarSessaoSair(projeto, chave, 10_000)
      if (!saiu) {
        await this.opts.servicoSsh
          .executar(projeto.host, `tmux kill-session -t '${nomeTmux(chave)}' 2>/dev/null || true`, {
            timeoutMs: SSH_TIMEOUT_MS
          })
          .catch((err) =>
            this.opts.log.write('trabalho-assumir-kill-erro', {
              apelido,
              erro: String(err).slice(0, 300)
            })
          )
      }
    }

    // (b) o marcador que o vigia respeita (implantação da ponte à parte).
    await this.escreverMarcadorAssumida(projeto, chave)

    // (c) o card mostra "assumida por você" sem esperar o próximo evento
    // natural da lista (uma fase avançando, por exemplo — que pode nunca
    // vir, já que é exatamente isso que está pausado agora).
    this.assumidas.add(apelido)
    this.registrarNoEspelho(apelido, {
      tipo: 'texto',
      em: Date.now(),
      texto: '🤝 assumido pelo Jean — sessão aberta no terminal'
    })
    this.opts.log.write('trabalho-assumido', { apelido, sessaoId })
    this.emitirAtividades(listaDeAtividadesVivas(this.atividadesVivas))
    this.opts.emit({ kind: 'assumir-pronto', apelido, sessaoId })
  }

  /**
   * "Devolver" (G.13 §12) — o inverso de `assumir`: sai do `claude` no
   * terminal embutido, tira o marcador, e relança a arquiteta em modo
   * AUTÔNOMO na mesma sessão — pela mesma rota que já relança uma sessão
   * morta (`entregarAArquiteta`, o caminho que `responderArquiteta` usa
   * quando a sessão que perguntou não está mais de pé), só que sem
   * `respostaPrevia` (devolver não é resposta a pergunta nenhuma — é só
   * "volte a trabalhar sozinha").
   *
   * A ordem dos quatro passos É a regra do §12 ("dois processos nunca
   * dirigem a mesma sessão ao mesmo tempo"): sair do terminal SEMPRE antes
   * de relançar, nunca em paralelo.
   */
  async devolver(apelido: string): Promise<void> {
    const projeto = this.opts.projetos.obter(apelido)
    if (!projeto) return
    if (!this.assumidas.has(apelido)) {
      // Nada para devolver — protege contra um clique/replay duplicado
      // relançando uma arquiteta que ninguém pausou.
      this.opts.log.write('trabalho-devolver-nao-assumida', { apelido })
      return
    }
    const chave = chaveSessao(apelido, 'arquiteta')

    // (1) sai do claude no terminal embutido, se a sessão vps estiver viva
    // — `terminalVps` é injetado por `index.ts` (o pty é dele, não nosso);
    // sem ele (mesa, testes sem terminal) este passo só não existe.
    if (this.opts.terminalVps?.vivo()) {
      this.opts.terminalVps.escrever('/exit\n')
      await new Promise((resolve) => setTimeout(resolve, 3000))
    }

    // (2) tira o marcador ANTES de relançar — senão o vigia ficaria calado
    // achando que o Jean segue no volante mesmo depois de ele ter saído.
    await this.apagarMarcadorAssumida(projeto, chave)

    // (3) relança em modo autônomo. `entregarAArquiteta` não passa
    // `--resume` de verdade para o SDK (a memória é a pasta da atividade —
    // ver o comentário grande do método) — mas é a MESMA rota que já
    // relança uma sessão morta, que é o que o §12 pede.
    try {
      await this.entregarAArquiteta(
        projeto,
        'O Jean assumiu esta sessão por um tempo pelo terminal e acabou de devolver. Releia a ' +
          'pasta da atividade (SPEC.md, PLAN.md, historico.md e atividade.json) e continue de onde ' +
          'ela estiver — se estava esperando o ok dele, peça de novo com aprovar_plano.'
      )
    } catch (err) {
      this.opts.log.write('trabalho-devolver-erro', { apelido, erro: String(err).slice(0, 300) })
      const texto = `Não consegui relançar a arquiteta de "${apelido}" depois de devolver: ${String(err).slice(0, 200)}`
      this.opts.emit({ kind: 'nota', texto })
      this.opts.emit({
        kind: 'aviso',
        tipo: 'erro',
        texto: texto.slice(0, 160),
        apelido,
        em: Date.now()
      })
    }

    // (4)
    this.assumidas.delete(apelido)
    this.emitirAtividades(listaDeAtividadesVivas(this.atividadesVivas))
    this.opts.emit({ kind: 'devolvido', apelido })
  }
}
