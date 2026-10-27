/**
 * G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11) — a LINHA DO TEMPO de uma
 * atividade: fato, não fala. O Jean: "a minha ideia seria um card que mostra
 * o timeline da atividade, ação por ação feita na atividade pela Arquiteta."
 *
 * PURO de propósito (sem Electron, sem `fs`, sem `child_process`) — mesmo
 * padrão de `atividadesVivas.ts`/`costura.ts`: dá para provar a seco
 * (`npm run test:linha-do-tempo`) sem subir o app inteiro. Quem chama
 * (`TrabalhoService` em `trabalho.ts`) é quem sabe ONDE cada fonte mora (o
 * JSONL, o `historico.md` por SSH) e decide quando chamar cada função daqui.
 *
 * Quatro funções, quatro responsabilidades:
 * - `diferencaDeResumos`: as transições de `ResumoAtividade` viram eventos.
 * - `eventosDoHistorico`: os títulos de `historico.md` viram eventos.
 * - `mesclar`: junta quantas listas vierem, ordena por hora, sem duplicar.
 * - `mudouDeAtividade`: G.17 §J.1 — a linha do tempo é DA ATIVIDADE, não do
 *   projeto; esta função só diz SE trocou, quem zera o que é `trabalho.ts`.
 *
 * NADA aqui inventa fato novo — cada evento é a tradução de algo que já
 * existia em outro lugar (o resumo que a arquiteta já emitia, a pergunta que
 * já atravessava o canal, a anotação que ela já escrevia). Ver o comentário
 * de `EventoDaLinhaDoTempo` em `shared/types.ts`.
 */
import type { EventoDaLinhaDoTempo, ResumoAtividade } from '../shared/types'

type FaseResumo = NonNullable<ResumoAtividade>['fases'][number]

/** Uma fase "de antes" quando ela nasceu SÓ nesta comparação (acrescentada) — equivale a nunca ter rodado. */
const FASE_INEXISTENTE: Pick<FaseResumo, 'estado' | 'tentativa'> = {
  estado: 'pendente',
  tentativa: 0
}

/**
 * As transições de UM projeto, de um `ResumoAtividade` para o próximo —
 * chamada uma vez por linha `atividade` do JSONL (`case 'atividade'` em
 * `trabalho.ts`), com `antes` sendo o último resumo visto DAQUELE projeto
 * (não o último de qualquer projeto — ver o comentário de
 * `ultimoResumoLinhaDoTempo` em `trabalho.ts`).
 *
 * `antes === null` (primeiro resumo visto) só produz `registrada` — não dá
 * para saber que transição aconteceu sem um "antes" de verdade, e inventar
 * uma seria exatamente o que este módulo existe para não fazer.
 *
 * `depois === null` depois de `antes` vivo é como `concluir`/`cancelar`
 * aparecem no resumo de verdade (`atividades.ts`: os dois vão direto para
 * `avisar(null)`, sem estado intermediário visível) — sem como distinguir os
 * dois só pelo resumo, cai em `concluida` por padrão (ver §11 do doc, "Decisões
 * tomadas sem o Jean").
 */
export function diferencaDeResumos(
  antes: ResumoAtividade,
  depois: ResumoAtividade,
  em: number
): EventoDaLinhaDoTempo[] {
  if (antes === null) {
    return depois === null ? [] : [{ tipo: 'registrada', em, texto: 'atividade registrada' }]
  }
  if (depois === null) {
    return [{ tipo: 'concluida', em, texto: 'atividade concluída' }]
  }

  const eventos: EventoDaLinhaDoTempo[] = []

  // A MESMA transição (spec → aguardando-ok) conta duas coisas verdadeiras:
  // a SPEC terminou de ser escrita, e o plano foi proposto — ver §11 do doc.
  if (antes.estado === 'spec' && depois.estado === 'aguardando-ok') {
    eventos.push({ tipo: 'spec-escrita', em, texto: 'SPEC escrita' })
  }
  // G.29: com PO, a SPEC aprovada leva `spec → plano` (a Arquiteta escreve o plano depois) e `plano → aguardando-ok` é só o plano
  // proposto — a "SPEC escrita" cai AQUI, no ok dela, e não duas vezes (a regra de cima só vale para o ok único, sem PO).
  if (antes.estado === 'spec' && depois.estado === 'plano') {
    eventos.push({ tipo: 'spec-escrita', em, texto: 'SPEC escrita' })
  }
  if (antes.estado !== 'aguardando-ok' && depois.estado === 'aguardando-ok') {
    eventos.push({ tipo: 'plano-proposto', em, texto: 'propôs o plano' })
  }
  if (antes.estado === 'aguardando-ok' && depois.estado === 'executando') {
    eventos.push({ tipo: 'plano-aprovado', em, texto: 'plano aprovado — começou a executar' })
  }
  if (depois.estado === 'concluida' && antes.estado !== 'concluida') {
    eventos.push({ tipo: 'concluida', em, texto: 'atividade concluída' })
  }
  if (depois.estado === 'cancelada' && antes.estado !== 'cancelada') {
    eventos.push({ tipo: 'cancelada', em, texto: 'atividade cancelada' })
  }

  // Por NÚMERO — identidade, não posição (mesma régua de `Fase.numero` em
  // atividades.ts): uma fase acrescentada no meio não confunde a comparação.
  const fasesAntes = new Map(antes.fases.map((f) => [f.numero, f]))
  for (const fase of depois.fases) {
    const antesFase = fasesAntes.get(fase.numero) ?? FASE_INEXISTENTE
    if (antesFase.estado !== 'ok' && fase.estado === 'ok') {
      eventos.push({
        tipo: 'fase-concluida',
        em,
        numero: fase.numero,
        nome: fase.nome,
        tentativa: fase.tentativa,
        texto: `fase ${fase.numero} · ${fase.nome} — concluída (${fase.tentativa}ª tentativa)`
      })
    } else if (
      antesFase.estado === 'em-curso' &&
      fase.estado !== 'em-curso' &&
      fase.tentativa > antesFase.tentativa
    ) {
      // Voltou de em-curso SEM chegar a 'ok', com a tentativa subindo — a
      // fase não passou e reabriu (`marcarFase` com veredito de falha grava
      // 'pendente' e incrementa `tentativa`, atividades.ts).
      eventos.push({
        tipo: 'fase-reaberta',
        em,
        numero: fase.numero,
        nome: fase.nome,
        tentativa: fase.tentativa,
        texto: `fase ${fase.numero} · ${fase.nome} — não passou, reabre para a ${fase.tentativa}ª tentativa`
      })
    } else if (antesFase.estado !== 'em-curso' && fase.estado === 'em-curso') {
      eventos.push({
        tipo: 'fase-iniciada',
        em,
        numero: fase.numero,
        nome: fase.nome,
        tentativa: fase.tentativa,
        texto: `fase ${fase.numero} · ${fase.nome} — iniciada (${fase.tentativa}ª tentativa)`
      })
    }
  }

  return eventos
}

/** Casa a hora do TÍTULO ("... (hh:mm)", no fim da linha) — o mesmo formato que `horaAgora()`/`apendar` gravam em atividades.ts. */
const REGEX_HORA_TITULO = /\((\d{2}:\d{2})\)\s*$/

/**
 * As anotações de UM `historico.md` — cada `## Título (hh:mm)` vira um
 * evento `anotacao`. As seções `### Fase N · tentativa M (hh:mm)` do MESMO
 * arquivo (a evidência de cada fase, escrita por `apendar` em atividades.ts)
 * NÃO viram evento próprio — a fase já tem `fase-iniciada`/`fase-concluida`/
 * `fase-reaberta` vindos do resumo (`diferencaDeResumos`); elas só marcam
 * onde termina o corpo do `##` anterior, para o corpo da anotação não
 * engolir a narrativa de fase inteira que vem depois.
 *
 * `dataBase` (`AAAA-MM-DD`) é a data da PASTA da atividade — o slug (ver
 * `dataDoSlug` em `trabalho.ts`) — porque o cabeçalho só carrega a hora,
 * nunca o dia; uma atividade que atravessa a meia-noite fica com todo
 * cabeçalho na mesma data (degradar aceitável: raro, e sem outro jeito de
 * saber sem inventar).
 */
export function eventosDoHistorico(markdown: string, dataBase: string): EventoDaLinhaDoTempo[] {
  if (!markdown.trim()) return []
  const linhas = markdown.split('\n')

  type Cabecalho = { nivel: number; titulo: string; hora: string | null; linha: number }
  const cabecalhos: Cabecalho[] = []
  for (let i = 0; i < linhas.length; i++) {
    const m = linhas[i].match(/^(#{2,3})\s+(.*)$/)
    if (!m) continue
    const resto = m[2].trim()
    const horaMatch = resto.match(REGEX_HORA_TITULO)
    cabecalhos.push({
      nivel: m[1].length,
      titulo: horaMatch ? resto.slice(0, horaMatch.index).trim() : resto,
      hora: horaMatch ? horaMatch[1] : null,
      linha: i
    })
  }

  const eventos: EventoDaLinhaDoTempo[] = []
  for (let i = 0; i < cabecalhos.length; i++) {
    const c = cabecalhos[i]
    // Só nível 2 (`##`) vira anotação; `###` (fase) só serviu de fronteira
    // para o `##` anterior, acima — sem hora no título também não conta:
    // não é o formato que `apendar` gera, não dá para posicionar na linha.
    if (c.nivel !== 2 || !c.hora) continue

    const fimBloco = cabecalhos[i + 1]?.linha ?? linhas.length
    const corpo = linhas
      .slice(c.linha + 1, fimBloco)
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .slice(0, 2)
      .join('\n')

    const em = new Date(`${dataBase}T${c.hora}:00`).getTime()
    if (!Number.isFinite(em)) continue

    eventos.push({ tipo: 'anotacao', em, titulo: c.titulo, corpo, texto: `anotou: ${c.titulo}` })
  }
  return eventos
}

/** `numero`/`tentativa` só existem nas variantes de fase — o resto da chave fica vazio, e o `tipo` sozinho já separa os tipos entre si. */
function chaveDoEvento(e: EventoDaLinhaDoTempo): string {
  const numero = 'numero' in e ? e.numero : ''
  const tentativa = 'tentativa' in e ? e.tentativa : ''
  return `${e.tipo}:${numero}:${tentativa}:${e.em}`
}

/**
 * Junta quantas listas vierem, ordena por hora (estável — `Array.sort` é
 * estável desde ES2019/V8 atual) e descarta duplicata pela chave
 * `tipo+fase+tentativa+hora`.
 *
 * A ESTABILIDADE da chave é o que permite `TrabalhoService` reconstruir
 * `eventosLinhaDoTempo` do ZERO a cada reconexão (o `tail` relê o JSONL
 * inteiro desde a linha 0, mesmo padrão do espelho) sem duplicar nada: o
 * MESMO evento, relido, sempre produz a MESMA chave — `em` vem de
 * `quando(msg)`, carimbado na ORIGEM pela ponte, não pela hora da leitura.
 */
export function mesclar(...listas: EventoDaLinhaDoTempo[][]): EventoDaLinhaDoTempo[] {
  const vistos = new Set<string>()
  const juntos: EventoDaLinhaDoTempo[] = []
  for (const lista of listas) {
    for (const evento of lista) {
      const chave = chaveDoEvento(evento)
      if (vistos.has(chave)) continue
      vistos.add(chave)
      juntos.push(evento)
    }
  }
  return juntos.sort((a, b) => a.em - b.em)
}

/**
 * G.17 §J.1 (docs/G17-DECISOES-NA-CONVERSA.md §J.1) — "a linha do tempo
 * guardou a atividade anterior": o bug era `eventosLinhaDoTempo`/
 * `ultimoResumoLinhaDoTempo`/`historicoLinhaDoTempo` (trabalho.ts) serem
 * mapas POR PROJETO, nunca por atividade — ao trocar de atividade no mesmo
 * projeto, os eventos da anterior continuavam na lista.
 *
 * Esta função só responde "trocou de atividade?" — QUEM zera os quatro mapas
 * é `trabalho.ts` (`case 'atividade'`), porque só ele sabe onde cada um mora.
 *
 * `true` só quando dá para ter CERTEZA de que trocou: os dois resumos vivos
 * (nenhum `null`) e os dois com `slug` (string) — e os slugs diferentes. Um
 * `slug` ausente (JSONL antigo, de antes do G.13 §9) faz cair em `false` —
 * mantém o comportamento de hoje em vez de arriscar um falso positivo que
 * zeraria a linha do tempo à toa. `antes === null` também é `false`: não há
 * atividade anterior nenhuma para "trocar de", então não há o que zerar.
 */
export function mudouDeAtividade(antes: ResumoAtividade, depois: ResumoAtividade): boolean {
  if (antes === null || depois === null) return false
  if (typeof antes.slug !== 'string' || typeof depois.slug !== 'string') return false
  return antes.slug !== depois.slug
}

/**
 * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.3) — a linha do tempo de uma
 * atividade FECHADA (do backlog), para o seletor da dock lateral: sem JSONL
 * (a sessão já acabou) e sem nó `agora`, só o que sobrevive em disco —
 * `historico.md` e o `atividade.json` da pasta.
 *
 * `eventosDoHistorico(historico, dataBase)` quando há `dataBase` (a data da
 * PASTA, extraída do slug por quem chama — `dataDoSlug`, trabalho.ts); sem
 * ela, nenhuma anotação tem como ganhar hora (o cabeçalho só carrega
 * `hh:mm`), então esta função não inventa uma data e devolve só o
 * fechamento. Mais um evento `concluida`/`cancelada` (`estado === 'cancelada'`
 * decide qual) no instante `concluidaEm`, só quando essa string PARSEIA
 * (`Date.parse`) — `concluidaEm` ausente ou inválido não produz evento
 * nenhum, mesma régua de "nunca inventar fato" do resto deste arquivo.
 *
 * Passa por `mesclar` como as outras fontes — o evento de fechamento cai no
 * lugar certo da ordem (normalmente no FIM, por ser o último acontecimento
 * da atividade) e nunca duplica se `pedirLinhaDoTempo` (trabalho.ts) chamar
 * de novo com os mesmos dados.
 */
export function eventosDeAtividadeFechada(
  historico: string,
  dataBase: string | null,
  estado: string,
  concluidaEm: string | null
): EventoDaLinhaDoTempo[] {
  const eventosHistorico = dataBase ? eventosDoHistorico(historico, dataBase) : []
  const em = concluidaEm ? Date.parse(concluidaEm) : NaN
  const eventoFechamento: EventoDaLinhaDoTempo[] = Number.isFinite(em)
    ? [
        estado === 'cancelada'
          ? { tipo: 'cancelada' as const, em, texto: 'atividade cancelada' }
          : { tipo: 'concluida' as const, em, texto: 'atividade concluída' }
      ]
    : []
  return mesclar(eventosHistorico, eventoFechamento)
}
