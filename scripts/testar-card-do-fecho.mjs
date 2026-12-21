#!/usr/bin/env node
/**
 * TESTE SECO do card do Azure no fim da atividade (21/12): `cardDaAtividade` (`src/main/atividades.ts`), o campo `card` que a casca `recebida`
 * traz e `assumirRecebida` preserva, e o passo `passoDoCardNoFecho` (`src/main/agentes/cardDoFecho.ts`) que `concluir_atividade` roda antes da
 * documentação. Sem modelo, sem rede, sem web: a leitura do card e o canal de pergunta são dublês.
 *
 * O que prova: card pelo campo e pelo título (um só número; ambíguo e curto demais não valem); sem card; leitura com sucesso (cópia gravada e
 * estado lido); projeto sem Azure; `card-desconhecido` do título (segue) e do campo (falha); falha + "Tentar de novo" com sucesso; falha +
 * "Seguir sem o card" (pendência, e a chamada seguinte não pergunta de novo); a pergunta sai SEM recomendação; a leitura passageira repete até 3
 * vezes; o passo nunca lança.
 *
 * Rode com `npm run test:card-do-fecho`.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'card-do-fecho-'))
const importar = async (entrada, nome) => {
  const saida = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: saida, logLevel: 'error' })
  return import(pathToFileURL(saida).href)
}
const A = await importar('src/main/atividades.ts', 'atividades.mjs')
const C = await importar('src/main/agentes/cardDoFecho.ts', 'card.mjs')
const raiz = mkdtempSync(join(tmpdir(), 'card-do-fecho-'))

let falhas = 0
function ok(condicao, descricao, detalhe = '') {
  if (condicao) console.log(`  OK   - ${descricao}`)
  else {
    falhas++
    console.log(`  FALHOU - ${descricao}${detalhe ? `\n         ${String(detalhe).replace(/\n/g, '\n         ')}` : ''}`)
  }
}

console.log('\n[1] cardDaAtividade')
{
  const card = (a) => A.cardDaAtividade({ titulo: 'T', ...a })
  ok(JSON.stringify(card({ card: 22460 })) === JSON.stringify({ card: 22460, origem: 'campo' }), 'o campo vale')
  ok(card({ card: 22460, titulo: 'Task 11111 outra' })?.card === 22460, 'o campo vence o título')
  ok(JSON.stringify(card({ titulo: 'Ajusta a tela (task 22460)' })) === JSON.stringify({ card: 22460, origem: 'titulo' }), 'task N no título')
  ok(card({ titulo: 'Tarefa #22460 do cliente' })?.card === 22460 && card({ titulo: 'Card 22460' })?.card === 22460 && card({ titulo: 'Cards 22460' })?.card === 22460, 'tarefa, card e "#" valem')
  ok(card({ titulo: 'Corrige #22460' })?.card === 22460, '"#N" solto vale')
  ok(card({ titulo: 'Task 22460 e a task 22460' })?.card === 22460, 'o mesmo número duas vezes é um só')
  ok(card({ titulo: 'Tasks 22460 e 22461' }) === null && card({ titulo: 'task 22460 e #22461' }) === null, 'dois números diferentes: ambíguo, null')
  ok(card({ titulo: 'Passo 12345 do plano' }) === null && card({ titulo: 'task 1234' }) === null && card({ titulo: 'tarefa 12' }) === null, 'sem a palavra, ou curto demais: null')
  ok(card({ titulo: 'Sem número nenhum' }) === null, 'sem número: null')
  ok(card({ card: 12, titulo: 'task 22460' })?.origem === 'titulo' && card({ card: 'abc', titulo: 'x' }) === null && card({ card: 1.5, titulo: 'x' }) === null, 'campo inválido não vale: cai no título')
}

console.log('\n[2] a casca `recebida` com `card` e o assumirRecebida')
{
  const home = mkdtempSync(join(raiz, 'home-'))
  const projeto = join(raiz, 'projeto')
  mkdirSync(join(projeto, '.IA'), { recursive: true })
  const slug = 'rein-2026-12-21-casca'
  const pasta = join(home, 'atividades', slug)
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ apelido: 'rein', slug, titulo: 'Pedido cru', objetivo: 'pedido do Jean', estado: 'recebida', fases: [], criadaEm: '2026-12-21T10:00:00.000Z', custoFasesUsd: 0, card: 22460, pasta }, null, 2))
  const svc = new A.AtividadeService({ home, projeto: { apelido: 'rein', pasta: projeto }, aoMudar: () => {} })
  ok(svc.obterAtiva()?.card === 22460, 'a casca lida do disco traz o card')
  const r = svc.iniciar('Ajusta a tela', 'Objetivo da Arquiteta')
  const gravada = JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8'))
  ok(r.ok && r.atividade?.slug === slug && r.atividade?.card === 22460 && gravada.card === 22460 && gravada.estado === 'spec', 'assumirRecebida preserva o card na atividade assumida e no atividade.json', JSON.stringify(gravada).slice(0, 300))
  ok(A.cardDaAtividade(gravada)?.origem === 'campo', 'e cardDaAtividade o acha pelo campo')
}

console.log('\n[3] o passo do fecho')
const retrato = (nome = 'retrato.md', texto = '# Card 22460\n\nDecisão de Maria: o desconto vale só para pessoa jurídica.\n') => {
  const pasta = mkdtempSync(join(raiz, 'web-'))
  const arquivo = join(pasta, nome)
  writeFileSync(arquivo, texto)
  return arquivo
}
const leituraOk = (extra = {}) => ({ ok: true, card: 22460, titulo: 'Desconto só para PJ', lidoEm: '2026-12-21T10:00:00.000Z', arquivo: retrato(), comentarios: 5, comentariosDeOutros: 3, anexos: { lidos: 2, naoLidos: [{ nome: 'a.zip', motivo: 'zip' }] }, leitura: 'completa', ...extra })
function montar({ atividade = { card: 22460, titulo: 'Ajusta o desconto' }, lerCard, respostas = [], semLerCard = false } = {}) {
  const pasta = mkdtempSync(join(raiz, 'ativ-'))
  const perguntas = []
  const registros = []
  let lidas = 0
  const deps = {
    apelido: 'rein',
    pasta,
    atividade,
    ...(semLerCard ? {} : { lerCard: async (apelido, card) => { lidas++; return lerCard(apelido, card, lidas) } }),
    perguntar: async (p) => {
      perguntas.push(p)
      const r = respostas.shift()
      if (r instanceof Error) throw r
      return { texto: r ?? 'Seguir sem o card' }
    },
    registrar: (titulo, texto) => registros.push(`${titulo}: ${texto}`),
    esperar: async () => {}
  }
  return { deps, pasta, perguntas, registros, lidas: () => lidas }
}
const pendencias = (pasta) => {
  try {
    return JSON.parse(readFileSync(join(pasta, 'pendencias.json'), 'utf8')).pendencias
  } catch {
    return []
  }
}

{
  const m = montar({ atividade: { titulo: 'Sem número' }, lerCard: () => leituraOk() })
  const r = await C.passoDoCardNoFecho(m.deps)
  const e = C.lerEstadoDoCard(m.pasta)
  ok(r.ok && m.lidas() === 0 && m.perguntas.length === 0 && e?.situacao === 'ausente' && /sem card do Azure/.test(e.motivo) && m.registros.some((x) => /sem card do Azure/.test(x)), 'sem card: segue, não lê, e fica registrado "sem card do Azure"', JSON.stringify([r, e, m.registros]))
}
{
  const m = montar({ semLerCard: true })
  const r = await C.passoDoCardNoFecho(m.deps)
  const e = C.lerEstadoDoCard(m.pasta)
  ok(r.ok && m.perguntas.length === 0 && e?.situacao === 'ausente' && /não está disponível nesta pista/.test(e.motivo) && m.registros.some((x) => /não está disponível nesta pista/.test(x)), 'sem `lerCard` (testes, simulação, instância): não roda e registra a linha da pista', JSON.stringify([r, e, m.registros]))
}
{
  const leitura = leituraOk()
  const m = montar({ lerCard: (apelido, card) => (apelido === 'rein' && card === 22460 ? leitura : { ok: false, codigo: 'x', mensagem: 'x' }) })
  const r = await C.passoDoCardNoFecho(m.deps)
  const e = C.lerEstadoDoCard(m.pasta)
  const copia = join(m.pasta, 'observacoes', 'card-22460.md')
  ok(r.ok && m.perguntas.length === 0 && e?.situacao === 'lido' && e.numero === 22460 && e.copia === 'observacoes/card-22460.md' && e.comentariosDeOutros === 3 && e.leitura === 'completa', 'leitura com sucesso: estado "lido" com os campos do contrato', JSON.stringify([r, e]))
  ok(existsSync(copia) && readFileSync(copia, 'utf8') === readFileSync(leitura.arquivo, 'utf8'), 'a cópia do retrato fica em observacoes/card-<id>.md, igual ao da web')
  ok(m.registros.some((x) => /card 22460 lido/.test(x)) && /Card do Azure/.test(r.linha), 'o resumo vai ao registro da atividade e à resposta')
  const secao = C.secaoDoCard(e)
  ok(secao.startsWith('## Card do Azure') && secao.includes(leitura.arquivo) && secao.includes('observacoes/card-22460.md') && secao.includes('a.zip (zip)'), 'a seção legível cita o retrato, a cópia e o anexo não lido', secao)
  const j = C.cardParaOJson(e)
  ok(j.numero === 22460 && j.copia === 'observacoes/card-22460.md' && j.comentariosDeOutros === 3 && j.anexos.lidos === 2 && j.ausente === undefined, 'o JSON do para-documentar leva número, cópia e contagens', JSON.stringify(j))
}
{
  const m = montar({ lerCard: () => leituraOk({ arquivo: '/nao/existe/retrato.md' }) })
  const r = await C.passoDoCardNoFecho(m.deps)
  const e = C.lerEstadoDoCard(m.pasta)
  ok(r.ok && e?.situacao === 'lido' && e.copia === null, 'retrato que não dá para copiar: a leitura vale, sem cópia')
}
for (const codigo of ['azure-desconectado', 'sem-itens']) {
  const m = montar({ lerCard: () => ({ ok: false, codigo, mensagem: 'sem Azure' }) })
  const r = await C.passoDoCardNoFecho(m.deps)
  const e = C.lerEstadoDoCard(m.pasta)
  ok(r.ok && m.perguntas.length === 0 && e?.situacao === 'ausente' && !e.seguiuSemCard && pendencias(m.pasta).length === 0, `projeto sem Azure (${codigo}): segue sem card, sem pergunta e sem pendência`, JSON.stringify([r, e]))
}
{
  const m = montar({ atividade: { titulo: 'Task 22460 do desconto' }, lerCard: () => ({ ok: false, codigo: 'card-desconhecido', mensagem: 'não existe neste projeto' }) })
  const r = await C.passoDoCardNoFecho(m.deps)
  const e = C.lerEstadoDoCard(m.pasta)
  ok(r.ok && m.perguntas.length === 0 && e?.situacao === 'ausente' && /do título/.test(e.motivo) && /não existe neste projeto/.test(e.motivo), 'card-desconhecido com o número do TÍTULO: segue sem card e diz o porquê', JSON.stringify([r, e]))
}
{
  const m = montar({ lerCard: () => ({ ok: false, codigo: 'card-desconhecido', mensagem: 'não existe neste projeto' }) })
  const r = await C.passoDoCardNoFecho(m.deps)
  ok(r.ok && m.perguntas.length === 1 && /22460/.test(m.perguntas[0].texto) && /não existe neste projeto/.test(m.perguntas[0].texto), 'card-desconhecido com o número do CAMPO: é falha, pergunta ao dono', JSON.stringify(m.perguntas))
}
{
  // falha, "Tentar de novo", sucesso
  const m = montar({ respostas: ['Tentar de novo'], lerCard: (_a, _c, n) => (n === 1 ? { ok: false, codigo: 'azure-fora', mensagem: 'o Azure não respondeu' } : leituraOk()) })
  const r = await C.passoDoCardNoFecho(m.deps)
  const p = m.perguntas[0]
  ok(r.ok && m.lidas() === 2 && m.perguntas.length === 1 && C.lerEstadoDoCard(m.pasta)?.situacao === 'lido' && pendencias(m.pasta).length === 0, 'falha, "Tentar de novo", sucesso: lê duas vezes, pergunta uma e não deixa pendência', JSON.stringify([r, m.lidas(), m.perguntas.length]))
  ok(p.tipo === 'pergunta' && !('recomendacao' in p) && !('prazoMs' in p), 'a pergunta é do tipo "pergunta" e sai SEM recomendação e SEM prazo (espera o dono)', JSON.stringify(p))
  ok(p.opcoes.length === 2 && p.opcoes[0].rotulo === 'Tentar de novo' && p.opcoes[1].rotulo === 'Seguir sem o card' && /22460/.test(p.texto) && /o Azure não respondeu/.test(p.texto) && /documentação desta atividade depende/.test(p.texto), 'texto e opções do cartão', p.texto)
}
{
  // "Tentar de novo" e falha de novo: pergunta outra vez
  const m = montar({ respostas: ['Tentar de novo', 'Seguir sem o card'], lerCard: () => ({ ok: false, codigo: 'azure-recusou', mensagem: 'o Azure recusou (401)' }) })
  const r = await C.passoDoCardNoFecho(m.deps)
  ok(r.ok && m.perguntas.length === 2 && m.lidas() === 2, 'falha de novo depois de "Tentar de novo": pergunta outra vez', JSON.stringify([r, m.perguntas.length, m.lidas()]))
}
{
  // falha, "Seguir sem o card"
  const m = montar({ respostas: ['Seguir sem o card'], lerCard: () => ({ ok: false, codigo: 'azure-fora', mensagem: 'o Azure não respondeu' }) })
  const r = await C.passoDoCardNoFecho(m.deps)
  const e = C.lerEstadoDoCard(m.pasta)
  const pend = pendencias(m.pasta)
  ok(r.ok && e?.situacao === 'ausente' && e.seguiuSemCard === true && e.numero === 22460, '"Seguir sem o card": estado ausente com a marca da escolha do dono', JSON.stringify([r, e]))
  ok(pend.length === 1 && /sem o card/i.test(pend[0].titulo) && /22460/.test(pend[0].motivo) && /sem o que o time escreveu/.test(pend[0].motivo), 'a pendência da atividade diz que a documentação saiu sem o card 22460', JSON.stringify(pend))
  ok(C.cardParaOJson(e).semCardPorEscolha === true && /seguir sem ele/.test(C.secaoDoCard(e)), 'o JSON e a seção marcam que foi por ordem do dono')
  // a chamada seguinte de concluir_atividade não pergunta de novo
  const m2 = { ...m.deps, perguntar: async () => { throw new Error('não podia perguntar de novo') }, lerCard: async () => { throw new Error('não podia ler de novo') } }
  const r2 = await C.passoDoCardNoFecho(m2)
  ok(r2.ok && pendencias(m.pasta).length === 1, 'segunda chamada depois do "Seguir sem o card": não pergunta, não lê e não duplica a pendência', JSON.stringify(r2))
}
{
  // leitura passageira: até 3 tentativas, sem perguntar
  const m = montar({ lerCard: (_a, _c, n) => (n < 3 ? { ok: false, codigo: 'leitura-incompleta-transitoria', mensagem: 'faltou um anexo' } : leituraOk()) })
  const r = await C.passoDoCardNoFecho(m.deps)
  ok(r.ok && m.lidas() === 3 && m.perguntas.length === 0 && C.lerEstadoDoCard(m.pasta)?.situacao === 'lido', 'leitura-incompleta-transitoria que passa na 3ª tentativa: lê e não pergunta', JSON.stringify([r, m.lidas()]))
  const m2 = montar({ respostas: ['Seguir sem o card'], lerCard: () => ({ ok: false, codigo: 'leitura-incompleta-transitoria', mensagem: 'faltou um anexo' }) })
  await C.passoDoCardNoFecho(m2.deps)
  ok(m2.lidas() === 3 && m2.perguntas.length === 1, 'leitura-incompleta-transitoria que não passa: 3 tentativas e depois pergunta', JSON.stringify([m2.lidas(), m2.perguntas.length]))
}
{
  // erro inesperado vira a mesma pergunta
  const m = montar({ respostas: ['Tentar de novo'], lerCard: (_a, _c, n) => { if (n === 1) throw new Error('rede caiu'); return leituraOk() } })
  const r = await C.passoDoCardNoFecho(m.deps)
  ok(r.ok && m.perguntas.length === 1 && /rede caiu/.test(m.perguntas[0].texto) && m.lidas() === 2, 'lerCard que lança vira a pergunta ao dono (e não derruba o passo)', JSON.stringify([r, m.perguntas.map((p) => p.texto)]))
}
{
  // nem perguntar dá: recusa que mantém a atividade travada, sem lançar
  const m = montar({ respostas: [new Error('canal fechado')], lerCard: () => ({ ok: false, codigo: 'azure-fora', mensagem: 'fora' }) })
  const r = await C.passoDoCardNoFecho(m.deps)
  ok(!r.ok && /canal fechado/.test(r.mensagem) && /continua aberta/.test(r.mensagem) && C.lerEstadoDoCard(m.pasta) === null, 'se nem a pergunta sai: o passo devolve recusa (atividade travada), nunca lança e nada é gravado', JSON.stringify(r))
}
{
  // resposta livre do dono que não diz "seguir sem": tenta de novo
  const m = montar({ respostas: ['pode tentar mais uma vez, o Azure estava lento'], lerCard: (_a, _c, n) => (n === 1 ? { ok: false, codigo: 'azure-fora', mensagem: 'fora' } : leituraOk()) })
  const r = await C.passoDoCardNoFecho(m.deps)
  ok(r.ok && m.lidas() === 2 && C.lerEstadoDoCard(m.pasta)?.situacao === 'lido', 'resposta livre que não manda seguir sem o card: lê de novo')
}

{
  // o dono (ou uma resposta de máquina) manda tentar sem parar e a leitura nunca volta: o passo não vira laço
  const m = montar({ respostas: Array(C.RODADAS_DE_PERGUNTA + 3).fill('Tentar de novo'), lerCard: () => ({ ok: false, codigo: 'azure-fora', mensagem: 'o Azure não respondeu' }) })
  const r = await C.passoDoCardNoFecho(m.deps)
  ok(!r.ok && m.perguntas.length === C.RODADAS_DE_PERGUNTA && /continua aberta/.test(r.mensagem) && /o Azure não respondeu/.test(r.mensagem) && C.lerEstadoDoCard(m.pasta) === null, 'leitura que nunca volta: para no teto de rodadas com recusa (atividade aberta), sem laço', JSON.stringify([r, m.perguntas.length]))
}

console.log(falhas ? `\nFALHOU: ${falhas} caso(s)` : '\nOK: o card do Azure é lido no fecho, falha trava a atividade até o dono responder, e nada documenta sem ele')
process.exit(falhas ? 1 : 0)
