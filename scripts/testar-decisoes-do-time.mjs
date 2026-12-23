#!/usr/bin/env node
/**
 * TESTE SECO do REGISTRO DE DECISÕES DO TIME (`ponte/decisoes-do-time.mjs`, 21/12). Sem rede e sem SDK: o modelo é um dublê que lê o pedido
 * e responde o que o teste combinou.
 *
 * O que prova: o parser do retrato (imagem, sem comentários, com erro, com aviso de corte); a chave estável; a classificação que grava uma
 * entrada por comentário e não repete na segunda vez; a citação que não é subtrecho (descarta, tenta de novo, vira `nao-classificado`);
 * `respondeA`; `proposta` quando o autor não responde pelo assunto; o lote de mais de 20; o teto de tempo; `marcar` e a visão atual;
 * `pendentes`; `relatorio`; a trava com dois processos gravando; a CLI com `--card` e `--todos` e o teto de custo; a linha corrompida.
 *
 * Rode com `npm run test:decisoes-do-time`.
 */
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as D from '../ponte/decisoes-do-time.mjs'

const MODULO = fileURLToPath(new URL('../ponte/decisoes-do-time.mjs', import.meta.url))
const raiz = mkdtempSync(join(tmpdir(), 'decisoes-do-time-'))
let falhas = 0
function ok(condicao, descricao, detalhe = '') {
  if (condicao) console.log(`  OK   - ${descricao}`)
  else {
    falhas++
    console.log(`  FALHOU - ${descricao}${detalhe ? `\n         ${String(detalhe).replace(/\n/g, '\n         ')}` : ''}`)
  }
}
const j = (v) => JSON.stringify(v)
let contador = 0
/** Um projeto novo por bloco: o registro de um não contamina o outro. */
function novoHome() {
  const home = join(raiz, `h${++contador}`)
  mkdirSync(join(home, 'tasks', 'rein', 'referencia-do-azure'), { recursive: true })
  return home
}
const agora = () => new Date('2026-12-21T12:00:00Z')
const registro = (home) => join(home, 'tasks', 'rein', 'decisoes-do-time.jsonl')
const linhasDoRegistro = (home) => readFileSync(registro(home), 'utf8').split('\n').filter(Boolean)

const RETRATO = `# 22460 — Nota de cliente inativo

Retrato do card no Azure DevOps, lido em 2026-11-23T10:00:00Z. A plataforma só lê o Azure.

- Estado: Active
- Tipo: Task
- Responsável: Maria Souza
- Leitura: completa

## Descrição

Hoje o cliente inativo recebe a nota.
Queremos mudar isso.

## Comentários (4, o mais recente primeiro)

### Maria Souza · 2026-11-22T15:00:00Z
Ponto 1 confirmado.

### João  Dias · 2026-11-21T12:00:00Z
Segue o print do erro [imagem: /home/x/tasks/rein/referencia-do-azure/anexos/22460/1-erro.png]
e outro [imagem não lida: vídeo (formato não suportado)]

### Ana Lima · 2026-11-20T10:00:00Z
Decisões para a task:
1. Cliente inativo não recebe nota.
2. O relatório de inativos fica para depois.

## Passo a passo
Texto com um título de nível 2 dentro do comentário.

### Ana Lima · 2026-11-19T09:00:00Z
Bom dia, vou olhar hoje.

## Imagens e anexos (1)

- /home/x/tasks/rein/referencia-do-azure/anexos/22460/1-erro.png — de: comentário de João — 10 KB — lido
`

// O dublê do modelo. `script(c)` recebe `{ chave, autor, em, texto }` de cada comentário NOVO do pedido e devolve a classificação (ou
// undefined para não responder por ele). Guarda os pedidos para o teste conferir.
function modeloDeMentira(script, { custoUsd = 0.01 } = {}) {
  const chamadas = []
  const fn = async ({ prompt, signal }) => {
    chamadas.push({ prompt, signal })
    const novos = [...prompt.matchAll(/\[\d+\] NOVO \(classifique\)\nchave: (.*)\nautor: (.*)\nem: (.*)\n<<<\n([\s\S]*?)\n>>>/g)].map((m) => ({ chave: m[1], autor: m[2], em: m[3], texto: m[4] }))
    const resposta = novos.flatMap((c) => script(c, chamadas.length)).filter(Boolean)
    return { texto: JSON.stringify(resposta), custoUsd }
  }
  fn.chamadas = chamadas
  return fn
}
const boa = (c, extra = {}) => ({ chave: c.chave, tipo: 'conversa', peso: 'nenhum', resumo: 'Conversa.', citacao: c.texto.slice(0, 10), respondeA: null, ...extra })

console.log('\n[1] o parser do retrato')
{
  const r = D.comentariosDoRetrato(RETRATO)
  ok(r.card === '22460' && r.titulo === 'Nota de cliente inativo', 'o card e o título', j(r))
  ok(r.descricao.startsWith('Hoje o cliente inativo') && r.descricao.includes('Queremos mudar isso.') && !r.descricao.includes('Comentários'), 'a descrição para no começo dos comentários', r.descricao)
  ok(r.comentarios.length === 4 && j(r.comentarios.map((c) => c.autor)) === j(['Maria Souza', 'João  Dias', 'Ana Lima', 'Ana Lima']), 'quatro comentários na ordem do arquivo (o mais novo primeiro)', j(r.comentarios.map((c) => c.autor)))
  ok(r.comentarios[1].temImagem === true && r.comentarios[0].temImagem === false && r.comentarios[1].texto.includes('[imagem não lida:'), 'imagem lida e não lida marcam `temImagem`')
  ok(r.comentarios[2].texto.includes('## Passo a passo') && r.comentarios[2].texto.includes('2. O relatório'), 'um "## título" dentro do comentário não encerra a seção', r.comentarios[2].texto)
  ok(!r.comentarios[3].texto.includes('Imagens e anexos') && r.comentarios[3].texto === 'Bom dia, vou olhar hoje.', 'o último comentário termina na seção de anexos')

  const sem = D.comentariosDoRetrato('# 22300 — Sem nada\n\n## Descrição\n\n(sem descrição)\n\n## Comentários (0, o mais recente primeiro)\n\n(nenhum)\n\n## Imagens e anexos (0)\n\n(nenhum)\n')
  ok(sem.comentarios.length === 0 && sem.descricao === '' && sem.card === '22300', 'retrato sem comentários e sem descrição', j(sem))
  const erro = D.comentariosDoRetrato('# 22301 — Falhou\n\n## Descrição\n\nTexto\n\n## Comentários\n\n(não consegui ler os comentários: boom)\n\n## Imagens e anexos (0)\n')
  ok(erro.comentarios.length === 0 && erro.descricao === 'Texto', 'retrato com "(não consegui ler os comentários: ...)"', j(erro))
  const corte = D.comentariosDoRetrato('# 22302 — Longo\n\n## Descrição\n\nx\n\n## Comentários (1, o mais recente primeiro)\n\n(o card tem mais comentários que o teto de 2000: aqui estão os 1 mais recentes; os mais antigos NÃO foram lidos)\n\n### Ana · 2026-11-20T10:00:00Z\nUm\n\n## Imagens e anexos (0)\n')
  ok(corte.comentarios.length === 1 && corte.comentarios[0].texto === 'Um', 'o aviso de corte não vira comentário', j(corte))
  const lixo = D.comentariosDoRetrato('')
  ok(lixo.comentarios.length === 0 && lixo.card === null, 'texto vazio não lança')
  ok(D.comentariosDoRetrato(null).comentarios.length === 0, 'null não lança')
}

console.log('\n[2] a chave estável e a origem')
{
  ok(D.chaveDoComentario('22460', 'Ana  Lima', '2026-11-20T10:00:00Z') === '22460|2026-11-20T10:00:00Z|ana lima', 'card, data e autor sem espaços duplos e em minúsculas')
  ok(D.chaveDoComentario('1', 'A', 'x') === D.chaveDoComentario('1', ' a ', 'x'), 'a mesma pessoa com espaço a mais dá a mesma chave')
  const o = D.origemDaDecisao({ autor: 'Ana Lima', card: '22460', em: '2026-11-20T01:30:00Z' })
  ok(o === '(decisão de Ana Lima, card 22460, 19/11/2026)', 'a data é no fuso de Brasília (01:30Z ainda é o dia anterior)', o)
  ok(D.origemDaDecisao({ autor: 'Rui', card: '9', em: '2026-11-20T15:00:00Z' }) === '(decisão de Rui, card 9, 20/11/2026)', 'tarde do dia, o mesmo dia')
}

console.log('\n[3] classificar grava uma entrada por comentário e não repete')
{
  const home = novoHome()
  writeFileSync(join(home, 'tasks', 'rein', 'referencia-do-azure', '22460.md'), RETRATO)
  writeFileSync(join(home, 'tasks', 'rein', 'time.json'), j({ dono: 'Maria Souza', responsaveis: [{ nome: 'Maria Souza', responde: 'regras fiscais', palavraFinal: true }] }))
  const modelo = modeloDeMentira((c) => {
    if (c.autor === 'Ana Lima' && c.texto.startsWith('Decisões')) return boa(c, { tipo: 'regra', peso: 'proposta', resumo: 'Cliente inativo não recebe nota.', citacao: '1. Cliente inativo não recebe nota.' })
    if (c.autor === 'Maria Souza') return boa(c, { tipo: 'regra', peso: 'decisao', resumo: 'Cliente inativo não recebe nota fiscal.', citacao: 'Ponto 1 confirmado.', respondeA: '1. Cliente inativo não recebe nota.' })
    if (c.autor === 'João Dias' || c.autor === 'João  Dias') return boa(c, { tipo: 'pedido-de-ajuste', peso: 'decisao', resumo: 'Ajustar o erro do print.', citacao: 'Segue o print do erro' })
    return boa(c, { citacao: c.texto.slice(0, 7) })
  })
  const r = await D.classificarCard({ home, apelido: 'rein', card: '22460', rodarModelo: modelo, agora })
  ok(r.ok && r.novas === 4 && r.custoUsd === 0.01 && r.falhas === 0, 'quatro novas, um só pedido, custo somado', j(r))
  ok(modelo.chamadas.length === 1, 'uma chamada de modelo')
  const p = modelo.chamadas[0].prompt
  ok(p.indexOf('Bom dia, vou olhar') < p.indexOf('Decisões para a task') && p.indexOf('Decisões para a task') < p.indexOf('Ponto 1 confirmado'), 'o pedido leva os comentários do mais antigo ao mais novo')
  ok(p.includes('"dono":"Maria Souza"') && p.includes('Queremos mudar isso.') && p.includes('é dado'), 'o pedido leva o time.json e a descrição, marcados como dado')
  const m = D.lerRegistro(home, 'rein')
  ok(m.size === 4, 'quatro entradas no registro', String(m.size))
  const maria = m.get('22460|2026-11-22T15:00:00Z|maria souza')
  ok(maria && maria.tipo === 'regra' && maria.peso === 'decisao' && maria.estado === 'a-documentar' && maria.porque === null && maria.respondeA === '1. Cliente inativo não recebe nota.' && maria.modelo === 'claude-sonnet-5-5' && maria.v === 1 && maria.classificadoEm === '2026-12-21T12:00:00.000Z', 'a resposta por referência guarda `respondeA` e nasce `a-documentar`', j(maria))
  const ana = m.get('22460|2026-11-20T10:00:00Z|ana lima')
  ok(ana.peso === 'proposta' && ana.estado === 'proposta', 'peso `proposta` nasce no estado `proposta`', j(ana))
  const joao = m.get('22460|2026-11-21T12:00:00Z|joão dias')
  ok(joao && joao.temImagem === true && joao.tipo === 'pedido-de-ajuste' && joao.estado === 'sem-efeito' && joao.porque === 'pedido-de-ajuste', '`pedido-de-ajuste` nasce `sem-efeito` com o tipo como porquê e guarda `temImagem`', j(joao))
  const bom = m.get('22460|2026-11-19T09:00:00Z|ana lima')
  ok(bom.estado === 'sem-efeito' && bom.porque === 'conversa' && bom.citacao === 'Bom dia' && bom.resumo === 'Conversa.', 'conversa nasce `sem-efeito`', j(bom))
  ok(['v', 'chave', 'card', 'autor', 'em', 'texto', 'temImagem', 'tipo', 'peso', 'resumo', 'citacao', 'respondeA', 'estado', 'porque', 'classificadoEm', 'modelo'].every((k) => k in maria), 'a entrada tem todos os campos do contrato')
  ok(JSON.parse(linhasDoRegistro(home)[0]).chave !== undefined && linhasDoRegistro(home).length === 4, 'quatro linhas em disco')

  const custos = readFileSync(join(home, 'tasks', 'rein', '.custo-da-documentacao.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  ok(custos.length === 1 && custos[0].peca === 'leitor' && custos[0].card === '22460' && custos[0].custoUsd === 0.01 && typeof custos[0].em === 'string', 'o custo vai para o arquivo de custo da documentação', j(custos))

  const de_novo = await D.classificarCard({ home, apelido: 'rein', card: '22460', rodarModelo: modelo, agora })
  ok(de_novo.ok && de_novo.novas === 0 && de_novo.custoUsd === 0 && modelo.chamadas.length === 1 && linhasDoRegistro(home).length === 4, 'na segunda vez não há novos: sem chamada de modelo e sem linha nova', j(de_novo))

  // Chega um comentário novo no card: só ele é classificado, e os antigos vão como contexto.
  const novoRetrato = RETRATO.replace('## Comentários (4,', '## Comentários (5,').replace('### Maria Souza ·', '### Rui · 2026-11-23T09:00:00Z\nCombinado, vale para todos os clientes.\n\n### Maria Souza ·')
  const r2 = await D.classificarCard({ home, apelido: 'rein', card: '22460', textoDoRetrato: novoRetrato, rodarModelo: modelo, agora })
  const p2 = modelo.chamadas[1].prompt
  ok(r2.novas === 1 && (p2.match(/NOVO \(classifique\)/g) ?? []).length === 1 && (p2.match(/CONTEXTO/g) ?? []).length === 4 && D.lerRegistro(home, 'rein').size === 5, 'um comentário novo: um NOVO e quatro CONTEXTO', j(r2))
  const semRetrato = await D.classificarCard({ home, apelido: 'rein', card: '99999', rodarModelo: modelo, agora })
  ok(semRetrato.ok === false && semRetrato.erro.includes('99999'), 'card sem retrato: erro devolvido, sem lançar', j(semRetrato))
  const retratoNaPastaDaTask = join(home, 'tasks', 'rein', '22500')
  mkdirSync(retratoNaPastaDaTask)
  writeFileSync(join(retratoNaPastaDaTask, 'azure.md'), RETRATO.replace('22460', '22500'))
  const r3 = await D.classificarCard({ home, apelido: 'rein', card: '22500', rodarModelo: modelo, agora })
  ok(r3.novas === 4, 'acha o retrato também em `<N>/azure.md`', j(r3))
  const so2 = D.pendentes(home, 'rein')
  ok(so2.length === 2 && so2[0].em <= so2[1].em, '`pendentes` devolve as `a-documentar`, as mais antigas primeiro', j(so2.map((e) => [e.card, e.em])))
}

console.log('\n[4] citação que não é subtrecho, e a segunda tentativa')
{
  const home = novoHome()
  const retrato = `# 30001 — T\n\n## Descrição\n\nd\n\n## Comentários (3, o mais recente primeiro)\n\n### C · 2026-11-03T10:00:00Z\nTerceiro comentário com regra: vale sempre.\n\n### B · 2026-11-02T10:00:00Z\nSegundo   comentário\ncom espaços e quebra.\n\n### A · 2026-11-01T10:00:00Z\nPrimeiro comentário.\n\n## Imagens e anexos (0)\n`
  // A: citação inventada nas duas tentativas. B: citação com espaços diferentes (vale). C: errada na primeira, certa na segunda.
  const modelo = modeloDeMentira((c, n) => {
    if (c.autor === 'A') return boa(c, { citacao: 'frase que o modelo inventou' })
    if (c.autor === 'B') return boa(c, { citacao: 'Segundo comentário com espaços' })
    return boa(c, { tipo: 'regra', peso: 'decisao', resumo: 'Vale sempre.', citacao: n === 1 ? 'texto de outro comentário' : 'regra: vale sempre.' })
  })
  const r = await D.classificarCard({ home, apelido: 'rein', card: '30001', textoDoRetrato: retrato, rodarModelo: modelo, agora })
  ok(r.ok && r.novas === 3 && modelo.chamadas.length === 2, 'duas tentativas, e a segunda só leva o que falhou', `${j(r)} chamadas=${modelo.chamadas.length}`)
  ok((modelo.chamadas[1].prompt.match(/NOVO \(classifique\)/g) ?? []).length === 2, 'a segunda tentativa tem 2 NOVOS (A e C), não os 3')
  const m = D.lerRegistro(home, 'rein')
  const a = m.get('30001|2026-11-01T10:00:00Z|a')
  ok(a.tipo === 'nao-classificado' && a.estado === 'a-documentar' && a.porque.includes('descartada 2 vezes') && a.porque.includes('citação') && a.resumo === null, 'descartada duas vezes: `nao-classificado`, `a-documentar` e o motivo', j(a))
  const b = m.get('30001|2026-11-02T10:00:00Z|b')
  ok(b.tipo === 'conversa' && b.citacao === 'Segundo comentário com espaços', 'a citação confere normalizando espaços e quebras de linha', j(b))
  const c = m.get('30001|2026-11-03T10:00:00Z|c')
  ok(c.tipo === 'regra' && c.estado === 'a-documentar' && c.citacao === 'regra: vale sempre.', 'errada na primeira e certa na segunda: entra classificada', j(c))
  ok(r.porTipo['nao-classificado'] === 1 && r.porTipo.regra === 1 && r.porTipo.conversa === 1, '`porTipo` conta o `nao-classificado`', j(r.porTipo))
  ok(D.pendentes(home, 'rein').length === 2, 'o `nao-classificado` aparece entre os pendentes (nada some calado)')

  // O modelo devolve lixo (nem JSON): duas tentativas e `nao-classificado`.
  const home2 = novoHome()
  const lixo = async () => ({ texto: 'não sei', custoUsd: 0.005 })
  const r2 = await D.classificarCard({ home: home2, apelido: 'rein', card: '30001', textoDoRetrato: retrato, rodarModelo: lixo, agora })
  ok(r2.novas === 3 && r2.porTipo['nao-classificado'] === 3 && Math.abs(r2.custoUsd - 0.01) < 1e-9, 'resposta que não é JSON: tudo `nao-classificado`, custo das duas chamadas', j(r2))
  const tipoTorto = modeloDeMentira((c) => boa(c, { tipo: 'banana' }))
  const home3 = novoHome()
  const r3 = await D.classificarCard({ home: home3, apelido: 'rein', card: '30001', textoDoRetrato: retrato, rodarModelo: tipoTorto, agora })
  ok(r3.porTipo['nao-classificado'] === 3 && [...D.lerRegistro(home3, 'rein').values()][0].porque.includes('tipo inválido'), 'tipo fora da lista também é descartado, com o motivo')
}

console.log('\n[4b] um comentário com várias decisões')
{
  const home = novoHome()
  const pontos = ['1. Valor da multa', '2. Prazo do envio', '3. Texto do aviso', '4. Relatório mensal', '5. Tela de histórico']
  const resposta = 'ponto 1 confirmado. pontos 2 e 3 pode providenciar quando possível. pontos 4 e 5 desconsiderar, se precisarmos abriremos nova task'
  const retrato = `# 30004 — Cinco pontos\n\n## Descrição\n\nd\n\n## Comentários (2, o mais recente primeiro)\n\n### Maria · 2026-11-02T10:00:00Z\n${resposta}\n\n### Ana · 2026-11-01T10:00:00Z\nPontos:\n${pontos.join('\n')}\n\n## Imagens e anexos (0)\n`
  const itens = [
    { item: 1, tipo: 'regra', peso: 'decisao', resumo: 'O valor da multa está confirmado.', citacao: 'ponto 1 confirmado.', respondeA: pontos[0] },
    { item: 2, tipo: 'escopo', peso: 'decisao', resumo: 'O prazo do envio entra, quando for possível.', citacao: 'pontos 2 e 3 pode providenciar quando possível.', respondeA: pontos[1] },
    { item: 3, tipo: 'escopo', peso: 'decisao', resumo: 'O texto do aviso entra, quando for possível.', citacao: 'pontos 2 e 3 pode providenciar quando possível.', respondeA: pontos[2] },
    { item: 4, tipo: 'escopo', peso: 'decisao', resumo: 'O relatório mensal fica de fora.', citacao: 'pontos 4 e 5 desconsiderar', respondeA: pontos[3] },
    { item: 5, tipo: 'escopo', peso: 'decisao', resumo: 'A tela de histórico fica de fora.', citacao: 'pontos 4 e 5 desconsiderar, se precisarmos abriremos nova task', respondeA: pontos[4] }
  ]
  const modelo = modeloDeMentira((c) => (c.autor === 'Maria' ? itens.map((i) => ({ chave: c.chave, ...i })) : boa(c, { citacao: 'Pontos:' })))
  const r = await D.classificarCard({ home, apelido: 'rein', card: '30004', textoDoRetrato: retrato, rodarModelo: modelo, agora })
  ok(r.ok && r.novas === 6 && r.comentarios === 2 && modelo.chamadas.length === 1, 'dois comentários viram seis entradas (1 + 5)', j(r))
  const m = D.lerRegistro(home, 'rein')
  const ck = '30004|2026-11-02T10:00:00Z|maria'
  const chaves = [ck, `${ck}#2`, `${ck}#3`, `${ck}#4`, `${ck}#5`]
  ok(chaves.every((k) => m.has(k)), 'o primeiro item tem a chave do comentário e os outros `#2`...`#5`', j([...m.keys()]))
  ok(chaves.every((k, i) => m.get(k).comentario === ck && m.get(k).item === i + 1 && m.get(k).respondeA === pontos[i] && m.get(k).resumo === itens[i].resumo), 'cada entrada guarda `comentario`, `item`, o seu `respondeA` e o seu resumo', j([...m.values()].map((e) => [e.chave, e.item, e.respondeA])))
  ok(m.get(`${ck}#4`).estado === 'a-documentar' && m.get(ck).tipo === 'regra' && D.origemDaDecisao(m.get(`${ck}#3`)) === '(decisão de Maria, card 30004, 02/11/2026)', 'estado e origem de cada item')
  const antes = linhasDoRegistro(home).length
  const de_novo = await D.classificarCard({ home, apelido: 'rein', card: '30004', textoDoRetrato: retrato, rodarModelo: modelo, agora })
  ok(de_novo.novas === 0 && modelo.chamadas.length === 1 && linhasDoRegistro(home).length === antes, 'a segunda leitura não reclassifica (basta uma entrada do comentário)')
  ok(D.pendentes(home, 'rein').length === 5 && D.decisoesDoCard(home, 'rein', '30004').length === 5, '`pendentes` e `decisoesDoCard` listam as cinco')
  const mk = D.marcar({ home, apelido: 'rein', chave: `${ck}#4`, estado: 'documentada', destino: 'docs/escopo.md', agora })
  ok(mk.ok && D.lerRegistro(home, 'rein').get(`${ck}#4`).estado === 'documentada' && D.lerRegistro(home, 'rein').get(`${ck}#3`).estado === 'a-documentar', '`marcar` numa chave com `#` muda só aquele item')
  ok(D.relatorio(home, 'rein').includes('O relatório mensal fica de fora. — documentada → docs/escopo.md') && D.relatorio(home, 'rein').includes('A tela de histórico fica de fora.'), 'o relatório lista os itens separados')

  // Um objeto descartado (citação inventada) e os outros aceitos: o comentário não volta nem vira `nao-classificado`.
  const home2 = novoHome()
  const m2 = modeloDeMentira((c) => (c.autor === 'Maria' ? [{ chave: c.chave, ...itens[0] }, { chave: c.chave, ...itens[1], citacao: 'frase que não existe' }, { chave: c.chave, ...itens[3] }] : boa(c, { citacao: 'Pontos:' })))
  const r2 = await D.classificarCard({ home: home2, apelido: 'rein', card: '30004', textoDoRetrato: retrato, rodarModelo: m2, agora })
  const e2 = [...D.lerRegistro(home2, 'rein').values()].filter((e) => e.comentario === ck)
  ok(r2.ok && m2.chamadas.length === 1 && e2.length === 2 && j(e2.map((e) => e.item)) === j([1, 2]) && j(e2.map((e) => e.chave)) === j([ck, `${ck}#2`]), 'objeto descartado, outros aceitos: duas entradas, renumeradas 1 e 2, sem segunda tentativa', j(e2.map((e) => [e.chave, e.item])))
  ok(e2[1].resumo === itens[3].resumo, 'a entrada que ficou é a do objeto bom')

  // TODOS os objetos descartados nas duas tentativas: `nao-classificado`.
  const home3 = novoHome()
  const m3 = modeloDeMentira((c) => (c.autor === 'Maria' ? itens.slice(0, 2).map((i) => ({ chave: c.chave, ...i, citacao: 'inventada' })) : boa(c, { citacao: 'Pontos:' })))
  const r3 = await D.classificarCard({ home: home3, apelido: 'rein', card: '30004', textoDoRetrato: retrato, rodarModelo: m3, agora })
  const nc = D.lerRegistro(home3, 'rein').get(ck)
  ok(m3.chamadas.length === 2 && nc.tipo === 'nao-classificado' && nc.item === 1 && nc.comentario === ck && r3.porTipo['nao-classificado'] === 1, 'todos descartados nas duas tentativas: `nao-classificado`', j(nc))

  // Mais de 8 objetos: só os 8 primeiros.
  const home4 = novoHome()
  const m4 = modeloDeMentira((c) => (c.autor === 'Maria' ? Array.from({ length: 11 }, (_, i) => ({ chave: c.chave, ...itens[0], item: i + 1 })) : boa(c, { citacao: 'Pontos:' })))
  await D.classificarCard({ home: home4, apelido: 'rein', card: '30004', textoDoRetrato: retrato, rodarModelo: m4, agora })
  ok([...D.lerRegistro(home4, 'rein').values()].filter((e) => e.comentario === ck).length === 8, 'no máximo 8 decisões por comentário')
  ok(modelo.chamadas[0].prompt.includes('NUNCA se juntam') && modelo.chamadas[0].prompt.includes('um ou mais objetos') || D.INSTRUCOES.includes('NUNCA se juntam'), 'as instruções dizem que decisões diferentes nunca se juntam')
}

console.log('\n[5] lote de mais de 20 comentários')
{
  const home = novoHome()
  const blocos = Array.from({ length: 45 }, (_, i) => `### P${i + 1} · 2026-11-01T${String(10 + Math.floor(i / 10)).padStart(2, '0')}:${String((i % 10) * 5).padStart(2, '0')}:00Z\nComentário número ${i + 1}.`).reverse().join('\n\n')
  const retrato = `# 30002 — Muitos\n\n## Descrição\n\nd\n\n## Comentários (45, o mais recente primeiro)\n\n${blocos}\n\n## Imagens e anexos (0)\n`
  const modelo = modeloDeMentira((c) => boa(c, { citacao: 'Comentário número' }))
  const r = await D.classificarCard({ home, apelido: 'rein', card: '30002', textoDoRetrato: retrato, rodarModelo: modelo, agora })
  const novosPorChamada = modelo.chamadas.map((c) => (c.prompt.match(/NOVO \(classifique\)/g) ?? []).length)
  ok(r.ok && r.novas === 45 && j(novosPorChamada) === j([20, 20, 5]), 'três chamadas de 20, 20 e 5 comentários novos', j([r, novosPorChamada]))
  ok(modelo.chamadas[2].prompt.includes('CONTEXTO') && D.lerRegistro(home, 'rein').size === 45 && Math.abs(r.custoUsd - 0.03) < 1e-9, 'todos gravados e o custo é a soma das três')
}

console.log('\n[6] teto de tempo por chamada')
{
  const home = novoHome()
  const retrato = `# 30003 — T\n\n## Descrição\n\nd\n\n## Comentários (1, o mais recente primeiro)\n\n### A · 2026-11-01T10:00:00Z\nAlgo importante.\n\n## Imagens e anexos (0)\n`
  const sinais = []
  const parado = ({ signal }) => {
    sinais.push(signal)
    return new Promise(() => {})
  }
  const t0 = Date.now()
  const r = await D.classificarCard({ home, apelido: 'rein', card: '30003', textoDoRetrato: retrato, rodarModelo: parado, agora, tetoMs: 60 })
  ok(r.ok === false && r.falhas === 1 && r.novas === 0 && Date.now() - t0 < 3000, 'modelo que não responde: corta no teto, duas tentativas, `falhas` = 1 e nada lançado', j(r))
  ok(sinais.length === 2 && sinais.every((s) => s.aborted === true), 'cada tentativa recebeu um `AbortController` que foi acionado')
  ok(r.erro.includes('não respondeu') || r.erro.includes('falhou'), 'o erro diz o que houve', r.erro)
  ok(!existsSync(registro(home)) || D.lerRegistro(home, 'rein').size === 0, 'falha de infraestrutura não grava `nao-classificado`: a próxima leitura tenta de novo')
  const volta = await D.classificarCard({ home, apelido: 'rein', card: '30003', textoDoRetrato: retrato, rodarModelo: modeloDeMentira((c) => boa(c, { citacao: 'Algo' })), agora })
  ok(volta.ok && volta.novas === 1, 'na leitura seguinte o comentário é classificado')
  const quebra = async () => {
    throw new Error('sem rede')
  }
  const home2 = novoHome()
  const r2 = await D.classificarCard({ home: home2, apelido: 'rein', card: '30003', textoDoRetrato: retrato, rodarModelo: quebra, agora })
  ok(r2.ok === false && r2.falhas === 1 && r2.erro.length > 0, 'modelo que lança: devolve a falha, não lança')
}

console.log('\n[7] marcar e a visão atual')
{
  const home = novoHome()
  writeFileSync(join(home, 'tasks', 'rein', 'referencia-do-azure', '22460.md'), RETRATO)
  const modelo = modeloDeMentira((c) => boa(c, { tipo: 'regra', peso: 'decisao', resumo: `Regra de ${c.autor}.`, citacao: c.texto.slice(0, 8) }))
  await D.classificarCard({ home, apelido: 'rein', card: '22460', rodarModelo: modelo, agora })
  const chave = '22460|2026-11-20T10:00:00Z|ana lima'
  const antes = linhasDoRegistro(home).length
  const r = D.marcar({ home, apelido: 'rein', chave, estado: 'documentada', destino: 'docs/regras/notas.md', porque: 'virou a regra 7', agora })
  ok(r.ok === true && linhasDoRegistro(home).length === antes + 1, '`marcar` acrescenta UMA linha (evento), não reescreve', j(r))
  const ev = JSON.parse(linhasDoRegistro(home).at(-1))
  ok(ev.v === 1 && ev.evento === 'estado' && ev.chave === chave && ev.estado === 'documentada' && ev.destino === 'docs/regras/notas.md' && ev.porque === 'virou a regra 7' && ev.em === '2026-12-21T12:00:00.000Z', 'o evento tem o formato do contrato', j(ev))
  const e = D.lerRegistro(home, 'rein').get(chave)
  ok(e.estado === 'documentada' && e.destino === 'docs/regras/notas.md', 'a visão atual é a entrada com o último evento', j(e))
  D.marcar({ home, apelido: 'rein', chave, estado: 'substituida', destino: null, porque: 'trocada', agora })
  ok(D.lerRegistro(home, 'rein').get(chave).estado === 'substituida' && D.lerRegistro(home, 'rein').get(chave).destino === null, 'o último evento vence')
  ok(D.marcar({ home, apelido: 'rein', chave: 'nao|existe|x', estado: 'documentada', agora }).ok === false, 'chave desconhecida: erro devolvido')
  ok(D.marcar({ home, apelido: 'rein', chave, estado: 'inventado', agora }).ok === false, 'estado inválido: erro devolvido')
  ok(D.pendentes(home, 'rein').every((p) => p.chave !== chave) && D.pendentes(home, 'rein').length === 3, '`pendentes` deixa de listar a marcada')
  ok(D.decisoesDoCard(home, 'rein', '22460').length === 4 && D.decisoesDoCard(home, 'rein', 22460)[0].em <= D.decisoesDoCard(home, 'rein', '22460')[1].em, '`decisoesDoCard` aceita número ou texto, da mais antiga à mais nova')
  ok(D.decisoesDoCard(home, 'rein', '1').length === 0, 'card sem nada: lista vazia')
  for (const estado of ['a-documentar', 'documentada', 'sem-efeito', 'proposta', 'substituida', 'precisa-de-pessoa']) ok(D.marcar({ home, apelido: 'rein', chave, estado, agora }).ok, `estado ${estado} aceito`)
  // Um evento solto no arquivo, de chave que não existe, é ignorado na leitura.
  appendFileSync(registro(home), `${j({ v: 1, evento: 'estado', chave: 'fantasma', estado: 'documentada', em: 'x' })}\n`)
  ok(!D.lerRegistro(home, 'rein').has('fantasma'), 'evento de chave desconhecida não cria entrada')
}

console.log('\n[8] relatório')
{
  const home = novoHome()
  writeFileSync(join(home, 'tasks', 'rein', 'referencia-do-azure', '22460.md'), RETRATO)
  const modelo = modeloDeMentira((c) => (c.autor === 'Ana Lima' && c.texto.startsWith('Decisões') ? boa(c, { tipo: 'escopo', peso: 'decisao', resumo: 'Relatório de inativos fica para depois.', citacao: '2. O relatório de inativos fica para depois.' }) : boa(c, { citacao: c.texto.slice(0, 5) })))
  await D.classificarCard({ home, apelido: 'rein', card: '22460', rodarModelo: modelo, agora })
  D.marcar({ home, apelido: 'rein', chave: '22460|2026-11-20T10:00:00Z|ana lima', estado: 'documentada', destino: 'docs/escopo.md', agora })
  const md = D.relatorio(home, 'rein')
  ok(md.startsWith('# Decisões do time — rein') && md.includes('- documentada: 1') && md.includes('- sem-efeito: 3') && md.includes('- escopo: 1') && md.includes('- conversa: 3'), 'totais por estado e por tipo', md)
  ok(md.includes('## Card 22460') && md.includes('(decisão de Ana Lima, card 22460, 20/11/2026) [escopo · decisao] Relatório de inativos fica para depois. — documentada → docs/escopo.md'), 'por card, a decisão com origem, resumo, estado e destino', md)
  ok(!md.includes('Bom dia'), 'conversa não entra na lista de decisões')
  ok(D.relatorio(home, 'outro').includes('Comentários registrados: 0'), 'projeto sem registro: relatório vazio, sem lançar')
}

console.log('\n[9] a trava de escrita com dois gravadores')
{
  const home = novoHome()
  writeFileSync(join(home, 'tasks', 'rein', 'referencia-do-azure', '22460.md'), RETRATO)
  await D.classificarCard({ home, apelido: 'rein', card: '22460', rodarModelo: modeloDeMentira((c) => boa(c, { citacao: c.texto.slice(0, 5) })), agora })
  const antes = linhasDoRegistro(home).length
  const filho = join(raiz, 'gravador.mjs')
  writeFileSync(
    filho,
    `import { marcar } from ${JSON.stringify(pathToFileURL(MODULO).href)}
const [home, quem] = process.argv.slice(2)
let erros = 0
for (let i = 0; i < 40; i++) {
  const r = marcar({ home, apelido: 'rein', chave: '22460|2026-11-20T10:00:00Z|ana lima', estado: 'documentada', destino: quem + '-' + i, porque: 'x'.repeat(2000), agora: () => new Date() })
  if (!r.ok) erros++
}
process.exit(erros ? 1 : 0)
`
  )
  const rodar = (quem) =>
    new Promise((resolve) => {
      const p = spawn(process.execPath, [filho, home, quem], { stdio: 'ignore' })
      p.on('close', (codigo) => resolve(codigo))
    })
  const [c1, c2] = await Promise.all([rodar('a'), rodar('b')])
  const linhas = linhasDoRegistro(home)
  let corrompidas = 0
  for (const l of linhas) {
    try {
      JSON.parse(l)
    } catch {
      corrompidas++
    }
  }
  ok(c1 === 0 && c2 === 0, 'os dois gravadores terminaram sem erro', `${c1} ${c2}`)
  ok(linhas.length === antes + 80 && corrompidas === 0, 'as 80 linhas dos dois estão inteiras, sem mistura', `${linhas.length} linhas, ${corrompidas} corrompidas`)
  ok(!existsSync(`${registro(home)}.trava`), 'a trava foi solta')
  // Trava de um processo que morreu: passada a idade, é desfeita.
  mkdirSync(`${registro(home)}.trava`)
  const velho = new Date(Date.now() - 120_000)
  const { utimesSync } = await import('node:fs')
  utimesSync(`${registro(home)}.trava`, velho, velho)
  ok(D.marcar({ home, apelido: 'rein', chave: '22460|2026-11-20T10:00:00Z|ana lima', estado: 'proposta', agora }).ok === true, 'trava velha de processo morto não prende ninguém')
  // Duas classificações do mesmo card ao mesmo tempo gravam cada comentário uma vez só.
  const home2 = novoHome()
  writeFileSync(join(home2, 'tasks', 'rein', 'referencia-do-azure', '22460.md'), RETRATO)
  const m = modeloDeMentira((c) => boa(c, { citacao: c.texto.slice(0, 5) }))
  const [x, y] = await Promise.all([D.classificarCard({ home: home2, apelido: 'rein', card: '22460', rodarModelo: m, agora }), D.classificarCard({ home: home2, apelido: 'rein', card: '22460', rodarModelo: m, agora })])
  ok(linhasDoRegistro(home2).length === 4 && x.novas + y.novas === 4, 'duas classificações simultâneas do mesmo card: cada comentário entra uma vez', j([x.novas, y.novas, linhasDoRegistro(home2).length]))
}

console.log('\n[10] linha corrompida e o time.json')
{
  const home = novoHome()
  writeFileSync(
    registro(home),
    [
      j({ v: 1, chave: 'k1', card: '1', autor: 'A', em: '2026-11-01T10:00:00Z', texto: 't', temImagem: false, tipo: 'regra', peso: 'decisao', resumo: 'r', citacao: 'c', respondeA: null, estado: 'a-documentar', porque: null }),
      '{"v":1,"chave":"cortada pela metade',
      'isto nem é JSON',
      '',
      '[1,2,3]',
      j({ v: 1, chave: 'k2', card: '1' }),
      j({ v: 1, chave: 'k3', card: '2', autor: 'B', em: '2026-11-02T10:00:00Z', texto: 't', temImagem: false, tipo: 'escopo', peso: 'decisao', resumo: 'r', citacao: 'c', respondeA: null, estado: 'a-documentar', porque: null })
    ].join('\n') + '\n'
  )
  const m = D.lerRegistro(home, 'rein')
  ok(m.size === 2 && m.has('k1') && m.has('k3'), 'linhas ilegíveis ou de forma errada são ignoradas e as boas ficam', j([...m.keys()]))
  ok(D.marcar({ home, apelido: 'rein', chave: 'k1', estado: 'documentada', agora }).ok && D.lerRegistro(home, 'rein').get('k1').estado === 'documentada', 'dá para marcar depois de uma linha corrompida')
  ok(D.lerRegistro(join(raiz, 'nao-existe'), 'rein').size === 0, 'registro inexistente: vazio')

  ok(j(D.timeDoProjeto(home, 'rein')) === j({ dono: null, responsaveis: [] }), 'sem time.json: ninguém declarado')
  writeFileSync(join(home, 'tasks', 'rein', 'time.json'), '{ torto')
  ok(j(D.timeDoProjeto(home, 'rein')) === j({ dono: null, responsaveis: [] }), 'time.json ilegível: ninguém declarado')
  writeFileSync(join(home, 'tasks', 'rein', 'time.json'), j({ dono: ' Maria ', responsaveis: [{ nome: 'Ana', responde: 'fiscal', palavraFinal: true }, { nome: '' }, 'x', { nome: 'Rui' }] }))
  ok(j(D.timeDoProjeto(home, 'rein')) === j({ dono: 'Maria', responsaveis: [{ nome: 'Ana', responde: 'fiscal', palavraFinal: true }, { nome: 'Rui', responde: '', palavraFinal: false }] }), 'time.json validado: descarta o que não é responsável', j(D.timeDoProjeto(home, 'rein')))
}

console.log('\n[11] a CLI')
{
  const home = novoHome()
  const pasta = join(home, 'tasks', 'rein', 'referencia-do-azure')
  const retratoDe = (n) => `# ${n} — Card ${n}\n\n## Descrição\n\nd\n\n## Comentários (1, o mais recente primeiro)\n\n### Ana · 2026-11-01T10:00:00Z\nRegra do card ${n}: vale sempre.\n\n## Imagens e anexos (0)\n`
  for (const n of ['30010', '30002', '30005', '30001']) writeFileSync(join(pasta, `${n}.md`), retratoDe(n))
  writeFileSync(join(pasta, 'indice.md'), 'índice, não é card')
  const modelo = modeloDeMentira((c) => boa(c, { tipo: 'regra', peso: 'decisao', resumo: 'Vale sempre.', citacao: 'vale sempre.' }), { custoUsd: 1 })
  ok(j(D.cardsDoProjeto(home, 'rein')) === j(['30001', '30002', '30005', '30010']), 'os retratos do projeto em ordem crescente de número (sem o índice)', j(D.cardsDoProjeto(home, 'rein')))

  const um = await D.executarCli(['ler', '--projeto', 'rein', '--card', '30005', '--home', home], { rodarModelo: modelo, agora })
  const umj = JSON.parse(um.saida)
  ok(um.codigo === 0 && umj.ok && umj.cards === 1 && umj.novas === 1 && umj.custoUsd === 1 && umj.porTipo.regra === 1 && umj.parouPor === 'fim', '`ler --card`: uma linha JSON com cards, novas, porTipo, custo e parouPor', um.saida)
  ok(um.saida.trim().split('\n').length === 1, 'a saída é UMA linha')

  const todos = await D.executarCli(['ler', '--projeto', 'rein', '--todos', '--home', home, '--teto-usd', '2'], { rodarModelo: modelo, agora })
  const tj = JSON.parse(todos.saida)
  ok(tj.ok && tj.cards === 2 && tj.novas === 2 && tj.parouPor === 'teto-de-custo' && tj.custoUsd === 2, '`--todos` com teto de 2 dólares: classifica 30001 e 30002 (US$ 2) e para antes do 30005', todos.saida)
  ok(D.lerRegistro(home, 'rein').size === 3 && !D.lerRegistro(home, 'rein').has('30010|2026-11-01T10:00:00Z|ana'), 'o card depois do teto ficou intocado (o 30005 já estava feito)')

  const resto = await D.executarCli(['ler', '--projeto', 'rein', '--todos', '--home', home], { rodarModelo: modelo, agora })
  const rj = JSON.parse(resto.saida)
  ok(rj.ok && rj.cards === 4 && rj.novas === 1 && rj.parouPor === 'fim', 'sem teto de custo (padrão 25): percorre tudo e só o que falta custa', resto.saida)
  const max = await D.executarCli(['ler', '--projeto', 'rein', '--todos', '--max', '2', '--home', home], { rodarModelo: modelo, agora })
  ok(JSON.parse(max.saida).cards === 2 && JSON.parse(max.saida).parouPor === 'max-de-cards', '`--max` limita o número de cards')

  const ruim = await D.executarCli(['ler', '--projeto', 'rein', '--card', '30001', '--home', home], { rodarModelo: async () => { throw new Error('x') }, agora })
  ok(ruim.codigo === 0, 'card já registrado: nem chama o modelo (então não falha)')
  const outra = join(raiz, 'h-falha')
  mkdirSync(join(outra, 'tasks', 'rein', 'referencia-do-azure'), { recursive: true })
  writeFileSync(join(outra, 'tasks', 'rein', 'referencia-do-azure', '30001.md'), retratoDe('30001'))
  const falha = await D.executarCli(['ler', '--projeto', 'rein', '--card', '30001', '--home', outra], { rodarModelo: async () => { throw new Error('x') }, agora })
  ok(falha.codigo === 1 && JSON.parse(falha.saida).ok === false, 'falha do modelo: saída 1 e `ok: false`', falha.saida)

  for (const args of [[], ['ler'], ['ler', '--projeto', 'rein'], ['ler', '--projeto', 'rein', '--card', '1'], ['ler', '--projeto', 'rein', '--card', '30001', '--todos'], ['ler', '--projeto', '../x', '--card', '30001'], ['ler', '--projeto', 'rein', '--card', '30001', '--max', '0'], ['relatorio'], ['outra']]) {
    const r = await D.executarCli(args, { rodarModelo: modelo, agora })
    ok(r.codigo === 2, `argumento torto ${j(args)}: saída 2`, r.saida)
  }
  const rel = await D.executarCli(['relatorio', '--projeto', 'rein', '--home', home], {})
  ok(rel.codigo === 0 && rel.saida.includes('# Decisões do time — rein') && rel.saida.includes('## Card 30001'), '`relatorio` imprime o Markdown')

  // O arquivo de verdade: importar não roda nada, e executar direto usa a CLI.
  const importado = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${j(pathToFileURL(MODULO).href)})`], { encoding: 'utf8', timeout: 20_000 })
  ok(importado.status === 0 && importado.stdout === '' && importado.stderr === '', 'importar o módulo (como o implantador) não imprime nem lê nada', importado.stderr)
  const real = spawnSync(process.execPath, [MODULO, 'ler', '--projeto', 'rein', '--card', '30001', '--home', home], { encoding: 'utf8', timeout: 20_000 })
  ok(real.status === 0 && JSON.parse(real.stdout).novas === 0, 'o arquivo executado direto: `ler --card` sem novos não precisa de modelo', real.stdout + real.stderr)
  const realRel = spawnSync(process.execPath, [MODULO, 'relatorio', '--projeto', 'rein', '--home', home], { encoding: 'utf8', timeout: 20_000 })
  ok(realRel.status === 0 && realRel.stdout.includes('Card 30005'), 'o arquivo executado direto: `relatorio`')
  const uso = spawnSync(process.execPath, [MODULO, 'ler'], { encoding: 'utf8', timeout: 20_000 })
  ok(uso.status === 2 && JSON.parse(uso.stdout).ok === false, 'o arquivo executado direto sem argumento: saída 2 com JSON')
}

console.log('\n[12] o modelo de verdade: opções da sessão (SDK trocado por um dublê)')
{
  let visto
  const dubleQuery = async function* ({ prompt, options }) {
    visto = { prompt, options }
    yield { type: 'result', subtype: 'success', result: '[]', total_cost_usd: 0.02 }
  }
  const r = await D.rodarModeloDeVerdade({ prompt: 'P', queryFn: dubleQuery })
  ok(r.texto === '[]' && r.custoUsd === 0.02, 'lê o texto e o custo do `result`')
  ok(visto.options.model === 'claude-sonnet-5-5' && j(visto.options.tools) === '[]' && visto.options.maxTurns === 1 && j(visto.options.settingSources) === '[]' && visto.options.systemPrompt === D.INSTRUCOES && visto.options.abortController instanceof AbortController, 'sem ferramentas, um turno, sem configuração do disco, com `AbortController`', j(Object.keys(visto.options)))
  const ac = new AbortController()
  await D.rodarModeloDeVerdade({ prompt: 'P', queryFn: dubleQuery, signal: ac.signal })
  ac.abort()
  ok(visto.options.abortController.signal.aborted, 'abortar o sinal de fora aborta a sessão')
  const falha = await D.rodarModeloDeVerdade({ prompt: 'P', queryFn: async function* () { yield { type: 'result', subtype: 'error_max_turns', total_cost_usd: 0.03 } } })
  ok(falha.erro && falha.custoUsd === 0.03, 'sessão que termina mal volta com `erro` e o custo')
}

console.log('\n[13] `aguarda-implementacao` e o estado do card')
{
  const home = novoHome()
  const pasta = join(home, 'tasks', 'rein')
  const retrato = (n, titulo, estado, mudouEm = '2026-12-10T10:00:00Z') =>
    `# ${n} — ${titulo}\n\nRetrato do card.\n\n- Estado: ${estado}\n- Tipo: Task\n- Mudou em: ${mudouEm}\n\n## Descrição\n\nx\n`
  writeFileSync(join(pasta, 'referencia-do-azure', '40001.md'), retrato(40001, 'Totais na tela', 'Done'), 'utf8')
  writeFileSync(join(pasta, 'referencia-do-azure', '40002.md'), retrato(40002, 'Frete', 'new'), 'utf8')
  mkdirSync(join(pasta, '40003'), { recursive: true })
  writeFileSync(join(pasta, '40003', 'azure.md'), retrato(40003, 'Antigo', 'In Progress'), 'utf8')
  writeFileSync(join(pasta, 'referencia-do-azure', '40004.md'), retrato(40004, 'Fechado', 'RESOLVED'), 'utf8')
  writeFileSync(join(pasta, 'referencia-do-azure', '40005.md'), retrato(40005, 'Closed', 'closed'), 'utf8')
  writeFileSync(join(pasta, 'referencia-do-azure', '40006.md'), '# 40006 — Sem estado\n\n## Descrição\n\nx\n', 'utf8')
  const e1 = D.estadoDoCard(home, 'rein', '40001')
  ok(e1.concluido === true && e1.situacao === 'concluido' && e1.estado === 'Done' && e1.titulo === 'Totais na tela' && e1.mudouEm === '2026-12-10T10:00:00Z', 'Done é concluído, com título e "Mudou em"', j(e1))
  ok(D.estadoDoCard(home, 'rein', '40002').concluido === false && D.estadoDoCard(home, 'rein', '40002').situacao === 'aberto', 'New (qualquer caixa) não é concluído')
  ok(D.estadoDoCard(home, 'rein', '#40003').situacao === 'aberto' && D.estadoDoCard(home, 'rein', '40003').estado === 'In Progress', 'In Progress, e o retrato da pasta antiga `<N>/azure.md`')
  ok(D.estadoDoCard(home, 'rein', '40004').concluido && D.estadoDoCard(home, 'rein', '40005').concluido, 'Resolved e Closed, sem diferenciar a caixa')
  const sem = D.estadoDoCard(home, 'rein', '49999')
  ok(sem.situacao === 'desconhecido' && sem.concluido === false && sem.estado === null, 'sem retrato: desconhecido', j(sem))
  ok(D.estadoDoCard(home, 'rein', '40006').situacao === 'desconhecido' && D.estadoDoCard(null, 'rein', '40001').situacao === 'desconhecido' && D.estadoDoCard(home, 'rein', '../x').situacao === 'desconhecido', 'sem a linha de estado, home torta e card inválido: desconhecido, sem lançar')
  ok(D.ESTADOS.includes('aguarda-implementacao'), 'o estado novo existe')
  // Registro: duas decisões, uma marcada como aguardando.
  const linha = (o) => `${JSON.stringify(o)}\n`
  const base = { v: 1, tipo: 'regra', peso: 'decisao', citacao: 'x', respondeA: null, porque: null, temImagem: false, texto: 'x', autor: 'Ana', resumo: 'r', estado: 'a-documentar' }
  writeFileSync(
    registro(home),
    linha({ ...base, chave: '40002|2026-12-01T10:00:00Z|ana', card: '40002', em: '2026-12-01T10:00:00Z' }) +
      linha({ ...base, chave: '40001|2026-12-02T10:00:00Z|ana', card: '40001', em: '2026-12-02T10:00:00Z' })
  )
  const r1 = D.marcar({ home, apelido: 'rein', chave: '40002|2026-12-01T10:00:00Z|ana', estado: 'aguarda-implementacao', destino: 'card 40002', porque: 'o card não foi entregue', agora })
  ok(r1.ok, 'marcar aceita o estado novo', j(r1))
  ok(D.pendentes(home, 'rein').length === 1 && D.pendentes(home, 'rein')[0].card === '40001', '`pendentes()` não devolve as que aguardam')
  ok(D.aguardandoImplementacao(home, 'rein').length === 1 && D.aguardandoImplementacao(home, 'rein', '40002').length === 1 && D.aguardandoImplementacao(home, 'rein', '40001').length === 0, '`aguardandoImplementacao` com e sem card')
  const rel = D.relatorio(home, 'rein')
  ok(rel.includes('- aguarda-implementacao: 1') && rel.includes('## Aguardam implementação') && rel.includes('→ card 40002'), 'o relatório mostra as que aguardam', rel)
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n[contestada: um teste viu o contrário] o estado, o `marcar` e o comando `resolver`')
{
  const home = novoHome()
  const linha = (o) => `${JSON.stringify(o)}\n`
  const base = { v: 1, tipo: 'regra', peso: 'decisao', citacao: 'manter o DFeReferenciado por item', respondeA: null, porque: null, temImagem: false, texto: 'x', autor: 'Rogério Rein', resumo: 'Manter o DFeReferenciado por item', estado: 'documentada' }
  const chave1 = '22686|2026-12-21T12:00:00Z|rogério rein'
  const chave2 = '22686|2026-12-21T12:00:00Z|rogério rein#2'
  writeFileSync(registro(home), linha({ ...base, chave: chave1, card: '22686', em: '2026-12-21T12:00:00Z' }) + linha({ ...base, chave: chave2, card: '22686', em: '2026-12-21T12:00:00Z', item: 2 }))
  ok(D.ESTADOS.includes('contestada'), 'o estado `contestada` existe')
  const m = D.marcar({ home, apelido: 'rein', chave: chave1, estado: 'contestada', destino: 'Rein:verdade/nfe.md', porque: 'teste t (C1): viu "rejeição 1010"', agora })
  const e = D.lerRegistro(home, 'rein').get(chave1)
  ok(m.ok && e.estado === 'contestada' && e.destino === 'Rein:verdade/nfe.md' && e.porque.includes('1010'), '`marcar` grava `contestada` com o porquê do teste', j(e))
  ok(D.pendentes(home, 'rein').length === 0, 'a contestada não volta a `a-documentar`')

  const chamar = (args) => D.executarCli(['resolver', '--projeto', 'rein', '--home', home, ...args], { agora })
  const ate = async (args) => {
    const r = await chamar(args)
    return { ...r, json: JSON.parse(r.saida.trim().split('\n').pop()) }
  }
  const porqueBom = 'o Jean confirmou: o DFeReferenciado sai do item, a SEFAZ rejeita'
  const r1 = await ate(['--chave', chave1, '--estado', 'substituida', '--porque', porqueBom, '--destino', 'card 22686 (decisão nova)'])
  const depois = D.lerRegistro(home, 'rein').get(chave1)
  ok(r1.codigo === 0 && r1.json.ok === true && r1.saida.trim().split('\n').length === 1 && depois.estado === 'substituida' && depois.porque === `à mão: ${porqueBom}` && depois.destino === 'card 22686 (decisão nova)', '`resolver` aceita e grava o porquê com "à mão: "', j({ r1, depois }))
  const r2 = await ate(['--chave', chave1, '--estado', 'documentada', '--porque', 'curto demais'])
  ok(r2.codigo === 1 && r2.json.ok === false && /20 a 400/.test(r2.json.erro) && D.lerRegistro(home, 'rein').get(chave1).estado === 'substituida', '`resolver` recusa o porquê com menos de 20 caracteres e não grava', j(r2))
  const r3 = await ate(['--chave', chave1, '--estado', 'documentada', '--porque', 'x'.repeat(401)])
  ok(r3.codigo === 1 && /20 a 400/.test(r3.json.erro), '`resolver` recusa o porquê com mais de 400 caracteres', j(r3))
  const r4 = await ate(['--chave', '22686|2026-12-21T12:00:00Z|ninguem', '--estado', 'documentada', '--porque', porqueBom])
  ok(r4.codigo === 1 && /chave desconhecida/.test(r4.json.erro) && r4.json.erro.includes(chave1) && r4.json.erro.includes(chave2) && /card 22686/.test(r4.json.erro), '`resolver` recusa chave que não existe e diz as chaves do mesmo card', j(r4))
  const r5 = await ate(['--chave', 'sem-card', '--estado', 'documentada', '--porque', porqueBom])
  ok(r5.codigo === 1 && /chave desconhecida/.test(r5.json.erro), '`resolver` recusa chave sem card sem inventar lista', j(r5))
  const r6 = await ate(['--chave', chave2, '--estado', 'proposta', '--porque', porqueBom])
  ok(r6.codigo === 1 && /estado inválido/.test(r6.json.erro) && D.lerRegistro(home, 'rein').get(chave2).estado === 'documentada', '`resolver` recusa estado que uma pessoa não dá', j(r6))
  const r7 = await chamar(['--chave', chave2, '--estado', 'documentada'])
  ok(r7.codigo === 2, '`resolver` sem `--porque` é erro de uso (2)', r7.saida)
  // Sem `--destino` o destino que o registro já tinha FICA: cada evento de estado regrava o destino, e zerá-lo tiraria a decisão da vistoria.
  D.marcar({ home, apelido: 'rein', chave: chave2, estado: 'documentada', destino: 'Repo:verdade/api.md', porque: 'passada', agora })
  const r8 = await ate(['--chave', chave2, '--estado', 'contestada', '--porque', porqueBom])
  ok(r8.codigo === 0 && D.lerRegistro(home, 'rein').get(chave2).estado === 'contestada', '`resolver` também aceita `contestada`', j(r8))
  ok(D.lerRegistro(home, 'rein').get(chave2).destino === 'Repo:verdade/api.md', '`resolver` sem `--destino` mantém o destino do registro', j(D.lerRegistro(home, 'rein').get(chave2)))
  const antesDosOutros = await D.executarCli(['relatorio', '--projeto', 'rein', '--home', home], {})
  ok(antesDosOutros.codigo === 0 && antesDosOutros.saida.includes('contestada: 1'), 'os comandos que já existiam seguem iguais (`relatorio` conta a contestada)', antesDosOutros.saida)
  // O arquivo é só de acréscimo: a resposta é um evento novo, nunca a linha reescrita.
  ok(linhasDoRegistro(home).length === 2 + 4, 'cada mudança de estado é uma linha nova (2 entradas + 4 eventos)', String(linhasDoRegistro(home).length))
}

console.log('\n[LOTE 1 (23/12): desfazer ruído] `resolver` devolve a `a-documentar` / `aguarda-implementacao` e aceita `--chaves-de`')
{
  const home = novoHome()
  const linha = (o) => `${JSON.stringify(o)}\n`
  const base = { v: 1, tipo: 'regra', peso: 'decisao', citacao: 'manter o DFeReferenciado por item', respondeA: null, porque: null, temImagem: false, texto: 'x', autor: 'Rogério Rein', resumo: 'Manter o DFeReferenciado por item', estado: 'a-documentar', card: '22700', em: '2026-12-21T12:00:00Z' }
  const ch = ['22700|2026-12-21T12:00:00Z|ana', '22700|2026-12-21T12:00:00Z|ana#2', '22700|2026-12-21T12:00:00Z|ana#3']
  writeFileSync(registro(home), ch.map((chave, i) => linha({ ...base, chave, ...(i ? { item: i + 1 } : {}) })).join(''))
  for (const chave of ch) D.marcar({ home, apelido: 'rein', chave, estado: 'precisa-de-pessoa', destino: null, porque: 'a espera não foi confirmada (sem veredito)', agora })
  const chamar = async (args) => {
    const r = await D.executarCli(['resolver', '--projeto', 'rein', '--home', home, ...args], { agora })
    return { ...r, json: JSON.parse(r.saida.trim().split('\n').pop()) }
  }
  const porqueBom = 'a passada mandou por engano: o card segue aberto, volta a esperar'
  const um = await chamar(['--chave', ch[0], '--estado', 'aguarda-implementacao', '--porque', porqueBom, '--destino', 'card 22700'])
  const e0 = D.lerRegistro(home, 'rein').get(ch[0])
  ok(um.codigo === 0 && e0.estado === 'aguarda-implementacao' && e0.porque === `à mão: ${porqueBom}` && e0.destino === 'card 22700', '`resolver` aceita `aguarda-implementacao` com o registro "à mão: "', j({ um, e0 }))
  const dois = await chamar(['--chave', ch[1], '--estado', 'a-documentar', '--porque', porqueBom])
  ok(dois.codigo === 0 && D.lerRegistro(home, 'rein').get(ch[1]).estado === 'a-documentar' && D.pendentes(home, 'rein').some((e) => e.chave === ch[1]), '`resolver` aceita `a-documentar` e a decisão volta à fila', j(dois))
  const curto = await chamar(['--chave', ch[2], '--estado', 'a-documentar', '--porque', 'curto'])
  ok(curto.codigo === 1 && /20 a 400/.test(curto.json.erro) && D.lerRegistro(home, 'rein').get(ch[2]).estado === 'precisa-de-pessoa', 'os estados novos têm as mesmas validações (porquê de 20 a 400)', j(curto))
  // --chaves-de: um arquivo com uma chave por linha (linha em branco e chave repetida não contam; a que não existe vai no resumo).
  const arq = join(home, 'chaves.txt')
  writeFileSync(arq, `${ch[1]}\n\n${ch[2]}\r\n${ch[2]}\nnao|existe|mesmo\n`)
  const lote = await chamar(['--chaves-de', arq, '--estado', 'aguarda-implementacao', '--porque', porqueBom, '--destino', 'card 22700'])
  ok(lote.json.estado === 'aguarda-implementacao' && JSON.stringify(lote.json.mudaram) === JSON.stringify([ch[1], ch[2]]) && JSON.stringify(lote.json.naoAchadas) === JSON.stringify(['nao|existe|mesmo']) && lote.codigo === 0 && lote.json.ok === true, '`--chaves-de` aplica o estado a várias e diz o que mudou e o que não achou', j(lote))
  ok(ch.every((k) => D.lerRegistro(home, 'rein').get(k).estado === 'aguarda-implementacao' && D.lerRegistro(home, 'rein').get(k).porque === `à mão: ${porqueBom}`), 'cada chave do arquivo ficou com o estado e o porquê "à mão: "', j([...D.lerRegistro(home, 'rein').values()].map((e) => e.estado)))
  const vazio = join(home, 'vazio.txt')
  writeFileSync(vazio, '\n\n')
  const v = await chamar(['--chaves-de', vazio, '--estado', 'a-documentar', '--porque', porqueBom])
  ok(v.codigo === 1 && /vazio/.test(v.json.erro), '`--chaves-de` com arquivo vazio é recusado', j(v))
  const nada = await chamar(['--chaves-de', join(home, 'nao-tem.txt'), '--estado', 'a-documentar', '--porque', porqueBom])
  ok(nada.codigo === 1 && /não consegui ler/.test(nada.json.erro), '`--chaves-de` com arquivo que não existe é recusado', j(nada))
  const os2 = await D.executarCli(['resolver', '--projeto', 'rein', '--home', home, '--chave', ch[0], '--chaves-de', arq, '--estado', 'a-documentar', '--porque', porqueBom], { agora })
  ok(os2.codigo === 1 && /OU/.test(os2.saida), '`--chave` junto com `--chaves-de` é recusado', os2.saida)
  const sem = await D.executarCli(['resolver', '--projeto', 'rein', '--home', home, '--estado', 'a-documentar', '--porque', porqueBom], { agora })
  ok(sem.codigo === 2, 'sem `--chave` nem `--chaves-de` é erro de uso (2)', sem.saida)
}

console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} FALHA(S).`)
process.exit(falhas === 0 ? 0 : 1)
