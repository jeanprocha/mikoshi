/**
 * PENDENCIAS-V3 1.33 (BH, quinta atividade da REIN, 30/10) — o TETO DE IMPASSE do dev.
 *
 * O caso: a fase 15 (correção do review: "corrija a fórmula de tem_mais") ficou 53 min e US$ 7,42 (12% da atividade, 72 chamadas,
 * contexto a 399 mil) com o dev PROVANDO que a fórmula não tinha correção sem estado — e terminou sem diff do item. Só então o techlead
 * pediu triagem, e o Jean resolveu em 30 s com uma quarta opção (o front decide pelo `meta.total`). O dev não tinha teto de impasse: a
 * instrução veio do review como [bloqueia] sem olhar se era corrigível, e ele insistiu nela por uma hora.
 *
 * Este módulo é PURO (sem I/O, sem relógio próprio): o harness (`rodarExecutor`, arquiteta.ts) alimenta o vigia com os eventos do dev e
 * com a hora, e o teste seco (`scripts/testar-impasse.mjs`) faz o mesmo com um relógio inventado. Quatro peças:
 *  - `ehEscritaDoDev`: este uso de ferramenta altera arquivo? (Edit, Write, MultiEdit, NotebookEdit; Bash só quando o comando escreve);
 *  - `avaliarImpasse`: a decisão — passou o teto sem NENHUMA escrita desde o início, ou passou o teto desde a última escrita com a
 *    narração mais recente dizendo que não tem saída;
 *  - `criarVigiaDeImpasse`: o estado (última escrita, última narração) em volta da decisão;
 *  - os TEXTOS: o bloco que o dev recebe no pedido, a resposta que o techlead recebe e a frase do revisor sobre [bloqueia] de fórmula.
 */
import { TETOS_DOS_AGENTES } from './descricoes'

/** A narração do dev que, junto de um tempo sem escrever, caracteriza impasse (e não só uma exploração longa). */
export const RE_NARRACAO_DE_IMPASSE = /imposs[ií]vel|não (dá|tem como|é corrig)|impasse|sem solução/i

/** Quem escreve arquivo, pelo nome da ferramenta. O resto (Read, Grep, Glob, Task…) só lê. */
const FERRAMENTAS_DE_ESCRITA = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

/**
 * O Bash que escreve: redireciona para arquivo (`>`, `>>`), `tee`, `sed -i`, `mv`, `cp`, `git apply` (e os parentes óbvios: `patch`,
 * `touch`, `rm`, `mkdir`). Antes de procurar o `>` tira o que NÃO é escrita em arquivo — `2>&1`, `>&2`, `2>/dev/null`, `> /dev/null`,
 * `=>` e `->` de código —, senão todo `npm test 2>&1` zeraria o relógio e o impasse nunca seria visto (o dev da fase 15 rodou scripts
 * assim o tempo todo). Errar para "é escrita" só adia o impasse (o status de antes); errar para "não é" interrompe um dev que trabalha —
 * por isso a lista é de comandos que escrevem DE VERDADE.
 */
export function bashEscreve(comando: string): boolean {
  const limpo = comando
    .replace(/\d*>&\d+/g, ' ')
    .replace(/&?\d*>>?\s*\/dev\/null/g, ' ')
    .replace(/=>|->|<-|>=|<=/g, ' ')
  if (/(^|[^<>])>{1,2}\s*[^\s&>=]/.test(limpo)) return true
  return /(^|[\s;&|(])(tee|mv|cp|patch|touch|rm|mkdir)(\s|$)/.test(limpo) || /\bsed\s+(-[a-zA-Z]*i\b|--in-place)/.test(limpo) || /\bgit\s+apply\b/.test(limpo)
}

/** Este uso de ferramenta do dev (evento `ferramenta-inicio`: `nome` e `input`) altera arquivo? */
export function ehEscritaDoDev(nome: string, input?: unknown): boolean {
  if (FERRAMENTAS_DE_ESCRITA.has(nome)) return true
  if (nome !== 'Bash') return false
  const comando = input && typeof input === 'object' ? (input as { command?: unknown }).command : undefined
  return typeof comando === 'string' && bashEscreve(comando)
}

export type EntradaDoImpasse = {
  /** Quando a execução da fase começou (ms). */
  inicio: number
  /** Quando o dev usou a última ferramenta de escrita (ms); `null` se ainda não escreveu nada. */
  ultimaEscrita: number | null
  agora: number
  /** A narração mais recente do dev (o último texto antes de uma ferramenta). */
  narracao: string
  /** Quanto tempo sem escrita vale impasse (ms). */
  teto: number
}

export type DecisaoDeImpasse = {
  impasse: boolean
  /** `sem-escrita`: o teto inteiro sem escrever nada; `parado-apos-escrita`: o teto desde a última escrita, e o dev diz que não tem saída. */
  motivo?: 'sem-escrita' | 'parado-apos-escrita' | 'vermelho'
  /** Há quanto tempo o dev não altera arquivo (desde a última escrita, ou desde o início), em ms. */
  semEscritaMs: number
  /** Só no motivo `vermelho`: por que cortou e o que estava vermelho (o techlead recebe isto, não a fala do dev). */
  vermelho?: DetalheDoVermelho
}

/**
 * 15/11 (rodada 6 da REIN, achado 8): o que o techlead precisa ver quando o dev é cortado por teste vermelho: a causa, o tanto, o último
 * comando de teste vermelho e a CAUDA da saída dele. Antes ia a última fala do dev, que na fase 3 era a do turno ANTERIOR ("o hook continua
 * bloqueando…") e não dizia o que estava vermelho.
 */
export type DetalheDoVermelho = {
  /** `vermelhos-seguidos`: N execuções vermelhas sem a contagem de falhas cair; `sem-teste`: X chamadas sem rodar teste depois de um vermelho. */
  causa: 'vermelhos-seguidos' | 'sem-teste'
  n: number
  comando: string
  cauda: string
}

/**
 * A decisão. Sem nenhuma escrita desde o início: impasse no teto, sem olhar a narração (o dev que leu 15 min e não escreveu nada está
 * explorando demais ou preso — nos dois casos o techlead precisa saber). Com escrita: o relógio é o da ÚLTIMA escrita, e o tempo sozinho
 * não basta (um dev que escreveu, rodou uma suíte de 20 min e voltou trabalha) — a narração tem de dizer que não há saída.
 */
export function avaliarImpasse(e: EntradaDoImpasse): DecisaoDeImpasse {
  if (e.ultimaEscrita === null) {
    const semEscritaMs = Math.max(0, e.agora - e.inicio)
    return semEscritaMs >= e.teto ? { impasse: true, motivo: 'sem-escrita', semEscritaMs } : { impasse: false, semEscritaMs }
  }
  const semEscritaMs = Math.max(0, e.agora - e.ultimaEscrita)
  if (semEscritaMs >= e.teto && RE_NARRACAO_DE_IMPASSE.test(e.narracao)) return { impasse: true, motivo: 'parado-apos-escrita', semEscritaMs }
  return { impasse: false, semEscritaMs }
}

/**
 * O teto em vigor: `TETOS_DOS_AGENTES.impasseDoExecutorMs` (15 min), ou o `MIKOSHI_IMPASSE_DO_EXECUTOR_MS` do ambiente (o teste seco o
 * baixa para milissegundos; na VPS ninguém o define). Valor inválido volta ao padrão.
 */
export function tetoDeImpasseMs(env: Record<string, string | undefined> = {}): number {
  const n = Number(env.MIKOSHI_IMPASSE_DO_EXECUTOR_MS)
  return Number.isFinite(n) && n > 0 ? n : TETOS_DOS_AGENTES.impasseDoExecutorMs
}

/**
 * O teto da FASE: a de medição (`medicao: true`) só roda comandos e nunca escreve, então o relógio sem escrita de 15 min a cortava sempre que o comando
 * passava disso (rodada 10 da REIN, 16/11: a suíte da Api na fase 7). Ela usa `impasseDaMedicaoMs`. O `MIKOSHI_IMPASSE_DO_EXECUTOR_MS` do ambiente
 * (o teste seco) vale para as duas, como antes.
 */
export function tetoDeImpasseDaFaseMs(env: Record<string, string | undefined> = {}, medicao = false): number {
  const n = Number(env.MIKOSHI_IMPASSE_DO_EXECUTOR_MS)
  if (Number.isFinite(n) && n > 0) return n
  return medicao ? TETOS_DOS_AGENTES.impasseDaMedicaoMs : TETOS_DOS_AGENTES.impasseDoExecutorMs
}

/** De quanto em quanto tempo o harness reavalia (o dev pode ficar minutos sem emitir evento nenhum): a quarta parte do teto, entre 20 ms e 30 s. */
export function intervaloDoImpasseMs(teto: number): number {
  return Math.min(TETOS_DOS_AGENTES.intervaloDoImpasseMs, Math.max(20, Math.floor(teto / 4)))
}

/**
 * 08/11 (6.4 da REIN, fase 7): o comando que é TESTE (o do bloco "O teste desta fase" e os parentes de cada pilha). Só ele liga e desliga o
 * contador de chamadas depois do vermelho — lint, grep e build não contam como teste.
 */
export const RE_COMANDO_DE_TESTE = /(?:^|[\s;&|(])(?:npm\s+(?:run\s+)?test|npx\s+(?:vitest|jest)|vitest|jest|pnpm\s+test|yarn\s+test|phpunit|artisan\s+test|pest|pytest|go\s+test|cargo\s+test)\b/

/** A saída de um teste: `vermelho` (alguma falha), `verde` (só passou) ou `null` (não deu para dizer — saída cortada, comando que não iniciou). */
export function veredictoDoTeste(saida: string, erro = false): 'vermelho' | 'verde' | null {
  // eslint-disable-next-line no-control-regex
  const t = saida.replace(/\x1b\[[0-9;]*m/g, '')
  if (/\b\d+\s+(?:failed|failing)\b|FAILURES!|ERRORS!|\bTests?:\s+\d+\s+failed|^\s*FAIL\s+\S|\bFAILED\b/m.test(t)) return 'vermelho'
  if (/\b\d+\s+passed\b|\bOK\s+\(\d+\s+tests?|\bTests?:\s+\d+\s+passed/.test(t)) return 'verde'
  return erro ? 'vermelho' : null
}

/** Quantas falhas a saída do teste diz ter (vitest/jest "N failed", phpunit "Failures: N"); `null` se a saída não diz. Soma as linhas do resumo. */
export function contagemDeFalhas(saida: string): number | null {
  // eslint-disable-next-line no-control-regex
  const t = saida.replace(/\x1b\[[0-9;]*m/g, '')
  let total = 0
  let achou = false
  for (const m of t.matchAll(/\b(\d+)\s+(?:failed|failing)\b|\bFailures:\s*(\d+)|\bErrors:\s*(\d+)/g)) {
    total += Number(m[1] ?? m[2] ?? m[3])
    achou = true
  }
  return achou ? total : null
}

/** A cauda da saída de um teste vermelho para o techlead: as últimas linhas, com teto de caracteres (o resumo do corredor mora no fim). */
export function caudaDoTeste(saida: string, maxLinhas = 25, maxChars = 1500): string {
  // eslint-disable-next-line no-control-regex
  const linhas = saida.replace(/\x1b\[[0-9;]*m/g, '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim())
  const t = linhas.slice(-maxLinhas).join('\n')
  return t.length > maxChars ? `…${t.slice(-(maxChars - 1))}` : t
}

export type VigiaDeImpasse = {
  /** Cada evento repassado do dev (`texto` guarda a narração, `ferramenta-inicio` de escrita zera o relógio). */
  aoEvento: (msg: Record<string, unknown>, agora?: number) => void
  avaliar: (agora?: number) => DecisaoDeImpasse
  narracao: () => string
  ultimaEscrita: () => number | null
}

/**
 * O estado em volta das duas decisões: o relógio sem escrita (`avaliarImpasse`) e o do TESTE VERMELHO.
 *
 * 08/11 (6.4, fase 7): o dev viu o vermelho no minuto 4 e investigou até o 16 escrevendo `console.log`; o relógio sem escrita nunca disparou,
 * porque depurar é escrever. Primeiro desenho: contar chamadas depois do vermelho, zerando só num verde.
 * 15/11 (rodada 6 da REIN, achado 7): o contador cortou o dev da fase 3 a 59 s do primeiro teste, no meio do conserto de 4 suítes em 12 arquivos
 * (ler as falhas e editar já passa de 12 chamadas). Agora rodar o teste é sinal de progresso do ciclo editar-e-testar, e o corte é por:
 *  (a) N execuções de teste vermelhas SEGUIDAS sem a contagem de falhas cair (N = 4; 5 se a saída não deixa ler a contagem);
 *  (b) X chamadas sem rodar teste nenhum depois de um vermelho (X = 25: é o dev que só investiga).
 * Na volta da verificação com mais de um vermelho (`folga`), os tetos são os maiores (6 e 40).
 */
export function criarVigiaDeImpasse(opcoes: {
  inicio: number
  teto: number
  /** Volta da verificação com 2+ comandos/suítes vermelhos: tetos maiores. */
  folga?: boolean
  /** Para o teste seco baixar os tetos. */
  vermelhosSeguidos?: number
  chamadasSemTeste?: number
}): VigiaDeImpasse {
  let ultimaEscrita: number | null = null
  let narracao = ''
  const T = TETOS_DOS_AGENTES
  const testes = new Map<string, string>()
  /** `null` até o primeiro teste vermelho; depois, as chamadas desde o último teste executado. */
  let semTeste: number | null = null
  let seguidos = 0
  let contagemLegivel = true
  let menorContagem: number | null = null
  let ultimo: { comando: string; cauda: string } = { comando: '', cauda: '' }
  const limiteDeVermelhos = (): number => opcoes.vermelhosSeguidos ?? (opcoes.folga ? T.vermelhosSeguidosNaVolta : contagemLegivel ? T.vermelhosSeguidosDoDev : T.vermelhosSeguidosSemContagem)
  const limiteSemTeste = opcoes.chamadasSemTeste ?? (opcoes.folga ? T.chamadasSemTesteNaVolta : T.chamadasSemTesteAposVermelho)
  return {
    aoEvento(msg, agora = Date.now()) {
      if (msg.event === 'texto' && typeof msg.texto === 'string' && msg.texto.trim()) narracao = msg.texto
      else if (msg.event === 'ferramenta-inicio') {
        const comando = msg.input && typeof msg.input === 'object' ? (msg.input as { command?: unknown }).command : undefined
        const ehTeste = msg.nome === 'Bash' && typeof comando === 'string' && RE_COMANDO_DE_TESTE.test(comando)
        if (ehTeste && typeof msg.toolUseId === 'string') testes.set(msg.toolUseId, comando as string)
        // Rodar o teste é progresso: zera as chamadas sem teste. Qualquer outra chamada soma.
        if (semTeste !== null) semTeste = ehTeste ? 0 : semTeste + 1
        if (ehEscritaDoDev(String(msg.nome ?? ''), msg.input)) ultimaEscrita = agora
      } else if (msg.event === 'ferramenta-fim' && typeof msg.toolUseId === 'string' && testes.has(msg.toolUseId)) {
        const comando = testes.get(msg.toolUseId) as string
        testes.delete(msg.toolUseId)
        // A ponte manda o começo da saída (`saida`) e, quando ela é longa, o fim (`cauda`) — onde o resumo do corredor mora.
        const saida = `${String(msg.saida ?? '')}\n${String(msg.cauda ?? '')}`
        const v = veredictoDoTeste(saida, msg.erro === true)
        if (v === 'verde') {
          semTeste = null
          seguidos = 0
          contagemLegivel = true
          menorContagem = null
        } else if (v === 'vermelho') {
          const c = contagemDeFalhas(saida)
          if (semTeste === null || seguidos === 0) {
            seguidos = 1
            contagemLegivel = c !== null
            menorContagem = c
          } else if (c !== null && menorContagem !== null && c < menorContagem) {
            // A contagem caiu: o conserto anda. A sequência recomeça neste vermelho.
            seguidos = 1
            contagemLegivel = true
            menorContagem = c
          } else {
            seguidos += 1
            if (c === null) contagemLegivel = false
            else if (menorContagem === null || c < menorContagem) menorContagem = c
          }
          semTeste = 0
          ultimo = { comando, cauda: caudaDoTeste(saida) }
        } else if (semTeste !== null) semTeste = 0
      }
    },
    avaliar(agora = Date.now()) {
      if (semTeste !== null) {
        const semEscritaMs = Math.max(0, agora - (ultimaEscrita ?? opcoes.inicio))
        if (seguidos >= limiteDeVermelhos()) return { impasse: true, motivo: 'vermelho', semEscritaMs, vermelho: { causa: 'vermelhos-seguidos', n: seguidos, ...ultimo } }
        if (semTeste >= limiteSemTeste) return { impasse: true, motivo: 'vermelho', semEscritaMs, vermelho: { causa: 'sem-teste', n: semTeste, ...ultimo } }
      }
      return avaliarImpasse({ inicio: opcoes.inicio, ultimaEscrita, agora, narracao, teto: opcoes.teto })
    },
    narracao: () => narracao,
    ultimaEscrita: () => ultimaEscrita
  }
}

/** O dev terminou DECLARANDO o impasse (o bloco do pedido manda escrever "IMPASSE: …" e parar)? Então o harness marca a fase sem esperar o teto. */
export function relatoDeImpasse(resultado: string): boolean {
  return /^\s*\**\s*IMPASSE\s*:/i.test(resultado)
}

/** 08/11: o dev terminou com uma DÚVIDA ao techlead ("DÚVIDA: …" na primeira linha, como manda o contrato do executor)? */
export function relatoDeDuvida(resultado: string): boolean {
  // 08/11: o "DÚVIDA:" pode não ser a primeira linha ("Continuo parado na DÚVIDA anterior…" — a volta que uma conferência forçou).
  // Em maiúsculas, nas primeiras linhas, é o marcador do contrato; "sem dúvida" e "tive uma dúvida" em prosa não contam.
  if (/^\s*\**\s*D[ÚU]VIDA\s*:/i.test(resultado)) return true
  const comeco = resultado.split('\n').slice(0, 6).join('\n')
  // 14/11 (ponto 5 da avaliação da semana): uma LINHA que começa por "DÚVIDA:" nas primeiras 6 também vale. Na fase 3 dos dois e-mails o dev
  // abriu com "Antes de editar, há uma contradição…" e o "DÚVIDA:" veio duas linhas depois: não foi reconhecida, o `resposta_ao_dev` foi
  // recusado e a tentativa se perdeu.
  if (/^\s*\**\s*D[ÚU]VIDA\s*\**\s*:/m.test(comeco)) return true
  return /\bD[ÚU]VIDA\b/.test(comeco) && /\b(?:parado|parei|paro|pergunt|op[çc][õo]es|devo)\b/i.test(comeco)
}

/**
 * 15/11 (rodada 6 da REIN, achado 6): a linha FIXA que fecha o pedido da retomada. Na fase 3 o techlead, para contornar o gancho de parada, escreveu
 * "não rode docker; só edite arquivos… não precisa executar o teste"; o dev (Haiku) obedeceu ao pé da letra, alterou 12 arquivos e entregou sem rodar o
 * teste. O teste da fase é obrigatório qualquer que seja a resposta; e o contêiner do teste do dev (`docker run --rm …`) não é o do ambiente da atividade.
 */
export function linhaDoTesteNaRetomada(comandoDoTeste: string | undefined): string {
  const comando = (comandoDoTeste ?? '').replace(/`/g, '').replace(/\s+/g, ' ').trim()
  if (!comando) return ''
  return `O teste da fase continua obrigatório antes de dizer pronto: \`${comando}\`. O contêiner \`mikoshi-preview-*\` e os \`ctrle7-copia-*\` são do ambiente da atividade: não os pare nem remova; o seu comando de teste (\`docker run --rm …\`) é outro contêiner e pode rodar.`
}

/** 15/11 (rodada 6, achado 6): a resposta do techlead dispensa o teste da fase? Regex simples e larga de propósito: só gera AVISO, nunca recusa. */
export function respostaDispensaOTeste(resposta: string): boolean {
  return /n[ãa]o\s+(?:rode|execute|precisa\s+(?:de\s+)?(?:rodar|executar))\b|sem\s+rodar\s+(?:o\s+)?teste/i.test(resposta)
}

/** O pedido da retomada: a resposta do techlead, e o resto da fase no mesmo ritmo do contrato. */
export function textoDaRespostaAoDev(resposta: string, daReprovacao = false, comandoDoTeste?: string): string {
  const linhaDoTeste = linhaDoTesteNaRetomada(comandoDoTeste)
  const fecho = linhaDoTeste ? `\n\n${linhaDoTeste}` : ''
  // 15/11 (1.5): o ajuste de um ponto só depois de uma reprovação não é resposta a dúvida: o dev já entregou e foi julgado.
  if (daReprovacao) {
    return (
      `O techlead revisou a sua entrega e pede UM ajuste, na mesma fase:\n\n${resposta.trim()}\n\n` +
      'Faça só isto — sem refazer o resto. Depois rode o teste da fase uma vez, os comandos de checagem do pacote, lint e format só do que tocou, e atualize o resumo. Se o ajuste não cabe na fase, nova DÚVIDA — não investigue.' +
      fecho
    )
  }
  return (
    `Resposta do techlead à sua dúvida:\n\n${resposta.trim()}\n\n` +
    'Continue a fase de onde parou, no mesmo ritmo: o que falta da instrução, o teste da fase uma vez, lint e format só do que você tocou, e o resumo. Se a resposta não resolver, nova DÚVIDA — não investigue.' +
    fecho
  )
}

/** A volta do dev que o techlead pode responder ele mesmo (`executar_fase` com `resposta_ao_dev`), retomando a MESMA sessão. */
export const ehDuvidaDoDev = (i: Pick<ImpassePersistido, 'motivo'> | undefined | null): boolean => i?.motivo === 'duvida' || i?.motivo === 'vermelho'

/** Um trecho do relato/narração, numa linha, para o texto do impasse. */
const trecho = (s: string, n = 700): string => {
  const limpo = s.replace(/\s+/g, ' ').trim()
  return limpo.length > n ? `${limpo.slice(0, n - 1)}…` : limpo
}

export type ImpassePersistido = {
  /** ISO. */
  em: string
  minutos: number
  motivo: 'sem-escrita' | 'parado-apos-escrita' | 'declarado' | 'duvida' | 'vermelho'
  /** A última narração do dev (ou o "IMPASSE: …" que ele escreveu), até 700 caracteres. */
  narracao: string
  /** Só em `vermelho`: a causa do corte e a cauda do último teste vermelho (o texto do techlead sai daqui, não da fala do dev). */
  vermelho?: DetalheDoVermelho
}

/**
 * 15/11 (rodada 6, achado 8): o motivo do corte e a cauda do último teste vermelho. A fala do dev NÃO entra como se fosse a conclusão (na fase 3
 * era a do turno anterior). Sem o detalhe (impasse gravado antes desta mudança) cai no texto curto, sem citar fala.
 */
function textoDoCorteDeVermelho(i: Pick<ImpassePersistido, 'minutos' | 'vermelho'>): string {
  const v = i.vermelho
  if (!v) return `O dev foi cortado: o teste da fase estava vermelho e ele não o fez passar (${i.minutos} min)`
  const motivo =
    v.causa === 'vermelhos-seguidos'
      ? `cortado por impasse: ${v.n} testes vermelhos seguidos sem a contagem de falhas cair (${i.minutos} min)`
      : `cortado por impasse: ${v.n} chamadas sem rodar teste depois de um vermelho (${i.minutos} min)`
  const comando = v.comando.replace(/\s+/g, ' ').trim().slice(0, 300)
  const cauda = comando ? ` Último teste vermelho: \`${comando}\`, últimas linhas:\n\`\`\`\n${v.cauda || '(sem saída)'}\n\`\`\`\n` : ''
  return `O dev foi ${motivo}.${cauda}`
}

/** O que `executar_fase` diz ao techlead quando o dev bateu no teto (ou declarou o impasse). */
export function textoDoImpasse(i: Pick<ImpassePersistido, 'minutos' | 'motivo' | 'narracao' | 'vermelho'>): string {
  const instrucao =
    'Não abra tentativa 2: registre o achado e chame pedir_triagem (bloqueia) com o fato e as alternativas que ele apontou.'
  if (i.motivo === 'duvida' || i.motivo === 'vermelho') {
    const como =
      i.motivo === 'duvida'
        ? `DÚVIDA do dev (depois de ${i.minutos} min): ${trecho(i.narracao)}`
        : textoDoCorteDeVermelho(i)
    return (
      `${como}. A sessão dele está guardada: responda você, se o plano, a SPEC ou o código respondem (observar_projeto para conferir) — ` +
      'executar_fase com o mesmo número e `resposta_ao_dev` (a decisão em poucas linhas, com arquivo:linha quando houver); o MESMO dev continua, com tudo o que já leu. ' +
      'Só se for decisão de desenho que o plano não fechou: pedir_triagem (bloqueia).'
    )
  }
  if (i.motivo === 'declarado') {
    return `IMPASSE (declarado pelo dev, depois de ${i.minutos} min): ${trecho(i.narracao)}. ${instrucao}`
  }
  const base = `IMPASSE: o dev ficou ${i.minutos} min sem alterar arquivo — ${trecho(i.narracao) || '(sem narração)'}.`
  return `${base} ${instrucao}`
}

/**
 * O bloco que o dev recebe no pedido de toda fase de código (`rodarFaseNaPasta`): parar cedo e dizer o fato, em vez de provar a
 * impossibilidade por uma hora. Curto de propósito — o dev lê o pedido inteiro antes de agir.
 */
export const BLOCO_DE_IMPASSE_DO_DEV =
  "**Dúvida:** o que a instrução não responde é do techlead, não pesquisa sua. Se ela não se cumpre como está escrita (o teste pedido não passa com o que ela manda, duas partes se contradizem, falta o método ou o arquivo, a decisão não é sua), PARE NA HORA: escreva como primeira linha 'DÚVIDA: <o fato medido>; <a pergunta>; <2–3 opções, cada uma com o que muda>' e termine — o techlead responde e você continua nesta mesma sessão. " +
  `A plataforma te para depois de ${TETOS_DOS_AGENTES.vermelhosSeguidosDoDev} execuções do teste vermelhas seguidas sem a contagem de falhas cair, ${TETOS_DOS_AGENTES.chamadasSemTesteAposVermelho} chamadas sem rodar teste depois de um vermelho, ou ${TETOS_DOS_AGENTES.impasseDoExecutorMs / 60_000} minutos sem alterar arquivo.`

/** A frase que o revisor recebe junto da régua de níveis: [bloqueia] numa fórmula ou num contrato diz a correção, ou manda para a triagem. */
export const FRASE_DO_REVISOR_SOBRE_BLOQUEIO =
  'Um [bloqueia] numa fórmula ou num contrato diz a correção que você espera, ou "decisão de contrato — triagem"; nunca só "corrija" (o dev da quinta atividade da REIN gastou 53 min provando que a fórmula não tinha a correção que o review pediu).'
