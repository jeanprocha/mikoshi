#!/usr/bin/env node
/**
 * TESTE SECO dos seis becos da avaliação da "OS Campo segue o módulo os3" (recusa sem saída, ou opção que a plataforma não executa).
 *
 *  (1) a fase de correção da QA dá o destino `fase:<n>` aos achados abertos da QA que citam o critério corrigido;
 *  (2) apontar em `achados_resolvidos` um achado que a baixa automática já fechou vira "já estava baixado", sem recusa;
 *  (3) `mesma_causa_que` junta critérios numa fase só; mesma evidência sem a declaração é avisada antes de abrir a segunda fase;
 *  (4) `conferirBranchAntesDoPlano`: a conferência da branch, sem efeito colateral, antes do cartão do plano;
 *  (5) `perguntar_ao_jean` com triagem aberta só aceita `recomendacao` com `medido` e uma medição depois da abertura;
 *  (6) a fumaça compara com o status que o critério declara (404 esperado não barra a entrega).
 *
 * Seco: sem modelo, sem SSH. Precisa do bundle da arquiteta (`npm run build:ponte`). Rode com `npm run test:becos-2011`.
 */
import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'becos-2011-'))
function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}
const { AtividadeService } = await import(bundlar('src/main/atividades.ts', 'atividades'))
const estado = await import(bundlar('src/main/agentes/estado.ts', 'estado'))
const techlead = await import(bundlar('src/main/agentes/ferramentas-techlead.ts', 'techlead'))
const BUNDLE = join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
if (!existsSync(BUNDLE)) {
  console.error('rode `npm run build:ponte` antes')
  process.exit(1)
}
const A = await import(pathToFileURL(BUNDLE).href)

let falhas = 0
function ok(condicao, descricao, detalhe = '') {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}${detalhe ? `\n      ${String(detalhe).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

function novoServico(apelido) {
  const home = mkdtempSync(join(dir, 'home-'))
  const pastaProjeto = join(dir, `projeto-${apelido}-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(join(pastaProjeto, '.IA'), { recursive: true })
  return { svc: new AtividadeService({ home, projeto: { apelido, pasta: pastaProjeto }, aoMudar: () => {} }), home }
}
const SPEC = '### Como saber que ficou certo\n\n- C1: quando abro a tela, vejo a lista\n- C2: quando chamo a API, ela devolve cinco itens\n- C3: o arquivo exemplos/chamar.sh devolve 404\n'
function fecharFaseOk(svc, n) {
  svc.marcarFaseEmCurso(n, `faça a fase ${n}`)
  svc.registrarObservacao()
  const r = svc.marcarFase(n, 'ok', 'saída da evidência, tudo certo', 'nada')
  if (!r.ok) throw new Error(`marcarFase(${n}) falhou: ${r.mensagem}`)
}
/** Atividade com duas fases ok, entregue à QA e reprovada nos critérios dados (todos "falhou"), esperando classificação. */
function reprovada(apelido, falhados) {
  const { svc } = novoServico(apelido)
  svc.iniciar('Lista de itens', 'Mostrar a lista de itens na tela e na API.')
  svc.definirPerfil('desenvolvimento', 'medio')
  svc.registrar('SPEC', SPEC)
  svc.aprovarSpec('ok')
  const p = svc.definirFases(
    [
      { nome: 'Tela da lista', instrucao: 'monte a tela da lista', teste: 'a lista aparece', atende: ['C1'] },
      { nome: 'API da lista', instrucao: 'exponha a API da lista', teste: 'a API devolve cinco itens', atende: ['C2', 'C3'] }
    ],
    'rodar os testes da área e a arquitetura',
    'a lista aparece e a API devolve cinco itens',
    false,
    'testes da área mais a arquitetura',
    { exigida: true, motivo: 'C1 e C2 se provam por tela e API' }
  )
  if (!p.ok) throw new Error(p.mensagem)
  svc.aprovarPlano()
  fecharFaseOk(svc, 1)
  fecharFaseOk(svc, 2)
  svc.definirAgente('techlead')
  svc.entregarParaQa()
  const r = svc.registrarVereditoQa({
    veredito: 'reprovado',
    criterios: [
      ...['C1', 'C2', 'C3'].map((id) =>
        falhados.includes(id)
          ? { id, resultado: 'falhou', como: `abri o ${id}`, oQueVi: `${id} não bate`, esperava: `${id} certo` }
          : { id, resultado: 'passou', prova: `provas/qa/${id.toLowerCase()}/` }
      )
    ]
  })
  if (!r.ok) throw new Error(r.mensagem)
  return svc
}
const EV = (x) => `Itens.php:${x}: o controlador não trata o caso do critério e devolve vazio`

console.log('\n(1) a fase de correção da QA dá destino aos achados da QA que citam o critério')
{
  const svc = reprovada('b1', ['C2'])
  const pasta = svc.obterAtiva().pasta
  const daQa = estado.acrescentarAchado(pasta, { origem: 'qa', nivel: 'corrige', oQue: 'C2: a lista vem vazia na API', onde: '/itens' }).valor
  const outroCriterio = estado.acrescentarAchado(pasta, { origem: 'qa', nivel: 'corrige', oQue: 'C1: o botão está torto' }).valor
  const doReview = estado.acrescentarAchado(pasta, { origem: 'review', nivel: 'corrige', oQue: 'C2 sem teste no controlador' }).valor
  const nit = estado.acrescentarAchado(pasta, { origem: 'qa', nivel: 'nit', oQue: 'C2: cor do texto' }).valor
  const r = svc.classificarReprovacao([{ id: 'C2', causa: 'codigo', evidencia: EV(12) }])
  ok(r.ok && r.fasesDeCorrecao?.length === 1, 'classificou e abriu uma fase de correção', r.mensagem)
  const n = r.fasesDeCorrecao?.[0]
  const fila = estado.listarAchados(pasta)
  const dest = (id) => fila.find((x) => x.id === id)?.destino
  ok(dest(daQa.id) === `fase:${n}`, `o achado da QA que cita C2 ganhou fase:${n}`, dest(daQa.id))
  ok(dest(outroCriterio.id) === null, 'vizinho: o achado da QA que cita outro critério (C1) segue aberto')
  ok(dest(doReview.id) === null && dest(nit.id) === null, 'vizinho: achado de outra origem ou nível nit não muda')
  fecharFaseOk(svc, n)
  ok(estado.listarAchados(pasta).find((x) => x.id === daQa.id)?.destino === `fase:${n}`, 'a fase fechada com sucesso mantém o destino')
  ok(!estado.listarAchados(pasta, { soAbertos: true }).some((x) => x.id === daQa.id), 'e ele não aparece mais como achado aberto sem destino (o que barrava o concluir_atividade)')
}

console.log('\n(2) apontar achado que a baixa automática já fechou: "já estava baixado"')
{
  const { svc } = novoServico('b2')
  svc.iniciar('Docs', 'Documentar.')
  svc.definirPerfil('documentacao', 'pequeno')
  svc.registrarAchadosDoFinal([
    { arquivo: 'docs/a.md', linha: 3, texto: '[corrige] comentário errado em a' },
    { arquivo: 'src/b.ts', linha: 9, texto: '[corrige] falta teste em b' }
  ])
  const pasta = svc.obterAtiva().pasta
  mkdirSync(join(pasta, 'provas'), { recursive: true })
  writeFileSync(join(pasta, 'provas', 'a.txt'), 'medido\n')
  const um = svc.resolverAchadosDoFinal([{ achado: '1', tipo: 'evidencia', como: 'provas/a.txt' }])
  ok(um.ok && um.resolvidos.length === 1, 'premissa: o primeiro achado foi baixado')
  const de_novo = svc.resolverAchadosDoFinal([{ achado: 'docs/a.md:3', tipo: 'evidencia', como: 'provas/a.txt' }])
  ok(de_novo.ok && de_novo.resolvidos.length === 0 && /já estava baixado/.test(de_novo.mensagem), 'apontar o já baixado (arquivo:linha) não recusa', JSON.stringify(de_novo))
  const texto = svc.resolverAchadosDoFinal([{ achado: 'comentário errado em a', tipo: 'evidencia', como: 'provas/a.txt' }])
  ok(texto.ok && /já estava baixado/.test(texto.mensagem), 'idem por trecho do texto')
  const misto = svc.resolverAchadosDoFinal([
    { achado: 'docs/a.md:3', tipo: 'evidencia', como: 'provas/a.txt' },
    { achado: '1', tipo: 'evidencia', como: 'provas/a.txt' }
  ])
  ok(misto.ok && misto.resolvidos.length === 1 && misto.resolvidos[0].arquivo === 'src/b.ts', 'misto: o já baixado passa e o aberto baixa na mesma chamada', JSON.stringify(misto))
  const lixo = svc.resolverAchadosDoFinal([{ achado: 'algo que nunca existiu aqui', tipo: 'evidencia', como: 'provas/a.txt' }])
  ok(!lixo.ok && /não aponta um achado em aberto/.test(lixo.mensagem), 'vizinho: referência que não é de achado nenhum segue recusada')
  const vazia = svc.resolverAchadosDoFinal([{ achado: 'sem sentido nenhum', tipo: 'evidencia', como: 'x' }])
  ok(!vazia.ok && /não precisa apontar nada/.test(vazia.mensagem), 'a recusa com lista vazia diz a saída (concluir sem achados_resolvidos)', vazia.mensagem)
}

console.log('\n(3) uma fase por causa: mesma_causa_que junta, mesma evidência sem declaração avisa')
{
  const svc = reprovada('b3a', ['C1', 'C2'])
  const n0 = svc.obterAtiva().fases.length
  const r = svc.classificarReprovacao([
    { id: 'C1', causa: 'codigo', evidencia: EV(10) },
    { id: 'C2', causa: 'codigo', evidencia: EV(10), mesma_causa_que: 'C1' }
  ])
  const a = svc.obterAtiva()
  ok(r.ok && a.fases.length === n0 + 1, `com mesma_causa_que: UMA fase nova (${a.fases.length - n0})`, r.mensagem)
  const f = a.fases[a.fases.length - 1]
  ok(f.atende.join() === 'C1,C2' && /C1 e C2/.test(f.nome) && f.instrucao.includes('C1') && f.instrucao.includes('C2'), 'atende C1 e C2, com as duas evidências na instrução', JSON.stringify(f))
  ok(a.qa.classificacoes.every((c) => c.fase === f.numero), 'as duas classificações apontam a mesma fase')

  const s2 = reprovada('b3b', ['C1', 'C2'])
  const sem = s2.classificarReprovacao([
    { id: 'C1', causa: 'codigo', evidencia: EV(10) },
    { id: 'C2', causa: 'codigo', evidencia: EV(10) }
  ])
  ok(!sem.ok && /mesma_causa_que/.test(sem.mensagem) && s2.obterAtiva().fases.length === n0 && s2.obterAtiva().qa.aClassificar, 'mesma evidência sem declaração: avisa antes de abrir a segunda fase, nada gravado', sem.mensagem)

  const s3 = reprovada('b3c', ['C1', 'C2'])
  const dif = s3.classificarReprovacao([
    { id: 'C1', causa: 'codigo', evidencia: EV(10) },
    { id: 'C2', causa: 'codigo', evidencia: EV(55) }
  ])
  ok(dif.ok && s3.obterAtiva().fases.length === n0 + 2, 'vizinho: evidências diferentes seguem abrindo uma fase por critério')

  const s4 = reprovada('b3d', ['C1', 'C2'])
  const mal = s4.classificarReprovacao([
    { id: 'C1', causa: 'ambiente', evidencia: 'SELECT em temp_osn: a OS 17 não tem linha — dado do ambiente' },
    { id: 'C2', causa: 'codigo', evidencia: EV(10), mesma_causa_que: 'C1' }
  ])
  ok(!mal.ok && /só junta critérios de causa "codigo"/.test(mal.mensagem), 'mesma_causa_que apontando critério que não é de código: recusa com a saída')
  const fora = reprovada('b3e', ['C1', 'C2']).classificarReprovacao([
    { id: 'C1', causa: 'codigo', evidencia: EV(10) },
    { id: 'C2', causa: 'codigo', evidencia: EV(11), mesma_causa_que: 'C3' }
  ])
  ok(!fora.ok && /não é um dos critérios desta classificação/.test(fora.mensagem), 'mesma_causa_que apontando critério fora da chamada: recusa com a saída')
}

console.log('\n(4) conferirBranchAntesDoPlano: sem efeito colateral, recusa com a saída; rede fora vira aviso')
{
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-becos-'))
  const remoto = join(raiz, 'remoto.git')
  mkdirSync(remoto)
  git(remoto, 'init', '-q', '--bare', '-b', 'homolog')
  const pasta = join(raiz, 'clone')
  mkdirSync(pasta)
  git(pasta, 'init', '-q', '-b', 'homolog')
  git(pasta, 'config', 'user.email', 't@t')
  git(pasta, 'config', 'user.name', 'T')
  writeFileSync(join(pasta, '.gitignore'), '.IA/\n')
  writeFileSync(join(pasta, 'a.txt'), 'a\n')
  git(pasta, 'add', '.')
  git(pasta, 'commit', '-q', '-m', 'i')
  git(pasta, 'remote', 'add', 'origin', remoto)
  git(pasta, 'push', '-q', 'origin', 'homolog')
  git(pasta, 'fetch', '-q', 'origin')
  const gravaAmb = (obj) => {
    mkdirSync(join(pasta, '.IA', 'environment'), { recursive: true })
    writeFileSync(join(pasta, '.IA', 'environment', 'ambientes.json'), JSON.stringify(obj))
  }
  gravaAmb({ homologacao: { host: 'x', pasta: '/x', branchBase: 'homolog' } })
  const opts = { projeto: { apelido: 'p', pasta }, integracoes: undefined }
  const antes = git(pasta, 'rev-parse', 'HEAD') + git(pasta, 'branch', '--show-current')
  const atv = (extra = {}) => ({ slug: 'minha-atividade', ambiente: 'homologacao', fases: [], ...extra })

  const bom = A.conferirBranchAntesDoPlano(opts, atv())
  ok(bom.ok && bom.avisos.length === 0, 'caso bom: ok, sem aviso', JSON.stringify(bom))
  ok(git(pasta, 'rev-parse', 'HEAD') + git(pasta, 'branch', '--show-current') === antes && !git(pasta, 'branch', '--list', 'feat/*'), 'sem efeito colateral: nenhuma branch criada, nada trocado')
  const semAmb = A.conferirBranchAntesDoPlano(opts, atv({ ambiente: 'sumiu' }))
  ok(!semAmb.ok && /não existe mais em ambientes\.json/.test(semAmb.mensagem) && /aprovar_plano de novo/.test(semAmb.mensagem), 'ambiente que sumiu: recusa com a saída', semAmb.mensagem)
  const nome = A.conferirBranchAntesDoPlano(opts, atv({ branchPedida: 'feat/com espaço' }))
  ok(!nome.ok && /inválida/.test(nome.mensagem), 'nome de branch inválido: recusa')
  gravaAmb({ homologacao: { host: 'x', pasta: '/x', branchBase: 'nao-existe' } })
  const base = A.conferirBranchAntesDoPlano(opts, atv())
  ok(!base.ok && /"nao-existe" não existe no remoto/.test(base.mensagem), 'base que não existe no remoto nem no clone: recusa com a saída', base.mensagem)
  gravaAmb({ homologacao: { host: 'x', pasta: '/x', branchBase: 'homolog' } })
  git(pasta, 'remote', 'set-url', 'origin', join(raiz, 'sumiu.git'))
  const semRede = A.conferirBranchAntesDoPlano(opts, atv())
  ok(semRede.ok && semRede.avisos.length === 1 && /remoto/.test(semRede.avisos[0]), 'remoto fora do ar com a base no clone: aviso, não bloqueio', JSON.stringify(semRede))
  const semAmbiente = A.conferirBranchAntesDoPlano(opts, atv({ ambiente: undefined }))
  ok(semAmbiente.ok && !semAmbiente.avisos.length, 'vizinho: atividade sem ambiente (a branch nasce do clone): nada a conferir')
}

console.log('\n(4b) branch que já existe no clone com commit só nele: recusada ANTES do cartão (rodada 12)')
{
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-becos4b-'))
  const clone = (nome) => {
    const remoto = join(raiz, `${nome}.git`)
    mkdirSync(remoto)
    git(remoto, 'init', '-q', '--bare', '-b', 'homolog')
    const pasta = join(raiz, nome)
    mkdirSync(pasta)
    git(pasta, 'init', '-q', '-b', 'homolog')
    git(pasta, 'config', 'user.email', 't@t')
    git(pasta, 'config', 'user.name', 'T')
    writeFileSync(join(pasta, '.gitignore'), '.IA/\n')
    writeFileSync(join(pasta, 'a.txt'), 'a\n')
    git(pasta, 'add', '.')
    git(pasta, 'commit', '-q', '-m', 'i')
    git(pasta, 'remote', 'add', 'origin', remoto)
    git(pasta, 'push', '-q', 'origin', 'homolog')
    mkdirSync(join(pasta, '.IA', 'environment'), { recursive: true })
    writeFileSync(join(pasta, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'x', pasta: '/x', branchBase: 'homolog' } }))
    return { nome, pasta, branchBase: 'homolog' }
  }
  const web = clone('Web')
  const api = clone('Api')
  git(web.pasta, 'checkout', '-q', '-b', 'feat/observacao')
  writeFileSync(join(web.pasta, 'w.txt'), 'w\n')
  git(web.pasta, 'add', '.')
  git(web.pasta, 'commit', '-q', '-m', 'só no clone')
  git(web.pasta, 'checkout', '-q', 'homolog')
  git(api.pasta, 'branch', 'feat/observacao') // existe, sem commit próprio
  const atv = (extra = {}) => ({ slug: 'a', ambiente: 'homologacao', branchPedida: 'feat/observacao', fases: [], ...extra })
  const mono = A.conferirBranchAntesDoPlano({ projeto: { apelido: 'web', pasta: web.pasta } }, atv())
  ok(!mono.ok && /já existe neste clone com 1 commit/.test(mono.mensagem) && /outro nome de branch/.test(mono.mensagem) && /campo `branch` de aprovar_plano/.test(mono.mensagem), 'projeto de uma pasta: commit só no clone recusa antes do cartão, com a saída', JSON.stringify(mono))
  const semCommit = A.conferirBranchAntesDoPlano({ projeto: { apelido: 'api', pasta: api.pasta } }, atv())
  ok(semCommit.ok, 'vizinho: branch existente sem commit próprio segue como hoje', JSON.stringify(semCommit))
  const comum = A.conferirBranchAntesDoPlano({ projeto: { apelido: 'api', pasta: api.pasta } }, atv({ branchPedida: undefined }))
  ok(comum.ok, 'vizinho: atividade comum sem branch pré-existente não muda')
  const multi = { apelido: 'rein', pasta: api.pasta, repositorios: [api, web] }
  const m = A.conferirBranchAntesDoPlano({ projeto: multi }, atv({ fases: [{ numero: 1, repositorio: 'Api' }, { numero: 2, repositorio: 'Web' }] }))
  ok(!m.ok && /^Web: a branch/.test(m.mensagem), 'multi-repo: recusa citando o repositório que tem o commit só no clone', JSON.stringify(m))
  const so = A.conferirBranchAntesDoPlano({ projeto: multi }, atv({ fases: [{ numero: 1, repositorio: 'Api' }] }))
  ok(so.ok, 'multi-repo: repositório sem o problema, fora do plano da Web, passa')
  git(api.pasta, 'worktree', 'add', '-q', join(raiz, 'outro-wt'), 'feat/observacao')
  const uso = A.conferirBranchAntesDoPlano({ projeto: { apelido: 'api', pasta: api.pasta } }, atv())
  ok(!uso.ok && /outro worktree/.test(uso.mensagem), 'branch em uso por outro worktree: recusa antes do cartão (o checkout falharia)', JSON.stringify(uso))
  // a criação depois do ok usa a MESMA recusa (texto igual): quem diverge quebra aqui
  ok(typeof A.recusaDaBranchExistenteComCommitSoNoClone === 'function' && A.recusaDaBranchExistenteComCommitSoNoClone('o projeto', web.pasta, 'feat/observacao', 'homolog', true) === (mono.mensagem), 'a conferência é a função única da criação')
}

console.log('\n(5) perguntar_ao_jean com triagem aberta: recomendar exige medir')
{
  const pastaProjeto = mkdtempSync(join(tmpdir(), 'mikoshi-becos-p-'))
  const home = mkdtempSync(join(tmpdir(), 'mikoshi-becos-h-'))
  const g = (...args) => execFileSync('git', args, { cwd: pastaProjeto, encoding: 'utf8' })
  g('init', '-q', '-b', 'master')
  g('config', 'user.email', 't@t')
  g('config', 'user.name', 'T')
  writeFileSync(join(pastaProjeto, 'README.md'), '# p\n')
  writeFileSync(join(pastaProjeto, '.gitignore'), '.IA/\n')
  mkdirSync(join(pastaProjeto, '.IA'), { recursive: true })
  g('add', '.')
  g('commit', '-q', '-m', 'i')
  const perguntas = []
  const servidor = A.criarFerramentasArquiteta({
    home,
    base: home,
    projeto: { apelido: 'becos', pasta: pastaProjeto },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    observador: async () => ({ resultado: '**Resposta:** ok', custoUsd: 0, leituras: [] }),
    perguntar: async (p) => {
      perguntas.push(p)
      return { texto: 'Dispensar', aprovado: true }
    },
    avisar: () => {}
  })
  const chamar = async (nome, args) => (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text
  await chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Atividade de teste', objetivo: 'provar a recomendação medida' })
  const pasta = join(home, 'atividades', readdirSync(join(home, 'atividades'))[0])
  const opcoes = [
    { rotulo: 'Abrir fase', porque: 'A correção cabe no escopo da SPEC.' },
    { rotulo: 'Pendência', porque: 'Pode esperar o fechamento da atividade.' }
  ]
  const base = { pergunta: 'O que fazemos com o achado da QA?', opcoes }
  const comRec = { ...base, recomendacao: 'Abrir fase' }

  const sem = await chamar('perguntar_ao_jean', comRec)
  ok(perguntas.length === 1, 'premissa: sem triagem aberta a recomendação passa como antes', sem.slice(0, 120))
  const n0 = perguntas.length
  estado.abrirTriagem(pasta, { motivo: 'a QA reprovou C2 e o critério parece errado', bloqueia: true }, new Date(Date.now() - 1000).toISOString())
  const semMedido = await chamar('perguntar_ao_jean', comRec)
  ok(perguntas.length === n0 && /sem "medido"/.test(semMedido) && /sem medição, mande as opções sem recomendada/.test(semMedido), 'triagem aberta, recomendação sem "medido": recusa com a saída', semMedido)
  const semMedicao = await chamar('perguntar_ao_jean', { ...comRec, medido: 'li o critério C2 e o roteiro da QA, não batem' })
  ok(perguntas.length === n0 && /não mediu nada depois/.test(semMedicao) && /fase, pendencia, jean, encerrar/.test(semMedicao), 'com "medido" mas sem medição depois da abertura: recusa e lista as decisões que existem', semMedicao)
  const semRecomendar = await chamar('perguntar_ao_jean', { ...base, pergunta: 'Deixo as opções sem recomendada: qual caminho para o achado da QA?' })
  ok(perguntas.length === n0 + 1 && !perguntas[n0].recomendacao, 'vizinho: as opções sem recomendada passam sempre')
  await chamar('observar_projeto', { objetivo: 'medir o estado do projeto antes de recomendar', comandos: ['git status --short'] })
  const curto = await chamar('perguntar_ao_jean', { ...comRec, pergunta: 'Pergunta nova sobre o achado da QA, qual caminho?', medido: 'medi' })
  ok(/sem "medido"/.test(curto), '"medido" com menos de 20 caracteres não vale')
  const comMedicao = await chamar('perguntar_ao_jean', { ...comRec, pergunta: 'Mais uma sobre o mesmo achado da QA, qual caminho tomar?', medido: 'git status --short: limpo; o critério C2 pede 404 e a rota devolve 200' })
  ok(perguntas.length === n0 + 2 && perguntas[n0 + 1].recomendacao === 'Abrir fase', 'medido + medição depois da abertura: a pergunta vai ao Jean com a recomendada', comMedicao.slice(0, 200))
}

console.log('\n(6) a fumaça compara com o status que o critério declara')
{
  const resposta = (status) => async () => ({ ok: true, texto: `GET x → ${status} OK` })
  const url = 'https://homolog/ctrle7/api/exemplos/chamar.sh'
  const criterios = ['C2: o arquivo exemplos/chamar.sh sai da pasta servida e GET /api/exemplos/chamar.sh devolve 404']
  const sem = await techlead.rodarFumaca([{ metodo: 'GET', url }], resposta(404))
  ok(!sem.ok, 'premissa: sem status declarado, 404 segue barrando (regra de hoje)')
  const doCriterio = await techlead.rodarFumaca([{ metodo: 'GET', url }], resposta(404), criterios)
  ok(doCriterio.ok && /esperado 404/.test(doCriterio.linhas[0]), 'critério declara 404: a fumaça passa com 404', JSON.stringify(doCriterio))
  const errado = await techlead.rodarFumaca([{ metodo: 'GET', url }], resposta(200), criterios)
  ok(!errado.ok && /a atividade espera 404/.test(errado.linhas[0]), 'critério declara 404 e veio 200: falha, dizendo o que esperava', JSON.stringify(errado))
  const doItem = await techlead.rodarFumaca([{ metodo: 'GET', url, esperar: { status: 404 } }], resposta(404))
  ok(doItem.ok, 'esperar.status do próprio item também vale')
  const outraRota = await techlead.rodarFumaca([{ metodo: 'GET', url: 'https://homolog/ctrle7/api/itens' }], resposta(404), criterios)
  ok(!outraRota.ok, 'vizinho: outra rota, que o critério não cita, segue exigindo sucesso')
  const quinhentos = await techlead.rodarFumaca([{ metodo: 'GET', url }], resposta(503), criterios)
  ok(!quinhentos.ok, 'vizinho: 5xx fora do declarado segue barrando')
  ok(techlead.statusDeclaradoParaARota('https://h/api/os/17', ['GET /api/os/17 devolve 200']) === 200, 'statusDeclaradoParaARota: 200 declarado é lido')
  ok(techlead.statusDeclaradoParaARota('https://h/', ['a página devolve 404']) === null, 'statusDeclaradoParaARota: raiz solta não casa com tudo')
}

console.log('\n(7) rodada de teste com ponto fixo recusa partir_de; atividade comum segue como hoje')
{
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-becos7-'))
  const repo = (nome) => {
    const remoto = join(raiz, `${nome}.git`)
    mkdirSync(remoto)
    git(remoto, 'init', '-q', '--bare', '-b', 'homolog')
    const pasta = join(raiz, nome)
    mkdirSync(pasta)
    git(pasta, 'init', '-q', '-b', 'homolog')
    git(pasta, 'config', 'user.email', 't@t')
    git(pasta, 'config', 'user.name', 'T')
    writeFileSync(join(pasta, 'a.txt'), 'a\n')
    git(pasta, 'add', '.')
    git(pasta, 'commit', '-q', '-m', 'i')
    git(pasta, 'remote', 'add', 'origin', remoto)
    git(pasta, 'push', '-q', 'origin', 'homolog')
    git(pasta, 'checkout', '-q', '-b', 'feat/observacao-do-cliente')
    writeFileSync(join(pasta, 'b.txt'), 'b\n')
    git(pasta, 'add', '.')
    git(pasta, 'commit', '-q', '-m', 'velha')
    git(pasta, 'push', '-q', 'origin', 'feat/observacao-do-cliente')
    git(pasta, 'checkout', '-q', 'homolog')
    return { nome, pasta, branchBase: 'homolog' }
  }
  const repositorios = [repo('Api'), repo('Web')]
  const projeto = { apelido: 'rein', pasta: repositorios[0].pasta, repositorios }
  const pedido = { 'Api': 'feat/observacao-do-cliente' }
  const comum = A.validarPartirDe({ projeto }, pedido)
  ok(comum.ok && comum.mapa.Api === 'feat/observacao-do-cliente', 'atividade comum: o mesmo partir_de é aceito como hoje', JSON.stringify(comum))
  const teste = { projeto, teste: { inicio: { Api: 'abcdef1234567', Web: '1234567abcdef' } } }
  const recusado = A.validarPartirDe(teste, pedido)
  ok(!recusado.ok && /abcdef1/.test(recusado.mensagem) && /sem partir_de/.test(recusado.mensagem) && /não continue branch existente/.test(recusado.mensagem), 'rodada de teste com inicio: recusado, com o sha curto e a saída', recusado.mensagem)
  ok(A.validarPartirDe(teste, undefined).ok, 'vizinho: rodada de teste sem partir_de abre normal')
  ok(A.validarPartirDe({ projeto, teste: {} }, pedido).ok, 'vizinho: teste sem inicio (nada fixo) não recusa')
  const hist = '# Pedido recebido\n\n> Continue em `feat/observacao-do-cliente`.\n\n## Outra seção'
  ok(A.branchesDoPedidoSemPartirDe({ projeto }, hist, undefined, undefined, {}) !== '', 'atividade comum: o aviso de branch citada continua')
  ok(A.branchesDoPedidoSemPartirDe(teste, hist, undefined, undefined, {}) === '', 'rodada de teste: não sugere continuar branch do remoto')
  ok(Object.keys(A.partirDeDaBranchPedida(teste, 'feat/observacao-do-cliente', undefined, {}).mapa).length === 0 && Object.keys(A.partirDeDaBranchPedida({ projeto }, 'feat/observacao-do-cliente', undefined, {}).mapa).length === 2, 'branch pedida que já existe: continua só em atividade comum')
}

console.log('\n(8) rodada 13, defeito 1: a suíte que corre é esperada; a suíte vermelha depois da rodada abre UMA correção a mais')
{
  const iso = (min) => new Date(Date.now() + min * 60_000).toISOString()
  const vermelha = (em, extra = {}) => ({ repositorio: 'Api', em, comando: 'php artisan test', codigo: 1, ms: 342_000, resumo: '6 failed: Resource caracterização', vermelhos: ['Tests\\Resource::chave'], falharam: 1, ...extra })
  const fase = (extra = {}) => ({ numero: 5, nome: 'Código', estado: 'ok', origem: 'review', repositorio: 'Api', arquivosTocados: ['app/Resource.php'], concluidaEmIso: iso(-30), ...extra })
  const base = (extra = {}) => ({
    agente: 'arquiteta',
    estado: 'revisao',
    fases: [fase()],
    conferenciaDaCorrecao: { fases: [5], conferido: 'ok', em: iso(-20), achadosResolvidos: 0 },
    suiteDoReview: { estado: 'nao-rodada', texto: 'não rodada', em: iso(-60) },
    suitesMedidas: [vermelha(iso(-10))],
    ...extra
  })
  const temSuite = () => true
  // a espera: não inicia nada, espera a que corre, e tem teto
  let fim
  A.guardarSuiteEmCurso('b8-a', 'Api', new Promise((r) => { fim = r }))
  const espera = A.esperarSuitesEmCursoAntesDaCorrecao('b8-a')
  const pendente = await Promise.race([espera.then(() => false), new Promise((r) => setTimeout(() => r(true), 80))])
  ok(pendente === true, 'a espera fica pendente enquanto a suíte corre')
  fim()
  const esperou = await espera
  ok(esperou && !esperou.estourou && esperou.entradas[0].repositorio === 'Api' && esperou.ms >= 60, 'termina quando a suíte termina, dizendo repositório e quanto esperou', JSON.stringify(esperou))
  ok((await A.esperarSuitesEmCursoAntesDaCorrecao('b8-a')) === null && (await A.esperarSuitesEmCursoAntesDaCorrecao('sem-suite')) === null, 'depois de terminada (ou sem suíte nenhuma) não espera nada')
  A.guardarSuiteEmCurso('b8-b', 'Api', new Promise(() => {}))
  const t0 = Date.now()
  const teto = await A.esperarSuitesEmCursoAntesDaCorrecao('b8-b', 120)
  ok(teto?.estourou === true && Date.now() - t0 < 2000, 'suíte que nunca termina: a espera para no teto e segue (não prende a ferramenta)', JSON.stringify(teto))

  // o resultado da suíte esperada
  const entradas = [{ repositorio: 'Api', comecouEm: Date.now() - 15 * 60_000 }]
  const r1 = A.resultadoDaSuiteEsperada(base(), entradas)
  ok(r1.vermelhas.length === 1 && r1.vermelhas[0].repositorio === 'Api', 'medida vermelha gravada depois do início: é vermelha da espera')
  ok(A.resultadoDaSuiteEsperada(base({ suitesMedidas: [vermelha(iso(-10), { codigo: 0 })] }), entradas).vermelhas.length === 0, 'verde: nada a mostrar')
  ok(A.resultadoDaSuiteEsperada(base({ suitesMedidas: [] }), entradas).vermelhas.length === 0 && A.resultadoDaSuiteEsperada(base({ suitesMedidas: [] }), entradas).porRepositorio[0].medida === null, 'cancelada ou sem medida: segue como hoje')
  ok(A.resultadoDaSuiteEsperada(base({ suitesMedidas: [vermelha(iso(-10), { semVeredito: true })] }), entradas).vermelhas.length === 0, 'cortada sem veredito: não é vermelha')
  ok(A.resultadoDaSuiteEsperada(base({ suitesMedidas: [vermelha(iso(-10), { aceitaPeloJean: 'ok' })] }), entradas).vermelhas.length === 0, 'aceita pelo Jean: não é mostrada')
  const em = iso(-10)
  ok(A.resultadoDaSuiteEsperada(base({ suitesMedidas: [vermelha(em)], suiteVermelhaMostradaNaCorrecao: [{ repositorio: 'Api', medidaEm: em, em: iso(-5) }] }), entradas).vermelhas.length === 0, 'já mostrada (repositório + hora): a segunda chamada passa')
  ok(A.resultadoDaSuiteEsperada(base({ suitesMedidas: [vermelha(iso(-900))] }), entradas).vermelhas.length === 0, 'medida de ANTES do início da suíte esperada não vale')

  // a exceção
  const disp = A.correcaoDaSuiteVermelhaDisponivel(base(), temSuite)
  ok(disp?.repositorio === 'Api' && disp.medidaEm.length > 10, 'rodada gasta + medida vermelha da árvore atual: a exceção da suíte está disponível, no repositório dela', JSON.stringify(disp))
  ok(A.correcaoDaSuiteVermelhaDisponivel(base({ conferenciaDaCorrecao: undefined, fases: [fase({ origem: 'triagem' })] }), temSuite) === null, 'rodada ainda disponível: não há exceção (é a rodada)')
  ok(A.correcaoDaSuiteVermelhaDisponivel(base({ correcaoDaSuiteVermelha: { em: iso(-1), fases: [6], repositorio: 'Api', medidaEm: 'x' } }), temSuite) === null, 'uma por atividade: com a marca, não abre de novo')
  ok(A.correcaoDaSuiteVermelhaDisponivel(base({ suitesMedidas: [vermelha(iso(-10), { codigo: 0 })] }), temSuite) === null, 'suíte verde: não abre')
  ok(A.correcaoDaSuiteVermelhaDisponivel(base({ suitesMedidas: [vermelha(iso(-10), { semVeredito: true })] }), temSuite) === null, 'sem veredito: não abre')
  ok(A.correcaoDaSuiteVermelhaDisponivel(base({ suitesMedidas: [vermelha(iso(-10), { aceitaPeloJean: 'ok' })] }), temSuite) === null, 'aceita pelo Jean: não abre')
  ok(A.correcaoDaSuiteVermelhaDisponivel(base(), temSuite, () => true) === null, 'vermelhos já conhecidos (o portão não os transforma em cartão): não abre')
  ok(A.correcaoDaSuiteVermelhaDisponivel(base({ suitesMedidas: [vermelha(iso(-45))] }), temSuite) === null, 'medida de antes da última fase de código: não vale para a árvore atual')
  ok(A.correcaoDaSuiteVermelhaDisponivel({ ...base(), agente: undefined, totalReviewsFinais: 2 }, temSuite) === null, 'atividade sem agentes: não abre')

  // os textos nos três estados
  const t1 = A.orientacaoDaSuiteVermelhaNoPortao(base({ conferenciaDaCorrecao: undefined, fases: [fase({ origem: 'triagem' })] }), 'Api')
  ok(/Falha nova é correção \(acrescentar_fase\)/.test(t1), 'rodada disponível: o texto de sempre ("Falha nova é correção")', t1)
  const t2 = A.orientacaoDaSuiteVermelhaNoPortao(base(), 'Api')
  ok(/UMA correção a mais/.test(t2) && /origem "review"/.test(t2) && /UMA fase no repositório `Api`/.test(t2) && /30 caracteres/.test(t2) && !/Falha nova é correção \(acrescentar_fase\)/.test(t2), 'rodada gasta, exceção disponível: diz que há UMA a mais e dá a chamada exata', t2)
  const t3 = A.orientacaoDaSuiteVermelhaNoPortao(base({ correcaoDaSuiteVermelha: { em: iso(-1), fases: [6], repositorio: 'Api', medidaEm: 'x' } }), 'Api')
  ok(/Não há mais correção nesta atividade/.test(t3) && /\[bloqueia\]/.test(t3) && /concluir sem merge/.test(t3) && /suite_vermelha_aceita/.test(t3) && !/Falha nova é correção/.test(t3), 'rodada e exceção gastas: diz que não há mais e quais são as saídas reais', t3)

  // as opções do perguntar_ao_jean
  const opcoes = [
    { rotulo: 'Devolver o merge p/ corrigir', porque: 'Você devolve o cartão do merge pedindo para atualizar as listas de chaves. Aí eu abro uma fase só para isso, e a suíte é medida de novo.' },
    { rotulo: 'Aceitar vermelho e seguir', porque: 'Faz o merge com 6 vermelhos só em teste. O comportamento da Api foi provado pela QA. A p-5 corrige as listas logo depois, e até lá a homolog fica com a suíte vermelha.' },
    { rotulo: 'Devolver ao techlead', porque: 'Você reabre a atividade com o techlead pela plataforma. Ele acrescenta a fase com origem techlead só nas listas de teste, e a suíte é medida de novo.' }
  ]
  ok(A.opcaoOferecidaCorrecaoDeCodigo(opcoes[0]) && !A.opcaoOferecidaCorrecaoDeCodigo(opcoes[1]) && A.opcaoOferecidaCorrecaoDeCodigo(opcoes[2]), 'as três opções da rodada 13: a segunda (aceitar o vermelho) NÃO é opção de correção; a primeira e a terceira são')
  ok(!A.opcaoOferecidaCorrecaoDeCodigo({ rotulo: 'Concluir sem merge', porque: 'A branch fica; a p-5 corrige depois.' }) && !A.opcaoOferecidaCorrecaoDeCodigo({ rotulo: 'Deixar como pendência', porque: 'Registro a pendência que corrige o resto.' }) && !A.opcaoOferecidaCorrecaoDeCodigo({ rotulo: 'Parar aqui', porque: 'Nada corrige agora.' }), 'concluir sem merge, deixar como pendência e parar também não são correção')
  ok(A.opcaoOferecidaCorrecaoDeCodigo({ rotulo: 'Corrigir agora', porque: 'Abro uma fase.' }) && A.opcaoOferecidaCorrecaoDeCodigo({ rotulo: 'Abrir uma fase', porque: 'Corrige o teste na mesma atividade.' }) && !A.opcaoOferecidaCorrecaoDeCodigo({ rotulo: 'Fase de medição', porque: 'Só roda a suíte, sem código; corrige nada.' }), 'vizinho: "Corrigir agora" e a fase com porquê de correção seguem recusadas; a de medição passa')
}

console.log('\n(9) rodada 13, defeito 3: rodada de teste põe o sufixo da rodada na branch pedida; atividade de verdade não muda')
{
  const teste = { referencia: 'obs', rodada: 13, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 0, regua: '/x/regua/obs/rodada-13' }
  const r = A.branchDaRodadaDeTeste({ teste }, 'feat/observacao-do-cliente')
  ok(r.branch === 'feat/observacao-do-cliente-teste-13' && /Branch da rodada de teste/.test(r.nota) && r.nota.includes('feat/observacao-do-cliente-teste-13'), 'rodada de teste: feat/x vira feat/x-teste-13 e a nota diz', JSON.stringify(r))
  ok(A.branchDaRodadaDeTeste({ teste }, 'feat/x-teste-13').branch === 'feat/x-teste-13' && A.branchDaRodadaDeTeste({ teste }, 'feat/x-teste-13').nota === '', 'idempotente: o nome que já termina no sufixo não ganha outro')
  ok(A.branchDaRodadaDeTeste({ teste }, undefined).branch === undefined, 'sem branch pedida: nada a sufixar (vale o padrão do slug, que já leva -teste-N)')
  const comum = A.branchDaRodadaDeTeste({}, 'feat/observacao-do-cliente')
  ok(comum.branch === 'feat/observacao-do-cliente' && comum.nota === '', 'atividade de verdade: o nome não muda em nada')

  // pela ferramenta: a atividade grava o nome com sufixo e o retorno diz numa linha
  const montar = (opts) => {
    const pastaProjeto = mkdtempSync(join(tmpdir(), 'mikoshi-becos9-p-'))
    const home = mkdtempSync(join(tmpdir(), 'mikoshi-becos9-h-'))
    const g = (...args) => execFileSync('git', args, { cwd: pastaProjeto, encoding: 'utf8' })
    g('init', '-q', '-b', 'master')
    g('config', 'user.email', 't@t')
    g('config', 'user.name', 'T')
    writeFileSync(join(pastaProjeto, 'README.md'), '# p\n')
    writeFileSync(join(pastaProjeto, '.gitignore'), '.IA/\n')
    mkdirSync(join(pastaProjeto, '.IA'), { recursive: true })
    g('add', '.')
    g('commit', '-q', '-m', 'i')
    const servidor = A.criarFerramentasArquiteta({ home, base: home, projeto: { apelido: 'becos9', pasta: pastaProjeto }, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, observador: async () => ({ resultado: '**Resposta:** ok', custoUsd: 0, leituras: [] }), perguntar: async () => ({ texto: 'ok', aprovado: true }), avisar: () => {}, ...opts })
    const chamar = async (nome, args) => (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text
    const ativ = () => JSON.parse(readFileSync(join(home, 'atividades', readdirSync(join(home, 'atividades'))[0], 'atividade.json'), 'utf8'))
    return { chamar, ativ }
  }
  const T = montar({ teste })
  const abertura = await T.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Observação do cliente', objetivo: 'a rodada de teste usa o nome do pedido', branch: 'feat/observacao-do-cliente' })
  ok(T.ativ().branchPedida === 'feat/observacao-do-cliente-teste-13' && abertura.includes('Branch da rodada de teste') && abertura.includes('`feat/observacao-do-cliente-teste-13`'), 'iniciar_atividade em rodada de teste: a branch pedida ganha o sufixo e o retorno diz', `${T.ativ().branchPedida}\n${abertura.slice(0, 400)}`)
  const V = montar({})
  const aberturaV = await V.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Observação do cliente', objetivo: 'a atividade de verdade usa o nome pedido', branch: 'feat/observacao-do-cliente' })
  ok(V.ativ().branchPedida === 'feat/observacao-do-cliente' && !aberturaV.includes('Branch da rodada de teste'), 'vizinho: atividade de verdade (sem teste) guarda o nome pedido, sem nota')
}

console.log(falhas ? `\nFALHOU: ${falhas} caso(s)` : '\nOK: os becos fechados.')
process.exit(falhas ? 1 : 0)
