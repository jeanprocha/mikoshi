#!/usr/bin/env node
/**
 * TESTE SECO do lote de 12/11 (avaliação da 7.6b da REIN: 2h41, três recusas do legado só achadas na tela, o envelope barrando
 * heredoc duas vezes, uma rodada da QA perdida por erro fora da vista e a documentação ditada no pedido trocada por um resumo).
 *
 *   node scripts/testar-lote-1211.mjs
 *
 *  (P1) o envelope lê o corpo de heredoc que só vai para um arquivo como dado — os casos estão em testar-envelope.mjs;
 *  (P2) a metodologia do plano pede a chamada real no ambiente de teste para gravação nova no legado;
 *  (P3) o conferir que falha lista os erros de validação fora da vista — o caso real está em testar-navegador.mjs (R21);
 *  (P4) o subagente de documentar recebe o trecho "Documentação" do pedido do Jean como está.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1211-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const F = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento.mjs')
const C = await empacotar('src/main/comando.ts', 'comando.mjs')

console.log('\n(P1) heredoc que só grava arquivo é dado')
{
  const segs = C.tokenizar("cat > app/A.php <<'EOF'\n/**\n * x\n */\nEOF\nls")
  ok('o corpo não vira segmento', !segs.some((s) => s.nome === '/**' || s.nome === '*'), JSON.stringify(segs.map((s) => s.nome)))
  ok('o comando depois do corpo continua sendo segmento', segs.some((s) => s.nome === 'ls'), JSON.stringify(segs.map((s) => s.nome)))
  const bash = C.tokenizar("bash <<'EOF'\nrm -rf x\nEOF")
  ok('o corpo de bash <<EOF continua sendo comando', bash.some((s) => s.nome === 'rm'), JSON.stringify(bash.map((s) => s.nome)))
}

console.log('\n(P2) gravação nova no legado tem chamada real antes da publicação')
{
  const met = readFileSync('ponte/metodologia.md', 'utf8')
  ok('a metodologia do plano pede a fase de ambiente com o corpo do código, por variante', met.includes('Gravação nova no legado: antes de publicar, fase de ambiente que chama a rota real com o corpo do código, por variante da SPEC.'))
}

console.log('\n(P3) erro de validação fora da vista')
{
  const nav = readFileSync('ponte/navegador.mjs', 'utf8')
  ok('o conferir que falha chama errosDeValidacao', nav.includes('await errosDeValidacao(ctx.atual())'))
  const met = readFileSync('ponte/metodologia.md', 'utf8')
  ok('a QA preenche o campo apontado e prova os critérios independentes', met.includes('Salvar sem efeito não é defeito ainda') && met.includes('não espera o C1'))
}

console.log('\n(P4) a documentação ditada no pedido chega ao subagente')
{
  const historico = [
    '# Pedido recebido',
    '',
    '> Abra uma atividade no Api: 9.9 — exemplo.',
    '> ',
    '> Contexto: um contexto qualquer.',
    '> ',
    '> Fora desta atividade: a 9.10.',
    '> ',
    '> Documentação (base da verdade, na Api): o docs/integracoes/legado.md ganha a rota. No trecho do PUT, troque para: desde o abc123 o legado recusa CPF inválido, mas o CNPJ inválido só gera aviso.',
    '> O WhatsApp continua só com a validação do C7.',
    '> ',
    '> Testes:',
    '> - Api, de feature: 201 com o espelho.',
    '',
    '## História da atividade',
    '',
    'Documentação: isto já não é pedido.'
  ].join('\n')
  const d = F.documentacaoDitadaNoPedido(historico)
  ok('acha o trecho a partir da linha "Documentação…:"', d?.startsWith('Documentação (base da verdade, na Api):'), d)
  ok('leva a frase ditada inteira, com a linha seguinte', d?.includes('o CNPJ inválido só gera aviso') && d?.includes('O WhatsApp continua'), d)
  ok('para no próximo rótulo ("Testes:")', d && !d.includes('Testes') && !d.includes('feature'), d)
  ok('não lê o que vem depois da citação', d && !d.includes('isto já não é pedido'), d)
  const negrito = F.documentacaoDitadaNoPedido('# Pedido recebido\n\n> **Documentação:** escreva X.\n> **Testes:** Y.\n')
  ok('com negrito também', negrito === '**Documentação:** escreva X.', negrito)
  ok('pedido sem trecho de documentação: null', F.documentacaoDitadaNoPedido('# Pedido recebido\n\n> Faça X.\n') === null)
  ok('histórico sem pedido: null', F.documentacaoDitadaNoPedido('## outra coisa') === null)
  const args = { arquivos: ['docs/integracoes/legado.md'], instrucao: 'escreva a rota nova a partir do controller', motivo: 'a rota é nova nesta atividade' }
  const com = F.pedidoDaDocumentacao(args, 'verdade', d)
  ok('o pedido ao subagente traz o trecho, citado, e manda usar a frase como está', com.includes('O que o Jean ditou no pedido') && com.includes('> Documentação (base da verdade') && com.includes('sem resumir'), com)
  const sem = F.pedidoDaDocumentacao(args, 'verdade', null)
  ok('sem trecho, o pedido fica como antes', !sem.includes('O que o Jean ditou'))
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('o documentar da Arquiteta passa o trecho lido do historico.md', fonte.includes('v.base, documentacaoDitada(a.pasta))'))
}

console.log(`\n${total - falhas}/${total} passaram`)
process.exit(falhas ? 1 : 0)
