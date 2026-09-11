#!/usr/bin/env node
/**
 * TESTE SECO do G.15 (d) (docs/G15-VELOCIDADE-DA-COMUNICACAO.md §5) — "a
 * Arquiteta escreve a frase".
 *
 * Decisão do Jean (2026-09-11): a pergunta/aviso da arquiteta não passa mais
 * pelo modelo para virar fala — a frase nasce na própria ferramenta
 * (`fraseParaOJean`, arquiteta.ts) e viaja no JSON; sem ela (sessão presa a
 * um bundle anterior, ou um aviso que nunca teve modelo redigindo — `parada`,
 * `conflito`), um banco fixo por tipo cobre a ausência, sem chamar o modelo.
 *
 * Seco, como `testar-gate-do-plano.mjs`/`testar-releitura.mjs`: nenhum SSH,
 * nenhum Electron. Duas peças:
 *
 *  1. `src/main/fraseDaArquiteta.ts` — sem Electron, empacotado com esbuild e
 *     importado direto: o banco de frases (nunca vazio, sempre com o
 *     apelido), a linha de contexto da pergunta aberta (teto de 600
 *     caracteres, vazia sem pergunta) e a decisão fala-direto-vs-represa do
 *     modo discreto.
 *  2. `src/main/trabalho.ts` (`TrabalhoService`, também empacotado, mesmo
 *     molde de `testar-gate-do-plano.mjs`) — prova que o JSON de `pergunta`
 *     com e sem `frase` chega intacto em `aoPerguntar`/`perguntaEmAberto`: é
 *     a metade que fica do lado de cá da mudança (a ponte na VPS é outro
 *     arquivo, `ponte/ponte-arquiteta.mjs`, sem teste automatizado aqui —
 *     ver o roteiro de teste no app).
 *
 * Rode com `npm run test:aviso-direto`.
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { dirname, join } from 'path'
import { pathToFileURL, fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
// DENTRO de node_modules/ (já ignorado pelo git), não em os.tmpdir(): desde
// que trabalho.ts passou a importar `./sshVps` (G.15 alavanca (a), ssh2 como
// dependência de verdade), o bundle ESM precisa resolver `ssh2` como pacote
// EXTERNO em tempo de execução — e a resolução de specifier nu do Node sobe
// os ancestrais do arquivo procurando um `node_modules/<pacote>`. Um tmp fora
// da árvore do projeto nunca encontraria `ssh2`; aqui dentro, subir de
// `node_modules/.tmp-.../trabalho.mjs` até `node_modules/ssh2` funciona.
const tmp = mkdtempSync(join(RAIZ, 'node_modules', '.tmp-aviso-direto-'))

function empacotar(entrada, saida, externos = []) {
  execFileSync(
    'npx',
    [
      'esbuild',
      join(RAIZ, entrada),
      '--bundle',
      '--format=esm',
      '--platform=node',
      ...externos.map((e) => `--external:${e}`),
      `--outfile=${saida}`
    ],
    { stdio: 'pipe', shell: process.platform === 'win32' }
  )
  return saida
}

const bundleFrase = empacotar('src/main/fraseDaArquiteta.ts', join(tmp, 'fraseDaArquiteta.mjs'))
// `ssh2` fica EXTERNO (não empacotado) — o mesmo motivo do `--external:ws` em
// build:ponte:mesa: o que este teste prova é `tratarLinha`/`aoPerguntar`/
// `aoAvisar`, nada que use SSH de verdade (ver o comentário de `tmp` acima).
const bundleTrabalho = empacotar('src/main/trabalho.ts', join(tmp, 'trabalho.mjs'), ['ssh2'])

const { sortearFraseDoBanco, linhaDePerguntaAberta, canalDeFala, TETO_TEXTO_PERGUNTA_ABERTA } = await import(
  pathToFileURL(bundleFrase).href
)
const { TrabalhoService } = await import(pathToFileURL(bundleTrabalho).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

const TIPOS_PERGUNTA = ['gate-plano', 'pergunta', 'concluida', 'cancelada', 'parada', 'conflito']

// =============================================================================
console.log('\n1. sortearFraseDoBanco — nunca vazio, sempre com o apelido, nunca o modelo')
// =============================================================================
{
  for (const tipo of TIPOS_PERGUNTA) {
    // `aleatorio` fixo em 0 e quase-1: cobre a primeira e a última opção do banco.
    const primeira = sortearFraseDoBanco(tipo, 'dkt', () => 0)
    const ultima = sortearFraseDoBanco(tipo, 'dkt', () => 0.999999)
    ok(typeof primeira === 'string' && primeira.length > 0, `tipo "${tipo}": frase não vazia (índice 0)`)
    ok(primeira.includes('dkt'), `tipo "${tipo}": a frase leva o apelido do projeto`)
    ok(!primeira.includes('{apelido}'), `tipo "${tipo}": o placeholder foi substituído, não vazou cru`)
    ok(typeof ultima === 'string' && ultima.length > 0, `tipo "${tipo}": frase não vazia (última opção)`)
  }

  // Apelidos diferentes não podem ser confundidos — cada chamada é isolada.
  const a = sortearFraseDoBanco('concluida', 'dkt', () => 0)
  const b = sortearFraseDoBanco('concluida', 'outro-projeto', () => 0)
  ok(a.includes('dkt') && !a.includes('outro-projeto'), 'apelido "dkt" não vaza no de "outro-projeto"')
  ok(b.includes('outro-projeto'), 'apelido "outro-projeto" aparece na frase dele')

  // `aleatorio` fora de [0,1) não pode estourar o índice do array (defesa contra Math.random() de teste ruim).
  const foraDoRange = sortearFraseDoBanco('pergunta', 'dkt', () => 1.5)
  ok(typeof foraDoRange === 'string' && foraDoRange.length > 0, 'aleatorio() >= 1: ainda devolve frase válida (índice grampeado)')
}

// =============================================================================
console.log('\n2. linhaDePerguntaAberta — a linha de contexto (item 3 do §5)')
// =============================================================================
{
  ok(linhaDePerguntaAberta([]) === '', 'sem pergunta aberta: linha vazia — não some nada no prompt')

  const umaLinha = linhaDePerguntaAberta([{ apelido: 'dkt', tipo: 'gate-plano', texto: 'aprova o plano?' }])
  ok(umaLinha.includes('PERGUNTA ABERTA da arquiteta do dkt (gate-plano)'), 'uma pergunta: cabeçalho com apelido e tipo')
  ok(umaLinha.includes('aprova o plano?'), 'uma pergunta: o texto entra')
  ok(umaLinha.includes('responder_a_arquiteta'), 'uma pergunta: instrui a chamar responder_a_arquiteta')

  ok(
    TETO_TEXTO_PERGUNTA_ABERTA === 600,
    `o teto documentado é 600 (achado: ${TETO_TEXTO_PERGUNTA_ABERTA})`
  )
  const textoGigante = 'x'.repeat(2000)
  const linhaComTeto = linhaDePerguntaAberta([{ apelido: 'dkt', tipo: 'pergunta', texto: textoGigante }])
  ok(
    linhaComTeto.includes('x'.repeat(600)) && !linhaComTeto.includes('x'.repeat(601)),
    'texto acima de 600 caracteres: cortado exatamente no teto'
  )

  const duasPerguntas = linhaDePerguntaAberta([
    { apelido: 'dkt', tipo: 'gate-plano', texto: 'plano A' },
    { apelido: 'mikoshi-ponte', tipo: 'pergunta', texto: 'dúvida B' }
  ])
  ok(
    duasPerguntas.includes('dkt') && duasPerguntas.includes('mikoshi-ponte'),
    'duas perguntas abertas (projetos diferentes): as duas entram na linha'
  )
}

// =============================================================================
console.log('\n3. canalDeFala — fala direto vs. represa no modo discreto')
// =============================================================================
{
  ok(canalDeFala(false) === 'falar', 'sem discreto: fala na hora')
  ok(canalDeFala(true) === 'represar', 'com discreto: represa para depois (mesma régua dos lembretes)')
}

// =============================================================================
console.log('\n4. TrabalhoService — o JSON de "pergunta" com e sem `frase` (tratarLinha)')
// =============================================================================
{
  const projeto = { apelido: 'testes', host: 'mikoshi', pasta: '/home/jean/projetos/testes' }
  const fimMudo = { concluir: () => {}, abortar: () => {} }

  function montar() {
    const perguntadas = []
    const avisados = []
    const svc = new TrabalhoService({
      raizProjeto: RAIZ,
      log: { write: () => {} },
      projetos: { listar: () => [], obter: () => null, atualizarSessao: () => {} },
      emit: () => {},
      lixeira: { guardar: () => {} },
      aoPerguntar: (apelido, p) => perguntadas.push({ apelido, ...p }),
      aoAvisar: (apelido, a) => avisados.push({ apelido, ...a })
    })
    return { svc, perguntadas, avisados }
  }

  // COM frase: a ferramenta já escreveu — chega intacta em aoPerguntar.
  {
    const { svc, perguntadas } = montar()
    const COM_FRASE = JSON.stringify({
      event: 'pergunta',
      id: 'p1',
      tipo: 'gate-plano',
      texto: 'aprova o plano?',
      frase: 'A arquiteta do testes terminou o plano e quer o seu ok.'
    })
    await svc['tratarLinha'](projeto, 'arquiteta', COM_FRASE, null, fimMudo)
    ok(perguntadas.length === 1, 'aoPerguntar foi chamado uma vez')
    ok(
      perguntadas[0]?.frase === 'A arquiteta do testes terminou o plano e quer o seu ok.',
      'aoPerguntar RECEBE a frase que a ferramenta escreveu, sem alteração'
    )
    ok(svc.perguntaEmAberto('testes')?.frase === perguntadas[0].frase, 'perguntaEmAberto também carrega a frase')
  }

  // SEM frase (JSON de uma sessão presa a um bundle anterior): não quebra, e o campo simplesmente não aparece.
  {
    const { svc, perguntadas } = montar()
    const SEM_FRASE = JSON.stringify({
      event: 'pergunta',
      id: 'p2',
      tipo: 'pergunta',
      texto: 'qual biblioteca você prefere?'
    })
    await svc['tratarLinha'](projeto, 'arquiteta', SEM_FRASE, null, fimMudo)
    ok(perguntadas.length === 1, 'aoPerguntar foi chamado mesmo sem frase — nada trava')
    ok(!('frase' in perguntadas[0]), 'sem frase no JSON: o campo não aparece (não vira "frase: undefined")')
    ok(perguntadas[0].texto === 'qual biblioteca você prefere?', 'o texto completo continua chegando normalmente')
  }

  // O mesmo, do lado do AVISO (concluida com frase).
  {
    const { svc, avisados } = montar()
    const AVISO_COM_FRASE = JSON.stringify({
      event: 'aviso',
      id: 'a1',
      tipo: 'concluida',
      texto: 'A atividade **X** foi concluída.',
      atividade: { titulo: 'X', slug: 'testes-x' },
      frase: 'A arquiteta do testes concluiu a atividade X.'
    })
    await svc['tratarLinha'](projeto, 'arquiteta', AVISO_COM_FRASE, null, fimMudo)
    ok(avisados.length === 1, 'aoAvisar foi chamado uma vez')
    ok(avisados[0]?.frase === 'A arquiteta do testes concluiu a atividade X.', 'aoAvisar RECEBE a frase')
  }
  {
    const { svc, avisados } = montar()
    const AVISO_SEM_FRASE = JSON.stringify({
      event: 'aviso',
      id: 'a2',
      tipo: 'parada',
      texto: 'A sessão está sem progresso há um tempo.'
    })
    await svc['tratarLinha'](projeto, 'arquiteta', AVISO_SEM_FRASE, null, fimMudo)
    ok(avisados.length === 1, 'aoAvisar foi chamado mesmo sem frase (tipo "parada" nunca manda)')
    ok(!('frase' in avisados[0]), 'sem frase no JSON: o campo não aparece em aoAvisar também')
  }
}

rmSync(tmp, { recursive: true, force: true })
console.log(falhas ? `\n${falhas} falha(s)` : '\n✓ tudo passou')
process.exit(falhas ? 1 : 0)
