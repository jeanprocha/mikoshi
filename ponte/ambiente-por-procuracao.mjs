// A LEITURA DO AMBIENTE DO CLIENTE, PEDIDA À VPS (18/12/2026, projetos com executor).
//
// Numa atividade com executor a ponte roda DENTRO de uma instância do notebook (`MIKOSHI_ACAO_BASE` no ambiente). Lá não há VPN do cliente,
// `segredos.env` nem ssh para os servidores dele, e não haverá (decisão do dono: a VPN fica na VPS, a instância não recebe credencial).
// `sql()` e `comando()` de `ambiente.mjs` pedem então à VPS, pelo executor, que roda a MESMA função com os arquivos de lá (guardas, VPN,
// máscara de segredo) e devolve o resultado inteiro. Quem chama (`consultar_ambiente`, o legado na abertura, a evidência do review) não percebe.
//
// Canal PRÓPRIO, separado do do git (`src/main/gitPorProcuracao.ts`): o do git espera de forma síncrona (`Atomics.wait`) e um pedido de ambiente
// pendente seria atropelado pelo `.acao.json` do git. O contrato (o lado do executor foi escrito em cima deste texto; não mude sem mudar lá):
//  - pedido, atômico (temporário no mesmo diretório + rename, modo 600), em `${BASE}.acao-amb.json`:
//    `{ id, em, tipo: 'ambiente', funcao: 'sql' | 'comando' | 'escrita' | 'tela' | 'envio' | 'dados-de-teste' | 'ler-legado', pasta: 'projetos/<apelido>[/<repositório>]'
//       (relativa à casa, com '/'), ambiente, texto, timeoutMs, destino? (só a `tela`), cartao? }`; no máximo 60 KB;
//  - `escrita` (lote B3a): COM `cartao` (o id do cartão de pergunta em que o dono deu o Executar), o executor confere aquele cartão (uso único: viu
//    sair da instância, viu a resposta chegar da VPS, e o texto lido contém o comando); SEM `cartao`, a VPS só roda se o comando for "prova sem
//    cartão" pela ficha DELA; senão responde `ok: true` com `resultado.ok: false` e `saida` começando por `recusado: `. A instância não é
//    confiável: este pedido é só a REQUISIÇÃO, quem autoriza é o executor;
//  - lote B3b — três funções novas, todas com `texto` em JSON:
//      `envio`: `{ origem, destino }`, `origem` é a pasta RELATIVA à casa, em `projetos/<apelido>/…` ou `atividades/<slug>/provas/…` (o executor a copia
//         para uma área de espera da VPS e a CLI `ambiente.mjs envio` a manda ao servidor); `cartao` quando o dono deu o Executar (o executor confere o
//         cartão: `acao.funcao === 'envio'` com a mesma origem, destino e impressão digital); sem `cartao`, só roda se a ficha da VPS reconhece o destino
//         como prova sem cartão (`envio-de-prova`). `timeoutMs` 600 s;
//      `dados-de-teste`: `{ operacao: 'criar' | 'limpar', ambiente? }`, os comandos são os da ficha de QA DA VPS; `cartao` quando o dono deu o Executar,
//         sem ele só roda se a ficha da VPS dispensa o cartão (`podeCriarDados`). `timeoutMs` 600 s;
//      `ler-legado`: `{ rotas: [1 a 5] }`, sem `cartao` (o kit é o da ficha da VPS e a leitura é prova sem cartão). `timeoutMs` 420 s.
//    Como na `escrita`, a recusa da VPS volta com `ok: true` e `resultado.ok: false` com `saida` começando por `recusado: `.
//  - `tela` (lote C, a prova de tela com o navegador da VPS): `texto` é o JSON em texto de `{ url_inicial?, entrar_como?, passos, tetoMs? }` (só o que a
//    Arquiteta pediu: hosts, login e sessão a VPS monta sozinha) e `destino` é a pasta `atividades/<slug>/provas/tela-<hora>` DESTA instância, relativa à
//    casa. O executor roda `ponte/tela-pela-vps.mjs rodar` na VPS com a saída numa área de espera, copia o CONTEÚDO dela para `destino` e só então grava a
//    resposta (`resultado`: `{ ok, saida, truncado, duracaoMs }`, como o roteador imprime). `timeoutMs` é 300 s: 120 s de prova + 90 s de VPN + 60 s de cópia;
//  - resposta, gravada pelo executor, em `${BASE}.acao-amb-resultado.json`:
//    `{ id, ok, resultado: { ok, saida, truncado, duracaoMs } (só com ok true), saida (o motivo, com ok false), em }`.
//    `ok` é "a função RODOU na VPS e devolveu resultado" (o `resultado.ok` pode ser false: consulta recusada pela guarda, comando que falhou).
//    O executor apaga o pedido depois de gravar a resposta; a ponte apaga a resposta depois de ler. Resposta com outro `id` é de pedido
//    antigo: é ignorada e a espera continua;
//  - UM pedido por vez: fila no processo, e nunca se grava pedido novo enquanto existir um `.acao-amb.json` sem resposta.
// Toda falha que NÃO é resultado da função (recusa do executor, transporte, tempo) volta como `sem acesso ao ambiente pela VPS: <motivo>`,
// com `ok: false`; esse prefixo é o que `chegouAoServidor` (arquiteta.ts) reconhece como "NÃO chegou ao servidor".
//
// Este módulo é solto: só importa Node. Na VPS a variável não existe e nada daqui roda.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'

export const VARIAVEL_DA_ACAO = 'MIKOSHI_ACAO_BASE'
/** O mesmo texto de `PREFIXO_SEM_ACESSO_PELA_VPS` em `src/main/instanciaDoExecutor.ts` (a suíte confere). */
export const PREFIXO_SEM_ACESSO_PELA_VPS = 'sem acesso ao ambiente pela VPS'
export const TIMEOUT_PADRAO_MS = 240_000
/** A escrita tem 300 s de comando na VPS e a VPN pode subir antes: a espera da ponte tem de passar disso (mais a `FOLGA_DO_EXECUTOR_MS`). */
export const TIMEOUT_DA_ESCRITA_MS = 420_000
const FUNCOES = new Set(['sql', 'comando', 'escrita', 'tela', 'envio', 'dados-de-teste', 'ler-legado'])
/** O envio roda `tar | ssh` (até 300 s) e a VPN pode subir antes; os dados de teste rodam vários comandos de escrita em fila: 10 min. */
export const TIMEOUT_DO_ENVIO_MS = 600_000
export const TIMEOUT_DOS_DADOS_DE_TESTE_MS = 600_000
/** O legado envia o kit (até 300 s) e roda a leitura; a VPN pode subir antes. */
export const TIMEOUT_DO_LEGADO_MS = 420_000
/**
 * A origem de um envio: `projetos/<apelido>/<pasta>[/…]` ou `atividades/<slug>/provas[/…]`, relativa à casa, com segmentos simples (a MESMA régua de `RE_ORIGEM_DO_ENVIO`,
 * src/main/escritasNaVps.ts, e de `motivoDaOrigemDeEnvio`, executor/nucleo.mjs: com `[^/]+` uma pasta com espaço ou acento saía daqui e o executor a recusava).
 */
const RE_ORIGEM_DO_ENVIO = /^(?:projetos\/[A-Za-z0-9_][A-Za-z0-9._-]*\/[A-Za-z0-9_][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_][A-Za-z0-9._-]*)*|atividades\/[A-Za-z0-9_][A-Za-z0-9._-]*\/provas(?:\/[A-Za-z0-9_][A-Za-z0-9._-]*)*)$/
/** A prova de tela: 120 s de navegador + 90 s para a VPN subir na VPS + 60 s para a cópia da pasta de volta à instância. */
export const TIMEOUT_DA_TELA_MS = 300_000
/** Onde a pasta da prova pode cair na instância: `atividades/<slug>/provas/<pasta>` (a `provas/tela-<hora>` que `criarPastaDeTela` cria). */
const RE_DESTINO_DA_TELA = /^atividades\/[^/]+\/provas\/[^/]+$/
/** O ciclo do executor e o transporte (rsync/ssh) levam tempo além do teto da própria função; a folga evita desistir com a VPS ainda rodando. */
export const FOLGA_DO_EXECUTOR_MS = 60_000
export const PASSO_MS = 250
export const TETO_DO_PEDIDO_BYTES = 60 * 1024

/** A fila de cada canal (uma por `BASE`): agentes chamam em paralelo e a evidência do review faz até 8 leituras, mas o canal tem UM pedido por vez. */
const filas = new Map()

const dormir = (ms) => new Promise((resolver) => setTimeout(resolver, ms))

/** O caminho relativo à casa, com `/`; `null` quando está fora da casa (ou é a própria casa). */
export function pastaRelativaACasa(pasta, casa) {
  const rel = relative(resolve(casa), resolve(pasta))
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null
  return rel.split(sep).join('/')
}

function semAcesso(motivo, inicio) {
  return { ok: false, saida: `${PREFIXO_SEM_ACESSO_PELA_VPS}: ${motivo}`, truncado: false, duracaoMs: Date.now() - inicio }
}

function apagar(caminho) {
  try {
    rmSync(caminho, { force: true })
  } catch {
    // some quando puder; o `id` distingue o lixo
  }
}

/** O `id` do pedido que está no arquivo, ou null (sem arquivo, ilegível). */
function idDoPedido(caminho) {
  try {
    const p = JSON.parse(readFileSync(caminho, 'utf8'))
    return typeof p?.id === 'string' ? p.id : null
  } catch {
    return null
  }
}

/** A resposta do pedido `id`: o objeto, ou null (ainda não veio, está pela metade ou é de outro pedido, que fica onde está). */
function lerResposta(caminho, id) {
  if (!existsSync(caminho)) return null
  let r
  try {
    r = JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    // leitura no meio da gravação ou arquivo corrompido: o próximo passo tenta de novo (se for lixo de fato, o estouro de tempo encerra)
    return null
  }
  return r && typeof r === 'object' && r.id === id ? r : null
}

async function umPedido({ funcao, pastaProjeto, nomeAmbiente, texto, cartao, destino }, { base, casa, timeoutMs, esperaMs, passoMs }) {
  const inicio = Date.now()
  const pasta = pastaRelativaACasa(pastaProjeto, casa)
  if (pasta === null) return semAcesso(`a pasta do projeto (${pastaProjeto}) está fora da casa: o executor só lê o ambiente de pasta dentro dela (${funcao})`, inicio)
  if (!FUNCOES.has(funcao)) return semAcesso(`função de ambiente desconhecida (${String(funcao)})`, inicio)
  // O id do cartão é só dígitos (`Date.now()`); outra coisa não vai no pedido, para a requisição nunca citar texto livre como se fosse cartão.
  if (cartao !== undefined && !(typeof cartao === 'string' && /^\d{1,20}$/.test(cartao))) return semAcesso(`o id do cartão é inválido (${funcao})`, inicio)
  // B3b: o que cada função nova leva no `texto` (JSON) é conferido aqui, para o pedido nunca sair torto e a VPS nunca ter de adivinhar.
  if (funcao === 'envio' || funcao === 'dados-de-teste' || funcao === 'ler-legado') {
    let corpoDoTexto
    try {
      corpoDoTexto = JSON.parse(String(texto ?? ''))
    } catch {
      return semAcesso(`o texto do pedido não é um JSON válido (${funcao})`, inicio)
    }
    if (!corpoDoTexto || typeof corpoDoTexto !== 'object' || Array.isArray(corpoDoTexto)) return semAcesso(`o texto do pedido precisa ser um objeto JSON (${funcao})`, inicio)
    if (funcao === 'envio') {
      const { origem, destino: destinoDoEnvio } = corpoDoTexto
      if (typeof origem !== 'string' || origem.length > 300 || !RE_ORIGEM_DO_ENVIO.test(origem)) {
        return semAcesso(`a origem do envio (${String(origem)}) precisa ficar em projetos/<apelido>/ ou atividades/<slug>/provas/ da casa desta instância (envio)`, inicio)
      }
      if (typeof destinoDoEnvio !== 'string' || destinoDoEnvio.length > 300 || !/^\/[A-Za-z0-9_./-]+$/.test(destinoDoEnvio) || destinoDoEnvio.split('/').includes('..')) return semAcesso('o destino do envio precisa ser um caminho absoluto do servidor, de até 300 caracteres (envio)', inicio)
    } else if (funcao === 'dados-de-teste') {
      if (corpoDoTexto.operacao !== 'criar' && corpoDoTexto.operacao !== 'limpar') return semAcesso('a operação dos dados de teste é "criar" ou "limpar"', inicio)
    } else {
      const { rotas } = corpoDoTexto
      if (!Array.isArray(rotas) || rotas.length < 1 || rotas.length > 5 || rotas.some((r) => typeof r !== 'string' || !r.trim())) return semAcesso('o ler-legado leva de 1 a 5 rotas (lista de textos)', inicio)
      if (cartao !== undefined) return semAcesso('o ler-legado não leva cartão (a leitura é prova sem cartão pela ficha da VPS)', inicio)
    }
  }
  // A pasta onde o executor põe as capturas (só a `tela`): dentro de `provas/` de uma atividade desta instância, nunca fora da casa nem em outro lugar dela.
  let destinoRelativo
  if (funcao === 'tela') {
    destinoRelativo = typeof destino === 'string' && destino ? pastaRelativaACasa(destino, casa) : null
    if (destinoRelativo === null || !RE_DESTINO_DA_TELA.test(destinoRelativo) || destinoRelativo.split('/').includes('..')) {
      return semAcesso(`a pasta de destino da prova (${String(destino)}) precisa ficar em atividades/<slug>/provas/ da casa desta instância (tela)`, inicio)
    }
  }
  const caminhoPedido = `${base}.acao-amb.json`
  const caminhoResposta = `${base}.acao-amb-resultado.json`
  const id = randomUUID()
  const corpo = JSON.stringify({ id, em: new Date().toISOString(), tipo: 'ambiente', funcao, pasta, ambiente: String(nomeAmbiente ?? ''), texto: String(texto ?? ''), timeoutMs, ...(destinoRelativo !== undefined ? { destino: destinoRelativo } : {}), ...(cartao !== undefined ? { cartao } : {}) })
  if (Buffer.byteLength(corpo, 'utf8') > TETO_DO_PEDIDO_BYTES) {
    return semAcesso(funcao === 'tela' ? `o pedido passa de ${TETO_DO_PEDIDO_BYTES / 1024} KB (os passos da prova são grandes demais para ir à VPS; use menos passos ou textos menores)` : `o pedido passa de ${TETO_DO_PEDIDO_BYTES / 1024} KB (a consulta ou o comando é grande demais para ir à VPS; encurte-o)`, inicio)
  }

  // Um pedido que ninguém respondeu (outra chamada que desistiu, ponte reiniciada no meio) ocupa o canal: espera ele sair, pelo mesmo prazo de
  // qualquer pedido. Passado o prazo, ele é velho por definição e é removido, para o canal não travar para sempre.
  if (existsSync(caminhoPedido)) {
    while (existsSync(caminhoPedido) && Date.now() - inicio < esperaMs) await dormir(passoMs)
    if (existsSync(caminhoPedido)) {
      apagar(caminhoPedido)
      return semAcesso(`havia um pedido anterior ao executor sem resposta (removido); tente de novo (${funcao})`, inicio)
    }
  }

  const temporario = `${caminhoPedido}.tmp-${id}`
  try {
    mkdirSync(dirname(caminhoPedido), { recursive: true })
    // Temporário + rename no mesmo diretório: o executor nunca vê o pedido pela metade. Modo 600: o texto pode ser uma consulta com dado de cliente.
    writeFileSync(temporario, corpo, { mode: 0o600 })
    renameSync(temporario, caminhoPedido)
  } catch (err) {
    apagar(temporario)
    return semAcesso(`não consegui gravar o pedido ao executor (${funcao}): ${err instanceof Error ? err.message : String(err)}`, inicio)
  }

  for (;;) {
    const r = lerResposta(caminhoResposta, id)
    if (r) {
      apagar(caminhoResposta)
      // O executor já apagou o pedido; se não apagou (executor que morreu entre as duas gravações), ele não pode ficar para ser refeito.
      if (idDoPedido(caminhoPedido) === id) apagar(caminhoPedido)
      if (r.ok === true && r.resultado && typeof r.resultado === 'object') {
        // "Tal qual": o que a função devolveria na VPS. Só o formato é garantido (quem chama lê `ok` e `saida` sem checar o tipo).
        return { ...r.resultado, ok: r.resultado.ok === true, saida: String(r.resultado.saida ?? ''), truncado: r.resultado.truncado === true, duracaoMs: Number.isFinite(r.resultado.duracaoMs) ? r.resultado.duracaoMs : Date.now() - inicio }
      }
      const motivo = String(r.saida ?? '').trim()
      return semAcesso(r.ok === true ? 'o executor respondeu sem o resultado da função' : motivo || 'o executor recusou o pedido sem dizer o motivo', inicio)
    }
    const restante = esperaMs - (Date.now() - inicio)
    if (restante <= 0) break
    await dormir(Math.min(passoMs, restante))
  }
  // O pedido que ninguém pegou não pode ficar: o executor, ao voltar, rodaria uma leitura de que a ponte já desistiu (e travaria o canal).
  if (idDoPedido(caminhoPedido) === id) apagar(caminhoPedido)
  return semAcesso(`sem resposta em ${Math.round(esperaMs / 1000)} s (o executor do notebook não pegou o pedido, ou a VPS não terminou a ${funcao} a tempo)`, inicio)
}

/**
 * Pede `funcao` (`sql`, `comando`, `escrita`/`envio`/`dados-de-teste` com o `cartao` opcional, `ler-legado` ou `tela` com o `destino`) à VPS e devolve `{ ok, saida, truncado, duracaoMs }`. Nunca lança. Sem a variável no ambiente devolve
 * recusa e não grava nada (quem chama só a chama sob a instância; a guarda aqui é para o erro de uso não virar um canal torto).
 * `opcoes` é só do teste: `ambiente`, `casa`, `timeoutMs`, `esperaMs` (no lugar de `timeoutMs + 60 s`), `passoMs`.
 */
export function pedirAoAmbientePelaVps(pedido, opcoes = {}) {
  const base = (opcoes.ambiente ?? process.env)[VARIAVEL_DA_ACAO]
  if (!base) return Promise.resolve(semAcesso(`o pedido ao ambiente pela VPS precisa da variável ${VARIAVEL_DA_ACAO}`, Date.now()))
  const porFuncao = { escrita: TIMEOUT_DA_ESCRITA_MS, tela: TIMEOUT_DA_TELA_MS, envio: TIMEOUT_DO_ENVIO_MS, 'dados-de-teste': TIMEOUT_DOS_DADOS_DE_TESTE_MS, 'ler-legado': TIMEOUT_DO_LEGADO_MS }
  const timeoutMs = opcoes.timeoutMs ?? porFuncao[pedido?.funcao] ?? TIMEOUT_PADRAO_MS
  const config = { base, casa: opcoes.casa ?? homedir(), timeoutMs, esperaMs: opcoes.esperaMs ?? timeoutMs + FOLGA_DO_EXECUTOR_MS, passoMs: opcoes.passoMs ?? PASSO_MS }
  const anterior = filas.get(base) ?? Promise.resolve()
  const minha = anterior.then(() => umPedido(pedido, config)).catch((err) => semAcesso(`erro inesperado: ${err instanceof Error ? err.message : String(err)}`, Date.now()))
  // A fila segue mesmo se esta chamada falhar (o `catch` acima já devolve resultado, nunca rejeita).
  filas.set(base, minha)
  return minha
}
