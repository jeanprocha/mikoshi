#!/usr/bin/env node
/**
 * TESTE SECO do canal de aviso e do canal de recado (itens 2, 4 e 5 de
 * docs/PONTOS-FRACOS-ARQUITETA.md).
 *
 * Seco quer dizer: **nenhuma sessão de modelo é aberta**. Os três itens são o
 * mesmo mecanismo — arquivo sentinela durável + quem drena — e mecanismo se
 * testa mecanicamente. O que custa dinheiro (uma atividade de verdade) fica
 * para o teste no app, que é decisão do Jean.
 *
 * O que ele prova, em ordem:
 *
 *  1. **O vigia avisa quando a sessão viva para de andar** (item 5). Um HOME
 *     falso na VPS, uma atividade cuja impressão digital nunca muda, um tmux de
 *     mentira com o nome certo — e o vigia rodado à mão, tique a tique. O aviso
 *     tem de aparecer no 6º tique, não antes, e **não pode ser reescrito** nos
 *     tiques seguintes: repetir o alarme a cada tique é o defeito que o pulso
 *     já tem, e o item 5 existe para não repeti-lo.
 *  2. **O protocolo de drenagem do app** (item 2): os MESMOS comandos que
 *     `avisoPendente` e `entregarAviso` disparam por ssh — `cat … || true` e o
 *     `rm -f` depois de entregue. É a metade remota do outbox; a metade em
 *     TypeScript não roda fora do Electron, mas o que pode quebrar aqui é o
 *     shell, não o `JSON.parse`.
 *  3. **O recado chega no retorno da ferramenta** (item 4), e isto roda LOCAL:
 *     o bundle é importado de verdade e uma ferramenta é chamada de verdade,
 *     com um `.recado.json` esperando. O texto de volta tem de trazer o recado
 *     anexado, e o arquivo tem de ter sido consumido.
 *  4. **Concluir grava o aviso junto com a conclusão** (item 2, o lado que
 *     escreve): o ciclo inteiro pelas ferramentas de verdade, num HOME
 *     temporário — abrir, planejar, aprovar, concluir — e o aviso tem de sair
 *     UMA vez, com a consolidação, a deriva do plano E as três parcelas do
 *     custo (fases + condução = total, G.24 A3) dentro.
 *  5. **O aviso não corta no meio da palavra** (G.24 A3, item 2): um texto
 *     que cabe no teto sai inteiro; um texto que estoura corta na fronteira
 *     de FRASE mais próxima, marcado com "…" — nunca em silêncio, nunca no
 *     meio de uma palavra.
 *
 * Rode com `npm run test:avisos`. Sem acesso ao `ssh mikoshi`, as duas
 * primeiras partes são PULADAS (e dizem que foram) em vez de falharem: as duas
 * locais continuam valendo numa máquina desconectada.
 */
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { comSpecAprovada } from './apoio-spec-aprovada.mjs'

const HOST = process.env.MIKOSHI_HOST || 'mikoshi'
/** Onde o HOME falso mora na VPS. Fora de `~/atividades` de propósito: o vigia de verdade não pode enxergar isto. */
const FALSO = '~/.teste-vigia'
const APELIDO = 'teste-vigia'
const CHAVE = `arq-${APELIDO}`
const TMUX = `mikoshi-${CHAVE}`

let falhas = 0
let pulados = 0

function ok(nome, condicao, detalhe = '') {
  if (condicao) {
    console.log(`  ✓ ${nome}`)
  } else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? ` — ${detalhe}` : ''}`)
  }
}

function ssh(comando) {
  return execFileSync('ssh', ['-o', 'BatchMode=yes', HOST, comando], {
    encoding: 'utf8',
    timeout: 60_000
  })
}

function temSsh() {
  try {
    ssh('true')
    return true
  } catch {
    return false
  }
}

/** O `atividade.json` mínimo que o vigia lê. A impressão digital é `estado` + estado/tentativa de cada fase. */
function atividadeJson(estadoFase) {
  return JSON.stringify({
    apelido: APELIDO,
    slug: 'teste-vigia-parada',
    titulo: 'Atividade de teste do vigia',
    objetivo: 'provar que o aviso de parada sai uma vez só',
    estado: 'executando',
    custoTotalUsd: 1.23,
    fases: [
      { numero: 1, nome: 'a', estado: 'ok', tentativa: 1 },
      { numero: 2, nome: 'b', estado: estadoFase, tentativa: 1 }
    ]
  })
}

function limparVps() {
  ssh(`tmux kill-session -t '${TMUX}' 2>/dev/null; rm -rf ${FALSO}; true`)
}

function parteVigia() {
  console.log('\n1) O vigia avisa a sessão viva que parou de andar (item 5)')
  limparVps()
  const pastaAtividade = `${FALSO}/atividades/${APELIDO}-parada`
  ssh(
    [
      `mkdir -p ${pastaAtividade} ${FALSO}/mikoshi-ponte/sessoes`,
      `cat > ${pastaAtividade}/atividade.json <<'FIM'\n${atividadeJson('em-curso')}\nFIM`,
      `: > ${FALSO}/mikoshi-ponte/sessoes/${CHAVE}.jsonl`,
      // Um tmux de mentira com o nome que o vigia procura: é assim que ele
      // decide que a sessão está VIVA, e é o ramo que este teste exercita.
      `tmux new-session -d -s '${TMUX}' 'sleep 600'`
    ].join('\n')
  )

  const tique = () => ssh(`HOME=$(eval echo ${FALSO}) node ~/mikoshi-ponte/vigia.mjs`)
  const existeAviso = () =>
    ssh(`test -f ${FALSO}/mikoshi-ponte/sessoes/${CHAVE}.aviso.json && echo SIM || echo NAO`).trim()

  // Tique 1 é a linha de base (a impressão anterior está vazia); a contagem de
  // tiques PARADOS começa no 2. O aviso sai quando ela chega a 6 — o 7º tique.
  for (let i = 1; i <= 7; i++) {
    tique()
    if (i < 7) ok(`tique ${i}: nada de aviso ainda`, existeAviso() === 'NAO')
  }
  ok('6 tiques com a mesma impressão: o aviso apareceu', existeAviso() === 'SIM')

  const conteudo = ssh(`cat ${FALSO}/mikoshi-ponte/sessoes/${CHAVE}.aviso.json`)
  let aviso = null
  try {
    aviso = JSON.parse(conteudo)
  } catch {
    // cai no ok() abaixo
  }
  ok('o aviso é JSON com tipo "parada"', aviso?.tipo === 'parada', conteudo.slice(0, 200))
  ok(
    'o aviso diz há quanto tempo, em que fase e com que custo',
    typeof aviso?.texto === 'string' &&
      /30 minutos/.test(aviso.texto) &&
      /fase 2/.test(aviso.texto) &&
      /US\$ 1\.23/.test(aviso.texto),
    aviso?.texto?.slice(0, 300)
  )
  ok('o aviso traz título e slug da atividade', Boolean(aviso?.atividade?.slug))

  // A parte que mais importa: o alarme não pode virar ruído.
  const antes = ssh(`md5sum ${FALSO}/mikoshi-ponte/sessoes/${CHAVE}.aviso.json`).split(' ')[0]
  tique()
  tique()
  const depois = ssh(`md5sum ${FALSO}/mikoshi-ponte/sessoes/${CHAVE}.aviso.json`).split(' ')[0]
  ok('mais dois tiques parados NÃO reescrevem o aviso', antes === depois)

  // E a sessão continua de pé: avisar não é matar.
  ok(
    'a sessão nunca foi morta pelo vigia',
    ssh(`tmux has-session -t '${TMUX}' 2>/dev/null && echo VIVA || echo MORTA`).trim() === 'VIVA'
  )
  limparVps()
}

function parteDrenagem() {
  console.log('\n2) O app drena o aviso e só então apaga o arquivo (item 2)')
  const arq = `~/mikoshi-ponte/sessoes/${CHAVE}.aviso.json`
  const fabricado = {
    id: 'teste-1',
    tipo: 'concluida',
    em: new Date().toISOString(),
    atividade: { titulo: 'Atividade de teste', slug: 'teste-vigia-parada' },
    texto: 'A atividade **Atividade de teste** foi concluída.'
  }
  ssh(`mkdir -p ~/mikoshi-ponte/sessoes && cat > ${arq} <<'FIM'\n${JSON.stringify(fabricado)}\nFIM`)

  // O comando EXATO do `avisoPendente`.
  const lido = ssh(`cat ${arq} 2>/dev/null || true`)
  let aviso = null
  try {
    aviso = JSON.parse(lido)
  } catch {
    // cai no ok() abaixo
  }
  ok('o aviso fabricado é lido pelo `cat … || true`', aviso?.texto === fabricado.texto)

  // O comando EXATO do `entregarAviso`, que só roda DEPOIS de entregue.
  ssh(`rm -f ${arq}`)
  ok(
    'o arquivo some depois da entrega',
    ssh(`test -f ${arq} && echo SIM || echo NAO`).trim() === 'NAO'
  )
  // E o mesmo `cat … || true` num arquivo que não existe devolve vazio, não erro.
  ok(
    'sem aviso, a leitura devolve vazio (e não estoura)',
    ssh(`cat ${arq} 2>/dev/null || true`) === ''
  )
}

async function parteRecado() {
  console.log('\n3) O recado chega anexado ao retorno da ferramenta (item 4)')
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-recado-'))
  const arquivoRecado = join(base, 'recado.json')
  const bundle = pathToFileURL(join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')).href
  const { criarFerramentasArquiteta } = await import(bundle)

  // O mesmo consumo que a ponte faz: lê e apaga, porque quem consumiu é quem sabe.
  const recadoPendente = () => {
    try {
      const r = JSON.parse(readFileSync(arquivoRecado, 'utf8'))
      rmSync(arquivoRecado, { force: true })
      return String(r.texto ?? '').trim() || null
    } catch {
      return null
    }
  }

  const eventos = []
  const servidor = criarFerramentasArquiteta({
    home: base,
    base,
    projeto: { apelido: APELIDO, pasta: base, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: (e) => eventos.push(e),
    perguntar: async () => ({ texto: '', aprovado: false }),
    avisar: () => {},
    recadoPendente
  })
  // `estado_da_atividade` é a escolha certa para isto: é a única que não muda
  // NADA (sem atividade em curso, ela só relata que não há) — o que sobra no
  // texto de volta é o que este item acrescentou.
  const ferramenta = servidor.instance._registeredTools?.estado_da_atividade
  ok('a ferramenta de leitura existe no servidor', Boolean(ferramenta))
  if (!ferramenta) return

  // `handler` é como o servidor MCP do SDK guarda o corpo da ferramenta — o
  // mesmo miolo que o `ferramentaEstrita.ts` já mexe (`_registeredTools`).
  const chamar = async () => (await ferramenta.handler({}, {})).content[0].text

  const semRecado = await chamar()
  ok('sem recado, o resultado sai como sempre', !semRecado.includes('Recado do Jean'))

  writeFileSync(
    arquivoRecado,
    JSON.stringify({ texto: 'para com essa abordagem, tenta X' }),
    'utf8'
  )
  const comRecado = await chamar()
  ok(
    'com recado, ele vem anexado ao resultado',
    comRecado.includes('📩') && comRecado.includes('para com essa abordagem, tenta X'),
    comRecado.slice(-200)
  )
  ok(
    'a entrega vira evento para o espelho',
    eventos.some((e) => e.event === 'recado-entregue')
  )

  const depois = await chamar()
  ok('o recado é entregue UMA vez só', !depois.includes('Recado do Jean'))
  rmSync(base, { recursive: true, force: true })
}

/**
 * O outro lado do item 2: a CONCLUSÃO grava o aviso junto com a mudança de
 * estado, e não por um observador depois. Roda local, com `fs` de verdade e o
 * bundle de verdade — o que não roda aqui é o executor, então a fase é dada
 * como feita no disco em vez de executada (é fixture, e está dito).
 */
async function parteConclusao() {
  console.log('\n4) Concluir a atividade grava o aviso, junto com a conclusão (item 2)')
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-aviso-'))
  // `iniciar_atividade` recusa projeto sem `.IA` (o onboarding tem de ter
  // rodado) — aqui a pasta vazia basta, é só a trava querendo existir.
  mkdirSync(join(base, '.IA'), { recursive: true })
  const bundle = pathToFileURL(join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')).href
  const { criarFerramentasArquiteta } = await import(bundle)

  const avisos = []
  const servidor = criarFerramentasArquiteta({
    home: base,
    base,
    projeto: { apelido: APELIDO, pasta: base, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async () => ({ texto: 'pode ir', aprovado: true }),
    avisar: (a) => avisos.push(a)
  })
  const chamar = comSpecAprovada(base, async (nome, args) =>
    (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text)

  await chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
    titulo: 'Aviso de conclusão',
    objetivo: 'provar que concluir escreve o aviso durável'
  })
  await chamar('definir_fases', {
    fases: [
      {
        nome: 'a única fase',
        instrucao: 'não faz nada, é teste seco',
        teste: 'nada a testar, é teste seco',
        depende: []
      }
    ],
    // Obrigatórios desde 2026-09-08 — o plano não nasce mais sem um "pronto"
    // da atividade inteira (definirFases recusa vazio e recusa marcador).
    escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'o aviso durável aparece no disco depois de concluir_atividade',
    criterios_aceite: 'o canal de aviso entrega uma vez só e não reescreve o arquivo'
  })
  await chamar('aprovar_plano', {
    resumo: 'uma fase só, que não faz nada — isto é um teste seco do canal de aviso',
    decisoes: 'nada'
  })

  // FIXTURE: dar a fase por feita no disco. Marcá-la pelo caminho normal
  // exigiria `executar_fase`, que abre uma sessão de modelo — e o combinado
  // deste script é não abrir nenhuma.
  const pastaAtiv = join(base, 'atividades', readdirSync(join(base, 'atividades'))[0])
  const arq = join(pastaAtiv, 'atividade.json')
  const estado = JSON.parse(readFileSync(arq, 'utf8'))
  estado.fases[0].estado = 'ok'
  writeFileSync(arq, JSON.stringify(estado, null, 2), 'utf8')

  const saida = await chamar('concluir_atividade', {
    resultado: 'nada foi feito, é teste seco',
    consolidacao: 'não havia o que commitar: nenhum arquivo versionável mudou',
    // G.24 §3.C: campo obrigatório desde esta etapa — "nada" é resposta legítima.
    nao_confirmado: 'nada'
  })
  ok('a conclusão foi aceita', saida.includes('concluída'), saida.slice(0, 200))
  ok('a conclusão escreveu exatamente UM aviso', avisos.length === 1)
  const aviso = avisos[0]
  ok('o aviso é do tipo "concluida"', aviso?.tipo === 'concluida')
  ok('o aviso identifica a atividade', aviso?.atividade?.titulo === 'Aviso de conclusão')
  ok(
    'o texto traz a consolidação e a deriva do plano',
    /não havia o que commitar/.test(aviso?.texto ?? '') &&
      /Deriva do plano/.test(aviso?.texto ?? ''),
    aviso?.texto?.slice(0, 300)
  )
  // G.24 A3 (docs/G24-ANALISE-DE-USO-E-UX.md §3.A): o aviso cita as TRÊS
  // parcelas do custo (fases + condução = total) — antes desta etapa o
  // campo não aparecia no texto nenhum, só no historico.md.
  ok(
    'o aviso cita fases + condução = total do custo',
    /\*\*Custo da atividade:\*\* US\$ [\d.]+ — fases US\$ [\d.]+ \+ condução US\$ [\d.]+/.test(
      aviso?.texto ?? ''
    ),
    aviso?.texto?.slice(-200)
  )
  rmSync(base, { recursive: true, force: true })
}

/**
 * G.24 A3, o segundo item: o aviso de conclusão saía com Consolidação e
 * Resultado cortados em ~500/600 caracteres, no meio da palavra, sem
 * nenhuma marca. Este teste prova as duas pontas do conserto: um texto que
 * CABE sai INTEIRO (sem "…"), e um texto que estoura o teto sai cortado na
 * fronteira de FRASE (nunca no meio da palavra) e sempre marcado com "…".
 */
async function parteAvisoNaoCortaNoMeioDaPalavra() {
  console.log('\n5) O aviso não corta no meio da palavra (item 2 do A3)')
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-aviso-corte-'))
  mkdirSync(join(base, '.IA'), { recursive: true })
  const bundle = pathToFileURL(join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')).href
  const { criarFerramentasArquiteta } = await import(bundle)

  const avisos = []
  const servidor = criarFerramentasArquiteta({
    home: base,
    base,
    projeto: { apelido: APELIDO, pasta: base, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async () => ({ texto: 'pode ir', aprovado: true }),
    avisar: (a) => avisos.push(a)
  })
  const chamar = comSpecAprovada(base, async (nome, args) =>
    (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text)

  await chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
    titulo: 'Aviso sem corte no meio',
    objetivo: 'provar que o aviso longo corta em fronteira de frase, marcado com …'
  })
  await chamar('definir_fases', {
    fases: [
      { nome: 'a única fase', instrucao: 'não faz nada, é teste seco', teste: 'nada a testar', depende: [] }
    ],
    escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'o texto do aviso não corta no meio da palavra',
    criterios_aceite: 'texto curto sai inteiro; texto longo corta em fronteira de frase, com …'
  })
  await chamar('aprovar_plano', { resumo: 'uma fase só, teste seco', decisoes: 'nada' })
  const pastaAtiv = join(base, 'atividades', readdirSync(join(base, 'atividades'))[0])
  const arq = join(pastaAtiv, 'atividade.json')
  const estado = JSON.parse(readFileSync(arq, 'utf8'))
  estado.fases[0].estado = 'ok'
  writeFileSync(arq, JSON.stringify(estado, null, 2), 'utf8')

  // Uma frase curta (cabe inteira) + muitas frases longas atrás, para
  // estourar de sobra o teto de 1600 e forçar o corte a cair numa fronteira
  // de frase (o `. ` entre elas), nunca no meio de uma palavra.
  //
  // O texto LONGO vai na `consolidacao`, não no `resultado`: desde a G.25
  // (2cc1164) o `resultado` tem teto de 1200 caracteres e é RECUSADO acima
  // disso, então nunca chega aos 1600 do aviso e o corte de `resultado` não
  // acontece mais. A `consolidacao` não tem teto de entrada (só o do aviso),
  // então é nela que o corte em fronteira de frase ainda acontece.
  const curto = 'nada foi commitado, é teste seco'
  const longo = Array.from(
    { length: 80 },
    (_, i) => `Esta é a frase número ${i} do texto de teste, escrita para estourar o limite`
  ).join('. ')

  const saida = await chamar('concluir_atividade', {
    resultado: curto,
    consolidacao: longo,
    // G.24 §3.C: campo obrigatório desde esta etapa.
    nao_confirmado: 'nada'
  })
  ok('a conclusão de propósito longa foi aceita', saida.includes('concluída'), saida.slice(0, 150))
  const aviso = avisos[0]

  const blocoCurto = aviso?.texto?.match(/\*\*Resultado:\*\* ([\s\S]*?)\n\n\*\*Deriva/)?.[1] ?? ''
  ok(
    'texto que CABE (o resultado curto) sai inteiro, sem "…"',
    blocoCurto === curto,
    blocoCurto
  )

  const blocoResultado = aviso?.texto?.match(/\*\*Consolidação:\*\* ([\s\S]*?)\n\n\*\*Resultado:/)?.[1] ?? ''
  ok('texto que ESTOURA o teto sai marcado com "…"', blocoResultado.endsWith('…'), blocoResultado.slice(-60))
  ok(
    'o corte cai bem depois de um ponto final (fronteira de FRASE, não no meio da palavra)',
    /\.\s*…$/.test(blocoResultado),
    blocoResultado.slice(-60)
  )
  const semReticencias = blocoResultado.slice(0, -1).trimEnd()
  ok(
    'o texto cortado é um PREFIXO exato do original — nada foi reescrito, só cortado',
    longo.startsWith(semReticencias),
    `esperado prefixo de: ${longo.slice(0, 80)}…`
  )
  ok(
    'o corte respeitou o teto (não cortou perto do fim, e não excedeu por muito)',
    blocoResultado.length <= 1620 && blocoResultado.length > 1000,
    `tamanho=${blocoResultado.length}`
  )

  rmSync(base, { recursive: true, force: true })
}

/**
 * G.24 A5 (docs/G24-ANALISE-DE-USO-E-UX.md §3.A, item 19): a FIAÇÃO entre
 * `arquiteta.ts` e `atividades.ts` — `opts.copiarSessaoParaAtividade` chega
 * até `AtividadeService.arquivarPasta` (`antesDeArquivar`) e é chamada com
 * a pasta ANTES do `renameSync` para o backlog. O mecanismo de cópia em si
 * (`copiarSessaoParaAtividade`, o jsonl virando `sessao.jsonl`) já tem teste
 * próprio, seco, em `scripts/testar-log-por-atividade.mjs` — aqui só
 * importa o FIO: quem chama, com o quê, e em que ordem.
 */
async function parteFiacaoDoLogPorAtividade() {
  console.log('\n6) A cópia do jsonl é chamada ANTES de mover a pasta para o backlog (item 19 do A5)')
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-fiacao-log-'))
  mkdirSync(join(base, '.IA'), { recursive: true })
  const bundle = pathToFileURL(join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')).href
  const { criarFerramentasArquiteta } = await import(bundle)

  const chamadas = []
  const servidor = criarFerramentasArquiteta({
    home: base,
    base,
    projeto: { apelido: APELIDO, pasta: base, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async () => ({ texto: 'pode ir', aprovado: true }),
    avisar: () => {},
    copiarSessaoParaAtividade: (pastaAtividade) => {
      chamadas.push({ pastaAtividade, existiaAindaEmAtividades: existsSync(pastaAtividade) })
    }
  })
  const chamar = comSpecAprovada(base, async (nome, args) =>
    (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text)

  await chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
    titulo: 'Fiação do log por atividade',
    objetivo: 'provar que a cópia do jsonl é chamada antes do arquivamento'
  })
  await chamar('definir_fases', {
    fases: [{ nome: 'única', instrucao: 'nada, é teste seco', teste: 'nada', depende: [] }],
    escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'a fiação chama copiarSessaoParaAtividade antes de mover a pasta',
    criterios_aceite: 'a pasta recebida ainda existe em atividades/ no momento da chamada'
  })
  await chamar('aprovar_plano', { resumo: 'uma fase só, teste seco', decisoes: 'nada' })

  const nomePasta = readdirSync(join(base, 'atividades'))[0]
  const pastaEsperada = join(base, 'atividades', nomePasta)
  const arq = join(pastaEsperada, 'atividade.json')
  const estado = JSON.parse(readFileSync(arq, 'utf8'))
  estado.fases[0].estado = 'ok'
  writeFileSync(arq, JSON.stringify(estado, null, 2), 'utf8')

  ok('antes de concluir, ninguém chamou a cópia ainda', chamadas.length === 0)
  await chamar('concluir_atividade', {
    resultado: 'nada, teste seco',
    consolidacao: 'nada a commitar',
    // G.24 §3.C: campo obrigatório desde esta etapa.
    nao_confirmado: 'nada'
  })

  ok('concluir_atividade chamou copiarSessaoParaAtividade exatamente uma vez', chamadas.length === 1)
  ok(
    'chamou com a pasta certa (a mesma de atividades/<slug>)',
    chamadas[0]?.pastaAtividade === pastaEsperada,
    `recebido=${chamadas[0]?.pastaAtividade} esperado=${pastaEsperada}`
  )
  ok(
    'chamou ANTES do renameSync: a pasta ainda existia em atividades/ na hora da chamada',
    chamadas[0]?.existiaAindaEmAtividades === true
  )
  ok('depois de concluir, a pasta NÃO está mais em atividades/ (foi arquivada)', !existsSync(pastaEsperada))

  rmSync(base, { recursive: true, force: true })
}

async function main() {
  console.log('Teste seco dos avisos e do recado (nenhuma sessão de modelo é aberta)')
  if (temSsh()) {
    try {
      parteVigia()
      parteDrenagem()
    } finally {
      try {
        limparVps()
      } catch {
        // limpeza é cortesia; o que importa já foi medido
      }
    }
  } else {
    pulados += 2
    console.log(`\n(1 e 2 PULADOS: sem acesso a \`ssh ${HOST}\` — são testes da VPS)`)
  }
  await parteRecado()
  await parteConclusao()
  await parteAvisoNaoCortaNoMeioDaPalavra()
  await parteFiacaoDoLogPorAtividade()

  console.log(
    `\n${falhas ? `✗ ${falhas} falha(s)` : '✓ tudo passou'}${pulados ? ` · ${pulados} parte(s) pulada(s)` : ''}`
  )
  process.exit(falhas ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
