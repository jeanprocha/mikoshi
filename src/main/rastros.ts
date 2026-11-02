/**
 * O que não pode entrar no repositório do projeto (avaliação de 02/11, REIN — docs/AVALIACAO-CLIENTE-API-V1-REIN.md).
 *
 * 1. Rastro da plataforma: o repositório do cliente não fala da Mikoshi nem dos agentes — nem no código, nem no comentário,
 *    nem na mensagem de commit, nem no nome da branch (decisão do Jean em 02/11). O commit "Testes de regressão com dados
 *    reais que travaram a QA na rodada 1 (C1/C2)" é o exemplo: QA, rodada e critério são vocabulário nosso.
 * 2. A massa da QA: a QA prova na tela com clientes reais da homologação e escreve o nome deles no qa.json. Na B1, as fases
 *    de "correção" copiaram esses nomes, códigos e endereços para testes versionados — e nenhum julgamento pegou. Aqui o
 *    diff é cruzado com os termos da massa; o termo que já existe no repositório antes (um rótulo de tela, por exemplo)
 *    não conta: nome de cliente real nunca está lá.
 *
 * Funções puras (o git entra por parâmetro), para o lab testar sem repositório.
 */

/** Vocabulário da plataforma que não pode aparecer no que vai para o repositório do projeto. */
const RE_RASTRO =
  /\bmikoshi\b|\barquiteta\b|\btech\s?-?lead\b|\bQA\b|\bagentes?\s+(?:dev|executor|revisor|qa|po)\b|\b(?:rodada|fase)\s+\d+\b|\bcritério\s+C\d+\b|\(C\d+(?:\s*[/,]\s*C\d+)*\)|\bdocumentador\b|\bhistoriador\b|\bjuiz de trajet/i

/** Os rastros da plataforma num texto (mensagem de commit, linha acrescentada): cada trecho que casou, sem repetição. */
export function rastrosDaPlataforma(texto: string): string[] {
  const achados = new Set<string>()
  const re = new RegExp(RE_RASTRO.source, 'gi')
  for (const m of texto.matchAll(re)) achados.add(m[0].trim())
  return [...achados]
}

/** A recusa padrão de uma mensagem de commit com rastro (ou `null` quando está limpa). */
export function recusaDeMensagemComRastro(mensagem: string): string | null {
  const r = rastrosDaPlataforma(mensagem)
  if (!r.length) return null
  return `a mensagem de commit cita a plataforma (${r.map((x) => `"${x}"`).join(', ')}) — o repositório do projeto não fala da Mikoshi, dos agentes, de fase, rodada ou critério (decisão do Jean, 02/11). Reescreva dizendo o que mudou no sistema (ex.: "test(cliente): cliente com dois endereços sai com o principal primeiro"). Nada foi commitado.`
}

/** As linhas acrescentadas de um diff unificado (sem o `+` e sem os cabeçalhos `+++`), com o arquivo de cada uma. */
export function linhasAcrescentadas(diff: string): { arquivo: string; linha: string }[] {
  const out: { arquivo: string; linha: string }[] = []
  let arquivo = ''
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) {
      arquivo = l.slice(4).replace(/^b\//, '').trim()
      continue
    }
    if (l.startsWith('+') && !l.startsWith('+++')) out.push({ arquivo, linha: l.slice(1) })
  }
  return out
}

/** Os rastros da plataforma nas linhas que o diff acrescenta (código, comentário, teste). */
export function rastrosNoDiff(diff: string): { arquivo: string; trecho: string }[] {
  const out: { arquivo: string; trecho: string }[] = []
  for (const { arquivo, linha } of linhasAcrescentadas(diff)) {
    for (const t of rastrosDaPlataforma(linha)) out.push({ arquivo, trecho: t })
  }
  return out
}

/** Rótulos de tela e palavras de domínio em maiúsculas que aparecem nos relatos da QA e não são dado de ninguém. */
const NAO_E_MASSA = new Set(['NOVA OS', 'BUSCAR CLIENTE', 'CLIENTE EXISTENTE', 'CLIENTE NOVO', 'TIPO DE OS', 'CRIAR OS', 'ORDENS DE SERVIÇO', 'OS CAMPO', 'ENDEREÇO NOVO'])

/**
 * Os termos da massa de teste nos relatos da QA (`qa.json` e `qa.rodada-N.json`: o que ela viu, o que esperava, como
 * provou): nomes em maiúsculas com duas ou mais palavras ("TEMAKI CURITIBA", "ALVARO JOSÉ PINTO JUNIOR") e os códigos
 * que vêm logo depois de codcadgeral/código/intId/CPF/CNPJ/documento.
 */
export function termosDaMassa(textos: readonly string[]): string[] {
  const termos = new Set<string>()
  const palavra = "[A-ZÀ-Ý][A-ZÀ-Ý.'-]{2,}"
  const reNome = new RegExp(`\\b${palavra}(?:\\s+(?:D[AEO]S?\\s+)?${palavra}){1,6}\\b`, 'g')
  const reCodigo = /\b(?:codcadgeral|c[oó]d(?:igo)?\.?|intId|cpf|cnpj|documento)\s*[:=]?\s*([0-9][0-9./-]{3,})/gi
  for (const t of textos) {
    for (const m of t.matchAll(reNome)) {
      const nome = m[0].trim()
      if (!NAO_E_MASSA.has(nome)) termos.add(nome)
    }
    for (const m of t.matchAll(reCodigo)) termos.add(m[1]!.replace(/[./-]+$/, ''))
  }
  return [...termos]
}

/**
 * Os termos da massa que o diff ACRESCENTA e que não existiam no repositório antes. `jaExistia(termo)` responde pela base
 * (um `git grep` na origem da branch): rótulo de tela que o diff repete não conta; nome de cliente real nunca está lá.
 * Nomes casam sem diferença de caixa; códigos casam como palavra inteira (o 823 não casa com 4823).
 */
export function massaNoDiff(diff: string, termos: readonly string[], jaExistia: (termo: string) => boolean): { termo: string; arquivo: string }[] {
  const linhas = linhasAcrescentadas(diff)
  const achados: { termo: string; arquivo: string }[] = []
  for (const termo of termos) {
    const ehCodigo = /^[0-9]/.test(termo)
    const escapado = termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = ehCodigo ? new RegExp(`(?<![0-9])${escapado}(?![0-9])`) : new RegExp(escapado, 'i')
    const onde = linhas.find((l) => re.test(l.linha))
    if (onde && !jaExistia(termo)) achados.push({ termo, arquivo: onde.arquivo })
  }
  return achados
}

/** A recusa padrão quando o diff traz massa da QA (ou `null`). */
export function recusaDeMassaNoDiff(achados: readonly { termo: string; arquivo: string }[]): string | null {
  if (!achados.length) return null
  return `o diff põe no repositório dado da massa que a QA usou na homologação: ${achados.map((a) => `"${a.termo}" em \`${a.arquivo}\``).join(', ')}. Nome, código, documento e endereço de cliente real nunca entram em arquivo versionado — nem em teste. Troque por dado fictício que prove a mesma coisa; e critério que a QA não conseguiu provar se resolve com uma nova rodada da QA, não com teste sobre a massa real.`
}
