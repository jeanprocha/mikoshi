#!/usr/bin/env node
/**
 * TESTE SECO de quem CONSOME as quatro seções situacionais que saíram do
 * contrato da arquiteta (2026-09-10, item 18 do PONTOS-FRACOS-ARQUITETA.md).
 *
 * O DEFEITO QUE ESTE TESTE EXISTE PARA FECHAR: `src/main/metodologia.ts` já
 * recortava `arquiteta:homolog`, `arquiteta:paralela`, `arquiteta:gate-recusa`
 * e `arquiteta:consolidacao-pendencia` de dentro do contrato e os expunha em
 * `situacionais` — mas nada em `src/main/arquiteta.ts` lia essas quatro
 * chaves. `anexarSituacional` existia e só era usado para `revisor:git-cego`.
 * As quatro seções tinham saído do contrato sem voltar em lugar nenhum: a
 * arquiteta perdeu o conhecimento em vez de recebê-lo na hora certa. Isto é
 * `scripts/testar-metodologia.mjs` ao contrário: aquele prova que a EXTRAÇÃO
 * (metodologia.ts) está certa; este prova que o CONSUMO (arquiteta.ts) existe
 * e dispara no momento certo — sem ele, um recorte novo pode voltar a nascer
 * órfão e nenhum teste acusaria.
 *
 * A técnica de sempre (`testar-travas.mjs`, `testar-poda-arquiteta.mjs`):
 * importar `ponte/arquiteta.bundle.mjs` e chamar
 * `servidor.instance._registeredTools[nome].handler(args, {})` — a ferramenta
 * de verdade, sem sessão de modelo nenhuma. **Rode `npm run build:ponte`
 * antes**, senão isto mede o bundle velho.
 *
 * O que prova, em ordem:
 *
 *  1. `arquiteta:homolog` — anexado em `iniciar_atividade` quando `ambiente`
 *     é declarado, e em `iniciar_atividade`/`registrar_atividade` quando o
 *     texto menciona homolog/produção; ausente quando nada disso ocorre; não
 *     repete numa segunda menção da MESMA atividade.
 *  2. `arquiteta:paralela` — anexado no retorno de `executar_fases`; ausente
 *     em `executar_fase` (série); não repete numa segunda leva de fases
 *     paralelas da MESMA atividade.
 *  3. `arquiteta:gate-recusa` — anexado quando `aprovar_plano` volta com
 *     recusa; ausente quando aprova de primeira; não repete numa segunda
 *     recusa da MESMA atividade.
 *  4. `arquiteta:consolidacao-pendencia` — anexado em `observar_projeto`
 *     quando um `git status` que ela rodou não mostra nada, OU quando um
 *     caminho que ela apontou (depois de "--") é invisível ao git (medido
 *     com `caminhosInvisiveisAoGit`, reusado — não um segundo mecanismo);
 *     ausente num comando que não fala de git status; e anexado em
 *     `concluir_atividade` quando não há commit novo (com branch de
 *     ambiente: commits entre a base e a branch; sem branch: árvore limpa) —
 *     ausente quando há trabalho commitado. Com branch de ambiente, o
 *     `observar_projeto` também conta os commits da branch: árvore limpa logo
 *     depois de um commit de verdade não anexa (07/11). Cada ponto tem a vez
 *     própria e não repete para a MESMA atividade: o observar do meio não cala
 *     a medição da conclusão.
 *  5. A PROVA DE COBERTURA: toda chave que `situacionais` pode carregar de
 *     verdade (lida de `TITULOS_SITUACIONAIS_ARQUITETA` +
 *     `TITULO_SITUACIONAL_EXECUTOR`/`TITULO_SITUACIONAL_REVISOR`, do
 *     `metodologia.bundle.mjs` — nunca digitada à mão aqui) tem pelo menos
 *     um `anexarSituacional(...)`/`comSituacional(...)` com aquele literal
 *     em `src/main/arquiteta.ts`. Se alguém acrescentar uma quinta chave e
 *     esquecer de ligá-la, esta prova falha — é a trava que impede a
 *     regressão do item 18 de acontecer de novo, para qualquer chave futura,
 *     não só as quatro de hoje.
 *
 * Rode com `npm run test:situacionais`.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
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
function pular(nome, motivo) {
  console.log(`  ○ ${nome} — PULADO (${motivo})`)
}

/**
 * `observar()` (dentro de `src/main/arquiteta.ts`) roda o comando de
 * `observar_projeto` com `execFile('/bin/sh', ['-c', comando], ...)` — caminho
 * FIXO, porque quem chama é `ponte-arquiteta.mjs` rodando DENTRO da VPS
 * (Linux, sempre). No Windows nativo (esta máquina de dev, fora de WSL) esse
 * caminho não existe, e nenhum `comando` — nem `git status`, nem `cat` —
 * chega a rodar; `observar()` não lança (a promessa sempre resolve, mesmo em
 * erro — ver o comentário dela), mas o texto que volta é a mensagem de erro
 * do `spawn`, não a saída do comando.
 *
 * Por isso os casos de `arquiteta:consolidacao-pendencia` que passam por
 * `observar_projeto` (4a-4c) só rodam de verdade nesta máquina se `/bin/sh`
 * existir; senão, o teste AVISA e pula — é ambiente, não é a lógica de
 * anexar que está errada (mesmo padrão de `scripts/testar-cabine-sh.mjs` para
 * `bash -n`). `concluir_atividade` (4d-4e) não depende disto: mede com
 * `git()` (`execFileSync('git', ...)`) diretamente, sem passar por
 * `/bin/sh`, e por isso roda igual em qualquer SO com git instalado.
 */
function binShDisponivel() {
  try {
    execFileSync('/bin/sh', ['-c', 'true'], { stdio: 'pipe' })
    return true
  } catch {
    return false
  }
}

const BUNDLE_ARQUITETA = join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
const BUNDLE_METODOLOGIA = join(process.cwd(), 'ponte', 'metodologia.bundle.mjs')
for (const b of [BUNDLE_ARQUITETA, BUNDLE_METODOLOGIA]) {
  if (!existsSync(b)) {
    console.error(`não achei ${b} — rode \`npm run build:ponte\` antes`)
    process.exit(1)
  }
}
const { criarFerramentasArquiteta, observadorCru } = await import(pathToFileURL(BUNDLE_ARQUITETA).href)
const {
  carregarContratos,
  ARQUIVO_METODOLOGIA,
  TITULOS_SITUACIONAIS_ARQUITETA,
  TITULO_SITUACIONAL_EXECUTOR,
  TITULO_SITUACIONAL_REVISOR
} = await import(pathToFileURL(BUNDLE_METODOLOGIA).href)

// Sentinelas únicas por chave — o texto em si não importa, só se ele aparece
// (uma vez) ou não no retorno da ferramenta.
const SENTINELA = {
  'arquiteta:homolog': '@@SENTINELA-HOMOLOG@@',
  'arquiteta:paralela': '@@SENTINELA-PARALELA@@',
  'arquiteta:gate-recusa': '@@SENTINELA-GATE-RECUSA@@',
  'arquiteta:consolidacao-pendencia': '@@SENTINELA-CONSOLIDACAO@@'
}

const fase = (nome, teste, depende = []) => ({
  nome,
  instrucao: `não faz nada, é teste seco: ${nome}`,
  teste,
  depende
})
const PLANO_PRONTO = {
  escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'roda o teste seco inteiro e confere que as quatro seções situacionais chegam na hora certa',
  criterios_aceite: 'as quatro chaves de item 18 têm consumidor, e nenhuma repete numa atividade só'
}

/**
 * Laboratório SEM git — para as situações que não mexem em `git` de verdade
 * (`arquiteta:homolog` sem `ambiente`, `arquiteta:gate-recusa`). Mesmo molde
 * de `laboratorio()` em `testar-travas.mjs`.
 */
function laboratorio({ situacionais = SENTINELA, perguntar } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-situacionais-'))
  mkdirSync(join(base, '.IA'), { recursive: true })
  // Stub do executor: sai na hora, sem protocolo nenhum — `executar_fase`
  // tolera a sessão falhar (é só a MARCAÇÃO em curso que interessa aqui),
  // igual a `testar-travas.mjs`.
  writeFileSync(join(base, 'ponte-trabalho.mjs'), 'process.exit(0)\n', 'utf8')
  const servidor = criarFerramentasArquiteta({
    // A lista crua, sem o observador Sonnet: estes testes medem as travas e o texto.
    observador: observadorCru,
    home: base,
    base,
    projeto: { apelido: 'teste-situacionais', pasta: base, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    situacionais,
    emitir: () => {},
    perguntar: perguntar ?? (async () => ({ texto: 'pode ir', aprovado: true })),
    avisar: () => {}
  })
  const chamar = comSpecAprovada(base, async (nome, args = {}) =>
    (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text)
  return { base, chamar, limpar: () => rmSync(base, { recursive: true, force: true }) }
}

/**
 * Laboratório COM git de verdade — `origin` bare com `master`/`develop`,
 * clone (a pasta do projeto) e `.IA/environment/ambientes.json`. Precisa
 * disto para `arquiteta:paralela` (executar_fases mede árvore/HEAD) e
 * `arquiteta:consolidacao-pendencia` (git status/rev-list de verdade). Mesmo
 * molde de `laboratorioGit()` em `testar-travas.mjs`, com o stub do executor
 * somado (aquele arquivo nunca precisou dele).
 */
function laboratorioGit({ situacionais = SENTINELA, perguntar } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-situacionais-git-'))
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
  // `.IA/` ignorada de propósito — a mesma razão de sempre (caminhosInvisiveisAoGit).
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
        homologacao: { host: 'dkt-homolog', pasta: '/home/deploy/dkt', branchBase: 'develop' },
        producao: { host: 'dkt-producao', pasta: '/home/deploy/dkt', branchBase: 'master' }
      },
      null,
      2
    ),
    'utf8'
  )

  writeFileSync(join(raiz, 'ponte-trabalho.mjs'), 'process.exit(0)\n', 'utf8')

  const servidor = criarFerramentasArquiteta({
    // A lista crua, sem o observador Sonnet: estes testes medem as travas e o texto.
    observador: observadorCru,
    home: raiz,
    base: raiz,
    projeto: { apelido: 'teste-situacionais-git', pasta: pastaProjeto, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    situacionais,
    emitir: () => {},
    perguntar: perguntar ?? (async () => ({ texto: 'pode ir', aprovado: true })),
    avisar: () => {}
  })
  const chamar = comSpecAprovada(raiz, async (nome, args = {}) =>
    (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text)
  return { raiz, pastaProjeto, chamar, git, limpar: () => rmSync(raiz, { recursive: true, force: true }) }
}

// ==================================================================== 1
async function parteHomolog() {
  console.log('\n1) arquiteta:homolog — anexado por ambiente OU por texto, uma vez por atividade, nunca à toa')
  const s = SENTINELA['arquiteta:homolog']

  // 1a — ambiente declarado: anexa na ABERTURA, mesmo sem palavra nenhuma no título/objetivo.
  // Precisa de `laboratorioGit()` (não do `laboratorio()` simples): `ambiente`
  // só é aceito quando `.IA/environment/ambientes.json` existe e o declara.
  {
    const lab = laboratorioGit()
    try {
      const abertura = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
        titulo: 'Corrigir X',
        objetivo: 'consertar um comportamento estranho no cadastro',
        ambiente: 'producao'
      })
      ok('1a. ambiente declarado anexa a sentinela na abertura', abertura.includes(s), abertura)

      const registro = await lab.chamar('registrar_atividade', {
        secao: 'Decisão',
        texto: 'seguindo com o plano de correção em produção'
      })
      ok('1a. não repete numa registrar_atividade seguinte (mesma atividade, já avisada)', !registro.includes(s), registro)
    } finally {
      lab.limpar()
    }
  }

  // 1b — sem ambiente, mas o texto do título/objetivo menciona homologação: anexa na abertura mesmo assim.
  {
    const lab = laboratorio()
    try {
      const abertura = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
        titulo: 'Investigar erro visto em homologação',
        objetivo: 'entender por que o relatório trava em homologação'
      })
      ok('1b. menção a "homologação" no título/objetivo anexa, mesmo sem `ambiente`', abertura.includes(s), abertura)
    } finally {
      lab.limpar()
    }
  }

  // 1c — sem ambiente e sem menção na abertura: nada anexado; a menção chega só depois, em registrar_atividade.
  {
    const lab = laboratorio()
    try {
      const abertura = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
        titulo: 'Ajustar layout do formulário',
        objetivo: 'melhorar o espaçamento dos campos do formulário de cadastro'
      })
      ok('1c. sem ambiente e sem menção, a abertura NÃO anexa', !abertura.includes(s), abertura)

      const registro1 = await lab.chamar('registrar_atividade', {
        secao: 'SPEC',
        texto: 'o problema também aparece em produção quando o campo está vazio'
      })
      ok('1c. a menção tardia (em registrar_atividade) anexa a sentinela', registro1.includes(s), registro1)

      const registro2 = await lab.chamar('registrar_atividade', {
        secao: 'Decisão',
        texto: 'confirmado: o mesmo bug aparece em produção também'
      })
      ok('1c. uma segunda menção NÃO repete (já avisada nesta atividade)', !registro2.includes(s), registro2)
    } finally {
      lab.limpar()
    }
  }

  // 1d — atividade comum, sem homolog/produção em lugar nenhum: nunca anexa.
  {
    const lab = laboratorio()
    try {
      const abertura = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
        titulo: 'Adicionar botão de exportar',
        objetivo: 'exportar a listagem para CSV'
      })
      const registro = await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: 'CSV com as colunas atuais' })
      ok('1d. atividade sem qualquer menção não anexa em nenhum dos dois pontos', !abertura.includes(s) && !registro.includes(s), `${abertura}\n---\n${registro}`)
    } finally {
      lab.limpar()
    }
  }
}

// ==================================================================== 2
async function parteParalela() {
  console.log('\n2) arquiteta:paralela — anexado só em executar_fases, uma vez por atividade')
  const s = SENTINELA['arquiteta:paralela']
  const lab = laboratorioGit()
  try {
    // Porte grande: desde o teto 2/3/5 do FLUXO-V3 (30/10), 4 fases de código não cabem no porte médio.
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'grande',
      titulo: 'Trabalho com fases independentes',
      objetivo: 'provar a sentinela de paralela sem abrir sessão de modelo'
    })
    await lab.chamar('definir_fases', {
      fases: [
        fase('fase A', 'nada a testar, é teste seco'),
        fase('fase B', 'nada a testar, é teste seco'),
        fase('fase C', 'nada a testar, é teste seco'),
        fase('fase D', 'nada a testar, é teste seco')
      ],
      ...PLANO_PRONTO
    })
    await lab.chamar('aprovar_plano', { resumo: 'plano com quatro fases independentes', decisoes: 'nada' })

    const serie = await lab.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
    ok('2a. executar_fase (série) NÃO anexa a sentinela', !serie.includes(s), serie)

    const primeiraLeva = await lab.chamar('executar_fases', { numeros: [2, 3] })
    ok('2b. a primeira leva de executar_fases anexa a sentinela', primeiraLeva.includes(s), primeiraLeva)

    // Para uma SEGUNDA leva independente precisa de duas fases pendentes de
    // novo: a fase D nunca foi tocada, e a fase A (executar_fase serial, a
    // sessão falhou) fica reprovada — volta para pendente — para servir de par.
    await lab.chamar('marcar_fase', {
      numero: 1,
      resultado: 'falhou',
      evidencia: 'sessão não rodou (stub), é teste seco',
      achados: 'nada'
    })
    const segundaLeva = await lab.chamar('executar_fases', { numeros: [1, 4] })
    ok('2c. uma segunda leva de executar_fases NÃO repete a sentinela (mesma atividade)', !segundaLeva.includes(s), segundaLeva)
  } finally {
    lab.limpar()
  }
}

// ==================================================================== 3
async function parteGateRecusa() {
  console.log('\n3) arquiteta:gate-recusa — anexado só quando o Jean recusa o plano, uma vez por atividade')
  const s = SENTINELA['arquiteta:gate-recusa']

  // 3a — aprova de primeira: nunca anexa.
  {
    const lab = laboratorio()
    try {
      await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Tarefa simples', objetivo: 'fazer algo direto' })
      await lab.chamar('definir_fases', { fases: [fase('única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })
      const aprovado = await lab.chamar('aprovar_plano', { resumo: 'plano simples, sem nada de especial', decisoes: 'nada' })
      ok('3a. aprovação de primeira não anexa a sentinela', !aprovado.includes(s), aprovado)
    } finally {
      lab.limpar()
    }
  }

  // 3b — recusa, recusa de novo, depois aprova: sentinela só na PRIMEIRA recusa.
  {
    const respostas = [
      { texto: 'não gostei do corte, refaça', aprovado: false },
      { texto: 'ainda não, falta um teste', aprovado: false },
      { texto: 'agora sim', aprovado: true }
    ]
    const lab = laboratorio({ perguntar: async () => respostas.shift() })
    try {
      await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Tarefa discutida', objetivo: 'algo que o Jean vai questionar' })
      await lab.chamar('definir_fases', { fases: [fase('única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })

      const primeiraRecusa = await lab.chamar('aprovar_plano', { resumo: 'plano v1, primeira versão apresentada', decisoes: 'nada' })
      ok('3b. a primeira recusa anexa a sentinela', primeiraRecusa.includes(s), primeiraRecusa)

      const segundaRecusa = await lab.chamar('aprovar_plano', { resumo: 'plano v2, segunda versão apresentada', decisoes: 'nada' })
      ok('3b. a segunda recusa NÃO repete (mesma atividade, já avisada)', !segundaRecusa.includes(s), segundaRecusa)

      const aprovacaoFinal = await lab.chamar('aprovar_plano', { resumo: 'plano v3, terceira versão apresentada', decisoes: 'nada' })
      ok('3b. a aprovação final também não carrega a sentinela', !aprovacaoFinal.includes(s), aprovacaoFinal)
    } finally {
      lab.limpar()
    }
  }
}

// ==================================================================== 4
async function parteConsolidacaoPendencia() {
  console.log('\n4) arquiteta:consolidacao-pendencia — observar_projeto e concluir_atividade, medido, não presumido')
  const s = SENTINELA['arquiteta:consolidacao-pendencia']
  const temSh = binShDisponivel()

  // 4a — observar_projeto: git status vazio anexa; comando qualquer não fala de git status.
  if (!temSh) {
    pular('4a. observar_projeto (git status vazio)', 'sem /bin/sh nesta máquina — a arquiteta só roda observar_projeto de verdade na VPS Linux')
  } else {
    const lab = laboratorioGit()
    try {
      await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Checando o git', objetivo: 'só observar o projeto' })

      const catQualquer = await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['cat README.md'] })
      ok('4a. um comando que não é git status não anexa nada', !catQualquer.includes(s), catQualquer)

      const statusVazio = await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
      ok('4a. git status --short sem saída anexa a sentinela', statusVazio.includes(s), statusVazio)

      const statusDeNovo = await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
      ok('4a. uma segunda checagem vazia NÃO repete (mesma atividade)', !statusDeNovo.includes(s), statusDeNovo)
    } finally {
      lab.limpar()
    }
  }

  // 4b — observar_projeto: árvore com mudança de verdade não anexa (git status não está vazio).
  if (!temSh) {
    pular('4b. observar_projeto (git status com mudança)', 'sem /bin/sh nesta máquina')
  } else {
    const lab = laboratorioGit()
    try {
      await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Trabalho de verdade', objetivo: 'mudar um arquivo de verdade' })
      writeFileSync(join(lab.pastaProjeto, 'novo.txt'), 'conteúdo novo\n', 'utf8')
      const status = await lab.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
      ok('4b. git status COM saída não anexa a sentinela', !status.includes(s), status)
    } finally {
      lab.limpar()
    }
  }

  // 4c — observar_projeto: caminho explícito (depois de "--") invisível ao git anexa,
  // mesmo com a saída do comando não-vazia (outro caminho, visível, aparece nela) —
  // é a reutilização de caminhosInvisiveisAoGit, e não o atalho do caso vazio.
  if (!temSh) {
    pular('4c. observar_projeto (caminho invisível via caminhosInvisiveisAoGit)', 'sem /bin/sh nesta máquina')
  } else {
    const lab = laboratorioGit()
    try {
      await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Caminho cego', objetivo: 'checar caminho ignorado pelo git' })
      mkdirSync(join(lab.pastaProjeto, 'notas'), { recursive: true })
      writeFileSync(join(lab.pastaProjeto, 'notas', 'visivel.txt'), 'isto o git enxerga\n', 'utf8')
      writeFileSync(join(lab.pastaProjeto, '.IA', 'invisivel.txt'), 'isto o git NÃO enxerga (.IA ignorada)\n', 'utf8')

      const status = await lab.chamar('observar_projeto', {
        objetivo: 'evidência do teste', comandos: ['git status --short -- notas/visivel.txt .IA/invisivel.txt']
      })
      ok(
        '4c. a saída do comando NÃO está vazia (o caminho visível aparece nela)',
        /notas\/visivel\.txt/.test(status),
        status
      )
      ok('4c. mesmo assim, a sentinela é anexada (caminho invisível medido)', status.includes(s), status)
    } finally {
      lab.limpar()
    }
  }

  // 4d — concluir_atividade COM branch de ambiente: sem commit novo na branch, anexa;
  // com um commit de verdade em cima da branch, não anexa.
  {
    const labSemCommit = laboratorioGit()
    try {
      await labSemCommit.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
        titulo: 'Corrigir W visto em produção',
        objetivo: 'consertar o que quebrou em produção',
        ambiente: 'producao'
      })
      await labSemCommit.chamar('definir_fases', { fases: [fase('única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })
      await labSemCommit.chamar('aprovar_plano', { resumo: 'plano de teste seco — nenhuma fase faz nada', decisoes: 'nada' })
      await labSemCommit.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
      const obsSemCommit = await labSemCommit.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
      // O git status do observar_projeto roda por /bin/sh: no Windows ele nem roda, e a seção não sai ali.
      if (temSh) ok('4d. observar_projeto com a árvore limpa e nada commitado na branch anexa a sentinela', obsSemCommit.includes(s), obsSemCommit)
      await labSemCommit.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'nada a fazer mesmo, é teste seco', achados: 'nada' })

      const semNadaParaCommitar = await labSemCommit.chamar('concluir_atividade', {
        resultado: 'nada mudou de fato, era só verificação',
        consolidacao: 'nada para commitar — a investigação não exigiu mudança nenhuma',
        // G.24 §3.C: campo obrigatório desde esta etapa.
        nao_confirmado: 'nada'
      })
      ok('4d. sem commit novo na branch, concluir_atividade anexa a sentinela (mesmo depois do observar ter anexado: a vez da conclusão é dela)', semNadaParaCommitar.includes(s), semNadaParaCommitar)
    } finally {
      labSemCommit.limpar()
    }

    const labComCommit = laboratorioGit()
    try {
      await labComCommit.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio',
        titulo: 'Corrigir V visto em produção',
        objetivo: 'consertar o que quebrou em produção',
        ambiente: 'producao'
      })
      await labComCommit.chamar('definir_fases', { fases: [fase('única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })
      await labComCommit.chamar('aprovar_plano', { resumo: 'plano de teste seco — nenhuma fase faz nada', decisoes: 'nada' })
      await labComCommit.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
      // Simula o trabalho real de uma fase: um commit de verdade em cima da
      // branch da atividade (a sessão do executor é stub, então isto é feito
      // pelo próprio teste, como o executor faria).
      writeFileSync(join(labComCommit.pastaProjeto, 'corrigido.txt'), 'a correção\n', 'utf8')
      labComCommit.git(['add', '.'])
      labComCommit.git(['commit', '-m', 'a correção de verdade'])
      const obsDepoisDoCommit = await labComCommit.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
      // 07/11: árvore limpa logo depois de um commit de verdade é o normal — antes a seção saía aqui (na VPS; no Windows o git status nem rodava).
      ok('4d. observar_projeto logo depois de um commit de verdade na branch NÃO anexa a sentinela', !obsDepoisDoCommit.includes(s), obsDepoisDoCommit)
      await labComCommit.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'arquivo corrigido.txt criado e commitado', achados: 'nada' })

      const comCommit = await labComCommit.chamar('concluir_atividade', {
        resultado: 'a correção foi aplicada e commitada',
        consolidacao: 'commitado em "a correção de verdade"',
        // G.24 §3.C: campo obrigatório desde esta etapa.
        nao_confirmado: 'nada'
      })
      ok('4d. com commit novo na branch, concluir_atividade NÃO anexa a sentinela', !comCommit.includes(s), comCommit)
    } finally {
      labComCommit.limpar()
    }
  }

  // 4e — concluir_atividade SEM ambiente (sem branch isolada): cai no fallback
  // de árvore limpa. Limpa (nada pendente) anexa; suja (mudança real, não
  // commitada — cenário que a própria atividade não deveria fechar assim,
  // mas a MEDIÇÃO é sobre o que o git mostra, não sobre o que deveria
  // acontecer) não anexa.
  {
    const labLimpo = laboratorioGit()
    try {
      await labLimpo.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Tarefa comum limpa', objetivo: 'trabalho qualquer, sem ambiente' })
      await labLimpo.chamar('definir_fases', { fases: [fase('única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })
      await labLimpo.chamar('aprovar_plano', { resumo: 'plano de teste seco — nenhuma fase faz nada', decisoes: 'nada' })
      await labLimpo.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
      await labLimpo.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
      await labLimpo.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'nada mudou, é teste seco', achados: 'nada' })

      const semAmbienteLimpo = await labLimpo.chamar('concluir_atividade', {
        resultado: 'nada versionável mudou',
        consolidacao: 'nada para commitar',
        // G.24 §3.C: campo obrigatório desde esta etapa.
        nao_confirmado: 'nada'
      })
      ok('4e. sem ambiente e árvore limpa, concluir_atividade anexa a sentinela', semAmbienteLimpo.includes(s), semAmbienteLimpo)
    } finally {
      labLimpo.limpar()
    }

    const labSujo = laboratorioGit()
    try {
      await labSujo.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Tarefa comum suja', objetivo: 'trabalho qualquer, sem ambiente' })
      await labSujo.chamar('definir_fases', { fases: [fase('única', 'nada a testar, é teste seco')], ...PLANO_PRONTO })
      await labSujo.chamar('aprovar_plano', { resumo: 'plano de teste seco — nenhuma fase faz nada', decisoes: 'nada' })
      await labSujo.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
      writeFileSync(join(labSujo.pastaProjeto, 'esquecido.txt'), 'mudança real, não commitada\n', 'utf8')
      await labSujo.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'] })
      await labSujo.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'arquivo esquecido.txt criado (evidência do teste)', achados: 'nada' })

      const semAmbienteSujo = await labSujo.chamar('concluir_atividade', {
        resultado: 'o arquivo esquecido.txt foi criado',
        consolidacao: 'ainda não commitei — teste seco, sem commit de propósito',
        // G.24 §3.C: campo obrigatório desde esta etapa.
        nao_confirmado: 'nada'
      })
      ok('4e. sem ambiente e árvore suja, concluir_atividade NÃO anexa a sentinela', !semAmbienteSujo.includes(s), semAmbienteSujo)
    } finally {
      labSujo.limpar()
    }
  }
}

// ==================================================================== 5
/**
 * As chaves REAIS que `situacionais` pode carregar — lidas do bundle da
 * metodologia, nunca digitadas à mão aqui (mesmo raciocínio de
 * `testar-metodologia.mjs`): se `TITULOS_SITUACIONAIS_ARQUITETA` ganhar uma
 * quinta entrada, ela aparece aqui sozinha, sem precisar tocar neste arquivo.
 */
function chavesReaisDeSituacionais() {
  const raiz = mkdtempSync(join(tmpdir(), 'situacionais-cobertura-'))
  const sementeDir = join(raiz, 'semente')
  const vivoDir = join(raiz, 'vivo')
  mkdirSync(sementeDir, { recursive: true })
  const secao = (titulo) => (titulo ? `\n\n### ${titulo}\n\nconteúdo qualquer — só para a seção existir.` : '')
  const md =
    '# Metodologia FALSA (fixture só para enumerar as chaves de `situacionais`)\n\n' +
    '## Contrato da arquiteta\n\nRegra sempre da arquiteta.' +
    Object.values(TITULOS_SITUACIONAIS_ARQUITETA).map(secao).join('') +
    '\n\n## Contrato do executor\n\nRegra sempre do executor.' +
    secao(TITULO_SITUACIONAL_EXECUTOR) +
    '\n\n## Contrato do revisor\n\nRegra sempre do revisor.' +
    secao(TITULO_SITUACIONAL_REVISOR) +
    '\n'
  writeFileSync(join(sementeDir, ARQUIVO_METODOLOGIA), md, 'utf8')
  const m = carregarContratos(vivoDir, sementeDir)
  rmSync(raiz, { recursive: true, force: true })
  return Object.keys(m.situacionais)
}

async function parteCobertura() {
  console.log('\n5) prova de cobertura — toda chave real de `situacionais` tem consumidor em arquiteta.ts')
  const chavesReais = chavesReaisDeSituacionais()
  ok('as chaves de hoje foram lidas do bundle (pelo menos as 6 conhecidas)', chavesReais.length >= 6, chavesReais.join(', '))

  // 15/11 (foco 7.1): aprovar_spec e aprovar_plano moram em agentes/ferramentas-*.ts; o consumidor se procura nos três arquivos.
  const fonte = ['src/main/arquiteta.ts', 'src/main/agentes/ferramentas-spec.ts', 'src/main/agentes/ferramentas-plano.ts'].map((f) => readFileSync(join(process.cwd(), f), 'utf8')).join('\n')
  const re = /\b(?:anexarSituacional|comSituacional)\(\s*[^,]+,\s*'([^']+)'/g
  const consumidas = new Set()
  let m
  while ((m = re.exec(fonte))) consumidas.add(m[1])

  for (const chave of chavesReais) {
    ok(
      `situacionais['${chave}'] tem consumidor (anexarSituacional/comSituacional) em arquiteta.ts`,
      consumidas.has(chave),
      `chaves com consumidor encontradas: ${[...consumidas].join(', ') || '(nenhuma)'}`
    )
  }
}

console.log('Teste seco de quem consome as seções situacionais da arquiteta (nenhuma sessão de modelo é aberta)')
await parteHomolog()
await parteParalela()
await parteGateRecusa()
await parteConsolidacaoPendencia()
await parteCobertura()
console.log(`\n${falhas ? `✗ ${falhas} falha(s)` : '✓ tudo passou'}`)
process.exit(falhas ? 1 : 0)
