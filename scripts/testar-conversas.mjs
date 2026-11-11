#!/usr/bin/env node
/**
 * TESTE SECO de `src/main/conversas.ts` (G.13, docs/G13-PALCO-NO-USO-REAL.md
 * item 7 — lista de conversas com grupos e abas, Onda 3, Agente E).
 *
 * Seco: nenhuma sessão do SDK de verdade. A parte que decide — título,
 * ordem, o que sobrevive da transcrição, o caminho do `.jsonl` em disco — é
 * função pura de propósito (mesmo desenho de `arquivosVps.ts`/
 * `historicoProjeto.ts`): bundlamos com esbuild (`--external` do SDK, mesmo
 * padrão de `testar-poda.mjs`) e testamos direto, com fixtures que imitam a
 * saída real de `getSessionMessages`/o `.jsonl` em disco (inspecionado de
 * verdade em `~/.claude/projects/C--Users-pierr-Mikoshi-workspace/`,
 * 2026-09-11).
 *
 * O que prova, em ordem:
 *  1. `dirParaSdk` — barra invertida vira normal (a pegadinha medida do
 *     G13-PALCO-NO-USO-REAL.md §Onda 3: sem isto, `listSessions`/
 *     `getSessionMessages` voltam vazios no Windows, sem erro).
 *  2. `tituloDaConversa` — os três fallbacks (customTitle > summary >
 *     firstPrompt > "conversa nova"), truncamento, e string vazia não conta
 *     como "tem valor".
 *  3. `paraListaDeConversas` — ordem por `atualizadaEm` desc.
 *  4. `pastaDeTranscricoes`/`caminhoTranscricao` — a mesma codificação que o
 *     Agent SDK usa em disco (`\`/`/`/`:` viram `-`), com e sem
 *     `CLAUDE_CONFIG_DIR`.
 *  5. `mapaDeTimestamps` — linhas com `uuid`+`timestamp` viram entrada;
 *     `queue-operation`/`attachment`/JSON quebrado são ignorados, não
 *     derrubam o mapa.
 *  6. `paraItensDeHistorico` — a conversão inteira: ` [voz]`/` [urgente]`
 *     saem do texto do Jean; `[arquiteta:dkt]` vira nota; `tool_result`
 *     sozinho some; `thinking` some; `tool_use` vira `ferramentas`;
 *     sequência de blocos assistant sem `user` no meio agrupa num item só;
 *     timestamp pelo mapa, `null` sem ele; o aviso sintético de interrupção
 *     do SDK some.
 *  7. `sessionIdValido` — aceita UUID de verdade, recusa o resto.
 *
 * Rode com `npm run test:conversas`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'conversas-'))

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

const {
  dirParaSdk,
  tituloDaConversa,
  paraConversaResumo,
  paraListaDeConversas,
  pastaDeTranscricoes,
  caminhoTranscricao,
  mapaDeTimestamps,
  limparMarcadoresDeVoz,
  extrairRespostaA,
  paraItensDeHistorico,
  sessionIdValido
} = await import(
  pathToFileURL(bundlar('src/main/conversas.ts', 'conversas', ['@anthropic-ai/claude-agent-sdk'])).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

console.log('\n1. dirParaSdk — barra invertida vira normal')
{
  ok(
    dirParaSdk('C:\\Users\\pierr\\Mikoshi\\workspace') === 'C:/Users/pierr/Mikoshi/workspace',
    'barra invertida convertida'
  )
  ok(
    dirParaSdk('C:/Users/pierr/Mikoshi/workspace') === 'C:/Users/pierr/Mikoshi/workspace',
    'já em barra normal: sem mudança'
  )
}

console.log('\n2. tituloDaConversa — os fallbacks, nessa ordem')
{
  ok(
    tituloDaConversa({ customTitle: 'Nome que ele deu', summary: 'auto', firstPrompt: 'oi' }) ===
      'Nome que ele deu',
    'customTitle vence os outros dois'
  )
  ok(
    tituloDaConversa({ summary: 'Tá me ouvindo', firstPrompt: 'oi' }) === 'Tá me ouvindo',
    'sem customTitle: summary vence firstPrompt'
  )
  ok(
    tituloDaConversa({ firstPrompt: 'faz isso pra mim' }) === 'faz isso pra mim',
    'só firstPrompt: usa ele'
  )
  ok(tituloDaConversa({}) === 'conversa nova', 'nenhum dos três: "conversa nova"')
  ok(
    tituloDaConversa({ customTitle: '   ', summary: 'de verdade' }) === 'de verdade',
    'customTitle só com espaço não conta como valor — cai para summary'
  )
  {
    const longo = 'a'.repeat(90)
    const t = tituloDaConversa({ customTitle: longo })
    ok(t.length === 60 && t.endsWith('…'), `trunca em 60 com reticências: ${t.length} chars`)
  }
}

console.log('\n3. paraListaDeConversas — ordem por atualizadaEm desc')
{
  const lista = paraListaDeConversas([
    { sessionId: 'a', summary: 'A', lastModified: 100 },
    { sessionId: 'b', summary: 'B', lastModified: 300 },
    { sessionId: 'c', summary: 'C', lastModified: 200 }
  ])
  ok(
    lista.map((c) => c.sessionId).join(',') === 'b,c,a',
    `mais recente primeiro: ${lista.map((c) => c.sessionId).join(',')}`
  )
  ok(lista[0].atualizadaEm === 300, 'atualizadaEm passa direto')
  ok(paraConversaResumo({ sessionId: 'x', summary: 'X', lastModified: 1, tag: 'dkt' }).grupo === 'dkt', 'tag vira grupo')
  ok(
    paraConversaResumo({ sessionId: 'x', summary: 'X', lastModified: 1 }).grupo === null,
    'sem tag: grupo null'
  )
  ok(
    paraConversaResumo({ sessionId: 'x', summary: 'X', lastModified: 1 }).criadaEm === null,
    'sem createdAt: criadaEm null, nunca inventado'
  )
}

console.log('\n4. pastaDeTranscricoes/caminhoTranscricao — mesma codificação do SDK em disco')
{
  const home = 'C:\\Users\\pierr'
  const cwd = 'C:\\Users\\pierr\\Mikoshi\\workspace'
  const pasta = pastaDeTranscricoes(home, cwd)
  ok(
    pasta.replace(/\\/g, '/') === 'C:/Users/pierr/.claude/projects/C--Users-pierr-Mikoshi-workspace',
    `pasta default (sem CLAUDE_CONFIG_DIR): ${pasta}`
  )
  const pastaCwdBarraNormal = pastaDeTranscricoes(home, 'C:/Users/pierr/Mikoshi/workspace')
  ok(
    pastaCwdBarraNormal.replace(/\\/g, '/') === pasta.replace(/\\/g, '/'),
    'cwd em barra normal codifica igual (\\ e / colapsam no mesmo "-")'
  )
  const comConfigDir = pastaDeTranscricoes(home, cwd, 'D:\\outro\\claude')
  ok(
    comConfigDir.replace(/\\/g, '/').startsWith('D:/outro/claude/projects/'),
    `CLAUDE_CONFIG_DIR respeitado: ${comConfigDir}`
  )
  const arquivo = caminhoTranscricao(pasta, '00566606-f549-42cd-9391-79f44565ab9f')
  ok(arquivo.endsWith('00566606-f549-42cd-9391-79f44565ab9f.jsonl'), `arquivo: ${arquivo}`)
}

console.log('\n5. mapaDeTimestamps — melhor esforço, nunca derruba o mapa inteiro')
{
  const jsonl = [
    JSON.stringify({ type: 'queue-operation' }), // sem uuid/timestamp — ignorado
    JSON.stringify({ uuid: 'u1', timestamp: '2026-09-10T19:24:35.216Z', type: 'user' }),
    'isto não é JSON nenhum', // linha quebrada — ignorada
    JSON.stringify({ uuid: 'u2', timestamp: '2026-09-10T19:24:40.421Z', type: 'assistant' }),
    '', // linha vazia — ignorada
    JSON.stringify({ uuid: 'u3', timestamp: 'não é uma data' }) // timestamp inválido — ignorado
  ].join('\n')
  const mapa = mapaDeTimestamps(jsonl)
  ok(mapa.size === 2, `só as 2 linhas válidas entram: ${mapa.size}`)
  ok(mapa.get('u1') === Date.parse('2026-09-10T19:24:35.216Z'), 'u1 com o ms certo')
  ok(mapa.get('u2') === Date.parse('2026-09-10T19:24:40.421Z'), 'u2 com o ms certo')
  ok(!mapa.has('u3'), 'timestamp inválido não entra')
}

console.log('\n6. limparMarcadoresDeVoz')
{
  ok(
    JSON.stringify(limparMarcadoresDeVoz('Tá me ouvindo? [voz]')) ===
      JSON.stringify({ texto: 'Tá me ouvindo?', porVoz: true }),
    'tira [voz], marca porVoz'
  )
  ok(
    JSON.stringify(limparMarcadoresDeVoz('abre o arquivo [voz] [urgente]')) ===
      JSON.stringify({ texto: 'abre o arquivo', porVoz: true }),
    'tira [urgente] e [voz] juntos, nessa ordem'
  )
  ok(
    JSON.stringify(limparMarcadoresDeVoz('escrito, sem marcador nenhum')) ===
      JSON.stringify({ texto: 'escrito, sem marcador nenhum', porVoz: false }),
    'texto escrito: intacto, porVoz false'
  )
}

console.log('\n7. extrairRespostaA')
{
  ok(
    JSON.stringify(extrairRespostaA('[Respondendo diretamente à sua mensagem: «Trecho dela»]\n\nO que quis dizer?')) ===
      JSON.stringify({ texto: 'O que quis dizer?', respostaA: { trecho: 'Trecho dela' } }),
    'marcador no início: tira e devolve o trecho'
  )
  ok(
    JSON.stringify(extrairRespostaA('escrito, sem marcador nenhum')) === JSON.stringify({ texto: 'escrito, sem marcador nenhum' }),
    'sem marcador: intacto, respostaA ausente (nem `undefined` explícito no objeto)'
  )
  {
    const r = extrairRespostaA(
      '[Respondendo diretamente à sua mensagem: «ela disse «oi» pra mim»]\n\nEntendi.'
    )
    ok(r.texto === 'Entendi.', `trecho com «» DENTRO dele: texto depois do marcador correto — "${r.texto}"`)
    ok(
      r.respostaA?.trecho === 'ela disse «oi» pra mim',
      `trecho com «» dentro capturado inteiro (guloso até o ÚLTIMO »]) — "${r.respostaA?.trecho}"`
    )
  }
  ok(
    JSON.stringify(extrairRespostaA('[Respondendo diretamente à sua mensagem: «x»] sem linha em branco')) ===
      JSON.stringify({ texto: '[Respondendo diretamente à sua mensagem: «x»] sem linha em branco' }),
    'sem a linha em branco depois do marcador: não casa, texto intacto'
  )
}

console.log('\n8. paraItensDeHistorico — a conversão inteira, com fixtures reais')
{
  // Fixture inspirada na transcrição real (2026-09-11) de
  // ~/.claude/projects/C--Users-pierr-Mikoshi-workspace/*.jsonl.
  const mensagens = [
    { type: 'user', uuid: 'u1', message: { role: 'user', content: 'Tá me ouvindo? [voz]' } },
    // thinking sozinho — nunca aparece
    {
      type: 'assistant',
      uuid: 'a1',
      message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'ele quer saber se...' }] }
    },
    // dois blocos de TEXTO em mensagens assistant separadas, sem 'user' no
    // meio — agrupam num item mikoshi só, texto concatenado na ordem.
    {
      type: 'assistant',
      uuid: 'a2',
      message: { role: 'assistant', content: [{ type: 'text', text: 'Estou' }] }
    },
    {
      type: 'assistant',
      uuid: 'a3',
      message: { role: 'assistant', content: [{ type: 'text', text: ' aqui.' }] }
    },
    // pergunta seguinte
    { type: 'user', uuid: 'u2', message: { role: 'user', content: 'Que horas são? [voz]' } },
    // texto + ferramenta no mesmo bloco assistant
    {
      type: 'assistant',
      uuid: 'a4',
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Vou ver' },
          { type: 'tool_use', id: 't1', name: 'mcp__mikoshi__ver_a_tela', input: {} }
        ]
      }
    },
    // tool_result sozinho — nunca vira item, mas AINDA fecha o grupo mikoshi
    // em andamento (é um 'user' de verdade entre dois turnos dela, mesmo
    // invisível) — o próximo bloco assistant começa um item novo.
    {
      type: 'user',
      uuid: 'u3',
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [] }] }
    },
    {
      type: 'assistant',
      uuid: 'a5',
      message: { role: 'assistant', content: [{ type: 'text', text: 'São 21h.' }] }
    },
    // o aviso sintético de interrupção do SDK — nunca aparece
    {
      type: 'user',
      uuid: 'u4',
      message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] }
    },
    // a arquiteta chamando — vira nota, não fala do Jean
    {
      type: 'user',
      uuid: 'u5',
      message: {
        role: 'user',
        content: '[arquiteta:dkt] A arquiteta que conduz a atividade no projeto "dkt" parou e quer o seu ok.'
      }
    },
    // G.20 §3: "responder" — o marcador no início, COM [voz] no fim junto.
    {
      type: 'user',
      uuid: 'u6',
      message: {
        role: 'user',
        content: '[Respondendo diretamente à sua mensagem: «São 21h.»]\n\nTem certeza? [voz]'
      }
    },
    // G.20 §3: "responder" sem [voz], e o trecho com «» DENTRO dele.
    {
      type: 'user',
      uuid: 'u7',
      message: {
        role: 'user',
        content: '[Respondendo diretamente à sua mensagem: «ela disse «oi» de novo»]\n\nFaz sentido.'
      }
    }
  ]
  const timestamps = new Map([
    ['u1', 1000],
    ['a2', 1500],
    ['u2', 2000],
    ['a5', 3000],
    ['u5', 4000],
    ['u6', 5000],
    ['u7', 6000]
    // a1/a3/a4/u3/u4 de propósito sem entrada — cobre o "sem timestamp"
  ])
  const itens = paraItensDeHistorico(mensagens, timestamps)

  ok(
    itens.length === 8,
    `8 itens sobrevivem (thinking/tool_result/interrupção somem, sem virar item): ${itens.length} — ${JSON.stringify(itens)}`
  )
  ok(
    itens[0].tipo === 'jean' && itens[0].texto === 'Tá me ouvindo?' && itens[0].porVoz === true,
    'item 1: Jean, marcador tirado'
  )
  ok(itens[0].em === 1000, 'item 1: timestamp pelo mapa')
  ok(
    itens[1].tipo === 'mikoshi' && itens[1].texto === 'Estou aqui.' && itens[1].ferramentas.length === 0,
    `item 2: mikoshi, thinking não entrou no texto, dois blocos assistant concatenados — "${itens[1]?.texto}"`
  )
  ok(itens[1].em === 1500, 'item 2: timestamp do PRIMEIRO bloco do grupo (a2) — a3 não tem entrada no mapa')
  ok(itens[2].tipo === 'jean' && itens[2].texto === 'Que horas são?', 'item 3: Jean de novo')
  ok(
    itens[3].tipo === 'mikoshi' &&
      itens[3].texto === 'Vou ver' &&
      JSON.stringify(itens[3].ferramentas) === JSON.stringify(['ver_a_tela']),
    `item 4: mikoshi com ferramenta em nome curto — ${JSON.stringify(itens[3])}`
  )
  ok(itens[3].em === null, 'item 4: sem entrada no mapa (a4) — em null, nunca inventado')
  ok(
    itens[4].tipo === 'mikoshi' && itens[4].texto === 'São 21h.',
    `item 5: turno mikoshi PRÓPRIO — o tool_result (u3) fechou o grupo anterior: ${JSON.stringify(itens[4])}`
  )
  ok(itens[4].em === 3000, 'item 5: timestamp pelo mapa (a5)')
  ok(itens[5].tipo === 'nota' && itens[5].texto === 'aviso da arquiteta do dkt', 'item 6: nota da arquiteta')
  ok(itens[5].em === 4000, 'item 6: timestamp pelo mapa')
  ok(
    itens[2].respostaA === undefined,
    'item 3 (Jean sem "responder"): respostaA nunca aparece quando não tem marcador'
  )
  ok(
    itens[6].tipo === 'jean' &&
      itens[6].texto === 'Tem certeza?' &&
      itens[6].porVoz === true &&
      JSON.stringify(itens[6].respostaA) === JSON.stringify({ trecho: 'São 21h.' }),
    `item 7: "responder" + [voz] juntos, os dois tirados do texto — ${JSON.stringify(itens[6])}`
  )
  ok(
    itens[7].tipo === 'jean' &&
      itens[7].texto === 'Faz sentido.' &&
      itens[7].porVoz === false &&
      JSON.stringify(itens[7].respostaA) === JSON.stringify({ trecho: 'ela disse «oi» de novo' }),
    `item 8: "responder" sem [voz], trecho com «» dentro capturado inteiro — ${JSON.stringify(itens[7])}`
  )
}

console.log('\n9. sessionIdValido')
{
  for (const v of [
    '00566606-f549-42cd-9391-79f44565ab9f',
    'FA47A19F-6891-4E0D-9FD9-EB54593E253C'
  ]) {
    ok(sessionIdValido(v) === true, `aceita: ${v}`)
  }
  for (const v of ['', 'nao-e-uuid', '00566606-f549-42cd-9391', 123, null, undefined, '../../etc/passwd']) {
    ok(sessionIdValido(v) === false, `recusa: ${JSON.stringify(v)}`)
  }
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
