#!/usr/bin/env node
/**
 * TESTE SECO do G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — "Assumir = a
 * mesma sessão da Arquiteta, no terminal embutido".
 *
 * Seco: nenhum SSH de verdade (mesmo molde de `testar-gate-do-plano.mjs` —
 * `TrabalhoService` bundlado com esbuild, `ssh2` externo, `servicoSsh`
 * dublê). A ÚNICA exceção é a última parte da seção 4 (`devolver` chamando
 * `entregarAArquiteta` de verdade): `seguirArquivo` (o `tail -F` do
 * acompanhamento) ainda usa `spawn('ssh', …)` cru, não o `servicoSsh`
 * injetável (G.15 §6, item deixado de fora daquela rodada) — com um host
 * que não existe, o `ssh` real falha sozinho em segundo plano (nunca
 * aguardado por quem chama, "quem entrega não espera") e o `process.exit`
 * no fim deste arquivo o mata de qualquer jeito. Nenhuma ida à VPS de
 * verdade acontece em lugar nenhum deste arquivo.
 *
 * O que prova, em ordem:
 *  1. `construirComandoAssumir` — escape de aspa simples na pasta, UUID
 *     válido/inválido, sessão vazia.
 *  2. `TrabalhoService.comandoAssumir` — apelido não registrado, sem
 *     sessão da arquiteta conhecida (nem em memória nem no registro), com
 *     sessão só no registro (persistida), e com sessão em memória (mais
 *     recente, alimentada por `case 'sessao'` via `tratarLinha`) tendo
 *     PRIORIDADE sobre o registro — e persistindo no registro também.
 *  3. `esperarSessaoSair` isolado — sai na hora quando a sessão já morreu;
 *     devolve `false` sem matar nada quando o teto bate e ela persiste.
 *  4. `assumir`/`devolver`, a máquina de estados inteira: projeto não
 *     registrado, sem sessão conhecida (item 2d — nada abre), a pausa bem
 *     sucedida (sentinela + sai sozinha, sem `tmux kill-session`), o
 *     marcador escrito, `assumir-pronto` com o `sessaoId`, `atividades`
 *     reemitida com `assumida: true`; `devolver` sem nunca ter assumido
 *     (no-op); `devolver` de verdade: `/exit` no terminal (dublê), o
 *     marcador apagado, a arquiteta relançada (`entregarAArquiteta`), o
 *     Set `assumidas` esvaziado e `devolvido` emitido. E o caso em que a
 *     sessão NÃO sai sozinha: `tmux kill-session` só daquela chave.
 *
 * Rode com `npm run test:assumir`.
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { dirname, join } from 'path'
import { pathToFileURL, fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
// DENTRO de node_modules/ — mesmo motivo de testar-gate-do-plano.mjs/
// testar-aviso-direto.mjs: o bundle ESM precisa resolver `ssh2` como pacote
// externo em tempo de execução, e um tmp fora da árvore do projeto nunca
// encontraria `node_modules/ssh2`.
const tmp = mkdtempSync(join(RAIZ, 'node_modules', '.tmp-assumir-'))
const bundle = join(tmp, 'trabalho.mjs')

execFileSync(
  'npx',
  [
    'esbuild',
    join(RAIZ, 'src/main/trabalho.ts'),
    '--bundle',
    '--format=esm',
    '--platform=node',
    '--external:ssh2',
    `--outfile=${bundle}`
  ],
  { stdio: 'pipe', shell: process.platform === 'win32' }
)

const { TrabalhoService, construirComandoAssumir, escaparAspaSimples } = await import(
  pathToFileURL(bundle).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

const UUID_A = 'aeb82a7d-1c41-4745-ae89-2a9bd58f25e6'
const UUID_B = 'bbbbbbbb-1c41-4745-ae89-2a9bd58f25e6'

// =============================================================================
console.log('\n1. construirComandoAssumir — escape de aspa, UUID válido/inválido')
// =============================================================================
{
  ok(
    construirComandoAssumir('/home/jean/projetos/dkt', UUID_A) ===
      `cd '/home/jean/projetos/dkt' && claude --resume '${UUID_A}'; exec bash -l`,
    'monta o comando exato: cd na pasta, claude --resume, exec bash -l'
  )

  const comAspa = construirComandoAssumir("/home/jean/o's projeto", UUID_A)
  ok(
    comAspa === `cd '/home/jean/o'\\''s projeto' && claude --resume '${UUID_A}'; exec bash -l`,
    'pasta com aspa simples embutida: escapada no padrão POSIX (a mesma régua de escaparAspaSimples)'
  )
  ok(
    comAspa.includes(escaparAspaSimples("o's projeto")),
    'usa a MESMA função de escape que o resto do arquivo (nunca reimplementa)'
  )

  for (const invalido of [
    'não-é-uuid',
    '',
    'aeb82a7d-1c41-4745-ae89', // curto demais
    `${UUID_A}; rm -rf /`, // injeção de shell tentando colar depois do uuid
    null,
    undefined
  ]) {
    ok(
      construirComandoAssumir('/home/jean/x', invalido) === null,
      `sessão inválida (${JSON.stringify(invalido)}): comando null, nunca monta com texto cru`
    )
  }
}

// --- Dublês compartilhados pelas seções 2-4 ---

/** Um `servicoSsh` fake — inspeciona o SCRIPT (nunca `entrada`, pelo mesmo motivo do arquivo de verdade: `entrada` pode carregar segredo) para decidir a resposta. `estado` é mutável entre chamadas — é o que simula "a sessão saiu depois do sentinela". */
function criarServicoSsh(estado = {}) {
  const chamadas = []
  const base = {
    viva: false,
    tentativasAteMorrer: 1, // depois de quantas checagens de "echo VIVA" ela passa a responder MORTA
    ...estado
  }
  let checagens = 0
  return {
    chamadas,
    async executar(host, script, opts = {}) {
      chamadas.push({ host, script, entrada: opts.entrada, timeoutMs: opts.timeoutMs })
      // Mais específico primeiro: o prep de `executarDestacado` (usado por
      // `entregarAArquiteta`) também contém a string "tmux has-session" (no
      // check de OCUPADO) — teria que ser distinguido de `sessaoViva` pela
      // presença de "tmux new-session", então ele é checado ANTES.
      if (script.includes('tmux new-session')) {
        base.relancado = true
        base.ultimoScriptRelancamento = script
        return { stdout: 'OK\n', stderr: '', codigo: 0 }
      }
      if (script.includes('echo VIVA')) {
        checagens++
        const vivaAgora = base.viva && checagens <= base.tentativasAteMorrer
        return { stdout: vivaAgora ? 'VIVA\n' : 'MORTA\n', stderr: '', codigo: 0 }
      }
      if (script.includes('tmux kill-session')) {
        base.matouSessao = true
        base.viva = false
        return { stdout: '', stderr: '', codigo: 0 }
      }
      if (script.includes('.assumida') && script.includes('cat >')) {
        base.marcador = opts.entrada
        return { stdout: '', stderr: '', codigo: 0 }
      }
      if (script.includes('.assumida') && script.includes('rm -f')) {
        base.marcadorApagado = true
        base.marcador = null
        return { stdout: '', stderr: '', codigo: 0 }
      }
      if (script.includes('.interromper') && script.includes('touch')) {
        base.pediuParada = true
        return { stdout: '', stderr: '', codigo: 0 }
      }
      return { stdout: '', stderr: '', codigo: 0 }
    },
    estado: base
  }
}

/** Registro de projetos fake — em memória, mesmo formato de `ProjetosService`. */
function criarProjetos(lista = []) {
  const mapa = new Map(lista.map((p) => [p.apelido, { ...p }]))
  const chamadasAtualizarSessaoArquiteta = []
  return {
    mapa,
    chamadasAtualizarSessaoArquiteta,
    listar: () => [...mapa.values()],
    obter: (apelido) => mapa.get(apelido) ?? null,
    atualizarSessao: (apelido, sessaoId) => {
      const p = mapa.get(apelido)
      if (p) p.sessaoId = sessaoId
    },
    atualizarSessaoArquiteta: (apelido, sessaoArquitetaId) => {
      chamadasAtualizarSessaoArquiteta.push({ apelido, sessaoArquitetaId })
      const p = mapa.get(apelido)
      if (p) p.sessaoArquitetaId = sessaoArquitetaId
    }
  }
}

function montarServico({ projetosLista = [], terminalVps } = {}) {
  const emitidos = []
  const logado = []
  const servicoSsh = criarServicoSsh()
  const projetos = criarProjetos(projetosLista)
  const svc = new TrabalhoService({
    raizProjeto: RAIZ,
    log: { write: (event, dados) => logado.push({ event, ...dados }) },
    projetos,
    emit: (evt) => emitidos.push(evt),
    lixeira: { guardar: () => {} },
    servicoSsh,
    terminalVps
  })
  return { svc, emitidos, logado, servicoSsh, projetos }
}

// =============================================================================
console.log('\n2. TrabalhoService.comandoAssumir — registro, memória e prioridade')
// =============================================================================
{
  const { svc, projetos } = montarServico({
    projetosLista: [{ apelido: 'dkt', host: 'mikoshi', pasta: '/home/jean/projetos/dkt' }]
  })

  ok(svc.comandoAssumir('nao-existe') === null, 'apelido não registrado: null')
  ok(svc.comandoAssumir('dkt') === null, 'registrado, sem sessão da arquiteta em lugar nenhum: null')

  projetos.mapa.get('dkt').sessaoArquitetaId = UUID_A
  ok(
    svc.comandoAssumir('dkt') === construirComandoAssumir('/home/jean/projetos/dkt', UUID_A),
    'com sessão SÓ no registro (persistida): usa ela'
  )

  // `case 'sessao'` do canal arquiteta, via tratarLinha — o caminho quente
  // (mesma técnica de bracket-access de testar-gate-do-plano.mjs).
  const projeto = projetos.obter('dkt')
  const LINHA_SESSAO = JSON.stringify({ event: 'sessao', sessionId: UUID_B, modelo: 'claude-opus-5' })
  const fimMudo = { concluir: () => {}, abortar: () => {} }
  await svc['tratarLinha'](projeto, 'arquiteta', LINHA_SESSAO, null, fimMudo)

  ok(
    svc.comandoAssumir('dkt') === construirComandoAssumir('/home/jean/projetos/dkt', UUID_B),
    'depois de "sessao" (memória): a MAIS RECENTE tem prioridade sobre o registro'
  )
  ok(
    projetos.mapa.get('dkt').sessaoArquitetaId === UUID_B,
    'e o registro foi atualizado em paralelo (sobrevive a reabrir o app)'
  )
  ok(
    projetos.chamadasAtualizarSessaoArquiteta.some((c) => c.apelido === 'dkt' && c.sessaoArquitetaId === UUID_B),
    'atualizarSessaoArquiteta foi chamado com o id novo'
  )
  ok(
    svc['sessoesArquiteta'].get('dkt') === UUID_B,
    'o mapa em memória (sessoesArquiteta) guarda o mesmo id'
  )
}

// =============================================================================
console.log('\n3. esperarSessaoSair isolado (bracket-access — sem esperar 10s de verdade)')
// =============================================================================
{
  const projeto = { apelido: 'dkt', host: 'mikoshi', pasta: '/home/jean/projetos/dkt' }

  {
    const { svc, servicoSsh } = montarServico()
    servicoSsh.estado.viva = false
    const saiu = await svc['esperarSessaoSair'](projeto, 'arq-dkt', 5000)
    ok(saiu === true, 'já morta na primeira checagem: sai na hora, true')
  }
  {
    // teto de 300ms, passo interno de 1000ms fixo → UMA tentativa só (Math.ceil(300/1000)=1),
    // então este teste espera ~1s de verdade — não os 10s do `assumir()` real.
    const { svc, servicoSsh } = montarServico()
    servicoSsh.estado.viva = true
    servicoSsh.estado.tentativasAteMorrer = Infinity // nunca morre
    const inicio = Date.now()
    const saiu = await svc['esperarSessaoSair'](projeto, 'arq-dkt', 300)
    ok(saiu === false, 'continua viva além do teto: devolve false (quem chama decide matar)')
    ok(Date.now() - inicio < 3000, 'não ficou preso além de um passo — o teto foi respeitado')
  }
}

// =============================================================================
console.log('\n4. assumir/devolver — a máquina de estados inteira')
// =============================================================================
{
  console.log('  4a) projeto não registrado')
  {
    const { svc, emitidos } = montarServico()
    await svc.assumir('fantasma')
    const pronto = emitidos.find((e) => e.kind === 'assumir-pronto')
    ok(!!pronto && !!pronto.erro && pronto.sessaoId === undefined, 'assumir-pronto com erro, sem sessaoId')
    ok(
      emitidos.some((e) => e.kind === 'aviso' && e.tipo === 'erro'),
      'e um aviso tipo erro no card AVISOS'
    )
  }

  console.log('  4b) sem sessão da arquiteta conhecida (item 2d) — nada abre')
  {
    const { svc, emitidos, servicoSsh } = montarServico({
      projetosLista: [{ apelido: 'dkt', host: 'mikoshi', pasta: '/home/jean/projetos/dkt' }]
    })
    await svc.assumir('dkt')
    const pronto = emitidos.find((e) => e.kind === 'assumir-pronto')
    ok(!!pronto && pronto.erro === 'ainda não sei a sessão da arquiteta deste projeto', 'erro específico do item 2d')
    ok(servicoSsh.chamadas.length === 0, 'nenhuma ida à VPS — "não abre nada" é literal')
    ok(svc['assumidas'].has('dkt') === false, 'não marcou como assumida')
  }

  console.log('  4c) sessão viva, pausa com sucesso (sai sozinha, sem kill-session)')
  {
    const { svc, emitidos, servicoSsh } = montarServico({
      projetosLista: [
        { apelido: 'dkt', host: 'mikoshi', pasta: '/home/jean/projetos/dkt', sessaoArquitetaId: UUID_A }
      ]
    })
    servicoSsh.estado.viva = true
    servicoSsh.estado.tentativasAteMorrer = 1 // a checagem de dentro de esperarSessaoSair já vê MORTA
    // Uma atividade viva de mentira, para provar que `emitirAtividades`
    // carimba `assumida: true` nela — sem uma entrada aqui, a lista
    // emitida fica vazia e o carimbo não tem onde aparecer.
    svc['atividadesVivas'] = new Map([
      ['dkt', { projeto: 'dkt', titulo: 'Atividade de teste', estado: 'executando', fases: [] }]
    ])

    await svc.assumir('dkt')

    ok(servicoSsh.estado.pediuParada === true, 'pediu a parada (o sentinela de interromper, não kill direto)')
    ok(!servicoSsh.estado.matouSessao, 'não precisou de tmux kill-session — ela saiu sozinha')
    ok(
      servicoSsh.estado.marcador && JSON.parse(servicoSsh.estado.marcador).por === 'jean',
      'o marcador .assumida foi escrito, com { em, por: "jean" }'
    )
    ok(svc['assumidas'].has('dkt') === true, 'apelido entrou no Set assumidas')

    const pronto = emitidos.find((e) => e.kind === 'assumir-pronto')
    ok(
      !!pronto && !pronto.erro && pronto.sessaoId === UUID_A,
      'assumir-pronto sem erro, com o sessaoId certo'
    )

    const ultimaLista = emitidos.filter((e) => e.kind === 'atividades').pop()
    ok(
      !!ultimaLista && ultimaLista.lista.find((a) => a.projeto === 'dkt')?.assumida === true,
      'a atividade reemitida carrega assumida: true'
    )

    ok(
      emitidos.some((e) => e.kind === 'trabalho' && e.apelido === 'dkt' && e.item.tipo === 'texto'),
      'uma linha no espelho registrando o assumir'
    )
  }

  console.log('  4d) sessão viva, não sai a tempo → tmux kill-session só daquela chave')
  {
    const { svc, servicoSsh } = montarServico({
      projetosLista: [
        { apelido: 'dkt2', host: 'mikoshi', pasta: '/home/jean/projetos/dkt2', sessaoArquitetaId: UUID_A }
      ]
    })
    servicoSsh.estado.viva = true
    servicoSsh.estado.tentativasAteMorrer = 999 // nunca morre sozinha dentro do teto de 10s

    // Este é o único teste desta seção que espera de verdade — o teto de
    // `assumir()` é 10s fixos (a regra do §12), e é a única forma de provar
    // a ponta a ponta que o kill-session sai depois dele.
    await svc.assumir('dkt2')

    ok(servicoSsh.estado.matouSessao === true, 'depois do teto: tmux kill-session foi chamado')
    ok(svc['assumidas'].has('dkt2') === true, 'mesmo tendo matado a sessão, "assumida" segue marcada')
  }

  console.log('  4e) devolver sem nunca ter assumido — no-op protegido')
  {
    const { svc, emitidos, servicoSsh } = montarServico({
      projetosLista: [{ apelido: 'dkt', host: 'mikoshi', pasta: '/home/jean/projetos/dkt' }]
    })
    await svc.devolver('dkt')
    ok(servicoSsh.chamadas.length === 0, 'nenhuma ida à VPS')
    ok(!emitidos.some((e) => e.kind === 'devolvido'), 'não emitiu "devolvido" — não havia o que devolver')
  }

  console.log('  4f) devolver de verdade: /exit no terminal, marcador apagado, relançamento')
  {
    const escritos = []
    let vivoAgora = true
    const { svc, emitidos, servicoSsh } = montarServico({
      projetosLista: [
        {
          apelido: 'dkt3',
          // host que não existe — o `spawn('ssh', …)` real de `seguirArquivo`
          // (ver o comentário do topo do arquivo) falha sozinho, sem tocar
          // nenhuma máquina de verdade.
          host: 'host-de-teste-que-nao-existe-assumir',
          pasta: '/home/jean/projetos/dkt3',
          sessaoArquitetaId: UUID_A
        }
      ],
      terminalVps: {
        vivo: () => vivoAgora,
        escrever: (dados) => escritos.push(dados)
      }
    })
    servicoSsh.estado.viva = false // já não tinha ninguém rodando quando assumiu

    await svc.assumir('dkt3')
    ok(svc['assumidas'].has('dkt3') === true, 'assumida antes de devolver')

    // Pula a `garantirPonte` de verdade (SCP de bundles) — este teste prova
    // a MÁQUINA DE ESTADOS de `devolver`, não o deploy da ponte (fora do
    // território desta mudança; ver o comentário do topo do arquivo).
    svc['pontesGarantidas'].add('host-de-teste-que-nao-existe-assumir')

    await svc.devolver('dkt3')

    ok(escritos.some((d) => d === '/exit\n'), 'mandou "/exit\\n" para o terminal embutido')
    ok(servicoSsh.estado.marcadorApagado === true, 'o marcador .assumida foi apagado')
    ok(servicoSsh.estado.relancado === true, 'a arquiteta foi relançada (tmux new-session)')
    ok(
      typeof servicoSsh.estado.ultimoScriptRelancamento === 'string' &&
        servicoSsh.estado.ultimoScriptRelancamento.includes('arq-dkt3'),
      'relançada na MESMA chave (arq-dkt3), não uma sessão nova'
    )
    ok(svc['assumidas'].has('dkt3') === false, 'saiu do Set assumidas')
    ok(
      emitidos.some((e) => e.kind === 'devolvido' && e.apelido === 'dkt3'),
      'emitiu "devolvido"'
    )
  }
}

rmSync(tmp, { recursive: true, force: true })
console.log(falhas ? `\n${falhas} falha(s)` : '\n✓ tudo passou')
process.exit(falhas ? 1 : 0)
