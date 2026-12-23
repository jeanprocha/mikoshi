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
//    `{ id, em, tipo: 'ambiente', funcao: 'sql' | 'comando' | 'escrita' | 'tela' | 'card' | 'api' | 'envio' | 'dados-de-teste' | 'ler-legado' | 'plano', pasta: 'projetos/<apelido>[/<repositório>]'
//       (relativa à casa, com '/'), ambiente, texto, timeoutMs, destino? (só a `tela`, o `card` e a `api`), cartao? }`; no máximo 60 KB;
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
//  - `plano` (lote B4, o plano de `publicar_no_ambiente`): `texto` é o JSON em texto de `{ passos, conferir, digests, opcoes, autorizacao }`. `passos` são SÓ os que
//    tocam o servidor, na ordem do plano: `{ tipo: 'comando', comando }` ou `{ tipo: 'enviar', origem, destino }` (`origem` relativa à casa, a mesma régua do
//    envio; os passos `build` rodaram na instância e não vão). `conferir`: as conferências como a ferramenta as recebe (snake_case: `comando` | `url`,
//    `esperado_texto`, `esperado_status`, `esperado_vazio`). `digests`: a impressão digital (md5 de 32 letras) da origem de cada `enviar`, na ordem dos `enviar`.
//    `opcoes`: só `{ reloadDepoisDosPassos }`. `autorizacao`: `'cartao'` (COM `cartao`: o id do cartão "Executar o plano", cuja `acao` leva os MESMOS passos,
//    conferir, digests e opcoes, e o texto lido pelo dono tem cada comando, destino e digest; as opcoes estão na `acao` porque são a única coisa que a instância escolhe) | `'plano'` | `'merge'` (SEM `cartao`: o executor viu o ok do plano, ou o do
//    merge, passar; e a VPS só roda se a ficha DELA dispensa o cartão para aquele motivo, `plano-sem-cartao`). `timeoutMs` 1 800 000 (30 min; a espera da
//    ponte é `timeoutMs` + 60 s). Resultado: o de `executarPlano` (`ok`, `saida`, `truncado`, `duracaoMs`, `passos`, `conferencias`, `reload?`, `limpeza?`, `vpn?`,
//    `recusado?`), com a saída de cada passo aparada aos 3000 caracteres do fim. O executor devolve só os campos que esta ponte lê (tipo, estado, ok, saida, truncado e duracaoMs de cada
//    passo e conferência; reload, limpeza com `apagados`, vpn, recusado), com os tipos conferidos: o `n` e o rótulo ela refaz do plano que o dono leu. Recusa de quem autoriza volta `ok: true` com `resultado.ok: false` e `saida`
//    começando por `recusado: ` (o conteúdo mudou depois do ok; a ficha da VPS não dispensa o cartão);
//  - `tela` (lote C, a prova de tela com o navegador da VPS): `texto` é o JSON em texto de `{ url_inicial?, entrar_como?, passos, tetoMs? }` (só o que a
//    Arquiteta pediu: hosts, login e sessão a VPS monta sozinha) e `destino` é a pasta `atividades/<slug>/provas/tela-<hora>` DESTA instância, relativa à
//    casa. O executor roda `ponte/tela-pela-vps.mjs rodar` na VPS com a saída numa área de espera, copia o CONTEÚDO dela para `destino` e só então grava a
//    resposta (`resultado`: `{ ok, saida, truncado, duracaoMs }`, como o roteador imprime). `timeoutMs` é 780 s: até 480 s de fila do navegador da VPS + 120 s de prova (e 15 s de folga) + 90 s de VPN + 60 s de cópia + 15 s de sobra;
//  - `card` (21/12/2026, a leitura do card do Azure no fim da atividade; o molde é o da `tela`): `texto` é o JSON em texto de `{ "card": N }` (3 a 9 dígitos) e
//    `destino` é a pasta `atividades/<slug>/card` DESTA instância, relativa à casa (e só ela); o `ambiente` é `card`, sem `cartao` (ler não pede ok). O executor
//    roda `ponte/card-pela-vps.mjs ler` na VPS com a saída numa área de espera, copia o CONTEÚDO dela (`<N>.md` e `anexos/`) para `destino` e só então grava a
//    resposta. `resultado.saida` é a linha de JSON que a CLI imprimiu: `{ ok: true, leitura }`, `{ ok: true, recusa: { codigo, mensagem } }` (a web recusou)
//    ou `{ ok: false, saida }` (nem rodou). No retrato copiado o prefixo da pasta de anexos da VPS vem como `@PASTA_DO_CARD@/anexos`; `lerCardPelaVps`, abaixo,
//    troca o marcador pelo caminho real. `timeoutMs` é 300 s: 180 s de leitura na web + a cópia;
//  - `api` (22/12/2026, o `chamar_api` de uma atividade de instância, rodado na VPS com a VPN, o `segredos.env` e a ficha de lá; o molde é o do `card`): `texto` é o
//    JSON em texto de `{ papel, numero, args }` (`papel`: quem chama; `numero`: o próximo `provas/qa/<n>` livre desta atividade, inteiro >= 1; `args`: os argumentos de
//    `chamar_api` como a ferramenta os recebe, objeto) e `destino` é a pasta `atividades/<slug>/provas/qa` DESTA instância, relativa à casa (e só ela); o `ambiente` é
//    `api`, sem `cartao` (a guarda é a ficha da VPS: host da lista, papel, `credencial`, `usar`). O executor roda `ponte/api-pela-vps.mjs chamar` na VPS com o texto
//    no stdin e a saída numa área de espera, copia o CONTEÚDO de `<espera>/provas/qa/` para `destino` SEM esvaziá-lo (as provas das chamadas anteriores ficam) e só então
//    grava a resposta. `resultado.saida` é a linha de JSON que a CLI imprimiu em `saida`: com `ok: true`, o texto de `{ falhou, texto, status?, semConexao?, tokens, pastas }`;
//    com `ok: false` e `saida` começando por `recusado: `, a chamada nem rodou (nada gravado). `timeoutMs` é 480 s: VPN que sobe + a chamada (até 30 s) + a repetição
//    depois de ligar a VPN + a cópia;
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
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export const VARIAVEL_DA_ACAO = 'MIKOSHI_ACAO_BASE'
/** O mesmo texto de `PREFIXO_SEM_ACESSO_PELA_VPS` em `src/main/instanciaDoExecutor.ts` (a suíte confere). */
export const PREFIXO_SEM_ACESSO_PELA_VPS = 'sem acesso ao ambiente pela VPS'
export const TIMEOUT_PADRAO_MS = 240_000
/** A escrita tem 300 s de comando na VPS e a VPN pode subir antes: a espera da ponte tem de passar disso (mais a `FOLGA_DO_EXECUTOR_MS`). */
export const TIMEOUT_DA_ESCRITA_MS = 420_000
const FUNCOES = new Set(['sql', 'comando', 'escrita', 'tela', 'card', 'api', 'envio', 'dados-de-teste', 'ler-legado', 'plano'])
/** O plano inteiro numa chamada: passos (cada um com teto de 300 s de ssh), VPN, reload, limpeza e conferências. 30 min; a espera da ponte soma a folga do executor. */
export const TIMEOUT_DO_PLANO_MS = 1_800_000
/** As três formas de autorizar um plano: o cartão do dono, o ok do plano da atividade ou o ok do merge (os dois últimos sem cartão). */
const AUTORIZACOES_DO_PLANO = new Set(['cartao', 'plano', 'merge'])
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
/**
 * A prova de tela, a cadeia inteira (22/12): até 480 s na FILA do navegador da VPS (um por vez na máquina; é `ESPERA_MAXIMA_NA_FILA_DE_TELA_MS` de
 * src/main/navegador.ts, e a suíte confere que são iguais) + 120 s de prova com 15 s de folga do pai + 90 s para a VPN subir na VPS + 60 s para a cópia
 * da pasta de volta à instância + 15 s de sobra = 780 s. O executor aceita até 900 s para a tela (`ACAO.TIMEOUT_TELA_MAX_MS`, executor/nucleo.mjs, e o mesmo
 * teto em `rodarTela`, executor/auxiliar-vps.mjs): um executor ANTIGO apara o pedido para 600 s e a prova, se a fila estiver cheia, pode ser
 * encerrada por ele antes de a ponte desistir (a espera da ponte, abaixo, é este prazo + `FOLGA_DO_EXECUTOR_MS`).
 */
export const TIMEOUT_DA_TELA_MS = 780_000
/** Onde a pasta da prova pode cair na instância: `atividades/<slug>/provas/<pasta>` (a `provas/tela-<hora>` que `criarPastaDeTela` cria). */
const RE_DESTINO_DA_TELA = /^atividades\/[^/]+\/provas\/[^/]+$/
/** A leitura do card: até 180 s de web (comentários e anexos) + a cópia do retrato e dos anexos de volta à instância. */
export const TIMEOUT_DO_CARD_MS = 300_000
/** Onde a pasta do card cai na instância: só `atividades/<slug>/card`. */
const RE_DESTINO_DO_CARD = /^atividades\/[^/]+\/card$/
/** O texto que, no retrato vindo da VPS, ocupa o lugar da pasta do card (o mesmo de `MARCADOR_DA_PASTA_DO_CARD` em `card-pela-vps.mjs`; a suíte confere). */
export const MARCADOR_DA_PASTA_DO_CARD = '@PASTA_DO_CARD@'
/** O `chamar_api` pela VPS: VPN que sobe (até 90 s), a chamada (30 s) e a repetição depois de ligar a VPN, mais a cópia das provas de volta. */
export const TIMEOUT_DA_API_MS = 480_000
/** Onde as provas da chamada caem na instância: só `atividades/<slug>/provas/qa` (a pasta que o `chamar_api` local também usa). */
const RE_DESTINO_DA_API = /^atividades\/[^/]+\/provas\/qa$/
/** O código da leitura que falhou por transporte (executor fora, tempo, recusa do canal): não é uma recusa da web. */
export const CODIGO_SEM_ACESSO_PELA_VPS = 'sem-acesso-pela-vps'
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

/**
 * O `texto` de um pedido `plano` conferido aqui, para o pedido nunca sair torto e a VPS nunca ter de adivinhar. `null` = confere. Não decide nada de autorização
 * (isso é do executor e da ficha da VPS): só a FORMA, a mesma que `acaoDoCartaoValida` exige do cartão e que a CLI `plano` espera no stdin.
 */
function motivoDoTextoDoPlano(texto, cartao) {
  let c
  try {
    c = JSON.parse(String(texto ?? ''))
  } catch {
    return 'o texto do pedido não é um JSON válido (plano)'
  }
  if (!c || typeof c !== 'object' || Array.isArray(c)) return 'o texto do pedido precisa ser um objeto JSON (plano)'
  if (!AUTORIZACOES_DO_PLANO.has(c.autorizacao)) return 'a autorização do plano é "cartao", "plano" ou "merge" (plano)'
  if ((c.autorizacao === 'cartao') !== (cartao !== undefined)) return 'o id do cartão vai só com a autorização "cartao", e sempre com ela (plano)'
  if (!Array.isArray(c.passos) || c.passos.length < 1 || c.passos.length > 25) return 'o plano leva de 1 a 25 passos que tocam o servidor (plano)'
  let envios = 0
  for (const [i, p] of c.passos.entries()) {
    if (p?.tipo === 'comando' && typeof p.comando === 'string' && p.comando.trim()) continue
    if (p?.tipo === 'enviar' && typeof p.origem === 'string' && p.origem.length <= 300 && RE_ORIGEM_DO_ENVIO.test(p.origem) && typeof p.destino === 'string' && p.destino.length <= 300 && /^\/[A-Za-z0-9_./-]+$/.test(p.destino) && !p.destino.split('/').includes('..')) {
      envios++
      continue
    }
    return `o passo ${i + 1} do plano é "comando" (com o comando) ou "enviar" (origem em projetos/<apelido>/… ou atividades/<slug>/provas, e destino absoluto de até 300 caracteres); passo build não vai à VPS (plano)`
  }
  if (!Array.isArray(c.digests) || c.digests.length !== envios || c.digests.some((d) => typeof d !== 'string' || !/^[0-9a-f]{32}$/.test(d))) return 'cada passo "enviar" leva a impressão digital da origem (32 letras), na ordem dos envios (plano)'
  if (!Array.isArray(c.conferir) || c.conferir.length > 5 || c.conferir.some((x) => !x || typeof x !== 'object' || Array.isArray(x))) return 'as conferências do plano são uma lista de até 5 objetos (plano)'
  if (c.opcoes !== undefined && (!c.opcoes || typeof c.opcoes !== 'object' || Array.isArray(c.opcoes))) return 'as opções do plano são um objeto (plano)'
  return null
}

/**
 * Quantos bytes o pedido ocupa no canal (o corpo gravado, com um id do tamanho de um uuid), ou `null` quando a pasta do projeto está fora da casa. Quem monta um pedido
 * grande (o plano) pergunta ANTES de abrir o cartão: o que não cabe no teto de `TETO_DO_PEDIDO_BYTES` volta ali, não depois do ok do dono.
 */
export function tamanhoDoPedidoEmBytes({ funcao, pastaProjeto, nomeAmbiente, texto, cartao }, casa = homedir()) {
  const pasta = pastaRelativaACasa(pastaProjeto, casa)
  if (pasta === null) return null
  const corpo = JSON.stringify({ id: '00000000-0000-0000-0000-000000000000', em: new Date().toISOString(), tipo: 'ambiente', funcao, pasta, ambiente: String(nomeAmbiente ?? ''), texto: String(texto ?? ''), timeoutMs: TIMEOUT_DO_PLANO_MS, ...(cartao !== undefined ? { cartao } : {}) })
  return Buffer.byteLength(corpo, 'utf8')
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
  if (funcao === 'plano') {
    const motivo = motivoDoTextoDoPlano(texto, cartao)
    if (motivo) return semAcesso(motivo, inicio)
  }
  if (funcao === 'card') {
    let corpoDoCard = null
    try {
      corpoDoCard = JSON.parse(String(texto ?? ''))
    } catch {
      // não é JSON
    }
    if (!corpoDoCard || typeof corpoDoCard !== 'object' || Array.isArray(corpoDoCard) || Object.keys(corpoDoCard).length !== 1 || !Number.isInteger(corpoDoCard.card) || !/^[0-9]{3,9}$/.test(String(corpoDoCard.card))) {
      return semAcesso('o texto do pedido é um JSON { "card": número de 3 a 9 dígitos } (card)', inicio)
    }
    if (cartao !== undefined) return semAcesso('a leitura do card não leva cartão (card)', inicio)
  }
  if (funcao === 'api') {
    let corpoDaApi = null
    try {
      corpoDaApi = JSON.parse(String(texto ?? ''))
    } catch {
      // não é JSON
    }
    if (!corpoDaApi || typeof corpoDaApi !== 'object' || Array.isArray(corpoDaApi) || typeof corpoDaApi.papel !== 'string' || !corpoDaApi.papel || !Number.isInteger(corpoDaApi.numero) || corpoDaApi.numero < 1 || !corpoDaApi.args || typeof corpoDaApi.args !== 'object' || Array.isArray(corpoDaApi.args)) {
      return semAcesso('o texto do pedido é um JSON { papel, numero (inteiro >= 1), args (objeto) } (api)', inicio)
    }
    if (cartao !== undefined) return semAcesso('a chamada de API não leva cartão (api)', inicio)
  }
  // A pasta onde o executor põe as capturas (só a `tela`): dentro de `provas/` de uma atividade desta instância, nunca fora da casa nem em outro lugar dela.
  let destinoRelativo
  if (funcao === 'tela') {
    destinoRelativo = typeof destino === 'string' && destino ? pastaRelativaACasa(destino, casa) : null
    if (destinoRelativo === null || !RE_DESTINO_DA_TELA.test(destinoRelativo) || destinoRelativo.split('/').includes('..')) {
      return semAcesso(`a pasta de destino da prova (${String(destino)}) precisa ficar em atividades/<slug>/provas/ da casa desta instância (tela)`, inicio)
    }
  }
  // A pasta onde o executor põe o retrato e os anexos do card (só o `card`): `atividades/<slug>/card` desta casa, nada além.
  if (funcao === 'card') {
    destinoRelativo = typeof destino === 'string' && destino ? pastaRelativaACasa(destino, casa) : null
    if (destinoRelativo === null || !RE_DESTINO_DO_CARD.test(destinoRelativo) || destinoRelativo.split('/').includes('..')) {
      return semAcesso(`a pasta de destino do card (${String(destino)}) precisa ser atividades/<slug>/card da casa desta instância (card)`, inicio)
    }
  }
  // A pasta onde o executor põe as provas da chamada (só a `api`): `atividades/<slug>/provas/qa` desta casa, nada além.
  if (funcao === 'api') {
    destinoRelativo = typeof destino === 'string' && destino ? pastaRelativaACasa(destino, casa) : null
    if (destinoRelativo === null || !RE_DESTINO_DA_API.test(destinoRelativo) || destinoRelativo.split('/').includes('..')) {
      return semAcesso(`a pasta de destino das provas da API (${String(destino)}) precisa ser atividades/<slug>/provas/qa da casa desta instância (api)`, inicio)
    }
  }
  const caminhoPedido = `${base}.acao-amb.json`
  const caminhoResposta = `${base}.acao-amb-resultado.json`
  const id = randomUUID()
  const corpo = JSON.stringify({ id, em: new Date().toISOString(), tipo: 'ambiente', funcao, pasta, ambiente: String(nomeAmbiente ?? ''), texto: String(texto ?? ''), timeoutMs, ...(destinoRelativo !== undefined ? { destino: destinoRelativo } : {}), ...(cartao !== undefined ? { cartao } : {}) })
  if (Buffer.byteLength(corpo, 'utf8') > TETO_DO_PEDIDO_BYTES) {
    if (funcao === 'plano') return semAcesso(`o plano vai à VPS num pedido de ${Math.round(Buffer.byteLength(corpo, 'utf8') / 1024)} KB, e o canal leva no máximo ${TETO_DO_PEDIDO_BYTES / 1024} KB: divida em dois planos, ou encurte comandos e conferências`, inicio)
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
 * Pede `funcao` (`sql`, `comando`, `escrita`/`envio`/`dados-de-teste` com o `cartao` opcional, `ler-legado`, `tela`, `card` ou `api` com o `destino`) à VPS e devolve `{ ok, saida, truncado, duracaoMs }`. Nunca lança. Sem a variável no ambiente devolve
 * recusa e não grava nada (quem chama só a chama sob a instância; a guarda aqui é para o erro de uso não virar um canal torto).
 * `opcoes` é só do teste: `ambiente`, `casa`, `timeoutMs`, `esperaMs` (no lugar de `timeoutMs + 60 s`), `passoMs`.
 */
export function pedirAoAmbientePelaVps(pedido, opcoes = {}) {
  const base = (opcoes.ambiente ?? process.env)[VARIAVEL_DA_ACAO]
  if (!base) return Promise.resolve(semAcesso(`o pedido ao ambiente pela VPS precisa da variável ${VARIAVEL_DA_ACAO}`, Date.now()))
  const porFuncao = { plano: TIMEOUT_DO_PLANO_MS, escrita: TIMEOUT_DA_ESCRITA_MS, tela: TIMEOUT_DA_TELA_MS, card: TIMEOUT_DO_CARD_MS, api: TIMEOUT_DA_API_MS, envio: TIMEOUT_DO_ENVIO_MS, 'dados-de-teste': TIMEOUT_DOS_DADOS_DE_TESTE_MS, 'ler-legado': TIMEOUT_DO_LEGADO_MS }
  const timeoutMs = opcoes.timeoutMs ?? porFuncao[pedido?.funcao] ?? TIMEOUT_PADRAO_MS
  const config = { base, casa: opcoes.casa ?? homedir(), timeoutMs, esperaMs: opcoes.esperaMs ?? timeoutMs + FOLGA_DO_EXECUTOR_MS, passoMs: opcoes.passoMs ?? PASSO_MS }
  const anterior = filas.get(base) ?? Promise.resolve()
  const minha = anterior.then(() => umPedido(pedido, config)).catch((err) => semAcesso(`erro inesperado: ${err instanceof Error ? err.message : String(err)}`, Date.now()))
  // A fila segue mesmo se esta chamada falhar (o `catch` acima já devolve resultado, nunca rejeita).
  filas.set(base, minha)
  return minha
}

const ehTexto = (v) => typeof v === 'string'

const ehObjetoSimples = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const curtoDoEstado = (t, n) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
/** 21/12: o estado da passada de documentação como a abertura da PO o usa (vem na linha de `card-pela-vps.mjs`). A passada ainda não existe (ou não responde): ninguém espera nada dela. */
export const DOCUMENTACAO_AUSENTE = Object.freeze({ ligada: false, emDia: true, rodando: false, pendentes: [] })


/**
 * O estado da documentação na forma que a abertura usa, sem confiar no que veio. Qualquer coisa que não seja `{ ligada: boolean, ... }` é
 * "sem passada" (a função que a outra frente exporta pode ainda ter outra forma, ou faltar).
 */
export function normalizarEstadoDaDocumentacao(e) {
  if (!ehObjetoSimples(e) || typeof e.ligada !== 'boolean') return { ...DOCUMENTACAO_AUSENTE, pendentes: [] }
  const pendentes = (Array.isArray(e.pendentes) ? e.pendentes : [])
    .filter(ehObjetoSimples)
    .slice(0, 50)
    .map((p) => ({
      origem: curtoDoEstado(p.origem, 40),
      ...(p.slug !== undefined && p.slug !== null ? { slug: curtoDoEstado(p.slug, 120) } : {}),
      ...(p.card !== undefined && p.card !== null ? { card: curtoDoEstado(p.card, 12) } : {}),
      ...(p.titulo !== undefined && p.titulo !== null ? { titulo: curtoDoEstado(p.titulo, 160) } : {}),
      desde: curtoDoEstado(p.desde, 40)
    }))
  return { ligada: e.ligada, emDia: e.emDia !== false, rodando: e.rodando === true, pendentes }
}



/** A leitura que a CLI devolveu, na forma de `lerCardPelaWeb` (a mesma que o passo do fecho espera), sem confiar no que veio. `arquivo` é o do retrato na instância. */
function leituraNormalizada(l, card, arquivo) {
  return {
    ok: true,
    card: Number(l.card) || card,
    titulo: ehTexto(l.titulo) ? l.titulo : '',
    lidoEm: ehTexto(l.lidoEm) ? l.lidoEm : new Date().toISOString(),
    arquivo,
    comentarios: Number(l.comentarios) || 0,
    comentariosDeOutros: Number(l.comentariosDeOutros) || 0,
    anexos: {
      lidos: Number(l.anexos?.lidos) || 0,
      naoLidos: Array.isArray(l.anexos?.naoLidos) ? l.anexos.naoLidos.filter((x) => x && ehTexto(x.nome)).map((x) => ({ nome: x.nome, motivo: ehTexto(x.motivo) ? x.motivo : '' })) : []
    },
    leitura: l.leitura === 'incompleta' ? 'incompleta' : 'completa'
  }
}

/**
 * A leitura do card do Azure pedida à VPS (21/12/2026): devolve `async (apelido, card) => LeituraDoCard`, na MESMA forma de `lerCardPelaWeb` (ponte/mcp-web.mjs),
 * para o passo do fecho (`src/main/agentes/cardDoFecho.ts`) não perceber em que pista roda. Nunca lança.
 *  - sucesso: o retrato fica em `<casa>/atividades/<slug>/card/<N>.md`, com o marcador da pasta de anexos trocado pelo caminho absoluto da pasta `card` desta
 *    instância; `arquivo` é o caminho absoluto desse retrato. O retrato volta para a VPS junto com a pasta da atividade, e o agente de documentação o lê de lá;
 *  - a web recusou: `{ ok: false, codigo, mensagem }` com o MESMO código da recusa (o passo trata `azure-desconectado` e `sem-itens` como "projeto sem Azure");
 *  - transporte (executor fora, tempo, recusa do canal, retrato que não chegou): `{ ok: false, codigo: 'sem-acesso-pela-vps', mensagem }`.
 * `slug` é o texto ou uma função `(apelido) => slug` (a ponte nasce antes da atividade). `pedir`, `casa` e as opções do canal (`ambiente`, `esperaMs`, `passoMs`,
 * `timeoutMs`) só a suíte troca.
 */
export function lerCardPelaVps({ slug, casa = homedir(), pedir = pedirAoAmbientePelaVps, ...opcoesDoCanal } = {}) {
  return async function lerCard(apelido, card) {
    const semAcessoPelaVps = (motivo) => ({ ok: false, codigo: CODIGO_SEM_ACESSO_PELA_VPS, mensagem: String(motivo || 'a VPS não respondeu').replace(/\s+/g, ' ').trim().slice(0, 400) })
    try {
      const nome = typeof slug === 'function' ? slug(apelido) : slug
      if (!ehTexto(apelido) || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(apelido)) return semAcessoPelaVps('o apelido do projeto é inválido')
      if (!ehTexto(nome) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/.test(nome) || nome.includes('..')) return semAcessoPelaVps('não achei a atividade desta instância para guardar o card')
      const numero = Number(card)
      if (!Number.isInteger(numero) || !/^[0-9]{3,9}$/.test(String(numero))) return semAcessoPelaVps('o número do card é inválido')
      const pasta = join(casa, 'atividades', nome, 'card')
      const r = await pedir({ funcao: 'card', pastaProjeto: join(casa, 'projetos', apelido), nomeAmbiente: 'card', texto: JSON.stringify({ card: numero }), destino: pasta }, { casa, ...opcoesDoCanal })
      let o = null
      if (r?.ok === true) {
        try {
          o = JSON.parse(String(r.saida ?? ''))
        } catch {
          // linha ilegível: falha de transporte, abaixo
        }
      }
      if (!r || r.ok !== true || !o || typeof o !== 'object') {
        // `resultado.ok` falso: ou o canal recusou (o prefixo de sempre) ou a CLI disse que nem rodou (`{ ok: false, saida }`).
        let motivo = String(r?.saida ?? '')
        try {
          const falha = JSON.parse(motivo)
          if (ehTexto(falha?.saida)) motivo = falha.saida
        } catch {
          // já é o texto do motivo
        }
        return semAcessoPelaVps(motivo || 'a VPS devolveu uma resposta ilegível')
      }
      if (o.ok === true && o.recusa && typeof o.recusa === 'object') {
        return { ok: false, codigo: ehTexto(o.recusa.codigo) && o.recusa.codigo ? o.recusa.codigo.slice(0, 80) : 'erro-da-web', mensagem: ehTexto(o.recusa.mensagem) ? o.recusa.mensagem.slice(0, 400) : 'a web recusou a leitura do card' }
      }
      if (o.ok !== true || !o.leitura || typeof o.leitura !== 'object') return semAcessoPelaVps(ehTexto(o.saida) ? o.saida : 'a VPS não leu o card')
      // O retrato chegou ANTES da resposta (o executor copia e só então responde): se não está aqui, a cópia falhou sem o executor perceber.
      const retrato = join(pasta, `${numero}.md`)
      let texto
      try {
        texto = readFileSync(retrato, 'utf8')
      } catch {
        return semAcessoPelaVps('o retrato do card não chegou à instância')
      }
      const novo = texto.split(MARCADOR_DA_PASTA_DO_CARD).join(pasta)
      if (novo !== texto) {
        // Atômico no mesmo diretório: o agente de documentação nunca lê o retrato pela metade.
        const temporario = `${retrato}.tmp-${randomUUID()}`
        try {
          writeFileSync(temporario, novo, { encoding: 'utf8', mode: 0o600 })
          renameSync(temporario, retrato)
        } catch (e) {
          apagar(temporario)
          return semAcessoPelaVps(`não consegui gravar o retrato do card na instância: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
      // 21/12: o estado da documentação do projeto vem na mesma linha (a instância não alcança a VPS para consultá-lo): quem abre a PO decide a espera por ele.
      const documentacao = normalizarEstadoDaDocumentacao(o.documentacao)
      return { ...leituraNormalizada(o.leitura, numero, retrato), documentacao }
    } catch (err) {
      return semAcessoPelaVps(`erro inesperado: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
}
