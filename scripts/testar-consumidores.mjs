#!/usr/bin/env node
/**
 * `npm run test:consumidores` — descoberta entre repositórios (item 4 da reavaliação de 2026-10-25,
 * docs/REAVALIACAO-CAPACIDADES.md §7).
 *
 * Seco: nenhum modelo, nenhum dólar, nenhum SSH. Repositórios git TEMPORÁRIOS e reais (git de verdade), as ferramentas de
 * verdade do `ponte/arquiteta.bundle.mjs` (rode `npx esbuild src/main/arquiteta.ts …` antes, senão mede o bundle velho) num
 * HOME temporário, com o `perguntar` trocado por uma fila de respostas.
 *
 * O que prova:
 *  1. `procurar_consumidores`: acha com arquivo:linha e trecho; não acha sem mentir; branch e commit do clone; os só leitura
 *     entram e o arquivo protegido da ficha nunca é lido; teto de ocorrências por termo; linha longa cortada; termo curto,
 *     termos demais, quebra de linha e repositório inexistente recusados sem procurar; nenhum termo vira comando (execFile,
 *     sem shell); projeto de uma pasta só; repositório que não é git não vira "nenhuma ocorrência"; a procura fica anotada
 *     na atividade ativa (e NÃO conta como observação de fase).
 *  2. O gate da SPEC (`aprovar_spec`) em desenvolvimento num projeto com vários repositórios: recusa sem `contrato`, com
 *     `muda: true` sem cobrir todos os vizinhos, sem a procura ter rodado, com repositório que não existe, com "nenhum" sem
 *     "como procurei"; passa com `muda: false` e com a cobertura completa; a seção entra no SPEC.md (uma vez só) e no cartão.
 *  3. O gate do plano com a SPEC junto (`spec_trivial`, desenvolvimento pequeno): o mesmo gate; fora dele (SPEC já
 *     aprovada à parte, investigação, projeto de uma pasta só), nada é exigido.
 *  4. O pedido do review final traz os consumidores declarados (`blocoDosConsumidoresNoReview`).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

// 05/12: no ok único (SPEC junto do plano) o escopo da SPEC é campo obrigatório do aprovar_plano; fora do ok único os campos são ignorados.
const ESCOPO_DA_SPEC = { dentro_da_spec: ['o que a atividade de teste entrega'], fora_da_spec: [] }

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const BUNDLE = process.env.ARQUITETA_BUNDLE ?? join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
if (!existsSync(BUNDLE)) {
  console.error(`não achei ${BUNDLE} — gere com: npx esbuild src/main/arquiteta.ts --bundle --format=esm --platform=node --external:@anthropic-ai/claude-agent-sdk --external:zod --outfile=ponte/arquiteta.bundle.mjs`)
  process.exit(1)
}
const { criarFerramentasArquiteta, blocoDosConsumidoresNoReview } = await import(pathToFileURL(BUNDLE).href)

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' }).toString().trim()
function criarRepo(pasta, arquivos, branch = 'main') {
  mkdirSync(pasta, { recursive: true })
  git(pasta, 'init', '-q', '-b', branch)
  for (const [caminho, conteudo] of Object.entries(arquivos)) {
    mkdirSync(dirname(join(pasta, caminho)), { recursive: true })
    writeFileSync(join(pasta, caminho), conteudo, 'utf8')
  }
  git(pasta, 'add', '.')
  git(pasta, 'commit', '-q', '-m', 'um')
}
const linhas = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)).join('\n') + '\n'

const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-consumidores-'))
const PRONTO = { escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'teste seco: nada a rodar de ponta a ponta', criterios_aceite: 'teste seco: nenhum resultado a cobrar' }

/** O projeto REIN em miniatura: api (onde a mudança nasce), web e mobile (commitam) e core (só leitura, com arquivo protegido). */
function projetoComVizinhos(nome = 'rein') {
  const proj = join(raiz, nome)
  // Sem docs/.IA na raiz, iniciar_atividade recusa (o onboarding do projeto precisa ter rodado).
  mkdirSync(join(proj, 'docs', '.IA'), { recursive: true })
  criarRepo(join(proj, 'api'), { 'app/Busca.php': "<?php\nreturn ['codcadgeral' => $c->codcadgeral];\n" })
  criarRepo(
    join(proj, 'web'),
    {
      // O consumidor: a linha 12 usa o campo que a Api vai trocar.
      'src/Cliente.vue': `${linhas(11, (i) => `// linha ${i}`)}const rotulo = item.codcadgeral\n`,
      // 50 ocorrências do mesmo termo, para o teto.
      'src/muitos.ts': linhas(50, (i) => `const k${i} = termo_muitos`),
      // Uma linha de 700 caracteres com o termo no meio.
      'src/minificado.js': `${'a'.repeat(300)}termo_longo${'b'.repeat(400)}\n`,
      // Termos com cara de comando: precisam ser achados como TEXTO.
      'src/comando.sh': 'echo $(touch pwned-no-web); ls\n',
      'src/opcao.txt': '--open-files-in-pager=touch pwned-opcao\n'
    },
    'homolog'
  )
  criarRepo(join(proj, 'mobile'), { 'src/tela.ts': 'export const tela = 1\n' }, 'develop')
  criarRepo(join(proj, 'core'), { 'lib/Cadastro.php': "<?php // usa codcadgeral\n", 'app/config/config.php': "<?php\n$codcadgeral = 'SEGREDO-NAO-MOSTRAR';\n" }, '6.6.0')
  const repositorios = [
    { nome: 'api', pasta: join(proj, 'api'), branchBase: 'main' },
    { nome: 'web', pasta: join(proj, 'web'), branchBase: 'homolog' },
    { nome: 'mobile', pasta: join(proj, 'mobile'), branchBase: 'develop' },
    { nome: 'core', pasta: join(proj, 'core'), branchBase: '6.6.0', somenteLeitura: true, protegidos: ['app/config/config.php'] }
  ]
  return { proj, repositorios }
}

/** HOME temporário, a Arquiteta de verdade e um `perguntar` que responde em fila (anotando cada pergunta). */
function laboratorio(projeto, respostas = []) {
  const home = mkdtempSync(join(raiz, 'home-'))
  writeFileSync(join(home, 'ponte-trabalho.mjs'), 'process.exit(0)\n', 'utf8')
  const perguntas = []
  const fila = [...respostas]
  const servidor = criarFerramentasArquiteta({
    home,
    base: home,
    projeto,
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async (p) => {
      perguntas.push(p)
      return fila.shift() ?? { texto: 'pode ir', aprovado: true }
    },
    avisar: () => {}
  })
  const chamar = async (nome, args = {}) => (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text
  const pasta = () => join(home, 'atividades', readdirSync(join(home, 'atividades'))[0])
  const estado = () => JSON.parse(readFileSync(join(pasta(), 'atividade.json'), 'utf8'))
  const spec = () => readFileSync(join(pasta(), 'SPEC.md'), 'utf8')
  return { home, chamar, perguntas, pasta, estado, spec }
}

const specCom = (n) => `## Objetivo\n\ntrocar o campo\n\n### Como saber que ficou certo\n\n${Array.from({ length: n }, (_, i) => `- C${i + 1}: quando busco, vejo a coisa ${i + 1}`).join('\n')}\n`
const SPEC_OK = {
  dentro: ['a busca leve de clientes devolve codcadgeral no lugar de id'],
  fora: ['nada'],
  decisoes: ['escolhi manter id por uma versão, porque o Mobile antigo ainda o lê'],
  discovery_lido: ['api/app/Busca.php'],
  discovery_nao_verificado: ['nada'],
  // G.29: com PO (desenvolvimento médio), aprovar_spec exige `provaPor` por critério — o assunto deste teste é o contrato, então tudo "codigo".
  criterios_prova: [
    { id: 'C1', provaPor: 'codigo' },
    { id: 'C2', provaPor: 'codigo' }
  ]
}
const CONSUMIDORES_COMPLETOS = [
  { repositorio: 'web', onde: 'src/Cliente.vue:12', como_procurei: 'procurar_consumidores com "codcadgeral": uma ocorrência no Web' },
  { repositorio: 'mobile', onde: 'nenhum', como_procurei: 'procurar_consumidores com "codcadgeral": nenhuma ocorrência no Mobile' },
  { repositorio: 'core', onde: 'nenhum', como_procurei: 'procurar_consumidores com "codcadgeral": só o cadastro antigo, que não lê a busca leve' }
]
const CONTRATO_COMPLETO = { muda: true, o_que: 'a busca leve de clientes deixa de devolver id e devolve codcadgeral', nasce_em: 'api', consumidores: CONSUMIDORES_COMPLETOS }

try {
  // ------------------------------------------------------------------------------------------------ 1
  console.log('\n1) procurar_consumidores: a procura, mecânica e sem injeção')
  {
    const { proj, repositorios } = projetoComVizinhos('rein1')
    const L = laboratorio({ apelido: 'rein', pasta: proj, repositorios })

    const semAtividade = await L.chamar('procurar_consumidores', { termos: ['codcadgeral'], repositorio: 'api' })
    ok('acha o consumidor no Web com arquivo:linha e o trecho', semAtividade.includes('src/Cliente.vue:12: const rotulo = item.codcadgeral'), semAtividade)
    ok('mostra a branch e o commit curto de cada clone', ['api', 'web', 'mobile', 'core'].every((n, i) => semAtividade.includes(`branch \`${['main', 'homolog', 'develop', '6.6.0'][i]}\`, commit \`${git(join(proj, n), 'rev-parse', '--short', 'HEAD')}\``)), semAtividade)
    ok('onde não há ocorrência diz "nenhuma ocorrência"', /### mobile[^\n]*\n- `codcadgeral`: nenhuma ocorrência\./.test(semAtividade), semAtividade)
    ok('o repositório de origem vem marcado; o só leitura também', semAtividade.includes('### api (onde a mudança nasce)') && semAtividade.includes('### core (só leitura)'), semAtividade)
    ok('o só leitura entra na procura (core achado)', semAtividade.includes('lib/Cadastro.php:1:'), semAtividade)
    ok('o arquivo protegido da ficha nunca aparece, nem o seu conteúdo', !semAtividade.includes('config.php') && !semAtividade.includes('SEGREDO-NAO-MOSTRAR'), semAtividade)
    ok('sem atividade ativa avisa que a procura não ficou registrada', semAtividade.includes('Sem atividade ativa') && semAtividade.includes('NÃO ficou registrada'), semAtividade.slice(-300))

    // Teto por termo e por repositório.
    const muitos = await L.chamar('procurar_consumidores', { termos: ['termo_muitos'] })
    const secaoWeb = muitos.slice(muitos.indexOf('### web'), muitos.indexOf('### mobile'))
    ok('teto: mostra 40 das 50 ocorrências e diz quantas ficaram de fora', secaoWeb.includes('50 ocorrência(s) (mostro 40; 10 ficaram de fora)') && (secaoWeb.match(/src\/muitos\.ts:\d+:/g) ?? []).length === 40, secaoWeb.slice(0, 500))
    // Linha longa cortada.
    const longo = await L.chamar('procurar_consumidores', { termos: ['termo_longo'] })
    const linhaLonga = longo.split('\n').find((l) => l.includes('src/minificado.js:1:')) ?? ''
    ok('linha de 700 caracteres vem cortada em ~200 com reticências', linhaLonga.endsWith('…') && linhaLonga.length < 260 && linhaLonga.length > 150, `${linhaLonga.length}: ${linhaLonga.slice(0, 80)}`)

    // Recusas, sem procurar.
    const curto = await L.chamar('procurar_consumidores', { termos: ['id'] })
    ok('termo curto (2 caracteres) é recusado e nada é procurado', curto.includes('Recusado, nada foi procurado') && curto.includes('curto demais') && !curto.includes('###'), curto)
    const nove = await L.chamar('procurar_consumidores', { termos: Array.from({ length: 9 }, (_, i) => `termo_numero_${i}`) })
    ok('9 termos é recusado (máximo 8)', nove.includes('máximo é 8') && !nove.includes('###'), nove)
    const oito = await L.chamar('procurar_consumidores', { termos: Array.from({ length: 8 }, (_, i) => `termo_numero_${i}`) })
    ok('8 termos passa', oito.includes('### api') && !oito.includes('Recusado'), oito.slice(0, 200))
    const quebra = await L.chamar('procurar_consumidores', { termos: ['codcadgeral\nid'] })
    ok('termo com quebra de linha é recusado', quebra.includes('quebra de linha') && !quebra.includes('###'), quebra)
    const vazio = await L.chamar('procurar_consumidores', { termos: [] })
    ok('lista de termos vazia é recusada', vazio.includes('Recusado, nada foi procurado') && !vazio.includes('###'), vazio)
    const repoRuim = await L.chamar('procurar_consumidores', { termos: ['codcadgeral'], repositorio: 'fantasma' })
    ok('repositório de origem que não existe é recusado, com a lista dos que existem', repoRuim.includes('"fantasma" não existe') && repoRuim.includes('api, web, mobile, core'), repoRuim)

    // Nenhum termo vira comando.
    const injecao = await L.chamar('procurar_consumidores', { termos: ['$(touch pwned-no-web)', '; touch pwned-ponto-e-virgula', '--open-files-in-pager=touch pwned-opcao', '`touch pwned-crase`'] })
    ok('termo com $(…) é procurado como texto (achado no arquivo que o contém)', injecao.includes('src/comando.sh:1:'), injecao)
    ok('termo que parece opção do git é só texto', /src\/opcao\.txt:1:/.test(injecao), injecao)
    const pwned = ['api', 'web', 'mobile', 'core'].some((n) => ['pwned-no-web', 'pwned-ponto-e-virgula', 'pwned-opcao', 'pwned-crase'].some((f) => existsSync(join(proj, n, f)) || existsSync(join(process.cwd(), f))))
    ok('nenhum comando embutido nos termos foi executado (nenhum arquivo criado)', !pwned)

    // A procura fica anotada na atividade ativa — e não conta como observação de fase.
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Campo novo', objetivo: 'trocar id por codcadgeral na busca leve' })
    const antes = L.estado()
    const comAtividade = await L.chamar('procurar_consumidores', { termos: ['codcadgeral', 'ClienteSelect'], repositorio: 'api' })
    const depois = L.estado()
    ok('com atividade ativa não há aviso de "não registrada"', !comAtividade.includes('NÃO ficou registrada'), comAtividade.slice(-200))
    ok('a procura ficou no estado: termos, hora e origem', depois.procurasDeConsumidores?.length === 1 && depois.procurasDeConsumidores[0].termos.join() === 'codcadgeral,ClienteSelect' && !!depois.procurasDeConsumidores[0].em && depois.procurasDeConsumidores[0].origem === 'api', JSON.stringify(depois.procurasDeConsumidores))
    ok('NÃO conta como observação (não destrava marcar_fase)', (depois.observacoesForaDeFase ?? 0) === (antes.observacoesForaDeFase ?? 0), `${antes.observacoesForaDeFase} -> ${depois.observacoesForaDeFase}`)
    await L.chamar('procurar_consumidores', { termos: ['codcadgeral'] })
    ok('uma segunda procura soma, sem apagar a primeira', L.estado().procurasDeConsumidores.length === 2)
    ok('a procura recusada não é anotada', (await L.chamar('procurar_consumidores', { termos: ['id'] })).includes('Recusado') && L.estado().procurasDeConsumidores.length === 2)
  }

  console.log('\n   1b) projeto de uma pasta só, e repositório que não é git')
  {
    const proj = join(raiz, 'um-so')
    mkdirSync(join(proj, 'docs', '.IA'), { recursive: true })
    criarRepo(join(proj, 'app'), { 'a.ts': 'codcadgeral\n' })
    const L = laboratorio({ apelido: 'um', pasta: proj })
    const r = await L.chamar('procurar_consumidores', { termos: ['codcadgeral'] })
    ok('uma pasta só: responde que não há vizinhos (não é erro)', r.includes('uma pasta só') && r.includes('não há repositórios vizinhos'), r)

    const proj2 = join(raiz, 'com-pasta-solta')
    mkdirSync(join(proj2, 'docs', '.IA'), { recursive: true })
    criarRepo(join(proj2, 'api'), { 'a.ts': 'codcadgeral\n' })
    mkdirSync(join(proj2, 'legado'), { recursive: true })
    writeFileSync(join(proj2, 'legado', 'x.php'), 'codcadgeral\n')
    const L2 = laboratorio({ apelido: 'solta', pasta: proj2, repositorios: [{ nome: 'api', pasta: join(proj2, 'api') }, { nome: 'legado', pasta: join(proj2, 'legado') }] })
    const r2 = await L2.chamar('procurar_consumidores', { termos: ['codcadgeral'] })
    ok('pasta que não é repositório: diz que NADA foi procurado nela, não "nenhuma ocorrência"', r2.includes('### legado') && r2.includes('NADA foi procurado aqui') && !/### legado[^\n]*\n- `codcadgeral`: nenhuma/.test(r2), r2)
    ok('o outro repositório segue sendo procurado', r2.includes('a.ts:1:'), r2)
  }

  // ------------------------------------------------------------------------------------------------ 2
  console.log('\n2) aprovar_spec: a declaração de contrato em desenvolvimento com vários repositórios')
  {
    const { proj, repositorios } = projetoComVizinhos('rein2')
    const L = laboratorio({ apelido: 'rein', pasta: proj, repositorios }, [{ texto: 'devolvo: confirma o mobile', aprovado: false }])
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Campo novo', objetivo: 'trocar id por codcadgeral na busca leve' })
    await L.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(2) })

    const sem = await L.chamar('aprovar_spec', SPEC_OK)
    ok('sem "contrato": recusa e o Jean não é acordado', sem.includes('Falta o campo "contrato"') && L.perguntas.length === 0, sem)
    ok('a recusa ensina: o formato de muda:false e de muda:true, os repositórios e o caso real', sem.includes('contrato: { muda: false }') && sem.includes('muda: true') && sem.includes('api, web, mobile, core') && sem.includes('codcadgeral') && sem.includes('procurar_consumidores'), sem)

    const parcial = await L.chamar('aprovar_spec', { ...SPEC_OK, contrato: { muda: true, o_que: 'a busca leve passa a devolver codcadgeral', nasce_em: 'api', consumidores: [CONSUMIDORES_COMPLETOS[0]] } })
    ok('muda:true sem cobrir mobile e core: recusa nomeando os que faltam', parcial.includes('não cobre os repositórios mobile, core') && L.perguntas.length === 0, parcial)

    const semProcura = await L.chamar('aprovar_spec', { ...SPEC_OK, contrato: CONTRATO_COMPLETO })
    ok('cobertura completa mas procurar_consumidores nunca rodou: recusa', semProcura.includes('procurar_consumidores NÃO rodou nesta atividade') && L.perguntas.length === 0, semProcura)

    // Procura feita em OUTRA atividade/antes de existir esta não vale: aqui ainda não rodou. Roda agora.
    await L.chamar('procurar_consumidores', { termos: ['codcadgeral'], repositorio: 'api' })

    const repoFalso = await L.chamar('aprovar_spec', { ...SPEC_OK, contrato: { ...CONTRATO_COMPLETO, consumidores: [...CONSUMIDORES_COMPLETOS, { repositorio: 'desktop', onde: 'nenhum', como_procurei: 'procurei por tudo, juro' }] } })
    ok('repositório que não está na ficha: recusa com a lista dos que existem', repoFalso.includes('"desktop" não existe neste projeto') && repoFalso.includes('api, web, mobile, core') && L.perguntas.length === 0, repoFalso)

    const nenhumSemComo = await L.chamar('aprovar_spec', { ...SPEC_OK, contrato: { ...CONTRATO_COMPLETO, consumidores: [CONSUMIDORES_COMPLETOS[0], { repositorio: 'mobile', onde: 'nenhum', como_procurei: '' }, CONSUMIDORES_COMPLETOS[2]] } })
    ok('"nenhum" sem "como_procurei": recusa', nenhumSemComo.includes('"como_procurei" está vazio') && nenhumSemComo.includes('mobile') && L.perguntas.length === 0, nenhumSemComo)

    const semOQue = await L.chamar('aprovar_spec', { ...SPEC_OK, contrato: { ...CONTRATO_COMPLETO, o_que: '' } })
    ok('muda:true sem "o_que": recusa', semOQue.includes('falta "o_que"') && L.perguntas.length === 0, semOQue)

    const nasceFalso = await L.chamar('aprovar_spec', { ...SPEC_OK, contrato: { ...CONTRATO_COMPLETO, nasce_em: 'fantasma' } })
    ok('nasce_em que não existe: recusa', nasceFalso.includes('nasce_em') && nasceFalso.includes('"fantasma" não existe'), nasceFalso)

    ok('nada foi gravado nas recusas: SPEC.md sem a seção e estado sem contrato', !L.spec().includes('Contrato e consumidores') && L.estado().contrato === undefined)

    // Passa: a origem vem da procura (repositorio: 'api') quando o contrato não diz nasce_em.
    const { nasce_em, ...semNasceEm } = CONTRATO_COMPLETO
    void nasce_em
    const devolvida = await L.chamar('aprovar_spec', { ...SPEC_OK, contrato: semNasceEm })
    ok('cobertura completa + procura rodada: a SPEC vai ao Jean (a origem vem do repositorio da procura)', L.perguntas.length === 1 && L.perguntas[0].tipo === 'gate-spec', devolvida)
    const p = L.perguntas[0]
    ok('o cartão leva o contrato estruturado em spec.contrato', p?.spec?.contrato?.muda === true && p.spec.contrato.consumidores.length === 3 && p.spec.contrato.consumidores[0].repositorio === 'web' && p.spec.contrato.consumidores[0].onde === 'src/Cliente.vue:12' && p.spec.contrato.consumidores[0].comoProcurei.includes('codcadgeral'), JSON.stringify(p?.spec?.contrato))
    ok('o texto do cartão traz a seção "Contrato e consumidores nos outros repositórios"', p?.texto.includes('**Contrato e consumidores nos outros repositórios:**') && p.texto.includes('- web: src/Cliente.vue:12') && p.texto.includes('Muda contrato que outro repositório use?** Sim'), p?.texto)
    ok('o SPEC.md ganhou a seção, com os consumidores', L.spec().includes('## Contrato e consumidores nos outros repositórios') && L.spec().includes('- web: src/Cliente.vue:12 — como procurei:'), L.spec())
    ok('o estado guarda a declaração', L.estado().contrato?.muda === true && L.estado().contrato.consumidores.length === 3)
    ok('o Jean devolveu: o comentário dele também está no SPEC.md', L.spec().includes('devolvo: confirma o mobile'))

    // Pedir de novo, igual: a seção não duplica; aprovada, passa.
    const aprovada = await L.chamar('aprovar_spec', { ...SPEC_OK, contrato: semNasceEm })
    ok('pedir de novo com a mesma declaração: aprovada, e a seção não se repete', aprovada.includes('O Jean aprovou a SPEC') && (L.spec().match(/## Contrato e consumidores nos outros repositórios/g) ?? []).length === 1, L.spec())
  }

  console.log('\n   2b) muda:false passa; o que não é desenvolvimento em vários repositórios não é cobrado')
  {
    const { proj, repositorios } = projetoComVizinhos('rein2b')
    const L = laboratorio({ apelido: 'rein', pasta: proj, repositorios })
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Texto da tela', objetivo: 'trocar um texto da tela do Web' })
    await L.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(2) })
    const falso = await L.chamar('aprovar_spec', { ...SPEC_OK, contrato: { muda: false } })
    ok('muda:false passa sem procurar_consumidores e sem consumidores', falso.includes('O Jean aprovou a SPEC') && L.perguntas.length === 1, falso)
    ok('muda:false também vai ao cartão e ao SPEC.md', L.perguntas[0].spec.contrato?.muda === false && L.perguntas[0].texto.includes('Muda contrato que outro repositório use?** Não') && L.spec().includes('## Contrato e consumidores nos outros repositórios'), L.perguntas[0].texto)

    const inv = laboratorio({ apelido: 'rein', pasta: proj, repositorios })
    await inv.chamar('iniciar_atividade', { tipo: 'investigacao', porte: 'medio', titulo: 'Quem usa o campo', objetivo: 'investigar quem usa o campo id' })
    await inv.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(2) })
    const r = await inv.chamar('aprovar_spec', SPEC_OK)
    ok('investigação num projeto com vários repositórios: contrato não é exigido', r.includes('O Jean aprovou a SPEC') && inv.perguntas[0].spec.contrato === undefined, r)

    const um = join(raiz, 'um-so-gate')
    mkdirSync(join(um, 'docs', '.IA'), { recursive: true })
    criarRepo(join(um, 'app'), { 'a.ts': 'x\n' })
    const U = laboratorio({ apelido: 'um', pasta: um })
    await U.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Texto', objetivo: 'trocar um texto da tela' })
    await U.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(2) })
    const u = await U.chamar('aprovar_spec', SPEC_OK)
    ok('projeto de uma pasta só: contrato não é exigido e não aparece no cartão', u.includes('O Jean aprovou a SPEC') && U.perguntas[0].spec.contrato === undefined && !U.spec().includes('Contrato e consumidores'), u)
  }

  // ------------------------------------------------------------------------------------------------ 3
  console.log('\n3) o gate do plano quando a SPEC vai junto (spec_trivial e desenvolvimento pequeno)')
  {
    const fase = { nome: 'trocar o campo', instrucao: 'teste seco: nada a fazer', teste: 'nada a testar, é teste seco', depende: [], repositorio: 'api', atende: ['C1'] }
    const APROVAR = { resumo: 'uma fase de teste seco, na api', decisoes: 'nenhuma decisão: é teste seco', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC }
    const { proj, repositorios } = projetoComVizinhos('rein3')
    // O Jean devolve sempre: assim nada passa da pergunta (a branch por repositório não é o que este teste prova).
    const L = laboratorio({ apelido: 'rein', pasta: proj, repositorios }, [{ texto: 'devolvo para ver o cartão', aprovado: false }, { texto: 'devolvo de novo', aprovado: false }, { texto: 'devolvo a terceira', aprovado: false }])
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'pequeno', titulo: 'Campo pequeno', objetivo: 'trocar id por codcadgeral na busca leve' })
    await L.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(1) })
    const plano = await L.chamar('definir_fases', { fases: [fase], ...PRONTO, spec_trivial: true })
    ok('desenvolvimento pequeno: o plano é gravado com a SPEC junto', L.estado().estado === 'aguardando-ok' && L.estado().specFundida === true, plano)

    const sem = await L.chamar('aprovar_plano', APROVAR)
    ok('aprovar_plano com a SPEC junto e sem "contrato": recusa e o Jean não é acordado', sem.includes('Falta o campo "contrato"') && L.perguntas.length === 0, sem)
    const semProcura = await L.chamar('aprovar_plano', { ...APROVAR, contrato: CONTRATO_COMPLETO })
    ok('muda:true sem a procura ter rodado: recusa', semProcura.includes('procurar_consumidores NÃO rodou') && L.perguntas.length === 0, semProcura)
    const parcial = await L.chamar('aprovar_plano', { ...APROVAR, contrato: { ...CONTRATO_COMPLETO, consumidores: [CONSUMIDORES_COMPLETOS[0]] } })
    ok('muda:true sem cobrir todos os vizinhos: recusa', parcial.includes('não cobre os repositórios mobile, core') && L.perguntas.length === 0, parcial)

    await L.chamar('procurar_consumidores', { termos: ['codcadgeral'], repositorio: 'api' })
    const comContrato = await L.chamar('aprovar_plano', { ...APROVAR, contrato: CONTRATO_COMPLETO })
    const p = L.perguntas[0]
    ok('com a declaração completa: o gate do plano abre, com a SPEC junto', p?.tipo === 'gate-plano' && !!p.spec, comContrato.slice(0, 300))
    ok('o cartão da SPEC junto leva spec.contrato', p?.spec?.contrato?.muda === true && p.spec.contrato.consumidores.length === 3, JSON.stringify(p?.spec?.contrato))
    ok('o texto do gate traz a seção do contrato antes da régua do plano', p?.texto.indexOf('**Contrato e consumidores nos outros repositórios:**') > 0 && p.texto.indexOf('**Contrato e consumidores nos outros repositórios:**') < p.texto.indexOf('\n\n---\n\n'), p?.texto.slice(0, 900))
    ok('o SPEC.md ganhou a seção e a devolução do Jean', L.spec().includes('## Contrato e consumidores nos outros repositórios') && L.spec().includes('## Devolução do Jean (SPEC e plano)'), L.spec())
    const denovo = await L.chamar('aprovar_plano', { ...APROVAR, contrato: CONTRATO_COMPLETO })
    ok('pedir o ok de novo com a mesma declaração não duplica a seção', (L.spec().match(/## Contrato e consumidores nos outros repositórios/g) ?? []).length === 1 && L.perguntas.length === 2, denovo.slice(0, 200))

    // AJ (REIN, 28/10): três campos errados (frase falada longa, nasce_em inexistente, vizinhos sem entrada) voltam numa recusa só,
    // numerada — antes era uma recusa por campo, e cada uma custava à Arquiteta regerar o pedido inteiro.
    const tres = await L.chamar('aprovar_plano', {
      ...APROVAR,
      // 02/11: a folga subiu para 20% (480 para o teto de 400): 20 repetições = 520.
      fraseParaOJean: 'frase falada longa demais '.repeat(20),
      contrato: { ...CONTRATO_COMPLETO, nasce_em: 'repositorio-que-nao-existe', consumidores: [CONSUMIDORES_COMPLETOS[0]] }
    })
    ok(
      'AJ: frase longa, nasce_em errado e vizinhos faltando voltam numa recusa só, numerada, e o Jean não é acordado',
      tres.includes('3 problemas neste pedido') && tres.includes('"fraseParaOJean"') && tres.includes('"repositorio-que-nao-existe" não existe') && tres.includes('não cobre os repositórios') && tres.includes('mobile, core') && tres.includes('NADA foi enviado ao Jean') && L.perguntas.length === 2,
      tres
    )
    // AJ: "api (rotas da busca, branch main)" é a api da ficha — o nome vale como prefixo quando o que segue não é letra nem número.
    const prefixo = await L.chamar('aprovar_plano', { ...APROVAR, contrato: { ...CONTRATO_COMPLETO, nasce_em: 'api (rotas da busca, branch main)', consumidores: [{ ...CONSUMIDORES_COMPLETOS[0], repositorio: 'web (src/)' }, CONSUMIDORES_COMPLETOS[1], CONSUMIDORES_COMPLETOS[2]] } })
    ok(
      'AJ: o nome do repositório com complemento entre parênteses é aceito como o da ficha (nasce_em e consumidores)',
      L.perguntas.length === 3 && L.estado().contrato?.nasceEm === 'api' && L.estado().contrato?.consumidores?.[0]?.repositorio === 'web',
      `${prefixo.slice(0, 200)} | ${JSON.stringify(L.estado().contrato)}`
    )

    // Desenvolvimento médio com a SPEC já aprovada à parte: o contrato foi dado lá; o plano não pede de novo.
    const M = laboratorio({ apelido: 'rein', pasta: proj, repositorios }, [{ texto: 'devolvo o plano', aprovado: false }])
    await M.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Campo médio', objetivo: 'trocar id por codcadgeral na busca leve' })
    await M.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(2) })
    const arq = join(M.pasta(), 'atividade.json')
    writeFileSync(arq, JSON.stringify({ ...M.estado(), specAprovadaEm: new Date().toISOString() }, null, 2))
    await M.chamar('definir_fases', { fases: [{ ...fase, atende: ['C1', 'C2'] }], ...PRONTO })
    await M.chamar('aprovar_plano', { resumo: APROVAR.resumo, decisoes: APROVAR.decisoes })
    ok('SPEC aprovada à parte: o gate do plano não pede "contrato" de novo (a pergunta chega ao Jean)', M.perguntas.length === 1 && M.perguntas[0].tipo === 'gate-plano' && !M.perguntas[0].spec, JSON.stringify(M.perguntas[0] ?? null).slice(0, 300))

    // Investigação: gate único, mas o contrato é de desenvolvimento.
    const I = laboratorio({ apelido: 'rein', pasta: proj, repositorios }, [{ texto: 'devolvo', aprovado: false }])
    await I.chamar('iniciar_atividade', { tipo: 'investigacao', porte: 'pequeno', titulo: 'Quem usa', objetivo: 'investigar quem usa o campo id' })
    await I.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(1) })
    await I.chamar('definir_fases', { fases: [fase], ...PRONTO, spec_trivial: true })
    await I.chamar('aprovar_plano', APROVAR)
    ok('investigação (gate único): contrato não é exigido', I.perguntas.length === 1 && I.perguntas[0].tipo === 'gate-plano' && I.perguntas[0].spec?.contrato === undefined, JSON.stringify(I.perguntas[0] ?? null).slice(0, 300))
  }

  // ------------------------------------------------------------------------------------------------ 4
  console.log('\n4) o review final recebe a lista de consumidores')
  {
    const bloco = blocoDosConsumidoresNoReview({
      muda: true,
      oQue: 'a busca leve deixa de devolver id e devolve codcadgeral',
      nasceEm: 'api',
      consumidores: CONSUMIDORES_COMPLETOS.map((c) => ({ repositorio: c.repositorio, onde: c.onde, comoProcurei: c.como_procurei }))
    })
    ok('diz o que muda e onde nasce', bloco.includes('a busca leve deixa de devolver id e devolve codcadgeral') && bloco.includes('nasce em api'), bloco)
    ok('lista o consumidor real com arquivo:linha e como a Arquiteta procurou', bloco.includes('- web: src/Cliente.vue:12 (como procurou: procurar_consumidores com "codcadgeral"'), bloco)
    ok('manda conferir CADA um: ajustado na atividade ou compatível', bloco.includes('Confira CADA consumidor') && bloco.includes('ajustado NESTA atividade') && bloco.includes('continua compatível'), bloco)
    ok('consumidor quebrado é [bloqueia]', bloco.includes('Consumidor quebrado é `[bloqueia]`'), bloco)
    ok('os declarados "nenhum" vão à parte, para o revisor reabrir só se o diff der motivo', bloco.includes('Declarados SEM consumidor: mobile') && bloco.includes('core') && !bloco.includes('- mobile:'), bloco)
    ok('manda procurar o que a lista pode ter deixado de fora', bloco.includes('consumidor que a lista NÃO tem'), bloco)
  }
} finally {
  rmSync(raiz, { recursive: true, force: true })
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas === 0 ? 0 : 1)
