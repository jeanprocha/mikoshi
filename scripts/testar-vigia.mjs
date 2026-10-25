#!/usr/bin/env node
/**
 * REGRESSÃO DO VIGIA (item 11 de docs/PONTOS-FRACOS-ARQUITETA.md).
 *
 * A §6.8 do G.8 dizia, sobre a suíte de evals: *"o que a suíte não cobre: o
 * vigia. Testá-lo exigiria o oposto do isolamento que os casos precisam — ele
 * varre `~/atividades/`, e é justamente de lá que os evals se escondem.
 * Continua provado por uso real, e não por regressão."*
 *
 * É a peça que mais roda sozinha (cron a cada 5 minutos) e a que age sem
 * ninguém olhando: retoma sessão morta, desiste depois de um teto, escreve
 * pergunta, bate pulso, avisa parada. Era também a única sem rede.
 *
 * O caminho para testá-la estava no próprio arquivo: **o vigia lê `HOME` do
 * ambiente**, e por isso é injetável de graça. Este script monta um HOME FALSO
 * na VPS, fabrica atividades dentro dele, roda o vigia DE VERDADE (o mesmo
 * `~/mikoshi-ponte/vigia.mjs` que o cron chama) e afirma o que ele escreveu no
 * disco. Nada é dublê a não ser o mundo em volta.
 *
 * A montagem é a mesma do `scripts/testar-avisos.mjs`, que já fazia isto para o
 * cenário de parada (HOME falso, tmux de mentira, tiques contados à mão) — este
 * script cobre os ramos que sobraram, e não é um segundo arnês:
 *
 *  1. atividade **viva** (tmux de pé) → bate pulso, e NÃO retoma;
 *  2. atividade **sem tmux**, fora da carência → retoma de verdade, reusando o
 *     `pedido.json` e limpando os sentinelas da vida anterior;
 *  3. retomadas estéreis até o **teto** → desiste e escreve `.pergunta.json` —
 *     e, com a pergunta no disco, para de retomar;
 *  4. atividade **registrada/concluída/cancelada** → ignorada, nada escrito;
 *  5. a **janela de carência** dos primeiros minutos depois de o
 *     `atividade.json` mudar → nada é tocado;
 *  6. o **ambiente mínimo do cron**: os mesmos dois ramos sob
 *     `env -i HOME=… PATH=/usr/bin:/bin`, que é como ele roda de verdade.
 *
 * O 6 é o que a pesquisa manda testar e o único que não dá para ver de olho:
 * *"a distância entre o seu shell interativo e o ambiente mínimo do cron é a
 * causa raiz da maioria das falhas de cron"* (Cronitor; a receita de
 * `env --ignore-environment` + `HOME` injetado no setup vem de TurnKey/BATS).
 * O vigia chama `tmux` pelo nome, sem caminho: se o PATH do cron não o
 * alcançasse, `tmuxVivo()` erraria para `false` e ele passaria a retomar
 * atividades que estão VIVAS — subindo sessão por cima de sessão, de
 * madrugada, sem ninguém olhando. A asserção do cenário 6 é exatamente essa: o
 * pulso continua saindo, a retomada continua não acontecendo.
 *
 * Seco como o `testar-avisos`: **nenhuma sessão de modelo é aberta**. O
 * `rodar-arquiteta.sh` do HOME falso é um script de duas linhas que só registra
 * que foi chamado — o que se mede aqui é a decisão do vigia, não o que a
 * arquiteta faria depois.
 *
 * Sem acesso ao `ssh mikoshi`, o script inteiro é PULADO (e diz que foi): o
 * vigia mora na VPS, e fingir que ele roda no Windows testaria outro programa.
 *
 * Rode com `npm run test:vigia`.
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const HOST = process.env.MIKOSHI_HOST || 'mikoshi'

/**
 * O HOME falso, e por que ele NÃO é o `~/.teste-vigia` do `testar-avisos`.
 *
 * Os dois scripts montam a mesma coisa e limpam com `rm -rf`. Compartilhar a
 * pasta faria um apagar o mundo do outro se rodassem juntos — e o modo de falha
 * seria um teste vermelho sem defeito nenhum no código, que é o pior tipo de
 * regressão que existe: a que ensina a ignorar a suíte.
 *
 * Fora de `~/atividades/` os dois estão, de propósito e pelo mesmo motivo: o
 * vigia DE VERDADE, que roda no cron desta mesma máquina a cada 5 minutos, não
 * pode enxergar nada disto.
 */
const RELATIVO = '.teste-vigia-regressao'
/** Quantas sessões de arquiteta o vigia deixa de pé ao mesmo tempo — o `TETO_SESSOES` dele. */
const TETO_SESSOES = 2
/** O teto de retomadas estéreis do vigia (`TETO_TENTATIVAS`). */
const TETO_TENTATIVAS = 3
/** O PATH que o cron dá a um job de usuário no Debian/Ubuntu. É o do cenário 6. */
const PATH_DO_CRON = '/usr/bin:/bin'

let falhas = 0
let pulados = 0

function ok(nome, condicao, detalhe = '') {
  if (condicao) {
    console.log(`  ✓ ${nome}`)
  } else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? ` — ${detalhe}` : ''}`)
  }
}

function ssh(comando) {
  return execFileSync('ssh', ['-o', 'BatchMode=yes', HOST, comando], {
    encoding: 'utf8',
    timeout: 60_000
  })
}

function temSsh() {
  try {
    ssh('true')
    return true
  } catch {
    return false
  }
}

// Caminhos absolutos, resolvidos uma vez na VPS: o `~` de um heredoc não é o
// `~` do processo do vigia (que roda com HOME trocado), e essa confusão é
// justamente o tipo de coisa que este teste existe para não deixar passar.
// `VIGIA_SO_PURO=1` (25/10): roda só os casos das funções puras, que não precisam da VPS — nem para um `ssh true`.
const SO_PURO = process.env.VIGIA_SO_PURO === '1'
const HOME_REAL = !SO_PURO && temSsh() ? ssh('echo -n $HOME') : ''
const RAIZ = `${HOME_REAL}/${RELATIVO}`
const PONTE = `${RAIZ}/mikoshi-ponte`
const SESSOES = `${PONTE}/sessoes`
const ATIVIDADES = `${RAIZ}/atividades`
/** Onde o `rodar-arquiteta.sh` de mentira anota cada vez que foi chamado — uma linha por retomada. */
const MARCADOR = `${PONTE}/retomadas.log`
/** O vigia de verdade, o mesmo caminho que está no crontab. */
const VIGIA = `${HOME_REAL}/mikoshi-ponte/vigia.mjs`

const chave = (apelido) => `arq-${apelido}`
const tmuxDe = (apelido) => `mikoshi-arq-${apelido}`

/** O `atividade.json` mínimo que o vigia lê: `apelido`, `estado` e as fases (a impressão digital). */
function atividadeJson({ apelido, estado = 'executando', estadoFase = 'em-curso' }) {
  return JSON.stringify({
    apelido,
    slug: `${apelido}-caso`,
    titulo: `Atividade ${apelido}`,
    objetivo: 'fixture de regressão do vigia',
    estado,
    custoTotalUsd: 0.5,
    fases: [
      { numero: 1, nome: 'a', estado: 'ok', tentativa: 1 },
      { numero: 2, nome: 'b', estado: estadoFase, tentativa: 1 }
    ]
  })
}

/**
 * Monta o HOME falso do zero.
 *
 * O `rodar-arquiteta.sh` de mentira é o que torna a RETOMADA observável sem
 * abrir sessão nenhuma: o vigia sobe um tmux que executa este script, e o que
 * fica no disco é uma linha por chamada. Ele sai na hora de propósito — a
 * sessão morre junto, e o tique seguinte volta a ver a atividade parada, que é
 * o cenário do teto.
 */
function montar() {
  limpar()
  ssh(
    [
      `mkdir -p ${SESSOES} ${ATIVIDADES}`,
      `cat > ${PONTE}/rodar-arquiteta.sh <<'FIM'`,
      '#!/bin/sh',
      `echo "retomada $*" >> ${MARCADOR}`,
      'FIM',
      `chmod +x ${PONTE}/rodar-arquiteta.sh`
    ].join('\n')
  )
}

/**
 * Todos os apelidos que este script fabrica.
 *
 * A lista existe para a limpeza poder matar as sessões de tmux PELO NOME EXATO:
 * o socket do tmux é por usuário e não mora no HOME, então elas sobrevivem ao
 * `rm -rf`. Matar por prefixo (`mikoshi-arq-teste-`) era o caminho óbvio e
 * seria um erro — pegaria de arrasto o `teste-vigia` do `testar-avisos.mjs`, e
 * o modo de falha seria o outro script ficar vermelho sem defeito nenhum no
 * código, que é como se aprende a ignorar uma suíte.
 */
const APELIDOS = [
  'teste-viva',
  'teste-parada',
  'teste-carencia',
  'teste-cron-viva',
  'teste-cron-parada',
  'teste-registrada',
  'teste-concluida',
  'teste-cancelada'
]

function limpar() {
  ssh(
    `${APELIDOS.map((a) => `tmux kill-session -t '${tmuxDe(a)}' 2>/dev/null;`).join(' ')} rm -rf ${RAIZ}; true`
  )
}

/**
 * Fabrica uma atividade no HOME falso.
 *
 * `idadeMin` existe por causa da CARÊNCIA: o vigia não toca em atividade cujo
 * `atividade.json` mudou há menos de 2 minutos, e um arquivo recém-escrito cai
 * sempre dentro dessa janela. Envelhecer o mtime com `touch -d` é o que
 * permite exercitar tudo o que vem depois dela — e deixá-lo novo é o cenário 5.
 */
function fabricarAtividade({ apelido, estado, estadoFase, idadeMin = 10, comPedido = true }) {
  const pasta = `${ATIVIDADES}/${apelido}`
  const k = chave(apelido)
  const comandos = [
    `mkdir -p ${pasta} ${SESSOES}`,
    `cat > ${pasta}/atividade.json <<'FIM'\n${atividadeJson({ apelido, estado, estadoFase })}\nFIM`,
    `touch -d '-${idadeMin} minutes' ${pasta}/atividade.json`,
    `: > ${SESSOES}/${k}.jsonl`
  ]
  if (comPedido) {
    // O que o vigia REUSA ao retomar: sem `projeto` e `home` ele se recusa a
    // retomar, e com razão — o registro de projetos não migrou para a VPS.
    const pedido = JSON.stringify({
      projeto: { apelido, pasta: `/home/jean/projetos/${apelido}` },
      home: `/home/jean/projetos/${apelido}`,
      pedidoBase64: Buffer.from('o pedido da vida anterior', 'utf8').toString('base64')
    })
    comandos.push(`cat > ${SESSOES}/${k}.pedido.json <<'FIM'\n${pedido}\nFIM`)
  }
  ssh(comandos.join('\n'))
}

/**
 * Um tique do cron.
 *
 * `cron: true` é o cenário 6: `env -i` joga fora o ambiente inteiro e devolve
 * só o que o cron daria — HOME, PATH e nada mais. É a receita da pesquisa para
 * reproduzir o ambiente mínimo, e o node vai pelo caminho absoluto porque é
 * assim que o crontab o chama.
 */
function tique({ cron = false } = {}) {
  return cron
    ? ssh(`env -i HOME=${RAIZ} PATH=${PATH_DO_CRON} /usr/bin/node ${VIGIA}`)
    : ssh(`HOME=${RAIZ} node ${VIGIA}`)
}

const existe = (caminho) => ssh(`test -e ${caminho} && echo SIM || echo NAO`).trim() === 'SIM'
const retomadas = () => Number(ssh(`cat ${MARCADOR} 2>/dev/null | wc -l`).trim())
const lerJson = (caminho) => {
  try {
    return JSON.parse(ssh(`cat ${caminho} 2>/dev/null || true`))
  } catch {
    return null
  }
}
const pulsos = (apelido) =>
  Number(ssh(`grep -c '"event":"pulso"' ${SESSOES}/${chave(apelido)}.jsonl || true`).trim())
/** Mata a sessão que o vigia acabou de subir — o `rodar-arquiteta.sh` falso já saiu, isto só tira a corrida do caminho. */
const matarTmux = (apelido) => ssh(`tmux kill-session -t '${tmuxDe(apelido)}' 2>/dev/null; true`)
const sessaoViva = (apelido) =>
  ssh(`tmux has-session -t '${tmuxDe(apelido)}' 2>/dev/null && echo SIM || echo NAO`).trim() ===
  'SIM'

/**
 * As linhas do `vigia.log` deste tique — uma por atividade, e é por elas que se
 * sabe o que ele decidiu.
 *
 * **Atenção ao campo `atividade`:** no ramo da sessão VIVA ele é o TÍTULO da
 * atividade, e não o nome da pasta como em todos os outros ramos — o `anotar`
 * espalha o pulso por cima (`{ atividade: nome, ...pulso }`) e o pulso traz
 * `atividade: a.titulo`. Está descrito aqui em vez de consertado porque este
 * script é regressão do comportamento que existe: quem quiser mudar o log muda
 * depois, com este teste segurando o resto.
 */
function linhasDoTique(saida) {
  return saida
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l)
      } catch {
        return null
      }
    })
}

/**
 * As sessões de arquiteta REAIS de pé agora.
 *
 * O tmux é por usuário, não por HOME: o vigia do HOME falso conta as mesmas
 * sessões que o vigia de verdade. Com o teto de sessões (8.7b) cheio, ele
 * responde `na-fila` em vez de retomar — que é o comportamento certo e faria
 * este teste falhar sem defeito nenhum. Então os cenários de retomada são
 * PULADOS quando a máquina está ocupada, e dizem por quê.
 */
function sessoesDeArquitetaVivas() {
  const saida = ssh(`tmux list-sessions -F '#{session_name}' 2>/dev/null || true`)
  return saida.split('\n').filter((n) => n.startsWith('mikoshi-arq-')).length
}

function cenarioViva() {
  console.log('\n1) Atividade VIVA (tmux de pé): bate pulso e não retoma')
  const apelido = 'teste-viva'
  montar()
  fabricarAtividade({ apelido })
  ssh(`tmux new-session -d -s '${tmuxDe(apelido)}' 'sleep 600'`)

  tique()
  ok('o pulso foi para o JSONL da sessão', pulsos(apelido) === 1)
  ok('nenhuma retomada foi disparada', retomadas() === 0)
  const estado = lerJson(`${PONTE}/vigia.json`)
  ok(
    'o contador de tentativas ficou zerado',
    estado?.[apelido]?.tentativas === 0,
    JSON.stringify(estado)
  )
  ok(
    'a impressão digital da atividade foi guardada',
    typeof estado?.[apelido]?.impressao === 'string' &&
      estado[apelido].impressao.includes('executando')
  )

  const saida = tique()
  ok(
    'o segundo tique bate outro pulso (e continua sem retomar)',
    pulsos(apelido) === 2 && retomadas() === 0
  )
  ok(
    'o vigia registra a situação "viva" no log',
    linhasDoTique(saida).some(
      (l) => l?.situacao === 'viva' && l.atividade === `Atividade ${apelido}`
    ),
    saida.slice(0, 200)
  )
  ok('a sessão nunca foi morta pelo vigia', sessaoViva(apelido))
  matarTmux(apelido)
}

function cenarioRetomaEteto() {
  console.log(`\n2 e 3) Atividade SEM tmux: retoma, e desiste no teto de ${TETO_TENTATIVAS}`)
  const apelido = 'teste-parada'
  const k = chave(apelido)
  montar()
  fabricarAtividade({ apelido })
  // A vida anterior deixou lixo: sentinela de interrupção, resposta velha,
  // recado e o `.visto`. Todos envenenariam a sessão nova, e o vigia os apaga.
  ssh(
    [
      `: > ${SESSOES}/${k}.interromper`,
      `echo '{"texto":"resposta de outra vida"}' > ${SESSOES}/${k}.resposta.json`,
      `echo '{"texto":"para com isso"}' > ${SESSOES}/${k}.recado.json`,
      `: > ${SESSOES}/${k}.jsonl.visto`,
      `echo '{"id":"x","tipo":"concluida","texto":"aviso ainda não entregue"}' > ${SESSOES}/${k}.aviso.json`
    ].join('\n')
  )

  tique()
  ok('a retomada aconteceu (o rodar-arquiteta.sh foi chamado)', retomadas() === 1)
  const pedido = lerJson(`${SESSOES}/${k}.pedido.json`)
  const texto = pedido?.pedidoBase64
    ? Buffer.from(pedido.pedidoBase64, 'base64').toString('utf8')
    : ''
  ok(
    'o pedido foi reescrito com o texto da retomada',
    /Retomada automática pelo vigia/.test(texto),
    texto.slice(0, 120)
  )
  ok(
    'a tentativa é anunciada no texto',
    new RegExp(`tentativa 1 de ${TETO_TENTATIVAS}`).test(texto)
  )
  ok(
    'o projeto e o home da vida anterior foram preservados',
    pedido?.projeto?.apelido === apelido && typeof pedido?.home === 'string'
  )
  ok('o sentinela de interrupção foi limpo', !existe(`${SESSOES}/${k}.interromper`))
  ok('a resposta velha foi limpa', !existe(`${SESSOES}/${k}.resposta.json`))
  ok('o recado velho foi limpo', !existe(`${SESSOES}/${k}.recado.json`))
  ok(
    'o `.visto` foi limpo (o desfecho novo não nasce lido)',
    !existe(`${SESSOES}/${k}.jsonl.visto`)
  )
  ok('o aviso NÃO entregue sobreviveu (é o outbox)', existe(`${SESSOES}/${k}.aviso.json`))
  ok('o contador subiu para 1', lerJson(`${PONTE}/vigia.json`)?.[apelido]?.tentativas === 1)
  matarTmux(apelido)

  // Nada muda no `atividade.json`: é a retomada ESTÉRIL que o teto existe para
  // cortar. O mtime é envelhecido de novo a cada tique porque o vigia não
  // escreve nele — mas o `touch` do fixture, sim.
  for (let i = 2; i <= TETO_TENTATIVAS; i++) {
    tique()
    matarTmux(apelido)
    ok(
      `tentativa ${i}: retomou de novo, e ainda não perguntou`,
      retomadas() === i && !existe(`${SESSOES}/${k}.pergunta.json`)
    )
  }

  tique()
  ok('no tique seguinte ao teto, ele desiste e NÃO retoma', retomadas() === TETO_TENTATIVAS)
  const pergunta = lerJson(`${SESSOES}/${k}.pergunta.json`)
  ok(
    'a desistência virou pergunta ao Jean',
    pergunta?.tipo === 'pergunta',
    JSON.stringify(pergunta)
  )
  ok(
    'a pergunta diz quantas vezes tentou e onde olhar',
    /3 vezes/.test(pergunta?.texto ?? '') && /jsonl/.test(pergunta?.texto ?? ''),
    pergunta?.texto?.slice(0, 200)
  )

  tique()
  ok(
    'com a pergunta no disco, ele para de retomar (é pendência do Jean, não sessão morta)',
    retomadas() === TETO_TENTATIVAS
  )
  const conteudoPergunta = ssh(`cat ${SESSOES}/${k}.pergunta.json`)
  tique()
  ok(
    'e não reescreve a pergunta a cada tique',
    ssh(`cat ${SESSOES}/${k}.pergunta.json`) === conteudoPergunta
  )
}

function cenarioEstadosTerminais() {
  console.log('\n4) Atividade registrada/concluída/cancelada: ignorada por completo')
  montar()
  for (const estado of ['registrada', 'concluida', 'cancelada']) {
    fabricarAtividade({ apelido: `teste-${estado}`, estado })
  }
  tique()
  ok('nenhuma retomada', retomadas() === 0)
  for (const estado of ['registrada', 'concluida', 'cancelada']) {
    const apelido = `teste-${estado}`
    ok(`"${estado}": sem pulso no JSONL`, pulsos(apelido) === 0)
    ok(`"${estado}": sem pergunta escrita`, !existe(`${SESSOES}/${chave(apelido)}.pergunta.json`))
    ok(
      `"${estado}": nem entrou no contador do vigia`,
      lerJson(`${PONTE}/vigia.json`)?.[apelido] === undefined
    )
  }
}

function cenarioCarencia() {
  console.log('\n5) Janela de carência: atividade recém-escrita não é tocada')
  const apelido = 'teste-carencia'
  montar()
  // `idadeMin: 0` = o `atividade.json` mudou agora. É a corrida com o lado
  // Windows: entre gravar o pedido e o `tmux new-session` subir, a atividade
  // parece parada — e retomar aí subiria uma segunda sessão para a mesma coisa.
  fabricarAtividade({ apelido, idadeMin: 0 })
  tique()
  ok('nada foi retomado dentro da carência', retomadas() === 0)
  ok('nenhuma pergunta foi escrita', !existe(`${SESSOES}/${chave(apelido)}.pergunta.json`))
  ok(
    'o pedido não foi reescrito',
    /vida anterior/.test(
      Buffer.from(
        lerJson(`${SESSOES}/${chave(apelido)}.pedido.json`)?.pedidoBase64 ?? '',
        'base64'
      ).toString('utf8')
    )
  )

  // E, passada a carência, o mesmo mundo produz a retomada: o que segurou foi o
  // relógio, e não outra coisa qualquer.
  ssh(`touch -d '-10 minutes' ${ATIVIDADES}/${apelido}/atividade.json`)
  tique()
  ok('passada a carência, a mesma atividade é retomada', retomadas() === 1)
  matarTmux(apelido)
}

function cenarioCron() {
  console.log(`\n6) Ambiente mínimo do cron (env -i HOME=… PATH=${PATH_DO_CRON})`)
  const viva = 'teste-cron-viva'
  const parada = 'teste-cron-parada'
  montar()
  fabricarAtividade({ apelido: viva })
  fabricarAtividade({ apelido: parada })
  ssh(`tmux new-session -d -s '${tmuxDe(viva)}' 'sleep 600'`)

  const saida = tique({ cron: true })
  const linhas = linhasDoTique(saida)
  ok('o vigia roda sem estourar sob ambiente ignorado', linhas.length > 0, saida.slice(0, 200))
  // A asserção que importa: sem PATH, `tmux has-session` falharia, `tmuxVivo`
  // devolveria false e a atividade VIVA seria retomada por cima de si mesma.
  ok('a atividade viva continua sendo vista como viva (o tmux foi encontrado)', pulsos(viva) === 1)
  ok(
    'a atividade viva NÃO foi retomada',
    linhas.some((l) => l?.situacao === 'viva' && l.atividade === `Atividade ${viva}`),
    saida.slice(0, 300)
  )
  ok('a atividade parada foi retomada, como no shell interativo', retomadas() === 1)
  ok(
    'a retomada sob cron chamou o mesmo caminho de sempre',
    linhas.some((l) => l?.atividade === parada && l.situacao === 'retomada'),
    saida.slice(0, 300)
  )
  ok(
    'o log do tique saiu em JSON, uma linha por atividade',
    linhas.length === 2 && linhas.every((l) => typeof l?.em === 'string'),
    saida.slice(0, 200)
  )
  ok('a sessão viva continua de pé', sessaoViva(viva))
  matarTmux(viva)
  matarTmux(parada)
}

/**
 * 25/10, sobras: as decisões do vigia que dá para provar sem a VPS. Importa o `vigia.mjs` SEM rodar o `main()`
 * (`MIKOSHI_VIGIA_SEM_MAIN`, que o cron nunca define) e mede a liveness da sessão viva e a leitura do jsonl.
 */
async function casosPuros() {
  console.log('\nFunções puras do vigia (sem a VPS)')
  process.env.MIKOSHI_VIGIA_SEM_MAIN = '1'
  const { livenessDaSessaoViva, ultimaSessao, idadeDaAtividadeMin } = await import(new URL('../ponte/vigia.mjs', import.meta.url).href)

  // O caso de 24/10: a Arquiteta de pé esperando o ok de merge do Jean. 12 tiques com a mesma impressão digital.
  let estado = { impressao: 'executando|1:ok:1', tiquesParada: 0, avisouParada: false }
  let avisos = 0
  for (let i = 0; i < 12; i++) {
    const l = livenessDaSessaoViva(estado, 'executando|1:ok:1', true)
    if (l.avisar) avisos++
    estado = { impressao: 'executando|1:ok:1', tiquesParada: l.tiquesParada, avisouParada: l.avisouParada }
  }
  ok('com a pergunta pendente, 12 tiques na mesma impressão não viram "parada" nem geram aviso', avisos === 0 && estado.tiquesParada === 0, JSON.stringify({ avisos, estado }))
  ok('a liveness diz que o estado é "esperando o Jean"', livenessDaSessaoViva(estado, 'x', true).esperandoJean === true)

  // Sem pergunta, o comportamento de sempre: avisa no sexto tique, uma vez só.
  estado = { impressao: 'executando|1:ok:1', tiquesParada: 0, avisouParada: false }
  const tiquesQueAvisaram = []
  for (let i = 1; i <= 12; i++) {
    const l = livenessDaSessaoViva(estado, 'executando|1:ok:1', false)
    if (l.avisar) tiquesQueAvisaram.push(i)
    estado = { impressao: 'executando|1:ok:1', tiquesParada: l.tiquesParada, avisouParada: l.avisar ? true : l.avisouParada }
  }
  ok('sem pergunta, a sessão viva sem andar avisa no sexto tique e só nele', JSON.stringify(tiquesQueAvisaram) === '[6]', JSON.stringify(tiquesQueAvisaram))

  // Depois da resposta do Jean o relógio recomeça do zero (a espera dele não conta como parada).
  const aposResposta = livenessDaSessaoViva({ impressao: 'executando|1:ok:1', tiquesParada: 0, avisouParada: false }, 'executando|1:ok:1', false)
  ok('depois da resposta, o relógio de parada recomeça em 1 tique', aposResposta.tiquesParada === 1 && !aposResposta.avisar, JSON.stringify(aposResposta))

  // O jsonl com bytes nulos (a queda da VPS de 23/10): a sessão a retomar ainda é achada.
  const pasta = mkdtempSync(join(tmpdir(), 'vigia-nulos-'))
  const arq = join(pasta, 'arq-x.jsonl')
  const nulos = '\0'.repeat(64)
  writeFileSync(arq, [JSON.stringify({ event: 'sessao', sessionId: 'sessao-antiga', modelo: 'claude-opus-5' }), nulos, `${nulos}${JSON.stringify({ event: 'sessao', sessionId: 'sessao-nova', modelo: 'claude-sonnet-5' })}`, nulos, ''].join('\n'))
  const r = ultimaSessao(arq)
  rmSync(pasta, { recursive: true, force: true })
  ok('jsonl com linhas de bytes nulos: a última sessão ainda é achada (inclusive a colada atrás dos nulos)', r.sessao === 'sessao-nova' && r.modelo === 'claude-sonnet-5', JSON.stringify(r))

  // 25/10, primeira prova de tela da REIN: o pulso dizia idadeMin 10637 (~7 dias) numa atividade de minutos, porque a idade
  // vinha do birthtime do jsonl do canal. A idade é a da atividade (criadaEm), com a pasta como reserva.
  const agora = Date.parse('2026-10-25T12:00:00.000Z')
  const dezMinAtras = new Date(agora - 10 * 60000).toISOString()
  const seteDiasAtras = agora - 7 * 24 * 60 * 60000
  ok('a idade vem do criadaEm da atividade (10 min), não de um arquivo velho (7 dias) passado como reserva', idadeDaAtividadeMin({ criadaEm: dezMinAtras }, agora, seteDiasAtras) === 10, String(idadeDaAtividadeMin({ criadaEm: dezMinAtras }, agora, seteDiasAtras)))
  ok('sem criadaEm, a reserva é o nascimento da pasta da atividade', idadeDaAtividadeMin({}, agora, agora - 3 * 60000) === 3)
  ok('sem criadaEm nem pasta, a idade é null (nunca um número inventado)', idadeDaAtividadeMin({}, agora, null) === null && idadeDaAtividadeMin({ criadaEm: 'lixo' }, agora, NaN) === null)
  ok('relógio adiantado não dá idade negativa', idadeDaAtividadeMin({ criadaEm: new Date(agora + 5 * 60000).toISOString() }, agora, null) === 0)
}

async function main() {
  console.log('Regressão do vigia na VPS (HOME falso, nenhuma sessão de modelo é aberta)')
  await casosPuros()
  if (SO_PURO) {
    console.log(`\n${falhas ? `✗ ${falhas} falha(s)` : '✓ funções puras passaram'} · VPS não usada (VIGIA_SO_PURO=1)`)
    process.exit(falhas ? 1 : 0)
  }
  if (!temSsh()) {
    console.log(`\n(TUDO PULADO: sem acesso a \`ssh ${HOST}\` — o vigia mora na VPS)`)
    pulados++
    console.log('\n✓ nada a medir · 1 parte pulada')
    process.exit(0)
  }

  try {
    cenarioViva()
    const ocupadas = sessoesDeArquitetaVivas()
    if (ocupadas >= TETO_SESSOES) {
      pulados += 3
      console.log(
        `\n(2, 3, 5 e 6 PULADOS: ${ocupadas} sessões de arquiteta de pé — com o teto cheio o vigia` +
          ' responde `na-fila`, que é o comportamento certo e não o que estes casos medem)'
      )
    } else {
      cenarioRetomaEteto()
      cenarioCarencia()
      cenarioCron()
    }
    cenarioEstadosTerminais()
  } finally {
    try {
      limpar()
    } catch {
      // limpeza é cortesia; o que importa já foi medido
    }
  }

  console.log(
    `\n${falhas ? `✗ ${falhas} falha(s)` : '✓ tudo passou'}${pulados ? ` · ${pulados} parte(s) pulada(s)` : ''}`
  )
  process.exit(falhas ? 1 : 0)
}

await main()
