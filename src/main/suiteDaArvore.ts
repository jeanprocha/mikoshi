/**
 * A suíte inteira de um repositório nunca roda duas vezes na MESMA árvore (hash da árvore de trabalho) da mesma atividade (rodada 2 da REIN,
 * 15/11, item 3). Na rodada 2 a da Api começou 3 vezes em 7 min (cada `entregar_para_qa` + review + fechamento), em paralelo, em 2 CPUs: carga
 * 6-7, 348 s viraram 721 s e a do Web saiu vermelha falsa por carga. Quem chega com uma em curso na mesma árvore espera a MESMA promessa; quem
 * chega depois dela terminar recebe a medida pronta. Árvore que não dá para medir (hash nulo) não compartilha: sem prova de igualdade, roda.
 * Módulo à parte (e com `hash`/`executar` injetados) para o teste seco provar o comportamento sem git nem suíte de verdade.
 *
 * 16/11 (rodada 10 da REIN, item 3): neste processo roda UMA suíte inteira por vez, na ordem de chegada. A Api e o Web juntos, numa máquina
 * de 2 processadores, deram 946 s (sozinha, 392 s) e cinco "Test timed out in 5000ms" falsos. `iniciadaEm` e `ms` contam de quando a suíte
 * começa a rodar de verdade, não de quando entrou na fila. A suíte que sai diferente de 0 SÓ por tempo esgotado roda mais uma vez, ainda
 * sozinha na fila, e vale a segunda; a medida diz que repetiu e quais testes tinham estourado.
 */
import { comandoDeDentroDoEmbrulho } from './comandoDeDentro'
import { quantosFalharam, vermelhosDaSaida } from './vermelhosDaSuite'

export type MedidaBruta = {
  saida: string
  codigo: number
  ms: number
  iniciadaEm: string
  compartilhada: boolean
  /** Os testes que estouraram o tempo na primeira rodada, quando a suíte foi repetida uma vez por isso. */
  repetidaPorTempoEsgotado?: string[]
  /** 16/11: o PROCESSO da suíte foi morto no teto de tempo (não terminou): a saída é parcial e não vale como veredito. */
  cortadaNoTeto?: boolean
  /** 16/11: a suíte foi CANCELADA (`cancelar`) porque a árvore ia mudar; a saída é parcial e NADA dela vale como medida. `ms` é quanto rodou. */
  cancelada?: boolean
}
type Medida = Omit<MedidaBruta, 'compartilhada'>

export type DepsDaSuiteDaArvore = {
  hash: (pasta: string) => string | null
  executar: (pasta: string, comando: string, sinal?: AbortSignal) => Promise<{ saida: string; codigo: number; estourou?: boolean; cancelada?: boolean }>
  /** Função pura sobre a saída: os testes que falharam, se TODOS falharam por tempo esgotado; `null` nos demais casos. Sem ela, nunca repete. */
  soTempoEsgotado?: (saida: string) => string[] | null
}

const LIMITE_DE_PRONTAS = 24

export function criarSuiteDaArvore(deps: DepsDaSuiteDaArvore) {
  const emCurso = new Map<string, Promise<Medida>>()
  const prontas = new Map<string, Medida>()
  // A fila: cada suíte espera a anterior terminar (com sucesso ou não) antes de começar.
  let cauda: Promise<unknown> = Promise.resolve()
  const naFila = <T>(trabalho: () => Promise<T>): Promise<T> => {
    const rodando = cauda.then(trabalho, trabalho)
    cauda = rodando.catch(() => undefined)
    return rodando
  }
  // Os controles de aborto das suítes de cada atividade (na fila ou rodando): `cancelar(slug)` os aborta.
  // 20/11: com a pasta junto, para cancelar só a suíte do repositório cuja fase de código começou (antes abortava as de todos os repositórios da atividade).
  const controles = new Map<string, Set<{ controle: AbortController; pasta: string }>>()
  const rodarDeVerdade = async (pasta: string, comando: string, controle: AbortController): Promise<Medida> => {
    const iniciadaEm = new Date().toISOString()
    const inicio = Date.now()
    // Cancelada ainda na fila: nem começa.
    if (controle.signal.aborted) return { saida: '', codigo: 1, ms: 0, iniciadaEm, cancelada: true }
    let r = await deps.executar(pasta, comando, controle.signal)
    if (r.cancelada || controle.signal.aborted) return { saida: r.saida, codigo: r.codigo, ms: Date.now() - inicio, iniciadaEm, cancelada: true }
    let estouraram: string[] | null = null
    if (r.codigo !== 0 && deps.soTempoEsgotado) {
      estouraram = deps.soTempoEsgotado(r.saida)
      // Repete UMA vez, ainda sozinha na fila (nada entra no meio); o vermelho da segunda vale.
      if (estouraram?.length) r = await deps.executar(pasta, comando, controle.signal)
      else estouraram = null
    }
    if (r.cancelada || controle.signal.aborted) return { saida: r.saida, codigo: r.codigo, ms: Date.now() - inicio, iniciadaEm, cancelada: true }
    return { saida: r.saida, codigo: r.codigo, ms: Date.now() - inicio, iniciadaEm, ...(r.estourou ? { cortadaNoTeto: true } : {}), ...(estouraram ? { repetidaPorTempoEsgotado: estouraram } : {}) }
  }
  return {
    rodar(slug: string, pasta: string, comando: string): Promise<MedidaBruta> {
      const hash = deps.hash(pasta)
      const chave = hash ? `${slug}|${pasta}|${comando}|${hash}` : null
      if (chave) {
        const pronta = prontas.get(chave)
        if (pronta) return Promise.resolve({ ...pronta, compartilhada: true })
        const andando = emCurso.get(chave)
        if (andando) return andando.then((m) => ({ ...m, compartilhada: true }))
      }
      const controle = new AbortController()
      const registro = { controle, pasta }
      controles.set(slug, (controles.get(slug) ?? new Set()).add(registro))
      const p: Promise<Medida> = naFila(() => rodarDeVerdade(pasta, comando, controle)).finally(() => controles.get(slug)?.delete(registro))
      if (chave) {
        emCurso.set(chave, p)
        const largar = () => {
          if (emCurso.get(chave) === p) emCurso.delete(chave)
        }
        p.then(
          (m) => {
            largar()
            // Medida cancelada não é medida: nunca entra no cache de prontas (a próxima chamada na mesma árvore roda de verdade).
            if (m.cancelada) return
            prontas.set(chave, m)
            if (prontas.size > LIMITE_DE_PRONTAS) prontas.delete(prontas.keys().next().value as string)
          },
          largar
        )
      }
      return p.then((m) => ({ ...m, compartilhada: false }))
    },
    /**
     * 16/11: aborta as suítes (na fila ou rodando) desta atividade, porque uma fase de código vai mudar a árvore e a medida não valeria; devolve quantas.
     * A promessa de cada uma resolve com `cancelada: true`.
     * 20/11: com `pasta`, só as suítes daquela pasta (a fase de código de um repositório não muda a árvore dos outros, e cancelar a suíte alheia
     * deixou 12 testes quebrados sem medida por 7 h 31); sem `pasta`, todas, como antes.
     */
    cancelar(slug: string, pasta?: string): number {
      const todos = [...(controles.get(slug) ?? [])].filter((r) => pasta === undefined || r.pasta === pasta)
      for (const r of todos) r.controle.abort()
      return todos.length
    },
    /** Só para o teste. */
    emAndamento: (): number => emCurso.size
  }
}

/**
 * 16/11 (atividade só da Api): a suíte inteira foi morta no teto de 20 min (`ms: 1200296`) e a medida gravada trazia `codigo: 1` e UM vermelho
 * ("OsFiltroPorAtividadeTest"), lido da saída incompleta: tinha cara de veredito, e a Arquiteta e o cartão a leram como a suíte vermelha. Suíte
 * cortada NÃO terminou: não há verde nem vermelho. Os campos de veredito saem vazios (`vermelhos: []`, `falharam: null`), a marca `semVeredito` e o
 * teto em minutos entram, e a lista parcial fica só como informação (`vermelhosParciais`).
 */
export function camposDoVeredito(saida: string, cortadaNoTeto: boolean | undefined, tetoMs: number): { vermelhos: string[]; falharam: number | null; semVeredito?: true; tetoMin?: number; vermelhosParciais?: string[] } {
  const vermelhos = vermelhosDaSaida(saida)
  if (!cortadaNoTeto) return { vermelhos, falharam: quantosFalharam(saida) }
  return { vermelhos: [], falharam: null, semVeredito: true, tetoMin: Math.round(tetoMs / 60_000), ...(vermelhos.length ? { vermelhosParciais: vermelhos.slice(0, 30) } : {}) }
}

type MedidaParaORetorno = { repositorio: string; em: string; comando: string; codigo: number; falharam?: number | null; vermelhos?: string[]; semVeredito?: true; tetoMin?: number; aceitaPeloJean?: string }

/**
 * 20/11: o resultado da suíte inteira que a plataforma mediu, em UMA linha por repositório, para o retorno de `concluir_atividade`. Antes a suíte só
 * voltava à Arquiteta no caso dos vermelhos já aceitos: verde ou vermelho novo ficavam no registro e o agente concluía sem ter o número na mão.
 * Vale a medida mais recente de cada repositório. Comando sem o embrulho de contêiner (`comandoDeDentroDoEmbrulho`), o código de saída, quantos
 * falharam quando a saída disse, e a hora da medida (`horaDe`, Brasília na ponte). Suíte cortada no teto diz que não há veredito. Sem medida: vazio.
 */
export function linhasDaSuiteNoRetorno(medidas: readonly MedidaParaORetorno[] | undefined, horaDe: (iso: string) => string): string {
  if (!medidas?.length) return ''
  const maisRecente = new Map<string, MedidaParaORetorno>()
  for (const m of medidas) {
    const atual = maisRecente.get(m.repositorio)
    if (!atual || m.em >= atual.em) maisRecente.set(m.repositorio, m)
  }
  const linhas = [...maisRecente.values()].map((m) => {
    const comando = comandoDeDentroDoEmbrulho(m.comando).slice(0, 80)
    const estado = m.semVeredito ? `cortada no teto de ${m.tetoMin ?? '?'} min, SEM veredito` : m.codigo === 0 ? 'verde' : `VERMELHA${typeof m.falharam === 'number' ? ` (${m.falharam} falharam)` : ''}`
    const aceita = m.aceitaPeloJean ? '; vermelhos aceitos pelo Jean' : ''
    return `- ${m.repositorio || 'o projeto'}: \`${comando}\` — saída ${m.codigo}, ${estado}${aceita}; medida às ${horaDe(m.em)}`
  })
  return `\n\n**Suíte inteira (medida pela plataforma):**\n${linhas.join('\n')}`
}
