#!/usr/bin/env node
/**
 * TESTE SECO do G.12 — a memória do trabalho (docs/G12-MEMORIA-DO-TRABALHO.md).
 *
 * Seco: nenhum SSH de verdade, nenhuma sessão de modelo. `historicoProjeto.ts`
 * é função pura de propósito (nem `fs`, nem `child_process`) exatamente para
 * isto — bundlamos com esbuild (mesmo padrão de `testar-costura.mjs`) e
 * testamos o parser/formatador/validação direto, com fixtures que imitam a
 * saída bruta que `construirScriptHistorico` produziria contra a estrutura
 * real da VPS (conferida por SSH, só leitura, em 2026-09-10: pastas de
 * `~/backlog` sem `atividade.json`, algumas sem `historico.md`, e mais de uma
 * pasta viva com o mesmo apelido — sub-atividade "registrada" convivendo com
 * a viva de verdade).
 *
 * O que prova, em ordem:
 *  1. Parser: pasta sem atividade.json, historico.md ausente, mais de uma
 *     pasta em ~/atividades (só a que não é registrada/concluída/cancelada
 *     vira "viva"), ordem das concluídas pela data do slug (sem
 *     atividade.json) e por concluidaEm (com ele), `quantas`.
 *  2. Formatador: historico_do_projeto e o arquivo memoria/projetos/<apelido>.md.
 *  3. Validação de apelido/slug: aceita o de verdade, rejeita injeção e maiúscula.
 *  4. A seção PROJETOS do system prompt (agent.ts) — DKT (host "mikoshi") vira "a VPS".
 *  5. atualizarMemoriaDeTrabalho (memoriaTrabalho.ts): diário + o arquivo por
 *     projeto, com dublês de ProjetosService/MemoriaService/AuditLog — e que
 *     falha de SSH vira log, nunca exceção.
 *
 * Rode com `npm run test:memoria-trabalho`.
 */
import { buildSync } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'memoria-trabalho-'))

function bundlar(entrada, nome, externos = []) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: [...externos, ...EXTERNOS_DE_TESTE],
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const historico = await import(pathToFileURL(bundlar('src/main/historicoProjeto.ts', 'historico')).href)
const { atualizarMemoriaDeTrabalho } = await import(
  pathToFileURL(bundlar('src/main/memoriaTrabalho.ts', 'memoria-trabalho')).href
)
const { systemPrompt } = await import(
  pathToFileURL(bundlar('src/main/agent.ts', 'agent', ['@anthropic-ai/claude-agent-sdk'])).href
)

const {
  apelidoValido,
  slugValido,
  acharApelidoDoSlug,
  clamparQuantas,
  parsearSaidaHistorico,
  interpretarRegistro,
  interpretarHistoricoBruto,
  ordenarConcluidas,
  formatarHistoricoDoProjeto,
  formatarArquivoDeMemoriaDoProjeto,
  construirScriptLeituraAtividade,
  interpretarSaidaLeituraAtividade,
  truncarConteudoDeAtividade,
  construirScriptDocumentosAtividade,
  interpretarDocumentosAtividade,
  formatarDocumentosAtividade,
  formatarSecaoProjetos,
  primeiraFrase,
  // G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I) — "o que está mapeado".
  construirScriptHistorico,
  caminhoRemotoValido,
  interpretarRegistradas,
  extrairDividaSolta,
  resumirMotivo
} = historico

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

// --- Fixture: o mesmo protocolo de marcadores que construirScriptHistorico gera. ---
// Duplicado aqui de propósito (não importado do módulo): o teste prova que o
// PARSER entende o formato, não que ele concorda consigo mesmo.
const MARCA_PASTA = '#--MIKOSHI-PASTA--#'
const MARCA_JSON = '#--MIKOSHI-JSON--#'
const MARCA_HIST = '#--MIKOSHI-HIST--#'
const MARCA_FIM = '#--MIKOSHI-FIM--#'
const MARCA_BACKLOG = '#--MIKOSHI-BACKLOG--#'
// G.17 §I: o terceiro marcador — o `.IA/state/backlog.md` cru.
const MARCA_BACKLOG_IA = '#--MIKOSHI-BACKLOG-IA--#'

function registro(pasta, jsonTexto = '', histTexto = '') {
  return `${MARCA_PASTA}${pasta}\n${MARCA_JSON}\n${jsonTexto}\n${MARCA_HIST}\n${histTexto}\n${MARCA_FIM}\n`
}
function saida(vivaRegistros, backlogRegistros, backlogIaTexto = '') {
  return (
    vivaRegistros.join('') +
    `${MARCA_BACKLOG}\n` +
    backlogRegistros.join('') +
    `${MARCA_BACKLOG_IA}\n${backlogIaTexto}`
  )
}

console.log('\n1. parsearSaidaHistorico — o protocolo de marcadores')
{
  const bruto = saida(
    [registro('/home/jean/atividades/dkt-2026-09-08-x', '{"estado":"executando"}', 'fase 1 ok')],
    [registro('/home/jean/backlog/dkt-2026-08-01-y', '{"estado":"concluida"}', 'entregue')]
  )
  const { viva, backlog } = parsearSaidaHistorico(bruto)
  ok(viva.length === 1 && viva[0].pasta === '/home/jean/atividades/dkt-2026-09-08-x', 'achou a pasta viva')
  ok(viva[0].jsonBruto === '{"estado":"executando"}', 'json da viva separado certo')
  ok(viva[0].historicoBruto === 'fase 1 ok', 'histórico da viva separado certo')
  ok(backlog.length === 1 && backlog[0].pasta === '/home/jean/backlog/dkt-2026-08-01-y', 'achou a pasta do backlog')
  ok(parsearSaidaHistorico('').viva.length === 0 && parsearSaidaHistorico('').backlog.length === 0, 'saída vazia não quebra')
}

console.log('\n2. interpretarRegistro — pasta sem atividade.json (achado real na VPS, dkt-2026-08-27-hotfix-alucinacao-email-enviado)')
{
  const r = interpretarRegistro({ pasta: '/home/jean/backlog/dkt-2026-08-27-hotfix-alucinacao-email-enviado', jsonBruto: '', historicoBruto: '' }, 'dkt')
  ok(r.temAtividadeJson === false, 'sem atividade.json: temAtividadeJson false')
  ok(r.estado === 'desconhecido (sem atividade.json)', 'estado vira "desconhecido (sem atividade.json)"')
  ok(r.titulo === 'Hotfix alucinacao email enviado', `título derivado do slug: "${r.titulo}"`)
  ok(r.dataSlug === '2026-08-27', 'data extraída do slug mesmo sem json')
  ok(r.resumoHistorico === '', 'sem historico.md: resumo vazio, não quebra')
}

console.log('\n3. interpretarRegistro — atividade.json presente mas historico.md ausente')
{
  const r = interpretarRegistro(
    { pasta: '/home/jean/backlog/dkt-2026-08-31-verificar-verify', jsonBruto: '{"titulo":"Verificar verify.sh","estado":"concluida","concluidaEm":"2026-08-31T10:00:00.000Z"}', historicoBruto: '' },
    'dkt'
  )
  ok(r.temAtividadeJson === true && r.titulo === 'Verificar verify.sh', 'título vem do json quando existe')
  ok(r.estado === 'concluida' && r.concluidaEm === '2026-08-31T10:00:00.000Z', 'estado e concluidaEm vêm do json')
  ok(r.resumoHistorico === '', 'historico.md ausente: resumo vazio, sem json inválido nem exceção')
}

console.log('\n4. interpretarRegistro — atividade.json ilegível não derruba a leitura')
{
  const r = interpretarRegistro({ pasta: '/home/jean/backlog/dkt-2026-09-01-x', jsonBruto: '{quebrado', historicoBruto: 'algo' }, 'dkt')
  ok(r.temAtividadeJson === false, 'json corrompido: trata como ausente')
  ok(r.estado === 'desconhecido (sem atividade.json)', 'estado cai no fallback mesmo com json presente e ilegível')
}

console.log('\n5. interpretarHistoricoBruto — mais de uma pasta viva (achado real: dkt tinha 3 em ~/atividades)')
{
  const bruto = saida(
    [
      registro('/home/jean/atividades/dkt-2026-09-08-a', '{"estado":"registrada","titulo":"Sub A"}', ''),
      registro('/home/jean/atividades/dkt-2026-09-05-b', '{"estado":"executando","titulo":"A de verdade"}', 'fase 2 em curso'),
      registro('/home/jean/atividades/dkt-2026-09-08-c', '{"estado":"registrada","titulo":"Sub C"}', '')
    ],
    []
  )
  const { viva } = interpretarHistoricoBruto(bruto, 'dkt')
  ok(viva !== null && viva.titulo === 'A de verdade', `ignora as "registrada" e acha a viva de verdade: "${viva?.titulo}"`)
}

console.log('\n6. interpretarHistoricoBruto — nenhuma viva (só registradas, ou nenhuma pasta)')
{
  const soRegistrada = saida([registro('/home/jean/atividades/dkt-2026-09-08-a', '{"estado":"registrada"}', '')], [])
  ok(interpretarHistoricoBruto(soRegistrada, 'dkt').viva === null, 'só "registrada": viva é null')
  ok(interpretarHistoricoBruto('', 'dkt').viva === null, 'saída vazia: viva é null')
}

console.log('\n7. ordenarConcluidas / interpretarHistoricoBruto — ordem por DATA, não por mtime')
{
  const bruto = saida(
    [],
    [
      registro('/home/jean/backlog/dkt-2026-07-21-antiga', '', ''), // sem json: usa a data do slug
      registro('/home/jean/backlog/dkt-2026-09-08-recente', '{"estado":"concluida","concluidaEm":"2026-09-08T12:00:00.000Z"}', ''),
      registro('/home/jean/backlog/dkt-2026-08-15-meio', '{"estado":"cancelada"}', '') // json sem concluidaEm: cai para a data do slug
    ]
  )
  const { concluidas } = interpretarHistoricoBruto(bruto, 'dkt')
  ok(
    concluidas.map((a) => a.dataSlug).join(',') === '2026-09-08,2026-08-15,2026-07-21',
    `mais recente primeiro: ${concluidas.map((a) => a.dataSlug).join(', ')}`
  )
}

console.log('\n8. clamparQuantas')
{
  ok(clamparQuantas(undefined) === 5, 'sem quantas: padrão 5')
  ok(clamparQuantas(0) === 1, 'zero vira 1 (nunca menos que 1)')
  ok(clamparQuantas(999) === 20, 'acima do teto: 20')
  ok(clamparQuantas(3.9) === 3, 'trunca fração')
  ok(clamparQuantas(NaN) === 5, 'NaN cai no padrão')
}

console.log('\n9. quantas — historico_do_projeto respeita o limite pedido')
{
  const registros = ['2026-09-01', '2026-08-01', '2026-07-01', '2026-06-01'].map((d) =>
    registro(`/home/jean/backlog/dkt-${d}-x`, '', '')
  )
  const { concluidas } = interpretarHistoricoBruto(saida([], registros), 'dkt')
  const limitadas = concluidas.slice(0, clamparQuantas(2))
  ok(limitadas.length === 2 && limitadas[0].dataSlug === '2026-09-01', 'quantas=2 corta para as 2 mais recentes')
}

console.log('\n10. formatarHistoricoDoProjeto')
{
  ok(
    formatarHistoricoDoProjeto({ apelido: 'dkt', viva: null, concluidas: [] }).includes('Nenhuma atividade viva em "dkt"'),
    'sem viva e sem concluídas: diz os dois'
  )
  const viva = interpretarRegistro({ pasta: '/home/jean/atividades/dkt-2026-09-08-x', jsonBruto: '{"titulo":"Trabalho vivo","estado":"executando"}', historicoBruto: 'fase 2' }, 'dkt')
  const concluida = interpretarRegistro({ pasta: '/home/jean/backlog/dkt-2026-08-01-y', jsonBruto: '{"titulo":"Feito","estado":"concluida","concluidaEm":"2026-08-01T10:00:00.000Z"}', historicoBruto: 'entregue ok' }, 'dkt')
  const texto = formatarHistoricoDoProjeto({ apelido: 'dkt', viva, concluidas: [concluida] })
  ok(texto.includes('Trabalho vivo') && texto.includes('executando'), 'texto traz título e estado da viva')
  ok(texto.includes('Feito') && texto.includes('2026-08-01'), 'texto traz título e data da concluída')
}

console.log('\n11. formatarArquivoDeMemoriaDoProjeto — o conteúdo de projetos/<apelido>.md')
{
  const concluida = interpretarRegistro({ pasta: '/home/jean/backlog/dkt-2026-08-01-y', jsonBruto: '{"titulo":"Feito","estado":"concluida","concluidaEm":"2026-08-01T10:00:00.000Z"}', historicoBruto: '' }, 'dkt')
  const conteudo = formatarArquivoDeMemoriaDoProjeto({ apelido: 'dkt', viva: null, concluidas: [concluida] })
  ok(conteudo.startsWith('# dkt — memória do trabalho'), 'cabeçalho com o apelido')
  ok(conteudo.includes('Viva: nenhuma atividade em andamento agora.'), 'diz quando não há viva')
  ok(conteudo.includes('- 2026-08-01 — Feito') && !conteudo.includes('Feito ('), 'uma linha por concluída, sem o "(concluida)" redundante')
  const cancelada = interpretarRegistro({ pasta: '/home/jean/backlog/dkt-2026-08-02-z', jsonBruto: '{"titulo":"Desistido","estado":"cancelada"}', historicoBruto: '' }, 'dkt')
  const antiga = interpretarRegistro({ pasta: '/home/jean/backlog/dkt-2026-07-01-formato-antigo', jsonBruto: '', historicoBruto: '' }, 'dkt')
  const outro = formatarArquivoDeMemoriaDoProjeto({ apelido: 'dkt', viva: null, concluidas: [cancelada, antiga] })
  ok(outro.includes('Desistido (cancelada)'), '"cancelada" continua aparecendo')
  ok(!outro.includes('desconhecido'), 'formato antigo (sem atividade.json) não repete "desconhecido"')
}

console.log('\n12. apelidoValido / slugValido — a régua estrita antes de qualquer comando remoto')
{
  ok(apelidoValido('dkt') === true, '"dkt" é válido')
  ok(apelidoValido('dkt-web') === true, '"dkt-web" (hífen) é válido')
  ok(apelidoValido('dkt; rm -rf ~') === false, 'injeção com ";" é rejeitada')
  ok(apelidoValido('DKT') === false, 'maiúscula é rejeitada')
  ok(apelidoValido('') === false, 'vazio é rejeitado')
  ok(slugValido('dkt-2026-09-08-alto-consumo-de-cpu') === true, 'slug real é válido')
  ok(slugValido('../x') === false, '"../x" (path traversal) é rejeitado')
  ok(slugValido('dkt/../../etc') === false, 'barra é rejeitada')
  ok(slugValido('Dkt-2026') === false, 'maiúscula no slug é rejeitada')
}

console.log('\n13. acharApelidoDoSlug — o mais específico primeiro')
{
  ok(acharApelidoDoSlug('dkt-2026-09-08-x', ['dkt', 'outro']) === 'dkt', 'acha pelo prefixo')
  ok(acharApelidoDoSlug('dkt-2026-09-08-x', ['outro']) === null, 'nenhum apelido bate: null')
  ok(acharApelidoDoSlug('dkt-web-2026-09-08-x', ['dkt', 'dkt-web']) === 'dkt-web', 'prefere o apelido mais longo/específico')
}

console.log('\n14. construirScriptLeituraAtividade / interpretarSaidaLeituraAtividade')
{
  const script = construirScriptLeituraAtividade('dkt-2026-09-08-x', 'historico.md')
  ok(script.includes('atividades/dkt-2026-09-08-x/historico.md'), 'tenta a viva primeiro')
  ok(script.includes('backlog/dkt-2026-09-08-x/historico.md'), 'e depois o backlog')

  const achadaViva = interpretarSaidaLeituraAtividade('ORIGEM:viva\nPASTA:/home/jean/atividades/dkt-x\nconteúdo\nde verdade\n')
  ok(achadaViva.origem === 'viva' && achadaViva.pasta === '/home/jean/atividades/dkt-x', 'interpreta origem viva')
  ok(achadaViva.conteudo === 'conteúdo\nde verdade\n', 'conteúdo vem intacto (com a quebra de linha final do cat)')

  ok(interpretarSaidaLeituraAtividade('ORIGEM:nenhuma\n') === null, 'ORIGEM:nenhuma vira null')
}

console.log('\n15. truncarConteudoDeAtividade')
{
  const curto = truncarConteudoDeAtividade('abc', 12000)
  ok(curto.truncado === false && curto.texto === 'abc', 'não trunca o que cabe')
  const longo = truncarConteudoDeAtividade('x'.repeat(100), 10)
  ok(longo.truncado === true && longo.texto.startsWith('x'.repeat(10)), 'trunca no limite e avisa')
}

console.log('\n16. formatarSecaoProjetos / primeiraFrase — DKT (host "mikoshi") vira "a VPS"')
{
  ok(formatarSecaoProjetos([]) === '', 'sem projeto nenhum: seção vazia')
  const projetos = [
    { apelido: 'dkt', host: 'mikoshi', pasta: '/home/jean/projetos/dkt', notas: 'Laravel + Vue, precisa de VPN. Tem homolog e prod.' },
    { apelido: 'mikoshi-app', host: 'local', pasta: 'C:\\Users\\pierr\\Documents\\mikoshi' }
  ]
  const secao = formatarSecaoProjetos(projetos)
  ok(secao.includes('dkt: mora na VPS'), `dkt vira "a VPS": trecho relevante «${secao.split('\n').find((l) => l.includes('dkt:'))}»`)
  ok(secao.includes('host "mikoshi"'), 'ainda diz o alias de host de verdade, entre parênteses')
  ok(secao.includes('mikoshi-app: mora neste PC'), 'host local vira "este PC"')
  ok(secao.includes('historico_do_projeto') && secao.includes('NUNCA git'), 'a regra de nunca usar git está na seção')
  ok(primeiraFrase('Laravel + Vue, precisa de VPN. Tem homolog e prod.') === 'Laravel + Vue, precisa de VPN.', 'primeira frase só, não a nota inteira')
}

console.log('\n17. agent.ts systemPrompt — a seção PROJETOS entra no prompt de verdade')
{
  const secao = formatarSecaoProjetos([{ apelido: 'dkt', host: 'mikoshi', pasta: '/home/jean/projetos/dkt' }])
  const prompt = systemPrompt('C:\\ws', '', '', secao)
  ok(prompt.includes('a VPS') && prompt.includes('dkt: mora na VPS'), 'o prompt monta com a seção PROJETOS dentro')
  const promptSemProjeto = systemPrompt('C:\\ws', '', '', '')
  ok(
    !promptSemProjeto.includes('é o host "mikoshi" — quando o Jean disser'),
    'sem projeto registrado, a seção some — não fica um cabeçalho vazio'
  )
}

console.log('\n18. atualizarMemoriaDeTrabalho — o diário e o arquivo projetos/<apelido>.md')
{
  const bruto = saida(
    [],
    [registro('/home/jean/backlog/dkt-2026-09-08-y', '{"titulo":"Feito ontem","estado":"concluida","concluidaEm":"2026-09-08T09:00:00.000Z"}', '')]
  )
  const projetosFake = {
    obter: (apelido) => (apelido === 'dkt' ? { apelido: 'dkt', host: 'mikoshi', pasta: '/home/jean/projetos/dkt' } : null),
    buscarHistoricoBruto: async () => bruto
  }
  const diario = []
  const arquivos = {}
  const memoriaFake = {
    lembrar: (fato, categoria) => {
      diario.push({ fato, categoria })
      return { arquivo: 'diario/hoje.md' }
    },
    escreverArquivoDeProjeto: (apelido, conteudo) => {
      arquivos[apelido] = conteudo
      return { arquivo: `memoria/projetos/${apelido}.md` }
    }
  }
  const logs = []
  const logFake = { write: (evento, dados) => logs.push({ evento, dados }) }

  await atualizarMemoriaDeTrabalho({ projetos: projetosFake, memoria: memoriaFake, log: logFake }, 'dkt', '[dkt] concluída: X — Y')

  ok(diario.length === 1 && diario[0].categoria === 'diario' && diario[0].fato === '[dkt] concluída: X — Y', 'gravou a linha do diário')
  ok(!!arquivos.dkt && arquivos.dkt.includes('Feito ontem'), 'regravou memoria/projetos/dkt.md com a atividade concluída')
  // G.16 (docs/G16-VALIDACAO-DO-FLUXO-PELA-MIKOSHI.md §5, salto 13): sucesso
  // agora grava UM log próprio (`fluxo-memoria`, com apelido e arquivo) — o
  // que este teste prova é que não sobra nenhum log de ERRO, não mais
  // "nenhum log nenhum".
  ok(logs.every((l) => !l.evento.endsWith('-erro')), 'sem erro: nenhum log de erro')
  ok(
    logs.length === 1 && logs[0].evento === 'fluxo-memoria' && logs[0].dados.apelido === 'dkt' && logs[0].dados.arquivo === 'memoria/projetos/dkt.md',
    'grava fluxo-memoria com apelido e arquivo'
  )
}

console.log('\n19. atualizarMemoriaDeTrabalho — projeto local não tenta SSH nenhum')
{
  let chamouSsh = false
  const projetosFake = {
    obter: () => ({ apelido: 'local-app', host: 'local', pasta: 'C:\\x' }),
    buscarHistoricoBruto: async () => {
      chamouSsh = true
      return null
    }
  }
  const memoriaFake = { lembrar: () => ({ arquivo: 'x' }), escreverArquivoDeProjeto: () => ({ arquivo: 'y' }) }
  await atualizarMemoriaDeTrabalho({ projetos: projetosFake, memoria: memoriaFake, log: { write: () => {} } }, 'local-app', 'linha')
  ok(chamouSsh === false, 'projeto local: nem tenta buscar histórico por SSH')
}

console.log('\n20. atualizarMemoriaDeTrabalho — SSH indisponível ou exceção viram log, nunca exceção nem UI')
{
  const memoriaFake = { lembrar: () => ({ arquivo: 'x' }), escreverArquivoDeProjeto: () => ({ arquivo: 'y' }) }

  const logsNulo = []
  await atualizarMemoriaDeTrabalho(
    {
      projetos: { obter: () => ({ apelido: 'dkt', host: 'mikoshi' }), buscarHistoricoBruto: async () => null },
      memoria: memoriaFake,
      log: { write: (evento, dados) => logsNulo.push({ evento, dados }) }
    },
    'dkt'
  )
  ok(logsNulo.length === 1 && logsNulo[0].evento === 'memoria-projeto-erro', 'SSH indisponível (null): vira log, sem lançar')

  const logsExcecao = []
  await atualizarMemoriaDeTrabalho(
    {
      projetos: {
        obter: () => ({ apelido: 'dkt', host: 'mikoshi' }),
        buscarHistoricoBruto: async () => {
          throw new Error('ssh explodiu')
        }
      },
      memoria: memoriaFake,
      log: { write: (evento, dados) => logsExcecao.push({ evento, dados }) }
    },
    'dkt'
  )
  ok(logsExcecao.length === 1 && logsExcecao[0].evento === 'memoria-projeto-erro', 'exceção dentro da busca: também vira log, sem lançar')

  ok(true, 'nenhuma das duas chamadas acima lançou (chegamos até aqui)')
}

console.log('\n21. construirScriptDocumentosAtividade/interpretarDocumentosAtividade/formatarDocumentosAtividade (G.13 item 10)')
{
  let lancou = false
  try {
    construirScriptDocumentosAtividade('X maiúsculo inválido')
  } catch {
    lancou = true
  }
  ok(lancou, 'slug inválido: lança, nunca monta o script')

  const script = construirScriptDocumentosAtividade('dkt-2026-09-10-refazer-onboarding')
  ok(script.includes('$HOME/atividades/dkt-2026-09-10-refazer-onboarding/SPEC.md'), 'lê SPEC.md da pasta da atividade')
  ok(script.includes('$HOME/atividades/dkt-2026-09-10-refazer-onboarding/PLAN.md'), 'lê PLAN.md da mesma pasta')
  ok(script.includes('$HOME/atividades/dkt-2026-09-10-refazer-onboarding/historico.md'), 'lê historico.md da mesma pasta')
  ok(!script.includes('backlog'), 'nunca olha ~/backlog — a viva mora só em ~/atividades')

  // A saída bruta que o script acima produziria: as três marcas, na ordem, cada `cat` podendo ter falhado (vazio).
  const saidaCompleta = [
    '#--MIKOSHI-SPEC--#',
    '# SPEC\n\nObjetivo: testar o montador.',
    '#--MIKOSHI-PLANO--#',
    '# Plano\n\n1. fase única',
    '#--MIKOSHI-DOC-HIST--#',
    '## 2026-09-10\n\nComeçou.'
  ].join('\n')
  const docs = interpretarDocumentosAtividade(saidaCompleta)
  ok(docs.spec === '# SPEC\n\nObjetivo: testar o montador.', `spec interpretado: ${JSON.stringify(docs.spec)}`)
  ok(docs.plano === '# Plano\n\n1. fase única', `plano interpretado: ${JSON.stringify(docs.plano)}`)
  ok(docs.historico === '## 2026-09-10\n\nComeçou.', `histórico interpretado: ${JSON.stringify(docs.historico)}`)

  const md = formatarDocumentosAtividade(docs)
  ok(md.includes('## SPEC') && md.includes('## Plano') && md.includes('## Histórico'), 'markdown com as três seções')
  ok(md.indexOf('## SPEC') < md.indexOf('## Plano') && md.indexOf('## Plano') < md.indexOf('## Histórico'), 'na ordem SPEC, Plano, Histórico')

  // O caso do log de 2026-09-10, 23:37 (item 10 da lista do Jean): atividade
  // no gate do plano — SPEC e plano escritos, historico.md ainda não nasceu.
  const saidaSemHistorico = ['#--MIKOSHI-SPEC--#', 'spec aqui', '#--MIKOSHI-PLANO--#', 'plano aqui', '#--MIKOSHI-DOC-HIST--#', ''].join('\n')
  const docsSemHistorico = interpretarDocumentosAtividade(saidaSemHistorico)
  ok(docsSemHistorico.historico === '', 'historico.md ausente: string vazia, não erro')
  const mdSemHistorico = formatarDocumentosAtividade(docsSemHistorico)
  ok(mdSemHistorico.includes('## SPEC') && mdSemHistorico.includes('## Plano') && !mdSemHistorico.includes('## Histórico'), 'sem histórico: só as duas seções que existem')

  // Atividade recém-criada: nem SPEC, nem plano, nem histórico ainda.
  const docsVazios = interpretarDocumentosAtividade('#--MIKOSHI-SPEC--#\n#--MIKOSHI-PLANO--#\n#--MIKOSHI-DOC-HIST--#\n')
  ok(formatarDocumentosAtividade(docsVazios) === null, 'os três vazios: markdown null')

  // O bug de 2026-09-11 (aba DOCUMENTO vazia no gate do plano): o parser acima
  // sempre soube lidar com historico.md ausente, mas o SCRIPT terminava com um
  // `cat` falhando, o ssh devolvia código 1 e o execFile rejeitava antes de
  // qualquer parser ver a saída. Aqui o script roda de verdade num `sh`.
  const linhasCat = script.split('\n').filter((l) => l.startsWith('cat '))
  ok(linhasCat.length === 3 && linhasCat.every((l) => l.endsWith('|| true')), 'todo `cat` do script termina em `|| true`')
  const casaFalsa = mkdtempSync(join(dir, 'home-')).replace(/\\/g, '/')
  const slugGate = 'dkt-2026-09-11-gate-do-plano'
  mkdirSync(join(casaFalsa, 'atividades', slugGate), { recursive: true })
  writeFileSync(join(casaFalsa, 'atividades', slugGate, 'SPEC.md'), '# SPEC do gate')
  writeFileSync(join(casaFalsa, 'atividades', slugGate, 'PLAN.md'), '# PLAN do gate')
  const rodada = spawnSync('sh', ['-c', construirScriptDocumentosAtividade(slugGate)], {
    encoding: 'utf8',
    env: { ...process.env, HOME: casaFalsa }
  })
  if (rodada.error) {
    console.log(`  - (sem \`sh\` neste ambiente, prova de execução pulada: ${rodada.error.code})`)
  } else {
    ok(rodada.status === 0, `sem historico.md o script sai com 0 (saiu ${rodada.status})`)
    const docsGate = interpretarDocumentosAtividade(rodada.stdout)
    ok(docsGate.spec === '# SPEC do gate' && docsGate.plano === '# PLAN do gate', 'SPEC e PLAN chegam inteiros')
  }
}

console.log('\n22. G.17 §I — construirScriptHistorico: o terceiro bloco (.IA/state/backlog.md)')
{
  let lancou = false
  try {
    construirScriptHistorico('DKT maiúsculo')
  } catch {
    lancou = true
  }
  ok(lancou, 'apelido inválido: recusa antes de montar o script, como sempre')

  const semIa = construirScriptHistorico('dkt')
  ok(semIa.includes(MARCA_BACKLOG_IA), 'sem caminho de .IA: o terceiro bloco ainda existe (marcador presente)')
  ok(!semIa.includes('backlog.md'), 'sem caminho de .IA: nenhum `cat` de backlog.md é montado')

  const comIa = construirScriptHistorico('laboratorio', '/home/jean/projetos/laboratorio/.IA')
  ok(
    comIa.includes(`cat '/home/jean/projetos/laboratorio/.IA/state/backlog.md'`),
    'com caminho de .IA: cat do backlog.md certo, entre aspas simples'
  )
  ok(comIa.includes('|| true'), 'o cat do backlog.md tolera arquivo ausente, como os outros deste script')

  ok(caminhoRemotoValido('/home/jean/projetos/laboratorio/.IA') === true, 'caminho remoto real: válido')
  ok(caminhoRemotoValido('/home/jean/../etc/passwd') === false, '".." no caminho: inválido')
  ok(caminhoRemotoValido("/home/jean/x'; rm -rf ~; echo '") === false, 'aspas simples (fuga do shell): inválido')
  const comIaRuim = construirScriptHistorico('dkt', '/home/jean/../etc/passwd')
  ok(!comIaRuim.includes('/etc/passwd'), 'caminho de .IA inválido: cai no bloco vazio, nunca entra cru no script')
}

// --- Fixtures REAIS (G.17 §I): copiadas por SSH só-leitura em 2026-09-12 ---
// contra o laboratório e a dkt de verdade (ver docs/G17-DECISOES-NA-CONVERSA.md
// §I) — o MESMO espírito das fixtures do topo deste arquivo (12.2): provar o
// parser contra dado de produção, não só contra o que o próprio módulo geraria.

// `~/atividades/laboratorio-2026-09-12-numeracao-…/atividade.json` (a única
// `registrada` do laboratório hoje).
const JSON_REGISTRADA_LABORATORIO = JSON.stringify({
  apelido: 'laboratorio',
  slug: 'laboratorio-2026-09-12-numeracao-da-listagem-filtrada-nao-bate-com-a-posicao-real',
  titulo: 'Numeracao da listagem filtrada nao bate com a posicao real',
  objetivo:
    'Fazer o número impresso pela listagem ser sempre a posição real da tarefa na lista completa, para que o N que o usuário lê na tela seja o mesmo N que ele digita em `concluir N` e `depender N M`. Hoje, com filtro, ele não é.',
  estado: 'registrada',
  fases: [],
  criadaEm: '2026-09-12T00:37:52.278Z',
  custoTotalUsd: 0,
  origem: {
    slug: 'laboratorio-2026-09-12-prioridade-nas-tarefas',
    titulo: 'Prioridade nas tarefas',
    motivo:
      'Achado no discovery desta atividade, lendo `src/formatar.js`. `lista(tarefas, todas)` mapeia a lista JÁ FILTRADA, e a NUMERAÇÃO continuou saindo do índice da lista filtrada. É OUTRO objetivo, anterior a esta atividade.',
    em: '2026-09-12T00:37:52.278Z',
    entregaOPedido: false
  }
})

// Uma das quatro `registrada` da dkt — `motivo` bem mais longo que 200 chars,
// de propósito: prova o truncamento de `resumirMotivo` contra texto real.
const JSON_REGISTRADA_DKT = JSON.stringify({
  apelido: 'dkt',
  slug: 'dkt-2026-09-08-baratear-a-rodada-do-sync-para-voltar-a-atualizar-o-dashboar',
  titulo: 'Baratear a rodada do sync para voltar a atualizar o dashboard mais de uma vez por dia',
  estado: 'registrada',
  fases: [],
  criadaEm: '2026-09-08T11:53:48.163Z',
  origem: {
    slug: 'dkt-2026-09-08-alto-consumo-de-cpu-no-banco-de-homologacao-sfa-web-desenv',
    titulo: 'Alto consumo de CPU no banco de homologação (SFA_WEB_DESENV)',
    motivo:
      'Consequência conhecida e aceita da correção feita nesta atividade, que o Jean mandou registrar como trabalho separado. Ao trocar `hourly` por `dailyAt`, a defasagem do faturamento do mês corrente sobe de ~1h para até ~44h (rodada de ~20h somada ao intervalo diário) para os vendedores do INÍCIO da lista, que antes eram de fato reprocessados a cada hora.',
    em: '2026-09-08T11:53:48.163Z',
    entregaOPedido: false
  }
})

// `.IA/state/backlog.md` do laboratório — íntegro, `cat` por SSH só-leitura.
const BACKLOG_IA_LABORATORIO = `---
kind: backlog
domain: state
---
# Dívida conhecida

- \`bin/tarefa.js\` não tem teste próprio: o gabarito cobre as três camadas de
  baixo, e a porta só é exercitada à mão.
- Não há comando para editar o título de uma tarefa já criada.
- \`filtrar\` só aceita um estado por vez.
- A listagem não ordena tarefas por prioridade; para ordenar sem quebrar
  \`depende\`, seria preciso migrar de posição para id antes.
- Não há como filtrar a listagem por prioridade (só por estado).
- No comando \`nova\`, o título é pego como "o primeiro argumento que não começa
  com \`--\`"; então passar uma opção antes do título rouba o título — \`nova
  --prioridade alta "comprar pao"\` cria uma tarefa chamada "alta". É armadilha
  do parser da porta, não da prioridade (o mesmo vale para \`--prazo\` desde
  antes).
- Mesma família da armadilha acima: \`--prioridade\` sem valor nenhum
  (\`nova "x" --prioridade\`) cria a tarefa como \`media\` em silêncio e sai 0,
  porque o helper \`opcao\` devolve \`null\` quando não há próximo argumento, e o
  domínio trata \`null\` como "não declarou". Vale igual para \`--prazo\` e
  \`--depende\` desde antes da prioridade existir — é semântica do \`opcao\`, não
  da prioridade, e consertar mexeria nos três comandos.

<!-- sub-atividade:laboratorio-2026-09-12-numeracao-da-listagem-filtrada-nao-bate-com-a-posicao-real -->
- **Numeracao da listagem filtrada nao bate com a posicao real** (achado durante \`laboratorio-2026-09-12-prioridade-nas-tarefas\`) — Fazer o número impresso pela listagem ser sempre a posição real da tarefa na lista completa, para que o N que o usuário lê na tela seja o mesmo N que ele digita em \`concluir N\` e \`depender N M\`. Hoje, com filtro, ele não é.
  - registrada, ainda não começou · pasta: \`/home/jean/atividades/laboratorio-2026-09-12-numeracao-da-listagem-filtrada-nao-bate-com-a-posicao-real\`
<!-- /sub-atividade:laboratorio-2026-09-12-numeracao-da-listagem-filtrada-nao-bate-com-a-posicao-real -->
`

console.log('\n23. G.17 §I — interpretarRegistradas: a registrada REAL do laboratório e as 4 da dkt')
{
  const brutoLab = [
    registro('/home/jean/atividades/laboratorio-2026-09-12-numeracao-da-listagem-filtrada-nao-bate-com-a-posicao-real', JSON_REGISTRADA_LABORATORIO, '')
  ]
  const { viva: vivaBrutaLab } = parsearSaidaHistorico(saida(brutoLab, []))
  const registradasLab = interpretarRegistradas(vivaBrutaLab, 'laboratorio')
  ok(registradasLab.length === 1, 'achou a única registrada do laboratório')
  ok(registradasLab[0].titulo === 'Numeracao da listagem filtrada nao bate com a posicao real', 'título vem do atividade.json')
  ok(
    registradasLab[0].origem?.titulo === 'Prioridade nas tarefas' && registradasLab[0].origem?.slug.includes('prioridade-nas-tarefas'),
    'origem (slug/título) vem do atividade.json'
  )

  const brutoDkt = [
    registro('/home/jean/atividades/dkt-2026-09-08-a', '{"estado":"registrada","titulo":"a"}', ''),
    registro('/home/jean/atividades/dkt-2026-09-08-b', JSON_REGISTRADA_DKT, ''),
    registro('/home/jean/atividades/dkt-2026-09-11-c', '{"estado":"registrada","titulo":"c"}', ''),
    // uma viva de verdade no meio — não pode aparecer entre as registradas.
    registro('/home/jean/atividades/dkt-2026-09-11-viva', '{"estado":"executando","titulo":"A viva"}', ''),
    registro('/home/jean/atividades/dkt-2026-09-11-d', '{"estado":"registrada","titulo":"d"}', '')
  ]
  const { viva: vivaBrutaDkt } = parsearSaidaHistorico(saida(brutoDkt, []))
  const registradasDkt = interpretarRegistradas(vivaBrutaDkt, 'dkt')
  ok(registradasDkt.length === 4, `4 registradas da dkt, a viva de verdade ficou de fora: ${registradasDkt.length}`)
  ok(
    registradasDkt.every((a) => a.estado === 'registrada'),
    'nenhuma delas é a "executando"'
  )
}

console.log('\n24. G.17 §I — extrairDividaSolta: o backlog.md REAL do laboratório')
{
  const itens = extrairDividaSolta(BACKLOG_IA_LABORATORIO)
  ok(itens.length === 7, `7 linhas soltas de dívida, a sub-atividade NÃO conta: ${itens.length}`)
  ok(itens.every((i) => !i.includes('sub-atividade')), 'nenhum item carrega o comentário do bloco')
  ok(!itens.some((i) => i.includes('Numeracao da listagem filtrada')), 'o que está DENTRO do bloco de sub-atividade não vira dívida solta (não duplica com o registrada)')
  ok(itens[0].startsWith('`bin/tarefa.js` não tem teste próprio'), `primeiro item começa certo: "${itens[0].slice(0, 40)}…"`)
  ok(
    itens[0].includes('o gabarito cobre as três camadas de baixo, e a porta só é exercitada à mão.'),
    'a continuação indentada da mesma linha entra no MESMO item (join com espaço, não quebra)'
  )
  ok(
    itens.some((i) => i.includes('--prioridade') && i.includes('cria a tarefa como') && i.includes('mexeria nos três comandos')),
    'um item de várias linhas quebradas junta tudo, do início ao fim, numa string só'
  )
  ok(
    itens.every((i) => !i.includes('\n')),
    'nenhum item carrega quebra de linha — cada um é uma linha só no texto final'
  )

  ok(extrairDividaSolta('') .length === 0, 'markdown vazio: nenhum item, não lança')
  ok(extrairDividaSolta('# só um título, sem bullet nenhum\n').length === 0, 'sem bullet nenhum: lista vazia')
  ok(
    extrairDividaSolta('<!-- sub-atividade:x -->\n- some\n<!-- /sub-atividade:x -->\n- fica').length === 1 &&
      extrairDividaSolta('<!-- sub-atividade:x -->\n- some\n<!-- /sub-atividade:x -->\n- fica')[0] === 'fica',
    'bloco de sub-atividade sintético: some por inteiro, só a linha de fora sobra'
  )
}

console.log('\n25. G.17 §I — resumirMotivo: uma linha só, cortada a 200 chars')
{
  ok(resumirMotivo('uma frase curta') === 'uma frase curta', 'texto curto: intacto')
  ok(resumirMotivo('linha um\n\n  linha dois  ') === 'linha um linha dois', 'quebras de linha e espaço duplicado viram um espaço só')
  const longo = 'x'.repeat(250)
  const cortado = resumirMotivo(longo)
  ok(cortado.length === 201 && cortado.endsWith('…'), `corta em 200 + reticências: ${cortado.length} chars`)
}

console.log('\n26. G.17 §I — formatarHistoricoDoProjeto: a terceira seção "Mapeado, esperando a vez"')
{
  const semNada = formatarHistoricoDoProjeto({ apelido: 'laboratorio', viva: null, concluidas: [] })
  ok(!semNada.includes('Mapeado'), 'sem registradas nem dívida: a terceira seção nem aparece')

  const { viva: vivaBrutaLab } = parsearSaidaHistorico(
    saida([registro('/home/jean/atividades/laboratorio-x', JSON_REGISTRADA_LABORATORIO, '')], [])
  )
  const registradas = interpretarRegistradas(vivaBrutaLab, 'laboratorio')
  const dividaSolta = extrairDividaSolta(BACKLOG_IA_LABORATORIO)
  const texto = formatarHistoricoDoProjeto({ apelido: 'laboratorio', viva: null, concluidas: [], registradas, dividaSolta })
  ok(texto.includes('Mapeado, esperando a vez em "laboratorio"'), 'a seção nasce com o apelido')
  ok(texto.includes('1 mapeada · 7 linhas de dívida'), `a contagem bate: "${texto.split('\n').find((l) => l.includes('mapeada'))}"`)
  ok(texto.includes('Numeracao da listagem filtrada'), 'o título da registrada aparece')
  ok(texto.includes('achado durante "Prioridade nas tarefas"'), 'a origem (de qual atividade veio) aparece')
  ok(texto.includes(`bin/tarefa.js`), 'a dívida solta também aparece na mesma seção')

  const soDivida = formatarHistoricoDoProjeto({ apelido: 'dkt', viva: null, concluidas: [], dividaSolta: ['uma linha solta'] })
  ok(soDivida.includes('0 mapeadas · 1 linha de dívida'), 'só dívida, zero registradas: singular/plural corretos nos dois lados')
}

console.log('\n27. G.17 §I — formatarArquivoDeMemoriaDoProjeto: uma linha por registrada, com teto')
{
  const { viva: vivaBrutaDkt } = parsearSaidaHistorico(
    saida(
      Array.from({ length: 12 }, (_, i) =>
        registro(`/home/jean/atividades/dkt-2026-09-08-r${i}`, `{"estado":"registrada","titulo":"Achado ${i}"}`, '')
      ),
      []
    )
  )
  const registradas = interpretarRegistradas(vivaBrutaDkt, 'dkt')
  ok(registradas.length === 12, 'fixture tem 12 registradas')
  const conteudo = formatarArquivoDeMemoriaDoProjeto({ apelido: 'dkt', viva: null, concluidas: [], registradas })
  ok(conteudo.includes('Mapeado, esperando a vez:'), 'o cabeçalho da seção aparece')
  ok(conteudo.includes('- Achado 0') && conteudo.includes('- Achado 9'), 'as 10 primeiras (teto) aparecem')
  ok(!conteudo.includes('- Achado 10') && !conteudo.includes('- Achado 11'), 'a 11ª e a 12ª não aparecem — o teto segurou')
  ok(conteudo.includes('e mais 2'), 'o resto vira uma linha de resumo, não desaparece calado')

  const semRegistradas = formatarArquivoDeMemoriaDoProjeto({ apelido: 'dkt', viva: null, concluidas: [] })
  ok(!semRegistradas.includes('Mapeado'), 'sem registradas (parâmetro nem passado): a seção nem aparece — não quebra quem chamava antes')
}

console.log('\n28. G.17 §I — formatarSecaoProjetos: a nova frase da regra "mapeado"')
{
  const secao = formatarSecaoProjetos([{ apelido: 'laboratorio', host: 'mikoshi', pasta: '/home/jean/projetos/laboratorio' }])
  ok(
    secao.includes('pontos de evolução') && secao.includes("seção 'mapeado'"),
    'a seção PROJETOS ensina a Mikoshi a usar historico_do_projeto para "pontos de evolução"'
  )
  ok(
    (secao.match(/nunca git/gi) ?? []).length >= 1,
    'a regra de nunca usar git continua valendo também para a pergunta de mapeado'
  )
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
