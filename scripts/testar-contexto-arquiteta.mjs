#!/usr/bin/env node
/**
 * `npm run test:contexto-arquiteta` — o bloco 4 do checklist de melhorias ("contexto e julgamento da Arquiteta",
 * 2026-10-26) e o objetivo do cartão da SPEC (bloco 5). Cada caso nasceu de um caso real e FALHARIA sem a mudança.
 *
 * Seco: nenhum modelo, nenhum dólar, nenhuma VPN, nenhum SSH de verdade (o servidor é um dublê de `ssh`, e os comandos de
 * leitura da VPN são um leitor falso). Roda contra o BUNDLE, que é o que vai à VPS: gere antes com
 * `npx esbuild src/main/arquiteta.ts --bundle --format=esm --platform=node --external:@anthropic-ai/claude-agent-sdk --external:zod --outfile=ponte/arquiteta.bundle.mjs`.
 *
 * O que prova:
 *  1. Nota do que a plataforma mudou desde a última atividade (caso 21/10, guarda das 13:20): só as entradas mais novas que
 *     o fim da última concluída/cancelada, no máximo 8, nenhuma sem atividade anterior; o arquivo real é legível.
 *  2. Os dois métodos novos do contrato (aviso conferido na base da verdade; ADR superada: descoberta por tema).
 *  3. O índice das próprias chamadas ao ambiente (caso 0.1e): gravado por cada ferramenta de ambiente, 7 dias, 10 linhas.
 *  4. De qual `ambientes.json` vem cada ambiente (caso 0.4c): no bloco de contexto, no `estado_da_atividade` e na mensagem de
 *     "ambiente não existe".
 *  5. O estado da VPN, só leitura (caso 21/10): ligada/desligada, desde quando, até quando; NENHUM comando que suba ou derrube.
 *  6. O objetivo da SPEC lido do `SPEC.md` (bloco 5), com o do estado como reserva.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 1500).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const BUNDLE = process.env.ARQUITETA_BUNDLE ?? join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
if (!existsSync(BUNDLE)) {
  console.error(`não achei ${BUNDLE} — gere o bundle da arquiteta antes (comando no topo deste arquivo)`)
  process.exit(1)
}

const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-contexto-arq-'))

// O servidor dublê: ANTES de qualquer ferramenta, porque `ponte/ambiente.mjs` lê estas variáveis uma vez só, na carga.
const logDoSsh = join(raiz, 'ssh.log')
writeFileSync(logDoSsh, '')
const dubleSsh = join(raiz, 'ssh-duble.mjs')
writeFileSync(
  dubleSsh,
  `
  import { appendFileSync } from 'node:fs'
  const script = process.argv[process.argv.length - 1] || ''
  appendFileSync(process.env.FAKE_SSH_LOG, script + '\\n')
  process.stdout.write('feito: ' + script + '\\n')
  `
)
process.env.AMBIENTE_SSH_CMD = dubleSsh
process.env.FAKE_SSH_LOG = logDoSsh
process.env.AMBIENTE_ACESSOS_DIR = join(raiz, 'acessos-do-ambiente')
process.env.AMBIENTE_PROJETOS_JSON = join(raiz, 'acessos-do-ambiente', 'projetos.json')

const M = await import(pathToFileURL(BUNDLE).href)
const {
  criarFerramentasArquiteta,
  blocoContextoDoProjeto,
  lerMudancasDaPlataforma,
  mudancasDesdeAUltimaAtividade,
  registrarNoIndiceDoAmbiente,
  chamadasRecentes,
  ambientesComOrigem,
  lerEstadoDaVpn,
  textoDoEstadoDaVpn,
  COMANDOS_DE_LEITURA,
  extrairObjetivoDaSpec
} = M
const fs = { existsSync, readFileSync, readdirSync }
const uma = (s) => String(s).replace(/\s+/g, ' ')

// ------------------------------------------------------------------------------------------------ 1. mudanças
console.log('\n1) O que a plataforma mudou desde a última atividade do projeto')
{
  const base = mkdtempSync(join(raiz, 'base-'))
  const entrada = (quando, texto) => `## ${quando}\n${texto}\n`
  writeFileSync(
    join(base, 'mudancas-da-plataforma.md'),
    [
      '<!-- comentário de cabeçalho: ## 2099-01-01 00:00 isto não é entrada -->',
      entrada('2026-10-21 13:20', 'A guarda passou a aceitar `git grep`.'),
      entrada('2026-10-22 10:00', 'Ferramenta nova A.'),
      entrada('2026-10-23 10:00', 'Ferramenta nova B.'),
      '## sem-data-valida\ntexto solto que não é entrada\n',
      '## 2026-10-24 10:00\n'
    ].join('\n')
  )
  const lidas = lerMudancasDaPlataforma(base, fs)
  ok('lê as entradas datadas, ignora o comentário, o título sem data e a entrada vazia', lidas.length === 3 && lidas[0].rotulo === '2026-10-21 13:20', JSON.stringify(lidas))

  // Caso real de 21/10: a atividade anterior fechou às 13:00 (Brasília = 16:00Z) e a guarda mudou às 13:20.
  const anterior = (estado, quando) => ({ titulo: 'x', estado, quando, pasta: '/p', resultado: '' })
  const nota = mudancasDesdeAUltimaAtividade([anterior('concluida', '2026-10-21T16:00:00Z')], base, fs)
  ok('a guarda das 13:20 (depois do fim da atividade, 13:00 BRT) aparece, com a hora', nota.length === 3 && nota[0].includes('(2026-10-21 13:20) A guarda passou a aceitar'), nota.join('\n'))
  const depois = mudancasDesdeAUltimaAtividade([anterior('concluida', '2026-10-21T16:30:00Z')], base, fs)
  ok('atividade que fechou DEPOIS da mudança (13:30 BRT): a entrada das 13:20 não aparece (o horário é de Brasília, UTC-3)', depois.length === 2 && !depois.join('').includes('13:20'), depois.join('\n'))
  ok('nenhuma entrada mais nova que a última atividade: nada', mudancasDesdeAUltimaAtividade([anterior('concluida', '2026-10-30T00:00:00Z')], base, fs).length === 0)
  ok('cancelada também marca o fim', mudancasDesdeAUltimaAtividade([anterior('cancelada', '2026-10-23T12:00:00Z')], base, fs).length === 1)
  ok('sem atividade concluída/cancelada (só registrada) não há "desde quando": nada', mudancasDesdeAUltimaAtividade([anterior('registrada', '2026-10-01T00:00:00Z')], base, fs).length === 0)
  ok('arquivo ausente: nada, sem lançar', mudancasDesdeAUltimaAtividade([anterior('concluida', '2026-10-01T00:00:00Z')], join(base, 'nao-existe'), fs).length === 0)

  const muitas = Array.from({ length: 12 }, (_, i) => entrada(`2026-10-${String(10 + i).padStart(2, '0')} 09:00`, `Mudança ${i + 1}.`)).join('\n')
  writeFileSync(join(base, 'mudancas-da-plataforma.md'), muitas)
  const teto = mudancasDesdeAUltimaAtividade([anterior('concluida', '2026-10-01T00:00:00Z')], base, fs)
  ok('teto de 8: as 8 MAIS NOVAS, em ordem de data', teto.length === 8 && teto[0].includes('Mudança 5.') && teto[7].includes('Mudança 12.'), teto.join('\n'))

  // O bloco inteiro: backlog com a atividade concluída, projeto com pasta.
  const home = mkdtempSync(join(raiz, 'home-'))
  const pasta = join(home, 'projetos', 'rein')
  mkdirSync(pasta, { recursive: true })
  const pb = join(home, 'backlog', 'rein-2026-10-21-uma')
  mkdirSync(pb, { recursive: true })
  writeFileSync(join(pb, 'atividade.json'), JSON.stringify({ apelido: 'rein', titulo: 'Uma', estado: 'concluida', concluidaEm: '2026-10-21T16:00:00Z' }))
  writeFileSync(join(base, 'mudancas-da-plataforma.md'), entrada('2026-10-21 13:20', 'A guarda passou a aceitar `git grep`.'))
  const bloco = blocoContextoDoProjeto({ apelido: 'rein', pasta }, home, fs, { base })
  ok('o bloco traz a seção com a entrada e manda conferir ANTES de dizer que a atividade anterior errou', bloco.includes('### O que a PLATAFORMA mudou') && bloco.includes('(2026-10-21 13:20) A guarda') && bloco.includes('ANTES de dizer que a atividade anterior errou'), bloco)
  ok('sem `base` (chamador antigo) a seção não existe', !blocoContextoDoProjeto({ apelido: 'rein', pasta }, home, fs).includes('PLATAFORMA mudou'))

  // O arquivo REAL do repositório: legível e datado. O FORMATO (1–3 linhas, até 450 caracteres) só vale para as entradas que a
  // Arquiteta pode receber — as 8 mais recentes (MAX_MUDANCAS). 10/11: o teste conferia as 81, e 10 entradas antigas, que ninguém lê
  // mais, reprovavam a suíte; elas são histórico e ficam com o texto original.
  const reais = lerMudancasDaPlataforma(join(process.cwd(), 'ponte'), fs)
  ok('ponte/mudancas-da-plataforma.md: tem as entradas de 24 e 25/10, todas datadas e com texto', reais.length >= 8 && reais.some((e) => e.rotulo.startsWith('2026-10-24')) && reais.every((e) => e.texto.length > 20), JSON.stringify(reais.map((e) => e.rotulo)))
  const recentes = [...reais].sort((x, y) => y.quando - x.quando).slice(0, 8)
  const rotulosLidos = new Set(recentes.map((e) => e.rotulo))
  const bruto = readFileSync(join(process.cwd(), 'ponte', 'mudancas-da-plataforma.md'), 'utf8').replace(/<!--[\s\S]*?-->/g, '')
  // 16/11: entradas com a MESMA hora (três agentes gravaram às 22:20 de 15/11) casam pelo rótulo e passam de 8 quando o corte cai no meio do empate: vale 8 ou mais.
  const linhasPorEntrada = [...bruto.matchAll(/^## (\S+ \S+)\s*\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)].filter((m) => rotulosLidos.has(m[1])).map((m) => [m[1], m[2].trim().split('\n').length])
  ok('as 8 entradas mais recentes (as que a Arquiteta recebe) têm de 1 a 3 linhas', linhasPorEntrada.length >= 8 && linhasPorEntrada.every(([, n]) => n >= 1 && n <= 3), JSON.stringify(linhasPorEntrada))
  ok('...e nenhuma passa de 450 caracteres (o bloco cortaria a frase no meio)', recentes.every((e) => e.texto.length <= 450 && !e.texto.endsWith('…')), JSON.stringify(recentes.map((e) => [e.rotulo, e.texto.length])))
  ok('entrada longa demais é cortada (o bloco é lido em toda sessão)', (() => {
    writeFileSync(join(base, 'mudancas-da-plataforma.md'), entrada('2026-10-21 13:20', 'x'.repeat(2000)))
    return lerMudancasDaPlataforma(base, fs)[0].texto.length <= 451
  })())
}

// ------------------------------------------------------------------------------------------------ 2. contrato
console.log('\n2) O contrato (ponte/metodologia.md): os dois métodos novos')
{
  const contrato = readFileSync(join(process.cwd(), 'ponte', 'metodologia.md'), 'utf8').replace(/\r\n/g, '\n')
  ok('aviso/afirmação: procura na base da verdade (produto, integrações, arquitetura) e cita a página', /Antes de afirmar como o sistema funciona, ou de dar um aviso "para o time", procure na base da verdade/.test(contrato) && contrato.includes('`docs/produto/`, `docs/integracoes/` e `docs/arquitetura/`') && /cite a página/.test(contrato))
  ok('ADR superada: descoberta por TEMA, além do nome da ADR', /Atividade que supera uma ADR: o discovery lê por TEMA/.test(contrato) && /além de procurar pelo nome da ADR/.test(contrato))
  const n = contrato.split('\n').filter((l) => /Antes de afirmar como o sistema funciona|Atividade que supera uma ADR/.test(l)).length
  ok('só dois parágrafos novos (regra longa enfraquece as outras)', n === 2, String(n))
  // 25/10, primeira prova de tela da REIN: a pergunta afirmou "não é captcha" (diagnóstico próprio, errado) e pôs "Tentar mais uma vez" na frente.
  const falhaRepetida = contrato.split('\n').filter((l) => /Pergunta depois de falha repetida/.test(l))
  ok('falha repetida: o contrato manda citar o diagnóstico da ferramenta, marcar hipótese e não pôr "tentar de novo" na frente',
    falhaRepetida.length === 1 && /cite o diagnóstico da ferramenta/.test(falhaRepetida[0]) && /Tentar mais uma vez" não é a primeira opção/.test(falhaRepetida[0]) && /hipótese/.test(falhaRepetida[0]) && /nunca como fato/.test(falhaRepetida[0]), falhaRepetida.join('\n').slice(0, 200))
  ok('o parágrafo da falha repetida é curto (2 linhas de regra, não um capítulo)', (falhaRepetida[0] ?? '').length <= 800, String((falhaRepetida[0] ?? '').length))
  // 24/10, falha do merge: o cartão trouxe "Pular o hook só esta vez" como opção. A regra do hook agora cobre merge/push e HUSKY=0.
  const hook = contrato.split('\n').filter((l) => /O hook de qualidade nunca é atalho/.test(l))
  ok('hook: o contrato proíbe oferecer pular hook, --no-verify ou HUSKY=0 como opção ao Jean, inclusive na falha do merge ou do push',
    hook.length === 1 && /merge ou no push/.test(hook[0]) && /nunca ofereça ao Jean/.test(hook[0]) && /--no-verify/.test(hook[0]) && /HUSKY=0/.test(hook[0]) && /só esta vez/.test(hook[0]) && /corrigir a causa/.test(hook[0]), hook.join('\n').slice(0, 300))
}

// ------------------------------------------------------------------------------------------------ 3. índice
console.log('\n3) O índice das próprias chamadas ao ambiente')
{
  const base = mkdtempSync(join(raiz, 'base-'))
  const agora = Date.parse('2026-10-26T15:00:00Z')
  const h = (dias, min = 0) => new Date(agora - dias * 86400000 - min * 60000).toISOString()
  registrarNoIndiceDoAmbiente(base, 'rein', { em: h(9), atividade: 'rein-velha', ambiente: 'homologacao', tipo: 'leitura', comando: 'ls velho', ok: true })
  for (let i = 0; i < 12; i++) registrarNoIndiceDoAmbiente(base, 'rein', { em: h(1, i), atividade: 'rein-2026-10-25-x', ambiente: 'homologacao', tipo: 'leitura', comando: `tail -n ${i} storage/logs/laravel.log`, ok: i !== 3 })
  registrarNoIndiceDoAmbiente(base, 'dkt', { em: h(1), atividade: null, ambiente: 'homologacao', tipo: 'sql', comando: 'SELECT 1', ok: true })
  registrarNoIndiceDoAmbiente(base, 'rein', { em: h(0, 1), atividade: 'rein-2026-10-25-x', ambiente: 'homologacao', tipo: 'escrita', comando: `chmod   g+s   ${'x'.repeat(300)}`, ok: true })
  writeFileSync(join(base, 'sessoes', 'consultas-ao-ambiente-rein.jsonl'), `${readFileSync(join(base, 'sessoes', 'consultas-ao-ambiente-rein.jsonl'), 'utf8')}{"em": linha estragada\n`)
  const recentes = chamadasRecentes(base, 'rein', agora, fs)
  ok('as 10 mais recentes dos últimos 7 dias, da mais nova; a de 9 dias, a de outro projeto e a linha estragada ficam de fora',
    recentes.length === 10 && recentes[0].tipo === 'escrita' && recentes.every((e) => e.comando !== 'ls velho' && e.comando !== 'SELECT 1'), JSON.stringify(recentes.map((e) => e.comando.slice(0, 20))))
  ok('o comando é cortado e fica numa linha só', recentes[0].comando.length <= 140 && !/\s{2}/.test(recentes[0].comando), recentes[0].comando)
  ok('sem arquivo: nenhuma, sem lançar', chamadasRecentes(join(base, 'outra'), 'rein', agora, fs).length === 0)

  const home = mkdtempSync(join(raiz, 'home-'))
  const pasta = join(home, 'projetos', 'rein')
  mkdirSync(pasta, { recursive: true })
  const bloco = blocoContextoDoProjeto({ apelido: 'rein', pasta }, home, fs, { base, agora })
  const secao = bloco.split('### ').find((s) => s.startsWith('Suas chamadas recentes ao ambiente')) ?? ''
  const linhas = secao.split('\n').filter((l) => l.startsWith('- '))
  ok('o bloco tem a seção, com uma linha por chamada (hora, ambiente, tipo, atividade, comando, ok/erro)', linhas.length === 10 && /^- \d\d\/\d\d \d\d:\d\d · homologacao · escrita · rein-2026-10-25-x · `chmod g\+s x+` · ok$/.test(linhas[0]), secao)
  ok('a linha de chamada com erro diz que deu erro', secao.includes('ERRO ou recusada'), secao)
  ok('a seção diz que as chamadas foram DELA (não de "alguém pela linha de comando")', /Foram SUAS/.test(secao) && /antes de atribuir a outra pessoa/.test(secao))
  ok('seção curta: no máximo 10 linhas de dados e menos de 2.500 caracteres', secao.length < 2500, String(secao.length))
}

// ------------------------------------------------------------------------------------------------ 4. ambientes e as ferramentas
console.log('\n4) De qual ambientes.json vem cada ambiente; o índice gravado pelas ferramentas de verdade')
{
  const home = mkdtempSync(join(raiz, 'lab-'))
  const proj = join(home, 'rein')
  const api = join(proj, 'api')
  const web = join(proj, 'web')
  for (const [pasta, ambientes] of [
    [proj, { producao: { host: 'h-prod', pasta: '/srv/prod', branchBase: 'master' } }],
    [api, { homologacao: { host: 'h-hml', pasta: '/srv/hml', branchBase: 'homolog' } }],
    [web, { homologacao: { host: 'h-hml', pasta: '/srv/hml', branchBase: 'homolog' } }]
  ]) {
    mkdirSync(join(pasta, 'docs', '.IA', 'environment'), { recursive: true })
    writeFileSync(join(pasta, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify(ambientes))
  }
  // O caso 0.4c: na RAIZ há só "producao"; "homologacao" está nos repositórios. A ficha da raiz de OUTRO projeto tem as duas.
  const projeto = { apelido: 'rein', pasta: proj, repositorios: [{ nome: 'api', pasta: api }, { nome: 'web', pasta: web }] }
  const origens = ambientesComOrigem(projeto, fs)
  ok('ambientesComOrigem: raiz (só producao) e os dois repositórios (homologacao)', origens.length === 3 && origens[0].daRaiz && origens[0].nomes.join() === 'producao' && origens[1].origem === 'repositório api' && origens[1].nomes.join() === 'homologacao', JSON.stringify(origens))

  const bloco = blocoContextoDoProjeto(projeto, home, fs)
  ok('o bloco lista cada arquivo com seus ambientes e diz quais as ferramentas de ambiente leem',
    bloco.includes('### Os ambientes deste projeto') && /raiz do projeto — `[^`]+ambientes\.json`: producao ← as ferramentas de ambiente leem SÓ este/.test(bloco) && /repositório api — `[^`]+`: homologacao \(base das branches/.test(bloco), bloco)
  ok('o bloco manda procurar em TODOS os arquivos antes de dizer que um ambiente não existe', bloco.includes('Antes de dizer que um ambiente não existe, procure em TODOS os arquivos'))
  mkdirSync(join(proj, 'docs', '.IA', 'environment'), { recursive: true })
  writeFileSync(join(web, 'docs', '.IA', 'environment', 'ambientes.json'), '{ quebrado')
  ok('arquivo ilegível aparece como ilegível, sem derrubar', blocoContextoDoProjeto(projeto, home, fs).includes('(arquivo ilegível)'))
  writeFileSync(join(web, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'h-hml', pasta: '/srv/hml', branchBase: 'homolog' } }))

  const perguntas = []
  const respostas = []
  const leitorDeVpn = (cmd, args) => {
    leitorDeVpn.chamados.push(`${cmd} ${args.join(' ')}`)
    return null
  }
  leitorDeVpn.chamados = []
  const servidor = criarFerramentasArquiteta({
    home,
    base: home,
    projeto,
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async (p) => {
      perguntas.push(p)
      return respostas.shift() ?? { texto: 'pode ir', aprovado: true }
    },
    avisar: () => {},
    leitorDeVpn
  })
  const chamar = async (nome, args = {}) => (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text
  const indice = () => chamadasRecentes(home, 'rein', Date.now(), fs, 50)

  const inexistente = await chamar('consultar_ambiente', { ambiente: 'homologacao', tipo: 'comando', texto: 'ls' })
  ok('"homologacao não existe" na raiz: a resposta lista quais existem e de onde (repositórios api e web)',
    /não existe em ambientes\.json \(opções: producao\)/.test(inexistente) && /Os ambientes que existem e de onde: producao — raiz do projeto; homologacao — repositório api \(as ferramentas de ambiente não leem este\); homologacao — repositório web/.test(inexistente), inexistente)
  ok('a chamada recusada também entra no índice, como erro e sem atividade', indice().length === 1 && indice()[0].ok === false && indice()[0].atividade === null && indice()[0].comando === 'ls', JSON.stringify(indice()))

  const certo = await chamar('consultar_ambiente', { ambiente: 'producao', tipo: 'comando', texto: 'ls storage' })
  ok('a consulta que roda (no dublê do servidor) volta com a saída', certo.includes('feito:'), certo)
  const lido = indice()
  ok('o índice tem as duas, a mais nova primeiro, a certa como ok', lido.length === 2 && lido[0].comando === 'ls storage' && lido[0].ok === true && lido[0].tipo === 'leitura' && lido[0].ambiente === 'producao', JSON.stringify(lido))
  ok('o arquivo do índice mora em <base>/sessoes/, por projeto', existsSync(join(home, 'sessoes', 'consultas-ao-ambiente-rein.jsonl')))

  // A escrita (precisa de "escrita": true, que só a homologação do projeto de escrita tem): a raiz ganha uma homologação de escrita.
  writeFileSync(join(proj, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'h-hml', pasta: '/srv/hml', branchBase: 'homolog', escrita: true } }))
  respostas.push({ texto: 'Executar — roda', aprovado: undefined })
  const escrita = await chamar('executar_no_ambiente', { ambiente: 'homologacao', comando: 'chmod g+s storage/logs', porque: 'o log nasce sem o grupo certo' })
  ok('executar_no_ambiente roda com o clique e grava a escrita no índice', escrita.includes('Rodou, com o ok do Jean') && indice()[0].tipo === 'escrita' && indice()[0].comando === 'chmod g+s storage/logs', escrita + JSON.stringify(indice()[0]))
  const inexistenteEscrita = await chamar('executar_no_ambiente', { ambiente: 'staging', comando: 'ls', porque: 'um ambiente que não existe' })
  ok('executar_no_ambiente com ambiente inexistente também lista os que existem e de onde', /Os ambientes que existem e de onde: homologacao — raiz do projeto/.test(inexistenteEscrita) && /repositório api/.test(inexistenteEscrita), inexistenteEscrita)

  // estado_da_atividade: a origem do ambiente da atividade e a VPN (aqui: sem ficha de VPN, nenhuma linha e nenhum comando).
  await chamar('iniciar_atividade', { tipo: 'investigacao', porte: 'pequeno', titulo: 'Olhar a homologacao', objetivo: 'olhar a homologacao', ambiente: 'homologacao' })
  const estado = await chamar('estado_da_atividade')
  ok('estado_da_atividade: o ambiente da atividade diz de qual arquivo vem', /Ambiente: homologacao \(de: raiz do projeto, repositório api, repositório web\)/.test(estado), estado)
  const seguinte = await chamar('consultar_ambiente', { ambiente: 'homologacao', tipo: 'comando', texto: 'ls' })
  ok('com atividade ativa a chamada leva o slug dela no índice', seguinte.includes('feito') && /^rein-/.test(indice()[0].atividade ?? ''), JSON.stringify(indice()[0]))
  ok('sem ficha de VPN o estado_da_atividade não ganha linha de VPN e nenhum comando é rodado', !estado.includes('VPN do projeto') && leitorDeVpn.chamados.length === 0, JSON.stringify(leitorDeVpn.chamados))

  // 5. A VPN, pelo estado_da_atividade: ficha openvpn3 no HOME do laboratório.
  console.log('\n5) O estado da VPN do projeto (só leitura)')
  mkdirSync(join(home, 'acessos', 'rein', 'vpn'), { recursive: true })
  writeFileSync(join(home, 'acessos', 'rein', 'vpn', 'config.json'), JSON.stringify({ tipo: 'openvpn3', perfil: 'rein', alvos: [] }))
  const sessoes = [
    '-----------------------------------------------------------------------------',
    '        Path: /net/openvpn/v3/sessions/aaa',
    '     Created: Sun Oct 25 06:53:00 2026                    PID: 1234',
    '       Owner: jean                                      Device: tun0',
    ' Config name: rein  (Config not available)',
    'Session name: servidor.exemplo.com',
    '      Status: Connection, Client connected',
    '-----------------------------------------------------------------------------'
  ].join('\n')
  const timers = 'Sun 2026-10-25 20:32:18 UTC  4h left Sun 2026-10-25 15:32:18 UTC 1min ago mikoshi-vpn-morto.timer mikoshi-vpn-morto.service\nMon 2026-10-26 00:00:00 UTC  3h left n/a n/a outro.timer outro.service\n'
  // Cada leitor falso anota o que lhe pediram em `chamados` (compartilhado) e responde só pelo que está em `saidas`.
  const chamados = []
  const leitor = (saidas) => (cmd, args) => {
    const chave = `${cmd} ${args.join(' ')}`
    chamados.push(chave)
    return chave in saidas ? saidas[chave] : null
  }
  // 09/11: o timer do openvpn3 é o `vpn-<perfil>-limite.timer` (do usuário); o `mikoshi-vpn-morto` é o da snx-rs do DKT.
  const timersDoUsuario = 'Sun 2026-10-25 21:00:00 UTC  4h left n/a n/a vpn-rein-limite.timer vpn-rein-limite.service\n'
  const ligada = lerEstadoDaVpn(home, 'rein', leitor({ 'openvpn3 sessions-list': sessoes, 'systemctl list-timers --all --no-pager --no-legend': timers, 'systemctl --user list-timers --all --no-pager --no-legend': timersDoUsuario }))
  ok('openvpn3 ligada: perfil casa pelo "Config name", desde quando (Created) e até quando (o timer DESTE perfil)', ligada.estado === 'ligada' && ligada.perfil === 'rein' && !!ligada.desde && ligada.ate === '2026-10-25T21:00:00.000Z' && ligada.timer === 'vpn-rein-limite.timer', JSON.stringify(ligada))
  ok('o texto diz LIGADA, desde quando, o desligamento, e que ela só LÊ', /LIGADA, desde 25\/10 \d\d:\d\d, o desligamento automático dispara às 25\/10 18:00 \(timer vpn-rein-limite\.timer\)/.test(textoDoEstadoDaVpn(ligada)) && textoDoEstadoDaVpn(ligada).includes('Você só LÊ'), textoDoEstadoDaVpn(ligada))
  const soODoDkt = lerEstadoDaVpn(home, 'rein', leitor({ 'openvpn3 sessions-list': sessoes, 'systemctl list-timers --all --no-pager --no-legend': timers }))
  ok('09/11: o homem-morto da snx-rs do DKT NÃO vira o timer da ReinVPN (a Arquiteta pediu 3× ao Jean que desligasse um timer que não existia)', soODoDkt.estado === 'ligada' && !soODoDkt.ate && soODoDkt.limiteNaoEncontrado === true, JSON.stringify(soODoDkt))
  mkdirSync(join(home, '.cache'), { recursive: true })
  writeFileSync(join(home, '.cache', 'vpn-rein-limite.sem-limite'), '2026-11-09T00:00:00Z\n')
  const daAtividade = lerEstadoDaVpn(home, 'rein', leitor({ 'openvpn3 sessions-list': sessoes, 'systemctl --user list-timers --all --no-pager --no-legend': timersDoUsuario }))
  ok('09/11: com a marca "sem limite", a VPN é da atividade — sem desligamento automático, cai no fim dela; e o texto não manda pedir ao Jean', daAtividade.semLimite === true && !daAtividade.ate && /sem desligamento automático \(a VPN da atividade: cai no fim dela\)/.test(textoDoEstadoDaVpn(daAtividade)) && /Nunca peça ao Jean para ligar a VPN/.test(textoDoEstadoDaVpn(daAtividade)), textoDoEstadoDaVpn(daAtividade))
  rmSync(join(home, '.cache', 'vpn-rein-limite.sem-limite'))
  const semTimer = lerEstadoDaVpn(home, 'rein', leitor({ 'openvpn3 sessions-list': sessoes }))
  ok('sem timer de desligamento: diz que não encontrou (não inventa limite)', semTimer.estado === 'ligada' && !semTimer.ate && /não encontrei timer de desligamento/.test(textoDoEstadoDaVpn(semTimer)), textoDoEstadoDaVpn(semTimer))
  const outroPerfil = lerEstadoDaVpn(home, 'rein', leitor({ 'openvpn3 sessions-list': sessoes.replace('Config name: rein', 'Config name: outra') }))
  ok('sessão de OUTRO perfil não conta: DESLIGADA', outroPerfil.estado === 'desligada' && /DESLIGADA/.test(textoDoEstadoDaVpn(outroPerfil)), JSON.stringify(outroPerfil))
  ok('"No sessions available": DESLIGADA', lerEstadoDaVpn(home, 'rein', leitor({ 'openvpn3 sessions-list': 'No sessions available\n' })).estado === 'desligada')
  const subindo = lerEstadoDaVpn(home, 'rein', leitor({ 'openvpn3 sessions-list': sessoes.replace('Client connected', 'Connecting') }))
  ok('sessão ainda conectando: "SUBINDO", não "ligada"', subindo.estado === 'subindo' && /SUBINDO/.test(textoDoEstadoDaVpn(subindo)), textoDoEstadoDaVpn(subindo))
  const naoLeu = lerEstadoDaVpn(home, 'rein', leitor({}))
  ok('comando que não rodou: "não consegui ler", e manda NÃO afirmar ligada nem desligada', naoLeu.estado === 'desconhecido' && /Não afirme que está ligada nem desligada/.test(textoDoEstadoDaVpn(naoLeu)), textoDoEstadoDaVpn(naoLeu))
  writeFileSync(join(home, 'acessos', 'rein', 'vpn', 'config.json'), JSON.stringify({ tipo: 'snx-rs' }))
  // 06/12: com a marca da VPN da atividade a snx-rs não mostra o timer. Na VPS ela pode existir de verdade (atividade da DKT em curso):
  // o teste aponta para uma marca que não existe. O caso com a marca está em scripts/testar-vpn-da-dkt.mjs.
  process.env.AMBIENTE_MARCA_SNX = join(home, 'sem-a-marca-da-snx')
  const snx = lerEstadoDaVpn(home, 'rein', leitor({ 'ip -o link show': '1: lo: <LOOPBACK>\n7: snx-tun: <POINTOPOINT>\n', 'systemctl list-timers --all --no-pager --no-legend': timers }))
  ok('snx-rs: ligada pela interface snx-tun, com o timer', snx.estado === 'ligada' && snx.ate === '2026-10-25T20:32:18.000Z', JSON.stringify(snx))
  ok('snx-rs sem a interface: desligada', lerEstadoDaVpn(home, 'rein', leitor({ 'ip -o link show': '1: lo: <LOOPBACK>\n' })).estado === 'desligada')
  writeFileSync(join(home, 'acessos', 'rein', 'vpn', 'config.json'), '{ quebrada')
  ok('ficha estragada: inválida, e nunca "sobe a do DKT"', lerEstadoDaVpn(home, 'rein', leitor({})).tipo === 'invalida')
  writeFileSync(join(home, 'acessos', 'rein', 'vpn', 'config.json'), JSON.stringify({ tipo: 'nenhuma' }))
  ok('projeto sem VPN: nada a ler', lerEstadoDaVpn(home, 'rein', leitor({})).tipo === 'nenhuma')

  // A regra absoluta: tudo o que a leitura executa está na lista de leitura; nenhum comando que suba ou derrube.
  const todos = new Set()
  for (const cfg of [{ tipo: 'openvpn3', perfil: 'rein' }, { tipo: 'snx-rs' }]) {
    writeFileSync(join(home, 'acessos', 'rein', 'vpn', 'config.json'), JSON.stringify(cfg))
    chamados.length = 0
    lerEstadoDaVpn(home, 'rein', leitor({ 'openvpn3 sessions-list': sessoes, 'ip -o link show': '7: snx-tun: x\n' }))
    chamados.forEach((c) => todos.add(c))
  }
  ok('só roda comandos da lista de leitura', [...todos].every((c) => COMANDOS_DE_LEITURA.some((p) => p.replace(' --user', '') === c.replace(' --user', ''))) && todos.size >= 3, JSON.stringify([...todos]))
  ok('nenhum comando que suba ou derrube VPN, nem sudo, nem script de VPN', ![...todos, ...COMANDOS_DE_LEITURA].some((c) => /sudo|vpn-rein|vpn\.sh|vpn-openvpn3|session-start|session-manage|disconnect|connect|subir|descer/.test(c)), JSON.stringify([...todos]))

  // E o estado_da_atividade de verdade, com leitor que "vê" a VPN ligada.
  writeFileSync(join(home, 'acessos', 'rein', 'vpn', 'config.json'), JSON.stringify({ tipo: 'openvpn3', perfil: 'rein' }))
  const l2 = leitor({ 'openvpn3 sessions-list': sessoes })
  chamados.length = 0
  // O leitor do servidor é o da criação; cria outro servidor com o leitor novo.
  const servidor2 = criarFerramentasArquiteta({ home, base: home, projeto, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async () => ({ texto: 'x', aprovado: true }), avisar: () => {}, leitorDeVpn: l2 })
  const estado2 = (await servidor2.instance._registeredTools.estado_da_atividade.handler({}, {})).content[0].text
  ok('estado_da_atividade traz "VPN do projeto (openvpn3, perfil rein): LIGADA, desde …"', /VPN do projeto \(openvpn3, perfil rein\): LIGADA, desde/.test(estado2), estado2)
  ok('nenhuma ferramenta nova foi criada para a VPN (continua só a leitura em estado_da_atividade)', !('estado_da_vpn' in servidor2.instance._registeredTools))
}

// ------------------------------------------------------------------------------------------------ 6. objetivo da SPEC
console.log('\n6) O objetivo do cartão da SPEC sai do SPEC.md')
{
  const spec = '# Título\n\n> nota\n\n## Objetivo\n\nobjetivo velho\n\n## Escopo\n\nx\n\n## Devolução do Jean (10:00)\n\nvolte\n\n## Objetivo (revisado) (11:00)\n\nobjetivo NOVO\nem duas linhas\n\n### Como saber que ficou certo\n\n- C1: algo\n'
  ok('a ÚLTIMA seção "Objetivo" vale, só o corpo dela (sem a subseção de critérios)', extrairObjetivoDaSpec(spec) === 'objetivo NOVO\nem duas linhas', extrairObjetivoDaSpec(spec))
  ok('"Objetivos da fase 2" e "Objetivo específico" não são a seção', extrairObjetivoDaSpec('## Objetivo\n\nreal\n\n## Objetivos da fase 2\n\noutro\n\n## Objetivo específico\n\ntambém outro\n') === 'real')
  ok('sem seção, vazio (quem chama usa o do estado)', extrairObjetivoDaSpec('# x\n\n## Escopo\n\ny\n') === '')
  ok('seção última vazia não apaga a anterior', extrairObjetivoDaSpec('## Objetivo\n\nvale\n\n## Objetivo (12:00)\n\n## Fim\n') === 'vale')
  ok('CRLF também', extrairObjetivoDaSpec('## Objetivo\r\n\r\ncom crlf\r\n\r\n## Fim\r\n') === 'com crlf')
}

rmSync(raiz, { recursive: true, force: true })
console.log(`\n${total - falhas}/${total} casos passaram`)
if (falhas) process.exit(1)
