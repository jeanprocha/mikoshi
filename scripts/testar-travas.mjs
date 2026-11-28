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
import { buildSync } from 'esbuild'
import { comSpecAprovada } from './apoio-spec-aprovada.mjs'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

let falhas = 0
function ok(nome, condicao, detalhe = '') {
  if (condicao) {
    console.log(`  ✓ ${nome}`)
  } else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const BUNDLE = process.env.ARQUITETA_BUNDLE ?? join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
if (!existsSync(BUNDLE)) {
  console.error(`não achei ${BUNDLE} — rode \`npm run build:ponte\` antes`)
  process.exit(1)
}
const { criarFerramentasArquiteta, observadorCru } = await import(pathToFileURL(BUNDLE).href)

/**
 * Um laboratório por parte: HOME temporário, projeto com `.IA` (a trava do
 * `iniciar_atividade` só quer que a pasta exista) e o servidor de ferramentas.
 */
function laboratorio({ perguntar } = {}) {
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
    perguntar: perguntar ?? (async () => ({ texto: 'pode ir', aprovado: true })),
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
async function atividadeExecutando(lab, fases, porte = 'medio') {
  await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte,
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
  console.log('\n4) o plano estourado PARA E PERGUNTA ao Jean (decisão de 2026-10-25; antes a Arquiteta se autoaprovava)')
  // O Jean de mentira: cada pergunta chega aqui e a resposta sai da fila do teste.
  const perguntas = []
  const respostas = []
  const lab = laboratorio({
    perguntar: async (p) => {
      // Os gates (SPEC e plano) passam direto; só a pergunta de verdade vai para a fila de respostas.
      if (p.tipo !== 'pergunta') return { texto: 'pode ir', aprovado: true }
      perguntas.push(p)
      return { texto: respostas.shift() ?? 'Continuar', aprovado: false }
    }
  })
  const fraseJean = 'O plano passou do que o Jean aprovou e preciso da decisão dele.'
  const perguntarCheckpoint = (textoDigitado) =>
    lab.chamar('perguntar_ao_jean', { pergunta: textoDigitado, fraseParaOJean: fraseJean })
  try {
    // Duas fases aprovadas: a terceira fase acrescentada é a que cruza a linha.
    await atividadeExecutando(lab, [fase('aprovada 1', 'nada'), fase('aprovada 2', 'nada')])

    const nova = (n, extra = {}) => ({
      fases: [{ ...fase(`acrescentada ${n}`, 'nada a testar, é teste seco'), ...extra }],
      motivo: `o teste da fase anterior revelou trabalho do mesmo objetivo (${n})`
    })

    const um = await lab.chamar('acrescentar_fase', nova(1))
    ok('1 acrescentada contra 2 aprovadas passa', /acrescentada\(s\) ao plano/.test(um), um.slice(0, 200))
    ok('a resposta diz quantas ainda cabem sem perguntar ao Jean (1)', um.includes('ainda cabem 1 fase(s) sem perguntar ao Jean') && /a ferramenta pede o ok/.test(um) && /não pergunte você antes/.test(um), um)
    const dois = await lab.chamar('acrescentar_fase', nova(2))
    ok('2 acrescentadas contra 2 aprovadas ainda passa (não "passou" o aprovado)', /acrescentada\(s\) ao plano/.test(dois), dois.slice(0, 200))
    ok('no limite a resposta diz que não cabe mais nenhuma (0)', dois.includes('ainda cabem 0 fase(s) sem perguntar ao Jean'), dois)

    // Documentação e só-comentário não contam: existem DEPOIS do review final e não podem ser barradas.
    const doc = await lab.chamar('acrescentar_fase', nova('doc', { documentacao: true, repositorio: undefined }))
    ok('fase de documentação passa mesmo no limite, sem perguntar', /acrescentada\(s\) ao plano/.test(doc) && perguntas.length === 0, doc.slice(0, 200))
    ok('e ela não conta: o limite continua sendo o das aprovadas', (lab.estado().checkpointFases?.limite ?? 2) === 2)

    // 1) A PRIMEIRA vez que passa: nada é acrescentado e a instrução é a pergunta fixa.
    const barrado = await lab.chamar('acrescentar_fase', nova(3))
    ok('a que faria 3 contra 2 NÃO é acrescentada', /checkpoint de replanejamento/.test(barrado) && /NADA foi acrescentado/.test(barrado), barrado.slice(0, 250))
    ok('a recusa manda fazer UMA perguntar_ao_jean com o texto fixo e os números', barrado.includes('O plano aprovado tinha 2 fases; já foram acrescentadas 2. Continuar com esta fase, parar aqui (registrar o resto para depois) ou replanejar?'), barrado)
    ok('ela não oferece mais o campo "revisao" para a Arquiteta se autoaprovar', !/revisao/.test(barrado))
    ok('nada foi acrescentado na recusa', lab.estado().fases.length === 5, String(lab.estado().fases.length))
    ok('a pergunta pendente ficou no atividade.json', lab.estado().checkpointFases?.pendente?.aprovadas === 2 && lab.estado().checkpointFases.pendente.acrescentadas === 2, JSON.stringify(lab.estado().checkpointFases))

    // Sem a resposta do Jean o acréscimo continua barrado (repetir a chamada não destrava).
    const denovo = await lab.chamar('acrescentar_fase', nova(3))
    ok('repetir acrescentar_fase sem a resposta do Jean continua barrado', /NADA foi acrescentado/.test(denovo) && lab.estado().fases.length === 5)

    // 2) A pergunta sai como o CÓDIGO monta, mesmo que a Arquiteta a digite torta, e com as três opções.
    respostas.push('Continuar — Acrescenta esta fase e libera mais algumas, do tamanho do plano que você aprovou, antes de eu perguntar de novo.')
    const resp1 = await perguntarCheckpoint('O plano aprovado tinha dois itens e a gente passou, posso seguir?')
    ok('o Jean recebe a pergunta fixa, com os números do plano', perguntas.length === 1 && perguntas[0].texto === 'O plano aprovado tinha 2 fases; já foram acrescentadas 2. Continuar com esta fase, parar aqui (registrar o resto para depois) ou replanejar?', perguntas[0]?.texto)
    ok('com as opções Continuar / Parar aqui / Replanejar', JSON.stringify(perguntas[0].opcoes?.map((o) => o.rotulo)) === JSON.stringify(['Continuar', 'Parar aqui', 'Replanejar']), JSON.stringify(perguntas[0].opcoes))
    ok('(sem número na resposta, a regra de sempre: nada de "como ele pediu" no PLAN.md)', !/como ele pediu/.test(lab.plano()), lab.plano().slice(-400))
    ok('o limite novo é o atual + o tamanho do plano aprovado (2 + 2), gravado no atividade.json', lab.estado().checkpointFases?.limite === 4 && !lab.estado().checkpointFases.pendente, JSON.stringify(lab.estado().checkpointFases))
    ok('a Arquiteta é avisada do limite novo', /limite de fases acrescentadas subiu para 4/.test(resp1), resp1)

    // 3) Depois do "Continuar" o acrescentar_fase volta a aceitar.
    const passou = await lab.chamar('acrescentar_fase', nova(3))
    ok('depois do "Continuar" o acréscimo entra', /acrescentada\(s\) ao plano/.test(passou) && lab.estado().fases.length === 6, passou.slice(0, 200))
    ok('e a resposta conta quanto resta do limite novo (4 - 3 = 1)', passou.includes('ainda cabem 1 fase(s) sem perguntar ao Jean'), passou)
    const md = lab.plano()
    ok('o PLAN.md ganhou a seção do checkpoint com a resposta do Jean', md.includes('### Checkpoint de replanejamento') && /O Jean respondeu: \*\*Continuar \(limite de fases acrescentadas: 4\)\*\*/.test(md), md.slice(-700))
    ok('a seção traz os números do plano', /2 aprovadas, 2 acrescentadas/.test(md), md.slice(-700))

    // 4) Ao estourar de novo (4 acrescentadas contam; a 5ª passa do limite novo), pergunta de novo.
    const quarta = await lab.chamar('acrescentar_fase', nova(4))
    ok('a 4ª acrescentada cabe no limite novo (4)', /acrescentada\(s\) ao plano/.test(quarta))
    const quinta = await lab.chamar('acrescentar_fase', nova(5))
    ok('a 5ª estoura o limite novo: barrada de novo, com os números novos', /NADA foi acrescentado/.test(quinta) && quinta.includes('já foram acrescentadas 4'), quinta.slice(0, 300))
    respostas.push('Parar aqui — Não acrescenta nada: o que falta vira uma atividade registrada para depois.')
    const resp2 = await perguntarCheckpoint('O plano aprovado tinha 2 fases; já foram acrescentadas 4. Continuar com esta fase, parar aqui (registrar o resto para depois) ou replanejar?')
    ok('a segunda pergunta traz os números novos (a repetição por semelhança não a barra)', perguntas.length === 2 && perguntas[1].texto.includes('já foram acrescentadas 4'), perguntas[1]?.texto)
    ok('"Parar aqui" é registrado e o limite não muda', lab.estado().checkpointFases?.decisao === 'parar' && lab.estado().checkpointFases.limite === 4, JSON.stringify(lab.estado().checkpointFases))
    ok('a Arquiteta é mandada registrar o resto, não acrescentar', /NÃO acrescente/.test(resp2) && /registrar_sub_atividade/.test(resp2), resp2)
    const depoisDeParar = await lab.chamar('acrescentar_fase', nova(5))
    ok('depois de "Parar aqui" o acréscimo é recusado SEM perguntar de novo', /PARAR AQUI/.test(depoisDeParar) && /Não pergunte de novo/.test(depoisDeParar) && lab.estado().fases.length === 7, depoisDeParar.slice(0, 250))
    const docDepois = await lab.chamar('acrescentar_fase', nova('doc 2', { documentacao: true }))
    ok('mesmo depois de parar, a fase de documentação ainda entra', /acrescentada\(s\) ao plano/.test(docDepois), docDepois.slice(0, 200))

    // 5) O Jean muda de ideia na conversa: refaz-se a pergunta e "Continuar" reabre.
    respostas.push('Continuar')
    await perguntarCheckpoint('O plano aprovado tinha 2 fases; já foram acrescentadas 4. Continuar com esta fase, parar aqui ou replanejar?')
    ok('"Continuar" depois de "Parar aqui" limpa a decisão e sobe o limite (4 + 2 = 6)', lab.estado().checkpointFases?.limite === 6 && !lab.estado().checkpointFases.decisao, JSON.stringify(lab.estado().checkpointFases))

    // 6) Resposta que não é uma das três: nada muda.
    const outra = await lab.chamar('acrescentar_fase', nova(6))
    ok('(o limite 6 deixa a 5ª e a 6ª passarem)', /acrescentada\(s\) ao plano/.test(outra))
    await lab.chamar('acrescentar_fase', nova(7))
    const estourou = await lab.chamar('acrescentar_fase', nova(8))
    ok('estourou de novo (7 contra 6)', /NADA foi acrescentado/.test(estourou), estourou.slice(0, 200))
    respostas.push('depende do custo, me diga quanto já gastou')
    const resp3 = await perguntarCheckpoint('O plano aprovado tinha 2 fases; já foram acrescentadas 6. Continuar com esta fase, parar aqui ou replanejar?')
    ok('resposta livre que não é uma das três: o limite não muda e a pergunta segue armada', lab.estado().checkpointFases?.limite === 6 && !!lab.estado().checkpointFases.pendente && /nada mudou no plano/.test(resp3), JSON.stringify(lab.estado().checkpointFases))
    respostas.push('Replanejar — O rumo mudou.')
    await perguntarCheckpoint('O plano aprovado tinha 2 fases; já foram acrescentadas 6. Continuar com esta fase, parar aqui ou replanejar?')
    const replan = await lab.chamar('acrescentar_fase', nova(8))
    ok('"Replanejar" também fecha a porta, com o caminho da atividade nova', lab.estado().checkpointFases?.decisao === 'replanejar' && /REPLANEJAR/.test(replan) && /registrar_sub_atividade/.test(replan), replan.slice(0, 250))
  } finally {
    lab.limpar()
  }

  // Uma pergunta comum, sem checkpoint armado, não é tocada: sai como a Arquiteta escreveu.
  const lab2 = laboratorio({
    perguntar: async (p) => {
      if (p.tipo !== 'pergunta') return { texto: 'pode ir', aprovado: true }
      perguntas.push(p)
      return { texto: 'a segunda', aprovado: false }
    }
  })
  try {
    await atividadeExecutando(lab2, [fase('aprovada 1', 'nada')])
    perguntas.length = 0
    await lab2.chamar('perguntar_ao_jean', { pergunta: 'O plano aprovado tinha uma fase só, quer outra coisa?', fraseParaOJean: fraseJean })
    ok('com o checkpoint desarmado, a pergunta (mesmo parecida) sai exatamente como foi escrita', perguntas[0]?.texto === 'O plano aprovado tinha uma fase só, quer outra coisa?' && !perguntas[0].opcoes, JSON.stringify(perguntas[0]))
  } finally {
    lab2.limpar()
  }
}

async function parteCheckpointComNumero() {
  console.log('\n4b) o "Continuar" do Jean com número vale o número; pergunta que imita o checkpoint não vai a ele (26/10)')
  const perguntas = []
  const respostas = []
  const lab = laboratorio({
    perguntar: async (p) => {
      if (p.tipo !== 'pergunta') return { texto: 'pode ir', aprovado: true }
      perguntas.push(p)
      return { texto: respostas.shift() ?? 'Continuar', aprovado: false }
    }
  })
  const fraseJean = 'O plano passou do que o Jean aprovou e preciso da decisão dele.'
  const nova = (n) => ({
    fases: [fase(`acrescentada ${n}`, 'nada a testar, é teste seco')],
    motivo: `o teste da fase anterior revelou trabalho do mesmo objetivo (${n})`
  })
  try {
    await atividadeExecutando(lab, [fase('aprovada 1', 'nada'), fase('aprovada 2', 'nada')])

    // A Arquiteta, por conta própria e sem checkpoint armado, imita a pergunta (era o caso das 00:04, 00:24 e 22:21 de 26/10).
    const imitada = await lab.chamar('perguntar_ao_jean', {
      pergunta: 'O plano aprovado tinha 2 fases; já foram acrescentadas 10. Continuar com esta fase, parar aqui ou replanejar?',
      fraseParaOJean: fraseJean
    })
    ok('pergunta com o texto do checkpoint SEM checkpoint armado não vai ao Jean', perguntas.length === 0 && /não há checkpoint de fases armado/.test(imitada) && /acrescentar_fase/.test(imitada), imitada)
    const comAsProprias = await lab.chamar('perguntar_ao_jean', {
      pergunta: 'Já acrescentei 6 fases além do plano que você aprovou. Posso continuar acrescentando, ou prefere parar aqui?',
      fraseParaOJean: fraseJean
    })
    ok('o mesmo com as palavras dela (acrescentadas + continuar/parar): também não vai', perguntas.length === 0 && /não há checkpoint de fases armado/.test(comAsProprias), comAsProprias)
    const comum = await lab.chamar('perguntar_ao_jean', { pergunta: 'Qual das duas fases acrescentadas você prefere manter?', fraseParaOJean: fraseJean })
    ok('pergunta comum sobre fases (sem oferecer continuar/parar/replanejar) segue normal', perguntas.length === 1 && perguntas[0].texto.startsWith('Qual das duas') && !/não há checkpoint/.test(comum), comum)
    perguntas.length = 0

    await lab.chamar('acrescentar_fase', nova(1))
    await lab.chamar('acrescentar_fase', nova(2))
    const barrado = await lab.chamar('acrescentar_fase', nova(3))
    ok('a 3ª acrescentada contra 2 aprovadas é barrada', /NADA foi acrescentado/.test(barrado) && /Esta é a ÚNICA pergunta de fases/.test(barrado), barrado.slice(0, 200))
    ok('a recusa avisa que a pergunta é a única (as seguintes dizem quantas cabem)', /cada acrescentar_fase diz quantas ainda cabem/.test(barrado), barrado)

    // Com o checkpoint armado, a Arquiteta que reescreve a pergunta com as próprias palavras recebe o texto fixo.
    respostas.push('Continuar, com no máximo mais 3')
    const r1 = await lab.chamar('perguntar_ao_jean', {
      pergunta: 'Já são 2 fases acrescentadas além do aprovado. Posso continuar, parar aqui ou replanejar?',
      fraseParaOJean: fraseJean
    })
    ok('armado, a pergunta com as palavras dela sai como o código monta, com as 3 opções', perguntas.length === 1 && perguntas[0].texto.startsWith('O plano aprovado tinha 2 fases; já foram acrescentadas 2.') && perguntas[0].opcoes?.length === 3, JSON.stringify(perguntas[0]))
    const cp = lab.estado().checkpointFases
    ok('"Continuar, com no máximo mais 3": limite = acrescentadas (2) + 3 = 5, não 2 + 2 aprovadas', cp?.limite === 5 && !cp.pendente, JSON.stringify(cp))
    ok('a Arquiteta é avisada do número dele', /subiu para 5/.test(r1) && /mais 3/.test(r1) && /não pergunte de novo/.test(r1), r1)
    ok('o PLAN.md registra o número que ele pediu', /Continuar \(limite de fases acrescentadas: 5, como ele pediu: mais 3\)/.test(lab.plano()), lab.plano().slice(-500))

    // O limite novo: 3 acrescentadas cabem (3, 4, 5), a 6ª não.
    const tres = await lab.chamar('acrescentar_fase', nova(3))
    ok('depois do número dele a barrada entra, e diz que ainda cabem 2', /acrescentada\(s\) ao plano/.test(tres) && tres.includes('ainda cabem 2 fase(s)'), tres)
    await lab.chamar('acrescentar_fase', nova(4))
    const cinco = await lab.chamar('acrescentar_fase', nova(5))
    ok('a 5ª ainda cabe e a resposta diz 0', /acrescentada\(s\) ao plano/.test(cinco) && cinco.includes('ainda cabem 0 fase(s)'), cinco)
    const seis = await lab.chamar('acrescentar_fase', nova(6))
    ok('a 6ª passa do limite que ele deu: barrada de novo, com 5 já acrescentadas', /NADA foi acrescentado/.test(seis) && seis.includes('já foram acrescentadas 5'), seis.slice(0, 250))

    // Número menor do que a chamada barrada precisava: vale o mínimo da chamada (nunca um limite que a deixaria barrada de novo).
    respostas.push('Continuar, só mais 0 fases')
    await lab.chamar('perguntar_ao_jean', { pergunta: 'O plano aprovado tinha 2 fases; já foram acrescentadas 5. Continuar com esta fase, parar aqui ou replanejar?', fraseParaOJean: fraseJean })
    ok('"mais 0" não é número: vale a regra de sempre (5 + 2 aprovadas = 7)', lab.estado().checkpointFases?.limite === 7, JSON.stringify(lab.estado().checkpointFases))
    const seteDeUmaVez = await lab.chamar('acrescentar_fase', {
      fases: ['a', 'b', 'c'].map((n) => fase(`lote ${n}`, 'nada a testar, é teste seco')),
      motivo: 'três de uma chamada só, mais do que o limite deixa'
    })
    ok('uma chamada com 3 (precisa de 8 > 7) é barrada', /NADA foi acrescentado/.test(seteDeUmaVez) && lab.estado().checkpointFases?.pendente?.precisa === 8, JSON.stringify(lab.estado().checkpointFases))
    respostas.push('Continuar, mais 1 fase')
    await lab.chamar('perguntar_ao_jean', { pergunta: 'O plano aprovado tinha 2 fases; já foram acrescentadas 5. Continuar com esta fase, parar aqui ou replanejar?', fraseParaOJean: fraseJean })
    ok('número pequeno demais para a chamada barrada: o limite sobe ao que ela precisava (8)', lab.estado().checkpointFases?.limite === 8, JSON.stringify(lab.estado().checkpointFases))
  } finally {
    lab.limpar()
  }
}

async function parteDependenciaNaMesmaChamada() {
  console.log('\n4c) acrescentar_fase: uma fase nova pode depender de outra fase nova da MESMA chamada, se vier antes (26/10)')
  const lab = laboratorio()
  const lote = (...deps) =>
    deps.map((depende, i) => ({ ...fase(`nova ${i + 1}`, 'nada a testar, é teste seco'), depende }))
  try {
    // 4 aprovadas: as novas levam 5, 6, 7 e cabem (3 <= 4), então só a dependência está em jogo.
    // Porte grande: desde o teto 2/3/5 do FLUXO-V3 (30/10), 4 fases de código não cabem no porte médio.
    await atividadeExecutando(lab, [1, 2, 3, 4].map((n) => fase(`aprovada ${n}`, 'nada')), 'grande')
    const motivo = 'o teste da fase 4 revelou trabalho do mesmo objetivo'

    const propria = await lab.chamar('acrescentar_fase', { fases: lote([5]), motivo })
    ok('depender de si mesma (a 5, a 1ª da lista) é recusado, dizendo o motivo e os números válidos', /que é ela mesma/.test(propria) && /Números válidos para ela: 1–4/.test(propria), propria)
    const posterior = await lab.chamar('acrescentar_fase', { fases: lote([6], []), motivo })
    ok('depender de uma posterior da mesma chamada (a 6) é recusado como ciclo', /DEPOIS dela/.test(posterior) && /Números válidos para ela: 1–4/.test(posterior), posterior)
    const naoExiste = await lab.chamar('acrescentar_fase', { fases: lote([], [99]), motivo })
    ok('a 2ª da lista citando a 99 diz que não existe, e que as válidas vão de 1 a 5 (a 5 é a anterior desta chamada)', /que não existe neste plano/.test(naoExiste) && /Números válidos para ela: 1–5 \(5 é a fase anterior desta chamada\)/.test(naoExiste), naoExiste)
    const segundaEla = await lab.chamar('acrescentar_fase', { fases: lote([], [6]), motivo })
    ok('a 2ª da lista (a 6) dependendo de si mesma também é recusada', /fase nova 6/.test(segundaEla) && /que é ela mesma/.test(segundaEla), segundaEla)
    ok('nenhuma recusa acrescentou nada', lab.estado().fases.length === 4, String(lab.estado().fases.length))

    const bom = await lab.chamar('acrescentar_fase', { fases: lote([4], [5], [5, 6, 2]), motivo })
    ok('depender de existente (4), da anterior da chamada (5) e de várias anteriores (5, 6 e a existente 2) entra', /fase\(s\) 5, 6, 7 acrescentada\(s\)/.test(bom), bom)
    const deps = lab.estado().fases.slice(4).map((x) => x.depende.join(','))
    ok('as dependências ficaram gravadas como pedidas (ordenadas)', JSON.stringify(deps) === JSON.stringify(['4', '5', '2,5,6']), JSON.stringify(deps))
    ok('e a resposta diz quantas ainda cabem (limite 4, 3 acrescentadas: 1)', bom.includes('ainda cabem 1 fase(s)'), bom)

    // Os números seguem do MAIOR do plano, e agora existem 5, 6 e 7: a próxima chamada pode citá-los como existentes.
    const seguinte = await lab.chamar('acrescentar_fase', { fases: [{ ...fase('depende da 7', 'nada a testar, é teste seco'), depende: [7] }], motivo })
    ok('uma fase de OUTRA chamada pode depender das que a chamada anterior criou (a 7)', /fase\(s\) 8 acrescentada\(s\)/.test(seguinte), seguinte)
  } finally {
    lab.limpar()
  }
}

/** Funções puras do checkpoint (atividades.ts), bundladas à parte: o bundle da ponte não as exporta. */
async function parteParserDoCheckpoint() {
  console.log('\n4d) o parser da resposta ao checkpoint: decisão e número de fases (26/10)')
  mkdirSync(join(process.cwd(), 'dist-teste'), { recursive: true })
  const dir = mkdtempSync(join(process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste'), 'travas-'))
  let m
  try {
    const outfile = join(dir, 'atividades.mjs')
    buildSync({ entryPoints: ['src/main/atividades.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
    m = await import(pathToFileURL(outfile).href)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const { fasesDaRespostaDoCheckpointDeFases: n, respostaDoCheckpointDeFases: decisao, pareceCheckpointDeFases: parece, OPCOES_CHECKPOINT_FASES } = m
  const botao = (rotulo) => {
    const o = OPCOES_CHECKPOINT_FASES.find((x) => x.rotulo === rotulo)
    return `${o.rotulo} — ${o.porque}`
  }
  const casos = [
    ['Continuar, com no máximo mais 3', 3],
    ['continuar, mais 2 fases', 2],
    ['Continuar — só para as 3 fases', 3],
    ['Continuar, mais uma fase', 1],
    ['continuar com duas fases', 2],
    ['Continuar, até 20 fases', 20],
    ['Continuar mais 12', 12],
    ['Continuar', null],
    [botao('Continuar'), null],
    ['Continuar, mas na fase 14 use outro nome', null],
    ['Continuar, mais um pouco', null],
    ['Continuar, mais 5 dólares', null],
    ['Continuar, mais 0 fases', null],
    ['Continuar, mais 500', null]
  ]
  for (const [texto, esperado] of casos) ok(`número de fases em "${texto.slice(0, 60)}" = ${esperado}`, n(texto) === esperado, String(n(texto)))
  ok('a decisão não mudou: "Continuar, com no máximo mais 3" continua "continuar"', decisao('Continuar, com no máximo mais 3') === 'continuar')
  ok('a decisão não mudou: botões e "Parar aqui" / "Replanejar"', decisao(botao('Continuar')) === 'continuar' && decisao(botao('Parar aqui')) === 'parar' && decisao(botao('Replanejar')) === 'replanejar')
  ok('a decisão não mudou: texto sem decisão é null', decisao('depende do custo, me diga quanto já gastou') === null)
  ok('"parece checkpoint": acrescentadas + continuar/parar/replanejar', parece('Já acrescentei 6 fases, posso continuar?') && parece('Foram acrescentadas 10 fases; replanejar?'))
  ok('"parece checkpoint": pergunta comum sobre fases não é', !parece('Qual fase você quer rever primeiro?') && !parece('As fases acrescentadas estão boas?') && !parece('O plano aprovado tinha uma fase só, quer outra coisa?'))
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
    ok('a branch atual segue o padrão feat/<slug> (02/11: nenhum nome de branch cita a plataforma)', /^feat\//.test(branchAtual), branchAtual)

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
    ok('a recusa cita a árvore suja', /(árvore do projeto|árvore de .*) tem mudança não commitada/.test(recusa), recusa.slice(0, 300))
    ok('a recusa mostra O QUE está sujo, não só que está', recusa.includes('sujeira.txt'), recusa)

    const branchAtual = lab.git(['rev-parse', '--abbrev-ref', 'HEAD'])
    ok('nenhuma branch foi criada — continua em master', branchAtual === 'master', branchAtual)
  } finally {
    lab.limpar()
  }
}

async function parteLixoDeEditorNaArvore() {
  console.log('\n6b) lixo de editor não rastreado não barra o ok nem entra em commit (28/11, o .swp do vim na Ctrle7Api); o resto continua barrando')
  const abrir = async (lab) => {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Corrigir Y visto em homologação', objetivo: 'consertar o que quebrou em homologação', ambiente: 'homologacao' })
    await lab.chamar('definir_fases', { fases: [fase('a única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })
    return lab.chamar('aprovar_plano', { resumo: 'plano de teste seco — nenhuma fase faz nada', decisoes: 'nada' })
  }
  // 1) só lixo de editor não rastreado: o ok passa, a branch nasce, e `git add -A` não leva nada deles
  let lab = laboratorioGit()
  try {
    mkdirSync(join(lab.pastaProjeto, 'docs'), { recursive: true })
    for (const nome of ['docs/.publicacao.md.swp', 'docs/.publicacao.md.swo', 'nota.md~', '.#nota.md', '#nota.md#', '.DS_Store', 'Thumbs.db']) writeFileSync(join(lab.pastaProjeto, nome), 'lixo\n', 'utf8')
    const r = await abrir(lab)
    ok('lixo de editor não rastreado não barra o ok do plano', !/mudança não commitada/.test(r), r.slice(0, 300))
    ok('a branch da atividade nasceu', /^feat\//.test(lab.git(['rev-parse', '--abbrev-ref', 'HEAD'])), lab.git(['rev-parse', '--abbrev-ref', 'HEAD']))
    writeFileSync(join(lab.pastaProjeto, 'real.txt'), 'trabalho\n', 'utf8')
    lab.git(['add', '-A'])
    const noIndice = lab.git(['diff', '--cached', '--name-only'])
    ok('git add -A leva o arquivo de verdade e nenhum lixo de editor', noIndice === 'real.txt', noIndice)
  } finally { lab.limpar() }
  // 2) arquivo comum não rastreado, junto de um .swp: barra, e a recusa só mostra o comum e avisa do ignorado
  lab = laboratorioGit()
  try {
    writeFileSync(join(lab.pastaProjeto, '.a.md.swp'), 'lixo\n', 'utf8')
    writeFileSync(join(lab.pastaProjeto, 'comum.txt'), 'x\n', 'utf8')
    const r = await abrir(lab)
    ok('arquivo comum não rastreado continua barrando', /mudança não commitada/.test(r) && r.includes('comum.txt'), r.slice(0, 300))
    ok('a recusa não lista o .swp como sujo', !/\?\? \.a\.md\.swp/.test(r), r)
    ok('a recusa diz que o temporário de editor é ignorado', /a plataforma ignora: não aparece acima nem entra em commit/.test(r), r)
    ok('a recusa diz a saída: perguntar ao Jean UMA vez, com o comando exato', /não tem ferramenta que apague/.test(r) && /UMA vez/.test(r) && /comando exato/.test(r) && !/git stash/.test(r.split('Você não tem ferramenta')[1] ?? ''), r)
  } finally { lab.limpar() }
  // 3) rastreado modificado barra
  lab = laboratorioGit()
  try {
    writeFileSync(join(lab.pastaProjeto, 'README.md'), '# projeto mudado\n', 'utf8')
    const r = await abrir(lab)
    ok('arquivo rastreado modificado continua barrando', /mudança não commitada/.test(r) && r.includes('README.md'), r.slice(0, 300))
  } finally { lab.limpar() }
  // 4) um .swp RASTREADO e modificado também barra (o ignorar só vale para o não rastreado)
  lab = laboratorioGit()
  try {
    writeFileSync(join(lab.pastaProjeto, '.velho.md.swp'), 'v1\n', 'utf8')
    lab.git(['add', '-f', '.velho.md.swp'])
    lab.git(['commit', '-m', 'swp rastreado de propósito'])
    writeFileSync(join(lab.pastaProjeto, '.velho.md.swp'), 'v2\n', 'utf8')
    const r = await abrir(lab)
    ok('.swp rastreado e modificado continua barrando', /mudança não commitada/.test(r) && r.includes('.velho.md.swp'), r.slice(0, 300))
  } finally { lab.limpar() }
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
    ok('a branch é a da atividade, nascida de master', branchAtual.startsWith('feat/teste-travas-git-'), branchAtual)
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
  console.log('\n12) ambiente sem convencaoBranch usa feat/<slug> mesmo com o campo novo existindo no schema')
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
    ok('a branch segue feat/<slug> (era mikoshi/<slug> até 02/11)', /^feat\//.test(branchAtual), branchAtual)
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

/**
 * 26/10 (atrito 4 das atividades da REIN de 25/10): os tetos de texto das ferramentas aceitam até 10% acima, com um aviso curto;
 * acima disso, a recusa de sempre. Casos reais: instrução de fase 1.152 → 915 contra 800; `resultado` 1.398 e 1.267 contra 1.200;
 * `fraseParaOJean` 338 e 349 contra 300. Um aviso de uma chamada recusada por outro motivo não vaza para a seguinte.
 */
async function parteFolgaDeTamanho() {
  console.log('\n17) tetos de texto: até 20% acima grava e avisa (10% até 02/11); acima disso recusa (atrito 4 de 26/10)')
  const lab = laboratorio()
  try {
    // 6 aprovadas (o limite de acréscimos as conta); desde o teto 2/3/5 (30/10) o porte grande aceita 5 de código: a 6ª é só-comentário.
    await atividadeExecutando(lab, Array.from({ length: 6 }, (_, i) => ({ ...fase(`aprovada ${i + 1}`, 'nada a testar, é teste seco'), ...(i === 5 ? { so_comentario: true } : {}) })), 'grande')
    const t = (n) => 'x'.repeat(n)
    const nova = (instrucao, teste = 'nada a testar, é teste seco', motivo = 'o teste revelou trabalho do mesmo objetivo') => ({
      fases: [{ nome: 'acrescentada', instrucao, teste, depende: [] }],
      motivo
    })
    const na800 = await lab.chamar('acrescentar_fase', nova(t(800)))
    ok('instrução de exatamente 800 passa, sem aviso', /acrescentada\(s\) ao plano/.test(na800) && !na800.includes('passou'), na800)
    const na850 = await lab.chamar('acrescentar_fase', nova(t(850)))
    ok('instrução de 850 (6% acima) grava e avisa: passou 50 caracteres do teto de 800, mire em 680', /acrescentada\(s\) ao plano/.test(na850) && na850.includes('"instrucao" passou 50 caracteres do teto de 800') && na850.includes('mire em 680'), na850)
    ok('a fase de 850 entrou no plano', lab.estado().fases.length === 8, String(lab.estado().fases.length))
    const na880 = await lab.chamar('acrescentar_fase', nova(t(880)))
    ok('instrução de 880 (o limite da folga) ainda passa', /acrescentada\(s\) ao plano/.test(na880) && na880.includes('passou 80 caracteres'), na880)
    // 02/11: a folga subiu para 20% (960 para o teto de 800) — o 915 de 25/10 passaria; o caso acima da folga agora é 980.
    const na915 = await lab.chamar('acrescentar_fase', nova(t(980)))
    ok('a instrução de 980 (contra 800) passa da folga de 960 e é recusada, com o corte exato', na915.includes('"instrucao" com 980 caracteres; o limite é 800') && na915.includes('Corte pelo menos 180') && !na915.includes('acrescentada(s)') && lab.estado().fases.length === 9, na915)
    const na1152 = await lab.chamar('acrescentar_fase', nova(t(1152)))
    ok('a instrução de 1.152 continua recusada', na1152.includes('com 1152 caracteres; o limite é 800') && lab.estado().fases.length === 9, na1152)

    // Dois campos na folga: um aviso para cada um. Um campo acima da folga + outro na folga: recusa, SEM aviso e sem vazar para a próxima.
    const doisAvisos = await lab.chamar('acrescentar_fase', nova(t(850), t(320)))
    ok('instrução e teste na folga: os dois avisos vêm', doisAvisos.includes('"instrucao" passou 50') && doisAvisos.includes('"teste" passou 20 caracteres do teto de 300'), doisAvisos)
    const recusaComAviso = await lab.chamar('acrescentar_fase', nova(t(850), t(380)))
    ok('teste acima da folga (380) com a instrução na folga: recusa o conjunto, sem aviso de gravação', recusaComAviso.includes('"teste" com 380 caracteres; o limite é 300') && !recusaComAviso.includes('aceito desta vez'), recusaComAviso)
    const seguinte = await lab.chamar('acrescentar_fase', nova('instrução curta e boa', 'nada a testar, é teste seco'))
    ok('o aviso da chamada recusada não vaza para a chamada seguinte', /acrescentada\(s\) ao plano/.test(seguinte) && !seguinte.includes('passou'), seguinte)
    const motivoNaFolga = await lab.chamar('acrescentar_fase', nova('instrução curta e boa', 'nada a testar, é teste seco', t(320)))
    ok('motivo de 320 (teto 300) grava e avisa', /acrescentada\(s\) ao plano/.test(motivoNaFolga) && motivoNaFolga.includes('"motivo" passou 20 caracteres do teto de 300'), motivoNaFolga)
    const motivoLongo = await lab.chamar('acrescentar_fase', nova('instrução curta e boa', 'nada a testar, é teste seco', t(380)))
    ok('motivo de 380 recusa', motivoLongo.includes('"motivo" com 380 caracteres; o limite é 300'), motivoLongo)

    // fraseParaOJean (teto 400 desde 28/10, antes 300): até 10% acima (440) passa com aviso; 449 é recusada.
    const frase = (n, pergunta) => lab.chamar('perguntar_ao_jean', { pergunta, fraseParaOJean: t(n) })
    const f420 = await frase(420, 'Posso seguir com a fase acrescentada agora ou prefere parar?')
    ok('fraseParaOJean de 420 passa, com aviso do teto 400 (e mire em 340)', !f420.includes('o limite é') && f420.includes('"fraseParaOJean" passou 20 caracteres do teto de 400') && f420.includes('mire em 340'), f420)
    const f449 = await frase(490, 'O desenho das etapas restantes do plano está de acordo?')
    ok('fraseParaOJean de 490 (acima da folga de 480 do teto 400) é recusada', f449.includes('com 490 caracteres; o limite é 400'), f449)

    // Encerra com o resultado de cancelar_atividade (motivo, teto 1.600): 1.700 está na folga.
    const cancelada = await lab.chamar('cancelar_atividade', { motivo: t(1700), fraseParaOJean: 'Cancelei a atividade de teste.' })
    ok('motivo do cancelamento de 1.700 (teto 1.600) cancela e avisa', !cancelada.includes('o limite é') && cancelada.includes('"motivo" passou 100 caracteres do teto de 1600'), cancelada.slice(-300))
  } finally {
    lab.limpar()
  }
}

/**
 * 26/10 (atrito 5): fase de documentação acrescentada sem "atende" quando a SPEC tem critérios. Antes era recusada ("não declara
 * atende"); documentação não atende critério de produto — ausência vale `[]`. A fase de código sem "atende" continua recusada.
 */
async function parteDocumentacaoSemAtende() {
  console.log('\n18) acrescentar_fase: fase de documentação (e só-comentário) não precisa de "atende" (atrito 5 de 26/10)')
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Documentação sem atende', objetivo: 'provar a fase de documentação sem atende' })
    await lab.chamar('registrar_atividade', {
      secao: 'SPEC',
      texto: '### Objetivo\nProvar que a fase de documentação não pede atende.\n\n### Como saber que ficou certo\n- C1: quando a SPEC tem critérios, a fase de documentação entra sem atende\n- C2: quando a fase é de código, atende continua obrigatório'
    })
    ok('(apoio) a SPEC gravou dois critérios', (lab.estado().criterios ?? []).length === 2, JSON.stringify(lab.estado().criterios))
    const definida = await lab.chamar('definir_fases', { fases: [{ ...fase('código', 'nada a testar, é teste seco'), atende: ['C1', 'C2'] }], ...PLANO_PRONTO })
    const aprovada = await lab.chamar('aprovar_plano', { resumo: 'plano de teste seco com uma fase só', decisoes: 'nada' })
    ok('(apoio) o plano foi aprovado e a atividade está executando', lab.estado().estado === 'executando', definida + ' ||| ' + aprovada)
    const doc = { nome: 'documentar', instrucao: 'atualiza a documentação do que a atividade mudou', teste: 'nada a testar, é teste seco', depende: [], documentacao: true }
    const semAtende = await lab.chamar('acrescentar_fase', { fases: [doc], motivo: 'a etapa documentar do review final' })
    ok('fase de documentação SEM "atende" entra, mesmo com critérios na SPEC', /acrescentada\(s\) ao plano/.test(semAtende) && !semAtende.includes('não declara'), semAtende)
    ok('ela fica sem critérios atendidos (vale [])', (lab.estado().fases[1].atende ?? []).length === 0, JSON.stringify(lab.estado().fases[1]))
    const codigo = await lab.chamar('acrescentar_fase', { fases: [{ nome: 'mais código', instrucao: 'mexe em código de verdade agora', teste: 'nada a testar, é teste seco', depende: [] }], motivo: 'o teste revelou código do mesmo objetivo' })
    ok('fase de CÓDIGO sem "atende" continua recusada (controle)', codigo.includes('não declara "atende"'), codigo)
    const docComAtende = await lab.chamar('acrescentar_fase', { fases: [{ ...doc, nome: 'documentar de novo', atende: ['C9'] }], motivo: 'a etapa documentar do review final' })
    ok('fase de documentação que DECLARA um critério inexistente continua recusada (declarou, então vale a conferência)', docComAtende.includes('"C9"'), docComAtende)
  } finally {
    lab.limpar()
  }
}

/**
 * 26/10 (REIN, atrito 5): fase de AMBIENTE (sem executor) não precisa de "atende" ("Pedir ao Jean os passos de .env e sudo" foi
 * recusada), e a Arquiteta escreve "nada" — literal ou na lista — onde a plataforma esperava `[]`. Fase de código sem o campo
 * segue recusada.
 */
async function parteAtendeNadaEAmbiente() {
  console.log('\n19) definir_fases/acrescentar_fase: fase de ambiente sem "atende", e "nada" vale [] (atrito 5 de 26/10)')
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Atende nada e ambiente', objetivo: 'provar o atende com nada e a fase de ambiente' })
    await lab.chamar('registrar_atividade', {
      secao: 'SPEC',
      texto: '### Objetivo\nProvar o atende.\n\n### Como saber que ficou certo\n- C1: quando a fase é de ambiente, atende pode faltar\n- C2: quando a fase é de código, atende continua obrigatório'
    })
    const amb = { nome: 'Pedir ao Jean os passos de .env e sudo', instrucao: 'pergunta ao Jean os passos que só ele faz no servidor', teste: 'a resposta dele fica registrada', depende: [], tipo: 'ambiente' }
    const codigoSem = await lab.chamar('definir_fases', { fases: [amb, fase('código sem atende', 'nada a testar, é teste seco')], ...PLANO_PRONTO })
    ok('fase de CÓDIGO sem "atende" segue recusada, com a de ambiente ao lado (controle)', codigoSem.includes('não declara "atende"') && codigoSem.includes('código sem atende'), codigoSem)
    const definida = await lab.chamar('definir_fases', {
      fases: [amb, { ...fase('código com nada', 'nada a testar, é teste seco'), atende: 'nada' }, { ...fase('código com lista', 'nada a testar, é teste seco'), atende: ['nada'] }, { ...fase('código misto', 'nada a testar, é teste seco'), atende: ['Nada', 'c1'] }],
      ...PLANO_PRONTO
    })
    const fs = lab.estado().fases
    ok('plano com fase de ambiente sem "atende" e "nada" nos três jeitos é aceito', fs.length === 4 && !definida.includes('não declara') && !definida.includes('NADA'), definida.slice(0, 300))
    ok('a fase de ambiente fica sem "atende" (ausente)', fs[0].atende === undefined, JSON.stringify(fs[0]))
    ok('"nada" literal vira [] e "nada" na lista também', Array.isArray(fs[1].atende) && fs[1].atende.length === 0 && Array.isArray(fs[2].atende) && fs[2].atende.length === 0, JSON.stringify([fs[1].atende, fs[2].atende]))
    ok('"nada" misturado com um critério some e o critério fica (maiúsculo)', JSON.stringify(fs[3].atende) === '["C1"]', JSON.stringify(fs[3].atende))
    const aprov = await lab.chamar('aprovar_plano', { resumo: 'plano de teste seco com quatro fases', decisoes: 'nada' })
    ok('(apoio) o plano com ambiente e "nada" foi aprovado', lab.estado().estado === 'executando', aprov.slice(0, 300))
    const acr = await lab.chamar('acrescentar_fase', { fases: [{ ...amb, nome: 'pedir de novo' }, { ...fase('código novo', 'nada a testar, é teste seco'), atende: 'nada' }], motivo: 'o teste revelou o passo do Jean e mais código' })
    ok('acrescentar_fase: ambiente sem "atende" e "nada" literal entram', /acrescentada\(s\) ao plano/.test(acr) && !acr.includes('não declara'), acr.slice(0, 300))
    const semDeNovo = await lab.chamar('acrescentar_fase', { fases: [fase('código sem atende', 'nada a testar, é teste seco')], motivo: 'mais código' })
    ok('acrescentar_fase: código sem "atende" segue recusado (controle)', semDeNovo.includes('não declara "atende"'), semDeNovo.slice(0, 300))
  } finally {
    lab.limpar()
  }
}

console.log('Teste seco das travas do ciclo (nenhuma sessão de modelo é aberta)')
await parteEvidencia()
await parteFalhaERetentativa()
await parteParalelo()
await parteCheckpoint()
await parteCheckpointComNumero()
await parteDependenciaNaMesmaChamada()
await parteParserDoCheckpoint()
await parteAmbienteCriaBranch()
await parteArvoreSujaRecusa()
await parteLixoDeEditorNaArvore()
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
await parteFolgaDeTamanho()
await parteDocumentacaoSemAtende()
await parteAtendeNadaEAmbiente()
console.log(`\n${falhas ? `✗ ${falhas} falha(s)` : '✓ tudo passou'}`)
process.exit(falhas ? 1 : 0)
