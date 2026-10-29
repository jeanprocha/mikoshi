/**
 * PENDENCIAS-V3 1.29 (BD, prova da P2b na REIN, 29/10): a Arquiteta chutou nome de coluna três vezes na mesma atividade —
 * `criada_em` e `fonte` nas consultas da SPEC ("Unknown column") e `codestoque` em `temp_osn` no script da fase 2, que custou a
 * tentativa 1 da fase 6, a OS 12 e a pendência 975186 na base de teste. Ninguém leu `information_schema.COLUMNS` antes de escrever.
 *
 * Duas camadas, as duas aqui como funções puras (quem lê arquivo e chama a ponte é `arquiteta.ts`/`atividades.ts`):
 *  1. a consulta que falha por coluna desconhecida volta COM as colunas da tabela (a correção vem na mesma volta);
 *  2. uma fase cuja instrução manda escrever SQL contra uma tabela cujo schema ninguém consultou nesta atividade é recusada —
 *     a prova de que consultou é o `observacoes/consultas-ao-ambiente.md` da atividade (onde toda consulta fica registrada).
 */

/** A coluna que o banco disse não existir (MariaDB/MySQL `Unknown column 'x' in …`; SQL Server `Invalid column name 'x'`). */
export function colunaDesconhecida(saida: string): string | null {
  const m = /Unknown column '([^']+)'|Invalid column name '([^']+)'/i.exec(saida)
  if (!m) return null
  const nome = (m[1] ?? m[2] ?? '').trim()
  // `t.coluna` → só a coluna.
  return nome.split('.').pop() || null
}

/** As tabelas de uma consulta: o que vem depois de FROM/JOIN/UPDATE/INTO (sem o schema `information_schema`, sem alias). */
export function tabelasDaConsultaSql(consulta: string): string[] {
  const achadas = new Set<string>()
  for (const m of consulta.matchAll(/\b(?:FROM|JOIN|UPDATE|INTO)\s+`?([A-Za-z_][\w$]*)(?:`?\s*\.\s*`?([A-Za-z_][\w$]*))?`?/gi)) {
    const nome = (m[2] ?? m[1])!
    const schema = m[2] ? m[1] : null
    if (/^information_schema$/i.test(schema ?? '') || /^information_schema$/i.test(nome)) continue
    if (/^(?:select|where|dual)$/i.test(nome)) continue
    achadas.add(nome)
  }
  return [...achadas]
}

/** A consulta que lista as colunas de uma tabela, no dialeto da ficha (MariaDB/MySQL com LIMIT; SQL Server com TOP). */
export function consultaDeColunas(tabela: string, dialeto: 'mariadb' | 'sqlsrv' = 'mariadb'): string {
  const t = tabela.replace(/[^\w$]/g, '')
  return dialeto === 'sqlsrv'
    ? `SELECT TOP 200 COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = '${t}' ORDER BY ORDINAL_POSITION`
    : `SELECT COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${t}' ORDER BY ORDINAL_POSITION LIMIT 200`
}

/** O texto que se anexa à resposta da consulta que falhou: as colunas (nome e tipo) que a ponte devolveu em JSON. */
export function paragrafoDasColunas(tabela: string, saidaJson: string): string {
  let linhas: Array<Record<string, unknown>> = []
  try {
    const lido = JSON.parse(saidaJson)
    if (Array.isArray(lido)) linhas = lido as Array<Record<string, unknown>>
  } catch {
    return ''
  }
  if (!linhas.length) return `\n\nA tabela \`${tabela}\` não tem colunas visíveis para este usuário (ou não existe neste banco).`
  const colunas = linhas.map((l) => {
    const nome = String(l.COLUMN_NAME ?? l.column_name ?? '')
    const tipo = String(l.COLUMN_TYPE ?? l.DATA_TYPE ?? l.column_type ?? l.data_type ?? '')
    return tipo ? `${nome} (${tipo})` : nome
  })
  return `\n\nColunas de \`${tabela}\` (information_schema, ${colunas.length}): ${colunas.join(', ')}. Corrija a consulta com um destes nomes — não chute coluna.`
}

/**
 * As tabelas que a INSTRUÇÃO de uma fase manda consultar ou escrever por SQL: só quando o texto fala em SELECT/INSERT/UPDATE/DELETE
 * e cita um nome com cara de tabela (`os3_os`, `temp_osn`: minúsculas com sublinhado) depois de FROM/JOIN/INTO/UPDATE ou de "em",
 * "na tabela", "da tabela". Campos como `cliente_id` não vêm depois dessas palavras e ficam de fora.
 */
export function tabelasDeSqlNaInstrucao(instrucao: string): string[] {
  if (!/\b(?:SELECT|INSERT|UPDATE|DELETE)\b/.test(instrucao)) return []
  const achadas = new Set<string>()
  for (const m of instrucao.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE|em|na tabela|da tabela|tabela)\s+`?([a-z][a-z0-9]*_[a-z0-9_]+)`?/g)) {
    achadas.add(m[1]!)
  }
  return [...achadas]
}

/** Se o registro das consultas da atividade mostra que o schema da tabela foi lido (information_schema, SHOW COLUMNS, DESCRIBE, ou a resposta automática da camada 1). */
export function schemaConsultado(tabela: string, consultasMd: string): boolean {
  const t = tabela.replace(/[^\w$]/g, '')
  const re = new RegExp(
    String.raw`(?:TABLE_NAME\s*=\s*'${t}'|SHOW\s+(?:FULL\s+)?COLUMNS\s+FROM\s+\x60?${t}\x60?\b|DESC(?:RIBE)?\s+\x60?${t}\x60?\b|Colunas de \x60${t}\x60)`,
    'i'
  )
  return re.test(consultasMd)
}

/** As tabelas da instrução cujo schema ninguém consultou nesta atividade. */
export function tabelasSemSchemaConsultado(instrucao: string, consultasMd: string): string[] {
  return tabelasDeSqlNaInstrucao(instrucao).filter((t) => !schemaConsultado(t, consultasMd))
}

/** A recusa que `definir_fases`/`acrescentar_fase` devolvem (reparadora: diz a consulta exata). */
export function recusaDeSqlSemSchema(rotuloDaFase: string, nome: string, tabelas: string[]): string {
  const consultas = tabelas.map((t) => `\`${consultaDeColunas(t)}\``).join(' e ')
  return (
    `${rotuloDaFase} ("${nome}") manda escrever SQL em ${tabelas.map((t) => `\`${t}\``).join(', ')} e ninguém consultou o schema dessa(s) tabela(s) nesta atividade ` +
    `(a fase 2 da prova da P2b chutou \`codestoque\` em temp_osn e perdeu uma tentativa inteira). Rode consultar_ambiente (sql) com ${consultas}, ` +
    `ponha as colunas certas na instrução e chame de novo.`
  )
}
