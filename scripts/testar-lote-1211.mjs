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
  ok('a metodologia do plano pede a fase de ambiente com o corpo do código, por variante', /Gravação nova no legado: antes de publicar, fase de ambiente[^.]*que chama a rota real com o corpo do código, por variante da SPEC/.test(met))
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
  // 15/11: a chamada mora em `executarDocumentacao`, o miolo que o `documentar` e o agente da base da verdade usam; o `documentar` chega nele.
  ok('o documentar da Arquiteta passa o trecho lido do historico.md', fonte.includes('base, repositorio }, base, documentacaoDitada(a.pasta))') && fonte.includes('executarDocumentacao(opts, atividades, a, { repoDoc, lista, instrucao, motivo, base: v.base'))
}

console.log('\n(F4b) os vermelhos já aceitos contam por caso, não por linha do Pest')
{
  const V = await empacotar('src/main/vermelhosDaSuite.ts', 'vermelhos.mjs')
  // a medida real da 7.7b: "Tests: 2 failed" e 4 nomes (a classe e o caso de cada falha)
  const vermelhos = [
    'Tests\\Feature\\OsFiltroPorAtividadeTest',
    'Tests\\Feature\\RotasFechadasTest',
    'Tests\\Feature\\OsFiltroPorAtividadeTest > it recorta como o relató',
    'Tests\\Feature\\RotasFechadasTest > it toda rota do v1 fora da list'
  ]
  ok('2 falhas com classe e caso contam 2', V.quantosCasos(vermelhos) === 2, V.quantosCasos(vermelhos))
  ok('classe sem caso conta 1', V.quantosCasos(['Tests\\Feature\\XTest']) === 1)
  ok('vitest (sempre com ">") conta por linha', V.quantosCasos(['src/a.test.ts > bloco > caso 1', 'src/a.test.ts > bloco > caso 2']) === 2)
  const aceitos = new Set(vermelhos)
  const medida = { codigo: 1, vermelhos, falharam: 2 }
  const r = V.vermelhosJaConhecidos(medida, aceitos, ['app/Gateways/Ctrle/CepCtrle.php', 'tests/Feature/CepTest.php'])
  ok('a medida da 7.7b se aceita sozinha', Array.isArray(r) && r.length === 4, JSON.stringify(r))
  ok('com um vermelho escondido (3 failed), não se aceita', V.vermelhosJaConhecidos({ ...medida, falharam: 3 }, aceitos, []) === null)
  ok('a atividade que tocou o arquivo do teste ainda pergunta', V.vermelhosJaConhecidos(medida, aceitos, ['tests/Feature/RotasFechadasTest.php']) === null)
}

// ======================================================================================================
// Lote da análise de 12/11 (7.6a, 7.6b, 7.7a, 7.7b e o chat web): grupos 1 a 5.
// ======================================================================================================
const { mkdtempSync: tmpdir, writeFileSync: escrever, mkdirSync: criar, utimesSync } = await import('node:fs')

console.log('\n(G1) volta à base, ambiente fora da base, conferência falha, origem relativa')
{
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('a volta à base usa checkout -f', fonte.includes('`git checkout -f -B ${p.base} origin/${p.base}`'))
  ok('volta que falhou marca o ambiente e muda o rótulo', fonte.includes('atividades.registrarAmbienteForaDaBase(p.ambiente, p.base') && fonte.includes('NÃO voltou para a'))
  ok('a origem do envio é resolvida contra a pasta do projeto', fonte.includes('resolve(projeto.pasta, o)'))
  const A = await empacotar('src/main/ambientesForaDaBase.ts', 'fora.mjs')
  const home = tmpdir(join(dir, 'home-'))
  ok('sem registro: lista vazia e aviso vazio', A.ambientesForaDaBase(home, 'rein').length === 0 && A.avisoDosAmbientesForaDaBase([]) === '')
  A.marcarAmbienteForaDaBase(home, 'rein', { ambiente: 'teste05', base: '6.6.0.1', em: '2026-11-12T03:14:28Z', atividade: '7-7a', saida: 'FALHOU' })
  const lista = A.ambientesForaDaBase(home, 'rein')
  const aviso = A.avisoDosAmbientesForaDaBase(lista)
  ok('marcado: o aviso cita o ambiente, a base e o checkout -f', lista.length === 1 && aviso.includes('teste05 fora da `6.6.0.1`') && aviso.includes('git checkout -f -B 6.6.0.1'), aviso)
  A.limparAmbienteForaDaBase(home, 'rein', 'teste05')
  ok('a volta que deu certo limpa', A.ambientesForaDaBase(home, 'rein').length === 0)
  const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead.mjs')
  const pasta = tmpdir(join(dir, 'ativ-'))
  criar(join(pasta, 'provas', 'publicacao-20261112-001119'), { recursive: true })
  escrever(join(pasta, 'provas', 'publicacao-20261112-001119', 'publicacao.md'), '### 1. rodou (0,6 s) — `rm -rf x`\n### 3. FALHOU (0,6 s) — `grep -c cep api/v1/index.php`\n')
  const f = T.falhasDaPublicacaoDaFase(pasta, '2026-01-01T00:00:00Z')
  ok('a conferência que falhou na publicação da fase é achada', f.length === 1 && f[0] === 'grep -c cep api/v1/index.php', JSON.stringify(f))
  ok('publicação de antes da tentativa não conta', T.falhasDaPublicacaoDaFase(pasta, new Date(Date.now() + 60_000).toISOString()).length === 0)
  const ctl = readFileSync('src/main/agentes/ferramentas-techlead.ts', 'utf8')
  ok('julgar_fase de ambiente exige conferencia_falha_porque', ctl.includes('"conferencia_falha_porque": "<o erro da conferência') && ctl.includes("fase.tipo === 'ambiente' && fase.estado === 'em-curso'"))
  const ctx = readFileSync('src/main/contextoDoProjeto.ts', 'utf8')
  ok('o contexto do plano mostra o ambiente fora da base', ctx.includes('### Ambiente fora da base'))
}

console.log('\n(G2) preços 5.5, legado na triagem, documentação com o contrato, caminho fora do chão')
{
  const C2 = await empacotar('src/main/custos.ts', 'custos.mjs')
  const uso = { input_tokens: 1_000_000, output_tokens: 1_000_000, cache_read_input_tokens: 1_000_000 }
  ok('Sonnet 5.5: 2 + 10 + 0,10', Math.abs(C2.estimarCustoUsd('claude-sonnet-5-5', uso) - 12.1) < 1e-9, C2.estimarCustoUsd('claude-sonnet-5-5', uso))
  ok('Opus 5.5: 4 + 20 + 0,20', Math.abs(C2.estimarCustoUsd('claude-opus-5-5', uso) - 24.2) < 1e-9)
  ok('Haiku 5.5: 0,10 + 0,50 + 0,01', Math.abs(C2.estimarCustoUsd('claude-haiku-5-5', uso) - 0.61) < 1e-9)
  ok('sufixo [1m] e id com data acham o 5.5, não o 5', C2.precoDoModelo('claude-opus-5-5[1m]').entrada === 4 && C2.precoDoModelo('claude-sonnet-5-5-20261101').entrada === 2 && C2.precoDoModelo('claude-opus-5').entrada === 5)
  const met = readFileSync('ponte/metodologia.md', 'utf8')
  ok('a triagem cita o legado antes de decidir valor validado por ele', met.includes('Regra do legado e regra fiscal não se decidem pelo README'))
  const pedido = F.pedidoDaDocumentacao({ arquivos: ['docs/integracoes/cep.md'], instrucao: 'x'.repeat(20), motivo: 'y'.repeat(20) }, 'verdade', null)
  ok('o documentador lê o contrato do provedor antes de prometer', pedido.includes('leia ANTES o contrato do provedor'))
  const G2 = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'triagem2.mjs')
  ok('caminho fora do chão no teste é achado', JSON.stringify(G2.caminhosForaDoChao('php provas/medir.php --raiz=/nao/existe → código 1')) === '["/nao/existe"]')
  ok('rota de API e /home não contam', G2.caminhosForaDoChao('GET /cep/80010000 e /home/jean/x e https://c5/teste05/api/v1').length === 0, JSON.stringify(G2.caminhosForaDoChao('GET /cep/80010000 e /home/jean/x e https://c5/teste05/api/v1')))
  const av = G2.avisosDoPlano([{ nome: 'Script', instrucao: 'escreva o script', teste: 'rode com --raiz=/nao/existe' }, { nome: 'Publicar', tipo: 'ambiente', instrucao: 'envie para /var/www/html/teste05' }])
  ok('o plano avisa a fase de código, e não a de ambiente', av.length === 1 && av[0].includes('/nao/existe'), JSON.stringify(av))
}

console.log('\n(G3) teto de contexto, suíte velha, casos, fixture, passos, medição')
{
  const P = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  ok('o teto de contexto é 180 mil (o mesmo do gatilho da compactação, desde 20/11)', P.TETO_DE_CONTEXTO_DA_ARQUITETA === 180_000)
  const Ff = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento2.mjs')
  const base = { suiteDoReview: { estado: 'rodada', em: '2026-11-12T04:00:00Z' }, suitesMedidas: [] }
  const fase = (extra) => ({ numero: 5, estado: 'ok', repositorio: 'Ctrle7Api', concluidaEmIso: '2026-11-12T04:50:00Z', arquivosTocados: ['app/Data/EnderecoCep.php'], ...extra })
  ok('fase só de comentário não envelhece a suíte', Ff.reposComSuiteVelha({ ...base, fases: [fase({ so_comentario: true })] }, () => true).faltam.length === 0)
  ok('fase que tocou só documentação também não', Ff.reposComSuiteVelha({ ...base, fases: [fase({ arquivosTocados: ['docs/integracoes/cep.md'] })] }, () => true).faltam.length === 0)
  ok('fase de código envelhece', Ff.reposComSuiteVelha({ ...base, fases: [fase({})] }, () => true).faltam.length === 1)
  const T3 = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead3.mjs')
  ok('até 15 outros casos', T3.MAX_OUTROS_CASOS === 15)
  const extras = T3.arquivosDeTesteForaDoDecidido(['Ctrle7Api/tests/Contrato/sonda-contrato.json', 'Ctrle7Api/tests/Feature/OutroTest.php'], { arquivo: 'tests/Contrato/SondaContratoTest.php' })
  ok('o fixture .json ao lado do teste decidido não é teste extra; outro teste é', extras.length === 1 && extras[0].endsWith('OutroTest.php'), JSON.stringify(extras))
  const amb = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambiente.mjs')).href)
  ok('o plano de publicação aceita 25 passos', amb.MAXIMO_DE_PASSOS_DO_PLANO === 25)
  const med = readFileSync('scripts/medir-atividade.mjs', 'utf8')
  ok('a medição separa prova que falhou de recusa', med.includes('provasQueFalharam') && med.includes('provas que rodaram e falharam'))
}

console.log('\n(G4) QA: critério independente, roteiros que andaram, fase sobre diagnóstico incerto')
{
  const Q = await empacotar('src/main/agentes/ferramentas-qa.ts', 'qa4.mjs')
  ok('"como C1 falhou" é recusado', Q.problemaDeNaoProvadoPorOutro('Como C1 falhou, C3 não foi provado.', ['C1']) === true)
  ok('"depende de C1: usa o cliente criado" passa', Q.problemaDeNaoProvadoPorOutro('depende de C1: usa o cliente que o C1 cria', ['C1']) === false)
  ok('sem critério falhado, nada a recusar', Q.problemaDeNaoProvadoPorOutro('como C1 falhou', []) === false)
  ok('motivo de massa (sem citar outro critério) passa', Q.problemaDeNaoProvadoPorOutro('não achei cliente com dois endereços', ['C1']) === false)
  const S4 = await empacotar('src/main/atividades.ts', 'atividades4.mjs')
  ok('"não consegui confirmar se o POST saiu" é diagnóstico incerto', S4.RE_DIAGNOSTICO_INCERTO.test('Não consegui confirmar se o POST saiu nem o que ele devolveu.'))
  ok('"o POST voltou 503" é diagnóstico certo', !S4.RE_DIAGNOSTICO_INCERTO.test('o POST /clientes voltou 503 e o formulário mostrou o aviso'))
  const P = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  const pasta = tmpdir(join(dir, 'qa-'))
  const tela = (nome, ok2) => {
    criar(join(pasta, 'provas', nome), { recursive: true })
    escrever(join(pasta, 'provas', nome, 'resultado.json'), JSON.stringify({ ok: ok2 }))
    escrever(join(pasta, 'provas', nome, 'passos.json'), JSON.stringify({ passos: [{ acao: 'abrir', url: 'https://h/x' }, { acao: 'clicar', alvo: 'papel=button:Novo cliente' }] }))
  }
  tela('tela-20261112-010000', true)
  tela('tela-20261112-010500', false)
  const r = P.roteirosQueAndaram(pasta)
  ok('só a prova que andou vira roteiro, com o seletor', r.length === 1 && r[0].texto.includes('papel=button:Novo cliente') && r[0].texto.includes('tela-20261112-010000') && !r[0].texto.includes('010500'), JSON.stringify(r))
  ok('sem provas, nada', P.roteirosQueAndaram(tmpdir(join(dir, 'vazio-'))).length === 0)
}

console.log('\n(G5) chat web: estado sem medir, divergência, acao obrigatório, fatos de ambiente, cartões baratos')
{
  const conv = readFileSync('ponte/conversa-projeto.mjs', 'utf8')
  ok('estado de servidor sem medir leva "segundo <fonte>, não medido"', conv.includes('"segundo <fonte>, não medido"'))
  ok('divergir do cartão: diga e comente cada botão', conv.toLowerCase().includes('comente cada botão em meia linha'))
  ok('bloco acao obrigatório em toda recomendação de botão', conv.includes('inclusive "Aprovar" sem comentário'))
  // 15/11: os fatos de ambiente moram na memória do projeto (`~/claude/<apelido>/memoria/`, com o MEMORY.md no contexto), não mais num arquivo na casa; a linha vale para os três tipos.
  ok('fatos de ambiente do projeto na memória, lida antes de avaliar um cartão', conv.includes('- Memória do projeto em `~/claude/<apelido>/memoria/`') && conv.includes('o fato que você MEDIU e outra atividade vai precisar vira nota lá, com data e fonte') && !conv.includes('~/claude/<apelido>/fatos-de-ambiente.md'))
  ok('cartão de SPEC/plano com teto de leituras', conv.includes('no máximo 6 leituras'))
  ok('160 palavras acima do Como conferi', conv.includes('Até 160 palavras ACIMA'))
}

console.log(`\n${total - falhas}/${total} passaram`)
process.exit(falhas ? 1 : 0)
