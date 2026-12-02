#!/usr/bin/env node
/**
 * TESTE SECO da FICHA DE ACESSOS (G.22, fase 4/5,
 * docs/G22-INTEGRACOES-E-ACESSOS.md §1/§2.5) — `src/main/acessos.ts` (leitor
 * e validador puros) e `src/main/vercel.ts` (cliente REST mínimo).
 *
 * Sem rede, sem disco de verdade: `interpretarFicha`/`planoDeIntegracoes` são
 * puras; `lerFicha` recebe um `fs` falso (o mesmo padrão de injeção que
 * `scripts/testar-poda-arquiteta.mjs` usa para `queryFn`); `criarClienteVercel`
 * recebe um `fetchFn` falso.
 *
 * Rode com `npm run test:acessos`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

function bundlar(entrada) {
  const dir = mkdtempSync(join(DIST_TESTE, 'acessos-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile
  })
  return outfile
}

const { interpretarFicha, caminhoDaFicha, lerFicha, planoDeIntegracoes, mergePeloCartao } = await import(
  pathToFileURL(bundlar('src/main/acessos.ts')).href
)
const { criarClienteVercel } = await import(pathToFileURL(bundlar('src/main/vercel.ts')).href)

let falhou = 0
function verificar(nome, fn) {
  try {
    fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
async function verificarAsync(nome, fn) {
  try {
    await fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}

// A ficha do ctrl-e v2 (§1.2), ajustada ao §2.5: sem "git.push".
const FICHA_CTRLE2 = `# ctrl-e v2 — acessos

\`\`\`json
{
  "tipo": "pessoal",
  "conta": "pessoal",
  "integracoes": {
    "github":  { "nivel": "total" },
    "vercel":  { "nivel": "total", "projetos": ["ctrle2-web"] },
    "railway": { "nivel": "total", "projetos": ["ctrle2-campo"] }
  },
  "deploy": "autonomo",
  "criar": true
}
\`\`\`

## Git e GitHub
Remoto https://github.com/jeanprocha/prototio-ctrle-v2.

## Banco de dados
Railway, plugin MySQL do projeto ctrle2-campo.

## Servidores / VPN / SSH
nenhum

## Tokens e API keys
- conta pessoal (GitHub, Vercel, Railway) — _contas/pessoal.env
`

// ---------------------------------------------------------------------- interpretarFicha
verificar('interpretarFicha: a ficha do ctrl-e v2 (§1.2/§2.5) interpreta certo', () => {
  const r = interpretarFicha(FICHA_CTRLE2)
  assert(r.ok === true, `esperava ok, veio: ${JSON.stringify(r)}`)
  assert(r.politica.tipo === 'pessoal', 'tipo deveria ser pessoal')
  assert(r.politica.conta === 'pessoal', 'conta deveria ser pessoal')
  assert(r.politica.integracoes.github.nivel === 'total', 'github deveria ser total')
  assert(r.politica.integracoes.vercel.nivel === 'total', 'vercel deveria ser total')
  assert(
    Array.isArray(r.politica.integracoes.vercel.projetos) && r.politica.integracoes.vercel.projetos[0] === 'ctrle2-web',
    'vercel.projetos deveria vir com ctrle2-web'
  )
  assert(r.politica.deploy === 'autonomo', 'deploy deveria ser autonomo')
  assert(r.politica.criar === true, 'criar deveria ser true')
  assert(r.documento === FICHA_CTRLE2, 'documento deveria ser o markdown INTEIRO, literal')
  assert(!('push' in r.politica), 'não deveria sobrar campo "push" — §2.5 apagou git.push da ficha')
})

verificar('interpretarFicha: tolera CRLF', () => {
  const comCrlf = FICHA_CTRLE2.replace(/\n/g, '\r\n')
  const r = interpretarFicha(comCrlf)
  assert(r.ok === true, `esperava ok com CRLF, veio: ${JSON.stringify(r)}`)
  assert(r.politica.conta === 'pessoal', 'conta deveria continuar pessoal com CRLF')
})

verificar('interpretarFicha: campo ausente vira o default (integracoes ausente = tudo nenhum, deploy = jean, criar = false)', () => {
  const r = interpretarFicha('```json\n{"tipo":"trabalho","conta":"dkt"}\n```')
  assert(r.ok === true, `esperava ok, veio: ${JSON.stringify(r)}`)
  assert(r.politica.integracoes.github.nivel === 'nenhum', 'github ausente deveria virar nenhum')
  assert(r.politica.integracoes.vercel.nivel === 'nenhum', 'vercel ausente deveria virar nenhum')
  assert(r.politica.integracoes.railway.nivel === 'nenhum', 'railway ausente deveria virar nenhum')
  assert(r.politica.deploy === 'jean', 'deploy ausente deveria virar jean')
  assert(r.politica.criar === false, 'criar ausente deveria virar false')
})

verificar('interpretarFicha: campo desconhecido é ignorado, não derruba a ficha', () => {
  const r = interpretarFicha('```json\n{"tipo":"pessoal","conta":"pessoal","campo_que_nao_existe":123}\n```')
  assert(r.ok === true, `campo desconhecido não deveria invalidar a ficha, veio: ${JSON.stringify(r)}`)
})

verificar('interpretarFicha: sem bloco json → ok:false', () => {
  const r = interpretarFicha('# só markdown, sem bloco nenhum\n\nnada aqui.')
  assert(r.ok === false, 'deveria recusar sem bloco json')
  assert(typeof r.motivo === 'string' && r.motivo.length > 0, 'deveria ter motivo em PT-BR')
})

verificar('interpretarFicha: json quebrado → ok:false', () => {
  const r = interpretarFicha('```json\n{ "tipo": "pessoal", \n```')
  assert(r.ok === false, 'deveria recusar json quebrado')
})

verificar('interpretarFicha: nível inválido → ok:false', () => {
  const r = interpretarFicha('```json\n{"tipo":"pessoal","conta":"pessoal","integracoes":{"github":{"nivel":"tudo"}}}\n```')
  assert(r.ok === false, 'deveria recusar nível inválido')
  assert(r.motivo.includes('nivel'), `motivo deveria citar o campo, veio: ${r.motivo}`)
})

verificar('interpretarFicha: conta com "../" → ok:false', () => {
  const r = interpretarFicha('```json\n{"tipo":"pessoal","conta":"../etc"}\n```')
  assert(r.ok === false, 'deveria recusar conta com "../"')
})

verificar('interpretarFicha: tipo inválido → ok:false', () => {
  const r = interpretarFicha('```json\n{"tipo":"outracoisa","conta":"pessoal"}\n```')
  assert(r.ok === false, 'deveria recusar tipo inválido')
})

// ---------------------------------------------------------------------- caminhoDaFicha
verificar('caminhoDaFicha: apelido "geral" → null (a consulta sem projeto não tem ficha)', () => {
  assert(caminhoDaFicha('/home/jean', 'geral') === null, 'geral deveria ser null')
})
verificar('caminhoDaFicha: apelido com barra → null', () => {
  assert(caminhoDaFicha('/home/jean', 'ctrle2/../../etc') === null, 'apelido com barra deveria ser null')
  assert(caminhoDaFicha('/home/jean', '../etc') === null, 'apelido com ".." deveria ser null')
})
verificar('caminhoDaFicha: apelido válido monta o caminho certo', () => {
  assert(
    caminhoDaFicha('/home/jean', 'ctrle2') === '/home/jean/acessos/ctrle2/ACESSOS.md',
    'caminho deveria ser /home/jean/acessos/ctrle2/ACESSOS.md'
  )
})

// ---------------------------------------------------------------------- lerFicha (fs falso)
function fsFalso(arquivos) {
  return {
    existsSync: (c) => c in arquivos,
    readFileSync: (c) => {
      if (!(c in arquivos)) throw new Error(`ENOENT: ${c}`)
      return arquivos[c]
    }
  }
}
verificar('lerFicha: ausente quando o arquivo não existe', () => {
  const r = lerFicha('/home/jean', 'ctrle2', fsFalso({}))
  assert(r.estado === 'ausente', `esperava ausente, veio ${JSON.stringify(r)}`)
})
verificar('lerFicha: ok quando a ficha é válida', () => {
  const r = lerFicha('/home/jean', 'ctrle2', fsFalso({ '/home/jean/acessos/ctrle2/ACESSOS.md': FICHA_CTRLE2 }))
  assert(r.estado === 'ok', `esperava ok, veio ${JSON.stringify(r)}`)
  assert(r.politica.conta === 'pessoal', 'politica deveria vir junto')
})
verificar('lerFicha: invalida quando o bloco json está quebrado', () => {
  const r = lerFicha(
    '/home/jean',
    'ctrle2',
    fsFalso({ '/home/jean/acessos/ctrle2/ACESSOS.md': '```json\n{quebrado\n```' })
  )
  assert(r.estado === 'invalida', `esperava invalida, veio ${JSON.stringify(r)}`)
  assert(typeof r.motivo === 'string' && r.motivo.length > 0, 'deveria ter motivo')
})
verificar('lerFicha: apelido "geral" é ausente, não invalida', () => {
  const r = lerFicha('/home/jean', 'geral', fsFalso({}))
  assert(r.estado === 'ausente', `apelido geral deveria ser ausente, veio ${JSON.stringify(r)}`)
})

// ---------------------------------------------------------------------- planoDeIntegracoes
const POLITICA_TOTAL_AUTONOMO_CRIAR = interpretarFicha(FICHA_CTRLE2).politica
const POLITICA_TOTAL_JEAN = {
  ...POLITICA_TOTAL_AUTONOMO_CRIAR,
  deploy: 'jean',
  criar: false
}
const POLITICA_LEITURA = {
  tipo: 'pessoal',
  conta: 'pessoal',
  integracoes: {
    github: { nivel: 'leitura' },
    vercel: { nivel: 'leitura' },
    railway: { nivel: 'leitura' }
  },
  deploy: 'jean',
  criar: false
}
const POLITICA_NENHUM = {
  tipo: 'pessoal',
  conta: 'pessoal',
  integracoes: { github: { nivel: 'nenhum' }, vercel: { nivel: 'nenhum' }, railway: { nivel: 'nenhum' } },
  deploy: 'jean',
  criar: false
}

const SEMPRE_NEGADAS_GITHUB = [
  'mcp__github__push_files',
  'mcp__github__create_or_update_file',
  'mcp__github__delete_file'
]
const SEMPRE_NEGADAS_RAILWAY = [
  'mcp__railway__remove_service',
  'mcp__railway__remove_volume',
  'mcp__railway__remove_bucket',
  'mcp__railway__remove_tcp_proxy',
  'mcp__railway__delete_domain',
  'mcp__railway__disconnect_service_source',
  'mcp__railway__list_variables'
]

function checarSemVazamento(plano, nome) {
  // Nenhum "env" em mcpServers, e nenhum valor parecido com token em lugar
  // nenhum do plano — a garantia de fundo do §2.5 item 3/4.
  for (const [chaveServ, servidor] of Object.entries(plano.mcpServers)) {
    assert(!('env' in servidor), `[${nome}] mcpServers.${chaveServ} não deveria ter chave "env"`)
  }
  const tudoEmTexto = JSON.stringify(plano)
  assert(
    !/ghp_|gho_|ghu_|ghs_|ghr_/.test(tudoEmTexto),
    `[${nome}] o plano não deveria ter nada parecido com um token do GitHub`
  )
  for (const nomeNegado of [...SEMPRE_NEGADAS_GITHUB, ...SEMPRE_NEGADAS_RAILWAY]) {
    assert(!plano.permitidas.includes(nomeNegado), `[${nome}] ${nomeNegado} (sempre-negada) não deveria estar em permitidas`)
    assert(plano.negadas.includes(nomeNegado), `[${nome}] ${nomeNegado} (sempre-negada) deveria estar em negadas`)
  }
}

verificar('planoDeIntegracoes: total + autonomo + criar → tem merge, deploy(railway), create_*', () => {
  const plano = planoDeIntegracoes({ politica: POLITICA_TOTAL_AUTONOMO_CRIAR, documento: FICHA_CTRLE2, ponteDir: '/home/jean/mikoshi-ponte' })
  checarSemVazamento(plano, 'total+autonomo+criar')
  assert(plano.mcpServers.github, 'deveria ter mcpServers.github')
  assert(plano.mcpServers.github.command.endsWith('/integracoes/mcp-github.sh'), 'command do github deveria ser o wrapper')
  assert(
    JSON.stringify(plano.mcpServers.github.args) === JSON.stringify(['pessoal']),
    `args do github em nível total deveriam ser só a conta, veio ${JSON.stringify(plano.mcpServers.github.args)}`
  )
  assert(plano.mcpServers.railway, 'deveria ter mcpServers.railway')
  assert(plano.permitidas.includes('mcp__github__merge_pull_request'), 'deveria liberar merge_pull_request (autonomo)')
  assert(plano.permitidas.includes('mcp__github__create_repository'), 'deveria liberar create_repository (criar)')
  assert(plano.permitidas.includes('mcp__github__fork_repository'), 'deveria liberar fork_repository (criar)')
  assert(plano.permitidas.includes('mcp__railway__deploy'), 'deveria liberar railway deploy (autonomo)')
  assert(plano.permitidas.includes('mcp__railway__create_project'), 'deveria liberar railway create_project (criar)')
  assert(plano.permitidas.includes('mcp__arquiteta__vercel_redeploy'), 'deveria liberar vercel_redeploy (autonomo)')
  assert(plano.permitidas.includes('mcp__arquiteta__vercel_criar_projeto'), 'deveria liberar vercel_criar_projeto (criar)')
  assert(plano.publicarBranch === true, 'publicarBranch deveria ser true (github total, ciclo normal)')
  assert(plano.permitidas.includes('mcp__arquiteta__publicar_branch'), 'publicar_branch deveria estar em permitidas')
  assert(plano.blocoPrompt.includes('ACESSOS DESTE PROJETO'), 'blocoPrompt deveria ter o cabeçalho')
  assert(plano.blocoPrompt.includes(FICHA_CTRLE2.trim()), 'blocoPrompt deveria embutir o documento literal')
})

verificar('planoDeIntegracoes: total + jean → sem merge/deploy/promover, mas com env_definir/dominio', () => {
  const plano = planoDeIntegracoes({ politica: POLITICA_TOTAL_JEAN, documento: FICHA_CTRLE2, ponteDir: '/home/jean/mikoshi-ponte' })
  checarSemVazamento(plano, 'total+jean')
  assert(!plano.permitidas.includes('mcp__github__merge_pull_request'), 'NÃO deveria liberar merge (deploy jean)')
  assert(plano.negadas.includes('mcp__github__merge_pull_request'), 'merge deveria estar em negadas (deploy jean)')
  assert(!plano.permitidas.includes('mcp__github__create_repository'), 'NÃO deveria liberar create_repository (criar false)')
  assert(!plano.permitidas.includes('mcp__railway__deploy'), 'NÃO deveria liberar railway deploy (deploy jean)')
  assert(!plano.permitidas.includes('mcp__arquiteta__vercel_redeploy'), 'NÃO deveria liberar vercel_redeploy (deploy jean)')
  assert(!plano.permitidas.includes('mcp__arquiteta__vercel_promover'), 'NÃO deveria liberar vercel_promover (deploy jean)')
  assert(plano.permitidas.includes('mcp__arquiteta__vercel_env_definir'), 'deveria continuar liberando vercel_env_definir (total, sem depender de deploy)')
  assert(plano.permitidas.includes('mcp__arquiteta__vercel_dominio_adicionar'), 'deveria continuar liberando vercel_dominio_adicionar')
  assert(plano.publicarBranch === true, 'publicarBranch continua true (só depende de github total, não de deploy)')
})

verificar('planoDeIntegracoes: leitura → só as ferramentas de leitura, mcpServers com arg "leitura" no github', () => {
  const plano = planoDeIntegracoes({ politica: POLITICA_LEITURA, documento: 'doc', ponteDir: '/home/jean/mikoshi-ponte' })
  checarSemVazamento(plano, 'leitura')
  assert(
    JSON.stringify(plano.mcpServers.github.args) === JSON.stringify(['pessoal', 'leitura']),
    `github em leitura deveria levar o arg "leitura", veio ${JSON.stringify(plano.mcpServers.github.args)}`
  )
  assert(plano.permitidas.includes('mcp__github__get_me'), 'deveria liberar get_me (leitura)')
  assert(!plano.permitidas.includes('mcp__github__create_branch'), 'NÃO deveria liberar create_branch em leitura')
  assert(!plano.permitidas.includes('mcp__railway__set_variables'), 'NÃO deveria liberar set_variables em leitura')
  assert(!plano.permitidas.includes('mcp__arquiteta__vercel_env_definir'), 'NÃO deveria liberar vercel_env_definir em leitura')
  assert(plano.publicarBranch === false, 'publicarBranch deveria ser false (github não é total)')
})

verificar('planoDeIntegracoes: modo consulta com ficha TOTAL → capa tudo em leitura, sem publicar_branch', () => {
  const plano = planoDeIntegracoes({
    politica: POLITICA_TOTAL_AUTONOMO_CRIAR,
    documento: FICHA_CTRLE2,
    modo: 'consulta',
    ponteDir: '/home/jean/mikoshi-ponte'
  })
  checarSemVazamento(plano, 'consulta com ficha total')
  assert(
    JSON.stringify(plano.mcpServers.github.args) === JSON.stringify(['pessoal', 'leitura']),
    'consulta deveria montar o github como leitura mesmo com ficha total'
  )
  assert(plano.permitidas.includes('mcp__github__get_me'), 'consulta ainda libera leitura')
  assert(!plano.permitidas.includes('mcp__github__merge_pull_request'), 'consulta NUNCA libera merge, mesmo com deploy autonomo')
  assert(!plano.permitidas.includes('mcp__railway__deploy'), 'consulta NUNCA libera deploy')
  assert(!plano.permitidas.includes('mcp__arquiteta__vercel_env_definir'), 'consulta NUNCA libera vercel total')
  assert(plano.publicarBranch === false, 'consulta NUNCA libera publicar_branch')
  assert(!plano.permitidas.includes('mcp__arquiteta__publicar_branch'), 'publicar_branch não deveria estar em permitidas em consulta')
})

// 02/12 (DKT): projeto de trabalho com merge autônomo mergeia pelo cartão da plataforma. O merge por PR seria um caminho para a
// base que não passa pelo ok do Jean, então não é liberado nem descrito, mesmo com o GitHub em "total".
verificar('planoDeIntegracoes: trabalho + autonomo + github total → sem merge_pull_request, e o prompt manda pelo cartão', () => {
  const politica = { ...POLITICA_TOTAL_AUTONOMO_CRIAR, tipo: 'trabalho', criar: false }
  const plano = planoDeIntegracoes({ politica, documento: 'doc', ponteDir: '/home/jean/mikoshi-ponte' })
  checarSemVazamento(plano, 'trabalho+autonomo+total')
  assert(mergePeloCartao(politica) === true, 'trabalho + autonomo é merge pelo cartão')
  assert(!plano.permitidas.includes('mcp__github__merge_pull_request'), 'trabalho NUNCA libera merge_pull_request, mesmo com deploy autonomo')
  assert(plano.negadas.includes('mcp__github__merge_pull_request'), 'merge_pull_request deveria estar em negadas no projeto de trabalho')
  assert(plano.permitidas.includes('mcp__github__create_pull_request'), 'abrir PR continua liberado com github total')
  assert(plano.blocoPrompt.includes('o merge na base é feito pela plataforma, com o ok do Jean'), 'o prompt deveria dizer que o merge é pelo cartão')
  assert(!plano.blocoPrompt.includes('→ merge_pull_request →'), 'o prompt não deveria descrever o merge por PR')
})

verificar('planoDeIntegracoes: trabalho + autonomo sem GitHub (a ficha da DKT) → nenhum servidor, e o prompt manda pelo cartão', () => {
  const politica = { ...POLITICA_NENHUM, tipo: 'trabalho', deploy: 'autonomo' }
  const plano = planoDeIntegracoes({ politica, documento: 'doc', ponteDir: '/home/jean/mikoshi-ponte' })
  checarSemVazamento(plano, 'trabalho+autonomo+nenhum')
  assert(Object.keys(plano.mcpServers).length === 0, 'sem integração, nenhum servidor MCP sobe')
  assert(plano.publicarBranch === false, 'sem GitHub total não há publicar_branch (o concluir publica a branch sozinho)')
  assert(plano.blocoPrompt.includes('concluir_atividade publica a branch da atividade e abre o cartão de merge'), 'o prompt deveria explicar o caminho do cartão')
})

verificar('mergePeloCartao: só trabalho com deploy autônomo; pessoal segue no caminho do PR', () => {
  assert(mergePeloCartao({ tipo: 'trabalho', deploy: 'autonomo' }) === true, 'trabalho + autonomo')
  assert(mergePeloCartao({ tipo: 'trabalho', deploy: 'jean' }) === false, 'trabalho com deploy do Jean não tem merge pela plataforma')
  assert(mergePeloCartao({ tipo: 'pessoal', deploy: 'autonomo' }) === false, 'pessoal + autonomo continua no merge por PR')
  const pessoal = planoDeIntegracoes({ politica: POLITICA_TOTAL_AUTONOMO_CRIAR, documento: 'doc', ponteDir: '/home/jean/mikoshi-ponte' })
  assert(pessoal.blocoPrompt.includes('→ merge_pull_request →'), 'o prompt do projeto pessoal não muda')
})

verificar('planoDeIntegracoes: nenhum em tudo → mcpServers vazio, nada permitido', () => {
  const plano = planoDeIntegracoes({ politica: POLITICA_NENHUM, documento: 'doc', ponteDir: '/home/jean/mikoshi-ponte' })
  checarSemVazamento(plano, 'nenhum')
  assert(Object.keys(plano.mcpServers).length === 0, `mcpServers deveria estar vazio, veio ${JSON.stringify(plano.mcpServers)}`)
  assert(plano.ferramentasVercel.length === 0, 'ferramentasVercel deveria estar vazia')
  assert(plano.publicarBranch === false, 'publicarBranch deveria ser false')
  assert(!plano.permitidas.some((p) => p.startsWith('mcp__github__')), 'nenhuma ferramenta do github deveria estar permitida')
  assert(!plano.permitidas.some((p) => p.startsWith('mcp__railway__')), 'nenhuma ferramenta do railway deveria estar permitida')
})

// ---------------------------------------------------------------------- vercel.ts
function fetchFalso(respostas) {
  let i = 0
  const chamadas = []
  const fn = async (url, init) => {
    chamadas.push({ url, init })
    const r = respostas[Math.min(i, respostas.length - 1)]
    i++
    return {
      ok: r.status < 400,
      status: r.status,
      statusText: r.statusText ?? '',
      json: async () => r.body,
      text: async () => JSON.stringify(r.body)
    }
  }
  fn.chamadas = chamadas
  return fn
}

await verificarAsync('vercel.ts: envNomes descarta "value" mesmo que a API mande', async () => {
  const fetchFn = fetchFalso([{ status: 200, body: { envs: [{ key: 'DB_URL', target: ['production'], type: 'encrypted', value: 'segredo-de-verdade' }] } }])
  const cliente = criarClienteVercel({ lerToken: () => 'token-de-teste', fetchFn, time: 'jeanprochas-projects' })
  const envs = await cliente.envNomes('ctrle2-web')
  assert(envs.length === 1, 'deveria devolver 1 variável')
  assert(!('value' in envs[0]), 'não deveria ter "value" no retorno')
  assert(envs[0].key === 'DB_URL' && JSON.stringify(envs[0].target) === JSON.stringify(['production']), 'key/target deveriam vir intactos')
  assert(!JSON.stringify(envs).includes('segredo-de-verdade'), 'o valor do segredo não pode aparecer em lugar nenhum do retorno')
})

await verificarAsync('vercel.ts: erro 403 vira mensagem em PT-BR sem cabeçalho, com o error.message da Vercel', async () => {
  const fetchFn = fetchFalso([{ status: 403, statusText: 'Forbidden', body: { error: { message: 'Not authorized', code: 'forbidden' } } }])
  const cliente = criarClienteVercel({ lerToken: () => 'token-de-teste', fetchFn })
  let erro = null
  try {
    await cliente.projetos()
  } catch (err) {
    erro = err
  }
  assert(erro !== null, 'deveria lançar erro')
  assert(erro.message.includes('403'), `mensagem deveria citar o status, veio: ${erro.message}`)
  assert(erro.message.includes('Not authorized'), `mensagem deveria citar o error.message da Vercel, veio: ${erro.message}`)
  assert(!/bearer/i.test(erro.message), 'a mensagem não deveria vazar o cabeçalho Authorization')
})

await verificarAsync('vercel.ts: o token nunca aparece na URL nem em nenhum outro lugar exceto o header Authorization', async () => {
  const fetchFn = fetchFalso([{ status: 200, body: { projects: [] } }])
  const cliente = criarClienteVercel({ lerToken: () => 'segredo-vercel-xyz', fetchFn })
  await cliente.projetos()
  const [chamada] = fetchFn.chamadas
  assert(!chamada.url.includes('segredo-vercel-xyz'), 'o token não pode aparecer na URL')
  assert(chamada.init.headers.Authorization === 'Bearer segredo-vercel-xyz', 'o token deveria ir só no header Authorization')
})

rmSync(DIST_TESTE, { recursive: true, force: true })

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log('\nOK: ficha de acessos (interpretação, caminho, leitura) e plano de integrações por nível, mais o cliente REST da Vercel')
process.exit(0)
