#!/usr/bin/env node
// A FICHA SINTÉTICA que desce para a instância do executor (18/12/2026).
//
// Em projeto com executor a atividade roda numa instância, com a ponte DENTRO dela, e lá não existe `~/acessos/<apelido>/ACESSOS.md`.
// Sem a ficha a ponte não abre o cartão de merge (`mergeComGate` exige a política com `deploy: "autonomo"`) nem acerta e confere a
// identidade dos commits. A ficha de verdade NÃO pode descer: o markdown dela vai inteiro para o prompt dos agentes, fala do ambiente
// do cliente (banco, servidores, VPN) e as contas ficam em `~/acessos/_contas`. Desce esta cópia, que leva SÓ a política.
//
// Roda NA VPS, pelo executor, que grava o resultado na instância:
//   node ficha-para-instancia.mjs <apelido> [--home <dir>]
// Sai com 0 e imprime, na última linha do stdout, um JSON de uma linha:
//   {"estado":"ausente"} | {"estado":"invalida","motivo":"..."} | {"estado":"ok","markdown":"...","resumo":{tipo,deploy,identidade},"nomes":{...}}
// `nomes` (só no estado ok, 18/12) são NOMES do ambiente do cliente, nunca valor: `{ prefixosDoBanco: ["HML_", "HML_CORE_", "DEV_"], vpn: { tipo, ligarNaAtividade } }`.
// Sem `segredos.env` na instância o prompt dos agentes perdia a linha "banco da plataforma"; o executor grava isto em
// `~/acessos/<apelido>/nomes-do-ambiente.json` (600) e a instância volta a saber que há banco para `consultar_ambiente`. Só prefixo, tipo e marca:
// nada de valor do segredos.env, perfil, host ou alvo da VPN.
// Código diferente de 0 só para erro interno (argumento faltando ou torto, bundle que não carrega, sintética que não se reler igual);
// a mensagem vai ao stderr e nunca leva conteúdo da ficha.
//
// O leitor é o MESMO da ponte (`lerFicha`, do `arquiteta.bundle.mjs`): copiar o validador aqui deixaria os dois divergirem calados.

import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** O teto do markdown que desce (o contrato com o executor). */
export const TETO_DO_MARKDOWN = 8 * 1024
/** O motivo do validador pode citar um pedaço do valor errado (a mensagem do JSON.parse cita o texto): fica curto. */
const TETO_DO_MOTIVO = 200

/**
 * O parágrafo fixo vai literal no prompt dos agentes (`blocoPrompt` leva o documento inteiro), então tem de ser verdadeiro dentro da
 * instância: a política é a do projeto, mas nada do ambiente do cliente nem credencial chega ali, e o git remoto é da plataforma.
 */
export const PARAGRAFO_FIXO =
  'Esta é a cópia da ficha de acessos para uma atividade que roda numa instância do executor. Aqui só vale a política do projeto. ' +
  'O ambiente do cliente (banco, servidores, telas, VPN) e as credenciais ficam na VPS e não são alcançáveis desta máquina. ' +
  'Buscar, publicar e fazer merge no git remoto é a plataforma que faz.'

/**
 * Monta o markdown sintético de uma política já validada. Só `tipo`, `conta`, `deploy`, `criar: false`, as três integrações em
 * `nenhum` (na instância não há credencial de integração) e `git.identidade` quando a ficha a declara. Nada do texto livre, de campo
 * desconhecido nem de lista de projetos de integração passa por aqui: a política vem do validador, que já descartou o resto.
 */
export function montarFichaSintetica(politica) {
  const json = {
    tipo: politica.tipo,
    conta: politica.conta,
    integracoes: { github: { nivel: 'nenhum' }, vercel: { nivel: 'nenhum' }, railway: { nivel: 'nenhum' } },
    deploy: politica.deploy,
    criar: false
  }
  if (politica.identidadeDosCommits) {
    json.git = { identidade: { nome: politica.identidadeDosCommits.nome, email: politica.identidadeDosCommits.email } }
  }
  // Crase dentro de um valor fecharia o bloco no regex do leitor (`[\s\S]*?` até a primeira cerca): vai escapada, e o json relido é o mesmo.
  const corpo = JSON.stringify(json, null, 2).replace(/`/g, '\\u0060')
  return `# Acessos (cópia para a instância do executor)\n\n${PARAGRAFO_FIXO}\n\n\`\`\`json\n${corpo}\n\`\`\`\n`
}

/** A política que importa para a ponte, achatada para comparar a original com a sintética relida. */
function essencial(p) {
  return JSON.stringify({
    tipo: p.tipo,
    conta: p.conta,
    deploy: p.deploy,
    identidade: p.identidadeDosCommits ? { nome: p.identidadeDosCommits.nome, email: p.identidadeDosCommits.email } : null
  })
}

/**
 * A decisão inteira, sem I/O próprio além do que `fs` e `modulo` (o bundle) fazem. Devolve o objeto que o script imprime, ou lança
 * `ErroInterno` (a mensagem nunca leva conteúdo da ficha).
 */
export class ErroInterno extends Error {}

/** O mesmo teste do perfil de `PERFIL_VALIDO` em `ambiente.mjs`. */
const PERFIL_VALIDO = /^[A-Za-z0-9._-]{1,40}$/

/**
 * A VPN do projeto reduzida ao que desce: o tipo e a marca `ligarNaAtividade`. É a mesma leitura de `vpnDoApelido` (ambiente.mjs), copiada de
 * propósito: este script só carrega o `arquiteta.bundle.mjs` (o executor o roda com esses dois arquivos), e a suíte confere que os dois dão
 * o mesmo tipo e a mesma marca para cada forma de ficha. Ficha estragada vira `invalida`, nunca a VPN de outro projeto.
 */
export function vpnParaNomes(home, apelido, fs = { existsSync, readFileSync }) {
  const arquivo = join(home, 'acessos', apelido, 'vpn', 'config.json')
  if (!fs.existsSync(arquivo)) return { tipo: apelido === 'dkt' ? 'snx-rs' : 'nenhuma', ligarNaAtividade: false }
  let cfg
  try {
    cfg = JSON.parse(fs.readFileSync(arquivo, 'utf8'))
  } catch {
    return { tipo: 'invalida', ligarNaAtividade: false }
  }
  if (cfg?.tipo === 'nenhuma') return { tipo: 'nenhuma', ligarNaAtividade: false }
  if (cfg?.tipo === 'snx-rs') return { tipo: 'snx-rs', ligarNaAtividade: cfg.ligarNaAtividade === true }
  if (cfg?.tipo === 'openvpn3' && typeof cfg.perfil === 'string' && PERFIL_VALIDO.test(cfg.perfil)) return { tipo: 'openvpn3', ligarNaAtividade: cfg.ligarNaAtividade === true }
  return { tipo: 'invalida', ligarNaAtividade: false }
}

export function fichaParaInstancia({ home, apelido, modulo, fs = { existsSync, readFileSync } }) {
  const lido = modulo.lerFicha(home, apelido, fs)
  if (lido.estado === 'ausente') return { estado: 'ausente' }
  if (lido.estado === 'invalida') return { estado: 'invalida', motivo: String(lido.motivo).replace(/\s+/g, ' ').slice(0, TETO_DO_MOTIVO) }

  const markdown = montarFichaSintetica(lido.politica)
  if (Buffer.byteLength(markdown, 'utf8') > TETO_DO_MARKDOWN) throw new ErroInterno('a ficha sintética passou do teto de 8 KB')

  // Relê com o mesmo leitor: o que desce tem de dar a mesma política que a ficha de verdade, senão a instância decidiria outra coisa.
  const relida = modulo.interpretarFicha(markdown)
  if (!relida.ok) throw new ErroInterno('a ficha sintética não passou no validador')
  if (essencial(relida.politica) !== essencial(lido.politica)) throw new ErroInterno('a ficha sintética relida não bate com a política original')
  const i = relida.politica.integracoes
  if (relida.politica.criar !== false || [i.github, i.vercel, i.railway].some((x) => x.nivel !== 'nenhum' || x.projetos !== undefined)) {
    throw new ErroInterno('a ficha sintética relida traz integração')
  }

  const nomes = nomesDoAmbiente({ home, apelido, modulo, fs })
  return {
    estado: 'ok',
    markdown,
    resumo: { tipo: lido.politica.tipo, deploy: lido.politica.deploy, identidade: Boolean(lido.politica.identidadeDosCommits) },
    ...(nomes ? { nomes } : {})
  }
}

/**
 * Os prefixos de banco são os que `prefixosDoBancoDaPlataforma` (o leitor do prompt, do mesmo bundle) devolve na VPS: `HML_`, `DEV_` e os secundários pelo nome exato (`HML_CORE_`),
 * pelo `<prefixo>DB_HOST` preenchido, e nunca o valor. Bundle sem a função: sem `nomes` (a instância fica como antes, sem a linha do banco).
 */
function nomesDoAmbiente({ home, apelido, modulo, fs }) {
  if (typeof modulo.prefixosDoBancoDaPlataforma !== 'function') return null
  const prefixos = modulo.prefixosDoBancoDaPlataforma(home, apelido, fs)
  // Pela forma, não por lista: o secundário (`HML_CORE_`) tem de chegar inteiro ao agente da instância. Teto de 20 e 40 caracteres: o do executor.
  const prefixosDoBanco = [...new Set(Array.isArray(prefixos) ? prefixos : [])].filter((p) => typeof p === 'string' && p.length <= 40 && /^(?:HML|DEV)_(?:[A-Z0-9]+_)*$/.test(p)).slice(0, 20)
  return { prefixosDoBanco, vpn: vpnParaNomes(home, apelido, fs) }
}

/** `<apelido> [--home <dir>]`; devolve `{ apelido, home }` ou `{ erro }`. */
export function argumentos(argv) {
  let apelido = null
  let home = null
  for (let k = 0; k < argv.length; k++) {
    if (argv[k] === '--home') {
      home = argv[++k]
      if (!home) return { erro: '--home: falta a pasta' }
    } else if (!argv[k].startsWith('--') && apelido === null) apelido = argv[k]
    else return { erro: `argumento inesperado: ${argv[k].slice(0, 40)}` }
  }
  if (!apelido) return { erro: 'falta o apelido do projeto' }
  // Mesma régua do `caminhoDaFicha`: o apelido vira caminho, então caractere fora disto é erro de uso, não "ausente".
  if (!/^[a-z0-9-]+$/.test(apelido)) return { erro: 'apelido inválido: só letras minúsculas, dígitos e "-"' }
  return { apelido, home: home ?? homedir() }
}

// Só roda quando é o arquivo executado: importado (pela suíte e pelo implantador, que importa de verdade todo .mjs que mudou) não faz nada.
let rodandoDireto = false
try {
  rodandoDireto = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
} catch {
  // sem argv[1] ou caminho inexistente: é importação
}
if (rodandoDireto) {
  const o = argumentos(process.argv.slice(2))
  if (o.erro) {
    console.error(`${o.erro}\nuso: node ficha-para-instancia.mjs <apelido> [--home <dir>]`)
    process.exit(2)
  }
  try {
    const modulo = await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'arquiteta.bundle.mjs')).href)
    if (typeof modulo.lerFicha !== 'function' || typeof modulo.interpretarFicha !== 'function') {
      throw new ErroInterno('o arquiteta.bundle.mjs não traz lerFicha/interpretarFicha')
    }
    console.log(JSON.stringify(fichaParaInstancia({ home: o.home, apelido: o.apelido, modulo })))
  } catch (err) {
    // Só o texto das nossas falhas; erro de carga do bundle diz o caminho e o motivo do Node, nunca a ficha.
    console.error(`ficha-para-instancia: ${err instanceof ErroInterno ? err.message : `erro interno (${String(err?.message ?? err).split('\n')[0].slice(0, 160)})`}`)
    process.exit(1)
  }
}
