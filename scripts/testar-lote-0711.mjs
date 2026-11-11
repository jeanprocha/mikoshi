#!/usr/bin/env node
/**
 * `node scripts/testar-lote-0711.mjs` — as funções puras do lote da análise de 07/11 (REIN, aceite da 6.2 na homologação,
 * docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md §8). Seco: nenhum modelo, nenhum git, nenhum servidor.
 *
 *  1. Comandos de servidor na instrução da fase de ambiente: só os da frase que cita o ambiente, não os do clone.
 *  2. A recusa antes do ok: `git hash-object` numa fase só leitura é barrado; `md5sum` passa; a escrita de uma fase de publicação passa.
 *  3. A suíte dispensada: verificação sem arquivo tocado não pede fase de medição; desenvolvimento continua pedindo.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBundle = mkdtempSync(join(DIST_TESTE, 'lote-0711-'))
function bundlar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}
const Q = await import(bundlar('src/main/arquiteta.ts', 'arquiteta'))
const F = await import(bundlar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento'))
const Am = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambiente.mjs')).href)

// O texto da fase 1 do aceite da 6.2, encurtado: os comandos do servidor e os do clone na mesma linha.
const INSTRUCAO_DA_6_2 =
  'Fase de ambiente, só leitura. Passo 1b — sha a sha nesses 23. No clone: `git ls-tree origin/homolog --` com os 23 caminhos. ' +
  'No ambiente `homologacao` (a pasta é /var/www/html/ctrle7/api/6.6.0): `git hash-object routes/api.php app/X.php` com os mesmos 23 caminhos. ' +
  'Montar a tabela.\n' +
  'Passo 1c — varredura. No ambiente `homologacao`: `find app routes config -type f -name "*.php" -printf "%p " -exec git hash-object {} \\;`. ' +
  'No clone: `git ls-tree -r origin/homolog -- app routes config`.\n' +
  'Passo 2 — GET `/versao` e `POST /clientes/380/enderecos` pela QA.'
const NOMES = ['homologacao', 'teste05', 'producao']

console.log('\n(1) Comandos de servidor na instrução')
{
  const cs = Q.comandosDeAmbienteNaInstrucao(INSTRUCAO_DA_6_2, NOMES)
  const comandos = cs.map((c) => c.comando)
  ok('acha os dois git hash-object do servidor', comandos.length === 2 && comandos.every((c) => c.includes('hash-object')), JSON.stringify(cs))
  ok('todos no ambiente homologacao', cs.every((c) => c.ambiente === 'homologacao'), JSON.stringify(cs))
  ok('o git ls-tree do clone fica de fora', !comandos.some((c) => c.includes('ls-tree')), JSON.stringify(cs))
  ok('POST /clientes e /versao ficam de fora', !comandos.some((c) => /POST|versao/.test(c)), JSON.stringify(cs))
  const herdado = Q.comandosDeAmbienteNaInstrucao('No ambiente `teste05` (a pasta é /var/www/x). Rodar `cat includes/versao.php` e anotar.', NOMES)
  ok('a frase seguinte herda o ambiente da linha', herdado.length === 1 && herdado[0].ambiente === 'teste05', JSON.stringify(herdado))
  ok('o find com ". " dentro da crase não corta a frase', Q.comandosDeAmbienteNaInstrucao('Em homologacao: `find . -name x`.', NOMES).length === 1)
  ok('homologação com acento casa com homologacao', Q.comandosDeAmbienteNaInstrucao('Na homologação, rodar `ls -la app`.', NOMES).length === 1)
  ok('sem ambiente citado, nada', Q.comandosDeAmbienteNaInstrucao('Rodar `md5sum app/X.php` e comparar.', NOMES).length === 0)
  ok('sem ambiente declarado, nada', Q.comandosDeAmbienteNaInstrucao(INSTRUCAO_DA_6_2, []).length === 0)
}

console.log('\n(2) A recusa antes do ok')
{
  // A guarda falsa: lê o que começa por md5sum/find…md5sum/ls; escreve mv; o resto é recusado nas duas.
  const avaliar = (_amb, cmd) => {
    const leitura = /^(md5sum|ls)\b/.test(cmd) || /^find .*-exec md5sum/.test(cmd)
    const escrita = /^mv\b/.test(cmd)
    return { leitura: { ok: leitura, motivo: leitura ? undefined : 'não é leitura' }, escrita: { ok: escrita, motivo: escrita ? undefined : 'nem escrita' } }
  }
  const fase = (instrucao, extra = {}) => ({ nome: 'Conferir', tipo: 'ambiente', instrucao, ...extra })
  const recusa = Q.recusaDosComandosDeAmbiente([fase(INSTRUCAO_DA_6_2)], NOMES, avaliar)
  ok('o git hash-object da fase só leitura é recusado', /fase 1 \(homologacao, só leitura\)/.test(recusa) && /hash-object/.test(recusa), recusa)
  ok('a recusa ensina o md5sum', /md5sum/.test(recusa))
  ok('o md5sum passa', Q.recusaDosComandosDeAmbiente([fase('Só leitura. Na homologacao: `find app -type f -exec md5sum {} +`.')], NOMES, avaliar) === '')
  ok('a escrita de uma fase de publicação passa', Q.recusaDosComandosDeAmbiente([fase('Publicar. Na homologacao: `mv app.novo app`.')], NOMES, avaliar) === '')
  ok('a mesma escrita numa fase só leitura é recusada', /mv app.novo/.test(Q.recusaDosComandosDeAmbiente([fase('Na homologacao: `mv app.novo app`.', { padroes: ['Ambiente é só leitura'] })], NOMES, avaliar)))
  ok('fase de código não é olhada', Q.recusaDosComandosDeAmbiente([{ nome: 'x', instrucao: INSTRUCAO_DA_6_2 }], NOMES, avaliar) === '')
  ok('o número da fase acrescentada sai do primeiroNumero', /fase 6 /.test(Q.recusaDosComandosDeAmbiente([fase(INSTRUCAO_DA_6_2)], NOMES, avaliar, 6)))
  ok('guarda que explode não derruba o plano', Q.recusaDosComandosDeAmbiente([fase(INSTRUCAO_DA_6_2)], NOMES, () => { throw new Error('x') }) === '')
  // A guarda de verdade (ponte/ambiente.mjs) com a ficha da REIN, quando esta máquina a tem.
  const rein = process.env.MIKOSHI_PASTA_REIN || join(homedir(), 'projetos', 'rein')
  if (existsSync(join(rein, 'docs', '.IA', 'environment', 'ambientes.json'))) {
    const real = (amb, cmd) => ({ leitura: Am.avaliarLeitura(rein, amb, cmd), escrita: Am.avaliarEscrita(rein, amb, cmd) })
    ok('(guarda real) o hash-object da 6.2 seria recusado', /hash-object/.test(Q.recusaDosComandosDeAmbiente([fase(INSTRUCAO_DA_6_2)], NOMES, real)))
    ok('(guarda real) o md5sum da triagem passa', Q.recusaDosComandosDeAmbiente([fase('Só leitura. Na homologacao: `find app routes config -type f -name "*.php" -exec md5sum {} +`.')], NOMES, real) === '')
  } else console.log('  (sem a ficha da REIN nesta máquina: os dois casos da guarda real ficam de fora)')
}

console.log('\n(3) Suíte dispensada em verificação sem código')
{
  const base = { suiteDoReview: { estado: 'nao-rodada', texto: 'não rodada (verificação sem código alterado)' }, pendencias: [] }
  const fasesSemCodigo = [{ numero: 1, tipo: 'ambiente', estado: 'ok' }, { numero: 4, estado: 'ok', arquivosTocados: [] }]
  ok('verificação sem arquivo tocado não trava', F.suiteDoReviewPendente({ ...base, tipo: 'verificacao', fases: fasesSemCodigo }, 'ok') === null)
  ok('investigação sem arquivo tocado não trava', F.suiteDoReviewPendente({ ...base, tipo: 'investigacao', fases: fasesSemCodigo }, 'pendente-ou-ok') === null)
  ok('verificação que tocou arquivo continua travando', F.suiteDoReviewPendente({ ...base, tipo: 'verificacao', fases: [{ numero: 2, estado: 'ok', arquivosTocados: ['app/X.php'] }] }, 'ok') !== null)
  ok('desenvolvimento sem arquivo tocado continua travando', F.suiteDoReviewPendente({ ...base, tipo: 'desenvolvimento', fases: fasesSemCodigo }, 'ok') !== null)
  ok('sem tipo (atividade antiga) continua travando', F.suiteDoReviewPendente({ ...base, fases: fasesSemCodigo }, 'ok') !== null)
}

console.log(`\n${total - falhas}/${total} ok`)
if (falhas) process.exit(1)
