#!/usr/bin/env node
/**
 * TESTE SECO de `src/main/sqlSchema.ts` — PENDENCIAS-V3 1.29 (BD, prova da P2b na REIN, 29/10): a Arquiteta chutou nome de coluna
 * três vezes (`criada_em`, `fonte`, `codestoque`) sem ler o schema. Aqui: a coluna desconhecida sai da mensagem do banco, as
 * tabelas saem da consulta, a consulta de colunas é SELECT com limite (passa pela guarda), o parágrafo das colunas se monta do
 * JSON da ponte, e a regra da fase (SQL em tabela sem schema consultado) casa as instruções reais da P2b e não casa campo nenhum.
 *
 *   npm run test:sql-schema
 */
import { colunaDesconhecida, consultaDeColunas, paragrafoDasColunas, recusaDeSqlSemSchema, schemaConsultado, tabelasDaConsultaSql, tabelasDeSqlNaInstrucao, tabelasSemSchemaConsultado } from '../src/main/sqlSchema.ts'

let falhou = 0
function ok(nome, cond, detalhe = '') {
  if (cond) console.log(`OK   - ${nome}`)
  else {
    falhou++
    console.log(`ERRO - ${nome}${detalhe ? `\n       ${String(detalhe).slice(0, 400)}` : ''}`)
  }
}

// A coluna desconhecida, nas duas falas de banco.
ok('coluna desconhecida: MariaDB', colunaDesconhecida("a consulta falhou: ERROR 1054 (42S22) at line 1: Unknown column 'criada_em' in 'SELECT'") === 'criada_em')
ok('coluna desconhecida: com prefixo de tabela', colunaDesconhecida("Unknown column 'o.fonte' in 'field list'") === 'fonte')
ok('coluna desconhecida: SQL Server', colunaDesconhecida("Invalid column name 'codestoque'.") === 'codestoque')
ok('coluna desconhecida: outro erro não casa', colunaDesconhecida("Table 'x' doesn't exist") === null)

// As tabelas da consulta.
ok('tabelas: FROM simples', JSON.stringify(tabelasDaConsultaSql('SELECT id FROM os3_os ORDER BY id DESC LIMIT 12')) === '["os3_os"]')
ok('tabelas: FROM e JOIN, sem repetir', JSON.stringify(tabelasDaConsultaSql('SELECT o.id FROM os3_os o JOIN temp_osn t ON t.numtemp = o.numtemp JOIN os3_os x ON 1=1 LIMIT 5')) === '["os3_os","temp_osn"]')
ok('tabelas: schema.tabela fica só a tabela; information_schema fica de fora', JSON.stringify(tabelasDaConsultaSql("SELECT * FROM hml.os3_sessao LIMIT 1 UNION SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_NAME = 'x' LIMIT 1")) === '["os3_sessao"]')

// A consulta de colunas passa pela guarda (SELECT, com limite, sem ponto e vírgula).
const cm = consultaDeColunas('temp_osn')
ok('consulta de colunas MariaDB: SELECT em information_schema com LIMIT e sem ";"', /^SELECT .*information_schema\.COLUMNS.*TABLE_NAME = 'temp_osn'.*LIMIT 200$/.test(cm) && !cm.includes(';'), cm)
const cs = consultaDeColunas('temp_osn', 'sqlsrv')
ok('consulta de colunas SQL Server: SELECT TOP', /^SELECT TOP 200 .*INFORMATION_SCHEMA\.COLUMNS.*TABLE_NAME = 'temp_osn'/.test(cs), cs)
ok('o nome da tabela é saneado', consultaDeColunas("temp_osn'; DROP TABLE x").includes("TABLE_NAME = 'temp_osnDROPTABLEx'"))

// O parágrafo das colunas, do JSON da ponte.
const par = paragrafoDasColunas('temp_osn', JSON.stringify([{ COLUMN_NAME: 'numtemp', COLUMN_TYPE: 'int(11)' }, { COLUMN_NAME: 'os_id', COLUMN_TYPE: 'int(11)' }, { COLUMN_NAME: 'versao', COLUMN_TYPE: 'tinyint(4)' }]))
ok('parágrafo das colunas: nome e tipo, e a ordem "não chute"', par.includes('Colunas de `temp_osn` (information_schema, 3): numtemp (int(11)), os_id (int(11)), versao (tinyint(4))') && par.includes('não chute coluna'), par)
ok('parágrafo das colunas: tabela sem colunas diz que não existe', paragrafoDasColunas('nada', '[]').includes('não tem colunas visíveis'))
ok('parágrafo das colunas: JSON inválido não quebra', paragrafoDasColunas('x', 'não é json') === '')

// A regra da fase: as instruções REAIS da P2b casam; campos não.
const INSTRUCAO_FASE_2 = 'Passos: (4) POST /os com tipo_os_id=1, loja_id=2 (TRYB, codestoque 3), cliente_id=<esse id> e endereco_id=<primeiro endereço do cliente>; sem endereço, use endereco_novo com logradouro; (6) SELECT de id, numero, numtemp, pendencia_codestoque, pendencia_nomestoque e pendencia_erro dessa OS em os3_os e, pelo numtemp dela, SELECT de numtemp, versao, codestoque e COUNT(*) em temp_osn; (7) POST /os/<id>/pendencia'
ok('instrução da fase 2 da P2b: os3_os e temp_osn, e nenhum campo', JSON.stringify(tabelasDeSqlNaInstrucao(INSTRUCAO_FASE_2)) === '["os3_os","temp_osn"]', JSON.stringify(tabelasDeSqlNaInstrucao(INSTRUCAO_FASE_2)))
ok('SQL literal: FROM e UPDATE', JSON.stringify(tabelasDeSqlNaInstrucao('Rode `SELECT COUNT(*) FROM temp_osn WHERE os_id = 13` e depois UPDATE os3_os SET x = 1')) === '["temp_osn","os3_os"]')
ok('instrução sem SQL não casa nada, mesmo com nome de tabela', tabelasDeSqlNaInstrucao('Confira na tabela temp_osn pela tela do legado').length === 0)
ok('instrução com SQL mas sem tabela com sublinhado não casa', tabelasDeSqlNaInstrucao('SELECT em clientes e em lojas').length === 0)
ok('campo depois de "com"/"e" não é tabela', tabelasDeSqlNaInstrucao('SELECT com cliente_id e endereco_id em 2 horas').length === 0)

const CONSULTAS = [
  "\n## 2026-10-29T17:25:13.065Z · homologacao · sql\n\n```\nSELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'os3_os' LIMIT 200\n```\n",
  '\n## 2026-10-29T17:26:00.000Z · homologacao · comando\n\n```\nSHOW COLUMNS FROM `os3_sessao`\n```\n',
  "\n## x · homologacao · sql (recusada ou com erro)\n\n```\nSELECT numtemp FROM temp_osn LIMIT 1\n```\n\n```\na consulta falhou: Unknown column 'codestoque'\n\nColunas de `temp_osn` (information_schema, 3): numtemp (int(11)), os_id (int(11)), versao (tinyint(4)).\n```\n"
].join('')
ok('schema consultado: pelo information_schema', schemaConsultado('os3_os', CONSULTAS))
ok('schema consultado: pelo SHOW COLUMNS', schemaConsultado('os3_sessao', CONSULTAS))
ok('schema consultado: pela resposta automática da camada 1', schemaConsultado('temp_osn', CONSULTAS))
ok('schema consultado: tabela nunca lida não conta (nem por prefixo)', !schemaConsultado('os3_o', CONSULTAS) && !schemaConsultado('cabmov_osn', CONSULTAS))
ok('tabelas sem schema: só as que faltam', JSON.stringify(tabelasSemSchemaConsultado(`${INSTRUCAO_FASE_2} e SELECT 1 FROM cabmov_osn`, CONSULTAS)) === '["cabmov_osn"]')
ok('tabelas sem schema: sem consulta nenhuma, todas', JSON.stringify(tabelasSemSchemaConsultado(INSTRUCAO_FASE_2, '')) === '["os3_os","temp_osn"]')
const recusa = recusaDeSqlSemSchema('fase 2', 'Script de prova', ['temp_osn'])
ok('a recusa é reparadora: cita a fase, a tabela, a consulta exata e o caso da P2b', recusa.includes('fase 2 ("Script de prova")') && recusa.includes('`temp_osn`') && recusa.includes("TABLE_NAME = 'temp_osn'") && recusa.includes('codestoque'), recusa)

console.log(falhou ? `\n${falhou} verificação(ões) falharam` : '\nOK: sqlSchema íntegro')
process.exit(falhou ? 1 : 0)
