#!/usr/bin/env node
// A PROVA DE TELA PEDIDA POR UMA INSTÂNCIA DO EXECUTOR, RODADA NA VPS (lote C, 18/12/2026).
//
// A atividade que roda numa instância do notebook não tem Chromium, VPN do cliente nem sessão de login (decisão do dono: isso fica na VPS).
// `executarNaTela` (src/main/navegador.ts) pede então a prova pelo canal do ambiente (`ponte/ambiente-por-procuracao.mjs`, função `tela`), e o
// EXECUTOR, que roda na VPS, chama este roteador. Ele faz o mesmo que o pai faz antes de lançar o `navegador.mjs`, mas com os arquivos DA VPS:
// a instância tem shell e não é confiável para dizer onde o navegador pode ir nem como ele entra. Do pedido só valem `url_inicial`,
// `entrar_como`, `passos` e `tetoMs` (e este nunca passa do teto do código); `hosts`, `login`, `apelido`, `sessao` e `pasta` que vierem nele são ignorados.
//
// Uso (um JSON em UMA linha no stdout; saída 0 se a prova rodou e deixou `resultado.json`, 1 se não, 2 se faltou argumento):
//   node tela-pela-vps.mjs rodar <pastaProjeto absoluta> <slug da atividade> <pasta de saída absoluta>   (pedido em JSON no STDIN)
//   node tela-pela-vps.mjs limpar <apelido> <slug>     (apaga as sessões de login que a atividade guardou; é o que o fechamento chama)
// `saida` é um motivo curto quando não rodou; a recusa de validação (forma, login, host, preview, VPN) começa por `recusado: `, e nesse caso nada foi
// aberto nem gravado na pasta de saída. NENHUM segredo sai no stdout nem no stderr (o stderr fica vazio; o que o filho disse vai mascarado em `saida`).
//
// Este módulo é solto: só importa vizinhos e Node, e NÃO faz nada ao ser importado (o implantador o importa de verdade) — só quando executado direto.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { apagarSessoesDeTela, chavesDeSegredo, entrarNaFilaDeTela, lerConfigNavegador, lerSegredosEnv, mascararTexto, prepararTelaPedidaPelaVps, rodarFilho, textoDaEsperaNaFila } from './navegador.bundle.mjs'
import { apelidoDe, comVpn, ehVpnDeAtividade, vpnDoProjeto } from './ambiente.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const NAVEGADOR_MJS = join(AQUI, 'navegador.mjs')
/** O mesmo teto do pedido que o canal do ambiente aceita (`TETO_DO_PEDIDO_BYTES`): o texto da instância já chega limitado, e aqui se confere de novo. */
const TETO_DO_PEDIDO_BYTES = 60 * 1024
/** A folga entre o teto do filho e a morte do grupo pelo pai: a mesma de `executarNaTela`. */
const MARGEM_DO_PAI_MS = 15_000
const SLUG_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/
const APELIDO_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/
const acessos = () => process.env.AMBIENTE_ACESSOS_DIR || join(homedir(), 'acessos')

/** Os valores do `segredos.env` do projeto, só para MASCARAR o que sair (nunca para devolver). */
function valoresDosSegredos(apelido) {
  try {
    return Object.values(lerSegredosEnv(readFileSync(join(acessos(), apelido, 'segredos.env'), 'utf8'))).filter((v) => v && v.length >= 3)
  } catch {
    return []
  }
}

/** A máscara que sai nos arquivos que voltam à instância (a do filho é '••••' e só cobre usuário e senha do login). */
const MASCARA_DA_SAIDA = '***'
/** Menos que isto não se mascara por substituição cega: "abc" trocaria pedaços de palavras e estragaria o arquivo. */
const MINIMO_PARA_MASCARAR = 6
/** O nome da chave do `segredos.env` que guarda um segredo (senha, token, chave de API); usuário e URL do login não entram. */
const CHAVE_DE_SEGREDO = /(SENHA|PASSW|PASS$|TOKEN|SECRET|SEGREDO|API_?KEY|CHAVE)/i
/** Cabeçalhos cujo valor nunca volta, onde estiverem registrados de forma estruturada. */
const CABECALHO_SECRETO = /^(cookie|set-cookie|authorization|proxy-authorization)$/i

/** Os valores a mascarar para esta chamada: a senha do login usado e toda chave de segredo do `segredos.env` do projeto. `curtos` são as que ficaram de fora por serem curtas ({ nome, valor }: o valor só serve para dizer se apareceu num arquivo, nunca sai). */
function segredosParaMascarar(apelido, entrada) {
  let env = {}
  try {
    env = lerSegredosEnv(readFileSync(join(acessos(), apelido, 'segredos.env'), 'utf8'))
  } catch {
    return { valores: [], curtos: [] }
  }
  const chaves = entrada.entrarComo && entrada.login ? chavesDeSegredo(entrada.entrarComo, entrada.login) : null
  const nomes = new Set([...(chaves ? [chaves.senha] : []), ...Object.keys(env).filter((k) => CHAVE_DE_SEGREDO.test(k) && k !== chaves?.usuario && k !== chaves?.url)])
  const valores = new Set()
  const curtos = []
  for (const nome of nomes) {
    const v = env[nome]
    if (!v) continue
    if (v.length >= MINIMO_PARA_MASCARAR) valores.add(v)
    else curtos.push({ nome, valor: v })
  }
  // O mais comprido primeiro: um segredo que contém outro não pode sobrar pela metade.
  return { valores: [...valores].sort((a, b) => b.length - a.length), curtos }
}

/** Troca os valores de cabeçalho secreto, em qualquer profundidade, e devolve quantos trocou. */
function mascararCabecalhos(no) {
  let n = 0
  if (Array.isArray(no)) for (const x of no) n += mascararCabecalhos(x)
  else if (no && typeof no === 'object') {
    for (const [k, v] of Object.entries(no)) {
      if (CABECALHO_SECRETO.test(k) && typeof v === 'string' && v !== MASCARA_DA_SAIDA) {
        no[k] = MASCARA_DA_SAIDA
        n++
      } else n += mascararCabecalhos(v)
    }
  }
  return n
}

/**
 * Varre os arquivos de TEXTO da pasta de saída (`*.json`, `*.txt`, `*.md`; não `arquivos/`, que são downloads do site) antes de ela sair da VPS para a
 * instância, que não pode receber credencial: troca toda ocorrência exata dos valores secretos (e a forma escapada de JSON) por `***`, e os valores de
 * cabeçalho secreto dos JSON. O filho já mascara usuário e senha com a máscara dele; aqui é a segunda trava, para o que ele não conhece (token, chave de API).
 */
function mascararPasta(pasta, valores, curtos = []) {
  let trocas = 0
  /** Os NOMES das chaves curtas cujo valor aparece num arquivo varrido: é isso que fica sem máscara de verdade. */
  const curtosVistos = new Set()
  let nomes = []
  try {
    nomes = readdirSync(pasta, { withFileTypes: true }).filter((d) => d.isFile() && /\.(json|txt|md)$/i.test(d.name)).map((d) => d.name)
  } catch {
    return { trocas: 0, curtosVistos: [] }
  }
  for (const nome of nomes) {
    const caminho = join(pasta, nome)
    let texto
    try {
      texto = readFileSync(caminho, 'utf8')
    } catch {
      continue
    }
    let novo = texto
    let n = 0
    for (const v of valores) {
      // Em JSON o valor aparece escapado (aspas, barra): troca as duas formas.
      for (const forma of new Set([v, JSON.stringify(v).slice(1, -1)])) {
        const partes = novo.split(forma)
        if (partes.length > 1) {
          n += partes.length - 1
          novo = partes.join(MASCARA_DA_SAIDA)
        }
      }
    }
    if (/\.json$/i.test(nome)) {
      try {
        const obj = JSON.parse(novo)
        const h = mascararCabecalhos(obj)
        if (h) {
          n += h
          novo = JSON.stringify(obj, null, 2)
        }
      } catch {
        // JSON ilegível: fica só a troca de texto
      }
    }
    for (const c of curtos) if (novo.includes(c.valor)) curtosVistos.add(c.nome)
    if (n) {
      writeFileSync(caminho, novo, 'utf8')
      trocas += n
    }
  }
  return { trocas, curtosVistos: [...curtosVistos] }
}

/** O host de um endereço declarado (`host`, `host:porta` ou URL), em minúsculas; '' se não der para ler. */
function hostDoEndereco(endereco) {
  const t = String(endereco ?? '').trim().toLowerCase()
  if (!t) return ''
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(t) ? t : `http://${t}`).hostname
  } catch {
    return ''
  }
}

/**
 * Roda a prova. `textoDoPedido` é o JSON do stdin. Nunca lança: devolve `{ ok, saida, truncado, duracaoMs }`.
 */
export async function rodar(pastaProjeto, slug, pastaDeSaida, textoDoPedido) {
  // Esta é a VPS: `MIKOSHI_ACAO_BASE` herdado (de um shell de atividade, de um serviço mal configurado) faria `ambiente.mjs` pedir a si mesmo.
  delete process.env.MIKOSHI_ACAO_BASE
  delete process.env.MIKOSHI_EXECUTOR
  const inicio = Date.now()
  let segredos = []
  const fim = (ok, saida, extra = {}) => ({ ok, saida: mascararTexto(String(saida ?? ''), segredos).slice(0, 600), truncado: false, duracaoMs: Date.now() - inicio, ...extra })
  const recusa = (motivo) => fim(false, `recusado: ${motivo}`)

  if (typeof slug !== 'string' || !SLUG_VALIDO.test(slug) || slug.includes('..')) return recusa('o nome da atividade (slug) é inválido')
  if (typeof pastaProjeto !== 'string' || !isAbsolute(pastaProjeto) || !existsSync(pastaProjeto)) return recusa('a pasta do projeto não existe na VPS (precisa ser um caminho absoluto)')
  if (typeof pastaDeSaida !== 'string' || !isAbsolute(pastaDeSaida) || resolve(pastaDeSaida) !== pastaDeSaida.replace(/\/+$/, '') || pastaDeSaida === '/') return recusa('a pasta de saída precisa ser um caminho absoluto, sem ".." nem "."')
  if (typeof textoDoPedido !== 'string' || Buffer.byteLength(textoDoPedido, 'utf8') > TETO_DO_PEDIDO_BYTES) return recusa(`o pedido está vazio ou passa de ${TETO_DO_PEDIDO_BYTES / 1024} KB`)
  let pedido
  try {
    pedido = JSON.parse(textoDoPedido)
  } catch {
    return recusa('o pedido não é um JSON válido')
  }

  const apelido = apelidoDe(pastaProjeto)
  segredos = valoresDosSegredos(apelido)
  // A ficha DA VPS: `hosts`, `logins` e o que mais o pedido disser sobre isso não contam.
  let config
  try {
    config = lerConfigNavegador(pastaProjeto)
  } catch (e) {
    return recusa(`a ficha do navegador da VPS não pôde ser lida: ${e instanceof Error ? e.message : String(e)}`)
  }
  const pasta = pastaDeSaida.replace(/\/+$/, '')
  const preparo = prepararTelaPedidaPelaVps(pedido, config, { apelido, pasta, slug, pastaDoProjeto: pastaProjeto })
  if (!preparo.ok) return recusa(preparo.motivo)
  const { entrada } = preparo

  // VPN (a do projeto, na VPS): sobe só quando algum endereço da chamada é ALVO declarado dela, ou quando o login não diz a URL (ela vem do
  // `segredos.env`, e não dá para saber de que lado fica). Mesmo ciclo de `sql` e `comando`: sobe, roda e derruba (ou segura, com atividade viva).
  const vpn = vpnDoProjeto(pastaProjeto)
  const urls = [...entrada.passos.filter((p) => p.acao === 'abrir').map((p) => p.url ?? ''), ...(entrada.login?.url ? [entrada.login.url] : [])]
  const emAlvo = urls.some((u) => hostDoEndereco(u) && (vpn.alvos ?? []).some((a) => hostDoEndereco(a) === hostDoEndereco(u)))
  const precisaDaVpn = ehVpnDeAtividade(vpn) && (emAlvo || (!!entrada.login && !entrada.login.url))

  // 22/12: UM navegador por vez na VPS, em ordem de chegada, vindo de qualquer atividade (a pista da VPS usa a mesma fila, em `executarNaTela`). A vez
  // vem ANTES da VPN (ela não fica de pé esperando) e do prazo do filho (só conta depois da vez). Fila que não andou = recusa, nada aberto.
  const vez = await entrarNaFilaDeTela({ quem: slug })
  if (!vez.ok) return recusa(vez.motivo)
  try {
    try {
      mkdirSync(pasta, { recursive: true, mode: 0o700 })
      // O resultado de uma prova anterior na mesma pasta não pode passar por este.
      rmSync(join(pasta, 'resultado.json'), { force: true })
      writeFileSync(join(pasta, 'passos.json'), JSON.stringify(entrada, null, 2), { encoding: 'utf8', mode: 0o600 })
    } catch (e) {
      return fim(false, `não consegui preparar a pasta de saída: ${e instanceof Error ? e.message : String(e)}`)
    }

    const prazoDoPai = entrada.tetoMs + MARGEM_DO_PAI_MS
    const executar = async () => ({ ok: true, filho: await rodarFilho(process.execPath, NAVEGADOR_MJS, join(pasta, 'passos.json'), prazoDoPai) })
    const r = precisaDaVpn ? await comVpn(pastaProjeto, executar) : await executar()
    if (!r.filho) return recusa(`a tela fica atrás da VPN do projeto e ela não subiu (${String(r.saida ?? '').trim() || 'sem saída'})`)

    const filho = r.filho
    // A espera da fila vai no `resultado.json` (é dele que o resumo da instância sai) e na `saida`: sem isto ninguém entende uma prova que demorou.
    const espera = textoDaEsperaNaFila(vez.esperaMs)
    try {
      const caminhoDoResultado = join(pasta, 'resultado.json')
      const resultadoDoFilho = JSON.parse(readFileSync(caminhoDoResultado, 'utf8'))
      writeFileSync(caminhoDoResultado, JSON.stringify({ ...resultadoDoFilho, esperaNaFilaMs: vez.esperaMs }, null, 2), 'utf8')
    } catch {
      // sem resultado do filho não há onde pôr; a `saida` abaixo diz a espera de qualquer jeito
    }
    // Antes de dizer qualquer coisa: a pasta vai ser copiada para a instância, que não recebe credencial.
    const { valores: aMascarar, curtos } = segredosParaMascarar(apelido, entrada)
    const { trocas: mascarados, curtosVistos } = mascararPasta(pasta, aMascarar, curtos)
    const avisoCurto = curtosVistos.length ? ` Sem máscara por serem curtos (menos de ${MINIMO_PARA_MASCARAR} caracteres): ${curtosVistos.join(', ')}.` : ''
    const extra = { mascarados, ...(curtosVistos.length ? { semMascara: curtosVistos } : {}) }
    let resultadoOk = false
    try {
      JSON.parse(readFileSync(join(pasta, 'resultado.json'), 'utf8'))
      resultadoOk = true
    } catch {
      resultadoOk = false
    }
    if (resultadoOk) return fim(true, `a prova rodou na VPS; o resultado está na pasta de saída.${espera ? ` ${espera}` : ''}${avisoCurto}`, extra)
    const motivo = filho.estourou
      ? `o navegador não terminou em ${Math.round(prazoDoPai / 1000)} s e foi encerrado à força`
      : `o processo do navegador saiu sem resultado (código ${filho.codigo})${filho.erro ? `: ${filho.erro.slice(0, 400)}` : ''}`
    return fim(false, `${motivo}.${espera ? ` ${espera}` : ''}${avisoCurto}`, extra)
  } finally {
    vez.sair()
  }
}

/** Apaga as sessões de login que a atividade guardou na VPS (no concluir e no cancelar). */
export function limpar(apelido, slug) {
  if (typeof apelido !== 'string' || !APELIDO_VALIDO.test(apelido) || apelido.includes('..')) return { ok: false, saida: 'o apelido do projeto é inválido', truncado: false, duracaoMs: 0 }
  if (typeof slug !== 'string' || !SLUG_VALIDO.test(slug) || slug.includes('..')) return { ok: false, saida: 'o nome da atividade (slug) é inválido', truncado: false, duracaoMs: 0 }
  const n = apagarSessoesDeTela(apelido, slug)
  return { ok: true, saida: `${n} sessão(ões) de login apagada(s)`, truncado: false, duracaoMs: 0 }
}

/** O stdin inteiro, ou null se passar do teto (o pedido legítimo já chega com no máximo 60 KB). */
async function lerStdin(teto) {
  const partes = []
  let total = 0
  for await (const parte of process.stdin) {
    total += parte.length
    if (total > teto) return null
    partes.push(parte)
  }
  return Buffer.concat(partes).toString('utf8')
}

async function main() {
  delete process.env.MIKOSHI_ACAO_BASE
  delete process.env.MIKOSHI_EXECUTOR
  const [, , subcomando, ...resto] = process.argv
  let resultado
  let codigo = null
  if (subcomando === 'rodar' && resto.length === 3) {
    const texto = await lerStdin(TETO_DO_PEDIDO_BYTES * 2)
    resultado = texto === null ? { ok: false, saida: `recusado: o pedido passa de ${TETO_DO_PEDIDO_BYTES / 1024} KB`, truncado: false, duracaoMs: 0 } : await rodar(resto[0], resto[1], resto[2], texto)
  } else if (subcomando === 'limpar' && resto.length === 2) {
    resultado = limpar(resto[0], resto[1])
  } else {
    resultado = { ok: false, saida: 'uso: tela-pela-vps.mjs rodar <pastaProjeto> <slug> <pastaDeSaida> (pedido JSON no stdin) | limpar <apelido> <slug>', truncado: false, duracaoMs: 0 }
    codigo = 2
  }
  process.stdout.write(`${JSON.stringify(resultado)}\n`)
  process.exit(codigo ?? (resultado.ok ? 0 : 1))
}

// Só dispara a CLI quando o arquivo é executado diretamente: o implantador (e o teste) o importam e nada acontece.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
