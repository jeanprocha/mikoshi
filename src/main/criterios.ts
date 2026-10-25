/**
 * G.28 §3 E5 — os critérios de aceite numerados da SPEC ("## Como saber que ficou certo"), numa função só.
 *
 * Eram DUAS cópias (`atividades.ts`, que compila para o bundle da VPS, e `documentosAprovados.ts`, para o do Windows) e as
 * duas divergiram: a de `documentosAprovados` não lia `**C4**` nem `C4 — texto`. Este módulo é puro, sem SDK nem Electron,
 * então os dois bundles importam a mesma regra. Se o formato aceito mudar, muda aqui — e só aqui.
 */

/** Um critério de aceite numerado: `id` é `C1`, `C2`… (explícito na SPEC, ou por posição quando ela não numerou). */
export type Criterio = { id: string; texto: string }

/**
 * Extrai os critérios de um texto de seção "Como saber que ficou certo". Formatos, na ordem em que aparecem:
 *
 *  - Com identificador: `- C1: texto`, `- C1. texto`, `C1: texto`, `C1. texto` (o "- " é opcional: nas duas atividades da
 *    REIN de 25/10 a Arquiteta escreveu "C1. texto" e a extração não leu nada), além de `- **C1**: texto` e `- C1 — texto`
 *    (a revisão da 0.4c da REIN veio assim e caiu na regra de posição, renumerada errado). O ponto exige espaço depois.
 *  - `1. texto` (ou `1) texto`) — lista numerada sem `Cn`: vira `C1` pela POSIÇÃO no array de critérios já extraídos.
 *  - `- texto` — bullet solto, sem identificador (formato anterior a esta mudança): mesma regra de posição.
 *
 * Prosa sem marcador de item nenhum devolve `[]`.
 */
export function extrairCriterios(corpoSecao: string): Criterio[] {
  const criterios: Criterio[] = []
  for (const linhaBruta of corpoSecao.split('\n')) {
    const linha = linhaBruta.trim()
    if (!linha) continue
    const comId = /^(?:-\s*)?(\*\*)?\s*([Cc]\d+)\s*(\*\*)?\s*(?::|—|–|-|\.(?=[\s*]))\s*(.+)$/.exec(linha)
    if (comId) {
      // `**C1.** texto`: o negrito fecha DEPOIS do separador, e o texto não leva as estrelas.
      const texto = comId[1] && !comId[3] ? comId[4].replace(/^\*\*\s*/, '') : comId[4]
      criterios.push({ id: comId[2].toUpperCase(), texto: texto.trim() })
      continue
    }
    const semId = /^(?:\d+[.)]|-)\s+(.+)$/.exec(linha)
    if (semId) {
      criterios.push({ id: `C${criterios.length + 1}`, texto: semId[1].trim() })
    }
  }
  return criterios
}
