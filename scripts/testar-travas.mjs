#!/usr/bin/env node
/**
 * TESTE SECO das duas travas novas do ciclo (itens 3 e 6 de
 * docs/PONTOS-FRACOS-ARQUITETA.md).
 *
 * Seco quer dizer: **nenhuma sessão de modelo é aberta, nenhum dólar é gasto**.
 * As duas travas são mecânicas — contam fase e contam observação — e mecanismo
 * se testa mecanicamente. O que precisa de uma atividade de verdade fica para o
 * teste no app, que é decisão do Jean.
 *
 * A técnica é a do `testar-avisos.mjs`: importar `ponte/arquiteta.bundle.mjs` e
 * chamar as ferramentas DE VERDADE, num HOME temporário. Roda contra o código
 * que vai para a VPS, não contra uma cópia que pode divergir — então **rode
 * `npm run build:ponte` antes**, senão você mede o bundle velho.
 *
 * O que ele prova, em ordem:
 *
 *  1. **A trava da evidência** (item 6). `marcar_fase` com veredito "ok" recusa
 *     enquanto a arquiteta não tiver olhado o projeto nesta tentativa, e a
 *     recusa cita o `teste` que ela mesma escreveu. "falhou" passa sem a trava,
 *     de propósito. Uma `observar_projeto` destrava.
 *  2. **A trava é POR TENTATIVA.** Depois de uma reprovação, a fase volta para
 *     `pendente`; ao ser executada de novo o contador zera e a trava rearma —
 *     a evidência da tentativa que falhou não aprova a seguinte.
 *  3. **O paralelo credita todas as fases `em-curso`.** Uma observação com duas
 *     fases abertas conta para as duas (ver o comentário de
 *     `registrarObservacao`: das saídas possíveis é a única que não trava o
 *     paralelo por acidente).
 *  4. **O checkpoint de replanejamento** (item 3). Enquanto o acrescentado não
 *     passa o aprovado, `acrescentar_fase` funciona como sempre. Quando passa, a
 *     ferramenta RECUSA pedindo `revisao` — dizendo os dois números — e com a
 *     revisão preenchida o acréscimo entra e a declaração vai para o `PLAN.md`
 *     em seção própria.
 *  5. **A branch da atividade (Fase 6 do G.8.8a, docs/G8.8-AMBIENTE-DKT.md).**
 *     Com `ambiente` declarado em `iniciar_atividade`, `aprovar_plano` cria
 *     `mikoshi/<slug>` a partir de `origin/<branchBase do ambiente>` — não da
 *     branch que estava em curso. Árvore suja RECUSA a criação, citando o que
 *     está sujo. Sem `ambiente`, nada de `git` roda: a base continua sendo a
 *     branch atual, como sempre foi.
 *  6. **A convenção de nome de branch do projeto** (ajuste pós-Fase 6: o Jean
 *     recusou o prefixo fixo `mikoshi/<slug>` — "não tem porque mudar, colocar
 *     Mikoshi"). `branch` informada em `iniciar_atividade` é usada tal e qual
 *     na criação. Ambiente com `convencaoBranch` e sem `branch` informada
 *     RECUSA já em `iniciar_atividade` (a convenção aparece na recusa) e, se
 *     driblado, RECUSA de novo em `aprovar_plano`. Ambiente sem
 *     `convencaoBranch` mantém `mikoshi/<slug>`. Nome de branch inválido
 *     (espaço, `..`, começando em `/`) é recusado na hora.
 *
 * Os testes 5 e 6 montam um repositório git de verdade (um `origin` local com
 * `master` e `develop`, e um clone que é a pasta do projeto) porque a trava
 * que eles provam É comando de `git` — não dá para provar "nasceu da branch
 * certa" sem um repositório para perguntar.
 *
 * Rode com `npm run test:travas`.
 */
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { comSpecAprovada } from './apoio-spec-aprovada.mjs'

let falhas = 0
function ok(nome, condicao, detalhe = '') {
  if (condicao) {
    console.log(`  ✓ ${nome}`)
  } else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const BUNDLE = join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
if (!existsSync(BUNDLE)) {
  console.error(`não achei ${BUNDLE} — rode \`npm run build:ponte\` antes`)
  process.exit(1)
}
const { criarFerramentasArquiteta, observadorCru } = await import(pathToFileURL(BUNDLE).href)

/**
 * Um laboratório por parte: HOME temporário, projeto com `.IA` (a trava do
 * `iniciar_atividade` só quer que a pasta exista) e o servidor de ferramentas.
 */
function laboratorio() {
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-travas-'))
  mkdirSync(join(base, '.IA'), { recursive: true })
  // A ponte do executor, de mentira: sai na hora sem dizer nada. `executar_fase`
  // é usado aqui só pelo efeito de `marcarFaseEmCurso` (ver `porEmCurso`), e sem
  // este arquivo o `node` do filho despeja um MODULE_NOT_FOUND no stderr
  // herdado — barulho que faz um teste que passou parecer um teste que quebrou.
  writeFileSync(join(base, 'ponte-trabalho.mjs'), 'process.exit(0)\n', 'utf8')
  const servidor = criarFerramentasArquiteta({
    // A lista crua, sem o observador Sonnet: estes testes medem as travas e o texto.
    observador: observadorCru,
    home: base,
    base,
    projeto: { apelido: 'teste-travas', pasta: base, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async () => ({ texto: 'pode ir', aprovado: true }),
    avisar: () => {}
  })
  const chamar = comSpecAprovada(base, async (nome, args) =>
    (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text)
  const pastaAtiva = () => join(base, 'atividades', readdirSync(join(base, 'atividades'))[0])
  const estado = () => JSON.parse(readFileSync(join(pastaAtiva(), 'atividade.json'), 'utf8'))
  const plano = () => readFileSync(join(pastaAtiva(), 'PLAN.md'), 'utf8')
  return { base, chamar, estado, plano, limpar: () => rmSync(base, { recursive: true, force: true }) }
}

/**
 * Um laboratório com git DE VERDADE: um `origin` bare com `master` e
 * `develop`, e um clone (a pasta do projeto) que parte de `master` — igual ao
 * DKT (docs/G8.8-AMBIENTE-DKT.md: produção = `master`, homologação =
 * `develop`). `.IA/environment/ambientes.json` nasce dentro do clone, do jeito
 * que `lerAmbientes` (src/main/ambientes.ts) espera.
 */
function laboratorioGit(extraAmbientes = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-travas-git-'))
  const origem = join(raiz, 'origin.git')
  const pastaProjeto = join(raiz, 'projeto')
  const git = (args) => execFileSync('git', args, { cwd: pastaProjeto, encoding: 'utf8' }).trim()

  mkdirSync(origem, { recursive: true })
  execFileSync('git', ['init', '--bare', '-b', 'master'], { cwd: origem })

  mkdirSync(pastaProjeto, { recursive: true })
  git(['init', '-b', 'master'])
  git(['config', 'user.email', 'teste@mikoshi.local'])
  git(['config', 'user.name', 'Teste'])
  writeFileSync(join(pastaProjeto, 'README.md'), '# projeto\n', 'utf8')
  // A `.IA/` é excluída do git de propósito (ver caminhosInvisiveisAoGit) — em
  // qualquer projeto de verdade ela já está no .gitignore antes de
  // ambientes.json existir. Sem isto aqui, o `.IA/environment/ambientes.json`
  // criado abaixo apareceria como sujeira NÃO relacionada ao teste.
  writeFileSync(join(pastaProjeto, '.gitignore'), '.IA/\n', 'utf8')
  git(['add', '.'])
  git(['commit', '-m', 'inicial'])
  git(['remote', 'add', 'origin', origem])
  git(['push', 'origin', 'master'])
  git(['checkout', '-b', 'develop'])
  writeFileSync(join(pastaProjeto, 'DEV.md'), 'dev\n', 'utf8')
  git(['add', '.'])
  git(['commit', '-m', 'develop'])
  git(['push', 'origin', 'develop'])
  git(['checkout', 'master'])

  mkdirSync(join(pastaProjeto, '.IA', 'environment'), { recursive: true })
  writeFileSync(
    join(pastaProjeto, '.IA', 'environment', 'ambientes.json'),
    JSON.stringify(
      {
        homologacao: {
          host: 'dkt-homolog',
          pasta: '/home/deploy/dkt',
          branchBase: 'develop',
          ...(extraAmbientes.homologacao ?? {})
        },
        producao: {
          host: 'dkt-producao',
          pasta: '/home/deploy/dkt',
          branchBase: 'master',
          ...(extraAmbientes.producao ?? {})
        }
      },
      null,
      2
    ),
    'utf8'
  )

  // `home` é a raiz do laboratório (onde nascem atividades/), e NÃO a pasta do
  // projeto — igual à VPS de verdade, onde /home/jean e o clone do DKT são
  // pastas diferentes.
  const servidor = criarFerramentasArquiteta({
    // A lista crua, sem o observador Sonnet: estes testes medem as travas e o texto.
    observador: observadorCru,
    home: raiz,
    base: raiz,
    projeto: { apelido: 'teste-travas-git', pasta: pastaProjeto },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async () => ({ texto: 'pode ir', aprovado: true }),
    avisar: () => {}
  })
  const chamar = comSpecAprovada(raiz, async (nome, args) =>
    (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text)
  return { raiz, pastaProjeto, chamar, git, limpar: () => rmSync(raiz, { recursive: true, force: true }) }
}

const fase = (nome, teste) => ({
  nome,
  instrucao: `não faz nada, é teste seco: ${nome}`,
  teste,
  depende: []
})

// O "pronto" da atividade — obrigatório em definir_fases desde 2026-09-08.
// Reaproveitado pelas partes que não estão testando ESTE campo, para não
// repetir o mesmo texto em sete lugares.
const PLANO_PRONTO = {
  escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'roda o teste seco inteiro e confere que nenhuma trava foi burlada',
  criterios_aceite: 'as duas travas do ciclo seguem valendo depois da mudança'
}

/** Abre e aprova um plano com as fases dadas — o ponto de partida das duas travas. */
async function atividadeExecutando(lab, fases) {
  await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
    titulo: 'Travas do ciclo',
    objetivo: 'provar as duas travas sem abrir sessão de modelo'
  })
  await lab.chamar('definir_fases', { fases, ...PLANO_PRONTO })
  await lab.chamar('aprovar_plano', {
    resumo: 'plano de teste seco — nenhuma fase faz nada',
    decisoes: 'nada'
  })
}

/**
 * Põe a fase em curso pelo caminho REAL (`executar_fase` → `marcarFaseEmCurso`),
 * e não por fixture no disco — é justamente o zeramento do contador que
 * interessa aqui.
 *
 * A sessão do executor não existe neste laboratório: `rodarExecutor` manda
 * `node <base>/ponte-trabalho.mjs`, que não está lá, o filho sai com código
 * diferente de zero e a ferramenta devolve o erro. Nenhum modelo é chamado — e
 * a marcação já aconteceu e está no disco, que é o que se quer.
 */
async function porEmCurso(lab, numero) {
  await lab.chamar('executar_fase', { numero, modelo: 'claude-haiku-5' })
}

async function parteEvidencia() {
  console.log('\n1) marcar_fase "ok" recusa sem evidência colhida (item 6)')
  const lab = laboratorio()
  try {
    await atividadeExecutando(lab, [
      fase('a fase julgada', 'git status --short volta vazio'),
      fase('a segunda', 'nada a testar, é teste seco')
    ])

    await porEmCurso(lab, 1)
    const f1 = lab.estado().fases[0]
    ok('executar_fase pôs a fase em curso e zerou o contador', f1.estado === 'em-curso' && f1.observacoesNaTentativa === 0, JSON.stringify(f1))

    const recusa = await lab.chamar('marcar_fase', {
      numero: 1,
      resultado: 'ok',
      evidencia: 'o executor disse que deu certo',
      achados: 'nada'
    })
    ok('o veredito "ok" foi recusado', /sem ter olhado o projeto/.test(recusa), recusa.slice(0, 200))
    ok('a recusa cita o teste que ela mesma escreveu', recusa.includes('git status --short volta vazio'), recusa)
    ok('a recusa manda usar observar_projeto', recusa.includes('observar_projeto'))
    ok('a fase continua em curso depois da recusa', lab.estado().fases[0].estado === 'em-curso')

    await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
    ok('observar_projeto creditou a fase em curso', lab.estado().fases[0].observacoesNaTentativa === 1)

    const aceito = await lab.chamar('marcar_fase', {
      numero: 1,
      resultado: 'ok',
      evidencia: 'saída crua do git status',
      achados: 'nada'
    })
    ok('com a observação colhida, o veredito passa', /fase concluída/.test(aceito), aceito.slice(0, 200))
    ok('a fase ficou ok', lab.estado().fases[0].estado === 'ok')
  } finally {
    lab.limpar()
  }
}

async function parteFalhaERetentativa() {
  console.log('\n2) "falhou" não é travado, e a trava rearma a cada tentativa (item 6)')
  const lab = laboratorio()
  try {
    await atividadeExecutando(lab, [fase('a que falha', 'a suíte passa')])

    await porEmCurso(lab, 1)
    const reprovado = await lab.chamar('marcar_fase', {
      numero: 1,
      resultado: 'falhou',
      evidencia: 'o executor disse que não conseguiu',
      achados: 'nada'
    })
    ok('reprovar sem observação é permitido', /tentativa 2/.test(reprovado), reprovado.slice(0, 200))
    ok('a fase voltou para pendente na tentativa 2', lab.estado().fases[0].estado === 'pendente' && lab.estado().fases[0].tentativa === 2)

    // A tentativa 1 tinha uma observação; se o contador não zerasse, ela
    // aprovaria a tentativa 2 — que é o buraco que o zeramento fecha.
    await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
    await lab.chamar('marcar_fase', { numero: 1, resultado: 'falhou', evidencia: 'ainda não', achados: 'nada' })
    await porEmCurso(lab, 1)
    ok('a nova tentativa nasce com o contador zerado', lab.estado().fases[0].observacoesNaTentativa === 0, JSON.stringify(lab.estado().fases[0]))
    const recusaDeNovo = await lab.chamar('marcar_fase', {
      numero: 1,
      resultado: 'ok',
      evidencia: 'a evidência da tentativa passada',
      achados: 'nada'
    })
    ok('a trava rearmou na tentativa nova', /sem ter olhado o projeto/.test(recusaDeNovo), recusaDeNovo.slice(0, 200))
  } finally {
    lab.limpar()
  }
}

async function parteParalelo() {
  console.log('\n3) Com duas fases em curso, uma observação credita as duas (item 6)')
  const lab = laboratorio()
  try {
    await atividadeExecutando(lab, [
      fase('paralela A', 'o arquivo A existe'),
      fase('paralela B', 'o arquivo B existe')
    ])
    await porEmCurso(lab, 1)
    await porEmCurso(lab, 2)
    const antes = lab.estado().fases
    ok('as duas estão em curso', antes.every((f) => f.estado === 'em-curso'))

    await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git diff --stat'] })
    const depois = lab.estado().fases
    ok('as duas foram creditadas', depois.every((f) => f.observacoesNaTentativa === 1), JSON.stringify(depois.map((f) => f.observacoesNaTentativa)))

    for (const n of [1, 2]) {
      const r = await lab.chamar('marcar_fase', {
        numero: n,
        resultado: 'ok',
        evidencia: 'saída crua do git diff --stat',
        achados: 'nada'
      })
      ok(`a fase ${n} pôde ser julgada`, /fase concluída/.test(r), r.slice(0, 160))
    }
  } finally {
    lab.limpar()
  }
}

async function parteCheckpoint() {
  console.log('\n4) acrescentar_fase pede a revisão quando o acrescentado passa o aprovado (item 3)')
  const lab = laboratorio()
  try {
    // Duas fases aprovadas: a terceira fase acrescentada é a que cruza a linha.
    await atividadeExecutando(lab, [fase('aprovada 1', 'nada'), fase('aprovada 2', 'nada')])

    const nova = (n) => ({
      fases: [fase(`acrescentada ${n}`, 'nada a testar, é teste seco')],
      motivo: `o teste da fase anterior revelou trabalho do mesmo objetivo (${n})`
    })

    const um = await lab.chamar('acrescentar_fase', nova(1))
    ok('1 acrescentada contra 2 aprovadas passa', /acrescentada\(s\) ao plano/.test(um), um.slice(0, 200))
    const dois = await lab.chamar('acrescentar_fase', nova(2))
    ok('2 acrescentadas contra 2 aprovadas ainda passa (não "passou" o aprovado)', /acrescentada\(s\) ao plano/.test(dois), dois.slice(0, 200))

    const barrado = await lab.chamar('acrescentar_fase', nova(3))
    ok('a que faria 3 contra 2 é recusada', /checkpoint de replanejamento/.test(barrado), barrado.slice(0, 250))
    ok('a recusa diz os dois números', barrado.includes('2 fase(s)') && barrado.includes('3 acrescentada(s)'), barrado)
    ok('a recusa oferece as duas declarações possíveis', /ainda se sustenta/i.test(barrado) && /mudou o alvo/i.test(barrado))
    ok('nada foi acrescentado na recusa', lab.estado().fases.length === 4, String(lab.estado().fases.length))

    const passou = await lab.chamar('acrescentar_fase', {
      ...nova(3),
      revisao:
        'o objetivo da SPEC ainda se sustenta: as três fases novas são o mesmo alvo, o plano só subestimou o caminho.'
    })
    ok('com a revisão preenchida, o acréscimo entra', /acrescentada\(s\) ao plano/.test(passou), passou.slice(0, 200))
    ok('a fase entrou de fato', lab.estado().fases.length === 5)
    ok('o retorno confirma que a revisão foi gravada', /revisão do plano foi gravada/.test(passou), passou)

    const md = lab.plano()
    ok('o PLAN.md ganhou a seção do checkpoint', md.includes('### Checkpoint de replanejamento'), md.slice(-600))
    ok('a seção traz os dois números', /2 aprovadas, 3 acrescentadas/.test(md), md.slice(-600))
    ok('a seção traz o texto declarado por ela', md.includes('o plano só subestimou o caminho'), md.slice(-600))
  } finally {
    lab.limpar()
  }
}

async function parteAmbienteCriaBranch() {
  console.log('\n5) aprovar_plano com ambiente "producao" cria a branch a partir de origin/master (Fase 6 do G.8.8a)')
  const lab = laboratorioGit()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Corrigir X visto em produção',
      objetivo: 'consertar o que quebrou em produção',
      ambiente: 'producao'
    })
    await lab.chamar('definir_fases', { fases: [fase('a única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })
    const aprovado = await lab.chamar('aprovar_plano', { resumo: 'plano de teste seco — nenhuma fase faz nada', decisoes: 'nada' })
    ok('a resposta confirma a branch criada', /Branch da atividade criada/.test(aprovado), aprovado.slice(0, 400))

    const branchAtual = lab.git(['rev-parse', '--abbrev-ref', 'HEAD'])
    ok('a branch atual segue o padrão mikoshi/<slug>', /^mikoshi\//.test(branchAtual), branchAtual)

    const baseMaster = lab.git(['rev-parse', 'origin/master'])
    const head = lab.git(['rev-parse', 'HEAD'])
    ok('a branch nasceu do commit de origin/master (produção)', head === baseMaster, `HEAD=${head} origin/master=${baseMaster}`)

    const baseDevelop = lab.git(['rev-parse', 'origin/develop'])
    ok('e não do de origin/develop (homologação)', head !== baseDevelop, `HEAD=${head} origin/develop=${baseDevelop}`)
  } finally {
    lab.limpar()
  }
}

async function parteArvoreSujaRecusa() {
  console.log('\n6) árvore suja recusa a criação da branch, citando o que está sujo (Fase 6 do G.8.8a)')
  const lab = laboratorioGit()
  try {
    writeFileSync(join(lab.pastaProjeto, 'sujeira.txt'), 'não commitado\n', 'utf8')
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Corrigir Y visto em homologação',
      objetivo: 'consertar o que quebrou em homologação',
      ambiente: 'homologacao'
    })
    await lab.chamar('definir_fases', { fases: [fase('a única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })
    const recusa = await lab.chamar('aprovar_plano', { resumo: 'plano de teste seco — nenhuma fase faz nada', decisoes: 'nada' })
    ok('a recusa cita a árvore suja', /árvore do projeto tem mudança não commitada/.test(recusa), recusa.slice(0, 300))
    ok('a recusa mostra O QUE está sujo, não só que está', recusa.includes('sujeira.txt'), recusa)

    const branchAtual = lab.git(['rev-parse', '--abbrev-ref', 'HEAD'])
    ok('nenhuma branch foi criada — continua em master', branchAtual === 'master', branchAtual)
  } finally {
    lab.limpar()
  }
}

async function parteSemAmbienteNaoMexeEmBranch() {
  console.log('\n7) sem ambiente, aprovar_plano não mexe em branch nenhuma (comportamento de sempre, deliberado)')
  const lab = laboratorioGit()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Tarefa comum, sem DKT nenhum',
      objetivo: 'trabalho qualquer, sem ligação com ambiente'
    })
    await lab.chamar('definir_fases', { fases: [fase('a única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })
    const aprovado = await lab.chamar('aprovar_plano', { resumo: 'plano de teste seco — nenhuma fase faz nada', decisoes: 'nada' })
    ok('aprovou sem mencionar branch nenhuma', !/Branch da atividade criada/.test(aprovado), aprovado.slice(0, 300))

    const branchAtual = lab.git(['rev-parse', '--abbrev-ref', 'HEAD'])
    ok('a branch continua sendo a que já estava (master)', branchAtual === 'master', branchAtual)
  } finally {
    lab.limpar()
  }
}

async function parteAmbienteInvalidoRecusaNaAbertura() {
  console.log('\n8) iniciar_atividade recusa ambiente que não existe em ambientes.json')
  const lab = laboratorioGit()
  try {
    const recusa = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Atividade com ambiente errado',
      objetivo: 'testar a validação do nome do ambiente',
      ambiente: 'inexistente'
    })
    ok(
      'recusa e lista os ambientes válidos deste projeto',
      /não existe/.test(recusa) && /homologacao/.test(recusa) && /producao/.test(recusa),
      recusa
    )
  } finally {
    lab.limpar()
  }
}

async function parteBranchInformadaEUsadaTalQual() {
  console.log('\n9) branch informada em iniciar_atividade é usada tal e qual na criação (ajuste pós-Fase 6)')
  const lab = laboratorioGit()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Editar cliente',
      objetivo: 'corrigir a edição de cliente',
      ambiente: 'producao',
      branch: 'fix/edicao-cliente'
    })
    await lab.chamar('definir_fases', { fases: [fase('a única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })
    const aprovado = await lab.chamar('aprovar_plano', { resumo: 'plano de teste seco — nenhuma fase faz nada', decisoes: 'nada' })
    ok('a resposta confirma a branch pedida', aprovado.includes('fix/edicao-cliente'), aprovado.slice(0, 400))

    const branchAtual = lab.git(['rev-parse', '--abbrev-ref', 'HEAD'])
    ok('a branch atual é exatamente a informada, sem prefixo mikoshi/', branchAtual === 'fix/edicao-cliente', branchAtual)
  } finally {
    lab.limpar()
  }
}

async function parteConvencaoSemBranchRecusaNaAbertura() {
  console.log('\n10) ambiente com convencaoBranch e sem "branch" recusa já em iniciar_atividade')
  const lab = laboratorioGit({
    producao: { convencaoBranch: 'feat/<slug> para funcionalidade, fix/<slug> para correção, slug em kebab-case' }
  })
  try {
    const recusa = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Corrigir X visto em produção',
      objetivo: 'consertar o que quebrou em produção',
      ambiente: 'producao'
    })
    ok('a recusa cita a convenção do projeto', recusa.includes('feat/<slug> para funcionalidade'), recusa)

    const branchAtual = lab.git(['rev-parse', '--abbrev-ref', 'HEAD'])
    ok('nenhuma atividade chegou a existir, nem branch nenhuma', branchAtual === 'master', branchAtual)
  } finally {
    lab.limpar()
  }
}

async function parteConvencaoSemBranchRecusaNaAprovacaoTambem() {
  console.log(
    '\n11) mesmo tendo aberto SEM convenção declarada, se ela aparecer em ambientes.json antes do gate, aprovar_plano recusa de novo (defesa em profundidade, não só a trava de iniciar_atividade)'
  )
  const lab = laboratorioGit()
  try {
    // Abre normalmente — a convenção ainda não existe em ambientes.json neste
    // instante, então iniciar_atividade não tinha como recusar.
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Corrigir X visto em produção',
      objetivo: 'consertar o que quebrou em produção',
      ambiente: 'producao'
    })
    await lab.chamar('definir_fases', { fases: [fase('a única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })

    // Alguém (o Jean) escreveu a convenção no ambientes.json do projeto
    // DEPOIS da abertura, ainda antes do gate — cenário real: atividade aberta
    // antes de o projeto ganhar `convencaoBranch`. `criarBranchDaAtividade` lê
    // o arquivo de novo neste momento, então precisa recusar por si, sem
    // depender da trava de iniciar_atividade.
    const caminhoAmbientes = join(lab.pastaProjeto, '.IA', 'environment', 'ambientes.json')
    const ambientes = JSON.parse(readFileSync(caminhoAmbientes, 'utf8'))
    ambientes.producao.convencaoBranch = 'feat/<slug> para funcionalidade, fix/<slug> para correção'
    writeFileSync(caminhoAmbientes, JSON.stringify(ambientes, null, 2), 'utf8')

    const recusa = await lab.chamar('aprovar_plano', { resumo: 'plano de teste seco — nenhuma fase faz nada', decisoes: 'nada' })
    ok('aprovar_plano recusa citando a convenção', recusa.includes('feat/<slug> para funcionalidade'), recusa.slice(0, 400))

    const branchAtual = lab.git(['rev-parse', '--abbrev-ref', 'HEAD'])
    ok('nenhuma branch foi criada — continua em master', branchAtual === 'master', branchAtual)
  } finally {
    lab.limpar()
  }
}

async function parteSemConvencaoMantemMikoshi() {
  console.log('\n12) ambiente sem convencaoBranch mantém mikoshi/<slug> mesmo com o campo novo existindo no schema')
  const lab = laboratorioGit()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Corrigir Z visto em homologação',
      objetivo: 'consertar o que quebrou em homologação',
      ambiente: 'homologacao'
    })
    await lab.chamar('definir_fases', { fases: [fase('a única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })
    const aprovado = await lab.chamar('aprovar_plano', { resumo: 'plano de teste seco — nenhuma fase faz nada', decisoes: 'nada' })
    ok('a resposta confirma a branch criada', /Branch da atividade criada/.test(aprovado), aprovado.slice(0, 400))

    const branchAtual = lab.git(['rev-parse', '--abbrev-ref', 'HEAD'])
    ok('a branch segue mikoshi/<slug>, como antes', /^mikoshi\//.test(branchAtual), branchAtual)
  } finally {
    lab.limpar()
  }
}

async function parteNomeDeBranchInvalidoRecusado() {
  console.log('\n13) nome de branch inválido é recusado (entrada que vai direto num git checkout -B)')
  const lab = laboratorioGit()
  try {
    const comEspaco = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Nome ruim 1',
      objetivo: 'testar validação de nome de branch',
      branch: 'feat/tem espaco'
    })
    ok('recusa nome com espaço', comEspaco.includes('inválida'), comEspaco)

    const comPontoPonto = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Nome ruim 2',
      objetivo: 'testar validação de nome de branch',
      branch: 'feat/..oculto'
    })
    ok('recusa nome com ".."', comPontoPonto.includes('inválida'), comPontoPonto)

    const comecaComBarra = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Nome ruim 3',
      objetivo: 'testar validação de nome de branch',
      branch: '/feat/x'
    })
    ok('recusa nome começando com "/"', comecaComBarra.includes('inválida'), comecaComBarra)

    ok('nenhuma das três abriu atividade', lab.git(['rev-parse', '--abbrev-ref', 'HEAD']) === 'master')
  } finally {
    lab.limpar()
  }
}

/**
 * G.25 §15 item 5 (rodada 4i, item b) — `marcar_fase` com `ja_existia:
 * true` numa fase que NUNCA começou (pendente): antes desta rodada isso era
 * recusado ("a fase N não está em curso"), e a reexecução do §15 obrigou a
 * Arquiteta a gastar um executor por fase só para ganhar o direito de dizer
 * que não precisava. A MESMA trava de evidência do item 6 continua valendo
 * — só que sem tentativa `em-curso` para creditar, o crédito é
 * `Atividade.observacoesForaDeFase` (`registrarObservacao` na atividade
 * inteira, não na fase).
 */
async function parteJaExistiaSemExecutor() {
  console.log('\n14) ja_existia sem executor: fase pendente aceita com evidência, fase já ok recusa, "falhou" continua recusado (item 5/rodada 4i item b)')
  const lab = laboratorio()
  try {
    await atividadeExecutando(lab, [
      fase('a que já existia', 'git log mostra o commit com o trabalho'),
      fase('a segunda', 'nada a testar, é teste seco')
    ])
    // Nenhuma das duas passou por executar_fase — as duas seguem "pendente".
    ok('as duas fases nascem pendentes (nenhuma em curso)', lab.estado().fases.every((f) => f.estado === 'pendente'))

    const semObservacao = await lab.chamar('marcar_fase', {
      numero: 1,
      resultado: 'ok',
      evidencia: 'confio no que o executor disse antes',
      achados: 'nada',
      ja_existia: true
    })
    ok(
      'ja_existia sem NENHUM observar_projeto antes continua recusado',
      /sem ter observado o projeto/.test(semObservacao),
      semObservacao.slice(0, 200)
    )
    ok('a fase 1 continua pendente depois da recusa', lab.estado().fases[0].estado === 'pendente')

    await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git log --oneline -5'] })
    const aceito = await lab.chamar('marcar_fase', {
      numero: 1,
      resultado: 'ok',
      evidencia: 'git log mostra o commit 7fdd961 com as seis fases prontas',
      achados: 'nada',
      ja_existia: true
    })
    ok('com observar_projeto colhido ANTES (fora de fase em curso), ja_existia sem executar_fase passa', /fase concluída|siga/.test(aceito), aceito.slice(0, 200))
    const f1 = lab.estado().fases[0]
    ok('a fase 1 foi para "ok"', f1.estado === 'ok')
    ok('a origem ficou "ja-existia"', f1.origem === 'ja-existia', JSON.stringify(f1.origem))
    ok('não ganhou sessionId de executor (não passou por executar_fase)', f1.sessionId === undefined, JSON.stringify(f1.sessionId))
    ok('não ganhou modelo (não passou por executar_fase)', f1.modelo === undefined, JSON.stringify(f1.modelo))

    const recusaJaOk = await lab.chamar('marcar_fase', {
      numero: 1,
      resultado: 'ok',
      evidencia: 'confirmando de novo, por engano',
      achados: 'nada',
      ja_existia: true
    })
    ok('ja_existia numa fase que JÁ está ok é recusado', /não se aplica/.test(recusaJaOk), recusaJaOk.slice(0, 200))

    const confirmaSemJaExistia = await lab.chamar('marcar_fase', {
      numero: 1,
      resultado: 'ok',
      evidencia: 'confirmando de novo',
      achados: 'nada'
    })
    ok('confirmar a MESMA fase ok SEM ja_existia continua funcionando (comportamento de sempre)', /já está ok/.test(confirmaSemJaExistia), confirmaSemJaExistia.slice(0, 200))

    const falhouPendente = await lab.chamar('marcar_fase', {
      numero: 2,
      resultado: 'falhou',
      evidencia: 'não sei se já existia',
      achados: 'nada',
      ja_existia: true
    })
    ok('"falhou" numa fase pendente continua recusado mesmo com ja_existia:true', /não está em curso/.test(falhouPendente), falhouPendente.slice(0, 200))
    ok('a fase 2 continua pendente', lab.estado().fases[1].estado === 'pendente')
  } finally {
    lab.limpar()
  }
}

/**
 * O "pronto" da atividade (defeito medido em 2026-09-08, docs/G8.8-LEVANTAMENTO.md):
 * `definir_fases` exige `teste_final` e `criterios_aceite`, recusa vazio e
 * marcador de indefinição, e o `PLAN.md` gravado carrega os dois textos — sem
 * a string `_a definir_` sobrando de brinde.
 */
async function parteTesteFinalObrigatorio() {
  console.log('\n7) definir_fases exige teste_final e criterios_aceite, e recusa marcador de indefinição')
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
      titulo: 'Pronto da atividade',
      objetivo: 'provar que o plano não nasce mais com _a definir_'
    })

    const semNada = await lab.chamar('definir_fases', {
      fases: [fase('a única', 'nada a testar, é teste seco')],
      escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: '',
      criterios_aceite: ''
    })
    ok('vazio é recusado, dizendo por quê', /teste final.*não pode ficar|corte do trabalho não acabou/i.test(semNada), semNada.slice(0, 300))

    const comMarcador = await lab.chamar('definir_fases', {
      fases: [fase('a única', 'nada a testar, é teste seco')],
      escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: '_a definir_',
      criterios_aceite: 'critério de verdade, escrito por extenso, sem marcador'
    })
    ok(
      'o marcador "_a definir_" é recusado mesmo passando de 10 caracteres',
      /fingindo de preenchido|corte do trabalho não acabou/i.test(comMarcador),
      comMarcador.slice(0, 300)
    )

    const soCriterios = await lab.chamar('definir_fases', {
      fases: [fase('a única', 'nada a testar, é teste seco')],
      escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'roda o comando X e confere a saída Y',
      criterios_aceite: 'a combinar'
    })
    ok(
      '"a combinar" em criterios_aceite também é recusado, com o motivo',
      /fingindo de preenchido|corte do trabalho não acabou/i.test(soCriterios),
      soCriterios.slice(0, 300)
    )

    const testeFinal = 'roda `npm test` de ponta a ponta e confere que os dois cenários passam'
    const criterios = 'o Jean consegue repetir o fluxo descrito na SPEC sem erro'
    const passou = await lab.chamar('definir_fases', {
      fases: [fase('a única', 'nada a testar, é teste seco')],
      escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: testeFinal,
      criterios_aceite: criterios
    })
    ok('com os dois preenchidos de verdade, o plano é gravado', /plano.*gravado/.test(passou), passou.slice(0, 200))

    const md = lab.plano()
    ok('o PLAN.md contém o teste final escrito', md.includes(testeFinal), md)
    ok('o PLAN.md contém os critérios de aceite escritos', md.includes(criterios), md)
    ok('o PLAN.md NÃO contém mais "_a definir_"', !md.includes('_a definir_'), md)
  } finally {
    lab.limpar()
  }
}

/**
 * O plano aprovado não muda de texto por baixo (defeito medido em
 * 2026-09-08): quando `executar_fase` manda uma `instrucao` diferente da que
 * está no plano, `marcarFaseEmCurso` apenda o registro da troca no `PLAN.md`.
 * Instrução igual — o caso comum — não escreve nada a mais.
 */
async function parteInstrucaoTrocadaNoDisparo() {
  console.log('\n8) instrução trocada no disparo fica registrada no PLAN.md — igual não escreve nada')
  const lab = laboratorio()
  try {
    await atividadeExecutando(lab, [fase('a única', 'nada a testar, é teste seco')])

    const antes = lab.plano().length
    await lab.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
    const depoisIgual = lab.plano().length
    ok('instrução IGUAL à do plano não muda o tamanho do PLAN.md (o disparo normal vai para o histórico, não para o plano)', depoisIgual === antes, `antes=${antes} depois=${depoisIgual}`)
    const mdIgual = lab.plano()
    ok('sem "instrução trocada" quando a instrução não mudou', !mdIgual.includes('instrução trocada no disparo'), mdIgual.slice(-400))

    // Reabre a fase para poder disparar de novo com instrução diferente —
    // marcar_fase "falhou" devolve para pendente sem exigir evidência (trava 1).
    await lab.chamar('marcar_fase', {
      numero: 1,
      resultado: 'falhou',
      evidencia: 'saída crua qualquer, é teste seco',
      achados: 'nada'
    })
    const tamanhoAntesDaTroca = lab.plano().length
    await lab.chamar('executar_fase', {
      numero: 1,
      instrucao: 'instrução AJUSTADA no disparo, diferente da que está no plano — 1440 minutos, não 360',
      modelo: 'claude-haiku-5'
    })
    const md = lab.plano()
    ok('instrução DIFERENTE apenda o registro da troca', md.includes('instrução trocada no disparo'), md.slice(-600))
    ok('o registro traz o texto que rodou de fato', md.includes('1440 minutos, não 360'), md.slice(-600))
    ok('o PLAN.md cresceu com a troca', md.length > tamanhoAntesDaTroca)
  } finally {
    lab.limpar()
  }
}

/**
 * G.25 §10 item 3 (rodada 4d, 2026-09-14): `observar_projeto` recusava
 * `sed -n '1,15p;55,66p' README.md` e `grep -n "u0300\|\u03" src/tarefas.js`
 * como "encadeamento" — o `;` e o `\|` estavam DENTRO de aspas, mas
 * `risco.ts` parte o comando em cima deles sem saber disso. O conserto
 * (`neutralizarConteudoEntreAspas` em `arquiteta.ts`) neutraliza o que está
 * entre aspas SÓ para a classificação; testado aqui pelo handler de verdade
 * (não uma cópia da regex), por isso mora neste arquivo — que já chama
 * `observar_projeto` pelo bundle real — e não em testar-risco.mjs, que só
 * teria acesso à função pura de `risco.ts`, sem o pré-processamento (que é
 * de propósito em `arquiteta.ts`, não em `risco.ts` — ver o comentário lá).
 * Não afirma que o comando RODOU (este Windows não tem `/bin/sh` de
 * verdade para o `execFile` de `observar_projeto` chamar) — só que ele
 * passou pelo classificador sem cair no "Recusado:", que é o que o defeito
 * quebrava.
 */
async function parteAspasEmObservarProjeto() {
  console.log('\n9) aspas em observar_projeto — `;` e `\\|` DENTRO delas não é encadeamento')
  const lab = laboratorio()
  try {
    const semiColonEntreAspas = await lab.chamar('observar_projeto', {
      objetivo: 'evidência do teste', comandos: [`sed -n '1,15p;55,66p' README.md`]
    })
    ok(
      "`;` dentro de aspas simples não recusa (sed -n '1,15p;55,66p')",
      !semiColonEntreAspas.startsWith('Recusado'),
      semiColonEntreAspas
    )

    const pipeEntreAspas = await lab.chamar('observar_projeto', {
      objetivo: 'evidência do teste', comandos: ['grep -n "u0300\\|\\u03" src/tarefas.js']
    })
    ok(
      '`\\|` dentro de aspas duplas não recusa (grep -n "u0300\\|\\u03" ...)',
      !pipeEntreAspas.startsWith('Recusado'),
      pipeEntreAspas
    )

    // Controle: o MESMO operador FORA de aspas continua sendo encadeamento
    // de verdade — a neutralização não pode apagar o `;` que é real.
    const semiColonDeVerdade = await lab.chamar('observar_projeto', {
      objetivo: 'evidência do teste', comandos: ['git status --short; rm -rf /']
    })
    ok(
      '`;` FORA de aspas continua recusando (controle)',
      semiColonDeVerdade.startsWith('Recusado'),
      semiColonDeVerdade
    )
  } finally {
    lab.limpar()
  }
}

console.log('Teste seco das travas do ciclo (nenhuma sessão de modelo é aberta)')
await parteEvidencia()
await parteFalhaERetentativa()
await parteParalelo()
await parteCheckpoint()
await parteAmbienteCriaBranch()
await parteArvoreSujaRecusa()
await parteSemAmbienteNaoMexeEmBranch()
await parteAmbienteInvalidoRecusaNaAbertura()
await parteBranchInformadaEUsadaTalQual()
await parteConvencaoSemBranchRecusaNaAbertura()
await parteConvencaoSemBranchRecusaNaAprovacaoTambem()
await parteSemConvencaoMantemMikoshi()
await parteNomeDeBranchInvalidoRecusado()
await parteJaExistiaSemExecutor()
await parteTesteFinalObrigatorio()
await parteInstrucaoTrocadaNoDisparo()
await parteAspasEmObservarProjeto()
console.log(`\n${falhas ? `✗ ${falhas} falha(s)` : '✓ tudo passou'}`)
process.exit(falhas ? 1 : 0)
