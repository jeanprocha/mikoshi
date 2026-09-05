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
 *
 * Rode com `npm run test:travas`.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'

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
const { criarFerramentasArquiteta } = await import(pathToFileURL(BUNDLE).href)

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
    home: base,
    base,
    projeto: { apelido: 'teste-travas', pasta: base, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async () => ({ texto: 'pode ir', aprovado: true }),
    avisar: () => {}
  })
  const chamar = async (nome, args) =>
    (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text
  const pastaAtiva = () => join(base, 'atividades', readdirSync(join(base, 'atividades'))[0])
  const estado = () => JSON.parse(readFileSync(join(pastaAtiva(), 'atividade.json'), 'utf8'))
  const plano = () => readFileSync(join(pastaAtiva(), 'PLAN.md'), 'utf8')
  return { base, chamar, estado, plano, limpar: () => rmSync(base, { recursive: true, force: true }) }
}

const fase = (nome, teste) => ({
  nome,
  instrucao: `não faz nada, é teste seco: ${nome}`,
  teste,
  depende: []
})

/** Abre e aprova um plano com as fases dadas — o ponto de partida das duas travas. */
async function atividadeExecutando(lab, fases) {
  await lab.chamar('iniciar_atividade', {
    titulo: 'Travas do ciclo',
    objetivo: 'provar as duas travas sem abrir sessão de modelo'
  })
  await lab.chamar('definir_fases', { fases })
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

    await lab.chamar('observar_projeto', { comando: 'git status --short' })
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
    await lab.chamar('observar_projeto', { comando: 'git status --short' })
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

    await lab.chamar('observar_projeto', { comando: 'git diff --stat' })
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

console.log('Teste seco das travas do ciclo (nenhuma sessão de modelo é aberta)')
await parteEvidencia()
await parteFalhaERetentativa()
await parteParalelo()
await parteCheckpoint()
console.log(`\n${falhas ? `✗ ${falhas} falha(s)` : '✓ tudo passou'}`)
process.exit(falhas ? 1 : 0)
