#!/usr/bin/env node
/**
 * A ponte (docs/G7-MODO-TRABALHO.md §2): roda NA máquina onde o projeto mora
 * (hoje só via SSH, ver TrabalhoService), nunca no Windows da Mikoshi. Um
 * pedido por processo — a Mikoshi spawna isto (local ou por `ssh host node
 * ...`) e manda o pedido pela primeira linha do stdin, e conversa por stdio
 * JSONL enquanto ele roda. "Continua de onde parou" funciona por `resume`,
 * não por manter o processo vivo entre mensagens — mais simples e mais
 * robusto a uma queda de SSH do que segurar uma sessão aberta parada.
 *
 * Pedido e system prompt vêm pelo STDIN, não por argv — achado testando a
 * etapa 7.6 (G7.6-ATIVIDADES.md): um system prompt com o contrato do
 * executor + o session.md + o index.md do projeto passa fácil de dezenas de
 * KB, e isso estourava o limite de tamanho de linha de comando do Windows
 * ao montar o `ssh host "... 'base64-gigante' ..."` — o comando chegava
 * TRUNCADO do outro lado (erro real: "zsh:1: unmatched '"). Só `modelo` e
 * `resume` (curtos, formato fixo) continuam por argv.
 *
 * DOIS MODOS, decididos pelos argumentos (etapa 8.4, docs/G8-MIKOSHI-SERVIDOR.md §6):
 *
 * - **local** (sem `raiz`/`sentinela`): o de sempre. Cada pedido de ferramenta
 *   vira um evento `permissao-pedido` que espera a resposta vir pelo stdin —
 *   quem decide é o lado da Mikoshi, no Windows do Jean, com o cartão. Nada
 *   aqui mudou para esse caminho.
 * - **destacado** (com `raiz` e `sentinela`): o processo roda sob tmux na VPS,
 *   sem ninguém do outro lado do stdin — o SSH da Mikoshi pode cair a qualquer
 *   momento e é isso que a 8.4 quer. Como a ponte pergunta antes de CADA
 *   chamada de ferramenta, só destacar deixaria a sessão parada esperando
 *   resposta de quem foi embora: **a decisão migra para cá**, pelo envelope
 *   compilado (`envelope.bundle.mjs`, gerado de src/main/envelope.ts por
 *   `npm run build:ponte`). Sem round-trip nenhum.
 *
 * `cwd` não é passado por argumento: quem chama já dá `cd` na pasta do
 * projeto antes de rodar isto (rodar-sessao.sh no modo destacado, o comando
 * SSH inteiro no modo local) — o SDK usa `process.cwd()` sozinho.
 */
import { createInterface } from 'readline'
import { basename, dirname, join, relative, resolve, sep } from 'path'
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, watch } from 'fs'
import { execFileSync, execSync } from 'child_process'
import { homedir } from 'os'
import { query } from '@anthropic-ai/claude-agent-sdk'
// G.25 §12 item 1 (rodada 4f) — a lista de ferramentas de harness negadas,
// compartilhada com `ponte-arquiteta.mjs` (ver o comentário do módulo).
import { FERRAMENTAS_DE_HARNESS } from './ferramentas-negadas.mjs'
import { medidorDaPonte } from './custo-da-sessao.mjs'
import { comSemAtribuicao } from './sem-atribuicao.mjs'
// 2026-10-25 (docs/REAVALIACAO-CAPACIDADES.md, item 6): a saída dos testes guardada em disco e os contêineres de teste
// removidos ao fim da sessão — as duas coisas feitas por ESTA ponte, nunca pelo agente. Ver o comentário do módulo.
import { comandoCasaComDeclarado, comandoRodaTesteDeclarado, criarGuardaDeConteineres, criarVigiaDeSessaoParada, escolherTextoDaParadaDoDev, escolherTextoFinalDoTurno, gravarProvaDeTeste, RE_PARADA_DE_PROPOSITO, temFormaDeVeredito } from './provas-e-conteineres.mjs'

const PERMISSAO_TIMEOUT_MS = 10 * 60_000

/**
 * O `subtype` de um `result` que não foi `success` chega do SDK em inglês (`error_max_turns`...), e o texto
 * "(terminou com problema: ...)" vira o resumo da fase na Frequência. Aqui vai em português; um código que não
 * conhecemos passa como veio — melhor um código cru que um motivo inventado.
 */
function motivoDoFimComProblema(subtype) {
  const conhecidos = {
    error_max_turns: 'limite de turnos atingido',
    error_during_execution: 'erro durante a execução',
    error_max_budget_usd: 'limite de custo atingido',
    error_max_structured_output_retries: 'limite de tentativas da saída estruturada atingido'
  }
  return conhecidos[subtype] ?? subtype
}

/**
 * G.15 (g), docs/G15-VELOCIDADE-DA-COMUNICACAO.md §5 (mesma constante e
 * mesmo motivo do `ponte-arquiteta.mjs`): o arquivo sentinela do interromper
 * era visto só por `setInterval` de 700ms. Agora `watch()` (fs.watch) na
 * pasta reage assim que o arquivo é criado; o poll, bem mais espaçado, fica
 * de reserva para o caso raro de o watch perder o evento.
 */
const POLL_DE_RESERVA_MS = 5000

// `branchBaseArg` é NOVO (G8.8.8b — publicação da branch da atividade): vem
// SÓ de `rodarExecutor` (arquiteta.ts), numa posição depois de `sentinelaArg`
// para não colidir com quem chama esta ponte pelo `rodar-sessao.sh` (que
// nunca manda este argumento e por isso segue `undefined`, sem mudar nada
// para sessão avulsa). É a `branchBase` do ambiente desta atividade
// (`src/main/ambientes.ts`) — mais um nome, além de master/develop, que
// `git push`/`git merge` não alcançam sozinhos.
const [, , modeloArg, sessaoArg, raizArg, sentinelaArg, branchBaseArg] = process.argv

/** Modo destacado: quem manda o `raiz` do envelope é a Mikoshi, e é o único jeito de ele existir. */
const medidorDeCusto = medidorDaPonte(sentinelaArg ? dirname(sentinelaArg) : undefined)
const raizEnvelope = raizArg || ''
const modoDestacado = Boolean(raizEnvelope)

function enviar(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`)
}

/** Truncado a ~4KB por evento — o espelho (docs/G7.8-PALCO.md §7.8.5) mostra a saída real, não o comando inteiro. */
const LIMITE_SAIDA = 4000

/** tool_result.content vem string OU array de blocos (Messages API) — normaliza para texto. */
function textoDoResultado(conteudo) {
  if (typeof conteudo === 'string') return conteudo
  if (Array.isArray(conteudo)) {
    return conteudo
      .map((b) => (typeof b?.text === 'string' ? b.text : ''))
      .filter(Boolean)
      .join('\n')
  }
  return ''
}

const pendentes = new Map()
let proximoId = 1
let queryAtual = null
let iniciado = false
/** O `interrupt()` foi pedido? Muda como um erro do SDK é lido no fim (ver o catch do main). */
let foiInterrompido = false
/** O `turno-fim` já saiu (fim normal ou corte da sessão parada)? Depois dele, um erro do laço (a sessão morta de baixo) não vira `erro` nem `exit(1)`. */
let turnoJaEnviado = false
/** Último sessionId visto — o `turno-fim` de interrupção precisa dele para o `--resume` continuar valendo. */
let sessaoAtual = sessaoArg || null

/**
 * O envelope (docs/G8-MIKOSHI-SERVIDOR.md §5) compilado para cá.
 *
 * `import()` dinâmico e não `import` estático de propósito: um import estático
 * que falta derruba o módulo ANTES de qualquer linha rodar, e no modo
 * destacado ninguém está lendo o stderr — o arquivo de eventos ficaria vazio e
 * a Mikoshi só veria "a sessão terminou sem dizer nada". Assim a falta do
 * bundle vira um evento `erro` com o comando que conserta. (A Mikoshi também
 * checa antes de subir, em trabalho.ts; esta é a segunda rede.)
 */
async function carregarEnvelope() {
  try {
    const mod = await import('./envelope.bundle.mjs')
    if (typeof mod.decidir !== 'function') throw new Error('bundle sem `decidir`')
    if (typeof mod.registroDaRecusa === 'function') registroDaRecusa = mod.registroDaRecusa
    // Bundle velho sem a função: a guarda da ficha vale pelo texto, só sem o `realpath` de link existente.
    if (typeof mod.caminhosParaConferirNoDisco === 'function') caminhosParaConferirNoDisco = mod.caminhosParaConferirNoDisco
    return mod.decidir
  } catch (err) {
    enviar({
      event: 'erro',
      mensagem:
        `o envelope compilado não chegou na máquina do projeto ` +
        `(~/mikoshi-ponte/envelope.bundle.mjs): ${String(err?.message || err)}. ` +
        `Gere com \`npm run build:ponte\` no repositório da Mikoshi e tente de novo.`
    })
    return null
  }
}

/**
 * A lixeira do `liberar-com-copia`, agora feita AQUI.
 *
 * Antes era a Mikoshi que abria um `ssh ... cp` a cada Write/Edit; com a
 * decisão morando na VPS, mandar o backup de volta pelo túnel reintroduziria
 * exatamente o round-trip que a 8.4 veio tirar — e, pior, um round-trip que
 * some quando o app do Jean fecha. Mesma pasta de sempre
 * (`~/mikoshi-ponte/lixeira/`), mesmo nome de arquivo.
 *
 * Falha ao copiar não bloqueia: "reversível" já significa que dá para desfazer
 * à mão (mesma regra do guardarReversivel original em trabalho.ts).
 */
function guardarCopias(caminhos) {
  const destino = join(homedir(), 'mikoshi-ponte', 'lixeira')
  let guardados = 0
  for (const caminho of caminhos) {
    try {
      if (!existsSync(caminho)) continue // arquivo novo: não há original a guardar
      mkdirSync(destino, { recursive: true })
      copyFileSync(caminho, join(destino, `${basename(caminho)}.${Date.now()}.bak`))
      guardados++
    } catch {
      // segue — ver comentário acima
    }
  }
  return guardados
}

/**
 * Interromper sem stdio: um arquivo sentinela que este processo observa.
 *
 * Alternativa descartada: `tmux kill-session`. Matar a sessão mata o node no
 * meio de uma ferramenta — some o `turno-fim` (custo e resumo do turno), some
 * o `sessionId` atualizado, e o `assumir` (G7.8 §7.8.6) depende justamente de
 * a sessão do SDK ter fechado limpa para reabrir com `claude --resume`. O
 * `interrupt()` do SDK encerra o turno de verdade, que é o que "interromper"
 * sempre significou aqui. O arquivo ainda é inspecionável (`ls sessoes/`) e
 * quem apaga é este lado, o que serve de confirmação de que o sinal chegou.
 *
 * G.15 (g): `fs.watch` na pasta do arquivo (`dirname(caminho)`) reage assim
 * que ele é criado — o poll de `POLL_DE_RESERVA_MS` continua rodando, só que
 * como reserva (ver o comentário da constante). Nunca para de observar, nem
 * o watch nem o poll: a mesma sessão pode ser interrompida mais de uma vez.
 */
function observarSentinela(caminho) {
  const pasta = dirname(caminho)
  try {
    // Nunca lança o watch sobre uma pasta que ainda não existe — `fs.watch`
    // joga ENOENT nessa hora. `mkdir -p ${SESSOES_REMOTA}` já roda antes de
    // esta ponte subir (trabalho.ts, `garantirPonte`/`executarDestacado`),
    // mas o `existsSync` aqui é a rede de segurança mesmo assim.
    if (existsSync(pasta)) {
      const watcher = watch(pasta, () => tentar())
      watcher.unref?.()
    }
  } catch {
    // sem watch (pasta sumiu, FS sem suporte): sobra o poll de reserva
  }
  const poll = setInterval(() => tentar(), POLL_DE_RESERVA_MS)
  poll.unref() // nunca segura o processo vivo por conta própria
  function tentar() {
    if (!existsSync(caminho)) return
    try {
      rmSync(caminho, { force: true })
    } catch {
      // se não apagar, o pior caso é interromper duas vezes — inofensivo
    }
    foiInterrompido = true
    enviar({ event: 'interrompido' })
    queryAtual?.interrupt().catch(() => {})
  }
}

createInterface({ input: process.stdin }).on('line', (linha) => {
  let msg
  try {
    msg = JSON.parse(linha)
  } catch {
    return // linha de ruído: ignora
  }
  if (msg.cmd === 'iniciar' && !iniciado) {
    iniciado = true
    somenteLeitura = msg.somenteLeitura === true
    // 08/11: o esforço de raciocínio da sessão (o dev de fase vai em `low`); ausente, o padrão do modelo.
    esforco = ['low', 'medium', 'high', 'xhigh', 'max'].includes(msg.esforco) ? msg.esforco : null
    // G23 §2 (docs/G23-REVIEW-AVALIADO-E-TESTES.md): os comandos de teste
    // que o AMBIENTE desta atividade declara, além dos corredores comuns
    // que `ehComandoDeTeste` já reconhece sozinho — só importam junto de
    // `somenteLeitura`, mas vêm sempre filtrados para nunca colar lixo no
    // `ctx` do envelope.
    comandosDeTeste = Array.isArray(msg.comandosDeTeste)
      ? msg.comandosDeTeste.filter((x) => typeof x === 'string')
      : []
    // docs/PLANO-MULTI-REPO.md, fase 6: as regras dos repositórios de um
    // projeto com vários (só leitura e protegidos), filtradas como os testes.
    const regras = msg.regrasDosRepositorios && typeof msg.regrasDosRepositorios === 'object' ? msg.regrasDosRepositorios : null
    if (regras) {
      regrasDosRepositorios = {
        multiRepo: regras.multiRepo === true,
        raizesSomenteLeitura: Array.isArray(regras.raizesSomenteLeitura) ? regras.raizesSomenteLeitura.filter((x) => typeof x === 'string') : [],
        protegidos: Array.isArray(regras.protegidos)
          ? regras.protegidos.filter((p) => p && typeof p.absoluto === 'string' && typeof p.relativo === 'string')
          : [],
        // 2026-10-25: as bases de todos os repositórios — o envelope recusa push nelas, de qualquer pasta.
        basesDosRepositorios: Array.isArray(regras.basesDosRepositorios) ? regras.basesDosRepositorios.filter((x) => typeof x === 'string' && x) : [],
        // 2026-10-22: repositório em que só se escreve em algumas pastas (o Ctrl-e, só em api/v1).
        escritaRestrita: Array.isArray(regras.escritaRestrita)
          ? regras.escritaRestrita.filter((e) => e && typeof e.raiz === 'string' && typeof e.nome === 'string' && Array.isArray(e.pastas) && e.pastas.every((p) => typeof p === 'string'))
          : []
      }
    }
    // docs/PLANO-IA-ENXUTA.md: a .IA que esta sessão não escreve (fase comum).
    protegerIA = Array.isArray(msg.protegerIA) ? msg.protegerIA.filter((x) => typeof x === 'string') : null
    raizesExtras = Array.isArray(msg.raizesExtras) ? msg.raizesExtras.filter((x) => typeof x === 'string') : null
    // Rodada 0 da REIN (28/10, item J): o dev da fase 3 criou `~/atividades/pendencia-ctrle-no-cabecalho-da-os/provas/` — pasta solta na
    // raiz das atividades. A Arquiteta manda a pasta desta atividade e a pasta-mãe; o envelope (`avaliarPastaDaAtividade`) recusa
    // escrever fora de `<atividade>/provas/` e ler ou escrever em outra atividade.
    pastaDaAtividade = typeof msg.pastaDaAtividade === 'string' && msg.pastaDaAtividade ? msg.pastaDaAtividade : null
    pastaDasAtividades = typeof msg.pastaDasAtividades === 'string' && msg.pastaDasAtividades ? msg.pastaDasAtividades : null
    // Modo teste (rodada 1 da REIN, 28/10): as pastas das outras rodadas da referência — o envelope recusa lê-las (`pastasEscondidas`).
    pastasEscondidas = Array.isArray(msg.pastasEscondidas) ? msg.pastasEscondidas.filter((x) => typeof x === 'string' && x) : []
    // 06/11 (segunda atividade teste): os valores que o teste da fase cita no plano; o gancho de parada confere se o diff os tem.
    valoresDoTeste = Array.isArray(msg.valoresDoTeste) ? msg.valoresDoTeste.filter((x) => typeof x === 'string' && x).slice(0, 40) : []
    // Fase de documentação: as ADRs que já existem (aceita não se edita, só se supera).
    // A base de cada pasta com ADRs (2026-10-26): quando a Arquiteta manda o mapa, ele é a única fonte — num projeto com vários
    // repositórios a base é de cada um, e a de `branchBaseArg` é só a do repositório da fase.
    const basesDasAdrs = msg.basesDasAdrs && typeof msg.basesDasAdrs === 'object' ? Object.fromEntries(Object.entries(msg.basesDasAdrs).filter(([, b]) => typeof b === 'string' && b)) : null
    adrsExistentes = Array.isArray(msg.adrsExistentes) ? adrsQueJaEstavamNoGit(msg.adrsExistentes.filter((x) => typeof x === 'string'), basesDasAdrs) : null
    // Provas de teste e contêineres (ver `provas` abaixo): só chega quando a Arquiteta sabe a pasta da atividade.
    const p = msg.provas && typeof msg.provas === 'object' ? msg.provas : null
    provas =
      p && typeof p.pasta === 'string' && p.pasta && typeof p.papel === 'string' && typeof p.rotulo === 'string'
        ? {
            pasta: p.pasta,
            papel: p.papel,
            rotulo: p.rotulo,
            comandos: Array.isArray(p.comandos) ? p.comandos.filter((x) => typeof x === 'string') : [],
            imagens: Array.isArray(p.imagens) ? p.imagens.filter((x) => typeof x === 'string') : []
          }
        : null
    // O observador do `observar_projeto`: quantas ferramentas a sessão usa ao todo.
    limiteDeFerramentas = Number.isInteger(msg.limiteDeFerramentas) && msg.limiteDeFerramentas > 0 ? msg.limiteDeFerramentas : null
    // Só muda o texto da recusa de quem só lê (revisor ou observador).
    // `documentacao` (G29, decisão 9): a sessão do `documentar` da Arquiteta — o envelope só deixa escrever documento.
    // `observador-po` (G29 melhorias por agente, item 16): o observador da PO — o envelope só deixa ler README, docs, textos de interface e telas.
    papel = msg.papel === 'observador' ? 'observador' : msg.papel === 'observador-po' ? 'observador-po' : msg.papel === 'documentacao' ? 'documentacao' : null
    const pedido = Buffer.from(msg.pedidoBase64, 'base64').toString('utf8')
    // Dois jeitos de a sessão ganhar contrato, e a diferença importa:
    //
    //  - `systemPromptBase64` — é uma FASE de atividade. Quem monta é a
    //    arquiteta, que já leu a metodologia e acrescentou o "isto é a fase N".
    //  - `contratoDoExecutor: true` — é um pedido AVULSO
    //    (`trabalhar_no_projeto`). Desde a 8.6 o contrato não vem mais do
    //    Windows: ele é lido aqui, do `/home/jean/metodologia.md` (§0.6). O
    //    lado local decide SE a sessão leva contrato; o que ele diz é assunto
    //    da VPS.
    //
    // Sem nenhum dos dois a sessão roda sem contrato — é o caso do
    // `discovery_projeto`, que já era assim e tem prompt próprio.
    const systemPrompt = msg.systemPromptBase64
      ? Buffer.from(msg.systemPromptBase64, 'base64').toString('utf8')
      : undefined
    main(pedido, systemPrompt, msg.contratoDoExecutor === true).catch((err) => {
      if (turnoJaEnviado) return // o turno-fim já saiu e a saída está agendada; o erro é só a sessão cortada caindo

      // `interrupt()` faz o SDK lançar de dentro do laço — o que chega aqui é
      // um erro cru com stack, e no espelho isso parecia falha, não parada a
      // pedido. Só no modo destacado, de propósito: o caminho local está fora
      // do escopo da 8.4 e tem que continuar idêntico. Vale unificar quando o
      // local sair do ar (§0.6.1 já aposenta o `host: 'local'`).
      if (modoDestacado && foiInterrompido) {
        enviar({
          event: 'turno-fim',
          sessionId: sessaoAtual,
          custoUsd: 0,
          resultado: 'Sessão interrompida — o turno foi cortado no meio.',
          subtype: 'interrompido'
        })
        process.exit(0)
      }
      enviar({ event: 'erro', mensagem: String(err?.stack || err) })
      process.exit(1)
    })
  } else if (msg.cmd === 'permissao-resposta') {
    const resolver = pendentes.get(msg.id)
    if (resolver) {
      pendentes.delete(msg.id)
      resolver({ aprovado: msg.aprovado === true, motivo: msg.motivo })
    }
  } else if (msg.cmd === 'interromper') {
    foiInterrompido = true
    queryAtual?.interrupt().catch(() => {})
  }
})

/** Preenchido no `main` quando o modo é destacado; `null` no modo local. */
let decidirLocalmente = null
/** 21/11: `registroDaRecusa` do bundle do envelope (o comando recusado, mascarado e cortado, para o evento `permissao-decidida`); sem ele o evento sai como sempre. */
let registroDaRecusa = () => ({})
/** Dez/2026: `caminhosParaConferirNoDisco` do bundle do envelope (os caminhos do pedido, resolvidos como a guarda da ficha os lê), para o hook pedir o `realpath` ao disco. */
let caminhosParaConferirNoDisco = () => []

/**
 * O `realpath` de um caminho que pode nem existir ainda (o `Write` cria o arquivo): o do ancestral mais fundo que existe, com o resto
 * colado. Link de arquivo ou de pasta que já está no disco aparece aqui; o envelope não toca o disco, então quem sabe é o hook.
 */
function realpathAteOndeExiste(abs) {
  let atual = abs
  const resto = []
  for (let i = 0; i < 64; i++) {
    try {
      return [realpathSync(atual), ...resto.reverse()].join('/').replace(/\/\/+/g, '/')
    } catch {
      const pai = dirname(atual)
      if (pai === atual) return null
      resto.push(basename(atual))
      atual = pai
    }
  }
  return null
}

/** Dez/2026: só o que um link muda (o real difere do texto) interessa à guarda da ficha; o resto ela já vê pelo texto. */
function caminhosReaisDoPedido(toolName, input, ctx) {
  try {
    const reais = []
    for (const c of caminhosParaConferirNoDisco(toolName, input, ctx)) {
      const r = realpathAteOndeExiste(c)
      if (r && r !== c) reais.push(r)
    }
    return reais
  } catch {
    return []
  }
}

/**
 * Esta sessão é um REVIEW (etapa 8.7a): mesmo envelope, sem escrever nada.
 *
 * Vem no pedido e não por argv porque é uma propriedade do PEDIDO — a mesma
 * ponte, a mesma máquina, o mesmo chão; o que muda é o papel de quem foi
 * chamado. E porque a lição de §6.2 vale aqui também: mais um posicional é
 * mais uma chance de a ordem chegar trocada depois de atravessar tmux e sh.
 */
let somenteLeitura = false
let esforco = null

/**
 * Os `comandosDeTeste` do ambiente desta atividade (G23 §2,
 * docs/G23-REVIEW-AVALIADO-E-TESTES.md) — extras que `ehComandoDeTeste`
 * (dentro do `decidir` bundlado, ver `decidirNaVps`) aceita por igualdade
 * exata, além dos corredores comuns. `[]` até `main` preencher pelo `msg`
 * recebido no `stdin`; só faz diferença quando `somenteLeitura` também é
 * `true` — fora do papel de revisor o envelope nem olha este campo.
 */
let comandosDeTeste = []

/**
 * Onde guardar a saída dos testes desta sessão e de quais imagens docker cuidar (2026-10-25): `pasta` é
 * `<pasta da atividade>/provas`, `papel` é `executor` ou `revisor`, `rotulo` a fase (`fase3`, `final`), `comandos` os comandos de
 * teste e de verificação DECLARADOS no ambiente e `imagens` as imagens docker deles. `null` = sessão sem esse cuidado (pedido
 * avulso, observador, fase em paralelo — onde duas sessões dividem a mesma imagem e a hora não separa quem criou o quê).
 */
let provas = null
/** Criado no `main` quando há `provas`; `encerrarProvas` roda uma vez só, em qualquer jeito de a sessão acabar. */
let guardaDeConteineres = null
let provasEncerradas = false
function encerrarProvas() {
  if (provasEncerradas || !guardaDeConteineres) return
  provasEncerradas = true
  try {
    const { removidos } = guardaDeConteineres.encerrar()
    // Só ids e nomes: nada do conteúdo do contêiner. É o que deixa a Mikoshi dizer "removi N contêiner(es) de teste desta sessão".
    if (removidos?.length) enviar({ event: 'conteineres-removidos', removidos })
  } catch {
    // limpar é cuidado extra; nunca derruba a sessão
  }
}

/** docs/PLANO-MULTI-REPO.md, fase 6 — `null` em projeto de uma pasta só. */
let regrasDosRepositorios = null

/** docs/PLANO-IA-ENXUTA.md — `null` na fase de documentação e no pedido avulso. */
let protegerIA = null
// Pastas fora da raiz que esta sessão pode LER (o observador lê a pasta da atividade e o backlog, 2026-10-23).
let raizesExtras = null
/** A pasta desta atividade e a pasta-mãe das atividades (item J, 28/10): escrita de prova só em `<atividade>/provas/`. */
let pastaDaAtividade = null
let pastasEscondidas = []
let valoresDoTeste = []
let pastaDasAtividades = null

/** As decisões (ADR) existentes — só na fase de documentação. */
let adrsExistentes = null

/**
 * "ADR que já existe" é a que já está na BASE do repositório no remoto (`origin/<base>`), não a que uma fase anterior desta
 * atividade acabou de escrever. A lista da Arquiteta lê a pasta, e na fase 3a da migração das duas bases (2026-10-20) as 13 ADRs
 * novas, ainda não commitadas, ficaram trancadas para a fase de correção do review final.
 *
 * Caso real (REIN, 26/10): uma atividade de documentação escreveu a ADR `2026-10-24-busca-leve-de-cliente.md` (`Status: aceita`)
 * na branch dela; o review achou erros e o Jean recusou o merge. A atividade nova, aberta com `partir_de` nessa branch, tinha a
 * ADR no HEAD — e a regra "existe no HEAD" a tratava como aceita e imutável, embora ela nunca tivesse chegado à base. Só quem
 * já entrou na base é decisão aceita; o que só existe na branch da atividade (ou numa branch de que ela parte) ainda é rascunho
 * dela e se corrige antes do merge. A ref é a do clone: a Mikoshi faz `git fetch origin <base>` ao criar a branch, mas uma base
 * que avançou depois só aparece aqui no próximo fetch.
 *
 * A base vem de `basesPorPasta` (pasta do repositório -> base, montada pela Arquiteta com a base de CADA repositório) e, sem o
 * mapa, de `branchBaseArg`. Sem base conhecida, ou sem a ref `origin/<base>` no clone, vale o HEAD de antes. Fora de git (a raiz
 * do projeto), a lista fica como veio.
 */
function adrsQueJaEstavamNoGit(lista, basesPorPasta = null) {
  const topos = new Map()
  const topoDe = (dir) => {
    if (!topos.has(dir)) {
      try {
        topos.set(dir, execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim())
      } catch {
        topos.set(dir, null)
      }
    }
    return topos.get(dir)
  }
  const chave = (p) => {
    const n = resolve(p).replace(/\\/g, '/').replace(/\/+$/, '')
    return process.platform === 'win32' ? n.toLowerCase() : n
  }
  const porPasta = basesPorPasta ? new Map(Object.entries(basesPorPasta).map(([p, b]) => [chave(p), b])) : null
  const baseDe = (topo) => (porPasta ? porPasta.get(chave(topo)) : branchBaseArg) || null
  const refs = new Map()
  const refDaBase = (topo, base) => {
    const k = `${topo} ${base}`
    if (!refs.has(k)) {
      try {
        execFileSync('git', ['-C', topo, 'rev-parse', '--verify', '--quiet', `refs/remotes/origin/${base}^{commit}`], { stdio: 'ignore' })
        refs.set(k, `origin/${base}`)
      } catch {
        refs.set(k, null)
      }
    }
    return refs.get(k)
  }
  return lista.filter((caminho) => {
    const topo = existsSync(dirname(caminho)) ? topoDe(dirname(caminho)) : null
    if (!topo) return true
    const base = baseDe(topo)
    const ref = (base && refDaBase(topo, base)) || 'HEAD'
    try {
      execFileSync('git', ['-C', topo, 'cat-file', '-e', `${ref}:${relative(topo, caminho).split(sep).join('/')}`], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  })
}

/**
 * O teto de ferramentas da sessão — só o observador do `observar_projeto`
 * (2026-10-19): a lista da Arquiteta (até 10) mais até 10 leituras de pista.
 * Passado o teto, a chamada é negada e ele responde com o que já tem.
 */
let limiteDeFerramentas = null
/** `'observador'` para a sessão do `observar_projeto` (`'observador-po'` quando é da PO), `'documentacao'` para a do `documentar`; o resto, sem papel declarado. */
let papel = null
let ferramentasUsadas = 0

/**
 * A branch atual do repositório em `cwd` — só quando o comando TEM CARA de
 * `git push`/`git merge` (G8.8.8b, `avaliarGitPush`/`ehGitMerge` em
 * envelope.ts). Rodar `git rev-parse` a cada chamada de ferramenta seria
 * gasto para nada: a imensa maioria não é git, e o próprio `decidir` já sabe
 * ignorar `branchAtual` quando ele não vem — este filtro aqui é só para não
 * pagar o processo extra à toa. Falha muda (`cwd` fora de um repo git,
 * timeout) devolve `undefined`: o envelope trata a ausência como "não sei
 * dizer que é seguro", nunca como "pode".
 */
function branchAtualSeRelevante(input) {
  const cru = typeof input?.command === 'string' ? input.command : typeof input?.script === 'string' ? input.script : ''
  if (!/\bgit\b[^|;&\n]*\b(?:push|merge)\b/i.test(cru)) return undefined
  try {
    return execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8', timeout: 5000 }).trim()
  } catch {
    return undefined
  }
}

/**
 * Modo destacado: decide aqui, na hora, sem perguntar a ninguém.
 *
 * A mensagem de negação é a MESMA que a Mikoshi montava (trabalho.ts) — a
 * sessão precisa do motivo para relatar em vez de insistir (§5.4).
 */
/** A pasta temporária do Claude Code deste usuário (`/tmp/claude-<uid>`), onde ficam as saídas das tarefas em segundo plano. Fora do Linux, nada. */
function pastaDeTarefasDoClaude() {
  return typeof process.getuid === 'function' ? [`/tmp/claude-${process.getuid()}`] : []
}

function ctxDoEnvelope(input) {
  return {
    raiz: raizEnvelope,
    // A pasta em que a sessão realmente roda: o piso do cofre resolve o caminho relativo contra ela (`cat acessos/x` com a sessão no home é o cofre).
    pastaDaSessao: process.cwd(),
    somenteLeitura,
    ...(papel ? { papel } : {}),
    // O observador da PO resolve caminho relativo contra a pasta do projeto (`leitura-da-po.ts`); os outros papéis não olham este campo sem as regras de repositório.
    ...(papel === 'observador-po' ? { cwd: process.cwd() } : {}),
    comandosDeTeste,
    branchAtual: branchAtualSeRelevante(input),
    branchBase: branchBaseArg || undefined,
    ...(regrasDosRepositorios ? { ...regrasDosRepositorios, cwd: process.cwd() } : {}),
    ...(protegerIA?.length ? { protegerIA, cwd: process.cwd() } : {}),
    // Dez/2026: a ficha do projeto (`.IA/environment/*.json`) só é escrita pela fase de DOCUMENTAÇÃO do onboarding: ela chega com
    // `adrsExistentes` (a Arquiteta só o manda com `liberarIA`) e sem o papel `documentacao`, que é o `documentar` do fim de atividade (e não a escreve).
    ...(adrsExistentes !== null && papel !== 'documentacao' ? { liberarFicha: true } : {}),
    // BT (AVALIACAO-FECHAMENTO-REIN, 30/10): a saída de uma tarefa em segundo plano do próprio Claude Code fica em
    // `/tmp/claude-<uid>/…/tasks/*.output`; o revisor rodou a suíte em segundo plano, não pôde ler a saída e a rodou de novo (5 min).
    raizesExtras: [...(raizesExtras ?? []), ...pastaDeTarefasDoClaude()],
    ...(pastaDaAtividade ? { pastaDaAtividade, ...(pastaDasAtividades ? { pastaDasAtividades } : {}) } : {}),
    ...(pastasEscondidas.length ? { pastasEscondidas } : {}),
    ...(adrsExistentes?.length ? { adrsExistentes, cwd: process.cwd() } : {})
  }
}

/**
 * 14/11 (ponto 5 da avaliação da semana, E1): o texto que a sessão recebe quando o envelope recusa. Até aqui toda recusa dizia "Não
 * tente contornar — encerre relatando", e em 25 dos 58 bloqueios do dev na semana ele parou ali, mesmo quando o lugar certo estava
 * logo ao lado (`/tmp` → a pasta de provas; `../` → o caminho absoluto; fora de `api/v1` → dentro dela). A recusa de FORMA (o
 * envelope diz `tipo: 'forma'` e a `dica`) manda refazer pelo caminho certo; a de PISO (segredo, sistema, rede, plataforma, push,
 * papel só de leitura — e qualquer recusa sem tipo, de um envelope antigo) continua mandando encerrar relatando.
 */
function textoDaRecusa(motivo, tipo, dica) {
  if (tipo === 'forma' && dica) {
    return `Fora do envelope desta sessão: ${motivo}. Refaça com o caminho certo: ${dica}. (Só se não houver caminho certo para o que você precisa, encerre relatando o que ficou pendente e por quê.)`
  }
  return `Fora do envelope desta sessão: ${motivo}. Não tente contornar — encerre relatando o que ficou pendente e por quê.`
}

/**
 * G.22 (2026-09-13) — a porta que o SDK NÃO pula: um hook `PreToolUse`.
 *
 * O `canUseTool` só é consultado quando o Claude Code acha que precisa pedir
 * permissão; o que ele considera leitura (`cat x`, `ls`, `git status`, `Read`)
 * ele aprova sozinho, sem chamar ninguém. Medido nos logs do ctrle2: 96 de 160
 * chamadas de uma atividade passaram sem `permissao-decidida`, e na prova
 * `cat teste-g22/.env` e `Read` no mesmo arquivo devolveram o valor — o piso de
 * segredo (e o de `~/acessos`, e o chão) não valia para leitura.
 *
 * O hook roda em TODA chamada, antes dessa aprovação automática. Ele só
 * NEGA: quando o envelope diz `estacionar`, devolve `deny` com o mesmo motivo;
 * em qualquer outro caso devolve `{}` e o fluxo segue como sempre — o
 * `canUseTool` continua dono de `liberar-com-copia` (a lixeira) e do evento de
 * sempre, sem cópia nem evento em dobro.
 */
function hookDoEnvelope() {
  return async (entrada) => {
    if (!decidirLocalmente || entrada?.hook_event_name !== 'PreToolUse') return {}
    const toolName = entrada.tool_name
    const input = entrada.tool_input ?? {}
    if (limiteDeFerramentas && ++ferramentasUsadas > limiteDeFerramentas) {
      enviar({ event: 'permissao-decidida', toolName, acao: 'estacionar', motivo: `teto de ${limiteDeFerramentas} leituras da observação`, via: 'hook', guardados: 0, ...registroDaRecusa(input, 'estacionar') })
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `Teto de ${limiteDeFerramentas} leituras desta observação atingido. Responda agora com o que já tem; o que ficou sem ver vai na resposta como "não verifiquei".`
        }
      }
    }
    // `somenteLeitura: false` DE PROPÓSITO: o hook é para o piso e o chão, que
    // precisam valer também para leitura. A trava "revisão só lê" continua no
    // `canUseTool` — escrita nunca é aprovada sozinha pelo SDK, então ela
    // sempre passa por lá. Aplicada aqui, ela usava a régua do `risco.ts`
    // (bem mais estreita que "leitura") e negou `git log`, `grep` e
    // `git worktree list` ao revisor (sub-atividade do ctrle2, 2026-09-13).
    // `entrada.cwd`: a pasta em que o shell da sessão ESTÁ agora. Um `cd Core` fica de um comando para o outro (o Claude Code só volta
    // para a pasta da sessão quando o `cd` sai dela), e o piso do cofre resolve o caminho relativo contra a pasta de verdade.
    const pastaAgora = typeof entrada.cwd === 'string' && entrada.cwd.startsWith('/') ? entrada.cwd : process.cwd()
    const ctxDoHook = { ...ctxDoEnvelope(input), pastaDaSessao: pastaAgora, somenteLeitura: false }
    // Dez/2026: link que já existe (arquivo ou pasta) e dá na ficha: o `realpath` dos operandos vai ao envelope, que não toca o disco.
    const reais = ctxDoHook.liberarFicha ? [] : caminhosReaisDoPedido(toolName, input, ctxDoHook)
    const decisao = decidirLocalmente(toolName, input, reais.length ? { ...ctxDoHook, caminhosReais: reais } : ctxDoHook)
    if (decisao.acao !== 'estacionar') return {}
    enviar({ event: 'permissao-decidida', toolName, acao: 'estacionar', motivo: decisao.motivo, tipo: decisao.tipo, via: 'hook', guardados: 0, ...registroDaRecusa(input, 'estacionar') })
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: textoDaRecusa(decisao.motivo, decisao.tipo, decisao.dica)
      }
    }
  }
}

/**
 * 20/11 (camada 2 do vazamento de assinatura): o `PreToolUse` que recusa `git commit`/`merge`/`tag` cuja mensagem traz assinatura de
 * agente (`Co-Authored-By: Claude`, `Generated with [Claude Code]`…). O Claude Code, dentro da sessão, manda o agente pôr o rodapé
 * ("o aviso do sistema pediu"); a camada 1 (`comSemAtribuicao`) desliga isso, e este gancho pega o que o modelo escrever mesmo assim.
 *
 * Roda em TODA sessão da ponte (também sem envelope): não depende de `decidirLocalmente`, porque o commit com assinatura é defeito em
 * qualquer modo. A regra mora em `rastros.ts` (bundle próprio, `rastros.bundle.mjs`); sem o bundle o gancho deixa passar e avisa — a
 * camada 3 (conferência antes do cartão de merge) ainda cobre. Em `git commit -F <arquivo>` lê o arquivo (até 64 KB, relativo ao
 * `cwd` da chamada); arquivo que não abre (criado por um `cd` antes, outro caminho) fica para a camada 3. `-F -` é heredoc: o texto já está no comando.
 */
let modRastros = null
async function carregarRastros() {
  if (modRastros) return modRastros
  try {
    const mod = await import('./rastros.bundle.mjs')
    if (typeof mod.recusaDeComandoDeGitComAssinatura !== 'function') throw new Error('bundle sem `recusaDeComandoDeGitComAssinatura`')
    modRastros = mod
  } catch (err) {
    enviar({ event: 'aviso', tipo: 'sem-rastros-bundle', texto: `~/mikoshi-ponte/rastros.bundle.mjs não carregou (${String(err?.message || err)}): o gancho de assinatura no commit está desligado; a conferência antes do merge segue valendo. Gere com \`npm run build:ponte\`.` })
  }
  return modRastros
}

function hookDoCommit() {
  return async (entrada) => {
    if (entrada?.hook_event_name !== 'PreToolUse' || entrada.tool_name !== 'Bash') return {}
    const comando = String(entrada.tool_input?.command ?? '')
    if (!/\bgit\b/.test(comando)) return {}
    const mod = await carregarRastros()
    if (!mod) return {}
    let doArquivo
    if (mod.ehComandoGitQueGravaMensagem(comando)) {
      const arq = mod.arquivoDeMensagemDoComando(comando)
      if (arq) {
        try {
          const caminho = resolve(entrada.cwd || process.cwd(), arq)
          if (statSync(caminho).size <= 64 * 1024) doArquivo = readFileSync(caminho, 'utf8')
        } catch {
          // não abre aqui: a camada 3 confere o `git log` antes do merge
        }
      }
    }
    const recusa = mod.recusaDeComandoDeGitComAssinatura(comando, doArquivo)
    if (!recusa) return {}
    enviar({ event: 'assinatura-barrada', toolName: entrada.tool_name, via: 'hook' })
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: recusa } }
  }
}

/**
 * 06/11 (atividade teste do Laboratório, item 11): o gancho de PARADA da sessão do dev. Antes de ele entregar, o diff da pasta
 * (o que mudou desde o último commit, e os arquivos novos) passa pela mesma régua do `julgar_fase` (`rastrosNoCodigo`): o
 * repositório do projeto não fala da plataforma. Achou rastro, a sessão não termina — o dev troca as linhas ali mesmo. Antes a
 * recusa vinha só no julgamento e custava uma tentativa inteira (sessão nova, uns 3 minutos) para trocar um comentário.
 * Duas vezes no máximo: a terceira entrega passa, e o julgamento recusa como antes.
 * Com o rastro limpo, confere uma vez os VALORES que o teste da fase cita no plano (`valoresDoTeste`, segunda atividade teste:
 * as viradas de data que o dev pulou). Uma parada só, porque é conferência de texto e pode ser falso alarme.
 */
/**
 * 08/11 (Laboratório, comando resumo): a última fala do dev, para a parada saber que ele parou DE PROPÓSITO. O dev escreveu a DÚVIDA
 * certa ("o commit 01f55cf não está na branch: trago ou sigo sem?"), e a conferência dos valores do teste o mandou de volta escrever os
 * casos — a resposta final virou "Continuo parado na DÚVIDA anterior…", e a plataforma tratou a volta como fase entregue.
 */
let ultimaFalaDoDev = ''
// A regra (`RE_PARADA_DE_PROPOSITO`) mora em `provas-e-conteineres.mjs`: a mesma serve à escolha do texto final do turno do dev.
let ultimaParadaDeProposito = ''

function hookDoRastro() {
  let vezes = 0
  let valoresConferidos = false
  return async (entrada) => {
    if (entrada?.stop_hook_active || vezes >= 2) return {}
    // DÚVIDA ou IMPASSE: o dev parou sem escrever código de propósito — nem o rastro nem os valores do teste têm o que cobrar.
    if (RE_PARADA_DE_PROPOSITO.test(ultimaFalaDoDev)) return {}
    let mod
    try {
      mod = await import('./envelope.bundle.mjs')
    } catch {
      return {}
    }
    if (typeof mod.rastrosNoCodigo !== 'function') return {}
    const diff = diffDaPasta(process.cwd())
    const rastros = mod.rastrosNoCodigo(diff)
    if (!rastros.length) {
      // Os valores do teste: UMA parada só (é conferência de texto, pode ser falso alarme), e só depois que o rastro está limpo.
      if (valoresConferidos || !valoresDoTeste.length || typeof mod.valoresAusentesDoDiff !== 'function') return {}
      valoresConferidos = true
      const aviso = mod.avisoDeValoresAusentes(mod.valoresAusentesDoDiff(valoresDoTeste, diff))
      if (!aviso) return {}
      enviar({ event: 'valores-na-parada', vez: 1 })
      return { decision: 'block', reason: `Antes de entregar: ${aviso} Escreva os casos que faltam, rode o teste da fase de novo e entregue.` }
    }
    vezes++
    enviar({ event: 'rastro-na-parada', n: rastros.length, vez: vezes })
    return {
      decision: 'block',
      reason:
        'Antes de entregar: o código que você escreveu cita a plataforma. O repositório do projeto não fala da Mikoshi, dos agentes, de fase, rodada, review ou critério — nem em comentário nem em nome de teste. ' +
        `Troque TODAS estas linhas, dizendo o que o código faz ou o porquê de negócio, rode o teste da fase de novo e entregue:\n${mod.listaDosRastros(rastros)}`
    }
  }
}

/** O que mudou na pasta desde o último commit, em diff unificado, com os arquivos novos (não rastreados) como linhas acrescentadas. */
function diffDaPasta(pasta) {
  const rodar = (args) => {
    try {
      return execFileSync('git', args, { cwd: pasta, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      return ''
    }
  }
  let diff = rodar(['diff', 'HEAD'])
  for (const arq of rodar(['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean)) {
    try {
      const conteudo = readFileSync(join(pasta, arq), 'utf8')
      if (conteudo.length > 512 * 1024 || conteudo.includes('\u0000')) continue
      diff += `\n+++ b/${arq}\n${conteudo.split('\n').map((l) => `+${l}`).join('\n')}\n`
    } catch {
      // ilegível: fica de fora
    }
  }
  return diff
}

function decidirNaVps(toolName, input) {
  const decisao = decidirLocalmente(toolName, input ?? {}, ctxDoEnvelope(input))
  const guardados =
    decisao.acao === 'liberar-com-copia' ? guardarCopias(decisao.caminhos ?? []) : 0

  // A Mikoshi não decide mais, mas continua sendo a JANELA (§0.2): sem este
  // evento, o espelho e o log perderiam de vista permissão nenhuma.
  enviar({
    event: 'permissao-decidida',
    toolName,
    acao: decisao.acao,
    motivo: decisao.motivo,
    ...(decisao.acao === 'estacionar' && decisao.tipo ? { tipo: decisao.tipo } : {}),
    caminhos: decisao.acao === 'liberar-com-copia' ? decisao.caminhos : undefined,
    guardados,
    // 21/11: o comando recusado (ou o caminho do Write/Edit), mascarado e cortado — ver `registroDaRecusa` em envelope.ts.
    ...registroDaRecusa(input, decisao.acao)
  })

  if (decisao.acao === 'estacionar') {
    return {
      behavior: 'deny',
      message: textoDaRecusa(decisao.motivo, decisao.tipo, decisao.dica)
    }
  }
  return { behavior: 'allow', updatedInput: input }
}

/** Serializa o pedido para o outro lado do túnel — não decide nada aqui. */
const canUseTool = async (toolName, input, ctx) => {
  if (decidirLocalmente) return decidirNaVps(toolName, input)

  const id = String(proximoId++)
  enviar({
    event: 'permissao-pedido',
    id,
    toolName,
    input,
    title: ctx.title,
    description: ctx.description
  })
  const resposta = await new Promise((resolve) => {
    pendentes.set(id, resolve)
    setTimeout(() => {
      if (pendentes.has(id)) {
        pendentes.delete(id)
        resolve({ aprovado: false, motivo: 'a Mikoshi não respondeu a tempo' })
      }
    }, PERMISSAO_TIMEOUT_MS)
  })
  // A negação agora vem com MOTIVO (docs/G8-MIKOSHI-SERVIDOR.md §5): fora do
  // envelope, quem responde é o envelope.ts do lado da Mikoshi, na hora — e a
  // sessão precisa saber POR QUE para relatar em vez de tentar de novo.
  return resposta.aprovado
    ? { behavior: 'allow', updatedInput: input }
    : {
        behavior: 'deny',
        // E1: o tipo e a dica só chegam aqui quando o lado da Mikoshi os manda na resposta; sem eles, vale como piso.
        message: resposta.motivo ? textoDaRecusa(resposta.motivo, resposta.tipo, resposta.dica) : 'O Jean negou esta ação.'
      }
}

/**
 * O contrato do executor, lido do lugar vivo NA VPS (etapa 8.6, §0.6).
 *
 * Só no modo destacado: `raizEnvelope` é o `/home/jean` que a Mikoshi manda, e
 * é ele que diz onde procurar. Num projeto `host: 'local'` esta ponte roda no
 * Windows, onde os documentos vivos não existem mais — e esse caminho está
 * aposentado de qualquer forma (§0.6.1).
 */
async function carregarContratoDoExecutor() {
  try {
    const mod = await import('./metodologia.bundle.mjs')
    const { executor } = mod.carregarContratos(raizEnvelope, join(homedir(), 'mikoshi-ponte'))
    return executor || undefined
  } catch (err) {
    // Degrada em vez de parar: sem contrato a sessão avulsa fica cega para a
    // `.IA` (§0.3.3), o que é ruim — mas ainda faz o que foi pedido, e o aviso
    // fica no fluxo de eventos para alguém ver.
    enviar({
      event: 'erro',
      mensagem: `segui sem o contrato do executor (${raizEnvelope}/metodologia.md): ${String(err?.message || err)}`
    })
    return undefined
  }
}

async function main(pedido, systemPrompt, contratoDoExecutor) {
  if (modoDestacado) {
    decidirLocalmente = await carregarEnvelope()
    // Sem envelope não dá para seguir: o modo destacado não tem para quem
    // perguntar, e liberar tudo por falta de juiz seria o oposto do §5. O
    // evento `erro` já foi emitido com o comando que conserta.
    if (!decidirLocalmente) process.exit(1)
    if (sentinelaArg) observarSentinela(sentinelaArg)
  }

  if (provas) {
    guardaDeConteineres = criarGuardaDeConteineres({ imagens: provas.imagens })
    try {
      guardaDeConteineres.iniciar()
    } catch {
      // sem docker nesta máquina: o guarda fica inerte
    }
    // Qualquer saída do processo (fim normal, erro, interrupção) passa por aqui; `exit` é síncrono, e o docker também é.
    process.on('exit', encerrarProvas)
  }

  const carregar = modoDestacado && contratoDoExecutor
  const prompt = systemPrompt ?? (carregar ? await carregarContratoDoExecutor() : undefined)

  queryAtual = query({
    prompt: pedido,
    options: {
      ...(modeloArg ? { model: modeloArg } : {}),
      ...(esforco ? { effort: esforco } : {}),
      ...(prompt ? { systemPrompt: prompt } : {}),
      // Os hooks dos repositórios (`.claude/settings.json`) também rodam aqui — o
      // SDK carrega as configurações do projeto. `MIKOSHI_SESSAO` diz a eles que
      // esta é uma sessão da Mikoshi, governada pelo envelope desta ponte: o
      // `docs-protegidos.sh` deixa passar a fase de documentação, e o
      // `parar-sem-review.sh` não cobra review do executor (quem revisa é o revisor da ponte).
      // 15/11 (avaliação de 14/11, item A1): a sessão só de leitura (revisor, observador) não sobe contêiner, então o contêiner vivo que o hook
      // de parada do repositório (`nada-rodando.sh`) vê é sempre de OUTRA sessão — a suíte inteira roda em paralelo ao review final. Sem isto o
      // hook bloqueava o fim do revisor e o veredito se perdia.
      // 15/11 (rodada 6 da REIN, noite): o executor TAMBÉM leva a variável. Com o ambiente por atividade, a Api do preview (`mikoshi-preview-<pid>-<ts>`,
      // imagem php85 do projeto) fica de pé durante as fases de código, e o `nada-rodando.sh` casa pelo prefixo da imagem: todo dev esbarrava no
      // bloqueio, e a mensagem ("docker rm -f <nome>") o empurrava a derrubar o ambiente da atividade (o Haiku da fase 3 recusou; outro poderia obedecer).
      // O contêiner que a SESSÃO do dev cria segue limpo pelo `guardaDeConteineres` (só os da janela das chamadas dele; nunca `mikoshi-preview-*` / `ctrle7-copia-*`).
      env: {
        ...process.env,
        MIKOSHI_SESSAO: papel === 'observador' || papel === 'observador-po' ? 'observador' : somenteLeitura ? 'revisor' : 'executor',
        NADA_RODANDO_SEM_DOCKER: '1'
      },
      permissionMode: 'default',
      canUseTool,
      // G.25 §12 item 1 (rodada 4f) — o executor (e o revisor, que roda por
      // este mesmo `main`, `somenteLeitura`) não tem subagente, agendamento
      // nem outra sessão: o caso do "teste complexo" foi a fase 4 abrindo
      // `Agent`, agendando `ScheduleWakeup` e chamando `ListAgents`, e dali
      // em diante o SDK passou a negar as chamadas seguintes com uma
      // mensagem genérica que não é a do envelope (ver `permissao-negada-
      // pelo-sdk` mais abaixo). A Arquiteta já nega estas pelo nome
      // (`ponte-arquiteta.mjs`, `subagentes`); aqui era a porta que faltava.
      // 06/11 (terceira e quarta atividades teste): a sessão de documentação tentou abrir uma Skill nas duas e o envelope negou.
      // Ela só escreve documento com Write/Edit: a Skill sai da lista dela antes de ser oferecida.
      disallowedTools: papel === 'documentacao' ? [...FERRAMENTAS_DE_HARNESS, 'Skill'] : FERRAMENTAS_DE_HARNESS,
      // G.22: só no modo destacado (onde há envelope aqui). O caminho local
      // continua perguntando à Mikoshi pelo `canUseTool`, como sempre.
      // 06/11: a sessão do dev (não o revisor nem o observador) confere o rastro antes de entregar (`hookDoRastro`).
      // 20/11: `hookDoCommit` vale em toda sessão (a assinatura de agente no commit do cliente é defeito em qualquer modo); o do envelope só no destacado.
      hooks: { PreToolUse: [{ hooks: [hookDoCommit(), ...(decidirLocalmente ? [hookDoEnvelope()] : [])] }], ...(decidirLocalmente && !somenteLeitura && papel !== 'observador' && papel !== 'observador-po' ? { Stop: [{ hooks: [hookDoRastro()] }] } : {}) },
      // 20/11 (camada 1): sem o rodapé de coautoria nem o de PR que o Claude Code manda o agente escrever.
      settings: comSemAtribuicao(),
      ...(sessaoArg ? { resume: sessaoArg } : {})
    }
  })

  let sessionId = sessaoArg || null
  let custoUsd = 0
  /** 16/11 (rodada 9, item 9): o `total_cost_usd` BRUTO desta chamada (a medição o confere contra o custo da chamada). */
  let custoAcumuladoDaSessao = 0
  let resultadoTexto = ''
  let resultadoFinalDescartado
  // 15/11 (item A2): o último texto do assistente com forma de veredito/resposta (só sessão de leitura) — ver `escolherTextoFinalDoTurno`.
  let ultimoComFormaDeVeredito = ''
  const sessaoDeLeitura = somenteLeitura || papel === 'observador' || papel === 'observador-po'
  let subtype = 'success'

  // G.25 §12 item 1 (rodada 4f) — o nome de cada ferramenta pelo
  // `tool_use_id`, até o `tool_result` correspondente chegar: o
  // `tool_result` da API não carrega nome, só o id (mesmo padrão de
  // `inicioDeFerramenta` em `ponte-arquiteta.mjs`, G.27 §6). É o que deixa
  // `permissao-negada-pelo-sdk` (abaixo) dizer QUAL ferramenta foi negada,
  // não só que alguma foi.
  const nomePorToolUseId = new Map()
  // Instrumentação (2026-10-22): o modelo da sessão, a última frase antes de cada ferramenta (o porquê) e o
  // instante de início (para a duração no fim).
  let modeloDaSessao = modeloArg || null
  let ultimaNarracao = ''
  const inicioPorToolUseId = new Map()
  // O comando de cada Bash de teste/verificação declarado, pelo `tool_use_id`, até o resultado chegar para ser guardado.
  const testePorToolUseId = new Map()

  // 15/11 (rodada 6, achado 3) e 16/11 (item A2): o texto que vale no turno-fim, a partir do `resultadoTexto` e dos textos guardados. Uma função só
  // porque o corte da sessão parada (`aoCortar`, abaixo) escolhe o texto do mesmo jeito que o `result` do SDK.
  const escolherOsTextos = () => {
    const escolhido = escolherTextoFinalDoTurno({ textoFinal: resultadoTexto, ultimoComForma: ultimoComFormaDeVeredito, somenteLeitura: sessaoDeLeitura, subtype })
    resultadoTexto = escolhido.resultado
    resultadoFinalDescartado = escolhido.resultadoFinalDescartado
    // 15/11 (rodada 6, achado 3): a DÚVIDA/IMPASSE do dev não é trocada pela resposta ao gancho de parada.
    const daParada = escolherTextoDaParadaDoDev({ textoFinal: resultadoTexto, ultimaParada: ultimaParadaDeProposito, somenteLeitura: sessaoDeLeitura, subtype })
    if (daParada.resultadoFinalDescartado !== undefined) {
      resultadoTexto = daParada.resultado
      resultadoFinalDescartado = daParada.resultadoFinalDescartado
    }
  }

  // Antes do `turno-fim`: quem lê os eventos dá a sessão por encerrada nele. Uma vez só: o corte da sessão parada e o fim do laço podem chegar juntos.
  const concluirTurno = () => {
    if (turnoJaEnviado) return
    turnoJaEnviado = true
    vigia.parar()
    encerrarProvas()
    enviar({ event: 'turno-fim', sessionId, custoUsd, custoAcumuladoDaSessao, resultado: resultadoTexto, subtype, ...(resultadoFinalDescartado !== undefined ? { resultadoFinalDescartado } : {}) })
    // 15/11: process.exit corta o que ainda está no pipe do stdout quando a máquina engasga; espera o esvaziamento (sem espera fixa,
    // com um teto curto para um pai que não lê não prender a saída).
    const sair = () => process.exit(0)
    setTimeout(sair, 3000).unref()
    process.stdout.write('', sair)
  }

  // 17/11 (fase 3 da REIN): o dev entregou o relato e a sessão não fechou, presa a um laço de espera filho dela (ver `criarVigiaDeSessaoParada`).
  // As duas esperas podem ser trocadas por variável de ambiente só para o teste ter uma ponte de verdade com o SDK falso, sem esperar minutos.
  const msDoAmbiente = (nome, padrao) => (Number(process.env[nome]) > 0 ? Number(process.env[nome]) : padrao)
  const vigia = criarVigiaDeSessaoParada({
    esperaMs: msDoAmbiente('MIKOSHI_ESPERA_FIM_DA_SESSAO_MS', 75_000),
    depoisDeDestravarMs: msDoAmbiente('MIKOSHI_ESPERA_DEPOIS_DE_DESTRAVAR_MS', 45_000),
    aoDestravar: ({ comandos }) => enviar({ event: 'sessao-do-dev-destravada', comandos, motivo: 'a sessão já entregou o texto final e o fim não veio: os processos filhos dela foram encerrados' }),
    aoCortar: ({ comandos }) => {
      // Nem sem os filhos a sessão fechou: o relato que ela já escreveu vale como o resultado do turno. O custo desta chamada não chega (vem no `result`).
      enviar({ event: 'sessao-do-dev-cortada', comandos, motivo: 'a sessão não fechou depois de encerrados os filhos: cortada com o relato que já tinha (custo desta chamada não medido)' })
      resultadoTexto = ultimaNarracao
      subtype = 'success'
      escolherOsTextos()
      try {
        queryAtual?.interrupt().catch(() => {})
      } catch {
        // a sessão já está muda: o corte de baixo resolve
      }
      vigia.matarTudo()
      concluirTurno()
    }
  })

  for await (const msg of queryAtual) {
    vigia.viu(msg, nomePorToolUseId.size)
    if (msg.type === 'system' && msg.subtype === 'init') {
      sessionId = msg.session_id
      sessaoAtual = sessionId
      modeloDaSessao = msg.model ?? modeloDaSessao
      enviar({ event: 'sessao', sessionId, modelo: msg.model })
    } else if (msg.type === 'assistant') {
      // Custo ao vivo (2026-10-19): o uso de cada mensagem vai para a arquiteta,
      // que estima o custo da fase enquanto ela roda — o total real só chega no
      // `turno-fim`, e até lá a tela mostrava US$ 0.
      const uso = msg.message?.usage
      if (uso) {
        enviar({
          event: 'uso',
          modelo: msg.message?.model ?? modeloDaSessao,
          ...(msg.message?.id ? { idMensagem: msg.message.id } : {}),
          uso: {
            input_tokens: uso.input_tokens ?? 0,
            output_tokens: uso.output_tokens ?? 0,
            cache_creation_input_tokens: uso.cache_creation_input_tokens ?? 0,
            cache_read_input_tokens: uso.cache_read_input_tokens ?? 0
          }
        })
      }
      for (const bloco of msg.message?.content ?? []) {
        if (bloco.type === 'text' && bloco.text) {
          ultimaNarracao = bloco.text
          ultimaFalaDoDev = bloco.text
          if (RE_PARADA_DE_PROPOSITO.test(bloco.text)) ultimaParadaDeProposito = bloco.text
          if (sessaoDeLeitura && temFormaDeVeredito(bloco.text)) ultimoComFormaDeVeredito = bloco.text
          enviar({ event: 'texto', texto: bloco.text })
        } else if (bloco.type === 'tool_use') {
          nomePorToolUseId.set(bloco.id, bloco.name)
          inicioPorToolUseId.set(bloco.id, Date.now())
          if (provas && bloco.name === 'Bash' && typeof bloco.input?.command === 'string') {
            const comando = bloco.input.command
            const ehTeste = comandoRodaTesteDeclarado(comando, provas.comandos)
            if (ehTeste) testePorToolUseId.set(bloco.id, comando)
            // A janela de hora de um possível contêiner: qualquer Bash com docker, e o teste declarado mesmo sem a palavra.
            if (ehTeste || /\bdocker\b/.test(comando)) guardaDeConteineres?.abrirChamada(bloco.id)
          }
          enviar({
            event: 'ferramenta-inicio',
            toolUseId: bloco.id,
            nome: bloco.name,
            input: bloco.input,
            modelo: msg.message?.model ?? modeloDaSessao,
            ...(ultimaNarracao ? { porque: ultimaNarracao.replace(/\s+/g, ' ').trim().slice(0, 240) } : {})
          })
        }
      }
    } else if (msg.type === 'user') {
      // A saída real de cada ferramenta (Bash, Read, Edit) — sem isto, o
      // espelho só mostrava "usando Bash…" e nunca o resultado (achado
      // planejando a 7.8.5, docs/G7.8-PALCO.md §7.8.5).
      for (const bloco of msg.message?.content ?? []) {
        if (bloco.type !== 'tool_result') continue
        const texto = textoDoResultado(bloco.content).trim()
        const nomeDaFerramenta = nomePorToolUseId.get(bloco.tool_use_id) ?? null
        nomePorToolUseId.delete(bloco.tool_use_id)
        const iniciouEm = inicioPorToolUseId.get(bloco.tool_use_id)
        inicioPorToolUseId.delete(bloco.tool_use_id)
        guardaDeConteineres?.fecharChamada(bloco.tool_use_id)
        // A saída INTEIRA do teste vai para a pasta da atividade (o evento abaixo corta em 4 KB para o espelho).
        const comandoDoTeste = testePorToolUseId.get(bloco.tool_use_id)
        if (comandoDoTeste !== undefined && provas) {
          testePorToolUseId.delete(bloco.tool_use_id)
          const caminho = gravarProvaDeTeste({
            pasta: provas.pasta,
            papel: provas.papel,
            rotulo: provas.rotulo,
            comando: comandoDoTeste,
            saida: texto || '(sem saída)',
            erro: bloco.is_error === true
          })
          if (caminho) enviar({ event: 'prova-de-teste', caminho, comando: comandoDoTeste.slice(0, 300), erro: bloco.is_error === true })
        }
        // G.25 §12 item 1 — o caso do "teste complexo": depois que o
        // executor abriu ferramenta de harness (§12, `disallowedTools`
        // acima deveria ter barrado ANTES, mas uma sessão retomada de antes
        // desta mudança, ou um bug futuro na lista, não pode voltar a sumir
        // do log), o SDK passou a negar as chamadas SEGUINTES com esta
        // mensagem genérica — que não é a recusa do envelope
        // ("Fora do envelope desta sessão…", `hookDoEnvelope`/`canUseTool`
        // acima) e não gera `permissao-decidida`. Sem este evento, a negação
        // simplesmente some do JSONL e a Arquiteta só vê "o executor parou".
        if (
          texto.startsWith("The user doesn't want to take this action") ||
          texto.includes('STOP what you are doing')
        ) {
          enviar({
            event: 'permissao-negada-pelo-sdk',
            toolName: nomeDaFerramenta,
            resumo: texto.slice(0, 300)
          })
        }
        if (texto) {
          enviar({
            event: 'ferramenta-fim',
            toolUseId: bloco.tool_use_id,
            saida: texto.slice(0, LIMITE_SAIDA),
            // 08/11: o resumo do corredor de teste ("2 failed", "26 passed") fica no FIM da saída; cortada no começo, o vigia do
            // harness (impasse.ts, contador depois do vermelho) não saberia se o teste passou.
            ...(texto.length > LIMITE_SAIDA ? { cauda: texto.slice(-1500) } : {}),
            erro: bloco.is_error === true,
            ...(iniciouEm ? { ms: Date.now() - iniciouEm } : {})
          })
        }
      }
    } else if (msg.type === 'result') {
      subtype = msg.subtype
      resultadoTexto =
        msg.subtype === 'success' ? msg.result : `(terminou com problema: ${motivoDoFimComProblema(msg.subtype)})`
      // 16/11 (rodada 9, item 9): o dev que volta na MESMA sessão (dúvida respondida, volta da verificação, ajuste) recebe o total acumulado da sessão; o custo
      // desta chamada é o total menos o último total que a sessão tinha (guardado ao lado da sentinela, para valer em outro processo).
      const daChamada = medidorDeCusto.custoDaChamada(msg.session_id ?? sessionId, msg.total_cost_usd, msg.subtype)
      custoUsd = daChamada.custo
      custoAcumuladoDaSessao = daChamada.bruto
      if (daChamada.aviso) enviar({ event: 'custo-da-sessao', aviso: daChamada.aviso, sessionId: msg.session_id ?? sessionId, custoAcumuladoDaSessao: daChamada.bruto })
      sessionId = msg.session_id ?? sessionId
      escolherOsTextos()
    }
  }

  concluirTurno()
}
