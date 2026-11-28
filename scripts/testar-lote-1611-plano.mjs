#!/usr/bin/env node
/**
 * TESTE SECO do lote de 16/11 do plano e da prova de critérios (atividade real da Api por base: critério sem prova executável,
 * testes antigos não previstos, dev sempre em Haiku, decidir_teste recusado três vezes).
 *
 *   node scripts/testar-lote-1611-plano.mjs
 *
 *  (D4) decidir_teste herda os casos do plano que a decisão não traz;
 *  (A1) o plano declara os critérios de código sem prova executada (validação e cartão do plano);
 *  (A2) arquivo de configuração de servidor exige validação executada em decidir_teste "sem-teste";
 *  (A3) o cartão de merge mostra os critérios sem prova executada;
 *  (D1) o plano prevê os testes antigos quando a mudança atravessa o sistema;
 *  (D2) dev em Sonnet só na fase grande (desligado por padrão, liga por projeto).
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
// Mesmo teto de git da suíte do lote 1511: a pasta de teste fica dentro do repositório e o git não pode subir até ele.
process.env.GIT_CEILING_DIRECTORIES = join(process.cwd(), 'dist-teste').replace(/\\/g, '/')
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1611-plano-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'ferramentas-techlead.mjs')

/** Uma atividade numa casa temporária (o serviço real por cima) e um repositório com testes, para decidir_teste. */
function atividadeComRepo(nome, fases, extra = {}) {
  const home = mkdtempSync(join(dir, 'home-'))
  const slug = `lab-2026-11-16-${nome}`
  const raiz = join(home, 'atividades', slug)
  mkdirSync(raiz, { recursive: true })
  const repo = join(home, 'projetos', 'lab')
  mkdirSync(join(repo, 'src'), { recursive: true })
  mkdirSync(join(repo, 'tests'), { recursive: true })
  writeFileSync(join(repo, 'src', 'a.test.ts'), "it('um caso antigo', () => {})\n")
  const caminho = join(raiz, 'atividade.json')
  writeFileSync(caminho, JSON.stringify({ slug, apelido: 'lab', titulo: nome, objetivo: nome, estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases, ...extra }))
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: repo }, aoMudar: () => {} })
  const eventos = []
  const ctx = { atividades: svc, emitir: (e) => eventos.push(e), papelAtual: () => ({ papel: 'techlead' }), validarTetos: () => null, pastaDoProjeto: repo, home, apelido: 'lab' }
  const ganchos = { pastaDaFase: () => repo, extras: () => [], mapa: () => null }
  return { svc, ctx, ganchos, eventos, repo, raiz, ler: () => JSON.parse(readFileSync(caminho, 'utf8')) }
}
const fasePendente = (numero, teste, extra = {}) => ({ numero, nome: `fase ${numero}`, instrucao: 'faça', teste, depende: [], tentativa: 1, estado: 'pendente', ...extra })
const decidir = (at, args) => T.decidirTeste(at.ctx, args, at.ganchos)

console.log('\n(D4) decidir_teste herda os casos do plano que a decisão não traz')
{
  const plano5 = 'Rode `npm test -- src/b.test.ts`. Casos: caso um do plano; caso dois do plano; caso tres do plano; caso quatro do plano; caso cinco do plano. Passou: verde'
  const base = { numero: 1, arquivo: 'src/b.test.ts', caso: 'caso um', situacao: 'novo', redundancia: 'o a.test.ts não cobre o caso um' }
  const at = atividadeComRepo('herda', [fasePendente(1, plano5)])
  const r = decidir(at, base)
  const g = at.ler().fases[0].testeDecidido
  ok('plano com 5 casos e decisão com 1: aceita', r.ok, r.texto)
  ok('...com 4 herdados em outros_casos, no mesmo arquivo, na ordem do plano', g?.outros?.length === 4 && g.outros[0].caso === 'caso dois do plano' && g.outros[3].caso === 'caso cinco do plano' && g.outros.every((o) => o.arquivo === 'src/b.test.ts'), JSON.stringify(g))
  ok('...e a resposta diz quantos foram herdados', r.texto.includes('Herdei 4 casos do plano'), r.texto)
  ok('...e não grava casos_fora (ninguém tirou nada)', g?.casosFora === undefined)

  const atFora = atividadeComRepo('com-fora', [fasePendente(1, plano5)])
  const rFora = decidir(atFora, { ...base, casos_fora: 'os casos tres a cinco já estão no a.test.ts' })
  const gFora = atFora.ler().fases[0].testeDecidido
  ok('com casos_fora: como hoje (aceita, nada herdado, o porquê gravado)', rFora.ok && !gFora.outros && gFora.casosFora?.includes('já estão') && !rFora.texto.includes('Herdei'), rFora.texto)

  const atNenhum = atividadeComRepo('nenhum', [fasePendente(1, plano5)])
  const rNenhum = decidir(atNenhum, { ...base, casos_fora: 'nenhum: o dev escreve todos os casos do campo teste' })
  const gNenhum = atNenhum.ler().fases[0].testeDecidido
  ok('casos_fora "nenhum" é pedido de herdar tudo: aceita com 4 herdados e sem casosFora', rNenhum.ok && gNenhum.outros?.length === 4 && gNenhum.casosFora === undefined, rNenhum.texto)

  const parcial = decidir(atividadeComRepo('parcial', [fasePendente(1, plano5)]), { ...base, outros_casos: [{ caso: 'caso dois' }, { caso: 'caso tres' }] })
  ok('decisão com 3 de 5: herda os 2 que faltam', parcial.ok && parcial.texto.includes('Herdei 2 casos'), parcial.texto)

  const terceiro = decidir(atividadeComRepo('conteudo', [fasePendente(1, plano5)]), { ...base, caso: 'Caso TRÊS do plano!' })
  const gTerceiro = (() => { const t = terceiro; return t })()
  ok('decisão com o 3º caso do plano (texto com caixa, acento e pontuação diferentes): herda o 1º, 2º, 4º e 5º, sem duplicar o 3º', terceiro.ok && terceiro.texto.includes('Herdei 4 casos') && ['caso um do plano', 'caso dois do plano', 'caso quatro do plano', 'caso cinco do plano'].every((c) => terceiro.texto.includes(c)) && !/\(\d\) caso tres do plano/.test(gTerceiro.texto), terceiro.texto)

  const muitos = `Rode \`npm test -- src/b.test.ts\`. Casos: ${Array.from({ length: 17 }, (_, i) => `caso numero ${i + 1} do plano`).join('; ')}. Passou: verde`
  const atMuitos = atividadeComRepo('teto', [fasePendente(1, muitos)])
  const rMuitos = decidir(atMuitos, base)
  ok('acima do teto de casos extras: recusa pedindo casos_fora, nada gravado', !rMuitos.ok && rMuitos.texto.includes('casos_fora') && rMuitos.texto.includes('teto') && !atMuitos.ler().fases[0].testeDecidido, rMuitos.texto)
  const noTeto = `Rode \`npm test -- src/b.test.ts\`. Casos: ${Array.from({ length: 16 }, (_, i) => `caso numero ${i + 1} do plano`).join('; ')}. Passou: verde`
  const rNoTeto = decidir(atividadeComRepo('no-teto', [fasePendente(1, noTeto)]), { ...base, caso: 'caso numero 1 do plano' })
  ok('exatamente no teto (1 + 15): herda os 15', rNoTeto.ok && rNoTeto.texto.includes('Herdei 15 casos'), rNoTeto.texto)

  const rJa = decidir(atividadeComRepo('ja-coberto', [fasePendente(1, plano5)]), { numero: 1, arquivo: 'src/a.test.ts', caso: 'um caso antigo', situacao: 'ja-coberto', redundancia: 'já existe', fora_do_plano: 'o caso antigo já prova a fase no a.test.ts' })
  ok('ja-coberto não herda (não escreve caso)', rJa.ok && !rJa.texto.includes('Herdei'), rJa.texto)

  // 17/11 (Laboratório, fase 1 do CLI de tarefas): o plano com 13 casos longos e a decisão (o `caso` + 11 `outros_casos`, como objetos `{ caso }`) em frases curtas.
  // Textos reais do plano.json e da chamada de decidir_teste das 03:48:58 UTC. Antes: 1 reconhecido, 12 "faltando" + 11 trazidos > teto de 15, recusa.
  const planoLab = [
    'node testar.mjs sai 0 com "todos os casos passaram". Casos novos em testar.mjs (cada um com env TAREFAS_ARQUIVO=<tmp>/padrao.json e HOME=<tmp>/casa, salvo o caso C3-padrão):',
    '- `--arquivo A nova "x"` → sai 0, A tem 1 tarefa "x", <tmp>/padrao.json NÃO existe (C1).',
    '- `listar --arquivo A` → stdout contém "x"; `nova "y" --arquivo A` e `--arquivo A concluir 1` → A com 2 tarefas e a 1 concluída; padrao.json continua inexistente (C1, C2).',
    '- `--arquivo A nova "z" --prazo 2026-12-01` → a tarefa z em A tem prazo 2026-12-01 (opções do comando seguem funcionando).',
    '- `nova "ver --arquivo depois" --arquivo A` → título gravado é exatamente "ver --arquivo depois".',
    '- sem --arquivo, com TAREFAS_ARQUIVO: `nova "p"` grava em padrao.json; sem TAREFAS_ARQUIVO e HOME=<tmp>/casa: `nova "h"` grava em <tmp>/casa/.tarefas.json (C3).',
    '- `listar --arquivo` e `--arquivo --estado aberta listar` → status 1, stderr "erro: uso: --arquivo <caminho>", nenhum arquivo novo em <tmp> (C4).',
    '- `--arquivo <tmp>/nao/existe/t.json nova "q"` → status 1, stderr "erro: não consigo gravar em <tmp>/nao/existe/t.json", <tmp>/nao não existe (C5).',
    '- arquivo R com 1 tarefa e chmod 0o444: `--arquivo R nova "q"` → status 1, mesma mensagem com R, conteúdo de R idêntico; `--arquivo R listar` → status 0 (C5, só quem grava recusa).',
    '- pasta D com chmod 0o555: `--arquivo D/t.json nova "q"` → status 1, mensagem com D/t.json, D/t.json não existe (C5).',
    'Falhou: qualquer "FALHOU:" na saída ou saída diferente de 0.'
  ].join('\n')
  const decididaLab = {
    numero: 1, arquivo: 'testar.mjs', situacao: 'novo',
    caso: '--arquivo A nova "x" grava em A e não toca no padrão (C1)',
    redundancia: 'testar.mjs só cobre os comandos atuais sem --arquivo; nenhum caso usa --arquivo.',
    outros_casos: [
      'listar --arquivo A mostra x', 'nova y --arquivo A e --arquivo A concluir 1', '--arquivo A nova z --prazo 2026-12-01', 'título com --arquivo no texto preservado',
      'TAREFAS_ARQUIVO sem --arquivo grava em padrao.json', 'HOME sem variável grava em ~/.tarefas.json', '--arquivo sem caminho: erro de uso e nada gravado',
      '--arquivo em pasta inexistente: não consigo gravar', '--arquivo somente leitura: não consigo gravar e conteúdo intacto', '--arquivo R listar funciona', 'pasta sem permissão: não consigo gravar'
    ].map((caso) => ({ caso }))
  }
  ok('o plano real da fase 1 tem 13 casos (a conta que a recusa citou)', T.casosPedidosNoPlano(planoLab).length === 13)
  const atLab = atividadeComRepo('lab-real', [fasePendente(1, planoLab)])
  const rLab = decidir(atLab, decididaLab)
  const gLab = atLab.ler().fases[0].testeDecidido
  ok('caso real (1 caso + 11 objetos { caso } parafraseados): aceita, sem a recusa do teto', rLab.ok && !rLab.texto.includes('teto'), rLab.texto)
  ok('...e herda SÓ o que realmente falta: "padrao.json continua inexistente"', rLab.texto.includes('Herdei 1 caso') && rLab.texto.includes('padrao.json continua inexistente') && gLab?.outros?.length === 12, rLab.texto)
  ok('mistura de objeto e texto simples em outros_casos: lida igual', decidir(atividadeComRepo('lab-misto', [fasePendente(1, planoLab)]), { ...decididaLab, outros_casos: decididaLab.outros_casos.map((o, i) => (i % 2 ? o.caso : o)) }).texto.includes('Herdei 1 caso'))
  const semAsCrases = decidir(atividadeComRepo('lab-crases', [fasePendente(1, planoLab)]), {
    ...decididaLab,
    outros_casos: decididaLab.outros_casos.map((o) => ({ caso: o.caso === 'listar --arquivo A mostra x' ? 'conferir que listar --arquivo A devolve a tarefa x' : o.caso }))
  })
  ok('paráfrase com o mesmo trecho entre crases do plano (listar --arquivo A) coincide', semAsCrases.ok && semAsCrases.texto.includes('Herdei 1 caso'), semAsCrases.texto)

  // Decisão com 1 caso só (plano de 5): continua herdando o resto (os testes acima do D4 já cobrem; aqui com o texto longo do plano).
  const umSo = decidir(atividadeComRepo('lab-um', [fasePendente(1, planoLab)]), { ...decididaLab, outros_casos: undefined })
  ok('decisão com 1 caso e plano de 13: herda os 12 restantes (cabe no teto)', umSo.ok && umSo.texto.includes('Herdei 12 casos'), umSo.texto)

  // Quase todos os casos trazidos mas nenhum reconhecível: não soma os "faltantes" até estourar o teto; cita os não reconhecidos e pede casos_fora.
  const planoSemRelacao = 'Rode `npm test -- src/b.test.ts`. Casos: caso alfa do plano; caso beta do plano; caso gama do plano; caso delta do plano; caso epsilon do plano. Passou: verde'
  const semPar = decidir(atividadeComRepo('lab-sem-par', [fasePendente(1, planoSemRelacao)]), { numero: 1, arquivo: 'src/b.test.ts', situacao: 'novo', caso: 'zeta', redundancia: 'o a.test.ts não cobre', outros_casos: [{ caso: 'eta' }, { caso: 'teta' }, { caso: 'iota' }] })
  ok('4 decididos para 5 do plano, sem pareamento: recusa citando até 3 casos do plano e casos_fora, sem a conta do teto', !semPar.ok && semPar.texto.includes('não reconheci') && semPar.texto.includes('caso alfa do plano') && semPar.texto.includes('caso gama do plano') && !semPar.texto.includes('caso delta do plano') && semPar.texto.includes('e mais 2') && semPar.texto.includes('casos_fora') && !semPar.texto.includes('teto'), semPar.texto)
}

console.log('\n(17/11) conferência não é caso; paráfrase do dev vale no julgar_fase (atividade "Suíte da Api verde" da REIN)')
{
  // Os textos reais das duas fases recusadas na primeira chamada de julgar_fase, sem faltar teste nenhum.
  const teste1 =
    "Rode `php artisan test tests/Feature/RotasFechadasTest.php` — passa com 0 falhas. Casos: GET /api/v1/cep/80010000 sem token → 401; rota com where('cpf','[0-9]{11}') sem exemplo → exceção com a rota, {cpf} e o caminho do arquivo; where('cep','[0-9]{8}') → uri com 80010000; exemplo que não casa com o padrão → exceção com o padrão; parâmetro sem where → '1'; a contagem de chamadas segue > 60. git diff --stat mostra só tests/Feature/RotasFechadasTest.php."
  const teste2 =
    "Rode `php artisan test --filter=OsFiltroPorAtividade` — 0 falhas, e a saída lista o 'recorta como o relatório' duas vezes (dia 17/10 e dia 17/11). Casos: em 17/10/2026 contadas > 4 e painel = contadas e lista = OS das contadas; em 17/11/2026 contadas = 4 com as mesmas igualdades; os outros 22 testes seguem passando. git diff --stat mostra só tests/Feature/OsFiltroPorAtividadeTest.php."
  const c1 = T.lerCasosDoPlano(teste1)
  ok('fase 1: o "git diff --stat" colado no fim do último caso é cortado: o caso vira "a contagem de chamadas segue > 60"', c1.casos.length === 6 && c1.casos[5] === 'a contagem de chamadas segue > 60' && c1.conferencias.length === 1 && c1.conferencias[0].startsWith('git diff --stat'), JSON.stringify(c1))
  ok('...e casosPedidosNoPlano (o número de casos pedidos de toda a plataforma) é o mesmo', T.casosPedidosNoPlano(teste1).length === 6)
  const c2 = T.lerCasosDoPlano(teste2)
  ok('fase 2: "os outros 22 testes seguem passando. git diff --stat …" não é caso: sobram os 2 de verdade', c2.casos.length === 2 && c2.casos[1] === 'em 17/11/2026 contadas = 4 com as mesmas igualdades' && c2.conferencias.length === 1, JSON.stringify(c2))
  ok('"os demais testes continuam verdes", "a suíte segue verde" e "nenhum outro arquivo muda" também são conferência', ['os demais testes continuam verdes', 'a suíte segue verde', 'nenhum outro arquivo muda'].every((f) => T.lerCasosDoPlano(`Casos: a entrada x dá y; ${f}. Passou: verde`).conferencias.length === 1))
  ok('guarda: caso de verdade que cita git ou testes no meio continua caso', ['o comando git log falha sem repositório → mensagem em português', 'rodar git diff --stat no pacote → lista só o arquivo novo', 'os outros testes seguem passando quando a coluna é nula → 200'].every((cs) => { const r = T.lerCasosDoPlano(`Casos: ${cs}; segundo caso qualquer do plano. Passou: verde`); return r.casos.length === 2 && r.casos[0] === cs && !r.conferencias.length }))

  ok('guarda: o que o código faz não é conferência ("os outros campos ficam inalterados", "nenhum outro arquivo é gravado na pasta", "git status limpo depois do comando")', ['os outros campos ficam inalterados', 'nenhum outro arquivo é gravado na pasta', 'git status limpo depois do comando', 'as demais linhas continuam ok'].every((cs) => !T.ehConferenciaDoPlano(cs) && T.lerCasosDoPlano(`Casos: ${cs}; segundo caso qualquer do plano. Passou: verde`).casos[0] === cs))

  // decidir_teste: a conferência não é herdada nem contada; a resposta diz o que cortou, junto do "Herdei".
  const dec2 = { numero: 1, arquivo: 'tests/Feature/OsFiltroPorAtividadeTest.php', caso: 'em 17/10/2026 contadas > 4 e painel = contadas e lista = OS das contadas', situacao: 'novo', redundancia: 'o arquivo atual depende do relógio real e não trava a data' }
  const at2 = atividadeComRepo('conferencia', [fasePendente(1, teste2)])
  writeFileSync(join(at2.repo, 'tests', 'Pest.php'), '<?php\n')
  const r2 = decidir(at2, dec2)
  const g2 = at2.ler().fases[0].testeDecidido
  ok('decidir_teste na fase 2: herda só o caso de 17/11, não a conferência', r2.ok && g2.outros?.length === 1 && g2.outros[0].caso.startsWith('em 17/11/2026') && r2.texto.includes('Herdei 1 caso'), r2.texto)
  ok('...e a resposta diz que não herdou 1 item de conferência (qual)', r2.texto.includes('Não herdei 1 item') && r2.texto.includes('os outros 22 testes seguem passando'), r2.texto)
  const at1 = atividadeComRepo('conferencia-1', [fasePendente(1, teste1)])
  writeFileSync(join(at1.repo, 'tests', 'Pest.php'), '<?php\n')
  const r1 = decidir(at1, { numero: 1, arquivo: 'tests/Feature/RotasFechadasTest.php', caso: 'rotas com where de formato usam exemplo por nome do parâmetro', situacao: 'novo', redundancia: 'o arquivo atual varre as rotas sem token e não trava o exemplo por formato' })
  const g1 = at1.ler().fases[0].testeDecidido
  ok('decidir_teste na fase 1: o último herdado é "a contagem de chamadas segue > 60", sem o git diff', r1.ok && g1.outros.at(-1).caso === 'a contagem de chamadas segue > 60' && !g1.outros.some((o) => /git diff/.test(o.caso)), JSON.stringify(g1?.outros))
  ok('decidir_teste sem conferência no plano não diz "Não herdei"', !decidir(atividadeComRepo('sem-conf', [fasePendente(1, 'Rode `npm test`. Casos: caso um do plano; caso dois do plano. Passou: verde')]), { numero: 1, arquivo: 'src/b.test.ts', caso: 'caso um', situacao: 'novo', redundancia: 'o a.test.ts não cobre o caso um' }).texto.includes('Não herdei'))

  // julgar_fase: os títulos do diff real da fase 1 e os 6 casos decididos (1 do techlead + 5 herdados, a conferência ainda colada no último, como estava gravado).
  const diffDe = (arquivo, titulos) => `diff --git a/${arquivo} b/${arquivo}\n--- a/${arquivo}\n+++ b/${arquivo}\n@@ -1,1 +1,${titulos.length * 3} @@\n${titulos.map((t) => `+it('${t}', function () {\n+    expect(1)->toBe(1);\n+});`).join('\n')}\n`
  const ARQ = 'tests/Feature/RotasFechadasTest.php'
  const titulos1 = ['rotas com where de formato usam exemplo por nome do parâmetro', 'where de formato com exemplo cadastrado monta a uri com o valor', 'exemplo que não casa com o padrão → exceção com o padrão', 'parâmetro sem where continua com o valor 1', 'a contagem de chamadas segue > 60']
  const decididos1 = ['rotas com where de formato usam exemplo por nome do parâmetro', 'GET /api/v1/cep/80010000 sem token → 401', "where('cep','[0-9]{8}') → uri com 80010000", 'exemplo que não casa com o padrão → exceção com o padrão', "parâmetro sem where → '1'", 'a contagem de chamadas segue > 60. git diff --stat mostra só tests/Feature/RotasFechadasTest.php']
  const dec = (casos, arquivo = ARQ) => ({ situacao: 'estendido', arquivo, caso: casos[0], outros: casos.slice(1).map((caso) => ({ arquivo, caso })) })
  const d1 = diffDe(ARQ, titulos1)
  const falta1 = T.casosDecididosForaDoDiff(dec(decididos1), d1)
  ok('fase 1 (dados reais): só "GET /api/v1/cep/80010000 sem token → 401" continua faltando', falta1.length === 1 && falta1[0] === 'GET /api/v1/cep/80010000 sem token → 401', JSON.stringify(falta1))
  const rec1 = T.casosReconhecidosPorParafrase(dec(decididos1), d1)
  ok('...e os dois de paráfrase vêm como reconhecidos, com o título do dev', rec1.length === 2 && rec1.some((r) => r.caso.startsWith("where('cep'") && r.titulo === 'where de formato com exemplo cadastrado monta a uri com o valor') && rec1.some((r) => r.caso.startsWith('parâmetro sem where') && r.titulo === 'parâmetro sem where continua com o valor 1'), JSON.stringify(rec1))
  ok('sem diff do arquivo ou com a comparação exata: nada reconhecido por paráfrase', !T.casosReconhecidosPorParafrase(dec(titulos1), d1).length && !T.casosReconhecidosPorParafrase(dec(decididos1), null).length)

  // Fase 2: o caso "2 contadas" aparece nos títulos reais; a conferência já não chega à decisão.
  const ARQ2 = 'tests/Feature/OsFiltroPorAtividadeTest.php'
  const d2 = diffDe(ARQ2, ['em 17/10/2026 contadas > 4 e painel = contadas e lista = OS das contadas', 'em 17/11/2026 contadas = 4 com as mesmas igualdades'])
  ok('fase 2: os casos decididos sem a conferência não faltam em nada', !T.casosDecididosForaDoDiff(dec(['em 17/10/2026 contadas > 4 e painel = contadas e lista = OS das contadas', 'em 17/11/2026 contadas = 4 com as mesmas igualdades'], ARQ2), d2).length)

  ok('fase 2 como estava gravada (a conferência herdada na decisão): o julgar_fase não a cobra no diff', !T.casosDecididosForaDoDiff(dec(['em 17/10/2026 contadas > 4 e painel = contadas e lista = OS das contadas', 'em 17/11/2026 contadas = 4 com as mesmas igualdades', 'os outros 22 testes seguem passando. git diff --stat mostra só tests/Feature/OsFiltroPorAtividadeTest.php'], ARQ2), d2).length)

  // Guardas contra afrouxar: 5 casos para 4 títulos deixam pelo menos 1 faltando; sem palavra em comum, o caso falta mesmo com título livre.
  const cinco = ['grava o cliente com cpf válido', 'recusa o cliente com cpf inválido', 'avisa o cliente com cpf repetido', 'lista os clientes por nome', 'apaga o cliente sem endereço']
  const quatroTitulos = ['grava o cliente com cpf válido e máscara', 'recusa cliente com cpf inválido na tela', 'avisa cliente com cpf repetido no cadastro', 'lista clientes por nome na busca']
  const dQ = diffDe('tests/ClienteTest.php', quatroTitulos)
  const fQ = T.casosDecididosForaDoDiff(dec(cinco, 'tests/ClienteTest.php'), dQ)
  ok('5 casos e 4 títulos acrescentados: 1 continua faltando (os outros casam, por texto ou paráfrase)', fQ.length === 1 && fQ[0] === 'apaga o cliente sem endereço' && T.casosReconhecidosPorParafrase(dec(cinco, 'tests/ClienteTest.php'), dQ).every((r) => r.caso !== 'apaga o cliente sem endereço'), JSON.stringify(fQ))
  const dLivre = diffDe('tests/ClienteTest.php', ['exporta o relatório mensal em planilha'])
  ok('caso sem nenhuma palavra em comum com o título livre continua faltando', T.casosDecididosForaDoDiff(dec(['bloqueia o login depois de três tentativas'], 'tests/ClienteTest.php'), dLivre).join() === 'bloqueia o login depois de três tentativas')
  ok('uma palavra só em comum não basta', T.casosDecididosForaDoDiff(dec(['bloqueia o login depois de três tentativas'], 'tests/ClienteTest.php'), diffDe('tests/ClienteTest.php', ['mostra o login na tela'])).length === 1)
  // Título que um caso já casou pela comparação exata não serve a outro caso.
  const dUsado = diffDe('tests/ClienteTest.php', ['grava o cliente com cpf válido'])
  ok('título já usado por um caso não serve a outro', T.casosDecididosForaDoDiff(dec(['grava o cliente com cpf válido', 'grava o cliente com cpf válido e máscara no campo'], 'tests/ClienteTest.php'), dUsado).length <= 1 && T.casosReconhecidosPorParafrase(dec(['grava o cliente com cpf válido', 'grava o cliente com cpf válido e máscara no campo'], 'tests/ClienteTest.php'), dUsado).length === 0)
  // A fiação do julgar_fase: o aviso sai na resposta de sucesso, no mesmo caminho do aviso do caso movido.
  const fonteTL = readFileSync('src/main/agentes/ferramentas-techlead.ts', 'utf8')
  ok('julgar_fase: aviso "foi reconhecido no diff como" levado até a resposta de sucesso', /casosReconhecidosPorParafrase\(fase\.testeDecidido, diffDaFase\)/.test(fonteTL) && /foi reconhecido no diff como/.test(fonteTL) && /partes\.push\(`Aviso: \$\{avisoDaParafrase\}\.`\)/.test(fonteTL))
}

const PE = await empacotar('src/main/agentes/prova-executada.ts', 'prova-executada.mjs')
const AT = await empacotar('src/main/agentes/atravessa-o-sistema.ts', 'atravessa.mjs')

console.log('\n(A1) o plano declara os critérios de código sem prova executada')
{
  // Os testes de leitura da atividade real (fase 4 do plano.json da Api por base) e o de uma fase que executa a suíte.
  const LEITURA = "`git check-ignore -v .ddev/nginx_full/ctrle7.conf; git status --short .ddev; grep -n fastcgi_pass .ddev/nginx_full/ctrle7.conf` → check-ignore sem saída, todo fastcgi_pass é `unix:/run/php-fpm.sock`."
  const EXECUTA = "Comando de teste do ambientes.json com `--filter=C7Migrar`, depois a suíte inteira; `pint --test` nos tocados. Casos: (a) c7:migrar teste04 → código 0"
  const criterios = [{ id: 'C11', provaPor: 'codigo' }, { id: 'C12', provaPor: 'codigo' }, { id: 'C13', provaPor: 'tela' }]
  const fase = (nome, atende, teste, extra = {}) => ({ nome, atende, teste, ...extra })
  ok('classificar: git check-ignore + git status + grep só leem', PE.testeSoDeLeitura(LEITURA))
  ok('classificar: o corredor por extenso e o pint executam', !PE.testeSoDeLeitura(EXECUTA) && PE.comandosDoTeste(EXECUTA).execucoes >= 1)
  ok('classificar: leitura + php artisan test na mesma fase não é só leitura', !PE.testeSoDeLeitura("`php artisan test --filter=X` e `grep -n app( src/a.php`"))
  ok('classificar: sem comando reconhecido não é "só leitura" (não recusa o que não entende)', !PE.testeSoDeLeitura('abrir o arquivo feature3.txt e ver o texto da fase 3 (sem comando)') && !PE.testeSoDeLeitura(''))
  ok('classificar: git commit, sed -i e find -exec executam; sed -n e git log leem', PE.comandosDoTeste('`git commit -m x`').execucoes === 1 && PE.comandosDoTeste('`sed -i s/a/b/ x`').execucoes === 1 && PE.comandosDoTeste('`find . -exec rm {} +`').execucoes === 1 && PE.testeSoDeLeitura('`sed -n 1,5p x && git log -1`'))

  const so = PE.problemasDeProvaExecutada([fase('conf', ['C12'], LEITURA)], criterios)
  ok('critério de código atendido só por fase de teste de leitura: recusa citando o critério, a fase e as duas saídas', so.length === 1 && so[0].includes('C12') && so[0].includes('fase 1') && so[0].includes('sem_prova_executada') && so[0].includes('EXECUTE'), so.join('\n'))
  const decl = PE.problemasDeProvaExecutada([fase('conf', ['C12'], LEITURA)], criterios, [{ criterio: 'c12', porque: 'a VPS não tem ddev' }])
  ok('com a declaração em sem_prova_executada (qualquer caixa): aceita', decl.length === 0, decl.join('\n'))
  const desconhecido = PE.problemasDeProvaExecutada([fase('conf', ['C12'], EXECUTA)], criterios, [{ criterio: 'C99', porque: 'não existe esse critério na SPEC' }])
  ok('declaração de critério que a SPEC não tem: recusa', desconhecido.length === 1 && desconhecido[0].includes('C99'), desconhecido.join('\n'))
  const duas = PE.problemasDeProvaExecutada([fase('exec', ['C12'], EXECUTA), fase('conf', ['C12'], LEITURA)], criterios)
  ok('outra fase que EXECUTA e atende o mesmo critério: aceita (a prova existe)', duas.length === 0, duas.join('\n'))
  const antigo = PE.problemasDeProvaExecutada([fase('a', ['C11'], EXECUTA), fase('b', ['C12'], 'abrir o arquivo e ver o texto')], criterios)
  ok('plano antigo (testes executados ou sem comando reconhecido): inalterado', antigo.length === 0, antigo.join('\n'))
  const tela = PE.problemasDeProvaExecutada([fase('t', ['C13'], LEITURA)], criterios)
  ok('critério de tela/API não entra na regra (só provaPor "codigo")', tela.length === 0)
  const amb = PE.problemasDeProvaExecutada([fase('amb', ['C12'], LEITURA, { tipo: 'ambiente' })], criterios)
  ok('fase de ambiente (sem executor) não conta como atendente', amb.length === 0)

  const bloco = PE.blocoDoPlanoComCriteriosSemProva([{ criterio: 'C12', porque: 'a VPS não tem ddev', por: 'arquiteta' }, { criterio: 'C5', porque: 'do techlead', por: 'techlead', fase: 3 }])
  ok('o cartão do plano mostra o bloco com critério e porquê (só o que a Arquiteta declarou) e as três saídas', bloco.includes('Critérios sem prova executada') && bloco.includes('- C12 — a VPS não tem ddev') && !bloco.includes('do techlead') && /fornecer o meio/.test(bloco) && /tirar o critério/.test(bloco) && /aceitar por leitura/.test(bloco), bloco)
  ok('sem declaração o cartão do plano não muda', PE.blocoDoPlanoComCriteriosSemProva(undefined) === '' && PE.blocoDoPlanoComCriteriosSemProva([]) === '')
  const fonte = readFileSync('src/main/agentes/ferramentas-plano.ts', 'utf8').replace(/\r\n/g, '\n') // checkout do Windows chega em CRLF
  ok('a validação e o cartão moram no caminho de sempre (definirFases e aprovarPlano), sem segundo caminho', fonte.includes('problemasDeProvaExecutada(fases, spec.valor.criterios') && fonte.includes('blocoDoPlanoComCriteriosSemProva(a.semProvaExecutada)'))
}

console.log('\n(A2) arquivo de servidor exige validação executada em decidir_teste (sem-teste)')
{
  const base = { numero: 1, arquivo: '.ddev/nginx_full/x.conf', caso: 'o nginx carrega a conf', situacao: 'sem-teste', redundancia: 'nenhum teste da suíte sobe o nginx do ddev' }
  const nova = (nome, extra = {}) => atividadeComRepo(nome, [fasePendente(1, 'git status --short .ddev e grep -n fastcgi_pass .ddev/nginx_full/x.conf', { atende: ['C12'], instrucao: 'Criar o arquivo `.ddev/nginx_full/x.conf` com o fastcgi_pass do socket', ...extra })])
  ok('ehArquivoDeServidor: .ddev, compose, Dockerfile, .conf de nginx e .sh de servidor sim; código e teste não', ['.ddev/nginx_full/x.conf', 'docker-compose.override.yml', 'infra/Dockerfile', 'deploy/nginx/site.conf', 'scripts/deploy-servidor.sh'].every(PE.ehArquivoDeServidor) && !['src/app.ts', 'tests/a.test.ts', 'README.md', 'config/app.php'].some(PE.ehArquivoDeServidor))
  ok('ehComandoQueValidaServidor: nginx -t, docker compose config, sh -n, php -l, docker run … nginx -t sim; grep, cat e cauda de shell não', ['nginx -t', 'nginx -t -c /tmp/x.conf', 'docker compose -f a.yml config -q', 'sh -n deploy.sh', 'bash -n a.sh', 'php -l app/A.php', 'docker run --rm -v .ddev/nginx_full:/etc/nginx/conf.d:ro ddev/ddev-webserver nginx -t'].every(PE.ehComandoQueValidaServidor) && !['grep -n fastcgi_pass x.conf', 'cat x.conf', 'nginx -t; rm -rf /', 'nginx -t && echo ok', 'git status'].some(PE.ehComandoQueValidaServidor))

  const grep = decidir(nova('a2-grep'), { ...base, comando: 'grep -n fastcgi_pass .ddev/nginx_full/x.conf' })
  ok('conf do .ddev + comando grep (só lê): recusa com a orientação (validação que executa, sem_prova_executada)', !grep.ok && grep.texto.includes('arquivo de configuração de servidor') && grep.texto.includes('nginx -t') && grep.texto.includes('sem_prova_executada') && grep.texto.includes('.ddev/nginx_full/x.conf'), grep.texto)
  const semComando = decidir(nova('a2-sem-comando'), base)
  ok('...sem comando nenhum também recusa (nada executa)', !semComando.ok && semComando.texto.includes('não há "comando"'), semComando.texto)
  const nginx = nova('a2-nginx')
  const rNginx = decidir(nginx, { ...base, comando: 'nginx -t -c /tmp/x.conf' })
  ok('com `nginx -t …`: aceita, grava e a lista da atividade continua vazia', rNginx.ok && nginx.ler().fases[0].testeDecidido?.comando === 'nginx -t -c /tmp/x.conf' && !nginx.ler().semProvaExecutada, rNginx.texto)
  const decl = nova('a2-declara')
  const rDecl = decidir(decl, { ...base, comando: 'grep -n fastcgi_pass .ddev/nginx_full/x.conf', sem_prova_executada: 'a VPS não tem ddev nem nginx para subir' })
  const lista = decl.ler().semProvaExecutada ?? []
  ok('com sem_prova_executada: aceita e registra na lista da atividade (critério da fase, porquê, quem declarou, fase)', rDecl.ok && lista.length === 1 && lista[0].criterio === 'C12' && lista[0].porque.includes('não tem ddev') && lista[0].por === 'techlead' && lista[0].fase === 1 && rDecl.texto.includes('sem prova executada'), JSON.stringify([rDecl.texto, lista]))
  const curta = decidir(nova('a2-curta'), { ...base, comando: 'cat .ddev/nginx_full/x.conf', sem_prova_executada: 'não dá' })
  ok('declaração de poucas palavras não vale', !curta.ok, curta.texto)
  const redecide = decidir(decl, { ...base, comando: 'nginx -t' })
  ok('decidir de novo com uma validação que executa tira a declaração da fase da lista', redecide.ok && !decl.ler().semProvaExecutada, JSON.stringify(decl.ler().semProvaExecutada))
  // Em QUALQUER situação: a fase 3 da atividade real nasceu com teste (C7MigrarTest) e instrução com o .conf do ddev.
  const comTeste = (nome) => atividadeComRepo(nome, [fasePendente(1, 'Rode `npm test -- src/a.test.ts`. Passou: verde', { atende: ['C12'], instrucao: 'Migrar o comando e criar o `.ddev/nginx_full/x.conf` com o fastcgi_pass do socket' })])
  const dec = { numero: 1, arquivo: 'src/a.test.ts', caso: 'um caso novo do migrar', situacao: 'estendido', redundancia: 'o caso antigo não cobre o migrar' }
  const semNada = decidir(comTeste('a2-teste-sem'), dec)
  ok('situação com teste + .ddev/x.conf na instrução, sem validação nem declaração: recusa citando validacao_de_servidor e sem_prova_executada', !semNada.ok && semNada.texto.includes('.ddev/nginx_full/x.conf') && semNada.texto.includes('validacao_de_servidor') && semNada.texto.includes('sem_prova_executada'), semNada.texto)
  const comDecl = comTeste('a2-teste-decl')
  const rDecl2 = decidir(comDecl, { ...dec, sem_prova_executada: 'a VPS não tem ddev nem nginx para validar o conf' })
  ok('...com a declaração: aceita e registra na lista (techlead, fase 1, critério C12)', rDecl2.ok && comDecl.ler().semProvaExecutada?.[0]?.por === 'techlead' && comDecl.ler().semProvaExecutada[0].criterio === 'C12', rDecl2.texto)
  const comVal = comTeste('a2-teste-val')
  const rVal = decidir(comVal, { ...dec, validacao_de_servidor: 'docker run --rm -v .ddev/nginx_full:/etc/nginx/conf.d:ro ddev/ddev-webserver nginx -t' })
  const gVal = comVal.ler().fases[0].testeDecidido
  ok('...com validacao_de_servidor que executa: aceita, guarda na decisão, nada na lista, e o dev a recebe no bloco', rVal.ok && gVal.validacaoDeServidor?.includes('nginx -t') && !comVal.ler().semProvaExecutada && T.blocoDoTesteDecididoParaODev(gVal, null, '/x/provas').includes('Validação do arquivo de servidor'), rVal.texto)
  const valLeitura = decidir(comTeste('a2-teste-leitura'), { ...dec, validacao_de_servidor: 'grep -n fastcgi_pass .ddev/nginx_full/x.conf' })
  ok('...validacao_de_servidor que só lê: recusa', !valLeitura.ok && valLeitura.texto.includes('validacao_de_servidor'), valLeitura.texto)
  const semServidorComTeste = decidir(atividadeComRepo('a2-teste-sem-servidor', [fasePendente(1, 'Rode `npm test -- src/a.test.ts`. Passou: verde', { instrucao: 'Ajustar o texto do componente' })]), dec)
  ok('situação com teste sem arquivo de servidor: como hoje', semServidorComTeste.ok, semServidorComTeste.texto)
  const semServidor = atividadeComRepo('a2-sem-servidor', [fasePendente(1, 'cat README.md mostra o texto', { instrucao: 'Escrever o texto no README' })])
  const rSem = decidir(semServidor, { numero: 1, arquivo: 'README.md', caso: 'o texto aparece', situacao: 'sem-teste', redundancia: 'a fase só escreve texto; nenhum teste cobre', comando: 'cat README.md' })
  ok('fase sem arquivo de servidor: como hoje (leitura aceita, nada na lista)', rSem.ok && !semServidor.ler().semProvaExecutada, rSem.texto)
  const arquivoPeloPlano = decidir(atividadeComRepo('a2-pelo-plano', [fasePendente(1, 'cat docs/x.md', { instrucao: 'Ajustar o `docker-compose.override.yml` e o texto' })]), { numero: 1, arquivo: 'docs/x.md', caso: 'o texto', situacao: 'sem-teste', redundancia: 'sem teste automatizado para a fase', comando: 'cat docs/x.md' })
  ok('o arquivo de servidor vem também da instrução da fase (não só do "arquivo" decidido)', !arquivoPeloPlano.ok && arquivoPeloPlano.texto.includes('docker-compose.override.yml'), arquivoPeloPlano.texto)
  const tocados = decidir(atividadeComRepo('a2-tocados', [fasePendente(1, 'cat docs/x.md', { instrucao: 'Ajustar o texto', arquivosTocados: ['.ddev/config.yaml'] })]), { numero: 1, arquivo: 'docs/x.md', caso: 'o texto', situacao: 'sem-teste', redundancia: 'sem teste automatizado para a fase', comando: 'cat docs/x.md' })
  ok('...e do que a tentativa anterior tocou (arquivosTocados)', !tocados.ok && tocados.texto.includes('.ddev/config.yaml'), tocados.texto)
}

console.log('\n(A3) o cartão de merge mostra os critérios sem prova executada')
{
  const lista = [
    { criterio: 'C12', porque: 'a VPS não tem ddev', por: 'arquiteta' },
    { criterio: 'C12', porque: 'sem nginx para validar o conf', por: 'techlead', fase: 4 }
  ]
  const bloco = PE.blocoDosCriteriosSemProvaExecutada(lista)
  ok('o bloco lista critério, porquê e quem declarou (Arquiteta no plano; techlead com a fase)', bloco.includes('**Critérios sem prova executada**') && bloco.includes('- C12 — a VPS não tem ddev _(declarado pela Arquiteta, no plano)_') && bloco.includes('- C12 — sem nginx para validar o conf _(declarado pelo techlead, fase 4)_'), bloco)
  ok('sem itens o bloco some (o cartão fica como era)', PE.blocoDosCriteriosSemProvaExecutada(undefined) === '' && PE.blocoDosCriteriosSemProvaExecutada([]) === '')
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n') // checkout do Windows chega em CRLF
  ok('o cartão de merge de arquiteta.ts chama a função nova (uma linha, junto dos comentários do Jean)', /const blocoComentarios = blocoDosComentariosDoJean\([^\n]*\) \+ blocoDosCriteriosSemProvaExecutada\(/.test(fonte))

  // 17/11 (CLI de tarefas no Laboratório, sem cartão de merge): as duas declarações reais do techlead, agora com o arquivo.
  const porque = 'A validação é a sequência docker build/run/volume que o dev executa; o harness não roda docker.'
  const reais = [
    { criterio: 'C9', porque, por: 'techlead', fase: 3, arquivo: 'Dockerfile' },
    { criterio: '', porque: 'Entra intacto por cherry-pick, já provado na fase 3.', por: 'techlead', fase: 4, arquivo: 'Dockerfile' }
  ]
  const blocoReal = PE.blocoDosCriteriosSemProvaExecutada(reais)
  ok('o mesmo arquivo em duas fases aparece uma vez, com as fases juntas e o critério que sobrou', (blocoReal.match(/Dockerfile/g) ?? []).length === 1 && blocoReal.includes('- C9 · arquivo `Dockerfile` (fases 3 e 4) —'), blocoReal)
  ok('...e a lista de critérios da fase não aparece mais como "critério"', !blocoReal.includes('C1, C2'), blocoReal)
  const soArquivo = PE.blocoDosCriteriosSemProvaExecutada([{ criterio: '', porque: 'a VPS não tem nginx', por: 'techlead', fase: 2, arquivo: 'deploy/nginx/site.conf' }])
  ok('sem critério conhecido o bloco mostra só o arquivo e a fase', soArquivo.includes('- arquivo `deploy/nginx/site.conf` (fase 2) — a VPS não tem nginx _(declarado pelo techlead)_'), soArquivo)
  ok('declaração sem arquivo (a da Arquiteta e as entradas antigas) segue como era', PE.blocoDosCriteriosSemProvaExecutada([{ criterio: 'C5', porque: 'do techlead', por: 'techlead', fase: 3 }]).includes('- C5 — do techlead _(declarado pelo techlead, fase 3)_'))
  ok('arquivos diferentes não se juntam', (PE.blocoDosCriteriosSemProvaExecutada([{ criterio: '', porque: 'a', por: 'techlead', fase: 1, arquivo: 'a.conf' }, { criterio: '', porque: 'b', por: 'techlead', fase: 1, arquivo: 'b.conf' }]).match(/arquivo `/g) ?? []).length === 2)

  const spec = [
    { id: 'C1', texto: 'quando a pessoa roda qualquer comando com --arquivo <caminho>, as tarefas são lidas desse arquivo.' },
    { id: 'C5', texto: 'quando um comando que grava aponta --arquivo para um caminho sem permissão de escrita, a pessoa lê "erro".' },
    { id: 'C9', texto: 'quando a pessoa constrói a imagem pelo Dockerfile da raiz e roda "docker run <imagem> listar", ela vê a lista de tarefas.' }
  ]
  ok('dos 6 critérios da fase 4, só o C9 cita o Dockerfile: é o que fica', JSON.stringify(PE.criteriosQueDependemDoArquivo('Dockerfile', ['C1', 'C2', 'C3', 'C4', 'C5', 'C9'], spec)) === '["C9"]')
  ok('nenhum cita o arquivo e a fase atende vários: vazio (não dá para saber)', PE.criteriosQueDependemDoArquivo('deploy/nginx/site.conf', ['C1', 'C5'], spec).length === 0)
  ok('nenhum cita o arquivo mas a fase atende um só: é esse', JSON.stringify(PE.criteriosQueDependemDoArquivo('deploy/nginx/site.conf', ['c5'], spec)) === '["C5"]')

  // decidir_teste grava o arquivo (e não a lista inteira de critérios da fase).
  const dec6 = atividadeComRepo('a3-seis', [fasePendente(1, 'git status --short .ddev', { atende: ['C1', 'C2', 'C3', 'C4', 'C5', 'C9'], instrucao: 'Trazer o `Dockerfile` por cherry-pick' })])
  const rDec6 = decidir(dec6, { numero: 1, arquivo: 'Dockerfile', caso: 'o Dockerfile entra intacto', situacao: 'sem-teste', redundancia: 'sem suíte de docker; o harness não roda docker', comando: 'ls -l Dockerfile', sem_prova_executada: 'A validação é a sequência docker que o dev executa e cola no relato.' })
  const l6 = dec6.ler().semProvaExecutada ?? []
  ok('decidir_teste com 6 critérios na fase: grava o arquivo e deixa o critério vazio (sem SPEC para saber)', rDec6.ok && l6.length === 1 && l6[0].arquivo === 'Dockerfile' && l6[0].criterio === '' && l6[0].fase === 1, `${rDec6.texto}\n${JSON.stringify(l6)}`)
  const dec1 = atividadeComRepo('a3-um', [fasePendente(1, 'git status --short .ddev', { atende: ['C9'], instrucao: 'Criar o `Dockerfile` do CLI' })])
  decidir(dec1, { numero: 1, arquivo: 'Dockerfile', caso: 'a imagem sobe', situacao: 'sem-teste', redundancia: 'sem suíte de docker; o harness não roda docker', comando: 'ls -l Dockerfile', sem_prova_executada: 'A validação é a sequência docker que o dev executa e cola no relato.' })
  ok('...com um critério só na fase: é ele, mais o arquivo', dec1.ler().semProvaExecutada?.[0]?.criterio === 'C9' && dec1.ler().semProvaExecutada[0].arquivo === 'Dockerfile', JSON.stringify(dec1.ler().semProvaExecutada))
  ok('o aviso e o cartão de conclusão sem merge chamam a mesma função (arquiteta.ts)', /blocoSemProva \+\s*\n\s*\(blocoPendencias/.test(fonte) && fonte.includes("'sem merge',\n      blocoDosCriteriosSemProvaExecutada("))
}

console.log('\n(17/11) critério de documentação sem fase: só com quem escreva o documento no fechamento')
{
  // O C10 real da atividade do CLI de tarefas (Laboratório: projeto de uma pasta, sem cartão de merge).
  const c10 = { id: 'C10', texto: 'quando a pessoa abre o README, encontra como usar --arquivo, como instalar e remover o atalho, e como construir e rodar o contêiner com o volume, com um exemplo de cada.' }
  const cDocs = { id: 'C11', texto: 'a base da verdade registra o formato do arquivo em docs/produto/tarefas.md' }
  const semPasso = { roda: false, motivo: 'o projeto não tem cartão de merge, e o passo da base da verdade só roda antes dele' }
  const comPasso = { roda: true, motivo: '' }
  const fasesSem = [{ nome: 'a', atende: ['C1'], teste: 'node testar.mjs' }]
  const fasesCom = [{ nome: 'a', atende: ['C1'], teste: 'node testar.mjs' }, { nome: 'README e comando', atende: ['C10'], teste: 'node testar.mjs' }]
  const P = (fases, criterios, passo) => PE.problemasDeDocumentacaoSemFase(fases, criterios, criterios.map((c) => c.id), passo)

  const lab = P(fasesSem, [c10], semPasso)
  ok('README sem fase, projeto sem o passo: recusa citando o critério, o README.md e a orientação', lab.length === 1 && lab[0].includes('o C10 pede documentação em `README.md`, que nenhum passo do fechamento escreve neste projeto') && lab[0].includes('ponha o documento numa fase'), lab.join('\n'))
  ok('...a orientação não promete fase só de documentação (o fluxo a recusa, decisão 9)', lab[0].includes('fase só de documentação é recusada'), lab[0])
  ok('com fase que atende o C10: aceita', P(fasesCom, [c10], semPasso).length === 0)
  ok('docs/… num projeto que roda o passo: dispensa como hoje', P(fasesSem, [cDocs], comPasso).length === 0)
  ok('README.md num projeto que roda o passo (docs/README.md): o passo o escreve, dispensa', P(fasesSem, [c10], comPasso).length === 0)
  const docsSemPasso = P(fasesSem, [cDocs], semPasso)
  ok('docs/… sem o passo: recusa com o motivo', docsSemPasso.length === 1 && docsSemPasso[0].includes('`docs/produto/tarefas.md`') && docsSemPasso[0].includes('não tem cartão de merge'), docsSemPasso.join('\n'))
  const claude = P(fasesSem, [{ id: 'C12', texto: 'o CLAUDE.md do repositório diz como rodar o testar.mjs' }], comPasso)
  ok('CLAUDE.md, mesmo com o passo rodando: recusa (é da base de conhecimento, do documentador de fundo)', claude.length === 1 && claude[0].includes('`CLAUDE.md`') && claude[0].includes('não escreve'), claude.join('\n'))
  const sem = P(fasesSem, [{ id: 'C13', texto: 'a atividade documenta o que mudou para quem usa' }], comPasso)
  ok('sem como saber qual documento: trata como "precisa de fase"', sem.length === 1 && sem[0].includes('não diz em qual documento'), sem.join('\n'))
  ok('critério que não é de documentação não entra', PE.problemasDeDocumentacaoSemFase(fasesSem, [c10], [], semPasso).length === 0)
  const so = PE.documentosDoCriterio('encontra o formato em docs/produto/x.md e no README.md')
  ok('documentosDoCriterio lê os caminhos citados (docs/… e README.md) e vê que o passo os escreve', so.citados.includes('docs/produto/x.md') && so.citados.includes('README.md') && so.escreve === true, JSON.stringify(so))
  const fonte = readFileSync('src/main/agentes/ferramentas-plano.ts', 'utf8').replace(/\r\n/g, '\n') // checkout do Windows chega em CRLF
  ok('definir_fases (e o ajustar_plano, que o chama) consulta o passo da base da verdade pelo gancho', fonte.includes('problemasDeDocumentacaoSemFase(fases, spec.valor.criterios, criteriosDeDocumentacao(spec.valor), g.passoDaVerdadeNoFechamento())'))
}

console.log('\n(D1) o plano prevê os testes antigos quando a mudança atravessa o sistema')
{
  const f = (nome, extra = {}) => ({ nome, instrucao: `Faça o trabalho da fase ${nome} nos arquivos do módulo`, depende: [], ...extra })
  const contagem = { quantos: 123, comando: "grep -rlE 'getJson|postJson' tests | wc -l" }
  const semMigracao = AT.problemasDeAtravessa([f('middleware global', { atravessa: true }), f('rota nova', { depende: [1], atravessa: false })], contagem)
  ok('fase atravessa: true sem fase de migração: recusa explicando a fase própria logo depois e o helper', semMigracao.length === 1 && semMigracao[0].includes('fase PRÓPRIA') && semMigracao[0].includes('migra_testes_antigos') && semMigracao[0].includes('123'), semMigracao.join('\n'))
  const semContagem = AT.problemasDeAtravessa([f('middleware global', { atravessa: true })], undefined)
  ok('...sem testes_antigos (número e comando de contagem): recusa pedindo', semContagem.length === 1 && semContagem[0].includes('testes_antigos') && semContagem[0].includes('comando'), semContagem.join('\n'))
  const ok1 = AT.problemasDeAtravessa([f('middleware global', { atravessa: true }), f('migrar testes antigos', { depende: [1], migra_testes_antigos: true }), f('rota nova', { depende: [1, 2], atravessa: false })], contagem)
  ok('com a fase de migração logo depois (e quem depende espera por ela): aceita', ok1.length === 0, ok1.join('\n'))
  const esperaErrada = AT.problemasDeAtravessa([f('middleware global', { atravessa: true }), f('migrar testes antigos', { depende: [1], migra_testes_antigos: true }), f('rota nova', { depende: [1], atravessa: false })], contagem)
  ok('fase que depende da que atravessa mas não espera a migração: recusa citando as duas', esperaErrada.length === 1 && esperaErrada[0].includes('fase 3') && esperaErrada[0].includes('fase 2'), esperaErrada.join('\n'))
  const transitiva = AT.problemasDeAtravessa([f('middleware global', { atravessa: true }), f('migrar testes antigos', { depende: [1], migra_testes_antigos: true }), f('intermediaria', { depende: [2], atravessa: false }), f('rota nova', { depende: [1, 3], atravessa: false })], contagem)
  ok('...esperar a migração por outra fase (dependência transitiva) vale', transitiva.length === 0, transitiva.join('\n'))
  const longe = AT.problemasDeAtravessa([f('middleware global', { atravessa: true }), f('outra coisa', { depende: [1], atravessa: false }), f('migrar testes antigos', { depende: [1], migra_testes_antigos: true })], contagem)
  ok('a migração precisa ser a fase LOGO depois (não duas adiante)', longe.length >= 1 && longe[0].includes('logo depois'), longe.join('\n'))
  const zero = AT.problemasDeAtravessa([f('bootstrap', { atravessa: true })], { quantos: 0, comando: 'grep -rl getJson tests | wc -l' })
  ok('contagem zero (nenhum teste antigo passa pela entrada): não exige a fase de migração', zero.length === 0, zero.join('\n'))

  const palavra = AT.problemasDeAtravessa([f('guarda', { instrucao: 'Registrar o middleware EnderecoBase em bootstrap/app.php para todas as rotas' })], undefined)
  ok('instrução que fala em middleware sem declarar atravessa: pede a declaração explícita (true ou false)', palavra.length === 1 && palavra[0].includes('"middleware"') && palavra[0].includes('atravessa: true') && palavra[0].includes('atravessa: false'), palavra.join('\n'))
  for (const frase of ['Trocar o prefixo da rota /api', 'Valer para toda rota da Api', 'Mexer em todas as rotas autenticadas', 'Editar bootstrap/app.php']) {
    ok(`"${frase}" sem declarar também pede a declaração`, AT.problemasDeAtravessa([f('x', { instrucao: frase })], undefined).length === 1)
  }
  for (const frase of ['Validar o prefixo de telefone do cliente', 'Usar o prefixo da tabela os3_']) {
    ok(`"${frase}" não é entrada global: não pede a declaração`, AT.problemasDeAtravessa([f('x', { instrucao: frase })], undefined).length === 0)
  }
  ok('prefixo de endereço/URL e "route prefix" pedem a declaração', ['Trocar o prefixo do endereço da Api', 'Mudar o prefixo da URL', 'Add a route prefix to the group'].every((frase) => AT.problemasDeAtravessa([f('x', { instrucao: frase })], undefined).length === 1))
  // 20/11: a palavra SOLTA "middleware" deixou de recusar (barrou fase de cache e de teste) e passa a AVISAR; o que diz global/grupo/todas as rotas segue recusado.
  for (const frase of ['Adicionar o middleware de cache na rota /produtos', 'Escrever o teste do middleware CorrelacaoId com uma requisição fake', 'Criar o middleware EnderecoBase']) {
    const fases = [f('x', { instrucao: frase })]
    ok(`"${frase}": não recusa mais, só avisa`, AT.problemasDeAtravessa(fases, undefined).length === 0 && AT.avisosDeAtravessa(fases).length === 1 && AT.avisosDeAtravessa(fases)[0].includes('atravessa: true') && AT.avisosDeAtravessa(fases)[0].includes('todas as rotas'))
  }
  for (const frase of ['Registrar um middleware global de autenticação', 'Criar o middleware de grupo da Api', 'Adicionar o middleware para todas as rotas autenticadas', 'Pôr o middleware na frente de tudo', 'Criar o middleware em todas as rotas da Api', 'Um middleware do grupo web']) {
    ok(`"${frase}" segue recusado sem declarar`, AT.problemasDeAtravessa([f('x', { instrucao: frase })], undefined).length === 1 && AT.avisosDeAtravessa([f('x', { instrucao: frase })]).length === 0)
  }
  ok('middleware solto com atravessa declarado não avisa; sem a palavra não avisa', AT.avisosDeAtravessa([f('x', { instrucao: 'Criar o middleware X', atravessa: false }), f('y', { instrucao: 'Criar o arquivo feature1.txt' })]).length === 0)
  ok('com atravessa: false declarado, a palavra não recusa', AT.problemasDeAtravessa([f('guarda', { instrucao: 'Ajustar o middleware só da rota /sobre', atravessa: false })], undefined).length === 0)
  ok('fase de ambiente, documentação e medição não pedem a declaração', AT.problemasDeAtravessa([f('a', { instrucao: 'Conferir o middleware no servidor', tipo: 'ambiente' }), f('b', { instrucao: 'Documentar o middleware', documentacao: true }), f('c', { instrucao: 'Medir o middleware', medicao: true })], undefined).length === 0)
  ok('plano antigo, sem as palavras e sem os campos: inalterado', AT.problemasDeAtravessa([f('Criar o arquivo feature1.txt'), f('Criar feature2.txt', { depende: [1] })], undefined).length === 0)

  const cartao = AT.blocoDosTestesAntigos(contagem, [{ numero: 1 }, { numero: 2, migraTestesAntigos: true }])
  ok('o cartão do plano mostra "Testes antigos afetados: ~N (fase X migra)" com o comando de contagem', cartao.includes('**Testes antigos afetados:** ~123 (fase 2 migra') && cartao.includes('wc -l'), cartao)
  ok('sem a contagem no plano o cartão não muda', AT.blocoDosTestesAntigos(undefined, []) === '')
  const fonte = readFileSync('src/main/agentes/ferramentas-plano.ts', 'utf8').replace(/\r\n/g, '\n') // checkout do Windows chega em CRLF
  ok('definirFases chama a validação junto das outras recusas do plano e aprovarPlano põe a linha no cartão', fonte.includes('...problemasDeAtravessa(fases, testes_antigos)') && fonte.includes('blocoDosTestesAntigos(a.testesAntigos, a.fases)'))
  ok('as fases e a contagem vão para a atividade (atividades.ts)', readFileSync('src/main/atividades.ts', 'utf8').includes('...(typeof f.atravessa === \'boolean\' ? { atravessa: f.atravessa } : {})'))
}

console.log('\n(D2) dev em Sonnet só na fase grande — desligado por padrão, liga por projeto')
{
  const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
  const HAIKU = 'claude-haiku-5-5'
  const SONNET = 'claude-sonnet-5-5'
  const OPUS = 'claude-opus-5-5'
  const ligada = { devGrandeEmSonnet: true }
  const criterios = (n) => Array.from({ length: n }, (_, i) => `C${i + 1}`)
  const pequena = { instrucao: 'Criar o arquivo feature1.txt', atende: ['C1', 'C2'] }

  const desligadoGrande = A.modeloSugeridoParaFase({ instrucao: 'x', atravessa: true, atende: criterios(8) }, 1)
  ok('desligado (sem a regra): tudo como hoje — Haiku 5.5, sem esforço próprio, mesmo na fase que atravessa e na de 8 critérios', desligadoGrande.modelo === HAIKU && desligadoGrande.esforco === undefined && desligadoGrande.motivo.includes('padrão do dev'), JSON.stringify(desligadoGrande))
  const desligadoExplicito = A.modeloSugeridoParaFase({ instrucao: 'x', atravessa: true }, 1, { devGrandeEmSonnet: false })
  ok('...e com a regra explicitamente desligada também', desligadoExplicito.modelo === HAIKU && desligadoExplicito.esforco === undefined)
  const atravessa = A.modeloSugeridoParaFase({ instrucao: 'x', atravessa: true, atende: ['C1'] }, 1, ligada)
  ok('ligado + atravessa: Sonnet 5.5 com esforço médio e o motivo diz "fase que atravessa o sistema"', atravessa.modelo === SONNET && atravessa.esforco === 'medium' && atravessa.motivo.includes('fase que atravessa o sistema'), JSON.stringify(atravessa))
  const cinco = A.modeloSugeridoParaFase({ instrucao: 'x', atende: criterios(5) }, 1, ligada)
  ok('ligado + 5 critérios: Sonnet com esforço médio; o motivo diz "atende 5 critérios"', cinco.modelo === SONNET && cinco.esforco === 'medium' && cinco.motivo.includes('atende 5 critérios'), JSON.stringify(cinco))
  const seis = A.modeloSugeridoParaFase({ instrucao: 'x', atende: criterios(6) }, 1, ligada)
  ok('ligado + 6 critérios: o motivo diz "atende 6 critérios"', seis.modelo === SONNET && seis.motivo.includes('atende 6 critérios'), JSON.stringify(seis))
  const quatro = A.modeloSugeridoParaFase({ instrucao: 'x', atende: criterios(4) }, 1, ligada)
  ok('ligado + 4 critérios: continua Haiku 5.5 com esforço baixo (o de sempre)', quatro.modelo === HAIKU && quatro.esforco === undefined, JSON.stringify(quatro))
  const peq = A.modeloSugeridoParaFase(pequena, 1, ligada)
  ok('ligado + fase pequena: Haiku 5.5, sem esforço próprio', peq.modelo === HAIKU && peq.esforco === undefined && peq.motivo.includes('padrão do dev'), JSON.stringify(peq))
  const repetido = A.modeloSugeridoParaFase({ instrucao: 'x', atende: ['C1', 'c1', 'C1', 'C2', 'C3', 'C4'] }, 1, ligada)
  ok('critério repetido em atende conta uma vez (4 distintos: não é grande)', repetido.modelo === HAIKU)
  const vermelha = A.modeloSugeridoParaFase({ instrucao: 'x', atravessa: true }, 2, ligada)
  ok('2ª tentativa (teste vermelho) a partir de Sonnet: sobe um degrau, para Opus, como a régua manda', vermelha.modelo === OPUS && vermelha.motivo.includes('2ª tentativa, subiu um degrau para claude-opus-5-5'), JSON.stringify(vermelha))
  const vermelhaPequena = A.modeloSugeridoParaFase(pequena, 2, ligada)
  ok('2ª tentativa de fase pequena: Haiku sobe para Sonnet, como hoje', vermelhaPequena.modelo === SONNET && vermelhaPequena.esforco === undefined, JSON.stringify(vermelhaPequena))

  const desceu = A.resolverModeloDaFase('x', 1, HAIKU, { atravessa: true }, ligada)
  ok('resolverModeloDaFase: a Arquiteta/techlead não DESCE da sugestão (pede Haiku numa fase grande: ignorado, com aviso)', desceu.modelo === SONNET && desceu.esforco === 'medium' && desceu.aviso.includes('descer do sugerido não é permitido'), JSON.stringify(desceu))
  const subiu = A.resolverModeloDaFase('x', 1, OPUS, { atravessa: true }, ligada)
  ok('...pode SUBIR: pede Opus e recebe Opus', subiu.modelo === OPUS && subiu.motivo.includes('acima do sugerido'), JSON.stringify(subiu))
  const antiga = A.resolverModeloDaFase('Criar o arquivo', 1, undefined)
  ok('chamada antiga (3 argumentos): como hoje, Haiku 5.5', antiga.modelo === HAIKU && antiga.esforco === undefined && antiga.aviso === '', JSON.stringify(antiga))

  ok('lerProjetosDoDevGrande: a lista de apelidos da variável, sem caixa nem espaço; sem a variável, ninguém', AT.lerProjetosDoDevGrande({ MIKOSHI_DEV_GRANDE_EM_SONNET: ' Lab, rein ,' }).has('lab') && AT.lerProjetosDoDevGrande({ MIKOSHI_DEV_GRANDE_EM_SONNET: ' Lab, rein ,' }).has('rein') && AT.lerProjetosDoDevGrande({}).size === 0)
  ok('devGrandeEmSonnetLigado: só o projeto da lista liga (o outro segue em Haiku)', AT.devGrandeEmSonnetLigado('LAB', { MIKOSHI_DEV_GRANDE_EM_SONNET: 'lab' }) === true && AT.devGrandeEmSonnetLigado('rein', { MIKOSHI_DEV_GRANDE_EM_SONNET: 'lab' }) === false && AT.devGrandeEmSonnetLigado('lab', {}) === false)
  // A chave na ficha do projeto (docs/.IA/environment/ambientes.json), com ficha de mentira.
  const fichaEm = (conteudo) => {
    const pasta = mkdtempSync(join(dir, 'ficha-'))
    mkdirSync(join(pasta, 'docs', '.IA', 'environment'), { recursive: true })
    if (conteudo !== null) writeFileSync(join(pasta, 'docs', '.IA', 'environment', 'ambientes.json'), conteudo)
    return pasta
  }
  const amb = (extra) => JSON.stringify({ homologacao: { host: 'h', ...extra } })
  ok('ficha com devGrandeEmSonnet: true num ambiente: liga, mesmo sem a variável', AT.devGrandeEmSonnetLigado('qualquer', {}, fichaEm(amb({ devGrandeEmSonnet: true }))) === true)
  ok('ficha sem a chave, com false ou com a chave que não é booleano: desligado', [amb({}), amb({ devGrandeEmSonnet: false }), amb({ devGrandeEmSonnet: 'true' })].every((c) => AT.devGrandeEmSonnetLigado('qualquer', {}, fichaEm(c)) === false))
  ok('ficha ausente ou ilegível: desligado (nunca erro)', AT.devGrandeEmSonnetLigado('qualquer', {}, fichaEm(null)) === false && AT.devGrandeEmSonnetLigado('qualquer', {}, fichaEm('{ não é json')) === false && AT.devGrandeEmSonnetLigado('qualquer', {}, fichaEm('[1]')) === false && AT.devGrandeEmSonnetLigado('qualquer', {}, join(dir, 'pasta-que-nao-existe')) === false)
  ok('a variável também liga, ficha desligada: liga se uma OU outra', AT.devGrandeEmSonnetLigado('lab', { MIKOSHI_DEV_GRANDE_EM_SONNET: 'lab' }, fichaEm(amb({}))) === true)
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n') // checkout do Windows chega em CRLF
  ok('o esforço médio da fase grande chega à ponte: rodarExecutor usa extra.esforcoDoDev antes do esforço de sempre (esforcoDoDev do TETOS)', /esforco: extra\.esforcoDoDev \?\? TETOS_DOS_AGENTES\.esforcoDoDev/.test(fonte))
  ok('as duas chamadas (fase em série e fases em paralelo) passam a fase e a regra do projeto', (fonte.match(/resolverModeloDaFase\([^\n]*devGrandeEmSonnetLigado\(opts\.projeto\.apelido, undefined, opts\.projeto\.pasta\)/g) ?? []).length === 2)
}

console.log('\n(ajustar_plano) aceita os campos novos do plano')
{
  const rascunho = { fases: [{ nome: 'a', instrucao: 'Registrar o middleware global', teste: 'npm test passa', depende: [] }, { nome: 'b', instrucao: 'Migrar os testes antigos', teste: 'npm test passa', depende: [1] }], teste_final: 'x'.repeat(12), criterios_aceite: 'y'.repeat(12) }
  const r = T.aplicarAjustesAoRascunho(rascunho, {
    ajustes: [{ numero: 1, atravessa: true }, { numero: 2, migra_testes_antigos: true }],
    testes_antigos: { quantos: 12, comando: 'grep -rl getJson tests | wc -l' },
    sem_prova_executada: [{ criterio: 'C1', porque: 'depende de ferramenta que não existe aqui' }]
  })
  ok('os ajustes de fase levam atravessa e migra_testes_antigos, e o plano leva testes_antigos e sem_prova_executada', r.ok && r.args.fases[0].atravessa === true && r.args.fases[1].migra_testes_antigos === true && r.args.testes_antigos.quantos === 12 && r.args.sem_prova_executada[0].criterio === 'C1', JSON.stringify(r))
  const so = T.aplicarAjustesAoRascunho(rascunho, { testes_antigos: { quantos: 0, comando: 'grep -rl x tests | wc -l' } })
  ok('só testes_antigos já conta como ajuste (não cai em "nenhum ajuste")', so.ok === true, JSON.stringify(so))
  const limpa = T.aplicarAjustesAoRascunho({ ...rascunho, fases: [{ ...rascunho.fases[0], atravessa: true }, rascunho.fases[1]] }, { ajustes: [{ numero: 1, atravessa: null }] })
  ok('null apaga o campo da fase', limpa.ok && !('atravessa' in limpa.args.fases[0]))
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n') // checkout do Windows chega em CRLF
  ok('o esquema do ajustar_plano aceita os campos e reusa os do definir_fases (mesmas validações, que rodam no definirFasesCore)', fonte.includes('atravessa: z.boolean().nullable().optional()') && fonte.includes('migra_testes_antigos: z.boolean().nullable().optional()') && fonte.includes('testes_antigos: esquemaDefinirFases(camposDosGates).testes_antigos') && fonte.includes('sem_prova_executada: esquemaDefinirFases(camposDosGates).sem_prova_executada'))
}

// 28/11: o ambiente de teste do PROJETO fora do ar, dito no cartão do plano (onde o dono decide) e não só depois do ok.
console.log('\n(28/11) cartão do plano: aviso do ambiente de teste do projeto fora do ar')
{
  const PL = await empacotar('src/main/agentes/ferramentas-plano.ts', 'ferramentas-plano.mjs')
  const fixa = { desde: '2026-11-25T10:00:00Z', em: '2026-11-27T09:00:00Z', causa: 'ferramenta-ausente', ferramenta: 'composer', repetirNaoAdianta: true, motivo: 'x', atividade: 'lab-a', atividades: ['lab-a'], vezes: 3 }
  const b = PL.blocoDoAmbienteForaNoCartao(fixa, ['C2', 'C4'], true)
  ok('com registro, critério de tela/API e QA exigida: o bloco diz desde quando, a causa, o conserto, os ids e o que o ok faz', b.includes('não sobe desde 2026-11-25 10:00Z') && b.includes('`composer`') && b.includes('instalar `composer`') && b.includes('C2, C4') && b.includes('tenta subir o ambiente uma vez') && b.includes('provar pelo código') && !b.includes('passageira'), b)
  const p = PL.blocoDoAmbienteForaNoCartao({ ...fixa, causa: 'rede', ferramenta: undefined, repetirNaoAdianta: false, vezes: 1 }, ['C1'], true)
  ok('causa passageira: diz que costuma passar e fala no singular', p.includes('costuma ser passageira') && p.includes('1 tentativa falha') && p.includes('rede'), p)
  ok('a frase dos critérios concorda: dois ficam, um fica', b.includes('C2, C4 (critérios de tela ou de API) ficam sem prova executada') && p.includes('C1 (critério de tela ou de API) fica sem prova executada'), `${b}\n${p}`)
  ok('sem registro: vazio (o cartão fica idêntico ao de antes)', PL.blocoDoAmbienteForaNoCartao(null, ['C1'], true) === '' && PL.blocoDoAmbienteForaNoCartao(undefined, ['C1'], true) === '')
  ok('plano sem critério de tela nem API: sem bloco', PL.blocoDoAmbienteForaNoCartao(fixa, [], true) === '')
  ok('QA não exigida: sem bloco', PL.blocoDoAmbienteForaNoCartao(fixa, ['C1'], false) === '')
  const fonte = readFileSync('src/main/agentes/ferramentas-plano.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('o aprovar_plano usa o gancho opcional (ausente não quebra) e põe o bloco no texto do cartão, depois do aviso de publicação', fonte.includes('g.ambienteDoProjetoFora?.() ?? null') && fonte.includes('${avisoDePublicacao}${avisoDoAmbienteFora}${avisoDoEnsaio}'))
  const arq = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('o arquiteta.ts preenche o gancho com o home e o apelido do projeto', arq.includes('ambienteDoProjetoFora: () => ambienteDoProjetoFora(opts.home, opts.projeto.apelido)'))
}

console.log(falhas ? `\n${falhas} falha(s) de ${total}` : `\ntudo certo (${total} casos)`)
process.exit(falhas ? 1 : 0)
