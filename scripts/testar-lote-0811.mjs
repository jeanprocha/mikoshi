#!/usr/bin/env node
/**
 * TESTE SECO do lote de 08/11 (avaliação da 6.4 da REIN, fase 7: 21 min de um dev investigando em vez de perguntar).
 *
 *   node scripts/testar-lote-0811.mjs
 *
 * A parte pura do vigia (o teste vermelho, a DÚVIDA, os textos) está em `scripts/testar-impasse.mjs`, seção (5). Aqui:
 *  (1) `conferirRespostaAoDev`: a resposta do techlead só vale para a fase em curso cuja última volta foi dúvida ou vermelho, com a
 *      sessão do dev guardada — impasse comum continua indo à triagem;
 *  (2) `gravarPromptDoDev` com o sufixo da retomada não sobrescreve o pedido da primeira volta;
 *  (3) `lerBaseDaVerificacao` devolve a base gravada na primeira volta (a retomada compara com ela);
 *  (4) o contrato do executor na semente da metodologia: o dev executa, pergunta e não pesquisa.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'lote-0811-'))
const outfile = join(dir, 'techlead.mjs')
buildSync({ entryPoints: ['src/main/agentes/ferramentas-techlead.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
const L = await import(pathToFileURL(outfile).href)

console.log('(1) conferirRespostaAoDev')
{
  const fase = (extra = {}) => ({ numero: 7, nome: 'Corrigir a guarda', estado: 'em-curso', tentativa: 1, sessionId: 'sess-7', modelo: 'claude-sonnet-5', impasse: { em: '2026-11-08T00:04:00Z', minutos: 4, motivo: 'duvida', narracao: 'DÚVIDA: x' }, ...extra })
  const ativ = (f, estado = 'executando') => ({ estado, fases: [f] })
  const r = L.conferirRespostaAoDev(ativ(fase()), 7)
  ok('dúvida com a sessão guardada: ok, com a sessão e o modelo do dev', r.ok && r.sessionId === 'sess-7' && r.modelo === 'claude-sonnet-5', JSON.stringify(r))
  ok('o teste vermelho que parou o dev também se responde', L.conferirRespostaAoDev(ativ(fase({ impasse: { em: 'x', minutos: 6, motivo: 'vermelho', narracao: '' } })), 7).ok)
  const imp = L.conferirRespostaAoDev(ativ(fase({ impasse: { em: 'x', minutos: 15, motivo: 'sem-escrita', narracao: '' } })), 7)
  ok('impasse de 15 min sem escrita NÃO: vai à triagem, e a recusa diz isso', !imp.ok && imp.mensagem.includes('vai à triagem'), imp.mensagem)
  const sem = L.conferirRespostaAoDev(ativ(fase({ impasse: undefined })), 7)
  ok('fase sem dúvida pendente: recusa que manda julgar e usar `instrucao`', !sem.ok && sem.mensagem.includes('sem dúvida pendente') && sem.mensagem.includes('instrucao'), sem.mensagem)
  ok('fase já ok: recusa', !L.conferirRespostaAoDev(ativ(fase({ estado: 'ok' })), 7).ok)
  const semSessao = L.conferirRespostaAoDev(ativ(fase({ sessionId: undefined })), 7)
  ok('sem a sessão do dev guardada: recusa que manda reexecutar com a resposta na instrução', !semSessao.ok && semSessao.mensagem.includes('não foi guardada'), semSessao.mensagem)
  ok('atividade fora de "executando": recusa', !L.conferirRespostaAoDev(ativ(fase(), 'qa'), 7).ok)
  ok('fase que não existe: recusa', !L.conferirRespostaAoDev(ativ(fase()), 9).ok)
  ok('sem atividade: recusa', !L.conferirRespostaAoDev(null, 7).ok)
}

console.log('\n(2) gravarPromptDoDev com o sufixo da retomada')
{
  const pasta = mkdtempSync(join(dir, 'ativ-'))
  mkdirSync(join(pasta, 'prompts'))
  const c = (pedido) => ({ modelo: 'claude-sonnet-5', pasta: '/x', systemPrompt: 'contrato', pedido })
  const a = L.gravarPromptDoDev(pasta, { numero: 7, tentativa: 1 }, c('o pacote inteiro'))
  const b = L.gravarPromptDoDev(pasta, { numero: 7, tentativa: 1 }, c('Resposta do techlead à sua dúvida: só a guarda'), 'resposta')
  ok('a primeira volta fica em dev-fase-7-t1.md e a retomada em dev-fase-7-t1-resposta.md', a?.endsWith('dev-fase-7-t1.md') && b?.endsWith('dev-fase-7-t1-resposta.md'))
  ok('o pedido da primeira volta não foi sobrescrito', readFileSync(a, 'utf8').includes('o pacote inteiro') && readFileSync(b, 'utf8').includes('só a guarda'))
}

console.log('\n(3) lerBaseDaVerificacao')
{
  const fases = mkdtempSync(join(dir, 'fases-'))
  ok('sem arquivo: null', L.lerBaseDaVerificacao(fases, 7) === null)
  const base = [{ comando: 'npm run lint', codigo: 0, ms: 10, saida: '' }]
  L.gravarBaseDaVerificacao(fases, 7, 1, base)
  const lida = L.lerBaseDaVerificacao(fases, 7)
  ok('devolve a base gravada na primeira volta', Array.isArray(lida) && lida.length === 1 && lida[0].comando === 'npm run lint', JSON.stringify(lida))
  writeFileSync(join(fases, 'verificacao-fase-8.antes.json'), '{quebrado')
  ok('arquivo ilegível: null (a retomada mede de novo)', L.lerBaseDaVerificacao(fases, 8) === null)
}

console.log('\n(4) o contrato do executor na semente')
{
  const md = readFileSync('ponte/metodologia.md', 'utf8')
  const i = md.indexOf('## Contrato do executor\n')
  const j = md.indexOf('\n## ', i + 5)
  const c = md.slice(i, j)
  ok('o dev EXECUTA e o que a instrução não responde é dúvida do techlead', c.includes('você EXECUTA a instrução') && c.includes('**dúvida dele**, não pesquisa sua'))
  ok('o ritmo: ler só o que vai editar, em paralelo; teste uma vez; lint num comando só; sem typecheck nem build', c.includes('Leia só o que vai editar') && c.includes('em paralelo') && c.includes('Rode o teste da fase, uma vez') && c.includes('num comando só') && c.includes('não os rode'))
  ok('vermelho causado pela instrução: DÚVIDA na hora, no formato da primeira linha', c.includes('pare na hora com a DÚVIDA') && c.includes('`DÚVIDA: <o fato medido'))
  ok('proibido numa fase: node_modules, script de prova, console.log, aplicar parte da instrução', c.includes('node_modules/') && c.includes('script de prova') && c.includes('console.log') && c.includes('aplicar só parte da instrução'))
  ok('as regras de antes que continuam: dependência, commit, .IA, rastro, comentário do porquê, sem code review', c.includes('Nunca altere versão de dependência') && c.includes('Sem commit nem push') && c.includes('não escreve na `.IA`') && c.includes('O repositório não fala da plataforma') && c.includes('Comente o PORQUÊ') && c.includes('Não rode code review'))
  ok('a seção paralela continua no lugar (situacional do executor)', md.includes('### Quando você é uma fase PARALELA') && md.indexOf('### Quando você é uma fase PARALELA') > i)
  ok('o "pode ser um pedido avulso (investigar…)" saiu', !c.includes('Pode ser um pedido avulso (investigar'))
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas ? 1 : 0)
