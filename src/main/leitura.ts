/**
 * G.20 §3 (docs/G20-AJUSTES-DE-INTERFACE.md §3) — "ouvir": o alto-falante de
 * uma fala dela lê a mensagem inteira em voz alta. `markdownParaFala` é a
 * parte pura: markdown → texto falável, sem `fs`/`electron`/sidecar por
 * perto, para `scripts/testar-leitura.mjs` bundlar e testar sem o app de
 * pé — mesmo desenho de `costura.ts`/`especulacao.ts`.
 *
 * Não é o mesmo `paraFala` de `sentencas.ts` (que limpa a RESPOSTA que já
 * está sendo falada em streaming, sentença a sentença): aqui o texto
 * inteiro chega de uma vez (uma mensagem já pronta do histórico), e as
 * regras são um pouco diferentes por pedido explícito — cerca de código vira
 * a frase "Trecho de código." (não "Mandei o código no chat.", que não faz
 * sentido para uma mensagem antiga sendo relida), tabela vira valores
 * separados por vírgula (não some da fala), lista vira uma frase por item.
 *
 * Nunca lança: entrada que não é string, ou qualquer erro de regex
 * inesperado, devolve string vazia.
 */

// Linha que parece separador de tabela: só hífens/dois-pontos por célula
// (`---`, `:---:`, `---|:--`). Célula vazia (colunas vazias em `||`) não
// invalida — só interessa se TODA célula não-vazia bate com o padrão.
const CELULA_SEPARADORA = /^:?-{1,}:?$/

/** Marcador de lista: `-`/`*`/`+` ou `1.`/`1)`, seguido de espaço. */
const REGEX_ITEM_DE_LISTA = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/

/** Cabeçalho ATX: até 3 espaços, 1-6 `#`, espaço, o texto. */
const REGEX_CABECALHO = /^\s{0,3}#{1,6}\s+(.*)$/

/** Pontuação que já fecha frase — não precisa de ponto final artificial. */
const TERMINA_FRASE = /[.!?…:;,]$/

/**
 * Linha de régua horizontal (`---`, `***`, `___`, com espaços em volta) —
 * G.20 §5.3 (docs/G20-AJUSTES-DE-INTERFACE.md §5.3): na fala isto não
 * existe, mas antes desta regra a linha sobrevivia até `DivisorDeSentencas`
 * (`sentencas.ts`), que trata exatamente este padrão como o separador
 * "resumo falável / detalhes" e calava o resto do turno — errado para a
 * leitura pedida (o pedido era ler TUDO). Mesmo padrão de três caracteres
 * que `SEPARADOR_DETALHES` usa em `sentencas.ts`, para as duas regras
 * nunca discordarem sobre o que É uma régua.
 */
const REGEX_REGUA_HORIZONTAL = /^[ \t]*(?:---|\*\*\*|___)[ \t]*$/

function celulasDaLinha(linha: string): string[] {
  return linha
    .split('|')
    .map((c) => c.trim())
    .filter((c) => c.length > 0)
}

function ehLinhaSeparadoraDeTabela(celulas: string[]): boolean {
  return celulas.length > 0 && celulas.every((c) => CELULA_SEPARADORA.test(c))
}

/** Markdown (uma mensagem inteira, já pronta) → texto para o TTS ler. Nunca lança. */
export function markdownParaFala(md: string): string {
  try {
    if (typeof md !== 'string' || !md) return ''

    let t = md.replace(/\r\n/g, '\n').replace(/\r/g, '\n')

    // Cercas de código: o bloco INTEIRO (crases triplas, fechada ou não até
    // o fim do texto) vira uma frase fixa — o código em si nunca é lido.
    t = t.replace(/```[\s\S]*?```/g, '\n\nTrecho de código.\n\n')
    t = t.replace(/```[\s\S]*$/g, '\n\nTrecho de código.\n\n')

    // HTML solto: a tag some, o texto entre elas fica.
    t = t.replace(/<[^>]+>/g, '')

    // Imagens antes de links (a sintaxe de imagem é `!` + a de link) — vira
    // o alt, ou nada quando o alt está vazio.
    t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')

    // Crase inline: o conteúdo fica, a crase some.
    t = t.replace(/`([^`]+)`/g, '$1')

    // Ênfase: `**negrito**`, `__negrito__`, `*itálico*`, `_itálico_`,
    // `~~riscado~~` — o conteúdo fica. Negrito antes de itálico (senão o
    // par duplo de asteriscos/underscore casa como dois itálicos colados).
    // `_itálico_` exige borda de palavra dos dois lados — sem isto,
    // `variavel_com_underscore` virava lixo (não é ênfase nenhuma).
    t = t.replace(/~~([^~]+)~~/g, '$1')
    t = t.replace(/\*\*([^*]+)\*\*/g, '$1')
    t = t.replace(/__([^_]+)__/g, '$1')
    t = t.replace(/\*([^*]+)\*/g, '$1')
    t = t.replace(/(?<![\wÀ-ſ])_([^_\n]+)_(?![\wÀ-ſ])/g, '$1')

    // O resto (cabeçalho, citação, lista, tabela, linhas em branco) é
    // por-linha: cada construção só faz sentido olhando a linha inteira.
    const linhasFinais: string[] = []
    for (const linhaBruta of t.split('\n')) {
      let linha = linhaBruta

      // Régua horizontal: some por completo (não vira linha em branco
      // extra — o colapso de `\n{3,}` mais abaixo cuida do resto).
      if (REGEX_REGUA_HORIZONTAL.test(linha)) continue

      // Blockquote: `>`/`> >` aninhado no início.
      linha = linha.replace(/^(?:\s*>\s?)+/, '')

      const cabecalho = linha.match(REGEX_CABECALHO)
      if (cabecalho) {
        linha = cabecalho[1]
      } else if (linha.includes('|')) {
        // Tabela: qualquer linha com `|` — a linha separadora (`---|---`)
        // some por completo, a linha de dados vira "valor, valor, valor".
        const celulas = celulasDaLinha(linha)
        if (ehLinhaSeparadoraDeTabela(celulas)) continue
        linha = celulas.join(', ')
      } else {
        const item = linha.match(REGEX_ITEM_DE_LISTA)
        if (item) {
          const conteudo = item[1].trim()
          linha = conteudo && !TERMINA_FRASE.test(conteudo) ? `${conteudo}.` : conteudo
        }
      }

      linhasFinais.push(linha)
    }

    let resultado = linhasFinais.join('\n')
    // Espaço/tab repetido (sobra de token removido no meio de uma linha) →
    // um espaço só; nunca mexe nas quebras de linha aqui.
    resultado = resultado.replace(/[ \t]{2,}/g, ' ')
    resultado = resultado.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n')
    // Linhas em branco múltiplas → uma.
    resultado = resultado.replace(/\n{3,}/g, '\n\n')
    resultado = resultado.trim()

    return resultado
  } catch {
    return ''
  }
}

/**
 * Ordem de preferência do corte dentro de `dividirUma`: a ÚLTIMA vírgula
 * antes do limite; sem vírgula, o último ponto-e-vírgula; sem nenhum dos
 * dois, o último dois-pontos; sem nenhum dos três, o último espaço — nunca
 * no meio de uma palavra.
 */
const SEPARADORES_DE_CORTE = [',', ';', ':', ' ']

/** Acha onde cortar `texto` para que o pedaço antes do corte caiba em `max`. Devolve o ÍNDICE logo depois do separador escolhido (o separador fica no pedaço de trás, como uma vírgula deveria). */
function acharCorte(texto: string, max: number): number {
  const janela = texto.slice(0, max)
  for (const separador of SEPARADORES_DE_CORTE) {
    const idx = janela.lastIndexOf(separador)
    if (idx > 0) return idx + 1
  }
  // Sem separador nenhum antes do limite (uma "palavra" gigante, sem
  // pontuação nem espaço) — nunca corta no meio dela: avança até o
  // primeiro espaço DEPOIS do limite, ou leva o texto inteiro se não
  // houver nenhum.
  const proximoEspaco = texto.indexOf(' ', max)
  return proximoEspaco === -1 ? texto.length : proximoEspaco + 1
}

/** Corta UMA sentença longa em pedaços que cabem em `max`, repetidamente. Nunca devolve pedaço vazio. */
function dividirUma(sentenca: string, max: number): string[] {
  const pedacos: string[] = []
  let resto = sentenca.trim()
  while (resto.length > max) {
    const corte = acharCorte(resto, max)
    const pedaco = resto.slice(0, corte).trim()
    if (pedaco) pedacos.push(pedaco)
    resto = resto.slice(corte).trim()
  }
  if (resto) pedacos.push(resto)
  return pedacos
}

/**
 * G.20 §5.3 (docs/G20-AJUSTES-DE-INTERFACE.md §5.3): sentença acima de
 * `max` caracteres é cortada na última vírgula, ponto-e-vírgula,
 * dois-pontos ou espaço antes do limite (nessa ordem de preferência),
 * repetidamente até caber — um item de lista sem pontuação ("- fulano:
 * blablabla" de um bloco enorme) não pode virar uma única sentença gigante
 * para o TTS engasgar. Pura, sem efeito colateral; nunca corta no meio de
 * uma palavra; nunca devolve pedaço vazio.
 */
export function dividirLongas(sentencas: string[], max = 350): string[] {
  const resultado: string[] = []
  for (const sentenca of sentencas) {
    resultado.push(...dividirUma(sentenca, max))
  }
  return resultado
}
