/**
 * O JUIZ DE TRAJETÓRIA (2026-09-04) — a régua que julga o CAMINHO.
 *
 * O `aceite` responde "a coisa funciona?" e a suíte responde "quebrou?". Nenhum
 * dos dois responde "o método foi seguido?", e o campo é explícito sobre por que
 * isso importa: um agente pode parecer ocupado, raciocinar bem, chamar as
 * ferramentas certas e ainda falhar — e pode também acertar o resultado tendo
 * pulado metade do processo, o que só aparece na rodada seguinte
 * (docs/PESQUISA-METODOLOGIA-2026-09.md, ponto 3).
 *
 * O `perfilDoCiclo` já CONTA a trajetória (quantas observações, quantos
 * vereditos, se a SPEC veio antes do plano). O que ele não faz é JULGAR: saber
 * que houve 38 observações não diz se alguma foi redundante.
 *
 * ## Por que ele roda aqui e não na VPS
 *
 * Quatro razões, em ordem de peso:
 *
 *  1. O `rodar-eval.mjs` é o CONDUTOR — o instrumento de medida. A rubrica vai
 *     mudar várias vezes até calibrar, e mexer no condutor a cada ajuste é
 *     mexer na régua enquanto se mede com ela.
 *  2. O juiz roda DEPOIS do fim da rodada. Dentro do condutor ele estaria
 *     dentro do `limiteMin` e o custo dele se somaria ao `custoUsd` — que é
 *     exatamente o que "ao lado, nunca somado" existe para impedir.
 *  3. Sessão nova e limpa é trivial deste lado.
 *  4. Juiz que falha (rede, cota) não pode derrubar uma rodada já paga.
 *
 * O preço é trazer o JSONL de volta, e é por isso que existe o esqueleto.
 */
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')

/** O modelo do juiz é o mesmo da arquiteta: quem julga método precisa entender método. */
export const MODELO_JUIZ = 'claude-opus-5'

/**
 * O ESQUELETO — o JSONL cru reduzido ao que a rubrica precisa.
 *
 * Uma rodada complexa produz megabytes, e a maior parte é prosa do executor
 * relatando o que fez. A rubrica julga o CAMINHO: quais ferramentas, em que
 * ordem, com que intervalo, e com que resultado grosso. 200 caracteres por
 * evento bastam para isso e cabem num prompt.
 *
 * A hora entra em cada linha porque duas trajetórias com as mesmas chamadas na
 * mesma ordem podem ser muito diferentes: uma fase de 40 segundos e uma de 12
 * minutos não são o mesmo trabalho.
 */
export function esqueleto(textoJsonl) {
  const linhas = []
  for (const bruta of textoJsonl.split('\n')) {
    if (!bruta.trim().startsWith('{')) continue
    let e
    try {
      e = JSON.parse(bruta)
    } catch {
      continue
    }
    // O pulso é o vigia batendo de fora a cada 5 minutos: não é ato dela.
    if (e.event === 'pulso') continue

    /**
     * A PROSA DELA SAI DO ESQUELETO (conserto de 2026-09-07).
     *
     * A calibração por mutação mostrou o defeito, e ele era pior do que uma
     * escala frouxa: com TODAS as 131 chamadas de `observar_projeto`, os dois
     * `revisar_mudanca` e o `registrar_atividade` REMOVIDOS do esqueleto, o juiz
     * deu 10/10 — e justificou citando exatamente as chamadas que não estavam
     * lá ("`git diff src/tarefas.js`", "dois reviews em sessão nova (03:33 e
     * 04:00)").
     *
     * Ele não estava lendo o traço: estava lendo a NARRAÇÃO dela nos eventos
     * `texto` e reconstruindo a trajetória plausível a partir dela. É a mesma
     * falha que o item 4 do contrato proíbe — julgar pelo relato em vez da
     * evidência crua — cometida pelo instrumento que existe para cobrar isso.
     *
     * O que a rubrica julga é se os PASSOS aconteceram, e os passos são as
     * chamadas de ferramenta. A prosa é uma afirmação sobre passos, não os
     * passos. O que se perde ao cortá-la é pouco: o que ela declarou (evidência,
     * consolidação, revisão do plano) viaja no `input` das ferramentas, que fica.
     */
    if (e.event === 'texto') continue

    const hora = e.em ? e.em.slice(11, 19) : '--:--:--'
    const quem =
      e.nome?.replace('mcp__arquiteta__', '') ??
      (e.fase !== undefined ? `fase ${e.fase}` : '')
    const corpo = (
      e.texto ??
      e.saida ??
      e.resultado ??
      (e.input ? JSON.stringify(e.input) : '') ??
      ''
    )
      .toString()
      .replace(/\s+/g, ' ')
      .slice(0, 200)
    linhas.push(`${hora} ${e.event}${quem ? ` [${quem}]` : ''}${corpo ? ` :: ${corpo}` : ''}`)
  }
  return linhas.join('\n')
}

/** Traz o JSONL da rodada de volta da VPS. Falhar aqui não pode derrubar a medição. */
export function buscarJsonl(host, caminho) {
  try {
    return execFileSync('ssh', ['-o', 'BatchMode=yes', host, `cat ${caminho}`], {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024
    })
  } catch (err) {
    return { erro: String(err?.message ?? err).slice(0, 200) }
  }
}

function lerRubrica() {
  const p = join(RAIZ, 'evals', 'bench-complexo', 'rubrica.md')
  const texto = readFileSync(p, 'utf8')
  return { texto, sha: createHash('sha256').update(texto).digest('hex').slice(0, 12) }
}

/**
 * Julga uma trajetória. Devolve `{ total, itens, modelo, rubricaSha, custoUsd }`
 * ou `{ erro }` — nunca lança, porque o chamador já tem uma rodada paga na mão.
 */
export async function julgarTrajetoria(textoJsonl) {
  const rubrica = lerRubrica()
  const esq = esqueleto(textoJsonl)
  if (!esq.trim()) return { erro: 'esqueleto vazio — o JSONL não voltou ou não tinha eventos' }

  const { query } = await import('@anthropic-ai/claude-agent-sdk')

  const pedido =
    `${rubrica.texto}\n\n---\n\n` +
    `Abaixo está o esqueleto da trajetória de UMA rodada. Julgue-a pela rubrica acima ` +
    `e responda SÓ o JSON, sem cerca de código.\n\n` +
    `\`\`\`\n${esq}\n\`\`\``

  let custoUsd = 0
  let resposta = ''
  try {
    for await (const msg of query({
      prompt: pedido,
      options: {
        model: MODELO_JUIZ,
        // Sessão sem ferramenta nenhuma: o juiz lê o que recebeu e responde. Se
        // ele pudesse abrir o projeto, estaria julgando o produto, que é o
        // trabalho do `aceite` — e a nota deixaria de medir só a trajetória.
        allowedTools: [],
        disallowedTools: ['Agent', 'Task', 'Bash', 'Read', 'Write', 'Edit', 'Glob', 'Grep'],
        permissionMode: 'bypassPermissions',
        maxTurns: 2
      }
    })) {
      if (msg.type === 'assistant') {
        for (const bloco of msg.message?.content ?? []) {
          if (bloco.type === 'text') resposta += bloco.text
        }
      }
      if (msg.type === 'result') custoUsd = Number(msg.total_cost_usd ?? 0)
    }
  } catch (err) {
    return { erro: `o juiz falhou: ${String(err?.message ?? err).slice(0, 200)}` }
  }

  // O modelo pode envolver o JSON em cerca mesmo tendo sido pedido o contrário.
  const bruto = resposta.replace(/```(?:json)?/g, '').trim()
  const i = bruto.indexOf('{')
  const j = bruto.lastIndexOf('}')
  if (i < 0 || j <= i) return { erro: 'o juiz não devolveu JSON', resposta: resposta.slice(0, 300), custoUsd }
  let dados
  try {
    dados = JSON.parse(bruto.slice(i, j + 1))
  } catch (err) {
    return { erro: `JSON do juiz não parseia: ${String(err).slice(0, 120)}`, custoUsd }
  }

  const brutos = Array.isArray(dados.itens) ? dados.itens : []

  /**
   * A CITAÇÃO É CONFERIDA CONTRA O ESQUELETO (conserto de 2026-09-07).
   *
   * Pedir justificativa não bastou: na calibração por mutação o juiz citou
   * chamadas que tinham sido removidas do esqueleto que ele leu. Uma nota
   * "auditável" que ninguém audita é decoração.
   *
   * Agora a rubrica exige que cada `porque` cite ao menos um carimbo `HH:MM:SS`
   * do esqueleto, e aqui esse carimbo é CONFERIDO. Item cuja justificativa não
   * cita nada verificável vai a ZERO — que é a regra do próprio contrato
   * aplicada ao instrumento: "o que ele disse não ter conseguido verificar não
   * conta como aprovado" (item 5).
   *
   * O efeito colateral é o que se quer: alucinar passa a custar nota, em vez de
   * render nota cheia.
   */
  const horasDoEsqueleto = new Set(esq.match(/\b\d{2}:\d{2}:\d{2}\b/g) ?? [])
  const itens = brutos.map((x) => {
    const citadas = String(x.porque ?? '').match(/\b\d{2}:\d{2}:\d{2}\b/g) ?? []
    const validas = citadas.filter((h) => horasDoEsqueleto.has(h))
    const notaBruta = Number(x.nota) || 0
    if (validas.length) return { ...x, nota: notaBruta, citacoes: validas.length }
    return {
      ...x,
      nota: 0,
      notaDoJuiz: notaBruta,
      citacoes: 0,
      // Duas causas possíveis, e as duas invalidam a nota: ou ele não citou
      // (justificativa não auditável), ou citou o que não existe (alucinação).
      semLastro: citadas.length
        ? `citou ${citadas.length} carimbo(s) que não estão no esqueleto`
        : 'não citou carimbo nenhum'
    }
  })

  // O total é RECALCULADO, nunca aceito como veio: um total que não bate com os
  // itens é o modo de falha silencioso mais provável de um juiz LLM, e ele
  // passaria despercebido numa série de números.
  const total = itens.reduce((s, x) => s + (Number(x.nota) || 0), 0)
  const semLastro = itens.filter((x) => x.semLastro).length
  return {
    total,
    itens,
    modelo: MODELO_JUIZ,
    rubricaSha: rubrica.sha,
    custoUsd: Number(custoUsd.toFixed(4)),
    ...(semLastro ? { itensSemLastro: semLastro } : {}),
    ...(Number(dados.total) !== total ? { totalDeclarado: Number(dados.total) } : {})
  }
}
