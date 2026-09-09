#!/usr/bin/env node
/**
 * A CONVERSA NA VPS (docs/G9-CABINE.md §3 "uma mente" e §4 9.5, Fase 7a).
 *
 * Roda sob `systemd --user` (unidade `mikoshi-conversa`, escrita por
 * `ponte/conversa.sh instalar`), o dia inteiro, sobrevivendo a reboot da VPS
 * e ao PC do Jean estar desligado — é justamente por isso que ela existe: é
 * com ela que a mesa (navegador) e o bolso (Android) conversam quando não há
 * ninguém do outro lado do túnel SSH do PC.
 *
 * Duas metades, no mesmo processo:
 *
 *  1. O SERVIDOR DA MESA (`ponte/mesa.bundle.mjs`, de `src/main/mesa.ts`) —
 *     o MESMO código que o app do Windows usa para a mesa local, reaproveitado
 *     sem mudança nenhuma (`mesa.ts` já recebe `baseDir`/`diretorioEstatico`
 *     como parâmetro, então não havia acoplamento a `~/Mikoshi` para
 *     desmanchar). Aqui `baseDir` é `~/mikoshi-conversa` (onde o token do
 *     boot e a sessão retomável vivem) e `diretorioEstatico` é
 *     `~/mikoshi-ponte/mesa` (a cópia de `out/renderer`, feita pelo
 *     `garantirPonte` do app SÓ quando essa pasta existe — rode `npm run
 *     build` no repositório antes de reimplantar, senão a mesa da VPS sobe
 *     sem página nenhuma para servir, só o WebSocket).
 *  2. A CONVERSA (`ponte/conversa.bundle.mjs`, de `src/main/conversa.ts`) —
 *     uma sessão do SDK que persiste o `session_id` em `sessao.json` e a
 *     RETOMA no mesmo dia (depois da meia-noite local da VPS, começa do
 *     zero: um dia novo merece um começo novo, mesmo padrão de "o que fica
 *     para amanhã" do resto do projeto). A memória e a persona que ela lê
 *     são as SINCRONIZADAS (`sincronizarMente.ts`, rodando do lado do PC) —
 *     esta conversa não escreve numa memória própria da VPS, escreve na
 *     MESMA que o PC lê depois.
 *
 * O despacho que liga as duas metades é o de sempre
 * (`ManipuladorCanal`/`ConfigMesa.despacho`, o mesmo contrato de `index.ts`):
 * `chat:send` manda texto para a conversa, `chat:tool-response` resolve uma
 * confirmação pendente (o clique perigoso na cabine, item 3 da Fase 7a),
 * `chat:interrupt`/`chat:nova-conversa` fazem o óbvio. Canais que só fazem
 * sentido no Electron do PC (`voz:*`, `janela:*`, `autostart`) simplesmente
 * não têm entrada aqui — `ServidorMesa` já loga e ignora canal desconhecido
 * (`mesa-canal-desconhecido`), sem derrubar a conexão.
 *
 * A TERCEIRA metade, Fase 7b (docs/G9-CABINE.md §4 9.5 "Servir e
 * proteger"): `Autenticacao` (`ponte/autenticacao.bundle.mjs`, de
 * `src/main/autenticacao.ts`) planta dois ganchos na MESMA `ServidorMesa` —
 * `tratarRota` (as rotas `/auth/*`, inclusive `GET /auth/estado`) e
 * `autenticar` (o cookie de sessão da passkey, aceito no upgrade do
 * WebSocket ALÉM do token, nunca no lugar dele). Sem
 * `~/mikoshi-conversa/dominio.txt` a passkey fica desligada sozinha —
 * `Autenticacao.estado()` devolve `{ passkey: false }`, o gancho `autenticar`
 * nunca aprova nada, e a mesa da VPS continua exatamente como na Fase 7a:
 * só o token.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { ServidorMesa } from './mesa.bundle.mjs'
import { criarConversaService, responder } from './conversa.bundle.mjs'
import { Autenticacao } from './autenticacao.bundle.mjs'

const HOME = process.env.HOME || homedir()
const BASE = join(HOME, 'mikoshi-conversa')
const WORKSPACE_DIR = join(BASE, 'workspace')
const MEMORIA_DIR = join(BASE, 'memoria')
const LOG_DIR = join(BASE, 'logs')
const SESSAO_PATH = join(BASE, 'sessao.json')
const CABINE_DIR = join(HOME, 'cabine')
// A cópia de `out/renderer` (garantirPonte, docs/G9-CABINE.md Fase 7a item
// 2) fica em `~/mikoshi-ponte/mesa` — a mesma árvore reescrita a cada
// arranque do app, porque é código estático, não estado.
const MESA_ESTATICO_DIR = join(HOME, 'mikoshi-ponte', 'mesa')

for (const dir of [BASE, WORKSPACE_DIR, MEMORIA_DIR, LOG_DIR]) mkdirSync(dir, { recursive: true })

function hojeISO() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Retoma a sessão do SDK só se foi salva HOJE (mesmo raciocínio de "o que fica para amanhã" do resto do projeto). */
function carregarSessaoDoDia() {
  if (!existsSync(SESSAO_PATH)) return null
  try {
    const dados = JSON.parse(readFileSync(SESSAO_PATH, 'utf8'))
    if (dados && dados.dataISO === hojeISO() && typeof dados.sessionId === 'string') {
      return dados.sessionId
    }
  } catch {
    // sessao.json corrompido (escrita no meio, por exemplo): começa do zero.
  }
  return null
}

function salvarSessao(sessionId) {
  try {
    writeFileSync(SESSAO_PATH, JSON.stringify({ sessionId, dataISO: hojeISO() }), 'utf8')
  } catch (err) {
    log('conversa-sessao-erro', { erro: String(err) })
  }
}

/** Log em JSONL, um arquivo por dia — mesmo formato de `AuditLog` (src/main/logger.ts), sem importar a classe (evita mais um bundle só para isto). */
function log(evento, dados = {}) {
  try {
    mkdirSync(LOG_DIR, { recursive: true })
    const linha = JSON.stringify({ ts: new Date().toISOString(), evento, ...dados })
    process.stdout.write(`${linha}\n`)
  } catch {
    // log nunca pode derrubar o processo
  }
}

// `mesa` é referenciada pelo `emit` da conversa ANTES de existir (a conversa
// só é construída depois, mas o `emit` é uma função que só roda quando um
// evento sai — na hora em que isso acontece `mesa` já foi atribuída, porque
// o primeiro `send()` só chega depois que o servidor sobe). `let` + closure
// resolve sem precisar reordenar a montagem.
let mesa

const conversa = criarConversaService({
  workspaceDir: WORKSPACE_DIR,
  logDir: LOG_DIR,
  emit: (evt) => mesa?.notificar(evt),
  memoriaDir: MEMORIA_DIR,
  // Sem semente própria da VPS (comentário em `criarConversaService`,
  // src/main/conversa.ts): o vivo sincronizado É a única cópia que existe
  // aqui, então semente e vivo apontam para a mesma pasta.
  personaVivoDir: BASE,
  personaSementeDir: BASE,
  diretorioCabine: CABINE_DIR,
  resumeSessionId: carregarSessaoDoDia(),
  onSessionId: salvarSessao
})

const despacho = {
  'chat:send': (payload) => {
    const texto = payload
    if (typeof texto !== 'string' || !texto.trim()) return
    conversa.send(texto)
  },
  'chat:tool-response': (payload) => {
    if (payload && typeof payload.id === 'string') {
      responder(payload.id, payload.approved === true)
    }
  },
  'chat:interrupt': () => {
    void conversa.interrupt()
  },
  'chat:nova-conversa': () => {
    void conversa.destruir()
  },
  // A mesa pede isto ao conectar (`aoConectar`, mesa.ts) para hidratar o
  // painel de atividade. A conversa não conduz atividade nenhuma (isso é a
  // arquiteta, noutro processo) — devolve "nada ativo" e pronto.
  'atividade:pedir-ativa': () => {
    mesa?.notificar({ kind: 'atividade', resumo: null })
  }
}

// A autenticação (Fase 7b) mora em `~/mikoshi-conversa` — o MESMO `baseDir`
// da mesa, porque `dominio.txt`/`passkeys.json`/`sessoes.json`/
// `sessao-segredo` são exatamente os arquivos que o LEIA-ME-MESA.md pede
// para o Jean olhar quando quiser revogar ou reconfigurar, e não há por que
// espalhar isso numa segunda pasta.
const autenticacao = new Autenticacao({ baseDir: BASE, log: { write: log } })

mesa = new ServidorMesa({
  baseDir: BASE,
  diretorioEstatico: MESA_ESTATICO_DIR,
  despacho,
  canaisSoLocais: new Set(),
  log: { write: log },
  autenticar: (req) => autenticacao.autenticar(req),
  tratarRota: (req, res) => autenticacao.manipular(req, res)
})
mesa.iniciar()

if (!existsSync(MESA_ESTATICO_DIR)) {
  log('conversa-aviso', {
    mensagem: `${MESA_ESTATICO_DIR} não existe — a mesa da VPS vai responder 404 para a página, mas o WebSocket funciona. Rode 'npm run build' no repositório e reimplante a ponte para servir a UI.`
  })
}

if (!autenticacao.estado().passkey) {
  log('passkey-desligada-sem-dominio', {
    mensagem:
      'sem ~/mikoshi-conversa/dominio.txt — a mesa da VPS só aceita token, como antes da Fase 7b. Veja ponte/LEIA-ME-MESA.md para apontar um domínio.'
  })
}

for (const sinal of ['SIGTERM', 'SIGINT']) {
  process.on(sinal, () => {
    log('conversa-encerrando', { sinal })
    mesa.parar()
    process.exit(0)
  })
}
