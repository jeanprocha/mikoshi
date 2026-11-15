/**
 * A suíte inteira de um repositório nunca roda duas vezes na MESMA árvore (hash da árvore de trabalho) da mesma atividade (rodada 2 da REIN,
 * 15/11, item 3). Na rodada 2 a da Api começou 3 vezes em 7 min (cada `entregar_para_qa` + review + fechamento), em paralelo, em 2 CPUs: carga
 * 6-7, 348 s viraram 721 s e a do Web saiu vermelha falsa por carga. Quem chega com uma em curso na mesma árvore espera a MESMA promessa; quem
 * chega depois dela terminar recebe a medida pronta. Árvore que não dá para medir (hash nulo) não compartilha: sem prova de igualdade, roda.
 * Módulo à parte (e com `hash`/`executar` injetados) para o teste seco provar o comportamento sem git nem suíte de verdade.
 */
export type MedidaBruta = { saida: string; codigo: number; ms: number; iniciadaEm: string; compartilhada: boolean }
type Medida = Omit<MedidaBruta, 'compartilhada'>

export type DepsDaSuiteDaArvore = {
  hash: (pasta: string) => string | null
  executar: (pasta: string, comando: string) => Promise<{ saida: string; codigo: number }>
}

const LIMITE_DE_PRONTAS = 24

export function criarSuiteDaArvore(deps: DepsDaSuiteDaArvore) {
  const emCurso = new Map<string, Promise<Medida>>()
  const prontas = new Map<string, Medida>()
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
      const iniciadaEm = new Date().toISOString()
      const inicio = Date.now()
      const p: Promise<Medida> = deps.executar(pasta, comando).then(({ saida, codigo }) => ({ saida, codigo, ms: Date.now() - inicio, iniciadaEm }))
      if (chave) {
        emCurso.set(chave, p)
        const largar = () => {
          if (emCurso.get(chave) === p) emCurso.delete(chave)
        }
        p.then(
          (m) => {
            largar()
            prontas.set(chave, m)
            if (prontas.size > LIMITE_DE_PRONTAS) prontas.delete(prontas.keys().next().value as string)
          },
          largar
        )
      }
      return p.then((m) => ({ ...m, compartilhada: false }))
    },
    /** Só para o teste. */
    emAndamento: (): number => emCurso.size
  }
}
