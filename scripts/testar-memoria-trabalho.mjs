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

const DIST_TESTE = join(process.cwd(), 'dist-teste')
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
  primeiraFrase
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

function registro(pasta, jsonTexto = '', histTexto = '') {
  return `${MARCA_PASTA}${pasta}\n${MARCA_JSON}\n${jsonTexto}\n${MARCA_HIST}\n${histTexto}\n${MARCA_FIM}\n`
}
function saida(vivaRegistros, backlogRegistros) {
  return vivaRegistros.join('') + `${MARCA_BACKLOG}\n` + backlogRegistros.join('')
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

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
