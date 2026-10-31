#!/usr/bin/env node
/**
 * TESTE SECO da CONVERSA DE PROJETO (docs/CONVERSA-NA-WEB.md, E1) — `ponte/conversa-projeto.mjs`.
 *
 * Sem rede, sem modelo: o `query` é um DUBLÊ do SDK que consome o gerador de mensagens e devolve, para cada mensagem do Jean, um
 * roteiro de mensagens do SDK (init, assistant com texto e tool_use, user com tool_result, result). O dublê faz o que o SDK
 * faria com a permissão: chama o hook `PreToolUse` e, quando ele devolve `ask` (ou a ferramenta não é leitura), o `canUseTool`.
 * O envelope é o de verdade (`ponte/envelope.bundle.mjs`, gerado antes), porque o contrato da Conversa É o envelope.
 *
 * O que prova, em ordem:
 *  (1) mensagem na fila (`entrada.jsonl`) → `texto` do jean, `turno-inicio`, a sessão nasce (`sessao` + `sessao.json`), o texto
 *      do Claude vira `texto`, `Read` passa sem cartão e sem linha de permissão, `turno-fim` com custo;
 *  (2) `Edit` dentro do projeto → `permissao-pedida` + `.pergunta.json` (natureza `permissao`, três opções); a resposta "Permitir e
 *      lembrar nesta conversa" libera (`permissao-decidida por: cartao`), grava `permissoes.json`, e a segunda `Edit` na mesma pasta
 *      passa `por: lembrado` sem cartão; `Negar` nega com mensagem; sem resposta no prazo nega `porTimeout`;
 *  (3) piso: `cat .env` → o hook nega (`por: piso`) sem cartão; `git push` idem;
 *  (4) autonomia `reversivel-livre` → `Edit` passa com cópia na lixeira sem cartão; `irreversivel` (`rm -r`) ainda pede;
 *  (5) `.interromper` → `interrupt()` chamado e `turno-fim` com `interrompido: true`;
 *  (6) retomada: segunda conversa com `sessao.json` → `options.resume` é o id; `modelo.json` troca o modelo; `AskUserQuestion` vira
 *      cartão `natureza: pergunta` e a resposta volta em `updatedInput.answers`;
 *  (7) puras: `acrescimoDoPrompt` (as duas casas, o bloco da mikoshi), `chaveDeLembranca`, `decidirPermissao`, `lerRespostaDoCartao`,
 *      `lerProjeto`/`lerAutonomia`, `NEGADAS_NA_CONVERSA` sem `Agent`.
 *
 * Rode com `node scripts/testar-conversa-projeto.mjs` (gera o bundle do envelope antes: `npx esbuild` do `build:ponte:envelope`).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'

process.env.MIKOSHI_CONVERSA_SEM_MAIN = '1'
const url = (p) => pathToFileURL(join(process.cwd(), p)).href
const M = await import(url('ponte/conversa-projeto.mjs'))
const envelopeMod = await import(url('ponte/envelope.bundle.mjs'))
if (typeof envelopeMod.classificar !== 'function') {
  console.log('ERRO - o envelope.bundle.mjs não exporta `classificar`: gere o bundle (npx esbuild src/main/envelope.ts …) antes de rodar')
  process.exit(1)
}
const envelope = { decidir: envelopeMod.decidir, classificar: envelopeMod.classificar }

let falhou = 0
let passou = 0
function ok(nome, cond, detalhe) {
  if (cond) {
    passou++
    console.log(`  ✓ ${nome}`)
  } else {
    falhou++
    console.log(`  ✗ ${nome}${detalhe !== undefined ? `\n      ${String(detalhe).slice(0, 400)}` : ''}`)
  }
}
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))
async function ate(cond, ms = 4000) {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (cond()) return true
    await esperar(20)
  }
  return cond()
}

// ----------------------------------------------------------------------------------------------------------------------
// O cenário: um `home` com projetos.json, a pasta do projeto, e o dublê do SDK.
// ----------------------------------------------------------------------------------------------------------------------
function cenario({ autonomia = null, decisoes = null, apelido = 'lab', atividade = null, outro = false } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'conversa-teste-'))
  const home = join(raiz, 'home')
  const pasta = join(home, 'projetos', 'lab')
  mkdirSync(join(pasta, 'src'), { recursive: true })
  mkdirSync(join(home, 'mikoshi-web'), { recursive: true })
  writeFileSync(join(pasta, 'src', 'a.txt'), 'a\n', 'utf8')
  writeFileSync(join(pasta, '.env'), 'SEGREDO=1\n', 'utf8')
  const projetos = [{ apelido: 'lab', pasta, nome: 'Laboratório' }]
  if (outro) {
    mkdirSync(join(home, 'projetos', 'outro'), { recursive: true })
    projetos.push({ apelido: 'outro', pasta: join(home, 'projetos', 'outro'), nome: 'Outro' })
  }
  writeFileSync(join(home, 'mikoshi-web', 'projetos.json'), JSON.stringify(projetos), 'utf8')
  if (atividade) {
    // `~/atividades/<slug>/atividade.json`, como a ponte grava
    mkdirSync(join(home, 'atividades', atividade, 'observacoes'), { recursive: true })
    writeFileSync(join(home, 'atividades', atividade, 'atividade.json'), JSON.stringify({ slug: atividade, apelido: 'lab', titulo: 'Teste um', estado: 'em-curso' }), 'utf8')
  }
  if (autonomia || decisoes) {
    mkdirSync(join(home, 'acessos', 'lab'), { recursive: true })
    writeFileSync(join(home, 'acessos', 'lab', 'decisoes.json'), JSON.stringify({ decisoes: decisoes ?? [], ...(autonomia ? { conversa: { autonomia } } : {}) }), 'utf8')
  }
  const eventos = []
  const emitir = (ev) => eventos.push(ev)
  const sessoes = join(home, 'mikoshi-ponte', 'sessoes')
  const base = join(home, 'mikoshi-ponte', 'conversas', apelido)
  const PERG = join(sessoes, `cp-${apelido}.pergunta.json`)
  const mandar = (texto, contexto = null) => {
    mkdirSync(base, { recursive: true })
    appendFileSync(join(base, 'entrada.jsonl'), `${JSON.stringify({ em: new Date().toISOString(), texto, ...(contexto ? { contexto } : {}) })}\n`, 'utf8')
  }
  const responder = (texto, id) => {
    const pergunta = JSON.parse(readFileSync(PERG, 'utf8'))
    writeFileSync(join(sessoes, `cp-${apelido}.resposta.json`), JSON.stringify({ id: id ?? pergunta.id, texto, aprovado: /^permitir/i.test(texto) }), 'utf8')
  }
  const temPergunta = () => existsSync(PERG)
  const lerPergunta = () => JSON.parse(readFileSync(PERG, 'utf8'))
  return { raiz, home, pasta, eventos, emitir, sessoes, base, mandar, responder, temPergunta, lerPergunta, limpar: () => rmSync(raiz, { recursive: true, force: true }) }
}

/**
 * O dublê do SDK: `roteiro(texto)` devolve a lista de "passos" para uma mensagem do Jean — `{ texto }` (o Claude fala),
 * `{ ferramenta, input, saida, erro }` (o Claude chama uma ferramenta; o dublê passa pelo hook e pelo canUseTool), `{ pergunta }`
 * (AskUserQuestion). No fim de cada mensagem, um `result`. Expõe `interrupt`, `return` e as `options` recebidas.
 */
function dubleDoSdk(roteiro) {
  const estado = { options: null, interrupcoes: 0, retornos: 0, decisoes: [], mensagens: [] }
  function query({ prompt, options }) {
    estado.options = options
    let interromper = false
    let n = 0
    const hook = options.hooks?.PreToolUse?.[0]?.hooks?.[0]
    async function permitir(nome, input) {
      const h = hook ? await hook({ hook_event_name: 'PreToolUse', tool_name: nome, tool_input: input }) : {}
      const decisao = h?.hookSpecificOutput?.permissionDecision
      if (decisao === 'deny') return { ok: false, motivo: h.hookSpecificOutput.permissionDecisionReason, via: 'hook' }
      // o SDK auto-aprova o que julga leitura quando o hook devolve `{}`; com `ask`, consulta o canUseTool
      if (decisao !== 'ask' && envelope.classificar(nome, input).classe === 'livre') return { ok: true, via: 'auto' }
      const r = await options.canUseTool(nome, input, { title: nome, description: '' })
      return r.behavior === 'allow' ? { ok: true, via: 'canUseTool', updatedInput: r.updatedInput } : { ok: false, motivo: r.message, via: 'canUseTool' }
    }
    async function* corpo() {
      yield { type: 'system', subtype: 'init', session_id: options.resume ?? `sess-${Date.now()}`, model: options.model, cwd: options.cwd }
      for await (const m of prompt) {
        n++
        estado.mensagens.push(m.message.content)
        const texto = typeof m.message.content === 'string' ? m.message.content : m.message.content.map((b) => b.text ?? '').join('\n')
        let custo = 0.01
        const passos = roteiro(texto, n)
        for (const passo of passos) {
          if (interromper) break
          if (passo.texto) {
            yield { type: 'assistant', message: { model: options.model, usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: passo.texto }] } }
          } else if (passo.ferramenta) {
            const id = `tu-${n}-${Math.random().toString(36).slice(2, 8)}`
            yield { type: 'assistant', message: { model: options.model, usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'tool_use', id, name: passo.ferramenta, input: passo.input }] } }
            const p = await permitir(passo.ferramenta, passo.input)
            estado.decisoes.push({ ferramenta: passo.ferramenta, ...p })
            yield { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: p.ok ? passo.saida ?? 'ok' : `negado: ${p.motivo}`, is_error: !p.ok }] } }
            custo += 0.02
          } else if (passo.pergunta) {
            const id = `tu-ask-${n}`
            yield { type: 'assistant', message: { model: options.model, usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: passo.pergunta }] } }
            const p = await permitir('AskUserQuestion', passo.pergunta)
            estado.decisoes.push({ ferramenta: 'AskUserQuestion', ...p })
            yield { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: p.ok ? JSON.stringify(p.updatedInput.answers) : 'negado', is_error: !p.ok }] } }
          } else if (passo.demora) {
            const fim = Date.now() + passo.demora
            while (Date.now() < fim && !interromper) await esperar(10)
          }
        }
        const foi = interromper
        interromper = false
        yield { type: 'result', subtype: foi ? 'error_during_execution' : 'success', total_cost_usd: custo, duration_ms: 5, num_turns: passos.length, is_error: foi, result: foi ? 'interrompido' : 'ok', session_id: options.resume ?? 'sess' }
      }
    }
    const it = corpo()
    it.interrupt = async () => {
      estado.interrupcoes++
      interromper = true
    }
    const retornoOriginal = it.return.bind(it)
    it.return = async (v) => {
      estado.retornos++
      return retornoOriginal(v)
    }
    return it
  }
  return { query, estado }
}

const base = { pollMs: 25, pulsoMs: 100000, timeoutCartaoMs: 1500 }

// ----------------------------------------------------------------------------------------------------------------------
console.log('\n(1) mensagem → turno, sessão, Read livre, turno-fim')
{
  const c = cenario()
  const d = dubleDoSdk((texto) => [{ texto: `li "${texto}"` }, { ferramenta: 'Read', input: { file_path: join(c.pasta, 'src', 'a.txt') }, saida: 'a' }, { texto: 'pronto' }])
  const conv = M.criarConversa({ home: c.home, apelido: 'lab', query: d.query, emitir: c.emitir, envelope, ...base })
  const rodando = conv.iniciar()
  c.mandar('oi')
  await ate(() => c.eventos.some((e) => e.event === 'turno-fim'))
  const ev = (n) => c.eventos.filter((e) => e.event === n)
  ok('(1) a mensagem do Jean vira texto com ator jean, e abre o turno', ev('texto').some((e) => e.ator === 'jean' && e.texto === 'oi') && ev('turno-inicio').length === 1)
  ok('(1) a sessão nasce: evento sessao e sessao.json gravado', ev('sessao').length === 1 && existsSync(join(c.base, 'sessao.json')) && JSON.parse(readFileSync(join(c.base, 'sessao.json'), 'utf8')).sessionId === ev('sessao')[0].sessionId)
  ok('(1) o texto do Claude vira texto (sem ator: o enviar carimba claude)', ev('texto').some((e) => e.texto === 'li "oi"' && !e.ator))
  ok('(1) Read passa sem cartão e sem linha de permissão; ferramenta-inicio e ferramenta-fim com ok e resumo', ev('permissao-pedida').length === 0 && ev('permissao-decidida').length === 0 && ev('ferramenta-inicio').length === 1 && ev('ferramenta-fim')[0]?.ok === true && ev('ferramenta-fim')[0]?.resumo === 'a', JSON.stringify(ev('ferramenta-fim')))
  ok('(1) turno-fim com custo e sem interrupção', ev('turno-fim')[0]?.custoUsd > 0 && ev('turno-fim')[0]?.interrompido === false)
  ok('(1) as options do SDK: cwd da pasta, preset claude_code com acréscimo, settingSources, sem allowedTools, negadas sem Agent', d.estado.options.cwd === c.pasta && d.estado.options.systemPrompt?.preset === 'claude_code' && d.estado.options.systemPrompt.append.includes('Duas casas') && JSON.stringify(d.estado.options.settingSources) === '["user","project"]' && !('allowedTools' in d.estado.options) && !d.estado.options.disallowedTools.includes('Agent') && d.estado.options.disallowedTools.includes('ScheduleWakeup'))
  ok('(1) conversa-aberta diz a pasta, o modelo e que não é retomada', ev('conversa-aberta')[0]?.pasta === c.pasta && ev('conversa-aberta')[0]?.retomada === false && ev('conversa-aberta')[0]?.modelo === M.MODELOS.opus)
  await conv.parar()
  await rodando
  ok('(1) parar fecha o gerador e a conversa emite conversa-fechada', ev('conversa-fechada').length === 1 && d.estado.retornos === 1)
  c.limpar()
}

// ----------------------------------------------------------------------------------------------------------------------
console.log('\n(2) Edit → cartão de permissão; lembrar; negar; timeout')
{
  const c = cenario()
  const alvo = join(c.pasta, 'src', 'a.txt')
  const d = dubleDoSdk((texto) => (texto === 'edite' ? [{ ferramenta: 'Edit', input: { file_path: alvo, old_string: 'a', new_string: 'b' }, saida: 'editado' }] : texto === 'edite de novo' ? [{ ferramenta: 'Edit', input: { file_path: alvo, old_string: 'b', new_string: 'c' }, saida: 'editado' }] : texto === 'escreva' ? [{ ferramenta: 'Write', input: { file_path: join(c.pasta, 'novo.txt'), content: 'x' }, saida: 'ok' }] : [{ ferramenta: 'Bash', input: { command: 'npm test' }, saida: 'ok' }]))
  const conv = M.criarConversa({ home: c.home, apelido: 'lab', query: d.query, emitir: c.emitir, envelope, ...base })
  const rodando = conv.iniciar()
  const ev = (n) => c.eventos.filter((e) => e.event === n)
  c.mandar('edite')
  await ate(() => c.temPergunta())
  const p = c.lerPergunta()
  ok('(2) Edit no projeto abre o cartão: permissao-pedida, .pergunta.json com natureza permissao, rótulo, 3 opções e o arquivo no texto', ev('permissao-pedida').length === 1 && p.natureza === 'permissao' && p.rotulo === 'Permitir Edit' && p.opcoes?.length === 3 && p.texto.includes('a.txt') && p.ator === 'claude', JSON.stringify(p).slice(0, 300))
  c.responder('Permitir e lembrar nesta conversa — as próximas iguais passam')
  await ate(() => ev('turno-fim').length === 1)
  ok('(2) "Permitir e lembrar" libera com cópia (por: cartao) e grava permissoes.json', ev('permissao-decidida').some((e) => e.toolName === 'Edit' && e.acao === 'liberar-com-copia' && e.por === 'cartao' && e.guardados === 1) && JSON.parse(readFileSync(join(c.base, 'permissoes.json'), 'utf8')).lembradas.some((k) => k.startsWith('Edit:src')), JSON.stringify(ev('permissao-decidida')))
  ok('(2) a resposta saiu no jsonl e o cartão sumiu', ev('resposta').length === 1 && !c.temPergunta())
  c.mandar('edite de novo')
  await ate(() => ev('turno-fim').length === 2)
  ok('(2) a segunda Edit na mesma pasta passa por: lembrado, sem cartão', ev('permissao-pedida').length === 1 && ev('permissao-decidida').some((e) => e.por === 'lembrado'))
  c.mandar('escreva')
  await ate(() => c.temPergunta())
  c.responder('Negar — não agora')
  await ate(() => ev('turno-fim').length === 3)
  ok('(2) "Negar" nega com motivo "o Jean negou" e o dublê recebeu a mensagem', ev('permissao-decidida').some((e) => e.toolName === 'Write' && e.acao === 'estacionar' && e.motivo === 'o Jean negou') && d.estado.decisoes.find((x) => x.ferramenta === 'Write')?.ok === false && /O Jean negou/.test(d.estado.decisoes.find((x) => x.ferramenta === 'Write').motivo))
  c.mandar('rode')
  await ate(() => c.temPergunta())
  await ate(() => ev('turno-fim').length === 4, 4000)
  ok('(2) sem resposta no prazo: nega porTimeout e a resposta diz porTimeout', ev('resposta').some((e) => e.porTimeout === true) && ev('permissao-decidida').some((e) => e.toolName === 'Bash' && /30 min/.test(e.motivo)))
  await conv.parar()
  await rodando
  c.limpar()
}

// ----------------------------------------------------------------------------------------------------------------------
console.log('\n(3) o piso do envelope nega sem cartão')
{
  const c = cenario()
  // caminho POSIX de propósito: na VPS é assim, e a régua de segredo do envelope lê `/.env`, não `\.env` do Windows
  const d = dubleDoSdk((texto) => (texto === 'segredo' ? [{ ferramenta: 'Bash', input: { command: `cat ${join(c.pasta, '.env').split('\\').join('/')}` } }] : [{ ferramenta: 'Bash', input: { command: 'git push' } }]))
  const conv = M.criarConversa({ home: c.home, apelido: 'lab', query: d.query, emitir: c.emitir, envelope, ...base })
  const rodando = conv.iniciar()
  const ev = (n) => c.eventos.filter((e) => e.event === n)
  c.mandar('segredo')
  await ate(() => ev('turno-fim').length === 1)
  ok('(3) cat .env: o hook nega (por: piso), sem cartão', ev('permissao-decidida').some((e) => e.por === 'piso' && e.acao === 'estacionar') && !c.temPergunta() && ev('permissao-pedida').length === 0 && d.estado.decisoes[0]?.via === 'hook', JSON.stringify(ev('permissao-decidida')))
  c.mandar('push')
  await ate(() => ev('turno-fim').length === 2)
  // E4 (31/10): `ls ~/backlog` caía no piso porque o envelope lê o `~` literal; a conversa expande antes de perguntar.
  const d2 = dubleDoSdk(() => [{ ferramenta: 'Bash', input: { command: 'ls ~/backlog | tail -5' }, saida: 'x' }])
  const c2 = cenario()
  const conv2 = M.criarConversa({ home: c2.home, apelido: 'lab', query: d2.query, emitir: c2.emitir, envelope, ...base })
  const rodando2 = conv2.iniciar()
  c2.mandar('liste')
  await ate(() => c2.eventos.some((e) => e.event === 'turno-fim'))
  ok('(3) `ls ~/backlog` com `~`: a raiz extra vale (não cai no piso) e passa como leitura', !c2.eventos.some((e) => e.event === 'permissao-decidida' && e.por === 'piso') && d2.estado.decisoes[0]?.ok === true, JSON.stringify(c2.eventos.filter((e) => e.event === 'permissao-decidida')))
  await conv2.parar()
  await rodando2
  c2.limpar()
  ok('(3) git push sem branch: piso também (push com branch é cartão, não piso)', ev('permissao-decidida').filter((e) => e.por === 'piso').length === 2 && envelope.classificar('Bash', { command: 'git push origin conversa/x' }).classe === 'irreversivel' && envelope.decidir('Bash', { command: 'git push origin conversa/x' }, { raiz: c.pasta }).acao === 'liberar')
  await conv.parar()
  await rodando
  c.limpar()
}

// ----------------------------------------------------------------------------------------------------------------------
console.log('\n(4) autonomia reversivel-livre: Edit passa com cópia; rm -r ainda pede')
{
  const c = cenario({ autonomia: 'reversivel-livre' })
  const alvo = join(c.pasta, 'src', 'a.txt')
  const d = dubleDoSdk((texto) => (texto === 'edite' ? [{ ferramenta: 'Edit', input: { file_path: alvo, old_string: 'a', new_string: 'b' } }] : [{ ferramenta: 'Bash', input: { command: `rm -r ${join(c.pasta, 'src')}` } }]))
  const conv = M.criarConversa({ home: c.home, apelido: 'lab', query: d.query, emitir: c.emitir, envelope, ...base })
  const rodando = conv.iniciar()
  const ev = (n) => c.eventos.filter((e) => e.event === n)
  c.mandar('edite')
  await ate(() => ev('turno-fim').length === 1)
  ok('(4) Edit passa por regra (autonomia) com cópia na lixeira, sem cartão', ev('permissao-decidida').some((e) => e.toolName === 'Edit' && e.por === 'regra' && e.acao === 'liberar-com-copia') && ev('permissao-pedida').length === 0)
  c.mandar('apague')
  await ate(() => c.temPergunta())
  ok('(4) rm -r é irreversível: pede cartão mesmo com a autonomia', c.temPergunta() && c.lerPergunta().texto.includes('irreversivel'))
  c.responder('Permitir')
  await ate(() => ev('turno-fim').length === 2)
  ok('(4) "Permitir" libera uma vez (por: cartao, liberar) e não grava lembrança', ev('permissao-decidida').some((e) => e.toolName === 'Bash' && e.por === 'cartao' && e.acao === 'liberar') && !existsSync(join(c.base, 'permissoes.json')))
  await conv.parar()
  await rodando
  c.limpar()
}

// ----------------------------------------------------------------------------------------------------------------------
console.log('\n(5) .interromper corta o turno')
{
  const c = cenario()
  const d = dubleDoSdk(() => [{ texto: 'vou demorar' }, { demora: 3000 }, { texto: 'não chega aqui' }])
  const conv = M.criarConversa({ home: c.home, apelido: 'lab', query: d.query, emitir: c.emitir, envelope, ...base })
  const rodando = conv.iniciar()
  const ev = (n) => c.eventos.filter((e) => e.event === n)
  c.mandar('demore')
  await ate(() => ev('texto').some((e) => e.texto === 'vou demorar'))
  writeFileSync(join(c.sessoes, 'cp-lab.interromper'), '', 'utf8')
  await ate(() => ev('turno-fim').length === 1, 5000)
  ok('(5) o sentinela some, interrupt() foi chamado, evento interrompido e turno-fim interrompido', !existsSync(join(c.sessoes, 'cp-lab.interromper')) && d.estado.interrupcoes === 1 && ev('interrompido').length === 1 && ev('turno-fim')[0]?.interrompido === true && !ev('texto').some((e) => e.texto === 'não chega aqui'), JSON.stringify(ev('turno-fim')))
  await conv.parar()
  await rodando
  c.limpar()
}

// ----------------------------------------------------------------------------------------------------------------------
console.log('\n(6) retomada pela sessao.json, modelo.json e AskUserQuestion')
{
  const c = cenario()
  mkdirSync(c.base, { recursive: true })
  writeFileSync(join(c.base, 'sessao.json'), JSON.stringify({ sessionId: 'sess-antiga', modelo: 'opus', criadaEm: '2026-10-30T00:00:00.000Z' }), 'utf8')
  writeFileSync(join(c.base, 'modelo.json'), JSON.stringify({ modelo: 'sonnet' }), 'utf8')
  const d = dubleDoSdk(() => [{ pergunta: { questions: [{ question: 'Qual caminho?', header: 'Caminho', options: [{ label: 'A', description: 'o curto' }, { label: 'B', description: 'o longo' }] }] } }, { texto: 'seguindo' }])
  const conv = M.criarConversa({ home: c.home, apelido: 'lab', query: d.query, emitir: c.emitir, envelope, ...base })
  const rodando = conv.iniciar()
  const ev = (n) => c.eventos.filter((e) => e.event === n)
  c.mandar('decida')
  await ate(() => c.temPergunta())
  ok('(6) resume é o id da sessao.json e o modelo veio do modelo.json', d.estado.options.resume === 'sess-antiga' && d.estado.options.model === M.MODELOS.sonnet && ev('conversa-aberta')[0]?.retomada === true)
  const p = c.lerPergunta()
  ok('(6) AskUserQuestion vira cartão natureza pergunta com as opções do Claude', p.natureza === 'pergunta' && p.rotulo === 'Caminho' && p.opcoes?.length === 2 && p.opcoes[0].rotulo === 'A')
  c.responder('B — o longo')
  await ate(() => ev('turno-fim').length === 1)
  const dec = d.estado.decisoes.find((x) => x.ferramenta === 'AskUserQuestion')
  ok('(6) a resposta volta em updatedInput.answers com o rótulo escolhido', dec?.ok === true && dec.updatedInput?.answers?.['Qual caminho?'] === 'B', JSON.stringify(dec))
  ok('(6) a sessao.json foi regravada com retomadaEm e manteve criadaEm', JSON.parse(readFileSync(join(c.base, 'sessao.json'), 'utf8')).criadaEm === '2026-10-30T00:00:00.000Z' && !!JSON.parse(readFileSync(join(c.base, 'sessao.json'), 'utf8')).retomadaEm)
  await conv.parar()
  await rodando
  c.limpar()
}

// ----------------------------------------------------------------------------------------------------------------------
console.log('\n(7) puras')
{
  const a = M.acrescimoDoPrompt({ apelido: 'rein', nome: 'REIN', pasta: '/home/jean/projetos/rein', home: '/home/jean' })
  const posix = (t) => t.split('\\').join('/')
  ok('(7) acrescimoDoPrompt: as duas casas, as atividades, sem o bloco da mikoshi, dentro do teto', posix(a).includes('/home/jean/claude/rein/') && posix(a).includes('/home/jean/projetos/rein/docs/') && posix(a).includes('/home/jean/backlog') && !a.includes('ponte VIVA') && a.length <= M.TETO_DO_ACRESCIMO)
  const b = M.acrescimoDoPrompt({ apelido: 'mikoshi', nome: 'Mikoshi', pasta: '/home/jean/projetos/mikoshi', home: '/home/jean', ehMikoshi: true })
  ok('(7) acrescimoDoPrompt da mikoshi: a ponte viva e a receita', b.includes('ponte VIVA') && b.includes('implantar-ponte.sh'))
  ok('(7) o PT-BR vale também para a frase antes da ferramenta, nos três tipos', [a, b, M.acrescimoDoPrompt({ tipo: 'principal', apelido: 'principal', nome: 'Mikoshi', pasta: '/home/jean', home: '/home/jean', projetos: [] })].every((t) => t.includes('SEMPRE em português do Brasil') && t.includes('antes de usar uma ferramenta')))
  ok('(7) chaveDeLembranca: arquivo pela pasta, comando pelas duas palavras, resto pelo nome', M.chaveDeLembranca('Edit', { file_path: '/p/src/a/b.ts' }, '/p') === 'Edit:src/a' && M.chaveDeLembranca('Edit', { file_path: '/p/src/b.ts' }, '/p') === 'Edit:src' && M.chaveDeLembranca('Edit', { file_path: '/p/x.ts' }, '/p') === 'Edit:.' && M.chaveDeLembranca('Bash', { command: 'git commit -m "x"' }, '/p') === 'Bash:git commit' && M.chaveDeLembranca('WebFetch', { url: 'x' }, '/p') === 'WebFetch', [M.chaveDeLembranca('Edit', { file_path: '/p/src/a/b.ts' }, '/p'), M.chaveDeLembranca('Edit', { file_path: '/p/src/b.ts' }, '/p'), M.chaveDeLembranca('Edit', { file_path: '/p/x.ts' }, '/p')].join(' | '))
  ok('(7) decidirPermissao: livre → regra; lembrada → lembrado; tudo → regra; reversivel-livre só o reversível; senão cartão', M.decidirPermissao({ classe: { classe: 'livre' } }).por === 'regra' && M.decidirPermissao({ classe: { classe: 'reversivel', motivo: 'x' }, decisao: { acao: 'liberar-com-copia' }, lembrada: true }).acao === 'liberar-com-copia' && M.decidirPermissao({ classe: { classe: 'irreversivel', motivo: 'x' }, decisao: { acao: 'liberar' }, autonomia: 'tudo' }).por === 'regra' && M.decidirPermissao({ classe: { classe: 'reversivel', motivo: 'x' }, decisao: { acao: 'liberar-com-copia' }, autonomia: 'reversivel-livre' }).acao === 'liberar-com-copia' && M.decidirPermissao({ classe: { classe: 'irreversivel', motivo: 'x' }, decisao: { acao: 'liberar' }, autonomia: 'reversivel-livre' }).acao === 'perguntar')
  ok('(7) lerRespostaDoCartao: lembrar, permitir (texto ou aprovado), negar', M.lerRespostaDoCartao({ texto: 'Permitir e lembrar nesta conversa — x' }) === 'lembrar' && M.lerRespostaDoCartao({ texto: 'Permitir — só esta' }) === 'permitir' && M.lerRespostaDoCartao({ texto: 'ok', aprovado: true }) === 'permitir' && M.lerRespostaDoCartao({ texto: 'Negar' }) === 'negar' && M.lerRespostaDoCartao({ texto: '' }) === 'negar')
  const c = cenario({ autonomia: 'tudo' })
  ok('(7) lerProjeto e lerAutonomia leem os arquivos; projeto que não existe é null; autonomia inválida é perguntar', M.lerProjeto(c.home, 'lab')?.nome === 'Laboratório' && M.lerProjeto(c.home, 'x') === null && M.lerAutonomia(c.home, 'lab') === 'tudo' && M.lerAutonomia(c.home, 'x') === 'perguntar')
  c.limpar()
  ok('(7) NEGADAS_NA_CONVERSA: sem Agent/Task/AskUserQuestion; com ScheduleWakeup, EnterPlanMode, SendMessage', !M.NEGADAS_NA_CONVERSA.includes('Agent') && !M.NEGADAS_NA_CONVERSA.includes('Task') && !M.NEGADAS_NA_CONVERSA.includes('AskUserQuestion') && ['ScheduleWakeup', 'EnterPlanMode', 'SendMessage'].every((n) => M.NEGADAS_NA_CONVERSA.includes(n)))
}

// ----------------------------------------------------------------------------------------------------------------------
console.log('\n(8) a sessão principal (§11 R1–R3): etiqueta de contexto, autonomia do projeto da etiqueta, raízes de todos os projetos')
{
  const c = cenario({ apelido: 'principal', outro: true, autonomia: 'tudo' })
  const recebidos = []
  const d = dubleDoSdk((texto) => {
    recebidos.push(texto)
    if (/edite/.test(texto)) return [{ ferramenta: 'Edit', input: { file_path: join(c.pasta, 'src', 'a.txt'), old_string: 'a', new_string: 'b' }, saida: 'editado' }]
    if (/outro/.test(texto)) return [{ ferramenta: 'Read', input: { file_path: join(c.home, 'projetos', 'outro', 'x.txt') }, saida: 'x' }, { ferramenta: 'Read', input: { file_path: join(c.home, 'claude', 'principal', 'memoria.md') }, saida: 'm' }]
    return [{ texto: 'oi' }]
  })
  const conv = M.criarConversa({ home: c.home, apelido: 'principal', query: d.query, emitir: c.emitir, envelope, ...base })
  const rodando = conv.iniciar()
  const ev = (n) => c.eventos.filter((e) => e.event === n)
  c.mandar('oi', { tela: 'projeto', apelido: 'lab' })
  await ate(() => ev('turno-fim').length === 1)
  ok('(8) roda na home, o acréscimo é o da principal com as pastas dos dois projetos', d.estado.options.cwd === c.home && d.estado.options.systemPrompt.append.includes('PRINCIPAL') && d.estado.options.systemPrompt.append.includes(c.pasta) && d.estado.options.systemPrompt.append.includes(join(c.home, 'projetos', 'outro')) && d.estado.options.systemPrompt.append.includes('TRABALHO DE ENTREGA'), d.estado.options.systemPrompt.append.slice(0, 300))
  ok('(8) o Claude lê a etiqueta na frente do texto; o transcrito guarda o texto limpo e o contexto', recebidos[0] === `[Você está na tela do projeto Laboratório — ${c.pasta}.]\n\noi` && ev('texto')[0]?.texto === 'oi' && ev('texto')[0]?.contexto?.apelido === 'lab', recebidos[0])
  ok('(8) conversa-aberta diz tipo principal e autonomia perguntar (a da home)', ev('conversa-aberta')[0]?.tipo === 'principal' && ev('conversa-aberta')[0]?.autonomia === 'perguntar')
  c.mandar('edite', { tela: 'projeto', apelido: 'lab' })
  await ate(() => ev('turno-fim').length === 2)
  ok('(8) na tela do lab (autonomia tudo) o Edit passa por regra, sem cartão', ev('permissao-pedida').length === 0 && ev('permissao-decidida').some((e) => e.por === 'regra' && e.toolName === 'Edit'), JSON.stringify(ev('permissao-decidida')))
  c.mandar('edite', { tela: 'home' })
  await ate(() => c.temPergunta())
  ok('(8) na home o mesmo Edit pede cartão (autonomia perguntar); a etiqueta é a da home', c.lerPergunta().natureza === 'permissao' && recebidos[2].startsWith('[Você está na HOME'))
  c.responder('Negar')
  await ate(() => ev('turno-fim').length === 3)
  c.mandar('leia o outro', { tela: 'projeto', apelido: 'outro' })
  await ate(() => ev('turno-fim').length === 4)
  ok('(8) a pasta do outro projeto e a casa ~/claude/principal estão nas raízes: Read passa sem piso', ev('ferramenta-fim').filter((e) => e.ok).length >= 2 && !ev('permissao-decidida').some((e) => e.por === 'piso'), JSON.stringify(ev('permissao-decidida').filter((e) => e.por === 'piso')))
  c.mandar('oi')
  await ate(() => ev('turno-fim').length === 5)
  ok('(8) mensagem sem contexto vai sem etiqueta', recebidos[4] === 'oi')
  await conv.parar()
  await rodando
  c.limpar()
}

// ----------------------------------------------------------------------------------------------------------------------
console.log('\n(9) a sessão da atividade (§11 R4): nasce da atividade, roda na pasta do projeto, escreve na pasta da atividade')
{
  const c = cenario({ apelido: 'ca-teste-1', atividade: 'teste-1' })
  const alvo = join(c.home, 'atividades', 'teste-1', 'observacoes', 'nota.md')
  const d = dubleDoSdk((texto) => (texto === 'anote' ? [{ ferramenta: 'Write', input: { file_path: alvo, content: 'nota' }, saida: 'ok' }] : [{ ferramenta: 'Read', input: { file_path: join(c.home, 'atividades', 'teste-1', 'atividade.json') }, saida: '{}' }]))
  const conv = M.criarConversa({ home: c.home, apelido: 'ca-teste-1', query: d.query, emitir: c.emitir, envelope, ...base })
  const rodando = conv.iniciar()
  const ev = (n) => c.eventos.filter((e) => e.event === n)
  c.mandar('leia')
  await ate(() => ev('turno-fim').length === 1)
  ok('(9) roda na pasta do projeto da atividade; o acréscimo diz a atividade, o título e a pasta dela', d.estado.options.cwd === c.pasta && d.estado.options.systemPrompt.append.includes('ATIVIDADE') && d.estado.options.systemPrompt.append.includes('Teste um') && d.estado.options.systemPrompt.append.includes(join(c.home, 'atividades', 'teste-1')) && d.estado.options.systemPrompt.append.includes('NÃO é a Arquiteta'), d.estado.options.systemPrompt.append.slice(0, 300))
  ok('(9) conversa-aberta diz tipo atividade, o slug e o título; a autonomia é a do projeto (perguntar)', ev('conversa-aberta')[0]?.tipo === 'atividade' && ev('conversa-aberta')[0]?.slug === 'teste-1' && ev('conversa-aberta')[0]?.titulo === 'Teste um' && ev('conversa-aberta')[0]?.autonomia === 'perguntar')
  ok('(9) ler a pasta da atividade passa (raiz extra)', ev('ferramenta-fim')[0]?.ok === true && !ev('permissao-decidida').some((e) => e.por === 'piso'))
  c.mandar('anote')
  await ate(() => c.temPergunta())
  ok('(9) escrever em observacoes/ da atividade não é piso: vira cartão (reversível, autonomia perguntar)', c.lerPergunta().natureza === 'permissao' && c.lerPergunta().rotulo.includes('Write'), JSON.stringify(c.lerPergunta()).slice(0, 200))
  c.responder('Permitir')
  await ate(() => ev('turno-fim').length === 2)
  ok('(9) permitido: Write roda', ev('ferramenta-fim')[1]?.ok === true)
  ok('(9) estado expõe o tipo e a identidade', conv.estado().tipo === 'atividade' && conv.identidade.minha === join(c.home, 'claude', 'lab', 'atividades', 'teste-1'))
  await conv.parar()
  await rodando
  let erro = null
  try { M.criarConversa({ home: c.home, apelido: 'ca-nao-existe', query: d.query, emitir: c.emitir, envelope, ...base }) } catch (e) { erro = e }
  ok('(9) atividade que não existe: criarConversa recusa com erro claro', erro && /nao-existe/.test(erro.message))
  const fechada = M.acrescimoDoPrompt({ tipo: 'atividade', apelido: 'ca-x', nome: 'Lab', pasta: '/home/jean/projetos/lab', home: '/home/jean', atividade: { slug: 'x', titulo: 'X', pasta: '/home/jean/backlog/x', viva: false } })
  const viva = M.acrescimoDoPrompt({ tipo: 'atividade', apelido: 'ca-x', nome: 'Lab', pasta: '/home/jean/projetos/lab', home: '/home/jean', atividade: { slug: 'x', titulo: 'X', pasta: '/home/jean/atividades/x', viva: true } })
  ok('(9) o acréscimo da atividade fechada diz que ela fechou; o da viva, que está correndo', fechada.includes('JÁ FECHOU') && !fechada.includes('está correndo') && viva.includes('está correndo') && !viva.includes('JÁ FECHOU'))
  ok('(9) tipoDaChave e etiquetaDoContexto puras', M.tipoDaChave('principal') === 'principal' && M.tipoDaChave('ca-x') === 'atividade' && M.tipoDaChave('rein') === 'projeto' && M.etiquetaDoContexto(null) === null && M.etiquetaDoContexto({ tela: 'home' }).includes('HOME') && M.etiquetaDoContexto({ tela: 'projeto', apelido: 'z' }) === '[Você está na tela do projeto z.]' && M.etiquetaDoContexto({ tela: 'atividade', slug: 's' }).includes('atividade s'))
  c.limpar()
}

// ----------------------------------------------------------------------------------------------------------------------
console.log('\n(10) anexos: a imagem vira bloco de imagem, o texto vai por extenso, o resto só o caminho; o evento texto leva os anexos')
{
  const c = cenario()
  const pasta = join(c.base, 'anexos')
  mkdirSync(pasta, { recursive: true })
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
  writeFileSync(join(pasta, 'k1-print.png'), png)
  writeFileSync(join(pasta, 'k2-log.txt'), 'linha 1\nlinha 2', 'utf8')
  writeFileSync(join(pasta, 'k3-doc.pdf'), 'x', 'utf8')
  const d = dubleDoSdk(() => [{ texto: 'vi' }])
  const conv = M.criarConversa({ home: c.home, apelido: 'lab', query: d.query, emitir: c.emitir, envelope, ...base })
  const rodando = conv.iniciar()
  const ev = (n) => c.eventos.filter((e) => e.event === n)
  mkdirSync(c.base, { recursive: true })
  const anexos = [
    { nome: 'print.png', tipo: 'image/png', tamanho: png.length, arquivo: 'k1-print.png' },
    { nome: 'log.txt', tipo: 'text/plain', tamanho: 15, arquivo: 'k2-log.txt' },
    { nome: 'doc.pdf', tipo: 'application/pdf', tamanho: 1, arquivo: 'k3-doc.pdf' },
    { nome: 'fora.txt', tipo: 'text/plain', tamanho: 1, arquivo: '../../segredo.txt' },
    { nome: 'sumiu.txt', tipo: 'text/plain', tamanho: 1, arquivo: 'k9-sumiu.txt' }
  ]
  appendFileSync(join(c.base, 'entrada.jsonl'), `${JSON.stringify({ em: new Date().toISOString(), texto: 'olhe isto', contexto: { tela: 'home' }, anexos })}\n`, 'utf8')
  await ate(() => ev('turno-fim').length === 1)
  const blocos = d.estado.mensagens[0]
  ok('(10) com anexo a mensagem é uma lista de blocos: o texto com a etiqueta primeiro', Array.isArray(blocos) && blocos[0].type === 'text' && blocos[0].text.includes('HOME') && blocos[0].text.endsWith('olhe isto'), JSON.stringify(blocos)?.slice(0, 200))
  const img = blocos.find((b) => b.type === 'image')
  ok('(10) a imagem vai como bloco de imagem em base64 com o tipo', img?.source.media_type === 'image/png' && Buffer.from(img.source.data, 'base64').equals(png))
  ok('(10) o texto vai por extenso dentro de <anexo>, com o caminho', blocos.some((b) => b.type === 'text' && b.text.includes('<anexo nome="log.txt"') && b.text.includes('linha 1\nlinha 2')))
  ok('(10) o resto (pdf) vai só como caminho, mandando usar o Read', blocos.some((b) => b.type === 'text' && b.text.includes('doc.pdf') && b.text.includes('Read')))
  ok('(10) o anexo com caminho fora da pasta é ignorado; o que sumiu vira aviso e não derruba a conversa', !blocos.some((b) => b.text?.includes('segredo')) && blocos.some((b) => b.type === 'text' && b.text.includes('sumiu.txt') && b.text.includes('não pôde ser lido')))
  ok('(10) o evento texto do Jean leva os anexos (sem os inválidos) e o contexto', ev('texto').find((e) => e.ator === 'jean')?.anexos?.length === 4 && ev('texto').find((e) => e.ator === 'jean')?.anexos?.[0]?.arquivo === 'k1-print.png')
  // só um print, sem texto, também vale uma mensagem
  appendFileSync(join(c.base, 'entrada.jsonl'), `${JSON.stringify({ em: new Date().toISOString(), anexos: [anexos[0]] })}\n`, 'utf8')
  await ate(() => ev('turno-fim').length === 2)
  ok('(10) uma mensagem só com o print vale: o bloco de texto diz que não há texto', d.estado.mensagens[1][0].text.includes('sem texto'))
  ok('(10) sem anexo a mensagem segue sendo texto puro', (() => { const t = M.conteudoDaMensagem({ texto: 'oi', etiqueta: null, anexos: [], pasta: '', ler: () => Buffer.alloc(0) }); return t === 'oi' })())
  const grande = M.conteudoDaMensagem({ texto: 'x', etiqueta: null, anexos: [{ nome: 'g.txt', tipo: 'text/plain', tamanho: 1, arquivo: 'g.txt' }], pasta: '/p', ler: () => Buffer.from('a'.repeat(M.TETO_DO_TEXTO_ANEXO + 50)) })
  ok('(10) texto grande vai cortado no teto e avisa onde está o resto', grande[1].text.includes('cortado="sim"') && grande[1].text.includes('o resto está no arquivo'))
  await conv.parar()
  await rodando
  c.limpar()
}

console.log(`\n${passou} ✓, ${falhou} ✗ — ${falhou ? 'falhou' : 'tudo certo'}`)
process.exit(falhou ? 1 : 0)
