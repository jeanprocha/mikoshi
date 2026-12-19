#!/usr/bin/env node
/**
 * `npm run test:publicacao-instancia` — lote B4 (19/12/2026): `publicar_no_ambiente` numa atividade que roda numa INSTÂNCIA do notebook.
 *
 * Seco e de ponta a ponta: a ferramenta de verdade (`ponte/arquiteta.bundle.mjs`) com `MIKOSHI_ACAO_BASE` no ambiente, o cliente do canal de verdade e um
 * "executor de mentira" que faz o que o contrato manda o de verdade fazer — confere o cartão contra o pedido (a `acao` e o texto que o dono leu), copia cada origem
 * para uma pasta de espera e roda a CLI `ambiente.mjs plano` / `plano-sem-cartao` DE VERDADE contra a "VPS" (uma pasta com a ficha DELA e um ssh de mentira). Nenhum
 * segredo, nenhuma VPN, nenhum ssh de verdade.
 *
 * O que prova:
 *  1. O caminho do cartão: o build roda na instância ANTES do cartão; o cartão "Executar o plano" leva `acao` (os mesmos passos, conferências e impressões digitais
 *     do pedido) e um texto com cada comando, destino e impressão digital; só depois do clique o plano vai à VPS; o resultado, `publicacao.md`, o plano aprovado e a
 *     fase são os de sempre.
 *  2. O build que falha para tudo antes do cartão (nada pedido à VPS, o Jean não é consultado); build depois de um passo do servidor é recusado cedo.
 *  3. A publicação dispensada (ok do plano): sem cartão, `autorizacao: "plano"`; se a ficha DA VPS não dispensa, nada roda e o resultado diz que a ficha que vale é a dela.
 *  4. O conteúdo que muda depois do ok, a VPS que não responde e o Jean que não aprova: nada conta como publicado.
 *  5. Fora da instância nada muda: o cartão de sempre, sem `acao`, e o plano roda pelo caminho local.
 */
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { comSpecAprovada } from './apoio-spec-aprovada.mjs'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 1200).replace(/\n/g, '\n      ')}` : ''}`)
  }
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

const BUNDLE = join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
if (!existsSync(BUNDLE)) {
  console.error('não achei ponte/arquiteta.bundle.mjs — gere com: npm run build:ponte')
  process.exit(1)
}
const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-pub-instancia-'))

// ------------------------------------------------------------------------------------------------ o servidor de mentira
// ANTES de importar a ponte: `ambiente.mjs` lê estas variáveis na carga do módulo.
const logDoSsh = join(raiz, 'ssh.log')
writeFileSync(logDoSsh, '')
const dubleSsh = join(raiz, 'ssh-duble.mjs')
writeFileSync(
  dubleSsh,
  [
    "import { appendFileSync } from 'node:fs'",
    "const script = process.argv[process.argv.length - 1] || ''",
    "appendFileSync(process.env.FAKE_SSH_LOG, script + '\\n')",
    "if (script.includes(\"tar -C '\")) {",
    "  process.stdin.on('data', () => {})",
    "  process.stdin.on('end', () => { process.stdout.write('2\\n'); process.exit(0) })",
    "} else if (script.includes('FALHA')) { process.stderr.write('falha simulada do servidor\\n'); process.exit(3)",
    "} else if (script.includes('cat versao.txt')) { process.stdout.write('6.6.0.1\\n'); process.exit(0)",
    "} else { process.stdout.write('feito: ' + script + '\\n'); process.exit(0) }"
  ].join('\n')
)
process.env.AMBIENTE_SSH_CMD = dubleSsh
process.env.FAKE_SSH_LOG = logDoSsh
process.env.AMBIENTE_ACESSOS_DIR = join(raiz, 'acessos')
process.env.AMBIENTE_PROJETOS_JSON = join(raiz, 'acessos', 'projetos.json')
process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 'Teste'
process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 't@t'
delete process.env.MIKOSHI_ACAO_BASE
delete process.env.MIKOSHI_EXECUTOR
const chamadasAoSsh = () => readFileSync(logDoSsh, 'utf8').split('\n').filter(Boolean)
const limparLog = () => writeFileSync(logDoSsh, '')

const { criarFerramentasArquiteta, lerPlanoAprovado } = await import(pathToFileURL(BUNDLE).href)

// ------------------------------------------------------------------------------------------------ apoio
const APELIDO = 'b4'
const BUILD = 'mkdir -p dist && echo conteudo > dist/index.html && echo build-ok'
const DESTINO = '/var/www/html/c7/web/6.6.0.novo'
const PASSOS = [
  { tipo: 'build', repositorio: APELIDO, comando: BUILD },
  { tipo: 'enviar', origem: 'dist', destino: DESTINO },
  { tipo: 'comando', comando: 'mv 6.6.0 6.6.0.anterior' },
  { tipo: 'comando', comando: 'mv 6.6.0.novo 6.6.0' }
]
const CONFERIR = [{ comando: 'cat versao.txt', esperado_texto: '6.6.0.1' }]
const PORQUE = 'Publica a versão 6.6.0.1 do site em homologação, trocando a pasta no ar de uma vez.'
const OK_DO_CARTAO = 'Executar o plano — Roda exatamente estes passos, nesta ordem, uma vez, e depois as conferências.'
const PRONTO = { escopo_de_teste: 'o que a fase mexe', teste_final: 'teste seco: nada a rodar de ponta a ponta', criterios_aceite: 'teste seco: nenhum resultado a cobrar' }
const APROVAR = { resumo: 'fases de ambiente de teste seco', decisoes: 'nenhuma decisão: é teste seco' }

const ficha = (extra = {}) =>
  JSON.stringify({
    homologacao: {
      host: 'h-hml',
      pasta: '/var/www/html/c7/web',
      branchBase: 'homolog',
      escrita: true,
      publicacao: { receita: ['envie para .novo', 'troque no ar'], build: { [APELIDO]: BUILD }, aposMerge: { passos: [{ tipo: 'comando', comando: 'mv 6.6.0 6.6.0.anterior' }], conferir: [] } },
      ...extra
    },
    producao: { host: 'h-prod', pasta: '/var/www/html/c7/web', branchBase: 'master' }
  })

/**
 * Um laboratório: a casa (HOME) própria, o projeto da INSTÂNCIA em `projetos/b4` e o da "VPS" em `vps/b4` (cada um com a sua ficha: elas podem divergir),
 * as ferramentas de verdade e um `perguntar` que guarda cada cartão pelo id (é o que o executor confere).
 */
function laboratorio({ fichaDaInstancia = ficha(), fichaDaVps = fichaDaInstancia } = {}) {
  const home = mkdtempSync(join(raiz, 'casa-'))
  const projeto = join(home, 'projetos', APELIDO)
  const projetoDaVps = join(home, 'vps', APELIDO)
  for (const [pasta, conteudo] of [[projeto, fichaDaInstancia], [projetoDaVps, fichaDaVps]]) {
    mkdirSync(join(pasta, 'docs', '.IA', 'environment'), { recursive: true })
    writeFileSync(join(pasta, 'docs', '.IA', 'environment', 'ambientes.json'), conteudo)
  }
  const perguntas = []
  const cartoes = []
  const cartaoPorId = new Map()
  const eventos = []
  const servidor = criarFerramentasArquiteta({
    home,
    base: home,
    projeto: { apelido: APELIDO, pasta: projeto },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: (e) => eventos.push(e),
    perguntar: async (p) => {
      perguntas.push(p)
      if (p.opcoes?.some((o) => /^Executar/.test(o.rotulo))) {
        const resposta = cartoes.shift() ?? { texto: 'Não executar — Nada roda' }
        const perguntaId = String(1766000000000 + perguntas.length)
        cartaoPorId.set(perguntaId, p)
        return { ...resposta, perguntaId }
      }
      return { texto: 'pode ir', aprovado: true }
    },
    avisar: () => {}
  })
  const bruto = comSpecAprovada(home, async (n, args = {}) => servidor.instance._registeredTools[n].handler(args, {}))
  const chamar = async (n, args = {}) => (await bruto(n, args)).content[0].text
  const chamarCru = async (n, args = {}) => {
    const r = await bruto(n, args)
    return { texto: r.content[0].text, erro: r.isError === true }
  }
  const pasta = () => join(home, 'atividades', readdirSync(join(home, 'atividades'))[0])
  const estado = () => JSON.parse(readFileSync(join(pasta(), 'atividade.json'), 'utf8'))
  const cartoesDePlano = () => perguntas.filter((p) => p.opcoes?.some((o) => o.rotulo === 'Executar o plano'))
  /** Abre uma atividade e deixa o plano aprovado: é o estado em que a publicação sem cartão (ok do plano) vale. */
  const comAtividade = async () => {
    await chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Publicar o site', objetivo: 'provar a publicação por plano numa instância do notebook' })
    await chamar('definir_fases', { fases: [{ nome: 'publicar o site', instrucao: 'teste seco: publicar', teste: 'nada a testar, é teste seco', depende: [], tipo: 'ambiente' }], ...PRONTO })
    await chamar('aprovar_plano', APROVAR)
  }
  return { home, projeto, projetoDaVps, perguntas, cartoes, cartaoPorId, eventos, chamar, chamarCru, pasta, estado, cartoesDePlano, comAtividade }
}

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * O executor de mentira, só do `plano`: faz o que o contrato manda o de verdade fazer e responde pelo mesmo arquivo. `opcoes.alterarEspera(pasta)` mexe na pasta de
 * espera DEPOIS da cópia (a instância que trocou o conteúdo entre o cartão e a VPS); `opcoes.resposta(pedido)` troca a resposta inteira (a VPS que não respondeu).
 */
function executor(lab, opcoes = {}) {
  const base = join(lab.home, 'mikoshi-ponte', 'sessoes', 'chave')
  const PEDIDO = `${base}.acao-amb.json`
  const RESPOSTA = `${base}.acao-amb-resultado.json`
  const vistos = []
  const esperasFeitas = []
  let rodando = true
  const rodarCli = (pedido, c, esperas) =>
    new Promise((resolver) => {
      const sem = c.autorizacao !== 'cartao'
      const args = [join(process.cwd(), 'ponte', 'ambiente.mjs'), join(lab.home, 'vps', basename(pedido.pasta)), sem ? 'plano-sem-cartao' : 'plano', pedido.ambiente, ...(sem ? [c.autorizacao] : [])]
      const filho = spawn(process.execPath, args, { env: { ...process.env, HOME: lab.home, MIKOSHI_ACAO_BASE: base, MIKOSHI_EXECUTOR: '1' }, stdio: ['pipe', 'pipe', 'pipe'] })
      let saida = ''
      filho.stdout.on('data', (d) => (saida += d))
      filho.on('close', () => {
        try {
          resolver(JSON.parse(saida.split('\n').filter(Boolean)[0]))
        } catch {
          resolver({ ok: false, saida: `a CLI não imprimiu JSON: ${saida.slice(0, 200)}`, truncado: false, duracaoMs: 0 })
        }
      })
      filho.stdin.end(JSON.stringify({ passos: c.passos, conferir: c.conferir, opcoes: c.opcoes, digests: c.digests, esperas }))
    })
  /** O que o executor de verdade confere do cartão: o texto que o dono leu e a `acao` contra o pedido. `null` = confere; senão o motivo. */
  const conferirOCartao = (pedido, c) => {
    const cartao = lab.cartaoPorId.get(pedido.cartao)
    if (!cartao) return 'o cartão não foi visto sair da instância'
    const a = cartao.acao
    if (a?.funcao !== 'plano' || a.ambiente !== pedido.ambiente || a.pasta !== pedido.pasta) return 'a acao do cartão não é a deste pedido'
    if (!igual(a.passos, c.passos) || !igual(a.conferir, c.conferir) || !igual(a.digests, c.digests)) return 'os passos, as conferências ou as impressões digitais do pedido não são os do cartão'
    for (const p of c.passos) {
      if (p.tipo === 'comando' && !cartao.texto.includes(`\`${p.comando}\``)) return `o comando "${p.comando}" não está no texto que o dono leu`
      if (p.tipo === 'enviar' && !cartao.texto.includes(`\`${p.destino}\``)) return `o destino "${p.destino}" não está no texto que o dono leu`
    }
    for (const d of c.digests) if (!cartao.texto.includes(d)) return `a impressão digital ${d} não está no texto que o dono leu`
    return null
  }
  const laco = (async () => {
    while (rodando) {
      if (existsSync(PEDIDO)) {
        let pedido = null
        try {
          pedido = JSON.parse(readFileSync(PEDIDO, 'utf8'))
        } catch {
          // meio da gravação
        }
        if (pedido && !vistos.some((v) => v.id === pedido.id)) {
          vistos.push(pedido)
          let resposta
          if (opcoes.resposta) resposta = opcoes.resposta(pedido)
          else {
            const c = JSON.parse(pedido.texto)
            const motivo = c.autorizacao === 'cartao' ? conferirOCartao(pedido, c) : null
            if (motivo) resposta = { ok: false, saida: motivo }
            else {
              const esperas = []
              for (const p of c.passos.filter((x) => x.tipo === 'enviar')) {
                const espera = join(lab.home, `espera-${vistos.length}-${esperas.length}`)
                cpSync(join(lab.home, p.origem), espera, { recursive: true })
                opcoes.alterarEspera?.(espera)
                esperas.push(espera)
                esperasFeitas.push(espera)
              }
              resposta = { ok: true, resultado: await rodarCli(pedido, c, esperas) }
            }
          }
          writeFileSync(`${RESPOSTA}.tmp`, JSON.stringify({ id: pedido.id, em: new Date().toISOString(), ...resposta }))
          renameSync(`${RESPOSTA}.tmp`, RESPOSTA)
          rmSync(PEDIDO, { force: true })
        }
      }
      await dormir(20)
    }
  })()
  return { vistos, esperasFeitas, parar: async () => ((rodando = false), await laco) }
}

/** Roda `fn` com a casa e a variável da instância no ambiente (o cliente do canal e o executor leem as duas). */
async function naInstancia(lab, fn, opcoes = {}) {
  const homeAnterior = process.env.HOME
  process.env.HOME = lab.home
  process.env.MIKOSHI_ACAO_BASE = join(lab.home, 'mikoshi-ponte', 'sessoes', 'chave')
  const ex = executor(lab, opcoes)
  try {
    return { ...(await fn()), ex }
  } finally {
    await ex.parar()
    delete process.env.MIKOSHI_ACAO_BASE
    process.env.HOME = homeAnterior
  }
}
const publicar = (lab, args = {}) => lab.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS, conferir: CONFERIR, ...args })

try {
  // ============================================================================================ 1
  console.log('\n1) o cartão: o build roda na instância, o cartão leva `acao`, o plano roda na VPS depois do clique')
  {
    const lab = laboratorio()
    await lab.comAtividade()
    lab.cartoes.push({ texto: OK_DO_CARTAO })
    limparLog()
    const { r, ex } = await naInstancia(lab, async () => ({ r: await publicar(lab) }))
    const cartao = lab.cartoesDePlano()[0]
    const pedido = ex.vistos[0]
    const c = pedido ? JSON.parse(pedido.texto) : null
    ok('publicar_no_ambiente RODA numa instância (nada de "só roda numa atividade aberta na VPS") e o resultado é o de sempre', !r.erro && !/instância do notebook do dono/.test(r.texto) && r.texto.includes('Os 4 passos rodaram, com o ok do Jean'), r.texto.slice(0, 500))
    ok('o build rodou NA INSTÂNCIA antes do cartão (o dist existe no projeto da instância) e o resultado o lista como passo 1', existsSync(join(lab.projeto, 'dist', 'index.html')) && /1\. rodou[^\n]*build/.test(r.texto) && r.texto.includes('build-ok'), r.texto.slice(0, 600))
    ok('um cartão só, com os dois botões, com o rótulo exato "Executar o plano"', lab.cartoesDePlano().length === 1 && igual(cartao.opcoes.map((o) => o.rotulo), ['Executar o plano', 'Não executar']) && cartao.rotulo === 'Permissão · plano de publicação', JSON.stringify(cartao.opcoes))
    ok('o cartão traz a `acao` { funcao "plano", ambiente, pasta relativa à casa, passos SEM o build, conferir, digests, opcoes } e as opções são as mesmas do pedido à VPS', igual(Object.keys(cartao.acao), ['funcao', 'ambiente', 'pasta', 'passos', 'conferir', 'digests', 'opcoes']) && igual(cartao.acao.opcoes, c?.opcoes) && typeof cartao.acao.opcoes.reloadDepoisDosPassos === 'boolean' && cartao.acao.funcao === 'plano' && cartao.acao.pasta === 'projetos/b4' && igual(cartao.acao.passos, [{ tipo: 'enviar', origem: 'projetos/b4/dist', destino: DESTINO }, { tipo: 'comando', comando: 'mv 6.6.0 6.6.0.anterior' }, { tipo: 'comando', comando: 'mv 6.6.0.novo 6.6.0' }]) && igual(cartao.acao.conferir, CONFERIR) && cartao.acao.digests.length === 1 && /^[0-9a-f]{32}$/.test(cartao.acao.digests[0]), JSON.stringify(cartao.acao))
    ok('o texto do cartão lista os 4 passos na ordem (o build "já rodou"), cada comando e destino entre crases e a impressão digital da pasta enviada', cartao.texto.includes('1. BUILD de b4 nesta instância') && cartao.texto.includes('já rodou, antes deste cartão') && cartao.texto.includes('2. ENVIAR a pasta `projetos/b4/dist` desta instância') && cartao.texto.includes(`impressão digital da pasta: \`${cartao.acao.digests[0]}\``) && cartao.texto.includes(`para \`${DESTINO}\``) && cartao.texto.includes('3. `mv 6.6.0 6.6.0.anterior`') && cartao.texto.includes('4. `mv 6.6.0.novo 6.6.0`') && cartao.texto.includes('`cat versao.txt`'), cartao.texto)
    ok('o pedido à VPS é o do contrato: funcao "plano", `cartao` = o id do cartão, autorizacao "cartao", os MESMOS passos, conferências e digests da `acao`, sem build', ex.vistos.length === 1 && pedido.funcao === 'plano' && pedido.timeoutMs === 1_800_000 && pedido.cartao === [...lab.cartaoPorId.keys()][0] && c.autorizacao === 'cartao' && igual(c.passos, cartao.acao.passos) && igual(c.conferir, cartao.acao.conferir) && igual(c.digests, cartao.acao.digests) && !JSON.stringify(c).includes('"build"'), pedido?.texto)
    const log = chamadasAoSsh()
    ok('a VPS (a CLI de verdade, com o ssh de mentira) fez o envio da PASTA DE ESPERA e os dois comandos, em ordem, e a conferência depois', log.length === 4 && log[0].includes(`mkdir -- '${DESTINO}'`) && log[1].includes('mv 6.6.0 6.6.0.anterior') && log[2].includes('mv 6.6.0.novo 6.6.0') && log[3].includes('cat versao.txt'), log.join('\n'))
    ok('o resultado diz que a conferência passou e a publicação está provada', r.texto.includes('Todas as conferências passaram: a publicação está provada'), r.texto.slice(-500))
    const prova = join(lab.pasta(), 'provas', readdirSync(join(lab.pasta(), 'provas')).find((n) => n.startsWith('publicacao-')), 'publicacao.md')
    const md = readFileSync(prova, 'utf8')
    ok('publicacao.md tem o cartão, a resposta do Jean e o resultado de cada passo, na ordem do plano (o build primeiro)', md.includes('Executar o plano —') && md.includes('### 1. rodou') && md.includes('build-ok') && md.indexOf('### 1.') < md.indexOf('### 2.') && md.includes('### 4. rodou') && md.includes('## Conferências'), md.slice(0, 600))
    const guardado = lerPlanoAprovado(lab.pasta(), 'homologacao')
    ok('o plano aprovado é gravado (com o build, como a Arquiteta o mandou) só porque todos os passos rodaram', guardado && guardado.passos.length === 4 && guardado.passos[0].tipo === 'build', JSON.stringify(guardado))
    ok('o índice e a fase de ambiente andaram como sempre (a fase abriu, a observação foi creditada)', lab.estado().fases[0].estado === 'em-curso' && lab.estado().fases[0].observacoesNaTentativa === 1 && r.texto.includes('ABRIU — tentativa 1'), JSON.stringify(lab.estado().fases[0]))
    console.log(`\n--- o cartão como o Jean o vê ---\n${cartao.texto}\n---\n`)
  }

  // ============================================================================================ 2
  console.log('\n2) o build que falha para tudo antes do cartão; build depois de um passo do servidor é recusado cedo')
  {
    const falhoso = 'echo quebrou-o-build && exit 3'
    const lab = laboratorio({ fichaDaInstancia: ficha({ publicacao: { receita: ['x'], build: { [APELIDO]: falhoso } } }) })
    await lab.comAtividade()
    lab.cartoes.push({ texto: OK_DO_CARTAO })
    limparLog()
    const { r, ex } = await naInstancia(lab, async () => ({ r: await publicar(lab, { passos: [{ ...PASSOS[0], comando: falhoso }, ...PASSOS.slice(1)] }) }))
    ok('o build que falha: erro, "O plano PAROU no passo 1", o aviso de que o build falhou NESTA INSTÂNCIA e a saída dele', r.erro && r.texto.includes('O plano PAROU no passo 1') && r.texto.includes('O build falhou NESTA INSTÂNCIA') && r.texto.includes('quebrou-o-build') && r.texto.includes('nada foi pedido à VPS e o Jean não foi consultado'), r.texto.slice(0, 600))
    ok('...nenhum cartão, nenhum pedido ao executor, nenhuma chamada ao servidor', lab.cartoesDePlano().length === 0 && ex.vistos.length === 0 && chamadasAoSsh().length === 0, `${lab.cartoesDePlano().length} ${ex.vistos.length} ${chamadasAoSsh().length}`)
    const provaDir = join(lab.pasta(), 'provas', readdirSync(join(lab.pasta(), 'provas')).find((n) => n.startsWith('publicacao-')))
    const md = readFileSync(join(provaDir, 'publicacao.md'), 'utf8')
    ok('o resultado fica gravado em publicacao.md (com o build que falhou e os outros "NÃO RODOU"), e nenhum plano aprovado', md.includes('### 1. FALHOU') && md.includes('quebrou-o-build') && md.includes('### 2. NÃO RODOU') && lerPlanoAprovado(lab.pasta(), 'homologacao') === null, md.slice(0, 500))

    const lab2 = laboratorio()
    lab2.cartoes.push({ texto: OK_DO_CARTAO })
    const r2 = await naInstancia(lab2, async () => ({ r: await publicar(lab2, { passos: [PASSOS[2], PASSOS[0], PASSOS[1]] }) }))
    ok('build DEPOIS de um comando do servidor: recusado antes do cartão, com a frase de pôr os builds no começo; o build nem roda', r2.r.erro && /builds rodam NA INSTÂNCIA[^]*ANTES do primeiro passo que toca o servidor \(o passo 1\)[^]*ponha os builds no começo/.test(r2.r.texto) && lab2.cartoesDePlano().length === 0 && r2.ex.vistos.length === 0 && !existsSync(join(lab2.projeto, 'dist')), r2.r.texto.slice(0, 500))
    const lab3 = laboratorio()
    const r3 = await publicar(lab3, { passos: [PASSOS[2], PASSOS[0], PASSOS[1]] })
    ok('fora da instância o mesmo plano segue valendo como hoje (só o `enviar` antes do build é recusado; um comando antes dele, não)', !/NA INSTÂNCIA/.test(r3.texto), r3.texto.slice(0, 300))
  }

  // ============================================================================================ 3
  console.log('\n3) a publicação dispensada pelo ok do plano: sem cartão; a ficha que vale é a da VPS')
  {
    const dispensa = ficha({ publicaNoOkDoPlano: true })
    const lab = laboratorio({ fichaDaInstancia: dispensa, fichaDaVps: dispensa })
    await lab.comAtividade()
    limparLog()
    const { r, ex } = await naInstancia(lab, async () => ({ r: await publicar(lab) }))
    const c = ex.vistos[0] ? JSON.parse(ex.vistos[0].texto) : null
    ok('com `publicaNoOkDoPlano` nas duas fichas e a atividade já com o ok do plano: nenhum cartão, e roda "pelo ok do plano"', !r.erro && lab.cartoesDePlano().length === 0 && r.texto.includes('rodaram, pelo ok do plano') && lab.eventos.some((e) => e.event === 'publicacao-aprovada-no-plano'), r.texto.slice(0, 400))
    ok('o pedido leva autorizacao "plano" e NÃO leva `cartao`', c?.autorizacao === 'plano' && !('cartao' in ex.vistos[0]), ex.vistos[0]?.texto)
    ok('a VPS rodou tudo (4 chamadas ao ssh) e o plano foi guardado como aprovado', chamadasAoSsh().length === 4 && lerPlanoAprovado(lab.pasta(), 'homologacao')?.passos.length === 4)

    // a ficha da VPS NÃO dispensa: a da instância diz que sim, e a que vale é a da VPS
    const lab2 = laboratorio({ fichaDaInstancia: dispensa, fichaDaVps: ficha() })
    await lab2.comAtividade()
    limparLog()
    const r2 = await naInstancia(lab2, async () => ({ r: await publicar(lab2) }))
    ok('a ficha da VPS não dispensa o cartão: NÃO rodou, erro, e o texto diz que a ficha que vale é a da VPS e que as duas diferem', r2.r.erro && /a ficha que vale é a da VPS, e ela não dispensa o cartão/.test(r2.r.texto) && /as duas diferem/.test(r2.r.texto) && /os builds rodaram nesta instância/.test(r2.r.texto), r2.r.texto.slice(0, 600))
    ok('...nada foi ao servidor, nenhum plano aprovado, a fase não abriu e nenhuma observação foi creditada', chamadasAoSsh().length === 0 && lerPlanoAprovado(lab2.pasta(), 'homologacao') === null && lab2.estado().fases[0].estado === 'pendente' && !/ABRIU/.test(r2.r.texto), JSON.stringify(lab2.estado().fases[0]))
    ok('...e o pedido dizia "plano" (o executor o deixou passar; foi a ficha da VPS que recusou)', JSON.parse(r2.ex.vistos[0].texto).autorizacao === 'plano')
  }

  // ============================================================================================ 4
  console.log('\n4) o que NÃO conta como publicado: conteúdo que mudou, VPS que não responde, o Jean que não aprova')
  {
    const lab = laboratorio()
    await lab.comAtividade()
    lab.cartoes.push({ texto: OK_DO_CARTAO })
    limparLog()
    const mudou = await naInstancia(lab, async () => ({ r: await publicar(lab) }), { alterarEspera: (espera) => writeFileSync(join(espera, 'index.html'), 'OUTRA COISA') })
    ok('a pasta mudou depois do ok: a VPS recusa ("o conteúdo mudou depois do ok do Jean"), nada vai ao servidor e nada conta como publicado', mudou.r.erro && mudou.r.texto.includes('o conteúdo mudou depois do ok do Jean') && chamadasAoSsh().length === 0 && lerPlanoAprovado(lab.pasta(), 'homologacao') === null && lab.estado().fases[0].estado === 'pendente', mudou.r.texto.slice(0, 500))

    const lab2 = laboratorio()
    await lab2.comAtividade()
    lab2.cartoes.push({ texto: OK_DO_CARTAO })
    limparLog()
    const semAcesso = await naInstancia(lab2, async () => ({ r: await publicar(lab2) }), { resposta: () => ({ ok: false, saida: 'sem resposta da VPS: o notebook perdeu a conexão' }) })
    ok('VPS que não responde ("sem acesso ao ambiente pela VPS"): erro, "NÃO sei se o plano rodou", manda conferir antes de repetir, e o build que rodou aqui aparece', semAcesso.r.erro && semAcesso.r.texto.includes('NÃO sei se o plano rodou') && semAcesso.r.texto.includes('sem acesso ao ambiente pela VPS') && /NÃO repita o plano às cegas/.test(semAcesso.r.texto) && /Os builds já rodaram nesta instância/.test(semAcesso.r.texto), semAcesso.r.texto.slice(0, 600))
    ok('...nada conta como publicado (plano aprovado, fase e observação) e o alarme "publicação não provada" sai', lerPlanoAprovado(lab2.pasta(), 'homologacao') === null && lab2.estado().fases[0].estado === 'pendente' && lab2.eventos.some((e) => e.event === 'publicacao-nao-provada'), JSON.stringify(lab2.eventos.filter((e) => e.event === 'publicacao-nao-provada')))

    const lab3 = laboratorio()
    await lab3.comAtividade()
    lab3.cartoes.push({ texto: 'Não executar — agora não' })
    limparLog()
    const nao = await naInstancia(lab3, async () => ({ r: await publicar(lab3) }))
    ok('o Jean não aprova: nenhum pedido ao executor, nada ao servidor (o build já tinha rodado aqui, e só aqui)', !nao.r.erro && nao.r.texto.includes('NÃO aprovou') && nao.ex.vistos.length === 0 && chamadasAoSsh().length === 0 && existsSync(join(lab3.projeto, 'dist', 'index.html')), nao.r.texto.slice(0, 300))

    const lab4 = laboratorio()
    await lab4.comAtividade()
    lab4.cartoes.push({ texto: OK_DO_CARTAO })
    limparLog()
    const falhaNoPasso = await naInstancia(lab4, async () => ({ r: await publicar(lab4, { passos: [PASSOS[0], PASSOS[1], { tipo: 'comando', comando: 'touch FALHA' }, PASSOS[3]] }) }))
    ok('um passo do servidor que falha: a VPS para nele, os seguintes "NÃO RODOU", as conferências não rodam, e o resultado (build, envio, falha) segue a ordem do plano', falhaNoPasso.r.erro && falhaNoPasso.r.texto.includes('O plano PAROU no passo 3') && /1\. rodou/.test(falhaNoPasso.r.texto) && /2\. rodou/.test(falhaNoPasso.r.texto) && /3\. FALHOU/.test(falhaNoPasso.r.texto) && /4\. NÃO RODOU/.test(falhaNoPasso.r.texto) && /NÃO rodaram porque um passo falhou/.test(falhaNoPasso.r.texto) && lerPlanoAprovado(lab4.pasta(), 'homologacao') === null, falhaNoPasso.r.texto.slice(0, 700))
  }

  // ============================================================================================ 5
  console.log('\n5) fora da instância nada muda: o cartão de sempre, sem `acao`, e o plano roda pelo caminho local')
  {
    const lab = laboratorio()
    // Na VPS de sempre a origem do envio tem de existir já na avaliação (o clone é antigo e o `dist/` de um build anterior está lá): a folga dos builds é só da instância.
    mkdirSync(join(lab.projeto, 'dist'), { recursive: true })
    writeFileSync(join(lab.projeto, 'dist', 'index.html'), 'velho')
    lab.cartoes.push({ texto: OK_DO_CARTAO })
    limparLog()
    const r = await publicar(lab)
    const cartao = lab.cartoesDePlano()[0]
    ok('o plano roda pelo caminho antigo (executarPlano, com o build na VPS): "Os 4 passos rodaram, com o ok do Jean"', !r.erro && r.texto.includes('Os 4 passos rodaram, com o ok do Jean') && chamadasAoSsh().length === 4, r.texto.slice(0, 400))
    ok('o cartão é o de hoje: "desta VPS", "BUILD ... nesta VPS", sem impressão digital, e SEM `acao`', cartao && !('acao' in cartao) && cartao.texto.includes('1. BUILD de b4 nesta VPS') && cartao.texto.includes('ENVIAR a pasta `dist` desta VPS') && !cartao.texto.includes('impressão digital') && !cartao.texto.includes('instância'), cartao?.texto)
  }

  // ============================================================================================ o fonte
  console.log('\n6) o fonte: a publicação depois do merge usa a autorização "merge"; a do ok do plano, "plano"')
  {
    const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
    ok('a autorização do pedido sai de `aprovadoNoMerge` / `aprovadoNoPlano` (a publicação depois do merge passa `aposOMerge`), e só o cartão leva o id', fonte.includes("autorizacao: aprovadoNoMerge ? 'merge' : aprovadoNoPlano ? 'plano' : 'cartao'") && fonte.includes('!aprovadoNoMerge && !aprovadoNoPlano && resposta.perguntaId') && /publicarNoAmbienteComOk\(\{ ambiente: plano\.ambiente[^}]*aposOMerge: true \}\)/.test(fonte))
  }
} finally {
  rmSync(raiz, { recursive: true, force: true })
}
console.log(`\n${falhas === 0 ? `OK — ${total} verificações` : `${falhas} FALHA(S) em ${total} verificações`}`)
process.exit(falhas === 0 ? 0 : 1)
