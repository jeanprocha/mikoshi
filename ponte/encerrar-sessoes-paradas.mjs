#!/usr/bin/env node
/**
 * O zelador das sessões do `claude remote-control`: encerra a sessão que está há 48 horas (ou o que `--horas` disser) sem
 * atividade.
 *
 * Vale para a VPS e para o notebook. Na VPS roda de `~/mikoshi-ponte` (vai com a ponte); no notebook roda de uma CÓPIA
 * instalada em `~/.local/share/por-conta/encerrar-sessoes-paradas.mjs`, com as unidades em `por-conta/servicos/`. Mudou este
 * arquivo, a cópia do notebook precisa ser refeita: ela fica fora do implantador.
 *
 * Por que existe: cada servidor `claude remote-control` aceita no máximo 32 sessões e sessão aberta nunca sai sozinha. Em
 * 20/12/2026 o servidor encheu e uma sessão nova não respondeu. A regra é do Jean: sessão com 48 h sem atividade pode ser
 * encerrada. Quem roda é `claude-sessoes-paradas.timer` (de hora em hora, `--aplicar`); sem `--aplicar` é só ensaio.
 *
 * Segunda regra, a lotação: em 24/12/2026 o Jean abriu 32 sessões em 17 horas, o teto encheu, nenhuma tinha 48 h, o zelador
 * não encerrou nada e a sessão nova não respondeu. Encerrar uma sessão parada é barato (ela volta com o histórico quando
 * ele escreve nela), então, em cada servidor, o que passar de `teto - folga` sai, começando pelas paradas há mais tempo e
 * só as paradas há pelo menos `piso` horas. Elegível é o mesmo de sempre; `busy`, `waiting` e filho de trabalho nunca saem.
 *
 * Só módulos do Node (o implantador faz `node --check` e um import real de todo `ponte/*.mjs`): importar este arquivo não
 * faz nada, o principal só roda quando ele é executado direto. Tudo o que toca a máquina entra por `deps`, para a suíte
 * (`scripts/testar-sessoes-paradas.mjs`) provar a regra sem processo nem arquivo de verdade.
 *
 * Dois cuidados que valem para o arquivo inteiro:
 *  - a linha de comando de uma sessão leva uma URL com segredo (`--sdk-url`): os argumentos de sessão só são lidos para
 *    classificar e NUNCA são impressos;
 *  - os `<pid>.<hash>.key` ao lado do json da sessão são segredo: nenhum caminho aqui lê nem lista a pasta de sessões
 *    (o json é aberto pelo nome exato, `<pid>.json`).
 */
import { readFileSync, readdirSync, statSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const HORAS_PADRAO = 48
export const HORAS_MIN = 1
export const HORAS_MAX = 720
/** O teto de sessões de um servidor sem `--capacity` na linha dele. */
export const TETO_PADRAO = 32
/** Vagas mantidas livres por servidor (0 desliga a lotação): 24/12 mostrou que encher até o teto deixa a sessão nova muda. */
export const FOLGA_PADRAO = 8
export const FOLGA_MAX = 31
/** Parada há menos que isso não sai por lotação: uma sessão que o Jean acabou de largar não é "vaga" de ninguém. */
export const PISO_PADRAO = 2
export const PISO_MIN = 1
export const PISO_MAX = 720
/** Quanto esperamos a sessão sair depois do SIGTERM (nas medidas de 20/12 cada uma saiu em menos de 40 s). */
export const ESPERA_MS = 40_000
const PASSO_MS = 1_000
const HORA_MS = 3_600_000

/**
 * Os argumentos de um servidor de controle remoto: começam por `claude remote-control`. Aceita o caminho inteiro do binário
 * (`/usr/bin/claude`, `claude.exe`): se a unidade um dia subir o servidor de outro jeito, o zelador não pode passar a não
 * achar servidor nenhum e deixar o teto encher calado. A sessão não casa aqui: nela o que vem depois do binário é `--print`.
 */
const ehServidor = (args) => /^(\S*\/)?claude(\.exe)? remote-control(\s|$)/.test(args)
/** Uma sessão é filha direta do servidor e leva `--sdk-url`. */
const ehSessao = (args) => /(^|\s)--sdk-url(\s|=|$)/.test(args)
/**
 * Os conectores de MCP. O Claude Code sobe o MCP registrado e o deixa de pé enquanto a sessão vive, sem trabalho nenhum:
 * numa sessão parada esses são os filhos esperados. Qualquer outro filho (`/bin/bash -c ...`) é comando em andamento, e
 * esse a gente não corta.
 *
 * O do Railway entrou em 29/12/2026: no notebook a sessão parada tem dois filhos (o da Mikoshi, por ssh, e o
 * `railway mcp`), e sem isso toda sessão de lá é lida como "com-trabalho" e o teto enche calado. A regra é estreita de
 * propósito: o executável tem de ser o próprio `railway` e a linha tem de terminar em `mcp`, para um `bash -c railway mcp`
 * lançado pelo agente continuar segurando a sessão. Conector novo de MCP que fique de pé com a sessão parada precisa entrar
 * aqui.
 */
const ehConector = (args) =>
  args.includes('mcp-da-mikoshi.mjs') || /(^|\/)railway mcp$/.test(args.trim())

/**
 * `--horas N`, `--folga N` (0 a 31; 0 desliga a lotação), `--piso N` (horas, 1 a 720), cada um também como `--x=N`, e
 * `--aplicar`. A unidade do systemd só passa `--aplicar`: os padrões valem sem argumento novo. Valor inválido devolve
 * `erro` e quem chama não encerra nada.
 */
export function lerArgumentos(argv) {
  const r = { horas: HORAS_PADRAO, folga: FOLGA_PADRAO, piso: PISO_PADRAO, aplicar: false }
  const faixas = {
    '--horas': ['horas', HORAS_MIN, HORAS_MAX],
    '--folga': ['folga', 0, FOLGA_MAX],
    '--piso': ['piso', PISO_MIN, PISO_MAX]
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const nomeFlag = a.split('=')[0]
    if (a === '--aplicar') r.aplicar = true
    // `hasOwn`: sem ele um argumento como `constructor` casaria com o que todo objeto herda e estouraria em vez de dar o erro.
    else if (Object.hasOwn(faixas, nomeFlag)) {
      const [campo, min, max] = faixas[nomeFlag]
      const valor = a === nomeFlag ? argv[++i] : a.slice(nomeFlag.length + 1)
      if (typeof valor !== 'string' || !/^\d+$/.test(valor))
        return { erro: `${nomeFlag} pede um inteiro de ${min} a ${max}` }
      const n = Number(valor)
      if (n < min || n > max)
        return { erro: `${nomeFlag} pede um inteiro de ${min} a ${max} (veio ${n})` }
      r[campo] = n
    } else return { erro: `argumento desconhecido: ${a.slice(0, 40)}` }
  }
  return r
}

/** O teto do servidor: o `--capacity N` da linha dele (1 a 1000), senão o padrão. A linha do servidor não leva segredo. */
export function tetoDoServidor(args) {
  const m = /(?:^|\s)--capacity(?:=|\s+)(\d+)(?=\s|$)/.exec(String(args ?? ''))
  const n = m ? Number(m[1]) : NaN
  return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : TETO_PADRAO
}

/** O starttime (campo 22) de um `/proc/<pid>/stat`; o nome do comando pode ter espaço e parêntese, então corta no último `)`. */
export function startTimeDoStat(texto) {
  const f = String(texto)
    .slice(String(texto).lastIndexOf(')') + 1)
    .trim()
    .split(/\s+/)
  // f[0] é o campo 3 (estado); o campo 22 fica em f[19].
  return f.length > 19 && /^\d+$/.test(f[19]) ? f[19] : null
}

/** O estado e o pai de um `/proc/<pid>/stat` (campos 3 e 4). */
function estadoEPai(texto) {
  const f = String(texto)
    .slice(String(texto).lastIndexOf(')') + 1)
    .trim()
    .split(/\s+/)
  return { estado: f[0], ppid: Number(f[1]) }
}

/**
 * Por que o `procStart`: o pid é reaproveitado. O json de uma sessão que já morreu pode ficar para trás, e o mesmo número
 * ser, agora, outro processo. Só o starttime do processo prova que o pid ainda é aquele; se diferir ou não der para ler,
 * não se encerra.
 */
function mesmoProcesso(deps, pid, procStart) {
  try {
    const atual = startTimeDoStat(deps.lerArquivo(`/proc/${pid}/stat`))
    return atual !== null && procStart != null && String(procStart).trim() === atual
  } catch {
    return false
  }
}

/** O nome vem de arquivo: sem quebra de linha nem controle, para uma linha do diário ser sempre uma linha. */
function semControle(texto) {
  return [...String(texto)]
    .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? ' ' : c))
    .join('')
}

function transcritoMtime(deps, sessionId) {
  // O id vira nome de arquivo: só o formato de um id de sessão, para nada sair da pasta de projetos.
  if (typeof sessionId !== 'string' || !/^[0-9A-Za-z_-]{8,80}$/.test(sessionId)) return null
  const raiz = join(deps.casa, '.claude', 'projects')
  let pastas
  try {
    pastas = deps.listarDir(raiz)
  } catch {
    return null
  }
  let maior = null
  for (const p of pastas) {
    const m = deps.mtime(join(raiz, p, `${sessionId}.jsonl`))
    if (typeof m === 'number' && (maior === null || m > maior)) maior = m
  }
  return maior
}

/**
 * Decide uma sessão. Devolve `{ encerrar, motivo, horas?, nome?, pid }`. O motivo das mantidas é uma palavra fixa (vai para a
 * contagem do resumo): `sem-json`, `outro-processo`, `ocupada`, `com-trabalho`, `recente`, `sem-atividade-lida`.
 */
export function avaliarSessao(deps, sessao, filhos, horas) {
  const pid = sessao.pid
  let info
  try {
    info = JSON.parse(deps.lerArquivo(join(deps.casa, '.claude', 'sessions', `${pid}.json`)))
  } catch {
    return { pid, encerrar: false, motivo: 'sem-json' }
  }
  if (!info || typeof info !== 'object' || Number(info.pid) !== pid)
    return { pid, encerrar: false, motivo: 'sem-json' }
  const nome =
    semControle(info.name ?? '(sem nome)')
      .trim()
      .slice(0, 60) || '(sem nome)'
  if (!mesmoProcesso(deps, pid, info.procStart))
    return { pid, nome, encerrar: false, motivo: 'outro-processo' }
  // `idle` é o único estado parado: `busy` trabalha e `waiting` espera um cartão do Jean.
  if (info.status !== 'idle') return { pid, nome, encerrar: false, motivo: 'ocupada' }
  if (filhos.some((f) => !ehConector(f.args)))
    return { pid, nome, encerrar: false, motivo: 'com-trabalho' }
  // O transcrito entra porque o json pode atrasar em relação ao que a sessão escreveu; vale o que for mais recente.
  const marcas = [
    Number(info.updatedAt),
    Number(info.statusUpdatedAt),
    transcritoMtime(deps, info.sessionId)
  ].filter((n) => Number.isFinite(n) && n > 0)
  if (marcas.length === 0) return { pid, nome, encerrar: false, motivo: 'sem-atividade-lida' }
  const parada = (deps.agora() - Math.max(...marcas)) / HORA_MS
  // `horas` e `procStart` seguem na sessão recente: a lotação pode escolhê-la, e o sinal só vai depois de reconferir o processo.
  if (parada < horas)
    return {
      pid,
      nome,
      encerrar: false,
      motivo: 'recente',
      horas: parada,
      procStart: String(info.procStart).trim()
    }
  return { pid, nome, encerrar: true, horas: parada, procStart: String(info.procStart).trim() }
}

/** Os servidores e suas sessões, só pela lista de processos. */
export function agruparPorServidor(processos) {
  const servidores = processos.filter((p) => ehServidor(p.args))
  return servidores.map((s) => ({
    pid: s.pid,
    args: s.args,
    sessoes: processos
      .filter((p) => p.ppid === s.pid && ehSessao(p.args))
      .map((p) => ({ pid: p.pid, filhos: processos.filter((f) => f.ppid === p.pid) }))
  }))
}

function saiu(deps, pid, procStart) {
  try {
    const texto = deps.lerArquivo(`/proc/${pid}/stat`)
    // Zumbi já terminou (só falta o pai recolher); outro starttime é outro processo no mesmo pid.
    if (estadoEPai(texto).estado === 'Z') return true
    return startTimeDoStat(texto) !== procStart
  } catch {
    return true
  }
}

/**
 * Roda o zelador. `deps`: casa, listarProcessos, lerArquivo, listarDir, mtime, enviarSinal, agora, dormir, escrever.
 * Devolve o código de saída.
 */
export async function zelar(deps, argv) {
  const opc = lerArgumentos(argv)
  if (opc.erro) {
    deps.escrever(`erro: ${opc.erro}`)
    return 2
  }
  const servidores = agruparPorServidor(deps.listarProcessos())
  if (servidores.length === 0) {
    deps.escrever('nenhum servidor claude remote-control nesta máquina: nada a fazer')
    return 0
  }
  let codigo = 0
  for (const srv of servidores) {
    const mantidas = {}
    const escolhidas = []
    const recentes = []
    for (const s of srv.sessoes) {
      const r = avaliarSessao(deps, s, s.filhos, opc.horas)
      if (r.encerrar) escolhidas.push(r)
      else {
        mantidas[r.motivo] = (mantidas[r.motivo] ?? 0) + 1
        if (r.motivo === 'recente') recentes.push(r)
      }
    }
    // Lotação: depois das de 48 h, o que passar de `teto - folga` sai, as paradas há mais tempo primeiro (só as com o piso).
    const teto = tetoDoServidor(srv.args)
    const alvo = teto - opc.folga
    const lotacaoLigada = opc.folga > 0 && opc.folga < teto
    if (lotacaoLigada) {
      const excesso = srv.sessoes.length - escolhidas.length - alvo
      if (excesso > 0) {
        const porLotacao = recentes
          .filter((r) => r.horas >= opc.piso)
          .sort((a, b) => b.horas - a.horas)
          .slice(0, excesso)
        for (const r of porLotacao) {
          r.lotacao = true
          mantidas.recente -= 1
          escolhidas.push(r)
        }
        if (mantidas.recente === 0) delete mantidas.recente
      }
    }
    const verbo = opc.aplicar ? 'encerrada' : 'encerraria'
    const saidas = []
    if (opc.aplicar) {
      const enviadas = []
      for (const r of escolhidas) {
        // Confere o processo de novo logo antes do sinal: entre a leitura e aqui o pid pode ter mudado de dono.
        if (!mesmoProcesso(deps, r.pid, r.procStart)) {
          mantidas['outro-processo'] = (mantidas['outro-processo'] ?? 0) + 1
          continue
        }
        try {
          // Só SIGTERM, só no pid da sessão. Nunca SIGKILL: matar à força deixa a sessão sem fechar o transcrito e o
          // conector órfão; se ela não sai em 40 s, o certo é o Jean olhar, não a gente forçar.
          deps.enviarSinal(r.pid, 'SIGTERM')
          enviadas.push(r)
        } catch (e) {
          if (e?.code === 'ESRCH') saidas.push(r)
          else {
            deps.escrever(`erro ao encerrar pid=${r.pid}: ${e?.code ?? 'falha'}`)
            codigo = 1
            mantidas['erro-no-sinal'] = (mantidas['erro-no-sinal'] ?? 0) + 1
          }
        }
      }
      let restantes = enviadas
      const limite = deps.agora() + ESPERA_MS
      for (;;) {
        restantes = restantes.filter((r) => {
          if (saiu(deps, r.pid, r.procStart)) {
            saidas.push(r)
            return false
          }
          return true
        })
        if (restantes.length === 0 || deps.agora() >= limite) break
        await deps.dormir(PASSO_MS)
      }
      for (const r of restantes) {
        deps.escrever(
          `NAO SAIU em ${ESPERA_MS / 1000}s: pid=${r.pid} nome="${r.nome}" parada=${r.horas.toFixed(1)}h`
        )
        mantidas['nao-saiu'] = (mantidas['nao-saiu'] ?? 0) + 1
        codigo = 1
      }
    } else saidas.push(...escolhidas)
    for (const r of saidas)
      deps.escrever(
        `${verbo}: pid=${r.pid} nome="${r.nome}" parada=${r.horas.toFixed(1)}h${r.lotacao ? ' (lotação)' : ''}`
      )
    const ficaram = srv.sessoes.length - saidas.length
    const motivos = Object.entries(mantidas)
      .map(([m, n]) => `${m}=${n}`)
      .join(' ')
    deps.escrever(
      `servidor pid=${srv.pid}: tinha ${srv.sessoes.length} de ${teto}, ${opc.aplicar ? 'saíram' : 'sairiam'} ${saidas.length}, ficaram ${ficaram}${motivos ? ` (${motivos})` : ''}${opc.aplicar ? '' : ' [ensaio, nada foi encerrado]'}`
    )
    if (lotacaoLigada && ficaram > alvo)
      deps.escrever(
        `lotado: pid=${srv.pid} ${opc.aplicar ? 'segue' : 'seguiria'} com ${ficaram} de ${teto}; as demais estão ocupadas ou paradas há menos de ${opc.piso} h`
      )
  }
  return codigo
}

/** As leituras de verdade, pelo /proc. Só o main usa; a suíte injeta as dela. */
export function depsReais() {
  return {
    casa: homedir(),
    listarProcessos() {
      const lista = []
      for (const d of readdirSync('/proc')) {
        if (!/^\d+$/.test(d)) continue
        try {
          const args = readFileSync(`/proc/${d}/cmdline`, 'utf8').split('\0').join(' ').trim()
          if (!args) continue
          lista.push({
            pid: Number(d),
            ppid: estadoEPai(readFileSync(`/proc/${d}/stat`, 'utf8')).ppid,
            args
          })
        } catch {
          // processo que sumiu ou que não é nosso
        }
      }
      return lista
    },
    lerArquivo: (c) => readFileSync(c, 'utf8'),
    listarDir: (c) => readdirSync(c),
    mtime(c) {
      try {
        return statSync(c).mtimeMs
      } catch {
        return null
      }
    },
    enviarSinal: (pid, sinal) => process.kill(pid, sinal),
    agora: () => Date.now(),
    dormir: (ms) => new Promise((r) => setTimeout(r, ms)),
    escrever: (l) => console.log(l)
  }
}

/** Executado direto? Com try: `realpathSync` estoura se o argv[1] não for um arquivo, e importar este módulo nunca pode falhar. */
function executadoDireto() {
  try {
    return (
      Boolean(process.argv[1]) &&
      import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
    )
  } catch {
    return false
  }
}

if (executadoDireto()) {
  zelar(depsReais(), process.argv.slice(2)).then(
    (c) => process.exit(c),
    (e) => {
      console.error(`erro inesperado: ${e?.message ?? e}`)
      process.exit(1)
    }
  )
}
