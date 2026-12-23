#!/usr/bin/env node
// A CHAMADA DE API PEDIDA POR UMA INSTÂNCIA DO EXECUTOR, RODADA NA VPS (22/12/2026).
//
// A atividade que roda numa instância do notebook não tem a VPN do cliente, o `~/acessos/<apelido>/segredos.env` nem a ficha de verdade (a cópia dela
// não vale). O `chamar_api` de lá saía da rede do notebook, sem VPN, e recusava `credencial`: uma atividade de 22/12 não mediu a API do cliente.
// Este é o terceiro do molde da prova de tela (`ponte/tela-pela-vps.mjs`) e da leitura do card (`ponte/card-pela-vps.mjs`): o EXECUTOR, que roda na
// VPS, chama esta CLI com os arquivos DA VPS, e a pasta da prova volta para a instância. Roda o MESMO `chamarApi` da pista da VPS (bundle `api.bundle.mjs`),
// não uma cópia: as regras (host da lista, PO e Arquiteta só GET/HEAD, `credencial` só da QA, máscara, VPN antes e depois da falha) são as dele.
//
// A instância tem shell e não é confiável: do pedido só valem `papel`, `numero` e `args`. `hosts`, `login`, `apelido`, `pasta`, `home` e o que mais vier
// nele são IGNORADOS; a ficha, o `segredos.env`, a VPN e o porta-tokens são os da VPS.
//
// Uso (UMA linha de JSON no stdout; saída 0 se a chamada RODOU, 1 se não, 2 se faltou argumento):
//   node api-pela-vps.mjs chamar <pastaProjeto absoluta> <slug da atividade> <pasta de saída absoluta>   (pedido em JSON no STDIN: { papel, numero, args })
//   node api-pela-vps.mjs limpar <apelido> <slug>     (apaga o porta-tokens da atividade; é o que o fechamento chama)
// Quando a chamada RODEU (inclusive a que a ferramenta recusou ou cuja conferência falhou): `ok: true` e `saida` é o texto de um JSON
//   { falhou, texto, status?, semConexao?, tokens, pastas }
// `texto` é exatamente o que a ferramenta devolveria ao agente; `tokens` são os NOMES guardados (o valor nunca sai da VPS); `pastas` os números de
// `provas/qa/<n>` criados nesta chamada (uma repetição depois de ligar a VPN cria a `n+1`). Quando nem rodou (slug, pasta, forma do pedido, papel, host
// da própria VPS, preview): `ok: false` e `saida` começa por `recusado: `, e nada foi enviado nem gravado na pasta de saída.
// As provas saem em `<pasta de saída>/provas/qa/<n>/{requisicao,resposta}.json` (mascaradas) e `provas/qa/tokens.json` (só os nomes).
// NENHUM segredo sai no stdout, no stderr (fica vazio) nem nos arquivos.
//
// Este módulo é solto: só importa vizinhos e Node, e NÃO faz nada ao ser importado (o implantador o importa de verdade) — só quando executado direto.
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chamarApiNaVps, conferirArgumentosDaApi, ehAlvoDaPropriaVps, ehUrlDePreviewDaPlataforma, mascararSegredosConhecidos, papeisComChamarApi, pastaDasSessoesDeTela, projetoPodeTerVpn, segredosDoProjeto } from './api.bundle.mjs'
import { apelidoDe, comVpn, ehVpnDeAtividade, garantirVpnParaUrl, vpnDoProjeto } from './ambiente.mjs'

/** O mesmo teto do pedido que o canal do ambiente aceita (`TETO_DO_PEDIDO_BYTES`): o texto da instância já chega limitado, e aqui se confere de novo. */
const TETO_DO_PEDIDO_BYTES = 60 * 1024
const SLUG_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/
const APELIDO_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/
/** Um `provas/qa/<n>` além disto não é de atividade nenhuma: o número vem da instância e vira nome de pasta. */
const NUMERO_MAXIMO = 100_000
/**
 * O `texto` devolvido nunca passa disto (a ferramenta já corta o corpo em 4 mil; sobra a margem das notas e dos cabeçalhos). O número não é à toa: a `saida` é este
 * texto DENTRO de um JSON, e o executor corta a `saida` em 256 KB (`AMBIENTE.SAIDA_MAXIMA` e o teto do auxiliar da VPS). Caractere de controle vira `\u00XX` (6x),
 * então 40 mil caracteres de texto ocupam no máximo 240 KB: a linha de JSON chega inteira e a instância nunca lê um JSON cortado ao meio.
 */
const TEXTO_MAXIMO = 40_000

/** Acima disto no arquivo do porta-tokens a leitura desiste: é lixo, não token. */
const ARQUIVO_DE_TOKENS_MAXIMO = 1024 * 1024

/** A casa da VPS: a de quem roda (o executor, o `jean`). Só a suíte troca. */
const casaDe = (opcoes) => opcoes?.casa ?? homedir()

/** O `home` que o `chamarApi` espera (ele lê `<home>/acessos/<apelido>/segredos.env`): respeita `AMBIENTE_ACESSOS_DIR` quando termina em `acessos`. */
function homeDosAcessos(casa) {
  const dir = process.env.AMBIENTE_ACESSOS_DIR
  return dir && basename(dir) === 'acessos' ? dirname(dir) : casa
}

/**
 * O porta-tokens em ARQUIVO: cada chamada é um processo, e o `guardar_como` de uma tem de valer para o `usar` da seguinte. Mora junto das sessões de login
 * da prova de tela (`<acessos>/<apelido>/sessoes-tela/`, pasta 700), no arquivo `<slug>--api-tokens.json` (600): o `apagarSessoesDeTela` do fechamento
 * da tela, que apaga tudo que começa por `<slug>--`, o leva junto. O VALOR do token só existe aqui; para a instância vão só os nomes.
 */
function portaEmArquivo(apelido, slug, casa) {
  const pasta = pastaDasSessoesDeTela(apelido, casa)
  const arquivo = join(pasta, `${slug}--api-tokens.json`)
  const ler = () => {
    try {
      const bruto = readFileSync(arquivo, 'utf8')
      if (bruto.length > ARQUIVO_DE_TOKENS_MAXIMO) return []
      const j = JSON.parse(bruto)
      return (Array.isArray(j?.tokens) ? j.tokens : []).filter(
        (t) => t && typeof t.nome === 'string' && typeof t.valor === 'string' && (t.tipo === 'bearer' || t.tipo === 'cookie') && typeof t.origem === 'string' && typeof t.guardadoEm === 'string'
      )
    } catch {
      return []
    }
  }
  return {
    arquivo,
    obter: (_pasta, nome) => ler().find((t) => t.nome === nome),
    entradas: () => ler().map(({ nome, ...token }) => [nome, token]),
    guardar: (_pasta, nome, token) => {
      const todos = ler().filter((t) => t.nome !== nome)
      todos.push({ nome, ...token })
      mkdirSync(pasta, { recursive: true, mode: 0o700 })
      try {
        chmodSync(pasta, 0o700)
      } catch {
        // pasta de outro dono: o modo do arquivo ainda vale
      }
      // Escreve num vizinho e renomeia: o leitor de outro processo nunca vê o arquivo pela metade.
      const temporario = `${arquivo}.${process.pid}.tmp`
      writeFileSync(temporario, JSON.stringify({ aviso: 'valores de token: nunca saem da VPS', tokens: todos }, null, 2), { encoding: 'utf8', mode: 0o600 })
      renameSync(temporario, arquivo)
    }
  }
}

/** A VPN do projeto na VPS, com a MESMA guarda da pista de lá (`vpnDaChamadaDe`, arquiteta.ts): só projeto com ficha de VPN carrega o `ambiente.mjs`. */
function vpnDaVps(pastaProjeto, apelido, acessos) {
  const nada = { ok: true, ligou: false, saida: '' }
  return async (url, depoisDeFalha) => {
    if (!projetoPodeTerVpn(acessos, apelido)) return nada
    try {
      const r = await garantirVpnParaUrl(pastaProjeto, url, { depoisDeFalha })
      return { ok: r.ok, ligou: r.ligou, saida: String(r.saida ?? '').slice(0, 200) }
    } catch {
      return nada
    }
  }
}

/** O host de um endereço declarado (`host`, `host:porta` ou URL), em minúsculas; '' se não der para ler (a mesma leitura de `tela-pela-vps.mjs`). */
function hostDoEndereco(endereco) {
  const t = String(endereco ?? '').trim().toLowerCase()
  if (!t) return ''
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(t) ? t : `http://${t}`).hostname
  } catch {
    return ''
  }
}

/** Os números das pastas `provas/qa/<n>` que existem em `pastaDeSaida`, em ordem. */
function pastasDeProva(pastaDeSaida) {
  try {
    return readdirSync(join(pastaDeSaida, 'provas', 'qa'), { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d+$/.test(d.name))
      .map((d) => Number(d.name))
      .sort((a, b) => a - b)
  } catch {
    return []
  }
}

/** O status e a falta de conexão da ÚLTIMA tentativa, lidos da prova que a ferramenta gravou (ela não os devolve fora do texto). */
function desfechoDaUltimaProva(pastaDeSaida, pastas) {
  if (!pastas.length) return {}
  try {
    const r = JSON.parse(readFileSync(join(pastaDeSaida, 'provas', 'qa', String(pastas[pastas.length - 1]), 'resposta.json'), 'utf8'))
    if (Number.isInteger(r?.status)) return { status: r.status }
    if (typeof r?.erro === 'string') return { semConexao: true }
  } catch {
    // sem resposta gravada: nada a dizer
  }
  return {}
}

/**
 * A segunda trava: varre os arquivos de texto da pasta de saída e troca, pelo que a ferramenta não conhece, os valores do `segredos.env` e dos tokens
 * guardados. A ferramenta já mascara (`chamarApi`); aqui a pasta vai ser copiada para uma máquina que não pode receber credencial.
 */
function varrerPasta(pasta, valores) {
  const alvos = [...new Set(valores.filter((v) => typeof v === 'string' && v.length >= 6))].sort((a, b) => b.length - a.length)
  if (!alvos.length) return
  const visitar = (dir) => {
    let itens = []
    try {
      itens = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const d of itens) {
      const caminho = join(dir, d.name)
      if (d.isDirectory()) visitar(caminho)
      else if (d.isFile() && /\.(json|txt|md)$/i.test(d.name)) {
        let texto
        try {
          texto = readFileSync(caminho, 'utf8')
        } catch {
          continue
        }
        let novo = texto
        for (const v of alvos) for (const forma of new Set([v, JSON.stringify(v).slice(1, -1)])) novo = novo.split(forma).join('***')
        if (novo !== texto) writeFileSync(caminho, novo, 'utf8')
      }
    }
  }
  visitar(pasta)
}

/**
 * Roda a chamada. `textoDoPedido` é o JSON do stdin. Nunca lança: devolve `{ ok, saida, truncado, duracaoMs }`.
 * `opcoes` (só a suíte): `fetchFn` (no lugar da rede), `vpn` (no lugar da VPN da VPS) e `casa` (no lugar de `homedir()`).
 */
export async function chamar(pastaProjeto, slug, pastaDeSaida, textoDoPedido, opcoes = {}) {
  // Esta é a VPS: `MIKOSHI_ACAO_BASE` herdado (de um shell de atividade, de um serviço mal configurado) faria `chamarApi` se achar numa instância
  // (`naInstancia()`), recusar `credencial` e o `ambiente.mjs` pedir a si mesmo.
  delete process.env.MIKOSHI_ACAO_BASE
  delete process.env.MIKOSHI_EXECUTOR
  const inicio = Date.now()
  const fim = (ok, saida, truncado = false) => ({ ok, saida: String(saida ?? ''), truncado, duracaoMs: Date.now() - inicio })
  // O motivo de recusa pode ecoar um pedaço do pedido (nome de campo, host): vai curto, numa linha.
  const recusa = (motivo) => fim(false, `recusado: ${String(motivo).replace(/\s+/g, ' ').slice(0, 400)}`)

  if (typeof slug !== 'string' || !SLUG_VALIDO.test(slug) || slug.includes('..')) return recusa('o nome da atividade (slug) é inválido')
  if (typeof pastaProjeto !== 'string' || !isAbsolute(pastaProjeto) || !existsSync(pastaProjeto)) return recusa('a pasta do projeto não existe na VPS (precisa ser um caminho absoluto)')
  if (typeof pastaDeSaida !== 'string' || !isAbsolute(pastaDeSaida) || resolve(pastaDeSaida) !== pastaDeSaida.replace(/\/+$/, '') || pastaDeSaida === '/') return recusa('a pasta de saída precisa ser um caminho absoluto, sem ".." nem "."')
  if (typeof textoDoPedido !== 'string' || !textoDoPedido.trim() || Buffer.byteLength(textoDoPedido, 'utf8') > TETO_DO_PEDIDO_BYTES) return recusa(`o pedido está vazio ou passa de ${TETO_DO_PEDIDO_BYTES / 1024} KB`)
  let pedido
  try {
    pedido = JSON.parse(textoDoPedido)
  } catch {
    return recusa('o pedido não é um JSON válido')
  }
  if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido)) return recusa('o pedido precisa ser um objeto { papel, numero, args }')
  const papeis = papeisComChamarApi()
  if (typeof pedido.papel !== 'string' || !papeis.includes(pedido.papel)) return recusa(`\`papel\` precisa ser um destes (os que têm chamar_api): ${papeis.join(', ')}`)
  if (!Number.isInteger(pedido.numero) || pedido.numero < 1 || pedido.numero > NUMERO_MAXIMO) return recusa(`\`numero\` (a primeira pasta provas/qa/<n>) precisa ser um inteiro de 1 a ${NUMERO_MAXIMO}`)
  // `args` são os argumentos da ferramenta, e só eles: campo desconhecido é recusado (a instância não ganha um canal lateral por ali).
  const conferidos = conferirArgumentosDaApi(pedido.args)
  if (!conferidos.ok) return recusa(`\`args\` não é o que chamar_api recebe (${conferidos.motivo})`)
  const { args } = conferidos
  // O canal da instância não alcança a própria VPS, mesmo que a ficha liste o endereço: antes dos hosts, a frase certa é mais útil que "host não declarado".
  if (ehUrlDePreviewDaPlataforma(args.url)) return recusa('o preview da plataforma só existe numa atividade aberta na VPS: não é alcançável pelo canal de uma instância do notebook. Chame um endereço do cliente declarado na ficha, ou registre o que faltou como pendência para uma atividade na VPS')
  if (ehAlvoDaPropriaVps(args.url)) return recusa('o endereço é a própria VPS (localhost, 127.0.0.0/8, 0.0.0.0 ou ::1): este canal não alcança serviços locais da VPS. Chame um endereço do cliente declarado na ficha')

  const casa = casaDe(opcoes)
  const acessos = process.env.AMBIENTE_ACESSOS_DIR || join(casa, 'acessos')
  const apelido = apelidoDe(pastaProjeto)
  if (!APELIDO_VALIDO.test(apelido) || apelido.includes('..')) return recusa('o apelido do projeto na VPS é inválido')
  const saida = pastaDeSaida.replace(/\/+$/, '')

  // VPN (a do projeto, na VPS): quando o host é ALVO declarado dela, a chamada inteira roda dentro de `comVpn`, como a prova de tela. Com atividade viva
  // do projeto na VPS ele segura a VPN até o fim dela; sem (o espelho da atividade da instância pode não ter chegado em `~/atividades`), sobe, roda e
  // derruba. Assim a VPN sobe em qualquer caso. A repetição depois de falha de conexão, em host que não é alvo, segue pelo `deps.vpn` de `chamarApi`.
  const vpnDoProj = vpnDoProjeto(pastaProjeto)
  const hostDaUrl = hostDoEndereco(args.url)
  const emAlvo = !!hostDaUrl && ehVpnDeAtividade(vpnDoProj) && (vpnDoProj.alvos ?? []).some((a) => hostDoEndereco(a) === hostDaUrl)
  if (!emAlvo) return rodarChamada()
  let resultado = null
  const v = await comVpn(pastaProjeto, async () => {
    resultado = await rodarChamada()
    return { ok: true }
  })
  if (!resultado) return recusa(`a API fica atrás da VPN do projeto e ela não subiu (${String(v?.saida ?? '').replace(/^VPN não subiu:\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'sem saída'})`)
  return resultado

  async function rodarChamada() {
  try {
    mkdirSync(saida, { recursive: true, mode: 0o700 })
    // O que sobrou de uma chamada anterior na mesma pasta não pode passar por esta: o número da prova citado no texto tem de ser o desta chamada.
    rmSync(join(saida, 'provas'), { recursive: true, force: true })
  } catch (e) {
    return fim(false, `não consegui preparar a pasta de saída: ${e instanceof Error ? e.message.slice(0, 200) : 'erro'}`)
  }

  const porta = portaEmArquivo(apelido, slug, casa)
  const home = homeDosAcessos(casa)
  let segredos = []
  try {
    const r = await chamarApiNaVps({
      papel: pedido.papel,
      args,
      pastaDoProjeto: pastaProjeto,
      home,
      apelido,
      pastaDeSaida: saida,
      primeiraPasta: pedido.numero,
      portaTokens: porta,
      ...(opcoes.fetchFn ? { fetchFn: opcoes.fetchFn } : {}),
      // A VPN é a da VPS pelo `ambiente.mjs`, a mesma que a pista da VPS usa (`garantirVpnParaUrl`); só a suíte a troca.
      vpn: opcoes.vpn ?? vpnDaVps(pastaProjeto, apelido, acessos)
    })
    // Os segredos conhecidos HOJE (inclusive o token que esta chamada acabou de guardar), para a segunda trava e para o texto.
    segredos = [...segredosDoProjeto(home, apelido), ...porta.entradas().map(([, t]) => t.valor)]
    varrerPasta(join(saida, 'provas'), segredos)
    const texto = mascararSegredosConhecidos(String(r.texto ?? ''), segredos).texto
    const cortado = texto.length > TEXTO_MAXIMO
    const pastas = pastasDeProva(saida)
    const corpo = {
      falhou: !r.ok,
      texto: cortado ? `${texto.slice(0, TEXTO_MAXIMO)}\n…(cortado)` : texto,
      ...desfechoDaUltimaProva(saida, pastas),
      tokens: porta.entradas().map(([nome]) => nome),
      pastas
    }
    return fim(true, JSON.stringify(corpo), cortado)
  } catch (e) {
    // Nunca o texto cru do erro: pode trazer um pedaço da requisição.
    return fim(false, `erro ao rodar a chamada: ${mascararSegredosConhecidos(e instanceof Error ? e.message : String(e), segredos).texto.slice(0, 300)}`)
  }
  }
}

/** Apaga o porta-tokens que a atividade guardou na VPS (no concluir e no cancelar). */
export function limpar(apelido, slug, opcoes = {}) {
  if (typeof apelido !== 'string' || !APELIDO_VALIDO.test(apelido) || apelido.includes('..')) return { ok: false, saida: 'o apelido do projeto é inválido', truncado: false, duracaoMs: 0 }
  if (typeof slug !== 'string' || !SLUG_VALIDO.test(slug) || slug.includes('..')) return { ok: false, saida: 'o nome da atividade (slug) é inválido', truncado: false, duracaoMs: 0 }
  const arquivo = portaEmArquivo(apelido, slug, casaDe(opcoes)).arquivo
  const havia = existsSync(arquivo)
  rmSync(arquivo, { force: true })
  return { ok: true, saida: `${havia ? 1 : 0} porta-tokens apagado`, truncado: false, duracaoMs: 0 }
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
  if (subcomando === 'chamar' && resto.length === 3) {
    const texto = await lerStdin(TETO_DO_PEDIDO_BYTES * 2)
    resultado = texto === null ? { ok: false, saida: `recusado: o pedido passa de ${TETO_DO_PEDIDO_BYTES / 1024} KB`, truncado: false, duracaoMs: 0 } : await chamar(resto[0], resto[1], resto[2], texto)
  } else if (subcomando === 'limpar' && resto.length === 2) {
    resultado = limpar(resto[0], resto[1])
  } else {
    resultado = { ok: false, saida: 'uso: api-pela-vps.mjs chamar <pastaProjeto> <slug> <pastaDeSaida> (pedido JSON no stdin) | limpar <apelido> <slug>', truncado: false, duracaoMs: 0 }
    codigo = 2
  }
  process.stdout.write(`${JSON.stringify(resultado)}\n`)
  process.exit(codigo ?? (resultado.ok ? 0 : 1))
}

// Só dispara a CLI quando o arquivo é executado diretamente: o implantador (e o teste) o importam e nada acontece.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
