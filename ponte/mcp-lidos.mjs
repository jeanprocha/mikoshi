// O registro de "esta sessão leu este cartão" do servidor MCP da Mikoshi (24/12/2026).
//
// Por quê existe: as ferramentas que respondem um cartão (Aprovar_*, Devolver_*, Responder_Pergunta) precisam garantir que a resposta vai
// para o cartão que a sessão LEU e apresentou ao Jean. Antes a garantia era o `protocolo`, o id do cartão, que a sessão copiava e que
// aparecia no cartão de permissão como um código sem sentido para ele. Agora a plataforma LEMBRA: `ver_atividade` e `esperando_voce`
// anotam aqui cada cartão que devolvem, e a ferramenta que responde só segue se a sessão que chama leu o cartão que achou. Cartão que
// outro abriu no lugar do lido tem outro id, não está anotado, e a resposta é recusada: a mesma trava, sem o código à vista.
//
// Regras deste arquivo, e o porquê de cada uma:
// - Mora na pasta temporária do USUÁRIO (modo 0700), nunca na casa da plataforma: leitura não pode mexer na casa (a suíte confere que
//   ela fica idêntica) e o que se lembra aqui vale por uma sessão, não por uma instalação.
// - Falha ao gravar ou ler NUNCA quebra uma ferramenta de leitura: engole e segue. Sem o registro a resposta é recusada pedindo a leitura
//   (e, em último caso, o `protocolo`), o que é seguro; quebrar a leitura de um cartão não seria.
// - A "sessão" é a casca do servidor (o processo de vida longa que o Claude Code sobe): cada chamada roda num filho que ELA cria
//   (`rodarFilho`, mcp-da-mikoshi.mjs), então o pai do filho é a casca e o `process.ppid` é estável durante a sessão. Nada novo precisa
//   passar da casca ao filho, que é o que o "CONTRATO ENTRE VERSÕES" de mcp-da-mikoshi.mjs exige (a casca de dias atrás não passa nada).
//   O pid sozinho se repete com o tempo; o instante em que o processo nasceu (`/proc/<pid>/stat`) fecha a identidade onde há /proc.
// - Entrada com mais de 7 dias é apagada, e arquivo parado há mais de 7 dias também, a cada gravação: a pasta não cresce sem fim.
//
// Arquivo solto da ponte: só importa o Node.

import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  chmodSync
} from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'

export const VALIDADE_DA_LEITURA_MS = 7 * 24 * 60 * 60 * 1000

const ehTexto = (v) => typeof v === 'string'

function donoDaPasta() {
  try {
    if (typeof process.getuid === 'function') return String(process.getuid())
    return userInfo().username
  } catch {
    return 'usuario'
  }
}

/** A pasta dos registros: uma por usuário, dentro da pasta temporária do sistema. */
export function pastaDeLidosPadrao() {
  return join(tmpdir(), `mikoshi-lidos-${donoDaPasta().replace(/[^A-Za-z0-9._-]/g, '_')}`)
}

/**
 * Quem é "esta sessão": o pid da casca (o pai do filho que roda a chamada) e, quando o sistema o diz, o instante em que ela nasceu.
 * `pid` e `leitor` só a suíte troca.
 */
export function identidadeDaSessao(pid = process.ppid, leitor = (arq) => readFileSync(arq, 'utf8')) {
  let inicio = ''
  try {
    // O campo 22 de /proc/<pid>/stat é o início do processo; o nome do processo (campo 2, entre parênteses) pode ter espaço,
    // então se conta a partir do último ")".
    const texto = leitor(`/proc/${pid}/stat`)
    const depois = texto.slice(texto.lastIndexOf(')') + 2).split(' ')
    if (/^\d+$/.test(depois[19] ?? '')) inicio = `-${depois[19]}`
  } catch {
    // sem /proc (ou processo já sumido): vale só o pid
  }
  return `${pid}${inicio}`
}

/** Cria a pasta (0700) e confere que é MESMO uma pasta do usuário: em /tmp qualquer um pode ter criado o nome antes. */
function prepararPasta(pasta) {
  mkdirSync(pasta, { recursive: true, mode: 0o700 })
  const s = lstatSync(pasta)
  if (!s.isDirectory() || s.isSymbolicLink()) throw new Error('a pasta dos lidos não é uma pasta')
  if (typeof process.getuid === 'function' && s.uid !== process.getuid()) throw new Error('a pasta dos lidos é de outro usuário')
  if ((s.mode & 0o077) !== 0) chmodSync(pasta, 0o700)
}

const arquivoDaSessao = (pasta, sessao) => join(pasta, `sessao-${String(sessao).replace(/[^A-Za-z0-9._-]/g, '_')}.json`)

function lerEntradas(arquivo) {
  try {
    const o = JSON.parse(readFileSync(arquivo, 'utf8'))
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {}
  } catch {
    return {}
  }
}

/** Anota que a sessão leu o cartão `id`. Devolve se gravou; nunca lança. */
export function anotarCartaoLido({ pasta, sessao, id, agora = Date.now() } = {}) {
  try {
    if (!ehTexto(pasta) || !pasta || !ehTexto(sessao) || !sessao || !ehTexto(id) || !id) return false
    prepararPasta(pasta)
    const arquivo = arquivoDaSessao(pasta, sessao)
    const vivas = Object.fromEntries(
      Object.entries(lerEntradas(arquivo)).filter(([, em]) => Number.isFinite(em) && agora - em <= VALIDADE_DA_LEITURA_MS)
    )
    vivas[id] = agora
    // Escrita atômica: duas chamadas da mesma sessão em paralelo (um filho por chamada) não deixam um arquivo pela metade.
    const provisorio = `${arquivo}.${process.pid}.tmp`
    writeFileSync(provisorio, JSON.stringify(vivas), { mode: 0o600 })
    renameSync(provisorio, arquivo)
    // Arquivo de sessão que ninguém toca há mais de 7 dias é de sessão que acabou.
    for (const nome of readdirSync(pasta)) {
      if (!nome.startsWith('sessao-')) continue
      try {
        const caminho = join(pasta, nome)
        if (caminho !== arquivo && agora - statSync(caminho).mtimeMs > VALIDADE_DA_LEITURA_MS) unlinkSync(caminho)
      } catch {
        // outro filho apagou antes: tudo certo
      }
    }
    return true
  } catch {
    return false
  }
}

/** A sessão leu o cartão `id` (nos últimos 7 dias)? Qualquer falha de leitura é "não". */
export function cartaoFoiLido({ pasta, sessao, id, agora = Date.now() } = {}) {
  try {
    if (!ehTexto(pasta) || !pasta || !ehTexto(sessao) || !sessao || !ehTexto(id) || !id) return false
    const em = lerEntradas(arquivoDaSessao(pasta, sessao))[id]
    return Number.isFinite(em) && agora - em <= VALIDADE_DA_LEITURA_MS
  } catch {
    return false
  }
}
