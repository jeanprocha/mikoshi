#!/usr/bin/env node
// Dados de teste no banco de homologação (ou desenvolvimento), em LOTE e sem cartão, para a sessão que faz a tarefa "por conta" (28/12/2026).
//
// Por quê existe: `Gravar_no_Banco` grava uma instrução por chamada e pede um cartão a cada uma (medido: 14 cartões e 103 minutos de espera
// para mexer na massa de teste, e duas vezes o dado ficou pela metade porque a VPN caiu no meio). O Jean decidiu que ali vale a regra da QA:
// se a ficha de QA diz que o projeto pode criar dados, grava sem cartão, só em HML e DEV, só dados, tudo ou nada, tudo registrado.
// `Gravar_no_Banco` NÃO mudou: no chat da plataforma o cartão segue valendo.
//
// Não há regra de SQL nem de gravação aqui: quem valida, grava numa transação só e registra é a web (`…/console-banco/lote`). Daqui são só as
// travas que o cartão deixava de cobrir: o ambiente, a ficha de QA, a VPN e a tabela sem transação (as duas últimas, as das próprias
// ferramentas do banco).
//
//   node dados-de-teste.mjs [--home <pasta>]   (um objeto JSON no stdin: projeto, card, ambiente, porque, comandos, ensaio?)
// Uma linha JSON no stdout; saída 0 se deu certo, 2 se não.
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { conferenciasDoBanco } from './mcp-ambiente.mjs'
import { exigirProjeto } from './mcp-leitura.mjs'
import { criarChamadaAWeb } from './mcp-web.mjs'

export const ORIGEM_POR_CONTA = 'por-conta'
const MAX_COMANDOS = 20
// O lote espera na fila do projeto, sobe a rede e roda duas vezes (prévia e gravação): o prazo padrão desistiria com a gravação em curso.
const ESPERA_DO_LOTE_MS = 3 * 60_000
const CAMPOS = ['projeto', 'card', 'ambiente', 'porque', 'comandos', 'ensaio']
const CAMPOS_DO_COMANDO = ['sql', 'linhasEsperadas']
const CONFIRA_ANTES =
  'NÃO dá para afirmar se o lote foi gravado: confira no banco (consultar_banco) antes de repetir.'

const ehTexto = (v) => typeof v === 'string' && v.trim() !== ''
const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

const recusa = (erro, codigo) => ({ ok: false, erro, ...(codigo ? { codigo } : {}) })
// Quem lê a recusa é uma sessão: ela precisa saber sempre se o banco mudou.
const nadaGravado = (texto, codigo) =>
  recusa(
    /nada foi gravado/i.test(texto) ? texto : `${texto.replace(/\s+$/, '')} Nada foi gravado.`,
    codigo
  )

/** O que está errado na forma da entrada, ou `null`. */
function erroDeForma(entrada) {
  if (!ehObjeto(entrada)) return 'a entrada tem de ser um objeto JSON.'
  const sobra = Object.keys(entrada).find((k) => !CAMPOS.includes(k))
  if (sobra !== undefined)
    return `campo desconhecido: ${sobra} (os campos são ${CAMPOS.join(', ')}).`
  if (!ehTexto(entrada.projeto)) return 'projeto: o apelido do projeto.'
  if (!Number.isInteger(entrada.card) || entrada.card < 1)
    return 'card: o número do card (obrigatório: é por ele que o registro da gravação se acha depois).'
  if (!ehTexto(entrada.ambiente)) return 'ambiente: o prefixo do banco, como "HML_".'
  if (!ehTexto(entrada.porque)) return 'porque: diga para que gravar (de 20 a 400 caracteres).'
  const { comandos } = entrada
  if (!Array.isArray(comandos) || comandos.length < 1 || comandos.length > MAX_COMANDOS)
    return `comandos: uma lista de 1 a ${MAX_COMANDOS} objetos { sql, linhasEsperadas }.`
  for (const [i, c] of comandos.entries()) {
    const onde = `comandos, item ${i + 1}:`
    if (!ehObjeto(c)) return `${onde} tem de ser um objeto { sql, linhasEsperadas }.`
    const extra = Object.keys(c).find((k) => !CAMPOS_DO_COMANDO.includes(k))
    if (extra !== undefined) return `${onde} campo desconhecido: ${extra}.`
    if (!ehTexto(c.sql)) return `${onde} sql é o texto de uma instrução.`
    if (!Number.isInteger(c.linhasEsperadas) || c.linhasEsperadas < 1)
      return `${onde} linhasEsperadas é um inteiro a partir de 1.`
  }
  if (entrada.ensaio !== undefined && typeof entrada.ensaio !== 'boolean')
    return 'ensaio: true ou false.'
  return null
}

/** As travas, na ordem. Lança o texto da primeira que falhar; devolve o ambiente como a web o descreve. */
async function conferir({ home, chamarAWeb, entrada }) {
  const { projeto, ambiente, comandos } = entrada
  exigirProjeto(home, projeto)
  // Além da trava da web: daqui, sem cartão, nada sai para fora de homologação e desenvolvimento, nem a chamada.
  if (!/^(?:HML|DEV)_/.test(ambiente))
    throw new Error(
      `ambiente: ${JSON.stringify(ambiente)} recusado. Este comando só grava em homologação e desenvolvimento (prefixos HML_ e DEV_).`
    )
  const ficha = await chamarAWeb(`/api/projetos/${projeto}/qa`, null, {
    metodo: 'GET',
    oQue: 'ler a ficha de QA',
    comoConferir: 'tente de novo em instantes'
  })
  if (!ficha.respondeu || !ehObjeto(ficha.corpo))
    throw new Error(`A plataforma não devolveu a ficha de QA de ${projeto}: ${ficha.mensagem}`)
  if (ficha.corpo.ficha?.podeCriarDados !== true)
    throw new Error(
      `O projeto ${projeto} não liberou a criação de dados de teste (a ficha de QA não diz "pode criar dados"). Isso se liga na web da Mikoshi, em Configuração → QA.`
    )

  // A lista das tabelas sem transação é a mesma para o lote inteiro: a conferência roda por comando, a ida ao banco uma vez.
  const jaLidas = new Map()
  const banco = conferenciasDoBanco((caminho, corpo, opcoes) => {
    const chave = JSON.stringify([caminho, corpo])
    if (!caminho.endsWith('/console-banco/consulta')) return chamarAWeb(caminho, corpo, opcoes)
    if (!jaLidas.has(chave)) jaLidas.set(chave, chamarAWeb(caminho, corpo, opcoes))
    return jaLidas.get(chave)
  })
  const alvo = await banco.ambientePronto(projeto, ambiente, 'a gravação dos dados de teste')
  for (const [i, c] of comandos.entries()) {
    try {
      await banco.exigirTransacao(projeto, alvo, c.sql)
    } catch (e) {
      throw new Error(`comandos, item ${i + 1}: ${e.message}`)
    }
  }
  return alvo
}

/** Manda o lote à rota e traduz a resposta. Daqui em diante um erro pode já ter gravado: só se afirma o que a web afirmou. */
async function mandarLote({ chamarAWeb, entrada, alvo }) {
  const { projeto, card, porque, comandos, ensaio } = entrada
  const gravar = ensaio !== true
  const semResposta = (texto, codigo) =>
    gravar
      ? recusa(`${texto} ${CONFIRA_ANTES}`, codigo)
      : nadaGravado(`${texto} Era um ensaio.`, codigo)
  let r
  try {
    r = await chamarAWeb(
      `/api/projetos/${projeto}/console-banco/lote`,
      { prefixo: alvo.prefixo, comandos, porque, card, origem: ORIGEM_POR_CONTA, gravar },
      {
        oQue: 'gravar os dados de teste',
        comoConferir: 'confira com consultar_banco se o lote entrou',
        esperaMs: ESPERA_DO_LOTE_MS
      }
    )
  } catch (e) {
    const texto = String(e?.message ?? e)
    // Sem chave ou com a chave recusada, a chamada nem chegou a valer; o texto já diz isso.
    return /não respondeu/.test(texto) ? semResposta(texto) : nadaGravado(texto)
  }
  const codigo = ehTexto(r.corpo?.erro) ? r.corpo.erro : undefined
  if (codigo === 'gravacao-incerta') return recusa(`${r.mensagem}\n${CONFIRA_ANTES}`, codigo)
  if (!r.ok) {
    // Um 5xx sem o código da rota (queda, proxy) não diz em que ponto parou.
    if (!codigo && !(r.status >= 400 && r.status < 500)) return semResposta(r.mensagem)
    return nadaGravado(r.mensagem, codigo)
  }
  const res = r.corpo.resultado
  const modo = gravar ? 'gravado' : 'previa'
  if (res?.modo !== modo || !Array.isArray(res.comandos))
    return recusa(
      `A plataforma respondeu sem confirmar o que fez (modo ${res?.modo ?? 'ausente'}). ${CONFIRA_ANTES}`
    )
  // Só estes campos: o resto da resposta traz o endereço do banco.
  return {
    ok: true,
    modo,
    lote: res.lote,
    confere: res.confere === true,
    comandos: res.comandos.map(({ afetadas, linhasEsperadas, tabela }) => ({
      afetadas,
      linhasEsperadas,
      tabela
    }))
  }
}

/**
 * Confere e grava (ou ensaia) o lote. Devolve `{ ok: true, modo, lote, confere, comandos }` ou `{ ok: false, erro, codigo? }`. Nunca lança.
 * `fetchFn` (a rede) e `chaveDaConversa` só a suíte troca.
 */
export async function gravarDadosDeTeste({ home, entrada, fetchFn, chaveDaConversa } = {}) {
  let chamarAWeb
  let alvo
  try {
    const erro = erroDeForma(entrada)
    if (erro) return nadaGravado(erro)
    chamarAWeb = criarChamadaAWeb({ casa: home, fetchFn, chaveDaConversa })
    alvo = await conferir({ home, chamarAWeb, entrada })
  } catch (e) {
    return nadaGravado(String(e?.message ?? e))
  }
  try {
    return await mandarLote({ chamarAWeb, entrada, alvo })
  } catch (e) {
    return recusa(`${String(e?.message ?? e)} ${CONFIRA_ANTES}`)
  }
}

async function linhaDeComando(argv) {
  // Argumento torto se recusa: um `--hmoe` calado gravaria pela casa de verdade.
  if (
    argv.length &&
    !(argv.length === 2 && argv[0] === '--home' && argv[1] && !argv[1].startsWith('--'))
  )
    return nadaGravado(
      `argumento inválido: ${argv.join(' ')} (só --home <pasta>; o lote vai no stdin).`
    )
  const home = argv[1] ?? (process.env.MIKOSHI_HOME || process.env.HOME || homedir())
  let entrada
  try {
    let bruto = ''
    process.stdin.setEncoding('utf8')
    for await (const pedaco of process.stdin) bruto += pedaco
    // O BOM é o que o PowerShell põe no que manda pelo cano.
    entrada = JSON.parse(bruto.replace(/^\uFEFF/, ''))
  } catch {
    return nadaGravado('a entrada não é JSON válido: mande um objeto JSON pelo stdin.')
  }
  return gravarDadosDeTeste({ home, entrada })
}

const rodandoDireto = () => {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
  } catch {
    return false
  }
}
if (rodandoDireto()) {
  const saida = await linhaDeComando(process.argv.slice(2))
  process.stdout.write(`${JSON.stringify(saida)}\n`)
  process.exitCode = saida.ok ? 0 : 2
}
