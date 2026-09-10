/**
 * A LÓGICA PURA da rotina semanal de pesquisa (docs/G8-MIKOSHI-SERVIDOR.md
 * §8.6, segunda metade; item 20 de docs/PONTOS-FRACOS-ARQUITETA.md).
 *
 * Separado de `rodar.mjs` pelo mesmo motivo que `triagem.mjs` é separado de
 * `ponte/vigias/rodar.mjs`: tudo aqui é função pura (texto entra, texto/dado
 * sai), testável sem tocar disco, sem VPS e sem modelo — `scripts/testar-
 * pesquisa.mjs` importa este arquivo direto.
 *
 * ## De onde vêm os temas
 *
 * NUNCA de uma lista fixa. `lerItensAbertos` lê a primeira tabela de
 * `docs/PONTOS-FRACOS-ARQUITETA.md` ("## O quadro em uma tela") e devolve
 * todo item que não está marcado ✅ — inclusive os ◐ (parcial), porque um
 * item parcial ainda tem parte aberta. O texto do item é copiado VERBATIM da
 * tabela (a mesma lição do item 12 do documento: extrativo, nunca
 * parafraseado por código nosso) — o único corte é o símbolo de estado no
 * início.
 *
 * `lerHistoricoBench` lê `evals/bench/historico.jsonl` (o formato descrito em
 * `scripts/linhagem.mjs`: uma linha JSON por rodada, com `metodologia:
 * <sha12>` e `custo.mediana`) e resume a última medição — é contexto para o
 * prompt, não gera tema sozinho.
 */

/** O cabeçalho que delimita a tabela de pontos — `lerItensAbertos` para de ler no próximo `## `. */
const INICIO_TABELA = '## O quadro em uma tela'

/**
 * Lê a tabela `| # | Ponto | Peso | Custo de arrumar |` de
 * `docs/PONTOS-FRACOS-ARQUITETA.md` e devolve uma linha por item.
 *
 * Só a PRIMEIRA tabela do documento — ele tem outras mais abaixo ("O que foi
 * feito em 2026-09-05", "O que passou a existir") que também começam com
 * `| <dígito> |` e casariam pelo mesmo regex se não delimitássemos a seção.
 */
export function lerItensAbertos(textoPontosFracos) {
  const texto = String(textoPontosFracos || '')
  if (!texto.trim()) return []

  const linhas = texto.split('\n')
  const inicio = linhas.findIndex((l) => l.trim() === INICIO_TABELA)
  if (inicio === -1) return []

  const itens = []
  for (let i = inicio + 1; i < linhas.length; i++) {
    const linha = linhas[i]
    if (/^##\s/.test(linha)) break // próxima seção: a tabela acabou

    const m = linha.match(/^\|\s*(\d+)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*$/)
    if (!m) continue // cabeçalho, separador `|---|`, ou linha em branco

    const [, numeroTexto, pontoBruto, peso, custo] = m
    const pontoTrim = pontoBruto.trim()
    const fechado = pontoTrim.startsWith('✅')
    const parcial = pontoTrim.startsWith('◐')
    const titulo = pontoTrim.replace(/^[✅◐]\s*/, '')

    itens.push({
      numero: Number(numeroTexto),
      titulo,
      peso: peso.trim(),
      custoDeArrumar: custo.trim(),
      fechado,
      parcial
    })
  }
  return itens
}

/** Só os que ainda não têm ✅ — fechado é o único critério de "fora da pesquisa". */
export function itensAbertos(itens) {
  return (itens || []).filter((i) => !i.fechado)
}

/**
 * Os itens abertos, na forma que vira tema de pesquisa — ordenados por
 * número (a ordem da tabela é a ordem que o Jean já vê e discute).
 */
export function montarTemas(itens) {
  return itensAbertos(itens)
    .slice()
    .sort((a, b) => a.numero - b.numero)
    .map((i) => ({
      numero: i.numero,
      titulo: i.titulo,
      peso: i.peso,
      custoDeArrumar: i.custoDeArrumar,
      parcial: i.parcial
    }))
}

/**
 * Resume `evals/bench/historico.jsonl` (uma linha JSON por rodada) na última
 * medição — contexto para o prompt, não gera tema. Linha corrompida é
 * ignorada, não derruba a leitura (o arquivo cresce por `rodar-bench.mjs`
 * rodando na máquina do Jean, sem trava contra corte no meio de uma escrita).
 */
export function lerHistoricoBench(textoHistorico) {
  const linhas = String(textoHistorico || '')
    .split('\n')
    .filter((l) => l.trim())

  const medicoes = []
  for (const linha of linhas) {
    try {
      medicoes.push(JSON.parse(linha))
    } catch {
      // linha corrompida: ignora, não derruba o resto
    }
  }
  if (!medicoes.length) return { total: 0 }

  const ultima = medicoes[medicoes.length - 1]
  const shas = new Set(medicoes.map((m) => m.metodologia).filter(Boolean))
  return {
    total: medicoes.length,
    shasDistintos: shas.size,
    ultima: {
      em: ultima.em ?? null,
      metodologia: ultima.metodologia ?? null,
      custoMediana: ultima.custo?.mediana ?? null,
      nota: ultima.nota || ''
    }
  }
}

/** Quantos caracteres do `metodologia.md` vivo entram no prompt — contexto, não o documento inteiro. */
const LIMITE_METODOLOGIA = 8000

/**
 * O prompt para a sessão de pesquisa. Os temas entram VERBATIM (extraídos por
 * `lerItensAbertos`, nunca reescritos por nós); o formato pedido é o mesmo de
 * `docs/PESQUISA-METODOLOGIA-2026-09.md` — URL por afirmação, o que a Mikoshi
 * já faz, proposta concreta, ⇄ quando a pesquisa contraria o palpite, e as
 * duas seções de honestidade.
 */
export function montarPrompt(temas, historico, metodologiaTexto) {
  const listaTemas = (temas || [])
    .map(
      (t) =>
        `- Item ${t.numero}${t.parcial ? ' (parcial — parte já resolvida, parte ainda aberta)' : ''}: ${t.titulo} — peso ${t.peso}; custo de arrumar estimado: ${t.custoDeArrumar}`
    )
    .join('\n')

  const blocoHistorico = historico?.total
    ? `A última medição registrada no bench: ${historico.ultima.em ?? '(sem data)'}, contrato \`${historico.ultima.metodologia ?? '(sem sha)'}\`, custo mediano US$ ${historico.ultima.custoMediana ?? '?'}. Nota da rodada: "${historico.ultima.nota || '(sem nota)'}". Total de ${historico.total} medições no histórico, ${historico.shasDistintos} versão(ões) distinta(s) de contrato já medida(s).`
    : 'Não há histórico de medição do bench ainda (evals/bench/historico.jsonl vazio ou ausente).'

  const metodologiaCortada =
    metodologiaTexto && metodologiaTexto.length > LIMITE_METODOLOGIA
      ? `${metodologiaTexto.slice(0, LIMITE_METODOLOGIA)}\n[... truncado, ${metodologiaTexto.length} caracteres no total ...]`
      : metodologiaTexto

  const blocoMetodologia = metodologiaCortada
    ? `O contrato vivo hoje, para contexto de "o que a Mikoshi já faz" (pode estar truncado acima do limite):\n\n"""\n${metodologiaCortada}\n"""`
    : 'Não consegui ler o metodologia.md vivo para contexto desta vez — trabalhe só com os itens abaixo e diga isso na seção "o que eu não consegui confirmar".'

  return [
    'Você é a rotina semanal de pesquisa da Mikoshi (docs/G8-MIKOSHI-SERVIDOR.md §8.6, item 20 de docs/PONTOS-FRACOS-ARQUITETA.md).',
    'Sua função é PROPOR evolução do método de trabalho da Mikoshi, nunca aplicar. Você não tem — e não deve tentar usar — nenhuma ferramenta de arquivo; só pesquisa na web.',
    '',
    'Os temas abaixo vêm dos pontos fracos AINDA ABERTOS no levantamento interno (docs/PONTOS-FRACOS-ARQUITETA.md, tabela "O quadro em uma tela"). Pesquise o estado da arte de cada um — o que o campo de engenharia de agentes de IA recomenda hoje.',
    '',
    listaTemas,
    '',
    blocoHistorico,
    '',
    blocoMetodologia,
    '',
    'FORMATO da resposta, no molde exato de docs/PESQUISA-METODOLOGIA-2026-09.md (é o exemplo a seguir):',
    '- Uma seção por tema (`## Item N — título`), com três partes: "O que o campo diz" (cada afirmação com a URL da fonte ao lado), "O que a Mikoshi já faz hoje", e "Proposta" (concreta, aplicável, nunca vaga).',
    '- Quando a pesquisa contrariar o palpite óbvio sobre aquele item, marque com ⇄ logo no início do parágrafo que mudou de ideia, e diga o que mudou.',
    '- Seção final `## O que eu não consegui confirmar` — curta e honesta: só o que ficou sem fonte boa, sem forçar uma resposta.',
    '- Seção final `## O que já fazemos e o campo não faz` — se achar algo assim, é informação valiosa (a rodada zero achou isso); se não achar nada, escreva que não achou, em vez de inventar.',
    '- Se um tema específico não tiver NADA de novo além do que já está registrado no histórico ou no próprio ponto fraco, escreva "nada novo" para aquele tema em vez de reescrever o óbvio com outras palavras.',
    '- Se a RODADA INTEIRA não tiver nada de novo em tema nenhum, o corpo da resposta pode ser só uma frase dizendo isso — não encha linguiça para parecer produtivo.',
    '- Nunca proponha aplicar a mudança você mesma, e nunca mencione ter escrito ou editado qualquer arquivo — isso é sempre decisão do Jean, fora desta sessão.',
    '',
    'Termine sua resposta com uma linha própria, e só ela nessa linha, neste formato exato (sem markdown, sem crase, sem texto antes ou depois na mesma linha):',
    'RESUMO_MAQUINA: {"propostas": N, "nadaNovo": true ou false}',
    'onde N é quantas propostas concretas e novas você fez no total nesta rodada (0 se nada novo).'
  ].join('\n')
}

/**
 * Separa a linha `RESUMO_MAQUINA: {...}` do fim da resposta do modelo — o
 * mesmo desenho de `chamarHaiku` em `triagem.mjs`: JSON estrito numa linha
 * própria, fácil de casar e fácil do modelo produzir de novo se errar.
 *
 * Devolve `{ resumo, corpo }`. Se a linha não existir ou não for JSON válido,
 * `resumo` é `null` e `corpo` é o texto inteiro sem cortar nada — melhor
 * guardar a resposta completa do que perder texto por um resumo mal formado.
 */
export function extrairResumoMaquina(textoResposta) {
  const texto = String(textoResposta || '')
  const linhas = texto.split('\n')
  const idx = linhas.findIndex((l) => /^RESUMO_MAQUINA:\s*\{/.test(l.trim()))
  if (idx === -1) return { resumo: null, corpo: texto }

  const m = linhas[idx].trim().match(/^RESUMO_MAQUINA:\s*(\{.*\})\s*$/)
  if (!m) return { resumo: null, corpo: texto }

  let obj
  try {
    obj = JSON.parse(m[1])
  } catch {
    return { resumo: null, corpo: texto }
  }

  const resumo = {
    propostas: Number.isFinite(obj.propostas) ? obj.propostas : 0,
    nadaNovo: obj.nadaNovo === true
  }
  const corpo = `${linhas.slice(0, idx).join('\n').trimEnd()}\n`
  return { resumo, corpo }
}

/** O documento de uma rodada com tema — cabeçalho mecânico + o corpo que o modelo escreveu. */
export function montarDocumento({ dataISO, temas, historico, corpo }) {
  const linhas = [
    `# Pesquisa da metodologia — rodada de ${dataISO}`,
    '',
    '> Rodada automática da rotina semanal (docs/G8-MIKOSHI-SERVIDOR.md §8.6, item 20 de docs/PONTOS-FRACOS-ARQUITETA.md). Propõe, nunca aplica — quem decide é o Jean.',
    ''
  ]
  linhas.push(
    (temas || []).length
      ? `**Temas desta rodada (${temas.length}):** ${temas.map((t) => `item ${t.numero}`).join(', ')}.`
      : '**Nenhum tema nesta rodada.**'
  )
  if (historico?.total) {
    linhas.push(
      `**Última medição conhecida do bench:** ${historico.ultima.em ?? '(sem data)'} — contrato \`${historico.ultima.metodologia ?? '(sem sha)'}\`, US$ ${historico.ultima.custoMediana ?? '?'} mediano.`
    )
  }
  linhas.push('')
  return `${linhas.join('\n')}\n${corpo}\n`
}

/** O caminho mecânico, sem chamar modelo nenhum: nenhum item aberto no levantamento interno. */
export function montarDocumentoNadaNovo(dataISO) {
  return [
    `# Pesquisa da metodologia — rodada de ${dataISO}`,
    '',
    '> Rodada automática da rotina semanal (docs/G8-MIKOSHI-SERVIDOR.md §8.6, item 20 de docs/PONTOS-FRACOS-ARQUITETA.md).',
    '',
    'Nada novo esta semana: nenhum item do levantamento interno está aberto agora (todos marcados ✅ em docs/PONTOS-FRACOS-ARQUITETA.md). Sem tema, a rodada não pesquisou nada e não gastou chamada de modelo nenhuma.',
    ''
  ].join('\n')
}

/**
 * O aviso pelo canal que já existe (`~/mikoshi-ponte/vigias/avisos.jsonl` —
 * o mesmo outbox que `ponte/vigias/rodar.mjs` escreve, lido pelo app por
 * `tail -F`). Mesmas chaves, mesmo formato: reusar o canal em vez de inventar
 * um segundo é a regra do §0.3.2 (docs/G8-MIKOSHI-SERVIDOR.md).
 */
export function montarAviso({ caminhoDocumento, temas, resumo }) {
  const nadaNovo = !((temas || []).length) || resumo?.nadaNovo === true
  const propostas = resumo?.propostas ?? 0
  return {
    id: `pesq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    tipo: 'pausa', // pesquisa nunca é "agora": é sempre para o próximo resumo
    canal: 'pesquisa',
    de: 'rotina semanal de pesquisa',
    titulo: nadaNovo ? 'pesquisa semanal: nada novo' : `pesquisa semanal: ${propostas} proposta(s)`,
    resumo: nadaNovo
      ? 'rodada semanal concluída, sem novidade sobre os pontos abertos'
      : `rodada semanal concluída com ${propostas} proposta(s) — ${(temas || []).length} tema(s) pesquisado(s)`,
    em: new Date().toISOString(),
    referencia: caminhoDocumento,
    motivo: 'rotina semanal de pesquisa da metodologia (docs/PONTOS-FRACOS-ARQUITETA.md item 20)'
  }
}
